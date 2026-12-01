const stamp = /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
const header = /^\s*\[[^\]]+\]\s*$/u;
export function sungText(text) {
  return typeof text === "string" && text.trim() && !header.test(text);
}

export function parseLyricText(text) {
  const offset = Number(text.match(/^\[offset:([+-]?\d+)\]\s*$/im)?.[1] || 0) / 1000;
  let rows = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    if (/^\[(?:offset|ar|al|ti|by|re|ve|length):/i.test(raw)) continue;
    const marks = [...raw.matchAll(stamp)];
    if (!marks.length) { rows.push({text:raw}); continue; }
    const value = raw.slice(marks.at(-1).index + marks.at(-1)[0].length).trimStart();
    for (const [,min,sec,fraction] of marks) {
      rows.push({text:value, start:Math.max(0,Number(min)*60+Number(sec)+Number("0."+(fraction||"0"))-offset)});
    }
  }
  if (rows.every(row=>!row.text.trim() || Number.isFinite(row.start)) && rows.some(row=>Number.isFinite(row.start))) {
    rows=rows.filter(row=>Number.isFinite(row.start)).sort((a,b)=>a.start-b.start);
  }
  // An authored empty cue marks the start of silence and closes the previous line.
  const sorted=rows.filter(row=>Number.isFinite(row.start)).sort((a,b)=>a.start-b.start);
  for (let i=0;i<sorted.length-1;i++) {
    if(sorted[i+1].start>sorted[i].start) sorted[i].end=sorted[i+1].start;
  }
  return rows;
}

function tokens(text) {
  return text.replace(/\[[^\]]*\]/g,"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/ß/g,"ss").replace(/['’]/g,"").replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu," $1 ").match(/[\p{L}\p{N}]+/gu) || [];
}

function similarWord(left, right) {
  if (left === right) return 7;
  const length = Math.min(left.length, right.length);
  if (length < 4 || Math.max(left.length,right.length)>40 || /^\d+$/.test(left) || /^\d+$/.test(right)) return 0;
  const limit = length >= 8 ? 2 : 1;
  if (Math.abs(left.length - right.length) > limit) return 0;
  if (left[0] !== right[0] && left.at(-1) !== right.at(-1)) return 0;
  // A bounded edit distance allows variant spelling and lightly misheard sung endings.
  let previous = Array.from({length:right.length+1}, (_,i)=>i);
  let current = new Array(right.length+1);
  for (let i=1;i<=left.length;i++) {
    current[0]=i;
    let best=i;
    for (let j=1;j<=right.length;j++) {
      current[j]=Math.min(previous[j]+1,current[j-1]+1,previous[j-1]+Number(left[i-1]!==right[j-1]));
      best=Math.min(best,current[j]);
    }
    if (best>limit) return 0;
    [previous,current]=[current,previous];
  }
  return previous[right.length]<=limit ? 4 : 0;
}

function readObservations(observations) {
  const heard=[];
  let previous=-1,segment=0;
  for (const cue of observations || []) {
    if (typeof cue?.text!=="string" || !Number.isFinite(cue.start) || !Number.isFinite(cue.end)
      || cue.start<0 || cue.start<previous || cue.end<cue.start) continue;
    const words=tokens(cue.text);
    for (const word of words) heard.push({word,start:cue.start,end:cue.end,segment,size:words.length});
    previous=cue.start;
    segment++;
  }
  return heard;
}

function matchWords(script,heard) {
  const stride=heard.length+1;
  // Cache one row per distinct written word. Repeated refrains reuse comparisons.
  const spokenIds=new Map();
  const ids=heard.map(({word})=>{
    if (!spokenIds.has(word)) spokenIds.set(word,spokenIds.size);
    return spokenIds.get(word);
  });
  const vocabulary=Array.from(spokenIds.keys());
  const dictionary=new Map();
  const weights=script.map(({word})=>{
    if (!dictionary.has(word)) dictionary.set(word,Uint8Array.from(vocabulary,value=>similarWord(word,value)));
    return dictionary.get(word);
  });
  // Reward contiguous matches inside a written line. Otherwise a shared opening
  // ("Black Knight …") can be assigned to an omitted line while its ending is
  // assigned to the next one, losing both. Only traceback needs a full matrix.
  let below=new Uint16Array(stride),row=new Uint16Array(stride);
  let nextRun=new Uint16Array(stride),run=new Uint16Array(stride);
  const trace=new Uint8Array((script.length+1)*stride);
  for (let i=script.length-1;i>=0;i--) {
    const wordWeights=weights[i],sameLine=script[i].line===script[i+1]?.line;
    for (let j=heard.length-1;j>=0;j--) {
      const weight=wordWeights[ids[j]];
      const contiguous=sameLine && nextRun[j+1] && heard[j+1].start-heard[j].end<=1.2;
      const continuation=contiguous ? nextRun[j+1]+3 : 0;
      const joined=continuation>0 && continuation>=below[j+1];
      const matched=weight ? weight+Math.max(continuation,below[j+1]) : 0;
      run[j]=matched;
      let step;
      if(matched>0 && matched>=below[j] && matched>=row[j+1]) {row[j]=matched;step=1;}
      else if(below[j]>=row[j+1]) {row[j]=below[j];step=2;}
      else {row[j]=row[j+1];step=3;}
      trace[i*stride+j]=step | (joined?4:0);
    }
    [below,row]=[row,below];[nextRun,run]=[run,nextRun];
  }
  const matches=[];
  let continued=false;
  for(let i=0,j=0;i<script.length && j<heard.length;) {
    const instruction=trace[i*stride+j],step=instruction&3;
    if(continued || step===1) {
      matches.push({line:script[i].line,position:script[i].position,heard:j,weight:weights[i][ids[j]]});
      continued=!!(instruction&4);i++;j++;
    } else if(step===2) i++; else j++;
  }
  return matches;
}

