//! File and server stream decoding with Symphonia 0.6: probe, decode batches of
//! interleaved f32, seek with discarded pre-roll, and fold any speaker
//! layout to stereo. Ported from Hibiki's `deck/decode.rs` and
//! `output/channelmap.rs`. Opus uses libopus and the optional HE-AAC
//! decoder uses Fraunhofer FDK AAC.

use std::{
    fs::File,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock},
};

use symphonia::core::audio::{
    Channels as ChannelDescriptor, GenericAudioBufferRef, Position as Channels,
};
use symphonia::core::codecs::audio::well_known::profiles::{
    CODEC_PROFILE_AAC_HE, CODEC_PROFILE_AAC_HE_V2,
};
use symphonia::core::codecs::audio::well_known::*;
use symphonia::core::codecs::audio::{AudioCodecParameters, AudioDecoder, AudioDecoderOptions};
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::well_known::FORMAT_ID_ISOMP4;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::meta::{MetadataOptions, RawValue, StandardTag};
use symphonia::core::packet::Packet;
use symphonia::core::units::{Duration, Time, TimeBase, Timestamp};

use super::filler;
use super::remote::Wait;
use super::stored::{Song, Stored};
use super::types::SourceFormat;
use symphonia::core::io::BufReader;
use symphonia_common::{
    apple::audio::alac::MagicCookie,
    xiph::audio::{flac::StreamInfo, opus::OpusHead},
};

#[cfg(feature = "he-aac")]
use super::he_aac::HeAac;

enum Decoder {
    Standard(Box<dyn AudioDecoder>),
    #[cfg(feature = "he-aac")]
    HeAac(Box<HeAac>),
}

impl Decoder {
    fn new(params: &AudioCodecParameters) -> Result<Self, String> {
        let options = AudioDecoderOptions::default();
        let registry = if params.codec == CODEC_ID_OPUS {
            static OPUS: LazyLock<CodecRegistry> = LazyLock::new(|| {
                let mut registry = CodecRegistry::new();
                registry.register_audio_decoder::<symphonia_adapter_libopus::OpusDecoder>();
                registry
            });
            &*OPUS
        } else {
            symphonia::default::get_codecs()
        };
        if params.codec == CODEC_ID_AAC && signals_he_aac(params) {
            #[cfg(feature = "he-aac")]
            {
                let config = params
                    .extra_data
                    .clone()
                    .ok_or("HE-AAC requires an AudioSpecificConfig")?;
                return Ok(Self::HeAac(Box::new(HeAac::new(config)?)));
            }
            #[cfg(not(feature = "he-aac"))]
            return Err("Unsupported AAC profile: HE-AAC requires the he-aac build feature".into());
        }
        registry
            .make_audio_decoder(params, &options)
            .map(Self::Standard)
            .map_err(|e| format!("Unsupported audio codec: {e}"))
    }

    fn decode(
        &mut self,
        packet: &Packet,
    ) -> symphonia::core::errors::Result<GenericAudioBufferRef<'_>> {
        match self {
            Self::Standard(decoder) => decoder.decode(packet),
            #[cfg(feature = "he-aac")]
            Self::HeAac(decoder) => decoder.decode(packet),
        }
    }

    fn configured_params<'a>(
        &'a self,
        _container: &'a AudioCodecParameters,
    ) -> &'a AudioCodecParameters {
        match self {
            Self::Standard(decoder) => decoder.codec_params(),
            #[cfg(feature = "he-aac")]
            Self::HeAac(_) => _container,
        }
    }

    fn reset(&mut self) -> Result<(), String> {
        match self {
            Self::Standard(decoder) => {
                decoder.reset();
                Ok(())
            }
            #[cfg(feature = "he-aac")]
            Self::HeAac(decoder) => decoder.reset(),
        }
    }
}

