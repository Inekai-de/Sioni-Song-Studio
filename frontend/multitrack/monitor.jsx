import {clamp} from "./project.js";

const FFT = 4096;
const BANDS = 384;
const FLOOR = -90;
const STEP = 0.05;
const ROWS = 160;
const HZ = [20, 100, 1000, 10000, 20000];
const fraction = hz => Math.log(hz / HZ[0]) / Math.log(HZ.at(-1) / HZ[0]);
const frequencyLabels = ["20 Hz", "100", "1 kHz", "10 k", "20 kHz"];
const stops = [[21,29,38], [40,62,115], [38,130,159], [83,201,175], [244,213,115], [255,240,213]];
const palette = Uint8Array.from({length: 256 * 3}, (_, index) => {
  const level = Math.floor(index / 3) * (stops.length-1) / 255;
  const first = Math.min(Math.floor(level), stops.length-2);
  const ch = index % 3;
  return Math.round(stops[first][ch] + (stops[first+1][ch]-stops[first][ch]) * (level-first));
});

function frequencyReader(sampleRate) {
  const left = new Float32Array(FFT/2), right = new Float32Array(FFT/2);
  const levels = new Float32Array(BANDS);
  const bins = Uint16Array.from({length:BANDS+1}, (_, i) =>
    clamp(Math.round(20 * 1000 ** (i/BANDS) * FFT / sampleRate), 1, left.length-1));
  function read(meters) {
    meters[0].getFloatFrequencyData(left);
    meters[1].getFloatFrequencyData(right);
    let loudest = FLOOR, peakBin = 0;
    for (let x=0; x<BANDS; x++) {
      let band = FLOOR;
      const end = Math.max(bins[x]+1, bins[x+1]);
      for (let bin=bins[x]; bin<end; bin++) {
        const db = Math.max(left[bin], right[bin]);
        if (db>band) band=db;
        if (db>loudest) { loudest=db; peakBin=bin; }
      }
      levels[x] = clamp((band-FLOOR)/-FLOOR, 0, 1);
    }
    if (!peakBin) return "—";
    const channel=left[peakBin]>=right[peakBin] ? left : right;
    const a=channel[peakBin-1], b=channel[peakBin], c=channel[peakBin+1];
    const curvature=a-2*b+c;
    const offset=Number.isFinite(curvature)&&curvature<0 ? clamp((a-c)/(2*curvature),-.5,.5) : 0;
    return Math.round((peakBin+offset)*sampleRate/FFT) + " Hz";
  }
  return {levels, read};
}

function drawSpectrum(ctx, width, height, levels, color) {
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  for (let x=0; x<levels.length; x++) {
    const dx = x * width / (levels.length-1), dy=(1-levels[x])*(height-1);
    if (x===0) ctx.moveTo(dx,dy); else ctx.lineTo(dx,dy);
  }
  ctx.strokeStyle=color; ctx.lineWidth=2; ctx.stroke();
  ctx.lineTo(width,height); ctx.lineTo(0,height); ctx.closePath();
  ctx.fillStyle=color; ctx.globalAlpha=.16; ctx.fill(); ctx.globalAlpha=1;
}

function waterfallHistory() {
  const buffer = document.createElement("canvas");
  buffer.width=BANDS; buffer.height=ROWS;
  const pen=buffer.getContext("2d"), row=pen.createImageData(BANDS,1);
  let lastSlot=null;
  function update(levels, songTime) {
    const slot=Math.floor(songTime/STEP);
    if (slot===lastSlot) return;
    const distance=slot-lastSlot;
    if (lastSlot===null || distance<0 || distance>10) pen.clearRect(0,0,BANDS,ROWS);
    else {
      pen.drawImage(buffer,0,0,BANDS,ROWS-distance,0,distance,BANDS,ROWS-distance);
      // Extend the newest measured row between adjacent display updates.
      if (distance>1) pen.drawImage(buffer,0,distance,BANDS,1,0,0,BANDS,distance);
    }
    lastSlot=slot;
    for (let i=0; i<BANDS; i++) {
      const color=3*Math.round(levels[i]*255);
      const pixel=4*i;
      row.data[pixel]=palette[color]; row.data[pixel+1]=palette[color+1];
      row.data[pixel+2]=palette[color+2]; row.data[pixel+3]=255;
    }
    pen.putImageData(row,0,0);
  }
  return {buffer,update};
}

function stereoTrace(ctx, width, height, left, right, color) {
  ctx.clearRect(0,0,width,height);
  const cx=width/2, cy=height/2, radius=Math.min(width,height)*.46;
  ctx.beginPath(); ctx.moveTo(cx-radius,cy); ctx.lineTo(cx+radius,cy);
  ctx.moveTo(cx,cy-radius); ctx.lineTo(cx,cy+radius);
  ctx.moveTo(cx,cy-radius); ctx.lineTo(cx+radius,cy); ctx.lineTo(cx,cy+radius);
  ctx.lineTo(cx-radius,cy); ctx.closePath();
  ctx.strokeStyle=color; ctx.globalAlpha=.22; ctx.lineWidth=1; ctx.stroke(); ctx.globalAlpha=1;
  ctx.fillStyle=color; ctx.font=Math.max(12,Math.round(height*.042))+"px sans-serif";
  ctx.textAlign="center"; ctx.fillText("L",cx-radius*.55,cy-radius*.55); ctx.fillText("R",cx+radius*.55,cy-radius*.55);
  let lr=0, ll=0, rr=0;
  ctx.beginPath();
  for (let i=0; i<left.length; i++) {
    const l=left[i], r=right[i];
    lr+=l*r; ll+=l*l; rr+=r*r;
    const x=cx+clamp((r-l)/2,-1,1)*radius, y=cy-clamp((l+r)/2,-1,1)*radius;
    if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  }
  ctx.strokeStyle=color; ctx.lineWidth=1.6; ctx.stroke();
  return Math.sqrt(ll*rr)>1e-8 ? clamp(lr/Math.sqrt(ll*rr),-1,1).toFixed(2) : "—";
}

