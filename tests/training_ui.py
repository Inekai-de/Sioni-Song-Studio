"""Drive the installed React panel, including native folder selection and earlier drafts."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
here=Path(__file__).parent
spec=importlib.util.spec_from_file_location('release_browser',here/'browser.py')
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+="""
const trainNative=window.__TAURI_INTERNALS__,trainInvoke=trainNative.invoke;
const trainFetch=window.fetch.bind(window);
const state={phase:'empty',folders:[],model:'acestep-5Hz-lm-0.6B-Q8_0.gguf',enabled:false,receipts:{},running:true,history:true,apply:true,unique:0,trained:0,analyzed:0,issues:[],missing_sources:[]};
window.testTrainingState=state;window.trainingCommands=[];window.trainingDialogs=[];
localStorage.setItem('song-draft-legacy-fixture',JSON.stringify({analysis_source:{kind:'file',name:'Alte Aufnahme.mp3'},reference_prompt:'archived caption',prompt:'manually edited draft'}));
window.fetch=async (url,options)=>{
 if(String(url).includes('.sioni-training-status.json'))return new Response(JSON.stringify(state));
 return trainFetch(url,options);
};
trainNative.invoke=async(name,args={})=>{
 if(name==='plugin:dialog|open'){trainingDialogs.push(args.options);return args.options.directory?['D:/Rock','E:/Musik']:'D:/Meine Originale/Alte Aufnahme.mp3';}
 if(name==='save_folder'&&args.id?.startsWith('@sioni-training/')){
  const cmd=JSON.parse(args.id.slice(16));trainingCommands.push(cmd);state.receipts[args.name]='';
  if(cmd.action==='add'){state.folders=cmd.paths;state.enabled=true;state.phase='done';state.unique=3;state.analyzed=3;state.trained=3;
   state.history_found=1;state.history_missing=1;state.missing_sources=[{name:'Alte Aufnahme.mp3',id:'file/Alte Aufnahme.mp3'}];}
  if(cmd.action==='remove')state.folders=state.folders.filter(p=>p!==cmd.path);
  if(cmd.action==='pause'||cmd.action==='resume'){state.running=cmd.action==='resume';state.phase=state.running?'done':'paused';}
  if(cmd.action==='link'){state.history_missing=0;state.missing_sources=[];}
  if(cmd.action==='history'||cmd.action==='apply')state[cmd.action]=cmd.value;
  return {};
 }
 return trainInvoke(name,args);
};
"""
with sync_playwright() as pw,tempfile.TemporaryDirectory() as work:
    ctx,p=ui.open_session(pw,Path(work))
    p.get_by_role('button',name='Modelltraining',exact=True).click()
    panel=p.locator('.sioni-training')
    expect(panel.get_by_role('status')).to_contain_text('Bereit zur Auswahl')
    panel.get_by_role('button',name='Ordner hinzufügen').click()
    expect(panel.get_by_text('D:/Rock',exact=True)).to_be_visible()
    expect(panel.get_by_role('status')).to_contain_text('Trainiert 3')
    cmd=p.evaluate('trainingCommands[0]')
    assert cmd['paths']==['D:/Rock','E:/Musik'] and any(d['facts']['caption']=='archived caption' for d in cmd['drafts'])
    assert all('manually edited' not in str(d) for d in cmd['drafts'])
    panel.get_by_role('button',name='Pausieren').click()
    expect(panel.get_by_role('status')).to_contain_text('Pausiert')
    panel.get_by_role('button',name='Fortsetzen').click()
    panel.get_by_text('Originale suchen (1)').click()
    panel.get_by_role('button',name='Original zuordnen').click()
    expect(panel.get_by_text('Originale suchen (1)')).to_have_count(0)
    checkbox=panel.get_by_label('Lernprofil bei der Songgenerierung anwenden')
    checkbox.uncheck();expect(checkbox).not_to_be_checked()
    panel.locator('li').filter(has_text='D:/Rock').get_by_role('button',name='Entfernen').click()
    expect(panel.get_by_text('D:/Rock',exact=True)).to_have_count(0)
    assert p.evaluate('trainingDialogs.map(d=>[d.directory,d.multiple])')==[[True,True],[False,False]]
    p.evaluate("Object.assign(window.testTrainingState,{phase:'scanning',stage:'scan',inventory_ready:false,file:'D:/Musik/Probe.wav',found:41,observed_ms:Date.now()})")
    expect(panel.get_by_role('status')).to_contain_text('41 Audiodateien gefunden')
    assert panel.get_by_role('progressbar',name='Gesamtfortschritt').get_attribute('value') is None
    p.evaluate("Object.assign(window.testTrainingState,{phase:'analyzing',stage:'describe',inventory_ready:true,unique:485,processed:0,current:1,observed_ms:Date.now()-30000})")
    expect(panel.get_by_role('status')).to_contain_text('Keine aktuelle Rückmeldung')
    assert panel.locator('.training-step progress').count()==0
    p.evaluate("Object.assign(window.testTrainingState,{units_done:24,units_total:0,observed_ms:Date.now()})")
    expect(panel.get_by_role('status')).to_contain_text('24 Textbausteine')
    assert panel.get_by_role('progressbar',name='Erstelle die Songanalyse').get_attribute('value') is None
    assert not ui.errors,ui.errors
    ctx.close()
    print('Training UI: folder dialog, old draft, counts, pause, resume, verified relink, apply toggle and remove passed.')
