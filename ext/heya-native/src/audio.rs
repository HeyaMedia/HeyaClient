//! Native music playback with the audio engine of Hibiki (Michael's music
//! client), ported to `src/audio/`: local files decoded with Symphonia,
//! two decks mixed for gapless playback and crossfades, a ten-band
//! equalizer, bass enhancement, loudness normalization, waveform peaks and
//! spectrum frames for visualizers. cpal plays it on macOS, Windows, and Linux.
//!
//! TSX controls the engine with the `Audio` module, hears it with
//! `AudioEvents`, and pulls visualizer data (`Audio.spectrum`,
//! `Audio.scope`, `Audio.levels`, `Audio.waveform`):
//!
//! ```tsx
//! if (Audio.available()) Audio.play({ path, id: item.id }, 0);
//! <AudioEvents onTime={(e) => position.set(e.seconds)} onTrack={(e) => ...} onEnd={...} />
//! ```
//!
//! In headless tests, test windows, the web and other platforms,
//! `Audio.available()` is false and the app keeps its fixture clock.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

#[cfg(not(target_arch = "wasm32"))]
mod bass;
#[cfg(not(target_arch = "wasm32"))]
mod callback;
#[cfg(target_os = "macos")]
mod coreaudio_route;
#[cfg(not(target_arch = "wasm32"))]
mod crossfade;
#[cfg(not(target_arch = "wasm32"))]
mod deck;
#[cfg(not(target_arch = "wasm32"))]
mod decode;
#[cfg(not(target_arch = "wasm32"))]
mod device_eq;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod device_rate;
#[cfg(not(target_arch = "wasm32"))]
mod dsp;
#[cfg(not(target_arch = "wasm32"))]
mod engine;
#[cfg(not(target_arch = "wasm32"))]
mod envelope;
#[cfg(all(not(target_arch = "wasm32"), feature = "he-aac"))]
mod he_aac;
#[cfg(not(target_arch = "wasm32"))]
mod loudness;
#[cfg(any(
    all(target_os = "macos", not(target_os = "ios")),
    target_os = "windows",
    target_os = "linux"
))]
mod milkdrop;
#[cfg(not(target_arch = "wasm32"))]
mod mixer;
#[cfg(not(target_arch = "wasm32"))]
mod output;
#[cfg(not(target_arch = "wasm32"))]
mod remote;
#[cfg(not(target_arch = "wasm32"))]
mod resample;
#[cfg(not(target_arch = "wasm32"))]
mod source;
#[cfg(not(target_arch = "wasm32"))]
mod spectrum;
#[cfg(not(target_arch = "wasm32"))]
mod stored;
#[cfg(not(target_arch = "wasm32"))]
mod stretch;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests;
#[cfg(not(target_arch = "wasm32"))]
mod types;
#[cfg(not(target_arch = "wasm32"))]
mod waveform;

/// Registers the module, the events component and the headless stand-in.
pub fn register(registry: &mut Registry) {
    registry.register::<AudioEvents>().module::<Audio>();
    registry.fake("heya-native/audio", Arc::new(Headless));
    #[cfg(any(
        all(target_os = "macos", not(target_os = "ios")),
        target_os = "windows",
        target_os = "linux"
    ))]
    {
        use nsh_gpu::GpuRegistry;
        registry.gpu_renderer("heya-native/milkdrop", milkdrop::MilkdropView::default);
    }
}

/// Set in headless runs (`nsh test`), where no audio plays.
static HEADLESS: AtomicBool = AtomicBool::new(false);

/// The headless driver's stand-in: native audio is unavailable there.
struct Headless;

impl Fake for Headless {
    fn install(&self) {
        HEADLESS.store(true, Ordering::Relaxed);
    }

    fn call(&self, method: &str, _args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            "available" => Ok(JsonValue::Bool(false)),
            other => Err(format!("heya-native/audio has no fake method `{other}`")),
        }
    }
}

/// Whether `nsh test` runs the app in a real window (`--keep-window-size`):
/// audio stays off there unless `HEYA_NATIVE_AUDIO_TESTS=1`.
#[cfg(not(target_arch = "wasm32"))]
fn under_test() -> bool {
    std::env::args().any(|a| a == "--keep-window-size")
        && std::env::var_os("HEYA_NATIVE_AUDIO_TESTS").is_none_or(|v| v != "1")
}

