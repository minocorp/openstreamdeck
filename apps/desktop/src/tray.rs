use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::Context;
use openstreamdeck::{
    app::{Core, Paths},
    editor::{HostHooks, Picker},
    i18n::Lang,
    os::{Native, Pick},
    server::{self, Services},
};
use resvg::{tiny_skia, usvg};
#[cfg(target_os = "macos")]
use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
use tao::{
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
};
use tokio::sync::oneshot;
#[cfg(target_os = "macos")]
use tray_icon::menu::accelerator::{Accelerator, Code, Modifiers};
use tray_icon::{
    Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent,
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
};

use crate::{updater::Updater, window::EditorWindow};

const PERMISSION_CHECK: Duration = Duration::from_secs(2);
const ICON_PIXELS: u32 = if cfg!(target_os = "windows") { 32 } else { 25 };
const ICON_SCALE: f64 = if cfg!(target_os = "windows") { 1.0 } else { 2.0 };
const ICON_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 25" fill="{color}"><rect x="0" y="0" width="7" height="7" rx="1.8"/><rect x="9" y="0" width="7" height="7" rx="1.8"/><rect x="18" y="0" width="7" height="7" rx="1.8"/><rect x="0" y="9" width="7" height="7" rx="1.8"/><rect x="9" y="9" width="7" height="7" rx="1.8"/><rect x="18" y="9" width="7" height="7" rx="1.8"/><rect x="0" y="18" width="7" height="7" rx="1.8"/><rect x="9" y="18" width="7" height="7" rx="1.8"/><rect x="18" y="18" width="7" height="7" rx="1.8"/></svg>"##;

enum UserEvent {
    Menu(MenuEvent),
    Tray(TrayIconEvent),
    Theme,
    Pick(Pick, oneshot::Sender<Option<String>>),
    SyncLoginCheck(bool),
    NativeDrop { paths: Vec<String>, x: i32, y: i32 },
    WindowIpc(String),
    Sessions,
    Update(Option<String>),
    Quit,
}

struct Items {
    menu: Menu,
    status: MenuItem,
    open_editor: MenuItem,
    connect: MenuItem,
    permission: MenuItem,
    permission_separator: PredefinedMenuItem,
    login: CheckMenuItem,
    update: Option<MenuItem>,
    quit: MenuItem,
    permission_shown: bool,
    icon: Option<TrayIcon>,
}

impl Items {
    const PERMISSION_POSITION: usize = 5;

    fn new(lang: Lang, updates: bool) -> anyhow::Result<Items> {
        #[cfg(target_os = "macos")]
        let quit_accelerator = Some(Accelerator::new(Modifiers::META, Code::KeyQ));
        #[cfg(not(target_os = "macos"))]
        let quit_accelerator = None;

        let items = Items {
            menu: Menu::new(),
            status: MenuItem::new("", false, None),
            open_editor: MenuItem::new(lang.open_editor(), true, None),
            connect: MenuItem::new(lang.connect_phone(), true, None),
            permission: MenuItem::new(lang.allow_key_input(), true, None),
            permission_separator: PredefinedMenuItem::separator(),
            login: CheckMenuItem::new(lang.open_at_login(), true, Native::opens_at_login(), None),
            update: updates.then(|| MenuItem::new(lang.check_for_updates(), true, None)),
            quit: MenuItem::new(lang.quit(), true, quit_accelerator),
            permission_shown: false,
            icon: None,
        };
        let separator = PredefinedMenuItem::separator();
        let mut entries: Vec<&dyn IsMenuItem> =
            vec![&items.status, &separator, &items.open_editor, &items.connect, &separator, &items.login];
        entries.extend(items.update.as_ref().map(|update| update as &dyn IsMenuItem));
        entries.push(&items.quit);
        items.menu.append_items(&entries)?;
        Ok(items)
    }

    fn show_permission(&mut self, shown: bool) {
        if shown == self.permission_shown {
            return;
        }
        let result = if shown {
            self.menu
                .insert(&self.permission, Self::PERMISSION_POSITION)
                .and_then(|()| self.menu.insert(&self.permission_separator, Self::PERMISSION_POSITION + 1))
        } else {
            self.menu.remove(&self.permission).and_then(|()| self.menu.remove(&self.permission_separator))
        };
        match result {
            Ok(()) => self.permission_shown = shown,
            Err(error) => tracing::warn!("menu update failed: {error}"),
        }
    }
}

