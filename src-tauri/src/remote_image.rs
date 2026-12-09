//! Explicitly requested, bounded HTTPS image downloads. Never expose a remote
//! URL to WebKit and never follow redirects, proxies, or non-public DNS answers.
use crate::Res;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use reqwest::{blocking::Client, header, redirect, Url};
use serde_json::{json, Value};
use std::{
    io::Read,
    net::{IpAddr, Ipv4Addr, SocketAddr, ToSocketAddrs},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_PIXELS: u32 = 4_000_000;
static ACTIVE: AtomicBool = AtomicBool::new(false);
struct Slot;
impl Drop for Slot {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
    }
}

// Deliberately IPv4-only. Exclude all special-use IPv4 ranges, even globally
// reachable exceptions within those ranges. Do not accept IPv6/NAT64 aliases.
fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 0)
        || (a == 192 && b == 88 && c == 99)
        || (a == 192 && b == 168)
        || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
        || (a == 203 && b == 0 && c == 113))
}

fn target(raw: &str) -> Res<(Url, String)> {
    if raw.len() > 4096
        || raw
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || !raw.starts_with("https://")
    {
        return Err("Only public HTTPS image URLs are supported".into());
    }
    let url = Url::parse(raw).map_err(|_| "Invalid image URL".to_string())?;
    let host = url.domain().ok_or("Image hostname required")?.to_owned();
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port_or_known_default() != Some(443)
        || url.fragment().is_some()
        || host.ends_with('.')
        || !host.contains('.')
        || [
            ".localhost",
            ".local",
            ".internal",
            ".home.arpa",
            ".onion",
            ".test",
            ".invalid",
        ]
        .iter()
        .any(|suffix| host.ends_with(*suffix))
    {
        return Err("Only public HTTPS image URLs are supported".into());
    }
    Ok((url, host))
}

fn pinned_addresses(addresses: impl IntoIterator<Item = SocketAddr>) -> Res<Vec<SocketAddr>> {
    let mut result = Vec::new();
    for addr in addresses {
        match addr.ip() {
            IpAddr::V4(ip) if public_v4(ip) => {
                if !result.contains(&addr) {
                    result.push(addr);
                }
            }
            IpAddr::V4(_) => return Err("Image host resolved to a non-public address".into()),
            // No IPv6 connection is attempted, including mapped/NAT64 addresses.
            IpAddr::V6(_) => continue,
        }
        if result.len() > 16 {
            return Err("Image host has too many addresses".into());
        }
    }
    if result.is_empty() {
        return Err("No public IPv4 address for image host".into());
    }
    Ok(result)
}

fn dimensions_ok(w: u32, h: u32) -> bool {
    w > 0 && h > 0 && w <= 4096 && h <= 4096 && w.saturating_mul(h) <= MAX_PIXELS
}

fn png_ok(bytes: &[u8]) -> bool {
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.get(8..16) != Some(b"\0\0\0\rIHDR".as_slice())
    {
        return false;
    }
    let Some(w) = bytes.get(16..20).and_then(|b| b.try_into().ok()) else {
        return false;
    };
    let Some(h) = bytes.get(20..24).and_then(|b| b.try_into().ok()) else {
        return false;
    };
    if !dimensions_ok(u32::from_be_bytes(w), u32::from_be_bytes(h)) {
        return false;
    }
    let mut pos: usize = 8;
    let mut data = false;
    // Reject animation and malformed chunk boundaries. WebKit performs the
    // final decoding/CRC validation; this is a conservative pre-decode bound.
    while let Some(header) = bytes.get(pos..pos + 8) {
        let len = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        let kind = &header[4..];
        let Some(end) = pos.checked_add(12).and_then(|n| n.checked_add(len)) else {
            return false;
        };
        if end > bytes.len() {
            return false;
        }
        // Reject compressed text, ICC profiles, animation, unknown extensions,
        // and duplicate IHDR. Only essential static-image chunks are accepted.
        if ![
            b"IHDR", b"PLTE", b"tRNS", b"IDAT", b"IEND", b"sRGB", b"gAMA", b"cHRM", b"pHYs",
        ]
        .iter()
        .any(|allowed| kind == allowed.as_slice())
            || (kind == b"IHDR" && pos != 8)
        {
            return false;
        }
        if kind == b"IDAT" {
            data = true;
        }
        if kind == b"IEND" {
            return len == 0 && data && end == bytes.len();
        }
        pos = end;
    }
    false
}

fn jpeg_ok(bytes: &[u8]) -> bool {
    if !bytes.starts_with(b"\xff\xd8") || !bytes.ends_with(b"\xff\xd9") {
        return false;
    }
    let mut pos = 2;
    let mut frame = false;
    while bytes.get(pos) == Some(&0xff) {
        while bytes.get(pos) == Some(&0xff) {
            pos += 1;
        }
        let Some(&marker) = bytes.get(pos) else {
            return false;
        };
        pos += 1;
        let Some(length) = bytes.get(pos..pos + 2) else {
            return false;
        };
        let len = u16::from_be_bytes(length.try_into().unwrap()) as usize;
        if len < 2 || pos + len > bytes.len() {
            return false;
        }
        // Baseline, single-frame, single-scan JPEG only. Refuse hierarchical,
        // progressive and lossless images and nonessential extension markers.
        match marker {
            0xc0 => {
                if frame || len < 8 || bytes[pos + 2] != 8 {
                    return false;
                }
                let h = u16::from_be_bytes([bytes[pos + 3], bytes[pos + 4]]);
                let w = u16::from_be_bytes([bytes[pos + 5], bytes[pos + 6]]);
                let components = bytes[pos + 7] as usize;
                if !dimensions_ok(w.into(), h.into())
                    || !matches!(components, 1 | 3)
                    || len != 8 + 3 * components
                {
                    return false;
                }
                frame = true;
            }
            // Huffman/quantization/restart tables; only thumbnail-free JFIF metadata.
            0xc4 | 0xdb | 0xdd => (),
            0xe0 if len == 16
                && bytes.get(pos + 2..pos + 7) == Some(b"JFIF\0".as_slice())
                && bytes.get(pos + 14..pos + 16) == Some(b"\0\0".as_slice()) =>
            {
                // Valid JFIF metadata requires no further processing.
            }
            0xda if frame => {
                // Entropy data may contain only byte stuffing or restart
                // markers until the terminal EOI. No second SOF or scan.
                let mut i = pos + len;
                while i < bytes.len() {
                    if bytes[i] != 0xff {
                        i += 1;
                        continue;
                    }
                    i += 1;
                    while bytes.get(i) == Some(&0xff) {
                        i += 1;
                    }
                    match bytes.get(i).copied() {
                        Some(0x00 | 0xd0..=0xd7) => i += 1,
                        Some(0xd9) => return i + 1 == bytes.len(),
                        _ => return false,
                    }
                }
                return false;
            }
            _ => return false,
        }
        pos += len;
    }
    false
}

