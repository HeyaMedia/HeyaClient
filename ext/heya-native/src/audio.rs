//! Native music playback. The engine is the crate heya-audio, which the server shares:
//! two decks, DJ mixing, equalizer, loudness and the output of the system. This is the
//! layer between it and TSX.
//!
//! TSX controls the engine with the `Audio` module, hears it with
//! `AudioEvents`, and pulls visualizer data (`Audio.spectrum`,
//! `Audio.scope`, `Audio.levels`):
//!
//! ```tsx
//! if (Audio.available()) Audio.play({ path, id: item.id }, 0);
//! <AudioEvents onTime={(e) => position.set(e.seconds)} onTrack={(e) => ...} onEnd={...} />
//! ```
//!
//! In headless tests, test windows, the web and other platforms,
//! `Audio.available()` is false.

use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

#[cfg(any(
    all(target_os = "macos", not(target_os = "ios")),
    target_os = "windows",
    target_os = "linux"
))]
mod milkdrop;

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
    /// How loud the song's ends are. Without it the engine measures a song on disk.
    pub edges: Option<AudioEdges>,
    /// The beats at the song's ends, for DJ mixing.
    pub beats: Option<AudioBeats>,
}

/// The beats at both ends of a song. An end without a steady beat is left out.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioBeats {
    pub start: Option<AudioBeatsEnd>,
    pub end: Option<AudioBeatsEnd>,
}

#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioBeatsEnd {
    /// The time between two beats.
    pub beat_ms: f64,
    /// Where the first bar of four beats begins.
    pub bar_ms: f64,
    /// The loudness of the bass and of everything in each bar: half a dB a step above -70.
    pub low: Vec<u32>,
    pub all: Vec<u32>,
    /// The first moment of a beginning, or the last one of an ending, that is loud enough.
    pub loud_ms: u32,
}

/// The loudness of a song's first and last minute, for MixRamp.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioEdges {
    /// One number for each tenth of a second: half a LUFS a step above -70.
    pub opening: Vec<u32>,
    pub ending: Vec<u32>,
    /// The time of the first point of `ending`.
    pub ending_start_ms: u32,
    /// The first and last sound.
    pub sound_start_ms: Option<u32>,
    pub sound_end_ms: Option<u32>,
    /// Where the recording's own fade starts.
    pub fade_out_start_ms: Option<u32>,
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

/// How one song follows another, and why not more closely.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioChange {
    /// The app's IDs of both songs.
    pub song: Option<String>,
    pub next: Option<String>,
    /// `"cut"`, `"gapless"`, `"seconds"`, `"mixramp"` or `"dj"`.
    pub way: String,
    pub why: Option<String>,
    /// `"song"` or `"next"`, for reasons about one of them.
    pub which: Option<String>,
    /// Where it begins in the song that goes, and how long both sound.
    pub at_ms: Option<f64>,
    pub overlap_ms: Option<f64>,
    /// Beats a minute of both, in a DJ mix or when they are too far apart.
    pub song_bpm: Option<f64>,
    pub next_bpm: Option<f64>,
    /// How much faster the next song plays: 1.04 is 4 % faster.
    pub speed: Option<f64>,
    pub beats: Option<u32>,
    pub bass_at_ms: Option<f64>,
}

/// What the engine knows of its own work now.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct AudioFacts {
    pub next: Option<AudioChange>,
    pub last: Option<AudioChange>,
    /// Decoded sound that waits, and how often there was none in time.
    pub ready_ms: f64,
    pub dropouts: f64,
    pub gain_db: f64,
    /// Only in a DJ mix, or on the way back from one.
    pub mix_speed: Option<f64>,
    pub mix_back_ms: Option<f64>,
    pub mix_beat: Option<u32>,
}

