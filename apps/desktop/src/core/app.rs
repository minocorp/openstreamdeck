use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    time::UNIX_EPOCH,
};

use bytes::Bytes;
use serde::Serialize;
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use crate::{
    core::{
        actions,
        config::{self, Config, Invalid},
        devices::{Device, Devices, Pairing},
        fs::write_atomically,
        identity::Identity,
        portable::{ImportPreview, ParsedImport},
    },
    host::i18n::Lang,
    media::images::{self, Image, Renderer, Source},
    net::proto::{self, hello::Credential, rejected::Reason},
    os::Os,
};

pub struct Paths {
    pub root: PathBuf,
}

impl Paths {
    pub fn system() -> Option<Paths> {
        Some(Paths { root: dirs::data_dir()?.join("OpenStreamDeck") })
    }

    pub fn config(&self) -> PathBuf {
        self.root.join("config.json")
    }

    pub fn identity(&self) -> PathBuf {
        self.root.join("identity.json")
    }

    pub fn devices(&self) -> PathBuf {
        self.root.join("devices.json")
    }

    pub fn images(&self) -> PathBuf {
        self.root.join("images")
    }

    pub fn webview(&self) -> PathBuf {
        self.root.join("webview")
    }

    pub fn inbox(&self) -> PathBuf {
        self.root.join("inbox")
    }
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Shown {
    pub profile: proto::Profile,
    pub grid: proto::GridSize,
    pub images: HashMap<String, Bytes>,
}

#[derive(Clone)]
pub struct Session {
    pub id: u64,
    pub device_id: String,
    pub closed: CancellationToken,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Preview {
    pub id: String,
    pub covers: bool,
}

#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    #[ts(type = "number")]
    pub paired_at: u64,
    #[ts(type = "number | null")]
    pub last_connected_at: Option<u64>,
    pub connected: bool,
}

#[derive(Clone, Debug)]
pub struct PairingInfo {
    pub url: String,
    pub expires_at: u64,
}

#[derive(Clone, Debug, Serialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(export)]
pub enum EditorEvent {
    DevicesChanged { devices: Vec<DeviceInfo> },
    ActiveProfileChanged { profile_id: String, front_app: Option<String> },
    ButtonPressed { button_id: String, ok: bool, error: Option<String> },
    SettingsChanged { opens_at_login: bool, can_post_events: bool },
    UpdateAvailable { version: Option<String> },
    ImportPending,
    Notice { message: String },
}

struct State {
    config: Arc<Config>,
    front_app: Option<String>,
    preview_profile: Option<String>,
    generation: u64,
}

#[derive(Clone)]
struct RenderSnapshot {
    config: Arc<Config>,
    front_app: Option<String>,
    preview_profile: Option<String>,
    generation: u64,
}

#[derive(Default)]
struct StagedImports {
    order: Vec<String>,
    images: HashMap<String, BTreeMap<String, Vec<u8>>>,
    pending: Vec<ImportPreview>,
}

pub struct Core {
    pub lang: Lang,
    pub os: Arc<dyn Os>,
    pub identity: Identity,
    pub desktop_name: String,
    pub paths: Paths,
    config_write: Mutex<()>,
    state: Mutex<State>,
    published_generation: AtomicU64,
    shown: watch::Sender<Arc<Shown>>,
    sessions: watch::Sender<Vec<Session>>,
    events: broadcast::Sender<EditorEvent>,
    devices: Mutex<Devices>,
    pairing: Mutex<Pairing>,
    available_update: Mutex<Option<String>>,
    imports: Mutex<StagedImports>,
    renderer: Renderer,
    next_session: AtomicU64,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Core {
    pub fn open(paths: Paths, lang: Lang, os: Arc<dyn Os>) -> anyhow::Result<Arc<Core>> {
        fs::create_dir_all(paths.images())?;
        let config = match Config::load(&paths.config()) {
            Ok(Some(config)) => config,
            Ok(None) => {
                let config = Config::new(lang.default_profile());
                config.save(&paths.config())?;
                config
            }
            Err(error) => {
                tracing::warn!("config.json is unreadable, keeping it as config.invalid.json: {error:#}");
                let _ = fs::rename(paths.config(), paths.root.join("config.invalid.json"));
                let config = Config::new(lang.default_profile());
                config.save(&paths.config())?;
                config
            }
        };
        images::gc_unused_images(&paths.images(), &config);
        let core = Arc::new(Core {
            lang,
            identity: Identity::load_or_create(&paths.identity())?,
            devices: Mutex::new(Devices::load_or_recover(&paths.devices())?),
            desktop_name: os.computer_name(),
            renderer: Renderer::new(os.clone()),
            os,
            paths,
            config_write: Mutex::new(()),
            state: Mutex::new(State {
                config: Arc::new(config),
                front_app: None,
                preview_profile: None,
                generation: 1,
            }),
            published_generation: AtomicU64::new(0),
            shown: watch::Sender::new(Arc::default()),
            sessions: watch::Sender::new(Vec::new()),
            events: broadcast::channel(64).0,
            pairing: Mutex::default(),
            available_update: Mutex::new(None),
            imports: Mutex::default(),
            next_session: AtomicU64::new(1),
        });
        let snapshot = core.snapshot();
        core.publish_snapshot(snapshot);
        Ok(core)
    }

    pub fn config(&self) -> Arc<Config> {
        lock(&self.state).config.clone()
    }

    pub fn update_config(&self, mut config: Config) -> Result<Arc<Config>, ConfigError> {
        config.validate()?;
        config.normalize_hotkeys();
        // Serialize disk persistence and state update so concurrent PUT /api/config requests cannot diverge.
        let _write_guard = lock(&self.config_write);
        config.save(&self.paths.config())?;
        let config = Arc::new(config);
        let snapshot = {
            let mut state = lock(&self.state);
            state.config = config.clone();
            state.generation += 1;
            RenderSnapshot {
                config: state.config.clone(),
                front_app: state.front_app.clone(),
                preview_profile: state.preview_profile.clone(),
                generation: state.generation,
            }
        };
        self.publish_snapshot(snapshot);
        self.renderer.retain(&self.sources(&config));
        images::gc_unused_images_after_save(&self.paths.images(), &config);
        Ok(config)
    }

    pub fn set_front_app(&self, bundle_id: Option<String>) {
        let snapshot = {
            let mut state = lock(&self.state);
            if state.front_app == bundle_id {
                return;
            }
            state.front_app = bundle_id;
            state.generation += 1;
            RenderSnapshot {
                config: state.config.clone(),
                front_app: state.front_app.clone(),
                preview_profile: state.preview_profile.clone(),
                generation: state.generation,
            }
        };
        self.publish_snapshot(snapshot);
    }

    pub fn set_preview_profile(&self, profile_id: Option<String>) {
        let snapshot = {
            let mut state = lock(&self.state);
            if state.preview_profile == profile_id {
                return;
            }
            state.preview_profile = profile_id;
            state.generation += 1;
            RenderSnapshot {
                config: state.config.clone(),
                front_app: state.front_app.clone(),
                preview_profile: state.preview_profile.clone(),
                generation: state.generation,
            }
        };
        self.publish_snapshot(snapshot);
    }

    pub fn active_profile_id(&self) -> String {
        self.shown.borrow().profile.id.clone()
    }

    pub fn available_update(&self) -> Option<String> {
        lock(&self.available_update).clone()
    }

    pub fn set_available_update(&self, version: Option<String>) {
        let mut slot = lock(&self.available_update);
        if *slot != version {
            *slot = version.clone();
            drop(slot);
            let _ = self.events.send(EditorEvent::UpdateAvailable { version });
        }
    }

    pub fn notify_settings_changed(&self, opens_at_login: bool, can_post_events: bool) {
        let _ = self.events.send(EditorEvent::SettingsChanged { opens_at_login, can_post_events });
    }

    pub fn notify_message(&self, message: impl Into<String>) {
        let _ = self.events.send(EditorEvent::Notice { message: message.into() });
    }

    pub fn stage_import(&self, parsed: ParsedImport) -> ImportPreview {
        let mut imports = lock(&self.imports);
        let id = parsed.preview.import_id.clone();
        imports.order.push(id.clone());
        imports.images.insert(id, parsed.staged_images);
        while imports.order.len() > 8 {
            let oldest = imports.order.remove(0);
            imports.images.remove(&oldest);
        }
        parsed.preview
    }

    pub fn enqueue_pending_import(&self, parsed: ParsedImport) {
        let preview = self.stage_import(parsed);
        {
            let mut imports = lock(&self.imports);
            imports.pending.push(preview);
            if imports.pending.len() > 8 {
                imports.pending.remove(0);
            }
        }
        let _ = self.events.send(EditorEvent::ImportPending);
    }

    pub fn drain_pending_imports(&self) -> Vec<ImportPreview> {
        std::mem::take(&mut lock(&self.imports).pending)
    }

    pub fn staged_import_image(&self, import_id: &str, key: &str) -> Option<Vec<u8>> {
        lock(&self.imports).images.get(import_id)?.get(key).cloned()
    }

    pub fn commit_import_images(&self, import_id: &str) -> anyhow::Result<BTreeMap<String, String>> {
        let staged = {
            let mut imports = lock(&self.imports);
            imports.order.retain(|id| id != import_id);
            imports.images.remove(import_id).unwrap_or_default()
        };
        let mut mapped = BTreeMap::new();
        for (key, bytes) in staged {
            let (stored_path, _) = store_image(&self.paths.root, &bytes)?;
            mapped.insert(key, stored_path);
        }
        Ok(mapped)
    }

    pub fn discard_import(&self, import_id: &str) {
        let mut imports = lock(&self.imports);
        imports.order.retain(|id| id != import_id);
        imports.images.remove(import_id);
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<EditorEvent> {
        self.events.subscribe()
    }

    fn emit_devices(&self) {
        let _ = self.events.send(EditorEvent::DevicesChanged { devices: self.devices() });
    }

    pub fn shown(&self) -> watch::Receiver<Arc<Shown>> {
        self.shown.subscribe()
    }

    pub fn previews(&self, config: &Config) -> BTreeMap<String, Preview> {
        let mut previews = BTreeMap::new();
        for_each_button(config, &mut |button| {
            if let Some(image) = Source::of(button, &self.paths.root).and_then(|source| self.renderer.image(&source)) {
                previews.insert(button.id.clone(), Preview { id: image.id, covers: image.covers });
            }
        });
        previews
    }

    pub fn image(&self, image_id: &str) -> Option<Image> {
        self.renderer.find(image_id)
    }

    pub fn start_pairing(&self, port: u16) -> PairingInfo {
        let (code, expires) = lock(&self.pairing).start();
        let hosts: Vec<String> = local_addresses().iter().map(ToString::to_string).collect();
        PairingInfo {
            url: format!(
                "openstreamdeck://pair?id={}&host={}&port={port}&fp={}&code={code}",
                self.identity.id,
                hosts.join(","),
                self.identity.fingerprint()
            ),
            expires_at: expires.duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_secs()),
        }
    }

    pub fn cancel_pairing(&self) {
        lock(&self.pairing).cancel();
    }

    pub fn admit(&self, hello: &proto::Hello) -> Result<(Device, String), Reason> {
        let name = hello.device_name.trim();
        match &hello.credential {
            Some(Credential::Token(token)) => match lock(&self.devices).authenticate(token, name) {
                Ok(Some(device)) => Ok((device, String::new())),
                _ => Err(Reason::TokenInvalid),
            },
            Some(Credential::PairingCode(code)) => {
                // Keep the pairing code intact if saving devices.json fails.
                let mut pairing = lock(&self.pairing);
                if !pairing.matches(code) {
                    return Err(Reason::PairingCodeInvalid);
                }
                let name = if name.is_empty() { "Phone" } else { name };
                let result = lock(&self.devices).pair(name).map_err(|_| Reason::Unspecified);
                if result.is_ok() {
                    pairing.redeem(code);
                    drop(pairing);
                    self.emit_devices();
                }
                result
            }
            None => Err(Reason::Unspecified),
        }
    }

    pub fn devices(&self) -> Vec<DeviceInfo> {
        let connected: HashSet<String> =
            self.sessions.borrow().iter().map(|session| session.device_id.clone()).collect();
        lock(&self.devices)
            .list()
            .iter()
            .map(|device| DeviceInfo {
                id: device.id.clone(),
                name: device.name.clone(),
                paired_at: device.paired_at,
                last_connected_at: device.last_connected_at,
                connected: connected.contains(&device.id),
            })
            .collect()
    }

    pub fn remove_device(&self, id: &str) -> std::io::Result<bool> {
        let removed = lock(&self.devices).remove(id)?;
        for session in self.sessions.borrow().iter().filter(|session| session.device_id == id) {
            session.closed.cancel();
        }
        if removed {
            self.emit_devices();
        }
        Ok(removed)
    }

    pub fn sessions(&self) -> watch::Receiver<Vec<Session>> {
        self.sessions.subscribe()
    }

    pub fn connected_count(sessions: &[Session]) -> usize {
        sessions.iter().map(|session| &session.device_id).collect::<HashSet<_>>().len()
    }

    pub fn open_session(self: &Arc<Self>, device_id: String) -> SessionGuard {
        let session = Session {
            id: self.next_session.fetch_add(1, Ordering::Relaxed),
            device_id,
            closed: CancellationToken::new(),
        };
        self.sessions.send_modify(|sessions| sessions.push(session.clone()));
        self.emit_devices();
        SessionGuard { core: self.clone(), session }
    }

    pub async fn press(&self, button_id: &str) -> Result<(), String> {
        let config = self.config();
        let button = config.button(button_id).ok_or_else(|| self.lang.button_not_found().to_owned())?;
        let result = actions::run(self.os.clone(), self.lang, button).await;
        let _ = self.events.send(EditorEvent::ButtonPressed {
            button_id: button_id.to_owned(),
            ok: result.is_ok(),
            error: result.as_ref().err().cloned(),
        });
        result
    }

    pub async fn run_with_output(&self, button_id: &str) -> Result<Option<String>, String> {
        let config = self.config();
        let button = config.button(button_id).ok_or_else(|| self.lang.button_not_found().to_owned())?;
        actions::run_with_output(self.os.clone(), self.lang, button).await
    }

    fn snapshot(&self) -> RenderSnapshot {
        let state = lock(&self.state);
        RenderSnapshot {
            config: state.config.clone(),
            front_app: state.front_app.clone(),
            preview_profile: state.preview_profile.clone(),
            generation: state.generation,
        }
    }

    /// Renders the active profile outside `self.state` and commits only if no newer generation superseded it.
    fn publish_snapshot(&self, snapshot: RenderSnapshot) {
        let profile = snapshot
            .preview_profile
            .as_deref()
            .and_then(|id| snapshot.config.profile(id))
            .unwrap_or_else(|| snapshot.config.profile_for_app(snapshot.front_app.as_deref()));
        let profile_id = profile.id.clone();
        let mut images = HashMap::new();
        let grid = snapshot.config.profile_grid(profile);
        let shown = Shown {
            profile: proto::Profile {
                id: profile.id.clone(),
                name: profile.name.clone(),
                pages: self.pages(&profile.pages, &mut images),
            },
            grid: proto::GridSize { columns: grid.columns.into(), rows: grid.rows.into() },
            images,
        };
        let mut profile_changed = false;
        let committed = {
            let current_gen = self.published_generation.load(Ordering::Acquire);
            if snapshot.generation < current_gen {
                false
            } else {
                // Serialize watch updates against generation advancement.
                let state = lock(&self.state);
                if snapshot.generation < state.generation {
                    false
                } else {
                    self.published_generation.store(snapshot.generation, Ordering::Release);
                    self.shown.send_if_modified(|current| {
                        let changed = current.profile != shown.profile || current.grid != shown.grid;
                        if current.profile.id != shown.profile.id {
                            profile_changed = true;
                        }
                        if changed {
                            *current = Arc::new(shown);
                        }
                        changed
                    });
                    true
                }
            }
        };
        if committed && profile_changed {
            let _ = self.events.send(EditorEvent::ActiveProfileChanged { profile_id, front_app: snapshot.front_app });
        }
    }

    fn pages(&self, pages: &[config::Page], images: &mut HashMap<String, Bytes>) -> Vec<proto::Page> {
        pages
            .iter()
            .map(|page| proto::Page {
                buttons: page.buttons.iter().map(|button| self.button(button, images)).collect(),
            })
            .collect()
    }

    fn button(&self, button: &config::Button, images: &mut HashMap<String, Bytes>) -> proto::Button {
        let source = Source::of(button, &self.paths.root);
        let image = source.as_ref().and_then(|source| self.renderer.image(source));
        let image_fills = image.as_ref().is_some_and(|image| image.covers);
        proto::Button {
            id: button.id.clone(),
            title: button.title.clone(),
            image_fills,
            image_id: image
                .map(|image| {
                    images.insert(image.id.clone(), image.data);
                    image.id
                })
                .unwrap_or_default(),
            background_color: button.background_color.map(|color| color.0),
            slot: button.slot.into(),
            folder: button.folder.as_ref().map(|folder| proto::Folder { pages: self.pages(&folder.pages, images) }),
        }
    }

    fn sources(&self, config: &Config) -> HashSet<Source> {
        let mut sources = HashSet::new();
        for_each_button(config, &mut |button| sources.extend(Source::of(button, &self.paths.root)));
        sources
    }
}

pub struct SessionGuard {
    core: Arc<Core>,
    pub session: Session,
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        let id = self.session.id;
        self.core.sessions.send_modify(|sessions| sessions.retain(|session| session.id != id));
        self.core.emit_devices();
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error(transparent)]
    Invalid(#[from] Invalid),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

pub fn for_each_button<'a>(config: &'a Config, visit: &mut impl FnMut(&'a config::Button)) {
    fn walk<'a>(pages: &'a [config::Page], visit: &mut impl FnMut(&'a config::Button)) {
        for button in pages.iter().flat_map(|page| &page.buttons) {
            visit(button);
            if let Some(folder) = &button.folder {
                walk(&folder.pages, visit);
            }
        }
    }
    for profile in &config.profiles {
        walk(&profile.pages, visit);
    }
}

pub fn local_addresses() -> Vec<Ipv4Addr> {
    #[cfg(target_os = "windows")]
    if let Some(addresses) = crate::os::Native::local_addresses() {
        return addresses;
    }
    let mut addresses: Vec<Ipv4Addr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|interface| match interface.ip() {
            IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() => Some(ip),
            _ => None,
        })
        .collect();
    addresses.sort_by_key(|ip| (!ip.is_private(), *ip));
    addresses.dedup();
    addresses
}

/// Keeps an uploaded picture under images/ and says whether it is opaque, which makes it cover its key by default.
pub fn store_image(root: &Path, bytes: &[u8]) -> anyhow::Result<(String, bool)> {
    let (png, opaque) = images::normalize(bytes)?;
    let name = format!("{}.png", images::content_id(&png));
    let relative = format!("images/{name}");
    let path = root.join(&relative);
    if !path.exists() {
        write_atomically(&path, &png)?;
    }
    Ok((relative, opaque))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::os::Headless;

    #[test]
    fn recovers_corrupt_config_and_gcs_unused_images() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("images")).unwrap();
        fs::write(dir.path().join("config.json"), "broken").unwrap();
        fs::write(dir.path().join("images/orphan.png"), b"old").unwrap();

        let core = Core::open(Paths { root: dir.path().to_owned() }, Lang::En, Arc::new(Headless)).unwrap();
        assert_eq!(core.config().profiles.len(), 1);
        assert!(dir.path().join("config.invalid.json").exists());
        assert!(!dir.path().join("images/orphan.png").exists());
    }
}
