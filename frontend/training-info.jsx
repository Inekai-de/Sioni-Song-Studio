const de = {
  title: 'Modelltraining', mapping: 'Modelle und Wirkung', choose: 'Modelle wählen',
  language: 'Musik-Sprachmodell', synth: 'Klangmodell', generator: 'Im Generator gewählt',
  learns: 'Hier lernt das Profil, welche Musikcodes als Nächstes passen.',
  renders: 'Erzeugt aus den Vorgaben und Musikcodes den hörbaren Song.',
  unknown: 'Noch keine Modellangabe', loading: 'Warte auf die aktuelle Profilmeldung des Trainingsdienstes.',
  noSource: 'Wähle eine Trainingsquelle, um das Profil zu verwenden.',
  waiting: 'Sobald der erste Abschnitt trainiert und gespeichert ist, steht das Profil bereit.',
  off: 'Die Anwendung des Lernprofils ist ausgeschaltet.', ready: 'Das Profil ist für neu erzeugte ACE-Musikcodes bereit.',
  pausedReady: 'Gespeicherte Abschnitte wirken auch während der Trainingspause auf neue ACE-Musikcodes.',
  other: 'Diese Engine erzeugt Songs ohne das ACE-Lernprofil.', syncing: 'Die Auswahl im Generator und die Modellangabe des Trainingsdienstes weichen ab.',
  details: 'Wann greift das Profil?', codes: 'Neue ACE-Musikcodes', codesInfo: 'Das Studio speichert den Lernstand für die Kombination aus Sprach- und Klangmodell. Das Profil korrigiert die Auswahl der nächsten Musikcodes im Sprachmodell.',
  bypass: 'Fertige Codes und Songtexte', bypassInfo: 'Bereits vorgegebene Musikcodes werden direkt verwendet. Die Erzeugung von Songtexten und die Audio-Nachbearbeitung laufen separat.',
  engines: 'Weitere Musik-Engines', enginesInfo: 'Stable Audio 3, YuE2, MiniMax Music 3 und HeartMuLa verwenden ihre eigenen Modelle. Ein ACE-Lernprofil greift dort nicht.',
  files: 'Modelldateien des Trainings', sources: 'Musikquellen', foldersNote: 'Ordner und Unterordner werden nach Originalaufnahmen durchsucht.',
  empty: 'Wähle einen Musikordner oder übernimm frühere Analysen, um das Training zu starten.',
  profile: 'Lernprofil verwenden', applyNote: 'Der Schalter gilt für neue ACE-Songs. Gespeicherte Lernschritte bleiben auch in einer Pause verfügbar.',
  missingNote: 'Ordne diesen früheren Analysen die jeweilige Originalaufnahme zu.',
  priority: 'Neue Songaufträge und manuelle Analysen haben Vorrang.', progress: 'Fortschritt',
};
const en = {
  title: 'Model training', mapping: 'Models and profile use', choose: 'Choose models',
  language: 'Music language model', synth: 'Synthesis model', generator: 'Selected in generator',
  learns: 'The profile learns which music code should come next.', renders: 'Turns the settings and music codes into audible music.',
  unknown: 'Model not reported yet', loading: 'Waiting for the training service to report the profile.',
  noSource: 'Choose a training source to use the profile.', waiting: 'The profile becomes available after the first section is trained and saved.',
  off: 'Applying the learning profile is switched off.', ready: 'The profile is ready for newly generated ACE music codes.',
  pausedReady: 'Saved sections still guide new ACE music codes while training is paused.',
  other: 'This engine generates music without the ACE learning profile.', syncing: 'The generator selection differs from the models reported by the training service.',
  details: 'When does the profile apply?', codes: 'New ACE music codes', codesInfo: 'The studio saves progress for the pairing of language and synthesis models. The profile adjusts the language model’s choice of the next music codes.',
  bypass: 'Existing codes and lyrics', bypassInfo: 'Existing music codes are used directly. Lyric generation and audio post-processing run separately.',
  engines: 'Other music engines', enginesInfo: 'Stable Audio 3, YuE2, MiniMax Music 3 and HeartMuLa use their own models. The ACE learning profile does not apply to them.',
  files: 'Training model files', sources: 'Music sources', foldersNote: 'Folders and subfolders are scanned for original recordings.',
  empty: 'Choose a music folder or import past analyses to start training.',
  profile: 'Use learning profile', applyNote: 'This switch applies to new ACE songs. Saved training steps remain available during a pause.',
  missingNote: 'Match each earlier analysis to its original recording.', priority: 'New song jobs and manual analyses take priority.', progress: 'Progress',
};
export const trainingCopy = locale => locale === 'de' ? de : en;

export function modelName(file) {
  if (!file) return '';
  const name = file.split(/[\\/]/).pop().replace(/\.gguf$/i, '');
  const language = /^acestep-5hz-lm-(.+)$/i.exec(name);
  if (language) return 'ACE-Step LM ' + language[1].replaceAll('-', ' · ');
  const synthesis = /^acestep-v15-(.+)$/i.exec(name);
  if (synthesis) return 'ACE-Step ' + synthesis[1].replace(/-(?=Q\d|BF16|F16|F32)/i, ' · ').replaceAll('-', ' ').toUpperCase();
  return name;
}

export function trainingModelInfo(React) {
  return function ModelInfo({status, selection, engine, engineName, unconfirmed, words, onModels}) {
    const chosen = selection?.provider === 'ace-step' ? selection : null;
    const language = status?.model || chosen?.language;
    const synthesis = status?.synthesis || (!status?.model || status.model === chosen?.language ? chosen?.synthesis : null);
    let effect = words.loading;
    let available = false;
    if (engine && engine !== 'ace-step') effect = words.other;
    else if (status && !unconfirmed && engine === 'ace-step') {
      const mismatch = (chosen?.language && status.model && chosen.language !== status.model) ||
        (chosen?.synthesis && status.synthesis && chosen.synthesis !== status.synthesis);
      if (mismatch) effect = words.syncing;
      else if (!status.enabled) effect = words.noSource;
      else if (!status.apply) effect = words.off;
      else if (status.profile_bound === false) effect = words.syncing;
      else if (!status.profile_available) effect = words.waiting;
      else {
        available = true;
        effect = status.running ? words.ready : words.pausedReady;
      }
    }
    return <section className="training-card training-mapping" aria-labelledby="training-models">
      <div className="training-card-head"><h3 id="training-models">{words.mapping}</h3>
        <button type="button" className="sek" onClick={onModels}>{words.choose}</button></div>
      <dl className="training-model-grid">
        <div><dt>{words.language}</dt><dd>{modelName(language) || words.unknown}</dd><dd>{words.learns}</dd></div>
        <div><dt>{words.synth}</dt><dd>{modelName(synthesis) || words.unknown}</dd><dd>{words.renders}</dd></div>
        <div data-applicable={available}><dt>{words.generator}</dt><dd>{engineName || '…'}</dd><dd>{effect}</dd></div>
      </dl>
      <details className="training-help"><summary>{words.details}</summary><dl>
        {[[words.codes,words.codesInfo],[words.bypass,words.bypassInfo],[words.engines,words.enginesInfo]].map(([title,body]) => <div key={title}><dt>{title}</dt><dd>{body}</dd></div>)}
        {(language || synthesis) && <div><dt>{words.files}</dt><dd>{[language,synthesis].filter(Boolean).map(file => <code key={file}>{file}</code>)}</dd></div>}
      </dl></details>
    </section>;
  };
}
