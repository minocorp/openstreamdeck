use std::{
    fs::{self, File},
    io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    ptr::NonNull,
};

use block2::RcBlock;
use image::{RgbaImage, imageops};
use objc2::{
    MainThreadMarker,
    rc::{Retained, autoreleasepool},
    runtime::ProtocolObject,
};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSEvent, NSEventModifierFlags, NSEventType, NSModalResponseOK,
    NSOpenPanel, NSRunningApplication, NSWorkspace, NSWorkspaceApplicationKey,
    NSWorkspaceDidActivateApplicationNotification,
};
use objc2_application_services::AXIsProcessTrusted;
use objc2_core_foundation::{
    CFMutableAttributedString, CFRange, CFRetained, CFString, CGFloat, CGPoint, CGRect, CGSize,
};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextGetData, CGColorSpace, CGContext, CGEvent, CGEventFlags, CGEventSource,
    CGEventSourceStateID, CGEventTapLocation, CGImageAlphaInfo, CGImageByteOrderInfo, CGInterpolationQuality,
    CGPreflightPostEventAccess, CGRequestPostEventAccess, kCGColorSpaceSRGB,
};
use objc2_core_text::{CTFont, CTLine, kCTFontAttributeName};
use objc2_foundation::{
    NSBundle, NSFileManager, NSNotification, NSObjectProtocol, NSPoint, NSRect, NSSize, NSString, NSURL,
};
use objc2_service_management::{SMAppService, SMAppServiceStatus};
use objc2_system_configuration::SCDynamicStore;

use super::{AppIcon, Failure, InstalledApp, Os, Pick, Platform, RunningApp};
use crate::{
    app::Paths,
    config::MediaKey,
    keys::{Hotkey, Key},
};

const ACCESSIBILITY_SETTINGS: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
const UNICODE_CHUNK: usize = 20;
/// macOS draws an app icon's rounded square 824 points wide on its 1024-point canvas, inside a shadow.
const ICON_BODY: f64 = 824.0 / 1024.0;
/// Covering keys keep 98% of that square, so its edges and corners fall just outside the key's.
const ICON_KEPT: f64 = 0.98;

