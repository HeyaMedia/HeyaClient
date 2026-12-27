//! Types shared by the engine's threads: states, decks, track metadata, and
//! the messages between the control thread, the decoders and the render
//! callback. Ported from Hibiki's `audio_engine/{types,command,event}.rs`.

use super::beats::Beats;
use super::crossfade::CrossfadeSettings;
use super::ramp::Ramp;

/// The engine's playback state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineState {
    Stopped,
    Buffering,
    Playing,
    Paused,
}

impl EngineState {
    pub fn to_u8(self) -> u8 {
        match self {
            Self::Stopped => 0,
            Self::Buffering => 1,
            Self::Playing => 2,
            Self::Paused => 3,
        }
    }

    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Buffering,
            2 => Self::Playing,
            3 => Self::Paused,
            _ => Self::Stopped,
        }
    }

    /// Its name for TSX: `"stopped"`, `"buffering"`, `"playing"` or `"paused"`.
    pub fn name(self) -> &'static str {
        match self {
            Self::Stopped => "stopped",
            Self::Buffering => "buffering",
            Self::Playing => "playing",
            Self::Paused => "paused",
        }
    }
}

/// One of the two physical decks. One plays; the other holds the next track.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeckId {
    A,
    B,
}

impl DeckId {
    pub fn other(self) -> Self {
        match self {
            Self::A => Self::B,
            Self::B => Self::A,
        }
    }
}

/// The encoded format of a loaded file.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SourceFormat {
    pub codec: &'static str,
    pub sample_rate: u32,
    pub channels: u16,
    pub bits: Option<u32>,
}

/// What the engine knows of a track in a deck.
#[derive(Debug, Clone, Default)]
pub struct TrackMeta {
    /// The engine's key for this load (unique per load, never 0).
    pub key: u64,
    pub duration_ms: u64,
    /// The release it belongs to; empty when unknown. Same-album pairs keep
    /// their gap during album playback.
    pub album: String,
    /// The listener started this album deliberately.
    pub album_playback: bool,
    /// ReplayGain-compatible track gain in dB, when known.
    pub gain_db: Option<f32>,
    /// How loud its ends are, once the server or this device has measured them.
    pub ramp: Option<Ramp>,
    /// Its beats, when DJ mixing is on and this device has looked.
    pub beats: Option<Beats>,
    /// Where the track is first and last audible, when the server has read it.
    pub audible_start_ms: Option<u32>,
    pub audible_end_ms: Option<u32>,
    pub skip_crossfade: bool,
    /// The queue revision that loaded this track as a preload.
    pub preload_revision: Option<u64>,
}

/// Why a track stopped sounding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackEndReason {
    Natural,
    Skipped,
    Stopped,
    Error,
}

/// A decoder's batch of PCM at the mixing rate, for one deck.
pub struct SampleBatch {
    pub key: u64,
    pub generation: u64,
    pub samples: Vec<f32>,
    pub fully_decoded: bool,
    pub error: Option<String>,
}

/// A seek is one message, so its target and generation cannot be torn apart.
#[derive(Debug, Clone, Copy)]
pub struct SeekRequest {
    pub position_ms: u64,
    pub generation: u64,
}

/// Messages from the control thread to the render callback: no I/O, and
/// the callback never blocks on them.
pub enum AudioCommand {
    /// Prepares a deck for a new track, with its first PCM.
    LoadDeck {
        deck: DeckId,
        meta: TrackMeta,
        sample_rate: u32,
        channels: u16,
        norm_gain: f32,
        load_id: u64,
        generation: u64,
        initial_samples: Vec<f32>,
        batches: crossbeam_channel::Receiver<SampleBatch>,
        fully_decoded: bool,
        seek_tx: Option<crossbeam_channel::Sender<SeekRequest>>,
        /// Its decoder stops once the deck drops this.
        held: std::sync::Arc<()>,
        /// Where the first PCM starts in the track, in mixing-rate frames.
        offset_frames: u64,
    },
    /// A play request started: keep mixing the audible deck until the new
    /// one arrives with `TransitionToActive`.
    BeginPlay,
    /// The loading deck becomes the active one: a short duck for a skip, or
    /// a hard cut.
    TransitionToActive {
        user_skip: bool,
    },
    /// Forget the queued track.
    ClearPreload,
    /// A play request failed before its deck loaded. The song it replaced stops too.
    FailPlay {
        message: String,
        epoch: u64,
        id: Option<String>,
    },
    Pause,
    Resume,
    /// Resumes a paused track so that its next frame is heard at this instant.
    StartAt(std::time::Instant),
    Stop,
    Seek {
        position_ms: u64,
    },
    SetVolume(f32),
    SetRate(f64),
    SetNormalization(bool),
    SetCrossfeed(bool),
    /// A loudness measurement that finished after its track loaded.
    SetTrackGain {
        key: u64,
        gain_db: f32,
    },
    /// The loudness of a track's ends, measured after it loaded.
    SetTrackRamp {
        key: u64,
        ramp: Ramp,
    },
    SetTrackBeats {
        key: u64,
        beats: Beats,
    },
    UpdateCrossfade(CrossfadeSettings),
}

/// What the render callback reports, for the dispatcher thread.
#[derive(Debug, Clone, PartialEq)]
pub enum EngineEvent {
    State(EngineState),
    /// A track's first frames reached the output.
    TrackStarted {
        key: u64,
        duration_ms: u64,
    },
    /// A track stopped sounding.
    TrackEnded {
        key: u64,
        position_ms: u64,
        reason: TrackEndReason,
    },
    /// The active track ended and nothing followed it.
    Finished {
        key: u64,
    },
    Error {
        message: String,
        id: Option<String>,
        key: u64,
    },
    PreloadDecodeFailed {
        key: u64,
    },
    /// How the next song will follow.
    Change(super::facts::Change),
}
