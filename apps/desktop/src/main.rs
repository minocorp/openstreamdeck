#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod tray;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod updater;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod window;

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn main() -> anyhow::Result<()> {
    tray::run()
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn main() {
    eprintln!("OpenStreamDeck runs on macOS and Windows for now.");
    std::process::exit(1);
}
