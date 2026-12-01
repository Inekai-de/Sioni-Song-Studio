// The engine's variant letter is job metadata. Song names and sung lines use their own fields.
export function songTitle(song, shortCaption = false) {
  if (!song) return "";
  if (song.title) return song.title;
  const caption = song.caption || "";
  return (shortCaption ? caption.split(",").slice(0, 3).join(",") : caption) || song.id || "";
}

export function cleanGeneratedTitleTag(text, song) {
  const requested = song?.params?.lyrics;
  if (!song?.letter || typeof text !== "string" || text === requested || !/^\[ti:/im.test(text)) return text;
  const title = songTitle(song);
  const oldTag = title + " " + song.letter;
  const titleLine = /^(\[ti:[ \t]*)([^\]\r\n]*?)([ \t]*\][ \t]*)$/gim;
  // The engine may change other lines or line endings while keeping the author's title tag.
  if (typeof requested === "string" && requested.includes(oldTag)) {
    for (const match of requested.matchAll(titleLine)) if (match[2] === oldTag) return text;
  }
  return text.replace(titleLine,
    (line, start, value, end) => value === oldTag ? start + title + end : line);
}

export function songLyrics(song) {
  if (!song || song.params?.instrumental === true) return "";
  const requested = song.params?.lyrics;
  for (const text of [song.result_meta?.lyrics, song.lyrics, requested]) {
    if (typeof text !== "string" || !text.replace(/\[[^\]]*\]/g, "").trim()) continue;
    // A heading typed by the author is part of the input, even if it matches a variant name.
    return cleanGeneratedTitleTag(text, song);
  }
  return "";
}

function downloadLyrics(text, fileName) {
  const url = URL.createObjectURL(new Blob([text], {type:"text/plain;charset=utf-8"}));
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // WebView2 consumes the object URL asynchronously.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

export async function saveLyricsText(text, fileName, description) {
  if (typeof window.showSaveFilePicker !== "function") return downloadLyrics(text, fileName);
  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName: fileName, id: "sioni-lyrics", startIn: "music",
      types: [{description, accept: {"text/plain": [".txt"]}}]
    });
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (error?.name === "SecurityError" || error?.name === "NotSupportedError") return downloadLyrics(text, fileName);
    throw error;
  }
  const writer = await handle.createWritable();
  try {
    await writer.write(text);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}
