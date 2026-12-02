"""Use the real song row, upload action and generators for every main music model."""
import importlib.util, json, os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
p=Path(__file__).parent
spec=importlib.util.spec_from_file_location('fixture',p/'browser.py');ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init="window.workFixture=true;\n"+ui.init+'''
const base=window.__TAURI_INTERNALS__.invoke,api=window.__TAURI_INTERNALS__,fetchPrevious=window.fetch.bind(window),responses=new Map();
const urlPrevious=api.convertFileSrc;api.convertFileSrc=(path,...rest)=>String(path).includes('sioni-task-')?'test-response:'+String(path).split('sioni-task-').pop().split('.json')[0]:urlPrevious(path,...rest);
window.fetch=(url,...rest)=>String(url).startsWith('test-response:')?Promise.resolve(new Response(JSON.stringify(responses.get(String(url).split(':')[1])))):fetchPrevious(url,...rest);
window.analysisCalls=0;window.stableJobs=[];
api.invoke=async(n,a={})=>{
 if(n==='analyze'){analysisCalls++;return {caption:'Streicher über einem leisen Klavier',bpm:88,keyscale:'D minor',timesignature:'4',duration:580};}
 if(n==='song_engine_catalog')return ['yue2','minimax_music3','heartmula'].map(id=>({id,ready:true}));
 if(n==='save_folder'&&a.id?.startsWith('@sioni-production/')){const v=JSON.parse(a.id.slice(18));if(v.action==='stable-start')stableJobs.push(v);responses.set(a.name,{state:'done',result:v.action==='stable-status'?{supported:true,installed:true,title_model:true}:{song:'new'}});return {};}
 if(n==='save_folder'&&a.id?.startsWith('@sioni'))return {};
 return base(n,a);
};
'''
with sync_playwright() as pw,tempfile.TemporaryDirectory() as temp:
 ctx,page=ui.open_session(pw,Path(temp));page.locator('#library [data-id="song-0"] .song-title').click()
 for engine in ['stable-audio','yue2','minimax_music3','heartmula','ace-step']:
  page.locator('#song-engine').select_option(engine)
  form=page.locator('.stable-creator' if engine=='stable-audio' else '#genForm');mode=form.get_by_label('Längenmodus');mode.select_option('fixed')
  slider=form.get_by_role('slider',name='Länge',exact=True);slider.focus();slider.press('Home');slider.press('ArrowRight');fixed=slider.input_value()
  page.get_by_role('button',name='Als Analysevorlage verwenden').click()
  expect(form.locator('textarea').first).to_have_value(__import__('re').compile('Streicher'));expect(slider).to_have_value(fixed)
  mode.select_option('auto')
  plan=form.locator('.sioni-duration .small')
  expect(plan).to_have_text(re.compile(r'Geplant · [0-9]+:[0-5][0-9]'))
  minutes,seconds=map(int,plan.inner_text().split(' · ')[1].split(':'))
  assert minutes*60+seconds not in (73,380,580),(engine,plan.inner_text())
  if engine=='stable-audio':
   form.get_by_role('button',name='Generieren',exact=True).click();page.wait_for_function('stableJobs.length===1');job=page.evaluate('stableJobs[0]');assert job['duration']==job['target_seconds']==minutes*60+seconds and job['analysis_source']['song_id']=='song-0' and '88 BPM' in job['prompt'],job
   # Start each song from the ordinary form with the same long reference and fixed seed.
   form.get_by_label('Modell',exact=True).select_option('medium-q8_0')
   form.get_by_label('Seed',exact=True).fill('21')
   actual=[]
   for index,(prompt,display) in enumerate([
     ('Short synthesizer stinger at 160 BPM','0:06'),('Piano jingle at 80 BPM','0:12'),
     ('Cinematic trailer with brass at 108 BPM','1:12'),('Piano ballad at 72 BPM','4:05'),
     ('Ruhige harmonische Meditationsmusik bei 76 BPM','4:58'),
   ],2):
    form.get_by_label('Musikbeschreibung').fill(prompt)
    expect(plan).to_have_text('Geplant · '+display)
    form.get_by_role('button',name='Generieren',exact=True).click()
    page.wait_for_function('n=>stableJobs.length===n',arg=index)
    submitted=page.evaluate('stableJobs.at(-1)')
    m,s=map(int,display.split(':'));assert submitted['duration']==submitted['target_seconds']==m*60+s
    assert submitted['analysis_source']['song_id']=='song-0' and submitted['duration_mode']=='auto'
    actual.append(submitted)
   if path:=os.getenv('SIONI_QA_AUDIO_REQUESTS'):
    Path(path).write_text(json.dumps(actual))
   mode.select_option('fixed')
   slider.focus();slider.press('End')
   expect(slider).to_have_value('380')
   form.get_by_role('button',name='Generieren',exact=True).click()
   page.wait_for_function("stableJobs.at(-1).duration_mode==='fixed'")
   assert page.evaluate('stableJobs.at(-1).target_seconds')==380
   form.locator('.stable-source button').click()
   form.get_by_label('Musikbeschreibung').fill('Piano jingle at 80 BPM')
   mode.select_option('auto')
   page.locator('#song-engine').select_option('ace-step')
   page.locator('#song-engine').select_option('stable-audio')
   expect(form.get_by_label('Musikbeschreibung')).to_have_value('Piano jingle at 80 BPM')
   expect(form.locator('.stable-source')).to_have_count(0)
   expect(plan).to_have_text('Geplant · 0:12')
   form.get_by_label('Musikbeschreibung').fill('Ruhige harmonische Meditationsmusik')
   expect(plan).to_have_text('Geplant · 4:25')
  else:expect(form.locator('.sioni-analysis-source')).to_contain_text('Black Knight')
  if engine=='ace-step':
   form.get_by_role('button',name='Individuell',exact=True).click()
   form.get_by_role('switch').uncheck()
   tempo=form.locator('input[name=bpm]');tempo.focus();tempo.press('End')
   expect(tempo).to_have_value('200')
   form.locator('#genBtn').click();page.wait_for_function("generations.length>0")
   job=page.evaluate('generations.at(-1)')
   assert job['bpm']==200 and job['keyscale']=='D minor' and '88 BPM' not in job['prompt'],job

 assert page.evaluate('analysisCalls')==5 and not ui.errors,ui.errors
 # Restore a 0.1.18 draft exactly as it could exist on an installed desktop.
 page.evaluate("""() => {
   localStorage.setItem('sioni-song-length-mode-v1','auto');
   localStorage.setItem('sioni-stable-instrumental-v1',JSON.stringify({
     profile:'medium-f16',prompt:'Piano ballad at 72 BPM. Original duration 9:40.',duration:380,seed:'21',
     source:{kind:'file',name:'Orchester.wav'},reference_duration:580,bpm:88
   }));
 }""")
 page.reload()
 page.locator('#song-engine').select_option('stable-audio')
 form=page.locator('.stable-creator')
 expect(form.locator('.sioni-duration .small')).to_have_text('Geplant · 4:05')
 form.get_by_label('Längenmodus').select_option('fixed')
 expect(form.get_by_role('slider',name='Länge',exact=True)).to_have_value('380')
 assert not ui.errors,ui.errors
print('Five generators accepted a long reference without forcing its duration. Stable Audio queued five distinct automatic lengths (6, 12, 72, 245 and 298 seconds), with fixed 380 seconds tested separately.')
