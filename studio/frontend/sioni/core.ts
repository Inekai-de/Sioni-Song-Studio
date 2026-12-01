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
export const confirm=async(message:string)=>window.confirm(message);
export const ask=confirm;
export const message=async(text:string)=>window.alert(text);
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
