"""Upgrade an existing WebView profile, including a previously collapsed pair and category assignments."""
import argparse, importlib.util, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
cli=argparse.ArgumentParser()
cli.add_argument("old",type=Path);cli.add_argument("new",type=Path);cli.add_argument("--chrome",required=True)
cli.add_argument("--grouped-profile",action="store_true",help="Start with the 0.1.9 interface and choose B as the primary take")
cli.add_argument("--lettered-profile",action="store_true",help="Start with the individual A/B row labels from 0.1.10")
args=cli.parse_args()
sys.argv=[sys.argv[0],str(args.old),"--chrome",args.chrome]
spec=importlib.util.spec_from_file_location("release_browser",Path(__file__).with_name("browser.py"))
browser=importlib.util.module_from_spec(spec);spec.loader.exec_module(browser)
with tempfile.TemporaryDirectory(prefix="sioni018-upgrade-") as profile,sync_playwright() as pw:
    ctx,page=browser.open_session(pw,Path(profile))
    select=page.locator('#library [data-id="song-0"] .genre-quick-select');select.focus();select.select_option("@new")
    dialog=page.locator(".genre-manager");dialog.locator('input:not([type=color])').fill("Dämmerung")
    dialog.locator('input[type=color]').fill("#376cb4")
    dialog.get_by_role("button",name="Speichern",exact=True).click()
    badge=page.locator('#library [data-id="song-0"] .genre-badge')
    expect(badge).to_contain_text("Dämmerung");previous=badge.get_attribute("data-category")
    if args.grouped_profile:
        page.evaluate("fixtureVariants()")
        group=page.locator(".work-group-head").first
        expect(group.locator(".work-fold")).to_be_visible()
        expect(page.locator('#library article[data-id="song-1"]')).to_have_count(0)
        group.locator(".work-fold").click()
        group.get_by_label("Hauptfassung",exact=True).select_option("song-1")
        expect(group.locator("article")).to_have_attribute("data-id","song-1")
        group.locator(".work-fold").click()
        expect(page.locator('#library article[data-id="song-0"]')).to_have_count(0)
    if args.lettered_profile:
        page.evaluate("fixtureVariants()")
        expect(page.locator('#library article[data-id="song-0"] .song-title')).to_have_text("Black Knight A")
        expect(page.locator('#library article[data-id="song-1"] .song-title')).to_have_text("Black Knight B")
    ctx.close()
    browser.args.ui=args.new
    ctx,page=browser.open_session(pw,Path(profile))
    badge=page.locator('#library [data-id="song-0"] .genre-badge')
    expect(badge).to_have_attribute("data-category",previous)
    expect(badge).to_have_css("background-color","rgb(55, 108, 180)")
    expect(page.locator(f'#music-category-filter option[value="{previous}"]')).to_have_text("Dämmerung (1)")
    if args.grouped_profile or args.lettered_profile:
        page.evaluate("fixtureVariants()")
        expect(page.locator('#library article[data-id="song-0"] .song-title')).to_have_text("Black Knight")
        expect(page.locator('#library article[data-id="song-1"] .song-title')).to_have_text("Black Knight")
        expect(page.locator(".work-fold,.work-group-head")).to_have_count(0)
        expect(badge).to_have_attribute("data-category",previous)
    page.get_by_role("button",name="Auswählen",exact=True).click()
    expect(page.get_by_role("button",name="A/B-Hörvergleich",exact=True)).to_be_disabled()
    ctx.close()
    assert not browser.errors,browser.errors
print("Category ID, color and assignment survived the upgrade.")
if args.grouped_profile: print("A pair collapsed in the actual 0.1.9 UI with B as its main take reopened as two separately playable tracks with the plain title.")
if args.lettered_profile: print("Two titles formerly labeled A/B in 0.1.10 now both show the original name while keeping separate IDs.")