/// A local file or a temporary Heya audio stream.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AudioTrack {
    /// The file path or a temporary URL. Never log this value.
    pub path: String,
    /// Where `SongStore` keeps the file behind a URL, also while it downloads.
    pub stored: Option<String>,
    /// The file's size when `stored` is set.
    pub stored_bytes: Option<f64>,
    /// The app's ID of the item; events name it.
    pub id: String,
    /// Its album's ID, for album-aware gaps.
    pub album: Option<String>,
    /// The listener started this album: its tracks keep their gaps when crossfading.
    pub album_playback: Option<bool>,
    /// Use server-provided normalization for this track. Defaults to false.
    pub server_gain: Option<bool>,
    /// Server gain in dB (-96 to 60). If omitted with serverGain enabled, use unity gain.
    pub gain_db: Option<f64>,
    /// Samples the decoder drops before the song, for a file that doesn't state them.
    pub delay_samples: Option<u32>,
    /// Samples the decoder drops after the song.
    pub padding_samples: Option<u32>,
    /// Where the song is first audible: a crossfade into it starts there.
    pub audible_start_ms: Option<u32>,
    /// Where the song is last audible: a crossfade out of it ends there.
    pub audible_end_ms: Option<u32>,
}

/// The system output currently in use by the native audio engine.
#[derive(Debug, Clone, PartialEq, Eq, JsObject)]
pub struct AudioOutputDevice {
    pub id: String,
    pub name: String,
    /// Whether this ID identifies hardware rather than a system route alias.
    pub stable: bool,
    pub transport: Option<String>,
}

/// The listener's ten-band EQ.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioToneEq {
    pub gains: Vec<f64>,
    pub on: bool,
}

/// One enabled AutoEQ filter (PK, LSC or HSC).
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AudioCorrectionFilter {
    pub kind: String,
    pub frequency: f64,
    pub gain_db: f64,
    pub q: f64,
}

/// Parametric device correction, with the preamp in decibels.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AudioCorrection {
    pub preamp_db: f64,
    pub filters: Vec<AudioCorrectionFilter>,
}

/// EQ and correction for a stable output ID. Missing tone uses the default EQ.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AudioDeviceEq {
    pub id: String,
    pub tone: Option<AudioToneEq>,
    pub correction: Option<AudioCorrection>,
}

/// What the engine plays now.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AudioStatus {
    /// `"stopped"`, `"buffering"`, `"playing"` or `"paused"`.
    pub state: String,
    /// The position in seconds.
    pub position: f64,
    /// The playing file's duration in seconds.
    pub duration: f64,
    /// The playing item's ID.
    pub id: Option<String>,
    /// The queued item's ID, once its file is loaded.
    pub queued: Option<String>,
    /// The playing file's format (`"Vorbis · 44.1 kHz · Stereo"`).
    pub format: Option<String>,
    /// How long until `position` is heard, in seconds, as the output reports
    /// its delay. Negative once it was heard, null while no output renders.
    pub delay: Option<f64>,
}

#[cfg(not(target_arch = "wasm32"))]
mod live {
    use super::*;
    use engine::Engine;

    /// The engine, started on first use; or why it could not start.
    static ENGINE: Mutex<Option<Result<Arc<Engine>, String>>> = Mutex::new(None);

    fn test_block() -> Option<String> {
        if HEADLESS.load(Ordering::Relaxed) {
            Some("headless test run".into())
        } else if under_test() {
            Some("test run (set HEYA_NATIVE_AUDIO_TESTS=1 to play)".into())
        } else {
            None
        }
    }

    pub fn blocked() -> Option<String> {
        if let Some(reason) = test_block() {
            return Some(reason);
        }
        match &*ENGINE.lock().unwrap_or_else(|e| e.into_inner()) {
            Some(Ok(_)) => return None,
            Some(Err(reason)) => return Some(reason.clone()),
            None => {}
        }
        output::unavailable()
    }

    pub fn engine() -> Option<Arc<Engine>> {
        // The output thread retries when the app launches without a device.
        if test_block().is_some()
            || !cfg!(any(
                target_os = "macos",
                target_os = "windows",
                target_os = "linux"
            ))
        {
            return None;
        }
        let mut slot = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_none() {
            *slot = Some(Engine::start());
        }
        slot.as_ref().and_then(|r| r.as_ref().ok()).cloned()
    }

