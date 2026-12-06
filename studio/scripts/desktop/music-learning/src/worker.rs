use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tempfile::{NamedTempFile, TempDir};
use walkdir::WalkDir;

pub(crate) type R<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub(crate) type Progress = Arc<Mutex<Value>>;
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Config {
    pub dirs: Vec<PathBuf>,
    pub history: bool,
    pub model_dir: PathBuf,
    pub lm: String,
    pub synth: String,
    pub data: PathBuf,
    pub engine: PathBuf,
    pub device: String,
}
impl Config {
    pub(crate) fn profile(&self) -> String {
        format!("{}|{}", self.lm, self.synth)
    }
    fn binary(&self, name: &str) -> PathBuf {
        self.engine
            .join(format!("{name}{}", std::env::consts::EXE_SUFFIX))
    }
    pub(crate) fn active(&self) -> PathBuf {
        self.data.join(format!("{}.active", self.lm))
    }
}
pub(crate) fn stop_if(stop: &AtomicBool) -> R<()> {
    if stop.load(Ordering::Acquire) {
        Err("paused".into())
    } else {
        Ok(())
    }
}
pub(crate) fn report(progress: &Progress, change: Value) {
    let mut p = progress.lock().unwrap();
    for (k, v) in change.as_object().into_iter().flatten() {
        p[k] = v.clone();
    }
}
fn issue(p: &Progress, path: &Path, error: &str) {
    let mut p = p.lock().unwrap();
    p["errors"] = json!(p["errors"].as_u64().unwrap_or(0) + 1);
    let list = p["issues"].as_array_mut().unwrap();
    if list.len() >= 12 {
        list.remove(0);
    }
    list.push(json!({"path":path,"error":error.chars().rev().take(490).collect::<String>().chars().rev().collect::<String>()}));
}
pub(crate) fn atomic(path: &Path, bytes: &[u8]) -> R<()> {
    let mut tmp = NamedTempFile::new_in(path.parent().ok_or("missing parent")?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}
pub(crate) fn schema(db: &Connection) -> R<()> {
    db.execute_batch("PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,size INTEGER,stamp TEXT,digest TEXT);
    CREATE TABLE IF NOT EXISTS analysis(profile TEXT,digest TEXT,part INTEGER,data TEXT,PRIMARY KEY(profile,digest,part));
    CREATE TABLE IF NOT EXISTS complete(profile TEXT,digest TEXT,parts INTEGER,PRIMARY KEY(profile,digest));
    CREATE TABLE IF NOT EXISTS trained(profile TEXT,digest TEXT,part INTEGER,PRIMARY KEY(profile,digest,part));
    CREATE TABLE IF NOT EXISTS weights(profile TEXT PRIMARY KEY,data BLOB);
    CREATE TABLE IF NOT EXISTS failed(profile TEXT,digest TEXT,error TEXT,PRIMARY KEY(profile,digest));")?;
    Ok(())
}
pub(crate) fn clear_errors(root: &Path) -> R<()> {
    let db = Connection::open(root.join("state.sqlite"))?;
    schema(&db)?;
    db.execute("DELETE FROM failed", [])?;
    Ok(())
}
fn audio(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(OsStr::to_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "wav"
            | "wave"
            | "mp3"
            | "flac"
            | "ogg"
            | "oga"
            | "opus"
            | "m4a"
            | "m4b"
            | "m4p"
            | "aac"
            | "alac"
            | "aif"
            | "aiff"
            | "aifc"
            | "wma"
            | "ape"
            | "wv"
            | "caf"
            | "mka"
            | "mp2"
            | "mpc"
            | "ac3"
            | "dts"
            | "au"
            | "amr"
            | "weba"
            | "webm"
            | "dsf"
            | "dff"
            | "tta"
    )
}
fn allowed(entry: &walkdir::DirEntry, data: &Path) -> bool {
    if entry.path() == data || entry.file_type().is_symlink() {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if entry
            .metadata()
            .map(|m| m.file_attributes() & 0x400 != 0)
            .unwrap_or(false)
        {
            return false;
        }
    }
    true
}
pub(crate) fn hash(path: &Path, db: &Connection, stop: &AtomicBool) -> R<String> {
    let stat = fs::metadata(path)?;
    let size = stat.len();
    let stamp = stat
        .modified()?
        .duration_since(UNIX_EPOCH)?
        .as_nanos()
        .to_string();
    let key = path.to_string_lossy();
    if let Some(hit) = db
        .query_row(
            "SELECT digest FROM files WHERE path=? AND size=? AND stamp=?",
            params![key, size, stamp],
            |r| r.get(0),
        )
        .optional()?
    {
        return Ok(hit);
    }
    let mut sha = Sha256::new();
    let mut file = File::open(path)?;
    let mut buf = vec![0; 256 * 1024];
    loop {
        stop_if(stop)?;
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    let end = fs::metadata(path)?;
    if end.len() != size || end.modified()? != stat.modified()? {
        return Err("Datei wurde während des Lesens geändert.".into());
    }
    let digest = format!("{:x}", sha.finalize());
    db.execute(
        "INSERT OR REPLACE INTO files VALUES(?,?,?,?)",
        params![key, size, stamp, digest],
    )?;
    Ok(digest)
}
fn inventory(
    c: &Config,
    db: &Connection,
    p: &Progress,
    stop: &AtomicBool,
) -> R<(BTreeMap<String, PathBuf>, bool)> {
    let mut songs = BTreeMap::new();
    let mut paths = HashSet::new();
    let mut valid = true;
    let mut last_update = Instant::now() - Duration::from_secs(2);
    let data = c.data.canonicalize().unwrap_or_else(|_| c.data.clone());
    let mut roots = Vec::new();
    for dir in &c.dirs {
        match dir.canonicalize() {
            Ok(path) => roots.push(path),
            Err(e) => {
                valid = false;
                issue(p, dir, &e.to_string());
            }
        }
    }
    roots.sort_by_key(|r| r.components().count());
    let mut used = Vec::<PathBuf>::new();
    for root in roots {
        if used.iter().any(|r| root.starts_with(r)) {
            continue;
        }
        used.push(root.clone());
        for item in WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| allowed(e, &data))
        {
            stop_if(stop)?;
            let entry = match item {
                Ok(e) => e,
                Err(e) => {
                    valid = false;
                    issue(p, e.path().unwrap_or(&root), &e.to_string());
                    continue;
                }
            };
            if !entry.file_type().is_file()
                || !audio(entry.path())
                || !paths.insert(entry.path().to_owned())
            {
                continue;
            }
            if paths.len() == 1 || last_update.elapsed() >= Duration::from_millis(300) {
                report(
                    p,
                    json!({"file":entry.path(),"found":paths.len(),"unique":songs.len(),"stage":"scan"}),
                );
                last_update = Instant::now();
            }
            match hash(entry.path(), db, stop) {
                Ok(id) => {
                    songs.entry(id).or_insert_with(|| entry.into_path());
                }
                Err(e) => {
                    stop_if(stop)?;
                    valid = false;
                    issue(p, entry.path(), &e.to_string());
                }
            }
        }
    }
    report(p, json!({"found":paths.len(),"unique":songs.len()}));
    Ok((songs, valid))
}
fn child(command: &mut Command, log: &Path, p: &Progress, stop: &AtomicBool) -> R<()> {
    stop_if(stop)?;
    let writer = File::create(log)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000 | 0x00004000);
    }
    let mut child = command
        .stdin(Stdio::null())
        .env("SIONI_TRAINING_PROGRESS", "1")
        .stdout(Stdio::piped())
        .stderr(writer)
        .spawn()?;
    #[cfg(windows)]
    let _job = match crate::process_job::contain(&child) {
        Ok(h) => h,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e.into());
        }
    };
    let stdout = child.stdout.take().expect("piped engine progress");
    thread::scope(|scope| {
        scope.spawn(move || crate::progress::read_pipe(stdout, p));
        loop {
            if stop.load(Ordering::Acquire) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("paused".into());
            }
            let result = match child.try_wait() {
                Ok(v) => v,
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(e.into());
                }
            };
            if let Some(s) = result {
                if s.success() {
                    return Ok(());
                }
                let text = fs::read_to_string(log).unwrap_or_default();
                if text.lines().any(|s| {
                    s.contains("--device") && s.contains("not found")
                        || s.contains("requested learning device unavailable")
                }) {
                    return Err(
                        "Kein Vulkan-Gerät für das Training verfügbar (device not found).".into(),
                    );
                }
                let detail = text
                    .lines()
                    .filter(|l| !l.trim().is_empty())
                    .rev()
                    .take(2)
                    .collect::<Vec<_>>()
                    .join(" · ");
                return Err(format!(
                    "{} ({s}): {detail}",
                    command.get_program().to_string_lossy()
                )
                .into());
            }
            thread::sleep(Duration::from_millis(120));
        }
    })
}
fn analyze(
    c: &Config,
    db: &Connection,
    id: &str,
    path: &Path,
    hint: Option<&crate::history::History>,
    tmp: &Path,
    p: &Progress,
    stop: &AtomicBool,
) -> R<i64> {
    let profile = c.profile();
    if let Some(n) = db
        .query_row(
            "SELECT parts FROM complete WHERE profile=? AND digest=?",
            params![profile, id],
            |r| r.get(0),
        )
        .optional()?
    {
        return Ok(n);
    }
    let out = tmp.join("audio.wav");
    let req = tmp.join("models.json");
    let result = tmp.join("analysis.json");
    let log = tmp.join("engine.log");
    fs::write(
        &req,
        serde_json::to_vec(&json!({"lm_model":c.lm,"synth_model":c.synth}))?,
    )?;
    let mut part = 0i64;
    loop {
        stop_if(stop)?;
        let cached: Option<String> = db
            .query_row(
                "SELECT data FROM analysis WHERE profile=? AND digest=? AND part=?",
                params![profile, id, part],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(raw) = cached {
            let v: Value = serde_json::from_str(&raw)?;
            part += 1;
            if v["_sioni_last"] == true {
                break;
            }
            continue;
        }
        report(
            p,
            json!({"phase":"analyzing","file":path,"part":part+1,"stage":"decode","units_done":0,"units_total":0,"segment_seconds":0}),
        );
        let ff = c
            .engine
            .join("learning")
            .join(format!("ffmpeg{}", std::env::consts::EXE_SUFFIX));
        child(
            Command::new(ff)
                .args([
                    "-nostdin",
                    "-nostats",
                    "-stats_period",
                    "0.5",
                    "-progress",
                    "pipe:1",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-ss",
                    &(part * 180).to_string(),
                    "-i",
                ])
                .arg(path)
                .args([
                    "-map",
                    "0:a:0",
                    "-vn",
                    "-t",
                    "180",
                    "-ac",
                    "2",
                    "-ar",
                    "48000",
                    "-threads",
                    "2",
                    "-c:a",
                    "pcm_s16le",
                ])
                .arg(&out),
            &log,
            p,
            stop,
        )?;
        let wav = hound::WavReader::open(&out)?;
        let frames = wav.duration();
        drop(wav);
        if frames < 9600 {
            if part == 0 {
                return Err("Zu wenig Audiodaten für das Musikmodell.".into());
            }
            break;
        }
        let last = frames < 180 * 48000;
        let seconds = frames as f64 / 48000.;
        let safe = hint.filter(|h| {
            h.codes
                && part == 0
                && last
                && h.values["audio_codes"].as_str().is_some_and(|s| {
                    let mut n = 0usize;
                    s.split(',').all(|t| {
                        n += 1;
                        t.parse::<u32>().is_ok_and(|v| v < 64000)
                    }) && n >= 2
                        && (n as f64 - seconds * 5.).abs() <= 3.
                })
        });
        let meta = hint.filter(|h| {
            h.values["caption"]
                .as_str()
                .or(h.values["prompt"].as_str())
                .is_some_and(|s| !s.trim().is_empty())
        });
        let mut v = if let Some(h) = safe {
            let mut v = h.values.clone();
            v["_sioni_origin"] = json!("cached");
            v
        } else {
            let mut cmd = Command::new(c.binary("ace-understand"));
            cmd.arg("--models")
                .arg(&c.model_dir)
                .arg("--device")
                .arg(&c.device)
                .arg("--src-audio")
                .arg(&out)
                .arg("--request")
                .arg(&req)
                .arg("-o")
                .arg(&result);
            if meta.is_some() && part == 0 && last {
                cmd.arg("--codes-only");
            }
            report(
                p,
                json!({"stage":"analysis_load","units_done":0,"units_total":0,"segment_seconds":seconds}),
            );
            child(&mut cmd, &log, p, stop)?;
            let mut v: Value = serde_json::from_slice(&fs::read(&result)?)?;
            let codes = v["audio_codes"].clone();
            if let Some(h) = meta.filter(|_| part == 0 && last) {
                v = h.values.clone();
                v["audio_codes"] = codes;
                v["_sioni_origin"] = json!("original_and_metadata");
            } else {
                v["_sioni_origin"] = json!("original");
            }
            v
        };
        if v["caption"].as_str().unwrap_or("").is_empty() {
            if let Some(prompt) = v["prompt"].as_str() {
                v["caption"] = json!(prompt);
            }
        }
        if v["audio_codes"]
            .as_str()
            .filter(|s| !s.is_empty())
            .is_none()
        {
            return Err("Die Analyse hat keine Musikcodes geliefert.".into());
        }
        v["_sioni_last"] = json!(last);
        v["duration"] = json!(frames as f64 / 48000.0);
        if hash(path, db, stop)? != id {
            return Err("Die Originalaufnahme hat sich während der Analyse geändert.".into());
        }
        // Keep the original request's metadata and codes together in the private index.
        db.execute(
            "INSERT OR REPLACE INTO analysis VALUES(?,?,?,?)",
            params![profile, id, part, v.to_string()],
        )?;
        part += 1;
        if last {
            break;
        }
    }
    stop_if(stop)?;
    db.execute(
        "INSERT OR REPLACE INTO complete VALUES(?,?,?)",
        params![profile, id, part],
    )?;
    Ok(part)
}
fn trained(db: &Connection, profile: &str, id: &str, part: i64) -> R<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM trained WHERE profile=? AND digest=? AND part=?)",
        params![profile, id, part],
        |r| r.get(0),
    )?)
}
fn checkpoint(db: &Connection, profile: &str) -> R<Option<Vec<u8>>> {
    Ok(db
        .query_row(
            "SELECT data FROM weights WHERE profile=?",
            params![profile],
            |r| r.get(0),
        )
        .optional()?)
}
fn publish_profile(db: &Connection, cfg: &Config) -> R<()> {
    let target = cfg.active();
    match checkpoint(db, &cfg.profile())? {
        Some(bytes) => atomic(&target, &bytes)?,
        None if target.is_file() => fs::remove_file(target)?,
        None => {}
    }
    Ok(())
}

