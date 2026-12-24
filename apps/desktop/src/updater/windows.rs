use std::{
    ffi::c_void,
    fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

use anyhow::{Context, bail};
use windows::{
    Win32::Networking::WinHttp::{
        URL_COMPONENTS, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE, WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_QUERY_STATUS_CODE, WinHttpCloseHandle, WinHttpConnect, WinHttpCrackUrl, WinHttpOpen,
        WinHttpOpenRequest, WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest, WinHttpSetTimeouts,
    },
    Win32::System::Threading::CREATE_NO_WINDOW,
    core::{PCWSTR, PWSTR, w},
};

use crate::{
    host::i18n::Lang,
    os::{
        Native,
        windows::{message_box, to_wide},
    },
    updater::{
        manifest::{self, Artifact, Manifest},
        version::Version,
    },
};

const FEED_URL: &str = "https://github.com/minocorp/openstreamdeck/releases/latest/download/windows-update.json";
/// Single source of truth: extracted at build time from `SUPublicEDKey` in `apps/desktop/macos/Info.plist`.
const PUBLIC_ED25519_KEY: &str = env!("OSD_PUBLIC_ED25519_KEY");
const INITIAL_DELAY: Duration = Duration::from_secs(5);
const CHECK_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const MAX_INSTALLER_BYTES: usize = 128 * 1024 * 1024;
const INSTALLER_PREFIX: &str = "OpenStreamDeck-";
const INSTALLER_SUFFIX: &str = "-setup.exe";
const ARCH: &str = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
const DOWNLOAD_PAGE: &str = "https://github.com/minocorp/openstreamdeck/releases/latest";
/// Names the version being installed, from the moment the app quits for it until the next start.
const INSTALLING: &str = "installing-update";
const INSTALL_LOG: &str = "update-install.log";

#[derive(Clone)]
struct Pending {
    version: String,
    artifact: Artifact,
}

struct Shared {
    lang: Lang,
    data: PathBuf,
    pending: Mutex<Option<Pending>>,
    busy: AtomicBool,
    on_update: Box<dyn Fn(Option<String>) + Send + Sync>,
    on_install_quit: Box<dyn Fn(Option<PathBuf>) + Send + Sync>,
}

pub struct Updater {
    shared: Arc<Shared>,
}

impl Updater {
    /// Runs only from an installed copy (next to Inno Setup's uninstaller), so `cargo run` dev builds skip updates.
    pub fn start(
        lang: Lang,
        data: &Path,
        on_update: impl Fn(Option<String>) + Send + Sync + 'static,
        on_install_quit: impl Fn(Option<PathBuf>) + Send + Sync + 'static,
    ) -> Option<Updater> {
        cleanup_stale_installers();
        report_failed_install(lang, data);
        if !is_installed_build() {
            return None;
        }
        let shared = Arc::new(Shared {
            lang,
            data: data.to_owned(),
            pending: Mutex::new(None),
            busy: AtomicBool::new(false),
            on_update: Box::new(on_update),
            on_install_quit: Box::new(on_install_quit),
        });
        let background = shared.clone();
        thread::spawn(move || {
            thread::sleep(INITIAL_DELAY);
            loop {
                let _ = check_once(&background);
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
            let outcome = (|| -> anyhow::Result<Option<PathBuf>> {
                let pending = match shared.pending.lock().unwrap_or_else(|p| p.into_inner()).clone() {
                    Some(pending) => Some(pending),
                    None => check_once(&shared)?,
                };
                let Some(pending) = pending else {
                    (shared.on_update)(None);
                    message_box(
                        "OpenStreamDeck",
                        &shared.lang.update_up_to_date(env!("CARGO_PKG_VERSION")),
                        false,
                        false,
                    );
                    return Ok(None);
                };
                let confirmed = message_box(
                    "OpenStreamDeck",
                    &shared.lang.update_available_prompt(&pending.version, env!("CARGO_PKG_VERSION")),
                    true,
                    false,
                );
                if !confirmed {
                    return Ok(None);
                }
                let installer_path = download_and_verify(&pending)?;
                (shared.on_update)(None);
                fs::write(shared.data.join(INSTALLING), &pending.version).context("could not note the update")?;
                Ok(Some(installer_path))
            })();
            match outcome {
                Ok(Some(installer_path)) => {
                    // Hand the verified installer path back to the host loop so it releases AppMutex and stops
                    // services before launching the silent Inno Setup installer.
                    (shared.on_install_quit)(Some(installer_path));
                }
                Ok(None) => {}
                Err(error) => {
                    tracing::warn!("update failed: {error:#}");
                    message_box("OpenStreamDeck", &shared.lang.update_failed(&error.to_string()), false, true);
                }
            }
            shared.busy.store(false, Ordering::Release);
        });
    }
}

/// Launches a previously verified silent installer after services and the single-instance mutex have been released.
/// Inno Setup starts the new version itself; should it fail, this version comes back.
pub fn spawn_installer(path: &Path, data: &Path) -> anyhow::Result<()> {
    let log = format!("/LOG={}", data.join(INSTALL_LOG).display());
    let arguments = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS", &log];
    let app = std::env::current_exe().context("no path to this app")?;
    or_else_start(path, &arguments, &app).spawn().context("could not start installer")?;
    Ok(())
}

/// Runs `installer`, and starts `app` if it fails. `cmd` outlives this process to do that.
fn or_else_start(installer: &Path, arguments: &[&str], app: &Path) -> Command {
    let arguments: String = arguments.iter().map(|argument| format!(" \"{argument}\"")).collect();
    let mut command = Command::new("cmd.exe");
    command
        .raw_arg(format!(r#"/d /s /c ""%OSD_INSTALLER%"{arguments} || start "" "%OSD_APP%"""#))
        .env("OSD_INSTALLER", installer)
        .env("OSD_APP", app)
        .creation_flags(CREATE_NO_WINDOW.0);
    command
}

/// The app quits before the silent installer runs, so only the next start can say that it failed.
fn report_failed_install(lang: Lang, data: &Path) {
    let note = data.join(INSTALLING);
    let Ok(wanted) = fs::read_to_string(&note) else {
        return;
    };
    let _ = fs::remove_file(note);
    let current = env!("CARGO_PKG_VERSION");
    if Version::parse(&wanted) <= Version::parse(current) {
        return;
    }
    tracing::error!("the installer of {wanted} failed; see {INSTALL_LOG}");
    thread::spawn(move || {
        if message_box("OpenStreamDeck", &lang.update_not_installed(&wanted, current), true, true) {
            Native::open_url(DOWNLOAD_PAGE);
        }
    });
}

fn cleanup_stale_installers() {
    let Ok(entries) = fs::read_dir(std::env::temp_dir()) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && let Some(name) = path.file_name().and_then(|n| n.to_str())
            && name.starts_with(INSTALLER_PREFIX)
            && name.ends_with(INSTALLER_SUFFIX)
        {
            let _ = fs::remove_file(path);
        }
    }
}

fn is_installed_build() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("unins000.exe").is_file()))
        .unwrap_or(false)
}

