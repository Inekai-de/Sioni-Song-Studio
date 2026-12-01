import {saveTemplate, writeWork} from "./category-store.js";
import {engineNames,presetSettings,sections,sung} from "./workbench.js";
import {productionWords} from "./production-labels.js";
import {clock} from "./audition.jsx";
import {voiceWords} from "./voice-labels.js";

let pendingTemplate;
function selectionText(element, text) {
  const field = element.closest("form")?.querySelector('textarea[name="lyrics"]');
  if (!field || field.value !== text) return "";
  return text.slice(field.selectionStart,field.selectionEnd).trim();
}
export function withTestSettings(request, duration, excerpt, label) {
  // Pin the seed for both requests, including when the original form used random.
  const seed = request.seed == null || request.seed < 0 ? crypto.getRandomValues(new Uint32Array(1))[0] >>> 1 : request.seed;
  const full = {...request,seed};
  const test = {...full,lyrics:full.instrumental ? "" : excerpt.trim(),duration,target_seconds:duration,duration_mode:"fixed",variants:1,
    title:[full.title?.trim(),label + " · " + duration + " s"].filter(Boolean).join(" · ")};
  return {full,test};
}
export function generatorTools(React,Dialog,backend,useWork) {
  const {useEffect,useRef,useState} = React;
  function Preview({engine,locale,disabled,build,start}) {
    const t = productionWords(locale), lock = useRef(false);
    const [draft,setDraft] = useState(null), [busy,setBusy] = useState(false), [notice,setNotice] = useState("");
    function open(button) {
      const request = build();
      if (engine !== "ace-step" && !request.prompt?.trim()) {setNotice(t.promptNeeded);return;}
      const lyrics = request.lyrics || "", parts = sections(lyrics);
      const selected = selectionText(button,lyrics);
      setDraft({request,parts,excerpt:selected || parts[0]?.text || "",part:selected ? -1 : parts.length ? 0 : -1,
        duration:Math.max(10,Math.min(30,request.duration))});
      setNotice("");
    }
    async function queue() {
      if (lock.current || disabled) return;
      const {request,duration,excerpt} = draft;
      if (!request.instrumental && !sung(excerpt) && (engine !== "ace-step" || excerpt.trim() || request.lyrics?.trim())) {setNotice(t.textNeeded);return;}
      lock.current = true; setBusy(true); setNotice("");
      try {
        const {full,test} = withTestSettings(request,duration,excerpt,t.preview);
        let reduced = false;
        const result = await start(test,undefined,()=>{reduced=true;});
        if (!result?.ids?.length) return;
        setDraft(null);
        if (reduced) full.inference_steps=30;
        try {
          await writeWork("shortTests",result.ids[0],{songId:result.ids[0],full,seconds:duration});
          setNotice(t.previewQueued);
        } catch {setNotice(t.previewSaveError);}
      } catch (err) {setNotice(err.message || String(err));}
      finally {lock.current=false;setBusy(false);}
    }
    const durations = draft && [...new Set([10,15,20,30,45,draft.duration].filter(v=>v<=draft.request.duration))].sort((a,b)=>a-b);
    return <>
      <button type="button" className="sek work-preview" disabled={disabled||busy} onClick={e=>open(e.currentTarget)}>{t.preview}</button>
      {draft && <Dialog open busy={busy} title={t.preview} onClose={()=>setDraft(null)} className="studio-action-dialog work-dialog">
        <h2>{t.preview}</h2><p>{t.previewHint}</p>
        <label className="field">{t.previewLength}<select aria-label={t.previewLength} value={draft.duration} onChange={e=>setDraft({...draft,duration:+e.target.value})}>
          {durations.map(v=><option key={v} value={v}>{v} s</option>)}</select></label>
        {!draft.request.instrumental && <>
          {draft.parts.length>0 && <label className="field">{t.part}<select aria-label={t.part} value={draft.part} onChange={e=>{const i=+e.target.value;setDraft({...draft,part:i,excerpt:draft.parts[i]?.text ?? draft.excerpt});}}>
            <option value={-1}>{t.ownPart}</option>{draft.parts.map((p,i)=><option key={i} value={i}>{p.label}</option>)}</select></label>}
          <label className="field">{t.excerpt}<textarea rows={7} value={draft.excerpt} onChange={e=>setDraft({...draft,part:-1,excerpt:e.target.value})}/></label>
          {!draft.request.lyrics && engine==="ace-step" && <p>{t.autoLyrics}</p>}
        </>}
        {notice && <p role="alert">{notice}</p>}
        <div className="genre-dialog-actions"><button type="button" className="sek" disabled={busy} onClick={()=>setDraft(null)}>{t.cancel}</button>
          <button type="button" className="aktion" disabled={busy||disabled} onClick={queue}>{t.queuePreview}</button></div>
      </Dialog>}
      {!draft && notice && <span className="small work-note" role="status">{notice}</span>}
    </>;
  }
  function Templates({engine,locale,values,selection,changeEngine,apply,ready=true}) {
    const t=productionWords(locale), [open,setOpen]=useState(false), [id,setId]=useState(""), [name,setName]=useState("");
    const [notice,setNotice]=useState(""), [busy,setBusy]=useState(false), [confirm,setConfirm]=useState(false);
    const templates=useWork("templates",undefined,true), rows=templates?.value || [], current=rows.find(x=>x.id===id);
    const currentRef=useRef(null);
    currentRef.current={apply,t};
    async function load(row) {
      let values={...row.values,...row.carry}, warning="";
      if (row.selection) {
        const catalog=await backend.modelCatalog();
        const names=new Set(catalog.models.map(m=>m.file));
        // Profiles may reference a supported model that has yet to be downloaded.
        if ([row.selection.synthesis,row.selection.language].filter(Boolean).some(key=>!names.has(key))) throw Error(t.missingModel);
      }
      if (values.voice_profile_id) {
        const voices=await backend.songVoices();
        if (!voices.some(v=>v.id===values.voice_profile_id)) {values.voice_profile_id="";warning=t.noVoice;}
      }
      currentRef.current.apply(values,row.selection);
      setNotice(warning);setOpen(false);
    }
    useEffect(()=>{
      if (!ready || pendingTemplate?.engine!==engine) return;
      const row=pendingTemplate;pendingTemplate=undefined;
      load(row).catch(e=>setNotice(e.message || t.ioError));
    },[engine,ready]);
    function choose(key) {setId(key);setName(rows.find(x=>x.id===key)?.name || "");setConfirm(false);setNotice("");}
    async function work(fn) {
      if (busy) return; setBusy(true);setNotice("");
      try {await fn();} catch(e) {setNotice(e.name==="ConstraintError" ? t.duplicate : e.message || t.ioError);}
      finally {setBusy(false);}
    }
    function activate() {
      if (current.engine!==engine) {pendingTemplate={...current,carry:{prompt:values.prompt || "",title:values.title || "",lyrics:values.lyrics || ""}};setOpen(false);changeEngine(current.engine);return;}
      return load(current);
    }
    return <div className="work-template-line"><button type="button" className="sek mini" disabled={!ready} onClick={()=>{setOpen(true);setNotice("");choose(id);}}>{t.templates}</button>
      {!open && notice && <span className="small" role="status">{notice}</span>}
      {open && <Dialog open busy={busy} title={t.templates} onClose={()=>setOpen(false)} className="studio-action-dialog work-dialog">
        <h2>{t.templates}</h2><p>{t.templateHint}</p>
        <label className="field">{t.templates}<select aria-label={t.templates} value={id} onChange={e=>choose(e.target.value)}>
          <option value="">＋ {t.newTemplate}</option>{[...rows].sort((a,b)=>a.name.localeCompare(b.name,locale)).map(r=><option key={r.id} value={r.id}>{r.name} · {engineNames[r.engine]}</option>)}</select></label>
        <label className="field">{t.templateName}<input value={name} maxLength={60} onChange={e=>setName(e.target.value)}/></label>
        {current && <p className="small">{[engineNames[current.engine],current.selection?.synthesis,current.values.style,clock(current.values.duration)].filter(Boolean).join(" · ")}</p>}
        <div className="work-actions">
          <button type="button" className="sek" disabled={!templates || templates.error || busy || !name.trim()} onClick={()=>work(async()=>{
            const key=await saveTemplate(id,name,engine,presetSettings(values),selection);setId(key);setNotice(t.saved);setConfirm(false);
          })}>{id ? t.replaceCurrent : t.saveCurrent}</button>
          {current && <button type="button" className="sek" disabled={busy} onClick={()=>{if(!confirm){setConfirm(true);return;}
            work(async()=>{await writeWork("templates",id,null);choose("");});}}>{confirm ? t.confirmDelete : t.deleteTemplate}</button>}
        </div>
        {(notice || templates?.error) && <p role="status">{notice || t.ioError}</p>}
        <div className="genre-dialog-actions"><button type="button" className="sek" disabled={busy} onClick={()=>setOpen(false)}>{t.close}</button>
          <button type="button" className="aktion" disabled={!current||busy} onClick={()=>work(activate)}>{t.useTemplate}</button></div>
      </Dialog>}</div>;
  }
  function FullVersion({song,locale,admission}) {
    const t=productionWords(locale), record=useWork("shortTests",song.id);
    const [note,setNote]=useState(""),[replacement,setReplacement]=useState(null),lock=useRef(false);
    if (!record?.value || song.status!=="done") return null;
    const full=record.value.full;
    return <div className="work-full">{replacement&&<label className="field">{voiceWords(locale).name}
      <select value={replacement.id} onChange={e=>setReplacement({...replacement,id:e.target.value})}>
        <option value="">{t.auto}</option>{replacement.voices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}<button type="button" className="sek" disabled={admission.busy} title={t.fullHint}
      onClick={async()=>{if(lock.current)return;lock.current=true;setNote("");
        try {
          const request=structuredClone(full);
          if(replacement)request.voice_profile_id=replacement.id;
          if(request.voice_profile_id){
            const voices=await backend.songVoices();
            if(!voices.some(v=>v.id===request.voice_profile_id)){setReplacement({voices,id:""});setNote(t.noVoice);return;}
          }
          const result=await admission.start(request);if(result?.ids?.length)setNote(t.fullQueued);
        }
        catch(e){setNote(e.message||String(e));}finally{lock.current=false;}
      }}>{t.full} · {clock(full.duration)}</button>{note && <span role="status">{note}</span>}</div>;
  }
  return {Templates,Preview,FullVersion};
}