pub(crate) fn fetch(raw: &str) -> Res<Value> {
    let (url, host) = target(raw)?;
    if ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("Another external image is loading. Try again shortly.".into());
    }
    let _slot = Slot;
    // System DNS itself is not interruptible; one worker is allowed at a time.
    let addresses = pinned_addresses(
        (host.as_str(), 443)
            .to_socket_addrs()
            .map_err(|_| "Image hostname resolution failed".to_string())?,
    )?;
    let client = Client::builder()
        .tls_backend_native()
        .tls_version_min(reqwest::tls::Version::TLS_1_2)
        .https_only(true)
        .no_proxy()
        .redirect(redirect::Policy::none())
        .retry(reqwest::retry::never())
        .referer(false)
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .no_zstd()
        .resolve_to_addrs(&host, &addresses)
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .http1_only()
        .build()
        .map_err(|_| "External image client unavailable".to_string())?;
    let response = client
        .get(url)
        .header(header::ACCEPT, "image/png, image/jpeg")
        .header(header::ACCEPT_ENCODING, "identity")
        .send()
        .map_err(|_| "External image request failed".to_string())?;
    if response.status() != reqwest::StatusCode::OK
        || response
            .remote_addr()
            .is_none_or(|addr| !addresses.contains(&addr))
        || response
            .content_length()
            .is_some_and(|n| n > MAX_BYTES as u64)
        || response.headers().contains_key(header::CONTENT_ENCODING)
    {
        return Err("External image response refused".into());
    }
    let mime = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !matches!(mime.as_str(), "image/png" | "image/jpeg") {
        return Err("Only static PNG and baseline JPEG external images are supported".into());
    }
    let mut bytes = Vec::new();
    response
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "External image download failed".to_string())?;
    if bytes.len() > MAX_BYTES
        || !(if mime == "image/png" {
            png_ok(&bytes)
        } else {
            jpeg_ok(&bytes)
        })
    {
        return Err("External image is too large, animated, or invalid".into());
    }
    Ok(json!({"mime":mime,"data":STANDARD.encode(bytes)}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_and_addresses_fail_closed() {
        for url in [
            "http://example.org/a.png",
            "https://127.0.0.1/a.png",
            "https://[::1]/a.png",
            "https://name:pw@example.org/a",
            "https://example.org:8443/a",
            "https://host.local/a",
            "https://localhost/a",
            "https://example.org./a",
            "https://example.org/a#token",
        ] {
            assert!(target(url).is_err(), "{url}");
        }
        assert!(target("https://images.example.org/a.png?token=123").is_ok());
        for ip in [
            "0.0.0.0",
            "10.1.1.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "192.168.1.1",
            "192.0.2.1",
            "100.64.0.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
        ] {
            assert!(!public_v4(ip.parse().unwrap()), "{ip}");
        }
        let public: SocketAddr = "8.8.8.8:443".parse().unwrap();
        let private: SocketAddr = "127.0.0.1:443".parse().unwrap();
        assert_eq!(pinned_addresses([public, public]).unwrap(), vec![public]);
        assert!(pinned_addresses([public, private]).is_err());
        assert!(pinned_addresses(["[::ffff:127.0.0.1]:443".parse().unwrap()]).is_err());
    }

    #[test]
    fn static_raster_samples_are_accepted() {
        let sample = STANDARD
            .decode(concat!(
                "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGOMymtiYGBgYmBg",
                "YGBgAAAPegFOqSANSwAAAABJRU5ErkJggg==",
            ))
            .unwrap();
        assert!(png_ok(&sample));
        let sample = STANDARD
            .decode(concat!(
                "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof",
                "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh",
                "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR",
                "CAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA",
                "AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK",
                "FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWG",
                "h4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl",
                "5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREA",
                "AgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYk",
                "NOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOE",
                "hYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk",
                "5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDJooorsOQ//9k=",
            ))
            .unwrap();
        assert!(jpeg_ok(&sample));
    }

    #[test]
    fn dimensions_and_malformed_images_are_rejected() {
        assert!(dimensions_ok(2000, 2000));
        assert!(!dimensions_ok(2001, 2000));
        assert!(!dimensions_ok(0, 100));
        assert!(!dimensions_ok(u32::MAX, u32::MAX));
        assert!(!png_ok(b"\x89PNG\r\n\x1a\n"));
        assert!(!jpeg_ok(b"\xff\xd8\xff\xd9"));
        assert!(!jpeg_ok(
            b"\xff\xd8\xff\xc0\x00\x08\x08\xff\xff\xff\xff\x01\xff\xd9"
        ));
    }
}
