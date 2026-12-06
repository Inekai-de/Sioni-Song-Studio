const units = ['KiB','MiB','GiB','TiB'];
function fileSize(bytes, locale) {
  const exact = new Intl.NumberFormat(locale).format(bytes) + (locale === 'de' ? ' Byte' : bytes === 1 ? ' byte' : ' bytes');
  if (bytes < 1024) return exact;
  const power = Math.min(units.length, Math.floor(Math.log2(bytes) / 10));
  const short = new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(bytes / (1024 ** power));
  return `${short} ${units[power-1]} (${exact})`;
}
const copy = {
  de:{profile:'Trainingsdatei · Lernprofil',database:'Trainingsdatenbank',copy:'Pfad kopieren',copied:'Kopiert',manual:'Pfad markieren und kopieren',missing:'Noch nicht angelegt',unavailable:'Größe nicht verfügbar',waiting:'Warte auf die Dateiangaben des Trainingsdienstes.',journal:'Zusätzliches SQLite-Schreibjournal'},
  en:{profile:'Training file · learning profile',database:'Training database',copy:'Copy path',copied:'Copied',manual:'Select and copy the path',missing:'Not created yet',unavailable:'Size unavailable',waiting:'Waiting for file details from the training service.',journal:'Additional SQLite write-ahead log'},
};
export function trainingStorage(React) {
  function FileLocation({file, caption, words, locale}) {
    const [feedback, report] = React.useState('');
    const location = React.useRef(null);
    React.useEffect(() => {
      if (!feedback) return;
      const timeout = setTimeout(() => report(''), 2200);
      return () => clearTimeout(timeout);
    }, [feedback]);
    async function copyPath() {
      try {
        await navigator.clipboard.writeText(file.path);
        report(words.copied);
      } catch {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(location.current);
        selection.removeAllRanges(); selection.addRange(range);
        report(document.execCommand('copy') ? words.copied : words.manual);
      }
    }
    const size = file.state === 'present' && Number.isSafeInteger(file.bytes) ? fileSize(file.bytes,locale) :
      file.state === 'missing' ? words.missing : words.unavailable;
    return <div className="training-location"><div className="training-location-head"><strong>{caption}</strong><span>{size}</span></div>
      <code ref={location} dir="auto">{file.path}</code>
      <button type="button" className="sek mini" title={file.path} onClick={copyPath}>{feedback || words.copy}</button>
    </div>;
  }
  return function TrainingFiles({storage, locale}) {
    const words = copy[locale] || copy.en;
    if (!storage?.profile) return <p className="training-caption">{words.waiting}</p>;
    return <div className="training-files">
      <FileLocation key={storage.profile.path} file={storage.profile} caption={words.profile} words={words} locale={locale}/>
      {storage.database && <details><summary>{words.database}</summary>
        <FileLocation file={storage.database} caption={locale === 'de' ? 'Dateigröße' : 'File size'} words={words} locale={locale}/>
        {storage.journal?.state === 'present' && storage.journal.bytes > 0 && <p className="training-caption">{words.journal} · {fileSize(storage.journal.bytes,locale)}</p>}
      </details>}
    </div>;
  };
}
