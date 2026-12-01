"""Measure the actual cover dialog including a live download and narrow windows."""
import importlib.util,tempfile
from pathlib import Path
from playwright.sync_api import expect,sync_playwright
here=Path(__file__).parent
spec=importlib.util.spec_from_file_location("fixture",here/"browser.py");ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+="""
const reply=new Map(),api=window.__TAURI_INTERNALS__,original=api.invoke,oldFetch=window.fetch.bind(window);
api.convertFileSrc=s=>s.includes('.sioni-library-revision')?'sioni:revision':s.replace(/^.*sioni-task-(.*)\\.json$/,'sioni:$1');
window.fetch=(u,o)=>u==='sioni:revision'?Promise.resolve(new Response('1')):String(u).startsWith('sioni:')?Promise.resolve(new Response(JSON.stringify(reply.get(String(u).slice(6))))):oldFetch(u,o);
api.invoke=async(n,a={})=>{
 if(n==='save_folder'&&a.id.startsWith('@sioni-production/')){
   const x=JSON.parse(a.id.slice(18));reply.set(a.name,x.action==='cover-status'?{state:'done',result:{installed:false}}:{state:'download',done:0,total:200});window.testCoverId=a.name;return {};
 }
 if(n==='save_folder'&&a.id.startsWith('@sioni-task'))return {};
 return original(n,a);
};window.setCoverDownload=(done,total)=>reply.set(window.testCoverId,{state:'download',done,total});
"""
with sync_playwright() as pw,tempfile.TemporaryDirectory() as temp:
    ctx,p=ui.open_session(pw,Path(temp))
    p.locator('#library [data-id="song-0"] .song-title').click()
    p.get_by_role("button",name="Cover gestalten").click()
    d=p.get_by_role("dialog",name="Cover gestalten")
    expect(d.get_by_role("heading",name="Cover gestalten")).to_be_visible()
    expect(d.locator(".sioni-cover-preview img")).to_be_visible()
    d.get_by_role("button",name="Modell laden und Cover erzeugen").click()
    progress=d.get_by_role("progressbar")
    expect(progress).to_have_attribute("value","0")
    for width,height in [(2048,1105),(940,900),(626,490),(340,310)]:
        p.set_viewport_size({"width":width,"height":height})
        assert d.evaluate("""d=>[d,d.querySelector('.sioni-cover-body'),...d.querySelectorAll('button')].every(e=>e.scrollWidth<=e.clientWidth+1)&&[...d.querySelectorAll('button')].every(b=>b.scrollHeight<=b.clientHeight+1)"""),(width,height)
        assert not d.get_by_role("button",name="Abbrechen").evaluate("b=>{const r=b.getBoundingClientRect();return r.right>innerWidth||r.bottom>innerHeight}")
    p.set_viewport_size({"width":626,"height":490})
    p.evaluate("setCoverDownload(80,200)")
    expect(progress).to_have_attribute("value","40")
    expect(d.get_by_role("status")).to_contain_text("40 %")
    if ui.args.capture:d.screenshot(path=str(ui.args.capture))
    p.evaluate("setCoverDownload(0,0)")
    expect(progress).not_to_have_attribute("value","0");expect(progress).not_to_have_attribute("value","40")
    d.get_by_role("button",name="Abbrechen").click()
    expect(d.get_by_role("button",name="Schließen")).to_be_enabled()
    d.get_by_role("button",name="Schließen").click()
    expect(d).to_have_count(0)
    assert not ui.errors,ui.errors
print("Cover preview, four window sizes, no clipping or horizontal scroll, determinate and indeterminate progress, cancel and close passed.")
