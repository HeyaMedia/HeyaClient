//! macOS HDR presentation. AppKit owns the view, the player owns color
//! selection and only libmpv's CGL thread creates and destroys framebuffers.
use std::{
    ffi::c_void,
    ptr::{self, NonNull},
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use nsh_core::JsonValue;
use nsh_platform_macos::{Components, NativeComponent, objc2::rc::Retained, objc2_app_kit::NSView};

use super::{session, surface::Frames, view::Source};

unsafe extern "C" {
    fn heya_edr_watch();
    fn heya_edr_available() -> bool;
    fn heya_edr_view(output: *mut *mut c_void) -> *mut NSView;
    fn heya_edr_release(pointer: *mut c_void);
    fn heya_edr_capable(output: *mut c_void) -> bool;
    fn heya_edr_headroom(output: *mut c_void) -> f64;
    fn heya_edr_sampled_peak(output: *mut c_void) -> f64;
    fn heya_edr_visible(output: *mut c_void) -> bool;
    fn heya_edr_hide(output: *mut c_void);
    fn heya_edr_renderer(output: *mut c_void) -> *mut c_void;
    fn heya_edr_begin(renderer: *mut c_void, width: u32, height: u32, peak: f32) -> u32;
    fn heya_edr_present(renderer: *mut c_void) -> bool;
}

pub fn register(components: &Components) {
    // SAFETY: installs the observer once on AppKit's main queue.
    unsafe { heya_edr_watch() };
    components.register("heya-native/edr", Rc::new(|_| Box::new(View::new())));
}

pub fn available() -> bool {
    // SAFETY: reads an atomic snapshot, without accessing AppKit on this thread.
    unsafe { heya_edr_available() }
}

struct View {
    view: Retained<NSView>,
    output: Arc<Output>,
    frames: Option<Arc<Frames>>,
}

impl View {
    fn new() -> Self {
        let mut output = ptr::null_mut();
        // SAFETY: the platform creates components on the main thread. Both
        // objects returned by the bridge transfer one strong reference.
        let view = unsafe { Retained::from_raw(heya_edr_view(&mut output)) }.expect("video view");
        let output = Arc::new(Output {
            raw: NonNull::new(output).expect("video output"),
            failed: AtomicBool::new(false),
        });
        Self {
            view,
            output,
            frames: None,
        }
    }

    fn detach(&mut self) {
        if let Some(frames) = self.frames.take() {
            let mut state = frames.lock();
            if state
                .display
                .as_ref()
                .is_some_and(|display| Arc::ptr_eq(display, &self.output))
            {
                state.display = None;
            }
        }
        self.output.hide();
    }
}

impl NativeComponent for View {
    fn view(&self) -> Retained<NSView> {
        self.view.clone()
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        if name != "session" {
            return;
        }
        let Some(Source::Surfaces(frames)) = value
            .and_then(JsonValue::as_f64)
            .and_then(|id| session::source(id as u64))
        else {
            self.detach();
            return;
        };
        if self
            .frames
            .as_ref()
            .is_some_and(|old| Arc::ptr_eq(old, &frames))
        {
            return;
        }
        if self.frames.is_some() {
            self.detach();
        }
        frames.lock().display = Some(self.output.clone());
        self.frames = Some(frames);
    }
}

impl Drop for View {
    fn drop(&mut self) {
        self.detach();
    }
}

pub struct Output {
    raw: NonNull<c_void>,
    failed: AtomicBool,
}

// SAFETY: this is a retained output object, never an NSView. Its display
// properties are atomic. Layer mutations run on main or in a CA transaction.
unsafe impl Send for Output {}
unsafe impl Sync for Output {}

impl Output {
    pub fn capable(&self) -> bool {
        !self.failed.load(Ordering::Acquire) && unsafe { heya_edr_capable(self.raw.as_ptr()) }
    }

    pub fn visible(&self) -> bool {
        unsafe { heya_edr_visible(self.raw.as_ptr()) }
    }

    pub fn headroom(&self) -> Option<f64> {
        let value = unsafe { heya_edr_headroom(self.raw.as_ptr()) };
        (value.is_finite() && value >= 1.0).then_some(value)
    }

    pub fn sampled_peak(&self) -> Option<f64> {
        let peak = unsafe { heya_edr_sampled_peak(self.raw.as_ptr()) };
        (peak.is_finite() && peak >= 0.0).then_some(peak)
    }

    pub fn hide(&self) {
        unsafe { heya_edr_hide(self.raw.as_ptr()) };
    }

    pub fn fail(&self) {
        if !self.failed.swap(true, Ordering::AcqRel) {
            eprintln!("[heya] HDR target unavailable, switching to SDR");
        }
        self.hide();
    }
}

impl Drop for Output {
    fn drop(&mut self) {
        // SAFETY: balances the ownership transferred by heya_edr_view.
        unsafe { heya_edr_release(self.raw.as_ptr()) };
    }
}

pub struct Presenter {
    raw: NonNull<c_void>,
    pub output: Arc<Output>,
}

impl Presenter {
    pub fn new(output: Arc<Output>) -> Option<Self> {
        // SAFETY: the caller keeps the CGL context current for this lifetime.
        let raw = NonNull::new(unsafe { heya_edr_renderer(output.raw.as_ptr()) })?;
        Some(Self { raw, output })
    }

    pub fn framebuffer(&self, width: u32, height: u32, peak: f32) -> u32 {
        unsafe { heya_edr_begin(self.raw.as_ptr(), width, height, peak) }
    }

    pub fn present(&self) -> bool {
        unsafe { heya_edr_present(self.raw.as_ptr()) }
    }
}

impl Drop for Presenter {
    fn drop(&mut self) {
        // SAFETY: the renderer is confined to the thread owning the GL targets.
        unsafe { heya_edr_release(self.raw.as_ptr()) };
    }
}
