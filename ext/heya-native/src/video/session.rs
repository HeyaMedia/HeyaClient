//! A playback session: one libmpv player, its player thread, its render
//! thread and the views' frames. The player thread runs every libmpv
//! command and reads libmpv's events; TSX reaches it through the
//! `Video` module and hears it through `VideoEvents`.

use std::{
    collections::HashMap,
    ffi::{CStr, CString, c_char, c_int, c_void},
    ptr,
    sync::{
        Arc, Mutex, MutexGuard, OnceLock, PoisonError,
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};

use futures_channel::mpsc::{UnboundedReceiver, UnboundedSender, unbounded};

use super::{
    Update, VideoBuffer, VideoChapter, VideoLoad, VideoStats, VideoTrack,
    adaptive::{Adaptive, Transfer},
    captions,
    mpv::{self, Api, Handle, Value},
    software::{self, Pixels},
    timed::Timed,
    view::Source,
};

/// What TSX asks of a player.
enum Command {
    Load {
        path: String,
        start: Option<f64>,
        options: Option<VideoLoad>,
        near: bool,
    },
    Pause(bool),
    /// Unpause so that the film is heard from this time on.
    StartAt(Instant),
    Seek(f64),
    /// A jump that may land a few seconds early when that is much quicker.
    SeekNear(f64),
    Volume(f64),
    Mute(bool),
    Speed(f64),
    SubtitlePosition(u8),
    SubtitleScale(f64),
    SubtitleDelay(f64),
    AudioDelay(f64),
    SubtitleStyle {
        border: &'static str,
        color: &'static str,
        size: f64,
        shadow: f64,
    },
    AudioTrack(Option<i64>),
    SubtitleTrack(Option<i64>),
    Rendition(Option<usize>),
    /// The subtitles of the load with this number arrived, or did not.
    Captions(u64, Option<captions::Files>),
    Stats,
    Stop,
}

/// Properties the player thread follows, by reply ID.
const OBSERVED: [(&CStr, c_int); 13] = [
    (c"time-pos", mpv::FORMAT_DOUBLE),
    (c"duration", mpv::FORMAT_DOUBLE),
    (c"pause", mpv::FORMAT_FLAG),
    (c"paused-for-cache", mpv::FORMAT_FLAG),
    (c"cache-buffering-state", mpv::FORMAT_INT64),
    (c"demuxer-cache-duration", mpv::FORMAT_DOUBLE),
    (c"track-list", mpv::FORMAT_NODE),
    (c"chapter-list", mpv::FORMAT_NODE),
    (c"eof-reached", mpv::FORMAT_FLAG),
    (c"seeking", mpv::FORMAT_FLAG),
    (c"volume", mpv::FORMAT_DOUBLE),
    (c"mute", mpv::FORMAT_FLAG),
    (c"speed", mpv::FORMAT_DOUBLE),
];

/// No frame of a film lasts longer. What stands longer has stopped.
const LONGEST_FRAME: Duration = Duration::from_millis(100);
/// How often a playing session reports its position.
const TIME_INTERVAL: Duration = Duration::from_millis(250);
/// How long a statistics request keeps the player refreshing them.
const STATS_WINDOW: Duration = Duration::from_secs(3);

#[derive(Clone, Copy)]
struct Raw(*mut Handle);
// SAFETY: libmpv's client API may be used from any thread.
unsafe impl Send for Raw {}
// SAFETY: as above.
unsafe impl Sync for Raw {}

/// What a late listener needs to catch up.
#[derive(Default, Clone)]
struct Known {
    time: Option<(f64, f64)>,
    duration: Option<f64>,
    paused: Option<bool>,
    buffer: Option<VideoBuffer>,
    tracks: Option<Vec<VideoTrack>>,
    chapters: Option<Vec<VideoChapter>>,
}

/// The newest place in the file, and when it held.
#[derive(Debug, Clone, Copy)]
struct Seen {
    seconds: f64,
    at: Instant,
    /// Seconds of the file per second; 0 while it is paused.
    speed: f64,
}

impl Seen {
    /// The place at `now`. A file that stands still does not run on.
    fn place(&self, now: Instant) -> f64 {
        let gone = now.saturating_duration_since(self.at).min(LONGEST_FRAME);
        self.seconds + gone.as_secs_f64() * self.speed
    }
}

struct Inner {
    commands: Mutex<mpsc::Sender<Command>>,
    handle: OnceLock<Raw>,
    listeners: Mutex<Vec<UnboundedSender<Update>>>,
    known: Mutex<Known>,
    stats: Mutex<Option<VideoStats>>,
    seen: Mutex<Option<Seen>>,
    /// Where its frames go: the view's source.
    source: Source,
    thread: Mutex<Option<JoinHandle<()>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Inner {
    fn send(&self, command: Command) {
        let _ = lock(&self.commands).send(command);
        if let (Some(handle), Ok(api)) = (self.handle.get(), mpv::api()) {
            // SAFETY: a live handle (it is destroyed only after the thread
            // that reads commands ended, and then sending fails above).
            unsafe { (api.wakeup)(handle.0) };
        }
    }

    fn emit(&self, update: Update) {
        {
            let mut known = lock(&self.known);
            match &update {
                Update::Time(t, generation) => known.time = Some((*t, *generation)),
                Update::Duration(d) => known.duration = Some(*d),
                Update::Pause(p) => known.paused = Some(*p),
                Update::Buffer(b) => known.buffer = Some(b.clone()),
                Update::Tracks(t) => known.tracks = Some(t.clone()),
                Update::Chapters(c) => known.chapters = Some(c.clone()),
                Update::Ready(_) | Update::End(..) | Update::Error(..) => {}
            }
        }
        lock(&self.listeners).retain(|l| l.unbounded_send(update.clone()).is_ok());
    }
}

/// The sessions by ID. At most one plays: a new one stops the others.
fn sessions() -> &'static Mutex<HashMap<u64, Arc<Inner>>> {
    static SESSIONS: OnceLock<Mutex<HashMap<u64, Arc<Inner>>>> = OnceLock::new();
    SESSIONS.get_or_init(Default::default)
}

fn session(id: u64) -> Option<Arc<Inner>> {
    lock(sessions()).get(&id).cloned()
}

/// Why libmpv cannot play here, if it cannot.
pub fn unavailable() -> Option<String> {
    mpv::api().err()
}

/// Whether macOS frames come from libmpv's software renderer, as
/// `HEYA_VIDEO_RENDERER=software` asks, rather than through OpenGL and
/// IOSurfaces. Windows and Linux always use the software renderer.
#[cfg(target_os = "macos")]
pub(super) fn software_wanted() -> bool {
    std::env::var("HEYA_VIDEO_RENDERER").is_ok_and(|r| r == "software") || super::gl::gl().is_err()
}

/// The frame source of a new session.
fn new_source() -> Source {
    #[cfg(target_os = "macos")]
    if !software_wanted() {
        return Source::Surfaces(Arc::new(super::surface::Frames::default()));
    }
    Source::Pixels(Arc::new(Pixels::default()))
}

/// What draws a session's frames.
enum Producer {
    #[cfg(target_os = "macos")]
    OpenGl(super::render::Renderer),
    Software(software::Renderer),
}

impl Producer {
    fn start(api: &'static Api, handle: *mut Handle, source: &Source) -> Result<Producer, String> {
        match source {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => {
                super::render::Renderer::start(api, handle, frames.clone()).map(Producer::OpenGl)
            }
            Source::Pixels(pixels) => {
                software::Renderer::start(api, handle, pixels.clone()).map(Producer::Software)
            }
        }
    }

    fn stop(&mut self) {
        match self {
            #[cfg(target_os = "macos")]
            Producer::OpenGl(renderer) => renderer.stop(),
            Producer::Software(renderer) => renderer.stop(),
        }
    }
}

/// Starts a session and returns its ID: its player starts on a thread of
/// its own. Any other session stops first.
pub fn create() -> Result<u64, String> {
    let api = mpv::api()?;
    if let Some(reason) = unavailable() {
        return Err(reason);
    }
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let others: Vec<u64> = lock(sessions()).keys().copied().collect();
    for other in others {
        dispose(other);
    }
    let (sender, receiver) = mpsc::channel();
    let inner = Arc::new(Inner {
        commands: Mutex::new(sender),
        handle: OnceLock::new(),
        listeners: Mutex::new(Vec::new()),
        known: Mutex::new(Known::default()),
        stats: Mutex::new(None),
        seen: Mutex::new(None),
        source: new_source(),
        thread: Mutex::new(None),
    });
    let shared = inner.clone();
    let thread = std::thread::Builder::new()
        .name("heya-video-player".into())
        .spawn(move || Player::run(api, shared, receiver))
        .map_err(|e| format!("the player thread could not start: {e}"))?;
    *lock(&inner.thread) = Some(thread);
    lock(sessions()).insert(id, inner);
    Ok(id)
}

/// Stops session `id` and frees its player, threads and surfaces.
pub fn dispose(id: u64) {
    let Some(inner) = lock(sessions()).remove(&id) else {
        return;
    };
    inner.send(Command::Stop);
    let thread = lock(&inner.thread).take();
    // Joined elsewhere: closing waits for libmpv, which the engine thread
    // that calls this must not.
    if let Some(thread) = thread {
        drop(
            std::thread::Builder::new()
                .name("heya-video-close".into())
                .spawn(move || {
                    let _ = thread.join();
                }),
        );
    }
    lock(&inner.listeners).clear();
}

/// The frame source of session `id`, for its view.
pub fn source(id: u64) -> Option<Source> {
    session(id).map(|s| s.source.clone())
}

/// Updates of session `id`, starting with what it knows now.
pub fn listen(id: u64) -> Option<UnboundedReceiver<Update>> {
    let inner = session(id)?;
    let (sender, receiver) = unbounded();
    let known = lock(&inner.known).clone();
    let catch_up = [
        known.duration.map(Update::Duration),
        known.tracks.map(Update::Tracks),
        known.chapters.map(Update::Chapters),
        known.paused.map(Update::Pause),
        known.buffer.map(Update::Buffer),
        known
            .time
            .map(|(time, generation)| Update::Time(time, generation)),
    ];
    for update in catch_up.into_iter().flatten() {
        let _ = sender.unbounded_send(update);
    }
    lock(&inner.listeners).push(sender);
    Some(receiver)
}

pub fn load(id: u64, path: String, start: Option<f64>, options: Option<VideoLoad>, near: bool) {
    if let Some(s) = session(id) {
        s.send(Command::Load {
            path,
            start,
            options,
            near,
        });
    }
}

pub fn pause(id: u64, paused: bool) {
    if let Some(s) = session(id) {
        s.send(Command::Pause(paused));
    }
}

pub fn start_at(id: u64, at: Instant) {
    if let Some(s) = session(id) {
        s.send(Command::StartAt(at));
    }
}

pub fn seek_near(id: u64, seconds: f64) {
    if let Some(s) = session(id) {
        s.send(Command::SeekNear(seconds));
    }
}

pub fn seek(id: u64, seconds: f64) {
    if let Some(s) = session(id) {
        s.send(Command::Seek(seconds));
    }
}

pub fn volume(id: u64, volume: f64) {
    if let Some(s) = session(id) {
        s.send(Command::Volume(volume));
    }
}

pub fn mute(id: u64, muted: bool) {
    if let Some(s) = session(id) {
        s.send(Command::Mute(muted));
    }
}

pub fn speed(id: u64, speed: f64) {
    if let Some(s) = session(id) {
        s.send(Command::Speed(speed));
    }
}

pub fn subtitle_position(id: u64, position: f64) {
    if let Some(s) = session(id).filter(|_| position.is_finite()) {
        s.send(Command::SubtitlePosition(
            position.round().clamp(0.0, 100.0) as u8,
        ));
    }
}

pub fn subtitle_scale(id: u64, scale: f64) {
    if let Some(s) = session(id).filter(|_| scale.is_finite()) {
        s.send(Command::SubtitleScale(scale.clamp(0.5, 2.0)));
    }
}

pub fn subtitle_delay(id: u64, seconds: f64) {
    if let Some(s) = session(id).filter(|_| seconds.is_finite()) {
        s.send(Command::SubtitleDelay(seconds.clamp(-60.0, 60.0)));
    }
}

pub fn audio_delay(id: u64, seconds: f64) {
    if let Some(s) = session(id).filter(|_| seconds.is_finite()) {
        s.send(Command::AudioDelay(seconds.clamp(-5.0, 5.0)));
    }
}

pub fn subtitle_style(id: u64, style: &str) {
    let (border, color, size, shadow) = match style {
        "None" => ("outline-and-shadow", "#000000", 0.0, 1.0),
        "Outline" => ("outline-and-shadow", "#000000", 2.0, 1.0),
        // The box is the outline here, so a shadow would be a second box.
        "Box" => ("opaque-box", "#99000000", 4.0, 0.0),
        _ => return,
    };
    if let Some(s) = session(id) {
        s.send(Command::SubtitleStyle {
            border,
            color,
            size,
            shadow,
        });
    }
}

pub fn audio_track(id: u64, track: Option<i64>) {
    if let Some(s) = session(id) {
        s.send(Command::AudioTrack(track));
    }
}

pub fn subtitle_track(id: u64, track: Option<i64>) {
    if let Some(s) = session(id) {
        s.send(Command::SubtitleTrack(track));
    }
}

pub fn rendition(id: u64, rendition: Option<usize>) {
    if let Some(s) = session(id) {
        s.send(Command::Rendition(rendition));
    }
}

/// The newest statistics of session `id`, and a request to keep them fresh
/// for a few seconds (the overlay asks about once a second).
pub fn stats(id: u64) -> Option<VideoStats> {
    let s = session(id)?;
    s.send(Command::Stats);
    lock(&s.stats).clone()
}

/// The place now, between two reports as well. `None` while it loads or jumps.
pub fn place(id: u64) -> Option<f64> {
    let s = session(id)?;
    let seen = *lock(&s.seen);
    seen.map(|seen| seen.place(Instant::now()))
}

/// The player thread's own state.
struct Player {
    api: &'static Api,
    handle: *mut Handle,
    inner: Arc<Inner>,
    renderer: Option<Producer>,
    last_time: Option<Instant>,
    time: f64,
    stats_until: Option<Instant>,
    stats_at: Option<Instant>,
    /// Where the file being loaded starts, in seconds.
    start: Option<f64>,
    loading: bool,
    /// mpv can still deliver a previous file's events after accepting loadfile.
    expected_entry: Option<i64>,
    started_entry: Option<i64>,
    remote: Option<VideoLoad>,
    adaptive: Option<Adaptive>,
    transfer: Transfer,
    transfer_at: Option<Instant>,
    show_sidecar: bool,
    /// The downloaded subtitles of a converted stream. They stay on disk while
    /// the video plays: libass reads the fonts again when the track is chosen again.
    sidecar: Option<captions::Files>,
    /// Counts loads, so that a late download of an earlier one is dropped.
    captions_load: Arc<AtomicU64>,
    captions_pending: bool,
    /// The current file is open, so tracks can be added.
    opened: bool,
    seek_at: Option<Instant>,
    /// When the timeline last asked for a place, and where the film was before.
    drag: Option<(Instant, f64)>,
    /// A start that moves to the key frame before, if the decoder turns out slow.
    near_start: Option<f64>,
    start_near: bool,
    /// The pause state TSX asked for last (libmpv starts paused).
    wanted_pause: bool,
    /// The speed TSX asked for.
    speed: f64,
    timed: Timed,
    /// The last buffering report: whether it waited, and when.
    last_buffer: Option<(bool, Instant)>,
    ended: bool,
    subtitle_position: u8,
    /// Whether the software renderer's HDR filter was installed for this source.
    software_tone_map: Option<bool>,
    ready_pending: bool,
    #[cfg(target_os = "macos")]
    hdr_peak: Option<f32>,
}

impl Player {
    fn run(api: &'static Api, inner: Arc<Inner>, commands: mpsc::Receiver<Command>) {
        let software = matches!(inner.source, Source::Pixels(_));
        let handle = match open(api, software) {
            Ok(handle) => handle,
            Err(message) => {
                inner.emit(Update::Error(message, 0.0));
                return;
            }
        };
        let _ = inner.handle.set(Raw(handle));
        let mut player = Player {
            api,
            handle,
            inner: inner.clone(),
            renderer: None,
            last_time: None,
            time: 0.0,
            stats_until: None,
            stats_at: None,
            start: None,
            loading: false,
            expected_entry: None,
            started_entry: None,
            remote: None,
            adaptive: None,
            transfer: Transfer::default(),
            transfer_at: None,
            show_sidecar: false,
            sidecar: None,
            captions_load: Arc::default(),
            captions_pending: false,
            opened: false,
            seek_at: None,
            drag: None,
            near_start: None,
            start_near: false,
            wanted_pause: true,
            speed: 1.0,
            timed: Timed::default(),
            last_buffer: None,
            ended: false,
            subtitle_position: 100,
            software_tone_map: None,
            ready_pending: false,
            #[cfg(target_os = "macos")]
            hdr_peak: None,
        };
        // Keep mpv's preferred hardware paths for supported codecs. Skip failed
        // VideoToolbox setup and copy-back retries on chips without that decoder.
        #[cfg(target_os = "macos")]
        if let Some(value) = player.get(c"options/hwdec-codecs")
            && let Some(codecs) = value.text()
        {
            let available = codecs
                .split(',')
                .filter(|codec| hardware_decode_supported(codec) != Some(false))
                .collect::<Vec<_>>()
                .join(",");
            if available != codecs {
                player.set_text(c"options/hwdec-codecs", &available);
            }
        }
        match Producer::start(api, handle, &inner.source) {
            Ok(renderer) => player.renderer = Some(renderer),
            Err(message) => {
                inner.emit(Update::Error(message, 0.0));
                player.close();
                return;
            }
        }
        for (i, (name, format)) in OBSERVED.iter().enumerate() {
            // SAFETY: a live handle and a NUL-terminated property name.
            unsafe { (api.observe_property)(handle, i as u64 + 1, name.as_ptr(), *format) };
        }

        'run: loop {
            loop {
                match commands.try_recv() {
                    Ok(Command::Stop) | Err(mpsc::TryRecvError::Disconnected) => break 'run,
                    Ok(command) => player.command(command),
                    Err(mpsc::TryRecvError::Empty) => break,
                }
            }
            #[cfg(target_os = "macos")]
            player.update_output();
            player.refresh_stats();
            player.adapt();
            player.keep_time();
            let timeout = if player.stats_until.is_some() || player.adaptive.is_some() {
                0.5
            } else {
                5.0
            };
            #[cfg(target_os = "macos")]
            let timeout = if player.hdr_peak.is_some() {
                0.5
            } else {
                timeout
            };
            // The download reports on the channel without waking libmpv, whose
            // handle may be gone by then.
            let timeout = if player.captions_pending {
                0.1
            } else {
                timeout
            };
            let timeout = player
                .timed
                .next(Instant::now())
                .map_or(timeout, |due| due.as_secs_f64().min(timeout));
            // SAFETY: the handle is live until `close` below.
            let mut event = unsafe { (api.wait_event)(handle, timeout) };
            while !event.is_null() {
                // SAFETY: libmpv's event, valid until the next wait.
                let current = unsafe { &*event };
                if current.event_id == mpv::EVENT_NONE {
                    break;
                }
                if current.event_id == mpv::EVENT_SHUTDOWN {
                    break 'run;
                }
                player.event(current);
                // SAFETY: as above; zero timeout drains what is queued.
                event = unsafe { (api.wait_event)(handle, 0.0) };
            }
        }
        player.close();
    }

    /// Runs libmpv command `args`; libmpv's status (negative: an error).
    /// A seek while a file loads fails harmlessly, so only callers that
    /// care report it.
    fn run_command(&self, args: &[&str]) -> c_int {
        let Ok(owned): Result<Vec<CString>, _> = args.iter().map(|a| CString::new(*a)).collect()
        else {
            return -4; // MPV_ERROR_INVALID_PARAMETER
        };
        let mut pointers: Vec<*const c_char> = owned.iter().map(|a| a.as_ptr()).collect();
        pointers.push(ptr::null());
        // SAFETY: a NULL-terminated array of NUL-terminated strings.
        unsafe { (self.api.command)(self.handle, pointers.as_mut_ptr()) }
    }

    fn set_text(&self, name: &CStr, value: &str) {
        let Ok(value) = CString::new(value) else {
            return;
        };
        let mut pointer = value.as_ptr();
        // SAFETY: a string property set from a NUL-terminated string.
        unsafe {
            (self.api.set_property)(
                self.handle,
                name.as_ptr(),
                mpv::FORMAT_STRING,
                (&mut pointer as *mut *const c_char).cast(),
            )
        };
    }

    fn set_number(&self, name: &CStr, mut value: f64) {
        // SAFETY: a double property set from a double.
        unsafe {
            (self.api.set_property)(
                self.handle,
                name.as_ptr(),
                mpv::FORMAT_DOUBLE,
                (&mut value as *mut f64).cast(),
            )
        };
    }

    fn set_flag(&self, name: &CStr, value: bool) {
        let mut flag: c_int = value.into();
        // SAFETY: a flag property set from an int.
        unsafe {
            (self.api.set_property)(
                self.handle,
                name.as_ptr(),
                mpv::FORMAT_FLAG,
                (&mut flag as *mut c_int).cast(),
            )
        };
    }

    fn command(&mut self, command: Command) {
        match command {
            Command::Load {
                path,
                start,
                options,
                near,
            } => {
                // Network diagnostics can contain signed URLs. The player still
                // receives structured errors via EVENT_END_FILE.
                let level = if path.contains("://") {
                    c"no"
                } else {
                    c"error"
                };
                // SAFETY: a live handle and a static NUL-terminated level.
                unsafe { (self.api.request_log_messages)(self.handle, level.as_ptr()) };
                let previous_target = self
                    .adaptive
                    .as_ref()
                    .and_then(|a| self.remote.as_ref()?.renditions.get(a.index))
                    .map(|r| r.kbps);
                self.adaptive = options
                    .as_ref()
                    .filter(|o| o.renditions.len() > 1)
                    .map(|o| {
                        let fixed = o
                            .rendition
                            .map(|n| n as usize)
                            .filter(|n| *n < o.renditions.len());
                        let now = Instant::now();
                        let mut adaptive = Adaptive::new(fixed, now);
                        if fixed.is_none()
                            && let Some(previous) = previous_target
                            && let Some(index) =
                                o.renditions.iter().position(|r| r.kbps <= previous)
                        {
                            adaptive.switched(index, now);
                        }
                        adaptive
                    });
                self.show_sidecar = options
                    .as_ref()
                    .is_some_and(|o| o.subtitle_url.is_some() || o.styled_subtitle_url.is_some());
                self.remote = options;
                self.fetch_captions();
                let path = self
                    .adaptive
                    .as_ref()
                    .and_then(|a| self.remote.as_ref()?.renditions.get(a.index))
                    .map_or(path, |r| r.url.clone());
                self.open_path(&path, start);
                self.start_near = near;
            }
            Command::Pause(paused) => {
                self.forget_time();
                if !paused {
                    self.timed.played();
                }
                self.pause(paused);
            }
            Command::StartAt(at) => {
                self.forget_time();
                self.timed.wait_for(at);
            }
            Command::Seek(seconds) => {
                self.drag = None;
                self.seek(seconds, "exact");
            }
            Command::SeekNear(seconds) => {
                // An exact jump decodes everything since the last key frame. In 4K that
                // takes seconds without a hardware decoder. Short steps stay exact, or
                // they could land where they started.
                // A drag sends many places. What counts is the way from where it began.
                let began = match self.drag {
                    Some((last, began)) if last.elapsed() < Duration::from_secs(1) => began,
                    _ => self.time,
                };
                self.drag = Some((Instant::now(), began));
                let far = (seconds - began).abs() > 30.0;
                let near = far && self.decodes_slowly();
                self.seek(seconds, if near { "keyframes" } else { "exact" });
            }
            Command::Volume(volume) => {
                self.set_number(c"volume", (volume * 100.0).clamp(0.0, 100.0))
            }
            Command::Mute(muted) => self.set_flag(c"mute", muted),
            Command::Speed(speed) => {
                self.timed.cancel();
                self.speed = speed.clamp(0.25, 4.0);
                self.set_number(c"speed", self.speed);
            }
            Command::SubtitlePosition(position) => {
                if self.subtitle_position != position {
                    self.subtitle_position = position;
                    self.set_text(c"sub-pos", &position.to_string());
                }
            }
            Command::SubtitleScale(scale) => self.set_number(c"sub-scale", scale),
            Command::SubtitleDelay(seconds) => self.set_number(c"sub-delay", seconds),
            Command::AudioDelay(seconds) => self.set_number(c"audio-delay", seconds),
            // Plain text options apply to both renderers. Leave ASS overrides alone
            // so libass keeps the track's own borders, colors and positioning.
            Command::SubtitleStyle {
                border,
                color,
                size,
                shadow,
            } => {
                self.set_text(c"sub-border-style", border);
                self.set_text(c"sub-border-color", color);
                self.set_number(c"sub-border-size", size);
                self.set_number(c"sub-shadow-offset", shadow);
            }
            Command::AudioTrack(track) => {
                if let Some(remote) = &mut self.remote {
                    remote.audio_stream = track.map(|t| t as f64);
                    self.select_stream("audio", c"aid", track.map(|t| t as f64));
                } else {
                    self.set_text(c"aid", &track.map_or("no".into(), |t| t.to_string()));
                }
            }
            Command::SubtitleTrack(track) => {
                self.show_sidecar = track.is_some();
                if let Some(remote) = &mut self.remote {
                    remote.subtitle_stream = track.map(|t| t as f64);
                    self.select_stream("sub", c"sid", track.map(|t| t as f64));
                } else {
                    self.set_text(c"sid", &track.map_or("no".into(), |t| t.to_string()));
                }
            }
            Command::Rendition(fixed) => {
                if let (Some(a), Some(remote)) = (&mut self.adaptive, &self.remote)
                    && fixed.is_none_or(|n| n < remote.renditions.len())
                    && let Some(index) = a.select(fixed, Instant::now())
                {
                    self.switch_rendition(index);
                }
            }
            Command::Captions(load, files) => {
                if load != self.captions_load.load(Ordering::Relaxed) {
                    return;
                }
                self.captions_pending = false;
                self.sidecar = files;
                if self.sidecar.is_none() {
                    self.inner.emit(Update::Error(
                        "The selected subtitles could not load.".into(),
                        self.generation(),
                    ));
                } else if self.opened {
                    self.add_captions();
                }
            }
            Command::Stats => {
                let first = self.stats_until.is_none();
                self.stats_until = Some(Instant::now() + STATS_WINDOW);
                if first {
                    self.stats_at = None;
                }
            }
            Command::Stop => {}
        }
    }

    /// Downloads the subtitles of a converted stream beside the video.
    fn fetch_captions(&mut self) {
        let load = self.captions_load.fetch_add(1, Ordering::Relaxed) + 1;
        self.sidecar = None;
        self.captions_pending = false;
        let Some(remote) = self.remote.as_ref().filter(|_| self.show_sidecar) else {
            return;
        };
        let from = captions::Addresses {
            plain: remote.subtitle_url.clone(),
            styled: remote.styled_subtitle_url.clone(),
            fonts: remote.subtitle_fonts_url.clone(),
        };
        let newest = self.captions_load.clone();
        let commands = lock(&self.inner.commands).clone();
        self.captions_pending = std::thread::Builder::new()
            .name("heya-video-subtitles".into())
            .spawn(move || {
                let files = captions::fetch(&from, || newest.load(Ordering::Relaxed) == load);
                let _ = commands.send(Command::Captions(load, files));
            })
            .is_ok();
    }

    fn open_path(&mut self, path: &str, start: Option<f64>) {
        self.opened = false;
        self.ready_pending = false;
        self.forget_time();
        self.timed.opened();
        self.transfer = Transfer::default();
        self.transfer_at = None;
        self.last_buffer = None;
        self.ended = false;
        *lock(&self.inner.seen) = None;
        self.loading = true;
        self.near_start = None;
        self.seek_at = None;
        self.start = start.filter(|s| s.is_finite() && *s >= 0.0).or(Some(0.0));
        self.time = self.start.unwrap_or(0.0);
        self.set_flag(c"pause", self.wanted_pause);
        self.set_text(c"aid", "auto");
        self.set_text(c"sid", if self.remote.is_some() { "no" } else { "auto" });
        let status = self.run_command(&["loadfile", path, "replace"]);
        if status < 0 {
            self.loading = false;
            self.ended = true;
            self.inner.emit(Update::Error(
                format!("The video could not load: {}", self.api.error(status)),
                self.generation(),
            ));
        } else {
            self.expected_entry =
                self.get(c"playlist")
                    .and_then(|list| match list.items().last()?.get("id")? {
                        Value::Int(id) => Some(*id),
                        _ => None,
                    });
        }
    }

    fn switch_rendition(&mut self, index: usize) {
        if let (Some(a), Some(remote)) = (&mut self.adaptive, &self.remote)
            && let Some(variant) = remote.renditions.get(index)
        {
            let path = variant.url.clone();
            a.switched(index, Instant::now());
            self.open_path(&path, Some(self.time));
        }
    }

    fn try_lower_rendition(&mut self) -> bool {
        let Some(index) = self
            .adaptive
            .as_ref()
            .and_then(|a| a.lower(&self.remote.as_ref()?.renditions))
        else {
            return false;
        };
        if let Some(a) = &mut self.adaptive {
            a.reason = "Stream interrupted";
        }
        self.switch_rendition(index);
        true
    }

    fn finish(&mut self) {
        if self.loading || self.ended {
            return;
        }
        // A failed HLS segment can make the demuxer report EOF before the
        // session's end. Keep the saved position and try a smaller rendition.
        if self
            .remote
            .as_ref()
            .is_some_and(|o| self.time + 1.5 < o.duration)
        {
            if !self.try_lower_rendition() {
                self.ended = true;
                self.inner.emit(Update::Error(
                    "The stream ended early.".into(),
                    self.generation(),
                ));
            }
        } else {
            self.ended = true;
            self.inner
                .emit(Update::End("eof".into(), self.generation()));
        }
    }

    fn generation(&self) -> f64 {
        self.remote
            .as_ref()
            .and_then(|load| load.generation)
            .unwrap_or_default()
    }

    /// A picture larger than 1080p that the processor decodes.
    fn decodes_slowly(&self) -> bool {
        self.get(c"width")
            .and_then(|v| v.number())
            .is_some_and(|width| width > 1920.0)
            && self
                .get(c"hwdec-current")
                .as_ref()
                .and_then(Value::text)
                .is_none_or(|decoder| decoder == "no")
    }

    /// Keeps the place that `place` answers with.
    fn see(&self, seconds: f64) {
        *lock(&self.inner.seen) = Some(Seen {
            seconds,
            at: Instant::now(),
            speed: if self.wanted_pause { 0.0 } else { self.speed },
        });
    }

    fn pause(&mut self, paused: bool) {
        self.wanted_pause = paused;
        if paused {
            // It stands from here on.
            if let Some(seen) = &mut *lock(&self.inner.seen) {
                let now = Instant::now();
                *seen = Seen {
                    seconds: seen.place(now),
                    at: now,
                    speed: 0.0,
                };
            }
        }
        if paused {
            self.transfer = Transfer::default();
            if let Some(a) = &mut self.adaptive {
                a.reset(Instant::now());
            }
        }
        if !paused && self.ended {
            // Playing again after the end starts over.
            self.ended = false;
            self.run_command(&["seek", "0", "absolute", "exact"]);
        }
        self.set_flag(c"pause", paused);
    }

    /// Starts at the time that was asked for, then checks that the film keeps it.
    fn keep_time(&mut self) {
        let now = Instant::now();
        if self.timed.starts(now, self.time) {
            self.pause(false);
        }
        if self.timed.checks(now) {
            let time = self.get(c"time-pos").and_then(|v| v.number());
            match time.and_then(|time| self.timed.measured(Instant::now(), time, self.speed)) {
                Some(nudge) => self.set_number(c"speed", self.speed * nudge.factor),
                None => {
                    self.timed.keep();
                }
            }
        }
        if self.timed.settled(now) {
            self.set_number(c"speed", self.speed);
        }
    }

    /// Drops a start that waits, and the change of speed that followed the last one.
    fn forget_time(&mut self) {
        if self.timed.cancel() {
            self.set_number(c"speed", self.speed);
        }
    }

    fn seek(&mut self, seconds: f64, precision: &str) {
        // A start that waits still comes. One that came can no longer be measured.
        if self.timed.keep() {
            self.set_number(c"speed", self.speed);
        }
        self.ended = false;
        self.near_start = None;
        self.start_near = false;
        self.transfer = Transfer::default();
        if let Some(a) = &mut self.adaptive {
            a.reset(Instant::now());
        }
        self.seek_at = Some(Instant::now());
        *lock(&self.inner.seen) = None;
        self.time = seconds.max(0.0);
        if self.loading && self.start.is_some() {
            self.start = Some(self.time);
        } else {
            let target = format!("{:.3}", self.time);
            if self.run_command(&["seek", &target, "absolute", precision]) >= 0 {
                self.loading = true;
            }
        }
    }

    fn adapt(&mut self) {
        let now = Instant::now();
        if self.ended
            || self.wanted_pause
            || self
                .seek_at
                .is_some_and(|at| at.elapsed() < Duration::from_secs(3))
        {
            return;
        }
        let Some(remote) = &self.remote else { return };
        let ready = self.adaptive.as_ref().is_some_and(|a| a.ready(now));
        if !ready
            && (self.stats_until.is_none()
                || self
                    .transfer_at
                    .is_some_and(|at| at.elapsed() < Duration::from_secs(1)))
        {
            return;
        }
        let waiting = self
            .get(c"paused-for-cache")
            .and_then(|v| v.flag())
            .unwrap_or(false);
        let seconds = self
            .get(c"demuxer-cache-duration")
            .and_then(|v| v.number())
            .unwrap_or(0.0);
        // Idle caches can retain the speed of an earlier read.
        let idle = self
            .get(c"demuxer-cache-idle")
            .and_then(|v| v.flag())
            .unwrap_or(false);
        let cursor = self.get(c"stream-pos").and_then(|v| v.number());
        let input = self
            .get(c"demuxer-cache-state")
            .and_then(|v| v.get("raw-input-rate")?.number())
            .or_else(|| self.get(c"cache-speed").and_then(|v| v.number()));
        self.transfer_at = Some(now);
        let speed = self
            .transfer
            .sample(now, cursor, input, idle || self.loading);
        if !ready || remote.duration > 0.0 && remote.duration - self.time < 5.0 {
            return;
        }
        let pace = self
            .get(c"speed")
            .and_then(|v| v.number())
            .unwrap_or(1.0)
            .clamp(0.25, 4.0);
        let Some(a) = &mut self.adaptive else { return };
        if let Some(index) = a.sample(
            now,
            &remote.renditions,
            self.loading,
            waiting,
            seconds / pace,
            speed / pace,
        ) {
            self.switch_rendition(index);
        }
    }

    fn select_stream(&self, kind: &str, property: &CStr, stream: Option<f64>) {
        let Some(index) = stream else {
            self.set_text(property, "no");
            return;
        };
        if let Some(id) = self
            .get(c"track-list")
            .and_then(|list| stream_track(&list, kind, index))
        {
            self.set_text(property, &id.to_string());
        } else if !self.loading {
            self.inner.emit(Update::Error(
                "The selected track is unavailable.".into(),
                self.generation(),
            ));
        }
    }

    fn select_remote_tracks(&self) {
        let Some(remote) = &self.remote else { return };
        if let Some(list) = self.get(c"track-list") {
            if let Some(id) = remote
                .audio_stream
                .and_then(|index| stream_track(&list, "audio", index))
            {
                self.set_text(c"aid", &id.to_string());
            }
            if let Some(id) = remote
                .subtitle_stream
                .and_then(|index| stream_track(&list, "sub", index))
            {
                self.set_text(c"sid", &id.to_string());
            }
        }
    }

    /// Adds the downloaded subtitles to the open file.
    fn add_captions(&self) {
        let (Some(remote), Some(files)) = (&self.remote, &self.sidecar) else {
            return;
        };
        // libass reads this folder when the track starts.
        let fonts = files.fonts.as_deref().map(|path| path.to_string_lossy());
        self.set_text(c"sub-fonts-dir", fonts.as_deref().unwrap_or(""));
        let mode = if self.show_sidecar { "select" } else { "auto" };
        let title = remote
            .subtitle_title
            .as_deref()
            .filter(|s| !s.trim().is_empty() && !s.contains("ticket="))
            .unwrap_or("Subtitles");
        let language = remote.subtitle_language.as_deref().unwrap_or("");
        let path = files.subtitles.to_string_lossy();
        if self.run_command(&["sub-add", &path, mode, title, language]) < 0 {
            self.inner.emit(Update::Error(
                "The selected subtitles could not load.".into(),
                self.generation(),
            ));
        }
        if !self.show_sidecar {
            self.set_text(c"sid", "no");
        }
    }

    fn event(&mut self, event: &mpv::Event) {
        match event.event_id {
            mpv::EVENT_PROPERTY_CHANGE if !event.data.is_null() => {
                // SAFETY: a property change carries an `mpv_event_property`.
                let property = unsafe { &*(event.data as *const mpv::EventProperty) };
                self.property(event.reply_userdata, property);
            }
            mpv::EVENT_PLAYBACK_RESTART
                if self.start.is_none()
                    && !self.ended
                    && (self.expected_entry.is_none()
                        || self.started_entry == self.expected_entry) =>
            {
                if std::mem::take(&mut self.ready_pending) {
                    self.inner.emit(Update::Ready(self.generation()));
                }
                // After a seek or a load: report the new position at once.
                self.loading = false;
                self.near_start = None;
                self.last_time = None;
                if let Some(time) = self.get(c"time-pos").and_then(|v| v.number()) {
                    self.time = time;
                    self.see(time);
                }
                self.inner.emit(Update::Time(self.time, self.generation()));
            }
            mpv::EVENT_START_FILE if !event.data.is_null() => {
                // SAFETY: a start-file event carries an `mpv_event_start_file`.
                let start = unsafe { &*(event.data as *const mpv::EventStartFile) };
                self.started_entry = Some(start.playlist_entry_id);
                if self.expected_entry.is_some() && self.expected_entry != self.started_entry {
                    return;
                }
                self.ended = false;
                if self.software_tone_map.take() == Some(true) {
                    self.run_command(&["vf", "remove", "@heya-tonemap"]);
                }
            }
            mpv::EVENT_FILE_LOADED
                if self.expected_entry.is_none() || self.started_entry == self.expected_entry =>
            {
                self.ready_pending = true;
                self.opened = true;
                if !self.wanted_pause {
                    self.timed.played();
                }
                // `keep-open` pauses where a stream broke off, and pauses again
                // while that one is still loaded, so ask once more here.
                self.set_flag(c"pause", self.wanted_pause);
                self.select_remote_tracks();
                self.add_captions();
                // A resume position inside the file; past its end it starts over.
                // A seek while the file loaded is taken as asked, also to the end.
                let duration = self
                    .get(c"duration")
                    .and_then(|v| v.number())
                    .unwrap_or(0.0);
                let asked = self.seek_at.is_some();
                if let Some(start) = self
                    .start
                    .take()
                    .filter(|s| *s > 0.0 && (asked || *s < duration - 0.2))
                {
                    let target = format!("{start:.3}");
                    self.run_command(&["seek", &target, "absolute", "exact"]);
                    self.near_start = std::mem::take(&mut self.start_near).then_some(start);
                }
            }
            mpv::EVENT_VIDEO_RECONFIG => {
                // The first decoded frame tells which decoder it is. The exact start is
                // still on its way then, and nothing of it has been shown.
                if self.near_start.is_some() && self.get(c"video-params/w").is_some() {
                    let start = self.near_start.take().unwrap_or_default();
                    if self.decodes_slowly() {
                        let target = format!("{start:.3}");
                        self.run_command(&["seek", &target, "absolute", "keyframes"]);
                    }
                }
                self.configure_software_hdr();
                #[cfg(target_os = "macos")]
                if matches!(self.inner.source, Source::Surfaces(_)) {
                    let params = self.get(c"video-params");
                    let source = params
                        .as_ref()
                        .and_then(|v| v.get("gamma"))
                        .and_then(Value::text);
                    self.hdr_peak = matches!(source, Some("pq" | "hlg")).then(|| {
                        params
                            .as_ref()
                            .and_then(|v| v.get("sig-peak"))
                            .and_then(Value::number)
                            .filter(|peak| peak.is_finite() && *peak > 1.0)
                            .map_or(1000.0, |peak| (peak * 203.0).clamp(203.0, 10000.0) as f32)
                    });
                    self.update_output();
                }
            }
            mpv::EVENT_END_FILE if !event.data.is_null() => {
                // SAFETY: an end-of-file event carries an `mpv_event_end_file`.
                let end = unsafe { &*(event.data as *const mpv::EventEndFile) };
                if self
                    .expected_entry
                    .is_some_and(|id| id != end.playlist_entry_id)
                {
                    return;
                }
                match end.reason {
                    mpv::END_FILE_REASON_ERROR => {
                        if !self.try_lower_rendition() {
                            self.loading = false;
                            self.ended = true;
                            self.inner.emit(Update::Error(
                                format!("The video could not play: {}", self.api.error(end.error)),
                                self.generation(),
                            ));
                        }
                    }
                    mpv::END_FILE_REASON_EOF => self.finish(),
                    mpv::END_FILE_REASON_STOP | mpv::END_FILE_REASON_QUIT => {}
                    _ if !self.loading => self
                        .inner
                        .emit(Update::End("other".into(), self.generation())),
                    _ => {}
                }
            }
            mpv::EVENT_LOG_MESSAGE if !event.data.is_null() => {
                // Errors reach stderr, for `nsh dev`'s log.
                #[repr(C)]
                struct Log {
                    prefix: *const c_char,
                    level: *const c_char,
                    text: *const c_char,
                }
                // SAFETY: a log event carries an `mpv_event_log_message`.
                let log = unsafe { &*(event.data as *const Log) };
                if !log.prefix.is_null() && !log.text.is_null() {
                    // SAFETY: NUL-terminated strings libmpv owns.
                    let (prefix, text) =
                        unsafe { (CStr::from_ptr(log.prefix), CStr::from_ptr(log.text)) };
                    // libmpv can include signed input URLs in diagnostics.
                    let text = text.to_string_lossy();
                    if !text.contains("ticket=") && !text.contains("://") {
                        eprint!("[mpv {}] {}", prefix.to_string_lossy(), text);
                    }
                }
            }
            _ => {}
        }
    }

    fn property(&mut self, id: u64, property: &mpv::EventProperty) {
        let name = OBSERVED.get(id.wrapping_sub(1) as usize).map(|(n, _)| *n);
        let Some(name) = name else { return };
        let data = property.data;
        let format = property.format;
        // SAFETY: the data's type is the one `format` names.
        let double = || {
            (format == mpv::FORMAT_DOUBLE && !data.is_null())
                .then(|| unsafe { *(data as *const f64) })
        };
        // SAFETY: as above.
        let flag = || {
            (format == mpv::FORMAT_FLAG && !data.is_null())
                .then(|| unsafe { *(data as *const c_int) } != 0)
        };
        // SAFETY: as above.
        let int = || {
            (format == mpv::FORMAT_INT64 && !data.is_null())
                .then(|| unsafe { *(data as *const i64) })
        };
        // SAFETY: as above; the node is copied before libmpv frees it.
        let node = || {
            (format == mpv::FORMAT_NODE && !data.is_null())
                .then(|| unsafe { Value::from_node(&*(data as *const mpv::Node)) })
        };
        match name.to_bytes() {
            b"time-pos" => {
                let Some(time) = double() else { return };
                if self.loading || self.ended {
                    return;
                }
                self.time = time;
                self.see(time);
                let due = self
                    .last_time
                    .is_none_or(|at| at.elapsed() >= TIME_INTERVAL);
                if due {
                    self.last_time = Some(Instant::now());
                    self.inner.emit(Update::Time(time, self.generation()));
                }
            }
            b"duration" => {
                if let Some(duration) = double() {
                    self.inner.emit(Update::Duration(duration));
                }
            }
            b"pause" => {
                if let Some(paused) = flag()
                    && !self.loading
                {
                    // `keep-open` pauses on the last frame by itself; after a
                    // seek to the end while paused it never sets `eof-reached`.
                    // A stream that broke off pauses the same way, far from the end,
                    // and `eof-reached` does not always follow. A pause that was
                    // asked for and taken back is over by now.
                    let stands = || self.get(c"pause").and_then(|v| v.flag()) == Some(true);
                    if paused
                        && !self.wanted_pause
                        && !self.ended
                        && (self.near_end() || (self.remote.is_some() && stands()))
                    {
                        self.finish();
                    }
                    if !self.loading && !(self.ended && self.remote.is_some()) {
                        self.inner.emit(Update::Pause(paused));
                        self.inner.emit(Update::Time(self.time, self.generation()));
                    }
                }
            }
            b"paused-for-cache"
            | b"cache-buffering-state"
            | b"demuxer-cache-duration"
            | b"seeking" => {
                let _ = (int(), flag());
                self.buffer();
            }
            b"track-list" => {
                if let Some(list) = node() {
                    self.inner.emit(Update::Tracks(tracks(&list)));
                }
            }
            b"chapter-list" => {
                if let Some(list) = node() {
                    self.inner.emit(Update::Chapters(chapters(&list)));
                }
            }
            b"eof-reached" if flag() == Some(true) => self.finish(),
            _ => {}
        }
    }

    /// The position is within half a second of the file's end.
    fn near_end(&self) -> bool {
        let duration = self.get(c"duration").and_then(|v| v.number());
        duration.is_some_and(|d| d > 0.0 && self.time >= d - 0.5)
    }

    /// Reports whether the player waits for data, and what it holds: at
    /// once when waiting starts or stops, else at most once a second.
    fn buffer(&mut self) {
        let buffering = self
            .get(c"paused-for-cache")
            .and_then(|v| v.flag())
            .unwrap_or(false);
        let quiet = self
            .last_buffer
            .is_some_and(|(was, at)| was == buffering && at.elapsed() < Duration::from_secs(1));
        if quiet {
            return;
        }
        self.last_buffer = Some((buffering, Instant::now()));
        let percent = self
            .get(c"cache-buffering-state")
            .and_then(|v| v.number())
            .unwrap_or(100.0);
        let seconds = self
            .get(c"demuxer-cache-duration")
            .and_then(|v| v.number())
            .unwrap_or(0.0);
        self.inner.emit(Update::Buffer(VideoBuffer {
            buffering,
            percent,
            seconds,
        }));
    }

    /// Property `name` as a value; `None` while unavailable.
    fn get(&self, name: &CStr) -> Option<Value> {
        let mut node = mpv::Node {
            u: mpv::NodeValue { int64: 0 },
            format: mpv::FORMAT_NONE,
        };
        // SAFETY: a node out-parameter, freed below.
        let status = unsafe {
            (self.api.get_property)(
                self.handle,
                name.as_ptr(),
                mpv::FORMAT_NODE,
                (&mut node as *mut mpv::Node).cast::<c_void>(),
            )
        };
        if status < 0 {
            return None;
        }
        // SAFETY: libmpv filled the node; it is copied, then freed.
        let value = unsafe { Value::from_node(&node) };
        // SAFETY: as above.
        unsafe { (self.api.free_node_contents)(&mut node) };
        Some(value)
    }

    /// Refreshes the statistics about twice a second while asked for.
    fn refresh_stats(&mut self) {
        let Some(until) = self.stats_until else {
            return;
        };
        let now = Instant::now();
        if now > until {
            self.stats_until = None;
            return;
        }
        if self
            .stats_at
            .is_some_and(|at| now.duration_since(at) < Duration::from_millis(450))
        {
            return;
        }
        self.stats_at = Some(now);
        let text = |name: &CStr| self.get(name).and_then(|v| v.text().map(str::to_owned));
        let number = |name: &CStr| self.get(name).and_then(|v| v.number());
        let video = self
            .get(c"video-dec-params")
            .or_else(|| self.get(c"video-params"));
        let field = |key: &str| video.as_ref().and_then(|v| v.get(key));
        let audio = self.get(c"audio-params");
        let audio_field = |key: &str| audio.as_ref().and_then(|v| v.get(key));
        let (rendered, size) = self.inner.source.drawn();
        let surface = size.map(|(w, h)| format!("{w}×{h}"));
        let (hdr, display_headroom, sampled_peak) = match &self.inner.source {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => {
                let state = frames.lock();
                let active = state.hdr.as_ref().filter(|(output, _)| output.visible());
                (
                    active.is_some(),
                    state.display.as_ref().and_then(|output| output.headroom()),
                    active.and_then(|(output, _)| output.sampled_peak()),
                )
            }
            Source::Pixels(_) => (false, None, None),
        };
        let video_format = text(c"video-format");
        let stats = VideoStats {
            file_format: text(c"file-format"),
            video_codec: text(c"video-codec"),
            #[cfg(target_os = "macos")]
            hardware_decode_supported: video_format.as_deref().and_then(hardware_decode_supported),
            #[cfg(not(target_os = "macos"))]
            hardware_decode_supported: None,
            video_format,
            sampled_peak,
            width: field("w").and_then(Value::number),
            height: field("h").and_then(Value::number),
            pixel_format: field("pixelformat")
                .and_then(Value::text)
                .map(str::to_owned),
            hardware_pixel_format: field("hw-pixelformat")
                .and_then(Value::text)
                .map(str::to_owned),
            color_matrix: field("colormatrix")
                .and_then(Value::text)
                .map(str::to_owned),
            color_levels: field("colorlevels")
                .and_then(Value::text)
                .map(str::to_owned),
            primaries: field("primaries").and_then(Value::text).map(str::to_owned),
            gamma: field("gamma").and_then(Value::text).map(str::to_owned),
            signal_peak: field("sig-peak").and_then(Value::number),
            estimated_fps: number(c"estimated-vf-fps"),
            container_fps: number(c"container-fps"),
            hwdec_current: text(c"hwdec-current"),
            frame_drop_count: number(c"frame-drop-count"),
            decoder_frame_drop_count: number(c"decoder-frame-drop-count"),
            delayed_frame_count: number(c"vo-delayed-frame-count"),
            video_bitrate: number(c"video-bitrate"),
            transfer_bps: self.transfer.rate().map(|bytes| bytes * 8.0),
            target_kbps: self
                .adaptive
                .as_ref()
                .and_then(|a| self.remote.as_ref()?.renditions.get(a.index))
                .map(|r| r.kbps),
            quality_decision: self.adaptive.as_ref().map(|a| a.reason.into()),
            file_size: number(c"file-size").filter(|n| *n > 0.0),
            output_range: Some(if hdr { "HDR (EDR)" } else { "SDR" }.into()),
            display_headroom,
            tone_mapping: match field("gamma").and_then(Value::text) {
                _ if hdr => None,
                Some("pq" | "hlg") => Some(
                    match self.software_tone_map {
                        Some(true) => "SDR (software tone mapping)",
                        Some(false) => "Software tone mapping unavailable",
                        None if matches!(self.inner.source, Source::Pixels(_)) => {
                            "Software tone mapping pending"
                        }
                        None => "SDR (OpenGL tone mapping)",
                    }
                    .into(),
                ),
                _ => None,
            },
            audio_codec_name: text(c"audio-codec-name"),
            audio_format: audio_field("format")
                .and_then(Value::text)
                .map(str::to_owned),
            audio_sample_rate: audio_field("samplerate").and_then(Value::number),
            audio_channels: audio_field("hr-channels")
                .or_else(|| audio_field("channels"))
                .and_then(Value::text)
                .map(str::to_owned),
            audio_channel_count: audio_field("channel-count").and_then(Value::number),
            audio_bitrate: number(c"audio-bitrate"),
            cache_seconds: number(c"demuxer-cache-duration"),
            avsync: number(c"avsync"),
            position: number(c"time-pos"),
            duration: number(c"duration"),
            speed: number(c"speed"),
            renderer: Some(self.inner.source.label().into()),
            rendered_frames: Some(rendered as f64),
            surface,
        };
        *lock(&self.inner.stats) = Some(stats);
    }

    #[cfg(target_os = "macos")]
    fn update_output(&self) {
        let Source::Surfaces(frames) = &self.inner.source else {
            return;
        };
        let mut state = frames.lock();
        let mut target = state
            .display
            .clone()
            .filter(|display| display.capable())
            .zip(self.hdr_peak);
        match (&state.hdr, &target) {
            (None, None) => return,
            (Some((old, peak)), Some((new, next))) if Arc::ptr_eq(old, new) && peak == next => {
                return;
            }
            _ => {}
        }
        // Never hold the frame lock during libmpv calls. Its update callback
        // may need the same lock to signal a redraw.
        state.switching = true;
        drop(state);
        let apply = |options: &[(&CStr, &CStr)]| {
            let mut ok = true;
            for &(name, value) in options {
                let mut raw = value.as_ptr();
                // SAFETY: valid constant property strings on the control thread.
                let result = unsafe {
                    (self.api.set_property)(
                        self.handle,
                        name.as_ptr(),
                        mpv::FORMAT_STRING,
                        (&mut raw as *mut *const c_char).cast(),
                    )
                };
                ok &= result >= 0;
            }
            ok
        };
        if target.is_some() && !apply(&HDR_TARGET) {
            if let Some((output, _)) = target.take() {
                output.fail();
            }
        }
        if target.is_none() {
            apply(&TONE_MAPPING);
        }
        frames.set_hdr(target);
    }

    fn configure_software_hdr(&mut self) {
        if !matches!(self.inner.source, Source::Pixels(_)) || self.software_tone_map.is_some() {
            return;
        }
        let source = self.get(c"video-dec-params");
        if !matches!(
            source
                .as_ref()
                .and_then(|v| v.get("gamma"))
                .and_then(Value::text),
            Some("pq" | "hlg")
        ) {
            return;
        }
        // The software render API scales and composites subtitles. Map the
        // video before that step so SDR subtitles keep their original colors.
        // Resize in YUV before converting to the floating-point intermediate.
        let size = r"w=min(iw\,1920):h=min(ih\,1080):force_original_aspect_ratio=decrease:force_divisible_by=2";
        let filter = format!(
            "@heya-tonemap:lavfi=[scale={size}:flags=fast_bilinear,scale=out_transfer=linear,format=gbrpf32le,tonemap=mobius,scale=out_primaries=bt709:out_transfer=bt709:out_color_matrix=bt709,format=yuv420p]"
        );
        self.software_tone_map = Some(self.run_command(&["vf", "add", &filter]) >= 0);
    }

    fn close(&mut self) {
        // The render context goes before the player, as libmpv requires.
        if let Some(mut renderer) = self.renderer.take() {
            renderer.stop();
        }
        // SAFETY: nothing uses the handle after this thread ends; commands
        // sent later fail on the closed channel.
        unsafe { (self.api.terminate_destroy)(self.handle) };
    }
}

