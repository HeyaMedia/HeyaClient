//! End-to-end tests of the engine without an output device: generated WAV
//! files go through the control thread, the decoders and the render
//! callback, rendered block by block as a device would. In the spirit of
//! Hibiki's `callback_tests.rs`.

use std::{
    f32::consts::TAU,
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use super::decode;
use super::engine::{Engine, Track, Update};
use super::envelope::FADE_MS;
use super::facts::Way;
use super::loudness;
use super::types::EngineState;

const RATE: u32 = 44100;
const BLOCK: usize = 512;

/// A scratch directory removed with the value.
pub(super) struct Dir(PathBuf);

impl Dir {
    pub(super) fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("heya-audio-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Dir(path)
    }

    pub(super) fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Writes 16-bit PCM WAV of interleaved `samples`.
pub(super) fn write_wav(path: &Path, rate: u32, channels: u16, samples: &[f32]) {
    let data: Vec<u8> = samples
        .iter()
        .flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes())
        .collect();
    let mut out = Vec::with_capacity(44 + data.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&channels.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * u32::from(channels) * 2).to_le_bytes());
    out.extend_from_slice(&(channels * 2).to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(&data);
    std::fs::write(path, out).unwrap();
}

/// A stereo sine from frame `from` to `to` of one continuous tone.
fn sine(hz: f32, amplitude: f32, from: usize, to: usize) -> Vec<f32> {
    (from..to)
        .flat_map(|n| {
            let s = (TAU * hz * n as f32 / RATE as f32).sin() * amplitude;
            [s, s]
        })
        .collect()
}

fn track(path: &Path, id: &str) -> Track {
    Track {
        path: path.to_path_buf(),
        id: id.into(),
        ..Track::default()
    }
}

/// An engine and what it reported.
struct Rig {
    engine: Arc<Engine>,
    updates: Arc<Mutex<Vec<Update>>>,
}

impl Rig {
    fn new() -> Self {
        let engine = Engine::without_output(RATE).unwrap();
        let updates = Arc::new(Mutex::new(Vec::new()));
        let sink = updates.clone();
        engine.listen(move |u| {
            sink.lock().unwrap().push(u.clone());
            true
        });
        Rig { engine, updates }
    }

    /// Renders blocks until `ready`, at most `seconds` of wall time.
    fn until(&self, seconds: f64, mut ready: impl FnMut(&Engine) -> bool) -> Vec<f32> {
        let deadline = Instant::now() + Duration::from_secs_f64(seconds);
        let mut out = Vec::new();
        while !ready(&self.engine) {
            assert!(
                Instant::now() < deadline,
                "timed out; state {:?}",
                self.engine.state()
            );
            out.extend(self.engine.render(BLOCK));
            std::thread::sleep(Duration::from_micros(300));
        }
        out
    }

    /// Renders `frames` frames as fast as the decoders keep up.
    fn render(&self, frames: usize) -> Vec<f32> {
        let mut out = Vec::with_capacity(frames * 2);
        let deadline = Instant::now() + Duration::from_secs(20);
        while out.len() < frames * 2 {
            assert!(Instant::now() < deadline, "render timed out");
            let block = self.engine.render(BLOCK.min(frames - out.len() / 2));
            out.extend(block);
            if self.engine.state() == EngineState::Buffering {
                std::thread::sleep(Duration::from_millis(1));
            }
        }
        out
    }

    fn saw(&self, f: impl Fn(&Update) -> bool) -> bool {
        // The dispatcher runs on its own thread.
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            if self.updates.lock().unwrap().iter().any(&f) {
                return true;
            }
            if Instant::now() > deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn playing(&self) -> Vec<f32> {
        self.until(5.0, |e| {
            e.state() == EngineState::Playing && e.status().0 > 0.0
        })
    }
}

fn rms(s: &[f32]) -> f32 {
    (s.iter().map(|v| v * v).sum::<f32>() / s.len().max(1) as f32).sqrt()
}

fn ffmpeg(path: &Path, encoding: &[&str]) -> bool {
    let result = Command::new("ffmpeg")
        .args([
            "-nostdin",
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=997:sample_rate=48000:duration=2.1",
            "-ac",
            "2",
        ])
        .args(encoding)
        .arg(path)
        .output();
    match result {
        Ok(output) if output.status.success() => true,
        Ok(output) => {
            eprintln!(
                "FFmpeg fixture encoder unavailable: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            false
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            eprintln!("FFmpeg fixture requires ffmpeg");
            false
        }
        Err(error) => panic!("FFmpeg fixture launch failed: {error}"),
    }
}

#[test]
fn ogg_opus_decodes_and_seeks_with_the_original_clock() {
    let dir = Dir::new("opus");
    let path = dir.file("tone.opus");
    if !ffmpeg(&path, &["-c:a", "libopus"]) {
        return;
    }
    let mut decoder = decode::probe_file(&path).unwrap();
    assert_eq!(decoder.source_format().codec, "Opus");
    let mut decoded = Vec::new();
    while !decoder.finished {
        decoded.extend(decode::decode_batch(&mut decoder, 8192).unwrap());
    }
    let expected = 48000 * 21 / 10 * 2;
    assert!(!decoder.aborted && !decoder.had_decode_errors);
    assert_eq!(decoded.len(), expected, "Opus pre-skip and padding");
    assert!(rms(&decoded) > 0.03);
    decode::seek_to_ms(&mut decoder, 1500).unwrap();
    let after_seek = decode::decode_batch(&mut decoder, 8192).unwrap();
    assert!(rms(&after_seek) > 0.03);
}

#[test]
fn m4a_plays_the_song_without_the_filler_of_its_encoder() {
    let dir = Dir::new("m4a-filler");
    let path = dir.file("tone.m4a");
    if !ffmpeg(&path, &["-c:a", "aac", "-b:a", "192k"]) {
        return;
    }
    let mut decoder = decode::probe_file(&path).unwrap();
    assert_eq!(decoder.duration_ms(), Some(2100));
    let mut decoded = Vec::new();
    while !decoder.finished {
        decoded.extend(decode::decode_batch(&mut decoder, 8192).unwrap());
    }
    assert!(!decoder.aborted && !decoder.had_decode_errors);
    assert_eq!(decoded.len(), 48000 * 21 / 10 * 2);
    // The tone starts at zero, so any filler left would move it.
    let off = |from: usize, sound: &[f32]| {
        let peak = sound.iter().fold(0.0f32, |most, v| most.max(v.abs()));
        sound
            .chunks_exact(2)
            .enumerate()
            .map(|(i, frame)| {
                let turn = 997.0 * (from + i) as f64 / 48000.0;
                (f64::from(frame[0] / peak) - (turn * std::f64::consts::TAU).sin()).abs()
            })
            .fold(0.0, f64::max)
    };
    assert!(off(24000, &decoded[48000..96000]) < 0.1);
    decode::seek_to_ms(&mut decoder, 1000).unwrap();
    let mut after = Vec::new();
    while after.len() < 16384 {
        after.extend(decode::decode_batch(&mut decoder, 8192).unwrap());
    }
    assert!(off(48000, &after) < 0.1, "a seek keeps the same clock");
}

#[test]
fn he_aac_profile_is_decoded_or_explains_the_build_requirement() {
    let dir = Dir::new("he-aac");
    let path = dir.file("tone.m4a");
    if !ffmpeg(&path, &["-c:a", "aac_at", "-profile:a", "4", "-b:a", "48k"])
        && !ffmpeg(
            &path,
            &["-c:a", "libfdk_aac", "-profile:a", "aac_he", "-b:a", "48k"],
        )
    {
        return;
    }
    #[cfg(not(feature = "he-aac"))]
    assert_eq!(
        decode::probe_file(&path).err().as_deref(),
        Some("Unsupported AAC profile: HE-AAC requires the he-aac build feature"),
    );
    #[cfg(feature = "he-aac")]
    {
        let mut decoder = decode::probe_file(&path).unwrap();
        let mut decoded = Vec::new();
        while !decoder.finished {
            decoded.extend(decode::decode_batch(&mut decoder, 8192).unwrap());
        }
        assert_eq!(decoder.source_format().codec, "HE-AAC");
        assert_eq!((decoder.sample_rate, decoder.channels), (48000, 2));
        assert!(!decoder.aborted && !decoder.had_decode_errors);
        assert!(
            (196000..=220000).contains(&decoded.len()),
            "samples: {}",
            decoded.len()
        );
        assert!(rms(&decoded) > 0.03);
        decode::seek_to_ms(&mut decoder, 1500).unwrap();
        let after_seek = decode::decode_batch(&mut decoder, 8192).unwrap();
        let level = rms(&after_seek);
        assert!(
            level > 0.03,
            "seek RMS {level} in {} samples, finished {}, aborted {}, decode errors {}",
            after_seek.len(),
            decoder.finished,
            decoder.aborted,
            decoder.had_decode_errors
        );
    }
}

/// A song whose volume nobody changes.
fn level(path: &Path, id: &str) -> Track {
    Track {
        server_gain: true,
        ..track(path, id)
    }
}

/// `seconds` of a tone that is silent outside of `sound`.
fn placed(seconds: f32, sound: std::ops::Range<f32>, level: f32) -> Vec<f32> {
    let frames = (RATE as f32 * seconds) as usize;
    let mut samples = sine(440.0, level, 0, frames);
    for (i, frame) in samples.chunks_exact_mut(2).enumerate() {
        if !sound.contains(&(i as f32 / RATE as f32)) {
            frame.fill(0.0);
        }
    }
    samples
}

#[test]
fn mixramp_measures_songs_on_disk_and_leaves_their_silence_out() {
    let dir = Dir::new("mixramp");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &placed(6.0, 0.0..4.0, 0.3));
    write_wav(&b, RATE, 2, &placed(6.0, 1.0..6.0, 0.3));
    let rig = Rig::new();
    rig.engine.set_crossfade(0.0, false, true, false);
    rig.engine.play(level(&a, "a"), 0.0);
    rig.playing();
    rig.engine.pause();
    rig.until(5.0, |e| e.state() == EngineState::Paused);
    rig.engine.queue_next(Some(level(&b, "b")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    // Both songs are measured, and the second one waits at its first sound.
    let paused = Instant::now();
    rig.until(5.0, |_| paused.elapsed() > Duration::from_millis(1500));
    rig.engine.resume();
    let heard = rig.until(10.0, |e| {
        e.status().2.as_deref() == Some("b") && e.status().0 > 1.5
    });
    // No fade and no hole: every tenth of a second is as loud as the others.
    let tenth = RATE as usize / 10 * 2;
    let quietest = heard[tenth * 4..]
        .chunks_exact(tenth)
        .map(rms)
        .fold(1.0, f32::min);
    assert!(quietest > 0.17, "quietest tenth {quietest}");
    assert!(rig.saw(
        |u| matches!(u, Update::Retired { id, seconds, .. } if id == "a" && (3.9..=4.1).contains(seconds))
    ));
}

/// Finds the beats of two songs in the real way, some seconds of work.
#[test]
fn dj_mixing_lays_beats_on_beats() {
    let dir = Dir::new("dj");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    let both = |mono: Vec<f32>| mono.into_iter().flat_map(|s| [s, s]).collect::<Vec<_>>();
    write_wav(
        &a,
        RATE,
        2,
        &both(super::beats::drums(RATE, 124.0, 100, 0.3)),
    );
    write_wav(
        &b,
        RATE,
        2,
        &both(super::beats::drums(RATE, 128.0, 100, 0.5)),
    );
    let rig = Rig::new();
    rig.engine.set_crossfade(0.0, false, true, true);
    rig.engine.play(level(&a, "a"), 60.0);
    rig.playing();
    rig.engine.pause();
    rig.engine.queue_next(Some(level(&b, "b")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    rig.until(300.0, |_| rig.engine.songs_with_beats() == 2);
    rig.engine.resume();
    rig.until(5.0, |e| {
        e.facts()
            .next
            .is_some_and(|c| c.way == Way::Dj && c.why.is_none() && c.mix.is_some())
    });
    let before = rig.until(60.0, |e| e.status().2.as_deref() == Some("b"));
    let mix = rig.render(RATE as usize * 15);
    let facts = rig.engine.facts();
    assert_eq!(facts.last.map(|c| c.way), Some(Way::Dj));
    let (speed, back, _) = facts.mixing.unwrap();
    assert!(
        (speed - 124.0 / 128.0).abs() < 0.01 && back > 0,
        "{speed} {back}"
    );
    // Where the sound jumps up, in both songs together. All of it lies on the beats of the first.
    let hop = RATE as usize / 500 * 2;
    let loud: Vec<f32> = mix.chunks_exact(hop).map(rms).collect();
    let mut hits = Vec::new();
    for i in 5..loud.len() {
        let quiet = loud[i - 5..i].iter().sum::<f32>() / 5.0;
        if loud[i] > quiet * 1.8 + 0.02 && hits.last().is_none_or(|h| i - h > 40) {
            hits.push(i);
        }
    }
    let off: Vec<f64> = hits
        .iter()
        .map(|i| {
            let beat = (i * hop / 2) as f64 / f64::from(RATE) * 124.0 / 60.0;
            (beat - beat.round()) * 60_000.0 / 124.0
        })
        .collect();
    assert!(before.len() > RATE as usize, "{}", before.len());
    assert!(
        hits.len() >= 28 && hits.len() <= 32,
        "{} hits: {off:?}",
        hits.len()
    );
    // The first block shifts all of them alike. The first hits are the present
    // song's, the last ones the next song's.
    let (least, most) = off
        .iter()
        .fold((f64::MAX, f64::MIN), |(a, b), ms| (a.min(*ms), b.max(*ms)));
    assert!(most - least < 6.0, "{off:?}");
}

#[test]
fn mixramp_uses_the_values_of_the_server() {
    let dir = Dir::new("mixramp-server");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &placed(6.0, 0.0..6.0, 0.2));
    write_wav(&b, RATE, 2, &placed(6.0, 0.0..6.0, 0.2));
    // The last two seconds of the first song are said to be quiet.
    let edges = |ending: Vec<f32>| super::ramp::Edges {
        opening: vec![-10.0; 60],
        ending,
        ..Default::default()
    };
    let quiet = [vec![-10.0; 40], vec![-40.0; 20]].concat();
    let rig = Rig::new();
    rig.engine.set_crossfade(0.0, false, true, false);
    let mut first = level(&a, "a");
    first.edges = Some(edges(quiet));
    let mut second = level(&b, "b");
    second.edges = Some(edges(vec![-10.0; 60]));
    rig.engine.play(first, 0.0);
    rig.playing();
    rig.engine.queue_next(Some(second));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    let before = rig.until(8.0, |e| e.status().2.as_deref() == Some("b"));
    let (loud, both) = (
        rms(&before[before.len() / 2..]),
        rms(&rig.render(RATE as usize)),
    );
    assert!(both > loud * 1.2, "both songs sound: {loud} then {both}");
    rig.render(RATE as usize * 3 / 2);
    assert!(
        rig.saw(
            |u| matches!(u, Update::Retired { id, seconds, .. } if id == "a" && *seconds > 5.9)
        )
    );
}

#[test]
fn switching_music_rate_preserves_duration_and_seek_clock() {
    let dir = Dir::new("rate-clock");
    let path = dir.file("rate.wav");
    write_wav(&path, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 4));
    let rig = Rig::new();
    rig.engine.set_rate(2.0);
    rig.engine.play(track(&path, "rate"), 0.0);
    rig.playing();
    let (before, duration, _) = rig.engine.status();
    assert_eq!(duration, 4.0);
    rig.render(RATE as usize / 4);
    let faster = rig.engine.status().0;
    assert!((faster - before - 0.5).abs() < 0.002);
    rig.engine.set_rate(0.5);
    rig.render(RATE as usize / 4);
    assert!((rig.engine.status().0 - faster - 0.125).abs() < 0.002);
    rig.engine.seek(3.0);
    rig.until(2.0, |e| e.status().0 >= 3.0);
    rig.until(5.0, |e| e.state() == EngineState::Stopped);
    assert_eq!(rig.engine.status().0, 4.0);
}

#[test]
fn a_wav_decodes_with_its_duration_and_replay_gain_falls_back() {
    let dir = Dir::new("decode");
    let path = dir.file("a.wav");
    write_wav(&path, RATE, 2, &sine(440.0, 0.5, 0, RATE as usize * 2));
    let mut d = decode::probe_file(&path).unwrap();
    assert_eq!(d.duration_ms(), Some(2000));
    assert_eq!((d.sample_rate, d.channels), (RATE, 2));
    assert_eq!(d.gains.for_playback(false), None);
    let mut total = 0;
    loop {
        let batch = decode::decode_batch(&mut d, 65536).unwrap();
        if batch.is_empty() {
            break;
        }
        total += batch.len();
    }
    assert_eq!(total, RATE as usize * 4);
    assert!(decode::probe_file(&dir.file("missing.wav")).is_err());
}

#[test]
fn loudness_follows_the_file() {
    let dir = Dir::new("loudness");
    let path = dir.file("w.wav");
    let mut samples = sine(440.0, 0.05, 0, RATE as usize * 2);
    samples.extend(sine(440.0, 0.5, RATE as usize * 2, RATE as usize * 4));
    write_wav(&path, RATE, 2, &samples);
    // A 0.5 sine is about -9 dBFS RMS (-9 LUFS-ish); the gain brings it down.
    let gain = loudness::analyze_file(&path, || true).unwrap();
    assert!(gain < -3.0 && gain > -20.0, "gain {gain}");
}

#[test]
fn play_pause_seek_and_the_end() {
    let dir = Dir::new("transport");
    let path = dir.file("t.wav");
    write_wav(&path, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 3));
    let rig = Rig::new();
    rig.engine.set_normalization(false);
    rig.engine.play(track(&path, "one"), 0.0);
    rig.playing();
    assert!(rig.saw(|u| matches!(u, Update::Track { id, duration } if id == "one" && (*duration - 3.0).abs() < 0.01)));
    let audio = rig.render(RATE as usize / 2);
    assert!(rms(&audio[RATE as usize / 2..]) > 0.15, "it sounds");

    rig.engine.pause();
    rig.render(RATE as usize / 4);
    let silent = rig.render(BLOCK * 4);
    assert!(silent.iter().all(|s| *s == 0.0), "paused output is silent");
    assert_eq!(rig.engine.state(), EngineState::Paused);
    let held = rig.engine.status().0;
    rig.render(BLOCK * 8);
    assert_eq!(
        rig.engine.status().0,
        held,
        "the position holds while paused"
    );

    rig.engine.seek(2.0);
    rig.render(BLOCK);
    assert!(
        (rig.engine.status().0 - 2.0).abs() < 0.02,
        "seek while paused: {}",
        rig.engine.status().0
    );
    rig.engine.resume();
    rig.render(RATE as usize / 2);
    assert!(rig.engine.status().0 > 2.4);
    rig.until(5.0, |e| e.state() == EngineState::Stopped);
    assert!(rig.saw(|u| matches!(u, Update::Ended { id } if id == "one")));
}

#[test]
fn a_timed_start_is_exact_to_the_frame() {
    let dir = Dir::new("timed");
    let path = dir.file("t.wav");
    write_wav(&path, RATE, 2, &vec![0.5; RATE as usize * 4]);
    let rig = Rig::new();
    rig.engine.set_normalization(false);
    rig.engine.play(track(&path, "one"), 1.0);
    rig.engine.pause();
    rig.until(5.0, |e| {
        e.state() == EngineState::Paused && e.status().1 > 0.0
    });

    let heard = Instant::now() + Duration::from_secs(5);
    let long = |frames: usize| Duration::from_secs_f64(frames as f64 / f64::from(RATE));
    let target = BLOCK * 3 + 100;
    rig.engine.start_at(heard + long(target));
    let mut out = Vec::new();
    for block in 0..8 {
        out.extend(rig.engine.render_heard(BLOCK, heard + long(block * BLOCK)));
        assert_eq!(rig.engine.state() == EngineState::Playing, block >= 3);
    }
    // The first frame of the fade is silent, the next one sounds.
    let first = out.iter().position(|s| *s != 0.0).unwrap() / 2;
    assert!(
        (target..=target + 2).contains(&first),
        "{first} for {target}"
    );
    assert!(
        (out.last().unwrap() - 0.5).abs() < 0.01,
        "full level soon after"
    );
    let (position, ..) = rig.engine.status();
    let played = (8 * BLOCK - target) as f64 / f64::from(RATE);
    assert!((position - 1.0 - played).abs() < 0.002, "{position}");
    let end = (heard + long(8 * BLOCK)).saturating_duration_since(Instant::now());
    let delay = rig.engine.output_delay().unwrap();
    assert!((delay - end.as_secs_f64()).abs() < 0.02, "{delay}");

    // A pause takes a waiting start back, and a time that passed starts at once.
    rig.engine.pause();
    rig.render(RATE as usize / 4);
    rig.engine
        .start_at(Instant::now() + Duration::from_secs(60));
    rig.engine.pause();
    rig.render(BLOCK);
    assert_eq!(rig.engine.state(), EngineState::Paused);
    rig.engine.start_at(Instant::now() - Duration::from_secs(1));
    rig.render(BLOCK);
    assert_eq!(rig.engine.state(), EngineState::Playing);
}

#[test]
fn a_seek_beyond_the_decoded_window_asks_the_decoder() {
    let dir = Dir::new("far");
    let path = dir.file("long.wav");
    // 40 seconds: the decoder keeps about 20 ahead.
    write_wav(&path, RATE, 2, &sine(220.0, 0.3, 0, RATE as usize * 40));
    let rig = Rig::new();
    rig.engine.play(track(&path, "long"), 0.0);
    rig.playing();
    rig.engine.seek(35.0);
    rig.until(5.0, |e| {
        e.state() == EngineState::Playing && e.status().0 > 35.0
    });
    let audio = rig.render(RATE as usize / 4);
    assert!(rms(&audio) > 0.1, "audio after the far seek");
    let (position, duration, id) = rig.engine.status();
    assert!((35.0..36.0).contains(&position), "{position}");
    assert!((duration - 40.0).abs() < 0.01);
    assert_eq!(id.as_deref(), Some("long"));
}

#[test]
fn playback_can_start_inside_the_file() {
    let dir = Dir::new("start");
    let path = dir.file("s.wav");
    write_wav(&path, RATE, 2, &sine(330.0, 0.3, 0, RATE as usize * 10));
    let rig = Rig::new();
    rig.engine.play(track(&path, "s"), 6.0);
    rig.playing();
    let position = rig.engine.status().0;
    assert!((6.0..6.5).contains(&position), "{position}");
}

#[test]
fn gapless_playback_continues_the_waveform_across_tracks() {
    let dir = Dir::new("gapless");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    let frames = RATE as usize;
    // One continuous tone, split in two files.
    write_wav(&a, RATE, 2, &sine(441.0, 0.3, 0, frames));
    write_wav(&b, RATE, 2, &sine(441.0, 0.3, frames, frames * 2));
    let rig = Rig::new();
    rig.engine.set_normalization(false);
    rig.engine.play(track(&a, "a"), 0.0);
    let mut audio = rig.playing();
    rig.engine.queue_next(Some(track(&b, "b")));
    audio.extend(rig.until(5.0, |e| e.queued().as_deref() == Some("b")));
    audio.extend(rig.render(frames * 2));
    assert!(rig.saw(|u| matches!(u, Update::Track { id, .. } if id == "b")));
    assert!(
        !rig.updates
            .lock()
            .unwrap()
            .iter()
            .any(|u| matches!(u, Update::Ended { id } if id == "a"))
    );
    assert!(rig.saw(|u| matches!(u, Update::Retired { id, finished: true, .. } if id == "a")));
    // Align on the steady tone in the middle of A, then compare the
    // boundary against the continuous tone.
    let left: Vec<f32> = audio.chunks_exact(2).map(|f| f[0]).collect();
    let first = left.iter().position(|s| *s != 0.0).unwrap();
    let expected = |n: usize| (TAU * 441.0 * n as f32 / RATE as f32).sin() * 0.3;
    let start = (first.saturating_sub(4)..first + 4)
        .min_by(|a, b| {
            let err = |o: usize| {
                (20000..20100)
                    .map(|n| (left[o + n] - expected(n)).abs())
                    .sum::<f32>()
            };
            err(*a).total_cmp(&err(*b))
        })
        .unwrap();
    let rendered = &left[start..];
    // The start fades in for 150 ms; check the boundary region after it.
    for n in (frames - 2000)..(frames + 2000) {
        assert!(
            (rendered[n] - expected(n)).abs() < 0.002,
            "frame {n}: {} vs {}",
            rendered[n],
            expected(n)
        );
    }
}

#[test]
fn clearing_the_preload_leaves_only_the_replacement_eligible() {
    let dir = Dir::new("replace-next");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 7));
    write_wav(&b, RATE, 2, &sine(660.0, 0.3, 0, RATE as usize * 2));
    let rig = Rig::new();
    rig.engine.play(track(&a, "a"), 0.0);
    rig.playing();
    rig.engine.queue_next(Some(track(&b, "cancelled")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("cancelled"));
    rig.engine.queue_next(None);
    rig.engine.queue_next(Some(track(&b, "replacement")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("replacement"));
    rig.engine.seek(7.0);
    rig.until(5.0, |e| e.status().2.as_deref() == Some("replacement"));
    assert!(
        !rig.updates
            .lock()
            .unwrap()
            .iter()
            .any(|u| matches!(u, Update::Track { id, .. } if id == "cancelled"))
    );
}

#[test]
fn a_late_first_callback_still_receives_the_decoder_tail_and_end() {
    let dir = Dir::new("late-callback");
    let path = dir.file("short.wav");
    write_wav(&path, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize));
    let rig = Rig::new();
    rig.engine.play(track(&path, "short"), 0.0);
    // Let the decoder finish before the first device callback takes LoadDeck.
    std::thread::sleep(Duration::from_millis(150));
    rig.playing();
    rig.until(2.0, |e| e.state() == EngineState::Stopped);
    assert!(rig.saw(|u| matches!(u, Update::Ended { id } if id == "short")));
    assert!(rig.engine.status().0 >= 0.99);
}

#[test]
fn adjacent_album_tracks_keep_their_boundary_with_crossfade_enabled() {
    let dir = Dir::new("album-gapless");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 4));
    write_wav(&b, RATE, 2, &sine(660.0, 0.3, 0, RATE as usize * 4));
    let on_album = |path, id| Track {
        album: "album".into(),
        album_playback: true,
        ..track(path, id)
    };
    let rig = Rig::new();
    rig.engine.set_crossfade(1.0, false, false, false);
    rig.engine.play(on_album(&a, "a"), 3.2);
    rig.playing();
    rig.engine.pause();
    rig.until(5.0, |e| e.state() == EngineState::Paused);
    rig.engine.queue_next(Some(on_album(&b, "b")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    rig.engine.resume();
    rig.render(RATE as usize / 4);
    assert_eq!(rig.engine.status().2.as_deref(), Some("a"));
    rig.until(5.0, |e| e.status().2.as_deref() == Some("b"));
    assert!(rig.saw(|u| matches!(u, Update::Retired { id, finished: true, seconds } if id == "a" && *seconds >= 4.0)));
}

#[test]
fn a_crossfade_overlaps_the_end_and_the_next_start() {
    let dir = Dir::new("crossfade");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 4));
    write_wav(&b, RATE, 2, &sine(660.0, 0.3, 0, RATE as usize * 4));
    let rig = Rig::new();
    rig.engine.set_normalization(false);
    rig.engine.set_crossfade(1.0, false, false, false);
    rig.engine.play(track(&a, "a"), 0.0);
    rig.playing();
    // The test renderer runs faster than real time. Hold the outgoing
    // position while the control thread opens the next file.
    rig.engine.pause();
    rig.until(5.0, |e| e.state() == EngineState::Paused);
    rig.engine.queue_next(Some(track(&b, "b")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    rig.engine.resume();
    // The overlap starts one second before A ends.
    rig.until(10.0, |e| e.status().2.as_deref() == Some("b"));
    let overlap_start = rig.engine.status().0;
    assert!(overlap_start < 0.1, "B starts from 0: {overlap_start}");
    let overlap = rig.render(RATE as usize / 2);
    // Both tones sound during the overlap: 440 and 660 Hz beat together.
    let mono: Vec<f32> = overlap.chunks_exact(2).map(|f| f[0]).collect();
    let corr = |hz: f32| {
        let (mut re, mut im) = (0.0f32, 0.0f32);
        for (n, s) in mono.iter().enumerate() {
            let phase = TAU * hz * n as f32 / RATE as f32;
            re += s * phase.cos();
            im += s * phase.sin();
        }
        (re * re + im * im).sqrt() / mono.len() as f32
    };
    assert!(
        corr(440.0) > 0.03 && corr(660.0) > 0.03,
        "440: {}, 660: {}",
        corr(440.0),
        corr(660.0)
    );
    rig.render(RATE as usize);
    let after: Vec<f32> = rig
        .render(RATE as usize / 4)
        .chunks_exact(2)
        .map(|f| f[0])
        .collect();
    let _ = after;
    assert!(rig.saw(|u| matches!(u, Update::Track { id, .. } if id == "b")));
}

#[test]
fn the_equalizer_and_volume_shape_the_output() {
    let dir = Dir::new("eq");
    let path = dir.file("tone.wav");
    write_wav(&path, RATE, 2, &sine(1000.0, 0.05, 0, RATE as usize * 6));
    let rig = Rig::new();
    rig.engine.set_normalization(false);
    rig.engine.play(track(&path, "tone"), 0.0);
    rig.playing();
    rig.render(RATE as usize / 4);
    let flat = rms(&rig.render(RATE as usize / 4));
    let mut gains = [0.0; 10];
    gains[5] = 12.0;
    rig.engine.set_equalizer(gains, true);
    rig.render(RATE as usize / 4);
    let boosted = rms(&rig.render(RATE as usize / 4));
    // +12 dB at the band, minus the automatic headroom (about 12 dB): level holds,
    // so cut the other way to see the effect.
    gains[5] = -12.0;
    rig.engine.set_equalizer(gains, true);
    rig.render(RATE as usize / 4);
    let cut = rms(&rig.render(RATE as usize / 4));
    assert!(cut < flat * 0.4, "cut {cut} flat {flat}");
    assert!(
        boosted <= flat * 1.05,
        "headroom keeps boosts below the original: {boosted} vs {flat}"
    );
    rig.engine.set_equalizer(gains, false);
    rig.engine.set_volume(0.5);
    rig.render(RATE as usize / 4);
    let half = rms(&rig.render(RATE as usize / 4));
    assert!(
        (half / flat - 0.5).abs() < 0.05,
        "half volume {half} vs {flat}"
    );
}

#[test]
fn the_spectrum_follows_the_output() {
    let dir = Dir::new("spectrum");
    let path = dir.file("tone.wav");
    write_wav(&path, RATE, 2, &sine(1000.0, 0.3, 0, RATE as usize * 3));
    let rig = Rig::new();
    rig.engine.play(track(&path, "tone"), 0.0);
    rig.playing();
    // The visualizer reads the music before the volume.
    rig.engine.set_volume(0.0);
    let mut bands = Vec::new();
    for _ in 0..20 {
        rig.render(1024);
        bands = rig.engine.bands(24);
    }
    let peak = bands
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .unwrap()
        .0;
    let expected = ((1000.0 / super::spectrum::LOW_HZ).ln()
        / (super::spectrum::HIGH_HZ / super::spectrum::LOW_HZ).ln()
        * 24.0) as usize;
    assert!(
        (peak as i32 - expected as i32).abs() <= 1,
        "peak band {peak}, expected {expected}: {bands:?}"
    );
    assert!(rig.engine.wave(128).iter().any(|s| s.abs() > 0.05));
}

#[test]
fn a_missing_file_reports_an_error_and_stop_unloads() {
    let dir = Dir::new("missing");
    let rig = Rig::new();
    rig.engine.play(track(&dir.file("nope.mp3"), "nope"), 0.0);
    rig.until(5.0, |_| false || true);
    let deadline = Instant::now() + Duration::from_secs(3);
    while !rig
        .updates
        .lock()
        .unwrap()
        .iter()
        .any(|u| matches!(u, Update::Error { id, .. } if id.as_deref() == Some("nope")))
    {
        assert!(Instant::now() < deadline, "no error");
        rig.engine.render(BLOCK);
        std::thread::sleep(Duration::from_millis(2));
    }
    let path = dir.file("ok.wav");
    write_wav(&path, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 2));
    rig.engine.play(track(&path, "ok"), 0.0);
    rig.playing();
    rig.engine.stop();
    rig.render(BLOCK);
    assert_eq!(rig.engine.state(), EngineState::Stopped);
    assert!(rig.render(BLOCK).iter().all(|s| *s == 0.0));
}

#[test]
fn a_seek_to_the_end_moves_to_the_queued_track() {
    let dir = Dir::new("seek-end");
    let (a, b) = (dir.file("a.wav"), dir.file("b.wav"));
    write_wav(&a, RATE, 2, &sine(440.0, 0.3, 0, RATE as usize * 30));
    write_wav(&b, RATE, 2, &sine(660.0, 0.3, 0, RATE as usize * 3));
    let rig = Rig::new();
    rig.engine.play(track(&a, "a"), 0.0);
    rig.playing();
    rig.engine.queue_next(Some(track(&b, "b")));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    // Past the decoded window, and exactly at the end.
    rig.engine.seek(30.0);
    rig.until(5.0, |e| e.status().2.as_deref() == Some("b"));
    assert!(rig.saw(|u| matches!(u, Update::Track { id, .. } if id == "b")));
    assert!(
        !rig.updates
            .lock()
            .unwrap()
            .iter()
            .any(|u| matches!(u, Update::Error { .. }))
    );
}

#[test]
fn real_samples_decode_and_play_when_present() {
    // Runs against scripts/sample-audio.sh's files when they exist.
    let dir = std::env::var_os("HEYA_SAMPLE_MUSIC").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/media/music"),
        PathBuf::from,
    );
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|e| e == "ogg" || e == "flac"))
        .collect();
    files.sort();
    for path in &files {
        let d = decode::probe_file(path).unwrap();
        assert!(d.duration_ms().unwrap_or(0) > 30_000, "{}", path.display());
    }
    let Some(first) = files.first() else { return };
    // A 44.1 kHz engine resamples 48 kHz files.
    let rig = Rig::new();
    rig.engine.play(track(first, "sample"), 60.0);
    rig.playing();
    let audio = rig.render(RATE as usize / 2);
    assert!(rms(&audio) > 0.001, "{} sounds", first.display());
    assert!(
        rig.engine.format().is_some_and(|f| f.contains("kHz")),
        "{:?}",
        rig.engine.format()
    );
    // A seek to the very end moves to the queued file.
    if let Some(second) = files.get(1) {
        rig.engine.queue_next(Some(track(second, "next")));
        rig.until(5.0, |e| e.queued().as_deref() == Some("next"));
        let duration = rig.engine.status().1;
        rig.engine.seek(duration);
        rig.until(10.0, |e| e.status().2.as_deref() == Some("next"));
        assert!(
            !rig.updates
                .lock()
                .unwrap()
                .iter()
                .any(|u| matches!(u, Update::Error { .. }))
        );
    }
}

