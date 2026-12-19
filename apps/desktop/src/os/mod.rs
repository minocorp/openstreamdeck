use std::{path::Path, process::Command};

use image::RgbaImage;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{config::MediaKey, keys::Hotkey};

mod headless;
#[cfg(target_os = "macos")]
mod macos;

pub use headless::Headless;
#[cfg(target_os = "macos")]
pub use macos::Native;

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
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Pick {
    Target,
    Folder,
}

pub trait Os: Send + Sync + 'static {
    fn computer_name(&self) -> String;
    fn can_post_events(&self) -> bool;
    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure>;
    fn text(&self, text: &str) -> Result<(), Failure>;
    fn media(&self, key: MediaKey) -> Result<(), Failure>;
    fn shell(&self, command: &str) -> Command;
    fn open(&self, target: &str) -> Option<Command>;
    fn shortcut(&self, name: &str) -> Option<Command>;
    fn shortcuts(&self) -> Vec<String>;
    fn emoji(&self, emoji: &str, size: u32) -> Option<RgbaImage>;
    fn app_icon(&self, path: &Path, size: u32) -> Option<RgbaImage>;
    fn running_apps(&self) -> Vec<RunningApp>;
    fn installed_apps(&self) -> Vec<InstalledApp>;
}
