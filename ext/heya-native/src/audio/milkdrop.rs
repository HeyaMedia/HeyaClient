//! A MilkDrop GPU view (`gpuView("heya-native/milkdrop")`): the `lactea`
//! crate's MilkDrop 2 pipeline (preset equations, warp mesh, warp and
//! composite shaders, feedback textures) renders into the view's own wgpu
//! target, fed with the PCM the audio engine plays. No OpenGL.
//!
//! Presets: the curated CC0 library in `presets/`, lactea's Idle preset,
//! the embedded projectM classics, then sorted `.milk` files from
//! `fixtures/media/milkdrop` (or `HEYA_MILKDROP_PRESETS`). See `presets/PRESETS.md`.
//!
//! Props:
//! - `preset`: index into `presets()` (modulo their count).
//! - `presetName`: display name (also matches a bundled preset when set alone).
//! - `presetSource`: raw `.milk` text for a user-added preset kept on device.
//! - `blendSeconds`: soft-cut blend duration (defaults to `2.0`; `<= 0` cuts).
//! - `paused`: pauses animation and skips rendering while hidden.
//!
//! Render size is capped to 4K (`3840x2160`) and to the window's pixel size.
//! When the target exceeds 4K, lactea renders into an offscreen 4K texture
//! that a bilinear blit pass upsamples into the target view.

use std::{
    collections::hash_map::DefaultHasher,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    sync::OnceLock,
};

use nsh_core::JsonValue;
use nsh_gpu::{GpuFrame, GpuRenderer, wgpu};

/// Maximum internal MilkDrop render width (4K UHD).
pub const MAX_RENDER_WIDTH: u32 = 3840;
/// Maximum internal MilkDrop render height (4K UHD).
pub const MAX_RENDER_HEIGHT: u32 = 2160;
/// Default smooth transition duration between presets, in seconds.
pub const DEFAULT_BLEND_SECONDS: f64 = 2.0;

/// Metadata and embedded source for a bundled MilkDrop preset.
pub struct BundledPreset {
    pub name: &'static str,
    pub file: &'static str,
    pub source: &'static str,
}

