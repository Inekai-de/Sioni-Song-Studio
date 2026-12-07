import {RATE, audible, clamp, duration, envelopeBreaks, fadeAt, seconds} from "./project.js";
import {analyzeOutput} from "./master.js";
import {getAudio} from "./storage.js";

const linear = db => 10 ** (db/20);
const ceiling=linear(-1);
const knee=ceiling*0.92;
let curve;
const limiterCurve=()=>curve||=Float32Array.from({length:8193},(_,i)=>{
  const x=i/4096-1, a=Math.abs(x);
  return a<=knee ? x : Math.sign(x)*(knee+(ceiling-knee)*Math.tanh((a-knee)/(ceiling-knee)));
});
export async function decode(blob) {
  const decoder=new OfflineAudioContext(2,1,RATE);
  return decoder.decodeAudioData(await blob.arrayBuffer());
}
export function peaks(buffer) {
  const count=Math.min(2048,buffer.length),result=new Uint8Array(count);
  for(let ch=0;ch<buffer.numberOfChannels;ch++){
    const data=buffer.getChannelData(ch);
    for(let n=0;n<count;n++){
      let max=0;
      const end=Math.floor((n+1)*data.length/count);
      for(let i=Math.floor(n*data.length/count);i<end;i++)max=Math.max(max,Math.abs(data[i]));
      result[n]=Math.max(result[n],Math.min(255,Math.round(max*255)));
    }
  }
  return Array.from(result,n=>n/255);
}
export class AudioPool {
  buffers=new Map();
  async ensure(project,signal,onProgress=()=>{}) {
    const ids=[...new Set(project.clips.map(c=>c.source))];
    for(const [i,id] of ids.entries()){
      signal?.throwIfAborted();
      if(!this.buffers.has(id)){
        const b=await decode(await getAudio(project.id,id));
        signal?.throwIfAborted();
        const s=project.sources.find(s=>s.id===id);
        if(b.length!==s.frames)throw Error("missingAudio");
        this.buffers.set(id,b);
      }
      onProgress((i+1)/ids.length);
    }
  }
}
function filter(ctx,type,hz) {
  const node=ctx.createBiquadFilter();node.type=type;node.frequency.value=hz;node.Q.value=0.8;return node;
}
function param(param,value,ctx,smooth) {
  if(smooth) param.setTargetAtTime(value,ctx.currentTime,0.008);
  else param.value=value;
}
function graph(ctx,project,buffers,start,end,when,live){
  const master=ctx.createGain(),limit=ctx.createWaveShaper(),out=ctx.createGain();
  const lanes=new Map(),playing=[];
  let limitOn,meters=[];
  limit.curve=limiterCurve();
  master.channelCount=2;master.channelCountMode="explicit";
  out.connect(ctx.destination);
  if(live){
    const split=ctx.createChannelSplitter(2);out.connect(split);
    meters=[0,1].map(ch=>{const node=ctx.createAnalyser();node.fftSize=1024;split.connect(node,ch);return node;});
  }
  for(const t of project.tracks){
    const input=ctx.createGain(),low=filter(ctx,"lowshelf",160),mid=filter(ctx,"peaking",1400),high=filter(ctx,"highshelf",6000);
    const comp=ctx.createDynamicsCompressor(),pan=ctx.createStereoPanner(),fader=ctx.createGain();
    comp.knee.value=12;comp.attack.value=.012;comp.release.value=.18;
    input.connect(low).connect(mid).connect(high);comp.connect(pan);pan.connect(fader).connect(master);
    lanes.set(t.id,{input,low,mid,high,comp,pan,fader,compressing:null});
  }
  function update(p,smooth=true) {
    param(master.gain,linear(p.master),ctx,smooth);
    if(limitOn!==p.limiter){master.disconnect();limit.disconnect();if(p.limiter)master.connect(limit).connect(out);else master.connect(out);limitOn=p.limiter;}
    for(const t of p.tracks){
      const s=lanes.get(t.id);if(!s)continue;
      param(s.fader.gain,audible(p,t)?linear(t.gain):0,ctx,smooth);param(s.pan.pan,t.pan,ctx,smooth);
      for(const [node,gain] of [[s.low,t.bass],[s.mid,t.mid],[s.high,t.treble]])param(node.gain,gain,ctx,smooth);
      param(s.comp.threshold,-12-20*t.comp,ctx,smooth);param(s.comp.ratio,1+7*t.comp,ctx,smooth);
      if(s.compressing!==(t.comp>0)){s.high.disconnect();s.high.connect(t.comp>0?s.comp:s.pan);s.compressing=t.comp>0;}
    }
  }
  update(project,false);
  for(const c of project.clips){
    const a=Math.max(start,c.at),b=Math.min(end,c.at+c.length);
    if(b<=a)continue;
    const input=lanes.get(c.track).input,source=ctx.createBufferSource(),env=ctx.createGain();
    const offset=c.offset+a-c.at,stopAt=offset+b-a,at=when+seconds(a-start);
    source.buffer=buffers.get(c.source);if(!source.buffer)throw Error("missingAudio");
    source.connect(env).connect(input);env.gain.setValueAtTime(fadeAt(c,offset),at);
    for(const f of envelopeBreaks(c,offset,stopAt))env.gain.linearRampToValueAtTime(fadeAt(c,f),at+seconds(f-offset));
    source.start(at,seconds(offset),seconds(b-a));playing.push(source);
  }
  return {update,meters,stop(){
    for(const s of playing){try{s.stop();}catch{}s.disconnect();}
    out.disconnect();master.disconnect();limit.disconnect();for(const s of lanes.values())s.fader.disconnect();
  }};
}
export class Transport {
  constructor(){this.ctx=null;this.active=null;}
  async ready(){this.ctx ||= new AudioContext({sampleRate:RATE});await this.ctx.resume();}
  play(p,buffers,start,end=duration(p),when){
    this.stop();if(end<=start)return;
    const at=when??this.ctx.currentTime+0.015;
    const g=graph(this.ctx,p,buffers,start,end,at,true);
    this.active={start,end,at,g};
  }
  scheduleLoop(p,buffers,start,end){
    const a=this.active;if(!a)return;
    const boundary=a.at+seconds(a.end-a.start);
    if(!a.next&&this.ctx.currentTime>=boundary-.35){
      const at=Math.max(boundary,this.ctx.currentTime);
      a.next={start,end,at,g:graph(this.ctx,p,buffers,start,end,at,true)};
    }
    if(a.next&&this.ctx.currentTime>=a.next.at){a.g.stop();this.active=a.next;}
  }
  update(p){this.active?.g.update(p);this.active?.next?.g.update(p);}
  position(){const a=this.active;return a?clamp(a.start+Math.round((this.ctx.currentTime-a.at)*RATE),a.start,a.end):0;}
  stop(){this.active?.next?.g.stop();this.active?.g.stop();this.active=null;}
  dispose(){this.stop();if(this.ctx&&this.ctx.state!=="closed")void this.ctx.close();}
}
export async function renderMix(p,buffers,bits,signal,progress,pack=true) {
  const length=duration(p);
  if(!length)throw Error("empty");
  if(length*2*bits/8>0xffffffff-36)throw Error("tooLong");
  signal.throwIfAborted();
  const ctx=new OfflineAudioContext(2,length,RATE);
  const mix=graph(ctx,p,buffers,0,length,0,false);
  // A checkpoint disconnects sources on cancellation and yields progress without polling the CPU.
  const checkpoints=[];
  for(let f=RATE*4;f<length-128;f+=RATE*4){
    checkpoints.push(ctx.suspend(seconds(f)).then(()=>{
      if(signal.aborted)mix.stop();else progress(Math.round(72*f/length));
      return ctx.resume();
    }));
  }
  let audio;
  try{audio=await ctx.startRendering();await Promise.all(checkpoints);}finally{mix.stop();}
  signal.throwIfAborted();
  return analyzeOutput(audio,bits,pack,signal,progress);
}
