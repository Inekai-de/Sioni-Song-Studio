"""Compare the working arranger across releases, viewport sizes and display scales."""
import argparse
import base64
import json
import math
import struct
import sys
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("reference", type=Path)
parser.add_argument("candidate", type=Path)
parser.add_argument("--chrome", required=True)
parser.add_argument("--music", type=Path, help="Optional local music file for the real waveform and screenshots.")
parser.add_argument("--output", type=Path)
args = parser.parse_args()
sys.argv = [sys.argv[0], str(args.reference), "--chrome", args.chrome]
import browser as ui

SCREENS = [(2560, 1440, 1), (2048, 1113, 1), (1920, 1080, 1), (1600, 900, 1),
           (1920, 1080, 1.25), (2560, 1440, 1.5), (1024, 720, 1), (768, 900, 1), (420, 740, 1)]
METRICS = """()=>{
 const studio=document.querySelector('.mt-workspace'), content=studio.closest('.studio-content');
 const rect=e=>{if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(x=>Math.round(x));};
 const style=getComputedStyle(studio);
 const parts=['.mt-desk','.mt-clip canvas','.mt-inspector','.mt-timeline','.mt-console','.mt-master','.mt-ruler-scale','#player'];
 const shell=['.titlebar','.studio-nav','.top','#player','.studio-content'].map(sel=>rect(document.querySelector(sel)));
 return {shell, parts:Object.fromEntries(parts.map(sel=>[sel,rect(document.querySelector(sel))])),
   studio:rect(studio), usable:content.clientWidth, inner:studio.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),
   pageOverflow:Math.max(studio.scrollWidth-studio.clientWidth,content.scrollWidth-content.clientWidth),
   ticks:studio.querySelectorAll('.mt-ruler-scale span').length,
   timelineOverflow:studio.querySelector('.mt-timeline').scrollWidth-studio.querySelector('.mt-timeline').clientWidth};
}"""


def settle(page):
    page.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")


def tone(path, hz, seconds):
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, 8000, 0, "NONE", ""))
        second = b"".join(struct.pack("<h", round(9000 * math.sin(2 * math.pi * hz * i / 8000))) for i in range(8000))
        stream.writeframes(second * seconds)


