//! A log file in the data folder, the only record an app started from the Dock or the Start menu leaves.

use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    panic,
    path::{Path, PathBuf},
    sync::Mutex,
};

use tracing_subscriber::fmt::writer::MakeWriterExt;

const NAME: &str = "openstreamdeck.log";
/// A full log becomes the previous one, so the two together stay under twice this.
const LIMIT: u64 = 512 * 1024;

pub fn init(folder: &Path) {
    let builder = tracing_subscriber::fmt().with_ansi(false);
    match LogFile::open(folder.join(NAME), LIMIT) {
        Ok(file) => builder.with_writer(Mutex::new(file).and(io::stdout)).init(),
        Err(error) => {
            builder.init();
            tracing::warn!("no log file: {error}");
        }
    }
    let report = panic::take_hook();
    panic::set_hook(Box::new(move |panic| {
        // Where it happened and not what it said, which can quote what the user typed.
        if let Some(location) = panic.location() {
            tracing::error!("panicked at {location}");
        }
        report(panic);
    }));
}

struct LogFile {
    path: PathBuf,
    file: File,
    size: u64,
    limit: u64,
}

impl LogFile {
    fn open(path: PathBuf, limit: u64) -> io::Result<LogFile> {
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder)?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let size = file.metadata()?.len();
        Ok(LogFile { path, file, size, limit })
    }
}

impl Write for LogFile {
    fn write(&mut self, line: &[u8]) -> io::Result<usize> {
        if self.size > 0 && self.size + line.len() as u64 > self.limit {
            fs::rename(&self.path, self.path.with_extension("old.log"))?;
            self.file = OpenOptions::new().create(true).append(true).open(&self.path)?;
            self.size = 0;
        }
        self.file.write_all(line)?;
        self.size += line.len() as u64;
        Ok(line.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_at_most_two_files_of_the_limit() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(NAME);
        for round in ["a", "b", "c"] {
            let mut log = LogFile::open(path.clone(), 100).unwrap();
            for _ in 0..7 {
                log.write_all(round.repeat(30).as_bytes()).unwrap();
            }
        }
        let files: Vec<u64> =
            fs::read_dir(folder.path()).unwrap().map(|f| f.unwrap().metadata().unwrap().len()).collect();
        assert_eq!(files.len(), 2);
        assert!(files.iter().all(|&size| size <= 100), "{files:?}");
        assert!(fs::read_to_string(&path).unwrap().ends_with("ccc"));
    }
}
