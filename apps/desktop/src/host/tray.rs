use std::{
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};

use anyhow::Context;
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

use crate::{
    core::{
        app::{Core, Paths},
        portable,
    },
    host::{i18n::Lang, window::EditorWindow},
    net::{
        editor::{HostHooks, Picker, SavePicker},
        server::{self, Services},
    },
    os::{Native, Pick},
    updater::Updater,
};

const PERMISSION_CHECK: Duration = Duration::from_secs(2);
/// 36px @2x = crisp 18pt standard macOS menu bar icon; 32px @1x on Windows.
const ICON_PIXELS: u32 = if cfg!(target_os = "windows") { 32 } else { 36 };
const ICON_SCALE: f64 = if cfg!(target_os = "windows") { 1.0 } else { 2.0 };
const ICON_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 25" fill="{color}"><rect x="0" y="0" width="7" height="7" rx="1.8"/><rect x="9" y="0" width="7" height="7" rx="1.8"/><rect x="18" y="0" width="7" height="7" rx="1.8"/><rect x="0" y="9" width="7" height="7" rx="1.8"/><rect x="9" y="9" width="7" height="7" rx="1.8"/><rect x="18" y="9" width="7" height="7" rx="1.8"/><rect x="0" y="18" width="7" height="7" rx="1.8"/><rect x="9" y="18" width="7" height="7" rx="1.8"/><rect x="18" y="18" width="7" height="7" rx="1.8"/></svg>"##;

enum UserEvent {
    Menu(MenuEvent),
    Tray(TrayIconEvent),
    Activate,
    Theme,
    Pick(Pick, oneshot::Sender<Option<String>>),
    SaveFile(String, String, oneshot::Sender<Option<String>>),
    SyncLoginCheck(bool),
    NativeDrop { paths: Vec<String>, x: i32, y: i32 },
    WindowIpc(String),
    Sessions,
    Update(Option<String>),
    CheckForUpdates,
    InstallAndQuit(Option<PathBuf>),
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
        let sep_top = PredefinedMenuItem::separator();
        let sep_mid = PredefinedMenuItem::separator();
        let mut entries: Vec<&dyn IsMenuItem> =
            vec![&items.status, &sep_top, &items.open_editor, &items.connect, &sep_mid, &items.login];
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
    let mut lock = match Native::single_instance(&paths)? {
        Some(lock) => Some(lock),
        None => {
            tracing::info!("OpenStreamDeck is already running");
            return Ok(());
        }
    };
    let webview_dir = paths.webview();
    let inbox_dir = paths.inbox();
    let core = Core::open(paths, lang, Arc::new(Native))?;
    let mut open_editor_on_init = false;
    if let Some(arg) = std::env::args_os().nth(1).and_then(|value| value.into_string().ok())
        && handle_external_open(&core, &arg)
    {
        open_editor_on_init = true;
    }
    if drain_inbox(&core, &inbox_dir) {
        open_editor_on_init = true;
    }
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
    let save_picker: SavePicker = {
        let proxy = proxy.clone();
        Arc::new(move |filename, extension| {
            let (reply, picked) = oneshot::channel();
            let _ = proxy.send_event(UserEvent::SaveFile(filename, extension, reply));
            picked
        })
    };

    let updater = Updater::start(
        lang,
        {
            let proxy = proxy.clone();
            move |version| {
                let _ = proxy.send_event(UserEvent::Update(version));
            }
        },
        {
            let proxy = proxy.clone();
            move |installer_path| {
                let _ = proxy.send_event(UserEvent::InstallAndQuit(installer_path));
            }
        },
    );

    let hooks = HostHooks {
        picker: Some(picker),
        save_picker: Some(save_picker),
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
        check_for_updates: updater.as_ref().map(|_| {
            let proxy = proxy.clone();
            Arc::new(move || {
                let _ = proxy.send_event(UserEvent::CheckForUpdates);
            }) as crate::net::editor::CheckForUpdates
        }),
        native_window: true,
    };

    let services = runtime.block_on(server::start_with_hooks(core.clone(), hooks))?;
    let editor_origin = format!("http://127.0.0.1:{}", services.editor.port);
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
    // Offload front-app profile rendering onto Tokio so the OS UI/WinEvent thread never blocks on disk or icon work.
    let front_app_observer = Native::observe_front_app({
        let core = core.clone();
        let handle = runtime.handle().clone();
        move |app| {
            let core = core.clone();
            handle.spawn_blocking(move || core.set_front_app(app));
        }
    });
    let activate_observer = Native::observe_activate({
        let proxy = proxy.clone();
        move || {
            let _ = proxy.send_event(UserEvent::Activate);
        }
    });
    let theme_observer = Native::watch_tray_theme({
        let proxy = proxy.clone();
        move || {
            let _ = proxy.send_event(UserEvent::Theme);
        }
    });

