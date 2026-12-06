type SongSection = { name: string; repetitions: number; bars: number };

const eastAsian = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const vowels = /[aeiouyäöüàáâèéêëìíîïòóôùúûœаеёиоуыэюя]+/gi;

function sungLine(line: string) {
  const characters = (line.match(eastAsian) || []).length;
  const words = line.replace(eastAsian, " ").match(/[\p{L}\p{N}]+/gu) || [];
  const syllables = words.reduce((sum, word) => sum + Math.max(1, (word.match(vowels) || []).length), characters);
  return { words: words.length, syllables };
}

function sectionHeader(label: string): SongSection {
  const repeat = /(?:[x×]\s*(\d+)|(\d+)\s*[x×])/i;
  const repetitions = Number(label.match(repeat)?.slice(1).find(Boolean)) || 1;
  const name = label.replace(repeat, "").replace(/\b(?:repeat(?:ed)?|wiederholen)\b|\d+/gi, "").trim().toLowerCase();
  return { name, repetitions: Math.min(16, Math.max(1, repetitions)), bars: 0 };
}

/** Estimate the arrangement without generating or changing any words. */
export function vocalSeconds(lyrics: string, bpm: number, beatsPerBar: number, description: string) {
  const barSeconds = beatsPerBar * 60 / bpm;
  const phraseSeconds = 4 * barSeconds;
  const shortForm = /\b(jingle|stinger|one[- ]shot|snippet|kurztest|teaser|werbespot|preview)\b/i.test(description);
  const rap = /\b(rap|hip[- ]?hop|spoken word)\b/i.test(description);
  const ballad = /ballad|getragen|slow vocal|langsamer gesang/i.test(description);
  const syllablesPerBeat = rap ? 2.6 : ballad ? 1.15 : 1.65;
  const minimum = shortForm ? 0 : Math.ceil(150 / phraseSeconds) * phraseSeconds;
  const sections: SongSection[] = [sectionHeader("")];
  let section = sections[0];
  let lastCue = 0;
  let hasVoice = false;
  for (const raw of lyrics.split(/\r?\n/)) {
    const line = raw.replace(/\[(\d{1,2}):([0-5]\d)(?:[.,]\d+)?\]/g, (_, minutes, seconds) => {
      lastCue = Math.max(lastCue, 60 * Number(minutes) + Number(seconds));
      return "";
    }).trim();
    if (!line) continue;
    const tag = line.match(/^\[([^\]]+)\]$/);
    if (tag) {
      if (/^(?:ti|ar|al|by|offset|length):/i.test(tag[1])) continue;
      section = sectionHeader(tag[1]);
      sections.push(section);
      continue;
    }
    const { words, syllables } = sungLine(line);
    if (!syllables) continue;
    hasVoice = true;
    const sungBeats = Math.max(syllables / syllablesPerBeat, words / (rap ? 2 : 1.35));
    const breath = rap ? 0.5 : 1;
    // Keep room for audible phrasing at double-time tempos and in two-beat bars.
    const minPhraseBeats = Math.max(rap ? 4 : 8, (rap ? 1.5 : 3.2) * bpm / 60);
    section.bars += Math.ceil(Math.max(minPhraseBeats, sungBeats + breath) / beatsPerBar);
  }
  if (!hasVoice) {
    if (shortForm) return phraseSeconds;
    // Simple mode has no lyrics yet. Reserve a verse/chorus arrangement at the selected pulse.
    const solo = /\b(solo|interlude|zwischenspiel|instrumental break)\b/i.test(description);
    const finalChorus = /\b(final chorus|double chorus|doppelrefrain|schlussrefrain)\b/i.test(description);
    const extended = /\b(epic|episch\w*|symphon\w*|progressive|long form)\b/i.test(description);
    const arrangementBeats = 320 + (solo ? 32 : 0) + (finalChorus ? 32 : 0) + (extended ? 32 : 0);
    const estimatedBars = Math.ceil(arrangementBeats / beatsPerBar / 4) * 4;
    return Math.max(minimum, estimatedBars * barSeconds, lastCue ? lastCue + 2 * barSeconds : 0);
  }
  const earlier = new Map<string, number>();
  let totalBars = shortForm ? 2 : 8;
  for (const part of sections) {
    let bars = part.bars;
    if (bars) {
      earlier.set(part.name, bars);
    } else if (/^(chorus|refrain|hook|pre[- ]chorus)$/.test(part.name)) {
      bars = earlier.get(part.name) || 0;
    } else if (/^(intro|outro|instrumental(?: break)?|solo|interlude|zwischenspiel)$/.test(part.name)) {
      bars = 4;
    }
    if (bars) totalBars += part.repetitions * bars + (shortForm ? 0 : 1);
  }
  return Math.max(Math.ceil(totalBars / 4) * phraseSeconds, minimum, lastCue ? lastCue + 2 * barSeconds : 0);
}
