import {join} from './native-library.js';
export const repository='https://github.com/Inekai-de/Sioni-Song-Studio';
const busyPhases=['checking','verifying','downloading'];
function compare(a,b){
  const left=a.split('.').map(Number),right=b.split('.').map(Number);
  for(let i=0;i<3;i++){if(left[i]!==right[i])return left[i]-right[i];}
  return 0;
}
function highlights(body){
  const clean=s=>s.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1').replace(/[*_`]/g,'').trim();
  const result=[];
  for(const line of String(body||'').split(/\r?\n/)){
    if(!line.trim()||/^\s*(#|\||<!--)/.test(line)||/sha-?256/i.test(line))continue;
    const text=clean(line.replace(/^\s*[-*+]\s+/,''));
    const parts=text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/gu);
    if(parts?.length)result.push(clean(parts[0]));
    else if(text)result.push(text);
    if(result.length===3)break;
  }
  return result;
}
export function updatePanel(React,backend,Icon){
  return function Updates({w,t,locale,version,folder,openUrl}){
    const [status,show]=React.useState(null),[waiting,wait]=React.useState(false),[problem,fail]=React.useState(''),[licenses,setLicenses]=React.useState(false);
    const pending=React.useRef(null),refresh=React.useRef(()=>{});
    React.useEffect(()=>{
      let live=true,timer,controller; const url=folder&&window.__TAURI_INTERNALS__?.convertFileSrc(join(folder,'.sioni-update-status.json'));
      async function read(){
        clearTimeout(timer);controller?.abort();const mine=new AbortController();controller=mine;let active=false;
        try{
          if(!url)throw Error();
          const res=await fetch(url,{cache:'no-store',signal:mine.signal});
          if(!res.ok)throw Error();const data=await res.json();
          if(!live||mine.signal.aborted)return;
          if(data.current!==version)throw Error();
          active=busyPhases.includes(data.phase);show(data);
          const next=pending.current;
          if(next && (data.request===next.id || (next.cmd==='cancel'&&!active))){
            pending.current=null;wait(false);
          }
          fail('');
        }catch{if(live&&!mine.signal.aborted)fail(w.unavailable);}
        if(!live||mine.signal.aborted)return;
        if(pending.current && Date.now()-pending.current.at>35000){pending.current=null;wait(false);fail(w.unavailable);}
        timer=setTimeout(read,(active||pending.current)?450:3000);
      }
      refresh.current=read;void read();
      return()=>{live=false;clearTimeout(timer);controller?.abort();};
    },[folder,version,w.unavailable]);
    async function action(cmd){
      if(!status){refresh.current();return;}
      if(pending.current)return;
      const id=crypto.randomUUID();pending.current={cmd,id,at:Date.now()};wait(true);fail('');
      try{await backend.saveFolder(id,'@sioni-update/'+cmd);refresh.current();}
      catch(e){pending.current=null;wait(false);fail(String(e?.message||e));}
    }
    async function link(url){try{await openUrl(url);}catch(e){fail(String(e?.message||e));}}
    const r=status?.release,order=r?compare(r.version,version):0,phase=status?.phase,active=busyPhases.includes(phase);
    const headline=active?w[phase]:phase==='ready'?w.ready:phase==='launched'?w.launched:r?(order>0?w.available:order<0?w.ahead:w.current):w.initial;
    const errors={transport:w.network,network:w.network,integrity:w.integrity,asset:w.release,release:w.release,storage:w.storage,launch:w.launch,windows:w.launch};
    const message=problem||errors[status?.error]||'';
    const fmt=new Intl.NumberFormat(locale,{maximumFractionDigits:1}),mib=n=>fmt.format(n/1048576)+' MiB';
    const pendingAuto=waiting&&['auto-on','auto-off'].includes(pending.current?.cmd);
    const autoValue=pendingAuto?pending.current.cmd==='auto-on':!!status?.auto;
    const notes=highlights(r?.notes);
    return <div className="sw-about">
      <header className="sw-identity"><img src="/sioni.svg" alt=""/><div><h2>Sioni Song Studio</h2><p>{w.studio}</p><small>© 2026 Chris Dimperl · Sioni</small></div></header>
      <div className="sw-columns sw-update-columns">
        <section className="sw-card sw-update"><h3><Icon name="download"/><span aria-live="polite">{headline}</span></h3>
          <dl className="sw-info"><div><dt>{w.installed}</dt><dd>{version}</dd></div><div><dt>{w.published}</dt><dd>{r?.version||'—'}</dd></div><div><dt>{w.source}</dt><dd><button type="button" className="sw-link neutral" onClick={()=>link(repository)}><Icon name="github"/>Inekai-de/Sioni-Song-Studio</button></dd></div></dl>
          {phase==='downloading'&&<div className="sw-progress"><progress aria-label={w.downloading} max={r.size} value={status.done||0}/><small>{mib(status.done||0)} / {mib(r.size)}</small></div>}
          <div className="sw-actions">
            {order>0&&!active&&phase!=='launched'&&<><button className="sw-primary" disabled={waiting} onClick={()=>action(phase==='ready'?'install':'download')}><Icon name="download"/>{phase==='ready'?w.install:w.download}</button><small>{mib(r.size)}</small></>}
            {phase==='downloading'&&<button disabled={waiting} onClick={()=>action('cancel')}>{t('cancel')}</button>}
            <button disabled={active||waiting} data-setting="update-check" onClick={()=>action('check')}>{status?.checked?w.check:w.find}</button>
          </div>
          {message&&<p role="alert" className="sw-error">{message}</p>}
          <label className="sw-row sw-auto"><span><b>{w.auto}</b><small>{w.daily}</small></span><input data-setting="update-auto" type="checkbox" role="switch" aria-label={w.auto} checked={autoValue} disabled={!status||waiting||active} onChange={e=>action(e.target.checked?'auto-on':'auto-off')}/></label>
        </section>
        <section className="sw-card sw-notes"><h3>{r?w.notes+' '+r.version:w.allNotes}</h3>
          {notes.length?<ul>{notes.map((line,i)=><li key={i}><Icon name={['layers','chart','file'][i]}/><span>{line}</span></li>)}</ul>:<p>{w.none}</p>}
          <button className="sw-link" onClick={()=>link(repository+'/releases')}>{w.allNotes}<Icon name="external"/></button>
        </section>
      </div>
      <footer className="sw-links"><button className="sw-link" onClick={()=>link(repository)}><Icon name="github"/>{w.project}<Icon name="external"/></button><button className="sw-link" aria-expanded={licenses} onClick={()=>setLicenses(!licenses)}><Icon name="scale"/>{w.licenses}</button></footer>
      {licenses&&<section className="sw-card sw-licenses"><h3>{w.licenses}</h3><p>Music Generator Desktop · © 2026 ALPHATESTER · MIT</p><p>ACE-Step · acestep.cpp · GGML · Tauri · wavesurfer.js</p><button className="sw-link" onClick={()=>link(repository+'/blob/sioni/studio/THIRD_PARTY_NOTICES.md')}>THIRD_PARTY_NOTICES.md <Icon name="external"/></button><button className="sw-link" onClick={()=>link(repository+'/blob/sioni/LICENSE')}>LICENSE <Icon name="external"/></button></section>}
    </div>;
  };
}
