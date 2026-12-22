use std::{mem::size_of, os::windows::process::CommandExt, path::PathBuf, process::Command};

use windows::Win32::{
    Foundation::{ERROR_ACCESS_DENIED, HANDLE},
    Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
    System::Threading::{
        CREATE_NO_WINDOW, GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::{
        Input::KeyboardAndMouse::{
            INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
            KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MapVirtualKeyW, SendInput, VIRTUAL_KEY, VK_0, VK_1, VK_2, VK_3, VK_4,
            VK_5, VK_6, VK_7, VK_8, VK_9, VK_A, VK_B, VK_BACK, VK_C, VK_D, VK_DELETE, VK_DOWN, VK_E, VK_END, VK_ESCAPE,
            VK_F, VK_F1, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_F10, VK_F11, VK_F12, VK_F13,
            VK_F14, VK_F15, VK_F16, VK_F17, VK_F18, VK_F19, VK_G, VK_H, VK_HOME, VK_I, VK_J, VK_K, VK_L, VK_LCONTROL,
            VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_M, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
            VK_N, VK_NEXT, VK_O, VK_OEM_1, VK_OEM_2, VK_OEM_3, VK_OEM_4, VK_OEM_5, VK_OEM_6, VK_OEM_7, VK_OEM_COMMA,
            VK_OEM_MINUS, VK_OEM_PERIOD, VK_OEM_PLUS, VK_P, VK_PRIOR, VK_Q, VK_R, VK_RETURN, VK_RIGHT, VK_S, VK_SPACE,
            VK_T, VK_TAB, VK_U, VK_UP, VK_V, VK_VOLUME_DOWN, VK_VOLUME_MUTE, VK_VOLUME_UP, VK_W, VK_X, VK_Y, VK_Z,
        },
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
};

use super::OwnedHandle;
use crate::{
    core::{
        config::MediaKey,
        keys::{Hotkey, Key},
    },
    os::Failure,
};

pub fn hotkey(hotkey: Hotkey) -> Result<(), Failure> {
    ensure_can_send_input()?;
    let vk = key_to_vk(hotkey.key).ok_or(Failure::Unsupported)?;
    let m = hotkey.modifiers;
    let held: Vec<VIRTUAL_KEY> = [(m.meta, VK_LWIN), (m.ctrl, VK_LCONTROL), (m.alt, VK_LMENU), (m.shift, VK_LSHIFT)]
        .into_iter()
        .filter_map(|(on, vk)| on.then_some(vk))
        .collect();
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

pub fn text(text: &str) -> Result<(), Failure> {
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

pub fn media(key: MediaKey) -> Result<(), Failure> {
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

pub fn shell(command: &str) -> Command {
    let program = find_in_path("pwsh.exe").unwrap_or_else(|| PathBuf::from("powershell.exe"));
    let mut process = Command::new(program);
    process.args(["-NoProfile", "-NonInteractive", "-Command", command]);
    process.creation_flags(CREATE_NO_WINDOW.0);
    process
}

fn find_in_path(binary: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths).map(|dir| dir.join(binary)).find(|candidate| candidate.is_file())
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

fn key_to_vk(key: Key) -> Option<VIRTUAL_KEY> {
    Some(match key {
        Key::Char(c) => char_to_vk(c)?,
        Key::F(n) => *F_KEYS.get(usize::from(n).checked_sub(1)?)?,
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
    })
}

const F_KEYS: [VIRTUAL_KEY; 19] = [
    VK_F1, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_F10, VK_F11, VK_F12, VK_F13, VK_F14, VK_F15,
    VK_F16, VK_F17, VK_F18, VK_F19,
];

fn char_to_vk(c: char) -> Option<VIRTUAL_KEY> {
    Some(match c {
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
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_every_key_and_rejects_out_of_range_function_keys() {
        for name in ["a", "z", "0", "9", "`", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
            assert_ne!(key_to_vk(name.parse().unwrap()).unwrap().0, 0, "{name}");
        }
        assert_eq!(key_to_vk(Key::F(1)), Some(VK_F1));
        assert_eq!(key_to_vk(Key::F(19)), Some(VK_F19));
        assert_eq!(key_to_vk(Key::F(0)), None);
        assert_eq!(key_to_vk(Key::F(20)), None);
        assert!(is_extended_vk(VK_LEFT));
        assert!(is_extended_vk(VK_LWIN));
        assert!(!is_extended_vk(VK_A));
    }
}
