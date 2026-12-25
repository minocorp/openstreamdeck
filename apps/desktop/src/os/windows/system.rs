use std::{
    io,
    mem::size_of,
    thread::{self, JoinHandle},
};

use windows::{
    Win32::{
        Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, ERROR_SUCCESS, GetLastError, HANDLE, HWND},
        Graphics::Dwm::{DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute},
        System::{
            Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
            Registry::{
                HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, KEY_READ, KEY_SET_VALUE, REG_BINARY, REG_DWORD,
                REG_NOTIFY_CHANGE_LAST_SET, REG_SZ, RegDeleteValueW, RegNotifyChangeKeyValue, RegOpenKeyExW,
                RegQueryValueExW, RegSetValueExW,
            },
            SystemInformation::{ComputerNameDnsHostname, GetComputerNameExW},
            Threading::{
                CreateEventW, CreateMutexW, EVENT_MODIFY_STATE, INFINITE, OpenEventW, SetEvent, WaitForMultipleObjects,
            },
        },
        UI::{
            Shell::{
                FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR, FOS_OVERWRITEPROMPT, FOS_PICKFOLDERS, FileOpenDialog,
                FileSaveDialog, IFileOpenDialog, IFileSaveDialog, SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::{IDYES, MB_ICONERROR, MB_ICONINFORMATION, MB_OK, MB_YESNO, MessageBoxW},
        },
    },
    core::{BOOL, PCWSTR, PWSTR, w},
};

use super::{ComGuard, OwnedHandle, OwnedRegKey, shell_item_display_name, to_wide};
use crate::{core::app::Paths, os::Pick};

const INSTANCE_MUTEX: PCWSTR = w!("Local\\ai.minocorp.openstreamdeck.running");
const ACTIVATE_EVENT: PCWSTR = w!("Local\\ai.minocorp.openstreamdeck.activate");
const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const STARTUP_APPROVED_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");
const RUN_VALUE: PCWSTR = w!("OpenStreamDeck");
const PERSONALIZE_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");
const LIGHT_THEME_VALUE: PCWSTR = w!("SystemUsesLightTheme");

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

pub struct ActivateGuard {
    stop: HANDLE,
    thread: Option<JoinHandle<()>>,
}

unsafe impl Send for ActivateGuard {}

impl Drop for ActivateGuard {
    fn drop(&mut self) {
        if !self.stop.0.is_null() {
            unsafe {
                let _ = SetEvent(self.stop);
            }
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        if !self.stop.0.is_null() {
            unsafe {
                let _ = CloseHandle(self.stop);
            }
        }
    }
}

pub struct TrayThemeGuard {
    stop: HANDLE,
    thread: Option<JoinHandle<()>>,
}

unsafe impl Send for TrayThemeGuard {}

impl Drop for TrayThemeGuard {
    fn drop(&mut self) {
        if !self.stop.0.is_null() {
            unsafe {
                let _ = SetEvent(self.stop);
            }
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        if !self.stop.0.is_null() {
            unsafe {
                let _ = CloseHandle(self.stop);
            }
        }
    }
}

pub fn single_instance(paths: &Paths) -> io::Result<Option<InstanceLock>> {
    let handle =
        unsafe { CreateMutexW(None, false, INSTANCE_MUTEX) }.map_err(|error| io::Error::other(error.to_string()))?;
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        unsafe {
            let _ = CloseHandle(handle);
        }
        // Forward any deep-link URL or profile file argument to the running instance via user-scoped inbox.
        if let Some(arg) = std::env::args_os().nth(1).and_then(|value| value.into_string().ok())
            && !arg.is_empty()
            && arg.len() <= 64 * 1024
        {
            let inbox = paths.inbox();
            let _ = std::fs::create_dir_all(&inbox);
            let file = inbox.join(format!("{}-{:016x}.txt", std::process::id(), rand::random::<u64>()));
            let _ = crate::core::fs::write_atomically(&file, arg.as_bytes());
        }
        // Signal the running instance so double-clicking the app icon focuses its Editor window.
        if let Ok(event) = unsafe { OpenEventW(EVENT_MODIFY_STATE, false, ACTIVATE_EVENT) } {
            let _guard = OwnedHandle(event);
            let _ = unsafe { SetEvent(event) };
        }
        return Ok(None);
    }
    Ok(Some(InstanceLock(handle)))
}

pub fn observe_activate(on_activate: impl Fn() + Send + 'static) -> ActivateGuard {
    let Ok(stop) = (unsafe { CreateEventW(None, true, false, None) }) else {
        return ActivateGuard { stop: HANDLE::default(), thread: None };
    };
    let Ok(activate) = (unsafe { CreateEventW(None, false, false, ACTIVATE_EVENT) }) else {
        unsafe {
            let _ = CloseHandle(stop);
        }
        return ActivateGuard { stop: HANDLE::default(), thread: None };
    };
    let stop_raw = stop.0 as usize;
    let activate_raw = activate.0 as usize;
    let thread = thread::spawn(move || {
        let stop_handle = HANDLE(stop_raw as *mut _);
        let activate_handle = OwnedHandle(HANDLE(activate_raw as *mut _));
        loop {
            let handles = [stop_handle, activate_handle.0];
            let wait = unsafe { WaitForMultipleObjects(&handles, false, INFINITE) };
            // Break on stop (0) or any failure (e.g. WAIT_FAILED).
            if wait.0 != 1 {
                break;
            }
            on_activate();
        }
    });
    ActivateGuard { stop, thread: Some(thread) }
}

pub fn tray_icon_color() -> &'static str {
    if system_uses_light_theme() { "#000" } else { "#FFF" }
}

