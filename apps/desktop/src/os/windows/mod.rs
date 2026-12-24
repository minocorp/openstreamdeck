mod apps;
mod emoji;
mod icons;
mod input;
mod mic;
mod net;
mod system;

use std::{ffi::OsStr, io, net::Ipv4Addr, os::windows::ffi::OsStrExt, process::Command};

use image::RgbaImage;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, PROPERTYKEY, RPC_E_CHANGED_MODE, S_FALSE, S_OK},
        Graphics::Gdi::{DeleteObject, HBITMAP},
        System::{
            Com::{COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoTaskMemFree, CoUninitialize},
            Registry::{HKEY, RegCloseKey},
        },
        UI::Shell::{IShellItem, IShellItem2, SIGDN},
    },
    core::PWSTR,
};

use crate::{
    core::{app::Paths, config::MediaKey, keys::Hotkey},
    os::{AppIcon, Failure, InstalledApp, Os, Pick, RunningApp},
};

pub use apps::FrontAppGuard;
pub use system::{ActivateGuard, InstanceLock, TrayThemeGuard, message_box, set_dark_titlebar};

pub(super) struct ComGuard(bool);

impl ComGuard {
    pub(super) fn init() -> ComGuard {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        ComGuard(hr == S_OK || hr == S_FALSE || hr != RPC_E_CHANGED_MODE && hr.is_ok())
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

pub(super) struct OwnedHandle(pub(super) HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub(super) struct OwnedRegKey(pub(super) HKEY);

impl Drop for OwnedRegKey {
    fn drop(&mut self) {
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

pub(super) struct OwnedBitmap(pub(super) HBITMAP);

impl Drop for OwnedBitmap {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.0.into());
        }
    }
}

pub(super) fn shell_item_display_name(item: &IShellItem, sigdn: SIGDN) -> Option<String> {
    let raw = unsafe { item.GetDisplayName(sigdn) }.ok()?;
    let text = pwstr_to_string(raw);
    unsafe { CoTaskMemFree(Some(raw.0.cast())) };
    (!text.is_empty()).then_some(text)
}

pub(super) fn shell_item_property(item: &IShellItem2, key: &PROPERTYKEY) -> Option<String> {
    let raw = unsafe { item.GetString(key) }.ok()?;
    let text = pwstr_to_string(raw);
    unsafe { CoTaskMemFree(Some(raw.0.cast())) };
    (!text.is_empty()).then_some(text)
}

pub(super) fn pwstr_to_string(ptr: PWSTR) -> String {
    if ptr.is_null() {
        return String::new();
    }
    unsafe { ptr.to_string() }.unwrap_or_default()
}

pub(crate) fn to_wide(text: &str) -> Vec<u16> {
    OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

pub struct Native;

impl Native {
    pub const TRAY_MENU_ON_LEFT_CLICK: bool = false;
    pub const NEEDS_PERMISSION_POLL: bool = false;

    pub fn single_instance(paths: &Paths) -> io::Result<Option<InstanceLock>> {
        system::single_instance(paths)
    }

    pub fn observe_activate(on_activate: impl Fn() + Send + 'static) -> ActivateGuard {
        system::observe_activate(on_activate)
    }

    pub fn tray_icon_color() -> &'static str {
        system::tray_icon_color()
    }

    pub fn system_uses_dark_theme() -> bool {
        !system::system_uses_light_theme()
    }

    pub fn watch_tray_theme(on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
        system::watch_tray_theme(on_change)
    }

    pub fn request_post_events() {}

    pub fn trusted() -> bool {
        true
    }

    pub fn watch_keyboard_layout() {}

    pub fn prepare_shell() {}

    pub fn relaunch_after_exit() -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "relaunch is not needed on Windows"))
    }

    pub fn open_url(url: &str) {
        let _ = apps::shell_open(url);
    }

    pub fn front_app() -> Option<String> {
        apps::front_app()
    }

    pub fn observe_front_app(on_change: impl Fn(Option<String>) + Send + 'static) -> FrontAppGuard {
        apps::observe_front_app(on_change)
    }

    pub fn opens_at_login() -> bool {
        system::opens_at_login()
    }

    pub fn set_opens_at_login(enabled: bool) -> Result<(), String> {
        system::set_opens_at_login(enabled)
    }

    pub fn pick(kind: Pick, owner: Option<isize>) -> Option<String> {
        system::pick(kind, owner)
    }

    pub fn local_addresses() -> Option<Vec<Ipv4Addr>> {
        net::local_addresses()
    }
}

impl Os for Native {
    fn computer_name(&self) -> String {
        system::computer_name()
    }

    fn can_post_events(&self) -> bool {
        true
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
        input::shell(command)
    }

    fn open(&self, target: &str) -> Result<(), Failure> {
        apps::shell_open(target)
    }

    fn shortcut(&self, _: &str) -> Option<Command> {
        None
    }

    fn shortcuts(&self) -> Vec<String> {
        Vec::new()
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
