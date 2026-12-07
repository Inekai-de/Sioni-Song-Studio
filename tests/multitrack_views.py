"""Exercise the end-of-song layout with classic scrollbars and monitor the actual stereo master."""
import argparse
import math
from pathlib import Path
import struct
import sys
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("ui", type=Path)
parser.add_argument("--chrome", required=True)
parser.add_argument("--capture", type=Path)
args = parser.parse_args()
sys.argv = [sys.argv[0], str(args.ui), "--chrome", args.chrome]
import browser as ui

SIZES = [(2560,1440), (2560,1390), (2048,1112), (1920,1080), (1707,960),
         (1600,900), (1536,864), (1366,768), (1280,720), (1024,720), (420,740)]
LAYOUT = """()=> {
 const studio=document.querySelector('.mt-workspace'), page=studio.closest('.studio-content');
 const timeline=studio.querySelector('.mt-timeline'), lane=timeline.querySelector('.mt-lane:last-child');
 const hint=studio.querySelector('.mt-keyhelp'), text=document.createRange();text.selectNodeContents(hint);
 const tr=timeline.getBoundingClientRect(), desk=studio.querySelector('.mt-desk').getBoundingClientRect();
 const clips=[...text.getClientRects()].every(r=>r.top>=desk.top && r.bottom<=desk.bottom &&
   r.left>=desk.left && r.right<=desk.right && r.top>=hint.getBoundingClientRect().top && r.bottom<=hint.getBoundingClientRect().bottom);
 const rect=text.getBoundingClientRect(), p=page.getBoundingClientRect();
 const hit=document.elementFromPoint(rect.left+2,rect.bottom-3);
 return {x:timeline.scrollWidth-timeline.clientWidth, y:timeline.scrollHeight-timeline.clientHeight,
   xbar:timeline.offsetHeight-timeline.clientHeight, ybar:timeline.offsetWidth-timeline.clientWidth,
   bottom:lane.getBoundingClientRect().bottom-(tr.top+timeline.clientHeight),
   pageX:page.scrollWidth-page.clientWidth,pageY:page.scrollHeight-page.clientHeight,
   full:clips, visible:rect.bottom<=p.bottom && rect.top>=p.top && hint.contains(hit)};
}"""

def signal(path):
    # First half is mono-compatible; second half has the right channel polarity inverted.
    rate=12000
    left=[round(21000*math.sin(2*math.pi*440*n/rate)) for n in range(rate)]
    with wave.open(str(path),"wb") as out:
        out.setparams((2,2,rate,0,"NONE",""))
        for polarity in (1,-1):
            second=b"".join(struct.pack("<hh",v,polarity*v) for v in left)
            for _ in range(109):
                out.writeframesraw(second)

def settle(page):
    page.evaluate("()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))")

