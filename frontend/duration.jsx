import {clock,estimateLength,preferredMode,rememberMode,modeLabels} from '../studio/frontend/song-length.ts';
export function durationTools(React,Slider){
  function useLength(input,profile,min,max,locale){
    const [mode,setMode]=React.useState(preferredMode);
    const fixed=Math.max(min,Math.min(max,Math.round(Number(input.duration)||min)));
    const source = input.source || input.analysis_source;
    const referenceDuration = source ? input.reference_duration : undefined;
    const referencePrompt = source ? input.reference_prompt : undefined;
    const planned=React.useMemo(()=>estimateLength({...input,reference_duration:referenceDuration,reference_prompt:referencePrompt},profile,min,max),[input.prompt,input.caption,input.style,input.lyrics,input.instrumental,input.bpm,input.timesignature,referenceDuration,referencePrompt,profile,min,max]);
    const seconds=mode==='fixed'?fixed:planned;
    return {mode,seconds,min,max,fixed,locale,choose(value){setMode(value);rememberMode(value);},request:{duration_mode:mode,target_seconds:seconds,duration:seconds}};
  }
  function LengthControl({length,label,onChange}){
    const t=modeLabels[length.locale]||modeLabels.en;
    return <div className="field sioni-duration stable-duration"><div className="sioni-duration-heading"><span className="lbl">{label}</span><select aria-label={t[0]} value={length.mode} onChange={e=>length.choose(e.target.value)}><option value="auto">{t[1]}</option><option value="fixed">{t[2]}</option></select></div>
      {length.mode==='fixed'?<Slider name="duration" label={label} value={length.fixed} min={length.min} max={length.max} step={1} format="duration" onChange={onChange}/>:<span className="small">{t[3]} · {clock(length.seconds)}</span>}</div>;
  }
  return {useLength,LengthControl};
}
