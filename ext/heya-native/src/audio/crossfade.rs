//! Transitions between tracks: equal-power fade curves, the scheduler that
//! finds the transition point, the timed crossfade, and album-aware gaps.
//! Ported from Hibiki's `audio_engine/crossfade/`.

use std::f32::consts::PI;

use super::ramp::Meeting;

/// Equal-power control points, by their parameters rather than a buffer.
/// The deck evaluates a point only when its 100 Hz step advances.
#[derive(Debug, Clone, Copy)]
pub struct GainCurve {
    steps: usize,
    gain: f32,
    shape: Shape,
}

#[derive(Debug, Clone, Copy)]
enum Shape {
    Out,
    In,
    /// The song keeps its own volume.
    Flat,
}

impl GainCurve {
    pub fn len(&self) -> usize {
        self.steps
    }

    pub fn value(&self, index: usize) -> Option<f32> {
        if index >= self.steps {
            return None;
        }
        let phase = index as f32 / (self.steps - 1) as f32 * PI / 2.0;
        Some(match self.shape {
            Shape::In => phase.sin() * self.gain,
            Shape::Out => phase.cos() * self.gain,
            Shape::Flat => self.gain,
        })
    }

    pub fn last(&self) -> f32 {
        self.value(self.steps - 1).unwrap_or(0.0)
    }
}

/// An equal-power fade-out (cosine), from `start_gain` to 0.
pub fn fade_out(steps: usize, start_gain: f32) -> GainCurve {
    GainCurve {
        steps: steps.max(2),
        gain: start_gain,
        shape: Shape::Out,
    }
}

/// An equal-power fade-in (sine), from 0 to `end_gain`.
pub fn fade_in(steps: usize, end_gain: f32) -> GainCurve {
    GainCurve {
        steps: steps.max(2),
        gain: end_gain,
        shape: Shape::In,
    }
}

/// 100 control points per second.
pub fn steps_for_duration(duration_sec: f32) -> usize {
    (duration_sec * 100.0).ceil().max(2.0) as usize
}

/// The listener's crossfade settings.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CrossfadeSettings {
    /// The overlap in milliseconds; 0 plays tracks gaplessly.
    pub window_ms: u32,
    /// MixRamp instead of a fixed overlap.
    pub ramp: bool,
    /// Lay beats on beats where they fit, and MixRamp elsewhere.
    pub dj: bool,
    /// Crossfade between tracks of the same album during album playback too.
    pub same_album: bool,
}

impl Default for CrossfadeSettings {
    fn default() -> Self {
        Self {
            window_ms: 0,
            ramp: false,
            dj: false,
            same_album: false,
        }
    }
}

/// A computed transition between two tracks.
#[derive(Debug, Clone, Copy)]
pub struct TransitionPlan {
    /// Seconds into the outgoing track where the overlap starts.
    pub start_time_sec: f32,
    pub duration_sec: f32,
    pub fade_out_curve: GainCurve,
    pub fade_in_curve: GainCurve,
}

/// What a transition depends on.
#[derive(Debug, Clone)]
pub struct CrossfadeParams<'a> {
    pub out_duration_sec: f32,
    pub in_duration_sec: f32,
    pub out_album: &'a str,
    pub in_album: &'a str,
    pub album_playback: bool,
    pub settings: CrossfadeSettings,
}

/// The overlap of two songs whose loudness nobody knows yet.
const UNKNOWN_MS: u32 = 2000;
/// Even songs that only follow each other need a moment for the change.
const SHORTEST: f32 = 0.02;

/// Album playback keeps the gaps between tracks of the album the listener
/// started; a playlist with adjacent tracks of one album is not album playback.
pub fn should_suppress_crossfade(
    out_album: &str,
    in_album: &str,
    album_playback: bool,
    same_album: bool,
) -> bool {
    if !album_playback || same_album {
        return false;
    }
    !out_album.is_empty() && !in_album.is_empty() && out_album == in_album
}