#[test]
fn lossless_24_bit_is_exact_through_decode_seek_and_flat_dsp() {
    let dir = Dir::new("reference-pcm");
    let raw = dir.file("reference.s24");
    // Include the extremes, the least significant bit, and independent channels.
    let mut pcm = vec![-8_388_608i32, 8_388_607, 0, 1, -1, 0];
    pcm.extend((0..50000).flat_map(|i| [8_388_607 - i, -8_388_608 + i * 7]));
    let bytes: Vec<_> = pcm
        .iter()
        .flat_map(|s| s.to_le_bytes().into_iter().take(3))
        .collect();
    std::fs::write(&raw, bytes).unwrap();
    let expected: Vec<_> = pcm.iter().map(|&s| s as f32 / 8_388_608.0).collect();
    for (codec, name, rate) in [
        ("flac", "reference.flac", 44100),
        ("alac", "reference.m4a", 96000),
    ] {
        let path = dir.file(name);
        let result = Command::new("ffmpeg")
            .args([
                "-nostdin",
                "-v",
                "error",
                "-f",
                "s24le",
                "-ar",
                &rate.to_string(),
                "-ac",
                "2",
                "-i",
            ])
            .arg(&raw)
            .args(["-c:a", codec])
            .arg(&path)
            .status();
        if result
            .as_ref()
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
        {
            return;
        }
        assert!(result.unwrap().success());
        let mut d = decode::probe_file(&path).unwrap();
        let mut decoded = Vec::new();
        while !d.finished {
            decoded.extend(decode::decode_batch(&mut d, 7777).unwrap());
        }
        assert!(!d.aborted && !d.had_decode_errors);
        assert_eq!(d.sample_rate, rate);
        assert_eq!(d.source_format().bits, Some(24), "{codec}");
        assert_eq!(decoded.len(), expected.len(), "{codec}");
        assert!(decoded == expected, "{codec} decode");
        decode::seek_to_ms(&mut d, 250).unwrap();
        let tail = decode::decode_batch(&mut d, 2048).unwrap();
        assert!(
            !tail.is_empty() && expected[rate as usize / 2..].starts_with(&tail),
            "{codec} seek"
        );
        let mut chain = super::dsp::DspChain::new(rate);
        for block in decoded.chunks_mut(1024) {
            chain.process(block, 2);
            chain.apply_volume(block);
        }
        assert!(decoded == expected, "{codec} flat output");
    }
}

