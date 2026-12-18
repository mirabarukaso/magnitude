//! Portable / confined runtime gates for Hugging Face hub traffic and automatic model work.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

fn env_truthy(name: &str) -> bool {
    matches!(
        std::env::var(name).ok().as_deref().map(str::trim),
        Some("1") | Some("true") | Some("TRUE") | Some("yes") | Some("YES")
    )
}

/// True when this process is a portable / relocatable install (`MAGNITUDE_HOME` or explicit flag).
/// Mirrors ACN / daemon-management `isPortableRuntime` / `isMagnitudePortable`.
pub fn is_portable() -> bool {
    env_truthy("MAGNITUDE_PORTABLE")
        || std::env::var("MAGNITUDE_HOME")
            .ok()
            .map(|value| !value.trim().is_empty())
            .unwrap_or(false)
}

/// Portable builds and explicit opt-in both refuse Hugging Face hub HTTP.
/// No carve-outs: portable must never dial Hub during compile or serve.
pub fn huggingface_hub_disabled() -> bool {
    is_portable() || env_truthy("MAGNITUDE_DISABLE_HF_HUB")
}

/// Assessment, enrichment, measurement-driven prep, and download resume stay idle until requested.
pub fn manual_model_work() -> bool {
    env_truthy("MAGNITUDE_MANUAL_MODEL_WORK") || is_portable()
}

/// Flag file written by `magnitude models assess` under the data directory.
pub fn run_model_work_flag() -> Option<PathBuf> {
    let data = std::env::var("MAGNITUDE_DATA_DIR")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())?;
    Some(PathBuf::from(data).join("run-model-work"))
}

pub fn run_model_work_requested() -> bool {
    run_model_work_flag()
        .map(|path| path.is_file())
        .unwrap_or(false)
}

/// Concise progress lines for the portable serve console (`[magnitude] …`).
pub fn console_enabled() -> bool {
    is_portable() || env_truthy("MAGNITUDE_CONSOLE")
}

/// One console line for operators. Always uses the `[magnitude]` prefix so ACN can echo only these.
pub fn console(message: impl AsRef<str>) {
    if console_enabled() {
        eprintln!("[magnitude] {}", message.as_ref());
    }
}

struct ProgressGate {
    last_at: Instant,
    last_key: String,
}

static PROGRESS: Mutex<Option<ProgressGate>> = Mutex::new(None);

/// Progress that may fire often (load fraction, prefill). Skips duplicates within `min_interval`
/// unless `key` changed (new stage / new request).
pub fn console_progress(key: impl AsRef<str>, message: impl AsRef<str>, min_interval: Duration) {
    if !console_enabled() {
        return;
    }
    let key = key.as_ref();
    let message = message.as_ref();
    let Ok(mut guard) = PROGRESS.lock() else {
        eprintln!("[magnitude] {message}");
        return;
    };
    let now = Instant::now();
    let emit = match guard.as_ref() {
        None => true,
        Some(previous) => previous.last_key != key || now.duration_since(previous.last_at) >= min_interval,
    };
    if !emit {
        return;
    }
    *guard = Some(ProgressGate {
        last_at: now,
        last_key: key.to_owned(),
    });
    eprintln!("[magnitude] {message}");
}
