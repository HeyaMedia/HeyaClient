//! DJ mixing: finds the beats at both ends of a song and lays the next song's
//! beats on those of the present one.
//!
//! Beat This! (JKU Linz, MIT) says how much each 20 ms look like a beat. One line
//! is laid through all of it, so a break without drums does not bend it. A song
//! without a steady beat gives none, and MixRamp takes over.

use std::collections::HashMap;
use std::sync::Arc;

use beat_this::{BeatThis, Model, Tensor};
use rten::{NodeId, RunOptions, ThreadPool, ValueView};

use super::decode::{self, DecoderSetup};
use super::ramp::Edges;

const MEL: &[u8] = include_bytes!("../../models/mel.model");
const BEATS: &[u8] = include_bytes!("../../models/beats.model");
/// Cores for the model, which works beside the music and everything else.
const CORES: usize = 2;
/// The model's memory grows with the square of this: 15 seconds instead of 30.
const PIECE: usize = 750;
/// What is thrown away on both sides of a piece.
const BORDER: usize = 50;
/// Seconds that are searched at each end.
const WINDOW: f64 = 75.0;
/// At most this much faster or slower.
const MOST: f64 = 0.06;

/// Frames of the model in a second.
const FPS: f64 = 50.0;

#[derive(Debug, Clone, Copy)]
struct Grid {
    /// Seconds between two beats.
    beat: f64,
    /// The first beat of a bar, in seconds from the start of the song.
    first: f64,
    /// How sure the model is on the line, 0 to 1.
    on: f32,
    /// How clearly one of four beats is the first, 0 to 1.
    bar: f32,
    /// How far the line of the first half misses the second half, and the other way, in seconds.
    drift: f64,
    /// How much more begins on the line than anywhere: 1 is no more.
    hits: f64,
}

fn sure(logit: f32) -> f32 {
    1.0 / (1.0 + (-logit).exp())
}

/// The strongest value within 20 ms, so that a line between two frames loses nothing.
fn at(p: &[f32], t: f64) -> f32 {
    let i = (t * FPS).floor();
    if i < 0.0 {
        return 0.0;
    }
    let i = i as usize;
    p.get(i)
        .copied()
        .unwrap_or(0.0)
        .max(p.get(i + 1).copied().unwrap_or(0.0))
}

fn mean(p: &[f32], beat: f64, phase: f64) -> f32 {
    let (mut sum, mut n, mut t) = (0.0, 0u32, phase);
    let end = p.len() as f64 / FPS;
    while t < end {
        sum += at(p, t);
        n += 1;
        t += beat;
    }
    sum / n.max(1) as f32
}

/// The best line whose beat lies between `from` and `to` seconds.
fn line(p: &[f32], from: f64, to: f64) -> (f64, f64, f32) {
    let seconds = p.len() as f64 / FPS;
    let mut best = (from, 0.0, -1.0f32);
    let mut beat = from;
    while beat <= to {
        let mut phase = 0.0;
        while phase < beat {
            let m = mean(p, beat, phase);
            if m > best.2 {
                best = (beat, phase, m);
            }
            phase += 0.01;
        }
        // A step moves the last beat by 10 ms.
        beat += 0.01 * beat / seconds;
    }
    best
}

/// Sound that begins, low and high: how much louder it gets, in steps of 1 ms.
fn rises(mono: &[f32], hz: u32) -> Vec<f32> {
    let k = 1.0 - (-std::f32::consts::TAU * 180.0 / hz as f32).exp();
    let (mut a, mut b) = (0.0f32, 0.0f32);
    let count = (mono.len() as u64 * 1000 / u64::from(hz)) as usize;
    let place = |ms: usize| (ms as u64 * u64::from(hz) / 1000) as usize;
    let mut levels = [Vec::with_capacity(count), Vec::with_capacity(count)];
    for ms in 0..count {
        let part = &mono[place(ms)..place(ms + 1)];
        let (mut low, mut high) = (0.0, 0.0);
        for x in part {
            a += (x - a) * k;
            b += (a - b) * k;
            low += b * b;
            high += (x - a) * (x - a);
        }
        for (level, sum) in levels.iter_mut().zip([low, high]) {
            level.push((sum / part.len() as f32 + 1e-6).ln());
        }
    }
    // Five steps after a moment against the ten before it, so the moment is the start of the hit.
    let mut up = vec![0.0; count];
    for level in &levels {
        let mut sums = vec![0.0f64; count + 1];
        for (i, l) in level.iter().enumerate() {
            sums[i + 1] = sums[i] + f64::from(*l);
        }
        for i in 10..count.saturating_sub(5) {
            let (after, before) = (
                (sums[i + 5] - sums[i]) / 5.0,
                (sums[i] - sums[i - 10]) / 10.0,
            );
            up[i] += (after - before).clamp(0.0, 3.0) as f32;
        }
    }
    up
}

