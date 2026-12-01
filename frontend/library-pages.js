export const LIBRARY_PAGE_SIZE = 100;
function stamp(row) {
  return [
    row.params?._sioni_i,
    row.title,
    row.caption,
    row.status,
    row.finished_at,
    row.started_at,
    row.message,
    row.file,
    row.favorite,
    row.folder_id,
  ].join("\u0000");
}
export function pagingHooks(React, backend) {
  return function useSongPage(index, painted, selectedId, onError) {
    const store = React.useRef(new Map());
    const [revision, refresh] = React.useReducer((n) => n + 1, 0);
    const requested = React.useMemo(() => {
      const chosen = index.find((row) => row.id === selectedId);
      return chosen && !painted.some((row) => row.id === chosen.id)
        ? [chosen, ...painted]
        : painted;
    }, [painted, index, selectedId]);
    React.useEffect(() => {
      let current = true;
      const active = new Set(requested.map((row) => row.id));
      for (const id of store.current.keys())
        if (!active.has(id)) store.current.delete(id);
      const missing = requested.filter(
        (row) =>
          row.params?._sioni_i != null &&
          store.current.get(row.id)?.stamp !== stamp(row),
      );
      async function load() {
        for (let i = 0; i < missing.length && current; i += LIBRARY_PAGE_SIZE) {
          const chunk = missing.slice(i, i + LIBRARY_PAGE_SIZE);
          const expected = new Map(chunk.map((row) => [row.id, stamp(row)]));
          const full = await backend.songs({
            group: "@p" + JSON.stringify([...expected.keys()]),
          });
          if (!current) return;
          for (const row of full)
            if (expected.has(row.id))
              store.current.set(row.id, { row, stamp: expected.get(row.id) });
          refresh();
        }
      }
      load().catch((e) => {
        if (current) onError(String(e));
      });
      return () => {
        current = false;
      };
    }, [requested]);
    return React.useMemo(() => {
      const get = (row) => {
        const song=row&&((row.params?._sioni_i!=null&&store.current.get(row.id)?.row)||row);
        if(song?.status==="sioni-fitting")return {...song,status:"running"};
        if(song?.status==="sioni-queued"||song?.status==="sioni-running")return {...song,status:song.status.slice(6)};
        return song;
      };
      return { rows: painted.map(get), get };
    }, [painted, revision]);
  };
}
