CREATE TABLE IF NOT EXISTS sioni_tasks (
  id TEXT PRIMARY KEY, intent TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sioni_tasks_state ON sioni_tasks(state, created_at);
CREATE TRIGGER IF NOT EXISTS sioni_submit_production
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-production/*'
BEGIN
  SELECT CASE WHEN length(NEW.name) != 36 OR length(NEW.id)>65536 OR NOT json_valid(substr(NEW.id,19))
    THEN RAISE(ABORT,'invalid_studio_request') END;
  INSERT INTO sioni_tasks(id,intent) VALUES(NEW.name,substr(NEW.id,19)) ON CONFLICT(id) DO NOTHING;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_cancel_production
BEFORE INSERT ON folders WHEN NEW.id='@sioni-task-cancel'
BEGIN
  UPDATE sioni_tasks SET cancelled=1 WHERE id=NEW.name;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_ack_production
BEFORE INSERT ON folders WHEN NEW.id='@sioni-task-read'
BEGIN
  UPDATE sioni_tasks SET state='ack' WHERE id=NEW.name AND state='finished';
  SELECT RAISE(IGNORE);
END;

CREATE TABLE IF NOT EXISTS sioni_analyzed_jobs (group_id TEXT PRIMARY KEY, source TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS sioni_analysis_register BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-analysis/*'
BEGIN
  SELECT CASE WHEN length(NEW.id)>4096 OR NOT json_valid(substr(NEW.id,17)) THEN RAISE(ABORT,'invalid_analysis_source') END;
  INSERT OR REPLACE INTO sioni_analyzed_jobs VALUES(NEW.name,substr(NEW.id,17),unixepoch());
  DELETE FROM sioni_analyzed_jobs WHERE created<unixepoch()-86400;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_analysis_finish BEFORE INSERT ON folders WHEN NEW.id='@sioni-analysis-done'
BEGIN
  DELETE FROM sioni_analyzed_jobs WHERE group_id=NEW.name;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_analysis_song AFTER INSERT ON songs
WHEN EXISTS(SELECT 1 FROM sioni_analyzed_jobs WHERE group_id=NEW.group_id)
BEGIN
  UPDATE songs SET params=json_set(params,'$.analysis_source',json((SELECT source FROM sioni_analyzed_jobs WHERE group_id=NEW.group_id))) WHERE id=NEW.id;
END;

CREATE TABLE IF NOT EXISTS sioni_export_art(
  ticket TEXT NOT NULL, song TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()), PRIMARY KEY(ticket,song,part)
);
CREATE INDEX IF NOT EXISTS sioni_export_art_expiry ON sioni_export_art(created);
CREATE TRIGGER IF NOT EXISTS sioni_stage_export_art BEFORE INSERT ON folders
WHEN NEW.id GLOB '@sioni-export-art/*' BEGIN
  SELECT CASE WHEN length(NEW.id)>65536 OR NOT json_valid(substr(NEW.id,19)) OR length(NEW.name)>128
    THEN RAISE(ABORT,'invalid_export_art') END;
  INSERT OR REPLACE INTO sioni_export_art(ticket,song,part,data)
    SELECT json_extract(v,'$.ticket'),NEW.name,json_extract(v,'$.part'),json_extract(v,'$.data')
    FROM (SELECT substr(NEW.id,19) v)
    WHERE length(json_extract(v,'$.ticket'))=36 AND json_extract(v,'$.part') BETWEEN 0 AND 96;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_clear_export_art BEFORE INSERT ON folders
WHEN NEW.id='@sioni-export-clear' BEGIN
  DELETE FROM sioni_export_art WHERE ticket=NEW.name OR created<unixepoch()-86400;
  SELECT RAISE(IGNORE);
END;

CREATE TABLE IF NOT EXISTS sioni_length_requests(group_id TEXT PRIMARY KEY,mode TEXT NOT NULL,seconds INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS sioni_length_register BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-length/*' BEGIN
  INSERT OR REPLACE INTO sioni_length_requests SELECT NEW.name,json_extract(v,'$.mode'),json_extract(v,'$.seconds'),unixepoch() FROM (SELECT substr(NEW.id,15) v) WHERE json_extract(v,'$.mode') IN ('fixed','auto') AND json_extract(v,'$.seconds') BETWEEN 1 AND 900;
  DELETE FROM sioni_length_requests WHERE created<unixepoch()-86400;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_length_clear BEFORE INSERT ON folders WHEN NEW.id='@sioni-length-done' BEGIN
  DELETE FROM sioni_length_requests WHERE group_id=NEW.name; SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_length_bind AFTER INSERT ON songs WHEN EXISTS(SELECT 1 FROM sioni_length_requests WHERE group_id=NEW.group_id) BEGIN
  UPDATE songs SET params=json_set(params,'$.duration_mode',l.mode,'$.target_seconds',l.seconds) FROM sioni_length_requests l WHERE id=NEW.id AND l.group_id=NEW.group_id;
END;
CREATE TRIGGER IF NOT EXISTS sioni_length_by_id BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-length-id/*' BEGIN
  UPDATE songs SET params=json_set(params,'$.duration_mode',json_extract(substr(NEW.id,18),'$.mode'),'$.target_seconds',json_extract(substr(NEW.id,18),'$.seconds')) WHERE id=NEW.name AND json_type(params,'$.duration_mode') IS NULL AND json_extract(substr(NEW.id,18),'$.mode') IN ('auto','fixed') AND json_extract(substr(NEW.id,18),'$.seconds') BETWEEN 1 AND 900;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_length_ready AFTER UPDATE OF status,params ON songs WHEN NEW.status='done' AND json_extract(NEW.params,'$.duration_mode')='fixed' AND json_type(NEW.result_meta,'$.fixed_length') IS NULL AND NEW.file IS NOT NULL AND NEW.audio_missing=0 BEGIN
  UPDATE songs SET status='sioni-fitting',message='Ziellänge wird angepasst' WHERE id=NEW.id;
  INSERT INTO sioni_tasks(id,intent) VALUES(lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),json_object('action','duration-fit','song',NEW.id));
END;

-- Runs when the desktop opens its catalog, before any saved LAN setting can be restored.
DELETE FROM settings WHERE key IN ('phone_access','phone_access_token');

-- The shared library owns automatic artwork for completed recordings from every engine.
CREATE TABLE IF NOT EXISTS sioni_cover_preference(singleton INTEGER PRIMARY KEY CHECK(singleton=1),since TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sioni_owned_covers(song TEXT PRIMARY KEY);
CREATE UNIQUE INDEX IF NOT EXISTS sioni_auto_cover_once ON sioni_tasks(json_extract(intent,'$.song'))
  WHERE json_valid(intent) AND json_extract(intent,'$.action')='cover' AND json_extract(intent,'$.automatic')=1 AND cancelled=0;
CREATE VIEW IF NOT EXISTS sioni_missing_auto_covers AS
  SELECT s.id,s.finished_at,s.created_at
    FROM songs s
    WHERE s.status='done' AND s.audio_missing=0 AND nullif(s.file,'') IS NOT NULL
      AND json_extract(s.result_meta,'$.cover_art') IS NULL
      AND NOT EXISTS(SELECT 1 FROM sioni_owned_covers o WHERE o.song=s.id);
CREATE VIEW IF NOT EXISTS sioni_auto_cover_request AS SELECT id FROM songs WHERE 0;
CREATE TRIGGER IF NOT EXISTS sioni_queue_auto_cover INSTEAD OF INSERT ON sioni_auto_cover_request
BEGIN
  INSERT OR IGNORE INTO sioni_tasks(id,intent)
    SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
           json_object('action','cover','song',NEW.id,'automatic',json('true'))
    WHERE NOT EXISTS(SELECT 1 FROM sioni_tasks WHERE json_valid(intent) AND json_extract(intent,'$.action')='cover'
           AND json_extract(intent,'$.automatic')=1 AND cancelled=0 AND json_extract(intent,'$.song')=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS sioni_set_cover_preference BEFORE INSERT ON folders WHEN NEW.id='@sioni-cover-preference' BEGIN
  DELETE FROM sioni_cover_preference WHERE NEW.name='off';
  UPDATE sioni_tasks SET cancelled=1 WHERE NEW.name='off' AND state IN ('working','queued') AND json_extract(intent,'$.automatic')=1;
  INSERT INTO sioni_cover_preference(singleton,since) SELECT 1,NEW.name WHERE julianday(NEW.name) IS NOT NULL
    ON CONFLICT(singleton) DO UPDATE SET since=excluded.since WHERE since<>excluded.since;
  INSERT INTO sioni_auto_cover_request(id) SELECT id FROM sioni_missing_auto_covers
    WHERE julianday(COALESCE(finished_at,created_at))>=julianday(NEW.name);
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_cover_done_update AFTER UPDATE OF status,file ON songs
WHEN NEW.status='done' AND (OLD.status IS NOT NEW.status OR OLD.file IS NOT NEW.file)
  AND EXISTS(SELECT 1 FROM sioni_cover_preference) BEGIN
  INSERT INTO sioni_auto_cover_request SELECT id FROM sioni_missing_auto_covers WHERE id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS sioni_cover_done_insert AFTER INSERT ON songs
WHEN NEW.status='done' AND EXISTS(SELECT 1 FROM sioni_cover_preference) BEGIN
  INSERT INTO sioni_auto_cover_request SELECT id FROM sioni_missing_auto_covers WHERE id=NEW.id
   AND EXISTS(SELECT 1 FROM sioni_cover_preference WHERE julianday(COALESCE(NEW.finished_at,NEW.created_at,'now'))>=julianday(since));
END;
CREATE TRIGGER IF NOT EXISTS sioni_mark_owned_cover BEFORE INSERT ON folders WHEN NEW.id='@sioni-cover-owned' BEGIN
  INSERT OR IGNORE INTO sioni_owned_covers SELECT value FROM json_each(NEW.name) WHERE type='text';
  UPDATE sioni_tasks SET cancelled=1 WHERE state IN ('working','queued') AND json_extract(intent,'$.automatic')=1
    AND json_extract(intent,'$.song') IN (SELECT value FROM json_each(NEW.name));
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_forget_auto_cover AFTER DELETE ON songs BEGIN
  DELETE FROM sioni_owned_covers WHERE song=OLD.id;
  UPDATE sioni_tasks SET cancelled=1 WHERE json_extract(intent,'$.automatic')=1 AND json_extract(intent,'$.song')=OLD.id AND state IN ('working','queued');
END;

CREATE TABLE IF NOT EXISTS sioni_lyric_work(song TEXT PRIMARY KEY, retry_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS sioni_lyric_retry ON sioni_lyric_work(retry_at);
CREATE VIEW IF NOT EXISTS sioni_vocal_recordings AS
  SELECT id FROM songs WHERE status='done' AND audio_missing=0 AND nullif(file,'') IS NOT NULL
    AND COALESCE(json_extract(params,'$.instrumental'),0)=0
    AND COALESCE(NULLIF(trim(json_extract(result_meta,'$.lyrics')),''),NULLIF(trim(lyrics),''),NULLIF(trim(json_extract(params,'$.lyrics')),'')) IS NOT NULL;
CREATE VIEW IF NOT EXISTS sioni_next_lyric AS
  SELECT song FROM sioni_lyric_work WHERE retry_at<=unixepoch()
    AND NOT EXISTS(SELECT 1 FROM songs WHERE status IN ('queued','running','sioni-fitting','sioni-queued','sioni-running'))
    ORDER BY retry_at,rowid LIMIT 1;
CREATE TRIGGER IF NOT EXISTS sioni_vocal_insert AFTER INSERT ON songs WHEN NEW.status='done' BEGIN
  INSERT OR IGNORE INTO sioni_lyric_work(song) SELECT id FROM sioni_vocal_recordings WHERE id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS sioni_vocal_finish AFTER UPDATE OF status,file,lyrics ON songs
WHEN NEW.status='done' AND (OLD.status IS NOT NEW.status OR OLD.file IS NOT NEW.file OR OLD.lyrics IS NOT NEW.lyrics) BEGIN
  INSERT OR REPLACE INTO sioni_lyric_work(song) SELECT id FROM sioni_vocal_recordings WHERE id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS sioni_vocal_progress BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-lyrics-state/*' BEGIN
  DELETE FROM sioni_lyric_work WHERE song=NEW.name AND json_extract(substr(NEW.id,21),'$.done')=1 AND
    EXISTS(SELECT 1 FROM songs WHERE id=NEW.name AND file=json_extract(substr(NEW.id,21),'$.file') AND finished_at IS json_extract(substr(NEW.id,21),'$.finished'));
  UPDATE sioni_lyric_work SET retry_at=unixepoch()+300 WHERE song=NEW.name AND json_extract(substr(NEW.id,21),'$.defer')=1;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_vocal_remove AFTER DELETE ON songs BEGIN
  DELETE FROM sioni_lyric_work WHERE song=OLD.id;
END;
