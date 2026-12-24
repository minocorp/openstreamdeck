use std::{collections::HashSet, fmt, fs, io, path::Path};

use serde::{Deserialize, Deserializer, Serialize, Serializer, de};
use ts_rs::TS;

use crate::{
    core::{
        fs::{is_safe_relative_path, write_atomically},
        keys::Hotkey,
    },
    media::icons,
};

pub const VERSION: u32 = 1;
pub const DEFAULT_PORT: u16 = 33250;
pub const MAX_STEPS: usize = 50;
pub const MAX_WAIT_MILLISECONDS: u32 = 60_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Config {
    pub version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub port: Option<u16>,
    #[serde(default)]
    pub grid: Grid,
    pub default_profile_id: String,
    pub profiles: Vec<Profile>,
}

/// The cells of every page, folders included. Configs from before grids were chosen use the default 5x3.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Grid {
    #[ts(type = "number")]
    pub columns: u8,
    #[ts(type = "number")]
    pub rows: u8,
}

impl Grid {
    pub const SIDES: std::ops::RangeInclusive<u8> = 2..=8;

    pub fn cells(self) -> usize {
        usize::from(self.columns) * usize::from(self.rows)
    }
}

impl Default for Grid {
    fn default() -> Grid {
        Grid { columns: 5, rows: 3 }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Profile {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub auto_switch: Option<AutoSwitch>,
    pub pages: Vec<Page>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AutoSwitch {
    pub apps: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Page {
    #[serde(default)]
    pub buttons: Vec<Button>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Button {
    pub id: String,
    #[ts(type = "number")]
    pub slot: u8,
    #[serde(default)]
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub icon: Option<Icon>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, as = "Option<String>")]
    pub background_color: Option<Color>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub action: Option<Action>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub folder: Option<Folder>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Folder {
    pub pages: Vec<Page>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(export)]
pub enum Icon {
    Builtin {
        name: String,
    },
    AppIcon,
    Emoji {
        value: String,
    },
    Image {
        path: String,
        /// Covers the whole key instead of sitting on it as an icon.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        #[ts(optional, as = "Option<bool>")]
        fill: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(export)]
pub enum Action {
    Hotkey {
        keys: String,
    },
    Open {
        target: String,
    },
    Text {
        text: String,
    },
    Media {
        key: MediaKey,
    },
    MacosShortcut {
        name: String,
    },
    Shell {
        command: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        working_directory: Option<String>,
    },
    /// Turns the computer's microphone off, or on again.
    MicMute,
    /// Runs actions one after another and stops at the first that fails.
    Steps {
        steps: Vec<Action>,
    },
    /// Holds the next step back. Only a step can be one.
    Wait {
        #[ts(type = "number")]
        milliseconds: u32,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MediaKey {
    PlayPause,
    NextTrack,
    PreviousTrack,
    VolumeUp,
    VolumeDown,
    Mute,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Color(pub u32);

impl fmt::Display for Color {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "#{:06X}", self.0)
    }
}

impl Serialize for Color {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Color {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        text.strip_prefix('#')
            .filter(|hex| hex.len() == 6)
            .and_then(|hex| u32::from_str_radix(hex, 16).ok())
            .map(Color)
            .ok_or_else(|| de::Error::custom(format!("expected #RRGGBB, got {text}")))
    }
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum Invalid {
    #[error("unsupported config version {0}")]
    Version(u32),
    #[error("the grid needs 2 to 8 columns and rows, not {0}x{1}")]
    Grid(u8, u8),
    #[error("there are no profiles")]
    NoProfiles,
    #[error("an id is empty")]
    EmptyId,
    #[error("id {0} is used more than once")]
    DuplicateId(String),
    #[error("default profile {0} does not exist")]
    MissingDefault(String),
    #[error("{0} has no pages")]
    NoPages(String),
    #[error("button {0} is placed outside the grid")]
    SlotOutOfRange(String),
    #[error("button {0} shares its slot with another button")]
    DuplicateSlot(String),
    #[error("button {0} has both an action and a folder")]
    ActionAndFolder(String),
    #[error("button {id}: {reason}")]
    Hotkey { id: String, reason: crate::core::keys::Error },
    #[error("button {0} has steps inside a step")]
    NestedSteps(String),
    #[error("button {0} waits outside of its steps")]
    WaitOutsideSteps(String),
    #[error("button {0} has more than {MAX_STEPS} steps")]
    TooManySteps(String),
    #[error("button {0} waits longer than a minute")]
    WaitTooLong(String),
    #[error("button {0} uses an unknown icon")]
    UnknownIcon(String),
    #[error("button {0} uses an invalid image path")]
    InvalidImagePath(String),
}

impl Config {
    pub fn new(default_profile_name: &str) -> Config {
        Config {
            version: VERSION,
            port: None,
            grid: Grid::default(),
            default_profile_id: "default".into(),
            profiles: vec![Profile {
                id: "default".into(),
                name: default_profile_name.into(),
                auto_switch: None,
                pages: vec![Page::default()],
            }],
        }
    }

    pub fn load(path: &Path) -> anyhow::Result<Option<Config>> {
        match fs::read(path) {
            Ok(bytes) => {
                let mut config: Config = serde_json::from_slice(&bytes)?;
                config.validate()?;
                config.normalize_hotkeys();
                Ok(Some(config))
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        let mut config = self.clone();
        config.sort_by_slot();
        config.normalize_hotkeys();
        let mut json = serde_json::to_vec_pretty(&config)?;
        json.push(b'\n');
        write_atomically(path, &json)
    }

    pub fn port(&self) -> u16 {
        self.port.unwrap_or(DEFAULT_PORT)
    }

    pub fn profile(&self, id: &str) -> Option<&Profile> {
        self.profiles.iter().find(|profile| profile.id == id)
    }

    pub fn profile_for_app(&self, bundle_id: Option<&str>) -> &Profile {
        bundle_id
            .and_then(|bundle| {
                self.profiles.iter().find(|profile| {
                    profile.auto_switch.as_ref().is_some_and(|switch| {
                        switch.apps.iter().any(|app| {
                            if cfg!(target_os = "windows") { app.eq_ignore_ascii_case(bundle) } else { app == bundle }
                        })
                    })
                })
            })
            .or_else(|| self.profile(&self.default_profile_id))
            .unwrap_or(&self.profiles[0])
    }

    pub fn button(&self, id: &str) -> Option<&Button> {
        fn find<'a>(pages: &'a [Page], id: &str) -> Option<&'a Button> {
            pages.iter().flat_map(|page| &page.buttons).find_map(|button| {
                if button.id == id {
                    Some(button)
                } else {
                    button.folder.as_ref().and_then(|folder| find(&folder.pages, id))
                }
            })
        }
        self.profiles.iter().find_map(|profile| find(&profile.pages, id))
    }

    pub fn normalize_hotkeys(&mut self) {
        fn normalize(action: &mut Action) {
            match action {
                Action::Hotkey { keys } => {
                    if let Ok(parsed) = keys.parse::<Hotkey>() {
                        *keys = parsed.to_string();
                    }
                }
                Action::Steps { steps } => steps.iter_mut().for_each(normalize),
                _ => {}
            }
        }
        fn walk(pages: &mut [Page]) {
            for page in pages {
                for button in &mut page.buttons {
                    if let Some(action) = &mut button.action {
                        normalize(action);
                    }
                    if let Some(folder) = &mut button.folder {
                        walk(&mut folder.pages);
                    }
                }
            }
        }
        for profile in &mut self.profiles {
            walk(&mut profile.pages);
        }
    }

    fn sort_by_slot(&mut self) {
        fn sort(pages: &mut [Page]) {
            for page in pages {
                page.buttons.sort_by_key(|button| button.slot);
                for folder in page.buttons.iter_mut().filter_map(|button| button.folder.as_mut()) {
                    sort(&mut folder.pages);
                }
            }
        }
        for profile in &mut self.profiles {
            sort(&mut profile.pages);
        }
    }

    pub fn validate(&self) -> Result<(), Invalid> {
        if self.version != VERSION {
            return Err(Invalid::Version(self.version));
        }
        if !Grid::SIDES.contains(&self.grid.columns) || !Grid::SIDES.contains(&self.grid.rows) {
            return Err(Invalid::Grid(self.grid.columns, self.grid.rows));
        }
        if self.profiles.is_empty() {
            return Err(Invalid::NoProfiles);
        }
        let mut profile_ids = HashSet::new();
        let mut button_ids = HashSet::new();
        for profile in &self.profiles {
            claim(&mut profile_ids, &profile.id)?;
            validate_pages(&profile.pages, &profile.name, 0, self.grid.cells(), &mut button_ids)?;
        }
        if !profile_ids.contains(self.default_profile_id.as_str()) {
            return Err(Invalid::MissingDefault(self.default_profile_id.clone()));
        }
        Ok(())
    }
}

fn claim<'a>(ids: &mut HashSet<&'a str>, id: &'a str) -> Result<(), Invalid> {
    if id.is_empty() {
        return Err(Invalid::EmptyId);
    }
    if !ids.insert(id) {
        return Err(Invalid::DuplicateId(id.to_owned()));
    }
    Ok(())
}

fn validate_pages<'a>(
    pages: &'a [Page],
    owner: &str,
    first_slot: u8,
    cells: usize,
    ids: &mut HashSet<&'a str>,
) -> Result<(), Invalid> {
    if pages.is_empty() {
        return Err(Invalid::NoPages(owner.to_owned()));
    }
    for page in pages {
        let mut slots = HashSet::new();
        for button in &page.buttons {
            claim(ids, &button.id)?;
            if usize::from(button.slot) >= cells || button.slot < first_slot {
                return Err(Invalid::SlotOutOfRange(button.id.clone()));
            }
            if !slots.insert(button.slot) {
                return Err(Invalid::DuplicateSlot(button.id.clone()));
            }
            validate_button(button)?;
            if let Some(folder) = &button.folder {
                validate_pages(&folder.pages, &button.id, 1, cells, ids)?;
            }
        }
    }
    Ok(())
}

fn validate_step(action: &Action, id: &str) -> Result<(), Invalid> {
    match action {
        Action::Hotkey { keys } => {
            keys.parse::<Hotkey>().map(drop).map_err(|reason| Invalid::Hotkey { id: id.to_owned(), reason })
        }
        Action::Steps { .. } => Err(Invalid::NestedSteps(id.to_owned())),
        Action::Wait { milliseconds } if *milliseconds > MAX_WAIT_MILLISECONDS => {
            Err(Invalid::WaitTooLong(id.to_owned()))
        }
        _ => Ok(()),
    }
}

fn validate_button(button: &Button) -> Result<(), Invalid> {
    if button.action.is_some() && button.folder.is_some() {
        return Err(Invalid::ActionAndFolder(button.id.clone()));
    }
    match &button.action {
        Some(Action::Steps { steps }) if steps.len() > MAX_STEPS => {
            return Err(Invalid::TooManySteps(button.id.clone()));
        }
        Some(Action::Steps { steps }) => steps.iter().try_for_each(|step| validate_step(step, &button.id))?,
        Some(Action::Wait { .. }) => return Err(Invalid::WaitOutsideSteps(button.id.clone())),
        Some(action) => validate_step(action, &button.id)?,
        None => {}
    }
    match &button.icon {
        Some(Icon::Builtin { name }) if !icons::contains(name) => {
            return Err(Invalid::UnknownIcon(button.id.clone()));
        }
        Some(Icon::Image { path, .. }) if !is_safe_relative_path(path) => {
            return Err(Invalid::InvalidImagePath(button.id.clone()));
        }
        _ => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r##"{
      "version": 1,
      "default_profile_id": "p_default",
      "profiles": [
        {
          "id": "p_default",
          "name": "Default",
          "pages": [
            {
              "buttons": [
                { "id": "b_capture", "slot": 0, "title": "Capture", "icon": { "type": "builtin", "name": "camera" }, "background_color": "#1E6EF4", "action": { "type": "hotkey", "keys": "cmd+shift+4" } },
                { "id": "b_figma", "slot": 1, "title": "Figma", "icon": { "type": "app_icon" }, "action": { "type": "open", "target": "/Applications/Figma.app" } },
                { "id": "b_deploy", "slot": 2, "title": "Deploy", "icon": { "type": "emoji", "value": "🚀" }, "action": { "type": "shell", "command": "make deploy", "working_directory": "~/code/app" } },
                { "id": "b_media", "slot": 4, "title": "Media", "icon": { "type": "builtin", "name": "music-notes" }, "folder": { "pages": [ { "buttons": [ { "id": "b_play", "slot": 1, "title": "Play", "action": { "type": "media", "key": "play_pause" } } ] } ] } }
              ]
            }
          ]
        },
        { "id": "p_figma", "name": "Figma", "auto_switch": { "apps": ["com.figma.Desktop"] }, "pages": [ { "buttons": [] } ] }
      ]
    }"##;

    fn sample() -> Config {
        serde_json::from_str(&SAMPLE.replace("cmd+shift+4", &format!("{}+shift+4", crate::core::keys::META))).unwrap()
    }

    #[test]
    fn reads_the_documented_format() {
        let config = sample();
        assert_eq!(config.validate(), Ok(()));
        assert_eq!(config.button("b_capture").unwrap().background_color, Some(Color(0x1E6EF4)));
        assert_eq!(config.button("b_play").unwrap().action, Some(Action::Media { key: MediaKey::PlayPause }));
        assert_eq!(config.port(), DEFAULT_PORT);
    }

    #[test]
    fn round_trips_through_json() {
        let config = sample();
        let json = serde_json::to_string(&config).unwrap();
        assert!(json.contains(r##""background_color":"#1E6EF4""##));
        assert!(!json.contains("auto_switch\":null"));
        assert_eq!(serde_json::from_str::<Config>(&json).unwrap(), config);
    }

    #[test]
    fn picks_profiles_by_front_app() {
        let config = sample();
        assert_eq!(config.profile_for_app(Some("com.figma.Desktop")).id, "p_figma");
        assert_eq!(config.profile_for_app(Some("com.apple.finder")).id, "p_default");
        assert_eq!(config.profile_for_app(None).id, "p_default");
    }

    #[test]
    fn loads_cross_platform_meta_hotkeys() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        let other_meta = if cfg!(windows) { "cmd" } else { "win" };
        fs::write(&path, SAMPLE.replace("cmd+shift+4", &format!("{other_meta}+shift+4"))).unwrap();
        let loaded = Config::load(&path).unwrap().unwrap();
        assert_eq!(
            loaded.button("b_capture").unwrap().action,
            Some(Action::Hotkey { keys: format!("{}+shift+4", crate::core::keys::META) })
        );
    }

    #[test]
    fn rejects_inconsistent_configs() {
        let mut config = sample();
        let capture = config.profiles[0].pages[0].buttons[0].clone();
        config.profiles[1].pages[0].buttons.push(capture);
        assert_eq!(config.validate(), Err(Invalid::DuplicateId("b_capture".into())));

        let mut config = sample();
        config.default_profile_id = "nope".into();
        assert_eq!(config.validate(), Err(Invalid::MissingDefault("nope".into())));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[1].slot = 0;
        assert_eq!(config.validate(), Err(Invalid::DuplicateSlot("b_figma".into())));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[1].slot = 15;
        assert_eq!(config.validate(), Err(Invalid::SlotOutOfRange("b_figma".into())));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[3].folder.as_mut().unwrap().pages[0].buttons[0].slot = 0;
        assert_eq!(config.validate(), Err(Invalid::SlotOutOfRange("b_play".into())));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[3].action = Some(Action::Text { text: "x".into() });
        assert_eq!(config.validate(), Err(Invalid::ActionAndFolder("b_media".into())));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[0].action =
            Some(Action::Hotkey { keys: format!("{}+nope", crate::core::keys::META) });
        assert!(matches!(config.validate(), Err(Invalid::Hotkey { .. })));

        let mut config = sample();
        config.profiles[0].pages[0].buttons[0].icon = Some(Icon::Builtin { name: "nope".into() });
        assert_eq!(config.validate(), Err(Invalid::UnknownIcon("b_capture".into())));

        for bad in ["../secret.png", "/etc/passwd", "~/photo.png", ""] {
            let mut config = sample();
            config.profiles[0].pages[0].buttons[0].icon = Some(Icon::Image { path: bad.into(), fill: false });
            assert_eq!(config.validate(), Err(Invalid::InvalidImagePath("b_capture".into())), "{bad}");
        }
    }

    #[test]
    fn lays_pages_out_on_the_chosen_grid() {
        let mut config = sample();
        assert_eq!(config.grid, Grid { columns: 5, rows: 3 });
        assert!(serde_json::to_string(&config).unwrap().contains(r#""grid":{"columns":5,"rows":3}"#));

        config.profiles[0].pages[0].buttons[1].slot = 15;
        assert_eq!(config.validate(), Err(Invalid::SlotOutOfRange("b_figma".into())));
        config.grid = Grid { columns: 8, rows: 4 };
        assert_eq!(config.validate(), Ok(()));
        config.profiles[0].pages[0].buttons[1].slot = 32;
        assert_eq!(config.validate(), Err(Invalid::SlotOutOfRange("b_figma".into())));

        for (columns, rows) in [(1, 3), (5, 9), (0, 0)] {
            config.grid = Grid { columns, rows };
            assert_eq!(config.validate(), Err(Invalid::Grid(columns, rows)));
        }
    }

    #[test]
    fn pictures_cover_the_key_only_when_asked() {
        let icon: Icon = serde_json::from_str(r#"{ "type": "image", "path": "images/a.png" }"#).unwrap();
        assert_eq!(icon, Icon::Image { path: "images/a.png".into(), fill: false });
        assert_eq!(serde_json::to_string(&icon).unwrap(), r#"{"type":"image","path":"images/a.png"}"#);
        let cover = Icon::Image { path: "images/a.png".into(), fill: true };
        assert_eq!(serde_json::to_string(&cover).unwrap(), r#"{"type":"image","path":"images/a.png","fill":true}"#);
    }

    #[test]
    fn rejects_malformed_colors() {
        let json = SAMPLE.replace("#1E6EF4", "blue");
        assert!(serde_json::from_str::<Config>(&json).is_err());
    }

    #[test]
    fn saves_and_loads() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        assert!(Config::load(&path).unwrap().is_none());
        sample().save(&path).unwrap();
        assert_eq!(Config::load(&path).unwrap(), Some(sample()));
    }
}
