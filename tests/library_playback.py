"""Large catalog, real playback, cover precedence and native page-request limits."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("release_browser",here/"browser.py")
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
    ctx,page=ui.open_session(pw,Path(temp))
    listing=page.locator("#library")
    rows=listing.locator("article")
    byid=lambda i:listing.locator(f'article[data-id="song-{i}"]')
    def at_end():listing.evaluate("e=>e.scrollTo(0,e.scrollHeight)")
    def playing(i):page.wait_for_function("i=>audioReads.at(-1)==='song-'+i&&window.testMedia&&!testMedia.paused&&!testMedia.ended",arg=i,timeout=14000)
    page.evaluate("fixtureExpand(1005)")
    expect(rows).to_have_count(100);expect(page.locator("#music-category-filter option").first).to_have_text("Alle Songs (1005)")
    expect(byid(0).locator(".sioni-mini-art img")).to_be_visible()
    query=page.locator("#search");query.fill("Track 999");expect(rows).to_have_count(1);expect(byid(999)).to_be_visible()
    query.fill("");expect(rows).to_have_count(100)
    favorite=byid(12).locator(".song-favorite");favorite.click();expect(favorite).to_have_attribute("aria-pressed","true");expect(favorite.locator("svg")).to_have_css("fill","rgb(255, 218, 80)")
    page.locator("#onlyFav").click();expect(page.locator("#onlyFav svg")).to_have_css("fill","rgb(255, 218, 80)");expect(byid(12)).to_be_visible()
    page.locator("#onlyFav").click();expect(rows).to_have_count(100)
    for count in (200,300,400,500,600,700,800,900,1000,1005):
        old=listing.evaluate("e=>e.scrollHeight");at_end();expect(rows).to_have_count(count)
        assert page.evaluate("()=>new Set([...document.querySelectorAll('#library article')].map(e=>e.dataset.id)).size")==count
    expect(listing.locator(".studio-more")).to_have_count(0)
    page.locator("#search").fill("Track 999");expect(rows).to_have_count(1);query.fill("");expect(rows).to_have_count(100)
    byid(99).locator(".round").click();playing(99)
    toggle=page.locator("#player [role=switch]");expect(toggle).to_have_attribute("aria-checked","false")
    page.evaluate("testEnd()");page.wait_for_function("testMedia.ended");assert page.evaluate("audioReads.at(-1)")=="song-99"
    toggle.click();byid(99).locator(".round").click();playing(99);page.evaluate("testEnd()");playing(100)
    toggle.click();page.evaluate("testEnd()");page.wait_for_function("testMedia.ended");assert page.evaluate("audioReads.at(-1)")=="song-100"
    page.locator("#search").fill("Black Knight");expect(rows).to_have_count(2)
    byid(0).locator(".song-title").click()
    label=page.locator(".song-inspector .sioni-record-label")
    expect(label).to_have_attribute("data-song-art","song-0")
    label.locator("img").wait_for();fallback=label.locator("img").get_attribute("src")
    assert fallback.startswith("data:image/") and fallback==byid(0).locator(".sioni-mini-art img").get_attribute("src")
    red=page.evaluate("()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]}")
    import base64
    page.locator(".cover-tools input").set_input_files({"name":"Cover.png","mimeType":"image/png","buffer":base64.b64decode(red)})
    page.wait_for_function("s=>document.querySelector('.record-label img').src!==s",arg=fallback)
    custom=label.locator("img").get_attribute("src")
    expect(byid(0).locator(".sioni-mini-art img")).to_have_attribute("src",custom)
    byid(0).locator(".round").click();playing(0)
    previous=page.get_by_role("button",name="Vorheriger Song",exact=True)
    following=page.get_by_role("button",name="Nächster Song",exact=True)
    expect(previous).to_be_disabled();expect(following).to_be_enabled()
    expect(page.locator("#player .now-cover img")).to_have_attribute("src",custom)
    following.click();playing(1)
    expect(following).to_be_disabled()
    expect(page.locator("#player .now-cover img")).to_have_attribute("src",byid(1).locator(".sioni-mini-art img").get_attribute("src"))
    previous.click();playing(0)
    expect(page.locator("#player .now-cover img")).to_have_attribute("src",custom)
    expect(page.locator(".record-disc")).to_have_css("animation-play-state","running")
    byid(1).locator(".song-title").click();expect(label).to_have_attribute("data-song-art","song-1")
    assert label.locator("img").get_attribute("src")!=custom
    expect(page.locator(".record-disc")).to_have_css("animation-play-state","paused")
    page.emulate_media(reduced_motion="reduce");expect(page.locator(".record-disc")).to_have_css("animation-name","none")
    chunks=page.evaluate('''()=>requests.filter(e=>e.command==="list_songs"||e.cmd==="list_songs").map(e=>e.args?.filter?.group).filter(g=>g?.startsWith("@p")).map(g=>JSON.parse(g.slice(2)).length)''')
    if not chunks:
        chunks=page.evaluate('''()=>requests.filter(e=>Array.isArray(e)&&e[0]==="list_songs").map(e=>e[1]?.filter?.group).filter(g=>g?.startsWith("@p")).map(g=>JSON.parse(g.slice(2)).length)''')
    # The fixture records command names separately on older profiles. Each decoded batch is also tracked below.
    assert page.evaluate("window.sioniPageReads.length>0&&Math.max(...window.sioniPageReads)<=100")
    assert not ui.errors,ui.errors
    print("1005 tracks, 11 pages, 100 → 101 playback, off mid-song, cover precedence, reduced motion, yellow stars passed")
    ctx.close()
