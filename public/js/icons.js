// Cohesive Medieval-Fantasy Game SVG Icon Set (zero external CDN, instant render on all OS!)
const PL_ICONS = {
  key: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5" fill="rgba(242,204,96,0.2)"/><path d="m10.7 12.3 9.8-9.8"/><path d="m17 6 3 3"/><path d="m14.5 8.5 2.5 2.5"/></svg>`,
  map: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z" fill="rgba(88,166,255,0.16)"/><path d="M9 4v13.5M15 6.5V20"/></svg>`,
  book: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5Z" fill="rgba(242,204,96,0.14)"/><path d="M4 19.5V5.5M8.5 7.5h7M8.5 11.5h5"/></svg>`,
  help: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" fill="rgba(139,152,169,0.14)"/><path d="M9.4 9.2a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.1-2.6 4"/><circle cx="12" cy="17.2" r="0.6" fill="currentColor"/></svg>`,
  music: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3" fill="rgba(242,204,96,0.22)"/><circle cx="18" cy="16" r="3" fill="rgba(242,204,96,0.22)"/></svg>`,
  musicOff: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13" opacity="0.45"/><circle cx="6" cy="18" r="3" opacity="0.45"/><circle cx="18" cy="16" r="3" opacity="0.45"/><path d="M3 3l18 18" stroke="#ff7b72"/></svg>`,
  sound: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4Z" fill="rgba(86,211,100,0.2)"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.2 9.2 0 0 1 0 13"/></svg>`,
  soundOff: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4Z" opacity="0.45"/><path d="m16 9 5 6m0-6-5 6" stroke="#ff7b72"/></svg>`,
  gear: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2" fill="rgba(242,204,96,0.18)"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></svg>`,
  reload: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.3L21 8"/><path d="M21 3v5h-5"/></svg>`,
  fullscreen: `<svg class="pl-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`,
  coin: `<svg class="pl-ico pl-coin" width="14" height="14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="#f5b82e" stroke="#8a5a08" stroke-width="1.8"/><circle cx="12" cy="12" r="6.5" fill="#ffd95a" stroke="#c98810" stroke-width="1.2"/><text x="12" y="15.5" text-anchor="middle" font-size="10" font-weight="900" fill="#7c4d04">$</text></svg>`,
  tower: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V8h14v12Z" fill="rgba(88,166,255,0.18)"/><path d="M4 8V4h3v2h2V4h2v2h2V4h2v2h2V4h3v4Z"/><path d="M10 20v-5a2 2 0 0 1 4 0v5"/></svg>`,
  walker: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6m-3 3 4 4m-1 1 2-2"/></svg>`,
  sell: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M17 6.5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
  bomb: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="14" r="7" fill="rgba(248,81,73,0.3)"/><path d="m16 9 2.5-2.5"/><path d="M19 4l1.5-1.5M21 6.5h1.5M18.5 2V.8" stroke="#facc15"/></svg>`,
  bolt: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="#facc15" stroke="#92600a" stroke-width="1.5" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>`,
  star: `<svg class="pl-ico" width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2 2.9 6.3 6.9.8-5.1 4.7 1.3 6.8L12 17.3 6 20.6l1.3-6.8L2.2 9.1l6.9-.8Z"/></svg>`,
  plant: `<svg class="pl-ico" width="14" height="14" viewBox="0 0 24 24" fill="#56d364" stroke="#1b4d22" stroke-width="1.6" stroke-linejoin="round"><path d="M12 21c0-7 2-12 9-15-1 8-4 13-9 15Z"/><path d="M12 21C12 14 10 9 3 6c1 8 4 13 9 15Z" fill="#7ee787"/></svg>`,
  zombie: `<svg class="pl-ico" width="14" height="14" viewBox="0 0 24 24" fill="#d2a8ff" stroke="#4a2c70" stroke-width="1.6" stroke-linejoin="round"><circle cx="12" cy="11" r="7.5"/><rect x="8.5" y="16.5" width="7" height="4" rx="1.5"/><circle cx="9.2" cy="10.8" r="1.7" fill="#2d1747"/><circle cx="14.8" cy="10.8" r="1.7" fill="#2d1747"/></svg>`,
  human: `<svg class="pl-ico" width="14" height="14" viewBox="0 0 24 24" fill="#58a6ff" stroke="#163a6b" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2.5 20 6v6.5c0 4.6-3.3 7.9-8 9-4.7-1.1-8-4.4-8-9V6Z"/><path d="M12 6v11M8 10h8" stroke="#e6edf3" stroke-width="2" stroke-linecap="round"/></svg>`,
  robot: `<svg class="pl-ico" width="14" height="14" viewBox="0 0 24 24" fill="#7ce8ff" stroke="#104f63" stroke-width="1.6" stroke-linejoin="round"><rect x="4.5" y="7" width="15" height="12" rx="3"/><path d="M12 3v4" stroke="#7ce8ff" stroke-width="2"/><circle cx="9.5" cy="13" r="1.7" fill="#0d2a36"/><circle cx="14.5" cy="13" r="1.7" fill="#0d2a36"/></svg>`,
};

function plIcon(name) {
  return PL_ICONS[name] || '';
}

function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const key = el.getAttribute('data-icon');
    if (PL_ICONS[key]) {
      const label = el.getAttribute('data-label') || '';
      el.innerHTML = label ? `${PL_ICONS[key]}<span>${label}</span>` : PL_ICONS[key];
    }
  });
}

document.addEventListener('DOMContentLoaded', hydrateIcons);
