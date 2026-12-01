import {songLyrics} from "./song-text.js";
import {parseLyricText,sungText} from "./lyric-timeline.js";

let foreground=0, preparing=null;
function note(backend,song,values){
  return backend.saveFolder(song.id,"@sioni-lyrics-state/"+JSON.stringify({file:song.file,finished:song.finished_at??null,...values}));
}
function sameTake(a,b){return a.id===b.id && a.file===b.file && a.finished_at===b.finished_at;}
export async function foregroundTimes(backend,song,signal,read){
  foreground++;
  try {
    const active=preparing;
    if(active && sameTake(active.song,song) && !active.controller.signal.aborted){
      const data=await active.job;
      signal.throwIfAborted();return data;
    }
    active?.controller.abort();
    const data=await read();
    signal.throwIfAborted();await note(backend,song,{done:true}).catch(()=>{});
    return data;
  } finally {foreground--;}
}

export function prepareLyrics(React,backend){
  return function usePrepareLyrics(){
    React.useEffect(()=>{
      let live=true,timer,checking=false,own=null;
      function schedule(ms){clearTimeout(timer);if(live)timer=setTimeout(check,ms);}
      async function check(){
        if(!live||checking)return;
        checking=true;
        let next=20000,song;
        try{
          if(foreground||preparing)return;
          const rows=await backend.songs({group:"@l"});
          if(!live||foreground||rows.length!==1)return;
          song=rows[0];
          const text=songLyrics(song);
          if(text && parseLyricText(text).some(r=>sungText(r.text) && (!Number.isFinite(r.start)||!Number.isFinite(r.end)))){
            const controller=new AbortController();
            own={song,controller,job:backend.lyricTimes(song.id,controller.signal)};
            preparing=own;
            await own.job;
            controller.signal.throwIfAborted();
          }
          if(live)await note(backend,song,{done:true});
          next=1000;
        }catch{
          if(live && song && !own?.controller.signal.aborted)await note(backend,song,{defer:true}).catch(()=>{});
          next=5000;
        }finally{
          if(preparing===own)preparing=null;
          own=null;checking=false;schedule(next);
        }
      }
      const wake=()=>{if(!checking)schedule(1500);};
      schedule(4000);
      window.addEventListener("sioni-library-updated",wake);
      return ()=>{live=false;clearTimeout(timer);own?.controller.abort();window.removeEventListener("sioni-library-updated",wake);};
    },[]);
  };
}