pub fn system_uses_light_theme() -> bool {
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

pub fn watch_tray_theme(on_change: impl Fn() + Send + 'static) -> TrayThemeGuard {
    let Ok(stop) = (unsafe { CreateEventW(None, true, false, None) }) else {
        return TrayThemeGuard { stop: HANDLE::default(), thread: None };
    };
    let stop_raw = stop.0 as usize;
    let thread = thread::spawn(move || {
        let stop_handle = HANDLE(stop_raw as *mut _);
        let mut key = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, PERSONALIZE_KEY, Some(0), KEY_NOTIFY, &mut key) } != ERROR_SUCCESS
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
            // Break on stop (0) or WAIT_FAILED (0xFFFFFFFF) instead of spinning.
            if wait.0 != 1 {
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

pub fn computer_name() -> String {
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

pub fn opens_at_login() -> bool {
    let mut key = HKEY::default();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, RUN_KEY, Some(0), KEY_READ, &mut key) } != ERROR_SUCCESS {
        return false;
    }
    let _key = OwnedRegKey(key);
    let mut size = 0u32;
    if unsafe { RegQueryValueExW(key, RUN_VALUE, None, None, None, Some(&mut size)) } != ERROR_SUCCESS || size <= 2 {
        return false;
    }
    let mut buf = vec![0u16; (size as usize).div_ceil(2)];
    let mut kind = REG_SZ;
    if unsafe {
        RegQueryValueExW(key, RUN_VALUE, None, Some(&mut kind), Some(buf.as_mut_ptr().cast::<u8>()), Some(&mut size))
    } != ERROR_SUCCESS
    {
        return false;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let stored = String::from_utf16_lossy(&buf[..end]);
    let stored_trimmed = stored.trim().trim_matches('"');
    if let Ok(exe) = std::env::current_exe()
        && !stored_trimmed.eq_ignore_ascii_case(&exe.to_string_lossy())
    {
        return false;
    }
    !startup_disabled_by_user()
}

fn startup_disabled_by_user() -> bool {
    let mut key = HKEY::default();
    if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, STARTUP_APPROVED_KEY, Some(0), KEY_READ, &mut key) } != ERROR_SUCCESS {
        return false;
    }
    let _key = OwnedRegKey(key);
    let mut data = [0u8; 16];
    let mut size = data.len() as u32;
    let mut kind = REG_BINARY;
    let status =
        unsafe { RegQueryValueExW(key, RUN_VALUE, None, Some(&mut kind), Some(data.as_mut_ptr()), Some(&mut size)) };
    // In StartupApproved\Run, an odd first byte (e.g. 0x03) indicates the user disabled the item in Task Manager.
    status == ERROR_SUCCESS && size >= 1 && (data[0] & 1) == 1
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
        // Clear any Task Manager disabled override so enabling in OpenStreamDeck actually takes effect.
        let mut approved = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, STARTUP_APPROVED_KEY, Some(0), KEY_SET_VALUE, &mut approved) }
            == ERROR_SUCCESS
        {
            let _approved = OwnedRegKey(approved);
            let _ = unsafe { RegDeleteValueW(approved, RUN_VALUE) };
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

pub fn pick(kind: Pick, owner: Option<isize>) -> Option<String> {
    let _com = ComGuard::init();
    let dialog: IFileOpenDialog = unsafe { CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let mut options = unsafe { dialog.GetOptions() }.ok()?;
    options |= FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR;
    if kind == Pick::Folder {
        options |= FOS_PICKFOLDERS;
    }
    unsafe { dialog.SetOptions(options) }.ok()?;
    let owner_hwnd = owner.map(|raw| HWND(raw as *mut _));
    unsafe { dialog.Show(owner_hwnd) }.ok()?;
    let item = unsafe { dialog.GetResult() }.ok()?;
    shell_item_display_name(&item, SIGDN_FILESYSPATH)
}

pub fn save_file(filename: &str, extension: &str, owner: Option<isize>) -> Option<String> {
    let _com = ComGuard::init();
    let dialog: IFileSaveDialog = unsafe { CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER) }.ok()?;
    let mut options = unsafe { dialog.GetOptions() }.ok()?;
    options |= FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR | FOS_OVERWRITEPROMPT;
    unsafe { dialog.SetOptions(options) }.ok()?;
    let wide_name = to_wide(filename);
    let _ = unsafe { dialog.SetFileName(PCWSTR(wide_name.as_ptr())) };
    if !extension.is_empty() {
        let wide_ext = to_wide(extension);
        let _ = unsafe { dialog.SetDefaultExtension(PCWSTR(wide_ext.as_ptr())) };
    }
    let owner_hwnd = owner.map(|raw| HWND(raw as *mut _));
    unsafe { dialog.Show(owner_hwnd) }.ok()?;
    let item = unsafe { dialog.GetResult() }.ok()?;
    shell_item_display_name(&item, SIGDN_FILESYSPATH)
}

pub fn set_dark_titlebar(hwnd_raw: isize, dark: bool) {
    let hwnd = HWND(hwnd_raw as *mut _);
    let value = BOOL::from(dark);
    let _ = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&value as *const BOOL).cast(),
            size_of::<BOOL>() as u32,
        )
    };
}

pub fn message_box(title: &str, body: &str, yes_no: bool, is_error: bool) -> bool {
    let title = to_wide(title);
    let body = to_wide(body);
    let style = if yes_no {
        MB_YESNO | MB_ICONINFORMATION
    } else if is_error {
        MB_OK | MB_ICONERROR
    } else {
        MB_OK | MB_ICONINFORMATION
    };
    let result = unsafe { MessageBoxW(None, PCWSTR(body.as_ptr()), PCWSTR(title.as_ptr()), style) };
    result == IDYES
}
