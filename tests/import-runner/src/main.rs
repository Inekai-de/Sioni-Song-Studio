// The import module is the application's Rust implementation. The runner replaces the
// window/event host with stdin/stdout and supplies the small database API it uses.
#![allow(dead_code, unused_imports)]
mod import;
mod error {
    #[derive(Debug, thiserror::Error)]
    pub enum Error {
        #[error("{0}")] Io(#[from] std::io::Error),
        #[error("{0}")] Sql(#[from] rusqlite::Error),
        #[error("{0}")] Json(#[from] serde_json::Error),
        #[error("{0}")] Message(String),
        #[error("cancelled")] Cancelled,
    }
    pub type Result<T> = std::result::Result<T,Error>;
    pub fn message(value: impl Into<String>) -> Error { Error::Message(value.into()) }
}
mod types { pub fn id() -> String {uuid::Uuid::new_v4().simple().to_string()} }
mod db {
    use crate::error::{message,Result};
    use rusqlite::Connection;
    use std::{path::{Path,PathBuf},sync::{Mutex,MutexGuard}};
    pub struct Database {pub root:PathBuf,connection:Mutex<Connection>}
    pub struct Settings {pub songs_dir:String}
    impl Database {
        pub fn open(root:&Path)->Result<Self> {
            std::fs::create_dir_all(root)?;
            let connection=Connection::open(root.join("music.db"))?;
            connection.execute_batch(include_str!("schema.sql"))?;
            Ok(Self{root:root.into(),connection:Mutex::new(connection)})
        }
        pub fn lock(&self)->MutexGuard<'_,Connection>{self.connection.lock().unwrap()}
        pub fn settings(&self)->Result<Settings>{Ok(Settings{songs_dir:self.root.join("songs").to_string_lossy().into_owned()})}
        pub fn busy(&self)->Result<bool>{Ok(self.lock().query_row("SELECT COUNT(*) FROM songs WHERE status IN ('running','queued')",[],|row|row.get::<_,u32>(0))?>0)}
        pub fn audio_files(&self)->Result<Vec<String>>{
            let con=self.lock();
            let mut stmt=con.prepare("SELECT DISTINCT file FROM songs WHERE file IS NOT NULL AND audio_missing=0 ORDER BY file")?;
            let data=stmt.query_map([],|row| row.get(0))?.collect::<std::result::Result<_,_>>()?;
            Ok(data)
        }
    }
    pub fn safe_song_path(root:&Path,file:&str)->Result<PathBuf>{
        if file.is_empty() || Path::new(file).file_name().and_then(|f|f.to_str())!=Some(file) || file.contains(['/', '\\']) {return Err(message("invalid file"));}
        Ok(root.join(file))
    }
}
fn main() -> Result<(),Box<dyn std::error::Error>>{
    let args:Vec<_>=std::env::args().collect();
    let db=db::Database::open(std::path::Path::new(&args[2]))?;
    let req=serde_json::from_reader(std::io::stdin())?;
    let result=match args[1].as_str(){
        "preview_import"=>serde_json::to_value(import::preview(&db,&req)?)?,
        "import_library"=>serde_json::to_value(import::import_library(&db,&req,&tokio_util::sync::CancellationToken::new(),|_|{})?)?,
        _=>return Err("unrecognized operation".into())
    };
    println!("{}",result);
    Ok(())
}
