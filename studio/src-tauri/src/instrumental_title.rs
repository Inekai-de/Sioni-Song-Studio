use crate::{
    engine::progress::Progress,
    error::{message, Error, Result},
    instrumental_name, titles,
    verification::{ModelVerifier, Verification},
};
use serde_json::Value;
use std::{
    ffi::{c_char, c_void, CStr, CString},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tokio_util::sync::CancellationToken;

struct Limit {
    cancel: CancellationToken,
    start: Instant,
}
extern "C" fn stop(context: *mut c_void) -> bool {
    let c = unsafe { &*(context as *const Limit) };
    c.cancel.is_cancelled() || c.start.elapsed() > Duration::from_secs(30)
}
fn model_title(
    module: PathBuf,
    weights: PathBuf,
    prompt: String,
    seed: u32,
    cancel: CancellationToken,
) -> Result<String> {
    let model = CString::new(weights.to_string_lossy().as_bytes())
        .map_err(|_| message("Ungültiger Modellpfad."))?;
    let input = CString::new(prompt).map_err(|_| message("Ungültige Beschreibung."))?;
    let limit = Limit {
        cancel,
        start: Instant::now(),
    };
    let mut buffer = [0 as c_char; 512];
    // Load only the packaged titler. Its CPU backend is statically linked.
    let dll = unsafe { libloading::Library::new(module) }.map_err(|e| message(e.to_string()))?;
    type Generate = unsafe extern "C" fn(
        *const c_char,
        *const c_char,
        u32,
        extern "C" fn(*mut c_void) -> bool,
        *mut c_void,
        *mut c_char,
        usize,
    ) -> i32;
    let run = unsafe { dll.get::<Generate>(b"SioniInstrumentalTitle\0") }
        .map_err(|e| message(e.to_string()))?;
    let status = unsafe {
        run(
            model.as_ptr(),
            input.as_ptr(),
            seed,
            stop,
            (&limit as *const Limit).cast_mut().cast(),
            buffer.as_mut_ptr(),
            buffer.len(),
        )
    };
    if limit.cancel.is_cancelled() {
        return Err(Error::Cancelled);
    }
    if status != 0 {
        return Err(message("Titel konnte nicht erzeugt werden."));
    }
    let raw = unsafe { CStr::from_ptr(buffer.as_ptr()) }
        .to_str()
        .map_err(|_| message("Ungültige Titelantwort."))?;
    let trimmed = raw.trim_matches(|c: char| c.is_whitespace() || matches!(c, '*' | '_' | '#'));
    let name = titles::clean(trimmed)?;
    // A small text model can repeat tempo, production notes or Markdown labels.
    let words: Vec<_> = name.split_whitespace().collect();
    if words.len() > 8
        || name.len() > 128
        || name.contains(['*', '|', '\n'])
        || words.iter().any(|w| {
            matches!(
                w.trim_matches(|c: char| !c.is_alphabetic())
                    .to_lowercase()
                    .as_str(),
                "bpm" | "instrumentalstück" | "khz" | "lyrics" | "beschreibung" | "prompt"
            )
        })
    {
        return Err(message("Technische Angaben statt Songtitel."));
    }
    Ok(name)
}
pub(super) async fn generate(
    resources: &Path,
    root: &Path,
    models: &Path,
    params: &Value,
    cancel: &CancellationToken,
    progress: impl Fn(Progress),
) -> Result<(String, &'static str)> {
    let prompt = params["prompt"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| params["caption"].as_str())
        .unwrap_or("");
    if let Some(title) = instrumental_name::explicit(prompt) {
        return Ok((title, "prompt"));
    }
    let lang =
        instrumental_name::language(prompt, params["title_language"].as_str().unwrap_or("en"));
    let model = titles::manifest().model;
    let weights = models.join(&model.file);
    if weights.is_file() {
        let mut verifier = ModelVerifier::open(root);
        let valid = verifier
            .verify(&weights, &model.sha256, cancel, |_, _| {})
            .await;
        if cancel.is_cancelled() {
            return Err(Error::Cancelled);
        }
        if valid.is_ok_and(|v| v != Verification::Invalid) {
            progress(Progress::new("title"));
            let module = resources.join("engine/title").join(if cfg!(windows) {
                "SioniSongTitle.dll"
            } else {
                "SioniSongTitle.so"
            });
            let text = format!(
                "Title language: {lang}\n{}",
                prompt.chars().take(3500).collect::<String>()
            );
            let seed = params["seed"].as_u64().unwrap_or(1) as u32;
            let token = cancel.clone();
            let result = tokio::task::spawn_blocking(move || {
                model_title(module, weights, text, seed, token)
            })
            .await;
            if cancel.is_cancelled() {
                return Err(Error::Cancelled);
            }
            if let Ok(Ok(value)) = result {
                return Ok((value, "model"));
            }
        }
    }
    if cancel.is_cancelled() {
        return Err(Error::Cancelled);
    }
    Ok((instrumental_name::fallback(prompt, &lang), "prompt"))
}
