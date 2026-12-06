"""Check the real paused training service, model-specific profiles and their sizes in the release UI."""
import argparse
import json
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('ui', type=Path)
parser.add_argument('--worker', type=Path, required=True)
parser.add_argument('--chrome', required=True)
parser.add_argument('--capture', type=Path)
args = parser.parse_args()
sys.argv = [sys.argv[0], str(args.ui), '--chrome', args.chrome]
import browser as ui

language = 'acestep-5Hz-lm-4B-Q8_0.gguf'
xl = 'acestep-v15-xl-sft-Q8_0.gguf'
standard = 'acestep-v15-sft-Q8_0.gguf'
turbo = 'acestep-v15-turbo-Q8_0.gguf'
here = Path(__file__).resolve().parent
ui.init = ui.init.replace('synthesis: "acestep-v15-sft-Q8_0.gguf", language: "acestep-5Hz-lm-1.7B-Q8_0.gguf"',
                          f'synthesis: "{xl}", language: "{language}"')
ui.init += """
const baseFetch = window.fetch.bind(window);
window.fetch = async (url, opts) => String(url).includes('.sioni-training-status.json')
 ? new Response(await readTrainingStatus(), {headers:{'Content-Type':'application/json'}}) : baseFetch(url, opts);
"""

def checkpoint(steps):
    width = 2560
    return struct.pack('<4sIQQ', b'SMA1', width, 12345, steps) + struct.pack('<f', 1) * width + bytes(8 * width)

def select(db, model):
    db.execute('INSERT OR REPLACE INTO settings VALUES (?,?)', ('synthesis_model', json.dumps(model)))
    db.commit()

def wait_for(status, predicate):
    deadline = time.monotonic() + 10
    last = None
    while time.monotonic() < deadline:
        if status.is_file():
            last = json.loads(status.read_text())
            if predicate(last):
                return last
        time.sleep(.12)
    raise AssertionError(last)

def assert_stat(item, path):
    assert item == {'state':'present', 'path':str(path), 'bytes':path.stat().st_size}, (item, path)

def display_bytes(size):
    return f'{size:,}'.replace(',', '.') + ' Byte'

