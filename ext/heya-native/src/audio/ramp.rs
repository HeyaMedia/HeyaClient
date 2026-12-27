//! MixRamp: the next song starts where both together are about as loud as one.
//! No volume curve. Silence at the ends goes, and a song that fades out by
//! itself is left to do so. The server measures how loud a song is over its
//! first and last minute; a song on disk without these values is read here.

use std::sync::Arc;

use ebur128::{EbuR128, Mode};

use super::decode::{DecoderSetup, decode_batch_interruptible, seek_to_ms};

/// Points of a curve in a second, and the most at either end.
const RATE: f32 = 10.0;
const POINTS: usize = 600;
/// Below this a song counts as silent, in LUFS.
const SILENT: f32 = -60.0;
/// So far below their own level both songs meet: about as loud as one.
const MEET: f32 = -6.0;
/// A long quiet end or opening is music and no fade: only this quiet it is shared.
const QUIET: f32 = -17.0;
/// The longest part of one song under the other, in points, and of a fade.
const LONGEST: usize = 120;
const LONGEST_FADE: usize = 200;
/// What both together may be louder than one, in dB.
const OVER: f32 = 1.5;
/// A change quieter than this has a hole, so the next song may come a little earlier.
const HOLE: f32 = -9.0;
const EARLIER: usize = 30;

/// How loud a song is at its ends, in LUFS for each tenth of a second, and
/// what else the server knows of them.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Edges {
    pub opening: Vec<f32>,
    pub ending: Vec<f32>,
    /// The time of the first point of `ending`.
    pub ending_start_ms: u32,
    pub sound_start_ms: Option<u32>,
    pub sound_end_ms: Option<u32>,
    pub fade_out_start_ms: Option<u32>,
}

/// One end of a song, ready for the audio thread: it only reads this.
#[derive(Debug)]
struct Side {
    /// Power against the song's own level, from the loud part to the edge or
    /// from the edge on. Without the silence.
    power: Vec<f32>,
    /// How many of its points may lie under the other song.
    shared: usize,
    /// Where the sound begins or ends, in seconds of the song.
    edge: f32,
}

#[derive(Debug, Clone)]
pub struct Ramp {
    start: Arc<Side>,
    end: Arc<Side>,
}

/// Where the next song starts.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Meeting {
    /// Seconds into the present song.
    pub at: f32,
    /// Seconds into the next one.
    pub from: f32,
    /// Seconds that both sound.
    pub overlap: f32,
}

impl Edges {
    /// The song's own level: a fifth of what is measured is louder.
    pub fn own(&self) -> Option<f32> {
        let mut heard: Vec<f32> = self
            .opening
            .iter()
            .chain(&self.ending)
            .copied()
            .filter(|level| *level > -60.0)
            .collect();
        heard.sort_by(f32::total_cmp);
        heard.get(heard.len() * 4 / 5).copied()
    }

    /// Curves as the server gives them: half a LUFS a step above -70.
    pub fn levels(steps: &[u32]) -> Vec<f32> {
        steps
            .iter()
            .take(POINTS)
            .map(|n| (*n).min(255) as f32 / 2.0 - 70.0)
            .collect()
    }

    /// Reads both ends of a song. `None` when it states no length or breaks off.
    pub fn read(setup: &mut DecoderSetup, stop: impl Fn() -> bool) -> Option<Self> {
        let ms = setup.duration_ms()?;
        let opening = measure(setup, &stop)?;
        // On the same grid of tenths, after the last one that fits whole.
        let from = (ms / 100).saturating_sub(POINTS as u64) * 100;
        seek_to_ms(setup, from).ok()?;
        let ending = measure(setup, &stop)?;
        let from = u32::try_from(from).ok()?;
        Some(Self {
            opening: opening.levels,
            ending: ending.levels,
            ending_start_ms: from,
            sound_start_ms: opening.sound.map(|(first, _)| first),
            sound_end_ms: ending.sound.map(|(_, last)| from + last),
            ..Self::default()
        })
    }
}

/// The loudest that still counts as no sound: -60 dBFS, as on the server.
const NO_SOUND: f32 = 0.001;

struct Measured {
    levels: Vec<f32>,
    /// The first and the last sound, in milliseconds.
    sound: Option<(u32, u32)>,
}