fn signals_he_aac(params: &AudioCodecParameters) -> bool {
    matches!(
        params.profile,
        Some(CODEC_PROFILE_AAC_HE | CODEC_PROFILE_AAC_HE_V2)
    ) || params.extra_data.as_deref().is_some_and(|asc| {
        let Some(first) = asc.first() else {
            return false;
        };
        // Explicit SBR or PS, or the sync extension after a two-byte AAC-LC configuration.
        matches!(first >> 3, 5 | 29)
            || (first >> 3 == 2
                && asc.get(2..5).is_some_and(|ext| {
                    u16::from_be_bytes([ext[0], ext[1]]) == ((0x2b7 << 5) | 5) && ext[2] & 0x80 != 0
                }))
    })
}

fn positional_layout(channels: &ChannelDescriptor) -> Result<Channels, String> {
    match channels {
        ChannelDescriptor::Positioned(layout) => Ok(*layout),
        ChannelDescriptor::Discrete(1) => Ok(Channels::FRONT_LEFT),
        ChannelDescriptor::Discrete(2) => Ok(Channels::FRONT_LEFT | Channels::FRONT_RIGHT),
        _ => Err("unsupported non-positional audio channel layout".into()),
    }
}

/// A decoder kept between batches.
pub struct DecoderSetup {
    pub format: Box<dyn FormatReader + 'static>,
    path: PathBuf,
    stored: Option<Stored>,
    /// How long reads from the server wait for it.
    pub wait: Arc<Wait>,
    decoder: Decoder,
    params: AudioCodecParameters,
    pub track_id: u32,
    pub sample_rate: u32,
    pub channels: u16,
    pub channel_layout: Channels,
    /// Playable frames the container states (encoder delay and padding excluded).
    pub num_frames: Option<u64>,
    pub gains: super::loudness::Gains,
    output_gain: f32,
    pub mixramp_start: Option<f32>,
    pub mixramp_end: Option<f32>,
    sample_buf: Option<Vec<f32>>,
    /// The stream ended.
    pub finished: bool,
    /// The stream ended early (truncated or unreadable).
    pub aborted: bool,
    pub had_decode_errors: bool,
    expected_end_ts: Option<Timestamp>,
    last_packet_end_ts: Timestamp,
    time_base: Option<TimeBase>,
    container_rate: u32,
    container_duration: Option<Duration>,
    seek_skip_samples: usize,
    seek_skip_seconds: Option<f64>,
    trim: Option<Trim>,
}

/// An encoded copy's added samples, as the server states them.
#[derive(Clone, Copy)]
struct Trim {
    delay: u32,
    /// Frames of the song itself, and how many are still to come.
    frames: u64,
    left: u64,
}

impl DecoderSetup {
    /// Play only the song in an AAC-LC file that decodes to `delay` samples
    /// before it and `padding` after it. What the file itself says goes first.
    pub fn trim(&mut self, delay: u32, padding: u32) {
        if self.trim.is_some() {
            return;
        }
        // The container can state the last frame as partial, but it decodes whole.
        let Some(frames) = self.num_frames.and_then(|stated| {
            stated
                .next_multiple_of(1024)
                .checked_sub(u64::from(delay) + u64::from(padding))
        }) else {
            return;
        };
        self.play_only(delay, frames);
    }

    /// Leave out what the encoder of an AAC-LC file added, as the file states it.
    fn leave_out(&mut self, song: filler::Song) {
        if self.params.codec != CODEC_ID_AAC
            || signals_he_aac(&self.params)
            || self.sample_rate != self.container_rate
        {
            return;
        }
        let whole = self.num_frames.map(|n| n.next_multiple_of(1024));
        let after = whole.and_then(|n| n.checked_sub(u64::from(song.delay)));
        if let Some(frames) = match (song.frames, after) {
            // A much shorter length is a cut or a mistake: play to the end.
            (Some(stated), Some(after)) if after.saturating_sub(stated) <= filler::MOST => {
                Some(stated.min(after))
            }
            (_, after) => after,
        } {
            self.play_only(song.delay, frames);
        }
    }

