"""Exercise both studio screens and a full backup/restore with real SQLite, WAL, WAV, Chromium and Rust import."""
import argparse, base64, hashlib, json, math, mimetypes, os, sqlite3, struct, subprocess, tempfile, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright, expect

HERE=Path(__file__).resolve().parent
args=argparse.ArgumentParser()
args.add_argument("ui",type=Path);args.add_argument("--chrome",required=True);args.add_argument("--runner",required=True)
args=args.parse_args();args.ui=args.ui.resolve();runner=Path(args.runner).resolve()
schema=(HERE/"import-runner/src/schema.sql").read_text()
times="CREATE TABLE lyric_timings(song_id TEXT PRIMARY KEY,signature TEXT NOT NULL,segments TEXT NOT NULL);"
models=(HERE/"fixtures/models.json").read_text()
baseline=(HERE/"fixtures/native.js").read_text()
art="data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"
errors=[]

def rows(db,sql,args=()):
    db.row_factory=sqlite3.Row
    return [dict(row) for row in db.execute(sql,args)]

def song_json(row,root):
    row=dict(row);row["params"]=json.loads(row["params"]);row["result_meta"]=json.loads(row["result_meta"]) if row["result_meta"] else None
    row.update(favorite=bool(row["favorite"]),audio_missing=bool(row["audio_missing"]),letter="",path=str(root/row["file"]) if row["file"] and not row["audio_missing"] else None)
    return row

def recording(path,volume):
    with wave.open(str(path),"wb") as stream:
        stream.setnchannels(1);stream.setsampwidth(2);stream.setframerate(16000)
        period=struct.pack("<80h",*(round(volume*math.sin(2*math.pi*i/80)) for i in range(80)))
        stream.writeframes(period*4800)

class Device:
    def __init__(self,root,source):
        self.root=root;self.data=root/"Data";self.songs=root/"Songs"
        self.songs.mkdir(parents=True);self.data.mkdir();self.db=sqlite3.connect(self.data/"music.db",check_same_thread=False)
        self.db.executescript(schema+times);self.db.execute("PRAGMA wal_autocheckpoint=0")
        self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)");self.db.row_factory=sqlite3.Row
        self.imports=0;self.pending_stage=None
        if source:
            self.db.executemany("INSERT INTO folders VALUES(?,?,?)",[("one","Entwürfe","2019-01-01"),("empty","Leer","2020-12-12")])
            for i in range(506):
                sid=f"song-{i:03}"
                done=i<5;name=f"{sid}.wav" if i<4 else "shared.wav" if done else None
                if i==3:name="song-002.wav"
                if i<3:recording(self.songs/name,[2250,9000,5000][i])
                title=["Black Knight A","Black Knight B","Orbit","Echo","Archivspur"][i] if done else f"Entwurf {i}"
                meta=json.dumps({"duration":24,"foo":"ä"},ensure_ascii=False)
                self.db.execute("INSERT INTO songs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  (sid,"group" if i<2 else "group-"+sid,f"2026-11-25T00:00:{59-i:02}Z" if i<5 else "2020-01-01",
                   "2026-11-25","done" if done else "cancelled",None,title,"Synth und Streicher","[Refrain]\nÜber den Wolken",9007199254740993 if not i else i,
                   json.dumps({"duration":24,"inference_steps":80}),meta,"ACE-Step",name,1 if i in (0,4) else 0,"one" if i==1 else None,None,int(i==4)))
            self.db.execute("INSERT INTO lyric_timings VALUES(?,?,?)",("song-000","native-signature",json.dumps([{"text":"Über","start":2,"end":3}])))
            self.db.commit()
    def close(self):self.db.close()
    def invoke(self,method,params):
        db=self.db
        if method in ("list_songs","get_song"):
            f=params.get("filter",{});ids=rows(db,"SELECT * FROM songs ORDER BY created_at DESC,rowid DESC")
            songs=[song_json(row,self.songs) for row in ids]
            if method=="get_song":return next(song for song in songs if song["id"]==params["id"])
            return [song for song in songs if (not f.get("q") or f["q"].lower() in song["title"].lower()) and (not f.get("favorites") or song["favorite"]) and (not f.get("folder") or song["folder_id"]==f["folder"])]
        if method=="list_folders":
            folders=rows(db,"SELECT id,name,(SELECT COUNT(*) FROM songs WHERE folder_id=folders.id) count FROM folders")
            return dict(folders=folders,all=db.execute("SELECT COUNT(*) FROM songs").fetchone()[0],none=db.execute("SELECT COUNT(*) FROM songs WHERE folder_id IS NULL").fetchone()[0])
        if method in ("preview_import","import_library"):
            req=params["request"]
            assert Path(req["root"]).parent==self.songs and Path(req["root"]).name.startswith("Sioni-Restore-")
            result=subprocess.run([str(runner),method,str(self.data)],input=json.dumps(req),capture_output=True,text=True,check=True)
            if method=="import_library":self.imports+=1
            return json.loads(result.stdout)
        raise ValueError(method)

