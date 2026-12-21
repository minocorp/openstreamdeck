use std::{
    ffi::OsStr,
    io,
    mem::size_of,
    net::Ipv4Addr,
    os::windows::{ffi::OsStrExt, process::CommandExt},
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    thread::{self, JoinHandle},
};

use image::RgbaImage;
use windows::{
    Win32::{
        Foundation::{
            CloseHandle, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS, GetLastError,
            HANDLE, HWND, LPARAM, MAX_PATH, RPC_E_CHANGED_MODE, S_FALSE, S_OK, SIZE,
        },
        Graphics::{
            Direct2D::{
                Common::{D2D_RECT_F, D2D1_ALPHA_MODE_PREMULTIPLIED, D2D1_COLOR_F, D2D1_PIXEL_FORMAT},
                D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT, D2D1_FACTORY_TYPE_SINGLE_THREADED,
                D2D1_RENDER_TARGET_PROPERTIES, D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1CreateFactory, ID2D1Factory,
                ID2D1RenderTarget,
            },
            DirectWrite::{
                DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STRETCH_NORMAL, DWRITE_FONT_STYLE_NORMAL,
                DWRITE_FONT_WEIGHT_NORMAL, DWRITE_PARAGRAPH_ALIGNMENT_CENTER, DWRITE_TEXT_ALIGNMENT_CENTER,
                DWriteCreateFactory, IDWriteFactory,
            },
            Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute},
            Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM,
            Gdi::{
                BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC, GetDIBits,
                GetObjectW, HBITMAP, ReleaseDC,
            },
            Imaging::{
                CLSID_WICImagingFactory, GUID_WICPixelFormat32bppPBGRA, IWICImagingFactory, WICBitmapCacheOnLoad,
            },
        },
        NetworkManagement::{
            IpHelper::{
                GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
                GetAdaptersAddresses, IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL, IP_ADAPTER_ADDRESSES_LH,
            },
            Ndis::IfOperStatusUp,
        },
        Networking::WinSock::{AF_INET, SOCKADDR_IN},
        Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
        Storage::{
            EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_Link_TargetParsingPath},
            FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
            Packaging::Appx::GetApplicationUserModelId,
        },
        System::{
            Com::{
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoCreateInstance,
                CoInitializeEx, CoTaskMemFree, CoUninitialize,
            },
            Registry::{
                HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, KEY_READ, KEY_SET_VALUE, REG_DWORD, REG_NOTIFY_CHANGE_LAST_SET,
                REG_SZ, RegCloseKey, RegDeleteValueW, RegNotifyChangeKeyValue, RegOpenKeyExW, RegQueryValueExW,
                RegSetValueExW,
            },
            SystemInformation::{ComputerNameDnsHostname, GetComputerNameExW},
            Threading::{
                CREATE_NO_WINDOW, CreateEventW, CreateMutexW, GetCurrentProcess, INFINITE, OpenProcess,
                OpenProcessToken, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
                SetEvent, WaitForMultipleObjects,
            },
        },
        UI::{
            Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent},
            Input::KeyboardAndMouse::{
                INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
                KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MapVirtualKeyW, SendInput, VIRTUAL_KEY, VK_0, VK_1, VK_2, VK_3,
                VK_4, VK_5, VK_6, VK_7, VK_8, VK_9, VK_A, VK_B, VK_BACK, VK_C, VK_D, VK_DELETE, VK_DOWN, VK_E, VK_END,
                VK_ESCAPE, VK_F, VK_F1, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_F10, VK_F11, VK_F12,
                VK_F13, VK_F14, VK_F15, VK_F16, VK_F17, VK_F18, VK_F19, VK_G, VK_H, VK_HOME, VK_I, VK_J, VK_K, VK_L,
                VK_LCONTROL, VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_M, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE,
                VK_MEDIA_PREV_TRACK, VK_N, VK_NEXT, VK_O, VK_OEM_1, VK_OEM_2, VK_OEM_3, VK_OEM_4, VK_OEM_5, VK_OEM_6,
                VK_OEM_7, VK_OEM_COMMA, VK_OEM_MINUS, VK_OEM_PERIOD, VK_OEM_PLUS, VK_P, VK_PRIOR, VK_Q, VK_R,
                VK_RETURN, VK_RIGHT, VK_S, VK_SPACE, VK_T, VK_TAB, VK_U, VK_UP, VK_V, VK_VOLUME_DOWN, VK_VOLUME_MUTE,
                VK_VOLUME_UP, VK_W, VK_X, VK_Y, VK_Z,
            },
            Shell::{
                BHID_EnumItems, FOLDERID_AppsFolder, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_PICKFOLDERS,
                FileOpenDialog, IEnumShellItems, IFileOpenDialog, IShellItem, IShellItem2, IShellItemImageFactory,
                KF_FLAG_DEFAULT, SHCreateItemFromParsingName, SHGetKnownFolderItem, SIGDN_FILESYSPATH,
                SIGDN_NORMALDISPLAY, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, ShellExecuteW,
            },
            WindowsAndMessaging::{
                EVENT_SYSTEM_FOREGROUND, EnumChildWindows, EnumWindows, GWL_EXSTYLE, GetClassNameW,
                GetForegroundWindow, GetWindowLongPtrW, GetWindowTextLengthW, GetWindowThreadProcessId,
                IsWindowVisible, SW_SHOWNORMAL, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WS_EX_TOOLWINDOW,
            },
        },
    },
    core::{BOOL, Interface, PCWSTR, PWSTR, w},
};

use super::{AppIcon, Failure, InstalledApp, Os, Pick, Platform, RunningApp};
use crate::{
    app::Paths,
    config::MediaKey,
    keys::{Hotkey, Key},
};

