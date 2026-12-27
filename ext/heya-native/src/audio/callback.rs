//! The render callback's state, owned by the output thread: two decks, the
//! DSP chain, the transition scheduler and the play/pause envelope. It
//! takes commands and decoded PCM from lock-free channels, writes the
//! position to atomics and sends events and visualizer PCM without
//! blocking. Ported from Hibiki's `audio_engine/callback.rs`.

use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use crossbeam_channel::{Receiver, Sender};

use super::beats::{self, Plan};
use super::blend::Blend;
use super::crossfade::{
    CrossfadeParams, CrossfadeSettings, Scheduler, SchedulerAction, SchedulerMode, TransitionPlan,
    compute_skip_duck, compute_transition, dj_transition, ramp_transition,
    should_suppress_crossfade,
};
use super::deck::{DeckManager, DeckState, FadeCurve};
use super::dsp::{DspChain, EqScene};
use super::envelope::{FADE_MS, LEVEL_FADE_MS, PlaybackEnvelope};
use super::facts::{Change, Way, Which, Why};
use super::loudness;
use super::mixer;
use super::ramp;
use super::spectrum::VisSender;
use super::types::{AudioCommand, DeckId, EngineEvent, EngineState, SeekRequest, TrackEndReason};

/// The duck for a track the listener chooses while another plays.
const SKIP_DUCK_MS: u32 = 500;

/// Only against a click, at a start whose time is set.
const TIMED_FADE_MS: u64 = 5;

/// The most of a track's silence or fade that an overlap leaves out at an end.
const MAX_TRIM_SEC: f32 = 15.0;

/// State the callback writes and other threads read.
pub struct SharedAtomics {
    pub state: AtomicU8,
    clock_revision: AtomicU64,
    position_ms: AtomicU64,
    duration_ms: AtomicU64,
    pub active_key: AtomicU64,
    /// When `position_ms` is heard, in microseconds since `epoch`; 0 while unknown.
    heard_us: AtomicU64,
    epoch: Instant,
    pub crossfading: AtomicBool,
    /// 0 = A, 1 = B.
    pub active_deck: AtomicU8,
    /// The newest play (or stop) request; loads of older ones are dropped.
    pub request_epoch: AtomicU64,
    /// The newest queue change; preloads of older ones are dropped.
    pub preload_revision: AtomicU64,
    pub deck_a_load_id: AtomicU64,
    pub deck_b_load_id: AtomicU64,
    pub deck_a_generation: AtomicU64,
    pub deck_b_generation: AtomicU64,
    pub deck_a_playhead_frames: AtomicU64,
    pub deck_b_playhead_frames: AtomicU64,
    /// The key of the track the pending deck holds, 0 for none.
    pub pending_key: AtomicU64,
    /// Nothing sounds and no fade runs: the output may pause its stream.
    pub output_idle: AtomicBool,
    // Only the stream owner and status reader use this lock, never the callback.
    pub output_format: std::sync::Mutex<Option<String>>,
    pub normalization_gain: std::sync::atomic::AtomicU32,
    /// How often there was no sound in time, since the start.
    pub dropouts: AtomicU64,
    /// How much decoded sound waits, in milliseconds.
    pub ready_ms: AtomicU64,
    /// The speed of a song in a DJ mix, in millionths; 0 outside of one.
    pub mix_speed: AtomicU64,
    /// Milliseconds until that song has its own tempo again.
    pub mix_back_ms: AtomicU64,
    /// The beat of the mix that sounds, from 1; 0 after the last.
    pub mix_beat: AtomicU64,
}

impl SharedAtomics {
    pub fn new() -> Self {
        Self {
            state: AtomicU8::new(EngineState::Stopped.to_u8()),
            clock_revision: AtomicU64::new(0),
            position_ms: AtomicU64::new(0),
            duration_ms: AtomicU64::new(0),
            active_key: AtomicU64::new(0),
            heard_us: AtomicU64::new(0),
            epoch: Instant::now(),
            crossfading: AtomicBool::new(false),
            active_deck: AtomicU8::new(0),
            request_epoch: AtomicU64::new(0),
            preload_revision: AtomicU64::new(0),
            deck_a_load_id: AtomicU64::new(0),
            deck_b_load_id: AtomicU64::new(0),
            deck_a_generation: AtomicU64::new(0),
            deck_b_generation: AtomicU64::new(0),
            deck_a_playhead_frames: AtomicU64::new(0),
            deck_b_playhead_frames: AtomicU64::new(0),
            pending_key: AtomicU64::new(0),
            output_idle: AtomicBool::new(true),
            output_format: std::sync::Mutex::new(None),
            normalization_gain: std::sync::atomic::AtomicU32::new(1.0_f32.to_bits()),
            dropouts: AtomicU64::new(0),
            ready_ms: AtomicU64::new(0),
            mix_speed: AtomicU64::new(0),
            mix_back_ms: AtomicU64::new(0),
            mix_beat: AtomicU64::new(0),
        }
    }

    pub fn state(&self) -> EngineState {
        EngineState::from_u8(self.state.load(Ordering::Relaxed))
    }

    fn set_clock(&self, key: u64, position_ms: u64, duration_ms: u64, heard: Option<Instant>) {
        let heard_us = heard.map_or(0, |at| {
            at.saturating_duration_since(self.epoch).as_micros() as u64
        });
        self.clock_revision.fetch_add(1, Ordering::SeqCst);
        self.position_ms.store(position_ms, Ordering::SeqCst);
        self.duration_ms.store(duration_ms, Ordering::SeqCst);
        self.active_key.store(key, Ordering::SeqCst);
        self.heard_us.store(heard_us, Ordering::SeqCst);
        self.clock_revision.fetch_add(1, Ordering::SeqCst);
    }

    /// Keep a position tied to its track across a deck swap.
    pub fn clock(&self) -> Option<(u64, u64, u64)> {
        for _ in 0..3 {
            let revision = self.clock_revision.load(Ordering::SeqCst);
            if revision & 1 != 0 {
                continue;
            }
            let key = self.active_key.load(Ordering::SeqCst);
            let position = self.position_ms.load(Ordering::SeqCst);
            let duration = self.duration_ms.load(Ordering::SeqCst);
            if revision == self.clock_revision.load(Ordering::SeqCst) {
                return Some((key, position, duration));
            }
        }
        None
    }

    /// How long until the listener hears the position of [`Self::clock`], in
    /// seconds; none while no output renders. Negative once it was heard.
    pub fn output_delay(&self) -> Option<f64> {
        let heard = self.heard_us.load(Ordering::SeqCst);
        (heard > 0).then(|| heard as f64 / 1e6 - self.epoch.elapsed().as_secs_f64())
    }