/// How much begins on the line, against how much begins anywhere.
fn pile(up: &[f32], beat: f64, phase: f64) -> f32 {
    let (mut sum, mut n, mut t) = (0.0, 0u32, phase * 1000.0);
    while t < 0.0 {
        t += beat * 1000.0;
    }
    while (t as usize) + 1 < up.len() {
        sum += up[t.round() as usize];
        n += 1;
        t += beat * 1000.0;
    }
    sum / n.max(1) as f32
}

/// `beat` and `down` are the model's logits for `mono`, which starts at `start` in the song.
fn grid(beat: &[f32], down: &[f32], mono: &[f32], hz: u32, start: f64) -> Option<Grid> {
    let p: Vec<f32> = beat.iter().map(|x| sure(*x)).collect();
    let d: Vec<f32> = down.iter().map(|x| sure(*x)).collect();
    if (p.len() as f64) < 20.0 * FPS {
        return None;
    }
    // 80 to 160 beats a minute: slower and faster music is counted double or half.
    let (mut length, mut phase, _) = line(&p, 60.0 / 160.0, 60.0 / 80.0);
    // The line may skip every other beat, or have one too many.
    let between = mean(&p, length, phase + length / 2.0);
    if between > 0.75 * mean(&p, length, phase) && length > 60.0 / 100.0 {
        length /= 2.0;
        phase %= length;
    }
    // The sound itself says where a beat begins, finer than the model's 20 ms: all beats are laid
    // on each other, and the right line is where their hits pile up.
    let up = rises(mono, hz);
    let seconds = p.len() as f64 / FPS;
    let middle = seconds / 2.0;
    // The middle beat stays in its place while the length changes.
    let mark = phase + ((middle - phase) / length).round() * length;
    let mut best = (-1.0f32, length, mark);
    for l in -30..=30 {
        // The outermost beats move by up to 30 ms.
        let beat = length * (1.0 + f64::from(l) * 0.001 / middle);
        for m in -45..=45 {
            let mark = mark + f64::from(m) * 0.001;
            let v = pile(&up, beat, mark - (mark / beat).floor() * beat);
            if v > best.0 {
                best = (v, beat, mark);
            }
        }
    }
    let (top, beat, mark) = best;
    let around = up.iter().sum::<f32>() / up.len() as f32;
    let hits = f64::from(top / around.max(1e-6));
    let (length, phase) = (beat, mark - (mark / beat).floor() * beat);
    let half = p.len() / 2;
    let miss = |part: &[f32], from: f64| {
        let (mut best, mut shift) = (-1.0f32, 0.0);
        for s in -8..=8 {
            let s = f64::from(s) * 0.01;
            let first = (phase - from + s).rem_euclid(length);
            let m = mean(part, length, first);
            if m > best {
                (best, shift) = (m, s);
            }
        }
        shift
    };
    let drift = (miss(&p[..half], 0.0) - miss(&p[half..], half as f64 / FPS)).abs();
    let votes: Vec<f32> = (0..4)
        .map(|i| {
            mean(
                &d,
                length * 4.0,
                phase.rem_euclid(length) + f64::from(i) * length,
            )
        })
        .collect();
    let one = (0..4).max_by(|a, b| votes[*a].total_cmp(&votes[*b]))?;
    let others = (0..4)
        .filter(|i| *i != one)
        .map(|i| votes[i])
        .fold(0.0, f32::max);
    let phase = phase.rem_euclid(length);
    Some(Grid {
        beat: length,
        first: start + phase + one as f64 * length,
        on: mean(&p, length, phase),
        bar: votes[one] - others,
        drift,
        hits,
    })
}

