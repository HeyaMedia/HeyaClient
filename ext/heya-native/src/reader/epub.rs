//! EPUB 2 and 3 books: the package's metadata, reading order and table of
//! contents, and each chapter as the simple HTML a `TextView` shows.
use roxmltree::{Document, Node, ParsingOptions};

use super::zip::{Archive, resolve};

const OPS: &str = "http://www.idpf.org/2007/ops";
const XLINK: &str = "http://www.w3.org/1999/xlink";
/// The largest image a chapter inlines; larger ones show their description.
const IMAGE_LIMIT: usize = 4 << 20;

pub struct Epub {
    zip: Archive,
    pub title: String,
    pub author: String,
    pub chapters: Vec<Chapter>,
    pub toc: Vec<Entry>,
    pub rtl: bool,
}

pub struct Chapter {
    pub path: String,
    pub title: String,
    /// Characters of text, to weigh the chapter in the book's progress.
    pub chars: u32,
}

pub struct Entry {
    pub title: String,
    pub chapter: u32,
    pub depth: u32,
}

fn parse(text: &str) -> Result<Document<'_>, String> {
    let options = ParsingOptions {
        allow_dtd: true,
        ..ParsingOptions::default()
    };
    Document::parse_with_options(text, options).map_err(|e| e.to_string())
}

fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children()
        .find(|n| n.is_element() && n.tag_name().name() == name)
}

