import {send} from "./production-tools.jsx";

export const stablePrefix = "stable-audio-3-";
export const stableProfiles = [
  ["medium-f16", "Medium F16", 380, 5.83],
  ["medium", "Medium · Original (Safetensors)", 380, 10.44],
  ["medium-q8_0", "Medium Q8", 380, 3.58],
  ["small-music-f16", "Small Music F16", 120, 2.36],
  ["small-music", "Small Music · Original (Safetensors)", 120, 3.49],
  ["small-music-q8_0", "Small Music Q8", 120, 1.68],
  ["small-sfx-f16", "Small SFX F16", 120, 2.36],
  ["small-sfx-q8_0", "Small SFX Q8", 120, 1.68],
];
export const stableNames = Object.fromEntries(stableProfiles.map(([key,name])=>[stablePrefix+key,"Stable Audio 3 "+name]));
export const isStableOriginal = model => model===stablePrefix+"medium" || model===stablePrefix+"small-music";

const labels = {
  de:["Modell installieren","Stability AI stellt die Originaldateien nach deiner Freigabe auf Hugging Face bereit. Zum Herunterladen kannst du einen Lesetoken eingeben oder einen vorhandenen Modellordner importieren.","Modellseite öffnen","Lesetoken verwalten","Herunterladen","Ordner importieren","Abbrechen","Kopieren","Prüfen","Hugging Face hat den Zugriff verweigert. Prüfe die Freigabe auf der Modellseite und die Leserechte deines Tokens.","Bitte einen Hugging-Face-Lesetoken mit dem Präfix hf_ eingeben.","Diese Datei fehlt im gewählten Ordner","Diese Datei hat eine andere Größe als das Original","Wähle den Ordner mit den Originaldateien des Modells.","Modellordner auswählen","Importieren","Diese Datei stimmt nicht mit dem veröffentlichten Modell überein"],
  en:["Install model","Stability AI provides the original files after you accept access on Hugging Face. Download with a read token or import an existing model folder.","Open model page","Manage read tokens","Download","Import folder","Cancel","Copying","Verifying","Hugging Face denied access. Check access on the model page and your token’s read permissions.","Enter a Hugging Face read token starting with hf_.","Missing from the selected folder","This file differs in size from the original","Select the folder containing the original model files.","Select model folder","Import","This file does not match the published model"],
  fr:["Installer le modèle","Stability AI fournit les fichiers originaux après acceptation sur Hugging Face. Téléchargez-les avec un jeton de lecture ou importez un dossier de modèle existant.","Ouvrir la page du modèle","Gérer les jetons","Télécharger","Importer un dossier","Annuler","Copie","Vérification","Hugging Face a refusé l’accès. Vérifiez l’accès au modèle et les droits de lecture du jeton.","Saisissez un jeton de lecture commençant par hf_.","Fichier manquant","La taille de ce fichier diffère de l’original","Sélectionnez le dossier contenant le modèle original.","Choisir le dossier du modèle","Importer","Ce fichier ne correspond pas au modèle publié"],
  es:["Instalar modelo","Stability AI proporciona los archivos originales tras aceptar el acceso en Hugging Face. Descárgalos con un token de lectura o importa una carpeta existente.","Abrir página del modelo","Gestionar tokens","Descargar","Importar carpeta","Cancelar","Copiando","Verificando","Hugging Face denegó el acceso. Comprueba el acceso al modelo y los permisos del token.","Introduce un token de lectura que empiece por hf_.","Falta este archivo","El tamaño del archivo difiere del original","Selecciona la carpeta que contiene el modelo original.","Seleccionar carpeta del modelo","Importar","El archivo no coincide con el modelo publicado"],
  it:["Installa modello","Stability AI fornisce i file originali dopo aver accettato l’accesso su Hugging Face. Usa un token di lettura o importa una cartella esistente.","Apri pagina del modello","Gestisci token","Scarica","Importa cartella","Annulla","Copia","Verifica","Hugging Face ha negato l’accesso. Verifica l’accesso al modello e i permessi del token.","Inserisci un token di lettura che inizi con hf_.","File assente nella cartella","La dimensione del file differisce dall’originale","Seleziona la cartella con i file del modello originale.","Seleziona cartella modello","Importa","Questo file non corrisponde al modello pubblicato"],
  pt:["Instalar modelo","A Stability AI fornece os ficheiros originais depois de aceitar o acesso no Hugging Face. Use um token de leitura ou importe uma pasta existente.","Abrir página do modelo","Gerir tokens","Baixar","Importar pasta","Cancelar","A copiar","A verificar","O Hugging Face recusou o acesso. Verifique o acesso ao modelo e as permissões do token.","Insira um token de leitura que comece por hf_.","Ficheiro em falta","O tamanho do ficheiro difere do original","Selecione a pasta com os ficheiros originais do modelo.","Selecionar pasta do modelo","Importar","Este ficheiro não corresponde ao modelo publicado"],
};
export function importLabel(locale){return (labels[locale]||labels.en)[15];}