pub fn run() -> anyhow::Result<()> {
    tracing_subscriber::fmt::init();
    let lang = Lang::system();
    let paths = Paths::system().context("no application data folder")?;
    let Some(lock) = Native::single_instance(&paths)? else {
        tracing::info!("OpenStreamDeck is already running");
        return Ok(());
    };
    let core = Core::open(paths, lang, Arc::new(Native))?;
    let runtime = tokio::runtime::Runtime::new()?;

    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    #[cfg(target_os = "macos")]
    event_loop.set_activation_policy(ActivationPolicy::Accessory);
    let proxy = event_loop.create_proxy();
    MenuEvent::set_event_handler(Some({
        let proxy = proxy.clone();
        Arc::new(move |event| {
            let _ = proxy.send_event(UserEvent::Menu(event));
        })
    }));
    if !Native::TRAY_MENU_ON_LEFT_CLICK {
        TrayIconEvent::set_event_handler(Some({
            let proxy = proxy.clone();
            move |event| {
                let _ = proxy.send_event(UserEvent::Tray(event));
            }
        }));
    }
    let picker: Picker = {
        let proxy = proxy.clone();
        Arc::new(move |kind| {
            let (reply, picked) = oneshot::channel();
            let _ = proxy.send_event(UserEvent::Pick(kind, reply));
            picked
        })
    };

    let updater = Updater::start(
        {
            let proxy = proxy.clone();
            move |version| {
                let _ = proxy.send_event(UserEvent::Update(version));
            }
        },
        {
            let proxy = proxy.clone();
            move || {
                let _ = proxy.send_event(UserEvent::Quit);
            }
        },
    );

    let hooks = HostHooks {
        picker: Some(picker),
        opens_at_login: Some(Arc::new(Native::opens_at_login)),
        set_opens_at_login: Some({
            let proxy = proxy.clone();
            Arc::new(move |enabled| {
                Native::set_opens_at_login(enabled)?;
                let actual = Native::opens_at_login();
                let _ = proxy.send_event(UserEvent::SyncLoginCheck(actual));
                Ok(())
            })
        }),
        request_permission: Some(Arc::new(Native::request_post_events)),
        native_window: true,
    };

    let services = runtime.block_on(server::start_with_hooks(core.clone(), hooks))?;
    runtime.spawn({
        let mut sessions = core.sessions();
        let proxy = proxy.clone();
        async move {
            while sessions.changed().await.is_ok() {
                if proxy.send_event(UserEvent::Sessions).is_err() {
                    break;
                }
            }
        }
    });
    core.set_front_app(Native::front_app());
    let front_app_observer = Native::observe_front_app({
        let core = core.clone();
        move |app| core.set_front_app(app)
    });
    let theme_observer = Native::watch_tray_theme({
        let proxy = proxy.clone();
        move || {
            let _ = proxy.send_event(UserEvent::Theme);
        }
    });

    let mut items = Items::new(lang, updater.is_some())?;
    let mut editor_window: Option<EditorWindow> = None;
    // A key input permission granted while the app runs takes effect only after a relaunch, so the app restarts
    // itself once when it notices one.
    let mut restart_when_trusted = Native::NEEDS_PERMISSION_POLL && !Native::trusted();
    event_loop.run(move |event, target, control_flow| {
        let _keep = (&runtime, &front_app_observer, &theme_observer, &lock);
        *control_flow = if Native::NEEDS_PERMISSION_POLL {
            ControlFlow::WaitUntil(Instant::now() + PERMISSION_CHECK)
        } else {
            ControlFlow::Wait
        };
        let open_editor = |window_slot: &mut Option<EditorWindow>, screen: Option<&str>| {
            let url = services.editor.native_url(screen);
            let drop_proxy = proxy.clone();
            let ipc_proxy = proxy.clone();
            if let Err(error) = EditorWindow::open_or_focus(
                window_slot,
                target,
                &url,
                screen,
                move |paths, x, y| {
                    let _ = drop_proxy.send_event(UserEvent::NativeDrop { paths, x, y });
                },
                move |message| {
                    let _ = ipc_proxy.send_event(UserEvent::WindowIpc(message));
                },
            ) {
                tracing::warn!("native editor window failed ({error}); opening in browser");
                Native::open_url(&services.editor.url(screen));
            }
        };
        match event {
            Event::NewEvents(StartCause::Init) => {
                items.status.set_text(status(&core, &services));
                items.show_permission(!core.os.can_post_events());
                let builder = TrayIconBuilder::new()
                    .with_menu(Box::new(items.menu.clone()))
                    .with_menu_on_left_click(Native::TRAY_MENU_ON_LEFT_CLICK)
                    .with_tooltip("OpenStreamDeck");
                #[cfg(target_os = "macos")]
                let builder = builder.with_icon_templated(icon(Native::tray_icon_color()));
                #[cfg(not(target_os = "macos"))]
                let builder = builder.with_icon(icon(Native::tray_icon_color()));
                items.icon = builder.build().inspect_err(|error| tracing::error!("tray icon failed: {error}")).ok();
            }
            Event::NewEvents(StartCause::ResumeTimeReached { .. }) if Native::NEEDS_PERMISSION_POLL => {
                let allowed = core.os.can_post_events();
                if !allowed && restart_when_trusted && Native::trusted() {
                    restart_when_trusted = false;
                    match Native::relaunch_after_exit() {
                        Ok(()) => {
                            tracing::info!("restarting so key input is allowed");
                            EditorWindow::close(&mut editor_window);
                            quit(&services, &mut items, control_flow);
                            return;
                        }
                        Err(error) => tracing::warn!("could not restart to allow key input: {error}"),
                    }
                }
                items.show_permission(!allowed);
            }
            Event::WindowEvent { window_id, event: WindowEvent::CloseRequested, .. }
                if editor_window.as_ref().is_some_and(|window| window.id() == window_id) =>
            {
                // Destroy the WebView on close so the tray app returns to ~20MB idle memory.
                EditorWindow::close(&mut editor_window);
                core.set_preview_profile(None);
            }
            Event::UserEvent(UserEvent::Sessions) => items.status.set_text(status(&core, &services)),
            Event::UserEvent(UserEvent::Theme) => {
                if let Some(tray) = &items.icon {
                    let _ = tray.set_icon(Some(icon(Native::tray_icon_color())));
                }
            }
            Event::UserEvent(UserEvent::Update(version)) => {
                if let Some(update) = &items.update {
                    update.set_text(match version {
                        Some(version) => lang.install_update(&version),
                        None => lang.check_for_updates().to_string(),
                    });
                }
            }
            Event::UserEvent(UserEvent::Pick(kind, reply)) => {
                let _ = reply.send(Native::pick(kind));
            }
            Event::UserEvent(UserEvent::SyncLoginCheck(checked)) => {
                items.login.set_checked(checked);
            }
            Event::UserEvent(UserEvent::NativeDrop { paths, x, y }) => {
                if let Some(window) = &editor_window {
                    window.dispatch_drop(&paths, x, y);
                }
            }
            Event::UserEvent(UserEvent::WindowIpc(message)) => {
                if let Some(window) = &editor_window {
                    window.handle_ipc(&message);
                }
            }
            Event::UserEvent(UserEvent::Tray(TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            })) => {
                open_editor(&mut editor_window, None);
            }
            Event::UserEvent(UserEvent::Quit) => {
                EditorWindow::close(&mut editor_window);
                quit(&services, &mut items, control_flow);
            }
            Event::UserEvent(UserEvent::Menu(event)) => {
                let id = event.id();
                if id == items.open_editor.id() {
                    open_editor(&mut editor_window, None);
                } else if id == items.connect.id() {
                    open_editor(&mut editor_window, Some("pair"));
                } else if id == items.permission.id() {
                    Native::request_post_events();
                } else if id == items.login.id() {
                    if let Err(error) = Native::set_opens_at_login(!Native::opens_at_login()) {
                        tracing::warn!("login item change failed: {error}");
                    }
                    items.login.set_checked(Native::opens_at_login());
                } else if let Some(updater) = &updater
                    && items.update.as_ref().is_some_and(|update| update.id() == id)
                {
                    updater.check_for_updates();
                } else if id == items.quit.id() {
                    EditorWindow::close(&mut editor_window);
                    quit(&services, &mut items, control_flow);
                }
            }
            _ => {}
        }
    })
}

