use std::{
    path::{Path, PathBuf},
    process::Command,
};

fn main() {
    println!("cargo:rustc-check-cfg=cfg(heya_translation)");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    println!("cargo:rerun-if-changed=src/video/edr.m");
    cc::Build::new()
        .file("src/video/edr.m")
        .flag("-fobjc-arc")
        .flag("-fblocks")
        .compile("heya_edr");
    for framework in [
        "AppKit",
        "QuartzCore",
        "Metal",
        "IOSurface",
        "OpenGL",
        "CoreGraphics",
    ] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
    println!("cargo:rerun-if-changed=src/nearby_permission.c");
    cc::Build::new()
        .file("src/nearby_permission.c")
        .compile("heya_nearby_permission");
    translation();
}

/// The lyrics translator is Swift, so it is built with swiftc. Without swiftc, or with an SDK
/// that lacks the framework, it is left out and says "unavailable"; the build goes on.
///
/// Every use of the Translation framework sits behind `#available`, so the linker loads it
/// weakly and the app still starts on a system without it.
fn translation() {
    println!("cargo:rerun-if-changed=src/translate.swift");
    let arch = match std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("aarch64") => "arm64",
        Ok("x86_64") => "x86_64",
        _ => return,
    };
    let Some(out) = std::env::var_os("OUT_DIR").map(PathBuf::from) else {
        return;
    };
    let (Some(sdk), Some(swiftc)) = (xcrun(&["--show-sdk-path"]), xcrun(&["--find", "swiftc"]))
    else {
        println!("cargo:warning=No swiftc: lyrics translation on this Mac is left out.");
        return;
    };
    // macOS 12 has the Swift runtime that async code needs in the system.
    let built = Command::new(&swiftc)
        .args(["-target", &format!("{arch}-apple-macosx12.0"), "-sdk", &sdk])
        .args(["-O", "-parse-as-library", "-emit-library", "-static"])
        .args(["-module-name", "heya_translation", "-o"])
        .arg(out.join("libheya_translation.a"))
        .arg("src/translate.swift")
        .status()
        .is_ok_and(|status| status.success());
    if !built {
        println!("cargo:warning=swiftc failed: lyrics translation on this Mac is left out.");
        return;
    }
    println!("cargo:rustc-cfg=heya_translation");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=heya_translation");
    // The Swift overlays the object file asks for by itself.
    println!("cargo:rustc-link-search=native={sdk}/usr/lib/swift");
    // Only the tests of this crate need it: the app gets this path from its own build.
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    if let Some(toolchain) = PathBuf::from(&swiftc).parent().and_then(Path::parent) {
        let libraries = toolchain.join("lib/swift/macosx");
        println!("cargo:rustc-link-search=native={}", libraries.display());
    }
}

fn xcrun(question: &[&str]) -> Option<String> {
    let output = Command::new("xcrun").args(question).output().ok()?;
    let answer = String::from_utf8(output.stdout).ok()?.trim().to_owned();
    (output.status.success() && !answer.is_empty()).then_some(answer)
}
