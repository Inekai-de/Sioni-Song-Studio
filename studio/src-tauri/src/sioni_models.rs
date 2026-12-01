//! Model management for the single Windows workspace.
use crate::{
    catalog::{self, ModelRemoval, Selection},
    error::{message, Result},
    runtime::OperationKind,
    sioni_library,
    state::AppState,
    verification::ModelVerifier,
};
use serde_json::{json, Value};
use std::{path::Path, sync::Arc};
use tokio_util::sync::CancellationToken;

fn stable_status() -> Value {
    #[cfg(windows)]
    {
        crate::engine::stable_inprocess::residency()
    }
    #[cfg(not(windows))]
    {
        json!({"phase":"empty"})
    }
}

static LOADING: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
struct Transition;
impl Drop for Transition {
    fn drop(&mut self) {
        *LOADING.lock().unwrap() = None;
    }
}

pub async fn current() -> Value {
    if let Some(model) = LOADING.lock().unwrap().clone() {
        return json!({"phase":"loading","path":model});
    }
    let stable = stable_status();
    if matches!(stable["phase"].as_str(), Some("ready" | "loading")) {
        return stable;
    }
    #[cfg(windows)]
    {
        return crate::sioni_ace::status().await;
    }
    #[cfg(not(windows))]
    {
        stable
    }
}

pub async fn select(
    state: &Arc<AppState>,
    request: &Value,
    cancel: &CancellationToken,
) -> Result<Value> {
    let choice: Option<Selection> = serde_json::from_value(request["selection"].clone())?;
    if let Some(selection) = &choice {
        let settings = state.db.settings()?;
        let cached = catalog::required(selection)?
            .iter()
            .all(|asset| Path::new(&settings.models_dir).join(&asset.file).is_file());
        if !cached {
            return if request["passive"] == true {
                Ok(json!({"phase":"uninstalled"}))
            } else {
                Err(message("Modell zuerst vollständig installieren."))
            };
        }
    }
    let primary = state
        .db
        .root
        .parent()
        .ok_or_else(|| message("Studioordner fehlt."))?
        .join("music.db");
    loop {
        let busy = sioni_library::connection(&primary)?.query_row(
            "SELECT EXISTS(SELECT 1 FROM songs WHERE status IN ('queued','running'))",
            [],
            |r| r.get::<_, bool>(0),
        )? || !state.db.pending_song_params()?.is_empty();
        if !busy {
            break;
        }
        tokio::select! {_=cancel.cancelled()=>return Err(crate::error::Error::Cancelled),_=tokio::time::sleep(std::time::Duration::from_millis(300))=>{}}
    }
    let operation = tokio::select! {
        biased;
        _=cancel.cancelled()=>return Err(crate::error::Error::Cancelled),
        op=state.runtime.begin(OperationKind::ModelActivation)=>op?,
    };
    if cancel.is_cancelled() {
        return Err(crate::error::Error::Cancelled);
    }
    let _transition = Transition;
    *LOADING.lock().unwrap() = choice.as_ref().map(|s| s.synthesis.clone());
    #[cfg(windows)]
    if let Some(selected) = choice.as_ref().filter(|s| s.provider == "ace-step") {
        tokio::task::spawn_blocking(crate::engine::stable_inprocess::release)
            .await
            .map_err(|e| message(e.to_string()))??;
        let result = tokio::select! {
            biased;
            _=cancel.cancelled()=>{operation.cancellation().cancel();Err(crate::error::Error::Cancelled)},
            v=crate::sioni_ace::activate(state,&operation,selected)=>v,
        };
        let actual = result?;
        let mut settings = state.db.settings()?;
        selected.apply(&mut settings)?;
        state.db.save_settings(&settings)?;
        return Ok(actual);
    }
    #[cfg(windows)]
    crate::sioni_ace::release(state)?;
    #[cfg(windows)]
    if let Some(selected) = choice.as_ref().filter(|s| s.provider == "stable-audio-3") {
        let catalog = catalog::catalog();
        let profile = catalog
            .profile(selected)
            .ok_or_else(|| message("Unbekanntes Modell."))?;
        let platform = profile.platform(crate::hardware::inspect())?;
        let settings = state.db.settings()?;
        let dir = Path::new(&settings.models_dir);
        if !catalog::verify(
            selected,
            dir,
            &mut ModelVerifier::open(&state.db.root),
            cancel,
        )
        .await?
        {
            return Err(message("Modell zuerst vollständig installieren."));
        }
        let checkpoint = crate::engine::stable_audio::checkpoint(selected)?;
        let executable = profile.runtime.executable(&state.resources);
        let spec = executable
            .with_file_name("model_specs")
            .join("stable_audio.json");
        let args = vec![
            "--prepare".into(),
            "--task".into(),
            "gen".into(),
            "--family".into(),
            "stable_audio".into(),
            "--backend".into(),
            platform.backend.clone(),
            "--model".into(),
            dir.join(checkpoint.file).to_string_lossy().into_owned(),
            "--model-spec-override".into(),
            spec.to_string_lossy().into_owned(),
            "--session-option".into(),
            "stable_audio.mem_saver=false".into(),
        ];
        let token = cancel.clone();
        let dll = executable.with_file_name("SioniStableAudio.dll");
        tokio::task::spawn_blocking(move || {
            crate::engine::stable_inprocess::prepare(dll, args, token)
        })
        .await
        .map_err(|e| message(e.to_string()))??;
        let mut settings = state.db.settings()?;
        selected.apply(&mut settings)?;
        state.db.save_settings(&settings)?;
        return Ok(stable_status());
    }
    #[cfg(windows)]
    tokio::task::spawn_blocking(crate::engine::stable_inprocess::release)
        .await
        .map_err(|e| message(e.to_string()))??;
    Ok(stable_status())
}

