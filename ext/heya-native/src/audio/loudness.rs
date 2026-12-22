//! Loudness normalization: ReplayGain-compatible gain from a file's tags or
//! an EBU R128 measurement (-18 LUFS reference). Ported from Hibiki's
//! `audio_engine/loudness.rs`.

use std::path::Path;

use ebur128::{Channel, EbuR128, Mode};
use symphonia::core::audio::Position as Channels;

use super::decode;

/// ReplayGain 2.0 reference loudness in LUFS.
pub const REFERENCE_LUFS: f64 = -18.0;

#[derive(Default)]
pub struct Gains {
    track: Level,
    album: Level,
}

#[derive(Default)]
struct Level {
    replay: Option<f32>,
    r128: Option<i16>,
    peak: Option<f32>,
}

fn peak_safe(db: f32, peak: Option<f32>) -> f32 {
    peak.map_or(db, |p| db.min(-20.0 * p.log10()))
}

impl Level {
    fn db(&self) -> Option<f32> {
        // RFC 7845 section 5.2 uses a -23 LUFS reference and signed Q7.8.
        self.replay.or_else(|| {
            self.r128
                .map(|q| f32::from(q) / 256.0 + (REFERENCE_LUFS + 23.0) as f32)
        })
    }
}

impl Gains {
    pub fn read(&mut self, key: &str, value: &str) {
        let value = value.trim();
        if key.eq_ignore_ascii_case("r128_track_gain")
            || key.eq_ignore_ascii_case("r128_album_gain")
        {
            let level = if key.eq_ignore_ascii_case("r128_album_gain") {
                &mut self.album
            } else {
                &mut self.track
            };
            level.r128 = level.r128.or_else(|| value.parse().ok());
            return;
        }
        let (level, peak) = if key.eq_ignore_ascii_case("replaygain_track_gain") {
            (&mut self.track, false)
        } else if key.eq_ignore_ascii_case("replaygain_album_gain") {
            (&mut self.album, false)
        } else if key.eq_ignore_ascii_case("replaygain_track_peak") {
            (&mut self.track, true)
        } else if key.eq_ignore_ascii_case("replaygain_album_peak") {
            (&mut self.album, true)
        } else {
            return;
        };
        if peak {
            level.peak = level.peak.or_else(|| {
                value
                    .parse::<f32>()
                    .ok()
                    .filter(|v| v.is_finite() && *v > 0.0)
            });
        } else {
            let value = match value.split_at_checked(value.len().saturating_sub(2)) {
                Some((v, unit)) if unit.eq_ignore_ascii_case("db") => v.trim_end(),
                _ => value,
            };
            level.replay = level
                .replay
                .or_else(|| value.parse().ok().filter(|v| (-96.0..=60.0).contains(v)));
        }
    }

    pub fn for_playback(&self, album: bool) -> Option<f32> {
        if album && let Some(gain) = self.album.db() {
            return Some(peak_safe(gain, self.album.peak.or(self.track.peak)));
        }
        self.track.db().map(|gain| peak_safe(gain, self.track.peak))
    }
}

/// The linear gain of a dB adjustment; 1 when unknown.
pub fn replay_gain(db: Option<f32>) -> f32 {
    db.filter(|v| v.is_finite())
        .map_or(1.0, |v| 10.0_f32.powf(v.clamp(-96.0, 60.0) / 20.0))
}

/// Measures a file's integrated loudness and returns the gain in dB that
/// brings it to the reference. Stops early when `is_current` turns false.
pub fn analyze_file(path: &Path, is_current: impl Fn() -> bool) -> Result<f32, String> {
    let mut decoder = decode::probe_file(path)?;
    let expected_frames = decoder.num_frames;
    let mut meter: Option<EbuR128> = None;
    let mut total_frames = 0_u64;
    while !decoder.finished {
        if !is_current() {
            return Err("analysis cancelled".into());
        }
        let samples = decode::decode_batch(&mut decoder, 262144)?;
        if decoder.aborted || decoder.had_decode_errors {
            return Err("Incomplete audio cannot be measured".into());
        }
        if samples.is_empty() {
            continue;
        }
        if meter.is_none() {
            let mut m = EbuR128::new(
                decoder.channels as u32,
                decoder.sample_rate,
                Mode::I | Mode::HISTOGRAM | Mode::TRUE_PEAK,
            )
            .map_err(|e| format!("ebur128: {e}"))?;
            m.set_channel_map(&channel_map(decoder.channel_layout))
                .map_err(|e| format!("channel map: {e}"))?;
            meter = Some(m);
        }
        let frames = samples.len() / decoder.channels as usize;
        meter
            .as_mut()
            .unwrap()
            .add_frames_f32(&samples)
            .map_err(|e| format!("add frames: {e}"))?;
        total_frames += frames as u64;
    }
    if expected_frames.is_some_and(|expected| total_frames < expected) {
        return Err("Incomplete audio cannot be measured".into());
    }
    let meter = meter.ok_or("No decodable audio to measure")?;
    let loudness = meter
        .loudness_global()
        .map_err(|e| format!("loudness: {e}"))?;
    if !loudness.is_finite() {
        return Err("No integrated loudness".into());
    }
    let peak = (0..u32::from(decoder.channels))
        .filter_map(|ch| meter.true_peak(ch).ok())
        .filter(|p| p.is_finite() && *p > 0.0)
        .reduce(f64::max);
    Ok(peak_safe(
        (REFERENCE_LUFS - loudness) as f32,
        peak.map(|p| p as f32),
    ))
}

fn channel_map(layout: Channels) -> Vec<Channel> {
    layout
        .iter()
        .map(|speaker| match speaker {
            Channels::LFE1 | Channels::LFE2 => Channel::Unused,
            Channels::REAR_LEFT | Channels::SIDE_LEFT => Channel::LeftSurround,
            Channels::REAR_RIGHT | Channels::SIDE_RIGHT => Channel::RightSurround,
            Channels::FRONT_RIGHT => Channel::Right,
            Channels::FRONT_CENTER => Channel::Center,
            _ => Channel::Left,
        })
        .collect()
}
