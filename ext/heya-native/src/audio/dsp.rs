//! The DSP chain: device correction, tone equalizer, headroom, bass, limiter,
//! then volume. Ported from Hibiki's `audio_engine/dsp/`.
//!
//! Filters are prepared off the callback ([`EqScene::prepare`]); the
//! callback adopts a scene and blends from the old one over 25 ms, so a
//! slider move does not click.

use std::f64::consts::PI;

use super::bass::BassEnhancer;

pub const NUM_BANDS: usize = 10;
pub const MAX_CHANNELS: usize = 32;

/// The bands' centers in hertz, as the client's equalizer labels them.
pub const EQ_FREQS: [f64; NUM_BANDS] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

fn gain_from_db(db: f32) -> f32 {
    10.0_f32.powf(
        if db.is_finite() {
            db.clamp(-24.0, 24.0)
        } else {
            0.0
        } / 20.0,
    )
}

fn apply_gain(samples: &mut [f32], gain: f32) {
    for sample in samples {
        let value = *sample * gain;
        *sample = if value.is_finite() { value } else { 0.0 };
    }
}

// ---------------------------------------------------------------------------
// Biquad (Audio EQ Cookbook, Direct Form II Transposed)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BiquadType {
    Lowshelf,
    Highshelf,
    Peaking,
}

#[derive(Debug, Clone, Copy)]
struct Coefficients {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

const IDENTITY: Coefficients = Coefficients {
    b0: 1.0,
    b1: 0.0,
    b2: 0.0,
    a1: 0.0,
    a2: 0.0,
};

#[derive(Debug, Clone, Copy, Default)]
struct ChannelState {
    z1: f64,
    z2: f64,
}

#[derive(Debug, Clone)]
pub struct BiquadFilter {
    filter_type: BiquadType,
    frequency: f64,
    q: f64,
    gain_db: f64,
    sample_rate: f64,
    coeffs: Coefficients,
    state: [ChannelState; MAX_CHANNELS],
}

impl BiquadFilter {
    pub fn new(filter_type: BiquadType, frequency: f64, q: f64, sample_rate: u32) -> Self {
        let mut f = Self {
            filter_type,
            frequency,
            q,
            gain_db: 0.0,
            sample_rate: sample_rate as f64,
            coeffs: IDENTITY,
            state: [ChannelState::default(); MAX_CHANNELS],
        };
        f.compute_coefficients();
        f
    }

    /// A filter with a validated gain outside the sliders' ±12 dB (bass voicing).
    pub fn parametric(
        filter_type: BiquadType,
        frequency: f64,
        q: f64,
        gain_db: f64,
        sample_rate: u32,
    ) -> Self {
        let mut filter = Self::new(filter_type, frequency, q, sample_rate);
        filter.gain_db = gain_db;
        filter.compute_coefficients();
        filter
    }

    /// The squared magnitude at e^(iω), for headroom (off the callback).
    fn response_power(&self, cos: f64, sin: f64) -> f64 {
        let c = self.coeffs;
        let cos2 = 2.0 * cos * cos - 1.0;
        let sin2 = 2.0 * sin * cos;
        let nr = c.b0 + c.b1 * cos + c.b2 * cos2;
        let ni = c.b1 * sin + c.b2 * sin2;
        let dr = 1.0 + c.a1 * cos + c.a2 * cos2;
        let di = c.a1 * sin + c.a2 * sin2;
        (nr * nr + ni * ni) / (dr * dr + di * di)
    }

    pub fn set_gain_db(&mut self, db: f64) {
        let db = if db.is_finite() {
            db.clamp(-12.0, 12.0)
        } else {
            0.0
        };
        if (self.gain_db - db).abs() < 1e-9 {
            return;
        }
        self.gain_db = db;
        self.compute_coefficients();
    }

    pub fn reset(&mut self) {
        self.state = [ChannelState::default(); MAX_CHANNELS];
    }

