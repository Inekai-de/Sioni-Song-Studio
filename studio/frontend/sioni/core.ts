import {t} from "../i18n.js";

const init = new URLSearchParams(location.hash.slice(1));
export const panelMode = init.get("mode") || "queue";
export const sourceId = init.get("song") || "";
export const locale = init.get("lang") || "de";
const parentOrigin = init.get("origin") || "http://tauri.localhost";
const credential = init.get("token") || "";
history.replaceState(null, "", location.pathname);
export function signal(name:string,value?:unknown){window.parent.postMessage({sioniPanel:name,value},parentOrigin);}
export function ownsMessage(event:MessageEvent){return event.origin===parentOrigin&&event.source===parent;}
const listeners=new Map<string,Set<(e:any)=>void>>();
export async function listen(name:string,fn:(v:any)=>void){let group=listeners.get(name);if(!group){group=new Set();listeners.set(name,group);}group.add(fn);return ()=>group!.delete(fn);}
export async function invoke<T=unknown>(name:string,args:Record<string,unknown>={}):Promise<T>{
  const res=await fetch("/command/"+encodeURIComponent(name),{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+credential},body:JSON.stringify(args)});
  if(!res.ok){const v=await res.json().catch(()=>({}));throw Error(v.error || res.statusText);}
  if(res.headers.get("content-type")?.startsWith("application/octet-stream"))return await res.arrayBuffer() as T;
  return await res.json() as T;
}
export function convertFileSrc(path:string,scheme?:string){if(scheme==="audio-analysis")return location.origin+"/upload/"+encodeURIComponent(path);return path;}
const originalFetch=window.fetch.bind(window);
window.fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:String(input),location.href);if(u.origin===location.origin&&u.pathname.startsWith("/upload/")){const headers=new Headers(init?.headers);headers.set("Authorization","Bearer "+credential);return originalFetch(input,{...init,headers});}return originalFetch(input,init);};
export class Channel<T=unknown>{onmessage?:(v:T)=>void;constructor(fn?:(v:T)=>void){this.onmessage=fn;}}
export const isTauri=()=>true;
export const getCurrentWindow=()=>({label:"main",onCloseRequested:async()=>()=>{},setFocus:async()=>{}});
export const getCurrentWebviewWindow=getCurrentWindow;
// Native alert/confirm can be suppressed inside a cross-origin tool frame.
// A modal in this document keeps focus, Escape and translated action labels intact.
type DecisionOptions = {title?:string;okLabel?:string;cancelLabel?:string};
function showDecision(text:string, options:DecisionOptions, cancellable:boolean):Promise<boolean>{
  if(document.querySelector("dialog.panel-decision[open]"))return Promise.resolve(false);
  const dialog=document.createElement("dialog");
  dialog.className="panel-decision";
  const description=document.createElement("p");
  description.id="panel-decision-description";description.textContent=text;
  dialog.setAttribute("aria-describedby",description.id);
  if(options.title){
    const title=document.createElement("h2");title.id="panel-decision-title";title.textContent=options.title;
    dialog.append(title);dialog.setAttribute("aria-labelledby",title.id);
  }else dialog.setAttribute("aria-label",text);
  const form=document.createElement("form");form.method="dialog";
  function action(label:string,value:string){
    const button=document.createElement("button");button.value=value;button.textContent=label;form.append(button);
  }
  if(cancellable)action(options.cancelLabel||t("cancel"),"cancel");
  action(options.okLabel||"OK","accept");
  dialog.append(description,form);document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.addEventListener("close",()=>{const accepted=dialog.returnValue==="accept";dialog.remove();resolve(accepted);},{once:true});
    dialog.showModal();
    form.querySelector("button")?.focus({preventScroll:true});
  });
}
export const confirm=(text:string,options:DecisionOptions={})=>showDecision(text,options,true);
export const ask=confirm;
export const message=async(text:string,options:DecisionOptions={})=>{await showDecision(text,options,false);};
export async function openUrl(url:string){if(/^https:\/\//.test(url))signal("external",url);}
export async function pollEvents(){
  let cursor=0;
  while(document.isConnected){
    try{
      const data=await invoke<{cursor:number,events:[number,string,unknown][]}>("panel_events",{since:cursor});cursor=data.cursor;
      for(const [id,event,payload] of data.events){listeners.get(event)?.forEach(f=>f({id,event,payload}));if(event==="library-changed")signal("refresh");}
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,document.hidden?4000:750));
  }
}