shim=r"""
(()=>{const old=window.__TAURI_INTERNALS__, prior=old.invoke;
const dir=window.qaDirs;let stageRoot;
const json=async (method,params={})=>{const r=await fetch("/test/cmd",{method:"POST",body:JSON.stringify({method,params})});if(!r.ok)throw Error(await r.text());return r.json();};
old.convertFileSrc=path=>"/test/asset/"+encodeURIComponent(path);
old.invoke=async function (method,params={}) {
 if(method==="bootstrap"){const val=await prior(method,params);return {...val,version:"0.1.8",data_dir:dir.data,settings:{...val.settings,songs_dir:dir.songs}};}
 if(method==="get_settings")return {...await prior(method,params),songs_dir:dir.songs};
 if(method==="queue"){const f=await json("list_folders");return {running:[],queued:0,active:false,progress:null,library:{count:f.all,bytes:14000000}};}
 if(method==="plugin:dialog|open")return params.options.defaultPath;
 if(method==="list_songs"||method==="list_folders"||method==="get_song")return json(method,params);
 if(method==="read_song_audio"){window.audioReads.push(params.id);const r=await fetch("/test/audio/"+params.id);if(!r.ok)throw Error("recording");return r.arrayBuffer();}
 if(method==="preview_import"||method==="import_library"){
   const name=params.request.root.split(/[\\/]/).pop(), folder=await stageRoot.getDirectoryHandle(name);
   for(const [key,h] of await Array.fromAsync(folder.entries())){
     if(h.kind==="file")await fetch("/test/stage/"+name+"/"+key,{method:"POST",body:await h.getFile()});
     else for(const [file,song] of await Array.fromAsync(h.entries()))await fetch("/test/stage/"+name+"/songs/"+file,{method:"POST",body:await song.getFile()});
   }
   return json(method,params);
 }
 return prior(method,params);
};
window.showSaveFilePicker=async()=> (await navigator.storage.getDirectory()).getFileHandle("qa.sionibackup",{create:true});
window.showOpenFilePicker=async()=>{const h=await window.showSaveFilePicker(),w=await h.createWritable();await w.write(await (await fetch("/test/backup")).blob());await w.close();return [h];};
window.showDirectoryPicker=async()=>stageRoot=await (await navigator.storage.getDirectory()).getDirectoryHandle("Songs",{create:true});
window.testSave=async()=>fetch("/test/backup",{method:"POST",body:await (await window.showSaveFilePicker()).getFile()}).then(r=>r.ok);
})()
"""

