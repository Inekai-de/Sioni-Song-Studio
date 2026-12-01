"""Exercise the normal Download button and verify the cover bytes delegated to native export."""
import base64,importlib.util,re,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
p=Path(__file__).parent
s=importlib.util.spec_from_file_location('fixture',p/'browser.py');ui=importlib.util.module_from_spec(s);s.loader.exec_module(ui)
ui.init+='''
const api=window.__TAURI_INTERNALS__,prev=api.invoke,prevUrl=api.convertFileSrc,origFetch=window.fetch.bind(window),result=new Map();window.exportCases=[];window.artwork={};
api.convertFileSrc=(path,...rest)=>String(path).includes('sioni-task-')?'test-export:'+String(path).split('sioni-task-').pop().split('.json')[0]:prevUrl(path,...rest);
window.fetch=(url,...rest)=>String(url).startsWith('test-export:')?Promise.resolve(new Response(JSON.stringify(result.get(String(url).split(':')[1])))):origFetch(url,...rest);
api.invoke=async(n,a={})=>{
 if(n==='plugin:dialog|save')return 'C:\\\\Test\\\\mein-song.mp3';
 if(n==='save_folder'&&a.id?.startsWith('@sioni-export-art/')){const v=JSON.parse(a.id.slice(18));(artwork[v.ticket]||=[])[v.part]=v.data;return {};}
 if(n==='save_folder'&&a.id?.startsWith('@sioni-production/')){const v=JSON.parse(a.id.slice(18));if(v.action==='mp3-export')exportCases.push(v);result.set(a.name,{state:'done',result:{saved:true}});return {};}
 if(n==='save_folder'&&a.id?.startsWith('@sioni'))return {};
 return prev(n,a);
};
'''
with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
 ctx,page=ui.open_session(pw,Path(tmp));page.locator('#library [data-id="song-0"] .song-title').click();
 for index,fmt in enumerate(['mp3-128','mp3','mp3-320']):
  page.locator('.song-inspector').get_by_role('button',name=re.compile('Download')).click();dlg=page.locator('dialog[open]');dlg.locator('select').select_option(fmt);dlg.get_by_role('button',name='SPEICHERN',exact=True).click();page.wait_for_function(f'exportCases.length==={index+1}',timeout=12000);
  case=page.evaluate('exportCases.at(-1)');assert case['format']==fmt and case['id']=='song-0' and case['destination'].endswith('.mp3');image=base64.b64decode(page.evaluate('artwork[exportCases.at(-1).ticket].join("")'));assert image[:8]==b'\x89PNG\r\n\x1a\n';print(fmt,len(image));expect(dlg).to_have_count(0)
 assert not ui.errors,ui.errors
