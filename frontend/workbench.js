import {cleanGeneratedTitleTag} from "./song-text.js";
import {readWork, listenWork} from "./category-store.js";

export function workHooks(React) {
  return function useWork(table, key, all = false) {
    const tag = JSON.stringify([table, key, all]);
    const [state, setState] = React.useState(null);
    React.useEffect(() => {
      if (!all && !key) return;
      let live = true, generation = 0;
      function reload() {
        const ticket = ++generation;
        readWork(table, all ? undefined : key).then(value => {
          if (live && generation === ticket) setState({tag, value, error:false});
        }, () => {if (live && generation === ticket) setState({tag, error:true});});
      }
      const stop = listenWork(event => {
        if (event.table === "*" || event.table === table && (all || event.key === key)) reload();
      });
      reload();
      return () => {live = false; stop();};
    }, [tag]);
    return state?.tag === tag ? state : undefined;
  };
}

export const engineNames = {"ace-step":"ACE-Step",yue2:"YuE2 3B",minimax_music3:"MiniMax Music 3",heartmula:"HeartMuLa 3B"};
export const settingKeys = ["style","duration","bpm","inference_steps","lm_temperature","variants","instrumental",
  "instrumental_voice","voice_profile_id","vocal_language","keyscale","timesignature","seed","song_device"];
export function presetSettings(form) {
  return Object.fromEntries(settingKeys.filter(key => form[key] !== undefined).map(key => [key, form[key]]));
}
export function sung(text) { return /[\p{L}\p{N}]/u.test(text.replace(/\[[^\]]*\]/g, "")); }
export function sections(text) {
  const result = [];
  let label = "", lines = [];
  const finish = () => {
    const stanza = lines.join("\n").trim();
    if (stanza && sung(stanza)) result.push({label:label || lines.find(x=>x.trim())?.trim().slice(0,45), text:(label ? label + "\n" : "") + stanza});
    lines = []; label = "";
  };
  for (const line of text.split(/\r\n?|\n/)) {
    if (/^\s*\[[^\]]+\]\s*$/.test(line)) {finish(); label = line.trim();}
    else if (!line.trim() && lines.length) finish();
    else if (line.trim()) lines.push(line);
  }
  finish();
  return result;
}
export function matchLyrics(record, song, text) {
  if (!record || record.file !== song.file || record.finished !== song.finished_at || typeof record.text !== "string") return null;
  return record.text === text || cleanGeneratedTitleTag(record.text,song) === text ? record : null;
}
export function timedLines(lines, marks) {
  const marked = Object.entries(marks).map(([idx, point]) => [Number(idx),point]).sort((a,b)=>a[0]-b[0]);
  const result = lines.map(({text})=>({text}));
  marked.forEach(([index, point], n) => { if (result[index]) result[index] = {...result[index], start:point.start, end:point.end ?? marked[n+1]?.[1].start}; });
  return result;
}
export function validMarks(marks, limit = Infinity) {
  if (!marks || typeof marks !== "object" || Array.isArray(marks)) return false;
  let priorStart = -1, priorEnd = 0;
  for (const [key, value] of Object.entries(marks).sort((a,b)=>Number(a[0])-Number(b[0]))) {
    if (!/^(0|[1-9]\d*)$/.test(key) || !value || !Number.isFinite(value.start) || value.start <= priorStart || value.start < priorEnd || value.start >= limit) return false;
    if (value.end != null && (!Number.isFinite(value.end) || value.end <= value.start || value.end > limit)) return false;
    priorStart = value.start; priorEnd = value.end ?? value.start;
  }
  return true;
}
