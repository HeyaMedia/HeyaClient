//! Publishes the player's state and sends system transport commands to NSH.

use std::sync::{Arc, Mutex};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
use linux::Session;
#[cfg(target_os = "macos")]
use macos::Session;
#[cfg(target_os = "windows")]
use windows::Session;

pub fn register(registry: &mut Registry) {
    registry
        .module::<MediaSession>()
        .register::<MediaSessionEvents>();
    registry.fake("heya-native/media-session", Arc::new(Headless));
}

/// A snapshot of the current item, with times in seconds.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct NowPlayingInfo {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub artwork: Option<String>,
    pub duration: Option<f64>,
    pub position: f64,
    pub rate: f64,
    pub paused: bool,
    pub live: bool,
    pub video: bool,
    pub next: bool,
    pub previous: bool,
    pub skip: bool,
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
impl NowPlayingInfo {
    fn can_seek(&self) -> bool {
        !self.live && self.duration.is_some()
    }
}

/// The desktop system media session.
#[module]
pub struct MediaSession;

#[module]
impl MediaSession {
    /// Publishes an item, or clears the system session with null.
    pub fn update(info: Option<NowPlayingInfo>, cx: &mut ModuleCx) {
        if let Some(fake) = FAKE.lock().unwrap().as_mut() {
            fake.info = info;
            return;
        }
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        {
            let sender = WATCH.with(|watch| watch.borrow().clone());
            drop(cx.run_on_main_thread(move || {
                SESSION.with_borrow_mut(|session| match (info, sender) {
                    (Some(info), Some(sender)) => {
                        if let Ok(device) = session.get_or_insert_with(|| Session::new(sender)) {
                            device.update(info);
                        }
                    }
                    _ => *session = None,
                });
            }));
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        let _ = (info, cx);
    }

    /// Supplies encoded artwork from the app's cache or asset bundle.
    pub fn set_artwork(source: String, data: Vec<u8>, cx: &mut ModuleCx) {
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        if !data.is_empty() && data.len() <= 1024 * 1024 {
            drop(cx.run_on_main_thread(move || {
                SESSION.with_borrow_mut(|session| {
                    if let Some(Ok(device)) = session.as_mut() {
                        device.artwork(source, data);
                    }
                });
            }));
        }
        #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
        let _ = (source, data, cx);
    }
}

/// A command from the system controls. Seek and skip carry seconds.
#[derive(Debug, Clone, PartialEq, Event)]
pub enum Command {
    /// Resume playback.
    Play,
    /// Pause playback.
    Pause,
    /// Toggle between playing and paused.
    Toggle,
    /// Stop playback and clear the session.
    Stop,
    /// Play the next item in the queue.
    Next,
    /// Play the previous item in the queue.
    Previous,
    /// Seek to a position in seconds.
    #[args(seconds)]
    Seek(f64),
    /// Move forward or backward by this many seconds.
    #[args(seconds)]
    Skip(f64),
}

#[derive(Debug, Clone, PartialEq, Props)]
pub struct MediaSessionEventsProps {}

/// Relays system transport commands while mounted. It has no view.
#[component]
pub fn MediaSessionEvents(_props: MediaSessionEventsProps, cx: Scope<Command>) -> impl IntoElement {
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    {
        use futures_util::StreamExt;
        let (sender, mut events) = futures_channel::mpsc::unbounded();
        WATCH.with_borrow_mut(|watch| *watch = Some(sender.clone()));
        if let Some(fake) = FAKE.lock().unwrap().as_mut() {
            fake.sender = Some(sender);
        }
        spawn(async move {
            while let Some(command) = events.next().await {
                cx.emit(command);
            }
        });
        cleanup(|| WATCH.with_borrow_mut(|watch| *watch = None));
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    let _ = cx;
    view()
}

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
type Sender = futures_channel::mpsc::UnboundedSender<Command>;

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
thread_local! {
    // The listener belongs to the engine thread and the system session to the main thread.
    static WATCH: std::cell::RefCell<Option<Sender>> = const { std::cell::RefCell::new(None) };
    static SESSION: std::cell::RefCell<Option<Result<Session, String>>> = const { std::cell::RefCell::new(None) };
}

#[derive(Default)]
struct FakeSession {
    info: Option<NowPlayingInfo>,
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    sender: Option<Sender>,
}

static FAKE: Mutex<Option<FakeSession>> = Mutex::new(None);
struct Headless;

impl Fake for Headless {
    fn install(&self) {
        *FAKE.lock().unwrap() = Some(FakeSession::default());
    }

    fn call(&self, method: &str, _args: &[JsonValue]) -> Result<JsonValue, String> {
        let fake = FAKE.lock().unwrap();
        let fake = fake.as_ref().ok_or("Media session fake is unavailable")?;
        match method {
            "info" => Ok(fake.info.as_ref().map_or(JsonValue::Null, |info| {
                JsonValue::Object(
                    [
                        ("title".into(), JsonValue::from(info.title.clone())),
                        ("artist".into(), JsonValue::from(info.artist.clone())),
                        ("album".into(), JsonValue::from(info.album.clone())),
                        ("paused".into(), JsonValue::from(info.paused)),
                        ("position".into(), JsonValue::from(info.position)),
                        ("duration".into(), JsonValue::from(info.duration)),
                    ]
                    .into_iter()
                    .collect(),
                )
            })),
            #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
            "next" | "seek" => {
                let command = if method == "next" {
                    Command::Next
                } else {
                    Command::Seek(
                        _args
                            .first()
                            .and_then(JsonValue::as_f64)
                            .ok_or("Expected seconds")?,
                    )
                };
                fake.sender
                    .as_ref()
                    .ok_or("Media session is not mounted")?
                    .unbounded_send(command)
                    .map_err(|error| error.to_string())?;
                Ok(JsonValue::Null)
            }
            _ => Err(format!(
                "heya-native/media-session has no fake method `{method}`"
            )),
        }
    }
}
