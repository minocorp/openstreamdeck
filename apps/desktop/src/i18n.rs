use crate::os::Platform;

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

    pub fn button_not_found(self) -> &'static str {
        self.pick("Button not found", "버튼을 찾을 수 없음")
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

    pub fn quit(self) -> &'static str {
        self.pick("Quit OpenStreamDeck", "OpenStreamDeck 종료")
    }
}