def run(root):
    songs, training, originals = [root / name for name in ('Songs', 'Training', 'Meine Musik')]
    for folder in (songs, training, originals):
        folder.mkdir()
    main = sqlite3.connect(root / 'music.db')
    main.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE songs(id TEXT PRIMARY KEY,params TEXT,result_meta TEXT,lyrics TEXT,caption TEXT,file TEXT,status TEXT);
        CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);
        CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);
    """)
    main.executescript((here.parent / 'native/music_learning.sql').read_text())
    for key, value in [('songs_dir', str(songs)), ('lm_model', language)]:
        main.execute('INSERT INTO settings VALUES(?,?)', (key, json.dumps(value)))
    main.execute('UPDATE sioni_learning_options SET running=0,apply=1')
    main.execute('INSERT INTO sioni_learning_roots VALUES(?)', (str(originals),))
    select(main, xl)
    database = training / 'state.sqlite'
    journal = training / 'state.sqlite-wal'
    active = training / f'{language}.active'
    gate = training / 'use-profile'
    cache = sqlite3.connect(database)
    cache.executescript('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE weights(profile TEXT PRIMARY KEY,data BLOB);')
    for model, steps in [(xl, 24), (standard, 12)]:
        cache.execute('INSERT INTO weights VALUES(?,?)', (f'{language}|{model}', checkpoint(steps)))
    cache.commit()
    status = songs / '.sioni-training-status.json'
    status.write_text(json.dumps(dict(phase='paused', model=language, synthesis=xl, folders=[str(originals)],
                                      history=True, inventory_ready=True, processed=4, unique=9)))
    proc = subprocess.Popen([args.worker.resolve(), root, root, 'CPU'])
    try:
        state = wait_for(status, lambda s: s.get('profile_bound') and s.get('synthesis') == xl)
        assert state['phase'] == 'paused' and state['processed'] == 4 and state['unique'] == 9
        assert active.read_bytes() == checkpoint(24) and state['profile_available'] and gate.is_file()
        assert_stat(state['storage']['profile'], active)
        assert_stat(state['storage']['database'], database)
        assert_stat(state['storage']['journal'], journal)
        with sync_playwright() as pw:
            def config(ctx):
                ctx.expose_binding('readTrainingStatus', lambda _source: status.read_text())
                ctx.grant_permissions(['clipboard-read','clipboard-write'], origin='http://localhost:18473')
            ctx, page = ui.open_session(pw, root / 'WebView', config)
            try:
                nav = page.locator('.studio-nav-main')
                tab = nav.get_by_role('button', name='Modelltraining', exact=True)
                tab.click()
                expect(tab).to_have_attribute('aria-current','page')
                panel = page.locator('.sioni-training')
                locations = panel.locator('.training-location')
                profile = locations.first
                expect(profile.locator('code')).to_have_text(str(active))
                expect(profile).to_contain_text(display_bytes(active.stat().st_size))
                expect(panel.locator('.training-model-grid')).to_contain_text('ACE-Step LM 4B')
                expect(panel.locator('.training-model-grid')).to_contain_text('XL SFT')
                expect(panel.locator('.training-model-grid')).to_contain_text('während der Trainingspause')
                expect(panel.get_by_role('status')).to_contain_text('4 von 9 Titeln')
                profile.get_by_role('button',name='Pfad kopieren').click()
                expect(profile.get_by_role('button',name='Kopiert')).to_be_visible()
                assert page.evaluate('navigator.clipboard.readText()') == str(active)
                panel.locator('.training-files summary').click()
                expect(locations.nth(1).locator('code')).to_have_text(str(database))
                expect(locations.nth(1)).to_contain_text(display_bytes(database.stat().st_size))
                expect(panel.get_by_text('Zusätzliches SQLite-Schreibjournal',exact=False)).to_contain_text(display_bytes(journal.stat().st_size))
                locations.nth(1).get_by_role('button',name='Pfad kopieren').click()
                assert page.evaluate('navigator.clipboard.readText()') == str(database)
                if args.capture:
                    page.set_viewport_size({'width':1600, 'height':900})
                    page.screenshot(path=args.capture)
                nav.get_by_role('button', name='Musikgenerator', exact=True).click()
                page.locator('#song-engine').select_option('stable-audio')
                tab.click()
                expect(panel.locator('.training-model-grid')).to_contain_text('Stable Audio')
                expect(panel.locator('.training-model-grid')).to_contain_text('ohne das ACE-Lernprofil')
                select(main, standard)
                state = wait_for(status, lambda s: s.get('profile_bound') and s.get('synthesis') == standard)
                assert active.read_bytes() == checkpoint(12)
                assert state['phase'] == 'paused' and state['unique'] == 0 and not state.get('processed')
                assert_stat(state['storage']['profile'], active)
                select(main, turbo)
                state = wait_for(status, lambda s: s.get('profile_bound') and s.get('synthesis') == turbo)
                assert not active.exists() and not state['profile_available']
                assert state['storage']['profile'] == {'state':'missing','path':str(active)}
                expect(profile).to_contain_text('Noch nicht angelegt',timeout=7000)
                expect(profile.locator('code')).to_have_text(str(active))
                select(main, xl)
                state = wait_for(status, lambda s: s.get('profile_bound') and s.get('synthesis') == xl)
                assert active.read_bytes() == checkpoint(24)
                assert cache.execute('SELECT count(*) FROM weights').fetchone() == (2,)
                assert_stat(state['storage']['profile'],active)
                expect(profile).to_contain_text(display_bytes(active.stat().st_size),timeout=7000)
                main.execute('UPDATE sioni_learning_options SET apply=0'); main.commit()
                wait_for(status, lambda s: s.get('apply') is False)
                assert not gate.exists() and active.read_bytes() == checkpoint(24)
                assert not ui.errors, ui.errors
            finally:
                ctx.close()
        print('Real worker + rendered UI: paused XL/4B profile and database sizes, WAL, both clipboard paths, Stable Audio scope, missing file, and three model pairs passed.')
    finally:
        (root / 'exit-test').touch()
        try:
            proc.wait(timeout=10)
        finally:
            if proc.poll() is None:
                proc.kill(); proc.wait()
            main.close(); cache.close()
        assert proc.returncode == 0

with tempfile.TemporaryDirectory() as temp:
    run(Path(temp).resolve())
