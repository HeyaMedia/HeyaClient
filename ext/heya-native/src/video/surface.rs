//! A bridge from OpenGL to a GPU view: a producer thread draws frames with
//! OpenGL into a few IOSurfaces, and a [`super::view::SurfaceView`] samples
//! the newest finished one through Metal under the view's children.
//!
//! The video player uses it for libmpv ([`super::render`]). Another OpenGL
//! renderer (a projectM visualizer) can reuse it: own a [`Frames`], run a
//! thread that makes a [`GlContext`] current, loop on [`Frames::wait`], and
//! draw with [`Frames::draw`]. Register a `SurfaceView` whose lookup finds
//! the `Frames` by the view's `session` prop.
//!
//! Nothing here waits on the producer or on NSH's render thread. A producer
//! sleeps until it has a frame due, the view's size changes, or a surface
//! comes free; the view keeps a surface out of reuse until the GPU finished
//! the submission that sampled it.

use std::{
    ffi::{c_int, c_void},
    ptr,
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
};

use nsh_gpu::GpuWaker;
use objc2_core_foundation::{CFDictionary, CFNumber, CFRetained, CFString, CFType};
use objc2_io_surface::{
    IOSurfaceRef, kIOSurfaceBytesPerElement, kIOSurfaceBytesPerRow, kIOSurfaceHeight,
    kIOSurfacePixelFormat, kIOSurfaceWidth,
};

use super::gl::{self, Gl};

/// The surfaces of one size: the newest frame, the shown one, and two the
/// GPU may still read.
const SLOTS: usize = 4;
/// `'BGRA'`: 8 bits a channel, blue first in memory.
const BGRA: i32 = 0x4247_5241;

/// An IOSurface. IOSurfaces are kernel objects any thread may use.
pub struct Surface(pub CFRetained<IOSurfaceRef>);
// SAFETY: see above; Core Video and Metal hand them between threads.
unsafe impl Send for Surface {}
// SAFETY: as above; this type only reads the reference.
unsafe impl Sync for Surface {}

pub struct Slot {
    pub surface: Arc<Surface>,
    /// GPU submissions that sample it and have not finished.
    pub users: u32,
}

/// The surfaces at one size.
pub struct Pool {
    pub width: u32,
    pub height: u32,
    /// Changes with every new set of surfaces.
    pub generation: u64,
    pub slots: Vec<Slot>,
}

#[derive(Default)]
pub struct State {
    /// The view's size in pixels; zero while no view shows the frames.
    pub want: (u32, u32),
    pub display: Option<Arc<super::edr::Output>>,
    pub hdr: Option<(Arc<super::edr::Output>, f32)>,
    pub switching: bool,
    pub pool: Option<Pool>,
    /// The newest finished frame the view has not taken.
    pub latest: Option<usize>,
    /// The frame the view shows.
    pub shown: Option<usize>,
    /// The view that shows the frames and its wake handle.
    pub waker: Option<(u64, GpuWaker)>,
    /// Frames drawn, for statistics.
    pub rendered: u64,
    /// The producer has a new frame.
    due: bool,
    /// A frame waits for a view or a free surface.
    pub(super) pending: bool,
    /// The producer has something to do.
    wake: bool,
    stop: bool,
    generations: u64,
}

/// What a producer thread and its view share.
#[derive(Default)]
pub struct Frames {
    state: Mutex<State>,
    signal: Condvar,
}

impl Frames {
    pub fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Wakes the producer.
    fn kick(&self, state: &mut State) {
        state.wake = true;
        self.signal.notify_one();
    }

    /// Change color targets together with the producer's redraw request. Leave
    /// the last SDR frame under the native layer until its first frame arrives.
    pub fn set_hdr(&self, target: Option<(Arc<super::edr::Output>, f32)>) {
        let mut state = self.lock();
        if let Some((old, _)) = state.hdr.take()
            && target
                .as_ref()
                .is_none_or(|(new, _)| !Arc::ptr_eq(&old, new))
        {
            old.hide();
        }
        state.hdr = target;
        state.switching = false;
        state.pending = true;
        self.kick(&mut state);
    }

    /// A view of `width` × `height` pixels shows the frames.
    pub fn set_size(&self, width: u32, height: u32) {
        let mut state = self.lock();
        if state.want != (width, height) {
            state.want = (width, height);
            state.pending = true;
            self.kick(&mut state);
        }
    }

    /// The view `id` shows the frames and wakes with `waker`.
    pub fn attach(&self, id: u64, waker: GpuWaker) {
        let mut state = self.lock();
        state.waker = Some((id, waker));
        state.pending = true;
        self.kick(&mut state);
    }

    /// The view `id` went: nothing is drawn until another comes.
    pub fn detach(&self, id: u64) {
        let mut state = self.lock();
        if state.waker.as_ref().is_some_and(|(view, _)| *view == id) {
            state.waker = None;
            state.want = (0, 0);
            state.pending = false;
        }
    }

