import {getSnapshot} from "./category-store.js";
import {localCover, pattern} from "./record-art.jsx";
import {send} from "./production-tools.jsx";

async function storedImage(db, id) {
  return new Promise((ok,fail)=>{
    const read=db.transaction("covers").objectStore("covers").get(id);
    read.onsuccess=()=>ok(read.result);read.onerror=()=>fail(read.error);
  });
}
async function badgeImage(song,db) {
  const saved=await storedImage(db,song.id);
  const native=localCover(song);
  if(native){
    try {
      const response=await fetch(native);
      if(response.ok){
        if(!saved)return "";
        const full=await createImageBitmap(await response.blob());
        try {
          const c=document.createElement("canvas"),side=Math.min(full.width,full.height);
          c.width=c.height=Math.min(384,side);
          c.getContext("2d").drawImage(full,(full.width-side)/2,(full.height-side)/2,side,side,0,0,c.width,c.height);
          if(c.toDataURL("image/webp",.8)===saved)return "";
        } finally {full.close();}
      }
    } catch { /* The artwork stored with the studio still supplies the export. */ }
  }
  const lib=getSnapshot();
  const genre=lib.categories.find(c=>c.id===lib.bySong.get(song.id))?.name||"";
  const url=saved||pattern(song,genre);
  if(!url) return "";
  const img=await createImageBitmap(await (await fetch(url)).blob());
  try {
    const canvas=document.createElement("canvas");
    canvas.width=img.width;canvas.height=img.height;
    const g=canvas.getContext("2d");if(!g)throw Error("Cover konnte nicht gelesen werden.");
    g.drawImage(img,0,0);
    // PNG is supported by desktop players and preserves the displayed artwork.
    return canvas.toDataURL("image/png").split(",")[1];
  } finally {img.close();}
}
export async function exportWithCovers(backend,kind,destination,id,folder,format,coverDatabase) {
  const ordinary=()=>backend.export(kind,destination,id,folder,format);
  if(!["audio","zip"].includes(kind)||!["mp3-128","mp3","mp3-320","original"].includes(format))return ordinary();
  const rows=id?[await backend.song(id)]:(await backend.songs({group:"@i",folder:folder||""})).filter(s=>s.status==="done"&&!s.audio_missing&&s.file);
  const isMp3=s=>format!=="original"||/\.mp3$/i.test(s.file||"");
  if(!rows.some(isMp3))return ordinary();
  const ticket=crypto.randomUUID(),db=await coverDatabase();
  try {
    for(const row of rows) {
      if(!isMp3(row))continue;
      const song=id?row:await backend.song(row.id);
      const data=await badgeImage(song,db);
      for(let offset=0;offset<data.length;offset+=48000) {
        const part=offset/48000,chunk=data.slice(offset,offset+48000);
        await backend.saveFolder(song.id,"@sioni-export-art/"+JSON.stringify({ticket,part,data:chunk}));
      }
    }
    return await send(backend,{action:"mp3-export",ticket,kind,destination,id,folder,format});
  } finally {await backend.saveFolder(ticket,"@sioni-export-clear").catch(()=>{});}
}
