import {reduceHiss,wav24} from "./hiss-reduction.js";
import {unpackWav} from "./wav-input.js";
self.onmessage=({data})=>{
  try{
    const channels=data.info?unpackWav(data.bytes,data.info):data.channels;
    const result=reduceHiss(channels,data.rate,data.manual,progress=>self.postMessage({progress}));
    if(!result){self.postMessage({noProfile:true});return;}
    const wav=wav24(channels,data.rate);
    self.postMessage({...result,wav},[wav]);
  }catch{self.postMessage({error:true});}
};
