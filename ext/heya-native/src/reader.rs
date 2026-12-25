//! The reader's book files: EPUB chapters, comic pages and PDF pages, parsed
//! and drawn here so the interface only lays out the results. EPUB and CBZ
//! work on every target; PDF pages draw with PDFKit on macOS only.
use std::{
    collections::HashMap,
    sync::{
        Arc, LazyLock, Mutex,
        atomic::{AtomicU32, Ordering},
    },
};

use nsh_core::prelude::*;

mod comic;
mod epub;
#[cfg(target_os = "macos")]
mod pdf;
#[cfg(target_os = "macos")]
mod thumb;
mod zip;

enum Doc {
    Epub(epub::Epub),
    Comic(comic::Comic),
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Pdf(Vec<u8>),
}

static FILES: LazyLock<Mutex<HashMap<u32, Arc<Doc>>>> = LazyLock::new(Default::default);
static NEXT: AtomicU32 = AtomicU32::new(1);

/// A chapter of an EPUB book, in reading order.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct BookChapter {
    /// Path to the spine resource from the root of the archive.
    pub href: String,
    /// Its entry in the table of contents, else its first heading; may be empty.
    pub title: String,
    /// Characters of text, to weigh the chapter in the book's progress.
    pub chars: u32,
}

/// An entry of an EPUB book's table of contents.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct BookTocEntry {
    pub title: String,
    /// The chapter it opens, from 0.
    pub chapter: u32,
    /// How deeply it is nested, from 0.
    pub depth: u32,
}

/// A page's size: pixels for a comic's image, points for a PDF page.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct BookPageSize {
    pub width: f64,
    pub height: f64,
}

/// A book file `BookFile.open` read.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct OpenedBook {
    /// The handle the other functions take, until `close`.
    pub id: u32,
    /// The kind it was opened as: `"epub"`, `"cbz"` or `"pdf"`.
    pub kind: String,
    /// The title the file names, empty when it names none.
    pub title: String,
    /// The author the file names, empty when it names none.
    pub author: String,
    /// EPUB: the chapters in reading order.
    pub chapters: Vec<BookChapter>,
    /// EPUB: the table of contents.
    pub toc: Vec<BookTocEntry>,
    /// Comics and PDF: each page's size.
    pub pages: Vec<BookPageSize>,
    /// The book reads right to left (an EPUB's page progression, a comic marked as manga).
    pub rtl: bool,
}

impl Doc {
    fn open(bytes: Vec<u8>, kind: &str) -> Result<(Self, OpenedBook), String> {
        let mut book = OpenedBook {
            id: 0,
            kind: kind.to_string(),
            title: String::new(),
            author: String::new(),
            chapters: Vec::new(),
            toc: Vec::new(),
            pages: Vec::new(),
            rtl: false,
        };
        let doc = match kind {
            "epub" => {
                let epub = epub::Epub::open(zip::Archive::new(bytes)?)?;
                book.title = epub.title.clone();
                book.author = epub.author.clone();
                book.rtl = epub.rtl;
                book.chapters = epub
                    .chapters
                    .iter()
                    .map(|c| BookChapter {
                        href: c.path.clone(),
                        title: c.title.clone(),
                        chars: c.chars,
                    })
                    .collect();
                book.toc = epub
                    .toc
                    .iter()
                    .map(|e| BookTocEntry {
                        title: e.title.clone(),
                        chapter: e.chapter,
                        depth: e.depth,
                    })
                    .collect();
                Doc::Epub(epub)
            }
            "cbz" => {
                let comic = comic::Comic::open(zip::Archive::new(bytes)?)?;
                book.title = comic.title.clone();
                book.author = comic.author.clone();
                book.rtl = comic.rtl;
                book.pages = comic
                    .pages
                    .iter()
                    .map(|(_, w, h)| BookPageSize {
                        width: *w as f64,
                        height: *h as f64,
                    })
                    .collect();
                Doc::Comic(comic)
            }
            #[cfg(target_os = "macos")]
            "pdf" => {
                book.pages = pdf::pages(&bytes)?
                    .into_iter()
                    .map(|(width, height)| BookPageSize { width, height })
                    .collect();
                Doc::Pdf(bytes)
            }
            #[cfg(not(target_os = "macos"))]
            "pdf" => return Err("PDF pages draw only in the macOS app.".into()),
            "cbr" => return Err("CBR archives are not supported. Convert the file to CBZ.".into()),
            other => return Err(format!("The reader cannot open {other} files.")),
        };
        Ok((doc, book))
    }
}

/// The page about `width` pixels wide, for the strip.
fn small_page(comic: &comic::Comic, index: usize, width: u32) -> Result<Vec<u8>, String> {
    let bytes = comic.page(index)?;
    #[cfg(target_os = "macos")]
    {
        let longest = match comic.pages[index] {
            (_, w, h) if w > 0 && h > w => (u64::from(width) * u64::from(h) / u64::from(w)) as u32,
            _ => width,
        };
        thumb::small(&bytes, longest)
    }
    // Elsewhere nothing scales it, so only a light page is worth its memory in a strip.
    #[cfg(not(target_os = "macos"))]
    {
        let _ = width;
        (bytes.len() <= 400_000)
            .then_some(bytes)
            .ok_or_else(|| "The page is too large for the strip.".into())
    }
}

fn file(id: u32) -> Result<Arc<Doc>, String> {
    FILES
        .lock()
        .map_err(|_| "The reader stopped.".to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "The book is closed.".to_string())
}

