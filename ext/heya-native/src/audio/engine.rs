//! The engine: the public API the bindings call, the control thread that
//! opens and decodes files, the background decoders that keep each deck
//! about 20 seconds ahead, the loudness worker, and the dispatcher that
//! turns the callback's events into [`Update`]s for listeners.
//!
//! Interactive controls (pause, seek, volume, EQ, crossfade) go straight to
//! the render callback; only loads go through the control thread, so a slow
//! file never delays a pause. Ported from Hibiki's `audio_engine/mod.rs`
//! without Plex, downloads, caching or streaming.

use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc, Mutex, MutexGuard, PoisonError, Weak,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};

use crossbeam_channel::{Receiver, RecvTimeoutError, Sender, bounded, unbounded};

use super::beats::{Beats, Finder};
use super::callback::{AudioCallbackState, SharedAtomics};
use super::crossfade::CrossfadeSettings;
use super::decode::{self, DecoderSetup, StereoDownmix};
use super::device_eq::DeviceEq;
use super::dsp::NUM_BANDS;
use super::facts::{Change, Changes};
use super::loudness;
use super::output::{self, Output, Wake};
use super::ramp::{Edges, Ramp};
use super::remote::Wait;
use super::resample::StreamingResampler;
use super::spectrum::{self, Visualizer};
use super::types::{
    AudioCommand, DeckId, EngineEvent, EngineState, SampleBatch, SeekRequest, SourceFormat,
    TrackMeta,
};
use super::{AudioDeviceEq, AudioOutputDevice, AudioToneEq};
use std::collections::VecDeque;

/// How far a decoder runs ahead of its deck's play position.
const AHEAD_SECONDS: u64 = 20;
/// How long a decoder rests before it looks whether more is wanted.
const DECODER_REST: Duration = Duration::from_millis(100);
/// How often the end of a download is looked for.
const DOWNLOAD_REST: Duration = Duration::from_secs(1);
/// Songs whose beats are remembered, for a repeat.
const BEATS_KEPT: usize = 40;
/// How often listeners hear the position while it changes.
const TIME_INTERVAL: Duration = Duration::from_millis(250);

/// A local file to play, and what the app knows of it.
#[derive(Debug, Clone, Default)]
pub struct Track {
    pub path: PathBuf,
    /// The copy on disk of a file behind a URL.
    pub stored: Option<super::stored::Stored>,
    /// The app's ID of the item; events name it.
    pub id: String,
    /// Its album, for album-aware gaps; empty when unknown.
    pub album: String,
    /// The listener started this album.
    pub album_playback: bool,
    /// Whether the server controls normalization for this load.
    pub server_gain: bool,
    /// The server's gain in dB, validated before the deck loads.
    pub gain_db: Option<f64>,
    /// Samples before and after the song in an encoded copy.
    pub trim: Option<(u32, u32)>,
    /// Where the song is first and last audible, for a crossfade.
    pub audible_start_ms: Option<u32>,
    pub audible_end_ms: Option<u32>,
    /// How loud its ends are, from the server.
    pub edges: Option<Edges>,
}

/// What listeners hear.
#[derive(Debug, Clone, PartialEq)]
pub enum Update {
    State(EngineState),
    Output(Option<AudioOutputDevice>),
    /// The position in seconds.
    Time {
        seconds: f64,
        id: String,
    },
    /// The playing track's duration in seconds.
    Duration(f64),
    /// A track started sounding: one the app played, or the queued one.
    Track {
        id: String,
        duration: f64,
    },
    /// The track ended and nothing followed it.
    Ended {
        id: String,
    },
    Retired {
        id: String,
        seconds: f64,
        finished: bool,
    },
    PreloadFailed {
        id: String,
    },
    Error {
        message: String,
        id: Option<String>,
    },
}

type Listener = Box<dyn Fn(&Update) -> bool + Send>;

/// What a late listener needs to catch up.
#[derive(Default, Clone)]
struct Known {
    state: Option<EngineState>,
    output: Option<AudioOutputDevice>,
    track: Option<(String, f64)>,
    time: Option<(f64, String)>,
}

/// What the engine knows of its own work.
pub struct Facts {
    pub next: Option<Change>,
    pub last: Option<Change>,
    pub ready_ms: u64,
    pub dropouts: u64,
    pub gain_db: f64,
    /// Speed, milliseconds until the own tempo, and the beat of the mix.
    pub mixing: Option<(f64, u64, u64)>,
}

struct Shared {
    listeners: Mutex<Vec<Listener>>,
    known: Mutex<Known>,
    /// The app's IDs and the files' formats by the engine's load keys.
    keys: Mutex<HashMap<u64, (String, Option<SourceFormat>)>>,
    next_key: AtomicU64,
    /// Measured track gains by file.
    gains: Mutex<HashMap<PathBuf, f32>>,
    alive: AtomicBool,
    changes: Mutex<Changes>,
    /// DJ mixing is on: the beats of songs are wanted.
    dj: AtomicBool,
    #[cfg(test)]
    beats_found: std::sync::atomic::AtomicUsize,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Shared {
    fn emit(&self, update: Update) {
        let mut listeners = lock(&self.listeners);
        {
            let mut known = lock(&self.known);
            match &update {
                Update::State(s) => known.state = Some(*s),
                Update::Output(device) => known.output = device.clone(),
                Update::Time { seconds, id } => known.time = Some((*seconds, id.clone())),
                Update::Track { id, duration } => {
                    known.time = None;
                    known.track = Some((id.clone(), *duration));
                }
                Update::Duration(d) => {
                    if let Some(track) = &mut known.track {
                        track.1 = *d;
                    }
                }
                Update::Ended { .. }
                | Update::Retired { .. }
                | Update::PreloadFailed { .. }
                | Update::Error { .. } => {}
            }
        }
        listeners.retain(|listener| listener(&update));
    }

    fn id_of(&self, key: u64) -> Option<String> {
        lock(&self.keys).get(&key).map(|(id, _)| id.clone())
    }

    fn format_of(&self, key: u64) -> Option<SourceFormat> {
        lock(&self.keys).get(&key).and_then(|(_, format)| *format)
    }

    fn new_key(&self, id: &str, format: SourceFormat) -> u64 {
        let key = self.next_key.fetch_add(1, Ordering::Relaxed);
        let mut keys = lock(&self.keys);
        if keys.len() > 256 {
            keys.retain(|k, _| *k + 128 > key);
        }
        keys.insert(key, (id.to_string(), Some(format)));
        key
    }
}

enum Control {
    Play {
        track: Track,
        start_ms: u64,
        epoch: u64,
    },
    Queue {
        track: Track,
        epoch: u64,
        revision: u64,
    },
    Shutdown,
}

/// The way to the callback. Each command wakes a resting output.
#[derive(Clone)]
struct Commands {
    tx: Sender<AudioCommand>,
    wake: Wake,
}

impl Commands {
    fn send(&self, command: AudioCommand) {
        let _ = self.tx.send(command);
        self.wake.ring();
    }

