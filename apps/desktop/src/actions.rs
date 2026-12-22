use std::{
    process::{Command, Stdio},
    sync::Arc,
};

use crate::{
    config::{Action, Button, expand_home, is_url},
    i18n::Lang,
    keys::Hotkey,
    os::{Failure, Os},
};

const MAX_OUTPUT_BYTES: usize = 4096;

pub async fn run(os: Arc<dyn Os>, lang: Lang, button: &Button) -> Result<(), String> {
    run_inner(os, lang, button, false).await.map(drop)
}

pub async fn run_with_output(os: Arc<dyn Os>, lang: Lang, button: &Button) -> Result<Option<String>, String> {
    run_inner(os, lang, button, true).await
}

async fn run_inner(
    os: Arc<dyn Os>,
    lang: Lang,
    button: &Button,
    capture_output: bool,
) -> Result<Option<String>, String> {
    let failure = |failure: Failure| match failure {
        Failure::Permission => lang.needs_permission(os.platform()).to_owned(),
        Failure::Unsupported => lang.unsupported().to_owned(),
        Failure::Message(message) => message,
    };
    match button.action.as_ref() {
        None => Err(lang.no_action().to_owned()),
        Some(Action::Hotkey { keys }) => {
            let hotkey: Hotkey = keys.parse().map_err(|error: crate::keys::Error| error.to_string())?;
            os.hotkey(hotkey).map_err(failure)?;
            Ok(None)
        }
        Some(Action::Text { text }) => {
            os.text(text).map_err(failure)?;
            Ok(None)
        }
        Some(Action::Media { key }) => {
            os.media(*key).map_err(failure)?;
            Ok(None)
        }
        Some(Action::Open { target }) => {
            let target =
                if is_url(target) { target.clone() } else { expand_home(target).to_string_lossy().into_owned() };
            let os = os.clone();
            tokio::task::spawn_blocking(move || os.open(&target))
                .await
                .map_err(|_| lang.could_not_start().to_owned())?
                .map_err(failure)?;
            Ok(None)
        }
        Some(Action::MacosShortcut { name }) => {
            execute(os.shortcut(name).ok_or_else(|| failure(Failure::Unsupported))?, lang, capture_output).await
        }
        Some(Action::Shell { command, working_directory }) => {
            let mut shell = os.shell(command);
            let directory = working_directory.as_deref().map(expand_home).or_else(dirs::home_dir);
            if let Some(directory) = directory {
                shell.current_dir(directory);
            }
            execute(shell, lang, capture_output).await
        }
    }
}

async fn execute(command: Command, lang: Lang, capture_output: bool) -> Result<Option<String>, String> {
    let mut command = tokio::process::Command::from(command);
    command
        .stdin(Stdio::null())
        .stdout(if capture_output { Stdio::piped() } else { Stdio::null() })
        .stderr(Stdio::piped());
    let output = command.output().await.map_err(|_| lang.could_not_start().to_owned())?;
    if output.status.success() {
        if !capture_output {
            return Ok(None);
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let trimmed = stdout.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        return Ok(Some(truncate_utf8(trimmed, MAX_OUTPUT_BYTES)));
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    match stderr.lines().map(str::trim).rfind(|line| !line.is_empty()) {
        Some(line) => Err(line.to_owned()),
        None => Err(lang.exit_code(output.status.code().unwrap_or(-1))),
    }
}

fn truncate_utf8(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_owned();
    }
    let mut end = max_bytes;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}
