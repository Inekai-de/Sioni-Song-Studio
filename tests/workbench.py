"""Exercise the five workbench features in the release entry point, with the native IPC fixture."""
import importlib.util
import json
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("release_browser",here/"browser.py")
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init="window.workFixture=true;\n"+ui.init
def btn(el,name):return el.get_by_role("button",name=name,exact=True)
def row(page,sid):return page.locator('#library article[data-id="'+sid+'"]')
def dialog(page):return page.locator("dialog[open]").last
def db(page,table,key=None):
    return page.evaluate("""async ([table,key])=>{
      const d=await new Promise((ok,no)=>{const q=indexedDB.open("sioni-song-categories");q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
      try{return await new Promise((ok,no)=>{const s=d.transaction(table).objectStore(table);const q=key===null?s.getAll():s.get(key);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}finally{d.close();}
    }""",[table,key])
def flat_versions(page):
    # Exercise the same state an upgrade from 0.1.9 can find in a real profile.
    page.evaluate("""async () => {
      localStorage.setItem('sioni-group-variants','on');
      const db=await new Promise(ok=>{const q=indexedDB.open('sioni-song-categories');q.onsuccess=()=>ok(q.result)});
      const tx=db.transaction('primaryTakes','readwrite');
      tx.objectStore('primaryTakes').put({groupId:'shared-job',songId:'song-1'});
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=()=>no(tx.error)});
      db.close();
    }""")
    page.reload()
    expect(page.locator("#library .song")).to_have_count(47)
    page.evaluate("fixtureVariants()")
    for stage in ("Musikgenerator","Bibliothek"):
        page.locator("nav").get_by_text(stage,exact=True).click()
        search=page.locator("#search")
        search.fill("Black Knight")
        expect(page.locator("#library article")).to_have_count(2)
        assert page.locator("#library article").evaluate_all("(rows)=>rows.map(r=>r.dataset.id)")==["song-0","song-1"]
        for sid,title in (("song-0","Black Knight"),("song-1","Black Knight")):
            song=row(page,sid)
            expect(song.locator(".song-title")).to_have_text(title)
            expect(song).to_be_visible()
            expect(song.locator(".genre-quick-select")).to_have_count(1)
            play=song.locator("button.round")
            play.click()
            page.wait_for_function("id=>audioReads.at(-1)===id && mediaStarts.at(-1)===id && !testMedia.paused && testMedia.readyState>=2",arg=sid)
            play.click()
            page.wait_for_function("testMedia.paused")
        expect(page.locator(".work-group-head,.work-fold,.work-group-toggle")).to_have_count(0)
        expect(page.get_by_text("Varianten gruppieren",exact=True)).to_have_count(0)
        search.fill("")
        expect(page.locator("#library article")).to_have_count(47)
    page.locator("nav").get_by_text("Musikgenerator",exact=True).click()
    print("Both versions immediately visible, independently playable and searchable in both screens after migration from a grouped profile",flush=True)

def timings(page):
    row(page,"song-1").locator(".song-title").click()
    btn(page.locator(".song-inspector"),"Text synchronisieren").click()
    d=dialog(page);audio=d.locator("audio")
    expect(d.locator(".work-tap")).to_be_enabled()
    audio.evaluate("a=>{a.currentTime=4.25}")
    d.locator(".work-tap").focus();page.keyboard.press("Space")
    expect(d.get_by_role("status")).to_contain_text("1 / 2")
    audio.evaluate("a=>{a.currentTime=8}")
    btn(d,"Zeilenende setzen").click()
    audio.evaluate("a=>{a.currentTime=12}")
    page.keyboard.press("Space")
    expect(d.get_by_role("status")).to_contain_text("2 / 2")
    btn(d,"Speichern").click()
    side=page.locator(".song-inspector")
    expect(side.get_by_text("Manuelle Zeitmarken",exact=True)).to_be_visible()
    assert db(page,"manualLyrics","song-1")["marks"]=={"1":{"start":4.25,"end":8},"2":{"start":12}}
    side.locator(".inspector-actions button").first.click()
    page.wait_for_function("window.testMedia && !testMedia.paused && testMedia.readyState>=2")
    for time,text in [(2,None),(5,"Heute Nacht"),(9,None),(13,"Über mir die Sterne"),(5,"Heute Nacht")]:
        page.evaluate("time=>testMedia.currentTime=time",time)
        target=side.locator(".synced-lyrics [aria-current] > span")
        if text:expect(target).to_have_text(text)
        else:expect(target).to_have_count(0)
    side.locator(".inspector-actions button").first.click()
    btn(side,"Text synchronisieren").click()
    d=dialog(page);expect(d.locator(".work-tap")).to_be_enabled()
    d.locator(".work-lyric-row").first.click()
    d.get_by_label("Beginn (s)").fill("5.5");d.get_by_label("Beginn (s)").press("Tab")
    btn(d,"Speichern").click()
    expect(d).to_have_count(0)
    assert db(page,"manualLyrics","song-1")["marks"]["1"]["start"]==5.5
    print("Manual lyric starts, ends, seek, correction and green highlighting passed",flush=True)