    /// Drops the command when the callback stalled; a later one supersedes it.
    fn try_send(&self, command: AudioCommand) {
        let _ = self.tx.try_send(command);
        self.wake.ring();
    }
}

/// The audio engine. One plays at a time.
pub struct Engine {
    control: Sender<Control>,
    commands: Commands,
    atomics: Arc<SharedAtomics>,
    shared: Arc<Shared>,
    visualizer: Mutex<Visualizer>,
    state: Arc<Mutex<AudioCallbackState>>,
    rate: u32,
    eq: Arc<Mutex<DeviceEq>>,
    output: Mutex<Option<Output>>,
    threads: Mutex<Vec<JoinHandle<()>>>,
}

impl Engine {
    /// Starts an engine that plays through the default output device.
    pub fn start() -> Result<Arc<Self>, String> {
        let rate = output::mix_rate();
        let engine = Self::build(rate)?;
        let (eq, state, shared) = (
            engine.eq.clone(),
            engine.state.clone(),
            engine.shared.clone(),
        );
        let out = output::start(
            engine.state.clone(),
            engine.atomics.clone(),
            rate,
            engine.commands.wake.clone(),
            move |device| {
                let mut eq = lock(&eq);
                let changed = eq.output != device;
                if changed || device.is_some() {
                    eq.output = device.clone();
                    if let Ok(scene) = eq.scene(rate) {
                        lock(&state).set_output_eq(scene, true);
                    }
                }
                drop(eq);
                if changed {
                    shared.emit(Update::Output(device));
                }
            },
        )?;
        *lock(&engine.output) = Some(out);
        Ok(engine)
    }

    /// An engine without an output, rendered by [`Self::render`] (tests).
    #[cfg(test)]
    pub fn without_output(rate: u32) -> Result<Arc<Self>, String> {
        Self::build(rate)
    }

    fn build(rate: u32) -> Result<Arc<Self>, String> {
        let atomics = Arc::new(SharedAtomics::new());
        let (cmd_tx, cmd_rx) = bounded(1024);
        let commands = Commands {
            tx: cmd_tx,
            wake: Wake::new(),
        };
        let (event_tx, event_rx) = bounded(512);
        let (vis_tx, vis_rx) = spectrum::channel();
        let state = AudioCallbackState::new(cmd_rx, event_tx, vis_tx, atomics.clone(), rate);
        let shared = Arc::new(Shared {
            listeners: Mutex::new(Vec::new()),
            known: Mutex::new(Known::default()),
            keys: Mutex::new(HashMap::new()),
            next_key: AtomicU64::new(1),
            gains: Mutex::new(HashMap::new()),
            alive: AtomicBool::new(true),
            changes: Mutex::default(),
            dj: AtomicBool::new(false),
            #[cfg(test)]
            beats_found: Default::default(),
        });
        let (control_tx, control_rx) = unbounded();
        let (gain_tx, gain_rx) = unbounded::<(PathBuf, u64)>();
        let (edge_tx, edge_rx) = unbounded();
        let mut threads = Vec::new();
        let worker = Worker {
            atomics: atomics.clone(),
            shared: shared.clone(),
            commands: commands.clone(),
            gain_jobs: gain_tx,
            edge_jobs: edge_tx,
            rate,
        };
        let spawn = |name: &str, f: Box<dyn FnOnce() + Send>| {
            std::thread::Builder::new()
                .name(name.into())
                .spawn(f)
                .map_err(|e| format!("audio thread: {e}"))
        };
        threads.push(spawn(
            "heya-audio-control",
            Box::new(move || worker.run(control_rx)),
        )?);
        {
            let (shared, atomics) = (shared.clone(), atomics.clone());
            threads.push(spawn(
                "heya-audio-events",
                Box::new(move || dispatch(event_rx, shared, atomics)),
            )?);
        }
        {
            let (shared, commands) = (shared.clone(), commands.clone());
            threads.push(spawn(
                "heya-audio-loudness",
                Box::new(move || measure(gain_rx, shared, commands)),
            )?);
        }
        {
            let (shared, commands) = (shared.clone(), commands.clone());
            threads.push(spawn(
                "heya-audio-edges",
                Box::new(move || measure_edges(edge_rx, shared, commands)),
            )?);
        }
        Ok(Arc::new(Self {
            control: control_tx,
            commands,
            atomics,
            shared,
            visualizer: Mutex::new(Visualizer::new(vis_rx, 2, rate)),
            state: Arc::new(Mutex::new(state)),
            rate,
            eq: Arc::new(Mutex::new(DeviceEq::default())),
            output: Mutex::new(None),
            threads: Mutex::new(threads),
        }))
    }

    fn command(&self, command: AudioCommand) {
        self.commands.try_send(command);
    }

