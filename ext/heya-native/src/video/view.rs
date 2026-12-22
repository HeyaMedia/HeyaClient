//! The GPU view that shows a session's frames (the video's is
//! `gpuView("heya-native/video")`). It runs on NSH's render thread and
//! draws the newest frame, fitted inside the view, from one of two sources:
//!
//! - IOSurfaces an OpenGL producer drew (macOS, [`super::surface`]): sampled
//!   through Metal, each kept out of reuse until the GPU completes the frame.
//! - CPU buffers libmpv's software renderer drew ([`super::software`]):
//!   uploaded with `Queue::write_texture`, which copies at once.
//!
//! Its `session` prop names the source, which its lookup finds.

use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};

use nsh_core::JsonValue;
use nsh_gpu::{GpuContext, GpuFrame, GpuRenderer, GpuWaker, wgpu};
#[cfg(target_os = "macos")]
use objc2_metal::{
    MTLDevice, MTLPixelFormat, MTLTextureDescriptor, MTLTextureType, MTLTextureUsage,
};

use super::software::{Picture, Pixels};
#[cfg(target_os = "macos")]
use super::surface::{Frames, Surface};

const SHADER: &str = r"
struct Out {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
};

@vertex
fn vertex(@builtin(vertex_index) i: u32) -> Out {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    var out: Out;
    out.position = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2f(p.x, 1.0 - p.y);
    return out;
}

@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var linear_sampler: sampler;

@fragment
fn fragment(in: Out) -> @location(0) vec4f {
    return vec4f(textureSample(picture, linear_sampler, in.uv).rgb, 1.0);
}
";

static NEXT_VIEW: AtomicU64 = AtomicU64::new(1);

/// Where a view's frames come from.
#[derive(Clone)]
pub enum Source {
    /// IOSurfaces an OpenGL producer drew.
    #[cfg(target_os = "macos")]
    Surfaces(Arc<Frames>),
    /// CPU buffers libmpv's software renderer drew.
    Pixels(Arc<Pixels>),
}

impl Source {
    fn attach(&self, id: u64, waker: GpuWaker) {
        match self {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => frames.attach(id, waker),
            Source::Pixels(pixels) => pixels.attach(id, waker),
        }
    }

    fn detach(&self, id: u64) {
        match self {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => frames.detach(id),
            Source::Pixels(pixels) => pixels.detach(id),
        }
    }

    /// Frames drawn and their size in pixels, for statistics.
    pub fn drawn(&self) -> (u64, Option<(u32, u32)>) {
        match self {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => {
                let state = frames.lock();
                let size = if state.hdr.is_some() {
                    Some(state.want)
                } else {
                    state.pool.as_ref().map(|p| (p.width, p.height))
                };
                (state.rendered, size)
            }
            Source::Pixels(pixels) => {
                let state = pixels.lock();
                (state.rendered, state.size)
            }
        }
    }

    /// How frames reach the view, for statistics.
    pub fn label(&self) -> &'static str {
        match self {
            #[cfg(target_os = "macos")]
            Source::Surfaces(_) => "libmpv OpenGL → IOSurface → Metal",
            Source::Pixels(_) => "libmpv software → wgpu",
        }
    }
}

/// Finds the source a view's `session` prop names.
pub type Lookup = fn(u64) -> Option<Source>;

/// A texture the view samples and its bind group.
struct Bound {
    texture: wgpu::Texture,
    group: wgpu::BindGroup,
    size: (u32, u32),
}

/// What a frame shows.
enum Show {
    #[cfg(target_os = "macos")]
    Slot(usize),
    Uploaded,
}

pub struct SurfaceView {
    id: u64,
    lookup: Lookup,
    waker: Option<GpuWaker>,
    source: Option<Source>,
    layout: Option<wgpu::BindGroupLayout>,
    sampler: Option<wgpu::Sampler>,
    pipeline: Option<(wgpu::TextureFormat, wgpu::RenderPipeline)>,
    /// The surfaces' textures, of `generation`.
    imported: Vec<Option<Bound>>,
    generation: u64,
    /// The texture the newest CPU frame was uploaded to.
    uploaded: Option<Bound>,
}

