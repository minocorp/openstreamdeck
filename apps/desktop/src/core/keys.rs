use std::{fmt, str::FromStr};

use crate::os::Platform;

pub const META: &str = if cfg!(windows) { "win" } else { "cmd" };

const SYMBOLS: &str = "`-=[]\\;',./";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Modifiers {
    pub meta: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    Char(char),
    F(u8),
    Left,
    Up,
    Right,
    Down,
    PageUp,
    PageDown,
    Home,
    End,
    Tab,
    Enter,
    Escape,
    Space,
    Backspace,
    Delete,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hotkey {
    pub modifiers: Modifiers,
    pub key: Key,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum Error {
    #[error("no key")]
    Empty,
    #[error("unknown modifier \"{0}\"")]
    Modifier(String),
    #[error("modifier \"{0}\" appears twice")]
    Repeated(String),
    #[error("unknown key \"{0}\"")]
    Key(String),
}

/// A lowercase letter a keyboard of the Latin alphabet may have, such as ö or ß. Whether the layout in use has it is for
/// the system to say.
fn is_latin_letter(c: char) -> bool {
    c.is_lowercase() && matches!(c, 'a'..='z' | 'ß'..='ɏ' | 'ḁ'..='ỿ')
}

const NAMED: [(&str, Key); 14] = [
    ("left", Key::Left),
    ("up", Key::Up),
    ("right", Key::Right),
    ("down", Key::Down),
    ("pageup", Key::PageUp),
    ("pagedown", Key::PageDown),
    ("home", Key::Home),
    ("end", Key::End),
    ("tab", Key::Tab),
    ("enter", Key::Enter),
    ("escape", Key::Escape),
    ("space", Key::Space),
    ("backspace", Key::Backspace),
    ("delete", Key::Delete),
];

impl FromStr for Key {
    type Err = Error;

    fn from_str(name: &str) -> Result<Self, Error> {
        let mut chars = name.chars();
        if let (Some(c), None) = (chars.next(), chars.next())
            && (is_latin_letter(c) || c.is_ascii_digit() || SYMBOLS.contains(c))
        {
            return Ok(Key::Char(c));
        }
        if let Some(number) = name.strip_prefix('f').and_then(|n| n.parse::<u8>().ok())
            && (1..=19).contains(&number)
            && !name.starts_with("f0")
        {
            return Ok(Key::F(number));
        }
        NAMED.iter().find(|(n, _)| *n == name).map(|(_, key)| *key).ok_or_else(|| Error::Key(name.to_owned()))
    }
}

impl fmt::Display for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Key::Char(c) => write!(f, "{c}"),
            Key::F(n) => write!(f, "f{n}"),
            named => {
                let name = NAMED.iter().find(|(_, key)| key == named).map(|(n, _)| *n).unwrap_or_default();
                f.write_str(name)
            }
        }
    }
}

impl Hotkey {
    /// The way the system itself writes a shortcut: `⇧⌘4` on a Mac, `Win+Shift+S` on Windows.
    pub fn symbols(&self, platform: Platform) -> String {
        let m = self.modifiers;
        match platform {
            Platform::Macos => [(m.ctrl, "⌃"), (m.alt, "⌥"), (m.shift, "⇧"), (m.meta, "⌘")]
                .into_iter()
                .filter_map(|(on, symbol)| on.then_some(symbol.to_owned()))
                .chain([self.key.label(platform)])
                .collect(),
            Platform::Windows => [(m.meta, "Win"), (m.ctrl, "Ctrl"), (m.alt, "Alt"), (m.shift, "Shift")]
                .into_iter()
                .filter_map(|(on, name)| on.then_some(name.to_owned()))
                .chain([self.key.label(platform)])
                .collect::<Vec<_>>()
                .join("+"),
        }
    }
}

impl Key {
    fn label(self, platform: Platform) -> String {
        let (mac, windows) = match self {
            // ß has no single capital and is printed as it is on the key.
            Key::Char(c) => return if c == 'ß' { c.into() } else { c.to_uppercase().collect() },
            Key::F(n) => return format!("F{n}"),
            Key::Left => ("←", "Left"),
            Key::Up => ("↑", "Up"),
            Key::Right => ("→", "Right"),
            Key::Down => ("↓", "Down"),
            Key::PageUp => ("⇞", "PgUp"),
            Key::PageDown => ("⇟", "PgDn"),
            Key::Home => ("↖", "Home"),
            Key::End => ("↘", "End"),
            Key::Tab => ("⇥", "Tab"),
            Key::Enter => ("↩", "Enter"),
            Key::Escape => ("⎋", "Esc"),
            Key::Space => ("Space", "Space"),
            Key::Backspace => ("⌫", "Backspace"),
            Key::Delete => ("⌦", "Del"),
        };
        if platform == Platform::Windows { windows.into() } else { mac.into() }
    }
}

