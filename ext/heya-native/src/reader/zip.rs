//! A small reader for ZIP archives (EPUB and CBZ): the central directory and
//! the stored and deflated entries. ZIP64 and encrypted entries are refused.

/// An archive held in memory.
pub struct Archive {
    data: Vec<u8>,
    entries: Vec<Entry>,
}

struct Entry {
    name: String,
    method: u16,
    flags: u16,
    compressed: usize,
    size: usize,
    header: usize,
}

const END: u32 = 0x0605_4b50;
const CENTRAL: u32 = 0x0201_4b50;
const LOCAL: u32 = 0x0403_4b50;
/// The largest entry this reader inflates, so a damaged size cannot exhaust memory.
const LIMIT: usize = 256 << 20;

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

impl Archive {
    /// Reads the central directory of `data`.
    pub fn new(data: Vec<u8>) -> Result<Self, String> {
        let damaged = || "The archive is damaged.".to_string();
        // The end record sits in the last 64 KiB plus its own 22 bytes.
        let floor = data.len().saturating_sub(22 + 0xffff);
        let end = (floor..data.len().saturating_sub(21))
            .rev()
            .find(|&at| u32_at(&data, at) == Some(END))
            .ok_or_else(|| "The file is not a ZIP archive.".to_string())?;
        let count = u16_at(&data, end + 10).ok_or_else(damaged)? as usize;
        let start = u32_at(&data, end + 16).ok_or_else(damaged)?;
        if start == u32::MAX {
            return Err("ZIP64 archives are not supported.".into());
        }
        let mut at = start as usize;
        let mut entries = Vec::with_capacity(count);
        for _ in 0..count {
            if u32_at(&data, at) != Some(CENTRAL) {
                return Err(damaged());
            }
            let field = |offset| u16_at(&data, at + offset).ok_or_else(damaged);
            let long = |offset| u32_at(&data, at + offset).ok_or_else(damaged);
            let (flags, method) = (field(8)?, field(10)?);
            let (compressed, size, header) = (long(20)?, long(24)?, long(42)?);
            let (name_len, extra_len, note_len) = (
                field(28)? as usize,
                field(30)? as usize,
                field(32)? as usize,
            );
            let name = data.get(at + 46..at + 46 + name_len).ok_or_else(damaged)?;
            entries.push(Entry {
                name: String::from_utf8_lossy(name).into_owned(),
                method,
                flags,
                compressed: compressed as usize,
                size: size as usize,
                header: header as usize,
            });
            at += 46 + name_len + extra_len + note_len;
        }
        Ok(Self { data, entries })
    }

    /// The names of the entries, in the order the directory lists them.
    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|e| e.name.as_str())
    }

    fn find(&self, name: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.name == name).or_else(|| {
            self.entries
                .iter()
                .find(|e| e.name.eq_ignore_ascii_case(name))
        })
    }

    /// The entry named `name` (matched exactly, then ignoring ASCII case) and its
    /// bytes as the archive holds them.
    fn raw(&self, name: &str) -> Result<(&Entry, &[u8]), String> {
        let entry = self
            .find(name)
            .ok_or_else(|| format!("The archive has no entry named {name}."))?;
        let damaged = || format!("The entry {name} is damaged.");
        if entry.flags & 1 != 0 {
            return Err(format!("The entry {name} is encrypted."));
        }
        if u32_at(&self.data, entry.header) != Some(LOCAL) {
            return Err(damaged());
        }
        let name_len = u16_at(&self.data, entry.header + 26).ok_or_else(damaged)? as usize;
        let extra_len = u16_at(&self.data, entry.header + 28).ok_or_else(damaged)? as usize;
        let start = entry.header + 30 + name_len + extra_len;
        let raw = self
            .data
            .get(start..start + entry.compressed)
            .ok_or_else(damaged)?;
        Ok((entry, raw))
    }

    /// The first bytes of an entry, at most `length`.
    pub fn start(&self, name: &str, length: usize) -> Result<Vec<u8>, String> {
        use miniz_oxide::inflate::{
            TINFLStatus,
            core::{DecompressorOxide, decompress, inflate_flags},
        };
        let (entry, raw) = self.raw(name)?;
        if entry.method != 8 || entry.size <= length {
            let mut bytes = if entry.method == 0 {
                raw[..raw.len().min(length)].to_vec()
            } else {
                self.read(name)?
            };
            bytes.truncate(length);
            return Ok(bytes);
        }
        let mut bytes = vec![0; length];
        let (status, _, written) = decompress(
            &mut DecompressorOxide::new(),
            raw,
            &mut bytes,
            0,
            inflate_flags::TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF,
        );
        if !matches!(status, TINFLStatus::HasMoreOutput | TINFLStatus::Done) {
            return Err(format!("The entry {name} is damaged."));
        }
        bytes.truncate(written);
        Ok(bytes)
    }

    /// The bytes of the entry named `name`.
    pub fn read(&self, name: &str) -> Result<Vec<u8>, String> {
        let (entry, raw) = self.raw(name)?;
        let damaged = || format!("The entry {name} is damaged.");
        match entry.method {
            0 => Ok(raw.to_vec()),
            8 => miniz_oxide::inflate::decompress_to_vec_with_limit(raw, entry.size.min(LIMIT))
                .map_err(|_| damaged()),
            method => Err(format!(
                "The entry {name} uses compression method {method}, which is not supported."
            )),
        }
    }

    /// Reads a text entry as UTF-8, replacing invalid bytes.
    pub fn text(&self, name: &str) -> Result<String, String> {
        let bytes = self.read(name)?;
        let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
        Ok(String::from_utf8_lossy(bytes).into_owned())
    }
}

