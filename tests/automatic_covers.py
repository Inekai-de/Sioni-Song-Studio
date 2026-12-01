"""Run the shipping cover policy against the real host SQLite schema, including an upgrade."""
from pathlib import Path
import sqlite3,tempfile
base=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)/"studio.db";db=sqlite3.connect(path)
    db.executescript("""CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);
    CREATE TABLE songs(id TEXT PRIMARY KEY,group_id TEXT,created_at TEXT,finished_at TEXT,status TEXT,file TEXT,audio_missing INT DEFAULT 0,result_meta TEXT,params TEXT,lyrics TEXT,message TEXT);
    CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);""")
    db.executescript((base/'native/production_queue.sql').read_text())
    def option(value): db.execute("INSERT INTO folders(id,name) VALUES('@sioni-cover-preference',?)",(value,))
    def song(id,status,when,art=None):
        db.execute("INSERT INTO songs(id,status,created_at,finished_at,file,result_meta,params) VALUES(?,?,?,?,?,?,'{}')",(id,status,when,when,id+'.wav',art))
    def pending():return {r[0] for r in db.execute("SELECT json_extract(intent,'$.song') FROM sioni_tasks WHERE state='queued' AND NOT cancelled")}
    since='2026-12-01T10:00:00Z';later='2026-12-01T10:10:00Z'
    song('old','done','2026-11-15');song('missed-ace','done',later);song('custom','done',later)
    song('studio-art','done',later,'{"cover_art":{"file":"a.png"}}')
    db.execute("""INSERT INTO folders VALUES('@sioni-cover-owned','["custom"]',NULL)""")
    option(since);option(since)
    assert pending()=={'missed-ace'},pending()
    song('new-ace','running',later);db.execute("UPDATE songs SET status='done',finished_at=NULL WHERE id='new-ace'")
    song('new-stable','done',later,'{"cover_art":null}')
    db.execute("UPDATE songs SET status='done' WHERE status='done'")
    assert pending()=={'missed-ace','new-ace','new-stable'},pending()
    db.commit();db.close();db=sqlite3.connect(path)
    assert len(pending())==3
    db.execute("""INSERT INTO folders VALUES('@sioni-cover-owned','["new-ace"]',NULL)""")
    assert pending()=={'missed-ace','new-stable'}
    option('off');song('off-ace','done',later);assert not pending()
    print('Existing opted-in ACE backlog, newly completed ACE and Stable, null finish time, no duplicate, custom and existing cover protection, restart and OFF passed.')
    song("voice-only","running",later);db.execute("UPDATE songs SET lyrics='First light',status='done' WHERE id='voice-only'")
    assert db.execute("SELECT song FROM sioni_next_lyric").fetchone()==("voice-only",)
    db.execute("INSERT INTO folders VALUES(?,?,NULL)",('@sioni-lyrics-state/{"file":"OLD.wav","finished":null,"done":true}','voice-only'))
    assert db.execute("SELECT song FROM sioni_next_lyric").fetchone()==("voice-only",)
    song("busy","queued",later);assert db.execute("SELECT * FROM sioni_next_lyric").fetchone() is None
    db.execute("DELETE FROM songs WHERE id='busy'")
    db.execute("INSERT INTO folders VALUES(?,?,NULL)",('@sioni-lyrics-state/{"file":"voice-only.wav","finished":"2026-12-01T10:10:00Z","done":true}','voice-only'))
    assert db.execute("SELECT * FROM sioni_next_lyric").fetchone() is None
    print("New vocal timing queue, audio generation priority, exact take identity, acknowledgement and cleanup passed.")
