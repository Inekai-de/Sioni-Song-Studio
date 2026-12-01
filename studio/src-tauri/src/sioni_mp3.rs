//! Download the selected recording with its current front cover in the actual MP3.
use crate::{
    audio_export::{self, AudioFormat},
    db::safe_song_path,
    error::{message, Error, Result},
    exports::clean_name,
    sioni_library, sioni_session,
    state::AppState,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, BufWriter},
    path::{Path, PathBuf},
};
use tokio_util::sync::CancellationToken;

mod front_cover;
#[derive(Deserialize)]
struct Request {
    ticket: String,
    kind: String,
    destination: PathBuf,
    format: String,
    id: Option<String>,
    folder: Option<String>,
}
struct Track {
    id: String,
    file: String,
    title: String,
    meta: Option<String>,
}
fn tracks(db: &Connection, q: &Request) -> Result<Vec<Track>> {
    let mut list=db.prepare("SELECT id,file,coalesce(nullif(title,''),caption),result_meta FROM songs WHERE status='done' AND audio_missing=0 AND file IS NOT NULL AND (?1 IS NULL OR id=?1) AND (?2='' OR folder_id=?2 OR (?2='none' AND (folder_id IS NULL OR folder_id NOT IN (SELECT id FROM folders)))) ORDER BY created_at,rowid")?;
    let rows = list.query_map(
        params![
            q.id,
            if q.id.is_some() {
                ""
            } else {
                q.folder.as_deref().unwrap_or("")
            }
        ],
        |r| {
            Ok(Track {
                id: r.get(0)?,
                file: r.get(1)?,
                title: r.get(2)?,
                meta: r.get(3)?,
            })
        },
    )?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}
