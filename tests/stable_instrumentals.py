"""Start from the real engine picker and verify the editable instrumental and sample workflow."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("studio_fixture", here / "browser.py")
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)
# Production updates the indexed catalog separately from the React query cache.
ui.init=ui.init.replace('  globalThis.requests = [];', '''
  globalThis.nativeSongState=(id,status,params)=>{
    let song=songs.find(row=>row.id===id);
    if(!song){song={...songs[0],id,group_id:id,title:'Meditation',letter:'',lyrics:'',status};songs.unshift(song);}
    Object.assign(song,{status,params:params||song.params,message:status==='done'?null:'Saving audio · 0:00',file:status==='done'?'meditation.wav':null,result_meta:status==='done'?{duration:265,duration_source:'wav'}:null});
  };
  globalThis.requests = [];
''')
ui.init += """
window.draftWrites=[];
const storageWrite=Storage.prototype.setItem;
Storage.prototype.setItem=function(key,value){if(key==='sioni-stable-instrumental-v1')window.draftWrites.push(value);return storageWrite.call(this,key,value);};
window.stableRequests=[]; window.loadedProfile=false; const replies=new Map();
const previousInvoke=window.__TAURI_INTERNALS__.invoke;
const previousURL=window.__TAURI_INTERNALS__.convertFileSrc;
window.__TAURI_INTERNALS__.convertFileSrc=(path,...rest)=>{
 const m=String(path).match(/sioni-task-([a-f0-9-]+)\\.json$/);
 if(m) return "sioni-test:"+m[1];return previousURL(path,...rest);
};
const previousFetch=window.fetch.bind(window);
window.fetch=(input,init)=>String(input).startsWith("sioni-test:")
 ? Promise.resolve(new Response(JSON.stringify(replies.get(String(input).slice(11))),{status:200}))
 : previousFetch(input,init);
