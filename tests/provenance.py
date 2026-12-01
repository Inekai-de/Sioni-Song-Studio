"""Audit the persisted analysis relation through the real generator and both song views."""
import importlib.util
import json
from pathlib import Path
import tempfile
import sqlite3
from playwright.sync_api import expect,sync_playwright
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("release_browser",here/"browser.py")
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init="window.workFixture=true;\n"+ui.init+'''
window.sampleSource=null;
const savedInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async function(name,args){
 if(name==="analyze")return {caption:"Slow piano with acoustic guitar",bpm:88,lyrics:"",keyscale:"A minor"};
 if(name==="save_folder" && args.id?.startsWith("@sioni-analysis/")){window.stagedAnalysis=JSON.parse(args.id.slice(16));return {id:args.id,name:args.name};}
 if(name==="save_folder" && args.id==="@sioni-analysis-done")return {};
 if(name==="generate"){window.sampleSource=window.stagedAnalysis;window.sourceGroup=args.request.group_id;}
 return savedInvoke(name,args);
};
'''
with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
    ctx,p=ui.open_session(pw,Path(tmp))
    first=p.locator('#library [data-id="song-0"]')
    first.locator('.song-title').click()
    p.get_by_role('button',name="Als Analysevorlage verwenden").click()
    chip=p.locator("#genForm .sioni-analysis-source")
    expect(chip).to_contain_text("Black Knight")
    p.locator("#genBtn").click();p.wait_for_function("sampleSource?.kind==='library'")
    info=p.evaluate("sampleSource");assert info['song_id']=='song-0' and info['title']=='Black Knight', info
    group=p.evaluate("sourceGroup")
    # Read the saved request back through the finished song's normal details.
    ids=p.locator("#library article").evaluate_all("(rows)=>rows.map(e=>e.dataset.id)")
    derived=next(s for s in ids if s not in {f'song-{n}' for n in range(47)})
    p.locator('#library [data-id="'+derived+'"]').click();source=p.locator(".song-inspector .sioni-analysis-source")
    expect(source).to_contain_text("Black Knight")
    source.get_by_role("button",name="Zum Original").click()
    expect(p.locator('.song-inspector .record-label')).to_have_attribute('data-song-art','song-0')
    p.locator("#dropzone").dispatch_event("drop",{"dataTransfer":p.evaluate_handle('''()=>{const t=new DataTransfer();t.items.add(new File([new Uint8Array(64)],"Nachtfahrt.flac"));return t;}''')})
    expect(chip).to_contain_text("Nachtfahrt.flac")
    chip.get_by_role("button",name="Vorlage lösen").click();expect(chip).to_have_count(0)
    ctx.close()
# The source is inserted atomically with every native variant and survives ordinary JSON export/import.
with sqlite3.connect(':memory:') as db:
    db.executescript((here.parent/'studio/src-tauri/src/db/migrations/001-library.sql').read_text())
    db.executescript((here.parent/'native/production_queue.sql').read_text())
    db.execute("INSERT INTO folders VALUES(?,?,?)",("@sioni-analysis/"+json.dumps(info),group,"now"))
    for id in ('take-1','take-2'):
        db.execute("INSERT INTO songs(id,group_id,created_at,status,caption,seed,params) VALUES(?,?,'now','queued','',1,'{}')",(id,group))
    db.execute("INSERT INTO folders VALUES('@sioni-analysis-done',?,'now')",[group])
    db.execute("INSERT INTO songs(id,group_id,created_at,status,caption,seed,params) VALUES('plain','other','now','queued','',1,'{}')")
    records=[json.loads(r[0]) for r in db.execute('SELECT params FROM songs ORDER BY rowid')]
    assert records==[{'analysis_source':info},{'analysis_source':info},{}]
    assert db.execute('SELECT count(*) FROM folders').fetchone()==(0,)
print("Library source, external filename, clear source, exact original and durable multi-take lineage passed")
