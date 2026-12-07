import {commit,getProject,lastProject,listProjects,rememberProject} from "./storage.js";
import {newProject} from "./project.js";

export class Editor {
  constructor(p,notify,onError){
    this.p=p;this.revision=p.revision;this.notify=notify;this.onError=onError;
    this.undoStack=[];this.redoStack=[];this.queue=Promise.resolve();this.waiting=0;this.failure=null;
    this.lastEdit=null;this.pending=null;
  }
  write(next,files=[]){
    if(next===this.p||this.failure)return;
    this.p=next;
    if(this.pending){this.pending.next=next;this.pending.files.push(...files);}
    else this.pending={next,files:[...files]};
    if(!this.waiting){
      this.waiting=1;
      this.queue=Promise.resolve().then(async()=>{
        while(this.pending){
          const write=this.pending;this.pending=null;
          const saved=await commit(write.next,this.revision,write.files);
          this.revision=saved.revision;if(this.p===write.next)this.p=saved;
        }
      }).catch(e=>{this.failure=e;this.onError(e);}).finally(()=>{this.waiting=0;this.notify();});
    }
    this.notify();
  }
  change(f,group,files=[]){
    if(this.failure)return;
    const next=f(this.p);if(next===this.p)return;
    const now=Date.now();
    if(!group||this.lastEdit?.key!==group||now-this.lastEdit.time>600){
      this.undoStack.push(this.p);if(this.undoStack.length>64)this.undoStack.shift();
    }
    this.redoStack=[];this.lastEdit=group?{key:group,time:now}:null;this.write(next,files);
  }
  history(undo){
    if(this.failure)return;
    const from=undo?this.undoStack:this.redoStack,to=undo?this.redoStack:this.undoStack;
    if(!from.length)return;
    to.push(this.p);this.lastEdit=null;this.write(from.pop());
  }
  async flushed(){await this.queue;if(this.failure)throw this.failure;}
}
export async function initialProject(name){
  const id=lastProject();
  const current=(id&&await getProject(id))||(await listProjects())[0];
  if(current)return current;
  const fresh=await commit(newProject(name),0);rememberProject(fresh.id);return fresh;
}
export async function saveTarget(name,ext,description) {
  const safe=(name.replace(/[<>:"/\\|?*\x00-\x1f]/g," ").trim().replace(/[. ]+$/,"")||"Sioni").slice(0,150)+"."+ext;
  const type=ext==="wav"?"audio/wav":ext==="flac"?"audio/flac":"application/octet-stream";
  if(window.showSaveFilePicker){
    try{
      const dest=await window.showSaveFilePicker({id:"sioni-production-"+ext,startIn:"music",suggestedName:safe,types:[{description,accept:{[type]:["."+ext]}}]});
      return async blob=>{
        const writer=await dest.createWritable();
        try{await writer.write(blob);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
      };
    }catch(e){if(!["SecurityError","NotSupportedError"].includes(e.name))throw e;}
  }
  return async blob=>{
    const link=document.createElement("a"),url=URL.createObjectURL(blob);link.href=url;link.download=safe;
    try{document.body.append(link);link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  };
}
