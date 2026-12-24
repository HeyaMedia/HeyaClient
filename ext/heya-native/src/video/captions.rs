//! The subtitles beside a converted stream. The server sends the styled track
//! with the fonts of the original file, or plain text. They are downloaded to a
//! folder of their own before libmpv opens them: the server's first answer can
//! take as long as reading the whole video, and libmpv would wait for it.
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        LazyLock,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

/// What the server sends at most (docs/playback.md).
const MAX_FONTS: usize = 64;
const MAX_FONT: u64 = 32 * 1024 * 1024;
const MAX_FONTS_TOTAL: u64 = 128 * 1024 * 1024;
const MAX_TEXT: u64 = 64 * 1024 * 1024;

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        // The first request for a track reads the whole video on the server.
        .timeout_recv_response(Some(Duration::from_secs(180)))
        .timeout_global(Some(Duration::from_secs(300)))
        // A ticket must not follow a redirect.
        .max_redirects(0)
        .build()
        .into()
});

/// Where the server has the subtitles. Every address carries a ticket.
#[derive(Debug, Clone, Default)]
pub struct Addresses {
    pub plain: Option<String>,
    pub styled: Option<String>,
    pub fonts: Option<String>,
}

/// Downloaded subtitles. The folder goes with this value.
#[derive(Debug)]
pub struct Files {
    folder: PathBuf,
    pub subtitles: PathBuf,
    /// The folder with the fonts that the subtitles name.
    pub fonts: Option<PathBuf>,
}

impl Drop for Files {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// Downloads the styled subtitles with their fonts, or else the plain ones.
/// `None` when neither arrives, or when `wanted` turns false.
pub fn fetch(from: &Addresses, wanted: impl Fn() -> bool) -> Option<Files> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let folder = std::env::temp_dir().join(format!(
        "heya-subtitles-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    fs::create_dir_all(&folder).ok()?;
    let mut files = Files {
        subtitles: folder.join("subtitles.vtt"),
        folder,
        fonts: None,
    };
    if let Some(styled) = &from.styled {
        let path = files.folder.join("subtitles.ass");
        if save(styled, &path, MAX_TEXT).is_some() {
            files.subtitles = path;
            // Without its fonts the text keeps its place, colors and movement.
            files.fonts = from
                .fonts
                .as_ref()
                .and_then(|list| fonts(list, &files.folder.join("fonts"), &wanted));
            return wanted().then_some(files);
        }
    }
    if !wanted() {
        return None;
    }
    save(from.plain.as_ref()?, &files.subtitles, MAX_TEXT)?;
    wanted().then_some(files)
}

fn fonts(list: &str, folder: &Path, wanted: impl Fn() -> bool) -> Option<PathBuf> {
    let origin = origin(list)?;
    let mut text = String::new();
    AGENT
        .get(list)
        .call()
        .ok()?
        .body_mut()
        .as_reader()
        .take(1024 * 1024)
        .read_to_string(&mut text)
        .ok()?;
    let list: serde_json::Value = serde_json::from_str(&text).ok()?;
    fs::create_dir_all(folder).ok()?;
    let mut left = MAX_FONTS_TOTAL;
    let mut found = false;
    for (at, font) in list.as_array()?.iter().take(MAX_FONTS).enumerate() {
        let text = |key: &str| font.get(key).and_then(serde_json::Value::as_str);
        let (Some(name), Some(url)) = (text("name"), text("url")) else {
            continue;
        };
        if !url.starts_with("/v1/") || !wanted() {
            continue;
        }
        // libass reads the names inside the fonts, so the file's own name can
        // stay out of the path.
        let kind = match name.rsplit('.').next().map(str::to_ascii_lowercase) {
            Some(kind) if matches!(kind.as_str(), "otf" | "ttc") => kind,
            _ => "ttf".into(),
        };
        let path = folder.join(format!("{at}.{kind}"));
        if let Some(size) = save(&format!("{origin}{url}"), &path, MAX_FONT.min(left)) {
            left -= size;
            found = true;
        }
    }
    found.then(|| folder.to_owned())
}

/// `http://host:port` of an address.
fn origin(url: &str) -> Option<&str> {
    let host = url.find("://")? + 3;
    Some(&url[..host + url[host..].find('/')?])
}

/// Saves an answer of at most `limit` bytes; its size.
fn save(url: &str, path: &Path, limit: u64) -> Option<u64> {
    let mut answer = AGENT.get(url).call().ok()?;
    if answer.status().as_u16() != 200 {
        return None;
    }
    let mut file = fs::File::create(path).ok()?;
    let mut body = answer.body_mut().as_reader().take(limit + 1);
    let size = std::io::copy(&mut body, &mut file)
        .ok()
        .filter(|size| (1..=limit).contains(size))
        .filter(|_| file.flush().is_ok());
    if size.is_none() {
        let _ = fs::remove_file(path);
    }
    size
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
    };

    /// Answers `answers.len()` requests by path; an unknown path gets a 404.
    fn serve(answers: Vec<(&'static str, &'static str)>, requests: usize) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming().take(requests) {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                let mut line = String::new();
                while reader.read_line(&mut line).unwrap() > 2 {
                    line.clear();
                }
                let path = first.split(' ').nth(1).unwrap();
                let (status, body) = answers
                    .iter()
                    .find(|(known, _)| *known == path)
                    .map_or(("404 Not Found", ""), |(_, body)| ("200 OK", *body));
                write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        address
    }

    #[test]
    fn styled_subtitles_arrive_with_their_fonts_and_leave_no_folder() {
        let server = serve(
            vec![
                ("/v1/a.ass?t", "[Script Info]"),
                (
                    "/v1/fonts.json?t",
                    r#"[{"name":"../Brush.OTF","url":"/v1/fonts/1?t"},{"name":"x.ttf","url":"http://elsewhere/2"}]"#,
                ),
                ("/v1/fonts/1?t", "font"),
            ],
            3,
        );
        let files = fetch(
            &Addresses {
                plain: None,
                styled: Some(format!("{server}/v1/a.ass?t")),
                fonts: Some(format!("{server}/v1/fonts.json?t")),
            },
            || true,
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(&files.subtitles).unwrap(),
            "[Script Info]"
        );
        let fonts: Vec<_> = fs::read_dir(files.fonts.as_ref().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(fonts, ["0.otf"]);
        let folder = files.folder.clone();
        drop(files);
        assert!(!folder.exists());
    }

    #[test]
    fn plain_text_replaces_a_styled_track_that_does_not_arrive() {
        let server = serve(vec![("/v1/a.vtt?t", "WEBVTT")], 2);
        let files = fetch(
            &Addresses {
                plain: Some(format!("{server}/v1/a.vtt?t")),
                styled: Some(format!("{server}/v1/a.ass?t")),
                fonts: None,
            },
            || true,
        )
        .unwrap();
        assert_eq!(fs::read_to_string(&files.subtitles).unwrap(), "WEBVTT");
        assert!(files.fonts.is_none());
    }
}
