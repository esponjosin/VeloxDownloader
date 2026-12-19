use std::fs::{OpenOptions, create_dir_all};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

static LOG_FILE: OnceLock<PathBuf> = OnceLock::new();
static LOG_BUFFER: Mutex<Vec<String>> = Mutex::new(Vec::new());
const MAX_BUFFER: usize = 1000;

pub fn init(path: &Path) {
    let _ = create_dir_all(path.parent().unwrap_or_else(|| Path::new(".")));
    let _ = LOG_FILE.set(path.to_path_buf());
    write_line(&format!("--- Velox Setup started ({}) ---", chrono::Local::now().to_rfc3339()));
}

pub fn write_line(line: impl AsRef<str>) {
    let line = format!("[{}] {}", chrono::Local::now().format("%H:%M:%S"), line.as_ref());
    {
        let mut buffer = LOG_BUFFER.lock().unwrap();
        if buffer.len() >= MAX_BUFFER {
            buffer.remove(0);
        }
        buffer.push(line.clone());
    }
    if let Some(path) = LOG_FILE.get() {
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{}", line);
        }
    }
}

pub fn get_logs() -> Vec<String> {
    LOG_BUFFER.lock().unwrap().clone()
}
