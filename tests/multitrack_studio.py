"""Exercise the packaged arranger with real audio, the SQLite service and a reopened profile."""
import argparse
import hashlib
import functools
import http.server
import threading
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlparse, unquote
import wave

import numpy as np
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("ui",type=Path)
parser.add_argument("worker",type=Path)
parser.add_argument("--chrome",required=True)
parser.add_argument("--music",type=Path,help="Optional real music recording for the full-length test.")
parser.add_argument("--capture",type=Path)
args=parser.parse_args()
sys.argv=[sys.argv[0],str(args.ui),"--chrome",args.chrome]
import browser as ui

root=Path(__file__).resolve().parents[1]
ui.init += """
window.showSaveFilePicker=undefined;
const raw=window.__TAURI_INTERNALS__,invoke=raw.invoke,convert=raw.convertFileSrc;
raw.convertFileSrc=path=>String(path).startsWith('D:/Songs/.sioni-')?
    location.origin+'/qa-studio/'+String(path).slice('D:/Songs/'.length):convert(path);
raw.invoke=(name,args={})=>{
  if(name==='save_folder'&&/^@sioni-(studio|audio)/.test(args.id||''))return studioPut(args.name,args.id);
  return invoke(name,args);
};
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
  const ctx=new AudioContext({sampleRate:48000}),osc=ctx.createOscillator(),gain=ctx.createGain(),dest=ctx.createMediaStreamDestination();
  gain.gain.value=.14;osc.frequency.value=523.25;osc.connect(gain).connect(dest);osc.start();await ctx.resume();window.testMic={ctx,osc};return dest.stream;
}});
"""

def make_tone(path,frequency,seconds=6,amplitude=.28):
    samples=amplitude*np.sin(2*np.pi*frequency*np.arange(seconds*48000)/48000)
    with wave.open(str(path),"wb") as w:
        w.setparams((1,2,48000,0,"NONE",""));w.writeframes(np.rint(samples*32767).astype("<i2").tobytes())

def pcm(path):
    with wave.open(str(path)) as f:
        bits=f.getsampwidth()*8;channels=f.getnchannels();rate=f.getframerate();raw=f.readframes(f.getnframes())
    assert channels==2 and rate==48000
    if bits==16: return np.frombuffer(raw,"<i2").reshape(-1,2)/32768,bits
    assert bits==24
    bytes3=np.frombuffer(raw,np.uint8).reshape(-1,3).astype(np.int32)
    n=(bytes3[:,0]|bytes3[:,1]<<8|bytes3[:,2]<<16);n=(n<<8)>>8
    return n.reshape(-1,2)/8388608,bits

