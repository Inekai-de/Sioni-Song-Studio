import {musicStudio} from "./multitrack/workspace.jsx";
import {audioFinishTools} from "./audio-finish.jsx";
import {directionFields} from "../studio/frontend/musical-direction.ts";
import {useDraftStorage} from "./draft-storage.js";
import {foregroundTimes,prepareLyrics} from "./lyric-preparation.js";
import {timedLyrics,stampControl} from "./timed-lyrics.jsx";
export {parseLyricText,alignMarkedLines} from "./lyric-timeline.js";
import {settingsWorkspace} from "./settings-workspace.jsx";
import {playbackPreferences} from "./playback-preferences.jsx";
import {trainingTools} from "./training.jsx";
import {captionButton} from "../studio/frontend/sioni/window-caption.jsx";
import {modelLibraryTools} from "./model-library.jsx";
import {libraryDisplay,transportButtons,bindTransport} from "./library-display.jsx";
export {trackTime,folderWord,idleTitle} from "./library-display.jsx";
import {durationTools} from "./duration.jsx";
export {exportWithCovers} from "./mp3-cover.js";
import {stableTools} from "./stable-creator.jsx";
import {analysisTools} from "./analysis-source.jsx";
export {provenance,fileSource,generateWithSource,inspectFile,shareAnalysis,takeAnalysis,analysisDraft,preferredMode} from "./analysis-source.jsx";
import {productionTools} from "./production-tools.jsx";
import {LIBRARY_PAGE_SIZE as PAGE_SIZE,pagingHooks} from "./library-pages.js";
import {autoplayTools,getAutoplay,setAutoplay,subscribeAutoplay} from "./autoplay.jsx";
import {recordTools} from "./record-art.jsx";
import {songTitle} from "./song-text.js";
export {songTitle,songLyrics,saveLyricsText} from "./song-text.js";
import {voiceTools} from "./voices.jsx";
import {generatorTools} from "./generator-work.jsx";
import {songTools} from "./song-work.jsx";
export {alignInWorker} from "./lyric-session.jsx";
import {lyricSession} from "./lyric-session.jsx";
import {workHooks} from "./workbench.js";
import {productionWords} from "./production-labels.js";
import {recoverTimes} from "./run-times.js";
export {captureProgress,captureQueue} from "./run-times.js";
import { ALL, NEW, UNASSIGNED, assignCategory, getSnapshot, removeCategory, retryStore, saveCategory, startStore, subscribe } from "./category-store.js";
import {forgetSong, importedTimings, pendingRestore} from "./category-store.js";
import {wordsFor} from "./studio-labels.js";
import {libraryTools} from "./library-tools.jsx";
import {auditionComponent} from "./audition.jsx";
import {backupDialog} from "./backup-dialog.jsx";
import {recoverRestore} from "./backup.js";
import { labels } from "./category-labels.js";

const emptySongs = [];

let finishHandler;
let auditionOwner;
export const mainMayPlay = () => !auditionOwner;

export function onTrackEnded(id) { finishHandler?.(id); }
export function onSongDeleted(id) {
  forgetSong(id).catch(() => {});
}

function ink(color) {
  const rgb = [1,3,5].map(offset => parseInt(color.slice(offset, offset+2), 16) / 255);
  const linear = rgb.map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2] > .179 ? "#000000" : "#ffffff";
}
function paint(color) { return { "--genre-color": color, "--genre-ink": ink(color) }; }
function reason(error, text) {
  if (error?.name === "ConstraintError" || error?.message === "duplicate") return text.duplicate;
  if (error?.message === "name" || error?.message === "color") return text.invalid;
  if (error?.message === "missing") return text.missing;
  return text.storage;
}

