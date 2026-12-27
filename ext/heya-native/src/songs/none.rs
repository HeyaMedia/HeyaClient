//! The web has no disk for songs.
use std::path::PathBuf;

use super::{StoredFile, StoredListen, StoredSong, StoredSpace};

pub fn open(_: Option<PathBuf>, _: Option<PathBuf>, _: String, _: String, _: String) -> bool {
    false
}
pub fn set_way(_: String) {}
pub fn close() {}
pub fn sign_out() {}
pub fn set_limit(_: u64) {}
pub fn want(_: Vec<StoredSong>) {}
pub fn retry() {}
pub fn find(_: &[String]) -> Vec<StoredSong> {
    Vec::new()
}
pub fn file(_: &str, _: u32) -> Option<StoredFile> {
    None
}
pub fn used(_: &str) {}
pub fn forget(_: &str, _: u32) {}
pub fn clear() {}
pub fn space() -> StoredSpace {
    StoredSpace::default()
}
pub fn listen(_: &StoredListen) {}
pub fn listens(_: u32) -> Vec<StoredListen> {
    Vec::new()
}
pub fn sent(_: &[StoredListen]) {}
