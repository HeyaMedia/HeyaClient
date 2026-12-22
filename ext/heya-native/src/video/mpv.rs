//! The part of libmpv's C API the player uses, resolved at run time from an
//! installed libmpv (macOS: Homebrew or MacPorts; Linux: the distribution's
//! `libmpv.so.2`; Windows: `libmpv-2.dll`), so the app builds and starts
//! without it. A missing library makes `Video.available()` false.

use std::{
    ffi::{CStr, c_char, c_int, c_ulong, c_void},
    sync::{Mutex, OnceLock},
};

#[repr(C)]
pub struct Handle {
    _opaque: [u8; 0],
}

#[repr(C)]
pub struct RenderContext {
    _opaque: [u8; 0],
}

#[repr(C)]
pub struct Event {
    pub event_id: c_int,
    pub error: c_int,
    pub reply_userdata: u64,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct EventProperty {
    pub name: *const c_char,
    pub format: c_int,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct EventStartFile {
    pub playlist_entry_id: i64,
}

#[repr(C)]
pub struct EventEndFile {
    pub reason: c_int,
    pub error: c_int,
    pub playlist_entry_id: i64,
    pub playlist_insert_id: i64,
    pub playlist_insert_num_entries: c_int,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union NodeValue {
    pub string: *mut c_char,
    pub flag: c_int,
    pub int64: i64,
    pub double: f64,
    pub list: *mut NodeList,
    pub ba: *mut c_void,
}

#[repr(C)]
pub struct Node {
    pub u: NodeValue,
    pub format: c_int,
}

#[repr(C)]
pub struct NodeList {
    pub num: c_int,
    pub values: *mut Node,
    pub keys: *mut *mut c_char,
}

#[repr(C)]
pub struct RenderParam {
    pub kind: c_int,
    pub data: *mut c_void,
}

#[cfg(target_os = "macos")]
pub type GetProcAddress = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;

#[cfg(target_os = "macos")]
#[repr(C)]
pub struct OpenGlInitParams {
    pub get_proc_address: Option<GetProcAddress>,
    pub get_proc_address_ctx: *mut c_void,
}

#[cfg(target_os = "macos")]
#[repr(C)]
pub struct OpenGlFbo {
    pub fbo: c_int,
    pub w: c_int,
    pub h: c_int,
    pub internal_format: c_int,
}

pub const FORMAT_NONE: c_int = 0;
pub const FORMAT_STRING: c_int = 1;
pub const FORMAT_FLAG: c_int = 3;
pub const FORMAT_INT64: c_int = 4;
pub const FORMAT_DOUBLE: c_int = 5;
pub const FORMAT_NODE: c_int = 6;
pub const FORMAT_NODE_ARRAY: c_int = 7;
pub const FORMAT_NODE_MAP: c_int = 8;

pub const EVENT_NONE: c_int = 0;
pub const EVENT_SHUTDOWN: c_int = 1;
pub const EVENT_LOG_MESSAGE: c_int = 2;
pub const EVENT_START_FILE: c_int = 6;
pub const EVENT_END_FILE: c_int = 7;
pub const EVENT_FILE_LOADED: c_int = 8;
pub const EVENT_VIDEO_RECONFIG: c_int = 17;
pub const EVENT_PLAYBACK_RESTART: c_int = 21;
pub const EVENT_PROPERTY_CHANGE: c_int = 22;

pub const END_FILE_REASON_EOF: c_int = 0;
pub const END_FILE_REASON_STOP: c_int = 2;
pub const END_FILE_REASON_QUIT: c_int = 3;
pub const END_FILE_REASON_ERROR: c_int = 4;

pub const RENDER_PARAM_INVALID: c_int = 0;
pub const RENDER_PARAM_API_TYPE: c_int = 1;
#[cfg(target_os = "macos")]
pub const RENDER_PARAM_OPENGL_INIT_PARAMS: c_int = 2;
#[cfg(target_os = "macos")]
pub const RENDER_PARAM_OPENGL_FBO: c_int = 3;
#[cfg(target_os = "macos")]
pub const RENDER_PARAM_FLIP_Y: c_int = 4;
const RENDER_PARAM_SKIP_RENDERING: c_int = 13;
pub const RENDER_PARAM_SW_SIZE: c_int = 17;
pub const RENDER_PARAM_SW_FORMAT: c_int = 18;
pub const RENDER_PARAM_SW_STRIDE: c_int = 19;
pub const RENDER_PARAM_SW_POINTER: c_int = 20;
pub const RENDER_UPDATE_FRAME: u64 = 1;

/// The functions of libmpv the player calls.
pub struct Api {
    pub error_string: unsafe extern "C" fn(c_int) -> *const c_char,
    pub create: unsafe extern "C" fn() -> *mut Handle,
    pub initialize: unsafe extern "C" fn(*mut Handle) -> c_int,
    pub terminate_destroy: unsafe extern "C" fn(*mut Handle),
    pub set_option_string: unsafe extern "C" fn(*mut Handle, *const c_char, *const c_char) -> c_int,
    pub command: unsafe extern "C" fn(*mut Handle, *mut *const c_char) -> c_int,
    pub set_property: unsafe extern "C" fn(*mut Handle, *const c_char, c_int, *mut c_void) -> c_int,
    pub get_property: unsafe extern "C" fn(*mut Handle, *const c_char, c_int, *mut c_void) -> c_int,
    pub free_node_contents: unsafe extern "C" fn(*mut Node),
    pub observe_property: unsafe extern "C" fn(*mut Handle, u64, *const c_char, c_int) -> c_int,
    pub request_log_messages: unsafe extern "C" fn(*mut Handle, *const c_char) -> c_int,
    pub wait_event: unsafe extern "C" fn(*mut Handle, f64) -> *mut Event,
    pub wakeup: unsafe extern "C" fn(*mut Handle),
    pub render_context_create:
        unsafe extern "C" fn(*mut *mut RenderContext, *mut Handle, *mut RenderParam) -> c_int,
    pub render_context_set_update_callback: unsafe extern "C" fn(
        *mut RenderContext,
        Option<unsafe extern "C" fn(*mut c_void)>,
        *mut c_void,
    ),
    pub render_context_update: unsafe extern "C" fn(*mut RenderContext) -> u64,
    pub render_context_render: unsafe extern "C" fn(*mut RenderContext, *mut RenderParam) -> c_int,
    pub render_context_free: unsafe extern "C" fn(*mut RenderContext),
}

/// Advances the render context's clock without drawing into a target.
///
/// The caller owns the live context on its render thread.
pub unsafe fn skip_frame(api: &Api, context: *mut RenderContext) {
    let mut skip: c_int = 1;
    let mut params = [
        RenderParam {
            kind: RENDER_PARAM_SKIP_RENDERING,
            data: (&mut skip as *mut c_int).cast(),
        },
        RenderParam {
            kind: RENDER_PARAM_INVALID,
            data: std::ptr::null_mut(),
        },
    ];
    // SAFETY: the render thread has its context current and the parameters
    // live for the duration of this call.
    unsafe { (api.render_context_render)(context, params.as_mut_ptr()) };
}

#[cfg(unix)]
mod loader {
    use std::ffi::{CStr, CString, c_char, c_int, c_void};

    #[cfg_attr(target_os = "linux", link(name = "dl"))]
    unsafe extern "C" {
        fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
        fn dlerror() -> *const c_char;
    }
    const RTLD_NOW: c_int = 0x2;
    #[cfg(target_os = "macos")]
    const RTLD_LOCAL: c_int = 0x4;
    #[cfg(not(target_os = "macos"))]
    const RTLD_LOCAL: c_int = 0;

    pub fn open(path: &str) -> Result<*mut c_void, String> {
        let name = CString::new(path).map_err(|_| format!("{path} is no path"))?;
        // SAFETY: a valid, NUL-terminated path.
        let handle = unsafe { dlopen(name.as_ptr(), RTLD_NOW | RTLD_LOCAL) };
        if !handle.is_null() {
            return Ok(handle);
        }
        // SAFETY: dlerror returns a thread-local message or null.
        let message = unsafe { dlerror() };
        Err(if message.is_null() {
            format!("{path} could not be loaded")
        } else {
            // SAFETY: a NUL-terminated message from the loader.
            unsafe { CStr::from_ptr(message) }
                .to_string_lossy()
                .into_owned()
        })
    }

    pub fn symbol(library: *mut c_void, symbol: &CStr) -> *mut c_void {
        // SAFETY: `library` came from dlopen; the name is NUL-terminated.
        unsafe { dlsym(library, symbol.as_ptr()) }
    }
}

#[cfg(windows)]
mod loader {
    use std::{
        ffi::{CStr, OsStr, c_char, c_void},
        os::windows::ffi::OsStrExt,
        path::Path,
    };

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LoadLibraryExW(name: *const u16, file: *mut c_void, flags: u32) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, name: *const c_char) -> *mut c_void;
        fn GetLastError() -> u32;
    }
    const LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR: u32 = 0x100;
    const LOAD_LIBRARY_SEARCH_DEFAULT_DIRS: u32 = 0x1000;

    pub fn open(path: &str) -> Result<*mut c_void, String> {
        let wide: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
        // A full path also finds the DLLs beside it; a bare name searches as
        // Windows does (the executable's folder, the system folders, PATH).
        let flags = if Path::new(path).is_absolute() {
            LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS
        } else {
            0
        };
        // SAFETY: a NUL-terminated wide path.
        let handle = unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), flags) };
        if handle.is_null() {
            // SAFETY: reads this thread's last error.
            Err(format!(
                "{path} could not be loaded (Windows error {})",
                unsafe { GetLastError() }
            ))
        } else {
            Ok(handle)
        }
    }

    pub fn symbol(library: *mut c_void, symbol: &CStr) -> *mut c_void {
        // SAFETY: `library` came from LoadLibraryExW; the name is NUL-terminated.
        unsafe { GetProcAddress(library, symbol.as_ptr()) }
    }
}