/// One of the two networks, on few cores and in short pieces.
struct Net {
    model: rten::Model,
    input: NodeId,
    outputs: Vec<(NodeId, String)>,
    pool: Arc<ThreadPool>,
    piece: usize,
}

impl Net {
    fn new(data: &'static [u8], pool: Arc<ThreadPool>, piece: usize) -> anyhow::Result<Self> {
        let model = rten::Model::load_static_slice(data)?;
        let input = *model
            .input_ids()
            .first()
            .ok_or_else(|| anyhow::anyhow!("no input"))?;
        let outputs = model
            .output_ids()
            .iter()
            .filter_map(|&id| Some((id, model.node_info(id)?.name()?.to_string())))
            .collect();
        Ok(Self {
            model,
            input,
            outputs,
            pool,
            piece,
        })
    }

    fn once(&self, shape: &[usize], data: &[f32]) -> anyhow::Result<HashMap<String, Tensor>> {
        let view = ValueView::from_shape(shape, data)?;
        let ids: Vec<NodeId> = self.outputs.iter().map(|o| o.0).collect();
        let options = RunOptions::default().with_thread_pool(Some(self.pool.clone()));
        let values = self
            .model
            .run(vec![(self.input, view.into())], &ids, Some(options))?;
        let mut out = HashMap::new();
        for ((_, name), value) in self.outputs.iter().zip(values) {
            let tensor = value
                .into_tensor::<f32>()
                .ok_or_else(|| anyhow::anyhow!("not a number"))?;
            let shape = rten_tensor::Layout::shape(&tensor).to_vec();
            out.insert(
                name.clone(),
                Tensor {
                    shape,
                    data: tensor.into_data(),
                },
            );
        }
        Ok(out)
    }
}

impl Model for Net {
    fn run(&mut self, inputs: &[(&str, &Tensor)]) -> anyhow::Result<HashMap<String, Tensor>> {
        let whole = inputs[0].1;
        if self.piece == 0 || whole.shape[1] <= self.piece {
            return self.once(&whole.shape, &whole.data);
        }
        let (frames, mels) = (whole.shape[1], whole.shape[2]);
        let mut out: HashMap<String, Tensor> = HashMap::new();
        let mut at = 0;
        loop {
            let from = at.min(frames - self.piece);
            let part = &whole.data[from * mels..(from + self.piece) * mels];
            for (name, t) in self.once(&[1, self.piece, mels], part)? {
                let all = out.entry(name).or_insert_with(|| Tensor {
                    shape: vec![1, frames],
                    data: vec![0.0; frames],
                });
                let first = if from == 0 { 0 } else { from + BORDER };
                all.data[first..from + self.piece].copy_from_slice(&t.data[first - from..]);
            }
            if from + self.piece >= frames {
                return Ok(out);
            }
            at += self.piece - 2 * BORDER;
        }
    }
}

/// Finds beats. Made when the first song is looked at, about 25 ms.
pub struct Finder(BeatThis<Net>);

impl Finder {
    pub fn new() -> Option<Self> {
        let pool = Arc::new(ThreadPool::with_num_threads(CORES));
        let mel = Net::new(MEL, pool.clone(), 0).ok()?;
        let beats = Net::new(BEATS, pool, PIECE).ok()?;
        Some(Self(BeatThis::from_models(mel, beats)))
    }

    /// Both ends of a song on this device. None when `stop` says so.
    pub fn read(&mut self, setup: &mut DecoderSetup, stop: impl Fn() -> bool) -> Option<Beats> {
        let length = setup.duration_ms()? as f64 / 1000.0;
        // Shorter songs have no room for a beginning, a mix and an end.
        if length < 90.0 {
            return Some(Beats::default());
        }
        let edges = Edges::read(setup, &stop)?;
        let own = edges.own()?;
        let loud = |l: &f32| *l > own - 9.0;
        let place = |i: usize| i as f64 / 10.0;
        let from = place(edges.opening.iter().position(loud)?);
        let to = f64::from(edges.ending_start_ms) / 1000.0
            + place(edges.ending.iter().rposition(loud)? + 1);
        let start = self.end(setup, 0.0, (from, f64::MAX), &stop);
        let end = self.end(
            setup,
            ((length - WINDOW) * 10.0).floor() / 10.0,
            (0.0, to),
            &stop,
        );
        (!stop()).then(|| Beats {
            start: start.map(Arc::new),
            end: end.map(Arc::new),
        })
    }

