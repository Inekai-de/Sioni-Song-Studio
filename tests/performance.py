"""Measure both release UIs on the same fixtures, browser and viewport. Measures UI responsiveness with simulated native events."""
import argparse, importlib.util, json, statistics, sys, tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument("ui",type=Path);parser.add_argument("--chrome",required=True)
parser.add_argument("--output",type=Path,required=True)
args=parser.parse_args()
sys.argv=[sys.argv[0],str(args.ui),"--chrome",args.chrome]
spec=importlib.util.spec_from_file_location("release_browser",Path(__file__).with_name("browser.py"))
ui=importlib.util.module_from_spec(spec);spec.loader.exec_module(ui)
entry="assets/main-aAWkFJBA.js"
original=(args.ui/entry).read_text()
start=original.index("function lc({song:e,")
body=original.index("}){",start)+3
# An identical counter at the row function entry counts committed work and discarded render attempts.
instrumented=original[:body]+"if(window.countRows){window.renderCount++;if(e.status!=='running')window.idleRenders++;}"+original[body:]

def track(ctx):
    ctx.route("**/"+entry+"*",lambda route:route.fulfill(body=instrumented,content_type="text/javascript"))
def median(values): return round(statistics.median(values),1)
with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp),configure=track)
    ctl=ctx.new_cdp_session(page);ctl.send("Performance.enable")
    def cpu():
        return next(v["value"] for v in ctl.send("Performance.getMetrics")["metrics"] if v["name"]=="ScriptDuration")
    page.evaluate("fixtureExpand(1000)")
    expect(page.locator("#library article")).to_have_count(100)
    expect(page.locator("#music-category-filter option").first).to_have_text("Alle Songs (1000)")
    def frames(): page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    def counters(): return page.evaluate("()=>[renderCount,idleRenders]")
    def reset(): page.evaluate("()=>{window.countRows=true;window.renderCount=0;window.idleRenders=0;}")
    frames()
    # A slow machine can take >250 ms between awaited key events. A single browser task simulates a fast burst.
    reset()
    page.evaluate("""() => {const e=document.querySelector('#search');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      for(const q of ['B','Bl','Bla','Blac','Black','Black K','Black Knight']){set.call(e,q);e.dispatchEvent(new Event('input',{bubbles:true}));}}""")
    expect(page.locator("#library article")).to_have_count(2)
    page.locator("#search").fill("")
    expect(page.locator("#library article")).to_have_count(100)
    frames()
    # Times begin at the input/change event and end at the first animation frame with the expected rows.
    def measure(action,queries):
        return page.evaluate("""async ([action,queries])=>{
          const times=[];
          for (const [value,expected] of queries) {
            const node=document.querySelector(action==='search'?'#search':'#music-category-filter');
            const setter=Object.getOwnPropertyDescriptor(action==='search'?HTMLInputElement.prototype:HTMLSelectElement.prototype,'value').set;
            const start=performance.now();setter.call(node,value);node.dispatchEvent(new Event(action==='search'?'input':'change',{bubbles:true}));
            await new Promise((ok,no)=>{const check=()=>{if(document.querySelectorAll('#library article').length===expected)return ok();
              if(performance.now()-start>8000)return no(new Error('waiting for '+value));requestAnimationFrame(check)};requestAnimationFrame(check)});
            times.push(performance.now()-start);
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          }
          return times;
        }""",[action,queries])
    search=measure("search",[["Black Knight",2],["",100]]*5)
    filtering=measure("filter",[["rock",0],["",100]]*5)
    page.evaluate("fixtureRun('song-10','dit',1,0)")
    expect(page.locator('[data-id="song-10"] .generation-progress')).to_be_visible()
    frames()
    cpu_ms=[];renders=[];idle=[]
    for repeat in range(3):
        frames();reset();start=cpu()
        page.evaluate("""async offset=>{for(let i=0;i<24;i++){window.fixtureTick('song-10',offset+i+2,1+i/24);
          await new Promise(r=>setTimeout(r,28))}await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}""",24*repeat)
        cpu_ms.append((cpu()-start)*1000);count,elsewhere=counters();renders.append(count);idle.append(elsewhere)
    stats=dict(songs=1000,visible=100,samples_per_search=5,progress_events=24,
               search_ms=median(search[::2]),clear_ms=median(search[1::2]),filter_ms=median(filtering[::2]),
               clear_filter_ms=median(filtering[1::2]),progress_js_ms=median(cpu_ms),progress_row_renders=median(renders),idle_row_renders=median(idle))
    assert not ui.errors,ui.errors
    ctx.close()
args.output.write_text(json.dumps(stats,indent=2)+"\n")
print(json.dumps(stats),flush=True)