    fn play_only(&mut self, delay: u32, frames: u64) {
        self.num_frames = Some(frames);
        self.trim = Some(Trim {
            delay,
            frames,
            left: frames,
        });
        self.seek_skip_seconds = Some(f64::from(delay) / f64::from(self.container_rate));
    }

    /// The demuxer has no more packets. That is the end of the song only when
    /// every read succeeded and the stated end was reached.
    fn end(&mut self) {
        self.finished = true;
        self.aborted = self.wait.lost()
            || self
                .expected_end_ts
                .is_some_and(|end| self.last_packet_end_ts < end);
    }

    /// The duration in milliseconds, when the container states it.
    pub fn duration_ms(&self) -> Option<u64> {
        self.num_frames
            .map(|frames| frames.saturating_mul(1000) / u64::from(self.container_rate))
            .or_else(|| {
                let time = self.time_base?.calc_duration(self.container_duration?)?;
                u64::try_from(time.as_millis()).ok()
            })
    }

    pub fn source_format(&self) -> SourceFormat {
        let params = self.decoder.configured_params(&self.params);
        SourceFormat {
            codec: if params.codec == CODEC_ID_AAC && signals_he_aac(params) {
                "HE-AAC"
            } else {
                codec_name(params.codec)
            },
            sample_rate: self.sample_rate,
            channels: self.channels,
            bits: source_bits(params),
        }
    }
}

// Use the encoded depth, never infer it from the PCM buffer type.
fn source_bits(params: &AudioCodecParameters) -> Option<u32> {
    if params.codec == CODEC_ID_ALAC
        && let Some(data) = params.extra_data.as_deref()
        && let Ok(cookie) = MagicCookie::read(data)
    {
        return Some(u32::from(cookie.bit_depth));
    }
    params
        .bits_per_sample
        .filter(|bits| *bits > 0 && *bits <= 64)
}

// Some MP4 tracks declare zero frames even when FLAC STREAMINFO is complete.
fn playable_frames(frames: Option<u64>, params: &AudioCodecParameters) -> Option<u64> {
    let count = frames.filter(|n| *n > 0);
    if count.is_some() || params.codec != CODEC_ID_FLAC {
        return count;
    }
    StreamInfo::read(&mut BufReader::new(params.extra_data.as_deref()?))
        .ok()?
        .n_samples
}

// The libopus adapter handles pre-skip but leaves OpusHead gain to us.
// This is part of decoding, independent of optional loudness normalization.
fn output_gain(params: &AudioCodecParameters) -> f32 {
    if params.codec == CODEC_ID_OPUS
        && let Some(header) = params.extra_data.as_deref()
        && let Ok(head) = OpusHead::read(&mut BufReader::new(header), 15)
    {
        return 10_f32.powf(f32::from(head.gain) / (20.0 * 256.0));
    }
    1.0
}

/// Opens a file. A stream from the server fails at its first missing answer.
pub fn probe_file(path: &Path) -> Result<DecoderSetup, String> {
    probe(path, None, Arc::default())
}

