import {readWork, writeWork} from "./category-store.js";

const phaseGroup = {starting:"other",loading:"model",lm:"language",synth:"music",dit:"music",vae:"decode",saving:"post",title:"post",title_download:"post"};
const live = new Map();
const finished = new Set();
export function runSeconds(song) {
  const total=(Date.parse(song.finished_at)-Date.parse(song.started_at))/1000;
  return Number.isFinite(total) && total>=0 ? total : null;
}
function machineOf(hardware, health, params) {
  const component=health?.backend_status?.synthesis;
  const accelerator=params?.song_engine ? params.song_device : component?.state === "confirmed" ? component.backend : "";
  if (!hardware?.platform || !accelerator) return "";
  let installation;
  try {installation=localStorage.getItem("sioni-time-device");
    if(!installation){installation=crypto.randomUUID();localStorage.setItem("sioni-time-device",installation);}
  } catch {return "";}
  return [installation,hardware.platform, hardware.gpu || "", hardware.ram_bytes || 0, hardware.vram_bytes || 0,accelerator].join("|");
}
export function profileOf(song,machine) {
  const p=song?.params;
  if (!p || !machine || !(p.duration>0) || !(p.inference_steps>0)) return "";
  return JSON.stringify([machine,p.song_engine || "ace-step",p.model_selection?.synthesis || "",p.model_selection?.language || "",
    p.duration,p.inference_steps,p.instrumental===true,p.voice_profile_id || "",p.instrumental_voice || "none"]);
}
export function phaseTotals(trace,elapsed,complete=false) {
  const result={}, samples=trace?.samples || [];
  let covered=0;
  for(let i=0;i<samples.length;i++) {
    const point=samples[i],next=samples[i+1];
    // A sequence gap may hide a phase transition. Count the observed span only.
    const until=next && next.first===point.last+1 ? next.start : !next && complete && point.phase==="saving" ? elapsed : point.end;
    const duration=Math.max(0,Math.min(elapsed,until)-Math.min(elapsed,point.start));
    const key=phaseGroup[point.phase] || "other";
    result[key]=(result[key] || 0)+duration;
    covered+=duration;
  }
  if(elapsed>covered+.01)result.unknown=elapsed-covered;
  return result;
}
function mergeSamples(previous, latest) {
  const sorted=[...previous,...latest].sort((a,b)=>a.first-b.first || a.last-b.last);
  const merged=[];
  for(const item of sorted) {
    const prev=merged.at(-1);
    if(prev && item.phase===prev.phase && item.first<=prev.last+1) {
      prev.last=Math.max(item.last,prev.last);prev.end=Math.max(item.end,prev.end);
    } else if(!prev || item.last>prev.last) merged.push({...item});
  }
  return merged;
}
function commit(job) {
  const snapshot={...job.record,samples:job.record.samples.map(s=>({...s}))};
  return writeWork("runTimings",snapshot.songId,old=>{
    if(old?.started && snapshot.started && old.started>snapshot.started) return;
    const same=old && (!old.started || old.started===snapshot.started);
    if(same && old.finished && !snapshot.finished) return;
    const samples=mergeSamples(same ? old.samples : [], snapshot.samples);
    return {...snapshot,samples};
  });
}
async function finish(job, song) {
  if(!song || !["done","error","cancelled"].includes(song.status)) return;
  if(song.started_at && job.record.started && song.started_at!==job.record.started) return;
  const total=runSeconds(song);
  job.record={...job.record,started:song.started_at||job.record.started,finished:song.finished_at,status:song.status,
    total,profile:profileOf(song,job.record.machine)};
  await commit(job);
  if(live.get(song.id)===job) {live.delete(song.id);finished.add(song.id);if(finished.size>128)finished.delete(finished.values().next().value);}
}
export function captureProgress(event,backend,hardware,health) {
  if(!event?.job_id || !Number.isSafeInteger(event.sequence) || !Number.isFinite(event.elapsed_seconds) || event.elapsed_seconds<0) return;
  const id=event.job_id, now=event.elapsed_seconds;
  let job=live.get(id);
  if(!job) {
    if(finished.has(id) && event.phase!=="starting")return;
    finished.delete(id);
    job={record:{songId:id,started:null,finished:null,status:"running",profile:"",machine:"",total:null,samples:[]},seq:-1,saved:-10};
    live.set(id,job);
    const instance=job;
    job.info=backend.song(id).then(song=>{
      if(!song)return;
      instance.song=song;
      instance.record.started=song.started_at || null;
      instance.record.machine=machineOf(hardware,health,song.params);
      instance.record.profile=profileOf(song,instance.record.machine);
    }).catch(()=>{});
  }
  if(event.sequence<=job.seq)return;
  job.seq=event.sequence;
  if(job.song) {
    const machine=machineOf(hardware,health,job.song.params);
    if(machine) {job.record.machine=machine;job.record.profile=profileOf(job.song,machine);}
  }
  const prev=job.record.samples.at(-1);
  const contiguous=prev && prev.phase===event.phase && prev.last+1===event.sequence;
  if(contiguous) {prev.end=Math.max(prev.end,now);prev.last=event.sequence;}
  else job.record.samples.push({phase:event.phase,start:now,end:now,first:event.sequence,last:event.sequence});
  if(!contiguous || now-job.saved>=10) {
    job.saved=now;job.info.then(()=>commit(job)).catch(()=>{job.saved=-10;});
  }
}
export function captureQueue(queue,backend) {
  if(!Array.isArray(queue?.running))return;
  const running=new Set(queue.running.map(row=>row.id));
  for(const [id,job] of live) {
    if(running.has(id) || job.checking)continue;
    job.checking=true;
    job.info.then(()=>backend.song(id)).then(song=>finish(job,song)).catch(()=>{}).finally(()=>{job.checking=false;});
  }
}
export async function comparisonTimes(profile,exclude) {
  if(!profile)return [];
  const rows=await readWork("runTimings",profile,"profile");
  return rows.filter(row=>row.songId!==exclude && row.status==="done" && row.total>0)
    .sort((a,b)=>String(b.finished).localeCompare(String(a.finished))).slice(0,12).map(row=>row.total).sort((a,b)=>a-b);
}
export function estimate(totals,elapsed) {
  if(totals.length<3)return null;
  const mid=Math.floor(totals.length/2);
  const median=totals.length%2 ? totals[mid] : (totals[mid-1]+totals[mid])/2;
  return Math.max(0,Math.round(median-elapsed));
}

let recovery;
export function recoverTimes(backend) {
  if(recovery)return recovery;
  recovery=readWork("runTimings","running","status").then(async records=>{
    for(const record of records) {
      if(live.has(record.songId))continue;
      const song=await backend.song(record.songId).catch(()=>null);
      if(song)await finish({record},song);
    }
  }).catch(()=>{recovery=undefined;});
  return recovery;
}
