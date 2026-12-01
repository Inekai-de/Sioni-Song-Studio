const key = "sioni-library-autoplay:v1",
  listeners = new Set();
let memory = false;
export function getAutoplay() {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return memory;
  }
}
export function setAutoplay(value) {
  memory = value;
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {}
  for (const notify of listeners) notify();
}
export function subscribeAutoplay(notify) {
  listeners.add(notify);
  const external = (e) => {
    if (e.key === key || e.key === null) notify();
  };
  window.addEventListener("storage", external);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", external);
  };
}
const tips = {
  de: "Die aktuelle Auswahl der Reihe nach abspielen",
  en: "Play the current selection in order",
  fr: "Lire la sélection dans l’ordre",
  es: "Reproducir la selección en orden",
  it: "Riproduci la selezione in ordine",
  pt: "Reproduzir a seleção por ordem",
};
export function autoplayTools(React) {
  function Autoplay({ locale }) {
    const enabled = React.useSyncExternalStore(subscribeAutoplay, getAutoplay);
    return (
      <button
        type="button"
        className="sek sioni-autoplay"
        role="switch"
        aria-label="Autoplay"
        aria-checked={enabled}
        title={tips[locale] || tips.en}
        onClick={() => setAutoplay(!enabled)}
      >
        <span aria-hidden="true" className="sioni-toggle" />
        <span>Autoplay</span>
      </button>
    );
  }
  return { Autoplay };
}
