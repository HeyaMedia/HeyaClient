//! The open store: the database, the folder of songs and the list of songs to
//! download. A file is `<cache>/media/<account>/<file>-<kbps>`, with `.part`
//! behind it until it is complete. The length of the part is the place where
//! its download goes on.
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, PoisonError},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use rusqlite::Connection;

use super::{
    StoredFile, StoredListen, StoredSong, StoredSpace,
    db::{self, Kept, Known},
    download::{self, Outcome},
};

const FIRST_PAUSE: Duration = Duration::from_secs(1);
const LONGEST_PAUSE: Duration = Duration::from_secs(30);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as i64)
}

/// The database and the folder of the songs. No download holds this lock.
struct Disk {
    db: Connection,
    media: PathBuf,
    account: i64,
}

impl Disk {
    fn path(&self, account: i64, file: &str, kbps: u32) -> PathBuf {
        self.media
            .join(account.to_string())
            .join(format!("{file}-{kbps}"))
    }

    fn delete(&self, kept: &Kept) {
        let path = self.path(kept.account, &kept.file, kept.kbps);
        let _ = fs::remove_file(part(&path));
        let _ = fs::remove_file(path);
        let _ = db::forget(&self.db, kept.account, &kept.file, kept.kbps);
    }

    /// Makes the rows and the files agree. The system may clear the folder.
    fn tidy(&self) -> rusqlite::Result<()> {
        let mut known = HashSet::new();
        for kept in db::oldest(&self.db)? {
            let path = self.path(kept.account, &kept.file, kept.kbps);
            let there = if kept.complete { path } else { part(&path) };
            let length = fs::metadata(&there).map(|meta| meta.len()).ok();
            if kept.complete && length != Some(kept.bytes) {
                self.delete(&kept);
            } else {
                known.insert(there);
            }
        }
        for folder in fs::read_dir(&self.media).into_iter().flatten().flatten() {
            for file in fs::read_dir(folder.path()).into_iter().flatten().flatten() {
                if !known.contains(&file.path()) {
                    let _ = fs::remove_file(file.path());
                }
            }
        }
        Ok(())
    }
}

pub(super) fn part(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".part");
    name.into()
}

type Key = (String, u32);
fn key(song: &StoredSong) -> Key {
    (song.file.clone(), song.kbps)
}

#[derive(Default)]
struct Jobs {
    /// Changes with the account. A download of an earlier one stops.
    session: u64,
    /// The address that downloads use. The account on disk is that of the address it signed in to.
    server: String,
    token: String,
    limit: u64,
    wanted: Vec<StoredSong>,
    /// The songs of `wanted` that need no more work.
    settled: HashSet<Key>,
    /// Grows when a paused download should try again.
    nudges: u64,
}

impl Jobs {
    fn next(&self) -> Option<&StoredSong> {
        if self.server.is_empty() || self.limit == 0 {
            return None;
        }
        self.wanted
            .iter()
            .find(|song| !self.settled.contains(&key(song)))
    }
}

#[derive(Default)]
pub(super) struct Store {
    disk: Mutex<Option<Disk>>,
    jobs: Mutex<Jobs>,
    changed: Condvar,
}

