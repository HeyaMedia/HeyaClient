//! The version of Heya in the list of installed apps. The installer writes it,
//! but an update of the app replaces only the files.
use std::{ffi::c_void, os::windows::ffi::OsStrExt, path::Path, ptr::null_mut};

const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\media.heya.client_is1";
const CURRENT_USER: *mut c_void = 0x8000_0001_u32 as i32 as isize as *mut c_void;
const TEXT: u32 = 1;
const ONLY_TEXT: u32 = 2;

#[link(name = "advapi32")]
unsafe extern "system" {
    fn RegGetValueW(
        key: *mut c_void,
        path: *const u16,
        name: *const u16,
        flags: u32,
        kind: *mut u32,
        data: *mut c_void,
        size: *mut u32,
    ) -> i32;
    fn RegSetKeyValueW(
        key: *mut c_void,
        path: *const u16,
        name: *const u16,
        kind: u32,
        data: *const c_void,
        size: u32,
    ) -> i32;
}

/// Write the version of this program there, when it is the installed one.
pub(crate) fn renew_version() {
    std::thread::spawn(renew);
}

fn renew() -> Option<()> {
    let program = std::env::current_exe().ok()?;
    let folder = program.parent()?;
    let app = std::fs::read(folder.join("nsh").join("app.json")).ok()?;
    let app: serde_json::Value = serde_json::from_slice(&app).ok()?;
    let version = app["version"].as_str()?;
    // A copy from the zip has no entry of its own.
    let installed = read("InstallLocation")?;
    let same =
        std::fs::canonicalize(Path::new(&installed)).ok()? == std::fs::canonicalize(folder).ok()?;
    if same && read("DisplayVersion")? != version {
        write("DisplayVersion", version);
    }
    Some(())
}

fn wide(text: &str) -> Vec<u16> {
    std::ffi::OsStr::new(text)
        .encode_wide()
        .chain([0])
        .collect()
}

fn read(name: &str) -> Option<String> {
    let mut text = [0_u16; 1024];
    let mut size = size_of_val(&text) as u32;
    // SAFETY: the texts end with a zero, and `size` is the room in `text`.
    let failed = unsafe {
        RegGetValueW(
            CURRENT_USER,
            wide(KEY).as_ptr(),
            wide(name).as_ptr(),
            ONLY_TEXT,
            null_mut(),
            text.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if failed != 0 {
        return None;
    }
    let end = text.iter().position(|c| *c == 0)?;
    String::from_utf16(&text[..end]).ok()
}

fn write(name: &str, value: &str) {
    let value = wide(value);
    // SAFETY: the texts end with a zero, and the size is that of `value`.
    unsafe {
        RegSetKeyValueW(
            CURRENT_USER,
            wide(KEY).as_ptr(),
            wide(name).as_ptr(),
            TEXT,
            value.as_ptr().cast(),
            size_of_val(&value[..]) as u32,
        );
    }
}
