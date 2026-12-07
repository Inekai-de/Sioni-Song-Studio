const paths = {
  arrange: "M3 4v16h18M6 7h7v3H6zM10 14h10v3H10z",
  production: 'M4 5h16M4 12h16M4 19h16M8 3v4m9 3v4m-7 3v4',
  create: 'M4 14v-4m4 8V6m4 13V4m4 13V8m4 6v-4',
  remix: 'M3 6h3c4 0 7 12 11 12h4m-3-3 3 3-3 3M3 18h3c2 0 3-2 4-4m4-5c1-2 2-3 4-3h3m-3-3 3 3-3 3',
  stems: 'M3 12h4m0 0c4 0 3-7 7-7h6M7 12h13M7 12c4 0 3 7 7 7h6',
  mix: 'M5 3v8m0 4v6m7-18v3m0 4v11m7-18v11m0 4v3M2 12h6m1-5h6m1 8h6',
  queue: 'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
  chevron: 'm9 5 7 7-7 7',
};
export function productionIcon(React, name) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