    /// The GPU finished a submission that sampled `slot` of `generation`.
    pub fn release(&self, generation: u64, slot: usize) {
        let mut state = self.lock();
        if let Some(pool) = state.pool.as_mut().filter(|p| p.generation == generation)
            && let Some(slot) = pool.slots.get_mut(slot)
        {
            slot.users = slot.users.saturating_sub(1);
        }
        if state.pending {
            self.kick(&mut state);
        }
    }

    /// The producer has a new frame to draw (from any thread; it only
    /// takes a lock, so libmpv's update callback may call it).
    pub fn request(&self) {
        let mut state = self.lock();
        state.due = true;
        self.kick(&mut state);
    }

    /// Asks the producer to end: its [`Frames::wait`] returns `None`.
    pub fn stop(&self) {
        let mut state = self.lock();
        state.stop = true;
        self.kick(&mut state);
    }

    /// For the producer thread: sleeps until there is something to do.
    /// `Some(true)` when [`Frames::request`] asked for a new frame,
    /// `Some(false)` when the view changed (redraw the last frame through
    /// [`Frames::draw`] then), `None` once stopped.
    pub fn wait(&self) -> Option<bool> {
        let state = self.lock();
        let mut state = self
            .signal
            .wait_while(state, |s| !s.wake && !s.stop)
            .unwrap_or_else(PoisonError::into_inner);
        state.wake = false;
        if state.stop {
            return None;
        }
        Some(std::mem::take(&mut state.due))
    }

    /// For the producer thread: draws a frame when one is due (`new_frame`)
    /// or waiting, a view shows the frames and a surface is free. `render`
    /// draws into the OpenGL framebuffer it gets, of the given size, with the
    /// picture's top in its first row; false when it drew nothing. Then the
    /// view wakes.
    pub fn draw(
        &self,
        targets: &mut Targets,
        new_frame: bool,
        render: impl FnOnce(u32, u32, u32) -> bool,
        skip: impl FnOnce(),
    ) {
        let mut state = self.lock();
        if !new_frame && !state.pending {
            return;
        }
        let (width, height) = state.want;
        if width == 0 || height == 0 {
            drop(state);
            if new_frame {
                skip();
            }
            return;
        }
        if state
            .pool
            .as_ref()
            .is_none_or(|p| (p.width, p.height) != (width, height))
        {
            drop(state);
            let pool = targets.surfaces(width, height);
            state = self.lock();
            state.generations += 1;
            state.latest = None;
            state.shown = None;
            state.pool = pool.map(|mut pool| {
                pool.generation = state.generations;
                pool
            });
        }
        let (latest, shown) = (state.latest, state.shown);
        let Some((width, height, free)) = state.pool.as_ref().map(|pool| {
            let free = (0..pool.slots.len())
                .find(|&i| Some(i) != latest && Some(i) != shown && pool.slots[i].users == 0);
            (pool.width, pool.height, free)
        }) else {
            state.pending = false;
            return;
        };
        let Some(slot) = free else {
            // The GPU still reads every surface: drawn once one comes free.
            state.pending = true;
            return;
        };
        state.pending = false;
        drop(state);

        let drew = render(targets.framebuffer(slot), width, height);
        // Metal reads the surface only once OpenGL is done with it.
        targets.finish();
        if !drew {
            return;
        }

        let mut state = self.lock();
        // A newer set of surfaces replaced this one meanwhile.
        if state.want != (width, height) {
            return;
        }
        state.latest = Some(slot);
        state.rendered += 1;
        let waker = state.waker.as_ref().map(|(_, w)| w.clone());
        drop(state);
        if let Some(waker) = waker {
            waker.wake();
        }
    }
}

/// A CGL context (OpenGL 3.2 core), current on the thread that made it
/// until it is dropped there.
pub struct GlContext {
    gl: &'static Gl,
    context: gl::Context,
}

impl GlContext {
    /// Makes a context and makes it current on this thread.
    pub fn current() -> Result<GlContext, String> {
        let gl = gl::gl()?;
        let attributes = [
            gl::PFA_OPENGL_PROFILE,
            gl::OPENGL_PROFILE_3_2_CORE,
            gl::PFA_ACCELERATED,
            gl::PFA_ALLOW_OFFLINE_RENDERERS,
            gl::PFA_COLOR_SIZE,
            24,
            0,
        ];
        let mut format = ptr::null_mut();
        let mut count = 0;
        // SAFETY: a zero-terminated attribute list and valid out pointers.
        let status =
            unsafe { (gl.choose_pixel_format)(attributes.as_ptr(), &mut format, &mut count) };
        if status != 0 || format.is_null() {
            return Err(format!("no OpenGL pixel format (CGL error {status})"));
        }
        let mut context = ptr::null_mut();
        // SAFETY: `format` came from CGLChoosePixelFormat.
        let status = unsafe { (gl.create_context)(format, ptr::null_mut(), &mut context) };
        // SAFETY: the context keeps what it needs of the format.
        unsafe { (gl.destroy_pixel_format)(format) };
        if status != 0 || context.is_null() {
            return Err(format!("no OpenGL context (CGL error {status})"));
        }
        // SAFETY: the context stays current on this thread until dropped.
        unsafe { (gl.set_current_context)(context) };
        Ok(GlContext { gl, context })
    }

