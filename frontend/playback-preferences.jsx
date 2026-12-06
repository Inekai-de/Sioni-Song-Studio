import {getAutoplay,setAutoplay} from './autoplay.jsx';

const prefKey='sioni-playback-preferences:v1';
const labels={
 de:['Wiedergabe','Player, Schallplatte und Songtext','Autoplay','Spielt die aktuelle Auswahl der Reihe nach ab.','Schallplatte drehen','Dreht das Cover während der Wiedergabe.','Songtext automatisch scrollen','Hält die gerade gesungene Zeile im Blick.'],
 en:['Playback','Player, record and lyrics','Autoplay','Play the current selection in order.','Rotate record','Rotate the artwork during playback.','Scroll lyrics automatically','Keep the current lyric line in view.'],
 fr:['Lecture','Lecteur, disque et paroles','Lecture automatique','Lire la sélection dans l’ordre.','Faire tourner le disque','Animer la pochette pendant la lecture.','Défilement des paroles','Garder la ligne chantée à l’écran.'],
 es:['Reproducción','Reproductor, disco y letras','Reproducción automática','Reproducir la selección en orden.','Girar el disco','Animar la portada durante la reproducción.','Desplazar las letras','Mantener la línea actual a la vista.'],
 it:['Riproduzione','Lettore, disco e testi','Riproduzione automatica','Riproduci la selezione in ordine.','Ruota il disco','Anima la copertina durante la riproduzione.','Scorri il testo','Mantieni visibile il verso corrente.'],
 pt:['Reprodução','Reprodutor, disco e letras','Reprodução automática','Reproduzir a seleção por ordem.','Rodar o disco','Animar a capa durante a reprodução.','Deslocar a letra','Manter a linha atual visível.']
};
function stored(){try{return JSON.parse(localStorage.getItem(prefKey))||{};}catch{return {};}}
function read(){const v=stored();return {autoplay:getAutoplay(),spin:v.spin!==false,follow:v.follow!==false};}
const lang=()=>labels[document.documentElement.lang]||labels.en;
export const playbackLabel=i=>lang()[i];
let followLyrics=true;
export const lyricsFollow=()=>followLyrics;
function apply(){const value=read();document.documentElement.dataset.recordMotion=value.spin?'on':'off';followLyrics=value.follow;}
export function playbackPreferences(React){
  function usePreferences(open){
    const [initial,reset]=React.useState(read),[draft,set]=React.useState(read);
    React.useEffect(()=>{if(open){const snapshot=read();reset(snapshot);set(snapshot);}},[open]);
    function commit(){
      if(draft.autoplay!==initial.autoplay)setAutoplay(draft.autoplay);
      if(draft.spin!==initial.spin||draft.follow!==initial.follow){localStorage.setItem(prefKey,JSON.stringify({spin:draft.spin,follow:draft.follow}));apply();}
      reset(draft);
    }
    return {draft,set,commit,revert:()=>set(initial),dirty:['autoplay','spin','follow'].some(k=>initial[k]!==draft[k])};
  }
  function PlaybackSettings({options}){
    const t=lang();return <div className="sioni-playback-settings">{['autoplay','spin','follow'].map((key,i)=><label className="sioni-pref-row" key={key}>
      <span><strong>{t[2+i*2]}</strong><small>{t[3+i*2]}</small></span><input type="checkbox" role="switch" aria-label={t[2+i*2]} checked={options.draft[key]} onChange={event=>options.set({...options.draft,[key]:event.target.checked})}/>
    </label>)}</div>;
  }
  function PlaybackAppearance(){React.useLayoutEffect(()=>{apply();const sync=e=>{if(e.key===prefKey||e.key===null)apply();};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);},[]);return null;}
  return {usePreferences,PlaybackSettings,PlaybackAppearance,playbackLabel,lyricsFollow};
}
