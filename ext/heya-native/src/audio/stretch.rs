//! Waveform similarity overlap-add (WSOLA). Each grain plays at the original
//! pitch. The source clock sets the next grain's nominal start, and a short
//! correlation search aligns the overlap. Both stereo channels share the edit.

use std::collections::VecDeque;

pub fn playback_rate(rate: f64) -> f64 {
    if rate.is_finite() {
        rate.clamp(0.5, 2.0)
    } else {
        1.0
    }
}

#[derive(Debug, Default)]
pub struct Stretch {
    fraction: f64,
    grain: Option<Grain>,
    tail: Option<usize>,
}

#[derive(Debug)]
struct Grain {
    start: usize,
    tail: Option<usize>,
    index: usize,
    hop: usize,
}

impl Stretch {
    /// Limit output by the source clock and reserve lookahead for a live deck.
    pub fn renderable(&self, source_frames: usize, hz: u32, rate: f64, ended: bool) -> usize {
        let reserve = if ended || (rate == 1.0 && self.grain.is_none() && self.tail.is_none()) {
            0
        } else {
            hop(hz) * 2 + search_radius(hz)
        };
        self.until_source_frame(source_frames.saturating_sub(reserve), rate)
    }

    pub fn until_source_frame(&self, distance: usize, rate: f64) -> usize {
        ((distance as f64 - self.fraction) / rate).ceil().max(0.0) as usize
    }

    pub fn next(
        &mut self,
        samples: &VecDeque<f32>,
        offset: usize,
        position: &mut usize,
        channels: usize,
        hz: u32,
        rate: f64,
    ) -> [f32; 2] {
        let source = (offset + *position) / channels;
        let first = offset / channels;
        let end = first + samples.len() / channels;
        let read = |frame: usize| {
            let frame = frame.clamp(first, end - 1) - first;
            let i = frame * channels;
            [samples[i], samples[i + usize::from(channels > 1)]]
        };
        let output = if rate == 1.0 && self.grain.is_none() && self.tail.is_none() {
            read(source)
        } else {
            let grain = self.grain.get_or_insert_with(|| {
                let hop = hop(hz).min(end - first);
                let tail = self.tail;
                let start = if rate == 1.0 || tail.is_none() {
                    source
                } else {
                    let tail = tail.unwrap();
                    let search = search_radius(hz);
                    let last = end - hop;
                    let nominal = source.min(last);
                    let mut best = (f32::NEG_INFINITY, nominal);
                    // Coarse correlation is sufficient for alignment and bounds
                    // the work per grain. Use both channels even out of phase.
                    let step = (hz / 12_000).max(1) as usize;
                    let lo = nominal.saturating_sub(search).max(first);
                    let hi = nominal.saturating_add(search).min(last);
                    let overlap = hop.min(end.saturating_sub(tail));
                    for candidate in (lo..=hi).step_by(step).chain(std::iter::once(nominal)) {
                        let (mut dot, mut aa, mut bb) = (0.0, 0.0, 0.0);
                        for i in (0..overlap).step_by(step * 2) {
                            let [a, b] = read(tail + i);
                            let [c, d] = read(candidate + i);
                            dot += a * c + b * d;
                            aa += a * a + b * b;
                            bb += c * c + d * d;
                        }
                        let correlation = dot / ((aa * bb).sqrt() + 1e-12);
                        let score = correlation
                            - 0.015 * candidate.abs_diff(nominal) as f32 / search as f32;
                        if score > best.0 {
                            best = (score, candidate);
                        }
                    }
                    best.1
                };
                Grain {
                    start,
                    tail,
                    index: 0,
                    hop,
                }
            });
            let mut out = read(grain.start + grain.index);
            if let Some(tail) = grain.tail {
                if tail + grain.index < end {
                    let old = read(tail + grain.index);
                    let blend = grain.index as f32 / grain.hop.saturating_sub(1).max(1) as f32;
                    for (sample, old) in out.iter_mut().zip(old) {
                        *sample = old + (*sample - old) * blend;
                    }
                }
            }
            grain.index += 1;
            if grain.index == grain.hop {
                // At unity, return to bit-for-bit playback once the old
                // grain has blended back into the source clock.
                self.tail = (rate != 1.0 || grain.start + grain.index != source + 1)
                    .then_some(grain.start + grain.hop);
                self.grain = None;
            }
            out
        };
        let advance = self.fraction + rate;
        self.fraction = advance.fract();
        *position = (*position + advance.floor() as usize * channels).min(samples.len());
        output
    }
}

fn hop(hz: u32) -> usize {
    (hz / 80).max(1) as usize
}
fn search_radius(hz: u32) -> usize {
    (hz / 200).max(1) as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stretch_preserves_stereo_pitch_and_advances_source_time() {
        let hz = 48000;
        let samples: VecDeque<_> = (0..hz)
            .flat_map(|i| {
                let tone = (i as f32 * std::f32::consts::TAU * 523.25 / hz as f32).sin();
                [tone, -tone]
            })
            .collect();
        for rate in [0.5, 1.0, 1.25, 2.0] {
            let mut stretch = Stretch::default();
            let mut position = 0;
            let frames = stretch.renderable(hz as usize, hz, rate, true);
            let output: Vec<_> = (0..frames)
                .map(|_| stretch.next(&samples, 0, &mut position, 2, hz, rate))
                .collect();
            assert_eq!(position, samples.len());
            assert_eq!(frames, (hz as f64 / rate).ceil() as usize);
            assert!(output.iter().all(|[l, r]| (l + r).abs() < 1e-6));
            let steady = &output[2000..output.len() - 2000];
            let cycles = steady
                .windows(2)
                .filter(|pair| pair[0][0] <= 0.0 && pair[1][0] > 0.0)
                .count();
            let pitch = cycles as f64 * hz as f64 / steady.len() as f64;
            assert!((pitch - 523.25).abs() < 9.0, "rate {rate}: {pitch} Hz");
        }
    }
}