class Host(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def answer(self,data,status=200,ctype="application/octet-stream"):
        self.send_response(status);self.send_header("Content-Type",ctype);self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
    def do_GET(self):
        url=unquote(urlsplit(self.path).path);dev=self.server.device
        if url=="/test/backup":return self.answer(self.server.archive.read_bytes())
        if url.startswith("/test/asset/"):
            path=Path(url[len("/test/asset/"):])
            if path not in (dev.data/"music.db",dev.data/"music.db-wal"):return self.answer(b"",403)
            return self.answer(path.read_bytes()) if path.exists() else self.answer(b"",404)
        if url.startswith("/test/audio/"):
            row=dev.db.execute("SELECT file FROM songs WHERE id=?",(url.rsplit("/",1)[-1],)).fetchone()
            return self.answer((dev.songs/row[0]).read_bytes(),200,"audio/wav") if row and row[0] else self.answer(b"",404)
        file=args.ui/url.lstrip("/")
        if not file.is_file():file=args.ui/"index.html"
        self.answer(file.read_bytes(),ctype=mimetypes.guess_type(file)[0] or "application/octet-stream")
    def do_POST(self):
        url=unquote(urlsplit(self.path).path);size=int(self.headers.get("Content-Length","0")); data=self.rfile.read(size);dev=self.server.device
        try:
            if url=="/test/cmd":
                call=json.loads(data);return self.answer(json.dumps(dev.invoke(call["method"],call["params"])).encode(),ctype="application/json")
            if url=="/test/backup":self.server.archive.write_bytes(data);return self.answer(b"ok")
            if url.startswith("/test/stage/"):
                parts=Path(url[len("/test/stage/"):]).parts
                assert len(parts) in (2,3) and parts[0].startswith("Sioni-Restore-") and ".." not in parts and (parts[1]=="music.db" or parts[1]=="songs")
                target=dev.songs.joinpath(*parts);target.parent.mkdir(parents=True,exist_ok=True);(dev.songs/parts[0]/"songs").mkdir(exist_ok=True)
                target.write_bytes(data);return self.answer(b"ok")
            self.answer(b"",404)
        except Exception as e:self.answer(str(e).encode(),500)

def session(pw,host,profile):
    ctx=pw.chromium.launch_persistent_context(str(profile),executable_path=args.chrome,
        args=["--no-sandbox","--autoplay-policy=no-user-gesture-required","--disable-dev-shm-usage"],viewport={"width":1600,"height":900})
    dev=host.device
    ctx.add_init_script(script="window.qaDirs="+json.dumps({"data":str(dev.data),"songs":str(dev.songs)})+";window.testModels="+models+";"+baseline+shim)
    page=ctx.pages[0];page.set_default_timeout(8000);page.on("pageerror",lambda cause:errors.append(str(cause)))
    page.goto("http://localhost:"+str(host.server_port)+"/studio");expect(page.locator("#music-category-filter")).to_be_enabled()
    return ctx,page

def b(p,name):return p.get_by_role("button",name=name,exact=True)
def row(p,i):return p.locator(f'#library article[data-id="song-{i:03}"]')
def catalog_ui(p):
    sel=p.locator("#music-category-filter")
    expect(sel.locator('option[value=""]')).to_have_text("Alle Songs (506)")
    expect(p.get_by_label("Varianten gruppieren")).to_have_count(0)
    expect(p.locator("#library article")).to_have_count(100)
    p.locator("#library").evaluate("el=>el.scrollTop=el.scrollHeight");expect(p.locator("#library article")).to_have_count(200)
    p.locator("#search").fill("Black Knight");expect(p.locator("#library article")).to_have_count(2)
    b(p,"Auswählen").click()
    expect(b(p,"A/B-Hörvergleich")).to_be_disabled()
    row(p,0).get_by_role("checkbox").check()
    expect(b(p,"A/B-Hörvergleich")).to_be_disabled()
    p.get_by_role("checkbox",name="Alle sichtbaren Songs").check()
    p.locator('.studio-selection select').select_option("dark-ambient")
    expect(sel.locator('option[value="dark-ambient"]')).to_have_text("Dark Ambient (2)")
    expect(row(p,0).locator(".genre-badge")).to_have_attribute("data-category","dark-ambient")
    b(p,"Zu Playlist hinzufügen").click();d=p.locator("dialog[open]").last
    d.locator("input[maxlength]").fill("Nachtfahrt");b(d,"Anlegen").click()
    expect(d).to_have_count(0)
    b(p,"Zu Playlist hinzufügen").click();d=p.locator("dialog[open]").last;d.locator("select").select_option("")
    d.locator("input[maxlength]").fill("Entwürfe hören");b(d,"Anlegen").click()
    expect(d).to_have_count(0)
    b(p,"A/B-Hörvergleich").click();d=p.locator(".studio-compare")
    expect(d.locator('input[type="range"]')).to_be_enabled(timeout=20000)
    def set_marker(value):
        d.locator('input[type="number"]').fill(str(value));b(d,"Speichern").click()
        expect(d.locator(".audition-sides button[aria-pressed=true] small")).to_have_text(f"Hörmarke 0:{value:02}")
    set_marker(4);d.locator(".audition-sides button").nth(1).click();set_marker(8)
    d.locator(".audition-sides button").nth(0).click();b(d,"Zur Hörmarke").click()
    b(d,"Abspielen").click();expect(b(d,"Pause")).to_be_visible()
    p.wait_for_function("window.testMedia.currentTime>4.4")
    t0=p.evaluate("testMedia.currentTime");d.locator(".audition-sides button").nth(1).click();p.wait_for_function("window.testMedia.currentTime>8")
    t1=p.evaluate("testMedia.currentTime");assert abs((t1-t0)-4)<1.2,(t0,t1)
    b(d,"Pause").click()
    d.get_by_role("checkbox",name="Lautstärke angleichen").check()
    expect(d.locator("small[role=status]")).to_contain_text("B -12.0 dB",timeout=25000)
    assert .24<p.evaluate("testMedia.volume")<.26
    d.get_by_role("checkbox").uncheck();assert p.evaluate("testMedia.volume")==1
    b(d,"Schließen").click();assert p.evaluate("testMedia.paused")
    print("Bulk assignment, scoped counts, 506-row paging, real A/B playback with 4s cue offset and 12dB measured gain passed",flush=True)
    b(p,"Auswahl beenden").click();p.locator("#search").fill("")
    listing=p.locator("#studio-playlist-filter")
    listing.select_option(label="Nachtfahrt (2)");expect(p.locator("#library article")).to_have_count(2)
    b(p,"Playlists verwalten").click();d=p.locator(".studio-lists")
    items=d.locator("ol li");expect(items.nth(0)).to_contain_text("Black Knight A")
    items.nth(0).get_by_role("button",name="Nach unten").click();expect(items.nth(0)).to_contain_text("Black Knight B")
    items.nth(1).drag_to(items.nth(0));expect(items.nth(0)).to_contain_text("Black Knight A")
    items.nth(0).get_by_role("button",name="Nach unten").click();expect(items.nth(0)).to_contain_text("Black Knight B")
    b(d,"Schließen").click();expect(p.locator("#library article").nth(0)).to_have_attribute("data-id","song-001")
    autoplay=p.get_by_role("switch",name="Autoplay",exact=True)
    if autoplay.get_attribute("aria-checked")!="true":autoplay.click()
    row(p,1).locator("button.round").click();p.wait_for_function("!testMedia.paused && Number.isFinite(testMedia.duration)")
    p.evaluate("testEnd()");p.wait_for_function("audioReads.at(-1)==='song-000'")
    expect(p.locator("#library article").nth(1)).to_have_attribute("data-selected","true")
    print("Two independent playlists, drag and keyboard-button ordering and real track advancement passed",flush=True)
    p.evaluate("""async data=>{const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('sioni-song-covers',1);q.onupgradeneeded=()=>q.result.createObjectStore('covers');q.onsuccess=()=>resolve(q.result);q.onerror=reject;});await new Promise((ok,bad)=>{const tx=db.transaction('covers','readwrite');tx.oncomplete=ok;tx.onabort=bad;tx.objectStore('covers').put(data,'song-000');});db.close();}""",art)
    p.evaluate("""async data=>{const d=await new Promise(ok=>{const q=indexedDB.open('sioni-song-categories');q.onsuccess=()=>ok(q.result);});const tx=d.transaction(Object.keys(data),'readwrite');for(const [table,rows] of Object.entries(data))for(const row of rows)tx.objectStore(table).add(row);await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no;});d.close();}""",WORK)
    b(p,"Sicherung").click();d=p.locator(".studio-backup")
    b(d,"Gesamte Bibliothek sichern").click()
    try:expect(d.get_by_role("status")).to_contain_text("Sicherung gespeichert.",timeout=60000)
    except Exception:print("backup dialog:",d.inner_text(),errors,flush=True);raise
    assert p.evaluate("testSave()");b(d,"Schließen").click()

def restore_ui(page,corrupt=False):
    b(page,"Sicherung").click();d=page.locator(".studio-backup")
    b(d,"Sicherungsdatei öffnen").click()
    try:expect(d.get_by_role("status")).to_contain_text("Geprüfte Sicherung",timeout=15000)
    except Exception:print(d.inner_text(),errors,flush=True);raise
    b(d,"Songordner auswählen und wiederherstellen").click()
    if corrupt:
        expect(d.get_by_role("alert")).to_contain_text("beschädigt",timeout=20000)
    else:
        try:expect(d.get_by_role("status")).to_contain_text("Bibliothek wiederhergestellt.",timeout=45000)
        except Exception:print("restore dialog:",d.inner_text(),errors,flush=True);raise
    b(d,"Schließen").click()

WORK={
    "templates":[{"id":"template-1","name":"Nacht","nameKey":"nacht","engine":"ace-step","values":{"style":"Epic","duration":90},"selection":None}],
    "manualLyrics":[{"songId":"song-000","file":"song-000.wav","finished":"2026-11-25","text":"[Refrain]\nÜber den Wolken","marks":{"1":{"start":2.75,"end":5}}}],
    "shortTests":[{"songId":"song-001","seconds":20,"full":{"prompt":"Moon","lyrics":"Am Himmel","duration":90,"instrumental":False,"variants":1,"seed":3}}],
    "primaryTakes":[{"groupId":"group","songId":"song-001"}],
    "runTimings":[{"songId":"song-000","samples":[{"phase":"dit","start":2,"end":8,"first":1,"last":4}],"machine":"local","profile":"qa","total":9,"status":"done"}],
}

def verify_after_restart(page):
    sel=page.locator("#music-category-filter");expect(sel.locator('option[value="dark-ambient"]')).to_have_text("Dark Ambient (2)")
    lists=page.locator("#studio-playlist-filter");lists.select_option(label="Nachtfahrt (2)")
    expect(page.locator("#library article").first).to_have_attribute("data-id","song-001")
    expect(lists.locator("option")).to_have_count(3)
    b(page,"Auswählen").click();page.get_by_role("checkbox",name="Alle sichtbaren Songs").check();b(page,"A/B-Hörvergleich").click()
    d=page.locator(".studio-compare");expect(d.locator('.audition-sides button').first).to_contain_text("Hörmarke 0:08")
    expect(d.locator('.audition-sides button').nth(1)).to_contain_text("Hörmarke 0:04")
    b(d,"Schließen").click()
    saved=page.evaluate("""async()=>{async function read(name,store,key){const db=await new Promise(ok=>{const q=indexedDB.open(name);q.onsuccess=()=>ok(q.result)});return new Promise(ok=>{const q=db.transaction(store).objectStore(store).get(key);q.onsuccess=()=>{ok(q.result);db.close();};});}return [await read('sioni-song-covers','covers','song-000'),await read('sioni-song-categories','importedTimings','song-000')];}""")
    assert saved[0]==art and saved[1]["signature"]=="native-signature"
    actual=page.evaluate("""async tables=>{const db=await new Promise(ok=>{const q=indexedDB.open('sioni-song-categories');q.onsuccess=()=>ok(q.result);});const result={};for(const name of tables)result[name]=await new Promise(ok=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>ok(q.result);});db.close();return result;}""",list(WORK))
    assert actual==WORK
    b(page,"Sicherung").click();expect(b(page.locator(".studio-backup"),"Sicherungsdatei öffnen")).to_be_disabled()

def run(root):
    source=Device(root/"source",True);dest=Device(root/"target",False)
    host=ThreadingHTTPServer(("127.0.0.1",0),Host);host.device=source;host.archive=root/"test.sionibackup"
    th=threading.Thread(target=host.serve_forever,daemon=True);th.start()
    try:
        with sync_playwright() as pw:
            ctx,p=session(pw,host,root/"src-profile");catalog_ui(p);ctx.close()
            raw=host.archive.read_bytes();head=48+int.from_bytes(raw[8:16],"little");corrupt=bytearray(raw);corrupt[head+40+800]^=4;host.archive.write_bytes(corrupt)
            host.device=dest;ctx,p=session(pw,host,root/"new-profile");expect(p.locator("#library article")).to_have_count(0)
            restore_ui(p,True);assert not dest.imports and dest.invoke("list_folders",{})["all"]==0
            host.archive.write_bytes(raw);restore_ui(p);assert dest.imports==1;ctx.close()
            ctx,p=session(pw,host,root/"new-profile");verify_after_restart(p);ctx.close()
            interrupted=Device(root/"interrupted-target",False)
            try:
                host.device=interrupted;ctx,p=session(pw,host,root/"recovery-profile")
                p.evaluate("""()=>{const put=IDBObjectStore.prototype.put;let first=true;IDBObjectStore.prototype.put=function(...args){if(first && this.name==='covers'){first=false;throw new DOMException('simulated full storage','QuotaExceededError');}return put.apply(this,args);};}""")
                b(p,"Sicherung").click();d=p.locator(".studio-backup");b(d,"Sicherungsdatei öffnen").click()
                expect(d.get_by_role("status")).to_contain_text("Geprüfte Sicherung")
                b(d,"Songordner auswählen und wiederherstellen").click();expect(d.get_by_role("alert")).to_be_visible(timeout=45000)
                assert interrupted.imports==1 and interrupted.invoke("list_folders",{})["all"]==506
                ctx.close();ctx,p=session(pw,host,root/"recovery-profile");verify_after_restart(p);ctx.close()
                assert interrupted.imports==1
                print("Interrupted post-import metadata write recovered after restart without reimporting audio or duplicating songs",flush=True)
            finally:interrupted.close()
        for table in ("songs","folders"):
            assert rows(source.db,f"SELECT * FROM {table} ORDER BY rowid")==rows(dest.db,f"SELECT * FROM {table} ORDER BY rowid"),table
        for s in source.songs.glob("*.wav"):
            assert hashlib.sha256(s.read_bytes()).digest()==hashlib.sha256((dest.songs/s.name).read_bytes()).digest()
        assert not errors,errors
        print("Verified complete full-library capture through a live SQLite WAL and active UI filters, 506 songs, exact 64-bit seed, empty folder, missing and shared recordings, ordered playlists, both markers, cover, native lyric timings and byte-identical originals",flush=True)
        print("Corrupt audio rejected before import; actual Rust importer restored into an empty database; persistence confirmed after a fresh browser process",flush=True)
    finally:host.shutdown();host.server_close();source.close();dest.close()
if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="sioni018-") as tmp:run(Path(tmp))
