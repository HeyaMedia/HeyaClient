//! What plays, shown in the Discord app on this computer (Rich Presence).
//!
//! Discord listens on a local socket, a named pipe on Windows. Each message is
//! two little-endian 32-bit numbers, the kind and the length, and then JSON:
//! <https://docs.discord.com/developers/topics/rpc>. Without Discord nothing
//! happens, and nothing is reported.
use nsh_core::prelude::*;

/// What Discord shows.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DiscordActivity {
    /// "listening" or "watching".
    pub kind: String,
    /// The first line, such as the song.
    pub details: String,
    /// The second line, such as the artist.
    pub state: Option<String>,
    /// When it began and when it ends, in Unix seconds. The end alone counts down.
    pub start: Option<f64>,
    pub end: Option<f64>,
}

/// Shows what plays in the Discord app on this computer.
#[module]
pub struct Discord;

#[module]
impl Discord {
    /// Whether this platform can reach the Discord app.
    pub fn available() -> bool {
        cfg!(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux"
        ))
    }

    /// Shows `activity` under the name of the Discord application `client`,
    /// or takes it away.
    pub fn show(client: String, activity: Option<DiscordActivity>) {
        #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
        link::show(client, activity);
        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
        let _ = (client, activity);
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod link {
    use super::DiscordActivity;
    use crossbeam_channel::{Receiver, RecvTimeoutError, Sender, unbounded};
    use serde_json::{Value, json};
    use std::io::{self, Read, Write};
    use std::sync::OnceLock;
    use std::time::{Duration, Instant};

    const HANDSHAKE: u32 = 0;
    const FRAME: u32 = 1;
    const CLOSE: u32 = 2;
    const PING: u32 = 3;
    const PONG: u32 = 4;
    /// Discord takes five updates in twenty seconds.
    const PACE: Duration = Duration::from_secs(4);
    /// How long to leave a Discord alone that is not there.
    const AWAY: Duration = Duration::from_secs(20);
    /// Tells a Discord that was started anew what plays.
    const REMIND: Duration = Duration::from_secs(60);
    const LARGEST: u32 = 64 * 1024;

    type Wanted = (String, Option<DiscordActivity>);

    pub fn show(client: String, activity: Option<DiscordActivity>) {
        static WORKER: OnceLock<Sender<Wanted>> = OnceLock::new();
        let quiet = activity.is_none();
        let sender = match WORKER.get() {
            Some(sender) => sender,
            // Nothing was ever shown, so there is nothing to take away.
            None if quiet => return,
            None => WORKER.get_or_init(|| {
                let (sender, wanted) = unbounded();
                let _ = std::thread::Builder::new()
                    .name("heya-discord".into())
                    .spawn(move || work(&wanted));
                sender
            }),
        };
        let _ = sender.send((client, activity));
    }

    fn work(wanted: &Receiver<Wanted>) {
        let mut now: Option<Wanted> = None;
        let mut open: Option<(String, Box<dyn Stream>)> = None;
        // When the next message may go out, and whether one has to.
        let mut next = Instant::now();
        let mut due = false;
        loop {
            let wait = if due {
                next.saturating_duration_since(Instant::now())
            } else if now.as_ref().is_some_and(|(_, activity)| activity.is_some()) {
                REMIND
            } else {
                Duration::from_secs(3600)
            };
            match wanted.recv_timeout(wait) {
                Ok(fresh) => {
                    due |= now.as_ref() != Some(&fresh);
                    now = Some(fresh);
                    continue;
                }
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => {}
            }
            let Some((client, activity)) = &now else {
                continue;
            };
            due = false;
            next = Instant::now() + PACE;
            if open.as_ref().is_some_and(|(id, _)| id != client) {
                open = None;
            }
            if open.is_none() {
                // Discord forgets an app that has gone, so nothing has to be taken away.
                if activity.is_none() {
                    continue;
                }
                open = connect(client).map(|stream| (client.clone(), stream));
            }
            let sent = open
                .as_mut()
                .is_some_and(|(_, stream)| ask(stream.as_mut(), &message(activity)).is_ok());
            if !sent {
                open = None;
                due = activity.is_some();
                next = Instant::now() + AWAY;
            } else if activity.is_none() {
                open = None;
            }
        }
    }

    pub(super) trait Stream: Read + Write + Send {}
    impl<T: Read + Write + Send> Stream for T {}

    fn connect(client: &str) -> Option<Box<dyn Stream>> {
        for path in paths() {
            let Ok(mut stream) = dial(&path) else {
                continue;
            };
            let hello = json!({ "v": 1, "client_id": client });
            if write(stream.as_mut(), HANDSHAKE, &hello).is_ok()
                && read(stream.as_mut()).is_ok_and(|answer| answer["evt"] == "READY")
            {
                return Some(stream);
            }
        }
        None
    }

    #[cfg(unix)]
    fn paths() -> Vec<std::path::PathBuf> {
        use std::path::PathBuf;
        let mut folders: Vec<PathBuf> = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
            .iter()
            .filter_map(|name| std::env::var_os(name).map(PathBuf::from))
            .collect();
        folders.push("/tmp".into());
        folders.dedup();
        folders
            .iter()
            .flat_map(|folder| (0..10).map(move |n| folder.join(format!("discord-ipc-{n}"))))
            .filter(|path| path.exists())
            .collect()
    }
    #[cfg(unix)]
    fn dial(path: &std::path::Path) -> io::Result<Box<dyn Stream>> {
        let stream = std::os::unix::net::UnixStream::connect(path)?;
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        Ok(Box::new(stream))
    }

    #[cfg(windows)]
    fn paths() -> Vec<std::path::PathBuf> {
        (0..10)
            .map(|n| format!(r"\\?\pipe\discord-ipc-{n}").into())
            .collect()
    }
    #[cfg(windows)]
    fn dial(path: &std::path::Path) -> io::Result<Box<dyn Stream>> {
        let pipe = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)?;
        Ok(Box::new(pipe))
    }

    /// Sends a command and waits for its answer.
    pub(super) fn ask(stream: &mut dyn Stream, message: &Value) -> io::Result<()> {
        write(stream, FRAME, message)?;
        let answer = read(stream)?;
        if answer["evt"] == "ERROR" {
            return Err(io::Error::other("Discord refused the activity"));
        }
        Ok(())
    }

    fn write(stream: &mut dyn Stream, kind: u32, body: &Value) -> io::Result<()> {
        let body = body.to_string();
        let mut bytes = Vec::with_capacity(8 + body.len());
        bytes.extend(kind.to_le_bytes());
        bytes.extend((body.len() as u32).to_le_bytes());
        bytes.extend(body.as_bytes());
        stream.write_all(&bytes)?;
        stream.flush()
    }

    fn read(stream: &mut dyn Stream) -> io::Result<Value> {
        loop {
            let mut head = [0; 8];
            stream.read_exact(&mut head)?;
            let kind = u32::from_le_bytes(head[..4].try_into().unwrap());
            let length = u32::from_le_bytes(head[4..].try_into().unwrap());
            if length > LARGEST {
                return Err(io::Error::other("an answer without end"));
            }
            let mut body = vec![0; length as usize];
            stream.read_exact(&mut body)?;
            let value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            match kind {
                FRAME => return Ok(value),
                PING => write(stream, PONG, &value)?,
                CLOSE => return Err(io::ErrorKind::ConnectionAborted.into()),
                _ => {}
            }
        }
    }

    pub(super) fn message(activity: &Option<DiscordActivity>) -> Value {
        static NONCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let nonce = NONCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let shown = activity.as_ref().map(|a| {
            let mut shown = json!({
                "type": if a.kind == "watching" { 3 } else { 2 },
                "details": line(&a.details),
            });
            if let Some(state) = a.state.as_deref().filter(|s| !s.trim().is_empty()) {
                shown["state"] = line(state).into();
            }
            let mut times = serde_json::Map::new();
            for (name, time) in [("start", a.start), ("end", a.end)] {
                if let Some(time) = time.filter(|t| t.is_finite() && *t > 0.0) {
                    times.insert(name.into(), (time as u64).into());
                }
            }
            if !times.is_empty() {
                shown["timestamps"] = times.into();
            }
            shown
        });
        json!({
            "cmd": "SET_ACTIVITY",
            "args": { "pid": std::process::id(), "activity": shown },
            "nonce": nonce.to_string(),
        })
    }

    /// Discord refuses lines of one letter and long ones.
    fn line(text: &str) -> String {
        let mut line: String = text.trim().chars().take(120).collect();
        if line.chars().count() < 2 {
            line.push('\u{2800}');
        }
        line
    }
}

