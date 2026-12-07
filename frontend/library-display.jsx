import {studioName} from "./multitrack/language.js";
import {stableProfiles} from "./model-packages.jsx";
const labels = {
  de: ['Länge','Modell','Stimme','Instrumental','Gesang','Weitere Aktionen','Vorheriger Song','Nächster Song','Ordner'],
  en: ['Duration','Model','Voice','Instrumental','Vocals','More actions','Previous song','Next song','Folders'],
  fr: ['Durée','Modèle','Voix','Instrumental','Chant','Autres actions','Titre précédent','Titre suivant','Dossiers'],
  it: ['Durata','Modello','Voce','Strumentale','Cantato','Altre azioni','Brano precedente','Brano successivo','Cartelle'],
  es: ['Duración','Modelo','Voz','Instrumental','Voz cantada','Más acciones','Canción anterior','Canción siguiente','Carpetas'],
  pt: ['Duração','Modelo','Voz','Instrumental','Vocal','Mais ações','Faixa anterior','Faixa seguinte','Pastas'],
};
const words = locale => labels[locale] || labels.en;
const engines = { 'ace-step':'ACE-Step', ace_step:'ACE-Step', acestep_cpp:'ACE-Step', 'stable-audio-3':'Stable Audio 3', 'stable-audio':'Stable Audio 3', heartmula:'HeartMuLa', yue:'YuE', yue2:'YuE 2', diffrhythm:'DiffRhythm', diffrhythm2:'DiffRhythm 2', acestep:'ACE-Step', audiocraft:'AudioCraft', musicgen:'MusicGen', magenta:'Magenta', mulacover:'MuLaCover' };
const stableModels=Object.fromEntries(stableProfiles.map(([key,name])=>[key,name]));
function modelInfo(song) {
  const p = song.params || {}, selection = p.model_selection || {};
  const id = selection.provider || p.song_engine || song.engine || '';
  const name = engines[id] || id;
  const raw = selection.synthesis || p.dit;
  const synth = typeof raw === 'string' ? raw : ''; 
  const stable = stableModels[synth.replace(/^stable-audio-3-/, '')];
  const detail = stable || (typeof synth === 'string' ? synth.replace(/\.gguf$/i,'').replace(/^ace-?step[-_ ]?(?:v?1[._]?5[-_]?)?/i, '').replace(/[-_]/g,' ').replace(/\b(xl|sft)\b/gi, s=>s.toUpperCase()) : '');
  return {name, full: [name, detail].filter((v,i,a)=>v && a.indexOf(v)===i).join(' · ')};
}
function voiceInfo(song, t, translate, lyrics) {
  const p = song.params || {};
  if (['choir','humming'].includes(p.instrumental_voice)) return translate('studio_voice_'+p.instrumental_voice);
  if (p.instrumental === true || p.song_engine === 'stable-audio' || p.model_selection?.provider === 'stable-audio-3') return t[3];
  if(song.result_meta?.sioni_mixdown)return "";
  if (lyrics || p.instrumental === false) return t[4];
  return '';
}
export function libraryDisplay(React) {
  function TrackInfo({song,locale,translate,technical,lyrics}) {
    const t=words(locale),model=modelInfo(song);
    return <div className="m song-ledger-meta" title={technical || undefined}>{[song.result_meta?.sioni_mixdown?studioName(locale):model.name,voiceInfo(song,t,translate,lyrics)].filter(Boolean).join(' · ')}</div>;
  }
  function TrackDetails({song,locale,translate,duration,lyrics}) {
    const t=words(locale),p=song.params || {},m=song.result_meta || {};
    const voice=voiceInfo(song,t,translate,lyrics);
    const language=voice && voice!==t[3] && p.vocal_language && p.vocal_language!=='unknown' ? translate(p.vocal_language) : '';
    const rows=[[t[0],duration],m.sioni_mixdown?[studioName(locale),"Stereo · 48 kHz"]:[t[1],modelInfo(song).full],[t[2],[voice,language].filter(Boolean).join(' · ')]];
    const musical=[m.bpm ? m.bpm+' BPM' : '',m.keyscale,p.style].filter(Boolean).join(' · ');
    return <><dl className="song-facts">{rows.filter(([,v])=>v).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>{musical && <p className="song-musical-facts">{musical}</p>}</>;
  }
  function ActionsMenu({locale, children, folderLabel}) {
    const id=React.useId(),trigger=React.useRef(null),panel=React.useRef(null);
    const [open,setOpen]=React.useState(false);
    const label=folderLabel || words(locale)[5];
    React.useLayoutEffect(()=>{
      if(!open)return;
      const pop=panel.current, button=trigger.current;
      function position(){const rect=button.getBoundingClientRect();const width=pop.offsetWidth,height=pop.offsetHeight;pop.style.left=Math.max(6,Math.min(innerWidth-width-6,rect.right-width))+'px';pop.style.top=Math.max(6,rect.bottom+height+6<=innerHeight?rect.bottom+3:rect.top-height-3)+'px';}
      pop.showPopover();position();
      const first=pop.querySelector('button:not(:disabled), select:not(:disabled)');first?.focus({preventScroll:true});
      function dismiss(e){if(!pop.contains(e.target) && !button.contains(e.target))setOpen(false);}
      function escape(e){if(e.key==='Escape'){e.preventDefault();setOpen(false);button.focus({preventScroll:true});}}
      function scroll(e){if(!pop.contains(e.target))setOpen(false);}
      document.addEventListener('pointerdown',dismiss,true);document.addEventListener('keydown',escape);window.addEventListener('resize',position);document.addEventListener('scroll',scroll,true);
      return ()=>{document.removeEventListener('pointerdown',dismiss,true);document.removeEventListener('keydown',escape);window.removeEventListener('resize',position);document.removeEventListener('scroll',scroll,true);};
    },[open]);
    return <><button ref={trigger} className={folderLabel?'sek mini':'sek icon song-overflow'} type="button" title={label} aria-label={label} aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)}>{folderLabel || <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>}</button>{open && <div ref={panel} id={id} popover="manual" className={folderLabel?'sioni-folder-menu':'sioni-row-menu'} role="group" aria-label={label} onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget!==trigger.current)setOpen(false);}}>{children}</div>}</>;
  }
  return {TrackInfo,TrackDetails,ActionsMenu};
}
export function trackTime(song, format){
  const m=song.result_meta||{};
  if(Number.isFinite(m.duration) && m.duration>0)return format(m.duration);
  const planned=song.params?.duration;
  return song.status==='done' && Number.isFinite(planned) && planned>0 ? '≈ '+format(planned) : ''; 
}

