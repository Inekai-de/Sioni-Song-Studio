use crate::worker::{self, Config, Progress, R};
use fs2::FileExt;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use std::collections::{BTreeMap, VecDeque};
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const SCHEMA: &str = include_str!("../../../../../native/music_learning.sql");
pub(crate) fn str_setting(c: &Connection, key: &str) -> String {
    let raw = c
        .query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .ok()
        .flatten();
    raw.and_then(|v| serde_json::from_str::<String>(&v).ok())
        .unwrap_or_default()
}
fn busy(c: &Connection) -> bool {
    c.query_row("SELECT EXISTS(SELECT 1 FROM songs WHERE status IN ('queued','running','sioni-fitting','sioni-queued','sioni-running'))",[],|r|r.get(0)).unwrap_or(true)
}
fn interactive(db: &Connection) -> bool {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sioni_learning_interactive WHERE expires>unixepoch())",
        [],
        |r| r.get(0),
    )
    .unwrap_or(true)
}
fn production_busy(root: &Path) -> bool {
    let path = root.join("Produktion/music.db");
    if !path.is_file() {
        return false;
    }
    let Ok(db) = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY) else {
        return true;
    };
    if busy(&db) {
        return true;
    }
    db.query_row("SELECT EXISTS(SELECT 1 FROM stem_jobs WHERE status IN ('queued','running','sioni-fitting','sioni-queued','sioni-running'))",[],|r|r.get(0)).unwrap_or(false)
}
struct Job {
    cfg: Config,
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<Result<(), String>>>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}
fn options(c: &Connection) -> R<(bool, bool, Vec<PathBuf>)> {
    let (run, use_it) = c.query_row(
        "SELECT running,apply FROM sioni_learning_options WHERE id=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut q = c.prepare("SELECT path FROM sioni_learning_roots ORDER BY path COLLATE NOCASE")?;
    let dirs = q
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(PathBuf::from)
        .collect();
    Ok((run, use_it, dirs))
}
fn apply(c: &mut Connection, cmd: &Value, id: &str) -> R<()> {
    let tx = c.transaction()?;
    if let Some(drafts) = cmd["drafts"].as_array() {
        for d in drafts {
            let source = &d["source"];
            let key = if let Some(id) = source["song_id"].as_str() {
                format!("library/{id}")
            } else {
                format!(
                    "{}/{}",
                    source["kind"].as_str().unwrap_or("file"),
                    source["name"].as_str().unwrap_or("")
                )
            };
            tx.execute(
                "INSERT OR REPLACE INTO sioni_learning_drafts VALUES(?,?,?)",
                params![key, source.to_string(), d["facts"].to_string()],
            )?;
        }
    }

    match cmd["action"].as_str() {
        Some("add") => {
            let paths = cmd["paths"].as_array().ok_or("Keine Ordner ausgewählt.")?;
            tx.execute(
                "UPDATE sioni_learning_history_settings SET activated=1 WHERE id=1",
                [],
            )?;
            for v in paths {
                let p = Path::new(v.as_str().ok_or("Ungültiger Ordner.")?);
                if !p.is_absolute() || !p.is_dir() {
                    return Err(format!("Ordner nicht erreichbar: {}", p.display()).into());
                }
                tx.execute(
                    "INSERT OR IGNORE INTO sioni_learning_roots VALUES(?)",
                    [p.to_string_lossy()],
                )?;
            }
        }
        Some("remove") => {
            tx.execute(
                "DELETE FROM sioni_learning_roots WHERE path=?",
                [cmd["path"].as_str().ok_or("Ordner fehlt.")?],
            )?;
        }
        Some("pause" | "resume") => {
            tx.execute(
                "UPDATE sioni_learning_options SET running=? WHERE id=1",
                [cmd["action"] == "resume"],
            )?;
        }
        Some("apply") => {
            tx.execute(
                "UPDATE sioni_learning_options SET apply=? WHERE id=1",
                [cmd["value"].as_bool().ok_or("Auswahl fehlt.")?],
            )?;
        }
        Some("history") => {
            tx.execute(
                "UPDATE sioni_learning_history_settings SET activated=1,included=? WHERE id=1",
                [cmd["value"].as_bool().ok_or("Auswahl fehlt.")?],
            )?;
        }
        Some("link") => {
            let path = Path::new(cmd["path"].as_str().ok_or("Original fehlt.")?);
            if !path.is_absolute() || !path.is_file() {
                return Err("Original nicht erreichbar.".into());
            }
            let key = cmd["id"].as_str().ok_or("Analyse fehlt.")?;
            if key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
                let store = Path::new(tx.path().ok_or("Datenbank fehlt.")?)
                    .parent()
                    .unwrap()
                    .join("Training/state.sqlite");
                let cache = Connection::open(store)?;
                worker::schema(&cache)?;
                if worker::hash(path, &cache, &AtomicBool::new(false))? != key {
                    return Err("Die Datei entspricht nicht dem analysierten Original.".into());
                }
            }
            tx.execute(
                "INSERT OR REPLACE INTO sioni_learning_links VALUES(?,?)",
                params![key, path.to_string_lossy()],
            )?;
        }
        Some("scan") => {
            tx.execute(
                "UPDATE sioni_learning_history_settings SET activated=1 WHERE id=1",
                [],
            )?;
        }
        _ => return Err("Unbekannter Trainingsauftrag.".into()),
    }
    tx.execute("DELETE FROM sioni_learning_commands WHERE id=?", [id])?;
    tx.commit()?;
    Ok(())
}
fn config(c: &Connection, root: &Path, engine: &Path, device: &str, dirs: Vec<PathBuf>) -> Config {
    let history = c
        .query_row(
            "SELECT included AND activated FROM sioni_learning_history_settings WHERE id=1",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);
    let models = str_setting(c, "models_dir");
    let lm = str_setting(c, "lm_model");
    let synthesis = str_setting(c, "synthesis_model");
    let name = if synthesis.starts_with("acestep-") {
        synthesis
    } else if str_setting(c, "dit") == "xl" {
        "acestep-v15-xl-sft-Q8_0.gguf".into()
    } else {
        "acestep-v15-sft-Q8_0.gguf".into()
    };
    Config {
        dirs,
        history,
        model_dir: if models.is_empty() {
            root.join("models")
        } else {
            models.into()
        },
        lm: if lm.is_empty() {
            "acestep-5Hz-lm-1.7B-Q8_0.gguf".into()
        } else {
            lm
        },
        synth: name,
        data: root.join("Training"),
        engine: engine.to_owned(),
        device: device.to_owned(),
    }
}
fn restore_counters(p: &Progress, folder: &Path, cfg: &Config, history: bool) {
    let Ok(data) = fs::read(folder.join(".sioni-training-status.json")) else {
        return;
    };
    let Ok(old) = serde_json::from_slice::<Value>(&data) else {
        return;
    };
    if old["model"] != cfg.lm
        || old["folders"] != json!(cfg.dirs)
        || old["history"] != history
        || old.get("synthesis").is_some_and(|name| name != &cfg.synth)
    {
        return;
    }
    let ready = old["inventory_ready"]
        .as_bool()
        .unwrap_or_else(|| old["unique"].as_u64().unwrap_or(0) > 0 && old["phase"] != "scanning");
    if !ready {
        return;
    }
    let mut snapshot = json!({"inventory_ready":true,"processed":old["processed"].as_u64().or(old["trained"].as_u64()).unwrap_or(0)});
    for key in [
        "found",
        "unique",
        "trained",
        "analyzed",
        "errors",
        "history_found",
        "history_missing",
    ] {
        if old[key].is_u64() {
            snapshot[key] = old[key].clone();
        }
    }
    for key in ["issues", "missing_sources"] {
        if old[key].is_array() {
            snapshot[key] = old[key].clone();
        }
    }
    worker::report(p, snapshot);
}
fn disk_file(path: &Path) -> Value {
    match fs::metadata(path) {
        Ok(meta) if meta.is_file() => json!({"path": path, "state":"present", "bytes":meta.len()}),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({"path":path, "state":"missing"}),
        _ => json!({"path":path, "state":"unavailable"}),
    }
}

