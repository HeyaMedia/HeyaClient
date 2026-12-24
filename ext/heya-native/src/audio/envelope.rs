//! Short fades for pause, resume and seek, independent of deck transitions
//! and the volume. Ported from Hibiki's `output/playback_envelope.rs`.

pub const FADE_MS: u64 = 150;
/// For a song's own level that arrives while it plays: slow enough to miss.
pub const LEVEL_FADE_MS: u64 = 1500;

#[derive(Debug, Clone)]
pub struct PlaybackEnvelope {
    gain: f32,
    start: f32,
    target: f32,
    position: u32,
    frames: u32,
}

impl Default for PlaybackEnvelope {
    fn default() -> Self {
        Self::new()
    }
}

impl PlaybackEnvelope {
    pub fn new() -> Self {
        Self {
            gain: 1.0,
            start: 1.0,
            target: 1.0,
            position: 0,
            frames: 0,
        }
    }

    pub fn silence(&mut self) {
        self.set_gain(0.0);
    }

    pub fn fade_in(&mut self, sample_rate: u32) {
        self.fade_to(1.0, sample_rate);
    }

    pub fn fade_out(&mut self, sample_rate: u32) {
        self.fade_to(0.0, sample_rate);
    }

    /// Duplicate controls neither restart nor cut short a fade.
    pub fn fade_to(&mut self, target: f32, sample_rate: u32) {
        self.fade_over(target, sample_rate, FADE_MS);
    }

    pub fn fade_over(&mut self, target: f32, sample_rate: u32, ms: u64) {
        if self.target == target {
            return;
        }
        self.start = self.gain;
        self.target = target;
        self.position = 0;
        self.frames = ((u64::from(sample_rate) * ms / 1000) as u32).max(1);
    }

    pub fn remaining_frames(&self) -> u32 {
        self.frames.saturating_sub(self.position)
    }

    pub fn is_silent(&self) -> bool {
        self.gain == 0.0
    }

    pub fn is_fading_out(&self) -> bool {
        self.target == 0.0 && self.remaining_frames() > 0
    }

    pub fn set_gain(&mut self, gain: f32) {
        self.gain = gain;
        self.start = gain;
        self.target = gain;
        self.position = 0;
        self.frames = 0;
    }

    /// Reads and advances one frame (smoothstep).
    pub fn next_gain(&mut self) -> f32 {
        let gain = self.gain;
        if self.position < self.frames {
            self.position += 1;
            let t = self.position as f64 / self.frames as f64;
            let eased = t * t * (3.0 - 2.0 * t);
            self.gain =
                (self.start as f64 + (self.target as f64 - self.start as f64) * eased) as f32;
            if self.position == self.frames {
                self.gain = self.target;
            }
        }
        gain
    }

    /// Applies the envelope to rendered PCM, one step per interleaved frame.
    pub fn apply(&mut self, samples: &mut [f32], channels: u16) {
        if self.remaining_frames() == 0 {
            if self.gain == 0.0 {
                samples.fill(0.0);
            } else if self.gain != 1.0 {
                for sample in samples {
                    *sample *= self.gain;
                }
            }
            return;
        }
        for frame in samples.chunks_exact_mut(usize::from(channels.max(1))) {
            let gain = self.next_gain();
            for sample in frame {
                *sample *= gain;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fades_are_monotonic_and_independent_of_block_size() {
        for rate in [44100, 48000] {
            let frames = rate as usize * FADE_MS as usize / 1000;
            let mut envelope = PlaybackEnvelope::new();
            envelope.fade_out(rate);
            let mut output = vec![1.0; (frames + 20) * 2];
            for block in output.chunks_mut(34) {
                envelope.apply(block, 2);
            }
            assert_eq!(output[0], 1.0);
            assert!(output.windows(2).all(|w| w[1] <= w[0]));
            assert!(output[frames * 2..].iter().all(|v| *v == 0.0));
            envelope.fade_in(rate);
            let mut output = vec![1.0; (frames + 1) * 2];
            envelope.apply(&mut output, 2);
            assert_eq!(output[0], 0.0);
            assert_eq!(*output.last().unwrap(), 1.0);
        }
    }
}
