//! Portable / confined runtime gates for Hugging Face hub traffic and automatic model work.

use std::path::PathBuf;

fn env_truthy(name: &str) -> bool {
    matches!(
        std::env::var(name).ok().as_deref().map(str::trim),
        Some("1") | Some("true") | Some("TRUE") | Some("yes") | Some("YES")
    )
}

/// Portable builds and explicit opt-in both refuse Hugging Face hub HTTP.
pub fn huggingface_hub_disabled() -> bool {
    env_truthy("MAGNITUDE_PORTABLE") || env_truthy("MAGNITUDE_DISABLE_HF_HUB")
}

/// Assessment, enrichment, measurement-driven prep, and download resume stay idle until requested.
pub fn manual_model_work() -> bool {
    env_truthy("MAGNITUDE_MANUAL_MODEL_WORK") || env_truthy("MAGNITUDE_PORTABLE")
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
