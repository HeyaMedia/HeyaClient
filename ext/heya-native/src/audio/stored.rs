//! A song that is on disk, or on its way there. Bytes that are not there yet
//! come from the server, as for a song that is not stored.
use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::PathBuf,
    sync::Arc,
};

use symphonia::core::io::MediaSource;

use super::remote::{Remote, Wait};

/// Where the store keeps a file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stored {
    /// Its place once complete. It has `.part` behind it before.
    pub path: PathBuf,
    /// 0 while only the server knows it.
    pub len: u64,
}

impl Stored {
    fn open(&self) -> Option<File> {
        let mut part = self.path.clone().into_os_string();
        part.push(".part");
        // The part gets its last name between the two looks at most once.
        File::open(&self.path)
            .or_else(|_| File::open(part))
            .or_else(|_| File::open(&self.path))
            .ok()
    }
}

pub struct Song {
    stored: Stored,
    /// Stays valid when the store renames or deletes the file.
    file: Option<File>,
    pos: u64,
    remote: Remote,
}

impl Song {
    pub fn open(mut stored: Stored, url: &str, wait: Arc<Wait>) -> Result<Self, String> {
        let remote = if stored.len == 0 {
            let remote = Remote::open(url, wait)?;
            stored.len = remote.byte_len().unwrap_or(0);
            remote
        } else {
            Remote::known(url, stored.len, wait)
        };
        Ok(Self {
            file: stored.open(),
            stored,
            pos: 0,
            remote,
        })
    }

    /// The bytes at the position that are on disk; 0 when they are not yet.
    fn local(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.file.is_none() {
            self.file = self.stored.open();
        }
        let Some(file) = &mut self.file else {
            return Ok(0);
        };
        let have = file.metadata()?.len().min(self.stored.len);
        if self.pos >= have {
            return Ok(0);
        }
        file.seek(SeekFrom::Start(self.pos))?;
        let count = buf.len().min((have - self.pos) as usize);
        file.read(&mut buf[..count])
    }
}

impl Read for Song {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.pos >= self.stored.len {
            return Ok(0);
        }
        let mut count = self.local(buf).unwrap_or(0);
        if count == 0 {
            self.remote.seek(SeekFrom::Start(self.pos))?;
            count = self.remote.read(buf)?;
        }
        self.pos += count as u64;
        Ok(count)
    }
}

impl Seek for Song {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let next = match from {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.pos.checked_add_signed(n),
            SeekFrom::End(n) => self.stored.len.checked_add_signed(n),
        };
        self.pos = next.ok_or(io::ErrorKind::InvalidInput)?;
        Ok(self.pos)
    }
}

impl MediaSource for Song {
    fn is_seekable(&self) -> bool {
        true
    }
    fn byte_len(&self) -> Option<u64> {
        Some(self.stored.len)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn it_reads_the_part_while_it_grows_and_after_its_last_name() {
        let dir = super::super::tests::Dir::new("stored");
        let path = dir.file("song-0");
        let part = dir.file("song-0.part");
        std::fs::write(&part, b"play").unwrap();
        let stored = Stored {
            path: path.clone(),
            len: 7,
        };
        // Nothing answers at this address, and the read does not wait.
        let mut song = Song::open(stored, "http://127.0.0.1:1/song", Arc::default()).unwrap();
        let mut buf = [0; 7];
        assert_eq!(song.read(&mut buf).unwrap(), 4);
        assert!(song.read(&mut buf).is_err());
        let mut more = std::fs::OpenOptions::new()
            .append(true)
            .open(&part)
            .unwrap();
        more.write_all(b"ing").unwrap();
        std::fs::rename(&part, &path).unwrap();
        assert_eq!(song.read(&mut buf).unwrap(), 3);
        assert_eq!(song.read(&mut buf).unwrap(), 0);
        song.rewind().unwrap();
        let mut all = String::new();
        song.read_to_string(&mut all).unwrap();
        assert_eq!(all, "playing");
    }
}