/// Probe on the decoder thread. Keep network I/O off the audio callback.
pub fn probe(
    path: &Path,
    stored: Option<&Stored>,
    wait: Arc<Wait>,
) -> Result<DecoderSetup, String> {
    wait.restart();
    let mut hint = Hint::new();
    let (mss, edit) = if let Some(url) = super::remote::url(path) {
        match stored {
            Some(stored) => super::source::stream(Song::open(stored.clone(), url, wait.clone())?)?,
            None => super::source::stream(super::remote::Remote::open(url, wait.clone())?)?,
        }
    } else {
        let file = File::open(path).map_err(|e| format!("Cannot open {}: {e}", path.display()))?;
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(&ext.to_ascii_lowercase());
        }
        super::source::stream(file)?
    };
    // Symphonia 0.6 always trims encoder delay and padding (gapless).
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|e| format!("Unrecognized audio file: {e}"))?;
    let track = format
        .first_track_known_codec(TrackType::Audio)
        .ok_or("The file has no audio track")?;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or("The audio track has no codec parameters")?
        .clone();
    let container_rate = params
        .sample_rate
        .ok_or("The audio track has no sample rate")?;
    let descriptor = params
        .channels
        .clone()
        .unwrap_or_else(|| (Channels::FRONT_LEFT | Channels::FRONT_RIGHT).into());
    let channel_layout = positional_layout(&descriptor)?;
    let channels = channel_layout.iter().count() as u16;
    if !(8000..=768000).contains(&container_rate) || !(1..=32).contains(&channels) {
        return Err("Unsupported audio sample rate or channel count".into());
    }
    let num_frames = playable_frames(track.num_frames, &params);
    let track_id = track.id;
    let time_base = track.time_base;
    let container_duration = track.duration.filter(|duration| duration.get() > 0);
    let expected_end_ts =
        container_duration.map(|d| Timestamp::new(track.start_ts.get().max(0)).saturating_add(d));
    let start_ts = track.start_ts;
    let decoder = Decoder::new(&params)?;
    let configured = decoder.configured_params(&params);
    let sample_rate = configured.sample_rate.unwrap_or(container_rate);
    let channel_layout = configured
        .channels
        .as_ref()
        .map(positional_layout)
        .transpose()?
        .unwrap_or(channel_layout);
    let tags = track_tags(format.as_mut(), track_id);
    if wait.lost() {
        return Err("The audio stream broke off".into());
    }
    let mut setup = DecoderSetup {
        format,
        path: path.to_path_buf(),
        stored: stored.cloned(),
        wait,
        decoder,
        output_gain: output_gain(&params),
        params,
        track_id,
        sample_rate,
        channels: channel_layout.iter().count() as u16,
        channel_layout,
        num_frames,
        gains: tags.gains,
        mixramp_start: tags.start,
        mixramp_end: tags.end,
        sample_buf: None,
        finished: false,
        aborted: false,
        had_decode_errors: false,
        expected_end_ts,
        last_packet_end_ts: start_ts,
        time_base,
        container_rate,
        container_duration,
        seek_skip_samples: 0,
        seek_skip_seconds: None,
        trim: None,
    };
    if let Some(song) = edit.or(tags.song) {
        setup.leave_out(song);
    }
    Ok(setup)
}

#[derive(Default)]
struct TrackTags {
    gains: super::loudness::Gains,
    start: Option<f32>,
    end: Option<f32>,
    song: Option<filler::Song>,
}

fn track_tags(format: &mut dyn FormatReader, track_id: u32) -> TrackTags {
    let mut metadata = format.metadata();
    let mut tags = TrackTags::default();
    let Some(revision) = metadata.skip_to_latest() else {
        return tags;
    };
    let per_track = revision
        .per_track
        .iter()
        .filter(|t| t.track_id == u64::from(track_id))
        .flat_map(|t| &t.metadata.tags);
    for tag in revision.media.tags.iter().chain(per_track) {
        match &tag.std {
            Some(StandardTag::ReplayGainTrackGain(v)) => {
                tags.gains.read("replaygain_track_gain", v)
            }
            Some(StandardTag::ReplayGainTrackPeak(v)) => {
                tags.gains.read("replaygain_track_peak", v)
            }
            Some(StandardTag::ReplayGainAlbumGain(v)) => {
                tags.gains.read("replaygain_album_gain", v)
            }
            Some(StandardTag::ReplayGainAlbumPeak(v)) => {
                tags.gains.read("replaygain_album_peak", v)
            }
            _ => {}
        }
        let key = if tag.raw.key == "TXXX" {
            tag.raw
                .sub_fields
                .as_deref()
                .unwrap_or_default()
                .iter()
                .find_map(|field| match &field.value {
                    RawValue::String(value) if field.field == "DESCRIPTION" => Some(value.as_str()),
                    _ => None,
                })
                .unwrap_or_default()
        } else {
            tag.raw.key.rsplit(':').next().unwrap_or_default()
        };
        let value = match &tag.raw.value {
            RawValue::String(value) => value.as_str(),
            RawValue::StringList(values) => values.first().map_or("", String::as_str),
            _ => continue,
        };
        tags.gains.read(key, value);
        if tags.start.is_none() && key.eq_ignore_ascii_case("mixramp_start") {
            tags.start = super::crossfade::ramp_time(value);
        } else if tags.end.is_none() && key.eq_ignore_ascii_case("mixramp_end") {
            tags.end = super::crossfade::ramp_time(value);
        } else if tags.song.is_none() && key.eq_ignore_ascii_case("iTunSMPB") {
            tags.song = filler::tag(value);
        }
    }
    tags
}

