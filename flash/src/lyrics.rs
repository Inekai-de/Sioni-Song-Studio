//! Use the installed ACE language model only for a requested lyric draft.
//! No synthesis, downloads, model selection changes, listeners, or CPU fallback.
use super::render::Options;
use super::*;
include!("lm_catalog.rs");

impl Options {
    pub(super) fn wants_lyrics(&self) -> bool {
        !self.instrumental && self.auto_lyrics && self.lyrics.trim().is_empty()
    }
    pub(super) fn lyric_mode(&self) -> &'static str {
        if self.instrumental {
            "none"
        } else if self.auto_lyrics {
            "auto"
        } else {
            "manual"
        }
    }
    pub(super) fn voice_key(&self) -> &str {
        if self.instrumental || self.voice.is_empty() {
            "auto"
        } else {
            &self.voice
        }
    }
    pub(super) fn for_music(&self) -> String {
        let prefix = match self.voice_key() {
            "male" => "Male lead vocals. ",
            "female" => "Female lead vocals. ",
            _ => "",
        };
        format!("{prefix}{}", self.caption)
    }
}
const LANGS: [(&str, &str); 16] = [
    ("de", "German"),
    ("en", "English"),
    ("fr", "French"),
    ("it", "Italian"),
    ("es", "Spanish"),
    ("pt", "Portuguese"),
    ("zh", "Chinese"),
    ("ja", "Japanese"),
    ("ko", "Korean"),
    ("ru", "Russian"),
    ("nl", "Dutch"),
    ("pl", "Polish"),
    ("tr", "Turkish"),
    ("ar", "Arabic"),
    ("hi", "Hindi"),
    ("sv", "Swedish"),
];
fn lm_request(opt: &Options, name: &str) -> Value {
    let mut caption = opt.for_music();
    let mut req = json!({"lm_mode":"inspire","lm_model":name,"lm_batch_size":1,"seed":opt.seed,"lm_seed":opt.seed,"duration":opt.seconds,"lm_temperature":0.85});
    if let Some((_, language)) = LANGS.iter().find(|(code, _)| *code == opt.language) {
        caption = format!("A song with lyrics in {language}. {caption}");
        req["vocal_language"] = json!(language);
    } else {
        caption = format!("A song with vocals and lyrics. {caption}");
    }
    if !opt.title.trim().is_empty() {
        caption.push_str(&format!("\nSong title: {}", opt.title.trim()))
    }
    req["caption"] = json!(caption);
    req
}
fn validate_text(raw: &str, lang: &str) -> Result<String> {
    let s = raw.trim().replace("\r\n", "\n");
    let mut letters = 0;
    for line in s.lines().map(str::trim) {
        if line.starts_with('[') && line.ends_with(']') {
            continue;
        }
        letters += line.chars().filter(|c| c.is_alphabetic()).count();
    }
    if s.contains(['\0', '�'])
        || s.contains("<|")
        || letters < 8
        || s.chars().count() > 12000
        || s.eq_ignore_ascii_case("[instrumental]")
    {
        return Err("Kein verwendbarer Songtext. Bitte einen anderen Entwurf versuchen.".into());
    }
    if matches!(
        lang,
        "de" | "en" | "es" | "fr" | "it" | "pt" | "nl" | "pl" | "sv" | "tr"
    ) && s.chars().any(
        |c| matches!(c,'\u{3040}'..='\u{30ff}'|'\u{3400}'..='\u{9fff}'|'\u{ac00}'..='\u{d7af}'),
    ) {
        return Err(
            "Der Text enthält unerwartete Schriftzeichen. Bitte einen neuen Entwurf versuchen."
                .into(),
        );
    }
    Ok(s)
}
fn planned(text: &str, requested: u32) -> u32 {
    let mut lines = 0usize;
    let mut words = 0usize;
    for line in text.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('[') && line.ends_with(']') {
            continue;
        }
        lines += 1;
        words += line.split_whitespace().count();
    }
    let estimate = (lines as f64 * 5.2).max(words as f64 / 1.65) + 36.;
    (15 * (estimate / 15.).ceil() as u32)
        .max(requested)
        .clamp(180, 600)
}
impl Task<'_> {
    pub(super) fn lyric_model(&self) -> Option<&'static str> {
        let selected = self
            .con
            .query_row("SELECT value FROM settings WHERE key='lm_model'", [], |r| {
                r.get::<_, String>(0)
            })
            .ok()
            .and_then(|v| serde_json::from_str::<String>(&v).ok())
            .unwrap_or_default();
        let usable = |&(file, n): &(&str, u64)| {
            fs::symlink_metadata(self.models.join(file)).is_ok_and(|s| s.is_file() && s.len() == n)
        };
        LANG_MODELS
            .iter()
            .copied()
            .find(|p| p.0 == selected && usable(p))
            .or_else(|| LANG_MODELS.iter().copied().find(usable))
            .map(|p| p.0)
    }
    pub(super) fn write_lyrics(&self, opt: &mut Options) -> Result<&'static str> {
        if !opt.wants_lyrics() {
            return Err("Kein automatischer Songtext angefordert.".into());
        }
        let model=self.lyric_model().ok_or("Für automatische Texte fehlt ein vollständiges ACE-Step-Sprachmodell. Unter „Modelle & Geräte“ prüfen oder eigenen Text eingeben.")?;
        let exe = self.engine()?.join("ace-lm.exe");
        if !exe.is_file() {
            return Err("Der mitgelieferte ACE-Textgenerator fehlt.".into());
        }
        self.check()?;
        self.progress(json!({"state":"writing","lm":model}));
        let dir = tempfile::Builder::new()
            .prefix("flash-lyrics-")
            .tempdir_in(self.root)?;
        let folder = dir.path();
        let input = lm_request(opt, model);
        write_json(&folder.join("lyrics.json"), &input)?;
        let mut cmd = Command::new(exe);
        cmd.current_dir(folder)
            .arg("--models")
            .arg(&self.models)
            .args(["--request", "lyrics.json", "--device", "Vulkan0"]);
        // Inspire emits at most 2048 tokens. Reserve room for the prompt and
        // wrapper without allocating the full music-token cache for short drafts.
        let cache = match input["caption"].as_str().unwrap_or("").len() {
            0..=700 => "3072",
            701..=1700 => "4096",
            1701..=3700 => "6144",
            _ => "8192",
        };
        cmd.args(["--max-seq", cache]);
        let mut proc = Process::spawn(&mut cmd, true)?;
        let log = proc.child.stderr.take().ok_or("Textstatus fehlt")?;
        let (tx, rx) = std::sync::mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(log).lines().map_while(|r| r.ok()) {
                if let Some(n) = line
                    .strip_prefix("[LM-Phase1] Step ")
                    .and_then(|v| v.split(',').next())
                    .and_then(|v| v.parse::<u32>().ok())
                {
                    if tx.send(n).is_err() {
                        break;
                    }
                }
            }
        });
        let mut tokens = 0;
        let start = Instant::now();
        loop {
            self.check()?;
            if let Some(status) = proc.child.try_wait()? {
                if !status.success() {
                    return Err(format!("ACE konnte den Songtext auf Vulkan nicht erstellen ({status}). Sprachmodell und freien Grafikspeicher prüfen.").into());
                }
                break;
            }
            if start.elapsed() > Duration::from_secs(180) {
                return Err(
                    "Zeitlimit für Songtext erreicht. Es wurde keine Musik gestartet.".into(),
                );
            }
            if let Some(n) = rx.try_iter().last() {
                tokens = n
            }
            self.progress(json!({"state":"writing","lm":model,"tokens":tokens}));
            thread::sleep(Duration::from_millis(330));
        }
        drop(proc);
        self.check()?;
        let output = folder.join("lyrics0.json");
        if !fs::metadata(&output).is_ok_and(|m| m.is_file() && m.len() <= 1024 * 1024) {
            return Err("Der Textgenerator hat keinen nutzbaren Entwurf gespeichert.".into());
        }
        let result: Value = serde_json::from_slice(&fs::read(output)?)?;
        opt.lyrics = validate_text(result["lyrics"].as_str().unwrap_or_default(), &opt.language)?;
        if opt.automatic {
            opt.seconds = planned(&opt.lyrics, opt.seconds)
        }
        Ok(model)
    }
}
#[cfg(test)]
mod checks {
    use super::*;
    #[test]
    fn no_tags_only_or_script_spill() {
        assert!(validate_text("[Verse 1]\n[Chorus]", "en").is_err());
        assert!(validate_text("Echoes of our臓子 beats", "en").is_err());
        assert!(validate_text("Trag mich über die Brücke", "de").is_ok());
        assert!(validate_text("夜の街を駆け抜けて", "ja").is_ok());
        assert_eq!(planned("[Intro]\nHello world", 180), 180);
        assert_eq!(planned("hello", 231), 231);
        assert!(planned(&"Lichter in der Stadt\n".repeat(55), 180) > 300);
    }
}
