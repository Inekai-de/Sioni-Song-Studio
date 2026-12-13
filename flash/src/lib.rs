//! Sioni Song Studio. ACE Music V1 Flash integration, private 0.1.40.
#![allow(non_snake_case)]
#![cfg_attr(all(not(windows), not(test)), allow(dead_code))]
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
mod files;
use files::write_json;
mod lyrics;
mod models;
mod render;
mod titles;
#[cfg(windows)]
mod windows;

#[no_mangle]
pub extern "system" fn SioniFlashVersion() -> u32 {
    40
}

struct Task<'a> {
    con: &'a Connection,
    root: &'a Path,
    songs: PathBuf,
    models: PathBuf,
    id: String,
    started: Instant,
}
const CANCELLED: &str = "Abgebrochen";
fn setting(con: &Connection, key: &str) -> Result<PathBuf> {
    let s: String = con.query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
        r.get(0)
    })?;
    let path = PathBuf::from(serde_json::from_str::<String>(&s)?);
    if !path.is_absolute() {
        return Err(format!("Ordner nicht verfügbar ({key}).").into());
    }
    Ok(path)
}
impl<'a> Task<'a> {
    fn new(con: &'a Connection, root: &'a Path, id: String) -> Result<Self> {
        if uuid::Uuid::parse_str(&id)?.to_string() != id {
            return Err("Ungültige Kennung".into());
        }
        let songs = setting(con, "songs_dir")?;
        if !songs.is_dir() {
            return Err("Musikordner nicht erreichbar".into());
        }
        Ok(Self {
            con,
            root,
            songs,
            models: setting(con, "models_dir").unwrap_or_default(),
            id,
            started: Instant::now(),
        })
    }
    fn check(&self) -> Result<()> {
        let cancelled: bool = self.con.query_row(
            "SELECT cancelled FROM sioni_tasks WHERE id=?1",
            [&self.id],
            |r| r.get(0),
        )?;
        if cancelled {
            return Err(CANCELLED.into());
        }
        Ok(())
    }
    fn send(&self, mut v: Value) -> std::io::Result<()> {
        v["elapsed"] = json!(self.started.elapsed().as_secs());
        write_json(&self.songs.join(format!("sioni-task-{}.json", self.id)), &v)
    }
    // Transient sharing failures while the WebView reads progress must not stop work.
    fn progress(&self, v: Value) {
        let _ = self.send(v);
    }
    fn engine(&self) -> Result<PathBuf> {
        #[cfg(test)]
        if self.root.join("fixture-engine").is_dir() {
            return Ok(self.root.join("fixture-engine"));
        }
        Ok(env::current_exe()?
            .parent()
            .ok_or("Installation fehlt")?
            .join("Produktion/engine"))
    }
    fn perform(&self, req: &Value) -> Result<Value> {
        self.check()?;
        if !self.models.is_absolute() {
            return Err("Modellordner in den Einstellungen prüfen.".into());
        }
        if req["op"] == "status" {
            return self.status();
        }
        let profile = models::find(req["profile"].as_str().unwrap_or_default())?;
        match req["op"].as_str() {
            Some("install") => {
                self.install(profile)?;
                self.status()
            }
            Some("remove") if req["confirm"] == profile.file => {
                self.remove(profile)?;
                self.status()
            }
            Some("suggest_title") => self.suggest_title(req["song"].as_str().ok_or("Song fehlt")?),
            Some("lyrics") => {
                let mut o: render::Options = serde_json::from_value(req["options"].clone())?;
                o.validate()?;
                if !o.wants_lyrics() {
                    return Err("Es ist bereits Text vorhanden.".into());
                }
                let name = self.write_lyrics(&mut o)?;
                Ok(json!({"draft":o.lyrics,"language":o.language,"seconds":o.seconds,"model":name}))
            }
            Some("generate") => {
                self.generate(profile, serde_json::from_value(req["options"].clone())?)
            }
            _ => Err("Unbekannter Flash-Auftrag.".into()),
        }
    }
    fn finish(&self, result: Result<Value>) -> Result<()> {
        let reply = match result {
            Ok(val) => json!({"state":"done","result":val}),
            Err(err) if err.to_string() == CANCELLED => {
                json!({"state":"cancelled","models":self.status().unwrap_or_default()["models"]})
            }
            Err(err) => {
                json!({"state":"error","error":err.to_string(),"models":self.status().unwrap_or_default()["models"],"dir":self.models})
            }
        };
        // State first, so that a fast renderer acknowledgement cannot be lost.
        self.con.execute(
            "UPDATE sioni_tasks SET state='finished' WHERE id=?1",
            [&self.id],
        )?;
        files::retry(
            || self.send(reply.clone()),
            &[50, 100, 200, 400, 800, 1200, 1500, 2000],
        )
        .map_err(|e| {
            format!(
                "Auftragsstatus in {} nicht schreibbar ({e})",
                self.songs.display()
            )
            .into()
        })
    }
}
fn register(con: &Connection, root: &Path) -> Result<()> {
    con.execute_batch(include_str!("route.sql"))?;
    let mut s =
        con.prepare("SELECT id FROM sioni_tasks WHERE state IN ('flash-running','flash-ready')")?;
    let ids = s
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for id in ids {
        if let Ok(task) = Task::new(con, root, id.clone()) {
            if let Some(song) = con
                .query_row(
                    "SELECT id FROM songs WHERE id=?1 AND status='done'",
                    [&id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
            {
                task.finish(Ok(json!({"song":song})))?;
            } else {
                task.finish(Err(
                    "Sitzung beendet. Auftrag bei Bedarf neu starten.".into()
                ))?
            }
        } else {
            con.execute("UPDATE sioni_tasks SET state='finished' WHERE id=?1", [id])?;
        }
    }
    Ok(())
}
fn one(con: &Connection, root: &Path) -> Result<bool> {
    let next = con
        .query_row(
            "SELECT id,intent FROM sioni_tasks WHERE state='flash-ready' ORDER BY rowid LIMIT 1",
            [],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?;
    let Some((id, intent)) = next else {
        return Ok(false);
    };
    if con.execute(
        "UPDATE sioni_tasks SET state='flash-running' WHERE id=?1 AND state='flash-ready'",
        [&id],
    )? != 1
    {
        return Ok(true);
    }
    let task = match Task::new(con, root, id.clone()) {
        Ok(t) => t,
        Err(e) => {
            con.execute("UPDATE sioni_tasks SET state='finished' WHERE id=?1", [&id])?;
            return Err(e);
        }
    };
    let val = serde_json::from_str::<Value>(&intent)
        .map_err(Into::into)
        .and_then(|v| task.perform(&v));
    task.finish(val)?;
    Ok(true)
}
#[cfg(windows)]
fn serve() -> Result<()> {
    let root = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA")?)
        .join("de.sioni.songstudio");
    let path = root.join("music.db");
    while !path.is_file() {
        thread::sleep(Duration::from_secs(1))
    }
    let lock = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(root.join("flash-session.lock"))?;
    if lock.try_lock().is_err() {
        return Ok(());
    }
    let con = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    con.busy_timeout(Duration::from_secs(4))?;
    while !con.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='sioni_tasks')",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        thread::sleep(Duration::from_millis(300))
    }
    register(&con, &root)?;
    let mut last = -1;
    loop {
        let revision: i64 = con.query_row("PRAGMA data_version", [], |r| r.get(0))?;
        if last != revision {
            last = revision;
            loop {
                match one(&con, &root) {
                    Ok(false) => break,
                    Ok(true) => {}
                    Err(e) => {
                        let _ = fs::write(root.join("flash-error.log"), e.to_string());
                        last = -1;
                        break;
                    }
                }
            }
        }
        thread::sleep(Duration::from_millis(360))
    }
}

struct Process {
    child: Child,
    #[cfg(windows)]
    _job: windows::Job,
}
impl Process {
    fn spawn(cmd: &mut Command, log: bool) -> Result<Self> {
        Self::start(cmd, log, false)
    }
    fn start(cmd: &mut Command, log: bool, _low_priority: bool) -> Result<Self> {
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(if log { Stdio::piped() } else { Stdio::null() });
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000 | if _low_priority { 0x4000 } else { 0 });
        }
        #[allow(unused_mut)]
        let mut child = cmd.spawn()?;
        #[cfg(windows)]
        let _job = match windows::Job::watch(&child) {
            Ok(j) => j,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };
        Ok(Self {
            child,
            #[cfg(windows)]
            _job,
        })
    }
}
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests;
