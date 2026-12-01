//! Bridge for the existing ACE interface and the app-owned resident synthesis engine.
use crate::{
    catalog::Selection,
    error::{message, Result},
    runtime::Operation,
    state::AppState,
};
use serde_json::{json, Value};
use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use windows_sys::Win32::{
    Foundation::FILETIME,
    System::Threading::{GetCurrentProcess, GetProcessTimes},
};

struct Loaded {
    selection: Selection,
    directory: PathBuf,
    endpoint: String,
}
static LOADED: Mutex<Option<Loaded>> = Mutex::new(None);

fn binding() -> Result<PathBuf> {
    let mut created = FILETIME {
        dwHighDateTime: 0,
        dwLowDateTime: 0,
    };
    let mut end = FILETIME {
        dwHighDateTime: 0,
        dwLowDateTime: 0,
    };
    let mut kernel = FILETIME {
        dwHighDateTime: 0,
        dwLowDateTime: 0,
    };
    let mut user = FILETIME {
        dwHighDateTime: 0,
        dwLowDateTime: 0,
    };
    if unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut end,
            &mut kernel,
            &mut user,
        )
    } == 0
    {
        return Err(std::io::Error::last_os_error().into());
    }
    let stamp = (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime);
    Ok(std::env::temp_dir().join(format!("sioni-ace-{}-{stamp}.link", std::process::id())))
}

pub fn release(state: &AppState) -> Result<()> {
    let path = binding()?;
    if let Err(e) = std::fs::remove_file(path) {
        if e.kind() != std::io::ErrorKind::NotFound {
            return Err(e.into());
        }
    }
    *LOADED.lock().unwrap() = None;
    state.stop_engine();
    Ok(())
}

pub fn uses_file(dir: &Path, file: &str) -> bool {
    LOADED.lock().unwrap().as_ref().is_some_and(|l| {
        l.directory == dir && (l.selection.synthesis == file || l.selection.language == file)
    })
}

pub async fn status() -> Value {
    let item = LOADED.lock().unwrap().as_ref().map(|l| {
        (
            l.endpoint.clone(),
            l.directory.join(&l.selection.synthesis),
            l.selection.synthesis.clone(),
        )
    });
    let Some((endpoint, path, name)) = item else {
        return json!({"phase":"empty"});
    };
    let client = match reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(2))
        .build()
    {
        Ok(c) => c,
        Err(_) => return json!({"phase":"unknown"}),
    };
    let result = async {
        client
            .get(format!("{endpoint}/props"))
            .send()
            .await?
            .json::<Value>()
            .await
    }
    .await;
    if result.is_ok_and(|v| v["loaded_synth_model"] == name) {
        json!({"phase":"ready","provider":"ace-step","path":path})
    } else {
        json!({"phase":"empty"})
    }
}

pub async fn activate(
    state: &AppState,
    operation: &Operation,
    choice: &Selection,
) -> Result<Value> {
    let mut settings = state.db.settings()?;
    let same =
        LOADED.lock().unwrap().as_ref().is_some_and(|v| {
            v.selection == *choice && v.directory == Path::new(&settings.models_dir)
        });
    if same {
        let actual = status().await;
        if actual["phase"] == "ready" {
            return Ok(actual);
        }
    }
    release(state)?;
    choice.apply(&mut settings)?;
    let service = state.start_engine(operation, &settings).await?;
    let props: Value = service
        .http
        .get(format!("{}/props", service.synth))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    if props["loaded_synth_model"] != choice.synthesis {
        state.stop_engine();
        return Err(message(
            "Die ACE-Engine hat das geladene Modell nicht bestätigt.",
        ));
    }
    let port = |s: &str| {
        reqwest::Url::parse(s)
            .ok()
            .filter(|v| v.host_str() == Some("127.0.0.1"))
            .and_then(|v| v.port())
            .ok_or_else(|| message("Ungültiger lokaler Engine-Port."))
    };
    let path = binding()?;
    let mut pending = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    writeln!(
        pending,
        "{}\n{} {}",
        settings.models_dir,
        port(&service.synth)?,
        port(&service.lm)?
    )?;
    pending.as_file().sync_all()?;
    pending.persist(path).map_err(|e| e.error)?;
    let directory = PathBuf::from(settings.models_dir);
    let checkpoint = directory.join(&choice.synthesis);
    *LOADED.lock().unwrap() = Some(Loaded {
        selection: choice.clone(),
        directory,
        endpoint: service.synth,
    });
    Ok(json!({"phase":"ready","provider":"ace-step","path":checkpoint}))
}
