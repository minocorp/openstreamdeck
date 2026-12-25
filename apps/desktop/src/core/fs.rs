use std::{
    fs, io,
    path::{Component, Path, PathBuf},
};

pub fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)?;
    }
    let suffix = format!("tmp.{}.{:016x}", std::process::id(), rand::random::<u64>());
    let temporary = path.with_extension(suffix);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let write = (|| -> io::Result<()> {
        let mut file = options.open(&temporary)?;
        io::Write::write_all(&mut file, bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(error) = write {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    if let Err(error) = fs::rename(&temporary, path) {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    Ok(())
}

pub fn is_url(target: &str) -> bool {
    target.contains("://") || target.starts_with("mailto:")
}

pub fn expand_home(path: &str) -> PathBuf {
    let Some(home) = dirs::home_dir() else {
        return PathBuf::from(path);
    };
    if path == "~" {
        return home;
    }
    match path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\")) {
        Some(rest) => home.join(rest),
        None => PathBuf::from(path),
    }
}

/// Replaces the current user's home directory prefix with `~` so exported profiles do not leak usernames.
pub fn contract_home(path: &str) -> String {
    let Some(home) = dirs::home_dir() else {
        return path.to_owned();
    };
    let home_str = home.to_string_lossy();
    let trimmed = home_str.trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return path.to_owned();
    }
    if path == trimmed {
        return "~".to_owned();
    }
    if let Some(rest) = path.strip_prefix(trimmed)
        && (rest.starts_with('/') || rest.starts_with('\\'))
    {
        return format!("~{}", rest.replace('\\', "/"));
    }
    path.to_owned()
}

/// Ensures an image path stays safely relative to the application data root (no absolute paths, `~`, or `..`).
pub fn is_safe_relative_path(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "~" || trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        return false;
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return false;
    }
    // Reject Windows drive prefixes such as `C:` even when running on Unix.
    if trimmed.len() >= 2 && trimmed.as_bytes()[0].is_ascii_alphabetic() && trimmed.as_bytes()[1] == b':' {
        return false;
    }
    let path = Path::new(trimmed);
    if path.is_absolute() {
        return false;
    }
    let mut has_normal = false;
    for component in path.components() {
        match component {
            Component::Normal(_) => has_normal = true,
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return false,
        }
    }
    has_normal
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_safe_relative_paths() {
        assert!(is_safe_relative_path("images/abc123.png"));
        assert!(is_safe_relative_path("wide.png"));
        assert!(!is_safe_relative_path(""));
        assert!(!is_safe_relative_path("/etc/passwd"));
        assert!(!is_safe_relative_path("~/secret.png"));
        assert!(!is_safe_relative_path("../secret.png"));
        assert!(!is_safe_relative_path("images/../../secret.png"));
        assert!(!is_safe_relative_path(r"C:\Windows\win.ini"));
        assert!(!is_safe_relative_path(r"\\server\share\a.png"));
    }
}
