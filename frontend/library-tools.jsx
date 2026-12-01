import {assignMany, deletePlaylist, editMembership, savePlaylist} from "./category-store.js";

export function libraryTools(React, Dialog) {
  const {useState} = React;
  function Check({library, song}) {
    if (!library.selecting) return null;
    return <input className="studio-song-check" type="checkbox" checked={library.chosen.has(song.id)}
      aria-label={library.words.select + " · " + library.title(song)} onClick={e=>e.stopPropagation()} onChange={()=>library.toggleId(song.id)}/>;
  }
  function Bar({library:l,folders,production,categoriesButton}) {
    const [busy, setBusy] = useState(false);
    const t = l.words;
    const selected = l.chosenIds;
    const canCompare = selected.length === 2 && selected.every(id => l.playable.some(song=>song.id === id));
    async function commit(work) {
      setBusy(true);
      try { await work(); l.setFailure(""); } catch { l.setFailure(t.saveError); }
      finally { setBusy(false); }
    }
    function categories(event) {
      const id = event.target.value;
      if (id) commit(()=>assignMany(selected, id === "@clear" ? "" : id));
    }
    return <div className="studio-library-tools" role="group" aria-label={t.tools}>
      <div className="studio-tools-line">
        <select id="studio-playlist-filter" value={l.playlist?.id || ""} aria-label={t.playlists} onChange={e=>l.setListId(e.target.value)}>
          <option value="">{t.allPlaylists}</option>{l.playlists.map(p=><option key={p.id} value={p.id}>{p.name} ({p.songIds.length})</option>)}
        </select>
        <button className="sek mini" onClick={()=>l.openPanel({kind:"lists", id:l.playlist?.id || ""})}>{t.editList}</button>
        {categoriesButton}
        {folders}
        <button className="sek mini" type="button" aria-pressed={l.selecting} onClick={l.toggleSelecting}>{l.selecting ? t.endSelect : t.select}</button>
        {production}
        <button className="sek mini studio-backup-open" onClick={()=>l.openPanel({kind:"backup"})}>{t.backupMenu}</button>
      </div>
      {l.selecting && <div className="studio-tools-line studio-selection">
        <label><input type="checkbox" aria-label={t.allVisible} ref={el=>{if(el) el.indeterminate=selected.length>0 && selected.length<l.visible.length;}}
          checked={!!l.visible.length && selected.length===l.visible.length} disabled={!l.visible.length} onChange={l.checkAll}/>{t.allVisible}</label>
        <span aria-live="polite">{selected.length} {t.picked}</span>
        <select value="" aria-label={t.assign} disabled={busy || !selected.length} onChange={categories}>
          <option value="" disabled>{t.assign}</option><option value="@clear">{l.text.none}</option>
          {l.ordered.map(cat=><option key={cat.id} value={cat.id}>{cat.name}</option>)}
        </select>
        <button className="sek mini" disabled={busy || !selected.length} onClick={()=>l.openPanel({kind:"add", ids:selected.slice()})}>{t.addList}</button>
        <button className="sek mini" disabled={!canCompare} title={canCompare ? t.compare : t.compareHint} onClick={l.startComparison}>{t.compare}</button>
      </div>}
    </div>;
  }
  function Lists({library:l, initial, close}) {
    const t = l.words, adding = initial.kind === "add";
    const [id, setId] = useState(initial.id || (adding ? l.playlists[0]?.id || "" : ""));
    const [name, setName] = useState(l.playlists.find(item=>item.id===id)?.name || "");
    const [error,setError] = useState(""), [busy,setBusy] = useState(false), [confirm,setConfirm] = useState(false);
    const [drag,setDrag] = useState(null);
    const item = l.playlists.find(p=>p.id === id);
    function choose(value) {setId(value);setName(l.playlists.find(p=>p.id===value)?.name || "");setConfirm(false);setError("");}
    async function action(work) {
      if (busy) return;
      setBusy(true);setError("");
      try { await work(); } catch (cause) {setError(cause.name === "ConstraintError" ? t.duplicate : cause.message === "name" ? t.name : t.saveError);}
      finally {setBusy(false);}
    }
    const reorder = (song, other) => action(()=>editMembership(id, "move", [song], other));
    return <Dialog open title={adding ? t.addList : t.editList} onClose={close} busy={busy} className="studio-action-dialog studio-lists">
      <h2>{adding ? t.addList : t.editList}</h2>
      <label className="field"><span>{t.playlists}</span><select value={id} disabled={busy} onChange={e=>choose(e.target.value)}>
        <option value="">＋ {t.newList}</option>{l.playlists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <form onSubmit={e=>{ e.preventDefault(); action(async()=>{
        if (adding && id) {await editMembership(id,"add",initial.ids);close();return;}
        const result=await savePlaylist(id,name,adding ? initial.ids : []);
        if (adding) close(); else {setId(result.id);setName(result.name);}
      });}}>
        {(!adding || !id) && <label className="field"><span>{t.listName}</span><input required maxLength={60} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>}
        <button className="aktion" disabled={busy || ((!adding || !id) && !name.trim())}>{adding && id ? t.add : id ? l.text.save : t.create}</button>
      </form>
      {!adding && item && <>
        {item.songIds.length ? <ol className="studio-playlist-order" aria-label={t.order}>
          {item.songIds.map((song,index)=><li key={song} draggable={!busy} onDragStart={e=>{setDrag(song);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",song);}}
            onDragEnd={()=>setDrag(null)} onDragOver={e=>{if(drag && drag!==song)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(drag && drag!==song)reorder(drag,song);setDrag(null);}}>
            <span className="studio-order-name">{l.title(l.bySongRecord.get(song)) || song}</span><div>
            <button className="sek" disabled={busy || !index} aria-label={t.up} title={t.up} onClick={()=>reorder(song,item.songIds[index-1])}>↑</button>
            <button className="sek" disabled={busy || index===item.songIds.length-1} aria-label={t.down} title={t.down} onClick={()=>reorder(song,item.songIds[index+1])}>↓</button>
            <button className="sek" disabled={busy} aria-label={t.remove} title={t.remove} onClick={()=>action(()=>editMembership(id,"remove",[song]))}>×</button></div>
          </li>)}</ol> : <p>{t.listEmpty} {t.listHint}</p>}
        <button type="button" className="sek" disabled={busy} onClick={()=>{if(!confirm) return setConfirm(true);action(async()=>{await deletePlaylist(id);choose("");});}}>{confirm ? t.confirmRemove : t.removeList}</button>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="genre-dialog-actions"><button className="sek" disabled={busy} onClick={close}>{l.text.close}</button></div>
    </Dialog>;
  }
  return {Check, Bar, Lists};
}