/// Curated bundled presets (all CC0-1.0, authored for Heya).
pub const BUNDLED_PRESETS: &[BundledPreset] = &[
    BundledPreset {
        name: "Heya Aurora",
        file: "heya-aurora.milk",
        source: include_str!("presets/heya-aurora.milk"),
    },
    BundledPreset {
        name: "Amber Pulse",
        file: "heya-amber-pulse.milk",
        source: include_str!("presets/heya-amber-pulse.milk"),
    },
    BundledPreset {
        name: "Azure Tunnel",
        file: "heya-azure-tunnel.milk",
        source: include_str!("presets/heya-azure-tunnel.milk"),
    },
    BundledPreset {
        name: "Chromatic Prism",
        file: "heya-chromatic-prism.milk",
        source: include_str!("presets/heya-chromatic-prism.milk"),
    },
    BundledPreset {
        name: "Crimson Tide",
        file: "heya-crimson-tide.milk",
        source: include_str!("presets/heya-crimson-tide.milk"),
    },
    BundledPreset {
        name: "Crystal Lattice",
        file: "heya-crystal-lattice.milk",
        source: include_str!("presets/heya-crystal-lattice.milk"),
    },
    BundledPreset {
        name: "Cyber Grid",
        file: "heya-cyber-grid.milk",
        source: include_str!("presets/heya-cyber-grid.milk"),
    },
    BundledPreset {
        name: "Deep Nebula",
        file: "heya-deep-nebula.milk",
        source: include_str!("presets/heya-deep-nebula.milk"),
    },
    BundledPreset {
        name: "Echo Chamber",
        file: "heya-echo-chamber.milk",
        source: include_str!("presets/heya-echo-chamber.milk"),
    },
    BundledPreset {
        name: "Electric Bloom",
        file: "heya-electric-bloom.milk",
        source: include_str!("presets/heya-electric-bloom.milk"),
    },
    BundledPreset {
        name: "Emerald Vortex",
        file: "heya-emerald-vortex.milk",
        source: include_str!("presets/heya-emerald-vortex.milk"),
    },
    BundledPreset {
        name: "Event Horizon",
        file: "heya-event-horizon.milk",
        source: include_str!("presets/heya-event-horizon.milk"),
    },
    BundledPreset {
        name: "Fractal Fern",
        file: "heya-fractal-fern.milk",
        source: include_str!("presets/heya-fractal-fern.milk"),
    },
    BundledPreset {
        name: "Golden Spiral",
        file: "heya-golden-spiral.milk",
        source: include_str!("presets/heya-golden-spiral.milk"),
    },
    BundledPreset {
        name: "Hologram Rings",
        file: "heya-hologram-rings.milk",
        source: include_str!("presets/heya-hologram-rings.milk"),
    },
    BundledPreset {
        name: "Indigo Rain",
        file: "heya-indigo-rain.milk",
        source: include_str!("presets/heya-indigo-rain.milk"),
    },
    BundledPreset {
        name: "Jade Ripple",
        file: "heya-jade-ripple.milk",
        source: include_str!("presets/heya-jade-ripple.milk"),
    },
    BundledPreset {
        name: "Kaleidoscope Bloom",
        file: "heya-kaleidoscope-bloom.milk",
        source: include_str!("presets/heya-kaleidoscope-bloom.milk"),
    },
    BundledPreset {
        name: "Lunar Orbit",
        file: "heya-lunar-orbit.milk",
        source: include_str!("presets/heya-lunar-orbit.milk"),
    },
    BundledPreset {
        name: "Midnight Silk",
        file: "heya-midnight-silk.milk",
        source: include_str!("presets/heya-midnight-silk.milk"),
    },
    BundledPreset {
        name: "Neon Ribbon",
        file: "heya-neon-ribbon.milk",
        source: include_str!("presets/heya-neon-ribbon.milk"),
    },
    BundledPreset {
        name: "Obsidian Shard",
        file: "heya-obsidian-shard.milk",
        source: include_str!("presets/heya-obsidian-shard.milk"),
    },
    BundledPreset {
        name: "Plasma Horizon",
        file: "heya-plasma-horizon.milk",
        source: include_str!("presets/heya-plasma-horizon.milk"),
    },
    BundledPreset {
        name: "Prism Vortex",
        file: "heya-prism-vortex.milk",
        source: include_str!("presets/heya-prism-vortex.milk"),
    },
    BundledPreset {
        name: "Rose Nebula",
        file: "heya-rose-nebula.milk",
        source: include_str!("presets/heya-rose-nebula.milk"),
    },
    BundledPreset {
        name: "Solar Flare",
        file: "heya-solar-flare.milk",
        source: include_str!("presets/heya-solar-flare.milk"),
    },
    BundledPreset {
        name: "Starfield Drift",
        file: "heya-starfield-drift.milk",
        source: include_str!("presets/heya-starfield-drift.milk"),
    },
    BundledPreset {
        name: "Velvet Wave",
        file: "heya-velvet-wave.milk",
        source: include_str!("presets/heya-velvet-wave.milk"),
    },
];

/// The preset folder: `HEYA_MILKDROP_PRESETS`, else fixtures/media/milkdrop.
fn preset_dir() -> PathBuf {
    std::env::var_os("HEYA_MILKDROP_PRESETS").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/media/milkdrop"),
        PathBuf::from,
    )
}

