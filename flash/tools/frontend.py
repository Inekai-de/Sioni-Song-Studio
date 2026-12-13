from pathlib import Path
import subprocess,sys
ROOT=Path(__file__).resolve().parents[1]
def integrate(src:Path,dest:Path):
    main='assets/main-aAWkFJBA.js'
    js=(src/main).read_text()
    def once(a,b):
        nonlocal js
        if js.count(a)!=1:raise RuntimeError('Unexpected host: '+a+' x '+str(js.count(a)))
        js=js.replace(a,b)
    tick=chr(96)
    edit=js.index('_?(0,G.jsx)('+tick+'input'+tick+',{ref:k,className:'+tick+'t-edit'+tick)+2
    field=js[edit:js.index(':(0,G.jsxs)('+tick+'h3'+tick,edit)]
    once(field,'(e.params?.song_engine==="ace-flash"?(0,G.jsxs)("div",{className:"flash-name",children:['+field+',(0,G.jsx)(SioniFlash.Suggest,{song:e,setText:b,input:k,locale:category.locale})]}):'+field+')')
    once('Ac={"ace-step":`ACE-Step`,','Ac={"ace-step":`ACE-Step`,"ace-flash":"ACE Music V1 Flash",')
    once('&&e!=="stable-audio",u=Y({...Nc','&&e!=="stable-audio"&&e!=="ace-flash",u=Y({...Nc')
    once('!n||id!=="stable-audio"', '!n||!["stable-audio","ace-flash"].includes(id)')
    needle='p==="stable-audio"?(0,G.jsx)(sioniGenres.StableCreator,'
    once(needle,'p==="ace-flash"?(0,G.jsx)(SioniFlash.Creator,{locale:studioLocale,folder:C,blocked:de||me,reuse:P,analysis:I,library:()=>S("library"),models:()=>{N(s);S("models")}}):'+needle)
    once('sioniGenres.ModelLibrary,{locale:document.documentElement.lang,','sioniGenres.ModelLibrary,{locale:studioLocale,flashOpen:()=>{h("ace-flash");S("create")},')
    once('current:l,engine:u,changeEngine:d,selectAce:p,expert:c','current:l,engine:u,changeEngine:d,selectAce:p,expert:c,flashOpen')
    once('new Set(M.map(S=>S.provider))','new Set([...M.map(S=>S.provider),"ACE Music"])')
    fragment='y||g?e.createElement(e.Fragment,null,O(f[3],K.filter'
    once(fragment,'e.createElement(SioniFlash.Models,{locale:s,search:C,vendor:q,busy:!!_,selected:u==="ace-flash",open:flashOpen}),q==="ACE Music"?null:'+fragment)
    once('e.createElement("small",null,"© 2026 Chris Dimperl · Sioni")','e.createElement("small",null,"© 2026 Chris Dimperl · Sioni · ",e.createElement(SioniFlash.Link,null))')
    once('n&&(0,G.jsx)(sioniGenres.PlayerGenre,{songId:n.id})','n&&(0,G.jsx)(sioniGenres.PlayerGenre,{songId:n.id}),n?.params?.song_engine==="ace-flash"&&(0,G.jsx)("small",{children:(0,G.jsx)(SioniFlash.Link,{})})')
    once('ec={"ace-step":"ACE-Step",','ec={"ace-flash":"ACE Music V1 Flash","ace-step":"ACE-Step",')
    once('p==="stable-audio"?Ud():c','p==="stable-audio"?Ud():p==="ace-flash"?"ACE Music V1 Flash · "+(localStorage.getItem("sioni-flash-variant")===JSON.stringify("f16")?"F16":"Q8"):c')
    once('0.1.37','0.1.40')
    once("main-D7lcepap.js?v=0134","main-D7lcepap.js?v=0140")
    built=subprocess.check_output([ROOT/'node_modules/.bin/esbuild','frontend/flash.jsx','--bundle','--global-name=SioniFlashFeature','--target=es2021','--minify','--charset=utf8'],cwd=ROOT,text=True)
    js+='\n'+built+'\nvar SioniFlash=SioniFlashFeature.create(W,C,il);\n'
    entries={main:js,'assets/main-0qzrkqjk.css':(src/'assets/main-0qzrkqjk.css').read_text()+'\n'+(ROOT/'frontend/flash.css').read_text()}
    for name in ('assets/main-D7lcepap.js','index.html'):
        entries[name]=(src/name).read_text().replace('?v=0134','?v=0140')
    for file in src.rglob('*'):
        if file.is_file() and file.suffix.lower() not in ['.dll','.exe','.md']:
            key=file.relative_to(src).as_posix()
            path=dest/key
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(entries[key].encode() if key in entries else file.read_bytes())
    return entries
if __name__=='__main__':integrate(Path(sys.argv[1]),Path(sys.argv[2]))
