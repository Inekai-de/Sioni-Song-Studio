import {translator} from './words.js';
import {store,read,save} from './transport.js';
const profiles=['q8','f16'], names={q8:'Q8',f16:'F16'}, sizes={q8:6772986560,f16:10301629120};
const fmt=v=>Math.floor(v/60)+':'+String(Math.floor(v%60)).padStart(2,'0');
const bytes=(v,l)=>new Intl.NumberFormat(l||'de',{maximumFractionDigits:2}).format(v/1e9)+' GB';
const langs=['de','en','es','fr','it','pt','nl','pl','sv','tr','ru','ja','zh','ko','ar','hi'];
const logoUrl='https://acemusic.ai';
const licenseUrl='https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/blob/64e7b49ec800af688b0c7d7670d9274eb51fd8ec/LICENSE';
const installLabel=m=>m?.partial>0?(m.partial===m.total?'apply':'resume'):'download';
const draftKey='sioni-flash-form-v1';
const initial={caption:'',title:'',lyrics:'',instrumental:true,language:'auto',voice:'auto',seed:'',seconds:180,automatic:true,steps:15,score:false};
function length(o){
 if(!o.automatic)return Number(o.seconds);
 const lines=o.instrumental?[]:o.lyrics.split(/\n/).map(x=>x.trim()).filter(x=>x&&!/^\[.*\]$/.test(x));
 const words=lines.join(' ').match(/[\p{Letter}\p{Number}']+/gu)?.length||0;
 const estimate=lines.length?Math.max(lines.length*5.2,words/1.65)+36:180;
 return Math.min(600, Math.max(o.reference||0,180,15*Math.ceil(estimate/15)));
}
export function create(React,backend,openUrl){
 const api=store(React,backend);
 function Suggest({song,setText,input,locale}){
  const t=translator(locale),view=React.useSyncExternalStore(api.subscribe,api.snapshot);
  const [pending,mark]=React.useState(false);
  const request=async()=>{
   if(pending||view.active)return;
   const field=input.current, before=field?.value;
   mark(true);
   const v=await api.invoke('suggest_title',song.params.model_selection?.synthesis==='f16'?'f16':'q8',song.id);
   mark(false);
   if(v?.suggestion&&input.current===field&&field?.isConnected&&field.value===before){
    setText(v.suggestion);
    requestAnimationFrame(()=>{if(field.isConnected){field.focus();field.select()}});
   }
  };
  return <button type="button" className="sek flash-suggest" disabled={!!view.active} title={t('suggest')}
    onMouseDown={e=>e.preventDefault()} onClick={request}>{t(pending?'naming':'suggest')}</button>
 }
 let lastReport=null,lastReuse=null;
 function Link({license=false,label}){
  const href=license?licenseUrl:logoUrl;
  return <a className="flash-link" href={href} target="_blank" rel="noopener noreferrer" onClick={e=>{e.preventDefault();openUrl(href).catch(()=>navigator.clipboard?.writeText(href))}}>{label||'ACE Music'}</a>
 }
 function Progress({view,t,locale}){
  const {active,reply:r,error}=view;
  if(error)return <div role="alert" className="flash-note err">{t(error)} <button type="button" className="sek" onClick={api.refresh}>{t('refresh')}</button></div>;
  if(!active)return r?.state==='cancelled'?<p className="small" role="status">{t('cancelled')}</p>:null;
  const n=r?.bytes??r?.frames??0, max=r?.total||0;
  const ratio=max>0?Math.min(n/max,1):null;
  const detail=max?(r.frames!=null?fmt(n/25)+' / '+fmt(max/25):bytes(n,locale)+' / '+bytes(max,locale)):r?.tokens?r.tokens+' Tokens':'';
  const audio=r?.preview&&window.__TAURI_INTERNALS__.convertFileSrc(r.preview);
  return <div className="flash-progress" data-stage={r?.state}>
   <div role="status"><div className="flash-row"><strong>{t(active.stopping?'stopping':r?.state||'start')}</strong><span>{r?.lm?r.lm.replace('acestep-5Hz-lm-','ACE LM ').split('-Q')[0].replace('.gguf',''):names[active.profile]} {r?.elapsed!=null?' · '+fmt(r.elapsed):''}</span></div>
    <progress aria-label={t(r?.state)} max={1} value={ratio==null?undefined:ratio}/>
    <div className="flash-row small"><span>{detail}{r?.speed?' · '+(r.speed/1e6).toFixed(1)+' MB/s':''}</span><b>{ratio!=null?Math.floor(ratio*100)+' %':''}</b></div></div>
   {audio&&<label className="field">{t('preview')}<audio controls preload="none" src={audio}/></label>}
   {active.op!=='status'&&<button type="button" className="sek" disabled={active.stopping} onClick={api.cancel}>{t('cancel')}</button>}
  </div>
 }
 function Models({locale,search='',vendor,selected,open,busy}){
  const view=api.useStore(),t=translator(locale);
  const [del,ask]=React.useState(null);
  const list=profiles.filter(k=>('ACE Music V1 Flash GGUF Vulkan '+names[k]+' '+(view.models?.[k]?.file||'')).toLowerCase().includes(search.trim().toLowerCase()));
  if((vendor&&vendor!=='ACE Music')||!list.length)return null;
  const blocked=!!view.active||busy;
  return <section className="model-shelf flash-shelf"><h3>ACE Music V1 Flash <small>Vulkan · GGUF</small></h3>
   {list.map(k=>{const m=view.models?.[k],ready=m?.installed;
    return <article className="managed-model" key={k}>
     <div><strong>ACE Music V1 Flash · {names[k]}</strong>{selected&&k===view.profile&&<span className="flash-selection">{t('selected')}</span>}
      <p className="small">{bytes(sizes[k],locale)} · {m?(ready?t('installed'):m.exists?t('invalid'):m.partial?bytes(m.partial,locale)+' '+t('received'):t('available')):'…'}</p>
      {m&&<small className="flash-path">{view.dir}{String(view.dir).endsWith('\\')?'':'\\'}{m.file}</small>}
     </div>
     <div className="model-buttons">
      {del===k?<><span>{t('confirm')}</span><button type="button" className="sek" disabled={blocked} onClick={()=>{ask(null);api.invoke('remove',k,m.file)}}>{t('remove')}</button>
      <button type="button" className="sek" onClick={()=>ask(null)}>{t('cancel')}</button></>:<>
      {ready?<button type="button" className="sek" disabled={blocked} onClick={()=>{api.choose(k);open()}}>{t('use')}</button>:!m?.exists&&<button type="button" className="sek" disabled={!m||blocked} onClick={()=>api.invoke('install',k)}>{t(installLabel(m))}</button>}
      {(m?.exists||m?.partial>0)&&<button type="button" className="sek" disabled={blocked} onClick={()=>ask(k)}>{t('remove')}</button>}
      </>}
     </div>
    </article>
   })}
   <Progress view={view} t={t} locale={locale}/>
   <div className="flash-row small"><Link license label={t('license')}/>{!view.error&&<button type="button" className="sek" onClick={api.refresh} disabled={blocked}>{t('refresh')}</button>}</div>
  </section>
 }
 function Creator({locale,blocked,folder,reuse,analysis,library,models}){
  const view=api.useStore(),t=translator(locale);
  const {active,profile,result}=view;
  const [o,set]=React.useState(()=>({...initial,...read(draftKey,{})}));
  const resultRef=React.useRef(null);
  React.useEffect(()=>{if(result&&!active)resultRef.current?.scrollIntoView({block:"nearest"})},[result,active]);
  const change=part=>set(x=>({...x,...part}));
  React.useEffect(()=>{const timer=setTimeout(()=>save(draftKey,o),240);return()=>{clearTimeout(timer);save(draftKey,o)}},[o]);
  React.useEffect(()=>{
   const s=reuse?.song,p=s?.params;
   if(!s||p?.song_engine!=='ace-flash'||lastReuse===reuse.revision)return;
   lastReuse=reuse.revision;lastReport=analysis;
   if(profiles.includes(p.model_selection?.synthesis))api.choose(p.model_selection.synthesis);
   set({...initial,caption:s.caption||'',title:s.title||'',lyrics:s.lyrics||'',instrumental:!!p.instrumental,language:p.vocal_language||'auto',voice:p.voice_gender||'auto',seed:String(s.seed??''),seconds:p.duration||180,automatic:false,score:!!p.generate_score,steps:p.inference_steps||15,analysis:p.analysis_source});
  },[reuse]);
  React.useEffect(()=>{
   if(!analysis?.values||analysis===lastReport)return;
   lastReport=analysis;
   const v=analysis.values,caption=v.caption||v.prompt||v.description;
   if(caption)change({caption,analysis:analysis.source||null,reference:!analysis.microphone&&v.duration?Math.min(600,Math.round(v.duration)):0});
  },[analysis]);
  const m=view.models?.[profile], busy=!!active||!!blocked;
  const seconds=length(o),used=[...o.caption].length+(o.instrumental?0:[...o.lyrics].length);
  const autoLyrics=!o.instrumental&&!o.lyrics.trim();
  const noLM=autoLyrics&&view.lm===null;
  const disabled=busy||!o.caption.trim()||noLM||used>4050||!m?.installed;
  const languageNames=React.useMemo(()=>new Intl.DisplayNames([locale||'de'],{type:'language'}),[locale]);
  const run=async(preview=false)=>{
   if(disabled||preview&&!autoLyrics)return;
   const seed=o.seed===''?crypto.getRandomValues(new Uint32Array(1))[0]:Number(o.seed);
   const opts={...o,caption:o.caption.trim(),title:o.title.trim(),lyrics:o.instrumental?'':o.lyrics.trim(),autoLyrics,titleLocale:locale,voice:o.instrumental?'auto':o.voice,language:o.instrumental?'auto':o.language,folder:folder||null,seconds,seed};
   const v=await api.invoke(preview?'lyrics':'generate',profile,opts);
   if(v?.draft) set(x=>x.lyrics.trim()||x.caption!==o.caption?x:{...x,lyrics:v.draft});
  };
  const generate=e=>{e.preventDefault();run()};
  return <form className="stable-creator generation-fields flash-creator" onSubmit={generate}>
   <div className="flash-row flash-brand"><span><Link/> V1 Flash</span><span className="small">Vulkan · 48 kHz · Stereo</span></div>
   <div className="flash-row flash-grid">
    <label className="field"><span className="lbl">{t('model')}</span><select id="flash-model" disabled={!!active} value={profile} onChange={e=>api.choose(e.target.value)}>
     {profiles.map(k=><option key={k} value={k}>{names[k]} · {bytes(sizes[k],locale)} {view.models?.[k]?.installed?'✓':''}</option>)}
    </select></label>
    <div className="flash-mode" role="group" aria-label="ACE Music">{[true,false].map(flag=><button type="button" key={String(flag)} aria-pressed={o.instrumental===flag} onClick={()=>change({instrumental:flag})}>{t(flag?'instrumental':'vocals')}</button>)}</div>
   </div>
   {m&&!m.installed&&!active&&<div className="flash-row small"><Link license label={t('license')}/><button className="sek" type="button" onClick={models}>{t('model')} · {names[profile]}</button></div>}
   {active&&active.op!=='suggest_title'&&<Progress view={view} t={t} locale={locale}/>}
   <label className="field"><span className="lbl">{t('caption')}</span>
    <textarea id="flash-caption" readOnly={active?.op==='lyrics'||active?.op==='generate'&&autoLyrics} rows={4} value={o.caption} placeholder={t('placeholder')} onChange={e=>change({caption:e.target.value})}/></label>
   {o.analysis&&<div className="flash-row small"><span>{o.analysis.title||o.analysis.name}</span><button type="button" className="sek" onClick={()=>change({analysis:null,reference:0})}>{t('detach')}</button></div>}
   {!o.instrumental&&<>
    <div className="flash-voices">
     <label className="field"><span className="lbl">{t('language')}</span><select id="flash-lang" value={o.language} onChange={e=>change({language:e.target.value})}><option value="auto">{t('auto')}</option>{langs.map(l=><option value={l} key={l}>{languageNames.of(l)}</option>)}</select></label>
     <label className="field" title={t('influence')}><span className="lbl">{t('voice')}</span>
      <select id="flash-voice" value={o.voice} onChange={e=>change({voice:e.target.value})}>
       {['auto','male','female'].map(v=><option key={v} value={v}>{t(v)}</option>)}
      </select>
     </label>
    </div>
    <div className="field">
     <div className="flash-row flash-text-controls">
      <label className="lbl" htmlFor="flash-lyrics">{t('lyrics')}{autoLyrics?' · '+t('auto'):''}</label>
      {autoLyrics&&!noLM&&<button type="button" className="sek" disabled={disabled} id="flash-draft" onClick={()=>run(true)}>{t('draft')}</button>}
     </div>
     <textarea id="flash-lyrics" rows={autoLyrics?3:6} placeholder={t('autoLyrics')} readOnly={active?.op==='lyrics'||active?.op==='generate'&&autoLyrics} value={o.lyrics} onChange={e=>change({lyrics:e.target.value})}/>
     {noLM&&<div className="small">{t('noLM')}</div>}
    </div>
   </>}
   <label className="field"><span className="lbl">{t('title')}</span><input id="flash-title" type="text" maxLength={150} value={o.title} placeholder={t('autoTitle')} onChange={e=>change({title:e.target.value})}/></label>
   {used>4050&&<div className="flash-note err" role="alert">{t('limit')}</div>}
   <div>
    <div className="flash-row"><label htmlFor="flash-seconds" className="lbl">{t('length')} · <strong>{fmt(seconds)}</strong></label>
     <label className="flash-check"><input id="flash-auto" type="checkbox" checked={o.automatic} onChange={e=>change({automatic:e.target.checked,seconds})}/>{t('auto')}</label></div>
    {!o.automatic&&<input id="flash-seconds" aria-label={t('length')} type="range" min="5" max="600" step="1" value={o.seconds} onChange={e=>change({seconds:Number(e.target.value)})}/>}
    <div className="flash-row small"><span>{t('early')}</span><span className={used>4050?'err':''}>{used} / 4050</span></div>
   </div>
   <details className="flash-extra"><summary>{t('extra')}</summary>
    <div className="flash-row flash-grid"><label className="field"><span className="lbl">Seed</span><input type="number" value={o.seed} min="0" max="4294967295" step="1" placeholder={t('random')} onChange={e=>change({seed:e.target.value})}/></label>
    <label className="field"><span className="lbl">{t('steps')}</span><select value={o.steps} onChange={e=>change({steps:Number(e.target.value)})}>{[8,12,15,20,25,30].map(x=><option key={x}>{x}</option>)}</select></label></div>
    <label className="flash-check"><input id="flash-score" type="checkbox" checked={o.score} onChange={e=>change({score:e.target.checked})}/>{t('score')}</label>
    <div className="small">{t('scoreHint')}</div>
   </details>
   {!active&&<Progress view={view} t={t} locale={locale}/>}
   {!active&&result&&<div ref={resultRef} role="status" className="flash-result"><strong>{result.title}</strong><div className="small">{t('saved')} · {fmt(Math.round(result.duration||0))} · {result.file}</div>
    {result.duration+2<result.requested&&<div className="small">{t('short')}</div>}
    {result.abc&&<details><summary>ABC</summary><textarea rows={5} aria-label="ABC" readOnly value={result.abc}/></details>}
    <button className="sek" type="button" onClick={library}>{t('visit')}</button></div>}
   {!active&&(m&&!m.installed?<button type="button" className="aktion" disabled={busy} onClick={()=>m.exists?models():api.invoke('install',profile)}>{m.exists?t('invalid')+' · '+t('model'):names[profile]+' '+t(installLabel(m))+' · '+bytes(m.total,locale)}</button>:<button className="aktion" id="flash-generate" type="submit" disabled={disabled}>{t('generate')}</button>)}
   {!m&&!active&&!view.error&&<button type="button" className="sek" onClick={api.refresh}>{t('refresh')}</button>}
  </form>
 }
 return {Creator,Models,Link,Suggest};
}
