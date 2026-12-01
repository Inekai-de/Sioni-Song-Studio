-- 0.1.9. The desktop bridge binds folder IDs and names as parameters. Reserve
-- this application namespace for typed voice edits. Normal library folders
-- have random UUIDs and keep their original UPSERT behavior.
CREATE TABLE IF NOT EXISTS sioni_voice_removing (id TEXT PRIMARY KEY);

CREATE TRIGGER IF NOT EXISTS sioni_voice_rename
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-voice/rename/*'
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM song_voices WHERE id=substr(NEW.id, length('@sioni-voice/rename/') + 1))
    THEN RAISE(ABORT,'sioni_voice_missing') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM sioni_voice_removing WHERE id=substr(NEW.id, length('@sioni-voice/rename/') + 1))
    THEN RAISE(ABORT,'sioni_voice_pending') END;
  UPDATE song_voices SET name=NEW.name WHERE id=substr(NEW.id, length('@sioni-voice/rename/') + 1);
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_check_path
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-voice/path/*'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM song_voices WHERE id=NEW.name AND
    (lower(replace(replace(path,char(92),'/'),'//?/','')) = lower(substr(NEW.id, length('@sioni-voice/path/') + 1))
      OR (instr(replace(path,char(92),'/'),'/')=0
          AND lower(substr(NEW.id,-length(path)-1))='/'||lower(path))
      OR (lower(replace(path,char(92),'/')) GLOB 'stimmen/*'
          AND lower(substr(NEW.id,-length(path)-1))='/'||lower(replace(path,char(92),'/'))))
  ) THEN RAISE(ABORT,'sioni_voice_folder') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM song_voices current JOIN song_voices other ON other.id<>current.id
    WHERE current.id=NEW.name AND lower(replace(current.path,char(92),'/'))=lower(replace(other.path,char(92),'/'))
  ) THEN RAISE(ABORT,'sioni_voice_shared') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM song_voices WHERE id=NEW.name
    AND substr(replace(path,char(92),'/'),1,1)<>'/' AND substr(path,2,1)<>':')
    THEN RAISE(ABORT,'sioni_voice_relative') END;
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_begin
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-voice/begin/*'
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM song_voices WHERE id=substr(NEW.id, length('@sioni-voice/begin/') + 1))
    THEN RAISE(ABORT,'sioni_voice_missing') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM songs WHERE status IN ('queued','running')
      AND CASE WHEN json_valid(params) THEN json_extract(params,'$.voice_profile_id') END=substr(NEW.id, length('@sioni-voice/begin/') + 1)
  ) THEN RAISE(ABORT,'sioni_voice_busy') END;
  INSERT OR IGNORE INTO sioni_voice_removing(id) VALUES(substr(NEW.id, length('@sioni-voice/begin/') + 1));
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_cancel
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-voice/cancel/*'
BEGIN
  DELETE FROM sioni_voice_removing WHERE id=substr(NEW.id, length('@sioni-voice/cancel/') + 1);
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_finish
BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-voice/finish/*'
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM song_voices WHERE id=substr(NEW.id, length('@sioni-voice/finish/') + 1))
    AND NOT EXISTS (SELECT 1 FROM sioni_voice_removing WHERE id=substr(NEW.id, length('@sioni-voice/finish/') + 1))
    THEN RAISE(ABORT,'sioni_voice_pending') END;
  DELETE FROM song_voices WHERE id=substr(NEW.id, length('@sioni-voice/finish/') + 1);
  DELETE FROM sioni_voice_removing WHERE id=substr(NEW.id, length('@sioni-voice/finish/') + 1);
  SELECT RAISE(IGNORE);
END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_queue_insert BEFORE INSERT ON songs
WHEN NEW.status IN ('queued','running') AND EXISTS (SELECT 1 FROM sioni_voice_removing WHERE
  id=CASE WHEN json_valid(NEW.params) THEN json_extract(NEW.params,'$.voice_profile_id') END)
BEGIN SELECT RAISE(ABORT,'sioni_voice_pending'); END;

CREATE TRIGGER IF NOT EXISTS sioni_voice_queue_update BEFORE UPDATE OF status,params ON songs
WHEN NEW.status IN ('queued','running') AND EXISTS (SELECT 1 FROM sioni_voice_removing WHERE
  id=CASE WHEN json_valid(NEW.params) THEN json_extract(NEW.params,'$.voice_profile_id') END)
BEGIN SELECT RAISE(ABORT,'sioni_voice_pending'); END;