pub struct InstanceLock(#[allow(dead_code)] File);
pub struct FrontAppGuard(#[allow(dead_code)] Retained<ProtocolObject<dyn NSObjectProtocol>>);
pub struct TrayThemeGuard;

pub struct Native;

impl Native {
    pub const TRAY_MENU_ON_LEFT_CLICK: bool = true;
    pub const NEEDS_PERMISSION_POLL: bool = true;

    pub fn single_instance(paths: &Paths) -> io::Result<Option<InstanceLock>> {
        fs::create_dir_all(&paths.root)?;
        let lock = File::create(paths.root.join("running.lock"))?;
        if lock.try_lock().is_err() {
            return Ok(None);
        }
        Ok(Some(InstanceLock(lock)))
    }

    pub fn tray_icon_color() -> &'static str {
        "#000"
    }

    pub fn watch_tray_theme(_on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
        TrayThemeGuard
    }

    pub fn request_post_events() {
        if !CGRequestPostEventAccess() {
            Self::open_url(ACCESSIBILITY_SETTINGS);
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

    pub fn front_app() -> Option<String> {
        autoreleasepool(|_| NSWorkspace::sharedWorkspace().frontmostApplication().and_then(|app| bundle_id(&app)))
    }

    pub fn observe_front_app(on_change: impl Fn(Option<String>) + 'static) -> FrontAppGuard {
        let block = RcBlock::new(move |notification: NonNull<NSNotification>| {
            let notification = unsafe { notification.as_ref() };
            let app = notification
                .userInfo()
                .and_then(|info| info.objectForKey(unsafe { NSWorkspaceApplicationKey }))
                .and_then(|object| object.downcast::<NSRunningApplication>().ok());
            on_change(app.and_then(|app| bundle_id(&app)));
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

    pub fn opens_at_login() -> bool {
        unsafe { SMAppService::mainAppService().status() == SMAppServiceStatus::Enabled }
    }

    pub fn set_opens_at_login(enabled: bool) -> Result<(), String> {
        let service = unsafe { SMAppService::mainAppService() };
        let result =
            unsafe { if enabled { service.registerAndReturnError() } else { service.unregisterAndReturnError() } };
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

    fn require_post_events() -> Result<(), Failure> {
        if CGPreflightPostEventAccess() { Ok(()) } else { Err(Failure::Permission) }
    }
}

impl Os for Native {
    fn platform(&self) -> Platform {
        Platform::Macos
    }

    fn computer_name(&self) -> String {
        unsafe { SCDynamicStore::computer_name(None, std::ptr::null_mut()) }
            .map_or_else(|| "Mac".into(), |name| name.to_string())
    }

    fn can_post_events(&self) -> bool {
        CGPreflightPostEventAccess()
    }

    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure> {
        Self::require_post_events()?;
        let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState);
        let post = |code: u16, down: bool, flags: CGEventFlags| {
            let event = CGEvent::new_keyboard_event(source.as_deref(), code, down).ok_or(Failure::Unsupported)?;
            CGEvent::set_flags(Some(&event), flags);
            CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
            Ok(())
        };
        let m = hotkey.modifiers;
        let held: Vec<(u16, CGEventFlags)> = [
            (m.meta, 0x37, CGEventFlags::MaskCommand),
            (m.ctrl, 0x3B, CGEventFlags::MaskControl),
            (m.alt, 0x3A, CGEventFlags::MaskAlternate),
            (m.shift, 0x38, CGEventFlags::MaskShift),
        ]
        .into_iter()
        .filter_map(|(on, code, flag)| on.then_some((code, flag)))
        .collect();
        let mut flags = CGEventFlags::empty();
        for &(code, flag) in &held {
            flags |= flag;
            post(code, true, flags)?;
        }
        let (code, extra) = key_code(hotkey.key);
        post(code, true, flags | extra)?;
        post(code, false, flags | extra)?;
        for &(code, flag) in held.iter().rev() {
            flags.remove(flag);
            post(code, false, flags)?;
        }
        Ok(())
    }

    fn text(&self, text: &str) -> Result<(), Failure> {
        Self::require_post_events()?;
        let units: Vec<u16> = text.encode_utf16().collect();
        let mut start = 0;
        while start < units.len() {
            let mut end = (start + UNICODE_CHUNK).min(units.len());
            if end < units.len() && (0xDC00..0xE000).contains(&units[end]) {
                end -= 1;
            }
            let chunk = &units[start..end];
            for down in [true, false] {
                let event = CGEvent::new_keyboard_event(None, 0, down).ok_or(Failure::Unsupported)?;
                CGEvent::set_flags(Some(&event), CGEventFlags::empty());
                unsafe { CGEvent::keyboard_set_unicode_string(Some(&event), chunk.len() as _, chunk.as_ptr()) };
                CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
            }
            start = end;
        }
        Ok(())
    }

    fn media(&self, key: MediaKey) -> Result<(), Failure> {
        Self::require_post_events()?;
        let code: isize = match key {
            MediaKey::VolumeUp => 0,
            MediaKey::VolumeDown => 1,
            MediaKey::Mute => 7,
            MediaKey::PlayPause => 16,
            MediaKey::NextTrack => 19,
            MediaKey::PreviousTrack => 20,
        };
        autoreleasepool(|_| {
            for state in [0xA, 0xB] {
                let event = NSEvent::otherEventWithType_location_modifierFlags_timestamp_windowNumber_context_subtype_data1_data2(
                    NSEventType::SystemDefined,
                    NSPoint::new(0.0, 0.0),
                    NSEventModifierFlags(state << 8),
                    0.0,
                    0,
                    None,
                    8,
                    (code << 16) | ((state as isize) << 8),
                    -1,
                )
                .and_then(|event| event.CGEvent())
                .ok_or(Failure::Unsupported)?;
                CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
            }
            Ok(())
        })
    }

    fn shell(&self, command: &str) -> Command {
        let shell = std::env::var("SHELL").ok().filter(|shell| !shell.is_empty()).unwrap_or_else(|| "/bin/zsh".into());
        let mut process = Command::new(shell);
        process.args(["-l", "-c", command]);
        process
    }

    fn open(&self, target: &str) -> Result<(), Failure> {
        let output = Command::new("/usr/bin/open")
            .arg(target)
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
            .unwrap_or_else(|| format!("Exited with {}", output.status.code().unwrap_or(-1)));
        Err(Failure::Message(message))
    }

    fn shortcut(&self, name: &str) -> Option<Command> {
        let mut process = Command::new("/usr/bin/shortcuts");
        process.args(["run", name]);
        Some(process)
    }

    fn shortcuts(&self) -> Vec<String> {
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

    fn emoji(&self, emoji: &str, size: u32) -> Option<RgbaImage> {
        autoreleasepool(|_| {
            let bitmap = Bitmap::new(size)?;
            let side = CGFloat::from(size);
            let probe = emoji_line(emoji, 100.0)?;
            let bounds = unsafe { probe.image_bounds(Some(&bitmap.context)) };
            let longest = bounds.size.width.max(bounds.size.height);
            if longest <= 0.0 {
                return None;
            }
            let line = emoji_line(emoji, 100.0 * side / longest)?;
            let bounds = unsafe { line.image_bounds(Some(&bitmap.context)) };
            CGContext::set_text_position(
                Some(&bitmap.context),
                (side - bounds.size.width) / 2.0 - bounds.origin.x,
                (side - bounds.size.height) / 2.0 - bounds.origin.y,
            );
            unsafe { line.draw(&bitmap.context) };
            bitmap.into_image()
        })
    }

    fn app_icon(&self, target: &str, size: u32) -> Option<RgbaImage> {
        let path = Path::new(target);
        if !path.is_absolute() || !path.exists() {
            return None;
        }
        let path = path.canonicalize().ok()?;
        autoreleasepool(|_| {
            let icon = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path.to_str()?));
            let side = CGFloat::from(size);
            let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side));
            let image = unsafe { icon.CGImageForProposedRect_context_hints(&mut rect, None, None) }?;
            let bitmap = Bitmap::new(size)?;
            CGContext::set_interpolation_quality(Some(&bitmap.context), CGInterpolationQuality::High);
            CGContext::draw_image(
                Some(&bitmap.context),
                CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(side, side)),
                Some(&image),
            );
            bitmap.into_image()
        })
    }

    fn key_app_icon(&self, target: &str, size: u32) -> Option<AppIcon> {
        let full = self.app_icon(target, (f64::from(size) / (ICON_BODY * ICON_KEPT)).ceil() as u32)?;
        let side = (f64::from(full.width().min(full.height())) * ICON_BODY * ICON_KEPT)
            .round()
            .clamp(1.0, f64::from(full.width().min(full.height()))) as u32;
        let cropped =
            imageops::crop_imm(&full, (full.width() - side) / 2, (full.height() - side) / 2, side, side).to_image();
        let image =
            if side == size { cropped } else { imageops::resize(&cropped, size, size, imageops::FilterType::Lanczos3) };
        Some(AppIcon { image, covers: true })
    }

    fn running_apps(&self) -> Vec<RunningApp> {
        autoreleasepool(|_| {
            let mut apps: Vec<RunningApp> = NSWorkspace::sharedWorkspace()
                .runningApplications()
                .iter()
                .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
                .filter_map(|app| {
                    Some(RunningApp { bundle_id: bundle_id(&app)?, name: app.localizedName()?.to_string() })
                })
                .collect();
            apps.sort_by_key(|app| app.name.to_lowercase());
            apps.dedup_by(|a, b| a.bundle_id == b.bundle_id);
            apps
        })
    }

    fn installed_apps(&self) -> Vec<InstalledApp> {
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
                    let bundle_id =
                        NSBundle::bundleWithPath(&NSString::from_str(full))?.bundleIdentifier()?.to_string();
                    let name = files.displayNameAtPath(&NSString::from_str(full)).to_string();
                    let name = name.strip_suffix(".app").unwrap_or(&name).to_owned();
                    Some(InstalledApp { name, path: full.to_owned(), bundle_id })
                })
                .collect()
        });
        apps.sort_by_key(|app| app.name.to_lowercase());
        apps.dedup_by(|a, b| a.path == b.path);
        apps
    }
}

