//! What an AAC encoder adds around a song. An MP4 file says in its edit list,
//! or in the iTunSMPB tag, where the song itself lies. Symphonia reads both but
//! plays everything, which leaves a short gap between the songs of an album.

use std::io::{self, Read, Seek, SeekFrom};

/// The song inside the decoded sound, in frames of the file's own rate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Song {
    /// Frames before it.
    pub delay: u32,
    /// Its length, when the file states one.
    pub frames: Option<u64>,
}

/// No encoder adds more than this: a larger start is a cut that somebody made
/// on purpose, and other players may not follow it.
pub const MOST: u64 = 8192;

/// The edit of the first sound track, if it only leaves out filler.
pub fn read(source: &mut (impl Read + Seek)) -> Option<Song> {
    let found = file(source).ok().flatten();
    source.rewind().ok()?;
    found
}

/// `iTunSMPB`: hexadecimal words, of which the second is the delay, the third
/// the padding and the fourth the length of the song.
pub fn tag(value: &str) -> Option<Song> {
    let mut words = value.split_ascii_whitespace().skip(1);
    let mut next = || u64::from_str_radix(words.next()?, 16).ok();
    let (delay, _, frames) = (next()?, next()?, next()?);
    song(delay, Some(frames).filter(|n| *n > 0))
}

fn song(delay: u64, frames: Option<u64>) -> Option<Song> {
    (delay <= MOST).then_some(Song {
        delay: delay as u32,
        frames,
    })
}

struct Atom {
    name: [u8; 4],
    start: u64,
    end: u64,
}

/// The atom at `at`, which ends no later than `end`.
fn atom(source: &mut (impl Read + Seek), at: u64, end: u64) -> io::Result<Option<Atom>> {
    if at + 8 > end {
        return Ok(None);
    }
    let mut head = [0; 8];
    source.seek(SeekFrom::Start(at))?;
    source.read_exact(&mut head)?;
    let name = [head[4], head[5], head[6], head[7]];
    let mut start = at + 8;
    let size = match u32::from_be_bytes([head[0], head[1], head[2], head[3]]) {
        0 => end - at,
        1 => {
            let mut long = [0; 8];
            source.read_exact(&mut long)?;
            start += 8;
            u64::from_be_bytes(long)
        }
        size => u64::from(size),
    };
    let stop = at.saturating_add(size);
    Ok((start <= stop && stop <= end).then_some(Atom {
        name,
        start,
        end: stop,
    }))
}

/// The first atom of this name inside `within`.
fn find(
    source: &mut (impl Read + Seek),
    within: &Atom,
    name: &[u8; 4],
) -> io::Result<Option<Atom>> {
    let mut at = within.start;
    while let Some(found) = atom(source, at, within.end)? {
        if found.name == *name {
            return Ok(Some(found));
        }
        at = found.end;
    }
    Ok(None)
}

fn bytes(source: &mut (impl Read + Seek), of: &Atom, most: usize) -> io::Result<Vec<u8>> {
    let mut data = vec![0; ((of.end - of.start) as usize).min(most)];
    source.seek(SeekFrom::Start(of.start))?;
    source.read_exact(&mut data)?;
    Ok(data)
}

fn number(data: &[u8], at: usize, wide: bool) -> Option<u64> {
    if wide {
        Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?))
    } else {
        Some(u64::from(u32::from_be_bytes(
            data.get(at..at + 4)?.try_into().ok()?,
        )))
    }
}

/// `mvhd` and `mdhd` both state their units a second after two dates.
fn units(data: &[u8]) -> Option<u64> {
    let wide = *data.first()? == 1;
    number(data, if wide { 20 } else { 12 }, false).filter(|n| *n > 0)
}

fn file(source: &mut (impl Read + Seek)) -> io::Result<Option<Song>> {
    let end = source.seek(SeekFrom::End(0))?;
    let whole = Atom {
        name: *b"file",
        start: 0,
        end,
    };
    if !atom(source, 0, end)?.is_some_and(|first| first.name == *b"ftyp") {
        return Ok(None);
    }
    let Some(movie) = find(source, &whole, b"moov")? else {
        return Ok(None);
    };
    let Some(header) = find(source, &movie, b"mvhd")? else {
        return Ok(None);
    };
    let movie_units = units(&bytes(source, &header, 32)?);
    let mut at = movie.start;
    while let Some(track) = atom(source, at, movie.end)? {
        at = track.end;
        if track.name != *b"trak" {
            continue;
        }
        let Some(media) = find(source, &track, b"mdia")? else {
            continue;
        };
        let Some(kind) = find(source, &media, b"hdlr")? else {
            continue;
        };
        if bytes(source, &kind, 12)?.get(8..12) != Some(b"soun") {
            continue;
        }
        let Some(header) = find(source, &media, b"mdhd")? else {
            return Ok(None);
        };
        let track_units = units(&bytes(source, &header, 32)?);
        let Some(edits) = find(source, &track, b"edts")? else {
            return Ok(None);
        };
        let Some(list) = find(source, &edits, b"elst")? else {
            return Ok(None);
        };
        let list = bytes(source, &list, 256)?;
        return Ok(movie_units
            .zip(track_units)
            .and_then(|(movie, track)| edit(&list, movie, track)));
    }
    Ok(None)
}

