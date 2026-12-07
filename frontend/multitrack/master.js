import {wavHeader} from "./wav.js";

export async function analyzeOutput(audio,bits,pack,signal,progress){
  signal.throwIfAborted();
  const worker=new Worker("/assets/lyric-align.worker-B36UrGBb.js?studioMaster=1&v=0131");
  const parts=pack?[wavHeader(audio.length,2,bits,audio.sampleRate)]:[];
  let rejectPending;
  function abort(){worker.terminate();rejectPending?.(new DOMException("","AbortError"));}
  signal.addEventListener("abort",abort,{once:true});
  function send(data,transfer=[]){
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      rejectPending=reject;worker.onmessage=e=>resolve(e.data);
      worker.onerror=()=>reject(Error("renderError"));worker.postMessage(data,transfer);
    });
  }
  try{
    const step=131072;
    for(let at=0;at<audio.length;at+=step){
      const n=Math.min(step,audio.length-at),left=new Float32Array(n),right=new Float32Array(n);
      audio.copyFromChannel(left,0,at);audio.copyFromChannel(right,1,at);
      const reply=await send({left,right,bits,pack},[left.buffer,right.buffer]);
      if(pack)parts.push(reply.bytes);
      progress(Math.round(72+28*(at+n)/audio.length));
    }
    const metrics=await send({finish:true});
    return {...metrics,blob:pack?new Blob(parts,{type:"audio/wav"}):null};
  }finally{worker.terminate();signal.removeEventListener("abort",abort);}
}