    /// Plays `track` from `start` seconds, replacing what plays (a short
    /// duck when crossfading is on).
    pub fn play(&self, track: Track, start: f64) {
        let epoch = self.atomics.request_epoch.fetch_add(1, Ordering::SeqCst) + 1;
        self.atomics.preload_revision.fetch_add(1, Ordering::SeqCst);
        // Sent here, before the load, so a pause right after a play holds.
        self.command(AudioCommand::BeginPlay);
        let start_ms = if start.is_finite() && start > 0.0 {
            (start * 1000.0) as u64
        } else {
            0
        };
        let _ = self.control.send(Control::Play {
            track,
            start_ms,
            epoch,
        });
    }

    /// Queues the track that follows the playing one (gapless or
    /// crossfaded), or clears the queue.
    pub fn queue_next(&self, track: Option<Track>) {
        let revision = self.atomics.preload_revision.fetch_add(1, Ordering::SeqCst) + 1;
        match track {
            Some(track) => {
                let epoch = self.atomics.request_epoch.load(Ordering::SeqCst);
                let _ = self.control.send(Control::Queue {
                    track,
                    epoch,
                    revision,
                });
            }
            None => self.command(AudioCommand::ClearPreload),
        }
    }

    pub fn pause(&self) {
        self.command(AudioCommand::Pause);
    }

    pub fn resume(&self) {
        self.command(AudioCommand::Resume);
    }

    /// Resumes a paused track so that it is heard from `at` on, to the frame.
    /// An instant that passed starts it at once.
    pub fn start_at(&self, at: Instant) {
        self.command(AudioCommand::StartAt(at));
    }

    /// How long until the reported position is heard, in seconds.
    pub fn output_delay(&self) -> Option<f64> {
        self.atomics.output_delay()
    }

    pub fn seek(&self, seconds: f64) {
        let position_ms = if seconds.is_finite() && seconds > 0.0 {
            (seconds * 1000.0) as u64
        } else {
            0
        };
        self.command(AudioCommand::Seek { position_ms });
    }

    /// Stops and unloads both decks.
    pub fn stop(&self) {
        self.atomics.request_epoch.fetch_add(1, Ordering::SeqCst);
        self.atomics.preload_revision.fetch_add(1, Ordering::SeqCst);
        self.command(AudioCommand::Stop);
    }

    /// The volume, 0 to 1 (linear).
    pub fn set_volume(&self, volume: f64) {
        self.command(AudioCommand::SetVolume(volume as f32));
    }

    pub fn set_rate(&self, rate: f64) {
        self.command(AudioCommand::SetRate(super::stretch::playback_rate(rate)));
    }

    /// The default ten-band EQ in dB (±12).
    pub fn set_equalizer(&self, gains: [f32; NUM_BANDS], on: bool) {
        let tone = AudioToneEq {
            gains: gains.into_iter().map(f64::from).collect(),
            on,
        };
        let mut eq = lock(&self.eq);
        if eq.default_tone != tone {
            eq.default_tone = tone;
            self.apply_eq(&eq);
        }
    }

    pub fn set_device_equalizers(&self, default_tone: AudioToneEq, profiles: Vec<AudioDeviceEq>) {
        let profiles = profiles
            .into_iter()
            .filter(|profile| !profile.id.is_empty())
            .map(|profile| (profile.id.clone(), profile))
            .collect();
        let mut eq = lock(&self.eq);
        if eq.default_tone != default_tone || eq.profiles != profiles {
            eq.default_tone = default_tone;
            eq.profiles = profiles;
            self.apply_eq(&eq);
        }
    }

    pub fn output_device(&self) -> Option<AudioOutputDevice> {
        lock(&self.eq).output.clone()
    }

    /// The bass enhancer's amount, 0 (off) to 1.
    pub fn set_bass(&self, amount: f64) {
        let bass = if amount.is_finite() {
            amount.clamp(0.0, 1.0) as f32
        } else {
            0.0
        };
        let mut eq = lock(&self.eq);
        if eq.bass != bass {
            eq.bass = bass;
            self.apply_eq(&eq);
        }
    }

    fn apply_eq(&self, eq: &DeviceEq) {
        if let Ok(scene) = eq.scene(self.rate) {
            lock(&self.state).set_output_eq(scene, false);
        }
    }

    /// Loudness normalization on or off (on by default).
    pub fn set_normalization(&self, on: bool) {
        self.command(AudioCommand::SetNormalization(on));
    }

    /// Headphone crossfeed on or off (off by default).
    pub fn set_crossfeed(&self, on: bool) {
        self.command(AudioCommand::SetCrossfeed(on));
    }

    /// A new server gain for a loaded track, for a changed loudness setting.
    pub fn set_track_gain(&self, id: &str, gain_db: f64) {
        if !(-96.0..=60.0).contains(&gain_db) {
            return;
        }
        let keys: Vec<u64> = lock(&self.shared.keys)
            .iter()
            .filter_map(|(key, (track, _))| (track == id).then_some(*key))
            .collect();
        for key in keys {
            self.command(AudioCommand::SetTrackGain {
                key,
                gain_db: gain_db as f32,
            });
        }
    }

    #[cfg(test)]
    pub fn songs_with_beats(&self) -> usize {
        self.shared.beats_found.load(Ordering::Acquire)
    }

    /// The crossfade length in seconds (0: gapless), whether tracks of one
    /// album crossfade during album playback, MixRamp in place of the length, and
    /// DJ mixing where the beats fit.
    pub fn set_crossfade(&self, seconds: f64, same_album: bool, ramp: bool, dj: bool) {
        let window_ms = if seconds.is_finite() {
            (seconds.clamp(0.0, 12.0) * 1000.0) as u32
        } else {
            0
        };
        self.command(AudioCommand::UpdateCrossfade(CrossfadeSettings {
            window_ms,
            ramp,
            dj,
            same_album,
        }));
        self.shared.dj.store(ramp && dj, Ordering::Relaxed);
    }

