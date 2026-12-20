use std::{
    collections::HashMap,
    hash::{DefaultHasher, Hash, Hasher},
    io::Write,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    time::Instant,
};

use tempfile::NamedTempFile;
use url::Url;
use zbus::{
    blocking::connection::Builder,
    interface,
    object_server::SignalEmitter,
    zvariant::{ObjectPath, OwnedValue, Value},
};

use super::{Command, NowPlayingInfo, Sender};

const PATH: &str = "/org/mpris/MediaPlayer2";
const NO_TRACK: &str = "/org/mpris/MediaPlayer2/TrackList/NoTrack";
static INSTANCE: AtomicU64 = AtomicU64::new(0);

pub(super) struct Session(mpsc::Sender<Update>);

enum Update {
    Info(NowPlayingInfo),
    Artwork(String, Vec<u8>),
}

impl Session {
    pub(super) fn new(commands: Sender) -> Result<Self, String> {
        let (sender, updates) = mpsc::channel();
        // Connecting and publishing can block on D-Bus. Keep both off the UI thread.
        std::thread::Builder::new()
            .name("heya-mpris".into())
            .spawn(move || {
                let _ = run(commands, updates);
            })
            .map_err(|error| error.to_string())?;
        Ok(Self(sender))
    }

    pub(super) fn update(&mut self, info: NowPlayingInfo) {
        let _ = self.0.send(Update::Info(info));
    }

    pub(super) fn artwork(&mut self, source: String, data: Vec<u8>) {
        let _ = self.0.send(Update::Artwork(source, data));
    }
}

fn run(commands: Sender, updates: mpsc::Receiver<Update>) -> zbus::Result<()> {
    let instance = INSTANCE.fetch_add(1, Ordering::Relaxed);
    let name = format!(
        "org.mpris.MediaPlayer2.heya.instance_{}_{}",
        std::process::id(),
        instance
    );
    let connection = Builder::session()?
        .name(name)?
        .serve_at(PATH, Application)?
        .serve_at(
            PATH,
            Player {
                commands,
                info: None,
                sampled: Instant::now(),
                cover: None,
            },
        )?
        .build()?;
    let interface = connection.object_server().interface::<_, Player>(PATH)?;
    while let Ok(update) = updates.recv() {
        let changed = interface.get_mut().apply(update);
        let player = interface.get();
        let emitter = interface.signal_emitter();
        pollster::block_on(async {
            if changed.metadata {
                player.metadata_changed(emitter).await?;
            }
            if changed.status {
                player.playback_status_changed(emitter).await?;
            }
            if changed.active {
                player.can_play_changed(emitter).await?;
                player.can_pause_changed(emitter).await?;
            }
            if changed.rate {
                player.rate_changed(emitter).await?;
            }
            if changed.next {
                player.can_go_next_changed(emitter).await?;
            }
            if changed.previous {
                player.can_go_previous_changed(emitter).await?;
            }
            if changed.seek {
                player.can_seek_changed(emitter).await?;
            }
            if let Some(position) = changed.seeked {
                Player::seeked(emitter, micros(position)).await?;
            }
            Ok::<_, zbus::Error>(())
        })?;
    }
    Ok(())
}

struct Application;

#[interface(name = "org.mpris.MediaPlayer2")]
impl Application {
    fn raise(&self) {}
    fn quit(&self) {}

