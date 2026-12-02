import {directionFields,harmonyStyle,withoutLeadVoice,withoutHarmony} from "../studio/frontend/musical-direction.ts";
import {useDraftStorage} from "./draft-storage.js";
import {stableProfiles as profiles,stablePrefix as prefix,isStableOriginal,packageInstaller} from "./model-packages.jsx";
import {retainModel} from "./model-library.jsx";
import {analysisDraft,takeAnalysis} from "./analysis-source.jsx";
import {durationTools} from "./duration.jsx";
import {openTool} from "./inline-studio.jsx";
import { send } from "./production-tools.jsx";

const labels = {
  de: [
    "Modell",
    "Instrumentalstück",
    "Musik-Sample",
    "Geräusch",
    "Musikbeschreibung",
    "Titel",
    "Länge",
    "zufällig",
    "Modell laden",
    "Generieren",
    "Die Aufnahme erscheint in deiner Bibliothek.",
    "Für dieses Modell wird Windows x64 mit einem Vulkan-Treiber benötigt.",
    "Erneut prüfen",
    "Produktionswarteschlange",
    "Analysevorlage lösen",
  ],
  en: [
    "Model",
    "Instrumental track",
    "Music sample",
    "Sound effect",
    "Music description",
    "Title",
    "Duration",
    "random",
    "Get model",
    "Generate",
    "The recording appears in your library.",
    "This model needs 64-bit Windows with a Vulkan driver.",
    "Check again",
    "Production queue",
    "Clear analysis source",
  ],
  fr: [
    "Modèle",
    "Morceau instrumental",
    "Échantillon musical",
    "Effet sonore",
    "Description musicale",
    "Titre",
    "Durée",
    "aléatoire",
    "Charger le modèle",
    "Générer",
    "Ajouté à la file de production",
    "Ce modèle nécessite Windows x64 et un pilote Vulkan.",
    "Revérifier",
    "File de production",
    "Effacer la source",
  ],
  es: [
    "Modelo",
    "Pieza instrumental",
    "Muestra musical",
    "Efecto de sonido",
    "Descripción musical",
    "Título",
    "Duración",
    "aleatorio",
    "Cargar modelo",
    "Generar",
    "Añadido a la cola de producción",
    "Este modelo requiere Windows x64 y un controlador Vulkan.",
    "Comprobar",
    "Cola de producción",
    "Quitar fuente",
  ],
  it: [
    "Modello",
    "Brano strumentale",
    "Campione musicale",
    "Effetto sonoro",
    "Descrizione musicale",
    "Titolo",
    "Durata",
    "casuale",
    "Carica modello",
    "Genera",
    "Aggiunto alla coda di produzione",
    "Questo modello richiede Windows x64 e un driver Vulkan.",
    "Ricontrolla",
    "Coda di produzione",
    "Rimuovi sorgente",
  ],
  pt: [
    "Modelo",
    "Faixa instrumental",
    "Amostra musical",
    "Efeito sonoro",
    "Descrição musical",
    "Título",
    "Duração",
    "aleatório",
    "Carregar modelo",
    "Gerar",
    "Adicionado à fila de produção",
    "Este modelo requer Windows x64 com um driver Vulkan.",
    "Verificar",
    "Fila de produção",
    "Remover origem",
  ],
};
const key = "sioni-stable-instrumental-v1";
const defaults = {
  profile: profiles[0][0],
  style: "",
  prompt: "",
  title: "",
  duration: 180,
  seed: "",
  source: null,
};
function restore() {
  try {
    const saved = { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") };
    if (!saved.source && !saved.analysis_source && saved.reference_duration > 0) {
      Object.assign(saved, {reference_duration:null, reference_prompt:null, bpm:null, timesignature:null});
    }
    return saved;
  } catch {
    return { ...defaults };
  }
}
function persist(draft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {}
}
export function useInstrumentalDraft(values) {
  const next = restore();
  const style = withoutLeadVoice(values.style || "");
  next.style = harmonyStyle(style);
  const description = withoutHarmony(style);
  next.prompt = String(values.prompt || values.caption || description || "");
  if (description && next.prompt !== description)
    next.prompt += (next.prompt ? "\n" : "") + description;
  next.title = String(values.title || "");
  next.duration = Math.max(5, Math.min(380, Number(values.duration) || 180));
  next.source = next.analysis_source = values.analysis_source || null;
  next.reference_prompt = next.source ? values.reference_prompt : null;
  next.reference_duration = next.source ? values.reference_duration : null;
  next.bpm = values.bpm;
  next.timesignature = values.timesignature;
  next.profile = next.profile.startsWith("medium")
    ? next.profile
    : "medium-f16";
  persist(next);
}
export function stableTools(React, backend, Slider, Dialog) {
  const DirectionFields=directionFields(React);
  const PackageDialog=packageInstaller(React,backend,Dialog);
  const { useEffect, useRef, useState } = React;
  const {useLength,LengthControl}=durationTools(React,Slider);
  function StableCreator({ locale, folder, blocked, reuse, analysis }) {
    const t = labels[locale] || labels.en;
    const [draft, setDraft] = useState(restore),
      [status, setStatus] = useState(null),
      [tick, check] = useState(0),
      [busy, setBusy] = useState(false),
      [error, setError] = useState(""),
      [notice, setNotice] = useState("");
    const [download,setDownload]=useState(null), [choosePackage,setChoosePackage]=useState(false);
    useEffect(()=>{
      function selected(event){
        const id=String(event.detail||"").replace(prefix,"");
        if(profiles.some(p=>p[0]===id))setDraft(value=>({...value,profile:id}));
      }
      window.addEventListener("sioni-stable-profile-selected",selected);
      return ()=>window.removeEventListener("sioni-stable-profile-selected",selected);
    },[]);
    const controller=useRef(null);
    const running = useRef(false),
      restored = useRef(null);
    useEffect(() => {
      const song = reuse?.song,
        params = song?.params;
      if (
        !params ||
        restored.current === reuse.revision ||
        params.model_selection?.provider !== "stable-audio-3"
      )
        return;
      restored.current = reuse.revision;
      const model = String(params.model_selection.synthesis).replace(
        prefix,
        "",
      );
      const match = profiles.find((row) => row[0] === model);
      if (!match) return;
      setDraft({
        profile: model,
        prompt: params.prompt || song.caption || "",
        style: harmonyStyle(params.style),
        title: song.title || "",
        duration: Math.min(match[2], Math.max(5, params.duration || 180)),
        seed: params.seed >= 0 ? String(params.seed) : "",
        source: params.analysis_source || null,
      });
    }, [reuse]);
    useEffect(() => {
      if (takeAnalysis(analysis, "stable-audio")) setDraft(prev => analysisDraft(prev, analysis));
    }, [analysis]);
    const profile =
        profiles.find((row) => row[0] === draft.profile) || profiles[0],
      model = prefix + profile[0];
    const length=useLength({...draft,instrumental:true},model,5,profile[2],locale);
    const duration = length.seconds,
      seed = draft.seed === "" ? -1 : Number(draft.seed);
    const valid =
      draft.prompt.trim() &&
      Number.isInteger(duration) &&
      duration >= 5 &&
      duration <= profile[2] &&
      Number.isInteger(seed) &&
      seed >= -1 &&
      seed <= 2147483647;
    useEffect(()=>{
      if(status?.installed && status.profile===model){
        let live=true;
        retainModel(backend,{provider:"stable-audio-3",synthesis:model,language:""}).catch(e=>{if(live&&e.name!=="AbortError")setError(e.message);});
        return ()=>{live=false;};
      }
    },[model,status?.installed,status?.profile]);
    useDraftStorage(React,key,draft);
    useEffect(() => {
      let live = true,
        checking = false;
      const controller = new AbortController();
      async function refresh() {
        if (checking) return;
        checking = true;
        try {
          const result = await send(
            backend,
            { action: "stable-status", profile: model },
            () => {},
            controller.signal,
          );
          if (live) {
            setError("");
            setStatus({...result,profile:model});
          }
        } catch (e) {
          if (live) setError(e.message);
        } finally {
          checking = false;
        }
      }
      setStatus(null);
      void refresh();
      window.addEventListener("focus", refresh);
      return () => {
        live = false;
        controller.abort();
        window.removeEventListener("focus", refresh);
      };
    }, [model, tick]);
    function change(next) {
      setDraft((old) => ({ ...old, ...next }));
      setNotice("");
    }
    async function run(action) {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setError("");
      setNotice("");
      const control=new AbortController();controller.current=control;
      try {
        const result=await send(backend, {
          action,
          profile: model,
          locale,
          ...(action === "stable-start"
            ? {
                title: draft.title.trim(),
                prompt: draft.prompt.trim(),
                style: draft.profile.startsWith("small-sfx") ? "" : harmonyStyle(draft.style),
                ...length.request,
                seed,
                folder: folder && folder !== "none" ? folder : null,
                analysis_source: draft.source,
              }
            : {}),
        },reply=>{if((action==="stable-model"||action==="stable-title-model")&&reply.state==="download")setDownload(reply);},control.signal);
        if(action==="stable-model"&&result?.installed){setStatus(v=>({...v,installed:true}));check(x=>x+1);}
        if(action==="stable-title-model"&&result?.title_model){setStatus(v=>({...v,title_model:true}));check(x=>x+1);}
        if(action==="stable-start"){setNotice(t[10]);window.dispatchEvent(new Event("sioni-library-updated"));}

      } catch (e) {
        if(e.name!=="AbortError")setError(e.message);
      } finally {
        setDownload(null);controller.current=null;
        running.current = false;
        setBusy(false);
      }
    }
    const setProfile = (value) => {
      const p = profiles.find(p=>p[0]===value);
      if (!p) return;
      change({
        profile: value,
        duration:
          value.startsWith("small")
            ? draft.profile.startsWith("small")
              ? Math.min(draft.duration || 15, 120)
              : 15
            : Math.min(draft.duration || 180, 380),
      });
    };
    return (
      <form
        className="stable-creator generation-fields"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && status?.installed && status?.supported && !blocked)
            void run("stable-start");
        }}
      >
        <label className="field">
          <span className="lbl">{t[0]}</span>
          <select
            aria-label={t[0]}
            disabled={busy}
            value={profile[0]}
            onChange={(e) => setProfile(e.target.value)}
          >
            {profiles.map(([id, name, max]) => (
              <option key={id} value={id}>
                {name} · {t[id.startsWith("medium") ? 1 : id.includes("sfx") ? 3 : 2]} ·{" "}
                {Math.floor(max / 60)}:{String(max % 60).padStart(2, "0")}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="lbl">{t[4]}</span>
          <textarea
            rows={6}
            required
            maxLength={4000}
            value={draft.prompt}
            onChange={(e) => change({ prompt: e.target.value })}
          />
        </label>
        {draft.source && (
          <div className="stable-source">
            {draft.source.title || draft.source.name || "🎙"}{" "}
            <button
              type="button"
              className="sek"
              onClick={() => change({ source:null, analysis_source:null, reference_duration:null, reference_prompt:null, bpm:null, timesignature:null })}
              aria-label={t[14]}
            >
              ×
            </button>
          </div>
        )}
        <label className="field">
          <span className="lbl">{t[5]}</span>
          <input
            value={draft.title}
            placeholder={({de:"Leer lassen für einen Titel aus der Musikbeschreibung",fr:"Titre automatique à partir de la description",es:"Título automático según la descripción",it:"Titolo automatico dalla descrizione",pt:"Título automático a partir da descrição"})[locale]||"Leave blank for a title based on the description"}
            maxLength={200}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        {status?.title_model === false && !draft.title.trim() && <button className="sek stable-title-model" type="button" disabled={busy||blocked} onClick={()=>run("stable-title-model")}>
          {({de:"Optionales KI-Titelmodell laden",fr:"Charger le modèle de titres (facultatif)",es:"Cargar modelo de títulos (opcional)",it:"Carica modello titoli (facoltativo)",pt:"Carregar modelo de títulos (opcional)"})[locale]||"Download optional AI title model"} · 640 MB
        </button>}
        {!draft.profile.startsWith("small-sfx") && <DirectionFields locale={locale} style={draft.style} onChange={style=>change({style})}/>}
        <LengthControl length={length} label={t[6]} onChange={value=>change({duration:value})}/>
        <div className="stable-numbers">
          <label className="field">
            <span className="lbl">Seed</span>
            <input
              type="number"
              min={0}
              max={2147483647}
              placeholder={t[7]}
              value={draft.seed}
              onChange={(e) => change({ seed: e.target.value })}
            />
          </label>
        </div>
        {status && !status.supported && <p role="status">{t[11]}</p>}
        <div className="stable-actions">
          {status?.supported && !status.installed && (
            <button
              type="button"
              className="aktion"
              disabled={busy || blocked}
              onClick={() => isStableOriginal(model)?setChoosePackage(true):run("stable-model")}
            >
              {t[8]} · {new Intl.NumberFormat(locale).format(profile[3])} GB
            </button>
          )}
          {(!status || status.installed) && (
            <button
              type="submit"
              className="aktion"
              disabled={
                !valid ||
                !status?.installed ||
                !status?.supported ||
                busy ||
                blocked
              }
            >
              {t[9]}
            </button>
          )}
          <button
            type="button"
            className="sek"
            disabled={busy}
            onClick={() => openTool("queue",null,locale)}
          >
            {t[13]}
          </button>
          {error && (
            <button
              type="button"
              className="sek"
              onClick={() => check((x) => x + 1)}
            >
              {t[12]}
            </button>
          )}
        </div>
        {download&&<div className="stable-download" role="status"><progress aria-label={t[8]} value={download.total?download.done:undefined} max={download.total||1}/><span>{t[8]} {download.total?Math.min(100,Math.round(100*download.done/download.total))+" %":"…"}</span><button type="button" className="sek" onClick={()=>controller.current?.abort()}>{({de:"Abbrechen",fr:"Annuler",es:"Cancelar",it:"Annulla",pt:"Cancelar"})[locale]||"Cancel"}</button></div>}
        {error && (
          <p role="alert" className="small err">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="small">
            {notice}
          </p>
        )}
        {choosePackage&&<PackageDialog locale={locale} selection={{provider:"stable-audio-3",synthesis:model,language:""}} name={"Stable Audio 3 "+profile[1]} onClose={()=>setChoosePackage(false)} onInstalled={()=>{setChoosePackage(false);check(x=>x+1);}}/>}
      </form>
    );
  }
  return { StableCreator, transferInstrumental: useInstrumentalDraft };
}
