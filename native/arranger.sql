CREATE TABLE IF NOT EXISTS sioni_studio_requests(
 id TEXT PRIMARY KEY, intent TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'ready',
 created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX IF NOT EXISTS sioni_studio_queue ON sioni_studio_requests(state,created);
CREATE TABLE IF NOT EXISTS sioni_studio_parts(
 ticket TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(ticket,part)
);
CREATE TRIGGER IF NOT EXISTS sioni_studio_submit BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-studio/*'
BEGIN
 SELECT CASE WHEN length(NEW.name)!=36 OR NEW.name GLOB '*[^0-9a-f-]*' OR length(NEW.id)>8192 OR NOT json_valid(substr(NEW.id,15)) THEN RAISE(ABORT,'invalid_studio_request') END;
 INSERT INTO sioni_studio_requests(id,intent) VALUES(NEW.name,substr(NEW.id,15)) ON CONFLICT(id) DO NOTHING;
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_studio_audio BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-audio/*'
BEGIN
 SELECT CASE WHEN length(NEW.name)!=36 OR NEW.name GLOB '*[^0-9a-f-]*' OR length(NEW.id)>525000 OR NOT json_valid(substr(NEW.id,14)) THEN RAISE(ABORT,'invalid_audio_part') END;
 INSERT OR REPLACE INTO sioni_studio_parts(ticket,part,data) VALUES(NEW.name,json_extract(substr(NEW.id,14),'$.part'),unhex(json_extract(substr(NEW.id,14),'$.hex')));
 SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_studio_finish BEFORE INSERT ON folders WHEN NEW.id='@sioni-studio-finish'
BEGIN
 UPDATE sioni_studio_requests SET state='cleanup' WHERE id=NEW.name;
 DELETE FROM sioni_studio_parts WHERE ticket=NEW.name;
 SELECT RAISE(IGNORE);
END;
