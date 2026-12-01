// Exercise the shipping publish implementation with the original library schema.
#![allow(dead_code)]
use rusqlite::Connection;
use std::path::Path;

mod error {
    #[derive(Debug, thiserror::Error)]
    pub enum Error {
        #[error("{0}")] Sql(#[from] rusqlite::Error),
        #[error("{0}")] Io(#[from] std::io::Error),
        #[error("{0}")] Message(String),
    }
    pub type Result<T> = std::result::Result<T, Error>;
    pub fn message(value: impl Into<String>) -> Error { Error::Message(value.into()) }
}
mod db {
    use crate::error::Result;
    use rusqlite::Connection;
    use std::{path::Path, sync::{Mutex, MutexGuard}};
    pub struct Database(Mutex<Connection>);
    pub struct Song { pub result_meta: Option<serde_json::Value> }
    impl Database {
        pub fn sioni_catalog(root: &Path) -> Result<Self> {
            std::fs::create_dir_all(root)?;
            let conn = Connection::open(root.join("music.db"))?;
            conn.execute_batch(include_str!("../src/schema.sql"))?;
            conn.execute_batch("ALTER TABLE songs ADD COLUMN output_kind TEXT NOT NULL DEFAULT 'audio'")?;
            Ok(Self(Mutex::new(conn)))
        }
        pub fn lock(&self) -> MutexGuard<'_, Connection> { self.0.lock().unwrap() }
        pub fn song(&self, id: &str) -> Result<Song> {
            let raw: Option<String> = self.lock().query_row("SELECT result_meta FROM songs WHERE id=?1", [id], |r| r.get(0))?;
            Ok(Song {result_meta: raw.and_then(|s| serde_json::from_str(&s).ok())})
        }
    }
}
#[path="../../../studio/src-tauri/src/sioni_library.rs"]
mod library;
fn state(target: &Connection) -> (String, String, i32, Option<String>) {
    target.query_row("SELECT status,title,favorite,file FROM songs WHERE id='take'", [], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).unwrap()
}
fn run(folder: &Path) -> error::Result<()> {
    let primary=folder.join("music.db");
    let target=Connection::open(&primary)?;
    target.execute_batch(include_str!("../src/schema.sql"))?;
    target.execute_batch("INSERT INTO songs(id,group_id,created_at,status,caption,seed,params,file,title) VALUES('original','g','today','done','',7,'{}','Original.wav','Mein vorhandener Song')")?;
    let native=library::catalog(&folder.join("Produktion"))?;
    library::prepare(&native,&primary,Some("original"),None)?;
    native.lock().execute_batch(r#"INSERT INTO songs(id,group_id,created_at,status,title,caption,seed,params) VALUES('take','request','today','queued','Mein Instrumental','piano',41,'{"model_selection":{"provider":"stable-audio-3"}}')"#)?;
    assert_eq!(library::publish(&native,&primary)?,1);
    assert_eq!(state(&target).0,"sioni-queued");
    assert_eq!(target.query_row("SELECT json_extract(params,'$.song_engine') FROM songs WHERE id='take'", [],|r|r.get::<_,String>(0))?,"stable-audio");
    target.execute_batch("UPDATE songs SET title='Klavier bei Nacht',favorite=1 WHERE id='take'")?;
    native.lock().execute_batch("UPDATE songs SET status='running',started_at='today' WHERE id='take'")?;
    assert_eq!(library::publish(&native,&primary)?,1);
    assert_eq!(state(&target).0,"sioni-running");
    native.lock().execute_batch("UPDATE songs SET status='done',finished_at='today',file='Instrumental.wav' WHERE id='take'")?;
    assert_eq!(library::publish(&native,&primary)?,1);
    assert_eq!(state(&target),("done".into(),"Klavier bei Nacht".into(),1,Some("Instrumental.wav".into())));
    assert_eq!(library::publish(&native,&primary)?,0);
    assert_eq!(target.query_row("SELECT COUNT(*) FROM songs",[],|r|r.get::<_,i64>(0))?,2);
    target.execute_batch("DELETE FROM songs WHERE id='take'")?;
    assert_eq!(library::publish(&native,&primary)?,0);
    assert_eq!(target.query_row("SELECT title FROM songs",[],|r|r.get::<_,String>(0))?,"Mein vorhandener Song");
    Ok(())
}
#[test]
fn queued_and_playable_take_share_one_library_row() {
    let temp=std::env::temp_dir().join(format!("sioni-library-{}",uuid::Uuid::new_v4()));
    std::fs::create_dir(&temp).unwrap();
    let result=run(&temp);
    std::fs::remove_dir_all(&temp).unwrap();
    result.unwrap();
}
