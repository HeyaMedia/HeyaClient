//! Band-limited stereo conversion from the fixed mixer clock to a device clock.
//! The stream owner prepares the filter table and buffers before playback.

const TAPS: usize = 48;
const PHASES: usize = 128;
const HISTORY: usize = TAPS - 1;

pub struct DeviceRate {
    source: u64,
    target: u64,
    phase: u64,
    filter: Box<[[f32; TAPS]]>,
    input: Vec<f32>,
    available: usize,
}

impl DeviceRate {
    pub fn new(source: u32, target: u32, max_output_frames: usize) -> Self {
        let cutoff = (f64::from(target) / f64::from(source)).min(1.0) * 0.94;
        let filter = (0..PHASES)
            .map(|phase| {
                let fraction = phase as f64 / PHASES as f64;
                let mut taps = std::array::from_fn(|i| {
                    let x = i as f64 - (TAPS / 2) as f64 - fraction;
                    let angle = std::f64::consts::PI * x;
                    let sinc = if x == 0.0 {
                        cutoff
                    } else {
                        (angle * cutoff).sin() / angle
                    };
                    let window = 0.5 + 0.5 * (angle / (TAPS / 2) as f64).cos();
                    (sinc * window) as f32
                });
                let sum = taps.iter().sum::<f32>();
                taps.iter_mut().for_each(|tap| *tap /= sum);
                taps
            })
            .collect();
        let maximum = (max_output_frames as u64 * u64::from(source)).div_ceil(u64::from(target));
        Self {
            source: u64::from(source),
            target: u64::from(target),
            phase: 0,
            filter,
            input: vec![0.0; (HISTORY + maximum as usize + 1) * 2],
            available: 0,
        }
    }

    pub fn render(&mut self, pcm: &mut [f32], mut read: impl FnMut(&mut [f32])) {
        let frames = (pcm.len() / 2) as u64;
        if frames == 0 {
            return;
        }
        let next_phase = self.phase + frames * self.source;
        let consumed = (next_phase / self.target) as usize;
        let last = ((next_phase - self.source) / self.target) as usize;
        let needed = consumed.max(last + 1).max(self.available);
        if needed > self.available {
            read(&mut self.input[(HISTORY + self.available) * 2..(HISTORY + needed) * 2]);
        }
        for frame in pcm.chunks_exact_mut(2) {
            let start = (self.phase / self.target) as usize;
            let phase = ((self.phase % self.target) * PHASES as u64 / self.target) as usize;
            let source = &self.input[start * 2..(start + TAPS) * 2];
            let (mut l, mut r) = (0.0, 0.0);
            for (sample, tap) in source.chunks_exact(2).zip(&self.filter[phase]) {
                l += sample[0] * tap;
                r += sample[1] * tap;
            }
            frame.copy_from_slice(&[l, r]);
            self.phase += self.source;
        }
        self.input
            .copy_within(consumed * 2..(HISTORY + needed) * 2, 0);
        self.available = needed - consumed;
        self.phase %= self.target;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_rate_preserves_channels_and_phase_across_callbacks() {
        fn render(from: u32, to: u32, chunk: usize, input: &mut usize) -> Vec<f32> {
            let mut adapter = DeviceRate::new(from, to, chunk);
            let mut output = vec![0.0; to as usize * 2];
            for buffer in output.chunks_mut(chunk * 2) {
                adapter.render(buffer, |pcm| {
                    for frame in pcm.chunks_exact_mut(2) {
                        let tone =
                            (*input as f32 * std::f32::consts::TAU * 997.0 / from as f32).sin();
                        *input += 1;
                        frame.copy_from_slice(&[tone, -tone]);
                    }
                });
            }
            output
        }
        let mut cursor = 0;
        let first = render(48000, 44100, 113, &mut cursor);
        assert_eq!(first, render(48000, 44100, 512, &mut 0));
        assert_eq!(cursor, 48000);
        let second = render(48000, 96000, 81, &mut cursor);
        assert_eq!(cursor, 96000);
        let steady = &second[200..];
        assert!(steady.chunks_exact(2).all(|s| (s[0] + s[1]).abs() < 1e-6));
        assert!(
            steady
                .chunks_exact(2)
                .map(|s| s[0].abs())
                .fold(0.0, f32::max)
                > 0.98
        );
    }
}
