import {describe,expect,it} from "vitest";
import {estimateLength,type LengthInput} from "./song-length";

const medium=(input:LengthInput)=>estimateLength(input,'stable-audio-3-medium-f16',5,380);
describe("automatic song duration",()=>{
  it("plans a new arrangement when a long source was analyzed",()=>{
    const source={reference_duration:580,bpm:88, instrumental:true};
    expect(medium({...source,prompt:"Cinematic trailer at 108 BPM"})).toBe(72);
    expect(medium({...source,prompt:"Piano ballad at 72 BPM"})).toBe(245);
    expect(medium({...source,prompt:"Ruhige harmonische Meditationsmusik bei 76 BPM"})).toBe(298);
    expect(medium({prompt:"Ruhige harmonische Meditationsmusik"})).toBe(265);
  });
  it("distinguishes a new duration request from an analyzed description or section marker",()=>{
    const copied="An orchestral piece lasting 6:20 with a slow build.";
    expect(medium({prompt:copied,reference_prompt:copied,reference_duration:380})).toBeLessThan(380);
    expect(medium({prompt:copied+" New track 2:30.",reference_prompt:copied})).toBe(150);
    expect(medium({prompt:"Trailer at 108 BPM. Intro 0:00–6:20."})).toBe(62);
    expect(medium({prompt:"Song 2 Minuten und 30 Sekunden."})).toBe(150);
    expect(medium({prompt:"Song length 7:00"})).toBe(380);
    expect(medium({prompt:"Piano ballad at 72 BPM. Original duration 9:40.",reference_duration:580})).toBe(245);
    expect(medium({prompt:"Trailer at 108 BPM, maximal 6 Minuten 20 Sekunden."})).toBe(62);
    expect(medium({prompt:"Trailer at 108 BPM, 20 Sekunden langes Intro."})).toBe(62);
  });
  it("paces short forms and slow arrangements separately and honors the model range",()=>{
    expect(medium({prompt:"Stinger at 160 BPM",reference_duration:580})).toBe(6);
    expect(medium({prompt:"Piano jingle at 80 BPM",reference_duration:580})).toBe(12);
    const slow=medium({prompt:"Epic cinematic 48 BPM intro bridge finale"});
    const slower=medium({prompt:"Epic cinematic 40 BPM intro bridge finale"});
    expect(slower).toBeGreaterThan(slow);expect(slower).toBeLessThan(380);
    expect(estimateLength({prompt:"10 minutes"},"stable-audio-3-small-music",5,120)).toBe(120);
  });
  it("accounts for sung lines and uses compound meter in dotted beats",()=>{
    const verse="We wake before the rising sun\nAbove us turn the stars\n";
    const short=estimateLength({bpm:80,lyrics:verse,reference_duration:580},"ace-step",10,600);
    const long=estimateLength({bpm:80,lyrics:verse.repeat(12),reference_duration:580},"ace-step",10,600);
    expect(long).toBeGreaterThan(short);
    expect(medium({prompt:"Piano jingle at 80 BPM in 6/8"})).toBe(6);
  });
});
