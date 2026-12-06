"""Desktop preferences, first-run flow and model library navigation."""
from settings_integration import integrate_settings

def integrate_preferences(base, once, component):
    base = once(base, '(0,G.jsx)(pl,{}),(0,G.jsxs)(`fieldset`,{id:`setupFields`', '(0,G.jsxs)(`fieldset`,{id:`setupFields`')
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
    return integrate_settings(base,once,component)
