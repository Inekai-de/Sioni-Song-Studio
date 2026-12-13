"""Submit two XL versions from the release UI and check their actual queued parameters."""
import os
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import browser as ui

xl = "acestep-v15-xl-sft-Q8_0.gguf"
ui.init = "window.workFixture=true;\n" + ui.init.replace('synthesis: "acestep-v15-sft-Q8_0.gguf"', f'synthesis: "{xl}"')
ui.init = ui.init.replace("if(intent.action==='model-load'||", """if(intent.action==='ace-flash-v1'&&intent.op==='status'){
        replies.set(args.name,{state:'done',result:{dir:'D:/Models',models:{q8:{installed:false,total:6772986560},f16:{installed:false,total:10301629120}}}});return {};
      }
      if(intent.action==='model-load'||""")
ui.init+="""{const previous=window.fetch.bind(window);window.fetch=(url,opt)=>String(url).includes('.sioni-library-revision')?Promise.resolve(new Response('1')):previous(url,opt)}"""
verse = "We crossed the empty station hall\nOur footsteps echoed off the wall\nI heard a whistle down the track\nYou waved but never made it back"
chorus = "Hold the line and let it ring\nStay until the morning train"
lyrics = "[Intro]\n(Oh-oh-oh-oh)\n(Oh-oh-oh-oh)\n[Verse 1]\n" + verse + "\n[Pre-Chorus]\n" + verse + "\n[Chorus]\n" + "\n".join([chorus] * 4) + "\n[Verse 2]\n" + verse + "\n[Bridge]"
if os.environ.get("SIONI_LENGTH_TEST_LYRICS"):
    lyrics = Path(os.environ["SIONI_LENGTH_TEST_LYRICS"]).read_text().strip()


def set_slider(slider, number):
    slider.evaluate("""(el, n) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(n));
        el.dispatchEvent(new Event('input',{bubbles:true}));
        el.dispatchEvent(new Event('change',{bubbles:true}));
    }""", number)
    expect(slider).to_have_value(str(number))


with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    ctx, page = ui.open_session(pw, Path(tmp))
    picker=page.locator("#song-engine")
    picker.select_option("ace-flash")
    expect(page.locator("#flash-caption")).to_be_visible()
    picker.select_option("ace-step")
    form = page.locator("#genForm")
    form.get_by_role("button", name="Individuell", exact=True).click()
    form.get_by_role("switch").uncheck()
    form.locator("#generation-prompt").fill("English synth-pop with a lead vocal")
    text = form.locator('textarea[name="lyrics"]')
    if not text.is_visible():
        form.locator("details").filter(has=text).locator("summary").click()
    text.fill(lyrics)
    variants = form.locator('input[name="variants"]')
    set_slider(variants, 2)
    bpm = form.locator('input[name="bpm"]')
    mode = form.get_by_label("Längenmodus")
    mode.select_option("auto")
    planned = form.locator(".sioni-duration .small")

    def submit(expected_seconds, expected_text, expected_mode):
        count = page.evaluate("generations.length")
        if expected_mode == "auto":
            expect(planned).to_have_text(f"Geplant · {expected_seconds // 60}:{expected_seconds % 60:02}")
        form.locator("#genBtn").click()
        page.wait_for_function("count=>generations.length===count+1", arg=count)
        request = page.evaluate("generations.at(-1)")
        assert request["model_selection"]["synthesis"] == xl
        assert request["duration_mode"] == expected_mode and request["variants"] == 2
        assert request["duration"] == request["target_seconds"] == expected_seconds, request
        assert request["lyrics"] == expected_text and not request["instrumental"]
        for index in range(2):
            song_id = f"test-{count+1}-{index}"
            stored = page.evaluate("id=>window.__TAURI_INTERNALS__.invoke('get_song',{id})", song_id)
            assert stored["params"]["duration"] == expected_seconds
        print(f"{expected_mode}, {request['bpm']} BPM, two {xl} variants: {expected_seconds} seconds", flush=True)

    set_slider(bpm, 162)
    submit(154, lyrics, "auto")
    set_slider(bpm, 86)
    submit(167, lyrics, "auto")
    mode.select_option("fixed")
    set_slider(form.get_by_role("slider", name="Länge", exact=True), 83)
    submit(83, lyrics, "fixed")
    mode.select_option("auto")
    text.fill("")
    form.get_by_role("button", name="Einfach", exact=True).click()
    submit(223, "", "auto")
    assert not ui.errors, ui.errors
    ctx.close()
