export const RATE = 48000;
export const uid = () => crypto.randomUUID();
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const seconds = frames => frames / RATE;
export const frames = sec => Math.round(sec * RATE);
export const duration = p => p.clips.reduce((end, c) => Math.max(end, c.at + c.length), 0);
export const audible = (p, t) => !t.mute && (!p.tracks.some(s => s.solo) || t.solo);
export function clock(frame, decimals = false) {
  const ms = Math.round(Math.max(0, frame) * 1000 / RATE);
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") +
    (decimals ? "." + String(ms % 1000).padStart(3, "0").slice(0, 2) : "");
}
export function newProject(name) {
  return {id:uid(), version:1, revision:0, name, bpm:120, master:0, limiter:true,
    sources:[], tracks:[], clips:[], updated:Date.now()};
}
export function track(name) {
  return {id:uid(), name, gain:0, pan:0, bass:0, mid:0, treble:0, comp:0, mute:false, solo:false};
}
export function makeClip(source, lane, at = 0) {
  return {id:uid(), source:source.id, track:lane.id, at, offset:0, length:source.frames,
    inStart:0, inEnd:0, outStart:source.frames, outEnd:source.frames};
}
export function insertAudio(p, sources, at, name) {
  const lanes = sources.map(s => track(s.name));
  return {...p, name:name || p.name, sources:[...p.sources, ...sources], tracks:[...p.tracks, ...lanes],
    clips:[...p.clips, ...sources.map((s,i) => makeClip(s, lanes[i], at))]};
}
export function editClip(p, id, values) {
  return {...p, clips:p.clips.map(c => c.id === id ? {...c, ...values} : c)};
}
export function split(p, id, cursor) {
  const c = p.clips.find(c => c.id === id);
  if (!c || cursor <= c.at || cursor >= c.at + c.length) return p;
  const cut = cursor - c.at;
  const right = {...c, id:uid(), at:cursor, offset:c.offset + cut, length:c.length - cut};
  return {...p, clips:p.clips.flatMap(item => item === c ? [{...c, length:cut}, right] : [item])};
}
export function trim(p, id, edge, value) {
  const c=p.clips.find(c=>c.id===id);
  if (!c) return p;
  const size=p.sources.find(s=>s.id===c.source).frames;
  if (edge === "start") {
    const change=clamp(value-c.offset, Math.max(-c.offset,-c.at),c.length-1);
    return editClip(p,id,{at:c.at+change,offset:c.offset+change,length:c.length-change});
  }
  return editClip(p,id,{length:clamp(value,c.offset+1,size)-c.offset});
}
export function setFade(p,id,side,length) {
  const c=p.clips.find(c=>c.id===id);
  const end=c.offset+c.length;
  if(side==="in")return editClip(p,id,{inStart:c.offset,inEnd:c.offset+clamp(length,0,c.length)});
  return editClip(p,id,{outStart:end-clamp(length,0,c.length),outEnd:end});
}
export function fadeAt(c, position) {
  const head=c.inEnd>c.inStart ? clamp((position-c.inStart)/(c.inEnd-c.inStart),0,1) : 1;
  const tail=c.outEnd>c.outStart ? clamp((c.outEnd-position)/(c.outEnd-c.outStart),0,1) : 1;
  return Math.min(head,tail);
}
export function envelopeBreaks(c,start,end) {
  const points=[c.inStart,c.inEnd,c.outStart,c.outEnd];
  const rise=c.inEnd-c.inStart,fall=c.outEnd-c.outStart;
  if(rise>0 && fall>0 && c.inEnd>c.outStart) points.push((c.outEnd*rise+c.inStart*fall)/(rise+fall));
  return [...new Set(points.filter(n=>n>start && n<end).sort((a,b)=>a-b)),end];
}
export function snap(frame, bpm, enabled) {
  const beat=RATE*60/bpm;
  return Math.max(0,Math.round(enabled ? Math.round(frame/beat)*beat : frame));
}