/// Seeks so that the next samples start at `position_ms`. Accurate seeks
/// land on a packet before the target: its pre-roll is decoded and dropped.
pub fn seek_to_ms(setup: &mut DecoderSetup, position_ms: u64) -> Result<(), String> {
    if setup.wait.lost()
        || (setup.finished && setup.format.format_info().format == FORMAT_ID_ISOMP4)
    {
        // The ISO MP4 reader can locate a sample after EOF but its atom
        // iterator can no longer read it. Reopen before seeking back. A read
        // that gave up can leave any reader in the middle of a packet.
        let (trim, num_frames) = (setup.trim, setup.num_frames);
        *setup = probe(&setup.path, setup.stored.as_ref(), setup.wait.clone())?;
        (setup.trim, setup.num_frames) = (trim, num_frames);
    }
    // Let the overlap filters and Opus predictor warm up before the target.
    let seek_ms = if matches!(
        setup.params.codec,
        CODEC_ID_AAC | CODEC_ID_MP3 | CODEC_ID_OPUS
    ) {
        position_ms.saturating_sub(160)
    } else {
        position_ms
    };
    let seeked = setup
        .format
        .seek(
            SeekMode::Accurate,
            SeekTo::Time {
                time: Time::from_millis_u64(seek_ms),
                track_id: Some(setup.track_id),
            },
        )
        .map_err(|e| format!("Seek failed: {e}"))?;
    if setup.params.codec == CODEC_ID_OPUS {
        let mut params = setup.params.clone();
        if seeked.actual_ts.get() > 0
            && let Some(header) = params
                .extra_data
                .as_deref_mut()
                .filter(|header| header.starts_with(b"OpusHead"))
            && let Some(pre_skip) = header.get_mut(10..12)
        {
            pre_skip.fill(0);
        }
        setup.decoder = Decoder::new(&params)?;
    } else {
        setup.decoder.reset()?;
    }
    setup.finished = false;
    setup.aborted = false;
    setup.had_decode_errors = false;
    setup.last_packet_end_ts = seeked.actual_ts;
    let delta = seeked
        .required_ts
        .get()
        .saturating_sub(seeked.actual_ts.get().max(0))
        .max(0) as u64;
    let delta_seconds = match setup.time_base {
        Some(base) => base
            .calc_duration(Duration::new(delta))
            .map(|t| t.as_secs_f64())
            .unwrap_or(0.0),
        None => delta as f64 / f64::from(setup.container_rate),
    };
    setup.seek_skip_samples = 0;
    let mut skip = delta_seconds + position_ms.saturating_sub(seek_ms) as f64 / 1000.0;
    if let Some(trim) = &mut setup.trim {
        skip += f64::from(trim.delay) / f64::from(setup.container_rate);
        let position = position_ms.saturating_mul(u64::from(setup.container_rate)) / 1000;
        trim.left = trim.frames.saturating_sub(position);
    }
    setup.seek_skip_seconds = Some(skip);
    Ok(())
}

/// Decodes up to about `max_samples` interleaved samples; empty at the end.
pub fn decode_batch(setup: &mut DecoderSetup, max_samples: usize) -> Result<Vec<f32>, String> {
    decode_batch_interruptible(setup, max_samples, || false)
}

