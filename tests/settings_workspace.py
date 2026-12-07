"""Exercise the packaged settings webview and its real SQLite-backed Rust update service."""
import argparse
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from playwright.sync_api import expect, sync_playwright

args_parser = argparse.ArgumentParser()
args_parser.add_argument('ui', type=Path)
args_parser.add_argument('worker', type=Path)
args_parser.add_argument('--chrome', required=True)
args_parser.add_argument('--capture', type=Path)
args = args_parser.parse_args()
sys.argv = [sys.argv[0], str(args.ui), '--chrome', args.chrome]
import browser as ui

ui.init = ui.init.replace('acestep-v15-sft-Q8_0.gguf','acestep-v15-xl-sft-Q8_0.gguf').replace('acestep-5Hz-lm-1.7B-Q8_0.gguf','acestep-5Hz-lm-4B-Q8_0.gguf')
ui.init += """
const ipc=window.__TAURI_INTERNALS__, call=ipc.invoke, load=window.fetch.bind(window);
const changed=JSON.parse(localStorage.getItem('qa-native-settings')||'{}');
window.fetch=(url,opts)=>String(url).includes('.sioni-update-status.json')
  ? readUpdate().then(value=>new Response(value,{status:value?200:404})) : load(url,opts);
ipc.invoke=async(n,a={})=>{
  if(n==='save_folder'&&a.id?.startsWith('@sioni-update/'))return studioAction(a.name,a.id);
  if(n==='save_folder'&&a.id==='@sioni-cover-preference'){window.lastCover=a.name;return {};}
  if(n==='get_settings')return {...await call(n,a),...changed};
  if(n==='save_settings'){Object.assign(changed,a.values);localStorage.setItem('qa-native-settings',JSON.stringify(changed));return {...await call('get_settings'),...changed};}
  if(n==='plugin:opener|open_url'){window.openedUrl=a.url;return;}
  return call(n,a);
};
"""
repo='https://github.com/Inekai-de/Sioni-Song-Studio'

