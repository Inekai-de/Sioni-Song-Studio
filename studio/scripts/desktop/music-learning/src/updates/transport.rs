use super::*;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use tempfile::NamedTempFile;

const API: &str = "https://api.github.com/repos/Inekai-de/Sioni-Song-Studio/releases/latest";

fn curl(url: &str, timeout: &str) -> Command {
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new(
            PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
                .join("System32/curl.exe"),
        );
        c.creation_flags(0x08000000);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = Command::new("curl");
    cmd.args([
        "--disable",
        "--silent",
        "--show-error",
        "--fail",
        "--location",
        "--max-redirs",
        "5",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "12",
        "--max-time",
        timeout,
        "--speed-limit",
        "1",
        "--speed-time",
        "25",
        "--user-agent",
        concat!("Sioni-Song-Studio/", env!("CARGO_PKG_VERSION")),
        "--url",
        url,
    ]);
    cmd.stdin(Stdio::null());
    cmd
}

pub(super) fn release() -> Result<Value, String> {
    let mut child = curl(API, "25")
        .args([
            "--header",
            "Accept: application/vnd.github+json",
            "--max-filesize",
            "2097152",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "transport")?;
    let mut bytes = Vec::new();
    let read = child
        .stdout
        .take()
        .unwrap()
        .take(2_097_153)
        .read_to_end(&mut bytes);
    if read.is_err() || bytes.len() > 2_097_152 {
        let _ = child.kill();
    }
    if !child.wait().map_err(|_| "network")?.success() || read.is_err() || bytes.len() > 2_097_152 {
        return Err("network".into());
    }
    parse(&serde_json::from_slice(&bytes).map_err(|_| "release")?)
}

fn hex(hash: Sha256) -> String {
    format!("{:x}", hash.finalize())
}

pub(super) fn checked_copy<Rd: Read, W: Write>(
    mut src: Rd,
    mut out: W,
    rel: &Value,
    stop: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> Result<(), String> {
    let mut hash = Sha256::new();
    let mut total = 0u64;
    let expected = rel["size"].as_u64().ok_or("integrity")?;
    let mut buffer = vec![0; 256 * 1024];
    let mut published = Instant::now();
    loop {
        if stop.load(Ordering::Acquire) {
            return Err("canceled".into());
        }
        let n = src.read(&mut buffer).map_err(|_| "network")?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > expected {
            return Err("integrity".into());
        }
        out.write_all(&buffer[..n]).map_err(|_| "storage")?;
        hash.update(&buffer[..n]);
        if published.elapsed() >= Duration::from_millis(350) {
            progress(total);
            published = Instant::now();
        }
    }
    if stop.load(Ordering::Acquire) {
        return Err("canceled".into());
    }
    if total != expected || Some(hex(hash).as_str()) != rel["sha256"].as_str() {
        return Err("integrity".into());
    }
    progress(total);
    Ok(())
}

pub(super) fn download(
    dir: &Path,
    rel: &Value,
    stop: &AtomicBool,
    progress: impl FnMut(u64),
) -> Result<(), String> {
    let mut tmp = NamedTempFile::new_in(dir).map_err(|_| "storage")?;
    let mut child = curl(rel["url"].as_str().ok_or("release")?, "7200")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "transport")?;
    let input = child.stdout.take().unwrap();
    let check = checked_copy(input, tmp.as_file_mut(), rel, stop, progress);
    if check.is_err() {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|_| "network")?;
    if !status.success() && check.as_ref().err().is_none_or(|e| e == "integrity") {
        return Err("network".into());
    }
    check?;
    tmp.as_file_mut().sync_all().map_err(|_| "storage")?;
    tmp.persist(dir.join(rel["name"].as_str().ok_or("release")?))
        .map_err(|_| "storage")?;
    Ok(())
}

#[cfg(windows)]
pub(super) fn launch(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null;
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: isize,
            op: *const u16,
            file: *const u16,
            args: *const u16,
            dir: *const u16,
            show: i32,
        ) -> isize;
    }
    let file: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let open: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
    let result = unsafe { ShellExecuteW(0, open.as_ptr(), file.as_ptr(), null(), null(), 1) };
    if result > 32 {
        Ok(())
    } else {
        Err("launch".into())
    }
}
#[cfg(not(windows))]
pub(super) fn launch(_: &Path) -> Result<(), String> {
    Err("windows".into())
}