/// A minute from where the decoder stands, or less at the end.
fn measure(setup: &mut DecoderSetup, stop: &impl Fn() -> bool) -> Option<Measured> {
    let mut meter: Option<EbuR128> = None;
    let (mut left, mut levels) = (Vec::new(), Vec::new());
    let mut sound: Option<(u32, u32)> = None;
    while levels.len() < POINTS {
        if stop() {
            return None;
        }
        let batch = decode_batch_interruptible(setup, 32768, stop).ok()?;
        if batch.is_empty() {
            break;
        }
        let (rate, channels) = (setup.sample_rate, u32::from(setup.channels));
        let meter = match &mut meter {
            Some(meter) => meter,
            none => none.insert(EbuR128::new(channels, rate, Mode::M).ok()?),
        };
        left.extend(batch);
        let tenth = (rate / 10 * channels) as usize;
        let whole = left.len() / tenth * tenth;
        for block in left[..whole].chunks_exact(tenth) {
            sound = heard(sound, block, levels.len(), tenth);
            meter.add_frames_f32(block).ok()?;
            levels.push((meter.loudness_window(100).ok()? as f32).max(-70.0));
        }
        left.drain(..whole);
        if setup.finished {
            sound = heard(sound, &left, levels.len(), tenth);
        }
    }
    levels.truncate(POINTS);
    (!setup.aborted && !levels.is_empty()).then_some(Measured { levels, sound })
}

/// The sound so far, with that of the tenth number `at`.
fn heard(before: Option<(u32, u32)>, block: &[f32], at: usize, tenth: usize) -> Option<(u32, u32)> {
    let loud = |v: &f32| v.abs() > NO_SOUND;
    let ms = |i: usize| (at * 100 + i * 100 / tenth) as u32;
    let Some((first, last)) = block
        .iter()
        .position(loud)
        .zip(block.iter().rposition(loud))
    else {
        return before;
    };
    Some((before.map_or(ms(first), |b| b.0), ms(last) + 1))
}

impl Side {
    /// `levels` run from the edge inwards.
    fn new(
        levels: impl Iterator<Item = f32> + Clone,
        edge: impl Fn(usize) -> f32,
        fades: bool,
    ) -> Option<Self> {
        let mut heard: Vec<f32> = levels.clone().filter(|l| *l > SILENT).collect();
        if heard.is_empty() {
            return None;
        }
        heard.sort_by(f32::total_cmp);
        // Its loud parts, so that a long fade or a quiet opening does not lower it.
        let own = heard[(heard.len() - 1) * 4 / 5];
        let floor = (own - 45.0).max(SILENT);
        let silent = levels.clone().take_while(|l| *l <= floor).count();
        let raw: Vec<f32> = levels.skip(silent).map(|l| power(l - own)).collect();
        // Over three tenths, so that a single beat does not count.
        let power: Vec<f32> = (0..raw.len())
            .map(|i| {
                let near = &raw[i.saturating_sub(1)..(i + 2).min(raw.len())];
                near.iter().sum::<f32>() / near.len() as f32
            })
            .collect();
        let below = |db| power.iter().take_while(|p| **p < self::power(db)).count();
        let meet = below(MEET);
        let shared = if fades {
            meet.min(LONGEST_FADE)
        } else if meet <= LONGEST {
            meet
        } else {
            below(QUIET).min(LONGEST)
        };
        Some(Self {
            power,
            shared,
            edge: edge(silent),
        })
    }
}

fn power(db: f32) -> f32 {
    10.0_f32.powf(db / 10.0)
}

impl Ramp {
    /// `None` when either end holds nothing but silence.
    pub fn new(edges: &Edges) -> Option<Self> {
        let count = edges.ending.len();
        let start = Side::new(
            edges.opening.iter().copied(),
            // The curve has steps of a tenth, and a hard edge rings on in it.
            |silent| {
                let curve = silent as f32 / RATE;
                edges
                    .sound_start_ms
                    .map_or(curve, |ms| seconds(ms).max(curve))
            },
            false,
        )?;
        let end = Side::new(
            edges.ending.iter().rev().copied(),
            |silent| {
                let curve = seconds(edges.ending_start_ms) + (count - silent) as f32 / RATE;
                edges
                    .sound_end_ms
                    .map_or(curve, |ms| seconds(ms).min(curve + 1.0 / RATE))
            },
            edges.fade_out_start_ms.is_some(),
        )?;
        Some(Self {
            start: start.into(),
            end: end.into(),
        })
    }
}

fn seconds(ms: u32) -> f32 {
    ms as f32 / 1000.0
}