#[cfg(target_os = "macos")]
const HDR_TARGET: [(&CStr, &CStr); 5] = [
    (c"target-prim", c"bt.2020"),
    (c"target-trc", c"pq"),
    (c"target-peak", c"10000"),
    (c"tone-mapping", c"auto"),
    (c"dither-depth", c"no"),
];

const TONE_MAPPING: [(&CStr, &CStr); 5] = [
    (c"target-peak", c"auto"),
    (c"target-prim", c"bt.709"),
    (c"target-trc", c"srgb"),
    (c"tone-mapping", c"mobius"),
    (c"dither-depth", c"8"),
];

#[cfg(target_os = "macos")]
pub(super) fn tone_mapping_available() -> bool {
    static SUPPORTED: OnceLock<bool> = OnceLock::new();
    *SUPPORTED.get_or_init(|| {
        let Ok(api) = mpv::api() else { return false };
        numeric_locale();
        // Check the installed libmpv's option table before advertising an
        // SDR target. No media or GPU context is opened by this handle.
        // SAFETY: this handle is local, uninitialized and destroyed once.
        unsafe {
            let handle = (api.create)();
            if handle.is_null() {
                return false;
            }
            let supported = TONE_MAPPING.iter().all(|(name, value)| {
                (api.set_option_string)(handle, name.as_ptr(), value.as_ptr()) >= 0
            });
            (api.terminate_destroy)(handle);
            supported
        }
    })
}

