import {settingsCopy} from './settings-copy.js';
import {updatePanel} from './settings-updates.jsx';
import {modelName} from './training-info.jsx';
import {stableProfiles} from './model-packages.jsx';

const tabs=['general','generation','playback','library','appearance','mcp','about'];
const paths={
  search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  chip:'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3',
  arrow:'m9 6 6 6-6 6',external:'M6 18 18 6M7 6h11v11',
  download:'M12 3v12m-5-5 5 5 5-5 M3 15v5h18v-5',
  layers:'m12 3 10 5-10 5L2 8z M2 12l10 5 10-5M2 16l10 5 10-5',
  chart:'M4 21v-5m5 5v-9m5 9V7m5 14V3',
  file:'M5 3h9l5 5v13H5z M14 3v6h5',
  github:'M9 21v-3.1c-2.6.5-3.3-1.2-4-2.1m10 5.2v-3.8c0-1-.4-1.5-.8-1.8 3.3-.4 5.8-1.5 5.8-6a4.8 4.8 0 0 0-1.3-3.3c.3-1 .3-2.2-.1-3.2-1.4-.2-3 .7-3.8 1.2a12 12 0 0 0-5.6 0C8.4 3.7 6.9 2.8 5.4 3c-.4 1-.4 2.2-.1 3.2A4.8 4.8 0 0 0 4 9.5c0 4.5 2.5 5.6 5.8 6-.6.5-.8 1.2-.8 2.4',
  scale:'M12 3v17m-5 1h10 M3 7l9-3 9 3M5 7l-3 7h6zm14 0-3 7h6z',
};
function stableName(){
  try{const s=JSON.parse(localStorage.getItem('sioni-stable-instrumental-v1')||'{}');
    const p=stableProfiles.find(([id])=>id===s.profile)||stableProfiles[0];return 'Stable Audio 3 '+p[1];
  }catch{return 'Stable Audio 3';}
}
const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function settingsWorkspace(React,backend,prefs,production){
  function Icon({name}){return <svg className="sw-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;}
  const Updates=updatePanel(React,backend,Icon);
  function Config({w,hardware,selection,engine,engineName,device,onModels}){
    const gpu=hardware?.gpu,mem=hardware?.vram_bytes>0?(hardware.vram_bytes/1024**3).toLocaleString(undefined,{maximumFractionDigits:1})+' GiB VRAM':'';
    const synth=engine==='ace-step'?modelName(selection?.synthesis):engine==='stable-audio'?stableName():engineName;
    const lm=engine==='ace-step'?modelName(selection?.language):'';
    return <aside className="sw-card sw-config"><h3>{w.configuration}<Icon name="chip"/></h3><dl className="sw-info">
      <div><dt>{w.synth}</dt><dd>{synth||w.noModel}</dd></div>
      {engine==='ace-step'&&<div><dt>{w.lm}</dt><dd>{lm||w.noModel}</dd></div>}
      <div><dt>{w.gpu}</dt><dd>{gpu||'—'}{(mem||device)&&<small>{[mem,device].filter(Boolean).join(' · ')}</small>}</dd></div>
    </dl><button type="button" className="sw-link" onClick={onModels}>{w.models}<Icon name="arrow"/></button></aside>;
  }
  function Row({name,hint,children}){return <label className="sw-row"><span><b>{name}</b>{hint&&<small>{hint}</small>}</span>{children}</label>;}
  return function SettingsWorkspace({initialPage,onTabChange,gate,onBusyChange,onModels,onMoveLibrary,modelManager,layout,onLayoutChange,locale,setLanguage,languages,t,version,hardware,selection,engine,engineName,device,settings,useDraft,Library,Appearance,Integrations,Models,openUrl}){
    const w=settingsCopy(locale),tab=tabs.includes(initialPage)?initialPage:initialPage==='models'?'general':'generation';
    const [q,search]=React.useState(''),[hit,mark]=React.useState(0),[focus,setFocus]=React.useState(null),[disclose,setDisclose]=React.useState(initialPage==='models');
    const [msg,setMsg]=React.useState(''),[opBusy,op]=React.useState(false),[permission,ask]=React.useState(null);
    const [coverStart,setCoverStart]=React.useState(production.automaticCovers),[cover,setCover]=React.useState(production.automaticCovers);
    const [lang,langDraft]=React.useState(locale),[arrange,arrangeDraft]=React.useState(layout);
    const play=prefs.usePreferences(true),saveHandler=React.useRef(),root=React.useRef(null),leaveDialog=React.useRef(null),searchInput=React.useRef(null);
    const state=useDraft(true,()=>saveHandler.current(),onBusyChange),d=state.draft;
    const dirty=state.dirty||play.dirty||cover!==coverStart||arrange!==layout||lang!==locale;
    const locked=state.saving||state.pending||opBusy;
    saveHandler.current=async()=>{
      if(cover!==coverStart){await production.setAutomaticCovers(cover);setCoverStart(cover);}
      play.commit();
      if(arrange!==layout)onLayoutChange(arrange);
      if(lang!==locale)setLanguage(lang);
      await state.load();setMsg(settingsCopy(lang).saved);
    };
    React.useEffect(()=>{if(dirty)setMsg('');},[dirty]);
    React.useEffect(()=>{if(initialPage==='models')setDisclose(true);},[initialPage]);
    React.useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
    React.useLayoutEffect(()=>{gate.current=fn=>{if(locked)return;if(dirty)ask(()=>fn);else fn();};return()=>{gate.current=null;};},[gate,locked,dirty]);
    React.useEffect(()=>{if(permission)leaveDialog.current?.showModal();},[permission]);
    React.useEffect(()=>{
      if(!focus)return;const node=root.current?.querySelector(focus);if(node){node.focus();node.scrollIntoView({block:'nearest'});setFocus(null);}
    },[tab,focus,d,disclose]);
    function navigate(key,selector){
      onTabChange(key);search('');setFocus(selector||null);root.current?.closest('.studio-content')?.scrollTo(0,0);
    }
    function discard(){
      play.revert();setCover(coverStart);langDraft(locale);arrangeDraft(layout);setMsg('');void state.load();
    }
    const index=[
      ...tabs.map(k=>({tab:k,name:w[k]})),
      {tab:'generation',name:w.cover,sel:'[name="song_cover"]'},{tab:'generation',name:w.cpu,sel:'[name="cpu_iteration_behavior"]'},{tab:'generation',name:w.timeout,sel:'[name="timeout_minutes"]'},
      {tab:'general',name:w.language,sel:'[name="studio_language"]'},{tab:'general',name:t('expert_mode'),sel:'[name="expert_mode"]',expand:true},{tab:'general',name:t('lm_dev'),sel:'[name="lm_device"]',expand:true},
      {tab:'library',name:t('songs_dir'),sel:'[name="songs_dir"]'},{tab:'library',name:w.exportFormat,alias:t('exp')+' WAV MP3 FLAC OGG',sel:'[name="export_format"]'},
      ...[0,1,2].map(i=>({tab:'playback',name:prefs.playbackLabel(2+i*2),sel:'[aria-label="'+prefs.playbackLabel(2+i*2)+'"]'})),
      {tab:'appearance',name:t('layout'),sel:'.settings-layout-option'},{tab:'mcp',name:'MCP'},
      {tab:'about',name:w.find,sel:'[data-setting="update-check"]'},{tab:'about',name:w.auto,sel:'[data-setting="update-auto"]'}
    ];
    const matches=q.trim()?index.filter(item=>fold(item.name+' '+(item.alias||'')).includes(fold(q))).slice(0,9):[];
    function selectHit(item){if(!item)return;if(item.expand)setDisclose(true);navigate(item.tab,item.sel||'#sw-tab-'+item.tab);}
    function keySearch(e){
      if(e.key==='Escape'){search('');e.stopPropagation();}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();mark(i=>matches.length?(i+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length:0);}
      if(e.key==='Enter'){e.preventDefault();selectHit(matches[hit]);}
    }
    function tabKeys(e,i){
      const dir=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
      if(!dir&&!['Home','End'].includes(e.key))return;e.preventDefault();const next=tabs[dir?(i+dir+tabs.length)%tabs.length:e.key==='Home'?0:tabs.length-1];navigate(next,'#sw-tab-'+next);
    }
    function save(e){
      e.preventDefault();if(locked||!d)return;
      const minutes=Number(d.timeout_minutes);
      if(!Number.isInteger(minutes)||minutes<1||minutes>600){
        navigate('generation','[name="timeout_minutes"]');
        requestAnimationFrame(()=>root.current?.querySelector('[name="timeout_minutes"]')?.reportValidity());return;
      }
      void state.submit();
    }
    const feedback=state.failure?String(state.failure?.message||state.failure):state.status?t(state.status):msg;
    const config=<Config {...{w,hardware,selection,engine,engineName,device}} onModels={()=>gate.current?.(onModels)}/>;
    return <section id="settingsWorkspace" className="sw-workspace studio-workspace-page" ref={root} aria-labelledby="sw-heading">
      <header className="sw-head"><h1 id="sw-heading" className="studio-page-title">{t('settings_title')}</h1>
        <div className="sw-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))search('');}}><Icon name="search"/>
          <input ref={searchInput} role="combobox" aria-expanded={!!q.trim()} aria-controls="sw-results" aria-activedescendant={matches[hit]?'sw-hit-'+hit:undefined} aria-label={w.search} placeholder={w.search} value={q} onChange={e=>{search(e.target.value);mark(0);}} onKeyDown={keySearch}/>
          {q.trim()&&<div className="sw-results" id="sw-results" role="listbox">{matches.length?matches.map((item,i)=><button type="button" id={'sw-hit-'+i} key={item.tab+item.name} role="option" aria-selected={i===hit} onMouseDown={e=>e.preventDefault()} onClick={()=>selectHit(item)}><span>{item.name}</span>{item.name!==w[item.tab]&&<small>{w[item.tab]}</small>}</button>):<p>{w.empty}</p>}</div>}
        </div>
      </header>
      <nav className="sw-tabs" role="tablist" aria-label={t('settings_title')}>{tabs.map((key,i)=><button id={'sw-tab-'+key} key={key} type="button" role="tab" aria-selected={tab===key} aria-controls="sw-panel" tabIndex={tab===key?0:-1} onKeyDown={e=>tabKeys(e,i)} onClick={()=>navigate(key)}>{w[key]}</button>)}</nav>
      <div id="sw-panel" role="tabpanel" aria-labelledby={'sw-tab-'+tab} className="sw-panel">
        {tab==='about'?<Updates {...{w,t,locale,version,openUrl}} folder={settings?.songs_dir}/>:<>
          <h2>{w[tab]}</h2>
          <div className={'sw-columns'+(tab==='generation'||tab==='general'?'':' sw-single')}>
          <div className="sw-card sw-formcard"><form onSubmit={save}>
            <fieldset disabled={!d||state.loading||locked} className="sw-fields">
              {tab==='generation'&&<><Row name={w.cover} hint={w.coverHint}><input role="switch" type="checkbox" name="song_cover" aria-label={w.cover} checked={cover} onChange={e=>setCover(e.target.checked)}/></Row>
                <Row name={w.cpu} hint={w.cpuHint}><select name="cpu_iteration_behavior" aria-label={w.cpu} value={d?.cpu_iteration_behavior||'ask'} onChange={e=>state.change({cpu_iteration_behavior:e.target.value})}>{['ask','limit_30','continue'].map((value,i)=><option key={value} value={value}>{locale==='de'?['Nachfragen','Auf 30 begrenzen','Fortfahren'][i]:t(['cpu_behavior_ask','cpu_behavior_limit','cpu_behavior_continue'][i])}</option>)}</select></Row>
                <Row name={w.timeout}><span className="sw-minutes"><input type="number" min="1" max="600" step="1" required name="timeout_minutes" aria-label={w.timeout} value={d?.timeout_minutes??''} onChange={e=>state.change({timeout_minutes:e.target.value===''?'':Number(e.target.value)})}/><span>min</span></span></Row></>}
              {tab==='general'&&<><Row name={w.language}><select name="studio_language" aria-label={w.language} value={lang} onChange={e=>langDraft(e.target.value)}>{Object.entries(languages).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></Row>
                <details className="sw-models" open={disclose} onToggle={e=>setDisclose(e.currentTarget.open)}><summary>{w.manage}</summary>{disclose&&<Models state={{...state,device:val=>state.change({lm_device:val})}} active={true} manager={{...modelManager,onManage:()=>gate.current?.(modelManager.onManage)}}/>}</details></>}
              {tab==='playback'&&<prefs.PlaybackSettings options={play}/>}
              {tab==='library'&&<Library state={state} onMoveLibrary={()=>gate.current?.(onMoveLibrary)}/>}
              {tab==='appearance'&&<Appearance layout={arrange} onLayoutChange={arrangeDraft}/>}
              {tab==='mcp'&&<Integrations onBusyChange={op}/>}
            </fieldset>
            {(tab!=='mcp'||dirty)&&<footer className="sw-save">{feedback&&<span role={state.failure?'alert':'status'}>{feedback}</span>}
              {state.status==='settings_load_failed'&&<button type="button" onClick={()=>state.load()}>{t('settings_retry')}</button>}
              <button type="button" className="sw-discard" disabled={!dirty||locked} onClick={discard}>{w.discard}</button>
              <button type="submit" className="sw-primary" disabled={!dirty||locked||!d}>{w.save}</button></footer>}
          </form></div>{(tab==='generation'||tab==='general')&&config}</div>
        </>}
      </div>
      {permission&&<dialog className="sw-leave" ref={leaveDialog} aria-labelledby="sw-leave-title" onCancel={()=>ask(null)}><h3 id="sw-leave-title">{w.leave}</h3><div className="sw-actions"><button type="button" autoFocus onClick={()=>ask(null)}>{w.stay}</button><button type="button" className="sw-primary" onClick={()=>{const fn=permission;ask(null);discard();fn();}}>{w.discard}</button></div></dialog>}
    </section>;
  };
}