/// One edit from the start of the song. Several are a montage: play it all.
fn edit(list: &[u8], movie_units: u64, track_units: u64) -> Option<Song> {
    let wide = *list.first()? == 1;
    if number(list, 4, false)? != 1 {
        return None;
    }
    let length = number(list, 8, wide)?;
    let from = number(list, if wide { 16 } else { 12 }, wide)?;
    let frames = (u128::from(length) * u128::from(track_units)).div_ceil(movie_units.into());
    song(from, u64::try_from(frames).ok().filter(|n| *n > 0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn atom(name: &[u8; 4], inside: &[u8]) -> Vec<u8> {
        let mut out = (inside.len() as u32 + 8).to_be_bytes().to_vec();
        out.extend(name);
        out.extend(inside);
        out
    }

    fn header(units: u32) -> Vec<u8> {
        let mut out = vec![0; 12];
        out.extend(units.to_be_bytes());
        out.extend([0; 8]);
        out
    }

    fn list(edits: &[(u32, u32)]) -> Vec<u8> {
        let mut out = vec![0; 4];
        out.extend((edits.len() as u32).to_be_bytes());
        for (length, from) in edits {
            out.extend(length.to_be_bytes());
            out.extend(from.to_be_bytes());
            out.extend([0, 1, 0, 0]);
        }
        out
    }

    fn track(kind: &[u8; 4], edits: Option<&[(u32, u32)]>) -> Vec<u8> {
        let mut handler = vec![0; 8];
        handler.extend(kind);
        let mut inside = Vec::new();
        if let Some(edits) = edits {
            inside.extend(atom(b"edts", &atom(b"elst", &list(edits))));
        }
        let media = [atom(b"mdhd", &header(44100)), atom(b"hdlr", &handler)].concat();
        inside.extend(atom(b"mdia", &media));
        atom(b"trak", &inside)
    }

    fn song_of(tracks: &[Vec<u8>]) -> Option<Song> {
        let mut movie = atom(b"mvhd", &header(1000));
        movie.extend(tracks.concat());
        let file = [
            atom(b"ftyp", b"M4A \0\0\0\0"),
            atom(b"free", &[]),
            atom(b"moov", &movie),
            atom(b"mdat", &[0; 64]),
        ]
        .concat();
        let mut source = Cursor::new(file);
        let found = read(&mut source);
        assert_eq!(source.position(), 0);
        found
    }

    #[test]
    fn an_edit_list_says_where_the_song_lies() {
        // Values of a real file: 5,858 packets hold 5,998,592 frames.
        let edit = Some(&[(136_006, 715)][..]);
        let song = Some(Song {
            delay: 715,
            frames: Some(5_997_865),
        });
        assert_eq!(song_of(&[track(b"soun", edit)]), song);
        assert_eq!(
            song_of(&[track(b"vide", Some(&[(9, 9)])), track(b"soun", edit)]),
            song
        );
    }

    #[test]
    fn files_without_one_simple_edit_play_whole() {
        assert_eq!(song_of(&[track(b"soun", None)]), None);
        assert_eq!(
            song_of(&[track(b"soun", Some(&[(1000, 0), (1000, 88_200)]))]),
            None
        );
        // Somebody cut the first ten seconds off.
        assert_eq!(song_of(&[track(b"soun", Some(&[(1000, 441_000)]))]), None);
        assert_eq!(read(&mut Cursor::new(b"fLaC\0\0\0\x22".to_vec())), None);
        assert_eq!(read(&mut Cursor::new(Vec::new())), None);
    }

    #[test]
    fn the_itunes_tag_says_the_same() {
        let value = " 00000000 00000840 000001CA 00000000003F31F6 00000000 00000000";
        assert_eq!(
            tag(value),
            Some(Song {
                delay: 2112,
                frames: Some(4_141_558),
            })
        );
        assert_eq!(tag("00000000 zz"), None);
    }
}
