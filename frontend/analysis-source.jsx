import {archiveAnalysis} from "./analysis-archive.js";
import {aceMeter} from "../studio/frontend/musical-meter.ts";
import {applyLeadVoice} from "../studio/frontend/musical-direction.ts";
const eventName = "sioni-analyze-recording";
const messages = {
  de: [
    "Analysevorlage",
    "Zum Original",
    "Als Analysevorlage verwenden",
    "Mikrofonaufnahme",
    "Das Original ist nicht mehr in der Bibliothek.",
    "Vorlage lösen",
  ],
  en: [
    "Analysis source",
    "Open original",
    "Use as analysis source",
    "Microphone recording",
    "The original is no longer in the library.",
    "Clear source",
  ],
};
const labels = (lang) => messages[lang] || messages.en;
const statusLabels = {
  de: ["Song wird analysiert", "Analyse übernommen", "Mikrofonaufnahme"],
  en: ["Analyzing song", "Analysis applied", "Microphone recording"],
  es: ["Analizando la canción", "Análisis aplicado", "Grabación de micrófono"],
  fr: ["Analyse du morceau en cours", "Analyse appliquée", "Enregistrement du micro"],
  it: ["Analisi del brano in corso", "Analisi applicata", "Registrazione dal microfono"],
  pt: ["A analisar a música", "Análise aplicada", "Gravação do microfone"],
  tr: ["Şarkı analiz ediliyor", "Analiz uygulandı", "Mikrofon kaydı"],
  pl: ["Trwa analiza utworu", "Zastosowano analizę", "Nagranie z mikrofonu"],
  ru: ["Идёт анализ песни", "Результаты анализа применены", "Запись с микрофона"],
  uk: ["Триває аналіз пісні", "Результати аналізу застосовано", "Запис із мікрофона"],
  ja: ["楽曲を解析中", "解析結果を適用しました", "マイク録音"],
  zh: ["正在分析歌曲", "已应用分析结果", "麦克风录音"],
};
const cleanName = (s) =>
  String(s || "")
    .split(/[\\/]/)
    .at(-1)
    .replace(/[\x00-\x1f]/g, "")
    .trim()
    .slice(0, 255);
export function provenance(file, mic, source) {
  if (source) return source;
  return mic
    ? { kind: "microphone", name: "" }
    : { kind: "file", name: cleanName(file.name) };
}
export async function fileSource(backend, file) {
  const full = (file.directory || "").replace(/[\\/]+$/, "") + "/" + file.name;
  const norm = (s) =>
    String(s || "")
      .replace(/\\/g, "/")
      .toLowerCase();
  try {
    const exact = (await backend.songs({ group: "@i" })).find(
      (s) => s.path && norm(s.path) === norm(full),
    );
    if (exact)
      return {
        kind: "library",
        song_id: exact.id,
        name: cleanName(file.name),
        title: exact.title || exact.caption || file.name,
      };
  } catch {}
  const source={ kind: "file", name: cleanName(file.name) };
  if(file.directory) Object.defineProperty(source,"originalPath",{value:full,enumerable:false});
  return source;
}
export async function generateWithSource(backend, input) {
  const request = applyLeadVoice(input);
  const source = request.analysis_source;
  const length=request.duration_mode && {mode:request.duration_mode,seconds:request.target_seconds};
  if (!source&&!length) return backend.generate(request);
  const group=request.group_id||crypto.randomUUID();
  try {
    if(source)await backend.saveFolder(group,"@sioni-analysis/"+JSON.stringify(source));
    if(length)await backend.saveFolder(group,"@sioni-length/"+JSON.stringify(length));
    const result=await backend.generate({...request,group_id:group});
    if(length)for(const id of result.ids||[])await backend.saveFolder(id,"@sioni-length-id/"+JSON.stringify(length));
    return result;
  } finally {
    if(source)await backend.saveFolder(group,"@sioni-analysis-done").catch(()=>{});
    if(length)await backend.saveFolder(group,"@sioni-length-done").catch(()=>{});
  }
}
export function analysisTools(React, backend) {
  function AnalysisControl({children, locale, status, message, errorLabel}) {
    const [running, ready, microphone] = statusLabels[locale] || statusLabels.en;
    const fileStatus = status.key === "analyzing" || status.key === "analyzed";
    const heading = fileStatus ? (status.key === "analyzing" ? running : ready) : status.error ? errorLabel : "";
    const detail = fileStatus ? (status.microphone ? microphone : status.argument) : message;
    return (
      <div className="sioni-analysis-tool">
        {children}
        <div id="audio-analysis-notice" className="sioni-analysis-notice" data-state={status.state}
             role="status" aria-live="polite" aria-atomic="true">
          {heading && <strong>{heading}</strong>}
          {detail && <span dir="auto">{detail}</span>}
        </div>
      </div>
    );
  }
  function useAnalysisSource(analyze) {
    const callback = React.useRef(analyze);
    callback.current = analyze;
    React.useEffect(() => {
      async function apply(event) {
        const { song, success, fail } = event.detail;
        try {
          const data = await backend.songAudio(song.id);
          const name = cleanName(song.file || song.path || "original.wav"),
            file = new File(
              [data instanceof Array ? new Uint8Array(data) : data],
              name,
            );
          const ok = await callback.current(file, null, {
            kind: "library",
            song_id: song.id,
            title: song.title || song.caption || name,
            name,
          });
          if (ok) success();
          else fail();
        } catch (e) {
          fail(e);
        }
      }
      window.addEventListener(eventName, apply);
      return () => window.removeEventListener(eventName, apply);
    }, []);
  }
  function AnalyzeButton({ song, locale }) {
    const [busy, setBusy] = React.useState(false),
      [error, setError] = React.useState("");
    function analyze() {
      setBusy(true);
      setError("");
      const fail = (e) => {
        setBusy(false);
        if (e) setError(String(e));
      };
      window.dispatchEvent(
        new CustomEvent(eventName, {
          detail: { song, success: () => setBusy(false), fail },
        }),
      );
    }
    return (
      <>
        <button type="button" className="sek" disabled={busy} onClick={analyze}>
          {labels(locale)[2]}
        </button>
        {error && <span role="alert">{error}</span>}
      </>
    );
  }
  function Source({ source, song, library, clear }) {
    const [error, setError] = React.useState("");
    const t = labels(library?.locale || document.documentElement.lang);
    const id = source?.song_id;
    async function open() {
      try {
        const item = await backend.song(id);
        if (!item) throw Error();
        library.focusOriginal(item);
        setError("");
      } catch {
        setError(t[4]);
      }
    }
    if (!source) return null;
    return (
      <div className="sioni-analysis-source">
        <strong>{t[0]}</strong>
        <span>
          {source.kind === "microphone" ? t[3] : source.title || source.name}
        </span>
        {id && library && id !== song?.id && (
          <button type="button" className="sek mini" onClick={open}>
            {t[1]}
          </button>
        )}
        {clear && (
          <button
            type="button"
            className="sek mini"
            onClick={clear}
            aria-label={t[5]}
            title={t[5]}
          >
            ×
          </button>
        )}
        {error && <span role="status">{error}</span>}
      </div>
    );
  }
  return { Source, AnalyzeButton, AnalysisControl, useAnalysisSource };
}

