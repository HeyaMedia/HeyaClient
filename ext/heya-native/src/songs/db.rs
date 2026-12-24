//! The client's database: which songs are on disk, and the plays that the
//! server does not know yet. The schema is `001_songs.sql`.
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, Result, Row, params};

use super::{StoredListen, StoredSong};

/// One file for each version; `user_version` says how many were applied.
const MIGRATIONS: [&str; 1] = [include_str!("001_songs.sql")];

pub fn open(path: &Path) -> Result<Connection> {
    prepare(Connection::open(path)?)
}

pub(super) fn prepare(mut db: Connection) -> Result<Connection> {
    db.pragma_update(None, "journal_mode", "WAL")?;
    db.pragma_update(None, "synchronous", "NORMAL")?;
    db.pragma_update(None, "foreign_keys", true)?;
    let applied: u32 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    for (version, sql) in (1u32..).zip(MIGRATIONS).skip(applied as usize) {
        let change = db.transaction()?;
        change.execute_batch(sql)?;
        change.pragma_update(None, "user_version", version)?;
        change.commit()?;
    }
    Ok(db)
}

pub fn account(db: &Connection, server: &str, username: &str) -> Result<i64> {
    db.execute(
        "INSERT INTO accounts (server_url, username) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
        [server, username],
    )?;
    db.query_row(
        "SELECT id FROM accounts WHERE server_url = ?1 AND username = ?2",
        [server, username],
        |row| row.get(0),
    )
}

/// Removes an account with its songs and its plays that were not sent.
pub fn remove_account(db: &Connection, account: i64) -> Result<()> {
    db.execute("DELETE FROM accounts WHERE id = ?1", [account])?;
    Ok(())
}

const SONG: &str = "item_key, file_key, kbps, version_key, size_bytes, duration_ms, \
    delay_samples, padding_samples, audible_start_ms, audible_end_ms, track_gain_db, \
    track_peak, album_gain_db, album_peak, measured_lufs, measured_peak_db";

fn song(row: &Row) -> Result<StoredSong> {
    Ok(StoredSong {
        item: row.get(0)?,
        file: row.get(1)?,
        kbps: row.get(2)?,
        version: row.get(3)?,
        size_bytes: row.get::<_, i64>(4)? as f64,
        url: String::new(),
        duration_ms: row.get::<_, i64>(5)? as f64,
        delay_samples: row.get(6)?,
        padding_samples: row.get(7)?,
        audible_start_ms: row.get(8)?,
        audible_end_ms: row.get(9)?,
        track_gain_db: row.get(10)?,
        track_peak: row.get(11)?,
        album_gain_db: row.get(12)?,
        album_peak: row.get(13)?,
        measured_lufs: row.get(14)?,
        measured_peak_db: row.get(15)?,
    })
}

/// What the database knows about a file before its download.
#[derive(Debug, PartialEq, Eq)]
pub enum Known {
    /// It is new, or the server has another version: what is on disk is useless.
    New,
    /// The part on disk belongs to this version.
    Started,
    Complete,
}