    pub fn state(&self) -> EngineState {
        self.atomics.state()
    }

    /// The position and duration of the playing track in seconds, and its ID.
    pub fn status(&self) -> (f64, f64, Option<String>) {
        let (key, position, duration) = self.atomics.clock().unwrap_or_default();
        (
            position as f64 / 1000.0,
            duration as f64 / 1000.0,
            self.shared.id_of(key),
        )
    }

    /// What the engine knows of its own work now.
    pub fn facts(&self) -> Facts {
        let read = |n: &AtomicU64| n.load(Ordering::Relaxed);
        let changes = lock(&self.shared.changes);
        let pending = read(&self.atomics.pending_key);
        let speed = read(&self.atomics.mix_speed);
        let gain = f32::from_bits(self.atomics.normalization_gain.load(Ordering::Relaxed));
        Facts {
            next: changes.next.filter(|c| c.next == pending && pending != 0),
            last: changes.last,
            ready_ms: read(&self.atomics.ready_ms),
            dropouts: read(&self.atomics.dropouts),
            gain_db: 20.0 * f64::from(gain.max(1e-6)).log10(),
            mixing: (speed > 0).then(|| {
                let back = read(&self.atomics.mix_back_ms);
                (speed as f64 / 1e6, back, read(&self.atomics.mix_beat))
            }),
        }
    }

    pub fn song(&self, key: u64) -> Option<String> {
        self.shared.id_of(key)
    }

    /// The playing file's format, as "Vorbis · 44.1 kHz · Stereo".
    pub fn format(&self) -> Option<String> {
        let f = self
            .shared
            .format_of(self.atomics.active_key.load(Ordering::Relaxed))?;
        let khz = f.sample_rate as f64 / 1000.0;
        let rate = format!("{khz} kHz");
        let layout = match f.channels {
            1 => "Mono".to_string(),
            2 => "Stereo".to_string(),
            n => format!("{n} channels · stereo downmix"),
        };
        let bits = f.bits.map(|b| format!("{b}-bit"));
        let decoded = [Some(f.codec.to_string()), bits, Some(rate), Some(layout)]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
        let output = self
            .atomics
            .output_format
            .lock()
            .ok()
            .and_then(|v| v.clone())
            .unwrap_or_else(|| "No open output stream".to_owned());
        let conversion = if f.sample_rate != self.rate {
            "resampled to "
        } else {
            ""
        };
        let gain = f32::from_bits(self.atomics.normalization_gain.load(Ordering::Relaxed));
        let level = if gain > 0.0 {
            format!("{:+.1} dB", 20.0 * gain.log10())
        } else {
            "muted".into()
        };
        let overlap = if self.atomics.crossfading.load(Ordering::Relaxed) {
            " · crossfading"
        } else {
            ""
        };
        Some(format!(
            "{decoded} → {conversion}{} Hz · f32 stereo · gain {level}{overlap} → {output}",
            self.rate
        ))
    }

    /// The app ID of the queued track, if one is loaded.
    pub fn queued(&self) -> Option<String> {
        match self.atomics.pending_key.load(Ordering::SeqCst) {
            0 => None,
            key => self.shared.id_of(key),
        }
    }

    /// Spectrum bands, 0 to 1, from 40 Hz to 16 kHz.
    pub fn bands(&self, count: usize) -> Vec<f32> {
        lock(&self.visualizer).bands(count)
    }

    /// The newest mono samples, -1 to 1.
    pub fn wave(&self, points: usize) -> Vec<f32> {
        lock(&self.visualizer).wave(points)
    }

    /// The RMS and peak amplitudes of the latest stereo PCM.
    pub fn levels(&self) -> super::AudioLevels {
        lock(&self.visualizer).levels()
    }

    /// The stereo samples that sounded since `cursor` (before the volume).
    pub fn pcm_since(&self, cursor: &mut u64) -> Vec<f32> {
        lock(&self.visualizer).pcm_since(cursor)
    }

    /// The mixing rate in hertz.
    pub fn rate(&self) -> u32 {
        self.rate
    }

    /// Adds a listener; it hears what the engine knows now, then every
    /// update until it returns false.
    pub fn listen(&self, listener: impl Fn(&Update) -> bool + Send + 'static) {
        let mut listeners = lock(&self.shared.listeners);
        let known = lock(&self.shared.known).clone();
        let mut alive = listener(&Update::Output(known.output));
        if let Some((id, duration)) = known.track {
            alive &= listener(&Update::Track { id, duration });
            alive &= listener(&Update::Duration(duration));
        }
        if let Some(state) = known.state {
            alive &= listener(&Update::State(state));
        }
        if let Some((seconds, id)) = known.time {
            alive &= listener(&Update::Time { seconds, id });
        }
        if alive {
            listeners.push(Box::new(listener));
        }
    }

    /// Renders `frames` stereo frames without an output (tests).
    #[cfg(test)]
    pub fn render(&self, frames: usize) -> Vec<f32> {
        let mut data = vec![0.0; frames * 2];
        lock(&self.state).process_callback(&mut data);
        data
    }

    /// Renders a block whose first frame is heard at `at` (tests).
    #[cfg(test)]
    pub fn render_heard(&self, frames: usize, at: Instant) -> Vec<f32> {
        lock(&self.state).heard_at = Some(at);
        self.render(frames)
    }

