// No local socket or arbitrary URL. Use Song Studio's own task and asset APIs.
const action = 'ace-flash-v1', key = 'sioni-flash-task-v1', pause = ms => new Promise(done=>setTimeout(done,ms));
export const read = (key,def) => {try{return JSON.parse(localStorage.getItem(key))??def}catch{return def}};
export const save = (key,v)=>{try {localStorage.setItem(key,JSON.stringify(v))}catch{}};
export function store(React,backend){
 let state={models:null,profile:read('sioni-flash-variant','q8')==='f16'?'f16':'q8',active:null,reply:null,error:null,result:null};
 const listeners=new Set();
 const update=patch=>{state={...state,...patch};listeners.forEach(f=>f());};
 const subscribe=f=>{listeners.add(f);return ()=>listeners.delete(f)};
 const snapshot=()=>state;
 const cancel=async()=>{
  const job=state.active;
  if(!job || job.stopping || job.op==='status')return;
  update({active:{...job,stopping:true}});
  try{await backend.saveFolder(job.id,'@sioni-task-cancel')}
  catch(e){if(state.active?.id===job.id)update({error:String(e),active:job})}
 };
 const invoke=async(op,profile,options,resume)=>{
  if(state.active)return;
  const job=resume||{op,profile,id:crypto.randomUUID(),date:Date.now()};
  const isStatus=op==='status';
  update({active:job,error:null,reply:{state:isStatus?'status':'start'},...(op==='generate'?{result:null}:{})});
  let terminal=false,started=false;
  try{
   const {songs_dir:dir}=await backend.settings();
   if(!dir)throw Error('unavailable');
   if(!resume){
    const req={action,op,profile,...(op==='remove'?{confirm:options}:op==='suggest_title'?{song:options}:{options})};
    await backend.saveFolder(job.id,'@sioni-production/'+JSON.stringify(req));
    if(!isStatus)save(key,job);
   }
   const file=window.__TAURI_INTERNALS__.convertFileSrc(dir.replace(/[\\/]+$/,'')+'\\sioni-task-'+job.id+'.json');
   let last=Date.now();
   for(;;){
    await pause(isStatus?250:480);
    let r;
    try{const response=await fetch(file,{cache:'no-store'});if(response.ok)r=await response.json()}catch{}
    if(!r){
     if(Date.now()-last>(started?60000:15000)){await cancel();throw Error('unavailable')}
     continue;
    }
    started=true;last=Date.now();
    update({reply:r});
    if(!['done','error','cancelled'].includes(r.state))continue;
    terminal=true;
    if(r.state==='error'){
     if(r.models)update({models:r.models,...(r.dir?{dir:r.dir}:{})});
     throw Error(r.error);
    }
    if(r.state==='cancelled'){
     if(r.models)update({models:r.models});
     break
    }
    const value=r.result;
    if(value?.models)update({models:value.models,dir:value.dir,lm:value.lyric_model});
    if(value?.song){update({result:value}); window.dispatchEvent(new Event('sioni-library-updated'))}
    return value;
   }
  }catch(e){update({error:e.message||String(e)})}
  finally{
   if(terminal)backend.saveFolder(job.id,'@sioni-task-read').catch(()=>{});
   if(!isStatus)save(key,null);
   update({active:null});
  }
 };
 const refresh=()=>invoke('status');
 const mount=()=>{
  if(state.active)return;
  const resume=read(key,null);
  if(resume&&/^[a-f0-9-]{36}$/.test(resume.id)&&Date.now()-resume.date<86400000){
   invoke(resume.op,resume.profile,null,resume).then(()=>{if(!state.models&&!state.error)refresh()});
  }else if(!state.models)refresh();
 };
 function useStore(){
  const view=React.useSyncExternalStore(subscribe,snapshot);
  React.useEffect(mount,[]);
  return view;
 }
 const choose=profile=>{save('sioni-flash-variant',profile);update({profile,result:null,error:null,reply:null})};
 return {useStore,invoke,cancel,choose,refresh,subscribe,snapshot,clear:()=>update({result:null,reply:null,error:null})}
}