/// Notes a song that is about to be downloaded, with its newest facts.
pub fn put(db: &Connection, account: i64, song: &StoredSong, now: i64) -> Result<Known> {
    let before: Option<(String, i64, bool)> = db
        .query_row(
            "SELECT version_key, size_bytes, completed_at IS NOT NULL FROM audio_files
             WHERE account_id = ?1 AND file_key = ?2 AND kbps = ?3",
            params![account, song.file, song.kbps],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let size = song.size_bytes as i64;
    let known = match before {
        Some((version, bytes, complete)) if version == song.version && bytes == size => {
            if complete {
                Known::Complete
            } else {
                Known::Started
            }
        }
        _ => Known::New,
    };
    db.execute(
        "INSERT INTO audio_files (account_id, used_at, item_key, file_key, kbps, version_key,
             size_bytes, duration_ms, delay_samples, padding_samples, audible_start_ms,
             audible_end_ms, track_gain_db, track_peak, album_gain_db, album_peak,
             measured_lufs, measured_peak_db)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
         ON CONFLICT (account_id, file_key, kbps) DO UPDATE SET
             completed_at = CASE WHEN ?19 THEN completed_at END,
             item_key = excluded.item_key, version_key = excluded.version_key,
             size_bytes = excluded.size_bytes, duration_ms = excluded.duration_ms,
             delay_samples = excluded.delay_samples, padding_samples = excluded.padding_samples,
             audible_start_ms = excluded.audible_start_ms,
             audible_end_ms = excluded.audible_end_ms, track_gain_db = excluded.track_gain_db,
             track_peak = excluded.track_peak, album_gain_db = excluded.album_gain_db,
             album_peak = excluded.album_peak, measured_lufs = excluded.measured_lufs,
             measured_peak_db = excluded.measured_peak_db",
        params![
            account,
            now,
            song.item,
            song.file,
            song.kbps,
            song.version,
            size,
            song.duration_ms.max(0.0) as i64,
            song.delay_samples,
            song.padding_samples,
            song.audible_start_ms,
            song.audible_end_ms,
            song.track_gain_db,
            song.track_peak,
            song.album_gain_db,
            song.album_peak,
            song.measured_lufs,
            song.measured_peak_db,
            known == Known::Complete,
        ],
    )?;
    Ok(known)
}

pub fn complete(db: &Connection, account: i64, file: &str, kbps: u32, now: i64) -> Result<()> {
    db.execute(
        "UPDATE audio_files SET completed_at = ?4
         WHERE account_id = ?1 AND file_key = ?2 AND kbps = ?3",
        params![account, file, kbps, now],
    )?;
    Ok(())
}

/// A song that plays now is the last to go.
pub fn used(db: &Connection, account: i64, file: &str, now: i64) -> Result<()> {
    db.execute(
        "UPDATE audio_files SET used_at = ?3 WHERE account_id = ?1 AND file_key = ?2",
        params![account, file, now],
    )?;
    Ok(())
}

pub fn forget(db: &Connection, account: i64, file: &str, kbps: u32) -> Result<()> {
    db.execute(
        "DELETE FROM audio_files WHERE account_id = ?1 AND file_key = ?2 AND kbps = ?3",
        params![account, file, kbps],
    )?;
    Ok(())
}

/// The complete file of a song that was played or added last.
pub fn find(db: &Connection, account: i64, item: &str) -> Result<Option<StoredSong>> {
    db.prepare_cached(&format!(
        "SELECT {SONG} FROM audio_files
         WHERE account_id = ?1 AND item_key = ?2 AND completed_at IS NOT NULL
         ORDER BY used_at DESC LIMIT 1"
    ))?
    .query_row(params![account, item], song)
    .optional()
}

/// The size of a file on disk, also while it downloads.
pub fn size(db: &Connection, account: i64, file: &str, kbps: u32) -> Result<Option<i64>> {
    db.query_row(
        "SELECT size_bytes FROM audio_files
         WHERE account_id = ?1 AND file_key = ?2 AND kbps = ?3",
        params![account, file, kbps],
        |row| row.get(0),
    )
    .optional()
}

/// A file on disk, of any account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Kept {
    pub account: i64,
    pub file: String,
    pub kbps: u32,
    pub bytes: u64,
    pub complete: bool,
}

/// Every file, the ones played longest ago first.
pub fn oldest(db: &Connection) -> Result<Vec<Kept>> {
    db.prepare_cached(
        "SELECT account_id, file_key, kbps, size_bytes, completed_at IS NOT NULL
         FROM audio_files ORDER BY used_at, id",
    )?
    .query_map([], |row| {
        Ok(Kept {
            account: row.get(0)?,
            file: row.get(1)?,
            kbps: row.get(2)?,
            bytes: row.get::<_, i64>(3)? as u64,
            complete: row.get(4)?,
        })
    })?
    .collect()
}

