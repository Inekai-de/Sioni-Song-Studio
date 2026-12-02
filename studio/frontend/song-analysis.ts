import {estimateKey} from "./tonal-analysis";
import {aceMeter, meterText} from "./musical-meter";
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
  const keyscale=estimateKey(x,rate);
  return {duration:audio.duration,...(keyscale?{keyscale}:{}),...(bpm?{bpm}:{}),caption:traits?`Music with ${traits}.`:'',_sioni_basis:'signal'};
}
export async function inspectRecording(file:File,native:()=>Promise<SongAnalysis>,known?:SongAnalysis):Promise<SongAnalysis>{
  let nativeError:unknown;
  try {const result=await native();if(result&&[result.caption,result.prompt,result.lyrics].some(x=>typeof x==='string'&&x.trim()))return {...result,_sioni_basis:'model'};}catch(e){nativeError=e;}
  try {const ctx=new OfflineAudioContext(1,1,11025);const decoded=await ctx.decodeAudioData(await file.arrayBuffer());
    const signal=acousticFacts(decoded),facts={...signal};for(const [k,v] of Object.entries(known||{}))if(v!==null&&v!==undefined&&v!=='')facts[k]=v;
    if(!facts.caption)facts.caption=file.name.replace(/\.[^.]+$/,'');return facts;
  }catch(e){if(known?.caption)return {...known,_sioni_basis:'library'};throw nativeError||e;}
}
export function referencePrompt(values: SongAnalysis, provider?: string) {
  const text = String(values.caption || values.prompt || "").trim();
  const metadata: string[] = [];
  // ACE sends these values through editable request fields. A duplicate in the caption
  // would keep directing the model toward the old tempo or key after a slider change.
  const structured = provider === "ace-step";
  const bpm = Number(values.bpm);
  if (!structured && Number.isFinite(bpm) && bpm > 0 && !/\bbpm\b/i.test(text)) metadata.push(`${Math.round(bpm)} BPM`);
  const key = String(values.keyscale || "").trim();
  if (!structured && key && !/^(?:unknown|auto|none|n\/a)$/i.test(key) && !text.toLowerCase().includes(key.toLowerCase())) metadata.push(key);
  const meter = meterText(values.timesignature);
  if (meter && !(structured && aceMeter(meter)) && !text.includes(meter)) metadata.push(meter);
  return [metadata.join(", "), text].filter(Boolean).join("\n");
}