    pub fn active_deck(&self) -> DeckId {
        if self.active_deck.load(Ordering::SeqCst) == 0 {
            DeckId::A
        } else {
            DeckId::B
        }
    }

    pub fn load_id(&self, deck: DeckId) -> &AtomicU64 {
        match deck {
            DeckId::A => &self.deck_a_load_id,
            DeckId::B => &self.deck_b_load_id,
        }
    }

    pub fn generation(&self, deck: DeckId) -> &AtomicU64 {
        match deck {
            DeckId::A => &self.deck_a_generation,
            DeckId::B => &self.deck_b_generation,
        }
    }

    pub fn playhead(&self, deck: DeckId) -> &AtomicU64 {
        match deck {
            DeckId::A => &self.deck_a_playhead_frames,
            DeckId::B => &self.deck_b_playhead_frames,
        }
    }
}

/// Everything the render callback owns.
pub struct AudioCallbackState {
    pub deck_mgr: DeckManager,
    pub dsp_chain: DspChain,
    pub scheduler: Scheduler,
    pub crossfade_settings: CrossfadeSettings,
    scheduled_transition: Option<TransitionPlan>,
    /// The beats of that transition, for a DJ mix.
    scheduled_mix: Option<Plan>,
    /// The change of songs that was told last.
    told: Option<Change>,
    pub is_crossfading: bool,
    crossfade_out_key: u64,
    crossfade_out_reason: TrackEndReason,
    next_playback_id: u64,
    crossfade_remaining_frames: u64,
    playback_rate: f64,
    pub normalization_enabled: bool,
    paused: bool,
    playback_envelope: PlaybackEnvelope,
    waiting_for_play: bool,
    pending_seek_ms: Option<u64>,
    /// The latest seek target; it applies once the output faded out.
    seek_after_fade_ms: Option<u64>,
    pending_play_paused: bool,
    /// A paused track waits for this instant.
    start_at: Option<Instant>,
    /// When the first frame of the next block is heard, told by the output.
    pub heard_at: Option<Instant>,

    cmd_rx: Receiver<AudioCommand>,
    event_tx: Sender<EngineEvent>,
    vis_tx: VisSender,
    pub atomics: Arc<SharedAtomics>,

    /// The mixing rate and channels (stereo).
    pub sample_rate: u32,
    pub channels: u16,
}

impl AudioCallbackState {
    pub fn new(
        cmd_rx: Receiver<AudioCommand>,
        event_tx: Sender<EngineEvent>,
        vis_tx: VisSender,
        atomics: Arc<SharedAtomics>,
        sample_rate: u32,
    ) -> Self {
        let mut deck_mgr = DeckManager::new();
        deck_mgr.deck_a.sample_rate = sample_rate;
        deck_mgr.deck_b.sample_rate = sample_rate;
        Self {
            deck_mgr,
            dsp_chain: DspChain::new(sample_rate),
            scheduler: Scheduler::new(),
            crossfade_settings: CrossfadeSettings::default(),
            scheduled_transition: None,
            scheduled_mix: None,
            told: None,
            is_crossfading: false,
            crossfade_out_key: 0,
            crossfade_out_reason: TrackEndReason::Natural,
            next_playback_id: 1,
            crossfade_remaining_frames: 0,
            playback_rate: 1.0,
            normalization_enabled: true,
            paused: false,
            playback_envelope: PlaybackEnvelope::new(),
            waiting_for_play: false,
            pending_seek_ms: None,
            seek_after_fade_ms: None,
            pending_play_paused: false,
            start_at: None,
            heard_at: None,
            cmd_rx,
            event_tx,
            vis_tx,
            atomics,
            sample_rate,
            channels: 2,
        }
    }

    // -----------------------------------------------------------------------
    // The callback
    // -----------------------------------------------------------------------

    /// Fills `data` (interleaved, `self.channels` wide) with the next block.
    pub fn process_callback(&mut self, data: &mut [f32]) {
        let ch = usize::from(self.channels.max(1));
        // Take decoded data first: a decoder may have queued its final batch.
        self.drain_sample_batches();
        self.process_commands();
        self.finish_seek_fade(false);
        self.check_decode_failure();
        self.check_buffering_resume();
        data.fill(0.0);
        // A timed start can fall inside this block: what lies before it stays silent.
        let lead = self.frames_until_start(data.len() / ch) * ch;
        let block_frames = data.len() / ch;
        let data = &mut data[lead..];
        // Split at transition and end boundaries, so a tail is neither cut
        // nor padded with silence when the next deck is ready.
        let rendered_frames = self.mix_with_transitions(data);
        self.deck_mgr.active_deck_mut().trim_played_samples();
        if self.is_crossfading {
            self.deck_mgr.pending_deck_mut().trim_played_samples();
        }
        // Filters follow the source clock: silence during a pause or an
        // underrun must not consume their history.
        let rendered = rendered_frames * ch;
        if rendered > 0 {
            self.dsp_chain.process(&mut data[..rendered], self.channels);
        }
        self.playback_envelope
            .apply(&mut data[..rendered], self.channels);
        data[rendered..].fill(0.0);
        // The visualizer sees the music before the volume: muting keeps it moving.
        if rendered > 0 {
            self.vis_tx.send(&data[..rendered]);
            self.dsp_chain.apply_volume(&mut data[..rendered]);
        }
        let active = self.deck_mgr.active_deck();
        self.atomics
            .normalization_gain
            .store(active.norm_gain.to_bits(), Ordering::Relaxed);
        if self.paused && active.position >= active.samples.len() {
            self.playback_envelope.silence();
        }
        if self.paused
            && self.waiting_for_play
            && self.is_crossfading
            && !self.playback_envelope.is_fading_out()
        {
            self.crossfade_remaining_frames = 0;
            self.check_crossfade_complete(0);
        }
        self.finish_seek_fade(false);
        // The position stands after the last rendered frame.
        self.heard_at = self
            .heard_at
            .map(|at| at + self.frames_long(lead / ch + rendered_frames));
        self.update_position_atomics();
        self.heard_at = self
            .heard_at
            .map(|at| at + self.frames_long(block_frames - lead / ch - rendered_frames));
        self.atomics
            .crossfading
            .store(self.is_crossfading, Ordering::SeqCst);
        self.atomics
            .output_idle
            .store(self.output_is_idle(), Ordering::Relaxed);
    }

    fn frames_long(&self, frames: usize) -> Duration {
        Duration::from_secs_f64(frames as f64 / f64::from(self.sample_rate))
    }