    /// The engine if it already runs (controls never start one).
    pub fn running() -> Option<Arc<Engine>> {
        ENGINE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .and_then(|r| r.as_ref().ok())
            .cloned()
    }

    pub fn track(t: AudioTrack) -> engine::Track {
        engine::Track {
            path: PathBuf::from(t.path),
            stored: t
                .stored
                .zip(t.stored_bytes)
                .map(|(path, bytes)| stored::Stored {
                    path: path.into(),
                    len: bytes.max(0.0) as u64,
                }),
            id: t.id,
            album: t.album.unwrap_or_default(),
            album_playback: t.album_playback.unwrap_or(false),
            server_gain: t.server_gain.unwrap_or(false),
            gain_db: t.gain_db,
            trim: t.delay_samples.zip(t.padding_samples),
            audible_start_ms: t.audible_start_ms,
            audible_end_ms: t.audible_end_ms,
        }
    }
}

/// The audio files `scripts/sample-audio.sh` fetched, sorted by name.
fn sample_dir() -> PathBuf {
    std::env::var_os("HEYA_SAMPLE_MUSIC").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/media/music"),
        PathBuf::from,
    )
}

const AUDIO_EXTENSIONS: [&str; 11] = [
    "flac", "mp3", "ogg", "oga", "opus", "wav", "m4a", "aiff", "aif", "caf", "mka",
];

static WAVEFORMS: Mutex<Option<HashMap<(String, u32), Vec<f64>>>> = Mutex::new(None);

/// Recent stereo amplitudes, measured before the playback volume.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioLevels {
    pub left_rms: f64,
    pub right_rms: f64,
    pub left_peak: f64,
    pub right_peak: f64,
}

/// Native music: Hibiki's audio engine playing local files (macOS and Windows).
#[module]
pub struct Audio;

