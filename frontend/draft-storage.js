/** Coalesce keystrokes while preserving the newest draft on navigation and window close. */
export function useDraftStorage(React, key, draft) {
  const pending = React.useRef(null);
  React.useEffect(() => {
    function flush() {
      if (pending.current !== flush) return;
      try { localStorage.setItem(key, JSON.stringify(draft)); } catch {}
      pending.current = null;
    }
    pending.current = flush;
    const timer = setTimeout(flush, 250);
    return () => clearTimeout(timer);
  }, [key, draft]);
  React.useEffect(() => {
    const flush = () => pending.current?.();
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [key]);
}
