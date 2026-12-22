use std::{
    collections::{BTreeMap, BTreeSet},
    f32::consts::TAU,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

use lactea::{Engine, EngineConfig, FrameClock, Image, TextureProvider, Transition};
use serde_json::{Value, json};
use zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
use zune_jpeg::JpegDecoder;

const WIDTH: u32 = 128;
const HEIGHT: u32 = 72;
const FPS: u32 = 30;
const RATE: u32 = 48_000;
const FRAME_BYTES: usize = (WIDTH * HEIGHT * 4) as usize;

struct Textures(BTreeMap<String, Image>);

impl Textures {
    fn open(path: &Path) -> Self {
        let mut images = BTreeMap::new();
        for entry in fs::read_dir(path).unwrap().map(Result::unwrap) {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("jpg") {
                continue;
            }
            let name = path
                .file_stem()
                .unwrap()
                .to_string_lossy()
                .to_ascii_lowercase();
            let data = fs::read(&path).unwrap();
            let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGBA);
            let mut decoder = JpegDecoder::new_with_options(ZCursor::new(&data), options);
            let rgba8 = decoder
                .decode()
                .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            let (width, height) = decoder.dimensions().unwrap();
            assert_eq!(rgba8.len(), width * height * 4, "{}", path.display());
            assert!(
                images
                    .insert(
                        name,
                        Image {
                            width: width as u32,
                            height: height as u32,
                            rgba8
                        }
                    )
                    .is_none()
            );
        }
        Self(images)
    }
}

impl TextureProvider for Textures {
    fn load(&mut self, name: &str) -> Option<Image> {
        self.0.get(name).cloned()
    }

    fn random_pool(&self) -> Vec<String> {
        self.0.keys().cloned().collect()
    }
}

fn music(frames: u32) -> Vec<Vec<f32>> {
    (0..frames)
        .map(|frame| {
            let samples = RATE / FPS;
            let mut pcm = Vec::with_capacity((2 * samples) as usize);
            for sample in samples * frame..samples * (frame + 1) {
                let t = sample as f32 / RATE as f32;
                let beat = t % 0.5;
                let kick = 0.48
                    * (-19.0 * beat).exp()
                    * (TAU * (48.0 * beat + 6.0 * (1.0 - (-18.0 * beat).exp()))).sin();
                let note = [55.0, 65.41, 49.0, 73.42][(t * 2.0) as usize % 4];
                let bass = 0.17 * (-3.0 * beat).exp() * (TAU * note * beat).sin();
                let offbeat = (t + 0.25) % 0.5;
                let hat = 0.063
                    * (-34.0 * (t % 0.25)).exp()
                    * ((TAU * 3161.0 * t).sin() + 0.38 * (TAU * 9257.0 * t).sin());
                let chord = 0.05
                    * (-4.0 * offbeat).exp()
                    * ((TAU * 440.0 * t).sin() + (TAU * 659.25 * t).sin());
                let center = kick + bass + chord;
                pcm.extend([center + hat, center - 0.45 * hat]);
            }
            pcm
        })
        .collect()
}

struct Surface {
    device: wgpu::Device,
    queue: wgpu::Queue,
    target: wgpu::Texture,
    view: wgpu::TextureView,
    readback: wgpu::Buffer,
    size: wgpu::Extent3d,
}

impl Surface {
    fn new() -> Self {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = pollster::block_on(instance.request_adapter(&Default::default()))
            .expect("headless GPU adapter");
        let (device, queue) = pollster::block_on(adapter.request_device(&Default::default()))
            .expect("headless GPU device");
        let size = wgpu::Extent3d {
            width: WIDTH,
            height: HEIGHT,
            depth_or_array_layers: 1,
        };
        let target = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = target.create_view(&Default::default());
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: (FRAME_BYTES * 2) as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            device,
            queue,
            target,
            view,
            readback,
            size,
        }
    }

    fn engine(&self, images: &Textures) -> Engine {
        let mut engine = Engine::new(
            &self.device,
            &self.queue,
            EngineConfig {
                width: WIDTH,
                height: HEIGHT,
                fps: FPS,
                sample_rate: RATE,
                start_clean: true,
                ..Default::default()
            },
        )
        .expect("capture engine");
        engine.set_texture_provider(Box::new(Textures(images.0.clone())));
        engine
    }

    fn render(&self, engine: &mut Engine, tick: &mut u32, pcm: &[Vec<f32>]) -> Vec<u8> {
        for (frame, samples) in pcm.iter().enumerate() {
            engine.push_pcm_f32(samples, 2);
            let mut encoder = self.device.create_command_encoder(&Default::default());
            let clock = FrameClock {
                frame: *tick,
                time: f64::from(*tick) / f64::from(FPS),
            };
            engine.render(&mut encoder, &self.view, clock);
            *tick += 1;
            let capture = match frame + 1 {
                n if n == pcm.len() / 2 => Some(0),
                n if n == pcm.len() => Some(1),
                _ => None,
            };
            if let Some(slot) = capture {
                encoder.copy_texture_to_buffer(
                    self.target.as_image_copy(),
                    wgpu::TexelCopyBufferInfo {
                        buffer: &self.readback,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset: slot * FRAME_BYTES as u64,
                            bytes_per_row: Some(WIDTH * 4),
                            rows_per_image: Some(HEIGHT),
                        },
                    },
                    self.size,
                );
            }
            self.queue.submit([encoder.finish()]);
        }
        let slice = self.readback.slice(..);
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        slice.map_async(wgpu::MapMode::Read, move |status| {
            let _ = send.send(status);
        });
        let timeout = Duration::from_secs(30);
        self.device
            .poll(wgpu::PollType::Wait {
                submission_index: None,
                timeout: Some(timeout),
            })
            .unwrap();
        receive.recv_timeout(timeout).unwrap().unwrap();
        let pixels = slice.get_mapped_range().unwrap().to_vec();
        self.readback.unmap();
        pixels
    }
}