#[module]
impl Audio {
    /// Whether native audio can start or is already running on this desktop.
    pub fn available() -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        {
            live::blocked().is_none()
        }
        #[cfg(target_arch = "wasm32")]
        {
            false
        }
    }

    /// Why native audio does not play here, or null when it does.
    pub fn unavailable_reason() -> Option<String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            live::blocked()
        }
        #[cfg(target_arch = "wasm32")]
        {
            Some("native audio needs the desktop app".into())
        }
    }

    /// The sample music files (`scripts/sample-audio.sh` fetches them into
    /// `fixtures/media/music`; `HEYA_SAMPLE_MUSIC` names another folder),
    /// sorted by name. Empty when there are none.
    pub fn sample_paths() -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(sample_dir()) else {
            return Vec::new();
        };
        let mut paths: Vec<String> = entries
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.is_file()
                    && p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                        AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str())
                    })
            })
            .filter_map(|p| p.canonicalize().ok())
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        paths.sort();
        paths
    }

    /// Plays `track` from `start` seconds, replacing what plays. Starts the
    /// engine on first use. Failures arrive as `AudioEvents` errors.
    pub fn play(track: AudioTrack, start: Option<f64>) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::engine() {
            engine.play(live::track(track), start.unwrap_or(0.0));
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (track, start);
    }

    /// Queues the track that follows the playing one, played gaplessly or
    /// crossfaded at the end; null clears the queue.
    pub fn queue_next(track: Option<AudioTrack>) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.queue_next(track.map(live::track));
        }
        #[cfg(target_arch = "wasm32")]
        let _ = track;
    }

    /// Pauses with a short fade.
    pub fn pause() {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.pause();
        }
    }

    /// Resumes with a short fade.
    pub fn resume() {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.resume();
        }
    }

    /// Resumes a paused track so that it is heard from a clock time on, in
    /// milliseconds as `Date.now()` counts. A time that passed starts it at
    /// once. Pause, resume, stop and another play cancel it.
    pub fn start_at(time: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0.0, |d| d.as_secs_f64() * 1000.0);
            // A day is more than any party waits, and keeps nonsense out.
            let wait = (time - now).clamp(0.0, 86_400_000.0);
            if wait.is_finite() {
                engine.start_at(
                    std::time::Instant::now() + std::time::Duration::from_secs_f64(wait / 1000.0),
                );
            }
        }
        #[cfg(target_arch = "wasm32")]
        let _ = time;
    }

    /// Moves to `seconds` in the playing track.
    pub fn seek(seconds: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.seek(seconds);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = seconds;
    }

    /// Stops and unloads the tracks.
    pub fn stop() {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.stop();
        }
    }

    /// Sets the volume, from 0 to 1.
    pub fn set_volume(volume: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_volume(volume);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = volume;
    }

    /// Sets the music playback rate from 0.5 to 2 with pitch preserved.
    pub fn set_rate(rate: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_rate(rate);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = rate;
    }

    /// Sets the ten band gains in dB (31 Hz to 16 kHz, ±12) and turns the
    /// equalizer on or off. Boosts get automatic headroom.
    pub fn set_equalizer(gains: Vec<f64>, on: bool) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            let mut bands = [0.0_f32; dsp::NUM_BANDS];
            for (band, gain) in bands.iter_mut().zip(gains) {
                *band = gain as f32;
            }
            engine.set_equalizer(bands, on);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (gains, on);
    }

    /// The open output, or null until the engine opens one.
    pub fn output_device() -> Option<AudioOutputDevice> {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            return engine.output_device();
        }
        None
    }

    /// Supplies the local hardware profiles and the default tone EQ together.
    pub fn set_device_equalizers(default_tone: AudioToneEq, profiles: Vec<AudioDeviceEq>) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::engine() {
            engine.set_device_equalizers(default_tone, profiles);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (default_tone, profiles);
    }

    /// Sets the bass enhancer, from 0 (off) to 1.
    pub fn set_bass(amount: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_bass(amount);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = amount;
    }

    /// Turns loudness normalization on or off (on by default).
    /// Tracks use server gain when requested, or local tags or measurements.
    pub fn set_normalization(on: bool) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_normalization(on);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = on;
    }

    /// Turns headphone crossfeed on or off (off by default).
    pub fn set_crossfeed(on: bool) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_crossfeed(on);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = on;
    }

    /// Changes the server gain in dB of the loaded track `id`, for a changed
    /// loudness setting. Zero is unity.
    pub fn set_track_gain(id: String, gain_db: f64) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_track_gain(&id, gain_db);
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (id, gain_db);
    }

    /// Sets the crossfade, 0 (gapless) to 12 seconds. With `sameAlbum`
    /// false, album playback keeps the album's gaps.
    pub fn set_crossfade(seconds: f64, same_album: Option<bool>) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_crossfade(seconds, same_album.unwrap_or(false));
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (seconds, same_album);
    }

    /// What plays now; null before the engine started.
    pub fn status() -> Option<AudioStatus> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let engine = live::running()?;
            let (position, duration, id) = engine.status();
            Some(AudioStatus {
                state: engine.state().name().into(),
                position,
                duration,
                id,
                queued: engine.queued(),
                format: engine.format(),
                delay: engine.output_delay(),
            })
        }
        #[cfg(target_arch = "wasm32")]
        {
            None
        }
    }

    /// `bands` spectrum levels from 0 to 1, low to high (40 Hz to 16 kHz,
    /// log spaced), smoothed for display; zeros when nothing plays. Call it
    /// once per display frame.
    pub fn spectrum(bands: u32) -> Vec<f64> {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            return engine
                .bands(bands as usize)
                .into_iter()
                .map(f64::from)
                .collect();
        }
        vec![0.0; bands.clamp(1, 512) as usize]
    }

    /// The newest `points` mono samples (-1 to 1) of what sounds, for an
    /// oscilloscope; zeros when nothing plays.
    pub fn scope(points: u32) -> Vec<f64> {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            return engine
                .wave(points as usize)
                .into_iter()
                .map(f64::from)
                .collect();
        }
        vec![0.0; points.clamp(2, 2048) as usize]
    }

    /// Stereo RMS and peak amplitudes from the most recent PCM, before volume.
    /// All four values are between 0 and 1, and zero when audio stops.
    pub fn levels() -> AudioLevels {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            return engine.levels();
        }
        AudioLevels::default()
    }

    /// The MilkDrop presets the GPU view `heya-native/milkdrop` cycles
    /// through (its `preset` prop): the built-in idle preset, then the
    /// `.milk` files in `fixtures/media/milkdrop` (`HEYA_MILKDROP_PRESETS`
    /// names another folder). Empty where the view does not draw.
    pub fn milkdrop_presets() -> Vec<String> {
        #[cfg(any(
            all(target_os = "macos", not(target_os = "ios")),
            target_os = "windows",
            target_os = "linux"
        ))]
        {
            milkdrop::presets()
                .into_iter()
                .map(|(name, _)| name)
                .collect()
        }
        #[cfg(not(any(
            all(target_os = "macos", not(target_os = "ios")),
            target_os = "windows",
            target_os = "linux"
        )))]
        {
            Vec::new()
        }
    }

    /// The waveform of the file at `path`: `points` (up to 1024) bar heights
    /// from 0 to 1. Decodes the whole file once, off the UI thread; cached.
    pub async fn waveform(path: String, points: u32) -> Result<Vec<f64>, String> {
        let key = (path.clone(), points);
        if let Some(cached) = WAVEFORMS
            .lock()
            .ok()
            .and_then(|w| w.as_ref().and_then(|w| w.get(&key).cloned()))
        {
            return Ok(cached);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let levels =
                blocking(move || waveform::analyze(Path::new(&path), points as usize, || true))
                    .await
                    .map_err(|e| e.to_string())??;
            let levels: Vec<f64> = levels.into_iter().map(f64::from).collect();
            if let Ok(mut cache) = WAVEFORMS.lock() {
                let cache = cache.get_or_insert_with(HashMap::new);
                if cache.len() > 64 {
                    cache.clear();
                }
                cache.insert(key, levels.clone());
            }
            Ok(levels)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = path;
            Err("Waveforms need the desktop app".into())
        }
    }
}

