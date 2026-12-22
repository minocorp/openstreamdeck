pub mod i18n;
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub mod tray;
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub mod window;