    /// Silent frames before a timed start, or 0. Starts the track when its
    /// instant is in this block or has passed.
    fn frames_until_start(&mut self, frames: usize) -> usize {
        let Some(at) = self.start_at else { return 0 };
        let heard = self.heard_at.unwrap_or_else(Instant::now);
        let wait = at.saturating_duration_since(heard).as_secs_f64();
        let lead = (wait * f64::from(self.sample_rate)).round() as usize;
        if lead >= frames {
            return 0;
        }
        self.handle_command(AudioCommand::Resume);
        // The usual fade would blur the start; this one only avoids a click.
        self.playback_envelope.silence();
        self.playback_envelope
            .fade_over(1.0, self.sample_rate, TIMED_FADE_MS);
        lead
    }

    /// Paused or stopped, with no fade running.
    pub fn set_output_eq(&mut self, scene: EqScene, new_stream: bool) {
        if new_stream {
            self.dsp_chain.replace_output_scene(scene);
        } else {
            let frames = if self.state() == EngineState::Playing && !self.paused {
                self.sample_rate / 40
            } else {
                0
            };
            self.dsp_chain.apply_prepared_eq(scene, frames);
        }
    }

    pub fn output_is_idle(&self) -> bool {
        (self.paused || self.state() == EngineState::Stopped)
            && self.start_at.is_none()
            && !self.playback_envelope.is_fading_out()
    }

    /// Takes commands and PCM while no output device renders.
    pub fn poll_without_output(&mut self) {
        self.heard_at = None;
        self.drain_sample_batches();
        self.process_commands();
        self.finish_seek_fade(true);
        if self.paused {
            self.playback_envelope.silence();
            if self.waiting_for_play && self.is_crossfading {
                self.crossfade_remaining_frames = 0;
                self.check_crossfade_complete(0);
            }
        }
        self.check_decode_failure();
        self.update_position_atomics();
        self.atomics
            .crossfading
            .store(self.is_crossfading, Ordering::SeqCst);
        self.atomics
            .output_idle
            .store(self.output_is_idle(), Ordering::Relaxed);
    }

    pub fn output_disconnected(&mut self) {
        if self.state() == EngineState::Playing {
            self.set_state(EngineState::Buffering);
        }
    }

    fn mix_with_transitions(&mut self, data: &mut [f32]) -> usize {
        let out_ch = usize::from(self.channels.max(1));
        let mut offset = 0;
        while offset + out_ch <= data.len() {
            self.tick_scheduler();
            let fading_pause = self.paused && self.playback_envelope.is_fading_out();
            if !fading_pause && (self.paused || self.state() != EngineState::Playing) {
                break;
            }
            let active = self.deck_mgr.active_deck();
            let available = active.renderable(self.playback_rate);
            if available == 0 {
                break;
            }
            let mut frames = ((data.len() - offset) / out_ch).min(available);
            if self.paused || self.seek_after_fade_ms.is_some() {
                // Stop exactly where the fade-out ends.
                frames = frames.min(
                    (self.playback_envelope.remaining_frames() as usize)
                        .saturating_sub(offset / out_ch),
                );
            }
            if self.is_crossfading {
                frames = frames.min(self.crossfade_remaining_frames as usize);
            } else if !self.waiting_for_play && !self.paused && self.seek_after_fade_ms.is_none() {
                let position_frames = ((active.sample_offset + active.position)
                    / active.channels.max(1) as usize) as u64;
                if let Some(until) = self
                    .scheduler
                    .frames_until_crossfade(position_frames, active.sample_rate)
                {
                    frames = frames.min(
                        active
                            .stretch
                            .until_source_frame(until, active.tempo(self.playback_rate)),
                    );
                }
            }
            if frames == 0 {
                break;
            }
            let end = offset + frames * out_ch;
            let (active, pending) = self.deck_mgr.both_decks_mut();
            mixer::mix_decks(
                active,
                pending,
                &mut data[offset..end],
                self.channels,
                self.is_crossfading,
                self.playback_rate,
            );
            self.report_track_started();
            self.check_crossfade_complete(frames);
            offset = end;
        }
        // A boundary reached on the last frame is handled now, not next block.
        self.tick_scheduler();
        offset / out_ch
    }

    fn drain_sample_batches(&mut self) {
        self.drain_deck_channel(DeckId::A);
        self.drain_deck_channel(DeckId::B);
    }

    fn drain_deck_channel(&mut self, deck_id: DeckId) {
        let deck = self.deck_mgr.deck_mut(deck_id);
        let Some(rx) = &deck.batches else { return };
        // Bound the copying per block, even after a stall filled the channels.
        for _ in 0..4 {
            let Ok(batch) = rx.try_recv() else { break };
            if deck.key() != batch.key || deck.generation != batch.generation {
                continue;
            }
            deck.samples.extend(batch.samples.iter().copied());
            if let Some(error) = batch.error {
                deck.decode_error = Some(error);
            }
            if batch.fully_decoded {
                deck.fully_decoded = true;
            }
        }
    }

    // -----------------------------------------------------------------------
    // Commands
    // -----------------------------------------------------------------------

    fn process_commands(&mut self) {
        while let Ok(cmd) = self.cmd_rx.try_recv() {
            self.handle_command(cmd);
        }
        self.discard_stale_preload();
    }

    fn emit(&self, event: EngineEvent) {
        let _ = self.event_tx.try_send(event);
    }

    fn stop_playback(&mut self) {
        self.dsp_chain.reset();
        self.report_track_ended(DeckId::A, TrackEndReason::Stopped);
        self.report_track_ended(DeckId::B, TrackEndReason::Stopped);
        self.scheduled_transition = None;
        self.scheduler.reset();
        self.deck_mgr.stop_all();
        self.is_crossfading = false;
        self.crossfade_remaining_frames = 0;
        self.paused = false;
        self.playback_envelope.silence();
        self.waiting_for_play = false;
        self.pending_seek_ms = None;
        self.seek_after_fade_ms = None;
        self.pending_play_paused = false;
        self.start_at = None;
        self.atomics.pending_key.store(0, Ordering::SeqCst);
        self.set_state(EngineState::Stopped);
    }

