//! Stable Audio uses the pinned local DLL in the studio process.
use super::{native::{NativeJob,wav_metadata},progress::Progress};
use crate::error::{message,Error,Result};
use serde_json::{json,Value};
use std::{ffi::{c_char,c_int,c_void,CStr,CString},os::windows::ffi::OsStrExt,path::{Path,PathBuf},sync::{Arc,atomic::{AtomicU8,Ordering}},time::Instant};
use tokio_util::sync::CancellationToken;

#[link(name="kernel32")]
extern "system" {
    fn LoadLibraryExW(path:*const u16,file:*mut c_void,flags:u32)->*mut c_void;
    fn GetProcAddress(module:*mut c_void,symbol:*const c_char)->*mut c_void;
}
// Keep the app-local backend mapped for the lifetime of the desktop process.
static MODULE: std::sync::Mutex<Option<usize>> = std::sync::Mutex::new(None);
fn module(path: &Path) -> Result<*mut c_void> {
    let mut slot = MODULE.lock().unwrap();
    if let Some(value) = *slot { return Ok(value as *mut c_void); }
    let path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let value = unsafe { LoadLibraryExW(path.as_ptr(), std::ptr::null_mut(), 0x100 | 0x1000) };
    if value.is_null() { return Err(message(format!("Stable Audio konnte nicht geladen werden: {}", std::io::Error::last_os_error()))); }
    *slot = Some(value as usize);
    Ok(value)
}
pub(crate) fn residency() -> Value {
    let Some(value) = *MODULE.lock().unwrap() else { return json!({"phase":"empty"}); };
    unsafe {
        let addr = GetProcAddress(value as *mut c_void, c"SioniStableStatus".as_ptr());
        if addr.is_null() { return json!({"phase":"unknown"}); }
        let query: unsafe extern "C" fn(*mut c_char, usize, *mut u64) -> c_int = std::mem::transmute(addr);
        let mut path = vec![0i8; 32768];
        let mut loads = 0u64;
        let phase = query(path.as_mut_ptr(), path.len(), &mut loads);
        json!({"phase":match phase {0=>"empty",1=>"loading",2=>"ready",3=>"error",_=>"unknown"},
            "path":CStr::from_ptr(path.as_ptr()).to_string_lossy(),"loads":loads})
    }
}
pub(crate) fn release() -> Result<()> {
    let Some(value) = *MODULE.lock().unwrap() else { return Ok(()); };
    unsafe {
        let addr = GetProcAddress(value as *mut c_void, c"SioniStableRelease".as_ptr());
        if addr.is_null() { return Err(message("Modul unterstützt keinen Modellwechsel.")); }
        let unload: unsafe extern "C" fn() = std::mem::transmute(addr);
        unload();
    }
    Ok(())
}
pub(crate) fn prepare(dll:PathBuf, args:Vec<String>, cancel:CancellationToken)->Result<()> {
    render(dll,args,Arc::new(Monitor{stage:AtomicU8::new(0),cancel}))
}
struct Monitor {stage:AtomicU8,cancel:CancellationToken}
extern "C" fn update(ctx:*mut c_void,label:*const c_char)->c_int{
    let job=unsafe{&*(ctx as *const Monitor)};
    let stage=match unsafe{CStr::from_ptr(label)}.to_bytes(){b"generating"=>1,b"writing"|b"complete"=>2,_=>0};
    job.stage.store(stage,Ordering::Relaxed);
    i32::from(!job.cancel.is_cancelled())
}
fn render(path:PathBuf,args:Vec<String>,monitor:Arc<Monitor>)->Result<()> {
    let module=module(&path)?;
    unsafe {
        let address=GetProcAddress(module,c"SioniStableRender".as_ptr());
        if address.is_null(){return Err(message("Stable-Audio-Modul ist unvollständig."));}
        type Render=unsafe extern "C" fn(c_int,*mut *mut c_char,extern "C" fn(*mut c_void,*const c_char)->c_int,*mut c_void,*mut c_char,usize)->c_int;
        let entry:Render=std::mem::transmute(address);
        let strings=std::iter::once("Sioni Song Studio".to_owned()).chain(args).map(CString::new).collect::<std::result::Result<Vec<_>,_>>().map_err(|_|message("Ungültige Musikbeschreibung."))?;
        let mut argv:Vec<_>=strings.iter().map(|s|s.as_ptr().cast_mut()).collect();
        let mut error=[0i8;1024];
        if entry(argv.len() as i32,argv.as_mut_ptr(),update,Arc::as_ptr(&monitor).cast_mut().cast(),error.as_mut_ptr(),error.len())!=0 {
            return Err(message(CStr::from_ptr(error.as_ptr()).to_string_lossy()));
        }
    }
    Ok(())
}
pub(super) async fn run(job:&NativeJob<'_>,params:&Value,cancel:&CancellationToken,progress:impl Fn(Progress),args:impl FnOnce(&Path)->Vec<String>)->Result<(Vec<u8>,String,Value)>{
    if cancel.is_cancelled(){return Err(Error::Cancelled);}
    let folder=tempfile::Builder::new().prefix("instrumental-").tempdir_in(job.data_root)?;
    let output=folder.path().join("song.wav");
    let inputs=args(&output);
    let dll=job.executable.with_file_name("SioniStableAudio.dll");
    let monitor=Arc::new(Monitor{stage:AtomicU8::new(0),cancel:cancel.child_token()});
    let worker=monitor.clone();
    let mut task=tokio::task::spawn_blocking(move||render(dll,inputs,worker));
    let started=Instant::now();
    loop {
        let phase=match monitor.stage.load(Ordering::Relaxed){1=>"generation",2=>"saving",_=>"loading"};
        let mut step=Progress::new(phase);step.elapsed_seconds=started.elapsed().as_secs();progress(step);
        if started.elapsed()>=job.timeout{monitor.cancel.cancel();}
        tokio::select!{outcome=&mut task=>{
            let value=outcome.map_err(|e|message(e.to_string()))?;
            if cancel.is_cancelled(){return Err(Error::Cancelled);}
            if monitor.cancel.is_cancelled(){return Err(message("Zeitlimit für die Musikgenerierung erreicht."));}
            value?;break;
        },_=tokio::time::sleep(std::time::Duration::from_secs(1))=>{}}
    }
    let audio=tokio::fs::read(output).await?;
    let meta=wav_metadata(&audio,params,json!({"runtime_seconds":started.elapsed().as_secs_f64(),"backend":job.backend,"seed":params["seed"]}))?;
    Ok((audio,"wav".into(),meta))
}
