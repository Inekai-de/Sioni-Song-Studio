mod transport;
use crate::worker::atomic;
use rusqlite::Connection;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc::{self, Sender},
    Arc,
};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const REPO: &str = "https://github.com/Inekai-de/Sioni-Song-Studio";
const VERSION: &str = env!("CARGO_PKG_VERSION");

fn clock() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn version(s: &str) -> Option<[u32; 3]> {
    let parts: Vec<_> = s.split('.').collect();
    if parts.len() != 3
        || parts.iter().any(|p| {
            p.is_empty()
                || p.len() > 8
                || !p.bytes().all(|c| c.is_ascii_digit())
                || (p.len() > 1 && p.starts_with('0'))
        })
    {
        return None;
    }
    Some([
        parts[0].parse().ok()?,
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
    ])
}
fn parse(v: &Value) -> Result<Value, String> {
    if v["draft"] != false || v["prerelease"] != false {
        return Err("release".into());
    }
    let tag = v["tag_name"].as_str().ok_or("release")?;
    let n = tag
        .strip_prefix("sioni-v")
        .filter(|s| version(s).is_some())
        .ok_or("release")?;
    let name = format!("Sioni-Song-Studio-{n}-Setup-Windows-x64.exe");
    let url = format!("{REPO}/releases/download/{tag}/{name}");
    let asset = v["assets"]
        .as_array()
        .and_then(|list| {
            list.iter().find(|a| {
                a["name"] == name && a["state"] == "uploaded" && a["browser_download_url"] == url
            })
        })
        .ok_or("asset")?;
    let digest = asset["digest"]
        .as_str()
        .and_then(|s| s.strip_prefix("sha256:"))
        .filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or("integrity")?;
    let size = asset["size"]
        .as_u64()
        .filter(|s| *s > 0 && *s <= 8_589_934_592)
        .ok_or("asset")?;
    let body: String = v["body"]
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(16000)
        .collect();
    Ok(
        json!({"version":n,"tag":tag,"name":name,"url":url,"size":size,"sha256":digest.to_ascii_lowercase(),"notes":body}),
    )
}
fn newer(r: &Value, installed: &str) -> bool {
    match (r["version"].as_str().and_then(version), version(installed)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}
enum Message {
    Folder(PathBuf),
    Action(String, String),
}
pub(crate) struct Bridge {
    target: PathBuf,
    tx: Sender<Message>,
    cancel: Arc<AtomicBool>,
    started: u64,
}
impl Bridge {
    pub(crate) fn new(root: &Path) -> Self {
        let (tx, rx) = mpsc::channel();
        let dir = root.join("Updates");
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        std::thread::spawn(move || {
            let mut service = Service::new(dir, flag);
            while let Ok(msg) = rx.recv() {
                match msg {
                    Message::Folder(folder) => {
                        let first = service.folder.as_os_str().is_empty();
                        service.folder = folder;
                        service.publish();
                        if first && service.auto_due(clock()) {
                            service.command("check");
                        }
                    }
                    Message::Action(id, cmd) => {
                        service.state["request"] = json!(id);
                        service.command(&cmd)
                    }
                }
            }
        });
        Self {
            target: PathBuf::new(),
            tx,
            cancel,
            started: clock(),
        }
    }
    pub(crate) fn poll(&mut self, db: &mut Connection, folder: &Path) -> rusqlite::Result<()> {
        if self.target != folder {
            if self.tx.send(Message::Folder(folder.into())).is_ok() {
                self.target = folder.into();
            }
        }
        let mut stmt = db.prepare_cached(
            "SELECT id,action,issued FROM sioni_update_actions ORDER BY rowid LIMIT 16",
        )?;
        let acts = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, u64>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        for (id, cmd, issued) in acts {
            db.execute("DELETE FROM sioni_update_actions WHERE id=?", [&id])?;
            if issued < self.started || clock().saturating_sub(issued) > 90 {
                continue;
            }
            if cmd == "cancel" {
                self.cancel.store(true, Ordering::Release);
                continue;
            }
            if cmd == "download" {
                self.cancel.store(false, Ordering::Release);
            }
            let _ = self.tx.send(Message::Action(id, cmd));
        }
        Ok(())
    }
}
struct Service {
    dir: PathBuf,
    folder: PathBuf,
    cancel: Arc<AtomicBool>,
    state: Value,
    installed: String,
}
impl Service {
    fn new(dir: PathBuf, cancel: Arc<AtomicBool>) -> Self {
        let _ = fs::create_dir_all(&dir);
        let cache: Value = fs::read(dir.join("preferences.json"))
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or(Value::Null);
        let release = parse(&cache["github"]).ok().unwrap_or(Value::Null);
        let ready = release["sha256"].as_str().is_some()
            && cache["verified"] == release["sha256"]
            && newer(&release, VERSION)
            && release["name"]
                .as_str()
                .is_some_and(|n| dir.join(n).is_file());
        let phase = if ready {
            "ready"
        } else if release.is_null() {
            "idle"
        } else {
            "checked"
        };
        Self {
            dir,
            folder: PathBuf::new(),
            cancel,
            installed: VERSION.into(),
            state: json!({"phase":phase,"release":release,"verified":cache["verified"],"auto":cache["auto"].as_bool().unwrap_or(true),"attempt":cache["attempt"].as_u64().unwrap_or(0),
            "checked":cache["checked"].as_u64().unwrap_or(0),"done":0,"error":"","current":VERSION}),
        }
    }
    fn cache(&self) -> Result<(), String> {
        let r = &self.state["release"];
        let github = json!({"tag_name":r["tag"],"draft":false,"prerelease":false,"body":r["notes"],
            "assets":[{"name":r["name"],"browser_download_url":r["url"],"state":"uploaded","size":r["size"],
            "digest":format!("sha256:{}",r["sha256"].as_str().unwrap_or(""))}]});
        atomic(&self.dir.join("preferences.json"),json!({"github":github,"verified":self.state["verified"],"auto":self.state["auto"],"attempt":self.state["attempt"],"checked":self.state["checked"]}).to_string().as_bytes()).map_err(|_|"storage".into())
    }
    fn publish(&self) {
        if !self.folder.as_os_str().is_empty() {
            let _ = atomic(
                &self.folder.join(".sioni-update-status.json"),
                self.state.to_string().as_bytes(),
            );
        }
    }
    fn phase(&mut self, p: &str) {
        self.state["phase"] = json!(p);
        self.publish();
    }
    fn auto_due(&self, now: u64) -> bool {
        self.state["auto"] == true
            && now.saturating_sub(self.state["attempt"].as_u64().unwrap_or(0)) >= 86400
    }
    fn command(&mut self, cmd: &str) {
        self.state["error"] = json!("");
        if let Err(e) = self.run(cmd) {
            self.state["error"] = json!(if e == "canceled" { "" } else { &e });
            if e == "integrity" {
                self.state["verified"] = Value::Null;
                let _ = self.cache();
            }
            let phase = match (cmd, e.as_str()) {
                (_, "canceled") => "checked",
                ("install", "launch" | "network" | "transport") => "ready",
                _ => "error",
            };
            self.phase(phase);
        }
    }
    fn run(&mut self, cmd: &str) -> Result<(), String> {
        if matches!(cmd, "auto-on" | "auto-off") {
            let previous = self.state["auto"].clone();
            self.state["auto"] = json!(cmd == "auto-on");
            if let Err(e) = self.cache() {
                self.state["auto"] = previous;
                return Err(e);
            }
            self.publish();
            return Ok(());
        }
        if cmd == "check" {
            self.state["attempt"] = json!(clock());
            self.cache()?;
            self.phase("checking");
            let r = transport::release()?;
            self.state["release"] = r;
            self.state["checked"] = json!(clock());
            self.state["done"] = json!(0);
            self.cache()?;
            let r = &self.state["release"];
            let ready = newer(r, &self.installed)
                && r["sha256"] == self.state["verified"]
                && r["name"]
                    .as_str()
                    .is_some_and(|n| self.dir.join(n).is_file());
            self.phase(if ready { "ready" } else { "checked" });
            return Ok(());
        }
        // Fetch fresh release metadata before touching an executable, including after restart.
        if !matches!(cmd, "download" | "install") {
            return Ok(());
        }
        let previous = self.state["release"].clone();
        if (cmd == "install"
            && (self.state["phase"] != "ready" || self.state["verified"] != previous["sha256"]))
            || !newer(&previous, &self.installed)
        {
            return Ok(());
        }
        self.phase("verifying");
        let r = transport::release()?;
        if previous["sha256"] != r["sha256"]
            || previous["version"] != r["version"]
            || !newer(&r, &self.installed)
        {
            self.state["release"] = r;
            self.phase("checked");
            return Ok(());
        }
        let path = self.dir.join(r["name"].as_str().ok_or("asset")?);
        if cmd == "install" {
            let mut options = fs::OpenOptions::new();
            options.read(true);
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                options.share_mode(1); // FILE_SHARE_READ. Hold this file through ShellExecuteW.
            }
            let mut input = options.open(&path).map_err(|_| "storage")?;
            transport::checked_copy(
                &mut input,
                std::io::sink(),
                &r,
                &AtomicBool::new(false),
                |_| {},
            )?;
            transport::launch(&path)?;
            self.phase("launched");
            return Ok(());
        }
        self.state["done"] = json!(0);
        self.phase("downloading");
        let cancel = self.cancel.clone();
        let dir = self.dir.clone();
        transport::download(&dir, &r, &cancel, |n| {
            self.state["done"] = json!(n);
            self.publish();
        })?;
        self.state["verified"] = r["sha256"].clone();
        self.cache()?;
        self.phase("ready");
        Ok(())
    }
}
#[cfg(test)]
mod tests;
