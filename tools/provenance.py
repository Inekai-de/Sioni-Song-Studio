def integrate_provenance(base,once,component):
    start=base.index("function qo(");end=base.index("function Jo(",start)
    audio=base[start:end]
    audio=once(audio,"async function f(e,n){","sioniGenres.useAnalysisSource(f);async function f(e,n,source){")
    audio=once(audio,"if(!r.current)return;t(n?","if(!r.current)return;if(!i||typeof i!=='object')throw Error('Keine verwertbaren Analysedaten.');t(n?")
    audio=once(audio,"}:i,!!n),s({key:n?", "}:i,!!n,SioniGenreFeature.provenance(e,n,source)),s({key:n?")
    audio=once(audio,'argument:e.name,state:`ok`})}catch','argument:e.name,state:`ok`});return true}catch')
    audio=once(audio,'await f(new File([new Uint8Array(e.data)],e.name))','await f(new File([new Uint8Array(e.data)],e.name),null,await SioniGenreFeature.fileSource(C,e))')
    audio=once(audio,"let{t:n}=l()","let{t:n,language:locale}=l()")
    audio=once(audio,"argument:e.name,state:`busy`","argument:e.name,microphone:!!n,state:`busy`")
    audio=once(audio,'`${n(`error`)}: ${g(y(o.error,n))}`','g(y(o.error,n))')
    # The live notice is a sibling of the existing drop target and can size independently.
    button_at=audio.index('(0,G.jsxs)(`button`,{type:`button`,id:`dropzone`')
    next_button=audio.index(',(0,G.jsxs)(`button`,{type:`button`,id:`recBtn`',button_at)
    button=audio[button_at:next_button]
    original_children='children:[(0,G.jsx)(N,{size:18,"aria-hidden":`true`}),(0,G.jsx)(`span`,{className:`dz-bubble ${h?`show`:``}`,role:`status`,"aria-live":`polite`,children:h})]'
    button=once(button,original_children,'children:(0,G.jsx)(N,{size:18,"aria-hidden":`true`})')
    button=once(button,'(0,G.jsxs)(`button`','(0,G.jsx)(`button`')
    button=once(button,'title:n(`drop_title`)','title:h?void 0:n(`drop_title`),"aria-describedby":h?"audio-analysis-notice":void 0')
    audio=audio[:button_at]+component("AnalysisControl","locale,status:o,message:h,errorLabel:n(`error`),children:"+button)+audio[next_button:]
    base=base[:start]+audio+base[end:]
    a=base.index("onAnalysis:(e,t)=>");b=base.index("revision:",a)
    mark=base[a:b];assert "values:e,microphone:t" in mark
    base=once(base,mark,mark.replace("onAnalysis:(e,t)=>","onAnalysis:(e,t,source)=>").replace("values:e,microphone:t","values:e,microphone:t,source"))
    base=once(base,"h(e=>Qs(e,o.values,!!o.microphone))","h(e=>({...Qs(e,o.values,!!o.microphone),analysis_source:o.source||null}))")
    base=once(base,"let n=Zs(a.song,e);h(n)","let n=Zs(a.song,e);h({...n,analysis_source:a.song.params.analysis_source||null})")
    base=once(base,"return {model_selection:e??void 0,folder_id:i","return {analysis_source:m.analysis_source||undefined,model_selection:e??void 0,folder_id:i")
    base=once(base,":C.generate(e)}),",":SioniGenreFeature.generateWithSource(C,e)}),")
    tag='className:`generation-fields`,children:['
    base=once(base,tag,tag+component("Source","source:m.analysis_source,clear:()=>B({analysis_source:null,source:null,reference_duration:null})")+",")
    tag='className:`inspector-actions`,children:['
    first=base.index(tag,base.index("function $s("))
    idx=base.index("]})",base.index("sioniGenres.SyncButton",first))
    base=base[:idx]+","+component("AnalyzeButton","song:e,locale:category.locale")+base[idx:]
    tag='className:`song-byline`,children:'
    idx=base.rindex('(0,G.jsx)(',0,base.index(tag))
    base=base[:idx]+component("Source","source:e.params.analysis_source,song:e,library:category")+","+base[idx:]
    tag='H=category.detail(category.visible.find(e=>e.id===m)??category.visible[0]);return'
    base=once(base,tag,tag.replace(';return',';category.focusOriginal=item=>{category.clearCollection();n("");x(false);y(item.title||item.caption||"");h(item.id);};return'))
    base=once(base,'let i=await d.mutateAsync(e);','let i=await SioniGenreFeature.inspectFile(C,e,()=>d.mutateAsync(e),source||SioniGenreFeature.provenance(e,n,source));')
    base=once(base,'onAnalysis:(e,t,source)=>L({values:e,microphone:t,source,revision:++ce.current})','onAnalysis:(e,t,source)=>L(SioniGenreFeature.shareAnalysis({values:e,microphone:t,source:{...source,method:e._sioni_basis},revision:++ce.current}))')
    base=once(base,'o&&g&&re.current!==o.revision&&','o&&g&&re.current!==o.revision&&SioniGenreFeature.takeAnalysis(o,"ace-step")&&')
    base=once(base,'h(e=>({...Qs(e,o.values,!!o.microphone),analysis_source:o.source||null}))','h(e=>{const parsed=Qs(e,o.values,!!o.microphone),shared=SioniGenreFeature.analysisDraft(e,o,"ace-step");return {...parsed,...shared,bpm:parsed.bpm,lyrics:e.lyrics,style:parsed.style,instrumental:o.values._sioni_basis==="signal"?e.instrumental:parsed.instrumental};})')
    base=once(base,'function Lc({onEngine,engine:e,blocked:t,folderId:n,reuse:r})','function Lc({onEngine,engine:e,blocked:t,folderId:n,reuse:r,analysis})')
    base=once(base,'(0,G.jsx)(Lc,{onEngine:h,engine:p,blocked:de||me,folderId:C,reuse:P}','(0,G.jsx)(Lc,{onEngine:h,engine:p,blocked:de||me,folderId:C,reuse:P,analysis:I}')
    base=once(base,'locale:document.documentElement.lang,folder:C,blocked:de||me,reuse:P','locale:document.documentElement.lang,folder:C,blocked:de||me,reuse:P,analysis:I')
    base=once(base,'const lengthPlan=sioniGenres.useLength({...o,instrumental:g}', '(0,W.useEffect)(()=>{if(SioniGenreFeature.takeAnalysis(analysis,e))s(v=>SioniGenreFeature.analysisDraft(v,analysis));},[analysis,e]);const lengthPlan=sioniGenres.useLength({...o,instrumental:g}')
    base=once(base,'(0,G.jsx)(sioniGenres.Templates,{engine:e,locale:iLocale,values:o','(0,G.jsx)(sioniGenres.Source,{source:o.analysis_source,clear:()=>_({analysis_source:null,source:null,reference_duration:null})}),(0,G.jsx)(sioniGenres.Templates,{engine:e,locale:iLocale,values:o')
    base=once(base,'let h=o.error?','(0,W.useEffect)(()=>{let choose=()=>{void m()};window.addEventListener("sioni-analysis-pick",choose);return()=>window.removeEventListener("sioni-analysis-pick",choose);});let h=o.error?')
    return base
