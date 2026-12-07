import {studioName} from "./multitrack/language.js";
import {productionIcon} from "./production-icon.jsx";
import {inlineStudio,openTool} from "./inline-studio.jsx";
import { join } from "./native-library.js";
import { localCover } from "./record-art.jsx";
const strings = {
  de: [
    "Produktion",
    "Remix erstellen",
    "Spuren trennen",
    "Mixer öffnen",
    "Erweiterter Generator",
    "Produktionsaufträge",
    "Cover gestalten",
    "Bild wählen",
    "KI-Cover erzeugen",
    "Fehlende KI-Cover ergänzen",
    "Automatisch für neue Songs",
    "Cover werden lokal aus Titel und Songbeschreibung erzeugt. Das Modell und die Laufzeit laden beim ersten Einsatz rund 0,94 GB.",
    "Modell laden und Cover erzeugen",
    "Schließen",
    "Abbrechen",
    "Wartet auf Musikgenerierung",
    "Cover wird erzeugt",
    "Cover gespeichert",
    "Werkzeug wird geöffnet",
    "Lokales Titelmotiv",
    "Eigenes Bild",
    "KI-Cover",
    "Für diese Aufnahme ist bereits ein Cover hinterlegt.",
    "Modell wird geladen",
    "Fertige Songs",
    "Originalaufnahme",
  ],
  en: [
    "Production",
    "Create remix",
    "Separate stems",
    "Open mixer",
    "Advanced generator",
    "Production queue",
    "Cover artwork",
    "Choose image",
    "Generate AI cover",
    "Fill missing AI covers",
    "Automatically for new songs",
    "Covers are generated locally from the title and description. The model and runtime total about 0.94 GB on first use.",
    "Download model and generate cover",
    "Close",
    "Cancel",
    "Waiting for music generation",
    "Generating cover",
    "Cover saved",
    "Opening tool",
    "Local label artwork",
    "Custom image",
    "AI cover",
    "This recording already has cover artwork.",
    "Downloading model",
    "Completed songs",
    "Original recording",
  ],
};
const names = {
  fr: [
    "Production",
    "Créer un remix",
    "Séparer les pistes",
    "Ouvrir le mixeur",
    "Générateur avancé",
    "File d’attente",
    "Pochette",
    "Choisir une image",
  ],
  es: [
    "Producción",
    "Crear remix",
    "Separar pistas",
    "Abrir mezclador",
    "Generador avanzado",
    "Cola de producción",
    "Portada",
    "Elegir imagen",
  ],
  it: [
    "Produzione",
    "Crea remix",
    "Separa tracce",
    "Apri mixer",
    "Generatore avanzato",
    "Coda di produzione",
    "Copertina",
    "Scegli immagine",
  ],
  pt: [
    "Produção",
    "Criar remix",
    "Separar faixas",
    "Abrir mixer",
    "Gerador avançado",
    "Fila de produção",
    "Capa",
    "Escolher imagem",
  ],
};
const words = (locale) =>
  strings[locale] ||
  (names[locale] ? [...names[locale], ...strings.en.slice(8)] : strings.en);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const autoKey = "sioni-automatic-covers:v1";