fn training_files(cfg: &Config) -> Value {
    let database = cfg.data.join("state.sqlite");
    json!({
        "profile":disk_file(&cfg.active()),
        "database":disk_file(&database),
        "journal":disk_file(&cfg.data.join("state.sqlite-wal")),
    })
}

fn initial_progress() -> Value {
    json!({"phase":"ready","found":0,"unique":0,"analyzed":0,"trained":0,"errors":0,"issues":[]})
}

pub(crate) fn serve(root: &Path, engine: &Path, device: &str, testing: bool) -> Result<(), String> {
    service(root, engine, device, testing).map_err(|e| e.to_string())
}
fn service(root: &Path, engine: &Path, device: &str, testing: bool) -> R<()> {
    let data = root.join("Training");
    fs::create_dir_all(&data)?;
    let owner = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(data.join("owner.lock"))?;
    if owner.try_lock_exclusive().is_err() {
        return Ok(());
    }
    let primary = root.join("music.db");
    while !primary.is_file() {
        thread::sleep(Duration::from_secs(1))
    }
    let mut db = Connection::open(&primary)?;
    db.busy_timeout(Duration::from_millis(800))?;
    while db.execute_batch(SCHEMA).is_err() {
        thread::sleep(Duration::from_millis(500))
    }
    db.execute_batch(crate::arranger::SCHEMA)?;
    db.execute("UPDATE sioni_studio_requests SET state='cleanup' WHERE created<unixepoch()-86400", [])?;
    db.execute("DELETE FROM sioni_studio_parts WHERE created<unixepoch()-86400 AND ticket NOT IN (SELECT id FROM sioni_studio_requests WHERE state='ready')", [])?;
    let mut studio_job = None;
    let p: Progress = Arc::new(Mutex::new(initial_progress()));
    let mut job: Option<Job> = None;
    let mut requested = true;
    let mut retry = false;
    let mut last_scan = Instant::now();
    let mut prior_status = String::new();
    let mut last_publish = Instant::now();
    let mut receipts = BTreeMap::<String, String>::new();
    let mut recent = VecDeque::new();
    let mut last_cfg: Option<Config> = None;
    let mut bound_profile = String::new();
    let mut files_for = String::new();
    let mut files = Value::Null;
    let mut files_checked = Instant::now();
    let mut ui_path = PathBuf::new();
    let mut updater = crate::updates::Bridge::new(root);
    let mut refreshed = Instant::now() - Duration::from_secs(10);
    let mut running = true;
    let mut use_it = true;
    let mut snapshot = Instant::now();
    let mut data_version = -1i64;
    let mut foreground = false;
    let mut archive_job: Option<JoinHandle<()>> = None;
    let mut revision = -1;
    let mut include_old = true;
    db.execute("DELETE FROM sioni_original_parts WHERE created<unixepoch()-86400 AND ticket NOT IN (SELECT json_extract(report,'$.ticket') FROM sioni_learning_reports WHERE json_type(report,'$.ticket')='text')",[])?;
    loop {
        let now = Instant::now();
        let version = db
            .query_row("PRAGMA data_version", [], |r| r.get::<_, i64>(0))
            .unwrap_or(-1);
        let fresh = version != data_version || refreshed.elapsed() > Duration::from_secs(2);
        if fresh {
            data_version = version;
            refreshed = now;
            let commands = {
                let mut s = db.prepare(
                    "SELECT id,intent FROM sioni_learning_commands ORDER BY rowid LIMIT 20",
                )?;
                let rows = s
                    .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            };
            for (id, raw) in commands {
                recent.push_back(id.clone());
                let value: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
                let result = apply(&mut db, &value, &id);
                if let Err(e) = result {
                    receipts.insert(id.clone(), e.to_string());
                    db.execute("DELETE FROM sioni_learning_commands WHERE id=?", [id])?;
                } else {
                    receipts.insert(id, String::new());
                    if value["action"] != "apply" {
                        requested = true;
                        if let Some(j) = &job {
                            j.stop.store(true, Ordering::Release)
                        }
                    }
                    if value["action"] == "scan" {
                        retry = true
                    }
                }
            }
            while recent.len() > 64 {
                if let Some(id) = recent.pop_front() {
                    receipts.remove(&id);
                }
            }
            let (r, u, dirs) = options(&db)?;
            running = r;
            use_it = u;
            let rev: i64 = db.query_row(
                "SELECT rev FROM sioni_learning_revision WHERE id=1",
                [],
                |r| r.get(0),
            )?;
            if rev != revision {
                revision = rev;
                requested = true;
            }
            include_old = db.query_row(
                "SELECT included FROM sioni_learning_history_settings WHERE id=1",
                [],
                |r| r.get(0),
            )?;
            if archive_job.as_ref().is_some_and(|j| j.is_finished()) {
                let _ = archive_job.take().unwrap().join();
            }
            if archive_job.is_none() && db.query_row("SELECT EXISTS(SELECT 1 FROM sioni_learning_reports WHERE json_type(report,'$.ticket')='text')",[],|r|r.get::<_,bool>(0))?{
                let base=primary.clone();let out=data.clone();
                archive_job=Some(thread::spawn(move||{if let Ok(mut db)=Connection::open(base){let _=db.busy_timeout(Duration::from_secs(3));let _=crate::history::stage_originals(&mut db,&out);}}));
            }
            let cfg = config(&db, root, engine, device, dirs);
            if last_cfg.as_ref() != Some(&cfg) {
                requested = true;
                if let Some(j) = &job {
                    j.stop.store(true, Ordering::Release)
                }
            }
            let first_config = last_cfg.is_none();
            let folder = PathBuf::from(str_setting(&db, "songs_dir"));
            if folder.is_dir() && folder != ui_path {
                if first_config {
                    restore_counters(&p, &folder, &cfg, include_old);
                }
                ui_path = folder;
                prior_status.clear();
            }
            if !ui_path.as_os_str().is_empty() {
                let _ = updater.poll(&mut db, &ui_path);
                let _ = crate::arranger::poll(&db, root, &ui_path, &mut studio_job);
            }
            last_cfg = Some(cfg);
        }
        let cfg = last_cfg.as_ref().unwrap();
        // Keep the worker asleep when there is no library selected.
        let enabled = !cfg.dirs.is_empty() || cfg.history;
        let gate = data.join("use-profile");
        let profile = cfg.profile();
        if enabled && bound_profile != profile {
            // One LM can be paired with multiple synthesis models. Close the generation gate
            // while an old job is stopping and republish the exact pair even during a pause.
            if gate.is_file() {
                fs::remove_file(&gate)?;
            }
            if job.is_none() {
                worker::bind_saved_profile(cfg)?;
                if !bound_profile.is_empty() {
                    *p.lock().unwrap() = initial_progress();
                }
                bound_profile = profile.clone();
                files_for.clear();
            }
        }
        if use_it && enabled && bound_profile == profile {
            if !gate.exists() {
                worker::atomic(&gate, b"1")?;
            }
        } else if gate.exists() {
            fs::remove_file(&gate)?;
        }
        if enabled && (job.is_some() || requested || fresh) {
            foreground = busy(&db) || interactive(&db) || production_busy(root)
        }
        if !running || !enabled || foreground {
            if let Some(j) = &job {
                j.stop.store(true, Ordering::Release);
            }
        }
        if job
            .as_ref()
            .is_some_and(|j| j.handle.as_ref().unwrap().is_finished())
        {
            let mut j = job.take().unwrap();
            let stopped = j.stop.load(Ordering::Acquire);
            let res = j
                .handle
                .take()
                .unwrap()
                .join()
                .unwrap_or_else(|_| Err("Der Lernprozess wurde beendet.".into()));
            if stopped || j.cfg != *cfg {
                requested = true
            } else {
                match res {
                    Ok(()) => worker::report(&p, json!({"phase":"done","file":""})),
                    Err(e) => worker::report(&p, json!({"phase":"error","message":e,"file":""})),
                };
                last_scan = now
            }
        }
        if retry && job.is_none() {
            worker::clear_errors(&data)?;
            retry = false;
        }
        if job.is_none() && last_scan.elapsed() >= Duration::from_secs(300) {
            requested = true;
        }
        if enabled && bound_profile == profile && running && !foreground && requested && job.is_none() {
            let ctl = Arc::new(AtomicBool::new(false));
            let stop = ctl.clone();
            let progress = p.clone();
            let c = cfg.clone();
            let mine = c.clone();
            requested = false;
            last_scan = now;
            job = Some(Job {
                cfg: c,
                stop: ctl,
                handle: Some(thread::spawn(move || {
                    worker::run(mine, progress, stop).map_err(|e| e.to_string())
                })),
            });
        }
        if !ui_path.as_os_str().is_empty()
            && (fresh || snapshot.elapsed() >= Duration::from_millis(380))
        {
            let switching_model = enabled && bound_profile != profile;
            let mut status = if switching_model {
                initial_progress()
            } else {
                p.lock().unwrap().clone()
            };
            if !enabled {
                status["phase"] = json!("empty")
            } else if !running {
                status["phase"] = json!("paused")
            } else if foreground {
                status["phase"] = json!("foreground")
            }
            status["folders"] = json!(cfg.dirs);
            status["running"] = json!(running);
            status["apply"] = json!(use_it);
            status["model"] = json!(cfg.lm);
            status["synthesis"] = json!(cfg.synth);
            status["history"] = json!(include_old);
            status["enabled"] = json!(enabled);
            status["receipts"] = json!(receipts);
            if files_for != profile || files_checked.elapsed() >= Duration::from_secs(2) {
                files = training_files(cfg);
                files_for.clone_from(&profile);
                files_checked = now;
            }
            status["profile_bound"] = json!(enabled && bound_profile == profile);
            status["profile_available"] = json!(files["profile"]["state"] == "present" && (!enabled || bound_profile == profile));
            status["storage"] = files.clone();
            if switching_model {
                status["storage"]["profile"] = json!({"path":cfg.active(),"state":"unavailable"});
            }
            let text = status.to_string();
            let heartbeat = job.is_some() && last_publish.elapsed() >= Duration::from_secs(5);
            if text != prior_status || heartbeat {
                status["observed_ms"] = json!(crate::progress::now_ms());
                if worker::atomic(
                    &ui_path.join(".sioni-training-status.json"),
                    status.to_string().as_bytes(),
                )
                .is_ok()
                {
                    prior_status = text;
                    last_publish = now;
                }
            }
            snapshot = now;
        }
        if testing && root.join("exit-test").exists() {
            drop(job.take());
            break;
        }
        thread::sleep(Duration::from_millis(if enabled { 220 } else { 900 }));
    }
    Ok(())
}
