use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    ptr::NonNull,
};

use block2::RcBlock;
use objc2::{
    rc::{Retained, autoreleasepool},
    runtime::ProtocolObject,
};
use objc2_app_kit::{
    NSApplicationActivationPolicy, NSRunningApplication, NSWorkspace, NSWorkspaceApplicationKey,
    NSWorkspaceDidActivateApplicationNotification,
};
use objc2_foundation::{NSBundle, NSFileManager, NSNotification, NSObjectProtocol, NSString};

use crate::{
    host::i18n::Lang,
    os::{Failure, InstalledApp, RunningApp},
};

const OWN_BUNDLE_ID: &str = "ai.minocorp.openstreamdeck.desktop";

pub struct FrontAppGuard(Retained<ProtocolObject<dyn NSObjectProtocol>>);

impl Drop for FrontAppGuard {
    fn drop(&mut self) {
        autoreleasepool(|_| unsafe {
            let observer: &objc2::runtime::AnyObject = self.0.as_ref();
            NSWorkspace::sharedWorkspace().notificationCenter().removeObserver(observer);
        });
    }
}

pub fn front_app() -> Option<String> {
    autoreleasepool(|_| {
        NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .and_then(|app| bundle_id(&app))
            .filter(|id| !is_self_bundle(id))
    })
}

pub fn observe_front_app(on_change: impl Fn(Option<String>) + 'static) -> FrontAppGuard {
    let block = RcBlock::new(move |notification: NonNull<NSNotification>| {
        let notification = unsafe { notification.as_ref() };
        let app = notification
            .userInfo()
            .and_then(|info| info.objectForKey(unsafe { NSWorkspaceApplicationKey }))
            .and_then(|object| object.downcast::<NSRunningApplication>().ok());
        let id = app.and_then(|app| bundle_id(&app));
        // Ignore our own Editor window so configuring profiles never hijacks the phone's auto-switch state.
        if id.as_deref().is_some_and(is_self_bundle) {
            return;
        }
        on_change(id);
    });
    FrontAppGuard(unsafe {
        NSWorkspace::sharedWorkspace().notificationCenter().addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceDidActivateApplicationNotification),
            None,
            None,
            &block,
        )
    })
}

pub fn open(target: &str) -> Result<(), Failure> {
    let output = Command::new("/usr/bin/open")
        .args(["--", target])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .map_err(|error| Failure::Message(error.to_string()))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let message = stderr
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| Lang::system().exit_code(output.status.code().unwrap_or(-1)));
    Err(Failure::Message(message))
}

pub fn shortcut(name: &str) -> Option<Command> {
    let mut process = Command::new("/usr/bin/shortcuts");
    process.args(["run", name]);
    Some(process)
}

pub fn shortcuts() -> Vec<String> {
    Command::new("/usr/bin/shortcuts")
        .arg("list")
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| {
            String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

pub fn running_apps() -> Vec<RunningApp> {
    autoreleasepool(|_| {
        let mut seen = HashSet::new();
        let mut apps: Vec<RunningApp> = NSWorkspace::sharedWorkspace()
            .runningApplications()
            .iter()
            .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
            .filter_map(|app| {
                let id = bundle_id(&app)?;
                if is_self_bundle(&id) || !seen.insert(id.clone()) {
                    return None;
                }
                Some(RunningApp { bundle_id: id, name: app.localizedName()?.to_string() })
            })
            .collect();
        apps.sort_by_key(|app| app.name.to_lowercase());
        apps
    })
}

pub fn installed_apps() -> Vec<InstalledApp> {
    let mut folders: Vec<PathBuf> =
        ["/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities"]
            .into_iter()
            .map(PathBuf::from)
            .chain(dirs::home_dir().map(|home| home.join("Applications")))
            .collect();
    if let Ok(entries) = fs::read_dir("/Applications") {
        folders.extend(
            entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| path.is_dir() && !is_app(path) && path != Path::new("/Applications/Utilities")),
        );
    }
    let mut seen = HashSet::new();
    let mut apps: Vec<InstalledApp> = autoreleasepool(|_| {
        let files = NSFileManager::defaultManager();
        folders
            .iter()
            .filter_map(|folder| fs::read_dir(folder).ok())
            .flatten()
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| is_app(path))
            .filter_map(|path| {
                let full = path.to_str()?;
                if !seen.insert(full.to_owned()) {
                    return None;
                }
                let bundle_id = NSBundle::bundleWithPath(&NSString::from_str(full))?.bundleIdentifier()?.to_string();
                let name = files.displayNameAtPath(&NSString::from_str(full)).to_string();
                let name = name.strip_suffix(".app").unwrap_or(&name).to_owned();
                Some(InstalledApp { name, path: full.to_owned(), bundle_id })
            })
            .collect()
    });
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps
}

fn is_self_bundle(bundle_id: &str) -> bool {
    bundle_id == OWN_BUNDLE_ID
}

fn is_app(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "app")
}

fn bundle_id(app: &NSRunningApplication) -> Option<String> {
    app.bundleIdentifier().map(|id| id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_installed_apps_by_display_name() {
        let apps = installed_apps();
        assert!(apps.iter().any(|app| app.path == "/System/Applications/Calculator.app" && app.bundle_id == "com.apple.calculator"));
        assert!(apps.iter().all(|app| !app.name.ends_with(".app")));
    }

    #[test]
    fn lists_running_apps() {
        assert!(running_apps().iter().any(|app| app.bundle_id == "com.apple.finder"));
    }
}
