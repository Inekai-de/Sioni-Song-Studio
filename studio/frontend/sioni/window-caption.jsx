/** @jsxRuntime classic */
/** @jsx React.createElement */
/** @jsxFrag React.Fragment */
// The window owns maximization. Native resize events also cover system shortcuts and title-bar gestures.
const labels = {
  de:['Maximieren','Wiederherstellen'], en:['Maximize','Restore'], es:['Maximizar','Restaurar'],
  fr:['Agrandir','Restaurer'], it:['Ingrandisci','Ripristina'], pt:['Maximizar','Restaurar'],
  pl:['Maksymalizuj','Przywróć'], tr:['Ekranı kapla','Geri yükle'], ru:['Развернуть','Восстановить'],
  uk:['Розгорнути','Відновити'], ja:['最大化','元に戻す'], zh:['最大化','还原'],
};
let captionFont;
function hasSystemGlyph() {
  if (!captionFont) {
    captionFont = document.fonts?.load('10px "Sioni Window Caption"', '\uE922\uE923')
      .then(faces => faces.some(face => face.status === 'loaded')).catch(() => false) ?? Promise.resolve(false);
  }
  return captionFont;
}
export function captionButton(React) {
  return function CaptionButton({getWindow, locale, maximizeLabel}) {
    const [maximized, setMaximized] = React.useState(false);
    const [systemFont, setSystemFont] = React.useState(false);
    const refresh = React.useRef(null);
    const native = React.useMemo(getWindow, [getWindow]);
    React.useEffect(() => {
      let live = true, revision = 0, timer, unlisten;
      async function read() {
        const request = ++revision;
        try {
          const value = await native.isMaximized();
          if (live && request === revision && typeof value === 'boolean') setMaximized(value);
        } catch { /* Preview windows may not expose native window state. */ }
      }
      function schedule() { clearTimeout(timer); timer = setTimeout(read, 60); }
      refresh.current = read;
      read();
      hasSystemGlyph().then(value => { if (live) setSystemFont(value); });
      window.addEventListener('resize', schedule);
      window.addEventListener('focus', schedule);
      native.onResized(schedule).then(stop => { if (live) unlisten = stop; else stop(); }).catch(() => {});
      return () => {
        live = false; refresh.current = null; clearTimeout(timer); unlisten?.();
        window.removeEventListener('resize', schedule); window.removeEventListener('focus', schedule);
      };
    }, [native]);
    const label = labels[locale]?.[maximized ? 1 : 0] || (maximized ? labels.en[1] : maximizeLabel);
    async function toggle() { try { await native.toggleMaximize(); } finally { refresh.current?.(); } }
    return <button type="button" id="windowMaximize" title={label} aria-label={label} data-maximized={maximized} onClick={toggle}>
      {systemFont ? <span className="window-caption-glyph" aria-hidden="true">{maximized?'\uE923':'\uE922'}</span> :
        <svg className="window-caption-shape" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1">
          {maximized ? <><path d="M2.5 2.5v-2h7v7h-2"/><rect x=".5" y="2.5" width="7" height="7" rx=".7"/></> : <rect x=".5" y=".5" width="9" height="9" rx=".8"/>}
        </svg>}
    </button>;
  };
}
