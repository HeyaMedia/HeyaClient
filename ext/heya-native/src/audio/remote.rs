//! A seekable, bounded source for the Symphonia decoder. The server verifies
//! the session and file identity again for every range, including after seeks.
//!
//! A server that does not answer is no failure: the read waits and asks again,
//! until its [`Wait`] ends.
use std::{
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    sync::{
        Arc, LazyLock, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use crossbeam_channel::{RecvTimeoutError, bounded};
use symphonia::core::io::MediaSource;

const WINDOW: u64 = 512 * 1024;
/// The pause before the second request, doubled up to the longest one.
const FIRST_PAUSE: Duration = Duration::from_millis(250);
const LONGEST_PAUSE: Duration = Duration::from_secs(4);
/// How long one request may take. The first bytes can come from a disk that is busy.
const FIRST_READ: Duration = Duration::from_secs(90);
const LATER_READ: Duration = Duration::from_secs(10);
/// How often a waiting read looks whether it is still wanted.
const TICK: Duration = Duration::from_millis(10);
/// A server that answers with an error of its own gets this many requests, about
/// half a minute. One that is away gets them until the listener moves on.
const BROKEN_TRIES: u32 = 10;

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .http_status_as_error(false)
        .max_redirects(0)
        .max_redirects_will_error(false)
        .build()
        .into()
});

type Unwanted = Box<dyn Fn() -> bool + Send>;

/// How long the reads of one stream wait for the server. By default they do not:
/// the first failure is final.
#[derive(Default)]
pub struct Wait {
    unwanted: Mutex<Option<Unwanted>>,
    lost: AtomicBool,
}

impl Wait {
    /// Waits for the server until `unwanted` is true.
    pub fn until(unwanted: impl Fn() -> bool + Send + 'static) -> Arc<Self> {
        let wait = Self::default();
        wait.set(unwanted);
        Arc::new(wait)
    }

    /// Another reason to stop waiting, once the stream has a new owner.
    pub fn set(&self, unwanted: impl Fn() -> bool + Send + 'static) {
        *self.unwanted.lock().unwrap_or_else(PoisonError::into_inner) = Some(Box::new(unwanted));
    }

    /// A read gave up, so what the demuxer reports next is not the file's end.
    pub fn lost(&self) -> bool {
        self.lost.load(Ordering::Acquire)
    }

    pub(super) fn restart(&self) {
        self.lost.store(false, Ordering::Release);
    }

    /// `None`: this stream does not wait.
    fn unwanted(&self) -> Option<bool> {
        self.unwanted
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .as_ref()
            .map(|unwanted| unwanted())
    }

    /// Pauses between two requests; false when the stream is no longer wanted.
    fn pause(&self, pause: Duration) -> bool {
        let end = Instant::now() + pause;
        while Instant::now() < end {
            if self.unwanted() != Some(false) {
                return false;
            }
            std::thread::sleep(TICK);
        }
        self.unwanted() == Some(false)
    }
}

/// Why a request brought nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Failure {
    /// No answer, or one that says to come back.
    Away,
    /// The server failed on this request.
    Broken,
    /// The answer will not change: no access, no such file, another file.
    Final,
}

fn failure(status: u16) -> Failure {
    match status {
        408 | 425 | 429 | 502..=504 => Failure::Away,
        500..=599 => Failure::Broken,
        _ => Failure::Final,
    }
}

pub fn url(path: &Path) -> Option<&str> {
    path.to_str()
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
}

pub struct Remote {
    url: String,
    len: u64,
    pos: u64,
    start: u64,
    data: Vec<u8>,
    wait: Arc<Wait>,
}

fn invalid() -> io::Error {
    io::Error::other("Heya could not read this audio stream")
}

impl Remote {
    pub fn open(url: &str, wait: Arc<Wait>) -> Result<Self, String> {
        let mut source = Self::known(url, 0, wait);
        source.fill().map_err(|e| e.to_string())?;
        Ok(source)
    }

    /// A source of known length that asks for nothing before its first read.
    pub fn known(url: &str, len: u64, wait: Arc<Wait>) -> Self {
        Self {
            url: url.into(),
            len,
            pos: 0,
            start: 0,
            data: Vec::new(),
            wait,
        }
    }

    /// Loads the piece at the position, waiting for a server that is away.
    fn fill(&mut self) -> io::Result<()> {
        let mut pause = FIRST_PAUSE;
        let mut broken = 0;
        loop {
            let failure = match self.request() {
                Ok((len, data)) => {
                    self.len = len;
                    self.start = self.pos;
                    self.data = data;
                    return Ok(());
                }
                Err(failure) => failure,
            };
            broken += u32::from(failure == Failure::Broken);
            if failure == Failure::Final || broken >= BROKEN_TRIES || !self.wait.pause(pause) {
                self.wait.lost.store(true, Ordering::Release);
                return Err(invalid());
            }
            pause = (pause * 2).min(LONGEST_PAUSE);
        }
    }

