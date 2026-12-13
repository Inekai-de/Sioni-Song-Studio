use super::*;
const ID: &str = "621e4344-962f-4eaf-967f-3f7829c12833";
const OTHER: &str = "621e4344-962f-4eaf-967f-3f7829c12834";
fn fixture() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let c = Connection::open(dir.path().join("music.db")).unwrap();
    c.execute_batch(include_str!("../tests/fixtures/library.sql"))
        .unwrap();
    c.execute_batch(include_str!("../tests/fixtures/tasks.sql"))
        .unwrap();
    for key in ["songs_dir", "models_dir"] {
        c.execute(
            "INSERT INTO settings (key,value) VALUES (?1,?2)",
            params![key, json!(dir.path()).to_string()],
        )
        .unwrap();
    }
    register(&c, dir.path()).unwrap();
    (dir, c)
}
fn submit(c: &Connection, id: &str, intent: &str) {
    c.execute("INSERT INTO folders(id,name,created_at) VALUES(?1,?2,'2026') ON CONFLICT(id) DO UPDATE SET name=excluded.name",params![intent,id]).unwrap();
}
fn state(c: &Connection, id: &str) -> String {
    c.query_row("SELECT state FROM sioni_tasks WHERE id=?1", [id], |r| {
        r.get(0)
    })
    .unwrap()
}
fn reply(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path.join(format!("sioni-task-{ID}.json"))).unwrap()).unwrap()
}
fn opts() -> render::Options {
    serde_json::from_value(json!({"caption":"Klavier und Streicher","title":"Über den Wolken","lyrics":"","instrumental":true,"language":"auto","score":false,"steps":15,"seconds":180,"seed":4294967295u32,"folder":"rock"})).unwrap()
}
#[test]
fn bridge_and_existing_jobs_are_isolated() {
    let (d, c) = fixture();
    submit(
        &c,
        OTHER,
        r#"@sioni-production/{"action":"model-resident"}"#,
    );
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"status"}"#,
    );
    assert_eq!(state(&c, ID), "flash-ready");
    assert_eq!(state(&c, OTHER), "queued");
    assert_eq!(
        c.query_row("SELECT count(*) FROM folders", [], |r| r.get::<_, usize>(0))
            .unwrap(),
        0
    );
    assert!(one(&c, d.path()).unwrap());
    assert!(!one(&c, d.path()).unwrap());
    assert_eq!(state(&c, ID), "finished");
    assert_eq!(
        reply(d.path())["result"]["models"]["q8"]["total"],
        6772986560u64
    );
    assert_eq!(
        reply(d.path())["result"]["models"]["f16"]["total"],
        10301629120u64
    );
    submit(&c, ID, "@sioni-task-read");
    assert_eq!(state(&c, ID), "ack");
    assert_eq!(state(&c, OTHER), "queued")
}
#[test]
fn cancelled_is_not_an_error() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install","profile":"q8"}"#,
    );
    submit(&c, ID, "@sioni-task-cancel");
    one(&c, d.path()).unwrap();
    assert_eq!(reply(d.path())["state"], "cancelled");
    assert!(reply(d.path()).get("error").is_none());
}
#[test]
fn pending_work_never_restarts_on_launch() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install","profile":"q8"}"#,
    );
    register(&c, d.path()).unwrap();
    assert_eq!(state(&c, ID), "finished");
    assert!(!one(&c, d.path()).unwrap())
}
#[test]
fn check_integrity_and_partial_file() {
    let (d, c) = fixture();
    let model = models::Model {
        key: "fake",
        file: "unit.gguf",
        bytes: 3,
        hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    };
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let path = d.path().join(model.file);
    fs::write(&path, "bad").unwrap();
    assert!(task.validated(&model).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), "bad");
    task.remove(&model).unwrap();
    fs::write(d.path().join("unit.gguf.sioni.part"), "abc").unwrap();
    task.install(&model).unwrap();
    assert_eq!(task.validated(&model).unwrap(), path);
    fs::write(&path, "changed").unwrap();
    assert!(task.validated(&model).is_err());
    assert!(models::find("../model").is_err());
}
#[test]
fn validate_vocal_and_duration_parameters() {
    let mut o = opts();
    assert!(o.validate().is_ok());
    o.seconds = 601;
    assert!(o.validate().is_err());
    o.seconds = 600;
    o.instrumental = false;
    assert!(o.validate().is_err());
    o.lyrics = "Über mir der Morgen".into();
    assert!(o.validate().is_ok());
    o.lyrics = "Ω".repeat(4050);
    assert!(o.validate().is_err());
}
#[test]
fn reject_corrupt_recording_without_publication() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"generate"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let file = d.path().join("fail.wav");
    fs::write(&file, b"broken").unwrap();
    assert!(task
        .publish(&file, models::find("f16").unwrap(), &opts(), None, None)
        .is_err());
    assert_eq!(
        c.query_row("SELECT count(*) FROM songs", [], |r| r.get::<_, usize>(0))
            .unwrap(),
        0
    )
}
#[test]
fn publish_once_preserve_library() {
    let (d, c) = fixture();
    submit(&c, "Rock", "rock");
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"generate"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let file = d.path().join("result.wav");
    if let Some(real) = env::var_os("SIONI_TEST_AUDIO") {
        fs::copy(real, &file).unwrap();
    } else {
        let mut wave = hound::WavWriter::create(
            &file,
            hound::WavSpec {
                channels: 2,
                sample_rate: 48000,
                bits_per_sample: 24,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        for i in 0i32..9600 {
            wave.write_sample(i).unwrap()
        }
        wave.finalize().unwrap();
    }
    let model = models::find("q8").unwrap();
    let song = task.publish(&file, model, &opts(), None, None).unwrap();
    assert!(song["duration"].as_f64().unwrap() > 0.);
    assert_eq!(song["song"], ID);
    let path = d.path().join(format!("{ID}.wav"));
    assert!(path.exists());
    assert!(d.path().join(".sioni-library-revision").exists());
    let res:(String,String,i64,String,String)=c.query_row("SELECT status,folder_id,seed,json_extract(params,'$.song_engine'),title FROM songs WHERE id=?1",[ID],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).unwrap();
    assert_eq!(
        res,
        (
            "done".into(),
            "rock".into(),
            4294967295,
            "ace-flash".into(),
            "Über den Wolken".into()
        )
    );
    fs::copy(&path, &file).unwrap();
    assert!(task.publish(&file, model, &opts(), None, None).is_err());
    assert!(path.exists());
}

include!("live_queue.rs");

#[test]
fn locked_status_and_unwritable_cache_do_not_abort_install() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let m = models::Model {
        key: "fake",
        file: "test.gguf",
        bytes: 3,
        hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    };
    let blocked = d.path().join(format!("sioni-task-{ID}.json"));
    fs::create_dir(&blocked).unwrap();
    fs::create_dir(d.path().join("flash-fake.sha256.json")).unwrap();
    fs::write(d.path().join("test.gguf.sioni.part"), "abc").unwrap();
    task.install(&m).unwrap();
    assert_eq!(fs::read(task.validated(&m).unwrap()).unwrap(), b"abc");
    fs::remove_dir(&blocked).unwrap();
    task.finish(task.status()).unwrap();
    assert_eq!(reply(d.path())["state"], "done");
}
#[test]
fn error_reports_partial_file_immediately() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let m = models::find("q8").unwrap();
    fs::write(d.path().join(format!("{}.sioni.part", m.file)), "abc").unwrap();
    task.finish(Err("blocked".into())).unwrap();
    let actual = reply(d.path());
    assert_eq!(actual["state"], "error");
    assert_eq!(actual["models"]["q8"]["partial"], 3);
    assert_eq!(actual["dir"], json!(d.path()));
}
#[test]
#[ignore = "Uses a local complete Q8 file. No network access."]
fn real_q8_already_downloaded() {
    let src = PathBuf::from(env::var_os("SIONI_TEST_MODEL").unwrap());
    let tmp = tempfile::tempdir_in(src.parent().unwrap()).unwrap();
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"install","profile":"q8"}"#,
    );
    c.execute(
        "UPDATE settings SET value=?1 WHERE key='models_dir'",
        [json!(tmp.path()).to_string()],
    )
    .unwrap();
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let m = models::find("q8").unwrap();
    let part = tmp.path().join(format!("{}.sioni.part", m.file));
    assert_eq!(fs::metadata(&src).unwrap().len(), m.bytes);
    fs::hard_link(&src, &part).unwrap();
    assert_eq!(task.status().unwrap()["models"]["q8"]["partial"], m.bytes);
    assert!(one(&c, d.path()).unwrap());
    let r = reply(d.path());
    assert_eq!(r["state"], "done", "{r:?}");
    assert_eq!(r["result"]["models"]["q8"]["verified"], true);
    assert!(!part.exists());
    assert!(src.is_file());
    task.install(m).unwrap();
    assert_eq!(task.validated(m).unwrap(), tmp.path().join(m.file));
}