/// Where a preset's text comes from.
#[derive(Clone)]
pub enum Source {
    Bundled(&'static str),
    Idle,
    Classic(&'static heya_presets::Preset),
    File(PathBuf),
}

/// The Heya presets, Idle, the embedded classics, and sorted `.milk` files in `dir`.
pub fn presets_from_dir(dir: &Path) -> Vec<(String, Source)> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| {
                    p.is_file()
                        && p.extension()
                            .is_some_and(|e| e.eq_ignore_ascii_case("milk"))
                })
                .collect()
        })
        .unwrap_or_default();
    files.sort();
    BUNDLED_PRESETS
        .iter()
        .map(|p| (p.name.to_string(), Source::Bundled(p.source)))
        .chain(std::iter::once(("Idle".to_string(), Source::Idle)))
        .chain(
            heya_presets::PRESETS
                .iter()
                .map(|preset| (preset.name.to_owned(), Source::Classic(preset))),
        )
        .chain(files.into_iter().map(|p| {
            (
                p.file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned(),
                Source::File(p),
            )
        }))
        .collect()
}

fn preset_catalog() -> &'static [(String, Source)] {
    static PRESETS: OnceLock<Vec<(String, Source)>> = OnceLock::new();
    PRESETS.get_or_init(|| presets_from_dir(&preset_dir()))
}

/// Catalog for the extension's preset names API.
pub fn presets() -> Vec<(String, Source)> {
    preset_catalog().to_vec()
}

struct BundledTextures;

impl lactea::TextureProvider for BundledTextures {
    fn load(&mut self, name: &str) -> Option<lactea::Image> {
        let texture = heya_presets::decode_texture(name)?;
        Some(lactea::Image {
            width: texture.width,
            height: texture.height,
            rgba8: texture.rgba8,
        })
    }

    fn random_pool(&self) -> Vec<String> {
        let mut names: Vec<_> = heya_presets::texture_names().map(str::to_owned).collect();
        names.sort_unstable();
        names
    }
}

/// Limits the MilkDrop internal render size to 4K (`3840x2160`) and to the
/// window's pixel size while preserving aspect ratio.
pub fn capped_size(width: u32, height: u32) -> (u32, u32) {
    let w = width.max(1);
    let h = height.max(1);
    if w <= MAX_RENDER_WIDTH && h <= MAX_RENDER_HEIGHT {
        return (w, h);
    }
    let scale = (MAX_RENDER_WIDTH as f64 / w as f64).min(MAX_RENDER_HEIGHT as f64 / h as f64);
    let cw = ((w as f64 * scale).round() as u32).clamp(1, MAX_RENDER_WIDTH);
    let ch = ((h as f64 * scale).round() as u32).clamp(1, MAX_RENDER_HEIGHT);
    (cw, ch)
}

/// Transition used when changing presets.
fn transition_for(has_loaded: bool, blend_seconds: f64) -> lactea::Transition {
    if has_loaded && blend_seconds > 0.0 {
        lactea::Transition::Soft {
            seconds: blend_seconds,
        }
    } else {
        lactea::Transition::Cut
    }
}

/// Stable deduplication key for a custom preset source.
fn custom_key(name: &str, source: &str) -> String {
    let mut hasher = DefaultHasher::new();
    source.hash(&mut hasher);
    format!("custom:{name}:{}:{:016x}", source.len(), hasher.finish())
}

/// lactea's engine, sendable to the render thread.
struct Engine(lactea::Engine);

// SAFETY: lactea's wgpu handles and callback hooks are Send. This wrapper
// only installs BundledTextures, a stateless Send provider, behind lactea's
// erased TextureProvider trait object.
unsafe impl Send for Engine {}

