export function wavHeader(length, channels, bits, rate) {
  const width=bits/8,size=length*channels*width;
  if(size>0xffffffff-36)throw Error("tooLong");
  const head=new ArrayBuffer(44),h=new DataView(head);
  for(const [pos,string] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]]){
    for(let i=0;i<4;i++)h.setUint8(pos+i,string.charCodeAt(i));
  }
  h.setUint32(4,36+size,true);h.setUint32(16,16,true);h.setUint16(20,1,true);h.setUint16(22,channels,true);
  h.setUint32(24,rate,true);h.setUint32(28,rate*channels*width,true);h.setUint16(32,channels*width,true);h.setUint16(34,bits,true);h.setUint32(40,size,true);
  return head;
}
