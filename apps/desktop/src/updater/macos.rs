use std::path::{Path, PathBuf};

use objc2::{
    DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
    rc::{Allocated, Retained},
    runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol},
};
use objc2_app_kit::NSApplication;
use objc2_foundation::{NSBundle, NSString, ns_string};

use crate::host::i18n::Lang;

type OnUpdate = Box<dyn Fn(Option<String>)>;
type OnQuit = Box<dyn Fn()>;

pub struct Updater {
    controller: Retained<AnyObject>,
    _updater_delegate: Retained<UpdaterDelegate>,
    _driver_delegate: Retained<UserDriverDelegate>,
}

impl Updater {
    // Sparkle is loaded, not linked, so builds outside the app bundle run without it.
    pub fn start(
        _lang: Lang,
        _data: &Path,
        on_update: impl Fn(Option<String>) + 'static,
        on_install_quit: impl Fn(Option<PathBuf>) + Send + Sync + 'static,
    ) -> Option<Updater> {
        let mtm = MainThreadMarker::new()?;
        let main = NSBundle::mainBundle();
        main.objectForInfoDictionaryKey(ns_string!("SUFeedURL"))?;
        main.objectForInfoDictionaryKey(ns_string!("SUPublicEDKey"))?;
        let path = main.privateFrameworksPath()?.stringByAppendingPathComponent(ns_string!("Sparkle.framework"));
        let sparkle = NSBundle::bundleWithPath(&path)?;
        if !unsafe { sparkle.load() } {
            tracing::warn!("Sparkle.framework did not load");
            return None;
        }
        let class = AnyClass::get(c"SPUStandardUpdaterController")?;
        let updater_delegate = UpdaterDelegate::new(mtm, Box::new(move || on_install_quit(None)));
        let driver_delegate = UserDriverDelegate::new(mtm, Box::new(on_update));
        let controller = unsafe {
            let controller: Allocated<AnyObject> = msg_send![class, alloc];
            let controller: Retained<AnyObject> = msg_send![
                controller,
                initWithStartingUpdater: true,
                updaterDelegate: &*updater_delegate,
                userDriverDelegate: &*driver_delegate,
            ];
            controller
        };
        Some(Updater { controller, _updater_delegate: updater_delegate, _driver_delegate: driver_delegate })
    }

    pub fn check_for_updates(&self) {
        if let Some(mtm) = MainThreadMarker::new() {
            // Bring Sparkle's dialog to the front even when the menu bar app is in Accessory mode.
            NSApplication::sharedApplication(mtm).activate();
        }
        unsafe {
            let _: () = msg_send![&self.controller, checkForUpdates: None::<&AnyObject>];
        }
    }
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OpenStreamDeckUpdaterDelegate"]
    #[ivars = OnQuit]
    struct UpdaterDelegate;

    unsafe impl NSObjectProtocol for UpdaterDelegate {}

    impl UpdaterDelegate {
        #[unsafe(method(updaterWillRelaunchApplication:))]
        fn updater_will_relaunch_application(&self, _updater: &AnyObject) {
            (self.ivars())();
        }
    }
);

impl UpdaterDelegate {
    fn new(mtm: MainThreadMarker, on_quit: OnQuit) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(on_quit);
        unsafe { msg_send![super(this), init] }
    }
}

// A menu bar app has no window for an update alert, so a scheduled update shows up in the menu instead.
define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "OpenStreamDeckUserDriverDelegate"]
    #[ivars = OnUpdate]
    struct UserDriverDelegate;

    unsafe impl NSObjectProtocol for UserDriverDelegate {}

    impl UserDriverDelegate {
        #[unsafe(method(supportsGentleScheduledUpdateReminders))]
        fn supports_gentle_scheduled_update_reminders(&self) -> bool {
            true
        }

        #[unsafe(method(standardUserDriverShouldHandleShowingScheduledUpdate:andInImmediateFocus:))]
        fn should_handle_showing_scheduled_update(&self, _update: &AnyObject, immediate_focus: bool) -> bool {
            immediate_focus
        }

        #[unsafe(method(standardUserDriverWillHandleShowingUpdate:forUpdate:state:))]
        fn will_handle_showing_update(&self, handle_showing_update: bool, update: &AnyObject, _state: &AnyObject) {
            if !handle_showing_update {
                let version: Retained<NSString> = unsafe { msg_send![update, displayVersionString] };
                (self.ivars())(Some(version.to_string()));
            }
        }

        #[unsafe(method(standardUserDriverDidReceiveUserAttentionForUpdate:))]
        fn did_receive_user_attention(&self, _update: &AnyObject) {
            (self.ivars())(None);
        }

        #[unsafe(method(standardUserDriverWillFinishUpdateSession))]
        fn will_finish_update_session(&self) {
            (self.ivars())(None);
        }
    }
);

impl UserDriverDelegate {
    fn new(mtm: MainThreadMarker, on_update: OnUpdate) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(on_update);
        unsafe { msg_send![super(this), init] }
    }
}
