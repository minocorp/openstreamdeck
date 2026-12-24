use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    future::Future,
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard, Weak,
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
    },
    thread,
    time::{Duration, Instant, UNIX_EPOCH},
};

use bytes::Bytes;
use serde::Serialize;
use tokio::sync::{broadcast, watch};
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use crate::{
    core::{
        actions,
        config::{self, Action, Config, Invalid},
        devices::{Device, Devices, Pairing},
        fs::{kept_aside, set_aside, write_atomically},
        identity::Identity,
    },
    host::i18n::Lang,
    media::{
        face::Face,
        images::{self, Image, Renderer, Source},
    },
    net::proto::{self, hello::Credential, rejected::Reason},
    os::Os,
};

/// How often the microphone is read while a key that shows it is in sight, since it can be changed elsewhere.
const MICROPHONE_POLL: Duration = Duration::from_secs(1);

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
}

#[derive(Clone, Debug, PartialEq)]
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
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<config::Icon>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub image: Option<PreviewImage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional, as = "Option<String>")]
    pub background_color: Option<config::Color>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct PreviewImage {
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
    DevicesChanged {
        devices: Vec<DeviceInfo>,
    },
    ActiveProfileChanged {
        profile_id: String,
        front_app: Option<String>,
    },
    ButtonPressed {
        button_id: String,
        ok: bool,
        error: Option<String>,
    },
    /// Keys look different although the config is the same, as when the microphone is muted.
    PreviewsChanged {
        previews: BTreeMap<String, Preview>,
    },
    SettingsChanged {
        opens_at_login: bool,
        can_post_events: bool,
    },
    UpdateAvailable {
        version: Option<String>,
    },
}

#[derive(Clone)]
struct State {
    config: Arc<Config>,
    /// Counts saves, so that an editor cannot overwrite one it has not seen.
    revision: u64,
    front_app: Option<String>,
    preview_profile: Option<String>,
    mic_muted: bool,
    recovered_from: Option<String>,
}

impl State {
    fn active_profile(&self) -> &config::Profile {
        self.preview_profile
            .as_deref()
            .and_then(|id| self.config.profile(id))
            .unwrap_or_else(|| self.config.profile_for_app(self.front_app.as_deref()))
    }

    fn shows_microphone(&self) -> bool {
        has_microphone_key(&self.active_profile().pages)
    }
}

