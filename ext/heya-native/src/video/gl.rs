//! The CGL and OpenGL calls of the video's render thread, resolved at run
//! time from the system's OpenGL framework (libmpv's render API draws with
//! OpenGL; Metal reads the result through a shared IOSurface).

use std::{
    ffi::{CStr, c_char, c_int, c_void},
    sync::OnceLock,
};

use super::mpv::{open_library, symbol};

pub type Context = *mut c_void;
pub type PixelFormat = *mut c_void;

pub const PFA_ACCELERATED: c_int = 73;
pub const PFA_ALLOW_OFFLINE_RENDERERS: c_int = 96;
pub const PFA_COLOR_SIZE: c_int = 8;
pub const PFA_OPENGL_PROFILE: c_int = 99;
pub const OPENGL_PROFILE_3_2_CORE: c_int = 0x3200;

pub const TEXTURE_RECTANGLE: u32 = 0x84F5;
pub const RGBA: u32 = 0x1908;
pub const RGBA8: u32 = 0x8058;
pub const BGRA: u32 = 0x80E1;
pub const UNSIGNED_INT_8_8_8_8_REV: u32 = 0x8367;
pub const FRAMEBUFFER: u32 = 0x8D40;
pub const COLOR_ATTACHMENT0: u32 = 0x8CE0;
pub const FRAMEBUFFER_COMPLETE: u32 = 0x8CD5;

const FRAMEWORK: &str = "/System/Library/Frameworks/OpenGL.framework/OpenGL";

/// The OpenGL framework's functions the render thread calls.
pub struct Gl {
    library: usize,
    pub choose_pixel_format: unsafe extern "C" fn(*const c_int, *mut PixelFormat, *mut c_int) -> c_int,
    pub destroy_pixel_format: unsafe extern "C" fn(PixelFormat) -> c_int,
    pub create_context: unsafe extern "C" fn(PixelFormat, Context, *mut Context) -> c_int,
    pub destroy_context: unsafe extern "C" fn(Context) -> c_int,
    pub set_current_context: unsafe extern "C" fn(Context) -> c_int,
    pub tex_image_io_surface_2d: unsafe extern "C" fn(
        Context,
        u32,
        u32,
        c_int,
        c_int,
        u32,
        u32,
        *mut c_void,
        u32,
    ) -> c_int,
    pub gen_textures: unsafe extern "C" fn(c_int, *mut u32),
    pub delete_textures: unsafe extern "C" fn(c_int, *const u32),
    pub bind_texture: unsafe extern "C" fn(u32, u32),
    pub gen_framebuffers: unsafe extern "C" fn(c_int, *mut u32),
    pub delete_framebuffers: unsafe extern "C" fn(c_int, *const u32),
    pub bind_framebuffer: unsafe extern "C" fn(u32, u32),
    pub framebuffer_texture_2d: unsafe extern "C" fn(u32, u32, u32, u32, c_int),
    pub check_framebuffer_status: unsafe extern "C" fn(u32) -> u32,
    pub finish: unsafe extern "C" fn(),
}

/// The framework, loaded once; why not when it cannot be.
pub fn gl() -> Result<&'static Gl, String> {
    static GL: OnceLock<Result<Gl, String>> = OnceLock::new();
    GL.get_or_init(load).as_ref().map_err(Clone::clone)
}

// Each transmute's target is the type of the struct field it fills.
#[allow(clippy::missing_transmute_annotations)]
fn load() -> Result<Gl, String> {
    let library = open_library(FRAMEWORK).map_err(|e| format!("the OpenGL framework could not be loaded: {e}"))?;
    macro_rules! find {
        ($name:literal) => {{
            let address = symbol(library, $name);
            if address.is_null() {
                return Err(format!("OpenGL has no {}", $name.to_string_lossy()));
            }
            // SAFETY: the symbol is the framework's function of the declared
            // type (CGL and OpenGL headers).
            unsafe { std::mem::transmute::<*mut c_void, _>(address) }
        }};
    }
    Ok(Gl {
        library: library as usize,
        choose_pixel_format: find!(c"CGLChoosePixelFormat"),
        destroy_pixel_format: find!(c"CGLDestroyPixelFormat"),
        create_context: find!(c"CGLCreateContext"),
        destroy_context: find!(c"CGLDestroyContext"),
        set_current_context: find!(c"CGLSetCurrentContext"),
        tex_image_io_surface_2d: find!(c"CGLTexImageIOSurface2D"),
        gen_textures: find!(c"glGenTextures"),
        delete_textures: find!(c"glDeleteTextures"),
        bind_texture: find!(c"glBindTexture"),
        gen_framebuffers: find!(c"glGenFramebuffers"),
        delete_framebuffers: find!(c"glDeleteFramebuffers"),
        bind_framebuffer: find!(c"glBindFramebuffer"),
        framebuffer_texture_2d: find!(c"glFramebufferTexture2D"),
        check_framebuffer_status: find!(c"glCheckFramebufferStatus"),
        finish: find!(c"glFinish"),
    })
}

/// libmpv's `get_proc_address`: OpenGL functions by name.
pub unsafe extern "C" fn proc_address(_: *mut c_void, name: *const c_char) -> *mut c_void {
    let Ok(gl) = gl() else {
        return std::ptr::null_mut();
    };
    if name.is_null() {
        return std::ptr::null_mut();
    }
    // SAFETY: libmpv passes a NUL-terminated function name.
    symbol(gl.library as *mut c_void, unsafe { CStr::from_ptr(name) })
}
