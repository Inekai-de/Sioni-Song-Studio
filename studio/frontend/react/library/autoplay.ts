const key = "sioni-library-autoplay:v1";
export function autoplay() {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
export function setAutoplay(on: boolean) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {}
  window.dispatchEvent(new Event("sioni-autoplay"));
}
export function subscribeAutoplay(change: () => void) {
  window.addEventListener("sioni-autoplay", change);
  window.addEventListener("storage", change);
  return () => {
    window.removeEventListener("sioni-autoplay", change);
    window.removeEventListener("storage", change);
  };
}