const UPSAMPLE_WGSL: &str = r#"
@group(0) @binding(0) var src_tex: texture_2d<f32>;
@group(0) @binding(1) var src_samp: sampler;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vi: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    let p = positions[vi];
    var out: VsOut;
    out.pos = vec4<f32>(p, 0.0, 1.0);
    out.uv = vec2<f32>((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    return textureSample(src_tex, src_samp, in.uv);
}
"#;

struct Upsampler {
    format: wgpu::TextureFormat,
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    scaled: Option<ScaledTarget>,
}

struct ScaledTarget {
    width: u32,
    height: u32,
    view: wgpu::TextureView,
    bind_group: wgpu::BindGroup,
}

impl Upsampler {
    fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("heya-milkdrop-upsample"),
            source: wgpu::ShaderSource::Wgsl(UPSAMPLE_WGSL.into()),
        });
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("heya-milkdrop-upsample-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("heya-milkdrop-upsample-layout"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("heya-milkdrop-upsample-pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("heya-milkdrop-upsample-sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        Self {
            format,
            bgl,
            pipeline,
            sampler,
            scaled: None,
        }
    }

    fn ensure_target(&mut self, device: &wgpu::Device, width: u32, height: u32) -> &ScaledTarget {
        let needs_new = self
            .scaled
            .as_ref()
            .is_none_or(|t| t.width != width || t.height != height);
        if needs_new {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("heya-milkdrop-4k-target"),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: self.format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("heya-milkdrop-upsample-bg"),
                layout: &self.bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&self.sampler),
                    },
                ],
            });
            self.scaled = Some(ScaledTarget {
                width,
                height,
                view,
                bind_group,
            });
        }
        self.scaled.as_ref().expect("target initialized")
    }

    fn blit(&self, encoder: &mut wgpu::CommandEncoder, dst: &wgpu::TextureView) {
        let Some(scaled) = self.scaled.as_ref() else {
            return;
        };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("heya-milkdrop-upsample-pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: dst,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &scaled.bind_group, &[]);
        pass.draw(0..3, 0..1);
    }
}

pub struct MilkdropView {
    engine: Option<Engine>,
    upsampler: Option<Upsampler>,
    render_size: Option<(u32, u32, wgpu::TextureFormat)>,
    cursor: u64,
    frame: u32,
    want_index: usize,
    want_name: Option<String>,
    want_source: Option<String>,
    blend_seconds: f64,
    paused: bool,
    loaded_key: Option<String>,
}

impl Default for MilkdropView {
    fn default() -> Self {
        Self {
            engine: None,
            upsampler: None,
            render_size: None,
            cursor: 0,
            frame: 0,
            want_index: 0,
            want_name: None,
            want_source: None,
            blend_seconds: DEFAULT_BLEND_SECONDS,
            paused: false,
            loaded_key: None,
        }
    }
}

impl MilkdropView {
    fn desired_key(&self) -> String {
        if let Some(source) = self.want_source.as_deref() {
            let name = self.want_name.as_deref().unwrap_or("Custom Preset");
            return custom_key(name, source);
        }
        format!("bundled:{}", self.want_index)
    }

    fn load(&mut self) {
        let Some(Engine(engine)) = self.engine.as_mut() else {
            return;
        };
        let key = if let Some(source) = self.want_source.as_deref() {
            let name = self.want_name.as_deref().unwrap_or("Custom Preset");
            let k = custom_key(name, source);
            if self.loaded_key.as_deref() == Some(k.as_str()) {
                return;
            }
            let transition = transition_for(self.loaded_key.is_some(), self.blend_seconds);
            if let Err(error) = engine.load_preset(source.as_bytes(), name, transition) {
                eprintln!("heya-native: MilkDrop preset {name} failed: {error}");
            }
            k
        } else {
            let list = preset_catalog();
            let requested = self.want_index % list.len();
            let index = self.want_name.as_deref().map_or(requested, |wanted| {
                if list[requested].0 == wanted {
                    requested
                } else {
                    list.iter()
                        .position(|(n, _)| n == wanted)
                        .unwrap_or(requested)
                }
            });
            let k = format!("bundled:{index}");
            if self.loaded_key.as_deref() == Some(k.as_str()) {
                return;
            }
            let (name, source) = &list[index];
            let file_bytes;
            let bytes = match source {
                Source::Bundled(text) => text.as_bytes(),
                Source::Idle => lactea::IDLE_PRESET.as_bytes(),
                Source::Classic(preset) => preset.bytes(),
                Source::File(path) => {
                    file_bytes = std::fs::read(path).unwrap_or_default();
                    &file_bytes
                }
            };
            let transition = transition_for(self.loaded_key.is_some(), self.blend_seconds);
            // A preset that fails to compile keeps the one before it.
            if let Err(error) = engine.load_preset(bytes, name, transition) {
                eprintln!("heya-native: MilkDrop preset {name} failed: {error}");
            }
            k
        };
        self.loaded_key = Some(key);
    }
}

