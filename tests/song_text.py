"""Both variants through the release UI, including clipboard, real file bytes, cancellation and rapid track switches."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("release_browser",here/"browser.py")
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
ui.init+="""
const oldInvoke=__TAURI_INTERNALS__.invoke;
const mp3Responses=new Map(),oldSrc=__TAURI_INTERNALS__.convertFileSrc,originalFetch=window.fetch.bind(window);
__TAURI_INTERNALS__.convertFileSrc=(path,...rest)=>String(path).includes('sioni-task-')?'test-mp3:'+String(path).split('sioni-task-').pop().split('.json')[0]:oldSrc(path,...rest);
window.fetch=(url,...rest)=>String(url).startsWith('test-mp3:')?Promise.resolve(new Response(JSON.stringify(mp3Responses.get(String(url).split(':')[1])))):originalFetch(url,...rest);
window.fixtureSetSong=async(id,patch)=>{await oldInvoke('patch_song',{id,patch});emitStudio('library-changed',{});};
window.pickMode='save';window.saveCalls=0;
window.chooseText=async options=>{
  ++saveCalls;window.suggested=options.suggestedName;
  if(pickMode==='cancel')throw new DOMException('Dismissed','AbortError');
  if(pickMode==='deny')throw new DOMException('Unavailable','SecurityError');
  const root=await navigator.storage.getDirectory();
  return root.getFileHandle('saved.txt',{create:true});
};
window.showSaveFilePicker=chooseText;
window.savedBytes=async()=>{const handle=await (await navigator.storage.getDirectory()).getFileHandle('saved.txt');return [...new Uint8Array(await (await handle.getFile()).arrayBuffer())]};
__TAURI_INTERNALS__.invoke=async function(command,args) {
  if(command==='export_default_path')return 'C:/Music/'+args.filename;
  if(command==='plugin:dialog|save')return args.options.defaultPath;
  if(command==='save_folder'&&args.id?.startsWith('@sioni-production/')){
    const v=JSON.parse(args.id.slice(18));if(v.action==='mp3-export')window.audioExport={...v,audioFormat:v.format};
    mp3Responses.set(args.name,{state:'done',result:{saved:true}});return {};
  }
  if(command==='save_folder'&&args.id?.startsWith('@sioni-'))return {};
  if(command==='export_file'){window.audioExport=args;return;}
  if(command==='queue' && window.alignFixture) return {...await oldInvoke(command,args),queued:0};
  if(command==='lyric_times' && window.alignFixture) return window.alignedWords || Array.from({length:400},(_,i)=>({text:'Wort',start:i/4,end:(i+1)/4}));
  if(command==='read_song_audio'&&window.delaySong===args.id){const bytes=await oldInvoke(command,args);return new Promise(ok=>window.releaseAudio=()=>ok(bytes));}
  return oldInvoke(command,args);
};
"""
def row(p,idx):return p.locator('#library article[data-id="song-'+str(idx)+'"]')
def btn(el,title):return el.get_by_role("button",name=title,exact=True)
with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp))
    ctx.grant_permissions(["clipboard-read","clipboard-write"],origin="http://localhost:18473")
    page.evaluate("fixtureVariants()")
    authored="[Verse]\r\nVon A nach B\r\nPlan B bleibt mein Plan B.\r\nA\r\nB"
    raw="[ti:Black Knight A]\r\n"+authored
    clean="[ti:Black Knight]\r\n"+authored
    def update(i,patch):page.evaluate("([id,p])=>fixtureSetSong(id,p)",["song-"+str(i),patch])
    def open_song(i):
        row(page,i).locator(".song-title").click()
        return page.locator(".song-inspector")
    update(0,dict(result_meta={"lyrics":raw}))
    side=open_song(0)
    expect(row(page,0).locator(".song-title")).to_have_text("Black Knight")
    expect(row(page,1).locator(".song-title")).to_have_text("Black Knight")
    expect(side.locator(".genre-title-text")).to_have_text("Black Knight")
    expect(side.locator(".synced-lyrics > div")).to_have_text(authored.split("\r\n"))
    btn(side,"Lyrics kopieren").click()
    assert page.evaluate("navigator.clipboard.readText()").replace("\r\n","\n")==clean.replace("\r\n","\n")
    row(page,0).get_by_role("button",name="Weitere Aktionen").click()
    btn(row(page,0),"Lyrics speichern (.txt)").click()
    page.wait_for_function("async expected=>{try{return new TextDecoder().decode(new Uint8Array(await savedBytes()))===expected}catch{return false}}",arg=clean)
    assert bytes(page.evaluate("savedBytes()"))==clean.encode()
    assert page.evaluate("suggested")=="Black Knight.txt"
    page.evaluate("pickMode='cancel'")
    btn(side,"Lyrics speichern (.txt)").click()
    expect(btn(side,"Lyrics speichern (.txt)")).to_be_enabled()
    assert bytes(page.evaluate("savedBytes()"))==clean.encode()
    # Placeholders from the engine must not suppress the next usable lyrics source.
    update(1,{"title":"Plan B","lyrics":authored,"result_meta":{"lyrics":"[Instrumental]"}})
    side=open_song(1)
    expect(side.locator(".genre-title-text")).to_have_text("Plan B")
    expect(side.locator(".synced-lyrics > div")).to_have_text(authored.split("\r\n"))
    row(page,1).get_by_role("button",name="Weitere Aktionen").click()
    btn(row(page,1),"Lyrics kopieren").click()
    assert page.evaluate("navigator.clipboard.readText()").replace("\r\n","\n")==authored.replace("\r\n","\n")
    for mode in ("missing","deny"):
        page.evaluate("m=>{window.showSaveFilePicker=m==='missing'?undefined:chooseText;window.pickMode=m}",mode)
        with page.expect_download() as downloading: btn(side,"Lyrics speichern (.txt)").click()
        item=downloading.value
        assert item.suggested_filename=="Plan B.txt" and item.path().read_bytes()==authored.encode()
    for value,extension in [("original","wav"),("mp3-128","mp3"),("mp3","mp3"),("mp3-320","mp3"),("flac","flac"),("ogg","ogg")]:
        btn(side,"Download · Plan B").click()
        dialog=page.locator("dialog[open]").last
        dialog.locator("select").select_option(value)
        page.evaluate("window.audioExport=null")
        try:
            dialog.locator("button.aktion").click(timeout=5000)
            page.wait_for_function("window.audioExport!==null",timeout=5000)
        except Exception:
            print("Export diagnostic",value,page.locator("dialog[open]").all_inner_texts(),page.evaluate("requests.slice(-12)"),flush=True)
            raise
        request=page.evaluate("audioExport")
        assert request["id"]=="song-1" and request["kind"]=="audio",request
        assert request["audioFormat"]==value and request["destination"]=="C:/Music/Plan B."+extension,request
    print("Audio export dialog selected the correct song, native format and filename for WAV, all three MP3 rates, FLAC and OGG",flush=True)
    # Authored LRC metadata is preserved, including an intentional standalone A or B.
    original="[ti:Plan B B]\n"+authored
    requested=page.evaluate("__TAURI_INTERNALS__.invoke('get_song',{id:'song-1'}).then(s=>s.params)")
    requested["lyrics"]=original
    update(1,dict(params=requested,lyrics=original,result_meta=None))
    open_song(0);side=open_song(1);btn(side,"Lyrics kopieren").click()
    assert page.evaluate("navigator.clipboard.readText()").replace("\r\n","\n")==original.replace("\r\n","\n")
    # Model output can contain timestamps or line endings different from the submitted lyrics.
    timed=original.replace("\r\n","\n").replace("Von A nach B","[00:03.50]Von A nach B")
    update(1,dict(result_meta={"lyrics":timed}))
    open_song(0);side=open_song(1);btn(side,"Lyrics kopieren").click()
    assert page.evaluate("navigator.clipboard.readText()").replace("\r\n","\n")==timed
    print("Both titles, verbatim sung lines, authored metadata, clipboard, TXT bytes, cancel and download fallback passed",flush=True)
    # A slow audio read from the previous selection must not start after the new track.
    page.evaluate("window.delaySong='song-0'")
    row(page,0).locator("button.round").click()
    page.wait_for_function("typeof releaseAudio==='function'")
    row(page,1).locator("button.round").click()
    page.wait_for_function("mediaStarts.at(-1)==='song-1' && !testMedia.paused")
    starts=page.evaluate("mediaStarts.length");page.evaluate("releaseAudio()")
    page.wait_for_timeout(180)
    assert page.evaluate("mediaStarts.length")==starts
    expect(row(page,1)).to_have_attribute("data-selected","true")
    row(page,1).locator("button.round").click()
    print("A late audio response could not replace the song selected next",flush=True)
    # Leave a long lyric alignment pending and check immediate cleanup when its song is replaced.
    page.evaluate("""() => {window.alignFixture=true;const Original=Worker;window.originalWorker=Original;window.startedAlign=0;window.stoppedAlign=0;
      window.Worker=function(url,options){if(!String(url).includes('lyric-align.worker'))return new Original(url,options);
        return {postMessage(){startedAlign++},terminate(){stoppedAlign++}};};}""")
    update(2,dict(lyrics="\n".join("Wort "+str(i) for i in range(120))))
    row(page,2).locator("button.round").click()
    page.wait_for_function("startedAlign>0",timeout=17000)
    open_song(3)
    page.wait_for_function("stoppedAlign===startedAlign",timeout=5000)
    print("Changing the inspected song cancelled the pending lyric alignment worker",flush=True)
    page.evaluate("""() => {
      window.actualResult=null;
      window.alignedWords=Array.from({length:200},(_,i)=>({text:'Nummer '+i,start:i/10,end:(i+1)/10}));
      window.Worker=function(url,options){
        const worker=new originalWorker(url,options);
        if(String(url).includes('lyric-align.worker'))worker.addEventListener('message',e=>window.actualResult=e.data);
        return worker;
      };
    }""")
    update(4,dict(lyrics=chr(10).join("Nummer "+str(i) for i in range(180))))
    row(page,4).locator("button.round").click()
    page.wait_for_function("window.actualResult?.[140]?.start>=0",timeout=17000)
    page.evaluate("testMedia.currentTime=14.02")
    current=side.locator(".synced-lyrics [aria-current] > span")
    expect(current).to_have_text("Nummer 140")
    page.wait_for_function("document.querySelector('.song-inspector .synced-lyrics').scrollTop>0")
    print("A long text aligned in the real release worker; seeking highlighted the correct line and scrolled it into view",flush=True)
    form=page.locator("#genForm")
    btn(form,"Individuell").click()
    form.get_by_role("switch").uncheck()
    form.locator("#generation-title").fill("Kein Plan B")
    form.locator("#generation-prompt").fill("Rock mit einem kurzen Refrain")
    form.locator("textarea[name=lyrics]").fill("Ich stehe hier.\nVon A nach B.")
    variants=form.locator('input[name=variants]')
    variants.focus();variants.press("Home");variants.press("ArrowRight")
    expect(variants).to_have_value("2")
    form.locator("#genBtn").click()
    page.wait_for_function("generations.some(r=>r.title==='Kein Plan B' && r.variants===2)")
    for i in [0,1]:
        song=page.locator(f'#library article[data-id="test-1-{i}"]')
        expect(song.locator(".song-title")).to_have_text("Kein Plan B")
        song.locator(".song-title").click()
        expect(page.locator(".song-inspector .synced-lyrics > div")).to_have_text(["Ich stehe hier.","Von A nach B."])
    print("Two new versions through the normal generation form used the exact requested title and lyrics",flush=True)
    ctx.close()
    assert not ui.errors,ui.errors