fn is_app(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "app")
}

fn bundle_id(app: &NSRunningApplication) -> Option<String> {
    app.bundleIdentifier().map(|id| id.to_string())
}

fn key_code(key: Key) -> (u16, CGEventFlags) {
    let function = CGEventFlags::MaskSecondaryFn;
    let arrow = CGEventFlags::MaskSecondaryFn | CGEventFlags::MaskNumericPad;
    match key {
        Key::Char(c) => (char_code(c), CGEventFlags::empty()),
        Key::F(n) => (F_KEYS[usize::from(n) - 1], function),
        Key::Left => (0x7B, arrow),
        Key::Right => (0x7C, arrow),
        Key::Down => (0x7D, arrow),
        Key::Up => (0x7E, arrow),
        Key::Home => (0x73, function),
        Key::PageUp => (0x74, function),
        Key::Delete => (0x75, function),
        Key::End => (0x77, function),
        Key::PageDown => (0x79, function),
        Key::Enter => (0x24, CGEventFlags::empty()),
        Key::Tab => (0x30, CGEventFlags::empty()),
        Key::Space => (0x31, CGEventFlags::empty()),
        Key::Backspace => (0x33, CGEventFlags::empty()),
        Key::Escape => (0x35, CGEventFlags::empty()),
    }
}

