use std::{
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};

use tokio::{
    io::{AsyncRead, AsyncReadExt},
    task::JoinHandle,
};

use crate::{
    core::{
        config::Action,
        fs::{expand_home, is_url},
        keys::Hotkey,
    },
    host::i18n::Lang,
    os::{Failure, Os},
};

const MAX_OUTPUT_BYTES: usize = 4096;
const MAX_STDERR_BYTES: usize = 16 * 1024;
/// How long a command that has ended is given to hand over what it wrote.
const PIPE_GRACE: Duration = Duration::from_millis(200);

/// Carries out a key's action and returns what its commands printed, if asked to.
pub async fn run(
    os: Arc<dyn Os>,
    lang: Lang,
    action: Option<&Action>,
    capture_output: bool,
) -> Result<Option<String>, String> {
    match action {
        None => Err(lang.no_action().to_owned()),
        Some(Action::Steps { steps }) => {
            let mut printed = Vec::new();
            for (index, step) in steps.iter().enumerate() {
                let output = perform(os.clone(), lang, step, capture_output)
                    .await
                    .map_err(|message| lang.step_failed(index + 1, &message))?;
                printed.extend(output);
            }
            Ok((!printed.is_empty()).then(|| truncate_utf8(&printed.join("\n"), MAX_OUTPUT_BYTES)))
        }
        Some(action) => perform(os, lang, action, capture_output).await,
    }
}

/// One action that is not a sequence of others.
async fn perform(os: Arc<dyn Os>, lang: Lang, action: &Action, capture_output: bool) -> Result<Option<String>, String> {
    let platform = os.platform();
    let message = move |failure: Failure| match failure {
        Failure::Permission => lang.needs_permission(platform).to_owned(),
        Failure::Unsupported => lang.unsupported().to_owned(),
        Failure::Message(message) => message,
    };
    let done = match action {
        Action::Hotkey { keys } => {
            let hotkey: Hotkey = keys.parse().map_err(|error: crate::core::keys::Error| error.to_string())?;
            blocking(lang, move || os.hotkey(hotkey)).await?
        }
        Action::Text { text } => {
            let text = text.clone();
            blocking(lang, move || os.text(&text)).await?
        }
        Action::Media { key } => {
            let key = *key;
            blocking(lang, move || os.media(key)).await?
        }
        Action::Open { target } => {
            let target =
                if is_url(target) { target.clone() } else { expand_home(target).to_string_lossy().into_owned() };
            blocking(lang, move || os.open(&target)).await?
        }
        Action::MicMute => {
            let muted = blocking(lang, {
                let os = os.clone();
                move || os.mic_muted()
            })
            .await?
            .ok_or_else(|| lang.no_microphone().to_owned())?;
            blocking(lang, move || os.set_mic_muted(!muted)).await?
        }
        Action::Wait { milliseconds } => {
            tokio::time::sleep(Duration::from_millis((*milliseconds).into())).await;
            Ok(())
        }
        Action::MacosShortcut { name } => {
            let command = os.shortcut(name).ok_or_else(|| message(Failure::Unsupported))?;
            return execute(command, lang, capture_output).await;
        }
        Action::Shell { command, working_directory } => {
            let mut shell = os.shell(command);
            if let Some(directory) = working_directory.as_deref().map(expand_home).or_else(dirs::home_dir) {
                shell.current_dir(directory);
            }
            return execute(shell, lang, capture_output).await;
        }
        // A config cannot nest steps.
        Action::Steps { .. } => Err(Failure::Unsupported),
    };
    done.map(|()| None).map_err(message)
}

async fn blocking<T: Send + 'static>(lang: Lang, work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(work).await.map_err(|_| lang.could_not_start().to_owned())
}

