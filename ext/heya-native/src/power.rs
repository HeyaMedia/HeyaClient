//! Where the computer takes its power from.
use nsh_core::prelude::*;

/// What moves only for looks can wait while the computer runs on its battery.
#[module]
pub struct Power;

#[module]
impl Power {
    /// Whether the computer runs on its battery now. False where that is not known.
    pub fn on_battery() -> bool {
        battery()
    }

    /// The system asks apps to save power, even when plugged in.
    pub fn saving() -> bool {
        saving()
    }

    /// Whether the screen stays on although nobody touches the computer. Ends with the app.
    pub fn keep_screen_on(on: bool) {
        screen(on);
    }
}

#[cfg(target_os = "macos")]
fn screen(on: bool) {
    use objc2_core_foundation::CFString;
    use std::sync::Mutex;

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMAssertionCreateWithName(
            kind: *const CFString,
            level: u32,
            name: *const CFString,
            id: *mut u32,
        ) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }
    const ON: u32 = 255;
    static HELD: Mutex<Option<u32>> = Mutex::new(None);
    let mut held = HELD
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if on == held.is_some() {
        return;
    }
    if let Some(id) = held.take() {
        // SAFETY: the assertion is ours and is released once.
        unsafe { IOPMAssertionRelease(id) };
        return;
    }
    let kind = CFString::from_static_str("PreventUserIdleDisplaySleep");
    let name = CFString::from_static_str("Heya shows a party");
    let mut id = 0;
    // SAFETY: both strings live through the call, and `id` is written only on success.
    if unsafe { IOPMAssertionCreateWithName(&*kind, ON, &*name, &mut id) } == 0 {
        *held = Some(id);
    }
}

#[cfg(target_os = "windows")]
fn screen(on: bool) {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }
    const CONTINUOUS: u32 = 0x8000_0000;
    const DISPLAY: u32 = 2;
    const SYSTEM: u32 = 1;
    // SAFETY: the call only takes flags.
    unsafe { SetThreadExecutionState(CONTINUOUS | if on { DISPLAY | SYSTEM } else { 0 }) };
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn screen(_on: bool) {}

#[cfg(target_os = "macos")]
fn saving() -> bool {
    use objc2::{class, msg_send, runtime::AnyObject, sel};
    // SAFETY: processInfo is the shared NSProcessInfo. Both queries return BOOL.
    // The selector is available starting with macOS 12.
    unsafe {
        let info: *mut AnyObject = msg_send![class!(NSProcessInfo), processInfo];
        let available: bool = msg_send![info, respondsToSelector: sel!(isLowPowerModeEnabled)];
        available && msg_send![info, isLowPowerModeEnabled]
    }
}

#[cfg(target_os = "linux")]
fn saving() -> bool {
    std::fs::read_to_string("/sys/firmware/acpi/platform_profile")
        .is_ok_and(|name| name.trim() == "low-power")
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn saving() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn battery() -> bool {
    use objc2_core_foundation::CFString;
    use std::ffi::c_void;

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPSCopyPowerSourcesInfo() -> *const c_void;
        fn IOPSGetProvidingPowerSourceType(info: *const c_void) -> *const CFString;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(object: *const c_void);
    }
    // SAFETY: the copy is ours to release. The name belongs to it or to the system, and it is
    // read before the release.
    unsafe {
        let info = IOPSCopyPowerSourcesInfo();
        if info.is_null() {
            return false;
        }
        let on = IOPSGetProvidingPowerSourceType(info)
            .as_ref()
            .is_some_and(|name| name.to_string() == "Battery Power");
        CFRelease(info);
        on
    }
}

#[cfg(target_os = "windows")]
fn battery() -> bool {
    power_status().is_some_and(|(line, _)| line == 0)
}

#[cfg(target_os = "windows")]
fn saving() -> bool {
    power_status().is_some_and(|(_, saver)| saver == 1)
}

#[cfg(target_os = "windows")]
fn power_status() -> Option<(u8, u8)> {
    #[repr(C)]
    #[derive(Default)]
    struct Status {
        line: u8,
        flag: u8,
        percent: u8,
        saver: u8,
        seconds: u32,
        full_seconds: u32,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetSystemPowerStatus(status: *mut Status) -> i32;
    }
    let mut status = Status::default();
    // SAFETY: the structure has the layout of SYSTEM_POWER_STATUS.
    (unsafe { GetSystemPowerStatus(&mut status) != 0 }).then_some((status.line, status.saver))
}

#[cfg(target_os = "linux")]
fn battery() -> bool {
    let read = |path: std::path::PathBuf| std::fs::read_to_string(path).unwrap_or_default();
    let Ok(sources) = std::fs::read_dir("/sys/class/power_supply") else {
        return false;
    };
    // A mouse has a battery too, which says "Device".
    sources.flatten().any(|source| {
        read(source.path().join("type")).trim() == "Battery"
            && read(source.path().join("scope")).trim() != "Device"
            && read(source.path().join("status")).trim() == "Discharging"
    })
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn battery() -> bool {
    false
}
