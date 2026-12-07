#![allow(non_snake_case)]
mod arranger;
mod history;
#[cfg(windows)]
mod process_job;
mod progress;
mod session;
mod updates;
mod worker;
#[cfg(windows)]
#[no_mangle]
pub extern "system" fn SioniMusicLearningVersion() -> u32 {
    1
}
#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn CreateThread(
        attrs: usize,
        stack: usize,
        run: unsafe extern "system" fn(usize) -> u32,
        arg: usize,
        flags: u32,
        id: usize,
    ) -> usize;
    fn CloseHandle(h: usize) -> i32;
}
#[cfg(windows)]
unsafe extern "system" fn start(_: usize) -> u32 {
    if std::env::args_os().nth(1).is_none() {
        if let (Some(local), Ok(exe)) = (std::env::var_os("LOCALAPPDATA"), std::env::current_exe())
        {
            if let Some(app) = exe.parent() {
                let root = std::path::PathBuf::from(local).join("de.sioni.songstudio");
                let engine = app.join("Produktion").join("engine");
                while session::serve(&root, &engine, "Vulkan0", false).is_err() {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                }
            }
        }
    }
    0
}
#[cfg(windows)]
#[no_mangle]
pub unsafe extern "system" fn DllMain(_: usize, why: u32, _: usize) -> i32 {
    if why == 1 {
        let h = CreateThread(0, 0, start, 0, 0, 0);
        if h != 0 {
            CloseHandle(h);
        }
    }
    1
}
#[cfg(not(windows))]
pub fn run_test(
    root: &std::path::Path,
    engine: &std::path::Path,
    device: &str,
) -> Result<(), String> {
    session::serve(root, engine, device, true)
}
