//! One visible studio. The windowless Rust host owns the native music jobs.
use crate::{
    cover_art,
    error::{message, Result},
    sioni_library as library,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};
use tokio_util::sync::CancellationToken;
use crate::state::AppState;

fn home() -> Result<PathBuf> {
    Ok(PathBuf::from(
        std::env::var_os("LOCALAPPDATA").ok_or_else(|| message("LOCALAPPDATA fehlt."))?,
    )
    .join("de.sioni.songstudio"))
}
pub fn production_root() -> std::result::Result<PathBuf, String> {
    home()
        .map(|p| p.join("Produktion"))
        .map_err(|e| e.to_string())
}
#[derive(Deserialize)]
struct Intent {
    action: String,
    #[serde(default)]
    profile: String,
    #[serde(default)]
    song: Option<String>,
    #[serde(default)]
    install: bool,
    #[serde(default)]
    automatic: bool,
}
fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}
fn application_dir() -> Result<PathBuf> {
    std::env::current_exe()?
        .parent()
        .map(Path::to_owned)
        .ok_or_else(|| message("Programmordner fehlt."))
}
pub(crate) fn song_dir(db: &Path) -> Result<PathBuf> {
    let c = library::connection(db)?;
    let v: String = c.query_row(
        "SELECT value FROM settings WHERE key='songs_dir'",
        [],
        |r| r.get(0),
    )?;
    let p = PathBuf::from(serde_json::from_str::<String>(&v)?);
    if !p.is_absolute() || !p.is_dir() {
        return Err(message("Der Musikordner ist nicht verfügbar."));
    }
    Ok(p)
}
fn response_file(dir: &Path, id: &str) -> Result<PathBuf> {
    let uuid = uuid::Uuid::parse_str(id).map_err(|_| message("Ungültige Auftragskennung."))?;
    Ok(dir.join(format!("sioni-task-{uuid}.json")))
}
pub(crate) fn respond(dir: &Path, id: &str, value: Value) -> Result<()> {
    let path = response_file(dir, id)?;
    let mut pending = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut pending, &value)?;
    pending.flush()?;
    pending.persist(path).map_err(|e| e.error)?;
    Ok(())
}
fn notify_library(dir: &Path) -> Result<()> {
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    write!(file, "{}", chrono::Utc::now().timestamp_micros())?;
    file.flush()?;
    file.persist(dir.join(".sioni-library-revision")).map_err(|e| e.error)?;
    Ok(())
}
pub(crate) fn finish(db: &Path, dir: &Path, id: &str, outcome: Result<Value>) -> Result<()> {
    let v = match outcome {
        Ok(v) => json!({"state":"done","result":v}),
        Err(e) => json!({"state":"error","error":e.to_string()}),
    };
    respond(dir, id, v)?;
    library::connection(db)?
        .execute("UPDATE sioni_tasks SET state='finished' WHERE id=?1", [id])?;
    Ok(())
}
fn backup_database(root: &Path) -> Result<()> {
    let file = root.join("music.db");
    if !file.is_file() {
        return Ok(());
    }
    let con = library::connection(&file)?;
    let exists: bool = con.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='sioni_tasks')",
        [],
        |r| r.get(0),
    )?;
    if exists {
        return Ok(());
    }
    let dir = root.join("backups");
    fs::create_dir_all(&dir)?;
    let destination = dir.join("music-before-0.1.12.sqlite3");
    if destination.exists() {
        return Ok(());
    }
    let tmp = tempfile::NamedTempFile::new_in(&dir)?;
    con.backup(rusqlite::DatabaseName::Main, tmp.path(), None)?;
    tmp.as_file().sync_all()?;
    tmp.persist_noclobber(destination).map_err(|e| e.error)?;
    Ok(())
}
fn cover_task(
    primary: &Path,
    dir: &Path,
    id: &str,
    intent: &Intent,
    cancel: &CancellationToken,
) -> Result<Value> {
    let root = production_root().map_err(message)?;
    let resources = application_dir()?.join("Produktion");
    if intent.action == "cover-status" {
        return Ok(json!({"installed":cover_art::installed(&root,&resources)}));
    }
    let db = library::catalog(&root)?;
    let song = intent
        .song
        .as_deref()
        .filter(|v| safe_id(v))
        .ok_or_else(|| message("Aufnahme fehlt."))?;
    library::prepare(&db, primary, Some(song), None)?;
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    rt.block_on(async{
        if !cover_art::installed(&root,&resources){
            if !intent.install{return Err(message("cover_art_install_required"))}
            let last=std::sync::Mutex::new(std::time::Instant::now()-Duration::from_secs(2));
            cover_art::install(&root,&resources,cancel,|p|{
                if let Ok(mut tick)=last.lock(){if tick.elapsed()>=Duration::from_millis(650){
                    let _=respond(dir,id,json!({"state":"download","done":p.downloaded,"total":p.total,"file":p.file}));
                    *tick=std::time::Instant::now();
                }}
            }).await?;
        }
        let source=db.song(song)?;
        if source.cover_path.is_none(){
            respond(dir,id,json!({"state":"render"}))?;
            let art=cover_art::generate_for_song(&root,&resources,&source,source.result_meta.as_ref().unwrap_or(&Value::Null),cancel).await?;
            cover_art::desktop::attach(&db,dir,song,art,cancel)?;
        }
        library::publish_cover(&db,primary,song)?;
        let _ = notify_library(dir);
        Ok(json!({"song":song,"file":format!("{song}.cover.png")}))
    })
}
fn log(root: &Path, err: impl std::fmt::Display) {
    if let Ok(mut f) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(root.join("produktion.log"))
    {
        let _ = writeln!(f, "{} {err}", chrono::Local::now().format("%F %T"));
    }
}
struct RunningCover {
    id: String,
    cancel: CancellationToken,
    done: Arc<AtomicBool>,
}
struct Manager {
    root: PathBuf,
    primary: PathBuf,
    app: tauri::AppHandle,
    service: Option<Arc<AppState>>,
    pending: Vec<(String, CancellationToken)>,
    cover: Option<RunningCover>,

