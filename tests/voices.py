"""Exercise the original recorder, the app database DDL and real Web File System handles."""
import importlib.util
import sqlite3
import struct
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("voice_ui",HERE/"browser.py")
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
old="0123456789abcdef0123456789abcdef"
base=ui.args.ui.parent/"current/Sioni Song Studio.exe"
host=base.read_bytes()
begin=host.index(b"PRAGMA journal_mode=WAL;\nCREATE TABLE IF NOT EXISTS songs (")
end=host.index(b"PRAGMA table_info(songs)",begin)
# Open the exact schema referenced by the new native runtime, including its length.
sys.path.insert(0,str(HERE.parent/"tools"))
from ui_assets import sections
compiled=(ui.args.ui.parent/"modified/Sioni Song Studio.exe").read_bytes()
text, *others=sections(compiled)
site=0x23af72
address=text[1]+site-text[3]+7+struct.unpack_from("<i",compiled,site+3)[0]
length=struct.unpack_from("<I",compiled,site+14)[0]
section=next(s for s in others if s[1]<=address and address+length<=s[1]+s[2])
offset=section[3]+address-section[1]
schema=compiled[offset:offset+length].decode()
assert schema.encode()==host[begin:end]+b"".join((HERE.parent/"native"/filename).read_bytes() for filename in ("voice_profiles.sql","production_queue.sql","library_pages.sql"))
db=sqlite3.connect(":memory:",isolation_level=None)
db.executescript(schema)
upsert="INSERT INTO folders(id,name,created_at) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET name=excluded.name"
def native(op,args):
    if op=="list":
        return [dict(id=i,name=n) for i,n in db.execute("SELECT id,name FROM song_voices ORDER BY name COLLATE NOCASE,id")]
    if op=="filename":
        from pathlib import PureWindowsPath
        return PureWindowsPath(db.execute("SELECT path FROM song_voices WHERE id=?",(args["id"],)).fetchone()[0]).name
    if op=="create":
        db.execute("INSERT INTO song_voices(id,name,path) VALUES(?,?,?)",(args["id"],args["name"],"D:\\Songs\\Stimmen\\"+args["id"]+".wav"))
        return args
    if op=="edit":
        db.execute(upsert,(args["id"],args["name"].strip()[:60],"2026-11-26"))
        return args
    raise ValueError(op)
native("create",dict(id=old,name="Meine Aufnahme"))
db.execute(upsert,("normal","Album","2026-11-26"))
def job(id,status,voice):
    db.execute("INSERT INTO songs(id,group_id,created_at,status,caption,seed,params) VALUES(?,'group','2026-11-26',?,'Song',42,json_object('voice_profile_id',?))",(id,status,voice))
job("fertig","done",old)
job("wartend","queued",old)
def configure(ctx):ctx.expose_function("voiceDB",native)
ui.init+='\n'+(HERE/"fixtures/voice-files.js").read_text()
def button(el,text):return el.get_by_role("button",name=text,exact=True)
def dialog(p):return p.locator("dialog[open]").last
def edit(p,id):
    p.locator("#song-voice").select_option(id)
    button(p,"Stimme bearbeiten").click()
    return dialog(p)
def delete(p,id):
    d=edit(p,id);button(d,"Stimme löschen").click();return d
def check_files(p,folder,file):
    return p.evaluate("([folder,name])=>hasVoiceFile(window[folder],name)",[folder,file])
