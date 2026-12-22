use std::path::Path;

use resvg::{tiny_skia, usvg};
use serde_json::json;
#[cfg(target_os = "macos")]
use tao::platform::macos::WindowBuilderExtMacOS;
#[cfg(target_os = "windows")]
use tao::platform::windows::WindowExtWindows;
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopWindowTarget,
    window::{Icon as WindowIcon, Window, WindowBuilder, WindowId},
};
#[cfg(target_os = "macos")]
use tray_icon::menu::{Menu, PredefinedMenuItem, Submenu};
#[cfg(target_os = "windows")]
use wry::WebContext;
use wry::{DragDropEvent, NewWindowResponse, WebView, WebViewBuilder};

use crate::os::Native;

const DEFAULT_WIDTH: f64 = 1180.0;
const DEFAULT_HEIGHT: f64 = 760.0;
const MIN_WIDTH: f64 = 860.0;
const MIN_HEIGHT: f64 = 560.0;
const DARK_BG: (u8, u8, u8, u8) = (22, 22, 23, 255);
const LIGHT_BG: (u8, u8, u8, u8) = (242, 242, 243, 255);

const APP_ICON_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="14" fill="#171718"/><g fill="#FFFFFF"><rect x="13" y="13" width="10" height="10" rx="2.6"/><rect x="27" y="13" width="10" height="10" rx="2.6"/><rect x="41" y="13" width="10" height="10" rx="2.6"/><rect x="13" y="27" width="10" height="10" rx="2.6"/><rect x="27" y="27" width="10" height="10" rx="2.6"/><rect x="41" y="27" width="10" height="10" rx="2.6"/><rect x="13" y="41" width="10" height="10" rx="2.6"/><rect x="27" y="41" width="10" height="10" rx="2.6"/><rect x="41" y="41" width="10" height="10" rx="2.6"/></g></svg>"##;

/// Field declaration order matters: `webview` MUST drop before `window` so COM/WKWebView controllers tear down
/// while their parent HWND/NSWindow is still valid.
pub struct EditorWindow {
    webview: WebView,
    #[cfg(target_os = "windows")]
    _web_context: WebContext,
    #[cfg(target_os = "macos")]
    _app_menu: Option<Menu>,
    window: Window,
}

pub struct OpenOptions<'a> {
    pub url: &'a str,
    pub allowed_origin: &'a str,
    pub webview_dir: &'a Path,
    pub screen: Option<&'a str>,
}

impl EditorWindow {
    pub fn id(&self) -> WindowId {
        self.window.id()
    }

    #[cfg(target_os = "windows")]
    pub fn hwnd_raw(&self) -> Option<isize> {
        Some(self.window.hwnd())
    }

    #[cfg(not(target_os = "windows"))]
    pub fn hwnd_raw(&self) -> Option<isize> {
        None
    }

    pub fn set_dark_theme(&self, dark: bool) {
        #[cfg(target_os = "windows")]
        crate::os::windows::set_dark_titlebar(self.window.hwnd(), dark);
        #[cfg(not(target_os = "windows"))]
        let _ = dark;
    }

