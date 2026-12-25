//! Native video playback with libmpv on macOS, Windows and Linux. TSX
//! controls a session with the `Video` module, hears it with `VideoEvents`,
//! and shows its frames with the GPU view `heya-native/video`:
//!
//! ```tsx
//! const VideoSurface = gpuView<{ session: number }>("heya-native/video", { props: ["session"] });
//! const id = Video.create();
//! Video.load(id, path);
//! <VideoSurface session={id}><VideoEvents session={id} onTime={...} /></VideoSurface>
//! ```
//!
//! Frames reach the view in one of two ways. On macOS libmpv draws with
//! OpenGL into IOSurfaces that the view samples through Metal. On Windows
//! and Linux, and on macOS with `HEYA_VIDEO_RENDERER=software`, libmpv's
//! software renderer fills a CPU buffer that the view uploads.
//!
//! On the web, in tests and without libmpv, `Video.available()` is false and
//! the app keeps its still image.

use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod adaptive;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod captions;
#[cfg(target_os = "macos")]
pub(crate) mod edr;
#[cfg(target_os = "macos")]
mod gl;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod mpv;
#[cfg(target_os = "macos")]
mod render;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod session;
/// The software frame source: a CPU buffer the view uploads.
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
pub(crate) mod software;
/// The OpenGL → IOSurface → Metal bridge, for other OpenGL renderers too.
#[cfg(target_os = "macos")]
pub(crate) mod surface;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod timed;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
pub(crate) mod view;

/// Registers the module, the events component, the headless stand-in and,
/// on the desktops, the GPU view's renderer.
pub fn register(registry: &mut Registry) {
    registry.register::<VideoEvents>().module::<Video>();
    registry.fake("heya-native/video", Arc::new(Headless));
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        use nsh_gpu::GpuRegistry;
        registry.gpu_renderer("heya-native/video", || {
            view::SurfaceView::new(session::source)
        });
    }
}

/// Set in headless runs (`nsh test`), where no video plays.
static HEADLESS: AtomicBool = AtomicBool::new(false);

/// Whether `nsh test --target` runs the app in a real host: it starts each
/// app with a fresh `--data-dir`, and macOS test windows with
/// `--keep-window-size` (the hosts' documented test flags). Native video
/// stays off there, so the app's tests see the fixture player on every
/// target, unless `HEYA_NATIVE_VIDEO_TESTS=1` opts in.
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
fn under_test() -> bool {
    std::env::args().any(|a| a == "--keep-window-size" || a == "--data-dir")
        && std::env::var_os("HEYA_NATIVE_VIDEO_TESTS").is_none_or(|v| v != "1")
}

/// Where native video does not play (the web, mobile): calls do nothing.
#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
mod session {
    use super::{VideoLoad, VideoStats};

    pub fn unavailable() -> Option<String> {
        Some("native video needs macOS, Windows or Linux".into())
    }
    pub fn create() -> Result<u64, String> {
        Err(unavailable().unwrap_or_default())
    }
    pub fn load(_: u64, _: String, _: Option<f64>, _: Option<VideoLoad>, _: bool) {}
    pub fn pause(_: u64, _: bool) {}
    pub fn start_at(_: u64, _: std::time::Instant) {}
    pub fn seek(_: u64, _: f64) {}
    pub fn seek_near(_: u64, _: f64) {}
    pub fn volume(_: u64, _: f64) {}
    pub fn mute(_: u64, _: bool) {}
    pub fn speed(_: u64, _: f64) {}
    pub fn subtitle_position(_: u64, _: f64) {}
    pub fn subtitle_scale(_: u64, _: f64) {}
    pub fn subtitle_style(_: u64, _: &str) {}
    pub fn subtitle_delay(_: u64, _: f64) {}
    pub fn audio_delay(_: u64, _: f64) {}
    pub fn audio_track(_: u64, _: Option<i64>) {}
    pub fn subtitle_track(_: u64, _: Option<i64>) {}
    pub fn rendition(_: u64, _: Option<usize>) {}
    pub fn place(_: u64) -> Option<f64> {
        None
    }
    pub fn stats(_: u64) -> Option<VideoStats> {
        None
    }
    pub fn dispose(_: u64) {}
}