with tempfile.TemporaryDirectory() as temp,sync_playwright() as browser:
    ctx,p=ui.open_session(browser,Path(temp)/"browser",configure)
    p.wait_for_function("window.voiceFixtureReady")
    p.reload();p.wait_for_function("window.voiceFixtureReady")
    # The query may have been issued during asynchronous fixture initialization.
    p.evaluate("new BroadcastChannel('sioni-song-voice-changes').postMessage('changed')")
    d=edit(p,old);d.get_by_label("Name der Stimme").fill("  Chris – Erzähler  ")
    button(d,"Speichern").click();expect(d).to_have_count(0)
    expect(p.locator("#song-voice option:checked")).to_have_text("Chris – Erzähler")
    assert native("list",{})==[dict(id=old,name="Chris – Erzähler")]
    d=delete(p,old);button(d,"Behalten").click();button(d,"Abbrechen").click()
    assert check_files(p,"voiceFolder",old+".wav")
    d=delete(p,old);p.evaluate("voicePick=otherVoiceFolder")
    button(d,"Endgültig löschen").click();expect(d.get_by_role("alert")).to_contain_text("Stimmenordner")
    assert check_files(p,"otherVoiceFolder",old+".wav") and check_files(p,"voiceFolder",old+".wav")
    p.evaluate("voicePick=voiceFolder");button(d,"Endgültig löschen").click()
    expect(d.get_by_role("alert")).to_contain_text("wartender Song")
    assert check_files(p,"voiceFolder",old+".wav") and len(native("list",{}))==1
    db.execute("UPDATE songs SET status='done' WHERE id='wartend'")
    button(d,"Endgültig löschen").click();expect(d).to_have_count(0)
    expect(p.locator("#song-voice")).to_have_value("")
    assert not check_files(p,"voiceFolder",old+".wav") and check_files(p,"otherVoiceFolder",old+".wav")
    assert db.execute("SELECT COUNT(*) FROM songs").fetchone()==(2,)
    assert db.execute("SELECT id FROM folders").fetchall()==[("normal",)]
    print("Existing profile renamed in SQLite under the same ID; canceled and queued deletes, identical wrong folder, real removal and intact songs passed.",flush=True)
    button(p,"Stimme hinzufügen").click();d=dialog(p)
    record=d.locator(".voice-source-buttons button").first;record.click()
    expect(record).to_contain_text("0 s",timeout=9000)
    p.wait_for_timeout(5400);record.click()
    expect(d.locator("audio")).to_be_visible(timeout=12000)
    retain=button(d,"Stimme speichern");expect(retain).to_be_disabled()
    assert native("list",{})==[]
    d.get_by_label("Name der Stimme").fill("Chris – Chor")
    d.locator("audio").evaluate("a=>a.play()");p.wait_for_function("!document.querySelector('dialog audio').paused")
    previous=d.locator("audio").get_attribute("src")
    button(d,"Neu aufnehmen").click();stop=d.locator(".voice-source-buttons button").first
    expect(stop).to_contain_text("0 s");stop.click()
    expect(d.get_by_role("alert")).to_be_visible();expect(retain).to_be_enabled()
    assert d.locator("audio").get_attribute("src")==previous
    retain.click();expect(d).to_have_count(0)
    saved=p.locator("#song-voice").input_value()
    assert len(saved)==32 and native("list",{})[0]==dict(id=saved,name="Chris – Chor")
    assert p.evaluate("recordedBytes")>50000 and check_files(p,"voiceFolder",saved+".wav")
    ctx.close()
    ctx,p=ui.open_session(browser,Path(temp)/"browser",configure);p.wait_for_function("window.voiceFixtureReady")
    p.evaluate("new BroadcastChannel('sioni-song-voice-changes').postMessage('changed')")
    expect(p.locator('#song-voice option[value="'+saved+'"]')).to_have_text("Chris – Chor")
    d=delete(p,saved);p.evaluate("window.failFinish=true")
    button(d,"Endgültig löschen").click();expect(d.get_by_role("alert")).to_be_visible()
    assert db.execute("SELECT id FROM sioni_voice_removing").fetchall()==[(saved,)]
    assert not check_files(p,"voiceFolder",saved+".wav")
    try:job("new-job","queued",saved);raise AssertionError("new job accepted during deletion")
    except sqlite3.IntegrityError as e:assert "pending" in str(e)
    p.evaluate("window.failFinish=false;window.dispatchEvent(new Event('focus'))")
    p.wait_for_function("async()=>!(await voiceDB('list',{})).length")
    expect(p.locator('#song-voice option[value="'+saved+'"]')).to_have_count(0)
    assert db.execute("SELECT COUNT(*) FROM sioni_voice_removing").fetchone()==(0,)
    assert p.evaluate("async()=>hasVoiceFile(await navigator.storage.getDirectory(),'Quelle.wav')")
    for id in ("shared-a","shared-b"):
        db.execute("INSERT INTO song_voices VALUES(?,?,?)",(id,id,"D:/Songs/Stimmen/Sample_91.wav"))
    p.evaluate("fixtureCopy('Sample_91.wav')")
    p.evaluate("new BroadcastChannel('sioni-song-voice-changes').postMessage('changed')")
    d=delete(p,"shared-a");button(d,"Endgültig löschen").click();expect(d).to_have_count(0)
    assert check_files(p,"voiceFolder","Sample_91.wav") and native("list",{})==[dict(id="shared-b",name="shared-b")]
    d=delete(p,"shared-b");button(d,"Endgültig löschen").click();expect(d).to_have_count(0)
    assert not check_files(p,"voiceFolder","Sample_91.wav")
    print("Independent legacy filenames and shared samples tested against the schema referenced by the shipped native executable.",flush=True)
    assert not ui.errors,ui.errors
    print("Microphone stream, real recorder/PCM conversion, audition, explicit naming after stop, persistence, original source and interruption recovery passed.",flush=True)
    ctx.close()
