"""With AI analysis unavailable, derive time and pulse from WAV samples and keep them tied to the source file."""
from pathlib import Path
import tempfile,importlib.util
from playwright.sync_api import sync_playwright,expect
p=Path(__file__).parent
s=importlib.util.spec_from_file_location('fixture',p/'browser.py');ui=importlib.util.module_from_spec(s);s.loader.exec_module(ui)
ui.init+='''
const api=window.__TAURI_INTERNALS__,prev=api.invoke;api.invoke=(n,a)=>n==='analyze'?Promise.reject(Error('model_not_installed')):prev(n,a);
'''
with sync_playwright() as pw,tempfile.TemporaryDirectory() as d:
 ctx,page=ui.open_session(pw,Path(d));page.locator('#song-engine').select_option('stable-audio')
 page.evaluate('''()=>{const rate=11025,n=rate*10,buffer=new ArrayBuffer(44+n*2),v=new DataView(buffer);for(const [at,key]of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])for(let i=0;i<key.length;i++)v.setUint8(at+i,key.charCodeAt(i));v.setUint32(4,36+n*2,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,n*2,true);for(let i=0;i<n;i++){const beat=(i/rate)%0.5;v.setInt16(44+2*i,beat<.055?Math.round(25000*Math.sin(i/rate*9000)*Math.exp(-beat*55)):0,true);}const tr=new DataTransfer();tr.items.add(new File([buffer],'Video Puls.wav',{type:'audio/wav'}));document.querySelector('#dropzone').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:tr}));}''')
 form=page.locator('.stable-creator');expect(form.get_by_label('Musikbeschreibung')).to_have_value(__import__('re').compile(r'12[01] BPM'),timeout=10000);page.wait_for_function("Math.abs(JSON.parse(localStorage.getItem('sioni-stable-instrumental-v1')||'{}').reference_duration-10)<0.001");expect(form.locator('.sioni-duration')).not_to_contain_text('0:10');expect(form).to_contain_text('Video Puls.wav');assert not ui.errors,ui.errors
print('Actual WAV decode, measured ten seconds and 120 BPM with the AI analyser unavailable; a new arrangement gets its own length and retains the original filename.')