const INSTANCE_MUTEX: PCWSTR = w!("Local\\ai.minocorp.openstreamdeck.running");
const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const RUN_VALUE: PCWSTR = w!("OpenStreamDeck");
const PERSONALIZE_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");
const LIGHT_THEME_VALUE: PCWSTR = w!("SystemUsesLightTheme");
const APPS_FOLDER_PREFIX: &str = "shell:AppsFolder\\";

type FrontAppCallback = Box<dyn Fn(Option<String>) + Send>;
static FRONT_APP_CALLBACK: Mutex<Option<FrontAppCallback>> = Mutex::new(None);

pub struct InstanceLock(HANDLE);

// Win32 mutex handles can be owned and closed from any thread.
unsafe impl Send for InstanceLock {}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

pub struct FrontAppGuard(Option<HWINEVENTHOOK>);

impl Drop for FrontAppGuard {
    fn drop(&mut self) {
        if let Some(hook) = self.0.take() {
            unsafe {
                let _ = UnhookWinEvent(hook);
            }
        }
        *FRONT_APP_CALLBACK.lock().unwrap() = None;
    }
}

pub struct TrayThemeGuard {
    stop: HANDLE,
    thread: Option<JoinHandle<()>>,
}

unsafe impl Send for TrayThemeGuard {}

impl Drop for TrayThemeGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = SetEvent(self.stop);
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        unsafe {
            let _ = CloseHandle(self.stop);
        }
    }
}

struct ComGuard(bool);

impl ComGuard {
    fn init() -> ComGuard {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        ComGuard(hr == S_OK || hr == S_FALSE || hr != RPC_E_CHANGED_MODE && hr.is_ok())
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

struct OwnedHandle(HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

struct OwnedRegKey(HKEY);

impl Drop for OwnedRegKey {
    fn drop(&mut self) {
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

struct OwnedBitmap(HBITMAP);

impl Drop for OwnedBitmap {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.0.into());
        }
    }
}

pub struct Native;

impl Native {
    pub const TRAY_MENU_ON_LEFT_CLICK: bool = false;
    pub const NEEDS_PERMISSION_POLL: bool = false;

    pub fn single_instance(_paths: &Paths) -> io::Result<Option<InstanceLock>> {
        let handle = unsafe { CreateMutexW(None, false, INSTANCE_MUTEX) }
            .map_err(|error| io::Error::other(error.to_string()))?;
        if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
            unsafe {
                let _ = CloseHandle(handle);
            }
            return Ok(None);
        }
        Ok(Some(InstanceLock(handle)))
    }

    pub fn tray_icon_color() -> &'static str {
        if system_uses_light_theme() { "#000" } else { "#FFF" }
    }