pub(crate) fn bind_saved_profile(cfg: &Config) -> R<()> {
    let db = Connection::open(cfg.data.join("state.sqlite"))?;
    db.busy_timeout(Duration::from_secs(2))?;
    schema(&db)?;
    publish_profile(&db, cfg)
}

fn train(
    c: &Config,
    db: &mut Connection,
    id: &str,
    path: &Path,
    parts: i64,
    tmp: &Path,
    p: &Progress,
    stop: &AtomicBool,
) -> R<()> {
    let profile = c.profile();
    let before = tmp.join("previous.gain");
    let after = tmp.join("next.gain");
    for part in 0..parts {
        stop_if(stop)?;
        if trained(db, &profile, id, part)? {
            continue;
        }
        report(
            p,
            json!({"phase":"training","file":path,"part":part+1,"stage":"lm_load","units_done":0,"units_total":0}),
        );
        let raw: String = db.query_row(
            "SELECT data FROM analysis WHERE profile=? AND digest=? AND part=?",
            params![profile, id, part],
            |r| r.get(0),
        )?;
        let req = tmp.join("track.json");
        fs::write(&req, raw)?;
        let prev = if let Some(blob) = checkpoint(db, &profile)? {
            fs::write(&before, blob)?;
            &before
        } else {
            Path::new("-")
        };
        let _ = fs::remove_file(&after);
        child(
            Command::new(c.binary("ace-learn"))
                .arg(c.model_dir.join(&c.lm))
                .arg(&req)
                .arg(prev)
                .arg(&after)
                .arg(&c.device),
            &tmp.join("engine.log"),
            p,
            stop,
        )?;
        stop_if(stop)?;
        let data = fs::read(&after)?;
        if data.len() < 24 || &data[..4] != b"SMA1" {
            return Err("Ungültiges Trainingsergebnis.".into());
        }
        let tx = db.transaction()?;
        tx.execute(
            "INSERT INTO trained VALUES(?,?,?)",
            params![profile, id, part],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO weights VALUES(?,?)",
            params![profile, data],
        )?;
        tx.commit()?;
        atomic(&c.active(), &data)?;
    }
    Ok(())
}
pub(crate) fn run(c: Config, p: Progress, stop: Arc<AtomicBool>) -> R<()> {
    report(
        &p,
        json!({"phase":"scanning","stage":"scan","units_done":0,"units_total":0,"part":0,"file":"","current":0,"processed":0,"inventory_ready":false,"file_start_ms":0,"found":0,"unique":0,"analyzed":0,"trained":0,"errors":0,"issues":[],"history_found":0,"history_missing":0,"missing_sources":[],"message":""}),
    );
    let mut db = Connection::open(c.data.join("state.sqlite"))?;
    schema(&db)?;
    let (mut songs, mut complete_scan) = inventory(&c, &db, &p, &stop)?;
    report(&p, json!({"file":"","stage":"history"}));
    let (hints, all_originals) = crate::history::collect(&c, &db, &mut songs, &p, &stop)?;
    complete_scan &= all_originals;
    let profile = c.profile();
    let previous: Vec<String> = db
        .prepare("SELECT DISTINCT digest FROM trained WHERE profile=?")?
        .query_map([&profile], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    if complete_scan && previous.iter().any(|id| !songs.contains_key(id)) {
        let tx = db.transaction()?;
        tx.execute("DELETE FROM trained WHERE profile=?", [&profile])?;
        tx.execute("DELETE FROM weights WHERE profile=?", [&profile])?;
        tx.commit()?;
    }
    publish_profile(&db, &c)?;
    // Initialize from committed work for the selected collection. A partial multipart
    // checkpoint does not count as a trained song.
    let mut known_analyses = HashSet::new();
    let mut completed = HashSet::new();
    {
        let mut stmt=db.prepare("SELECT c.digest,c.parts,COUNT(t.part) FROM complete c LEFT JOIN trained t ON t.profile=c.profile AND t.digest=c.digest WHERE c.profile=? GROUP BY c.digest,c.parts")?;
        let rows = stmt.query_map([&profile], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (id, parts, count) = row?;
            if !songs.contains_key(&id) {
                continue;
            }
            if parts > 0 && count == parts {
                completed.insert(id.clone());
            }
            known_analyses.insert(id);
        }
    }
    let mut analyzed = known_analyses.len();
    let mut finished = completed.len();
    let mut processed = finished;
    report(
        &p,
        json!({"inventory_ready":true,"unique":songs.len(),"analyzed":analyzed,"trained":finished,"processed":processed,"file":""}),
    );
    if completed.len() == songs.len() {
        return Ok(());
    }
    for model in [&c.lm, &c.synth] {
        if Path::new(model).file_name() != Some(OsStr::new(model))
            || !c.model_dir.join(model).is_file()
        {
            return Err(format!("Modell fehlt: {model}").into());
        }
    }
    let tmp = TempDir::new_in(&c.data)?;
    for (digest, path) in songs {
        stop_if(&stop)?;
        if completed.contains(&digest) {
            continue;
        }
        let prior: Option<String> = db
            .query_row(
                "SELECT error FROM failed WHERE profile=? AND digest=?",
                params![profile, digest],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(e) = prior {
            issue(&p, &path, &e);
            processed += 1;
            report(&p, json!({"processed":processed}));
            continue;
        }
        report(
            &p,
            json!({"file":path,"current":processed+1,"file_start_ms":crate::progress::now_ms(),"stage":"decode","units_done":0,"units_total":0}),
        );
        let result = analyze(
            &c,
            &db,
            &digest,
            &path,
            hints.get(&digest),
            tmp.path(),
            &p,
            &stop,
        )
        .and_then(|parts| {
            if !known_analyses.contains(&digest) {
                analyzed += 1;
            }
            report(&p, json!({"analyzed":analyzed}));
            train(&c, &mut db, &digest, &path, parts, tmp.path(), &p, &stop)
        });
        match result {
            Ok(()) => {
                finished += 1;
                report(&p, json!({"trained":finished}));
            }
            Err(e) => {
                stop_if(&stop)?;
                let err = e.to_string();
                if err.contains("available devices")
                    || err.contains("device not found")
                    || err.contains("requested learning device")
                    || err.contains("Modell fehlt")
                    || err.contains("No such file or directory (os error 2)")
                    || err.contains("os error 2)")
                {
                    return Err(err.into());
                }
                db.execute(
                    "INSERT OR REPLACE INTO failed VALUES(?,?,?)",
                    params![profile, digest, err],
                )?;
                issue(&p, &path, &err);
            }
        }
        processed += 1;
        report(&p, json!({"processed":processed}));
    }
    Ok(())
}
