"""Mount the settings workspace inside the canonical studio shell."""
def integrate_settings(base, once, component):
    # Preserve the existing native settings transaction and let it await the studio preferences.
    base=once(base,'await T(),e===g.current&&t()}catch(t){e===g.current&&l(t)}',
              'await T(),e===g.current&&await t()}catch(t){e===g.current&&l(t)}')
    # Replace the upstream About dialog and its updater, keeping the original storage and MCP adapters.
    start=base.index('function kl({onError:e})')
    end=base.index('function jl(',start)
    workspace=('function Al(props){const {t,language,setLanguage}=l(),client=K(),health=Y(Ro(client)),'
               'policy=Y({queryKey:Z.policy(props.selection),queryFn:()=>C.generationPolicy(props.selection??void 0),enabled:props.engine==="ace-step"}),'
               'synth=health.data?.backend_status?.synthesis,kind=synth?.state==="confirmed"?synth.backend:policy.data?.detected_backend,'
               'device=props.engine==="ace-step"?({vulkan:"Vulkan",cuda:"CUDA",cpu:"CPU",metal:"Metal"}[kind]||""):"";return '+
               component('SettingsWorkspace','...props,t,locale:language,setLanguage,languages:f,device,version:Dl,useDraft:hl,Library:Tl,Appearance:El,Integrations:gl,Models:wl,openUrl:il')+'}')
    base=base[:start]+workspace+base[end:]
    base=once(base,'s=[{id:`btnSettings`','inSettings=e==="settings",s=[{id:`btnSettings`')
    base=once(base,'id:e,title:a(t),"aria-label":a(t),onClick:r','id:e,title:a(t),"aria-label":a(t),"aria-current":inSettings&&e==="btnSettings"?"page":void 0,onClick:r')
    base=once(base,'he=(0,W.useCallback)((e=`generation`,t=null)=>{T||(A(e),N(t),E(!0))},[T])',
              'pageGate=(0,W.useRef)(null),go=(page,after)=>{const leave=()=>{E(false);S(page);after?.()};pageGate.current?pageGate.current(leave):leave()},'
              'he=(0,W.useCallback)((e="generation",t=null)=>{A(e);N(t);E(true);S("settings")},[])')
    base=once(base,'onPage:e=>{e===`models`&&N(s),S(e)}','onPage:e=>go(e,()=>{if(e==="models")N(s)})')
    base=once(base,'e.preventDefault(),S(e.code===`KeyB`?`library`:`create`),requestAnimationFrame(()=>document.querySelector(t)?.focus())',
              'e.preventDefault(),go(e.code==="KeyB"?"library":"create",()=>requestAnimationFrame(()=>document.querySelector(t)?.focus()))')
    old=base.index('(0,G.jsx)(Al,{open:T,initialPage:k,')
    end=base.index(',B&&(0,G.jsx)(Nl',old)
    settings=base[old:end].replace('open:T,initialPage:k,onClose:()=>E(!1),',
        'initialPage:k,onTabChange:A,gate:pageGate,selection:s,hardware:a.hardware,settings:o.data??a.settings,engine:p,engineName:Ac[p],onModels:()=>{N(s);E(false);S("models")},')
    base=base[:old-1]+base[end:]
    lib='(0,G.jsx)(uc,{hidden:x===`models`||x==="training"'
    base=once(base,lib,'x==="settings"&&'+settings+','+lib+'||x==="settings"')
    return base
