//! What announces itself on the local network: Heya servers (`_heya._tcp`),
//! Chromecasts (`_googlecast._tcp`) and AirPlay receivers (`_airplay._tcp`).
use nsh_core::prelude::*;

/// A server that answered.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct NearbyServer {
    /// The name it announces, usually of its computer.
    pub name: String,
    /// Where it listens, such as `http://192.168.1.20:3070`.
    pub address: String,
}

/// A device that can play what a Heya server sends it.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct NearbyPlayer {
    /// `cast` for a Chromecast, or a television or speaker with one inside, and
    /// `airplay` for an AirPlay speaker or video receiver.
    pub kind: String,
    /// The device's own ID, which stays when its address changes.
    pub key: String,
    /// The name that its owner gave it.
    pub name: String,
    pub model: String,
    /// Its IPv4 address.
    pub address: String,
    pub port: u16,
    /// Whether it has a picture.
    pub video: bool,
}

/// Finds Heya servers and players on the local network.
#[module]
pub struct Nearby;

#[module]
impl Nearby {
    /// Whether this device can look for servers. False in the browser, and in
    /// a test, which must not ask the real network.
    pub fn available() -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        {
            !crate::video::in_test()
        }
        #[cfg(target_arch = "wasm32")]
        {
            false
        }
    }

    /// Looks for servers for about two seconds, sorted by name.
    pub async fn servers() -> Result<Vec<NearbyServer>, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            blocking(find::servers).await.map_err(|e| e.to_string())?
        }
        #[cfg(target_arch = "wasm32")]
        {
            Ok(Vec::new())
        }
    }

    /// Looks for Chromecasts and AirPlay receivers for about two seconds, sorted by name.
    pub async fn players() -> Result<Vec<NearbyPlayer>, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            blocking(find::players).await.map_err(|e| e.to_string())?
        }
        #[cfg(target_arch = "wasm32")]
        {
            Ok(Vec::new())
        }
    }
}

/// A device search stays open until the picker closes it.
#[class]
pub struct NearbyScan {
    #[cfg(not(target_arch = "wasm32"))]
    scan: Option<find::Scan>,
}

/// A complete copy of the discoveries seen up to this point.
#[derive(JsObject)]
pub struct NearbyUpdate {
    pub devices: Vec<NearbyPlayer>,
    pub ready: bool,
    pub denied: bool,
}

#[class]
impl NearbyScan {
    /// Start listening for casting announcements.
    pub fn new() -> Self {
        Self {
            #[cfg(not(target_arch = "wasm32"))]
            scan: Nearby::available().then(find::Scan::start),
        }
    }

    /// Wait for a change or for the first search to finish.
    pub async fn next(this: Instance<Self>) -> Option<NearbyUpdate> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let at = this.with(|own| own.scan.as_ref().map(find::Scan::receiver))?;
            blocking(move || at.lock().ok()?.recv().ok())
                .await
                .ok()
                .flatten()
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = this;
            None
        }
    }
}