fn quit(services: &Services, items: &mut Items, control_flow: &mut ControlFlow) {
    services.stop();
    items.icon = None;
    *control_flow = ControlFlow::Exit;
}

fn status(core: &Core, services: &Services) -> String {
    match &services.phone {
        Ok(_) => core.lang.phones_connected(Core::connected_count(&core.sessions().borrow())),
        Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => core.lang.port_in_use(core.config().port()),
        Err(error) => error.to_string(),
    }
}

fn icon(color: &str) -> Icon {
    let svg = ICON_SVG.replace("{color}", color);
    let tree = usvg::Tree::from_str(&svg, &usvg::Options::default(), &usvg::Resolvers::default())
        .expect("tray icon SVG is valid");
    let mut pixmap = tiny_skia::Pixmap::new(ICON_PIXELS, ICON_PIXELS).expect("icon size is not zero");
    let scale = ICON_PIXELS as f32 / 25.0;
    resvg::render(&tree, tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
    let rgba = pixmap.pixels().iter().flat_map(|pixel| {
        let color = pixel.demultiply();
        [color.red(), color.green(), color.blue(), color.alpha()]
    });
    Icon::from_rgba_with_scale(rgba.collect(), ICON_PIXELS, ICON_PIXELS, ICON_SCALE)
        .expect("icon buffer matches its size")
}
