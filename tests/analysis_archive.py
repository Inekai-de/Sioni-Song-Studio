"""Use the packaged WebView's archive code with the desktop schema and check original bytes."""
import hashlib
import importlib.util
import json
import sqlite3
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
here=Path(__file__).parent
spec=importlib.util.spec_from_file_location('release_browser',here/'browser.py')
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+=r"""
const archAPI=window.__TAURI_INTERNALS__,archPrior=archAPI.invoke;
archAPI.invoke=async(n,a={})=>{
 if(n==='analyze')return {caption:'known recording',audio_codes:'1,2,3',duration:2,lm_model:'test-lm',synth_model:'test-xl'};
 if(n==='save_folder'&&/^@sioni-(original|report|interactive)\//.test(a.id)){
   await saveArchiveRow(a.name,a.id);if(a.id.startsWith('@sioni-report/'))window.archiveCommitted=true;
   return {id:a.id,name:a.name};
 }
 return archPrior(n,a);
};
"""
with tempfile.TemporaryDirectory() as work,sync_playwright() as pw:
    import base64, io, wave
    db=sqlite3.connect(':memory:')
    db.executescript('CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);')
    db.executescript((here.parent/'native/music_learning.sql').read_text())
    def save(_source,name,id):
        db.execute("INSERT INTO folders VALUES(?,?, 'test')",(id,name));db.commit()
    ctx,p=ui.open_session(pw,Path(work),configure=lambda c:c.expose_binding('saveArchiveRow',save))
    wav=io.BytesIO()
    with wave.open(wav,'wb') as out:
        out.setparams((2,2,48000,0,'NONE','not compressed'));out.writeframes(bytes((i*31+17)&255 for i in range(2*48000*4)))
    raw=wav.getvalue()
    p.evaluate("""b64=>{
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      const data=new DataTransfer();data.items.add(new File([bytes],'probe.wav',{type:'audio/wav'}));
      document.querySelector('#dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:data}));
    }""",base64.b64encode(raw).decode('ascii'))
    p.wait_for_function('window.archiveCommitted===true',timeout=16000)
    digest,report=db.execute('SELECT digest,report FROM sioni_learning_reports').fetchone();report=json.loads(report)
    assert digest==hashlib.sha256(raw).hexdigest() and report['source']['kind']=='file'
    assert report['values']['audio_codes']=='1,2,3' and report['synth']=='test-xl'
    assert b''.join(r[0] for r in db.execute('SELECT data FROM sioni_original_parts ORDER BY part'))==raw
    assert db.execute('SELECT count(*) FROM folders').fetchone()==(0,)
    ctx.close()
    print('Release drop target retained the original byte-for-byte, linked metadata and SHA-256, with zero synthetic library folders.')
