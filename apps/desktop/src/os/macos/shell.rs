use std::{
    io::{self, BufRead, BufReader},
    os::unix::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
    sync::{OnceLock, mpsc},
    thread,
    time::Duration,
};

const LIMIT: Duration = Duration::from_secs(5);
const MARK: &str = "__openstreamdeck_path__";

static LOGIN_PATH: OnceLock<Option<String>> = OnceLock::new();

/// The PATH of the user's terminal, which tools such as mise, nvm and Homebrew often set only for interactive shells.
/// An app started from Finder has none of it. Read once; a caller that arrives early waits for it.
pub fn login_path() -> Option<&'static str> {
    LOGIN_PATH.get_or_init(|| read_path(Path::new(&user_shell()), LIMIT)).as_deref()
}

pub fn command(command: &str) -> Command {
    run_in(&user_shell(), command, login_path())
}

fn user_shell() -> String {
    std::env::var("SHELL").ok().filter(|shell| !shell.is_empty()).unwrap_or_else(|| "/bin/zsh".into())
}

fn run_in(shell: &str, command: &str, path: Option<&str>) -> Command {
    let mut process = Command::new(shell);
    let mut script = command.to_owned();
    if let Some(path) = path {
        process.env("PATH", path);
        // The login files put the system folders back in front, so a shell that reads them gets the PATH after.
        if matches!(Path::new(shell).file_name().and_then(|name| name.to_str()), Some("zsh" | "bash" | "sh" | "ksh")) {
            script = format!("export PATH='{}'\n{command}", path.replace('\'', r"'\''"));
        }
    }
    process.args(["-l", "-c", &script]);
    process
}

fn read_path(shell: &Path, limit: Duration) -> Option<String> {
    let mut process = Command::new(shell);
    process
        .args(["-i", "-l", "-c", &format!("echo {MARK}; /usr/bin/printenv PATH; echo {MARK}")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // A session of its own keeps an interactive shell from taking over the terminal this may have been started in.
    unsafe {
        process.pre_exec(|| if libc::setsid() == -1 { Err(io::Error::last_os_error()) } else { Ok(()) });
    }
    let mut child = process.spawn().ok()?;
    let output = BufReader::new(child.stdout.take()?);
    let (found, path) = mpsc::channel();
    // Reading stops at the second mark, because something the shell left running may keep the pipe open.
    thread::spawn(move || {
        let mut lines = output.split(b'\n').map_while(Result::ok);
        if lines.any(|line| line == MARK.as_bytes()) {
            let path = lines.next().and_then(|line| String::from_utf8(line).ok());
            if lines.any(|line| line == MARK.as_bytes()) {
                let _ = found.send(path);
            }
        }
    });
    let path = path.recv_timeout(limit).ok().flatten().filter(|path| !path.is_empty());
    unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
    let _ = child.wait();
    path
}

#[cfg(test)]
mod tests {
    use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf, time::Instant};

    use super::*;

    fn script(folder: &Path, name: &str, body: &str) -> PathBuf {
        let path = folder.join(name);
        fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn reads_the_path_an_interactive_shell_sets() {
        let folder = tempfile::tempdir().unwrap();
        // Stands for a shell whose startup file prints a greeting, adds to PATH and leaves a process running.
        let shell = script(folder.path(), "shell", "echo hello\nsleep 30 &\nPATH=/from/rc:$PATH\neval \"$4\"");
        let path = read_path(&shell, LIMIT).unwrap();
        assert!(path.starts_with("/from/rc:"), "{path}");
    }

    #[test]
    fn gives_up_on_a_shell_that_does_not_answer() {
        let folder = tempfile::tempdir().unwrap();
        let shell = script(folder.path(), "shell", "sleep 30");
        let started = Instant::now();
        assert_eq!(read_path(&shell, Duration::from_millis(200)), None);
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn commands_find_tools_on_that_path() {
        let folder = tempfile::tempdir().unwrap();
        let tools = folder.path().join("o'brien tools");
        fs::create_dir(&tools).unwrap();
        script(&tools, "openstreamdeck-test-tool", "echo found");
        let path = format!("{}:/usr/bin:/bin", tools.display());
        let output = run_in("/bin/zsh", "openstreamdeck-test-tool", Some(&path)).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&output.stdout).lines().last(), Some("found"));
    }
}
