import {checkWorkBackup} from "./work-backup.js";
import {clearPendingRestore, exportStudio, finishStudioRestore, importedTimings, pendingRestore, stageRestore} from "./category-store.js";
import {hash, importDatabase, join, same, sourceCatalog} from "./native-library.js";
const magic = new TextEncoder().encode("SIONIBK1");
const chunkSize = 2 ** 20;
const maxManifest = 256 * 1024 ** 2;
const validId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(id);
const fail = code => {throw new Error(code);};
const abort = signal => signal?.throwIfAborted();
const bytesOf = value => value instanceof Uint8Array ? value : new Uint8Array(value);
function safeName(value) {
  return typeof value==="string" && !!value && value.length<=255 && value !== "." && value !== ".." &&
    !/[\\/:*?"<>|\x00-\x1f]/.test(value) && !/[. ]$/.test(value) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value);
}
function keys(rows, field) {
  if (!Array.isArray(rows)) fail("bad");
  const set = new Set();
  for (const row of rows) {
    if (!row || !validId(row[field]) || set.has(row[field])) fail("bad");
    set.add(row[field]);
  }
  return set;
}
function originals(songs) {
  const names=new Map();
  for (const row of songs) {
    if (!row.file || row.audio_missing) continue;
    const key=row.file.toLowerCase(), previous=names.get(key);
    if (previous && previous.file !== row.file) fail("bad");
    if (!previous) names.set(key, {id:row.id,file:row.file});
  }
  return [...names.values()];
}
function parseObject(input) {
  try {const obj=JSON.parse(input);return !!obj && typeof obj==="object" && !Array.isArray(obj);} catch {return false;}
}
function named(rows, colored) {
  const ids=keys(rows,"id"), names=new Set();
  for(const row of rows) {
    if(typeof row.name!=="string" || !row.name.trim() || row.name.length>60)fail("bad");
    const key=row.name.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
    if(key!==row.nameKey || names.has(key) || (colored && !/^#[\da-f]{6}$/i.test(row.color)))fail("bad");
    names.add(key);
  }
  return ids;
}
function validate(m) {
  if(![1,2].includes(m?.version) || !validId(m.id) || !m.catalog || !m.studio)fail("bad");
  const {songs,folders,timings}=m.catalog, meta=m.studio;
  const ids=keys(songs,"id");keys(folders,"id");
  for(const row of songs) {
    if(typeof row.caption!=="string" || typeof row.group_id!=="string" || typeof row.created_at!=="string" ||
      typeof row.seed!=="string" || !/^-?\d{1,19}$/.test(row.seed) || BigInt(row.seed)<-9223372036854775808n || BigInt(row.seed)>9223372036854775807n ||
      !parseObject(row.params) || (row.result_meta!==null && !parseObject(row.result_meta)) ||
      (row.file!==null && !safeName(row.file)) || ![0,1].includes(row.audio_missing) || ![0,1].includes(row.favorite))fail("bad");
    if (["running","queued"].includes(row.status))fail("busy");
  }
  for(const row of folders)if(typeof row.name!=="string" || typeof row.created_at!=="string")fail("bad");
  keys(timings,"song_id");
  for(const row of timings) {
    if(!ids.has(row.song_id) || typeof row.signature!=="string" || !Array.isArray(JSON.parse(row.segments)))fail("bad");
  }
  checkWorkBackup(meta,songs,m.version,keys,named,fail);
  const cats=named(meta.categories,true);
  keys(meta.songCategories,"songId"); keys(meta.markers,"songId"); named(meta.playlists,false);
  for(const row of meta.songCategories)if(!ids.has(row.songId)||!cats.has(row.categoryId))fail("bad");
  for(const row of meta.markers)if(!ids.has(row.songId)||!Number.isFinite(row.seconds)||row.seconds<0)fail("bad");
  for(const row of meta.playlists)if(!Array.isArray(row.songIds)||new Set(row.songIds).size!==row.songIds.length||row.songIds.some(id=>!ids.has(id)))fail("bad");
  keys(m.covers,"songId");
  for(const row of m.covers)if(!ids.has(row.songId)||typeof row.data!=="string"||!/^data:image\/(webp|png|jpeg);base64,[\da-z+/=]+$/i.test(row.data))fail("bad");
  return originals(songs);
}
let coverConnection;
async function coversDb() {
  return coverConnection ||= new Promise((resolve,reject)=>{
    const req=indexedDB.open("sioni-song-covers",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("covers");
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  }).catch(cause=>{coverConnection=undefined;throw cause;});
}
async function readCovers(ids) {
  const db=await coversDb();
  return new Promise((resolve,reject)=>{
    const rows=[], tx=db.transaction("covers"), req=tx.objectStore("covers").openCursor();
    req.onsuccess=()=>{const cur=req.result;if(cur){if(ids.has(cur.key))rows.push({songId:cur.key,data:cur.value});cur.continue();}};
    tx.oncomplete=()=>resolve(rows);tx.onabort=()=>reject(tx.error);
  });
}
async function writeCovers(records,ids) {
  const db=await coversDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("covers","readwrite"), store=tx.objectStore("covers");
    const byId=new Map(records.map(row=>[row.songId,row.data]));
    for(const id of ids) {if(byId.has(id))store.put(byId.get(id),id);else store.delete(id);}
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
}
async function studioFor(ids) {
  const studio=await exportStudio();
  studio.songCategories=studio.songCategories.filter(row=>ids.has(row.songId));
  for(const name of ["markers","primaryTakes","manualLyrics","shortTests","runTimings"]) studio[name]=studio[name].filter(row=>ids.has(row.songId));
  studio.playlists=studio.playlists.map(row=>({...row,songIds:row.songIds.filter(id=>ids.has(id))}));
  return studio;
}
async function snapshot(root, id) {
  const catalog=await sourceCatalog(root), ids=new Set(catalog.songs.map(s=>s.id));
  const sourceTimes=new Map(catalog.timings.map(row=>[row.song_id,row]));
  for(const row of await importedTimings())if(ids.has(row.song_id)&&!sourceTimes.has(row.song_id))sourceTimes.set(row.song_id,{song_id:row.song_id,signature:row.signature,segments:row.segments});
  catalog.timings=[...sourceTimes.values()].sort((a,b)=>a.song_id.localeCompare(b.song_id,"en"));
  const [studio,covers]=await Promise.all([studioFor(ids),readCovers(ids)]);
  return {version:2,id,catalog,studio,covers};
}
function sizeBytes(length) {const out=new Uint8Array(8);new DataView(out.buffer).setBigUint64(0,BigInt(length),true);return out;}
async function fingerprint(parts) {
  const bytes=new Uint8Array(parts.length*32);
  parts.forEach((part,i)=>bytes.set(part,i*32));return hash(bytes);
}
async function recordDigest(data,signal) {
  const parts=[];
  for(let p=0;p<data.length;p+=chunkSize){abort(signal);parts.push(await hash(data.subarray(p,p+chunkSize)));}
  return fingerprint(parts);
}
export async function saveArchive(file,root,backend,progress,signal) {
  const manifest=await snapshot(root,crypto.randomUUID()), items=validate(manifest);
  const json=new TextEncoder().encode(JSON.stringify(manifest));
  if(json.length>maxManifest)fail("bad");
  const head=await hash(json), digests=[head];
  const output=await file.createWritable();
  try {
    await output.write(magic);await output.write(sizeBytes(json.length));await output.write(head);await output.write(json);
    for(const [index,item] of items.entries()) {
      abort(signal);progress("reading",index,items.length);
      const audio=bytesOf(await backend.songAudio(item.id));
      if(!audio.length)fail("audioError");
      const digest=await recordDigest(audio,signal);digests.push(digest);
      await output.write(sizeBytes(audio.length));await output.write(digest);
      for(let p=0;p<audio.length;p+=chunkSize){abort(signal);await output.write(audio.subarray(p,p+chunkSize));}
      progress("reading",index+1,items.length);
    }
    if(JSON.stringify(await snapshot(root,manifest.id))!==JSON.stringify(manifest))fail("changed");
    abort(signal);await output.write(await fingerprint(digests));await output.close();
  } catch(error) {await output.abort().catch(()=>{});throw error;}
}
async function read(file,at,size) {
  if(!Number.isSafeInteger(at+size)||at<0||size<0||at+size>file.size)fail("bad");
  return new Uint8Array(await file.slice(at,at+size).arrayBuffer());
}
async function descriptor(file,at) {
  const header=await read(file,at,40), length=Number(new DataView(header.buffer).getBigUint64(0,true));
  if(!Number.isSafeInteger(length)||length<=0||at+40+length>file.size)fail("bad");
  return {length,digest:header.slice(8),offset:at+40};
}
export async function inspectArchive(file) {
  if(!same(await read(file,0,8),magic))fail("bad");
  const first=await descriptor(file,8);
  if(first.length>maxManifest)fail("bad");
  const bytes=await read(file,first.offset,first.length);
  if(!same(await hash(bytes),first.digest))fail("bad");
  let manifest,items;
  try{manifest=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));items=validate(manifest);}catch{fail("bad");}
  let pos=first.offset+first.length;
  const records=[], digests=[first.digest];
  for(const item of items){
    const rec=await descriptor(file,pos);records.push({...item,...rec});digests.push(rec.digest);pos=rec.offset+rec.length;
  }
  if(pos+32!==file.size||!same(await read(file,pos,32),await fingerprint(digests)))fail("bad");
  return {file,manifest,records};
}
async function writeFile(dir,name,bytes) {
  const file=await dir.getFileHandle(name,{create:true}), writer=await file.createWritable();
  try{await writer.write(bytes);await writer.close();}catch(error){await writer.abort().catch(()=>{});throw error;}
}
async function unpackAudio(plan,dir,progress,signal) {
  const total=plan.records.reduce((sum,rec)=>sum+rec.length,0);
  let completed=0;
  for(const rec of plan.records) {
    abort(signal);const handle=await dir.getFileHandle(rec.file,{create:true}), writer=await handle.createWritable(), parts=[];
    try {
      for(let cursor=0;cursor<rec.length;cursor+=chunkSize){
        abort(signal);const block=await read(plan.file,rec.offset+cursor,Math.min(chunkSize,rec.length-cursor));
        parts.push(await hash(block));await writer.write(block);completed+=block.length;progress("extracting",completed,total);
      }
      if(!same(await fingerprint(parts),rec.digest))fail("bad");
      await writer.close();
    }catch(error){await writer.abort().catch(()=>{});throw error;}
  }
}
function locked(operation) {
  if(!navigator.locks)fail("unsupported");
  return navigator.locks.request("sioni-library-restore",operation);
}
async function finalize(record) {
  await writeCovers(record.covers,record.songs.map(song=>song.id));
  await finishStudioRestore(record.studio,record.timings);
}
async function recoverUnlocked(backend) {
  const record=await pendingRestore();if(!record)return false;
  const state=await backend.folders();
  if(!state.all && !state.folders.length && (record.songs.length || record.folders.length)) {await clearPendingRestore();return false;}
  if(state.all!==record.songs.length || state.folders.length!==record.folders.length) fail("sig");
  const folders=new Map(state.folders.map(row=>[row.id,row.name]));
  if(record.folders.some(row=>folders.get(row.id)!==row.name))fail("sig");
  const present=new Map((await backend.songs({})).map(row=>[row.id,row]));
  for(const entry of record.songs) {
    const actual=present.get(entry.id) || await backend.song(entry.id);
    if(!actual || actual.file!==entry.file || actual.created_at!==entry.created_at)fail("sig");
  }
  await finalize(record);return true;
}
export const recoverRestore = backend => locked(()=>recoverUnlocked(backend));
export async function restoreArchive(plan,target,directory,backend,progress,signal) {
  return locked(async()=>{
    await recoverUnlocked(backend);
    const state=await backend.folders();
    if(state.all || state.folders.length)fail("fresh");
    if(target.name.toLowerCase()!==directory.replace(/[\\/]+$/,"").split(/[\\/]/).pop().toLowerCase())fail("folderError");
    const {manifest}=plan;
    const name="Sioni-Restore-"+crypto.randomUUID(), root=join(directory,name);
    const missing=manifest.catalog.songs.filter(s=>s.audio_missing || (s.status==="done"&&!s.file)).length;
    const request={root,songs_source:join(root,"songs"),songs_dir:directory,allow_partial:missing>0};
    const stage=await target.getDirectoryHandle(name,{create:true});
    let committed=false;
    try {
      const audio=await stage.getDirectoryHandle("songs",{create:true});
      await writeFile(stage,"music.db",await importDatabase(manifest.catalog));
      const check=await backend.previewImport({...request,allow_partial:true});
      if(check.issues.some(issue=>issue.code==="source_missing"||issue.code==="invalid_path"))fail("folderError");
      if(check.issues.length||check.songs!==manifest.catalog.songs.length||check.folders!==manifest.catalog.folders.length)fail("conflict");
      const size=plan.records.reduce((sum,r)=>sum+r.length,0);
      if(check.free_bytes!=null && check.free_bytes < 2*size+64*1024**2)fail("conflict");
      await unpackAudio(plan,audio,progress,signal);
      const preview=await backend.previewImport(request);
      if(!preview.can_import||preview.files!==plan.records.length||preview.bytes!==size||preview.missing.length!==missing)fail("conflict");
      abort(signal);
      const byId=new Map(manifest.catalog.songs.map(row=>[row.id,row]));
      const timings=manifest.catalog.timings.map(row=>{
        const {file,finished_at,lyrics}=byId.get(row.song_id);
        return {...row,file,finished_at,lyrics};
      });
      const record={id:manifest.id,studio:manifest.studio,covers:manifest.covers,timings,folders:manifest.catalog.folders,
        songs:manifest.catalog.songs.map(({id,created_at,file})=>({id,created_at,file}))};
      await stageRestore(record);
      progress("importing",0,0);
      try{await backend.importLibrary(request);committed=true;}
      catch(error){if(await recoverUnlocked(backend))return;throw error;}
      await finalize(record);
    }finally{
      try{await target.removeEntry(name,{recursive:true});}
      catch{if(committed)progress("clean",0,0);}
    }
  });
}