pub struct Core {
    pub lang: Lang,
    pub os: Arc<dyn Os>,
    pub identity: Identity,
    pub desktop_name: String,
    pub paths: Paths,
    config_write: Mutex<()>,
    state: Mutex<State>,
    /// Wakes the thread that draws what phones show, so that no caller waits for the drawing.
    redraw: SyncSender<()>,
    shown: watch::Sender<Option<Arc<Shown>>>,
    sessions: watch::Sender<Vec<Session>>,
    events: broadcast::Sender<EditorEvent>,
    devices: Mutex<Devices>,
    pairing: Mutex<Pairing>,
    available_update: Mutex<Option<String>>,
    renderer: Renderer,
    next_session: AtomicU64,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Core {
    pub fn open(paths: Paths, lang: Lang, os: Arc<dyn Os>) -> anyhow::Result<Arc<Core>> {
        fs::create_dir_all(paths.images())?;
        let new_config = || -> std::io::Result<Config> {
            let config = Config::new(lang.default_profile());
            config.save(&paths.config())?;
            Ok(config)
        };
        let config = match Config::load(&paths.config()) {
            Ok(Some(config)) => config,
            Ok(None) => new_config()?,
            Err(error) => {
                tracing::warn!("config.json is unreadable, keeping a copy: {error:#}");
                set_aside(&paths.config())?;
                new_config()?
            }
        };
        // A kept config may use any of the pictures. It is worth telling about while nothing has replaced it.
        let kept = kept_aside(&paths.config());
        if kept.is_none() {
            images::gc_unused_images(&paths.images(), &config);
        }
        let recovered_from = kept.filter(|_| config == Config::new(lang.default_profile()));
        let (redraw, woken) = mpsc::sync_channel(1);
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
                revision: 1,
                front_app: None,
                preview_profile: None,
                mic_muted: false,
                recovered_from,
            }),
            redraw,
            shown: watch::Sender::new(None),
            sessions: watch::Sender::new(Vec::new()),
            events: broadcast::channel(64).0,
            pairing: Mutex::default(),
            available_update: Mutex::new(None),
            next_session: AtomicU64::new(1),
        });
        let drawn = Arc::downgrade(&core);
        thread::Builder::new().name("keys".into()).spawn(move || draw(drawn, woken))?;
        Ok(core)
    }

    pub fn config(&self) -> Arc<Config> {
        lock(&self.state).config.clone()
    }

    /// The config and the number of the save it comes from.
    pub fn saved_config(&self) -> (Arc<Config>, u64) {
        let state = lock(&self.state);
        (state.config.clone(), state.revision)
    }

    /// The kept copy of a config that could not be read, while the deck is still the blank one that replaced it.
    pub fn recovered_from(&self) -> Option<String> {
        lock(&self.state).recovered_from.clone()
    }

    /// Saves `config` in place of save number `revision`.
    pub fn update_config(&self, mut config: Config, revision: u64) -> Result<(Arc<Config>, u64), ConfigError> {
        config.validate()?;
        config.normalize_hotkeys();
        // Held from the comparison until the state has the new config, so that saves cannot diverge.
        let _write_guard = lock(&self.config_write);
        if lock(&self.state).revision != revision {
            return Err(ConfigError::Stale);
        }
        config.save(&self.paths.config())?;
        let config = Arc::new(config);
        self.change(|state| {
            state.config = config.clone();
            state.revision += 1;
            state.recovered_from = None;
        });
        self.renderer.retain(&self.sources(&config));
        Ok((config, revision + 1))
    }

    pub fn set_front_app(&self, bundle_id: Option<String>) {
        if lock(&self.state).front_app != bundle_id {
            self.change(|state| state.front_app = bundle_id);
        }
    }

    pub fn set_preview_profile(&self, profile_id: Option<String>) {
        if lock(&self.state).preview_profile != profile_id {
            self.change(|state| state.preview_profile = profile_id);
        }
    }

    pub fn active_profile_id(&self) -> String {
        lock(&self.state).active_profile().id.clone()
    }

    fn change(&self, edit: impl FnOnce(&mut State)) {
        let switched = {
            let mut state = lock(&self.state);
            let before = state.active_profile().id.clone();
            edit(&mut state);
            let after = &state.active_profile().id;
            (*after != before).then(|| EditorEvent::ActiveProfileChanged {
                profile_id: after.clone(),
                front_app: state.front_app.clone(),
            })
        };
        if let Some(event) = switched {
            let _ = self.events.send(event);
        }
        // A full channel already has the drawing to come.
        let _ = self.redraw.try_send(());
    }

    /// Draws the active profile and hands it to the sessions if it looks different.
    fn publish(&self) {
        let state = lock(&self.state).clone();
        let profile = state.active_profile();
        let mut sources = HashSet::new();
        for_each_key(&profile.pages, &mut |button| {
            sources.extend(self.source(&self.face(button, state.mic_muted), button));
        });
        let drawn = self.renderer.images(&sources);
        let mut images = HashMap::new();
        let grid = state.config.grid;
        let shown = Shown {
            profile: proto::Profile {
                id: profile.id.clone(),
                name: profile.name.clone(),
                pages: self.pages(&profile.pages, state.mic_muted, &drawn, &mut images),
            },
            grid: proto::GridSize { columns: grid.columns.into(), rows: grid.rows.into() },
            images,
        };
        self.shown.send_if_modified(|current| {
            let changed =
                current.as_ref().is_none_or(|current| current.profile != shown.profile || current.grid != shown.grid);
            if changed {
                *current = Some(Arc::new(shown));
            }
            changed
        });
    }

    /// Whether somebody is looking at a key that shows the microphone.
    fn watches_microphone(&self) -> bool {
        let watched = !self.sessions.borrow().is_empty();
        let state = lock(&self.state);
        (watched || state.preview_profile.is_some()) && state.shows_microphone()
    }

    fn read_microphone(&self) {
        let muted = self.os.mic_muted().unwrap_or(false);
        if lock(&self.state).mic_muted == muted {
            return;
        }
        self.change(|state| state.mic_muted = muted);
        if self.events.receiver_count() > 0 {
            let previews = self.draw_previews(&self.config());
            let _ = self.events.send(EditorEvent::PreviewsChanged { previews });
        }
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

    pub fn subscribe_events(&self) -> broadcast::Receiver<EditorEvent> {
        self.events.subscribe()
    }

    fn emit_devices(&self) {
        let _ = self.events.send(EditorEvent::DevicesChanged { devices: self.devices() });
    }

    /// What phones show. Nothing until it has been drawn for the first time.
    pub fn shown(&self) -> watch::Receiver<Option<Arc<Shown>>> {
        self.shown.subscribe()
    }

    pub fn previews(&self, config: &Config) -> BTreeMap<String, Preview> {
        if config.profiles.iter().any(|profile| has_microphone_key(&profile.pages)) {
            self.read_microphone();
        }
        self.draw_previews(config)
    }

    fn draw_previews(&self, config: &Config) -> BTreeMap<String, Preview> {
        let mic_muted = lock(&self.state).mic_muted;
        let drawn = self.renderer.images(&self.sources(config));
        let mut previews = BTreeMap::new();
        for_each_button(config, &mut |button| {
            let face = self.face(button, mic_muted);
            let image = self
                .source(&face, button)
                .and_then(|source| drawn.get(&source))
                .map(|image| PreviewImage { id: image.id.clone(), covers: image.covers });
            let Face { title, icon, background_color } = face;
            previews.insert(button.id.clone(), Preview { title, icon, image, background_color });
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

    /// Presses a key. The action starts at once and belongs to the computer: it runs to its end whether or not
    /// anyone still waits for the returned result.
    pub fn press(self: &Arc<Self>, button_id: String) -> impl Future<Output = Result<(), String>> + Send + use<> {
        let core = self.clone();
        self.detach(async move {
            let result = core.act(&button_id, false).await.map(drop);
            let _ = core.events.send(EditorEvent::ButtonPressed {
                button_id,
                ok: result.is_ok(),
                error: result.as_ref().err().cloned(),
            });
            result
        })
    }

    /// Like [`Core::press`], returning what the key's commands print.
    pub fn run_with_output(
        self: &Arc<Self>,
        button_id: String,
    ) -> impl Future<Output = Result<Option<String>, String>> + Send + use<> {
        let core = self.clone();
        self.detach(async move { core.act(&button_id, true).await })
    }

    fn detach<T, W>(&self, work: W) -> impl Future<Output = Result<T, String>> + Send + use<T, W>
    where
        T: Send + 'static,
        W: Future<Output = Result<T, String>> + Send + 'static,
    {
        let lang = self.lang;
        let task = tokio::spawn(work);
        async move { task.await.unwrap_or_else(|_| Err(lang.could_not_start().to_owned())) }
    }

    async fn act(self: &Arc<Self>, button_id: &str, capture_output: bool) -> Result<Option<String>, String> {
        let config = self.config();
        let button = config.button(button_id).ok_or_else(|| self.lang.button_not_found().to_owned())?;
        let action = button.action.as_ref();
        let result = actions::run(self.os.clone(), self.lang, action, capture_output).await;
        if action.is_some_and(changes_microphone) {
            let core = self.clone();
            let _ = tokio::task::spawn_blocking(move || core.read_microphone()).await;
        }
        result
    }

    fn pages(
        &self,
        pages: &[config::Page],
        mic_muted: bool,
        drawn: &HashMap<Source, Image>,
        images: &mut HashMap<String, Bytes>,
    ) -> Vec<proto::Page> {
        pages
            .iter()
            .map(|page| proto::Page {
                buttons: page.buttons.iter().map(|button| self.button(button, mic_muted, drawn, images)).collect(),
            })
            .collect()
    }

    fn button(
        &self,
        button: &config::Button,
        mic_muted: bool,
        drawn: &HashMap<Source, Image>,
        images: &mut HashMap<String, Bytes>,
    ) -> proto::Button {
        let face = self.face(button, mic_muted);
        let image = self.source(&face, button).and_then(|source| drawn.get(&source));
        if let Some(image) = image {
            images.insert(image.id.clone(), image.data.clone());
        }
        proto::Button {
            id: button.id.clone(),
            title: face.title,
            image_fills: image.is_some_and(|image| image.covers),
            image_id: image.map(|image| image.id.clone()).unwrap_or_default(),
            background_color: face.background_color.map(|color| color.0),
            slot: button.slot.into(),
            folder: button
                .folder
                .as_ref()
                .map(|folder| proto::Folder { pages: self.pages(&folder.pages, mic_muted, drawn, images) }),
        }
    }

    fn face(&self, button: &config::Button, mic_muted: bool) -> Face {
        Face::of(button, self.lang, self.os.platform(), mic_muted)
    }

    fn source(&self, face: &Face, button: &config::Button) -> Option<Source> {
        Source::of(face, button.action.as_ref(), &self.paths.root)
    }

    fn sources(&self, config: &Config) -> HashSet<Source> {
        let mic_muted = lock(&self.state).mic_muted;
        let mut sources = HashSet::new();
        for_each_button(config, &mut |button| sources.extend(self.source(&self.face(button, mic_muted), button)));
        sources
    }
}

/// Publishes what phones show whenever it may have changed, until the core is gone.
fn draw(core: Weak<Core>, woken: Receiver<()>) {
    if let Some(core) = core.upgrade() {
        let shows_microphone = lock(&core.state).shows_microphone();
        if shows_microphone {
            core.read_microphone();
        }
        core.publish();
    }
    let mut next_poll = Instant::now() + MICROPHONE_POLL;
    loop {
        let changed = match woken.recv_timeout(next_poll.saturating_duration_since(Instant::now())) {
            Ok(()) => true,
            Err(RecvTimeoutError::Timeout) => false,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        let Some(core) = core.upgrade() else {
            return;
        };
        if changed {
            core.publish();
        }
        if Instant::now() >= next_poll {
            if core.watches_microphone() {
                core.read_microphone();
            }
            next_poll = Instant::now() + MICROPHONE_POLL;
        }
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
    #[error("the config was changed elsewhere")]
    Stale,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

pub fn for_each_button<'a>(config: &'a Config, visit: &mut impl FnMut(&'a config::Button)) {
    for profile in &config.profiles {
        for_each_key(&profile.pages, visit);
    }
}

fn for_each_key<'a>(pages: &'a [config::Page], visit: &mut impl FnMut(&'a config::Button)) {
    for button in pages.iter().flat_map(|page| &page.buttons) {
        visit(button);
        if let Some(folder) = &button.folder {
            for_each_key(&folder.pages, visit);
        }
    }
}

fn has_microphone_key(pages: &[config::Page]) -> bool {
    let mut found = false;
    for_each_key(pages, &mut |button| found |= button.action == Some(Action::MicMute));
    found
}

fn changes_microphone(action: &Action) -> bool {
    match action {
        Action::MicMute => true,
        Action::Steps { steps } => steps.iter().any(changes_microphone),
        _ => false,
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

    fn open(root: &Path) -> Arc<Core> {
        Core::open(Paths { root: root.to_owned() }, Lang::En, Arc::new(Headless)).unwrap()
    }

    #[test]
    fn keeps_every_picture_and_every_unreadable_config() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("images")).unwrap();
        fs::write(dir.path().join("images/picture.png"), b"mine").unwrap();
        fs::write(dir.path().join("config.json"), "first").unwrap();

        let core = open(dir.path());
        assert_eq!(core.config().profiles.len(), 1);
        assert_eq!(core.recovered_from().as_deref(), Some("config.invalid.json"));
        // Said again until the blank deck is replaced, with the pictures still there.
        assert_eq!(open(dir.path()).recovered_from().as_deref(), Some("config.invalid.json"));
        assert!(dir.path().join("images/picture.png").exists());

        fs::write(dir.path().join("config.json"), "second").unwrap();
        let core = open(dir.path());
        assert_eq!(fs::read_to_string(dir.path().join("config.invalid.json")).unwrap(), "first");
        assert_eq!(fs::read_to_string(dir.path().join("config.invalid-2.json")).unwrap(), "second");
        assert!(dir.path().join("images/picture.png").exists());

        let mut config = Config::clone(&core.config());
        config.profiles[0].name = "Mine again".into();
        core.update_config(config, 1).unwrap();
        assert_eq!(core.recovered_from(), None);
        assert_eq!(open(dir.path()).recovered_from(), None);
        assert!(dir.path().join("images/picture.png").exists());
    }

    #[test]
    fn collects_unused_pictures_only_at_startup() {
        let dir = tempfile::tempdir().unwrap();
        let picture = dir.path().join("images/picture.png");
        let core = open(dir.path());
        fs::write(&picture, b"of a key that undo can bring back").unwrap();
        core.update_config(Config::clone(&core.config()), 1).unwrap();
        assert!(picture.exists());
        open(dir.path());
        assert!(!picture.exists());
    }

    #[test]
    fn saves_only_over_the_revision_it_was_made_from() {
        let dir = tempfile::tempdir().unwrap();
        let core = open(dir.path());
        let config = Config::clone(&core.config());
        assert_eq!(core.update_config(config.clone(), 1).unwrap().1, 2);
        assert!(matches!(core.update_config(config, 1), Err(ConfigError::Stale)));
    }
}
