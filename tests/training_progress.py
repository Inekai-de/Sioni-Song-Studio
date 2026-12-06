"""Follow a real original from the release UI through the ACE worker and back to the UI."""
import argparse
import hashlib
import importlib.util
import io
import json
import os
import shutil
import sqlite3
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("ui",type=Path)
for name in ("chrome","worker","engine","models","original","evidence"):
    parser.add_argument("--"+name,type=Path,required=True)
parser.add_argument("--lm",default="acestep-5Hz-lm-4B-Q8_0.gguf")
args=parser.parse_args()
here=Path(__file__).parent
sys.argv=[sys.argv[0],str(args.ui),"--chrome",str(args.chrome)]
spec=importlib.util.spec_from_file_location('release_browser',here/'browser.py')
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
args.evidence.mkdir(exist_ok=True,parents=True)

def fill(root):
    catalog=root/'Songs';catalog.mkdir()
    folder=root/'Pop';extras=folder/'Unterordner';extras.mkdir(parents=True)
    file=folder/args.original.name;shutil.copyfile(args.original,file)
    digest=hashlib.sha256(file.read_bytes()).digest()
    n=0;nonce=0
    while n<484:
        # Valid, distinct WAVs, sorted after the real recording by its content digest.
        stream=io.BytesIO()
        with wave.open(stream,'wb') as w:
            w.setparams((1,2,8000,0,'NONE','not compressed'))
            w.writeframes(struct.pack('<I',nonce)+bytes(16000))
        nonce+=1;raw=stream.getvalue()
        if hashlib.sha256(raw).digest()<=digest:continue
        (extras/f'Titel {n+1:03}.wav').write_bytes(raw);n+=1
    db=sqlite3.connect(root/'music.db',timeout=5)
    db.executescript("""PRAGMA journal_mode=WAL;
    CREATE TABLE songs(id TEXT PRIMARY KEY,params TEXT,result_meta TEXT,lyrics TEXT,caption TEXT,file TEXT,status TEXT);
    CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);
    CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);""")
    db.executescript((here.parent/'native/music_learning.sql').read_text())
    for k,v in dict(songs_dir=str(catalog),models_dir=str(args.models.resolve()),lm_model=args.lm,synthesis_model='acestep-v15-xl-sft-Q8_0.gguf').items():
        db.execute("INSERT INTO settings VALUES(?,?)",(k,json.dumps(v)))
    for i in range(28):
        src=dict(kind='file',name=f'Frühere Vorlage {i+1:02}.mp3')
        db.execute("INSERT INTO songs(id,params,status) VALUES(?,?,'done')",(str(i),json.dumps({'analysis_source':src})))
    db.commit()
    return folder,extras,catalog,db

