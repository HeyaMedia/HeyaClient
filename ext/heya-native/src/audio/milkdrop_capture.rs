use std::{
    f32::consts::TAU,
    fs::{self, File},
    io::{BufWriter, Write},
    sync::mpsc,
    time::Duration,
};

use super::{BUNDLED_PRESETS, BundledTextures, block_on, wgpu};

const WIDTH: u32 = 640;
const HEIGHT: u32 = 360;
const FPS: u32 = 60;
const SAMPLE_RATE: u32 = 48_000;
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
const CAPTURE_FRAMES: [u32; 3] = [FPS, 3 * FPS, 6 * FPS];

// A repeating 120 BPM rhythm with a decaying kick, four bass notes, and
// staggered bright stereo percussion. Evaluate from sample indices so every
// preset sees the same continuous signal regardless of GPU and render time.
fn music(frame: u32, pcm: &mut Vec<f32>) {
    pcm.clear();
    let samples_per_frame = SAMPLE_RATE / FPS;
    for sample in frame * samples_per_frame..(frame + 1) * samples_per_frame {
        let t = sample as f32 / SAMPLE_RATE as f32;
        let beat = t % 0.5;
        let kick = 0.48
            * (-19.0 * beat).exp()
            * (TAU * (48.0 * beat + 6.0 * (1.0 - (-18.0 * beat).exp()))).sin();
        let bass_hz = [55.0, 65.41, 49.0, 73.42][(t * 2.0) as usize % 4];
        let bass = 0.17 * (-3.0 * beat).exp() * (TAU * bass_hz * beat).sin();
        let offbeat = (t + 0.25) % 0.5;
        let chord =
            0.05 * (-4.0 * offbeat).exp() * ((TAU * 440.0 * t).sin() + (TAU * 659.25 * t).sin());
        let hat = 0.09 * (-35.0 * (t % 0.25)).exp() * (TAU * 3161.0 * t).sin();
        let center = kick + bass + chord;
        pcm.extend([center + hat, center - 0.45 * hat]);
    }
}

fn save_frame(device: &wgpu::Device, readback: &wgpu::Buffer, path: &std::path::Path) {
    let slice = readback.slice(..);
    let (mapped, result) = mpsc::sync_channel(1);
    slice.map_async(wgpu::MapMode::Read, move |status| {
        mapped.send(status).expect("map callback receiver");
    });
    device
        .poll(wgpu::PollType::Wait {
            submission_index: None,
            timeout: Some(Duration::from_secs(30)),
        })
        .expect("GPU readback");
    result
        .recv_timeout(Duration::from_secs(30))
        .expect("map callback")
        .expect("map readback");

    {
        let pixels = slice.get_mapped_range().expect("mapped frame pixels");
        let file = BufWriter::new(File::create(path).expect("create frame PNG"));
        // The visualizer's output alpha is unused on screen. Save opaque RGB
        // so image viewers display the same colors as the native surface.
        let rgb: Vec<u8> = pixels
            .chunks_exact(4)
            .flat_map(|p| [p[0], p[1], p[2]])
            .collect();
        let mut png = png::Encoder::new(file, WIDTH, HEIGHT);
        png.set_color(png::ColorType::Rgb);
        png.write_header().unwrap().write_image_data(&rgb).unwrap();
    }
    readback.unmap();
}

#[test]
#[ignore = "requires a native wgpu adapter and writes PNGs to HEYA_MILKDROP_CAPTURE"]
fn capture_bundled_presets() {
    let output = std::path::PathBuf::from(
        std::env::var_os("HEYA_MILKDROP_CAPTURE")
            .expect("set HEYA_MILKDROP_CAPTURE to a scratch directory"),
    );
    let silence = std::env::var_os("HEYA_MILKDROP_SILENT").is_some();
    fs::create_dir_all(&output).expect("create capture directory");

    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()))
        .expect("headless GPU adapter");
    let (device, queue) = block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
        .expect("headless GPU device");
    let size = wgpu::Extent3d {
        width: WIDTH,
        height: HEIGHT,
        depth_or_array_layers: 1,
    };
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("MilkDrop capture target"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = target.create_view(&wgpu::TextureViewDescriptor::default());
    // WIDTH × 4 is divisible by wgpu's copy-row alignment (256 bytes).
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("MilkDrop capture readback"),
        size: u64::from(WIDTH * HEIGHT * 4),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut reports = File::create(output.join("load-reports.txt")).expect("create load reports");
    let input = if silence {
        "silence"
    } else {
        "synthetic stereo music"
    };
    writeln!(reports, "Adapter: {:?}\nInput: {input}", adapter.get_info()).unwrap();

    let presets: Vec<_> = if let Ok(indices) = std::env::var("HEYA_MILKDROP_CAPTURE_CLASSICS") {
        indices
            .split(',')
            .map(|index| {
                let index: usize = index.trim().parse().expect("classic preset index");
                let preset = &heya_presets::PRESETS[index];
                (format!("classic-{index:03}"), preset.name, preset.bytes())
            })
            .collect()
    } else {
        BUNDLED_PRESETS
            .iter()
            .map(|p| {
                (
                    p.file.trim_end_matches(".milk").to_owned(),
                    p.name,
                    p.source.as_bytes(),
                )
            })
            .chain(std::iter::once((
                "idle".to_owned(),
                "Idle",
                lactea::IDLE_PRESET.as_bytes(),
            )))
            .collect()
    };
    let mut pcm = vec![0.0; (2 * SAMPLE_RATE / FPS) as usize];
    let mut failed = Vec::new();
    for (stem, name, source) in presets {
        let mut engine = lactea::Engine::new(
            &device,
            &queue,
            lactea::EngineConfig {
                width: WIDTH,
                height: HEIGHT,
                output_format: FORMAT,
                sample_rate: SAMPLE_RATE,
                fps: FPS,
                ..Default::default()
            },
        )
        .expect("capture engine");
        engine.set_texture_provider(Box::new(BundledTextures));
        let report = engine.load_preset(source, name, lactea::Transition::Cut);
        writeln!(reports, "\n{name} ({stem}): {report:#?}").unwrap();
        if report.is_err() {
            failed.push(name);
            continue;
        }
        eprintln!("Capturing {name}");
        let dir = output.join(stem);
        fs::create_dir_all(&dir).expect("create preset capture directory");
        for frame in 0..=*CAPTURE_FRAMES.last().unwrap() {
            // Supply a frame's worth of contiguous PCM before drawing.
            if !silence {
                music(frame, &mut pcm);
            }
            engine.push_pcm_f32(&pcm, 2);
            let clock = lactea::FrameClock {
                time: f64::from(frame) / f64::from(FPS),
                frame,
            };
            let mut encoder = device.create_command_encoder(&Default::default());
            engine.render(&mut encoder, &view, clock);
            let capture = CAPTURE_FRAMES.contains(&frame);
            if capture {
                encoder.copy_texture_to_buffer(
                    target.as_image_copy(),
                    wgpu::TexelCopyBufferInfo {
                        buffer: &readback,
                        layout: wgpu::TexelCopyBufferLayout {
                            offset: 0,
                            bytes_per_row: Some(WIDTH * 4),
                            rows_per_image: Some(HEIGHT),
                        },
                    },
                    size,
                );
            }
            queue.submit([encoder.finish()]);
            if capture {
                save_frame(
                    &device,
                    &readback,
                    &dir.join(format!("{}s.png", frame / FPS)),
                );
            }
        }
    }
    assert!(failed.is_empty(), "could not load presets {failed:?}");
}