#[test]
fn normalization_uses_album_gain_and_respects_peaks() {
    let dir = Dir::new("replaygain");
    let path = dir.file("gain.flac");
    if !ffmpeg(
        &path,
        &[
            "-c:a",
            "flac",
            "-metadata",
            "REPLAYGAIN_TRACK_GAIN=+6.0 Db",
            "-metadata",
            "REPLAYGAIN_TRACK_PEAK=0.8",
            "-metadata",
            "REPLAYGAIN_ALBUM_GAIN=-4.5 dB",
            "-metadata",
            "REPLAYGAIN_ALBUM_PEAK=0.99",
        ],
    ) {
        return;
    }
    let decoder = decode::probe_file(&path).unwrap();
    let track = decoder.gains.for_playback(false);
    assert!((loudness::replay_gain(track) - 1.25).abs() < 1e-6);
    assert_eq!(decoder.gains.for_playback(true), Some(-4.5));
    let mut invalid = loudness::Gains::default();
    for (name, value) in [
        ("replaygain_track_gain", "NaN"),
        ("r128_track_gain", "32768"),
        ("replaygain_album_gain", "inf"),
        ("replaygain_track_peak", "-1"),
    ] {
        invalid.read(name, value);
    }
    assert_eq!(invalid.for_playback(true), None);
    invalid.read("R128_TRACK_GAIN", "-1536");
    assert_eq!(invalid.for_playback(true), Some(-1.0));
}

