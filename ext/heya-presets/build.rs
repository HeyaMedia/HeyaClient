use std::{
    env,
    fmt::Write,
    fs, io,
    path::{Component, Path, PathBuf},
};

use serde::Deserialize;
use sha2::{Digest, Sha256};

const MANIFEST: &str = "presets.ts";

#[derive(Deserialize)]
struct Manifest {
    repositories: Vec<Repository>,
}

#[derive(Deserialize)]
struct Repository {
    key: String,
    license: Asset,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    path: String,
    sha256: String,
}

#[derive(Default)]
struct Archive {
    bytes: Vec<u8>,
    presets: String,
    textures: String,
    licenses: String,
}

impl Archive {
    fn add(&mut self, data: &[u8]) -> (usize, usize) {
        let start = self.bytes.len();
        self.bytes.extend_from_slice(data);
        (start, data.len())
    }
}

fn read_asset(cache: &Path, key: &str, asset: &Asset) -> io::Result<Vec<u8>> {
    let relative = Path::new(&asset.path);
    if relative
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err(io::Error::other(format!(
            "invalid asset path: {}",
            asset.path
        )));
    }
    let path = cache.join(key).join(relative);
    let data = fs::read(&path)
        .map_err(|error| io::Error::new(error.kind(), format!("{}: {error}", path.display())))?;
    if format!("{:x}", Sha256::digest(&data)) != asset.sha256 {
        return Err(io::Error::other(format!(
            "checksum mismatch: {}",
            path.display()
        )));
    }
    Ok(data)
}

fn pack(manifest: Manifest, cache: &Path) -> io::Result<Archive> {
    let mut archive = Archive::default();
    let mut names = std::collections::BTreeSet::new();
    let mut textures = std::collections::BTreeSet::new();
    for repo in manifest.repositories {
        let source = match repo.key.as_str() {
            "winamp" => "Source::WinampOriginal",
            "cream" => "Source::CreamOfTheCrop",
            "textures" => "Source::TexturePack",
            key => return Err(io::Error::other(format!("unknown repository key {key}"))),
        };
        let terms = read_asset(cache, &repo.key, &repo.license)?;
        std::str::from_utf8(&terms).map_err(io::Error::other)?;
        let (start, len) = archive.add(&terms);
        writeln!(
            archive.licenses,
            "License {{ source: {source}, start: {start}, len: {len} }},"
        )
        .unwrap();
        for asset in repo.assets {
            let data = read_asset(cache, &repo.key, &asset)?;
            let name = Path::new(&asset.path)
                .file_stem()
                .and_then(|v| v.to_str())
                .ok_or_else(|| io::Error::other("asset has no UTF-8 name"))?;
            let (start, len) = archive.add(&data);
            if repo.key == "textures" {
                let name = name.to_ascii_lowercase();
                if !textures.insert(name.clone()) {
                    return Err(io::Error::other(format!("duplicate texture {name}")));
                }
                writeln!(
                    archive.textures,
                    "Asset {{ name: {name:?}, start: {start}, len: {len} }},"
                )
                .unwrap();
            } else {
                if !names.insert(name.to_lowercase()) {
                    return Err(io::Error::other(format!("duplicate preset {name}")));
                }
                writeln!(
                    archive.presets,
                    "Preset {{ name: {name:?}, source: {source}, start: {start}, len: {len} }},"
                )
                .unwrap();
            }
        }
    }
    Ok(archive)
}

fn main() -> io::Result<()> {
    println!("cargo:rerun-if-changed={MANIFEST}");
    println!("cargo:rerun-if-env-changed=HEYA_PRESETS_CACHE");
    let text = fs::read_to_string(MANIFEST)?;
    // The JSON object also serves the web preview as a TypeScript default export.
    let json = text
        .trim()
        .strip_prefix("export default ")
        .and_then(|s| s.strip_suffix(';'))
        .expect("presets.ts must be a JSON object in a default export");
    let manifest = serde_json::from_str(json).map_err(io::Error::other)?;
    let root = env::var_os("HEYA_PRESETS_CACHE")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../target/heya-presets")
        });
    let cache = root.join(format!("{:x}", Sha256::digest(text.as_bytes())));
    println!("cargo:rerun-if-changed={}", cache.display());
    let archive = match pack(manifest, &cache) {
        Ok(archive) => archive,
        Err(error) => {
            println!(
                "cargo:warning=Classic MilkDrop cache unavailable ({error}). Run make presets in frontend."
            );
            Archive::default()
        }
    };
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo OUT_DIR"));
    fs::write(
        out.join("presets.z"),
        miniz_oxide::deflate::compress_to_vec_zlib(&archive.bytes, 9),
    )?;
    fs::write(
        out.join("catalog.rs"),
        format!(
            "const RAW_LEN: usize = {};\npub static PRESETS: &[Preset] = &[{}];\nstatic TEXTURES: &[Asset] = &[{}];\nstatic LICENSES: &[License] = &[{}];\n",
            archive.bytes.len(),
            archive.presets,
            archive.textures,
            archive.licenses,
        ),
    )?;
    Ok(())
}