/// Opens a dynamic library; why not when it cannot be loaded.
pub fn open_library(path: &str) -> Result<*mut c_void, String> {
    loader::open(path)
}

/// The address of `symbol` in `library`, or null.
pub fn symbol(library: *mut c_void, symbol: &CStr) -> *mut c_void {
    loader::symbol(library, symbol)
}

/// The libmpv a package carries with the app: in `Contents/Frameworks` of the
/// macOS bundle, and in `lib` beside the executable of the AppImage. Windows
/// keeps its DLL beside the executable, which [`candidates`] searches first.
#[cfg(unix)]
pub fn bundled() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "macos")]
    let relative = "../Frameworks/libmpv.2.dylib";
    #[cfg(not(target_os = "macos"))]
    let relative = "lib/libmpv.so.2";
    let executable = std::env::current_exe().ok()?;
    Some(executable.parent()?.join(relative)).filter(|path| path.is_file())
}

/// Where libmpv may be, in order, after `HEYA_LIBMPV`.
fn candidates() -> Vec<String> {
    #[cfg(target_os = "macos")]
    let system = [
        "/opt/homebrew/lib/libmpv.2.dylib",
        "/opt/homebrew/lib/libmpv.dylib",
        "/usr/local/lib/libmpv.2.dylib",
        "/usr/local/lib/libmpv.dylib",
        "/opt/local/lib/libmpv.2.dylib",
        "libmpv.2.dylib",
    ];
    // The dynamic loader's search: the distribution's package, then
    // LD_LIBRARY_PATH and ld.so.conf.
    #[cfg(target_os = "linux")]
    let system = ["libmpv.so.2", "libmpv.so"];
    #[cfg(unix)]
    let list: Vec<String> = bundled()
        .map(|path| path.to_string_lossy().into_owned())
        .into_iter()
        .chain(system.map(String::from))
        .collect();
    #[cfg(windows)]
    let list = {
        let names = ["libmpv-2.dll", "mpv-2.dll"];
        let mut folders: Vec<std::path::PathBuf> = Vec::new();
        if let Some(dir) = std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(Into::into))
        {
            folders.push(dir);
        }
        let env = |name: &str| std::env::var_os(name).map(std::path::PathBuf::from);
        folders.extend(env("ProgramFiles").map(|d| d.join("mpv")));
        folders.extend(env("LOCALAPPDATA").map(|d| d.join("Programs").join("mpv")));
        folders.extend(env("LOCALAPPDATA").map(|d| d.join("mpv")));
        folders.extend(
            env("USERPROFILE").map(|d| d.join("scoop").join("apps").join("mpv").join("current")),
        );
        let mut list: Vec<String> = folders
            .iter()
            .flat_map(|dir| names.map(|n| dir.join(n).to_string_lossy().into_owned()))
            .collect();
        // Then the system's search, which includes PATH.
        list.extend(names.map(String::from));
        list
    };
    list
}

