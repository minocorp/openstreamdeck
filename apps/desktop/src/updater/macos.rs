use objc2::{
    DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send,
    rc::{Allocated, Retained},
    runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol},
};
use objc2_foundation::{NSBundle, NSString, ns_string};

type OnUpdate = Box<dyn Fn(Option<String>)>;

pub struct Updater {
    controller: Retained<AnyObject>,
    _delegate: Retained<UserDriverDelegate>,
}

impl Updater {
    // Sparkle is loaded, not linked, so builds outside the app bundle run without it.
    pub fn start(
        on_update: impl Fn(Option<String>) + 'static,
        _on_quit: impl Fn() + Send + Sync + 'static,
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
        let delegate = UserDriverDelegate::new(mtm, Box::new(on_update));
        let controller = unsafe {
            let controller: Allocated<AnyObject> = msg_send![class, alloc];
            let controller: Retained<AnyObject> = msg_send![
                controller,
                initWithStartingUpdater: true,
                updaterDelegate: None::<&AnyObject>,
                userDriverDelegate: &*delegate,
            ];
            controller
        };
        Some(Updater { controller, _delegate: delegate })
    }

    pub fn check_for_updates(&self) {
        unsafe {
            let _: () = msg_send![&self.controller, checkForUpdates: None::<&AnyObject>];
        }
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
