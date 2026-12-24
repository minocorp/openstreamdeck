use std::path::PathBuf;

/// The licenses of what the app is built from, which packaging puts in the bundle or next to the executable.
/// A development build has none.
pub fn file() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let folder = exe.parent()?;
    let folder = if cfg!(target_os = "macos") { folder.parent()?.join("Resources") } else { folder.to_owned() };
    Some(folder.join("THIRD_PARTY_NOTICES.txt")).filter(|file| file.is_file())
}
