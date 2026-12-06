// The native engines return RIFF/WAVE. Preserve the source rate and channel
// layout directly; the WebView decoder handles other supported audio formats.
export function wavInfo(bytes){
  const v=new DataView(bytes);
  if(v.byteLength<12 || v.getUint32(0)!==0x52494646 || v.getUint32(8)!==0x57415645)return null;
  let format,rate,channels,bits,stride,offset,length;
  for(let i=12;i+8<=v.byteLength;){
    const tag=v.getUint32(i),size=v.getUint32(i+4,true),at=i+8;
    if(size>v.byteLength-at)return null;
    if(tag===0x666d7420 && size>=16){
      format=v.getUint16(at,true);channels=v.getUint16(at+2,true);rate=v.getUint32(at+4,true);
      stride=v.getUint16(at+12,true);bits=v.getUint16(at+14,true);
      if(format===0xfffe && size>=40)format=v.getUint32(at+24,true);
    }
    if(tag===0x64617461 && offset===undefined){offset=at;length=size;}
    i=at+size+(size&1);
  }
  if(!rate || rate>384000 || rate<8000 || ![1,2].includes(channels) || offset===undefined ||
     !(format===1 && [16,24,32].includes(bits) || format===3 && bits===32) ||
     stride!==channels*bits/8 || length<stride || length%stride)return null;
  return {format,rate,channels,bits,stride,offset,length};
}
export function unpackWav(bytes,info){
  const v=new DataView(bytes),frames=info.length/info.stride;
  const channels=Array.from({length:info.channels},()=>new Float32Array(frames));
  let sampleAt;
  if(info.format===3)sampleAt=pos=>{const x=v.getFloat32(pos,true);return Number.isFinite(x)?x:0;};
  else if(info.bits===16)sampleAt=pos=>v.getInt16(pos,true)/32768;
  else if(info.bits===24)sampleAt=pos=>(v.getUint16(pos,true)+(v.getInt8(pos+2)<<16))/8388608;
  else sampleAt=pos=>v.getInt32(pos,true)/2147483648;
  for(let c=0;c<channels.length;c++){
    const channel=channels[c];
    for(let i=0,pos=info.offset+c*info.bits/8;i<frames;i++,pos+=info.stride)channel[i]=sampleAt(pos);
  }
  return channels;
}
