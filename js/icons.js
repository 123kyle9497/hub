// Line icons, drawn on a 24 grid with currentColor.
const P = {
  planner: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 9.8h17M8 3v4M16 3v4"/><path d="M8 13.4h4.5M8 16.8h8"/>',
  budget: '<rect x="3" y="6" width="18" height="12.5" rx="2.6"/><circle cx="12" cy="12.2" r="2.7"/><path d="M6.4 12.2h.01M17.6 12.2h.01"/>',
  workout: '<path d="M6.5 7v10M3.2 9.6v4.8M17.5 7v10M20.8 9.6v4.8M6.5 12h11"/>',
  worship: '<path d="M12 6.4C10.4 5 8 4.5 4 4.5v13.8c4 0 6.4.5 8 1.9 1.6-1.4 4-1.9 8-1.9V4.5c-4 0-6.4.5-8 1.9z"/><path d="M12 6.4v13.4"/>',
  journal: '<path d="M4.5 19.5 6 14.6 15.8 4.8a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L9.4 18z"/><path d="m14 6.6 3.4 3.4"/>',
  study: '<path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.7V16c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4.3M21.5 9.5V15"/>',
  mine: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20"/><path d="m3.6 6.3 1.2 1.2 2.1-2.3M3.6 11.8 4.8 13l2.1-2.3M3.6 17.3l1.2 1.2 2.1-2.3"/>',
  home: '<rect x="3.5" y="3.5" width="7.4" height="9" rx="2"/><rect x="13.1" y="3.5" width="7.4" height="5.4" rx="2"/><rect x="3.5" y="15.1" width="7.4" height="5.4" rx="2"/><rect x="13.1" y="11.5" width="7.4" height="9" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12.6 4.6 4.6L19 7.4"/>',
  play: '<path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.2-6.4a.8.8 0 0 0 0-1.4L9.2 4.9a.8.8 0 0 0-1.2.7z"/>',
  left: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>', right: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>', down: '<path d="m6 9.5 6 6 6-6"/>', up: '<path d="m6 14.5 6-6 6 6"/>',
  trend: '<path d="m3.5 17 6-6.2 4 3.8 7-7.6"/><path d="M14.8 7h5.7v5.6"/>',
  repeat: '<path d="M4.5 11V9.5a3 3 0 0 1 3-3h11M15.5 3.5l3 3-3 3M19.5 13v1.5a3 3 0 0 1-3 3h-11M8.5 20.5l-3-3 3-3"/>',
  flag: '<path d="M6 20.5V4.5M6 5h11.5l-2.4 4 2.4 4H6"/>', clock: '<circle cx="12" cy="12" r="8.3"/><path d="M12 7.4V12l3 2"/>', more: '<g fill="currentColor" stroke="none"><circle cx="5.4" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18.6" cy="12" r="1.8"/></g>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2h9.4L17.5 7M10.2 10.8v5M13.8 10.8v5"/>', copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.4"/><path d="M5.5 15.5h-1V6.9a2.4 2.4 0 0 1 2.4-2.4h8.6v1"/>',
  open: '<path d="M10 5.5H6.5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V14M14 4.5h5.5V10M19.2 4.8 11.5 12.5"/>', undo: '<path d="M8.5 4.8 4.5 8.8l4 4"/><path d="M4.5 8.8h9.7a5 5 0 0 1 0 10H8.5"/>',
  pin: '<path d="M12 21s6.8-6 6.8-11.2a6.8 6.8 0 0 0-13.6 0C5.2 15 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.4"/>', link: '<path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3.2-3.2a3.6 3.6 0 0 0-5.1-5.1l-1.1 1.1M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3.2 3.2a3.6 3.6 0 0 0 5.1 5.1l1.1-1.1"/>',
  sun: '<circle cx="12" cy="12" r="3.9"/><path d="M12 3.4v2M12 18.6v2M3.4 12h2M18.6 12h2M5.9 5.9l1.4 1.4M16.7 16.7l1.4 1.4M18.1 5.9l-1.4 1.4M7.3 16.7l-1.4 1.4"/>', under: '<path d="M5.5 4.5v7.7a3 3 0 0 0 3 3h10M14.6 11.2l4 4-4 4"/>', grip: '<path d="M5 9h14M5 15h14"/>',
  camera: '<path d="M4.6 7.8h2.7L9 5.2h6l1.7 2.6h2.7a1.6 1.6 0 0 1 1.6 1.6v7.9a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 17.3V9.4a1.6 1.6 0 0 1 1.6-1.6z"/><circle cx="12" cy="13" r="3.4"/>',
  fit: '<path d="M5 4.5h14M5 19.5h14M8 8h8v3.5H8zM8 14.5h5"/>', search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.6 15.6 4.2 4.2"/>', tag: '<path d="M4.5 9.5h15M4.5 14.5h15M10 4.5l-2 15M16 4.5l-2 15"/>', note: '<path d="M5 6.5h14M5 11h14M5 15.5h8.5"/>',
};
export const ic = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
