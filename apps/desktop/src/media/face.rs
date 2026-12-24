use std::path::Path;

use crate::{
    core::{
        config::{Action, Button, Color, Icon, MediaKey},
        fs::{is_app_id, is_url},
        keys::Hotkey,
    },
    host::i18n::Lang,
    os::Platform,
};

const TITLE_LENGTH: usize = 24;
const MUTED: Color = Color(0xC35047);

/// What a key shows. A key with neither a title nor an icon of its own shows what its action does.
#[derive(Clone, Debug, PartialEq)]
pub struct Face {
    pub title: String,
    pub icon: Option<Icon>,
    pub background_color: Option<Color>,
}

impl Face {
    pub fn of(button: &Button, lang: Lang, platform: Platform, mic_muted: bool) -> Face {
        let muted = mic_muted && button.action == Some(Action::MicMute);
        let (title, icon) = if button.title.is_empty() && button.icon.is_none() {
            match (&button.action, &button.folder) {
                (Some(action), _) => describe(action, lang, platform, muted),
                (None, Some(_)) => (lang.folder().to_owned(), None),
                (None, None) => (String::new(), None),
            }
        } else {
            (button.title.clone(), button.icon.clone())
        };
        Face { title, icon, background_color: if muted { Some(MUTED) } else { button.background_color } }
    }
}

fn describe(action: &Action, lang: Lang, platform: Platform, muted: bool) -> (String, Option<Icon>) {
    match action {
        Action::Hotkey { keys } => (keys.parse::<Hotkey>().map_or(String::new(), |keys| keys.symbols(platform)), None),
        Action::Open { target } if target.is_empty() => (lang.open().to_owned(), builtin("arrow-square-out")),
        Action::Open { target } if is_url(target) => (site(target), builtin("globe")),
        // An id says nothing to a person; the app's own icon does.
        Action::Open { target } if is_app_id(target) => (lang.open().to_owned(), Some(Icon::AppIcon)),
        Action::Open { target } => {
            let path = target.trim_end_matches(['/', '\\']);
            let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
            match Path::new(name).extension().and_then(|extension| extension.to_str()) {
                Some("app" | "exe" | "lnk") => (name[..name.len() - 4].to_owned(), Some(Icon::AppIcon)),
                _ => (clip(name), builtin("file")),
            }
        }
        Action::Text { text } => (or(clip(text), lang.type_text()), builtin("text-t")),
        Action::Media { key } => (lang.media(*key).to_owned(), builtin(media_icon(*key))),
        Action::MacosShortcut { name } => (or(clip(name), lang.shortcut()), builtin("lightning")),
        Action::Shell { command, .. } => (or(clip(command), lang.shell()), builtin("terminal-window")),
        Action::MicMute if muted => (lang.mic_off().to_owned(), builtin("microphone-slash")),
        Action::MicMute => (lang.mic_on().to_owned(), builtin("microphone")),
        Action::Steps { steps } => (lang.steps(steps.len()), builtin("list-numbers")),
        Action::Wait { .. } => (String::new(), None),
    }
}

fn builtin(name: &str) -> Option<Icon> {
    Some(Icon::Builtin { name: name.to_owned() })
}

fn media_icon(key: MediaKey) -> &'static str {
    match key {
        MediaKey::PlayPause => "play-pause",
        MediaKey::NextTrack => "skip-forward",
        MediaKey::PreviousTrack => "skip-back",
        MediaKey::VolumeUp => "speaker-high",
        MediaKey::VolumeDown => "speaker-low",
        MediaKey::Mute => "speaker-slash",
    }
}

fn or(text: String, fallback: &str) -> String {
    if text.is_empty() { fallback.to_owned() } else { text }
}

/// The host of a web address, or the scheme of a link that has none, such as `mailto`.
fn site(url: &str) -> String {
    let (scheme, rest) = url.split_once(':').unwrap_or((url, ""));
    let host = rest.trim_start_matches('/').split(['/', '?', '#']).next().unwrap_or_default();
    let host = host.rsplit('@').next().unwrap_or_default();
    clip(if host.is_empty() || !rest.starts_with("//") { scheme } else { host.trim_start_matches("www.") })
}

fn clip(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or_default().trim_end();
    if line.chars().count() <= TITLE_LENGTH {
        return line.to_owned();
    }
    let kept: String = line.chars().take(TITLE_LENGTH - 1).collect();
    format!("{}…", kept.trim_end())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(action: Action) -> Face {
        Face::of(&key(action), Lang::En, Platform::Macos, false)
    }

    fn key(action: Action) -> Button {
        Button {
            id: "key".into(),
            slot: 0,
            title: String::new(),
            icon: None,
            background_color: None,
            action: Some(action),
            folder: None,
        }
    }

    #[test]
    fn a_key_left_alone_shows_what_it_does() {
        let shown = |action| {
            let face = face(action);
            let icon = match face.icon {
                Some(Icon::Builtin { name }) => name,
                Some(Icon::AppIcon) => "its app".into(),
                _ => String::new(),
            };
            (face.title, icon)
        };
        let open = |target: &str| Action::Open { target: target.into() };
        let expected = |title: &str, icon: &str| (title.to_owned(), icon.to_owned());
        assert_eq!(shown(Action::Hotkey { keys: "cmd+shift+4".into() }), expected("⇧⌘4", ""));
        assert_eq!(shown(open("https://www.github.com/minocorp?tab=x")), expected("github.com", "globe"));
        assert_eq!(shown(open("mailto:someone@example.com")), expected("mailto", "globe"));
        assert_eq!(shown(open("/Applications/Safari.app")), expected("Safari", "its app"));
        assert_eq!(shown(open("C:\\Tools\\Notes.txt")), expected("Notes.txt", "file"));
        assert_eq!(
            shown(open("shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")),
            expected("Open", "its app")
        );
        assert_eq!(shown(open("shell:appsfolder\\{1AC14E77}\\notepad.exe")), expected("Open", "its app"));
        assert_eq!(shown(Action::Media { key: MediaKey::Mute }), expected("Mute", "speaker-slash"));
        assert_eq!(
            shown(Action::Shell { command: "npm run deploy -- --production\necho".into(), working_directory: None }),
            expected("npm run deploy -- --pro…", "terminal-window")
        );
        assert_eq!(shown(Action::Text { text: "  ".into() }), expected("Type Text", "text-t"));
    }

    #[test]
    fn a_title_or_an_icon_of_its_own_is_kept_as_it_is() {
        let mut titled = key(Action::Media { key: MediaKey::Mute });
        titled.title = "Quiet".into();
        let face = Face::of(&titled, Lang::En, Platform::Macos, false);
        assert_eq!((face.title.as_str(), face.icon), ("Quiet", None));
    }

    #[test]
    fn a_microphone_key_turns_red_while_muted() {
        let muted = Face::of(&key(Action::MicMute), Lang::En, Platform::Macos, true);
        assert_eq!(muted.icon, builtin("microphone-slash"));
        assert_eq!(muted.background_color, Some(MUTED));
        assert_eq!(face(Action::MicMute).background_color, None);
    }
}