impl SurfaceView {
    /// A view whose `session` prop `lookup` resolves.
    pub fn new(lookup: Lookup) -> Self {
        SurfaceView {
            id: NEXT_VIEW.fetch_add(1, Ordering::Relaxed),
            lookup,
            waker: None,
            source: None,
            layout: None,
            sampler: None,
            pipeline: None,
            imported: Vec::new(),
            generation: 0,
            uploaded: None,
        }
    }

    fn attach(&mut self, source: Option<Source>) {
        if let Some(old) = self.source.take() {
            old.detach(self.id);
        }
        self.imported.clear();
        self.generation = 0;
        self.uploaded = None;
        if let (Some(source), Some(waker)) = (&source, &self.waker) {
            source.attach(self.id, waker.clone());
        }
        self.source = source;
    }

    fn pipeline(
        &mut self,
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
    ) -> Option<&wgpu::RenderPipeline> {
        if self.pipeline.as_ref().is_none_or(|(f, _)| *f != format) {
            let layout = self.layout.as_ref()?;
            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("heya video"),
                source: wgpu::ShaderSource::Wgsl(SHADER.into()),
            });
            let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("heya video"),
                bind_group_layouts: &[Some(layout)],
                immediate_size: 0,
            });
            let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("heya video"),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vertex"),
                    compilation_options: Default::default(),
                    buffers: &[],
                },
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some("fragment"),
                    compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview_mask: None,
                cache: None,
            });
            self.pipeline = Some((format, pipeline));
        }
        self.pipeline.as_ref().map(|(_, p)| p)
    }

    /// `texture` with the view's sampler, as the shader's bind group.
    fn bind(
        &self,
        device: &wgpu::Device,
        texture: wgpu::Texture,
        size: (u32, u32),
    ) -> Option<Bound> {
        let view = texture.create_view(&Default::default());
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("heya video frame"),
            layout: self.layout.as_ref()?,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(self.sampler.as_ref()?),
                },
            ],
        });
        Some(Bound {
            texture,
            group,
            size,
        })
    }

    /// The bind group of `surface`'s texture, imported once per set of
    /// surfaces.
    #[cfg(target_os = "macos")]
    fn surface_group(
        &mut self,
        device: &wgpu::Device,
        generation: u64,
        slot: usize,
        surface: &Surface,
        size: (u32, u32),
    ) -> Option<()> {
        if self.generation != generation {
            self.generation = generation;
            self.imported.clear();
        }
        if self.imported.len() <= slot {
            self.imported.resize_with(slot + 1, || None);
        }
        if self.imported[slot].is_none() {
            let texture = import(device, surface, size.0, size.1)?;
            self.imported[slot] = Some(self.bind(device, texture, size)?);
        }
        Some(())
    }

    /// Uploads `picture` into the view's texture, made again at a new size.
    fn upload(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        picture: &Picture,
    ) -> Option<()> {
        let size = (picture.width, picture.height);
        let extent = wgpu::Extent3d {
            width: size.0,
            height: size.1,
            depth_or_array_layers: 1,
        };
        if self.uploaded.as_ref().is_none_or(|u| u.size != size) {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("heya video frame"),
                size: extent,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            self.uploaded = Some(self.bind(device, texture, size)?);
        }
        let uploaded = self.uploaded.as_ref()?;
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &uploaded.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            picture.bytes(),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(picture.stride as u32),
                rows_per_image: Some(size.1),
            },
            extent,
        );
        Some(())
    }

    /// Picks the frame to show, holding a surface for this submission.
    fn pick(&mut self, frame: &mut GpuFrame<'_>) -> Option<Show> {
        let (width, height) = (frame.width(), frame.height());
        let device = frame.device().clone();
        match self.source.clone()? {
            #[cfg(target_os = "macos")]
            Source::Surfaces(frames) => {
                frames.set_size(width, height);
                let mut state = frames.lock();
                if let Some(latest) = state.latest.take() {
                    state.shown = Some(latest);
                }
                let slot = state.shown?;
                let pool = state.pool.as_mut()?;
                let generation = pool.generation;
                let size = (pool.width, pool.height);
                let entry = pool.slots.get_mut(slot)?;
                entry.users += 1;
                let surface = entry.surface.clone();
                drop(state);
                let held = frames.clone();
                frame.on_gpu_done(move || held.release(generation, slot));
                self.surface_group(&device, generation, slot, &surface, size)?;
                Some(Show::Slot(slot))
            }
            Source::Pixels(pixels) => {
                pixels.set_size(width, height);
                if let Some(picture) = pixels.take() {
                    let queue = frame.queue().clone();
                    self.upload(&device, &queue, &picture);
                    pixels.recycle(picture);
                }
                self.uploaded.as_ref().map(|_| Show::Uploaded)
            }
        }
    }
}

