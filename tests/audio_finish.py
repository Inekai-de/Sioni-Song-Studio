"""Use the packaged song inspector, worker, A/B transport and WAV download."""
from array import array
import importlib.util
import io
import math
import os
from pathlib import Path
import random
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

spec = importlib.util.spec_from_file_location("studio_fixture", Path(__file__).with_name("browser.py"))
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)
rate = 44100
rng = random.Random(9051)
pcm = array("h")
for i in range(rate * 4):
    music = 0 if i < rate else 9000 * math.sin(2 * math.pi * 440 * i / rate)
    pcm.extend(round(music + rng.uniform(-150, 150)) for _ in range(2))
audio = io.BytesIO()
with wave.open(audio, "wb") as stream:
    stream.setparams((2, 2, rate, 0, "NONE", "not compressed"))
    stream.writeframes(pcm.tobytes())
source = Path(os.environ["SIONI_TEST_AUDIO"]).read_bytes() if os.environ.get("SIONI_TEST_AUDIO") else audio.getvalue()
ui.init += """
const realInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(n,a={})=>{
 if(n!=='read_song_audio')return realInvoke(n,a);
 if(window.delayAudio)await new Promise(resolve=>window.releaseAudio=resolve);
 return new Uint8Array(await (await fetch('/sioni-qa-audio.wav')).arrayBuffer());
};
window.showSaveFilePicker=undefined;
"""
def route_audio(ctx):
    ctx.route("**/sioni-qa-audio.wav", lambda r: r.fulfill(body=source,content_type="audio/wav"))
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp)/"profile",route_audio)
    page.locator('#library [data-id="song-0"] .song-title').click()
    start=page.locator('.song-inspector').get_by_role('button',name="Rauschen mindern")
    start.click()
    dialog=page.locator('dialog[open]')
    edited=dialog.get_by_role('button',name="Bearbeitet",exact=True)
    expect(edited).to_be_visible(timeout=20000)
    player=dialog.locator("audio")
    player.evaluate("a=>{a.currentTime=1.4}")
    edited.click()
    page.wait_for_function("document.querySelector('dialog audio')?.currentTime>=1.35")
    expect(edited).to_have_attribute("aria-pressed","true")
    dialog.get_by_role("button",name="Original",exact=True).click()
    page.wait_for_function("document.querySelector('dialog audio')?.currentTime>=1.35")
    with page.expect_download() as downloaded:
        dialog.get_by_role("button",name="WAV-Kopie speichern").click()
    output=Path(tmp)/"master.wav"
    downloaded.value.save_as(output)
    with wave.open(str(output)) as master, wave.open(io.BytesIO(source)) as original:
        assert master.getparams()[:4]==(original.getnchannels(),3,original.getframerate(),original.getnframes())
    dialog.get_by_role("button",name="Schließen",exact=True).last.click()
    page.evaluate("window.delayAudio=true")
    start.click()
    page.wait_for_function("typeof window.releaseAudio==='function'")
    dialog.get_by_role("button",name="Abbrechen",exact=True).click()
    expect(dialog).to_have_count(0)
    page.evaluate("window.releaseAudio();window.delayAudio=false")
    start.click()
    expect(edited).to_be_visible(timeout=20000)
    assert not ui.errors,ui.errors
    ctx.close()
print("Passed song selection, separate worker, A/B seek, 24-bit download, cancellation and retry.")
