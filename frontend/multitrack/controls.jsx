import {RATE,clamp,clock} from "./project.js";
import {colorFor} from "./timeline.jsx";
const paths={
 studio:"M3 4v16h18M6 7h7v3H6zM10 14h10v3H10z",file:"M3 7h7l2 2h9v10H3z",library:"M4 4h4v16H4zM11 4v16m3-15 5-1 3 15-5 1z",
 record:"M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0m-7 7v3m-4 0h8",
 export:"M12 15V3m-4 4 4-4 4 4M4 14v6h16v-6",play:"m7 4 13 8-13 8z",pause:"M8 5v14m8-14v14",stop:"M6 6h12v12H6z",
 first:"M5 5v14m13-14L7 12l11 7z",loop:"m16 2 3 3-3 3M4 13V9a4 4 0 0 1 4-4h11m-11 17-3-3 3-3m12-5v4a4 4 0 0 1-4 4H5",
 undo:"M4 10h9a6 6 0 0 1 0 12M4 10l5-5m-5 5 5 5",redo:"M20 10h-9a6 6 0 0 0 0 12m9-12-5-5m5 5-5 5",
 split:"M4 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm0 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm5-10 11 11M9 16l11-12",
 duplicate:"M8 8h12v12H8zM4 15V4h11",remove:"M4 6h16M9 6V3h6v3M7 6l1 15h8l1-15",zoomIn:"M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0Zm12 5 6 6M7 10h6m-3-3v6",
 zoomOut:"M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0Zm12 5 6 6M7 10h6",mixer:"M5 4v5m0 4v7m7-16v9m0 4v3m7-16v2m0 4v10M2 10h6m1 4h6m1-7h6",
 arrange:"M3 4v16h18M6 7h8v3H6zM11 14h8v3h-8z",plus:"M12 4v16M4 12h16",check:"m4 12 5 5L20 6",down:"m6 9 6 6 6-6",fit:"M3 5v14m18-14v14M8 12h8m-5-3-3 3 3 3m2-6 3 3-3 3"
};
export function controlTools(React){
  function Icon({name,size=16}){return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;}
  function Button({icon,label,quiet=false,active=false,primary=false,...props}){return <button type="button" className={(primary?"aktion":"sek")+(quiet?" mt-icon":"")} title={label} aria-label={label} {...(active?{"aria-pressed":true}:{})} {...props}>{icon&&<Icon name={icon}/>} {!quiet&&label}</button>;}
  function Value({label,value,min,max,step=1,onChange,unit="",text=false}){
    const [draft,setDraft]=React.useState(String(value)),focus=React.useRef(false);
    React.useEffect(()=>{if(!focus.current)setDraft(String(value));},[value]);
    function commit(){
      focus.current=false;
      const n=text?draft.trim().slice(0,160):Number(draft.replace(",","."));
      if((text&&!n)||(!text&&(!draft.trim()||!Number.isFinite(n)))){setDraft(String(value));return;}
      const valid=text?n:clamp(n,min,max);setDraft(String(valid));if(valid!==value)onChange(valid);
    }
    return <label className="mt-field"><span>{label}</span><div><input aria-label={label} type={text?"text":"number"} value={draft} min={min} max={max} step={step}
      onFocus={()=>{focus.current=true;}} onChange={e=>setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/>{unit&&<small>{unit}</small>}</div></label>;
  }
  function Slider({label,value,min,max,step=1,onChange,format=v=>String(v)}){
    return <label className="mt-slider"><span>{label}<output>{format(value)}</output></span><input type="range" aria-label={label} value={value} min={min} max={max} step={step} onChange={e=>onChange(Number(e.target.value))}/></label>;
  }
  function Mixer({p,t,change,changeTrack,children}){
    return <div className="mt-mixer">
      {p.tracks.length>0&&<div className="mt-channels">{p.tracks.map((tr,i)=>{
      const set=(key,value)=>changeTrack(tr.id,{[key]:value});
      return <section className="mt-channel" key={tr.id} style={{"--lane-color":colorFor(i)}} aria-label={tr.name}>
        <div className="mt-strip">
        <div className="mt-strip-head"><h3>{tr.name}</h3><div className="mt-ms"><button type="button" aria-pressed={tr.mute} onClick={()=>set("mute",!tr.mute)}>{t.mute}</button><button type="button" aria-pressed={tr.solo} onClick={()=>set("solo",!tr.solo)}>{t.solo}</button></div></div>
        <div className="mt-strip-levels">
          <Slider label={t.gain} value={tr.gain} min={-48} max={12} step={.5} onChange={v=>set("gain",v)} format={v=>v+" dB"}/>
          <Slider label={t.pan} value={tr.pan} min={-1} max={1} step={.01} onChange={v=>set("pan",v)} format={v=>v===0?"C":(v<0?"L ":"R ")+Math.round(Math.abs(v)*100)}/>
          <Slider label={t.comp} value={tr.comp} min={0} max={1} step={.01} onChange={v=>set("comp",v)} format={v=>Math.round(v*100)+" %"}/>
        </div>
        <div className="mt-strip-eq">{["bass","mid","treble"].map(key=><Slider key={key} label={t[key]} value={tr[key]} min={-18} max={18} step={.5} format={v=>v+" dB"} onChange={v=>set(key,v)}/>)}</div>
        </div>
      </section>;})}</div>}
      <section className="mt-master" aria-label={t.master}><h3>{t.master}</h3>
        <Slider label={t.masterGain} value={p.master} min={-48} max={12} step={.5} onChange={v=>change({master:v})} format={v=>v+" dB"}/>
        <label className="mt-check"><input type="checkbox" checked={p.limiter} onChange={e=>change({limiter:e.target.checked})}/>{t.limiter}</label>
        {children}</section>
    </div>;
  }
  function Inspector({p,c,t,actions}){
    if(!c)return null;
    const s=p.sources.find(s=>s.id===c.source),lane=p.tracks.find(tr=>tr.id===c.track);
    const sec=n=>Number((n/RATE).toFixed(4)),f=n=>Math.round(n*RATE);
    const fadeIn=Math.max(0,Math.min(c.length,c.inEnd-c.offset)),fadeOut=c.outEnd>c.outStart?Math.max(0,Math.min(c.length,c.offset+c.length-c.outStart)):0;
    return <section className="mt-inspector" aria-label={t.selected}>
      <div className="mt-inspect-title"><small>{t.selected}</small><h3>{s.name}</h3><span>{clock(c.length,true)}</span></div>
      <div className="mt-fields">
        <label className="mt-field"><span>{t.target}</span><select aria-label={t.target} value={c.track} onChange={e=>actions.move(c.id,c.at,e.target.value)}>{p.tracks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <Value label={t.start} value={sec(c.at)} min={0} max={44739} step={.01} unit="s" onChange={v=>actions.move(c.id,f(v),c.track)}/>
        <Value label={t.sourceIn} value={sec(c.offset)} min={0} max={sec(c.offset+c.length-1)} step={.01} unit="s" onChange={v=>actions.trim(c.id,"start",f(v))}/>
        <Value label={t.sourceOut} value={sec(c.offset+c.length)} min={sec(c.offset+1)} max={sec(s.frames)} step={.01} unit="s" onChange={v=>actions.trim(c.id,"end",f(v))}/>
        <Value label={t.fadeIn} value={sec(fadeIn)} min={0} max={sec(c.length)} step={.01} unit="s" onChange={v=>actions.fade(c.id,"in",f(v))}/>
        <Value label={t.fadeOut} value={sec(fadeOut)} min={0} max={sec(c.length)} step={.01} unit="s" onChange={v=>actions.fade(c.id,"out",f(v))}/>
      </div>
      <div className="mt-lane-settings"><Value text label={t.trackName} value={lane.name} onChange={v=>actions.track(lane.id,{name:v})}/>
        <Button icon="remove" label={t.removeTrack} quiet onClick={()=>actions.removeTrack(lane.id)}/></div>
    </section>;
  }
  return {Button,Icon,Value,Mixer,Inspector};
}
