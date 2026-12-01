import {engineNames,settingKeys,validMarks} from "./workbench.js";
const object = v => !!v && typeof v==="object" && !Array.isArray(v);
const plain = v => v==null || typeof v==="boolean" || typeof v==="string" || Number.isFinite(v);
function model(value) {
  return value==null || object(value) && ["provider","synthesis","language"].every(key=>typeof value[key]==="string" && value[key].length<512);
}
function settings(value) {
  return object(value) && Object.entries(value).every(([key,v])=>settingKeys.includes(key) && plain(v)) &&
    Number.isFinite(value.duration) && value.duration>=10 && value.duration<=600;
}
export function checkWorkBackup(meta,songs,version,checkKeys,checkNamed,fail) {
  const tables=["templates","primaryTakes","manualLyrics","shortTests","runTimings"];
  if(version===1 && tables.every(name=>meta[name]===undefined))return;
  if(tables.some(name=>!Array.isArray(meta[name])))fail("bad");
  const byId=new Map(songs.map(s=>[s.id,s]));
  checkNamed(meta.templates,false);
  for(const row of meta.templates)if(!Object.hasOwn(engineNames,row.engine)||!settings(row.values)||!model(row.selection))fail("bad");
  const groups=new Set();
  for(const row of meta.primaryTakes) {
    if(typeof row?.groupId!=="string" || !row.groupId || groups.has(row.groupId) || byId.get(row.songId)?.group_id!==row.groupId)fail("bad");
    groups.add(row.groupId);
  }
  for(const table of ["manualLyrics","shortTests","runTimings"]) {
    checkKeys(meta[table],"songId");
    if(meta[table].some(row=>!byId.has(row.songId)))fail("bad");
  }
  for(const row of meta.manualLyrics) {
    if(typeof row.text!=="string" || !validMarks(row.marks) ||
      (row.finished!=null && typeof row.finished!=="string") || (row.file!=null && typeof row.file!=="string"))fail("bad");
  }
  for(const row of meta.shortTests) {
    const full=row.full;
    if(!object(full)||!model(full.model_selection)||!Object.hasOwn(engineNames,full.song_engine || "ace-step")||
      !Number.isFinite(full.duration)||full.duration<10||full.duration>600||!Number.isFinite(row.seconds)||row.seconds<10||row.seconds>full.duration||
      typeof full.prompt!=="string"||typeof full.lyrics!=="string"||typeof full.instrumental!=="boolean"||!Number.isInteger(full.variants)||full.variants<1||full.variants>10)fail("bad");
  }
  for(const row of meta.runTimings) {
    if(!Array.isArray(row.samples) || typeof row.profile!=="string" || typeof row.machine!=="string" ||
      (row.total!=null && (!Number.isFinite(row.total)||row.total<0)))fail("bad");
    let last=-1,end=0;
    for(const point of row.samples) {
      if(!object(point)||typeof point.phase!=="string" || !Number.isInteger(point.first)||!Number.isInteger(point.last)||point.first<=last||point.last<point.first||
        !Number.isFinite(point.start)||!Number.isFinite(point.end)||point.start<end||point.end<point.start)fail("bad");
      last=point.last;end=point.end;
    }
  }
}
