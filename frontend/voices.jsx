import {expectedDirectories,lastDirectory,recoverVoices,removeVoice,renameVoice} from "./voice-files.js";
import {productionWords} from "./production-labels.js";
import {voiceWords} from "./voice-labels.js";

const events=typeof BroadcastChannel==="function"?new BroadcastChannel("sioni-song-voice-changes"):null;
const changed=()=>events?.postMessage("changed");

function message(error,words){
  const reason=String(error?.message||error);
  if(reason.includes("sioni_voice_busy")||reason.includes("sioni_voice_pending"))return words.busy;
  if(reason.includes("sioni_voice_missing"))return words.missing;
  if(reason.includes("sioni_voice_folder")||error?.name==="NotFoundError")return words.folder;
  if(reason.includes("sioni_voice_unavailable"))return words.unavailable;
  if(error?.name==="NotAllowedError")return words.grant;
  return words.error;
}

export function voiceTools(React,Dialog,backend){
  const {useEffect,useRef,useState}=React;
  function useVoiceUpdates(refresh){
    const latest=useRef(refresh);latest.current=refresh;
    useEffect(()=>{
      let alive=true;
      const update=()=>{if(alive)latest.current();};
      const reconcile=()=>recoverVoices(backend).then(recovered=>{if(recovered)update();}).catch(()=>{});
      reconcile();
      events?.addEventListener("message",update);
      window.addEventListener("focus",reconcile);
      return ()=>{alive=false;events?.removeEventListener("message",update);window.removeEventListener("focus",reconcile);};
    },[]);
  }
  function VoiceEdit({voice,locale,onSaved,onRemoved,stopPlayer}){
    const w=voiceWords(locale),t=productionWords(locale);
    const [open,setOpen]=useState(false),[name,setName]=useState(""),[confirm,setConfirm]=useState(false);
    const [error,setError]=useState(""),[busy,setBusy]=useState(false),[grant,setGrant]=useState(null),[roots,setRoots]=useState([]);
    const [useOther,setOther]=useState(false),lock=useRef(false);
    useEffect(()=>{
      if(!open)return;
      let alive=true;
      Promise.all([lastDirectory(),expectedDirectories(backend)]).then(([dir,paths])=>{
        if(alive){setGrant(dir||null);setRoots(paths);}
      }).catch(()=>{if(alive)setError(w.error);});
      return ()=>{alive=false;};
    },[open]);
    if(!voice)return null;
    function show(){stopPlayer();setName(voice.name);setError("");setConfirm(false);setOther(false);setOpen(true);}
    async function commit(deleting){
      if(lock.current)return;
      lock.current=true;setBusy(true);setError("");
      try{
        if(deleting){
          await removeVoice(backend,voice.id,useOther?null:grant,roots);
          onRemoved(voice.id);
        }else{
          await renameVoice(backend,voice.id,name);
          onSaved({...voice,name:name.trim()});
        }
        changed();setOpen(false);
      }catch(e){
        if(e?.name!=="AbortError")setError(message(e,w));
        if(String(e).includes("sioni_voice_folder")||e?.name==="NotAllowedError")setOther(true);
      }finally{lock.current=false;setBusy(false);}
    }
    return <>
      <button type="button" className="sek voice-edit-button" title={w.edit} aria-label={w.edit} onClick={show}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m14.5 5.5 4 4M4 20l4.4-1 11-11a2.8 2.8 0 0 0-4-4l-11 11z"/></svg>
        <span>{w.edit}</span></button>
      {open&&<Dialog open busy={busy} title={w.edit} onClose={()=>setOpen(false)} className="studio-action-dialog voice-editor">
        <h2>{w.edit}</h2>
        {confirm?<><p className="voice-delete-name">{voice.name}</p><p>{w.confirmText}</p>
          {(!grant||useOther)&&<p className="small">{w.grant} {roots[0]&&<span className="voice-directory">{roots[0]}</span>}</p>}
        </>:<label className="field"><span className="lbl">{w.name}</span><input autoFocus maxLength={60} value={name} disabled={busy}
          onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(name.trim())commit(false);}}}/></label>}
        {error&&<p className="small err" role="alert">{error}</p>}
        {confirm&&useOther&&<button type="button" className="sek" disabled={busy} onClick={async()=>{
          try{
            const path=await window.__TAURI_INTERNALS__.invoke("plugin:dialog|open",{options:{directory:true,multiple:false,title:w.otherFolder,defaultPath:roots[0]}});
            if(typeof path==="string"){setRoots([path,...roots.filter(p=>p!==path)]);setError("");}
          }catch(e){setError(message(e,w));}
        }}>{w.otherFolder}</button>}
        <div className="genre-dialog-actions">
          {confirm?<><button type="button" className="sek" disabled={busy} onClick={()=>{setConfirm(false);setError("");}}>{w.keep}</button>
            <button type="button" className="sek genre-delete" disabled={busy||!roots.length} onClick={()=>commit(true)}>{w.confirm}</button></>:
            <><button type="button" className="sek genre-delete" disabled={busy} onClick={()=>{setError("");setConfirm(true);}}>{w.remove}</button>
              <button type="button" className="sek" disabled={busy} onClick={()=>setOpen(false)}>{t.cancel}</button>
              <button type="button" className="aktion" disabled={busy||!name.trim()||name.trim()===voice.name} onClick={()=>commit(false)}>{t.save}</button></>}
        </div>
      </Dialog>}
    </>;
  }
  function VoiceIntake({locale,tr,useRecorder,onClose,onSaved}){
    const w=voiceWords(locale),t=productionWords(locale);
    const [name,setName]=useState(""),[draft,setDraft]=useState(null),[audio,setAudio]=useState("");
    const [busy,setBusy]=useState(false),[error,setError]=useState(""),[studio,setStudio]=useState(null),[profile,setProfile]=useState("");
    const block=useRef(false),alive=useRef(true),field=useRef(null),audition=useRef(null);
    useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
    useEffect(()=>{
      if(!draft){setAudio("");return;}
      const url=URL.createObjectURL(draft);setAudio(url);field.current?.focus();
      return ()=>URL.revokeObjectURL(url);
    },[draft]);
    const recorder=useRecorder(async wav=>{if(alive.current){setStudio(null);setDraft(wav);setError("");}},setError,busy,"voice");
    const locked=busy||recorder.active||recorder.busy;
    async function run(fn){
      if(block.current)return;block.current=true;setBusy(true);setError("");
      try{const result=await fn();if(result&&alive.current){onSaved(result);changed();}}
      catch(e){if(alive.current)setError(String(e?.message||e));}
      finally{block.current=false;if(alive.current)setBusy(false);}
    }
    function source(value){if(value){setStudio(value);setProfile(value.voices[0]?.id||"");}}
    return <Dialog open busy={busy||recorder.busy} title={tr("voice_add")} onClose={onClose} className="studio-action-dialog voice-import">
      <h2>{tr("voice_add")}</h2>
      <label className="field"><span className="lbl">{w.name}</span><input ref={field} maxLength={60} value={name} disabled={locked}
        placeholder={tr("voice_my_recording")} onChange={e=>setName(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(draft&&name.trim()&&!locked)run(()=>backend.saveVoiceRecording(name.trim(),draft));}}}/></label>
      {draft?<><audio controls ref={audition} src={audio||undefined} aria-label={tr("voice_listen")}/>
        <div className="voice-source-buttons"><button type="button" className="sek" disabled={busy||recorder.busy} onClick={()=>{
          audition.current?.pause();setError("");
          if(recorder.active)recorder.stop();else recorder.start();
        }}>{recorder.active?tr("voice_stop")+" · "+recorder.seconds+" s":w.again}</button></div></>:
        <><p className="small">{tr("voice_reference_hint")}</p>
          <div className="voice-source-buttons">
            <button type="button" className="sek" disabled={busy||recorder.busy} onClick={()=>{setError("");if(recorder.active)recorder.stop();else recorder.start();}}>
              {recorder.active?tr("voice_stop")+" · "+recorder.seconds+" s":tr("voice_record")}</button>
            <button type="button" className="sek" disabled={locked} onClick={()=>run(()=>backend.pickVoiceAudio(name.trim()))}>{tr("voice_file")}</button>
            <button type="button" className="sek" disabled={locked} onClick={()=>run(async()=>{source(await backend.studioVoices());})}>Sioni Voice Studio</button>
          </div>
          {studio&&<div className="field">{studio.voices.length?<label className="field">{tr("own_voices")} · Sioni Voice Studio
            <select id="studio-profile" disabled={locked} value={profile} onChange={e=>setProfile(e.target.value)}>{studio.voices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>:
            <span className="small">{tr("voice_studio_empty")}</span>}
            <div className="voice-source-buttons"><button type="button" className="sek" disabled={locked} onClick={()=>run(async()=>{source(await backend.pickStudioVoices());})}>{tr("voice_package")}</button>
              {profile&&<button type="button" className="aktion" disabled={locked} onClick={()=>run(()=>backend.importStudioVoice(profile,studio.token,name.trim()))}>{tr("voice_use")}</button>}
            </div></div>}
        </>}
      {error&&<p className="small err" role="alert">{tr(error)}</p>}
      {(busy||recorder.busy)&&<p className="small" role="status">{tr("voice_processing")}</p>}
      <div className="genre-dialog-actions">
        <button type="button" className="sek" disabled={busy||recorder.busy} onClick={onClose}>{draft?t.cancel:tr("desktop_close")}</button>
        {draft&&<button type="button" className="aktion" disabled={locked||!name.trim()} onClick={()=>run(()=>backend.saveVoiceRecording(name.trim(),draft))}>{w.save}</button>}
      </div>
    </Dialog>;
  }
  return {VoiceIntake,VoiceEdit,useVoiceUpdates};
}
