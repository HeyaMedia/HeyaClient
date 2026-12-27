//! What each of the two songs does while a DJ mix runs: its volume, its bass and its tempo.

use super::beats::Plan;

/// Below this the bass is.
const BASS_HZ: f64 = 200.0;
/// The bass of a song that must not have any.
const NO_BASS: f64 = -30.0;
/// The next song takes this long back to its own tempo, in seconds.
const BACK: f64 = 20.0;
/// The knob for the bass moves in steps of this many frames.
const STEP: u32 = 16;

#[derive(Debug, Clone)]
pub struct Blend {
    plan: Plan,
    /// The song that comes in, or the one that goes.
    into: bool,
    /// Seconds since the mix began, in the time of the present song.
    at: f64,
    second: f64,
    shelf: Shelf,
    steps: u32,
}

impl Blend {
    pub fn new(plan: Plan, into: bool, hz: u32) -> Self {
        let mut blend = Self {
            plan,
            into,
            at: 0.0,
            second: 1.0 / f64::from(hz),
            shelf: Shelf::default(),
            steps: 0,
        };
        blend.shelf.set(blend.bass(), hz);
        blend
    }

    /// How much faster than usual the song plays now.
    pub fn speed(&self) -> f64 {
        if !self.into {
            return 1.0;
        }
        let back = ((self.at - self.length()) / BACK).clamp(0.0, 1.0);
        self.plan.speed + (1.0 - self.plan.speed) * back
    }

    /// Seconds until the song has its own tempo again.
    pub fn back(&self) -> f64 {
        (self.length() + BACK - self.at).max(0.0)
    }

    /// The beat of the mix that sounds, from 1; 0 after the last one.
    pub fn beat(&self) -> u64 {
        let beat = (self.at / self.plan.beat) as u64;
        if beat < self.plan.beats as u64 {
            beat + 1
        } else {
            0
        }
    }

    /// Both songs should still sound.
    pub fn cut_short(&self) -> bool {
        self.at < self.length() - 0.05
    }

    pub fn finished(&self) -> bool {
        self.into && self.at >= self.length() + BACK
    }

    fn length(&self) -> f64 {
        self.plan.beats as f64 * self.plan.beat
    }

    /// In dB. The basses change over within one beat in the middle, one after the other.
    fn bass(&self) -> f64 {
        let past = (self.at - self.length() / 2.0) / (self.plan.beat / 2.0);
        if self.into {
            NO_BASS * (1.0 - (past + 1.0).clamp(0.0, 1.0))
        } else {
            NO_BASS * (past + 1.0).clamp(0.0, 1.0)
        }
    }

    /// The next song comes in over the first half, the present one goes over the second.
    fn volume(&self) -> f32 {
        let half = self.length() / 2.0;
        let part = if self.into {
            // Its first hit is heard, so it begins at once and not from nothing.
            (0.25 + 0.75 * self.at / half).min(self.at / 0.02)
        } else {
            (self.length() - self.at) / half
        };
        (part.clamp(0.0, 1.0) * std::f64::consts::FRAC_PI_2).sin() as f32
    }

    /// One frame of the song. `rate` is the speed that the listener chose.
    pub fn next(&mut self, frame: [f32; 2], rate: f64, hz: u32) -> [f32; 2] {
        if self.into && self.at > self.length() {
            self.at += self.second * rate;
            return frame;
        }
        if self.steps == 0 {
            self.shelf.set(self.bass(), hz);
            self.steps = STEP;
        }
        self.steps -= 1;
        let volume = self.volume();
        self.at += self.second * rate;
        self.shelf.next(frame).map(|s| s * volume)
    }
}

/// The bass knob of a mixing desk (Andrew Simper's state variable filter). At 0 dB it lets the
/// sound through as it is, so it comes and goes without a click.
#[derive(Debug, Clone, Default)]
struct Shelf {
    a: [f32; 3],
    m: [f32; 2],
    state: [[f32; 2]; 2],
}

impl Shelf {
    fn set(&mut self, db: f64, hz: u32) {
        let gain = 10f64.powf(db / 40.0);
        let g = (std::f64::consts::PI * BASS_HZ / f64::from(hz)).tan() / gain.sqrt();
        let k = std::f64::consts::SQRT_2;
        let a1 = 1.0 / (1.0 + g * (g + k));
        self.a = [a1, g * a1, g * g * a1].map(|v| v as f32);
        self.m = [k * (gain - 1.0), gain * gain - 1.0].map(|v| v as f32);
    }

    fn next(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let mut out = frame;
        for (x, [one, two]) in out.iter_mut().zip(&mut self.state) {
            let v3 = *x - *two;
            let v1 = self.a[0] * *one + self.a[1] * v3;
            let v2 = *two + self.a[1] * *one + self.a[2] * v3;
            *one = 2.0 * v1 - *one;
            *two = 2.0 * v2 - *two;
            *x += self.m[0] * v1 + self.m[1] * v2;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HZ: u32 = 48000;

    fn plan() -> Plan {
        Plan {
            at: 0.0,
            from: 0.0,
            beats: 16,
            beat: 0.5,
            speed: 1.04,
        }
    }

    /// The loudness of a tone in each second of the mix, against the tone itself.
    fn heard(into: bool, hz: f32) -> Vec<f32> {
        let mut blend = Blend::new(plan(), into, HZ);
        (0..10)
            .map(|second| {
                let mut sum = 0.0;
                for i in 0..HZ {
                    let t = (second * HZ + i) as f32 / HZ as f32;
                    let x = (std::f32::consts::TAU * hz * t).sin();
                    sum += blend.next([x, x], 1.0, HZ)[0].powi(2);
                }
                (sum / HZ as f32 * 2.0).sqrt()
            })
            .collect()
    }

    #[test]
    fn the_basses_never_sound_together_and_the_rest_glides() {
        let (into, away) = (heard(true, 50.0), heard(false, 50.0));
        assert!(into[2] < 0.06 && away[2] > 0.95, "{into:?} {away:?}");
        assert!(into[5] > 0.95 && away[5] < 0.06, "{into:?} {away:?}");
        let (into, away) = (heard(true, 3000.0), heard(false, 3000.0));
        assert!(into[0] > 0.3 && into[3] > 0.95 && away[3] > 0.95);
        assert!(away[7] < 0.4 && into[7] > 0.98);
    }

    #[test]
    fn the_next_song_returns_to_its_own_tempo_and_sound() {
        let mut blend = Blend::new(plan(), true, HZ);
        assert_eq!(blend.speed(), 1.04);
        for _ in 0..HZ * 29 {
            blend.next([0.5; 2], 1.0, HZ);
        }
        assert!(blend.finished());
        assert_eq!(blend.speed(), 1.0);
        assert_eq!(blend.next([0.25, -0.5], 1.0, HZ), [0.25, -0.5]);
    }
}
