import {productionIcon} from "./production-icon.jsx";
import {currentAnalysis} from "./analysis-source.jsx";
import {join} from "./native-library.js";
const jobStates = {
  queued:["Wartet","Queued","En attente","En espera","In attesa","Na fila"], running:["Läuft","Running","En cours","En curso","In corso","Em andamento"],
  downloading:["Wird geladen","Downloading","Téléchargement","Descargando","Download in corso","Baixando"], verifying:["Wird geprüft","Verifying","Vérification","Verificando","Verifica","Verificando"],
  done:["Abgeschlossen","Complete","Terminé","Completado","Completato","Concluído"], cancelled:["Abgebrochen","Cancelled","Annulé","Cancelado","Annullato","Cancelado"],
  error:["Fehlgeschlagen","Failed","Échec","Error","Errore","Falhou"],
};
function queueLabel(state,locale){
  const index=["de","en","fr","es","it","pt"].indexOf(locale);
  return jobStates[state]?.[index<0?1:index]||state;
}
export const openTool=(mode,song,locale,launcher)=>window.dispatchEvent(new CustomEvent("sioni-open-tool",{detail:{mode,song:song||null,locale,launcher}}));
export function inlineStudio(React,Dialog,backend,send,words){
 const {useEffect,useRef,useState}=React;
 function useChanges(refresh,songs){
   const cb=useRef(refresh),pending=useRef(false);cb.current=refresh;
   pending.current=React.useMemo(()=>(songs||[]).some(s=>['sioni-running','sioni-queued','sioni-fitting'].includes(s.status)),[songs]);
   useEffect(()=>{
     let live=true,timer,reading=false,file='',revision,submittedUntil=0,lastRead=0;
     function schedule(ms){clearTimeout(timer);if(live)timer=setTimeout(check,ms);}
     function update(){submittedUntil=Date.now()+15000;cb.current();schedule(700);}
     async function check(){
       if(reading||!live)return;reading=true;
       try {
         if(!document.hidden){
           let changed=false;
           try{
             if(!file){const dir=(await backend.settings()).songs_dir;if(dir)file=window.__TAURI_INTERNALS__.convertFileSrc(join(dir,'.sioni-library-revision'));}
             if(file){const response=await fetch(file,{cache:'no-store'});if(response.ok){const stamp=(await response.text()).trim();if(/^\d+$/.test(stamp)&&stamp!==revision){changed=true;revision=stamp;}}else{file='';}}
           }catch{file='';}
           // Check active rows directly too: Windows may temporarily deny the revision marker.
           const now=Date.now();
           if(live && (changed || ((pending.current||now<submittedUntil) && now-lastRead>=2500))){lastRead=now;cb.current();}
         }
       }finally{reading=false;schedule(pending.current||Date.now()<submittedUntil?1300:9000);}
     }
     function visible(){if(!document.hidden){cb.current();schedule(250);}}
     schedule(500);window.addEventListener('sioni-library-updated',update);document.addEventListener('visibilitychange',visible);
     return()=>{live=false;clearTimeout(timer);window.removeEventListener('sioni-library-updated',update);document.removeEventListener('visibilitychange',visible);};
   },[]);
 }
 function ToolPanel({library}){
   const [tool,setTool]=useState(null),[target,setTarget]=useState(null),[error,setError]=useState(""),[ready,setReady]=useState(false);
   const frame=useRef(null),trigger=useRef(null);
   const [viewTitle,setViewTitle]=useState("");
   const [work,setWork]=useState(null), [queueTick,refreshQueue]=useState(0);
   useEffect(()=>{
     if(tool?.mode!=="queue")return;
     let live=true,timer;
     async function poll(){try{const data=await send(backend,{action:"queue-read"});if(live){setWork(data);setError("");}}catch(e){if(live)setError(e.message);}finally{if(live)timer=setTimeout(poll,1600);}}
     poll();return()=>{live=false;clearTimeout(timer);};
   },[tool,queueTick]);
   useEffect(()=>{const open=e=>{trigger.current=e.detail.launcher||document.activeElement;setViewTitle("");setTarget(null);setWork(null);setReady(false);setError("");setTool(e.detail);};window.addEventListener("sioni-open-tool",open);return()=>window.removeEventListener("sioni-open-tool",open);},[]);
   useEffect(()=>{
     if(!tool||tool.mode==="queue")return;
     let live=true,lease;
     send(backend,{action:"tool-open",mode:tool.mode,song:tool.song}).then(result=>{
       lease=result.token;if(!live){void send(backend,{action:"tool-close",token:lease}).catch(()=>{});return;}const u=new URL(result.url);if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||!u.port||!result.token)throw Error("Ungültiges lokales Werkzeug.");
       u.hash=new URLSearchParams({mode:tool.mode,song:tool.song||"",lang:tool.locale||library.locale,origin:location.origin,token:result.token}).toString();setTarget(u.href);
     }).catch(e=>{if(live)setError(e.message);});
     return()=>{live=false;if(lease)void send(backend,{action:"tool-close",token:lease}).catch(()=>{});};
   },[tool]);
   function dismiss(){setTool(null);setTarget(null);window.dispatchEvent(new Event("sioni-library-updated"));requestAnimationFrame(()=>trigger.current?.focus?.());}
   const origin=target?new URL(target).origin:null;
   function close(){if(ready&&origin)frame.current?.contentWindow?.postMessage({sioniPanel:"close-request"},origin);else dismiss();}
   useEffect(()=>{if(!origin)return;const accept=e=>{if(e.source!==frame.current?.contentWindow||e.origin!==origin)return;
     if(e.data?.sioniPanel==="title"){setViewTitle(typeof e.data.value==="string"?e.data.value:"");return;}
     if(e.data?.sioniPanel==="analysis-request"){const value=currentAnalysis();if(value)frame.current?.contentWindow?.postMessage({sioniPanel:"analysis",value},origin);return;}
     if(e.data?.sioniPanel==="analysis-pick"){window.dispatchEvent(new Event('sioni-analysis-pick'));return;}
     if(e.data?.sioniPanel==="close")dismiss();else if(e.data?.sioniPanel==="ready")setReady(true);else if(e.data?.sioniPanel==="refresh")window.dispatchEvent(new Event("sioni-library-updated"));
     else if(e.data?.sioniPanel==="external"&&/^https:\/\//.test(e.data.value))window.__TAURI_INTERNALS__.invoke("plugin:opener|open_url",{url:e.data.value}).catch(()=>{});
   };window.addEventListener("message",accept);return()=>window.removeEventListener("message",accept);},[origin]);
   useEffect(()=>{if(!origin)return;const forward=e=>frame.current?.contentWindow?.postMessage({sioniPanel:"analysis",value:e.detail},origin);window.addEventListener('sioni-analysis-complete',forward);return()=>window.removeEventListener('sioni-analysis-complete',forward);},[origin]);
   if(!tool)return null;
   const t=words(library.locale),title=t[{remix:1,stems:2,mix:3,create:4,queue:5}[tool.mode]];
   const jobs=[...(work?.jobs||[]), ...(work?.downloads||[]).map(d=>({...d,kind:"download"}))];
   return <Dialog open title={viewTitle||title} className={`studio-action-dialog sioni-inline-panel sioni-panel-${tool.mode}`} onClose={close}>
     <header className="sioni-panel-title"><h2>{productionIcon(React,tool.mode)}{viewTitle||title}</h2><button className="sek" onClick={close}>{t[13]}</button></header>
     {tool.mode === "queue" ? <div className="sioni-queue-body">
       {error && <p role="alert" className="err">{error}</p>}
       {!work && !error && <p role="status">…</p>}
       {work && !jobs.length && <p role="status">{({de:"Keine laufenden Aufträge.",fr:"Aucune tâche en cours.",es:"No hay tareas activas.",it:"Nessun lavoro in corso.",pt:"Sem tarefas em andamento."})[library.locale]||"No active jobs."}</p>}
       {jobs.map(j=>{
         const label=j.title||j.label||j.caption||j.file||j.kind;
         const download=j.kind==="download";
         const percent=download && j.total>0 ? j.downloaded*100/j.total : work?.progress?.job_id===j.id ? work.progress.overall_percent : j.progress;
         const status=queueLabel(j.phase||j.status,library.locale);
         const cancellable=download ? ["queued","downloading","verifying"].includes(j.phase) : ["song","separation","export","stem_generation"].includes(j.kind);
         const hasProgress=Number.isFinite(percent);
         return <div key={`${j.kind}/${j.id}`} className="sioni-queue-row">
           {productionIcon(React,"queue")}<div><strong>{label}</strong><span>{status}{hasProgress ? ` · ${Math.round(percent)} %` : ""}</span>{(j.error||j.message) && <span className={j.error?"err":undefined}>{j.error||j.message}</span>}
           {hasProgress && <progress aria-label={label} max={100} value={percent}/>}</div>
           {cancellable && <button className="sek" onClick={()=>send(backend,{action:"queue-cancel",job:j.id,kind:j.kind}).then(()=>refreshQueue(x=>x+1)).catch(e=>setError(e.message))}>{t[14]}</button>}
         </div>;
       })}
     </div> : error ? <p className="sioni-panel-status err" role="alert">{error}</p> : <>
       {!ready && <p className="sioni-panel-status" role="status">{t[18]} …</p>}
       {target && <iframe ref={frame} title={title} src={target} referrerPolicy="no-referrer"/>}
     </>}
   </Dialog>;
 }
 return {ToolPanel,useChanges};
}