fn check_once(shared: &Shared) -> anyhow::Result<Option<Pending>> {
    match fetch_pending() {
        Ok(Some(pending)) => {
            let version = pending.version.clone();
            *shared.pending.lock().unwrap_or_else(|p| p.into_inner()) = Some(pending.clone());
            (shared.on_update)(Some(version));
            Ok(Some(pending))
        }
        Ok(None) => {
            *shared.pending.lock().unwrap_or_else(|p| p.into_inner()) = None;
            (shared.on_update)(None);
            Ok(None)
        }
        Err(error) => {
            tracing::warn!("update check failed: {error:#}");
            Err(error)
        }
    }
}

fn fetch_pending() -> anyhow::Result<Option<Pending>> {
    let bytes = http_get(FEED_URL, MAX_MANIFEST_BYTES)?;
    let manifest: Manifest = serde_json::from_slice(&bytes).context("invalid windows-update.json")?;
    let current = Version::parse(env!("CARGO_PKG_VERSION")).context("invalid package version")?;
    let remote = Version::parse(&manifest.version).context("invalid remote version")?;
    if remote <= current {
        return Ok(None);
    }
    let artifact = if ARCH == "arm64" { manifest.arm64 } else { manifest.x64 };
    Ok(artifact.map(|artifact| Pending { version: manifest.version, artifact }))
}

fn download_and_verify(pending: &Pending) -> anyhow::Result<PathBuf> {
    if !pending.artifact.url.starts_with("https://") {
        bail!("update URL must use HTTPS");
    }
    let installer = http_get(&pending.artifact.url, MAX_INSTALLER_BYTES)?;
    manifest::verify(&installer, &pending.artifact, &pending.version, ARCH, PUBLIC_ED25519_KEY)?;
    let path = temp_installer_path(&pending.version);
    fs::write(&path, &installer).context("could not write installer")?;
    Ok(path)
}

fn temp_installer_path(version: &str) -> PathBuf {
    let clean: String = version.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-').collect();
    std::env::temp_dir().join(format!("{INSTALLER_PREFIX}{clean}{INSTALLER_SUFFIX}"))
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
    let _ = unsafe { WinHttpSetTimeouts(session.0, 10_000, 10_000, 30_000, 30_000) };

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

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::*;

    #[test]
    fn starts_the_app_again_only_when_the_installer_fails() {
        let folder = tempfile::tempdir().unwrap();
        let folder = folder.path().join("a folder & more");
        fs::create_dir(&folder).unwrap();
        let started = folder.join("started");
        let app = folder.join("app.cmd");
        fs::write(&app, "@echo off\r\necho. > \"%~dp0started\"\r\nexit\r\n").unwrap();
        let system = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32");
        let appears = |limit| {
            let since = Instant::now();
            while !started.exists() && since.elapsed() < limit {
                thread::sleep(Duration::from_millis(50));
            }
            started.exists()
        };

        assert!(or_else_start(&system.join("whoami.exe"), &[], &app).status().unwrap().success());
        assert!(!appears(Duration::from_secs(1)));

        or_else_start(&system.join("where.exe"), &["/VERYSILENT"], &app).status().unwrap();
        assert!(appears(Duration::from_secs(20)));
    }

    #[test]
    fn sanitizes_temp_installer_path_and_cracks_https_urls() {
        let path = temp_installer_path("../0.4.0-rc.1");
        assert_eq!(path.file_name().unwrap(), "OpenStreamDeck-..0.4.0-rc.1-setup.exe");
        let (host, port, url_path, secure) =
            crack_url("https://github.com/minocorp/openstreamdeck/releases/download/v0.4.0/setup.exe?raw=1").unwrap();
        assert_eq!(host, "github.com");
        assert_eq!(port, 443);
        assert_eq!(url_path, "/minocorp/openstreamdeck/releases/download/v0.4.0/setup.exe?raw=1");
        assert!(secure);
    }
}
