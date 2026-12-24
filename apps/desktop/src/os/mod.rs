use std::process::Command;

use image::RgbaImage;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::core::{config::MediaKey, keys::Hotkey};

mod headless;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "windows")]
pub mod windows;

pub use headless::Headless;
#[cfg(target_os = "macos")]
pub use macos::Native;
#[cfg(target_os = "windows")]
pub use windows::Native;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Platform {
    Macos,
    Windows,
}

impl Platform {
    pub fn current() -> Platform {
        if cfg!(target_os = "windows") { Platform::Windows } else { Platform::Macos }
    }
}

#[derive(Clone, Debug)]
pub struct AppIcon {
    pub image: RgbaImage,
    /// Whether this icon covers the whole key instead of sitting centered on its background color.
    pub covers: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct RunningApp {
    pub bundle_id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct InstalledApp {
    pub name: String,
    pub path: String,
    pub bundle_id: String,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum Failure {
    #[error("key input is not allowed")]
    Permission,
    #[error("not supported")]
    Unsupported,
    #[error("{0}")]
    Message(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Pick {
    Target,
    Folder,
}

pub trait Os: Send + Sync + 'static {
    fn platform(&self) -> Platform {
        Platform::current()
    }
    fn computer_name(&self) -> String;
    fn can_post_events(&self) -> bool;
    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure>;
    fn text(&self, text: &str) -> Result<(), Failure>;
    fn media(&self, key: MediaKey) -> Result<(), Failure>;
    /// Whether the microphone in use is muted, or nothing if there is none.
    fn mic_muted(&self) -> Option<bool> {
        None
    }
    fn set_mic_muted(&self, _muted: bool) -> Result<(), Failure> {
        Err(Failure::Unsupported)
    }
    fn shell(&self, command: &str) -> Command;
    fn open(&self, target: &str) -> Result<(), Failure>;
    fn shortcut(&self, name: &str) -> Option<Command>;
    fn shortcuts(&self) -> Vec<String>;
    fn emoji(&self, emoji: &str, size: u32) -> Option<RgbaImage>;
    fn app_icon(&self, target: &str, size: u32) -> Option<RgbaImage>;
    fn key_app_icon(&self, target: &str, size: u32) -> Option<AppIcon> {
        self.app_icon(target, size).map(|image| AppIcon { image, covers: false })
    }
    fn running_apps(&self) -> Vec<RunningApp>;
    fn installed_apps(&self) -> Vec<InstalledApp>;
}
