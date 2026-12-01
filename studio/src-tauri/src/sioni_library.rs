//! Exchange completed recordings by ID. Each engine owns its own active queue.
use crate::{
    db::Database,
    error::{message, Result},
};
use rusqlite::{params, Connection, TransactionBehavior};
use std::path::Path;

pub const FIELDS: &str = "id,group_id,created_at,finished_at,status,message,title,caption,lyrics,seed,params,result_meta,engine,file,favorite,folder_id,started_at,audio_missing";
const LOCAL_TABLES: &str = "CREATE TABLE IF NOT EXISTS sioni_links(id TEXT PRIMARY KEY, origin TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sioni_open(seq INTEGER PRIMARY KEY AUTOINCREMENT, intent TEXT NOT NULL);";
const MODEL_SETTINGS: &str = "'models_dir','songs_dir','lm_model','model_provider','synthesis_model','dit','lm_device','setup_complete','mode','vae_chunk','timeout_minutes'";

pub fn catalog(root: &Path) -> Result<Database> {
    let db = Database::sioni_catalog(root)?;
    db.lock().execute_batch(LOCAL_TABLES)?;
    Ok(db)
}
fn bind(con: &Connection, db: &Path) -> Result<()> {
    con.execute(
        "ATTACH DATABASE ?1 AS studio",
        [db.to_string_lossy().as_ref()],
    )?;
    Ok(())
}
/// A finished source can be read by either engine. File and folder names always
/// come from studio records. No IPC caller can supply a filesystem path.
pub fn prepare(
    db: &Database,
    primary: &Path,
    song: Option<&str>,
    _intent: Option<&str>,
) -> Result<()> {
    let mut con = db.lock();
    bind(&con, primary)?;
    let result = (|| -> Result<()> {
        let tx = con.transaction_with_behavior(TransactionBehavior::Immediate)?;
        // Folders are shared with the main library. Model choices are independent after first setup.
        let initialized:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM settings WHERE key='sioni_workspace_configured')",[], |r|r.get(0))?;
        let keys=if initialized {"'models_dir','songs_dir','setup_complete'"} else {MODEL_SETTINGS};
        tx.execute(&format!("INSERT OR REPLACE INTO settings(key,value) SELECT key,value FROM studio.settings WHERE key IN ({keys})"),[])?;
        tx.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('sioni_workspace_configured','true')",[])?;

        tx.execute("INSERT OR IGNORE INTO folders(id,name,created_at) SELECT id,name,created_at FROM studio.folders",[])?;
        if let Some(id) = song {
            let completed:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM studio.songs WHERE id=?1 AND status='done' AND audio_missing=0 AND file IS NOT NULL)",[id],|r|r.get(0))?;
            if !completed {
                return Err(message("Die Aufnahme ist nicht verfügbar."));
            }
            tx.execute(&format!("INSERT OR IGNORE INTO songs({FIELDS}) SELECT {FIELDS} FROM studio.songs WHERE id=?1"),[id])?;
            tx.execute(
                "INSERT OR IGNORE INTO sioni_links VALUES(?1,'library')",
                [id],
            )?;
            // Song IDs persist across renames. Retain the derived stem project links.
            tx.execute("UPDATE songs SET (title,caption,lyrics,file,params,favorite,folder_id)=(SELECT title,caption,lyrics,file,params,favorite,folder_id FROM studio.songs WHERE id=?1) WHERE id=?1",[id])?;
        }
        tx.commit()?;
        Ok(())
    })();
    con.execute_batch("DETACH DATABASE studio")?;
    result
}
// data_version observes other connections, total_changes observes the shared worker connection.
// Capture the watermark under the same lock as publication so a worker finishing just
// after the commit is always noticed on the next poll.
pub type Revision = (i64, u64);