def inspect(pw, folder, source, music, reference=None):
    ui.args.ui = source
    ctx, page = ui.open_session(pw, folder)
    try:
        page.get_by_role("button", name="Musikstudio", exact=True).click()
        studio = page.locator(".mt-workspace")
        expect(studio.get_by_text("Lokal gespeichert", exact=True)).to_be_visible()
        if reference is None:
            studio.locator("input[multiple]").set_input_files(str(music))
        expect(studio.locator(".mt-clip")).to_have_count(1, timeout=30000)
        clip_id=studio.locator(".mt-clip").get_attribute("data-clip-id")
        if reference is not None:
            assert clip_id==reference["saved_clip"], "upgrading must restore the original saved session"
        client = ctx.new_cdp_session(page)
        def screen(width, height, scale):
            page.set_viewport_size({"width":round(width / scale), "height":round(height / scale)})
            client.send("Emulation.setDeviceMetricsOverride", {
                "width":round(width / scale), "height":round(height / scale),
                "deviceScaleFactor":scale, "mobile":False})
            settle(page)
        def screenshot(name, width, height):
            encoded=client.send("Page.captureScreenshot",{
                "format":"png", "fromSurface":True, "captureBeyondViewport":False})
            pixels=base64.b64decode(encoded["data"])
            assert struct.unpack(">II",pixels[16:24])==(width,height), name
            (args.output/name).write_bytes(pixels)
        results = {"saved_clip":clip_id}
        for width, height, scale in SCREENS:
            screen(width, height, scale)
            key = f"{width}x{height}@{scale:g}"
            data = page.evaluate(METRICS)
            results[key] = data
            if reference is None:
                continue
            old = reference[key]
            parts = data["parts"]
            wide = data["inner"] >= 1000
            x, y, w, h = parts[".mt-timeline"]
            ix, iy, iw, ih = parts[".mt-inspector"]
            assert data["shell"] == old["shell"], (key, "studio frame changed")
            assert data["studio"][2] >= data["usable"] - 1 and data["pageOverflow"] <= 1, (key, data)
            assert data["timelineOverflow"] <= 1, (key, "timeline overflows at 1x")
            if wide:
                assert abs(ix - (x+w)) <= 2 and iy < y and 250 <= iw <= 365, (key, parts)
                assert w > 2.6*iw and parts[".mt-clip canvas"][3] >= 120, (key, parts)
            else:
                assert iy >= y+h-1 and abs(iw-w) <= 2, (key, parts)
            mixer = parts[".mt-console"]
            assert bool(mixer and mixer[2]) == (wide and (page.evaluate("innerHeight") >= 940 or (data["inner"] >= 1220 and page.evaluate("innerHeight") >= 860))), key
            if width >= 1920 and scale == 1:
                assert parts[".mt-clip canvas"][2] >= old["parts"][".mt-clip canvas"][2]*1.32
                assert data["ticks"] > old["ticks"], key
            if width == 1600:
                master = parts[".mt-master"]
                assert master[1]+master[3] <= parts["#player"][1]+1, (key, "one-track master is below player", master)
            if args.output and scale == 1 and width in (420, 1600, 2048, 2560):
                screenshot(f"arrangement-{width}.png",width,height)
            print(f"{key} app frame stable, waveform {parts['.mt-clip canvas'][2]} × {parts['.mt-clip canvas'][3]} px, inspector {'right' if wide else 'below'}", flush=True)
        if reference is None:
            return results
        screen(2048, 1113, 1)
        def button(name): return studio.get_by_role("button", name=name, exact=True)
        clip = studio.locator(".mt-clip").first
        assert clip.locator("canvas").evaluate("""canvas=>{
          const {width,height}=canvas, data=canvas.getContext('2d').getImageData(0,0,width,height).data;
          let lit=0;for(let i=3;i<data.length;i+=16)if(data[i])lit++;
          return lit>width*height*.012;}"""), "waveform canvas is empty"
        button("Vergrößern").click()
        sheet = studio.locator(".mt-timeline")
        assert sheet.evaluate("e=>e.scrollWidth>1.9*e.clientWidth")
        sheet.evaluate("e=>e.scrollLeft=e.clientWidth*.6")
        assert sheet.evaluate("e=>e.scrollLeft>300")
        assert page.evaluate(METRICS)["pageOverflow"] <= 1
        button("Einpassen").click()
        ruler = studio.get_by_role("slider", name="Abspielposition", exact=True)
        ruler.focus(); ruler.press("Home"); ruler.press("ArrowRight")
        button("Teilen").click(); expect(studio.locator(".mt-clip")).to_have_count(2)
        channel = studio.locator(".mt-channel").first
        pan = channel.get_by_role("slider", name="Panorama")
        pan.focus(); pan.press("End")
        button("Mischpult").click(); expect(pan).to_have_value("1")
        expect(studio.locator(".mt-inspector")).to_have_count(0)
        if args.output:
            screenshot("mischpult-2048.png",2048,1113)
        button("Arrangement").click(); expect(pan).to_have_value("1")
        screen(420, 740, 1)
        expect(studio.locator(".mt-console")).to_be_hidden()
        button("Mischpult").click(); expect(pan).to_be_visible(); expect(pan).to_have_value("1")
        assert studio.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        button("Arrangement").click()
        tracks = []
        for i in range(8):
            file = folder.parent / f"Layoutspur mit langem Namen {i+1}.wav"
            tone(file, 220+i*31, 2)
            tracks.append(str(file.resolve()))
        studio.locator("input[multiple]").set_input_files(tracks)
        expect(studio.locator(".mt-clip")).to_have_count(10)
        screen(1920,1080,1)
        button("Mischpult").click()
        cards=studio.locator(".mt-channel")
        expect(cards).to_have_count(9)
        last=cards.last;last.scroll_into_view_if_needed()
        last.get_by_role("button",name="Solo",exact=True).click()
        expect(last.get_by_role("button",name="Solo",exact=True)).to_have_attribute("aria-pressed","true")
        assert cards.first.bounding_box()["y"] < last.bounding_box()["y"]
        assert studio.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        return results
    finally:
        ctx.close()


if args.output:
    args.output.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    folder=Path(tmp)
    music=args.music.resolve() if args.music else folder/"Musikstudio-Regressionsprobe.wav"
    if not args.music:
        tone(music,220,180)
    # Both versions open the same WebView origin and persisted project in separate processes.
    before=inspect(pw,folder/"profile",args.reference,music)
    after=inspect(pw,folder/"profile",args.candidate,music,before)
    assert not ui.errors,ui.errors
    if args.output:
        (args.output/"layout.json").write_text(json.dumps({"reference":before,"candidate":after},indent=2))
print("Passed persisted 0.1.30 session upgrade, viewport comparison, waveform, scrolling and zoom, clip editing, shared mixer controls and nine-track wrapping.",flush=True)