    /// Keeps the delay state of the same filter with new coefficients.
    pub fn inherit_state(&mut self, previous: &Self) {
        if self.sample_rate == previous.sample_rate
            && self.filter_type == previous.filter_type
            && self.frequency == previous.frequency
            && self.q == previous.q
        {
            self.state = previous.state;
        }
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        let ch = channels as usize;
        if ch == 0 || ch > MAX_CHANNELS {
            samples.fill(0.0);
            return;
        }
        let c = self.coeffs;
        let complete = samples.len() / ch * ch;
        samples[complete..].fill(0.0);
        for frame in samples[..complete].chunks_exact_mut(ch) {
            for (sample, s) in frame.iter_mut().zip(&mut self.state) {
                if !sample.is_finite() {
                    *sample = 0.0;
                    *s = ChannelState::default();
                    continue;
                }
                let x = f64::from(*sample);
                let y = c.b0 * x + s.z1;
                let z1 = c.b1 * x - c.a1 * y + s.z2;
                let z2 = c.b2 * x - c.a2 * y;
                let output = y as f32;
                if output.is_finite() && z1.is_finite() && z2.is_finite() {
                    s.z1 = z1;
                    s.z2 = z2;
                    *sample = output;
                } else {
                    *sample = 0.0;
                    *s = ChannelState::default();
                }
            }
        }
    }

    fn compute_coefficients(&mut self) {
        // Bands outside the representable spectrum must not wrap into unstable poles.
        if self.sample_rate <= 0.0
            || !self.frequency.is_finite()
            || self.frequency <= 0.0
            || self.frequency >= self.sample_rate / 2.0
            || !self.q.is_finite()
            || self.q <= 0.0
            || self.gain_db == 0.0
        {
            self.coeffs = IDENTITY;
            self.reset();
            return;
        }
        let w0 = 2.0 * PI * self.frequency / self.sample_rate;
        let (sin_w0, cos_w0) = w0.sin_cos();
        let alpha = sin_w0 / (2.0 * self.q);
        let a = 10.0_f64.powf(self.gain_db / 40.0);
        let (b0, b1, b2, a0, a1, a2) = match self.filter_type {
            BiquadType::Peaking => (
                1.0 + alpha * a,
                -2.0 * cos_w0,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cos_w0,
                1.0 - alpha / a,
            ),
            BiquadType::Lowshelf => {
                let k = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 + k),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0),
                    a * ((a + 1.0) - (a - 1.0) * cos_w0 - k),
                    (a + 1.0) + (a - 1.0) * cos_w0 + k,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0),
                    (a + 1.0) + (a - 1.0) * cos_w0 - k,
                )
            }
            BiquadType::Highshelf => {
                let k = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 + k),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0),
                    a * ((a + 1.0) + (a - 1.0) * cos_w0 - k),
                    (a + 1.0) - (a - 1.0) * cos_w0 + k,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos_w0),
                    (a + 1.0) - (a - 1.0) * cos_w0 - k,
                )
            }
        };
        self.coeffs = Coefficients {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        };
    }
}

// ---------------------------------------------------------------------------
// Ten-band equalizer
// ---------------------------------------------------------------------------

/// Low shelf at 31 Hz, peaking bands (Q 1.4) from 62 Hz to 8 kHz, high shelf at 16 kHz.
#[derive(Debug, Clone)]
pub struct Equalizer {
    enabled: bool,
    filters: [BiquadFilter; NUM_BANDS],
    gains_db: [f32; NUM_BANDS],
}

impl Equalizer {
    pub fn new(sample_rate: u32) -> Self {
        let filters = std::array::from_fn(|i| {
            let (kind, q) = match i {
                0 => (BiquadType::Lowshelf, 0.7),
                9 => (BiquadType::Highshelf, 0.7),
                _ => (BiquadType::Peaking, 1.4),
            };
            BiquadFilter::new(kind, EQ_FREQS[i], q, sample_rate)
        });
        Self {
            enabled: false,
            filters,
            gains_db: [0.0; NUM_BANDS],
        }
    }

    pub fn set_enabled(&mut self, enabled: bool) {
        if self.enabled == enabled {
            return;
        }
        self.enabled = enabled;
        self.reset();
        self.apply_gains();
    }

    pub fn set_gains(&mut self, gains_db: &[f32; NUM_BANDS]) {
        self.gains_db = gains_db.map(|db| {
            if db.is_finite() {
                db.clamp(-12.0, 12.0)
            } else {
                0.0
            }
        });
        self.apply_gains();
    }

    fn apply_gains(&mut self) {
        for (filter, &db) in self.filters.iter_mut().zip(&self.gains_db) {
            filter.set_gain_db(if self.enabled { db as f64 } else { 0.0 });
        }
    }

    pub fn reset(&mut self) {
        for f in &mut self.filters {
            f.reset();
        }
    }

    fn inherit_state(&mut self, previous: &Self) {
        if self.enabled && previous.enabled {
            for (filter, old) in self.filters.iter_mut().zip(&previous.filters) {
                filter.inherit_state(old);
            }
        }
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        if !self.enabled {
            return;
        }
        for filter in &mut self.filters {
            filter.process(samples, channels);
        }
    }

