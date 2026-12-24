use crate::{core::config::MediaKey, os::Platform};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    En,
    Ko,
}

impl Lang {
    pub fn system() -> Lang {
        match sys_locale::get_locale() {
            Some(locale) if locale.starts_with("ko") => Lang::Ko,
            _ => Lang::En,
        }
    }

    fn pick(self, en: &'static str, ko: &'static str) -> &'static str {
        match self {
            Lang::En => en,
            Lang::Ko => ko,
        }
    }

    pub fn default_profile(self) -> &'static str {
        self.pick("Default", "기본")
    }

    pub fn folder(self) -> &'static str {
        self.pick("Folder", "폴더")
    }

    pub fn open(self) -> &'static str {
        self.pick("Open", "열기")
    }

    pub fn type_text(self) -> &'static str {
        self.pick("Type Text", "텍스트 입력")
    }

    pub fn shortcut(self) -> &'static str {
        self.pick("Shortcut", "단축어")
    }

    pub fn shell(self) -> &'static str {
        self.pick("Command", "명령")
    }

    pub fn mic_on(self) -> &'static str {
        self.pick("Mic On", "마이크 켜짐")
    }

    pub fn mic_off(self) -> &'static str {
        self.pick("Mic Off", "마이크 꺼짐")
    }

    pub fn steps(self, count: usize) -> String {
        match (self, count) {
            (Lang::En, 1) => "1 Step".into(),
            (Lang::En, _) => format!("{count} Steps"),
            (Lang::Ko, _) => format!("동작 {count}개"),
        }
    }

    pub fn media(self, key: MediaKey) -> &'static str {
        match key {
            MediaKey::PlayPause => self.pick("Play/Pause", "재생/일시정지"),
            MediaKey::NextTrack => self.pick("Next Track", "다음 곡"),
            MediaKey::PreviousTrack => self.pick("Previous Track", "이전 곡"),
            MediaKey::VolumeUp => self.pick("Volume Up", "볼륨 높이기"),
            MediaKey::VolumeDown => self.pick("Volume Down", "볼륨 낮추기"),
            MediaKey::Mute => self.pick("Mute", "음소거"),
        }
    }

    pub fn button_not_found(self) -> &'static str {
        self.pick("Button not found", "키를 찾을 수 없음")
    }

    pub fn no_action(self) -> &'static str {
        self.pick("No action set", "동작이 없음")
    }

    pub fn needs_permission(self, platform: Platform) -> &'static str {
        match platform {
            Platform::Macos => self.pick("Allow key input on the Mac", "맥에서 키 입력을 허용해야 함"),
            Platform::Windows => {
                self.pick("Can’t send input to an administrator window", "관리자 권한 앱에는 입력을 보낼 수 없음")
            }
        }
    }

    pub fn unsupported(self) -> &'static str {
        self.pick("Not supported on this computer", "이 컴퓨터에서는 쓸 수 없음")
    }

    pub fn exit_code(self, code: i32) -> String {
        match self {
            Lang::En => format!("Exited with {code}"),
            Lang::Ko => format!("종료 코드 {code}"),
        }
    }

    pub fn could_not_start(self) -> &'static str {
        self.pick("Could not start", "실행하지 못함")
    }

    pub fn no_microphone(self) -> &'static str {
        self.pick("No microphone", "마이크가 없음")
    }

    pub fn step_failed(self, step: usize, message: &str) -> String {
        match self {
            Lang::En => format!("Step {step}: {message}"),
            Lang::Ko => format!("{step}번째 동작: {message}"),
        }
    }

    pub fn could_not_open(self) -> &'static str {
        self.pick("Could not open item", "항목을 열지 못함")
    }

    pub fn phones_connected(self, count: usize) -> String {
        match (self, count) {
            (Lang::En, 0) => "No phones connected".into(),
            (Lang::En, 1) => "1 phone connected".into(),
            (Lang::En, n) => format!("{n} phones connected"),
            (Lang::Ko, 0) => "연결된 폰 없음".into(),
            (Lang::Ko, n) => format!("폰 {n}대 연결됨"),
        }
    }

    pub fn port_in_use(self, port: u16) -> String {
        match self {
            Lang::En => format!("Port {port} is used by another app"),
            Lang::Ko => format!("포트 {port}를 다른 프로그램이 쓰고 있음"),
        }
    }

    pub fn open_editor(self) -> &'static str {
        self.pick("Open Editor", "편집기 열기")
    }

    pub fn connect_phone(self) -> &'static str {
        self.pick("Connect Phone…", "폰 연결…")
    }

    pub fn allow_key_input(self) -> &'static str {
        self.pick("Allow Key Input…", "단축키를 보내려면 권한이 필요해요…")
    }

    pub fn open_at_login(self) -> &'static str {
        self.pick("Open at Login", "로그인 시 열기")
    }

    pub fn check_for_updates(self) -> &'static str {
        self.pick("Check for Updates…", "업데이트 확인…")
    }

    pub fn install_update(self, version: &str) -> String {
        match self {
            Lang::En => format!("Update to {version}…"),
            Lang::Ko => format!("{version} 업데이트 설치…"),
        }
    }

    pub fn update_up_to_date(self, version: &str) -> String {
        match self {
            Lang::En => format!("OpenStreamDeck {version} is up to date."),
            Lang::Ko => format!("OpenStreamDeck {version}은(는) 최신 버전입니다."),
        }
    }

    pub fn update_available_prompt(self, remote: &str, current: &str) -> String {
        match self {
            Lang::En => format!(
                "OpenStreamDeck {remote} is available (you have {current}).\n\nDownload and install it now? OpenStreamDeck will restart."
            ),
            Lang::Ko => format!(
                "OpenStreamDeck {remote} 버전을 사용할 수 있습니다 (현재 {current}).\n\n지금 다운로드해 설치할까요? 설치 후 앱이 다시 시작됩니다."
            ),
        }
    }

    pub fn update_failed(self, detail: &str) -> String {
        match self {
            Lang::En => format!("Could not complete the update.\n\n{detail}"),
            Lang::Ko => format!("업데이트를 완료하지 못했습니다.\n\n{detail}"),
        }
    }

    pub fn update_not_installed(self, wanted: &str, current: &str) -> String {
        match self {
            Lang::En => format!(
                "OpenStreamDeck {wanted} could not be installed, so this is still {current}.\n\nOpen the download page?"
            ),
            Lang::Ko => format!(
                "OpenStreamDeck {wanted} 버전을 설치하지 못해 {current} 버전을 계속 사용합니다.\n\n다운로드 페이지를 열까요?"
            ),
        }
    }

    pub fn licenses(self) -> &'static str {
        self.pick("Open Source Licenses", "오픈소스 라이선스")
    }

    pub fn quit(self) -> &'static str {
        self.pick("Quit OpenStreamDeck", "OpenStreamDeck 종료")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_localized_messages() {
        assert_eq!(Lang::En.phones_connected(0), "No phones connected");
        assert_eq!(Lang::En.phones_connected(1), "1 phone connected");
        assert_eq!(Lang::En.phones_connected(2), "2 phones connected");
        assert_eq!(Lang::Ko.phones_connected(0), "연결된 폰 없음");
        assert_eq!(Lang::Ko.phones_connected(2), "폰 2대 연결됨");
        assert!(Lang::Ko.update_up_to_date("0.3.0").contains("0.3.0"));
        assert!(Lang::En.update_available_prompt("0.4.0", "0.3.0").contains("0.4.0"));
    }
}