    pub fn open_or_focus<T>(
        slot: &mut Option<EditorWindow>,
        target: &EventLoopWindowTarget<T>,
        options: OpenOptions<'_>,
        on_drop: impl Fn(Vec<String>, i32, i32) + 'static,
        on_ipc: impl Fn(String) + 'static,
    ) -> anyhow::Result<()> {
        let OpenOptions { url, allowed_origin, webview_dir, screen } = options;
        if let Some(existing) = slot.as_ref() {
            if existing.window.is_minimized() {
                existing.window.set_minimized(false);
            }
            existing.window.set_focus();
            activate_app(true);
            if screen == Some("pair") {
                let _ = existing.webview.evaluate_script("window.dispatchEvent(new CustomEvent('osd:open-pair'));");
            }
            return Ok(());
        }

        let mut width = DEFAULT_WIDTH;
        let mut height = DEFAULT_HEIGHT;
        let mut min_width = MIN_WIDTH;
        let mut min_height = MIN_HEIGHT;
        let mut position = None;

        if let Some(monitor) = target.primary_monitor().or_else(|| target.available_monitors().next()) {
            let scale = monitor.scale_factor();
            let monitor_pos = monitor.position().to_logical::<f64>(scale);
            let monitor_size = monitor.size().to_logical::<f64>(scale);
            let avail_w = (monitor_size.width - 40.0).max(480.0);
            let avail_h = (monitor_size.height - 64.0).max(400.0);
            width = DEFAULT_WIDTH.min(avail_w);
            height = DEFAULT_HEIGHT.min(avail_h);
            min_width = MIN_WIDTH.min(avail_w);
            min_height = MIN_HEIGHT.min(avail_h);
            let x = monitor_pos.x + ((monitor_size.width - width) / 2.0).max(0.0);
            let y = monitor_pos.y + ((monitor_size.height - height) / 2.0).max(0.0);
            position = Some(LogicalPosition::new(x, y));
        }

        let mut builder = WindowBuilder::new()
            .with_title("OpenStreamDeck")
            .with_inner_size(LogicalSize::new(width, height))
            .with_min_inner_size(LogicalSize::new(min_width, min_height))
            .with_visible(false);

        if let Some(pos) = position {
            builder = builder.with_position(pos);
        }

        if let Some(icon) = window_icon() {
            builder = builder.with_window_icon(Some(icon));
        }

        #[cfg(target_os = "macos")]
        {
            builder = builder
                .with_titlebar_transparent(true)
                .with_title_hidden(true)
                .with_fullsize_content_view(true)
                .with_automatic_window_tabbing(false);
        }

        let window = builder.build(target)?;
        let dark = Native::system_uses_dark_theme();
        #[cfg(target_os = "windows")]
        crate::os::windows::set_dark_titlebar(window.hwnd(), dark);

        #[cfg(target_os = "macos")]
        let app_menu = install_macos_menu();

        let origin = allowed_origin.to_owned();
        let new_window_origin = origin.clone();
        let bg = if dark { DARK_BG } else { LIGHT_BG };
        let drop_scale = if cfg!(target_os = "windows") { window.scale_factor() } else { 1.0 };

        #[cfg(target_os = "windows")]
        let (webview, _web_context) = {
            let _ = std::fs::create_dir_all(webview_dir);
            let mut web_context = WebContext::new(Some(webview_dir.to_path_buf()));
            let webview = configure_webview(
                WebViewBuilder::new_with_web_context(&mut web_context),
                url,
                bg,
                origin,
                new_window_origin,
                drop_scale,
                on_drop,
                on_ipc,
            )
            .build(&window)?;
            (webview, web_context)
        };

        #[cfg(not(target_os = "windows"))]
        let webview = {
            let _ = webview_dir;
            configure_webview(WebViewBuilder::new(), url, bg, origin, new_window_origin, drop_scale, on_drop, on_ipc)
                .build(&window)?
        };

        activate_app(true);
        window.set_visible(true);
        window.set_focus();

        *slot = Some(EditorWindow {
            webview,
            #[cfg(target_os = "windows")]
            _web_context,
            #[cfg(target_os = "macos")]
            _app_menu: app_menu,
            window,
        });
        Ok(())
    }

    pub fn close(slot: &mut Option<EditorWindow>) {
        if slot.take().is_some() {
            activate_app(false);
        }
    }

    pub fn dispatch_drop(&self, paths: &[String], x: i32, y: i32) {
        let payload = json!({ "paths": paths, "x": x, "y": y });
        let script = format!("window.__osdNativeDrop && window.__osdNativeDrop({payload});");
        let _ = self.webview.evaluate_script(&script);
    }

