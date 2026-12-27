//! Some FLAC rips carry an ID3v1 footer. Present only the encoded stream
//! to the frame parser so the footer cannot invalidate the final frame.
//! Do this for local files and HTTP ranges, without changing either source.

use super::filler;
use std::io::{self, Read, Seek, SeekFrom};
use symphonia::core::io::{MediaSource, MediaSourceStream};

const FOOTER: u64 = 128;

/// The stream, and where the song lies in it when an MP4 file says so.
pub(super) fn stream<T: MediaSource + 'static>(
    mut source: T,
) -> Result<(MediaSourceStream<'static>, Option<filler::Song>), String> {
    let len = source.byte_len().unwrap_or(0);
    // Symphonia caches the length at probe time. Keep that length stable
    // through all subsequent reads and seeks, including seeks from EOF.
    let tagged = if len > FOOTER && has_flac_header(&mut source, len).unwrap_or(false) {
        let mut marker = [0; 3];
        source
            .seek(SeekFrom::Start(len - FOOTER))
            .and_then(|_| source.read_exact(&mut marker))
            .map_err(|_| "Cannot read FLAC trailer")?;
        marker == *b"TAG"
    } else {
        false
    };
    source.rewind().map_err(|_| "Cannot rewind audio source")?;
    let song = filler::read(&mut source);
    let input: Box<dyn MediaSource> = if tagged {
        Box::new(Flac {
            source,
            len: len - FOOTER,
            pos: 0,
        })
    } else {
        Box::new(source)
    };
    Ok((MediaSourceStream::new(input, Default::default()), song))
}

fn has_flac_header(input: &mut impl MediaSource, len: u64) -> io::Result<bool> {
    let mut head = [0; 10];
    input.read_exact(&mut head)?;
    if head.starts_with(b"ID3") && head[6..].iter().all(|b| *b < 128) {
        let size = head[6..].iter().fold(0u64, |n, b| n * 128 + u64::from(*b));
        let offset = 10 + size + if head[5] & 0x10 != 0 { 10 } else { 0 };
        if offset + 4 > len {
            return Ok(false);
        }
        input.seek(SeekFrom::Start(offset))?;
        input.read_exact(&mut head[..4])?;
    }
    Ok(head.starts_with(b"fLaC"))
}

struct Flac<T> {
    source: T,
    len: u64,
    pos: u64,
}

impl<T: MediaSource> Read for Flac<T> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.pos >= self.len {
            return Ok(0);
        }
        let take = (buf.len() as u64).min(self.len.saturating_sub(self.pos)) as usize;
        let n = self.source.read(&mut buf[..take])?;
        self.pos += n as u64;
        Ok(n)
    }
}

impl<T: MediaSource> Seek for Flac<T> {
    fn seek(&mut self, from: SeekFrom) -> io::Result<u64> {
        let next = match from {
            SeekFrom::End(n) => SeekFrom::Start(
                self.len
                    .checked_add_signed(n)
                    .ok_or(io::ErrorKind::InvalidInput)?,
            ),
            other => other,
        };
        self.pos = self.source.seek(next)?;
        Ok(self.pos)
    }
}

impl<T: MediaSource> MediaSource for Flac<T> {
    fn is_seekable(&self) -> bool {
        self.source.is_seekable()
    }
    fn byte_len(&self) -> Option<u64> {
        Some(self.len)
    }
}
