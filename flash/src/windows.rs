use super::*;
use std::ffi::c_void;
use std::os::windows::{ffi::OsStringExt, io::AsRawHandle};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE},
    System::{JobObjects::*, SystemInformation::GetSystemDirectoryW, Threading::CreateThread},
};

pub struct Job(HANDLE);
impl Job {
    pub fn watch(child: &Child) -> Result<Self> {
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err(std::io::Error::last_os_error().into());
            }
            let job = Self(handle);
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                (&limits as *const _ as *const c_void).cast(),
                std::mem::size_of_val(&limits) as u32,
            ) == 0
                || AssignProcessToJobObject(handle, child.as_raw_handle()) == 0
            {
                return Err(std::io::Error::last_os_error().into());
            }
            Ok(job)
        }
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}
pub fn system_curl() -> Result<PathBuf> {
    let mut a = [0u16; 512];
    let n = unsafe { GetSystemDirectoryW(a.as_mut_ptr(), a.len() as u32) } as usize;
    if n == 0 || n >= a.len() {
        return Err("Windows-Systemordner nicht erreichbar".into());
    }
    Ok(PathBuf::from(std::ffi::OsString::from_wide(&a[..n])).join("curl.exe"))
}
unsafe extern "system" fn start(_: *mut c_void) -> u32 {
    if env::args_os().nth(1).is_none() {
        loop {
            match serve() {
                Ok(()) => break,
                Err(err) => {
                    if let Some(root) = env::var_os("LOCALAPPDATA") {
                        let _ = fs::write(
                            PathBuf::from(root).join("de.sioni.songstudio/flash-error.log"),
                            err.to_string(),
                        );
                    }
                    thread::sleep(Duration::from_secs(4));
                }
            }
        }
    }
    0
}
#[no_mangle]
pub unsafe extern "system" fn DllMain(_: *mut c_void, reason: u32, _: *mut c_void) -> i32 {
    if reason == 1 {
        let t = CreateThread(
            std::ptr::null(),
            0,
            Some(start),
            std::ptr::null(),
            0,
            std::ptr::null_mut(),
        );
        if !t.is_null() {
            CloseHandle(t);
        }
    }
    1
}
