//! Stable Audio submissions from the main studio share the production queue.
use crate::{
    admission,
    catalog::{self, Selection},
    error::{message, Result},
    sioni_library,
    state::AppState,
    types::GenerateRequest,
    verification::ModelVerifier,
};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;

pub fn selection(profile: &str) -> Result<Selection> {
    let selection = Selection {
        provider: "stable-audio-3".into(),
        synthesis: profile.into(),
        language: String::new(),
    };
    if catalog::catalog().profile(&selection).is_none() {
        return Err(message("Unbekanntes Stable-Audio-Modell."));
    }
    Ok(selection)
}

pub fn status(primary: &Path, root: &Path, resources: &Path, profile: &str) -> Result<Value> {
    let choice = selection(profile)?;
    let conn = sioni_library::connection(primary)?;
    let folder: String = conn.query_row(
        "SELECT value FROM settings WHERE key='models_dir'",
        [],
        |r| r.get(0),
    )?;
    let folder: String = serde_json::from_str(&folder)?;
    let supported = catalog::ensure_runtime(&choice, resources, root).is_ok();
    let installed = catalog::cached(&choice, Path::new(&folder), &ModelVerifier::open(root))?;
    let weights=crate::titles::manifest().model;
    let title_model=Path::new(&folder).join(&weights.file).metadata().is_ok_and(|m|m.is_file()&&m.len()==weights.estimated_bytes);
    Ok(json!({"supported":supported, "installed":installed, "title_model":title_model}))
}

#[derive(Deserialize)]
struct Instrumental {
    profile: String,
    prompt: String,
    #[serde(default)]
    style: String,
    #[serde(default)]
    title: String,
    duration: f64,
    seed: i64,
    #[serde(default)]
    folder: Option<String>,
    #[serde(default)]
    analysis_source: Option<Value>,
}

pub fn accept(state: &AppState, app: &tauri::AppHandle, intent: &Value) -> Result<Value> {
    let id = intent["task"]
        .as_str()
        .ok_or_else(|| message("Auftragskennung fehlt."))?;
    uuid::Uuid::parse_str(id).map_err(|_| message("Ungültige Auftragskennung."))?;
    // A restart between accepting a job and acknowledging it must not create a second take.
    {
        let existing: Option<String> = state
            .db
            .lock()
            .query_row(
                "SELECT id FROM songs WHERE group_id=?1 LIMIT 1",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(song) = existing {
            return Ok(json!({"song":song}));
        }
        let draft: Instrumental = serde_json::from_value(intent.clone())?;
        let model = selection(&draft.profile)?;
        let caption = draft.prompt.trim().to_owned();
        if caption.is_empty() || caption.len() > 16384 || draft.style.len() > 512 || draft.title.chars().count() > 250 {
            return Err(message("Bitte eine gültige Musikbeschreibung eingeben."));
        }
        let max = if draft.profile.contains("medium") {
            380.0
        } else {
            120.0
        };
        if !(5.0..=max).contains(&draft.duration) || !(-1..=i32::MAX as i64).contains(&draft.seed) {
            return Err(message(
                "Länge oder Seed liegt außerhalb des Modellbereichs.",
            ));
        }
        let request = GenerateRequest {
            model_selection: Some(model),
            prompt: caption.clone(),
            style: draft.style,
            caption,
            title: draft.title,
            title_language: intent["locale"].as_str().map(|s|s.chars().take(16).collect()),
            instrumental: true,
            duration: draft.duration,
            duration_mode: intent["duration_mode"].as_str().map(str::to_owned),
            target_seconds: Some(draft.duration.round() as u32),
            inference_steps: 8,
            cfg_scale: Some(1.0),
            seed: draft.seed,
            folder_id: draft.folder,
            group_id: Some(id.to_owned()),
            analysis_source: draft.analysis_source,
            ..Default::default()
        };
        let ids = admission::generate(state, request)?;
        state.changed(app);
        state.runtime.wake();
        Ok(json!({"song":ids.first()}))
    }
}
