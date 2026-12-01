import {stableNames,isStableOriginal,packageInstaller,importLabel} from "./model-packages.jsx";
import {send} from "./production-tools.jsx";

const translations={
 de:["Modelle & Geräte","Im Speicher","Kein Musikmodell geladen","Installiert","Verfügbare Modelle","Modelle durchsuchen","Installieren","In den Speicher laden","Löschen","Modell löschen?","Die Modelldateien werden von diesem Gerät entfernt. Deine Songs bleiben erhalten.","Abbrechen","Geladen","Wird geladen","Keine passenden Modelle","Teilweise vorhanden","Weitere ACE-Step-Einstellungen","Ausgewählt","Erneut versuchen","Installiert wird","Kein installiertes Musikmodell","Dateien","Andere Anbieter","Alle Anbieter","Hardware","Engine läuft · Modellname nicht gemeldet","Herunterladen","Prüfen und laden"],
 en:["Models & devices","In memory","No music model loaded","Installed","Available models","Search models","Install","Load into memory","Delete","Delete model?","The model files will be removed from this device. Your songs will be kept.","Cancel","Loaded","Loading","No matching models","Partially installed","Advanced ACE-Step options","Selected","Retry","Installing","No installed music models","Files","Other providers","All providers","Hardware","Engine running · model name unavailable","Download","Verify and load"],
 fr:["Modèles et appareils","En mémoire","Aucun modèle chargé","Installés","Modèles disponibles","Rechercher","Installer","Charger en mémoire","Supprimer","Supprimer ce modèle ?","Les fichiers du modèle seront supprimés. Vos titres seront conservés.","Annuler","Chargé","Chargement","Aucun résultat","Installation partielle","Options ACE-Step","Sélectionné","Réessayer","Installation","Aucun modèle installé","Fichiers","Autres fournisseurs","Tous les fournisseurs","Matériel","Moteur actif · nom indisponible","Télécharger","Vérifier et charger"],
 es:["Modelos y dispositivos","En memoria","Ningún modelo cargado","Instalados","Modelos disponibles","Buscar modelos","Instalar","Cargar en memoria","Eliminar","¿Eliminar el modelo?","Se eliminarán los archivos del modelo. Tus canciones se conservarán.","Cancelar","Cargado","Cargando","Sin resultados","Instalación parcial","Opciones de ACE-Step","Seleccionado","Reintentar","Instalando","No hay modelos instalados","Archivos","Otros proveedores","Todos los proveedores","Hardware","Motor activo · sin nombre de modelo","Descargar","Verificar y cargar"],
 it:["Modelli e dispositivi","In memoria","Nessun modello caricato","Installati","Modelli disponibili","Cerca modelli","Installa","Carica in memoria","Elimina","Eliminare il modello?","I file del modello verranno rimossi. I brani saranno conservati.","Annulla","Caricato","Caricamento","Nessun risultato","Installazione parziale","Opzioni ACE-Step","Selezionato","Riprova","Installazione","Nessun modello installato","File","Altri fornitori","Tutti i fornitori","Hardware","Motore attivo · nome sconosciuto","Scarica","Verifica e carica"],
 pt:["Modelos e dispositivos","Na memória","Nenhum modelo carregado","Instalados","Modelos disponíveis","Pesquisar modelos","Instalar","Carregar na memória","Excluir","Excluir modelo?","Os arquivos do modelo serão removidos. Suas músicas serão mantidas.","Cancelar","Carregado","Carregando","Nenhum resultado","Instalação parcial","Opções do ACE-Step","Selecionado","Tentar de novo","Instalando","Nenhum modelo instalado","Arquivos","Outros provedores","Todos os provedores","Hardware","Motor ativo · nome indisponível","Baixar","Verificar e carregar"]
};
const id=s=>s?.synthesis||"";
const normalize=p=>(p||"").replaceAll("\\","/").toLowerCase();
const countBytes=(bytes,locale)=>new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(bytes/1024**3)+" GiB";
const basename=f=>f.split(/[/\\]/).pop();
let wanted="",warmController,prepared,pending=false;
export function retainModel(backend, selection, passive=false, force=false) {
  const key=selection?JSON.stringify([selection.provider,selection.synthesis,selection.language||""]):"";
  if(wanted===key && prepared && (!force || pending))return prepared;
  warmController?.abort();warmController=new AbortController();wanted=key;
  const request=send(backend,{action:"model-load",selection,passive},()=>{},warmController.signal);
  pending=true;prepared=request;
  request.then(value=>{if(prepared===request){pending=false;if(value?.phase==="uninstalled")prepared=null;}},()=>{if(prepared===request){pending=false;prepared=null;}});
  return request;
}
export function catalogRows(catalog, main, selection) {
  if(!catalog && !main)return [];
  const files=new Map([...(catalog?.models||[]),...(main?.models||[]).filter(f=>!catalog?.models?.some(m=>m.file===f.file))].map(f=>[f.file,f]));
  const rows=[];
  const providerNames=new Map((catalog?.providers||[]).map(p=>[p.id,p.name]));
  for(const p of catalog?.profiles||[]){
    const selection=p.selection,assets=p.files.map(name=>files.get(name)).filter(Boolean);
    const present=assets.length===p.files.length && assets.length>0 && assets.every(f=>f.present||f.verified);
    const partial=!present&&assets.some(f=>f.present||f.partial_bytes>0);
    if(!present && !partial && !p.available)continue;
    rows.push({selection,name:stableNames[id(selection)]||p.name,provider:providerNames.get(selection.provider)||selection.provider,files:p.files,manual:p.acquisition==="manual",bytes:assets.reduce((n,f)=>n+f.estimated_bytes,0),present,partial,available:p.available!==false,canLoad:!!stableNames[id(selection)],target:{kind:"profile",selection}});
  }
  for(const f of files.values()){
    const primary=main?.models?.find(v=>v.file===f.file);
    if(f.provider!=="ace-step")continue;
    if(f.role==="dependency" && (f.present||primary?.present)){
      rows.push({name:basename(f.file),provider:"ACE-Step",files:[f.file],bytes:f.estimated_bytes,present:true,canLoad:false,target:{kind:"file",file:f.file}});
      continue;
    }
    if(!["synthesis","language","lm"].includes(f.role))continue;
    const language=f.role!=="synthesis",choice={provider:"ace-step",synthesis:language?selection?.synthesis:f.file,language:language?f.file:selection?.language};
    const present=!!(f.present||f.verified||primary?.present);
    const name=basename(f.file).replace(/\.gguf$/i,"").replace(/^acestep-v15-/i,"ACE-Step ").replace(/^acestep-5Hz-lm-/i,"ACE-Step LM ").replace(/-/g," ").replace(/\bxl\b/i,"XL");
    rows.push({selection:choice,name,provider:"ACE-Step",files:[f.file],bytes:f.estimated_bytes,present,partial:!present&&f.partial_bytes>0,available:!!choice.synthesis&&!!choice.language,canLoad:!!primary,language,target:{kind:"file",file:f.file}});
  }
  const title=catalog?.title_model||main?.title_model;
  if(title?.file)rows.push({name:basename(title.file).replace(/\.gguf$/i,""),provider:"Qwen · Songtitel",files:[title.file],bytes:title.estimated_bytes,present:!!title.present,partial:!title.present&&title.partial_bytes>0,available:true,title:true,target:{kind:"file",file:title.file}});
  return rows.sort((a,b)=>a.provider.localeCompare(b.provider)||a.name.localeCompare(b.name));
}
export function modelLibraryTools(React,backend,Dialog){
  const PackageDialog=packageInstaller(React,backend,Dialog);
  function SelectionWatch({engine,current,ready}){
    const was=React.useRef(engine);
    React.useEffect(()=>{
      if(ready&&engine==="ace-step"&&current?.synthesis) void retainModel(backend,current,true).catch(()=>{});
      else if(was.current!==engine&&engine!=="stable-audio") void retainModel(backend,null).catch(()=>{});
      was.current=engine;
    },[engine,current?.synthesis,current?.language,ready]);
    return null;
  }
  function ModelLibrary({locale,hardware,current,engine,changeEngine,selectAce,expert}){
    const t=translations[locale]||translations.en;
    const [main,setMain]=React.useState(null), [catalog,setCatalog]=React.useState(null), [resident,setResident]=React.useState(null),[health,setHealth]=React.useState(null);
    const [search,find]=React.useState(""),[vendor,filter]=React.useState(""),[busy,setBusy]=React.useState(null),[confirm,ask]=React.useState(null),[error,fail]=React.useState(""),[reload,update]=React.useReducer(n=>n+1,0);
    const [packageRow,setPackage]=React.useState(null);
    const transfer=React.useRef(null),mounted=React.useRef(false);
    React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    React.useEffect(()=>{
      let live=true;const stop=new AbortController();
      backend.modelCatalog().then(r=>{if(live)setMain(r);}).catch(e=>{if(live)fail(String(e));});
      send(backend,{action:"model-library"},()=>{},stop.signal).then(r=>{if(live)setCatalog(r);}).catch(e=>{if(live)fail(String(e));});
      return()=>{live=false;stop.abort();};
    },[reload]);
    React.useEffect(()=>{
      let live=true,timer;const stop=new AbortController();
      async function poll(){
        try{
          const [a,b]=await Promise.allSettled([send(backend,{action:"model-resident"},()=>{},stop.signal),backend.health()]);
          if(live){if(a.status==="fulfilled")setResident(a.value);else if(!resident)fail(String(a.reason));if(b.status==="fulfilled")setHealth(b.value);}
        }finally{if(live)timer=setTimeout(poll,2300);}
      }
      poll();return()=>{live=false;clearTimeout(timer);stop.abort();};
    },[reload]);
    const rows=React.useMemo(()=>catalogRows(catalog,main,current),[catalog,main,current]);
    const matches=rows.filter(r=>(!vendor||r.provider===vendor)&&(!search||[r.name,r.provider,...r.files].join(" ").toLowerCase().includes(search.toLowerCase())));
    const active=resident?.phase==="ready"?rows.find(r=>r.files.some(f=>normalize(resident.path).endsWith("/"+normalize(f)))):null;
    const portableName=resident?.path?basename(resident.path):"";
    const aceModel=health?.props?.loaded_synth_model||health?.props?.loaded_dit||health?.props?.loaded_models?.dit;
    const running=health?.ok && !health?.idle && !!health?.props;
    const residentName=resident?.phase==="ready"||resident?.phase==="loading"?(active?.name||portableName):typeof aceModel==="string"&&aceModel?basename(aceModel):"";
    async function action(kind,row){
      const abort=new AbortController();transfer.current=abort;
      setBusy({kind,name:row.name,ratio:null});fail("");ask(null);
      try{
        if(kind==="load"){
          if(row.selection.provider==="ace-step"){
            const selected=await backend.useModels(row.selection);
            await retainModel(backend,selected||row.selection,false,true);selectAce(selected||row.selection);changeEngine("ace-step");
          }else{
            await retainModel(backend,row.selection,false,true);
            const key="sioni-stable-instrumental-v1";
            let draft;try{draft=JSON.parse(localStorage.getItem(key))||{};}catch{draft={};}
            localStorage.setItem(key,JSON.stringify({...draft,profile:id(row.selection).replace("stable-audio-3-","")}));
            window.dispatchEvent(new CustomEvent("sioni-stable-profile-selected",{detail:id(row.selection)}));
            changeEngine("stable-audio");
          }
        }else{
          await send(backend,kind==="remove"?{action:"model-remove",target:row.target}:row.title?{action:"stable-title-model"}:{action:"model-install",selection:row.selection},v=>{
            if(mounted.current)setBusy({kind,name:row.name,ratio:v.total?Math.min(100,Math.round(v.done/v.total*100)):null});
          },abort.signal);
        }
      }catch(e){if(mounted.current&&e.name!=="AbortError"){
        const msg=String(e.message||e);fail(({model_remove_active:locale==="de"?"Das Modell wird verwendet. Wähle zuerst ein anderes Modell.":null,model_remove_queued:locale==="de"?"Ein Auftrag benötigt dieses Modell.":null})[msg]||msg);}}
      finally{if(mounted.current){setBusy(null);update();}if(transfer.current===abort)transfer.current=null;}
    }
    function group(title,list){
      return <section className="model-shelf"><h3>{title} <small>{list.length}</small></h3>{list.length?list.map(row=>{
        const isResident=!!active&&active===row;
        return <article className="managed-model" key={row.files.join("|")}><div><strong>{row.name}</strong>{isResident&&<span className="model-live">{t[12]}</span>}<p>{row.provider} · {countBytes(row.bytes,locale)}{row.partial?" · "+t[15]:""}</p></div><div className="model-buttons">
        {row.present&&row.canLoad&&!isResident&&<button type="button" className="sek" disabled={!!busy} onClick={()=>action("load",row)}>{t[7]}</button>}
        {!row.present&&row.available&&<button type="button" className="sek" disabled={!!busy} onClick={()=>row.manual||isStableOriginal(id(row.selection))?setPackage(row):action("install",row)}>{row.manual?importLabel(locale):t[6]}</button>}
        {(row.present||row.partial)&&<button type="button" className="sek" disabled={!!busy||isResident} onClick={()=>ask(row)}>{t[8]}</button>}</div></article>;}):<p className="small">{search||vendor||title===t[4]?t[14]:t[20]}</p>}</section>;
    }
    return <section className="model-workspace sioni-model-library"><header><h2>{t[0]}</h2><p>{hardware.gpu} · {countBytes(hardware.ram_bytes,locale)} RAM{hardware.vram_bytes?" · "+countBytes(hardware.vram_bytes,locale)+" VRAM":""}</p></header>
      <div className="model-memory" role="status"><span>{t[1]}</span><strong>{busy?.kind==="load"?t[13]+" · "+busy.name:resident?.phase==="loading"?t[13]+" · "+residentName:residentName||(running?t[25]:!resident?"…":t[2])}</strong></div>
      <div className="model-filters"><input type="search" aria-label={t[5]} placeholder={t[5]} value={search} onChange={e=>find(e.target.value)}/><select aria-label={t[23]} value={vendor} onChange={e=>filter(e.target.value)}><option value="">{t[23]}</option>{[...new Set(rows.map(r=>r.provider))].map(v=><option key={v}>{v}</option>)}</select></div>
      {busy&&<div role="status" className="model-task">{busy.name} {busy.ratio!=null?busy.ratio+" %":""}{busy.kind==="install"&&<button className="sek" onClick={()=>transfer.current?.abort()}>{t[11]}</button>}</div>}
      {error&&<p role="alert" className="err">{error} <button type="button" className="sek" onClick={()=>{fail("");update();}}>{t[18]}</button></p>}
      {main||catalog?<>{group(t[3],matches.filter(r=>r.present||r.partial))}{group(t[4],matches.filter(r=>!r.present&&!r.partial))}</>:<p role="status">…</p>}
      {expert&&<details className="model-expert"><summary>{t[16]}</summary>{expert}</details>}
      {packageRow&&<PackageDialog locale={locale} selection={packageRow.selection} name={packageRow.name} onClose={()=>setPackage(null)} onInstalled={()=>{setPackage(null);fail("");update();}}/>}
      {confirm&&<Dialog open title={t[9]} onClose={()=>ask(null)}><h3>{t[9]}</h3><strong>{confirm.name}</strong><p>{t[10]}</p><div className="model-buttons"><button autoFocus className="sek" onClick={()=>ask(null)}>{t[11]}</button><button className="sek model-danger" onClick={()=>action("remove",confirm)}>{t[8]}</button></div></Dialog>}
    </section>;
  }
  return {ModelLibrary,SelectionWatch,ensureMusicModel:selection=>retainModel(backend,selection,true)};
}