    fn end(
        &mut self,
        setup: &mut DecoderSetup,
        from: f64,
        loud: (f64, f64),
        stop: &impl Fn() -> bool,
    ) -> Option<End> {
        decode::seek_to_ms(setup, (from * 1000.0).round() as u64).ok()?;
        let hz = setup.sample_rate;
        let mut mono = Vec::new();
        while mono.len() < (f64::from(hz) * WINDOW) as usize {
            let batch = decode::decode_batch_interruptible(setup, 65536, stop).ok()?;
            if batch.is_empty() {
                break;
            }
            let channels = usize::from(setup.channels);
            mono.extend(
                batch
                    .chunks_exact(channels)
                    .map(|f| f.iter().sum::<f32>() / channels as f32),
            );
        }
        if stop() || setup.sample_rate != hz {
            return None;
        }
        let found = self.0.analyze_audio(&mono, hz).ok()?;
        let grid = grid(&found.beat_logits, &found.downbeat_logits, &mono, hz, from)?;
        grid.steady().then(|| End {
            counts: Count::both(grid.beat, bars(&grid, &mono, hz, from)),
            key: Key::of(&mono, hz),
            from: loud.0,
            to: loud.1,
        })
    }
}

/// What mixing needs to know of a song's ends. An end without a steady beat is none.
#[derive(Debug, Clone, Default)]
pub struct Beats {
    start: Option<Arc<End>>,
    end: Option<Arc<End>>,
}

#[derive(Debug)]
struct End {
    /// Its beats, and the same counted half as fast: 160 can follow 80.
    counts: [Count; 2],
    key: Option<Key>,
    /// The first and the last moment that is loud enough for a mix.
    from: f64,
    to: f64,
}

#[derive(Debug)]
struct Count {
    /// Seconds between two beats.
    beat: f64,
    bars: Vec<Bar>,
}

impl Count {
    fn both(beat: f64, bars: Vec<Bar>) -> [Self; 2] {
        // Of each two bars, the one where more changes begins a slow bar.
        let news = |odd: usize| {
            (odd.max(2)..bars.len())
                .filter(|i| i % 2 == odd)
                .map(|i| news(&bars, i))
                .sum::<f32>()
        };
        let odd = usize::from(news(1) > news(0));
        let slow = bars[odd.min(bars.len())..]
            .chunks_exact(2)
            .map(|two| Bar {
                at: two[0].at,
                low: (two[0].low + two[1].low) / 2.0,
                all: (two[0].all + two[1].all) / 2.0,
            })
            .collect();
        [
            Self { beat, bars },
            Self {
                beat: beat * 2.0,
                bars: slow,
            },
        ]
    }
}

/// A major or minor key: twelve steps from C, and whether it is minor.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Key {
    note: usize,
    minor: bool,
}

impl Key {
    /// The key whose notes are heard most (Krumhansl's profiles), or None when
    /// no key stands out, as in music of drums.
    fn of(mono: &[f32], hz: u32) -> Option<Self> {
        const SIZE: usize = 16384;
        const MAJOR: [f32; 12] = [
            6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
        ];
        const MINOR: [f32; 12] = [
            6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
        ];
        let fft = realfft::RealFftPlanner::<f32>::new().plan_fft_forward(SIZE);
        let (mut input, mut output) = (fft.make_input_vec(), fft.make_output_vec());
        let mut notes = [0.0f32; 12];
        for block in mono.chunks_exact(SIZE) {
            for (i, (to, from)) in input.iter_mut().zip(block).enumerate() {
                let turn = std::f32::consts::TAU * i as f32 / SIZE as f32;
                *to = from * (0.5 - 0.5 * turn.cos());
            }
            fft.process(&mut input, &mut output).ok()?;
            let mut now = [0.0f32; 12];
            let place = |f: f32| (f * SIZE as f32 / hz as f32) as usize;
            for i in place(110.0)..place(1760.0) {
                // Only peaks: notes, not the noise of drums.
                let level = |i: usize| output[i].norm_sqr();
                if level(i) > level(i - 1) && level(i) > level(i + 1) {
                    let f = i as f32 * hz as f32 / SIZE as f32;
                    let note = (12.0 * (f / 440.0).log2()).round() as i32 + 9;
                    now[note.rem_euclid(12) as usize] += level(i).sqrt();
                }
            }
            // A loud moment counts as much as a quiet one.
            let most = now.iter().copied().fold(1e-6, f32::max);
            notes
                .iter_mut()
                .zip(now)
                .for_each(|(sum, n)| *sum += n / most);
        }
        let mut found: Vec<(f32, Self)> = Vec::new();
        for note in 0..12 {
            for (minor, profile) in [(false, MAJOR), (true, MINOR)] {
                let turned: Vec<f32> = (0..12).map(|i| notes[(i + note) % 12]).collect();
                found.push((alike(&turned, &profile), Self { note, minor }));
            }
        }
        found.sort_by(|a, b| b.0.total_cmp(&a.0));
        (found[0].0 > 0.6).then_some(found[0].1)
    }