function describe(error,t) {
  const msg=String(error?.message||error);
  if(msg.includes("hf_download_auth"))return t[9];
  if(msg.includes("hf_token_invalid"))return t[10];
  if(msg.includes("model_import_folder"))return t[13];
  if(msg.includes("model_import_missing|"))return t[11]+" · "+msg.split("|").pop();
  if(msg.includes("model_import_size|"))return t[12]+" · "+msg.split("|").pop();
  if(msg.includes(" failed verification."))return t[16]+" · "+msg.split(" failed verification.")[0];
  return msg;
}
export function packageInstaller(React,backend,Dialog) {
  return function PackageDialog({locale,selection,name,onClose,onInstalled}) {
    const t=labels[locale]||labels.en;
    const original=isStableOriginal(selection.synthesis);
    const [busy,setBusy]=React.useState(false),[error,fail]=React.useState(""),[progress,report]=React.useState(null);
    const controller=React.useRef(null);
    React.useEffect(()=>()=>controller.current?.abort(),[]);
    function close(){controller.current?.abort();onClose();}
    async function open(url) {
      try { await window.__TAURI_INTERNALS__.invoke("plugin:opener|open_url",{url}); }
      catch(e){fail(describe(e,t));}
    }
    async function install(local) {
      if(controller.current)return;
      const task=new AbortController();controller.current=task;
      setBusy(true);fail("");report(null);
      const run=options=>send(backend,{selection,locale,...options},p=>{if(!task.signal.aborted)report(p);},task.signal);
      try {
        if(local){
          const folder=await window.__TAURI_INTERNALS__.invoke("plugin:dialog|open",{options:{directory:true,multiple:false,title:t[14]}});
          if(!folder||task.signal.aborted)return;
          await run({action:"model-import",folder});
        }else{
          try { await run({action:"model-install"}); }
          catch(e){
            if(task.signal.aborted||!String(e.message||e).includes("hf_download_auth"))throw e;
            await run({action:"model-install",prompt_token:true});
          }
        }
        if(!task.signal.aborted)onInstalled();
      }catch(e){if(!task.signal.aborted&&e.name!=="AbortError"&&!/^(Operation cancelled|Abgebrochen\.?)$/.test(e.message))fail(describe(e,t));}
      finally{if(controller.current===task){controller.current=null;if(!task.signal.aborted){setBusy(false);report(null);}}}
    }
    const phase=progress?.phase;
    return <Dialog open title={t[0]} onClose={close} className="sioni-package-dialog">
      <h3>{name}</h3><p>{original?t[1]:t[13]}</p>
      {original&&<div className="model-package-links">
        <button type="button" className="sek" onClick={()=>open("https://huggingface.co/stabilityai/"+selection.synthesis)}>{t[2]}</button>
        <button type="button" className="sek" onClick={()=>open("https://huggingface.co/settings/tokens")}>{t[3]}</button>
      </div>}
      {busy&&<div role="status" className="model-package-progress"><span>{phase==="copy"?t[7]:phase==="verify"||phase==="verifying"?t[8]:t[4]} {progress?.total?Math.min(100,Math.round(progress.done/progress.total*100))+" %":"…"}</span>
        {progress?.file&&<small>{progress.file}</small>}<progress value={progress?.total?progress.done:undefined} max={progress?.total||1}/></div>}
      {error&&<p role="alert" className="err">{error}</p>}
      <div className="model-buttons">
        {original&&<button type="button" className="aktion" disabled={busy} onClick={()=>install(false)}>{t[4]}</button>}
        <button type="button" className={original?"sek":"aktion"} disabled={busy} onClick={()=>install(true)}>{t[5]}</button>
        <button type="button" className="sek" onClick={close}>{t[6]}</button>
      </div></Dialog>;
  };
}
