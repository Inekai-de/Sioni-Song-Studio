import {wavHeader} from "./wav.js";
const loaded=new WeakSet();
export async function capture(ctx,stream,signal,onMeter){
  if(!ctx.audioWorklet)throw Error("microphone");
  if(!loaded.has(ctx)){
    try{await ctx.audioWorklet.addModule("/assets/lyric-align.worker-B36UrGBb.js?studioCapture=1&v=0131");}
    catch{throw Error("microphone");}
    loaded.add(ctx);
  }
  signal.throwIfAborted();
  const when=ctx.currentTime+0.08,first=Math.round(when*ctx.sampleRate);
  const source=ctx.createMediaStreamSource(stream);
  const node=new AudioWorkletNode(ctx,"sioni-studio-capture",{channelCountMode:"max",numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{first}});
  let count=0,channels=1,finished=false,watch;
  const parts=[];
  let accept,reject;
  const result=new Promise((ok,no)=>{accept=ok;reject=no;});
  function dispose(){clearTimeout(watch);source.disconnect();node.disconnect();node.port.close();for(const track of stream.getTracks())track.stop();}
  function end(error){
    if(finished)return;finished=true;dispose();
    if(error||!count)reject(error||Error("takeFailed"));
    else accept(new Blob([wavHeader(count,channels,24,ctx.sampleRate),...parts],{type:"audio/wav"}));
  }
  node.port.onmessage=e=>{
    if(e.data.done){end();return;}
    if(e.data.bytes){count+=e.data.frames;channels=e.data.channels;parts.push(e.data.bytes);onMeter(count);}
  };
  node.onprocessorerror=()=>end(Error("takeFailed"));
  function stop(){if(!finished){node.port.postMessage({stop:true,frame:Math.round(ctx.currentTime*ctx.sampleRate)});clearTimeout(watch);watch=setTimeout(()=>end(Error("takeFailed")),2500);}}
  for(const track of stream.getAudioTracks())track.onended=stop;
  source.connect(node).connect(ctx.destination);
  return {when,result,stop,cancel:()=>end(new DOMException("","AbortError"))};
}
