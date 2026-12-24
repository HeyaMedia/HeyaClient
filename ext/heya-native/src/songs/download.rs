//! One download, in pieces. Each piece goes to the end of the part on disk, so
//! a download that stopped goes on where it was.
use std::{
    fs::OpenOptions,
    io::{Read, Write},
    path::Path,
    sync::LazyLock,
    time::Duration,
};

const PIECE: u64 = 2 * 1024 * 1024;

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(15)))
        .timeout_global(Some(Duration::from_secs(60)))
        .http_status_as_error(false)
        // The account's token must not follow a redirect.
        .max_redirects(0)
        .max_redirects_will_error(false)
        .build()
        .into()
});

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Done,
    /// Another song comes first now, or the account changed.
    Stopped,
    /// The server does not answer. Try again later.
    Away,
    /// No access, another version of the file, or no room on the disk.
    Refused,
}

/// Downloads `url` into `part` while `wanted` is true.
pub fn run(
    url: &str,
    token: &str,
    version: &str,
    part: &Path,
    size: u64,
    wanted: impl Fn() -> bool,
) -> Outcome {
    let Ok(mut file) = OpenOptions::new().create(true).append(true).open(part) else {
        return Outcome::Refused;
    };
    let Ok(meta) = file.metadata() else {
        return Outcome::Refused;
    };
    let mut have = meta.len();
    if have > size {
        if file.set_len(0).is_err() {
            return Outcome::Refused;
        }
        have = 0;
    }
    let tag = format!("\"{version}\"");
    let mut buffer = vec![0; 64 * 1024];
    while have < size {
        if !wanted() {
            return Outcome::Stopped;
        }
        let last = (have + PIECE).min(size) - 1;
        // Errors of the library can name the address, so they stay here.
        let mut response = match AGENT
            .get(url)
            .header("Authorization", format!("Bearer {token}"))
            .header("Range", format!("bytes={have}-{last}"))
            .header("If-Range", &tag)
            .header("Accept-Encoding", "identity")
            .call()
        {
            Ok(response) => response,
            Err(ureq::Error::BadUri(_) | ureq::Error::Http(_)) => return Outcome::Refused,
            Err(_) => return Outcome::Away,
        };
        match response.status().as_u16() {
            206 => {}
            408 | 425 | 429 | 500..=599 => return Outcome::Away,
            _ => return Outcome::Refused,
        }
        let says = |name: &str| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
        };
        if says("Content-Range") != Some(&format!("bytes {have}-{last}/{size}"))
            || says("ETag").is_some_and(|other| other != tag)
        {
            return Outcome::Refused;
        }
        let mut body = response.body_mut().as_reader().take(last - have + 1);
        loop {
            match body.read(&mut buffer) {
                Ok(0) => break,
                Ok(count) => {
                    if file.write_all(&buffer[..count]).is_err() {
                        return Outcome::Refused;
                    }
                    have += count as u64;
                }
                Err(_) => return Outcome::Away,
            }
            if !wanted() {
                return Outcome::Stopped;
            }
        }
        if have <= last {
            return Outcome::Away;
        }
    }
    if file.sync_all().is_err() {
        return Outcome::Refused;
    }
    Outcome::Done
}
