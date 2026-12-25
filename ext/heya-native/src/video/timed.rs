//! Starting a film so that it is heard from a clock time on.
//!
//! After an unpause, sound takes a while to reach the ears: about 0.2 s, and more the
//! first time after a file opened, when the audio device starts too. The player
//! unpauses that much early, measures how late the film really is, and makes up the rest
//! with a slight change of speed.

use std::time::{Duration, Instant};

/// How long after the unpause the film's lag is steady enough to measure.
const SETTLES: Duration = Duration::from_millis(700);
/// Smaller differences cannot be noticed between two rooms.
const CLOSE_ENOUGH: f64 = 0.015;
/// A larger one is for a jump, not for a change of speed.
const MOST: f64 = 0.6;
/// A change of speed that music and voices hide.
const NUDGE: f64 = 0.05;

struct Check {
    /// When the film was to be heard at `from`.
    target: Instant,
    unpaused: Instant,
    from: f64,
    cold: bool,
}

/// A speed for a while: the factor on the chosen speed, and when it ends.
#[derive(Debug, PartialEq)]
pub struct Nudge {
    pub factor: f64,
    pub lasts: Duration,
}

pub struct Timed {
    waits: Option<Instant>,
    check: Option<Check>,
    nudged_until: Option<Instant>,
    /// Whether nothing was heard since the file opened.
    cold: bool,
    /// How long sound takes after an unpause: on a running device, and on a cold one.
    lead: [f64; 2],
}

impl Default for Timed {
    fn default() -> Self {
        Timed {
            waits: None,
            check: None,
            nudged_until: None,
            cold: true,
            lead: [0.2, 0.48],
        }
    }
}

impl Timed {
    pub fn wait_for(&mut self, target: Instant) {
        self.waits = Some(target);
    }

    /// A file opened: the next start is a cold one.
    pub fn opened(&mut self) {
        self.cold = true;
    }

    /// The film plays without a time to keep.
    pub fn played(&mut self) {
        self.cold = false;
    }

    /// Forgets the start and its check. True when a changed speed must go back.
    pub fn cancel(&mut self) -> bool {
        self.waits = None;
        self.keep()
    }

    /// Drops the check and the change of speed, and keeps a start that waits.
    /// True when a changed speed must go back.
    pub fn keep(&mut self) -> bool {
        self.check = None;
        self.nudged_until.take().is_some()
    }

    fn lead(&self) -> Duration {
        Duration::from_secs_f64(self.lead[usize::from(self.cold)])
    }

    /// How long until something is due, if anything is.
    pub fn next(&self, now: Instant) -> Option<Duration> {
        [
            self.waits
                .map(|at| at.checked_sub(self.lead()).unwrap_or(now)),
            self.check.as_ref().map(|c| c.unpaused + SETTLES),
            self.nudged_until,
        ]
        .into_iter()
        .flatten()
        .min()
        .map(|at| at.saturating_duration_since(now))
    }

    /// Whether to unpause now, at `from` seconds in the film.
    pub fn starts(&mut self, now: Instant, from: f64) -> bool {
        let Some(target) = self.waits else {
            return false;
        };
        if now + self.lead() < target {
            return false;
        }
        self.waits = None;
        self.check = Some(Check {
            target,
            unpaused: now,
            from,
            cold: std::mem::take(&mut self.cold),
        });
        true
    }

    /// Whether the check of the last start is due.
    pub fn checks(&self, now: Instant) -> bool {
        self.check
            .as_ref()
            .is_some_and(|c| now >= c.unpaused + SETTLES)
    }

    /// Learns from where the film is now, and says how to make up what is left.
    pub fn measured(&mut self, now: Instant, time: f64, speed: f64) -> Option<Nudge> {
        let check = self.check.take()?;
        let moved = (time - check.from) / speed;
        let lag = (now - check.unpaused).as_secs_f64() - moved;
        if (0.0..1.0).contains(&lag) {
            self.lead[usize::from(check.cold)] = lag;
        }
        // The target can lie ahead of a start that came too early.
        let since = match now.checked_duration_since(check.target) {
            Some(past) => past.as_secs_f64(),
            None => -(check.target - now).as_secs_f64(),
        };
        let late = since - moved;
        if late.abs() < CLOSE_ENOUGH || late.abs() > MOST {
            return None;
        }
        let nudge = Nudge {
            factor: 1.0 + NUDGE.copysign(late),
            lasts: Duration::from_secs_f64(late.abs() / NUDGE),
        };
        self.nudged_until = Some(now + nudge.lasts);
        Some(nudge)
    }

    /// Whether the changed speed goes back now.
    pub fn settled(&mut self, now: Instant) -> bool {
        let over = self.nudged_until.is_some_and(|until| now >= until);
        if over {
            self.nudged_until = None;
        }
        over
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    #[test]
    fn a_film_starts_early_by_what_its_sound_takes() {
        let now = Instant::now();
        let mut timed = Timed::default();
        timed.wait_for(now + ms(1000));
        assert_eq!(timed.next(now), Some(ms(520)));
        assert!(!timed.starts(now + ms(519), 60.0));
        assert!(timed.starts(now + ms(520), 60.0));
        // The device took 0.6 s: 0.12 s late, made up at 5% in 2.4 s.
        assert!(!timed.checks(now + ms(1219)));
        assert!(timed.checks(now + ms(1220)));
        let nudge = timed.measured(now + ms(1220), 60.1, 1.0).unwrap();
        assert_eq!(nudge.factor, 1.05);
        assert!((nudge.lasts.as_secs_f64() - 2.4).abs() < 0.001);
        assert!(!timed.settled(now + ms(3600)));
        assert!(timed.settled(now + ms(3621)));
        assert_eq!(timed.next(now + ms(3621)), None);
        // The device runs now, and the next cold start knows better.
        timed.wait_for(now + ms(9000));
        assert_eq!(timed.next(now + ms(8000)), Some(ms(800)));
        timed.opened();
        let cold = timed.next(now + ms(8000)).unwrap().as_secs_f64();
        assert!((cold - 0.4).abs() < 0.001);
    }

    #[test]
    fn a_film_that_is_far_off_keeps_its_speed() {
        let now = Instant::now();
        let mut timed = Timed::default();
        timed.wait_for(now);
        assert!(timed.starts(now, 0.0));
        // The stream was not there for a while. That is no lag to learn either.
        assert_eq!(timed.measured(now + ms(2700), 0.1, 1.0), None);
        timed.opened();
        timed.wait_for(now + ms(5000));
        assert_eq!(timed.next(now + ms(4000)), Some(ms(520)));
    }

    #[test]
    fn a_canceled_start_puts_the_speed_back_once() {
        let now = Instant::now();
        let mut timed = Timed::default();
        timed.wait_for(now);
        assert!(!timed.cancel());
        assert!(!timed.starts(now + ms(10), 0.0));
        timed.wait_for(now + ms(480));
        assert!(timed.starts(now, 0.0));
        assert!(timed.measured(now + ms(700), 0.0, 1.0).is_some());
        assert!(timed.cancel());
        assert!(!timed.cancel());
    }
}
