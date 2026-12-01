import {productionWords} from "./production-labels.js";
import {activeIntervals,lineAt,sungText,formatStamp} from "./lyric-timeline.js";

const labels={
  de:["Markierung","Nach Zeitmarken","Klassisch (geschätzt)","Zeitmarken","Zeitmarken werden aus der Aufnahme ermittelt …", (n,total)=>`Zeitmarken für ${n} von ${total} Zeilen`,"Zeitmarken werden nach der Musikgenerierung ermittelt."],
  en:["Highlighting","By timestamp","Classic (estimated)","Timestamps","Finding timestamps in the recording …",(n,total)=>`Timestamps for ${n} of ${total} lines`,"Timing will start after music generation."],
  fr:["Surlignage","Selon les repères","Classique (estimé)","Repères","Recherche des repères dans l’enregistrement …",(n,total)=>`Repères pour ${n} lignes sur ${total}`,"Les repères seront recherchés après la génération."],
  es:["Resaltado","Por marcas de tiempo","Clásico (estimado)","Marcas de tiempo","Buscando marcas de tiempo en la grabación …",(n,total)=>`Marcas para ${n} de ${total} líneas`,"La sincronización empezará después de generar la música."],
  it:["Evidenziazione","In base ai tempi","Classico (stimato)","Tempi","Ricerca dei tempi nella registrazione …",(n,total)=>`Tempi per ${n} righe su ${total}`,"La sincronizzazione inizierà dopo la generazione."],
  pt:["Destaque","Por marcas de tempo","Clássico (estimado)","Marcas de tempo","A procurar marcas na gravação …",(n,total)=>`Marcas para ${n} de ${total} linhas`,"A sincronização começa depois da geração."]
};
const stampKey="sioni-lyrics-show-timestamps:v1";
const modeKey="sioni-lyrics-highlight-mode:v1";
const preferenceEvent="sioni-lyrics-display";
function readPreference(key) {
  try {return localStorage.getItem(key);} catch {return null;}
}
let showStamps=readPreference(stampKey)!=="off", mode=readPreference(modeKey)==="classic"?"classic":"observed";
function updatePreference(key,value) {
  if(key===stampKey) showStamps=value!=="off";
  if(key===modeKey) mode=value==="classic"?"classic":"observed";
}
function writePreference(key,value) {
  updatePreference(key,value);
  try {localStorage.setItem(key,value);} catch {}
  window.dispatchEvent(new Event(preferenceEvent));
}
function subscribe(update) {
  const sync=e=>{
    if(e.key===null || e.key===stampKey || e.key===modeKey){
      updatePreference(stampKey,readPreference(stampKey));updatePreference(modeKey,readPreference(modeKey));update();
    }
  };
  window.addEventListener(preferenceEvent,update);window.addEventListener("storage",sync);
  return ()=>{window.removeEventListener(preferenceEvent,update);window.removeEventListener("storage",sync);};
}
const getMode=()=>mode,getShowStamps=()=>showStamps;
export function stampControl(React){
  return function StampControl({locale}){
    const show=React.useSyncExternalStore(subscribe,getShowStamps);
    const selected=React.useSyncExternalStore(subscribe,getMode);
    const m=labels[locale]||labels.en;
    return <span className="lyric-display-options">
      <select aria-label={m[0]} value={selected} onChange={e=>writePreference(modeKey,e.target.value)}>
        <option value="observed">{m[1]}</option><option value="classic">{m[2]}</option>
      </select>
      <label className="lyric-stamp-toggle"><input type="checkbox" checked={show} onChange={e=>writePreference(stampKey,e.target.checked?"on":"off")}/>{m[3]}</label>
    </span>;
  };
}