    pub fn watch_tray_theme(on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
        let Ok(stop) = (unsafe { CreateEventW(None, true, false, None) }) else {
            return TrayThemeGuard { stop: HANDLE::default(), thread: None };
        };
        let stop_raw = stop.0 as usize;
        let thread = thread::spawn(move || {
            let stop_handle = HANDLE(stop_raw as *mut _);
            let mut key = HKEY::default();
            if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PERSONALIZE_KEY, Some(0), KEY_NOTIFY, &mut key) }
                != ERROR_SUCCESS
            {
                return;
            }
            let _key = OwnedRegKey(key);
            let Ok(changed) = (unsafe { CreateEventW(None, false, false, None) }) else {
                return;
            };
            let _changed = OwnedHandle(changed);
            let mut last = system_uses_light_theme();
            loop {
                if unsafe { RegNotifyChangeKeyValue(key, false, REG_NOTIFY_CHANGE_LAST_SET, Some(changed), true) }
                    != ERROR_SUCCESS
                {
                    break;
                }
                let handles = [stop_handle, changed];
                let wait = unsafe { WaitForMultipleObjects(&handles, false, INFINITE) };
                if wait.0 == 0 {
                    break;
                }
                let current = system_uses_light_theme();
                if current != last {
                    last = current;
                    on_change();
                }
            }
        });
        TrayThemeGuard { stop, thread: Some(thread) }
    }

    pub fn request_post_events() {}

    pub fn trusted() -> bool {
        true
    }

    pub fn relaunch_after_exit() -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "relaunch is not needed on Windows"))
    }

    pub fn open_url(url: &str) {
        let _ = shell_open(url);
    }

    pub fn front_app() -> Option<String> {
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.0.is_null() {
            return None;
        }
        app_id_for_hwnd(hwnd)
    }

    pub fn observe_front_app(on_change: impl Fn(Option<String>) + Send + 'static) -> FrontAppGuard {
        *FRONT_APP_CALLBACK.lock().unwrap() = Some(Box::new(on_change));
        let hook = unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(on_foreground_changed),
                0,
                0,
                WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
            )
        };
        if hook.is_invalid() {
            *FRONT_APP_CALLBACK.lock().unwrap() = None;
            return FrontAppGuard(None);
        }
        FrontAppGuard(Some(hook))
    }

    pub fn opens_at_login() -> bool {
        let mut key = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, RUN_KEY, Some(0), KEY_READ, &mut key) } != ERROR_SUCCESS {
            return false;
        }
        let _key = OwnedRegKey(key);
        let mut size = 0u32;
        unsafe { RegQueryValueExW(key, RUN_VALUE, None, None, None, Some(&mut size)) == ERROR_SUCCESS && size > 2 }
    }

    pub fn set_opens_at_login(enabled: bool) -> Result<(), String> {
        let mut key = HKEY::default();
        let status = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, RUN_KEY, Some(0), KEY_SET_VALUE, &mut key) };
        if status != ERROR_SUCCESS {
            return Err(format!("could not open startup registry key ({})", status.0));
        }
        let _key = OwnedRegKey(key);
        if enabled {
            let exe = std::env::current_exe().map_err(|error| error.to_string())?;
            let command = format!("\"{}\"", exe.display());
            let wide = to_wide(&command);
            let bytes = unsafe { std::slice::from_raw_parts(wide.as_ptr().cast::<u8>(), wide.len() * 2) };
            let status = unsafe { RegSetValueExW(key, RUN_VALUE, Some(0), REG_SZ, Some(bytes)) };
            if status != ERROR_SUCCESS {
                return Err(format!("could not write startup registry value ({})", status.0));
            }
        } else {
            let status = unsafe { RegDeleteValueW(key, RUN_VALUE) };
            // ERROR_FILE_NOT_FOUND (2) means already removed.
            if status != ERROR_SUCCESS && status.0 != 2 {
                return Err(format!("could not delete startup registry value ({})", status.0));
            }
        }
        Ok(())
    }

    pub fn pick(kind: Pick) -> Option<String> {
        let _com = ComGuard::init();
        let dialog: IFileOpenDialog = unsafe { CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER) }.ok()?;
        let mut options = unsafe { dialog.GetOptions() }.ok()?;
        options |= FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR;
        if kind == Pick::Folder {
            options |= FOS_PICKFOLDERS;
        }
        unsafe { dialog.SetOptions(options) }.ok()?;
        unsafe { dialog.Show(None) }.ok()?;
        let item = unsafe { dialog.GetResult() }.ok()?;
        shell_item_display_name(&item, SIGDN_FILESYSPATH)
    }

    /// Lists local IPv4 addresses, prioritizing physical LAN/Wi-Fi adapters with a default gateway over virtual NICs
    /// such as WSL, Hyper-V, or Docker switches so phones connect on the first candidate IP.
    pub fn local_addresses() -> Option<Vec<Ipv4Addr>> {
        let flags =
            GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER | GAA_FLAG_INCLUDE_GATEWAYS;
        let mut size = 16 * 1024u32;
        let mut buffer = vec![0u8; size as usize];
        let mut status = unsafe {
            GetAdaptersAddresses(
                AF_INET.0 as u32,
                flags,
                None,
                Some(buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>()),
                &mut size,
            )
        };
        if status == ERROR_BUFFER_OVERFLOW.0 {
            buffer.resize(size as usize, 0);
            status = unsafe {
                GetAdaptersAddresses(
                    AF_INET.0 as u32,
                    flags,
                    None,
                    Some(buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>()),
                    &mut size,
                )
            };
        }
        if status != ERROR_SUCCESS.0 {
            return None;
        }

        let mut candidates: Vec<((bool, bool, bool, Ipv4Addr), Ipv4Addr)> = Vec::new();
        let mut current = buffer.as_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        while !current.is_null() {
            let adapter = unsafe { &*current };
            current = adapter.Next;
            if adapter.OperStatus != IfOperStatusUp
                || adapter.IfType == IF_TYPE_SOFTWARE_LOOPBACK
                || adapter.IfType == IF_TYPE_TUNNEL
            {
                continue;
            }
            let has_gateway = !adapter.FirstGatewayAddress.is_null();
            let description = pwstr_to_string(adapter.Description).to_ascii_lowercase();
            let friendly = pwstr_to_string(adapter.FriendlyName).to_ascii_lowercase();
            let is_virtual = [description.as_str(), friendly.as_str()].iter().any(|name| {
                name.contains("vethernet")
                    || name.contains("hyper-v")
                    || name.contains("wsl")
                    || name.contains("virtualbox")
                    || name.contains("vmware")
                    || name.contains("loopback")
                    || name.contains("docker")
            });
            let mut unicast = adapter.FirstUnicastAddress;
            while !unicast.is_null() {
                let entry = unsafe { &*unicast };
                unicast = entry.Next;
                let sockaddr = entry.Address.lpSockaddr;
                if sockaddr.is_null() || unsafe { (*sockaddr).sa_family } != AF_INET {
                    continue;
                }
                let ipv4 = unsafe { &*sockaddr.cast::<SOCKADDR_IN>() };
                let ip = Ipv4Addr::from(u32::from_be(unsafe { ipv4.sin_addr.S_un.S_addr }));
                if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() {
                    candidates.push(((!has_gateway, is_virtual, !ip.is_private(), ip), ip));
                }
            }
        }
        if candidates.is_empty() {
            return None;
        }
        candidates.sort_by_key(|(rank, _)| *rank);
        let mut addresses: Vec<Ipv4Addr> = candidates.into_iter().map(|(_, ip)| ip).collect();
        addresses.dedup();
        Some(addresses)
    }
}

impl Os for Native {
    fn platform(&self) -> Platform {
        Platform::Windows
    }

    fn computer_name(&self) -> String {
        let mut len = 0u32;
        let _ = unsafe { GetComputerNameExW(ComputerNameDnsHostname, None, &mut len) };
        if len == 0 {
            return "PC".into();
        }
        let mut buffer = vec![0u16; len as usize];
        if unsafe { GetComputerNameExW(ComputerNameDnsHostname, Some(PWSTR(buffer.as_mut_ptr())), &mut len) }.is_ok() {
            let name = String::from_utf16_lossy(&buffer[..len as usize]);
            if !name.is_empty() {
                return name;
            }
        }
        "PC".into()
    }

    fn can_post_events(&self) -> bool {
        true
    }

    fn hotkey(&self, hotkey: Hotkey) -> Result<(), Failure> {
        ensure_can_send_input()?;
        let m = hotkey.modifiers;
        let held: Vec<VIRTUAL_KEY> =
            [(m.meta, VK_LWIN), (m.ctrl, VK_LCONTROL), (m.alt, VK_LMENU), (m.shift, VK_LSHIFT)]
                .into_iter()
                .filter_map(|(on, vk)| on.then_some(vk))
                .collect();
        let vk = key_to_vk(hotkey.key);
        let mut inputs = Vec::with_capacity(held.len() * 2 + 2);
        for &modifier in &held {
            inputs.push(vk_input(modifier, false));
        }
        inputs.push(vk_input(vk, false));
        inputs.push(vk_input(vk, true));
        for &modifier in held.iter().rev() {
            inputs.push(vk_input(modifier, true));
        }
        send_inputs(&inputs)
    }

