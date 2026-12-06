// Stereo-linked spectral attenuation for a stationary noise floor.
// All analysis and overlap-add run in a worker. Samples are edited in place.
const size = 1024, hop = size / 2, bins = hop + 1;
const window = Float64Array.from({length:size}, (_,i) => Math.sin(Math.PI * (i + .5) / size));
const cosine = Float64Array.from({length:hop}, (_,i) => Math.cos(2 * Math.PI * i / size));
const sine = Float64Array.from({length:hop}, (_,i) => Math.sin(2 * Math.PI * i / size));
const reversal = Uint16Array.from({length:size}, (_,i) => {
  let n=i, r=0;
  for (let k=1; k<size; k*=2) {r=r*2+(n&1); n>>=1;}
  return r;
});

function fft(real, imag, inverse) {
  for (let i=0;i<size;i++) {
    const j=reversal[i];
    if (i<j) {
      let v=real[i];real[i]=real[j];real[j]=v;
      v=imag[i];imag[i]=imag[j];imag[j]=v;
    }
  }
  for (let width=2;width<=size;width*=2) {
    const half=width/2, step=size/width;
    for (let start=0;start<size;start+=width) {
      for (let j=start,k=0;j<start+half;j++,k+=step) {
        const b=j+half, s=inverse?sine[k]:-sine[k];
        const re=real[b]*cosine[k]-imag[b]*s, im=real[b]*s+imag[b]*cosine[k];
        real[b]=real[j]-re;imag[b]=imag[j]-im;real[j]+=re;imag[j]+=im;
      }
    }
  }
}

function workspace(channels) {
  return channels.map(()=>({re:new Float64Array(size), im:new Float64Array(size), overlap:new Float64Array(hop)}));
}
function spectrum(channels, work, start, power) {
  power.fill(0);
  for (let c=0;c<channels.length;c++) {
    const signal=channels[c], {re,im}=work[c];
    im.fill(0);
    for(let i=0;i<size;i++) re[i]=(signal[start+i]||0)*window[i];
    fft(re,im,false);
    for(let k=0;k<bins;k++) power[k]+=(re[k]*re[k]+im[k]*im[k])/channels.length;
  }
}

// Reject silence, attacks, and strongly tonal windows before estimating a floor.
function levels(channels,start,length) {
  let sum=0, low=Infinity, high=0;
  for(let block=0;block<8;block++) {
    let power=0, count=0;
    const end=start+Math.floor((block+1)*length/8);
    for(let i=start+Math.floor(block*length/8);i<end;i+=4) {
      for(const signal of channels) power+=signal[i]*signal[i];
      count+=channels.length;
    }
    power/=count;sum+=power;low=Math.min(low,power);high=Math.max(high,power);
  }
  return {start,power:sum/8,stable:low>0 && high<2.8*low};
}
function estimateFloor(channels,rate,manual) {
  const length=Math.round(rate*.5), end=channels[0].length-length;
  if(end<0 || rate<12000)return null;
  let candidates=[];
  for(let start=0;start<=end;start+=Math.floor(length/2)) candidates.push(levels(channels,start,length));
  const order=candidates.sort((a,b)=>a.power-b.power);
  const ceiling=Math.min(.001,order[Math.floor((order.length-1)*.92)].power*.05);
  candidates=(manual==null?order:[levels(channels,Math.max(0,Math.min(end,Math.round(manual*rate))),length)])
    .filter(x=>x.stable && x.power>2.5e-8 && x.power<=ceiling).slice(0,24);
  const work=workspace(channels), power=new Float64Array(bins);
  for(const sample of candidates) {
    const floor=new Float64Array(bins);
    let count=0;
    for(let off=0;off+size<=length;off+=size) {
      spectrum(channels,work,sample.start+off,power);
      for(let k=0;k<bins;k++)floor[k]+=power[k];
      count++;
    }
    let full=0,band=0,log=0;
    const first=Math.ceil(3500*size/rate), last=Math.min(hop-1,Math.floor(15000*size/rate));
    for(let k=1;k<bins;k++) {floor[k]/=count;full+=floor[k];}
    for(let k=first;k<=last;k++){band+=floor[k];log+=Math.log(Math.max(1e-20,floor[k]));}
    const n=last-first+1;
    if(n>4 && band>full*.05 && Math.exp(log/n)/(band/n)>.64) return {floor,seconds:sample.start/rate};
  }
  return null;
}

export function reduceHiss(channels,rate,manual=null,progress=()=>{}) {
  const profile=estimateFloor(channels,rate,manual);
  if(!profile)return null;
  const work=workspace(channels), power=new Float64Array(bins), mask=new Float64Array(bins);
  const previous=new Float64Array(bins).fill(1);
  const blend=Float64Array.from({length:bins},(_,k)=>Math.max(0,Math.min(1,(k*rate/size-2800)/1700)));
  const length=channels[0].length;
  let lastPercent=-1;
  for(let start=-hop;start<length;start+=hop) {
    spectrum(channels,work,start,power);
    for(let k=0;k<bins;k++) {
      const ratio=power[k]/Math.max(1e-20,profile.floor[k]);
      mask[k]=1-blend[k]*Math.min(.499,1.4/Math.max(1,ratio));
    }
    for(let k=0;k<bins;k++) {
      const smooth=(mask[Math.max(0,k-1)]+2*mask[k]+mask[Math.min(hop,k+1)])*.25;
      // Open immediately for a transient. Ease into attenuation over several frames.
      previous[k]=smooth>previous[k]?smooth:previous[k]+.32*(smooth-previous[k]);
    }
    for(let c=0;c<channels.length;c++) {
      const {re,im,overlap}=work[c];
      for(let k=0;k<size;k++) {const gain=previous[Math.min(k,size-k)];re[k]*=gain;im[k]*=gain;}
      fft(re,im,true);
      for(let i=0;i<hop;i++) {
        const pos=start+i;
        if(pos>=0 && pos<length)channels[c][pos]=overlap[i]+re[i]*window[i]/size;
        overlap[i]=re[i+hop]*window[i+hop]/size;
      }
    }
    const percent=Math.max(0,Math.floor(100*start/length));
    if(percent>=lastPercent+2) {progress(percent);lastPercent=percent;}
  }
  return {seconds:profile.seconds};
}

export function wav24(channels,rate) {
  const frames=channels[0].length, stride=channels.length*3, dataSize=frames*stride;
  if(dataSize>0xfffffff0-44)throw Error('size');
  const bytes=new ArrayBuffer(44+dataSize+(dataSize%2)), view=new DataView(bytes);
  const tag=(i,s)=>{for(const ch of s)view.setUint8(i++,ch.charCodeAt(0));};
  tag(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels.length,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*stride,true);view.setUint16(32,stride,true);
  view.setUint16(34,24,true);tag(36,'data');view.setUint32(40,dataSize,true);
  let peak=1;
  for(const channel of channels)for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(channel[i]));
  const scale=8388607/peak, raw=new Uint8Array(bytes);
  for(let i=0,pos=44;i<frames;i++)for(const channel of channels){
    const sample=Math.round(channel[i]*scale);
    raw[pos++]=sample;raw[pos++]=sample>>8;raw[pos++]=sample>>16;
  }
  return bytes;
}