    /// The attenuation that keeps the whole cascade's peak response at or
    /// below 0 dB, band overlap included. Runs off the callback.
    pub fn auto_postgain_db(gains_db: &[f32; NUM_BANDS], sample_rate: u32) -> f32 {
        if sample_rate == 0 {
            return 0.0;
        }
        let mut eq = Self::new(sample_rate);
        eq.set_enabled(true);
        eq.set_gains(gains_db);
        let response = |frequency: f64| {
            let omega = 2.0 * PI * frequency / f64::from(sample_rate.max(1));
            let (sin, cos) = omega.sin_cos();
            let power: f64 = eq
                .filters
                .iter()
                .map(|f| f.response_power(cos, sin))
                .product();
            10.0 * power.log10()
        };
        let nyquist = f64::from(sample_rate) / 2.0;
        let mut peak = response(0.0).max(response(nyquist)).max(0.0);
        let low = 0.1_f64.min(nyquist);
        for index in 0..=4096 {
            let frequency = low * (nyquist / low).powf(f64::from(index) / 4096.0);
            peak = peak.max(response(frequency));
        }
        for frequency in EQ_FREQS {
            if frequency < nyquist {
                peak = peak.max(response(frequency));
            }
        }
        if peak <= 0.001 {
            0.0
        } else {
            -(peak as f32 + 0.05)
        }
    }
}

// ---------------------------------------------------------------------------
// Linked sample peak protection. Leave in-range samples alone at unity.
// Catch an over on the same frame, then recover over at most 100 ms.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct Limiter {
    gain: f64,
    release_step: f64,
}