def generator(page):
    form=page.locator("#genForm")
    btn(form,"Individuell").click()
    form.locator(".sioni-duration-heading select").select_option("fixed")
    form.get_by_role("switch").uncheck()
    form.locator('select[name=vocal_language]').select_option("la")
    form.locator('select').filter(has=page.locator('option[value="voice-chris"]')).select_option("voice-chris")
    form.locator("#generation-title").fill("Black Knight")
    form.locator("#generation-style").fill("Dark Ambient")
    form.locator("#generation-prompt").fill("Choir and bells")
    original="[Verse]\nPrima nox\nStella maris\n\n[Chorus]\nLux aeterna\nEt in terra pax"
    lyrics=form.locator('textarea[name=lyrics]');lyrics.fill(original)
    lyrics.evaluate("(e)=>{e.focus();const n=e.value.indexOf('Lux aeterna');e.setSelectionRange(n,n+11)}")
    btn(form,"Kurztest").click()
    d=dialog(page);expect(d.get_by_label("Textausschnitt")).to_have_value("Lux aeterna")
    d.get_by_label("Länge des Kurztests").select_option("20")
    btn(d,"Kurztest erzeugen").click()
    expect(form.get_by_text("Kurztest eingereiht.",exact=True)).to_be_visible()
    expect(lyrics).to_have_value(original)
    request=page.evaluate("generations[0]")
    assert request["duration"]==20 and request["variants"]==1 and request["vocal_language"]=="la" and request["voice_profile_id"]=="voice-chris"
    assert request["lyrics"]=="Lux aeterna" and request["seed"]>=0 and request["style"]=="Dark Ambient"
    row(page,"test-1").locator(".song-title").click()
    btn(page.locator(".song-inspector"),"Vollfassung erzeugen · 1:30").click()
    expect(page.locator(".song-inspector").get_by_text("Vollfassung eingereiht.")).to_be_visible()
    full=page.evaluate("generations[1]")
    assert full["lyrics"]==original and full["duration"]==90 and full["seed"]==request["seed"] and full["title"]=="Black Knight"
    assert full["model_selection"]==request["model_selection"]
    btn(form,"Vorlagen").click();d=dialog(page);d.get_by_label("Name der Vorlage").fill("Gregorianik – Latein")
    btn(d,"Aktuelle Einstellungen speichern").click();expect(d.get_by_text("Gespeichert.",exact=True)).to_be_visible()
    btn(d,"Schließen").click()
    form.locator("#generation-style").fill("Rock")
    form.locator("#generation-prompt").fill("A fresh arrangement")
    lyrics.fill("Neuer Text")
    btn(form,"Vorlagen").click();d=dialog(page);btn(d,"Vorlage anwenden").click();expect(d).to_have_count(0)
    expect(form.locator("#generation-style")).to_have_value("Dark Ambient")
    expect(form.locator("#generation-prompt")).to_have_value("A fresh arrangement")
    expect(lyrics).to_have_value("Neuer Text")
    form.get_by_role("switch").click()
    expect(page.locator("#song-engine")).to_have_value("stable-audio")
    page.locator("#song-engine").select_option("ace-step")
    expect(form.get_by_role("switch")).to_be_checked()
    btn(form,"Kurztest").click();d=dialog(page)
    expect(d.get_by_label("Textausschnitt")).to_have_count(0)
    btn(d,"Kurztest erzeugen").click()
    page.wait_for_function("generations.length===3")
    assert page.evaluate("generations[2].instrumental && generations[2].lyrics==='' && !generations[2].voice_profile_id")
    page.locator("#song-engine").select_option("heartmula")
    form.locator('[name=prompt]').fill("Gregorian")
    form.locator('[name=lyrics]').fill("[Chorus]\nAd te clamamus")
    btn(form,"Kurztest").click();d=dialog(page);btn(d,"Kurztest erzeugen").click()
    page.wait_for_function("generations.length===4")
    assert page.evaluate("generations[3].song_engine==='heartmula' && !generations[3].instrumental")
    btn(form,"Vorlagen").click();d=dialog(page)
    d.get_by_label("Vorlagen",exact=True).select_option(label="Gregorianik – Latein · ACE-Step")
    btn(d,"Vorlage anwenden").click();expect(page.locator("#song-engine")).to_have_value("ace-step")
    expect(form.locator("#generation-style")).to_have_value("Dark Ambient")
    expect(form.locator('select[name=vocal_language]')).to_have_value("la")
    expect(form.locator("#generation-prompt")).to_have_value("Gregorian")
    expect(form.locator('textarea[name="lyrics"]')).to_have_value("[Chorus]\nAd te clamamus")
    page.evaluate("window.fixtureVoiceGone=true")
    row(page,"test-1").locator(".song-title").click()
    side=page.locator(".song-inspector")
    launch=btn(side,"Vollfassung erzeugen · 1:30")
    launch.click();expect(side.get_by_text("Die gespeicherte Stimme fehlt auf diesem Gerät. Bitte wähle eine Stimme aus.")).to_be_visible()
    assert page.evaluate("generations.length")==4
    expect(side.get_by_label("Name der Stimme")).to_have_value("")
    launch.click();page.wait_for_function("generations.length===5")
    assert not page.evaluate("generations.at(-1).voice_profile_id")
    page.evaluate("window.fixtureVoiceGone=false")
    print("Selected excerpt, own voice, seed, full original lyrics/duration, instrumental, native engine and cross-engine template passed",flush=True)