const autoSince = () => {
  try {
    return localStorage.getItem(autoKey) || "";
  } catch {
    return "";
  }
};
export async function send(backend, intent, update = () => {}, signal) {
  const settings = await backend.settings(),
    dir = settings.songs_dir;
  if (!dir) throw Error("Musikordner fehlt.");
  const id = crypto.randomUUID(),
    file = join(dir, "sioni-task-" + id + ".json");
  const cancel = () => {
    backend.saveFolder(id, "@sioni-task-cancel").catch(() => {});
  };
  if (signal?.aborted) throw new DOMException("", "AbortError");
  await backend.saveFolder(id, "@sioni-production/" + JSON.stringify(intent));
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  let started = false,
    misses = 0;
  try {
    for (;;) {
      await delay(550);
      if (signal?.aborted) throw new DOMException("", "AbortError");
      let reply;
      try {
        const response = await fetch(
          window.__TAURI_INTERNALS__.convertFileSrc(file),
          { cache: "no-store" },
        );
        if (response.ok) reply = await response.json();
      } catch {}
      if (!reply) {
        if (++misses > (started ? 170 : 85)) {
          cancel();
          throw Error("Der Produktionsdienst antwortet nicht.");
        }
        continue;
      }
      misses = 0;
      started = true;
      update(reply);
      if (reply.state === "error") throw Error(reply.error);
      if (reply.state === "done") return reply.result;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    await backend.saveFolder(id, "@sioni-task-read").catch(() => {});
  }
}
async function remember(backend, song, result, write) {
  if (!write || !result?.file) return;
  const dir = (await backend.settings()).songs_dir;
  const response = await fetch(
    window.__TAURI_INTERNALS__.convertFileSrc(join(dir, result.file)),
    { cache: "no-store" },
  );
  if (!response.ok)
    throw Error("Das erzeugte Cover konnte nicht gelesen werden.");
  await write(song.id, await response.blob());
}
export function productionTools(React, Dialog, backend, Artwork) {
  const { useEffect, useRef, useState } = React;
  // The host queues artwork on a completed song, even with no inspector open or a filtered list.
  let pendingPreference=Promise.resolve();
  function saveAutomatic(since) {
    const next=()=>backend.saveFolder(since||"off","@sioni-cover-preference");
    pendingPreference=pendingPreference.then(next,next);
    return pendingPreference;
  }
  async function setAutomaticCovers(on) {
    const since = on ? autoSince() || new Date().toISOString() : "";
    await saveAutomatic(since);
    if (since) localStorage.setItem(autoKey,since); else localStorage.removeItem(autoKey);
    window.dispatchEvent(new Event("sioni-cover-preference"));
  }
  function useAutomatic() {
    useEffect(()=>{
      let live=true;
      async function migrate(){
        const db=await backend.coverStore();
        const keys=await new Promise((ok,no)=>{
          const req=db.transaction("covers").objectStore("covers").getAllKeys();
          req.onsuccess=()=>ok(req.result.map(String));req.onerror=()=>no(req.error);
        });
        for(let i=0;live && i<keys.length;i+=40)
          await backend.saveFolder(JSON.stringify(keys.slice(i,i+40)),"@sioni-cover-owned");
      }
      function sync(){if(live)saveAutomatic(autoSince()).catch(()=>{});}
      migrate().catch(()=>{}).then(sync);
      window.addEventListener("focus",sync);
      return ()=>{live=false;window.removeEventListener("focus",sync);};
    },[]);
  }
  function Tools({
    library,
    song,
    custom,
    pick,
    write,
    coverIds,
    mode = "tools",
  }) {
    const t = words(library.locale),
      [open, setOpen] = useState(false),
      [busy, setBusy] = useState(false),
      [msg, setMsg] = useState(""),
      [progress, setProgress] = useState(null),
      [error, setError] = useState(""),
      [auto, setAuto] = useState(!!autoSince()),
      [installed, setInstalled] = useState(null);
    const launcher = useRef(null), control = useRef(null),
      mounted = useRef(true);
    useEffect(()=>{const sync=()=>setAuto(!!autoSince());window.addEventListener("sioni-cover-preference",sync);return()=>window.removeEventListener("sioni-cover-preference",sync);},[]);
    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);
    useEffect(() => {
      if (!open || mode !== "art") return;
      let gone = false;
      send(backend, { action: "cover-status" })
        .then((v) => {
          if (!gone) setInstalled(v.installed);
        })
        .catch((e) => {
          if (!gone) setError(e.message);
        });
      return () => {
        gone = true;
      };
    }, [open, mode]);
    const safeSong =
      song?.status === "done" && !song.audio_missing ? song : null;
    function show() {
      setMsg("");
      setProgress(null);
      setError("");
      setOpen(true);
    }
    async function run(action) {
      if (busy) return;
      setBusy(true);
      setError("");
      setMsg(action === "cover" || action === "batch" ? t[16] : t[18]);
      const controller = new AbortController();
      control.current = controller;
      const setStatus = (s, i, total) => {
        if (!mounted.current) return;
        const prefix = total > 1 ? i + 1 + " / " + total + " · " : "";
        if (s.state === "download") {
          const percent = s.total > 0 && Number.isFinite(s.done)
            ? Math.max(0, Math.min(100, Math.round(100 * s.done / s.total))) : undefined;
          setProgress({ percent });
          setMsg(prefix + t[23] + (percent === undefined ? " …" : " · " + percent + " %"));
        } else {
          setProgress(null);
          if (s.state === "waiting") setMsg(prefix + t[15]);
          if (s.state === "render") setMsg(prefix + t[16]);
        }
      };
      try {
        if (action === "cover" || action === "batch") {
          const own = await coverIds();
          const list =
            action === "batch"
              ? (await backend.songs({ group: "@i" })).filter(
                  (s) =>
                    s.status === "done" && !s.audio_missing && !own.has(s.id),
                )
              : [safeSong];
          let count = 0;
          for (let i = 0; i < list.length; i++) {
            if (controller.signal.aborted) break;
            const s =
              action === "batch" ? await backend.song(list[i].id) : list[i];
            if (!s || own.has(s.id) || localCover(s)) continue;
            const output = await send(
              backend,
              { action: "cover", song: s.id, install: installed !== true },
              (v) => setStatus(v, i, list.length),
              controller.signal,
            );
            await remember(backend, s, output, write);
            count++;
            if (mounted.current) setInstalled(true);
            library.refreshLibrary();
          }
          if (mounted.current) setMsg(t[17] + " · " + count);
        } else {
          openTool(action,["remix","mix","stems"].includes(action)?safeSong?.id:null,library.locale,launcher.current);
          if (mounted.current) setOpen(false);
        }
      } catch (e) {
        if (mounted.current) {
          setError(e.name === "AbortError" ? "" : e.message);
          setMsg("");
        }
      } finally {
        control.current = null;
        if (mounted.current) { setBusy(false); setProgress(null); }
      }
    }
    const cover = mode === "art";
    return (
      <>
        <button type="button" ref={launcher} className="sek sioni-tool-entry" onClick={show}>
          {cover && <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.1"/><path d="m4 18 5-6 3 3 4-6 5 5"/></svg>}
          {cover ? t[6] : t[0]}
        </button>
        {open && (
          <Dialog
            open
            title={cover ? t[6] : t[0]}
            onClose={() => {
              if (!busy) setOpen(false);
            }}
            busy={busy}
            className={"studio-action-dialog sioni-production" + (cover ? " sioni-cover-dialog" : "")}
          >
            {cover ? <h2>{t[6]}</h2> : <h2 className="sioni-production-heading">{productionIcon(React,"production")}{t[0]}</h2>}
            <div className={cover ? "sioni-cover-body" : undefined}>
            {song && !cover && (
              <div className="sioni-source"><Artwork song={song} custom={custom} library={library} preview/><strong>{song.title || song.caption}</strong></div>
            )}
            {cover ? (
              <>
                {song && <div className="sioni-cover-current">
                  <Artwork song={song} custom={custom} library={library} preview />
                  <div><strong>{song.title || song.caption}</strong>
                    <p>{custom ? t[20] : localCover(song) ? t[21] : t[19]}</p></div>
                </div>}
                <div className="sioni-tool-buttons">
                  <button
                    className="sek"
                    disabled={busy}
                    onClick={() => {
                      setOpen(false);
                      pick();
                    }}
                  >
                    {t[7]}
                  </button>
                  {safeSong && !custom && !localCover(song) && (
                    <button
                      className="aktion"
                      disabled={busy || installed == null}
                      onClick={() => run("cover")}
                    >
                      {installed ? t[8] : t[12]}
                    </button>
                  )}
                </div>
                {installed !== true && <p className="small">{t[11]}</p>}
                <label className="sioni-check">
                  <input
                    type="checkbox"
                    checked={auto}
                    disabled={busy || (!installed && !auto)}
                    onChange={async(e) => {
                      const on=e.target.checked;
                      setBusy(true);setError("");
                      try{
                        await setAutomaticCovers(on);
                        setAuto(on);
                      }catch(err){setError(err.message||String(err));}
                      finally{setBusy(false);}
                    }}
                  />
                  {t[10]}
                </label>
                <button
                  className="sek"
                  disabled={busy || installed == null}
                  onClick={() => run("batch")}
                >
                  {t[9]}
                </button>
              </>
            ) : (
              <div className="sioni-production-menu">
                <button type="button" className="sek" disabled={busy} onClick={()=>{setOpen(false);window.dispatchEvent(new CustomEvent("sioni-arrange",{detail:safeSong}));}}>{productionIcon(React,"arrange")}<span>{studioName(library.locale)}</span>{productionIcon(React,"chevron")}</button>
                {[["create",4],["remix",1],["stems",2],["mix",3],["queue",5]].map(([action,label]) =>
                  <button type="button" className="sek" key={action} disabled={busy} onClick={() => run(action)}>
                    {productionIcon(React,action)}<span>{t[label]}</span>{productionIcon(React,"chevron")}
                  </button>)}
              </div>
            )}
            {msg && <div className="sioni-cover-status" role="status">
              <span>{msg}</span>
              {progress && <progress aria-label={t[23]} max={100} value={progress.percent}/>}
            </div>}
            {error && <p role="alert">{error}</p>}
            </div>
            <div className="submit">
              <button
                className="sek"
                onClick={() =>
                  busy ? control.current?.abort() : setOpen(false)
                }
              >
                {busy ? t[14] : t[13]}
              </button>
            </div>
          </Dialog>
        )}
      </>
    );
  }
  return { ...inlineStudio(React,Dialog,backend,send,words), Tools, useAutomatic, setAutomaticCovers, automaticCovers:()=>!!autoSince() };
}