    #[zbus(property)]
    fn identity(&self) -> &str {
        "Heya"
    }
    #[zbus(property)]
    fn desktop_entry(&self) -> &str {
        "media.heya.client"
    }
    #[zbus(property)]
    fn can_quit(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn can_raise(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn has_track_list(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn supported_uri_schemes(&self) -> Vec<&str> {
        Vec::new()
    }
    #[zbus(property)]
    fn supported_mime_types(&self) -> Vec<&str> {
        Vec::new()
    }
}

struct Player {
    commands: Sender,
    info: Option<NowPlayingInfo>,
    sampled: Instant,
    cover: Option<(NamedTempFile, Url)>,
}

#[derive(Default)]
struct Changed {
    active: bool,
    metadata: bool,
    status: bool,
    rate: bool,
    next: bool,
    previous: bool,
    seek: bool,
    seeked: Option<f64>,
}

impl Player {
    fn send(&self, command: Command) {
        let _ = self.commands.unbounded_send(command);
    }

    fn apply(&mut self, update: Update) -> Changed {
        match update {
            Update::Info(info) => {
                let old = self.info.as_ref();
                let changed = Changed {
                    active: old.is_none(),
                    metadata: old.is_none_or(|old| {
                        old.id != info.id
                            || old.title != info.title
                            || old.artist != info.artist
                            || old.album != info.album
                            || old.artwork != info.artwork
                            || old.duration != info.duration
                    }),
                    status: old.map(|old| old.paused) != Some(info.paused),
                    rate: self.rate() != info.rate,
                    next: self.can_go_next() != info.next,
                    previous: self.can_go_previous() != info.previous,
                    seek: self.can_seek() != info.can_seek(),
                    seeked: old
                        .filter(|old| old.id == info.id && info.can_seek())
                        .and_then(|old| {
                            let jump = (self.elapsed() - info.position).abs();
                            let tolerance = if old.paused && info.paused {
                                0.001
                            } else {
                                1.0
                            };
                            (jump > tolerance).then_some(info.position)
                        }),
                };
                if old.and_then(|old| old.artwork.as_ref()) != info.artwork.as_ref() {
                    self.cover = None;
                }
                self.info = Some(info);
                self.sampled = Instant::now();
                changed
            }
            Update::Artwork(source, bytes) => {
                if self.info.as_ref().and_then(|info| info.artwork.as_deref()) != Some(&source) {
                    return Changed::default();
                }
                let cover = (|| {
                    let mut file = NamedTempFile::new().ok()?;
                    file.write_all(&bytes).ok()?;
                    let url = Url::from_file_path(file.path()).ok()?;
                    Some((file, url))
                })();
                if let Some(cover) = cover {
                    self.cover = Some(cover);
                    Changed {
                        metadata: true,
                        ..Changed::default()
                    }
                } else {
                    Changed::default()
                }
            }
        }
    }

    fn elapsed(&self) -> f64 {
        let Some(info) = self.info.as_ref() else {
            return 0.0;
        };
        let advance = if info.paused {
            0.0
        } else {
            self.sampled.elapsed().as_secs_f64() * info.rate
        };
        (info.position + advance).min(info.duration.unwrap_or_default())
    }
}

#[interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    fn play(&self) {
        self.send(Command::Play);
    }
    fn pause(&self) {
        self.send(Command::Pause);
    }
    fn play_pause(&self) {
        self.send(Command::Toggle);
    }
    fn stop(&self) {
        self.send(Command::Stop);
    }
    fn next(&self) {
        if self.can_go_next() {
            self.send(Command::Next);
        }
    }
    fn previous(&self) {
        if self.can_go_previous() {
            self.send(Command::Previous);
        }
    }
    fn seek(&self, offset: i64) {
        if self.can_seek() {
            self.send(Command::Seek(self.elapsed() + seconds(offset)));
        }
    }
    fn set_position(&self, track_id: ObjectPath<'_>, position: i64) {
        if let Some(info) = &self.info
            && info.can_seek()
            && track_id == track_path(Some(info))
            && position >= 0
            && seconds(position) <= info.duration.unwrap_or_default()
        {
            self.send(Command::Seek(seconds(position)));
        }
    }
    fn open_uri(&self, _uri: &str) {}

    #[zbus(signal)]
    async fn seeked(emitter: &SignalEmitter<'_>, position: i64) -> zbus::Result<()>;

    #[zbus(property)]
    fn playback_status(&self) -> &str {
        match self.info.as_ref() {
            None => "Stopped",
            Some(info) if info.paused => "Paused",
            Some(_) => "Playing",
        }
    }

    #[zbus(property)]
    fn metadata(&self) -> HashMap<String, OwnedValue> {
        let mut metadata = HashMap::new();
        let mut insert = |key: &str, value: Value<'_>| {
            if let Ok(value) = OwnedValue::try_from(value) {
                metadata.insert(key.to_string(), value);
            }
        };
        insert("mpris:trackid", Value::from(track_path(self.info.as_ref())));
        let Some(info) = &self.info else {
            return metadata;
        };
        insert("xesam:title", Value::from(info.title.as_str()));
        insert("xesam:album", Value::from(info.album.as_str()));
        if !info.artist.is_empty() {
            insert("xesam:artist", Value::from(vec![info.artist.as_str()]));
        }
        if let Some(duration) = info.duration {
            insert("mpris:length", Value::from(micros(duration)));
        }
        let url = self
            .cover
            .as_ref()
            .map(|(_, url)| url.as_str())
            .or_else(|| {
                info.artwork
                    .as_deref()
                    .filter(|url| url.starts_with("https://") || url.starts_with("http://"))
            });
        if let Some(url) = url {
            insert("mpris:artUrl", Value::from(url));
        }
        metadata
    }

    #[zbus(property(emits_changed_signal = "false"))]
    fn position(&self) -> i64 {
        micros(self.elapsed())
    }
    #[zbus(property)]
    fn rate(&self) -> f64 {
        self.info.as_ref().map_or(1.0, |info| info.rate)
    }
    #[zbus(property)]
    fn minimum_rate(&self) -> f64 {
        0.5
    }
    #[zbus(property)]
    fn maximum_rate(&self) -> f64 {
        3.0
    }
    #[zbus(property)]
    fn volume(&self) -> f64 {
        1.0
    }
    #[zbus(property)]
    fn can_control(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_play(&self) -> bool {
        self.info.is_some()
    }
    #[zbus(property)]
    fn can_pause(&self) -> bool {
        self.info.is_some()
    }
    #[zbus(property)]
    fn can_go_next(&self) -> bool {
        self.info.as_ref().is_some_and(|info| info.next)
    }
    #[zbus(property)]
    fn can_go_previous(&self) -> bool {
        self.info.as_ref().is_some_and(|info| info.previous)
    }
    #[zbus(property)]
    fn can_seek(&self) -> bool {
        self.info.as_ref().is_some_and(NowPlayingInfo::can_seek)
    }
}

fn track_path(info: Option<&NowPlayingInfo>) -> ObjectPath<'static> {
    if let Some(info) = info {
        let mut id = DefaultHasher::new();
        info.id.hash(&mut id);
        return ObjectPath::try_from(format!("{PATH}/track/{:016x}", id.finish())).unwrap();
    }
    ObjectPath::try_from(NO_TRACK).unwrap()
}

fn micros(seconds: f64) -> i64 {
    (seconds * 1_000_000.0).round() as i64
}
fn seconds(micros: i64) -> f64 {
    micros as f64 / 1_000_000.0
}
