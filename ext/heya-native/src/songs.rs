//! Songs on this device's disk, so that music plays on when the server is
//! away. The app names the songs it wants in order, the playing one first. A
//! thread downloads them one after another, and the songs that were played
//! longest ago make room.
//!
//! ```tsx
//! SongStore.open(server, username, token);
//! SongStore.want(songs);            // the playing song, then the next ones
//! SongStore.find([itemId]);         // the ones that can play from disk
//! ```
//!
//! The database also keeps the plays that the server does not know yet.
use nsh_core::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
mod db;
#[cfg(not(target_arch = "wasm32"))]
mod download;
#[cfg_attr(target_arch = "wasm32", path = "songs/none.rs")]
mod store;

/// A song file: what to download, or what is on disk.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct StoredSong {
    /// The song's ID on the server.
    pub item: String,
    /// The file's ID on the server.
    pub file: String,
    /// The bitrate of a smaller copy; 0 is the original.
    pub kbps: u32,
    /// Changes when the server has another file.
    pub version: String,
    pub size_bytes: f64,
    /// Where to download it, or its path on disk.
    pub url: String,
    pub duration_ms: f64,
    pub delay_samples: Option<u32>,
    pub padding_samples: Option<u32>,
    pub audible_start_ms: Option<u32>,
    pub audible_end_ms: Option<u32>,
    pub track_gain_db: Option<f64>,
    pub track_peak: Option<f64>,
    pub album_gain_db: Option<f64>,
    pub album_peak: Option<f64>,
    pub measured_lufs: Option<f64>,
    pub measured_peak_db: Option<f64>,
}

#[cfg(test)]
impl StoredSong {
    fn sample(file: &str, size_bytes: f64) -> Self {
        Self {
            item: format!("song-{file}"),
            file: file.into(),
            version: "v1".into(),
            size_bytes,
            duration_ms: 1000.0,
            track_gain_db: Some(-7.5),
            ..Self::default()
        }
    }
}

/// A play that the server may not know yet. Times are Unix time in milliseconds.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct StoredListen {
    /// A UUIDv7. Sending it twice counts once.
    pub id: String,
    pub item: String,
    pub file: String,
    pub started_at: f64,
    pub observed_at: f64,
    pub position_ms: f64,
    pub listened_ms: f64,
    pub finished: bool,
}

/// A file for the audio engine, also while it downloads.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct StoredFile {
    pub path: String,
    pub size_bytes: f64,
}

/// How much of the disk the songs take.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct StoredSpace {
    pub songs: u32,
    pub bytes: f64,
}

/// The songs on disk. Without a disk, as on the web, it keeps nothing.
#[module]
pub struct SongStore;

#[module]
impl SongStore {
    /// Opens the store for an account. False when this device cannot keep songs.
    pub fn open(server: String, username: String, token: String) -> bool {
        store::open(
            nsh_core::data_dir(),
            nsh_core::cache_dir(),
            server,
            username,
            token,
        )
    }

    /// Downloads from this address of the same server from now on. The songs stay with the
    /// address that `open` named. `open` and `close` end it.
    pub fn set_way(address: String) {
        store::set_way(address);
    }

    /// Stops the downloads and leaves the songs on disk.
    pub fn close() {
        store::close();
    }

    /// Deletes the account's songs and its plays that were not sent, and closes the store.
    pub fn sign_out() {
        store::sign_out();
    }

    /// The most bytes that songs may take. 0 keeps none.
    pub fn set_limit(bytes: f64) {
        store::set_limit(bytes.max(0.0) as u64);
    }

    /// The songs to have on disk, the most important first. These stay until the next call.
    pub fn want(songs: Vec<StoredSong>) {
        store::want(songs);
    }

    /// Tries the downloads again at once: the server is back.
    pub fn retry() {
        store::retry();
    }

    /// The songs of `items` that are complete on disk.
    pub fn find(items: Vec<String>) -> Vec<StoredSong> {
        store::find(&items)
    }

    /// The place of a file for the audio engine, also before it is there: the size
    /// is 0 until the file was asked for. Null without a disk.
    pub fn file(file: String, kbps: u32) -> Option<StoredFile> {
        store::file(&file, kbps)
    }

    /// A song started to play, so its file is the last to go.
    pub fn used(file: String) {
        store::used(&file);
    }

    /// Deletes one file, such as a damaged one.
    pub fn forget(file: String, kbps: u32) {
        store::forget(&file, kbps);
    }

    /// Deletes all songs of all accounts.
    pub fn clear() {
        store::clear();
    }

    /// How much of the disk the account's songs take.
    pub fn space() -> StoredSpace {
        store::space()
    }

    /// Keeps the newest state of a play.
    pub fn listen(play: StoredListen) {
        store::listen(&play);
    }

    /// The plays to send, the oldest first.
    pub fn listens(limit: u32) -> Vec<StoredListen> {
        store::listens(limit)
    }

    /// Deletes plays that the server has, unless they went on meanwhile.
    pub fn sent(plays: Vec<StoredListen>) {
        store::sent(&plays);
    }
}
