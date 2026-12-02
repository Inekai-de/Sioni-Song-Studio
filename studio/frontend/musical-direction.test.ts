import {describe,expect,it} from "vitest";
import {applyLeadVoice,harmonyStyle,withoutHarmony} from "./musical-direction";
import {aceMeter,meterText} from "./musical-meter";
import {estimateKey} from "./tonal-analysis";
import {referencePrompt} from "./song-analysis";

const rate=11025;
function chords(notes:number[][]): Float32Array {
  return Float32Array.from({length:rate*notes.length},(_,i)=>{
    const chord=notes[Math.floor(i/rate)];
    return chord.reduce((sum,n)=>sum+Math.sin(2*Math.PI*440*2**((n-69)/12)*i/rate),0)/chord.length*.35;
  });
}
describe("Musical direction",()=>{
  it("steers lead descriptions while preserving lyrics, backing singers and the original form",()=>{
    const draft={style:"rock, male lead vocal",prompt:"Female lead vocals and backing female vocals, ohne weiblichen Leadgesang.",lyrics:"She sang female lead vocals."};
    const out=applyLeadVoice(draft);
    expect(out.prompt).toContain("male lead vocals and backing female vocals");
    expect(out.prompt).toContain("ohne weiblichen Leadgesang");
    expect(out.lyrics).toBe(draft.lyrics);expect(draft.prompt.startsWith("Female")).toBe(true);
    expect(applyLeadVoice(out)).toEqual(out);
  });
  it("leaves automatic, personal voices and instrumentals free of a lead override",()=>{
    const auto={prompt:"Female backing vocals",style:"rock"};expect(applyLeadVoice(auto)).toBe(auto);
    for(const mode of [{instrumental:true},{voice_profile_id:"own"}]){
      expect(applyLeadVoice({...auto,...mode,style:"female lead vocal, rock"})).toMatchObject(auto);
    }
    const h="a recurring motif with harmonic tension that resolves at phrase endings";
    expect(harmonyStyle("rock, "+h)).toBe(h);expect(withoutHarmony(h+", rock")).toBe("rock");
  });
  it("uses the same 6/8 for the written description and ACE's numeric meter",()=>{
    expect(referencePrompt({caption:"Waltzing strings",timesignature:6})).toContain("6/8");
    expect(aceMeter("6/8")).toBe("6");expect(aceMeter("6/4")).toBe("");expect(meterText("7/8")).toBe("7/8");
  });
  it("keeps editable ACE metadata in the controls and passes it in text to instrumental models",()=>{
    const source={caption:"Piano and cello",bpm:88,keyscale:"D minor",timesignature:"6"};
    expect(referencePrompt(source,"ace-step")).toBe("Piano and cello");
    expect(referencePrompt(source,"stable-audio-3")).toBe("88 BPM, D minor, 6/8\nPiano and cello");
    expect(referencePrompt({...source,timesignature:"7/8"},"ace-step")).toContain("7/8");
  });
  it("detects clear major and minor progressions without guessing the key of a single tone or silence",()=>{
    const major=[[48,60,64,67],[48,60,64,67],[53,57,60,65],[55,59,62,67],[48,60,64,67]];
    const minor=[[50,62,65,69],[50,62,65,69],[55,58,62,67],[57,61,64,69],[50,62,65,69]];
    expect(estimateKey(chords([...major,...major]),rate)).toBe("C major");
    expect(estimateKey(chords([...minor,...minor]),rate)).toBe("D minor");
    expect(estimateKey(chords(Array(8).fill([60])),rate)).toBeUndefined();
    expect(estimateKey(new Float32Array(rate*8),rate)).toBeUndefined();
  });
});