/// As [`decode_batch`], checking `interrupted` between packets.
pub fn decode_batch_interruptible(
    setup: &mut DecoderSetup,
    max_samples: usize,
    mut interrupted: impl FnMut() -> bool,
) -> Result<Vec<f32>, String> {
    if setup.finished {
        return Ok(Vec::new());
    }
    let mut batch = Vec::with_capacity(max_samples);
    while batch.len() < max_samples {
        if interrupted() {
            return Ok(Vec::new());
        }
        let packet = match setup.format.next_packet() {
            Ok(Some(p)) => p,
            Ok(None) => {
                setup.end();
                break;
            }
            Err(symphonia::core::errors::Error::IoError(ref e))
                if e.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                setup.end();
                break;
            }
            Err(_) => {
                setup.finished = true;
                setup.aborted = true;
                break;
            }
        };
        if packet.track_id != setup.track_id {
            continue;
        }
        setup.last_packet_end_ts = packet.pts.saturating_add(packet.dur);
        let decoded = match setup.decoder.decode(&packet) {
            Ok(d) => d,
            Err(symphonia::core::errors::Error::DecodeError(_)) => {
                setup.had_decode_errors = true;
                continue;
            }
            Err(_) => {
                setup.finished = true;
                setup.aborted = true;
                break;
            }
        };
        let spec = decoded.spec();
        let layout = positional_layout(spec.channels())?;
        if setup.sample_buf.is_none() {
            if !(8000..=768000).contains(&spec.rate())
                || !(1..=32).contains(&spec.channels().count())
            {
                return Err("Unsupported decoded audio format".into());
            }
            setup.sample_rate = spec.rate();
            setup.channels = spec.channels().count() as u16;
            setup.channel_layout = layout;
        } else if spec.rate() != setup.sample_rate || layout != setup.channel_layout {
            return Err("The audio format changed during decoding".into());
        }
        let buf = setup.sample_buf.get_or_insert_with(Vec::new);
        decoded.copy_to_vec_interleaved(buf);
        if let Some(seconds) = setup.seek_skip_seconds.take() {
            setup.seek_skip_samples = ((seconds * f64::from(spec.rate())).round() as usize)
                .saturating_mul(spec.channels().count());
        }
        let skip = setup.seek_skip_samples.min(buf.len());
        setup.seek_skip_samples -= skip;
        let mut take = buf.len() - skip;
        if let Some(trim) = &mut setup.trim {
            let channels = spec.channels().count();
            take = take.min(usize::try_from(trim.left).unwrap_or(usize::MAX) * channels);
            trim.left -= (take / channels) as u64;
            setup.finished = trim.left == 0;
        }
        batch.extend_from_slice(&buf[skip..skip + take]);
        if setup.finished {
            break;
        }
    }
    for sample in &mut batch {
        *sample *= setup.output_gain;
        if !sample.is_finite() {
            *sample = 0.0;
        }
    }
    Ok(batch)
}

fn codec_name(codec: symphonia::core::codecs::audio::AudioCodecId) -> &'static str {
    match codec {
        CODEC_ID_FLAC => "FLAC",
        CODEC_ID_MP3 => "MP3",
        CODEC_ID_MP2 => "MP2",
        CODEC_ID_MP1 => "MP1",
        CODEC_ID_AAC => "AAC",
        CODEC_ID_OPUS => "Opus",
        CODEC_ID_VORBIS => "Vorbis",
        CODEC_ID_ALAC => "ALAC",
        _ => "PCM",
    }
}

/// Folds a speaker layout to stereo (ITU-R BS.775 Lo/Ro for 5.1; LFE
/// omitted). Runs on decoder threads, before resampling.
pub struct StereoDownmix {
    weights: Vec<[f32; 2]>,
    passthrough: bool,
}

