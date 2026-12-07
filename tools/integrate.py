"""Bind the studio workbench to the production React forms, player and progress feed."""
from provenance import integrate_provenance
from record_integration import integrate_record
from preferences_integration import integrate_preferences
from multitrack_integration import integrate_multitrack
from display_integration import integrate_display
import hashlib
import json
from pathlib import Path
import shutil

MAIN = "assets/main-aAWkFJBA.js"
CSS = "assets/main-0qzrkqjk.css"
LOADER = "assets/main-D7lcepap.js"
MAIN_SHA = "31b695c4c28ab5ae926a444314bbd4fbe71a159e003fc263014b474c2a1b2b10"


def once(source, anchor, replacement):
    if source.count(anchor) != 1:
        raise ValueError(f"Unexpected component boundary {anchor[:90]!r}")
    return source.replace(anchor, replacement, 1)


def component(name, props):
    return "(0,G.jsx)(sioniGenres." + name + ",{" + props + "})"


def integrate(root, frontend):
    target = root / "ui-work"
    shutil.copytree(root / "ui-base", target, dirs_exist_ok=True)
    entry = target / MAIN
    if hashlib.sha256(entry.read_bytes()).hexdigest() != MAIN_SHA:
        raise ValueError("Expected the production frontend from 0.1.8")
    base, marker, _ = entry.read_text().partition("\nvar SioniGenreFeature=")
    if not marker:
        raise ValueError("Missing library features")

    base=integrate_record(base,once,component)
    base=once(base,"try{await C.export(t,n,r,i,a)}catch","try{await SioniGenreFeature.exportWithCovers(C,t,n,r,i,a,Xo)}catch")

    # Keep presentation names separate from native job records and use one source of lyric text.
    base=once(base,'ne=`${e.title||e.caption.split(`,`).slice(0,3).join(`,`)}${e.letter?` ${e.letter}`:``}`',
              'ne=SioniGenreFeature.songTitle(e,true)')
    base=once(base,'title:`${e.title||e.caption}${e.letter?` ${e.letter}`:``}`',
              'title:SioniGenreFeature.songTitle(e)')
    begin=base.index("function rs(e){")
    end=base.index("function is(e){",begin)
    base=base[:begin]+"function rs(e){return SioniGenreFeature.songLyrics(e)}"+base[end:]
    base=once(base,"await hs(e,!0)","await SioniGenreFeature.saveLyricsText(t,ps(SioniGenreFeature.songTitle(e))+'.txt',r('lyrics'))")
    base=once(base,'U=e.status===`done`?rs(e):``',
              'U=(0,W.useMemo)(()=>e.status==="done"?rs(e):"",[e])')
    # Idle rows do not subscribe to generation progress; each running row selects its own job.
    base=once(base,"j=Y({queryKey:Z.progress,queryFn:async()=>({}),enabled:!1}).data?.[e.id]",
              'j=Y({queryKey:Z.progress,queryFn:async()=>({}),enabled:!1,subscribed:e.status==="running",select:all=>all[e.id]}).data')
    # Typing in the search input must not render the song list before the query is committed.
    base=once(base,',[g,_]=(0,W.useState)(``),[v,y]=',',[v,y]=')
    base=once(base,'(0,W.useEffect)(()=>{let e=setTimeout(()=>y(g),250);return()=>clearTimeout(e)},[g]),','')
    search='(0,G.jsx)(`input`,{id:`search`,type:`search`,"aria-label":s(`search`),placeholder:s(`search`),value:g,onChange:e=>_(e.target.value)})'
    base=once(base,search,component("Search","label:s('search'),value:v,commit:y"))

    # Stop alignment promptly if the song changes while a long text is being processed.
    begin=base.index("function Ms(e,t){")
    end=base.index("function Ns(",begin)
    worker='()=>new Worker(new URL(`/assets/lyric-align.worker-B36UrGBb.js?v=0131`,import.meta.url),{type:"module"})'
    base=base[:begin]+('function Ms(e,t,signal,classic=false){signal.throwIfAborted();return e.length*t.length<2e4||typeof Worker==="undefined"'
        '?Promise.resolve(classic?os(e,t):SioniGenreFeature.alignMarkedLines(e,t)):SioniGenreFeature.alignInWorker(e,t,signal,'+worker+',classic)}')+base[end:]
    base=once(base,"Ms(a,await SioniGenreFeature.lyricTimes(e,t,C))","Ms(a,await SioniGenreFeature.lyricTimes(e,t,C),t)")

    base=once(base,'e.params.instrumental===!0||Js(String(e.result_meta?.lyrics||e.lyrics||e.params.lyrics||``))',
              'e.params.instrumental===!0||(!g&&Js(String(e.result_meta?.lyrics||e.lyrics||e.params.lyrics||``)))')

    # Bind editing to the native voice query cache, the production recorder and imports.
    base=once(base,"function wc({selected:e,onSelect:t}){let{t:n}=l()", "function wc({selected:e,onSelect:t}){let{t:n,language:voiceLocale}=l()")
    begin=base.index("function wc(")
    end=base.index("function Tc(",begin)
    picker=base[begin:end]
    picker=once(picker,"async function m(){", "sioniGenres.useVoiceUpdates(()=>r.invalidateQueries({queryKey:Cc}));(0,W.useEffect)(()=>{if(e&&a.isSuccess&&!a.isFetching&&!a.data?.some(v=>v.id===e))t('')},[e,a.data,a.isSuccess,a.isFetching]);async function m(){")
    manage=component("VoiceEdit","voice:(a.data||[]).find(v=>v.id===e),locale:voiceLocale,stopPlayer:()=>{i();p.current++;f('')},onSaved:v=>r.setQueryData(Cc,list=>(list||[]).map(old=>old.id===v.id?v:old).sort((x,y)=>x.name.localeCompare(y.name,voiceLocale))),onRemoved:id=>{t('');r.setQueryData(Cc,list=>(list||[]).filter(v=>v.id!==id))}")
    manage=manage[:-1]+",e)"  # Close and reset the editor when the selected profile changes.
    picker=once(picker,"(0,G.jsxs)(`button`,{type:`button`,className:`sek`,onClick:()=>{i(),p.current++", manage+",(0,G.jsxs)(`button`,{type:`button`,className:`sek`,onClick:()=>{i(),p.current++")
    base=base[:begin]+picker+base[end:]
    begin=base.index("function Tc(")
    end=base.index("function Ec(",begin)
    base=base[:begin]+"function Tc({onClose,onSaved}){let{t,language}=l();return "+component("VoiceIntake","locale:language,tr:t,useRecorder:Ko,onClose,onSaved")+"}"+base[end:]

    # Reuse exactly the same native request builder for a normal song and a short test.
    begin = base.index("async function oe(){if(!g||n||f.busy||L.current)return")
    end = base.index("(0,W.useEffect)", begin)
    original = base[begin:end]
    prepare = original.index("let t=m.prompt.trim()")
    obj = original.index("let a={model_selection:", prepare)
    submit = original.index("try{let e=await f.start(", obj)
    new = "function fullRequest(){" + original[prepare:obj] + original[obj:submit].replace("let a=", "return ", 1) + "}"
    new += original[:prepare] + "let a=fullRequest();" + original[submit:]
    base = once(base, original, new)
    base = once(base,"function Oc({selection:e,", "function Oc({onEngine,selection:e,")
    base = once(base,"(0,G.jsx)(Oc,{selection:s", "(0,G.jsx)(Oc,{onEngine:h,selection:s")
    base = once(base,"function Lc({engine:e,", "function Lc({onEngine,engine:e,")
    base = once(base,"(0,G.jsx)(Lc,{engine:p", "(0,G.jsx)(Lc,{onEngine:h,engine:p")
    base = once(base,'Ac={"ace-step":`ACE-Step`,','Ac={"ace-step":`ACE-Step`,"stable-audio":`Stable Audio 3`,')
    base = once(base,'c=e!==`ace-step`,u=Y({...Nc','c=e!==`ace-step`&&e!=="stable-audio",u=Y({...Nc')
    base = once(base,'children:Object.entries(Ac).map(','children:Object.entries(Ac).filter(([id])=>!n||id!=="stable-audio").map(')
    base = once(base,'):(0,G.jsx)(Lc,{onEngine:h,engine:p','):p==="stable-audio"?'+component("StableCreator",'locale:document.documentElement.lang,folder:C,blocked:de||me,reuse:P')+':(0,G.jsx)(Lc,{onEngine:h,engine:p')
    base = once(base,'onChange:e=>ae(!e.target.checked)','onChange:e=>{ae(!e.target.checked);if(e.target.checked&&(!m.instrumental_voice||m.instrumental_voice==="none")){sioniGenres.transferInstrumental(m);onEngine("stable-audio")}}')

    ace_voice='(0,G.jsx)(wc,{selected:P?``:m.voice_profile_id'
    base=once(base,ace_voice,component("DirectionFields","locale:iLocale,style:m.style,onChange:style=>B({style}),vocal:!P,ownVoice:!!m.voice_profile_id")+","+ace_voice)
    alt_toggle='e!==`heartmula`&&(0,G.jsxs)(`label`,{className:`instrumental-toggle`'
    base=once(base,alt_toggle,component("DirectionFields","locale:iLocale,style:o.style,onChange:style=>_({style}),vocal:!g")+","+alt_toggle)
    draft_effect='(0,W.useEffect)(()=>{let t=()=>{try{localStorage.setItem(`song-draft-`+e,JSON.stringify(o))}catch{}},n=setTimeout(t,250);return()=>{clearTimeout(n),t()}},[o,e])'
    base=once(base,draft_effect,'sioniGenres.useDraftStorage("song-draft-"+e,o)')

    alt_start = base.index("let s={...o,song_engine:e")
    alt_end = base.index(";try{let e=await a.start(s)",alt_start)
    alt_request = base[alt_start+6:alt_end]
    base = once(base,"let s="+alt_request+";try{let e=await a.start(s)", "let s=fullRequest();try{let e=await a.start(s)")
    base = once(base,"let v=e=>({name:e,value:o[e]||", "function fullRequest(){return "+alt_request+"}let v=e=>({name:e,value:o[e]||")

    ace_preview = component("Preview","engine:'ace-step',locale:iLocale,disabled:!g||f.busy||n||!r,build:fullRequest,start:f.start")
    alt_preview = component("Preview","engine:e,locale:iLocale,disabled:!h||t||a.busy,build:fullRequest,start:a.start")
    base = once(base,"onPreferencesFlush:u}){let{t:d}=l()", "onPreferencesFlush:u}){let{t:d,language:iLocale}=l()")
    base = once(base,"onEngine,engine:e,blocked:t,folderId:n,reuse:r}){let{t:i}=l()", "onEngine,engine:e,blocked:t,folderId:n,reuse:r}){let{t:i,language:iLocale}=l()")
    base = once(base,"(0,G.jsx)(\u0060button\u0060,{type:\u0060submit\u0060,id:\u0060genBtn\u0060",ace_preview+",(0,G.jsx)(\u0060button\u0060,{type:\u0060submit\u0060,id:\u0060genBtn\u0060")
    alt_button="(0,G.jsx)(\u0060button\u0060,{className:\u0060aktion big\u0060,type:\u0060submit\u0060,disabled:!h||t||a.busy"
    base=once(base,alt_button,alt_preview+","+alt_button)
    ace_templates=component("Templates","engine:'ace-step',locale:iLocale,values:m,selection:e,changeEngine:onEngine,ready:g&&!n,apply:(v,model)=>{if(model)t?.(model);B(v);w(!0);E(!v.instrumental);if(v.vocal_language)Gs(v.vocal_language)}")
    alt_templates=component("Templates","engine:e,locale:iLocale,values:o,changeEngine:onEngine,ready:!t,apply:v=>_(v)")
    anchor="className:\u0060generation-fields\u0060,children:["
    base=once(base,anchor,anchor+ace_templates+",")
    anchor="catch(e){f(String(e))}},children:["
    base=once(base,anchor,anchor+alt_templates+",")

    anchor="a=(0,W.useMemo)(()=>is(t),[t]),o=a.some(e=>e.start!==void 0)"
    base=once(base,anchor,"originalLines=(0,W.useMemo)(()=>is(t),[t]),manual=sioniGenres.useManual(e,t,originalLines),a=manual||originalLines,o=!!manual||a.some(e=>e.start!==void 0)")
    base=once(base,"h=m.data??a,g=(0,W.useSyncExternalStore)", "h=manual??m.data??a,g=(0,W.useSyncExternalStore)")
    base=once(base,"children:[b&&(0,G.jsx)(\u0060span\u0060,{className:\u0060small lyrics-status\u0060", "children:[manual&&(0,G.jsx)('span',{className:'small lyrics-status',children:sioniGenres.words(locale).manual}),b&&(0,G.jsx)(\u0060span\u0060,{className:\u0060small lyrics-status\u0060")
    # Locale is read unconditionally to preserve hook ordering.
    base=once(base,"function Ns({song:e,text:t}){let{t:n}=l()", "function Ns({song:e,text:t}){let{t:n,language:locale}=l()")
    anchor="g&&(0,G.jsx)(Fs,{song:e,text:g},e.id)]"
    base=once(base,anchor,"g&&(0,G.jsx)(Fs,{song:e,text:g},e.id),g&&"+component("SyncButton","song:e,text:g,parse:is,library:category")+"]")
    # Separate components own their hooks, including when the inspector has no selected song.
    anchor="e.audio_missing&&g&&(0,G.jsx)(\u0060div\u0060,{className:\u0060inspector-actions\u0060"
    base=once(base,anchor,"(0,G.jsx)(sioniGenres.FullVersion,{song:e,locale:category.locale,admission:admission},e.id),"+anchor)
    base=once(base,"function $s({song:e,category,onDownload:t}){let{t:n}=l()", "function $s({song:e,category,onDownload:t}){let admission=oc(),liveData=Y({queryKey:Z.progress,queryFn:async()=>({}),enabled:!1,subscribed:e?.status===\x27running\x27,select:all=>e?all[e.id]:undefined}).data,{t:n}=l()")
    base=once(base,"e.params.prompt&&(0,G.jsxs)(G.Fragment,{children:[(0,G.jsx)(\u0060h3\u0060",component("FinishButton","song:e,library:category")+","+component("RunTimes","song:e,locale:category.locale,progress:liveData")+",e.params.prompt&&(0,G.jsxs)(G.Fragment,{children:[(0,G.jsx)(\u0060h3\u0060")
    anchor="children:j?sc(j,p):e.message||\u00600:00\u0060}),j?.total_steps"
    base=once(base,anchor,"children:j?sc(j,p):e.message||\u00600:00\u0060}),"+component("RunTimes","song:e,locale:category.locale,progress:j,mini:!0")+",j?.total_steps")
    before="m=e=>t.setQueryData(Z.progress,t=>(t?.[e.job_id]?.sequence??-1)>=e.sequence?t:{...t,[e.job_id]:e})"
    base=once(base,before,"m=e=>{SioniGenreFeature.captureProgress(e,C,t.getQueryData(Z.bootstrap)?.hardware,t.getQueryData(Z.health));return "+before[5:]+"}")
    base=once(base,"n?.running&&(n.progress&&m(n.progress),","n?.running&&(n.progress&&m(n.progress),SioniGenreFeature.captureQueue(n,C),")
    base=once(base,"\u00600.1.8\u0060","\u00600.1.32\u0060")
    base=base.replace("import("+chr(96)+"./StudioHelp-mIP-TTBF.js"+chr(96)+")","import("+chr(96)+"./StudioHelp-mIP-TTBF.js?v=0131"+chr(96)+")")
    # Both original generator forms use the same duration control and submit the displayed plan.
    base=once(base,"function fullRequest(){let t=m.prompt.trim()", "const lengthPlan=sioniGenres.useLength({...m,instrumental:P},'ace-step',10,600,iLocale);function fullRequest(){let t=m.prompt.trim()")
    base=once(base,'keep_caption:!0,duration:m.duration,bpm:m.bpm','keep_caption:!0,...lengthPlan.request,bpm:m.bpm')
    base=once(base,'function fullRequest(){return {...o,song_engine:e','const lengthPlan=sioniGenres.useLength({...o,instrumental:g},e,10,300,iLocale);function fullRequest(){return {...o,...lengthPlan.request,song_engine:e')
    for translator,update in [('d','B'),('i','_')]:
        start=base.index('(0,G.jsxs)(`div`,{className:`field`,children:[(0,G.jsx)(`span`,{className:`lbl`,children:'+translator+'(`length`)}),(0,G.jsx)(xc,{name:`duration`')
        end=base.index(']}),',start)+3
        base=base[:start]+component("LengthControl",'length:lengthPlan,label:'+translator+'(`length`),onChange:e=>'+update+'({duration:e})')+base[end:]
    base=once(base,'e.audio_missing&&g&&(0,G.jsx)(`div`,{className:`inspector-actions`','e.result_meta?.fixed_length?.error&&(0,G.jsx)("p",{className:"err",role:"status",children:e.result_meta.fixed_length.error}),e.audio_missing&&g&&(0,G.jsx)(`div`,{className:`inspector-actions`')
    base=integrate_provenance(base,once,component)
    base=integrate_display(base,once,component)
    base=integrate_preferences(base,once,component)
    base=integrate_multitrack(base,once,component)
    base=once(base,'else st.put(i,e);};})()}),i}var es=', 'else st.put(i,e);};})()}),await C.saveFolder(JSON.stringify([e]),"@sioni-cover-owned").catch(()=>{}),i}var es=')
    # Keep the original matcher and interpolator available for classic playback.
    start=base.index("function is(e){")
    end=base.index("function as(e){",start)
    base=base[:start]+"function is(e){return SioniGenreFeature.parseLyricText(e)}"+base[end:]
    classic_worker=base[base.index("function as(e){"):base.index("function ss(e){")]
    start=base.index("function Ns({song:e,text:t})")
    end=base.index("async function Ps(",start)
    base=base[:start]+('function Ns({song:e,text:t}){const {t:n,language:locale}=l(),r=As(),busy=Y({...No(),select:e=>e.queued>0||e.running.length>0});return '+component("TimedLyrics","song:e,text:t,locale,t:n,clock:r.clock,playingId:r.song?.id,query:Y,queueBusy:busy.data,parse:is,align:Ms,classicTimeline:ls,recordedDuration:Ss(e),getTimes:(song,signal)=>SioniGenreFeature.lyricTimes(song,signal,C)")+'}')+base[end:]
    base=once(base,'(0,G.jsxs)(`h3`,{children:[(0,G.jsx)(ee,{}),n(`lyrics`)]}),(0,G.jsx)(Ns,','(0,G.jsxs)(`h3`,{className:"sioni-lyrics-heading",children:[(0,G.jsx)(ee,{}),n(`lyrics`),'+component("StampControl","locale:category.locale")+']}),(0,G.jsx)(Ns,')
    align_script=classic_worker+"\nself.sioniClassicMatch=os;\n"+(frontend/"lyric-worker.bundle.js").read_text()
    finish_script=(frontend/"finish-worker.bundle.js").read_text()
    (target/"assets/lyric-align.worker-B36UrGBb.js").write_text(
        "if(typeof registerProcessor==='function'){\n"+(frontend/"multitrack/record-worklet.js").read_text()+"\n}else if(new URL(self.location.href).searchParams.has('studioMaster')){\n"+(frontend/"multitrack/master-worker.js").read_text()+"\n}else if(new URL(self.location.href).searchParams.has('finishAudio')){\n"+finish_script+"\n}else{\n"+align_script+"\n}")
    help_style="StudioHelp-CwSWAUYF.css"
    palette=(frontend.parent/"studio/frontend/sioni/palette.css").read_text()
    base=once(base,help_style,help_style+"?v=0131")
    (target/"assets"/help_style).write_text(palette+"\n"+(frontend/"help.css").read_text())
    entry.write_text(base+"\n"+(frontend/"categories.bundle.js").read_text()+"\nvar sioniGenres=SioniGenreFeature.create(W,A,Object.assign(Object.create(C),{coverStore:Xo}),xc);\n")
    help_name="StudioHelp-mIP-TTBF.js"
    guide=target/"assets"/help_name
    section=json.loads((frontend/"production-help.json").read_text())
    anchor="{id:"+chr(96)+"controls"+chr(96)+",title:"
    # The existing recording help and the new editing instructions belong to the
    # same help topic as the native microphone and Voice Studio import.
    voice_help=section["entries"].pop()
    guide_text=once(guide.read_text(),anchor,json.dumps(section,ensure_ascii=False,separators=(",",":"))+","+anchor)
    voice_topic="{id:`voices`,title:[`Gesang, Lyrics und eigene Stimmen`,`Vocals, lyrics and own voices`],entries:["
    guide_text=once(guide_text,voice_topic,voice_topic+json.dumps(voice_help,ensure_ascii=False,separators=(",",":"))+",")
    guide_text=once(guide_text,"Gib einen Namen ein, klicke auf Aufnehmen und singe oder sprich 5 bis 30 Sekunden allein. Klicke auf Aufnahme beenden. Nach 30 Sekunden stoppt sie automatisch. Über das Lautsprechersymbol kannst du die Vorlage anhören.",
        "Klicke auf Aufnehmen und singe oder sprich 5 bis 30 Sekunden allein. Stoppe die Aufnahme oder warte, bis sie nach 30 Sekunden endet. Jetzt kannst du sie anhören, neu aufnehmen und benennen. Klicke auf Stimme speichern. Im Generator kannst du sie über das Lautsprechersymbol wieder anhören.")
    guide_text=once(guide_text,"Enter a name, click Record and sing or speak alone for 5 to 30 seconds. Stop the recording when finished. It stops automatically at 30 seconds. Use the speaker icon to preview the reference.",
        "Click Record and sing or speak alone for 5 to 30 seconds. Stop the recording or let it end automatically after 30 seconds. Listen to the take, record again if needed, enter a name and choose Save voice. The speaker in the generator replays the saved sample.")
    phone = guide_text.index('d(`Handy-Zugriff`,`Phone access`')
    next_topic = guide_text.index('d(`MCP für andere Anwendungen`', phone)
    guide_text = guide_text[:phone] + guide_text[next_topic:]
    guide.write_text(guide_text)
    help_entry=target/"assets/help-ChbZNBzD.js"
    help_entry.write_text(help_entry.read_text().replace(help_name,help_name+"?v=0131"))
    help_page=target/"help.html"
    help_page.write_text(help_page.read_text().replace(help_style,help_style+"?v=0131").replace("help-ChbZNBzD.js","help-ChbZNBzD.js?v=0131").replace(help_name,help_name+"?v=0131"))
    css=target/CSS
    # The toolbar contains the modal in the DOM. Only its direct controls are icon buttons.
    original_css = once(css.read_text(), ".cover-tools .sek{", ".cover-tools > .sek{")
    original_css = once(original_css, ".song{grid-template-columns:auto minmax(0,1fr)!important}", ".song{grid-template-columns:auto minmax(0,1fr)}")
    css.write_text("\n".join((original_css,palette,(frontend/"production.css").read_text(),(frontend/"training.css").read_text(),(frontend/"settings-workspace.css").read_text(),(frontend/"multitrack/studio.css").read_text(),(frontend.parent/"studio/frontend/sioni/window-caption.css").read_text())))
    for name in ("index.html",LOADER,MAIN):
        file=target/name
        file.write_text(file.read_text().replace("?v=018","?v=0131"))
