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

describe("ACE-Step XL vocal arrangements", () => {
  const full = (input: LengthInput, max = 600) =>
    estimateLength(input, '["ace-step","acestep-v15-xl-sft-Q8_0.gguf","lm"]', 10, max);
  const verse = "We crossed the empty station hall\nOur footsteps echoed off the wall\nI heard a whistle down the track\nYou waved but never made it back";
  const chorus = "Hold the line and let it ring\nStay until the morning train";
  const lyrics = "[Intro]\n(Oh-oh-oh-oh)\n(Oh-oh-oh-oh)\n[Verse 1]\n" + verse
    + "\n[Pre-Chorus]\n" + verse + "\n[Chorus]\n" + Array(4).fill(chorus).join("\n")
    + "\n[Verse 2]\n" + verse + "\n[Bridge]";
  it("allocates room to sing in fast 4/4 and in compound meter", () => {
    for (const [bpm, timesignature] of [[162, "4/4"], [81, "6"]] as const) {
      expect(full({ lyrics, bpm, timesignature })).toBeGreaterThanOrEqual(150);
    }
    const input = { lyrics, bpm: 86, timesignature: "4" };
    expect(full(input)).toBe(167);
    expect(full({ ...input, lyrics: lyrics + "\n" + verse + "\n[Chorus]" })).toBeGreaterThan(full(input));
    expect(full({ ...input, lyrics: lyrics + "\n" + verse + "\n[Chorus x2]" })).toBeGreaterThan(full({ ...input, lyrics: lyrics + "\n" + verse + "\n[Chorus]" }));
    expect(full({ ...input, lyrics: lyrics.replace("[Bridge]", "") })).toBe(full(input));
  });
  it("plans a full song before ACE writes lyrics and responds to tempo and arrangement", () => {
    const input = { bpm: 96, timesignature: "4", prompt: "Pop song" };
    expect(full(input)).toBe(200);
    expect(full({ ...input, prompt: "Pop song with a guitar solo and a final chorus" })).toBeGreaterThan(full(input));
    expect(full({ ...input, bpm: 76 })).toBeGreaterThan(full(input));
    expect(full({ bpm: 185, timesignature: "4" })).toBeGreaterThanOrEqual(150);
    expect(full({ ...input, lyrics: "[Instrumental]", instrumental: true })).toBe(160);
  });
  it("distinguishes a deliberate short track from a reference or a late lyric cue", () => {
    const copy = "Original song duration 1:23.";
    const input = { lyrics, bpm: 86, reference_prompt: copy, reference_duration: 83, caption: copy };
    expect(full({ ...input, prompt: copy })).toBe(167);
    expect(full({ ...input, prompt: copy + " New song 1:23." })).toBe(83);
    expect(full({ bpm: 120, prompt: "Radio jingle" })).toBe(10);
    expect(full({ bpm: 120, lyrics: "[03:10.00]One more line" })).toBeGreaterThan(190);
    expect(full({ bpm: 86, lyrics: lyrics.repeat(20) }, 300)).toBe(300);
  });
});