fn numeric_locale() {
    static SET: std::sync::Once = std::sync::Once::new();
    unsafe extern "C" {
        fn setlocale(category: c_int, locale: *const c_char) -> *mut c_char;
    }
    #[cfg(target_os = "linux")]
    const LC_NUMERIC: c_int = 1;
    #[cfg(not(target_os = "linux"))]
    const LC_NUMERIC: c_int = 4;
    // SAFETY: libmpv requires the C numeric locale.
    SET.call_once(|| unsafe {
        setlocale(LC_NUMERIC, c"C".as_ptr());
    });
}

/// A decoder listed by FFmpeg may be unavailable on the current Mac.
#[cfg(target_os = "macos")]
fn hardware_decode_supported(format: &str) -> Option<bool> {
    #[link(name = "VideoToolbox", kind = "framework")]
    unsafe extern "C" {
        fn VTIsHardwareDecodeSupported(codec: u32) -> u8;
    }
    static CAPS: OnceLock<[bool; 4]> = OnceLock::new();
    let index = match format {
        "h264" => 0,
        "hevc" => 1,
        "av1" => 2,
        "vp9" => 3,
        _ => return None,
    };
    let caps = CAPS.get_or_init(|| {
        // SAFETY: the four constants are Core Media video codec types.
        [*b"avc1", *b"hvc1", *b"av01", *b"vp09"]
            .map(|code| unsafe { VTIsHardwareDecodeSupported(u32::from_be_bytes(code)) != 0 })
    });
    Some(caps[index])
}

