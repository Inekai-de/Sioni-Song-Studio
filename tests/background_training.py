"""Private integration fixture with real audio, GGUFs, native ACE and the desktop idle worker."""
import argparse, hashlib, json, os, shutil, sqlite3, subprocess, time, uuid
from pathlib import Path
src=Path(__file__).resolve().parents[1]
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('root','engine','worker','models','original','clip','analysis'):parser.add_argument(key,type=Path)
    p=parser.parse_args()
    root=p.root.resolve();root.mkdir(parents=True,exist_ok=False)
    songs=root/'Songs';nested=root/'Ordner'/'Rock';nested.mkdir(parents=True);songs.mkdir()
    original=songs/p.original.name;shutil.copyfile(p.original,original)
    file=nested/'Ausschnitt.wav';shutil.copyfile(p.clip,file);shutil.copyfile(file,nested.parent/'Kopie.wav')
    subprocess.run(['ffmpeg','-loglevel','error','-y','-ss','7','-t','8','-i',p.original,str(nested/'Zweiter Ausschnitt.flac')],check=True)
    data=file.read_bytes();sha=hashlib.sha256(data).hexdigest()
    lm='acestep-5Hz-lm-0.6B-Q8_0.gguf';synth='acestep-v15-xl-sft-Q8_0.gguf'
    db=sqlite3.connect(root/'music.db',timeout=5)
    db.executescript("""PRAGMA journal_mode=WAL;
    CREATE TABLE songs(id TEXT PRIMARY KEY,params TEXT,result_meta TEXT,lyrics TEXT,caption TEXT,file TEXT,status TEXT);
    CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT,created_at TEXT);
    CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);""")
    db.executescript((src/'native/music_learning.sql').read_text())
    for k,v in dict(songs_dir=str(songs),models_dir=str(p.models.resolve()),lm_model=lm,synthesis_model=synth).items():
        db.execute('INSERT INTO settings VALUES(?,?)',(k,json.dumps(v)))
    def song(id,params,meta=None,lyrics=None,caption='',file=None,status='done'):
        db.execute('INSERT INTO songs VALUES(?,?,?,?,?,?,?)',(id,json.dumps(params),json.dumps(meta or {}),lyrics,caption,file,status))
    song('source',{},dict(caption='Energetic melodic pop rock with driving drums and chorus',bpm=94),None,'',original.name)
    song('child',dict(analysis_source=dict(kind='library',song_id='source',name=original.name)))
    song('missing',dict(analysis_source=dict(kind='file',name='Alte unbekannte Vorlage.mp3')))
    db.commit()
    def submit(ticket,action):
        db.execute("INSERT INTO folders VALUES(?,?, 'test')",(action,ticket));db.commit()
    status_file=songs/'.sioni-training-status.json'
    def await_state(check,timeout=420):
        end=time.monotonic()+timeout;latest={}
        while time.monotonic()<end:
            if proc.poll() is not None:raise AssertionError(('worker exited',proc.returncode))
            if status_file.exists():
                latest=json.loads(status_file.read_text())
                if latest['phase']=='error':raise AssertionError(latest)
                if check(latest):return latest
            time.sleep(.15)
        raise AssertionError(('timeout',latest))
    def command(action,**fields):
        ticket=str(uuid.uuid4());submit(ticket,'@sioni-training/'+json.dumps({'action':action,**fields}));return ticket
    env={**os.environ,'OMP_NUM_THREADS':'3','OPENBLAS_NUM_THREADS':'1','SIONI_TRAIN_VERIFY':'1'}
    proc=subprocess.Popen([p.worker.resolve(),root,p.engine.resolve(),'CPU'],env=env)
    try:
        assert await_state(lambda s:s['phase']=='empty')['enabled']==False
        ticket=str(uuid.uuid4())
        for i,k in enumerate(range(0,len(data),192*1024)):
            submit(ticket,'@sioni-original/'+json.dumps(dict(part=i,hex=data[k:k+192*1024].hex())))
        report=dict(digest=sha,size=len(data),name=file.name,source=dict(kind='file',name=file.name),ticket=ticket,
                    values={**json.loads(p.analysis.read_text()),'_sioni_basis':'model'},lm=lm,synth=synth)
        submit(ticket,'@sioni-report/'+json.dumps(report))
        command('add',paths=[str(nested.parent),str(nested)])
        await_state(lambda s:s['phase'] in ('analyzing','training'))
        song('foreground',{},status='running');db.commit()
        await_state(lambda s:s['phase']=='foreground',8)
        db.execute("UPDATE songs SET status='done' WHERE id='foreground'");db.commit()
        command('pause');await_state(lambda s:s['phase']=='paused',8)
        command('resume')
        s=await_state(lambda s:s['phase']=='done' and s['trained']==3)
        assert s['errors']==0 and s['unique']==3 and s['history_found']==2 and s['history_missing']==1,s
        cache=sqlite3.connect(root/'Training/state.sqlite');rows=cache.execute('SELECT digest,data FROM analysis').fetchall()
        basis={r[0]:json.loads(r[1])['_sioni_origin'] for r in rows}
        assert set(basis.values())=={'original','original_and_metadata','cached'},basis
        assert (root/'Training/Originale'/sha).read_bytes()==data
        gain=root/'Training'/(lm+'.active');weights=gain.read_bytes()
        assert len(rows)==3 and cache.execute('SELECT COUNT(*) FROM trained').fetchone()==(3,)
        for action,value in [('apply',False),('apply',True)]:
            ticket=command(action,value=value);await_state(lambda s:ticket in s['receipts'] and s['apply']==value)
            assert (root/'Training/use-profile').exists()==value
        ticket=command('scan');await_state(lambda s:ticket in s['receipts'] and s['phase']=='done')
        assert gain.read_bytes()==weights and cache.execute('SELECT COUNT(*) FROM trained').fetchone()==(3,)
        print(json.dumps(dict(unique=s['unique'],trained=s['trained'],missing=s['history_missing'],fingerprints=basis,
            codes=[len(json.loads(row[1])['audio_codes'].split(',')) for row in rows],profile_bytes=len(weights)),indent=2),flush=True)
    finally:
        (root/'exit-test').touch()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.terminate();proc.wait()
if __name__=='__main__':main()
