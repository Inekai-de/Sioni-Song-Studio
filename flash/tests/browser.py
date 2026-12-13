"""Playwright regression checks against the release frontend and the real WaveSurfer player."""
import argparse
import json
import mimetypes
from pathlib import Path
import tempfile
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("ui", type=Path)
parser.add_argument("--chrome", required=True)
parser.add_argument("--inspect", action="store_true")
parser.add_argument("--capture", type=Path, help="Optional local desktop screenshot")
args = parser.parse_args()
init = "window.testModels=" + (HERE/"fixtures/models.json").read_text() + ";\n" + (HERE/"fixtures/native.js").read_text()
errors = []


def open_session(browser, profile, configure=None, *, show_scrollbars=False):
    ctx = browser.chromium.launch_persistent_context(str(profile), executable_path=args.chrome,
        ignore_default_args=["--hide-scrollbars"] if show_scrollbars else [],
        args=["--no-sandbox","--autoplay-policy=no-user-gesture-required","--disable-dev-shm-usage"],
        viewport={"width": 2048, "height": 1105}, locale="de-DE", headless=True)
    def respond(route):
        path=urlparse(route.request.url).path
        file = args.ui / path.lstrip("/")
        if not file.is_file():
            if "." in path.rsplit("/",1)[-1]:
                return route.fulfill(status=404,body="")
            file = args.ui / "index.html"
        route.fulfill(body=file.read_bytes(),content_type=mimetypes.guess_type(file)[0] or "application/octet-stream")
    ctx.route("http://localhost:18473/**",respond)
    if configure: configure(ctx)
    ctx.add_init_script(script=init)
    page=ctx.pages[0]
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console",lambda msg: print("console:",msg.text[:230],flush=True) if msg.type=="error" else None)
    page.goto("http://localhost:18473/studio")
    try:
        expect(page.locator("#music-category-filter")).to_be_enabled(timeout=12000)
        expect(page.locator("#library .song")).to_have_count(47)
    except Exception:
        print("ERRORS",errors,"UI",page.locator("body").inner_text()[:750],"IPC",page.evaluate("requests.slice(0,45)"),flush=True)
        raise
    return ctx,page


def run(browser, profile):
    ctx, page=open_session(browser,profile)
    print("Mounted both library and generator controls",flush=True)
    if args.inspect:
        print(page.locator("#studio nav").inner_text()[:700])
        print(page.locator("body").inner_text()[:800]);ctx.close();return
    check(page)
    page.set_viewport_size({"width":1600,"height":900})
    page.locator("#library").evaluate("(el)=>el.scrollTo(0,0)")
    page.locator("#studio .studio-content").evaluate("(el)=>el.scrollTo(0,0)")
    page.locator('[data-id="song-0"] .song-title').click()
    if args.capture:
        page.screenshot(path=str(args.capture))
    other=ctx.new_page()
    other.on("pageerror",lambda err:errors.append(str(err)))
    other.goto("http://localhost:18473/studio")
    remote=other.locator('#library [data-id="song-0"] .genre-quick-select')
    expect(remote).to_have_value("dark-ambient")
    remote.focus()
    remote.select_option("rock")
    same=page.locator('#library [data-id="song-0"] .genre-quick-select')
    expect(same).to_have_value("rock")
    same.focus()
    same.select_option("dark-ambient")
    expect(remote).to_have_value("dark-ambient")
    other.close()
    print("Independent windows see committed edits immediately",flush=True)
    ctx.close()
    ctx,page=open_session(browser,profile)
    expect(page.locator('#library [data-id="song-0"] .genre-name')).to_have_text("Dark Ambient")
    expect(page.locator('#library [data-id="song-1"] .genre-name')).to_have_text("Pop")
    expect(page.locator('#library [data-id="song-3"] .genre-name')).to_have_text("Weltraum")
    expect(page.locator('#library [data-id="song-3"] .genre-badge')).to_have_css("background-color","rgb(12, 120, 133)")
    ctx.close()
    assert not errors,errors
    print("Persisted across full Chromium restart; no uncaught page errors",flush=True)