    pub fn handle_command(&mut self, cmd: AudioCommand) {
        match cmd {
            AudioCommand::Stop => self.stop_playback(),
            AudioCommand::FailPlay { message, epoch, id } => {
                if self.atomics.request_epoch.load(Ordering::SeqCst) != epoch {
                    return;
                }
                let key = self.deck_mgr.active_deck().key();
                self.report_track_ended(DeckId::A, TrackEndReason::Error);
                self.report_track_ended(DeckId::B, TrackEndReason::Error);
                self.scheduled_transition = None;
                self.scheduler.reset();
                self.deck_mgr.stop_all();
                self.atomics.deck_a_load_id.fetch_add(1, Ordering::SeqCst);
                self.atomics.deck_b_load_id.fetch_add(1, Ordering::SeqCst);
                self.atomics.pending_key.store(0, Ordering::SeqCst);
                self.is_crossfading = false;
                self.waiting_for_play = false;
                self.seek_after_fade_ms = None;
                self.playback_envelope.silence();
                self.set_state(EngineState::Stopped);
                self.emit(EngineEvent::Error { message, id, key });
            }
            AudioCommand::ClearPreload => {
                self.discard_stale_preload();
            }
            AudioCommand::BeginPlay => {
                self.start_at = None;
                self.scheduled_transition = None;
                self.scheduler.reset();
                // A new choice ends an overlap now; its outgoing deck is reused.
                if self.is_crossfading {
                    self.crossfade_out_reason = TrackEndReason::Skipped;
                    self.crossfade_remaining_frames = 0;
                    self.check_crossfade_complete(0);
                }
                self.deck_mgr.pending_deck_mut().reset();
                self.atomics.pending_key.store(0, Ordering::SeqCst);
                if self.seek_after_fade_ms.take().is_some() && !self.paused {
                    self.playback_envelope.fade_in(self.sample_rate);
                }
                self.waiting_for_play = true;
                self.pending_seek_ms = None;
                self.pending_play_paused = false;
                // Keep mixing the audible deck while the next one loads.
                if !self.deck_mgr.active_deck().loaded {
                    self.set_state(EngineState::Buffering);
                }
            }
            AudioCommand::LoadDeck {
                deck,
                meta,
                sample_rate,
                channels,
                norm_gain,
                load_id,
                generation,
                initial_samples,
                batches,
                fully_decoded,
                seek_tx,
                held,
                offset_frames,
            } => {
                let preload = meta.preload_revision.is_some();
                if load_id != self.atomics.load_id(deck).load(Ordering::SeqCst)
                    || deck == self.deck_mgr.active_id()
                    || self.is_crossfading
                    || (!preload && !self.waiting_for_play)
                    || meta.preload_revision.is_some_and(|revision| {
                        revision != self.atomics.preload_revision.load(Ordering::SeqCst)
                    })
                {
                    return;
                }
                let key = meta.key;
                let d = self.deck_mgr.deck_mut(deck);
                d.reset();
                d.playback_id = self.next_playback_id;
                self.next_playback_id += 1;
                d.sample_rate = sample_rate;
                d.channels = channels;
                d.meta = Some(meta);
                d.loaded = true;
                d.norm_gain =
                    if self.normalization_enabled && norm_gain.is_finite() && norm_gain >= 0.0 {
                        norm_gain.min(1000.0)
                    } else {
                        1.0
                    };
                d.generation = generation;
                d.samples = initial_samples.into();
                d.batches = Some(batches);
                d.sample_offset = offset_frames as usize * channels as usize;
                d.fully_decoded = fully_decoded;
                d.seek_tx = seek_tx;
                d.held = Some(held);
                self.atomics.pending_key.store(key, Ordering::SeqCst);
                self.update_position_atomics();
                if !self.waiting_for_play {
                    // A preload that arrives after the active track ended
                    // (stopped there) starts at once.
                    let active = self.deck_mgr.active_deck();
                    if preload
                        && !self.paused
                        && self.state() == EngineState::Stopped
                        && active.is_finished()
                        && active.decode_error.is_none()
                    {
                        self.handle_gapless_transition();
                        self.set_state(EngineState::Playing);
                    } else {
                        self.compute_and_set_schedule();
                    }
                }
            }
            AudioCommand::StartAt(at) => {
                if self.paused {
                    self.start_at = Some(at);
                }
            }
            AudioCommand::Pause => {
                self.start_at = None;
                if !self.paused {
                    if self.state() == EngineState::Playing
                        && self.deck_mgr.active_deck().played_frames > 0
                    {
                        self.playback_envelope.fade_out(self.sample_rate);
                    } else {
                        self.playback_envelope.silence();
                    }
                }
                self.paused = true;
                if self.waiting_for_play {
                    self.pending_play_paused = true;
                }
                if self.state() != EngineState::Stopped {
                    self.set_state(EngineState::Paused);
                }
            }
            AudioCommand::Resume => {
                self.start_at = None;
                self.paused = false;
                if self.seek_after_fade_ms.is_none() {
                    self.playback_envelope.fade_in(self.sample_rate);
                }
                if self.waiting_for_play {
                    self.pending_play_paused = false;
                } else if !self.deck_mgr.active_deck().loaded && self.deck_mgr.pending_deck().loaded
                {
                    // The playing track failed, and the queued one is ready.
                    self.handle_gapless_transition();
                }
                let active = self.deck_mgr.active_deck();
                if active.loaded && !active.is_finished() {
                    self.set_state(
                        if self.waiting_for_play || active.position >= active.samples.len() {
                            EngineState::Buffering
                        } else {
                            EngineState::Playing
                        },
                    );
                } else if self.waiting_for_play {
                    self.set_state(EngineState::Buffering);
                }
            }
            AudioCommand::TransitionToActive { user_skip } => {
                if !self.waiting_for_play || !self.deck_mgr.pending_deck().loaded {
                    return;
                }
                self.waiting_for_play = false;
                let allow_outgoing_fade =
                    !self.paused && self.deck_mgr.active_deck().played_frames > 0;
                self.paused = self.pending_play_paused;
                if self.paused || !allow_outgoing_fade {
                    self.playback_envelope.silence();
                    if !self.paused {
                        self.playback_envelope.fade_in(self.sample_rate);
                    }
                }
                self.handle_transition_to_active(user_skip, allow_outgoing_fade);
                if self.paused {
                    self.set_state(EngineState::Paused);
                }
                self.atomics
                    .crossfading
                    .store(self.is_crossfading, Ordering::SeqCst);
                if let Some(position_ms) = self.pending_seek_ms.take() {
                    self.handle_command(AudioCommand::Seek { position_ms });
                }
            }
            AudioCommand::Seek { position_ms } => {
                if self.waiting_for_play {
                    self.pending_seek_ms = Some(position_ms);
                    return;
                }
                let active = self.deck_mgr.active_deck();
                if !self.paused
                    && self.state() == EngineState::Playing
                    && !self.playback_envelope.is_silent()
                    && active.played_frames > 0
                    && active.position < active.samples.len()
                {
                    // Repeated scrubs replace the target without restarting the fade.
                    self.seek_after_fade_ms = Some(position_ms);
                    self.playback_envelope.fade_out(self.sample_rate);
                } else {
                    self.seek_after_fade_ms = None;
                    self.playback_envelope.silence();
                    self.apply_seek(position_ms);
                    if !self.paused {
                        self.playback_envelope.fade_in(self.sample_rate);
                    }
                }
            }
            AudioCommand::SetVolume(gain) => self.dsp_chain.set_volume(gain),
            AudioCommand::SetRate(rate) => {
                if self.is_crossfading && self.crossfade_out_reason == TrackEndReason::Natural {
                    let ratio = self.playback_rate / rate;
                    self.crossfade_remaining_frames =
                        (self.crossfade_remaining_frames as f64 * ratio).ceil() as u64;
                    let (active, outgoing) = self.deck_mgr.both_decks_mut();
                    for curve in [&mut active.fade_curve, &mut outgoing.fade_curve]
                        .into_iter()
                        .flatten()
                    {
                        curve.stretch_remaining(ratio as f32);
                    }
                }
                self.playback_rate = rate;
            }
            AudioCommand::SetNormalization(enabled) => {
                self.normalization_enabled = enabled;
                for id in [DeckId::A, DeckId::B] {
                    let deck = self.deck_mgr.deck_mut(id);
                    let target = if enabled {
                        loudness::replay_gain(deck.meta.as_ref().and_then(|m| m.gain_db))
                    } else {
                        1.0
                    };
                    deck.set_normalization_gain(target, FADE_MS);
                }
                if !self.is_crossfading {
                    self.compute_and_set_schedule();
                }
            }
            AudioCommand::SetCrossfeed(on) => self.dsp_chain.crossfeed.set(on),
            AudioCommand::SetTrackGain { key, gain_db } => {
                for id in [DeckId::A, DeckId::B] {
                    let enabled = self.normalization_enabled;
                    let deck = self.deck_mgr.deck_mut(id);
                    if deck.loaded && deck.key() == key {
                        if let Some(meta) = &mut deck.meta {
                            meta.gain_db = Some(gain_db);
                        }
                        if enabled {
                            let target = loudness::replay_gain(Some(gain_db));
                            deck.set_normalization_gain(target, LEVEL_FADE_MS);
                        }
                    }
                }
            }
            AudioCommand::SetTrackRamp { key, ramp } => {
                for id in [DeckId::A, DeckId::B] {
                    let deck = self.deck_mgr.deck_mut(id);
                    if deck.loaded
                        && deck.key() == key
                        && let Some(meta) = &mut deck.meta
                    {
                        meta.ramp = Some(ramp);
                        break;
                    }
                }
                if !self.is_crossfading {
                    self.compute_and_set_schedule();
                }
            }
            AudioCommand::SetTrackBeats { key, beats } => {
                for id in [DeckId::A, DeckId::B] {
                    let deck = self.deck_mgr.deck_mut(id);
                    if deck.loaded
                        && deck.key() == key
                        && let Some(meta) = &mut deck.meta
                    {
                        meta.beats = Some(beats);
                        break;
                    }
                }
                if !self.is_crossfading {
                    self.compute_and_set_schedule();
                }
            }
            AudioCommand::UpdateCrossfade(settings) => {
                self.crossfade_settings = settings;
                if !self.is_crossfading {
                    self.compute_and_set_schedule();
                }
            }
        }
    }

