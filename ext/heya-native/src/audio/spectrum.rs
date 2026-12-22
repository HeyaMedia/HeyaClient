//! Visualizer data: the render callback copies its output into reusable
//! mailboxes ([`VisSender`]); a reader ([`Visualizer`]) keeps the newest
//! 2048 mono samples, runs a Hann-windowed FFT and maps it to bands.
//! Ported from Hibiki's `audio_engine/visualizer/`, with the band mapping
//! and smoothing the TSX bars and the GPU view read.

use std::{
    collections::VecDeque,
    f32::consts::PI,
    sync::Arc,
    time::{Duration, Instant},
};

use crossbeam_channel::{Receiver, Sender, bounded};
use realfft::{RealFftPlanner, RealToComplex, num_complex::Complex};

use super::AudioLevels;

pub const FFT_SIZE: usize = 2048;
/// The bands' range in hertz.
pub const LOW_HZ: f32 = 40.0;
pub const HIGH_HZ: f32 = 16000.0;
pub const NUM_BINS: usize = FFT_SIZE / 2 + 1;
const MAILBOX_SAMPLES: usize = 4096;
/// Interleaved samples kept for readers of raw PCM (the MilkDrop view).
const HISTORY: usize = 16384;
const MAILBOXES: usize = 16;

/// The callback's side: copies into spare buffers, never allocates.
pub struct VisSender {
    ready: Sender<Vec<f32>>,
    spare: Receiver<Vec<f32>>,
    recycle: Sender<Vec<f32>>,
}

pub struct VisReceiver {
    ready: Receiver<Vec<f32>>,
    recycle: Sender<Vec<f32>>,
}

pub fn channel() -> (VisSender, VisReceiver) {
    let (ready_tx, ready) = bounded(MAILBOXES);
    let (recycle, spare) = bounded(MAILBOXES);
    for _ in 0..MAILBOXES {
        let _ = recycle.try_send(Vec::with_capacity(MAILBOX_SAMPLES));
    }
    (
        VisSender {
            ready: ready_tx,
            spare,
            recycle: recycle.clone(),
        },
        VisReceiver { ready, recycle },
    )
}

impl VisSender {
    pub fn send(&self, data: &[f32]) {
        let Ok(mut buffer) = self.spare.try_recv() else {
            return;
        };
        buffer.clear();
        buffer.extend_from_slice(&data[data.len().saturating_sub(MAILBOX_SAMPLES)..]);
        if let Err(error) = self.ready.try_send(buffer) {
            let _ = self.recycle.try_send(error.into_inner());
        }
    }
}

/// A Hann window and realfft, giving magnitudes in dB.
pub struct FftProcessor {
    window: Vec<f32>,
    windowed: Vec<f32>,
    fft: Arc<dyn RealToComplex<f32>>,
    spectrum: Vec<Complex<f32>>,
    scratch: Vec<Complex<f32>>,
}

impl Default for FftProcessor {
    fn default() -> Self {
        Self::new()
    }
}

impl FftProcessor {
    pub fn new() -> Self {
        let fft = RealFftPlanner::<f32>::new().plan_fft_forward(FFT_SIZE);
        Self {
            window: (0..FFT_SIZE)
                .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
                .collect(),
            windowed: vec![0.0; FFT_SIZE],
            spectrum: fft.make_output_vec(),
            scratch: fft.make_scratch_vec(),
            fft,
        }
    }

    pub fn compute_into(&mut self, samples: &[f32], bins: &mut [f32; NUM_BINS]) {
        if samples.len() < FFT_SIZE {
            bins.fill(-100.0);
            return;
        }
        for ((out, sample), weight) in self.windowed.iter_mut().zip(samples).zip(&self.window) {
            *out = sample * weight;
        }
        if self
            .fft
            .process_with_scratch(&mut self.windowed, &mut self.spectrum, &mut self.scratch)
            .is_err()
        {
            bins.fill(-100.0);
            return;
        }
        let scale = 2.0 / FFT_SIZE as f32;
        for (bin, c) in bins.iter_mut().zip(&self.spectrum) {
            let magnitude = c.norm() * scale;
            *bin = if magnitude > 1e-10 {
                20.0 * magnitude.log10()
            } else {
                -100.0
            };
        }
    }
}