const F_KEYS: [u16; 19] =
    [0x7A, 0x78, 0x63, 0x76, 0x60, 0x61, 0x62, 0x64, 0x65, 0x6D, 0x67, 0x6F, 0x69, 0x6B, 0x71, 0x6A, 0x40, 0x4F, 0x50];

fn char_code(c: char) -> u16 {
    match c {
        'a' => 0x00,
        's' => 0x01,
        'd' => 0x02,
        'f' => 0x03,
        'h' => 0x04,
        'g' => 0x05,
        'z' => 0x06,
        'x' => 0x07,
        'c' => 0x08,
        'v' => 0x09,
        'b' => 0x0B,
        'q' => 0x0C,
        'w' => 0x0D,
        'e' => 0x0E,
        'r' => 0x0F,
        'y' => 0x10,
        't' => 0x11,
        '1' => 0x12,
        '2' => 0x13,
        '3' => 0x14,
        '4' => 0x15,
        '6' => 0x16,
        '5' => 0x17,
        '=' => 0x18,
        '9' => 0x19,
        '7' => 0x1A,
        '-' => 0x1B,
        '8' => 0x1C,
        '0' => 0x1D,
        ']' => 0x1E,
        'o' => 0x1F,
        'u' => 0x20,
        '[' => 0x21,
        'i' => 0x22,
        'p' => 0x23,
        'l' => 0x25,
        'j' => 0x26,
        '\'' => 0x27,
        'k' => 0x28,
        ';' => 0x29,
        '\\' => 0x2A,
        ',' => 0x2B,
        '/' => 0x2C,
        'n' => 0x2D,
        'm' => 0x2E,
        '.' => 0x2F,
        '`' => 0x32,
        _ => unreachable!("keys::Key only holds documented characters"),
    }
}

