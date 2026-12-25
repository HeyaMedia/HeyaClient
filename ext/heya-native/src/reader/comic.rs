//! Comic book archives (CBZ): the page images in natural name order, their
//! sizes, and the `ComicInfo.xml` details the reader uses.
use std::cmp::Ordering;

use super::zip::Archive;

pub struct Comic {
    zip: Archive,
    pub title: String,
    pub author: String,
    /// Each page's entry name, width and height in pixels.
    pub pages: Vec<(String, u32, u32)>,
    /// `ComicInfo.xml` marks the book as manga read right to left.
    pub rtl: bool,
}

const IMAGES: &[&str] = &["jpg", "jpeg", "png", "gif", "webp"];

/// How much of a page is unpacked to learn its size.
const HEADER: usize = 64 << 10;

impl Comic {
    pub fn open(zip: Archive) -> Result<Self, String> {
        let mut names: Vec<String> = zip
            .names()
            .filter(|name| {
                let file = name.rsplit('/').next().unwrap_or_default();
                let ext = file
                    .rsplit('.')
                    .next()
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                !name.starts_with("__MACOSX/")
                    && !file.starts_with('.')
                    && IMAGES.contains(&ext.as_str())
            })
            .map(str::to_string)
            .collect();
        names.sort_by(|a, b| natural(a, b));
        let mut pages = Vec::with_capacity(names.len());
        for name in names {
            // The size stands at the start. A page with a long preface is read whole.
            let (width, height) = match dimensions(&zip.start(&name, HEADER)?) {
                Some(size) => size,
                None => dimensions(&zip.read(&name)?).unwrap_or((0, 0)),
            };
            pages.push((name, width, height));
        }
        if pages.is_empty() {
            return Err("The archive has no page images.".into());
        }
        let info = zip
            .names()
            .find(|n| n.eq_ignore_ascii_case("ComicInfo.xml"))
            .map(str::to_string);
        let (mut title, mut author, mut rtl) = (String::new(), String::new(), false);
        if let Some(text) = info.and_then(|name| zip.text(&name).ok()) {
            if let Ok(doc) = roxmltree::Document::parse(&text) {
                let field = |name: &str| {
                    doc.descendants()
                        .find(|n| n.tag_name().name() == name)
                        .and_then(|n| n.text())
                        .map(|t| t.trim().to_string())
                        .unwrap_or_default()
                };
                title = field("Title");
                if title.is_empty() {
                    title = field("Series");
                }
                author = field("Writer");
                rtl = field("Manga") == "YesAndRightToLeft";
            }
        }
        Ok(Self {
            zip,
            title,
            author,
            pages,
            rtl,
        })
    }

    /// The image bytes of page `index`, as the archive holds them.
    pub fn page(&self, index: usize) -> Result<Vec<u8>, String> {
        let (name, ..) = self
            .pages
            .get(index)
            .ok_or_else(|| format!("The comic has no page {}.", index + 1))?;
        self.zip.read(name)
    }
}

/// Orders names as people count: `page2` before `page10`.
fn natural(a: &str, b: &str) -> Ordering {
    let (mut a, mut b) = (a.as_bytes(), b.as_bytes());
    loop {
        match (a.first(), b.first()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let run = |s: &[u8]| s.iter().take_while(|c| c.is_ascii_digit()).count();
                let (ra, rb) = (run(a), run(b));
                let trim = |s: &[u8]| s.iter().skip_while(|&&c| c == b'0').count();
                let (na, nb) = (&a[..ra], &b[..rb]);
                let order = trim(na)
                    .cmp(&trim(nb))
                    .then_with(|| na[ra - trim(na)..].cmp(&nb[rb - trim(nb)..]));
                if order != Ordering::Equal {
                    return order;
                }
                (a, b) = (&a[ra..], &b[rb..]);
            }
            (Some(x), Some(y)) => {
                let order = x.to_ascii_lowercase().cmp(&y.to_ascii_lowercase());
                if order != Ordering::Equal {
                    return order;
                }
                (a, b) = (&a[1..], &b[1..]);
            }
        }
    }
}

/// The width and height of a JPEG, PNG, GIF or WebP image, from its header.
pub fn dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    let be16 = |at: usize| Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as u32);
    let le16 = |at: usize| Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as u32);
    let be32 = |at: usize| Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?));
    if bytes.starts_with(b"\x89PNG") {
        return Some((be32(16)?, be32(20)?));
    }
    if bytes.starts_with(b"GIF8") {
        return Some((le16(6)?, le16(8)?));
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        let le24 = |at: usize| Some(le16(at)? | (*bytes.get(at + 2)? as u32) << 16);
        return match bytes.get(12..16)? {
            b"VP8 " => Some((le16(26)? & 0x3fff, le16(28)? & 0x3fff)),
            b"VP8L" => {
                let bits = u32::from_le_bytes(bytes.get(21..25)?.try_into().ok()?);
                Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
            }
            b"VP8X" => Some((le24(24)? + 1, le24(27)? + 1)),
            _ => None,
        };
    }
    if bytes.starts_with(&[0xff, 0xd8]) {
        let mut at = 2;
        while at + 9 < bytes.len() {
            if bytes[at] != 0xff {
                at += 1;
                continue;
            }
            let marker = bytes[at + 1];
            let frame = (0xc0..=0xcf).contains(&marker) && ![0xc4, 0xc8, 0xcc].contains(&marker);
            if frame {
                return Some((be16(at + 7)?, be16(at + 5)?));
            }
            if marker == 0xff || marker == 0xd8 || (0xd0..=0xd7).contains(&marker) {
                at += if marker == 0xff { 1 } else { 2 };
                continue;
            }
            at += 2 + be16(at + 2)? as usize;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::super::zip::tests::store;
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\x02\x58\0\0\x03\x20";
    const JPEG: &[u8] = &[
        0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x04, 0xb0, 0x03, 0x20, 3, 0, 0,
    ];

    #[test]
    fn orders_pages_naturally_and_reads_their_sizes() {
        let zip = store(&[
            ("Book/page10.jpg", JPEG),
            ("Book/page2.png", PNG),
            ("Book/.hidden.jpg", JPEG),
            ("__MACOSX/Book/page1.jpg", JPEG),
            ("Book/notes.txt", b"hi"),
            (
                "ComicInfo.xml",
                b"<ComicInfo><Series>Nemo</Series><Writer>W. McCay</Writer><Manga>YesAndRightToLeft</Manga></ComicInfo>",
            ),
        ]);
        let comic = Comic::open(Archive::new(zip).unwrap()).unwrap();
        let pages: Vec<_> = comic
            .pages
            .iter()
            .map(|(n, w, h)| (n.as_str(), *w, *h))
            .collect();
        assert_eq!(
            pages,
            [("Book/page2.png", 600, 800), ("Book/page10.jpg", 800, 1200)]
        );
        assert_eq!(
            (comic.title.as_str(), comic.author.as_str(), comic.rtl),
            ("Nemo", "W. McCay", true)
        );
        assert_eq!(comic.page(1).unwrap(), JPEG);
        assert!(comic.page(2).is_err());
    }

    #[test]
    fn compares_numbers_by_value() {
        assert_eq!(natural("a9", "a10"), Ordering::Less);
        assert_eq!(natural("a010", "a9"), Ordering::Greater);
        assert_eq!(natural("A1", "a1"), Ordering::Equal);
    }
}