def check(page):
    rows=page.locator("#library .song")
    filter_box=page.locator("#music-category-filter")
    side=page.locator(".song-inspector")
    def row(i):return page.locator(f'#library .song[data-id="song-{i}"]')
    def badge(i):return row(i).locator(".genre-quick-select")
    def choose(select, value):
        select.focus()
        if value.startswith("label:"):
            select.select_option(label=value[len("label:"):])
        else:
            select.select_option(value)
    def assign(i,id):
        choose(badge(i),id)
        expect(row(i).locator(".genre-badge")).to_have_attribute("data-category",id)
    def category(id): filter_box.select_option(id)
    def visible(ids):
        expect(rows).to_have_count(len(ids))
        assert rows.evaluate_all("(rows)=>rows.map(row=>row.dataset.id)") == ["song-"+str(i) for i in ids]
    def modal():return page.locator("dialog.genre-manager[open]")
    def set_name_color(title,color):
        modal().locator('input:not([type="color"])').fill(title)
        modal().locator('input[type=color]').fill(color)
        expect(modal().locator(".genre-preview .genre-badge")).to_have_text(title)
    def save():
        modal().get_by_role("button",name="Speichern",exact=True).click()
        try:
            expect(modal()).to_have_count(0)
        except AssertionError:
            print("Modal after save",modal().inner_text(),page.evaluate("({secure:isSecureContext, random:typeof crypto.randomUUID, values:[...document.querySelectorAll('dialog[open] input')].map(e=>[e.value,e.validity.valid])})"),flush=True)
            raise
    def manage():
        page.locator(".genre-manage").click()
        expect(modal()).to_be_visible()
    def navigate(name):
        page.locator("nav").get_by_text(name,exact=True).click()
    def playing(i):
        page.wait_for_function("id=>audioReads.at(-1)===id && mediaStarts.at(-1)===id && testMedia && !testMedia.paused && testMedia.readyState>=2",arg="song-"+str(i),timeout=12000)
    def finish(): page.evaluate("testEnd()")
    def unchanged_reads():
        assert page.evaluate("audioReads.length")==0

    options=[text.rsplit(" (",1)[0] for text in filter_box.locator("option").all_text_contents()]
    assert options[0]=="Alle Songs" and options[-1]=="Ohne Kategorie"
    for name in ("Ambiente","Dark Ambient","Epic","Rock","Pop","Gregorianik"):
        assert name in options
    assert len(set(options[1:-1]))==16
    assert page.locator(".wrap.side").get_attribute("data-page")=="create"
    expect(row(0).locator("h3")).to_contain_text("Black Knight")
    expect(row(1).locator("h3")).to_contain_text("Black Knight")
    assign(0,"dark-ambient")
    expect(row(0).locator(".genre-badge")).to_have_css("background-color","rgb(83, 174, 122)")
    expect(side.locator(".genre-name")).to_have_text("Dark Ambient")
    expect(row(1).locator(".genre-badge")).to_have_attribute("data-category","")
    assign(1,"pop")
    for i in (2,4,5,6,7):assign(i,"dark-ambient")
    assign(8,"epic")
    unchanged_reads()
    navigate("Bibliothek")
    expect(page.locator(".wrap")).to_have_attribute("data-page","library")
    expect(row(0).locator(".genre-name")).to_have_text("Dark Ambient")
    category("dark-ambient")
    visible([0,2,4,5,6,7])
    expect(side.locator(".genre-name")).to_have_text("Dark Ambient")
    choose(side.locator(".genre-quick-select"),"rock")
    visible([2,4,5,6,7])
    category("rock")
    visible([0])
    choose(badge(0),"dark-ambient")
    visible([])
    expect(page.locator("#library .empty")).to_have_text("Keine passenden Songs")
    expect(page.locator(".genre-play")).to_be_disabled()
    category("@unassigned")
    expect(rows).to_have_count(39)
    category("dark-ambient")
    visible([0,2,4,5,6,7])
    page.locator("#search").fill("Black")
    visible([0])
    page.locator("#search").fill("")
    visible([0,2,4,5,6,7])
    page.locator("#onlyFav").click()
    visible([0,2])
    page.locator("#onlyFav").click()
    visible([0,2,4,5,6,7])
    page.locator(".studio-tools-line").get_by_role("button",name="Ordner",exact=True).click()
    page.locator("#folderBar").get_by_role("button",name="Collection",exact=False).click()
    visible([5,7])
    if not page.locator("#folderBar").is_visible():
        page.locator(".studio-tools-line").get_by_role("button",name="Collection",exact=True).click()
    page.locator("#folderBar .fold").first.click()
    page.keyboard.press("Escape")
    visible([0,2,4,5,6,7])
    unchanged_reads()
    print("47 rows; duplicate titles distinct; library/generator/inspector assignments and combined filters passed",flush=True)

    navigate("Musikgenerator")
    expect(filter_box).to_have_value("dark-ambient")
    visible([0,2,4,5,6,7])
    category("")
    page.get_by_role("button",name="Individuell",exact=True).click()
    expect(rows).to_have_count(47)
    choose(badge(3),"@new")
    expect(modal()).to_be_visible()
    expect(modal()).to_contain_text("Pulse")
    set_name_color("Stellar","#008030")
    save()
    expect(row(3).locator(".genre-name")).to_have_text("Stellar")
    custom=row(3).locator(".genre-badge").get_attribute("data-category")
    expect(side.locator(".genre-name")).to_have_text("Stellar")
    category(custom)
    manage()
    expect(modal().locator('input:not([type="color"])')).to_have_value("Stellar")
    set_name_color("Weltraum","#0c7885")
    save()
    expect(row(3).locator(".genre-badge")).to_have_css("background-color","rgb(12, 120, 133)")
    expect(side.locator(".genre-name")).to_have_text("Weltraum")
    expect(filter_box.locator("option:checked")).to_have_text("Weltraum (1)")
    manage()
    modal().locator("select").select_option("")
    set_name_color("ｗｅｌｔｒａｕｍ","#123456")
    modal().get_by_role("button",name="Speichern",exact=True).click()
    expect(modal().get_by_role("alert")).to_contain_text("bereits")
    set_name_color("Kurztest","#f5f8fc")
    save()
    category("")
    choose(badge(9),"label:Kurztest")
    expect(row(9).locator(".genre-name")).to_have_text("Kurztest")
    expect(row(9).locator(".genre-badge")).to_have_css("color","rgb(0, 0, 0)")
    temporary=badge(9).input_value()
    category(temporary)
    visible([9])
    manage()
    modal().get_by_role("button",name="Kategorie löschen",exact=True).click()
    modal().get_by_role("button",name="Behalten").click()
    expect(modal().locator("input").first).to_have_value("Kurztest")
    modal().get_by_role("button",name="Kategorie löschen",exact=True).click()
    modal().get_by_role("button",name="Zuordnungen entfernen und Kategorie löschen").click()
    expect(modal()).to_have_count(0)
    expect(filter_box).to_have_value("")
    expect(rows).to_have_count(47)
    expect(row(9).locator(".genre-badge")).to_have_attribute("data-category","")
    # The underlying native control supports ordinary keyboard selection.
    badge(9).focus()
    badge(9).press("p")
    expect(row(9).locator(".genre-name")).to_have_text("Pop")
    assign(9,"")
    print("Custom generator mode: inline creation, arbitrary/revised colors, duplicate name, safe deletion and keyboard passed",flush=True)

    unchanged_reads()
    category("dark-ambient")
    page.locator(".genre-play").click()
    playing(0)
    page.locator(".genre-play").click()
    page.wait_for_function("testMedia.paused")
    page.locator(".genre-play").click()
    playing(0)
    finish()
    playing(2)
    expect(side.locator(".genre-title-text")).to_have_text("Orbit")
    finish()
    playing(4)
    finish()
    expect(page.locator(".genre-play")).to_have_attribute("aria-label","Auswahl abspielen")
    assert page.evaluate("audioReads")==["song-0","song-2","song-4"]
    category("pop")
    row(1).locator(".round").click()
    playing(1)
    category("dark-ambient")
    finish()
    page.wait_for_function("testMedia.ended")
    assert page.evaluate("audioReads.at(-1)")=="song-1"
    row(2).locator(".round").click()
    playing(2)
    # The next song is moved while the current one is playing.
    choose(badge(4),"rock")
    visible([0,2,5,6,7])
    finish()
    expect(page.locator(".genre-play")).to_have_attribute("aria-label","Auswahl abspielen")
    assert page.evaluate("audioReads.at(-1)")=="song-2"
    print("Real WAV + WaveSurfer: pause/resume, continuous playback, queue exhaustion, filter cancellation and skipped tracks passed",flush=True)

    category("")
    for w,h in ((2048,1105),(1600,900),(1280,720),(940,900)):
        page.set_viewport_size({"width":w,"height":h})
        page.locator("#library").evaluate("(el)=>el.scrollTo(0,0)")
        page.locator("#libHeading").scroll_into_view_if_needed()
        before=page.locator(".libhead").bounding_box()
        scroll=page.locator("#library").evaluate("(el)=>{el.scrollTop=el.scrollHeight;return [el.scrollTop,el.scrollHeight,el.clientHeight]}")
        after=page.locator(".libhead").bounding_box()
        assert scroll[0]>100 and abs(before["y"]-after["y"])<=1,(w,before,after,scroll)
        assert filter_box.evaluate("(e)=>e.getBoundingClientRect().width")>60
        if w>=1200:
            assert page.locator(".libhead").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"),w
    page.get_by_role("button",name="Auswählen",exact=True).click()
    for width in (2048,1600,1280,1050,940):
        page.set_viewport_size({"width":width,"height":900})
        aligned=page.locator("#library .song").first.evaluate("""row=>{
          const check=row.querySelector('.studio-song-check').getBoundingClientRect();
          const title=row.querySelector('.min-w-0').getBoundingClientRect();
          const play=row.children[1].getBoundingClientRect();
          return Math.min(check.bottom,play.bottom,title.bottom)>Math.max(check.top,play.top,title.top)
            && row.scrollWidth<=row.clientWidth+1;
        }""")
        assert aligned,width
    page.get_by_role("button",name="Auswahl beenden",exact=True).click()
    print("Independent scrolling with fixed search and filter at 2048, 1600, 1280 and 940 px passed",flush=True)

if __name__=="__main__":
    with sync_playwright() as browser, tempfile.TemporaryDirectory(prefix="studio-017-") as profile:
        run(browser, Path(profile))