    pub fn handle_ipc(&self, message: &str) {
        match message {
            "drag" => {
                let _ = self.window.drag_window();
            }
            "zoom" => {
                self.window.set_maximized(!self.window.is_maximized());
            }
            "theme:dark" => self.set_dark_theme(true),
            "theme:light" => self.set_dark_theme(false),
            _ => {}
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn configure_webview<'a>(
    builder: WebViewBuilder<'a>,
    url: &str,
    bg: (u8, u8, u8, u8),
    origin: String,
    new_window_origin: String,
    drop_scale: f64,
    on_drop: impl Fn(Vec<String>, i32, i32) + 'static,
    on_ipc: impl Fn(String) + 'static,
) -> WebViewBuilder<'a> {
    builder
        .with_background_color(bg)
        .with_url(url)
        .with_navigation_handler(move |target| {
            if target.starts_with(&origin) || target == "about:blank" {
                return true;
            }
            if target.starts_with("https://") || target.starts_with("http://") {
                Native::open_url(&target);
            }
            false
        })
        .with_new_window_req_handler(move |target, _features| {
            if !target.starts_with(&new_window_origin)
                && (target.starts_with("https://") || target.starts_with("http://"))
            {
                Native::open_url(&target);
            }
            NewWindowResponse::Deny
        })
        .with_ipc_handler(move |request| {
            on_ipc(request.into_body());
        })
        .with_drag_drop_handler(move |event| {
            if let DragDropEvent::Drop { paths, position } = event {
                let strings: Vec<String> = paths.into_iter().map(|path| path.to_string_lossy().into_owned()).collect();
                if !strings.is_empty() {
                    let x = (f64::from(position.0) / drop_scale).round() as i32;
                    let y = (f64::from(position.1) / drop_scale).round() as i32;
                    on_drop(strings, x, y);
                }
            }
            true
        })
}

fn window_icon() -> Option<WindowIcon> {
    let tree = usvg::Tree::from_str(APP_ICON_SVG, &usvg::Options::default(), &usvg::Resolvers::default()).ok()?;
    let size = 64u32;
    let mut pixmap = tiny_skia::Pixmap::new(size, size)?;
    resvg::render(&tree, tiny_skia::Transform::identity(), &mut pixmap.as_mut());
    let rgba: Vec<u8> = pixmap
        .pixels()
        .iter()
        .flat_map(|pixel| {
            let c = pixel.demultiply();
            [c.red(), c.green(), c.blue(), c.alpha()]
        })
        .collect();
    WindowIcon::from_rgba(rgba, size, size).ok()
}

/// Installs standard App/Edit/Window menus on macOS so WKWebView text fields support native
/// Cmd+C/V/X/A/Z/Shift+Cmd+Z and Cmd+W closes the Editor window cleanly.
#[cfg(target_os = "macos")]
fn install_macos_menu() -> Option<Menu> {
    let menu = Menu::new();
    let app = Submenu::with_items(
        "OpenStreamDeck",
        true,
        &[
            &PredefinedMenuItem::about(None, None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::hide(None),
            &PredefinedMenuItem::hide_others(None),
            &PredefinedMenuItem::show_all(None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::quit(None),
        ],
    )
    .ok()?;
    let edit = Submenu::with_items(
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(None),
            &PredefinedMenuItem::redo(None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::cut(None),
            &PredefinedMenuItem::copy(None),
            &PredefinedMenuItem::paste(None),
            &PredefinedMenuItem::select_all(None),
        ],
    )
    .ok()?;
    let window = Submenu::with_items(
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(None),
            &PredefinedMenuItem::maximize(None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::close_window(None),
        ],
    )
    .ok()?;
    menu.append_items(&[&app, &edit, &window]).ok()?;
    menu.init_for_nsapp();
    Some(menu)
}

#[cfg(target_os = "macos")]
fn activate_app(regular: bool) {
    if let Some(mtm) = objc2::MainThreadMarker::new() {
        let app = objc2_app_kit::NSApplication::sharedApplication(mtm);
        let policy = if regular {
            objc2_app_kit::NSApplicationActivationPolicy::Regular
        } else {
            objc2_app_kit::NSApplicationActivationPolicy::Accessory
        };
        app.setActivationPolicy(policy);
        if regular {
            app.activate();
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn activate_app(_regular: bool) {}