/// Runs a command until it exits, however long that takes. What it leaves running in the background keeps running.
async fn execute(command: Command, lang: Lang, capture_output: bool) -> Result<Option<String>, String> {
    let mut command = tokio::process::Command::from(command);
    command
        .stdin(Stdio::null())
        .stdout(if capture_output { Stdio::piped() } else { Stdio::null() })
        .stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|_| lang.could_not_start().to_owned())?;
    let stdout = child.stdout.take().map(|pipe| Output::read(pipe, keep_head));
    let stderr = child.stderr.take().map(|pipe| Output::read(pipe, keep_tail));
    let status = child.wait().await.map_err(|_| lang.could_not_start().to_owned())?;
    let deadline = tokio::time::Instant::now() + PIPE_GRACE;
    let stdout = Output::take(stdout, deadline).await;
    let stderr = Output::take(stderr, deadline).await;

    if status.success() {
        let stdout = String::from_utf8_lossy(&stdout);
        let trimmed = stdout.trim();
        return Ok((!trimmed.is_empty()).then(|| truncate_utf8(trimmed, MAX_OUTPUT_BYTES)));
    }
    let stderr = String::from_utf8_lossy(&stderr);
    match stderr.lines().map(str::trim).rfind(|line| !line.is_empty()) {
        Some(line) => Err(truncate_utf8(line, 512)),
        None => Err(lang.exit_code(status.code().unwrap_or(-1))),
    }
}

/// A pipe of a command, read to its end even after the command's result is in: closing it would kill whatever still
/// writes to it.
struct Output {
    kept: Arc<Mutex<Vec<u8>>>,
    ended: JoinHandle<()>,
}

impl Output {
    fn read(mut pipe: impl AsyncRead + Send + Unpin + 'static, keep: fn(&mut Vec<u8>, &[u8])) -> Output {
        let kept = Arc::new(Mutex::new(Vec::new()));
        let ended = tokio::spawn({
            let kept = kept.clone();
            async move {
                let mut chunk = [0u8; 2048];
                while let Ok(length @ 1..) = pipe.read(&mut chunk).await {
                    keep(&mut kept.lock().unwrap_or_else(|poisoned| poisoned.into_inner()), &chunk[..length]);
                }
            }
        });
        Output { kept, ended }
    }

    /// What has been read by the time the pipe closes, or by `deadline`.
    async fn take(output: Option<Output>, deadline: tokio::time::Instant) -> Vec<u8> {
        let Some(output) = output else {
            return Vec::new();
        };
        let _ = tokio::time::timeout_at(deadline, output.ended).await;
        std::mem::take(&mut *output.kept.lock().unwrap_or_else(|poisoned| poisoned.into_inner()))
    }
}

/// Keeps the beginning of a stream, one byte past what is shown so that truncation can tell.
fn keep_head(kept: &mut Vec<u8>, chunk: &[u8]) {
    let room = (MAX_OUTPUT_BYTES + 1).saturating_sub(kept.len());
    kept.extend_from_slice(&chunk[..room.min(chunk.len())]);
}

/// Keeps the end of a stream, where the error is.
fn keep_tail(kept: &mut Vec<u8>, chunk: &[u8]) {
    kept.extend_from_slice(chunk);
    kept.drain(..kept.len().saturating_sub(MAX_STDERR_BYTES));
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

    async fn run_shell(command: &str) -> Result<Option<String>, String> {
        let action = Action::Shell { command: command.into(), working_directory: None };
        run(Arc::new(Headless), Lang::En, Some(&action), true).await
    }

    #[test]
    fn truncates_on_utf8_char_boundaries() {
        assert_eq!(truncate_utf8("hello", 10), "hello");
        assert_eq!(truncate_utf8("안녕하세요", 7), "안녕…");
    }

    #[tokio::test]
    async fn bounds_large_shell_output() {
        let command = if cfg!(windows) { "Write-Output ('a' * 10000)" } else { "printf '%0.sa' $(seq 1 10000)" };
        let out = run_shell(command).await.unwrap().unwrap();
        assert!(out.ends_with('…'));
        assert!(out.len() <= MAX_OUTPUT_BYTES + '…'.len_utf8());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn finishes_when_the_shell_does_and_leaves_its_background_processes_alone() {
        let directory = tempfile::tempdir().unwrap();
        let marker = directory.path().join("survived");
        // The background process writes to the pipe the result came from after the result is in.
        let command = format!("(sleep 1; echo late >&2; touch '{}') & echo started", marker.display());
        let started = std::time::Instant::now();
        assert_eq!(run_shell(&command).await, Ok(Some("started".into())));
        assert!(started.elapsed() < Duration::from_millis(900), "{:?}", started.elapsed());
        for _ in 0..100 {
            if marker.exists() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the background process did not survive");
    }
}