/// The headless driver's stand-in: native video is unavailable there.
struct Headless;

impl Fake for Headless {
    fn install(&self) {
        HEADLESS.store(true, Ordering::Relaxed);
    }

    fn call(&self, method: &str, _args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            "available" | "clientToneMapping" | "hdrOutput" => Ok(JsonValue::Bool(false)),
            other => Err(format!("heya-native/video has no fake method `{other}`")),
        }
    }
}

/// An audio, video or subtitle track of the playing file.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct VideoTrack {
    /// libmpv's ID of the track within its kind.
    pub id: f64,
    /// `"video"`, `"audio"` or `"sub"`.
    pub kind: String,
    /// Its title, when the file names it.
    pub title: Option<String>,
    /// Its language code (`"eng"`, `"dan"`).
    pub language: Option<String>,
    /// Its codec (`"aac"`, `"ac3"`, `"subrip"`).
    pub codec: Option<String>,
    /// Its codec profile (`"Main 10"`, `"LC"`).
    pub profile: Option<String>,
    /// Audio: its channel count.
    pub channels: Option<f64>,
    /// Video height reported by the demuxer.
    pub height: Option<f64>,
    /// It plays or shows now.
    pub selected: bool,
    /// The file marks it as the default.
    pub default: bool,
    /// The file marks it as forced.
    pub forced: bool,
    /// It comes from another file.
    pub external: bool,
}

#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct VideoRendition {
    pub url: String,
    pub kbps: f64,
}

/// A remote session's tracks and ticketed HLS variants.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct VideoLoad {
    /// The client load generation, echoed in time and end events.
    pub generation: Option<f64>,
    pub duration: f64,
    pub audio_stream: Option<f64>,
    pub subtitle_stream: Option<f64>,
    pub subtitle_url: Option<String>,
    /// The same subtitles with their own styles (ASS), and the list of their fonts.
    pub styled_subtitle_url: Option<String>,
    pub subtitle_fonts_url: Option<String>,
    pub subtitle_title: Option<String>,
    pub subtitle_language: Option<String>,
    pub renditions: Vec<VideoRendition>,
    pub rendition: Option<f64>,
}

/// A chapter of the playing file.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct VideoChapter {
    /// Where it starts, in seconds.
    pub time: f64,
    /// Its title, when the file names it.
    pub title: Option<String>,
}

/// Whether the player waits for data, and what it holds.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct VideoBuffer {
    /// Playback waits for data.
    pub buffering: bool,
    /// How full the cache is before playback resumes, 0 to 100.
    pub percent: f64,
    /// Seconds of media read ahead.
    pub seconds: f64,
}