#[test]
fn server_gain_is_applied_once_on_each_deck() {
    let dir = Dir::new("server-gain-decks");
    let path = dir.file("tone.wav");
    let amplitude = 0.125;
    write_wav(
        &path,
        RATE,
        2,
        &sine(440.0, amplitude, 0, RATE as usize * 2),
    );
    let on_album = |id: &str, gain_db| {
        super::live::track(super::AudioTrack {
            path: path.to_str().unwrap().into(),
            stored: None,
            stored_bytes: None,
            id: id.into(),
            album: Some("album".into()),
            album_playback: Some(true),
            server_gain: Some(true),
            gain_db: Some(gain_db),
            delay_samples: None,
            padding_samples: None,
            audible_start_ms: None,
            audible_end_ms: None,
            edges: None,
        })
    };

    let rig = Rig::new();
    let window = RATE as usize / 10;
    let fade_frames = RATE as usize * FADE_MS as usize / 1000;
    let assert_gain = |expected: f32| {
        let dry = amplitude / 2.0_f32.sqrt();
        let actual = rms(&rig.render(window)) / dry;
        assert!(
            (actual - expected).abs() < 0.001,
            "gain {actual}, expected {expected}"
        );
    };
    rig.engine.set_crossfade(1.0, false, false, false);
    rig.engine.play(on_album("a", -6.0), 0.0);
    rig.playing();
    rig.render(fade_frames);
    assert_gain(10.0_f32.powf(-6.0 / 20.0));

    rig.engine.set_normalization(false);
    rig.engine.queue_next(Some(on_album("b", 6.0)));
    rig.until(5.0, |e| e.queued().as_deref() == Some("b"));
    rig.render(fade_frames);
    assert_gain(1.0);
    rig.engine.set_normalization(true);
    rig.render(fade_frames);
    assert_gain(10.0_f32.powf(-6.0 / 20.0));

    rig.until(5.0, |e| e.status().0 >= 1.5);
    assert_eq!(
        rig.engine.status().2.as_deref(),
        Some("a"),
        "same-album playback stays gapless"
    );
    rig.until(5.0, |e| e.status().2.as_deref() == Some("b"));
    assert_gain(10.0_f32.powf(6.0 / 20.0));

    rig.engine.set_normalization(false);
    rig.render(fade_frames);
    assert_gain(1.0);
}

