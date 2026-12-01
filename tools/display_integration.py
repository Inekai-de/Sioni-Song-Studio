"""Bind library presentation to the existing host controls and playback engine."""

def integrate_display(base, once, component):
    anchor = '(0,G.jsx)(`div`,{className:`m`,title:p(`meta_tip`),children:re})'
    base = once(base, anchor, component('TrackInfo','song:e,locale:category.locale,translate:p,technical:re,lyrics:U'))
    duration = '(0,G.jsx)("time",{className:"song-duration",children:e.status==="done"?SioniGenreFeature.trackTime(e,Cs):""})'
    base = once(base, '(0,G.jsxs)(`div`,{className:`actions relative`,children:[I(`${ne}', duration+', (0,G.jsxs)(`div`,{className:`actions relative`,children:[I(`${ne}')
    start = 'U&&(0,G.jsx)(Fs,{compact:!0,song:e,text:U})'
    base = once(base,start,'(0,G.jsxs)(sioniGenres.ActionsMenu,{locale:category.locale,children:['+start)
    base = once(base,'(0,G.jsx)(_e,{})})]}),U&&S&&','(0,G.jsx)(_e,{})})]})]}),U&&S&&')
    byline = '(0,G.jsx)(`p`,{className:`song-byline`,children:[e.params.style,v,p?Cs(p):``].filter(Boolean).join(` · `)})'
    base = once(base,byline,component('TrackDetails','song:e,locale:category.locale,translate:n,duration:SioniGenreFeature.trackTime(e,Cs),lyrics:g'))
    run = component('RunTimes','song:e,locale:category.locale,progress:liveData')
    # Keep extra details below the title, transport, lyrics and description.
    base = once(base,run+',e.params.prompt&&','e.params.prompt&&')
    analyze=component('AnalyzeButton','song:e,locale:category.locale')
    base=once(base,','+analyze+']})',']})')
    base = once(base,'children:e.params.prompt})]})]})}', 'children:e.params.prompt})]}),'+run+',e.status==="done"&&!e.audio_missing&&'+analyze+']})}')
    # Keep existing folder operations accessible from the pinned playlist toolbar.
    begin=base.index('(0,G.jsxs)(`div`,{id:`folderBar`')
    end=base.index(',(0,G.jsx)(`div`,{className:`sr-only`',begin)
    folder=base[begin:end]
    base=base[:begin]+base[end+1:]
    folder_menu=component('ActionsMenu','locale:category.locale,folderLabel:V?.name||SioniGenreFeature.folderWord(category.locale),children:'+folder)
    tools=component('Tools','library:category,song:H')
    base=once(base,tools+',','')
    base=once(base,component('Bar','library:category'),component('Bar','library:category,folders:'+folder_menu+',production:'+tools))
    favorite_start=base.index('(0,G.jsx)(`button`,{type:`button`,id:`onlyFav`')
    favorite_end=base.index('})]})',favorite_start)+2
    favorite=base[favorite_start:favorite_end]
    base=once(base,','+favorite+']})',']})')
    base=once(base,component('Toolbar','library:category'),component('Toolbar','library:category,favorite:'+favorite))
    base=once(base,'library:category,folders:'+folder_menu, 'library:category,categoriesButton:'+component('CategoryManage','library:category')+',folders:'+folder_menu)
    # The footer uses the same resolved custom artwork, not a second media element.
    base=once(base,'function js(){let{t:e}=l()', 'function SioniPlayingArt({song}){const own=Qo(song.id);return '+component('PlayerArtwork','song,custom:own.data')+'}function js(){let{t:e}=l()')
    base=once(base,'(0,G.jsx)(`button`,{id:`playBtn`,',component('SkipTrack','direction:-1,locale:document.documentElement.lang')+',(0,G.jsx)(`button`,{id:`playBtn`,')
    base=once(base,'(0,G.jsxs)(`div`,{className:`pmeta`,children:[',component('SkipTrack','direction:1,locale:document.documentElement.lang')+',n&&(0,G.jsx)(SioniPlayingArt,{song:n}),(0,G.jsxs)(`div`,{className:`pmeta`,children:[')
    # Keep one transport in place before, during and after playback.
    idle=base.index('!n&&(0,G.jsxs)(`footer`,{className:`player-idle`')
    player=base.index('(0,G.jsxs)(`footer`,{id:`player`',idle)
    base=base[:idle]+base[player:]
    base=once(base,'id:`player`,ref:p,hidden:!n','id:`player`,ref:p,"data-empty":!b,"aria-label":e(`play`)')
    base=once(base,'height:44,barWidth:2,barGap:1,barRadius:2,waveColor:i.getPropertyValue(`--border`).trim()||`#2a2e38`,progressColor:i.getPropertyValue(`--accent2`).trim()||`#d1a75c`,cursorWidth:0','height:32,barWidth:2,barGap:2,barRadius:1,waveColor:"#696f75",progressColor:"#189eff",cursorColor:"#f8fafc",cursorWidth:2')
    previous=component('SkipTrack','direction:-1,locale:document.documentElement.lang')
    following=component('SkipTrack','direction:1,locale:document.documentElement.lang')
    base=once(base,previous+',','(0,G.jsxs)("div",{className:"sioni-transport",children:['+previous+',')
    base=once(base,following+',n&&(0,G.jsx)(SioniPlayingArt,{song:n}),',following+']}),(0,G.jsxs)("div",{className:"sioni-playing-track",children:[n?(0,G.jsx)(SioniPlayingArt,{song:n}):(0,G.jsx)("span",{className:"now-cover empty-cover","aria-hidden":true}),')
    base=once(base,'className:`pmeta`,children:[(0,G.jsx)(`div`,{id:`pTitle`,title:`Seed ${n?.seed??``}`,children:n?.title||n?.caption}),(0,G.jsx)(`div`,{id:`waveform`,ref:f})]}),',
              'id:`pTitle`,title:n?.title||n?.caption||"",children:n?.title||n?.caption||SioniGenreFeature.idleTitle(document.documentElement.lang)})]}),(0,G.jsx)(`div`,{id:`waveform`,ref:f}),')
    title='id:`pTitle`,title:n?.title||n?.caption||"",children:n?.title||n?.caption||SioniGenreFeature.idleTitle(document.documentElement.lang)'
    anchor='(0,G.jsxs)(`div`,{'+title+'})'
    base=once(base,anchor,'(0,G.jsxs)("div",{className:"now-track-info",children:['+anchor+',n&&'+component("PlayerGenre","songId:n.id")+']})')
    base=once(base,'id:`playBtn`,className:`aktion round`','id:`playBtn`,disabled:!b,className:`aktion round`')
    base=once(base,'style:{"--v":g}','style:{"--v":v?0:g}')
    return base