    /// Stops the output and the threads.
    pub fn shutdown(&self) {
        self.stop();
        self.shared.alive.store(false, Ordering::Release);
        let _ = self.control.send(Control::Shutdown);
        lock(&self.output).take();
        lock(&self.shared.listeners).clear();
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shutdown();
        for thread in lock(&self.threads).drain(..) {
            let _ = thread.join();
        }
    }
}

// ---------------------------------------------------------------------------
// The control thread
// ---------------------------------------------------------------------------

struct Worker {
    atomics: Arc<SharedAtomics>,
    shared: Arc<Shared>,
    commands: Commands,
    gain_jobs: Sender<(PathBuf, u64)>,
    edge_jobs: Sender<EdgeJob>,
    rate: u32,
}

/// A song whose ends nobody has measured yet.
struct EdgeJob {
    /// Its file on this device, which may still be downloading.
    path: PathBuf,
    /// What is still to do. The beats wait until DJ mixing is on.
    ramp: bool,
    beats: bool,
    trim: Option<(u32, u32)>,
    key: u64,
    /// Dead once the deck let the song go.
    held: Weak<()>,
}

/// A prepared deck: its first PCM and its decoder.
struct Prepared {
    meta: TrackMeta,
    initial: Vec<f32>,
    batches: Receiver<SampleBatch>,
    finished: bool,
    norm_gain: f32,
    seek_tx: Sender<SeekRequest>,
    held: Arc<()>,
}

impl Worker {
    fn run(self, control: Receiver<Control>) {
        while let Ok(message) = control.recv() {
            match message {
                Control::Shutdown => break,
                Control::Play {
                    track,
                    start_ms,
                    epoch,
                } => self.play(track, start_ms, epoch),
                Control::Queue {
                    track,
                    epoch,
                    revision,
                } => self.queue(track, epoch, revision),
            }
        }
    }

    fn epoch_is(&self, epoch: u64) -> bool {
        self.atomics.request_epoch.load(Ordering::SeqCst) == epoch
    }

    fn play(&self, track: Track, start_ms: u64, epoch: u64) {
        // BeginPlay ends an overlap; wait for the callback to take it.
        let deadline = Instant::now() + Duration::from_secs(2);
        while self.atomics.crossfading.load(Ordering::SeqCst)
            && self.epoch_is(epoch)
            && Instant::now() < deadline
        {
            std::thread::sleep(Duration::from_millis(5));
        }
        if !self.epoch_is(epoch) {
            return;
        }
        let deck = self.atomics.active_deck().other();
        let atomics = self.atomics.clone();
        // A newer Play or a stop ends the wait for the server.
        let wait = Wait::until(move || atomics.request_epoch.load(Ordering::SeqCst) != epoch);
        match self.prepare(&track, start_ms, deck, wait) {
            Ok((prepared, load_id, generation)) => {
                if !self.epoch_is(epoch) {
                    return;
                }
                let key = prepared.meta.key;
                self.load(deck, prepared, load_id, generation, start_ms, None);
                self.commands
                    .send(AudioCommand::TransitionToActive { user_skip: true });
                // The next queued track needs the swapped decks.
                let deadline = Instant::now() + Duration::from_secs(1);
                while self.atomics.active_key.load(Ordering::SeqCst) != key
                    && self.epoch_is(epoch)
                    && Instant::now() < deadline
                {
                    std::thread::sleep(Duration::from_millis(2));
                }
            }
            Err(message) => {
                if self.epoch_is(epoch) {
                    self.commands.send(AudioCommand::FailPlay {
                        message,
                        epoch,
                        id: Some(track.id),
                    });
                }
            }
        }
    }

    fn queue(&self, track: Track, epoch: u64, revision: u64) {
        let current = || {
            self.epoch_is(epoch) && self.atomics.preload_revision.load(Ordering::SeqCst) == revision
        };
        if !current() {
            return;
        }
        // The outgoing deck sounds until the overlap ends.
        while self.atomics.crossfading.load(Ordering::SeqCst) && current() {
            std::thread::sleep(Duration::from_millis(5));
        }
        if !current() {
            return;
        }
        let deck = self.atomics.active_deck().other();
        let atomics = self.atomics.clone();
        // This thread also starts songs, so any newer request ends the wait.
        let wait = Wait::until(move || {
            atomics.request_epoch.load(Ordering::SeqCst) != epoch
                || atomics.preload_revision.load(Ordering::SeqCst) != revision
        });
        match self.prepare(&track, 0, deck, wait) {
            Ok((prepared, load_id, generation)) => {
                if current() {
                    self.load(deck, prepared, load_id, generation, 0, Some(revision));
                }
            }
            Err(_) if current() => self.shared.emit(Update::PreloadFailed { id: track.id }),
            Err(_) => {}
        }
    }

    fn load(
        &self,
        deck: DeckId,
        mut p: Prepared,
        load_id: u64,
        generation: u64,
        start_ms: u64,
        preload_revision: Option<u64>,
    ) {
        p.meta.preload_revision = preload_revision;
        self.commands.send(AudioCommand::LoadDeck {
            deck,
            sample_rate: self.rate,
            channels: 2,
            norm_gain: p.norm_gain,
            load_id,
            generation,
            initial_samples: p.initial,
            batches: p.batches,
            fully_decoded: p.finished,
            seek_tx: Some(p.seek_tx),
            held: p.held,
            offset_frames: start_ms * u64::from(self.rate) / 1000,
            meta: p.meta,
        });
    }

