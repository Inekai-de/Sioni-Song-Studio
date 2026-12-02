//! The native music service has no window. The existing studio opens individual tools in place.
use crate::{catalog, db::Database, error::{message, Result}, sioni_library, sioni_session, state::AppState};
use axum::{body::{Body, Bytes}, extract::{DefaultBodyLimit, Path as RoutePath, Query, Request, State}, http::{header, StatusCode}, middleware::{self, Next}, response::{IntoResponse, Response}, routing::{get, post}, Json, Router};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use std::{collections::{HashMap,VecDeque}, path::{Path,PathBuf}, sync::{Arc,Mutex}, time::{Duration,Instant}};
use tauri::{AppHandle, Listener, Manager};
use tokio_util::sync::CancellationToken;

pub fn start(app:&AppHandle, root:&Path, primary:&Path, resources:&Path)->Result<Arc<AppState>> {
    let dir=root.join("Produktion");
    let db=Database::open(&dir)?;
    db.lock().execute_batch("CREATE TABLE IF NOT EXISTS sioni_links(id TEXT PRIMARY KEY,origin TEXT NOT NULL); DELETE FROM settings WHERE key IN ('phone_access','phone_access_token');")?;
    sioni_library::prepare(&db,primary,None,None)?;
    crate::sandbox::initialize(&dir)?;
    crate::catalog::hugging_face::initialize(&dir);
    let state=Arc::new(AppState::new(db,resources.to_owned()));
    state.restore_setup()?;
    app.manage(state.clone());
    tauri::async_runtime::spawn(crate::jobs::worker(state.clone(),app.clone()));
    Ok(state)
}
pub async fn dispatch(app:&AppHandle,state:&Arc<AppState>,v:&Value,dir:&Path,id:&str,cancel:&CancellationToken)->Result<Value>{
    match v["action"].as_str(){
        Some("stable-start")=>crate::sioni_stable::accept(state,app,v),
        Some("model-library")=>crate::model_commands::catalog_data(state),
        Some("model-resident")=>Ok(crate::sioni_models::current().await),
        Some("model-load")=>crate::sioni_models::select(state,v,cancel).await,
        Some("model-remove")=>crate::sioni_models::remove(state,&state.db.root.parent().ok_or_else(||message("Studioordner fehlt."))?.join("music.db"),v),
        Some("stable-model" | "model-install" | "model-import") => {
            let selection: catalog::Selection = if v["action"] == "stable-model" {
                crate::sioni_stable::selection(v["profile"].as_str().unwrap_or(""))?
            } else { serde_json::from_value(v["selection"].clone())? };
            let transfer = state.runtime.transfer("models", &selection.synthesis)?;
            let settings = state.db.settings()?;
            let catalog = catalog::catalog();
            let import = v["action"] == "model-import";
            if !import { catalog::ensure_runtime(&selection, &state.resources, &state.db.root)?; }
            let stop = transfer.cancellation();
            let throttle = Mutex::new(Instant::now() - Duration::from_secs(2));
            let report = |p: crate::download::DownloadProgress| {
                let mut last = throttle.lock().unwrap();
                if last.elapsed() >= Duration::from_millis(350) || p.downloaded == p.total {
                    let _ = sioni_session::respond(dir, id, json!({"state":"download","done":p.downloaded,"total":p.total,"phase":p.phase,"file":p.file}));
                    *last = Instant::now();
                }
            };
            let run = async {
                if import {
                    let source = v["folder"].as_str().ok_or_else(|| message("model_import_folder"))?;
                    let files = catalog.required(&selection)?;
                    return catalog::local_import::import(&files, Path::new(source), Path::new(&settings.models_dir), &state.db.root, &stop, report).await;
                }
                let mut access: Option<String> = None;
                if v["prompt_token"] == true {
                    let gated = catalog.profile(&selection).is_some_and(|p| p.upstream_sources.iter().any(|s| s.gated));
                    if !gated { return Err(message("hf_token_invalid")); }
                    #[cfg(windows)]
                    {
                        let locale = v["locale"].as_str().unwrap_or("en").to_owned();
                        access = Some(tokio::task::spawn_blocking(move || crate::hugging_face_token::prompt_for_download(&locale))
                            .await.map_err(|e| message(e.to_string()))??);
                    }
                }
                catalog::prepare_profile_with_access(&catalog, &state.db, &settings, &selection, &stop, report, access.as_deref()).await
            };
            sioni_session::respond(dir, id, json!({"state":"download","done":0,"total":0}))?;
            tokio::select! {
                biased;
                _=cancel.cancelled()=>{stop.cancel(); return Err(crate::error::Error::Cancelled);}
                outcome=run=>outcome?,
            }
            Ok(json!({"installed":true}))
        }
        Some("stable-title-model")=>{
            let transfer=state.runtime.transfer("models","sioni-title-model")?; let token=transfer.cancellation();
            let settings=state.db.settings()?; let models=Path::new(&settings.models_dir);
            let throttle=Mutex::new(Instant::now()-Duration::from_secs(2));
            sioni_session::respond(dir,id,json!({"state":"download","done":0,"total":0}))?;
            tokio::select!{
                _=cancel.cancelled()=>{token.cancel();return Err(message("Abgebrochen."));}
                result=crate::titles::install(&state.db.root,models,&token,|p|{
                    let mut last=throttle.lock().unwrap();
                    if last.elapsed()>=Duration::from_millis(450)||p.downloaded==p.total{
                        let _=sioni_session::respond(dir,id,json!({"state":"download","done":p.downloaded,"total":p.total}));*last=Instant::now();
                    }
                })=>result?,
            }; Ok(json!({"title_model":true}))
        }
        Some("duration-fit")=>{
            let db=state.db.root.parent().ok_or_else(||message("Musikbibliothek fehlt."))?.join("music.db");
            crate::sioni_duration::legacy(&state.resources,&db,dir,v["song"].as_str().unwrap_or(""),cancel).await
        }
        Some("mp3-export")=>{
            sioni_session::respond(dir,id,json!({"state":"render"}))?;
            crate::sioni_mp3::export(state,v,cancel).await
        }
        Some("queue-read")=>crate::commands::work_queue(app.state::<Arc<AppState>>()).await,
        Some("queue-cancel")=>{
            let job=v["job"].as_str().ok_or_else(||message("Auftrag fehlt."))?.to_owned();
            let s=app.state::<Arc<AppState>>();
            match v["kind"].as_str(){
                Some("song")=>{crate::commands::cancel_song(s,app.clone(),job)?;},
                Some("download")=>crate::commands::cancel_download(job),
                Some("separation")=>{crate::stems::desktop::stem_cancel(s,app.clone(),job)?;},
                Some("export")=>{crate::stems::desktop::stem_cancel_export(s,app.clone(),job)?;},
                Some("stem_generation")=>crate::stems::desktop::stem_cancel_track_generation(s,Some(job)),
                _=>return Err(message("Unbekannter Auftrag.")),
            } Ok(Value::Null)
        }
        Some("tool-open")=>panel(app,state,v).await,
        Some("tool-close")=>{
            let mut active=PANEL.lock().await;
            if active.as_ref().is_some_and(|(t,_)|Some(t.token.as_str())==v["token"].as_str()){
                if let Some((t,stop))=active.take(){for event in t.listeners.lock().unwrap().drain(..){app.unlisten(event);}stop.cancel();}
            } Ok(Value::Null)
        }
        // Requests left by a closed 0.1.12 window never open another user interface.
        Some("remix"|"stems"|"mix"|"queue"|"create")=>Ok(Value::Null),
        _=>Err(message("Unbekanntes Werkzeug."))
    }
}
#[derive(Clone)]
struct Tools {
    app:AppHandle, host:String, token:String,
    listeners:Arc<Mutex<Vec<tauri::EventId>>>,
    files:Arc<Mutex<VecDeque<(String,PathBuf)>>>,
    events:Arc<Mutex<(u64,VecDeque<(u64,String,Value)>)>>,
}
static PANEL:tokio::sync::Mutex<Option<(Tools,CancellationToken)>>=tokio::sync::Mutex::const_new(None);
async fn panel(app:&AppHandle,state:&Arc<AppState>,v:&Value)->Result<Value>{
    let mode=v["mode"].as_str().filter(|v|matches!(*v,"queue"|"create"|"remix"|"mix"|"stems")).ok_or_else(||message("Unbekanntes Werkzeug."))?;
    let mut slot=PANEL.lock().await;
    if slot.is_none(){
        let socket=tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST,0)).await?;
        let t=Tools{app:app.clone(),host:socket.local_addr()?.to_string(),token:uuid::Uuid::new_v4().simple().to_string(),files:Default::default(),events:Default::default(),listeners:Default::default()};
        for name in ["library-changed","queue-changed","work-queue-changed","models-changed","settings-changed","stem-models-changed","stem-generation-progress","generation-progress","model-download-progress","stem-download-progress","engine-download-progress","setup-progress"]{
            let events=t.events.clone();
            let listener=app.listen_any(name, move |event|{
                let mut log=events.lock().unwrap();log.0+=1;let seq=log.0;
                let data=serde_json::from_str(event.payload()).unwrap_or(Value::Null);
                log.1.push_back((seq,name.to_string(),data));if log.1.len()>128{log.1.pop_front();}
            });t.listeners.lock().unwrap().push(listener);
        }
        let routes=Router::new().route("/",get(||async{axum::response::Html(include_str!("../resources/panels/index.html"))}))
            .route("/panel.js",get(||async{([(header::CONTENT_TYPE,"application/javascript; charset=utf-8")],include_bytes!("../resources/panels/panel.js").as_slice())}))
            .route("/worklet.js",get(||async{([(header::CONTENT_TYPE,"application/javascript")],include_bytes!("../resources/panels/worklet.js").as_slice())}))
            .route("/decode.js",get(||async{([(header::CONTENT_TYPE,"application/javascript")],include_bytes!("../resources/panels/decode.js").as_slice())}))
            .route("/panel.css",get(||async{([(header::CONTENT_TYPE,"text/css; charset=utf-8")],include_bytes!("../resources/panels/panel.css").as_slice())}))
            .route("/command/{name}",post(command)).route("/media/{key}",get(media)).route("/upload/{kind}",post(upload))
            .layer(DefaultBodyLimit::max(crate::reference_audio::MAX_REMIX_BYTES))
            .layer(middleware::from_fn_with_state(t.clone(),gate)).with_state(t.clone());
        let stop=state.runtime.cancellation().child_token();
        let server_stop=stop.clone();
        tokio::spawn(async move{let _=axum::serve(socket,routes).with_graceful_shutdown(server_stop.cancelled_owned()).await;});
        *slot=Some((t,stop));
    }
    let (tools,_)=slot.as_ref().unwrap();
    Ok(json!({"url":format!("http://{}/",tools.host),"token":tools.token,"mode":mode}))
}
async fn gate(State(t):State<Tools>,request:Request,next:Next)->Response{
    let h=request.headers();
    let host=h.get(header::HOST).and_then(|v|v.to_str().ok());
    if host!=Some(t.host.as_str()) {return StatusCode::FORBIDDEN.into_response();}
    if request.method()==axum::http::Method::POST {
        let expected=format!("http://{}",t.host);
        if h.get(header::ORIGIN).and_then(|v|v.to_str().ok()).is_some_and(|o|o!=expected) ||
            h.get(header::AUTHORIZATION).and_then(|v|v.to_str().ok()).and_then(|v|v.strip_prefix("Bearer "))!=Some(&t.token) {return StatusCode::FORBIDDEN.into_response();}
    }
    let mut res=next.run(request).await;
    res.headers_mut().insert(header::CONTENT_SECURITY_POLICY,header::HeaderValue::from_static("default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' blob: data:;media-src 'self' blob:;connect-src 'self';object-src 'none';base-uri 'none';frame-ancestors http://tauri.localhost https://tauri.localhost"));
    res.headers_mut().insert(header::REFERRER_POLICY,header::HeaderValue::from_static("no-referrer"));
    res.headers_mut().insert(header::CACHE_CONTROL,header::HeaderValue::from_static("no-store"));
    res
}
fn failure(e:impl ToString)->Response{(StatusCode::BAD_REQUEST,Json(json!({"error":e.to_string()}))).into_response()}
fn arg<T:DeserializeOwned>(v:&Value,k:&str)->Result<T>{Ok(serde_json::from_value(v.get(k).cloned().unwrap_or(Value::Null))?)}
fn expose(t:&Tools,path:PathBuf)->String{
    let mut files=t.files.lock().unwrap();
    if let Some((id,_))=files.iter().find(|(_,p)|p==&path){return format!("/media/{id}");}
    let id=uuid::Uuid::new_v4().simple().to_string();files.push_back((id.clone(),path));
    if files.len()>512{files.pop_front();} format!("/media/{id}")
}
async fn media(State(t):State<Tools>,RoutePath(key):RoutePath<String>)->Response{
    let path=t.files.lock().unwrap().iter().find(|(k,_)|k==&key).map(|(_,p)|p.clone());
    let Some(path)=path else{return StatusCode::NOT_FOUND.into_response()};
    match tokio::fs::File::open(&path).await{
        Ok(f)=>{let kind=match path.extension().and_then(|p|p.to_str()).unwrap_or(""){"mp3"=>"audio/mpeg","flac"=>"audio/flac","png"=>"image/png",_=>"audio/wav"}; ([(header::CONTENT_TYPE,kind)],Body::from_stream(tokio_util::io::ReaderStream::new(f))).into_response()},
        Err(_)=>StatusCode::NOT_FOUND.into_response(),
    }
}
async fn upload(State(t):State<Tools>,RoutePath(kind):RoutePath<String>,Query(query):Query<HashMap<String,String>>,data:Bytes)->Response{
    let state=t.app.state::<Arc<AppState>>();let name=query.get("filename").map(String::as_str).unwrap_or("audio.wav");
    let result=match kind.as_str(){
        "stems"=>crate::stems::source::upload(&state,name,data.to_vec()).await.and_then(|v|Ok(serde_json::to_value(v)?)),
        "remix"=>crate::reference_audio::stage_remix_upload(&state.db.root,name.to_owned(),&data).and_then(|v|Ok(serde_json::to_value(v)?)),
        _=>Err(message("Unbekannte Audiodatei.")),
    };
    match result {Ok(v)=>Json(v).into_response(),Err(e)=>failure(e)}
}
async fn command(State(t):State<Tools>,RoutePath(name):RoutePath<String>,Json(args):Json<Value>)->Response{
    use tauri::ipc::{IpcResponse,InvokeResponseBody};
    let app=&t.app;let s=app.state::<Arc<AppState>>();
    if name=="read_song_audio"||name=="stem_spectral_audition"{
        let body=async{
            let id=arg(&args,"id")?;
            if name=="read_song_audio"{crate::commands::read_song_audio(s,id).await}
            else{crate::stems::desktop::stem_spectral_audition(s,id,arg(&args,"role")?,arg(&args,"selection")?).await}
        }.await;
        return match body{Ok(v)=>match v.body(){Ok(InvokeResponseBody::Raw(b))=>([(header::CONTENT_TYPE,"application/octet-stream")],b).into_response(),_=>failure("audio_read")},Err(e)=>failure(e)};
    }
    let result=async{
        if name=="panel_events" {
            let since=args["since"].as_u64().unwrap_or(0);let log=t.events.lock().unwrap();return Ok(json!({"cursor":log.0,"events":log.1.iter().filter(|(n,_,_)|*n>since).collect::<Vec<_>>()}));
        }
        if name=="stem_source_audio"||name=="stem_project_audio"{
            let path=if name=="stem_source_audio"{crate::stems::desktop::stem_source_audio(s,app.clone(),arg(&args,"id")?)?}
            else{crate::stems::desktop::stem_project_audio(s,app.clone(),arg(&args,"id")?,arg(&args,"role")?)?};
            return Ok(json!(expose(&t,PathBuf::from(path))));
        }
        if name=="get_song" {
            let song=s.db.song(&arg::<String>(&args,"id")?)?;
            let mut v=serde_json::to_value(&song)?;
            if let Some(p)=song.audio_path(){v["path"]=json!(expose(&t,p.into()));}return Ok(v);
        }
        if name=="stem_generate_track"{
            let events=t.events.clone();
            let channel=tauri::ipc::Channel::new(move |body|{
                if let InvokeResponseBody::Json(raw)=body{
                    let mut log=events.lock().unwrap();log.0+=1;let n=log.0;log.1.push_back((n,"stem-generation-progress".into(),serde_json::from_str(&raw).unwrap_or(Value::Null)));if log.1.len()>128{log.1.pop_front();}
                }Ok(())
            });
            let r=crate::stems::desktop::stem_generate_track(s,app.clone(),arg(&args,"id")?,arg(&args,"request")?,channel).await?;return Ok(serde_json::to_value(r)?);
        }
        include!("sioni_tool_routes.rs")
    }.await;
    match result {Ok(v)=>Json(v).into_response(),Err(e)=>failure(e)}
}
