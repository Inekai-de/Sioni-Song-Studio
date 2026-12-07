use crate::worker::{atomic, R};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{BufReader, Seek, Write};
use std::path::Path;
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tempfile::NamedTempFile;

pub(crate) const SCHEMA: &str = include_str!("../../../../../native/arranger.sql");

fn ticket(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
fn role(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 48
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
fn stems(root: &Path, id: Option<&str>, folder: &Path) -> R<Value> {
    let root = root.join("Produktion");
    if !root.join("music.db").is_file() {
        return Ok(json!([]));
    }
    let db = Connection::open_with_flags(root.join("music.db"), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut stmt=db.prepare("SELECT j.id,j.request,j.result,s.data FROM stem_jobs j JOIN stem_sources s ON s.id=j.source_id WHERE j.status='done' AND (?1 IS NULL OR j.id=?1) ORDER BY j.finished_at DESC")?;
    let mut rows = stmt.query([id])?;
    let mut list = Vec::new();
    while let Some(row) = rows.next()? {
        let key: String = row.get(0)?;
        if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let request: Value = serde_json::from_str(&row.get::<_, String>(1)?)?;
        let result: Value = serde_json::from_str(&row.get::<_, String>(2)?)?;
        let src: Value = serde_json::from_str(&row.get::<_, String>(3)?)?;
        let roles = result["roles"].as_array().ok_or("missingAudio")?;
        let names: Vec<&str> = roles
            .iter()
            .filter_map(Value::as_str)
            .filter(|s| role(s))
            .collect();
        if names.is_empty() || names.len() != roles.len() {
            continue;
        }
        if id.is_some() {
            let base = root.join("stems/projects");
            let dir = base.join(&key).canonicalize()?;
            if dir.parent() != Some(base.canonicalize()?.as_path()) {
                return Err("missingAudio".into());
            }
            fs::create_dir_all(folder)?;
            for name in &names {
                let path = dir.join(format!("{name}.wav"));
                if !path.symlink_metadata()?.is_file()
                    || path.canonicalize()?.parent() != Some(dir.as_path())
                {
                    return Err("missingAudio".into());
                }
                let target = folder.join(format!("{name}.wav"));
                if !target.exists() && fs::hard_link(&path, &target).is_err() {
                    let mut tmp = NamedTempFile::new_in(folder)?;
                    std::io::copy(&mut fs::File::open(&path)?, tmp.as_file_mut())?;
                    tmp.persist_noclobber(&target)?;
                }
            }
        }
        list.push(json!({"id":key,"name":request["name"].as_str().filter(|s|!s.is_empty()).or_else(||src["name"].as_str()).unwrap_or("Audio"),
            "roles":names,"start":request["start"],"song":src["song_id"]}));
    }
    Ok(Value::Array(list))
}
fn master(db: &mut Connection, folder: &Path, id: &str, v: &Value) -> R<Value> {
    let name = v["name"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.chars().count() <= 200)
        .ok_or("badProject")?;
    let size = v["bytes"]
        .as_u64()
        .filter(|n| *n > 44 && *n <= u32::MAX as u64 + 8)
        .ok_or("badProject")?;
    let req_frames = v["frames"].as_u64().ok_or("badProject")?;
    let song = id.replace('-', "");
    let final_name = format!("Sioni-Mix-{id}.wav");
    let target = folder.join(&final_name);
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM songs WHERE id=?1 AND file=?2)",
        params![song, final_name],
        |r| r.get::<_, bool>(0),
    )? && target.is_file()
    {
        return Ok(json!({"song":song}));
    }
    let mut tmp = NamedTempFile::new_in(folder)?;
    let mut n = 0u64;
    let mut hash = Sha256::new();
    {
        let mut stmt =
            db.prepare("SELECT part,data FROM sioni_studio_parts WHERE ticket=? ORDER BY part")?;
        let mut rows = stmt.query([id])?;
        let mut i = 0;
        while let Some(row) = rows.next()? {
            if row.get::<_, i64>(0)? != i {
                return Err("missingAudio".into());
            }
            let data = row.get_ref(1)?.as_blob()?;
            n += data.len() as u64;
            if n > size {
                return Err("badProject".into());
            }
            tmp.write_all(data)?;
            hash.update(data);
            i += 1;
        }
    }
    if n != size {
        return Err("missingAudio".into());
    }
    tmp.as_file_mut().rewind()?;
    let wave = hound::WavReader::new(BufReader::new(tmp.as_file()))?;
    let spec = wave.spec();
    if spec.channels != 2
        || spec.sample_rate != 48000
        || ![16, 24].contains(&spec.bits_per_sample)
        || u64::from(wave.duration()) != req_frames
    {
        return Err("badProject".into());
    }
    tmp.as_file().sync_all()?;
    let tx = db.transaction()?;
    let active = tx
        .query_row(
            "SELECT state FROM sioni_studio_requests WHERE id=?",
            [id],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    if active.as_deref() != Some("ready") {
        return Err("cancelled".into());
    }
    if target.exists() {
        let mut prior = Sha256::new();
        std::io::copy(&mut fs::File::open(&target)?, &mut prior)?;
        if prior.finalize() != hash.finalize() {
            return Err("storage".into());
        }
    } else {
        tmp.persist_noclobber(&target)?;
    }
    let seconds = req_frames as f64 / 48000.0;
    let metadata = json!({"duration":seconds,"sioni_mixdown":true,"sample_rate":48000});
    let form = json!({"duration":seconds.round() as u64,"bpm":v["bpm"].as_u64().unwrap_or(120),"prompt":name,"style":""});
    tx.execute("INSERT INTO songs(id,group_id,created_at,started_at,finished_at,status,title,caption,seed,params,result_meta,file) VALUES(?1,?1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),'done',?2,?2,0,?3,?4,?5)",params![song,name,form.to_string(),metadata.to_string(),final_name])?;
    tx.commit()?;
    Ok(json!({"song":song}))
}
fn process(root: &Path, folder: &Path) -> R<()> {
    let mut db = Connection::open(root.join("music.db"))?;
    db.busy_timeout(Duration::from_secs(5))?;
    loop {
        let next=db.query_row("SELECT id,intent,state FROM sioni_studio_requests WHERE state IN ('ready','cleanup') ORDER BY created,rowid LIMIT 1",[],
            |r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).optional()?;
        let Some((id, raw, state)) = next else {
            return Ok(());
        };
        if !ticket(&id) {
            db.execute("DELETE FROM sioni_studio_requests WHERE id=?", [id])?;
            continue;
        }
        let reply = folder.join(format!(".sioni-studio-{id}.json"));
        let files = folder.join(format!(".sioni-stems-{id}"));
        if state == "cleanup" {
            let _ = fs::remove_file(&reply);
            let _ = fs::remove_dir_all(&files);
            db.execute("DELETE FROM sioni_studio_requests WHERE id=?", [id])?;
            continue;
        }
        let intent: Value = serde_json::from_str(&raw)?;
        let result = match intent["action"].as_str() {
            Some("list") => stems(root, None, &files),
            Some("stems") => intent["id"]
                .as_str()
                .ok_or_else(|| "badProject".into())
                .and_then(|key| stems(root, Some(key), &files)),
            Some("master") => master(&mut db, folder, &id, &intent),
            _ => Err("badProject".into()),
        };
        let body = match result {
            Ok(v) => json!({"value":v}),
            Err(e) => json!({"error":e.to_string()}),
        };
        atomic(&reply, &serde_json::to_vec(&body)?)?;
        db.execute(
            "UPDATE sioni_studio_requests SET state='done' WHERE id=? AND state='ready'",
            [&id],
        )?;
    }
}
pub(crate) fn poll(
    db: &Connection,
    root: &Path,
    folder: &Path,
    job: &mut Option<JoinHandle<()>>,
) -> R<()> {
    if job.as_ref().is_some_and(|j| !j.is_finished()) {
        return Ok(());
    }
    if let Some(finished) = job.take() {
        let _ = finished.join();
    }
    let pending = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sioni_studio_requests WHERE state IN ('ready','cleanup'))",
        [],
        |r| r.get::<_, bool>(0),
    )?;
    if pending {
        let root = root.to_owned();
        let folder = folder.to_owned();
        *job = Some(thread::spawn(move || {
            let _ = process(&root, &folder);
        }));
    }
    Ok(())
}