#[cfg(all(test, unix, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::{DiscordActivity, link};
    use std::io::{Read, Write};
    use std::os::unix::net::UnixStream;

    fn frame(stream: &mut UnixStream) -> (u32, serde_json::Value) {
        let mut head = [0; 8];
        stream.read_exact(&mut head).unwrap();
        let length = u32::from_le_bytes(head[4..].try_into().unwrap());
        let mut body = vec![0; length as usize];
        stream.read_exact(&mut body).unwrap();
        (
            u32::from_le_bytes(head[..4].try_into().unwrap()),
            serde_json::from_slice(&body).unwrap(),
        )
    }
    fn send(stream: &mut UnixStream, kind: u32, body: &str) {
        stream.write_all(&kind.to_le_bytes()).unwrap();
        stream
            .write_all(&(body.len() as u32).to_le_bytes())
            .unwrap();
        stream.write_all(body.as_bytes()).unwrap();
    }

    #[test]
    fn an_activity_goes_out_and_a_ping_is_answered_before_the_reply() {
        let (mut app, mut discord) = UnixStream::pair().unwrap();
        let there = std::thread::spawn(move || {
            let (kind, asked) = frame(&mut discord);
            assert_eq!(kind, 1);
            assert_eq!(asked["cmd"], "SET_ACTIVITY");
            assert_eq!(asked["args"]["activity"]["type"], 2);
            assert_eq!(asked["args"]["activity"]["details"], "Usseewa");
            assert_eq!(asked["args"]["activity"]["state"], "Ado");
            assert_eq!(asked["args"]["activity"]["timestamps"]["end"], 1200);
            send(&mut discord, 3, "{\"n\":1}");
            assert_eq!(frame(&mut discord), (4, serde_json::json!({ "n": 1 })));
            send(&mut discord, 1, "{\"cmd\":\"SET_ACTIVITY\",\"evt\":null}");
        });
        let song = DiscordActivity {
            kind: "listening".into(),
            details: "Usseewa".into(),
            state: Some("Ado".into()),
            start: Some(1000.4),
            end: Some(1200.9),
        };
        link::ask(&mut app, &link::message(&Some(song))).unwrap();
        there.join().unwrap();
    }

    #[test]
    fn short_and_long_lines_fit_and_nothing_takes_it_away() {
        let mut film = DiscordActivity {
            kind: "watching".into(),
            details: "M".into(),
            state: Some(" ".into()),
            start: None,
            end: None,
        };
        let shown = link::message(&Some(film.clone()))["args"]["activity"].clone();
        assert_eq!(shown["type"], 3);
        assert_eq!(shown["details"].as_str().unwrap().chars().count(), 2);
        assert!(shown.get("state").is_none() && shown.get("timestamps").is_none());
        film.details = "ü".repeat(500);
        let long = link::message(&Some(film))["args"]["activity"]["details"].clone();
        assert_eq!(long.as_str().unwrap().chars().count(), 120);
        assert!(link::message(&None)["args"]["activity"].is_null());
    }
}