/// Runs parsing and drawing off the engine thread where there are threads.
#[cfg(not(target_arch = "wasm32"))]
async fn work<R: Send + 'static>(
    f: impl FnOnce() -> Result<R, String> + Send + 'static,
) -> Result<R, String> {
    blocking(f).await.map_err(|e| e.to_string())?
}

#[cfg(target_arch = "wasm32")]
async fn work<R>(f: impl FnOnce() -> Result<R, String>) -> Result<R, String> {
    f()
}

/// Book files for the reader: opens EPUB, CBZ and PDF bytes and gives their
/// chapters as simple HTML and their pages as images.
#[module]
pub struct BookFile;

#[module]
impl BookFile {
    /// Opens a book file's bytes as `kind` (`"epub"`, `"cbz"` or `"pdf"`). Rejects with a
    /// message when the file cannot be read, and for PDF where pages cannot be drawn
    /// (`drawsPdf()` is false).
    pub async fn open(bytes: Vec<u8>, kind: String) -> Result<OpenedBook, String> {
        let (doc, mut book) = work(move || Doc::open(bytes, &kind)).await?;
        book.id = NEXT.fetch_add(1, Ordering::Relaxed);
        FILES
            .lock()
            .map_err(|_| "The reader stopped.".to_string())?
            .insert(book.id, Arc::new(doc));
        Ok(book)
    }

    /// Chapter `index` of an open EPUB as simple HTML for a `TextView`: text markup,
    /// headings, lists, tables and images (as `data:` URIs). A link to another
    /// chapter is `heya-chapter:<index>`.
    pub async fn chapter(id: u32, index: u32) -> Result<String, String> {
        let doc = file(id)?;
        work(move || match &*doc {
            Doc::Epub(epub) => epub.chapter(index as usize),
            _ => Err("The book has no chapters.".into()),
        })
        .await
    }

    /// Page `index` of an open comic or PDF as image bytes. A comic's image is as the
    /// archive holds it at `width` 0, and otherwise a small copy `width` pixels wide.
    /// A PDF page is drawn `width` pixels wide as PNG.
    pub async fn page(id: u32, index: u32, width: u32) -> Result<Vec<u8>, String> {
        let doc = file(id)?;
        work(move || match &*doc {
            Doc::Comic(comic) if width > 0 => small_page(comic, index as usize, width),
            Doc::Comic(comic) => comic.page(index as usize),
            #[cfg(target_os = "macos")]
            Doc::Pdf(bytes) => pdf::render(bytes, index as usize, width),
            _ => Err("The book has no pages.".into()),
        })
        .await
    }

    /// Releases an open book. Closing a closed book does nothing.
    pub fn close(id: u32) {
        if let Ok(mut files) = FILES.lock() {
            files.remove(&id);
        }
    }

    /// Whether PDF pages draw here (the macOS app).
    pub fn draws_pdf() -> bool {
        cfg!(target_os = "macos")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sample file of the app's fixtures, when the checkout has it.
    fn sample(name: &str) -> Option<Vec<u8>> {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../fixtures/reading/files/");
        std::fs::read(format!("{path}{name}")).ok()
    }

    #[test]
    fn opens_the_sample_epub() {
        let Some(bytes) = sample("alice-in-wonderland.epub") else {
            return;
        };
        let (doc, book) = Doc::open(bytes, "epub").unwrap();
        assert_eq!(book.title, "Alice's Adventures in Wonderland");
        assert_eq!(book.author, "Lewis Carroll");
        assert!(
            book.toc
                .iter()
                .any(|e| e.title == "CHAPTER I. Down the Rabbit-Hole")
        );
        let Doc::Epub(epub) = doc else { panic!() };
        let first = book
            .toc
            .iter()
            .find(|e| e.title.starts_with("CHAPTER I."))
            .unwrap();
        let html = epub.chapter(first.chapter as usize).unwrap();
        assert!(
            html.contains("Alice was beginning to get very tired"),
            "{}",
            &html[..400]
        );
        assert!(
            epub.chapter(0)
                .unwrap()
                .contains("<img src=\"data:image/jpeg;base64,")
        );
    }

    #[test]
    fn opens_the_sample_comic() {
        let Some(bytes) = sample("little-nemo-1905.cbz") else {
            return;
        };
        let (doc, book) = Doc::open(bytes, "cbz").unwrap();
        assert_eq!(book.pages.len(), 8);
        assert!(
            book.pages
                .iter()
                .all(|p| p.width > 0.0 && p.height > p.width)
        );
        let Doc::Comic(comic) = doc else { panic!() };
        assert!(comic.page(0).unwrap().starts_with(&[0xff, 0xd8]));
        #[cfg(target_os = "macos")]
        {
            let small = small_page(&comic, 0, 120).unwrap();
            let (w, h) = comic::dimensions(&small).unwrap();
            assert!((118..=122).contains(&w) && h > w, "{w}x{h}");
            assert!(small_page(&comic, 8, 120).is_err());
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn draws_the_sample_pdf() {
        let Some(bytes) = sample("gift-of-the-magi.pdf") else {
            return;
        };
        let (_, book) = Doc::open(bytes.clone(), "pdf").unwrap();
        assert_eq!(book.pages.len(), 9);
        let png = pdf::render(&bytes, 1, 300).unwrap();
        assert!(png.starts_with(b"\x89PNG"));
        assert_eq!(comic::dimensions(&png).map(|(w, _)| w), Some(300));
        assert!(pdf::render(&bytes, 9, 300).is_err());
    }

    #[test]
    fn refuses_other_files() {
        assert!(Doc::open(b"plain text".to_vec(), "epub").is_err());
        assert!(Doc::open(Vec::new(), "cbr").is_err());
        assert!(Doc::open(Vec::new(), "txt").is_err());
    }
}
