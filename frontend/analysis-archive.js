// The native worker can read library and picker paths directly. For browser drops and
// microphone inputs the WebView owns the only copy, so stage the original in bounded blocks.
const hexChars = Array.from({length:256},(_,i)=>i.toString(16).padStart(2,"0"));
const hex = bytes => bytes.toHex ? bytes.toHex() : Array.from(bytes,b=>hexChars[b]).join("");
export async function archiveAnalysis(backend,file,source,values) {
  const digest=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())));
  const ticket=crypto.randomUUID(),path=source?.originalPath||"", linked=source?.song_id||path;
  const settings=await backend.settings();
  const report={digest,size:file.size,name:file.name,source:source||{kind:"file",name:file.name},
    path,values,lm:values.lm_model||(settings.model_provider==="ace-step"?settings.lm_model:"")||"",
    synth:values.synth_model||(settings.model_provider==="ace-step"?settings.synthesis_model:"")||""};
  if (!linked) {
    const block=192*1024;
    for(let at=0;at<file.size;at+=block){
      const bytes=new Uint8Array(await file.slice(at,at+block).arrayBuffer());
      await backend.saveFolder(ticket,"@sioni-original/"+JSON.stringify({part:at/block,hex:hex(bytes)}));
    }
    report.ticket=ticket;
  }
  await backend.saveFolder(ticket,"@sioni-report/"+JSON.stringify(report));
}
