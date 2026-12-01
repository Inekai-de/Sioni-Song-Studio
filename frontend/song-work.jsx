import {matchLyrics,sung,timedLines} from "./workbench.js";
import {productionWords} from "./production-labels.js";
import {clock} from "./audition.jsx";
import {comparisonTimes,estimate,phaseTotals,runSeconds} from "./run-times.js";

export function songTools(React,useWork) {
  const {useEffect,useState,useMemo}=React;
  function useManual(song,text,lines) {
    const record=useWork("manualLyrics",song.id);
    const manual=matchLyrics(record?.value,song,text);
    return useMemo(()=>manual?timedLines(lines,manual.marks):null,[manual,lines]);
  }
  function SyncButton({song,text,parse,library:l}) {
    const data=useWork("manualLyrics",song.id);
    return <button type="button" className="sek mini work-sync-button" disabled={!data || data.error} onClick={()=>{
      const lines=parse(text);
      if(lines.some(row=>sung(row.text)))l.openSync({song,text,lines,saved:matchLyrics(data?.value,song,text)});
    }}>{l.production.sync}</button>;
  }
  function Estimate({profile,elapsed,t}) {
    const [history,setHistory]=useState(null);
    useEffect(()=>{
      let live=true;
      if(profile)comparisonTimes(profile,"").then(times=>{if(live)setHistory({profile,times});}).catch(()=>{});
      return ()=>{live=false;};
    },[profile]);
    const times=history && history.profile===profile ? history.times : [];
    const remaining=estimate(times,elapsed);
    return <span className="work-estimate small">{remaining==null ? t.learning : remaining===0 ? t.finishing :
      t.eta+" ≈ "+clock(remaining)+" · "+times.length+" "+t.runs}</span>;
  }
  function RunTimes({song,locale,progress,mini=false}) {
    const t=productionWords(locale), saved=useWork("runTimings",song.id), trace=saved?.value;
    const running=song.status==="running", total=runSeconds(song);
    const elapsed=running ? Math.max(progress?.elapsed_seconds||0,trace?.samples.at(-1)?.end||0) : total ?? trace?.samples.at(-1)?.end ?? 0;
    const eta=running && <Estimate profile={trace?.profile} elapsed={elapsed} t={t}/>;
    if(mini)return eta;
    if(!running && total==null && !trace)return null;
    const waited=(Date.parse(song.started_at)-Date.parse(song.created_at))/1000;
    const phases=trace?.samples?.length ? phaseTotals(trace,elapsed,!running&&song.status==="done") : {};
    return <details className="work-runtime"><summary>{t.generation}{elapsed>0?" · "+clock(elapsed):""}</summary>
      <dl>{waited>=0 && Number.isFinite(waited) && <><dt>{t.wait}</dt><dd>{clock(waited)}</dd></>}
        {Object.entries(phases).filter(([,seconds])=>seconds>0).map(([key,seconds])=><React.Fragment key={key}><dt>{t[key]}</dt><dd>{clock(seconds)}</dd></React.Fragment>)}
        {(total!=null||running) && <><dt>{t.total}</dt><dd>{clock(elapsed)}</dd></>}</dl>
      <p className="small">{trace?.samples?.length?t.phaseHint:t.noPhases}</p>{eta}
    </details>;
  }
  return {useManual,SyncButton,RunTimes};
}
