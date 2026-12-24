#![allow(dead_code)]

use std::{
    path::Path,
    process::Command,
    sync::{Arc, Mutex},
};

use image::RgbaImage;
use openstreamdeck::{
    core::{
        app::{Core, Paths},
        config::{Config, MediaKey},
        keys::Hotkey,
    },
    host::i18n::Lang,
    os::{Failure, InstalledApp, Os, RunningApp},
};

#[derive(Default)]
pub struct Recorder {
    pub log: Mutex<Vec<String>>,
    pub microphone: Mutex<Option<bool>>,
}

impl Recorder {
    pub fn take(&self) -> Vec<String> {
        std::mem::take(&mut self.log.lock().unwrap())
    }

    fn record(&self, entry: String) -> Result<(), Failure> {
        self.log.lock().unwrap().push(entry);
        Ok(())
    }
}

impl Os for Recorder {
    fn computer_name(&self) -> String {
        "Test Mac".into()
    }
    fn can_post_events(&self) -> bool {
        true
    }
    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure> {
        self.record(format!("hotkey {hotkey}"))
    }
    fn text(&self, text: &str) -> Result<(), Failure> {
        self.record(format!("text {text}"))
    }
    fn media(&self, key: MediaKey) -> Result<(), Failure> {
        self.record(format!("media {key:?}"))
    }
    fn mic_muted(&self) -> Option<bool> {
        *self.microphone.lock().unwrap()
    }
    fn set_mic_muted(&self, muted: bool) -> Result<(), Failure> {
        *self.microphone.lock().unwrap() = Some(muted);
        self.record(format!("microphone muted {muted}"))
    }
    fn shell(&self, command: &str) -> Command {
        let mut shell = Command::new(if cfg!(windows) { "powershell" } else { "/bin/sh" });
        if cfg!(windows) {
            shell.args(["-NoProfile", "-Command", command]);
        } else {
            shell.args(["-c", command]);
        }
        shell
    }
    fn open(&self, _: &str) -> Result<(), Failure> {
        Err(Failure::Unsupported)
    }
    fn shortcut(&self, _: &str) -> Option<Command> {
        None
    }
    fn shortcuts(&self) -> Vec<String> {
        vec!["Morning".into()]
    }
    fn emoji(&self, _: &str, size: u32) -> Option<RgbaImage> {
        Some(RgbaImage::from_pixel(size, size, image::Rgba([255, 128, 0, 255])))
    }
    fn app_icon(&self, _: &str, _: u32) -> Option<RgbaImage> {
        None
    }
    fn running_apps(&self) -> Vec<RunningApp> {
        vec![RunningApp { bundle_id: "com.figma.Desktop".into(), name: "Figma".into() }]
    }
    fn installed_apps(&self) -> Vec<InstalledApp> {
        vec![InstalledApp {
            name: "Figma".into(),
            path: "/Applications/Figma.app".into(),
            bundle_id: "com.figma.Desktop".into(),
        }]
    }
}

pub const CONFIG: &str = r##"{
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
            { "id": "b_rocket", "slot": 1, "title": "Deploy", "icon": { "type": "emoji", "value": "🚀" }, "action": { "type": "shell", "command": "__FAIL_CMD__" } },
            { "id": "b_exit", "slot": 2, "title": "Exit", "action": { "type": "shell", "command": "exit 3" } },
            { "id": "b_media", "slot": 3, "title": "Media", "icon": { "type": "builtin", "name": "music-notes" }, "folder": { "pages": [ { "buttons": [ { "id": "b_play", "slot": 1, "title": "Play", "icon": { "type": "builtin", "name": "play" }, "action": { "type": "media", "key": "play_pause" } } ] } ] } }
          ]
        }
      ]
    },
    { "id": "p_figma", "name": "Figma", "auto_switch": { "apps": ["com.figma.Desktop"] }, "pages": [ { "buttons": [ { "id": "b_text", "slot": 0, "title": "Hi", "action": { "type": "text", "text": "hello" } } ] } ] }
  ]
}"##;

pub fn config() -> Config {
    let fail = if cfg!(windows) {
        "[Console]::Error.WriteLine('deploy failed'); exit 1"
    } else {
        "echo deploy failed >&2; exit 1"
    };
    let json = CONFIG
        .replace("cmd+shift+4", &format!("{}+shift+4", openstreamdeck::core::keys::META))
        .replace("__FAIL_CMD__", fail);
    serde_json::from_str(&json).unwrap()
}

pub fn core(directory: &Path) -> (Arc<Core>, Arc<Recorder>) {
    let recorder = Arc::new(Recorder::default());
    config().save(&directory.join("config.json")).unwrap();
    let core = Core::open(Paths { root: directory.to_owned() }, Lang::En, recorder.clone()).unwrap();
    (core, recorder)
}

pub fn save(core: &Core, config: Config) {
    core.update_config(config, core.saved_config().1).unwrap();
}
