//! Measure the finished recording and fit explicit video lengths inside the studio process.
use crate::{
    audio_facts,
    db::safe_song_path,
    error::{message, Error, Result},
    sioni_library,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::{
    ffi::c_void,
    fs,
    path::{Path, PathBuf},
};
use tokio_util::sync::CancellationToken;

extern "C" fn stopped(p: *mut c_void) -> bool {
    unsafe { (*(p as *const CancellationToken)).is_cancelled() }
}
#[cfg(windows)]
type PathUnit = u16;
#[cfg(not(windows))]
type PathUnit = u8;
fn fname(path: &Path) -> Vec<PathUnit> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        path.as_os_str().encode_wide().chain(Some(0)).collect()
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::ffi::OsStrExt;
        path.as_os_str()
            .as_bytes()
            .iter()
            .copied()
            .chain(Some(0))
            .collect()
    }
}
fn fit(
    resources: &Path,
    source: &Path,
    seconds: u32,
    cancel: &CancellationToken,
) -> Result<(PathBuf, f64)> {
    if !(1..=900).contains(&seconds) {
        return Err(message("Ungültige Ziellänge."));
    }
    let actual = audio_facts::file_duration(source)
        .map_err(|e| message(format!("Aufnahmedauer lesen: {e}")))?;
    if source
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("wav"))
        && (actual - f64::from(seconds)).abs() < 0.000002
    {
        return Ok((source.to_owned(), actual));
    }
    let module = resources.join("engine/duration").join(if cfg!(windows) {
        "SioniSongFit.dll"
    } else {
        "SioniSongFit.so"
    });
    let dll = unsafe { libloading::Library::new(module) }.map_err(|e| message(e.to_string()))?;
    type Fit = unsafe extern "C" fn(
        *const PathUnit,
        *const PathUnit,
        u32,
        extern "C" fn(*mut c_void) -> bool,
        *mut c_void,
    ) -> i32;
    let run =
        unsafe { dll.get::<Fit>(b"SioniFitRecording\0") }.map_err(|e| message(e.to_string()))?;
    let parent = source
        .parent()
        .ok_or_else(|| message("Musikordner fehlt."))?;
    // The source may already be open in a player. Only the completed output's library record is published.
    let stem = source
        .file_stem()
        .and_then(|v| v.to_str())
        .ok_or_else(|| message("Ungültiger Aufnahmename."))?;
    let path = parent.join(format!(
        "{stem}.fixed-{}.wav",
        uuid::Uuid::new_v4().simple()
    ));
    drop(
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|e| message(format!("Neue WAV anlegen: {e}")))?,
    );
    let mut tmp = tempfile::TempPath::try_from_path(path.clone())?;
    let rc = unsafe {
        run(
            fname(source).as_ptr(),
            fname(&tmp).as_ptr(),
            seconds,
            stopped,
            (cancel as *const CancellationToken).cast_mut().cast(),
        )
    };
    if cancel.is_cancelled() {
        return Err(Error::Cancelled);
    }
    if rc != 0
        || (audio_facts::file_duration(&tmp)
            .map_err(|e| message(format!("Neue WAV prüfen: {e}")))?
            - f64::from(seconds))
        .abs()
            > 0.000002
    {
        return Err(message(format!(
            "Die Aufnahme konnte nicht auf die gewählte Länge gebracht werden ({rc})."
        )));
    }
    let file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(&tmp)
        .map_err(|e| message(format!("Neue WAV öffnen: {e}")))?;
    file.sync_all()
        .map_err(|e| message(format!("Neue WAV sichern: {e}")))?;
    drop(file);
    tmp.disable_cleanup(true);
    Ok((path, actual))
}
pub(crate) async fn finish(
    resources: PathBuf,
    source: PathBuf,
    seconds: u32,
    cancel: CancellationToken,
) -> Result<(PathBuf, Value)> {
    tokio::task::spawn_blocking(move || {
        let (file, original) = fit(&resources, &source, seconds, &cancel)?;
        Ok((file, json!({"seconds":seconds,"original_seconds":original})))
    })
    .await
    .map_err(|e| message(e.to_string()))?
}
pub(crate) async fn legacy(
    resources: &Path,
    primary: &Path,
    dir: &Path,
    song: &str,
    cancel: &CancellationToken,
) -> Result<Value> {
    let db = sioni_library::connection(primary)?;
    let row:Option<(String,u32)>=db.query_row("SELECT file,json_extract(params,'$.target_seconds') FROM songs WHERE id=?1 AND status='sioni-fitting'",[song],|r|Ok((r.get(0)?,r.get(1)?))).optional()?;
    let Some((name, seconds)) = row else {
        return Ok(Value::Null);
    };
    let source = safe_song_path(dir, &name)?;
    let result = finish(
        resources.to_owned(),
        source.clone(),
        seconds,
        cancel.clone(),
    )
    .await;
    let conn = sioni_library::connection(primary)?;
    match result {
        Ok((path, facts)) => {
            let new = path.file_name().unwrap().to_string_lossy();
            let changed=conn.execute("UPDATE songs SET status='done',message=NULL,file=?2,result_meta=json_remove(json_set(coalesce(result_meta,'{}'),'$.fixed_length',json(?3),'$.duration',?4,'$.duration_source','wav','$.requested_duration',?4),'$.duration_warning') WHERE id=?1 AND status='sioni-fitting'",params![song,new,facts.to_string(),seconds])?;
            if changed > 0
                && path != source
                && source.file_stem().is_some_and(|n| n == song)
                && !conn.query_row(
                    "SELECT EXISTS(SELECT 1 FROM songs WHERE file=?1)",
                    [name],
                    |r| r.get::<_, bool>(0),
                )?
            {
                let _ = fs::remove_file(source);
            }
        }
        Err(e) => {
            conn.execute("UPDATE songs SET status='done',message=?2,result_meta=json_set(coalesce(result_meta,'{}'),'$.fixed_length',json(?3)) WHERE id=?1 AND status='sioni-fitting'",params![song,e.to_string(),json!({"error":e.to_string(),"seconds":seconds}).to_string()])?;
        }
    }
    let mut revision = tempfile::NamedTempFile::new_in(dir)?;
    use std::io::Write;
    write!(revision, "{}", chrono::Utc::now().timestamp_micros())?;
    revision.flush()?;
    revision
        .persist(dir.join(".sioni-library-revision"))
        .map_err(|e| e.error)?;
    Ok(Value::Null)
}
