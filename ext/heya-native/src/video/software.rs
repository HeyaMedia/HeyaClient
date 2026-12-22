//! The software frame source, for Windows, Linux and macOS with
//! `HEYA_VIDEO_RENDERER=software`. libmpv's software renderer draws each
//! frame into a CPU buffer at the view's size, on a render thread of the
//! session's own; the GPU view uploads the newest buffer with
//! `Queue::write_texture` ([`super::view`]). Decoding can still use the
//! hardware (`hwdec=auto-copy`).
//!
//! As with the macOS path, libmpv's update callback only wakes the render
//! thread, and the render thread wakes the view after each frame, so a
//! paused video draws nothing.

use std::{
    ffi::{c_int, c_void},
    ptr,
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
    thread::JoinHandle,
};

use nsh_gpu::GpuWaker;

use super::mpv::{self, Api, Handle, RenderContext};

/// libmpv's fastest paths want rows and the buffer aligned to 64 bytes.
#[repr(C, align(64))]
#[derive(Clone, Copy)]
struct Block([u8; 64]);

/// A frame in memory: `rgb0` pixels (red first; the fourth byte is
/// undefined), rows `stride` bytes apart.
pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub stride: usize,
    blocks: Vec<Block>,
}

impl Picture {
    fn new(width: u32, height: u32) -> Picture {
        let stride = (width as usize * 4).next_multiple_of(64);
        let blocks = vec![Block([0; 64]); (stride * height as usize).div_ceil(64)];
        Picture {
            width,
            height,
            stride,
            blocks,
        }
    }

    /// Its pixels, row after row.
    pub fn bytes(&self) -> &[u8] {
        // SAFETY: the blocks hold at least `stride * height` initialized bytes.
        unsafe {
            std::slice::from_raw_parts(
                self.blocks.as_ptr().cast(),
                self.stride * self.height as usize,
            )
        }
    }

    fn pointer(&mut self) -> *mut c_void {
        self.blocks.as_mut_ptr().cast()
    }
}

#[derive(Default)]
pub struct State {
    /// The view's size in pixels; zero while no view shows the frames.
    pub want: (u32, u32),
    /// The newest frame the view has not taken.
    pub latest: Option<Picture>,
    /// The view that shows the frames and its wake handle.
    pub waker: Option<(u64, GpuWaker)>,
    /// Frames drawn, and their size, for statistics.
    pub rendered: u64,
    pub size: Option<(u32, u32)>,
    /// Buffers to draw into again.
    spare: Vec<Picture>,
    due: bool,
    pending: bool,
    wake: bool,
    stop: bool,
}

/// What the render thread and the view share.
#[derive(Default)]
pub struct Pixels {
    state: Mutex<State>,
    signal: Condvar,
}

