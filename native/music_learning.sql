CREATE TABLE IF NOT EXISTS sioni_learning_commands(id TEXT PRIMARY KEY, intent TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS sioni_learning_submit BEFORE INSERT ON folders
WHEN NEW.id GLOB '@sioni-training/*'
BEGIN
  SELECT CASE WHEN length(NEW.name)!=36 OR length(NEW.id)>65536 OR NOT json_valid(substr(NEW.id,17))
    THEN RAISE(ABORT,'invalid_learning_request') END;
  INSERT INTO sioni_learning_commands(id,intent) VALUES(NEW.name,substr(NEW.id,17)) ON CONFLICT(id) DO NOTHING;
  SELECT RAISE(IGNORE);
END;
CREATE TABLE IF NOT EXISTS sioni_learning_roots(path TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS sioni_learning_options(id INTEGER PRIMARY KEY CHECK(id=1),running INTEGER NOT NULL,apply INTEGER NOT NULL);
INSERT OR IGNORE INTO sioni_learning_options VALUES(1,1,1);
CREATE TABLE IF NOT EXISTS sioni_learning_history_settings(id INTEGER PRIMARY KEY, included INTEGER NOT NULL, activated INTEGER NOT NULL);
INSERT OR IGNORE INTO sioni_learning_history_settings VALUES(1,1,0);
CREATE TABLE IF NOT EXISTS sioni_learning_reports(digest TEXT PRIMARY KEY, report TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sioni_learning_links(id TEXT PRIMARY KEY,path TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sioni_original_parts(ticket TEXT, part INTEGER, data BLOB NOT NULL, created INTEGER NOT NULL DEFAULT (unixepoch()),PRIMARY KEY(ticket,part));
CREATE TRIGGER IF NOT EXISTS sioni_learning_report BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-report/*'
BEGIN
  SELECT CASE WHEN length(NEW.id)>1048576 OR NOT json_valid(substr(NEW.id,15)) THEN RAISE(ABORT,'invalid_analysis_report') END;
  INSERT INTO sioni_learning_reports VALUES(json_extract(substr(NEW.id,15),'$.digest'),substr(NEW.id,15))
    ON CONFLICT(digest) DO UPDATE SET report=excluded.report;
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS sioni_learning_part BEFORE INSERT ON folders WHEN NEW.id GLOB '@sioni-original/*'
BEGIN
  SELECT CASE WHEN length(NEW.name)!=36 OR length(NEW.id)>525000 OR NOT json_valid(substr(NEW.id,17)) THEN RAISE(ABORT,'invalid_original_part') END;
  INSERT OR REPLACE INTO sioni_original_parts(ticket,part,data) VALUES(NEW.name,json_extract(substr(NEW.id,17),'$.part'),unhex(json_extract(substr(NEW.id,17),'$.hex')));
  SELECT RAISE(IGNORE);
END;
CREATE TABLE IF NOT EXISTS sioni_learning_revision(id INTEGER PRIMARY KEY, rev INTEGER NOT NULL);
INSERT OR IGNORE INTO sioni_learning_revision VALUES(1,0);
CREATE TRIGGER IF NOT EXISTS sioni_learning_report_inserted AFTER INSERT ON sioni_learning_reports BEGIN UPDATE sioni_learning_revision SET rev=rev+1 WHERE id=1; END;
CREATE TRIGGER IF NOT EXISTS sioni_learning_report_updated AFTER UPDATE ON sioni_learning_reports BEGIN UPDATE sioni_learning_revision SET rev=rev+1 WHERE id=1; END;
CREATE TABLE IF NOT EXISTS sioni_learning_interactive(id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS sioni_learning_foreground BEFORE INSERT ON folders WHEN NEW.id IN ('@sioni-interactive/on','@sioni-interactive/off')
BEGIN
  DELETE FROM sioni_learning_interactive WHERE expires<=unixepoch() OR id=NEW.name;
  INSERT INTO sioni_learning_interactive SELECT NEW.name,unixepoch()+20 WHERE NEW.id='@sioni-interactive/on';
  SELECT RAISE(IGNORE);
END;
CREATE TABLE IF NOT EXISTS sioni_learning_drafts(id TEXT PRIMARY KEY, source TEXT NOT NULL, facts TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS sioni_update_actions(
  id TEXT PRIMARY KEY, action TEXT NOT NULL, issued INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER IF NOT EXISTS sioni_updates_submit BEFORE INSERT ON folders
WHEN NEW.id GLOB '@sioni-update/*'
BEGIN
  SELECT CASE WHEN length(NEW.name)!=36 OR substr(NEW.id,15) NOT IN
    ('check','download','cancel','install','auto-on','auto-off')
    THEN RAISE(ABORT,'invalid_update_action') END;
  INSERT OR IGNORE INTO sioni_update_actions(id,action) VALUES(NEW.name,substr(NEW.id,15));
  SELECT RAISE(IGNORE);
END;
