//! The device output: a thread that owns a cpal stream of the default
//! device on macOS, Windows, and Linux, renders the callback state into it, pauses
//! the stream while nothing sounds, and reopens it after a device failure.
//! Elsewhere there is no output and the engine reports itself unavailable.
//! Simplified from Hibiki's `audio_engine/output/` (owner, device_render).

use std::sync::{Arc, Mutex};

use super::callback::{AudioCallbackState, SharedAtomics};

/// The running output. Dropping it stops the stream and its thread.
pub struct Output {
    stop: Arc<std::sync::atomic::AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl Drop for Output {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::Release);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod device {
    use std::{
        sync::{
            Arc, Mutex,
            atomic::{AtomicBool, AtomicU8, Ordering},
        },
        time::{Duration, Instant},
    };

    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{Device, FromSample, SampleFormat, SizedSample, Stream, StreamConfig, SupportedStreamConfig};

    use super::super::callback::{AudioCallbackState, SharedAtomics};
    use super::super::device_rate::DeviceRate;

    /// Stereo frames rendered per callback chunk.
    const CHUNK_FRAMES: usize = 2048;
    /// How long the output stays open with nothing to play.
    const IDLE_PAUSE: Duration = Duration::from_secs(2);
    const DEVICE_POLL: Duration = Duration::from_millis(750);
    const STREAMING: u8 = 0;
    const FADING_OUT: u8 = 1;
    const SILENT: u8 = 2;
    const FAILED: u8 = 3;

    /// Why no output device plays, if none does.
    pub fn unavailable() -> Option<String> {
        preferred_device().err()
    }

    fn preferred_device() -> Result<(Device, SupportedStreamConfig), String> {
        let host = cpal::default_host();
        let default = host.default_output_device().ok_or("no audio output device");
        let configured = |device: Device| {
            let config = device.default_output_config().map_err(|e| format!("audio output: {e}"))?;
            if !(8000..=768000).contains(&config.sample_rate()) || config.channels() == 0 {
                return Err("unsupported device audio rate or channels".into());
            }
            Ok((device, config))
        };
        let result = default.map_err(str::to_string).and_then(configured);
        #[cfg(target_os = "linux")]
        if result.is_err() {
            // CPAL uses ALSA. Honor its configured default first, then use an
            // installed sound-server PCM when the default cannot be opened.
            for name in ["pipewire", "pulse"] {
                let id = cpal::DeviceId::new(host.id(), name);
                if let Some(device) = host.device_by_id(&id)
                    && let Ok(pair) = configured(device)
                {
                    return Ok(pair);
                }
            }
        }
        result
    }

    /// The default device's rate, at least 44.1 kHz; 48 kHz when unknown.
    pub fn mix_rate() -> u32 {
        preferred_device()
            .ok()
            .map(|(_, config)| config.sample_rate().max(44100))
            .unwrap_or(48000)
    }

    fn open(
        device: &Device,
        supported: SupportedStreamConfig,
        state: &Arc<Mutex<AudioCallbackState>>,
        rate: u32,
        signal: Arc<AtomicU8>,
    ) -> Result<Stream, String> {
        let config = supported.config();
        let s = state.clone();
        let stream = match supported.sample_format() {
            SampleFormat::F32 => build::<f32>(device, config, rate, s, signal),
            SampleFormat::F64 => build::<f64>(device, config, rate, s, signal),
            SampleFormat::I8 => build::<i8>(device, config, rate, s, signal),
            SampleFormat::I16 => build::<i16>(device, config, rate, s, signal),
            SampleFormat::I24 => build::<cpal::I24>(device, config, rate, s, signal),
            SampleFormat::I32 => build::<i32>(device, config, rate, s, signal),
            SampleFormat::I64 => build::<i64>(device, config, rate, s, signal),
            SampleFormat::U8 => build::<u8>(device, config, rate, s, signal),
            SampleFormat::U16 => build::<u16>(device, config, rate, s, signal),
            SampleFormat::U24 => build::<cpal::U24>(device, config, rate, s, signal),
            SampleFormat::U32 => build::<u32>(device, config, rate, s, signal),
            SampleFormat::U64 => build::<u64>(device, config, rate, s, signal),
            other => return Err(format!("unsupported output sample format {other}")),
        }
        .map_err(|e| format!("audio output stream: {e}"))?;
        stream.play().map_err(|e| format!("audio output play: {e}"))?;
        Ok(stream)
    }

    fn build<T: SizedSample + FromSample<f32>>(
        device: &Device,
        config: StreamConfig,
        mix_rate: u32,
        state: Arc<Mutex<AudioCallbackState>>,
        signal: Arc<AtomicU8>,
    ) -> Result<Stream, cpal::Error> {
        let channels = usize::from(config.channels.max(1));
        let device_rate = config.sample_rate;
        let mut adapter = (mix_rate != device_rate).then(|| DeviceRate::new(mix_rate, device_rate, CHUNK_FRAMES));
        let fade_frames = (device_rate / 200).max(1) as usize;
        let mut fade = 0_usize;
        let mut stereo = vec![0.0_f32; CHUNK_FRAMES * 2];
        let failure = signal.clone();
        device.build_output_stream(
            config,
            move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
                let frames = data.len() / channels;
                let mut done = 0;
                while done < frames {
                    let status = signal.load(Ordering::Acquire);
                    let fade_out = status == FADING_OUT;
                    if status == SILENT || status == FAILED {
                        break;
                    }
                    let mut n = (frames - done).min(CHUNK_FRAMES);
                    if fade_out {
                        n = n.min(fade);
                    }
                    let pcm = &mut stereo[..n * 2];
                    // Never wait: the control side does not hold this lock
                    // while a stream renders.
                    match state.try_lock() {
                        Ok(mut s) => {
                            if let Some(adapter) = &mut adapter {
                                adapter.render(pcm, |input| {
                                    for chunk in input.chunks_mut(CHUNK_FRAMES * 2) {
                                        s.process_callback(chunk);
                                    }
                                });
                            } else {
                                s.process_callback(pcm);
                            }
                        }
                        Err(_) => pcm.fill(0.0),
                    }
                    let out = &mut data[done * channels..(done + n) * channels];
                    for (frame, lr) in out.chunks_exact_mut(channels).zip(pcm.chunks_exact(2)) {
                        let gain = if fade_out {
                            fade -= 1;
                            fade as f32 / fade_frames as f32
                        } else {
                            let gain = fade as f32 / fade_frames as f32;
                            fade = (fade + 1).min(fade_frames);
                            gain
                        };
                        let safe = |v: f32| if v.is_finite() { (v * gain).clamp(-1.0, 1.0) } else { 0.0 };
                        if channels == 1 {
                            frame[0] = T::from_sample(safe((lr[0] + lr[1]) * 0.5));
                        } else {
                            frame[0] = T::from_sample(safe(lr[0]));
                            frame[1] = T::from_sample(safe(lr[1]));
                            for extra in &mut frame[2..] {
                                *extra = T::from_sample(0.0);
                            }
                        }
                    }
                    done += n;
                    if fade_out && fade == 0 {
                        let _ = signal.compare_exchange(FADING_OUT, SILENT, Ordering::Release, Ordering::Relaxed);
                        break;
                    }
                }
                for sample in &mut data[done * channels..] {
                    *sample = T::from_sample(0.0);
                }
            },
            move |_| failure.store(FAILED, Ordering::Release),
            None,
        )
    }

