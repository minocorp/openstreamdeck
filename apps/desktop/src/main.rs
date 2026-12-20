#[cfg(target_os = "macos")]
mod tray;
#[cfg(target_os = "macos")]
mod updater;

#[cfg(target_os = "macos")]
fn main() -> anyhow::Result<()> {
    tray::run()
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("OpenStreamDeck runs on macOS for now.");
    std::process::exit(1);
}
