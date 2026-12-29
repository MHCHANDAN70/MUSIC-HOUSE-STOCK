/* Built-in icon library (original line drawings, no brand logos). */
'use strict';
const ICONS = (() => {
  const p = {
    speaker: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="15" r="4"/><circle cx="12" cy="6.5" r="1.5"/>',
    soundbar: '<rect x="2" y="9" width="20" height="7" rx="2"/><circle cx="7" cy="12.5" r="1.5"/><circle cx="17" cy="12.5" r="1.5"/><path d="M11 12.5h2"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="7" rx="2"/><rect x="16" y="14" width="5" height="7" rx="2"/>',
    earbuds: '<circle cx="7" cy="7" r="4"/><path d="M9 10v9"/><circle cx="17" cy="7" r="4"/><path d="M15 10v9"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
    horn: '<path d="M3 10v4h4l10 6V4L7 10z"/><path d="M20 9v6M7 14l1 6h3"/>',
    amplifier: '<rect x="2" y="7" width="20" height="11" rx="2"/><circle cx="7" cy="12.5" r="2"/><circle cx="13" cy="12.5" r="2"/><path d="M17 11h2M17 14h2M5 18v2M19 18v2"/>',
    mixer: '<path d="M5 3v18M12 3v18M19 3v18"/><path d="M3 15h4M10 7h4M17 12h4"/>',
    radio: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M6 8l11-5"/><circle cx="8.5" cy="14.5" r="3"/><path d="M14 12h4M14 16h4"/>',
    tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    remote: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="7" r="2"/><path d="M10 12h.1M14 12h.1M10 16h.1M14 16h.1"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    watch: '<rect x="6" y="6" width="12" height="12" rx="4"/><path d="M9 6l1-4h4l1 4M9 18l1 4h4l1-4M12 9v3h2"/>',
    camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13.5" r="3.5"/>',
    plug: '<path d="M9 2v5M15 2v5M6 7h12v3a6 6 0 0 1-12 0zM12 16v6"/>',
    battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 10v4M6 10v4M10 10v4"/>',
    bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z"/>',
    fan: '<circle cx="12" cy="12" r="2"/><path d="M12 10c-2-9 8-7 2 1M14 13c9 1 3 9-2 1M10 13c-5 8-11 0-1-2"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    disc: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>',
    star: '<path d="M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.5 5.8 21l1.4-7L2 9.3l7-.8z"/>',
    store: '<path d="M4 10v11h16V10M2 9l2-6h16l2 6H2zM9 21v-6h6v6"/>',
    /* navigation */
    home: '<path d="M3 11l9-8 9 8M5 10v11h14V10"/>',
    cart: '<path d="M2 3h3l3 12h11l2-9H6"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
    chart: '<path d="M4 21V11M12 21V3M20 21v-7"/>',
    backup: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'
  };
  const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[n] || p.store}</svg>`;
  const library = Object.keys(p).slice(0, Object.keys(p).indexOf('home'));
  return { svg, library };
})();