/// A snapshot of the player for the statistics overlay. A field is null
/// while libmpv does not know it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct VideoStats {
    /// The container (`"matroska,webm"`).
    pub file_format: Option<String>,
    /// The video codec's description.
    pub video_codec: Option<String>,
    /// The video codec's short name (`"hevc"`).
    pub video_format: Option<String>,
    /// Decoded width in pixels.
    pub width: Option<f64>,
    /// Decoded height in pixels.
    pub height: Option<f64>,
    /// The decoded pixel format (`"yuv420p10"`).
    pub pixel_format: Option<String>,
    /// The hardware surface format (`"videotoolbox"` frames' `"p010"`).
    pub hardware_pixel_format: Option<String>,
    /// The color matrix (`"bt.709"`).
    pub color_matrix: Option<String>,
    /// The color range (`"limited"`).
    pub color_levels: Option<String>,
    /// The color primaries (`"bt.709"`).
    pub primaries: Option<String>,
    /// The transfer function (`"bt.1886"`, `"pq"`).
    pub gamma: Option<String>,
    /// The signal peak relative to SDR white (HDR above 1).
    pub signal_peak: Option<f64>,
    /// Frames per second the video filters measured.
    pub estimated_fps: Option<f64>,
    /// Frames per second the container states.
    pub container_fps: Option<f64>,
    /// The hardware decoder in use, or `"no"`.
    pub hwdec_current: Option<String>,
    /// Frames the video output dropped.
    pub frame_drop_count: Option<f64>,
    /// Frames the decoder dropped.
    pub decoder_frame_drop_count: Option<f64>,
    /// Frames shown late.
    pub delayed_frame_count: Option<f64>,
    /// The video bitrate in bits per second.
    pub video_bitrate: Option<f64>,
    /// Recent network input in bits per wall second, separate from encoded media.
    pub transfer_bps: Option<f64>,
    pub target_kbps: Option<f64>,
    pub quality_decision: Option<String>,
    /// The demuxer's file size, in bytes.
    pub file_size: Option<f64>,
    /// The color conversion applied before display, if any.
    pub tone_mapping: Option<String>,
    /// Actual display path, independent of the source transfer function.
    pub output_range: Option<String>,
    /// Current available brightness relative to SDR white on the player's screen.
    pub display_headroom: Option<f64>,
    /// Highest sampled linear luminance before the system fits it to the display.
    pub sampled_peak: Option<f64>,
    /// Decoder availability for the codec, independent of the selected decoder.
    pub hardware_decode_supported: Option<bool>,
    /// The audio codec (`"aac"`).
    pub audio_codec_name: Option<String>,
    /// The audio sample format (`"floatp"`).
    pub audio_format: Option<String>,
    /// The audio sample rate in hertz.
    pub audio_sample_rate: Option<f64>,
    /// The audio channel layout (`"5.1"`).
    pub audio_channels: Option<String>,
    /// The audio channel count.
    pub audio_channel_count: Option<f64>,
    /// The audio bitrate in bits per second.
    pub audio_bitrate: Option<f64>,
    /// Seconds of media read ahead.
    pub cache_seconds: Option<f64>,
    /// Audio ahead of video, in seconds.
    pub avsync: Option<f64>,
    /// The position in seconds.
    pub position: Option<f64>,
    /// The duration in seconds.
    pub duration: Option<f64>,
    /// The playback speed.
    pub speed: Option<f64>,
    /// How frames reach the view (`"libmpv software → wgpu"`).
    pub renderer: Option<String>,
    /// Frames the app's renderer drew.
    pub rendered_frames: Option<f64>,
    /// The render surface's size in pixels (`"1920×1080"`).
    pub surface: Option<String>,
}

/// What a session reports (the events of [`VideoEvents`]).
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(
    not(any(target_os = "macos", target_os = "windows", target_os = "linux")),
    allow(dead_code)
)]
pub(crate) enum Update {
    Ready(f64),
    Time(f64, f64),
    Duration(f64),
    Pause(bool),
    Buffer(VideoBuffer),
    Tracks(Vec<VideoTrack>),
    Chapters(Vec<VideoChapter>),
    End(String, f64),
    Error(String, f64),
}

/// Native video: a libmpv player per session, drawn by the GPU view
/// `heya-native/video` (macOS, Windows and Linux).
#[module]
pub struct Video;

#[module]
impl Video {
    /// Whether native video plays here: macOS, Windows or Linux with libmpv
    /// installed, outside test runs.
    pub fn available() -> bool {
        Self::unavailable_reason().is_none()
    }

    /// The active window can present HDR. Playback follows the video view's own screen.
    pub fn hdr_output() -> bool {
        #[cfg(target_os = "macos")]
        {
            Self::client_tone_mapping() && edr::available()
        }
        #[cfg(not(target_os = "macos"))]
        {
            false
        }
    }

    /// The player can also tone map locally when a display has no HDR headroom.
    pub fn client_tone_mapping() -> bool {
        #[cfg(target_os = "macos")]
        {
            !session::software_wanted() && Self::available() && session::tone_mapping_available()
        }
        #[cfg(not(target_os = "macos"))]
        {
            false
        }
    }