    fn text(&self, text: &str) -> Result<(), Failure> {
        ensure_can_send_input()?;
        if text.is_empty() {
            return Ok(());
        }
        let mut inputs = Vec::with_capacity(text.len() * 2);
        let mut chars = text.chars().peekable();
        while let Some(c) = chars.next() {
            if c == '\r' {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                inputs.push(vk_input(VK_RETURN, false));
                inputs.push(vk_input(VK_RETURN, true));
            } else if c == '\n' {
                inputs.push(vk_input(VK_RETURN, false));
                inputs.push(vk_input(VK_RETURN, true));
            } else {
                let mut units = [0u16; 2];
                for &mut unit in c.encode_utf16(&mut units) {
                    inputs.push(unicode_input(unit, false));
                    inputs.push(unicode_input(unit, true));
                }
            }
        }
        send_inputs(&inputs)
    }

    fn media(&self, key: MediaKey) -> Result<(), Failure> {
        ensure_can_send_input()?;
        let vk = match key {
            MediaKey::PlayPause => VK_MEDIA_PLAY_PAUSE,
            MediaKey::NextTrack => VK_MEDIA_NEXT_TRACK,
            MediaKey::PreviousTrack => VK_MEDIA_PREV_TRACK,
            MediaKey::VolumeUp => VK_VOLUME_UP,
            MediaKey::VolumeDown => VK_VOLUME_DOWN,
            MediaKey::Mute => VK_VOLUME_MUTE,
        };
        send_inputs(&[vk_input(vk, false), vk_input(vk, true)])
    }

    fn shell(&self, command: &str) -> Command {
        let program = find_in_path("pwsh.exe").unwrap_or_else(|| PathBuf::from("powershell.exe"));
        let mut process = Command::new(program);
        process.args(["-NoProfile", "-NonInteractive", "-Command", command]);
        process.creation_flags(CREATE_NO_WINDOW.0);
        process
    }

    fn open(&self, target: &str) -> Result<(), Failure> {
        shell_open(target)
    }

    fn shortcut(&self, _: &str) -> Option<Command> {
        None
    }

    fn shortcuts(&self) -> Vec<String> {
        Vec::new()
    }

    fn emoji(&self, emoji: &str, size: u32) -> Option<RgbaImage> {
        if emoji.is_empty() || size == 0 {
            return None;
        }
        render_color_emoji(emoji, size)
    }

    fn app_icon(&self, target: &str, size: u32) -> Option<RgbaImage> {
        if !is_valid_icon_target(target) {
            return None;
        }
        extract_shell_icon(target, size)
    }

    fn key_app_icon(&self, target: &str, size: u32) -> Option<AppIcon> {
        let image = self.app_icon(target, size)?;
        let covers = is_full_bleed_tile(&image);
        Some(AppIcon { image, covers })
    }

    fn running_apps(&self) -> Vec<RunningApp> {
        let mut apps: Vec<RunningApp> = Vec::new();
        let ptr = (&mut apps as *mut Vec<RunningApp>) as isize;
        unsafe {
            let _ = EnumWindows(Some(collect_running_window), LPARAM(ptr));
        }
        apps.sort_by_key(|app| app.name.to_lowercase());
        apps.dedup_by(|a, b| a.bundle_id.eq_ignore_ascii_case(&b.bundle_id));
        apps
    }

    fn installed_apps(&self) -> Vec<InstalledApp> {
        let _com = ComGuard::init();
        let Ok(folder): windows::core::Result<IShellItem> =
            (unsafe { SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None) })
        else {
            return Vec::new();
        };
        let Ok(enumerator): windows::core::Result<IEnumShellItems> =
            (unsafe { folder.BindToHandler(None, &BHID_EnumItems) })
        else {
            return Vec::new();
        };

        let mut apps = Vec::new();
        loop {
            let mut batch: [Option<IShellItem>; 1] = [None];
            let mut fetched = 0u32;
            let hr = unsafe { enumerator.Next(&mut batch, Some(&mut fetched)) };
            if hr.is_err() || fetched == 0 {
                break;
            }
            let Some(item) = batch[0].take() else {
                break;
            };
            let Some(name) = shell_item_display_name(&item, SIGDN_NORMALDISPLAY) else {
                continue;
            };
            let name = name.trim().to_owned();
            if name.is_empty() {
                continue;
            }
            let Ok(item2) = item.cast::<IShellItem2>() else {
                continue;
            };
            let aumid = shell_item_property(&item2, &PKEY_AppUserModel_ID);
            let target = shell_item_property(&item2, &PKEY_Link_TargetParsingPath);

            let entry = if let Some(target_path) = target.filter(|path| is_existing_exe(path)) {
                let exe_id = Path::new(&target_path)
                    .file_name()
                    .and_then(OsStr::to_str)
                    .map(str::to_ascii_lowercase)
                    .or_else(|| aumid.as_deref().map(str::to_ascii_lowercase));
                exe_id.map(|bundle_id| InstalledApp { name, path: target_path, bundle_id })
            } else {
                aumid.map(|id| InstalledApp {
                    name,
                    path: format!("{APPS_FOLDER_PREFIX}{id}"),
                    bundle_id: id.to_ascii_lowercase(),
                })
            };
            if let Some(app) = entry {
                apps.push(app);
            }
        }
        apps.sort_by_key(|app| app.name.to_lowercase());
        apps.dedup_by(|a, b| a.bundle_id == b.bundle_id);
        apps
    }
}

fn is_valid_icon_target(target: &str) -> bool {
    if target.len() > APPS_FOLDER_PREFIX.len()
        && target[..APPS_FOLDER_PREFIX.len()].eq_ignore_ascii_case(APPS_FOLDER_PREFIX)
    {
        return true;
    }
    let path = Path::new(target);
    path.is_absolute() && path.exists()
}