    /// Asks on a thread of its own when the listener can move on meanwhile: a
    /// server that is away can hold a request for seconds.
    fn request(&self) -> Result<(u64, Vec<u8>), Failure> {
        let within = if self.data.is_empty() {
            FIRST_READ
        } else {
            LATER_READ
        };
        match self.wait.unwanted() {
            None => return fetch(&self.url, self.pos, self.len, within),
            Some(true) => return Err(Failure::Final),
            Some(false) => {}
        }
        let (tx, rx) = bounded(1);
        let (url, pos, len) = (self.url.clone(), self.pos, self.len);
        std::thread::Builder::new()
            .name("heya-audio-read".into())
            .spawn(move || {
                let _ = tx.send(fetch(&url, pos, len, within));
            })
            .map_err(|_| Failure::Away)?;
        loop {
            match rx.recv_timeout(TICK) {
                Ok(result) => return result,
                Err(RecvTimeoutError::Disconnected) => return Err(Failure::Away),
                Err(RecvTimeoutError::Timeout) if self.wait.unwanted() == Some(false) => {}
                Err(RecvTimeoutError::Timeout) => return Err(Failure::Final),
            }
        }
    }
}

/// One range request from `pos` on: the file's length and the bytes that arrived.
/// `known` is the length so far, 0 before the first answer.
fn fetch(url: &str, pos: u64, known: u64, within: Duration) -> Result<(u64, Vec<u8>), Failure> {
    let end = pos.saturating_add(WINDOW - 1);
    // Keep library errors private. HTTP diagnostics can include the ticket.
    let mut response = AGENT
        .get(url)
        .config()
        .timeout_global(Some(within))
        .build()
        .header("Range", format!("bytes={pos}-{end}"))
        .header("Accept-Encoding", "identity")
        .call()
        .map_err(|error| match error {
            ureq::Error::BadUri(_) | ureq::Error::Http(_) => Failure::Final,
            _ => Failure::Away,
        })?;
    if response.status() != 206 {
        return Err(failure(response.status().as_u16()));
    }
    let range = response
        .headers()
        .get("Content-Range")
        .and_then(|v| v.to_str().ok())
        .ok_or(Failure::Final)?;
    let (_, total) = range.split_once('/').ok_or(Failure::Final)?;
    let len = total.parse::<u64>().map_err(|_| Failure::Final)?;
    if len <= pos || (known != 0 && known != len) {
        return Err(Failure::Final);
    }
    let last = end.min(len - 1);
    if range != format!("bytes {pos}-{last}/{len}") {
        return Err(Failure::Final);
    }
    let size = last - pos + 1;
    let mut data = Vec::with_capacity(size as usize);
    let read = response
        .body_mut()
        .as_reader()
        .take(size + 1)
        .read_to_end(&mut data);
    if data.len() as u64 > size {
        return Err(Failure::Final);
    }
    // A connection that broke off still brought its first bytes. The next read
    // asks for the rest, so a slow connection gets on too.
    if data.is_empty() || (read.is_err() && data.len() < 1024) {
        return Err(Failure::Away);
    }
    Ok((len, data))
}

impl Read for Remote {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.len || buf.is_empty() {
            return Ok(0);
        }
        if self.pos < self.start || self.pos - self.start >= self.data.len() as u64 {
            // A trailer probe should not evict the opening half megabyte.
            if self.start == 0 && self.len - self.pos <= 128 {
                let mut tail = Self {
                    url: self.url.clone(),
                    len: self.len,
                    pos: self.pos,
                    start: self.pos,
                    data: Vec::new(),
                    wait: self.wait.clone(),
                };
                tail.fill()?;
                let count = buf.len().min(tail.data.len());
                buf[..count].copy_from_slice(&tail.data[..count]);
                self.pos += count as u64;
                return Ok(count);
            }
            self.fill()?;
        }
        let offset = (self.pos - self.start) as usize;
        let count = buf.len().min(self.data.len() - offset);
        buf[..count].copy_from_slice(&self.data[offset..offset + count]);
        self.pos += count as u64;
        Ok(count)
    }
}
impl Seek for Remote {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        self.pos = match from {
            SeekFrom::Start(n) => n,
            SeekFrom::Current(n) => self.pos.checked_add_signed(n).ok_or_else(invalid)?,
            SeekFrom::End(n) => self.len.checked_add_signed(n).ok_or_else(invalid)?,
        };
        Ok(self.pos)
    }
}
impl MediaSource for Remote {
    fn is_seekable(&self) -> bool {
        true
    }
    fn byte_len(&self) -> Option<u64> {
        Some(self.len)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seeks_inside_window_and_rejects_negative_positions() {
        let mut f = Remote {
            url: String::new(),
            len: 7,
            pos: 0,
            start: 0,
            data: b"playing".to_vec(),
            wait: Arc::default(),
        };
        f.seek(SeekFrom::End(-3)).unwrap();
        let mut tail = String::new();
        f.read_to_string(&mut tail).unwrap();
        assert_eq!(tail, "ing");
        assert!(f.seek(SeekFrom::Current(-8)).is_err());
        assert_eq!(f.stream_position().unwrap(), 7);
        assert!(url(Path::new("https://example.test/stream")).is_some());
        assert!(url(Path::new("/local/track.flac")).is_none());
    }

    #[test]
    fn only_a_server_that_can_come_back_is_worth_waiting_for() {
        for status in [401, 403, 404, 409, 416, 200, 302] {
            assert_eq!(failure(status), Failure::Final, "{status}");
        }
        for status in [429, 502, 503, 504] {
            assert_eq!(failure(status), Failure::Away, "{status}");
        }
        assert_eq!(failure(500), Failure::Broken);
    }
}