/// The system's certificate authorities, for a libmpv that a package carries.
/// Its TLS library looks where the machine that built it kept them.
#[cfg(unix)]
fn ca_bundle() -> Option<&'static CStr> {
    mpv::bundled()?;
    [
        // macOS, Debian and Ubuntu.
        c"/etc/ssl/cert.pem",
        c"/etc/ssl/certs/ca-certificates.crt",
        // Fedora and openSUSE.
        c"/etc/pki/tls/certs/ca-bundle.crt",
        c"/etc/ssl/ca-bundle.pem",
    ]
    .into_iter()
    .find(|path| {
        path.to_str()
            .is_ok_and(|path| std::path::Path::new(path).is_file())
    })
}

/// The font of plain text subtitles. libass takes other fonts for letters it lacks.
const PLAIN_FONT: &CStr = if cfg!(target_os = "macos") {
    c"Helvetica Neue"
} else if cfg!(target_os = "windows") {
    c"Segoe UI"
} else {
    c"sans-serif"
};

/// A new player with the app's options, initialized.
fn open(api: &'static Api, software: bool) -> Result<*mut Handle, String> {
    numeric_locale();
    // SAFETY: creates a player; null when it cannot.
    let handle = unsafe { (api.create)() };
    if handle.is_null() {
        return Err("libmpv could not create a player".into());
    }
    let options = [
        (c"vo", c"libmpv"),
        // The software renderer reads decoded frames from memory: hardware
        // decoders copy theirs back.
        (c"hwdec", if software { c"auto-copy" } else { c"auto-safe" }),
        (c"vd-lavc-software-fallback", c"yes"),
        (c"config", c"no"),
        (c"terminal", c"no"),
        (c"input-default-bindings", c"no"),
        (c"input-vo-keyboard", c"no"),
        (c"osc", c"no"),
        (c"idle", c"yes"),
        (c"keep-open", c"yes"),
        (c"pause", c"yes"),
        (c"sub-auto", c"no"),
        // Styled subtitles look as their makers meant them: their own fonts, and
        // the size setting changes the dialogue but leaves signs on the picture.
        (c"embeddedfonts", c"yes"),
        (c"sub-ass-override", c"scale"),
        (c"sub-scale-signs", c"no"),
        (c"sub-ass-use-video-data", c"all"),
        // Plain text: bold enough to read over a bright picture, with wide
        // side margins, so a long line breaks before the edge of the window.
        (c"sub-font", PLAIN_FONT),
        (c"sub-bold", c"yes"),
        (c"sub-back-color", c"#99000000"),
        (c"sub-margin-x", c"90"),
        (c"sub-margin-y", c"40"),
        (c"audio-display", c"no"),
        (c"ytdl", c"no"),
        (c"network-timeout", c"60"),
        (c"video-timing-offset", c"0.02"),
    ];
    for (name, value) in options {
        // SAFETY: NUL-terminated option names and values before init.
        unsafe { (api.set_option_string)(handle, name.as_ptr(), value.as_ptr()) };
    }
    if !software {
        // Start on the SDR view until both the media and display are known.
        for (name, value) in TONE_MAPPING {
            // SAFETY: NUL-terminated option names and values before init.
            unsafe { (api.set_option_string)(handle, name.as_ptr(), value.as_ptr()) };
        }
    }
    #[cfg(unix)]
    if let Some(bundle) = ca_bundle() {
        // SAFETY: NUL-terminated option name and value before init.
        unsafe { (api.set_option_string)(handle, c"tls-ca-file".as_ptr(), bundle.as_ptr()) };
    }
    // SAFETY: a created, uninitialized player.
    let status = unsafe { (api.initialize)(handle) };
    if status < 0 {
        // SAFETY: the player is destroyed once.
        unsafe { (api.terminate_destroy)(handle) };
        return Err(format!("libmpv could not start: {}", api.error(status)));
    }
    Ok(handle)
}

