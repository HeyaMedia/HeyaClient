//! Display envelopes of a whole file for a waveform seek bar. One pass over
//! the decoded audio with bounded memory: 1024 energy bins whose width
//! doubles as the file goes on. Ported from Hibiki's `audio_engine/waveform.rs`.

use std::path::Path;

use super::decode;

pub const POINTS: usize = 1024;

#[derive(Clone, Copy, Default)]
struct Bin {
    energy: f64,
    frames: u64,
}

impl Bin {
    fn add(&mut self, other: Self) {
        self.energy += other.energy;
        self.frames += other.frames;
    }
}

pub struct Envelope {
    bins: Vec<Bin>,
    pending: Bin,
    width: u64,
}

impl Envelope {
    pub fn new(rate: u32) -> Self {
        Self {
            bins: Vec::with_capacity(POINTS * 2),
            pending: Bin::default(),
            width: (rate as u64 / 20).max(1),
        }
    }

    pub fn push(&mut self, frame: &[f32]) {
        let energy: f64 = frame
            .iter()
            .map(|s| {
                if s.is_finite() {
                    f64::from(*s).powi(2)
                } else {
                    0.0
                }
            })
            .sum();
        self.pending.energy += energy / frame.len().max(1) as f64;
        self.pending.frames += 1;
        if self.pending.frames == self.width {
            self.bins.push(std::mem::take(&mut self.pending));
            if self.bins.len() == POINTS * 2 {
                for index in 0..POINTS {
                    let mut bin = self.bins[index * 2];
                    bin.add(self.bins[index * 2 + 1]);
                    self.bins[index] = bin;
                }
                self.bins.truncate(POINTS);
                self.width *= 2;
            }
        }
    }

    /// Loudness in dB (-96 to 0) at `count` evenly spaced points.
    pub fn finish(mut self, count: usize) -> Vec<f32> {
        if self.pending.frames > 0 {
            self.bins.push(self.pending);
        }
        let frames: u64 = self.bins.iter().map(|b| b.frames).sum();
        if frames == 0 || self.bins.is_empty() {
            return Vec::new();
        }
        let count = count.min(frames as usize).max(1);
        let mut bins = self.bins.into_iter();
        let mut bin = bins.next().unwrap_or_default();
        let mut available = bin.frames;
        (0..count)
            .map(|index| {
                let start = index as u64 * frames / count as u64;
                let end = (index + 1) as u64 * frames / count as u64;
                let mut remaining = end - start;
                let mut energy = 0.0;
                while remaining > 0 {
                    if available == 0 {
                        match bins.next() {
                            Some(next) => {
                                bin = next;
                                available = bin.frames;
                            }
                            None => break,
                        }
                        continue;
                    }
                    let take = available.min(remaining);
                    energy += bin.energy / bin.frames.max(1) as f64 * take as f64;
                    remaining -= take;
                    available -= take;
                }
                let power = energy / (end - start).max(1) as f64;
                if power > 0.0 {
                    (10.0 * power.log10()).clamp(-96.0, 0.0) as f32
                } else {
                    -96.0
                }
            })
            .collect()
    }
}

/// Bar heights from 0.08 to 1 for display: the file's own loudness range
/// (at most 36 dB below its loudest point), so dense and quiet music both
/// show their shape.
pub fn display_levels(levels_db: &[f32]) -> Vec<f32> {
    let hi = levels_db.iter().copied().fold(-96.0_f32, f32::max);
    let lo = levels_db
        .iter()
        .copied()
        .fold(0.0_f32, f32::min)
        .max(hi - 36.0);
    let span = (hi - lo).max(1.0);
    levels_db
        .iter()
        .map(|db| 0.08 + 0.92 * ((db - lo) / span).clamp(0.0, 1.0))
        .collect()
}

/// The waveform of a file: `points` bar heights from 0 to 1.
pub fn analyze(
    path: &Path,
    points: usize,
    is_current: impl Fn() -> bool,
) -> Result<Vec<f32>, String> {
    let mut decoder = decode::probe_file(path)?;
    let mut envelope: Option<Envelope> = None;
    while !decoder.finished {
        if !is_current() {
            return Err("Waveform superseded".into());
        }
        let samples = decode::decode_batch(&mut decoder, 262144)?;
        if samples.is_empty() {
            continue;
        }
        let channels = decoder.channels.max(1) as usize;
        let envelope = envelope.get_or_insert_with(|| Envelope::new(decoder.sample_rate));
        for frame in samples.chunks_exact(channels) {
            envelope.push(frame);
        }
    }
    let levels = envelope
        .ok_or("The file has no audio")?
        .finish(points.clamp(1, POINTS));
    if levels.is_empty() {
        return Err("The file has no audio".into());
    }
    Ok(display_levels(&levels))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelopes_stay_bounded_and_follow_the_level() {
        let mut envelope = Envelope::new(20);
        for index in 0..80000 {
            let amplitude = if index < 40000 { 0.1 } else { 0.5 };
            envelope.push(&[amplitude, -amplitude]);
            assert!(envelope.bins.len() < POINTS * 2);
        }
        let levels = envelope.finish(100);
        assert_eq!(levels.len(), 100);
        assert!((levels[10] - -20.0).abs() < 0.1, "{}", levels[10]);
        assert!((levels[90] - 20.0 * 0.5_f32.log10()).abs() < 0.1);
        let display = display_levels(&levels);
        assert_eq!(display[90], 1.0);
        assert!(display[10] < display[90]);
    }
}
