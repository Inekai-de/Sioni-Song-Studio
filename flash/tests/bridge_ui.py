"""Exercise the unpacked web UI with the real Rust task handler and a disposable copy of the 0.1.37 tables."""
import os,pathlib,tempfile,subprocess,sqlite3,time,json,re
from playwright.sync_api import sync_playwright,expect
import browser
base=pathlib.Path(__file__).resolve().parents[1]
browser.init+=r"""
{
const api=window.__TAURI_INTERNALS__, prior=api.invoke, map=api.convertFileSrc, original=window.fetch.bind(window);
const known=new Set();
api.invoke=async (name,args={})=>{
 if(name==='save_folder'){
   const job=args.id?.startsWith('@sioni-production/')&&JSON.parse(args.id.slice(18)).action==='ace-flash-v1';
   if(job||known.has(args.name)){
     known.add(args.name);
     return window.submitFlash(args)
   }
 }
 return prior(name,args)
};
api.convertFileSrc=file=>{
 const id=file.match(/sioni-task-([a-f0-9-]+)\.json$/)?.[1];
 return known.has(id)?'rust-fixture:'+id:map(file)
};
window.fetch=async (url,opt)=>{
 if(String(url).includes('.sioni-library-revision'))return new Response('1');
 if(!String(url).startsWith('rust-fixture:'))return original(url,opt);
 const content=await window.readFlash(url.slice(13));
 return content?new Response(content):new Response('',{status:404})
};
}
"""
with tempfile.TemporaryDirectory(prefix='flash-bridge-')as tmp:
 root=pathlib.Path(tmp)
 command=['cargo','test','--locked','--manifest-path',str(base/'Cargo.toml'),'serve_browser_fixture','--','--ignored','--nocapture']
 proc=subprocess.Popen(command,env=dict(os.environ,SIONI_TEST_ROOT=str(root)))
 try:
  for i in range(450):
   if (root/'ready').is_file():break
   assert proc.poll() is None
   time.sleep(.1)
  assert (root/'ready').is_file()
  c=sqlite3.connect(root/'music.db')
  def submit(args):
   k=args['id'];name=args['name']
   assert re.fullmatch('[a-f0-9-]{36}',name)
   assert k in ['@sioni-task-cancel','@sioni-task-read'] or (k.startswith('@sioni-production/') and json.loads(k[18:])['action']=='ace-flash-v1')
   c.execute("INSERT INTO folders(id,name,created_at) VALUES(?,?,'2026') ON CONFLICT(id) DO UPDATE SET name=excluded.name",(k,name))
   c.commit()
   return {}
  def read(id):
   assert re.fullmatch('[a-f0-9-]{36}',id)
   path=root/('sioni-task-'+id+'.json')
   return path.read_text() if path.exists() else ''
  def setup(ctx):
   ctx.expose_function('submitFlash',submit)
   ctx.expose_function('readFlash',read)
  with sync_playwright()as pw:
   ctx,p=browser.open_session(pw,root/'profile',configure=setup)
   try:
    p.locator('#song-engine').select_option('ace-flash')
    card=p.locator('.flash-creator')
    expect(card.locator('.aktion')).to_contain_text('6,77 GB')
    assert c.execute("SELECT COUNT(*) FROM folders").fetchone()[0]==0
    # Deliberately hold the worker until cancellation is confirmed. No network download in this fixture.
    hold=root/'hold';hold.touch()
    card.locator('.aktion').click()
    card.locator('.flash-progress button').click()
    for _ in range(40):
     p.wait_for_timeout(60)
     if c.execute("SELECT count(*) FROM sioni_tasks WHERE cancelled=1").fetchone()[0]:break
    else: raise AssertionError("cancel command missing")
    hold.unlink()
    expect(card.get_by_text('Abgebrochen',exact=True)).to_be_visible(timeout=5000)
    assert c.execute("SELECT COUNT(*) FROM songs").fetchone()[0]==0
    assert c.execute("SELECT COUNT(*) FROM folders").fetchone()[0]==0
    assert not list(root.glob("*.part"))
    assert not browser.errors,browser.errors
    print("PASS: real Flash React form -> Rust task routing in 0.1.37 SQLite schema -> status -> cancel -> UI, no song or folder left",flush=True)
   finally:ctx.close()
  c.close()
 finally:
  (root/'stop').touch()
  assert proc.wait(timeout=12)==0