fn stream_track(list: &Value, kind: &str, index: f64) -> Option<i64> {
    let track = list.items().iter().find(|track| {
        track.get("type").and_then(Value::text) == Some(kind)
            && track.get("ff-index").and_then(Value::number) == Some(index)
    })?;
    Some(track.get("id")?.number()? as i64)
}

fn tracks(list: &Value) -> Vec<VideoTrack> {
    list.items()
        .iter()
        .filter_map(|track| {
            let text = |key: &str| track.get(key).and_then(Value::text).map(str::to_owned);
            let flag = |key: &str| track.get(key).and_then(Value::flag).unwrap_or(false);
            Some(VideoTrack {
                id: track.get("id")?.number()?,
                kind: text("type")?,
                title: text("title").filter(|title| !title.contains("ticket=")),
                language: text("lang"),
                codec: text("codec"),
                profile: text("codec-profile"),
                channels: track.get("demux-channel-count").and_then(Value::number),
                height: track.get("demux-h").and_then(Value::number),
                selected: flag("selected"),
                default: flag("default"),
                forced: flag("forced"),
                external: flag("external"),
            })
        })
        .collect()
}

fn chapters(list: &Value) -> Vec<VideoChapter> {
    list.items()
        .iter()
        .filter_map(|chapter| {
            Some(VideoChapter {
                time: chapter.get("time")?.number()?,
                title: chapter
                    .get("title")
                    .and_then(Value::text)
                    .map(str::to_owned),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(entries: &[(&str, Value)]) -> Value {
        Value::Map(
            entries
                .iter()
                .map(|(k, v)| ((*k).to_owned(), v.clone()))
                .collect(),
        )
    }

    /// Plays the sample file, muted: `cargo test timed_start -- --ignored --nocapture`.
    #[test]
    #[ignore = "needs libmpv, an audio device and fixtures/media/heya-sample.mkv"]
    fn a_timed_start_is_heard_on_time() {
        let api = mpv::api().unwrap();
        // SAFETY: the test sets it before any other thread reads it.
        unsafe { std::env::set_var("HEYA_VIDEO_RENDERER", "software") };
        let id = create().unwrap();
        mute(id, true);
        let sample = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../fixtures/media/heya-sample.mkv");
        load(id, sample.to_string_lossy().into(), Some(1.0), None, false);
        let sleep = |ms| std::thread::sleep(Duration::from_millis(ms));
        sleep(2000);
        let handle = session(id).unwrap().handle.get().unwrap().0;
        let time = || {
            let mut time = 0.0_f64;
            // SAFETY: a live handle, and room for the double that is asked for.
            unsafe {
                (api.get_property)(
                    handle,
                    c"time-pos".as_ptr(),
                    mpv::FORMAT_DOUBLE,
                    (&mut time as *mut f64).cast(),
                )
            };
            time
        };
        for round in 0..3 {
            let from = time();
            let at = Instant::now() + Duration::from_millis(1200);
            start_at(id, at);
            let late: Vec<f64> = [1800, 1500, 1700, 1500]
                .into_iter()
                .map(|ms| {
                    sleep(ms);
                    let late = at.elapsed().as_secs_f64() - (time() - from);
                    (late * 10_000.0).round() / 10.0
                })
                .collect();
            eprintln!("start {round}: late by {late:?} ms");
            assert!(late[3].abs() < 40.0);
            pause(id, true);
            sleep(500);
            seek(id, 1.0);
            sleep(500);
        }
        dispose(id);
    }

    #[test]
    fn a_place_runs_on_between_frames_but_not_when_the_film_stands() {
        let at = Instant::now();
        let runs = Seen {
            seconds: 10.0,
            at,
            speed: 1.5,
        };
        let after = |ms| at + Duration::from_millis(ms);
        assert!((runs.place(after(40)) - 10.06).abs() < 1e-9);
        assert!((runs.place(after(5000)) - 10.15).abs() < 1e-9);
        let paused = Seen { speed: 0.0, ..runs };
        assert_eq!(paused.place(after(40)), 10.0);
    }

    #[test]
    fn reads_libmpvs_track_list() {
        let list = Value::List(vec![
            map(&[
                ("id", Value::Int(1)),
                ("ff-index", Value::Int(0)),
                ("type", Value::Text("video".into())),
                ("codec", Value::Text("hevc".into())),
                ("codec-profile", Value::Text("Main 10".into())),
                ("selected", Value::Flag(true)),
                ("demux-h", Value::Int(1080)),
            ]),
            map(&[
                ("id", Value::Int(2)),
                ("ff-index", Value::Int(5)),
                ("type", Value::Text("audio".into())),
                ("lang", Value::Text("dan".into())),
                ("title", Value::Text("Danish 5.1".into())),
                ("demux-channel-count", Value::Int(6)),
                ("default", Value::Flag(false)),
            ]),
            map(&[
                ("id", Value::Int(1)),
                ("type", Value::Text("sub".into())),
                (
                    "title",
                    Value::Text("subtitles.vtt?ticket=synthetic".into()),
                ),
                ("external", Value::Flag(true)),
            ]),
            // A track without an ID is skipped.
            map(&[("type", Value::Text("sub".into()))]),
        ]);
        let tracks = tracks(&list);
        assert_eq!(tracks.len(), 3);
        assert_eq!(tracks[0].kind, "video");
        assert_eq!(tracks[0].profile.as_deref(), Some("Main 10"));
        assert_eq!(tracks[0].height, Some(1080.0));
        assert!(tracks[0].selected);
        assert_eq!(tracks[1].id, 2.0);
        assert_eq!(tracks[1].language.as_deref(), Some("dan"));
        assert_eq!(tracks[1].channels, Some(6.0));
        assert!(!tracks[1].selected);
        assert_eq!(tracks[2].title, None);
        assert_eq!(stream_track(&list, "audio", 5.0), Some(2));
        assert_eq!(stream_track(&list, "sub", 5.0), None);
    }

    #[test]
    fn reads_libmpvs_chapter_list() {
        let list = Value::List(vec![
            map(&[
                ("time", Value::Double(0.0)),
                ("title", Value::Text("Opening".into())),
            ]),
            map(&[("time", Value::Double(20.0))]),
        ]);
        let chapters = chapters(&list);
        assert_eq!(chapters.len(), 2);
        assert_eq!(chapters[0].title.as_deref(), Some("Opening"));
        assert_eq!(chapters[1].time, 20.0);
        assert_eq!(chapters[1].title, None);
    }

    #[test]
    fn copies_an_empty_node_list_without_its_null_pointers() {
        let mut list = mpv::NodeList {
            num: 0,
            values: ptr::null_mut(),
            keys: ptr::null_mut(),
        };
        let node = mpv::Node {
            u: mpv::NodeValue { list: &mut list },
            format: mpv::FORMAT_NODE_ARRAY,
        };
        // SAFETY: a valid node of an empty list, as libmpv sends an empty
        // chapter list.
        assert_eq!(unsafe { Value::from_node(&node) }, Value::List(Vec::new()));
    }
}