/// The text of `node` with runs of white space made one space.
fn words(node: Node) -> String {
    let text: String = node
        .descendants()
        .filter(|n| n.is_text())
        .filter_map(|n| n.text())
        .collect();
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Epub {
    pub fn open(zip: Archive) -> Result<Self, String> {
        let container = zip.text("META-INF/container.xml")?;
        let container = parse(&container)?;
        let opf_path = container
            .descendants()
            .find(|n| n.tag_name().name() == "rootfile")
            .and_then(|n| n.attribute("full-path"))
            .ok_or("The book has no package document.")?
            .to_string();
        let opf_text = zip.text(&opf_path)?;
        let opf = parse(&opf_text)?;
        let root = opf.root_element();
        let metadata = child(root, "metadata");
        let meta = |name: &str| {
            metadata
                .and_then(|m| child(m, name))
                .map(words)
                .unwrap_or_default()
        };
        let (title, author) = (meta("title"), meta("creator"));
        let manifest: Vec<(String, String, String, String)> = child(root, "manifest")
            .map(|m| {
                m.children()
                    .filter(|n| n.tag_name().name() == "item")
                    .map(|n| {
                        let attr = |a| n.attribute(a).unwrap_or_default().to_string();
                        let path = resolve(&opf_path, n.attribute("href").unwrap_or_default());
                        (attr("id"), path, attr("media-type"), attr("properties"))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let spine = child(root, "spine").ok_or("The book has no reading order.")?;
        let rtl = spine.attribute("page-progression-direction") == Some("rtl");
        let mut chapters = Vec::new();
        for item in spine
            .children()
            .filter(|n| n.tag_name().name() == "itemref")
        {
            let id = item.attribute("idref").unwrap_or_default();
            let Some((_, path, kind, _)) = manifest.iter().find(|m| m.0 == id) else {
                continue;
            };
            if !kind.contains("html") {
                continue;
            }
            let (chars, heading) = zip
                .text(path)
                .ok()
                .and_then(|text| {
                    let text = fix_entities(&text);
                    let doc = parse(&text).ok()?;
                    let body = doc.descendants().find(|n| n.tag_name().name() == "body")?;
                    let chars = body
                        .descendants()
                        .filter(|n| n.is_text())
                        .filter_map(|n| n.text())
                        .map(|t| {
                            t.split_whitespace()
                                .map(|w| w.chars().count() + 1)
                                .sum::<usize>()
                        })
                        .sum::<usize>();
                    let heading = body
                        .descendants()
                        .find(|n| matches!(n.tag_name().name(), "h1" | "h2" | "h3"))
                        .map(words)
                        .unwrap_or_default();
                    Some((chars as u32, heading))
                })
                .unwrap_or((0, String::new()));
            chapters.push(Chapter {
                path: path.clone(),
                title: heading,
                chars,
            });
        }
        if chapters.is_empty() {
            return Err("The book has no chapters.".into());
        }
        let nav = manifest
            .iter()
            .find(|m| m.3.split_whitespace().any(|p| p == "nav"))
            .map(|m| m.1.clone());
        let ncx = spine
            .attribute("toc")
            .and_then(|id| manifest.iter().find(|m| m.0 == id))
            .or_else(|| manifest.iter().find(|m| m.2 == "application/x-dtbncx+xml"))
            .map(|m| m.1.clone());
        let mut links = Vec::new();
        if let Some(path) = nav {
            if let Ok(text) = zip.text(&path) {
                if let Ok(doc) = parse(&fix_entities(&text)) {
                    let navs: Vec<_> = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "nav")
                        .collect();
                    let toc = navs
                        .iter()
                        .find(|n| {
                            n.attribute((OPS, "type"))
                                .is_some_and(|t| t.split_whitespace().any(|t| t == "toc"))
                        })
                        .or(navs.first());
                    if let Some(list) = toc.and_then(|n| child(*n, "ol")) {
                        nav_list(list, &path, 0, &mut links);
                    }
                }
            }
        }
        if links.is_empty() {
            if let Some(path) = ncx {
                if let Ok(text) = zip.text(&path) {
                    if let Ok(doc) = parse(&text) {
                        if let Some(map) =
                            doc.descendants().find(|n| n.tag_name().name() == "navMap")
                        {
                            ncx_points(map, &path, 0, &mut links);
                        }
                    }
                }
            }
        }
        let toc: Vec<Entry> = links
            .into_iter()
            .filter_map(|(title, target, depth)| {
                let chapter = chapters.iter().position(|c| c.path == target)? as u32;
                Some(Entry {
                    title,
                    chapter,
                    depth,
                })
            })
            .collect();
        // A chapter is named by its first entry in the table of contents,
        // else by its first heading.
        for (i, chapter) in chapters.iter_mut().enumerate() {
            if let Some(entry) = toc.iter().find(|e| e.chapter as usize == i) {
                chapter.title = entry.title.clone();
            }
        }
        Ok(Self {
            zip,
            title,
            author,
            chapters,
            toc,
            rtl,
        })
    }

    /// Chapter `index` as simple HTML: text markup, headings, lists, tables and
    /// images (inlined as `data:` URIs). Links to other chapters become
    /// `heya-chapter:<index>`; scripts, styles and classes are dropped.
    pub fn chapter(&self, index: usize) -> Result<String, String> {
        let chapter = self
            .chapters
            .get(index)
            .ok_or_else(|| format!("The book has no chapter {}.", index + 1))?;
        let text = fix_entities(&self.zip.text(&chapter.path)?);
        let mut out = String::with_capacity(text.len());
        match parse(&text) {
            Ok(doc) => {
                let body = doc
                    .descendants()
                    .find(|n| n.tag_name().name() == "body")
                    .ok_or("The chapter has no body.")?;
                let mut writer = Writer {
                    book: self,
                    base: &chapter.path,
                    out: &mut out,
                };
                for node in body.children() {
                    writer.node(node);
                }
            }
            // Markup that is not XML shows as plain paragraphs.
            Err(_) => {
                for paragraph in strip_tags(&text).split("\n\n") {
                    let paragraph = paragraph.split_whitespace().collect::<Vec<_>>().join(" ");
                    if !paragraph.is_empty() {
                        out.push_str("<p>");
                        escape(&paragraph, &mut out);
                        out.push_str("</p>");
                    }
                }
            }
        }
        Ok(out)
    }
}

fn nav_list(list: Node, base: &str, depth: u32, links: &mut Vec<(String, String, u32)>) {
    for item in list.children().filter(|n| n.tag_name().name() == "li") {
        if let Some(label) = item
            .children()
            .find(|n| matches!(n.tag_name().name(), "a" | "span"))
        {
            if let Some(href) = label.attribute("href") {
                links.push((words(label), resolve(base, href), depth));
            }
        }
        if let Some(sub) = child(item, "ol") {
            nav_list(sub, base, depth + 1, links);
        }
    }
}

fn ncx_points(parent: Node, base: &str, depth: u32, links: &mut Vec<(String, String, u32)>) {
    for point in parent
        .children()
        .filter(|n| n.tag_name().name() == "navPoint")
    {
        let title = child(point, "navLabel").map(words).unwrap_or_default();
        if let Some(src) = child(point, "content").and_then(|c| c.attribute("src")) {
            links.push((title, resolve(base, src), depth));
        }
        ncx_points(point, base, depth + 1, links);
    }
}

struct Writer<'a> {
    book: &'a Epub,
    base: &'a str,
    out: &'a mut String,
}

impl Writer<'_> {
    fn node(&mut self, node: Node) {
        if node.is_text() {
            escape(node.text().unwrap_or_default(), self.out);
            return;
        }
        if !node.is_element() {
            return;
        }
        let name = node.tag_name().name().to_ascii_lowercase();
        let tag = match name.as_str() {
            "script" | "style" | "head" | "title" | "noscript" | "iframe" | "object" | "math" => {
                return;
            }
            "img" => {
                let src = node.attribute("src").unwrap_or_default();
                self.image(src, node.attribute("alt").unwrap_or_default());
                return;
            }
            "image" => {
                let src = node
                    .attribute((XLINK, "href"))
                    .or_else(|| node.attribute("href"))
                    .unwrap_or_default();
                self.image(src, "");
                return;
            }
            "br" => return self.out.push_str("<br>"),
            "hr" => return self.out.push_str("<hr>"),
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "blockquote" | "ul" | "ol" | "li"
            | "pre" | "table" | "thead" | "tbody" | "tfoot" | "tr" | "td" | "th" | "dl" | "dt"
            | "dd" | "em" | "i" | "strong" | "b" | "code" | "sub" | "sup" | "u" | "s" | "small"
            | "cite" | "q" => name.as_str(),
            "div" | "section" | "article" | "header" | "footer" | "main" | "aside" | "figure"
            | "nav" | "center" => "div",
            "figcaption" | "caption" => "p",
            "a" => {
                let href = node.attribute("href").unwrap_or_default();
                let target = self.link(href);
                if let Some(target) = target {
                    self.out.push_str("<a href=\"");
                    escape(&target, self.out);
                    self.out.push_str("\">");
                    self.children(node);
                    self.out.push_str("</a>");
                } else {
                    self.children(node);
                }
                return;
            }
            // Spans, fonts, abbreviations, SVG wrappers: their content.
            _ => {
                self.children(node);
                return;
            }
        };
        self.out.push('<');
        self.out.push_str(tag);
        for attr in ["colspan", "rowspan"] {
            if let Some(value) = node.attribute(attr) {
                self.out.push_str(&format!(" {attr}=\""));
                escape(value, self.out);
                self.out.push('"');
            }
        }
        self.out.push('>');
        self.children(node);
        self.out.push_str("</");
        self.out.push_str(tag);
        self.out.push('>');
    }

    fn children(&mut self, node: Node) {
        for child in node.children() {
            self.node(child);
        }
    }

    /// Where a link goes: another chapter, a web page, or nowhere (a link inside the chapter).
    fn link(&self, href: &str) -> Option<String> {
        if href.starts_with("http://")
            || href.starts_with("https://")
            || href.starts_with("mailto:")
        {
            return Some(href.to_string());
        }
        if href.is_empty() || href.starts_with('#') {
            return None;
        }
        let path = resolve(self.base, href);
        let index = self.book.chapters.iter().position(|c| c.path == path)?;
        Some(format!("heya-chapter:{index}"))
    }

    fn image(&mut self, src: &str, alt: &str) {
        let path = resolve(self.base, src);
        let mime = match path
            .rsplit('.')
            .next()
            .map(|e| e.to_ascii_lowercase())
            .as_deref()
        {
            Some("jpg" | "jpeg") => "image/jpeg",
            Some("png") => "image/png",
            Some("gif") => "image/gif",
            Some("webp") => "image/webp",
            Some("svg") => "image/svg+xml",
            _ => "",
        };
        let bytes = match self.book.zip.read(&path) {
            Ok(bytes) if !mime.is_empty() && bytes.len() <= IMAGE_LIMIT => bytes,
            _ => {
                if !alt.is_empty() {
                    self.out.push_str("<p><em>");
                    escape(alt, self.out);
                    self.out.push_str("</em></p>");
                }
                return;
            }
        };
        self.out.push_str("<img src=\"data:");
        self.out.push_str(mime);
        self.out.push_str(";base64,");
        base64(&bytes, self.out);
        self.out.push_str("\" alt=\"");
        escape(alt, self.out);
        self.out.push_str("\">");
    }
}

fn escape(text: &str, out: &mut String) {
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            c => out.push(c),
        }
    }
}