    /// More than a fifth apart on the circle, where minor stands beside its major.
    fn clashes(self, other: Self) -> bool {
        let place = |k: Self| (k.note + if k.minor { 3 } else { 0 }) * 7 % 12;
        let apart = place(self).abs_diff(place(other));
        apart.min(12 - apart) > 1
    }
}

/// How alike two rows of numbers rise and fall, -1 to 1.
fn alike(a: &[f32], b: &[f32]) -> f32 {
    let mean = |v: &[f32]| v.iter().sum::<f32>() / v.len() as f32;
    let (ma, mb) = (mean(a), mean(b));
    let sum =
        |f: &dyn Fn(f32, f32) -> f32| a.iter().zip(b).map(|(x, y)| f(x - ma, y - mb)).sum::<f32>();
    sum(&|x, y| x * y) / (sum(&|x, _| x * x) * sum(&|_, y| y * y)).sqrt().max(1e-9)
}

/// A bar of four beats: where it begins, and how loud its bass and all of it are, in dB.
#[derive(Debug, Clone, Copy)]
struct Bar {
    at: f64,
    low: f32,
    all: f32,
}

/// Where and how the next song is laid on the present one.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Plan {
    /// The next song begins to sound here in the present one, in seconds, at its own place `from`.
    pub at: f64,
    pub from: f64,
    pub beats: usize,
    /// Seconds between two beats of the mix.
    pub beat: f64,
    /// How much faster the next song plays while both sound.
    pub speed: f64,
}

fn bars(grid: &Grid, mono: &[f32], hz: u32, start: f64) -> Vec<Bar> {
    let bar = grid.beat * 4.0;
    let mut at = grid.first - ((grid.first - start) / bar).floor() * bar;
    let place = |t: f64| ((t - start) * f64::from(hz)) as usize;
    let k = 1.0 - (-std::f32::consts::TAU * 150.0 / hz as f32).exp();
    let mut out = Vec::new();
    while place(at + bar) <= mono.len() {
        let sound = &mono[place(at)..place(at + bar)];
        let (mut a, mut b, mut low, mut all) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
        for x in sound {
            a += (x - a) * k;
            b += (a - b) * k;
            low += b * b;
            all += x * x;
        }
        let db = |sum: f32| 10.0 * (sum / sound.len() as f32 + 1e-7).log10();
        out.push(Bar {
            at,
            low: db(low),
            all: db(all),
        });
        at += bar;
    }
    out
}

/// How much changes with a bar, against the two before it.
fn news(bars: &[Bar], i: usize) -> f32 {
    let (a, b) = (bars[i - 1], bars[i - 2]);
    let step = |now: f32, one: f32, two: f32| (now - (one + two) / 2.0).abs().min(12.0);
    step(bars[i].low, a.low, b.low) + step(bars[i].all, a.all, b.all)
}

/// Which of four bars begins a phrase: the one where most changes.
fn phrase(bars: &[Bar]) -> usize {
    let sum = |o: usize| {
        (o..bars.len())
            .step_by(4)
            .filter(|i| *i >= 2)
            .map(|i| news(bars, i))
            .sum::<f32>()
    };
    // Of equals the first one.
    (0..4)
        .rev()
        .max_by(|a, b| sum(*a).total_cmp(&sum(*b)))
        .unwrap_or(0)
}