    let mut items = Items::new(lang, updater.is_some())?;
    let mut editor_window: Option<EditorWindow> = None;
    let mut permission_allowed = core.os.can_post_events();
    let mut next_permission_check =
        (Native::NEEDS_PERMISSION_POLL && !permission_allowed).then(|| Instant::now() + PERMISSION_CHECK);
    // A key input permission granted while the app runs takes effect only after a relaunch, so the app restarts
    // itself once when it notices one.
    let mut restart_when_trusted = Native::NEEDS_PERMISSION_POLL && !Native::trusted();
    let mut stopped = false;

    event_loop.run(move |event, target, control_flow| {
        let _keep = (&runtime, &front_app_observer, &activate_observer, &theme_observer);
        *control_flow = match next_permission_check {
            Some(deadline) => ControlFlow::WaitUntil(deadline),
            None => ControlFlow::Wait,
        };

        let open_editor = |window_slot: &mut Option<EditorWindow>, screen: Option<&str>| {
            let url = services.editor.native_url(screen);
            let drop_proxy = proxy.clone();
            let ipc_proxy = proxy.clone();
            if let Err(error) = EditorWindow::open_or_focus(
                window_slot,
                target,
                crate::host::window::OpenOptions {
                    url: &url,
                    allowed_origin: &editor_origin,
                    webview_dir: &webview_dir,
                    screen,
                },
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

        // Check permission deadline on any wake so active mouse/window events never starve detection.
        if let Some(deadline) = next_permission_check
            && Instant::now() >= deadline
        {
            let allowed = core.os.can_post_events();
            if !allowed && restart_when_trusted && Native::trusted() {
                restart_when_trusted = false;
                match Native::relaunch_after_exit() {
                    Ok(()) => {
                        tracing::info!("restarting so key input is allowed");
                        EditorWindow::close(&mut editor_window);
                        quit(&services, &mut items, &mut stopped, control_flow);
                        return;
                    }
                    Err(error) => tracing::warn!("could not restart to allow key input: {error}"),
                }
            }
            if allowed != permission_allowed {
                permission_allowed = allowed;
                core.notify_settings_changed(Native::opens_at_login(), allowed);
            }
            items.show_permission(!allowed);
            next_permission_check = if allowed { None } else { Some(Instant::now() + PERMISSION_CHECK) };
            *control_flow = match next_permission_check {
                Some(next) => ControlFlow::WaitUntil(next),
                None => ControlFlow::Wait,
            };
        }

        match event {
            Event::NewEvents(StartCause::Init) => {
                items.status.set_text(status(&core, &services));
                items.show_permission(!permission_allowed);
                let builder = TrayIconBuilder::new()
                    .with_menu(Box::new(items.menu.clone()))
                    .with_menu_on_left_click(Native::TRAY_MENU_ON_LEFT_CLICK)
                    .with_tooltip("OpenStreamDeck");
                #[cfg(target_os = "macos")]
                let builder = builder.with_icon_templated(icon(Native::tray_icon_color()));
                #[cfg(not(target_os = "macos"))]
                let builder = builder.with_icon(icon(Native::tray_icon_color()));
                items.icon = builder.build().inspect_err(|error| tracing::error!("tray icon failed: {error}")).ok();
                if open_editor_on_init {
                    open_editor(&mut editor_window, None);
                }
            }
            Event::Opened { urls } => {
                let mut opened = false;
                for url in urls {
                    if handle_external_open(&core, url.as_str()) {
                        opened = true;
                    }
                }
                if opened {
                    open_editor(&mut editor_window, None);
                }
            }
            Event::Reopen { .. } | Event::UserEvent(UserEvent::Activate) => {
                let _ = drain_inbox(&core, &inbox_dir);
                open_editor(&mut editor_window, None);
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
                if let Some(window) = &editor_window {
                    window.set_dark_theme(Native::system_uses_dark_theme());
                }
            }
            Event::UserEvent(UserEvent::Update(version)) => {
                core.set_available_update(version.clone());
                if let Some(update) = &items.update {
                    update.set_text(match version {
                        Some(version) => lang.install_update(&version),
                        None => lang.check_for_updates().to_string(),
                    });
                }
            }
            Event::UserEvent(UserEvent::CheckForUpdates) => {
                if let Some(updater) = &updater {
                    updater.check_for_updates();
                }
            }
            Event::UserEvent(UserEvent::Pick(kind, reply)) => {
                let owner = editor_window.as_ref().and_then(EditorWindow::hwnd_raw);
                let _ = reply.send(Native::pick(kind, owner));
            }
            Event::UserEvent(UserEvent::SaveFile(filename, extension, reply)) => {
                let owner = editor_window.as_ref().and_then(EditorWindow::hwnd_raw);
                let _ = reply.send(Native::save_file(&filename, &extension, owner));
            }
            Event::UserEvent(UserEvent::SyncLoginCheck(checked)) => {
                items.login.set_checked(checked);
            }
            Event::UserEvent(UserEvent::NativeDrop { paths, x, y }) => {
                if paths.len() == 1 && is_importable_file(&paths[0]) {
                    if handle_external_open(&core, &paths[0]) {
                        open_editor(&mut editor_window, None);
                    }
                } else if let Some(window) = &editor_window {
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
            Event::UserEvent(UserEvent::InstallAndQuit(installer_path)) => {
                EditorWindow::close(&mut editor_window);
                quit(&services, &mut items, &mut stopped, control_flow);
                // Drop the single-instance lock BEFORE launching the Windows silent installer so Inno Setup's
                // AppMutex check never aborts due to a race.
                let _ = lock.take();
                #[cfg(target_os = "windows")]
                if let Some(path) = installer_path
                    && let Err(error) = crate::updater::spawn_installer(&path)
                {
                    tracing::error!("failed to start verified installer: {error:#}");
                }
                #[cfg(not(target_os = "windows"))]
                let _ = installer_path;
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
                    let actual = Native::opens_at_login();
                    items.login.set_checked(actual);
                    core.notify_settings_changed(actual, core.os.can_post_events());
                } else if let Some(updater) = &updater
                    && items.update.as_ref().is_some_and(|update| update.id() == id)
                {
                    updater.check_for_updates();
                } else if id == items.quit.id() {
                    EditorWindow::close(&mut editor_window);
                    quit(&services, &mut items, &mut stopped, control_flow);
                }
            }
            Event::LoopDestroyed if !stopped => {
                stopped = true;
                services.stop();
            }
            _ => {}
        }
    })
}

fn quit(services: &Services, items: &mut Items, stopped: &mut bool, control_flow: &mut ControlFlow) {
    if !*stopped {
        *stopped = true;
        services.stop();
    }
    items.icon = None;
    *control_flow = ControlFlow::Exit;
}

fn status(core: &Core, services: &Services) -> String {
    match &services.phone {
        Ok(_) => core.lang.phones_connected(Core::connected_count(&core.sessions().borrow())),
        Err(error) if error.kind() == std::io::ErrorKind::AddrInUse => core.lang.port_in_use(services.phone_port_bound),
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

const MAX_EXTERNAL_FILE_BYTES: u64 = 32 * 1024 * 1024;

fn is_importable_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".osdprofile") || lower.ends_with(".streamdeckprofile") || lower.ends_with(".osd.json")
}

fn drain_inbox(core: &Core, inbox_dir: &std::path::Path) -> bool {
    let Ok(entries) = std::fs::read_dir(inbox_dir) else {
        return false;
    };
    let mut handled = false;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let content = std::fs::read_to_string(&path).ok();
        let _ = std::fs::remove_file(&path);
        if let Some(text) = content
            && handle_external_open(core, text.trim())
        {
            handled = true;
        }
    }
    handled
}

fn handle_external_open(core: &Core, raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.starts_with("openstreamdeck://pair") {
        let message = match core.lang {
            Lang::Ko => "페어링 코드는 폰의 OpenStreamDeck 앱으로 스캔해 주세요.",
            Lang::En => "Scan pairing links with the OpenStreamDeck app on your phone.",
        };
        core.notify_message(message);
        return true;
    }
    let platform = core.os.platform();
    let use_ko = matches!(core.lang, Lang::Ko);
    if trimmed.starts_with("openstreamdeck://") || trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        match portable::parse_import_text(trimmed, platform, use_ko) {
            Ok(parsed) => {
                core.enqueue_pending_import(parsed);
                return true;
            }
            Err(error) => {
                tracing::warn!("could not open shared deck link: {error:#}");
                core.notify_message(error.to_string());
                return true;
            }
        }
    }

    let file_path = if let Some(rest) = trimmed.strip_prefix("file://") {
        percent_decode_file_url(rest)
    } else {
        trimmed.to_owned()
    };
    if !is_importable_file(&file_path) {
        return false;
    }
    let path = std::path::Path::new(&file_path);
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() > MAX_EXTERNAL_FILE_BYTES {
        return false;
    }
    match std::fs::read(path).and_then(|bytes| {
        portable::parse_import_bytes(&bytes, platform).map_err(|err| std::io::Error::other(err.to_string()))
    }) {
        Ok(parsed) => {
            core.enqueue_pending_import(parsed);
            true
        }
        Err(error) => {
            tracing::warn!("could not open profile file: {error:#}");
            core.notify_message(error.to_string());
            true
        }
    }
}

fn percent_decode_file_url(raw: &str) -> String {
    let stripped = raw.strip_prefix("localhost").unwrap_or(raw);
    let bytes = stripped.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
