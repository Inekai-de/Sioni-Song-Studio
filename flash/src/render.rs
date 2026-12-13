use super::*;
use models::Model;
#[derive(Deserialize, Debug)]
pub(crate) struct Options {
    pub(super) caption: String,
    #[serde(default)]
    pub(super) title: String,
    #[serde(default)]
    pub(super) lyrics: String,
    pub(super) language: String,
    #[serde(default)]
    pub(super) voice: String,
    #[serde(default, rename = "autoLyrics")]
    pub(super) auto_lyrics: bool,
    #[serde(default, rename = "titleLocale")]
    pub(super) locale: String,
    pub(super) instrumental: bool,
    pub(super) seconds: u32,
    pub(super) seed: u32,
    score: bool,
    steps: u32,
    #[serde(default)]
    pub(super) automatic: bool,
    folder: Option<String>,
    analysis: Option<Value>,
}
impl Options {
    pub(crate) fn validate(&self) -> Result<()> {
        if self.caption.trim().is_empty() {
            return Err("Die Musikbeschreibung fehlt.".into());
        }
        if !self.instrumental && self.lyrics.trim().is_empty() && !self.auto_lyrics {
            return Err("Für Gesang bitte den Songtext einfügen.".into());
        }
        if self.caption.chars().count() + self.lyrics.chars().count() > 4050
            || !matches!(self.voice.as_str(), "" | "auto" | "male" | "female")
            || self.title.chars().count() > 150
            || self.caption.contains('\0')
            || self.lyrics.contains('\0')
            || self.title.contains('\0')
        {
            return Err(
                "Beschreibung und Text dürfen zusammen höchstens 4050 Zeichen enthalten.".into(),
            );
        }
        if ![
            "auto", "de", "en", "it", "es", "fr", "pt", "zh", "ja", "ko", "ru", "nl", "pl", "tr",
            "ar", "hi", "sv",
        ]
        .contains(&self.language.as_str())
            || !(5..=600).contains(&self.seconds)
            || !(5..=30).contains(&self.steps)
        {
            return Err("Ungültige Einstellungen für ACE Music.".into());
        }
        Ok(())
    }
}
fn preview(dir: &Path) -> Result<PathBuf> {
    let raw = fs::read(dir.join("preview.raw"))?;
    if raw.len() > 15 * 48000 * 8 || raw.len() < 8 || raw.len() % 8 != 0 {
        return Err("Ungültige Vorschau".into());
    }
    let file = dir.join("preview.wav");
    let mut out = hound::WavWriter::create(
        &file,
        hound::WavSpec {
            channels: 2,
            sample_rate: 48000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    for bytes in raw.chunks_exact(4) {
        let f = f32::from_le_bytes(bytes.try_into()?);
        out.write_sample((f.clamp(-1., 1.) * 32767.) as i16)?
    }
    out.finalize()?;
    Ok(file)
}
fn wav_duration(file: &Path) -> Result<f64> {
    let wav = hound::WavReader::open(file)?;
    let spec = wav.spec();
    if spec.sample_rate != 48000
        || spec.channels != 2
        || spec.bits_per_sample != 24
        || wav.duration() < 3840
        || file.metadata()?.len() < wav.duration() as u64 * 6 + 44
    {
        return Err("Unvollständige Aufnahme. Kein Bibliothekseintrag angelegt.".into());
    }
    Ok(wav.duration() as f64 / 48000.)
}
fn configure(cmd: &mut Command, model: &Path, opt: &Options) {
    cmd.args(["--task", "gen", "--family", "ace_music", "--model"])
        .arg(model)
        .args([
            "--backend",
            "vulkan",
            "--threads",
            "4",
            "--mode",
            "streaming",
            "--text",
            "Sioni",
            "--out",
            "result.wav",
            "--out-format",
            "pcm24",
            "--seed",
        ])
        .arg(opt.seed.to_string());
    for (k, v) in [
        ("duration_sec", opt.seconds.to_string()),
        ("language", opt.language.clone()),
        ("generate_score", opt.score.to_string()),
        ("num_inference_steps", opt.steps.to_string()),
    ] {
        cmd.arg("--request-option").arg(format!("{k}={v}"));
    }
    cmd.args(["--session-option", "decoder_tile_frames=64"]);
    cmd.env("SIONI_FLASH_HOST", "1");
}
impl Task<'_> {
    pub(super) fn generate(&self, m: &Model, mut options: Options) -> Result<Value> {
        if options.instrumental {
            options.lyrics.clear();
            options.language = "auto".into()
        }
        options.validate()?;
        if self.con.query_row("SELECT EXISTS(SELECT 1 FROM songs WHERE status IN ('queued','running','sioni-fitting','sioni-queued','sioni-running'))",[],|row|row.get::<_,bool>(0))?{return Err("Eine andere Generierung läuft. Bitte nach ihrem Abschluss starten.".into())}
        let model = self.validated(m)?;
        if options.wants_lyrics() {
            let name = self.write_lyrics(&mut options)?;
            self.check()?;
            if options.caption.chars().count() + options.lyrics.chars().count() > 4050 {
                // Preserve both inputs and let the author edit before rendering.
                return Ok(json!({"draft":options.lyrics,"overflow":true,"model":name}));
            }
        }
        options.validate()?;
        self.check()?;
        let tmp = tempfile::Builder::new()
            .prefix(".sioni-flash-")
            .tempdir_in(&self.songs)?;
        let dir = tmp.path();
        fs::write(dir.join("caption.txt"), options.for_music().as_bytes())?;
        fs::write(dir.join("lyrics.txt"), options.lyrics.as_bytes())?;
        let exe = self.engine()?.join("providers/ace-flash/SioniAceFlash.exe");
        if !exe.is_file() {
            return Err("Flash-Engine fehlt. Installation überprüfen.".into());
        }
        let mut cmd = Command::new(exe);
        cmd.current_dir(dir);
        configure(&mut cmd, &model, &options);
        self.progress(json!({"state":"load","profile":m.key}));
        let mut process = Process::spawn(&mut cmd, true)?;
        let title_job = titles::Pending::begin(self, &options);
        let stderr = process
            .child
            .stderr
            .take()
            .ok_or("Keine Rückmeldung der Engine")?;
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        let reader = thread::spawn(move || {
            let mut last = String::new();
            for line in BufReader::new(stderr).lines().map_while(|r| r.ok()) {
                if let Some(mark) = line.strip_prefix("SIONI ") {
                    if tx.send(mark.to_owned()).is_err() {
                        break;
                    }
                } else if !line.is_empty() {
                    last = line.chars().take(360).collect();
                }
            }
            last
        });
        let mut state = String::from("load");
        let mut frames = 0u32;
        let mut sample = None;
        let mut next = Instant::now();
        let exit = loop {
            self.check()?;
            let mut changed = false;
            for line in rx.try_iter() {
                let mut parts = line.split_whitespace();
                let tag = parts.next().unwrap_or_default();
                if tag == "preview" {
                    sample = preview(dir).ok();
                    changed = true;
                    continue;
                }
                if matches!(
                    tag,
                    "plan" | "score" | "encode" | "compose" | "render" | "decode" | "save"
                ) {
                    changed |= state != tag;
                    state = tag.to_owned();
                    frames = parts
                        .next()
                        .and_then(|v| v.parse().ok())
                        .unwrap_or_default();
                }
            }
            if changed || Instant::now() >= next {
                let planning = matches!(state.as_str(), "load" | "plan" | "score" | "encode");
                self.progress(json!({"state":state,"tokens":if planning{frames}else{0},"frames":if planning{0}else{frames},"total":if planning{0}else{options.seconds*25},"preview":sample,"profile":m.key}));
                next = Instant::now() + Duration::from_millis(550);
            }
            if let Some(e) = process.child.try_wait()? {
                break e;
            }
            thread::sleep(Duration::from_millis(150))
        };
        let last = reader.join().unwrap_or_default();
        if !exit.success() {
            let hint = if last.contains("duration-conditioned") {
                "Das Modell konnte keinen passenden Ablauf planen. Anderen Seed oder eine andere Länge versuchen."
            } else if last.contains("ABC") {
                "Notenplan unvollständig. Anderen Seed oder ohne Notenplan versuchen."
            } else {
                "Vulkan-Treiber und freien Grafikspeicher prüfen."
            };
            return Err(format!("ACE Music · {state} ({exit}). {hint} {last}").into());
        }
        self.check()?;
        let abc = fs::read_to_string(dir.join("score.abc"))
            .ok()
            .filter(|s| s.len() < 131072);
        self.publish(
            &dir.join("result.wav"),
            m,
            &options,
            abc,
            title_job.and_then(|job| job.ready()),
        )
    }
    pub(super) fn publish(
        &self,
        wav: &Path,
        m: &Model,
        opt: &Options,
        abc: Option<String>,
        suggestion: Option<String>,
    ) -> Result<Value> {
        let duration = wav_duration(wav)?;
        let (title, source) = titles::choose(self.con, opt, suggestion);
        let file = format!("{}.wav", self.id);
        let target = self.songs.join(&file);
        let params = json!({"song_engine":"ace-flash","voice_gender":opt.voice_key(),"lyrics_mode":opt.lyric_mode(),"model_selection":{"provider":"ace-flash","synthesis":m.key,"language":""},
 "duration":opt.seconds,"duration_mode":if opt.automatic{"auto"}else{"manual"},"instrumental":opt.instrumental,"vocal_language":opt.language,"inference_steps":opt.steps,"seed":opt.seed,"generate_score":opt.score,"analysis_source":opt.analysis,"caption":opt.caption,"lyrics":opt.lyrics});
        let meta = json!({"duration":duration,"sample_rate":48000,"channels":2,"bits_per_sample":24,"model":m.file,"backend":"vulkan","title_source":source,"abc":abc});
        let sql="INSERT INTO songs(id,group_id,created_at,status,started_at,finished_at,title,caption,lyrics,seed,params,result_meta,engine,file,favorite,folder_id,audio_missing) VALUES(?1,?1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'done',strftime('%Y-%m-%dT%H:%M:%fZ','now',?2),strftime('%Y-%m-%dT%H:%M:%fZ','now'),?3,?4,?5,?6,?7,?8,'ace-flash',?9,0,(SELECT id FROM folders WHERE id=?10),0)";
        self.check()?;
        let tx = self.con.unchecked_transaction()?;
        tx.execute(
            sql,
            params![
                self.id,
                format!("-{} seconds", self.started.elapsed().as_secs()),
                title,
                opt.caption,
                opt.lyrics,
                opt.seed,
                params.to_string(),
                meta.to_string(),
                file,
                opt.folder
            ],
        )?;
        files::publish_new(wav, &target, |_, _| Ok(()), None).map_err(|err| {
            format!(
                "Aufnahme konnte nicht in {} gespeichert werden ({err}).",
                target.display()
            )
        })?;
        if let Err(e) = tx.commit() {
            let _ = fs::remove_file(&target);
            return Err(e.into());
        }
        let _ = write_json(
            &self.songs.join(".sioni-library-revision"),
            &json!(std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_micros()),
        );
        Ok(
            json!({"song":self.id,"file":file,"title":title,"duration":duration,"requested":opt.seconds,"abc":abc}),
        )
    }
}

#[cfg(test)]
#[path = "contract.rs"]
mod contract;
