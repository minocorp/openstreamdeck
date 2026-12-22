use std::{
    ffi::{OsStr, c_void},
    fs,
    os::windows::ffi::OsStrExt,
    path::PathBuf,
    process::Command,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

use anyhow::{Context, bail};
use aws_lc_rs::signature::{ED25519, UnparsedPublicKey};
use base64::Engine;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use windows::{
    Win32::Networking::WinHttp::{
        URL_COMPONENTS, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE, WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_QUERY_STATUS_CODE, WinHttpCloseHandle, WinHttpConnect, WinHttpCrackUrl, WinHttpOpen,
        WinHttpOpenRequest, WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest,
    },
    core::{PCWSTR, PWSTR, w},
};

const FEED_URL: &str = "https://github.com/minocorp/openstreamdeck/releases/latest/download/windows-update.json";
/// Same Ed25519 public key as `SUPublicEDKey` in `apps/desktop/macos/Info.plist`.
const PUBLIC_ED25519_KEY: &str = "GmGVxSnRg97NtA/STTYKEN+WZK212HkYDHdpx9q+10g=";
const INITIAL_DELAY: Duration = Duration::from_secs(5);
const CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const MAX_INSTALLER_BYTES: usize = 128 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize)]
struct Manifest {
    version: String,
    x64: Option<Artifact>,
    arm64: Option<Artifact>,
}

#[derive(Clone, Debug, Deserialize)]
struct Artifact {
    url: String,
    sha256: String,
    signature: String,
}

#[derive(Clone)]
struct Pending {
    version: String,
    artifact: Artifact,
}

struct Shared {
    pending: Mutex<Option<Pending>>,
    busy: AtomicBool,
    on_update: Box<dyn Fn(Option<String>) + Send + Sync>,
    on_quit: Box<dyn Fn() + Send + Sync>,
}

pub struct Updater {
    shared: Arc<Shared>,
}

impl Updater {
    /// Runs only from an installed copy (next to Inno Setup's uninstaller), so `cargo run` dev builds skip updates.
    pub fn start(
        on_update: impl Fn(Option<String>) + Send + Sync + 'static,
        on_quit: impl Fn() + Send + Sync + 'static,
    ) -> Option<Updater> {
        if !is_installed_build() {
            return None;
        }
        let shared = Arc::new(Shared {
            pending: Mutex::new(None),
            busy: AtomicBool::new(false),
            on_update: Box::new(on_update),
            on_quit: Box::new(on_quit),
        });
        let background = shared.clone();
        thread::spawn(move || {
            thread::sleep(INITIAL_DELAY);
            loop {
                check_once(&background);
                thread::sleep(CHECK_INTERVAL);
            }
        });
        Some(Updater { shared })
    }

    pub fn check_for_updates(&self) {
        if self.shared.busy.swap(true, Ordering::AcqRel) {
            return;
        }
        let shared = self.shared.clone();
        thread::spawn(move || {
            let result = (|| -> anyhow::Result<()> {
                let pending = shared.pending.lock().unwrap().clone().or_else(|| check_once(&shared));
                if let Some(pending) = pending {
                    install(&pending)?;
                    (shared.on_update)(None);
                    (shared.on_quit)();
                } else {
                    (shared.on_update)(None);
                }
                Ok(())
            })();
            if let Err(error) = result {
                tracing::warn!("update failed: {error:#}");
            }
            shared.busy.store(false, Ordering::Release);
        });
    }
}

fn is_installed_build() -> bool {
    if std::env::var_os("OPENSTREAMDECK_ENABLE_UPDATER").is_some() {
        return true;
    }
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("unins000.exe").is_file()))
        .unwrap_or(false)
}

fn check_once(shared: &Shared) -> Option<Pending> {
    match fetch_pending() {
        Ok(Some(pending)) => {
            let version = pending.version.clone();
            *shared.pending.lock().unwrap() = Some(pending.clone());
            (shared.on_update)(Some(version));
            Some(pending)
        }
        Ok(None) => {
            *shared.pending.lock().unwrap() = None;
            (shared.on_update)(None);
            None
        }
        Err(error) => {
            tracing::warn!("update check failed: {error:#}");
            None
        }
    }
}

fn fetch_pending() -> anyhow::Result<Option<Pending>> {
    let bytes = http_get(FEED_URL, MAX_MANIFEST_BYTES)?;
    let manifest: Manifest = serde_json::from_slice(&bytes).context("invalid windows-update.json")?;
    let current = parse_version(env!("CARGO_PKG_VERSION")).context("invalid package version")?;
    let remote = parse_version(&manifest.version).context("invalid remote version")?;
    if remote <= current {
        return Ok(None);
    }
    let artifact = if cfg!(target_arch = "aarch64") { manifest.arm64 } else { manifest.x64 };
    Ok(artifact.map(|artifact| Pending { version: manifest.version, artifact }))
}

