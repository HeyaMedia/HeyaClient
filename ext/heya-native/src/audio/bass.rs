//! Bass enhancer, ported from Hibiki's `audio_engine/dsp/bass.rs`.
//!
//! Phase-matched bass reinforcement with stereo-linked attack/hold/release control.
//!
//! A fourth-order Linkwitz–Riley low band and its matching all-pass dry path
//! reinforce constructively instead of cancelling around the crossover. A short
//! peak hold keeps the gain from following individual bass cycles. That control
//! principle is described in Sony EP1971184A2; these filters, gain law and tuning
//! are Hibiki's own design, not a reproduction of a named Sony product.
//!
//! The last 20% of the amount adds a separate, band-limited harmonic branch.
//! Voicing favors deep rumble and kick weight, informed by the listener's XB950
//! reference. It does not model the headphone's driver, vents or acoustic seal.
//! Everything is prepared off the callback; processing uses fixed storage.
use super::dsp::{BiquadFilter, BiquadType, MAX_CHANNELS};

const CROSSOVER_HZ: f64 = 140.0;
const RUMBLE_HZ: f64 = 14.0;
const HOLD_SECONDS: f32 = 0.035;
const CEILING: f32 = 0.97;
const K: f64 = std::f64::consts::SQRT_2;

#[derive(Debug, Clone, Copy, Default)]
struct FilterState {
    band: f64,
    low: f64,
}

#[derive(Debug, Clone, Copy)]
struct Filter {
    g: f64,
    denominator: f64,
}

impl Filter {
    fn prepare(frequency: f64, rate: u32) -> Self {
        let g = (std::f64::consts::PI * frequency / f64::from(rate)).tan();
        Self {
            g,
            denominator: 1.0 / (1.0 + g * (g + K)),
        }
    }