/// libmpv; why not when it cannot be loaded. Once loaded it stays resident;
/// a failure is tried again on the next call, so a library installed while
/// the app runs is found (as HeyaClient's runtime loader does).
pub fn api() -> Result<&'static Api, String> {
    static API: OnceLock<&'static Api> = OnceLock::new();
    static LOADING: Mutex<()> = Mutex::new(());
    if let Some(api) = API.get() {
        return Ok(api);
    }
    let _loading = LOADING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(api) = API.get() {
        return Ok(api);
    }
    let api: &'static Api = Box::leak(Box::new(load()?));
    Ok(API.get_or_init(|| api))
}

fn load() -> Result<Api, String> {
    if std::env::var_os("HEYA_LIBMPV_DISABLE").is_some_and(|v| v == "1") {
        return Err("libmpv is turned off by HEYA_LIBMPV_DISABLE".into());
    }
    let explicit = std::env::var("HEYA_LIBMPV").ok();
    let mut last = String::from("libmpv was not found");
    for path in explicit.into_iter().chain(candidates()) {
        match open_library(&path) {
            Ok(library) => return resolve(library).map_err(|name| format!("{path} has no {name}")),
            Err(message) => last = message,
        }
    }
    Err(last)
}

// Each transmute's target is the type of the struct field it fills.
#[allow(clippy::missing_transmute_annotations)]
fn resolve(library: *mut c_void) -> Result<Api, &'static str> {
    macro_rules! find {
        ($name:literal) => {{
            let address = symbol(library, $name);
            if address.is_null() {
                return Err($name.to_str().unwrap_or("a symbol"));
            }
            // SAFETY: the symbol is libmpv's function of the declared type
            // (client.h and render.h of API version 2).
            unsafe { std::mem::transmute::<*mut c_void, _>(address) }
        }};
    }
    let version: unsafe extern "C" fn() -> c_ulong = find!(c"mpv_client_api_version");
    // SAFETY: libmpv's version query takes no arguments.
    let major = unsafe { version() } >> 16;
    if major != 2 {
        return Err("client API version 2");
    }
    Ok(Api {
        error_string: find!(c"mpv_error_string"),
        create: find!(c"mpv_create"),
        initialize: find!(c"mpv_initialize"),
        terminate_destroy: find!(c"mpv_terminate_destroy"),
        set_option_string: find!(c"mpv_set_option_string"),
        command: find!(c"mpv_command"),
        set_property: find!(c"mpv_set_property"),
        get_property: find!(c"mpv_get_property"),
        free_node_contents: find!(c"mpv_free_node_contents"),
        observe_property: find!(c"mpv_observe_property"),
        request_log_messages: find!(c"mpv_request_log_messages"),
        wait_event: find!(c"mpv_wait_event"),
        wakeup: find!(c"mpv_wakeup"),
        render_context_create: find!(c"mpv_render_context_create"),
        render_context_set_update_callback: find!(c"mpv_render_context_set_update_callback"),
        render_context_update: find!(c"mpv_render_context_update"),
        render_context_render: find!(c"mpv_render_context_render"),
        render_context_free: find!(c"mpv_render_context_free"),
    })
}