    // -----------------------------------------------------------------------
    // Transitions
    // -----------------------------------------------------------------------

    fn handle_transition_to_active(&mut self, user_skip: bool, allow_outgoing_fade: bool) {
        self.scheduled_transition = None;
        self.scheduler.reset();
        let has_active = allow_outgoing_fade
            && self.deck_mgr.active_deck().loaded
            && self.deck_mgr.active_deck().has_started_playing;
        let should_duck = has_active
            && user_skip
            && self.deck_mgr.pending_deck().loaded
            && !self
                .deck_mgr
                .pending_deck()
                .meta
                .as_ref()
                .is_none_or(|m| m.skip_crossfade)
            && (self.crossfade_settings.ramp || self.crossfade_settings.window_ms > 0);
        if should_duck {
            let plan = compute_skip_duck(SKIP_DUCK_MS);
            self.deck_mgr.pending_deck_mut().has_started_playing = true;
            self.crossfade_out_key = self.deck_mgr.active_deck().key();
            self.crossfade_out_reason = TrackEndReason::Skipped;
            self.swap_decks();
            self.is_crossfading = true;
            self.crossfade_remaining_frames =
                (plan.duration_sec * self.sample_rate as f32).ceil() as u64;
            let (active, old) = self.deck_mgr.both_decks_mut();
            apply_fade_start(active, old, &plan, self.crossfade_remaining_frames as usize);
        } else {
            self.report_track_ended(self.deck_mgr.active_id(), TrackEndReason::Skipped);
            self.deck_mgr.active_deck_mut().reset();
            self.swap_decks();
            let active = self.deck_mgr.active_deck_mut();
            active.has_started_playing = true;
            active.fade_gain = 1.0;
            self.is_crossfading = false;
        }
        self.atomics.pending_key.store(0, Ordering::SeqCst);
        self.set_state(if self.paused {
            EngineState::Paused
        } else {
            EngineState::Playing
        });
        self.compute_and_set_schedule();
    }

    /// The envelope advances with rendered PCM: a stalled decoder or a
    /// missing device must not leave a seek waiting for a fade.
    fn finish_seek_fade(&mut self, no_output: bool) {
        if self.seek_after_fade_ms.is_none() {
            return;
        }
        let active = self.deck_mgr.active_deck();
        if no_output
            || !self.playback_envelope.is_fading_out()
            || active.renderable(self.playback_rate) == 0
        {
            let position = self.seek_after_fade_ms.take().unwrap_or(0);
            self.playback_envelope.silence();
            self.apply_seek(position);
            if !self.paused {
                self.playback_envelope.fade_in(self.sample_rate);
            }
        }
    }

    /// Seeks at silence (or while paused) and resets the filters.
    fn apply_seek(&mut self, position_ms: u64) {
        if self.is_crossfading {
            self.crossfade_out_reason = TrackEndReason::Skipped;
            self.crossfade_remaining_frames = 0;
            self.check_crossfade_complete(0);
        }
        let duration = self
            .deck_mgr
            .active_deck()
            .meta
            .as_ref()
            .map_or(0, |m| m.duration_ms);
        let position_ms = if duration > 0 {
            position_ms.min(duration)
        } else {
            position_ms
        };
        let paused = self.paused;
        let buffering = self.seek_deck(self.deck_mgr.active_id(), position_ms);
        if buffering {
            self.set_state(if paused {
                EngineState::Paused
            } else {
                EngineState::Buffering
            });
        }
        self.dsp_chain.reset();
        self.scheduled_transition = None;
        self.scheduler.reset();
        self.compute_and_set_schedule();
    }

