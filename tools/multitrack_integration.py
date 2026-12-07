"""Bind the arranger to the existing workspace, library actions and single desktop player."""
def integrate_multitrack(base, once, component):
    nav = '{id:`models`,label:`studio_models`,Icon:R}'
    base = once(base, nav, '{id:"multitrack",label:"sioni_multitrack",Icon:sioniGenres.StudioNavIcon},' + nav)
    base = once(base, 'navName=(key)=>key==="sioni_training"', 'navName=(key)=>key==="sioni_multitrack"?sioniGenres.studioName(navLocale):key==="sioni_training"')
    base = once(base, '[x,S]=(0,W.useState)(`create`),', '[x,S]=(0,W.useState)(`create`),[mtSong,setMtSong]=(0,W.useState)(null),')
    at = 'jl(a.hardware.platform===`macos`,'
    listen = ('(0,W.useEffect)(()=>{const open=e=>{go("multitrack",()=>setMtSong(e.detail||null))};'
              'window.addEventListener("sioni-arrange",open);return()=>window.removeEventListener("sioni-arrange",open)},[]);')
    base = once(base, at, listen + at)
    base = once(base, 'onPage:e=>go(e,()=>{if(e==="models")N(s)})',
                'onPage:e=>go(e,()=>{if(e==="models")N(s);if(e==="multitrack")setMtSong(null)})')
    anchor = 'x==="training"&&' + '(0,G.jsx)(sioniGenres.TrainingPage'
    base = once(base, anchor, 'x==="multitrack"&&'+component('MusicStudio','locale:studioLocale,seedSong:mtSong,usePauseLibrary:ks,gate:pageGate')+','+anchor)
    base = once(base, 'hidden:x===`models`||x==="training"||x==="settings"', 'hidden:x===`models`||x==="training"||x==="settings"||x==="multitrack"')
    base = once(base, 'SioniGenreFeature.mainMayPlay()?c(!0):l.pause()', 'SioniGenreFeature.mainMayPlay()?(window.dispatchEvent(new Event("sioni-library-audio-start")),c(!0)):l.pause()')
    base = once(base, 'onSettings:()=>he(),onHelp:()=>void b(),onAbout:()=>he(`about`)', 'onSettings:()=>x==="multitrack"?go("settings",()=>he()):he(),onHelp:()=>void b(),onAbout:()=>x==="multitrack"?go("settings",()=>he(`about`)):he(`about`)')
    return base
