fn main() {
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
}