/// Overlaps fit both tracks: at most half of either, and at most a minute.
pub fn overlap_limit(params: &CrossfadeParams) -> Option<f32> {
    if !params.out_duration_sec.is_finite()
        || params.out_duration_sec <= 0.0
        || !params.in_duration_sec.is_finite()
        || params.in_duration_sec <= 0.0
    {
        return None;
    }
    let window_ms = if params.settings.ramp {
        UNKNOWN_MS
    } else {
        params.settings.window_ms
    };
    let limit = (window_ms as f32 / 1000.0)
        .min(60.0)
        .min(params.out_duration_sec * 0.5)
        .min(params.in_duration_sec * 0.5);
    (limit > 0.0).then_some(limit)
}

/// The timed equal-power crossfade, or none (play gaplessly).
pub fn compute_transition(params: &CrossfadeParams) -> Option<TransitionPlan> {
    if should_suppress_crossfade(
        params.out_album,
        params.in_album,
        params.album_playback,
        params.settings.same_album,
    ) {
        return None;
    }
    let duration_sec = overlap_limit(params)?;
    let steps = steps_for_duration(duration_sec);
    Some(TransitionPlan {
        start_time_sec: (params.out_duration_sec - duration_sec).max(0.0),
        duration_sec,
        fade_out_curve: fade_out(steps, 1.0),
        fade_in_curve: fade_in(steps, 1.0),
    })
}

/// MixRamp: both songs keep their own volume from where they meet.
pub fn ramp_transition(meeting: &Meeting) -> TransitionPlan {
    let duration_sec = meeting.overlap.max(SHORTEST);
    let flat = GainCurve {
        steps: steps_for_duration(duration_sec),
        gain: 1.0,
        shape: Shape::Flat,
    };
    TransitionPlan {
        start_time_sec: (meeting.at + meeting.overlap - duration_sec).max(0.0),
        duration_sec,
        fade_out_curve: flat,
        fade_in_curve: flat,
    }
}

/// Both songs sound for the whole mix; [`super::blend`] shapes them.
pub fn dj_transition(plan: &super::beats::Plan) -> TransitionPlan {
    ramp_transition(&Meeting {
        at: plan.at as f32,
        from: plan.from as f32,
        overlap: (plan.beats as f64 * plan.beat) as f32,
    })
}

/// A short equal-power duck for a track the listener chose (next, previous, a row).
pub fn compute_skip_duck(duck_ms: u32) -> TransitionPlan {
    let duration_sec = duck_ms as f32 / 1000.0;
    let steps = steps_for_duration(duration_sec);
    TransitionPlan {
        start_time_sec: 0.0,
        duration_sec,
        fade_out_curve: fade_out(steps, 1.0),
        fade_in_curve: fade_in(steps, 1.0),
    }
}

/// How the scheduled transition happens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SchedulerMode {
    Gapless,
    Crossfade,
}

/// What the scheduler asks the callback to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SchedulerAction {
    TransitionPoint,
    GaplessPoint,
}

/// Fires once when the active deck reaches the crossfade point. Gapless
/// advancement belongs to the decoder's actual end in the callback.
pub struct Scheduler {
    mode: SchedulerMode,
    transition_time_sec: f32,
    fired: bool,
}

impl Default for Scheduler {
    fn default() -> Self {
        Self::new()
    }
}

impl Scheduler {
    pub fn new() -> Self {
        Self {
            mode: SchedulerMode::Gapless,
            transition_time_sec: -1.0,
            fired: false,
        }
    }

    pub fn set_mode(&mut self, mode: SchedulerMode) {
        self.mode = mode;
    }

    pub fn set_transition_point(&mut self, time_sec: f32) {
        self.transition_time_sec = time_sec;
        self.fired = false;
    }

    pub fn reset(&mut self) {
        self.transition_time_sec = -1.0;
        self.fired = false;
    }

    /// Frames to the crossfade point: the mixer splits its buffer there.
    pub fn frames_until_crossfade(&self, position_frames: u64, sample_rate: u32) -> Option<usize> {
        if self.mode != SchedulerMode::Crossfade || self.fired || self.transition_time_sec < 0.0 {
            return None;
        }
        let target = (self.transition_time_sec as f64 * sample_rate as f64).round() as u64;
        Some(
            target
                .saturating_sub(position_frames)
                .min(usize::MAX as u64) as usize,
        )
    }

