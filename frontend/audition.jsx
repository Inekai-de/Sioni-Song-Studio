import {setMarker} from "./category-store.js";

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
export function clock(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// Short blocks allow new cue points to be measured without decoding a second time.
async function measure(blob, cancelled) {
  const context = new OfflineAudioContext(1, 1, 12000);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  const block = Math.round(buffer.sampleRate / 10);
  const all = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
  const energies = [];
  for (let start = 0; start < buffer.length; start += block) {
    if (cancelled()) throw new DOMException("", "AbortError");
    const end = Math.min(buffer.length, start + block);
    let total = 0;
    for (const channel of all) {
      for (let i = start; i < end; i++) total += channel[i] * channel[i];
    }
    energies.push(total / ((end - start) * all.length));
    if (energies.length % 450 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return energies;
}
function energyAt(blocks, cue) {
  const start = Math.min(Math.floor(cue * 10), Math.max(0, blocks.length - 10));
  const audible = blocks.slice(start, start + 200).filter(power => power > 1e-7);
  if (!audible.length) return null;
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const average = mean(audible);
  return mean(audible.filter(power => power >= average * .1));
}
export function auditionComponent(React, Dialog, backend) {
  return function Audition({library, ids, close}) {
    const {useEffect, useRef, useState} = React;
    const t = library.words;
    const songs = ids.map(id => library.bySongRecord.get(id));
    const saved = ids.map(id => library.markers.get(id) || 0);
    const initial = useRef(saved);
    const tracks = useRef([]);
    const side = useRef(0);
    const token = useRef(0);
    const [selected, setSelected] = useState(0);
    const [ready, setReady] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [lengths, setLengths] = useState([0,0]);
    const [match, setMatch] = useState(false);
    const [energies, setEnergies] = useState(null);
    const [error, setError] = useState("");
    const [analysisError, setAnalysisError] = useState(false);
    const [markBusy, setMarkBusy] = useState(false);
    const [draft, setDraft] = useState(null);
    useEffect(() => {
      let gone = false;
      const media = [];
      setReady(false);
      async function load() {
        for (let index = 0; index < ids.length; index++) {
          const bytes = await backend.songAudio(ids[index]);
          if (gone) return;
          const blob = new Blob([bytes], {type: songs[index]?.file?.toLowerCase().endsWith(".wav") ? "audio/wav" : ""});
          const url = URL.createObjectURL(blob);
          const audio = new Audio();
          const track = {audio, url, blob}; media.push(track);
          audio.preload = "auto";
          const loaded = new Promise((resolve, reject) => {
            audio.onloadedmetadata = resolve;
            audio.onerror = () => reject(new Error(t.audioError));
            track.cancel = () => reject(new DOMException("", "AbortError"));
          });
          audio.ontimeupdate = () => { if (!gone && side.current === index) setPosition(audio.currentTime); };
          audio.onplaying = () => { if (!gone && side.current === index) setPlaying(true); };
          audio.onpause = audio.onended = () => { if (!gone && side.current === index) setPlaying(false); };
          audio.src = url; await loaded;
          if (gone) return;
          if (!Number.isFinite(audio.duration) || audio.duration <= 0) throw new Error(t.audioError);
          audio.currentTime = clamp(initial.current[index], 0, audio.duration);
        }
        tracks.current = media;
        setLengths(media.map(track => track.audio.duration));
        setPosition(media[0].audio.currentTime);
        setReady(true);
      }
      load().catch(cause => { if (!gone) setError(cause.message || t.audioError); });
      return () => {
        gone = true; token.current++; tracks.current = [];
        for (const {audio, url, cancel} of media) {
          cancel?.(); audio.ontimeupdate = audio.onpause = audio.onplaying = audio.onended = audio.onerror = audio.onloadedmetadata = null;
          audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(url);
        }
      };
    }, [ids[0], ids[1]]);
    useEffect(() => {
      if (!ready || !match || energies) return;
      let gone = false;
      setAnalysisError(false);
      (async () => {
        const result = [];
        for (const {blob} of tracks.current) result.push(await measure(blob, () => gone));
        if (!gone) setEnergies(result);
      })().catch(() => { if (!gone) { setAnalysisError(true); setMatch(false); } });
      return () => { gone = true; };
    }, [ready, match, energies]);
    const powers = energies?.map((blocks, i) => energyAt(blocks, saved[i]));
    const usable = powers?.every(value => Number.isFinite(value) && value > 0);
    const gains = match && usable ? powers.map(value => Math.min(1, Math.sqrt(Math.min(...powers) / value))) : [1,1];
    useEffect(() => { tracks.current.forEach(({audio}, i) => { audio.volume = gains[i]; }); }, [ready, gains[0], gains[1]]);
    async function play(index) {
      const entry = tracks.current[index]; if (!entry) return;
      const turn = ++token.current;
      try {
        if (entry.audio.ended) entry.audio.currentTime = clamp(saved[index], 0, entry.audio.duration);
        await entry.audio.play();
        if (side.current !== index) entry.audio.pause();
      } catch (cause) { if (turn === token.current && cause.name !== "AbortError") setError(t.audioError); }
    }
    function switchTo(index) {
      if (!ready || side.current === index) return;
      const before = side.current, previous = tracks.current[before].audio;
      const wasPlaying = !previous.paused && !previous.ended;
      const next = tracks.current[index].audio;
      const time = clamp(saved[index] + previous.currentTime - saved[before], 0, next.duration);
      token.current++; side.current = index;
      previous.pause(); next.currentTime = time;
      setSelected(index); setDraft(null); setPosition(time); setPlaying(false);
      if (wasPlaying && time < next.duration) play(index);
    }
    function toggle() {
      if (!ready) return;
      const audio = tracks.current[side.current].audio;
      if (audio.paused) play(side.current); else { token.current++; audio.pause(); }
    }
    useEffect(() => {
      function key(event) {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
        if (event.key.toLowerCase() === "a" || event.key.toLowerCase() === "b") {
          event.preventDefault(); switchTo(event.key.toLowerCase() === "a" ? 0 : 1);
        }
      }
      window.addEventListener("keydown", key);
      return () => window.removeEventListener("keydown", key);
    });
    function seek(value) {
      const audio = tracks.current[side.current]?.audio;
      if (audio) { audio.currentTime = clamp(value, 0, audio.duration); setPosition(audio.currentTime); }
    }
    async function mark(value) {
      if (!Number.isFinite(value) || value < 0 || value > lengths[selected]) return;
      setMarkBusy(true);
      try { await setMarker(ids[selected], value); setDraft(null); setError(""); }
      catch { setError(t.saveError); } finally { setMarkBusy(false); }
    }
    return <Dialog open title={t.compare} onClose={close} className="studio-action-dialog studio-compare">
      <h2>{t.compare}</h2>
      <div className="audition-sides">{songs.map((song, i) => <button key={ids[i]} className="sek"
        aria-pressed={selected === i} disabled={!ready} onClick={()=>switchTo(i)}>
        <b>{i === 0 ? "A" : "B"}</b><span>{library.title(song)}</span><small>{t.cue} {clock(saved[i])}</small>
      </button>)}</div>
      {ready ? <>
        <label className="audition-position">{t.position} <output>{clock(position)} / {clock(lengths[selected])}</output>
          <input type="range" min="0" max={lengths[selected]} step=".05" value={position} onChange={e=>seek(Number(e.target.value))}/></label>
        <div className="studio-actions"><button className="aktion" onClick={toggle}>{playing ? library.text.pause : t.play}</button>
        <button className="sek" disabled={markBusy} onClick={()=>mark(tracks.current[selected].audio.currentTime)}>{t.markHere}</button>
        <button className="sek" onClick={()=>seek(saved[selected])}>{t.gotoCue}</button></div>
        <form className="audition-cue" onSubmit={e=>{e.preventDefault();mark(Number(draft));}}>
          <label>{t.cueSeconds} <input type="number" min="0" max={lengths[selected]} step="any"
            value={draft ?? Number(saved[selected].toFixed(2))} onChange={e=>setDraft(e.target.value)}/></label>
          <button className="sek" disabled={markBusy || draft === null || draft === ""}>{library.text.save}</button>
        </form>
        <label className="audition-match"><input type="checkbox" checked={match} onChange={e=>setMatch(e.target.checked)}/>{t.match}</label>
        {match && <small role="status">{energies ? (usable ? gains.map((gain,i)=>(i ? "B " : "A ") + (20*Math.log10(gain)).toFixed(1) + " dB").join(" · ") : t.noSignal) : t.measuring}</small>}
        {analysisError && <small role="status">{t.noSignal}</small>}
      </> : !error && <p role="status">{t.loading}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="genre-dialog-actions"><button className="sek" onClick={close}>{library.text.close}</button></div>
    </Dialog>;
  };
}
