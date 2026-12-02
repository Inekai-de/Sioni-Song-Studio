"""One real renderer covers Stable Audio, queue, remix, stems and the existing song list."""
import importlib.util,io,json,mimetypes,tempfile,wave
from production_layout import fits, generator, guide, mixer, stem_fixture
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect,sync_playwright
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('fixture',here/'browser.py');ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init=ui.init.replace('  const callbacks =','  window.fixtureSongs=songs;window.fixtureSettings=settings;const callbacks =')
ui.init+="""
if(window.top===window){
const answers=new Map();window.panelsOpened=[];window.revision=1;window.submissions=[];
const native=window.__TAURI_INTERNALS__,previous=native.invoke,origFetch=window.fetch.bind(window);
native.convertFileSrc=s=>String(s).includes('.sioni-library-revision')?'sioni:revision':String(s).replace(/^.*sioni-task-(.*)\\.json$/,'sioni:task-$1');
window.fetch=(p,options)=>p==='sioni:revision'?Promise.resolve(new Response(String(revision))):String(p).startsWith('sioni:task-')?Promise.resolve(new Response(JSON.stringify(answers.get(String(p).slice(11))||{}))):origFetch(p,options);
native.invoke=async(n,a={})=>{
 if(n==='open_studio_help')return false;
 if(n==='save_folder' && a.id.startsWith('@sioni-production/')){
  const x=JSON.parse(a.id.slice(18));let result={};submissions.push(x);
  if(x.action==='tool-open'){panelsOpened.push(x.mode);result={url:'http://127.0.0.1:19832/',token:'studio-qa',mode:x.mode};}
  if(x.action==='queue-read')result={jobs:[{id:'piano',title:'Mein Instrumental',status:'running',kind:'song',progress:42}],downloads:[{id:'sample',file:'Modell',phase:'done',downloaded:100,total:100}]};
  if(x.action==='stable-status')result={supported:true,installed:true};
  if(x.action==='stable-start'){const row={...fixtureSongs[0],id:'instrumental-test',title:x.title,status:'sioni-running',file:null,message:'Loading models'};fixtureSongs.unshift(row);revision++;result={song:row.id};}
  answers.set(a.name,{state:'done',result});return{};
 }
 if(n==='save_folder'&&a.id.startsWith('@sioni-task'))return {};
 return previous(n,a);
};}
"""
panel=here.parent/'studio/src-tauri/resources/panels'
with sync_playwright() as pw,tempfile.TemporaryDirectory() as temp:
    holder={}
    wav=io.BytesIO()
    with wave.open(wav,'wb') as sound:
        sound.setparams((2,2,44100,0,'NONE','not compressed'));sound.writeframes(bytes(44100*4))
    def setup(ctx):
        def route(r):
            path=urlparse(r.request.url).path
            if path=='/sample.wav':return r.fulfill(body=wav.getvalue(),content_type='audio/wav')
            if path in ['/', '/panel.js','/panel.css','/worklet.js','/decode.js']:
                f=panel/('index.html' if path=='/' else path[1:]);return r.fulfill(body=f.read_bytes(),content_type=mimetypes.guess_type(f.name)[0])
            assert r.request.headers.get('authorization')=='Bearer studio-qa'
            cmd=path.split('/')[-1];fallback={}
            vals={'discover_hugging_face_models':{'unavailable_repositories':[],'candidates':[]},'get_settings':holder.get('settings',{}),'get_song':holder.get('song',{}),'model_catalog':holder.get('models',{}),'queue':{'active':False},'work_queue':{'jobs':[],'downloads':[]},'panel_events':{'cursor':0,'events':[]},'stem_jobs':[],'engine_package_status':[],'stem_models':{'models':[],'installed':[],'engine_installed':False,'platform_supported':True},'stem_song_source':{'id':'qa','name':'Black Knight','song_id':'song-0','duration':24,'sample_rate':44100,'channels':2,'online':True},'health':{},'completed_work':{'jobs':[],'has_more':False}}
            vals.update(holder.get('stems',{}))
            if cmd=='stem_latest_project':return r.fulfill(body=json.dumps(holder.get('latest')),content_type='application/json')
            if cmd in ('stem_project_audio','stem_source_audio'):return r.fulfill(json='http://127.0.0.1:19832/sample.wav')
            if cmd=='read_song_audio':return r.fulfill(content_type='application/octet-stream',body=wav.getvalue())
            return r.fulfill(json=vals.get(cmd,fallback))
        ctx.route('http://127.0.0.1:19832/**',route)
    ctx,p=ui.open_session(pw,Path(temp),setup)
    holder.update(settings=p.evaluate("fixtureSettings"),song=p.evaluate("fixtureSongs[0]"),models=json.loads((here.parent/'studio/models/catalog.json').read_text()))
    standard={'provider':'ace-step','synthesis':'acestep-v15-sft-Q8_0.gguf','language':'acestep-5Hz-lm-1.7B-Q8_0.gguf'}
    holder['models'].update(selection=standard,profiles=[],recommended_profiles=[standard],hardware={'platform':'windows','ram_bytes':32*1024**3,'vram_bytes':12*1024**3,'cpu_only':False},busy=False)
    holder['settings'].update(model_provider=standard['provider'],synthesis_model=standard['synthesis'],lm_model=standard['language'],recommended_profiles=[standard],expert_mode=False)
    p.locator('#song-engine').select_option('stable-audio')
    form=p.locator('.stable-creator')
    form.get_by_label('Musikbeschreibung').fill('Piano and evolving strings')
    form.get_by_label('Titel',exact=True).fill('Mein Instrumental')
    form.get_by_role('button',name='Generieren',exact=True).click()
    row=p.locator('#library [data-id="instrumental-test"]')
    expect(row).to_contain_text('Mein Instrumental')
    p.evaluate("Object.assign(fixtureSongs.find(x=>x.id==='instrumental-test'),{status:'done',file:'Mein Instrumental.wav',path:'D:/Songs/Mein Instrumental.wav',message:null,finished_at:new Date().toISOString()});revision++")
    play=row.get_by_role('button',name='Abspielen',exact=True)
    expect(play).to_be_enabled(timeout=8000)
    play.click()
    p.wait_for_function("audioReads.includes('instrumental-test') && mediaStarts.includes('instrumental-test')",timeout=9000)
    p.locator('#library [data-id="song-0"] .song-title').click()
    form.get_by_role('button',name='Produktionswarteschlange').click()
    dialog=p.locator('dialog.sioni-inline-panel[open]')
    expect(dialog).to_contain_text('Mein Instrumental');assert dialog.locator('iframe').count()==0
    expect(dialog.get_by_text('Läuft · 42 %')).to_be_visible();expect(dialog.get_by_role('button',name='Abbrechen')).to_have_count(1)
    dialog.get_by_role('button',name='Schließen').click()
    for title,mode,inside in [('Erweiterter Generator','create','#genForm'),('Remix erstellen','remix','#remixForm'),('Spuren trennen','stems','.stem-studio-inline'),('Mixer öffnen','mix','.stem-mixer, .original-mixer, .mixer-view, [class*="mixer"]')]:
        p.get_by_role('button',name='Produktion',exact=True).filter(visible=True).first.click()
        p.get_by_role('button',name=title,exact=True).click()
        frame=dialog.frame_locator('iframe')
        try:
            expect(frame.locator(inside).first).to_be_visible(timeout=9000)
        except AssertionError:
            print("Panel failed",mode,[(f.url,f.locator("body").inner_text()[:750]) for f in p.frames], "page errors",ui.errors,flush=True)
            raise
        assert frame.locator('#library,.workspace-navigation,.titlebar').count()==0
        if mode=='create':generator(frame,p)
        if mode=='remix':
            expect(frame.locator('.remix-source')).to_contain_text('Black Knight');fits(frame.locator('body'))
        if mode=='stems':
            frame.get_by_role('button',name='Engines',exact=True).click();expect(frame.locator('[data-view=engines]')).to_be_visible()
            frame.locator('button.back').click();frame.get_by_role('button',name='Spurprojekte').click();expect(frame.locator('.stem-projects')).to_be_visible()
        if mode=='mix':mixer(frame,p,1)
        assert len(ctx.pages)==1
        dialog.get_by_role('button',name='Schließen').click()
        expect(dialog).to_have_count(0)
    holder['stems']=stem_fixture()
    p.get_by_role('button',name='Produktion',exact=True).filter(visible=True).first.click();p.get_by_role('button',name='Spuren trennen',exact=True).click()
    frame=dialog.frame_locator('iframe');button=frame.get_by_role('button',name='Weiter');button.click();expect(frame.locator('.stem-steps [aria-current=step]')).to_have_text('Trennziel')
    button.click();expect(frame.locator('.stem-summary')).to_contain_text('Black Knight');fits(frame.locator('body'))
    frame.get_by_role('button',name='Spurprojekte').click();frame.locator('.stem-projects').get_by_role('button',name='Mixer',exact=True).click()
    mixer(frame,p,4);dialog.get_by_role('button',name='Schließen').click()
    decision=frame.get_by_role('dialog',name='Ungespeicherte Mischung');expect(decision.get_by_role('button',name='Abbrechen')).to_be_focused()
    decision.get_by_role('button',name='Abbrechen').click();expect(frame.locator('.mixer-master')).to_be_visible()
    dialog.get_by_role('button',name='Schließen').click();decision.get_by_role('button',name='Änderungen verwerfen').click();expect(dialog).to_have_count(0)
    assert p.evaluate("panelsOpened")==['create','remix','stems','mix','stems']
    guide(ctx,p)
    assert p.locator('#library [data-id="song-0"]').count()==1
    assert not ui.errors,ui.errors
    ctx.close()
print('All five production tools, model and engine navigation, four-track mixer, unsaved edits, responsive layouts, help search and existing library playback passed.')