/// How `next` follows `song`, or None when their beats do not fit. Cheap enough for the callback.
pub fn plan(song: &Beats, next: &Beats) -> Option<Plan> {
    let (song, next) = (song.end.as_ref()?, next.start.as_ref()?);
    // Counted alike, or one of them half as fast.
    let ((mine, theirs), speed) = [(0, 0), (1, 0), (0, 1)]
        .map(|(m, t)| ((m, t), next.counts[t].beat / song.counts[m].beat))
        .into_iter()
        .min_by(|a, b| (a.1 - 1.0).abs().total_cmp(&(b.1 - 1.0).abs()))?;
    if (speed - 1.0).abs() > MOST {
        return None;
    }
    // A slow count has fewer beats in the same time, and songs in keys that
    // clash sound together only shortly.
    let clash = song.key.zip(next.key).is_some_and(|(a, b)| a.clashes(b));
    let lengths: &[usize] = match (mine + theirs > 0, clash) {
        (false, false) => &[32, 16],
        (false, true) | (true, false) => &[16, 8],
        (true, true) => &[8],
    };
    let beat = song.counts[mine].beat;
    let (a, b) = (&song.counts[mine].bars, &next.counts[theirs].bars);
    let (mine, theirs) = (phrase(a), phrase(b));
    let begin = b.iter().position(|bar| bar.at >= next.from - 0.1)?;
    let begin = (begin..begin + 4)
        .find(|i| i % 4 == theirs && *i < b.len())
        .unwrap_or(begin);
    let loudest = b.iter().map(|bar| bar.low).fold(f32::MIN, f32::max);
    for &beats in lengths {
        // The last phrase of the present song after which the mix still fits.
        let long = beats as f64 * beat;
        let Some(at) = a.iter().enumerate().rev().find_map(|(i, bar)| {
            (i % 4 == mine && bar.at + long <= song.to + beat).then_some(bar.at)
        }) else {
            continue;
        };
        // The basses change over in the middle. A bass that comes in later does it there.
        let half = beats / 8;
        let enters = (begin + 2..(begin + 24).min(b.len())).find(|i| {
            i % 4 == theirs && b[*i].low - b[i - 1].low > 5.0 && b[*i].low > loudest - 6.0
        });
        let from = enters
            .filter(|i| *i >= begin + half)
            .map_or(begin, |i| i - half);
        return Some(Plan {
            at,
            from: b[from].at,
            beats,
            beat,
            speed,
        });
    }
    None
}

impl Grid {
    /// Good enough to lay another song's beats on it.
    fn steady(&self) -> bool {
        self.on > 0.45 && self.drift < 0.025 && self.hits > 1.9 && self.bar > 0.15
    }
}