fn is_existing_exe(path: &str) -> bool {
    Path::new(path).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe")) && Path::new(path).exists()
}

/// Checks whether a Windows app icon is an opaque square tile (such as some MSIX or Adobe icons) rather than a
/// transparent cutout silhouette. Only full-bleed tiles cover the whole key without cropping artwork.
fn is_full_bleed_tile(image: &RgbaImage) -> bool {
    let (w, h) = image.dimensions();
    if w < 8 || h < 8 {
        return false;
    }
    let inset = (w.min(h) / 32).max(1);
    let points = [
        (inset, inset),
        (w - 1 - inset, inset),
        (inset, h - 1 - inset),
        (w - 1 - inset, h - 1 - inset),
        (w / 2, inset),
        (w / 2, h - 1 - inset),
        (inset, h / 2),
        (w - 1 - inset, h / 2),
    ];
    points.into_iter().all(|(x, y)| image.get_pixel(x, y)[3] >= 245)
}

fn shell_open(target: &str) -> Result<(), Failure> {
    let _com = ComGuard::init();
    let wide = to_wide(target);
    let result = unsafe { ShellExecuteW(None, w!("open"), PCWSTR(wide.as_ptr()), None, None, SW_SHOWNORMAL) };
    let code = result.0 as isize;
    if code > 32 { Ok(()) } else { Err(Failure::Message(format!("Could not open target (error {code})"))) }
}

fn system_uses_light_theme() -> bool {
    let mut key = HKEY::default();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PERSONALIZE_KEY, Some(0), KEY_READ, &mut key) } != ERROR_SUCCESS {
        return false;
    }
    let _key = OwnedRegKey(key);
    let mut value = 0u32;
    let mut size = size_of::<u32>() as u32;
    let mut kind = REG_DWORD;
    let status = unsafe {
        RegQueryValueExW(
            key,
            LIGHT_THEME_VALUE,
            None,
            Some(&mut kind),
            Some((&mut value as *mut u32).cast::<u8>()),
            Some(&mut size),
        )
    };
    status == ERROR_SUCCESS && value != 0
}

fn ensure_can_send_input() -> Result<(), Failure> {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        return Ok(());
    }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid == 0 || pid == std::process::id() {
        return Ok(());
    }
    let self_elevated = process_is_elevated(unsafe { GetCurrentProcess() }).unwrap_or(false);
    if self_elevated {
        return Ok(());
    }
    match unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) } {
        Ok(process) => {
            let _guard = OwnedHandle(process);
            if process_is_elevated(process).unwrap_or(false) { Err(Failure::Permission) } else { Ok(()) }
        }
        Err(error) if error.code() == ERROR_ACCESS_DENIED.to_hresult() => Err(Failure::Permission),
        Err(_) => Ok(()),
    }
}

fn process_is_elevated(process: HANDLE) -> Option<bool> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) }.ok()?;
    let _guard = OwnedHandle(token);
    let mut elevation = TOKEN_ELEVATION::default();
    let mut size = 0u32;
    unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast()),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        )
    }
    .ok()?;
    Some(elevation.TokenIsElevated != 0)
}

fn send_inputs(inputs: &[INPUT]) -> Result<(), Failure> {
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() { Ok(()) } else { Err(Failure::Permission) }
}

fn vk_input(vk: VIRTUAL_KEY, key_up: bool) -> INPUT {
    let scan = unsafe { MapVirtualKeyW(u32::from(vk.0), MAPVK_VK_TO_VSC) } as u16;
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if is_extended_vk(vk) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if key_up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    }
}

fn unicode_input(unit: u16, key_up: bool) -> INPUT {
    let mut flags = KEYEVENTF_UNICODE;
    if key_up {
        flags |= KEYEVENTF_KEYUP;
    }
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), wScan: unit, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    }
}

fn is_extended_vk(vk: VIRTUAL_KEY) -> bool {
    matches!(vk, VK_LWIN | VK_LEFT | VK_UP | VK_RIGHT | VK_DOWN | VK_HOME | VK_END | VK_PRIOR | VK_NEXT | VK_DELETE)
}

fn key_to_vk(key: Key) -> VIRTUAL_KEY {
    match key {
        Key::Char(c) => char_to_vk(c),
        Key::F(n) => F_KEYS[usize::from(n) - 1],
        Key::Left => VK_LEFT,
        Key::Up => VK_UP,
        Key::Right => VK_RIGHT,
        Key::Down => VK_DOWN,
        Key::PageUp => VK_PRIOR,
        Key::PageDown => VK_NEXT,
        Key::Home => VK_HOME,
        Key::End => VK_END,
        Key::Tab => VK_TAB,
        Key::Enter => VK_RETURN,
        Key::Escape => VK_ESCAPE,
        Key::Space => VK_SPACE,
        Key::Backspace => VK_BACK,
        Key::Delete => VK_DELETE,
    }
}

const F_KEYS: [VIRTUAL_KEY; 19] = [
    VK_F1, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_F10, VK_F11, VK_F12, VK_F13, VK_F14, VK_F15,
    VK_F16, VK_F17, VK_F18, VK_F19,
];

fn char_to_vk(c: char) -> VIRTUAL_KEY {
    match c {
        'a' => VK_A,
        'b' => VK_B,
        'c' => VK_C,
        'd' => VK_D,
        'e' => VK_E,
        'f' => VK_F,
        'g' => VK_G,
        'h' => VK_H,
        'i' => VK_I,
        'j' => VK_J,
        'k' => VK_K,
        'l' => VK_L,
        'm' => VK_M,
        'n' => VK_N,
        'o' => VK_O,
        'p' => VK_P,
        'q' => VK_Q,
        'r' => VK_R,
        's' => VK_S,
        't' => VK_T,
        'u' => VK_U,
        'v' => VK_V,
        'w' => VK_W,
        'x' => VK_X,
        'y' => VK_Y,
        'z' => VK_Z,
        '0' => VK_0,
        '1' => VK_1,
        '2' => VK_2,
        '3' => VK_3,
        '4' => VK_4,
        '5' => VK_5,
        '6' => VK_6,
        '7' => VK_7,
        '8' => VK_8,
        '9' => VK_9,
        '`' => VK_OEM_3,
        '-' => VK_OEM_MINUS,
        '=' => VK_OEM_PLUS,
        '[' => VK_OEM_4,
        ']' => VK_OEM_6,
        '\\' => VK_OEM_5,
        ';' => VK_OEM_1,
        '\'' => VK_OEM_7,
        ',' => VK_OEM_COMMA,
        '.' => VK_OEM_PERIOD,
        '/' => VK_OEM_2,
        _ => unreachable!("keys::Key only holds documented characters"),
    }
}

