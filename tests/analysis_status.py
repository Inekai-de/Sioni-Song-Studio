"""Check the real toolbar status, keyboard ring and filename layout against the packaged UI."""
import importlib.util
import os
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("studio_fixture", Path(__file__).with_name("browser.py"))
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)
ui.init += """
const oldInvoke = window.__TAURI_INTERNALS__.invoke;
window.analysisInvocations = 0;
window.__TAURI_INTERNALS__.invoke = (name, args) => {
  if (name === 'pick_audio_file') return Promise.resolve({name:window.testFilename, directory:'D:/Audio', data:[10,11,12]});
  if (name === 'analyze') return new Promise((ok,fail) => {window.analysisInvocations++;window.finishAnalysis=ok;window.failAnalysis=fail;});
  return oldInvoke(name,args);
};
"""
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    ctx, page = ui.open_session(pw, Path(tmp))
    button = page.locator('#dropzone')
    notice = page.locator('#audio-analysis-notice')
    filename = 'Theme - Top Gun Anthem.mp3'
    page.evaluate('name => window.testFilename=name', filename)
    page.locator('#recBtn').focus()
    page.keyboard.press('Shift+Tab')
    expect(button).to_be_focused()
    page.keyboard.press('Enter')
    expect(notice.locator('strong')).to_have_text('Song wird analysiert')
    expect(notice.locator('span')).to_have_text(filename)
    expect(button).to_have_attribute('aria-describedby', 'audio-analysis-notice')
    expect(button).to_have_css('outline-style','none')
    expect(button).to_have_css('border-top-color','rgba(0, 0, 0, 0)')
    def ring_style():
        return button.evaluate("""e=>{const s=getComputedStyle(e,'::after');return [s.animationName,s.animationDuration,s.animationIterationCount,s.borderColor,s.borderRadius,s.top]}""")
    # Allow the original 150ms border-color transition to finish.
    page.wait_for_function("getComputedStyle(document.querySelector('#dropzone'),'::after').borderColor==='rgb(36, 119, 206)'",timeout=3000)
    ring=ring_style()
    assert ring==['logo-pulse','1.1s','infinite','rgb(36, 119, 206)','17px','-4px'], ring
    for width,height in [(1600,900),(1920,1080),(2560,1440),(430,860)]:
        page.set_viewport_size(dict(width=width,height=height))
        rect=notice.bounding_box()
        assert 0<=rect['x'] and rect['x']+rect['width']<=width+1 and 215<=rect['width']<=327, (width,rect)
        top=notice.locator('strong').bounding_box();bottom=notice.locator('span').bounding_box()
        assert bottom['y']>=top['y']+top['height']-1 and bottom['height']<=21,(width,top,bottom)
        if width==1920 and (path:=os.getenv('SIONI_QA_STATUS_CAPTURE')):
            r=button.bounding_box()
            page.screenshot(path=path,clip=dict(x=int(rect['x']-18),y=int(r['y']-8),width=int(rect['width']+36),height=int(rect['y']+rect['height']-r['y']+26)))
    page.emulate_media(reduced_motion='reduce')
    assert ring_style()[0]=='none'
    page.emulate_media(reduced_motion='no-preference')
    page.wait_for_function("window.analysisInvocations === 1")
    page.evaluate("window.finishAnalysis({caption:'Cinematic orchestral music',duration:580})")
    expect(notice.locator('strong')).to_have_text('Analyse übernommen')
    expect(button).to_have_class(__import__('re').compile(r"\bok\b"))
    def success_style():
        return button.evaluate("e=>{const s=getComputedStyle(e,'::after');return [s.animationName,s.animationDuration,s.backgroundPositionX,s.opacity]}")
    page.wait_for_function("getComputedStyle(document.querySelector('#dropzone'),'::after').backgroundPositionX==='0%'",timeout=1400)
    assert success_style()==['analysis-complete','2s','0%','1'],success_style()
    page.wait_for_function("getComputedStyle(document.querySelector('#dropzone'),'::after').opacity==='0'",timeout=2400)
    expect(notice.locator('strong')).to_have_text('Analyse übernommen')
    page.emulate_media(reduced_motion='reduce')
    button.click();expect(notice.locator('strong')).to_have_text('Song wird analysiert')
    page.wait_for_function("window.analysisInvocations === 2")
    page.evaluate("window.finishAnalysis({caption:'Instrumental music'})")
    expect(notice.locator('strong')).to_have_text('Analyse übernommen')
    assert success_style()[0]=='analysis-complete-still'
    page.set_viewport_size(dict(width=1600,height=900))
    long_name='Theme - Crimson Tide - '+('Orchesteraufnahme'*9)+'.mp3'
    page.evaluate('name=>window.testFilename=name',long_name)
    button.click()
    expect(notice.locator('span')).to_have_text(long_name)
    assert notice.locator('span').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    page.wait_for_function("window.analysisInvocations === 3")
    page.evaluate("window.failAnalysis(Error('Audio konnte nicht gelesen werden'))")
    expect(notice).to_have_attribute('data-state','err')
    expect(notice.locator('span')).to_contain_text('Audio konnte nicht gelesen werden')
    assert success_style()[0] not in ('analysis-complete','analysis-complete-still')
    assert not ui.errors,ui.errors
    ctx.close()
print('Checked toolbar by keyboard, mouse, analysis success and error, long filenames, reduced motion and four window sizes.')
