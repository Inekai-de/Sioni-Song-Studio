import {vocalSeconds} from "./vocal-duration";
import {meterText} from "./musical-meter";
/** Plan a musical duration using only information available before the render. */
export type LengthMode = 'auto' | 'fixed';
export type LengthInput = { prompt?: string; caption?: string; style?: string; lyrics?: string; instrumental?: boolean; reference_duration?:number; reference_prompt?:string; bpm?: number; timesignature?: string };
export const modeKey = 'sioni-song-length-mode-v1';
export const clock = (s: number) => `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
export function preferredMode(): LengthMode { try { return localStorage.getItem(modeKey)==='fixed'?'fixed':'auto'; } catch { return 'auto'; } }
export function rememberMode(mode: LengthMode) { try { localStorage.setItem(modeKey,mode); } catch {} }
export const modeLabels:Record<string,[string,string,string,string]>={de:['Längenmodus','Automatisch','Feste Länge','Geplant'],en:['Duration mode','Automatic','Fixed duration','Planned'],fr:['Mode de durée','Automatique','Durée fixe','Prévu'],es:['Modo de duración','Automática','Duración fija','Prevista'],it:['Modalità durata','Automatica','Durata fissa','Prevista'],pt:['Modo de duração','Automática','Duração fixa','Prevista']};
function explicitSeconds(text: string, copiedSeconds?: number): number | undefined {
  // Section cues and descriptions of a reference file are not instructions for total length.
  const partBefore = /(?:\b(?:at|ab|bei|from|bis|until|after|nach|max\.?|maximal|maximum|up to|bis zu)\s*|\b\d{1,2}:\d{2}\s*(?:[-–—→]|to|bis)\s*|\b(?:intro|outro|bridge|chorus|verse|refrain|strophe|instrumental break)\s*[:(–-]?\s*)$/i;
  const partAfter = /^\s*(?:[-–—→]\s*\d|(?:(?:long|lang(?:es|e|er|em|en)?|of)\s+)?(?:intro|outro|bridge|break|pause|silence|refrain|chorus)\b)/i;
  const duration = /\b(?:(\d{1,2}):([0-5]\d)\b|(\d+(?:[.,]\d+)?)\s*[- ]?\s*(?:(min(?:ute[ns]?|utes?|utos?|uti)?)\b(?:\s*(?:und|and|et|y|e)?\s*(\d{1,2})\s*(?:sek(?:unden?)?|sec(?:ond[se]?s?)?|segundos?|secondi|s)\b)?|(?:sek(?:unden?)?|sec(?:ond[se]?s?)?|segundos?|secondi|s)\b))/gi;
  for (const hit of text.matchAll(duration)) {
    if (partBefore.test(text.slice(0, hit.index)) || partAfter.test(text.slice(hit.index! + hit[0].length))) continue;
    const value = Number((hit[1] || hit[3]).replace(',', '.'));
    const seconds = hit[1] ? value * 60 + Number(hit[2]) : hit[4] ? value * 60 + Number(hit[5] || 0) : value;
    if (seconds > 0 && !(copiedSeconds && Math.abs(seconds - copiedSeconds) <= 1)) return seconds;
  }
}

export function estimateLength(input: LengthInput, profile: string, min: number, max: number): number {
  const text = [input.prompt, input.caption, input.style].filter(Boolean).join(' ').toLowerCase();
  const limit = (seconds: number) => Math.max(min, Math.min(max, Math.round(seconds)));
  // A reference analysis may describe the original song's running time in prose.
  // Duration instructions added by the user still apply to the new piece.
  const referencePrompt = input.reference_prompt?.trim().toLowerCase();
  const containsReference = Boolean(referencePrompt && text.includes(referencePrompt));
  const durationText = containsReference ? text.split(referencePrompt!).join(' ') : text;
  // Older drafts only stored the source duration. Do not treat it as a new request
  // if it also appears in their description, or survives a partial edit.
  const reference = Number(input.reference_duration);
  const explicit = explicitSeconds(durationText, containsReference ? undefined : reference);
  if (explicit !== undefined) return limit(explicit);

  const writtenTempo = Number(text.match(/\b(\d{2,3})\s*bpm\b/)?.[1]);
  const stable = profile.includes('stable-audio');
  const tempo = stable ? writtenTempo || Number(input.bpm) : Number(input.bpm) || writtenTempo;
  const defaultTempo = /ambient|ruhig|calm|ballad|medita/.test(text) ? 76 : 106;
  const bpm = Number.isFinite(tempo) && tempo >= 30 && tempo <= 300 ? tempo : defaultTempo;
  const writtenMeter = text.match(/\b\d{1,2}\s*\/\s*[48]\b/)?.[0];
  const signature = meterText(stable ? writtenMeter || input.timesignature : input.timesignature || writtenMeter) || '4/4';
  const [numerator, denominator] = signature.split('/').map(Number);
  const beats = numerator > 0 && numerator <= 12 ? numerator : 4;
  const beatsPerBar = denominator === 8 && beats >= 6 && beats % 3 === 0 ? beats / 3 : beats;
  const barSeconds = beatsPerBar * 60 / bpm;
  const lyrics = input.instrumental ? '' : String(input.lyrics || '').trim();
  if (!input.instrumental && /ace[-_]?step/i.test(profile)) {
    return limit(vocalSeconds(lyrics, bpm, beatsPerBar, text));
  }
  const counts = lyrics.split(/\r?\n/).filter(s => !/^\s*\[.*\]\s*$/.test(s))
    .map(line => (line.match(/[\p{L}\p{N}]+/gu) || []).length).filter(Boolean);

  let bars: number;
  if (counts.length) {
    const sections = (lyrics.match(/^\s*\[[^\]]+\]/gm) || []).length;
    bars = 8 + Math.max(0, sections - 1) * 2 + counts.reduce((sum, n) => sum + Math.ceil(n / 5), 0);
    bars = Math.ceil(bars / 4) * 4;
  } else {
    if (/small-sfx|audio[-_]gen/.test(profile) || /\b(sfx|sound effect|geräusch|bruitage|impact|whoosh)\b/.test(text)) return limit(6);
    if (/jingle|stinger|logo|one.shot/.test(text)) return limit(4 * barSeconds);
    if (/sample|\bloop\b|small-music/.test(profile + ' ' + text)) return limit(8 * barSeconds);
    bars = /trailer|teaser/.test(text) ? 28 : /ambient|ambiente|meditat|soundscape/.test(text) ? 84 :
      /epic|episch|symphon|orchestral|cinema|suite/.test(text) ? 80 : 64;
    if (/\b(intro|ouvertüre)\b/.test(text) && /\b(bridge|mittelteil)\b/.test(text) && /\b(outro|finale)\b/.test(text)) bars += 16;
  }

  let seconds = bars * barSeconds;
  if (Number.isFinite(reference) && reference > 0) {
    // Use the reference as a cue to pacing. A ten-minute source must not turn a trailer
    // into a ten-minute track. Short forms above keep their own musical phrase length.
    const influence = Math.min(seconds * .15, Math.abs(reference - seconds) * .2);
    seconds += Math.sign(reference - seconds) * influence;
  }
  // Taper long estimates smoothly as the model limit approaches. Hard-clipping them
  // would give every slow or elaborate arrangement the exact same maximum duration.
  const knee = max * .72;
  if (seconds > knee) {
    const headroom = max - knee, excess = seconds - knee;
    seconds = knee + headroom * (excess / (headroom + excess));
  }
  return limit(seconds);
}