fn base64(bytes: &[u8], out: &mut String) {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16
            | (*chunk.get(1).unwrap_or(&0) as u32) << 8
            | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(TABLE[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
}

/// Replaces the HTML entities XML does not define with their characters.
fn fix_entities(text: &str) -> String {
    const NAMED: &[(&str, &str)] = &[
        ("nbsp", "\u{a0}"),
        ("mdash", "—"),
        ("ndash", "–"),
        ("hellip", "…"),
        ("lsquo", "‘"),
        ("rsquo", "’"),
        ("ldquo", "“"),
        ("rdquo", "”"),
        ("copy", "©"),
        ("shy", "\u{ad}"),
        ("middot", "·"),
        ("deg", "°"),
        ("eacute", "é"),
        ("egrave", "è"),
        ("aacute", "á"),
        ("agrave", "à"),
        ("ccedil", "ç"),
        ("uuml", "ü"),
        ("ouml", "ö"),
        ("auml", "ä"),
        ("pound", "£"),
        ("times", "×"),
    ];
    if !text.contains('&') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let name = rest[1..]
            .find(';')
            .filter(|&end| end <= 10)
            .map(|end| &rest[1..1 + end]);
        match name {
            Some(n) if n.starts_with('#') || ["amp", "lt", "gt", "quot", "apos"].contains(&n) => {
                out.push('&');
                rest = &rest[1..];
            }
            Some(n) if n.chars().all(|c| c.is_ascii_alphanumeric()) => {
                if let Some((_, value)) = NAMED.iter().find(|(k, _)| *k == n) {
                    out.push_str(value);
                }
                rest = &rest[n.len() + 2..];
            }
            _ => {
                out.push_str("&amp;");
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn strip_tags(text: &str) -> String {
    let body = text.find("<body").map(|at| &text[at..]).unwrap_or(text);
    let mut out = String::with_capacity(body.len());
    let mut inside = false;
    for c in body.chars() {
        match c {
            '<' => inside = true,
            '>' => {
                inside = false;
                out.push(' ');
            }
            c if !inside => out.push(c),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use super::super::zip::tests::store;
    use super::*;

    const OPF: &str = r#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0">
  <metadata><dc:title>A Test</dc:title><dc:creator>Ann Author</dc:creator></metadata>
  <manifest>
    <item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/two.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="pic" href="images/dot.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>"#;
    const NAV: &str = r#"<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
  <nav epub:type="toc"><ol><li><a href="text/one.xhtml">One</a></li>
  <li><a href="text/two.xhtml#x">Two</a><ol><li><a href="text/two.xhtml#y">Two, later</a></li></ol></li></ol></nav>
</body></html>"#;
    const ONE: &str = r#"<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><style>p{}</style></head>
<body><h1 class="x">Chapter&nbsp;One</h1><p>Some <span>plain</span> &amp; <em>bold</em> text.<a id="empty"/></p>
<p><a href="two.xhtml#y">Next</a> <img src="../images/dot.png" alt="A dot"/></p><script>alert(1)</script></body></html>"#;
    const TWO: &str =
        r#"<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Two</p></body></html>"#;

    fn book() -> Epub {
        let zip = store(&[
            ("mimetype", b"application/epub+zip"),
            (
                "META-INF/container.xml",
                br#"<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"#,
            ),
            ("OEBPS/content.opf", OPF.as_bytes()),
            ("OEBPS/nav.xhtml", NAV.as_bytes()),
            ("OEBPS/text/one.xhtml", ONE.as_bytes()),
            ("OEBPS/text/two.xhtml", TWO.as_bytes()),
            ("OEBPS/images/dot.png", b"\x89PNG"),
        ]);
        Epub::open(Archive::new(zip).unwrap()).unwrap()
    }

    #[test]
    fn reads_the_package_and_the_table_of_contents() {
        let book = book();
        assert_eq!(
            (book.title.as_str(), book.author.as_str()),
            ("A Test", "Ann Author")
        );
        assert_eq!(book.chapters.len(), 2);
        assert_eq!(book.chapters[0].title, "One");
        assert_eq!(book.chapters[1].title, "Two");
        let toc: Vec<_> = book
            .toc
            .iter()
            .map(|e| (e.title.as_str(), e.chapter, e.depth))
            .collect();
        assert_eq!(toc, [("One", 0, 0), ("Two", 1, 0), ("Two, later", 1, 1)]);
        assert!(book.chapters[0].chars > book.chapters[1].chars);
    }

    #[test]
    fn writes_chapters_as_simple_html() {
        let html = book().chapter(0).unwrap();
        assert!(
            html.starts_with(
                "<h1>Chapter\u{a0}One</h1><p>Some plain &amp; <em>bold</em> text.</p>"
            ),
            "{html}"
        );
        assert!(
            html.contains("<a href=\"heya-chapter:1\">Next</a>"),
            "{html}"
        );
        assert!(
            html.contains("<img src=\"data:image/png;base64,iVBORw==\" alt=\"A dot\">"),
            "{html}"
        );
        assert!(!html.contains("alert") && !html.contains("style"), "{html}");
        assert!(book().chapter(2).is_err());
    }

    #[test]
    fn encodes_base64_and_entities() {
        let mut out = String::new();
        base64(b"Man", &mut out);
        base64(b"Ma", &mut out);
        assert_eq!(out, "TWFuTWE=");
        assert_eq!(
            fix_entities("a&nbsp;b &amp; &#38; &bogus; & c"),
            "a\u{a0}b &amp; &#38;  &amp; c"
        );
    }
}