/// Only letters, digits and dashes: the name becomes part of a path.
fn plain(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

impl Store {
    fn open(
        &self,
        data: &Path,
        cache: &Path,
        server: String,
        username: String,
        token: String,
    ) -> Result<(), Box<dyn std::error::Error>> {
        self.close();
        let mut slot = lock(&self.disk);
        if slot.is_none() {
            let media = cache.join("media");
            fs::create_dir_all(data)?;
            fs::create_dir_all(&media)?;
            let file = data.join("client.db");
            let db = db::open(&file).or_else(|_| {
                // A damaged database costs only the stored songs.
                for end in ["", "-wal", "-shm"] {
                    let from = data.join(format!("client.db{end}"));
                    let _ = fs::rename(&from, data.join(format!("client.db{end}.broken")));
                }
                db::open(&file)
            })?;
            let disk = Disk {
                db,
                media,
                account: 0,
            };
            disk.tidy()?;
            *slot = Some(disk);
        }
        let disk = slot.as_mut().ok_or("no disk")?;
        disk.account = db::account(&disk.db, &server, &username)?;
        fs::create_dir_all(disk.media.join(disk.account.to_string()))?;
        drop(slot);
        let mut jobs = lock(&self.jobs);
        jobs.server = server;
        jobs.token = token;
        self.changed.notify_all();
        Ok(())
    }

    fn set_way(&self, address: String) {
        let mut jobs = lock(&self.jobs);
        if jobs.server.is_empty() || jobs.server == address {
            return;
        }
        jobs.server = address;
        jobs.nudges += 1;
        self.changed.notify_all();
    }

    fn close(&self) {
        let mut jobs = lock(&self.jobs);
        *jobs = Jobs {
            session: jobs.session + 1,
            limit: jobs.limit,
            ..Jobs::default()
        };
        self.changed.notify_all();
        drop(jobs);
        if let Some(disk) = lock(&self.disk).as_mut() {
            disk.account = 0;
        }
    }

    /// Runs `work` on the signed-in account's disk. A failure is no song.
    fn with<T: Default>(&self, work: impl FnOnce(&Disk) -> rusqlite::Result<T>) -> T {
        lock(&self.disk)
            .as_ref()
            .filter(|disk| disk.account != 0)
            .and_then(|disk| work(disk).ok())
            .unwrap_or_default()
    }

    fn sign_out(&self) {
        let account = self.with(|disk| Ok(disk.account));
        self.close();
        let slot = lock(&self.disk);
        if let Some(disk) = slot.as_ref().filter(|_| account != 0) {
            let _ = db::remove_account(&disk.db, account);
            let _ = fs::remove_dir_all(disk.media.join(account.to_string()));
        }
    }

    fn want(&self, songs: Vec<StoredSong>) {
        let mut jobs = lock(&self.jobs);
        jobs.wanted = songs
            .into_iter()
            .filter(|song| plain(&song.file) && song.size_bytes >= 1.0)
            .collect();
        jobs.settled.clear();
        jobs.nudges += 1;
        self.changed.notify_all();
    }

    fn change(&self, change: impl FnOnce(&mut Jobs)) {
        let mut jobs = lock(&self.jobs);
        change(&mut jobs);
        jobs.nudges += 1;
        self.changed.notify_all();
    }

    fn set_limit(&self, bytes: u64) {
        self.change(|jobs| {
            jobs.limit = bytes;
            jobs.settled.clear();
        });
        let wanted = lock(&self.jobs).wanted.iter().map(key).collect();
        self.with(|disk| make_room(disk, bytes, 0, &wanted));
    }

    fn find(&self, items: &[String]) -> Vec<StoredSong> {
        self.with(|disk| {
            let mut found = Vec::new();
            for item in items {
                let Some(mut song) = db::find(&disk.db, disk.account, item)? else {
                    continue;
                };
                let path = disk.path(disk.account, &song.file, song.kbps);
                if fs::metadata(&path).is_ok_and(|meta| meta.len() == song.size_bytes as u64) {
                    song.url = path.to_string_lossy().into_owned();
                    found.push(song);
                } else {
                    db::forget(&disk.db, disk.account, &song.file, song.kbps)?;
                }
            }
            Ok(found)
        })
    }

    fn file(&self, file: &str, kbps: u32) -> Option<StoredFile> {
        if !plain(file) {
            return None;
        }
        self.with(|disk| {
            let size = db::size(&disk.db, disk.account, file, kbps)?;
            Ok(Some(StoredFile {
                path: disk
                    .path(disk.account, file, kbps)
                    .to_string_lossy()
                    .into_owned(),
                size_bytes: size.unwrap_or(0) as f64,
            }))
        })
    }

    fn forget(&self, file: &str, kbps: u32) {
        self.with(|disk| {
            disk.delete(&Kept {
                account: disk.account,
                file: file.into(),
                kbps,
                bytes: 0,
                complete: false,
            });
            Ok(())
        });
    }

    fn clear(&self) {
        self.change(|jobs| {
            jobs.session += 1;
            jobs.wanted.clear();
        });
        if let Some(disk) = lock(&self.disk).as_ref() {
            for kept in db::oldest(&disk.db).unwrap_or_default() {
                disk.delete(&kept);
            }
        }
    }

    fn space(&self) -> StoredSpace {
        let slot = lock(&self.disk);
        let Some(disk) = slot.as_ref() else {
            return StoredSpace::default();
        };
        let mut space = StoredSpace::default();
        for kept in db::oldest(&disk.db).unwrap_or_default() {
            if kept.complete {
                space.songs += 1;
                space.bytes += kept.bytes as f64;
            } else {
                let path = part(&disk.path(kept.account, &kept.file, kept.kbps));
                space.bytes += fs::metadata(path).map_or(0, |meta| meta.len()) as f64;
            }
        }
        space
    }

    /// Downloads what is wanted, for as long as the app runs.
    fn work(&self) {
        let mut pause = FIRST_PAUSE;
        loop {
            let (song, session, nudges) = {
                let mut jobs = lock(&self.jobs);
                loop {
                    if let Some(song) = jobs.next() {
                        break (song.clone(), jobs.session, jobs.nudges);
                    }
                    jobs = self
                        .changed
                        .wait(jobs)
                        .unwrap_or_else(PoisonError::into_inner);
                }
            };
            let outcome = self.fetch(&song, session);
            let mut jobs = lock(&self.jobs);
            if jobs.session != session {
                continue;
            }
            match outcome {
                Outcome::Done | Outcome::Refused => {
                    jobs.settled.insert(key(&song));
                    pause = FIRST_PAUSE;
                }
                Outcome::Stopped => pause = FIRST_PAUSE,
                Outcome::Away => {
                    // A new list or a server that is back ends the pause.
                    let (_jobs, waited) = self
                        .changed
                        .wait_timeout_while(jobs, pause, |jobs| jobs.nudges == nudges)
                        .unwrap_or_else(PoisonError::into_inner);
                    pause = if waited.timed_out() {
                        (pause * 2).min(LONGEST_PAUSE)
                    } else {
                        FIRST_PAUSE
                    };
                }
            }
        }
    }

    fn fetch(&self, song: &StoredSong, session: u64) -> Outcome {
        let (server, token, limit, before) = {
            let jobs = lock(&self.jobs);
            let before: HashSet<Key> = jobs
                .wanted
                .iter()
                .map(key)
                .take_while(|other| *other != key(song))
                .chain([key(song)])
                .collect();
            (jobs.server.clone(), jobs.token.clone(), jobs.limit, before)
        };
        // A path of the server, or nothing: the token goes nowhere else.
        if !song.url.starts_with('/') || song.url.starts_with("//") {
            return Outcome::Refused;
        }
        let size = song.size_bytes as u64;
        let ready = {
            let slot = lock(&self.disk);
            let Some(disk) = slot.as_ref().filter(|disk| disk.account != 0) else {
                return Outcome::Stopped;
            };
            let path = disk.path(disk.account, &song.file, song.kbps);
            let known = db::put(&disk.db, disk.account, song, now());
            match known {
                Ok(Known::Complete) if fs::metadata(&path).is_ok_and(|m| m.len() == size) => {
                    return Outcome::Done;
                }
                Ok(Known::Started) => {}
                Ok(_) => {
                    let _ = fs::remove_file(&path);
                    let _ = fs::remove_file(part(&path));
                }
                Err(_) => return Outcome::Refused,
            }
            if make_room(disk, limit, size, &before) != Ok(true) || !space_left(&disk.media, size) {
                // It plays from the server, as without a store.
                self.drop_unstarted(disk, song);
                return Outcome::Refused;
            }
            (disk.account, path)
        };
        let (account, path) = ready;
        let outcome = download::run(
            &format!("{server}{}", song.url),
            &token,
            &song.version,
            &part(&path),
            size,
            || {
                let jobs = lock(&self.jobs);
                jobs.session == session && jobs.next().is_some_and(|next| key(next) == key(song))
            },
        );
        let slot = lock(&self.disk);
        let Some(disk) = slot.as_ref() else {
            return Outcome::Stopped;
        };
        match outcome {
            Outcome::Done if lock(&self.jobs).session == session => {
                let kept = fs::rename(part(&path), &path).is_ok()
                    && db::complete(&disk.db, account, &song.file, song.kbps, now()).is_ok();
                if kept {
                    Outcome::Done
                } else {
                    Outcome::Refused
                }
            }
            Outcome::Refused => {
                disk.delete(&Kept {
                    account,
                    file: song.file.clone(),
                    kbps: song.kbps,
                    bytes: 0,
                    complete: false,
                });
                Outcome::Refused
            }
            Outcome::Done => Outcome::Stopped,
            other => other,
        }
    }

    fn drop_unstarted(&self, disk: &Disk, song: &StoredSong) {
        disk.delete(&Kept {
            account: disk.account,
            file: song.file.clone(),
            kbps: song.kbps,
            bytes: 0,
            complete: false,
        });
    }
}

/// Deletes the songs played longest ago until `size` more bytes fit. The files
/// of `keep` stay. False when they alone leave too little room.
fn make_room(disk: &Disk, limit: u64, size: u64, keep: &HashSet<Key>) -> rusqlite::Result<bool> {
    let files = db::oldest(&disk.db)?;
    let mine = |kept: &Kept| {
        kept.account == disk.account && keep.contains(&(kept.file.clone(), kept.kbps))
    };
    // The song that is about to load has its row already.
    let mut total: u64 = files.iter().map(|kept| kept.bytes).sum();
    let fixed: u64 = files.iter().filter(|k| mine(k)).map(|k| k.bytes).sum();
    if size > 0 && fixed > limit {
        return Ok(false);
    }
    for kept in files.iter().filter(|kept| !mine(kept)) {
        if total <= limit {
            break;
        }
        disk.delete(kept);
        total -= kept.bytes;
    }
    Ok(total <= limit || size == 0)
}

/// Leaves the computer a gigabyte to work with.
#[cfg(unix)]
fn space_left(folder: &Path, size: u64) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(folder.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: `path` is a valid C string, and `stats` is written before it is read.
    let stats = unsafe {
        let mut stats = std::mem::zeroed::<libc::statvfs>();
        if libc::statvfs(path.as_ptr(), &mut stats) != 0 {
            return true;
        }
        stats
    };
    let free = (stats.f_bavail as u64).saturating_mul(stats.f_frsize as u64);
    free > size.saturating_add(1 << 30)
}

/// A full disk ends the download here.
#[cfg(not(unix))]
fn space_left(_: &Path, _: u64) -> bool {
    true
}

static STORE: LazyLock<Arc<Store>> = LazyLock::new(|| {
    let store = Arc::new(Store::default());
    let worker = store.clone();
    let _ = std::thread::Builder::new()
        .name("heya-songs".into())
        .spawn(move || worker.work());
    store
});

pub fn open(
    data: Option<PathBuf>,
    cache: Option<PathBuf>,
    server: String,
    username: String,
    token: String,
) -> bool {
    let (Some(data), Some(cache)) = (data, cache) else {
        return false;
    };
    // The error can name a path or an account, so it stays here.
    STORE.open(&data, &cache, server, username, token).is_ok()
}
pub fn set_way(address: String) {
    STORE.set_way(address);
}
pub fn close() {
    STORE.close();
}
pub fn sign_out() {
    STORE.sign_out();
}
pub fn set_limit(bytes: u64) {
    STORE.set_limit(bytes);
}
pub fn want(songs: Vec<StoredSong>) {
    STORE.want(songs);
}
pub fn retry() {
    STORE.change(|_| {});
}
pub fn find(items: &[String]) -> Vec<StoredSong> {
    STORE.find(items)
}
pub fn file(file: &str, kbps: u32) -> Option<StoredFile> {
    STORE.file(file, kbps)
}
pub fn used(file: &str) {
    STORE.with(|disk| db::used(&disk.db, disk.account, file, now()));
}
pub fn forget(file: &str, kbps: u32) {
    STORE.forget(file, kbps);
}
pub fn clear() {
    STORE.clear();
}
pub fn space() -> StoredSpace {
    STORE.space()
}
pub fn listen(play: &StoredListen) {
    STORE.with(|disk| db::listen(&disk.db, disk.account, play));
}
pub fn listens(limit: u32) -> Vec<StoredListen> {
    STORE.with(|disk| db::listens(&disk.db, disk.account, limit))
}
pub fn sent(plays: &[StoredListen]) {
    STORE.with(|disk| {
        for play in plays {
            db::sent(&disk.db, &play.id, play.observed_at)?;
        }
        Ok(())
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        sync::atomic::{AtomicBool, AtomicUsize, Ordering},
        time::Instant,
    };

    /// A server with one song of `bytes` at every address. It can go away.
    struct Server {
        url: String,
        away: Arc<AtomicBool>,
        requests: Arc<AtomicUsize>,
    }

    fn serve(bytes: Vec<u8>, version: &'static str) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let away = Arc::new(AtomicBool::new(false));
        let requests = Arc::new(AtomicUsize::new(0));
        let (gone, seen) = (away.clone(), requests.clone());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut range = (0, 0);
                let mut signed = false;
                for line in BufReader::new(stream.try_clone().unwrap()).lines() {
                    let line = line.unwrap_or_default().to_ascii_lowercase();
                    if let Some(value) = line.strip_prefix("range: bytes=") {
                        let (from, to) = value.split_once('-').unwrap();
                        range = (from.parse().unwrap(), to.parse::<usize>().unwrap());
                    }
                    signed |= line == "authorization: bearer secret";
                    if line.is_empty() {
                        break;
                    }
                }
                seen.fetch_add(1, Ordering::SeqCst);
                if gone.load(Ordering::SeqCst) {
                    let _ = stream.write_all(
                        b"HTTP/1.1 503 Away\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                    continue;
                }
                assert!(signed);
                let (from, to): (usize, usize) = range;
                let to = to.min(bytes.len() - 1);
                let head = format!(
                    "HTTP/1.1 206 Partial\r\nContent-Range: bytes {from}-{to}/{}\r\n\
                     Content-Length: {}\r\nETag: \"{version}\"\r\nConnection: close\r\n\r\n",
                    bytes.len(),
                    to - from + 1
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(&bytes[from..=to]);
            }
        });
        Server {
            url,
            away,
            requests,
        }
    }

    struct Rig {
        store: Arc<Store>,
        folder: PathBuf,
    }

    impl Drop for Rig {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.folder);
        }
    }

    impl Rig {
        fn new(name: &str, server: &str) -> Self {
            let folder =
                std::env::temp_dir().join(format!("heya-songs-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&folder);
            let store = Arc::new(Store::default());
            store.set_limit(1 << 20);
            let worker = store.clone();
            std::thread::spawn(move || worker.work());
            let rig = Rig { store, folder };
            rig.open(server);
            rig
        }

        fn open(&self, server: &str) {
            let (data, cache) = (self.folder.join("data"), self.folder.join("cache"));
            self.store
                .open(&data, &cache, server.into(), "ada".into(), "secret".into())
                .unwrap();
        }

        fn has(&self, file: &str) -> bool {
            !self.store.find(&[format!("song-{file}")]).is_empty()
        }

        fn wait(&self, done: impl Fn() -> bool) {
            let end = Instant::now() + Duration::from_secs(10);
            while !done() {
                assert!(Instant::now() < end, "it took too long");
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }

    fn song(file: &str, size: usize) -> StoredSong {
        StoredSong {
            url: format!("/v1/files/{file}/content"),
            ..StoredSong::sample(file, size as f64)
        }
    }

    #[test]
    fn wanted_songs_arrive_in_order_and_survive_a_new_start() {
        let bytes: Vec<u8> = (0..200_000u32).map(|n| (n % 251) as u8).collect();
        let server = serve(bytes.clone(), "v1");
        let rig = Rig::new("order", &server.url);
        rig.store
            .want(vec![song("one", bytes.len()), song("two", bytes.len())]);
        rig.wait(|| rig.has("one") && rig.has("two"));
        let found = rig.store.find(&["song-one".into()]);
        assert_eq!(fs::read(&found[0].url).unwrap(), bytes);
        assert_eq!(rig.store.space().songs, 2);

        // The system cleared one file while the app was closed.
        fs::remove_file(&found[0].url).unwrap();
        lock(&rig.store.disk).take();
        rig.open(&server.url);
        assert!(!rig.has("one"));
        assert!(rig.has("two"));
    }

    #[test]
    fn a_download_goes_on_when_the_server_is_back() {
        let server = serve(vec![7; 100_000], "v1");
        server.away.store(true, Ordering::SeqCst);
        let rig = Rig::new("away", &server.url);
        rig.store.want(vec![song("one", 100_000)]);
        rig.wait(|| server.requests.load(Ordering::SeqCst) > 0);
        assert!(!rig.has("one"));
        server.away.store(false, Ordering::SeqCst);
        rig.store.change(|_| {});
        rig.wait(|| rig.has("one"));
    }

    #[test]
    fn the_song_played_longest_ago_makes_room() {
        let server = serve(vec![1; 100_000], "v1");
        let rig = Rig::new("room", &server.url);
        rig.store.set_limit(250_000);
        for name in ["one", "two"] {
            rig.store.want(vec![song(name, 100_000)]);
            rig.wait(|| rig.has(name));
        }
        std::thread::sleep(Duration::from_millis(3));
        rig.store
            .with(|disk| db::used(&disk.db, disk.account, "one", now()));
        rig.store.want(vec![song("three", 100_000)]);
        rig.wait(|| rig.has("three"));
        assert!(rig.has("one"));
        assert!(!rig.has("two"));
        // Wanted songs that do not fit together: the first ones stay.
        rig.store.want(vec![
            song("one", 100_000),
            song("three", 100_000),
            song("four", 100_000),
        ]);
        rig.wait(|| lock(&rig.store.jobs).next().is_none());
        assert!(rig.has("one") && rig.has("three") && !rig.has("four"));
    }

    #[test]
    fn another_version_and_a_foreign_address_are_not_kept() {
        let server = serve(vec![1; 1000], "v2");
        let rig = Rig::new("version", &server.url);
        let foreign = StoredSong {
            url: "https://elsewhere.test/song".into(),
            ..song("two", 1000)
        };
        rig.store.want(vec![song("one", 1000), foreign]);
        rig.wait(|| lock(&rig.store.jobs).next().is_none());
        assert!(!rig.has("one") && !rig.has("two"));
        assert_eq!(server.requests.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn another_way_to_the_server_keeps_the_songs_of_the_account() {
        let typed = serve(vec![1; 1000], "v1");
        let way = serve(vec![1; 1000], "v1");
        let rig = Rig::new("way", &typed.url);
        rig.store.want(vec![song("one", 1000)]);
        rig.wait(|| rig.has("one"));
        rig.store.set_way(way.url.clone());
        assert!(rig.has("one"));
        rig.store.want(vec![song("one", 1000), song("two", 1000)]);
        rig.wait(|| rig.has("two"));
        let asked = |server: &Server| server.requests.load(Ordering::SeqCst);
        assert_eq!((asked(&typed), asked(&way)), (1, 1));
        // The next start opens the store with the address that somebody typed.
        rig.store.close();
        rig.open(&typed.url);
        assert!(rig.has("one") && rig.has("two"));
        // A closed store takes no address, and so no download starts.
        rig.store.close();
        rig.store.set_way(way.url.clone());
        assert!(lock(&rig.store.jobs).server.is_empty());
    }

    #[test]
    fn signing_out_deletes_the_songs() {
        let server = serve(vec![1; 1000], "v1");
        let rig = Rig::new("out", &server.url);
        rig.store.want(vec![song("one", 1000)]);
        rig.wait(|| rig.has("one"));
        let path = rig.store.find(&["song-one".into()])[0].url.clone();
        rig.store.sign_out();
        assert!(!Path::new(&path).exists());
        assert!(rig.store.find(&["song-one".into()]).is_empty());
        rig.open(&server.url);
        assert!(!rig.has("one"));
    }
}