impl GpuRenderer for SurfaceView {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        let device = cx.device();
        self.layout = Some(
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("heya video"),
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
            }),
        );
        self.sampler = Some(device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("heya video"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        }));
        self.waker = Some(cx.waker());
        let source = self.source.take();
        self.attach(source);
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        if name == "session" {
            let source = value
                .and_then(JsonValue::as_f64)
                .and_then(|id| (self.lookup)(id as u64));
            match (&self.source, &source) {
                #[cfg(target_os = "macos")]
                (Some(Source::Surfaces(a)), Some(Source::Surfaces(b))) if Arc::ptr_eq(a, b) => {}
                (Some(Source::Pixels(a)), Some(Source::Pixels(b))) if Arc::ptr_eq(a, b) => {}
                _ => self.attach(source),
            }
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let (width, height) = (frame.width(), frame.height());
        let device = frame.device().clone();
        let format = frame.format();
        let show = self.pick(frame);
        let ready = self.pipeline(&device, format).is_some();

        let target = frame.target().clone();
        let mut pass = frame
            .encoder()
            .begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("heya video"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
        let bound = match show {
            #[cfg(target_os = "macos")]
            Some(Show::Slot(slot)) => self.imported.get(slot).and_then(Option::as_ref),
            Some(Show::Uploaded) => self.uploaded.as_ref(),
            None => None,
        };
        let (Some(bound), Some((_, pipeline)), true) = (bound, self.pipeline.as_ref(), ready)
        else {
            return;
        };
        // libmpv drew the picture to fit its target; a target of another
        // size (during a resize) is fitted inside the view.
        let (w, h) = bound.size;
        let scale = (width as f32 / w as f32).min(height as f32 / h as f32);
        let (vw, vh) = (w as f32 * scale, h as f32 * scale);
        pass.set_viewport(
            (width as f32 - vw) / 2.0,
            (height as f32 - vh) / 2.0,
            vw,
            vh,
            0.0,
            1.0,
        );
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bound.group, &[]);
        pass.draw(0..3, 0..1);
    }
}

impl Drop for SurfaceView {
    fn drop(&mut self) {
        if let Some(source) = self.source.take() {
            source.detach(self.id);
        }
    }
}

#[cfg(target_os = "macos")]
/// `surface` as a texture of `device`, through Metal.
fn import(
    device: &wgpu::Device,
    surface: &Surface,
    width: u32,
    height: u32,
) -> Option<wgpu::Texture> {
    // SAFETY: the raw device is only read, to make a texture of it.
    let hal = unsafe { device.as_hal::<wgpu::hal::api::Metal>() }?;
    // SAFETY: a 2D texture the size and format of the surface, sampled only.
    let raw = unsafe {
        let descriptor =
            MTLTextureDescriptor::texture2DDescriptorWithPixelFormat_width_height_mipmapped(
                MTLPixelFormat::BGRA8Unorm,
                width as usize,
                height as usize,
                false,
            );
        descriptor.setUsage(MTLTextureUsage::ShaderRead);
        hal.raw_device()
            .newTextureWithDescriptor_iosurface_plane(&descriptor, &surface.0, 0)?
    };
    drop(hal);
    // SAFETY: `raw` is a 2D texture of the device's Metal device, one level
    // and one layer, BGRA8, of the size given.
    let hal_texture = unsafe {
        wgpu::hal::metal::Device::texture_from_raw(
            raw,
            wgpu::TextureFormat::Bgra8Unorm,
            MTLTextureType::Type2D,
            1,
            1,
            wgpu::hal::CopyExtent {
                width,
                height,
                depth: 1,
            },
            None,
        )
    };
    // SAFETY: the descriptor says what `hal_texture` is.
    Some(unsafe {
        device.create_texture_from_hal::<wgpu::hal::api::Metal>(
            hal_texture,
            &wgpu::TextureDescriptor {
                label: Some("heya video frame"),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Bgra8Unorm,
                usage: wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            wgpu::TextureUses::UNINITIALIZED,
        )
    })
}
