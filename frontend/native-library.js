let engine;
const sqlite = () => engine ||= import("./StudioHelp-mIP-TTBF.js?v=0112")
  .then(module => module.studioSQLite()).catch(error => {engine = undefined; throw error;});
const files = ["id","group_id","created_at","finished_at","status","message","title","caption","lyrics","seed","params","result_meta","engine","file","favorite","folder_id","started_at","audio_missing"];
const folderFields = ["id","name","created_at"];
const timeFields = ["song_id","signature","segments"];
const schema = "CREATE TABLE songs(id TEXT PRIMARY KEY,group_id TEXT NOT NULL,created_at TEXT NOT NULL,finished_at TEXT,status TEXT NOT NULL,message TEXT,title TEXT,caption TEXT NOT NULL,lyrics TEXT,seed INTEGER NOT NULL,params TEXT NOT NULL,result_meta TEXT,engine TEXT,file TEXT,favorite INTEGER NOT NULL DEFAULT 0,folder_id TEXT,started_at TEXT,audio_missing INTEGER NOT NULL DEFAULT 0);CREATE TABLE folders(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE lyric_timings(song_id TEXT PRIMARY KEY,signature TEXT NOT NULL,segments TEXT NOT NULL);";
const join = (dir, name) => dir.replace(/[\\/]+$/,"") + (dir.includes("\\") ? "\\" : "/") + name;
const equalPath = (a,b) => a.replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase() === b.replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase();
const hash = async bytes => new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
const same = (a,b) => a.length === b.length && a.every((byte,i)=>byte === b[i]);
export {join, hash, same};

async function localFile(path, optional = false) {
  const api = window.__TAURI_INTERNALS__;
  const response = await fetch(api.convertFileSrc(path), {cache:"no-store"});
  if (optional && response.status === 404) return new Uint8Array();
  if (!response.ok) throw new Error("source");
  return new Uint8Array(await response.arrayBuffer());
}
function checksum(view, offset, length, little, state) {
  let [a,b] = state;
  for (let cursor = offset; cursor < offset+length; cursor += 8) {
    a = (a + view.getUint32(cursor,little) + b) >>> 0;
    b = (b + view.getUint32(cursor+4,little) + a) >>> 0;
  }
  return [a,b];
}
// SQLite WAL readers stop at the last valid committed frame with matching salts.
export function committedDatabase(base, wal) {
  if (new TextDecoder().decode(base.subarray(0,16)) !== "SQLite format 3\0" || base.length < 100) throw new Error("source");
  const pageSize = new DataView(base.buffer, base.byteOffset).getUint16(16) || 0;
  const page = pageSize === 1 ? 65536 : pageSize;
  if (page < 512 || page > 65536 || (page & (page-1)) || base.length % page) throw new Error("source");
  let fileLength = base.length;
  const frames = [];
  let committed = 0;
  if (wal.length >= 32) {
    const v = new DataView(wal.buffer,wal.byteOffset,wal.byteLength);
    const magic=v.getUint32(0), little=magic===0x377f0682;
    if ((!little && magic!==0x377f0683) || v.getUint32(8)!==page || v.getUint32(4)!==3007000) throw new Error("changed");
    let sum = checksum(v,0,24,little,[0,0]);
    if (sum[0]!==v.getUint32(24) || sum[1]!==v.getUint32(28)) throw new Error("changed");
    for (let pos=32; pos+24+page<=wal.length; pos+=24+page) {
      if (v.getUint32(pos+8)!==v.getUint32(16) || v.getUint32(pos+12)!==v.getUint32(20)) break;
      const number = v.getUint32(pos);
      if (!number) break;
      sum=checksum(v,pos,8,little,sum);sum=checksum(v,pos+24,page,little,sum);
      if (sum[0]!==v.getUint32(pos+16) || sum[1]!==v.getUint32(pos+20)) break;
      frames.push([number,pos+24]);
      if (v.getUint32(pos+4)) {
        fileLength=v.getUint32(pos+4)*page;
        if (fileLength>base.length+wal.length) throw new Error("source");
        committed=frames.length;
      }
    }
  }
  const image=new Uint8Array(fileLength);
  image.set(base.subarray(0,fileLength));
  for(let i=0;i<committed;i++) {
    const [num,start]=frames[i], offset=(num-1)*page;
    if(offset<fileLength) image.set(wal.subarray(start,start+page),offset);
  }
  image[18]=1;image[19]=1;
  return image;
}
function rows(db, statement) {
  const query = db.prepare(statement), result=[];
  try {while(query.step()) result.push(query.getAsObject());}
  finally {query.free();}
  return result;
}
export async function readCatalog(image) {
  const SQL=await sqlite(), db=new SQL.Database(image);
  try {
    if (db.exec("PRAGMA quick_check")[0]?.values[0][0] !== "ok") throw new Error("source");
    const columns=files.map(key=>key==="seed"?"CAST(seed AS TEXT) AS seed":key).join(",");
    const exists=rows(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='lyric_timings'").length;
    return {songs:rows(db,"SELECT "+columns+" FROM songs ORDER BY rowid"),
      folders:rows(db,"SELECT id,name,created_at FROM folders ORDER BY rowid"),
      timings:exists ? rows(db,"SELECT song_id,signature,segments FROM lyric_timings ORDER BY song_id") : []};
  } finally {db.close();}
}
export async function getSourceDirectory(backend, knownRoot, title) {
  const api = window.__TAURI_INTERNALS__;
  const root = knownRoot || (await backend.bootstrap((await api.invoke("startup_status")).attempt)).data_dir;
  // Grant the native database directory explicitly. Model files and machine preferences are never read.
  const chosen=await api.invoke("plugin:dialog|open",{options:{directory:true,multiple:false,defaultPath:root,title}});
  if (!chosen) throw new DOMException("","AbortError");
  if (typeof chosen!=="string" || !equalPath(chosen,root)) throw new Error("folderError");
  return chosen;
}
export async function sourceCatalog(root) {
  const read=async()=>committedDatabase(await localFile(join(root,"music.db")),await localFile(join(root,"music.db-wal"),true));
  for (let i=0;i<3;i++) {
    try {
      const image=await read(), snapshot=await hash(image);
      if (same(snapshot, await hash(await read()))) return await readCatalog(image);
    } catch (e) {if (e.message!=="changed") throw e;}
  }
  throw new Error("changed");
}
export async function importDatabase(catalog) {
  const SQL=await sqlite(), db=new SQL.Database();
  try {
    db.run(schema);db.run("BEGIN");
    for (const [table,fields,items] of [["folders",folderFields,catalog.folders],["songs",files,catalog.songs],["lyric_timings",timeFields,catalog.timings]]) {
      const query=db.prepare("INSERT INTO "+table+"("+fields.join(",")+") VALUES("+fields.map(()=>"?").join(",")+")");
      try {for(const row of items) query.run(fields.map(field=>row[field] ?? null));} finally {query.free();}
    }
    db.run("COMMIT");return db.export();
  } finally {db.close();}
}