def run(chromium, folder):
    song=folder/"Studiotest 3m38.wav"
    signal(song)
    ctx,page=ui.open_session(chromium,folder/"profile",show_scrollbars=True)
    page.get_by_role("button",name="Musikstudio",exact=True).click()
    studio=page.locator(".mt-workspace")
    expect(studio.get_by_text("Lokal gespeichert",exact=True)).to_be_visible()
    studio.locator("input[multiple]").set_input_files(str(song))
    expect(studio.locator(".mt-clip")).to_have_count(1,timeout=30000)
    button=lambda name:studio.get_by_role("button",name=name,exact=True)
    ruler=studio.get_by_role("slider",name="Abspielposition",exact=True)
    select=studio.get_by_role("combobox",name="Ansicht",exact=True)
    expect(select).to_have_value("waveform")
    for width,height in SIZES:
        page.set_viewport_size({"width":width,"height":height})
        for key in ("Home","End"):
            ruler.focus(); ruler.press(key); settle(page)
            g=page.evaluate(LAYOUT)
            assert (g["x"],g["y"],g["xbar"],g["ybar"],g["pageX"])==(0,0,0,0,0),(width,key,g)
            assert g["full"] and g["bottom"]<1.1,(width,key,g)
            if width>=1280:
                assert g["visible"] and g["pageY"]==0,(width,key,g)
        expect(studio.locator(".mt-clock")).to_have_text("3:38.00")
    for width,height in ((420,740),(1600,900),(2048,1112)):
        page.set_viewport_size({"width":width,"height":height})
        for mode in ("waterfall","spectrum","stereo"):
            select.select_option(mode)
            chart=studio.locator(".mt-plot")
            expect(chart).to_be_visible()
            assert chart.bounding_box()["height"]>=95
            assert studio.evaluate("e=>e.scrollWidth===e.clientWidth")
        select.select_option("waveform")
    print("One 3:38 stereo track, classic scrollbars: start and end fit at eleven window sizes; full desktop help line visible.",flush=True)

    page.set_viewport_size({"width":1600,"height":900})
    button("Vergrößern").click(); settle(page)
    g=page.evaluate(LAYOUT)
    assert g["x"]>500 and g["xbar"]>0 and g["ybar"]==g["y"]==0 and g["full"] and g["bottom"]<1.1,g
    sheet=studio.locator(".mt-timeline")
    sheet.evaluate("s=>s.scrollLeft=s.scrollWidth")
    assert sheet.evaluate("s=>s.scrollLeft>200")
    button("Einpassen").click(); ruler.focus(); ruler.press("Home"); settle(page)
    assert page.evaluate(LAYOUT)["xbar"]==0
    # Count real Web Audio transform requests; this probe does not provide any audio values.
    page.evaluate("""()=>{window.frequencyReads=0;const native=AnalyserNode.prototype.getFloatFrequencyData;
      AnalyserNode.prototype.getFloatFrequencyData=function(data){frequencyReads++;return native.call(this,data);};}""")
    selected=studio.locator(".mt-clip").get_attribute("data-clip-id")
    select.select_option("spectrum")
    expect(studio.get_by_text("Wiedergabe starten, um den Master zu analysieren.")).to_be_visible()
    expect(studio.locator(".mt-clock")).to_have_text("0:00.00")
    assert page.evaluate("frequencyReads")==0
    button("Abspielen").click()
    readout=studio.locator(".mt-monitor-readout output")
    stable_tone="()=>Math.abs(parseFloat(document.querySelector('.mt-monitor-readout output').textContent)-440)<2"
    page.wait_for_function(stable_tone)
    assert abs(float(readout.inner_text().split()[0])-440)<2,readout.inner_text()
    # The displayed trace itself peaks at the expected X coordinate on the log frequency axis.
    x_peak=page.evaluate("""()=>{const c=document.querySelector('.mt-plot canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++) if(d[(y*c.width+x)*4+3]>180)return x/c.width;return -1;}""")
    assert abs(x_peak-math.log(440/20)/math.log(1000))<.05,x_peak
    select.select_option("waterfall")
    page.wait_for_function("""()=>{const c=document.querySelector('.mt-plot canvas'),x=Math.floor(c.width*Math.log(440/20)/Math.log(1000));
      return c.getContext('2d').getImageData(x,Math.floor(c.height*.06),1,1).data[3]>160;}""")
    x_peak=page.evaluate("""()=>{const c=document.querySelector('.mt-plot canvas'),line=c.getContext('2d').getImageData(0,Math.floor(c.height*.025),c.width,1).data;
      let best=-1,at=0;for(let i=0;i<c.width;i++){const p=4*i,v=line[p]+line[p+1]+line[p+2];if(v>best){best=v;at=i;}}return at/c.width;}""")
    assert abs(x_peak-math.log(440/20)/math.log(1000))<.05,x_peak
    if args.capture:
        args.capture.mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(args.capture/"wasserfall.png"))
    button("Pause").click()
    expect(studio.locator(".mt-monitor-paused")).to_be_visible()
    stopped=studio.locator(".mt-clock").inner_text()
    def samples():return page.evaluate("frequencyReads")
    def frozen():return studio.locator(".mt-plot canvas").evaluate("c=>c.toDataURL()")
    before=samples(),frozen()
    page.wait_for_timeout(260)
    assert (samples(),frozen())==before
    select.select_option("stereo")
    expect(studio.locator(".mt-clock")).to_have_text(stopped)
    button("Abspielen").click()
    expect(readout).to_have_text("1.00",timeout=7000)
    select.select_option("waveform")
    expect(button("Pause")).to_be_enabled()
    assert studio.locator(".mt-clip").get_attribute("data-clip-id")==selected
    box=ruler.bounding_box()
    ruler.click(position={"x":box["width"]*.75,"y":box["height"]/2})
    select.select_option("stereo")
    expect(readout).to_have_text("-1.00",timeout=7000)
    select.select_option("spectrum")
    expect(readout).to_contain_text("Hz")
    page.wait_for_function(stable_tone)
    # A polarity-inverted stereo tone remains audible in both channels and visible in the spectrum.
    assert abs(float(readout.inner_text().split()[0])-440)<13
    button("Mischpult").click(); reads=samples(); page.wait_for_timeout(300)
    assert samples()==reads
    button("Arrangement").click(); expect(readout).to_contain_text("Hz",timeout=7000)
    channel=studio.locator(".mt-channel").first
    channel.get_by_role("button",name="Stumm",exact=True).click()
    expect(readout).to_have_text("—",timeout=7000)
    channel.get_by_role("button",name="Stumm",exact=True).click()
    expect(readout).to_contain_text("Hz",timeout=7000)
    select.select_option("waveform"); reads=samples(); page.wait_for_timeout(300)
    assert samples()==reads
    button("Stopp").click()
    short_files=[]
    for i in range(8):
        path=folder/f"Zusatzspur {i+1}.wav"
        with wave.open(str(path),"wb") as out:
            out.setparams((1,2,12000,0,"NONE",""))
            out.writeframes(bytes(24000))
        short_files.append(str(path))
    studio.locator("input[multiple]").set_input_files(short_files)
    expect(studio.locator(".mt-clip")).to_have_count(9,timeout=15000)
    for zoom in ("Vergrößern","Einpassen"):
        button(zoom).click()
        last=studio.locator(".mt-lane").last
        last.scroll_into_view_if_needed()
        geometry=page.evaluate(LAYOUT)
        assert geometry["y"]==geometry["ybar"]==0 and geometry["bottom"]<1.1 and geometry["pageY"]>0,geometry
        assert sheet.evaluate("e=>e.scrollTop===0")
        expect(last.get_by_role("button",name="Solo · Zusatzspur 8")).to_be_in_viewport()
    assert not ui.errors,ui.errors
    ctx.close()
    print("Real stereo master: 440 Hz in both frequency displays, correlation +1.00 and -1.00, mute and unmute, zoom, pause freeze, saved playhead, and zero FFT reads in waveform/mixer/paused views.",flush=True)

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    run(pw,Path(tmp))
