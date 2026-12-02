// A bounded pitch-class analysis for the local audio fallback. A key is optional:
// percussion, one chord and an ambiguous relative major/minor should stay undecided.
const major = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const minor = [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
const notes = ["C","Db","D","Eb","E","F","F#","G","Ab","A","Bb","B"];
function centered(values: number[]) {
  const mean = values.reduce((a,b)=>a+b,0)/values.length;
  const norm = Math.sqrt(values.reduce((sum,value)=>sum+(value-mean)**2,0)) || 1;
  return values.map(value=>(value-mean)/norm);
}
const profiles = [centered(major),centered(minor)];
export function estimateKey(samples: Float32Array, sampleRate: number): string | undefined {
  if (samples.length < sampleRate * 4 || sampleRate < 4000) return;
  const stride = Math.max(1,Math.round(sampleRate/5512.5));
  const size = 2048, rate = sampleRate/stride;
  const windows = Math.min(42,Math.floor(samples.length/(size*stride)));
  if (windows < 6) return;
  const hann = Float64Array.from({length:size}, (_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
  const coefficients = Float64Array.from({length:48}, (_,i)=>2*Math.cos(2*Math.PI*440*2**((36+i-69)/12)/rate));
  const frame = new Float64Array(size), chroma = new Float64Array(12), total = Array(12).fill(0) as number[];
  let pitched = 0;
  for (let w=0;w<windows;w++) {
    const start = Math.floor((samples.length-size*stride)*(w+.5)/windows);
    for(let i=0;i<size;i++) {
      let sum=0;
      for(let j=0;j<stride;j++) sum+=samples[start+i*stride+j];
      frame[i]=hann[i]*sum/stride;
    }
    chroma.fill(0);
    for (let k=0;k<coefficients.length;k++) {
      const c=coefficients[k];let previous=0,previous2=0;
      for(let i=0;i<size;i++) {const y=frame[i]+c*previous-previous2;previous2=previous;previous=y;}
      chroma[k%12]+=Math.max(0,previous**2+previous2**2-c*previous*previous2);
    }
    const energy=chroma.reduce((a,b)=>a+b,0);
    if(energy<.015 || Math.max(...chroma)<energy*.23) continue;
    pitched++;
    for(let i=0;i<12;i++) total[i]+=chroma[i]/energy;
  }
  if(pitched<Math.max(6,windows*.4) || total.filter(x=>x>pitched*.045).length<4) return;
  const observed=centered(total);
  let first=-Infinity, second=-Infinity, root=0, mode=0;
  for(let m=0;m<2;m++)for(let n=0;n<12;n++){
    const score=observed.reduce((sum,x,i)=>sum+x*profiles[m][(i+12-n)%12],0);
    if(score>first){second=first;first=score;root=n;mode=m;} else if(score>second)second=score;
  }
  return first>=.72 && first-second>=.09 ? notes[root]+(mode?" minor":" major") : undefined;
}
