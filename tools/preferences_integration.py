"""Desktop preferences, first-run flow and model library navigation."""
def integrate_preferences(base, once, component):
    base = once(base, '(0,G.jsx)(pl,{}),(0,G.jsxs)(`fieldset`,{id:`setupFields`', '(0,G.jsxs)(`fieldset`,{id:`setupFields`')
    base = once(base, 'pages:[`phone`,`mcp`]', 'pages:[`mcp`]')
    base = once(base, 'children:t===`phone`?(0,G.jsx)(pl,{}):(0,G.jsxs)(`fieldset`,{className:`settings-fields`',
                'children:(0,G.jsxs)(`fieldset`,{className:`settings-fields`')
    base = once(base,'c(e.initialPage??`generation`)','c(_l.some(g=>g.pages.includes(e.initialPage))?e.initialPage:`generation`)')
    base = once(base,'(0,G.jsx)(`h2`,{id:`settingsHeading`,children:r(`settings_title`)})',
                '(0,G.jsxs)("div",{className:"settings-brand-head",children:[(0,G.jsx)("img",{src:"/sioni.svg",alt:"",width:30,height:30}),(0,G.jsx)("h2",{id:"settingsHeading",children:r("settings_title")})]})')
    base = once(base, ',(0,G.jsx)(`div`,{className:`settings-sidebar-brand`,children:`Sioni Song Studio`})','')
    base=once(base,'pages:[`generation`,`models`,`library`,`appearance`]','pages:[`generation`,`playback`,`models`,`library`,`appearance`]')
    base=once(base,'vl={generation:', 'vl={playback:"M8 5v14l11-7z",generation:')
    base=once(base,'children:r(`settings_page_${i}`)','children:i==="playback"?sioniGenres.playbackLabel(0):r(`settings_page_${i}`)')
    base=once(base,'children:t(`settings_page_${s}`)','children:s==="playback"?sioniGenres.playbackLabel(0):t(`settings_page_${s}`)')
    base=once(base,'children:t(`settings_description_${s}`)','children:s==="playback"?sioniGenres.playbackLabel(1):t(`settings_description_${s}`)')
    base=once(base,'n=hl(e.open,e.onClose,e.onBusyChange)','playPrefs=sioniGenres.usePreferences(e.open),n=hl(e.open,()=>{playPrefs.commit();e.onClose()},e.onBusyChange)')
    base=once(base,'settings-footer${n.dirty?', 'settings-footer${n.dirty||playPrefs.dirty?')
    base=once(base,':n.dirty&&(0,G.jsx)(`p`,{role:`status`',':(n.dirty||playPrefs.dirty)&&(0,G.jsx)(`p`,{role:`status`')
    base=once(base,'t===`library`&&(0,G.jsx)(Tl,','t==="playback"&&'+component('PlaybackSettings','options:playPrefs')+',t===`library`&&(0,G.jsx)(Tl,')
    base=once(base,'if(!e||!t||!e.clientHeight)return;let n=Math.min(32,e.clientHeight/5)','if(!e||!t||!e.clientHeight||!sioniGenres.lyricsFollow())return;let n=Math.min(32,e.clientHeight/5)')
    start=base.index('x===`models`&&(0,G.jsxs)(`section`,{className:`model-workspace`')
    end=base.index(',(0,G.jsx)(uc,{hidden:x===`models`',start)
    prev=base[start:end]
    picker=prev[prev.index('p===`ace-step`&&')+len('p===`ace-step`&&'):-3]
    # Keep the original detailed ACE picker available, including the language model and expert quantizations.
    base=base[:start]+'x==="models"&&'+component("ModelLibrary",'locale:document.documentElement.lang,hardware:a.hardware,current:s,engine:p,changeEngine:h,selectAce:model=>{c(model);N(null)},expert:'+picker)+base[end:]
    # Keep all pages inside the studio router, including keyboard and collapsed-rail navigation.
    base=once(base,'function Rc({page:e,onPage:t,onSettings:n,onHelp:r,onAbout:i}){let{t:a}=l()',
              'function Rc({page:e,onPage:t,onSettings:n,onHelp:r,onAbout:i}){let{t:a,language:navLocale}=l(),navName=(key)=>key==="sioni_training"?sioniGenres.trainingLabel(navLocale):a(key)')
    nav='{id:`models`,label:`studio_models`,Icon:R}'
    base=once(base,nav,nav+',{id:"training",label:"sioni_training",Icon:sioniGenres.TrainingNavIcon}')
    start=base.index('className:`studio-nav-main`')
    end=base.index('className:`studio-nav-utilities`',start)
    primary=base[start:end].replace('a(r)','navName(r)')
    base=base[:start]+primary+base[end:]
    base=once(base,'function Yl(){let{t:e}=l()', 'function Yl(){let{t:e,language:studioLocale}=l()')
    library='(0,G.jsx)(uc,{hidden:x===`models`'
    training=component('TrainingPage','locale:studioLocale,selection:s,engine:p,engineName:Ac[p],onModels:()=>{N(s);S("models")}')
    base=once(base,library,'x==="training"&&'+training+',(0,G.jsx)(uc,{hidden:x===`models`||x==="training"')
    base=once(base,'function Vo({onClose:e}){let{t}=l()', 'function Vo({onClose:e}){let{t,language:captionLocale}=l()')
    old_caption='(0,G.jsx)(`button`,{id:`windowMaximize`,"aria-label":t(`desktop_maximize`),onClick:()=>{h().toggleMaximize()},children:(0,G.jsx)(he,{})})'
    base=once(base,old_caption,component('CaptionButton','getWindow:h,locale:captionLocale,maximizeLabel:t("desktop_maximize")'))
    base=once(base,'(0,G.jsx)(js,{})]}),g&&',component("PlaybackAppearance","")+","+component("SelectionWatch","engine:p,current:s,ready:!!a.settings?.setup_complete") + ',(0,G.jsx)(js,{})]}),g&&')
    base=once(base,'let a=fullRequest();try{let e=await f.start(a,','let a=fullRequest();try{await sioniGenres.ensureMusicModel(a.model_selection);let e=await f.start(a,')
    return base