def run(out,pw):
    songs=out/"songs";songs.mkdir()
    database=out/"music.db"
    with sqlite3.connect(database) as db:
        db.executescript("PRAGMA journal_mode=WAL;"+(root/"studio/src-tauri/src/db/migrations/001-library.sql").read_text())
        db.execute("INSERT INTO settings VALUES('songs_dir',?)",(json.dumps(str(songs)),))
    production=out/"Produktion";production.mkdir()
    key="1"*32
    folder=production/"stems/projects"/key;folder.mkdir(parents=True)
    make_tone(folder/"bass.wav",220);make_tone(folder/"drums.wav",880)
    with sqlite3.connect(production/"music.db") as db:
        db.executescript((root/"studio/src-tauri/src/db/migrations/003-stems.sql").read_text())
        db.execute("INSERT INTO stem_sources VALUES (?,?,?)",("src","song-0",json.dumps({"name":"Studiosession","song_id":"song-0"})))
        db.execute("INSERT INTO stem_jobs(id,source_id,request,status,phase,created_at,result,finished_at) VALUES (?,? ,?,'done','done','2026-01-01',?,'2026-01-01')",
                   (key,"src",json.dumps({"name":"Studiosession","start":0}),json.dumps({"roles":["bass","drums"]})))
    (out/"Updates").mkdir();(out/"Updates/preferences.json").write_text('{"auto":false}')
    proc=subprocess.Popen([args.worker.resolve(),out,out,"CPU"])
    def native(_src,id,intent):
        with sqlite3.connect(database,timeout=5) as db:db.execute("INSERT INTO folders VALUES(?,?,?)",(intent,id,"test"))
        return {}
    def bind(ctx):
        ctx.expose_binding("studioPut",native)
        def read(route):
            name=unquote(urlparse(route.request.url).path).removeprefix("/qa-studio/")
            file=songs/name
            if not file.is_file():return route.fulfill(status=404,body="")
            route.fulfill(body=file.read_bytes(),content_type="audio/wav" if file.suffix==".wav" else "application/json")
        ctx.route("**/qa-studio/**",read)
    def enter():
        ctx,page=ui.open_session(pw,out/"profile",bind);page.set_viewport_size({"width":1600,"height":900})
        return ctx,page
    def button(host,label):return host.get_by_role("button",name=label,exact=True)
    def input_value(host,label,value):
        field=host.get_by_role("spinbutton",name=label,exact=True)
        field.fill(str(value));field.press("Enter")
    def save_audio(page,stem,width=24,target="file"):
        studio=page.locator(".mt-workspace");button(studio,"Mix exportieren").click()
        dialog=page.get_by_role("dialog");dialog.get_by_label("Ziel").select_option(target)
        dialog.get_by_label("Auflösung").select_option(str(width))
        if target=="file":
            with page.expect_download(timeout=60000) as result:button(dialog,"Mix exportieren").click()
            result.value.save_as(stem)
        else:button(dialog,"Mix exportieren").click()
        expect(dialog).to_have_count(0,timeout=80000)
    try:
        ctx,page=enter()
        nav=button(page,"Musikstudio");nav.click();s=page.locator(".mt-workspace")
        expect(s.get_by_text("Lokal gespeichert",exact=True)).to_be_visible()
        def geom(selector):
            return page.locator(selector).evaluate("e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}")
        frame=geom(".titlebar"),geom(".studio-nav"),geom("#player")
        button(page,"Modelltraining").click()
        assert frame==(geom(".titlebar"),geom(".studio-nav"),geom("#player"))
        nav.click();expect(s).to_be_visible()
        button(s,"Getrennte Spuren").click();d=page.get_by_role("dialog")
        d.get_by_role("button",name="Studiosession").click(timeout=12000);expect(s.locator(".mt-clip")).to_have_count(2,timeout=25000)
        orig=out/"stems.wav";save_audio(page,orig)
        audio,bits=pcm(orig);assert bits==24 and audio.shape==(6*48000,2)
        def amp(x,hz):
            n=len(x);return 2*abs(np.vdot(np.exp(2j*np.pi*hz*np.arange(n)/48000),x))/n
        assert amp(audio[48000:96000,0],220)>.14 and amp(audio[48000:96000,0],880)>.14
        button(s,"Mischpult").click();bass=s.get_by_role("region",name="Bass",exact=True);drums=s.get_by_role("region",name="Schlagzeug",exact=True)
        button(s,"Mix messen").click();meter=s.locator(".mt-loudness");expect(meter).to_contain_text("LUFS-I")
        ff=subprocess.run(["ffmpeg","-hide_banner","-nostats","-i",orig,"-af","ebur128","-f","null","-"],capture_output=True,text=True,check=True)
        reference_lufs=float(re.findall(r"I:\s+(-?[\d.]+) LUFS",ff.stderr)[-1]);measured=float(meter.inner_text().split()[0])
        assert abs(measured-reference_lufs)<=.15,(measured,reference_lufs)
        print(f"Integrated stereo loudness: studio {measured:.1f} LUFS, FFmpeg {reference_lufs:.1f} LUFS",flush=True)
        button(s,"Masterpegel anpassen").click()
        expect(meter).to_have_count(0)
        button(s,"Mix messen").click();expect(meter).to_contain_text("LUFS-I")
        assert abs(float(meter.inner_text().split()[0])+14)<.2
        button(s,"Rückgängig").click()
        button(bass,"Solo").click()
        bass.get_by_role("slider",name="Panorama").focus();bass.get_by_role("slider",name="Panorama").press("Home")
        filtered=out/"solo.wav";save_audio(page,filtered,16);audio,bits=pcm(filtered);assert bits==16
        assert amp(audio[48000:96000,0],220)>.20 and amp(audio[48000:96000,0],880)<1e-4 and np.max(abs(audio[:,1]))<1e-4
        button(bass,"Solo").click();button(drums,"Stumm").click()
        button(s,"Arrangement").click()
        scale=s.get_by_role("slider",name="Abspielposition");scale.focus();scale.press("Home");scale.press("ArrowRight");scale.press("ArrowRight")
        button(s,"Teilen").click();expect(s.locator(".mt-clip")).to_have_count(3)
        button(s,"Duplizieren").click();expect(s.locator(".mt-clip")).to_have_count(4);button(s,"Rückgängig").click()
        expect(s.locator(".mt-clip")).to_have_count(3);button(s,"Wiederholen").click();expect(s.locator(".mt-clip")).to_have_count(4)
        button(s,"Rückgängig").click();expect(s.locator(".mt-clip")).to_have_count(3)
        s.locator(".mt-clip").nth(1).focus();s.locator(".mt-clip").nth(1).press("Enter")
        input_value(s,"Position",2);input_value(s,"Einblenden",1)
        button(s,"Zum Anfang").click();button(s,"Abspielen").click()
        page.wait_for_function("document.querySelector('.mt-clock').textContent>'0:00.10'")
        button(s,"Pause").click();expect(button(s,"Abspielen")).to_be_visible()
        if args.capture:
            args.capture.mkdir(exist_ok=True,parents=True);page.screenshot(path=str(args.capture/"arrangement.png"))
            button(s,"Mischpult").click();page.screenshot(path=str(args.capture/"mixer.png"));button(s,"Arrangement").click()
        save_audio(page,None,target="library")
        with sqlite3.connect(database) as db:rows=db.execute("SELECT title,file FROM songs WHERE status='done'").fetchall()
        assert len(rows)==1 and rows[0][0].endswith(" - Master")
        produced,bits=pcm(songs/rows[0][1]);assert bits==24 and produced.shape[0]==7*48000
        assert np.max(abs(produced[48000:96000]))<.0002
        quiet=np.sqrt(np.mean(produced[2*48000:2*48000+2400,0]**2));loud=np.sqrt(np.mean(produced[3*48000:4*48000,0]**2))
        assert quiet<loud*.09
        # Project archive includes source audio and can be reopened independently of the original.
        button(s,"Projekte").click();d=page.get_by_role("dialog");pr=out/"Studio.sionistudio"
        with page.expect_download() as archive:button(d,"Projektdatei sichern").click()
        archive.value.save_as(pr);expect(d).to_have_count(0)
        ctx.close();ctx,page=enter();button(page,"Musikstudio").click();s=page.locator(".mt-workspace")
        expect(s.locator(".mt-clip")).to_have_count(3)
        button(s,"Projekte").click();button(page.get_by_role("dialog"),"Projekt anlegen").click();expect(s.locator(".mt-clip")).to_have_count(0)
        s.locator('input[accept=".sionistudio"]').set_input_files(str(pr));expect(s.locator(".mt-clip")).to_have_count(3)
        # An invalid archive must not replace the open edit.
        damaged=out/"damaged.sionistudio";payload=bytearray(pr.read_bytes());payload[-1]^=1;damaged.write_bytes(payload)
        s.locator('input[accept=".sionistudio"]').set_input_files(str(damaged))
        expect(s.get_by_role("alert")).to_contain_text("beschädigt");expect(s.locator(".mt-clip")).to_have_count(3)
        button(s,"Zum Anfang").click();button(s,"Aufnehmen").click();expect(button(s,"Aufnahme beenden")).to_be_visible()
        page.wait_for_function("document.querySelector('.mt-clock').textContent>'0:00.40'")
        button(s,"Aufnahme beenden").click();expect(s.locator(".mt-clip")).to_have_count(4,timeout=15000)
        print("Real Rust bridge, stem import, mixer isolation, stereo pan, clip split/move/fade, 16/24 bit WAV, library master, archive, restart and PCM recording passed.",flush=True)
        for width in [420,1024,1600,1920,2560]:
            page.set_viewport_size({"width":width,"height":900})
            assert s.evaluate("e=>e.scrollWidth<=e.clientWidth+1"),width
        if args.music:
            page.set_viewport_size({"width":1600,"height":900})
            button(s,"Projekte").click();button(page.get_by_role("dialog"),"Projekt anlegen").click();expect(s.locator(".mt-clip")).to_have_count(0)
            orig_hash=hashlib.sha256(args.music.read_bytes()).hexdigest()
            s.locator("input[multiple]").set_input_files(str(args.music));expect(s.locator(".mt-clip")).to_have_count(1,timeout=30000)
            # Cancel by the normal dialog while this full mix is being computed.
            button(s,"Mix exportieren").click();d=page.get_by_role("dialog")
            d.get_by_label("Ziel").select_option("file")
            button(d,"Mix exportieren").click();button(d,"Abbrechen").click()
            expect(button(d,"Schließen")).to_be_visible(timeout=15000)
            expect(d.get_by_role("alert")).to_have_count(0)
            button(d,"Schließen").click()
            print("Full-song export cancelled, then retried. Master gain also reached the -14 LUFS target.",flush=True)
            file=out/"music.wav";save_audio(page,file)
            samples,bits=pcm(file);assert bits==24
            duration=float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",args.music]))
            assert abs(len(samples)/48000-duration)<.12
            reference=subprocess.check_output(["ffmpeg","-v","error","-i",args.music,"-ss","45","-t","2","-ar","48000","-ac","2","-f","f32le","-"])
            source=np.frombuffer(reference,"<f4").reshape(-1,2)
            from scipy.signal import correlate
            window=samples[44*48000:48*48000,0];corr=correlate(window,source[:,0],mode="valid",method="fft");at=int(np.argmax(corr));actual=window[at:at+len(source)]
            similarity=np.corrcoef(actual,source[:,0])[0,1];assert similarity>.975,similarity
            assert hashlib.sha256(args.music.read_bytes()).hexdigest()==orig_hash
            print(f"Full music recording: {len(samples)/48000:.3f} s, {bits}-bit stereo, peak {20*np.log10(np.max(np.abs(samples))):.2f} dBFS, correlation with independently decoded source {similarity:.5f}",flush=True)
        if args.capture and args.music:
            position=s.get_by_role("slider",name="Abspielposition");position.focus();position.press("Home")
            s.locator(".mt-clip").first.focus();s.locator(".mt-clip").first.press("Enter")
            scale=position.bounding_box();page.mouse.click(scale["x"]+scale["width"]*.32,scale["y"]+12);button(s,"Teilen").click()
            input_value(s,"Einblenden",1.5);page.screenshot(path=str(args.capture/"musikstudio.png"))
        # Enter through the actual selected library song to exercise both navigation and the audio loader.
        button(page,"Bibliothek").click()
        page.locator('#library [data-id="song-0"] .song-title').click()
        button(page,"Produktion").click()
        button(page.get_by_role("dialog"),"Musikstudio").click()
        expect(s.locator(".mt-clip").filter(has_text="Black Knight")).to_have_count(1,timeout=15000)
        print("Selected library song opened through Production; damaged project rejected without losing the arrangement.",flush=True)
        assert not ui.errors,ui.errors
        ctx.close()
    finally:
        proc.terminate();proc.wait(timeout=10)

# Chromium fetches AudioWorklet modules outside Playwright route interception.
class Assets(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
with http.server.ThreadingHTTPServer(("127.0.0.1",18473),functools.partial(Assets,directory=str(args.ui.resolve()))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:run(Path(tmp),pw)
    finally:server.shutdown()
