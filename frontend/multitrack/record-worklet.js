class StudioCapture extends AudioWorkletProcessor {
  constructor(options){
    super();this.first=options.processorOptions.first;this.count=0;this.channels=0;this.end=Infinity;
    this.port.onmessage=e=>{if(e.data.stop)this.end=e.data.frame;};
  }
  emit(){
    if(!this.count)return;
    const bytes=this.chunk.buffer.slice(0,this.count*this.channels*3);
    this.port.postMessage({bytes,channels:this.channels,frames:this.count},[bytes]);this.count=0;
  }
  process(inputs,outputs){
    const input=inputs[0],size=outputs[0][0].length;
    if(input?.length){
      if(!this.channels){this.channels=Math.min(2,input.length);this.chunk=new Uint8Array(8192*this.channels*3);}
      for(let i=Math.max(0,this.first-currentFrame);i<size&&currentFrame+i<this.end;i++){
        for(let ch=0;ch<this.channels;ch++){
          const sample=Math.max(-1,Math.min(1,(input[ch]||input[0])[i]||0));
          const n=Math.round(sample*(sample<0?8388608:8388607));
          const j=(this.count*this.channels+ch)*3;
          this.chunk[j]=n;this.chunk[j+1]=n>>8;this.chunk[j+2]=n>>16;
        }
        if(++this.count===8192)this.emit();
      }
    }
    if(currentFrame+size>=this.end){this.emit();this.port.postMessage({done:true});return false;}
    return true;
  }
}
registerProcessor("sioni-studio-capture",StudioCapture);
