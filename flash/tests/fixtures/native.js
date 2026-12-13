// The native IPC boundary is faked. React, the production player, and IndexedDB run in Chromium.
(globalThis => {
  const models = globalThis.testModels;
  const select = { provider: "ace-step", synthesis: "acestep-v15-sft-Q8_0.gguf", language: "acestep-5Hz-lm-1.7B-Q8_0.gguf" };
  const hardware = { ram_bytes: 64*1024**3, gpu: "RX 7900 XT", recommended_lm: "1.7B", vram_bytes: 20*1024**3, platform: "windows", vae_chunk:256, cpu_only:false };
  const settings = { cpu_iteration_behavior:"ask", models_dir:"C:/models",songs_dir:"D:/Songs",lm_model:select.language,expert_mode:false,dit:"standard",model_provider:select.provider,synthesis_model:select.synthesis,lm_device:"auto",export_format:"wav",poll_interval:1.5,timeout_minutes:30,mode:"single",vae_chunk:256,tested_fingerprint:"test",setup_complete:true,recommended_profiles:[select],extended_audio_formats:true };
  const defaults = { duration:90,bpm:0,inference_steps:30,lm_temperature:1.2,variants:1 };
  const component = { state:"confirmed",backend:"vulkan",device:"Vulkan0",reason:null };
  const titles = ["Black Knight","Black Knight","Orbit","Pulse","Beyond","Waiting","Gone","Error","Finale"];
  const songs = Array.from({length:47}, (_,i) => ({
    id:"song-"+i,group_id:"group-"+i,title:titles[i]||"Track "+String(i).padStart(2,"0"),caption:"Example",letter:"",
    created_at:"2026-11-24T12:03:00Z",started_at:"2026-11-24T12:03:00Z",finished_at:"2026-11-24T12:04:00Z",
    status:i===5?"queued":i===7?"error":"done",audio_missing:i===6,favorite:i===0||i===2,folder_id:i%2?"odd":null,
    params:{prompt:"Cinematic",duration:24,bpm:96,inference_steps:80,style:"synth",vocal_language:"de",model_selection:select},
    result_meta:null,file:"test.wav",path:"D:/Songs/test.wav",lyrics:"[Verse]\nHeute Nacht\nÜber mir die Sterne",seed:42,message:null
  }));
  const callbacks = new Map();
  let serial = 1;
  const listeners = new Map(), running = new Map();
  const work = globalThis.workFixture;
  globalThis.generations = [];
  globalThis.emitStudio = (event,payload) => {
    for (const id of listeners.get(event) || []) callbacks.get(id)?.({event,id,payload});
  };
  globalThis.fixtureVariants=()=>{
    for (const [i,letter] of [[0,"A"],[1,"B"]]) {
      songs[i].group_id="shared-job";
      songs[i].letter=letter;
    }
    globalThis.emitStudio("library-changed",{});
  };
  globalThis.fixtureExpand=(count)=>{
    while(songs.length<count) {
      const i=songs.length;
      songs.push({...songs[0],id:"song-"+i,group_id:"group-"+i,title:"Track "+i,letter:"",favorite:false});
    }
    globalThis.emitStudio("library-changed",{});
  };
  globalThis.fixtureTick=(id,sequence,elapsed)=>{
    const event={job_id:id,phase:"dit",sequence,elapsed_seconds:elapsed,step:sequence,total_steps:1000};
    running.set(id,event);globalThis.emitStudio("generation-progress",event);
  };
  globalThis.fixtureRun=(id,phase,sequence,elapsed_seconds)=>{
    const song=songs.find(s=>s.id===id);
    song.status="running";song.started_at="2026-11-26T12:00:00Z";song.finished_at=null;
    const data={job_id:id,phase,sequence,elapsed_seconds,step:null,total_steps:null};
    running.set(id,data);globalThis.emitStudio("generation-progress",data);
    globalThis.emitStudio("library-changed",{});
  };
  globalThis.fixtureFinish=(id,seconds=60)=>{
    const song=songs.find(s=>s.id===id);song.status="done";song.finished_at=new Date(Date.parse(song.started_at)+seconds*1000).toISOString();
    running.delete(id);globalThis.emitStudio("library-changed",{});
  };
  globalThis.requests = [];
  globalThis.audioReads = [];
  globalThis.mediaStarts = [];
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    globalThis.testMedia = this; globalThis.mediaStarts.push(globalThis.audioReads.at(-1));
    return nativePlay.apply(this, arguments);
  };
  globalThis.testEnd = () => { const media=globalThis.testMedia; media.currentTime=media.duration-0.06; };
  function wav() {
    const count=24*8000, data=new ArrayBuffer(44+count*2), v=new DataView(data);
    const chars=(p,s)=>Array.from(s,(c,i)=>v.setUint8(p+i,c.charCodeAt(0)));
    chars(0,"RIFF"); v.setUint32(4,data.byteLength-8,true); chars(8,"WAVE"); chars(12,"fmt ");
    v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);
    v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);chars(36,"data");v.setUint32(40,count*2,true);
    for(let i=0;i<count;i++)v.setInt16(44+i*2,Math.round(Math.sin(i*Math.PI/40)*1600),true);
    return data;
  }
  globalThis.__TAURI_INTERNALS__ = {
    metadata:{currentWindow:{label:"main"},currentWebview:{label:"main",windowLabel:"main"}},
    transformCallback(fn,once){const id=serial++; callbacks.set(id,p=>{if(once)callbacks.delete(id);fn?.(p)});return id},
    unregisterCallback:(id)=>callbacks.delete(id),convertFileSrc:s=>s,invoke:async(name,args={})=>{
      globalThis.requests.push(name);
      switch(name){
        case "startup_status":return {attempt:1};
        case "startup_allowed":return true;
        case "bootstrap":return {needs_setup:false,version:"0.1.7",data_dir:"C:/Data",error:null,manifest:models.manifest,title_model:models["title-model"].model,settings,hardware,recommended_profiles:[select]};
        case "get_settings":return settings;
        case "get_generation_form_preferences":return defaults;
        case "generation_policy":return {backend:"gpu",detected_backend:"vulkan",cpu_iteration_behavior:"ask",recommended_steps:80,defaults};
        case "model_catalog":return {...models.catalog,expert_mode:false,selection:select,recommended_profiles:[select],hardware,free_bytes:null,models_dir:"C:/models",busy:false,title_model:{...models["title-model"].model,verified:true,present:true,partial_bytes:0},models:models.catalog.models.map(m=>({...m,verified:true,present:true,partial_bytes:0}))};
        case "queue":return {running:[...running.keys()].map(id=>({id})),queued:1,active:!!running.size,progress:[...running.values()].at(-1)||null,library:{count:songs.length,bytes:2024000000}};
        case "health": return {ok:true,backend_status:{state:"running",synthesis:component,language_model:component}};
        case "list_songs":{
          const {q,favorites,folder,group}=args.filter||{};
          const batch=group?.startsWith("@p")?new Set(JSON.parse(group.slice(2))):null;
          if(batch)(window.sioniPageReads||=[]).push(batch.size);
          const rows=songs.filter(s=>(!q||[s.title,s.caption,s.lyrics].some(value=>(value||"").toLowerCase().includes(q.toLowerCase())))&&(!favorites||s.favorite)&&(!folder||(folder==="none"?!s.folder_id:s.folder_id===folder))&&(!batch||batch.has(s.id)));
          if(group==="@l")return [];
          if(group==="@i")return rows.map(s=>({...s,params:{_sioni_i:JSON.stringify([s.params,s.result_meta,s.lyrics,s.seed])},lyrics:null,result_meta:null}));
          return rows;
        }
        case "get_song":return songs.find(s=>s.id===args.id);
        case "patch_song":{const s=songs.find(s=>s.id===args.id);Object.assign(s,args.patch);return s;}
        case "list_folders":return {all:songs.length,none:24,folders:[{id:"odd",name:"Collection",count:23}]};
        case "read_song_audio":globalThis.audioReads.push(args.id);return wav();
        case "list_voices":case "list_voice_profiles":return [];
        case "list_song_voices":return work && !globalThis.fixtureVoiceGone ? [{id:"voice-chris",name:"Meine Aufnahme"}] : [];
        case "song_engine_catalog":return ["yue2","minimax_music3","heartmula"].map(id=>({id,ready:true,bytes:1000,license:"test"}));
        case "generate":{
          const req=structuredClone(args.request);globalThis.generations.push(req);
          const group="test-"+globalThis.generations.length;
          const count=req.variants||1;
          const created=Array.from({length:count},(_,i)=>{
            const id=count===1?group:group+"-"+i;
            return {...songs[0],id,title:req.title||id,params:req,group_id:"job-"+group,
                    letter:count>1?String.fromCharCode(65+i):"",lyrics:req.lyrics,result_meta:null,audio_missing:false,
                    finished_at:"2026-11-26T12:01:00Z",status:"done"};
          });
          songs.unshift(...created);return {ids:created.map(song=>song.id)};
        }
        case "plugin:event|listen":{
          const ids=listeners.get(args.event)||[];ids.push(args.handler);listeners.set(args.event,ids);return serial++;
        }
        case "startup_error":console.error("Startup error",JSON.stringify(args));return;
        default:return null;
      }
    }
  };
  globalThis.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}};
  try { if (!localStorage.getItem("ui_lang")) localStorage.setItem("ui_lang","de"); } catch {}
})(window);
// Earliest model status requests can arrive as soon as the creator mounts.
{
  const api=window.__TAURI_INTERNALS__, prior=api.invoke, map=api.convertFileSrc, original=window.fetch.bind(window), replies=new Map();
  api.invoke=async(name,args={})=>{
    if(name==='save_folder' && String(args.id).startsWith('@sioni-production/')){
      const intent=JSON.parse(args.id.slice(18));
      if(intent.action==='model-load'||intent.action==='model-resident'){
        replies.set(args.name,{state:'done',result:{phase:intent.action==='model-load'?'uninstalled':'empty'}});return {};
      }
    }
    return prior(name,args);
  };
  api.convertFileSrc=s=>{const id=String(s).match(/sioni-task-([a-f0-9-]+)\.json$/)?.[1];return id&&replies.has(id)?'sioni-fixture:'+id:map(s);};
  window.fetch=(url,options)=>String(url).startsWith('sioni-fixture:')?Promise.resolve(new Response(JSON.stringify(replies.get(String(url).slice(14))))):original(url,options);
}
// A plain UI fixture has empty analysis and training archives. Integration tests
// can override these two read paths with the actual SQLite store and native service.
{
  const api=window.__TAURI_INTERNALS__, prior=api.invoke, map=api.convertFileSrc, previous=window.fetch.bind(window);
  const misses=new Set();
  api.invoke=async(name,args={})=>{
    if(name==='list_songs' && args.filter?.group==='@a')return [];
    if(name==='save_folder' && args.id?.startsWith('@sioni-studio/') && JSON.parse(args.id.slice(14)).action==='analysis-lookup') {
      misses.add(args.name);return {};
    }
    return prior(name,args);
  };
  api.convertFileSrc=s=>{const id=String(s).match(/\.sioni-studio-([a-f0-9-]+)\.json$/)?.[1];return misses.has(id)?'test-cache-miss:'+id:map(s);};
  window.fetch=(url,options)=>String(url).startsWith('test-cache-miss:')?Promise.resolve(Response.json({value:null})):previous(url,options);
}
