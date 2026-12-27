const outlines = {
  install: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  feed: 'M3 6a9 9 0 0 0 0 12M21 6a9 9 0 0 1 0 12M6.5 8.5a5 5 0 0 0 0 7M17.5 8.5a5 5 0 0 1 0 7M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  score: 'M9 5h12M9 12h12M9 19h12M3 5l2-1v4M3 11h2l-2 3h2M3 18h2l-1 1 1 1H3',
  trophy: 'M8 3h8v7a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 3v5m-4 2h8',
  ask: 'M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9L10 3ZM19 13v6m-3-3h6M19 3v4m-2-2h4',
  rankings: 'M4 21V11h5v10m0-13h6v13m0-10h5v10M3 21h18M12 3v2m-1-1h2',
  chat: 'M21 11a8 8 0 0 1-8 8H6l-4 2 1.2-5A8 8 0 0 1 3 11a9 9 0 0 1 18 0ZM8 11h.1m3.9 0h.1m3.9 0h.1',
  history: 'M3 5v5h5M3.5 10a9 9 0 1 1 .4 6M12 7v5l3 2',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 20a2 2 0 0 0 4 0',
  signOut: 'M10 4H5v16h5m-1-8h13m-4-4 4 4-4 4',
  signIn: 'M14 4h5v16h-5M2 12h13m-4-4 4 4-4 4',
};

export function Icon({ name }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={outlines[name]} />
  </svg>;
}