/// Keeps the newest state of a play. Its ID stays the same while it plays.
pub fn listen(db: &Connection, account: i64, play: &StoredListen) -> Result<()> {
    db.execute(
        "INSERT INTO listens (id, account_id, item_key, file_key, started_at, observed_at,
             position_ms, listened_ms, finished)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (id) DO UPDATE SET observed_at = excluded.observed_at,
             position_ms = excluded.position_ms, listened_ms = excluded.listened_ms,
             finished = max(finished, excluded.finished)
         WHERE excluded.observed_at >= listens.observed_at",
        params![
            play.id,
            account,
            play.item,
            play.file,
            play.started_at as i64,
            play.observed_at.max(play.started_at) as i64,
            play.position_ms.max(0.0) as i64,
            play.listened_ms.max(0.0) as i64,
            play.finished,
        ],
    )?;
    Ok(())
}

pub fn listens(db: &Connection, account: i64, limit: u32) -> Result<Vec<StoredListen>> {
    db.prepare_cached(
        "SELECT id, item_key, file_key, started_at, observed_at, position_ms, listened_ms, finished
         FROM listens WHERE account_id = ?1 ORDER BY observed_at LIMIT ?2",
    )?
    .query_map(params![account, limit], |row| {
        Ok(StoredListen {
            id: row.get(0)?,
            item: row.get(1)?,
            file: row.get(2)?,
            started_at: row.get::<_, i64>(3)? as f64,
            observed_at: row.get::<_, i64>(4)? as f64,
            position_ms: row.get::<_, i64>(5)? as f64,
            listened_ms: row.get::<_, i64>(6)? as f64,
            finished: row.get(7)?,
        })
    })?
    .collect()
}

/// Deletes a play that the server has. One that went on meanwhile stays.
pub fn sent(db: &Connection, id: &str, observed_at: f64) -> Result<()> {
    db.execute(
        "DELETE FROM listens WHERE id = ?1 AND observed_at <= ?2",
        params![id, observed_at as i64],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> (Connection, i64) {
        let db = prepare(Connection::open_in_memory().unwrap()).unwrap();
        let id = account(&db, "https://heya.test", "ada").unwrap();
        (db, id)
    }

    #[test]
    fn a_song_is_found_once_complete_and_starts_over_with_a_new_version() {
        let (db, id) = base();
        let mut one = StoredSong::sample("one", 100.0);
        assert_eq!(put(&db, id, &one, 1).unwrap(), Known::New);
        assert_eq!(put(&db, id, &one, 2).unwrap(), Known::Started);
        assert!(find(&db, id, "song-one").unwrap().is_none());
        complete(&db, id, "one", 0, 3).unwrap();
        assert_eq!(put(&db, id, &one, 4).unwrap(), Known::Complete);
        assert_eq!(find(&db, id, "song-one").unwrap().unwrap(), one);
        one.version = "v2".into();
        assert_eq!(put(&db, id, &one, 5).unwrap(), Known::New);
        assert!(find(&db, id, "song-one").unwrap().is_none());
    }

    #[test]
    fn files_go_by_when_they_were_played() {
        let (db, id) = base();
        for (at, name) in ["a", "b", "c"].iter().enumerate() {
            put(&db, id, &StoredSong::sample(name, 1.0), at as i64).unwrap();
        }
        used(&db, id, "a", 9).unwrap();
        let order: Vec<_> = oldest(&db).unwrap().into_iter().map(|k| k.file).collect();
        assert_eq!(order, ["b", "c", "a"]);
    }

    #[test]
    fn a_play_stays_until_its_last_state_was_sent_and_goes_with_its_account() {
        let (db, id) = base();
        let mut play = StoredListen {
            id: "p".into(),
            item: "song-one".into(),
            file: "one".into(),
            started_at: 10.0,
            observed_at: 20.0,
            position_ms: 10.0,
            listened_ms: 10.0,
            finished: false,
        };
        listen(&db, id, &play).unwrap();
        play.observed_at = 30.0;
        play.finished = true;
        listen(&db, id, &play).unwrap();
        sent(&db, "p", 20.0).unwrap();
        assert_eq!(listens(&db, id, 10).unwrap(), [play]);
        remove_account(&db, id).unwrap();
        let next = account(&db, "https://heya.test", "ada").unwrap();
        assert_ne!(next, id);
        assert!(listens(&db, next, 10).unwrap().is_empty());
    }
}
