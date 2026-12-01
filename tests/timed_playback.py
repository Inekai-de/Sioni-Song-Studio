"""Verified lyric intervals, display preferences and song-bound category in the normal desktop UI."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
here=Path(__file__).parent
spec=importlib.util.spec_from_file_location('release_browser',here/'browser.py')
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+="""
const testInvoke=__TAURI_INTERNALS__.invoke;
window.timingReads=[];
const verses="[Intro]\\nWake up to a golden sky\\n[Instrumental Break]\\nReturn to me\\n[Refrain]\\nReturn to me\\nAn unheard last line";
window.observed=[{text:"wake up to a golden sky",start:14,end:16.5},{text:"Return to me",start:18,end:19},{text:"Return to me",start:21,end:22}];
__TAURI_INTERNALS__.invoke=async(n,a={})=>{
 if(n==='queue')return {...await testInvoke(n,a),queued:0,running:[]};
 if(n==='lyric_times'){
   timingReads.push(a.id);
   if(a.id==='song-4')throw Error('lyric_sync_failed');
   if(a.id==='song-3')return new Promise(resolve=>{window.finishRecognition=resolve;});
   return a.id==='song-0'?observed:[];
 }
 if(n==='save_folder'&&a.id?.startsWith('@sioni-'))return {};
 return testInvoke(n,a);
};
window.setVerses=async()=>{await testInvoke('patch_song',{id:'song-0',patch:{lyrics:verses}});emitStudio('library-changed',{});};
"""
def row(p,i):return p.locator('#library article[data-id="song-'+str(i)+'"]')
def assign(row,value):
    select=row.locator('.genre-quick-select');select.focus();select.select_option(value)
with sync_playwright() as pw,tempfile.TemporaryDirectory() as prof:
    ctx,p=ui.open_session(pw,Path(prof));p.evaluate('setVerses()')
    row(p,0).locator('.song-title').click()
    side=p.locator('.song-inspector'); lines=side.locator('.synced-lyrics')
    times=lines.locator('time');active=lines.locator('[aria-current] > span')
    expect(times).to_have_text(['0:14.00','0:18.00','0:21.00'])
    assert p.evaluate("timingReads.includes('song-0')")
    expect(active).to_have_count(0)
    assign(row(p,0),'rock');assign(row(p,1),'pop')
    row(p,0).locator('button.round').click();p.wait_for_function('window.testMedia && !window.testMedia.paused && window.testMedia.readyState>=2')
    footer=p.locator('#player');expect(footer.locator('.now-genre')).to_have_text('Rock')
    def seek(sec):p.evaluate('(sec)=>{testMedia.currentTime=sec;testMedia.dispatchEvent(new Event("seeked"));testMedia.dispatchEvent(new Event("timeupdate"));}',sec)
    seek(5);expect(active).to_have_count(0)
    seek(14.5);expect(active).to_have_text('Wake up to a golden sky')
    toggle=side.get_by_role('checkbox',name='Zeitmarken');expect(toggle).to_be_checked();toggle.uncheck()
    expect(times).to_have_count(0);expect(active).to_have_text('Wake up to a golden sky')
    for sec,index in [(18.1,3),(21.2,5),(18.7,3)]:
        seek(sec);expect(lines.locator(':scope > div').nth(index)).to_have_attribute('aria-current','true')
    seek(20);expect(active).to_have_count(0)
    assert lines.evaluate('el=>getComputedStyle(el).fontSize')=='15px'
    mode=side.get_by_role('combobox',name='Markierung')
    before=p.evaluate('testMedia.currentTime')
    mode.select_option('classic')
    assert abs(p.evaluate('testMedia.currentTime')-before)<1
    assert p.evaluate('!testMedia.paused')
    seek(22.4);expect(active).to_have_text('An unheard last line')
    toggle.check()
    expect(lines.get_by_text('An unheard last line',exact=True).locator('..').locator('time')).to_contain_text('≈')
    assert lines.locator('time').first.evaluate('el=>el.getBoundingClientRect().x>el.previousElementSibling.getBoundingClientRect().left')
    mode.select_option('observed');expect(active).to_have_count(0)
    expect(lines.locator('time')).to_have_count(3)
    mode.select_option('classic');expect(active).to_have_text('An unheard last line')
    toggle.uncheck()
    assert p.evaluate("timingReads.filter(id=>id==='song-0').length")==1
    row(p,1).locator('.song-title').click();expect(active).to_have_count(0);expect(footer.locator('.now-genre')).to_have_text('Rock')
    assign(row(p,0),'dark-ambient');expect(footer.locator('.now-genre')).to_have_text('Dark Ambient')
    assert footer.locator('.now-genre').evaluate('el=>getComputedStyle(el).backgroundColor')==row(p,0).locator('.genre-assigned').evaluate('el=>getComputedStyle(el).backgroundColor')
    row(p,1).locator('button.round').click();expect(footer.locator('.now-genre')).to_have_text('Pop')
    assign(row(p,1),'');expect(footer.locator('.now-genre')).to_have_count(0)
    row(p,0).locator('.song-title').click();expect(toggle).not_to_be_checked()
    p.reload();p.evaluate('setVerses()');row(p,0).locator('.song-title').click();expect(toggle).not_to_be_checked();toggle.check()
    expect(mode).to_have_value('classic')
    mode.select_option('observed');expect(times).to_have_count(3)
    # A track with no recognized words still follows the original estimated timeline.
    row(p,1).locator('button.round').click();row(p,1).locator('.song-title').click()
    mode.select_option('classic');seek(15);expect(active).to_have_text('Über mir die Sterne')
    expect(lines.locator('time')).to_have_count(2)
    mode.select_option('observed');expect(active).to_have_count(0)
    row(p,4).locator('.song-title').click();row(p,4).locator('button.round').click()
    expect(side.locator('.lyrics-pane [role=status] button')).to_be_visible()
    seek(15);mode.select_option('classic');expect(active).to_have_text('Über mir die Sterne')
    expect(side.locator('.lyrics-pane [role=status] button')).to_have_count(0)
    mode.select_option('observed');expect(active).to_have_count(0)
    row(p,3).locator('.song-title').click();row(p,3).locator('button.round').click()
    p.wait_for_function('typeof window.finishRecognition==="function"')
    seek(15);mode.select_option('classic');expect(active).to_have_text('Über mir die Sterne')
    p.evaluate('finishRecognition([])');expect(active).to_have_text('Über mir die Sterne')
    assert not ui.errors,ui.errors
    ctx.close()
print('Playback track and category independent of inspector, live changes and removal, compact lyrics, mid-play classic fallback without restarting audio, independent saved controls, observed intervals, silence, backward seek and persistent timestamp toggle passed.')