export {preferredMode} from '../studio/frontend/song-length.ts';
export {referencePrompt} from '../studio/frontend/song-analysis.ts';
import {inspectRecording,referencePrompt} from '../studio/frontend/song-analysis.ts';
let lastAnalysis=null;
export const currentAnalysis=()=>lastAnalysis;
const appliedEngines = new Set();
export function shareAnalysis(report) {
  lastAnalysis = report;
  appliedEngines.clear();
  window.dispatchEvent(new CustomEvent('sioni-analysis-complete', {detail:report}));
  return report;
}
export function takeAnalysis(report, engine) {
  if (!report || report !== lastAnalysis || appliedEngines.has(engine)) return false;
  appliedEngines.add(engine);
  return true;
}
export async function inspectFile(backend,file,native,source){
  let known;
  if(source?.song_id)try{const song=await backend.song(source.song_id),m=song.result_meta||{},p=song.params||{};
    known={caption:m.caption||p.prompt||song.caption,bpm:m.bpm||p.bpm,keyscale:m.keyscale||p.keyscale,timesignature:m.timesignature||p.timesignature,duration:m.duration,lyrics:song.lyrics||m.lyrics,vocal_language:m.vocal_language||p.vocal_language};}catch{}
  const lease=crypto.randomUUID();
  const mark=state=>Promise.resolve().then(()=>backend.saveFolder?.(lease,"@sioni-interactive/"+state)).catch(()=>{});
  const reserve=()=>mark("on");
  await reserve();
  const heartbeat=setInterval(reserve,6000);
  let result;
  try {result=await inspectRecording(file,native,known);}
  finally {clearInterval(heartbeat);void mark("off");}
  // Persist the original and its analysis before reporting success for this import.
  // Caching errors do not discard an otherwise usable generator draft.
  try { if(backend.saveFolder){await archiveAnalysis(backend,file,source,result);sessionStorage.removeItem("sioni-analysis-archive-error");} }
  catch(e) {
    const message=String(e?.message||e);
    try{sessionStorage.setItem("sioni-analysis-archive-error",message);}catch{}
    window.dispatchEvent(new CustomEvent("sioni-analysis-archive-error",{detail:message}));
  }
  return result;
}
export function analysisDraft(previous,report,provider){
  const v=report.values,source=report.source||null,duration=Number(v.duration),prompt=referencePrompt(v,provider);
  return {...previous,prompt:prompt||previous.prompt,analysis_source:source,source,reference_prompt:prompt||null,
    reference_duration:!report.microphone&&Number.isFinite(duration)&&duration>0?duration:null,
    ...(v.bpm?{bpm:v.bpm}:{}),...(v.timesignature?{timesignature:aceMeter(v.timesignature)}:{}),...(v.keyscale?{keyscale:v.keyscale}:{})};
}