def phase_history(page):
    side=page.locator(".song-inspector")
    for n in [10,11,12,13]:
        sid="song-"+str(n)
        row(page,sid).locator(".song-title").click()
        page.evaluate("id=>fixtureRun(id,'loading',1,0)",sid)
        expect(row(page,sid).locator(".generation-progress")).to_be_visible(timeout=10000)
        page.evaluate("id=>{fixtureRun(id,'lm',2,4);fixtureRun(id,'dit',3,10);fixtureRun(id,'dit',4,42);fixtureRun(id,'vae',5,45);fixtureRun(id,'saving',6,55);}",sid)
        if n==13:
            expect(row(page,sid).locator(".work-estimate")).to_contain_text("Geschätzte Restzeit",timeout=10000)
            expect(row(page,sid).locator(".work-estimate")).to_contain_text("0:05")
        page.evaluate("id=>fixtureFinish(id)",sid)
        expect(row(page,sid).locator(".generation-progress")).to_have_count(0)
        page.wait_for_function("""async id=>{const d=await new Promise(ok=>{const q=indexedDB.open('sioni-song-categories');q.onsuccess=()=>ok(q.result)});const r=await new Promise(ok=>{const q=d.transaction('runTimings').objectStore('runTimings').get(id);q.onsuccess=()=>ok(q.result)});d.close();return r?.status==='done';}""",arg=sid)
    side.locator(".work-runtime summary").click()
    details=side.locator(".work-runtime")
    for key,value in [("Modell laden","0:04"),("Sprachmodell","0:06"),("Musikerzeugung","0:35"),("Audio-Decodierung","0:10"),("Nachbearbeitung","0:05")]:
        expect(details.locator("dt").filter(has_text=key).locator("+dd")).to_have_text(value)
    print("Measured native phase events, persisted totals and local three-run ETA passed",flush=True)

with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp))
    try:
        flat_versions(page);timings(page);generator(page);phase_history(page)
    except BaseException:
        print("Active dialog:",page.locator("dialog[open]").all_inner_texts(),"Errors:",ui.errors,"Requests:",page.evaluate("requests.slice(-15)"),flush=True)
        raise
    ctx.close()
    ctx,page=ui.open_session(pw,Path(tmp))
    assert db(page,"primaryTakes","shared-job")["songId"]=="song-1"
    assert db(page,"shortTests","test-1")["full"]["duration"]==90
    assert db(page,"manualLyrics","song-1")["marks"]["1"]["start"]==5.5
    assert db(page,"templates")[0]["values"]["voice_profile_id"]=="voice-chris"
    assert len(db(page,"runTimings"))==4
    ctx.close(); assert not ui.errors,ui.errors
print("Templates, short tests, timings and previous library metadata survived a full browser restart")