    /// Runs the output until `stop`: opens the stream, pauses it when idle,
    /// takes commands while paused, and reopens it after a failure.
    pub fn run(state: Arc<Mutex<AudioCallbackState>>, atomics: Arc<SharedAtomics>, rate: u32, stop: Arc<AtomicBool>) {
        let poll = |disconnected| {
            if let Ok(mut s) = state.try_lock() {
                s.poll_without_output();
                if disconnected {
                    s.output_disconnected();
                }
            }
        };
        while !stop.load(Ordering::Acquire) {
            let signal = Arc::new(AtomicU8::new(STREAMING));
            let opened = preferred_device().and_then(|(device, config)| {
                let stream = open(&device, config, &state, rate, signal.clone())?;
                Ok((stream, device.id().ok(), config))
            });
            let (stream, id, config) = match opened {
                Ok(opened) => opened,
                Err(_) => {
                    let until = Instant::now() + Duration::from_secs(1);
                    while Instant::now() < until && !stop.load(Ordering::Acquire) {
                        poll(true);
                        std::thread::sleep(Duration::from_millis(20));
                    }
                    continue;
                }
            };
            if let Ok(mut info) = atomics.output_format.lock() {
                let conversion = if config.sample_rate() != rate { "resampled to " } else { "" };
                *info = Some(format!("Device · {conversion}{} Hz · {} · {} ch",
                    config.sample_rate(), config.sample_format(), config.channels()));
            }
            let mut running = true;
            let mut can_pause = true;
            let mut idle_since: Option<Instant> = None;
            let mut next_device_poll = Instant::now() + DEVICE_POLL;
            while !stop.load(Ordering::Acquire) && signal.load(Ordering::Acquire) != FAILED {
                std::thread::sleep(Duration::from_millis(20));
                if Instant::now() >= next_device_poll {
                    next_device_poll = Instant::now() + DEVICE_POLL;
                    let host = cpal::default_host();
                    if let Some(device) = host.default_output_device() {
                        let default_id = device.id().ok();
                        // Opening a second ALSA PCM to probe its rate can fail
                        // while a healthy exclusive stream is running.
                        if let Ok(current) = device.default_output_config()
                            && (id != default_id
                                || config.sample_rate() != current.sample_rate()
                                || config.sample_format() != current.sample_format()
                                || config.channels() != current.channels())
                        {
                            if running && !atomics.output_idle.load(Ordering::Relaxed) {
                                let _ = signal.compare_exchange(STREAMING, FADING_OUT, Ordering::Release, Ordering::Relaxed);
                                let deadline = Instant::now() + Duration::from_millis(80);
                                while Instant::now() < deadline && signal.load(Ordering::Acquire) == FADING_OUT {
                                    std::thread::sleep(Duration::from_millis(2));
                                }
                            }
                            break;
                        }
                    }
                }
                let idle = atomics.output_idle.load(Ordering::Relaxed);
                if running {
                    if !idle {
                        idle_since = None;
                    } else if can_pause && idle_since.get_or_insert_with(Instant::now).elapsed() >= IDLE_PAUSE {
                        if stream.pause().is_ok() {
                            running = false;
                        } else {
                            can_pause = false;
                        }
                    }
                } else {
                    poll(false);
                    if !atomics.output_idle.load(Ordering::Relaxed) {
                        if stream.play().is_err() {
                            break;
                        }
                        running = true;
                        idle_since = None;
                    }
                }
            }
            if let Ok(mut info) = atomics.output_format.lock() {
                *info = None;
            }
            drop(stream);
            if !stop.load(Ordering::Acquire) {
                poll(true);
            }
        }
    }
}

/// Why no output plays here, if none does.
pub fn unavailable() -> Option<String> {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        device::unavailable()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        Some("native audio output is built for macOS, Windows, and Linux".into())
    }
}

/// The rate the engine mixes at.
pub fn mix_rate() -> u32 {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        device::mix_rate()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        48000
    }
}

/// Starts the output thread for `state`.
pub fn start(state: Arc<Mutex<AudioCallbackState>>, atomics: Arc<SharedAtomics>, rate: u32) -> Result<Output, String> {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = stop.clone();
        let thread = std::thread::Builder::new()
            .name("heya-audio-output".into())
            .spawn(move || device::run(state, atomics, rate, flag))
            .map_err(|e| format!("audio output thread: {e}"))?;
        Ok(Output { stop, thread: Some(thread) })
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = (state, atomics, rate);
        Err("native audio output is built for macOS, Windows, and Linux".into())
    }
}