    /// Why native video does not play here, or null when it does.
    pub fn unavailable_reason() -> Option<String> {
        if HEADLESS.load(Ordering::Relaxed) {
            return Some("headless test run".into());
        }
        #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
        if under_test() {
            return Some("test run (set HEYA_NATIVE_VIDEO_TESTS=1 to play)".into());
        }
        session::unavailable()
    }

    /// The path of the example video when it exists, else null.
    /// `scripts/sample-video.sh` makes it; `HEYA_SAMPLE_VIDEO` names another.
    pub fn sample_path() -> Option<String> {
        let path = std::env::var_os("HEYA_SAMPLE_VIDEO").map_or_else(
            || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/media/heya-sample.mkv"),
            PathBuf::from,
        );
        let path = path.canonicalize().ok().filter(|p| p.is_file())?;
        Some(path.to_string_lossy().into_owned())
    }

    /// Starts a session, stopping any other, and returns its ID; null when
    /// native video is unavailable. Its player starts paused with nothing
    /// loaded. Free it with `dispose`.
    pub fn create() -> Option<f64> {
        if !Self::available() {
            return None;
        }
        session::create().ok().map(|id| id as f64)
    }

    /// Loads `path` (a file or URL) into `session`, replacing what it
    /// played, from `start` seconds when given and inside the file. With `near`, it
    /// starts at the key frame before when an exact start would take long.
    pub fn load(
        session: f64,
        path: String,
        start: Option<f64>,
        options: Option<VideoLoad>,
        near: Option<bool>,
    ) {
        session::load(session as u64, path, start, options, near.unwrap_or(false));
    }

    /// Plays from the position; after the end, from the start.
    pub fn play(session: f64) {
        session::pause(session as u64, false);
    }

    /// Pauses.
    pub fn pause(session: f64) {
        session::pause(session as u64, true);
    }

    /// Plays from the position so that it is heard from a clock time on, in milliseconds
    /// as `Date.now()` counts. When the time is too close or passed, it starts at once and
    /// makes up less than about half a second. Play, pause and another load cancel it.
    pub fn start_at(session: f64, time: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0.0, |d| d.as_secs_f64() * 1000.0);
            // A day is more than any party waits, and keeps nonsense out.
            let wait = (time - now).clamp(-86_400_000.0, 86_400_000.0);
            if wait.is_finite() {
                let here = std::time::Instant::now();
                let distance = std::time::Duration::from_secs_f64(wait.abs() / 1000.0);
                let at = if wait < 0.0 {
                    here.checked_sub(distance).unwrap_or(here)
                } else {
                    here + distance
                };
                session::start_at(session as u64, at);
            }
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (session, time);
    }

    /// Moves to `seconds` exactly.
    pub fn seek(session: f64, seconds: f64) {
        session::seek(session as u64, seconds);
    }

    /// Moves to `seconds`, or to the key frame before it when an exact jump would take
    /// long: a picture above 1080p that no hardware decodes, more than 30 s away.
    pub fn seek_near(session: f64, seconds: f64) {
        session::seek_near(session as u64, seconds);
    }

    /// Sets the volume, from 0 to 1.
    pub fn set_volume(session: f64, volume: f64) {
        session::volume(session as u64, volume);
    }

    /// Mutes or unmutes.
    pub fn set_muted(session: f64, muted: bool) {
        session::mute(session as u64, muted);
    }

    /// Sets the speed, from 0.25 to 4.
    pub fn set_speed(session: f64, speed: f64) {
        session::speed(session as u64, speed);
    }

    /// Positions subtitles from the top of the player, as a percentage.
    pub fn set_subtitle_position(session: f64, position: f64) {
        session::subtitle_position(session as u64, position);
    }

    /// Scales subtitles, 1 being libmpv's size (0.5 to 2).
    pub fn set_subtitle_scale(session: f64, scale: f64) {
        session::subtitle_scale(session as u64, scale);
    }

    /// Shows subtitles this many seconds later, or earlier when negative (-60 to 60).
    pub fn set_subtitle_delay(session: f64, seconds: f64) {
        session::subtitle_delay(session as u64, seconds);
    }

    /// Plays the sound this many seconds later, or earlier when negative (-5 to 5).
    pub fn set_audio_delay(session: f64, seconds: f64) {
        session::audio_delay(session as u64, seconds);
    }

    /// Sets the plain text subtitle style to None, Outline or Box.
    pub fn set_subtitle_style(session: f64, style: String) {
        session::subtitle_style(session as u64, &style);
    }

    /// Plays audio track `track` (a `VideoTrack` ID), or none for null.
    pub fn set_audio_track(session: f64, track: Option<f64>) {
        session::audio_track(session as u64, track.map(|t| t as i64));
    }

    /// Shows subtitle track `track` (a `VideoTrack` ID), or none for null.
    pub fn set_subtitle_track(session: f64, track: Option<f64>) {
        session::subtitle_track(session as u64, track.map(|t| t as i64));
    }

    /// Locks to a rendition index, or resumes automatic quality selection for null.
    pub fn set_rendition(session: f64, rendition: Option<f64>) {
        session::rendition(session as u64, rendition.map(|n| n as usize));
    }

    /// The newest statistics of `session`, refreshed for a few seconds after
    /// each call; null until the first are read.
    pub fn stats(session: f64) -> Option<VideoStats> {
        session::stats(session as u64)
    }

    /// Where `session` is now, in seconds, to a frame. Null while it loads or jumps.
    pub fn place(session: f64) -> Option<f64> {
        session::place(session as u64)
    }

    /// Stops `session` and frees its player, threads and surfaces.
    pub fn dispose(session: f64) {
        session::dispose(session as u64);
    }
}