pub fn publish(db: &Database, primary: &Path, previous: Option<Revision>) -> Result<(usize, Revision)> {
    let mut con = db.lock();
    let version = con.query_row("PRAGMA main.data_version", [], |row| row.get::<_, i64>(0))?;
    let current = (version, con.total_changes());
    if previous == Some(current) {
        return Ok((0, current));
    }
    bind(&con, primary)?;
    let result = (|| -> Result<usize> {
        let tx = con.transaction_with_behavior(TransactionBehavior::Immediate)?;
        // An imported source or a previously published take is never resurrected.
        let eligible="output_kind='audio' AND NOT EXISTS(SELECT 1 FROM sioni_links WHERE sioni_links.id=songs.id)";
        let output=FIELDS.replace("finished_at,status,message","finished_at,CASE status WHEN 'queued' THEN 'sioni-queued' WHEN 'running' THEN 'sioni-running' ELSE status END,message")
            .replace("params,result_meta","CASE WHEN json_extract(params,'$.model_selection.provider')='stable-audio-3' THEN json_set(params,'$.song_engine','stable-audio') ELSE params END,result_meta");
        let mut count=tx.execute(&format!("INSERT INTO studio.songs({FIELDS}) SELECT {output} FROM main.songs WHERE {eligible} ON CONFLICT(id) DO NOTHING"),[])?;
        tx.execute(&format!("INSERT OR IGNORE INTO sioni_links(id,origin) SELECT id,'production' FROM songs WHERE {eligible}"),[])?;
        count+=tx.execute("UPDATE studio.songs AS target SET
              status=CASE src.status WHEN 'queued' THEN 'sioni-queued' WHEN 'running' THEN 'sioni-running' ELSE src.status END,
              message=src.message,started_at=src.started_at,finished_at=src.finished_at,file=src.file,engine=src.engine,
              title=COALESCE(NULLIF(target.title,''),src.title),caption=src.caption,lyrics=src.lyrics,
              result_meta=src.result_meta,audio_missing=src.audio_missing
            FROM main.songs AS src JOIN main.sioni_links l ON l.id=src.id AND l.origin='production'
            WHERE target.id=src.id AND (target.status IN ('sioni-running','sioni-queued') OR (target.status IN ('error','cancelled') AND src.status IN ('running','queued')))
            AND (target.status!=CASE src.status WHEN 'queued' THEN 'sioni-queued' WHEN 'running' THEN 'sioni-running' ELSE src.status END OR target.message IS NOT src.message OR target.started_at IS NOT src.started_at)",[])?;
        count+=tx.execute("UPDATE studio.songs AS original SET result_meta=json_set(COALESCE(original.result_meta,'{}'),'$.cover_art',json_extract(p.result_meta,'$.cover_art')) FROM main.songs p WHERE original.id=p.id AND json_type(p.result_meta,'$.cover_art')='object' AND json_type(original.result_meta,'$.cover_art') IS NULL",[])?;
        tx.commit()?;
        Ok(count)
    })();
    con.execute_batch("DETACH DATABASE studio")?;
    Ok((result?, (version, con.total_changes())))
}
pub fn publish_cover(db: &Database, primary: &Path, id: &str) -> Result<()> {
    let meta = db.song(id)?.result_meta.unwrap_or_default();
    let provenance = meta
        .get("cover_art")
        .ok_or_else(|| message("Cover fehlt."))?;
    let conn = connection(primary)?;
    if conn.execute("UPDATE songs SET result_meta=json_set(COALESCE(result_meta,'{}'),'$.cover_art',json(?2)) WHERE id=?1 AND status='done'",params![id,provenance.to_string()])?==0 {
        return Err(message("Die Aufnahme wurde entfernt."));
    }
    Ok(())
}
pub fn connection(path: &Path) -> Result<Connection> {
    let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(conn)
}

#[cfg(test)]
mod publication_tests {
    use super::*;

    #[test]
    fn a_completion_between_polls_is_visible_without_another_generation() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let main_dir = temp.path().join("main");
        let main = catalog(&main_dir)?;
        let primary = main_dir.join("music.db");
        let worker = catalog(&temp.path().join("worker"))?;
        for (i, mode) in ["auto", "fixed"].into_iter().enumerate() {
            let id = format!("take-{i}");
            let params = serde_json::json!({"duration":265,"duration_mode":mode,"model_selection":{"provider":"stable-audio-3"}});
            worker.lock().execute("INSERT INTO songs(id,group_id,created_at,status,caption,seed,params,message) VALUES(?1,?1,'2026-12-01','running','Meditation',21,?2,'Saving audio')",params![id,params.to_string()])?;
            let (_, saving) = publish(&worker, &primary, None)?;
            let status = || main.lock().query_row("SELECT status FROM songs WHERE id=?1",[&id],|r|r.get::<_,String>(0));
            assert_eq!(status()?, "sioni-running");
            worker.lock().execute("UPDATE songs SET status='done',message=NULL,file='meditation.wav',result_meta='{\"duration\":265}',title='Meditation' WHERE id=?1",[&id])?;
            let (changed, done) = publish(&worker, &primary, Some(saving))?;
            assert!(changed > 0);
            assert_eq!(status()?, "done");
            assert_eq!(main.lock().query_row("SELECT file FROM songs WHERE id=?1",[&id],|r|r.get::<_,String>(0))?,"meditation.wav");
            assert_eq!(publish(&worker,&primary,Some(done))?, (0,done));
            main.lock().execute("DELETE FROM songs WHERE id=?1",[&id])?;
            publish(&worker,&primary,None)?;
            assert!(matches!(status(),Err(rusqlite::Error::QueryReturnedNoRows)));
        }
        Ok(())
    }
}
