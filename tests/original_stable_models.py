"""Reproduce the Medium Original vs Medium F16 case on the shipped desktop interface."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

here = Path(__file__).parent
spec = importlib.util.spec_from_file_location('release_browser', here / 'browser.py')
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)
ui.init += r'''
const native=window.__TAURI_INTERNALS__, prior=native.invoke, beforeFetch=window.fetch.bind(window);
const results=new Map();window.packageActions=[];window.pkgInstalled=false;window.folderResult=null;window.auth="denied";window.pkgResident='stable-audio-3-medium-f16';
const original="stable-audio-3-medium", half=original+"-f16", raw=original+"/model.safetensors", enc=original+"/t5gemma-b-b-ul2/model.safetensors", f16=original+"/stable-audio-3-medium-f16.gguf";
function choice(synthesis){return {provider:"stable-audio-3",synthesis,language:""};}
function catalog(){return {providers:[{id:"stable-audio-3",name:"Stable Audio 3"}],
  profiles:[[original,[raw,enc]],[half,[f16]]].map(([id,files])=>({name:"Stable Audio 3 Medium",files,acquisition:"download",selection:choice(id),available:true})),
  models:[[raw,9222116660],[enc,1221685713],[f16,5834365856]].map(([file,size])=>({file,provider:"stable-audio-3",estimated_bytes:size,role:"weights",present:file===f16||pkgInstalled}))};}
native.convertFileSrc=s=>String(s).includes(".sioni-library-revision")?"sioni:revision":String(s).replace(/^.*sioni-task-(.*)\.json$/,"sioni:task-$1");
window.fetch=(p,o)=>p==="sioni:revision"?Promise.resolve(new Response("1")):String(p).startsWith("sioni:task-")?Promise.resolve(new Response(JSON.stringify(results.get(String(p).slice(11))||{}))):beforeFetch(p,o);
native.invoke=async(n,a={})=>{
 if(n==="plugin:opener|open_url"){packageActions.push({opened:a.url});return;}
 if(n==="plugin:dialog|open")return folderResult;
 if(n==="save_folder"&&a.id?.startsWith("@sioni-production/")){
  const v=JSON.parse(a.id.slice(18));packageActions.push(v);let r={},error="";
  if(v.action==="model-library")r=catalog();
  if(v.action==="stable-status")r={supported:true,installed:v.profile===half||pkgInstalled,title_model:true};
  if(v.action==="model-load"&&v.selection?.provider==="stable-audio-3")pkgResident=v.selection.synthesis;
  if(v.action==="model-load"||v.action==="model-resident")r={phase:"ready",path:"C:/models/"+(pkgResident===original?raw:f16)};
  if(v.action==="model-install"){if(v.prompt_token&&auth==="allowed"){pkgInstalled=true;r={installed:true};}else error="hf_download_auth";}
  if(v.action==="model-import"){if(v.folder==="C:/Incomplete")error="model_import_missing|"+enc;else{pkgInstalled=true;r={installed:true};}}
  results.set(a.name,error?{state:"error",error}:{state:"done",result:r});return {};
 }
 if(n==="save_folder"&&a.id?.startsWith("@sioni-task"))return {};
 return prior(n,a);
};
'''
with sync_playwright() as pw, tempfile.TemporaryDirectory() as work:
    ctx,p=ui.open_session(pw,Path(work))
    p.get_by_role('button',name='Modelle & Geräte',exact=True).click()
    mgr=p.locator('.sioni-model-library')
    row=mgr.locator('article').filter(has_text='Medium · Original')
    expect(row).to_contain_text('9,73 GiB',timeout=9000)
    expect(mgr.locator('.model-memory')).to_contain_text('Medium F16')
    row.get_by_role('button',name='Installieren').click()
    dlg=p.get_by_role('dialog');expect(dlg).to_contain_text('Hugging Face')
    dlg.get_by_role('button',name='Modellseite öffnen').click()
    assert p.evaluate("packageActions.at(-1).opened.endsWith('/stabilityai/stable-audio-3-medium')")
    dlg.get_by_role('button',name='Herunterladen',exact=True).click()
    expect(dlg.get_by_role('alert')).to_contain_text('Zugriff verweigert',timeout=12000)
    assert p.evaluate("JSON.stringify(packageActions.filter(i=>i.action==='model-install').map(i=>!!i.prompt_token))")== '[false,true]'
    dlg.get_by_role('button',name='Ordner importieren').click()
    assert p.evaluate("!packageActions.some(a=>a.action==='model-import')")
    p.evaluate("folderResult='C:/Incomplete'")
    dlg.get_by_role('button',name='Ordner importieren').click()
    expect(dlg.get_by_role('alert')).to_contain_text('t5gemma-b-b-ul2/model.safetensors',timeout=9000)
    dlg.get_by_role('button',name='Abbrechen').click()
    expect(mgr.locator('.model-memory')).to_contain_text('Medium F16')
    p.get_by_role('button',name='Musikgenerator',exact=True).click()
    p.locator('#song-engine').select_option('stable-audio')
    form=p.locator('.stable-creator');select=form.get_by_label('Modell',exact=True)
    assert len(set(select.locator('option').all_text_contents()))==8
    select.select_option('medium');p.evaluate("folderResult='C:/HuggingFace/Medium'")
    form.get_by_role('button',name='Modell laden',exact=False).click()
    dlg.get_by_role('button',name='Ordner importieren').click()
    expect(dlg).to_have_count(0,timeout=9000)
    p.wait_for_function("pkgResident==='stable-audio-3-medium'")
    form.get_by_label('Musikbeschreibung').fill('Solo piano in D major')
    form.get_by_role('button',name='Generieren',exact=True).click()
    p.wait_for_function("packageActions.some(a=>a.action==='stable-start' && a.profile==='stable-audio-3-medium')")
    p.get_by_role('button',name='Modelle & Geräte',exact=True).click()
    expect(mgr.locator('.model-memory')).to_contain_text('Medium · Original',timeout=9000)
    expect(row.get_by_role('button',name='Löschen')).to_be_disabled()
    p.evaluate("pkgInstalled=false;pkgResident='stable-audio-3-medium-f16';auth='allowed';")
    p.get_by_role('button',name='Musikgenerator',exact=True).click()
    p.get_by_role('button',name='Modelle & Geräte',exact=True).click()
    row.get_by_role('button',name='Installieren').click()
    dlg.get_by_role('button',name='Herunterladen',exact=True).click()
    expect(row.get_by_role('button',name='In den Speicher laden')).to_be_visible(timeout=12000)
    row.get_by_role('button',name='In den Speicher laden').click()
    expect(mgr.locator('.model-memory')).to_contain_text('Medium · Original',timeout=9000)
    p.get_by_role('button',name='Musikgenerator',exact=True).click()
    expect(p.locator('.stable-creator').get_by_label('Modell',exact=True)).to_have_value('medium')
    assert not ui.errors,ui.errors
    ctx.close()
print('Original and F16 remain distinct; gated download, selected folder, errors, cancel, memory and exact original generator selection passed.')
