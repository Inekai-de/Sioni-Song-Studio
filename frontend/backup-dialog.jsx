import {pendingRestore} from "./category-store.js";
import {getSourceDirectory} from "./native-library.js";
import {inspectArchive,recoverRestore,restoreArchive,saveArchive} from "./backup.js";

export function backupDialog(React, Dialog, backend) {
  const types=[{description:"Sioni Song Studio",accept:{"application/octet-stream":[".sionibackup"]}}];
  return function Backup({library,close}) {
    const {useEffect,useRef,useState}=React, t=library.words;
    const [plan,setPlan]=useState(null),[dir,setDir]=useState(""),[allow,setAllow]=useState(false);
    const [busy,setBusy]=useState(false),[status,setStatus]=useState(null),[error,setError]=useState("");
    const job=useRef(null), granted=useRef(null);
    useEffect(()=>{
      let live=true;
      (async()=>{
        if(await pendingRestore() && await recoverRestore(backend) && live) { library.refreshLibrary();progress("recovered"); }
        const [s,f]=await Promise.all([backend.settings(),backend.folders()]);
        if(live){setDir(s.songs_dir);setAllow(!f.all&&!f.folders.length);}
      })().catch(e=>{if(live)setError(t[e.message] || String(e));});
      return ()=>{live=false;job.current?.abort();};
    },[]);
    function progress(key,value=0,total=0) {setStatus({key,value,total});}
    async function run(work) {
      if(job.current)return;
      const token=new AbortController();job.current=token;setBusy(true);setError("");setStatus(null);
      try {await work(token.signal);}
      catch(e) {
        if(e.name!=="AbortError")setError(t[e.message] || String(e.message||e));
        setStatus(null);
      }
      finally {setBusy(false);job.current=null;}
    }
    const save=()=>run(async signal=>{
      if(!window.showSaveFilePicker)throw new Error("unsupported");
      const date=new Date(), stamp=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
      const dest=await window.showSaveFilePicker({types,suggestedName:"Sioni-Song-Studio-"+stamp+".sionibackup",id:"sioni-backup"});
      granted.current ||= await getSourceDirectory(backend,library.dataDir,t.sourceFolder);
      progress("reading");await saveArchive(dest,granted.current,backend,progress,signal);
      progress("finished");
    });
    const open=()=>run(async()=>{
      if(!window.showOpenFilePicker)throw new Error("unsupported");
      const [source]=await window.showOpenFilePicker({types,multiple:false,id:"sioni-backup"});
      progress("verifying");const checked=await inspectArchive(await source.getFile());setPlan(checked);progress("checked");
    });
    const restore=()=>run(async signal=>{
      if(!window.showDirectoryPicker)throw new Error("unsupported");
      const dest=await window.showDirectoryPicker({mode:"readwrite",id:"sioni-restored-songs",startIn:"music"});
      await restoreArchive(plan,dest,dir,backend,progress,signal);setPlan(null);setAllow(false);progress("restored");library.refreshLibrary();
    });
    return <Dialog open title={t.backupMenu} busy={busy} onClose={close} className="studio-action-dialog studio-backup">
      <h2>{t.backupMenu}</h2><p>{t.backupHint} {t.sourceGrant}</p>
      <div className="studio-actions"><button className="aktion" disabled={busy} onClick={save}>{t.fullBackup}</button>
        <button className="sek" disabled={busy || !allow} onClick={open}>{t.chooseArchive}</button></div>
      {!allow && <p>{t.fresh}</p>}
      {plan && <section><h3>{plan.file.name}</h3>
        <p>{plan.manifest.catalog.songs.length} {t.songs} · {plan.manifest.catalog.folders.length} {t.folders} · {plan.records.length} {t.originals} · {plan.manifest.studio.playlists.length} {t.playlists}</p>
        {plan.manifest.catalog.songs.some(s=>s.audio_missing || (s.status==="done"&&!s.file)) && <p>{t.partial}</p>}
        <p>{t.grant} <strong className="studio-path">{dir}</strong></p><p>{t.space} {t.naming}</p>
        <button className="aktion" disabled={busy || !allow} onClick={restore}>{t.chooseDir}</button>
      </section>}
      {status && <div role="status" className="studio-task-status">{t[status.key]}
        {status.total>0 && <><progress max={status.total} value={status.value}/><span>{Math.floor(100*status.value/status.total)} %</span></>}</div>}
      {error && <p role="alert" className="setup-error">{error}</p>}
      <div className="genre-dialog-actions">{busy && status?.key!=="importing" ?
        <button className="sek" onClick={()=>job.current?.abort()}>{t.cancel}</button> :
        <button className="sek" disabled={busy} onClick={close}>{library.text.close}</button>}</div>
    </Dialog>;
  };
}
