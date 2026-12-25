//! The device output: a thread that owns a cpal stream of the default
//! device on macOS, Windows, and Linux, renders the callback state into it, pauses
//! the stream while nothing sounds, and reopens it after a device failure.
//! Elsewhere there is no output and the engine reports itself unavailable.
//! Simplified from Hibiki's `audio_engine/output/` (owner, device_render).

use std::sync::{Arc, Mutex};

use super::AudioOutputDevice;
use super::callback::{AudioCallbackState, SharedAtomics};

/// Wakes the output thread, which rests while nothing plays.
#[derive(Clone)]
pub struct Wake(
    crossbeam_channel::Sender<()>,
    crossbeam_channel::Receiver<()>,
);

impl Wake {
    pub fn new() -> Self {
        let (ring, bell) = crossbeam_channel::bounded(1);
        Self(ring, bell)
    }

    pub fn ring(&self) {
        let _ = self.0.try_send(());
    }

    /// Waits for a ring, at most `rest`. Says whether one came.
    fn wait(&self, rest: std::time::Duration) -> bool {
        self.1.recv_timeout(rest).is_ok()
    }
}

/// The running output. Dropping it stops the stream and its thread.
pub struct Output {
    stop: Arc<std::sync::atomic::AtomicBool>,
    wake: Wake,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl Drop for Output {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::Release);
        self.wake.ring();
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
    use cpal::{
        Device, FromSample, SampleFormat, SizedSample, Stream, StreamConfig, SupportedStreamConfig,
    };

    use super::super::callback::{AudioCallbackState, SharedAtomics};
    use super::super::device_rate::DeviceRate;
    use super::AudioOutputDevice;

    /// Stereo frames rendered per callback chunk.
    const CHUNK_FRAMES: usize = 2048;
    /// How long the output stays open with nothing to play.
    const IDLE_PAUSE: Duration = Duration::from_secs(2);
    /// How often the thread looks while something plays or was just asked for.
    const BUSY: Duration = Duration::from_millis(20);
    /// How often it looks at rest. A command wakes it at once.
    const REST: Duration = Duration::from_millis(250);
    /// How long after a command it stays busy.
    const SETTLE: Duration = Duration::from_secs(1);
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
            let config = device
                .default_output_config()
                .map_err(|e| format!("audio output: {e}"))?;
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