    pub fn check_crossfade_frame(
        &mut self,
        position_frames: u64,
        sample_rate: u32,
    ) -> Option<SchedulerAction> {
        if self.frames_until_crossfade(position_frames, sample_rate) == Some(0) {
            self.fired = true;
            Some(SchedulerAction::TransitionPoint)
        } else {
            None
        }
    }

    #[cfg(test)]
    pub fn has_fired(&self) -> bool {
        self.fired
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(window_ms: u32) -> CrossfadeParams<'static> {
        CrossfadeParams {
            out_duration_sec: 300.0,
            in_duration_sec: 300.0,
            out_album: "a",
            in_album: "b",
            album_playback: false,
            settings: CrossfadeSettings {
                window_ms,
                ramp: false,
                dj: false,
                same_album: false,
            },
        }
    }

    #[test]
    fn mixramp_keeps_the_volume_and_unknown_songs_fade_shortly() {
        let plan = ramp_transition(&Meeting {
            at: 230.0,
            from: 0.5,
            overlap: 7.0,
        });
        assert_eq!((plan.start_time_sec, plan.duration_sec), (230.0, 7.0));
        assert_eq!(plan.fade_out_curve.value(400), Some(1.0));
        assert_eq!(plan.fade_in_curve.last(), 1.0);
        let mut p = params(0);
        p.settings.ramp = true;
        assert_eq!(compute_transition(&p).unwrap().duration_sec, 2.0);
        p.in_album = p.out_album;
        p.album_playback = true;
        assert!(compute_transition(&p).is_none());
    }

    #[test]
    fn equal_power_curves_keep_constant_power() {
        let (out, inc) = (fade_out(100, 1.0), fade_in(100, 1.0));
        assert!((out.value(0).unwrap() - 1.0).abs() < 1e-5);
        assert!(inc.value(0).unwrap().abs() < 1e-5);
        for i in 0..100 {
            let sum = out.value(i).unwrap().powi(2) + inc.value(i).unwrap().powi(2);
            assert!((sum - 1.0).abs() < 0.01);
        }
        assert_eq!(fade_out(0, 1.0).len(), 2);
        assert_eq!(steps_for_duration(4.0), 400);
    }

    #[test]
    fn timed_crossfade_ends_with_the_outgoing_track() {
        let plan = compute_transition(&params(4000)).unwrap();
        assert!((plan.duration_sec - 4.0).abs() < 0.01);
        assert!((plan.start_time_sec - 296.0).abs() < 0.01);
        assert_eq!(plan.fade_out_curve.len(), 400);
        assert!(compute_transition(&params(0)).is_none());
    }

    #[test]
    fn short_tracks_are_not_consumed_by_the_overlap() {
        let mut p = params(4000);
        p.in_duration_sec = 2.0;
        let plan = compute_transition(&p).unwrap();
        assert_eq!(plan.duration_sec, 1.0);
        assert_eq!(plan.start_time_sec, 299.0);
    }

    #[test]
    fn album_playback_keeps_gaps_within_the_album() {
        assert!(should_suppress_crossfade("x", "x", true, false));
        assert!(!should_suppress_crossfade("x", "x", true, true));
        assert!(!should_suppress_crossfade("x", "x", false, false));
        assert!(!should_suppress_crossfade("x", "y", true, false));
        assert!(!should_suppress_crossfade("", "", true, false));
    }

    #[test]
    fn the_scheduler_fires_once_at_the_crossfade_point() {
        let mut s = Scheduler::new();
        s.set_mode(SchedulerMode::Crossfade);
        s.set_transition_point(290.0);
        assert!(s.check_crossfade_frame(100 * 48000, 48000).is_none());
        assert_eq!(
            s.check_crossfade_frame(290 * 48000, 48000),
            Some(SchedulerAction::TransitionPoint)
        );
        assert!(s.check_crossfade_frame(295 * 48000, 48000).is_none());
        assert!(s.has_fired());
        s.set_mode(SchedulerMode::Gapless);
        s.set_transition_point(300.0);
        assert!(s.check_crossfade_frame(300 * 48000, 48000).is_none());
    }
}