unsafe extern "system" fn on_foreground_changed(
    _hook: HWINEVENTHOOK,
    _event: u32,
    hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _event_thread: u32,
    _event_time: u32,
) {
    let app = if hwnd.0.is_null() { None } else { app_id_for_hwnd(hwnd) };
    if let Ok(guard) = FRONT_APP_CALLBACK.lock()
        && let Some(callback) = guard.as_ref()
    {
        callback(app);
    }
}

fn resolve_window_process(hwnd: HWND) -> Option<(u32, PathBuf)> {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid == 0 {
        return None;
    }
    let path = process_image_path(pid)?;
    let is_uwp_host = path
        .file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|name| name.eq_ignore_ascii_case("ApplicationFrameHost.exe"));
    if is_uwp_host {
        let mut child_pid = (pid, 0u32);
        let ptr = (&mut child_pid as *mut (u32, u32)) as isize;
        unsafe {
            let _ = EnumChildWindows(Some(hwnd), Some(find_core_window_child), LPARAM(ptr));
        }
        if child_pid.1 != 0
            && let Some(real_path) = process_image_path(child_pid.1)
        {
            return Some((child_pid.1, real_path));
        }
    }
    Some((pid, path))
}

unsafe extern "system" fn find_core_window_child(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let state = unsafe { &mut *(lparam.0 as *mut (u32, u32)) };
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid != 0 && pid != state.0 {
        let mut class = [0u16; 64];
        let len = unsafe { GetClassNameW(hwnd, &mut class) } as usize;
        if len > 0 && String::from_utf16_lossy(&class[..len]) == "Windows.UI.Core.CoreWindow" {
            state.1 = pid;
            return BOOL(0);
        }
        if state.1 == 0 {
            state.1 = pid;
        }
    }
    BOOL(1)
}

fn app_id_for_hwnd(hwnd: HWND) -> Option<String> {
    let (pid, path) = resolve_window_process(hwnd)?;
    if let Some(aumid) = process_aumid(pid) {
        return Some(aumid.to_ascii_lowercase());
    }
    path.file_name().and_then(OsStr::to_str).map(str::to_ascii_lowercase)
}

fn process_image_path(pid: u32) -> Option<PathBuf> {
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let _guard = OwnedHandle(handle);
    let mut buffer = vec![0u16; MAX_PATH as usize * 4];
    let mut len = buffer.len() as u32;
    unsafe { QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut len) }.ok()?;
    Some(PathBuf::from(String::from_utf16_lossy(&buffer[..len as usize])))
}

fn process_aumid(pid: u32) -> Option<String> {
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
    let _guard = OwnedHandle(handle);
    let mut len = 0u32;
    let status = unsafe { GetApplicationUserModelId(handle, &mut len, None) };
    if status.0 != 122 || len == 0 {
        // 122 = ERROR_INSUFFICIENT_BUFFER; anything else means unpackaged Win32 process.
        return None;
    }
    let mut buffer = vec![0u16; len as usize];
    if unsafe { GetApplicationUserModelId(handle, &mut len, Some(PWSTR(buffer.as_mut_ptr()))) } != ERROR_SUCCESS {
        return None;
    }
    let trimmed = len.saturating_sub(1) as usize;
    let aumid = String::from_utf16_lossy(&buffer[..trimmed]);
    (!aumid.is_empty()).then_some(aumid)
}

unsafe extern "system" fn collect_running_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return BOOL(1);
    }
    let ex_style = unsafe { GetWindowLongPtrW(hwnd, GWL_EXSTYLE) } as u32;
    if ex_style & WS_EX_TOOLWINDOW.0 != 0 {
        return BOOL(1);
    }
    if unsafe { GetWindowTextLengthW(hwnd) } == 0 {
        return BOOL(1);
    }
    let mut cloaked = 0u32;
    if unsafe { DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), size_of::<u32>() as u32) }
        .is_ok()
        && cloaked != 0
    {
        return BOOL(1);
    }
    let Some((pid, path)) = resolve_window_process(hwnd) else {
        return BOOL(1);
    };
    let bundle_id = process_aumid(pid)
        .map(|id| id.to_ascii_lowercase())
        .or_else(|| path.file_name().and_then(OsStr::to_str).map(str::to_ascii_lowercase));
    let Some(bundle_id) = bundle_id else {
        return BOOL(1);
    };
    let name = exe_display_name(&path)
        .unwrap_or_else(|| path.file_stem().and_then(OsStr::to_str).unwrap_or(&bundle_id).to_owned());
    let apps = unsafe { &mut *(lparam.0 as *mut Vec<RunningApp>) };
    apps.push(RunningApp { bundle_id, name });
    BOOL(1)
}

