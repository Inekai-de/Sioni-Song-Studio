(async()=>{
  const api=window.__TAURI_INTERNALS__, original=api.invoke.bind(api);
  const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle("Stimmen",{create:true});
  const other=await (await root.getDirectoryHandle("Kopie",{create:true})).getDirectoryHandle("Stimmen",{create:true});
  window.voiceFolder=dir;window.otherVoiceFolder=other;window.voicePick=dir;window.pickCount=0;
  window.showDirectoryPicker=async()=>{window.pickCount++;if(!window.voicePick)throw new DOMException("","AbortError");return window.voicePick;};
  const file=async(folder,name,bytes)=>{const handle=await folder.getFileHandle(name,{create:true});const w=await handle.createWritable();await w.write(bytes);await w.close();};
  const wav=new Uint8Array(await original("read_song_audio",{id:"song-1"}));
  window.fixtureCopy=name=>file(dir,name,wav);
  const old="0123456789abcdef0123456789abcdef";
  const list=await window.voiceDB("list",{});
  if(list.some(v=>v.id===old)){
    try{await dir.getFileHandle(old+".wav");}catch{await file(dir,old+".wav",wav);}
    await file(other,old+".wav",wav);
  }
  await file(root,"Quelle.wav",wav);
  window.hasVoiceFile=async(folder,name)=>{try{await folder.getFileHandle(name);return true;}catch(e){if(e.name==="NotFoundError")return false;throw e;}};
  navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
    gain.gain.value=0.04;osc.frequency.value=196;osc.connect(gain).connect(sink);osc.start();await ctx.resume();
    const stream=sink.stream,track=stream.getAudioTracks()[0],stop=track.stop.bind(track);
    track.stop=()=>{stop();if(ctx.state!=="closed")ctx.close();};return stream;
  };
  api.invoke=async(name,args={},opts)=>{
    switch(name){
      case "list_song_voices":return window.voiceDB("list",{});
      case "preview_song_voice":return (await (await dir.getFileHandle(await window.voiceDB("filename",args))).getFile()).arrayBuffer();
      case "save_folder":
        if(window.failFinish&&args.id?.startsWith("@sioni-voice/finish/"))throw Error("test interruption");
        return window.voiceDB("edit",args);
      case "dialog_directory":{
        const base="D:/Songs/Stimmen/",path=args.current.replaceAll("\\","/");
        if(path.startsWith(base)){try{await dir.getDirectoryHandle(path.slice(base.length));return args.current;}catch{}}
        return "D:/Songs";
      }
      case "save_voice_recording":{
        const id=crypto.randomUUID().replaceAll("-","");
        const header=opts.headers["X-Sioni-Voice-Name"];
        const display=new TextDecoder().decode(Uint8Array.from(atob(header),c=>c.charCodeAt(0)));
        await file(dir,id+".wav",args);window.recordedBytes=args.byteLength;
        return window.voiceDB("create",{id,name:display});
      }
      default:return original(name,args,opts);
    }
  };
  window.voiceFixtureReady=true;
})().catch(e=>console.error(String(e)));
