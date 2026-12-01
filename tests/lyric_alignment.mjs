import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../frontend/lyric-timeline.js",import.meta.url));
const {alignMarkedLines,activeIntervals,parseLyricText,lineAt}=await import("data:text/javascript;base64,"+source.toString("base64"));

const verse="[Verse 1]\nWoke up to a sky so gray\nFighting demons every day\nA heart's drum that's out of beat\nPounding pavement with my feet";
const words=[
  ["woke up to a sky so grey",12,14],["fightin",14.72,15.2],["demons",15.2,15.7],["each",15.7,16.3],["day",16.3,17.1],
  ["a hearts drum thats out of beat",18.1,21.5],["poundin",23.5,24.3],["the",24.3,24.5],["pavement",24.5,25.3],
  ["with",25.3,25.8],["my",25.8,26],["feet",26,26.8]
].map(([text,start,end])=>({text,start,end}));
const intervals=activeIntervals(alignMarkedLines(parseLyricText(verse),words));
assert.equal(intervals.length,4);
assert.equal(lineAt(intervals,25),4);
assert.equal(lineAt(intervals,22.2),-1);
assert.equal(lineAt(intervals,14.9),2);
const cue=(text,start,end)=>({text,start,end});
let rows=alignMarkedLines(parseLyricText("Rise again\nLinger in the starlight\nRise again\nThrough the rain\nRise again"),[
  cue("rise again",7,8),cue("linger in the starlight",10,12),cue("through the rain",20,22),cue("rise again",26,28)
]);
assert.deepEqual(rows.map(r=>r.start??null),[7,10,null,20,26]);
assert.equal(lineAt(activeIntervals(rows),17),-1);
rows=alignMarkedLines(parseLyricText("Purple clouds above me"),[cue("the wheels on my bicycle",3,6)]);
assert.equal(activeIntervals(rows).length,0);
rows=alignMarkedLines(parseLyricText("Sing a word\nSing the next"),[cue("sing a word sing the next",3,9)]);
assert.equal(activeIntervals(rows).length,0);
const authored=parseLyricText("[00:05.00]First line\n[00:07.00]\n[00:10.00]Second line\n[00:12.00]");
assert.deepEqual(activeIntervals(alignMarkedLines(authored,[cue("first line",4,6),cue("second line",9,12)])),[
  {start:5,end:7,index:0},{start:10,end:12,index:2}
]);
assert.equal(lineAt(activeIntervals(authored),8),-1);
const numbered=Array.from({length:220},(_,i)=>({text:"Line number "+i}));
const recorded=numbered.flatMap((row,i)=>i%5===0?[]:[{...row,start:i*3,end:i*3+2}]);
const result=alignMarkedLines(numbered,recorded);
assert.deepEqual(result.map(r=>r.start),numbered.map((r,i)=>i%5===0?undefined:i*3));
console.log("Approximate spelling, repeated choruses, sections without evidence, backwards seek and preserved LRC pauses passed.");