impl Api {
    /// libmpv's description of error `code`.
    pub fn error(&self, code: c_int) -> String {
        // SAFETY: mpv_error_string returns a static string for any code.
        let text = unsafe { (self.error_string)(code) };
        if text.is_null() {
            return format!("error {code}");
        }
        // SAFETY: a static NUL-terminated string.
        unsafe { CStr::from_ptr(text) }
            .to_string_lossy()
            .into_owned()
    }
}

/// An owned copy of an `mpv_node`.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    None,
    Text(String),
    Flag(bool),
    Int(i64),
    Double(f64),
    List(Vec<Value>),
    Map(Vec<(String, Value)>),
}

impl Value {
    /// Copies `node` and its children.
    ///
    /// # Safety
    ///
    /// `node` is a valid node libmpv filled in.
    pub unsafe fn from_node(node: &Node) -> Value {
        // SAFETY: the union member read is the one `format` names.
        unsafe {
            match node.format {
                FORMAT_STRING if !node.u.string.is_null() => {
                    Value::Text(CStr::from_ptr(node.u.string).to_string_lossy().into_owned())
                }
                FORMAT_FLAG => Value::Flag(node.u.flag != 0),
                FORMAT_INT64 => Value::Int(node.u.int64),
                FORMAT_DOUBLE => Value::Double(node.u.double),
                FORMAT_NODE_ARRAY | FORMAT_NODE_MAP if !node.u.list.is_null() => {
                    let list = &*node.u.list;
                    let count = usize::try_from(list.num).unwrap_or(0);
                    // An empty list may carry null pointers.
                    if count == 0 || list.values.is_null() {
                        return if node.format == FORMAT_NODE_ARRAY {
                            Value::List(Vec::new())
                        } else {
                            Value::Map(Vec::new())
                        };
                    }
                    let values = std::slice::from_raw_parts(list.values, count);
                    if node.format == FORMAT_NODE_ARRAY {
                        Value::List(values.iter().map(|v| Value::from_node(v)).collect())
                    } else {
                        let keys = std::slice::from_raw_parts(list.keys, count);
                        Value::Map(
                            keys.iter()
                                .zip(values)
                                .map(|(k, v)| {
                                    (
                                        CStr::from_ptr(*k).to_string_lossy().into_owned(),
                                        Value::from_node(v),
                                    )
                                })
                                .collect(),
                        )
                    }
                }
                _ => Value::None,
            }
        }
    }

    /// The value of `key` in a map.
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Map(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn text(&self) -> Option<&str> {
        match self {
            Value::Text(text) => Some(text),
            _ => None,
        }
    }

    pub fn number(&self) -> Option<f64> {
        match self {
            Value::Int(n) => Some(*n as f64),
            Value::Double(n) => Some(*n),
            _ => None,
        }
    }

    pub fn flag(&self) -> Option<bool> {
        match self {
            Value::Flag(b) => Some(*b),
            _ => None,
        }
    }

    pub fn items(&self) -> &[Value] {
        match self {
            Value::List(items) => items,
            _ => &[],
        }
    }
}