/// The reader's side: the newest window, its spectrum and smoothed bands.
pub struct Visualizer {
    receiver: VisReceiver,
    ring: [f32; FFT_SIZE],
    window: Vec<f32>,
    bins: [f32; NUM_BINS],
    cursor: usize,
    filled: usize,
    channels: usize,
    sample_rate: u32,
    fft: FftProcessor,
    bands: Vec<f32>,
    last_input: Option<Instant>,
    last_pull: Option<Instant>,
    history: VecDeque<f32>,
    written: u64,
}

impl Visualizer {
    pub fn new(receiver: VisReceiver, channels: u16, sample_rate: u32) -> Self {
        Self {
            receiver,
            ring: [0.0; FFT_SIZE],
            window: vec![0.0; FFT_SIZE],
            bins: [-100.0; NUM_BINS],
            cursor: 0,
            filled: 0,
            channels: channels.max(1) as usize,
            sample_rate: sample_rate.max(1),
            fft: FftProcessor::new(),
            bands: Vec::new(),
            last_input: None,
            last_pull: None,
            history: VecDeque::with_capacity(HISTORY),
            written: 0,
        }
    }

    /// Takes what the callback sent since the last call.
    fn drain(&mut self) -> bool {
        let mut any = false;
        while let Ok(buffer) = self.receiver.ready.try_recv() {
            for frame in buffer.chunks_exact(self.channels) {
                self.ring[self.cursor] = frame.iter().sum::<f32>() / self.channels as f32;
                self.cursor = (self.cursor + 1) % FFT_SIZE;
                self.filled = (self.filled + 1).min(FFT_SIZE);
            }
            let overflow = (self.history.len() + buffer.len()).saturating_sub(HISTORY);
            self.history.drain(..overflow.min(self.history.len()));
            self.history.extend(buffer.iter().copied());
            self.written += buffer.len() as u64;
            let _ = self.receiver.recycle.try_send(buffer);
            any = true;
        }
        if any {
            self.last_input = Some(Instant::now());
        }
        any
    }

    /// Whether audio arrived recently (it plays).
    fn live(&self) -> bool {
        self.last_input
            .is_some_and(|t| t.elapsed() < Duration::from_millis(150))
    }

    fn compute(&mut self) {
        let tail = FFT_SIZE - self.cursor;
        self.window[..tail].copy_from_slice(&self.ring[self.cursor..]);
        self.window[tail..].copy_from_slice(&self.ring[..self.cursor]);
        self.fft.compute_into(&self.window, &mut self.bins);
    }

