import {uid} from "./project.js";

const activeKey="sioni-multitrack-active";
let connection;
function database() {
  if(!connection) connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open("sioni-production-projects",1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore("projects",{keyPath:"id"});
      db.createObjectStore("audio",{keyPath:["project","id"]});
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=null;};resolve(db);};
    request.onerror=()=>{connection=null;reject(request.error);};
  });
  return connection;
}
async function read(store,method,key) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction(store).objectStore(store)[method](key);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
export const listProjects=async()=> (await read("projects","getAll")).sort((a,b)=>b.updated-a.updated);
export const getProject=id=>read("projects","get",id);
export const getAudio=async(project,id)=>{
  const record=await read("audio","get",[project,id]);
  if(!record?.blob)throw Error("missingAudio");
  return record.blob;
};
export const lastProject=()=>{try{return localStorage.getItem(activeKey);}catch{return null;}};
export const rememberProject=id=>{try{localStorage.setItem(activeKey,id);}catch{}};
export async function commit(next,revision,files=[]) {
  const db=await database();
  const saved={...next, revision:revision+1, updated:Date.now()};
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(["projects","audio"],"readwrite");
    const projects=tx.objectStore("projects"),check=projects.get(next.id);
    let error;
    check.onsuccess=()=>{
      if((check.result?.revision??0)!==revision){error=new Error("changed");tx.abort();return;}
      for(const {id,blob} of files)tx.objectStore("audio").put({id,project:next.id,blob});
      projects.put(saved);
    };
    tx.oncomplete=()=>resolve(saved);tx.onabort=()=>reject(error||tx.error||Error("storage"));
  });
}
export async function deleteProject(project) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(["projects","audio"],"readwrite");
    const store=tx.objectStore("projects"),q=store.get(project.id);
    q.onsuccess=()=>{
      if(q.result?.revision!==project.revision){tx.abort();return;}
      store.delete(project.id);
      tx.objectStore("audio").delete(IDBKeyRange.bound([project.id,""],[project.id,[]],false,true));
    };
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error("changed"));
  });
}
const magic="SIONIPR1", enc=new TextEncoder();
async function digest(blob){
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}
export async function projectFile(p) {
  const used=new Set(p.clips.map(c=>c.source));
  const sources=p.sources.filter(s=>used.has(s.id));
  const blobs=[],hashes=[];
  for(const s of sources){const blob=await getAudio(p.id,s.id);blobs.push(blob);hashes.push(await digest(blob));}
  const header=enc.encode(JSON.stringify({project:{...p,sources},sizes:blobs.map(b=>b.size),hashes}));
  const size=new Uint8Array(4);new DataView(size.buffer).setUint32(0,header.length,true);
  return new Blob([enc.encode(magic),size,header,...blobs],{type:"application/octet-stream"});
}
const validId=s=>typeof s==="string" && /^[a-zA-Z0-9_-]{1,80}$/.test(s);
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const positiveInt=n=>Number.isSafeInteger(n)&&n>0;
function validate(p) {
  const text=s=>typeof s==="string" && s.trim().length>0 && s.length<=512;
  const group=a=>Array.isArray(a)&&a.every(x=>x&&validId(x.id))&&new Set(a.map(x=>x.id)).size===a.length;
  if(!p || p.version!==1 || !text(p.name)||!finite(p.bpm,30,300)||!finite(p.master,-48,12)||typeof p.limiter!=="boolean"||
     ![p.sources,p.tracks,p.clips].every(group))return false;
  const sources=new Map(p.sources.map(s=>[s.id,s])),lanes=new Set(p.tracks.map(t=>t.id));
  if(!p.sources.every(s=>text(s.name)&&positiveInt(s.frames)&&Array.isArray(s.peaks)&&s.peaks.length<=8192&&s.peaks.every(n=>finite(n,0,1))))return false;
  if(!p.tracks.every(t=>text(t.name)&&finite(t.gain,-48,12)&&finite(t.pan,-1,1)&&[t.bass,t.mid,t.treble].every(n=>finite(n,-18,18))&&finite(t.comp,0,1)&&typeof t.solo==="boolean"&&typeof t.mute==="boolean"))return false;
  return p.clips.every(c=>{
    const s=sources.get(c.source);
    return s&&lanes.has(c.track)&&[c.at,c.offset,c.inStart,c.inEnd,c.outStart,c.outEnd].every(n=>Number.isSafeInteger(n)&&n>=0)&&positiveInt(c.length)&&
      c.offset+c.length<=s.frames&&Number.isSafeInteger(c.at+c.length)&&c.inStart<=c.inEnd&&c.outStart<=c.outEnd&&c.inEnd<=s.frames&&c.outEnd<=s.frames;
  });
}
export async function openProjectFile(file,verifySource) {
  if(file.size<12||new TextDecoder().decode(await file.slice(0,8).arrayBuffer())!==magic)throw Error("badProject");
  const size=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
  if(size>32*1024*1024 || size>file.size-12)throw Error("badProject");
  let header;
  try{header=JSON.parse(await file.slice(12,12+size).text());}catch{throw Error("badProject");}
  const p=header?.project,sizes=header?.sizes,hashes=header?.hashes;
  if(!validate(p)||!Array.isArray(sizes)||!Array.isArray(hashes)||hashes.length!==sizes.length||p.sources.length!==sizes.length||!sizes.every(positiveInt)||
    sizes.reduce((a,b)=>a+b,12+size)!==file.size)throw Error("badProject");
  const files=[];let pos=12+size;
  for(let i=0;i<sizes.length;i++){
    const blob=file.slice(pos,pos+sizes[i]);pos+=sizes[i];
    if(await digest(blob)!==hashes[i]||await verifySource(blob,p.sources[i])!==p.sources[i].frames)throw Error("badProject");
    files.push({id:p.sources[i].id,blob});
  }
  return commit({...p,id:uid()},0,files);
}