impl StereoDownmix {
    pub fn new(layout: Channels) -> Result<Self, String> {
        if layout.is_empty() || layout.iter().count() > 32 {
            return Err("Unsupported audio channel layout".into());
        }
        let mono = layout.iter().count() == 1;
        let left_surrounds = (layout & (Channels::REAR_LEFT | Channels::SIDE_LEFT))
            .iter()
            .count()
            .max(1);
        let right_surrounds = (layout & (Channels::REAR_RIGHT | Channels::SIDE_RIGHT))
            .iter()
            .count()
            .max(1);
        let s = std::f32::consts::FRAC_1_SQRT_2;
        let weights = layout
            .iter()
            .map(|channel| {
                if mono {
                    return [1.0, 1.0];
                }
                match channel {
                    Channels::FRONT_LEFT => [1.0, 0.0],
                    Channels::FRONT_RIGHT => [0.0, 1.0],
                    Channels::FRONT_CENTER
                    | Channels::BOTTOM_FRONT_CENTER
                    | Channels::TOP_FRONT_CENTER => [s, s],
                    Channels::REAR_LEFT | Channels::SIDE_LEFT => {
                        [s / (left_surrounds as f32).sqrt(), 0.0]
                    }
                    Channels::REAR_RIGHT | Channels::SIDE_RIGHT => {
                        [0.0, s / (right_surrounds as f32).sqrt()]
                    }
                    Channels::FRONT_LEFT_CENTER
                    | Channels::FRONT_LEFT_WIDE
                    | Channels::TOP_FRONT_LEFT
                    | Channels::TOP_SIDE_LEFT
                    | Channels::BOTTOM_FRONT_LEFT
                    | Channels::TOP_REAR_LEFT => [s, 0.0],
                    Channels::FRONT_RIGHT_CENTER
                    | Channels::FRONT_RIGHT_WIDE
                    | Channels::TOP_FRONT_RIGHT
                    | Channels::TOP_SIDE_RIGHT
                    | Channels::BOTTOM_FRONT_RIGHT
                    | Channels::TOP_REAR_RIGHT => [0.0, s],
                    Channels::REAR_CENTER | Channels::TOP_CENTER | Channels::TOP_REAR_CENTER => {
                        [0.5, 0.5]
                    }
                    Channels::LFE1 | Channels::LFE2 => [0.0, 0.0],
                    _ => [s, s],
                }
            })
            .collect();
        Ok(Self {
            weights,
            passthrough: layout == Channels::FRONT_LEFT | Channels::FRONT_RIGHT,
        })
    }

    pub fn process(&self, samples: Vec<f32>) -> Result<Vec<f32>, String> {
        if samples.len() % self.weights.len() != 0 {
            return Err("Incomplete decoded audio frame".into());
        }
        if self.passthrough {
            return Ok(samples);
        }
        let mut stereo = Vec::with_capacity(samples.len() / self.weights.len() * 2);
        for frame in samples.chunks_exact(self.weights.len()) {
            let mut out = [0.0_f64; 2];
            for (&sample, gain) in frame.iter().zip(&self.weights) {
                if sample.is_finite() {
                    out[0] += f64::from(sample) * f64::from(gain[0]);
                    out[1] += f64::from(sample) * f64::from(gain[1]);
                }
            }
            stereo.extend(out.map(|v| v.clamp(-(f32::MAX as f64), f32::MAX as f64) as f32));
        }
        Ok(stereo)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_container_duration_falls_back_to_flac_streaminfo() {
        let mut info = [0u8; 34];
        info[..4].copy_from_slice(&[0x10, 0, 0x10, 0]);
        // 96 kHz, stereo, 24 bits, 2 seconds.
        let packed = (96_000u64 << 44) | (1 << 41) | (23 << 36) | 192_000;
        info[10..18].copy_from_slice(&packed.to_be_bytes());
        let mut params = AudioCodecParameters::new();
        params
            .for_codec(CODEC_ID_FLAC)
            .with_extra_data(Box::new(info));
        assert_eq!(playable_frames(Some(0), &params), Some(192_000));
        assert_eq!(playable_frames(None, &params), Some(192_000));
        assert_eq!(playable_frames(Some(48_000), &params), Some(48_000));
        params.for_codec(CODEC_ID_AAC);
        assert_eq!(playable_frames(Some(0), &params), None);
    }
}
