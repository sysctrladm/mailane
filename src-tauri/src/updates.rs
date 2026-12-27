//! Notification-only updates from Mailane's public GitHub release endpoint.
use crate::Res;
use reqwest::{blocking::Client, header, redirect, StatusCode};
use serde::{Deserialize, Serialize};
use std::{
    io::Read,
    sync::atomic::{AtomicBool, AtomicU8, Ordering},
    time::Duration,
};

const API: &str = "https://api.github.com/repos/sysctrladm/mailane/releases/latest";
const RELEASES: &str = "https://github.com/sysctrladm/mailane/releases";
const ASSET: &str = "Mailane-Universal.dmg";
const MAX_BYTES: u64 = 256 * 1024;
static AUTO_CHECKED: AtomicU8 = AtomicU8::new(0);
static ACTIVE: AtomicBool = AtomicBool::new(false);

struct Slot;
impl Drop for Slot {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
    }
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    state: String,
    size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Update {
    version: String,
    notes: String,
    release_url: String,
    download_url: String,
}

// Mailane publishes stable three-component versions only. Reject ambiguous
// tags, overflow, pre-release suffixes and noncanonical numbers.
pub(crate) fn version(value: &str) -> Option<[u32; 3]> {
    let mut parts = value.split('.');
    let mut result = [0; 3];
    for n in &mut result {
        let part = parts.next()?;
        if part.is_empty()
            || part.len() > 10
            || !part.bytes().all(|b| b.is_ascii_digit())
            || (part.len() > 1 && part.starts_with('0'))
        {
            return None;
        }
        *n = part.parse().ok()?;
    }
    if parts.next().is_some() {
        return None;
    }
    Some(result)
}

// 0 = ready (including a failed attempt), 1 = in flight, 2 = completed.
pub(crate) struct AutomaticCheck<'a>(&'a AtomicU8);
impl<'a> AutomaticCheck<'a> {
    fn claim(state: &'a AtomicU8) -> Res<Option<Self>> {
        match state.compare_exchange(0, 1, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => Ok(Some(Self(state))),
            Err(2) => Ok(None),
            Err(_) => Err("An automatic update check is already running".into()),
        }
    }

    pub(crate) fn complete(&self) {
        self.0.store(2, Ordering::Release);
    }
}
impl Drop for AutomaticCheck<'_> {
    fn drop(&mut self) {
        let _ = self
            .0
            .compare_exchange(1, 0, Ordering::AcqRel, Ordering::Acquire);
    }
}

pub(crate) fn claim_automatic_check() -> Res<Option<AutomaticCheck<'static>>> {
    AutomaticCheck::claim(&AUTO_CHECKED)
}

fn parse_release(bytes: &[u8], installed: &str) -> Res<Option<Update>> {
    let release: Release =
        serde_json::from_slice(bytes).map_err(|_| "Invalid release metadata".to_string())?;
    if release.draft || release.prerelease {
        return Err("No stable release metadata available".into());
    }
    let value = release
        .tag_name
        .strip_prefix('v')
        .ok_or("Invalid release version")?;
    let latest = version(value).ok_or("Invalid release version")?;
    let current = version(installed).ok_or("Invalid installed version")?;
    if latest <= current {
        return Ok(None);
    }
    // Never offer a URL supplied by a release note or an unrelated asset.
    let download_url = format!("{RELEASES}/download/v{value}/{ASSET}");
    if !release.assets.iter().any(|asset| {
        asset.name == ASSET
            && asset.browser_download_url == download_url
            && asset.state == "uploaded"
            && asset.size > 0
    }) {
        return Err("The new release has no published universal DMG yet".into());
    }
    let notes = release
        .body
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .take(4000)
        .collect();
    Ok(Some(Update {
        version: value.into(),
        notes,
        release_url: format!("{RELEASES}/tag/v{value}"),
        download_url,
    }))
}

pub(crate) fn check() -> Res<Option<Update>> {
    if ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("An update check is already running".into());
    }
    let _slot = Slot;
    let client = Client::builder()
        .tls_backend_native()
        .tls_version_min(reqwest::tls::Version::TLS_1_2)
        .https_only(true)
        .redirect(redirect::Policy::none())
        .retry(reqwest::retry::never())
        .referer(false)
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .user_agent(concat!("Mailane/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|_| "Update checker unavailable".to_string())?;
    let response = client
        .get(API)
        .header(header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .map_err(|_| "Could not connect to GitHub".to_string())?;
    let status = response.status();
    if status == StatusCode::FORBIDDEN || status == StatusCode::TOO_MANY_REQUESTS {
        return Err("GitHub update checks are temporarily unavailable".into());
    }
    let oversized = response.content_length().is_some_and(|n| n > MAX_BYTES);
    if status != StatusCode::OK || oversized {
        return Err("Release information unavailable".into());
    }
    let mut bytes = Vec::new();
    response
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read release information".to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("Release information exceeds size limit".into());
    }
    parse_release(&bytes, env!("CARGO_PKG_VERSION"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn release(tag: &str) -> serde_json::Value {
        json!({
            "tag_name": tag, "draft": false, "prerelease": false, "body": "Fixes",
            "assets": [{
                "name": ASSET, "state": "uploaded", "size": 123,
                "browser_download_url": format!("{RELEASES}/download/{tag}/{ASSET}")
            }]
        })
    }

    #[test]
    fn failed_automatic_attempt_can_retry_but_success_is_one_shot() {
        let state = AtomicU8::new(0);
        let first = AutomaticCheck::claim(&state).unwrap().unwrap();
        assert!(AutomaticCheck::claim(&state).is_err());
        drop(first);
        let retry = AutomaticCheck::claim(&state).unwrap().unwrap();
        retry.complete();
        drop(retry);
        assert!(AutomaticCheck::claim(&state).unwrap().is_none());
    }

    #[test]
    fn compares_stable_versions_numerically() {
        assert!(version("1.0.20") > version("1.0.9"));
        for invalid in ["1.0", "01.0.1", "1.0.1-beta", "1.0.1.2"] {
            assert!(version(invalid).is_none());
        }
        assert!(version("v1.0.1").is_none());
        assert!(version("1.0.x").is_none());
        let data = release("v1.0.20").to_string();
        let result = parse_release(data.as_bytes(), "1.0.18").unwrap().unwrap();
        assert_eq!(result.version, "1.0.20");
        for tag in ["v1.0.18", "v1.0.9"] {
            let data = release(tag).to_string();
            assert!(parse_release(data.as_bytes(), "1.0.18").unwrap().is_none());
        }
    }

    #[test]
    fn rejects_unsafe_or_unpublished_releases() {
        for key in ["draft", "prerelease"] {
            let mut data = release("v2.0.0");
            data[key] = json!(true);
            assert!(parse_release(&data.to_string().into_bytes(), "1.0.18").is_err());
        }
        let mut data = release("v2.0.0");
        data["assets"][0]["browser_download_url"] = json!("https://other.invalid/Mailane.dmg");
        assert!(parse_release(&data.to_string().into_bytes(), "1.0.18").is_err());
        data["assets"] = json!([]);
        assert!(parse_release(&data.to_string().into_bytes(), "1.0.18").is_err());
    }
}
