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
}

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
