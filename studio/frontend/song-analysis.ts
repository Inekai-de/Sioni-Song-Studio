export type SongAnalysis = Record<string,unknown>;
/** An onset-envelope autocorrelation for files without model-based analysis. O(duration), bounded to 90s. */
export function acousticFacts(audio:AudioBuffer):SongAnalysis {
  const x=audio.getChannelData(0),rate=audio.sampleRate,hop=Math.max(1,Math.round(rate/100));
  const count=Math.min(Math.floor(x.length/hop),9000),start=Math.max(0,Math.floor((x.length-count*hop)/2));
  const peaks:number[]=[],energy:number[]=[];let previous=0;
  for(let i=0;i<count;i++){let sum=0;for(let j=0;j<hop;j++)sum+=x[start+i*hop+j]**2;const rms=Math.sqrt(sum/hop);energy.push(rms);peaks.push(Math.max(0,rms-previous));previous=rms;}
  let best=0,tick=0;const mean=peaks.reduce((a,b)=>a+b,0)/Math.max(count,1);
  if(count>=400&&mean>0.00015){
    const e=peaks.map(v=>v-mean);for(let lag=30;lag<=100;lag++){let corr=0,n1=0,n2=0;
      for(let j=lag;j<count;j++){corr+=e[j]*e[j-lag];n1+=e[j]**2;n2+=e[j-lag]**2;}
      const score=corr/(Math.sqrt(n1*n2)||1);if(score>best+0.006){best=score;tick=lag;}}
  }
  const bpm=best>=0.32?Math.round(60*rate/(hop*tick)):undefined;
  const sorted=energy.sort((a,b)=>a-b);const lo=sorted[Math.floor(count*.2)]||0,hi=sorted[Math.floor(count*.85)]||0;
  const dynamics=hi>0.001&&hi>lo*2.7?'marked changes in dynamics':hi>0.001?'an even dynamic profile':'';
  const traits=[bpm?`a regular pulse around ${bpm} BPM`:'',dynamics].filter(Boolean).join(' and ');
  return {duration:audio.duration,...(bpm?{bpm}:{}),caption:traits?`Music with ${traits}.`:'',_sioni_basis:'signal'};
}
export async function inspectRecording(file:File,native:()=>Promise<SongAnalysis>,known?:SongAnalysis):Promise<SongAnalysis>{
  let nativeError:unknown;
  try {const result=await native();if(result&&[result.caption,result.prompt,result.lyrics].some(x=>typeof x==='string'&&x.trim()))return {...result,_sioni_basis:'model'};}catch(e){nativeError=e;}
  try {const ctx=new OfflineAudioContext(1,1,11025);const decoded=await ctx.decodeAudioData(await file.arrayBuffer());
    const signal=acousticFacts(decoded),facts={...signal};for(const [k,v] of Object.entries(known||{}))if(v!==null&&v!==undefined&&v!=='')facts[k]=v;
    if(!facts.caption)facts.caption=file.name.replace(/\.[^.]+$/,'');return facts;
  }catch(e){if(known?.caption)return {...known,_sioni_basis:'library'};throw nativeError||e;}
}
export function referencePrompt(values:SongAnalysis){
  const text=String(values.caption||values.prompt||'').trim();const extra:string[]=[];
  const bpm=Number(values.bpm);if(bpm>0&&!/\bbpm\b/i.test(text))extra.push(`${Math.round(bpm)} BPM`);
  const key=String(values.keyscale||'').trim();if(key&&!text.toLowerCase().includes(key.toLowerCase()))extra.push(key);
  const time=String(values.timesignature||'').trim();if(time){const signature=time.includes('/')?time:time+'/4';if(!text.includes(signature))extra.push(signature);}
  return [text,extra.join(', ')].filter(Boolean).join('\n');
}
