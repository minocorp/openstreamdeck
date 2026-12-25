use std::{
    fs::{self, File},
    io,
    process::Command,
    ptr::NonNull,
};

use block2::RcBlock;
use objc2::{
    MainThreadMarker,
    rc::{Retained, autoreleasepool},
    runtime::ProtocolObject,
};
use objc2_app_kit::{NSApplication, NSModalResponseOK, NSOpenPanel, NSSavePanel, NSWorkspace};
use objc2_application_services::AXIsProcessTrusted;
use objc2_core_graphics::{CGPreflightPostEventAccess, CGRequestPostEventAccess};
use objc2_foundation::{
    NSBundle, NSDistributedNotificationCenter, NSNotification, NSObjectProtocol, NSString, NSURL, NSUserDefaults,
    ns_string,
};
use objc2_service_management::{SMAppService, SMAppServiceStatus};
use objc2_system_configuration::SCDynamicStore;

use crate::{
    core::app::Paths,
    os::{Failure, Pick},
};

const ACCESSIBILITY_SETTINGS: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
const ACTIVATE_NOTIFICATION: &str = "ai.minocorp.openstreamdeck.activate";

pub struct InstanceLock(#[allow(dead_code)] File);
pub struct TrayThemeGuard;

pub struct ActivateGuard(Retained<ProtocolObject<dyn NSObjectProtocol>>);

impl Drop for ActivateGuard {
    fn drop(&mut self) {
        autoreleasepool(|_| unsafe {
            let observer: &objc2::runtime::AnyObject = self.0.as_ref();
            NSDistributedNotificationCenter::defaultCenter().removeObserver(observer);
        });
    }
}

pub fn single_instance(paths: &Paths) -> io::Result<Option<InstanceLock>> {
    fs::create_dir_all(&paths.root)?;
    let lock = File::create(paths.root.join("running.lock"))?;
    if lock.try_lock().is_err() {
        signal_existing_instance();
        return Ok(None);
    }
    Ok(Some(InstanceLock(lock)))
}

fn signal_existing_instance() {
    autoreleasepool(|_| unsafe {
        let name = NSString::from_str(ACTIVATE_NOTIFICATION);
        NSDistributedNotificationCenter::defaultCenter().postNotificationName_object(&name, None);
    });
}

pub fn observe_activate(on_activate: impl Fn() + 'static) -> ActivateGuard {
    let block = RcBlock::new(move |_notification: NonNull<NSNotification>| {
        on_activate();
    });
    let name = NSString::from_str(ACTIVATE_NOTIFICATION);
    ActivateGuard(unsafe {
        NSDistributedNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(&name),
            None,
            None,
            &block,
        )
    })
}

pub fn system_uses_dark_theme() -> bool {
    autoreleasepool(|_| {
        NSUserDefaults::standardUserDefaults()
            .stringForKey(ns_string!("AppleInterfaceStyle"))
            .is_some_and(|style| style.to_string().eq_ignore_ascii_case("dark"))
    })
}

pub fn watch_tray_theme(_on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
    TrayThemeGuard
}

pub fn can_post_events() -> bool {
    CGPreflightPostEventAccess()
}

pub fn require_post_events() -> Result<(), Failure> {
    if CGPreflightPostEventAccess() { Ok(()) } else { Err(Failure::Permission) }
}

pub fn request_post_events() {
    if !CGRequestPostEventAccess() {
        open_url(ACCESSIBILITY_SETTINGS);
    }
}

/// Whether System Settings lets this app control the Mac right now. `CGPreflightPostEventAccess` keeps the
/// answer it gave at launch, so only this notices a permission granted while the app runs.
pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

/// Opens this app again after the current process exits. Fails outside an app bundle, such as a development build.
pub fn relaunch_after_exit() -> io::Result<()> {
    let bundle = autoreleasepool(|_| NSBundle::mainBundle().bundlePath().to_string());
    if !bundle.ends_with(".app") {
        return Err(io::Error::other(format!("{bundle} is not an app bundle")));
    }
    Command::new("/bin/sh")
        .args(["-c", r#"while kill -0 "$0" 2>/dev/null; do sleep 0.2; done; exec /usr/bin/open "$1""#])
        .arg(std::process::id().to_string())
        .arg(bundle)
        .spawn()
        .map(drop)
}

pub fn open_url(url: &str) {
    autoreleasepool(|_| {
        if let Some(url) = NSURL::URLWithString(&NSString::from_str(url)) {
            NSWorkspace::sharedWorkspace().openURL(&url);
        }
    });
}

pub fn computer_name() -> String {
    unsafe { SCDynamicStore::computer_name(None, std::ptr::null_mut()) }
        .map_or_else(|| "Mac".into(), |name| name.to_string())
}

pub fn opens_at_login() -> bool {
    unsafe { SMAppService::mainAppService().status() == SMAppServiceStatus::Enabled }
}

pub fn set_opens_at_login(enabled: bool) -> Result<(), String> {
    let service = unsafe { SMAppService::mainAppService() };
    let result = unsafe { if enabled { service.registerAndReturnError() } else { service.unregisterAndReturnError() } };
    result.map_err(|error| error.localizedDescription().to_string())
}

pub fn pick(kind: Pick) -> Option<String> {
    let mtm = MainThreadMarker::new()?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(kind == Pick::Target);
    panel.setAllowsMultipleSelection(false);
    NSApplication::sharedApplication(mtm).activate();
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    panel.URL().and_then(|url| url.path()).map(|path| path.to_string())
}

pub fn save_file(filename: &str, _extension: &str) -> Option<String> {
    let mtm = MainThreadMarker::new()?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setCanCreateDirectories(true);
    panel.setNameFieldStringValue(&NSString::from_str(filename));
    NSApplication::sharedApplication(mtm).activate();
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    panel.URL().and_then(|url| url.path()).map(|path| path.to_string())
}
