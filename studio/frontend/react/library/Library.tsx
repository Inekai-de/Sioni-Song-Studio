import { autoplay } from "./autoplay";
import { usePlayer } from "../player";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orderedAudioFormats } from "../../audio-formats";
import { backend } from "../../backend";
import { DownloadFormatMenu } from "../../DownloadFormatMenu";
import { bundledProfile } from "../../expert-mode";
import { exportFolder } from "../../exports";
import type { ModelSelection, Song } from "../../types";
import { useI18n } from "../i18n";
import { foldersQuery, invalidateLibrary, queueQuery, settingsQuery } from "../data";
import { GenerationStatus } from "../generation/GenerationStatus";
import { Dialog, ErrorState, LoadingState } from "../ui";
import type { StemStudioRequest } from "../stems/StemStudio";
import { SongRow } from "./SongRow";

const PAGE_SIZE = 100;

export function Library({folder,onFolderChange,onReuse,onRemix,selection,onReady,onError,onStems,onCoverModels}: {
  folder:string;onFolderChange:(folder:string)=>void;onReuse:(song:Song)=>void;onRemix?:(song:Song)=>void;selection:ModelSelection|null;onReady?:()=>void;onError?:(error:unknown)=>void;onStems?:(request:StemStudioRequest)=>void;
  onCoverModels?: () => void;
}) {
  const {t,language}=useI18n(),client=useQueryClient();
  const [search,setSearch]=useState(""),[debounced,setDebounced]=useState(""),[favorites,setFavorites]=useState(false),[error,setError]=useState<unknown>(null);
  const [armed,setArmed]=useState(""),[nameDialog,setNameDialog]=useState<{id:string|null;name:string}|null>(null);
  const list=useRef<HTMLDivElement>(null),sentinel=useRef<HTMLButtonElement>(null);
  const scope=useMemo(()=>({q:debounced,favorites,folder}),[debounced,favorites,folder]);
  const folders=useQuery(foldersQuery()),queue=useQuery(queueQuery()),settings=useQuery(settingsQuery());
  const pages=useInfiniteQuery({queryKey:["songs","sioni-pages",scope],initialPageParam:0,
    queryFn:({pageParam})=>backend.songPage(scope,pageParam,PAGE_SIZE),
    getNextPageParam:(last,_pages,offset)=>last.songs.length&&offset+last.songs.length<last.total?offset+last.songs.length:undefined});
  const flatten=(data:{pages:{songs:Song[]}[]}|undefined)=>[...new Map((data?.pages.flatMap(page=>page.songs)??[]).map(song=>[song.id,song])).values()];
  const rows=useMemo(()=>flatten(pages.data),[pages.data]);
  const songs={...pages,data:pages.data?{songs:rows,total:pages.data.pages[0].total}:undefined};
  const fetchNext=pages.fetchNextPage;
  useEffect(()=>{
    const marker=sentinel.current,root=list.current;if(!marker||!root||!pages.hasNextPage||pages.isFetching||pages.isFetchNextPageError||!window.IntersectionObserver)return;
    const watch=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){watch.disconnect();void fetchNext({cancelRefetch:false});}},{root,rootMargin:"0px 0px 36px 0px"});
    watch.observe(marker);return ()=>watch.disconnect();
  },[rows.length,pages.hasNextPage,pages.isFetching,pages.isFetchNextPageError,fetchNext]);
  const player=usePlayer();
  const live=useRef({scope,rows,player,pages,fetchNext});
  live.current={scope,rows,player,pages,fetchNext};
  useEffect(()=>{
    let mounted=true;
    async function ended(event:Event){
      if(!autoplay())return;
      const start=live.current,id=(event as CustomEvent<string>).detail,stamp=start.player.loadRevision.current;
      const valid=()=>mounted&&autoplay()&&live.current.scope===start.scope&&live.current.player.loadRevision.current===stamp;
      let tracks=start.rows,more=start.pages.hasNextPage;
      while(valid()){
        const at=tracks.findIndex(row=>row.id===id);if(at<0)return;
        const next=tracks.slice(at+1).find(row=>row.status==="done"&&row.output_kind!=="midi"&&!row.audio_missing&&row.url);
        if(next){live.current.player.selectSong(next.id);live.current.player.play(next);return;}
        if(!more)return;
        const result=await start.fetchNext({cancelRefetch:false});if(!result.data||result.error)return;
        const added=flatten(result.data);if(added.length<=tracks.length)return;
        tracks=added;more=result.hasNextPage;
      }
    }
    const listener=(e:Event)=>{void ended(e).catch(setError);};
    window.addEventListener("sioni-audio-ended",listener);return ()=>{mounted=false;window.removeEventListener("sioni-audio-ended",listener);};
  },[]);
  const formats=orderedAudioFormats(settings.data?.export_format,settings.data?.export_formats,settings.data?.mp3_available);
  const coverModel = settings.data?.cover_art_supported ? {
    installed: !!settings.data.cover_art_installed,
    busy: !!queue.data?.active,
    onManage: onCoverModels,
  } : undefined;
  const previous=useRef(new Map<string,Song["status"]>()),[announcement,setAnnouncement]=useState<{key:string;title?:string}|null>(null);
  const mutate=useMutation({mutationFn:async(action:()=>Promise<unknown>)=>action(),onSuccess:()=>invalidateLibrary(client),onError:error=>setError(error)});
  useEffect(()=>{
    if(search===debounced)return;
    const timer=setTimeout(()=>{
      setDebounced(search);

    },250);
    return()=>clearTimeout(timer);
  },[search,debounced]);
  useLayoutEffect(()=>{if(list.current)list.current.scrollTop=0;},[folder,favorites,debounced]);
  useEffect(()=>{if(folders.data&&folder&&folder!=="none"&&!folders.data.folders.some(value=>value.id===folder))onFolderChange("");},[folder,folders.data,onFolderChange]);
  useEffect(()=>{if(songs.isSuccess&&folders.isSuccess&&queue.isSuccess)onReady?.();},[songs.isSuccess,folders.isSuccess,queue.isSuccess,onReady]);
  useEffect(()=>{const failure=songs.error||folders.error||queue.error;if(failure)onError?.(failure);},[songs.error,folders.error,queue.error,onError]);
  useEffect(()=>{
    if(songs.isPlaceholderData||songs.isStale)return;
    for(const song of songs.data?.songs??[]){const was=previous.current.get(song.id);if(was&&was!==song.status&&["done","error"].includes(song.status))setAnnouncement({key:song.status==="done"?"an_done":"an_error",title:`${song.title||song.caption}`});previous.current.set(song.id,song.status);}
  },[songs.data,songs.isPlaceholderData,songs.isStale]);
  useEffect(()=>{
    if(!armed)return;
    const timer=setTimeout(()=>setArmed(""),3000);
    const cancel=(event:MouseEvent)=>{if(!(event.target instanceof Element)||!event.target.closest("[data-arm]"))setArmed("");};
    document.addEventListener("click",cancel,true);
    return()=>{clearTimeout(timer);document.removeEventListener("click",cancel,true);};
  },[armed]);
  const arm=(key:string)=>{if(armed===key){setArmed("");return true;}setArmed(key);setAnnouncement({key:"an_armed"});return false;};
  const current=folders.data?.folders.find(value=>value.id===folder);
  const libraryCount = folders.data?.all ?? 0;
  const libraryBytes = queue.data?.library.bytes ?? 0;
  const librarySize = libraryBytes >= 1024 ** 3
    ? `${(libraryBytes / 1024 ** 3).toLocaleString(language, { maximumFractionDigits: 1 })} GB`
    : `${(libraryBytes / 1024 ** 2).toLocaleString(language, { maximumFractionDigits: 0 })} MB`;
  const zipLabel=t(current?"f_zip":"f_zip_all");
  const rememberedAce = selection && (!selection.language || bundledProfile(selection)?.capabilities.output_kind === "midi")
    ? settings.data?.model_profiles?.["ace-step"] ?? settings.data?.recommended_profiles?.find(profile => profile.provider === "ace-step")
    : undefined;
  function restore(song: Song) {
    onReuse(rememberedAce && !song.params.model_selection ? { ...song, params: { ...song.params, model_selection: rememberedAce } } : song);
  }
  const chip=(id:string,name:string,count:number)=><button key={id} type="button" className={`chip fold ${id===folder?"on":""}`} aria-pressed={id===folder} title={name} onClick={()=>onFolderChange(id)}
    onDragOver={event=>{if(id&&event.dataTransfer.types.includes("text/song"))event.preventDefault();}}
    onDrop={event=>{if(!id)return;event.preventDefault();const songId=event.dataTransfer.getData("text/song");if(songId)mutate.mutate(()=>backend.patch(songId,{folder_id:id==="none"?null:id}));}}>{name} <b>{count}</b></button>;
  return <section className="card min-h-0" aria-labelledby="libHeading">
    <div className="libhead"><div className="libtitle"><h2 id="libHeading" className="col-title" tabIndex={-1}>{t("library")}</h2><span id="libStats" className="sumhint">{libraryCount > 0 && `${libraryCount} Songs${queue.data ? ` · ${librarySize}` : ""}`}</span></div>
      <input id="search" type="search" aria-label={t("search")} placeholder={t("search")} value={search} onChange={event=>setSearch(event.target.value)}/>
      <button type="button" id="onlyFav" className="sek icon" title={t("only_fav")} aria-label={t("only_fav")} aria-pressed={favorites} onClick={()=>{setFavorites(!favorites);}}>{favorites?"★":"☆"}</button>
    </div>
    <div id="folderBar" className="folderbar">
      {chip("",t("f_all"),libraryCount)}
      {Boolean(folders.data?.folders.length)&&chip("none",t("f_none"),folders.data?.none??0)}
      {folders.data?.folders.map(value=>chip(value.id,value.name,value.count))}
      <button type="button" className="chip add" title={t("f_new")} aria-label={t("f_new")} onClick={()=>setNameDialog({id:null,name:""})}>＋</button>
      <span className="fold-actions">{current&&<><button type="button" className="sek mini" onClick={()=>setNameDialog({id:current.id,name:current.name})}>{t("f_rename")}</button>
        <button type="button" className={`sek mini ${armed===`folder:${folder}`?"armed":""}`} data-arm={`folder:${folder}`} title={t("f_delete_q",current.name)} onClick={()=>{if(arm(`folder:${folder}`))mutate.mutate(async()=>{await backend.deleteFolder(folder);onFolderChange("");});}}>{t(armed===`folder:${folder}`?"f_delete_sure":"f_delete")}</button></>}
        {onStems&&<button type="button" className="sek mini" onClick={()=>onStems({projects:true,folder})}>{t("stem_projects")}</button>}
        <DownloadFormatMenu formats={formats} label={zipLabel} menuLabel={t("download_zip_format")} originalLabel={t("download_original")} language={language}
          className="download mini" title={t("f_zip_tip")} disabled={mutate.isPending}
          onChoose={format=>mutate.mutate(()=>exportFolder(folder,format))}>{zipLabel}</DownloadFormatMenu></span>
    </div>
    <div className="sr-only" role="status" aria-live="polite">{announcement&&t(announcement.key,announcement.title??"")}</div>
    {(error||songs.error||folders.error||queue.error)&&<ErrorState error={error||songs.error||folders.error||queue.error} retry={()=>{setError(null);void invalidateLibrary(client);}}/>}
    {(!songs.data?.songs.some(song=>song.status==="running") || songs.isPlaceholderData) && <GenerationStatus className="library-generation-status" />}
    <div id="library" ref={list} aria-busy={songs.isPending||songs.isPlaceholderData}>{songs.isPending||songs.isPlaceholderData?<LoadingState/>:!songs.data?.songs.length?<div className="empty">{t("empty")}</div>:songs.data.songs.map((song,index)=><SongRow key={song.id} song={song} folders={folders.data?.folders??[]} selection={rememberedAce??selection} onReuse={restore} onRemix={onRemix} armed={armed===`song:${song.id}`} onArm={()=>arm(`song:${song.id}`)} onDisarm={()=>setArmed("")} onError={error=>setError(error)} newGroup={index>0&&rows[index-1].group_id!==song.group_id} exportFormats={formats} queueProgress={queue.data?.progress} onStems={onStems} coverModel={coverModel}/>)}{pages.hasNextPage&&<button type="button" className="sek mini" ref={sentinel} onClick={()=>void fetchNext({cancelRefetch:false})}>{t("lib_next")}</button>}</div>
    <Dialog open={nameDialog!==null} title={t("f_name_q")} busy={mutate.isPending} onClose={()=>setNameDialog(null)}><form onSubmit={event=>{event.preventDefault();if(!nameDialog?.name.trim()||mutate.isPending)return;const value=nameDialog;mutate.mutate(async()=>{const next=await backend.saveFolder(value.name,value.id);setNameDialog(null);if(!value.id)onFolderChange(next.id);});}}>
      <label className="field">{t("f_name_q")}<input autoFocus maxLength={60} value={nameDialog?.name??""} onChange={event=>setNameDialog(previous=>previous?{...previous,name:event.target.value}:null)}/></label>
      <div className="submit"><button type="button" className="sek" disabled={mutate.isPending} onClick={()=>setNameDialog(null)}>{t("cancel")}</button><button className="aktion" disabled={mutate.isPending}>{t("save")}</button></div>
    </form></Dialog>
  </section>;
}
