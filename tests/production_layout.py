"""Geometry and interaction checks for the production panels served by the Windows core."""
from playwright.sync_api import expect


def stem_fixture():
    roles = ['drums', 'bass', 'other', 'vocals']
    artifact = {'file': 'model.safetensors', 'sha256': 'f'*64, 'bytes': 1024}
    pin = {'model': 'htdemucs', 'repository': 'test/demucs', 'revision': '1'*40}
    profile = {'id': 'htdemucs', 'name': 'HTDemucs', 'author': 'Meta', 'repository': pin['repository'], 'revision': pin['revision'], 'roles': roles,
               'active': {**pin, 'artifact': artifact}, 'installed': [], 'status': 'ready', 'artifact': artifact, 'configuration': artifact, 'downloaded': 1024}
    source = {'id': 'qa-source', 'song_id': 'song-0', 'name': 'Black Knight', 'hash': 'b'*64, 'audio': {'rate': 44100, 'frames': 44100, 'channels': 2, 'peaks': []}}
    project = {'rate': 44100, 'channels': 2, 'frames': 44100, 'source_start_frame': 0, 'source_frames': 44100,
               'roles': roles, 'engine': 'Demucs', 'engine_version': '4', 'backend': 'cpu', 'original_peak': .5, 'track_peaks': [.3]*4}
    job = {'id': 'qa-stems', 'status': 'done', 'phase': 'done', 'created_at': '2026-01-01', 'finished_at': '2026-01-01', 'source': source, 'project': project,
           'request': {'source_id': source['id'], 'pin': pin, 'start': 0, 'name': 'Black Knight', 'quality': 'standard', 'overlap': .25, 'outputs': roles, 'preview': False}}
    return {'stem_models': {'models': [profile], 'engine_ready': True, 'platform_supported': True}, 'stem_song_source': source, 'stem_job': job,
            'stem_jobs': [job], 'stem_mixes': [], 'stem_exports': [], 'stem_track_generation_jobs': [], 'list_folders': {'folders': []}, 'stem_preflight': {'frames': 44100, 'bytes': 100000, 'seconds': 1}}


def fits(body):
    assert body.evaluate('b => b.scrollWidth <= document.documentElement.clientWidth + 1'), 'Content extends past the window'


def generator(frame, page, select_model=True):
    form = frame.locator('#genForm')
    expect(form).to_be_visible()
    field = form.locator('.duration-override')
    switch = field.get_by_role('switch')
    expect(switch).to_be_visible()
    for width, height in [(1600, 900), (1024, 768), (550, 690)]:
        page.set_viewport_size({'width':width, 'height':height})
        assert 32 <= switch.bounding_box()['width'] <= 44
        assert field.locator('.ui-switch-label').bounding_box()['height'] < 49
        assert form.locator('.slider:has([name=bpm])').bounding_box()['width'] > 220
        fits(frame.locator('body'))
    switch.check();switch.uncheck()
    length = form.locator('.sioni-duration-heading select');length.select_option('fixed')
    duration = form.locator('.sioni-panel-duration input[type=range]')
    before = int(duration.input_value());duration.focus();duration.press('ArrowRight');assert int(duration.input_value()) == before+1
    length.select_option('auto');expect(duration).to_have_count(0)
    form.locator('.lyrics-settings > summary').click();expect(form.locator('.lyrics-settings')).to_have_attribute('open','')
    if select_model:
        frame.get_by_role('button',name='Modelle wählen').click();expect(frame.locator('[data-view=models]')).to_be_visible()
        frame.locator('button.back').click();expect(form).to_be_visible()
    page.set_viewport_size({'width':1600,'height':900})


def mixer(frame, page, tracks):
    bank = frame.locator('.mixer-bank');channel = bank.locator(':scope > .mixer-channel').first;master = frame.locator('.mixer-master')
    expect(bank.locator(':scope > .mixer-channel')).to_have_count(tracks)
    for width, height in [(1920,1080), (1024,768), (550,690)]:
        page.set_viewport_size({'width':width,'height':height});fits(frame.locator('body'))
        source, output = channel.bounding_box(), master.bounding_box()
        if width == 550:
            assert output['y'] >= source['y']+source['height']-1
        elif tracks == 1:
            assert 0 <= output['x']-source['x']-source['width'] <= 22
        else:
            assert bank.evaluate('el=>el.scrollWidth>el.clientWidth')
            previous = output['x'];bank.evaluate('el=>el.scrollLeft=el.scrollWidth');assert abs(master.bounding_box()['x']-previous) <= 1
    assert float(channel.locator('.mixer-control-caption').first.evaluate('el=>parseFloat(getComputedStyle(el).fontSize)')) >= 11
    assert channel.locator('.mixer-dial').first.bounding_box()['width'] >= 28
    assert master.evaluate('el=>getComputedStyle(el).borderTopStyle') == 'solid'
    page.set_viewport_size({'width':1600,'height':900});bank.evaluate('el=>el.scrollLeft=0')
    mono = master.get_by_role('button',name='MONO');mono.click();expect(mono).to_have_attribute('aria-pressed','true');mono.click()
    if tracks == 1:
        mute = channel.get_by_role('button',name='Original · MUTE');mute.click();expect(mute).to_have_attribute('aria-pressed','true');mute.click()
    else:
        dial = master.get_by_role('slider',name='MASTER · Ratio');old=dial.get_attribute('aria-valuenow');dial.press('ArrowRight');assert dial.get_attribute('aria-valuenow') != old;dial.press('ArrowLeft')


def guide(ctx, main):
    page=ctx.new_page();page.goto('http://localhost:18473/help.html');expect(page.locator('.guide-reading')).to_be_visible()
    chapters=page.locator('.guide-index nav button')
    assert chapters.count() >= 8
    for button in chapters.all():
        title=button.inner_text();button.click();expect(page.locator('.guide-reading h2').first).to_have_text(title);expect(button).to_have_attribute('aria-current','page')
    for width,height in [(1600,900),(1024,768),(480,680)]:
        page.set_viewport_size({'width':width,'height':height})
        button=page.get_by_role('button',name='Songs erstellen und verwalten');button.click()
        expect(button).to_have_attribute('aria-current','page')
        assert button.evaluate('e=>getComputedStyle(e).backgroundColor') == 'rgb(38, 60, 80)'
        fits(page.locator('body'))
        reading=page.locator('.guide-reading');top=page.locator('.guide-header').bounding_box()['y']
        reading.evaluate('e=>e.scrollTop=e.scrollHeight');assert page.locator('.guide-header').bounding_box()['y'] == top
        search=page.get_by_role('searchbox');search.fill('Zeitmarken');expect(page.locator('.guide-result')).to_be_visible();search.fill('')
    page.close()
    main.get_by_role('button',name='Hilfe',exact=True).click()
    modal=main.get_by_role('dialog').filter(has=main.locator('.studio-guide'))
    expect(modal).to_be_visible();button=modal.get_by_role('button',name='Songs erstellen und verwalten');button.click()
    assert button.evaluate('e=>getComputedStyle(e).backgroundColor') == 'rgb(38, 60, 80)'
    modal.get_by_role('button',name='Schließen').click();expect(modal).to_have_count(0)
