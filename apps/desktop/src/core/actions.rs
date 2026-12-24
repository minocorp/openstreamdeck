use std::{
    process::{Command, Stdio},
    sync::Arc,
    time::Duration,
};

use tokio::io::{AsyncRead, AsyncReadExt};

use crate::{
    core::{
        config::{Action, Button},
        fs::{expand_home, is_url},
        keys::Hotkey,
    },
    host::i18n::Lang,
    os::{Failure, Os},
};

const MAX_OUTPUT_BYTES: usize = 4096;
const MAX_STDERR_BYTES: usize = 16 * 1024;
const COMMAND_TIMEOUT: Duration = Duration::from_secs(30);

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
    let platform = os.platform();
    let failure = |failure: Failure| match failure {
        Failure::Permission => lang.needs_permission(platform).to_owned(),
        Failure::Unsupported => lang.unsupported().to_owned(),
        Failure::Message(message) => message,
    };
    match button.action.as_ref() {
        None => Err(lang.no_action().to_owned()),
        Some(Action::Hotkey { keys }) => {
            let hotkey: Hotkey = keys.parse().map_err(|error: crate::core::keys::Error| error.to_string())?;
            let os = os.clone();
            tokio::task::spawn_blocking(move || os.hotkey(hotkey))
                .await
                .map_err(|_| lang.could_not_start().to_owned())?
                .map_err(failure)?;
            Ok(None)
        }
        Some(Action::Text { text }) => {
            let text = text.clone();
            let os = os.clone();
            tokio::task::spawn_blocking(move || os.text(&text))
                .await
                .map_err(|_| lang.could_not_start().to_owned())?
                .map_err(failure)?;
            Ok(None)
        }
        Some(Action::Media { key }) => {
            let key = *key;
            let os = os.clone();
            tokio::task::spawn_blocking(move || os.media(key))
                .await
                .map_err(|_| lang.could_not_start().to_owned())?
                .map_err(failure)?;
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
            execute(
                os.shortcut(name).ok_or_else(|| failure(Failure::Unsupported))?,
                lang,
                capture_output,
                COMMAND_TIMEOUT,
            )
            .await
        }
        Some(Action::Shell { command, working_directory }) => {
            let mut shell = os.shell(command);
            let directory = working_directory.as_deref().map(expand_home).or_else(dirs::home_dir);
            if let Some(directory) = directory {
                shell.current_dir(directory);
            }
            execute(shell, lang, capture_output, COMMAND_TIMEOUT).await
        }
        Some(Action::MicMute | Action::Steps { .. } | Action::Wait { .. }) => Err(lang.unsupported().to_owned()),
    }
}

async fn execute(
    command: Command,
    lang: Lang,
    capture_output: bool,
    limit: Duration,
) -> Result<Option<String>, String> {
    let mut command = tokio::process::Command::from(command);
    command
        .stdin(Stdio::null())
        .stdout(if capture_output { Stdio::piped() } else { Stdio::null() })
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command.spawn().map_err(|_| lang.could_not_start().to_owned())?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let wait_all = async {
        let stdout_fut = async {
            match stdout {
                Some(reader) => read_head(reader, MAX_OUTPUT_BYTES + 1).await,
                None => Vec::new(),
            }
        };
        let stderr_fut = async {
            match stderr {
                Some(reader) => read_tail(reader, MAX_STDERR_BYTES).await,
                None => Vec::new(),
            }
        };
        let (status, stdout_bytes, stderr_bytes) = tokio::join!(child.wait(), stdout_fut, stderr_fut);
        (status, stdout_bytes, stderr_bytes)
    };

    let (status, stdout_bytes, stderr_bytes) = match tokio::time::timeout(limit, wait_all).await {
        Ok(outcome) => outcome,
        Err(_) => {
            let _ = child.kill().await;
            return Err(lang.timed_out().to_owned());
        }
    };
    let status = status.map_err(|_| lang.could_not_start().to_owned())?;
    if status.success() {
        if !capture_output {
            return Ok(None);
        }
        let stdout = String::from_utf8_lossy(&stdout_bytes);
        let trimmed = stdout.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }
        return Ok(Some(truncate_utf8(trimmed, MAX_OUTPUT_BYTES)));
    }
    let stderr = String::from_utf8_lossy(&stderr_bytes);
    match stderr.lines().map(str::trim).rfind(|line| !line.is_empty()) {
        Some(line) => Err(truncate_utf8(line, 512)),
        None => Err(lang.exit_code(status.code().unwrap_or(-1))),
    }
}

/// Reads at most `limit` bytes, then drains the pipe so the child never blocks on SIGPIPE/full buffer.
async fn read_head<R: AsyncRead + Unpin>(mut reader: R, limit: usize) -> Vec<u8> {
    let mut kept = Vec::new();
    let mut chunk = [0u8; 2048];
    while let Ok(n) = reader.read(&mut chunk).await {
        if n == 0 {
            break;
        }
        if kept.len() < limit {
            let take = (limit - kept.len()).min(n);
            kept.extend_from_slice(&chunk[..take]);
        }
    }
    kept
}

/// Keeps the last `limit` bytes of a stream so error lines at the end of stderr are preserved in bounded memory.
async fn read_tail<R: AsyncRead + Unpin>(mut reader: R, limit: usize) -> Vec<u8> {
    let mut kept = Vec::new();
    let mut chunk = [0u8; 2048];
    while let Ok(n) = reader.read(&mut chunk).await {
        if n == 0 {
            break;
        }
        if n >= limit {
            kept.clear();
            kept.extend_from_slice(&chunk[n - limit..n]);
        } else {
            let overflow = (kept.len() + n).saturating_sub(limit);
            if overflow > 0 {
                kept.drain(..overflow);
            }
            kept.extend_from_slice(&chunk[..n]);
        }
    }
    kept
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::os::Headless;

    fn shell_button(command: &str) -> Button {
        Button {
            id: "b".into(),
            slot: 0,
            title: String::new(),
            icon: None,
            background_color: None,
            action: Some(Action::Shell { command: command.into(), working_directory: None }),
            folder: None,
        }
    }

    #[test]
    fn truncates_on_utf8_char_boundaries() {
        assert_eq!(truncate_utf8("hello", 10), "hello");
        assert_eq!(truncate_utf8("안녕하세요", 7), "안녕…");
    }

    #[tokio::test]
    async fn bounds_large_shell_output() {
        let cmd = if cfg!(windows) { "Write-Output ('a' * 10000)" } else { "printf '%0.sa' $(seq 1 10000)" };
        let out = run_with_output(Arc::new(Headless), Lang::En, &shell_button(cmd)).await.unwrap().unwrap();
        assert!(out.ends_with('…'));
        assert!(out.len() <= MAX_OUTPUT_BYTES + '…'.len_utf8());
    }

    #[tokio::test]
    async fn times_out_hung_commands() {
        let cmd = if cfg!(windows) { "Start-Sleep -Seconds 5" } else { "sleep 5" };
        let shell = Headless.shell(cmd);
        let err = execute(shell, Lang::En, true, Duration::from_millis(100)).await.unwrap_err();
        assert_eq!(err, Lang::En.timed_out());
    }
}