export function monitorTools(React) {
  const {useEffect,useRef,useState}=React;
  function MasterMonitor({mode,t,frame,playing}) {
    const canvas=useRef(null), output=useRef(null);
    const [sampled,setSampled]=useState(false);
    useEffect(()=>{
      if (!playing) return;
      const surface=canvas.current, ctx=surface.getContext("2d");
      const color=getComputedStyle(surface).color;
      const stereo=mode==="stereo";
      const left=stereo ? new Float32Array(1024) : null;
      const right=stereo ? new Float32Array(1024) : null;
      const history=mode==="waterfall" ? waterfallHistory() : null;
      let reader, metersUsed, previousSettings, shown=false, inView=false;
      let lastDraw=-Infinity, nextLabel=0;
      const visibility=new IntersectionObserver(entries=>{inView=entries.at(-1).isIntersecting;});
      visibility.observe(surface);
      const resize=new ResizeObserver(([entry])=>{
        const {width,height}=entry.contentRect, scale=Math.min(devicePixelRatio||1,2);
        surface.width=Math.max(1,Math.min(1600,Math.round(width*scale)));
        surface.height=Math.max(1,Math.min(820,Math.round(height*scale)));
      });
      resize.observe(surface);
      function restoreMeters() {
        if (!previousSettings) return;
        metersUsed.forEach((node,i)=>{
          node.fftSize=previousSettings[i][0];
          node.smoothingTimeConstant=previousSettings[i][1];
        });
        previousSettings=null;
      }
      function paint(meters,sampleRate,seconds) {
        const now=performance.now();
        if (!inView || document.hidden || now-lastDraw<STEP*1000-1 || meters.length!==2) return;
        lastDraw=now;
        let label;
        if (stereo) {
          meters[0].getFloatTimeDomainData(left); meters[1].getFloatTimeDomainData(right);
          label=stereoTrace(ctx,surface.width,surface.height,left,right,color);
        } else {
          if (meters!==metersUsed) {
            restoreMeters();
            metersUsed=meters;
            previousSettings=meters.map(node=>[node.fftSize,node.smoothingTimeConstant]);
            for (const node of meters) {node.fftSize=FFT; node.smoothingTimeConstant=.35;}
            reader=frequencyReader(sampleRate);
          }
          label=reader.read(meters);
          if (history) {
            history.update(reader.levels,seconds);
            ctx.clearRect(0,0,surface.width,surface.height);
            ctx.drawImage(history.buffer,0,0,surface.width,surface.height);
          } else drawSpectrum(ctx,surface.width,surface.height,reader.levels,color);
        }
        if (!shown) {shown=true;setSampled(true);}
        if (now>=nextLabel) {
          output.current.textContent=label;
          nextLabel=now+180;
        }
      }
      frame.current=paint;
      return ()=>{
        if(frame.current===paint) frame.current=null;
        restoreMeters(); resize.disconnect(); visibility.disconnect();
      };
    },[mode,playing,frame]);
    const stereo=mode==="stereo", waterfall=mode==="waterfall";
    const yTicks=waterfall ? ["0 s","−4 s","−8 s"] : ["0","−30","−60","−90"];
    return <figure className="mt-monitor" data-mode={mode} aria-label={t[mode]}>
      <figcaption><strong>{t[mode]} <span>· {t.master}</span></strong>
        <span className="mt-monitor-readout">{stereo?t.correlation:t.peakFrequency} <output ref={output} aria-live="off">—</output></span>
      </figcaption>
      <div className="mt-chart">
        {!stereo&&<div className="mt-axis-y" aria-hidden="true">{yTicks.map(v=><span key={v}>{v}</span>)}</div>}
        <div className="mt-plot">
          {!stereo&&HZ.slice(1,-1).map(hz=><i key={hz} style={{left:100*fraction(hz)+"%"}}/>)}
          <canvas ref={canvas} role="img" aria-label={t[mode]+" · "+t.master}/>
          {!sampled&&!playing&&<span className="mt-monitor-prompt">{t.monitorStart}</span>}
          {sampled&&!playing&&<span className="mt-monitor-paused">{t.frozen}</span>}
        </div>
        {!stereo&&<div className="mt-axis-x" aria-hidden="true">{HZ.map((hz,i)=>
          <span key={hz} style={{left:100*fraction(hz)+"%"}}>{frequencyLabels[i]}</span>)}</div>}
      </div>
      {waterfall&&<div className="mt-heat-scale" aria-label="dBFS"><span>−90 dBFS</span><i/><span>0 dBFS</span></div>}
      {mode==="spectrum"&&<div className="mt-db-unit">dBFS</div>}
    </figure>;
  }
  return MasterMonitor;
}
