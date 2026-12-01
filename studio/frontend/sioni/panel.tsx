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
  const [mode,setMode]=useState(panelMode),[page,setPage]=useState(""),[selected,select]=useState<ModelSelection|null>(()=>selectionFromSettings(settings));
  const [remix,setRemix]=useState<ModelSelection>(),[job,setJob]=useState<StemJob|null>(null),[source,setSource]=useState<StemStudioRequest>(song?{song}:{}),[projects,setProjects]=useState(false);
  const variants=useRemixModels(mode==="remix",remix,selected,settings);
  const ref=useReferenceAudio(selected),dirty=useRef(false),flush=useRef<()=>Promise<void>>(async()=>{});
  function mayLeave(){return !dirty.current||window.confirm(t("stem_discard_confirm"));}
  function close(){if(mayLeave())void flush.current().finally(()=>signal("close"));}
  useEffect(()=>{const on=(e:MessageEvent)=>{if(ownsMessage(e)&&e.data?.sioniPanel==="close-request")close();};window.addEventListener("message",on);const esc=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!document.querySelector("dialog[open]")){e.preventDefault();if(page)setPage("");else close();}};window.addEventListener("keydown",esc);return()=>{window.removeEventListener("message",on);window.removeEventListener("keydown",esc);};},[page]);
  const openMix=(item:StemJob)=>{dirty.current=false;setJob(item);setMode("mix");};
  const goProjects=()=>{if(mayLeave()){dirty.current=false;setJob(null);setProjects(true);setMode("mix");}};
  const separate=(s:StemStudioRequest)=>{if(mayLeave()){dirty.current=false;setSource(s);setMode("stems");}};
  if(page)return <><button className="sek" onClick={()=>setPage("")}>{t("back")}</button>{page==="engines"?<EnginesSettings/>:page==="stems"?<StemModelsSettings active onOpenEngines={()=>setPage("engines")}/>:<ModelManager selection={mode==="remix"?variants.selection??selected:selected} currentSelection={selected} selectionRevision={0} onUse={value=>{if(mode==="remix")setRemix(value);else select(value);setPage("");}} onOpenEngines={()=>setPage("engines")}/>}</>;
  if(mode==="queue")return <QueueView onModels={()=>setPage("models")} onEngines={()=>setPage("engines")}/>;
  if(mode==="create")return <><ModelControls selection={selected} onSelectionChange={select} onManage={()=>setPage("models")} onOpenManager={()=>setPage("models")} onOpenEngines={()=>setPage("engines")}/><button className="sek" type="button" onClick={()=>signal("analysis-pick")}>{locale==="de"?"Song analysieren":"Analyse audio"}</button>{analysis?.values.analysis_source?<span className="small"> {String((analysis.values.analysis_source as {title?:string;name?:string}).title||(analysis.values.analysis_source as {name?:string}).name||"")}</span>:null}<GenerationForm analysis={analysis} selection={selected} reference={ref} onSelectionChange={select} settingsBlocked={false} onPreferencesFlush={f=>{flush.current=f;}}/></>;
  if(mode==="remix")return <><label className="field">{t("settings_page_models")}<select value={variants.options.find(o=>o.selection.synthesis===variants.selection?.synthesis&&o.selection.language===variants.selection?.language)?.value||""} onChange={e=>setRemix(variants.options.find(o=>o.value===e.target.value)?.selection)}>{variants.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label><button className="sek" onClick={()=>setPage("models")}>{t("models_add")}</button><RemixForm song={song} selection={variants.selection} folder={song?.folder_id||""} blocked={!variants.selection}/></>;
  if(mode==="mix"&&job)return <StemMixer job={job} active onBack={goProjects} onClose={close} onOpenProject={openMix} onOpenModels={()=>setPage("models")} onDirtyChange={v=>{dirty.current=v;}} onNewSeparation={()=>separate({source:job.source})}/>;
  if(mode==="mix"&&song&&!projects)return <SongMixer song={song} active onProject={openMix} onBack={goProjects} onClose={close} onSeparate={()=>separate({song})}/>;
  return <StemStudio inline request={mode==="mix"?{projects:true}:source} open close={close} onMixer={openMix} onOpenEngines={()=>setPage("engines")} onOpenModels={()=>setPage("stems")}/>;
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
