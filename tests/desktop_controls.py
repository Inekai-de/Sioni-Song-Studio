"""Verify the released desktop layout, native window-state binding and training progress in Chromium."""
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import browser as ui

ui.init += """
const captionApi = window.__TAURI_INTERNALS__, captionInvoke = captionApi.invoke;
let maximized = false;
window.setOuterMax = value => {maximized = value; emitStudio('tauri://resize',{width:innerWidth,height:innerHeight});};
captionApi.invoke = async (name,args) => {
  if (name==='plugin:window|is_maximized') return maximized;
  if (name==='plugin:window|toggle_maximize') {setOuterMax(!maximized); return;}
  return captionInvoke(name,args);
};
const actualFetch = window.fetch.bind(window);
const training = {
  phase:'training',stage:'learn',units_done:128,units_total:414,inventory_ready:true,
  unique:485,processed:13,current:14,part:1,file:'D:/Musik/Originale/Nachtzug.mp3',folders:['D:/Musik/Originale'],
  found:485,trained:13,analyzed:14,model:'acestep-5Hz-lm-1.7B-Q8_0.gguf',
  synthesis:'acestep-v15-sft-Q8_0.gguf',profile_available:true,profile_bound:true,enabled:true,apply:true,running:true,
  history:true,receipts:{},storage:{
    profile:{path:'C:/Users/Chris/AppData/Local/de.sioni.songstudio/Training/acestep-5Hz-lm-1.7B-Q8_0.gguf.active',state:'present',bytes:21528},
    database:{path:'C:/Users/Chris/AppData/Local/de.sioni.songstudio/Training/state.sqlite',state:'present',bytes:3145728}}};
window.fetch = async (url,opts) => String(url).includes('.sioni-training-status.json') ?
  new Response(JSON.stringify({...training,observed_ms:Date.now()})) : actualFetch(url,opts);
"""

with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    ctx,page = ui.open_session(pw, Path(temp))
    try:
        nav = page.locator('.studio-nav-main')
        tab = nav.get_by_role('button',name='Modelltraining',exact=True)
        models = nav.get_by_role('button',name='Modelle & Geräte',exact=True)
        assert models.evaluate("(e)=>e.nextElementSibling.textContent.trim()") == 'Modelltraining'
        maximize = page.locator('#windowMaximize')
        expect(maximize).to_have_attribute('aria-label','Maximieren')
        assert maximize.evaluate("e=>e.previousElementSibling.id==='windowMinimize' && e.nextElementSibling.id==='windowClose'")
        def dimensions():
            return maximize.evaluate("""e=>{const a=e.getBoundingClientRect(),b=e.firstElementChild.getBoundingClientRect();
                return [Math.round(b.width),Math.round(b.height),Math.round(a.width),Math.round(a.height),
                        (a.left+a.width/2)-(b.left+b.width/2),(a.top+a.height/2)-(b.top+b.height/2)]}""")
        assert dimensions() == [10,10,48,34,0,0], dimensions()
        maximize.click()
        expect(maximize).to_have_attribute('data-maximized','true')
        expect(maximize).to_have_attribute('aria-label','Wiederherstellen')
        assert dimensions() == [10,10,48,34,0,0]
        page.evaluate('setOuterMax(false)')
        expect(maximize).to_have_attribute('aria-label','Maximieren')
        page.evaluate('setOuterMax(true)')
        expect(maximize).to_have_attribute('data-maximized','true')
        maximize.click()
        expect(maximize).to_have_attribute('aria-label','Maximieren')
        for name in ('Bibliothek','Musikgenerator'):
            for width in (960,1280,1600,2560):
                page.set_viewport_size({'width':width,'height':900})
                nav.get_by_role('button',name=name,exact=True).click()
                row = page.evaluate("""()=>['#onlyFav','#music-category-filter','.genre-play','#search'].map(id=>{
                    const r=document.querySelector(id).getBoundingClientRect();return {y:r.y,h:r.height};})""")
                assert len({v['h'] for v in row})==1 and row[0]['h']==29, (name,width,row)
                assert len({v['y'] for v in row[:3]})==1, (name,width,row)
                if width>=1600:
                    assert len({v['y'] for v in row})==1, (name,width,row)
        nav.get_by_role('button',name='Bibliothek',exact=True).click()
        star = page.locator('#onlyFav')
        star.click(); expect(page.locator('#library article')).to_have_count(2)
        star.click(); expect(page.locator('#library article')).to_have_count(47)
        tab.click()
        panel = page.locator('.sioni-training')
        expect(tab).to_have_attribute('aria-current','page')
        expect(panel.get_by_role('status')).to_contain_text('13 von 485 Titeln bearbeitet')
        expect(panel.get_by_text('Nachtzug.mp3',exact=True)).to_be_visible()
        total = panel.get_by_role('progressbar',name='Gesamtfortschritt')
        step = panel.get_by_role('progressbar',name='Trainiere mit den Musikcodes')
        expect(total).to_have_attribute('max','485')
        expect(total).to_have_attribute('value','13')
        expect(step).to_have_attribute('max','414')
        expect(step).to_have_attribute('value','128')
        for width in (1600,960,640):
            page.set_viewport_size({'width':width,'height':900})
            assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), width
            assert page.locator('.studio-content').evaluate('e=>e.scrollWidth<=e.clientWidth+1'), width
            assert panel.evaluate("""e=>[...e.querySelectorAll('*')].every(c=>!['scroll','auto'].includes(getComputedStyle(c).overflowY)||c.scrollHeight<=c.clientHeight+1)"""), width
        page.set_viewport_size({'width':1600,'height':900})
        if ui.args.capture:
            page.screenshot(path=ui.args.capture)
        panel.get_by_role('button',name='Modelle wählen').click()
        expect(panel).to_have_count(0)
        tab.click()
        expect(panel.get_by_text('Nachtzug.mp3',exact=True)).to_be_visible()
        assert not ui.errors, ui.errors
        print('Caption 10×10 in 48×34, click and OS resize; aligned 29px favorites on two routes/four widths, filter, training navigation, responsive layout and 2 measured progress bars passed.')
    finally:
        ctx.close()
