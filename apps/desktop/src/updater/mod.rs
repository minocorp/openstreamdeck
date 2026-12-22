pub mod version;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "macos")]
pub use macos::Updater;
#[cfg(target_os = "windows")]
pub use windows::{Updater, spawn_installer};
