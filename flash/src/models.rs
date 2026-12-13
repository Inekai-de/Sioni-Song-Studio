use super::*;
pub(crate) struct Model {
    pub key: &'static str,
    pub file: &'static str,
    pub hash: &'static str,
    pub bytes: u64,
}
const MODELS: [Model; 2] = [
    Model {
        key: "q8",
        file: "ace-music-v1-flash-q8_0.gguf",
        bytes: 6_772_986_560,
        hash: "ba4214d5165a7868c36971936d96da79d521d120c6bbadaa79bf7952400ea485",
    },
    Model {
        key: "f16",
        file: "ace-music-v1-flash-f16.gguf",
        bytes: 10_301_629_120,
        hash: "cc6ab39500275742269dd358fd52e9b02daf8dd08facd5465b8a8ee8ff0efb86",
    },
];
const SOURCE:&str="https://huggingface.co/audio-cpp/ACE-Music-V1-Flash-GGUF/resolve/64e7b49ec800af688b0c7d7670d9274eb51fd8ec/";
pub fn find(key: &str) -> Result<&'static Model> {
    MODELS
        .iter()
        .find(|m| m.key == key)
        .ok_or_else(|| "Unbekanntes Flash-Modell.".into())
}
fn size(p: &Path) -> u64 {
    fs::symlink_metadata(p)
        .ok()
        .filter(|v| v.is_file())
        .map_or(0, |v| v.len())
}
fn regular(p: &Path) -> Result<()> {
    if fs::symlink_metadata(p).is_ok_and(|m| !m.is_file()) {
        return Err("Modellpfad ist keine normale Datei.".into());
    }
    Ok(())
}
impl Task<'_> {
    fn part(&self, m: &Model) -> PathBuf {
        self.models.join(format!("{}.sioni.part", m.file))
    }
    fn receipt(&self, m: &Model) -> PathBuf {
        self.root.join(format!("flash-{}.sha256.json", m.key))
    }
    fn signature(&self, m: &Model) -> Result<Value> {
        let p = self.models.join(m.file);
        let stat = fs::symlink_metadata(&p)?;
        if !stat.is_file() || stat.len() != m.bytes {
            return Err("Modell fehlt oder ist unvollständig.".into());
        }
        Ok(
            json!({"path":p,"bytes":stat.len(),"hash":m.hash,"modified":stat.modified()?.duration_since(std::time::UNIX_EPOCH)?.as_nanos().to_string()}),
        )
    }
    fn trusted(&self, m: &Model) -> bool {
        let Ok(expected) = self.signature(m) else {
            return false;
        };
        fs::read(self.receipt(m))
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            == Some(expected)
    }
    pub(super) fn status(&self) -> Result<Value> {
        let mut files = json!({});
        for m in &MODELS {
            let path = self.models.join(m.file);
            let part = self.part(m);
            let n = size(&path);
            files[m.key] = json!({"file":m.file,"total":m.bytes,"bytes":n,"partial":size(&part),"installed":n==m.bytes,"exists":path.exists(),"verified":self.trusted(m)});
        }
        Ok(json!({"models":files,"dir":self.models,"lyric_model":self.lyric_model()}))
    }
    pub(super) fn validated(&self, m: &Model) -> Result<PathBuf> {
        let p = self.models.join(m.file);
        let expected = self.signature(m)?;
        if !self.trusted(m) {
            self.verify(&p, m)?;
            if self.signature(m)? != expected {
                return Err("Modell während der Prüfung geändert.".into());
            }
            let _ = write_json(&self.receipt(m), &expected);
        }
        Ok(p)
    }
    fn verify(&self, path: &Path, m: &Model) -> Result<()> {
        regular(path)?;
        if size(path) != m.bytes {
            return Err("Download unvollständig. Bitte fortsetzen.".into());
        }
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0; 1024 * 1024];
        let mut count = 0u64;
        let mut last = Instant::now();
        self.progress(json!({"state":"verify","total":m.bytes,"bytes":0}));
        loop {
            let n = file.read(&mut buf)?;
            if n == 0 {
                break;
            }
            count += n as u64;
            hasher.update(&buf[..n]);
            if last.elapsed().as_millis() >= 300 {
                self.check()?;
                self.progress(json!({"state":"verify","bytes":count,"total":m.bytes}));
                last = Instant::now()
            }
        }
        self.check()?;
        if count != m.bytes || format!("{:x}", hasher.finalize()) != m.hash {
            drop(file);
            if path == self.part(m) {
                let _ = fs::remove_file(path);
            }
            return Err("SHA-256 stimmt nicht. Bitte das Modell erneut laden.".into());
        }
        Ok(())
    }
    pub(super) fn install(&self, m: &Model) -> Result<()> {
        let path = self.models.join(m.file);
        fs::create_dir_all(&self.models)?;
        regular(&path)?;
        if path.exists() {
            self.validated(m)?;
            return Ok(());
        }
        let part = self.part(m);
        regular(&part)?;
        let current = size(&part);
        if current > m.bytes {
            return Err("Teildatei ist größer als das Original. Bitte zuerst löschen.".into());
        }
        if current < m.bytes {
            #[cfg(windows)]
            let curl = windows::system_curl()?;
            #[cfg(not(windows))]
            let curl = "/usr/bin/curl";
            let mut cmd = Command::new(curl);
            cmd.args([
                "-q",
                "--silent",
                "--show-error",
                "--fail",
                "--location",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "--connect-timeout",
                "20",
                "--speed-time",
                "90",
                "--speed-limit",
                "128",
                "--continue-at",
                "-",
                "--output",
            ])
            .arg(&part)
            .arg(format!("{SOURCE}{}?download=true", m.file));
            let mut p = Process::spawn(&mut cmd, false)?;
            let start = Instant::now();
            loop {
                self.check()?;
                let n = size(&part);
                if n > m.bytes {
                    return Err("Unerwartete Größe der Modelldatei.".into());
                }
                self.progress(json!({"state":"download","bytes":n,"total":m.bytes,"speed":(n.saturating_sub(current)as f64/start.elapsed().as_secs_f64().max(0.5)) as u64}));
                if let Some(exit) = p.child.try_wait()? {
                    if !exit.success() {
                        let text=match exit.code(){Some(23)=>"Speicherplatz oder Schreibrechte prüfen",Some(33|36)=>"Fortsetzen auf dem Server nicht möglich. Teildatei entfernen und neu versuchen",Some(6|7|28)=>"Netzwerkverbindung prüfen",Some(60)=>"Serverzertifikat nicht bestätigt",_=>"Verbindung zu Hugging Face prüfen"};
                        return Err(format!("Download unterbrochen ({exit}). {text}.").into());
                    }
                    break;
                }
                thread::sleep(Duration::from_millis(310))
            }
        }
        self.verify(&part, m)?;
        self.check()?;
        // Publish without overwriting an existing model. Part and destination share a volume.
        self.progress(json!({"state":"adopt","total":m.bytes,"bytes":m.bytes}));
        files::publish_new(&part,&path,|count,total| {
            self.check()?;
            self.progress(json!({"state":"copy","bytes":count,"total":total}));
            Ok(())
        },Some(m.hash)).map_err(|e| {
            if e.to_string()==CANCELLED {return e}
            format!("Modell konnte nicht unter {} gespeichert werden ({e}). Die geprüfte Teildatei bleibt erhalten. Bitte erneut übernehmen.",path.display()).into()
        })?;
        let _ = write_json(&self.receipt(m), &self.signature(m)?);
        Ok(())
    }
    pub(super) fn remove(&self, m: &Model) -> Result<()> {
        for file in [self.models.join(m.file), self.part(m), self.receipt(m)] {
            regular(&file)?;
            if file.exists() {
                fs::remove_file(file)?
            }
        }
        Ok(())
    }
}