impl GpuRenderer for MilkdropView {
    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        let mut reload = false;
        match name {
            "preset" => {
                self.want_index =
                    value.and_then(JsonValue::as_f64).unwrap_or(0.0).max(0.0) as usize;
                reload = true;
            }
            "presetName" => {
                self.want_name = value
                    .and_then(JsonValue::as_str)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                reload = true;
            }
            "presetSource" => {
                self.want_source = value
                    .and_then(JsonValue::as_str)
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);
                reload = true;
            }
            "blendSeconds" => {
                let seconds = value
                    .and_then(JsonValue::as_f64)
                    .unwrap_or(DEFAULT_BLEND_SECONDS);
                self.blend_seconds = if seconds.is_finite() {
                    seconds.max(0.0)
                } else {
                    DEFAULT_BLEND_SECONDS
                };
            }
            "paused" => {
                self.paused = value.and_then(JsonValue::as_bool).unwrap_or(false);
            }
            _ => {}
        }
        if reload {
            self.load();
        }
    }

    fn animating(&self) -> bool {
        !self.paused
            && super::live::running()
                .is_some_and(|e| e.state() == heya_audio::types::EngineState::Playing)
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        if self.paused {
            return;
        }
        let Some(audio) = super::live::running() else {
            return;
        };
        let target_size = (frame.width().max(1), frame.height().max(1));
        let capped = capped_size(target_size.0, target_size.1);
        let format = frame.format();
        let size = (capped.0, capped.1, format);

        if self.render_size.is_none_or(|t| t.2 != size.2) {
            let config = lactea::EngineConfig {
                width: size.0,
                height: size.1,
                output_format: size.2,
                sample_rate: audio.rate(),
                fps: 60,
                ..Default::default()
            };
            match lactea::Engine::new(frame.device(), frame.queue(), config) {
                Ok(mut engine) => {
                    engine.set_texture_provider(Box::new(BundledTextures));
                    self.engine = Some(Engine(engine));
                    self.loaded_key = None;
                    self.render_size = Some(size);
                    self.upsampler = None;
                    self.load();
                }
                Err(_) => return,
            }
        } else if self
            .render_size
            .is_some_and(|t| (t.0, t.1) != (size.0, size.1))
        {
            if let Some(Engine(engine)) = self.engine.as_mut() {
                if engine.resize(size.0, size.1).is_err() {
                    return;
                }
            }
            self.render_size = Some(size);
        }

        let Some(Engine(engine)) = self.engine.as_mut() else {
            return;
        };
        let pcm = audio.pcm_since(&mut self.cursor);
        if !pcm.is_empty() {
            engine.push_pcm_f32(&pcm, 2);
        }
        let time = frame.time().as_secs_f64();
        let clock = lactea::FrameClock {
            time,
            frame: self.frame,
        };

        if capped == target_size {
            if let Some(u) = self.upsampler.as_mut() {
                u.scaled = None;
            }
            let target = frame.target().clone();
            engine.render(frame.encoder(), &target, clock);
        } else {
            let device = frame.device();
            let upsampler = self
                .upsampler
                .get_or_insert_with(|| Upsampler::new(device, format));
            if upsampler.format != format {
                *upsampler = Upsampler::new(device, format);
            }
            let scaled_view = upsampler
                .ensure_target(device, capped.0, capped.1)
                .view
                .clone();
            let dst = frame.target().clone();
            engine.render(frame.encoder(), &scaled_view, clock);
            upsampler.blit(frame.encoder(), &dst);
        }
        self.frame = self.frame.wrapping_add(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        collections::HashSet,
        future::Future,
        pin::Pin,
        sync::Arc,
        task::{Context, Poll, Wake, Waker},
    };

    struct NoopWake;
    impl Wake for NoopWake {
        fn wake(self: Arc<Self>) {}
    }

    fn block_on<F: Future>(fut: F) -> F::Output {
        let waker = Waker::from(Arc::new(NoopWake));
        let mut cx = Context::from_waker(&waker);
        let mut fut = std::pin::pin!(fut);
        loop {
            match Pin::as_mut(&mut fut).poll(&mut cx) {
                Poll::Ready(val) => return val,
                Poll::Pending => std::thread::yield_now(),
            }
        }
    }

    #[cfg(target_os = "macos")]
    mod capture {
        include!("milkdrop_capture.rs");
    }

    #[test]
    fn bundled_preset_library_is_curated_and_documented() {
        let total = BUNDLED_PRESETS.len() + 1; // + Idle
        assert!(
            (20..=60).contains(&total),
            "expected 20..=60 presets, got {total}"
        );

        let mut names = HashSet::new();
        let doc = include_str!("presets/PRESETS.md");
        for preset in BUNDLED_PRESETS {
            assert!(!preset.name.is_empty());
            assert!(
                names.insert(preset.name),
                "duplicate preset name: {}",
                preset.name
            );
            assert!(
                preset.source.contains("[preset00]"),
                "missing [preset00] in {}",
                preset.file
            );
            assert!(
                !preset.source.contains("sampler_rand"),
                "external texture in {}",
                preset.file
            );
            assert!(
                doc.contains(preset.file),
                "PRESETS.md missing {}",
                preset.file
            );
            assert!(
                doc.contains(preset.name),
                "PRESETS.md missing {}",
                preset.name
            );
        }
        assert!(
            doc.contains("CC0-1.0"),
            "PRESETS.md missing CC0-1.0 license"
        );
        assert!(
            doc.contains("MIT OR Apache-2.0"),
            "PRESETS.md missing Idle license"
        );
        assert!(doc.contains("Idle"), "PRESETS.md missing Idle preset");
    }

    #[test]
    fn presets_from_dir_sorts_milk_files_and_ignores_others() {
        let dir = std::env::temp_dir().join(format!("heya-milkdrop-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("zebra.milk"), "[preset00]\n").unwrap();
        std::fs::write(dir.join("alpha.MILK"), "[preset00]\n").unwrap();
        std::fs::write(dir.join("notes.txt"), "ignore me").unwrap();

        let list = presets_from_dir(&dir);
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(list[0].0, "Heya Aurora");
        assert_eq!(list[BUNDLED_PRESETS.len()].0, "Idle");
        let extra: Vec<&str> = list[BUNDLED_PRESETS.len() + 1 + heya_presets::PRESETS.len()..]
            .iter()
            .map(|(n, _)| n.as_str())
            .collect();
        assert_eq!(extra, vec!["alpha", "zebra"]);
    }

    #[test]
    fn capped_size_limits_to_4k_and_window_size() {
        assert_eq!(capped_size(0, 0), (1, 1));
        assert_eq!(capped_size(1280, 720), (1280, 720));
        assert_eq!(capped_size(1920, 1080), (1920, 1080));
        assert_eq!(capped_size(3840, 2160), (3840, 2160));
        assert_eq!(capped_size(5120, 2880), (3840, 2160));
        assert_eq!(capped_size(6016, 3384), (3840, 2160));
        assert_eq!(capped_size(5120, 2160), (3840, 1620));
        assert_eq!(capped_size(2560, 2880), (1920, 2160));
    }

    #[test]
    fn milkdrop_view_props_and_pause_control() {
        let mut view = MilkdropView::default();
        assert_eq!(view.blend_seconds, DEFAULT_BLEND_SECONDS);
        assert!(!view.paused);
        assert_eq!(transition_for(false, 2.0), lactea::Transition::Cut);
        assert_eq!(transition_for(true, 0.0), lactea::Transition::Cut);
        assert_eq!(
            transition_for(true, 2.0),
            lactea::Transition::Soft { seconds: 2.0 }
        );

        view.set_prop("paused", Some(&JsonValue::Bool(true)));
        assert!(view.paused);
        assert!(!view.animating());

        view.set_prop("blendSeconds", Some(&JsonValue::from(0.0)));
        assert_eq!(view.blend_seconds, 0.0);

        view.set_prop("preset", Some(&JsonValue::from(3)));
        assert_eq!(view.desired_key(), "bundled:3");

        view.set_prop("presetName", Some(&JsonValue::from("User Test")));
        view.set_prop("presetSource", Some(&JsonValue::from("[preset00]\n")));
        assert!(view.desired_key().starts_with("custom:User Test:"));

        view.set_prop("presetSource", None);
        assert_eq!(view.desired_key(), "bundled:3");
    }

    #[test]
    fn all_bundled_presets_compile_in_lactea() {
        let require_classics = std::env::var_os("HEYA_MILKDROP_REQUIRE_CLASSICS").is_some();
        if require_classics {
            assert!(
                !heya_presets::PRESETS.is_empty(),
                "run make presets before this test"
            );
            assert_eq!(heya_presets::licenses().len(), 3);
        }
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let adapter = block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default()));
        let Ok(adapter) = adapter else {
            assert!(
                !require_classics,
                "the classic preset check needs a GPU adapter"
            );
            for p in BUNDLED_PRESETS {
                let _ = lactea::compat_for_preset(p.source.as_bytes());
            }
            let _ = lactea::compat_for_preset(lactea::IDLE_PRESET.as_bytes());
            return;
        };
        let Ok((device, queue)) =
            block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
        else {
            assert!(
                !require_classics,
                "the classic preset check needs a GPU device"
            );
            return;
        };
        let config = lactea::EngineConfig {
            width: 64,
            height: 64,
            output_format: wgpu::TextureFormat::Rgba8Unorm,
            sample_rate: 44_100,
            fps: 60,
            ..Default::default()
        };
        let mut engine = lactea::Engine::new(&device, &queue, config).expect("lactea engine");
        engine.set_texture_provider(Box::new(BundledTextures));
        for preset in BUNDLED_PRESETS {
            let report = engine
                .load_preset(
                    preset.source.as_bytes(),
                    preset.name,
                    lactea::Transition::Cut,
                )
                .unwrap_or_else(|e| panic!("preset {} failed to load: {e}", preset.name));
            assert!(
                report.shader_fallbacks.is_empty(),
                "preset {} had shader fallbacks: {:?}",
                preset.name,
                report.shader_fallbacks
            );
            assert!(
                report.unresolved_textures.is_empty(),
                "preset {} had unresolved textures: {:?}",
                preset.name,
                report.unresolved_textures
            );
        }
        let idle = engine
            .load_preset(
                lactea::IDLE_PRESET.as_bytes(),
                "Idle",
                lactea::Transition::Cut,
            )
            .expect("Idle preset failed to load");
        assert!(idle.shader_fallbacks.is_empty());
        assert!(idle.unresolved_textures.is_empty());
        for preset in heya_presets::PRESETS {
            let report = engine
                .load_preset(preset.bytes(), preset.name, lactea::Transition::Cut)
                .unwrap_or_else(|error| panic!("{} failed to load: {error}", preset.name));
            assert!(
                report.shader_fallbacks.is_empty(),
                "{}: {:?}",
                preset.name,
                report.shader_fallbacks
            );
            assert!(
                report.unresolved_textures.is_empty(),
                "{}: {:?}",
                preset.name,
                report.unresolved_textures
            );
        }
    }
}