// The footer and library share the active, filtered playback order.
const listeners=new Set();
let neighbours=0, stepTrack;
const listen=fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
export function bindTransport(previous,next,step){
  stepTrack=step;
  const value=(previous?1:0)|(next?2:0);
  if(value!==neighbours){neighbours=value;for(const listener of listeners)listener();}
}
export function transportButtons(React){
  function SkipTrack({direction,locale}) {
    const available=React.useSyncExternalStore(listen,()=>neighbours);
    const previous=direction<0,label=words(locale)[previous?6:7];
    return <button type="button" className="sek icon skip-track" disabled={!(available&(previous?1:2))} aria-label={label} title={label} onClick={()=>stepTrack?.(direction)}><svg viewBox="0 0 20 20" width="17" height="17" fill="currentColor" aria-hidden="true"><g transform={previous?'translate(20) scale(-1 1)':undefined}><path d="M4 3.8 13.5 10 4 16.2zM14 4h2v12h-2z"/></g></svg></button>;
  }
  return {SkipTrack};
}
export const folderWord = locale => words(locale)[8];
export const idleTitle = locale => ({de:"Kein Song ausgewählt", en:"No song selected", es:"Ninguna canción seleccionada", fr:"Aucun morceau sélectionné", it:"Nessun brano selezionato", pt:"Nenhuma faixa selecionada"})[locale] || "No song selected";