    /// Opens `track` for `deck`, decodes its first half second and starts
    /// its background decoder.
    fn prepare(
        &self,
        track: &Track,
        start_ms: u64,
        deck: DeckId,
        wait: Arc<Wait>,
    ) -> Result<(Prepared, u64, u64), String> {
        let load_id = self.atomics.load_id(deck).fetch_add(1, Ordering::SeqCst) + 1;
        let generation = self.atomics.generation(deck).fetch_add(1, Ordering::SeqCst) + 1;
        let mut decoder = decode::probe(&track.path, track.stored.as_ref(), wait)?;
        if let Some((delay, padding)) = track.trim {
            decoder.trim(delay, padding);
        }
        let duration_ms = decoder.duration_ms().unwrap_or(0);
        if start_ms > 0 && (duration_ms == 0 || start_ms < duration_ms) {
            decode::seek_to_ms(&mut decoder, start_ms)?;
        }
        let size = batch_size(&decoder);
        let first = decode::decode_batch(&mut decoder, size)?;
        if decoder.wait.lost() {
            return Err("The audio stream broke off".into());
        }
        if first.is_empty() && decoder.finished && start_ms == 0 {
            return Err("The file has no audio".into());
        }
        // The first packet can reveal the actual rate and layout.
        let downmix = StereoDownmix::new(decoder.channel_layout)?;
        let mut resampler = if decoder.sample_rate != self.rate {
            Some(StreamingResampler::new(2, decoder.sample_rate, self.rate)?)
        } else {
            None
        };
        let mut initial = downmix.process(first)?;
        if let Some(r) = &mut resampler {
            initial = r.process(&initial, decoder.finished)?;
        }
        let key = self.shared.new_key(&track.id, decoder.source_format());
        let gain_db = if track.server_gain {
            track
                .gain_db
                .filter(|db| (-96.0..=60.0).contains(db))
                .map(|db| db as f32)
        } else {
            let measured = lock(&self.shared.gains).get(&track.path).copied();
            let gain_db = decoder
                .gains
                .for_playback(track.album_playback)
                .or(measured);
            // Never start a second, full-track analysis download or cache ticket URLs.
            if gain_db.is_none() && super::remote::url(&track.path).is_none() {
                let _ = self.gain_jobs.send((track.path.clone(), key));
            }
            gain_db
        };
        let ramp = track.edges.as_ref().and_then(Ramp::new);
        let measure = ramp.is_none();
        let meta = TrackMeta {
            key,
            duration_ms,
            album: track.album.clone(),
            album_playback: track.album_playback,
            gain_db,
            ramp,
            beats: None,
            audible_start_ms: track.audible_start_ms,
            audible_end_ms: track.audible_end_ms,
            skip_crossfade: false,
            preload_revision: None,
        };
        let finished = decoder.finished;
        let (seek_tx, seek_rx) = bounded(4);
        let produced = start_ms * u64::from(self.rate) / 1000 + (initial.len() / 2) as u64;
        // A short track can finish decoding before the first callback.
        // Publish its receiver together with the deck, including any queued EOF.
        let (tx, batches) = bounded(8);
        let held = Arc::new(());
        let file = match &track.stored {
            Some(stored) => Some(&stored.path),
            None => super::remote::url(&track.path)
                .is_none()
                .then_some(&track.path),
        };
        if let Some(path) = file {
            let _ = self.edge_jobs.send(EdgeJob {
                path: path.clone(),
                ramp: measure,
                beats: true,
                trim: track.trim,
                key,
                held: Arc::downgrade(&held),
            });
        }
        // From here on the deck decides: its reads wait while it holds this
        // track and no seek asks for another place.
        let (atomics, deck_holds, seeks) =
            (self.atomics.clone(), Arc::downgrade(&held), seek_rx.clone());
        decoder.wait.set(move || {
            deck_holds.strong_count() == 0
                || atomics.load_id(deck).load(Ordering::SeqCst) != load_id
                || !seeks.is_empty()
        });
        let worker = Decoder {
            decoder,
            resampler,
            downmix,
            key,
            deck,
            generation,
            load_id,
            tx,
            held: Arc::downgrade(&held),
            atomics: self.atomics.clone(),
            rate: self.rate,
            seek_rx,
            produced,
        };
        std::thread::Builder::new()
            .name(format!("heya-audio-decode-{key}"))
            .spawn(move || worker.run())
            .map_err(|e| format!("audio decoder thread: {e}"))?;
        Ok((
            Prepared {
                meta,
                initial,
                batches,
                finished,
                norm_gain: loudness::replay_gain(gain_db),
                seek_tx,
                held,
            },
            load_id,
            generation,
        ))
    }
}

fn batch_size(decoder: &DecoderSetup) -> usize {
    ((decoder.sample_rate as usize * decoder.channels as usize) / 2).clamp(4096, 262144)
}

/// A deck's background decoder: keeps about [`AHEAD_SECONDS`] decoded,
/// follows seeks, and stops when its deck loads something else.
struct Decoder {
    decoder: DecoderSetup,
    resampler: Option<StreamingResampler>,
    downmix: StereoDownmix,
    key: u64,
    deck: DeckId,
    generation: u64,
    load_id: u64,
    tx: Sender<SampleBatch>,
    /// Dead once the deck let the track go.
    held: Weak<()>,
    atomics: Arc<SharedAtomics>,
    rate: u32,
    seek_rx: Receiver<SeekRequest>,
    produced: u64,
}

impl Decoder {
    fn current(&self) -> bool {
        self.held.strong_count() > 0
            && self.atomics.load_id(self.deck).load(Ordering::SeqCst) == self.load_id
    }

    fn send(&self, mut batch: SampleBatch) -> Result<(), ()> {
        loop {
            if !self.current() {
                return Err(());
            }
            match self.tx.send_timeout(batch, DECODER_REST) {
                Ok(()) => return Ok(()),
                Err(crossbeam_channel::SendTimeoutError::Timeout(returned)) => batch = returned,
                Err(crossbeam_channel::SendTimeoutError::Disconnected(_)) => return Err(()),
            }
        }
    }

    /// Rests while enough is decoded. A seek ends the rest at once.
    fn rest(&self) -> Result<Option<SeekRequest>, ()> {
        match self.seek_rx.recv_timeout(DECODER_REST) {
            Ok(seek) => Ok(Some(seek)),
            Err(crossbeam_channel::RecvTimeoutError::Timeout) => Ok(None),
            Err(crossbeam_channel::RecvTimeoutError::Disconnected) => Err(()),
        }
    }

    fn fail(&self, message: String) {
        let _ = self.send(SampleBatch {
            key: self.key,
            generation: self.generation,
            samples: Vec::new(),
            fully_decoded: false,
            error: Some(message),
        });
    }