    /// Moves a deck to `position_ms`; true when its decoder has to seek there.
    fn seek_deck(&mut self, id: DeckId, position_ms: u64) -> bool {
        let rate = self.sample_rate;
        let active = self.deck_mgr.deck_mut(id);
        let duration = active.meta.as_ref().map_or(0, |m| m.duration_ms);
        let mut buffering = false;
        active.stretch = Default::default();
        active.blend = None;
        if active.loaded && active.channels > 0 && active.sample_rate > 0 {
            let target = ((position_ms as u128 * active.sample_rate as u128 / 1000)
                * active.channels as u128)
                .min(usize::MAX as u128) as usize;
            let buffer_end = active.sample_offset + active.samples.len();
            if target >= active.sample_offset && target <= buffer_end {
                active.position = target - active.sample_offset;
            } else if duration > 0 && position_ms >= duration {
                // At the end: the deck finishes without asking the decoder,
                // and the queued track (or the end) follows.
                let new_gen = active.generation + 1;
                active.samples.clear();
                active.sample_offset = target;
                active.position = 0;
                active.fully_decoded = true;
                active.generation = new_gen;
                self.atomics.generation(id).store(new_gen, Ordering::SeqCst);
            } else if let Some(seek_tx) = active.seek_tx.clone() {
                // Outside the decoded window: the decoder seeks.
                let frames = (position_ms as u128 * rate as u128 / 1000) as usize;
                let new_gen = active.generation + 1;
                active.samples.clear();
                active.sample_offset = frames * active.channels as usize;
                active.position = 0;
                active.fully_decoded = false;
                active.generation = new_gen;
                if seek_tx
                    .try_send(SeekRequest {
                        position_ms,
                        generation: new_gen,
                    })
                    .is_err()
                {
                    active.decode_error =
                        Some("The audio decoder is unavailable for seeking".into());
                }
                self.atomics.generation(id).store(new_gen, Ordering::SeqCst);
                buffering = true;
            } else {
                active.position = target
                    .saturating_sub(active.sample_offset)
                    .min(active.samples.len());
            }
        }
        buffering
    }

    /// Puts the queued track where its overlap starts it, before it sounds.
    fn cue_pending(&mut self, position_ms: u64) {
        let id = self.deck_mgr.active_id().other();
        let deck = self.deck_mgr.pending_deck();
        if !deck.loaded || deck.has_started_playing || deck.channels == 0 {
            return;
        }
        let frame = (deck.sample_offset + deck.position) / usize::from(deck.channels);
        if frame as u64 != position_ms * u64::from(deck.sample_rate) / 1000 {
            self.seek_deck(id, position_ms);
        }
    }

    fn tick_scheduler(&mut self) {
        self.discard_stale_preload();
        if self.waiting_for_play
            || self.seek_after_fade_ms.is_some()
            || self.paused
            || self.state() != EngineState::Playing
        {
            return;
        }
        if self.is_crossfading && self.deck_mgr.active_deck().is_finished() {
            self.crossfade_remaining_frames = 0;
            self.check_crossfade_complete(0);
        }
        let active = self.deck_mgr.active_deck();
        if !active.loaded {
            return;
        }
        let position_frames =
            ((active.sample_offset + active.position) / active.channels.max(1) as usize) as u64;
        let rate = active.sample_rate;
        let action = if active.is_finished()
            && !self.is_crossfading
            && self.deck_mgr.pending_deck().loaded
        {
            Some(SchedulerAction::GaplessPoint)
        } else {
            self.scheduler.check_crossfade_frame(position_frames, rate)
        };
        let active = self.deck_mgr.active_deck();
        match action {
            Some(SchedulerAction::TransitionPoint) => self.handle_crossfade_transition(),
            Some(SchedulerAction::GaplessPoint) => self.handle_gapless_transition(),
            None if active.is_finished() && !self.is_crossfading => {
                // The track ended and nothing follows it.
                let key = active.key();
                self.report_track_ended(self.deck_mgr.active_id(), TrackEndReason::Natural);
                self.set_state(EngineState::Stopped);
                self.emit(EngineEvent::Finished { key });
            }
            None if active.loaded
                && !active.fully_decoded
                && !active.samples.is_empty()
                && active.renderable(self.playback_rate) == 0 =>
            {
                // The decoder fell behind.
                if self.state() == EngineState::Playing {
                    self.atomics.dropouts.fetch_add(1, Ordering::Relaxed);
                }
                self.set_state(EngineState::Buffering);
            }
            None => {}
        }
    }

    fn handle_crossfade_transition(&mut self) {
        let pending = self.deck_mgr.pending_deck();
        if !pending.loaded {
            return;
        }
        if pending.position >= pending.samples.len() && !pending.fully_decoded {
            // Its decoder has not reached the cue yet: ask again shortly. The
            // beats would be off by then.
            if self.scheduled_mix.take().is_some() {
                if let Some(change) = &mut self.told {
                    (change.way, change.why, change.mix) = (Way::MixRamp, Some(Why::NoPlace), None);
                    let change = *change;
                    self.emit(EngineEvent::Change(change));
                }
                self.scheduled_transition = Some(ramp_transition(&ramp::Meeting::default()));
            }
            let now = self.deck_mgr.active_deck().position_ms() as f32 / 1000.0;
            self.scheduler.set_transition_point(now + 0.02);
            return;
        }
        if let Some(plan) = self.scheduled_transition.take() {
            self.deck_mgr.pending_deck_mut().has_started_playing = true;
            self.crossfade_out_key = self.deck_mgr.active_deck().key();
            self.crossfade_out_reason = TrackEndReason::Natural;
            self.swap_decks();
            self.atomics.pending_key.store(0, Ordering::SeqCst);
            self.is_crossfading = true;
            let remaining = (plan.duration_sec as f64 * f64::from(self.sample_rate)).ceil();
            self.crossfade_remaining_frames =
                (remaining / self.playback_rate).ceil().max(1.0) as u64;
            let (active, old) = self.deck_mgr.both_decks_mut();
            apply_fade_start(active, old, &plan, self.crossfade_remaining_frames as usize);
            old.blend = None;
            active.blend = None;
            if let Some(mix) = self.scheduled_mix.take() {
                old.blend = Some(Blend::new(mix, false, old.sample_rate));
                active.blend = Some(Blend::new(mix, true, active.sample_rate));
            }
            self.compute_and_set_schedule();
        }
    }