/// Where `next` starts under `song`. Allocates nothing: the audio thread asks.
pub fn meet(song: &Ramp, next: &Ramp) -> Meeting {
    let (tail, head) = (&song.end.power, &next.start.power);
    let most = tail.len().min(head.len());
    let mut overlap = (song.end.shared + next.start.shared).min(most);
    while overlap > 0 && too_loud(tail, head, overlap) {
        overlap -= 1;
    }
    // Two quiet edges can leave a hole between the songs.
    let mut quietest = dip(tail, head, overlap);
    let first = overlap;
    for earlier in first + 1..=(first + EARLIER).min(most) {
        if quietest >= power(HOLE) || too_loud(tail, head, earlier) {
            break;
        }
        let now = dip(tail, head, earlier);
        if now > quietest * 1.25 {
            (overlap, quietest) = (earlier, now);
        }
    }
    let overlap = overlap as f32 / RATE;
    Meeting {
        at: (song.end.edge - overlap).max(0.0),
        from: next.start.edge,
        overlap,
    }
}

/// The powers of both songs through an overlap: `tail` runs backwards.
fn both<'a>(
    tail: &'a [f32],
    head: &'a [f32],
    overlap: usize,
) -> impl Iterator<Item = (f32, f32)> + 'a {
    tail[..overlap]
        .iter()
        .rev()
        .copied()
        .zip(head.iter().copied())
}

fn too_loud(tail: &[f32], head: &[f32], overlap: usize) -> bool {
    let (over, counts) = (power(OVER), power(-13.0));
    both(tail, head, overlap).any(|(a, b)| a + b > over && a > counts && b > counts)
}

/// The quietest moment of the change.
fn dip(tail: &[f32], head: &[f32], overlap: usize) -> f32 {
    let before = tail.get(overlap).copied().unwrap_or(1.0);
    let after = head.get(overlap).copied().unwrap_or(1.0);
    both(tail, head, overlap)
        .map(|(a, b)| a + b)
        .fold(before.min(after), f32::min)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ramp(opening: &[f32], ending: &[f32]) -> Ramp {
        let fill = |edge: &[f32], end: bool| {
            let loud = vec![-10.0; 600 - edge.len()];
            if end {
                [&loud, edge].concat()
            } else {
                [edge, &loud].concat()
            }
        };
        Ramp::new(&Edges {
            opening: fill(opening, false),
            ending: fill(ending, true),
            ending_start_ms: 180_000,
            ..Edges::default()
        })
        .unwrap()
    }

    fn slope(from: f32, to: f32, points: usize) -> Vec<f32> {
        (0..points)
            .map(|i| from + (to - from) * i as f32 / (points - 1) as f32)
            .collect()
    }

    #[test]
    fn songs_with_hard_ends_follow_without_a_gap() {
        let silent = vec![-70.0; 25];
        let meeting = meet(&ramp(&[], &silent), &ramp(&silent[..10], &[]));
        assert_eq!(
            meeting,
            Meeting {
                at: 237.5,
                from: 1.0,
                overlap: 0.0
            }
        );
    }

    #[test]
    fn a_song_fades_under_the_next_one() {
        // Eight seconds down to -40 LUFS: 6 dB are gone after a fifth of them.
        let fade = ramp(&[], &slope(-10.0, -40.0, 80));
        let meeting = meet(&fade, &ramp(&[], &[]));
        assert!((5.5..=6.5).contains(&meeting.overlap), "{meeting:?}");
        assert!((meeting.at + meeting.overlap - 240.0).abs() < 0.01);
        // A next song that rises as well meets it halfway.
        let rising = meet(&fade, &ramp(&slope(-40.0, -10.0, 80), &[]));
        assert!(rising.overlap > meeting.overlap + 3.0, "{rising:?}");
    }

    #[test]
    fn a_long_quiet_ending_is_heard_out() {
        let piano = ramp(&[], &vec![-20.0; 300]);
        assert_eq!(meet(&piano, &ramp(&[], &[])).overlap, 0.0);
    }

    #[test]
    fn silence_has_no_ramp_and_the_servers_edges_count() {
        assert!(
            Ramp::new(&Edges {
                opening: vec![-70.0; 9],
                ending: vec![-70.0; 9],
                ..Edges::default()
            })
            .is_none()
        );
        let loud = Edges {
            opening: Edges::levels(&[120; 30]),
            ending: Edges::levels(&[120; 30]),
            sound_start_ms: Some(40),
            sound_end_ms: Some(2960),
            ..Edges::default()
        };
        let ramp = Ramp::new(&loud).unwrap();
        assert_eq!(
            meet(&ramp, &ramp),
            Meeting {
                at: 2.96,
                from: 0.04,
                overlap: 0.0
            }
        );
    }
}
