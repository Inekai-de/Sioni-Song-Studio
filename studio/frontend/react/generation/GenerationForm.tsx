import * as React from "react";
import {applyLeadVoice,directionFields} from "../../musical-direction";
import {estimateLength, preferredMode, rememberMode, modeLabels, clock, type LengthMode} from "../../song-length";
import {referencePrompt} from "../../song-analysis";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomPrompt, randomStyle } from "../../prompts";
import { bundledProfile, modelErrorText } from "../../expert-mode";
import { ACE_STEP_ABILITIES, DEFAULT_CLIP_BPM, MAX_CLIP_BPM, MAX_EXTENDED_DURATION, RANDOM_SEED_VARIANT_LIMIT, boundedDuration, boundedInferenceValue, clipSeconds, hasGenerationText, supportsExtendedDuration } from "../../generation-limits";
import { profileKey } from "../../creator-models";
import { Switch } from "../../Switch";
import type { Generation, ModelSelection, Song, Yue2Options } from "../../types";
import { reusedYue2Options, Yue2Fields, yue2OptionsError } from "../../yue2/Yue2Fields";
import { yue2ErrorText, yue2Text } from "../../yue2/messages";
import type { ReferenceAudio } from "../audio/useReferenceAudio";
import { healthQuery, queueQuery } from "../data";
import { useI18n } from "../i18n";
import { useGenerationAdmission } from "./admission";
import { analyzedValues, keyscaleForRequest, numericValues, songValues, type FormValues } from "./form-state";
import { useFormValues } from "./useFormValues";
import { Slider } from "./Slider";
import { InferenceSlider } from "./InferenceSlider";
import { GenerationPromptField, GenerationStyleField, GenerationTitleField } from "./GenerationInputFields";
import { LyricsFields } from "./LyricsFields";
import { allowedLyricsModes, isInstrumentalMode, missingCustomLyrics, resolveLyricsMode } from "./lyrics-mode";
import { AdvancedFields } from "./AdvancedFields";
import { ModelInferenceFields } from "./ModelInferenceFields";
import { inferenceOptionKey, inferenceProblem, modelInferenceOptions, restoreModelInference, type ModelInferenceDraft } from "./model-inference";
import { analyzedYue2Style } from "../../style-tags";
import "../../form-preferences-i18n";
import "../../cpu-i18n";

const DirectionFields = directionFields(React);