/// Made-up drums, in one channel: `first` is the first hit, in seconds.
#[cfg(test)]
pub(super) fn drums(hz: u32, tempo: f64, seconds: usize, first: f64) -> Vec<f32> {
    let beat = 60.0 / tempo;
    let mut mono = vec![0.0f32; hz as usize * seconds];
    let mut noise = 1u32;
    for n in 0.. {
        let from = ((first + f64::from(n) * beat) * f64::from(hz)) as usize;
        if from + 6000 > mono.len() {
            return mono;
        }
        for (i, sample) in mono[from..from + 6000].iter_mut().enumerate() {
            let t = i as f32 / hz as f32;
            noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let hiss = noise as f32 / u32::MAX as f32 - 0.5;
            let turn = std::f32::consts::TAU * (50.0 * t + 6.0 * (1.0 - (-t * 40.0).exp()));
            let kick = turn.sin() * (-t * 18.0).exp();
            let snare = if n % 2 == 1 { (-t * 25.0).exp() } else { 0.0 };
            let crash = if n % 4 == 0 {
                (-t * 8.0).exp() * 0.4
            } else {
                0.0
            };
            *sample = kick * 0.4 + hiss * (snare * 0.4 + crash);
        }
    }
    mono
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(beat: f64, first: f64, bars: usize, silent_bass: usize) -> End {
        let all = (0..bars)
            .map(|i| Bar {
                at: first + i as f64 * beat * 4.0,
                low: if i < silent_bass { -40.0 } else { -15.0 },
                all: -12.0,
            })
            .collect();
        End {
            counts: Count::both(beat, all),
            key: None,
            from: first,
            to: first + bars as f64 * beat * 4.0,
        }
    }

    fn starts(end: End) -> Beats {
        Beats {
            start: Some(Arc::new(end)),
            end: None,
        }
    }

    fn ends(end: End) -> Beats {
        Beats {
            start: None,
            end: Some(Arc::new(end)),
        }
    }

    #[test]
    fn half_tempo_and_clashing_keys_mix_shorter() {
        let slow = plan(
            &ends(song(0.75, 200.0, 24, 0)),
            &starts(song(0.37, 1.0, 48, 0)),
        )
        .unwrap();
        assert_eq!((slow.beats, slow.beat), (16, 0.75));
        assert!((slow.speed - 0.74 / 0.75).abs() < 1e-9);
        let key = |note, minor| Some(Key { note, minor });
        let (mut a, mut b) = (song(0.5, 200.0, 32, 0), song(0.5, 1.0, 32, 0));
        (a.key, b.key) = (key(0, false), key(9, true));
        assert_eq!(plan(&ends(a), &starts(b)).unwrap().beats, 32);
        let (mut a, mut b) = (song(0.5, 200.0, 32, 0), song(0.5, 1.0, 32, 0));
        (a.key, b.key) = (key(0, false), key(6, false));
        assert_eq!(plan(&ends(a), &starts(b)).unwrap().beats, 16);
    }

    #[test]
    fn a_chord_progression_gives_its_key() {
        let hz = 44100;
        // C, F, G and C, each note with an overtone.
        let chords = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]];
        let mono: Vec<f32> = (0..hz as usize * 16)
            .map(|i| {
                let t = i as f32 / hz as f32;
                chords[(t as usize / 2) % 4]
                    .iter()
                    .map(|n| {
                        let f = 440.0 * 2f32.powf((*n as f32 - 69.0) / 12.0);
                        let turn = std::f32::consts::TAU * f * t;
                        turn.sin() * 0.1 + (turn * 2.0).sin() * 0.05
                    })
                    .sum()
            })
            .collect();
        assert_eq!(
            Key::of(&mono, hz),
            Some(Key {
                note: 0,
                minor: false
            })
        );
    }

    #[test]
    fn bars_fall_on_bars_and_basses_meet_in_the_middle() {
        let a = ends(song(0.5, 200.0, 32, 0));
        let b = starts(song(0.48, 1.0, 32, 8));
        let plan = plan(&a, &b).unwrap();
        assert_eq!((plan.beats, plan.beat), (32, 0.5));
        assert!((plan.speed - 0.96).abs() < 1e-9);
        // The last phrase that leaves room for 32 beats.
        assert_eq!(((plan.at - 200.0) / 2.0).fract(), 0.0);
        assert!(plan.at + 16.0 <= 264.5 && plan.at + 16.0 > 256.0);
        // Its bass comes in at bar 8, four bars after the start of the mix.
        assert!((plan.from - (1.0 + 4.0 * 1.92)).abs() < 1e-9);
    }

    #[test]
    fn far_tempos_and_unsteady_songs_are_left_alone() {
        let a = ends(song(0.5, 200.0, 32, 0));
        let b = starts(song(0.4, 1.0, 32, 0));
        assert_eq!(plan(&a, &b), None);
        assert_eq!(plan(&a, &Beats::default()), None);
    }

    /// A made-up drum loop: the whole way from samples to the line of beats.
    #[test]
    fn a_drum_loop_gives_its_tempo_and_place() {
        let (hz, beat) = (44100u32, 60.0 / 124.0);
        let mono = drums(hz, 124.0, 75, 0.25);
        let mut finder = Finder::new().unwrap();
        let found = finder.0.analyze_audio(&mono, hz).unwrap();
        let grid = grid(&found.beat_logits, &found.downbeat_logits, &mono, hz, 0.0).unwrap();
        assert!((60.0 / grid.beat - 124.0).abs() < 0.05, "{grid:?}");
        let off = ((grid.first - 0.25) / beat).fract();
        assert!(off.min(1.0 - off) * beat < 0.006, "{grid:?}");
    }
}
