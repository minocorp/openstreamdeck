use std::process::Command;

use objc2::rc::autoreleasepool;
use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType};
use objc2_core_graphics::{CGEvent, CGEventFlags, CGEventSource, CGEventSourceStateID, CGEventTapLocation};
use objc2_foundation::NSPoint;

use super::system::require_post_events;
use crate::{
    core::{
        config::MediaKey,
        keys::{Hotkey, Key},
    },
    os::Failure,
};

const UNICODE_CHUNK: usize = 20;
const RETURN_KEY_CODE: u16 = 0x24;

pub fn hotkey(hotkey: Hotkey) -> Result<(), Failure> {
    require_post_events()?;
    let (code, extra) = key_code(hotkey.key).ok_or(Failure::Unsupported)?;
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
    for &(mod_code, flag) in &held {
        flags |= flag;
        post(mod_code, true, flags)?;
    }
    post(code, true, flags | extra)?;
    post(code, false, flags | extra)?;
    for &(mod_code, flag) in held.iter().rev() {
        flags.remove(flag);
        post(mod_code, false, flags)?;
    }
    Ok(())
}

pub fn text(text: &str) -> Result<(), Failure> {
    require_post_events()?;
    let mut lines = text.split('\n').peekable();
    while let Some(line) = lines.next() {
        let line = line.strip_suffix('\r').unwrap_or(line);
        post_unicode_text(line)?;
        if lines.peek().is_some() {
            for down in [true, false] {
                let event = CGEvent::new_keyboard_event(None, RETURN_KEY_CODE, down).ok_or(Failure::Unsupported)?;
                CGEvent::set_flags(Some(&event), CGEventFlags::empty());
                CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&event));
            }
        }
    }
    Ok(())
}

fn post_unicode_text(text: &str) -> Result<(), Failure> {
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

pub fn media(key: MediaKey) -> Result<(), Failure> {
    require_post_events()?;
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
            let event =
                NSEvent::otherEventWithType_location_modifierFlags_timestamp_windowNumber_context_subtype_data1_data2(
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

pub fn shell(command: &str) -> Command {
    let shell = std::env::var("SHELL").ok().filter(|shell| !shell.is_empty()).unwrap_or_else(|| "/bin/zsh".into());
    let mut process = Command::new(shell);
    process.args(["-l", "-c", command]);
    process
}

pub(super) fn key_code(key: Key) -> Option<(u16, CGEventFlags)> {
    let function = CGEventFlags::MaskSecondaryFn;
    let arrow = CGEventFlags::MaskSecondaryFn | CGEventFlags::MaskNumericPad;
    Some(match key {
        Key::Char(c) => (char_code(c)?, CGEventFlags::empty()),
        Key::F(n) => (*F_KEYS.get(usize::from(n).checked_sub(1)?)?, function),
        Key::Left => (0x7B, arrow),
        Key::Right => (0x7C, arrow),
        Key::Down => (0x7D, arrow),
        Key::Up => (0x7E, arrow),
        Key::Home => (0x73, function),
        Key::PageUp => (0x74, function),
        Key::Delete => (0x75, function),
        Key::End => (0x77, function),
        Key::PageDown => (0x79, function),
        Key::Enter => (RETURN_KEY_CODE, CGEventFlags::empty()),
        Key::Tab => (0x30, CGEventFlags::empty()),
        Key::Space => (0x31, CGEventFlags::empty()),
        Key::Backspace => (0x33, CGEventFlags::empty()),
        Key::Escape => (0x35, CGEventFlags::empty()),
    })
}

const F_KEYS: [u16; 19] =
    [0x7A, 0x78, 0x63, 0x76, 0x60, 0x61, 0x62, 0x64, 0x65, 0x6D, 0x67, 0x6F, 0x69, 0x6B, 0x71, 0x6A, 0x40, 0x4F, 0x50];

fn char_code(c: char) -> Option<u16> {
    Some(match c {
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
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_every_key_and_rejects_out_of_range_function_keys() {
        for name in ["a", "z", "0", "9", "`", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
            assert!(key_code(name.parse().unwrap()).is_some(), "{name}");
        }
        assert_eq!(key_code(Key::F(1)).unwrap().0, 0x7A);
        assert_eq!(key_code(Key::F(19)).unwrap().0, 0x50);
        assert!(key_code(Key::F(0)).is_none());
        assert!(key_code(Key::F(20)).is_none());
    }
}