window.__TAURI_INTERNALS__.invoke=async(name,args)=>{
 if(name==="save_folder" && args.id?.startsWith("@sioni-production/")){
  const intent=JSON.parse(args.id.slice(18));stableRequests.push(intent);
  if(intent.action==="stable-model"){replies.set(args.name,{state:"download",done:5,total:10});setTimeout(()=>{window.loadedProfile=true;replies.set(args.name,{state:"done",result:{installed:true}});},1200);return {};}
  if(intent.action==="stable-start"){
    const id="stable-"+intent.duration_mode;
    nativeSongState(id,'sioni-running',{...intent,song_engine:'stable-audio',instrumental:true,model_selection:{provider:'stable-audio-3',synthesis:intent.profile}});
    replies.set(args.name,{state:'done',result:{song:id}});return {};
  }
  const result=intent.action==="stable-status"?{supported:true,installed:window.loadedProfile}:{song:"made"};
  replies.set(args.name,{state:"done",result});return {};
 }
 if(name==="save_folder" && args.id?.startsWith("@sioni-task"))return {};
 return previousInvoke(name,args);
};
"""
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp))
    page.locator("#song-engine").select_option("stable-audio")
    form=page.locator(".stable-creator")
    expect(form).to_be_visible()
    expect(form.get_by_label("Modell",exact=True)).to_have_value("medium-f16")
    expect(form.locator('select[name=lead_voice]')).to_have_count(0)
    field=form.get_by_label("Musikbeschreibung")
    page.wait_for_timeout(380);page.evaluate("draftWrites.length=0")
    field.press_sequentially("Piano und Streicher",delay=3)
    page.wait_for_function("draftWrites.length>0")
    assert len(page.evaluate("draftWrites"))==1
    field.fill("Ruhiger Auftakt")
    page.locator("#song-engine").select_option("ace-step")
    page.locator("#song-engine").select_option("stable-audio")
    expect(field).to_have_value("Ruhiger Auftakt")
    form.get_by_label("Harmonie",exact=True).select_option("flowing")
    expect(form.get_by_label("Längenmodus")).to_have_value("auto")
    form.get_by_label("Längenmodus").select_option("fixed")
    expect(form.get_by_role("slider",name="Länge")).to_have_attribute("max","380")
    form.get_by_label("Musikbeschreibung").fill("Cinematic strings and distant horns")
    form.get_by_label("Titel",exact=True).fill("Über den Ringen")
    form.get_by_role("button",name="Modell laden",exact=False).click()
    expect(form.locator("progress")).to_have_attribute("value","5")
    page.wait_for_function("window.loadedProfile")
    expect(form.get_by_role("button",name="Generieren",exact=True)).to_be_enabled()
    # Reproduce the reported automatic 4:25 plan and compare it with a fixed 4:25 job.
    form.get_by_label("Musikbeschreibung").fill("ruhige, wohlklingende und harmonische meditationsmusik")
    form.get_by_label("Seed",exact=True).fill("21")
    form.get_by_label("Längenmodus").select_option("auto")
    expect(form.locator('.sioni-duration')).to_contain_text('4:25')
    def submit(mode):
        form.get_by_role('button',name='Generieren',exact=True).click()
        row=page.locator(f'#library article[data-id="stable-{mode}"]')
        expect(row.locator('.generation-progress')).to_contain_text('Saving audio',timeout=9000)
        # No focus, marker or fake library-changed event wakes the page.
        page.evaluate("id=>nativeSongState(id,'done')", f'stable-{mode}')
        expect(row.locator('.round.has-cover')).to_be_visible(timeout=9000)
        expect(row.locator('.song-duration')).to_have_text('4:25')
        row.locator('.song-title').click()
        expect(page.locator('.song-inspector .song-facts')).to_contain_text('Medium F16')
        return page.evaluate("mode=>stableRequests.filter(r=>r.action==='stable-start'&&r.duration_mode===mode).at(-1)",mode)
    automatic=submit('auto')
    assert 'shared chord tones' in automatic['style'] and 'vocals' not in automatic['prompt']
    form.get_by_label('Längenmodus').select_option('fixed')
    slider=form.get_by_role('slider',name='Länge')
    slider.evaluate("e=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'265');e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}")
    expect(form.locator('.stable-duration .knob')).to_have_text('4:25')
    fixed=submit('fixed')
    for key in ('prompt','profile','seed','duration','title'):
        assert automatic[key]==fixed[key],key
    assert automatic['duration']==265 and fixed['target_seconds']==265
    form.get_by_label('Musikbeschreibung').fill('Cinematic strings and distant horns')
    form.get_by_label("Modell",exact=True).select_option("small-music-q8_0")
    expect(form.get_by_role("slider",name="Länge")).to_have_value("15")
    expect(form.get_by_role("slider",name="Länge")).to_have_attribute("max","120")
    duration=form.get_by_role("slider",name="Länge")
    duration.focus();duration.press("End");expect(duration).to_have_value("120")
    expect(form.locator(".stable-duration .knob")).to_have_text("2:00")
    duration.press("Home");expect(duration).to_have_value("5")
    for _ in range(7):duration.press("ArrowRight")
    expect(duration).to_have_value("12")
    expect(form.locator(".stable-duration .knob")).to_have_text("0:12")
    form.get_by_label("Seed",exact=True).fill("42")
    form.get_by_role("button",name="Generieren",exact=True).click()
    expect(form.get_by_role("status")).to_have_text("Die Aufnahme erscheint in deiner Bibliothek.")
    job=page.evaluate("stableRequests.filter(x=>x.action==='stable-start').at(-1)")
    assert job['profile']=="stable-audio-3-small-music-q8_0" and job["duration"]==12 and job["seed"]==42
    assert job['title']=="Über den Ringen" and job['prompt']=="Cinematic strings and distant horns"
    page.reload()
    expect(page.locator(".stable-creator").get_by_label("Titel",exact=True)).to_have_value("Über den Ringen")
    page.locator("#song-engine").select_option("ace-step")
    description=page.locator('textarea[name="prompt"]')
    if not description.count():description=page.locator("#prompt")
    if not description.count():description=page.locator("main textarea").first
    description.fill("Low brass and a four-note synth motif")
    switch=page.locator('[name="instrumental"]')
    if switch.is_checked():switch.click()
    switch.click()
    expect(page.locator("#song-engine")).to_have_value("stable-audio")
    expect(form.get_by_label("Musikbeschreibung")).to_have_value("Low brass and a four-note synth motif")
    assert not ui.errors,ui.errors
    ctx.close()
print("Stable Audio model setup, duration limits, named sample, seed, persisted draft and pure instrumental hand-off passed.")