fn emoji_line(text: &str, size: CGFloat) -> Option<CFRetained<CTLine>> {
    let font = unsafe { CTFont::with_name(&CFString::from_str("AppleColorEmoji"), size, std::ptr::null()) };
    let string = CFMutableAttributedString::new(None, 0)?;
    let length = text.encode_utf16().count() as isize;
    unsafe {
        CFMutableAttributedString::replace_string(Some(&string), CFRange::new(0, 0), Some(&CFString::from_str(text)));
        CFMutableAttributedString::set_attribute(
            Some(&string),
            CFRange::new(0, length),
            Some(kCTFontAttributeName),
            Some(&font),
        );
        Some(CTLine::with_attributed_string(&string))
    }
}

struct Bitmap {
    context: CFRetained<CGContext>,
    size: u32,
}

impl Bitmap {
    fn new(size: u32) -> Option<Bitmap> {
        let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))?;
        let info = CGImageAlphaInfo::PremultipliedLast.0 | CGImageByteOrderInfo::Order32Big.0;
        let side = size as usize;
        let context =
            unsafe { CGBitmapContextCreate(std::ptr::null_mut(), side, side, 8, side * 4, Some(&space), info) }?;
        Some(Bitmap { context, size })
    }

    fn into_image(self) -> Option<RgbaImage> {
        let data = CGBitmapContextGetData(Some(&self.context)).cast::<u8>();
        if data.is_null() {
            return None;
        }
        let length = (self.size * self.size * 4) as usize;
        let mut pixels = unsafe { std::slice::from_raw_parts(data, length) }.to_vec();
        for [red, green, blue, alpha] in pixels.as_chunks_mut::<4>().0 {
            let opacity = u16::from(*alpha);
            if opacity > 0 && opacity < 255 {
                for channel in [red, green, blue] {
                    *channel = ((u16::from(*channel) * 255 + opacity / 2) / opacity).min(255) as u8;
                }
            }
        }
        RgbaImage::from_raw(self.size, self.size, pixels)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_color_emoji() {
        let image = Native.emoji("🚀", 230).unwrap();
        assert_eq!(image.dimensions(), (230, 230));
        let opaque: Vec<(u32, u32)> =
            image.enumerate_pixels().filter(|(_, _, p)| p[3] > 128).map(|(x, y, _)| (x, y)).collect();
        assert!(opaque.len() > 230 * 230 / 4);
        let colorful = image.pixels().filter(|p| p[3] > 128 && (p[0] as i32 - p[2] as i32).abs() > 40).count();
        assert!(colorful > 1000);
        let (xs, ys): (Vec<u32>, Vec<u32>) = opaque.into_iter().unzip();
        let width = xs.iter().max().unwrap() - xs.iter().min().unwrap();
        let height = ys.iter().max().unwrap() - ys.iter().min().unwrap();
        assert!(width.max(height) >= 220, "{width}x{height}");
    }

    #[test]
    fn draws_app_icons() {
        let image = Native.app_icon("/System/Applications/Calculator.app", 320).unwrap();
        assert_eq!(image.dimensions(), (320, 320));
        assert!(image.get_pixel(160, 160)[3] > 200);
        assert!(Native.app_icon("/nope.app", 320).is_none());
        let key_icon = Native.key_app_icon("/System/Applications/Calculator.app", 512).unwrap();
        assert!(key_icon.covers);
        assert_eq!(key_icon.image.dimensions(), (512, 512));
    }

    #[test]
    fn lists_installed_apps_by_display_name() {
        let apps = Native.installed_apps();
        assert!(apps.iter().any(|app| app.path == "/System/Applications/Calculator.app" && app.bundle_id == "com.apple.calculator"));
        assert!(apps.iter().all(|app| !app.name.ends_with(".app")));
    }

    #[test]
    fn lists_running_apps() {
        assert!(Native.running_apps().iter().any(|app| app.bundle_id == "com.apple.finder"));
    }

    #[test]
    fn maps_every_key() {
        for name in ["a", "z", "0", "9", "`", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
            key_code(name.parse().unwrap());
        }
        assert_eq!(key_code(Key::F(1)).0, 0x7A);
        assert_eq!(key_code(Key::F(19)).0, 0x50);
    }
}
