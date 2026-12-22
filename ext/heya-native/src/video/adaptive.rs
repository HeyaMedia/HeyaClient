use std::time::{Duration, Instant};

use super::VideoRendition;

/// Measure bytes delivered to the demuxer per wall second. Some playlist
/// demuxers expose only their own timed input rate, without a byte cursor.
#[derive(Default)]
pub(super) struct Transfer {
    previous: Option<(Instant, f64)>,
    smoothed: Option<f64>,
    measured: Option<Instant>,
}

impl Transfer {
    pub fn rate(&self) -> Option<f64> {
        self.measured
            .filter(|at| at.elapsed() < Duration::from_secs(4))
            .and(self.smoothed)
    }

    pub fn sample(
        &mut self,
        now: Instant,
        position: Option<f64>,
        input: Option<f64>,
        idle: bool,
    ) -> f64 {
        if idle {
            self.previous = None;
            return 0.0;
        }
        let last = self.previous.take();
        self.previous = position
            .filter(|p| p.is_finite() && *p >= 0.0)
            .map(|p| (now, p));
        let timed = last
            .zip(self.previous)
            .and_then(|((at, before), (_, after))| {
                let seconds = now.duration_since(at).as_secs_f64();
                ((0.4..=3.0).contains(&seconds) && after > before)
                    .then_some((after - before) / seconds)
            });
        let Some(rate) = timed.or(input).filter(|v| v.is_finite() && *v > 0.0) else {
            return 0.0;
        };
        let previous = self.rate().unwrap_or(rate);
        let weight = if rate < previous { 0.65 } else { 0.25 };
        let measured = previous + weight * (rate - previous);
        self.smoothed = Some(measured);
        self.measured = Some(now);
        measured
    }
}

/// HLS child playlists share a timeline. libmpv can load any one of them
/// directly, so switching never mixes the audio and video of two variants.
pub(super) struct Adaptive {
    pub index: usize,
    fixed: bool,
    switched: Instant,
    sample_at: Instant,
    stalled: Option<Instant>,
    fast_samples: u8,
    slow_samples: u8,
    previous_buffer: Option<f64>,
    pub reason: &'static str,
}

impl Adaptive {
    pub fn new(fixed: Option<usize>, now: Instant) -> Self {
        Self {
            index: fixed.unwrap_or(0),
            fixed: fixed.is_some(),
            switched: now,
            sample_at: now,
            stalled: None,
            fast_samples: 0,
            slow_samples: 0,
            previous_buffer: None,
            reason: if fixed.is_some() {
                "Manual"
            } else {
                "Automatic"
            },
        }
    }

    pub fn select(&mut self, fixed: Option<usize>, now: Instant) -> Option<usize> {
        self.fixed = fixed.is_some();
        self.reason = if self.fixed { "Manual" } else { "Automatic" };
        self.reset(now);
        fixed.filter(|&index| index != self.index)
    }

    pub fn switched(&mut self, index: usize, now: Instant) {
        self.index = index;
        self.reset(now);
    }

    pub fn reset(&mut self, now: Instant) {
        self.switched = now;
        self.sample_at = now;
        self.stalled = None;
        self.fast_samples = 0;
        self.slow_samples = 0;
        self.previous_buffer = None;
    }

    pub fn lower(&self, renditions: &[VideoRendition]) -> Option<usize> {
        (!self.fixed && self.index + 1 < renditions.len()).then_some(self.index + 1)
    }

    pub fn ready(&self, now: Instant) -> bool {
        !self.fixed && now.duration_since(self.sample_at) >= Duration::from_secs(1)
    }

    pub fn sample(
        &mut self,
        now: Instant,
        renditions: &[VideoRendition],
        loading: bool,
        stalled: bool,
        buffered: f64,
        bytes_per_second: f64,
    ) -> Option<usize> {
        if !self.ready(now) {
            return None;
        }
        self.sample_at = now;
        let age = now.duration_since(self.switched);
        if loading {
            if age >= Duration::from_secs(8) {
                self.reason = "Slow startup";
            }
            return (age >= Duration::from_secs(8))
                .then(|| self.lower(renditions))
                .flatten();
        }
        if stalled {
            self.fast_samples = 0;
            self.slow_samples = 0;
            let since = *self.stalled.get_or_insert(now);
            if age >= Duration::from_secs(5) && now.duration_since(since) >= Duration::from_secs(2)
            {
                self.reason = "Buffer stalled";
                return self.lower(renditions);
            }
            return None;
        }
        self.stalled = None;
        let draining = self
            .previous_buffer
            .replace(buffered)
            .is_some_and(|last| buffered < last);
        let target = renditions.get(self.index)?.kbps * 125.0;
        if draining && buffered < 5.0 && bytes_per_second > 0.0 && bytes_per_second < target * 1.1 {
            self.slow_samples = self.slow_samples.saturating_add(1);
        } else {
            self.slow_samples = 0;
        }
        if age >= Duration::from_secs(8) && self.slow_samples >= 2 {
            self.reason = "Buffer draining";
            return self.lower(renditions);
        }
        let higher = self.index.checked_sub(1)?;
        // kbps to bytes/sec, with margin for transport overhead and fluctuations.
        if buffered >= 8.0 && bytes_per_second > renditions[higher].kbps * 200.0 {
            self.fast_samples = self.fast_samples.saturating_add(1);
        } else {
            self.fast_samples = 0;
        }
        if age >= Duration::from_secs(20) && self.fast_samples >= 3 {
            self.reason = "Sustained headroom";
            Some(higher)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stalls_lower_quality_and_recovery_requires_headroom() {
        let variants = [
            VideoRendition {
                url: String::new(),
                kbps: 4000.0,
            },
            VideoRendition {
                url: String::new(),
                kbps: 1800.0,
            },
        ];
        let now = Instant::now();
        let at = |s| now + Duration::from_secs(s);
        let mut abr = Adaptive::new(None, now);
        assert_eq!(abr.sample(at(5), &variants, false, true, 0.0, 0.0), None);
        assert_eq!(abr.sample(at(7), &variants, false, true, 0.0, 0.0), Some(1));
        abr.switched(1, at(7));
        assert_eq!(
            abr.sample(at(20), &variants, false, false, 10.0, 950_000.0),
            None
        );
        assert_eq!(
            abr.sample(at(26), &variants, false, false, 10.0, 950_000.0),
            None
        );
        assert_eq!(
            abr.sample(at(27), &variants, false, false, 10.0, 950_000.0),
            Some(0)
        );
        assert_eq!(abr.select(Some(1), at(27)), None);
        assert_eq!(abr.lower(&variants), None);
        assert_eq!(
            abr.sample(at(60), &variants, false, false, 20.0, 2_000_000.0),
            None
        );
    }
}