fn picture(primary: &Path, dir: &Path, ticket: &str, song: &Track) -> Result<Option<Vec<u8>>> {
    let db = sioni_library::connection(primary)?;
    let mut q = db.prepare(
        "SELECT part,data FROM sioni_export_art WHERE ticket=?1 AND song=?2 ORDER BY part",
    )?;
    let mut chunks = q.query(params![ticket, song.id])?;
    let mut data = String::new();
    let mut next = 0;
    while let Some(row) = chunks.next()? {
        let part: i64 = row.get(0)?;
        let chunk: String = row.get(1)?;
        if part != next || chunk.len() > 48000 || data.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err(message("Ungültiges Cover."));
        }
        data.push_str(&chunk);
        next += 1;
    }
    if !data.is_empty() {
        return Ok(Some(
            STANDARD
                .decode(&data)
                .map_err(|_| message("Ungültige Bilddaten."))?,
        ));
    }
    let has_cover = song
        .meta
        .as_ref()
        .and_then(|v| serde_json::from_str::<Value>(v).ok())
        .is_some_and(|v| v.get("cover_art").is_some_and(Value::is_object));
    if has_cover {
        let p = safe_song_path(dir, &format!("{}.cover.png", song.id))?;
        if p.metadata()?.len() > 12 * 1024 * 1024 {
            return Err(message("Cover ist zu groß."));
        }
        return Ok(Some(fs::read(p)?));
    }
    Ok(None)
}
pub(super) async fn export(
    state: &AppState,
    v: &Value,
    cancel: &CancellationToken,
) -> Result<Value> {
    let q: Request = serde_json::from_value(v.clone())?;
    uuid::Uuid::parse_str(&q.ticket).map_err(|_| message("Ungültiger Exportauftrag."))?;
    let archive = q.kind == "zip";
    if !(archive && q.id.is_none() || q.kind == "audio" && q.id.is_some()) {
        return Err(message("Ungültige Songauswahl."));
    }
    let extension = if archive { "zip" } else { "mp3" };
    if !q.destination.is_absolute()
        || !q
            .destination
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case(extension))
    {
        return Err(message("Bitte einen passenden Dateinamen wählen."));
    }
    let format = match q.format.as_str() {
        "mp3-128" => AudioFormat::Mp3_128,
        "mp3" => AudioFormat::Mp3,
        "mp3-320" => AudioFormat::Mp3_320,
        "original" => AudioFormat::Original,
        _ => return Err(message("Ungültiges MP3-Format.")),
    };
    let root = state
        .db
        .root
        .parent()
        .ok_or_else(|| message("Musikbibliothek fehlt."))?;
    let primary = root.join("music.db");
    let dir = sioni_session::song_dir(&primary)?;
    let list = tracks(&sioni_library::connection(&primary)?, &q)?;
    if list.is_empty() {
        return Err(message("Keine fertigen Songs in dieser Auswahl."));
    }
    let parent = q
        .destination
        .parent()
        .ok_or_else(|| message("Zielordner fehlt."))?;
    let output = tempfile::NamedTempFile::new_in(parent)?;
    let work = tempfile::tempdir_in(parent)?;
    let mut entries = Vec::new();
    let mut names = HashSet::new();
    for (index, song) in list.into_iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(Error::Cancelled);
        }
        let original = safe_song_path(&dir, &song.file)?;
        if original.canonicalize()? == q.destination.canonicalize().unwrap_or_default() {
            return Err(message(
                "Bitte eine andere Datei als die Originalaufnahme wählen.",
            ));
        }
        let meta = song
            .meta
            .as_deref()
            .and_then(|s| serde_json::from_str::<Value>(s).ok());
        let provenance = meta.as_ref().and_then(crate::audio_provenance::comment);
        let converted = audio_export::convert_audio(
            &state.resources,
            &state.db.root,
            &song.id,
            &original,
            format,
            cancel,
            provenance,
        )
        .await?;
        let ext = converted
            .extension()
            .and_then(|x| x.to_str())
            .unwrap_or("wav")
            .to_ascii_lowercase();
        let base = clean_name(&song.title);
        let mut name = format!("{base}.{ext}");
        let mut duplicate = 1;
        while !names.insert(name.to_lowercase()) {
            duplicate += 1;
            name = format!("{base} ({duplicate}).{ext}");
        }
        if ext == "mp3" {
            let target = if archive {
                work.path().join(format!("{index}.mp3"))
            } else {
                output.path().to_owned()
            };
            let (primary, dir, ticket) = (primary.clone(), dir.clone(), q.ticket.clone());
            let file = tokio::task::spawn_blocking(move || -> Result<PathBuf> {
                let image = picture(&primary, &dir, &ticket, &song)?;
                fs::copy(converted, &target)?;
                front_cover::write(&target, &song.title, image.as_deref()).map_err(|e| {
                    message(format!("MP3-Cover konnte nicht gespeichert werden. {e}"))
                })?;
                Ok(target)
            })
            .await
            .map_err(|e| message(e.to_string()))??;
            entries.push((name, file));
        } else if archive {
            entries.push((name, converted));
        } else {
            return Err(message("Diese Aufnahme ist keine MP3."));
        }
    }
    let destination = q.destination;
    let token = cancel.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        if archive {
            let mut writer = zip::ZipWriter::new(BufWriter::new(output.reopen()?));
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            for (name, file) in entries {
                if token.is_cancelled() {
                    return Err(Error::Cancelled);
                }
                writer
                    .start_file(name, options)
                    .map_err(|e| message(e.to_string()))?;
                io::copy(&mut File::open(file)?, &mut writer)?;
            }
            use std::io::Write;
            writer
                .finish()
                .map_err(|e| message(e.to_string()))?
                .flush()?;
        }
        if token.is_cancelled() {
            return Err(Error::Cancelled);
        }
        output.as_file().sync_all()?;
        output.persist(destination).map_err(|e| e.error)?;
        drop(work);
        Ok(())
    })
    .await
    .map_err(|e| message(e.to_string()))??;
    Ok(json!({"saved":true}))
}
