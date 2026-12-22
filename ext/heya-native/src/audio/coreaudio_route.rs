//! Core Audio transport and built-in headphone jack metadata missing from CPAL.

use std::{ffi::c_void, mem::size_of, ptr};

use objc2_core_foundation::CFString;

const GLOBAL: [u8; 4] = *b"glob";
const OUTPUT: [u8; 4] = *b"outp";
const SYSTEM_OBJECT: u32 = 1;

#[repr(C)]
struct PropertyAddress {
    selector: u32,
    scope: u32,
    element: u32,
}

#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioObjectGetPropertyData(
        object: u32,
        address: *const PropertyAddress,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        result: *mut c_void,
    ) -> i32;
}

fn integer_property(
    object: u32,
    selector: [u8; 4],
    scope: [u8; 4],
    qualifier: Option<&CFString>,
) -> Option<u32> {
    let address = PropertyAddress {
        selector: u32::from_be_bytes(selector),
        scope: u32::from_be_bytes(scope),
        element: 0,
    };
    let qualifier_ptr = qualifier.map(ptr::from_ref);
    let mut value = 0u32;
    let mut size = size_of::<u32>() as u32;
    let (qualifier_size, qualifier_data) = match &qualifier_ptr {
        Some(uid) => (
            size_of::<*const CFString>() as u32,
            ptr::from_ref(uid).cast(),
        ),
        None => (0, ptr::null()),
    };
    // The properties below all write a UInt32, or return an error if unavailable.
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            &address,
            qualifier_size,
            qualifier_data,
            &mut size,
            ptr::from_mut(&mut value).cast(),
        )
    };
    (status == 0 && size == size_of::<u32>() as u32).then_some(value)
}

pub(super) fn metadata(uid: &str) -> (Option<&'static str>, bool) {
    let uid = CFString::from_str(uid);
    let Some(object) =
        integer_property(SYSTEM_OBJECT, *b"uidd", GLOBAL, Some(&uid)).filter(|&id| id != 0)
    else {
        return (None, false);
    };
    let transport = match integer_property(object, *b"tran", GLOBAL, None).map(u32::to_be_bytes) {
        Some(code) => match &code {
            b"bltn" => Some("Built-in"),
            b"usb " => Some("USB"),
            b"blue" | b"blea" => Some("Bluetooth"),
            b"airp" => Some("AirPlay"),
            b"hdmi" => Some("HDMI"),
            b"thun" => Some("Thunderbolt"),
            b"dprt" => Some("DisplayPort"),
            _ => None,
        },
        None => None,
    };
    let headphones = transport == Some("Built-in")
        && (integer_property(object, *b"jack", OUTPUT, None) == Some(1)
            || integer_property(object, *b"ssrc", OUTPUT, None)
                == Some(u32::from_be_bytes(*b"hdpn")));
    (transport, headphones)
}
