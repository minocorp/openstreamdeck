use std::process::Command;

use image::RgbaImage;

use super::{Failure, InstalledApp, Os, RunningApp};
use crate::core::{config::MediaKey, keys::Hotkey};

pub struct Headless;

impl Os for Headless {
    fn computer_name(&self) -> String {
        "OpenStreamDeck".into()
    }

    fn can_post_events(&self) -> bool {
        false
    }

    fn hotkey(&self, _: Hotkey) -> Result<(), Failure> {
        Err(Failure::Unsupported)
    }

    fn text(&self, _: &str) -> Result<(), Failure> {
        Err(Failure::Unsupported)
    }

    fn media(&self, _: MediaKey) -> Result<(), Failure> {
        Err(Failure::Unsupported)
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
        Vec::new()
    }

    fn emoji(&self, _: &str, _: u32) -> Option<RgbaImage> {
        None
    }

    fn app_icon(&self, _: &str, _: u32) -> Option<RgbaImage> {
        None
    }

    fn running_apps(&self) -> Vec<RunningApp> {
        Vec::new()
    }

    fn installed_apps(&self) -> Vec<InstalledApp> {
        Vec::new()
    }
}
