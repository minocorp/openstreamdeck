pub mod i18n;
mod log;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod notices;
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub mod tray;
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub mod window;
