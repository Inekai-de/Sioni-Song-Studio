import {RATE,uid,clock,duration,clamp,newProject,insertAudio,editClip,split,trim,setFade} from "./project.js";
import {listProjects,getProject,rememberProject,commit,deleteProject,openProjectFile,projectFile} from "./storage.js";
import {AudioPool,Transport,decode,peaks,renderMix} from "./audio.js";
import {Editor,initialProject,saveTarget} from "./editor.js";
import {capture} from "./record.js";
import {libraryMaster,studioRequest} from "./native.js";
import {openTool} from "../inline-studio.jsx";
import {controlTools} from "./controls.jsx";
import {timelineTools} from "./timeline.jsx";
import {monitorTools} from "./monitor.jsx";
import {studioLabels,studioName} from "./language.js";

export {studioName};
const completed=s=>s?.status==="done"&&!s.audio_missing;
const nameOf=s=>(s?.title||s?.caption||s?.file||"Audio").slice(0,160);
export function musicStudio(React,Dialog,backend){
  const {useEffect,useLayoutEffect,useState,useRef}=React;
  const {Button,Icon,Value,Mixer,Inspector}=controlTools(React),Timeline=timelineTools(React);
  const MasterMonitor=monitorTools(React);
  function StudioNavIcon(){return <Icon name="studio" size={18}/>;}
  function MusicStudio({locale,seedSong,usePauseLibrary,gate}){
    const pauseLibrary=usePauseLibrary();
    const t=studioLabels(locale);
    const [version,refresh]=React.useReducer(n=>n+1,0);
    const [error,fail]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState("");
    const [dialog,setDialog]=useState(null),[projects,setProjects]=useState([]),[songs,setSongs]=useState([]),[query,setQuery]=useState("");
    const [selected,setSelected]=useState(null),[tab,setTab]=useState("arrange"),[playing,setPlaying]=useState(false);
    const [view,setView]=useState("waveform"),monitorFrame=useRef(null);
    const [cursor,setCursor]=useState(0),[zoom,setZoom]=useState(1),[grid,setGrid]=useState(true);
    const [loopOn,setLoopOn]=useState(false),[region,setRegion]=useState({start:0,end:0});
    const [stemJobs,setStemJobs]=useState([]),[target,setTarget]=useState("file"),[overdub,setOverdub]=useState(true);
    const committing=useRef(false);
    const [measurement,setMeasurement]=useState(null),[targetLUFS,setTargetLUFS]=useState(-14);
    const [bits,setBits]=useState(24),[pct,setPct]=useState(0),[recording,setRecording]=useState(false);
    const [pendingDelete,setPendingDelete]=useState(false);
    const container=useRef(null),editor=useRef(null),pool=useRef(new AudioPool()),transport=useRef(new Transport());
    const clockRef=useRef(0),frameId=useRef(0),job=useRef(null),mounted=useRef(false),rec=useRef(null);
    const rawInput=useRef(null),projectInput=useRef(null),api=useRef(null),seedSeen=useRef(null);
    const flags=useRef({}),p=editor.current?.p,wide=Math.max(10*RATE,duration(p||{clips:[]}));
    const total=p?duration(p):0,selectedClip=p?.clips.find(c=>c.id===selected),current=editor.current;
    const loopEnd=Math.min(total,region.end||total),loopStart=Math.min(region.start,Math.max(0,loopEnd-1));
    flags.current={loopOn,start:loopStart,end:loopEnd,span:wide,pauseLibrary};
    function report(e){
      if(!mounted.current||e?.name==="AbortError")return;
      const friendly=t[e?.message]||({NotAllowedError:t.microphone,NotFoundError:t.sourceError,EncodingError:t.decode,QuotaExceededError:t.storage})[e?.name];
      fail(friendly||e?.message||String(e));
    }
    function attach(next){
      stop(false);pool.current=new AudioPool();
      editor.current=new Editor(next,()=>{if(mounted.current)refresh();},report);
      rememberProject(next.id);clockRef.current=0;setCursor(0);setSelected(next.clips[0]?.id||null);
      setView("waveform");setZoom(1);setRegion({start:0,end:0});setLoopOn(false);setStatus("");fail("");refresh();
    }
    function edit(fn,group,files){
      if(!editor.current)return;
      editor.current.change(fn,group,files);
    }
    function history(undo){if(job.current||rec.current)return;stop(true);editor.current?.history(undo);}
    function displayPosition(n) {
      clockRef.current=n;
      const root=container.current;if(!root)return;
      root.style.setProperty("--mt-playhead",Math.min(100,100*n/flags.current.span)+"%");
      const text=root.querySelector(".mt-clock");if(text)text.textContent=clock(n,true);
    }
    function stop(keep=true){
      cancelAnimationFrame(frameId.current);const tr=transport.current;
      const at=keep&&tr.active?tr.position():keep?clockRef.current:0;
      tr.stop();displayPosition(at);if(mounted.current){setPlaying(false);setCursor(at);}
      const root=container.current;if(root)for(const el of root.querySelectorAll("meter"))el.value=0;
    }
    function tick(){
      const tr=transport.current,f=flags.current;if(!tr.active||!mounted.current)return;
      if(f.loopOn&&f.end>f.start)tr.scheduleLoop(editor.current.p,pool.current.buffers,f.start,f.end);
      const a=tr.active,at=tr.position();
      if(at>=a.end){
        if(f.loopOn && f.end>f.start){tr.play(editor.current.p,pool.current.buffers,f.start,f.end);}
        else{stop(true);return;}
      }
      displayPosition(tr.position());
      const meters=container.current?.querySelectorAll(".mt-peak meter");
      if(meters&&tr.active){
        const data=tick.samples||(tick.samples=new Float32Array(1024));
        tr.active.g.meters.forEach((node,i)=>{node.getFloatTimeDomainData(data);let v=0;for(const x of data)v=Math.max(v,Math.abs(x));if(meters[i])meters[i].value=clamp((20*Math.log10(Math.max(0.001,v))+60)/60,0,1);});
      }
      if(tr.active)monitorFrame.current?.(tr.active.g.meters,tr.ctx.sampleRate,tr.position()/RATE);
      frameId.current=requestAnimationFrame(tick);
    }
    async function run(key,task){
      if(job.current||rec.current)return;
      const ctrl=new AbortController();job.current=ctrl;setBusy(key);setPct(0);setStatus("");fail("");
      try{await task(ctrl.signal);}catch(e){report(e);}finally{
        if(job.current===ctrl)job.current=null;
        if(mounted.current){setBusy("");setPct(0);}
      }
    }
    function seek(n){
      const tr=transport.current,doc=editor.current?.p;
      n=Math.max(0,Math.round(n));
      if(tr.active&&doc){const end=flags.current.loopOn?flags.current.end:duration(doc);
        if(n<end)tr.play(doc,pool.current.buffers,n,end);else stop(true);
      }
      displayPosition(n);setCursor(n);
    }
    function togglePlay(){
      if(transport.current.active){stop(true);return;}
      if(!total)return;
      void run("audioBusy",async signal=>{
        const tr=transport.current,doc=editor.current.p;
        flags.current.pauseLibrary?.();await tr.ready();signal.throwIfAborted();await pool.current.ensure(doc,signal);
        const end=flags.current.loopOn?flags.current.end:duration(doc);
        const start=clockRef.current>=end||flags.current.loopOn&&clockRef.current<flags.current.start?(flags.current.loopOn?flags.current.start:0):clockRef.current;
        tr.play(doc,pool.current.buffers,start,end);setPlaying(true);tick();
      });
    }
    async function importSources(items,at,signal,rename=false){
      const doc=editor.current.p,bank=pool.current;
      const files=[],sources=[],decoded=[];
      for(const [i,item] of items.entries()){
        signal.throwIfAborted();const blob=await item.load();
        let audio;try{audio=await decode(blob);}catch{throw Error("decode");}
        signal.throwIfAborted();
        if(!audio.length)throw Error("decode");
        const meta={id:uid(),name:item.name.slice(0,160)||t.track,frames:audio.length,peaks:peaks(audio)};
        if(item.song)meta.song=item.song;
        sources.push(meta);files.push({id:meta.id,blob});decoded.push(audio);setPct(Math.round(100*(i+1)/items.length));
      }
      if(!sources.length||editor.current?.p.id!==doc.id)return;
      stop(true);
      edit(old=>insertAudio(old,sources,at,!old.clips.length&&old.name===t.untitled&&(rename||sources.length===1)?sources[0].name:null),null,files);
      const ed=editor.current;await ed.flushed();signal.throwIfAborted();
      decoded.forEach((b,i)=>bank.buffers.set(sources[i].id,b));
      setSelected(ed.p.clips.find(c=>c.source===sources[0].id)?.id);setTab("arrange");setDialog(null);
    }
    function fromFiles(files){
      if(files.length)void run("importing",signal=>importSources(files.map(f=>({name:f.name.replace(/\.[^.]+$/,""),load:()=>f})),clockRef.current,signal));
    }
    const libraryItem=s=>({name:nameOf(s),song:s.id,load:async()=>{
      const bytes=await backend.songAudio(s.id);return new Blob([Array.isArray(bytes)?new Uint8Array(bytes):bytes]);
    }});
    async function openSeed(song){
      if(!song||!completed(song)||!editor.current)return;
      const existing=editor.current.p.sources.find(s=>s.song===song.id);
      const clip=existing&&editor.current.p.clips.find(c=>c.source===existing.id);
      if(clip){setSelected(clip.id);seek(clip.at);return;}
      await run("importing",signal=>importSources([libraryItem(song)],clockRef.current,signal,true));
    }
    api.current={openSeed,togglePlay,history,remove:()=>selectedClip&&actions.remove(selectedClip.id),split:()=>selectedClip&&actions.split(selectedClip.id)};
    useEffect(()=>{
      mounted.current=true;let live=true;
      initialProject(t.untitled).then(doc=>{if(live)attach(doc);}).catch(report);
      const libraryStarts=()=>{if(transport.current.active)stop(true);};
      window.addEventListener("sioni-library-audio-start",libraryStarts);
      return ()=>{
        live=false;mounted.current=false;job.current?.abort();cancelAnimationFrame(frameId.current);transport.current.dispose();
        rec.current?.cancel();
        window.removeEventListener("sioni-library-audio-start",libraryStarts);
      };
    },[]);
    useEffect(()=>{
      async function leave(next){
        if(job.current||rec.current){fail(t.finishFirst);return;}
        const ed=editor.current;
        if(ed?.waiting){
          try{await ed.flushed();}catch(e){report(e);return;}
        }
        if(mounted.current)next();
      }
      gate.current=leave;return()=>{if(gate.current===leave)gate.current=null;};
    },[gate,t]);
    useEffect(()=>{
      if(!seedSong||!p||seedSeen.current===seedSong)return;
      seedSeen.current=seedSong;void api.current.openSeed(seedSong);
    },[seedSong,p?.id]);
    useEffect(()=>{
      if(p)transport.current.update(p);
    },[p]);
    useLayoutEffect(()=>{displayPosition(clockRef.current);},[wide,zoom,tab,version,cursor]);
    useEffect(()=>{
      function key(e){
        if(dialog||job.current||rec.current||e.defaultPrevented||e.target.closest("input,textarea,select,[contenteditable=true],dialog"))return;
        const action=api.current;
        if(e.code==="Space"&&!e.target.closest("button")){e.preventDefault();action.togglePlay();}
        else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){e.preventDefault();action.history(!e.shiftKey);}
        else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"){e.preventDefault();action.history(false);}
        else if(!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==="s"){e.preventDefault();action.split();}
        else if(e.key==="Delete"){e.preventDefault();action.remove();}
      }
      document.addEventListener("keydown",key);return()=>document.removeEventListener("keydown",key);
    },[dialog]);
    function structural(fn){stop(true);edit(fn);}
    const actions={
      track:(id,values)=>edit(doc=>({...doc,tracks:doc.tracks.map(t=>t.id===id?{...t,...values}:t)}),"track-"+id+Object.keys(values)[0]),
      move:(id,at,lane)=>structural(doc=>editClip(doc,id,{at,track:lane})),
      split:id=>structural(doc=>split(doc,id,clockRef.current)),
      trim:(id,side,value)=>structural(doc=>trim(doc,id,side,value)),
      fade:(id,side,value)=>structural(doc=>setFade(doc,id,side,value)),
      remove:id=>structural(doc=>({...doc,clips:doc.clips.filter(c=>c.id!==id)})),
      duplicate:id=>{const next=uid();structural(doc=>{const c=doc.clips.find(c=>c.id===id);return {...doc,clips:[...doc.clips,{...c,id:next,at:c.at+c.length}]};});setSelected(next);},
      removeTrack:id=>structural(doc=>({...doc,tracks:doc.tracks.filter(t=>t.id!==id),clips:doc.clips.filter(c=>c.track!==id)}))
    };
    async function browse(mode){
      if(job.current||rec.current)return;
      setPendingDelete(false);setQuery("");setStatus("");setDialog(mode);
      try{
        if(mode==="projects")setProjects(await listProjects());
        if(mode==="stemProjects"){setStemJobs([]);await run("loading",async sig=>{const rows=await studioRequest(backend,{action:"list"},sig);sig.throwIfAborted();setStemJobs(rows);});}
        if(mode==="library"){const rows=await backend.songs({group:"@i"});if(mounted.current)setSongs(rows.filter(completed));}
      }catch(e){report(e);}
    }
    function startRecord(){
      if(rec.current){rec.current.stop();return;}
      void run("audioBusy",async signal=>{
        if(!navigator.mediaDevices?.getUserMedia)throw Error("microphone");
        stop(true);flags.current.pauseLibrary?.();const at=clockRef.current,doc=editor.current.p;
        await transport.current.ready();
        if(overdub&&doc.clips.length)await pool.current.ensure(doc,signal);
        const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
        try{
          const take=await capture(transport.current.ctx,stream,signal,n=>{if(mounted.current)displayPosition(at+n);});
          rec.current=take;setRecording(true);
          if(overdub&&at<duration(doc))transport.current.play(doc,pool.current.buffers,at,duration(doc),take.when);
          take.result.then(async blob=>{
            rec.current=null;transport.current.stop();if(!mounted.current)return;setRecording(false);
            const name=t.take+" "+new Date().toLocaleTimeString(locale);
            await run("importing",sig=>importSources([{name,load:()=>blob}],at,sig));
          }).catch(e=>{rec.current=null;transport.current.stop();if(mounted.current){setRecording(false);report(e);}});
        }catch(e){for(const tr of stream.getTracks())tr.stop();throw e;}
      });
    }
    async function openSaved(id){
      await run("loading",async sig=>{if(!editor.current?.failure)await editor.current?.flushed();const next=await getProject(id);
        sig.throwIfAborted();if(!next)throw Error("badProject");attach(next);setDialog(null);});
    }
    function mixKey(doc){return [doc.tracks,doc.clips,doc.master,doc.limiter];}
    const measured=p&&measurement&&measurement.key.every((v,i)=>v===mixKey(p)[i])?measurement:null;
    function measure(){void run("measuring",async sig=>{
      stop(true);await pool.current.ensure(p,sig);
      const {lufs,peak,over}=await renderMix(p,pool.current.buffers,24,sig,setPct,false);
      sig.throwIfAborted();setMeasurement({lufs,peak,over,key:mixKey(p)});
    });}
    function doExport(){
      if(!total)return;
      void run("render",async signal=>{
        const write=target==="file"?await saveTarget(p.name+" - Master","wav",t.formatWav):null;signal.throwIfAborted();stop(true);
        await pool.current.ensure(p,signal);
        const result=await renderMix(p,pool.current.buffers,bits,signal,n=>{if(mounted.current)setPct(n);});
        signal.throwIfAborted();setMeasurement({lufs:result.lufs,peak:result.peak,over:result.over,key:mixKey(p)});
        if(write)await write(result.blob);
        else{
          setBusy("toLibrary");setPct(0);
          try{await libraryMaster(backend,p,result.blob,total,signal,setPct,()=>{committing.current=true;setBusy("registering");});}
          finally{committing.current=false;}
        }
        if(mounted.current){const peak=result.peak?((20*Math.log10(result.peak)).toFixed(1)+" dBFS"):"−∞ dBFS";
          setDialog(null);setStatus((write?t.rendered:t.addedLibrary)+" · "+t.level+" "+peak+(result.over?" · "+result.over+" "+t.clipped:""));}
      });
    }
    function projectExport(){
      void run("saving",async signal=>{const write=await saveTarget(p.name,"sionistudio",t.projectAudio);
        await editor.current.flushed();const data=await projectFile(editor.current.p);signal.throwIfAborted();await write(data);setStatus(t.saved);setDialog(null);});
    }
    function importProject(f){
      if(!f)return;
      void run("loading",async signal=>{
        await editor.current.flushed();const next=await openProjectFile(f,async blob=>{signal.throwIfAborted();return (await decode(blob)).length;});
        signal.throwIfAborted();attach(next);setDialog(null);
      });
    }
    const locked=!!busy||recording||!!current?.failure;
    const btn=(icon,label,onClick,opts={})=><Button icon={icon} label={label} onClick={onClick} {...opts}/>;
    return <section ref={container} className="studio-workspace-page mt-workspace" data-view={tab} aria-labelledby="mt-heading">
      <header className="mt-page-head"><div className="mt-project"><h2 id="mt-heading" className="studio-page-title">{studioName(locale)}</h2>
        {p&&<div className="mt-project-caption"><strong>{p.name}</strong><span>{current.failure?t.storage:current.waiting?t.saving:t.saved}</span></div>}</div>
        {p&&<div className="mt-sources">{btn("library",t.library,()=>browse("library"),{disabled:locked})}{btn("plus",t.files,()=>rawInput.current.click(),{disabled:locked})}{btn("studio",t.stemProjects,()=>browse("stemProjects"),{disabled:locked})}
          {btn("record",recording?t.stopRecord:t.record,startRecord,{disabled:!!busy||!!current.failure,active:recording,className:"sek mt-record"})}
          {total>0&&<label className="mt-check"><input type="checkbox" checked={overdub} disabled={locked} onChange={e=>setOverdub(e.target.checked)}/>{t.overdub}</label>}
          <input ref={rawInput} type="file" accept="audio/*,.wav,.wave,.flac,.mp3,.m4a,.ogg,.opus,.aiff,.webm" multiple hidden onChange={e=>{fromFiles([...e.target.files]);e.target.value="";}}/>
          <input ref={projectInput} type="file" accept=".sionistudio" hidden onChange={e=>{importProject(e.target.files[0]);e.target.value="";}}/>
        </div>}
        <div className="mt-actions">{btn("file",t.projects,()=>browse("projects"),{disabled:!p||!!busy||recording})}{btn("export",t.export,()=>browse("export"),{primary:true,disabled:locked||!total})}</div></header>
      {error&&<div className="mt-error" role="alert">{error}{current?.failure&&btn("file",t.reload,()=>openSaved(p.id))}</div>}
      {!p?<p role="status">{t.loading}</p>:<>
        {(busy||recording||status)&&<div role="status" className="mt-status">{busy?t[busy]:recording?t.recording:status}
          {busy&&<><progress aria-label={t.progress} max={100} value={pct||undefined}/><button type="button" className="sek" disabled={committing.current} onClick={()=>job.current?.abort()}>{t.cancel}</button></>}</div>}
        <div className="mt-desk">
          <div className="mt-toolbar">
            <div className="mt-tabs" role="group" aria-label={studioName(locale)}>
              {["arrange","mixer"].map(key=><Button key={key} icon={key} label={t[key]} aria-pressed={tab===key} onClick={()=>setTab(key)}/>)}
            </div>
            <div className="mt-transport">
              {btn("first",t.first,()=>{stop(false);},{quiet:true,disabled:locked})}
              {btn(playing?"pause":"play",playing?t.pause:t.play,togglePlay,{quiet:true,primary:true,disabled:locked||!total})}
              {btn("stop",t.stop,()=>stop(false),{quiet:true,disabled:locked||!total})}
              {btn("loop",t.loop,()=>{stop(true);setLoopOn(!loopOn);},{quiet:true,disabled:locked||!total,"aria-pressed":loopOn})}
              <output className="mt-clock" aria-label={t.head}>{clock(cursor,true)}</output><span className="mt-total">/ {clock(total)}</span>
            </div>
            <div className="mt-meta"><Value label={t.bpm} value={p.bpm} min={30} max={300} unit="BPM" onChange={v=>edit(d=>({...d,bpm:v}),"tempo")}/>
              <div className="mt-peak" aria-label={t.peak}><meter min="0" max="1" value="0" aria-label={t.peak+" L"}/><meter min="0" max="1" value="0" aria-label={t.peak+" R"}/></div>
            </div>
          </div>
          {loopOn&&<div className="mt-loop-row"><strong>{t.region}</strong><span>{clock(loopStart,true)} – {clock(loopEnd,true)}</span>
            <button type="button" className="sek" onClick={()=>{stop(true);setRegion({start:Math.min(clockRef.current,loopEnd-1),end:loopEnd});}}>{t.markA}</button>
            <button type="button" className="sek" disabled={cursor<=loopStart} onClick={()=>{stop(true);setRegion({start:loopStart,end:Math.min(clockRef.current,total)});}}>{t.markB}</button></div>}
          {tab==="arrange"&&<fieldset className="mt-content mt-arrange-grid" disabled={locked}>
            <div className="mt-arranger">
              <div className="mt-edittools">
                <label className="mt-view-select">{t.displayView}
                  <select value={view} onChange={event=>setView(event.target.value)}>
                    {["waveform","waterfall","spectrum","stereo"].map(mode=><option key={mode} value={mode}>{t[mode]}</option>)}
                  </select>
                </label>
                {view==="waveform"&&<><div className="mt-actions">{btn("split",t.split,()=>actions.split(selected),{disabled:locked||!selectedClip||(!playing&&(cursor<=selectedClip.at||cursor>=selectedClip.at+selectedClip.length))})}
                {btn("duplicate",t.duplicate,()=>actions.duplicate(selected),{quiet:true,disabled:locked||!selectedClip})}{btn("remove",t.remove,()=>actions.remove(selected),{quiet:true,disabled:locked||!selectedClip})}</div>
                <div className="mt-actions mt-edit-history">{btn("undo",t.undo,()=>history(true),{quiet:true,disabled:locked||!current.undoStack.length})}{btn("redo",t.redo,()=>history(false),{quiet:true,disabled:locked||!current.redoStack.length})}</div>
                <div className="mt-actions"><label className="mt-check" title={t.grid}><input type="checkbox" checked={grid} onChange={e=>setGrid(e.target.checked)}/>{t.snap}</label>
                  {btn("zoomOut",t.zoomOut,()=>setZoom(Math.max(1,zoom/2)),{quiet:true,disabled:zoom<=1})}{btn("zoomIn",t.zoomIn,()=>setZoom(Math.min(16,zoom*2)),{quiet:true,disabled:zoom>=16})}{btn("fit",t.fit,()=>setZoom(1),{quiet:true,disabled:zoom===1})}</div></>}
              </div>
              <Timeline hidden={view!=="waveform"} p={p} t={t} span={wide} cursor={cursor} zoom={zoom} seek={seek} select={setSelected} selection={selected}
                move={actions.move} grid={grid} changeTrack={actions.track} onFiles={fromFiles} loopOn={loopOn} loop={{start:loopStart,end:loopEnd}}/>
              {view!=="waveform"&&<MasterMonitor key={view} mode={view} t={t} frame={monitorFrame} playing={playing}/>}
            </div>
            {view==="waveform"&&total>0&&<small className="mt-keyhelp">{t.help}</small>}
            <Inspector p={p} t={t} c={selectedClip} actions={actions}/>
          </fieldset>}
        </div>
        {(tab==="mixer"||total>0)&&<fieldset className="mt-content mt-console" disabled={locked}>
          <div className="mt-console-head"><h3><Icon name="mixer"/>{t.mixer}</h3>
            {tab==="mixer"&&<div className="mt-actions">{btn("undo",t.undo,()=>history(true),{quiet:true,disabled:locked||!current.undoStack.length})}{btn("redo",t.redo,()=>history(false),{quiet:true,disabled:locked||!current.redoStack.length})}</div>}
          </div>
          <Mixer p={p} t={t} change={v=>edit(d=>({...d,...v}),Object.keys(v)[0])} changeTrack={actions.track}>
            <div className="mt-mastering">
              {btn("mixer",t.measure,measure,{disabled:locked||!total})}
              {measured&&<output className="mt-loudness">{measured.lufs==null?"−∞":measured.lufs.toFixed(1)} LUFS-I · {measured.peak?(20*Math.log10(measured.peak)).toFixed(1):"−∞"} dBFS</output>}
              <Value label={t.targetLUFS} min={-30} max={-6} step={.5} unit="LUFS" value={targetLUFS} onChange={setTargetLUFS}/>
              <button type="button" className="sek" disabled={locked||measured?.lufs==null} onClick={()=>edit(d=>({...d,master:clamp(Math.round((d.master+targetLUFS-measured.lufs)*10)/10,-48,12)}),"master")}>{t.applyGain}</button>
            </div>
          </Mixer>
        </fieldset>}
      </>}
      {dialog&&p&&<Dialog open className="studio-action-dialog mt-dialog" title={t[dialog]} onClose={()=>{if(!busy)setDialog(null);}}>
        <h2>{t[dialog]}</h2>
        {dialog==="projects"&&<>
          <Value text label={t.rename} value={p.name} onChange={v=>edit(d=>({...d,name:v}),"project-name")}/>
          <label className="mt-field"><span>{t.projects}</span><select aria-label={t.projects} value={p.id} disabled={!!busy} onChange={e=>openSaved(e.target.value)}>{projects.map(pr=><option key={pr.id} value={pr.id}>{pr.id===p.id?p.name:pr.name}</option>)}</select></label>
          <div className="mt-actions">{btn("plus",t.newProject,()=>run("saving",async sig=>{await current.flushed();const next=await commit(newProject(t.untitled),0);sig.throwIfAborted();attach(next);setDialog(null);}),{disabled:locked})}
            {btn("file",t.openFile,()=>projectInput.current.click(),{disabled:locked})}{btn("export",t.saveFile,projectExport,{disabled:locked})}</div>
          {pendingDelete?<div className="mt-confirm"><p>{t.confirmDelete}</p>{btn("remove",t.delete,()=>run("saving",async()=>{await current.flushed();await deleteProject({...current.p,revision:current.revision});attach(await initialProject(t.untitled));setDialog(null);}),{disabled:locked})} {btn(null,t.cancel,()=>setPendingDelete(false))}</div>:
            <button className="sek mt-delete" disabled={locked} onClick={()=>setPendingDelete(true)}>{t.removeProject}</button>}
        </>}
        {dialog==="library"&&<><input type="search" autoFocus aria-label={t.search} placeholder={t.search} value={query} onChange={e=>setQuery(e.target.value)}/>
          <div className="mt-songlist">{songs.filter(s=>nameOf(s).toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(s=><button type="button" className="sek" key={s.id} disabled={locked} onClick={()=>{void run("importing",sig=>importSources([libraryItem(s)],clockRef.current,sig,true));}}>
          <Icon name="library"/><span>{nameOf(s)}</span><small>{s.params?.style||""}</small><Icon name="plus"/></button>)}{!songs.some(s=>nameOf(s).toLocaleLowerCase().includes(query.toLocaleLowerCase()))&&<p>{t.none}</p>}</div></>}
        {dialog==="stemProjects"&&<><div className="mt-songlist">{stemJobs.map(item=><button type="button" key={item.id} className="sek" disabled={locked} onClick={()=>run("importing",sig=>studioRequest(backend,{action:"stems",id:item.id},sig,async(rows,load)=>{
          if(!rows?.[0])throw Error("missingAudio");await importSources(rows[0].roles.map(role=>({name:t.roles?.[role]||role,load:()=>load(role)})),clockRef.current,sig);
        }))}><Icon name="studio"/><span>{item.name}</span><small>{item.roles.length} {t.tracks}</small><Icon name="plus"/></button>)}
          {!busy&&!stemJobs.length&&<p>{t.noStems}</p>}</div>
          {btn("studio",t.stems,()=>{setDialog(null);openTool("stems",p.sources.find(s=>s.song)?.song||null,locale,document.activeElement);},{disabled:locked})}</>}
        {dialog==="export"&&<><p>{t.exportHint}</p><strong>{p.name}</strong><p className="mt-format">{t.formatWav} · {clock(total,true)}</p>
          <label className="mt-field"><span>{t.destination}</span><select disabled={!!busy} value={target} onChange={e=>setTarget(e.target.value)}><option value="file">{t.audioFile}</option><option value="library">{t.toLibrary}</option></select></label>
          <label className="mt-field"><span>{t.format}</span><select value={bits} disabled={!!busy} onChange={e=>setBits(Number(e.target.value))}><option value={24}>24 Bit PCM</option><option value={16}>16 Bit PCM</option></select></label>
          {btn("export",t.export,doExport,{primary:true,disabled:locked})}</>}
        {busy&&<div role="status" className="mt-status">{t[busy]} <progress max="100" value={pct||undefined}/></div>}
        {error&&<p role="alert" className="mt-error">{error}</p>}
        <div className="mt-dialog-foot"><button type="button" className="sek" disabled={committing.current} onClick={()=>busy?job.current?.abort():setDialog(null)}>{busy?t.cancel:t.done}</button></div>
      </Dialog>}
    </section>;
  }
  return {MusicStudio,StudioNavIcon,studioName};
}
