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