#[test]
fn a_level_that_arrives_while_the_song_plays_fades_in() {
    let dir = Dir::new("late-level");
    let amplitude = 0.2;
    let path = dir.file("late.wav");
    write_wav(
        &path,
        RATE,
        2,
        &sine(440.0, amplitude, 0, RATE as usize * 6),
    );
    let rig = Rig::new();
    rig.engine.play(
        super::live::track(super::AudioTrack {
            path: path.to_str().unwrap().into(),
            stored: None,
            stored_bytes: None,
            id: "a".into(),
            album: None,
            album_playback: None,
            server_gain: Some(true),
            gain_db: None,
            delay_samples: None,
            padding_samples: None,
            audible_start_ms: None,
            audible_end_ms: None,
            edges: None,
        }),
        0.0,
    );
    rig.playing();
    let window = RATE as usize / 20;
    let gain = || rms(&rig.render(window)) / (amplitude / 2.0_f32.sqrt());
    // Rendering runs ahead of real time: a decoder that is late sounds like a step.
    std::thread::sleep(Duration::from_millis(300));
    rig.render(RATE as usize / 4);
    assert!((gain() - 1.0).abs() < 0.01);
    rig.engine.set_track_gain("a", -12.0);
    let target = 10.0_f32.powf(-12.0 / 20.0);
    let mut before = 1.0;
    for _ in 0..32 {
        let now = gain();
        assert!(now <= before + 0.01, "the level only falls");
        assert!(before - now < 0.05, "no step is audible: {before} to {now}");
        before = now;
    }
    assert!((before - target).abs() < 0.01, "gain {before}");
}