impl Default for NearbyScan {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod find {
    use super::{NearbyPlayer, NearbyServer, NearbyUpdate};
    use mdns_sd::{ResolvedService, ServiceDaemon, ServiceEvent, instance_name_unescaped};
    use std::collections::BTreeMap;
    use std::net::Ipv4Addr;
    use std::sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, TrySendError},
    };
    use std::time::{Duration, Instant};

    const SERVICE: &str = "_heya._tcp.local.";
    const CAST: &str = "_googlecast._tcp.local.";
    const AIRPLAY: &str = "_airplay._tcp.local.";
    const PATIENCE: Duration = Duration::from_millis(2500);
    /// Anyone on the network can announce a server, so the list has an end.
    const MOST: usize = 20;

    pub fn servers() -> Result<Vec<NearbyServer>, String> {
        let mut servers = look(SERVICE, |service| {
            let ips = service.get_addresses_v4().into_iter().collect();
            describe(service.get_fullname(), ips, service.get_port())
        })?;
        servers.sort_by_key(|s| s.name.to_lowercase());
        Ok(servers)
    }

    fn read(service: &ResolvedService) -> Option<NearbyPlayer> {
        let ips = service.get_addresses_v4().into_iter().collect();
        let text = |key: &str| service.get_property_val_str(key).map(str::to_owned);
        let (full, port) = (service.get_fullname(), service.get_port());
        if full.ends_with(AIRPLAY) {
            speaker(full, ips, port, text)
        } else {
            player(ips, port, text)
        }
    }

    pub fn players() -> Result<Vec<NearbyPlayer>, String> {
        // Both at once, for somebody waits.
        let (cast, air, denied) = std::thread::scope(|scope| {
            let denied = scope.spawn(local_network_denied);
            let air = scope.spawn(|| look(AIRPLAY, read));
            (look(CAST, read), air.join(), denied.join().unwrap_or(false))
        });
        let air = air.ok().and_then(Result::ok).unwrap_or_default();
        if denied && cast.as_ref().map_or(true, Vec::is_empty) && air.is_empty() {
            return Err("local_network_denied".into());
        }
        let mut players = cast?;
        players.extend(air);
        players.sort_by_key(|p| p.name.to_lowercase());
        Ok(players)
    }

    pub(super) struct Scan {
        updates: Arc<Mutex<Receiver<NearbyUpdate>>>,
        closed: Arc<AtomicBool>,
    }

    impl Scan {
        pub(super) fn start() -> Self {
            let closed = Arc::new(AtomicBool::new(false));
            let (send, updates) = mpsc::sync_channel(2);
            let own = closed.clone();
            std::thread::spawn(move || {
                let permission = std::thread::spawn(local_network_denied);
                let daemon = ServiceDaemon::new().ok();
                let cast = daemon.as_ref().and_then(|d| d.browse(CAST).ok());
                let air = daemon.as_ref().and_then(|d| d.browse(AIRPLAY).ok());
                // Keep both browse subscriptions alive through their +1 and
                // +3 second queries. The picker can show earlier answers.
                let first = Instant::now() + Duration::from_secs(5);
                let mut permission = Some(permission);
                let mut denied = false;
                let mut ready = false;
                let mut changed = false;
                let mut found = BTreeMap::new();
                while !own.load(Ordering::Relaxed) {
                    let events = cast
                        .iter()
                        .flat_map(|source| source.try_iter())
                        .chain(air.iter().flat_map(|source| source.try_iter()));
                    for event in events.take(128) {
                        match event {
                            ServiceEvent::ServiceResolved(service) => {
                                let key = service.get_fullname();
                                if let Some(device) = read(&service)
                                    && (found.len() < MOST * 2 || found.contains_key(key))
                                    && found.get(key) != Some(&device)
                                {
                                    found.insert(key.to_owned(), device);
                                    changed = true;
                                }
                            }
                            ServiceEvent::ServiceRemoved(_, key) => {
                                changed |= found.remove(&key).is_some();
                            }
                            _ => {}
                        }
                    }
                    if !ready && Instant::now() >= first {
                        denied = permission
                            .take()
                            .is_some_and(|job| job.join().unwrap_or(false));
                        ready = true;
                        changed = true;
                    }
                    if changed {
                        let update = NearbyUpdate {
                            devices: found.values().cloned().collect(),
                            ready,
                            denied: denied && found.is_empty(),
                        };
                        match send.try_send(update) {
                            Ok(()) => changed = false,
                            Err(TrySendError::Full(_)) => {}
                            Err(TrySendError::Disconnected(_)) => break,
                        }
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                if let Some(daemon) = daemon {
                    let _ = daemon.shutdown();
                }
            });
            Self {
                updates: Arc::new(Mutex::new(updates)),
                closed,
            }
        }

        pub(super) fn receiver(&self) -> Arc<Mutex<Receiver<NearbyUpdate>>> {
            self.updates.clone()
        }
    }

    impl Drop for Scan {
        fn drop(&mut self) {
            self.closed.store(true, Ordering::Relaxed);
        }
    }

    #[cfg(target_os = "macos")]
    fn local_network_denied() -> bool {
        unsafe extern "C" {
            fn heya_local_network_denied() -> bool;
        }
        // The helper uses only a local Bonjour browse and owns the entire request.
        unsafe { heya_local_network_denied() }
    }

    #[cfg(not(target_os = "macos"))]
    fn local_network_denied() -> bool {
        false
    }

    fn look<T>(
        service: &str,
        read: impl Fn(&ResolvedService) -> Option<T>,
    ) -> Result<Vec<T>, String> {
        let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
        let found = browse(&daemon, service, read);
        let _ = daemon.shutdown();
        found
    }

    fn browse<T>(
        daemon: &ServiceDaemon,
        service: &str,
        read: impl Fn(&ResolvedService) -> Option<T>,
    ) -> Result<Vec<T>, String> {
        let events = daemon.browse(service).map_err(|e| e.to_string())?;
        let end = Instant::now() + PATIENCE;
        let mut found = BTreeMap::new();
        while let Ok(event) = events.recv_deadline(end) {
            match event {
                ServiceEvent::ServiceResolved(service) => {
                    let full = service.get_fullname();
                    if let Some(one) = read(&service)
                        && (found.len() < MOST || found.contains_key(full))
                    {
                        found.insert(full.to_owned(), one);
                    }
                }
                ServiceEvent::ServiceRemoved(_, full) => {
                    found.remove(&full);
                }
                _ => {}
            }
        }
        Ok(found.into_values().collect())
    }

    /// The address that others at home reach most likely.
    fn best(mut ips: Vec<Ipv4Addr>) -> Option<Ipv4Addr> {
        // The home router's usual range first, virtual networks later.
        ips.sort_by_key(|ip| {
            let rank = match ip.octets() {
                [192, 168, ..] => 0,
                [10, ..] => 1,
                [169, 254, ..] | [127, ..] => 3,
                _ => 2,
            };
            (rank, *ip)
        });
        ips.first().copied()
    }

    fn plain(text: &str) -> String {
        text.chars()
            .filter(|c| !c.is_control())
            .take(64)
            .collect::<String>()
            .trim()
            .to_owned()
    }

    /// A Chromecast says who it is in its text record: `id`, `fn` (its name),
    /// `md` (the model) and `ca`, whose first bit stands for a picture.
    pub(super) fn player(
        ips: Vec<Ipv4Addr>,
        port: u16,
        text: impl Fn(&str) -> Option<String>,
    ) -> Option<NearbyPlayer> {
        let read = |key: &str| text(key).map(|value| plain(&value)).unwrap_or_default();
        let (key, model) = (read("id"), read("md"));
        let name = Some(read("fn")).filter(|name| !name.is_empty());
        (!key.is_empty()).then_some(NearbyPlayer {
            kind: "cast".into(),
            name: name.unwrap_or_else(|| {
                if model.is_empty() {
                    "Chromecast".into()
                } else {
                    model.clone()
                }
            }),
            key,
            model,
            address: best(ips)?.to_string(),
            port,
            video: read("ca").parse::<u32>().is_ok_and(|bits| bits & 1 == 1),
        })
    }

    /// An AirPlay receiver says in its text record who it is (`deviceid`, `model`)
    /// and what it can (`features`: two numbers of 32 bits, the lower one
    /// first). Its name is the one that it announces.
    pub(super) fn speaker(
        full: &str,
        ips: Vec<Ipv4Addr>,
        port: u16,
        text: impl Fn(&str) -> Option<String>,
    ) -> Option<NearbyPlayer> {
        let read = |key: &str| text(key).map(|value| plain(&value)).unwrap_or_default();
        let number = |text: &str| u64::from_str_radix(text.trim().trim_start_matches("0x"), 16);
        let features = read("features");
        let (low, high) = features.split_once(',').unwrap_or((&features, "0"));
        let can = number(high).ok()? << 32 | number(low).ok()?;
        // Speakers that follow the server's clock can play songs. Receivers
        // with both video and HLS can fetch a film themselves.
        let audio = can >> 41 & 1 == 1 && can >> 48 & 1 == 1;
        let video = can & 0x11 == 0x11;
        let password = read("pw").to_ascii_lowercase();
        let closed = number(&read("flags")).unwrap_or(0) & 0x288 != 0
            || !matches!(password.as_str(), "" | "0" | "false");
        let key = read("deviceid");
        ((audio || video) && !closed && !key.is_empty()).then_some(NearbyPlayer {
            kind: "airplay".into(),
            key,
            name: plain(&instance_name_unescaped(full)),
            model: read("model"),
            address: best(ips)?.to_string(),
            port,
            video,
        })
    }

    pub(super) fn describe(full: &str, ips: Vec<Ipv4Addr>, port: u16) -> Option<NearbyServer> {
        let ip = best(ips)?;
        Some(NearbyServer {
            name: plain(&instance_name_unescaped(full)),
            address: format!("http://{ip}:{port}"),
        })
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::find::{describe, player, speaker};

    #[test]
    fn a_server_shows_its_name_and_its_address_on_the_home_network() {
        let ips = ["172.17.0.1", "169.254.3.4", "192.168.1.20"];
        let ips = ips.map(|ip| ip.parse().unwrap()).to_vec();
        let server = describe("Living\\.room._heya._tcp.local.", ips, 3070).unwrap();
        assert_eq!(server.name, "Living.room");
        assert_eq!(server.address, "http://192.168.1.20:3070");
        assert!(describe("x._heya._tcp.local.", vec![], 3070).is_none());
    }

    #[test]
    fn a_chromecast_says_its_name_and_whether_it_has_a_picture() {
        let ips = || vec!["192.168.1.9".parse().unwrap()];
        let with = |ca: &'static str| {
            player(ips(), 8009, move |key| {
                let value = match key {
                    "id" => "abc",
                    "fn" => "Den",
                    "md" => "Some TV",
                    "ca" => ca,
                    _ => return None,
                };
                Some(value.to_owned())
            })
        };
        let tv = with("264197").unwrap();
        assert_eq!(
            (tv.name.as_str(), tv.address.as_str()),
            ("Den", "192.168.1.9")
        );
        assert!(tv.video);
        assert!(!with("198660").unwrap().video);
        assert!(player(ips(), 8009, |_| None).is_none());
    }

    #[test]
    fn a_speaker_counts_when_it_takes_sound_from_anybody_at_home() {
        let with = |features: &'static str, flags: &'static str| {
            let ips = vec!["192.168.1.8".parse().unwrap()];
            speaker("Kitchen._airplay._tcp.local.", ips, 7000, move |key| {
                let value = match key {
                    "deviceid" => "AA:BB:CC:DD:EE:FF",
                    "model" => "A speaker",
                    "features" => features,
                    "flags" => flags,
                    _ => return None,
                };
                Some(value.to_owned())
            })
        };
        let found = with("0x445F8A00,0x1C340", "0x4").unwrap();
        assert_eq!(
            (found.kind.as_str(), found.name.as_str(), found.port),
            ("airplay", "Kitchen", 7000)
        );
        assert!(!found.video);
        assert!(with("0x445F8A00,0x1E", "0x4").is_none());
        assert!(with("0x445F8A00,0x1C340", "0x84").is_none());
        assert!(with("", "").is_none());
    }

    #[test]
    fn video_and_hls_can_play_a_film_without_an_audio_clock() {
        let with = |features: &str, password: &str| {
            let ips = vec!["192.168.1.9".parse().unwrap()];
            speaker("Screen._airplay._tcp.local.", ips, 7000, |key| {
                let value = match key {
                    "deviceid" => "AA:BB:CC:DD:EE:FF",
                    "features" => features,
                    "pw" => password,
                    _ => return None,
                };
                Some(value.to_owned())
            })
        };
        assert!(with("0x11", "false").unwrap().video);
        assert!(with("0x1", "false").is_none());
        assert!(with("0x11", "true").is_none());
    }
}
