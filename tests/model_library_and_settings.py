"""Exercise the normal model manager, playback preferences, and the approved 1672px layout."""
import importlib.util, tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
here=Path(__file__).parent
spec=importlib.util.spec_from_file_location('release_browser',here/'browser.py');ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+='''
const native=window.__TAURI_INTERNALS__, prior=native.invoke,baseFetch=window.fetch.bind(window), results=new Map();
const installed=new Set(['medium-f16','small-music-q8_0']);let resident='small-music-q8_0';window.modelActions=[];
const files=['medium-f16','medium-q8_0','small-music-q8_0'];const choice=id=>({provider:'stable-audio-3',synthesis:'stable-audio-3-'+id,language:''});
function catalog(){return {providers:[{id:'stable-audio-3',name:'Stable Audio 3'}],profiles:files.map(id=>({name:id,files:[id+'.gguf'],selection:choice(id),available:true})),models:files.map(id=>({file:id+'.gguf',provider:'stable-audio-3',role:'weights',estimated_bytes:870123456,present:installed.has(id)}))};}
native.convertFileSrc=s=>String(s).includes('.sioni-library-revision')?'sioni:revision':String(s).replace(/^.*sioni-task-(.*)\\.json$/,'sioni:task-$1');
window.fetch=(p,o)=>p==='sioni:revision'?Promise.resolve(new Response('1')):String(p).startsWith('sioni:task-')?Promise.resolve(new Response(JSON.stringify(results.get(String(p).slice(11))||{}))):baseFetch(p,o);
native.invoke=async(n,a={})=>{if(n==='save_folder'&&a.id.startsWith('@sioni-production/')){const v=JSON.parse(a.id.slice(18));modelActions.push(v);let r={};
 if(v.action==='model-library')r=catalog();
 if(v.action==='model-load'&&v.selection?.provider==='stable-audio-3')resident=v.selection.synthesis.replace('stable-audio-3-','');
 if(v.action==='model-resident'||v.action==='model-load')r=resident?{phase:'ready',path:'C:/models/'+resident+'.gguf'}:{phase:'empty'};
 if(v.action==='model-install')installed.add(v.selection.synthesis.replace('stable-audio-3-',''));
 if(v.action==='model-remove')installed.delete(v.target.selection.synthesis.replace('stable-audio-3-',''));
 results.set(a.name,{state:'done',result:r});return{};} if(n==='save_folder'&&a.id.startsWith('@sioni-task'))return{};return prior(n,a);};
'''
with sync_playwright() as pw,tempfile.TemporaryDirectory() as work:
    ctx,p=ui.open_session(pw,Path(work));p.set_viewport_size({'width':1672,'height':941})
    p.locator('#btnSettings').click();dlg=p.locator('#settingsWorkspace');expect(dlg).to_be_visible()
    assert 'Handy-Zugriff' not in dlg.inner_text()
    dlg.get_by_role('tab',name='Wiedergabe',exact=True).click();follow=dlg.get_by_role('switch',name='Songtext automatisch scrollen');spin=dlg.get_by_role('switch',name='Schallplatte drehen');auto=dlg.get_by_role('switch',name='Autoplay')
    expect(follow).to_be_checked();spin.uncheck();follow.uncheck();auto.check();dlg.get_by_role('button',name='Verwerfen',exact=True).click()
    dlg.get_by_role('tab',name='Wiedergabe',exact=True).click();expect(spin).to_be_checked();expect(auto).not_to_be_checked();spin.uncheck();follow.uncheck();auto.check();dlg.locator('button[type=submit]').click();expect(dlg.get_by_text('Änderungen gespeichert.',exact=True)).to_be_visible()
    expect(p.locator('#player [role=switch]')).to_have_attribute('aria-checked','true');assert p.locator('html').get_attribute('data-record-motion')=='off'
    p.get_by_role('button',name='Modelle & Geräte',exact=True).click();mgr=p.locator('.sioni-model-library');expect(mgr.locator('.model-memory')).to_contain_text('Stable Audio 3 Small Music Q8',timeout=9000)
    expect(mgr.get_by_role('button',name='Löschen',exact=True).first).to_be_visible();search=mgr.get_by_role('searchbox');search.fill('medium');row=lambda name:mgr.locator('article').filter(has=p.get_by_text(name,exact=True))
    row('Stable Audio 3 Medium Q8').get_by_role('button',name='Installieren').click();expect(row('Stable Audio 3 Medium Q8').get_by_role('button',name='Löschen')).to_be_visible(timeout=9000)
    row('Stable Audio 3 Medium F16').get_by_role('button',name='In den Speicher laden').click();expect(mgr.locator('.model-memory')).to_contain_text('Stable Audio 3 Medium F16',timeout=9000);expect(row('Stable Audio 3 Medium F16').get_by_role('button',name='Löschen')).to_be_disabled()
    row('Stable Audio 3 Medium Q8').get_by_role('button',name='Löschen').click();confirm=p.get_by_role('dialog');confirm.get_by_role('button',name='Abbrechen').click();expect(row('Stable Audio 3 Medium Q8').get_by_role('button',name='Löschen')).to_be_visible()
    row('Stable Audio 3 Medium Q8').get_by_role('button',name='Löschen').click();p.get_by_role('dialog').get_by_role('button',name='Löschen').click();expect(row('Stable Audio 3 Medium Q8').get_by_role('button',name='Installieren')).to_be_visible(timeout=9000)
    search.fill('');assert mgr.evaluate('e=>e.clientWidth>760 && e.scrollWidth<=e.clientWidth+1');p.get_by_role('button',name='Musikgenerator',exact=True).click()
    p.locator('#library [data-id="song-1"] button').first.click();expect(p.locator('#player #playBtn svg.lucide-pause')).to_be_visible()
    def rect(q):return p.locator(q).bounding_box()
    assert abs(rect('.sioni-transport')['x']-162)<3 and abs(rect('#playBtn')['x']-230)<3 and abs(rect('#waveform')['x']-640)<5
    assert abs(rect('#volRange')['x']-1478)<5 and abs(rect('#waveform')['width']-625)<5
    assert p.locator('.sioni-transport').evaluate("e=>getComputedStyle(e).borderLeftWidth==='1px'&&getComputedStyle(e).borderRightWidth==='1px'")
    assert p.locator('.studio-nav-utilities').evaluate("e=>getComputedStyle(e,'::before').height==='1px'")
    p.locator('#btnSettings').click()
    play=p.locator('#player #playBtn')
    expect(play.locator('svg.lucide-pause')).to_be_visible()
    play.click();expect(play.locator('svg.lucide-play')).to_be_visible()
    play.click();expect(play.locator('svg.lucide-pause')).to_be_visible()
    p.get_by_role('button',name='Musikgenerator',exact=True).click()
    for w in [940,760,420]:
        p.set_viewport_size({'width':w,'height':800});assert p.locator('#player').evaluate('e=>e.scrollWidth<=e.clientWidth+1'),w
    assert not ui.errors,ui.errors;ctx.close()
print('Model catalog, install, active model, deletion/cancel, saved playback settings, 1672px source geometry, sidebar divider and three responsive widths passed.')