    fn handle_gapless_transition(&mut self) {
        if !self.deck_mgr.pending_deck().loaded {
            return;
        }
        self.report_track_ended(self.deck_mgr.active_id(), TrackEndReason::Natural);
        self.deck_mgr.pending_deck_mut().has_started_playing = true;
        self.swap_decks();
        self.deck_mgr.pending_deck_mut().reset();
        self.atomics.pending_key.store(0, Ordering::SeqCst);
        self.compute_and_set_schedule();
    }

    fn check_crossfade_complete(&mut self, frames: usize) {
        if !self.is_crossfading {
            return;
        }
        self.crossfade_remaining_frames = self
            .crossfade_remaining_frames
            .saturating_sub(frames as u64);
        if self.crossfade_remaining_frames == 0 {
            self.is_crossfading = false;
            let pending_key = self.deck_mgr.pending_deck().key();
            // Reset only the outgoing track, never a preload that replaced it.
            if pending_key == self.crossfade_out_key || pending_key == 0 {
                self.report_track_ended(
                    self.deck_mgr.active_id().other(),
                    self.crossfade_out_reason,
                );
                self.deck_mgr.pending_deck_mut().reset();
            }
            self.crossfade_out_key = 0;
            let active = self.deck_mgr.active_deck_mut();
            active.fade_gain = 1.0;
            active.fade_curve = None;
            // A mix that was cut short: the song that stays gets its bass at once.
            if active.blend.as_ref().is_some_and(Blend::cut_short) {
                active.blend = None;
            }
        }
    }

    fn check_decode_failure(&mut self) {
        let active = self.deck_mgr.active_deck();
        if !self.waiting_for_play
            && active.loaded
            && active.position >= active.samples.len()
            && let Some(message) = active.decode_error.clone()
        {
            self.fail_active(message);
            return;
        }
        if !self.is_crossfading && self.deck_mgr.pending_deck().decode_error.is_some() {
            self.emit(EngineEvent::PreloadDecodeFailed {
                key: self.deck_mgr.pending_deck().key(),
            });
            self.clear_pending();
        }
    }

    /// The playing track cannot go on. A queued track stays ready: Resume starts it.
    fn fail_active(&mut self, message: String) {
        if self.is_crossfading {
            self.crossfade_remaining_frames = 0;
            self.check_crossfade_complete(0);
        }
        let key = self.deck_mgr.active_deck().key();
        self.report_track_ended(self.deck_mgr.active_id(), TrackEndReason::Error);
        self.deck_mgr.active_deck_mut().reset();
        self.scheduled_transition = None;
        self.scheduler.reset();
        self.seek_after_fade_ms = None;
        self.playback_envelope.silence();
        self.set_state(EngineState::Stopped);
        self.emit(EngineEvent::Error {
            message,
            id: None,
            key,
        });
    }

    fn discard_stale_preload(&mut self) {
        let revision = self.atomics.preload_revision.load(Ordering::SeqCst);
        if !self.is_crossfading
            && self
                .deck_mgr
                .pending_deck()
                .meta
                .as_ref()
                .and_then(|meta| meta.preload_revision)
                .is_some_and(|loaded| loaded != revision)
        {
            self.clear_pending();
        }
    }

    fn clear_pending(&mut self) {
        self.deck_mgr.pending_deck_mut().reset();
        self.atomics.pending_key.store(0, Ordering::SeqCst);
        self.scheduled_transition = None;
        self.scheduler.reset();
    }

    fn check_buffering_resume(&mut self) {
        if self.paused || self.state() != EngineState::Buffering || self.waiting_for_play {
            return;
        }
        let active = self.deck_mgr.active_deck();
        if active.loaded && (active.renderable(self.playback_rate) > 0 || active.is_finished()) {
            self.set_state(EngineState::Playing);
        }
    }

    fn update_position_atomics(&self) {
        for id in [DeckId::A, DeckId::B] {
            let deck = self.deck_mgr.deck(id);
            self.atomics.playhead(id).store(
                ((deck.sample_offset + deck.position) / deck.channels.max(1) as usize) as u64,
                Ordering::Release,
            );
        }
        let active = self.deck_mgr.active_deck();
        let ready = active.samples.len().saturating_sub(active.position) as u64
            / u64::from(active.channels.max(1));
        self.atomics.ready_ms.store(
            ready * 1000 / u64::from(active.sample_rate.max(1)),
            Ordering::Relaxed,
        );
        let blend = active.blend.as_ref();
        let speed = blend.map_or(0.0, |b| b.speed() * 1e6);
        self.atomics
            .mix_speed
            .store(speed as u64, Ordering::Relaxed);
        let back = blend.map_or(0.0, |b| b.back() * 1000.0);
        self.atomics
            .mix_back_ms
            .store(back as u64, Ordering::Relaxed);
        self.atomics
            .mix_beat
            .store(blend.map_or(0, Blend::beat), Ordering::Relaxed);
        if active.loaded {
            self.atomics.set_clock(
                active.key(),
                active.position_ms(),
                active.meta.as_ref().map_or(0, |m| m.duration_ms),
                self.heard_at,
            );
        } else if self.atomics.active_key.load(Ordering::Relaxed) != 0 {
            self.atomics.set_clock(0, 0, 0, None);
        }
    }

    fn swap_decks(&mut self) {
        self.deck_mgr.swap_roles();
        let id = if self.deck_mgr.active_id() == DeckId::A {
            0
        } else {
            1
        };
        self.atomics.active_deck.store(id, Ordering::SeqCst);
        self.update_position_atomics();
    }

