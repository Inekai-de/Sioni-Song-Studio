import React,{useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {QueryClientProvider,useQuery} from "@tanstack/react-query";
import {backend} from "../backend";
import {selectionFromSettings} from "../creator-models";
import {setLang} from "../i18n.js";
import {createAppQueryClient,settingsQuery} from "../react/data";
import {I18nProvider,useI18n} from "../react/i18n";
import {PlayerProvider} from "../react/player";
import {GenerationAdmissionProvider} from "../react/generation/admission";
import {EventBridge} from "../react/events";
import {QueueView} from "../react/QueueView";
import {RemixForm} from "../react/generation/RemixForm";
import {GenerationForm} from "../react/generation/GenerationForm";
import {useRemixModels} from "../react/generation/remix-models";
import {useReferenceAudio} from "../react/audio/useReferenceAudio";
import {ModelControls} from "../react/models/ModelControls";
import {ModelManager} from "../react/models/ModelManager";
import {StemModelsSettings} from "../react/settings/StemModelsSettings";
import {EnginesSettings} from "../react/settings/EnginesSettings";
import {StemStudio,type StemStudioRequest} from "../react/stems/StemStudio";
import {StemMixer} from "../react/stems/StemMixer";
import {useMixerDraftGuard} from "../react/stems/useMixerDraftGuard";
import {SongMixer} from "../react/stems/SongMixer";
import type {ModelSelection,Settings,Song} from "../types";
import type {StemJob} from "../stems";
import {locale,ownsMessage,panelMode,pollEvents,signal,sourceId} from "./core";
import "./panel.css";

setLang(locale);
const client=createAppQueryClient();
const shellOrigin=window.parent!==window;
class Failure extends React.Component<{children:React.ReactNode},{message:string}>{
  state={message:""};static getDerivedStateFromError(e:Error){return{message:e.message};}
  render(){return this.state.message?<p className="err" role="alert">{this.state.message}</p>:this.props.children;}
}
function Workspace({settings,song}:{settings:Settings;song?:Song}){
 const [analysis,setAnalysis]=useState<{values:Record<string,unknown>;revision:number;microphone?:boolean}>();
 useEffect(()=>{const receive=(e:MessageEvent)=>{if(!ownsMessage(e)||e.data?.sioniPanel!=="analysis"||!e.data.value?.values)return;const a=e.data.value;setAnalysis({...a,values:{...a.values,analysis_source:a.source}});};window.addEventListener("message",receive);signal("analysis-request");return ()=>window.removeEventListener("message",receive);},[]);

  const {t}=useI18n();
  const [mode,setMode]=useState(panelMode),[pages,setPages]=useState<string[]>([]),[selected,select]=useState<ModelSelection|null>(()=>selectionFromSettings(settings));
  const page=pages.at(-1);
  function openPage(next:string){ setPages(stack=>stack.at(-1)===next ? stack : [...stack,next]); }
  function goBack(){ setPages(stack=>stack.slice(0,-1)); }
  const [remix,setRemix]=useState<ModelSelection>(),[job,setJob]=useState<StemJob|null>(null),[source,setSource]=useState<StemStudioRequest>(song?{song}:{}),[projects,setProjects]=useState(false);
  const variants=useRemixModels(mode==="remix",remix,selected,settings);
  const ref=useReferenceAudio(selected),guard=useMixerDraftGuard(),flush=useRef<()=>Promise<void>>(async()=>{});
  function close(){
    const pending=document.querySelector<HTMLDialogElement>("dialog.panel-decision[open]");
    if(pending){pending.querySelector('button')?.focus();return;}
    guard.leave(()=>{void flush.current().finally(()=>signal("close"));});
  }
  useEffect(()=>{const on=(e:MessageEvent)=>{if(ownsMessage(e)&&e.data?.sioniPanel==="close-request")close();};window.addEventListener("message",on);const esc=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!document.querySelector("dialog[open]")){e.preventDefault();if(page)goBack();else close();}};window.addEventListener("keydown",esc);return()=>{window.removeEventListener("message",on);window.removeEventListener("keydown",esc);};},[page]);
  const openMix=(item:StemJob)=>{guard.setDirty(false);setJob(item);setMode("mix");};
  const goProjects=()=>guard.leave(()=>{guard.setDirty(false);setJob(null);setProjects(true);setMode("mix");});
  const separate=(s:StemStudioRequest)=>guard.leave(()=>{guard.setDirty(false);setSource(s);setMode("stems");});
  const currentTitle = page === "engines" ? t("settings_page_engines") : page === "models" ? t("settings_page_models") : page === "stems" ? t("stem_models") : mode === "mix" && (job || song && !projects) ? t("stem_mixer") : mode === "stems" || mode === "mix" ? t("stem_title") : "";
  useEffect(() => { signal("title", currentTitle); }, [currentTitle]);
  if (page) return <main className="production-management" data-view={page}>
    <button className="sek back" onClick={goBack}><span aria-hidden="true">‹ </span>{t("back")}</button>
    {page === "engines" ? <EnginesSettings/> : page === "stems" ? <StemModelsSettings active onOpenEngines={() => openPage("engines")}/> :
      <ModelManager selection={mode === "remix" ? variants.selection ?? selected : selected} currentSelection={selected} selectionRevision={0}
        onUse={value => { if (mode === "remix") setRemix(value); else select(value); setPages([]); }} onOpenEngines={() => openPage("engines")}/>}
  </main>;
  if (mode === "queue") return <QueueView onModels={() => openPage("models")} onEngines={() => openPage("engines")}/>;
  if (mode === "create") return <main className="production-form">
    <section className="production-model-tools" aria-label={t("settings_page_models")}>
      <ModelControls selection={selected} onSelectionChange={select} onManage={() => openPage("models")} onOpenManager={() => openPage("models")} onOpenEngines={() => openPage("engines")}/>
      <div className="production-analysis"><button className="sek" type="button" onClick={() => signal("analysis-pick")}>
        {({de:"Song analysieren",fr:"Analyser le morceau",it:"Analizza brano",es:"Analizar canción",pt:"Analisar música"} as Record<string,string>)[locale] || "Analyze song"}
      </button>{analysis?.values.analysis_source ? <span className="small">{String((analysis.values.analysis_source as {title?:string;name?:string}).title || (analysis.values.analysis_source as {name?:string}).name || "")}</span> : null}</div>
    </section>
    <GenerationForm analysis={analysis} selection={selected} reference={ref} onSelectionChange={select} settingsBlocked={false} onPreferencesFlush={f => { flush.current = f; }}/>
  </main>;
  if (mode === "remix") return <main className="production-form">
    <section className="production-model-tools" aria-label={t("settings_page_models")}>
      <label className="field"><span className="lbl">{t("settings_page_models")}</span><select value={variants.options.find(o => o.selection.synthesis === variants.selection?.synthesis && o.selection.language === variants.selection?.language)?.value || ""}
        onChange={e => setRemix(variants.options.find(o => o.value === e.target.value)?.selection)}>{variants.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <button className="sek" onClick={() => openPage("models")}>{t("models_add")}</button>
    </section>
    <RemixForm song={song} selection={variants.selection} folder={song?.folder_id || ""} blocked={!variants.selection}/>
  </main>;
  if (mode === "mix" && (job || song && !projects)) return <main className="mixer-view">
    {job ? <StemMixer job={job} active onBack={goProjects} onClose={close} onOpenProject={openMix} onOpenModels={() => guard.leave(()=>{guard.setDirty(false);openPage("models");})} onDirtyChange={guard.setDirty} onNewSeparation={() => separate({source:job.source})}/> :
      song && <SongMixer song={song} active onProject={openMix} onBack={goProjects} onClose={close} onSeparate={() => separate({song})}/>}
  </main>;
  return <StemStudio inline request={mode==="mix"?{projects:true}:source} open close={close} onMixer={openMix} onOpenEngines={()=>openPage("engines")} onOpenModels={()=>openPage("stems")}/>;
}
function Panel(){
 const {t}=useI18n();const settings=useQuery(settingsQuery()),song=useQuery({queryKey:["song",sourceId],queryFn:()=>backend.song(sourceId),enabled:!!sourceId});
 useEffect(()=>{signal("ready");},[]);
 if(settings.error||song.error)return <p className="err" role="alert">{String(settings.error||song.error)}</p>;
 if(!settings.data||sourceId&&!song.data)return <p role="status">{t("desktop_checking")}</p>;
 return <Workspace settings={settings.data} song={song.data}/>;
}
if(shellOrigin){
 void pollEvents();
 createRoot(document.querySelector("#root")!).render(<Failure><QueryClientProvider client={client}><I18nProvider><EventBridge><PlayerProvider><GenerationAdmissionProvider><Panel/></GenerationAdmissionProvider></PlayerProvider></EventBridge></I18nProvider></QueryClientProvider></Failure>);
}