#[test]
fn title_priority_and_instrumental_names() {
    let (_d, c) = fixture();
    let mut o = opts();
    let nm = |o: &render::Options| titles::choose(&c, o, Some("Another Night".into()));
    assert_eq!(nm(&o).1, "user");
    o.title.clear();
    o.caption = "Title: See You on Monday".into();
    assert_eq!(nm(&o).0, "See You on Monday");
    o.caption =
        "Create a wordless festival anthem where euphoric orchestral trance meets strings".into();
    assert_eq!(nm(&o).0, "Another Night");
    let (a, t) = titles::choose(&c, &o, Some(o.caption.chars().take(64).collect()));
    assert_eq!(t, "local");
    assert!(!o.caption.starts_with(&a));
    o.caption = "Full-length instrumental stadium rock walkout, 5 minutes 20 seconds".into();
    let (b, t) = titles::choose(&c, &o, Some("160 BPM stadium instrumental".into()));
    assert_eq!(t, "local");
    assert_ne!(a, b);
    o.instrumental = false;
    o.lyrics = "[Verse]\nNoch brennt Licht\n[Chorus]\nLass den Zug nicht warten".into();
    assert_eq!(titles::choose(&c, &o, None).0, "Lass den Zug nicht warten");
}
#[test]
fn voice_hint_does_not_change_source_or_instruments() {
    let mut o = opts();
    o.voice = "female".into();
    o.auto_lyrics = true;
    assert!(!o.wants_lyrics());
    assert_eq!(o.for_music(), "Klavier und Streicher");
    o.instrumental = false;
    assert!(o.wants_lyrics());
    assert_eq!(o.for_music(), "Female lead vocals. Klavier und Streicher");
    o.voice = "male".into();
    assert_eq!(o.for_music(), "Male lead vocals. Klavier und Streicher");
    o.voice = "auto".into();
    assert_eq!(o.for_music(), o.caption);
    o.lyrics = "Eigener Songtext".into();
    assert!(!o.wants_lyrics());
    o.voice = "profile".into();
    assert!(o.validate().is_err());
}
#[test]
fn title_suggestion_does_not_rename_songs() {
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"generate"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    c.execute("INSERT INTO songs(id,group_id,created_at,status,caption,title,params,engine,seed) VALUES(?1,?1,'2026','done','Rock anthem for a stadium','My old name','{}','ace-flash',42)",[OTHER]).unwrap();
    let value = task
        .perform(&json!({"op":"suggest_title","profile":"f16","song":OTHER}))
        .unwrap();
    assert!(!value["suggestion"].as_str().unwrap().is_empty());
    assert_eq!(
        c.query_row("SELECT title FROM songs WHERE id=?1", [OTHER], |r| r
            .get::<_, String>(0))
            .unwrap(),
        "My old name"
    );
}
#[cfg(unix)]
#[test]
fn text_process_and_flash_receive_correct_inputs() {
    use std::os::unix::fs::PermissionsExt;
    let (d, c) = fixture();
    submit(
        &c,
        ID,
        r#"@sioni-production/{"action":"ace-flash-v1","op":"lyrics"}"#,
    );
    let task = Task::new(&c, d.path(), ID.into()).unwrap();
    let mut o = opts();
    o.title.clear();
    o.voice = "female".into();
    o.auto_lyrics = true;
    o.instrumental = false;
    o.language = "de".into();
    assert!(task.write_lyrics(&mut o).is_err());
    let dir = d.path().join("fixture-engine");
    fs::create_dir(&dir).unwrap();
    let path = dir.join("ace-lm.exe");
    fs::write(&path,r#"#!/bin/sh
set -eu
test "$1" = --models && test "$3" = --request && test "$4" = lyrics.json && test "$5" = --device && test "$6" = Vulkan0 && test "$7" = --max-seq && test "$8" = 3072 || exit 4
grep -q '"lm_mode":"inspire"' lyrics.json
grep -q '"vocal_language":"German"' lyrics.json
grep -q 'Female lead vocals' lyrics.json
echo '[LM-Phase1] Step 100, 1 active' >&2
printf '%s' '{"lyrics":"[Chorus]\nWenn der letzte Zug uns holt","duration":12,"caption":"Do not copy this"}' > lyrics0.json
"#).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
    let lm = "acestep-5Hz-lm-4B-Q8_0.gguf";
    let f = File::create(d.path().join(lm)).unwrap();
    f.set_len(4457323648).unwrap();
    assert_eq!(task.write_lyrics(&mut o).unwrap(), lm);
    assert_eq!(o.seconds, 180);
    assert_eq!(o.lyrics, "[Chorus]\nWenn der letzte Zug uns holt");
    assert_eq!(o.caption, "Klavier und Streicher");
    assert!(!o.wants_lyrics());
    let mut a = opts();
    a.title.clear();
    a.auto_lyrics = true;
    a.instrumental = false;
    a.language = "de".into();
    a.voice = "female".into();
    let profile = models::Model {
        key: "fake",
        file: "fixture.gguf",
        bytes: 3,
        hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    };
    fs::write(d.path().join(profile.file), "abc").unwrap();
    let engine = dir.join("providers/ace-flash");
    fs::create_dir_all(&engine).unwrap();
    let exe = engine.join("SioniAceFlash.exe");
    fs::write(
        &exe,
        r#"#!/bin/sh
set -eu
test "$(cat caption.txt)" = 'Female lead vocals. Klavier und Streicher'
grep -q 'Wenn der letzte Zug uns holt' lyrics.txt
echo 'SIONI compose 20' >&2
cp "$TEST_FIXTURE_BASE" result.wav
"#
        .replace("$TEST_FIXTURE_BASE", "$(dirname \"$0\")/sample.wav"),
    )
    .unwrap();
    fs::set_permissions(&exe, fs::Permissions::from_mode(0o700)).unwrap();
    let sample = engine.join("sample.wav");
    if let Some(wav) = env::var_os("SIONI_TEST_AUDIO") {
        fs::copy(wav, sample).unwrap();
    } else {
        let mut out = hound::WavWriter::create(
            sample,
            hound::WavSpec {
                channels: 2,
                sample_rate: 48000,
                bits_per_sample: 24,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        for n in 0i32..9600 {
            out.write_sample(n).unwrap()
        }
        out.finalize().unwrap()
    }
    let generated = task.generate(&profile, a).unwrap();
    assert_eq!(generated["title"], "Wenn der letzte Zug uns holt");
    let (caption, lyrics, params): (String, String, String) = c
        .query_row(
            "SELECT caption,lyrics,params FROM songs WHERE id=?1",
            [ID],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    assert_eq!(caption, "Klavier und Streicher");
    assert_eq!(lyrics, o.lyrics);
    let params: Value = serde_json::from_str(&params).unwrap();
    assert_eq!(params["voice_gender"], "female");
    assert_eq!(params["lyrics_mode"], "auto");
    assert_eq!(params["song_engine"], "ace-flash");
}