fn exe_display_name(path: &Path) -> Option<String> {
    let wide = to_wide(&path.to_string_lossy());
    let size = unsafe { GetFileVersionInfoSizeW(PCWSTR(wide.as_ptr()), None) };
    if size == 0 {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    unsafe { GetFileVersionInfoW(PCWSTR(wide.as_ptr()), None, size, data.as_mut_ptr().cast()) }.ok()?;

    let mut trans_ptr = std::ptr::null_mut();
    let mut trans_len = 0u32;
    let (lang, codepage) = if unsafe {
        VerQueryValueW(data.as_ptr().cast(), w!("\\VarFileInfo\\Translation"), &mut trans_ptr, &mut trans_len)
    }
    .as_bool()
        && trans_len >= 4
    {
        let pair = unsafe { std::slice::from_raw_parts(trans_ptr.cast::<u16>(), 2) };
        (pair[0], pair[1])
    } else {
        (0x0409, 0x04B0)
    };

    for field in ["FileDescription", "ProductName"] {
        let query = to_wide(&format!("\\StringFileInfo\\{lang:04x}{codepage:04x}\\{field}"));
        let mut ptr = std::ptr::null_mut();
        let mut len = 0u32;
        if unsafe { VerQueryValueW(data.as_ptr().cast(), PCWSTR(query.as_ptr()), &mut ptr, &mut len) }.as_bool()
            && !ptr.is_null()
            && len > 1
        {
            let slice = unsafe { std::slice::from_raw_parts(ptr.cast::<u16>(), len as usize) };
            let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
            let value = String::from_utf16_lossy(&slice[..end]).trim().to_owned();
            if !value.is_empty() {
                return Some(value);
            }
        }
    }
    None
}

fn extract_shell_icon(target: &str, size: u32) -> Option<RgbaImage> {
    let _com = ComGuard::init();
    let wide = to_wide(target);
    let factory: IShellItemImageFactory = unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }.ok()?;
    let hbitmap =
        unsafe { factory.GetImage(SIZE { cx: size as i32, cy: size as i32 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) }
            .ok()?;
    let _bitmap = OwnedBitmap(hbitmap);
    hbitmap_to_rgba(hbitmap)
}

fn hbitmap_to_rgba(hbitmap: HBITMAP) -> Option<RgbaImage> {
    let mut bm = BITMAP::default();
    if unsafe { GetObjectW(hbitmap.into(), size_of::<BITMAP>() as i32, Some((&mut bm as *mut BITMAP).cast())) } == 0 {
        return None;
    }
    let width = u32::try_from(bm.bmWidth).ok()?;
    let height = bm.bmHeight.unsigned_abs();
    if width == 0 || height == 0 {
        return None;
    }

    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let mut bgra = vec![0u8; (width * height * 4) as usize];
    let hdc = unsafe { GetDC(None) };
    let rows = unsafe { GetDIBits(hdc, hbitmap, 0, height, Some(bgra.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS) };
    unsafe { ReleaseDC(None, hdc) };
    if rows == 0 {
        return None;
    }

    let has_alpha = bgra.as_chunks::<4>().0.iter().any(|px| px[3] != 0);
    let mut rgba = vec![0u8; bgra.len()];
    for (src, dst) in bgra.as_chunks::<4>().0.iter().zip(rgba.as_chunks_mut::<4>().0.iter_mut()) {
        dst[0] = src[2];
        dst[1] = src[1];
        dst[2] = src[0];
        dst[3] = if has_alpha { src[3] } else { 255 };
    }
    RgbaImage::from_raw(width, height, rgba)
}

fn render_color_emoji(text: &str, size: u32) -> Option<RgbaImage> {
    let _com = ComGuard::init();
    let wic: IWICImagingFactory =
        unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let d2d: ID2D1Factory = unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None) }.ok()?;
    let dwrite: IDWriteFactory = unsafe { DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED) }.ok()?;

    let probe_size = 256u32;
    let probe = draw_emoji_bitmap(&wic, &d2d, &dwrite, text, probe_size, 140.0)?;
    let (min_x, min_y, max_x, max_y) = ink_bounds(&probe)?;
    let ink_w = (max_x - min_x + 1) as f32;
    let ink_h = (max_y - min_y + 1) as f32;
    let longest = ink_w.max(ink_h);
    if longest <= 0.0 {
        return None;
    }

    // Re-render at the exact font size so the ink fills `size`, then crop and center tightly.
    let font_size = 140.0 * (size as f32 * 0.96) / longest;
    let canvas_size = (size * 3 / 2).max(size + 32);
    let rendered = draw_emoji_bitmap(&wic, &d2d, &dwrite, text, canvas_size, font_size)?;
    let (rx0, ry0, rx1, ry1) = ink_bounds(&rendered)?;
    let rw = rx1 - rx0 + 1;
    let rh = ry1 - ry0 + 1;
    let cropped = image::imageops::crop_imm(&rendered, rx0, ry0, rw, rh).to_image();
    let fitted = if rw > size || rh > size {
        let scale = f64::from(size) / f64::from(rw.max(rh));
        let nw = ((f64::from(rw) * scale).round() as u32).max(1);
        let nh = ((f64::from(rh) * scale).round() as u32).max(1);
        image::imageops::resize(&cropped, nw, nh, image::imageops::FilterType::Lanczos3)
    } else {
        cropped
    };
    let mut output = RgbaImage::new(size, size);
    let ox = i64::from((size - fitted.width()) / 2);
    let oy = i64::from((size - fitted.height()) / 2);
    image::imageops::overlay(&mut output, &fitted, ox, oy);
    Some(output)
}

