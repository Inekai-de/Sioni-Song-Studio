def integrate_record(base, once, component):
    base=once(base,'N=Y(jo({q:v,favorites:b,folder:t}))','N=Y(jo({q:v,favorites:b,folder:t,group:"@i"}))')
    base=once(base,'u.getQueryData(Z.bootstrap)?.data_dir),H=category.visible.find(e=>e.id===m)??category.visible[0]','u.getQueryData(Z.bootstrap)?.data_dir,m),H=category.detail(category.visible.find(e=>e.id===m)??category.visible[0])')
    switch=component("Autoplay",'locale:document.documentElement.lang')
    base=once(base,'className:`player-idle`,"aria-label":e(`play`),children:[','className:`player-idle`,"aria-label":e(`play`),children:['+switch+',')
    base=once(base,'className:`player-in`,children:[','className:`player-in`,children:['+switch+',')
    base=once(base,"async function $o(e,t){","async function $o(e,t,onlyMissing=false){")
    base=once(base,'r.objectStore(`covers`).put(i,e)', '(()=>{const st=r.objectStore("covers");if(!onlyMissing){st.put(i,e);return;}const q=st.get(e);q.onsuccess=()=>{if(q.result)i=q.result;else st.put(i,e);};})()')
    anchor='className:`cover-tools`,children:['
    write='async(id,blob)=>{const src=await $o(id,blob,true);i.setQueryData(Zo(id),src);await i.invalidateQueries({queryKey:es})}'
    ids='async()=>{const db=await Xo();return await new Promise((ok,no)=>{const q=db.transaction("covers").objectStore("covers").getAllKeys();q.onsuccess=()=>ok(new Set(q.result.map(String)));q.onerror=()=>no(q.error)})}'
    tools=component("Tools",'mode:"art",library:category,song:e,custom:o.data,pick:()=>a.current?.click(),write:'+write+',coverIds:'+ids)
    base=once(base,anchor,anchor+tools+',')
    base=once(base,'(0,G.jsx)(sioniGenres.Toolbar,{library:category}),','(0,G.jsx)(sioniGenres.Toolbar,{library:category}),'+component("Tools",'library:category,song:H')+","+component("ToolPanel",'library:category')+',')
    art=component("Artwork","song:e,custom:o.data,library:category")
    base=once(base,'(0,G.jsx)(`div`,{className:`record-label`,children:o.data?(0,G.jsx)(`img`,{src:o.data,alt:``}):(0,G.jsx)(se,{size:29})})',art)
    start=base.index("function cc({id:e}){")
    end=base.index("function lc(",start)
    base=base[:start]+('function cc({song:e,category,hasCover}){const own=Qo(hasCover?e.id:"");return '+component("Artwork","song:e,custom:own.data,library:category,mini:true")+'}')+base[end:]
    base=once(base,'t&&(0,G.jsx)(cc,{id:e.id})','(0,G.jsx)(cc,{song:e,category:category,hasCover:t},e.id)')
    base=once(base,'className:`sek icon ${e.favorite?`on`:``}`','className:`sek icon song-favorite ${e.favorite?`on`:``}`')
    return once(base,'t?`round has-cover`:`round`','`round has-cover`')