impl Pixels {
    pub fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn kick(&self, state: &mut State) {
        state.wake = true;
        self.signal.notify_one();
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

    /// The newest frame, for the view to upload.
    pub fn take(&self) -> Option<Picture> {
        self.lock().latest.take()
    }

    /// The view uploaded `picture`: its buffer is drawn into again.
    pub fn recycle(&self, picture: Picture) {
        let mut state = self.lock();
        if state.spare.len() < 2 && (picture.width, picture.height) == state.want {
            state.spare.push(picture);
        }
    }

    /// libmpv's update callback: a frame is due. It only takes a lock.
    fn request(&self) {
        let mut state = self.lock();
        state.due = true;
        self.kick(&mut state);
    }

    fn stop(&self) {
        let mut state = self.lock();
        state.stop = true;
        self.kick(&mut state);
    }

    /// Sleeps until there is something to do: `Some(true)` for a new frame,
    /// `Some(false)` when the view changed, `None` once stopped.
    fn wait(&self) -> Option<bool> {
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

    /// Draws a frame when one is due or waiting and a view shows the frames,
    /// then wakes the view.
    fn draw(
        &self,
        new_frame: bool,
        render: impl FnOnce(&mut Picture) -> bool,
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
        let spare = state
            .spare
            .pop()
            .filter(|p| (p.width, p.height) == (width, height));
        state.pending = false;
        drop(state);

        let mut picture = spare.unwrap_or_else(|| Picture::new(width, height));
        if !render(&mut picture) {
            return;
        }

        let mut state = self.lock();
        if state.want != (width, height) {
            // The view changed size meanwhile: draw again at the new one.
            state.pending = true;
            self.kick(&mut state);
            return;
        }
        if let Some(old) = state.latest.replace(picture)
            && state.spare.len() < 2
        {
            state.spare.push(old);
        }
        state.rendered += 1;
        state.size = Some((width, height));
        let waker = state.waker.as_ref().map(|(_, w)| w.clone());
        drop(state);
        if let Some(waker) = waker {
            waker.wake();
        }
    }
}

unsafe extern "C" fn on_update(context: *mut c_void) {
    if !context.is_null() {
        // SAFETY: the context is the `Pixels` the render thread keeps alive
        // until it removes this callback.
        unsafe { &*(context as *const Pixels) }.request();
    }
}

/// The software render thread of a session.
pub struct Renderer {
    pixels: Arc<Pixels>,
    thread: Option<JoinHandle<()>>,
}

#[derive(Clone, Copy)]
struct Raw(*mut Handle);
// SAFETY: libmpv's handle may be used from any thread.
unsafe impl Send for Raw {}

impl Renderer {
    /// Starts the render thread for `handle` and waits until libmpv's
    /// render context exists (it must before a file loads).
    pub fn start(
        api: &'static Api,
        handle: *mut Handle,
        pixels: Arc<Pixels>,
    ) -> Result<Renderer, String> {
        let (ready, started) = std::sync::mpsc::sync_channel(1);
        let shared = pixels.clone();
        let raw = Raw(handle);
        let thread = std::thread::Builder::new()
            .name("heya-video-render".into())
            .spawn(move || {
                let raw = raw;
                run(api, raw.0, shared, ready)
            })
            .map_err(|e| format!("the render thread could not start: {e}"))?;
        let renderer = Renderer {
            pixels,
            thread: Some(thread),
        };
        match started.recv_timeout(std::time::Duration::from_secs(10)) {
            Ok(Ok(())) => Ok(renderer),
            Ok(Err(e)) => Err(e),
            Err(_) => Err("the video renderer did not start in time".into()),
        }
    }

    /// Stops the render thread; libmpv's render context is gone after.
    pub fn stop(&mut self) {
        self.pixels.stop();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Renderer {
    fn drop(&mut self) {
        self.stop();
    }
}

fn run(
    api: &'static Api,
    handle: *mut Handle,
    pixels: Arc<Pixels>,
    ready: std::sync::mpsc::SyncSender<Result<(), String>>,
) {
    let mut params = [
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_API_TYPE,
            data: c"sw".as_ptr() as *mut c_void,
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_INVALID,
            data: ptr::null_mut(),
        },
    ];
    let mut render: *mut RenderContext = ptr::null_mut();
    // SAFETY: valid parameters for the software renderer.
    let status = unsafe { (api.render_context_create)(&mut render, handle, params.as_mut_ptr()) };
    if status < 0 || render.is_null() {
        let _ = ready.send(Err(format!(
            "libmpv could not render in software: {}",
            api.error(status)
        )));
        return;
    }
    // SAFETY: `pixels` outlives the callback, which is removed below.
    unsafe {
        (api.render_context_set_update_callback)(
            render,
            Some(on_update),
            Arc::as_ptr(&pixels) as *mut c_void,
        );
    }
    let _ = ready.send(Ok(()));

    while let Some(due) = pixels.wait() {
        // SAFETY: the render context of this thread.
        let flags = if due {
            unsafe { (api.render_context_update)(render) }
        } else {
            0
        };
        pixels.draw(
            flags & mpv::RENDER_UPDATE_FRAME != 0,
            |picture| draw(api, render, picture),
            // SAFETY: the context is live and owned by this thread.
            || unsafe { mpv::skip_frame(api, render) },
        );
    }

    // SAFETY: removes the callback before `pixels` can go, then frees the
    // render context, as libmpv requires before the player is destroyed.
    unsafe {
        (api.render_context_set_update_callback)(render, None, ptr::null_mut());
        (api.render_context_free)(render);
    }
}

/// Draws libmpv's frame into `picture`, fitted with black bars.
fn draw(api: &'static Api, render: *mut RenderContext, picture: &mut Picture) -> bool {
    let mut size: [c_int; 2] = [picture.width as c_int, picture.height as c_int];
    let mut stride: usize = picture.stride;
    let mut params = [
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_SW_SIZE,
            data: size.as_mut_ptr().cast(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_SW_FORMAT,
            data: c"rgb0".as_ptr() as *mut c_void,
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_SW_STRIDE,
            data: (&mut stride as *mut usize).cast(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_SW_POINTER,
            data: picture.pointer(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_INVALID,
            data: ptr::null_mut(),
        },
    ];
    // SAFETY: a buffer of `stride * height` bytes, 64-byte aligned, that no
    // one else uses now. libmpv waits for the frame's time here.
    unsafe { (api.render_context_render)(render, params.as_mut_ptr()) >= 0 }
}
