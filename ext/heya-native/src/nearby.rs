//! Heya servers that announce themselves on the local network (`_heya._tcp`).
use nsh_core::prelude::*;

/// A server that answered.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct NearbyServer {
    /// The name it announces, usually of its computer.
    pub name: String,
    /// Where it listens, such as `http://192.168.1.20:3070`.
    pub address: String,
}

/// Finds Heya servers on the local network.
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
}

#[cfg(not(target_arch = "wasm32"))]
mod find {
    use super::NearbyServer;
    use mdns_sd::{ServiceDaemon, ServiceEvent, instance_name_unescaped};
    use std::collections::BTreeMap;
    use std::net::Ipv4Addr;
    use std::time::{Duration, Instant};

    const SERVICE: &str = "_heya._tcp.local.";
    const PATIENCE: Duration = Duration::from_millis(2500);
    /// Anyone on the network can announce a server, so the list has an end.
    const MOST: usize = 20;

    pub fn servers() -> Result<Vec<NearbyServer>, String> {
        let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
        let found = browse(&daemon);
        let _ = daemon.shutdown();
        found
    }

    fn browse(daemon: &ServiceDaemon) -> Result<Vec<NearbyServer>, String> {
        let events = daemon.browse(SERVICE).map_err(|e| e.to_string())?;
        let end = Instant::now() + PATIENCE;
        let mut found = BTreeMap::new();
        while let Ok(event) = events.recv_deadline(end) {
            match event {
                ServiceEvent::ServiceResolved(service) => {
                    let ips = service.get_addresses_v4().into_iter().collect();
                    let full = service.get_fullname();
                    if let Some(server) = describe(full, ips, service.get_port())
                        && (found.len() < MOST || found.contains_key(full))
                    {
                        found.insert(full.to_owned(), server);
                    }
                }
                ServiceEvent::ServiceRemoved(_, full) => {
                    found.remove(&full);
                }
                _ => {}
            }
        }
        let mut servers: Vec<_> = found.into_values().collect();
        servers.sort_by_key(|s| s.name.to_lowercase());
        Ok(servers)
    }

    pub(super) fn describe(full: &str, mut ips: Vec<Ipv4Addr>, port: u16) -> Option<NearbyServer> {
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
        let ip = ips.first()?;
        let name: String = instance_name_unescaped(full)
            .chars()
            .filter(|c| !c.is_control())
            .take(64)
            .collect();
        Some(NearbyServer {
            name,
            address: format!("http://{ip}:{port}"),
        })
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::find::describe;

    #[test]
    fn a_server_shows_its_name_and_its_address_on_the_home_network() {
        let ips = ["172.17.0.1", "169.254.3.4", "192.168.1.20"];
        let ips = ips.map(|ip| ip.parse().unwrap()).to_vec();
        let server = describe("Living\\.room._heya._tcp.local.", ips, 3070).unwrap();
        assert_eq!(server.name, "Living.room");
        assert_eq!(server.address, "http://192.168.1.20:3070");
        assert!(describe("x._heya._tcp.local.", vec![], 3070).is_none());
    }
}
