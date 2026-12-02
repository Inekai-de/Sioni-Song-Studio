"""Go through the shipped vocal generator and its own voice, draft and preview paths."""
import importlib.util
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

spec=importlib.util.spec_from_file_location("studio_fixture",Path(__file__).with_name("browser.py"))
ui=importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)
ui.init="window.workFixture=true;\n"+ui.init
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    ctx,page=ui.open_session(pw,Path(tmp))
    form=page.locator("#genForm")
    form.get_by_role("button",name="Individuell",exact=True).click()
    form.get_by_role("switch").uncheck()
    voice=form.get_by_label("Gesangsstimme",exact=True)
    harmony=form.get_by_label("Harmonie",exact=True)
    expect(voice).to_have_value("auto")
    form.locator("#generation-prompt").fill("Female lead vocals, with female backing vocals.")
    lyrics=form.locator('textarea[name="lyrics"]')
    if not lyrics.is_visible(): form.locator("details").filter(has=lyrics).locator("summary").click()
    lyrics.fill("[Verse]\nUnder the stars we sing.")
    voice.select_option("male");harmony.select_option("flowing")
    form.locator("#genBtn").click()
    page.wait_for_function("generations.length===1")
    req=page.evaluate("generations[0]")
    assert req["lyrics"]=="[Verse]\nUnder the stars we sing." and "male lead vocal" in req["style"] and "shared chord tones" in req["style"]
    assert req["prompt"].startswith("male lead vocals") and "female backing vocals" in req["prompt"]
    expect(form.locator("#generation-prompt")).to_have_value("Female lead vocals, with female backing vocals.")
    form.locator("select").filter(has=page.locator('option[value="voice-chris"]')).select_option("voice-chris")
    expect(form.locator('select[name=lead_voice]')).to_be_disabled()
    form.locator("#genBtn").click();page.wait_for_function("generations.length===2")
    req=page.evaluate("generations.at(-1)")
    assert req["voice_profile_id"]=="voice-chris" and "male lead vocal" not in req["style"] and "shared chord tones" in req["style"]
    form.locator("select").filter(has=page.locator('option[value="voice-chris"]')).select_option("")
    voice.select_option("female");harmony.select_option("tension")
    form.get_by_role("button",name="Kurztest",exact=True).click()
    d=page.locator("dialog[open]").last;d.get_by_role("button",name="Kurztest erzeugen").click()
    page.wait_for_function("generations.length===3")
    req=page.evaluate("generations.at(-1)")
    assert "female lead vocal" in req["style"] and "resolves at phrase endings" in req["style"]
    assert not ui.errors,ui.errors
print("Packaged generator, male/female lead direction, personal voice priority, unchanged lyrics and short test passed.")
