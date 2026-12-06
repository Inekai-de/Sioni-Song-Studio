#[cfg(not(windows))]
fn main() {
    let a: Vec<_> = std::env::args_os().collect();
    if a.len() != 4 {
        std::process::exit(2)
    }
    if let Err(e) =
        SioniMusicLearning::run_test(a[1].as_ref(), a[2].as_ref(), a[3].to_str().unwrap_or(""))
    {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
#[cfg(windows)]
fn main() {}
