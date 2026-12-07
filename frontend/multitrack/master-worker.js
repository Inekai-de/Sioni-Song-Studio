/* ITU-R BS.1770-5, Annex 1. The mix bus and both filter stages operate at 48 kHz. */
const filters=[
  [1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,.73248077421585],
  [1,-2,1,-1.99004745483398,.99007225036621]
];
function filter(c){
  const [b0,b1,b2,a1,a2]=c;let z1=0,z2=0;
  return x=>{const y=b0*x+z1;z1=b1*x-a1*y+z2;z2=b2*x-a2*y;return y;};
}
const channels=Array.from({length:2},()=>filters.map(filter));
let energy=0,frames=0,peak=0,over=0;
const blocks=[],quarter=[];
function loudness(){
  const absolute=10**((-70+.691)/10);
  const average=(minimum)=>{
    let sum=0,n=0;for(const block of blocks)if(block>minimum){sum+=block;n++;}
    return n?sum/n:0;
  };
  const gated=average(Math.max(absolute,average(absolute)/10));
  return gated>0?-.691+10*Math.log10(gated):null;
}
self.onmessage=({data})=>{
  if(data.finish){self.postMessage({peak,over,lufs:loudness()});return;}
  const {left,right,bits,pack}=data,width=bits/8,bytes=pack?new Uint8Array(left.length*2*width):null;
  let j=0;
  for(let i=0;i<left.length;i++){
    const a=left[i],b=right[i];
    const l=channels[0][1](channels[0][0](a)),r=channels[1][1](channels[1][0](b));
    energy+=l*l+r*r;
    peak=Math.max(peak,Math.abs(a),Math.abs(b));over+=Number(Math.abs(a)>1)+Number(Math.abs(b)>1);
    if(++frames%4800===0){
      quarter.push(energy/4800);energy=0;
      if(quarter.length===4){blocks.push((quarter[0]+quarter[1]+quarter[2]+quarter[3])/4);quarter.shift();}
    }
    if(bytes){
      for(let ch=0;ch<2;ch++){
        const x=Math.max(-1,Math.min(1,ch?b:a));
        const n=Math.round(x*(x<0?2**(bits-1):2**(bits-1)-1));
        bytes[j++]=n;bytes[j++]=n>>8;if(width===3)bytes[j++]=n>>16;
      }
    }
  }
  self.postMessage({bytes},bytes?[bytes.buffer]:[]);
};