    // Topology-preserving state-variable Butterworth filter. Its low, high and
    // all-pass outputs share the same delay state and coefficient precision.
    fn split(self, input: f64, state: &mut FilterState) -> (f64, f64, f64) {
        let band = (state.band + self.g * (input - state.low)) * self.denominator;
        let low = state.low + self.g * band;
        state.band = 2.0 * band - state.band;
        state.low = 2.0 * low - state.low;
        (low, input - K * band - low, input - 2.0 * K * band)
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct ChannelState {
    rumble: FilterState,
    low_first: FilterState,
    low_second: FilterState,
    harmonic_high: FilterState,
    harmonic_low: FilterState,
}

#[derive(Debug, Clone)]
pub struct BassEnhancer {
    sample_rate: u32,
    amount: f32,
    boost: f32,
    headroom: f32,
    grit: f32,
    voicing: Option<[BiquadFilter; 2]>,
    crossover: Filter,
    rumble: Filter,
    harmonic_high: Filter,
    harmonic_low: Filter,
    attack: f32,
    release: f32,
    punch_decay: f32,
    body_envelope: f32,
    hold_frames: u32,
    envelope_hold: u32,
    envelope: f32,
    extra_gain: f32,
    gain_hold: u32,
    output_gain: f32,
    state: [ChannelState; MAX_CHANNELS],
}

impl BassEnhancer {
    pub fn bypassed() -> Self {
        Self {
            sample_rate: 0,
            amount: 0.0,
            boost: 1.0,
            headroom: 1.0,
            grit: 0.0,
            voicing: None,
            crossover: Filter {
                g: 0.0,
                denominator: 1.0,
            },
            rumble: Filter {
                g: 0.0,
                denominator: 1.0,
            },
            harmonic_high: Filter {
                g: 0.0,
                denominator: 1.0,
            },
            harmonic_low: Filter {
                g: 0.0,
                denominator: 1.0,
            },
            attack: 0.0,
            release: 0.0,
            punch_decay: 0.0,
            body_envelope: 0.0,
            hold_frames: 0,
            envelope_hold: 0,
            envelope: 0.0,
            extra_gain: 0.0,
            gain_hold: 0,
            output_gain: 1.0,
            state: [ChannelState::default(); MAX_CHANNELS],
        }
    }

    pub fn prepare(amount: f32, rate: u32) -> Result<Self, String> {
        if !amount.is_finite() || !(0.0..=1.0).contains(&amount) || !(8000..=768000).contains(&rate)
        {
            return Err("Invalid bass amount".into());
        }
        if amount == 0.0 {
            return Ok(Self::bypassed());
        }
        let boost = 10.0_f32.powf(18.0 * amount / 20.0);
        // Smoothstep confines intentional coloration to 80–100%, rather than
        // progressively saturating every nonzero amount as the first pass did.
        let grit_position = ((amount - 0.8) / 0.2).clamp(0.0, 1.0);
        Ok(Self {
            sample_rate: rate,
            amount,
            boost,
            headroom: 10.0_f32.powf(-1.5 * amount / 20.0),
            grit: 0.4 * grit_position * grit_position * (3.0 - 2.0 * grit_position),
            // Apply voicing before the split, so both paths retain their phase
            // relationship. Sub-bass weight and kick body have separate curves.
            voicing: Some([
                BiquadFilter::parametric(
                    BiquadType::Lowshelf,
                    45.0,
                    K.recip(),
                    4.0 * f64::from(amount),
                    rate,
                ),
                BiquadFilter::parametric(
                    BiquadType::Peaking,
                    90.0,
                    1.0,
                    2.0 * f64::from(amount),
                    rate,
                ),
            ]),
            crossover: Filter::prepare(CROSSOVER_HZ, rate),
            rumble: Filter::prepare(RUMBLE_HZ, rate),
            harmonic_high: Filter::prepare(140.0, rate),
            harmonic_low: Filter::prepare(600.0, rate),
            attack: (-1.0 / (0.0005 * rate as f32)).exp(),
            release: (-1.0 / (0.100 * rate as f32)).exp(),
            punch_decay: (-1.0 / (0.035 * rate as f32)).exp(),
            body_envelope: 0.0,
            hold_frames: (HOLD_SECONDS * rate as f32).ceil() as u32,
            envelope_hold: 0,
            envelope: 0.0,
            extra_gain: boost - 1.0,
            gain_hold: 0,
            output_gain: 1.0,
            state: [ChannelState::default(); MAX_CHANNELS],
        })
    }

    pub fn reset(&mut self) {
        self.state.fill(ChannelState::default());
        self.envelope = 0.0;
        self.envelope_hold = 0;
        self.body_envelope = 0.0;
        for filter in self.voicing.iter_mut().flatten() {
            filter.reset();
        }
        self.extra_gain = self.boost - 1.0;
        self.gain_hold = 0;
        self.output_gain = 1.0;
    }

    /// Amount and tone edits use the same crossover. Keep its history when a
    /// prepared scene is adopted, so each slider tick cannot restart bass notes.
    pub fn inherit_state(&mut self, previous: &Self) {
        if self.amount == 0.0 || previous.amount == 0.0 || self.sample_rate != previous.sample_rate
        {
            return;
        }
        self.state = previous.state;
        if let (Some(current), Some(old)) = (&mut self.voicing, &previous.voicing) {
            for (current, old) in current.iter_mut().zip(old) {
                current.inherit_state(old);
            }
        }
        self.envelope = previous.envelope;
        self.body_envelope = previous.body_envelope;
        self.envelope_hold = previous.envelope_hold;
        self.extra_gain = previous.extra_gain.min(self.boost - 1.0);
        self.gain_hold = previous.gain_hold;
        self.output_gain = previous.output_gain;
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        if self.amount == 0.0 {
            return;
        }
        let channels = usize::from(channels);
        if channels == 0 || channels > MAX_CHANNELS {
            samples.fill(0.0);
            return;
        }
        let complete = samples.len() / channels * channels;
        samples[complete..].fill(0.0);
        for filter in self.voicing.iter_mut().flatten() {
            filter.process(samples, channels as u16);
        }
        for frame in samples[..complete].chunks_exact_mut(channels) {
            let mut lows = [0.0_f32; MAX_CHANNELS];
            let mut dry = [0.0_f32; MAX_CHANNELS];
            let mut peak = 0.0_f32;
            for (((sample, state), low), original) in frame
                .iter_mut()
                .zip(&mut self.state)
                .zip(&mut lows)
                .zip(&mut dry)
            {
                if !sample.is_finite() {
                    *sample = 0.0;
                    *state = ChannelState::default();
                }
                // Rumble removal precedes both paths, keeping them coherent.
                let (_, cleaned, _) = self.rumble.split(f64::from(*sample), &mut state.rumble);
                let (first, _, matched) = self.crossover.split(cleaned, &mut state.low_first);
                let (bass, _, _) = self.crossover.split(first, &mut state.low_second);
                // LP4 + HP4 equals the second-order all-pass. Deriving the dry
                // output from it gives an exact phase match without a delay line.
                *low = bass as f32 * self.headroom;
                *original = matched as f32 * self.headroom;
                peak = peak.max(low.abs());
            }

            if peak >= self.envelope {
                self.envelope += (1.0 - self.attack) * (peak - self.envelope);
                self.envelope_hold = self.hold_frames;
            } else if self.envelope_hold > 0 {
                self.envelope_hold -= 1;
            } else {
                self.envelope = self.release * self.envelope + (1.0 - self.release) * peak;
            }
            // Give new hits a short, bounded allowance above the sustained
            // bass budget. Following the held envelope avoids classifying each
            // cycle of a steady note as another transient.
            self.body_envelope += (1.0 - self.punch_decay) * (self.envelope - self.body_envelope);
            let onset =
                ((self.envelope - self.body_envelope) / self.envelope.max(1e-9)).clamp(0.0, 1.0);
            let bass_budget = 0.78 + 0.12 * onset;
            // Reinforce quiet notes fully, but cap sustained low-band peaks.
            // This shared detector and gain preserve inter-channel balance.
            let desired = (bass_budget / self.envelope.max(1e-9)).clamp(1.0, self.boost) - 1.0;
            let mut target = desired;
            for (index, (low, original)) in lows[..channels]
                .iter()
                .zip(&mut dry[..channels])
                .enumerate()
            {
                if self.grit > 0.0 {
                    let enhanced = *low * (desired + 1.0);
                    let residual = (enhanced * 3.0).tanh() / 3.0 - enhanced;
                    let (_, high, _) = self
                        .harmonic_high
                        .split(f64::from(residual), &mut self.state[index].harmonic_high);
                    let (harmonic, _, _) = self
                        .harmonic_low
                        .split(high, &mut self.state[index].harmonic_low);
                    *original += harmonic as f32 * self.grit;
                }
                // Reduce the added bass first when a transient runs out of
                // headroom, instead of pumping the whole mix through a limiter.
                let available = if *low > 1e-9 {
                    (CEILING - *original) / *low
                } else if *low < -1e-9 {
                    (-CEILING - *original) / *low
                } else {
                    self.boost - 1.0
                };
                target = target.min(available.max(0.0));
            }
            if target < self.extra_gain {
                self.extra_gain = target;
                self.gain_hold = self.hold_frames;
            } else if self.gain_hold > 0 {
                self.gain_hold -= 1;
            } else {
                self.extra_gain = self.release * self.extra_gain + (1.0 - self.release) * target;
            }
            let mut output_peak = 0.0_f32;
            for ((sample, low), original) in frame.iter_mut().zip(lows).zip(dry) {
                *sample = original + self.extra_gain * low;
                if !sample.is_finite() {
                    *sample = 0.0;
                }
                output_peak = output_peak.max(sample.abs());
            }
            // Last-resort linked sample-peak guard for already-overloaded input.
            // No lookahead latency, allocations, true-peak or driver-excursion claim.
            let target = if output_peak > 0.98 {
                0.98 / output_peak
            } else {
                1.0
            };
            self.output_gain =
                target.min(self.release * self.output_gain + (1.0 - self.release) * target);
            for sample in frame {
                *sample *= self.output_gain;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tone(rate: u32, frequency: f32, level: f32) -> Vec<f32> {
        // Two seconds leave a whole-second analysis window, avoiding spectral
        // leakage for odd integer frequencies such as 55 Hz.
        (0..rate * 2)
            .map(|n| (std::f32::consts::TAU * frequency * n as f32 / rate as f32).sin() * level)
            .collect()
    }
    fn energy(samples: &[f32]) -> f64 {
        samples[samples.len() / 2..]
            .iter()
            .map(|sample| f64::from(*sample).powi(2))
            .sum()
    }
    #[test]
    fn zero_is_an_exact_bypass_and_invalid_settings_are_rejected() {
        let mut bass = BassEnhancer::prepare(0.0, 48000).unwrap();
        let mut audio = vec![0.7, -0.6, 0.0, 0.01];
        let original = audio.clone();
        bass.process(&mut audio, 2);
        assert_eq!(audio, original);
        for amount in [f32::NAN, f32::INFINITY, -0.1, 1.1] {
            assert!(BassEnhancer::prepare(amount, 48000).is_err());
        }
    }
    #[test]
    fn reinforces_deep_bass_without_lifting_vocals_and_amount_is_progressive() {
        for rate in [8000, 44100, 48000, 96000, 192000] {
            let mut previous = 0.0;
            for amount in [0.25, 0.5, 1.0] {
                let input = tone(rate, 55.0, 0.03);
                let mut output = input.clone();
                BassEnhancer::prepare(amount, rate)
                    .unwrap()
                    .process(&mut output, 1);
                let lift = 10.0 * (energy(&output) / energy(&input)).log10();
                assert!(
                    lift > previous + 1.0,
                    "{rate}/{amount}: {lift} after {previous}"
                );
                previous = lift;
            }
            assert!(previous > 10.0, "{rate}: bass lift {previous}");
            let input = tone(rate, 2000.0, 0.03);
            let mut output = input.clone();
            BassEnhancer::prepare(1.0, rate)
                .unwrap()
                .process(&mut output, 1);
            let lift = 10.0 * (energy(&output) / energy(&input)).log10();
            assert!((lift + 1.5).abs() < 0.05, "{rate}: vocal lift {lift}");
        }
    }
}