impl Limiter {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            gain: 1.0,
            release_step: 10.0 / f64::from(sample_rate.max(1)),
        }
    }

    pub fn reset(&mut self) {
        self.gain = 1.0;
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        if channels == 0 {
            samples.fill(0.0);
            return;
        }
        for frame in samples.chunks_mut(channels as usize) {
            let mut peak = 1.0f32;
            for sample in frame.iter_mut() {
                if !sample.is_finite() {
                    *sample = 0.0;
                }
                peak = peak.max(sample.abs());
            }
            if peak == 1.0 && self.gain == 1.0 {
                continue;
            }
            self.gain = (self.gain + self.release_step).min(1.0 / f64::from(peak));
            for sample in frame {
                *sample = (f64::from(*sample) * self.gain) as f32;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Prepared scenes and the chain
// ---------------------------------------------------------------------------

const MAX_CORRECTION_FILTERS: usize = 20;

#[derive(Debug, Clone)]
struct PreparedCorrection {
    filters: [BiquadFilter; MAX_CORRECTION_FILTERS],
    count: usize,
    preamp: f32,
}

impl super::AudioCorrection {
    pub fn valid(&self) -> bool {
        (-60.0..=12.0).contains(&self.preamp_db)
            && (1..=MAX_CORRECTION_FILTERS).contains(&self.filters.len())
            && self.filters.iter().all(|filter| {
                matches!(filter.kind.as_str(), "PK" | "LSC" | "HSC")
                    && (10.0..=24000.0).contains(&filter.frequency)
                    && (-30.0..=30.0).contains(&filter.gain_db)
                    && (0.1..=30.0).contains(&filter.q)
            })
    }
}

impl PreparedCorrection {
    fn prepare(profile: &super::AudioCorrection, rate: u32) -> Self {
        let mut prepared = Self {
            filters: std::array::from_fn(|_| {
                BiquadFilter::new(BiquadType::Peaking, 1000.0, 1.0, rate)
            }),
            count: 0,
            preamp: 10.0_f64.powf(profile.preamp_db / 20.0) as f32,
        };
        for filter in profile
            .filters
            .iter()
            .filter(|f| f.frequency < f64::from(rate) / 2.0)
        {
            let kind = match filter.kind.as_str() {
                "LSC" => BiquadType::Lowshelf,
                "HSC" => BiquadType::Highshelf,
                _ => BiquadType::Peaking,
            };
            prepared.filters[prepared.count] =
                BiquadFilter::parametric(kind, filter.frequency, filter.q, filter.gain_db, rate);
            prepared.count += 1;
        }
        prepared
    }

    fn process(&mut self, samples: &mut [f32], channels: u16) {
        apply_gain(samples, self.preamp);
        for filter in &mut self.filters[..self.count] {
            filter.process(samples, channels);
        }
    }

    fn reset(&mut self) {
        for filter in &mut self.filters[..self.count] {
            filter.reset();
        }
    }

    fn inherit_state(&mut self, previous: &Self) {
        for (filter, old) in self.filters[..self.count]
            .iter_mut()
            .zip(&previous.filters[..previous.count])
        {
            filter.inherit_state(old);
        }
    }
}

/// Device correction, equalizer, bass and headroom prepared off the callback.
#[derive(Debug, Clone)]
pub struct EqScene {
    correction: Option<PreparedCorrection>,
    pub tone: Equalizer,
    pub bass: BassEnhancer,
    /// Linear headroom gain after the equalizer.
    pub gain: f32,
}

impl EqScene {
    /// The scene for `gains_db` (±12 dB each), on or off, with the bass
    /// enhancer at `bass` (0 to 1), at the mixing rate.
    pub fn prepare(
        gains_db: [f32; NUM_BANDS],
        enabled: bool,
        bass: f32,
        rate: u32,
    ) -> Result<Self, String> {
        let mut tone = Equalizer::new(rate);
        tone.set_gains(&gains_db);
        tone.set_enabled(enabled);
        let gain = if enabled {
            gain_from_db(Equalizer::auto_postgain_db(&gains_db, rate))
        } else {
            1.0
        };
        Ok(Self {
            correction: None,
            tone,
            bass: BassEnhancer::prepare(bass, rate)?,
            gain,
        })
    }

    pub fn with_correction(mut self, profile: &super::AudioCorrection, rate: u32) -> Self {
        if profile.valid() {
            self.correction = Some(PreparedCorrection::prepare(profile, rate));
        }
        self
    }

    fn process(&mut self, samples: &mut [f32], channels: u16) {
        if let Some(correction) = &mut self.correction {
            correction.process(samples, channels);
        }
        self.tone.process(samples, channels);
        if (self.gain - 1.0).abs() > 1e-7 {
            apply_gain(samples, self.gain);
        }
        self.bass.process(samples, channels);
    }
}

/// Headphone crossfeed: narrows the stereo difference below about 700 Hz, as
/// speakers do. Mono content passes unchanged; off leaves the samples alone.
#[derive(Debug, Clone)]
pub struct Crossfeed {
    on: bool,
    /// Ramps between off (0) and on (1) over 20 ms, so switching does not click.
    mix: f32,
    low: f32,
    coefficient: f32,
    step: f32,
}

impl Crossfeed {
    /// Each channel takes this much of the low-passed difference.
    const AMOUNT: f32 = 0.3;

    pub fn new(sample_rate: u32) -> Self {
        let rate = sample_rate.max(1) as f32;
        Self {
            on: false,
            mix: 0.0,
            low: 0.0,
            coefficient: 1.0 - (-std::f32::consts::TAU * 700.0 / rate).exp(),
            step: 50.0 / rate,
        }
    }

    pub fn set(&mut self, on: bool) {
        self.on = on;
    }

    pub fn reset(&mut self) {
        self.low = 0.0;
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        if channels != 2 || (!self.on && self.mix == 0.0) {
            return;
        }
        let target = if self.on { 1.0 } else { 0.0 };
        for frame in samples.chunks_exact_mut(2) {
            self.mix += (target - self.mix).clamp(-self.step, self.step);
            self.low += self.coefficient * (frame[0] - frame[1] - self.low);
            let feed = Self::AMOUNT * self.mix * self.low;
            frame[0] -= feed;
            frame[1] += feed;
        }
        if self.mix == 0.0 {
            self.low = 0.0;
        }
    }
}

pub struct DspChain {
    pub crossfeed: Crossfeed,
    scene: EqScene,
    previous: Option<EqScene>,
    pending: Option<(EqScene, u32)>,
    transition_frames: u32,
    transition_remaining: u32,
    pub limiter: Limiter,
    volume: f32,
}

impl DspChain {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            crossfeed: Crossfeed::new(sample_rate),
            scene: EqScene {
                correction: None,
                tone: Equalizer::new(sample_rate),
                bass: BassEnhancer::bypassed(),
                gain: 1.0,
            },
            previous: None,
            pending: None,
            transition_frames: 0,
            transition_remaining: 0,
            limiter: Limiter::new(sample_rate),
            volume: 1.0,
        }
    }

    pub fn process(&mut self, samples: &mut [f32], channels: u16) {
        for sample in samples.iter_mut() {
            if !sample.is_finite() {
                *sample = 0.0;
            }
        }
        if self.transition_remaining == 0 {
            if let Some((scene, frames)) = self.pending.take() {
                self.apply_prepared_eq(scene, frames);
            }
        }
        if self.transition_remaining > 0 {
            let ch = usize::from(channels);
            if ch == 0 || ch > MAX_CHANNELS {
                samples.fill(0.0);
                return;
            }
            let complete = samples.len() / ch * ch;
            samples[complete..].fill(0.0);
            for frame in samples[..complete].chunks_exact_mut(ch) {
                let mut before = [0.0; MAX_CHANNELS];
                before[..ch].copy_from_slice(frame);
                self.scene.process(frame, channels);
                if self.transition_remaining > 0 {
                    if let Some(previous) = &mut self.previous {
                        previous.process(&mut before[..ch], channels);
                        let blend = 1.0
                            - self.transition_remaining as f32
                                / self.transition_frames.max(1) as f32;
                        for (sample, old) in frame.iter_mut().zip(before) {
                            *sample = old + (*sample - old) * blend;
                        }
                    }
                    self.transition_remaining -= 1;
                }
            }
            if self.transition_remaining == 0 {
                self.previous = None;
            }
        } else {
            self.scene.process(samples, channels);
        }
        self.crossfeed.process(samples, channels);
        self.limiter.process(samples, channels);
    }

    /// The volume, applied last (after the visualizer's copy).
    pub fn apply_volume(&self, samples: &mut [f32]) {
        if (self.volume - 1.0).abs() > 1e-7 {
            apply_gain(samples, self.volume);
        }
    }

    /// Adopts a prepared scene, blending from the current one over
    /// `transition_frames`. A scene arriving mid-blend waits for its end.
    pub fn apply_prepared_eq(&mut self, mut scene: EqScene, transition_frames: u32) {
        if self.transition_remaining > 0 {
            self.pending = Some((scene, transition_frames));
            return;
        }
        self.pending = None;
        if let (Some(next), Some(old)) = (&mut scene.correction, &self.scene.correction) {
            next.inherit_state(old);
        }
        scene.tone.inherit_state(&self.scene.tone);
        scene.bass.inherit_state(&self.scene.bass);
        let previous = std::mem::replace(&mut self.scene, scene);
        self.previous = (transition_frames > 0).then_some(previous);
        self.transition_frames = transition_frames;
        self.transition_remaining = if self.previous.is_some() {
            transition_frames
        } else {
            0
        };
    }

    /// Installs the next output's scene without mixing in the old output's correction.
    pub fn replace_output_scene(&mut self, scene: EqScene) {
        self.scene = scene;
        self.pending = None;
        self.reset();
    }

    /// Clears filter history (a seek or a new track).
    pub fn reset(&mut self) {
        if let Some(correction) = &mut self.scene.correction {
            correction.reset();
        }
        self.scene.tone.reset();
        self.scene.bass.reset();
        self.crossfeed.reset();
        self.limiter.reset();
        self.previous = None;
        self.transition_remaining = 0;
    }

    pub fn set_volume(&mut self, gain: f32) {
        self.volume = if gain.is_finite() {
            gain.clamp(0.0, 1.0)
        } else {
            0.0
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(rate: u32, hz: f64, seconds: f64, amplitude: f32) -> Vec<f32> {
        (0..(rate as f64 * seconds) as usize)
            .map(|n| (2.0 * PI * hz * n as f64 / rate as f64).sin() as f32 * amplitude)
            .collect()
    }

    fn rms(s: &[f32]) -> f64 {
        (s.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / s.len() as f64).sqrt()
    }

    #[test]
    fn autoeq_preamp_and_biquads_preserve_the_authored_response() {
        use super::super::{AudioCorrection, AudioCorrectionFilter};
        let rate = 48000;
        let measure = |kind: &str, frequency, gain_db, at| {
            let profile = AudioCorrection {
                preamp_db: -6.0,
                filters: vec![AudioCorrectionFilter {
                    kind: kind.into(),
                    frequency,
                    gain_db,
                    q: 0.7,
                }],
            };
            let mut audio = sine(rate, at, 1.0, 0.1);
            let before = rms(&audio[24000..]);
            let mut chain = DspChain::new(rate);
            chain.replace_output_scene(
                EqScene::prepare([0.0; NUM_BANDS], false, 0.0, rate)
                    .unwrap()
                    .with_correction(&profile, rate),
            );
            chain.process(&mut audio, 1);
            20.0 * (rms(&audio[24000..]) / before).log10()
        };
        for (kind, frequency, boost, at, expected) in [
            ("PK", 3169.0, 5.0, 3169.0, -1.0),
            ("PK", 3169.0, 0.0, 3169.0, -6.0),
            ("LSC", 105.0, 4.0, 10.0, -2.0),
            ("HSC", 10000.0, -3.0, 20000.0, -9.0),
            ("PK", 24000.0, 5.0, 12000.0, -6.0),
        ] {
            let actual = measure(kind, frequency, boost, at);
            assert!((actual - expected).abs() < 0.1, "{kind} at {at}: {actual}");
        }
    }

    #[test]
    fn a_flat_equalizer_passes_audio_through() {
        let mut eq = Equalizer::new(48000);
        eq.set_enabled(true);
        eq.set_gains(&[0.0; NUM_BANDS]);
        let input = sine(48000, 440.0, 0.1, 0.5);
        let mut output = input.clone();
        eq.process(&mut output, 1);
        assert_eq!(input, output);
    }

    #[test]
    fn a_band_boosts_its_frequency_and_leaves_others() {
        let mut gains = [0.0; NUM_BANDS];
        gains[5] = 12.0;
        let mut eq = Equalizer::new(48000);
        eq.set_enabled(true);
        eq.set_gains(&gains);
        let mut at_band = sine(48000, 1000.0, 1.0, 0.1);
        let mut far = sine(48000, 60.0, 1.0, 0.1);
        let before = rms(&at_band[24000..]);
        eq.process(&mut at_band, 1);
        eq.reset();
        eq.process(&mut far, 1);
        let boost = 20.0 * (rms(&at_band[24000..]) / before).log10();
        assert!((boost - 12.0).abs() < 0.5, "boost {boost}");
        assert!((20.0 * (rms(&far[24000..]) / before).log10()).abs() < 0.5);
    }

    #[test]
    fn automatic_headroom_keeps_the_cascade_at_or_below_unity() {
        let gains = [8.0, 6.0, 4.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        assert_eq!(Equalizer::auto_postgain_db(&gains, 0), 0.0);
        let compensation = Equalizer::auto_postgain_db(&gains, 48000);
        assert!(compensation < -8.0);
        assert_eq!(Equalizer::auto_postgain_db(&[0.0; NUM_BANDS], 48000), 0.0);
        for hz in [31.0, 62.0, 125.0, 1000.0] {
            let mut scene = EqScene::prepare(gains, true, 0.0, 48000).unwrap();
            let mut s = sine(48000, hz, 1.0, 0.1);
            let before = rms(&s[24000..]);
            scene.process(&mut s, 1);
            assert!(rms(&s[24000..]) <= before * 1.001, "{hz} Hz gains level");
        }
    }

    #[test]
    fn limiter_preserves_full_scale_and_links_both_channels_on_overs() {
        let mut limiter = Limiter::new(44100);
        let mut legal = vec![1.0f32; 8820];
        limiter.process(&mut legal, 2);
        assert!(legal.iter().all(|s| *s == 1.0));
        let mut peak = [-2.0, 0.25];
        limiter.process(&mut peak, 2);
        assert_eq!(peak, [-1.0, 0.125]);
        limiter.process(&mut legal, 2);
        assert!(legal[0] > 0.5 && legal[0] < 0.501);
        assert_eq!(legal.last(), Some(&1.0));
        let mut invalid = [f32::NAN, f32::INFINITY];
        limiter.process(&mut invalid, 2);
        assert_eq!(invalid, [0.0; 2]);
    }

    #[test]
    fn a_new_scene_blends_without_a_step() {
        let mut chain = DspChain::new(48000);
        let mut gains = [0.0; NUM_BANDS];
        gains[5] = 12.0;
        chain.apply_prepared_eq(EqScene::prepare(gains, true, 0.0, 48000).unwrap(), 1200);
        let mut audio = vec![0.2f32; 4800];
        chain.process(&mut audio, 1);
        assert!((audio[0] - 0.2).abs() < 0.01, "starts from the old scene");
        assert!(
            audio.windows(2).all(|w| (w[1] - w[0]).abs() < 0.02),
            "no step"
        );
    }

    #[test]
    fn volume_scales_the_output() {
        let mut chain = DspChain::new(48000);
        chain.set_volume(0.5);
        let mut audio = vec![0.1f32; 8];
        chain.process(&mut audio, 2);
        chain.apply_volume(&mut audio);
        assert!((audio[0] - 0.05).abs() < 1e-6);
    }
}