#[test]
fn server_gain_ignores_tags_even_when_missing_or_invalid() {
    let dir = Dir::new("server-gain-tags");
    let path = dir.file("gain.flac");
    if !ffmpeg(
        &path,
        &[
            "-c:a",
            "flac",
            "-metadata",
            "REPLAYGAIN_TRACK_GAIN=-6.0 dB",
            "-metadata",
            "REPLAYGAIN_ALBUM_GAIN=-12.0 dB",
        ],
    ) {
        return;
    }
    let mut decoder = decode::probe_file(&path).unwrap();
    let dry = rms(&decode::decode_batch(&mut decoder, 48_000).unwrap());

    for (server_gain, gain_db, expected_db) in [
        (false, Some(0.0), -12.0),
        (true, Some(0.0), 0.0),
        (true, Some(-96.0), -96.0),
        (true, None, 0.0),
        (true, Some(f64::NAN), 0.0),
        (true, Some(f64::INFINITY), 0.0),
        (true, Some(-96.000_001), 0.0),
        (true, Some(60.000_001), 0.0),
    ] {
        let rig = Rig::new();
        rig.engine.play(
            Track {
                album_playback: true,
                server_gain,
                gain_db,
                ..track(&path, "tagged")
            },
            0.0,
        );
        rig.playing();
        rig.render(RATE as usize * FADE_MS as usize / 1000);
        let actual = rms(&rig.render(RATE as usize / 5)) / dry;
        let expected = 10.0_f32.powf(expected_db / 20.0);
        assert!(
            (actual / expected - 1.0).abs() < 0.005,
            "server_gain={server_gain}, gain_db={gain_db:?}: gain {actual}, expected {expected}"
        );
    }
}

#[test]
fn opus_header_gain_applies_once_and_r128_is_optional() {
    let dir = Dir::new("opus-gain");
    let original = dir.file("original.opus");
    if !ffmpeg(
        &original,
        &[
            "-c:a",
            "libopus",
            "-metadata",
            "R128_TRACK_GAIN=-2048",
            "-metadata",
            "R128_ALBUM_GAIN=-2816",
        ],
    ) {
        return;
    }
    let quiet = dir.file("quiet.opus");
    assert!(
        Command::new("ffmpeg")
            .args(["-nostdin", "-v", "error", "-i"])
            .arg(&original)
            .args(["-c", "copy", "-bsf:a", "opus_metadata=gain=-1536"])
            .arg(&quiet)
            .status()
            .unwrap()
            .success()
    );
    let mut a = decode::probe_file(&original).unwrap();
    let mut b = decode::probe_file(&quiet).unwrap();
    let samples = decode::decode_batch(&mut a, 9600).unwrap();
    let attenuated = decode::decode_batch(&mut b, 9600).unwrap();
    assert!((rms(&attenuated) / rms(&samples) - 10_f32.powf(-6.0 / 20.0)).abs() < 0.0001);
    assert_eq!(b.gains.for_playback(false), Some(-3.0));
    assert_eq!(b.gains.for_playback(true), Some(-6.0));
}

