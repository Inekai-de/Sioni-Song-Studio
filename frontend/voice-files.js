import {hash,join,same} from "./native-library.js";

// Profile metadata lives in the engine's SQLite database. File capabilities
// are local to this WebView and never go into a library backup.
const rights={mode:"readwrite"};
const prefix="@sioni-voice/";
const fileName=id=>id+".wav";
const normal=path=>String(path).replace(/\\/g,"/").replace(/^\/\/\?\//,"").replace(/\/+$/,"").toLowerCase();
const valid=id=>typeof id==="string" && /^[\w-]{1,60}$/.test(id);
let connection;
async function storage(){
  return connection ||= new Promise((resolve,reject)=>{
    const q=indexedDB.open("sioni-managed-voices",1);
    q.onupgradeneeded=()=>{q.result.createObjectStore("state");};
    q.onsuccess=()=>{q.result.onversionchange=()=>{q.result.close();connection=undefined;};resolve(q.result);};
    q.onerror=()=>reject(q.error);
  }).catch(e=>{connection=undefined;throw e;});
}
async function state(method,key,value){
  const db=await storage();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("state",method==="get"||method==="getAllKeys"?"readonly":"readwrite");
    const store=tx.objectStore("state");
    const req=method==="put"?store.put(value,key):method==="getAllKeys"?store.getAllKeys():store[method](key);
    tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);
  });
}
const lock=(id,work)=>navigator.locks.request("sioni-voice:"+id,work);
const action=(backend,verb,id,name=id)=>backend.saveFolder(name,prefix+verb+"/"+id);
export async function renameVoice(backend,id,name){
  name=name.trim();
  if(!valid(id)||!name||[...name].length>60)throw Error("voice_name");
  await lock(id,()=>action(backend,"rename",id,name));
}
export const lastDirectory=()=>state("get","directory");
export async function expectedDirectories(backend){
  const api=window.__TAURI_INTERNALS__;
  const boot=await backend.bootstrap((await api.invoke("startup_status")).attempt);
  const roots=[...new Set([boot.settings?.songs_dir,boot.data_dir].filter(Boolean).map(root=>join(root,"Stimmen")))];
  const locations=await Promise.all(roots.map(async root=>{
    try{return {root,exists:normal(await backend.dialogDirectory(root,null,false))===normal(root)};}
    catch{return {root,exists:false};}
  }));
  return locations.sort((a,b)=>Number(b.exists)-Number(a.exists)).map(row=>row.root);
}
async function chooseDirectory(previous){
  if(previous && (await previous.queryPermission(rights)==="granted" || await previous.requestPermission(rights)==="granted")) return previous;
  const chosen=await window.showDirectoryPicker({id:"sioni-voice-audio",startIn:"music",mode:"readwrite"});
  if(normal(chosen.name)==="stimmen")return chosen;
  try{return await chosen.getDirectoryHandle("Stimmen");}catch{throw Error("sioni_voice_folder");}
}
async function matchesFile(backend,id,root,name){
  try{
    await action(backend,"path",join(root,name).replace(/\\/g,"/"),id);
    return {root,name,shared:false};
  }catch(e){
    if(String(e).includes("sioni_voice_shared"))return {root,name,shared:true};
    if(String(e).includes("sioni_voice_relative"))return {root,name,relative:true};
    if(String(e).includes("sioni_voice_folder"))return null;
    throw e;
  }
}
async function checkedDirectory(handle,roots,backend,id,first=fileName(id)){
  // File System Access does not expose an absolute path. A one-use empty
  // directory proves the selected handle is the very same physical folder
  // that the native app sees. Equal names and even equal WAVs are insufficient.
  const probe=".sioni-check-"+crypto.randomUUID();
  await handle.getDirectoryHandle(probe,{create:true});
  try{
    for(const root of roots){
      const path=join(root,probe);
      if(normal(await backend.dialogDirectory(path,null,false))!==normal(path))continue;
      const direct=await matchesFile(backend,id,root,first);
      if(direct)return direct;
      // Older/moved installations may use an independent generated filename.
      for await(const [name,entry] of handle.entries()){
        if(entry.kind!=="file" || name===first || !/^[^/\\:]+\.wav$/i.test(name))continue;
        const actual=await matchesFile(backend,id,root,name);
        if(actual)return actual;
      }
    }
    throw Error("sioni_voice_folder");
  }finally{await handle.removeEntry(probe);}
}
async function fileAt(dir,name){
  try{return await (await dir.getFileHandle(name)).getFile();}
  catch(e){if(e.name==="NotFoundError")return null;throw e;}
}
async function recoverOne(backend,key){
  const id=key.slice(4);
  return lock(id,async()=>{
    const record=await state("get",key);
    if(!record || !valid(id))return;
    if(await record.directory.queryPermission(rights)!=="granted")return;
    // Check the persisted handle against the original root before reconciling.
    const listed=await backend.songVoices();
    if(!listed.some(v=>v.id===id)){await state("delete",key);return true;}
    const target=await checkedDirectory(record.directory,[record.root],backend,id,record.name);
    const exists=await fileAt(record.directory,target.name);
    await action(backend,exists?"cancel":"finish",id);
    await state("delete",key);
    return true;
  });
}
export async function recoverVoices(backend){
  let changed=false;
  for(const key of await state("getAllKeys"))if(typeof key==="string"&&key.startsWith("job:"))changed=await recoverOne(backend,key)||changed;
  return changed;
}
export async function removeVoice(backend,id,cached,roots){
  if(!valid(id))throw Error("sioni_voice_missing");
  if(!window.showDirectoryPicker || !navigator.locks)throw Error("sioni_voice_unavailable");
  // Ask for the grant from the explicit confirmation click, before taking a lock.
  const dir=await chooseDirectory(cached);
  const key="job:"+id;
  return lock(id,async()=>{
    const {root,name,shared,relative}=await checkedDirectory(dir,roots,backend,id);
    await state("put","directory",dir);
    const sample=await fileAt(dir,name);
    if(relative&&sample){
      const actual=await backend.previewVoice(id);
      if(actual.size!==sample.size || !same(await hash(await actual.arrayBuffer()),await hash(await sample.arrayBuffer())))throw Error("sioni_voice_folder");
    }else if(relative){
      // A moved or copied folder must never make a live sample look missing.
      let actual;
      try{actual=await backend.previewVoice(id);}catch{ /* Native path and directory already verified. */ }
      if(actual?.size)throw Error("sioni_voice_folder");
    }
    await state("put",key,{root,name,directory:dir});
    let reserved=false, removed=false;
    try {
      await action(backend,"begin",id);
      reserved=true;
      if(sample&&!shared)await dir.removeEntry(name);
      removed=true;
      await action(backend,"finish",id);
      await state("delete",key);
    } catch(error) {
      if(!removed){
        if(reserved)await action(backend,"cancel",id);
        await state("delete",key);
      }
      throw error;
    }
  });
}
