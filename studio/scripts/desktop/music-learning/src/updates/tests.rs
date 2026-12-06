use super::*;
use sha2::{Digest, Sha256};
use std::sync::atomic::AtomicBool;
fn example() -> Value {
    let n = "0.1.27";
    let name = format!("Sioni-Song-Studio-{n}-Setup-Windows-x64.exe");
    json!({"draft":false,"prerelease":false,"tag_name":"sioni-v0.1.27","body":"Notes","assets":[{"name":name,"state":"uploaded","size":3,"digest":format!("sha256:{:x}",Sha256::digest(b"abc")),"browser_download_url":format!("{REPO}/releases/download/sioni-v{n}/{name}")}]})
}
#[test]
fn trusted_release_and_downgrade_guard() {
    let r = parse(&example()).unwrap();
    assert!(newer(&r, "0.1.9"));
    assert!(!newer(&r, "0.1.28"));
    assert!(!newer(&r, "0.1.27"));
    for value in ["sioni-v../27", "v0.1.27", "sioni-v0.1.27-beta"] {
        let mut x = example();
        x["tag_name"] = json!(value);
        assert!(parse(&x).is_err());
    }
    let mut x = example();
    x["assets"][0]["browser_download_url"] = json!("https://example.org/file.exe");
    assert!(parse(&x).is_err());
    let mut x = example();
    x["assets"][0]["digest"] = Value::Null;
    assert!(parse(&x).is_err());
    let mut x = example();
    x["prerelease"] = json!(true);
    assert!(parse(&x).is_err());
}
#[test]
fn digest_length_cancel_and_daily_gate() {
    let r = parse(&example()).unwrap();
    for (data, stop, result) in [
        (&b"abc"[..], false, Ok(())),
        (b"abz", false, Err("integrity".into())),
        (b"ab", false, Err("integrity".into())),
        (b"abcd", false, Err("integrity".into())),
        (b"abc", true, Err("canceled".into())),
    ] {
        assert_eq!(
            transport::checked_copy(data, Vec::new(), &r, &AtomicBool::new(stop), |_| {}),
            result
        );
    }
    let dir = tempfile::tempdir().unwrap();
    let mut service = Service::new(dir.path().into(), Arc::default());
    service.state["attempt"] = json!(100000);
    assert!(!service.auto_due(186399));
    assert!(service.auto_due(186400));
    service.command("auto-off");
    assert!(!Service::new(dir.path().into(), Arc::default()).auto_due(200000));
}
#[test]
#[ignore = "downloads the currently published Windows installer"]
fn live_release_download() {
    let dir = tempfile::tempdir().unwrap();
    let mut service = Service::new(dir.path().into(), Arc::default());
    service.installed = "0.1.26".into();
    service.command("check");
    let r = service.state["release"].clone();
    assert!(
        newer(&r, &service.installed),
        "release unavailable: {}",
        service.state
    );
    service.command("download");
    assert_eq!(service.state["phase"], "ready", "{}", service.state);
    let path = dir.path().join(r["name"].as_str().unwrap());
    assert_eq!(
        fs::metadata(&path).unwrap().len(),
        r["size"].as_u64().unwrap()
    );
    transport::checked_copy(
        fs::File::open(&path).unwrap(),
        std::io::sink(),
        &r,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    println!(
        "Verified real release {} from installed {}: {} bytes, SHA256 {}",
        r["version"], service.installed, r["size"], r["sha256"]
    );
    let cached = Service::new(dir.path().into(), Arc::default());
    assert_eq!(cached.state["release"], r);
    assert!(!newer(&r, VERSION));
    let mut current = cached;
    current.command("download");
    assert_eq!(current.state["phase"], "checked");
    fs::write(&path, b"damaged installer").unwrap();
    service.command("install");
    assert_eq!(service.state["error"], "integrity");
    assert_eq!(service.state["phase"], "error");
}