/// Supply one absolute local path per line. Report indices, never private paths or tags.
#[test]
#[ignore = "requires an explicit local HEYA_AUDIO_MANIFEST and ffmpeg"]
fn check_audio_manifest() {
    use std::{io::Read, process::Stdio};
    let manifest =
        std::fs::read_to_string(std::env::var_os("HEYA_AUDIO_MANIFEST").unwrap()).unwrap();
    let mut total = 0;
    let mut compared = 0;
    let mut flagged = 0;
    let mut errors = Vec::new();
    for (index, line) in manifest.lines().enumerate() {
        let path = Path::new(line);
        assert!(path.is_absolute() && path.is_file());
        total += 1;
        let Ok(mut decoder) = decode::probe_file(path) else {
            errors.push((index, "probe"));
            continue;
        };
        let lossless = matches!(decoder.source_format().codec, "FLAC" | "ALAC");
        let mut reference = lossless.then(|| {
            Command::new("ffmpeg")
                .args([
                    "-nostdin",
                    "-v",
                    "quiet",
                    "-protocol_whitelist",
                    "file",
                    "-i",
                ])
                .arg(path)
                .args(["-map", "0:a:0", "-f", "f32le", "-"])
                .stdout(Stdio::piped())
                .spawn()
                .unwrap()
        });
        let mut scratch = Vec::new();
        let mut exact = true;
        let mut frames = 0;
        while !decoder.finished {
            let Ok(block) = decode::decode_batch(&mut decoder, 65536) else {
                errors.push((index, "decode"));
                break;
            };
            if let Some(child) = reference.as_mut() {
                scratch.resize(block.len() * 4, 0);
                if child
                    .stdout
                    .as_mut()
                    .unwrap()
                    .read_exact(&mut scratch)
                    .is_err()
                {
                    exact = false;
                } else if exact
                    && let Some(n) = scratch
                        .chunks_exact(4)
                        .zip(&block)
                        .position(|(s, f)| f32::from_le_bytes(s.try_into().unwrap()) != *f)
                {
                    eprintln!(
                        "Entry {index} first mismatch at frame {}",
                        frames + n / usize::from(decoder.channels)
                    );
                    exact = false;
                }
            }
            frames += block.len() / usize::from(decoder.channels);
        }
        if let Some(mut child) = reference {
            let tail =
                std::io::copy(&mut child.stdout.take().unwrap(), &mut std::io::sink()).unwrap();
            if !child.wait().unwrap().success() || !exact || tail != 0 {
                eprintln!("Entry {index} extra reference bytes {tail}");
                errors.push((index, "reference PCM"));
            } else {
                compared += 1;
            }
        }
        if decoder.aborted || decoder.had_decode_errors {
            eprintln!("Entry {index} reports incomplete or damaged packets");
            flagged += 1;
        }
        let decoded_ms = frames as u64 * 1000 / u64::from(decoder.sample_rate);
        if frames == 0
            || decoder
                .duration_ms()
                .is_some_and(|ms| ms.abs_diff(decoded_ms) > 100)
        {
            eprintln!(
                "Entry {index} decoded {frames} frames ({decoded_ms} ms), reported {:?} frames and {:?} ms, rate {}",
                decoder.num_frames,
                decoder.duration_ms(),
                decoder.sample_rate
            );
            errors.push((index, "duration"));
        }
    }
    eprintln!(
        "Audio manifest: {total} files, {compared} exact lossless streams, {flagged} with decoder warnings"
    );
    assert!(total > 0 && errors.is_empty(), "{errors:?}");
}

#[test]
fn flac_with_leading_id3_and_trailing_id3v1_keeps_the_last_frame() {
    fn decode(path: &Path) -> Vec<f32> {
        let mut d = decode::probe_file(path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
        let data = decode::decode_batch(&mut d, 260_000).unwrap();
        assert!(d.finished && !d.aborted && !d.had_decode_errors);
        assert_eq!(d.duration_ms(), Some(2100));
        data
    }
    let dir = Dir::new("id3-tail");
    let clean = dir.file("clean.flac");
    if !ffmpeg(&clean, &["-c:a", "flac"]) {
        return;
    }
    let expected = decode(&clean);
    assert_eq!(expected.len(), 100800 * 2);
    let wrapped = dir.file("wrapped.flac");
    let mut bytes = b"ID3\x04\x00\x00\x00\x00\x00\x10".to_vec();
    bytes.extend(b"TIT2\x00\x00\x00\x06\x00\x00\x03Title");
    bytes.extend(std::fs::read(&clean).unwrap());
    bytes.extend(b"TAG");
    bytes.extend([0; 125]);
    std::fs::write(&wrapped, bytes).unwrap();
    assert!(decode(&wrapped) == expected);
}

/// How the fake server answers a request for a piece of its file.
#[derive(Clone, Copy, PartialEq)]
enum Answer {
    Piece,
    /// The connection breaks off inside every piece.
    Cut,
    /// The connection closes without an answer, as from a proxy during a restart.
    Closed,
    /// The connection opens and nothing comes.
    Silent,
    Status(u16),
}

/// A server with one file, which answers range requests as told.
struct FakeServer {
    url: PathBuf,
    answer: Arc<Mutex<Answer>>,
    requests: Arc<Mutex<Vec<Instant>>>,
}

impl FakeServer {
    fn new(file: &Path) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/song", listener.local_addr().unwrap()).into();
        let bytes = Arc::new(std::fs::read(file).unwrap());
        let answer = Arc::new(Mutex::new(Answer::Piece));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let (told, seen) = (answer.clone(), requests.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (bytes, told, seen) = (bytes.clone(), told.clone(), seen.clone());
                std::thread::spawn(move || Self::reply(stream, &bytes, &told, &seen));
            }
        });
        Self {
            url,
            answer,
            requests,
        }
    }

    fn reply(
        mut stream: TcpStream,
        bytes: &[u8],
        told: &Mutex<Answer>,
        seen: &Mutex<Vec<Instant>>,
    ) {
        let mut range = None;
        for line in BufReader::new(stream.try_clone().unwrap()).lines() {
            let line = line.unwrap_or_default().to_ascii_lowercase();
            if let Some(value) = line.strip_prefix("range: bytes=") {
                let (from, to) = value.split_once('-').unwrap();
                range = Some((
                    from.parse::<usize>().unwrap(),
                    to.parse::<usize>().unwrap().min(bytes.len() - 1),
                ));
            }
            if line.is_empty() {
                break;
            }
        }
        let Some((from, to)) = range else { return };
        seen.lock().unwrap().push(Instant::now());
        let answer = *told.lock().unwrap();
        let head = |status: &str, length: usize| {
            format!(
                "HTTP/1.1 {status}\r\nContent-Length: {length}\r\n\
                 Content-Range: bytes {from}-{to}/{}\r\nConnection: close\r\n\r\n",
                bytes.len()
            )
        };
        let piece = &bytes[from..=to];
        let _ = match answer {
            Answer::Closed => Ok(()),
            Answer::Silent => {
                std::thread::sleep(Duration::from_secs(8));
                Ok(())
            }
            Answer::Status(code) => stream.write_all(head(&format!("{code} No"), 0).as_bytes()),
            Answer::Piece | Answer::Cut => stream
                .write_all(head("206 Partial Content", piece.len()).as_bytes())
                .and_then(|()| {
                    let sent = if answer == Answer::Cut {
                        piece.len().min(200_000)
                    } else {
                        piece.len()
                    };
                    stream.write_all(&piece[..sent])
                }),
        };
    }

    fn answers(&self, answer: Answer) {
        *self.answer.lock().unwrap() = answer;
    }

    fn asked(&self) -> usize {
        self.requests.lock().unwrap().len()
    }
}

