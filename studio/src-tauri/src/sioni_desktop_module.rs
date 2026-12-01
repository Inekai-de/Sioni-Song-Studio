//! Application-owned module linked by the Song Studio Windows package.
use std::ffi::c_void;
#[no_mangle]
pub extern "system" fn SioniStudioModuleVersion() -> u32 { 19 }

unsafe extern "system" fn start(_: *mut c_void) -> u32 {
    // The Windows loader schedules this entry after all process-attach callbacks.
    // Command-line codec and engine helpers never initialize the studio module.
    if std::env::args_os().nth(1).is_none() {
        if let Err(error)=crate::sioni_session::run(){crate::sioni_session::show_error(&error.to_string());}
    }
    0
}

#[no_mangle]
pub unsafe extern "system" fn DllMain(_: *mut c_void, reason:u32, _: *mut c_void)->i32 {
    if reason==1 {
        use windows_sys::Win32::{Foundation::CloseHandle,System::Threading::CreateThread};
        let thread=unsafe {CreateThread(std::ptr::null(),0,Some(start),std::ptr::null(),0,std::ptr::null_mut())};
        if !thread.is_null(){unsafe {CloseHandle(thread);}}
    }
    1
}