/// Resolves `href` against the folder of the entry `base`: `..` and `.` segments,
/// percent escapes and a `#fragment` (dropped).
pub fn resolve(base: &str, href: &str) -> String {
    let href = href.split('#').next().unwrap_or_default();
    let href = decode(href);
    let mut parts: Vec<&str> = match href.strip_prefix('/') {
        Some(_) => Vec::new(),
        None => {
            let mut folder: Vec<&str> = base.split('/').collect();
            folder.pop();
            folder
        }
    };
    for part in href.trim_start_matches('/').split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A stored archive of `files`, for tests.
    pub fn store(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut central = Vec::new();
        for (name, body) in files {
            let header = out.len() as u32;
            out.extend_from_slice(&LOCAL.to_le_bytes());
            out.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            out.extend_from_slice(&(body.len() as u32).to_le_bytes());
            out.extend_from_slice(&(body.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(body);
            central.extend_from_slice(&CENTRAL.to_le_bytes());
            central.extend_from_slice(&[20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            central.extend_from_slice(&(body.len() as u32).to_le_bytes());
            central.extend_from_slice(&(body.len() as u32).to_le_bytes());
            central.extend_from_slice(&(name.len() as u16).to_le_bytes());
            central.extend_from_slice(&[0; 12]);
            central.extend_from_slice(&header.to_le_bytes());
            central.extend_from_slice(name.as_bytes());
        }
        let start = out.len() as u32;
        out.extend_from_slice(&central);
        out.extend_from_slice(&END.to_le_bytes());
        out.extend_from_slice(&[0; 4]);
        out.extend_from_slice(&(files.len() as u16).to_le_bytes());
        out.extend_from_slice(&(files.len() as u16).to_le_bytes());
        out.extend_from_slice(&(central.len() as u32).to_le_bytes());
        out.extend_from_slice(&start.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        out
    }

    #[test]
    fn reads_stored_entries_and_refuses_other_files() {
        let zip = Archive::new(store(&[("a.txt", b"one"), ("Dir/B.txt", b"two")])).unwrap();
        assert_eq!(zip.names().collect::<Vec<_>>(), ["a.txt", "Dir/B.txt"]);
        assert_eq!(zip.read("a.txt").unwrap(), b"one");
        assert_eq!(zip.text("dir/b.txt").unwrap(), "two");
        assert!(zip.read("c.txt").is_err());
        assert!(Archive::new(b"not a zip".to_vec()).is_err());
    }

    #[test]
    fn reads_the_start_of_an_entry_without_the_rest() {
        let body: Vec<u8> = (0..200_000u32)
            .map(|n| (n.wrapping_mul(n) / 7) as u8)
            .collect();
        let packed = miniz_oxide::deflate::compress_to_vec(&body, 6);
        let mut zip = Archive::new(store(&[("p.jpg", &packed), ("q.jpg", &body)])).unwrap();
        (zip.entries[0].method, zip.entries[0].size) = (8, body.len());
        assert_eq!(zip.read("p.jpg").unwrap(), body);
        for name in ["p.jpg", "q.jpg"] {
            assert_eq!(zip.start(name, 1000).unwrap(), body[..1000]);
            assert_eq!(zip.start(name, 1 << 20).unwrap(), body);
        }
    }

    #[test]
    fn resolves_relative_links() {
        assert_eq!(
            resolve("OEBPS/text/ch1.xhtml", "../images/a%20b.jpg#x"),
            "OEBPS/images/a b.jpg"
        );
        assert_eq!(resolve("OEBPS/content.opf", "ch1.xhtml"), "OEBPS/ch1.xhtml");
        assert_eq!(resolve("content.opf", "./ch1.xhtml"), "ch1.xhtml");
        assert_eq!(resolve("OEBPS/a.xhtml", "/root.xhtml"), "root.xhtml");
    }
}
