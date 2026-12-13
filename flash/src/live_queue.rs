// Entry point for the browser to SQLite integration test. Lives only in the test binary.
#[test]
#[ignore = "Started explicitly by tests/bridge_ui.py"]
fn serve_browser_fixture() {
    let path = PathBuf::from(env::var_os("SIONI_TEST_ROOT").unwrap());
    assert!(path
        .file_name()
        .unwrap()
        .to_string_lossy()
        .starts_with("flash-bridge-"));
    let c = Connection::open(path.join("music.db")).unwrap();
    c.execute_batch(include_str!("../tests/fixtures/library.sql"))
        .unwrap();
    c.execute_batch(include_str!("../tests/fixtures/tasks.sql"))
        .unwrap();
    c.busy_timeout(Duration::from_secs(2)).unwrap();
    for key in ["songs_dir", "models_dir"] {
        c.execute(
            "INSERT INTO settings (key,value) VALUES (?1,?2)",
            params![key, json!(path).to_string()],
        )
        .unwrap();
    }
    register(&c, &path).unwrap();
    fs::write(path.join("ready"), "1").unwrap();
    let start = Instant::now();
    loop {
        if path.join("stop").exists() {
            break;
        }
        if start.elapsed() > Duration::from_secs(75) {
            panic!("UI bridge fixture timeout")
        }
        if !path.join("hold").exists() {
            while one(&c, &path).unwrap() {}
        }
        thread::sleep(Duration::from_millis(100));
    }
}