    /// The surfaces' OpenGL objects in this context.
    pub fn targets(&self) -> Targets {
        Targets {
            gl: self.gl,
            context: self.context,
            targets: Vec::new(),
        }
    }
}

impl Drop for GlContext {
    fn drop(&mut self) {
        // SAFETY: nothing uses the context any more.
        unsafe {
            (self.gl.set_current_context)(ptr::null_mut());
            (self.gl.destroy_context)(self.context);
        }
    }
}

/// One surface's OpenGL objects.
struct Target {
    texture: u32,
    framebuffer: u32,
}

/// The OpenGL framebuffers of the current surfaces, on the producer's
/// thread. Drop it before its [`GlContext`].
pub struct Targets {
    gl: &'static Gl,
    context: gl::Context,
    targets: Vec<Target>,
}

impl Targets {
    fn framebuffer(&self, slot: usize) -> u32 {
        self.targets[slot].framebuffer
    }

    fn finish(&self) {
        // SAFETY: an OpenGL call on the current context.
        unsafe { (self.gl.finish)() };
    }

    /// New surfaces of `width` × `height` pixels with their OpenGL objects,
    /// replacing the old ones.
    fn surfaces(&mut self, width: u32, height: u32) -> Option<Pool> {
        self.delete();
        let mut slots = Vec::with_capacity(SLOTS);
        for _ in 0..SLOTS {
            let surface = surface(width, height)?;
            let target = self.target(&surface, width, height)?;
            self.targets.push(target);
            slots.push(Slot {
                surface: Arc::new(Surface(surface)),
                users: 0,
            });
        }
        Some(Pool {
            width,
            height,
            generation: 0,
            slots,
        })
    }

    /// A rectangle texture on `surface` and a framebuffer drawing into it.
    fn target(&self, surface: &IOSurfaceRef, width: u32, height: u32) -> Option<Target> {
        let gl = self.gl;
        let mut texture = 0;
        let mut framebuffer = 0;
        // SAFETY: OpenGL calls on this thread's current context, with a
        // surface of the size and format given.
        unsafe {
            (gl.gen_textures)(1, &mut texture);
            (gl.bind_texture)(gl::TEXTURE_RECTANGLE, texture);
            let status = (gl.tex_image_io_surface_2d)(
                self.context,
                gl::TEXTURE_RECTANGLE,
                gl::RGBA,
                width as c_int,
                height as c_int,
                gl::BGRA,
                gl::UNSIGNED_INT_8_8_8_8_REV,
                surface as *const IOSurfaceRef as *mut c_void,
                0,
            );
            (gl.bind_texture)(gl::TEXTURE_RECTANGLE, 0);
            if status != 0 {
                (gl.delete_textures)(1, &texture);
                return None;
            }
            (gl.gen_framebuffers)(1, &mut framebuffer);
            (gl.bind_framebuffer)(gl::FRAMEBUFFER, framebuffer);
            (gl.framebuffer_texture_2d)(
                gl::FRAMEBUFFER,
                gl::COLOR_ATTACHMENT0,
                gl::TEXTURE_RECTANGLE,
                texture,
                0,
            );
            let complete =
                (gl.check_framebuffer_status)(gl::FRAMEBUFFER) == gl::FRAMEBUFFER_COMPLETE;
            (gl.bind_framebuffer)(gl::FRAMEBUFFER, 0);
            if !complete {
                (gl.delete_framebuffers)(1, &framebuffer);
                (gl.delete_textures)(1, &texture);
                return None;
            }
        }
        Some(Target {
            texture,
            framebuffer,
        })
    }

    fn delete(&mut self) {
        for target in self.targets.drain(..) {
            // SAFETY: objects of this thread's context.
            unsafe {
                (self.gl.delete_framebuffers)(1, &target.framebuffer);
                (self.gl.delete_textures)(1, &target.texture);
            }
        }
    }
}

impl Drop for Targets {
    fn drop(&mut self) {
        self.delete();
    }
}

/// An IOSurface of `width` × `height` `'BGRA'` pixels.
fn surface(width: u32, height: u32) -> Option<CFRetained<IOSurfaceRef>> {
    // SAFETY: constants of IOSurface.
    let (keys, row): ([&CFString; 5], usize) = unsafe {
        (
            [
                kIOSurfaceWidth,
                kIOSurfaceHeight,
                kIOSurfaceBytesPerElement,
                kIOSurfaceBytesPerRow,
                kIOSurfacePixelFormat,
            ],
            IOSurfaceRef::align_property(kIOSurfaceBytesPerRow, width as usize * 4),
        )
    };
    let numbers = [
        CFNumber::new_i64(i64::from(width)),
        CFNumber::new_i64(i64::from(height)),
        CFNumber::new_i32(4),
        CFNumber::new_i64(row as i64),
        CFNumber::new_i32(BGRA),
    ];
    let values: Vec<&CFType> = numbers.iter().map(|n| n.as_ref()).collect();
    let properties = CFDictionary::<CFString, CFType>::from_slices(&keys, &values);
    // SAFETY: the dictionary holds IOSurface's properties, numbers each.
    unsafe { IOSurfaceRef::new(properties.as_opaque()) }
}
