"""Compare the actual studio frame with the accepted Windows release and switch all settings tabs."""
import argparse
from pathlib import Path
import sys
import tempfile
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("reference", type=Path)
parser.add_argument("candidate", type=Path)
parser.add_argument("--chrome", required=True)
args = parser.parse_args()
sys.argv = [sys.argv[0], str(args.reference), "--chrome", args.chrome]
import browser as ui

# Physical screen size, Windows scaling, selected studio layout.
screens = [
    (1600, 900, 1, "auto"), (1920, 1080, 1, "auto"), (2560, 1440, 1, "auto"),
    (1920, 1080, 1.25, "auto"), (2560, 1440, 1.5, "auto"),
    (1024, 720, 1, "auto"), (420, 740, 1, "auto"), (1600, 900, 1, "stack"),
]
frame = [".titlebar", ".studio-nav", ".top", "#player", ".studio-content",
         ".titlebar-name", ".titlebar-name img", "#windowMinimize", "#windowMaximize", "#windowClose",
         ".studio-nav-main button", ".studio-nav-utilities button",
         ".studio-nav button svg", "#player .player-in", "#playBtn"]
metrics = """selectors=>Object.fromEntries(selectors.map(s=>[s,[...document.querySelectorAll(s)].map(e=>{
 const b=e.getBoundingClientRect(),c=getComputedStyle(e);
 return [b.x,b.y,b.width,b.height].map(x=>Math.round(x*100)/100).concat([c.fontFamily,c.fontSize,c.lineHeight,c.padding]);
})]))"""
def same(expected, actual, where):
    diff = [f"{k}: {expected[k]} -> {actual.get(k)}" for k in expected if expected[k] != actual.get(k)]
    assert not diff, f"{where}\n" + "\n".join(diff[:4])

def dimensions(page, selector):
    return page.locator(selector).evaluate("""e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return [r.x,r.y,r.width,s.padding,s.fontFamily,s.fontSize,s.lineHeight]}""")

def switch(page, label):
    page.locator(".studio-nav-main").get_by_role("button",name=label,exact=True).click()

def run(pw, tmp, source, candidate, baseline):
    ui.args.ui=source
    ctx,page=ui.open_session(pw,tmp)
    dev=ctx.new_cdp_session(page)
    try:
        layout="auto"
        for width,height,scale,target_layout in screens:
            key=(width,height,scale,target_layout)
            dev.send("Emulation.setDeviceMetricsOverride",dict(width=round(width/scale),height=round(height/scale),
                     deviceScaleFactor=scale,mobile=False))
            assert page.evaluate("window.devicePixelRatio")==scale
            if layout!=target_layout:
                page.evaluate("layout=>localStorage.setItem('desktop_layout',layout)",target_layout)
                page.reload();expect(page.locator("#btnSettings")).to_be_visible()
                layout=target_layout
            switch(page,"Modelltraining")
            train=page.locator(".sioni-training")
            expect(train).to_be_visible()
            shell=page.evaluate(metrics,frame)
            page_box=dimensions(page,".sioni-training")
            title=page.locator("#training-title").evaluate("e=>[e.offsetHeight,getComputedStyle(e).fontSize,getComputedStyle(e).lineHeight,e.getBoundingClientRect().x,e.getBoundingClientRect().y]")
            if not candidate:
                # Place the new label in a copy of a 0.1.29 navigation row to obtain
                # expected row positions from the accepted application's own stylesheet.
                # Also compare the original outer layout before that row is inserted.
                menu=page.locator(".studio-nav-main")
                if not menu.get_by_role("button",name="Musikstudio",exact=True).count():
                    menu.evaluate("""root=>{
                      const item=[...root.querySelectorAll('button')].find(b=>b.textContent.trim()==='Bibliothek');
                      const sample=item.cloneNode(true);sample.classList.remove('aktiv','active');sample.dataset.qaStudio='1';
                      const text=document.createTreeWalker(sample,NodeFilter.SHOW_TEXT);
                      while(text.nextNode())if(text.currentNode.textContent.trim()==='Bibliothek')text.currentNode.textContent='Musikstudio';
                      item.after(sample);
                    }""")
                    rows=page.evaluate(metrics,frame)
                    menu.locator('[data-qa-studio]').evaluate("e=>e.remove()")
                    for selector in (".studio-nav-main button",".studio-nav button svg"):
                        shell[selector]=rows[selector]
                baseline[key]=(shell,page_box,title)
            else:
                wanted,box,heading=baseline[key]
                assert page_box==box and title==heading
                page.locator("#btnSettings").click()
                expect(page.locator("#settingsWorkspace")).to_be_visible()
                same(wanted,page.evaluate(metrics,frame),("Einstellungen",key))
                same(wanted,shell,("Modelltraining",key))
                assert dimensions(page,"#settingsWorkspace")==box,key
                assert page.locator("#sw-heading").evaluate("e=>[e.offsetHeight,getComputedStyle(e).fontSize,getComputedStyle(e).lineHeight,e.getBoundingClientRect().x,e.getBoundingClientRect().y]")==heading,key
                for i in range(7):
                    page.locator('.sw-tabs [role=tab]').nth(i).click()
                    same(wanted,page.evaluate(metrics,frame),("Einstellungen",i,key))
                    assert page.locator(".studio-content").evaluate("""e=>
                      e.scrollWidth<=e.clientWidth+1 && [...e.querySelectorAll('*')].every(c=>
                      !['scroll','auto'].includes(getComputedStyle(c).overflowY)||c.scrollHeight<=c.clientHeight+1)"""),(i,key)
                for label in ["Musikgenerator","Bibliothek","Musikstudio","Modelle & Geräte","Modelltraining"]:
                    switch(page,label)
                    same(wanted,page.evaluate(metrics,frame),(label,key))
                page.locator("#btnAbout").click();expect(page.locator("#sw-tab-about")).to_have_attribute("aria-selected","true")
                page.locator("#sw-tab-playback").click();page.locator("#btnAbout").click()
                expect(page.locator("#sw-tab-about")).to_have_attribute("aria-selected","true")
                print(f"{width}x{height}, {scale*100:g}%, {target_layout}: matching frame, page width and typography",flush=True)
    finally:ctx.close()

with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
    reference={}
    run(pw,Path(tmp)/"reference",args.reference,False,reference)
    run(pw,Path(tmp)/"candidate",args.candidate,True,reference)
    assert not ui.errors,ui.errors