fn difference(a: &[u8], b: &[u8]) -> f64 {
    let sum: u64 = a
        .chunks_exact(4)
        .zip(b.chunks_exact(4))
        .map(|(x, y)| (0..3).map(|i| u64::from(x[i].abs_diff(y[i]))).sum::<u64>())
        .sum();
    sum as f64 / ((a.len() * 3 / 4) as f64 * 255.0)
}

fn metrics(frame: &[u8]) -> (f64, f64, f64, f64) {
    let (mut sum, mut lit, mut white, mut chroma) = (0u64, 0u64, 0u64, 0u64);
    for px in frame.chunks_exact(4) {
        let lo = px[0].min(px[1]).min(px[2]);
        let hi = px[0].max(px[1]).max(px[2]);
        let luma = (54 * u32::from(px[0]) + 183 * u32::from(px[1]) + 19 * u32::from(px[2])) / 256;
        sum += u64::from(luma);
        lit += u64::from(hi > 20);
        white += u64::from(lo > 236);
        chroma += u64::from(hi - lo);
    }
    let count = (frame.len() / 4) as f64;
    (
        sum as f64 / count / 255.0,
        lit as f64 / count,
        white as f64 / count,
        chroma as f64 / count / 255.0,
    )
}

fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    let [textures, source, results, previews, frames] = args.as_slice() else {
        panic!("Usage: heya-preset-audit TEXTURES INPUT_TSV RESULTS_JSONL PREVIEWS FRAMES");
    };
    let frames: u32 = frames.to_str().unwrap().parse().unwrap();
    assert!(frames >= 2);
    let paths = fs::read_to_string(source).unwrap();
    let images = Textures::open(textures);
    fs::create_dir_all(previews).unwrap();
    let gpu = Surface::new();
    let mut sonic = gpu.engine(&images);
    let mut silent = gpu.engine(&images);
    let music = music(frames);
    let silence = vec![vec![0.0; 2 * (RATE / FPS) as usize]; frames as usize];
    let (mut music_tick, mut silent_tick) = (0, 0);
    let already: BTreeSet<String> = fs::read_to_string(results)
        .unwrap_or_default()
        .lines()
        .filter_map(|line| {
            let row: Value = serde_json::from_str(line).ok()?;
            Some(row["path"].as_str()?.to_owned())
        })
        .collect();
    let mut output = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(results)
        .unwrap();

    for (n, line) in paths.lines().enumerate() {
        let (id, path) = line.split_once('\t').expect("preset TSV row");
        if already.contains(path) {
            continue;
        }
        if n % 50 == 0 {
            eprintln!("{n}: {path}");
        }
        let file = Path::new(path);
        let name = file.file_stem().unwrap().to_string_lossy();
        let bytes = fs::read(file).unwrap();
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let report = match sonic.load_preset(&bytes, &name, Transition::Cut) {
                Ok(report) => report,
                Err(error) => return json!({"status":"error", "error":error.to_string()}),
            };
            let fallback: Vec<_> = report
                .shader_fallbacks
                .iter()
                .map(|f| f.reason.as_str())
                .collect();
            let missing = &report.unresolved_textures;
            let mut entry = json!({"status":"load", "fallback":fallback, "missing":missing,
                "textures":report.resolved_textures, "warnings":report.warnings});
            let video = gpu.render(&mut sonic, &mut music_tick, &music);
            let (earlier, last) = video.split_at(FRAME_BYTES);
            let a = metrics(earlier);
            let b = metrics(last);
            entry["bright"] = json!(a.0.max(b.0));
            entry["lit"] = json!(a.1.max(b.1));
            entry["white"] = json!(a.2.min(b.2));
            entry["chroma"] = json!(a.3.max(b.3));
            entry["motion"] = json!(difference(earlier, last));
            if fallback.is_empty() && missing.is_empty() {
                silent.load_preset(&bytes, &name, Transition::Cut).unwrap();
                silent_tick = music_tick - frames;
                let control = gpu.render(&mut silent, &mut silent_tick, &silence);
                let (quiet_earlier, quiet_last) = control.split_at(FRAME_BYTES);
                entry["audio"] =
                    json!(difference(earlier, quiet_earlier).max(difference(last, quiet_last)));
                let mut out = fs::File::create(previews.join(format!("{id}.ppm"))).unwrap();
                write!(out, "P6\n{WIDTH} {HEIGHT}\n255\n").unwrap();
                let rgb: Vec<_> = last
                    .chunks_exact(4)
                    .flat_map(|x| [x[0], x[1], x[2]])
                    .collect();
                out.write_all(&rgb).unwrap();
            }
            entry
        }));
        let panicked = outcome.is_err();
        let mut row = outcome.unwrap_or_else(|_| json!({"status":"panic"}));
        row["id"] = json!(id);
        row["path"] = json!(path);
        writeln!(output, "{row}").unwrap();
        if panicked {
            // Preserve the earlier rows and restart with a fresh engine and device.
            std::process::exit(42);
        }
    }
}
