/**
 * Small inline stroke-SVG icon set for the admin dashboard — mirrors the rider app's
 * "no emoji in the UI" convention (web/js/icons.js), which the old admin page didn't follow
 * (raw emoji in the launchpad and buttons). Kept as simple geometric shapes rather than a
 * full icon-library replica.
 */
const PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  activity: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
  gauge: '<path d="M12 12l4-4"/><circle cx="12" cy="12" r="9"/><path d="M7 12a5 5 0 0110 0"/>',
  bars: '<path d="M4 20V10"/><path d="M12 20V4"/><path d="M20 20v-7"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15 14.2c2.5.5 4 2.2 4 5.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  branch: '<circle cx="6" cy="6" r="2.4"/><circle cx="6" cy="18" r="2.4"/><circle cx="18" cy="8" r="2.4"/><path d="M6 8.4V15.6"/><path d="M8.4 6H14a4 4 0 014 4v-1.6"/>',
  bus: '<rect x="3" y="6" width="18" height="11" rx="2.5"/><path d="M3 12h18"/><circle cx="7.5" cy="18.5" r="1.6"/><circle cx="16.5" cy="18.5" r="1.6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"/>',
  map: '<path d="M9 3L3 5.5V21l6-2.5 6 2.5 6-2.5V3l-6 2.5L9 3z"/><path d="M9 3v15.5"/><path d="M15 5.5V21"/>',
  pin: '<path d="M12 21s7-6.6 7-12a7 7 0 10-14 0c0 5.4 7 12 7 12z"/><circle cx="12" cy="9" r="2.4"/>',
  tag: '<path d="M12.6 3H5a2 2 0 00-2 2v7.6a2 2 0 00.6 1.4l9.4 9.4a2 2 0 002.8 0l6.2-6.2a2 2 0 000-2.8l-9.4-9.4z"/><circle cx="8" cy="8" r="1.5"/>',
  message: '<path d="M4 5h16v11H8l-4 4V5z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/>',
  flame: '<path d="M12 2s5 4.5 5 9.5A5 5 0 017 11.5C7 8.5 9 6.5 9 6.5s.3 2 1.5 2.7c-.3-3 1.5-5 1.5-7.2z"/><path d="M12 22a5 5 0 005-5c0-2-1-3.5-2-4.5-.3 1.5-1.3 2.3-1.3 2.3S13 12 12 11c-1 1-1.7 2.8-1.7 4.3S9 17 9 17a5 5 0 003 5z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-5-5"/>',
  bug: '<rect x="8" y="7" width="8" height="11" rx="4"/><path d="M12 7V4"/><path d="M8 11H4"/><path d="M8 15H4"/><path d="M16 11h4"/><path d="M16 15h4"/><path d="M9.5 4.5l1-1.5"/><path d="M14.5 4.5l-1-1.5"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3"/><path d="M13 15h4"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5V18.5C4 20 7.6 21 12 21s8-1 8-2.5V5.5"/><path d="M4 12c0 1.5 3.6 2.5 8 2.5s8-1 8-2.5"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  server: '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
  wifi: '<path d="M2 8.5a16 16 0 0120 0"/><path d="M5.5 12a11 11 0 0113 0"/><path d="M9 15.5a6 6 0 016 0"/><circle cx="12" cy="19" r="1"/>',
  refresh: '<path d="M20 11A8 8 0 006.5 6.5L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0013.5 4.5L20 15"/><path d="M20 20v-5h-5"/>',
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.5M12 19v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M2.5 12H5M19 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z"/>',
  command: '<path d="M8 8a2.5 2.5 0 10-2.5 2.5H8V8z"/><path d="M8 16a2.5 2.5 0 11-2.5-2.5H8V16z"/><path d="M16 8a2.5 2.5 0 112.5 2.5H16V8z"/><path d="M16 16a2.5 2.5 0 102.5-2.5H16V16z"/><rect x="8" y="8" width="8" height="8"/>',
  x: '<path d="M5 5l14 14"/><path d="M19 5L5 19"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  chevronDown: '<path d="M5 8l7 7 7-7"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="10"/><path d="M9 12l2 2 4-4"/>',
  alertTriangle: '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"/>',
  alertCircle: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
  externalLink: '<path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  sidebarCollapse: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M14 9l-3 3 3 3"/>',
  sidebarExpand: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M11 9l3 3-3 3"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  broom: '<path d="M19 3L9 13"/><path d="M6 21c-1.5 0-2.5-1-2.5-2.2 0-2 3-3.3 4-5.3.7-1.4.4-2.7 1.5-3.5a3 3 0 014 4c-.8 1.1-2.1.8-3.5 1.5-2 1-3.3 4-5.3 4z"/>',
  download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>',
  bell: '<path d="M6 10a6 6 0 1112 0c0 5 2 6 2 6H4s2-1 2-6z"/><path d="M10 20a2 2 0 004 0"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
};

export function iconSvg(name, size = 18) {
  const d = PATHS[name] || PATHS.grid;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}

export const ICON_NAMES = Object.keys(PATHS);
