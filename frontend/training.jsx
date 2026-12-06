import {progressPanel,isActive,staleStatus} from "./training-progress.jsx";
import {trainingCopy,trainingModelInfo} from "./training-info.jsx";
import {trainingStorage} from "./training-files.jsx";
import {join} from "./native-library.js";

const de={
  title:"Musik-KI trainieren",folders:"Ordner hinzufügen",remove:"Entfernen",pause:"Pausieren",resume:"Fortsetzen",
  scan:"Jetzt einlesen",start:"Frühere Analysen übernehmen",history:"Frühere Analysen mit ihrem Original einbeziehen",
  apply:"Lernprofil bei der Songgenerierung anwenden",intro:"Wähle deine Musikordner. Das Studio liest Unterordner mit und lässt neuen Songaufträgen Vorrang.",
  progress:"Trainingsstand",counts:["Originale","Analysiert","Trainiert"],previous:"Frühere Analysen mit Original",missing:"Originale suchen",
  locate:"Original zuordnen",file:"Originalaufnahme auswählen",unavailable:"Trainingsstatus noch nicht verfügbar.",inactive:"Noch kein Lernprofil",
  ready:"Lernprofil verfügbar",selected:"Musik-Sprachmodell",issues:"Dateien mit Fehlern",segment:"Abschnitt",wait:"Warte auf den Hintergrunddienst …",
  phases:{empty:"Bereit zur Auswahl",ready:"Bereit",scanning:"Durchsuche Musikordner",analyzing:"Analysiere Originalaufnahme",training:"Trainiere Musik-Sprachmodell",
    paused:"Pausiert",foreground:"Pausiert, solange ein Songauftrag läuft",done:"Durchlauf abgeschlossen",error:"Training unterbrochen"}
};
const en={
  title:"Train music AI",folders:"Add folders",remove:"Remove",pause:"Pause",resume:"Resume",scan:"Scan now",start:"Import past analyses",
  history:"Include earlier analyses and their original recordings",apply:"Use learning profile when generating songs",
  intro:"Choose your music folders. The studio includes subfolders and gives new song jobs priority.",
  progress:"Training status",counts:["Originals","Analyzed","Trained"],previous:"Past analyses with a recording",missing:"Locate missing recordings",
  locate:"Locate original",file:"Choose the original recording",unavailable:"Training status is currently unavailable.",inactive:"No profile trained yet",
  ready:"Learning profile available",selected:"Music language model",issues:"Files with errors",segment:"Section",wait:"Waiting for the background service …",
  phases:{empty:"Ready to select",ready:"Ready",scanning:"Scanning folders",analyzing:"Analyzing original recording",training:"Training music language model",
    paused:"Paused",foreground:"Paused while a song job is active",done:"Scan complete",error:"Training interrupted"}
};
function draftSources(){
  const rows=[];
  for(const key of Object.keys(localStorage)){
    if(!key.startsWith("song-draft-")&&key!=="sioni-stable-instrumental-v1")continue;
    try{
      const draft=JSON.parse(localStorage.getItem(key)),source=draft.analysis_source||draft.source;
      if(source&&["file","library","microphone"].includes(source.kind))
        rows.push({source,facts:{caption:String(draft.reference_prompt||"").slice(0,3500)}});
    }catch{}
  }
  return rows;
}
export function trainingTools(React, backend) {
  const Progress = progressPanel(React);
  const ModelInfo = trainingModelInfo(React);
  const TrainingFiles = trainingStorage(React);
  function TrainingNavIcon() {
    return <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="m2 9 10-5 10 5-10 5z M6 11v5c3 3 9 3 12 0v-5 M22 9v6"/></svg>;
  }
  function TrainingPage({locale, engine, engineName, selection, onModels}) {
    const t = locale === "de" ? de : en;
    const words = trainingCopy(locale);
    const [status, show] = React.useState(null), [pending, wait] = React.useState(null);
    const [error, fail] = React.useState(""), [offline, unavailable] = React.useState(false);
    const command = React.useRef(null), refresh = React.useRef(() => {});
    React.useEffect(()=>{
      const previous=sessionStorage.getItem("sioni-analysis-archive-error");
      const showError=message=>fail((locale==="de"?"Original konnte nicht zur Analyse gespeichert werden. ":"Could not save the original for this analysis. ")+message);
      if(previous)showError(previous);
      const listener=e=>showError(e.detail);
      window.addEventListener("sioni-analysis-archive-error",listener);
      return ()=>window.removeEventListener("sioni-analysis-archive-error",listener);
    },[locale]);
    React.useEffect(()=>{
      let live=true,timer,path="",reading=false,active=false,lastText="";
      const api=window.__TAURI_INTERNALS__;
      async function poll(){
        if(!live||reading)return;reading=true;
        try{
          if(!path)path=api.convertFileSrc(join((await backend.settings()).songs_dir,".sioni-training-status.json"));
          const res=await fetch(path,{cache:"no-store"});
          if(!res.ok)throw Error(String(res.status));
          const raw=await res.text(); if(!live)return;
          const state=JSON.parse(raw); active=isActive(state);
          if(active || lastText!==raw)show(state);
          lastText=raw; unavailable(false);
          const cmd=command.current;
          if(cmd&&Object.prototype.hasOwnProperty.call(state.receipts||{},cmd.id)){
            fail(state.receipts[cmd.id]);command.current=null;wait("");
          }else if(cmd&&Date.now()-cmd.time>18000){fail(t.wait);command.current=null;wait("");}
        }catch{if(live){path="";unavailable(true);
          if(command.current&&Date.now()-command.current.time>18000){command.current=null;wait("");fail(t.unavailable);}
        }}
        finally{reading=false;if(live){clearTimeout(timer);timer=setTimeout(poll,document.hidden?5000:command.current||active?850:2500);}}
      }
      const visible=()=>{if(!document.hidden)poll();};
      document.addEventListener("visibilitychange",visible);
      refresh.current=poll;poll();return()=>{live=false;clearTimeout(timer);refresh.current=()=>{};document.removeEventListener("visibilitychange",visible);};
    },[t]);
    async function send(action,fields={}){
      if(command.current)return;const id=crypto.randomUUID();
      command.current={id,time:Date.now()};wait({action,...fields});fail("");
      try{await backend.saveFolder(id,"@sioni-training/"+JSON.stringify({action,...fields,...(["scan","add","history"].includes(action)?{drafts:draftSources()}:{})}));refresh.current();}
      catch(e){command.current=null;wait("");fail(String(e?.message||e));}
    }
    async function select(item){
      try{
        const selected=await window.__TAURI_INTERNALS__.invoke("plugin:dialog|open",{options:{title:item?t.file:t.folders,directory:!item,multiple:!item}});
        if(!selected)return;
        if(item)await send("link",{id:item.id,path:Array.isArray(selected)?selected[0]:selected});
        else await send("add",{paths:Array.isArray(selected)?selected:[selected]});
      }catch(e){fail(String(e?.message||e));}
    }
    const stale = offline || staleStatus(status);
    const canControl = status && !offline && !pending;
    return <section className="sioni-training studio-workspace-page" aria-labelledby="training-title">
      <header className="training-title"><h2 id="training-title" className="studio-page-title">{words.title}</h2></header>
      <ModelInfo status={status} selection={selection} engine={engine} engineName={engineName}
        unconfirmed={stale} words={words} onModels={onModels}/>
      <section className="training-card" aria-labelledby="training-progress">
        <div className="training-card-head"><h3 id="training-progress">{words.progress}</h3>
          {status?.enabled && <button type="button" className="sek" disabled={!canControl} onClick={()=>send(status.running?"pause":"resume")}>{status.running?t.pause:t.resume}</button>}
        </div>
        <Progress status={status} offline={offline} locale={locale} labels={t} emptyText={words.empty} />
        {status?.enabled && <p className="training-caption">{words.priority}</p>}
        {status?.errors>0 && <details className="training-issues"><summary>{t.issues} ({status.errors})</summary>
          <ul>{(status.issues||[]).map((v,i)=><li key={i}><bdi>{v.path}</bdi> · {v.error}</li>)}</ul></details>}
        {(error||status?.message) && <p className="err" role="alert">{error||status.message}</p>}
      </section>
      <div className="training-lower">
        <section className="training-card" aria-labelledby="training-sources">
          <div className="training-card-head"><h3 id="training-sources">{words.sources}</h3></div>
          <p className="training-description">{words.foldersNote}</p>
          <div className="training-actions"><button type="button" className="aktion" disabled={!!pending} onClick={()=>select()}>{t.folders}</button>
            <button type="button" className="sek" disabled={!!pending} onClick={()=>status?.enabled?send("scan"):send("history",{value:true})}>{status?.enabled?t.scan:t.start}</button>
          </div>
          {!!status?.folders?.length && <ul className="training-folders">{status.folders.map(path=><li key={path}><bdi>{path}</bdi>
            <button type="button" className="sek mini" disabled={!canControl} onClick={()=>send("remove",{path})}>{t.remove}</button></li>)}</ul>}
          <label className="training-option"><input type="checkbox" checked={pending?.action==="history"?pending.value:(status?.history??true)} disabled={!canControl} onChange={e=>send("history",{value:e.target.checked})}/>{t.history}</label>
          {status?.enabled && status.history && <small className="training-caption">{t.previous} · {status.history_found||0}</small>}
          {status?.history_missing>0 && <details className="training-issues"><summary>{t.missing} ({status.history_missing})</summary>
            <p className="training-description">{words.missingNote}</p>
            <ul className="training-folders">{(status.missing_sources||[]).map(item=><li key={item.id}><bdi>{item.name}</bdi><button type="button" className="sek mini" disabled={!canControl} onClick={()=>select(item)}>{t.locate}</button></li>)}</ul></details>}
        </section>
        <section className="training-card" aria-labelledby="training-profile">
          <div className="training-card-head"><h3 id="training-profile">{words.profile}</h3></div>
          <p className="training-profile-state">{!status?'…':stale?t.unavailable:status.profile_available?t.ready:t.inactive}</p>
          <label className="training-option"><input type="checkbox" checked={pending?.action==="apply"?pending.value:(status?.apply??true)} disabled={!canControl} onChange={e=>send("apply",{value:e.target.checked})}/>{t.apply}</label>
          <p className="training-description">{words.applyNote}</p>
          <TrainingFiles storage={status?.storage} locale={locale}/>
        </section>
      </div>
    </section>;
  }
  return {TrainingPage, TrainingNavIcon, trainingLabel: locale => trainingCopy(locale).title};
}