    /// `count` bands from 40 Hz to 16 kHz, log spaced, 0 to 1, rising fast
    /// and falling slowly. They fall to 0 when the audio stops.
    pub fn bands(&mut self, count: usize) -> Vec<f32> {
        let count = count.clamp(1, 512);
        self.drain();
        let now = Instant::now();
        let dt = self
            .last_pull
            .map_or(1.0 / 60.0, |t| now.duration_since(t).as_secs_f32())
            .clamp(0.001, 0.5);
        self.last_pull = Some(now);
        if self.bands.len() != count {
            self.bands = vec![0.0; count];
        }
        let live = self.live() && self.filled >= FFT_SIZE;
        if live {
            self.compute();
        }
        let bin_hz = self.sample_rate as f32 / FFT_SIZE as f32;
        let (low, high) = (LOW_HZ, HIGH_HZ.min(self.sample_rate as f32 / 2.0));
        let attack = 1.0 - (-dt / 0.03).exp();
        let release = 1.0 - (-dt / 0.25).exp();
        for (i, band) in self.bands.iter_mut().enumerate() {
            let target = if live {
                let f0 = low * (high / low).powf(i as f32 / count as f32);
                let f1 = low * (high / low).powf((i + 1) as f32 / count as f32);
                let b0 = ((f0 / bin_hz).floor() as usize).clamp(1, NUM_BINS - 1);
                let b1 = ((f1 / bin_hz).ceil() as usize).clamp(b0 + 1, NUM_BINS);
                let db = self.bins[b0..b1].iter().copied().fold(-100.0_f32, f32::max);
                // Music falls off toward the treble: lift it 3 dB per octave above 500 Hz.
                let tilted = db + (3.0 * ((f0 * f1).sqrt() / 500.0).log2()).max(0.0);
                ((tilted + 72.0) / 66.0).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let alpha = if target > *band { attack } else { release };
            *band += (target - *band) * alpha;
        }
        self.bands.clone()
    }

    /// The interleaved samples written since `cursor`, which moves to the
    /// newest; at most the kept history.
    pub fn pcm_since(&mut self, cursor: &mut u64) -> Vec<f32> {
        self.drain();
        let fresh = (self.written.saturating_sub(*cursor) as usize).min(self.history.len());
        *cursor = self.written;
        self.history
            .range(self.history.len() - fresh..)
            .copied()
            .collect()
    }

    /// RMS and peaks over the latest 20 ms of interleaved audio.
    pub fn levels(&mut self) -> AudioLevels {
        self.drain();
        let frames = (self.sample_rate as usize / 50).min(self.history.len() / self.channels);
        if !self.live() || frames == 0 {
            return AudioLevels::default();
        }

        let start = self.history.len() - frames * self.channels;
        let channel = |index| {
            let mut squares = 0.0;
            let mut peak: f64 = 0.0;
            for &sample in self.history.range(start + index..).step_by(self.channels) {
                let sample = f64::from(sample);
                squares += sample * sample;
                peak = peak.max(sample.abs());
            }
            ((squares / frames as f64).sqrt().min(1.0), peak.min(1.0))
        };
        let (left_rms, left_peak) = channel(0);
        let (right_rms, right_peak) = channel(usize::from(self.channels > 1));
        AudioLevels {
            left_rms,
            right_rms,
            left_peak,
            right_peak,
        }
    }

    /// The newest `points` mono samples (-1 to 1), evenly picked from the
    /// last 2048; silence when the audio stopped.
    pub fn wave(&mut self, points: usize) -> Vec<f32> {
        let points = points.clamp(2, FFT_SIZE);
        self.drain();
        if !self.live() {
            return vec![0.0; points];
        }
        (0..points)
            .map(|i| {
                let offset = i * FFT_SIZE / points;
                self.ring[(self.cursor + offset) % FFT_SIZE].clamp(-1.0, 1.0)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tone_peaks_in_its_band_and_silence_falls_to_zero() {
        let (sender, receiver) = channel();
        let mut vis = Visualizer::new(receiver, 2, 48000);
        let tone: Vec<f32> = (0..4096)
            .flat_map(|n| {
                let s = (2.0 * PI * 1000.0 * n as f32 / 48000.0).sin() * 0.5;
                [s, s]
            })
            .collect();
        for chunk in tone.chunks(2048) {
            sender.send(chunk);
        }
        let mut bands = Vec::new();
        for _ in 0..30 {
            bands = vis.bands(32);
            for chunk in tone.chunks(2048) {
                sender.send(chunk);
            }
        }
        let peak = bands
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap()
            .0;
        let expected = ((1000.0 / LOW_HZ).ln() / (HIGH_HZ / LOW_HZ).ln() * 32.0) as usize;
        assert!(
            (peak as i32 - expected as i32).abs() <= 1,
            "peak {peak}, expected {expected}"
        );
        assert!(bands[peak] > 0.5);
        assert!(vis.wave(64).iter().any(|s| s.abs() > 0.1));
        // The release is timed: about a second of display frames.
        for _ in 0..50 {
            std::thread::sleep(Duration::from_millis(20));
            bands = vis.bands(32);
        }
        assert!(bands.iter().all(|b| *b < 0.05));
        assert!(vis.wave(8).iter().all(|s| *s == 0.0));
    }

    #[test]
    fn recent_levels_keep_channels_separate_and_clear_when_stale() {
        let (sender, receiver) = channel();
        let mut vis = Visualizer::new(receiver, 2, 48000);
        let samples: Vec<_> = (0..960)
            .flat_map(|frame| [if frame % 2 == 0 { -0.5 } else { 0.5 }, 0.0])
            .collect();
        sender.send(&samples);
        // MilkDrop can consume the mailbox first. Its PCM stays available for metering.
        let mut cursor = 0;
        assert_eq!(vis.pcm_since(&mut cursor), samples);
        assert_eq!(
            vis.levels(),
            AudioLevels {
                left_rms: 0.5,
                left_peak: 0.5,
                ..AudioLevels::default()
            }
        );
        vis.last_input = None;
        assert_eq!(vis.levels(), AudioLevels::default());
    }

    #[test]
    fn the_fft_of_a_sine_peaks_at_its_bin() {
        let samples: Vec<f32> = (0..FFT_SIZE)
            .map(|i| (2.0 * PI * 1000.0 * i as f32 / 44100.0).sin())
            .collect();
        let mut bins = [0.0; NUM_BINS];
        FftProcessor::new().compute_into(&samples, &mut bins);
        let peak = bins
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .unwrap()
            .0;
        assert!((peak as i32 - 46).abs() <= 2);
    }
}
