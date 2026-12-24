mod apps;
mod emoji;
mod icons;
mod input;
mod layout;
mod mic;
mod shell;
mod system;

use std::{io, process::Command, thread};

use image::RgbaImage;

use crate::{
    core::{app::Paths, config::MediaKey, keys::Hotkey},
    os::{AppIcon, Failure, InstalledApp, Os, Pick, RunningApp},
};

pub use apps::FrontAppGuard;
pub use layout::{Keymap, stroke as current_stroke, watch as watch_keyboard_layout};
pub use system::{ActivateGuard, InstanceLock, TrayThemeGuard};

pub struct Native;

impl Native {
    pub const TRAY_MENU_ON_LEFT_CLICK: bool = true;
    pub const NEEDS_PERMISSION_POLL: bool = true;

    pub fn single_instance(paths: &Paths) -> io::Result<Option<InstanceLock>> {
        system::single_instance(paths)
    }

    pub fn observe_activate(on_activate: impl Fn() + 'static) -> ActivateGuard {
        system::observe_activate(on_activate)
    }

    pub fn tray_icon_color() -> &'static str {
        "#000"
    }

    pub fn system_uses_dark_theme() -> bool {
        system::system_uses_dark_theme()
    }

    pub fn watch_tray_theme(on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
        system::watch_tray_theme(on_change)
    }

    pub fn request_post_events() {
        system::request_post_events();
    }

    pub fn trusted() -> bool {
        system::trusted()
    }

    pub fn watch_keyboard_layout() {
        layout::watch();
    }

    /// Reads ahead what the first shell command would otherwise wait for.
    pub fn prepare_shell() {
        thread::spawn(shell::login_path);
    }

    pub fn relaunch_after_exit() -> io::Result<()> {
        system::relaunch_after_exit()
    }

    pub fn open_url(url: &str) {
        system::open_url(url);
    }

    pub fn front_app() -> Option<String> {
        apps::front_app()
    }

    pub fn observe_front_app(on_change: impl Fn(Option<String>) + 'static) -> FrontAppGuard {
        apps::observe_front_app(on_change)
    }

    pub fn opens_at_login() -> bool {
        system::opens_at_login()
    }

    pub fn set_opens_at_login(enabled: bool) -> Result<(), String> {
        system::set_opens_at_login(enabled)
    }

    pub fn pick(kind: Pick, _owner: Option<isize>) -> Option<String> {
        system::pick(kind)
    }
}

impl Os for Native {
    fn computer_name(&self) -> String {
        system::computer_name()
    }

    fn can_post_events(&self) -> bool {
        system::can_post_events()
    }

    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure> {
        input::hotkey(hotkey)
    }

    fn text(&self, text: &str) -> Result<(), Failure> {
        input::text(text)
    }

    fn media(&self, key: MediaKey) -> Result<(), Failure> {
        input::media(key)
    }

    fn mic_muted(&self) -> Option<bool> {
        mic::muted()
    }

    fn set_mic_muted(&self, muted: bool) -> Result<(), Failure> {
        mic::set_muted(muted)
    }

    fn shell(&self, command: &str) -> Command {
        shell::command(command)
    }

    fn open(&self, target: &str) -> Result<(), Failure> {
        apps::open(target)
    }

    fn shortcut(&self, name: &str) -> Option<Command> {
        apps::shortcut(name)
    }

    fn shortcuts(&self) -> Vec<String> {
        apps::shortcuts()
    }

    fn emoji(&self, emoji: &str, size: u32) -> Option<RgbaImage> {
        emoji::render(emoji, size)
    }

    fn app_icon(&self, target: &str, size: u32) -> Option<RgbaImage> {
        icons::app_icon(target, size)
    }

    fn key_app_icon(&self, target: &str, size: u32) -> Option<AppIcon> {
        icons::key_app_icon(target, size)
    }

    fn running_apps(&self) -> Vec<RunningApp> {
        apps::running_apps()
    }

    fn installed_apps(&self) -> Vec<InstalledApp> {
        apps::installed_apps()
    }
}