impl FromStr for Hotkey {
    type Err = Error;

    fn from_str(text: &str) -> Result<Self, Error> {
        let text = text.trim().to_lowercase();
        let mut parts: Vec<&str> = text.split('+').collect();
        let key = parts.pop().filter(|k| !k.is_empty()).ok_or(Error::Empty)?.parse()?;
        let mut modifiers = Modifiers::default();
        for part in parts {
            // Accept both "cmd" and "win" so configs stay portable between macOS and Windows.
            let slot = match part {
                "cmd" | "win" => &mut modifiers.meta,
                "ctrl" => &mut modifiers.ctrl,
                "alt" => &mut modifiers.alt,
                "shift" => &mut modifiers.shift,
                other => return Err(Error::Modifier(other.to_owned())),
            };
            if std::mem::replace(slot, true) {
                return Err(Error::Repeated(part.to_owned()));
            }
        }
        Ok(Hotkey { modifiers, key })
    }
}

impl fmt::Display for Hotkey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let m = self.modifiers;
        for (on, name) in [(m.meta, META), (m.ctrl, "ctrl"), (m.alt, "alt"), (m.shift, "shift")] {
            if on {
                write!(f, "{name}+")?;
            }
        }
        write!(f, "{}", self.key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Result<Hotkey, Error> {
        text.parse()
    }

    #[test]
    fn parses_modifiers_and_key() {
        let hotkey = parse(&format!("{META}+shift+4")).unwrap();
        assert_eq!(hotkey.modifiers, Modifiers { meta: true, shift: true, ..Modifiers::default() });
        assert_eq!(hotkey.key, Key::Char('4'));
    }

    #[test]
    fn accepts_both_cmd_and_win_for_cross_platform_configs() {
        let from_cmd = parse("cmd+shift+4").unwrap();
        let from_win = parse("win+shift+4").unwrap();
        assert_eq!(from_cmd, from_win);
        assert_eq!(from_cmd.to_string(), format!("{META}+shift+4"));
        assert_eq!(parse("cmd+win+4"), Err(Error::Repeated("win".into())));
    }

    #[test]
    fn parses_every_documented_key() {
        for name in ["a", "z", "0", "9", "f1", "f19", "`", "-", "=", "[", "]", "\\", ";", "'", ",", ".", "/"] {
            assert!(name.parse::<Key>().is_ok(), "{name}");
        }
        for (name, _) in NAMED {
            assert_eq!(name.parse::<Key>().unwrap().to_string(), name);
        }
    }

    #[test]
    fn takes_the_letters_of_other_latin_layouts() {
        for (name, label) in [("ö", "Ö"), ("é", "É"), ("ß", "ß"), ("ñ", "Ñ"), ("ø", "Ø")] {
            let hotkey = parse(&format!("ctrl+{name}")).unwrap();
            assert_eq!(hotkey.to_string(), format!("ctrl+{name}"));
            assert_eq!(hotkey.symbols(Platform::Macos), format!("⌃{label}"));
            assert_eq!(hotkey.symbols(Platform::Windows), format!("Ctrl+{label}"));
        }
        assert_eq!(parse("ctrl+Ö"), parse("ctrl+ö"));
        for name in ["ㅁ", "한", "ф", "α", "÷"] {
            assert!(name.parse::<Key>().is_err(), "{name}");
        }
    }

    #[test]
    fn round_trips_in_canonical_order() {
        let text = format!("shift+alt+ctrl+{META}+k");
        assert_eq!(parse(&text).unwrap().to_string(), format!("{META}+ctrl+alt+shift+k"));
        assert_eq!(parse("F5").unwrap().to_string(), "f5");
    }

    #[test]
    fn rejects_invalid_input() {
        assert_eq!(parse(""), Err(Error::Empty));
        assert_eq!(parse("ctrl+"), Err(Error::Empty));
        assert_eq!(parse("hyper+a"), Err(Error::Modifier("hyper".into())));
        assert_eq!(parse("ctrl+ctrl+a"), Err(Error::Repeated("ctrl".into())));
        assert_eq!(parse("ctrl+f20"), Err(Error::Key("f20".into())));
        assert_eq!(parse("ctrl+f0"), Err(Error::Key("f0".into())));
        assert_eq!(parse("ctrl+f01"), Err(Error::Key("f01".into())));
        assert_eq!(parse("ctrl+ab"), Err(Error::Key("ab".into())));
    }
}
