//! Whether an address belongs to the server that this app knows: the check of
//! its signature, and whether the players accept the address's certificate.
use nsh_core::prelude::*;

/// Checks an address of a server before the app uses it. False in the browser.
#[module]
pub struct ServerProof;

#[module]
impl ServerProof {
    /// Whether `signature` over `text` is by the Ed25519 `key`. Both are Base64.
    pub fn verify(key: String, text: String, signature: String) -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        {
            check::signed(&key, text.as_bytes(), &signature)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (key, text, signature);
            false
        }
    }

    /// Whether the music player and the downloads can use this https address. They trust
    /// other certificates than the pages do. The question carries no token.
    pub async fn reaches(url: String) -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        {
            blocking(move || url.starts_with("https://") && check::answers(&url))
                .await
                .unwrap_or(false)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = url;
            false
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod check {
    use std::time::Duration;

    use base64::{Engine, prelude::BASE64_STANDARD};
    use ring::signature::{ED25519, UnparsedPublicKey};

    pub fn signed(key: &str, text: &[u8], signature: &str) -> bool {
        let (Ok(key), Ok(signature)) = (
            BASE64_STANDARD.decode(key),
            BASE64_STANDARD.decode(signature),
        ) else {
            return false;
        };
        UnparsedPublicKey::new(&ED25519, key)
            .verify(text, &signature)
            .is_ok()
    }

    /// Whether anything answers there, whatever it says. The proof tells who it is.
    pub fn answers(url: &str) -> bool {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(5)))
            .http_status_as_error(false)
            .max_redirects(0)
            .max_redirects_will_error(false)
            .build()
            .into();
        agent.get(format!("{url}/health/live")).call().is_ok()
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::{
            io::{BufRead, BufReader, Write},
            net::TcpListener,
        };

        /// Key, text and signature of RFC 8032, section 7.1, tests 1 to 3.
        const VECTORS: [(&str, &[u8], &str); 3] = [
            (
                "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
                b"",
                "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
            ),
            (
                "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
                b"\x72",
                "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
            ),
            (
                "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
                b"\xaf\x82",
                "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
            ),
        ];

        fn bytes(hex: &str) -> Vec<u8> {
            (0..hex.len())
                .step_by(2)
                .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap())
                .collect()
        }
        fn base64(hex: &str) -> String {
            BASE64_STANDARD.encode(bytes(hex))
        }

        #[test]
        fn the_vectors_of_rfc_8032_are_right() {
            for (key, text, signature) in VECTORS {
                assert!(signed(&base64(key), text, &base64(signature)));
            }
        }

        #[test]
        fn another_key_text_or_signature_is_wrong() {
            let [(key, text, signature), (other, _, foreign), _] = VECTORS;
            let (key, signature) = (base64(key), base64(signature));
            assert!(!signed(&base64(other), text, &signature));
            assert!(!signed(&key, b"\n", &signature));
            assert!(!signed(&key, text, &base64(foreign)));
        }

        #[test]
        fn a_wrong_length_is_wrong() {
            let (key, text, signature) = VECTORS[0];
            let short = |hex: &str| BASE64_STANDARD.encode(&bytes(hex)[1..]);
            let long = |hex: &str| BASE64_STANDARD.encode([bytes(hex), vec![0]].concat());
            for wrong in [short(key), long(key), String::new(), "no Base64".into()] {
                assert!(!signed(&wrong, text, &base64(signature)));
            }
            for wrong in [short(signature), long(signature), String::new(), "?".into()] {
                assert!(!signed(&base64(key), text, &wrong));
            }
        }

        #[test]
        fn every_answer_counts_and_silence_does_not() {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                for status in ["200 OK", "302 Found", "404 Not Found", "503 Away"] {
                    let (mut stream, _) = listener.accept().unwrap();
                    let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                    assert_eq!(lines.next().unwrap().unwrap(), "GET /health/live HTTP/1.1");
                    for line in lines
                        .map_while(Result::ok)
                        .take_while(|line| !line.is_empty())
                    {
                        assert!(!line.to_ascii_lowercase().starts_with("authorization"));
                    }
                    let head = format!(
                        "HTTP/1.1 {status}\r\nLocation: /\r\nContent-Length: 0\r\n\
                         Connection: close\r\n\r\n"
                    );
                    stream.write_all(head.as_bytes()).unwrap();
                }
            });
            for _ in 0..4 {
                assert!(answers(&url));
            }
            server.join().unwrap();
            // The listener is gone.
            assert!(!answers(&url));
        }

        #[test]
        fn a_server_without_a_certificate_is_not_reached() {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("https://{}", listener.local_addr().unwrap());
            std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
            });
            assert!(!answers(&url));
        }
    }
}
