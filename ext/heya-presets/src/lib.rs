use std::sync::OnceLock;

use zune_core::{bytestream::ZCursor, colorspace::ColorSpace, options::DecoderOptions};
use zune_jpeg::JpegDecoder;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Source {
    WinampOriginal,
    CreamOfTheCrop,
    TexturePack,
}

pub struct Preset {
    pub name: &'static str,
    pub source: Source,
    start: usize,
    len: usize,
}

impl Preset {
    pub fn bytes(&self) -> &'static [u8] {
        &archive()[self.start..self.start + self.len]
    }
}

struct Asset {
    name: &'static str,
    start: usize,
    len: usize,
}

pub struct License {
    pub source: Source,
    start: usize,
    len: usize,
}

impl License {
    pub fn text(&self) -> &'static str {
        std::str::from_utf8(&archive()[self.start..self.start + self.len])
            .expect("validated UTF-8 terms")
    }
}

include!(concat!(env!("OUT_DIR"), "/catalog.rs"));

fn archive() -> &'static [u8] {
    static BYTES: OnceLock<Vec<u8>> = OnceLock::new();
    BYTES.get_or_init(|| {
        let compressed = include_bytes!(concat!(env!("OUT_DIR"), "/presets.z"));
        miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(compressed, RAW_LEN)
            .expect("embedded MilkDrop archive is valid")
    })
}

pub fn licenses() -> &'static [License] {
    LICENSES
}

pub fn texture_names() -> impl Iterator<Item = &'static str> {
    TEXTURES.iter().map(|asset| asset.name)
}

pub struct Texture {
    pub width: u32,
    pub height: u32,
    pub rgba8: Vec<u8>,
}

pub fn decode_texture(name: &str) -> Option<Texture> {
    let asset = TEXTURES.iter().find(|asset| asset.name == name)?;
    let data = &archive()[asset.start..asset.start + asset.len];
    decode_jpeg(data)
}

fn decode_jpeg(data: &[u8]) -> Option<Texture> {
    let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut decoder = JpegDecoder::new_with_options(ZCursor::new(data), options);
    let rgba8 = decoder.decode().ok()?;
    let (width, height) = decoder.dimensions()?;
    if rgba8.len() != width.checked_mul(height)?.checked_mul(4)? {
        return None;
    }
    Some(Texture {
        width: width.try_into().ok()?,
        height: height.try_into().ok()?,
        rgba8,
    })
}
