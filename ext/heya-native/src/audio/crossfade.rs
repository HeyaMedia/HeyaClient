//! Transitions between tracks: equal-power fade curves, the scheduler that
//! finds the transition point, the timed crossfade, and album-aware gaps.
//! Ported from Hibiki's `audio_engine/crossfade/`.

use std::f32::consts::PI;

/// Equal-power control points, by their parameters rather than a buffer.
/// The deck evaluates a point only when its 100 Hz step advances.
#[derive(Debug, Clone, Copy)]
pub struct GainCurve {
    steps: usize,
    gain: f32,
    incoming: bool,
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
        Some(if self.incoming {
            phase.sin() * self.gain
        } else {
            phase.cos() * self.gain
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
        incoming: false,
    }
}

/// An equal-power fade-in (sine), from 0 to `end_gain`.
pub fn fade_in(steps: usize, end_gain: f32) -> GainCurve {
    GainCurve {
        steps: steps.max(2),
        gain: end_gain,
        incoming: true,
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
    /// Crossfade between tracks of the same album during album playback too.
    pub same_album: bool,
}

impl Default for CrossfadeSettings {
    fn default() -> Self {
        Self {
            window_ms: 0,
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
    pub mixramp_overlap_sec: Option<f32>,
}

/// Time at which an edge reaches the MixRamp threshold, in seconds from
/// the start or end. Tags contain ascending dB values paired with times.
pub fn ramp_time(tag: &str) -> Option<f32> {
    let threshold = -17.0;
    let mut previous: Option<(f32, f32)> = None;
    for pair in tag.trim().trim_end_matches(';').split(';') {
        let mut fields = pair.split_ascii_whitespace();
        let db = fields.next()?.parse::<f32>().ok()?;
        let seconds = fields.next()?.parse::<f32>().ok()?;
        if !db.is_finite() || !seconds.is_finite() || seconds < 0.0 || fields.next().is_some() {
            return None;
        }
        if db >= threshold {
            return Some(match previous {
                Some((lower, time)) => {
                    time + (seconds - time) * ((threshold - lower) / (db - lower))
                }
                None => seconds,
            });
        }
        previous = Some((db, seconds));
    }
    None
}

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
    let limit = (params.settings.window_ms as f32 / 1000.0)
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
    let maximum = overlap_limit(params)?;
    let duration_sec = params
        .mixramp_overlap_sec
        .unwrap_or(maximum)
        .clamp(0.0, maximum);
    if duration_sec == 0.0 {
        return None;
    }
    let steps = steps_for_duration(duration_sec);
    Some(TransitionPlan {
        start_time_sec: (params.out_duration_sec - duration_sec).max(0.0),
        duration_sec,
        fade_out_curve: fade_out(steps, 1.0),
        fade_in_curve: fade_in(steps, 1.0),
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
                same_album: false,
            },
            mixramp_overlap_sec: None,
        }
    }

    #[test]
    fn mixramp_selects_overlap_within_the_window_and_preserves_album_gaps() {
        assert_eq!(ramp_time("-30 0; -20 1; -14 3;"), Some(2.0));
        assert_eq!(ramp_time("-17 NaN"), None);
        assert_eq!(ramp_time("invalid"), None);
        let mut p = params(4000);
        p.mixramp_overlap_sec = Some(2.5);
        let plan = compute_transition(&p).unwrap();
        assert_eq!(plan.duration_sec, 2.5);
        assert_eq!(plan.start_time_sec, 297.5);
        p.mixramp_overlap_sec = Some(9.0);
        assert_eq!(compute_transition(&p).unwrap().duration_sec, 4.0);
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
