//! Titles usable even when the optional language model is unavailable.
fn tokens(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_alphabetic() && c != '\'' && c != '’')
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect()
}
fn contains(words: &[String], choices: &str) -> bool {
    choices
        .split_whitespace()
        .any(|key| words.iter().any(|w| w == key))
}
pub(super) fn explicit(prompt: &str) -> Option<String> {
    for line in prompt.lines() {
        let Some((label, rest)) = line.trim().split_once(':') else {
            continue;
        };
        if !matches!(
            label.trim().to_lowercase().as_str(),
            "titel" | "title" | "título" | "titre" | "titolo" | "songtitel" | "song title"
        ) {
            continue;
        }
        let text = rest.trim();
        let value = match text.chars().next() {
            Some(open @ ('"' | '„' | '“' | '«')) => text[open.len_utf8()..]
                .split(['"', '“', '”', '»'])
                .next()
                .unwrap_or(""),
            _ => text.split(['|', ';']).next().unwrap_or(""),
        }
        .trim();
        if !value.is_empty()
            && value.chars().count() <= 100
            && value.chars().any(char::is_alphabetic)
        {
            return Some(value.to_owned());
        }
    }
    None
}
pub(super) fn language(prompt: &str, locale: &str) -> String {
    let v = tokens(prompt);
    let hints = [
        (
            "de",
            "der die das ein eine aus mit bei zwischen und ohne für klavier ruhiges episches",
        ),
        (
            "en",
            "the with from beyond beneath through a an and no quiet drums strings",
        ),
        ("fr", "dans une avec sous entre les des sans aux"),
        ("es", "una con desde entre los las sin del cielo"),
        ("it", "una con nella sotto gli delle senza"),
        ("pt", "uma com dos das entre sem pela para"),
    ];
    let mut scores: Vec<_> = hints
        .iter()
        .map(|(lang, h)| {
            (
                v.iter()
                    .filter(|w| h.split_whitespace().any(|hint| hint == w.as_str()))
                    .count(),
                *lang,
            )
        })
        .collect();
    scores.sort_by(|a, b| b.0.cmp(&a.0));
    if scores[0].0 > 0 && scores[0].0 > scores[1].0 {
        scores[0].1.to_string()
    } else {
        locale.split(['-', '_']).next().unwrap_or("en").to_string()
    }
}
fn heading(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}
pub(super) fn fallback(prompt: &str, lang: &str) -> String {
    if let Some(title) = explicit(prompt) {
        return title;
    }
    let v = tokens(prompt);
    if matches!(lang, "de" | "en") {
        let de = lang == "de";
        let scenes=[
            ("raum raumschiff raumsonde orbit sternenschiff spacecraft spaceship orbit planet planeten", "sonne sonnenlicht morgenlicht sonnenaufgang sun sunrise sunlight dawn", "Erstes Licht im Orbit","First Light in Orbit"),
            ("bahnhof bahnsteig zug station platform train railway", "nacht mitternacht midnight night last letzte letzten", "Nachts am Gleis","The Midnight Platform"),
            ("regen regentropfen rain raindrops", "fenster scheibe fensterscheibe window windowpane windows", "Regen am Fenster","Rain on the Windowpane"),
            ("meer küste ozean ocean coast sea", "nebel nebelig mist fog", "Küste im Nebel","Coast in the Mist"),
            ("wald wipfel bäume forest trees woods", "wind sturm storm wind", "Wind in den Wipfeln","Wind Through the Trees"),
        ];
        for (one, two, german, english) in scenes {
            if contains(&v, one) && contains(&v, two) {
                return (if de { german } else { english }).into();
            }
        }
    }
    // Preserve a concrete location, image or short phrase in the author's own language.
    let technical="bpm hz khz db instrumental instrumentalstück instrumentalpiece cinematic episch episches epic langsam slow moderato tempo bpm vocals gesang piano klavier synth synths strings streicher drums bass cello stereo score cinematic soundtrack chorus refrain intro outro reverb instrumentalstück takt minor major moll dur sample track beat bpm generate generiere erstelle create compose komposition song stück piece musik music atmosphärisch atmospheric synthwave arrangement cinematic";
    let connectors="am im unter über vor hinter zwischen jenseits durch an beneath beyond under through over above inside beside at sous dans bajo sobre entre nel nella oltre sob em";
    let mut best: Option<(i32, String)> = None;
    for clause in prompt.split(['.', '!', '?', ',', ';', ':', '\n', '|', '/', '–', '—']) {
        let words: Vec<&str> = clause
            .split_whitespace()
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != '\''))
            .filter(|w| !w.is_empty())
            .collect();
        if words.is_empty() {
            continue;
        }
        let lower: Vec<_> = words.iter().map(|w| w.to_lowercase()).collect();
        let start = lower
            .iter()
            .position(|w| connectors.split_whitespace().any(|p| p == w));
        let offset = start.unwrap_or(0);
        let fragment = &words[offset..];
        if !(2..=7).contains(&fragment.len())
            || fragment.iter().any(|w| w.chars().any(char::is_numeric))
        {
            continue;
        }
        let tech = lower[offset..]
            .iter()
            .any(|w| technical.split_whitespace().any(|p| p == w));
        if tech {
            continue;
        }
        let text = heading(&fragment.join(" "));
        if text.chars().count() > 68 || text.chars().count() < 4 {
            continue;
        }
        let score = if start.is_some() { 12 } else { 4 } - (fragment.len() as i32 - 4).abs();
        if best.as_ref().is_none_or(|(s, _)| score > *s) {
            best = Some((score, text));
        }
    }
    if let Some((_, title)) = best {
        return title;
    }
    if matches!(lang, "de" | "en") {
        let de = lang == "de";
        let instruments = [
            ("klavier piano", "Klavier", "Piano"),
            ("cello violoncello", "Cello", "Cello"),
            ("gitarren gitarre guitar guitars", "Gitarre", "Guitar"),
            ("violine geige violin", "Violine", "Violin"),
            ("streicher strings", "Streicher", "Strings"),
            (
                "synth synths synthwave synthesizer",
                "Synthesizer",
                "Synthesizer",
            ),
            ("flöte flute", "Flöte", "Flute"),
            ("orgel organ", "Orgel", "Organ"),
            ("drums schlagzeug percussion", "Schlagzeug", "Percussion"),
        ];
        if let Some((_, g, e)) = instruments.iter().find(|(words, _, _)| contains(&v, words)) {
            let nocturne = contains(
                &v,
                "ruhig ruhiges leise still calm quiet nocturne night nacht",
            );
            return match (de, nocturne) {
                (true, true) => format!("Nocturne für {g}"),
                (true, false) => format!("Etüde für {g}"),
                (false, true) => format!("Nocturne for {e}"),
                (false, false) => format!("Study for {e}"),
            };
        }
    }
    if matches!(lang, "de" | "en") {
        let de = lang == "de";
        for (words, g, e) in [
            (
                "ambient ambiente atmospheric atmosphärisch",
                "Schwebendes Licht",
                "Suspended Light",
            ),
            (
                "cinematic episch episches epic futuristisch futuristic",
                "Hinter dem Horizont",
                "Beyond the Horizon",
            ),
        ] {
            if contains(&v, words) {
                return (if de { g } else { e }).into();
            }
        }
    }
    // A very short description can itself be the most faithful title.
    let first = prompt
        .split(['.', '\n', ';', ':', '|'])
        .find(|s| !s.trim().is_empty())
        .unwrap_or("")
        .trim();
    let short = first
        .split_whitespace()
        .take(5)
        .collect::<Vec<_>>()
        .join(" ");
    if v.iter()
        .any(|w| !technical.split_whitespace().any(|t| t == w))
        && short.chars().any(char::is_alphabetic)
    {
        heading(&short.chars().take(65).collect::<String>())
    } else {
        match lang {
            "de" => "Ohne Worte",
            "fr" => "Sans paroles",
            "es" => "Sin palabras",
            "it" => "Senza parole",
            "pt" => "Sem palavras",
            _ => "Without Words",
        }
        .into()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scene_language_and_named_titles() {
        assert_eq!(
            explicit("Titel: „Der vierte Ton“\n96 BPM.").as_deref(),
            Some("Der vierte Ton")
        );
        let de = "Ein Raumschiff tritt aus dem Schatten und sieht die Sonne. 96 BPM.";
        assert_eq!(language(de, "en"), "de");
        assert_eq!(fallback(de, "de"), "Erstes Licht im Orbit");
        assert_eq!(
            fallback("An empty train station at midnight, 4/4", "en"),
            "The Midnight Platform"
        );
        assert_eq!(
            fallback("Unter den alten Zedern. Sanfte Streicher, 70 BPM.", "de"),
            "Unter den alten Zedern"
        );
        assert_eq!(
            fallback("Sous les ponts de Paris. Piano.", "fr"),
            "Sous les ponts de Paris"
        );
        assert_eq!(
            fallback("Ruhiges Klavier, 85 BPM.", "de"),
            "Nocturne für Klavier"
        );
    }
}
