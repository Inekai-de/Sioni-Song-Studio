import {RATE,clock,clamp,snap,fadeAt} from "./project.js";
const colors=["#5cb9bc","#a49bdb","#dfab70","#80afd8","#acbe70","#d08da8"];
export const colorFor=index=>colors[Math.abs(index)%colors.length];
export function timelineTools(React) {
  const {useRef,useEffect,useState}=React;
  function Wave({source,clip}){
    const node=useRef(null);
    useEffect(()=>{
      const canvas=node.current;
      function draw(){
        const rect=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2);
        const w=Math.min(8192,Math.round(rect.width*ratio)),h=Math.round(rect.height*ratio);
        if(!w||!h)return;
        canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext("2d"),bins=source.peaks;
        ctx.fillStyle=getComputedStyle(canvas).color;const mid=h/2;
        for(let x=0;x<w;x++){
          const start=clip.offset+clip.length*x/w,end=clip.offset+clip.length*(x+1)/w;
          let level=0;
          const a=clamp(Math.floor(start*bins.length/source.frames),0,bins.length-1);
          const b=clamp(Math.ceil(end*bins.length/source.frames),a+1,bins.length);
          for(let i=a;i<b;i++)level=Math.max(level,bins[i]);
          const y=Math.max(0.6,level*(mid-1)*fadeAt(clip,start));
          ctx.fillRect(x,mid-y,1,y*2);
        }
      }
      const resize=new ResizeObserver(draw);resize.observe(canvas);draw();return()=>resize.disconnect();
    },[source,clip.offset,clip.length,clip.inStart,clip.inEnd,clip.outStart,clip.outEnd]);
    return <canvas ref={node} aria-hidden="true"/>;
  }
  function Timeline({p,t,span,zoom,cursor,seek,selection,select,move,grid,changeTrack,onFiles,loop,loopOn}){
    const [drag,setDrag]=useState(null),dragRef=useRef(null),ruler=useRef(null);
    const [rulerWidth,setRulerWidth]=useState(0);
    useEffect(()=>{
      const node=ruler.current;
      const observer=new ResizeObserver(([entry])=>setRulerWidth(Math.round(entry.contentRect.width)));
      observer.observe(node);
      return ()=>observer.disconnect();
    },[]);
    const sources=new Map(p.sources.map(s=>[s.id,s]));
    function position(event,node){const rect=node.getBoundingClientRect();return clamp(Math.round((event.clientX-rect.left)/rect.width*span),0,span);}
    function down(e,c){
      if(e.button!==0)return;
      select(c.id);const lane=e.currentTarget.parentElement;
      dragRef.current={id:c.id,track:c.track,at:c.at,x:e.clientX,y:e.clientY,width:lane.getBoundingClientRect().width,moved:false};
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    function motion(e){
      const d=dragRef.current;if(!d)return;
      if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<4)return;
      d.moved=true;
      const lane=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-lane]");
      d.target=lane?.dataset.lane||d.track;
      d.newAt=snap(d.at+(e.clientX-d.x)*span/Math.max(1,d.width),p.bpm,grid);
      setDrag({...d});
    }
    function up(e,c){
      const d=dragRef.current;if(!d)return;
      if(d.moved)move(c.id,d.newAt,d.target);else seek(position(e,e.currentTarget.parentElement));
      dragRef.current=null;setDrag(null);
    }
    const tickOptions=[.25,.5,1,2,5,10,15,30,60,120,300,600,1800,3600];
    const minSeconds=span/RATE/Math.max(1,rulerWidth/88);
    const interval=tickOptions.find(step=>step>=minSeconds)||Math.ceil(minSeconds);
    const ticks=Array.from({length:Math.ceil(span/(interval*RATE))},(_,i)=>i*interval*RATE);
    const lineStyle={left:"var(--mt-playhead, 0%)"};
    return <div className="mt-timeline" style={{"--mt-rows":Math.max(1,p.tracks.length)}} onDragOver={e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();}} onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();onFiles([...e.dataTransfer.files]);}}}>
      <div className="mt-sheet" style={{width:(100*zoom)+"%"}}>
        <div className="mt-lane mt-ruler"><div className="mt-lane-name">{t.tracks}<small>{p.tracks.length}</small></div>
          <div ref={ruler} className="mt-ruler-scale" role="slider" tabIndex="0" aria-label={t.head} aria-valuemin={0} aria-valuemax={Math.ceil(span/RATE)} aria-valuenow={cursor/RATE}
            aria-valuetext={clock(cursor,true)} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);seek(position(e,e.currentTarget));}}
            onPointerMove={e=>{if(e.buttons===1&&e.currentTarget.hasPointerCapture(e.pointerId))seek(position(e,e.currentTarget));}}
            onKeyDown={e=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(e.key)){e.preventDefault();seek(e.key==="Home"?0:e.key==="End"?span:clamp(cursor+(e.key==="ArrowLeft"?-1:1)*(grid?Math.round(RATE*60/p.bpm):Math.round(RATE/10)),0,span));}}}>
          {ticks.map(f=><span key={f} style={{left:(100*f/span)+"%"}}>{clock(f,interval<1)}</span>)}<i className="mt-needle" style={lineStyle}/></div></div>
        {p.tracks.map((tr,i)=><div className="mt-lane" key={tr.id} style={{"--lane-color":colorFor(i)}}>
          <div className="mt-lane-name"><strong title={tr.name}>{tr.name}</strong><div>
            <button type="button" title={t.mute} aria-label={t.mute+" · "+tr.name} aria-pressed={tr.mute} onClick={()=>changeTrack(tr.id,{mute:!tr.mute})}>M</button>
            <button type="button" title={t.solo} aria-label={t.solo+" · "+tr.name} aria-pressed={tr.solo} onClick={()=>changeTrack(tr.id,{solo:!tr.solo})}>S</button></div></div>
          <div className="mt-lane-audio" data-lane={tr.id} data-target={drag?.moved&&drag.target===tr.id||undefined} style={{"--tick":(100*interval*RATE/span)+"%"}} onPointerDown={e=>{if(e.currentTarget===e.target)seek(position(e,e.currentTarget));}}>
            {loopOn&&loop.end>loop.start&&<div className="mt-loop-area" style={{left:100*loop.start/span+"%",width:100*(loop.end-loop.start)/span+"%"}}/>}
            {p.clips.filter(c=>c.track===tr.id).map(c=>{
              const s=sources.get(c.source),at=drag?.id===c.id?drag.newAt:c.at;
              return <button type="button" key={c.id} data-clip-id={c.id} className="mt-clip" aria-pressed={selection===c.id} aria-label={s.name+" · "+clock(c.at,true)} title={s.name+" · "+clock(c.length,true)}
                onPointerDown={e=>down(e,c)} onPointerMove={motion} onPointerUp={e=>up(e,c)} onPointerCancel={()=>{dragRef.current=null;setDrag(null);}}
                onClick={e=>{if(e.detail===0){select(c.id);seek(c.at);}}}
                style={{left:100*at/span+"%",width:100*c.length/span+"%"}}>
                <span>{s.name}</span><Wave clip={c} source={s}/></button>;
            })}<i className="mt-needle" style={lineStyle}/></div></div>)}
      </div>
      {!p.tracks.length&&<div className="mt-empty">{t.empty}</div>}
    </div>;
  }
  return Timeline;
}