/// The props of [`AudioEvents`]: none.
#[derive(Debug, Clone, PartialEq, Props)]
pub struct AudioEventsProps {}

/// The events of an [`AudioEvents`].
#[derive(Debug, Clone, PartialEq, Event)]
pub enum AudioEventsEvent {
    /// The position, about four times a second while it changes.
    #[args(seconds, id)]
    Time(f64, String),
    /// The playing file's duration.
    #[args(seconds)]
    Duration(f64),
    /// `"stopped"`, `"buffering"`, `"playing"` or `"paused"`.
    #[args(state)]
    State(String),
    /// A track started sounding: one the app played, or the queued one
    /// (gapless or at the start of a crossfade).
    #[args(id, duration)]
    Track(String, f64),
    /// The track ended and nothing was queued after it.
    #[args(id)]
    End(String),
    /// A file could not play, or a command failed.
    #[args(message, id)]
    Error(String, Option<String>),
    /// A deck finished sounding, including the outgoing deck of an overlap.
    #[args(id, seconds, finished)]
    Retired(String, f64, bool),
    /// A queued track could not be decoded.
    #[args(id)]
    PreloadFailed(String),
    /// The output changed, or is temporarily unavailable.
    #[args(device)]
    Output(Option<AudioOutputDevice>),
}

/// Reports what the native audio engine does, while it is mounted, starting
/// the engine where `Audio.available()`. It shows nothing.
#[component]
pub fn AudioEvents(props: AudioEventsProps, cx: Scope<AudioEventsEvent>) -> impl IntoElement {
    let _ = props;
    #[cfg(not(target_arch = "wasm32"))]
    if let Some(engine) = live::engine() {
        use futures_util::StreamExt;
        let (sender, mut updates) = futures_channel::mpsc::unbounded::<engine::Update>();
        engine.listen(move |u| sender.unbounded_send(u.clone()).is_ok());
        spawn(async move {
            while let Some(update) = updates.next().await {
                cx.emit(match update {
                    engine::Update::Time { seconds, id } => AudioEventsEvent::Time(seconds, id),
                    engine::Update::Duration(d) => AudioEventsEvent::Duration(d),
                    engine::Update::State(s) => AudioEventsEvent::State(s.name().into()),
                    engine::Update::Track { id, duration } => AudioEventsEvent::Track(id, duration),
                    engine::Update::Ended { id } => AudioEventsEvent::End(id),
                    engine::Update::Error { message, id } => AudioEventsEvent::Error(message, id),
                    engine::Update::Retired {
                        id,
                        seconds,
                        finished,
                    } => AudioEventsEvent::Retired(id, seconds, finished),
                    engine::Update::PreloadFailed { id } => AudioEventsEvent::PreloadFailed(id),
                    engine::Update::Output(device) => AudioEventsEvent::Output(device),
                });
            }
        });
    }
    #[cfg(target_arch = "wasm32")]
    let _ = cx;
    view()
}
