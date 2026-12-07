import {join} from "../native-library.js";

const hex=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,"0"));
async function response(api,dir,id,signal){
  const source=api.convertFileSrc(join(dir,".sioni-studio-"+id+".json"));
  const end=performance.now()+300000;
  while(performance.now()<end){
    signal?.throwIfAborted();
    let result;
    try{const res=await fetch(source,{cache:"no-store",signal});if(res.ok)result=await res.json();}catch(e){if(signal?.aborted)throw e;}
    if(result){if(result.error)throw Error(result.error);return result.value;}
    await new Promise(ok=>setTimeout(ok,350));
  }
  throw Error("service");
}
export async function studioRequest(backend,intent,signal,consume) {
  const id=crypto.randomUUID(),dir=(await backend.settings()).songs_dir,api=window.__TAURI_INTERNALS__;
  try{
    signal?.throwIfAborted();await backend.saveFolder(id,"@sioni-studio/"+JSON.stringify(intent));
    const value=await response(api,dir,id,signal);
    if(!consume)return value;
    return await consume(value,async role=>{
      if(!/^[a-z0-9_-]{1,48}$/i.test(role))throw Error("missingAudio");
      const url=api.convertFileSrc(join(join(dir,".sioni-stems-"+id),role+".wav"));
      const r=await fetch(url,{cache:"no-store",signal});if(!r.ok)throw Error("missingAudio");return r.blob();
    });
  }finally{await backend.saveFolder(id,"@sioni-studio-finish").catch(()=>{});}
}
export async function libraryMaster(backend,p,blob,frames,signal,progress,committing) {
  const id=crypto.randomUUID(),dir=(await backend.settings()).songs_dir;
  let submitted=false,ack=false;
  try{
    const block=256*1024;
    for(let pos=0;pos<blob.size;pos+=block){
      signal.throwIfAborted();const bytes=new Uint8Array(await blob.slice(pos,pos+block).arrayBuffer());
      const text=Array.from(bytes,b=>hex[b]).join("");
      await backend.saveFolder(id,"@sioni-audio/"+JSON.stringify({part:pos/block,hex:text}));
      progress(Math.round(100*(pos+bytes.length)/blob.size));
    }
    signal.throwIfAborted();committing();
    await backend.saveFolder(id,"@sioni-studio/"+JSON.stringify({action:"master",bytes:blob.size,frames,bpm:p.bpm,name:p.name+" - Master"}));submitted=true;
    const result=await response(window.__TAURI_INTERNALS__,dir,id);
    ack=true;window.dispatchEvent(new Event("sioni-library-updated"));return result;
  }finally{
    if(!submitted||ack)await backend.saveFolder(id,"@sioni-studio-finish").catch(()=>{});
  }
}
