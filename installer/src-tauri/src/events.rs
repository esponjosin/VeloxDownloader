use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::logging;

#[derive(Debug, Clone, Serialize)]
pub struct ProgressPayload {
    pub phase: String,
    pub percent: u32,
    pub bytes_done: u64,
    pub bytes_total: u64,
}

#[derive(Clone)]
pub struct Reporter {
    app: Option<AppHandle>,
}

impl Reporter {
    pub fn new(app: Option<AppHandle>) -> Self {
        Self { app }
    }

    pub fn log<S: Into<String>>(&self, message: S) {
        let message = message.into();
        logging::write_line(&message);
        if let Some(app) = &self.app {
            let _ = app.emit("log", message);
        } else {
            eprintln!("{}", message);
        }
    }

    pub fn progress(&self, phase: &str, percent: u32, bytes_done: u64, bytes_total: u64) {
        let payload = ProgressPayload {
            phase: phase.to_string(),
            percent: percent.min(100),
            bytes_done,
            bytes_total,
        };
        if let Some(app) = &self.app {
            let _ = app.emit("progress", payload);
        }
    }
}