    seen: Option<i64>,
    conn: Option<rusqlite::Connection>,
    cleaned: bool,
    revision: Option<library::Revision>,
    notification_pending: bool,
}
impl Manager {
    fn work(&mut self) -> Result<()> {
        if !self.primary.is_file() { return Ok(()); }
        if self.conn.is_none() { self.conn = Some(library::connection(&self.primary)?); }
        let con = self.conn.as_ref().unwrap();
        let data:i64 = con.pragma_query_value(None, "data_version", |r| r.get(0))?;
        if self.service.is_none() && self.root.join("Produktion/music.db").is_file() && song_dir(&self.primary).is_ok() {
            self.service=Some(crate::sioni_tools::start(&self.app, &self.root, &self.primary, &application_dir()?.join("Produktion"))?);
        }
        if let Some(state) = &self.service {
            let (changed, revision) = library::publish(&state.db, &self.primary, self.revision)?;
            self.revision = Some(revision);
            self.notification_pending |= changed > 0;
            if self.notification_pending {
                if let Ok(dir) = song_dir(&self.primary) {
                    self.notification_pending = notify_library(&dir).is_err();
                }
            }
        }
        if !self.pending.is_empty() {
            self.pending.retain(|(id, token)| {
                let active=con.query_row("SELECT state='working' AND cancelled=0 FROM sioni_tasks WHERE id=?1",[id],|r|r.get::<_,bool>(0)).unwrap_or(false);
                if !active {token.cancel();}
                active
            });
        }
        if let Some(task) = &self.cover {
            if task.done.load(Ordering::Acquire) {
                self.cover = None;
                self.seen = None;
            } else if data != self.seen.unwrap_or(-1) {
                let cancelled = con
                    .query_row(
                        "SELECT cancelled FROM sioni_tasks WHERE id=?1",
                        [&task.id],
                        |r| r.get::<_, bool>(0),
                    )
                    .unwrap_or(true);
                if cancelled {
                    task.cancel.cancel();
                }
            }
        }
        if self.seen == Some(data) {
            return Ok(());
        }
        let schema: bool = con.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='sioni_tasks')",
            [],
            |r| r.get(0),
        )?;
        if !schema {
            return Ok(());
        }
        // Retrying tasks whose worker stopped is safe because cover publishing and result import use stable IDs.
        if !self.cleaned {
            con.execute(
                "UPDATE sioni_tasks SET state='queued' WHERE state IN ('working','handed')",
                [],
            )?;
            self.cleaned = true;
        }
        let dir = match song_dir(&self.primary) {
            Ok(p) => p,
            Err(_) => return Ok(()),
        };
        let expired = {
            let mut q=con.prepare("SELECT id FROM sioni_tasks WHERE state='ack' OR (state='finished' AND created_at<unixepoch()-86400)")?;
            let rows = q.query_map([], |r| r.get::<_, String>(0))?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        for id in expired {
            if let Ok(p) = response_file(&dir, &id) {
                let _ = fs::remove_file(p);
            }
            con.execute("DELETE FROM sioni_tasks WHERE id=?1", [id])?;
        }
        let tasks = {
            let mut q=con.prepare("SELECT id,intent,cancelled FROM sioni_tasks WHERE state='queued' ORDER BY CASE WHEN json_valid(intent) THEN COALESCE(json_extract(intent,'$.automatic'),0) ELSE 0 END,created_at,rowid LIMIT 100")?;
            let rows = q.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        self.seen = Some(data);
        for (id, payload, cancelled) in tasks {
            if uuid::Uuid::parse_str(&id).is_err() {
                con.execute("DELETE FROM sioni_tasks WHERE id=?1", [id])?;
                continue;
            }
            let parsed: std::result::Result<Intent, _> = serde_json::from_str(&payload);
            let intent = match parsed {
                Ok(i) => i,
                Err(e) => {
                    finish(&self.primary, &dir, &id, Err(e.into()))?;
                    continue;
                }
            };
            if cancelled {
                finish(&self.primary, &dir, &id, Err(message("Abgebrochen.")))?;
                continue;
            }
            if intent.action == "stable-status" {
                let result = crate::sioni_stable::status(
                    &self.primary,
                    &self.root.join("Produktion"),
                    &application_dir()?.join("Produktion"),
                    &intent.profile,
                );
                finish(&self.primary, &dir, &id, result)?;
                continue;
            }
            if ["cover", "cover-status"].contains(&intent.action.as_str()) {
                if self.cover.is_some() {
                    if !intent.automatic { respond(&dir, &id, json!({"state":"waiting"}))?; }
                    continue;
                }
                let busy: bool = con.query_row(
                    "SELECT EXISTS(SELECT 1 FROM songs WHERE status IN ('queued','running','sioni-fitting','sioni-queued','sioni-running'))",
                    [],
                    |r| r.get(0),
                )?;
                if busy && intent.action == "cover" {
                    if !intent.automatic { respond(&dir, &id, json!({"state":"waiting"}))?; }
                    continue;
                }
                con.execute("UPDATE sioni_tasks SET state='working' WHERE id=?1", [&id])?;
                let cancel = CancellationToken::new();
                let done = Arc::new(AtomicBool::new(false));
                self.cover = Some(RunningCover {
                    id: id.clone(),
                    cancel: cancel.clone(),
                    done: done.clone(),
                });
                let primary = self.primary.clone();
                let outdir = dir.clone();
                let root = self.root.clone();
                thread::spawn(move || {
                    let result = cover_task(&primary, &outdir, &id, &intent, &cancel);
                    if let Err(e) = finish(&primary, &outdir, &id, result) {
                        log(&root, e)
                    }
                    done.store(true, Ordering::Release);
                });
                continue;
            }
            let result=(|| -> Result<()> {
                if let Some(song)=&intent.song {
                    if !safe_id(song) {return Err(message("Ungültige Aufnahme."));}
                }
                if self.service.is_none() {
                    self.service=Some(crate::sioni_tools::start(&self.app,&self.root,&self.primary,&application_dir()?.join("Produktion"))?);
                }
                let state=self.service.as_ref().unwrap().clone();
                let mut value:Value=serde_json::from_str(&payload)?;
                value["task"]=json!(id);
                if matches!(intent.action.as_str(),"stable-start"|"stable-model"|"tool-open"|"model-library"|"model-install"|"model-import"|"model-load"|"model-remove") {
                    library::prepare(&state.db,&self.primary,intent.song.as_deref(),None)?;
                    state.restore_setup()?;
                }
                con.execute("UPDATE sioni_tasks SET state='working' WHERE id=?1",[&id])?;
                let cancel=CancellationToken::new();
                self.pending.push((id.clone(),cancel.clone()));
                let (app,primary,dir,id)=(self.app.clone(),self.primary.clone(),dir.clone(),id.clone());
                tauri::async_runtime::spawn(async move {
                    let result=crate::sioni_tools::dispatch(&app,&state,&value,&dir,&id,&cancel).await;
                    if let Err(e)=finish(&primary,&dir,&id,result){log(primary.parent().unwrap(),e);}
                });
                Ok(())
            })();
            if let Err(e)=result {finish(&self.primary,&dir,&id,Err(e))?;}
        }
        Ok(())
    }
}
#[cfg(windows)]
pub fn run() -> Result<()> {
    // Both UI and music code live in the original Sioni process. A worker thread
    // keeps the UI responsive and creates no webview or desktop window.
    let mut context=tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app=tauri::Builder::default().any_thread()
        .plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle=app.handle().clone();
            thread::spawn(move || {
                if let Err(e)=serve(&handle) {
                    if let Ok(root)=home(){log(&root,e);}
                }
            });
            Ok(())
        })
        .build(context).map_err(|e|message(e.to_string()))?;
    app.run(|_,event| {
        if let tauri::RunEvent::ExitRequested {code:None,api,..}=event {api.prevent_exit();}
    });
    Ok(())
}
#[cfg(windows)]
fn serve(app:&tauri::AppHandle)->Result<()> {
    let root=home()?;
    fs::create_dir_all(&root)?;
    // A rapid second shortcut activation may briefly create another UI process.
    // Only the owner of the current desktop session can claim pending work.
    let lock=fs::OpenOptions::new().create(true).truncate(false).read(true).write(true)
        .open(root.join("studio-session.lock"))?;
    if fs2::FileExt::try_lock_exclusive(&lock).is_err(){return Ok(());}
    backup_database(&root)?;
    let mut m=Manager{
        primary:root.join("music.db"),root:root.clone(),app:app.clone(),service:None,
        pending:Vec::new(),cover:None,seen:None,conn:None,cleaned:false,revision:None,notification_pending:false,
    };
    let mut previous=String::new();
    loop {
        if let Err(e)=m.work() {
            let text=e.to_string();
            if text!=previous {log(&root,&text);previous=text;}
            m.seen=None;
        }else{previous.clear();}
        thread::sleep(Duration::from_millis(330));
    }
}
#[cfg(windows)]
pub fn show_error(message: &str) {
    use windows::{core::HSTRING, Win32::UI::WindowsAndMessaging::*};
    unsafe {
        let _ = MessageBoxW(
            None,
            &HSTRING::from(message),
            &HSTRING::from("Sioni Song Studio"),
            MB_OK | MB_ICONERROR,
        );
    }
}
#[cfg(not(windows))]
pub fn show_error(message: &str) {
    eprintln!("{message}");
}
