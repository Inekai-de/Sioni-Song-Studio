CREATE TABLE IF NOT EXISTS sioni_song_revisions (
  revision INTEGER PRIMARY KEY AUTOINCREMENT, song_id TEXT NOT NULL UNIQUE
);
CREATE TRIGGER IF NOT EXISTS sioni_song_revision_insert AFTER INSERT ON songs
BEGIN INSERT OR REPLACE INTO sioni_song_revisions(song_id) VALUES(NEW.id); END;
CREATE TRIGGER IF NOT EXISTS sioni_song_revision_update
AFTER UPDATE OF lyrics,caption,title,params,result_meta,seed,engine,file,status,started_at,finished_at,audio_missing ON songs
BEGIN INSERT OR REPLACE INTO sioni_song_revisions(song_id) VALUES(NEW.id); END;
CREATE TRIGGER IF NOT EXISTS sioni_song_revision_delete AFTER DELETE ON songs
BEGIN DELETE FROM sioni_song_revisions WHERE song_id=OLD.id; END;

CREATE VIEW IF NOT EXISTS sioni_library_rows AS
SELECT kind,s.rowid AS ord,s.id,s.group_id,s.created_at,s.started_at,s.finished_at,s.status,s.message,s.title,
       CASE WHEN kind=1 THEN substr(s.caption,1,160) ELSE s.caption END AS caption,s.caption AS full_caption,
       CASE WHEN kind=0 THEN s.lyrics END AS lyrics,s.lyrics AS hay,s.seed,
       CASE WHEN kind=1 THEN json_object('_sioni_i',coalesce(r.revision,0))
            ELSE s.params END AS params,
       CASE WHEN kind=0 THEN s.result_meta END AS result_meta,s.engine,s.file,s.favorite,s.folder_id,s.audio_missing,
       0 AS variant_index,1 AS variant_count
FROM songs s LEFT JOIN sioni_song_revisions r ON r.song_id=s.id CROSS JOIN (SELECT 0 AS kind UNION ALL SELECT 1) modes;