def run(root):
    music=root/'songs';music.mkdir()
    status=music/'.sioni-update-status.json'
    dbfile=root/'music.db'
    with sqlite3.connect(dbfile) as db:
        db.executescript("""PRAGMA journal_mode=WAL; CREATE TABLE songs(id TEXT PRIMARY KEY,params TEXT,result_meta TEXT,lyrics TEXT,caption TEXT,file TEXT,status TEXT);
            CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);""")
        db.execute('INSERT INTO settings VALUES(?,?)',('songs_dir',json.dumps(str(music))))
    updates=root/'Updates';updates.mkdir()
    (updates/'preferences.json').write_text(json.dumps({'auto':False}))
    process=subprocess.Popen([args.worker.resolve(),root,root,'CPU'])
    def send(_src,identifier,intent):
        with sqlite3.connect(dbfile,timeout=4) as db:
            db.execute('INSERT INTO folders VALUES (?,?,?)',(intent,identifier,'test'))
        return {}
    def bind(ctx):
        ctx.expose_binding('readUpdate',lambda _:status.read_text() if status.is_file() else '')
        ctx.expose_binding('studioAction',send)
    try:
        with sync_playwright() as pw:
            ctx,p=ui.open_session(pw,root/'webview',bind)
            p.set_viewport_size({'width':1672,'height':941})
            nav=p.get_by_role('button',name='Einstellungen',exact=True)
            nav.click();panel=p.locator('#settingsWorkspace')
            expect(panel.get_by_role('tab')).to_have_count(7);expect(nav).to_have_attribute('aria-current','page')
            expect(panel.locator('.sw-config')).to_contain_text('XL SFT');expect(panel.locator('.sw-config')).to_contain_text('4B')
            expect(p.locator('#player')).to_be_visible();expect(p.locator('#library')).to_be_hidden()
            cover=panel.get_by_role('switch',name='Songcover erstellen')
            minutes=panel.locator('[name=timeout_minutes]');current=minutes.input_value()
            cover.check();minutes.fill('47');panel.locator('[name=cpu_iteration_behavior]').select_option('limit_30')
            p.get_by_role('button',name='Bibliothek',exact=True).click()
            leave=p.get_by_role('dialog');expect(leave).to_be_visible();leave.get_by_text('Weiter bearbeiten').click()
            expect(minutes).to_have_value('47');panel.get_by_role('button',name='Verwerfen',exact=True).click();expect(minutes).to_have_value(current);expect(cover).not_to_be_checked()
            cover.check();minutes.fill('48');panel.get_by_role('button',name='Änderungen speichern').click()
            expect(panel.get_by_text('Änderungen gespeichert.',exact=True)).to_be_visible()
            assert p.evaluate('window.lastCover!=="off" && !!localStorage.getItem("sioni-automatic-covers:v1")')
            if args.capture:
                args.capture.mkdir(parents=True,exist_ok=True);p.screenshot(path=str(args.capture/'settings-generation.png'))
            search=panel.get_by_role('combobox',name='Einstellungen suchen')
            search.fill('Export');result=panel.get_by_role('option').filter(has_text='Exportformat')
            if result.count():result.click()
            else:search.fill('Exportformat');search.press('Enter')
            expect(panel.locator('[name=export_format]')).to_be_focused()
            search.fill('Songcover');search.press('Enter');expect(cover).to_be_focused();expect(minutes).to_have_value('48')
            for key in ['general','playback','appearance','mcp']:
                panel.locator('#sw-tab-'+key).click();expect(panel.locator('#sw-panel')).to_be_visible()
            panel.locator('#sw-tab-general').click()
            language=panel.locator('[name=studio_language]')
            supported=language.locator('option').evaluate_all('options=>options.map(item=>item.value)')
            assert 'de' in supported and 'en' in supported,supported
            language.select_option('en');panel.get_by_role('button',name='Änderungen speichern').click()
            expect(panel.get_by_role('tab',name='About & updates')).to_be_visible()
            language.select_option('de');panel.get_by_role('button',name='Save changes').click()
            expect(panel.get_by_role('tab',name='Über & Updates')).to_be_visible()
            panel.get_by_role('tab',name='Über & Updates').click()
            automatic=panel.get_by_role('switch',name='Beim Start nach Updates suchen')
            expect(automatic).to_be_enabled(timeout=14000);expect(automatic).not_to_be_checked()
            panel.get_by_role('button',name='Nach Updates suchen',exact=True).click()
            expect(panel.locator('.sw-update h3')).to_contain_text('neuere lokale Version',timeout=40000)
            report=json.loads(status.read_text());release=report['release']
            assert release['url'].startswith(repo+'/releases/download/') and len(release['sha256'])==64
            expect(panel.locator('.sw-update')).to_contain_text('0.1.31')
            expect(panel.get_by_role('button',name='Update herunterladen',exact=True)).to_have_count(0)
            expect(panel.locator('.sw-notes li').first).to_be_visible()
            automatic.check();expect(automatic).to_be_checked(timeout=14000);expect(automatic).to_be_enabled(timeout=14000)
            assert json.loads((updates/'preferences.json').read_text())['auto']
            panel.get_by_role('button',name='Alle Versionshinweise').click();assert p.evaluate('window.openedUrl')==repo+'/releases'
            panel.get_by_role('button',name='Lizenzen & Mitwirkende').click();expect(panel.get_by_text('Music Generator Desktop',exact=False)).to_be_visible()
            panel.get_by_role('button',name='Lizenzen & Mitwirkende').click()
            if args.capture:p.screenshot(path=str(args.capture/'settings-updates.png'))
            for width in [1280,1024,800,640,420]:
                p.set_viewport_size({'width':width,'height':800})
                assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1'),width
                assert all(tab.is_visible() for tab in panel.get_by_role('tab').all())
            p.set_viewport_size({'width':1672,'height':941})
            p.keyboard.press('Alt+B');expect(panel).to_have_count(0)
            nav.click();expect(minutes).to_have_value('48');expect(cover).to_be_checked()
            minutes.fill('49');p.get_by_role('button',name='Modelltraining',exact=True).click()
            p.get_by_role('dialog').get_by_role('button',name='Verwerfen').click();expect(panel).to_have_count(0)
            nav.click();expect(minutes).to_have_value('48')
            panel.get_by_role('button',name='Modelle & Geräte öffnen').click()
            expect(p.locator('.sioni-model-library')).to_be_visible()
            assert not ui.errors,ui.errors
            with sqlite3.connect(dbfile) as db:assert db.execute("SELECT count(*) FROM folders WHERE id LIKE '@sioni-update/%'").fetchone()[0]==0
            ctx.close()
    finally:
        (root/'exit-test').touch()
        try:process.wait(timeout=7)
        except subprocess.TimeoutExpired:process.terminate();process.wait(timeout=5)

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:run(Path(tmp))
    print('Seven settings tabs, search, native draft, cover, discard, navigation guard, devices, responsive layouts, native GitHub check, published notes, no downgrade and saved startup option verified.')
