use crate::session::str_setting;
use crate::worker::{hash, report, Config, Progress, R};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn digest_ok(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn parsed(s: Option<String>) -> Value {
    s.and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or(Value::Null)
}
fn lib_song(main: &Connection, dir: &Path, id: &str) -> R<Option<(PathBuf, Value)>> {
    let row = main
        .query_row(
            "SELECT file,params,result_meta,lyrics,caption FROM songs WHERE id=?",
            [id],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .optional()?;
    Ok(row.and_then(|(file, params, meta, lyrics, caption)| {
        let path = dir.join(file?);
        let m = parsed(meta);
        let p = parsed(params);
        let mut v = json!({});
        for k in [
            "caption",
            "bpm",
            "keyscale",
            "timesignature",
            "duration",
            "vocal_language",
        ] {
            if let Some(x) = m.get(k).filter(|x| !x.is_null()).or_else(|| p.get(k)) {
                v[k] = x.clone();
            }
        }
        if text(&v, "caption").is_empty() {
            v["caption"] = p
                .get("prompt")
                .cloned()
                .or_else(|| caption.map(Value::String))
                .unwrap_or(Value::Null);
        }
        if let Some(txt) = lyrics.or_else(|| m["lyrics"].as_str().map(str::to_owned)) {
            v["lyrics"] = json!(txt);
        }
        Some((path, v))
    }))
}
// Commit the exact bytes supplied by a browser drop or microphone. The report is
// the commit marker. Incomplete transfers never appear as usable training pairs.
pub(crate) fn stage_originals(main: &mut Connection, root: &Path) -> R<()> {
    let list = {
        let mut q=main.prepare("SELECT digest,report FROM sioni_learning_reports WHERE json_type(report,'$.ticket')='text'")?;
        let rows = q
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for (id, raw) in list {
        if !digest_ok(&id) {
            continue;
        }
        let mut rec: Value = serde_json::from_str(&raw)?;
        let ticket = text(&rec, "ticket").to_string();
        let bytes = rec["size"].as_u64().unwrap_or(0);
        let dir = root.join("Originale");
        fs::create_dir_all(&dir)?;
        let dest = dir.join(&id);
        let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
        let mut size = 0u64;
        let mut sha = Sha256::new();
        {
            let mut q = main.prepare(
                "SELECT part,data FROM sioni_original_parts WHERE ticket=? ORDER BY part",
            )?;
            let mut rows = q.query([&ticket])?;
            let mut seq = 0;
            while let Some(row) = rows.next()? {
                let part: i64 = row.get(0)?;
                if part != seq {
                    break;
                }
                seq += 1;
                let data: Vec<u8> = row.get(1)?;
                size += data.len() as u64;
                sha.update(&data);
                tmp.write_all(&data)?;
            }
        }
        if size != bytes || format!("{:x}", sha.finalize()) != id {
            rec["archive_error"] =
                json!("Original unvollständig. Bitte die Aufnahme erneut übernehmen.");
        } else {
            tmp.as_file().sync_all()?;
            tmp.persist(&dest)?;
            rec["path"] = json!(dest);
        }
        rec.as_object_mut().unwrap().remove("ticket");
        let tx = main.transaction()?;
        tx.execute("UPDATE sioni_learning_reports SET report=? WHERE digest=? AND json_extract(report,'$.ticket')=?",params![rec.to_string(),id,ticket])?;
        tx.execute("DELETE FROM sioni_original_parts WHERE ticket=?", [ticket])?;
        tx.commit()?;
    }
    Ok(())
}
pub(crate) struct History {
    pub values: Value,
    pub codes: bool,
}
pub(crate) fn collect(
    c: &Config,
    db: &Connection,
    songs: &mut BTreeMap<String, PathBuf>,
    p: &Progress,
    stop: &AtomicBool,
) -> R<(HashMap<String, History>, bool)> {
    let mut hints = HashMap::new();
    let mut missing = Vec::new();
    let mut found = HashSet::new();
    if !c.history {
        return Ok((hints, true));
    }
    let main = Connection::open_with_flags(
        c.data.parent().unwrap().join("music.db"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    main.busy_timeout(std::time::Duration::from_secs(2))?;
    let dir = PathBuf::from(str_setting(&main, "songs_dir"));
    let mut legacy = BTreeMap::new();
    let mut q=main.prepare("SELECT DISTINCT json_extract(params,'$.analysis_source') FROM songs WHERE json_valid(params) AND json_type(params,'$.analysis_source')='object'")?;
    for row in q.query_map([], |r| r.get::<_, String>(0))? {
        let v: Value = serde_json::from_str(&row?)?;
        let key = if let Some(id) = v["song_id"].as_str() {
            format!("library/{id}")
        } else {
            format!("{}/{}", text(&v, "kind"), text(&v, "name"))
        };
        legacy.insert(key, v);
    }
    let mut draft_facts = HashMap::new();
    let mut q = main.prepare("SELECT id,source,facts FROM sioni_learning_drafts")?;
    for row in q.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })? {
        let (key, source, facts) = row?;
        legacy
            .entry(key.clone())
            .or_insert(serde_json::from_str(&source)?);
        draft_facts.insert(key, serde_json::from_str::<Value>(&facts)?);
    }
    let mut q = main.prepare("SELECT digest,report FROM sioni_learning_reports")?;
    for row in q.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        crate::worker::stop_if(stop)?;
        let (id, raw) = row?;
        if !digest_ok(&id) {
            continue;
        }
        let rec: Value = serde_json::from_str(&raw)?;
        let source = &rec["source"];
        let key = if let Some(song) = source["song_id"].as_str() {
            format!("library/{song}")
        } else {
            format!("{}/{}", text(source, "kind"), text(source, "name"))
        };
        if key.starts_with("library/") {
            legacy.remove(&key);
        }
        let mut paths = Vec::new();
        if let Some((path, _)) = lib_song(&main, &dir, text(source, "song_id"))? {
            paths.push(path);
        }
        if let Some(path) = rec["path"].as_str().filter(|s| !s.is_empty()) {
            paths.push(path.into());
        }
        if let Some(path) = linked(&main, &id)? {
            paths.push(path);
        }
        for path in paths {
            if !songs.contains_key(&id) && path.is_file() && hash(&path, db, stop)? == id {
                songs.insert(id.clone(), path);
            }
        }
        if songs.contains_key(&id) {
            found.insert(id.clone());
            let compatible = text(&rec, "synth") == c.synth
                && text(&rec, "lm") == c.lm
                && text(&rec["values"], "_sioni_basis") == "model";
            hints.insert(
                id,
                History {
                    values: rec["values"].clone(),
                    codes: compatible,
                },
            );
        } else {
            missing.push(json!({"id":id,"name":text(&rec,"name")}));
        }
    }
    for (key, source) in legacy {
        crate::worker::stop_if(stop)?;
        let original = lib_song(&main, &dir, text(&source, "song_id"))?;
        let mut hint = original.as_ref().map(|(_, m)| m.clone());
        if let Some(draft) = draft_facts.get(&key) {
            if let Some(caption) = draft["caption"].as_str().filter(|s| !s.trim().is_empty()) {
                hint.get_or_insert_with(|| json!({}))["caption"] = json!(caption);
            }
        }
        let path = linked(&main, &key)?.or(original.map(|(p, _)| p));
        if let Some(path) = path.filter(|p| p.is_file()) {
            let id = hash(&path, db, stop)?;
            songs.entry(id.clone()).or_insert(path);
            found.insert(id.clone());
            if let Some(h) = hint {
                hints.entry(id).or_insert(History {
                    values: h,
                    codes: false,
                });
            }
        } else {
            let name = source["title"]
                .as_str()
                .or(source["name"].as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or("Aufnahme");
            missing.push(json!({"id":key,"name":name}));
        }
    }
    report(
        p,
        json!({"history_found":found.len(),"history_missing":missing.len(),"missing_sources":missing.iter().take(40).collect::<Vec<_>>(),"unique":songs.len()}),
    );
    Ok((hints, missing.is_empty()))
}
fn linked(db: &Connection, key: &str) -> R<Option<PathBuf>> {
    Ok(db
        .query_row(
            "SELECT path FROM sioni_learning_links WHERE id=?",
            [key],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .map(PathBuf::from))
}
