use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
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
    actions,
    config::{self, Config, Invalid},
    devices::{Device, Devices, Pairing},
    i18n::Lang,
    identity::Identity,
    images::{Image, Renderer, Source},
    os::Os,
    proto::{self, hello::Credential, rejected::Reason},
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

#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
pub struct PairingInfo {
    pub url: String,
    #[ts(type = "number")]
    pub expires_at: u64,
}

#[derive(Clone, Debug, Serialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(export)]
pub enum EditorEvent {
    DevicesChanged { devices: Vec<DeviceInfo> },
    ActiveProfileChanged { profile_id: String, front_app: Option<String> },
    ButtonPressed { button_id: String, ok: bool, error: Option<String> },
}

struct State {
    config: Arc<Config>,
    front_app: Option<String>,
    preview_profile: Option<String>,
}

pub struct Core {
    pub lang: Lang,
    pub os: Arc<dyn Os>,
    pub identity: Identity,
    pub desktop_name: String,
    pub paths: Paths,
    state: Mutex<State>,
    shown: watch::Sender<Arc<Shown>>,
    sessions: watch::Sender<Vec<Session>>,
    events: broadcast::Sender<EditorEvent>,
    devices: Mutex<Devices>,
    pairing: Mutex<Pairing>,
    renderer: Renderer,
    next_session: AtomicU64,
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
                fs::rename(paths.config(), paths.root.join("config.invalid.json"))?;
                let config = Config::new(lang.default_profile());
                config.save(&paths.config())?;
                config
            }
        };
        let core = Arc::new(Core {
            lang,
            identity: Identity::load_or_create(&paths.identity())?,
            devices: Mutex::new(Devices::load(&paths.devices())?),
            desktop_name: os.computer_name(),
            renderer: Renderer::new(os.clone()),
            os,
            paths,
            state: Mutex::new(State { config: Arc::new(config), front_app: None, preview_profile: None }),
            shown: watch::Sender::new(Arc::default()),
            sessions: watch::Sender::new(Vec::new()),
            events: broadcast::channel(64).0,
            pairing: Mutex::default(),
            next_session: AtomicU64::new(1),
        });
        core.publish(&core.state.lock().unwrap());
        Ok(core)
    }

    pub fn config(&self) -> Arc<Config> {
        self.state.lock().unwrap().config.clone()
    }

    pub fn update_config(&self, config: Config) -> Result<Arc<Config>, ConfigError> {
        config.validate()?;
        config.save(&self.paths.config())?;
        let config = Arc::new(config);
        let mut state = self.state.lock().unwrap();
        state.config = config.clone();
        self.publish(&state);
        self.renderer.retain(&self.sources(&config));
        Ok(config)
    }

    pub fn set_front_app(&self, bundle_id: Option<String>) {
        let mut state = self.state.lock().unwrap();
        if state.front_app != bundle_id {
            state.front_app = bundle_id;
            self.publish(&state);
        }
    }

    pub fn set_preview_profile(&self, profile_id: Option<String>) {
        let mut state = self.state.lock().unwrap();
        if state.preview_profile != profile_id {
            state.preview_profile = profile_id;
            self.publish(&state);
        }
    }

    pub fn active_profile_id(&self) -> String {
        self.shown.borrow().profile.id.clone()
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<EditorEvent> {
        self.events.subscribe()
    }

    fn emit_devices(&self) {
        let _ = self.events.send(EditorEvent::DevicesChanged { devices: self.devices() });
    }

    pub fn refresh_images(&self) {
        self.renderer.refresh();
        self.publish(&self.state.lock().unwrap());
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
        let (code, expires) = self.pairing.lock().unwrap().start();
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
        self.pairing.lock().unwrap().cancel();
    }

    pub fn admit(&self, hello: &proto::Hello) -> Result<(Device, String), Reason> {
        let name = hello.device_name.trim();
        match &hello.credential {
            Some(Credential::Token(token)) => match self.devices.lock().unwrap().authenticate(token, name) {
                Ok(Some(device)) => Ok((device, String::new())),
                _ => Err(Reason::TokenInvalid),
            },
            Some(Credential::PairingCode(code)) if self.pairing.lock().unwrap().redeem(code) => {
                let name = if name.is_empty() { "Phone" } else { name };
                let result = self.devices.lock().unwrap().pair(name).map_err(|_| Reason::PairingCodeInvalid);
                if result.is_ok() {
                    self.emit_devices();
                }
                result
            }
            Some(Credential::PairingCode(_)) => Err(Reason::PairingCodeInvalid),
            None => Err(Reason::Unspecified),
        }
    }

    pub fn devices(&self) -> Vec<DeviceInfo> {
        let connected: HashSet<String> =
            self.sessions.borrow().iter().map(|session| session.device_id.clone()).collect();
        self.devices
            .lock()
            .unwrap()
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
        let removed = self.devices.lock().unwrap().remove(id)?;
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

    fn publish(&self, state: &State) {
        let profile = state
            .preview_profile
            .as_deref()
            .and_then(|id| state.config.profile(id))
            .unwrap_or_else(|| state.config.profile_for_app(state.front_app.as_deref()));
        let profile_id = profile.id.clone();
        let mut images = HashMap::new();
        let grid = state.config.grid;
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
        if profile_changed {
            let _ =
                self.events.send(EditorEvent::ActiveProfileChanged { profile_id, front_app: state.front_app.clone() });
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

fn for_each_button<'a>(config: &'a Config, visit: &mut impl FnMut(&'a config::Button)) {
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
    let (png, opaque) = crate::images::normalize(bytes)?;
    let name = format!("{}.png", crate::images::content_id(&png));
    let relative = format!("images/{name}");
    let path = root.join(&relative);
    if !path.exists() {
        config::write_atomically(&path, &png)?;
    }
    Ok((relative, opaque))
}