    fn identity(device: &Device) -> AudioOutputDevice {
        let native_id = device.id().ok();
        let description = device.description().ok();
        let name = description
            .as_ref()
            .map(|d| d.name())
            .unwrap_or("System default");
        let mut output = AudioOutputDevice {
            id: native_id
                .as_ref()
                .map(ToString::to_string)
                .unwrap_or_else(|| "system-default".into()),
            name: name.into(),
            stable: native_id.as_ref().is_some_and(|id| !id.id().is_empty()),
            transport: description
                .as_ref()
                .and_then(|d| match d.interface_type() {
                    cpal::InterfaceType::BuiltIn => Some("Built-in"),
                    cpal::InterfaceType::Usb => Some("USB"),
                    cpal::InterfaceType::Bluetooth => Some("Bluetooth"),
                    cpal::InterfaceType::Line => Some("Analog"),
                    cpal::InterfaceType::Hdmi => Some("HDMI"),
                    cpal::InterfaceType::Network => Some("Network"),
                    _ => None,
                })
                .map(str::to_owned),
        };
        #[cfg(target_os = "macos")]
        if let Some(id) = &native_id {
            let (transport, headphones) = super::super::coreaudio_route::metadata(id.id());
            if let Some(transport) = transport {
                output.transport = Some(transport.into());
            }
            if headphones {
                output.id.push_str(":headphone-jack");
                output.name = "Headphones".into();
            }
        }
        #[cfg(target_os = "linux")]
        if let Some(id) = &native_id {
            let pcm = id.id();
            // Sound-server aliases and numeric ALSA card positions do not identify hardware.
            output.stable = pcm
                .split(':')
                .nth(1)
                .is_some_and(|params| params.starts_with("CARD="));
        }
        output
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
        let mut adapter =
            (mix_rate != device_rate).then(|| DeviceRate::new(mix_rate, device_rate, CHUNK_FRAMES));
        let fade_frames = (device_rate / 200).max(1) as usize;
        let mut fade = 0_usize;
        let mut stereo = vec![0.0_f32; CHUNK_FRAMES * 2];
        let failure = signal.clone();
        device.build_output_stream(
            config,
            move |data: &mut [T], info: &cpal::OutputCallbackInfo| {
                let times = info.timestamp();
                let heard = Instant::now() + times.playback.duration_since(times.callback);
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
                            // Later chunks of this block follow on from here.
                            s.heard_at = Some(
                                heard
                                    + Duration::from_secs_f64(done as f64 / f64::from(device_rate)),
                            );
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
                        let safe = |v: f32| {
                            if v.is_finite() {
                                (v * gain).clamp(-1.0, 1.0)
                            } else {
                                0.0
                            }
                        };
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
                        let _ = signal.compare_exchange(
                            FADING_OUT,
                            SILENT,
                            Ordering::Release,
                            Ordering::Relaxed,
                        );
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
    pub fn run(
        state: Arc<Mutex<AudioCallbackState>>,
        atomics: Arc<SharedAtomics>,
        rate: u32,
        stop: Arc<AtomicBool>,
        wake: super::Wake,
        route: impl Fn(Option<AudioOutputDevice>),
    ) {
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
                let id = identity(&device);
                #[cfg(target_os = "macos")]
                let stream = device
                    .id()
                    .ok()
                    .and_then(|uid| cpal::default_host().device_by_id(&uid))
                    .and_then(|pinned| open(&pinned, config, &state, rate, signal.clone()).ok())
                    .map_or_else(|| open(&device, config, &state, rate, signal.clone()), Ok)?;
                #[cfg(not(target_os = "macos"))]
                let stream = open(&device, config, &state, rate, signal.clone())?;
                route(Some(id.clone()));
                stream
                    .play()
                    .map_err(|err| format!("audio output play: {err}"))?;
                Ok((stream, id, config))
            });
            let (stream, id, config) = match opened {
                Ok(opened) => opened,
                Err(_) => {
                    route(None);
                    let until = Instant::now() + Duration::from_secs(1);
                    while Instant::now() < until && !stop.load(Ordering::Acquire) {
                        poll(true);
                        std::thread::sleep(Duration::from_millis(20));
                    }
                    continue;
                }
            };
            if let Ok(mut info) = atomics.output_format.lock() {
                let conversion = if config.sample_rate() != rate {
                    "resampled to "
                } else {
                    ""
                };
                *info = Some(format!(
                    "Device · {conversion}{} Hz · {} · {} ch",
                    config.sample_rate(),
                    config.sample_format(),
                    config.channels()
                ));
            }
            let mut running = true;
            let mut can_pause = true;
            let mut idle_since: Option<Instant> = None;
            let mut next_device_poll = Instant::now() + DEVICE_POLL;
            let mut busy_until = Instant::now();
            while !stop.load(Ordering::Acquire) && signal.load(Ordering::Acquire) != FAILED {
                if running {
                    std::thread::sleep(BUSY);
                } else if wake.wait(if Instant::now() < busy_until {
                    BUSY
                } else {
                    REST
                }) {
                    busy_until = Instant::now() + SETTLE;
                }
                if Instant::now() >= next_device_poll {
                    next_device_poll = Instant::now() + DEVICE_POLL;
                    let host = cpal::default_host();
                    if let Some(device) = host.default_output_device() {
                        let current_device = identity(&device);
                        // Opening a second ALSA PCM to probe its rate can fail.
                        let current_config = device.default_output_config();
                        if current_config.as_ref().is_ok_and(|current| {
                            id != current_device
                                || config.sample_rate() != current.sample_rate()
                                || config.sample_format() != current.sample_format()
                                || config.channels() != current.channels()
                        }) || (cfg!(target_os = "macos") && id != current_device)
                        {
                            if running && !atomics.output_idle.load(Ordering::Relaxed) {
                                let _ = signal.compare_exchange(
                                    STREAMING,
                                    FADING_OUT,
                                    Ordering::Release,
                                    Ordering::Relaxed,
                                );
                                let deadline = Instant::now() + Duration::from_millis(80);
                                while Instant::now() < deadline
                                    && signal.load(Ordering::Acquire) == FADING_OUT
                                {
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
                    } else if can_pause
                        && idle_since.get_or_insert_with(Instant::now).elapsed() >= IDLE_PAUSE
                    {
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
pub fn start(
    state: Arc<Mutex<AudioCallbackState>>,
    atomics: Arc<SharedAtomics>,
    rate: u32,
    wake: Wake,
    route: impl Fn(Option<AudioOutputDevice>) + Send + 'static,
) -> Result<Output, String> {
    #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
    {
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = stop.clone();
        let bell = wake.clone();
        let thread = std::thread::Builder::new()
            .name("heya-audio-output".into())
            .spawn(move || device::run(state, atomics, rate, flag, bell, route))
            .map_err(|e| format!("audio output thread: {e}"))?;
        Ok(Output {
            stop,
            wake,
            thread: Some(thread),
        })
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = (state, atomics, rate, wake, route);
        Err("native audio output is built for macOS, Windows, and Linux".into())
    }
}
