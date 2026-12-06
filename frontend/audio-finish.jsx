import {wavInfo} from "./wav-input.js";
const words={
  de:["Rauschen mindern","Rauschprofil wird gesucht …","Bearbeitung","Original","Bearbeitet","WAV-Kopie speichern","Keine eindeutige Rauschstelle gefunden. Spiele eine Stelle mit möglichst reinem Rauschen an und verwende sie als Probe.","Rauschprobe ab Abspielposition","Rauschprobe bei","Audio konnte nicht bearbeitet werden.","Kopie gespeichert","Abbrechen","Kopie konnte nicht gespeichert werden."],
  en:["Reduce hiss","Finding a noise profile …","Processing","Original","Processed","Save WAV copy","No reliable noise sample found. Seek to a passage containing only hiss and use it as the noise sample.","Use noise at playhead","Noise sample at","Could not process the audio.","Copy saved","Cancel","Could not save the copy."],
  fr:["Atténuer le souffle","Recherche du profil de bruit …","Traitement","Original","Traité","Enregistrer une copie WAV","Aucun échantillon de bruit fiable. Placez la lecture sur un passage contenant uniquement du souffle.","Utiliser le bruit à cette position","Échantillon à","Échec du traitement audio.","Copie enregistrée","Annuler","Échec de l’enregistrement."],
  es:["Reducir el siseo","Buscando una muestra de ruido …","Procesando","Original","Procesado","Guardar copia WAV","No se encontró una muestra fiable. Busca un pasaje que contenga solo ruido.","Usar el ruido en esta posición","Muestra de ruido en","No se pudo procesar el audio.","Copia guardada","Cancelar","No se pudo guardar la copia."],
  it:["Riduci il fruscio","Ricerca del profilo di rumore …","Elaborazione","Originale","Elaborato","Salva copia WAV","Nessun campione affidabile. Cerca un punto che contenga solo fruscio.","Usa il rumore in questa posizione","Campione a","Elaborazione audio non riuscita.","Copia salvata","Annulla","Impossibile salvare la copia."],
  pt:["Reduzir o chiado","Buscando uma amostra de ruído …","Processando","Original","Processado","Salvar cópia WAV","Nenhuma amostra confiável. Procure um trecho contendo apenas chiado.","Usar ruído nesta posição","Amostra em","Falha ao processar o áudio.","Cópia salva","Cancelar","Falha ao salvar a cópia."]
};
const labels=locale=>words[locale]||words.en;
async function saveCopy(blob,title){
  const name=(title||"Song").replace(/[<>:"/\\|?*\x00-\x1f]/g," ").trim().slice(0,100)+" - Master.wav";
  if(window.showSaveFilePicker){
    try{
      const handle=await window.showSaveFilePicker({id:"sioni-audio-master",startIn:"music",suggestedName:name,types:[{description:"WAV",accept:{"audio/wav":[".wav"]}}]});
      const stream=await handle.createWritable();
      try{await stream.write(blob);await stream.close();}catch(e){await stream.abort().catch(()=>{});throw e;}
      return true;
    }catch(e){if(e.name==="AbortError")return false;if(!["SecurityError","NotSupportedError"].includes(e.name))throw e;}
  }
  const link=document.createElement("a"), url=URL.createObjectURL(blob);
  try{link.href=url;link.download=name;document.body.append(link);link.click();}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  return true;
}
export function audioFinishTools(React,Dialog,backend){
  const {useEffect,useRef,useState}=React;
  function FinishButton({song,library}){
    if(song?.status!=="done" || song.audio_missing || !(song.file||song.path))return null;
    return <button type="button" className="sek mini" onClick={()=>library.openFinish(song)}>{labels(library.locale)[0]}</button>;
  }
  function Finish({song,library,close}){
    const t=labels(library.locale), media=useRef(null), source=useRef(null), worker=useRef(null), revision=useRef(0), pendingSeek=useRef(null);
    const [stage,setStage]=useState("load"), [percent,setPercent]=useState(0), [urls,setUrls]=useState(["",""]);
    const [selected,select]=useState(0), [profile,setProfile]=useState(0), [saved,setSaved]=useState(""), [writing,setWriting]=useState(false);
    const objects=useRef([]), result=useRef(null);
    function url(blob){const value=URL.createObjectURL(blob);objects.current.push(value);return value;}
    function compare(which){
      if(selected===which)return;
      const player=media.current;
      pendingSeek.current=player?{time:player.currentTime,playing:!player.paused}:null;
      select(which);
    }
    function ready(){
      const last=pendingSeek.current, audio=media.current;
      pendingSeek.current=null;
      if(last && audio){audio.currentTime=Math.min(last.time,audio.duration||last.time);if(last.playing)audio.play().catch(()=>{});}
    }
    async function process(blob,manual,token){
      setStage("load");setSaved("");setPercent(0);
      try{
        const bytes=await blob.arrayBuffer();
        if(token!==revision.current)return;
        const info=wavInfo(bytes);
        let payload, transfer;
        if(info){
          payload={info,bytes,rate:info.rate,manual};transfer=[bytes];
        }else{
          const pcm=await new OfflineAudioContext(1,1,48000).decodeAudioData(bytes);
          if(token!==revision.current)return;
          if(pcm.numberOfChannels>2)throw Error();
          const channels=Array.from({length:pcm.numberOfChannels},(_,c)=>pcm.getChannelData(c).slice());
          payload={channels,rate:pcm.sampleRate,manual};transfer=channels.map(c=>c.buffer);
        }
        const job=new Worker("/assets/lyric-align.worker-B36UrGBb.js?finishAudio=1&v=0126",{type:"module"});
        worker.current=job;
        function stop(){job.terminate();if(worker.current===job)worker.current=null;}
        job.onerror=()=>{stop();if(token===revision.current)setStage("error");};
        job.onmessage=({data})=>{
          if(token!==revision.current){stop();return;}
          if("progress" in data){setStage("work");setPercent(data.progress);return;}
          stop();
          if(!data.wav){setStage(data.noProfile?"empty":"error");return;}
          result.current=new Blob([data.wav],{type:"audio/wav"});
          const processed=url(result.current);
          setUrls(current=>[current[0],processed]);setProfile(data.seconds);setStage("ready");
        };
        job.postMessage(payload,transfer);
      }catch{if(token===revision.current)setStage("error");}
    }
    useEffect(()=>{
      const token=++revision.current;
      (async()=>{
        try{
          const bytes=await backend.songAudio(song.id);
          if(token!==revision.current)return;
          const blob=new Blob([Array.isArray(bytes)?new Uint8Array(bytes):bytes]);
          source.current=blob;setUrls([url(blob),""]);await process(blob,null,token);
        }catch{if(token===revision.current)setStage("error");}
      })();
      return ()=>{++revision.current;worker.current?.terminate();media.current?.pause();for(const obj of objects.current)URL.revokeObjectURL(obj);objects.current=[];};
    },[song.id]);
    const busy=stage==="load"||stage==="work";
    return <Dialog open title={t[0]} onClose={close} className="studio-action-dialog">
      <h3>{t[0]}</h3><div>{song.title||song.caption||song.file}</div>
      {urls[0]&&<audio controls ref={media} src={urls[selected]} onLoadedMetadata={ready} style={{width:"100%",marginBlock:8}}/>}
      {stage==="ready"&&<div className="model-buttons">{[t[3],t[4]].map((label,i)=><button type="button" key={i} className={selected===i?"aktion":"sek"} aria-pressed={selected===i} onClick={()=>compare(i)}>{label}</button>)}</div>}
      <p role="status">{stage==="load"?t[1]:stage==="work"?t[2]+" "+percent+" %":stage==="empty"?t[6]:stage==="error"?t[9]:t[8]+" "+profile.toLocaleString(library.locale,{maximumFractionDigits:2})+" s"}</p>
      {stage==="empty"&&source.current&&<button type="button" className="sek" onClick={()=>{const time=media.current?.currentTime||0;media.current?.pause();process(source.current,time,++revision.current);}}>{t[7]}</button>}
      <div className="genre-dialog-actions">
        {stage==="ready"&&<button type="button" className="aktion" disabled={writing} onClick={async()=>{setWriting(true);try{if(await saveCopy(result.current,song.title||song.file))setSaved(t[10]);}catch{setSaved(t[12]);}finally{setWriting(false);}}}>{t[5]}</button>}
        <button type="button" className="sek" onClick={close}>{busy?t[11]:library.text.close}</button>
      </div>{saved&&<p role="status">{saved}</p>}
    </Dialog>;
  }
  return {FinishButton,Finish};
}