ui.init+="""
const trainApi=window.__TAURI_INTERNALS__, priorInvoke=trainApi.invoke, priorFetch=window.fetch.bind(window);
trainApi.invoke=async(n,a={})=>{
 if(n==='plugin:dialog|open')return [await trainingFolder()];
 if(n==='save_folder'&&a.id?.startsWith('@sioni-training/')){await trainingCommand(a.name,a.id);return {id:a.id,name:a.name};}
 return priorInvoke(n,a);
};
window.fetch=async(url,o)=>String(url).includes('.sioni-training-status.json')?
 new Response(await trainingSnapshot(),{headers:{'Content-Type':'application/json'}}):priorFetch(url,o);
"""
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
    root=Path(temp);folder,extras,catalog,db=fill(root)
    status=catalog/'.sioni-training-status.json'
    proc=subprocess.Popen([args.worker.resolve(),root,args.engine.resolve(),'CPU'])
    stop=threading.Event()
    changes=[]
    def record():
        last=None
        while not stop.wait(.15):
            if status.exists():
                s=json.loads(status.read_text());k=tuple(s.get(x) for x in ('phase','stage','units_done','units_total','processed','part','observed_ms'))
                if k!=last:changes.append(s);last=k
    recorder=threading.Thread(target=record,daemon=True);recorder.start()
    def configure(c):
        def command(_source,name,id):
            db.execute("INSERT INTO folders VALUES(?,?, 'test')",(id,name));db.commit()
        c.expose_binding('trainingCommand',command)
        c.expose_binding('trainingFolder',lambda _source:str(folder))
        c.expose_binding('trainingSnapshot',lambda _source:status.read_text() if status.exists() else '{}')
    try:
        ctx,p=ui.open_session(pw,root/'WebView',configure)
        p.get_by_role('button',name='Modelltraining',exact=True).click()
        panel=p.locator('.sioni-training')
        panel.get_by_role('button',name='Ordner hinzufügen').click()
        expect(panel.get_by_role('status')).to_contain_text('0 von 485 Titeln bearbeitet',timeout=55000)
        expect(panel.get_by_text('Titel 1 von 485',exact=True)).to_be_visible()
        expect(panel.locator('.training-file')).to_have_text(args.original.name)
        bar=panel.get_by_role('progressbar',name='Gesamtfortschritt')
        expect(bar).to_have_attribute('max','485');expect(bar).to_have_attribute('value','0')
        assert bar.evaluate("e=>e.getBoundingClientRect().width>300 && e.getBoundingClientRect().height>=6")
        assert panel.evaluate("e=>getComputedStyle(e).display==='grid'")
        assert panel.get_by_text('Originale suchen (28)').count()==1
        for width in (960,1600):
            p.set_viewport_size(dict(width=width,height=900));p.wait_for_timeout(100)
            assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.wait_for_function("""()=>{const p=document.querySelector('[data-stage=encode] progress');
          return p?.value>0&&p.value<p.max;}""",timeout=420000)
        panel.locator('.training-state').screenshot(path=args.evidence/'Fortschrittsanzeige.png')
        p.get_by_role('button',name='Bibliothek',exact=True).click()
        p.get_by_role('button',name='Modelltraining',exact=True).click()
        expect(panel.get_by_role('status')).to_contain_text('0 von 485',timeout=8000)
        p.wait_for_function("""()=>{const p=document.querySelector('[data-stage=learn] progress');
          return p?.value>0&&p.value<p.max;}""",timeout=600000)
        panel.locator('.training-help summary').click()
        expect(panel.locator('.training-help')).to_contain_text(args.lm)
        expect(panel.get_by_role('status')).to_contain_text('1 von 485 Titeln bearbeitet',timeout=240000)
        expect(panel.get_by_role('status')).to_contain_text('0,2 %')
        panel.get_by_role('button',name='Pausieren').click();expect(panel.get_by_role('status')).to_contain_text('Pausiert')
        assert panel.locator('.training-step progress:indeterminate').count()==0
        # The first song is already committed. A rescan of the same 485 tracks must count it up front.
        panel.get_by_role('button',name='Fortsetzen').click()
        expect(panel.get_by_text('Titel 2 von 485',exact=True)).to_be_visible(timeout=14000)
        panel.get_by_role('button',name='Pausieren').click();expect(panel.get_by_role('status')).to_contain_text('Pausiert')
        extras.rename(root/'außerhalb');panel.get_by_role('button',name='Fortsetzen').click()
        expect(bar).to_have_attribute('max','1',timeout=14000)
        expect(panel.get_by_role('status')).to_contain_text('Durchlauf abgeschlossen')
        expect(bar).to_have_attribute('value','1');expect(panel.get_by_role('status')).to_contain_text('100 %')
        panel.get_by_role('button',name='Pausieren').click();expect(panel.get_by_role('status')).to_contain_text('Pausiert')
        (root/'exit-test').touch();proc.wait(timeout=10)
        before=int(json.loads(status.read_text())['observed_ms']);(root/'exit-test').unlink()
        proc=subprocess.Popen([args.worker.resolve(),root,args.engine.resolve(),'CPU'])
        deadline=time.monotonic()+8
        while int(json.loads(status.read_text()).get('observed_ms',0))<=before:
            assert time.monotonic()<deadline,'No fresh status after restarting the background service'
            time.sleep(.1)
        restarted=json.loads(status.read_text())
        assert restarted['phase']=='paused' and restarted['processed']==restarted['unique']==1,restarted
        assert not ui.errors,ui.errors
        ctx.close()
    finally:
        stop.set();recorder.join()
        (args.evidence/'progress.json').write_text(json.dumps(changes))
        (root/'exit-test').touch()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.terminate();proc.wait()
    assert any(s.get('stage')=='describe' and s.get('units_done',0)>0 and s.get('units_total')==0 for s in changes)
    print('Real scan of 485 files, 28 missing references. Measured encoding and training progress appeared before the first song finished. Pause, resume, cached counts, page navigation, layout, 0.2% and 100% passed.',flush=True)