export interface GenerationFormProps {
  selection: ModelSelection | null;
  reference?: ReferenceAudio;
  onSelectionChange?: (selection: ModelSelection) => void;
  settingsBlocked: boolean; modelAllowed?: boolean; folderId?: string | null;
  reuse?: { song: Song; revision: number };
  analysis?: { values: Record<string, unknown>; revision: number; microphone?: boolean };
  recommendedSteps?: { steps: number; revision: number };
  onReady?: () => void;
  onPreferencesFlush?: (flush: () => Promise<void>) => void;
}
export function GenerationForm({ selection, reference, onSelectionChange, settingsBlocked, modelAllowed = true, folderId = null, reuse, analysis, recommendedSteps, onReady, onPreferencesFlush }: GenerationFormProps) {
  const { t, language } = useI18n(), admission = useGenerationAdmission(), client = useQueryClient();
  const { values, setValues, ready, policy, policyUpdatedAt, failed, flush, reset } = useFormValues(selection);
  const [lyricsOpen, setLyricsOpen] = useState<boolean>();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [yue2Options, setYue2Options] = useState<Yue2Options>({});
  const [profileVariants, setProfileVariants] = useState<Record<string, number>>({});
  const [error, setError] = useState<unknown>(null), [queued, setQueued] = useState<number | null>(null);
  const [profileInference, setProfileInference] = useState<Record<string, ModelInferenceDraft>>({});
  const [profileDurations, setProfileDurations] = useState<Record<string, number>>({});
  const [extendedProfile, setExtendedProfile] = useState<string | null>(null);
  const [profileMeters, setProfileMeters] = useState<Record<string, { bars: number; tempo: string }>>({});
  const queue = useQuery({ ...queueQuery(), enabled: queued !== null, staleTime: 0 });
  const abilities = policy?.capabilities ?? bundledProfile(selection)?.capabilities ?? ACE_STEP_ABILITIES;
  const inference = abilities.inference;
  const stepsRange = inference?.steps;
  const yue2 = abilities.yue2_options === true;
  const midi = abilities.output_kind === "midi";
  const minimax = selection?.provider === "minimax-music3";
  const fixedProfile = !abilities.advanced || (selection && !selection.language);
  const durationKey = selection ? profileKey(selection) : "";
  const inferenceDraft = profileInference[durationKey] ?? {};
  const extraOptions = inferenceOptionKey(selection);
  const ace = extraOptions === "ace";
  const cfgRange = !abilities.advanced || ace ? inference?.cfg_scale : undefined;
  const cfgDefault = ace && selection?.synthesis.startsWith("acestep-v15-xl-base-") ? 7 : cfgRange?.default;
  const cfgScale = boundedInferenceValue(inferenceDraft.cfg_scale ?? cfgDefault, cfgRange);
  const inferenceSteps = abilities.advanced ? values.inference_steps : boundedInferenceValue(inferenceDraft.inference_steps, stepsRange) ?? 0;
  const hasAdvancedFields = abilities.advanced || Boolean(inference) || Boolean(extraOptions) || yue2;
  const stableAudio = selection?.provider === "stable-audio-3";
  const sfx = selection?.synthesis.startsWith("stable-audio-3-small-sfx") ?? false;
  const modelDuration = sfx ? 8 : stableAudio ? 120 : undefined;
  const canExtend = supportsExtendedDuration(abilities);
  const extendedDuration = canExtend && extendedProfile === durationKey;
  const durationBounds = { min_duration: abilities.min_duration, max_duration: extendedDuration ? MAX_EXTENDED_DURATION : abilities.max_duration };
  const restoreReference = reference?.restore;
  const barOptions = abilities.bars?.length ? abilities.bars : undefined;
  const promptLabel = t(barOptions ? "clip_description" : minimax ? "minimax_music3_prompt" : "prompt");
  const promptHint = t(stableAudio ? "stable_audio_prompt_limit_hint" : midi ? "midi_prompt_hint" : abilities.reference_audio || abilities.style_description ? "prompt_tip" : "prompt_style_combined_hint");
  const [lengthMode,setLengthMode]=useState<LengthMode>(preferredMode);
  const [referenceTiming,setReferenceTiming]=useState<{reference_duration?:number;reference_prompt?:string}>({});
  const [fittedTargets,setFittedTargets]=useState<Record<string,number>>({});
  const meter = profileMeters[durationKey];
  const tempo = meter?.tempo ?? (barOptions && values.bpm>0?String(values.bpm):DEFAULT_CLIP_BPM);
  const clipGoal=barOptions ? lengthMode==='fixed' && fittedTargets[durationKey] ? fittedTargets[durationKey] : estimateLength({...values,...referenceTiming},durationKey,1,abilities.max_duration) : undefined;
  const choices=barOptions?.filter(b=>{const secs=clipSeconds(b,tempo);return secs!==undefined&&secs<=abilities.max_duration;});
  const nearest=choices?.reduce<number|undefined>((best,b)=>best===undefined || Math.abs(clipSeconds(b,tempo)!-clipGoal!)<Math.abs(clipSeconds(best,tempo)!-clipGoal!)?b:best,undefined);
  const bars = barOptions?.includes(meter?.bars??-1) ? meter!.bars : nearest??barOptions?.[0];
  const clipDuration = bars === undefined ? undefined : clipSeconds(bars, tempo);
  const clipTooLong = clipDuration !== undefined && clipDuration > abilities.max_duration;
  const durationLabel = t(abilities.reference_audio ? "mulacover_maximum_duration" : selection?.provider === "magenta-realtime-2" ? "provider_recording_duration" : selection?.provider === "yue2" ? "provider_duration_limit" : "length");
  const directAce = Boolean(ace && (inferenceDraft.ace?.skip_lm || inferenceDraft.ace?.audio_codes?.trim()));
  const autoLyricsModel = abilities.advanced && !directAce ? selection?.language : undefined;
  const sourceProvider = reuse?.song.params.model_selection?.provider ?? reuse?.song.params.generation_profile?.provider ?? "ace-step";
  const sourceCodes = sourceProvider === "ace-step" ? reuse?.song.result_meta?.audio_codes : undefined;
  const lyricsModes = allowedLyricsModes(abilities, Boolean(autoLyricsModel));
  const lyricsMode = resolveLyricsMode(values.lyricsMode, lyricsModes, abilities.lyrics_required);
  const instrumental = isInstrumentalMode(lyricsMode);
  const chooseMode=(value:LengthMode)=>{rememberMode(value);setLengthMode(value);};
  const text=modeLabels[language]||modeLabels.en;
  const fixedTargetMin=barOptions||abilities.min_duration===abilities.max_duration?1:durationBounds.min_duration;
  const manual = clipDuration ?? boundedDuration(fixedProfile || extendedDuration ? profileDurations[durationKey] ?? modelDuration ?? values.duration : values.duration, durationBounds);
  const planned=estimateLength({...values,instrumental,lyrics:lyricsMode==='custom'?values.lyrics:'',...referenceTiming},durationKey,durationBounds.min_duration,durationBounds.max_duration);
  const fitted=barOptions||abilities.min_duration===abilities.max_duration;
  const target=lengthMode==='auto'?(clipDuration??planned):Math.round(fitted?fittedTargets[durationKey]??manual:manual);
  const duration=clipDuration??boundedDuration(fitted?manual:target,durationBounds);
  const modeSelect=<select aria-label={text[0]} value={lengthMode} onChange={e=>chooseMode(e.target.value as LengthMode)}><option value="auto">{text[1]}</option><option value="fixed">{text[2]}</option></select>;
  const lengthControl=<div className="field sioni-panel-duration"><div className="sioni-duration-heading"><span className="lbl">{durationLabel}</span>{modeSelect}</div>{lengthMode==='fixed'?<Slider name="duration" label={durationLabel} value={target} min={fixedTargetMin} max={durationBounds.max_duration} step={1} format="duration" onChange={v=>fitted?setFittedTargets(old=>({...old,[durationKey]:v})):changeDuration(v)}/>:<span className="small">{text[3]} · {clock(Math.round(target))}</span>}</div>;
  const incompatibleLongAce = ace && duration > abilities.max_duration
    && ((inferenceDraft.ace?.output_format ?? "wav16") !== "wav16" || Boolean(inferenceDraft.ace?.audio_codes?.trim()));
  const inferenceError = incompatibleLongAce
    ? language === "de" ? "Für längere ACE-Step-Songs wähle WAV16 und lasse die Audio-Codes leer." :
      "For longer ACE-Step songs, choose WAV16 and leave audio codes empty."
    : inferenceProblem(selection, inferenceDraft, language, Boolean(reference?.file));
  const seed = values.seed === "" ? -1 : Number(values.seed);
  const randomSeed = seed === -1;
  const selectedVariants = fixedProfile ? profileVariants[durationKey] ?? 1 : values.variants;
  const variants = randomSeed ? Math.min(selectedVariants, RANDOM_SEED_VARIANT_LIMIT) : 1;
  const generateLabel = midi
    ? (variants > 1 ? `${variants}× ${t("midi_generate")}` : t("midi_generate"))
    : (variants > 1 ? t("generate_n", variants) : t("generate"));
  const yue2Problem = yue2 ? yue2OptionsError(yue2Options, instrumental) : undefined;
  const available = policy?.available !== false && (!fixedProfile || Boolean(policy?.capabilities));
  const hasDescription = hasGenerationText(values.prompt, values.style);
  const autoPrompt = abilities.prompt && !midi && !barOptions && !minimax;
  const incomplete = (!autoPrompt && !hasDescription) || (barOptions && (clipDuration === undefined || clipTooLong)) ||
    missingCustomLyrics(lyricsMode, values.lyrics) ||
    (abilities.reference_audio && (!reference?.file || !reference.approved || reference.picking));
  useEffect(() => {
    if (queued !== null && queue.isSuccess && !queue.isFetching && queue.data.queued === 0) setQueued(null);
  }, [queued, queue.isSuccess, queue.isFetching, queue.data]);
  const queuedCount = queued === null ? null : queue.data?.queued ?? queued;
  const form = useRef<HTMLFormElement>(null), submitting = useRef(false), hasReady = useRef(false);
  const readyCallback = useRef(onReady); readyCallback.current = onReady;
  const update = useCallback((patch: Partial<FormValues>) => setValues(current => ({ ...current, ...patch })), [setValues]);
  function updateVariants(count: number) {
    if (fixedProfile) setProfileVariants(current => ({ ...current, [durationKey]: count }));
    else update({ variants: count });
  }
  const health = useQuery({ ...healthQuery(client), enabled: false });
  const observed = health.isError ? undefined : health.data?.backend_status;
  const evidence = observed?.state === "running" && observed.synthesis.state === "confirmed" ? observed.synthesis.backend === "cpu" ? "cpu" : ["cuda", "vulkan", "metal"].includes(observed.synthesis.backend) ? "gpu" : undefined : undefined;
  const device = policy?.probed_backend !== undefined && policyUpdatedAt >= health.dataUpdatedAt ? policy.backend : evidence ?? policy?.probed_backend ?? policy?.backend ?? "unknown";
  const risk = abilities.advanced && device !== "gpu" && inferenceSteps >= 30;
  useEffect(() => { if (ready && !hasReady.current) { hasReady.current = true; readyCallback.current?.(); } }, [ready]);
  useEffect(() => { onPreferencesFlush?.(flush); }, [onPreferencesFlush, flush]);
  const source=useRef<Generation["analysis_source"]>(undefined);
  const reused = useRef<number | null>(null), analyzed = useRef<number | null>(null), recommended = useRef<number | null>(null);
  useEffect(() => {
    if (!reuse || !ready || reused.current === reuse.revision) return;
    reused.current = reuse.revision;
    source.current=reuse.song.params.analysis_source;
    setReferenceTiming({});
    const savedProfile = reuse.song.params.model_selection;
    if (savedProfile?.provider === "yue2") {
      setYue2Options(reusedYue2Options(reuse.song.params.yue2, reuse.song.result_meta));
    }
    const savedReference = reuse.song.params.reference_audio;
    const savedExtended = Boolean(reuse.song.params.ignore_recommended_duration && savedProfile);
    setExtendedProfile(savedExtended && savedProfile ? profileKey(savedProfile) : null);
    restoreReference?.(savedProfile, savedReference);
    if (savedProfile) onSelectionChange?.(savedProfile);
    const next = songValues(reuse.song, savedProfile ?? selection);
    if (savedProfile) {
      const key = profileKey(savedProfile);
      const draft = restoreModelInference(reuse.song.params, savedProfile);
      setProfileInference(current => ({ ...current, [key]: draft }));
      setProfileVariants(current => ({ ...current, [key]: reuse.song.params.variants ?? 1 }));
    }
    if (savedProfile && (savedExtended || !savedProfile.language || reuse.song.params.bars !== undefined || reuse.song.output_kind === "midi")) {
      const { bars, bpm, duration } = reuse.song.params;
      const key = profileKey(savedProfile);
      if (bars !== undefined && bpm !== undefined) {
        setProfileMeters(current => ({ ...current, [key]: { bars, tempo: String(bpm) } }));
      } else if (duration && reuse.song.output_kind !== "midi") {
        setProfileDurations(current => ({ ...current, [key]: duration }));
      }
      setValues(current => ({ ...next, ...numericValues(current) }));
    } else setValues(next);
    setLyricsOpen(next.lyricsMode !== "instrumental"); setAdvancedOpen(true);
    form.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [reuse, ready, selection, onSelectionChange, setValues, restoreReference]);
  useEffect(() => {
    if (!analysis || !ready || analyzed.current === analysis.revision) return;
    analyzed.current = analysis.revision;
    const v=analysis.values;
    source.current=v.analysis_source as Generation["analysis_source"];
    const refSeconds=Number(v.duration);
    setReferenceTiming({reference_duration:!analysis.microphone && Number.isFinite(refSeconds) && refSeconds>0 ? refSeconds : undefined,reference_prompt:referencePrompt(v,selection?.provider)});
    setValues(current=>{const parsed=analyzedValues(current,v,Boolean(analysis.microphone));
      return {...parsed,prompt:referencePrompt(v,selection?.provider)||current.prompt,duration:current.duration,lyrics:current.lyrics,
        lyricsMode:v._sioni_basis==='signal'||current.lyrics.trim()?current.lyricsMode:parsed.lyricsMode,
        style:selection?.provider==='yue2'?analyzedYue2Style(current.style,v):parsed.style};});
  }, [abilities.analysis, analysis, ready, selection?.provider, setValues]);
  useEffect(() => {
    if (!recommendedSteps || !ready || recommended.current === recommendedSteps.revision) return;
    recommended.current = recommendedSteps.revision;
    update({ inference_steps: Math.max(1, Math.min(200, recommendedSteps.steps)) });
  }, [recommendedSteps, ready, update]);
  function changeDuration(duration: number) {
    if (fixedProfile || extendedDuration) setProfileDurations(current => ({ ...current, [durationKey]: duration }));
    else update({ duration });
  }
  function changeMeter(bars: number, tempo: string) {
    setProfileMeters(current => ({ ...current, [durationKey]: { bars, tempo } }));
  }
  function changeInference(patch: ModelInferenceDraft) {
    setProfileInference(current => ({ ...current, [durationKey]: { ...current[durationKey], ...patch } }));
  }
  function changeAdvanced(patch: Partial<FormValues>) {
    const { inference_steps, cfg_scale, ...common } = patch;
    if (cfg_scale !== undefined) changeInference({ cfg_scale });
    if (inference_steps !== undefined) {
      if (abilities.advanced) update({ inference_steps });
      else changeInference({ inference_steps });
    }
    if (Object.keys(common).length) update(common);
  }
  function restoreDefaults() {
    setProfileInference(current => ({ ...current, [durationKey]: {} }));
    setProfileVariants(current => ({ ...current, [durationKey]: 1 }));
    setProfileDurations(current => ({ ...current, [durationKey]: modelDuration ?? policy?.defaults.duration ?? 90 }));
    setProfileMeters(current => {
      const next = { ...current };
      delete next[durationKey];
      return next;
    });
    setExtendedProfile(null);
    if (yue2) setYue2Options({});
    source.current=undefined;
    setReferenceTiming({});
    if (!fixedProfile) reset();
    update({ seed: "", keyscale: "", timesignature: "", vocal_language: "en" });
  }
  async function submit() {
    if (!ready || !available || incomplete || yue2Problem || inferenceError || settingsBlocked || admission.busy || submitting.current) return;
    if (!modelAllowed) { setError(new Error("expert_mode_required")); return; }
    submitting.current = true; setError(null); setQueued(null);
    const request: Generation = {
      analysis_source: source.current,
      model_selection: selection ?? undefined, folder_id: folderId && folderId !== "none" ? folderId : null,
      title: values.title, instrumental: abilities.instrumental && instrumental,
      keep_caption: ace ? inferenceDraft.keep_caption ?? true : true, seed, variants,
      prompt: values.prompt, style: values.style,
    };
    if (abilities.reference_audio && reference?.file) request.reference_audio = reference.file.id;
    if (yue2 && Object.values(yue2Options).some(value => value !== undefined)) request.yue2 = yue2Options;
    if (!midi) Object.assign(request, { lyrics: lyricsMode === "custom" ? values.lyrics : "", duration, duration_mode:lengthMode,target_seconds:Math.round(target) });
    if (extendedDuration) request.ignore_recommended_duration = true;
    if (autoPrompt && !hasDescription) {
      request.prompt = randomPrompt(instrumental);
      update({ prompt: request.prompt, generated: true });
    }
    if (bars !== undefined) {
      request.bars = bars;
      request.bpm = Number(tempo);
    } else if (abilities.bpm) request.bpm = values.bpm;
    if (abilities.advanced) Object.assign(request, {
      inference_steps: values.inference_steps, lm_temperature: values.lm_temperature, keyscale: keyscaleForRequest(values.keyscale),
      timesignature: values.timesignature, vocal_language: instrumental ? "" : values.vocal_language,
    });
    if (stepsRange) request.inference_steps = inferenceSteps;
    if (cfgRange && cfgScale !== undefined) request.cfg_scale = cfgScale;
    Object.assign(request, modelInferenceOptions(selection, inferenceDraft));
    try { const result = await admission.start(applyLeadVoice(request), undefined, () => update({ inference_steps: 30 })); if (result) setQueued(result.ids.length); }
    catch (cause) { setError(cause); }
    finally { submitting.current = false; }
  }
  useEffect(() => {
    const hotkey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === "KeyG") { event.preventDefault(); if (!settingsBlocked) form.current?.requestSubmit(); }
    };
    document.addEventListener("keydown", hotkey); return () => document.removeEventListener("keydown", hotkey);
  }, [settingsBlocked]);
  const errorText = error instanceof Error ? error.message : String(error);
  const displayedError = errorText.startsWith("mulacover_reference_") ? t(errorText) : errorText.startsWith("yue2_") ? yue2ErrorText(errorText, language) : modelErrorText(error, t);
  const styleLabel = abilities.style_description ? "provider_style_description" : abilities.prompt || abilities.reference_audio ? "style" : "provider_style_tags";
  const styleHint = abilities.style_description ? "provider_style_description_hint" : abilities.reference_audio ? "mulacover_style_hint" : abilities.prompt ? "style_tip" : "provider_style_hint";
  return <form id="genForm" ref={form} onSubmit={event => { event.preventDefault(); void submit(); }} onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault(); }} aria-busy={!ready || admission.busy}>
    <fieldset disabled={!ready} className="generation-fields">
      {midi && <h3 className="col-title">{t("midi_mode")}</h3>}
      {minimax && <strong>MiniMax-Music3</strong>}
      <GenerationTitleField id="generation-title" diceId="titleDice" value={values.title} onChange={title => update({ title })} />
      <GenerationPromptField id="generation-prompt" diceId="diceBtn" label={promptLabel}
        title={midi || minimax || barOptions ? undefined : t("prompt_tip")}
        hint={promptHint}
        value={values.prompt} rows={midi || minimax ? 3 : 2}
        placeholder={barOptions ? t("clip_description_example") : minimax ? t("minimax_music3_prompt_placeholder") : midi ? t("midi_prompt_placeholder") : autoPrompt && !hasGenerationText(values.style) ? t("prompt_ph") : undefined}
        generated={values.generated} generatedId="promptGenerated"
        onChange={prompt => update({ prompt, generated: values.generated && prompt === values.prompt })}
        onRoll={() => update({ prompt: randomPrompt(instrumental), generated: true })} />
      <GenerationStyleField id="generation-style" diceId="styleDice" chipId="tagChips"
        label={t(styleLabel)} hint={t(styleHint)} descriptionId={autoPrompt ? "generation-prompt-hint" : undefined}
        value={values.style} onChange={style => update({ style })}
        onRoll={abilities.reference_audio ? undefined : () => update({ style: randomStyle(instrumental) })} />
      {["ace-step","heartmula","yue2","minimax-music3","stable-audio-3"].includes(selection?.provider ?? "") && !sfx &&
        <DirectionFields locale={language} style={values.style} onChange={style=>update({style})} vocal={abilities.lyrics && !instrumental}/>}
      {barOptions && bars !== undefined ? <>
        {lengthControl}
        <div className="clip-meter">
          <label className="field">
            <span className="lbl">{t("clip_bars")}</span>
            <select name="bars" value={bars} onChange={event => changeMeter(Number(event.target.value), tempo)}>
              {barOptions.map(count => <option key={count}>{count}</option>)}
            </select>
          </label>
          <InferenceSlider name="bpm" label="BPM" min={1} max={MAX_CLIP_BPM} defaultValue={Number(DEFAULT_CLIP_BPM)}
            value={Number(tempo)} onChange={bpm => changeMeter(bars, String(bpm))} />
        </div>
        <output className="small" aria-live="polite">
          {clipDuration !== undefined && t("clip_length", clipDuration.toLocaleString(language, { maximumFractionDigits: 3 }))}
          {clipTooLong && <span className="setup-error"> {t("clip_too_long", abilities.max_duration)}</span>}
        </output>
      </> : !midi && <>
        <div className="field">
          {lengthControl}
          {canExtend && <Switch className="duration-override" label={t("ignore_recommended_duration")} checked={extendedDuration}
            aria-describedby={extendedDuration ? "extended-duration-hint" : undefined}
            onChange={event => setExtendedProfile(event.target.checked ? durationKey : null)} />}
          {extendedDuration && <span className="small" id="extended-duration-hint">{t("extended_duration_hint")}</span>}
          {duration > 300 && <span className="small" id="lenHint" aria-live="polite">{t("len_long")}</span>}
        </div>
        {abilities.bpm && <div className="field"><span className="lbl" title={t("bpm_tip")}>BPM</span><Slider name="bpm" label="BPM" value={values.bpm} min={50} max={200} format="bpm" onChange={bpm => update({ bpm })} /></div>}
      </>}
      {lyricsModes.length > 0 && <LyricsFields values={values} update={update} mode={lyricsMode} modes={lyricsModes}
        provider={selection?.provider} autoModel={autoLyricsModel} vocalLanguage={abilities.advanced}
        open={lyricsOpen ?? abilities.lyrics_required} setOpen={setLyricsOpen} />}
      {hasAdvancedFields && <AdvancedFields values={{ ...values, inference_steps: inferenceSteps, cfg_scale: cfgScale }}
        update={changeAdvanced} risk={risk} open={advancedOpen} setOpen={setAdvancedOpen}
        steps={inferenceDraft.ace?.custom_timesteps ? undefined : abilities.advanced || stepsRange} cfg={cfgRange} extras={abilities.advanced}
        ace={ace ? { selection, draft: inferenceDraft, update: changeInference, reuseCodes: typeof sourceCodes === "string" ? sourceCodes : undefined } : undefined}>
        {!ace && <ModelInferenceFields selection={selection} draft={inferenceDraft} update={changeInference} />}
        {yue2 && <Yue2Fields embedded options={yue2Options} onChange={setYue2Options} language={language} />}
      </AdvancedFields>}
      {!abilities.advanced && <label className="field"><span className="lbl">{yue2 ? yue2Text(language).acousticSeed : "Seed"}</span><input name="seed" type="number" min={-1} max={abilities.max_seed ?? Number.MAX_SAFE_INTEGER} placeholder={t("seed_ph")} value={values.seed} onChange={event => update({ seed: event.target.value })} /></label>}
      <div className="genbar">
        {risk && <p id="cpuGenerationWarning" className="cpu-warning" role="status" aria-live="polite">{t(device === "cpu" ? "cpu_warning" : "cpu_unknown_warning")}</p>}
        {ready && !available && <p className="setup-error" role="status">{t(policy?.unavailable_reason || "provider_unavailable")}</p>}
        {yue2Problem && <p className="setup-error" role="status">{yue2ErrorText(yue2Problem, language)}</p>}
        {inferenceError && <p className="setup-error" role="alert">{inferenceError}</p>}
        <div className="field">
          {randomSeed && <span className="lbl" title={t("versions_tip")}>{t("versions")}</span>}
          <div className="genrow">
            {randomSeed && <Slider name="variants" label={t("versions")} title={t("versions_tip")} value={variants} min={1}
              max={RANDOM_SEED_VARIANT_LIMIT} onChange={updateVariants} />}
            <button type="submit" id="genBtn" className="aktion big" disabled={!ready || !available || incomplete || Boolean(yue2Problem || inferenceError) || admission.busy || settingsBlocked || !modelAllowed}>{generateLabel}</button>
          </div>
        </div>
        {(!fixedProfile || hasAdvancedFields) && <div className="form-preferences-actions"><button type="button" id="resetGenPreferences" className="sek" onClick={restoreDefaults}>{t("form_preferences_reset")}</button>{failed && <span id="genPreferencesError" className="small" role="status">{t("form_preferences_error")}</span>}</div>}
        {error !== null && <p className="setup-error" role="alert">{t("error")}: {displayedError}</p>}{queuedCount !== null && queuedCount > 0 && <p role="status" aria-live="polite">{t("an_queued", queuedCount)}</p>}
      </div>
    </fieldset>
  </form>;
}