fn song(dir: &Dir, name: &str, seconds: usize) -> PathBuf {
    let path = dir.file(name);
    write_wav(
        &path,
        RATE,
        2,
        &sine(441.0, 0.25, 0, RATE as usize * seconds),
    );
    path
}

impl Rig {
    fn failed(&self) -> bool {
        let updates = self.updates.lock().unwrap();
        updates.iter().any(|u| matches!(u, Update::Error { .. }))
    }

    /// Renders until the decoded audio runs out.
    fn dry(&self) {
        self.until(10.0, |e| e.state() == EngineState::Buffering);
    }
}

#[test]
fn an_outage_in_a_song_waits_and_goes_on_at_the_same_place() {
    let dir = Dir::new("outage");
    for outage in [Answer::Closed, Answer::Status(503), Answer::Status(500)] {
        let server = FakeServer::new(&song(&dir, "song.wav", 40));
        let rig = Rig::new();
        rig.engine.play(track(&server.url, "song"), 0.0);
        rig.playing();
        server.answers(outage);
        rig.dry();
        let stopped = rig.engine.status().0;
        assert!(stopped > 1.0 && stopped < 39.0, "{stopped}");
        std::thread::sleep(Duration::from_millis(700));
        rig.engine.render(BLOCK);
        assert_eq!(rig.engine.state(), EngineState::Buffering);
        assert_eq!(rig.engine.status().0, stopped);
        server.answers(Answer::Piece);
        rig.until(6.0, |e| e.state() == EngineState::Playing);
        let next = rig.engine.status().0;
        assert!((next - stopped).abs() < 0.1, "{stopped} then {next}");
        rig.until(20.0, |e| e.state() == EngineState::Stopped);
        assert!(rig.saw(|u| matches!(u, Update::Ended { .. })));
        assert!((rig.engine.status().0 - 40.0).abs() < 0.1);
        assert!(!rig.failed());
    }
}

#[test]
fn a_piece_that_breaks_off_is_not_the_end_of_the_song() {
    let dir = Dir::new("cut");
    let server = FakeServer::new(&song(&dir, "song.wav", 12));
    server.answers(Answer::Cut);
    let rig = Rig::new();
    rig.engine.play(track(&server.url, "song"), 0.0);
    let out = rig.until(30.0, |e| {
        e.state() == EngineState::Stopped && e.status().0 > 0.0
    });
    let sounded = out.chunks_exact(2).filter(|f| f[0].abs() > 1e-4).count();
    assert!(sounded > RATE as usize * 11, "{sounded} frames");
    assert!((rig.engine.status().0 - 12.0).abs() < 0.1);
    assert!(!rig.failed());
}

#[test]
fn a_new_play_a_skip_and_a_stop_end_the_wait_at_once() {
    let dir = Dir::new("move-on");
    let local = song(&dir, "local.wav", 20);
    for away in [Answer::Silent, Answer::Closed] {
        let server = FakeServer::new(&local);
        server.answers(away);
        let rig = Rig::new();
        // A play that waits gives way to another play.
        rig.engine.play(track(&server.url, "away"), 0.0);
        std::thread::sleep(Duration::from_millis(100));
        rig.engine.play(track(&local, "local"), 0.0);
        rig.until(1.0, |e| e.state() == EngineState::Playing);
        assert_eq!(rig.engine.status().2.as_deref(), Some("local"));
        // So does a queued song, which waits on the same thread.
        rig.engine.queue_next(Some(track(&server.url, "away")));
        std::thread::sleep(Duration::from_millis(100));
        rig.engine.play(track(&local, "again"), 0.0);
        rig.until(1.0, |e| e.status().2.as_deref() == Some("again"));
        assert!(!rig.failed());
    }
    // A stop ends the requests, before and after the song started to sound.
    for sounding in [false, true] {
        let server = FakeServer::new(&song(&dir, "long.wav", 40));
        let rig = Rig::new();
        if !sounding {
            server.answers(Answer::Closed);
        }
        rig.engine.play(track(&server.url, "away"), 0.0);
        if sounding {
            rig.playing();
            server.answers(Answer::Closed);
            rig.dry();
        } else {
            std::thread::sleep(Duration::from_millis(100));
        }
        rig.engine.stop();
        rig.engine.render(BLOCK);
        std::thread::sleep(Duration::from_millis(100));
        let asked = server.asked();
        std::thread::sleep(Duration::from_millis(1500));
        assert_eq!(server.asked(), asked);
        assert!(!rig.failed());
    }
}

#[test]
fn a_seek_during_an_outage_plays_from_the_new_place() {
    let dir = Dir::new("outage-seek");
    let server = FakeServer::new(&song(&dir, "song.wav", 60));
    let rig = Rig::new();
    rig.engine.play(track(&server.url, "song"), 0.0);
    rig.playing();
    server.answers(Answer::Closed);
    rig.dry();
    // The second seek arrives while the first one waits for the server.
    for seconds in [40.0, 50.0] {
        rig.engine.seek(seconds);
        rig.engine.render(BLOCK);
        std::thread::sleep(Duration::from_millis(100));
    }
    server.answers(Answer::Piece);
    rig.until(6.0, |e| e.state() == EngineState::Playing);
    let at = rig.engine.status().0;
    assert!((50.0..50.5).contains(&at), "{at}");
    rig.until(20.0, |e| e.state() == EngineState::Stopped);
    assert!((rig.engine.status().0 - 60.0).abs() < 0.1);
    assert!(!rig.failed());
}

#[test]
fn a_refusal_is_final_and_leaves_the_queued_song_ready() {
    let dir = Dir::new("refused");
    let next = song(&dir, "next.wav", 3);
    for status in [401, 403, 404, 409] {
        let server = FakeServer::new(&song(&dir, "song.wav", 40));
        let rig = Rig::new();
        rig.engine.play(track(&server.url, "song"), 0.0);
        rig.playing();
        rig.engine.queue_next(Some(track(&next, "next")));
        rig.until(5.0, |e| e.queued().is_some());
        server.answers(Answer::Status(status));
        let asked = server.asked();
        rig.until(10.0, |e| e.state() == EngineState::Stopped);
        assert!(rig.saw(|u| matches!(u, Update::Error { id: Some(id), .. } if id == "song")));
        assert!(server.asked() <= asked + 2, "{status} is not asked again");
        assert_eq!(rig.engine.queued().as_deref(), Some("next"));
        // Resume moves on to it.
        rig.engine.resume();
        rig.until(2.0, |e| e.status().2.as_deref() == Some("next"));
        assert_eq!(rig.engine.state(), EngineState::Playing);
        assert!(rig.saw(|u| matches!(u, Update::Track { id, .. } if id == "next")));
    }
}

#[test]
fn a_queued_song_that_fails_leaves_the_playing_one_alone() {
    let dir = Dir::new("next-refused");
    let server = FakeServer::new(&song(&dir, "next.wav", 40));
    let rig = Rig::new();
    rig.engine
        .play(track(&song(&dir, "song.wav", 10), "song"), 0.0);
    rig.playing();
    server.answers(Answer::Status(404));
    rig.engine.queue_next(Some(track(&server.url, "next")));
    assert!(rig.saw(|u| matches!(u, Update::PreloadFailed { id } if id == "next")));
    rig.render(BLOCK * 4);
    assert_eq!(rig.engine.state(), EngineState::Playing);
    assert_eq!(rig.engine.status().2.as_deref(), Some("song"));
    assert!(!rig.failed());
}
