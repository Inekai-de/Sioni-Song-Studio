//! Windows and WebView2 can briefly hold files without FILE_SHARE_DELETE.
//! Keep the download independent of status updates. Never own a staged model
//! with a delete-on-drop handle, including on an unsuccessful move.
use super::*;
use std::io::{self, ErrorKind};
pub(super) fn retry<T>(mut op: impl FnMut() -> io::Result<T>, delays: &[u64]) -> io::Result<T> {
    for delay in delays {
        match op() {
            Err(ref err)
                if err.kind() == ErrorKind::PermissionDenied
                    || matches!(err.raw_os_error(), Some(5 | 32 | 33)) =>
            {
                thread::sleep(Duration::from_millis(*delay))
            }
            r => return r,
        }
    }
    op()
}

// Each job has a unique name and a single writer. WebView polls are allowed
// to skip a snapshot if they encounter a short or incomplete JSON document.
pub(super) fn write_json(path: &Path, value: &Value) -> io::Result<()> {
    let bytes = serde_json::to_vec(value)?;
    if fs::symlink_metadata(path).is_ok_and(|s| !s.is_file()) {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "Keine reguläre Statusdatei",
        ));
    }
    // Close after each snapshot. FILE_SHARE_DELETE is not required for changing
    // contents. Open the file successfully before truncating the previous value.
    let mut file = File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    file.set_len(0)?;
    file.write_all(&bytes)?;
    file.flush()
}

#[cfg(windows)]
fn move_new(src: &Path, dst: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH};
    let encode = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<u16>>();
    let (a, b) = (encode(src), encode(dst));
    // No MOVEFILE_REPLACE_EXISTING: never replace an existing user's file.
    if unsafe { MoveFileExW(a.as_ptr(), b.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
fn link_new(src: &Path, dst: &Path) -> io::Result<()> {
    fs::hard_link(src, dst)?;
    let _ = fs::remove_file(src);
    Ok(())
}
#[cfg(not(windows))]
fn move_new(src: &Path, dst: &Path) -> io::Result<()> {
    link_new(src, dst)
}
fn copy_new(
    src: &Path,
    dst: &Path,
    mut progress: impl FnMut(u64, u64) -> Result<()>,
    expected: Option<&str>,
) -> Result<()> {
    let mut input = File::open(src)?;
    let total = input.metadata()?.len();
    progress(0, total)?;
    let mut out = File::options().write(true).create_new(true).open(dst)?;
    let result = (|| -> Result<()> {
        let mut buffer = vec![0u8; 1024 * 1024];
        let mut sha = Sha256::new();
        let mut bytes = 0;
        let mut last = Instant::now();
        loop {
            let n = input.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            out.write_all(&buffer[..n])?;
            if expected.is_some() {
                sha.update(&buffer[..n]);
            }
            bytes += n as u64;
            if last.elapsed() >= Duration::from_millis(300) {
                progress(bytes, total)?;
                last = Instant::now();
            }
        }
        out.sync_all()?;
        if total != bytes
            || out.metadata()?.len() != total
            || expected.is_some_and(|h| h != format!("{:x}", sha.finalize()))
        {
            return Err("Kopie stimmt nicht mit der geprüften Datei überein".into());
        }
        progress(bytes, total)
    })();
    drop(out);
    drop(input);
    if result.is_err() {
        // This destination was created by this invocation with create_new.
        let _ = fs::remove_file(dst);
    } else {
        let _ = fs::remove_file(src);
    }
    result
}
pub(super) fn publish_new(
    src: &Path,
    dst: &Path,
    progress: impl FnMut(u64, u64) -> Result<()>,
    expected: Option<&str>,
) -> Result<()> {
    if !fs::symlink_metadata(src)?.is_file() {
        return Err("Keine reguläre Quelldatei".into());
    }
    match retry(|| move_new(src, dst), &[40, 80, 160, 320, 640, 1000]) {
        Ok(()) => return Ok(()),
        Err(e) if e.kind() == ErrorKind::AlreadyExists || dst.try_exists()? => return Err(e.into()),
        Err(_) => {}
    }
    // A read handle can block rename but still allow a new hard link on NTFS.
    #[cfg(windows)]
    match link_new(src, dst) {
        Ok(()) => return Ok(()),
        Err(e) if e.kind() == ErrorKind::AlreadyExists || dst.try_exists()? => return Err(e.into()),
        Err(_) => {}
    }
    copy_new(src, dst, progress, expected)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transient_windows_locks_retry_without_duplicate_work() {
        let mut calls = 0;
        let result = retry(
            || {
                calls += 1;
                if calls <= 3 {
                    Err(io::Error::from_raw_os_error([5, 32, 33][calls - 1]))
                } else {
                    Ok(7)
                }
            },
            &[0, 0, 0],
        );
        assert_eq!(result.unwrap(), 7);
        assert_eq!(calls, 4);
        let mut calls = 0;
        assert!(retry(
            || {
                calls += 1;
                Err::<(), _>(io::Error::from(ErrorKind::AlreadyExists))
            },
            &[0, 0]
        )
        .is_err());
        assert_eq!(calls, 1);
    }
    #[test]
    fn snapshot_is_rewritten_without_replacing_file() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("status.json");
        write_json(&p, &json!({"state":"download","bytes":700000})).unwrap();
        let mut options = File::options();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            options.share_mode(3); // Allow reads and writes but refuse deletion.
        }
        let mut reader = options.open(&p).unwrap();
        write_json(&p, &json!({"state":"done"})).unwrap();
        let mut data = String::new();
        reader.read_to_string(&mut data).unwrap();
        assert_eq!(data, r#"{"state":"done"}"#);
    }
    #[test]
    fn preserve_download_on_collision_and_failed_copy() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("file.part");
        let dst = dir.path().join("file.gguf");
        fs::write(&src, "abc").unwrap();
        fs::write(&dst, "original").unwrap();
        assert!(publish_new(&src, &dst, |_, _| Ok(()), None).is_err());
        assert_eq!(fs::read(&dst).unwrap(), b"original");
        fs::remove_file(&dst).unwrap();
        assert!(copy_new(&src, &dst, |_, _| Ok(()), Some("wrong")).is_err());
        assert!(!dst.exists());
        assert!(copy_new(
            &src,
            &dst,
            |n, _| if n > 0 { Err(CANCELLED.into()) } else { Ok(()) },
            None
        )
        .is_err());
        assert_eq!(fs::read(&src).unwrap(), b"abc");
        assert!(!dst.exists());
        copy_new(
            &src,
            &dst,
            |_, _| Ok(()),
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),
        )
        .unwrap();
        assert_eq!(fs::read(&dst).unwrap(), b"abc");
        assert!(!src.exists());
    }
}
