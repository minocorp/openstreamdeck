use std::{
    collections::HashSet,
    ffi::OsStr,
    mem::size_of,
    path::{Path, PathBuf},
    sync::Mutex,
};

use windows::{
    Win32::{
        Foundation::{ERROR_SUCCESS, HWND, LPARAM, MAX_PATH},
        Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute},
        Storage::{
            EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_Link_TargetParsingPath},
            FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
            Packaging::Appx::GetApplicationUserModelId,
        },
        System::Threading::{
            OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
        },
        UI::{
            Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent},
            Shell::{
                BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, IShellItem2, KF_FLAG_DEFAULT,
                SHGetKnownFolderItem, SIGDN_NORMALDISPLAY, ShellExecuteW,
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

use super::{ComGuard, OwnedHandle, shell_item_display_name, shell_item_property, to_wide};
use crate::{
    host::i18n::Lang,
    os::{Failure, InstalledApp, RunningApp},
};

pub(super) const APPS_FOLDER_PREFIX: &str = "shell:AppsFolder\\";

type FrontAppCallback = Box<dyn Fn(Option<String>) + Send>;
static FRONT_APP_CALLBACK: Mutex<Option<FrontAppCallback>> = Mutex::new(None);

pub struct FrontAppGuard(Option<HWINEVENTHOOK>);

impl Drop for FrontAppGuard {
    fn drop(&mut self) {
        if let Some(hook) = self.0.take() {
            unsafe {
                let _ = UnhookWinEvent(hook);
            }
        }
        *FRONT_APP_CALLBACK.lock().unwrap_or_else(|p| p.into_inner()) = None;
    }
}

pub fn front_app() -> Option<String> {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        return None;
    }
    let (pid, path) = resolve_window_process(hwnd)?;
    if pid == std::process::id() {
        return None;
    }
    app_id_for_process(pid, &path)
}

pub fn observe_front_app(on_change: impl Fn(Option<String>) + Send + 'static) -> FrontAppGuard {
    *FRONT_APP_CALLBACK.lock().unwrap_or_else(|p| p.into_inner()) = Some(Box::new(on_change));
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
        *FRONT_APP_CALLBACK.lock().unwrap_or_else(|p| p.into_inner()) = None;
        return FrontAppGuard(None);
    }
    FrontAppGuard(Some(hook))
}

pub fn shell_open(target: &str) -> Result<(), Failure> {
    let _com = ComGuard::init();
    let wide = to_wide(target);
    let result = unsafe { ShellExecuteW(None, w!("open"), PCWSTR(wide.as_ptr()), None, None, SW_SHOWNORMAL) };
    let code = result.0 as isize;
    if code > 32 { Ok(()) } else { Err(Failure::Message(Lang::system().could_not_open().to_owned())) }
}

pub fn running_apps() -> Vec<RunningApp> {
    let mut raw: Vec<RunningApp> = Vec::new();
    let ptr = (&mut raw as *mut Vec<RunningApp>) as isize;
    unsafe {
        let _ = EnumWindows(Some(collect_running_window), LPARAM(ptr));
    }
    let mut seen = HashSet::new();
    let mut apps: Vec<RunningApp> =
        raw.into_iter().filter(|app| seen.insert(app.bundle_id.to_ascii_lowercase())).collect();
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps
}

pub fn installed_apps() -> Vec<InstalledApp> {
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

    let mut seen = HashSet::new();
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
        if let Some(app) = entry
            && seen.insert(app.bundle_id.clone())
        {
            apps.push(app);
        }
    }
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps
}

fn is_existing_exe(path: &str) -> bool {
    Path::new(path).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe")) && Path::new(path).exists()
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
    let app = if hwnd.0.is_null() {
        None
    } else {
        resolve_window_process(hwnd)
            .filter(|(pid, _)| *pid != std::process::id())
            .and_then(|(pid, path)| app_id_for_process(pid, &path))
    };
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

fn app_id_for_process(pid: u32, path: &Path) -> Option<String> {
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
    if pid == std::process::id() {
        return BOOL(1);
    }
    let Some(bundle_id) = app_id_for_process(pid, &path) else {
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
    // Allocate as u16 so VerQueryValueW pointers into the buffer are properly 2-byte aligned.
    let mut data = vec![0u16; (size as usize).div_ceil(2)];
    unsafe { GetFileVersionInfoW(PCWSTR(wide.as_ptr()), None, size, data.as_mut_ptr().cast()) }.ok()?;

    let mut trans_ptr = std::ptr::null_mut();
    let mut trans_len = 0u32;
    let (lang, codepage) = if unsafe {
        VerQueryValueW(data.as_ptr().cast(), w!("\\VarFileInfo\\Translation"), &mut trans_ptr, &mut trans_len)
    }
    .as_bool()
        && trans_len >= 4
        && !trans_ptr.is_null()
        && (trans_ptr as usize).is_multiple_of(align_of::<u16>())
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
            && (ptr as usize).is_multiple_of(align_of::<u16>())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_installed_apps() {
        let apps = installed_apps();
        assert!(!apps.is_empty());
    }
}