export function timedLyrics(React,useManual,follow) {
  return function TimedLyrics({song,text,locale,t,clock,playingId,query,queueBusy,parse,align,getTimes,classicTimeline,recordedDuration}) {
    const original=React.useMemo(()=>parse(text),[text,parse]);
    const manual=useManual(song,text,original);
    const selected=React.useSyncExternalStore(subscribe,getMode);
    const classic=selected==="classic";
    const show=React.useSyncExternalStore(subscribe,getShowStamps);
    const needs=original.some((r,i)=>sungText(r.text) && (!Number.isFinite(r.start)||!Number.isFinite(r.end)) && !(Number.isFinite(manual?.[i]?.start)&&Number.isFinite(manual[i].end)));
    const eligible=needs && !song.audio_missing && song.status==="done";
    const available=queueBusy===false || playingId===song.id;
    const [active,setActive]=React.useState(null);
    const key=JSON.stringify([song.id,song.file,song.finished_at,text]);
    React.useEffect(()=>{
      if(!eligible || !available)return;
      const timer=setTimeout(()=>setActive(key),350);
      return ()=>clearTimeout(timer);
    },[key,eligible,available]);
    const enabled=eligible && available && active===key;
    // Both modes share one transcription, even if the user switches while it is running.
    const words=query({queryKey:["lyrics-observations-v3",song.id,song.finished_at,song.file],
      queryFn:({signal})=>getTimes(song,signal),enabled,subscribed:enabled,staleTime:Infinity,retry:false,networkMode:"always"});
    const matchEnabled=enabled && !!words.data?.length;
    const timing=query({queryKey:["lyrics-matches-v3",song.id,song.finished_at,song.file,text,selected],
      queryFn:({signal})=>align(original,words.data,signal,classic),enabled:matchEnabled,subscribed:matchEnabled,staleTime:Infinity,retry:false,networkMode:"always"});
    const duration=React.useSyncExternalStore(clock.subscribe,()=>clock.duration(song.id)) || recordedDuration;
    const rows=React.useMemo(()=>{
      const aligned=timing.data||original;
      const merged=manual?aligned.map((r,i)=>{
        const m=manual[i];if(!Number.isFinite(m?.start))return r;
        const end=m.end??(Number.isFinite(r.end) && r.start<=m.start+1 && r.end>m.start?r.end:undefined);
        return {...r,start:m.start,end};
      }):aligned;
      let last=merged.length-1;
      while(last>=0 && !merged[last].text.trim())last--;
      const row=merged[last];
      const authored=Number.isFinite(manual?.[last]?.start)||Number.isFinite(original[last]?.start);
      if(authored && row && sungText(row.text) && Number.isFinite(row.start) && row.end==null && duration>row.start) {
        const bounded=merged.slice();bounded[last]={...row,end:duration};return bounded;
      }
      return merged;
    },[original,timing.data,manual,duration]);
    const spans=React.useMemo(()=>{
      const complete=original.every((r,i)=>!sungText(r.text)||Number.isFinite(r.start)||Number.isFinite(manual?.[i]?.start));
      return classic && !complete ? classicTimeline(rows,duration) : activeIntervals(rows);
    },[classic,classicTimeline,rows,duration,original,manual]);
    const byLine=React.useMemo(()=>new Map(spans.map(cue=>[cue.index,cue])),[spans]);
    const current=React.useSyncExternalStore(clock.subscribe,()=>playingId===song.id?lineAt(spans,clock.read(song.id)):-1);
    const box=React.useRef(null);
    React.useEffect(()=>{
      const list=box.current,node=list?.children[current];
      if(!node || !list.clientHeight || !follow())return;
      const margin=Math.min(32,list.clientHeight/5),offset=node.offsetTop-list.scrollTop;
      if(offset>=margin && offset+node.offsetHeight<=list.clientHeight-margin)return;
      const top=Math.max(0,node.offsetTop-(list.clientHeight-node.offsetHeight)/2);
      const jump=Math.abs(top-list.scrollTop)>list.clientHeight || matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollTo({top,behavior:jump?"instant":"smooth"});
    },[song.id,current]);
    const m=labels[locale]||labels.en, total=rows.filter(r=>sungText(r.text)).length;
    const failed=words.isError?words:timing.isError?timing:null;
    const status=classic || !eligible || spans.length===total?"":words.isFetching||timing.isFetching?m[4]:queueBusy&&!available?m[6]:words.isSuccess && !failed?m[5](spans.length,total):"";
    return <div className="lyrics-pane">
      {manual && <span className="small lyrics-status">{productionWords(locale).manual}</span>}
      {status && <span className="small lyrics-status" role="status">{status}</span>}
      <div className={"synced-lyrics sioni-timed-lyrics"+(show?"":" stamps-hidden")} ref={box} tabIndex={0} aria-label={t("lyrics")}>
        {rows.map((r,i)=>{
          const cue=byLine.get(i),start=cue?.start??r.start;
          const estimated=classic && !Number.isFinite(original[i]?.start) && !Number.isFinite(manual?.[i]?.start);
          return <div key={i} className={current===i?"current":undefined} aria-current={current===i?"true":undefined}>
            <span>{r.text||"\u00a0"}</span>
            {show && Number.isFinite(start) && sungText(r.text) && <time dateTime={"PT"+start+"S"}>{estimated?"≈ ":""}{formatStamp(start)}</time>}
          </div>;
        })}
      </div>
      {!classic && eligible && failed && <p className="small" role="status">{t("lyric_sync_failed")} <button type="button" className="sek mini" onClick={()=>failed.refetch()}>{t("retry")}</button></p>}
    </div>;
  };
}
