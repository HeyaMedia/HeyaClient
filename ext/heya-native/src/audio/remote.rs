//! A seekable, bounded source for the Symphonia decoder. The server verifies
//! the session and file identity again for every range, including after seeks.
use std::{
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    sync::LazyLock,
    time::Duration,
};
use symphonia::core::io::MediaSource;

const WINDOW: u64 = 512 * 1024;
static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .max_redirects(0)
        .build()
        .into()
});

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
}

fn invalid() -> io::Error {
    io::Error::other("Heya could not read this audio stream")
}

impl Remote {
    pub fn open(url: &str) -> Result<Self, String> {
        let mut source = Self {
            url: url.into(),
            len: 0,
            pos: 0,
            start: 0,
            data: Vec::new(),
        };
        source.fill().map_err(|e| e.to_string())?;
        Ok(source)
    }

    fn fill(&mut self) -> io::Result<()> {
        let end = self.pos.saturating_add(WINDOW - 1);
        // Keep library errors private. HTTP diagnostics can include the ticket.
        let mut response = AGENT
            .get(&self.url)
            .header("Range", format!("bytes={}-{end}", self.pos))
            .header("Accept-Encoding", "identity")
            .call()
            .map_err(|_| invalid())?;
        if response.status() != 206 {
            return Err(invalid());
        }
        let range = response
            .headers()
            .get("Content-Range")
            .and_then(|v| v.to_str().ok())
            .ok_or_else(invalid)?;
        let (_, total) = range.split_once('/').ok_or_else(invalid)?;
        let len = total.parse::<u64>().map_err(|_| invalid())?;
        if len <= self.pos || (self.len != 0 && self.len != len) {
            return Err(invalid());
        }
        let last = end.min(len - 1);
        if range != format!("bytes {}-{last}/{len}", self.pos) {
            return Err(invalid());
        }
        let size = last - self.pos + 1;
        let mut data = Vec::with_capacity(size as usize);
        response
            .body_mut()
            .as_reader()
            .take(size + 1)
            .read_to_end(&mut data)
            .map_err(|_| invalid())?;
        if data.len() as u64 != size {
            return Err(invalid());
        }
        self.len = len;
        self.start = self.pos;
        self.data = data;
        Ok(())
    }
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
}
