const de={
  total:"Gesamtfortschritt",current:"Aktueller Titel",analyzed:"Analysiert",trained:"Trainiert",section:"Abschnitt",
  title:"Titel",of:"von",elapsed:"Laufzeit",audio:"Audio",codes:"Musikcodes",tokens:"Textbausteine",found:"Audiodateien gefunden",
  stale:"Keine aktuelle Rückmeldung vom Hintergrunddienst",previous:"Letzter gemeldeter Stand",
  stages:{scan:"Durchsuche Unterordner",history:"Ordne frühere Analysen zu",decode:"Lese Audiodatei",analysis_load:"Starte die Audioanalyse",
    encoder_load:"Lade den Audio-Encoder",encode:"Kodiere die Originalaufnahme",tokenize:"Bestimme die Musikcodes",
    lm_load:"Lade das Musik-Sprachmodell",listen:"Werte die Musikcodes aus",describe:"Erstelle die Songanalyse",
    analysis_save:"Speichere die Analyse",context:"Verarbeite die Songbeschreibung",learn:"Trainiere mit den Musikcodes",profile_save:"Speichere das Lernprofil"}
};
const en={
  total:"Overall progress",current:"Current track",analyzed:"Analyzed",trained:"Trained",section:"Section",
  title:"Track",of:"of",elapsed:"Elapsed",audio:"audio",codes:"music codes",tokens:"text tokens",found:"audio files found",
  stale:"No recent response from the background service",previous:"Last reported status",
  stages:{scan:"Scanning subfolders",history:"Matching earlier analyses",decode:"Reading audio",analysis_load:"Starting audio analysis",
    encoder_load:"Loading the audio encoder",encode:"Encoding original audio",tokenize:"Extracting music codes",
    lm_load:"Loading the music language model",listen:"Processing music codes",describe:"Writing song analysis",
    analysis_save:"Saving analysis",context:"Reading the song description",learn:"Learning from music codes",profile_save:"Saving learning profile"}
};
const activePhases=["scanning","analyzing","training"];
export const isActive=state=>activePhases.includes(state?.phase);
export const completedCount=state=>state?.processed??state?.trained??0;
export const staleStatus=state=>isActive(state)&&state.observed_ms>0&&Date.now()-state.observed_ms>18000;
const filename=path=>String(path||"").split(/[\\/]/).filter(Boolean).at(-1)||"";
function time(seconds){
  const n=Math.max(0,Math.floor(seconds||0));
  return Math.floor(n/60)+":"+String(n%60).padStart(2,"0");
}
function percent(done,total,locale){
  const n=total>0?Math.floor(Math.min(done,total)*1000/total)/10:0;
  return n.toLocaleString(locale)+" %";
}
function measure(s,t,locale){
  const n=s.units_done||0, m=s.units_total||0;
  const fraction=m?" · "+percent(n,m,locale):"";
  if(s.stage==="encode")return time(n/48000)+" "+t.of+" "+time(m/48000)+" "+t.audio+fraction;
  if(s.stage==="decode"&&n)return time(n/1000)+" "+t.audio;
  if(s.stage==="describe"&&n)return n+" "+t.tokens;
  if(["context","learn"].includes(s.stage)&&m)return n+" "+t.of+" "+m+" "+(s.stage==="learn"?t.codes:t.tokens)+fraction;
  return "";
}

export function progressPanel(React){
  return function TrainingProgress({status:s,offline,locale,labels,emptyText}){
    const t=locale==="de"?de:en, stale=staleStatus(s), live=isActive(s)&&!offline&&!stale;
    const total=s?.unique||0,completed=Math.min(total,completedCount(s));
    const known=s?.inventory_ready??["analyzing","training","done"].includes(s?.phase);
    const overall=known&&total>0;
    const parts=!!s?.file&&(["analyzing","training"].includes(s.phase)||(["paused","foreground"].includes(s.phase)&&s.current>0));
    const stopped = s?.phase === "paused" || s?.phase === "foreground";
    const showStep = parts && (live || (stopped && s.units_total > 0 && !offline));
    const scanning=s?.phase==="scanning", stageText=s?t.stages[s.stage]||labels.phases[s.phase]:"";
    const title=offline?labels.unavailable:stale?t.stale:s?labels.phases[s.phase]||labels.progress:"…";
    const elapsed=live&&s.file_start_ms&&parts?time((Date.now()-s.file_start_ms)/1000):"";
    return <div className="training-state" data-phase={s?.phase||"ready"} role="status" aria-live="polite">
      <div className="training-overview"><strong>{title}</strong>
        {s?.enabled&&overall&&<span>{t.total} <b>{percent(completed,total,locale)}</b></span>}
      </div>
      {s?.phase==="empty"&&!offline&&<p className="training-empty">{emptyText}</p>}
      {(offline||stale)&&s&&<span className="training-muted">{t.previous}</span>}
      {s?.enabled&&(overall||scanning)&&<div className="training-overall">
        {(overall||live)&&<progress aria-label={t.total} max={overall?total:undefined} value={overall?completed:undefined}/>}
        {overall?<div className="training-counts"><strong>{completed} {t.of} {total} {locale==="de"?(total===1?"Titel bearbeitet":"Titeln bearbeitet"):(total===1?"track processed":"tracks processed")}</strong>
          <span>{t.analyzed} <b>{s.analyzed||0}</b></span><span>{t.trained} <b>{s.trained||0}</b></span>{s.errors>0&&<span>{labels.issues} <b>{s.errors}</b></span>}</div>
          :<div className="training-counts">{s.found||0} {t.found}</div>}
      </div>}
      {parts&&<div className="training-current">
        <div className="training-current-line"><strong>{t.title} {s.current||Math.min(total,completed+1)} {t.of} {total}</strong>
          <span>{t.section} {s.part||1}{elapsed?" · "+t.elapsed+" "+elapsed:""}</span></div>
        <div className="training-file" dir="auto" title={s.file}>{filename(s.file)}</div>
        {showStep&&<div className="training-step" data-stage={s.stage||""}>
          <div className="training-step-line"><span>{stageText}</span><span>{measure(s,t,locale)}</span></div>
          <progress aria-label={stageText} max={s.units_total>0?s.units_total:undefined} value={s.units_total>0?s.units_done:undefined}/>
        </div>}
      </div>}
      {scanning&&live&&<div className="training-muted" title={s.file||""}>{stageText}{s.file?" · "+filename(s.file):""}</div>}
    </div>;
  };
}
