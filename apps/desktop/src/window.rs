use serde_json::json;
#[cfg(target_os = "macos")]
use tao::platform::macos::WindowBuilderExtMacOS;
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    event_loop::EventLoopWindowTarget,
    window::{Window, WindowBuilder, WindowId},
};
use wry::{DragDropEvent, WebView, WebViewBuilder};

const DEFAULT_WIDTH: f64 = 1180.0;
const DEFAULT_HEIGHT: f64 = 760.0;
const MIN_WIDTH: f64 = 860.0;
const MIN_HEIGHT: f64 = 560.0;

pub struct EditorWindow {
    window: Window,
    webview: WebView,
}

impl EditorWindow {
    pub fn id(&self) -> WindowId {
        self.window.id()
    }

    pub fn open_or_focus<T>(
        slot: &mut Option<EditorWindow>,
        target: &EventLoopWindowTarget<T>,
        url: &str,
        screen: Option<&str>,
        on_drop: impl Fn(Vec<String>, i32, i32) + 'static,
        on_ipc: impl Fn(String) + 'static,
    ) -> anyhow::Result<()> {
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

        let mut builder = WindowBuilder::new()
            .with_title("OpenStreamDeck")
            .with_inner_size(LogicalSize::new(DEFAULT_WIDTH, DEFAULT_HEIGHT))
            .with_min_inner_size(LogicalSize::new(MIN_WIDTH, MIN_HEIGHT))
            .with_visible(false);

        if let Some(monitor) = target.primary_monitor().or_else(|| target.available_monitors().next()) {
            let scale = monitor.scale_factor();
            let monitor_pos = monitor.position().to_logical::<f64>(scale);
            let monitor_size = monitor.size().to_logical::<f64>(scale);
            let x = monitor_pos.x + ((monitor_size.width - DEFAULT_WIDTH) / 2.0).max(0.0);
            let y = monitor_pos.y + ((monitor_size.height - DEFAULT_HEIGHT) / 2.0).max(0.0);
            builder = builder.with_position(LogicalPosition::new(x, y));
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
        let webview = WebViewBuilder::new()
            .with_url(url)
            .with_ipc_handler(move |request| {
                on_ipc(request.into_body());
            })
            .with_drag_drop_handler(move |event| {
                if let DragDropEvent::Drop { paths, position } = event {
                    let strings: Vec<String> =
                        paths.into_iter().map(|path| path.to_string_lossy().into_owned()).collect();
                    if !strings.is_empty() {
                        on_drop(strings, position.0, position.1);
                    }
                }
                true
            })
            .build(&window)?;

        activate_app(true);
        window.set_visible(true);
        window.set_focus();

        *slot = Some(EditorWindow { window, webview });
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
            _ => {}
        }
    }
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
