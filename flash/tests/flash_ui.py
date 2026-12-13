"""Real 0.1.40 app assets in Chromium with the Tauri boundary simulated."""
import browser as b
from playwright.sync_api import sync_playwright,expect
import tempfile,sys
from pathlib import Path
b.init=b.init.replace('synthesis: "acestep-v15-sft-Q8_0.gguf"','synthesis: "acestep-v15-xl-sft-Q8_0.gguf"')
b.init=b.init.replace('  const callbacks = new Map();','  songs[0].params.song_engine="ace-flash";songs[0].params.model_selection={provider:"ace-flash",synthesis:"f16"};songs[0].engine="ace-flash";songs[0].title="Create a wordless festival anthem where euphoric orchestral tran";const callbacks = new Map();')
b.init+=r"""
{
const api=window.__TAURI_INTERNALS__,prior=api.invoke,original=window.fetch.bind(window),urls=api.convertFileSrc, tasks=new Map();
globalThis.flashReq=[];
let exists=false,part=0;
function models(){return {dir:'D:\\Musik\\Modelle',models:Object.fromEntries(['q8','f16'].map((profile,i)=>[profile,{total:i?10301629120:6772986560,installed:i?false:exists,exists:i?false:exists,partial:i?0:part,file:i?'ace-music-v1-flash-f16.gguf':'ace-music-v1-flash-q8_0.gguf'}]))}}
api.invoke=async(name,args={})=>{
 if(name==='save_folder'){
  if(args.id==='@sioni-task-cancel'&&tasks.has(args.name)){tasks.get(args.name).cancel=true;return {}}
  if(args.id==='@sioni-task-read'&&tasks.has(args.name)){tasks.delete(args.name);return {}}
  if(args.id?.startsWith('@sioni-production/')){
   const req=JSON.parse(args.id.slice(18));
   if(['ace-flash-v1','model-library'].includes(req.action)){
    tasks.set(args.name,{req,count:0});if(req.op)flashReq.push(req);
    return {}
   }
  }
 }
 return prior(name,args);
};
api.convertFileSrc=s=>{let id=String(s).match(/sioni-task-([a-f0-9-]+)\.json$/)?.[1];return id&&tasks.has(id)?'flash-test:'+id:urls(s)};
window.fetch=async(url,o)=>{
 if(String(url).includes(".sioni-library-revision"))return new Response("1");
 if(!String(url).startsWith('flash-test:'))return original(url,o);
 const t=tasks.get(url.slice(11)), n=++t.count,r=t.req;
 const reply=value=>new Response(JSON.stringify(value));
 if(t.cancel)return reply({state:'cancelled',models:models().models});
 if(r.action==='model-library')return reply({state:'done',result:{files:[],rows:[]}});
 if(r.op==='install'&&r.profile==='f16'){
   const data=models();
   data.models.f16.partial=data.models.f16.total;
   return reply({state:'error',error:'Zugriff verweigert. Teildatei erhalten.',...data})
 }
 if(r.op==='install'){
  if(n<3){part=1584244000;return reply({state:'download',bytes:part,total:6772986560,speed:27332376,elapsed:n})}
  if(n<7)return reply({state:'verify',bytes:5555564000,total:6772986560,elapsed:n});
  if(n<9)return reply({state:'adopt',bytes:6772986560,total:6772986560,elapsed:n});
  part=0;exists=true;
 }
 if(r.op==='remove'){exists=false;part=0;}
 if(r.op==='suggest_title')return reply({state:'done',result:{suggestion:'After the Floodlights'}});
 if(r.op==='lyrics'){
  if(n<4)return reply({state:'writing',lm:'acestep-5Hz-lm-4B-Q8_0.gguf',elapsed:n});
  return reply({state:'done',result:{draft:'[Verse]\\nNoch brennt ein Licht am Hafen.\\n[Chorus]\\nKomm mit aufs Meer.'}})
 }
 if(r.op==='generate'){
  if(r.options.autoLyrics&&n<3)return reply({state:'writing',lm:'acestep-5Hz-lm-4B-Q8_0.gguf',elapsed:n});
  if(n<5)return reply({state:n===1?'load':'compose',frames:(n-1)*250,total:r.options.seconds*25,elapsed:n});
  return reply({state:'done',result:{title:r.options.title||'Unter Flutlicht',file:'test-song.wav',song:'test-song',duration:r.options.seconds-5,requested:r.options.seconds,abc:'X:1\nK:C\nC E G'}})
 }
 return reply({state:'done',result:models()})
};
}
"""
dest=Path('screens');dest.mkdir(exist_ok=True)
with sync_playwright() as pw,tempfile.TemporaryDirectory() as prof:
 ctx,p=b.open_session(pw,prof)
 def check(k):
  e=p.locator(k)
  e.wait_for(state="visible",timeout=12000)
  return e
 def snap(name):p.screenshot(path=str(dest/(name+'.png')))
 try:
  p.set_viewport_size(dict(width=1600,height=900))
  picker=check('#song-engine')
  assert picker.input_value()=='ace-step'
  picker.select_option('ace-flash')
  check('#flash-caption')
  check('.flash-creator .aktion:has-text("Q8")')
  snap('initial')
  row=p.locator('article[data-id="song-0"]')
  row.locator('button[aria-label*="Klicken zum Umbenennen"]').click()
  check('.flash-suggest').click()
  expect(row.locator('.t-edit')).to_have_value('After the Floodlights')
  snap('title-suggestion')
  row.locator('.t-edit').press('Escape')
  expect(row.locator('.song-title')).to_contain_text('Create a wordless')
  row.locator('button[aria-label*="Klicken zum Umbenennen"]').click()
  check('.flash-suggest').click()
  expect(row.locator('.t-edit')).to_have_value('After the Floodlights')
  row.locator('.t-edit').press('Enter')
  expect(row.locator('.song-title')).to_have_text('After the Floodlights',timeout=6500)
  p.locator('#flash-caption').fill('Melodischer Rock, warmer Bass, 110 BPM')
  p.locator('.flash-creator .aktion').click()
  check('.flash-creator [data-stage="download"]')
  p.locator('.flash-creator .flash-progress button').click()
  check('.flash-creator :text-is("Abgebrochen")')
  check('.flash-creator .aktion:has-text("Fortsetzen")')
  p.locator('.flash-creator .aktion').click()
  check('.flash-creator [data-stage="verify"]')
  check('.flash-creator [data-stage="adopt"]')
  check('#flash-generate')
  p.locator('.flash-mode button').last.click()
  assert p.locator('#flash-title').get_attribute('placeholder')=='Wird automatisch erstellt'
  assert p.locator('#flash-voice').input_value()=='auto'
  p.locator('#flash-voice').select_option('male')
  p.locator('#flash-lang').select_option('de')
  snap('vocal-auto')
  for width,height in [(1366,768),(1600,900),(1920,1080),(2560,1440)]:
   p.set_viewport_size(dict(width=width,height=height));p.wait_for_timeout(140)
   box=p.locator('.flash-creator').evaluate("e=>[e.clientWidth,e.scrollWidth,e.getBoundingClientRect().bottom]")
   assert box[0]>=box[1]-1,box
   assert p.locator("#flash-generate").bounding_box()["y"]+35<=height-73,(width,height,box)
   snap('vocals-'+str(width))
  p.set_viewport_size(dict(width=1600,height=900))

  p.locator('#flash-generate').click()
  check('.flash-creator [data-stage="writing"]')
  snap('writing')
  req=p.evaluate('flashReq.at(-1)')
  assert req['options']['autoLyrics'] and req['options']['voice']=='male' and req['options']['lyrics']=='' and req['options']['title']==''
  check('.flash-result :text-is("Unter Flutlicht")')
  p.locator('#flash-draft').click()
  check('.flash-creator [data-stage="writing"]')
  p.locator('.flash-creator .flash-progress button').click()
  check('.flash-creator :text-is("Abgebrochen")')
  assert p.locator('#flash-lyrics').input_value()==''
  p.locator('#flash-draft').click()
  expect(p.locator('#flash-lyrics')).to_have_value('[Verse]\\nNoch brennt ein Licht am Hafen.\\n[Chorus]\\nKomm mit aufs Meer.',timeout=10000)
  assert not p.locator('#flash-draft').count()
  p.locator('#flash-voice').select_option('female')
  snap('vocal-draft')
  p.locator('#flash-lyrics').fill('[Verse]\nWir fliegen durch die Nacht.\n[Chorus]\nDas Feuer ist entfacht.')
  p.locator('#flash-lang').select_option('de')
  p.locator('#flash-title').fill('Durch die Nacht')
  p.locator('.flash-extra summary').click()
  p.locator('#flash-score').check()
  p.locator('#flash-generate').click()
  check('.flash-creator [data-stage="compose"]')
  snap('compose')
  check('.flash-result')
  req=p.evaluate('flashReq.at(-1)')
  assert req['options']['language']=='de' and req['options']['score'] and req['options']['seconds']>=180 and req['profile']=='q8'
  assert req['options']['lyrics'].startswith('[Verse]') and not req['options']['autoLyrics'] and req['options']['voice']=='female' and req['options']['title']=='Durch die Nacht'
  p.locator('#flash-auto').uncheck()
  p.locator('#flash-seconds').fill('231')
  p.locator('.flash-mode button').first.click()
  p.locator('#flash-generate').click()
  check('.flash-creator [data-stage="compose"]')
  p.locator('.flash-creator .flash-progress button').click()
  check('.flash-creator :text-is("Abgebrochen")')
  req=p.evaluate('flashReq.at(-1)')
  assert req['options']['seconds']==231 and req['options']['lyrics']=='' and req['options']['language']=='auto' and req['options']['voice']=='auto' and not req['options']['autoLyrics']
  assert not p.locator('.flash-creator [role=alert]').count()
  p.locator('#flash-model').select_option('f16')
  check('.flash-creator .aktion:has-text("F16")')
  p.locator('.flash-creator button:has-text("Modell")').first.click()
  check('.flash-shelf')
  snap('models')
  p.locator('.flash-shelf button:has-text("Herunterladen")').click()
  check('.flash-shelf [role=alert]')
  check('.flash-shelf button:has-text("Prüfen und übernehmen")')
  assert p.locator('.flash-shelf button:has-text("Erneut prüfen")').count()==1
  snap('model-recovery')
  p.locator('.flash-shelf button:has-text("Erneut prüfen")').click()
  check('.flash-shelf button:has-text("Herunterladen")')
  assert p.locator('.flash-shelf article').count()==2
  p.locator('.model-filters input').fill('F16')
  assert p.locator('.flash-shelf article').count()==1
  p.locator('.model-filters input').fill('')
  p.locator('.model-filters select').select_option('ACE Music')
  p.locator('.flash-shelf button:has-text("Im Generator")').click()
  check('#flash-generate')
  p.locator('.flash-extra summary').click()
  for width,height in [(1366,768),(1600,900),(1920,1080),(2560,1440)]:
   p.set_viewport_size(dict(width=width,height=height));p.wait_for_timeout(140)
   box=p.locator('.flash-creator').evaluate("e=>[e.clientWidth,e.scrollWidth,e.getBoundingClientRect().bottom]")
   assert box[0]>=box[1]-1,box
   assert p.locator("#flash-generate").bounding_box()["y"]+35<=height-73,(width,height,box)
   print(width,box)
   snap('generator-'+str(width))
  picker.select_option('stable-audio')
  check('.stable-creator')
  assert not p.locator('.flash-creator').count()
  picker.select_option('ace-step')
  assert not p.locator('.flash-creator').count()
  picker.select_option('ace-flash')
  assert p.locator('#flash-caption').input_value().startswith('Melodischer')
  assert not b.errors,b.errors
  print('PASS: startup, download, cancel, resume, recovery, verify, automatic and manual titles, voice preferences, lyric generation, draft, vocals, score, duration, result, Q8/F16, model filters, return, layout, Stable Audio, ACE-Step')
 except Exception:
  print('UI:',p.locator('body').inner_text()[:620],b.errors,p.evaluate('flashReq.slice(-2)'))
  snap('error')
  raise
 finally:ctx.close()