function measuredInterval(words,hits,heard,owner,line) {
  if (!hits.length) return null;
  let groups=[[]];
  for (const hit of hits) {
    const prev=groups.at(-1).at(-1);
    if(prev && heard[hit.heard].start-heard[prev.heard].end>3.5) groups.push([]);
    groups.at(-1).push(hit);
  }
  const weight=group=>group.reduce((sum,h)=>sum+h.weight,0);
  const found=groups.reduce((best,g)=>weight(g)>weight(best)?g:best);
  if (found.length < Math.ceil(words.length*.5)) return null;
  const strong=found.filter(h=>h.weight===7);
  if(words.length===1 && (!strong.length || heard[found[0].heard].size>1)) return null;
  if(words.length>1 && (found.length<2 || !strong.length)) return null;
  if(words.length>=4 && !found.some(h=>words[h.position].length>=4)
    && found.length<Math.ceil(words.length*.7)) return null;
  const first=found[0],last=found.at(-1);
  for (const hit of [first,last]) {
    const cue=heard[hit.heard];
    if (owner.get(cue.segment)!==line ||
        found.filter(h=>heard[h.heard].segment===cue.segment).length<Math.ceil(cue.size*.6)) return null;
  }
  // Accept observed words immediately adjoining a strong match in the same phrase. Never
  // divide a recognizer segment across two lines or extend across an instrumental gap.
  let a=first.heard,b=last.heard;
  const unassigned=i=>heard[i]?.size===1 && !owner.has(heard[i].segment);
  for(let n=0;n<Math.min(2,first.position) && a>0;n++) {
    const cue=heard[a-1],gap=heard[a].start-cue.end;
    if(!unassigned(a-1)||gap<-.05||gap>.65||heard[first.heard].start-cue.start>1.8) break;
    a--;
  }
  for(let n=0;n<Math.min(2,words.length-1-last.position) && b+1<heard.length;n++) {
    const cue=heard[b+1],gap=cue.start-heard[b].end;
    if(!unassigned(b+1)||gap<-.05||gap>.65||cue.end-heard[last.heard].end>3.5) break;
    b++;
  }
  const start=heard[a].start,end=heard[b].end;
  if(end<=start || end-start>Math.max(6,words.length*2.2)) return null;
  if(found.length<words.length && end-start<Math.min(.4,words.length*.06)) return null;
  return {start,end};
}

// Only intervals supported by words in the recorded song enter timestamp-based playback.
export function alignMarkedLines(lines, observations) {
  const phrases=lines.map(row=>sungText(row.text)?tokens(row.text):[]);
  const script=phrases.flatMap((words,line)=>words.map((word,position)=>({word,line,position})));
  const heard=readObservations(observations);
  if (!script.length || !heard.length || (script.length+1)*(heard.length+1)>12000000) return lines;
  const hits=lines.map(()=>[]),owners=new Map();
  for (const hit of matchWords(script,heard)) {
    const segment=heard[hit.heard].segment,prev=owners.get(segment);
    owners.set(segment,prev===undefined || prev===hit.line?hit.line:-1);
    hits[hit.line].push(hit);
  }
  const intervals=phrases.map((words,i)=>measuredInterval(words,hits[i],heard,owners,i));
  // Leading and trailing unmatched observations can be claimed from either side. Use
  // the actually matched boundaries at that junction rather than inventing a midpoint.
  let prior=-1;
  for(let i=0;i<intervals.length;i++) {
    if(!intervals[i]) continue;
    if(prior>=0 && intervals[prior].end>intervals[i].start) {
      intervals[prior].end=Math.min(intervals[prior].end,heard[hits[prior].at(-1).heard].end);
      intervals[i].start=Math.max(intervals[i].start,heard[hits[i][0].heard].start,intervals[prior].end);
    }
    prior=i;
  }
  return lines.map((row,i)=>{
    const cue=intervals[i];
    if(!cue || cue.end<=cue.start) return row;
    if(Number.isFinite(row.start)) {
      if(row.end==null && cue.start<=row.start+1 && row.start<cue.end) return {...row,end:cue.end};
      return row;
    }
    return {...row,...cue};
  });
}

export function activeIntervals(rows) {
  return rows.flatMap((row,index)=>sungText(row.text) && Number.isFinite(row.start) && row.start>=0 && Number.isFinite(row.end) && row.end>row.start
    ? [{start:row.start,end:row.end,index}] : []).sort((a,b)=>a.start-b.start);
}
export function lineAt(intervals,seconds) {
  let lo=0,hi=intervals.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(intervals[mid].start<=seconds)lo=mid+1;else hi=mid;}
  const cue=intervals[lo-1];
  return cue && seconds<cue.end?cue.index:-1;
}

export function formatStamp(seconds) {
  const cs=Math.round(seconds*100);
  return Math.floor(cs/6000)+":"+String(Math.floor(cs/100)%60).padStart(2,"0")+"."+String(cs%100).padStart(2,"0");
}