#[cfg(not(target_arch = "wasm32"))]
impl From<heya_audio::OutputDevice> for AudioOutputDevice {
    fn from(d: heya_audio::OutputDevice) -> Self {
        Self {
            id: d.id,
            name: d.name,
            stable: d.stable,
            transport: d.transport,
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl From<AudioToneEq> for heya_audio::Tone {
    fn from(t: AudioToneEq) -> Self {
        Self {
            gains: t.gains,
            on: t.on,
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl From<AudioDeviceEq> for heya_audio::DeviceSound {
    fn from(d: AudioDeviceEq) -> Self {
        let filter = |f: AudioCorrectionFilter| heya_audio::CorrectionFilter {
            kind: f.kind,
            frequency: f.frequency,
            gain_db: f.gain_db,
            q: f.q,
        };
        Self {
            id: d.id,
            tone: d.tone.map(Into::into),
            correction: d.correction.map(|c| heya_audio::Correction {
                preamp_db: c.preamp_db,
                filters: c.filters.into_iter().map(filter).collect(),
            }),
        }
    }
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
    use heya_audio::engine::{self, Engine};
    use heya_audio::{beats, output_unavailable, ramp, stored};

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
        output_unavailable()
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

    pub fn beats(b: AudioBeats) -> beats::Beats {
        let byte = |steps: Vec<u32>| steps.iter().map(|n| (*n).min(255) as u8).collect();
        let end = |e: AudioBeatsEnd| beats::End {
            beat_ms: e.beat_ms,
            bar_ms: e.bar_ms,
            low: byte(e.low),
            all: byte(e.all),
            loud_ms: e.loud_ms as i32,
        };
        beats::Beats {
            tempo_bpm: None,
            start: b.start.map(end),
            end: b.end.map(end),
        }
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
            edges: t.edges.map(|e| ramp::Edges {
                opening: ramp::Edges::levels(&e.opening),
                ending: ramp::Edges::levels(&e.ending),
                ending_start_ms: e.ending_start_ms,
                sound_start_ms: e.sound_start_ms,
                sound_end_ms: e.sound_end_ms,
                fade_out_start_ms: e.fade_out_start_ms,
            }),
            beats: t.beats.map(beats),
        }
    }
}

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
            let mut bands = [0.0_f32; heya_audio::dsp::NUM_BANDS];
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
            return engine.output_device().map(Into::into);
        }
        None
    }

    /// Supplies the local hardware profiles and the default tone EQ together.
    pub fn set_device_equalizers(default_tone: AudioToneEq, profiles: Vec<AudioDeviceEq>) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::engine() {
            let profiles = profiles.into_iter().map(Into::into).collect();
            engine.set_device_equalizers(default_tone.into(), profiles);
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

    /// Gives the beats of a loaded song that were not known when it loaded.
    pub fn set_track_beats(id: String, beats: AudioBeats) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_track_beats(&id, &live::beats(beats));
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (id, beats);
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
    /// false, album playback keeps the album's gaps. With `ramp`, the loudness
    /// of both songs decides where the next one starts, and `seconds` is not used. With
    /// `dj` too, songs with steady beats in a near tempo are mixed on their beats.
    pub fn set_crossfade(
        seconds: f64,
        same_album: Option<bool>,
        ramp: Option<bool>,
        dj: Option<bool>,
    ) {
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(engine) = live::running() {
            engine.set_crossfade(
                seconds,
                same_album.unwrap_or(false),
                ramp.unwrap_or(false),
                dj.unwrap_or(false),
            );
        }
        #[cfg(target_arch = "wasm32")]
        let _ = (seconds, same_album, ramp, dj);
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

    /// How the engine works now; null before it started. For a few looks a second.
    pub fn facts() -> Option<AudioFacts> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let engine = live::running()?;
            let facts = engine.facts();
            use heya_audio::change::{Change, Why};
            let change = |c: Change| {
                let (song_bpm, next_bpm) = match (c.why, c.mix) {
                    (Some(Why::TemposApart(song, next)), _) => (Some(song), Some(next)),
                    (_, Some(mix)) => (Some(60.0 / mix.beat), Some(60.0 / mix.beat / mix.speed)),
                    _ => (None, None),
                };
                AudioChange {
                    song: engine.song(c.song),
                    next: engine.song(c.next),
                    way: c.way.name().into(),
                    why: c.why.map(|why| why.code().into()),
                    which: c.why.and_then(Why::which).map(|which| which.name().into()),
                    at_ms: c.at.map(|s| s * 1000.0),
                    overlap_ms: c.overlap.map(|s| s * 1000.0),
                    song_bpm,
                    next_bpm,
                    speed: c.mix.map(|mix| mix.speed),
                    beats: c.mix.map(|mix| mix.beats as u32),
                    bass_at_ms: c
                        .mix
                        .map(|mix| (mix.at + mix.beats as f64 * mix.beat / 2.0) * 1000.0),
                }
            };
            Some(AudioFacts {
                next: facts.next.map(change),
                last: facts.last.map(change),
                ready_ms: facts.ready_ms as f64,
                dropouts: facts.dropouts as f64,
                gain_db: facts.gain_db,
                mix_speed: facts.mixing.map(|m| m.0),
                mix_back_ms: facts.mixing.map(|m| m.1 as f64),
                mix_beat: facts.mixing.map(|m| m.2 as u32).filter(|beat| *beat > 0),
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
            let levels = engine.levels();
            return AudioLevels {
                left_rms: levels.left_rms,
                right_rms: levels.right_rms,
                left_peak: levels.left_peak,
                right_peak: levels.right_peak,
            };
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
        use heya_audio::engine;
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
                    engine::Update::Output(device) => {
                        AudioEventsEvent::Output(device.map(Into::into))
                    }
                });
            }
        });
    }
    #[cfg(target_arch = "wasm32")]
    let _ = cx;
    view()
}
