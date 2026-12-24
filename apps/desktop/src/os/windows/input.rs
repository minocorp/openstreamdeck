use std::{mem::size_of, os::windows::process::CommandExt, path::PathBuf, process::Command};

use windows::Win32::{
    Foundation::{ERROR_ACCESS_DENIED, HANDLE},
    Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
    System::Shutdown::LockWorkStation,
    System::Threading::{
        CREATE_NO_WINDOW, GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::{
        Input::KeyboardAndMouse::{
            GetKeyboardLayout, HKL, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT,
            KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MapVirtualKeyExW, SendInput,
            VIRTUAL_KEY, VK_0, VK_1, VK_2, VK_3, VK_4, VK_5, VK_6, VK_7, VK_8, VK_9, VK_A, VK_B, VK_BACK, VK_C, VK_D,
            VK_DELETE, VK_DOWN, VK_E, VK_END, VK_ESCAPE, VK_F, VK_F1, VK_F2, VK_F3, VK_F4, VK_F5, VK_F6, VK_F7, VK_F8,
            VK_F9, VK_F10, VK_F11, VK_F12, VK_F13, VK_F14, VK_F15, VK_F16, VK_F17, VK_F18, VK_F19, VK_G, VK_H, VK_HOME,
            VK_I, VK_J, VK_K, VK_L, VK_LCONTROL, VK_LEFT, VK_LMENU, VK_LSHIFT, VK_LWIN, VK_M, VK_MEDIA_NEXT_TRACK,
            VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_N, VK_NEXT, VK_O, VK_OEM_1, VK_OEM_2, VK_OEM_3, VK_OEM_4,
            VK_OEM_5, VK_OEM_6, VK_OEM_7, VK_OEM_COMMA, VK_OEM_MINUS, VK_OEM_PERIOD, VK_OEM_PLUS, VK_P, VK_PRIOR, VK_Q,
            VK_R, VK_RETURN, VK_RIGHT, VK_S, VK_SPACE, VK_T, VK_TAB, VK_U, VK_UP, VK_V, VK_VOLUME_DOWN, VK_VOLUME_MUTE,
            VK_VOLUME_UP, VK_W, VK_X, VK_Y, VK_Z, VkKeyScanExW,
        },
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
};

use super::OwnedHandle;
use crate::{
    core::{
        config::MediaKey,
        keys::{Hotkey, Key, Modifiers},
    },
    os::Failure,
};

pub fn hotkey(hotkey: Hotkey) -> Result<(), Failure> {
    // Windows ignores Win+L from SendInput.
    if locks(hotkey) {
        return unsafe { LockWorkStation() }.map_err(|error| Failure::Message(error.message()));
    }
    ensure_can_send_input()?;
    let layout = foreground_layout();
    let mut m = hotkey.modifiers;
    let mut vk = key_to_vk(hotkey.key).ok_or(Failure::Unsupported)?;
    // Digits keep their keys on every layout, even where typing one takes Shift.
    if let Key::Char(c) = hotkey.key
        && !c.is_ascii_digit()
        && let Some((typed, shift)) = layout_key(c, layout)
    {
        vk = typed;
        m.shift |= shift;
    }
    let held: Vec<VIRTUAL_KEY> = [(m.meta, VK_LWIN), (m.ctrl, VK_LCONTROL), (m.alt, VK_LMENU), (m.shift, VK_LSHIFT)]
        .into_iter()
        .filter_map(|(on, vk)| on.then_some(vk))
        .collect();
    let mut inputs = Vec::with_capacity(held.len() * 2 + 2);
    for &modifier in &held {
        inputs.push(vk_input(modifier, false, layout));
    }
    inputs.push(vk_input(vk, false, layout));
    inputs.push(vk_input(vk, true, layout));
    for &modifier in held.iter().rev() {
        inputs.push(vk_input(modifier, true, layout));
    }
    send_inputs(&inputs)
}

fn locks(hotkey: Hotkey) -> bool {
    hotkey.key == Key::Char('l') && hotkey.modifiers == Modifiers { meta: true, ..Modifiers::default() }
}

/// The keyboard layout of the window the keys go to.
fn foreground_layout() -> HKL {
    let thread = unsafe { GetWindowThreadProcessId(GetForegroundWindow(), None) };
    unsafe { GetKeyboardLayout(thread) }
}

/// The key that types `c` on `layout`, and whether it takes Shift. Nothing for a character that is not on the layout
/// or takes AltGr, which would turn the shortcut into another one.
fn layout_key(c: char, layout: HKL) -> Option<(VIRTUAL_KEY, bool)> {
    let found = unsafe { VkKeyScanExW(u16::try_from(u32::from(c)).ok()?, layout) };
    let [vk, state] = found.to_le_bytes();
    (found != -1 && state & !1 == 0).then_some((VIRTUAL_KEY(vk.into()), state == 1))
}

pub fn text(text: &str) -> Result<(), Failure> {
    ensure_can_send_input()?;
    let layout = foreground_layout();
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
            inputs.push(vk_input(VK_RETURN, false, layout));
            inputs.push(vk_input(VK_RETURN, true, layout));
        } else if c == '\n' {
            inputs.push(vk_input(VK_RETURN, false, layout));
            inputs.push(vk_input(VK_RETURN, true, layout));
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
    let layout = foreground_layout();
    send_inputs(&[vk_input(vk, false, layout), vk_input(vk, true, layout)])
}

/// Runs the command from an environment variable, so that it needs no quoting and its syntax errors are caught, and
/// writes what went wrong as the last line of standard error, in UTF-8. PowerShell itself ends an error with lines
/// about its category, in the console's code page.
const SHELL_SCRIPT: &str = r#"
[Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if ($PSStyle) { $PSStyle.OutputRendering = 'PlainText' }
function Report($record) {
    $cause = $record.Exception.GetBaseException()
    $message = if ($cause -is [System.Management.Automation.ParseException]) { $cause.Errors[0].Message } else { $cause.Message }
    [Console]::Error.WriteLine(($message.Trim() -split '\r?\n')[0])
}
trap { Report $_; exit 1 }
$Error.Clear()
$succeeded = $true
. ([ScriptBlock]::Create($env:OPENSTREAMDECK_COMMAND + "`n" + '$succeeded = $?'))
if (-not $succeeded) {
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    if ($Error.Count) { Report $Error[0] }
    exit 1
}
"#;

pub fn shell(command: &str) -> Command {
    let program = find_in_path("pwsh.exe").unwrap_or_else(|| PathBuf::from("powershell.exe"));
    powershell(program, command)
}

fn powershell(program: PathBuf, command: &str) -> Command {
    let mut process = Command::new(program);
    process.args(["-NoProfile", "-NonInteractive", "-Command", SHELL_SCRIPT]);
    process.env("OPENSTREAMDECK_COMMAND", command);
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

fn vk_input(vk: VIRTUAL_KEY, key_up: bool, layout: HKL) -> INPUT {
    let scan = unsafe { MapVirtualKeyExW(u32::from(vk.0), MAPVK_VK_TO_VSC, Some(layout)) } as u16;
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
    use windows::{
        Win32::UI::Input::KeyboardAndMouse::{KLF_NOTELLSHELL, LoadKeyboardLayoutW},
        core::w,
    };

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

    #[test]
    fn shortcuts_follow_the_layout() {
        let load = |id| unsafe { LoadKeyboardLayoutW(id, KLF_NOTELLSHELL) }.unwrap();
        let french = load(w!("0000040c"));
        assert_eq!(layout_key('-', french), Some((VK_6, false)));
        assert_eq!(layout_key('.', french), Some((VK_OEM_PERIOD, true)));
        let german = load(w!("00000407"));
        assert_eq!(layout_key('/', german), Some((VK_7, true)));
        // Its Z sits where a US keyboard has Y, which programs that read scan codes go by.
        assert_eq!(layout_key('z', german), Some((VK_Z, false)));
        assert_eq!(unsafe { vk_input(VK_Z, false, german).Anonymous.ki.wScan }, 0x15);
        // AltGr only, and not on the layout at all.
        assert_eq!(layout_key('[', german), None);
        assert_eq!(layout_key('한', german), None);
        let korean = load(w!("00000412"));
        assert_eq!(layout_key('c', korean), Some((VK_C, false)));
    }

    #[test]
    fn only_win_l_locks() {
        assert!(locks("win+l".parse().unwrap()));
        assert!(locks("cmd+l".parse().unwrap()));
        assert!(!locks("win+shift+l".parse().unwrap()));
        assert!(!locks("ctrl+l".parse().unwrap()));
    }

    /// The line a key shows when its command fails, as `core::actions` picks it.
    fn last_error_line(command: &str) -> (Option<i32>, String) {
        let output = shell(command).output().unwrap();
        let stderr = String::from_utf8(output.stderr).expect("UTF-8");
        let line = stderr.lines().map(str::trim).rfind(|line| !line.is_empty()).unwrap_or_default();
        (output.status.code(), line.to_owned())
    }

    #[test]
    fn a_failed_command_says_what_went_wrong_in_utf8() {
        assert_eq!(last_error_line("Write-Error '파일이 없음'"), (Some(1), "파일이 없음".into()));
        assert_eq!(last_error_line("throw '안 됨'"), (Some(1), "안 됨".into()));
        for command in [r"Get-Item C:\없는폴더", "no-such-command-here", "'unfinished"] {
            let (code, line) = last_error_line(command);
            assert_eq!(code, Some(1), "{command}: {line}");
            assert!(!line.is_empty() && !line.starts_with('+'), "{command}: {line}");
            assert!(!line.contains("FullyQualifiedErrorId"), "{command}: {line}");
        }
        assert_eq!(last_error_line("cmd /c \"echo broken 1>&2 & exit 3\""), (Some(3), "broken".into()));
        assert_eq!(last_error_line("exit 5").0, Some(5));
        let output = shell("Write-Output '완료'; Write-Error 'ignored'; Write-Output \"a b\"").output().unwrap();
        assert!(output.status.success());
        assert!(String::from_utf8(output.stdout).unwrap().starts_with("완료"));
    }
}
