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

/// Renames an unreadable file to `name.invalid.json`, or the first name like it that keeps nothing yet.
pub fn set_aside(path: &Path) -> io::Result<()> {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    let mut kept = path.with_file_name(format!("{stem}.invalid.json"));
    let mut number = 1;
    while kept.try_exists()? {
        number += 1;
        kept = path.with_file_name(format!("{stem}.invalid-{number}.json"));
    }
    fs::rename(path, kept)
}

/// The name of the latest file kept by [`set_aside`].
pub fn kept_aside(path: &Path) -> Option<String> {
    let prefix = format!("{}.invalid", path.file_stem()?.to_str()?);
    fs::read_dir(path.parent()?)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let kept = name.starts_with(&prefix) && name.ends_with(".json");
            kept.then(|| (entry.metadata().and_then(|meta| meta.modified()).ok(), name))
        })
        .max()
        .map(|(_, name)| name)
}

/// How Windows names an installed app as something to open: this, then the application's id.
pub const APPS_FOLDER_PREFIX: &str = "shell:AppsFolder\\";

pub fn is_app_id(target: &str) -> bool {
    target.get(..APPS_FOLDER_PREFIX.len()).is_some_and(|start| start.eq_ignore_ascii_case(APPS_FOLDER_PREFIX))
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
    fn never_overwrites_a_file_it_set_aside() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.json");
        assert_eq!(kept_aside(&path), None);
        for content in ["first", "second", "third"] {
            fs::write(&path, content).unwrap();
            set_aside(&path).unwrap();
        }
        let read = |name: &str| fs::read_to_string(directory.path().join(name)).unwrap();
        assert_eq!(read("config.invalid.json"), "first");
        assert_eq!(read("config.invalid-2.json"), "second");
        assert_eq!(read("config.invalid-3.json"), "third");
        assert!(kept_aside(&path).is_some());
    }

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
