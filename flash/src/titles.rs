//! Use the same offline titler as the host. A title never holds up a render.
use super::render::Options;
use super::*;
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
const QWEN: &str = "Qwen3-0.6B-Q8_0.gguf";
const QWEN_HASH: &str = "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031";
const TITLER_HASH: &str = "216b2ab309a039e1e47406124fe222b515c81a1cffceb41e001a7842457ad0a9";
pub(super) struct Pending {
    output: Receiver<Option<String>>,
    _running: Sender<()>,
}
fn digest(p: &Path, stop: &Receiver<()>) -> Option<String> {
    let mut sha = Sha256::new();
    let mut f = File::open(p).ok()?;
    let mut buf = vec![0; 1024 * 1024];
    loop {
        if !matches!(stop.try_recv(), Err(TryRecvError::Empty)) {
            return None;
        }
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    Some(format!("{:x}", sha.finalize()))
}
fn make_title(
    exe: PathBuf,
    weights: PathBuf,
    root: PathBuf,
    request: Value,
    stop: Receiver<()>,
) -> Option<String> {
    let meta = fs::symlink_metadata(&weights).ok()?;
    if !meta.is_file() || meta.len() != 639_446_688 {
        return None;
    }
    let sig = json!({"sha256":QWEN_HASH,"path":weights,"changed":meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos().to_string()});
    let receipt = root.join("flash-title.sha256.json");
    if fs::read(&receipt)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        != Some(sig.clone())
    {
        if digest(&weights, &stop)? != QWEN_HASH {
            return None;
        }
        let _ = write_json(&receipt, &sig);
    }
    if digest(&exe, &stop)? != TITLER_HASH {
        return None;
    }
    let dir = tempfile::Builder::new()
        .prefix("flash-title-")
        .tempdir_in(&root)
        .ok()?;
    write_json(&dir.path().join("request.json"), &request).ok()?;
    let mut cmd = Command::new(exe);
    cmd.current_dir(dir.path())
        .arg("--model")
        .arg(weights)
        .args(["--request", "request.json", "--out", "title.txt"]);
    let mut child = Process::start(&mut cmd, false, true).ok()?;
    let start = Instant::now();
    loop {
        if let Some(exit) = child.child.try_wait().ok()? {
            if !exit.success() {
                return None;
            }
            break;
        }
        if start.elapsed() > Duration::from_secs(20)
            || !matches!(
                stop.recv_timeout(Duration::from_millis(100)),
                Err(mpsc::RecvTimeoutError::Timeout)
            )
        {
            return None;
        }
    }
    let path = dir.path().join("title.txt");
    if fs::metadata(&path).ok()?.len() > 1024 {
        return None;
    }
    fs::read_to_string(path).ok()
}
fn bounded(s: &str, limit: usize) -> String {
    let n = s.chars().count();
    if n <= limit {
        return s.to_string();
    }
    format!(
        "{}\n{}",
        s.chars().take(limit * 2 / 3).collect::<String>(),
        s.chars().skip(n - limit / 3).collect::<String>()
    )
}
fn explicit(caption: &str, lyrics: &str) -> Option<String> {
    for line in caption.lines().chain(lyrics.lines()) {
        let text = line.trim().trim_start_matches('[').trim_end_matches(']');
        let Some((key, value)) = text.split_once(':') else {
            continue;
        };
        if !matches!(
            key.trim().to_lowercase().as_str(),
            "title" | "song title" | "titel" | "songtitel" | "ti" | "titre" | "título" | "titolo"
        ) {
            continue;
        }
        let title = value
            .split(['|', ';'])
            .next()?
            .trim()
            .trim_matches(['"', '„', '“', '”', '«', '»'])
            .trim();
        if !title.is_empty()
            && title.chars().count() <= 100
            && title.chars().any(char::is_alphabetic)
        {
            return Some(title.into());
        }
    }
    None
}
impl Pending {
    fn start(task: &Task<'_>, caption: &str, lyrics: &str) -> Option<Self> {
        let exe = task.engine().ok()?.join("title/music-title.exe");
        let weights = task.models.join(QWEN);
        if !exe.is_file() || !weights.is_file() {
            return None;
        }
        let request = json!({"prompt":bounded(caption,1200),"lyrics":bounded(lyrics,4000)});
        let root = task.root.to_owned();
        let (send, output) = mpsc::channel();
        let (_running, stop) = mpsc::channel();
        thread::Builder::new()
            .name("flash-title".into())
            .spawn(move || {
                let _ = send.send(make_title(exe, weights, root, request, stop));
            })
            .ok()?;
        Some(Self { output, _running })
    }
    pub(super) fn begin(task: &Task<'_>, o: &Options) -> Option<Self> {
        if !o.title.trim().is_empty() || explicit(&o.caption, &o.lyrics).is_some() {
            return None;
        }
        Self::start(task, &o.caption, &o.lyrics)
    }
    pub(super) fn ready(self) -> Option<String> {
        self.output.try_recv().ok().flatten()
    }
}
fn clean(candidate: &str, prompt: &str) -> Option<String> {
    let line = candidate.lines().find(|s| !s.trim().is_empty())?.trim();
    let name = line
        .split_once(':')
        .filter(|(k, _)| {
            matches!(
                k.trim().to_lowercase().as_str(),
                "song title" | "title" | "titel" | "songtitel"
            )
        })
        .map_or(line, |(_, v)| v);
    let name = name
        .trim_matches(|c: char| c.is_whitespace() || "\"„“”«»*#_.\u{60}".contains(c))
        .trim();
    let lower = name.to_lowercase();
    let words: Vec<&str> = lower.split_whitespace().collect();
    if name.chars().count() > 68
        || words.is_empty()
        || words.len() > 8
        || !name.chars().any(char::is_alphabetic)
        || name.contains(['<', '>', '[', ']', '|', '*', '/', '\\', ':', '�'])
        || name.ends_with(['-', ',', '…'])
        || name.chars().any(char::is_control)
        || (prompt.trim().to_lowercase().starts_with(&lower)
            && prompt.trim().chars().count() > name.chars().count())
        || words.iter().any(|w| {
            matches!(
                w.trim_matches(|c: char| !c.is_alphabetic()),
                "bpm"
                    | "khz"
                    | "dbfs"
                    | "prompt"
                    | "lyrics"
                    | "beschreibung"
                    | "erstelle"
                    | "generiere"
                    | "create"
                    | "compose"
                    | "generate"
                    | "full-length"
                    | "instrumental"
                    | "minutes"
                    | "seconds"
                    | "minuten"
                    | "sekunden"
                    | "untitled"
                    | "songtext"
                    | "vocals"
                    | "stereo"
                    | "verse"
                    | "chorus"
                    | "songtitel"
                    | "reverb"
                    | "vocal"
                    | "wordless"
            )
        })
    {
        return None;
    }
    Some(name.split_whitespace().collect::<Vec<_>>().join(" "))
}
fn hook(lyrics: &str, prompt: &str) -> Option<String> {
    let mut chorus = false;
    let mut first = None;
    for line in lyrics.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            let label = line.to_lowercase();
            chorus = ["[chorus", "[refrain", "[hook"]
                .iter()
                .any(|p| label.starts_with(p));
            continue;
        }
        if line.starts_with('(') || line.split_whitespace().count() < 2 {
            continue;
        }
        if let Some(title) = clean(line, prompt) {
            if chorus {
                return Some(title);
            }
            first.get_or_insert(title);
        }
    }
    first
}
fn alternative(
    con: &Connection,
    prompt: &str,
    lyrics: &str,
    locale: &str,
    seed: u32,
    proposed: Option<String>,
) -> (String, &'static str) {
    let fresh = |s: &str| {
        !con.query_row(
            "SELECT EXISTS(SELECT 1 FROM songs WHERE title=?1 COLLATE NOCASE)",
            [s],
            |r| r.get::<_, bool>(0),
        )
        .unwrap_or(false)
    };
    if let Some(s) = proposed
        .and_then(|s| clean(&s, prompt))
        .filter(|n| fresh(n))
    {
        return (s, "model");
    }
    if let Some(s) = hook(lyrics, prompt).filter(|n| fresh(n)) {
        return (s, "chorus");
    }
    let text = prompt.to_lowercase();
    let parts: Vec<&str> = text.split(|c: char| !c.is_alphabetic()).collect();
    let has = |words: &str| words.split_whitespace().any(|x| parts.contains(&x));
    let de=has("auf über der die das ein eine unter deutsch klavier orchestralstück gitarren für mit und ohne bei")||
        (locale.starts_with("de")&&!has("the of create a an with for in without full fast piano and strings rock stadium dreamy anthem"));
    let names = if has("stadion stadium arena walkout einlauf crowd") {
        [
            ("Unter Flutlicht", "Under the Floodlights"),
            ("Die letzte Reihe bebt", "Rattle the Stands"),
            ("Vor dem Anpfiff", "Before the Whistle"),
        ]
    } else if has("festival trance euphoric euphorisch euphorische rave") {
        [
            ("Der Himmel tanzt", "When the Sky Dances"),
            ("Bis das Licht zurückkehrt", "Until the Lights Return"),
            ("Tausend Hände", "A Thousand Hands"),
        ]
    } else if has("rain regen fenster window sturm storm") {
        [
            ("Regen am Fenster", "Rain on the Windowpane"),
            ("Als der Sturm nachließ", "After the Storm"),
            ("Tropfen auf Glas", "Drops on Glass"),
        ]
    } else if has("piano klavier cello streicher strings violin") {
        [
            ("Das leere Zimmer", "The Empty Room"),
            ("Licht auf den Tasten", "Light on the Keys"),
            ("Der letzte Brief", "The Last Letter"),
        ]
    } else if has("space galaxy orbit all sterne planet synthwave") {
        [
            ("Hinter dem Mond", "Beyond the Moon"),
            ("Ferne Umlaufbahn", "Distant Orbit"),
            ("Zwischen den Sternen", "Between the Stars"),
        ]
    } else if has("rock guitar gitarren gitarre metal drums") {
        [
            ("Spuren auf Asphalt", "Marks on the Asphalt"),
            ("Die Nacht gehört uns", "The Night Is Ours"),
            ("Funken im Wind", "Sparks in the Wind"),
        ]
    } else if has("sea water wasser ozean meer coast strand") {
        [
            ("Auf offener See", "Out at Sea"),
            ("Unter den Wellen", "Beneath the Waves"),
            ("Die letzte Fähre", "The Last Ferry"),
        ]
    } else {
        [
            ("Noch vor Sonnenaufgang", "Just Before Sunrise"),
            ("Auf dem Heimweg", "The Way Home"),
            ("Ein Augenblick im Licht", "A Moment in the Light"),
        ]
    };
    let pick = |idx: usize| if de { names[idx].0 } else { names[idx].1 };
    let pos = seed as usize % 3;
    for i in 0..3 {
        let name = pick((pos + i) % 3);
        if fresh(name) {
            return (name.into(), "local");
        }
    }
    let base = pick(pos);
    for n in 2..1000 {
        let title = format!("{base} · {n}");
        if fresh(&title) {
            return (title, "local");
        }
    }
    (base.into(), "local")
}
pub(super) fn choose(
    con: &Connection,
    o: &Options,
    proposed: Option<String>,
) -> (String, &'static str) {
    if !o.title.trim().is_empty() {
        return (o.title.trim().into(), "user");
    }
    if let Some(t) = explicit(&o.caption, &o.lyrics) {
        return (t, "prompt");
    }
    alternative(con, &o.caption, &o.lyrics, &o.locale, o.seed, proposed)
}
impl Task<'_> {
    pub(super) fn suggest_title(&self, id: &str) -> Result<Value> {
        let (caption,lyrics,seed):(String,String,i64)=self.con.query_row(
            "SELECT caption,COALESCE(lyrics,''),COALESCE(seed,0) FROM songs WHERE id=?1 AND engine='ace-flash' AND status='done'",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
        let mut candidate = None;
        if let Some(job) = Pending::start(self, &caption, &lyrics) {
            let now = Instant::now();
            while now.elapsed() < Duration::from_secs(25) {
                self.check()?;
                self.progress(json!({"state":"naming"}));
                match job.output.recv_timeout(Duration::from_millis(350)) {
                    Ok(result) => {
                        candidate = result;
                        break;
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    _ => {}
                }
            }
        }
        let name = explicit(&caption, &lyrics).unwrap_or_else(|| {
            alternative(self.con, &caption, &lyrics, "", seed as u32, candidate).0
        });
        Ok(json!({"suggestion":name}))
    }
}