fn draw_emoji_bitmap(
    wic: &IWICImagingFactory,
    d2d: &ID2D1Factory,
    dwrite: &IDWriteFactory,
    text: &str,
    canvas: u32,
    font_size: f32,
) -> Option<RgbaImage> {
    let bitmap =
        unsafe { wic.CreateBitmap(canvas, canvas, &GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad) }.ok()?;
    let props = D2D1_RENDER_TARGET_PROPERTIES {
        r#type: D2D1_RENDER_TARGET_TYPE_SOFTWARE,
        pixelFormat: D2D1_PIXEL_FORMAT { format: DXGI_FORMAT_B8G8R8A8_UNORM, alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED },
        dpiX: 96.0,
        dpiY: 96.0,
        ..Default::default()
    };
    let target: ID2D1RenderTarget = unsafe { d2d.CreateWicBitmapRenderTarget(&bitmap, &props) }.ok()?;
    let format = unsafe {
        dwrite.CreateTextFormat(
            w!("Segoe UI Emoji"),
            None,
            DWRITE_FONT_WEIGHT_NORMAL,
            DWRITE_FONT_STYLE_NORMAL,
            DWRITE_FONT_STRETCH_NORMAL,
            font_size,
            w!("en-US"),
        )
    }
    .ok()?;
    unsafe {
        let _ = format.SetTextAlignment(DWRITE_TEXT_ALIGNMENT_CENTER);
        let _ = format.SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
    }
    let brush = unsafe { target.CreateSolidColorBrush(&D2D1_COLOR_F { r: 1.0, g: 1.0, b: 1.0, a: 1.0 }, None) }.ok()?;
    let wide: Vec<u16> = text.encode_utf16().collect();
    let rect = D2D_RECT_F { left: 0.0, top: 0.0, right: canvas as f32, bottom: canvas as f32 };
    unsafe {
        target.BeginDraw();
        target.Clear(Some(&D2D1_COLOR_F { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }));
        target.DrawText(&wide, &format, &rect, &brush, D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT, Default::default());
        target.EndDraw(None, None).ok()?;
    }

    let stride = canvas * 4;
    let mut pbgra = vec![0u8; (stride * canvas) as usize];
    unsafe { bitmap.CopyPixels(std::ptr::null(), stride, &mut pbgra) }.ok()?;
    let mut rgba = vec![0u8; pbgra.len()];
    for (src, dst) in pbgra.as_chunks::<4>().0.iter().zip(rgba.as_chunks_mut::<4>().0.iter_mut()) {
        let alpha = u16::from(src[3]);
        if alpha == 0 {
            continue;
        }
        let unpremul = |c: u8| {
            if alpha == 255 { c } else { ((u16::from(c) * 255 + alpha / 2) / alpha).min(255) as u8 }
        };
        dst[0] = unpremul(src[2]);
        dst[1] = unpremul(src[1]);
        dst[2] = unpremul(src[0]);
        dst[3] = src[3];
    }
    RgbaImage::from_raw(canvas, canvas, rgba)
}

fn ink_bounds(image: &RgbaImage) -> Option<(u32, u32, u32, u32)> {
    let mut min_x = u32::MAX;
    let mut min_y = u32::MAX;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    for (x, y, px) in image.enumerate_pixels() {
        if px[3] > 8 {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    (min_x <= max_x && min_y <= max_y).then_some((min_x, min_y, max_x, max_y))
}

fn shell_item_display_name(item: &IShellItem, sigdn: windows::Win32::UI::Shell::SIGDN) -> Option<String> {
    let raw = unsafe { item.GetDisplayName(sigdn) }.ok()?;
    let text = pwstr_to_string(raw);
    unsafe { CoTaskMemFree(Some(raw.0.cast())) };
    (!text.is_empty()).then_some(text)
}

fn shell_item_property(item: &IShellItem2, key: &windows::Win32::Foundation::PROPERTYKEY) -> Option<String> {
    let raw = unsafe { item.GetString(key) }.ok()?;
    let text = pwstr_to_string(raw);
    unsafe { CoTaskMemFree(Some(raw.0.cast())) };
    (!text.is_empty()).then_some(text)
}

fn pwstr_to_string(ptr: PWSTR) -> String {
    if ptr.is_null() {
        return String::new();
    }
    unsafe { ptr.to_string() }.unwrap_or_default()
}

fn to_wide(text: &str) -> Vec<u16> {
    OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths).map(|dir| dir.join(binary)).find(|candidate| candidate.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_every_key() {
        for name in ["a", "z", "0", "9", "`", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
            assert_ne!(key_to_vk(name.parse().unwrap()).0, 0, "{name}");
        }
        assert_eq!(key_to_vk(Key::F(1)), VK_F1);
        assert_eq!(key_to_vk(Key::F(19)), VK_F19);
        assert!(is_extended_vk(VK_LEFT));
        assert!(is_extended_vk(VK_LWIN));
        assert!(!is_extended_vk(VK_A));
    }

    #[test]
    fn draws_color_emoji() {
        let image = Native.emoji("🚀", 230).unwrap();
        assert_eq!(image.dimensions(), (230, 230));
        let opaque: Vec<(u32, u32)> =
            image.enumerate_pixels().filter(|(_, _, p)| p[3] > 128).map(|(x, y, _)| (x, y)).collect();
        assert!(opaque.len() > 230 * 230 / 6);
        let colorful = image.pixels().filter(|p| p[3] > 128 && (p[0] as i32 - p[2] as i32).abs() > 40).count();
        assert!(colorful > 500);
    }

    #[test]
    fn draws_app_icons() {
        let notepad = r"C:\Windows\System32\notepad.exe";
        let image = Native.app_icon(notepad, 128).unwrap();
        assert_eq!(image.dimensions(), (128, 128));
        assert!(image.pixels().any(|p| p[3] > 200));
        assert!(Native.app_icon(r"C:\nope.exe", 128).is_none());
    }

    #[test]
    fn distinguishes_tile_and_silhouette_icons() {
        let tile = RgbaImage::from_pixel(64, 64, image::Rgba([30, 110, 244, 255]));
        assert!(is_full_bleed_tile(&tile));
        let mut silhouette = RgbaImage::new(64, 64);
        for y in 16..48 {
            for x in 16..48 {
                silhouette.put_pixel(x, y, image::Rgba([30, 110, 244, 255]));
            }
        }
        assert!(!is_full_bleed_tile(&silhouette));
    }

    #[test]
    fn lists_installed_apps() {
        let apps = Native.installed_apps();
        assert!(!apps.is_empty());
    }
}