pub fn remove(state: &Arc<AppState>, primary: &Path, v: &Value) -> Result<Value> {
    use rusqlite::TransactionBehavior;
    let target: ModelRemoval = serde_json::from_value(v["target"].clone())?;
    let _op = state.runtime.try_begin(OperationKind::Models)?;
    let dir = state.db.settings()?.models_dir;
    let catalog = catalog::catalog();
    let files = target.files(&catalog, Path::new(&dir))?;
    #[cfg(windows)]
    if files
        .iter()
        .any(|f| crate::sioni_ace::uses_file(Path::new(&dir), f))
    {
        return Err(message("model_remove_active"));
    }
    if let Some(file) = stable_status()["path"].as_str() {
        if files
            .iter()
            .any(|f| Path::new(&dir).join(f) == Path::new(file))
        {
            return Err(message("model_remove_active"));
        }
    }
    // Both queues share the model folder. Hold the main catalog's write lock until removal finishes.
    let mut db = sioni_library::connection(primary)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut q=tx.prepare("SELECT params FROM songs WHERE status IN ('queued','running','sioni-queued','sioni-running')")?;
    let entries = q.query_map([], |r| r.get::<_, String>(0))?;
    for row in entries {
        let p: Value = serde_json::from_str(&row?)?;
        if let Ok(selection) = serde_json::from_value::<Selection>(p["model_selection"].clone()) {
            if catalog
                .required(&selection)?
                .iter()
                .any(|f| files.contains(&f.file))
            {
                return Err(message("model_remove_queued"));
            }
        } else {
            return Err(message("model_remove_queued"));
        }
    }
    drop(q);
    let primary_selection: Vec<String> = {
        let mut q=tx.prepare("SELECT json_extract(value,'$') FROM settings WHERE key IN ('synthesis_model','lm_model') AND json_type(value)='text'")?;
        let names = q
            .query_map([], |r| r.get(0))?
            .collect::<std::result::Result<Vec<String>, _>>()?;
        names
    };
    if stable_status()["phase"] != "ready" && files.iter().any(|f| primary_selection.contains(f)) {
        return Err(message("model_remove_active"));
    }
    catalog::remove_installed(&state.db, &target, || {})?;
    tx.commit()?;
    Ok(json!({"removed":true}))
}