    fn compute_and_set_schedule(&mut self) {
        self.scheduled_transition = None;
        self.scheduled_mix = None;
        self.scheduler.reset();
        if self.waiting_for_play || self.is_crossfading {
            return;
        }
        let active = self.deck_mgr.active_deck();
        let pending = self.deck_mgr.pending_deck();
        if !active.loaded
            || !pending.loaded
            || active.duration_secs() <= 0.0
            || pending.duration_secs() <= 0.0
        {
            return;
        }
        let album_playback = active.meta.as_ref().is_some_and(|m| m.album_playback)
            && pending.meta.as_ref().is_some_and(|m| m.album_playback);
        let suppress = should_suppress_crossfade(
            active.album(),
            pending.album(),
            album_playback,
            self.crossfade_settings.same_album,
        );
        let duration = active.duration_secs();
        let skip = suppress || pending.meta.as_ref().is_some_and(|m| m.skip_crossfade);
        let ramps = active
            .meta
            .as_ref()
            .and_then(|m| m.ramp.as_ref())
            .zip(pending.meta.as_ref().and_then(|m| m.ramp.as_ref()))
            .filter(|_| self.crossfade_settings.ramp && !skip);
        let position = active.position_ms() as f64 / 1000.0;
        let beats = |deck: &DeckState| deck.meta.as_ref().and_then(|m| m.beats.clone());
        let mix = if suppress {
            Err(Why::SameAlbum)
        } else if skip || !self.crossfade_settings.ramp {
            Err(Why::Chosen)
        } else if !self.crossfade_settings.dj {
            Err(Why::DjOff)
        } else {
            match (beats(active), beats(pending)) {
                (None, _) => Err(Why::BeatsNotMeasured(Which::Song)),
                (_, None) => Err(Why::BeatsNotMeasured(Which::Next)),
                (Some(song), Some(next)) => beats::plan(&song, &next),
            }
        };
        // A bar that has passed is no place to begin.
        let mix = mix.and_then(|mix| {
            let ahead = mix.at > position + 0.1;
            ahead.then_some(mix).ok_or(Why::NoPlace)
        });
        let ends = |deck: &DeckState| deck.meta.as_ref().is_some_and(|m| m.ramp.is_some());
        let (way, why) = match mix {
            Ok(_) => (Way::Dj, None),
            Err(why) if ramps.is_some() => (Way::MixRamp, Some(why)),
            Err(why) if skip => (Way::Gapless, Some(why)),
            Err(why) => {
                let why = match (self.crossfade_settings.ramp, ends(active)) {
                    (true, false) => Why::EndsNotMeasured(Which::Song),
                    (true, true) => Why::EndsNotMeasured(Which::Next),
                    (false, _) if self.crossfade_settings.window_ms == 0 => Why::Off,
                    (false, _) => why,
                };
                (Way::Seconds, Some(why))
            }
        };
        let mix = mix.ok();
        let keys = (active.key(), pending.key());
        let (plan, start_ms) = if let Some(mix) = &mix {
            (Some(dj_transition(mix)), (mix.from * 1000.0).round() as u64)
        } else if let Some((song, next)) = ramps {
            let meeting = ramp::meet(song, next);
            (
                Some(ramp_transition(&meeting)),
                (meeting.from * 1000.0).round() as u64,
            )
        } else if skip {
            (None, 0)
        } else {
            // The overlap goes where the outgoing track stops being audible and
            // starts where the incoming one is first heard. A listener who sought
            // past that end hears the track out.
            let end = active
                .meta
                .as_ref()
                .and_then(|m| m.audible_end_ms)
                .map(|ms| (ms as f32 / 1000.0).clamp((duration - MAX_TRIM_SEC).max(0.0), duration))
                .filter(|end| (active.position_ms() as f32 / 1000.0) < *end)
                .unwrap_or(duration);
            let start_ms = pending
                .meta
                .as_ref()
                .and_then(|m| m.audible_start_ms)
                .map_or(0, u64::from)
                .min((MAX_TRIM_SEC * 1000.0) as u64);
            let plan = compute_transition(&CrossfadeParams {
                out_duration_sec: end,
                in_duration_sec: pending.duration_secs() - start_ms as f32 / 1000.0,
                out_album: active.album(),
                in_album: pending.album(),
                album_playback,
                settings: self.crossfade_settings,
            });
            (plan, start_ms)
        };
        self.scheduled_mix = mix;
        let change = Change {
            song: keys.0,
            next: keys.1,
            way: if plan.is_some() { way } else { Way::Gapless },
            why,
            at: plan.as_ref().map(|p| f64::from(p.start_time_sec)),
            overlap: plan.as_ref().map(|p| f64::from(p.duration_sec)),
            mix,
        };
        if self.told != Some(change) {
            self.told = Some(change);
            self.emit(EngineEvent::Change(change));
        }
        self.cue_pending(if plan.is_some() { start_ms } else { 0 });
        match plan {
            Some(plan) => {
                self.scheduler.set_mode(SchedulerMode::Crossfade);
                self.scheduler.set_transition_point(plan.start_time_sec);
                self.scheduled_transition = Some(plan);
            }
            None => {
                self.scheduler.set_mode(SchedulerMode::Gapless);
                self.scheduler.set_transition_point(duration);
            }
        }
    }

    fn report_track_started(&mut self) {
        let active = self.deck_mgr.active_deck_mut();
        if active.played_frames == 0 || active.start_reported {
            return;
        }
        let event = EngineEvent::TrackStarted {
            key: active.key(),
            duration_ms: (active.duration_secs() as f64 * 1000.0).round() as u64,
        };
        if self.event_tx.try_send(event).is_ok() {
            active.start_reported = true;
        }
    }

    fn report_track_ended(&mut self, deck_id: DeckId, reason: TrackEndReason) {
        let deck = self.deck_mgr.deck_mut(deck_id);
        if deck.played_frames == 0 || deck.end_reported {
            return;
        }
        let event = EngineEvent::TrackEnded {
            key: deck.key(),
            position_ms: deck.position_ms(),
            reason,
        };
        if self.event_tx.try_send(event).is_ok() {
            deck.end_reported = true;
        }
    }

    pub fn state(&self) -> EngineState {
        self.atomics.state()
    }

    fn set_state(&self, state: EngineState) {
        let previous = self.atomics.state.swap(state.to_u8(), Ordering::Relaxed);
        if previous != state.to_u8() {
            self.emit(EngineEvent::State(state));
        }
    }
}

/// Installs the fade curves of a transition on both decks.
fn apply_fade_start(
    new_active: &mut DeckState,
    old_active: &mut DeckState,
    plan: &TransitionPlan,
    total_frames: usize,
) {
    new_active.fade_gain = 0.0;
    new_active.fade_curve = Some(FadeCurve::new(plan.fade_in_curve, total_frames));
    old_active.fade_gain = 1.0;
    old_active.fade_curve = Some(FadeCurve::new(plan.fade_out_curve, total_frames));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_resumes_the_same_deck_without_consuming_missing_output() {
        let (_, commands) = crossbeam_channel::bounded(4);
        let (events, _) = crossbeam_channel::bounded(16);
        let (spectrum, _) = super::super::spectrum::channel();
        let atomics = Arc::new(SharedAtomics::new());
        let mut state = AudioCallbackState::new(commands, events, spectrum, atomics, 48000);
        let deck = state.deck_mgr.active_deck_mut();
        deck.loaded = true;
        deck.samples = vec![0.25; 4096].into();
        state.set_state(EngineState::Playing);
        let mut block = [0.0; 512];
        state.process_callback(&mut block);
        let before = state.deck_mgr.active_deck().position;
        state.output_disconnected();
        state.poll_without_output();
        assert_eq!(state.state(), EngineState::Buffering);
        assert_eq!(state.deck_mgr.active_deck().position, before);
        state.process_callback(&mut block);
        assert_eq!(state.state(), EngineState::Playing);
        assert_eq!(state.deck_mgr.active_deck().position, before + 512);
    }
}