/// The props of [`VideoEvents`].
#[derive(Debug, Clone, PartialEq, Props)]
pub struct VideoEventsProps {
    /// The session it reports on (`Video.create()`), read when it mounts.
    pub session: Prop<f64>,
}

/// The events of a [`VideoEvents`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum VideoEventsEvent {
    /// The loaded file reached its first playback restart, including paused loads.
    #[args(generation)]
    Ready(f64),
    /// The position, about four times a second while playing, and after a
    /// seek, a load or a pause.
    #[args(seconds, generation)]
    Time(f64, f64),
    /// The file's duration.
    #[args(seconds)]
    Duration(f64),
    /// The player paused or resumed (also at the end of the file).
    #[args(paused)]
    Pause(bool),
    /// The player started or stopped waiting for data.
    #[args(state)]
    Buffer(VideoBuffer),
    /// The file's tracks, and which play.
    #[args(tracks)]
    Tracks(Vec<VideoTrack>),
    /// The file's chapters.
    #[args(chapters)]
    Chapters(Vec<VideoChapter>),
    /// Playback reached the end of the file (`"eof"`).
    #[args(reason, generation)]
    End(String, f64),
    /// Playback failed, or a command did.
    #[args(message, generation)]
    Error(String, f64),
}

/// Reports what a native video session does, while it is mounted. It shows
/// nothing. Mount a new one for another session.
#[component]
pub fn VideoEvents(props: VideoEventsProps, cx: Scope<VideoEventsEvent>) -> impl IntoElement {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        use futures_util::StreamExt;
        let id = props.session.get_untracked() as u64;
        if let Some(mut updates) = session::listen(id) {
            spawn(async move {
                while let Some(update) = updates.next().await {
                    cx.emit(match update {
                        Update::Ready(generation) => VideoEventsEvent::Ready(generation),
                        Update::Time(t, generation) => VideoEventsEvent::Time(t, generation),
                        Update::Duration(d) => VideoEventsEvent::Duration(d),
                        Update::Pause(p) => VideoEventsEvent::Pause(p),
                        Update::Buffer(b) => VideoEventsEvent::Buffer(b),
                        Update::Tracks(t) => VideoEventsEvent::Tracks(t),
                        Update::Chapters(c) => VideoEventsEvent::Chapters(c),
                        Update::End(r, generation) => VideoEventsEvent::End(r, generation),
                        Update::Error(m, generation) => VideoEventsEvent::Error(m, generation),
                    });
                }
            });
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    let _ = (props, cx);
    view()
}