fn install(pending: &Pending) -> anyhow::Result<()> {
    if !pending.artifact.url.starts_with("https://") {
        bail!("update URL must use HTTPS");
    }
    let installer = http_get(&pending.artifact.url, MAX_INSTALLER_BYTES)?;
    verify_artifact(&installer, &pending.artifact.sha256, &pending.artifact.signature, PUBLIC_ED25519_KEY)?;

    let path = temp_installer_path(&pending.version);
    fs::write(&path, &installer).context("could not write installer")?;
    Command::new(&path)
        .args(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"])
        .spawn()
        .context("could not start installer")?;
    Ok(())
}

fn verify_artifact(
    bytes: &[u8],
    expected_sha256: &str,
    signature_b64: &str,
    public_key_b64: &str,
) -> anyhow::Result<()> {
    let actual_sha256 = hex::encode(Sha256::digest(bytes));
    if !actual_sha256.eq_ignore_ascii_case(expected_sha256.trim()) {
        bail!("installer SHA-256 mismatch");
    }
    let public_key = base64::engine::general_purpose::STANDARD
        .decode(public_key_b64.trim())
        .context("invalid embedded Ed25519 public key")?;
    let signature = base64::engine::general_purpose::STANDARD
        .decode(signature_b64.trim())
        .context("invalid base64 update signature")?;
    UnparsedPublicKey::new(&ED25519, &public_key)
        .verify(bytes, &signature)
        .map_err(|_| anyhow::anyhow!("installer Ed25519 signature verification failed"))?;
    Ok(())
}

fn temp_installer_path(version: &str) -> PathBuf {
    let clean: String = version.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
    std::env::temp_dir().join(format!("OpenStreamDeck-{clean}-setup.exe"))
}

fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let core = text.trim().strip_prefix('v').unwrap_or(text.trim()).split('-').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

struct WinHttpHandle(*mut c_void);

impl Drop for WinHttpHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                let _ = WinHttpCloseHandle(self.0);
            }
        }
    }
}

fn http_get(url: &str, max_bytes: usize) -> anyhow::Result<Vec<u8>> {
    let (host, port, path, secure) = crack_url(url)?;
    let session = WinHttpHandle(unsafe {
        WinHttpOpen(w!("OpenStreamDeck"), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, PCWSTR::null(), PCWSTR::null(), 0)
    });
    if session.0.is_null() {
        bail!("WinHttpOpen failed");
    }

    let host_wide = to_wide(&host);
    let connection = WinHttpHandle(unsafe { WinHttpConnect(session.0, PCWSTR(host_wide.as_ptr()), port, 0) });
    if connection.0.is_null() {
        bail!("WinHttpConnect failed");
    }

    let path_wide = to_wide(&path);
    let flags = if secure { WINHTTP_FLAG_SECURE } else { Default::default() };
    let request = WinHttpHandle(unsafe {
        WinHttpOpenRequest(
            connection.0,
            w!("GET"),
            PCWSTR(path_wide.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            std::ptr::null(),
            flags,
        )
    });
    if request.0.is_null() {
        bail!("WinHttpOpenRequest failed");
    }

    unsafe { WinHttpSendRequest(request.0, None, None, 0, 0, 0) }.context("WinHttpSendRequest failed")?;
    unsafe { WinHttpReceiveResponse(request.0, std::ptr::null_mut()) }.context("WinHttpReceiveResponse failed")?;

    let mut status = 0u32;
    let mut status_len = std::mem::size_of::<u32>() as u32;
    unsafe {
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            PCWSTR::null(),
            Some((&mut status as *mut u32).cast()),
            &mut status_len,
            std::ptr::null_mut(),
        )
    }
    .context("WinHttpQueryHeaders failed")?;
    if status != 200 {
        bail!("HTTP {status} from {url}");
    }

    let mut body = Vec::new();
    loop {
        let mut available = 0u32;
        unsafe { WinHttpQueryDataAvailable(request.0, &mut available) }.context("WinHttpQueryDataAvailable failed")?;
        if available == 0 {
            break;
        }
        if body.len() + available as usize > max_bytes {
            bail!("response from {url} exceeds size limit");
        }
        let start = body.len();
        body.resize(start + available as usize, 0);
        let mut read = 0u32;
        unsafe { WinHttpReadData(request.0, body[start..].as_mut_ptr().cast(), available, &mut read) }
            .context("WinHttpReadData failed")?;
        body.truncate(start + read as usize);
        if read == 0 {
            break;
        }
    }
    Ok(body)
}

fn crack_url(url: &str) -> anyhow::Result<(String, u16, String, bool)> {
    let wide = to_wide(url);
    let mut host = vec![0u16; 256];
    let mut path = vec![0u16; 2048];
    let mut extra = vec![0u16; 2048];
    let mut parts = URL_COMPONENTS {
        dwStructSize: std::mem::size_of::<URL_COMPONENTS>() as u32,
        lpszHostName: PWSTR(host.as_mut_ptr()),
        dwHostNameLength: host.len() as u32,
        lpszUrlPath: PWSTR(path.as_mut_ptr()),
        dwUrlPathLength: path.len() as u32,
        lpszExtraInfo: PWSTR(extra.as_mut_ptr()),
        dwExtraInfoLength: extra.len() as u32,
        ..Default::default()
    };
    unsafe { WinHttpCrackUrl(&wide[..wide.len() - 1], 0, &mut parts) }.context("invalid update URL")?;
    let host_str = String::from_utf16_lossy(&host[..parts.dwHostNameLength as usize]);
    let mut full_path = String::from_utf16_lossy(&path[..parts.dwUrlPathLength as usize]);
    if parts.dwExtraInfoLength > 0 {
        full_path.push_str(&String::from_utf16_lossy(&extra[..parts.dwExtraInfoLength as usize]));
    }
    if full_path.is_empty() {
        full_path.push('/');
    }
    let secure = parts.nScheme.0 == 2; // INTERNET_SCHEME_HTTPS
    Ok((host_str, parts.nPort, full_path, secure))
}

fn to_wide(text: &str) -> Vec<u16> {
    OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions() {
        assert!(parse_version("0.3.0") > parse_version("0.2.0"));
        assert!(parse_version("v1.0.0") > parse_version("0.9.9"));
        assert_eq!(parse_version("0.2.0"), parse_version("v0.2.0"));
    }
}
