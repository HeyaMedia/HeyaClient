//! The video's render thread: libmpv draws each frame with OpenGL into the
//! session's surfaces ([`super::surface`]), which the GPU view samples. The
//! thread owns its CGL context and every `mpv_render_*` call, as libmpv
//! requires. libmpv's update callback only wakes it, so a paused video
//! draws nothing.

use std::{
    ffi::{c_int, c_void},
    ptr,
    sync::Arc,
    thread::JoinHandle,
};

use super::{
    gl,
    mpv::{self, Api, Handle, RenderContext},
    surface::{Frames, GlContext},
};

unsafe extern "C" fn on_update(context: *mut c_void) {
    if !context.is_null() {
        // SAFETY: the context is the `Frames` the render thread keeps alive
        // until it removes this callback.
        unsafe { &*(context as *const Frames) }.request();
    }
}

/// The render thread of a session.
pub struct Renderer {
    frames: Arc<Frames>,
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
        frames: Arc<Frames>,
    ) -> Result<Renderer, String> {
        let (ready, started) = std::sync::mpsc::sync_channel(1);
        let shared = frames.clone();
        let raw = Raw(handle);
        let thread = std::thread::Builder::new()
            .name("heya-video-render".into())
            .spawn(move || {
                let raw = raw;
                run(api, raw.0, shared, ready)
            })
            .map_err(|e| format!("the render thread could not start: {e}"))?;
        let renderer = Renderer {
            frames,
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
        self.frames.stop();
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
    frames: Arc<Frames>,
    ready: std::sync::mpsc::SyncSender<Result<(), String>>,
) {
    let context = match GlContext::current() {
        Ok(context) => context,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    let render = match open(api, handle) {
        Ok(render) => render,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    // SAFETY: `frames` outlives the callback, which is removed below before
    // this thread lets go of it.
    unsafe {
        (api.render_context_set_update_callback)(
            render,
            Some(on_update),
            Arc::as_ptr(&frames) as *mut c_void,
        );
    }
    let _ = ready.send(Ok(()));

    let mut targets = context.targets();
    let mut hdr: Option<super::edr::Presenter> = None;
    while let Some(due) = frames.wait() {
        // SAFETY: the render context of this thread, its context current.
        let flags = if due {
            unsafe { (api.render_context_update)(render) }
        } else {
            0
        };
        let new_frame = flags & mpv::RENDER_UPDATE_FRAME != 0;
        let (output, switching, (width, height)) = {
            let mut state = frames.lock();
            // libmpv wakes us for non-frame updates too. Only a resize or
            // target change needs to resubmit a previous HDR frame.
            if state.hdr.is_some() && !state.switching {
                if !new_frame && !state.pending {
                    continue;
                }
                state.pending = false;
            }
            (state.hdr.clone(), state.switching, state.want)
        };
        if switching || width == 0 || height == 0 {
            if new_frame {
                // SAFETY: advance libmpv's clock while the view cannot draw.
                unsafe { mpv::skip_frame(api, render) };
            }
            continue;
        }
        if let Some((output, peak)) = output {
            if hdr
                .as_ref()
                .is_none_or(|presenter| !Arc::ptr_eq(&presenter.output, &output))
            {
                hdr = super::edr::Presenter::new(output.clone());
            }
            let framebuffer = hdr
                .as_ref()
                .map_or(0, |p| p.framebuffer(width, height, peak));
            if framebuffer == 0 {
                if new_frame {
                    unsafe { mpv::skip_frame(api, render) };
                }
                output.fail();
                continue;
            }
            const RGBA16F: u32 = 0x881a;
            if !draw(api, render, framebuffer, width, height, RGBA16F) {
                output.fail();
                continue;
            }
            let state = frames.lock();
            let current = !state.switching
                && state
                    .hdr
                    .as_ref()
                    .is_some_and(|(active, _)| Arc::ptr_eq(active, &output));
            drop(state);
            if current && hdr.as_ref().is_some_and(|p| p.present()) {
                frames.lock().rendered += 1;
            } else if current {
                output.fail();
            }
            continue;
        }
        hdr = None;
        frames.draw(
            &mut targets,
            new_frame,
            |framebuffer, width, height| draw(api, render, framebuffer, width, height, gl::RGBA8),
            // SAFETY: the context is live and current on this thread.
            || unsafe { mpv::skip_frame(api, render) },
        );
    }

    drop(hdr);
    drop(targets);
    // SAFETY: removes the callback before `frames` can go, then frees the
    // render context with its OpenGL context current, as libmpv requires
    // before the player is destroyed.
    unsafe {
        (api.render_context_set_update_callback)(render, None, ptr::null_mut());
        (api.render_context_free)(render);
    }
    drop(context);
}

/// libmpv's OpenGL render context, on the current OpenGL context.
fn open(api: &'static Api, handle: *mut Handle) -> Result<*mut RenderContext, String> {
    let mut init = mpv::OpenGlInitParams {
        get_proc_address: Some(gl::proc_address),
        get_proc_address_ctx: ptr::null_mut(),
    };
    let mut params = [
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_API_TYPE,
            data: c"opengl".as_ptr() as *mut c_void,
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_OPENGL_INIT_PARAMS,
            data: (&mut init as *mut mpv::OpenGlInitParams).cast(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_INVALID,
            data: ptr::null_mut(),
        },
    ];
    let mut render = ptr::null_mut();
    // SAFETY: valid parameters, an OpenGL context current.
    let status = unsafe { (api.render_context_create)(&mut render, handle, params.as_mut_ptr()) };
    if status < 0 || render.is_null() {
        return Err(format!(
            "libmpv could not render with OpenGL: {}",
            api.error(status)
        ));
    }
    Ok(render)
}

/// Draws libmpv's frame into `framebuffer`; false when it failed.
fn draw(
    api: &'static Api,
    render: *mut RenderContext,
    framebuffer: u32,
    width: u32,
    height: u32,
    format: u32,
) -> bool {
    let mut fbo = mpv::OpenGlFbo {
        fbo: framebuffer as c_int,
        w: width as c_int,
        h: height as c_int,
        internal_format: format as c_int,
    };
    // Rendered into a framebuffer, libmpv's first row is the picture's top,
    // which is the first row Metal reads.
    let mut flip: c_int = 0;
    let mut params = [
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_OPENGL_FBO,
            data: (&mut fbo as *mut mpv::OpenGlFbo).cast(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_FLIP_Y,
            data: (&mut flip as *mut c_int).cast(),
        },
        mpv::RenderParam {
            kind: mpv::RENDER_PARAM_INVALID,
            data: ptr::null_mut(),
        },
    ];
    // SAFETY: the framebuffer of a surface no one else uses now, this
    // thread's context current. libmpv waits for the frame's time here.
    unsafe { (api.render_context_render)(render, params.as_mut_ptr()) >= 0 }
}