export async function lyricTimes(song, signal, backend) {
  signal.throwIfAborted();
  const record = await importedTimings(song.id).catch(()=>null);
  signal.throwIfAborted();
  const matches = record && record.file === song.file && record.finished_at === song.finished_at && record.lyrics === song.lyrics;
  return foregroundTimes(backend,song,signal,()=>matches?JSON.parse(record.segments):backend.lyricTimes(song.id,signal));
}
export function create(React, Dialog, backend, Slider) {
  const useWork=workHooks(React);
  const generators=generatorTools(React,Dialog,backend,useWork);
  const work=songTools(React,useWork);
  const Sync=lyricSession(React,Dialog,backend);
  const {Check,Bar,Lists} = libraryTools(React, Dialog);
  const {FinishButton,Finish}=audioFinishTools(React,Dialog,backend);
  const Audition = auditionComponent(React, Dialog, backend);
  const Backup = backupDialog(React, Dialog, backend);
  const { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } = React;

  function Glyph({ type }) {
    const paths = {
      edit: <><path d="m3 3 8 .1 9 9a2 2 0 0 1 0 2.8l-5.1 5.1a2 2 0 0 1-2.8 0l-9-9Z"/><circle cx="7.5" cy="7.5" r="1.2"/></>,
      play: <path d="m7 4 13 8-13 8z"/>,
      pause: <><path d="M8 5v14"/><path d="M16 5v14"/></>,
      plus: <path d="M12 5v14M5 12h14"/>,
      down: <path d="m6 9 6 6 6-6"/>
    };
    return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
  }

  const art=recordTools(React);
  const production=productionTools(React,Dialog,backend,art.Artwork);
  const usePrepareLyrics=prepareLyrics(React,backend);
  const useSongPage=pagingHooks(React,backend);
  function useLibrary(songs, locale, player, inspect, scope, refreshLibrary, dataDir, inspectedId) {
    const autoplay=useSyncExternalStore(subscribeAutoplay,getAutoplay);
    const data = useSyncExternalStore(subscribe, getSnapshot);
    const [filter, setFilter] = useState(ALL);
    const [editor, setEditor] = useState(null);
    const [failure, setFailure] = useState("");
    const [, redraw] = useReducer(value => value + 1, 0);
    const queue = useRef(null);
    const view = useRef(null);
    const text = labels[locale] || labels.en;
    const words = wordsFor(locale);
    const [listId,setListId] = useState("");
    const [selecting,setSelecting] = useState(false);
    const [chosen,setChosen] = useState(()=>new Set());
    const [panel,setPanel] = useState(null);
    const owner = useRef(Symbol("audition"));
    function openPanel(next) {
      if(next?.kind==="compare" || next?.kind==="sync" || next?.kind==="finish") auditionOwner=owner.current;
      else if(auditionOwner===owner.current) auditionOwner=undefined;
      setPanel(next);
    }
    useEffect(()=>()=>{if(auditionOwner===owner.current)auditionOwner=undefined;},[]);
    const [catalog,setCatalog] = useState(emptySongs);
    const [limit,setLimit] = useState(PAGE_SIZE);
    const refreshRef = useRef(refreshLibrary);
    refreshRef.current=refreshLibrary;
    production.useAutomatic();
    usePrepareLyrics();
    production.useChanges(()=>refreshRef.current(),songs);
    useEffect(()=>{const refresh=()=>refreshRef.current();window.addEventListener("focus",refresh);return ()=>window.removeEventListener("focus",refresh);},[]);
    useEffect(() => {
      let mounted=true;
      recoverTimes(backend);
      startStore().then(()=>pendingRestore()).then(async record=>{
        if(record && await recoverRestore(backend) && mounted)refreshRef.current();
      }).catch(()=>{if(mounted)setFailure(words.pendingConflict);});
      return ()=>{mounted=false;};
    }, []);
    const playlists=useMemo(()=>[...data.playlists].sort((a,b)=>a.name.localeCompare(b.name,locale)),[data.playlists,locale]);
    const playlist=playlists.find(row=>row.id===listId);
    useEffect(()=>{if(data.ready && listId && !playlist)setListId("");},[data.ready,listId,playlist]);
    useEffect(()=>{
      if(panel?.kind!=="lists")return;
      let mounted=true;
      backend.songs({}).then(rows=>{if(mounted)setCatalog(rows);}).catch(()=>{if(mounted)setFailure(words.saveError);});
      return ()=>{mounted=false;};
    },[panel?.kind]);
    const bySongRecord=useMemo(()=>new Map([...catalog,...(songs || emptySongs)].map(song=>[song.id,song])),[catalog,songs]);
    const ordered = useMemo(() => {
      const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
      return [...data.categories].sort((a,b) => collator.compare(a.name, b.name));
    }, [data.categories, locale]);
    const byId = useMemo(() => new Map(ordered.map(category => [category.id, category])), [ordered]);
    const selected = filter === UNASSIGNED || byId.has(filter) ? filter : ALL;
    useEffect(() => { if (filter !== selected) setFilter(selected); }, [filter, selected]);
    const candidates = useMemo(()=>{
      const source=songs || emptySongs;
      if(!playlist)return source;
      const index=new Map(source.map(song=>[song.id,song]));
      return playlist.songIds.map(id=>index.get(id)).filter(Boolean);
    },[songs,playlist]);
    const counts=useMemo(()=>{
      const totals=new Map();
      for(const song of candidates){const id=data.bySong.get(song.id)||UNASSIGNED;totals.set(id,(totals.get(id)||0)+1);}
      return totals;
    },[candidates,data.bySong]);
    const visible=useMemo(()=>selected ? candidates.filter(song=>(data.bySong.get(song.id)||UNASSIGNED)===selected) : candidates,[candidates,selected,data.bySong]);
    const chosenIds=useMemo(()=>chosen.size ? visible.filter(song=>chosen.has(song.id)).map(song=>song.id) : emptySongs,[visible,chosen]);
    function toggleSelecting(){setSelecting(v=>!v);setChosen(new Set());}
    function toggleId(id){setChosen(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});}
    function checkAll(){setChosen(chosenIds.length===visible.length ? new Set() : new Set(visible.map(s=>s.id)));}
    function startComparison(){if(chosenIds.length!==2)return;queue.current=null;player.engine?.current?.pause();openPanel({kind:"compare",ids:chosenIds.slice()});}
    function openSync(item){
      const start=player.song?.id===item.song.id ? Math.max(0,player.clock.read(item.song.id)) : 0;
      queue.current=null;player.engine?.current?.pause();openPanel({kind:"sync",...item,initialTime:start});
    }
    const firstRows=useMemo(()=>visible.slice(0,limit),[visible,limit]);
    const details=useSongPage(visible,firstRows,inspectedId,setFailure);
    const paintedRows=details.rows;
    const playable = useMemo(() => visible.filter(song => song.status === "done" && !song.audio_missing), [visible]);
    const playableById = useMemo(() => new Map(playable.map(song => [song.id, song])), [playable]);
    const identity = JSON.stringify([selected, listId, ...scope]);
    useLayoutEffect(() => {
      queue.current = null;setChosen(old => old.size ? new Set() : old);setLimit(PAGE_SIZE);
      document.getElementById("library")?.scrollTo({ top: 0, behavior: "instant" });
    }, [identity]);
    useLayoutEffect(() => {
      view.current = { player, inspect, playableById, identity, playable };
    });
    useEffect(() => {
      function finish(id) {
        const batch = queue.current;
        const latest = view.current;
        if(!getAutoplay()||!latest)return;
        if(!batch||batch.current!==id||batch.identity!==latest.identity){
          const at=latest.playable.findIndex(row=>row.id===id);
          if(at<0)return;
          queue.current={current:id,identity:latest.identity,ids:latest.playable.map(row=>row.id),index:at+1};
          return finish(id);
        }
        while (batch.index < batch.ids.length) {
          const next = latest.playableById.get(batch.ids[batch.index++]);
          if (!next) continue;
          batch.current = next.id;
          latest.inspect(next.id);
          latest.player.play(next);
          redraw();
          return;
        }
        queue.current = null;
        redraw();
      }
      finishHandler = finish;
      return () => { if (finishHandler === finish) finishHandler = undefined; };
    }, []);

    function startAt(song) {
      const index = playable.findIndex(item => item.id === song.id);
      if (index < 0) return;
      queue.current = { current: song.id, identity, ids: playable.map(item => item.id), index: index + 1 };
      redraw();
    }
    useLayoutEffect(()=>{if(!autoplay){queue.current=null;redraw();}},[autoplay]);
    function playRow(song) {
      if (getAutoplay()) {
        if (queue.current?.current !== song.id || queue.current?.identity !== identity) startAt(song);
      } else {
        queue.current = null;
      }
      inspect(song.id);
      player.play(song);
    }
    const playRef=useRef(playRow);playRef.current=playRow;
    useLayoutEffect(()=>{
      const at=playable.findIndex(row=>row.id===player.song?.id);
      bindTransport(at>0,at>=0 && at+1<playable.length,direction=>{
        const next=at>=0 && playable[at+direction];if(next)playRef.current(next);
      });
    },[playable,player.song?.id]);
    useEffect(()=>()=>bindTransport(false,false,null),[]);
    const active = !!queue.current && queue.current.identity === identity && queue.current.current === player.song?.id;
    function playSelection() {
      if (!playable.length) return;
      if (active && player.song) {
        player.play(player.song);
        return;
      }
      setAutoplay(true);
      const first = playable[0];
      startAt(first);
      inspect(first.id);
      if (player.song?.id !== first.id || !player.playing) player.play(first);
    }
    return {
      text, words, candidates, counts, selecting, chosen, chosenIds, checkAll, toggleSelecting, toggleId, startComparison,
      openFinish(song){queue.current=null;player.engine?.current?.pause();openPanel({kind:"finish",song});},
      playlists, playlist, setListId, panel, openPanel, markers:data.markers, bySongRecord, title:songTitle, refreshLibrary, dataDir,
      production:productionWords(locale),locale,paintedRows,detail:details.get,openSync,showMore:()=>setLimit(n=>Math.min(n+PAGE_SIZE,visible.length)), ready: data.ready, ordered, byId, bySong: data.bySong, selected, visible, playable,
      clearCollection:()=>{setFilter(ALL);setListId("");}, setFilter, editor, setEditor, playRow, playSelection, active, playing: player.playing,
      error: failure || (data.error ? text.storage : ""), setFailure
    };
  }

  function Badge({ library, song, title }) {
    const { text, ordered, byId, bySong } = library;
    const [hovered, hover] = useState(false);
    const [focused, focus] = useState(false);
    const [saving, setSaving] = useState(false);
    const category = byId.get(bySong.get(song.id));
    const input = useRef(null);
    const expanded = hovered || focused;
    const fullTitle = title || song.title || song.caption || "";
    async function choose(event) {
      const element = event.currentTarget;
      const picked = element.value;
      if (picked === NEW) {
        element.value = category?.id || "";
        library.setEditor({ id: null, songId: song.id, title: fullTitle });
        return;
      }
      const restore = document.activeElement === element;
      setSaving(true);
      try {
        await assignCategory(song.id, picked);
        library.setFailure("");
      } catch (error) {
        library.setFailure(reason(error, text));
      } finally {
        setSaving(false);
        requestAnimationFrame(() => {
          if (restore && !element.isConnected && document.activeElement === document.body)
            document.getElementById("music-category-filter")?.focus({ preventScroll: true });
        });
      }
    }
    return <span className={"genre-badge" + (category ? " genre-assigned" : " genre-empty")}
      style={category ? paint(category.color) : undefined} data-category={category?.id || ""}
      title={(category ? category.name + " · " : "") + text.assign}
      onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)}>
      {category ? <><span className="genre-name" aria-hidden="true">{category.name}</span><Glyph type="down"/></>
        : <><Glyph type="plus"/><span className="genre-name" aria-hidden="true">{text.genre}</span></>}
      <select ref={input} className="genre-quick-select" value={category?.id || ""}
        aria-label={text.assign + " · " + fullTitle} disabled={!library.ready || saving}
        onFocus={() => focus(true)} onBlur={() => focus(false)} onPointerDown={() => focus(true)} onChange={choose}>
        <option value="">{text.none}</option>
        {(expanded ? ordered : category ? [category] : []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        {expanded && <option value={NEW}>{"+ " + text.create + " …"}</option>}
      </select>
    </span>;
  }

  function Search({label, value, commit}) {
    const [draft,setDraft] = useState(value);
    const timer = useRef(null);
    useEffect(() => () => clearTimeout(timer.current), []);
    function change(event) {
      const next = event.target.value;
      setDraft(next);
      clearTimeout(timer.current);
      if (!next) commit("");
      else timer.current = setTimeout(() => commit(next), 150);
    }
    return <input id="search" type="search" aria-label={label} placeholder={label} value={draft} onChange={change}/>;
  }

  function CategoryManage({library}) {
    const {text,ready,selected}=library;
    return (
      <button type="button" className="sek mini genre-manage" aria-label={text.manage} title={text.manage}
        disabled={!ready} onClick={() => library.setEditor({ id: library.byId.has(selected) ? selected : null })}>
        <Glyph type="edit"/>
      </button>
    );
  }
  function Toolbar({ library,favorite }) {
    const { text, selected, ready, ordered, active, playing } = library;
    const playLabel = active ? (playing ? text.pause : text.continue) : text.play;
    return <div className="genre-tools">
      <select id="music-category-filter" aria-label={text.genre} title={text.genre} disabled={!ready} value={selected}
        onChange={event => library.setFilter(event.target.value)}>
        <option value={ALL}>{text.all} ({library.candidates.length})</option>
        {ordered.map(item => <option key={item.id} value={item.id}>{item.name} ({library.counts.get(item.id) || 0})</option>)}
        <option value={UNASSIGNED}>{text.none} ({library.counts.get(UNASSIGNED) || 0})</option>
      </select>
      {favorite}
      <button type="button" className="sek genre-play" aria-label={playLabel} title={playLabel}
        disabled={!library.playable.length} onClick={library.playSelection}>
        <Glyph type={active && playing ? "pause" : "play"}/><span>{playLabel}</span>
      </button>
    </div>;
  }

  function Manager({ library, initial }) {
    const { text } = library;
    const current = library.byId.get(initial.id);
    const [id, setId] = useState(initial.id || "");
    const [name, setName] = useState(current?.name || "");
    const [color, setColor] = useState(current?.color || "#53ae7a");
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [error, setError] = useState("");
    const close = () => library.setEditor(null);
    function choose(next) {
      const cat = library.byId.get(next);
      setId(next); setName(cat?.name || ""); setColor(cat?.color || "#53ae7a"); setError(""); setConfirm(false);
    }
    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      try {
        await saveCategory(id, name, color, initial.songId);
        library.setFailure(""); close();
      } catch (cause) { setError(reason(cause, text)); }
      finally { setBusy(false); }
    }
    async function drop() {
      if (busy || !id) return;
      if (!confirm) { setConfirm(true); return; }
      setBusy(true);
      try { await removeCategory(id); library.setFailure(""); close(); }
      catch (cause) { setError(reason(cause, text)); }
      finally { setBusy(false); }
    }
    return <Dialog open title={initial.songId ? text.create : text.manage} busy={busy} onClose={close} className="studio-action-dialog genre-manager">
      <h2>{initial.songId ? text.create : text.manage}</h2>
      {initial.songId ? <p className="genre-song-context">{initial.title}</p> :
        <label className="field"><span>{text.genre}</span><select value={id} disabled={busy} onChange={e => choose(e.target.value)}>
          <option value="">＋ {text.create}</option>
          {library.ordered.map(cat => <option value={cat.id} key={cat.id}>{cat.name}</option>)}
        </select></label>}
      <form onSubmit={submit}>
        <div className="genre-edit-fields">
          <label className="field"><span>{text.name}</span><input autoFocus maxLength={60} value={name} required disabled={busy || confirm}
            onChange={e => {setName(e.target.value); setError("");}}/></label>
          <label className="field genre-color-input"><span>{text.color}</span><input type="color" value={color} disabled={busy || confirm}
            onChange={e => setColor(e.target.value)}/></label>
        </div>
        <div className="genre-preview"><span className="genre-badge genre-assigned" style={paint(color)}>{name.trim() || text.create}</span></div>
        {error && <p role="alert" className="setup-error">{error}</p>}
        {confirm && <p className="genre-confirm" role="status">{text.hint}</p>}
        <div className="genre-dialog-actions">
          {id && !initial.songId && <button type="button" className="sek genre-delete" disabled={busy} onClick={drop}>{confirm ? text.remove : text.drop}</button>}
          {confirm ? <button type="button" className="sek" disabled={busy} onClick={()=>setConfirm(false)}>{text.keep}</button> :
            <><button type="button" className="sek" disabled={busy} onClick={close}>{text.close}</button>
              <button type="submit" className="aktion" disabled={busy || !name.trim()}>{text.save}</button></>}
        </div>
      </form>
    </Dialog>;
  }

  function Feedback({ library }) {
    if (!library.error) return null;
    return <div className="genre-error" role="alert">{library.error} <button className="sek" type="button"
      onClick={() => { library.setFailure(""); retryStore(); }}>{library.text.retry}</button></div>;
  }
  function Panel({library}) {
    const item=library.panel;
    const close=()=>library.openPanel(null);
    if(!item)return null;
    if(item.kind==="finish")return <Finish key={item.song.id} song={item.song} library={library} close={close}/>;
    if(item.kind==="sync")return <Sync {...item} t={library.production} close={close}/>;
    if(item.kind==="compare")return <Audition library={library} ids={item.ids} close={close}/>;
    if(item.kind==="backup")return <Backup library={library} close={close}/>;
    return <Lists library={library} initial={item} close={close}/>;
  }
  function More({library}) {
    const marker=useRef(null);
    const loadRef=useRef(library.showMore);
    loadRef.current=library.showMore;
    const count=library.paintedRows.length, more=count<library.visible.length;
    useEffect(()=>{
      const target=marker.current, root=target?.closest("#library");
      if(!more||!target||!root||!window.IntersectionObserver)return;
      let active=true;
      const observer=new IntersectionObserver(entries=>{
        if(active&&entries.some(entry=>entry.isIntersecting)){
          active=false;observer.disconnect();loadRef.current();
        }
      },{root,rootMargin:"0px 0px 36px 0px"});
      observer.observe(target);
      return ()=>{active=false;observer.disconnect();};
    },[count,more]);
    if(!more)return null;
    return <button ref={marker} className="sek studio-more" onClick={()=>loadRef.current()}>{library.words.more} ({Math.min(PAGE_SIZE,library.visible.length-count)})</button>;
  }
  function PlayerGenre({songId}) {
    const data=useSyncExternalStore(subscribe,getSnapshot);
    const id=data.bySong.get(songId);
    const category=id && data.categories.find(row=>row.id===id);
    return category ? <span className="now-genre genre-assigned" style={paint(category.color)} title={category.name}>{category.name}</span> : null;
  }
  function PlayerArtwork({song,custom}){
    const catalog=useSyncExternalStore(subscribe,getSnapshot);
    const library=useMemo(()=>({bySong:catalog.bySong,byId:new Map(catalog.categories.map(c=>[c.id,c]))}),[catalog]);
    // Autoplay can reach a track before its page was opened. The index omits artwork metadata.
    const current=useMemo(()=>[song],[song]);
    const page=useSongPage(current,current,song.id,()=>{});
    return <span className="now-cover"><art.Artwork song={page.rows[0]} custom={custom} library={library} mini/></span>;
  }
  const prefs=playbackPreferences(React);
  const TimedLyrics=timedLyrics(React,work.useManual,prefs.lyricsFollow);
  return {...musicStudio(React,Dialog,backend),SettingsWorkspace:settingsWorkspace(React,backend,prefs,production),CaptionButton:captionButton(React),...trainingTools(React,backend),FinishButton,DirectionFields:directionFields(React),useDraftStorage:(key,draft)=>useDraftStorage(React,key,draft),PlayerArtwork,PlayerGenre,TimedLyrics,StampControl:stampControl(React),...prefs,...modelLibraryTools(React,backend,Dialog),...libraryDisplay(React),...transportButtons(React), ...durationTools(React,Slider), ...stableTools(React,backend,Slider,Dialog), ...analysisTools(React,backend), ...production, ...autoplayTools(React), ...art, ...voiceTools(React,Dialog,backend), useLibrary, Badge, Toolbar, CategoryManage, Search, Manager, Feedback, Bar, Check, More, Panel, words:productionWords, ...generators, ...work };
}