    fn run(mut self) {
        let ahead = u64::from(self.rate) * AHEAD_SECONDS;
        let size = batch_size(&self.decoder);
        let mut finished_reported = false;
        let mut latest = None;
        loop {
            if !self.current() {
                return;
            }
            loop {
                match self.seek_rx.try_recv() {
                    Ok(seek) => latest = Some(seek),
                    Err(crossbeam_channel::TryRecvError::Empty) => break,
                    Err(crossbeam_channel::TryRecvError::Disconnected) => return,
                }
            }
            if let Some(seek) = latest.take() {
                self.generation = seek.generation;
                self.produced = seek.position_ms * u64::from(self.rate) / 1000;
                // A container that cannot seek there (the last page of an
                // Ogg file) ends the track rather than failing playback.
                if decode::seek_to_ms(&mut self.decoder, seek.position_ms).is_err() {
                    if self.decoder.wait.lost() {
                        // The server did not bring that place: a newer seek
                        // replaced this one, or the stream is gone.
                        if self.seek_rx.is_empty() {
                            return self.fail("The audio stream broke off".into());
                        }
                        continue;
                    }
                    self.decoder.finished = true;
                    self.decoder.aborted = false;
                }
                if let Some(r) = &mut self.resampler {
                    r.reset();
                }
                finished_reported = false;
            }
            if self.decoder.finished {
                if !finished_reported {
                    let error = self
                        .decoder
                        .aborted
                        .then(|| "The audio file ended early".to_string());
                    let aborted = self.decoder.aborted;
                    let _ = self.send(SampleBatch {
                        key: self.key,
                        generation: self.generation,
                        samples: Vec::new(),
                        fully_decoded: !aborted,
                        error,
                    });
                    finished_reported = true;
                    if aborted {
                        return;
                    }
                }
                // Stay available for a seek back.
                match self.rest() {
                    Ok(seek) => latest = seek,
                    Err(()) => return,
                }
                continue;
            }
            let playhead = self.atomics.playhead(self.deck).load(Ordering::Acquire);
            if self.produced > playhead.saturating_add(ahead) {
                match self.rest() {
                    Ok(seek) => latest = seek,
                    Err(()) => return,
                }
                continue;
            }
            let interrupt = (
                self.atomics.clone(),
                self.deck,
                self.load_id,
                self.seek_rx.clone(),
            );
            let batch = decode::decode_batch_interruptible(&mut self.decoder, size, || {
                interrupt.0.load_id(interrupt.1).load(Ordering::SeqCst) != interrupt.2
                    || !interrupt.3.is_empty()
            });
            let batch = match batch {
                Ok(batch) => batch,
                Err(error) => return self.fail(format!("Audio decoding failed: {error}")),
            };
            if !self.current() {
                return;
            }
            if !self.seek_rx.is_empty() {
                continue;
            }
            let mut samples = match self.downmix.process(batch) {
                Ok(s) => s,
                Err(error) => return self.fail(error),
            };
            if let Some(r) = &mut self.resampler {
                samples = match r.process(&samples, self.decoder.finished) {
                    Ok(s) => s,
                    Err(error) => return self.fail(error),
                };
            }
            if samples.is_empty() {
                continue;
            }
            self.produced += (samples.len() / 2) as u64;
            let batch = SampleBatch {
                key: self.key,
                generation: self.generation,
                samples,
                fully_decoded: false,
                error: None,
            };
            if self.send(batch).is_err() {
                return;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Loudness worker and event dispatcher
// ---------------------------------------------------------------------------

/// Measures files without ReplayGain tags, one at a time, newest first.
fn measure(jobs: Receiver<(PathBuf, u64)>, shared: Arc<Shared>, commands: Commands) {
    while let Ok(mut job) = jobs.recv() {
        // Only the newest request matters; older ones are for tracks gone by.
        let mut queued = Vec::new();
        while let Ok(next) = jobs.try_recv() {
            queued.push(std::mem::replace(&mut job, next));
        }
        for (path, key) in std::iter::once(job).chain(queued.into_iter().rev()) {
            if !shared.alive.load(Ordering::Acquire) {
                return;
            }
            let known = lock(&shared.gains).get(&path).copied();
            let gain = match known {
                Some(gain) => Some(gain),
                None => loudness::analyze_file(&path, || shared.alive.load(Ordering::Acquire)).ok(),
            };
            if let Some(gain_db) = gain {
                lock(&shared.gains).insert(path, gain_db);
                commands.try_send(AudioCommand::SetTrackGain { key, gain_db });
            }
        }
    }
}

/// Measures the ends of songs on this device, as soon as their file is whole.
fn measure_edges(jobs: Receiver<EdgeJob>, shared: Arc<Shared>, commands: Commands) {
    let mut waiting: Vec<EdgeJob> = Vec::new();
    let mut finder: Option<Finder> = None;
    let mut known: VecDeque<(PathBuf, Beats)> = VecDeque::new();
    loop {
        let next = if waiting.is_empty() {
            jobs.recv().map_err(|_| RecvTimeoutError::Disconnected)
        } else {
            jobs.recv_timeout(DOWNLOAD_REST)
        };
        match next {
            Ok(job) => waiting.push(job),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let gone =
            |held: &Weak<()>| held.strong_count() == 0 || !shared.alive.load(Ordering::Acquire);
        waiting.retain(|job| !gone(&job.held) && (job.ramp || job.beats));
        let open = |job: &EdgeJob| {
            let mut song = decode::probe_file(&job.path).ok()?;
            if let Some((delay, padding)) = job.trim {
                song.trim(delay, padding);
            }
            Some(song)
        };
        for job in waiting
            .iter_mut()
            .filter(|job| job.ramp && job.path.is_file())
        {
            job.ramp = false;
            let ramp = open(job)
                .and_then(|mut song| Edges::read(&mut song, || gone(&job.held)))
                .and_then(|edges| Ramp::new(&edges));
            if let Some(ramp) = ramp {
                commands.try_send(AudioCommand::SetTrackRamp { key: job.key, ramp });
            }
        }
        // One song a turn: it takes some seconds, and curves come first.
        let dj = shared.dj.load(Ordering::Relaxed);
        let job = waiting
            .iter_mut()
            .find(|job| dj && job.beats && job.path.is_file());
        if let Some(job) = job {
            job.beats = false;
            let mut beats = known
                .iter()
                .find(|(path, _)| *path == job.path)
                .map(|(_, beats)| beats.clone());
            if beats.is_none() {
                if finder.is_none() {
                    finder = Finder::new();
                }
                beats = finder
                    .as_mut()
                    .zip(open(job))
                    .and_then(|(finder, mut song)| {
                        finder.read(&mut song, || {
                            gone(&job.held) || !shared.dj.load(Ordering::Relaxed)
                        })
                    });
                if let Some(beats) = &beats {
                    known.push_back((job.path.clone(), beats.clone()));
                    if known.len() > BEATS_KEPT {
                        known.pop_front();
                    }
                }
            }
            if let Some(beats) = beats {
                commands.try_send(AudioCommand::SetTrackBeats {
                    key: job.key,
                    beats,
                });
                #[cfg(test)]
                shared.beats_found.fetch_add(1, Ordering::AcqRel);
            }
        }
        if !dj {
            finder = None;
        }
    }
}

/// Turns the callback's events into updates, and reports the position
/// while it changes.
fn dispatch(events: Receiver<EngineEvent>, shared: Arc<Shared>, atomics: Arc<SharedAtomics>) {
    let mut last_time: Option<(u64, u64)> = None;
    let mut last_report = Instant::now();
    loop {
        match events.recv_timeout(TIME_INTERVAL) {
            Ok(event) => match event {
                EngineEvent::State(state) => {
                    shared.emit(Update::State(state));
                    last_time = None;
                }
                EngineEvent::Change(change) => lock(&shared.changes).next = Some(change),
                EngineEvent::TrackStarted { key, duration_ms } => {
                    lock(&shared.changes).started(key);
                    if let Some(id) = shared.id_of(key) {
                        let duration = duration_ms as f64 / 1000.0;
                        shared.emit(Update::Track { id, duration });
                        shared.emit(Update::Duration(duration));
                        last_time = None;
                    }
                }
                EngineEvent::Finished { key } => {
                    if let Some(id) = shared.id_of(key) {
                        if let Some((active, position, _)) = atomics.clock()
                            && active == key
                        {
                            shared.emit(Update::Time {
                                seconds: position as f64 / 1000.0,
                                id: id.clone(),
                            });
                        }
                        shared.emit(Update::Ended { id });
                    }
                }
                EngineEvent::Error { message, id, key } => shared.emit(Update::Error {
                    message,
                    id: id.or_else(|| shared.id_of(key)),
                }),
                EngineEvent::TrackEnded {
                    key,
                    position_ms,
                    reason,
                } => {
                    if let Some(id) = shared.id_of(key) {
                        shared.emit(Update::Retired {
                            id,
                            seconds: position_ms as f64 / 1000.0,
                            finished: reason == super::types::TrackEndReason::Natural,
                        });
                    }
                }
                EngineEvent::PreloadDecodeFailed { key } => {
                    if let Some(id) = shared.id_of(key) {
                        shared.emit(Update::PreloadFailed { id });
                    }
                }
            },
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if !shared.alive.load(Ordering::Acquire) {
            return;
        }
        if last_report.elapsed() >= TIME_INTERVAL || last_time.is_none() {
            if let Some((key, position, _)) = atomics.clock()
                && last_time != Some((key, position))
                && let Some(id) = shared.id_of(key)
            {
                shared.emit(Update::Time {
                    seconds: position as f64 / 1000.0,
                    id,
                });
                last_time = Some((key, position));
            }
            last_report = Instant::now();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::tests::{Dir, write_wav};

    #[test]
    fn server_gain_bypasses_the_measurement_cache_and_queue() {
        let dir = Dir::new("server-gain-analysis");
        let path = dir.file("untagged.wav");
        let rate = 44100;
        write_wav(&path, rate, 2, &[0.125; 512]);

        let engine = Engine::without_output(rate).unwrap();
        let (gain_jobs, pending_jobs) = unbounded();
        let worker = Worker {
            atomics: Arc::new(SharedAtomics::new()),
            shared: engine.shared.clone(),
            commands: engine.commands.clone(),
            gain_jobs,
            edge_jobs: unbounded().0,
            rate,
        };
        let mut track = Track {
            path: path.clone(),
            server_gain: true,
            ..Track::default()
        };
        let (prepared, _, _) = worker
            .prepare(&track, 0, DeckId::A, Arc::default())
            .unwrap();
        assert_eq!(prepared.meta.gain_db, None);
        assert!(pending_jobs.is_empty());

        lock(&worker.shared.gains).insert(path, -8.0);
        let (prepared, _, _) = worker
            .prepare(&track, 0, DeckId::B, Arc::default())
            .unwrap();
        assert_eq!(prepared.meta.gain_db, None);
        assert!(pending_jobs.is_empty());

        track.gain_db = Some(60.0);
        let (prepared, _, _) = worker
            .prepare(&track, 0, DeckId::A, Arc::default())
            .unwrap();
        assert_eq!(prepared.meta.gain_db, Some(60.0));

        track.server_gain = false;
        let (prepared, _, _) = worker
            .prepare(&track, 0, DeckId::B, Arc::default())
            .unwrap();
        assert_eq!(prepared.meta.gain_db, Some(-8.0));

        lock(&worker.shared.gains).clear();
        let (prepared, _, _) = worker
            .prepare(&track, 0, DeckId::A, Arc::default())
            .unwrap();
        assert_eq!(
            pending_jobs.try_recv().unwrap(),
            (track.path, prepared.meta.key)
        );
    }
}
