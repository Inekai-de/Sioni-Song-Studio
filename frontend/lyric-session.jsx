import {writeWork} from "./category-store.js";
import {matchLyrics,sung,validMarks} from "./workbench.js";
import {clock} from "./audition.jsx";

const stamp = seconds => clock(seconds) + "." + String(Math.floor((seconds%1)*100)).padStart(2,"0");
const precision = value => Math.round(value*1000)/1000;
export async function alignInWorker(lines, words, signal, createWorker, classic=false) {
  signal.throwIfAborted();
  const worker = createWorker();
  let stop;
  try {
    return await new Promise((resolve,reject) => {
      stop = () => reject(signal.reason);
      signal.addEventListener("abort",stop,{once:true});
      worker.onmessage = event => resolve(event.data);
      worker.onerror = () => reject(new Error("lyric_sync_failed"));
      worker.postMessage({lines,words,classic});
    });
  } finally {
    signal.removeEventListener("abort",stop);
    worker.terminate();
  }
}

export function lyricSession(React,Dialog,backend) {
  const {useRef,useState,useEffect} = React;
  return function Sync({song,text,lines,saved,initialTime,t,close}) {
    const rows=React.useMemo(()=>lines.map(({text},index)=>({text,index})).filter(row=>sung(row.text)),[lines]);
    const initial=matchLyrics(saved,song,text)?.marks || {};
    const [marks,setMarks]=useState(initial), [selected,select]=useState(()=>rows.find(row=>!initial[row.index])?.index ?? rows[0]?.index);
    const [dirty,setDirty]=useState(false),[confirm,setConfirm]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
    const [url,setUrl]=useState(""),[length,setLength]=useState(0),[fatal,setFatal]=useState(false),[tick,setTick]=useState(0);
    const audio=useRef(null), panel=useRef(null), list=useRef(null), undo=useRef([]), lastTapped=useRef(null);
    const rowNumber=rows.findIndex(row=>row.index===selected);
    useEffect(()=>{
      let live=true, objectUrl="";
      backend.songAudio(song.id).then(bytes=>{
        if(!live)return;objectUrl=URL.createObjectURL(new Blob([bytes],{type:song.file?.toLowerCase().endsWith(".wav")?"audio/wav":""}));setUrl(objectUrl);
      }).catch(()=>{if(live)setFatal(true);});
      const element=audio.current;
      return ()=>{live=false;if(element){element.pause();element.removeAttribute("src");element.load();}if(objectUrl)URL.revokeObjectURL(objectUrl);};
    },[song.id]);
    useEffect(()=>{
      const box=list.current, row=box?.querySelector('[aria-current="true"]');
      if(!box || !row)return;
      if(row.offsetTop<box.scrollTop || row.offsetTop+row.offsetHeight>box.scrollTop+box.clientHeight)
        box.scrollTop=Math.max(0,row.offsetTop-box.clientHeight/2);
    },[selected]);
    function change(next,following=selected) {
      if(!validMarks(next,length || Infinity)) {setError(t.timingInvalid);setTick(n=>n+1);return false;}
      undo.current.push({marks,selected});if(undo.current.length>80)undo.current.shift();
      setMarks(next);select(following);setDirty(true);setConfirm("");setError("");setTick(n=>n+1);return true;
    }
    function tap() {
      if(!length || fatal || selected==null || !audio.current || busy)return;
      const start=precision(audio.current.currentTime), prev=marks[selected];
      const point={start,...(prev?.end!=null ? {end:prev.end} : {})};
      if(change({...marks,[selected]:point},rows[rowNumber+1]?.index ?? selected)) lastTapped.current=selected;
    }
    const focusTap=()=>panel.current?.querySelector(".work-tap")?.focus({preventScroll:true});
    function endLine() {
      const id=lastTapped.current ?? selected;
      if(!marks[id] || !audio.current)return;
      if(change({...marks,[id]:{...marks[id],end:precision(audio.current.currentTime)}}))focusTap();
    }
    function undoMark() {
      const prior=undo.current.pop();if(!prior)return;
      setMarks(prior.marks);select(prior.selected);lastTapped.current=null;focusTap();
      setDirty(JSON.stringify(prior.marks)!==JSON.stringify(initial));setError("");setConfirm("");setTick(n=>n+1);
    }
    const tapRef=useRef(tap);tapRef.current=tap;
    useEffect(()=>{
      const onKey=e=>{
        if(e.code!=="Space" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !panel.current?.closest("dialog")?.open)return;
        const target=e.target;
        if(target.closest?.("input,textarea,select,[contenteditable=true]") || target.closest?.("button") && !target.closest(".work-tap,.work-lyric-row"))return;
        e.preventDefault();e.stopPropagation();if(!e.repeat)tapRef.current();
      };
      document.addEventListener("keydown",onKey,true);return()=>document.removeEventListener("keydown",onKey,true);
    },[]);
    function askClose() {if(dirty && confirm!=="leave"){setConfirm("leave");return;}close();}
    async function save(reset=false) {
      if(busy)return;setBusy(true);setError("");
      try{
        await writeWork("manualLyrics",song.id,reset?null:{songId:song.id,file:song.file,finished:song.finished_at,text,marks});
        close();
      }catch{setError(t.ioError);setBusy(false);}
    }
    function enterTime(field,input) {
      if(selected==null)return;
      const previous=marks[selected];
      if(!input.trim()) {
        if(field==="end" && previous?.end!=null)change({...marks,[selected]:{start:previous.start}});
        return;
      }
      const value=precision(Number(input));
      if(previous?.[field]===value)return;
      change({...marks,[selected]:{...previous,[field]:value}});
    }
    const point=marks[selected], count=Object.keys(marks).length;
    return <Dialog open title={t.sync} onClose={askClose} busy={busy} className="studio-action-dialog work-dialog work-sync">
      <div ref={panel}>
        <h2>{t.sync}</h2><p className="work-context">{song.title || song.caption}</p><p>{t.syncHint}</p>
        <audio ref={audio} controls preload="auto" src={url || undefined} onLoadedMetadata={e=>{const el=e.currentTarget;
          if(!Number.isFinite(el.duration)||el.duration<=0){setFatal(true);return;}setLength(el.duration);el.currentTime=Math.min(initialTime||0,el.duration);}}
          onError={()=>{if(url)setFatal(true);}}/>
        {!length && !fatal && <p role="status">{t.loading}</p>}
        {fatal && <p role="alert">{t.audioError}</p>}
        <div className="work-line-list" ref={list} aria-label={t.line}>{rows.map((row,i)=>
          <button type="button" className="work-lyric-row" aria-current={selected===row.index ? "true" : undefined} key={row.index}
            onClick={()=>{select(row.index);lastTapped.current=null;setError("");setTick(n=>n+1);}}>
            <span>{i+1}</span><span>{row.text}</span><time>{marks[row.index] ? stamp(marks[row.index].start) : "–"}</time>
          </button>)}</div>
        <div className="work-actions">
          <button type="button" className="aktion work-tap" disabled={!length||busy||fatal} onClick={tap}>{t.tap} <kbd>␣</kbd></button>
          <button type="button" className="sek" disabled={!marks[lastTapped.current ?? selected]||!length||busy} onClick={endLine}>{t.end}</button>
          <button type="button" className="sek" disabled={!undo.current.length||busy} onClick={undoMark}>{t.undo}</button>
        </div>
        <div className="work-actions work-time-edit" key={selected+":"+tick}>
          <span>{t.line} {rowNumber+1}</span>
          <label>{t.start} (s)<input type="number" step=".01" min="0" max={length} disabled={!length||busy} defaultValue={point?.start ?? ""} onBlur={e=>enterTime("start",e.target.value)}/></label>
          <label>{t.endAt} (s)<input type="number" step=".01" min="0" max={length} disabled={!point||busy} defaultValue={point?.end ?? ""} onBlur={e=>enterTime("end",e.target.value)}/></label>
          <button type="button" className="sek mini" disabled={!point||!length} onClick={()=>{audio.current.currentTime=point.start;focusTap();}}>{t.listenHere}</button>
          <button type="button" className="sek mini" disabled={!point||busy} onClick={()=>{const next={...marks};delete next[selected];lastTapped.current=null;change(next);}}>{t.removeMark}</button>
        </div>
        <p className="small" role="status">{count} / {rows.length} {t.marked}</p>
        {error && <p role="alert">{error}</p>}
        <div className="genre-dialog-actions">
          {saved && <button type="button" className="sek" disabled={busy} onClick={()=>confirm==="reset"?save(true):setConfirm("reset")}>{confirm==="reset" ? t.confirmReset : t.resetMarks}</button>}
          <button type="button" className="sek" disabled={busy} onClick={askClose}>{confirm==="leave" ? t.leave : t.close}</button>
          <button type="button" className="aktion" disabled={!dirty||!count||busy||!!error} onClick={()=>save()}>{t.save}</button>
        </div>
      </div>
    </Dialog>;
  };
}
