/* ==========================================================================
   Axdio core — the engine shared by the mobile UI (web/mobile/mobile.js) and
   the desktop UI (web/desktop/desktop.js). Load this first; it exposes
   window.AX. A UI plugs in by filling AX.UI hooks (render, toast, dialogs…).

   1. Utilities & icons     5. User data
   2. Storage & settings    6. Offline downloads & effects
   3. Colours & covers      7. Player engine (two decks: gapless/crossfade)
   4. Library index         8. Lyrics, media session, Connect & boot
   ========================================================================== */
(() => {
'use strict';

/* Hooks a UI overrides. Defaults are no-ops so the engine never depends on a view. */
const UI = {
  track() {}, playState() {}, modes() {}, queue() {}, like() {}, progress() {}, sleep() {}, volume() {},
  lyrics() {}, lyricLine() {}, remote() {}, online() {}, appOffer() {}, book() {},
  dirty() {}, refresh() {},
  toast() {}, confirm: async () => true, pickPlaylist() {},
};

/* ======================================================================
   1. Utilities & icons
   ====================================================================== */
const byId = id => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const NON_ASCII = /[^\x00-\x7f]/;
// Lowercase without accents ("Beyoncé" -> "beyonce"). Plain ASCII skips the Unicode pass (most names, 100k+ per library load).
const norm = s => { s = String(s || ''); return NON_ASCII.test(s) ? s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() : s.toLowerCase(); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmt = s => { s = isFinite(s) && s > 0 ? s : 0; const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${x < 10 ? '0' : ''}${x}`; };
const nf = n => Number(n).toLocaleString();
const count = (n, one, many = one + 's') => `${nf(n)} ${n === 1 ? one : many}`;
const ic = (name, cls = '') => `<svg class="i${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const EQB = '<span class="eqb" aria-hidden="true"><i></i><i></i><i></i></span>';
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const uniq = arr => Array.from(new Set(arr));
const now = () => Date.now();
const setUse = (svg, name) => { const u = svg && svg.querySelector('use'); if (u) u.setAttribute('href', '#i-' + name); };
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
let userActed = false;
document.addEventListener('pointerdown', () => { userActed = true; }, { passive: true, capture: true });
const haptic = (ms = 8) => {
  const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : userActed;
  if (active && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* unsupported */ } }
};
// "Reduce motion" on the device: JS scrolling jumps instead of gliding, moving visuals hold still.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = () => (REDUCED.matches ? 'auto' : 'smooth');
// Keyboard focus stays inside an open dialog, sheet or menu (Tab and Shift+Tab wrap round) and goes back to
// what had it before when it closes. holdFocus(root) returns the function that lets go.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const TRAPS = [];
const focusables = root => [...root.querySelectorAll(FOCUSABLE)].filter(n => n.getClientRects().length && !n.closest('[hidden], [inert], [aria-hidden="true"]'));
const TOUCH_COARSE = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })();
const TEXT_INPUT_RE = /^(INPUT|TEXTAREA)$/;
function holdFocus(root, o = {}) {
  const t = { root, back: document.activeElement };
  TRAPS.push(t); root._held = true;
  if (!root.hasAttribute('tabindex')) root.tabIndex = -1;
  if (o.focus !== false && !root.contains(document.activeElement)) (focusables(root)[0] || root).focus({ preventScroll: true });
  return () => {
    const i = TRAPS.indexOf(t); if (i < 0) return;
    TRAPS.splice(i, 1);
    const a = document.activeElement;
    if (t.back && t.back.isConnected && t.back !== document.body && !t.back.closest('[hidden], [inert], [aria-hidden="true"]')
        && (!a || a === document.body || root.contains(a))) {
      // On touch/iOS devices, restoring focus to a text input when closing a sheet/overlay pops the keyboard back up
      // and can re-trigger body.kb / viewport scroll right as the app navigates away from Search.
      if ((IOS || TOUCH_COARSE) && (TEXT_INPUT_RE.test(t.back.tagName) || t.back.isContentEditable)) return;
      t.back.focus({ preventScroll: true });
    }
  };
}
// Full-screen pages from the feature files (Rewind, Stats, Discover, Daily, Charts, Achievements…) are dialogs
// added straight to the page: they get the same treatment when they appear and let go when they're removed.
const DLG = '[role="dialog"], [role="alertdialog"]';
function watchDialogs(host) {
  if (!host) return;
  new MutationObserver(list => {
    for (const m of list) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        const d = n.matches(DLG) ? n : n.querySelector(DLG);
        if (!d || d._held || d.getAttribute('aria-hidden') === 'true') continue;
        if (!d.hasAttribute('aria-modal')) d.setAttribute('aria-modal', 'true');
        n._letGo = holdFocus(d, { focus: false });   // the dialog itself takes focus: no keyboard popping up on phones
        if (!d.contains(document.activeElement)) d.focus({ preventScroll: true });
      }
      for (const n of m.removedNodes) if (n._letGo) { n._letGo(); n._letGo = null; }
    }
  }).observe(host, { childList: true });
}
document.addEventListener('DOMContentLoaded', () => { watchDialogs(document.body); watchDialogs(byId('layers')); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = TRAPS[TRAPS.length - 1];
  if (!t || !t.root.isConnected) return;
  const list = focusables(t.root), i = list.indexOf(document.activeElement);
  if (!list.length) { e.preventDefault(); t.root.focus(); return; }
  if (e.shiftKey ? i <= 0 : i < 0 || i === list.length - 1) { e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0].focus(); }
}, true);
function hashStr(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) {
  let a = typeof seed === 'number' ? seed : hashStr(String(seed));
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffled(arr, rand = Math.random) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
const pick = (arr, rand = Math.random) => arr[Math.floor(rand() * arr.length)];
const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const weekKey = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toDateString(); };
const monthYear = ts => ts ? new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '';
// A release date tag ("2021", "2021-09" or "2021-09-03"): its year, or the whole date written out.
const relYear = d => String(d || '').slice(0, 4);
const relDate = d => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : relYear(d);
};
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// One sprite for both UIs (24px Material-style glyphs). Injected once so every <use href="#i-…"> resolves.
const ICONS = {
  stats: '<path d="M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z"/>',
  folder: '<path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>',
  genre: '<path d="M12 2l-5.5 9h11z"/><circle cx="17.5" cy="17.5" r="4.5"/><path d="M3 13.5h8v8H3z"/>',
  calendar: '<path d="M9 11H7v2h2v-2zm4 0h-2v2h2v-2zm4 0h-2v2h2v-2zm2-7h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11z"/>',
  spark: '<path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z"/>',
  image: '<path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/>',
  attach: '<path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5a2.5 2.5 0 0 1 5 0v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5a2.5 2.5 0 0 0 5 0V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z"/>',
  file: '<path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>',
  timer: '<path d="M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42C16.07 4.74 14.12 4 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9 9-4.03 9-9c0-2.12-.74-4.07-1.97-5.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/>',
  'chevron-right': '<path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>',
  trophy: '<path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/>',
  flame: '<path d="M12 12.9l-2.13 2.09c-.56.56-.87 1.29-.87 2.07C9 18.68 10.35 20 12 20s3-1.32 3-2.94c0-.78-.31-1.52-.87-2.07L12 12.9zM16 6l-.44.55C14.38 8.02 12 7.19 12 5.3V2S4 6 4 13c0 2.92 1.56 5.47 3.89 6.86-.56-.79-.89-1.76-.89-2.8 0-1.32.52-2.56 1.47-3.5L12 10.1l3.53 3.47c.95.93 1.47 2.17 1.47 3.5 0 1.02-.31 1.96-.85 2.75 1.89-1.15 3.29-3.06 3.71-5.3.66-3.55-1.07-6.9-3.86-8.52z"/>',
  compass: '<path d="M12 10.9c-.61 0-1.1.49-1.1 1.1s.49 1.1 1.1 1.1c.61 0 1.1-.49 1.1-1.1s-.49-1.1-1.1-1.1zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm2.19 12.19L6 18l3.81-8.19L18 6l-3.81 8.19z"/>',
  chart: '<path d="M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z"/>',
  karaoke: '<path d="M9.22 7H4.78C4.3 6.47 4 5.77 4 5c0-1.66 1.34-3 3-3s3 1.34 3 3c0 .77-.3 1.47-.78 2zM16.5 2c-1.93 0-3.5 1.57-3.5 3.5V18c0 1.1-.9 2-2 2s-2-.9-2-2v-5.5h1.5L10 8H5l.5 4.5H7V18c0 2.21 1.79 4 4 4s4-1.79 4-4V5.5c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5V17h2V5.5C20 3.57 18.43 2 16.5 2z"/>',
  party: '<path d="M12 3a9 9 0 0 0-9 9v7a3 3 0 0 0 3 3h3v-8H5v-2a7 7 0 0 1 14 0v2h-4v8h3a3 3 0 0 0 3-3v-7a9 9 0 0 0-9-9z"/>',
  home: '<path d="M12 5.69l5 4.5V18h-2v-6H9v6H7v-7.81l5-4.5M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z"/>',
  'home-f': '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>',
  search: '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>',
  'search-f': '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" stroke="currentColor" stroke-width=".9"/>',
  lib: '<path d="M20 4v12H8V4h12m0-2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7.5 13a2.5 2.5 0 0 0 2.5-2.5V7h3V5h-4v5.51c-.42-.32-.93-.51-1.5-.51a2.5 2.5 0 0 0 0 5zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6z"/>',
  'lib-f': '<path d="M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 5h-3v5.5a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1 2.5-2.5c.57 0 1.08.19 1.5.51V5h4v2zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6z"/>',
  play: '<path d="M7.5 5.2v13.6L18.8 12z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/>',
  next: '<path d="M5.5 5.8v12.4l9.3-6.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><rect x="16.8" y="5" width="2.2" height="14" rx="1.1"/>',
  prev: '<path d="M18.5 5.8v12.4L9.2 12z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><rect x="5" y="5" width="2.2" height="14" rx="1.1"/>',
  shuffle: '<path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>',
  repeat: '<path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>',
  heart: '<path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/>',
  'heart-f': '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>',
  add: '<path d="M13 7h-2v4H7v2h4v4h2v-4h4v-2h-4V7zm-1-5C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/>',
  'check-c': '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>',
  dl: '<path d="M12 4c4.41 0 8 3.59 8 8s-3.59 8-8 8-8-3.59-8-8 3.59-8 8-8m0-2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 10V8h-2v4H8l4 4 4-4h-3z"/>',
  'dl-f': '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14l-4-4h3V8h2v4h3l-4 4z"/>',
  'arrow-dn': '<path d="M11 5h2v9.2l3.3-3.3 1.4 1.4L12 18l-5.7-5.7 1.4-1.4 3.3 3.3z"/>',
  'more-v': '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>',
  'more-h': '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>',
  down: '<path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/>',
  up: '<path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/>',
  back: '<path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>',
  fwd: '<path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>',
  close: '<path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>',
  queue: '<path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/>',
  devices: '<path d="M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z"/>',
  'add-sq': '<path d="M18 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3zm1 15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v12zM13 7h-2v4H7v2h4v4h2v-4h4v-2h-4z"/>',
  share: '<path d="M16 5l-1.42 1.42-1.59-1.59V16h-1.98V4.83L9.42 6.42 8 5l4-4 4 4zm4 5v11c0 1.1-.9 2-2 2H6c-1.11 0-2-.9-2-2V10c0-1.11.89-2 2-2h3v2H6v11h12V10h-3V8h3c1.1 0 2 .89 2 2z"/>',
  podcast: '<path d="M14 12c0 .74-.4 1.38-1 1.72V22h-2v-8.28c-.6-.35-1-.98-1-1.72 0-1.1.9-2 2-2s2 .9 2 2zm-2-6c-3.31 0-6 2.69-6 6 0 1.74.75 3.31 1.94 4.4l1.42-1.42C8.53 14.25 8 13.19 8 12c0-2.21 1.79-4 4-4s4 1.79 4 4c0 1.19-.53 2.25-1.36 2.98l1.42 1.42C17.25 15.31 18 13.74 18 12c0-3.31-2.69-6-6-6zm0-4C6.48 2 2 6.48 2 12c0 2.85 1.2 5.41 3.11 7.24l1.42-1.42C4.98 16.36 4 14.29 4 12c0-4.41 3.59-8 8-8s8 3.59 8 8c0 2.29-.98 4.36-2.53 5.82l1.42 1.42C20.8 17.41 22 14.85 22 12c0-5.52-4.48-10-10-10z"/>',
  mic: '<path d="M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z"/>',
  moon: '<path d="M12.34 2.02C6.59 1.82 2 6.42 2 12c0 5.52 4.48 10 10 10 3.71 0 6.93-2.02 8.66-5.02-7.51-.25-12.09-8.43-8.32-14.96z"/>',
  person: '<path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>',
  'person-add': '<path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>',
  album: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 7.5 12 7.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5zm0-5.5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z"/>',
  'pl-add': '<path d="M14 10H2v2h12v-2zm0-4H2v2h12V6zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zM2 16h8v-2H2v2z"/>',
  radio: '<path d="M7.76 16.24C6.67 15.16 6 13.66 6 12s.67-3.16 1.76-4.24l1.42 1.42C8.45 9.9 8 10.9 8 12c0 1.1.45 2.1 1.17 2.83l-1.41 1.41zm8.48 0C17.33 15.16 18 13.66 18 12s-.67-3.16-1.76-4.24l-1.42 1.42C15.55 9.9 16 10.9 16 12c0 1.1-.45 2.1-1.17 2.83l1.41 1.41zM12 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm8 2c0 2.21-.9 4.21-2.35 5.65l1.42 1.42C20.88 17.26 22 14.76 22 12s-1.12-5.26-2.93-7.07l-1.42 1.42A7.94 7.94 0 0 1 20 12zM6.35 6.35L4.93 4.93C3.12 6.74 2 9.24 2 12s1.12 5.26 2.93 7.07l1.42-1.42C4.9 16.21 4 14.21 4 12s.9-4.21 2.35-5.65z"/>',
  gear: '<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.485.485 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>',
  history: '<path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/>',
  edit: '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>',
  trash: '<path d="M16 9v10H8V9h8m-1.5-6h-5l-1 1H5v2h14V4h-3.5l-1-1zM18 7H6v12c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7z"/>',
  drag: '<path d="M20 9H4v2h16V9zM4 15h16v-2H4v2z"/>',
  sort: '<path d="M16 17.01V10h-2v7.01h-3L15 21l4-3.99h-3zM9 3L5 6.99h3V14h2V6.99h3L9 3z"/>',
  grid: '<path d="M3 3v8h8V3H3zm6 6H5V5h4v4zm-6 4v8h8v-8H3zm6 6H5v-4h4v4zm4-16v8h8V3h-8zm6 6h-4V5h4v4zm-6 4v8h8v-8h-8zm6 6h-4v-4h4v4z"/>',
  list: '<path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/>',
  compact: '<path d="M3 15h18v-2H3v2zm0 4h18v-2H3v2zm0-8h18V9H3v2zm0-6v2h18V5H3z"/>',
  check: '<path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>',
  tune: '<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/>',
  pin: '<path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/>',
  bookmark: '<path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/>',
  note: '<path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>',
  logo: '<path d="M4.964 18A0.197 0.197 0 0 1 4.791 17.709L10.791 6.694A1.336 1.336 0 0 1 13.134 6.694L14.494 9.183L13.369 11.245L11.965 8.686L7.097 17.634A0.703 0.703 0 0 1 6.478 18ZM10.819 18A0.197 0.197 0 0 1 10.645 17.709L16.861 6.366A0.703 0.703 0 0 1 17.48 6L18.994 6A0.197 0.197 0 0 1 19.167 6.291L16.041 12.019L19.148 17.709A0.197 0.197 0 0 1 18.975 18L17.447 18A0.703 0.703 0 0 1 16.828 17.634L14.895 14.062L12.942 17.634A0.703 0.703 0 0 1 12.323 18Z"/>',
  discord: '<path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.86-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.05 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .09-.03c.46-.63.87-1.3 1.22-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.12l.37-.3a.07.07 0 0 1 .08-.01c3.93 1.8 8.18 1.8 12.06 0a.07.07 0 0 1 .08.01l.37.3a.08.08 0 0 1 0 .12 12.3 12.3 0 0 1-1.88.9.08.08 0 0 0-.04.1c.36.7.78 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .04-.05c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/>',
  chat: '<path d="M12 3C6.5 3 2 6.9 2 11.7c0 2.6 1.3 4.9 3.4 6.5L4.6 22l4.3-2.2c1 .3 2 .4 3.1.4 5.5 0 10-3.9 10-8.6S17.5 3 12 3zm0 15.2c-1 0-2-.1-2.9-.4l-.6-.2-2 1 .4-1.8-.6-.4C4.6 15.1 3.9 13.5 3.9 11.7 3.9 7.9 7.5 5 12 5s8.1 2.9 8.1 6.7-3.6 6.5-8.1 6.5z"/>',
  'chat-f': '<path d="M12 3C6.5 3 2 6.9 2 11.7c0 2.6 1.3 4.9 3.4 6.5L4.6 22l4.3-2.2c1 .3 2 .4 3.1.4 5.5 0 10-3.9 10-8.6S17.5 3 12 3z"/>',
  people: '<path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>',
  send: '<path d="M3.4 20.4l17.45-7.48a1 1 0 0 0 0-1.84L3.4 3.6a.99.99 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z"/>',
  lock: '<path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm3 11c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/>',
  key: '<path d="M12.65 10A5.99 5.99 0 0 0 7 6c-3.31 0-6 2.69-6 6s2.69 6 6 6a5.99 5.99 0 0 0 5.65-4H17v4h4v-4h2v-4H12.65zM7 14c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/>',
  shield: '<path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/>',
  smile: '<path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/>',
  reply: '<path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/>',
  block: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.902 7.902 0 0 1 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.902 7.902 0 0 1 20 12c0 4.42-3.58 8-8 8z"/>',
  group: '<path d="M12 12.75c1.63 0 3.07.39 4.24.9 1.08.48 1.76 1.56 1.76 2.73V18H6v-1.61c0-1.18.68-2.26 1.76-2.73 1.17-.52 2.61-.91 4.24-.91zM4 13c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm1.13 1.1c-.37-.06-.74-.1-1.13-.1-.99 0-1.93.21-2.78.58A2.01 2.01 0 0 0 0 16.43V18h4.5v-1.61c0-.83.23-1.61.63-2.29zM20 13c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm4 3.43c0-.81-.48-1.53-1.22-1.85A6.95 6.95 0 0 0 20 14c-.39 0-.76.04-1.13.1.4.68.63 1.46.63 2.29V18H24v-1.57zM12 6c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3z"/>',
  plus: '<path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>',
  'minus-c': '<path d="M7 11v2h10v-2H7zm5-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/>',
  volume: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>',
  'vol-1': '<path d="M7 9v6h4l5 5V4l-5 5H7z"/>',
  'vol-2': '<path d="M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>',
  'vol-0': '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>',
  'cloud-off': '<path d="M19.35 10.04A7.49 7.49 0 0 0 12 4c-1.48 0-2.85.43-4.01 1.17l1.46 1.46A5.497 5.497 0 0 1 17.5 11v.5H19c1.66 0 3 1.34 3 3 0 1.13-.64 2.11-1.56 2.62l1.45 1.45C23.16 17.16 24 15.68 24 14c0-2.64-2.05-4.78-4.65-4.96zM3 5.27l2.75 2.74C2.56 8.15 0 10.77 0 14c0 3.31 2.69 6 6 6h11.73l2 2L21 20.73 4.27 4 3 5.27zM7.73 10l8 8H6c-2.21 0-4-1.79-4-4s1.79-4 4-4h1.73z"/>',
  phone: '<path d="M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z"/>',
  pc: '<path d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z"/>',
  new: '<path d="M23 12l-2.44-2.78.34-3.68-3.61-.82-1.89-3.18L12 3 8.6 1.54 6.71 4.72l-3.61.81.34 3.68L1 12l2.44 2.78-.34 3.69 3.61.82 1.89 3.18L12 21l3.4 1.46 1.89-3.18 3.61-.82-.34-3.68L23 12zm-10 5h-2v-2h2v2zm0-4h-2V7h2v6z"/>',
  spark: '<path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z"/>',
  full: '<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>',
  'full-exit': '<path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/>',
  pip: '<path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/>',
  npv: '<path d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16h-6V5h6v14zM13 5v14H3V5h10zm-8.5 11.5h7l-2.25-3-1.75 2.26-1.25-1.51z"/>',
  expand: '<path d="M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z"/>',
  keyboard: '<path d="M20 5H4c-1.1 0-1.99.9-1.99 2L2 17c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm-1 2H5v-2h2v2zm0-3H5V8h2v2zm9 7H8v-2h8v2zm0-4h-2v-2h2v2zm0-3h-2V8h2v2zm3 3h-2v-2h2v2zm0-3h-2V8h2v2z"/>',
  external: '<path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>',
  copy: '<path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/>',
  logout: '<path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>',
  collapse: '<path d="M3 5v14h2V5H3zm10.59 1.41L12.17 5 5.17 12l7 7 1.42-1.41L9 13h12v-2H9l4.59-4.59z"/>',
  book: '<path d="M21 5c-1.11-.35-2.33-.5-3.5-.5-1.95 0-4.05.4-5.5 1.5-1.45-1.1-3.55-1.5-5.5-1.5S2.45 4.9 1 6v14.65c0 .25.25.5.5.5.1 0 .15-.05.25-.05C3.1 20.45 5.05 20 6.5 20c1.95 0 4.05.4 5.5 1.5 1.35-.85 3.8-1.5 5.5-1.5 1.65 0 3.35.3 4.75 1.05.1.05.15.05.25.05.25 0 .5-.25.5-.5V6c-.6-.45-1.25-.75-2-1zm0 13.5c-1.1-.35-2.3-.5-3.5-.5-1.7 0-4.15.65-5.5 1.5V8c1.35-.85 3.8-1.5 5.5-1.5 1.2 0 2.4.15 3.5.5v11.5z"/>',
  back15: '<path d="M12 5.6a7.6 7.6 0 1 1-7.6 7.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M12.4 2.2v6.8L8 5.6z"/><text x="12.2" y="16.3" font-size="8.6" font-weight="800" letter-spacing="-.4" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif">15</text>',
  fwd30: '<path d="M12 5.6a7.6 7.6 0 1 0 7.6 7.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M11.6 2.2v6.8L16 5.6z"/><text x="11.8" y="16.3" font-size="8.6" font-weight="800" letter-spacing="-.4" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif">30</text>',
  blank: '',
  star: '<path d="M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z"/>',
  'star-f': '<path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>',
};
(function injectIcons() {
  if (byId('ax-icons')) return;
  const svg = `<svg id="ax-icons" width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('')}</svg>`;
  (document.body || document.documentElement).insertAdjacentHTML('afterbegin', svg);
})();

/* ======================================================================
   2. Storage & settings
   ====================================================================== */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota or private mode */ } },
  raw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  setRaw(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
};
// Keys shared with the old desktop player keep their original names.
const K = {
  settings: 'axdio_m_settings', local: 'axdio_m_local', userCache: 'axdio_m_user', playback: 'axdio_m_playback',
  recents: 'axdio_m_recents', searches: 'axdio_m_searches', dlQueue: 'axdio_m_dlqueue',
  accent: 'spotdl_mobile_accent', playlists: 'spotdl_playlists', device: 'spotdl_device_id', token: 'auth_token',
  collab: 'axdio_collab', smart: 'axdio_smart', social: 'axdio_social', chats: 'axdio_chats',
  profiles: 'axdio_profiles', activeProfile: 'axdio_active_profile',
};
const S = Object.assign({
  autoplay: true, smartShuffle: true, dynColor: true, boost: 1, eqOn: false, eqPreset: 'flat', eq: [0, 0, 0, 0, 0, 0], normalize: false,
  libView: 'list', libSort: 'recent', deviceName: '', shuffle: false, repeat: 0,
  volume: 1, muted: false, crossfade: 0, gapless: true, quality: 'original', cellQuality: '', smart: true, matchVol: false, wave: true, bookSpeed: 1,
}, LS.get(K.settings, {}));
const FRESH_DEVICE = LS.raw(K.settings) == null;
const saveS = () => LS.set(K.settings, S);
const saveSSoon = debounce(saveS, 400);
const AUDIO_CACHE = 'spotdl-audio-v1';   // shared with the desktop player's offline downloads
const META_CACHE = 'axdio-meta-v1';
const LIB_URL = '/api/library/cache';
const streamUrl = rel => '/api/stream_path?path=' + encodeURIComponent(rel);   // the original file (also the offline cache key)
// Streaming quality: lossless, or a smaller MP3 made by the server ("data saver"). Phones can use a
// separate choice on mobile data where the browser reports the connection type.
const QUALITIES = { original: 'Lossless', high: 'High · 320 kbps', normal: 'Normal · 192 kbps', low: 'Data saver · 128 kbps' };
const onCellular = () => { const c = navigator.connection; return !!(c && (c.type === 'cellular' || c.saveData)); };
function streamQuality() {
  if (!(SITE.features && SITE.features.transcoding)) return 'original';
  const q = onCellular() && S.cellQuality ? S.cellQuality : S.quality;
  return QUALITIES[q] ? q : 'original';
}
const playUrl = rel => { const q = streamQuality(); return streamUrl(rel) + (q !== 'original' ? '&q=' + q : ''); };
function setQuality(q, cellular) { if (cellular) S.cellQuality = q; else S.quality = q; saveS(); UI.dirty(['settings'], true); }
const SITE = {};
// Axdio for Windows (windows/): the app gives the player its mini player, Discord status and a few other things.
const DESKTOP = window.axdioApp || null;
const WINDOWS_APP_URL = 'https://github.com/xo907/axdio/releases/tag/windows-latest';
// Get the app, the way Spotify offers its own: in a browser, the Windows app (on Windows), the Android app (on Android),
// the player on the Home Screen (iPhone), or the browser's own "install" (elsewhere, where it offers one). The server
// knows the newest Windows and Android releases (/api/apps) and sends /download/<app> straight to the file.
const PWA = { ev: null };
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.ev = e; if (UI.appOffer) UI.appOffer(); });
window.addEventListener('appinstalled', () => { PWA.ev = null; if (UI.appOffer) UI.appOffer(); });
const STANDALONE = (() => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } })();
// iPhone and iPad styles (web/*/…css `.ios`, `.standalone`): 16 px text fields so Safari doesn't zoom, and full-screen standalone layout.
if (IOS) document.documentElement.classList.add('ios');
if (STANDALONE) document.documentElement.classList.add('standalone');
// Safari's own back gesture starts at the left edge of the screen (not in the Home Screen app, which has none).
const IOS_EDGE = x => IOS && !STANDALONE && x < 24;
// Safari clears what a site keeps (downloads too) when it hasn't been opened for about a week; the Home Screen app keeps it.
const IOS_DL_NOTE = IOS && !STANDALONE ? 'In Safari, an iPhone or iPad can clear downloads when Axdio hasn\'t been opened for a week. Add Axdio to your Home Screen to keep them.' : '';
const APPS = { info: null };
function appOffer() {
  if (DESKTOP || STANDALONE) return null;
  const ua = navigator.userAgent, a = APPS.info || {};
  if (/Android/.test(ua)) return a.android ? { kind: 'android', name: 'Axdio for Android', url: a.android.url, version: a.android.version } : null;
  if (IOS) return { kind: 'ios', name: 'Axdio on your Home Screen' };
  if (/Windows NT/.test(ua) && a.windows) return { kind: 'windows', name: 'Axdio for Windows', url: a.windows.url, version: a.windows.version };
  if (PWA.ev) return { kind: 'pwa', name: 'Axdio as an app' };
  return null;
}
// Adding the player to the Home Screen on an iPhone or iPad: Safari has no install button to call, so the player shows
// how (the views put this in a sheet or dialog, once by themselves and whenever asked). Other iOS browsers can do it
// too since iOS 16.4, from their own Share button; browsers inside other apps can't, so they're sent to Safari first.
const IOS_GUIDE = 'axdio_ios_guide';
function iosBrowser() {
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|Snapchat|LinkedInApp|Line\/|GSA\/|Twitter|TikTok|musical_ly/.test(ua)) return 'inapp';
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua)) return 'other';
  return 'safari';
}
function iosGuideHtml() {
  const name = esc(SITE.site_title || 'Axdio'), b = iosBrowser(), ipad = /iPad/.test(navigator.userAgent) || !/iPhone|iPod/.test(navigator.userAgent);
  const step = (n, icon, t, sub) => `<li class="ig-step"><span class="ig-n">${n}</span><div class="ig-t"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</div>${icon ? `<span class="ig-ic">${ic(icon)}</span>` : ''}</li>`;
  const steps = [
    step(1, 'share', 'Tap Share', b === 'other' ? 'In this browser it is next to the address bar or in its menu.'
      : ipad ? 'At the top of Safari, next to the address bar. If you don\'t see it, tap ··· first.'
      : 'In Safari\'s toolbar at the bottom of the screen. If you don\'t see it, tap ··· first.'),
    step(2, 'add-sq', 'Choose Add to Home Screen', 'Scroll down the list. If it isn\'t there, tap View More or Edit Actions.'),
    step(3, '', 'Tap Add', 'If you see Open as Web App, leave it on.'),
    step(4, '', `Open ${name} from your Home Screen`, 'If it asks you to sign in again, that\'s normal: the Home Screen app keeps its own sign-in.'),
  ];
  return `<div class="ios-guide"><p class="ig-why">Full screen without the browser's bars, with its own icon, and it opens straight to your music.</p>`
    + (b === 'inapp' ? `<p class="ig-note">You're in a browser inside another app, which can't do this. Open this page in Safari first (from the ··· or share menu, Open in Safari), then:</p>` : '')
    + `<ol class="ig-steps">${steps.join('')}</ol></div>`;
}
// Shown once by itself, on a device that can add the player; iosGuideSeen() when it has been.
const iosGuideDue = () => { const o = appOffer(); return !!o && o.kind === 'ios' && !LS.raw(IOS_GUIDE); };
const iosGuideSeen = () => LS.setRaw(IOS_GUIDE, String(Date.now()));
// iOS shows a launch screen while a Home Screen app opens: white, unless the page names a picture for it, and the
// picture must match the screen exactly. So it's drawn here for this device (both ways round) and handed over before
// Safari adds the player to the Home Screen.
function iosLaunchImages() {
  if (!IOS || STANDALONE || document.querySelector('link[rel="apple-touch-startup-image"]')) return;
  if (!window.AXOpening || !AXOpening.picture) return;
  // The opening picture at night, so launching from the Home Screen goes from the one into the other.
  const d = Math.min(3, window.devicePixelRatio || 1), w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height);
  [[w, h, 'portrait'], [h, w, 'landscape']].forEach(([cw, ch, o]) => {
    const im = new Image(), W = Math.round(cw * d), H = Math.round(ch * d);
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        c.getContext('2d').drawImage(im, 0, 0, W, H);
        const link = document.createElement('link');
        link.rel = 'apple-touch-startup-image'; link.media = `(orientation: ${o})`; link.href = c.toDataURL('image/png');
        document.head.appendChild(link);
      } catch (e) { /* no launch picture: iOS shows a plain screen */ }
    };
    im.src = 'data:image/svg+xml,' + encodeURIComponent(AXOpening.picture(W, H, 'night', true));
  });
}
async function loadApps() {
  try { APPS.info = await api('/api/apps'); } catch (e) { APPS.info = {}; }
  if (UI.appOffer) UI.appOffer();
}
// Returns what it did: 'download', 'prompt', or 'ios' (the view shows how to add it to the Home Screen).
async function installApp() {
  const o = appOffer(); if (!o) return '';
  if (o.kind === 'ios') return 'ios';
  if (o.kind === 'pwa') {
    const ev = PWA.ev; PWA.ev = null;
    try { ev.prompt(); await ev.userChoice; } catch (e) { /* closed */ }
    if (UI.appOffer) UI.appOffer();
    return 'prompt';
  }
  location.href = o.url;
  UI.toast(`Downloading ${o.name}. Open it when it's done to install it.`);
  return 'download';
}

/* ======================================================================
   3. Colours & covers
   ====================================================================== */
const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#282828"/><path fill="#5e5e5e" d="M12.5 6v7.6a2.6 2.6 0 1 0 1.3 2.2V8.6h2.7V6z"/></svg>');
// A cover's address. `size` asks for a small copy (96, 192 or 384 pixels) for rows and cards; without it, the full art.
// The server's own placeholder (DEFAULT_SVG_NOTE in server.py), for songs it has no art for.
const NOART = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" fill="#242424"/><path fill="#535353" transform="translate(-9 -1.5) scale(7.5)" d="M12.5 6v7.6a2.6 2.6 0 1 0 1.3 2.2V8.6h2.7V6z"/></svg>');
// A cover drawn for an album without art: its own colours and shapes from its name, the same everywhere and on every
// visit, so albums tell apart at a glance and pages get a tint. Small (well under 1 KB), made once per album.
const madeCovers = new Map();
function madeCover(key) {
  let c = madeCovers.get(key);
  if (c) return c;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const r = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const hue = r() * 360 | 0, h2 = (hue + 25 + r() * 50) % 360 | 0, h3 = (hue + 160 + r() * 60) % 360 | 0;
  const hs = (x, s, l, a = 1) => `hsl(${x} ${s}% ${l}%${a < 1 ? ' / ' + a : ''})`;
  const n = v => Math.round(v);
  let art = '';
  const kind = r() * 4 | 0;
  if (kind === 0) {                       // rings, like a record seen from above, off to one side
    const x = n(40 + r() * 100), y = n(40 + r() * 100);
    for (let i = 6; i > 0; i--) art += `<circle cx="${x}" cy="${y}" r="${i * 22}" fill="none" stroke="${hs(i % 2 ? h2 : h3, 80, 70, .1 + i * .02)}" stroke-width="${n(5 + r() * 8)}"/>`;
    art += `<circle cx="${x}" cy="${y}" r="9" fill="${hs(h3, 85, 72, .8)}"/>`;
  } else if (kind === 1) {                // soft overlapping suns
    for (let i = 0; i < 3; i++) art += `<circle cx="${n(20 + r() * 140)}" cy="${n(20 + r() * 140)}" r="${n(36 + r() * 46)}" fill="${hs(i ? h2 : h3, 85, 62, .35 + r() * .25)}"/>`;
  } else if (kind === 2) {                // waves
    for (let i = 0; i < 5; i++) {
      const y = n(40 + i * 26 + r() * 10), a = n(10 + r() * 18);
      art += `<path d="M-10 ${y}q25 ${-a} 50 0t50 0t50 0t50 0" fill="none" stroke="${hs(i % 2 ? h2 : h3, 85, 68, .22 + i * .08)}" stroke-width="${n(6 + r() * 6)}" stroke-linecap="round"/>`;
    }
  } else {                                // a stack of bars, like a level meter
    const w = 180 / 9;
    for (let i = 0; i < 9; i++) { const t = n(30 + r() * 120); art += `<rect x="${n(i * w + 3)}" y="${180 - t}" width="${n(w - 6)}" height="${t}" rx="4" fill="${hs(i % 3 ? h2 : h3, 80, 66, .25 + r() * .35)}"/>`; }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hs(hue, 55, 38)}"/><stop offset="1" stop-color="${hs(h2, 60, 16)}"/></linearGradient></defs><rect width="180" height="180" fill="url(#g)"/>${art}</svg>`;
  c = 'data:image/svg+xml,' + encodeURIComponent(svg);
  if (madeCovers.size > 3000) madeCovers.clear();
  madeCovers.set(key, c);
  return c;
}
const coverUrl = (rel, size) => {
  rel = String(rel || '');
  if (rel.startsWith('/api/sources/')) return size ? rel + '&px=' + size : rel;
  if (rel.startsWith('/api/artist-picture?')) return size ? rel + '&s=' + size : rel;
  if (rel.startsWith('/api/playlist-cover/')) return size ? rel + '?s=' + size : rel;
  if (rel.startsWith('https://')) return rel;
  if (rel.startsWith('@radio:')) return Radio.art(rel.slice(7));
  if (rel.startsWith('/api/podcasts/image?')) return rel;
  if (rel.startsWith('@pod:')) return Pod.art(rel);
  if (rel[0] === '@') { const t = L.byRel && L.byRel.get(rel); if (t && t.ext && t.item && t.item.cover && t.item.cover !== rel) return coverUrl(t.item.cover, size); }
  const t = L.byRel && L.byRel.get(rel), cv = t && t.cv;       // cv: a cover changed in the tag editor, not the cached one
  // No art on the song, its album or its artist: the server would only send its placeholder, so don't ask (one image
  // for all of them instead of a request and a separate picture per song).
  const al = t && !t.hc && !cv && !t.src && !t.ext && L.artKeys && L.albums[t.albumId];
  if (al && !L.artKeys.has('b' + String(al.name).toLowerCase()) && !L.artKeys.has('a' + String(t.artist).toLowerCase())) return madeCover(al.name + '\n' + albumArtist(al));
  return '/api/cover?path=' + encodeURIComponent(rel) + (size ? '&s=' + size : '') + (cv ? '&v=' + cv : '');
};
const img = (src, alt = '') => `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
document.addEventListener('error', e => {
  const t = e.target;
  if (!t || t.tagName !== 'IMG') return;
  // A profile photo that can't load (removed, or not in a restored backup) falls back to the initial.
  const av = t.closest('.avatar');
  if (av) { av.textContent = av.dataset.i || ''; return; }
  // Every failed picture, also later ones in a reused element (the player bar's cover), shows the placeholder.
  if (t.getAttribute('src') !== PH) t.src = PH;
}, true);

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToRgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
// Re-light a colour so white text stays legible on it; greys stay grey.
function tone(rgb, l, sMin = 0, sMax = .72) {
  const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  return hslToRgb(h, s < .08 ? s : clamp(s, sMin, sMax), l).map(v => Math.round(v)).join(', ');
}
const hexRgb = hex => { const n = parseInt(String(hex).slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const colorCache = new Map();
function dominant(src) {
  if (colorCache.has(src)) return colorCache.get(src);
  const p = new Promise(resolve => {
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 20;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(im, 0, 0, 20, 20);
        const d = x.getImageData(0, 0, 20, 20).data;
        // Weight saturated, mid-bright pixels so big black/white areas don't wash out the hue.
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 510;
          const s = mx === mn ? 0 : (mx - mn) / (255 - Math.abs(mx + mn - 255) || 1);
          const wt = .04 + s * s * Math.max(0, 1 - Math.abs(l - .5) * 1.7);
          r += R * wt; g += G * wt; b += B * wt; w += wt;
        }
        resolve(w ? [r / w, g / w, b / w] : null);
      } catch (e) { resolve(null); }
    };
    im.onerror = () => resolve(null);
    im.src = src;
  });
  colorCache.set(src, p);
  return p;
}
function applyAccent(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
  const root = document.documentElement.style;
  root.setProperty('--accent', color);
  const n = parseInt(color.slice(1), 16), lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, lum = .2126 * lin(n >> 16) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255);   // black once white text would be under 3:1
  root.setProperty('--on-accent', lum > .3 ? '#000' : '#fff');
}
const ACCENTS = ['#1ed760', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e', '#f59e0b', '#14b8a6', '#ffffff'];
function setAccent(c) { applyAccent(c); LS.setRaw(K.accent, c); pushPrefs(); UI.dirty(['settings'], true); }
const setThemeColor = c => { const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = c; };

/* ======================================================================
   4. Library index
   ====================================================================== */
const L = {
  tracks: [], artists: [], albums: [], byRel: new Map(), artistByKey: new Map(), albumByKey: new Map(), sources: {},
  azArtists: [], azAlbums: [], newestAlbums: [], version: null, ready: false,
};
const SUFFIX = /\s+-\s+(single|ep)$/i;
const SPLIT = /\s*(?:,|;|\s&\s|\s\+\s|\s\/\s|\bfeat\.?\s|\bft\.?\s|\bwith\s|\bx\s|\bvs\.?\s)\s*/i;
const trackNo = t => {
  const n = parseInt(t.track_number, 10);
  if (n > 0) return n;
  const m = /^(\d{1,3})\s*[-._ ]/.exec(String(t.rel_path).split('/').pop());
  return m ? +m[1] : 0;
};
const fileTitle = rel => String(rel).split('/').pop().replace(/\.[^.]+$/, '').replace(/^\d{1,3}\s*[-._ ]\s*/, '');
const sortName = s => (s.replace(/^(the|a)\s+/i, '').replace(/^[^\p{L}\p{N}]+/u, '') || s);
const fileExt = rel => (String(rel).split('.').pop() || '').toUpperCase();

function buildLibrary(raw) {
  const t0 = performance.now();
  const tracks = [], artists = [], albums = [];
  const byRel = new Map(), artistByKey = new Map(), albumByKey = new Map();
  const votes = new Map(), rawAlbums = [], sources = {};
  const artKeys = new Set();     // 'b' + album and 'a' + artist names (lowercase) that have art somewhere (see coverUrl)

  // Artists are merged case-insensitively ("Syrex" / "SYREX"); the spelling with most tracks wins.
  for (const a of Array.isArray(raw) ? raw : []) {
    const name = String((a && a.artist) || '').trim() || 'Unknown Artist';
    const key = name.toLowerCase();
    if (!artistByKey.has(key)) {
      const ar = { id: artists.length, key, name, albumIds: [], trackIds: [], featIds: [], compIds: new Set(), rel: new Map(), featRel: new Map(), cover: '', s: '', mtime: 0 };
      artists.push(ar); artistByKey.set(key, ar); votes.set(key, new Map());
    }
    // A picture of the artist themselves (see ARTIST PICTURES in server.py) instead of one of their album covers.
    if (a.pic && !artistByKey.get(key).pic) artistByKey.get(key).pic = '/api/artist-picture?name=' + encodeURIComponent(name) + '&v=' + encodeURIComponent(a.pic);
    for (const al of (a.albums || [])) {
      const tr = (al && al.tracks) || [];
      if (!tr.length) continue;
      const v = votes.get(key); v.set(name, (v.get(name) || 0) + tr.length);
      rawAlbums.push({ ak: key, name: String(al.name || '').trim() || 'Unknown Album', tracks: tr });
    }
  }
  for (const ar of artists) { let n = -1; for (const [nm, c] of votes.get(ar.key)) if (c > n) { ar.name = nm; n = c; } }

  // Compilations arrive tagged per track artist (one DJ mix = dozens of 1-track "albums"): merge them.
  const groups = new Map();
  for (const ra of rawAlbums) { const k = ra.name.toLowerCase(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(ra); }
  for (const [lname, group] of groups) {
    const total = group.reduce((s, g) => s + g.tracks.length, 0);
    const comp = new Set(group.map(g => g.ak)).size >= 3 && !SUFFIX.test(group[0].name)
      && total / group.length <= 3 && Math.max(...group.map(g => g.tracks.length)) <= total * .4;
    for (const ra of group) {
      const ar = artistByKey.get(ra.ak);
      const key = comp ? '*\u0001' + lname : ra.ak + '\u0001' + lname;
      for (const t of ra.tracks) {
        if (!t || !t.rel_path || byRel.has(t.rel_path)) continue;
        if (t.has_cover !== false) { artKeys.add('b' + ra.name.toLowerCase()); artKeys.add('a' + String(t.display_artist || ar.name).toLowerCase()); }
        let al = albumByKey.get(key);
        // The same song filed twice under one release (e.g. a normal + deluxe folder) is shown once;
        // the second path stays resolvable so likes/playlists that point at it still work.
        const dupKey = norm(t.title || fileTitle(t.rel_path)) + '|' + norm(t.display_artist || ar.name);
        if (al && al.seen.has(dupKey)) { byRel.set(t.rel_path, tracks[al.seen.get(dupKey)]); continue; }
        if (!al) {
          al = { id: albums.length, key, name: ra.name, title: ra.name.replace(SUFFIX, ''), artistId: comp ? -1 : ar.id, trackIds: [], mtime: 0, type: 'Album', comp, cover: '', s: '', seen: new Map() };
          albums.push(al); albumByKey.set(key, al);
          if (!comp) ar.albumIds.push(al.id);
        }
        if (comp) ar.compIds.add(al.id);
        const tr = {
          id: tracks.length, rel: t.rel_path, title: String(t.title || fileTitle(t.rel_path)),
          artist: String(t.display_artist || ar.name), artistId: ar.id, albumId: al.id,
          no: trackNo(t), mtime: +t.mtime || 0, hc: t.has_cover !== false, st: '', sa: '', s: '', src: t.src || '', date: String(t.date || ''),
          genre: String(t.genre || ''),
        };
        if (t.cover_v) tr.cv = +t.cover_v;
        if (t.explicit) tr.explicit = true;
        if (t.book) { tr.book = true; tr.dur = +t.duration || 0; }      // an audiobook (see Book)
        if (t.src) sources[t.src] = t.src_name || 'another server';
        tracks.push(tr); byRel.set(tr.rel, tr); al.trackIds.push(tr.id); ar.trackIds.push(tr.id); al.seen.set(dupKey, tr.id);
        if (tr.mtime > al.mtime) al.mtime = tr.mtime;
        if (tr.date && (!al.date || tr.date < al.date)) al.date = tr.date;     // the album's release: its earliest song's
        if (tr.mtime > ar.mtime) ar.mtime = tr.mtime;
      }
    }
  }
  for (const al of albums) {
    al.trackIds.sort((a, b) => (tracks[a].no || 1e4) - (tracks[b].no || 1e4));
    const m = SUFFIX.exec(al.name), n = al.trackIds.length;
    al.type = al.comp ? 'Compilation' : m ? (m[1].toLowerCase() === 'ep' ? 'EP' : 'Single') : n <= 3 ? 'Single' : n <= 6 ? 'EP' : 'Album';
    if (al.trackIds.every(id => tracks[id].book)) { al.book = true; al.type = 'Audiobook'; }
    const withArt = al.trackIds.find(id => tracks[id].hc);
    al.hc = withArt != null;
    al.cover = tracks[withArt != null ? withArt : al.trackIds[0]].rel;
  }

  // Related artists: featured credits count 3 (and go in featRel for strict radio similarity), sharing a compilation counts 1.
  const bump = (a, b, w, feat) => {
    if (a === b) return;
    a.rel.set(b.id, (a.rel.get(b.id) || 0) + w); b.rel.set(a.id, (b.rel.get(a.id) || 0) + w);
    if (feat) { a.featRel.set(b.id, (a.featRel.get(b.id) || 0) + w); b.featRel.set(a.id, (b.featRel.get(a.id) || 0) + w); }
  };
  for (const tr of tracks) {
    const ar = artists[tr.artistId];
    if (tr.artist.toLowerCase() === ar.key) continue;
    for (const part of tr.artist.split(SPLIT)) {
      const other = artistByKey.get(part.trim().toLowerCase());
      if (other && other !== ar) { bump(ar, other, 3, true); other.featIds.push(tr.id); }
    }
  }
  for (const al of albums) {
    if (!al.comp) continue;
    const ids = uniq(al.trackIds.map(id => tracks[id].artistId));
    if (ids.length <= 60) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) bump(artists[ids[i]], artists[ids[j]], 1);
  }
  for (const ar of artists) {
    ar.albumIds.sort((a, b) => albums[b].mtime - albums[a].mtime);
    let best = null;
    for (const id of ar.albumIds) {
      const al = albums[id];
      if (!best || (al.hc && !best.hc) || (al.hc === best.hc && al.trackIds.length > best.trackIds.length)) best = al;
    }
    ar.cover = ar.pic || (best ? best.cover : (ar.trackIds.length ? tracks[ar.trackIds[0]].rel : ''));
    ar.s = norm(ar.name);
  }
  for (const al of albums) al.s = norm(al.title + ' ' + (al.artistId >= 0 ? artists[al.artistId].name : 'various artists'));
  const alNorm = albums.map(al => norm(al.title)), arNorm = new Map();
  for (const tr of tracks) {
    let sa = arNorm.get(tr.artist);
    if (sa == null) { sa = norm(tr.artist); arNorm.set(tr.artist, sa); }
    tr.st = norm(tr.title); tr.sa = sa; tr.s = `${tr.st} ${sa} ${alNorm[tr.albumId]}`;
  }

  const live = artists.filter(a => a.trackIds.length);
  Object.assign(L, {
    tracks, artists, albums, byRel, artistByKey, albumByKey, sources, artKeys, ready: true,
    azArtists: live.map(a => [sortName(a.name), a.id]).sort((x, y) => collator.compare(x[0], y[0])).map(x => x[1]),
    azAlbums: albums.map(a => [sortName(a.title), a.id]).sort((x, y) => collator.compare(x[0], y[0])).map(x => x[1]),
    newestAlbums: albums.map(a => a.id).sort((a, b) => albums[b].mtime - albums[a].mtime),
  });
  MIX.key = '';
  return Math.round(performance.now() - t0);
}
const albumArtist = al => al.artistId >= 0 ? L.artists[al.artistId].name : 'Various Artists';
// The server an album comes from, when all of it is shared by another server ('' for this server's own music).
function albumSource(al) {
  const s = al.trackIds.map(id => L.tracks[id].src);
  return s.length && s.every(x => x && x === s[0]) ? L.sources[s[0]] || '' : '';
}
const albumOf = t => L.albums[t.albumId];
const artistOf = t => L.artists[t.artistId];
// Split a display credit ("A, B & C") into text parts, linking the ones that are artists in the library.
function creditParts(t) {
  if (t.ext) return [{ text: t.artist, artist: artistOf(t) }];
  if (t.radio || t.pod) return [{ text: t.artist }];
  const out = [], re = new RegExp(SPLIT.source, 'gi');
  let last = 0, m;
  const push = s => { const name = s.trim(); if (!name) return; const ar = L.artistByKey.get(name.toLowerCase()); out.push({ text: s, artist: ar && ar.trackIds.length ? ar : null }); };
  while ((m = re.exec(t.artist)) !== null) {
    if (!m[0]) { re.lastIndex++; continue; }
    push(t.artist.slice(last, m.index)); out.push({ text: m[0], sep: true }); last = m.index + m[0].length;
  }
  push(t.artist.slice(last));
  if (!out.some(p => p.artist)) return [{ text: t.artist, artist: artistOf(t) }];
  return out;
}
// Artists like one, as the server knows them (ListenBrainz and Last.fm, else its own relations; /api/artist/similar):
// their keys, most alike first. Asked once per artist; until the answer is in, null, and when it comes the radios
// are made again and the artist page or radio on screen is drawn again.
const SimilarArtists = {
  got: new Map(), asking: new Set(), waits: new Map(),
  // The same, waited for at most `ms` (null when it isn't in by then).
  wait(ar, ms = 3000) {
    const now = this.of(ar);
    if (now) return Promise.resolve(now);
    if (!ar || !this.asking.has(ar.key)) return Promise.resolve(null);
    return new Promise(res => {
      const done = () => res(this.got.get(ar.key) || null);
      const list = this.waits.get(ar.key) || []; list.push(done); this.waits.set(ar.key, list);
      setTimeout(done, ms);
    });
  },
  of(ar) {
    if (!ar || ar.ext || ar.radio || ar.pod) return [];
    if (this.got.has(ar.key)) return this.got.get(ar.key);
    if (!this.asking.has(ar.key)) {
      this.asking.add(ar.key);
      api('/api/artist/similar?name=' + encodeURIComponent(ar.name)).then(d => (d && Array.isArray(d.artists) ? d.artists : []), () => [])
        .then(keys => {
          this.asking.delete(ar.key); this.got.set(ar.key, keys);
          (this.waits.get(ar.key) || []).forEach(f => f()); this.waits.delete(ar.key);
          if (!keys.length) return;
          for (const id of [...MIX.byId.keys()]) if (id.startsWith('artist-radio:') || id.startsWith('radio:')) MIX.byId.delete(id);
          UI.dirty(['artist', 'mix'], true);
        });
    }
    return null;
  },
};
// The artists most like one that have songs here: the ones the server finds alike and the ones this library links
// (featured credits, shared compilations), taken in turn.
function relatedArtists(ar, n = 8) {
  const own = [...ar.rel.entries()].sort((a, b) => b[1] - a[1]).map(x => L.artists[x[0]]);
  const like = (SimilarArtists.of(ar) || []).map(k => L.artistByKey.get(k)).filter(Boolean);
  const out = [];
  for (let i = 0; i < Math.max(own.length, like.length); i++) out.push(like[i], own[i]);
  return uniq(out.filter(a => a && a !== ar && a.trackIds.length && !a.ext && !a.radio && !a.pod)).slice(0, n);
}
// An artist's genres (from their songs' tags), with how many of their songs have each.
const genreWords = g => String(g || '').toLowerCase().split(/\s*[;,/|]\s*/).map(x => x.trim()).filter(x => x && !/^(other|unknown|none|misc)$/.test(x));
function artistGenres(ar) {
  if (!ar._genres) {
    const m = new Map();
    for (const id of ar.trackIds) for (const g of genreWords(L.tracks[id].genre)) m.set(g, (m.get(g) || 0) + 1);
    ar._genres = m;
  }
  return ar._genres;
}
// How many artists here have each genre, to weigh a shared genre by how telling it is: two artists tagged "Neoclassical"
// are alike, two tagged "Electronic" much less so. Made again with the library.
function genreArtistCounts() {
  if (L._gdf && L._gdf.of === L.artists) return L._gdf;
  const n = new Map(); let total = 0;
  for (const o of L.artists) {
    if (!o.trackIds.length || o.ext || o.radio || o.pod) continue;
    const g = artistGenres(o); if (!g.size) continue;
    total++; for (const k of g.keys()) n.set(k, (n.get(k) || 0) + 1);
  }
  return (L._gdf = { of: L.artists, n, total });
}
// Artists here who share an artist's genres, the most alike first (none when the artist's songs have no genre). Each
// genre counts by the share of both artists' songs that have it and by how rare it is here; a genre most artists here
// have doesn't make two artists alike on its own, in a library big enough to tell: in a big library a genre more
// than one artist in eight has (a "Pop" tag on half the shelf, or a piano artist tagged Pop by their distributor) says
// nothing; in a small one, one most of them have ("Electronic" on a library of electronic music).
function sameGenreArtists(ar, n = 8, skip = new Set()) {
  const mine = artistGenres(ar); if (!mine.size) return [];
  const df = genreArtistCounts(), share = g => df.total ? (df.n.get(g) || 0) / df.total : 1;
  const weight = g => df.total >= 10 && share(g) > (df.total >= 40 ? 0.12 : 0.4) ? 0 : Math.log(1 + df.total / Math.max(1, df.n.get(g) || 0));
  const sum = m => [...m.values()].reduce((a, b) => a + b, 0) || 1, myN = sum(mine);
  const out = [];
  for (const o of L.artists) {
    if (o === ar || skip.has(o) || !o.trackIds.length || o.ext || o.radio || o.pod) continue;
    const theirs = artistGenres(o); if (!theirs.size) continue;
    const oN = sum(theirs);
    let score = 0;
    for (const [g, c] of theirs) if (mine.has(g)) score += (mine.get(g) / myN) * (c / oN) * weight(g);
    if (score > 0.05) out.push([score + (hashStr(ar.key + o.key) % 100) / 1e5, o]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
}
function artistPlays() {
  const m = new Map();
  for (const h of U.history) { const t = L.byRel.get(h.rel_path); if (t) m.set(t.artistId, (m.get(t.artistId) || 0) + h.count); }
  return m;
}
function topArtists(n = 10) { return [...artistPlays().entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(x => L.artists[x[0]]).filter(Boolean); }
function popular(ar, n = 10) {
  const newest = ar.mtime || 1;
  return ar.trackIds.map(id => {
    const t = L.tracks[id], al = L.albums[t.albumId];
    const score = (U.plays.get(t.rel) || 0) * 10 + (U.likedSet.has(t.rel) ? 8 : 0) + (al.type === 'Single' ? 1.5 : 0)
      + (t.mtime / newest) + (hashStr(t.rel) % 100) / 400;
    return [score, id];
  }).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
}
// Canonical base title & strict macro-genre helpers shared by local radio fallback, mixes, and search deduplication.
const TITLE_BRACKET_VER = /\b(?:feat\.?|ft\.?|featuring|with|remaster(?:ed)?|live|acoustic|remix|version|edit|mix|explicit|clean|deluxe|bonus|mono|stereo|slowed|sped\s+up|instrumental|demo|unplugged|official|audio|video|lyric|from|reissue|19\d\d|20\d\d)\b/i;
const TITLE_DASH_VER = /\s+[-–—:]\s+(?:(?:19|20)\d{2}\s+remaster.*|remaster(?:ed)?.*|live(?:\s+at\b.*|\s+from\b.*|\s+in\b.*|\s+version.*|\s+session.*|$)|acoustic.*|remix.*|radio\s+edit.*|single\s+version.*|album\s+version.*|deluxe.*|instrumental.*|slowed.*|sped\s+up.*|mono\b.*|stereo\b.*|explicit.*|clean.*|demo.*|edit(?:ed)?.*|bonus.*|unplugged.*|cover.*|extended.*|original\s+mix.*|from\s+.*|feat\.?\s+.*)$/i;
const TITLE_TRAIL_VER = /\s+(?:(?:19|20)\d{2}\s+remaster(?:ed)?|remaster(?:ed)?(?:\s+(?:19|20)\d{2})?|live|acoustic|remix|radio\s+edit|single\s+version|album\s+version|instrumental|slowed|sped\s+up|deluxe|unplugged|explicit|clean|demo|karaoke)$/i;
function baseTitle(title) {
  const s = String(title || '').trim();
  if (!s) return '';
  let c = s.replace(/[\(\[\{]([^\)\]\}]*)[\)\]\}]/g, (m, inner, off) => (off > 1 || TITLE_BRACKET_VER.test(inner) ? ' ' : m));
  c = c.replace(TITLE_DASH_VER, '').trim();
  const words = x => norm(x).replace(/[’'`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let b = words(c);
  for (let i = 0; i < 2; i++) { const n = b.replace(TITLE_TRAIL_VER, '').trim(); if (n === b || !n) break; b = n; }
  return b || words(s);
}
function titlesSimilar(a, b) {
  const ba = baseTitle(a), bb = baseTitle(b);
  if (!ba || !bb) return false;
  if (ba === bb) return true;
  const [s, l] = ba.length <= bb.length ? [ba, bb] : [bb, ba];
  if (s.length >= 4 && l.startsWith(s + ' ')) return true;
  if (s.length >= 6 && s.includes(' ') && l.endsWith(' ' + s)) return true;
  const wa = new Set(ba.split(' ')), wb = new Set(bb.split(' '));
  if (Math.min(wa.size, wb.size) >= 2) {
    let hit = 0; for (const w of wa) if (wb.has(w)) hit++;
    if (hit / (wa.size + wb.size - hit) >= 0.75) return true;
  }
  return false;
}
const MACRO_EXACT = {
  'emo rap': ['hiphop'], 'cloud rap': ['hiphop'], 'jazz rap': ['hiphop', 'jazz'], 'trap metal': ['hiphop', 'metal'],
  'rap rock': ['rock', 'hiphop'], 'rap metal': ['metal', 'hiphop'], 'nu metal': ['metal', 'rock'], numetal: ['metal', 'rock'],
  'pop punk': ['rock'], 'pop rock': ['rock'], 'indie rock': ['rock'], 'alternative rock': ['rock'], 'alt rock': ['rock'],
  'punk rock': ['rock'], 'garage rock': ['rock'], 'classic rock': ['rock'], 'hard rock': ['rock'], 'soft rock': ['rock'],
  'blues rock': ['rock', 'blues'], 'folk rock': ['rock', 'folk'], 'country rock': ['rock', 'country'],
  chillhop: ['lofi'], jazzhop: ['lofi', 'jazz'], 'indie pop': ['pop', 'rock'], 'dream pop': ['pop', 'rock'],
  synthpop: ['pop', 'electronic'], 'synth pop': ['pop', 'electronic'], electropop: ['pop', 'electronic'], 'dance pop': ['pop', 'electronic'],
};
const MACRO_KW = [
  ['hiphop', /\b(?:hip\s*hop|hiphop|rap|trap|drill|phonk|grime|boom\s*bap|crunk|plugg|rage|memphis)\b/],
  ['metal', /\b(?:metal|metalcore|deathcore|djent|grindcore|blackgaze|sludge|doom|numetal)\b/],
  ['rock', /\b(?:rock|punk|grunge|shoegaze|britpop|emo|hardcore|post\s*punk|post\s*rock|new\s*wave|alternative|indie|rockabilly|slowcore)\b/],
  ['electronic', /\b(?:electronic|electronica|edm|dance|house|techno|trance|dubstep|drum\s*(?:&|and|n)\s*bass|dnb|jungle|synthwave|retrowave|ambient|downtempo|idm|electro|industrial|darkwave|coldwave|vaporwave|chillwave|trip\s*hop|breakcore|hardstyle|uk\s*garage|future\s*bass)\b/],
  ['rnb', /\b(?:r\s*(?:&|and|n)?\s*b|rnb|rhythm\s+and\s+blues|soul|neo\s*soul|funk|motown|disco|gospel)\b/],
  ['classical', /\b(?:classical|orchestr|symphon|baroque|opera|chamber|neoclassical|solo\s*piano|choral|minimalism)\b/],
  ['jazz', /\b(?:jazz|bebop|bossa\s*nova|swing|fusion|ragtime)\b/],
  ['blues', /\b(?:blues|boogie\s*woogie)\b/],
  ['country', /\b(?:country|bluegrass|americana|honky\s*tonk)\b/],
  ['folk', /\b(?:folk|celtic|acoustic|singer\s*songwriter)\b/],
  ['latin', /\b(?:latin|reggaeton|salsa|bachata|cumbia|mariachi|corrido|samba|tango|merengue|dembow|regional\s*mexican)\b/],
  ['reggae', /\b(?:reggae|dancehall|ska|rocksteady|dub)\b/],
  ['african', /\b(?:african|afrobeat|amapiano|highlife)\b/],
  ['soundtrack', /\b(?:soundtrack|film\s*score|video\s*game|anime|anison|musical)\b/],
  ['lofi', /\b(?:lo\s*fi|lofi|chillout|chill|lounge|study\s*beats)\b/],
  ['pop', /\b(?:pop|k\s*pop|kpop|j\s*pop|jpop|c\s*pop|cpop)\b/],
];
const MACRO_ADJ = {
  rock: new Set(['metal', 'blues', 'folk', 'pop']), metal: new Set(['rock']),
  hiphop: new Set(['rnb', 'lofi']), electronic: new Set(['pop', 'lofi']),
  rnb: new Set(['hiphop', 'pop', 'jazz', 'blues']), pop: new Set(['rock', 'electronic', 'rnb']),
  jazz: new Set(['blues', 'rnb', 'lofi', 'classical']), blues: new Set(['rock', 'jazz', 'rnb', 'country', 'folk']),
  country: new Set(['folk', 'blues', 'rock']), folk: new Set(['country', 'rock', 'blues']),
  classical: new Set(['soundtrack', 'jazz']), latin: new Set(['pop', 'reggae']),
  reggae: new Set(['african', 'latin']), african: new Set(['reggae', 'rnb']),
  soundtrack: new Set(['classical', 'electronic']), lofi: new Set(['electronic', 'jazz', 'hiphop']),
};
function genreMacros(words) {
  const out = new Set();
  for (const w of words || []) {
    const k = norm(w).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!k) continue;
    if (MACRO_EXACT[k]) { MACRO_EXACT[k].forEach(m => out.add(m)); continue; }
    for (const [m, re] of MACRO_KW) if (re.test(k)) { out.add(m); if (m !== 'pop') break; }
  }
  return out;
}
function genreCompatibility(seedWords, candWords) {
  const sm = genreMacros(seedWords), cm = genreMacros(candWords);
  if (!sm.size || !cm.size) return { ok: true, score: 0 };
  const sc = new Set([...sm].filter(x => x !== 'pop')), cc = new Set([...cm].filter(x => x !== 'pop'));
  if (sc.size && cc.size) {
    let overlap = false, adj = false;
    for (const a of sc) {
      if (cc.has(a)) overlap = true;
      for (const b of cc) if (MACRO_ADJ[a] && MACRO_ADJ[a].has(b)) adj = true;
    }
    if (!overlap && !adj) return { ok: false, score: -1 };
    if (overlap) return { ok: true, score: 0.65 };
    return { ok: true, score: 0.2 };
  }
  let overlap = false, adj = false;
  for (const a of sm) {
    if (cm.has(a)) overlap = true;
    for (const b of cm) if (MACRO_ADJ[a] && MACRO_ADJ[a].has(b)) adj = true;
  }
  if (!overlap && !adj) return { ok: false, score: -1 };
  return { ok: true, score: overlap ? 0.35 : 0.2 };
}
// Songs like a seed, from this listener's library: the seed's artist, the artists most like them, and (when that's
// thin) artists who share their genres. Strictly macro-genre safe and deduplicated against the seed's title.
function radioIds(seedId, n = 50, exclude = new Set()) {
  const seed = L.tracks[seedId]; if (!seed) return [];
  const rand = rng(seed.rel + dayKey());
  let ar = artistOf(seed);
  if (seed.ext && ar) ar = L.artistByKey.get(ar.name.toLowerCase()) || ar;       // a searched External song: the library's artist
  const seedW = SongRadio.words(seed);
  const pool = [];
  const take = (ids, k) => shuffled(ids, rand).slice(0, k).forEach(id => pool.push(id));
  if (ar) {
    const rel = relatedArtists(ar, 10).filter(r => genreCompatibility(seedW, [...artistGenres(r).keys()]).ok);
    take(ar.trackIds, 14); rel.forEach(r => take(r.trackIds, 5));
    if (pool.length < n) sameGenreArtists(ar, 10, new Set(rel)).filter(r => genreCompatibility(seedW, [...artistGenres(r).keys()]).ok).forEach(r => take(r.trackIds, 3));
  }
  const seenTitles = [seed.title];
  const out = [];
  for (const id of uniq(shuffled(pool, rand))) {
    const t = L.tracks[id];
    if (!t || id === seedId || exclude.has(id) || t.ext || t.radio || t.pod || t.book || Hidden.has(id)) continue;
    if (seenTitles.some(bt => titlesSimilar(t.title, bt))) continue;
    if (artistOf(t) !== ar && !genreCompatibility(seedW, SongRadio.words(t)).ok) continue;
    seenTitles.push(t.title);
    out.push(id);
    if (out.length >= n - 1) break;
  }
  return [seedId, ...out];
}

// Song radio & infinite autoplay engine: asks the server's high-similarity engine (/api/similar/queue) for a
// balanced mix of strictly similar library + external songs (enforcing macro-genre compatibility, artist diversity,
// and base-title deduplication), and falls back to strict local scoring when offline. Tops up endlessly whenever
// 6 or fewer songs remain.
const SongRadio = {
  busy: new WeakMap(),                              // ctx → in-flight fetch Promise
  is: c => !!c && (c.type === 'songradio' || c.type === 'autoplay'),
  artist(t) { let ar = artistOf(t); if (t.ext && ar) ar = L.artistByKey.get(ar.name.toLowerCase()) || ar; return ar && !ar.ext ? ar : null; },
  words(t) {
    const w = genreWords(t.genre);
    if (w.length) return w;
    const ar = this.artist(t);
    return ar ? [...artistGenres(ar).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]) : [];
  },
  year: t => { const y = parseInt(String(t.date || '').slice(0, 4), 10); return y > 1000 ? y : 0; },
  seedOf(t) {
    const al = albumOf(t);
    return {
      rel: t.rel, title: t.title || '', artist: t.artist || '', album: al ? al.title : '',
      genre: t.genre || '', year: this.year(t) || 0, item: t.ext && !Src.isLent(t.ext) && t.item ? t.item : null,
    };
  },
  ensureMeta(c) {
    if (!c) return null;
    if (c.radio && c.radio.seed) return c.radio;
    const t = L.byRel.get(c.ref) || curTrack() || (c.ids && L.tracks[c.ids[0]]);
    if (!t) return null;
    c.radio = { seed: this.seedOf(t), mode: c.type === 'autoplay' ? 'autoplay' : 'song', albumRels: [], albumTitles: [], batch: 0, label: c.name || 'Radio' };
    return c.radio;
  },
  // Local fallback scorer (used offline or when the server cannot be reached): strict macro-genre + title dedup.
  pick(seedId, n = 25, exclude = new Set(), excludeTitles = []) {
    const seed = L.tracks[seedId]; if (!seed) return [];
    const ar = this.artist(seed), df = genreArtistCounts();
    const sim = new Map((ar && SimilarArtists.of(ar) || []).map((k, i, a) => [k, i / Math.max(1, a.length)]));
    const idf = g => Math.log(1 + df.total / Math.max(1, df.n.get(g) || 0));
    const gw = g => idf(g) * (df.total >= 40 && (df.n.get(g) || 0) / df.total > 0.12 ? 0.3 : 1);
    const mine = uniq(this.words(seed).concat(ar ? [...artistGenres(ar).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]) : []));
    const mineW = mine.reduce((a, g) => a + idf(g), 0) || 1, y0 = this.year(seed);
    const rand = rng(seed.rel + dayKey() + exclude.size);
    const blockTitles = [seed.title, ...(excludeTitles || [])].filter(Boolean);
    const cand = [];
    for (const t of L.tracks) {
      if (t.id === seedId || exclude.has(t.id) || t.ext || t.radio || t.pod || t.book || Hidden.has(t.id)) continue;
      if (!navigator.onLine && !Off.set.has(t.rel)) continue;
      if (blockTitles.some(bt => titlesSimilar(t.title, bt))) continue;
      const o = artistOf(t);
      const featLink = ar && o && ((ar.featRel && ar.featRel.has(o.id)) || false);
      const a = !o ? 0 : o === ar ? 0.9 : sim.has(o.key) ? 0.95 - 0.45 * sim.get(o.key) : featLink ? 0.55 : 0;
      const theirsList = this.words(t);
      const compat = genreCompatibility(mine, theirsList);
      if (!compat.ok && o !== ar) continue;
      let g = 0;
      if (mine.length) {
        const theirs = new Set(theirsList);
        for (const w of mine) if (theirs.has(w)) g += gw(w);
        g = Math.max(g / mineW, compat.score);
      }
      if (!a && g < 0.5) continue;
      const y = this.year(t), dy = y0 && y ? Math.abs(y - y0) : 99;
      cand.push([a + 0.65 * g + (dy <= 3 ? 0.14 : dy <= 7 ? 0.09 : dy <= 12 ? 0.04 : 0) + (U.likedSet.has(t.rel) ? 0.04 : 0) + rand() * 0.14, t]);
    }
    cand.sort((x, y) => y[0] - x[0]);
    const out = [], seenTitles = blockTitles.slice(), per = new Map(), own = Math.max(1, Math.floor(n / 5));
    let held = [];
    const okAdd = t => !seenTitles.some(bt => titlesSimilar(t.title, bt));
    for (const [, t] of cand) {
      if (out.length >= n) break;
      const c = per.get(t.artistId) || 0;
      if (c >= (artistOf(t) === ar ? own : 2) || !okAdd(t)) continue;
      const last = out.length ? L.tracks[out[out.length - 1]].artistId : seed.artistId;
      if (t.artistId === last) { held.push(t); continue; }
      out.push(t.id); seenTitles.push(t.title); per.set(t.artistId, c + 1);
      held = held.filter(h => {
        if (out.length >= n || h.artistId === L.tracks[out[out.length - 1]].artistId) return true;
        const hc = per.get(h.artistId) || 0; if (hc >= (artistOf(h) === ar ? own : 2) || !okAdd(h)) return false;
        out.push(h.id); seenTitles.push(h.title); per.set(h.artistId, hc + 1); return false;
      });
    }
    for (const h of held) {
      if (out.length >= n) break;
      const hc = per.get(h.artistId) || 0; if (hc >= (artistOf(h) === ar ? own : 2) || !okAdd(h)) continue;
      out.push(h.id); seenTitles.push(h.title); per.set(h.artistId, hc + 1);
    }
    return out;
  },
  // Fetch the next strictly similar batch from the server (library + external mix), with offline local fallback.
  async fetchBatch(c, opts = {}) {
    const meta = this.ensureMeta(c);
    if (!meta) return [];
    const count = opts.count || 20;
    const idsList = (c.ids || []).filter(id => L.tracks[id]);
    const exclude = idsList.slice(-200).map(id => L.tracks[id].rel);
    const excludeTitles = idsList.slice(-40).map(id => L.tracks[id].title).filter(Boolean);
    const recent = idsList.slice(-4).map(id => { const x = L.tracks[id]; return { rel: x.rel, title: x.title, artist: x.artist }; });
    const offset = meta.batch || 0;
    meta.batch = offset + 1;
    let ids = [];
    if (navigator.onLine) {
      try {
        const d = await api('/api/similar/queue', {
          seed: meta.seed, mode: meta.mode || 'song',
          album_rels: meta.albumRels || [], album_titles: meta.albumTitles || [],
          recent, exclude, exclude_titles: excludeTitles, count,
          include_external: Src.on(), offset,
        });
        if (d && d.label && !meta.label) meta.label = d.label;
        const seen = new Set();
        for (const row of (d && Array.isArray(d.tracks) ? d.tracks : [])) {
          let t = null;
          if (row.kind === 'external' && row.item && row.item.src) t = Src.track(row.item);
          else if (row.rel) t = L.byRel.get(row.rel);
          if (!t || seen.has(t.id) || Hidden.has(t.id)) continue;
          seen.add(t.id); ids.push(t.id);
        }
      } catch (e) { /* offline or server error: fall back below */ }
    }
    if (!ids.length) {
      const seedTrack = L.byRel.get(meta.seed.rel);
      if (seedTrack) {
        const ex = new Set(idsList);
        ids = this.pick(seedTrack.id, count, ex, excludeTitles);
        if (!ids.length) {
          for (const back of [60, 20, 6, 1]) {
            const recentIds = new Set(idsList.slice(-back));
            recentIds.add(seedTrack.id);
            const recentT = idsList.slice(-back).map(id => L.tracks[id] && L.tracks[id].title).filter(Boolean);
            ids = this.pick(seedTrack.id, count, recentIds, recentT);
            if (ids.length) break;
          }
        }
      }
    }
    return ids;
  },
  async start(id) {
    const t = L.tracks[id]; if (!t || t.radio || t.pod || t.book) return;
    const seq = P.seq, away = PartyHook.h || Remote.on;
    const mk = ids => {
      const c = makeCtx('songradio', t.rel, `${t.title} Radio`, ids);
      c.radio = { seed: this.seedOf(t), mode: 'song', albumRels: [], albumTitles: [], batch: 0, label: `${t.title} Radio` };
      return c;
    };
    UI.toast(`Starting ${t.title} radio…`);
    if (away) {
      const c = mk([id]);
      const more = await this.fetchBatch(c, { count: 25 });
      if (seq !== P.seq) return;
      const ids = [id, ...more.filter(x => x !== id)];
      if (ids.length < 2) UI.toast(`Found no songs like ${t.title}`);
      playCtx(mk(ids));
      return;
    }
    // Start playing the seed track immediately while fetching a mixed library + external radio batch.
    const initial = mk([id]);
    playCtx(initial);
    const live = P.ctx;
    live.radio = initial.radio;
    const got = await this.topUp(true);
    if (P.ctx === live && live.ids.length < 2 && !(got && got.length)) {
      UI.toast(`Found no songs like ${t.title}`);
    }
  },
  // Called as the radio / infinite autoplay plays: fetches the next mixed batch when 6 or fewer songs remain.
  topUp(force = false) {
    const c = P.ctx;
    if (!this.is(c)) return null;
    if (!force && P.order.length - P.pos > 6) return this.busy.get(c) || null;
    if (this.busy.has(c)) return this.busy.get(c);
    const p = this.fetchBatch(c, { count: 20 }).then(more => {
      this.busy.delete(c);
      if (P.ctx !== c || !more.length) return [];
      const at = c.ids.length;
      c.ids.push(...more);
      P.order.push(...more.map((_, i) => at + i));
      const nextTrack = L.tracks[more[0]];
      if (nextTrack && nextTrack.ext) Src.preload(nextTrack.item);
      if (more[1] != null && L.tracks[more[1]] && L.tracks[more[1]].ext) Src.warm([L.tracks[more[1]].item]);
      UI.queue();
      saveState();
      if (D.b && !D.xf && !D.ready && peekNext() === more[0]) prepareNext();
      return more;
    }).catch(() => { this.busy.delete(c); return []; });
    this.busy.set(c, p);
    return p;
  },
  // At the end of the radio while the next batch is still being fetched: advances as soon as it arrives.
  waitNext() {
    const c = P.ctx;
    if (!this.is(c)) return false;
    const busy = this.busy.get(c) || this.topUp(true);
    if (!busy) return false;
    const seq = P.seq;
    UI.toast('Finding more songs like this…');
    busy.then(more => { if (P.ctx === c && P.seq === seq && more && more.length) next(true); });
    return true;
  },
};

// Seamless infinite Autoplay: when listening to an album's last song, a searched song, or any single song with
// nothing next in the queue, prefetches a strictly similar mix of library + external songs so playback continues
// gaplessly and transitions into an endless radio context that keeps topping itself up forever.
const Autoplay = {
  ready: null,
  busy: null,
  busyKey: '',
  clear() { this.ready = null; this.busy = null; this.busyKey = ''; },
  canContinue(t = curTrack(), ctx = P.ctx) {
    return !!(S.autoplay && P.repeat === 0 && !PartyHook.h && !Remote.on && t && !t.radio && !t.pod && !Book.is(t)
      && !(ctx && ctx.book) && !SongRadio.is(ctx));
  },
  keyFor(t, ctx) { return `${t ? t.id : ''}|${ctx ? ctx.key : ''}|${Src.on() ? 1 : 0}`; },
  readyFor(t = curTrack(), ctx = P.ctx) {
    if (!this.ready || !this.canContinue(t, ctx)) return null;
    return this.ready.key === this.keyFor(t, ctx) && this.ready.ids.length ? this.ready : null;
  },
  upcoming(n = 40) {
    const r = this.readyFor();
    return r ? { ids: r.ids.slice(0, n), label: r.label } : null;
  },
  nextId() {
    const r = this.readyFor();
    return r && r.ids.length ? r.ids[0] : null;
  },
  buildRadioMeta(t, ctx) {
    const isAlbum = !!(ctx && ctx.type === 'album' && ctx.ids.length > 1);
    const isSearch = !!(ctx && ctx.type === 'search-single');
    const mode = isAlbum ? 'album' : isSearch ? 'search' : 'autoplay';
    const albumRels = isAlbum ? ctx.ids.map(id => L.tracks[id] && L.tracks[id].rel).filter(Boolean) : [];
    const albumTitles = isAlbum ? ctx.ids.map(id => L.tracks[id] && L.tracks[id].title).filter(Boolean) : [];
    const label = isAlbum ? `Similar to ${ctx.name}` : `Similar to ${t.title}`;
    return { seed: SongRadio.seedOf(t), mode, albumRels, albumTitles, batch: 0, label };
  },
  prefetch() {
    const t = curTrack(), ctx = P.ctx;
    if (!this.canContinue(t, ctx) || P.queue.length || upcoming(1).length) return null;
    const key = this.keyFor(t, ctx);
    if (this.ready && this.ready.key === key && this.ready.ids.length) return Promise.resolve(this.ready);
    if (this.busy && this.busyKey === key) return this.busy;
    const radio = this.buildRadioMeta(t, ctx);
    const seedIds = ctx ? ctx.ids.slice() : [t.id];
    const p = SongRadio.fetchBatch({ ids: seedIds, radio }, { count: 20 }).then(ids => {
      if (this.busyKey === key) { this.busy = null; this.busyKey = ''; }
      if (!ids.length || this.keyFor(curTrack(), P.ctx) !== key) return null;
      this.ready = { key, trackId: t.id, ids, radio, label: radio.label };
      const first = L.tracks[ids[0]], second = L.tracks[ids[1]];
      if (first && first.ext) Src.preload(first.item);
      if (second && second.ext) Src.warm([second.item]);
      UI.queue();
      if (D.b && !D.xf && !D.ready && peekNext() === ids[0]) prepareNext();
      return this.ready;
    }).catch(() => {
      if (this.busyKey === key) { this.busy = null; this.busyKey = ''; }
      return null;
    });
    this.busy = p; this.busyKey = key;
    UI.queue();
    return p;
  },
  activate(r, startIdx = 0) {
    if (!r || !r.ids.length) return false;
    this.ready = null; this.busy = null; this.busyKey = '';
    const c = makeCtx('autoplay', r.radio.seed.rel, r.label || 'Autoplay', r.ids.slice());
    c.radio = r.radio;
    P.ctx = c; P.order = c.ids.map((_, i) => i); P.pos = clamp(startIdx, 0, c.ids.length - 1); P.fromQueue = false;
    load(c.ids[P.order[P.pos]], true);
    UI.queue();
    return true;
  },
  jump(idx = 0) {
    const r = this.readyFor();
    if (r) this.activate(r, idx);
  },
};

/* Generated "Made for you" mixes — deterministic per day / week so they feel stable. */
const MIX = { key: '', list: [], byId: new Map() };
const PALETTE = ['#dc148c', '#006450', '#8400e7', '#1e3264', '#e8115b', '#27856a', '#477d95', '#503750', '#ba5d07', '#148a08', '#e13300', '#509bf5', '#af2896', '#8d67ab', '#e91429', '#0d73ec'];
function buildMixes() {
  const tasteSig = Taste.sig();
  const key = [dayKey(), U.history.length, U.liked.length, L.tracks.length, U.username, Profiles.activeId, tasteSig].join('|');
  if (MIX.key === key) return MIX.list;
  const rand = rng(key), list = [];
  // If the listener filled in the music taste questionnaire, lead with a mix built from their artists, genres & external picks.
  const trec = Taste.rec;
  if (trec && (trec.libTrackIds.length || trec.extTrackIds.length)) {
    const mixed = [];
    const libT = shuffled(trec.libTrackIds, rand), extT = shuffled(trec.extTrackIds, rand);
    const maxN = Math.max(libT.length, extT.length);
    for (let i = 0; i < maxN && mixed.length < 40; i++) {
      if (i < libT.length) mixed.push(libT[i]);
      if (i < extT.length && mixed.length < 40) mixed.push(extT[i]);
    }
    const ids = uniq(mixed);
    if (ids.length) {
      const t = Taste.get();
      const descParts = [
        ...(t.artists || []).slice(0, 3).map(a => a.name),
        ...(t.genres || []).slice(0, 2),
      ].filter(Boolean);
      const firstTrack = L.tracks[ids[0]];
      list.push({
        id: 'taste-mix', name: 'Your Taste Mix',
        desc: descParts.length ? descParts.join(', ') + ' and relevant picks' : 'Tailored to your favorite artists and genres',
        ids,
        cover: firstTrack && firstTrack.cover
          ? { type: 'band', img: coverUrl(firstTrack.cover), m1: '#1ed760', label: 'Made for you' }
          : { type: 'typo', m1: '#1ed760', m2: '#1e3264' },
      });
    }
  }
  let anchors = topArtists(8);
  if (anchors.length < 4 && trec && trec.libArtists.length) {
    const tAnchors = trec.libArtists.filter(a => a && a.trackIds.length >= 2 && !anchors.includes(a));
    anchors = anchors.concat(tAnchors.slice(0, 4 - anchors.length));
  }
  if (anchors.length < 4) {
    const extra = shuffled(L.artists.filter(a => a.trackIds.length >= 6 && !anchors.includes(a)), rng(dayKey()));
    anchors = anchors.concat(extra.slice(0, 4 - anchors.length));
  }
  anchors.slice(0, 4).forEach((anchor, k) => {
    const rel = uniq(relatedArtists(anchor, 5).concat(anchors.filter(a => a !== anchor).slice(0, 2)));
    const pool = shuffled(anchor.trackIds, rand).slice(0, 22);
    rel.forEach(r => shuffled(r.trackIds, rand).slice(0, 6).forEach(id => pool.push(id)));
    const names = [anchor.name, ...rel.slice(0, 2).map(r => r.name)];
    list.push({
      id: 'daily-' + (k + 1), name: 'Daily Mix ' + (k + 1), desc: names.join(', ') + ' and more',
      ids: uniq(shuffled(pool, rand)).slice(0, 50), cover: { type: 'band', img: coverUrl(anchor.cover), m1: PALETTE[(k * 5 + 3) % PALETTE.length] },
    });
  });
  const played = artistPlays(), wr = rng(weekKey() + U.username);
  const unheard = shuffled(L.artists.filter(a => a.trackIds.length && !played.has(a.id)), wr).slice(0, 30);
  if (unheard.length >= 5) {
    list.push({ id: 'discover', name: 'Discover Weekly', desc: "Your weekly mixtape of music you haven't played yet. New every Monday.",
      ids: unheard.map(a => pick(a.trackIds, wr)), cover: { type: 'typo', m1: '#477d95', m2: '#1e3264' } });
  }
  const top = U.history.filter(h => L.byRel.has(h.rel_path)).slice().sort((a, b) => b.count - a.count);
  if (top.length >= 5) {
    list.push({ id: 'onrepeat', name: 'On Repeat', desc: "Songs you can't stop playing.",
      ids: top.slice(0, 30).map(h => L.byRel.get(h.rel_path).id), cover: { type: 'typo', m1: '#e8115b', m2: '#8400e7' } });
  }
  const monthAgo = now() - 30 * 864e5;
  const rewind = U.history.filter(h => L.byRel.has(h.rel_path) && h.last_played && Date.parse(h.last_played) < monthAgo);
  if (rewind.length >= 8) {
    list.push({ id: 'rewind', name: 'Repeat Rewind', desc: "Past favourites you haven't played in a while.",
      ids: shuffled(rewind, rand).slice(0, 30).map(h => L.byRel.get(h.rel_path).id), cover: { type: 'typo', m1: '#ba5d07', m2: '#503750' } });
  }
  const fresh = L.tracks.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 50).map(t => t.id);
  if (fresh.length) list.push({ id: 'fresh', name: 'Fresh in Your Library', desc: 'The newest arrivals, straight off the server.', ids: fresh, cover: { type: 'typo', m1: '#148a08', m2: '#006450' } });
  const liked = U.liked.map(r => L.byRel.get(r)).filter(Boolean);
  if (liked.length >= 10) {
    const seedIds = shuffled(liked, rand).slice(0, 6).map(t => t.id);
    const ids = uniq(seedIds.flatMap(id => radioIds(id, 12))).filter(id => !U.likedSet.has(L.tracks[id].rel));
    list.push({ id: 'liked-mix', name: 'Liked Songs Mix', desc: 'Songs that sound like the ones you love.', ids: shuffled(ids, rand).slice(0, 40), cover: { type: 'typo', m1: '#4a2fbd', m2: '#8ea8e6' } });
  }
  list.forEach(m => { m.ids = m.ids.filter(id => !L.tracks[id].book); });   // books aren't for mixes
  MIX.key = key; MIX.list = list.filter(m => m.ids.length); MIX.byId = new Map(MIX.list.map(m => [m.id, m]));
  return list;
}
function getMix(id) {
  buildMixes();
  if (MIX.byId.has(id)) return MIX.byId.get(id);
  if (id.startsWith('radio:')) {
    const t = L.byRel.get(id.slice(6)); if (!t) return null;
    const m = { id, name: `${t.title} Radio`, desc: `Songs inspired by ${t.title} by ${t.artist}.`, ids: radioIds(t.id, 50), cover: { type: 'band', img: coverUrl(t.rel), m1: '#1e3264', label: 'Radio' } };
    MIX.byId.set(id, m); return m;
  }
  if (id.startsWith('artist-radio:')) {
    const ar = L.artistByKey.get(id.slice(13)); if (!ar) return null;
    const seed = popular(ar, 1)[0];
    const m = { id, name: `${ar.name} Radio`, desc: `With ${(relatedArtists(ar, 3).length ? relatedArtists(ar, 3) : sameGenreArtists(ar, 3)).map(a => a.name).concat(ar.name).join(', ')}.`, ids: radioIds(seed, 50), cover: { type: 'band', img: coverUrl(ar.cover), m1: '#e13300', label: 'Radio' } };
    MIX.byId.set(id, m); return m;
  }
  if (id.startsWith('feat:')) {
    const ar = L.artistByKey.get(id.slice(5)); if (!ar || !ar.featIds.length) return null;
    const m = { id, name: `Featuring ${ar.name}`, desc: `${ar.name} guest spots across your library.`, ids: uniq(ar.featIds), cover: { type: 'band', img: coverUrl(ar.cover), m1: '#0d73ec', label: 'Featuring' } };
    MIX.byId.set(id, m); return m;
  }
  return null;
}

function searchAll(q) {
  const nq = norm(q).trim();
  if (!nq) return null;
  const toks = nq.split(/\s+/);
  const has = s => toks.every(t => s.includes(t));
  const songs = [], artists = [], albums = [], playlists = [];
  for (const t of L.tracks) {
    if (t.ext || !has(t.s)) continue;
    let sc = t.st === nq ? 130 : t.st.startsWith(nq) ? 90 : t.st.includes(nq) ? 55 : 0;
    if (t.sa.includes(nq)) sc += 25;
    sc += Math.min(30, (U.plays.get(t.rel) || 0) * 3) + (U.likedSet.has(t.rel) ? 12 : 0);
    songs.push([sc, t.id]);
  }
  for (const ar of L.artists) {
    if (ar.ext || !ar.trackIds.length || !has(ar.s)) continue;
    const sc = (ar.s === nq ? 220 : ar.s.startsWith(nq) ? 150 : ar.s.includes(' ' + nq) ? 110 : 60) + Math.min(40, ar.trackIds.length / 3);
    artists.push([sc, ar.id]);
  }
  for (const al of L.albums) {
    if (al.ext || !has(al.s)) continue;
    const tl = norm(al.title);
    albums.push([(tl === nq ? 120 : tl.startsWith(nq) ? 85 : tl.includes(nq) ? 55 : 20) + Math.min(20, al.trackIds.length), al.id]);
  }
  for (const name of Object.keys(U.playlists)) if (has(norm(name))) playlists.push({ k: 'playlist', name });
  for (const p of Collab.list) if (has(norm(p.name))) playlists.push({ k: 'cpl', id: p.id });
  for (const p of Smart.list) if (has(norm(p.name))) playlists.push({ k: 'spl', id: p.id });
  for (const m of buildMixes()) if (has(norm(m.name + ' ' + m.desc))) playlists.push({ k: 'mix', id: m.id });
  const by = (a, b) => b[0] - a[0];
  songs.sort(by); artists.sort(by); albums.sort(by);
  let top = null;
  const best = [[artists[0], 'artist', 12], [songs[0], 'track', 0], [albums[0], 'album', -5]]
    .filter(x => x[0]).map(x => [x[0][0] + x[2], x[1], x[0][1]]).sort(by)[0];
  if (best) top = { k: best[1], id: best[2] };
  return { top, songs: songs.slice(0, 100).map(x => x[1]), artists: artists.slice(0, 40).map(x => x[1]), albums: albums.slice(0, 40).map(x => x[1]), playlists };
}

// Search by lyrics: library songs whose lyrics have the words typed (the server's lyrics index: songs' own lyrics,
// lyrics inside the files and the ones fetched before). Asked a moment after typing stops, at most once per search;
// `redraw` is called when the answer is in. get() gives {hits: [{t, line}], reading} or null (nothing yet/not asked).
const LyrSearch = {
  got: new Map(), asking: new Map(), timer: 0,
  ok(q) { return feat('lyrics') && norm(q).replace(/[^\p{L}\p{N}]+/gu, '').length >= 3 && /\S\s+\S|\S{4,}/.test(q); },
  get(q, redraw) {
    q = String(q || '').trim();
    if (!this.ok(q)) return null;
    const v = this.got.get(q);
    if (v && (!v.reading || Date.now() - v.at < 15e3)) return this.view(v);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(q).then(() => redraw(), () => {}), 280);
    return v ? this.view(v) : null;
  },
  ask(q) {
    if (this.asking.has(q)) return this.asking.get(q);
    const p = api('/api/lyrics/search?q=' + encodeURIComponent(q)).then(d => {
      this.got.set(q, { res: d.results || [], reading: !!d.reading, at: Date.now() });
      if (this.got.size > 30) this.got.delete(this.got.keys().next().value);
    }).finally(() => this.asking.delete(q));
    this.asking.set(q, p);
    return p;
  },
  view(v) { return { hits: v.res.map(r => ({ t: L.byRel.get(r.path), line: r.line })).filter(h => h.t && !h.t.ext), reading: v.reading }; },
  // The line, with the words typed in bold.
  line(line, q) {
    const toks = norm(q).replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return String(line).split(/([\p{L}\p{N}'’]+)/u).map((w, i) => i % 2 && toks.some(t => norm(w).replace(/['’]/g, '').startsWith(t)) ? `<b>${esc(w)}</b>` : esc(w)).join('');
  },
};

/* ======================================================================
   4b. Library sources
   Music from somewhere else (a plugin's source, turned on by an admin) shows in search, and in artist and album pages
   the library doesn't have. Its songs, albums and artists join the index above while they're shown, as entries of
   their own (`ext` is the source's id, `item` what the source said about it). Their songs have paths
   "@<source>/<id>" that the server plays from the source, so the queue, now playing and the lock screen work as
   for any song. Nothing is saved by playing: Get asks the source's plugin to bring something into the library, and
   once it's in, the library is read again and a song playing from the source becomes the library's copy.
   ====================================================================== */
const SRC_KEY = /^@([a-z][a-z0-9]{1,15})-(album|artist):([\w.:=-]+)$/;
const Src = {
  list: [], byId: {}, results: new Map(), got: new Map(), warmedQ: new Set(), likes: new Map(Object.entries(LS.get('axdio_src_likes', {}))), radios: new Map(), radioDone: new Map(), pages: new Map(), warmed: new Set(), asked: new Set(), until: 0, timer: 0, idx: null,
  async load() {
    let list = [];
    try { list = (await api('/api/sources')).sources || []; } catch (e) { /* none, or offline */ }
    const changed = JSON.stringify(list) !== JSON.stringify(this.list);
    this.list = list; this.byId = Object.fromEntries(list.map(s => [s.id, s]));
    if (changed) { this.results.clear(); this.got.clear(); this.pages.clear(); Autoplay.clear(); Autoplay.prefetch(); UI.refresh(); }
    return list;
  },
  on() { return this.list.length > 0; },
  name(sid) { return (this.byId[sid] || {}).name || 'elsewhere'; },
  canGet(sid) { return !!(this.byId[sid] || {}).get; },
  // The library's own copy of a song, album or artist of a source, if it has one.
  libSong(s) {
    if (s.rel) { const t = L.byRel.get(s.rel); if (t && !t.ext) return t; }
    if (!this.idx || this.idx.of !== L.tracks) {
      const by = new Map();
      for (const t of L.tracks) if (!t.ext) { if (!by.has(t.st)) by.set(t.st, []); by.get(t.st).push(t); }
      this.idx = { by, of: L.tracks };
    }
    const a = norm((s.artists || [])[0] || '');
    return (this.idx.by.get(norm(s.title)) || []).find(t => !a || t.sa.includes(a) || norm(albumArtist(albumOf(t))).includes(a)) || null;
  },
  libAlbum(a) {
    if (a.rels && a.rels.length) { const t = L.byRel.get(a.rels[0]); if (t && !t.ext) return albumOf(t); }
    return null;
  },
  libArtist(a) {
    const ar = L.artistByKey.get(String(a.name || '').toLowerCase());
    return ar && !ar.ext && ar.trackIds.length && (a.songs || ar.trackIds.length >= 3) ? ar : null;
  },
  artist(a) {
    const key = a.key || `@${a.src}-artist:${a.id || ''}`;
    let ar = L.artistByKey.get(key);
    if (!ar) {
      ar = { id: L.artists.length, key, name: a.name || 'Unknown Artist', albumIds: [], trackIds: [], featIds: [], compIds: new Set(), rel: new Map(), cover: a.cover || '', s: norm(a.name || ''), mtime: 0, ext: a.src, item: { ...a, kind: 'artist' } };
      L.artists.push(ar); L.artistByKey.set(key, ar);
    } else if (a.cover && !/^(https:|\/api\/)/.test(ar.cover)) ar.cover = a.cover;
    return ar;
  },
  album(a) {
    const key = a.key || `@${a.src}-album:${a.id || ''}`;
    let al = L.albumByKey.get(key);
    if (!al) {
      const name = String(a.artist || 'Unknown Artist').split(', ')[0];
      const ar = this.artist({ src: a.src, id: a.artist_id, name, key: a.artist_id ? undefined : `@${a.src}-artist:~${name}` });
      al = { id: L.albums.length, key, name: a.title || '', title: a.title || '', artistId: ar.id, trackIds: [], mtime: 0, type: a.type || 'Album', comp: false, cover: a.cover || '', s: norm((a.title || '') + ' ' + ar.name), seen: new Map(), hc: true, ext: a.src, item: { ...a, kind: 'album' } };
      ar.albumIds.push(al.id);
      L.albums.push(al); L.albumByKey.set(key, al);
    } else if (a.cover && !/^(https:|\/api\/)/.test(al.cover)) al.cover = a.cover;
    return al;
  },
  // A song of a source as a track of the player: the library's copy when it has one.
  track(s) {
    const own = s.lib ? null : this.libSong(s);          // lib: a song of this server's library, lent by a party (see LENT)
    if (own) return own;
    const have = L.byRel.get(s.path);
    if (have) return have;
    const name = (s.artists || [])[0] || 'Unknown Artist';
    const ar = this.artist({ src: s.src, id: s.artist_id, name, key: s.artist_id ? undefined : `@${s.src}-artist:~${name}` });
    const al = this.album({ src: s.src, id: s.album_id, title: s.album || s.title, artist: name, artist_id: s.artist_id, cover: s.cover, key: s.album_id ? undefined : `@${s.src}-album:~${s.id}` });
    const t = { id: L.tracks.length, rel: s.path, title: s.title || 'Untitled', artist: (s.artists || []).join(', ') || name, artistId: ar.id, albumId: al.id, no: +s.track || 0,
                mtime: 0, hc: true, st: norm(s.title || ''), sa: norm((s.artists || []).join(' ')), s: '', src: '', ext: s.src, item: s };
    t.s = `${t.st} ${t.sa} ${norm(al.title)}`;
    L.tracks.push(t); L.byRel.set(t.rel, t); al.trackIds.push(t.id); ar.trackIds.push(t.id);
    if (s.lib && s.src === this.LENT) this.lent.add(t.rel);
    if (!al.cover) al.cover = t.rel;
    if (!ar.cover) ar.cover = t.rel;
    return t;
  },
  // Library songs a listening party plays (PARTY_LENT) or a friend shares (FRIEND_LENT) that this listener doesn't
  // have yet: theirs to hear without cluttering lists, search or mixes. Only party-lent songs are dropped on unlend().
  LENT: '_party', FRIEND: '_friend', lent: new Set(),
  isLent(ext) { return ext === this.LENT || ext === this.FRIEND; },
  // The lent songs not in `keep` ({path: …}) are the party's again. The player lets go of them, and stops when it's on one.
  unlend(keep = {}) {
    const gone = new Set();
    for (const rel of this.lent) {
      if (keep[rel]) continue;
      this.lent.delete(rel);
      const t = L.byRel.get(rel);
      if (t && t.ext === this.LENT) { L.byRel.delete(rel); gone.add(t.id); }
    }
    if (!gone.size) return;
    const stop = gone.has(P.cur);
    if (stop) { endCrossfade(true); D.a.pause(); }
    if (stop || (D.ready && gone.has(D.ready.id))) dropPrepared();
    remapPlayer(L.tracks);
    if (stop) { P.seq++; setDeckSrc(D.i, null); trackChanged(); UI.progress(true); }
    UI.queue();
  },
  // A card for a source's album or artist (the library's own when it has it).
  card(a) {
    if (a.kind === 'artist') { const lib = this.libArtist(a); if (lib) return itArtist(lib); const ar = this.artist(a); return { k: 'artist', id: ar.id, title: ar.name, sub: 'Artist', cover: img(coverUrl(a.cover || ar.cover, 384)), circle: true, ext: a.src }; }
    const lib = this.libAlbum(a);
    if (lib) return itAlbum(lib);
    const al = this.album(a);
    return { k: 'album', id: al.id, title: al.title, sub: [a.type || 'Album', a.year, a.artist].filter(Boolean).join(' • '), cover: img(coverUrl(a.cover || al.cover, 384)), ext: a.src };
  },
  // A key of a source's album or artist page ("@<source>-album:<id>"), or null.
  key(k) { const m = SRC_KEY.exec(k || ''); return m && !m[3].startsWith('~') ? { src: m[1], kind: m[2], id: m[3] } : null; },
  // What the sources have for a search, less what the library has: {sources: [{id, name, get, error, songs, albums, artists}]} of items.
  search(q) {
    q = String(q || '').trim();
    if (!this.on() || q.length < 2) return Promise.resolve(null);
    const hit = this.results.get(q);
    if (hit) return hit;
    const p = this.cachedApi('/api/sources/search?c=2&q=' + encodeURIComponent(q), 6 * 3600e3).then(d => ({ sources: (d && Array.isArray(d.sources) ? d.sources : []).map(s => ({
      ...s, all: s, songs: (s.songs || []).filter(x => !this.libSong(x)), albums: (s.albums || []).filter(x => !this.libAlbum(x)), artists: (s.artists || []).filter(x => !this.libArtist(x)),
    })) })).then(v => { this.got.set(q, v); if (this.got.size > 30) this.got.delete(this.got.keys().next().value); return v; }).catch(e => { this.results.delete(q); throw e; });
    this.results.set(q, p);
    if (this.results.size > 30) this.results.delete(this.results.keys().next().value);
    return p;
  },
  // The sources are asked about a search only when the listener presses Enter (typing searches the library alone),
  // so a search service isn't asked once per letter and doesn't turn the server away. True if that starts a search.
  entered: '',
  enter(q) {
    q = String(q || '').trim();
    if (!this.on() || q.length < 2) return false;
    const fresh = !this.got.has(q) && !this.results.has(q);
    this.entered = q;
    return fresh;
  },
  // Whether pressing Enter would look further for `q`, and the line that says so.
  canLook(q) { q = String(q || '').trim(); return this.on() && q.length >= 2 && !this.got.has(q) && !this.results.has(q); },
  hint(q, touch) {
    if (!this.canLook(q)) return '';
    return `<div class="src-hint" data-act="src-look"><span class="src-hint-ic">${ic('search', 'sm')}</span><span><b>${touch ? 'Tap Search' : 'Press Enter'}</b> to look beyond your library</span></div>`;
  },
  // Search results with the sources' songs, artists and albums mixed in, as if they were the library's. Once Enter
  // asked the sources about `q`, `redraw` is called when they've answered.
  merge(res, q, redraw) {
    q = String(q || '').trim();
    if (!res || !this.on() || q.length < 2) return res;
    const d = this.got.get(q);
    if (!d) {
      if (this.results.has(q)) this.results.get(q).then(() => redraw(), () => redraw());
      else if (this.entered === q) this.search(q).then(() => redraw(), () => redraw());
      return res;
    }
    const fresh = [];
    for (const s of (d.sources || [])) {
      const allArtists = (s.all && Array.isArray(s.all.artists)) ? s.all.artists : [];
      const allSongs = (s.all && Array.isArray(s.all.songs)) ? s.all.songs : [];
      for (const x of (s.songs || [])) { const t = this.track(x); if (!res.songs.includes(t.id)) { res.songs.push(t.id); if (t.ext) fresh.push(x); } }
      // Artists: the source's, which has all they made, also where the library has some of it (a song they're
      // featured on, say). Their page links to the library's.
      for (const x of allArtists) {
        const a = this.artist(x), lib = L.artistByKey.get(String(x.name || '').toLowerCase());
        const i = lib && !lib.ext ? res.artists.indexOf(lib.id) : -1;
        if (i >= 0) res.artists[i] = a.id; else res.artists.push(a.id);
        if (lib && res.top && res.top.k === 'artist' && res.top.id === lib.id) res.top = { k: 'artist', id: a.id };
      }
      res.artists = uniq(res.artists);
      // What the search is for: an artist of that name, when most of the top songs are theirs (or no song has that
      // name); else a song of that name, unless the library's own top result is one.
      const nq = norm(q), ar = [s.top, ...allArtists].find(x => x && x.kind === 'artist' && norm(x.name) === nq);
      const theirs = ar ? allSongs.slice(0, 5).filter(x => (x.artists || []).some(n => norm(n) === nq)).length : 0;
      const song = allSongs.find(x => norm(x.title) === nq);
      const topTrack = res.top && res.top.k === 'track' ? L.tracks[res.top.id] : null;
      const own = !!(topTrack && !topTrack.ext && topTrack.st === nq);
      if (ar && (theirs >= 2 || !song)) res.top = { k: 'artist', id: this.artist(ar).id };
      else if (song && !own) res.top = { k: 'track', id: this.track(song).id };
      for (const x of (s.albums || [])) { const a = this.libAlbum(x) || this.album(x); if (!res.albums.includes(a.id)) res.albums.push(a.id); }
      if (!res.top && s.top) {
        const x = s.top;
        res.top = x.kind === 'artist' ? { k: 'artist', id: (this.libArtist(x) || this.artist(x)).id }
          : x.kind === 'album' ? { k: 'album', id: (this.libAlbum(x) || this.album(x)).id } : { k: 'track', id: this.track(x).id };
      }
    }
    if (!res.top && res.songs.length) res.top = { k: 'track', id: res.songs[0] };
    if (!this.warmedQ.has(q)) {
      this.warmedQ.add(q);
      this.warm(fresh.slice(0, 3));
      // A link to a song, an album or a playlist: that's what's wanted, so its first songs are made all ready to play
      // (the rest are made ready as it plays, as for any list).
      if (/^\s*(https?:\/\/|[\w-]+\.[a-z]{2,}\/)/i.test(q) && !(res.top && res.top.k === 'artist'))
        for (const x of fresh.slice(0, 3)) this.preload(x);
    }
    return res;
  },
  // The artist of that name on a source, for "On <source>" on a library artist's page (or null).
  async findArtist(name) {
    const r = await this.search(name).catch(() => null);
    const n = norm(name);
    for (const s of (r && r.sources) || []) { const a = s.all.artists.find(x => norm(x.name) === n); if (a) return a; }
    return null;
  },
  // An album ({album, songs}) or artist ({artist, songs, albums, singles}) page of a source.
  page(key) {
    const k = this.key(key);
    if (!k) return Promise.reject(new Error("This isn't available"));
    const hit = this.pages.get(key);
    if (hit) return hit;
    const p = this.cachedApi(`/api/sources/${k.src}/${k.kind}/${encodeURIComponent(k.id)}`, 24 * 3600e3)
      .then(d => { this.warm((d.songs || []).filter(x => !this.libSong(x)).slice(0, 2)); return d; }).catch(e => { this.pages.delete(key); throw e; });
    this.pages.set(key, p);
    return p;
  },
  // Get songs ready to start without waiting: the first few results shown, the next song up.
  warm(songs) {
    const by = {};
    for (const s of songs) {
      if (!s || !s.src || !this.byId[s.src] || this.warmed.has(s.path)) continue;     // not a source of theirs (a party's song)
      (by[s.src] = by[s.src] || []).push(s.id);
      this.warmed.add(s.path);
    }
    for (const [sid, ids] of Object.entries(by)) api(`/api/sources/${sid}/warm`, { ids: ids.slice(0, 3) }).catch(() => {});
  },
  // Bring a song, album or artist into the library.
  async get(item, btn) {
    if (!item || !item.id || !item.kind || !this.canGet(item.src)) return;
    if (btn) btn.disabled = true;
    try {
      const label = item.kind === 'song' ? `${(item.artists || []).join(', ')} - ${item.title}` : item.kind === 'album' ? `${item.artist ? item.artist + ' - ' : ''}${item.title}` : item.name;
      const r = await api(`/api/sources/${item.src}/get`, { ...item, label });
      this.asked.add(item.kind + ':' + item.id);
      UI.toast(r.message || `Getting ${label}`);
      this.follow();
      UI.dirty(['search', 'album', 'artist'], true);
    } catch (e) { if (btn) btn.disabled = false; UI.toast(e.message); }
  },
  // A song liked before it's in the library goes into Liked Songs once it's in (Get brings it in; liking doesn't).
  liked(t) { return !!(t && t.ext && (this.isLent(t.ext) ? U.likedSet.has(t.rel) : (t.item && this.likes.has(t.item.path)))); },
  like(t, btn) {
    const on = !this.likes.has(t.item.path);
    if (on) this.likes.set(t.item.path, { ...t.item, at: Date.now() / 1000 }); else this.likes.delete(t.item.path);
    this.saveLikes([t.item.path]);
    $$(`[data-act="like"][data-t="${t.id}"], .pb-like`).filter(b => b.dataset.t != null || curTrack() === t).forEach(b => { b.classList.toggle('liked', on); setUse(b, on ? 'heart-f' : 'heart'); });
    UI.toast(on ? 'Added to Liked Songs' : 'Removed from Liked Songs');
    UI.dirty(['liked', 'library'], true);
    UI.dirty(['home', 'artist', 'profile']);
    return true;
  },
  // They're kept with the listener's account (its preferences), so every device has them, and on this device.
  // `paths`: the ones just liked or unliked (the account is sent those: see Likes).
  saveLikes(paths) {
    const o = {};
    for (const [k, v] of this.likes) { const { link, rel, explicit, ...keep } = v; o[k] = keep; }
    if (!Profiles.activeId) LS.set('axdio_src_likes', o);
    if (U.token) { U.prefs.external_likes = o; paths.forEach(p => Likes.note('ext', p, o[p] || 0)); pushLikes(); }
    else if (Profiles.activeId) saveLocalUser();
  },
  // The account's, once it's read (the first time on the primary profile, it takes what this device liked before).
  fromPrefs() {
    const o = U.token && U.prefs && U.prefs.external_likes;
    if (o && typeof o === 'object') { this.likes = new Map(Object.entries(o)); Likes.over('ext', (p, x) => { if (x) this.likes.set(p, x); else this.likes.delete(p); }); if (!Profiles.activeId) LS.set('axdio_src_likes', o); }
    else if (Profiles.activeId) this.likes = new Map();
    else if (U.token && this.likes.size) this.saveLikes([...this.likes.keys()]);
  },
  addLikes(entries) {
    const more = entries.filter(([k]) => !this.likes.has(k) || !U.fresh).map(([k, v]) => { if (!this.likes.has(k)) this.likes.set(k, v); return k; });
    if (more.length) { this.saveLikes(more); UI.dirty(['liked', 'library'], true); }
  },
  // Songs liked before they were in the library: liked for real once they are.
  likeArrived() {
    if (U.token && !U.fresh) return;                   // the account isn't read yet: which likes there are isn't known
    const gone = [];
    for (const [path, it] of this.likes) {
      const t = this.libSong(it);
      if (!t) continue;
      this.likes.delete(path); gone.push(path);
      if (!U.likedSet.has(t.rel)) { U.likedSet.add(t.rel); U.liked.push(t.rel); markLiked(t.rel, it.at); Likes.note('lib', t.rel, U.likedAt[t.rel]); }
    }
    if (gone.length) { this.saveLikes(gone); pushLikes(); UI.dirty(['liked', 'library'], true); }
  },
  // Liked songs that aren't in the library yet, newest first, as tracks of the player.
  likedTracks() { return [...this.likes.values()].reverse().map(x => this.track(x)).filter(t => t.ext); },
  // Songs like a track (the source's radio of it), for mixes and recommendations: the items once they're in, else
  // null (they're asked for, and `redraw` is called when they come).
  radioOf(t, redraw) {
    const src = t && this.list.find(s => s.radio && (!t.ext || !this.byId[t.ext] || s.id === t.ext));
    if (!src) return null;
    const k = t.rel;
    if (this.radioDone.has(k)) return this.radioDone.get(k);
    if (!this.radios.has(k)) this.radios.set(k, (async () => {
      let id = t.ext && this.byId[t.ext] ? t.item.id : null;
      if (!id) {                                    // the library's song: verify BOTH artist and title on the source
        const r = await this.search(`${t.artist} ${t.title}`);
        const s = ((r && r.sources) || []).find(x => x.id === src.id);
        const wantA = norm((t.artist || '').split(SPLIT)[0] || '').trim(), wantT = baseTitle(t.title);
        const hit = s && s.all.songs.find(x => {
          const arts = (x.artists || []).map(a => norm(a).trim());
          const aOk = !wantA || arts.some(a => a === wantA || (wantA.length >= 4 && (a.startsWith(wantA + ' ') || wantA.startsWith(a + ' '))));
          return aOk && (baseTitle(x.title) === wantT || titlesSimilar(x.title, t.title));
        });
        if (!hit) return [];
        id = hit.id;
      }
      return (await this.cachedApi(`/api/sources/${src.id}/radio/${encodeURIComponent(id)}`, 24 * 3600e3)).songs || [];
    })().then(v => v, () => []).then(v => { this.radioDone.set(k, v); if (redraw) redraw(); return v; }));
    return null;
  },
  // The same, waited for (at most `ms`; [] when the source is slow or has nothing).
  async radioFor(t, ms = 8000) {
    const now = this.radioOf(t);
    if (now) return now;
    const p = t && this.radios.get(t.rel);
    if (!p) return [];
    return Promise.race([p, new Promise(res => setTimeout(() => res([]), ms))]);
  },
  // Of those, the songs the library doesn't have (as tracks), and their albums (as cards).
  newTracks(items, n = 20) { return uniq((items || []).filter(x => !this.libSong(x)).map(x => this.track(x).id)).slice(0, n); },
  newAlbums(items, n = 8) {
    const seen = new Set(), out = [];
    for (const x of items || []) {
      if (!x.album_id || seen.has(x.album_id) || this.libSong(x)) continue;
      seen.add(x.album_id);
      const a = { kind: 'album', src: x.src, id: x.album_id, title: x.album || x.title, artist: (x.artists || [])[0] || '', artist_id: x.artist_id, cover: x.cover, key: `@${x.src}-album:${x.album_id}` };
      if (!this.libAlbum(a)) out.push(this.card(a));
      if (out.length >= n) break;
    }
    return out;
  },
  // A mix with songs from outside the library mixed in (balanced 1:1 for radio mixes, 2:1 otherwise), from the radio
  // of its first song, skipping same/similar titles.
  mixIds(m, redraw) {
    const ids = m.ids.filter(id => L.tracks[id]);
    const seed = L.tracks[ids[0]], items = seed && this.on() ? this.radioOf(seed, redraw) : null;
    const isRadio = !!(m && m.id && (m.id.startsWith('radio:') || m.id.startsWith('artist-radio:')));
    const extra = items ? this.newTracks(items.filter(x => !seed || !titlesSimilar(x.title, seed.title)), isRadio ? Math.max(ids.length, 20) : (Math.ceil(ids.length / 2) || 20)) : [];
    if (!extra.length) return ids;
    const out = [];
    for (let i = 0, j = 0; i < ids.length || j < extra.length; i++) {
      if (i < ids.length) out.push(ids[i]);
      if ((isRadio || i % 2 === 1 || i >= ids.length) && j < extra.length) out.push(extra[j++]);
    }
    return uniq(out);
  },
  // Albums from outside the library like a track, for the home page's recommendations ([] until they're in).
  recFor(t) { const items = t && this.on() ? this.radioOf(t, () => UI.dirty(['home'], true)) : null; return items ? this.newAlbums(items, 6) : []; },
  // A song to find "something different" from: one listened to lately that isn't the very latest.
  seedDifferent() { const h = U.history.map(x => L.byRel.get(x.rel_path)).filter(Boolean); return h[Math.min(2, h.length - 1)] || null; },
  // A shelf of the library's items with others mixed in (one after every two).
  blend(own, more, n = 12) {
    const out = [];
    for (let i = 0, j = 0; out.length < n && (i < own.length || j < more.length); i++) {
      if (i < own.length) out.push(own[i]);
      if ((i % 2 === 1 || i >= own.length) && j < more.length && out.length < n) out.push(more[j++]);
    }
    return out;
  },
  // What the sources said, kept on this device (Cache Storage) for `maxAge`: given at once, and read again in the
  // background when it's more than 10 minutes old, so the next time is up to date.
  async cachedApi(url, maxAge) {
    let c = null;
    try {
      if ('caches' in window) {
        c = await caches.open(META_CACHE);
        const r = await c.match(url);
        const age = r ? Date.now() - +(r.headers.get('x-at') || 0) : Infinity;
        if (r && age < maxAge) {
          const d = await r.json();
          if (age > 600e3 && !this.refreshing.has(url)) {
            this.refreshing.add(url);
            api(url).then(x => this.keep(c, url, x)).catch(() => {}).finally(() => this.refreshing.delete(url));
          }
          return d;
        }
      }
    } catch (e) { /* no storage: ask the server */ }
    const d = await api(url);
    this.keep(c, url, d);
    return d;
  },
  keep(c, url, d) {
    const empty = d && Array.isArray(d.sources) && d.sources.every(s => s.error || !(s.songs.length || s.albums.length || s.artists.length || s.top));
    if (c && !empty) c.put(url, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json', 'x-at': String(Date.now()) } })).catch(() => {});
  },
  refreshing: new Set(),
  // Whether the sources are still looking for `q`.
  searching() { return `<div class="src-banner" role="status"><span class="src-spin2"></span><div><b>Searching for more…</b><small>Finding songs, artists and albums beyond your library</small></div></div><div class="src-sk">${'<div class="src-sk-row"><i></i><span><em></em><em></em></span></div>'.repeat(3)}</div>`; },
  pending(q) { q = String(q || '').trim(); return this.on() && q.length >= 2 && !this.got.has(q) && this.results.has(q); },
  // A song all ready to play (saved by the server ahead of time): the next one up, a link searched for.
  preload(item) {
    if (!item || !item.src || !this.byId[item.src] || this.preloaded.has(item.path)) return;
    this.preloaded.add(item.path);
    this.warmed.add(item.path);
    api(`/api/sources/${item.src}/preload`, { id: item.id }).catch(() => this.preloaded.delete(item.path));
  },
  preloaded: new Set(),
  wasAsked(item) { return !!item && this.asked.has(item.kind + ':' + item.id); },
  // After a Get, look for what came in (for a while), and read the library again when it changed.
  follow() {
    this.until = Date.now() + 30 * 60e3;
    if (this.timer) return;
    this.timer = setInterval(async () => {
      if (Date.now() > this.until) { clearInterval(this.timer); this.timer = 0; return; }
      try {
        const v = await api('/api/library/version');
        if (v.version != null && v.version !== L.version) await refreshLibrary();
      } catch (e) { /* next time */ }
    }, 12000);
  },
  // The library was read again: songs of sources the player holds come back (as the library's copy, once it has one).
  carry(old) {
    const keep = new Set([P.cur, ...P.queue, ...(P.ctx ? P.ctx.ids : []), P.pending && P.pending.id, D.ready && D.ready.id].filter(x => x != null));
    for (const id of keep) {
      const t = old[id];
      if (!t || !t.ext || L.byRel.has(t.rel)) continue;
      const nt = this.track(t.item);
      if (nt.rel !== t.rel) L.byRel.set(t.rel, nt);       // in the library now: the player carries on with its copy
    }
  },
};
// A song from a source is made ready to start as the pointer rests on it (or a finger touches it).
let srcHover = 0;
const srcPrime = e => {
  const row = e.target.closest && e.target.closest('[data-t], [data-k="album"], [data-k="artist"]');
  if (!row) return;
  clearTimeout(srcHover);
  const wait = e.type === 'touchstart' ? 0 : 300;
  if (row.dataset.t != null) { const t = L.tracks[+row.dataset.t]; if (t && t.ext) srcHover = setTimeout(() => Src.warm([t.item]), wait); return; }
  const o = row.dataset.k === 'album' ? L.albums[+row.dataset.id] : L.artists[+row.dataset.id];
  if (o && o.ext && Src.key(o.key) && !Src.pages.has(o.key)) srcHover = setTimeout(() => Src.page(o.key).catch(() => {}), wait);
};
document.addEventListener('mouseover', srcPrime, { passive: true });
document.addEventListener('touchstart', srcPrime, { passive: true });
/* Something to listen to on Home when there's little of your own: music that just came out and a few genres picked at
   random, from outside the library (/api/home/explore; the same for everyone, new every hour). Signed out, it's all
   Home has: other listeners' music is never shown. */
const Explore = {
  data: null, at: 0, busy: false,
  // Shown to someone signed out, and to a listener whose own library is still small.
  wanted() { return !U.token || L.tracks.filter(t => !t.ext && !t.book).length < 60; },
  clear() { this.data = null; this.at = 0; },
  async load() {
    if (this.busy) return;
    this.busy = true; this.at = Date.now();
    try {
      const d = await api('/api/home/explore');
      this.data = { shelves: d.shelves || [], songs: d.songs || [] };
      UI.dirty(['home'], true);
    } catch (e) { this.at = Date.now() - 3540e3; /* offline, or no source to ask: again in a minute */ } finally { this.busy = false; }
  },
  // {shelves: [{title, kicker, items}], songIds} for Home, or null until it's in (and then Home is drawn again).
  get() {
    if (!this.wanted()) return null;
    if (Date.now() - this.at > 3600e3 && Src.on()) this.load();
    if (!this.data) return null;
    return {
      shelves: this.data.shelves.map(sh => ({ title: sh.title, kicker: sh.kicker, items: (sh.albums || []).map(a => itAlbum(Src.libAlbum(a) || Src.album(a))) })).filter(sh => sh.items.length),
      songIds: uniq(this.data.songs.map(x => Src.track(x).id)),
    };
  },
};
// Read the library again from the server (what came in since the player started), keeping what's playing.
async function refreshLibrary() {
  const data = await fetchLibrary();
  if (!data || !Array.isArray(data.library)) return;
  if (data.viewer !== undefined && data.viewer !== libViewer()) {
    // The server says the library is someone else's than the player thinks is signed in: who's signed in is checked
    // again, and when they still differ the player shows an empty library rather than another account's.
    console.warn(`[library] got ${data.viewer || 'the signed-out'} library while ${libViewer() || 'signed out'}: checking the account`);
    if (U.token) await syncUser();
    if (data.viewer !== libViewer()) data.library = [];
  }
  const before = curTrack();
  useLibrary(data, 'server', () => {});
  Src.likeArrived();
  UI.refresh();
  const now = curTrack();
  if (before && now && before.ext && !now.ext) { trackChanged(); UI.toast(`“${now.title}” is in your library now`); }
}

/* ======================================================================
   5. User data (auth, likes, playlists, history, follows)
   ====================================================================== */
const U = {
  token: LS.raw(K.token) || '', username: '', name: '', avatar: '', profileColor: '', prefs: {}, discord: null, passwordLogin: true, presence: false,
  liked: [], likedAt: {}, likedSet: new Set(), playlists: {}, history: [], plays: new Map(), skips: new Map(), follows: [], saved: [],
};
const PROFILE_COLORS = ['#1ed760', '#3b82f6', '#a855f7', '#f43f5e', '#f59e0b', '#14b8a6', '#ec4899', '#6366f1'];
const Profiles = {
  colors: PROFILE_COLORS,
  activeId: LS.raw(K.activeProfile) || '',
  list: [],
  _hooks: [],
  onSwitch(fn) { this._hooks.push(fn); },
  storageKey(base) { return this.activeId ? `${base}:${this.activeId}` : base; },
  _localStore() {
    const raw = LS.get(K.profiles, null);
    if (raw && Array.isArray(raw.list) && raw.list.length) return raw;
    return { list: [{ id: '', name: 'Default', color: '#1ed760', is_primary: true }], data: {} };
  },
  _saveLocalStore(st) { LS.set(K.profiles, st); },
  refreshLocalList() {
    const st = this._localStore();
    this.list = st.list.map(p => {
      const d = p.id ? (st.data[p.id] || {}) : LS.get(K.local, {});
      const pl = p.id ? (d.playlists || {}) : (LS.get(K.playlists, {}) || {});
      const prefs = (d && d.prefs) || {};
      return {
        id: p.id || '', name: p.name || 'Default', avatar: '', color: p.color || '#1ed760',
        is_primary: !p.id, has_pin: !!p.pinHash, clean_mode: !!prefs.clean_mode,
        taste_done: !!(prefs.taste && prefs.taste.done),
        liked_count: (d.liked || []).length, playlist_count: Object.keys(pl).length,
      };
    });
    if (this.activeId && !this.list.some(p => p.id === this.activeId)) {
      this.activeId = ''; LS.setRaw(K.activeProfile, '');
    }
    return this.list;
  },
  current() {
    if (!this.list.length && !U.token) this.refreshLocalList();
    return this.list.find(p => p.id === this.activeId) || this.list[0] || { id: '', name: U.name || U.username || 'Default', avatar: U.avatar || '', color: U.profileColor || '#1ed760', is_primary: true };
  },
  isSecondary() { return !!this.activeId; },
  cleanMode() { return !!(U.prefs && U.prefs.clean_mode); },
  _pinHash(pin) { return pin ? 'lp_' + hashStr('axdio_pin:' + String(pin).trim()) : ''; },
  async verifyPin(pid, pin) {
    const cleanPin = String(pin || '').trim();
    if (U.token) {
      await api('/api/user/profiles/verify-pin', { profile_id: pid || '', pin: cleanPin });
      return true;
    }
    const st = this._localStore();
    const item = st.list.find(p => (p.id || '') === (pid || ''));
    if (!item || !item.pinHash) return true;
    if (this._pinHash(cleanPin) !== item.pinHash) throw new Error('Incorrect PIN.');
    return true;
  },
  async create(name, color, opts = {}) {
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 32);
    if (!clean) throw new Error('Choose a name for the profile.');
    const col = /^#[0-9a-f]{6}$/i.test(color || '') ? color : PROFILE_COLORS[(this.list.length + 1) % PROFILE_COLORS.length];
    const pin = String(opts.pin || '').trim();
    if (pin && !/^\d{4,6}$/.test(pin)) throw new Error('PIN must be 4 to 6 digits.');
    const cleanMode = !!opts.clean_mode;
    if (U.token) {
      const d = await api('/api/user/profiles', { name: clean, color: col, clean_mode: cleanMode, ...(pin ? { pin } : {}) });
      if (Array.isArray(d.profiles)) this.list = d.profiles;
      return d.profile;
    }
    const st = this._localStore();
    if (st.list.length >= 11) throw new Error('You can have at most 10 additional profiles.');
    const pid = 'p_' + Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4);
    const prof = { id: pid, name: clean, color: col, is_primary: false, created: now(), ...(pin ? { pinHash: this._pinHash(pin) } : {}) };
    st.list.push(prof);
    st.data[pid] = { liked: [], liked_at: {}, follows: [], saved: [], history: [], skips: {}, playlists: {}, prefs: { theme_accent: col, clean_mode: cleanMode }, extLikes: [] };
    this._saveLocalStore(st);
    this.refreshLocalList();
    return this.list.find(p => p.id === pid) || prof;
  },
  async rename(pid, name, color, opts = {}) {
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 32);
    if (!clean) throw new Error('Choose a name for the profile.');
    const col = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '';
    const hasPinField = 'pin' in opts;
    const pin = hasPinField ? String(opts.pin || '').trim() : '';
    if (hasPinField && pin && !/^\d{4,6}$/.test(pin)) throw new Error('PIN must be 4 to 6 digits.');
    if (U.token) {
      const target = pid || 'main';
      const payload = { name: clean };
      if (col && pid) payload.color = col;
      if ('clean_mode' in opts) payload.clean_mode = !!opts.clean_mode;
      if (hasPinField) payload.pin = pin;
      const d = await api('/api/user/profiles/' + encodeURIComponent(target), payload, 'PATCH');
      if (Array.isArray(d.profiles)) this.list = d.profiles;
      if (this.activeId === (pid || '')) {
        U.name = clean;
        if (col && pid) { U.profileColor = col; applyAccent(col); }
        if ('clean_mode' in opts) { U.prefs.clean_mode = !!opts.clean_mode; MIX.key = ''; }
        cacheUser();
      }
      return d.profile;
    }
    const st = this._localStore();
    const item = st.list.find(p => (p.id || '') === (pid || ''));
    if (!item) throw new Error('Profile not found.');
    item.name = clean;
    if (col) item.color = col;
    if (hasPinField) { if (pin) item.pinHash = this._pinHash(pin); else delete item.pinHash; }
    if ('clean_mode' in opts) {
      if (pid) { st.data[pid] = st.data[pid] || {}; st.data[pid].prefs = Object.assign({}, st.data[pid].prefs, { clean_mode: !!opts.clean_mode }); }
      else { const loc = LS.get(K.local, {}); loc.prefs = Object.assign({}, loc.prefs, { clean_mode: !!opts.clean_mode }); LS.set(K.local, loc); }
    }
    this._saveLocalStore(st);
    this.refreshLocalList();
    if (this.activeId === (pid || '')) {
      U.name = clean;
      if (col) { U.profileColor = col; applyAccent(col); }
      if ('clean_mode' in opts) { U.prefs.clean_mode = !!opts.clean_mode; MIX.key = ''; }
    }
    return this.list.find(p => (p.id || '') === (pid || ''));
  },
  async remove(pid) {
    if (!pid) throw new Error("Can't delete the main profile.");
    if (U.token) {
      const d = await api('/api/user/profiles/' + encodeURIComponent(pid), undefined, 'DELETE');
      if (Array.isArray(d.profiles)) this.list = d.profiles;
    } else {
      const st = this._localStore();
      st.list = st.list.filter(p => p.id !== pid);
      delete st.data[pid];
      this._saveLocalStore(st);
      this.refreshLocalList();
    }
    LS.del(`${K.recents}:${pid}`); LS.del(`${K.searches}:${pid}`);
    if (this.activeId === pid) await this.switchTo('');
  },
  async switchTo(pid) {
    const nextId = pid || '';
    if (!U.token) saveLocalUser(); else { await Promise.all([Likes.flush(), Pls.flush()]); U.fresh = false; }
    try { pause(); } catch (e) { /* ignore */ }
    this.activeId = nextId;
    LS.setRaw(K.activeProfile, nextId);
    reloadProfileRecents();
    MIX.key = '';
    Taste.clearCache();
    if (U.token) {
      LS.del(K.userCache);
      if (!await syncUser()) Pls.read({});             // never the other profile's playlists
    } else {
      loadLocalUser();
    }
    const cur = this.current();
    const acc = (U.prefs && U.prefs.theme_accent) || (cur && cur.color) || '#1ed760';
    if (nextId && acc) applyAccent(acc);
    else applyAccent(LS.raw(K.accent) || acc);
    if (Taste.has()) Taste.loadRecs(true);
    this._hooks.forEach(fn => { try { fn(cur); } catch (e) { /* ignore */ } });
    UI.dirty(['home', 'library', 'search', 'profile', 'settings']);
    UI.refresh();
    return { profile: cur, needsOnboarding: Taste.needsOnboarding() };
  },
};

const Taste = {
  rec: null,
  _genres: null,
  _busy: false,
  _loadedKey: '',
  get() { return (U.prefs && typeof U.prefs.taste === 'object' && U.prefs.taste) ? U.prefs.taste : {}; },
  has() { const t = this.get(); return !!((t.genres && t.genres.length) || (t.artists && t.artists.length)); },
  sig() {
    const t = this.get();
    const recTag = this.rec ? `${this.rec.libTrackIds.length}:${this.rec.extTrackIds.length}` : '0';
    return [(t.genres || []).join(','), (t.artists || []).map(a => a.name).join(','), recTag].join('/');
  },
  needsOnboarding() {
    const t = this.get();
    if (t.done || t.skipped) return false;
    return U.history.length === 0 && U.liked.length === 0;
  },
  clearCache() { this.rec = null; this._loadedKey = ''; },
  async genres() {
    if (this._genres) return this._genres;
    try {
      const d = await api('/api/taste/genres');
      this._genres = Array.isArray(d.genres) ? d.genres : [];
      return this._genres;
    } catch (e) {
      return ['Pop', 'Hip-Hop', 'Rock', 'Alternative', 'Indie', 'Metal', 'R&B', 'Electronic', 'Lo-Fi', 'Phonk', 'Jazz', 'Classical', 'Country', 'Latin', 'K-Pop', 'Ambient'].map(name => ({ name, count: 0 }));
    }
  },
  async searchArtists(q, genres = []) {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (genres && genres.length) qs.set('genres', genres.slice(0, 6).join(','));
    try {
      return await api('/api/taste/search-artists?' + qs.toString());
    } catch (e) {
      const qn = norm(q || '');
      const local = L.artists
        .filter(a => !a.ext && (!qn || norm(a.name).includes(qn)))
        .sort((a, b) => b.trackIds.length - a.trackIds.length)
        .slice(0, 20)
        .map(a => ({ name: a.name, cover: coverUrl(a.cover, 200), in_library: true, count: a.trackIds.length }));
      return { artists: local, has_external: Src.on() };
    }
  },
  async save(payload) {
    const taste = {
      genres: uniq((payload.genres || []).map(s => String(s || '').trim()).filter(Boolean)).slice(0, 30),
      artists: (payload.artists || []).filter(a => a && a.name).slice(0, 40).map(a => ({
        name: String(a.name).trim(),
        ...(a.key ? { key: a.key } : {}),
        ...(a.cover ? { cover: a.cover } : {}),
        ...(a.ext ? { ext: a.ext } : {}),
      })),
      done: payload.done !== false,
      skipped: !!payload.skipped,
      updated: Date.now() / 1000,
    };
    U.prefs = Object.assign({}, U.prefs, { taste });
    if (U.token) {
      try {
        const d = await api('/api/user/profile', { preferences: { taste } });
        if (d.preferences) U.prefs = d.preferences;
        if (Array.isArray(d.profiles)) Profiles.list = d.profiles;
      } catch (e) { /* keep local copy, retried on next pref save */ }
      cacheUser();
    } else {
      saveLocalUser();
      Profiles.refreshLocalList();
    }
    MIX.key = '';
    this.clearCache();
    if (this.has()) await this.loadRecs(true);
    UI.dirty(['home', 'library', 'profile']);
    UI.refresh();
    return taste;
  },
  async skip() {
    const cur = this.get();
    return this.save({ genres: cur.genres || [], artists: cur.artists || [], done: !!cur.done, skipped: true });
  },
  async loadRecs(force = false) {
    if (!this.has()) { this.clearCache(); return null; }
    const t = this.get();
    const key = [Profiles.activeId, U.username, (t.genres || []).join(','), (t.artists || []).map(a => a.name).join(','), L.tracks.length].join('|');
    if (!force && this._loadedKey === key && this.rec) return this.rec;
    if (this._busy && !force) return this.rec;
    this._busy = true;
    try {
      const d = await api('/api/taste/recommendations', { genres: t.genres || [], artists: t.artists || [] });
      this.rec = this._resolve(d);
      this._loadedKey = key;
      MIX.key = '';
      UI.dirty(['home']);
      UI.refresh();
      return this.rec;
    } catch (e) {
      return this.rec;
    } finally {
      this._busy = false;
    }
  },
  _resolve(d) {
    if (!d || d.empty) return null;
    const lib = d.library || {}, ext = d.external || {};
    const libTrackIds = (lib.tracks || []).map(r => L.byRel.get(r)).filter(t => t && !t.book).map(t => t.id);
    const libArtists = [], seenLa = new Set();
    for (const a of (lib.artists || [])) {
      const ar = L.artistByKey.get(norm(a.name));
      if (ar && !seenLa.has(ar.id)) { seenLa.add(ar.id); libArtists.push(ar); }
    }
    const libAlbums = [], seenLal = new Set();
    for (const a of (lib.albums || [])) {
      const tr = L.byRel.get(a.rel);
      const al = tr ? L.albums[tr.albumId] : null;
      if (al && !al.book && !seenLal.has(al.id)) { seenLal.add(al.id); libAlbums.push(al); }
    }
    const byGenre = {};
    for (const [g, list] of Object.entries(lib.by_genre || {})) {
      const als = [], seen = new Set();
      for (const a of list) {
        const tr = L.byRel.get(a.rel);
        const al = tr ? L.albums[tr.albumId] : null;
        if (al && !al.book && !seen.has(al.id)) { seen.add(al.id); als.push(al); }
      }
      if (als.length) byGenre[g] = als;
    }
    const extArtists = (ext.artists || []).map(a => Src.libArtist(a) || Src.artist(a)).filter(Boolean);
    const extAlbums = (ext.albums || []).map(a => Src.libAlbum(a) || Src.album(a)).filter(Boolean);
    const extTracks = (ext.tracks || []).map(s => Src.libSong(s) || Src.track(s)).filter(Boolean);
    const extTrackIds = extTracks.map(t => t.id);
    const extShelves = (ext.shelves || []).map(sh => ({
      kicker: sh.kicker || '', title: sh.title || '',
      albums: (sh.albums || []).map(a => Src.libAlbum(a) || Src.album(a)).filter(Boolean),
    })).filter(sh => sh.albums.length);
    return {
      libTrackIds, libArtists, libAlbums, byGenre,
      extArtists, extAlbums, extTracks, extTrackIds, extShelves,
      similarNames: d.similar_names || [], hasExternal: !!d.has_external,
    };
  },
};
function setLiked(arr, at) {
  U.liked = uniq((arr || []).filter(x => typeof x === 'string')); U.likedSet = new Set(U.liked);
  const was = at && typeof at === 'object' ? at : U.likedAt || {};
  U.likedAt = {}; U.liked.forEach(r => { if (typeof was[r] === 'number') U.likedAt[r] = was[r]; });
}
// When a song was liked (seconds), kept with the account so Liked Songs is newest first on every device.
function markLiked(rel, at) { U.likedAt = U.likedAt || {}; U.likedAt[rel] = at || Date.now() / 1000; }
// Liked Songs, newest first: the library's and the External songs liked before they're in it, by when they were liked
// (songs liked before times were kept count as oldest, in their old order).
function likedAll() {
  const at = U.likedAt || {}, rows = [], own = new Set();
  U.liked.forEach((r, i) => { const t = L.byRel.get(r); if (t) rows.push([t, at[r] || 0, i]); });
  // One that has just come into the library shows as the library's copy, also before it's moved over (likeArrived).
  [...Src.likes.values()].forEach((x, i) => { const t = Src.track(x); if (t.ext || (!U.likedSet.has(t.rel) && !own.has(t.id))) { own.add(t.id); rows.push([t, x.at || 0, i]); } });
  return rows.sort((a, b) => b[1] - a[1] || b[2] - a[2]).map(x => x[0]);
}
// How many songs Liked Songs shows, wherever it's counted (the sidebar, the profile, pickers): the library's liked
// songs and the outside ones liked before they're in it. Likes of songs no longer here aren't counted.
function likedCount() {
  return L.ready ? likedAll().length : U.liked.length + Src.likes.size;
}
function setHistory(arr) {
  U.history = (arr || []).filter(h => h && h.rel_path).map(h => ({ rel_path: h.rel_path, count: h.count || 1, last_played: h.last_played || '' }));
  U.history.sort((a, b) => String(b.last_played).localeCompare(String(a.last_played)));
  U.plays = new Map(U.history.map(h => [h.rel_path, h.count]));
}
// How often each song was skipped early (rel_path -> count), kept with the account; smarter shuffle plays those less.
function setSkips(obj) {
  U.skips = new Map(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([r, n]) => typeof r === 'string' && n > 0).map(([r, n]) => [r, Math.min(n | 0, 99)]));
}
/* Likes and unlikes on their way to the account. Only what the listener changed is sent, never the whole list: this
   device's list may be an old one (the account couldn't be read, or another device liked songs meanwhile), and sending it
   would take the other likes away. What hasn't reached the server is kept on this device per account and profile, laid
   over what the server says, and sent again until it's there. */
const Likes = {
  KEY: 'axdio_likes_unsent',
  lib: new Map(), ext: new Map(),                      // library song -> when it was liked (0: unliked); source song -> it (0)
  who: '', busy: null, sent: 0,                        // sent: how many times some reached the server
  me: () => (U.username || '?') + '|' + Profiles.activeId,
  _store(fn) {                                         // read again each time: other tabs keep theirs here too
    const all = LS.get(this.KEY, {}) || {}, mine = all[this.who] || {};
    const x = { lib: mine.lib || {}, ext: mine.ext || {} };
    if (!fn) return x;
    fn(x);
    if (Object.keys(x.lib).length || Object.keys(x.ext).length) all[this.who] = x; else delete all[this.who];
    if (Object.keys(all).length) LS.set(this.KEY, all); else LS.del(this.KEY);
  },
  // Whose likes these are. Ones made before the account's name was known ('?') become that account's.
  use() {
    const who = U.token ? this.me() : '';
    if (who === this.who) return;
    const early = this.who.startsWith('?|') && this.who.slice(1) === who.slice(who.lastIndexOf('|')) ? [[...this.lib], [...this.ext]] : null;
    if (early) this._store(x => { x.lib = {}; x.ext = {}; });
    this.who = who; this.lib = new Map(); this.ext = new Map();
    if (!who) return;
    if (early) this._store(x => { Object.assign(x.lib, Object.fromEntries(early[0])); Object.assign(x.ext, Object.fromEntries(early[1])); });
    const x = this._store();
    this.lib = new Map(Object.entries(x.lib)); this.ext = new Map(Object.entries(x.ext));
    if (this.any()) pushLikes();
  },
  any() { return this.lib.size > 0 || this.ext.size > 0; },
  note(kind, k, v) {
    if (!U.token) return;
    this.use();
    this[kind].set(k, v); this._store(x => { x[kind][k] = v; });
  },
  over(kind, fn) { this.use(); this[kind].forEach((v, k) => fn(k, v)); },
  // Signing out. When the session ended by itself (`keep`), what's unsent waits for the same account to sign in again.
  forget(keep) { if (this.who && !keep) this._store(x => { x.lib = {}; x.ext = {}; }); this.who = ''; this.lib = new Map(); this.ext = new Map(); },
  // Sends them. True once there's nothing left to send.
  async flush() {
    while (this.busy) await this.busy;
    if (!U.token) return true;
    this.use();
    if (!this.any()) return true;
    const who = this.who, lib = [...this.lib], ext = [...this.ext];
    const part = list => ({ add: Object.fromEntries(list.filter(x => x[1])), remove: list.filter(x => !x[1]).map(x => x[0]) });
    const body = {};
    if (lib.length) body.likes = part(lib);
    if (ext.length) body.external_likes = part(ext);
    Live.sending++;
    let ok = false;
    this.busy = api('/api/user/sync', body).then(d => { ok = !!d.success; }, () => {});
    await this.busy;
    this.busy = null; Live.sending--;
    if (who !== this.who) return true;                 // signed out or another profile meanwhile
    if (!ok) { Again.need('likes'); return false; }
    const done = (kind, sent) => sent.forEach(([k, v]) => { if (this[kind].get(k) === v) { this[kind].delete(k); this._store(x => { delete x[kind][k]; }); } });
    this.sent++;
    done('lib', lib); done('ext', ext);
    return !this.any();
  },
};
function pushLikes() { Live.mine = now(); pushLikesNow(); }
const pushLikesNow = debounce(() => {
  if (!U.token) { saveLocalUser(); return; }
  cacheUser();
  Likes.flush().then(ok => { if (!ok) UI.toast("Couldn't sync your changes — will retry"); });
}, 500);
/* Playlist changes on their way to the account, the same way: each says how the playlist was before and how it is now
   (or that it was renamed or deleted), and the server puts that change into the playlist as it is there. So a device
   that's behind never undoes what another one changed. They go in the order they were made. */
const Pls = {
  KEY: 'axdio_playlists_unsent',
  srv: {}, log: [], who: '', busy: null, flying: 0, sent: 0,   // srv: as the server has them; flying: how many of `log` are being sent
  copy: pls => Object.fromEntries(Object.entries(pls && typeof pls === 'object' && !Array.isArray(pls) ? pls : {}).filter(x => Array.isArray(x[1])).map(([n, l]) => [n, l.slice()])),
  same(a, b) { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(n => b[n] && b[n].length === a[n].length && a[n].every((r, i) => r === b[n][i])); },
  _store(fn) {                                         // read again each time: other tabs keep theirs here too
    const all = LS.get(this.KEY, {}) || {}, mine = fn(Array.isArray(all[this.who]) ? all[this.who] : []);
    if (mine.length) all[this.who] = mine; else delete all[this.who];
    if (Object.keys(all).length) LS.set(this.KEY, all); else LS.del(this.KEY);
  },
  // Whose playlists these are (see Likes.use).
  use() {
    const who = U.token ? Likes.me() : '';
    if (who === this.who) return;
    const early = this.who.startsWith('?|') && this.who.slice(1) === who.slice(who.lastIndexOf('|')) ? this.log : [];
    if (early.length) this._store(() => []);
    this.who = who; this.log = []; this.srv = {}; this.flying = 0;
    if (!who) return;
    this._store(x => (this.log = x.concat(early)));
    if (this.log.length) { Live.mine = now(); pushLibraryNow(); }
  },
  // The server's playlists with what hasn't reached it yet.
  view() {
    let out = this.copy(this.srv);
    this.log.forEach(c => {
      if (!c.now) { delete out[c.name]; return; }
      if (c.from && out[c.from] && !out[c.name]) out = Object.fromEntries(Object.entries(out).map(([n, l]) => [n === c.from ? c.name : n, l]));
      out[c.name] = c.now.slice();
    });
    return out;
  },
  read(pls) { this.use(); this.srv = this.copy(pls); U.playlists = this.view(); },
  // U.playlists[name] was changed, made or deleted, or renamed from `from`.
  note(name, from) {
    if (!U.token) return;
    this.use();
    const was = this.view(), base = was[from || name] || null, songs = U.playlists[name] ? U.playlists[name].slice() : null;
    if (!from && JSON.stringify(base) === JSON.stringify(songs)) return;
    let c = null;
    if (songs && !from) for (let i = this.log.length - 1; i >= this.flying; i--) {     // more changes to one that's waiting
      const x = this.log[i];
      if (x.name === name && x.now) { c = x; break; }
      if (x.from || !x.now) break;
    }
    if (c) c.now = songs;
    else this.log.push(c = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name, ...(from ? { from } : {}), base, now: songs });
    this._store(x => (x.some(y => y.id === c.id) ? x.map(y => (y.id === c.id ? c : y)) : x.concat(c)));
  },
  forget(keep) { if (this.who && !keep) this._store(() => []); this.who = ''; this.log = []; this.srv = {}; this.flying = 0; },
  // Sends them. True once there's nothing left to send.
  async flush() {
    while (this.busy) await this.busy;
    if (!U.token) return true;
    this.use();
    if (!this.log.length) return true;
    const who = this.who, going = this.log.slice();
    this.flying = going.length; Live.sending++;
    let d = null;
    this.busy = api('/api/user/sync', { playlist_changes: going.map(({ id, ...c }) => c) }).then(x => { d = x; }, () => {});
    await this.busy;
    this.busy = null; Live.sending--;
    if (who !== this.who) return true;                 // signed out or another profile meanwhile
    this.flying = 0;
    if (!d || !d.success) { Again.need('playlists'); return false; }
    const ids = new Set(going.map(c => c.id));
    this.sent++;
    this.log = this.log.filter(c => !ids.has(c.id)); this._store(x => x.filter(c => !ids.has(c.id)));
    this.srv = this.copy(d.playlists);
    const next = this.view();                          // with what other devices changed meanwhile
    if (!this.same(next, U.playlists)) { U.playlists = next; UI.dirty(['playlist', 'library', 'home', 'profile'], true); }
    cacheUser();
    return !this.log.length;
  },
};
/* What couldn't be read or sent (no connection, the server restarting) is tried again until it works: after a few
   seconds, then up to a minute apart, and as soon as there's a connection or the player is back on screen. Without this a
   player that missed one answer while opening kept showing its old saved copy until something else changed. */
const Again = {
  want: new Set(), tries: 0, timer: 0, busy: false,
  need(what) {
    this.want.add(what);
    if (!this.timer && !this.busy) this.timer = setTimeout(() => this.run(), Math.min(60000, 3000 * 2 ** Math.min(5, this.tries++)));
  },
  async run() {
    if (this.busy || !this.want.size) return;
    clearTimeout(this.timer); this.timer = 0; this.busy = true;
    const todo = [...this.want]; this.want.clear();
    try {
      if (todo.includes('likes')) await Likes.flush();
      if (todo.includes('playlists')) await Pls.flush();
      if (todo.includes('user') && U.token && !await Live.account()) this.want.add('user');
      if (todo.includes('library')) await refreshLibrary().catch(() => this.want.add('library'));
    } finally { this.busy = false; }
    if (this.want.size) this.need([...this.want][0]); else this.tries = 0;
  },
};
window.addEventListener('online', () => Again.run());
document.addEventListener('visibilitychange', () => { if (!document.hidden) Again.run(); });
const skipsObj = () => Object.fromEntries([...U.skips].slice(-2000));
function loadLocalUser() {
  Profiles.refreshLocalList();
  const pid = Profiles.activeId;
  if (pid) {
    const st = Profiles._localStore(), d = st.data[pid] || {};
    const cur = st.list.find(p => p.id === pid);
    setLiked(d.liked, d.liked_at); setHistory(d.history); setSkips(d.skips);
    U.follows = d.follows || []; U.saved = d.saved || [];
    U.playlists = (d.playlists && typeof d.playlists === 'object') ? d.playlists : {};
    U.username = ''; U.name = (cur && cur.name) || 'Profile'; U.avatar = ''; U.profileColor = (cur && cur.color) || '#3b82f6';
    U.prefs = (d.prefs && typeof d.prefs === 'object') ? d.prefs : {};
    Src.likes = new Map((d.extLikes || []).filter(x => x && x.path).map(x => [x.path, x]));
  } else {
    const loc = LS.get(K.local, {});
    const cur = Profiles.current();
    setLiked(loc.liked, loc.liked_at); setHistory(loc.history); setSkips(loc.skips);
    U.follows = loc.follows || []; U.saved = loc.saved || [];
    U.playlists = LS.get(K.playlists, {}) || {};
    U.username = ''; U.name = (cur && cur.name !== 'Default') ? cur.name : ''; U.avatar = ''; U.profileColor = (cur && cur.color) || '#1ed760';
    U.prefs = (loc.prefs && typeof loc.prefs === 'object') ? loc.prefs : {};
    Src.likes = new Map(Object.entries(LS.get('axdio_src_likes', {}) || {}));
  }
  Collab.set([], true); Smart.set([], true);
}
function saveLocalUser() {
  const pid = Profiles.activeId;
  if (pid) {
    const st = Profiles._localStore();
    st.data[pid] = {
      liked: U.liked, liked_at: U.likedAt, follows: U.follows, saved: U.saved,
      history: U.history.slice(0, 300), skips: skipsObj(), playlists: U.playlists,
      prefs: U.prefs, extLikes: [...Src.likes.values()],
    };
    Profiles._saveLocalStore(st);
    Profiles.refreshLocalList();
    return;
  }
  LS.set(K.local, { liked: U.liked, liked_at: U.likedAt, follows: U.follows, saved: U.saved, history: U.history.slice(0, 300), skips: skipsObj(), prefs: U.prefs });
  LS.set(K.playlists, U.playlists);
  Profiles.refreshLocalList();
}
function cacheUser() {
  if (!U.token) return;
  LS.set(K.userCache, { username: U.username, name: U.name, avatar: U.avatar, profile_color: U.profileColor, active_profile: Profiles.activeId, profiles: Profiles.list, prefs: U.prefs, liked: U.liked, liked_at: U.likedAt, playlists: Pls.srv, history: U.history.slice(0, 400), skips: skipsObj(), follows: U.follows, saved: U.saved });
}
function applyUser(d) {
  U.username = d.username || ''; U.name = d.display_name || d.name || U.username; U.avatar = d.avatar || '';
  if ('profile_color' in d) U.profileColor = d.profile_color || '';
  if (Array.isArray(d.profiles)) Profiles.list = d.profiles;
  if ('active_profile' in d) { Profiles.activeId = d.active_profile || ''; LS.setRaw(K.activeProfile, Profiles.activeId); }
  U.prefs = d.preferences || d.prefs || {};
  Src.fromPrefs();
  setLiked(d.liked_songs || d.liked, d.liked_at);
  Likes.over('lib', (r, at) => {                       // liked or unliked here and not on the server yet
    if (at && !U.likedSet.has(r)) { U.likedSet.add(r); U.liked.push(r); markLiked(r, at); }
    else if (!at && U.likedSet.has(r)) { U.likedSet.delete(r); U.liked = U.liked.filter(x => x !== r); }
  });
  setHistory(d.history); setSkips(d.skips);
  Pls.read(d.playlists);
  U.follows = d.follows || U.prefs.followed_artists || [];
  U.saved = d.saved || U.prefs.saved_albums || [];
  if ('discord' in d) U.discord = d.discord || null;
  if ('password_login' in d) U.passwordLogin = d.password_login !== false;
  if ('presence' in d) U.presence = !!d.presence;
  if (Profiles.activeId && (U.prefs.theme_accent || U.profileColor)) applyAccent(U.prefs.theme_accent || U.profileColor);
  else if (!LS.raw(K.accent) && U.prefs.theme_accent) applyAccent(U.prefs.theme_accent);
}
async function api(path, body, method) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  headers['X-Auth-Token'] = U.token || '';   // empty when signed out: the server then ignores the browser's session cookie
  if (U.token && Profiles.activeId) headers['X-Axdio-Profile'] = Profiles.activeId;
  if (DEVICE_ID) headers['X-Axdio-Device'] = DEVICE_ID;    // so this device's own changes don't come back to it (Live)
  const res = await fetch(path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let data = null;
  try { data = await res.json(); } catch (e) { /* non-JSON body */ }
  if (!res.ok) { const err = new Error((data && data.error) || `Request failed (${res.status})`); err.status = res.status; throw err; }
  return data || {};
}
// The account from the server. Read again when changes reached the server meanwhile: the answer may be from before them.
async function readAccount() {
  for (;;) {
    const n = Likes.sent + Pls.sent, d = await api('/api/user/sync');
    if (n === Likes.sent + Pls.sent) return d;
  }
}
async function syncUser() {
  if (!U.token) return false;
  try {
    const d = await readAccount();
    if (!d.authenticated) { UI.toast('Your session expired. Please log in again.'); signOut(true); return false; }
    U.fresh = true;
    applyUser(d); cacheUser();
    Smart.refresh();
    Book.load();
    return true;
  } catch (e) { Again.need('user'); return false; }
}
// A playlist changed, was made or deleted, or was renamed from `from`. Without a name: any may have changed.
function pushLibrary(name, from) {
  Live.mine = now();
  (name == null ? Object.keys(U.playlists) : [name]).forEach(n => Pls.note(n, from));
  pushLibraryNow();
}
const pushLibraryNow = debounce(() => {
  if (!U.token) { saveLocalUser(); return; }
  cacheUser();
  Pls.flush().then(ok => { if (!ok && Again.want.has('playlists')) UI.toast("Couldn't sync your changes — will retry"); });
}, 500);
function pushPrefs() { Live.mine = now(); pushPrefsNow(); }
const pushPrefsNow = debounce(() => {
  if (!U.token) { saveLocalUser(); return; }
  U.prefs = Object.assign({}, U.prefs, { followed_artists: U.follows, saved_albums: U.saved });
  const accent = LS.raw(K.accent); if (accent) U.prefs.theme_accent = accent;
  const { external_likes, ...prefs } = U.prefs;          // likes are sent on their own (Likes)
  Live.sending++;
  api('/api/user/profile', { preferences: prefs }).catch(() => { /* retried on next change */ }).finally(() => Live.sending--);
  cacheUser();
}, 700);
// Live: a like, a playlist or a setting changed on another device shows up here at once. The server numbers each
// change to the account; this waits for the next one (a long poll, like Connect's), then fetches only what changed
// and redraws it in place. Its own changes (sent with X-Axdio-Device) don't come back.
let DEVICE_ID = '';
const Live = {
  seq: -1, loopN: 0, mine: 0, sending: 0, at: 0,
  start() {
    if (!U.token || this.running) return;
    this.running = true; this.seq = -1;
    this.loop();
  },
  stop() { this.running = false; this.loopN++; this.seq = -1; },
  async loop() {
    const my = ++this.loopN;
    let fails = 0;
    while (my === this.loopN && U.token) {
      try {
        const d = await api(`/api/changes/wait?since=${this.seq}&device=${encodeURIComponent(DEVICE_ID)}`);
        if (my !== this.loopN) return;
        fails = 0; this.at = now();
        const first = this.seq < 0;
        this.seq = d.seq;
        if (!first && d.kinds && d.kinds.length) await this.apply(d.kinds);
      } catch (e) {
        if (my !== this.loopN) return;
        if (e.status === 401 || e.status === 403 || e.status === 404) { this.running = false; return; }   // signed out, or an older server
        await new Promise(r => setTimeout(r, Math.min(15000, 1000 << Math.min(4, fails++))));
      }
    }
  },
  // Back from the background: a long poll the browser put to sleep may never answer, so start a fresh one.
  wake() { if (this.running && now() - this.at > 40000) { this.at = now(); this.loop(); } },
  // Reads the account again and redraws what changed. False when it couldn't be read.
  async account() {
    const d = await readAccount().catch(() => null);
    if (!d) return false;
    if (!d.authenticated || !U.token) return true;
    U.fresh = true;
    const was = { liked: U.likedSet, pl: JSON.stringify(U.playlists), follows: U.follows.join('\n'), saved: U.saved.join('\n'),
                  ext: [...Src.likes.keys()].join('\n'), plf: JSON.stringify(PlFolders.list()), hist: U.history[0] && U.history[0].rel_path, name: U.name + '\n' + U.avatar };
    applyUser(d); cacheUser(); Ratings.paint();
    const changed = [...was.liked].filter(r => !U.likedSet.has(r)).concat(U.liked.filter(r => !was.liked.has(r)));
    const extChanged = [...Src.likes.keys()].join('\n') !== was.ext;
    if (changed.length || extChanged) {
      changed.forEach(r => { const t = L.byRel.get(r); if (t) refreshLike(t.id); });
      if (extChanged) $$('[data-act="like"][data-t]').forEach(b => refreshLike(b.dataset.t));
      if (P.cur != null) refreshLike(P.cur);
      UI.dirty(['liked', 'library'], true); UI.dirty(['home', 'artist', 'profile']);
    }
    if (JSON.stringify(PlFolders.list()) !== was.plf) UI.dirty(['library', 'plf', 'home'], true);
    if (JSON.stringify(U.playlists) !== was.pl) UI.dirty(['playlist', 'library', 'home', 'profile'], true);
    if (U.follows.join('\n') !== was.follows || U.saved.join('\n') !== was.saved) {
      $$('[data-follow]').forEach(b => { const ar = L.artists[b.dataset.follow]; if (!ar) return; const on = U.follows.includes(ar.key); b.classList.toggle('on', on); b.textContent = on ? 'Following' : 'Follow'; });
      $$('[data-save]').forEach(b => { const al = L.albums[b.dataset.save]; if (!al) return; const on = U.saved.includes(al.key); b.classList.toggle('lit', on); b.innerHTML = ic(on ? 'check-c' : 'add'); });
      UI.dirty(['library', 'home'], true);
    }
    if ((U.history[0] && U.history[0].rel_path) !== was.hist) UI.dirty(['recent', 'home', 'profile']);
    if (U.name + '\n' + U.avatar !== was.name) UI.dirty(['profile', 'settings']);
    Src.likeArrived();
    return true;
  },
  async apply(kinds) {
    const has = k => kinds.includes(k);
    // Changes of our own not yet sent win: wait for them to reach the server first.
    while (now() - this.mine < 800 || this.sending > 0) await new Promise(r => setTimeout(r, 150));
    if (['liked', 'playlists', 'prefs', 'history', 'downloads', 'profile'].some(has) && !await this.account()) Again.need('user');
    // Songs were given to this listener or taken away (an admin, the Downloader, liking one on another device).
    if (has('library')) await refreshLibrary().catch(() => Again.need('library'));
    if (has('smart')) Smart.refresh();
    if (has('collab') && feat('collab')) Collab.refresh();
    if (has('books')) Book.load();
    if (has('podcasts')) Pod.load();
    if (has('friends') && window.AX.Social && window.AX.Social.running) window.AX.Social.tick();
  },
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) Live.wake(); });
// Signed in or out in another tab: this tab starts again as that account (tabs share the sign-in), instead of carrying
// on as the old one and mixing the two.
window.addEventListener('storage', e => { if (e.key === K.token && (e.newValue || '') !== (U.token || '')) location.reload(); });
async function signIn(username, password, register, displayName, inviteCode) {
  const path = register ? '/api/auth/register' : '/api/auth/login';
  const invite = inviteCode != null ? inviteCode : pendingInvite();
  const body = register ? { username, password, display_name: displayName || username, invite_code: invite || undefined } : { username, password };
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.token) throw new Error(d.error || 'Login failed');
  if (register) { try { sessionStorage.removeItem(INVITE_KEY); } catch (e) { /* ignore */ } }
  return finishSignIn(d, username);
}
async function finishSignIn(d, fallbackName) {
  const local = { liked: U.liked.slice(), likedAt: { ...(U.likedAt || {}) }, follows: U.follows.slice(), saved: U.saved.slice(), ext: [...Src.likes] };
  U.token = d.token; LS.setRaw(K.token, d.token); U.fresh = false;
  await syncUser();
  // Carry over anything liked or followed while logged out.
  const extra = local.liked.filter(r => !U.likedSet.has(r) || !U.fresh);
  extra.forEach(r => { markLiked(r, local.likedAt[r]); Likes.note('lib', r, U.likedAt[r]); });
  setLiked(U.liked.concat(local.liked));
  const extraFollows = local.follows.filter(k => !U.follows.includes(k)), extraSaved = local.saved.filter(k => !U.saved.includes(k));
  U.follows = U.follows.concat(extraFollows); U.saved = U.saved.concat(extraSaved);
  if (extra.length) pushLikes();
  if (extraFollows.length || extraSaved.length) pushPrefs();
  Src.addLikes(local.ext);                     // External songs liked while signed out, too
  Radio.load();                               // their own stations
  Pod.load();
  TagEdit.check();
  LS.set(K.local, { history: [] });
  Connect.beat();
  Live.start();
  Src.load();
  Explore.clear();
  refreshLibrary().catch(() => {});             // this account's own library, not what was on screen before
  return d.display_name || d.username || fallbackName;
}
/* Discord: signing in comes back as ?login=<one-time code> (traded for a token here) or ?discord=<outcome>. */
let discordNote = '', linkedNote = '';
async function takeLoginFromUrl() {
  const u = new URL(location.href), code = u.searchParams.get('login'), note = u.searchParams.get('discord'), lnk = u.searchParams.get('linked');
  if (!code && !note && !lnk) return;
  u.searchParams.delete('login'); u.searchParams.delete('discord'); u.searchParams.delete('linked');
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  discordNote = note || '';
  linkedNote = lnk || '';
  if (!code) return;
  try {
    const res = await fetch('/api/auth/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.token) throw new Error(d.error || '');
    U.token = d.token; LS.setRaw(K.token, d.token);   // boot loads the account right after
    discordNote = note === 'welcome' ? 'welcome' : 'signed-in';
  } catch (e) { discordNote = 'error'; }
}
// What to tell the listener about a Discord round trip (once): a message, or 'invite' when an invite code is needed.
const DISCORD_NOTES = {
  error: "Couldn't sign in with Discord. Try again.", cancelled: '', unavailable: "Sign in with Discord isn't set up on this server.",
  'no-account': "There's no account linked to that Discord, and sign-ups are closed. Ask the server admin.", disabled: 'This account has been disabled.',
  linked: 'Discord connected', taken: 'That Discord account is already connected to another account here.',
};
function takeDiscordNote() {
  const n = discordNote; discordNote = '';
  if (!n) return null;
  if (n === 'invite') return { invite: true };
  if (n === 'welcome' || n === 'signed-in') return { text: n === 'welcome' ? `Welcome, ${U.name || U.username}!` : `Signed in as ${U.name || U.username}` };
  return DISCORD_NOTES[n] ? { text: DISCORD_NOTES[n] } : null;
}
function takeLinkedNote() {
  const raw = linkedNote; linkedNote = '';
  if (!raw) return null;
  const [provider, status] = raw.split(':');
  const label = Linked.LABELS[provider] || provider || 'Account';
  if (status === 'connected') return { provider, connected: true, text: `${label} connected` };
  if (status === 'cancelled') return { provider, text: `${label} connection cancelled` };
  if (status === 'unavailable') return { provider, text: `${label} isn't set up on this server yet` };
  return { provider, text: `Couldn't connect ${label}. Try again.` };
}
// The page's address goes along, so Discord sends people back to the address they're using.
const discordUrl = link => '/auth/discord?' + (link ? 'link=1&' : '') + 'o=' + encodeURIComponent(location.origin);
const discordSignIn = () => { location.href = discordUrl(); };
const discordLink = () => { location.href = discordUrl(true); };
async function discordUnlink() { await api('/api/user/discord/unlink', {}); U.discord = null; }
async function discordFinish(invite) {
  const d = await api('/api/auth/discord/finish', { invite_code: invite });
  return finishSignIn(d, d.username);
}
const discordButton = (label = 'Continue with Discord') => featOn('discord_login') ? `<a class="ax-discord" href="${discordUrl()}">${ic('discord')}<span>${esc(label)}</span></a><div class="ax-or"><span>or</span></div>` : '';
/* Discord status: a helper on the listener's computer shows what they play (Discord only accepts that locally). */
const presenceInfo = () => api('/api/user/presence');
async function presenceSetup() {
  const d = await api('/api/user/presence', {});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([d.script], { type: 'text/x-python' }));
  a.download = d.filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  U.presence = true;
  return d;
}
async function presenceOff() { await api('/api/user/presence', undefined, 'DELETE'); U.presence = false; }
// Modules that keep per-account secrets on this device clean up here (social.js: secret chats' device keys).
const SIGNOUT = [() => Live.stop()];
function signOut(silent) {
  const was = U.username;
  SIGNOUT.forEach(f => { try { f(was); } catch (e) { /* keep signing out */ } });
  // The server forgets this browser's session and token too, so nothing it sends afterwards is the account's.
  const bye = U.token ? api('/api/auth/logout', {}).catch(() => {}) : Promise.resolve();
  forgetCachedLibrary(was);
  Likes.forget(silent); Pls.forget(silent); U.fresh = false;
  U.token = ''; LS.del(K.token); LS.del(K.userCache);
  Profiles.activeId = ''; LS.setRaw(K.activeProfile, '');
  reloadProfileRecents();
  Taste.clearCache(); MIX.key = '';
  loadLocalUser();
  UI.refresh();
  Src.load();
  Explore.clear();
  bye.then(() => refreshLibrary()).catch(() => {});   // what someone signed out has (only music shared with everyone)
  if (!silent) UI.toast('Logged out');
}
async function updateProfile(displayName) {
  await api('/api/user/profile', { display_name: displayName });
  U.name = displayName || U.username; cacheUser();
}
// Profile photos are cropped to a square and re-encoded as JPEG here (dropping camera and location data),
// so uploads stay small; the server re-encodes them again.
function pickImage() {
  return new Promise(resolve => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'image/*';
    i.addEventListener('change', () => resolve((i.files && i.files[0]) || null));
    i.click();
  });
}
async function squarePhoto(file, size = 512, noUpscale = false) {
  const fail = new Error("That image couldn't be opened. Try a JPEG or PNG.");
  if (!file || (file.type && !file.type.startsWith('image/'))) throw fail;
  if (file.size > 40 * 1024 * 1024) throw new Error('That image is too large.');
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = im.naturalWidth, h = im.naturalHeight, s = Math.min(w, h);
    if (!s) throw fail;
    if (noUpscale) size = Math.min(size, s);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    x.fillStyle = '#282828'; x.fillRect(0, 0, size, size);
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', .9));
    if (!blob) throw fail;
    return blob;
  } catch (e) { throw e && e.message ? e : fail; }
  finally { URL.revokeObjectURL(url); }
}
async function uploadAvatar(blob) {
  const res = await fetch('/api/user/avatar', { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg', 'X-Auth-Token': U.token }, body: blob, cache: 'no-store' });
  let d = {};
  try { d = await res.json(); } catch (e) { /* non-JSON body */ }
  if (!res.ok) throw new Error(d.error || `Upload failed (${res.status})`);
  U.avatar = d.avatar || ''; cacheUser();
  return U.avatar;
}
async function removeAvatar() { await api('/api/user/avatar', undefined, 'DELETE'); U.avatar = ''; cacheUser(); }
const changePassword = (oldPw, newPw) => api('/api/user/change_password', { old_password: oldPw, new_password: newPw });
// Devices signed in to this account, data export and account deletion.
const listSessions = () => api('/api/user/sessions').then(d => d.sessions || []);
const revokeSession = id => api('/api/user/sessions/revoke', id === 'others' ? { others: true } : { id });
async function exportMyData() {
  const res = await fetch('/api/user/export', { headers: { 'X-Auth-Token': U.token }, cache: 'no-store' });
  if (!res.ok) throw new Error("Couldn't download your data");
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = ((res.headers.get('Content-Disposition') || '').match(/filename=([^;]+)/) || [])[1] || 'axdio-data.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Subsonic-compatible apps sign in with an app password (see the server's Subsonic section).
const subsonicInfo = () => api('/api/user/subsonic');
const scrobbleInfo = () => api('/api/user/scrobbling');
const connectListenBrainz = token => api('/api/user/scrobbling', { service: 'listenbrainz', token });
const disconnectScrobbler = service => api('/api/user/scrobbling', { service, disconnect: true });
const Linked = {
  LABELS: { spotify: 'Spotify', youtube: 'YouTube Music (Google)', ytmusic: 'YouTube Music', lastfm: 'Last.fm', listenbrainz: 'ListenBrainz' },
  info: () => api('/api/user/linked'),
  connectUrl: provider => `/api/user/linked/${encodeURIComponent(provider)}/connect?o=${encodeURIComponent(location.origin)}`,
  connectYtm: cookie => api('/api/user/linked/ytmusic', { cookie }),
  disconnect: provider => api(`/api/user/linked/${encodeURIComponent(provider)}/disconnect`, {}),
  playlists: provider => api(`/api/user/linked/${encodeURIComponent(provider)}/playlists`),
  preview: (provider, id) => api(`/api/user/linked/${encodeURIComponent(provider)}/playlists/${encodeURIComponent(id)}`).then(d => {
    (d.songs || []).forEach(s => { const t = s.rel && L.byRel.get(s.rel); s.id = t ? t.id : null; });
    d.ids = uniq((d.songs || []).map(s => s.id).filter(id => id != null));
    d.missing = (d.songs || []).filter(s => s.id == null);
    return d;
  }),
  async importPlaylists(provider, items) {
    const d = await api(`/api/user/linked/${encodeURIComponent(provider)}/import-playlists`, { items });
    await syncUser();
    return d;
  },
  pullHistory: (provider, commit) => api(`/api/user/linked/${encodeURIComponent(provider)}/history` + (commit ? '?commit=1' : ''), {}),
};
const subsonicPassword = action => api('/api/user/subsonic', { action });
async function deleteAccount(password) {
  await api('/api/user/delete_account', { password });
  signOut(true);
}
function recordPlay(t) {
  if ((t.ext && t.ext !== Src.FRIEND) || t.radio || t.pod) return;
  const iso = new Date().toISOString();
  const i = U.history.findIndex(h => h.rel_path === t.rel);
  const h = i >= 0 ? U.history.splice(i, 1)[0] : { rel_path: t.rel, count: 0 };
  h.count++; h.last_played = iso;
  U.history.unshift(h);
  U.plays.set(t.rel, h.count);
  const sk = U.skips.get(t.rel); if (sk > 1) U.skips.set(t.rel, sk - 1); else if (sk) U.skips.delete(t.rel);
  if (U.token) { api('/api/user/record_play', { rel_path: t.rel }).catch(() => {}); cacheUser(); } else saveLocalUser();
  UI.dirty(['recent', 'home', 'profile']);
}
const notYet = t => { UI.toast(`“${t.title}” isn't in the library yet${Src.canGet(t.ext) ? '. Get it first' : ''}`); };
function toggleLike(t, btn) {
  if (!t) return;
  if (t.radio) { UI.toast("Radio stations can't be added to Liked Songs"); return; }
  if (t.pod) { UI.toast("Podcast episodes can't be added to Liked Songs"); return; }
  if (t.ext && !Src.isLent(t.ext)) { if (!Src.like(t, btn)) notYet(t); return; }      // a lent song joins their library when they like it
  haptic();
  if (U.likedSet.has(t.rel)) {
    U.likedSet.delete(t.rel); U.liked = U.liked.filter(r => r !== t.rel); Likes.note('lib', t.rel, 0);
    UI.toast('Removed from Liked Songs', { action: 'Undo', onAction: () => toggleLike(t) });
  } else {
    U.likedSet.add(t.rel); U.liked.push(t.rel); markLiked(t.rel); Likes.note('lib', t.rel, U.likedAt[t.rel]);
    if (btn) { btn.classList.remove('heart-pop'); void btn.offsetWidth; btn.classList.add('heart-pop'); }
    UI.toast('Added to Liked Songs', { action: 'Change', onAction: () => UI.pickPlaylist([t.id]) });
  }
  pushLikes();
  refreshLike(t.id);
  UI.dirty(['liked', 'library'], true);
  UI.dirty(['home', 'artist', 'profile']);
}
// Like/unlike many songs at once (desktop multi-select).
function setLikedMany(ids, on) {
  ids = ids.filter(id => !L.tracks[id].ext && !L.tracks[id].radio && !L.tracks[id].pod);
  if (!ids.length) return;
  const rels = ids.map(id => L.tracks[id].rel);
  if (on) rels.forEach(r => { if (!U.likedSet.has(r)) { U.likedSet.add(r); U.liked.push(r); markLiked(r); Likes.note('lib', r, U.likedAt[r]); } });
  else { const s = new Set(rels); U.liked = U.liked.filter(r => !s.has(r)); rels.forEach(r => { if (U.likedSet.delete(r)) Likes.note('lib', r, 0); }); }
  pushLikes(); ids.forEach(refreshLike);
  UI.toast(on ? `Added ${count(ids.length, 'song')} to Liked Songs` : `Removed ${count(ids.length, 'song')} from Liked Songs`);
  UI.dirty(['liked', 'library'], true);
}
function toggleFollow(ar) {
  haptic();
  if (U.follows.includes(ar.key)) { U.follows = U.follows.filter(k => k !== ar.key); UI.toast(`Unfollowed ${ar.name}`); }
  else { U.follows.unshift(ar.key); UI.toast(`Following ${ar.name}`); }
  pushPrefs();
  $$(`[data-follow="${ar.id}"]`).forEach(b => { const on = U.follows.includes(ar.key); b.classList.toggle('on', on); b.textContent = on ? 'Following' : 'Follow'; });
  UI.dirty(['library', 'home']);
}
function toggleSaveAlbum(al) {
  haptic();
  const was = U.saved.includes(al.key);
  U.saved = was ? U.saved.filter(k => k !== al.key) : [al.key, ...U.saved];
  UI.toast(was ? 'Removed from Your Library' : 'Added to Your Library');
  pushPrefs();
  $$(`[data-save="${al.id}"]`).forEach(b => { b.classList.toggle('lit', !was); b.innerHTML = ic(was ? 'add' : 'check-c'); });
  UI.dirty(['library']);
}
function addToPlaylist(name, ids) {
  ids = ids.filter(id => !L.tracks[id].ext && !L.tracks[id].radio && !L.tracks[id].pod);
  const list = U.playlists[name] || (U.playlists[name] = []);
  const rels = ids.map(id => L.tracks[id].rel).filter(r => !list.includes(r));
  list.push(...rels);
  pushLibrary(name);
  UI.dirty(['playlist', 'library', 'home'], true);
  return rels.length;
}
// Puts removed items back where they were in `orig`: each goes right before the next item
// that was kept and is still there (or at the end). Items already back are left alone.
function putBack(cur, orig, removed, key = x => x) {
  const drop = new Set(removed), out = cur.slice(), have = new Set(cur.map(key));
  orig.forEach((x, i) => {
    const k = key(x);
    if (!drop.has(k) || have.has(k)) return;
    const next = orig.slice(i + 1).find(n => !drop.has(key(n)) && have.has(key(n)));
    const at = next == null ? -1 : out.findIndex(n => key(n) === key(next));
    out.splice(at < 0 ? out.length : at, 0, x); have.add(k);
  });
  return out;
}
// Returns a function that undoes the removal (the songs go back in their places).
function removeFromPlaylist(name, rels) {
  const list = U.playlists[name]; if (!list) return () => {};
  const drop = new Set(rels), gone = list.filter(r => drop.has(r));
  U.playlists[name] = list.filter(r => !drop.has(r));
  pushLibrary(name);
  UI.dirty(['playlist', 'library'], true);
  return () => {
    const cur = U.playlists[name]; if (!cur || !gone.length) return;
    U.playlists[name] = putBack(cur, list, gone);
    pushLibrary(name);
    UI.dirty(['playlist', 'library', 'home'], true);
  };
}
function reorderPlaylist(name, ids, from, to) {
  const rels = U.playlists[name]; if (!rels) return;
  const list = ids.map(id => L.tracks[id].rel);
  const [m] = list.splice(from, 1); list.splice(to, 0, m);
  U.playlists[name] = list.concat(rels.filter(r => !L.byRel.has(r)));
  pushLibrary(name);
}
// Returns an error message, or '' on success.
function plCreate(name, ids = []) {
  name = String(name || '').trim();
  if (!name) return 'Give your playlist a name';
  if (U.playlists[name]) return 'A playlist with that name already exists';
  U.playlists[name] = [];
  if (ids.length) addToPlaylist(name, ids); else pushLibrary(name);
  UI.dirty(['library', 'home', 'profile'], true);
  return '';
}
function plRename(name, nn) {
  nn = String(nn || '').trim();
  if (!nn || nn === name) return '';
  if (U.playlists[nn]) return 'A playlist with that name already exists';
  const out = {};
  Object.keys(U.playlists).forEach(k => { out[k === name ? nn : k] = U.playlists[k]; });
  U.playlists = out;
  RECENTS.forEach(r => { if (r.k === 'playlist:' + name) r.k = 'playlist:' + nn; });
  LS.set(K.recents, RECENTS);
  PlFolders.rekey('playlist:' + name, 'playlist:' + nn);
  PlCovers.rekey('playlist:' + name, 'playlist:' + nn);
  const srt = PlSort.get(name); if (srt) { PlSort.set(name, ''); PlSort.set(nn, srt); }
  pushLibrary(nn, name);
  UI.dirty(['playlist', 'library', 'home', 'profile'], true);
  return '';
}
function plDelete(name) {
  delete U.playlists[name];
  PlFolders.forget('playlist:' + name);
  PlCovers.forget('playlist:' + name);
  PlSort.set(name, '');
  pushLibrary(name);
  UI.dirty(['library', 'home', 'profile', 'playlist'], true);
}
/* Playlist covers: a picture the listener chose for one of their playlists or smart playlists, shown instead of the
   album mosaic here, in the Android app and in Subsonic apps. The server keeps the pictures; the account's settings
   (preferences.pl_covers) say which playlist has which, with the keys folders use. Signed in only. */
const PlCovers = {
  URL: /^\/api\/playlist-cover\/[0-9a-f]{20}\.jpg$/,
  map() { const m = U.token && U.prefs && U.prefs.pl_covers; return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; },
  url(ck) { const u = ck ? this.map()[ck] : ''; return typeof u === 'string' && this.URL.test(u) ? u : ''; },
  can(ck) { return !!U.token && /^(playlist|spl):/.test(ck || ''); },
  _apply(m) {
    U.prefs = Object.assign({}, U.prefs, { pl_covers: m && typeof m === 'object' ? m : {} });
    cacheUser();
    UI.dirty(['library', 'home', 'playlist', 'spl', 'profile', 'plf'], true);
  },
  async set(ck, blob) {
    const headers = { 'Content-Type': blob.type || 'image/jpeg', 'X-Auth-Token': U.token };
    if (Profiles.activeId) headers['X-Axdio-Profile'] = Profiles.activeId;
    if (DEVICE_ID) headers['X-Axdio-Device'] = DEVICE_ID;
    const res = await fetch('/api/user/playlist-cover?key=' + encodeURIComponent(ck), { method: 'POST', headers, body: blob, cache: 'no-store' });
    let d = {};
    try { d = await res.json(); } catch (e) { /* non-JSON body */ }
    if (!res.ok) throw new Error(d.error || `Upload failed (${res.status})`);
    this._apply(d.pl_covers);
  },
  async remove(ck) { const d = await api('/api/user/playlist-cover?key=' + encodeURIComponent(ck), undefined, 'DELETE'); this._apply(d.pl_covers); },
  // Asks for a picture and makes it the playlist's cover.
  async choose(ck) {
    const file = await pickImage(); if (!file) return;
    try { await this.set(ck, await squarePhoto(file, 1024, true)); UI.toast('Cover changed'); }
    catch (e) { UI.toast(e.message || "Couldn't change the cover"); }
  },
  async reset(ck) {
    try { await this.remove(ck); UI.toast('Cover removed'); } catch (e) { UI.toast(e.message || "Couldn't remove the cover"); }
  },
  rekey(a, b) { const m = this.map(); if (!m[a]) return; m[b] = m[a]; delete m[a]; pushPrefs(); },
  forget(ck) { const m = this.map(); if (!m[ck]) return; delete m[ck]; pushPrefs(); },
};
/* Playlist folders: groups of playlists in Your Library. They're kept with the account's settings
   (preferences.pl_folders) so every device shows the same folders; signed out, they stay on this device. A folder
   holds keys like 'playlist:<name>', 'cpl:<id>' and 'spl:<id>'; a playlist is in one folder at most, and one that's
   gone is skipped (and dropped on the next save). Subsonic apps don't know folders and keep seeing a flat list.
   Which folders are open in the sidebar is remembered per device. */
const PlFolders = {
  MAX: 200, NAME: 100, OPEN: 'axdio_pl_folders_open', LOCAL: 'axdio_pl_folders',
  list() {
    const raw = U.token ? U.prefs && U.prefs.pl_folders : LS.get(this.LOCAL, []);
    return Array.isArray(raw) ? raw.filter(f => f && typeof f.id === 'string' && typeof f.name === 'string' && Array.isArray(f.items)) : [];
  },
  get(id) { return this.list().find(f => f.id === id) || null; },
  alive(ck) { return /^(playlist|cpl|spl):/.test(ck) && !!itFromKey(ck); },
  members(f) { return f ? f.items.filter(ck => this.alive(ck)) : []; },
  of(ck) { return this.list().find(f => f.items.includes(ck)) || null; },
  inAny() { const s = new Set(); this.list().forEach(f => f.items.forEach(ck => s.add(ck))); return s; },
  save(list) {
    list = list.map(f => ({ id: f.id, name: f.name, items: f.items.filter(ck => this.alive(ck)), created: f.created || 0 }));
    if (U.token) { U.prefs.pl_folders = list; pushPrefs(); } else LS.set(this.LOCAL, list);
    UI.dirty(['library', 'plf', 'home'], true);
  },
  // Returns { id } or { error }.
  create(name, cks = []) {
    name = String(name || '').trim().slice(0, this.NAME);
    if (!name) return { error: 'Give your folder a name' };
    const list = this.list();
    if (list.length >= this.MAX) return { error: 'You have the most folders there can be' };
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.forEach(f => { f.items = f.items.filter(ck => !cks.includes(ck)); });
    list.push({ id, name, items: cks.slice(), created: Math.floor(Date.now() / 1000) });
    this.save(list); this.setOpen(id, true);
    return { id };
  },
  rename(id, name) {
    name = String(name || '').trim().slice(0, this.NAME);
    if (!name) return 'Give your folder a name';
    const list = this.list(), f = list.find(x => x.id === id); if (!f) return '';
    f.name = name; this.save(list); return '';
  },
  // The folder goes; its playlists go back to Your Library.
  remove(id) { this.save(this.list().filter(f => f.id !== id)); },
  // Puts a playlist in a folder (or, with no folder, back in Your Library).
  move(ck, id) {
    const list = this.list();
    list.forEach(f => { f.items = f.items.filter(x => x !== ck); });
    const f = id && list.find(x => x.id === id); if (f) f.items.push(ck);
    this.save(list);
  },
  forget(ck) { if (this.of(ck)) this.move(ck, null); },
  rekey(a, b) { const list = this.list(), f = list.find(x => x.items.includes(a)); if (!f) return; f.items = f.items.map(x => (x === a ? b : x)); this.save(list); },
  isOpen(id) { return (LS.get(this.OPEN, []) || []).includes(id); },
  setOpen(id, on) { const s = new Set(LS.get(this.OPEN, []) || []); if (on) s.add(id); else s.delete(id); LS.set(this.OPEN, [...s].filter(x => this.get(x))); },
  ids(id) { return uniq(this.members(this.get(id)).flatMap(ck => { const it = itFromKey(ck); return it ? itemIds(it.k, it.id) : []; })); },
};
/* Hidden songs: songs a listener doesn't want to hear. They stay in their albums and playlists (dimmed there), but
   the player skips them when it moves on through a list, shuffle, radio, mixes and autoplay; picking one by hand
   still plays it. Kept with the account's settings (preferences.hidden, song paths) so every device skips them;
   signed out, they stay on this device. Nobody else sees the list. */
const Hidden = {
  MAX: 5000, LOCAL: 'axdio_hidden', _raw: null, _set: new Set(),
  list() {
    const raw = U.token ? U.prefs && U.prefs.hidden : LS.get(this.LOCAL, []);
    return Array.isArray(raw) ? raw.filter(r => typeof r === 'string') : [];
  },
  rels() { const raw = U.token ? U.prefs && U.prefs.hidden : LS.get(this.LOCAL, []); if (raw !== this._raw) { this._raw = raw; this._set = new Set(this.list()); } return this._set; },
  has(id) { const t = L.tracks[id]; return !!t && (this.rels().has(t.rel) || (Profiles.cleanMode() && !!t.explicit)); },
  any(ids) { return (ids || []).some(id => this.has(id)); },
  count() { return this.rels().size; },
  // Hides (on) or unhides the songs; returns how many changed.
  set(ids, on) {
    const cur = this.list(), have = new Set(cur);
    const rels = uniq((ids || []).map(id => L.tracks[id]).filter(t => t && !t.radio && !t.pod).map(t => t.rel)).filter(r => have.has(r) !== on);
    if (!rels.length) return 0;
    let list = on ? cur.concat(rels) : cur.filter(r => !rels.includes(r));
    if (list.length > this.MAX) list = list.slice(-this.MAX);
    if (U.token) { U.prefs.hidden = list; pushPrefs(); } else LS.set(this.LOCAL, list);
    UI.dirty(['library', 'home', 'playlist', 'album', 'artist', 'liked', 'search', 'mix', 'cpl', 'spl', 'genre', 'decade', 'folder', 'history'], true);
    UI.queue();
    return rels.length;
  },
  // Hide or unhide with a toast that offers Undo.
  toggle(ids, on) {
    const n = this.set(ids, on); if (!n) return;
    const one = n === 1 && L.tracks[ids[0]] ? `"${L.tracks[ids[0]].title}"` : count(n, 'song');
    UI.toast(on ? `${one} won't play unless you pick ${n === 1 ? 'it' : 'them'}` : `${one} will play again`, { action: 'Undo', onAction: () => this.set(ids, !on) });
  },
};
/* Song ratings: 1 to 5 stars a song, set in the song menu and Now Playing (the star you're on again takes the rating
   off). Kept with the account's settings (preferences.ratings, {song path: stars}) so every device, smart playlists
   ("Rating more than 3 stars", "Highest rated") and Subsonic apps have them; signed out, they stay on this device.
   Nobody else sees them. Star groups are elements with data-stars="<track id>" (or "cur": the song playing). */
const Ratings = {
  MAX: 20000, LOCAL: 'axdio_ratings',
  map() { const raw = U.token ? U.prefs && U.prefs.ratings : LS.get(this.LOCAL, {}); return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}; },
  ok: t => !!t && !t.radio && !t.pod && !t.ext && !Book.is(t),
  get(id) { const t = L.tracks[id], n = this.ok(t) ? Math.round(+this.map()[t.rel] || 0) : 0; return n >= 1 && n <= 5 ? n : 0; },
  // Rates the songs n stars (0: no rating); returns how many changed.
  set(ids, n) {
    const m = Object.assign({}, this.map()); let changed = 0;
    for (const id of ids || []) {
      const t = L.tracks[id]; if (!this.ok(t) || (Math.round(+m[t.rel] || 0)) === n) continue;
      if (n) { delete m[t.rel]; m[t.rel] = n; } else delete m[t.rel];
      changed++;
    }
    if (!changed) return 0;
    const keys = Object.keys(m); keys.slice(0, Math.max(0, keys.length - this.MAX)).forEach(k => delete m[k]);
    if (U.token) { U.prefs.ratings = m; pushPrefs(); } else LS.set(this.LOCAL, m);
    this.paint();
    return changed;
  },
  // A tap on star n: rates the song n stars, or takes the rating off when it already had n.
  tap(id, n) { if (this.set([id], this.get(id) === n ? 0 : n) && !this.get(id)) UI.toast('Rating removed'); },
  label: n => n ? `${n} star${n === 1 ? '' : 's'}` : 'Not rated',
  buttons(attr = 'act') { return [1, 2, 3, 4, 5].map(i => `<button type="button" class="star" data-${attr}="rate" data-n="${i}" aria-label="${this.label(i)}" aria-pressed="false">${ic('star')}</button>`).join(''); },
  html(id, cls = '', attr = 'act') { return `<div class="stars${cls ? ' ' + cls : ''}" role="group" aria-label="Your rating" data-stars="${esc(String(id))}" data-attr="${attr}"></div>`; },
  // Brings every star group on the page up to date (and fills empty ones).
  paint() {
    $$('[data-stars]').forEach(el => {
      const id = el.dataset.stars === 'cur' ? P.cur : el.dataset.stars, ok = this.ok(L.tracks[id]);
      el.hidden = !ok; if (!ok) return;
      if (!el.children.length) el.innerHTML = this.buttons(el.dataset.attr || 'act');
      const n = this.get(id);
      [...el.children].forEach((b, i) => { b.classList.toggle('on', i < n); setUse(b, i < n ? 'star-f' : 'star'); b.setAttribute('aria-pressed', String(i + 1 === n)); });
      el.title = n ? `Your rating: ${this.label(n)}` : 'Rate this song';
    });
  },
  // The id of the song a star button belongs to.
  idOf(b) { const box = b.closest('[data-stars]'); return box ? (box.dataset.stars === 'cur' ? P.cur : box.dataset.stars) : null; },
};
/* How a playlist's page shows its songs: its own order or sorted, per playlist on this device.
   Only the view (and what Play plays from it) changes; the saved order stays as it is. */
const PlSort = {
  KEY: 'axdio_pl_sort', OPTS: [['', 'Custom order'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['rating', 'Highest rated']],
  map() { const m = LS.get(this.KEY, {}); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; },
  get(name) { const k = this.map()[name] || ''; return this.OPTS.some(o => o[0] === k) ? k : ''; },
  set(name, k) { const m = this.map(); if (k) m[name] = k; else delete m[name]; LS.set(this.KEY, m); },
  label(k) { return (this.OPTS.find(o => o[0] === k) || this.OPTS[0])[1]; },
  // Track ids in the chosen order; ties keep the playlist's own order (Array.sort is stable).
  apply(ids, k) {
    const by = { title: t => t.title, artist: t => t.artist, album: t => albumOf(t).title }[k];
    if (by) return ids.slice().sort((a, b) => collator.compare(by(L.tracks[a]), by(L.tracks[b])));
    if (k === 'rating') return ids.slice().sort((a, b) => Ratings.get(b) - Ratings.get(a));
    return ids;
  },
};
SIGNOUT.push(() => LS.del(PlSort.KEY));
/* Playlist import and export. Import: a playlist file from another app (M3U/M3U8, CSV such as a Spotify export,
   XSPF, or lines of "Artist - Title") goes to the server, which says which library song each line is; the player
   shows what was found and saves it as a normal playlist. Export: any list of songs as M3U8 or CSV. */
const PlIO = {
  accept: '.m3u,.m3u8,.csv,.tsv,.txt,.xspf,audio/x-mpegurl,audio/mpegurl,text/csv,text/plain',
  // Import from a public playlist URL (M3U/M3U8/XSPF/CSV/Deezer/Spotify/YouTube public page).
  async importUrl(url) {
    const d = await api('/api/playlists/import', { url });
    d.ids = uniq((d.songs || []).map(s => s.rel && L.byRel.get(s.rel)).filter(Boolean).map(t => t.id));
    return d;
  },
  synced: {
    list: () => api('/api/playlists/synced').then(d => d.synced || []),
    add: (url, name, autoGet) => api('/api/playlists/synced', { url, name, auto_get: !!autoGet }),
    remove: id => api('/api/playlists/synced/' + encodeURIComponent(id), undefined, 'DELETE'),
    sync: id => api('/api/playlists/synced/' + encodeURIComponent(id) + '/sync', {}),
  },
  // Opens the file picker; resolves with the chosen file, or null.
  pick() {
    return new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = PlIO.accept; inp.style.display = 'none';
      inp.addEventListener('change', () => { resolve(inp.files[0] || null); inp.remove(); });
      inp.addEventListener('cancel', () => { resolve(null); inp.remove(); });
      document.body.appendChild(inp); inp.click();
    });
  },
  // The server's reading of a file: {name, total, found, songs: [{title, artist, rel|null}]}, with ids for found songs.
  async read(file) {
    if (file.size > 2 * 1024 * 1024) throw new Error('That file is too big for a playlist (2 MB at most).');
    const fd = new FormData(); fd.append('file', file, file.name);
    const headers = {}; if (U.token) headers['X-Auth-Token'] = U.token;
    const res = await fetch('/api/playlists/import', { method: 'POST', headers, body: fd, cache: 'no-store' });
    let d = null; try { d = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error((d && d.error) || "Couldn't read that file");
    d.songs.forEach(s => { const t = s.rel && L.byRel.get(s.rel); s.id = t ? t.id : null; });
    d.ids = uniq(d.songs.map(s => s.id).filter(id => id != null));
    d.missing = d.songs.filter(s => s.id == null);
    return d;
  },
  // A free playlist name: "Name", else "Name (2)" and so on.
  freeName(name) {
    name = String(name || '').trim().slice(0, 80) || 'Imported playlist';
    if (!U.playlists[name]) return name;
    for (let i = 2; ; i++) if (!U.playlists[`${name} (${i})`]) return `${name} (${i})`;
  },
  // Plain text summary of what wasn't found, one song per line (to copy).
  missingText(d) { return d.missing.map(s => s.artist ? `${s.artist} - ${s.title}` : s.title).join('\n'); },
  rows(ids) {
    return ids.map(id => L.tracks[id]).filter(t => t && !t.ext && !t.radio && !t.pod).map(t => ({
      t, album: (L.albums[t.albumId] || {}).name || '', dur: Math.round(t.dur || 0),
    }));
  },
  save(text, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = (String(name || 'Playlist').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim() || 'Playlist') + (type.includes('csv') ? '.csv' : '.m3u8');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
  // M3U8 with the songs' paths in the music folder (other players on the same files find them; Axdio's import does too).
  m3u(name, ids) {
    const line = s => String(s).replace(/[\r\n]+/g, ' ');
    const out = ['#EXTM3U', '#PLAYLIST:' + line(name)];
    for (const r of PlIO.rows(ids)) out.push(`#EXTINF:${r.dur || -1},${line(r.t.artist)} - ${line(r.t.title)}`, r.album ? '#EXTALB:' + line(r.album) : null, r.t.rel);
    PlIO.save(out.filter(x => x != null).join('\n') + '\n', name, 'audio/x-mpegurl');
  },
  csv(name, ids) {
    const q = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const out = ['Title,Artist,Album,Path'];
    for (const r of PlIO.rows(ids)) out.push([r.t.title, r.t.artist, r.album, r.t.rel].map(q).join(','));
    PlIO.save('﻿' + out.join('\r\n') + '\r\n', name, 'text/csv');
  },
};

/* Collaborative playlists: the owner invites friends and everyone on it edits the same list on the server.
   Edits are applied here first so the apps feel instant, then sent; the server merges edits by song path. */
const Collab = {
  list: [], byId: new Map(),
  set(arr, quiet) {
    this.list = Array.isArray(arr) ? arr : [];
    this.byId = new Map(this.list.map(p => [p.id, p]));
    if (U.token) LS.set(K.collab, this.list);
    if (!quiet) UI.dirty(['library', 'playlist', 'cpl', 'home', 'profile', 'user'], true);
  },
  loadCached() { this.set(U.token ? LS.get(K.collab, []) : [], true); },
  async refresh() {
    if (!U.token || !feat('social') || !feat('collab')) { if (this.list.length) this.set([]); return; }
    try { this.set((await api('/api/social/playlists')).playlists || []); } catch (e) { /* offline: keep the cached copy */ }
  },
  get(id) { return this.byId.get(id) || null; },
  rels(id) { const p = this.byId.get(id); return p ? p.tracks.map(t => t.r) : []; },
  ids(id) { return this.rels(id).map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id); },
  owns(p) { return !!p && p.owner === U.username; },
  person(p, name) { return (p && p.people && p.people[name]) || { username: name, display_name: name, avatar: '' }; },
  async op(id, body) {
    try {
      const p = await api(`/api/social/playlists/${encodeURIComponent(id)}`, body);
      const gone = p.deleted || body.op === 'leave';
      this.set(gone ? this.list.filter(x => x.id !== id) : this.list.map(x => x.id === id ? p : x));
      if (gone) PlSort.set('cpl:' + id, '');
      return p;
    } catch (e) { UI.toast(e.message); this.refresh(); throw e; }
  },
  local(id, fn) { const p = this.byId.get(id); if (p) { fn(p); this.set(this.list); } },
  add(id, trackIds) {
    const have = new Set(this.rels(id)), rels = uniq(trackIds.map(i => L.tracks[i] && L.tracks[i].rel).filter(r => r && !have.has(r)));
    if (!rels.length) return 0;
    this.local(id, p => { p.tracks.push(...rels.map(r => ({ r, by: U.username, at: now() / 1000 }))); });
    this.op(id, { op: 'add', rels }).catch(() => {});
    return rels.length;
  },
  // Returns a function that undoes the removal: the server puts the songs back in their places.
  remove(id, rels) {
    const drop = new Set(rels), p0 = this.byId.get(id), orig = p0 ? p0.tracks.slice() : [];
    const gone = orig.filter(t => drop.has(t.r)).map(t => t.r);
    this.local(id, p => { p.tracks = p.tracks.filter(t => !drop.has(t.r)); });
    const done = this.op(id, { op: 'remove', rels }).catch(() => {});
    return () => {
      if (!gone.length) return;
      this.local(id, p => { p.tracks = putBack(p.tracks, orig, gone, t => t.r); });
      done.then(() => this.op(id, { op: 'restore', rels: gone })).catch(() => {});
    };
  },
  move(id, ids, from, to) {
    const list = ids.map(i => L.tracks[i].rel), rest = list.filter((_, i) => i !== from);
    return this.place(id, list[from], to < rest.length ? rest[to] : null);
  },
  // Put one song right before another (or at the end when `before` is null).
  place(id, rel, before) {
    this.local(id, p => {
      const item = p.tracks.find(t => t.r === rel); if (!item) return;
      p.tracks = p.tracks.filter(t => t !== item);
      const at = before == null ? p.tracks.length : p.tracks.findIndex(t => t.r === before);
      p.tracks.splice(at < 0 ? p.tracks.length : at, 0, item);
    });
    return this.op(id, { op: 'move', rel, before }).catch(() => {});
  },
  async create(name, rels = [], collaborators = []) {
    const p = await api('/api/social/playlists', { name, tracks: rels, collaborators });
    this.set([...this.list, p]);
    return p;
  },
  // Turn one of your own playlists into a collaborative one (it moves to the server; the personal copy goes).
  async fromPersonal(name, collaborators) {
    const p = await this.create(name, (U.playlists[name] || []).slice(), collaborators);
    RECENTS.forEach(r => { if (r.k === 'playlist:' + name) r.k = 'cpl:' + p.id; });
    LS.set(K.recents, RECENTS);
    PlFolders.rekey('playlist:' + name, 'cpl:' + p.id);
    plDelete(name);
    return p;
  },
};

/* Smart playlists: rules ("genre is Jazz", "added in the last 30 days") the server fills with songs whenever it's asked,
   so they keep up with the library and your listening. Each comes with its songs (rels) as they were last fetched, and
   with a library source turned on (the Downloader's), External songs that match too: their items come along (items),
   and they become tracks of the player when the playlist is shown or played. */
const SMART_FIELDS = [
  ['genre', 'Genre', 'text'], ['artist', 'Artist', 'text'], ['album', 'Album', 'text'], ['title', 'Title', 'text'],
  ['year', 'Year', 'number'], ['decade', 'Decade', 'decade'], ['added', 'Added', 'date'], ['plays', 'Your plays', 'number'],
  ['played', 'Last played', 'date'], ['liked', 'Liked', 'bool'], ['duration', 'Length in minutes', 'number'], ['format', 'Format', 'format'],
  ['rating', 'Rating', 'rating'], ['similar', 'Similar artists', 'similar'],
];
const SMART_OPS = {
  text: [['is', 'is'], ['not', 'is not'], ['has', 'contains'], ['hasnot', "doesn't contain"], ['starts', 'starts with']],
  number: [['is', 'is'], ['not', 'is not'], ['gt', 'more than'], ['lt', 'less than'], ['range', 'between']],
  year: [['is', 'is'], ['not', 'is not'], ['gt', 'after'], ['lt', 'before'], ['range', 'between']],
  decade: [['is', 'is'], ['not', 'is not'], ['gt', 'after'], ['lt', 'before']],
  date: [['last', 'in the last'], ['notlast', 'not in the last']],
  played: [['last', 'in the last'], ['notlast', 'not in the last'], ['never', 'never']],
  rating: [['is', 'is'], ['not', 'is not'], ['gt', 'more than'], ['lt', 'less than']],
  bool: [['is', 'is']], format: [['is', 'is'], ['not', 'is not']], similar: [['is', 'like'], ['not', 'not like']],
};
// How many artists a "similar artists" rule takes per artist named: the server snaps to these.
const SMART_SIMILAR_N = [[10, 'Closest matches'], [25, 'Close matches'], [50, 'Wider']];
const SMART_SORTS = [['added', 'Recently added'], ['random', 'Shuffled daily'], ['plays', 'Most played'], ['played', 'Recently played'],
  ['year_new', 'Newest releases'], ['year_old', 'Oldest releases'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['longest', 'Longest'], ['shortest', 'Shortest'], ['rating', 'Highest rated']];
const starsText = n => n ? `${n} star${n === 1 ? '' : 's'}` : 'not rated';
const SMART_FORMATS = ['FLAC', 'MP3', 'M4A', 'AAC', 'OGG', 'OPUS', 'WAV'];
// Ready-made starting points for a new smart playlist.
const SMART_PRESETS = [
  { name: 'Recently added', rules: [{ f: 'added', op: 'last', v: 30 }], sort: 'added' },
  { name: 'On repeat', rules: [{ f: 'played', op: 'last', v: 30 }, { f: 'plays', op: 'gt', v: 4 }], sort: 'plays', limit: 50 },
  { name: 'Forgotten favourites', rules: [{ f: 'liked', op: 'is', v: true }, { f: 'played', op: 'notlast', v: 90 }], sort: 'random', limit: 100 },
  { name: 'Top rated', rules: [{ f: 'rating', op: 'gt', v: 3 }], sort: 'rating' },
  { name: 'Never played', rules: [{ f: 'played', op: 'never' }], sort: 'random', limit: 100 },
];
const smartKind = f => (SMART_FIELDS.find(x => x[0] === f) || [])[2] || 'text';
const smartOps = f => SMART_OPS[f === 'year' || f === 'played' ? f : smartKind(f)] || SMART_OPS.text;
// A rule in words: "genre is Jazz", "added in the last 30 days", "never played".
function smartRuleText(r) {
  if (r.f === 'group') { const parts = (r.rules || []).map(smartRuleText).filter(Boolean); return parts.length ? `(${parts.join(r.match === 'all' ? ' and ' : ' or ')})` : ''; }
  const f = SMART_FIELDS.find(x => x[0] === r.f); if (!f) return '';
  const op = (smartOps(r.f).find(o => o[0] === r.op) || [, r.op])[1];
  if (r.f === 'played' && r.op === 'never') return 'never played';
  if (r.f === 'liked') return r.v ? 'liked' : 'not liked';
  if (r.f === 'rating') { const n = +r.v || 0; return r.op === 'gt' ? `rated more than ${starsText(n)}` : r.op === 'lt' && n <= 1 ? 'not rated' : r.op === 'lt' ? `rated less than ${starsText(n)}${n > 1 ? ' or not rated' : ''}` : !n ? (r.op === 'not' ? 'rated' : 'not rated') : `${r.op === 'not' ? 'not ' : ''}rated ${starsText(n)}`; }
  if (r.f === 'similar') return `artists ${r.op === 'not' ? 'not ' : ''}like ${r.v}${r.self === false && r.op !== 'not' ? ` (not ${r.v} themselves)` : ''}${r.side && r.op !== 'not' ? ', side projects too' : ''}`;
  const label = r.f === 'duration' ? 'length' : r.f === 'plays' ? 'plays' : f[1].toLowerCase();
  let v = r.f === 'decade' ? `the ${Math.floor(r.v / 10) * 10}s` : r.f === 'duration' ? `${r.v} min` : String(r.v);
  if (r.op === 'range') v = `${r.v} and ${r.v2}${r.f === 'duration' ? ' min' : ''}`;
  if (smartKind(r.f) === 'date') v = count(+r.v, 'day');
  if (r.f === 'genre' && r.sub) v += ' (and related)';
  return `${label} ${op} ${v}`;
}
function smartSummary(p) {
  const rules = (p.rules || []).map(smartRuleText).filter(Boolean);
  let s = rules.length ? rules.join(p.match === 'any' ? ' or ' : ', ') : 'every song';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (p.limit) s += ` • up to ${count(p.limit, 'song')}`;
  return s;
}
const Smart = {
  list: [], byId: new Map(), genres: [], more: [], ext: [],
  set(arr, quiet) {
    this.list = Array.isArray(arr) ? arr : [];
    this.byId = new Map(this.list.map(p => [p.id, p]));
    if (U.token) LS.set(K.smart, { list: this.list, genres: this.genres, more: this.more, ext: this.ext });
    if (!quiet) UI.dirty(['library', 'spl', 'home', 'profile'], true);
  },
  loadCached() { const c = U.token ? LS.get(K.smart, {}) : {}; this.genres = c.genres || []; this.more = c.more || []; this.ext = c.ext || []; this.set(c.list || [], true); },
  on() { return !!U.token && feat('smartpl'); },
  at: 0,
  // Plays and likes move smart playlists: opening one catches up when the last look is more than a few seconds old.
  catchUp() { if (now() - this.at > 15000) this.refresh(); },
  async refresh() {
    if (!this.on()) { if (this.list.length) this.set([]); return; }
    this.at = now();
    try {
      const d = await api('/api/smart-playlists');
      this.genres = d.genres || []; this.more = d.more_genres || []; this.ext = d.external || [];
      const before = JSON.stringify(this.list), after = d.playlists || [];
      if (JSON.stringify(after) !== before) this.set(after);
    } catch (e) { /* offline: keep the cached copy */ }
  },
  get(id) { return this.byId.get(id) || null; },
  rels(id) { const p = this.byId.get(id); return p ? p.rels : []; },
  ids(id) {
    const p = this.byId.get(id), items = (p && p.items) || {};
    return uniq(this.rels(id).map(r => L.byRel.get(r) || (items[r] ? Src.track(items[r]) : null)).filter(Boolean).map(t => t.id));
  },
  // Its cover: the first albums' artwork, External songs' included.
  cover(p, full) { this.ids(p.id); return plCover(p.rels, 'spl:' + p.id, full); },
  async save(def, id) {
    const p = id ? await api(`/api/smart-playlists/${encodeURIComponent(id)}`, def) : await api('/api/smart-playlists', def);
    this.set(id ? this.list.map(x => x.id === id ? p : x) : [...this.list, p]);
    return p;
  },
  async remove(id) {
    await api(`/api/smart-playlists/${encodeURIComponent(id)}`, undefined, 'DELETE');
    RECENTS.splice(0, RECENTS.length, ...RECENTS.filter(r => r.k !== 'spl:' + id)); LS.set(K.recents, RECENTS);
    this.set(this.list.filter(x => x.id !== id));
    PlCovers.forget('spl:' + id);
  },
  preview: def => api('/api/smart-playlists/preview', def),
};
// The rule editor, the same on phones and computers: smartForm() is its HTML, smartFormInit() wires it up and
// returns { value() } (the playlist as typed, or a string saying what's missing).
function smartForm(p) {
  const d = p || { name: `My Smart Playlist #${Smart.list.length + 1}`, match: 'all', rules: [{ f: 'genre', op: 'is', v: '' }], sort: 'added', limit: 0 };
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class="smart-form">${p ? '' : `<div class="smart-presets"><span class="muted">Start from</span>${SMART_PRESETS.map((x, i) => `<button type="button" class="chip" data-sp-preset="${i}">${esc(x.name)}</button>`).join('')}</div>`}
    <label class="lbl" for="sp-name">Name</label><input class="field" id="sp-name" maxlength="100" value="${esc(d.name)}" placeholder="My smart playlist">
    <div class="smart-match">Songs that match <select class="field sm" id="sp-match" aria-label="Match">${opt([['all', 'all'], ['any', 'any']], d.match)}</select> of these rules</div>
    <div class="smart-rules" id="sp-rules">${(d.rules || []).map(smartRuleItem).join('')}</div>
    <div class="smart-adds"><button type="button" class="btn ghost sm smart-add" data-sp="add">${ic('plus', 'sm')}Add rule</button><button type="button" class="btn ghost sm smart-add" data-sp="group" title="Rules of which any one is enough (or all must match), inside the others: “genre is Synthwave or Darkwave, and not played this month”">${ic('plus', 'sm')}Add group</button></div>
    <div class="smart-row2"><label><span class="lbl">Order</span><select class="field" id="sp-sort">${opt(SMART_SORTS, d.sort)}</select></label>
    <label><span class="lbl">Most songs</span><input class="field" id="sp-limit" type="number" min="0" max="5000" inputmode="numeric" value="${d.limit || ''}" placeholder="No limit"></label></div>
    ${Smart.ext.length ? `<label class="smart-ext"><input type="checkbox" id="sp-ext"${d.ext === false ? '' : ' checked'}><span><b>Include External music</b><small>Songs from ${esc(Smart.ext.join(' and '))} that match, also ones that aren't in the library yet</small></span></label>` : ''}
    <datalist id="sp-artists">${[...new Set(L.artists.filter(a => a.trackIds.length).map(a => a.name))].slice(0, 3000).map(a => `<option value="${esc(a)}">`).join('')}</datalist>
    <datalist id="sp-genres">${Smart.genres.slice(0, 300).concat(Smart.more).map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="smart-count" id="sp-count" aria-live="polite"></div><div class="smart-songs" id="sp-songs"></div>
    <div class="smart-find"><input class="field" id="sp-find" type="search" maxlength="100" autocomplete="off" placeholder="Why isn't a song here? Find it" aria-label="Find a song to see why it isn't in the playlist"><div class="smart-found" id="sp-found"></div></div>
    <div class="form-err" id="sp-err" role="alert"></div></div>`;
}
function smartRuleRow(r) {
  const kind = smartKind(r.f), opt = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  let val = '';
  if (kind === 'bool') val = `<select class="field" data-k="v" aria-label="Value">${opt([['1', 'yes'], ['0', 'no']], r.v === false ? '0' : '1')}</select>`;
  else if (kind === 'decade') { const now = new Date().getFullYear(), ds = []; for (let y = Math.floor(now / 10) * 10; y >= 1920; y -= 10) ds.push([y, `${y}s`]); val = `<select class="field" data-k="v" aria-label="Decade">${opt(ds, r.v != null ? Math.floor(r.v / 10) * 10 : 1990)}</select>`; }
  else if (kind === 'rating') val = `<select class="field" data-k="v" aria-label="Stars">${opt([0, 1, 2, 3, 4, 5].map(n => [n, n ? starsText(n) : 'Not rated']), r.v ?? 4)}</select>`;
  else if (kind === 'format') val = `<select class="field" data-k="v" aria-label="Format">${opt(SMART_FORMATS.map(x => [x.toLowerCase(), x]), String(r.v || 'flac').toLowerCase())}</select>`;
  else if (kind === 'date') val = r.op === 'never' ? '' : `<span class="smart-unit"><input class="field" data-k="v" type="number" min="1" max="36500" inputmode="numeric" value="${esc(r.v ?? 30)}" aria-label="Days"><span>days</span></span>`;
  else if (kind === 'number') val = `<input class="field" data-k="v" type="number" step="any" inputmode="decimal" value="${esc(r.v ?? '')}" aria-label="Value">${r.op === 'range' ? `<span class="smart-and">and</span><input class="field" data-k="v2" type="number" step="any" inputmode="decimal" value="${esc(r.v2 ?? '')}" aria-label="Up to">` : ''}`;
  else val = `<input class="field" data-k="v" value="${esc(r.v ?? '')}" maxlength="200" aria-label="${kind === 'similar' ? 'Artists, separated by commas' : 'Value'}"${r.f === 'genre' ? ' list="sp-genres"' : r.f === 'artist' || kind === 'similar' ? ' list="sp-artists"' : ''}${kind === 'similar' ? ' placeholder="Artists, separated by commas"' : ''} autocomplete="off">`;
  // Similar artists: how far to go from the named ones, and whether they're in too (a "not like" rule always leaves them out).
  // Genre is / is not: subgenres and close relatives too ("Rock" takes Shoegaze, "Hip Hop" takes Rap). On for new rules.
  const sub = r.f === 'genre' && (r.op === 'is' || r.op === 'not') ? `<span class="smart-opts"><label class="smart-check" title="Rock also takes Alternative Rock, Grunge and Shoegaze; Hip Hop takes Rap, Trap and Boom Bap"><input type="checkbox" data-k="sub"${r.sub || (r.sub == null && !r.v) ? ' checked' : ''}>Include subgenres and related genres</label></span>` : '';
  const more = kind === 'similar' ? `<span class="smart-opts"><select class="field sm" data-k="n" aria-label="How similar">${opt(SMART_SIMILAR_N, r.n || 25)}</select>${r.op === 'not' ? '' : `<label class="smart-check"><input type="checkbox" data-k="self"${r.self === false ? '' : ' checked'}>Include these artists</label><label class="smart-check" title="Band members' other bands and solo work: Deftones brings Crosses, Team Sleep and Palms"><input type="checkbox" data-k="side"${r.side ? ' checked' : ''}>Side projects too</label>`}</span>` : sub;
  return `<div class="smart-rule${kind === 'similar' ? ' smart-similar' : ''}"><select class="field" data-k="f" aria-label="Field">${opt(SMART_FIELDS.map(x => [x[0], x[1]]), r.f)}</select><select class="field" data-k="op" aria-label="How">${opt(smartOps(r.f), r.op)}</select><span class="smart-val">${val}</span><button type="button" class="icon-btn smart-x" data-sp="rm" aria-label="Remove rule">${ic('close', 'sm')}</button>${more}<span class="smart-n"></span></div>`;
}
// A group of rules inside the others: "any of these" (or "all of these"), one level deep.
function smartGroupBox(g) {
  const opt = [['any', 'Any'], ['all', 'All']].map(([v, l]) => `<option value="${v}"${(g.match || 'any') === v ? ' selected' : ''}>${l}</option>`).join('');
  return `<div class="smart-group"><div class="smart-ghead"><select class="field sm" data-k="gm" aria-label="Group matches">${opt}</select><span>of these</span><span class="smart-gn"></span><button type="button" class="icon-btn smart-x" data-sp="rmg" aria-label="Remove group">${ic('close', 'sm')}</button></div>
    <div class="smart-grules">${(g.rules || []).map(smartRuleRow).join('')}</div><button type="button" class="btn ghost sm smart-add" data-sp="gadd">${ic('plus', 'sm')}Add rule to group</button></div>`;
}
const smartRuleItem = r => r.f === 'group' ? smartGroupBox(r) : smartRuleRow(r);
// The rules as the form has them: rows, and groups of rows.
function smartRulesOf(box) {
  return [...box.children].map(el => el.classList.contains('smart-group')
    ? { f: 'group', match: el.querySelector('[data-k="gm"]').value, rules: [...el.querySelectorAll('.smart-rule')].map(smartRuleOf) }
    : el.classList.contains('smart-rule') ? smartRuleOf(el) : null).filter(Boolean);
}
const smartFlat = rules => rules.flatMap(r => r.f === 'group' ? r.rules : [r]);
// Why a song is in a playlist being edited, or why not: each rule, whether the song passes it and what it has for it.
function smartWhyHtml(d, def) {
  const line = (x, r) => r.f === 'group'
    ? `<li><span class="${x.ok ? 'smart-yes' : 'smart-no'}">${x.ok ? 'Matches' : "Doesn't match"}</span><span>${x.match === 'all' ? 'All' : 'Any'} of these:<ul>${x.rules.map((y, j) => line(y, r.rules[j])).join('')}</ul></span></li>`
    : `<li><span class="${x.ok ? 'smart-yes' : 'smart-no'}">${x.ok ? 'Matches' : "Doesn't match"}</span><span>${esc(smartRuleText(r))}${x.has && norm(x.has) !== norm(smartRuleText(r)) ? `<small>${esc(x.has)}</small>` : ''}</span></li>`;
  const head = d.in ? 'In the playlist' : d.limited ? `It matches, but the playlist stops at ${count(def.limit, 'song')} (Most songs) before it` : d.passes ? 'It matches, but it isn’t in the playlist' : def.match === 'any' ? 'Not in the playlist: it matches none of the rules' : 'Not in the playlist';
  return `<div class="smart-why"><b>${esc(head)}</b>${d.rules.length ? `<ul>${d.rules.map((x, i) => line(x, def.rules[i])).join('')}</ul>` : ''}</div>`;
}
const smartSongBtn = t => `<button type="button" class="smart-song" data-why="${esc(t.rel)}" aria-expanded="false">${img(coverUrl(t.rel, 96))}<span><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span><span class="smart-wl">Why?</span></button>`;
function smartRuleOf(row) {
  const g = k => { const e = row.querySelector(`[data-k="${k}"]`); return e ? e.value : ''; };
  const r = { f: g('f'), op: g('op') }, kind = smartKind(r.f);
  if (r.op === 'never') return r;
  if (kind === 'bool') r.v = g('v') === '1';
  else if (kind === 'similar') { r.v = g('v').trim(); r.n = +g('n') || 25; const c = row.querySelector('[data-k="self"]'), sd = row.querySelector('[data-k="side"]'); r.self = c ? c.checked : true; if (sd && sd.checked) r.side = true; }
  else if (kind === 'text' || kind === 'format') { r.v = g('v').trim(); const c = row.querySelector('[data-k="sub"]'); if (c) r.sub = c.checked; }
  else { r.v = g('v') === '' ? NaN : +g('v'); if (r.op === 'range') r.v2 = g('v2') === '' ? NaN : +g('v2'); }
  return r;
}
function smartFormInit(root, id) {
  const q = s => root.querySelector(s), rules = q('#sp-rules'), out = q('#sp-count'), err = q('#sp-err');
  const read = () => ({ name: q('#sp-name').value.trim(), match: q('#sp-match').value, sort: q('#sp-sort').value, ext: q('#sp-ext') ? q('#sp-ext').checked : (Smart.get(id) || {}).ext,   // no source on right now: as it was
    limit: Math.max(0, Math.min(5000, parseInt(q('#sp-limit').value, 10) || 0)), rules: smartRulesOf(rules) });
  const songs = q('#sp-songs'), found = q('#sp-found'), find = q('#sp-find');
  const problem = d => {
    for (const r of smartFlat(d.rules)) {
      if ((smartKind(r.f) === 'text' || smartKind(r.f) === 'similar') && !r.v) return 'Fill in every rule, or take out the empty ones.';
      if (Number.isNaN(r.v) || Number.isNaN(r.v2)) return 'Use a number in every number rule.';
    }
    return '';
  };
  let seq = 0;
  const preview = debounce(async () => {
    const d = read(), bad = problem(d), mine = ++seq;
    if (bad) { out.textContent = ''; songs.innerHTML = ''; return; }
    try {
      const r = await Smart.preview(d);
      if (mine !== seq) return;
      // With more than one rule, each says how many songs it lets through, so the one leaving songs out is easy to spot.
      // A group says how many it lets through, and its rules how many each does.
      const per = r.per_rule || [], sim = r.similar || {}, many = smartFlat(d.rules).length > 1;
      const own = (n, what) => (n ? `${count(n, 'song')} ${n === 1 ? 'matches' : 'match'}` : 'No songs match') + ` this ${what} on its own`;
      const say = (row, n, key) => { const el = row.querySelector('.smart-n'); if (el) el.textContent = [smartWho(sim[key]), many && n != null ? own(n, 'rule') : ''].filter(Boolean).join('. '); };
      [...rules.children].forEach((el, i) => {
        if (el.classList.contains('smart-group')) {
          const g = Array.isArray(per[i]) ? per[i] : [null, []];
          el.querySelector('.smart-gn').textContent = g[0] != null ? (g[0] ? `${count(g[0], 'song')}` : 'no songs') : '';
          el.querySelectorAll('.smart-rule').forEach((row, j) => say(row, g[1][j], `${i}.${j}`));
        } else say(el, per[i], String(i));
      });
      out.textContent = r.count ? `${count(r.count, 'song')} ${r.count === 1 ? 'matches' : 'match'} right now${r.external ? ` (${r.external} External)` : ''}${r.duration ? ` • ${fmtLong(r.duration)}` : ''}` : 'No songs match right now';
      // The first songs, as the playlist will have them: tap one to see why it's in.
      const items = r.items || {}, first = (r.rels || []).map(x => L.byRel.get(x) || (items[x] ? Src.track(items[x]) : null)).filter(Boolean).slice(0, 8);
      songs.innerHTML = first.length ? `<div class="smart-sh">First songs${r.count > first.length ? ` of ${nf(r.count)}` : ''}</div>${first.map(smartSongBtn).join('')}` : '';
    } catch (e) { if (mine === seq) { out.textContent = ''; songs.innerHTML = ''; } }
  }, 350);
  // "Why?" on a song: asks the server, shown under it; a second tap closes it.
  const why = async b => {
    const open = b.nextElementSibling && b.nextElementSibling.classList.contains('smart-why');
    root.querySelectorAll('.smart-why').forEach(x => x.remove()); root.querySelectorAll('[data-why]').forEach(x => x.setAttribute('aria-expanded', 'false'));
    if (open) return;
    const d = read(); if (problem(d)) return;
    try {
      const r = await api('/api/smart-playlists/explain', { ...d, rel: b.dataset.why });
      b.insertAdjacentHTML('afterend', smartWhyHtml(r, d)); b.setAttribute('aria-expanded', 'true');
    } catch (e) { err.textContent = e.message; }
  };
  // Why not: find a song of the library by its title or artist.
  const search = debounce(() => {
    const k = norm(find.value.trim());
    if (k.length < 2) { found.innerHTML = ''; return; }
    const hits = [];
    for (const t of L.tracks) { if (t.radio || t.pod) continue; if (norm(t.title + ' ' + t.artist).includes(k) || norm(t.artist + ' ' + t.title).includes(k)) { hits.push(t); if (hits.length >= 6) break; } }
    found.innerHTML = hits.length ? hits.map(smartSongBtn).join('') : '<div class="smart-sh">No song in the library by that name</div>';
  }, 200);
  const redraw = (row, keep) => {
    const r = smartRuleOf(row), ops = smartOps(r.f).map(o => o[0]);
    if (!keep || !ops.includes(r.op)) r.op = ops[0];
    if (!keep) { delete r.v; delete r.v2; }
    row.outerHTML = smartRuleRow(r);
  };
  root.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.k, row = e.target.closest('.smart-rule');
    if (row && k === 'f') redraw(row, false);
    else if (row && k === 'op') redraw(row, true);
    err.textContent = ''; preview();
  });
  // A similar artists rule looks names up on the server: only once the name is typed (on leaving the field, Enter or a
  // pick from the list), not for every letter.
  root.addEventListener('input', e => {
    if (e.target === find) { search(); return; }
    err.textContent = ''; if (!e.target.closest('.smart-similar')) preview();
  });
  find.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
  root.addEventListener('click', e => {
    const w = e.target.closest('[data-why]'); if (w) { why(w); return; }
    const b = e.target.closest('[data-sp], [data-sp-preset]'); if (!b) return;
    if (b.dataset.spPreset != null) {
      const p = SMART_PRESETS[+b.dataset.spPreset];
      q('#sp-name').value = p.name; q('#sp-match').value = 'all'; if (q('#sp-ext')) q('#sp-ext').checked = true; q('#sp-sort').value = p.sort; q('#sp-limit').value = p.limit || '';
      rules.innerHTML = p.rules.map(smartRuleItem).join('');
    } else if (b.dataset.sp === 'add') {
      rules.insertAdjacentHTML('beforeend', smartRuleRow({ f: 'genre', op: 'is', v: '' }));
      const last = rules.lastElementChild.querySelector('[data-k="v"]'); if (last) last.focus();
    } else if (b.dataset.sp === 'group') {
      // Starts as "any of" two rules (or "all of" when the playlist wants any): the usual "this or that, and the rest".
      rules.insertAdjacentHTML('beforeend', smartGroupBox({ match: q('#sp-match').value === 'any' ? 'all' : 'any', rules: [{ f: 'genre', op: 'is', v: '' }, { f: 'genre', op: 'is', v: '' }] }));
      const first = rules.lastElementChild.querySelector('[data-k="v"]'); if (first) first.focus();
    } else if (b.dataset.sp === 'gadd') {
      const box = b.closest('.smart-group').querySelector('.smart-grules');
      if (smartFlat(read().rules).length >= 20) { err.textContent = 'A smart playlist can have up to 20 rules.'; return; }
      box.insertAdjacentHTML('beforeend', smartRuleRow({ f: 'genre', op: 'is', v: '' }));
      const last = box.lastElementChild.querySelector('[data-k="v"]'); if (last) last.focus();
    } else if (b.dataset.sp === 'rmg') b.closest('.smart-group').remove();
    else if (b.dataset.sp === 'rm') {
      const g = b.closest('.smart-group'); b.closest('.smart-rule').remove();
      if (g && !g.querySelector('.smart-rule')) g.remove();     // its last rule gone: so is the group
    }
    preview();
  });
  preview();
  return {
    value() {
      const d = read(), bad = !d.name ? 'Give the playlist a name.' : problem(d);
      if (bad) { err.textContent = bad; return bad; }
      return d;
    },
    async save() {
      const d = this.value(); if (typeof d === 'string') return null;
      try { return await Smart.save(d, id); } catch (e) { err.textContent = e.message; return null; }
    },
  };
}
// Who a "similar artists" rule found: the ones with songs here first. "From what this server knows" when the lookup
// on ListenBrainz is off or had nothing.
function smartWho(x) {
  if (!x) return '';
  const from = x.from === 'library' ? ' (from what this server knows)' : '';
  const side = x.side && x.side.length ? `Side projects here: ${x.side.slice(0, 6).join(', ')}${x.side.length > 6 ? ` and ${nf(x.side.length - 6)} more` : ''}. ` : '';
  if (!x.count) return `${side}No similar artists found for these names`;
  if (!x.here_count) return `${side}${count(x.count, 'similar artist')} found${from}, none with songs here yet: ${x.others.slice(0, 5).join(', ')}`;
  const shown = x.here.slice(0, 6), rest = x.here_count - shown.length;
  return `${side}${count(x.count, 'similar artist')} found${from}. With songs here: ${shown.join(', ')}${rest > 0 ? ` and ${nf(rest)} more` : ''}`;
}
const fmtLong = s => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} hr ${m} min` : `${m} min`; };

/* Recently opened / played contexts, and recent searches (both mutated in place, scoped per active profile). */
const _safeRecents = arr => (Array.isArray(arr) ? arr.filter(r => r && typeof r === 'object' && typeof r.k === 'string') : []);
const _safeSearches = arr => (Array.isArray(arr) ? arr.filter(s => s && typeof s === 'object' && typeof s.k === 'string' && s.key != null) : []);
const RECENTS = _safeRecents(LS.get(Profiles.storageKey(K.recents), []));
function touchRecent(k) {
  if (!k) return;
  const next = [{ k, t: now() }, ...RECENTS.filter(r => r.k !== k)].slice(0, 80);
  RECENTS.splice(0, RECENTS.length, ...next);
  LS.set(Profiles.storageKey(K.recents), RECENTS);
  UI.dirty(['home', 'library']);
}
const recentTs = k => { const r = RECENTS.find(x => x.k === k); return r ? r.t : 0; };
const SEARCHES = _safeSearches(LS.get(Profiles.storageKey(K.searches), []));
function rememberSearch(k, key) {
  if (!k || key == null) return;
  const next = [{ k, key }, ...SEARCHES.filter(s => !(s.k === k && s.key === key))].slice(0, 20);
  SEARCHES.splice(0, SEARCHES.length, ...next); LS.set(Profiles.storageKey(K.searches), SEARCHES);
}
function forgetSearch(k, key) { const i = SEARCHES.findIndex(s => s.k === k && s.key === key); if (i >= 0) SEARCHES.splice(i, 1); LS.set(Profiles.storageKey(K.searches), SEARCHES); }
function clearSearches() { SEARCHES.splice(0, SEARCHES.length); LS.set(Profiles.storageKey(K.searches), SEARCHES); }
function reloadProfileRecents() {
  const r = _safeRecents(LS.get(Profiles.storageKey(K.recents), [])), s = _safeSearches(LS.get(Profiles.storageKey(K.searches), []));
  RECENTS.splice(0, RECENTS.length, ...r);
  SEARCHES.splice(0, SEARCHES.length, ...s);
}

/* ======================================================================
   6. Offline downloads & audio effects
   ====================================================================== */
const Off = {
  set: new Set(), active: new Map(), queue: [], running: 0, ctrl: new Map(), persisted: false,
  async init() {
    if (!('caches' in window)) return;
    try {
      const keys = await (await caches.open(AUDIO_CACHE)).keys();
      for (const k of keys) { const p = new URL(k.url, location.origin).searchParams.get('path'); if (p) this.set.add(p); }
    } catch (e) { /* storage unavailable */ }
  },
  state(rel) { return this.set.has(rel) ? 'done' : (this.active.has(rel) || this.queue.includes(rel)) ? 'busy' : ''; },
  summary(ids) {
    let done = 0, busy = 0, pct = 0;
    for (const id of ids) {
      const r = L.tracks[id].rel;
      if (this.set.has(r)) { done++; pct += 100; } else if (this.active.has(r)) { busy++; pct += this.active.get(r); } else if (this.queue.includes(r)) busy++;
    }
    return { done, busy, total: ids.length, pct: ids.length ? pct / ids.length : 0 };
  },
  enqueue(rels) {
    rels = rels.filter(r => { const t = L.byRel.get(r); return !(t && (t.ext || t.radio || t.pod)); });
    if (!feat('offline')) { UI.toast('Downloads are turned off on this server'); return 0; }
    if (!('caches' in window)) { UI.toast('Downloads are not supported in this browser'); return 0; }
    const add = rels.filter(r => !this.set.has(r) && !this.active.has(r) && !this.queue.includes(r));
    this.queue.push(...add);
    if (!this.persisted && navigator.storage && navigator.storage.persist) { this.persisted = true; navigator.storage.persist().catch(() => {}); }
    add.forEach(r => dlChanged(r));
    this.save(); this.pump();
    return add.length;
  },
  save() { LS.set(K.dlQueue, this.queue.concat([...this.active.keys()])); },
  pump() {
    while (this.running < 2 && this.queue.length) {
      const rel = this.queue.shift();
      this.running++;
      this.download(rel).finally(() => { this.running--; this.save(); this.pump(); });
    }
  },
  async download(rel) {
    const ctrl = new AbortController();
    this.ctrl.set(rel, ctrl); this.active.set(rel, 1); dlChanged(rel);
    try {
      const res = await fetch(streamUrl(rel), { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
      const total = +res.headers.get('Content-Length') || 0, reader = res.body.getReader(), chunks = [];
      let got = 0, lastPct = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        if (total) { const pct = Math.min(99, Math.round(got / total * 100)); if (pct - lastPct >= 3) { lastPct = pct; this.active.set(rel, pct); dlChanged(rel); } }
      }
      const type = res.headers.get('Content-Type') || 'audio/flac';
      const blob = new Blob(chunks, { type });
      await (await caches.open(AUDIO_CACHE)).put(streamUrl(rel), new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } }));
      this.set.add(rel);
    } catch (e) {
      if (e.name !== 'AbortError') {
        const t = L.byRel.get(rel);
        UI.toast(e.name === 'QuotaExceededError' ? 'Your device is out of storage for downloads' : `Download failed${t ? `: ${t.title}` : ''}`);
      }
    } finally {
      this.active.delete(rel); this.ctrl.delete(rel); dlChanged(rel);
      if (!this.active.size && !this.queue.length) UI.dirty(['downloads', 'library']);
    }
  },
  cancel(rels) {
    const s = new Set(rels);
    this.queue = this.queue.filter(r => !s.has(r));
    rels.forEach(r => { const c = this.ctrl.get(r); if (c) c.abort(); dlChanged(r); });
    this.save();
  },
  async remove(rels) {
    this.cancel(rels);
    try {
      const c = await caches.open(AUDIO_CACHE);
      await Promise.all(rels.filter(r => this.set.has(r)).map(r => c.delete(streamUrl(r))));
    } catch (e) { /* ignore */ }
    rels.forEach(r => { this.set.delete(r); dlChanged(r); });
    UI.dirty(['downloads', 'library']);
  },
  async removeAll() {
    this.cancel([...this.queue, ...this.active.keys()]);
    try { await caches.delete(AUDIO_CACHE); } catch (e) { /* ignore */ }
    const rels = [...this.set]; this.set.clear();
    rels.forEach(dlChanged);
    UI.dirty(['downloads', 'library', 'settings'], true);
  },
};
const RING_C = 2 * Math.PI * 6;
const ring = (pct, cls = '') => `<svg class="ring ${cls}" viewBox="0 0 16 16"><circle class="bg" cx="8" cy="8" r="6"/><circle class="fg" cx="8" cy="8" r="6" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="${(RING_C * (1 - clamp(pct, 3, 100) / 100)).toFixed(2)}"/></svg>`;
function dlBadge(rel) {
  const st = Off.state(rel);
  if (st === 'done') return `<span class="badge-dl" title="Downloaded">${ic('arrow-dn')}</span>`;
  if (st === 'busy') return ring(Off.active.get(rel) || 0);
  return '';
}
let dlCtxRaf = 0;
function dlChanged(rel) {
  const t = L.byRel.get(rel); if (!t) return;
  $$(`[data-dl="${t.id}"]`).forEach(s => { s.innerHTML = dlBadge(rel); });
  if (!dlCtxRaf) dlCtxRaf = requestAnimationFrame(() => { dlCtxRaf = 0; $$('[data-dlc]').forEach(updateDlButton); });
}
function updateDlButton(b) {
  const ctx = CTX.get(b.dataset.dlc); if (!ctx) return;
  const s = Off.summary(ctx.ids);
  b.classList.toggle('lit', s.total > 0 && s.done === s.total);
  b.innerHTML = s.busy ? ring(s.pct, 'lg') : ic(s.total && s.done === s.total ? 'dl-f' : 'dl');
  b.setAttribute('aria-label', s.busy ? 'Downloading' : s.done === s.total ? 'Downloaded' : 'Download');
}
async function toggleCtxDownload(ctx) {
  const s = Off.summary(ctx.ids), rels = ctx.ids.map(id => L.tracks[id].rel);
  if (s.busy) {
    if (await UI.confirm({ title: 'Stop downloading?', text: `${ctx.name} will stop downloading. Songs already saved stay on this device.`, ok: 'Stop' })) Off.cancel(rels);
  } else if (s.total && s.done === s.total) {
    if (await UI.confirm({ title: 'Remove from downloads?', text: `You won't be able to play ${ctx.name} offline.`, ok: 'Remove', danger: true })) { Off.remove(rels); UI.toast('Removed from downloads'); }
  } else {
    const n = Off.enqueue(rels);
    haptic(12);
    UI.toast(n ? `Downloading ${count(n, 'song')}` : 'Already downloaded');
  }
}

const EQ_BANDS = [60, 150, 400, 1000, 2400, 15000];
const EQ_PRESETS = {
  flat: ['Flat', [0, 0, 0, 0, 0, 0]], bass: ['Bass Booster', [6, 4.5, 2, 0, 0, 0]], bassdown: ['Bass Reducer', [-6, -4, -2, 0, 0, 0]],
  treble: ['Treble Booster', [0, 0, 0, 1.5, 4, 6]], vocal: ['Vocal Booster', [-2, -1, 2, 4, 3, 0]], hiphop: ['Hip-Hop', [5, 4, 1, -1, 1, 3]],
  electronic: ['Electronic', [4.5, 3, 0, -2, 2, 4.5]], rock: ['Rock', [4, 2.5, -1, -1, 2, 4]], pop: ['Pop', [-1, 1.5, 3, 3, 1, -1]],
  acoustic: ['Acoustic', [3, 2, 1, 1.5, 2, 2.5]], loud: ['Loudness', [5, 3, 0, -1, 2.5, 5]], night: ['Late Night', [2.5, 1.5, 0, 0, -1.5, -3]],
};
// Safari on iPhone and iPad can stop a Web Audio graph while the screen is locked; the settings say so there.
const IOS_FX_NOTE = 'On iPhone and iPad, the equalizer, volume boost and normalization can go quiet while the screen is locked (Safari stops them). The sound comes back when you open Axdio again; leave them off to listen with the screen locked.';
const eqLabel = () => S.eqOn ? (EQ_PRESETS[S.eqPreset] ? EQ_PRESETS[S.eqPreset][0] : 'Custom') : 'Off';
// Web Audio graph built only when an effect is on; plain <audio> keeps iOS background playback reliable.
// Both decks feed one input node so crossfades pass through the same EQ.
// The visuals (immersive.js) set `viz` and read the analyser tapped off the end of the chain.
const FX = {
  ctx: null, srcs: [], input: null, eq: [], comp: null, gain: null, limit: null, analyser: null, viz: false, away: null, room: null,
  needed() { return this.viz || S.karaoke || S.boost > 1 || S.normalize || (S.eqOn && S.eq.some(v => v)); },
  // Sing along (web/app/karaoke.js): left minus right cancels whatever sits dead centre, usually the lead vocal;
  // the bass (also centred) comes back through a low-pass so the beat stays.
  karaoke() {
    if (this.kara) return this.kara;
    const c = this.ctx, up = c.createGain(), split = c.createChannelSplitter(2), side = c.createGain(), inv = c.createGain(), low = c.createBiquadFilter(), out = c.createGain();
    // Two channels in, always: a mono song is spread to both sides first (and then cancels, as everything in it is centred).
    up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers';
    inv.gain.value = -1; low.type = 'lowpass'; low.frequency.value = 150; low.Q.value = .7; out.gain.value = 1.25;
    up.connect(split); split.connect(side, 0); split.connect(inv, 1); inv.connect(side); side.connect(out); low.connect(out);
    return (this.kara = { up, split, side, inv, low, out });
  },
  ensure() {
    if (this.ctx) return true;
    if (!this.needed()) return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      const c = this.ctx = new AC();
      this.input = c.createGain();
      this.srcs = D.els.map(el => { const s = c.createMediaElementSource(el); s.connect(this.input); return s; });
      this.eq = EQ_BANDS.map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.05; return b; });
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -26; this.comp.knee.value = 24; this.comp.ratio.value = 4; this.comp.attack.value = .005; this.comp.release.value = .3;
      this.gain = c.createGain();
      this.limit = c.createDynamicsCompressor();
      this.limit.threshold.value = -1.5; this.limit.knee.value = 0; this.limit.ratio.value = 20; this.limit.attack.value = .002; this.limit.release.value = .12;
      this.analyser = c.createAnalyser();
      this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = .72; this.analyser.minDecibels = -90; this.analyser.maxDecibels = -22;
      this.apply();
      // iOS stops the context for a phone call, Siri or another app's sound ("interrupted") and may suspend it while
      // the screen is locked: start it again as soon as it's allowed, or the song plays on in silence.
      c.onstatechange = () => { if (c.state !== 'running' && c.state !== 'closed' && !audio.paused) this.resume(); };
      return true;
    } catch (e) { this.ctx = null; return false; }
  },
  apply() {
    if (!this.ctx) { if (this.needed() && !audio.paused) this.ensure(); return; }
    [this.input, ...this.eq, this.comp, this.gain, this.limit, this.kara && this.kara.out, this.room && this.room.out].forEach(n => { try { if (n) n.disconnect(); } catch (e) { /* not connected */ } });
    let n = this.input;
    this.eq.forEach((b, i) => { b.gain.value = S.eqOn ? S.eq[i] : 0; n.connect(b); n = b; });
    if (S.karaoke) { const k = this.karaoke(); n.connect(k.up); n.connect(k.low); n = k.out; }
    if (S.normalize) { n.connect(this.comp); n = this.comp; }
    this.gain.gain.value = S.boost * (S.normalize ? 1.35 : 1);
    n.connect(this.gain); n = this.gain;
    if (S.boost > 1 || S.normalize) { n.connect(this.limit); n = this.limit; }
    if (this.analyser) n.connect(this.analyser);              // before the distance: the visuals follow the music itself
    if (this.away != null) { const r = this.distance(); n.connect(r.near); n.connect(r.send); n = r.out; }
    n.connect(this.ctx.destination);
  },
  // How far away the music is, on the party planet: 0 at the speakers, 1 as far as one can go, null: no distance. Further
  // away it's quieter and duller, with more echo, but never silent (android: party/Distance.kt does the same).
  distance() {
    if (this.room) return this.room;
    const c = this.ctx, near = c.createBiquadFilter(), dry = c.createGain(), send = c.createBiquadFilter(), echo = c.createConvolver(), wet = c.createGain(), out = c.createGain();
    near.type = send.type = 'lowpass'; near.Q.value = send.Q.value = .5; near.frequency.value = 20000; send.frequency.value = 3200; dry.gain.value = 1; wet.gain.value = 0;
    const len = Math.round(c.sampleRate * 2.6), pre = Math.round(c.sampleRate * .03), b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = pre; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-5.2 * (i - pre) / (len - pre)); }
    echo.buffer = b;
    near.connect(dry); dry.connect(out); send.connect(echo); echo.connect(wet); wet.connect(out);
    return (this.room = { near, dry, send, echo, wet, out });
  },
  setAway(v) {
    if (!this.ctx) return false;
    const was = this.away; this.away = v;
    if (v == null) {                                          // eased back to how it was, and then out of the chain
      if (was == null || !this.room) return true;
      this.ease(0); clearTimeout(this.awayT); this.awayT = setTimeout(() => { if (this.away == null) this.apply(); }, 1600);
      return true;
    }
    if (was == null) { clearTimeout(this.awayT); this.distance(); this.apply(); }
    this.ease(v);
    return true;
  },
  ease(v) {
    const r = this.room, t = this.ctx.currentTime, to = (p, x) => p.setTargetAtTime(x, t, .22);
    to(r.dry.gain, 1 - .62 * v); to(r.near.frequency, 20000 * Math.pow(.05, v)); to(r.wet.gain, .5 * v);
  },
  resume() { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {}); },
};
// Back from the lock screen or another app, and at the next tap (iOS only lets a gesture start a stopped context).
document.addEventListener('visibilitychange', () => { if (!document.hidden && FX.ctx && !audio.paused) FX.resume(); });
['pointerup', 'keydown'].forEach(ev => document.addEventListener(ev, () => { if (FX.ctx && FX.ctx.state !== 'running') FX.resume(); }, { capture: true, passive: true }));
function setBoost(v) {
  S.boost = v; saveS(); FX.apply(); if (v > 1) { FX.ensure(); FX.resume(); }
  UI.toast(v > 1 ? `Volume boost ${Math.round(v * 100)}%` : 'Volume boost off');
  UI.dirty(['settings', 'eq'], true);
}
function toggleNormalize() { S.normalize = !S.normalize; saveS(); FX.apply(); if (S.normalize) { FX.ensure(); FX.resume(); } UI.dirty(['settings', 'eq'], true); }
// Per-output EQ profiles (Default, Headphones, Car, Speakers, Studio): saves each device's curve separately.
const EQ_OUTPUTS = [['default', 'Default'], ['headphones', 'Headphones'], ['car', 'Car'], ['speakers', 'Speakers'], ['studio', 'Studio']];
function _saveEqProfile() {
  const out = S.eqOutput || 'default';
  S.eqProfiles = (S.eqProfiles && typeof S.eqProfiles === 'object') ? S.eqProfiles : {};
  S.eqProfiles[out] = { on: !!S.eqOn, preset: S.eqPreset, eq: S.eq.slice() };
}
function setEqOutput(name) {
  const key = EQ_OUTPUTS.some(([k]) => k === name) ? name : 'default';
  _saveEqProfile();
  S.eqOutput = key;
  const saved = S.eqProfiles && S.eqProfiles[key];
  if (saved && Array.isArray(saved.eq) && saved.eq.length === EQ_BANDS.length) {
    S.eqOn = !!saved.on; S.eqPreset = saved.preset || 'custom'; S.eq = saved.eq.slice();
  }
  saveS(); FX.apply(); if (S.eqOn) { FX.ensure(); FX.resume(); }
  UI.dirty(['eq', 'settings'], true);
  UI.toast(`EQ output: ${(EQ_OUTPUTS.find(([k]) => k === key) || ['', key])[1]}`);
}
function toggleEq() { S.eqOn = !S.eqOn; _saveEqProfile(); saveS(); FX.apply(); if (S.eqOn) { FX.ensure(); FX.resume(); } UI.dirty(['eq', 'settings'], true); }
function setEqPreset(k) { if (!EQ_PRESETS[k]) return; S.eqPreset = k; S.eq = EQ_PRESETS[k][1].slice(); S.eqOn = true; _saveEqProfile(); saveS(); FX.ensure(); FX.apply(); FX.resume(); UI.dirty(['eq', 'settings'], true); }
function setEqBand(i, db) { S.eq[i] = db; S.eqPreset = 'custom'; _saveEqProfile(); FX.apply(); saveSSoon(); }

/* ======================================================================
   7. Player engine
   ====================================================================== */
// Two decks let the next song buffer before the current one ends (gapless) and overlap (crossfade).
// iOS only allows the element a user tapped to play, so it keeps a single deck.
const D = {
  els: [byId('audio'), IOS ? null : byId('audio2')].filter(Boolean),
  i: 0, fade: [1, 1], blob: [null, null], ready: null, preparing: null, prepSeq: 0, xf: null, rel: [null, null], level: [1, 1],
  get a() { return this.els[this.i]; },
  get b() { return this.els.length > 1 ? this.els[1 - this.i] : null; },
};
// `audio` always means the active deck.
const audio = new Proxy({}, {
  get(_, k) { const el = D.a; const v = el[k]; return typeof v === 'function' ? v.bind(el) : v; },
  set(_, k, v) { D.a[k] = v; return true; },
});
// Feature cards on Home (Daily, Discover, Rewind…): modules add a function returning a card's HTML, or ''.
const HOME_CARDS = [];
function homeCards() { const h = HOME_CARDS.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join(''); return h ? `<div class="hcards">${h}</div>` : ''; }
// While in a listening party (web/app/party.js), the player's controls act on the party instead.
const PartyHook = { h: null };
function setPartyHook(h) { PartyHook.h = h; }
const P = {
  ctx: null, order: [], pos: -1, queue: [], cur: null, fromQueue: false, shuffle: !!S.shuffle, repeat: S.repeat | 0,
  pending: null, seekTo: 0, listened: 0, lastT: 0, counted: false, scrobbled: false, startedAt: 0, errors: 0, seq: 0, everPlayed: false, dur: 0,
};
const CTX = new Map();
let ctxSeq = 0;
function makeCtx(type, ref, name, ids, recent) { return { type, ref, name, ids, key: type + ':' + ref, recent, rid: '' }; }
function regCtx(ctx) { ctx.rid = 'c' + (++ctxSeq); CTX.set(ctx.rid, ctx); warmLocal(ctx.ids.slice(0, 3)); return ctx; }
// Songs likely to play soon (the next in the queue, the first of a page or a search): the server keeps their starts
// on its own disk, so they start at once even when the music folder is a network share (and that wakes early).
const WARM = { asked: new Set(), q: [], t: 0 };
function warmLocal(ids) {
  for (const id of ids || []) {
    const t = L.tracks[id];
    if (!t || t.ext || t.rel[0] === '@' || WARM.asked.has(t.rel) || Off.set.has(t.rel)) continue;
    WARM.asked.add(t.rel); WARM.q.push(t.rel);
  }
  if (!WARM.q.length) return;
  clearTimeout(WARM.t);
  WARM.t = setTimeout(() => { const rels = WARM.q.splice(0, 12); if (navigator.onLine) api('/api/library/warm', { rels }).catch(() => {}); }, 500);
}
const curTrack = () => (P.cur != null ? L.tracks[P.cur] : null);
const curTime = () => (P.pending ? P.pending.t : audio.currentTime || 0);
// Audiobooks play at their own speed (S.bookSpeed); everything else at normal speed. Each deck follows its own song.
function applyRate() {
  D.els.forEach((el, i) => {
    const r = Book.is(D.rel[i] && L.byRel.get(D.rel[i])) ? Book.speed() : 1;
    el.defaultPlaybackRate = r;
    if (el.playbackRate !== r) el.playbackRate = r;
  });
}
const ctxPlaying = ctx => !!(ctx && P.ctx && P.ctx.key === ctx.key);
const isPlaying = () => (Remote.on ? Remote.playing() : !audio.paused && !P.pending);

function applyVolume() {
  const base = S.muted ? 0 : clamp(+S.volume || 0, 0, 1);
  // iPhones and iPads ignore `volume` (the side buttons set it) but do honour `muted`.
  D.els.forEach((el, i) => { el.volume = clamp(base * D.fade[i] * SL.fade * (D.level[i] || 1), 0, 1); el.muted = base === 0; });
}
function setVolume(v) { if (Remote.on) { Remote.setVolume(v); return; } S.volume = clamp(v, 0, 1); if (S.volume > 0) S.muted = false; applyVolume(); saveSSoon(); UI.volume(); }
function toggleMute() { if (Remote.on) { Remote.cmd('mute', { on: !mutedNow() }); return; } S.muted = !S.muted; if (!S.muted && S.volume < .02) S.volume = .5; applyVolume(); saveSSoon(); UI.volume(); }

// The first place in the playing order, from p on, whose song isn't hidden (P.order.length when there's none).
function skipHidden(p) {
  if (!P.ctx || P.ctx.book || (!Hidden.count() && !Profiles.cleanMode())) return p;
  while (p < P.order.length && Hidden.has(P.ctx.ids[P.order[p]])) p++;
  return p;
}
// A song skipped in its first 30 seconds (by the listener moving on, not by the end of the song) is counted, so
// smarter shuffle can play it less often. A full play takes one skip off again (recordPlay, and the server).
function noteSkip() {
  const t = curTrack();
  if (!t || t.ext || t.radio || t.book || Book.is(t) || P.pending || P.counted || !(P.listened >= 1)) return;
  const n = Math.min((U.skips.get(t.rel) || 0) + 1, 99);
  U.skips.delete(t.rel); U.skips.set(t.rel, n);
  if (U.token) { api('/api/user/record_skip', { rel_path: t.rel }).catch(() => {}); cacheUser(); } else saveLocalUser();
}
/* Smarter shuffle (a setting, on by default): a random order where songs by the same artist, and from the same album,
   are spread out over the whole list instead of bunching up, and songs the listener usually skips tend to come later.
   Each artist's songs get evenly spaced places from a random starting point (a little jitter so it doesn't look
   regular); within an artist the albums are spread the same way. A song's skip rate (skips / skips + plays) moves it
   later. Plain shuffle when the setting is off. Returns positions in ids, `first` (if given) first. */
function shuffleOrder(ids, idx, first = -1, rand = Math.random) {
  const rest = first >= 0 ? idx.filter(i => i !== first) : idx.slice();
  if (!S.smartShuffle || rest.length < 3) return first >= 0 ? [first, ...shuffled(rest, rand)] : shuffled(rest, rand);
  const spread = (items, keyOf) => {   // items -> [{x, v}] with v in [0, 1), each key's items evenly spaced
    const g = new Map();
    items.forEach(x => { const k = keyOf(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
    const out = [];
    g.forEach(list => {
      const n = list.length, off = rand();
      list.forEach((x, j) => out.push({ x, v: (j + off + (rand() - .5) * .3) / n }));
    });
    return out;
  };
  const items = rest.map(i => {
    const t = L.tracks[ids[i]] || {};
    const sk = t.rel ? U.skips.get(t.rel) || 0 : 0, rate = sk / (sk + (t.rel ? U.plays.get(t.rel) || 0 : 0) + 1);
    return { i, a: t.artistId != null ? 'a' + t.artistId : 'x' + i, b: t.albumId != null ? 'b' + t.albumId : 'x' + i, rate, r: rand() };
  });
  const byArtist = new Map();
  items.forEach(x => { if (!byArtist.has(x.a)) byArtist.set(x.a, []); byArtist.get(x.a).push(x); });
  const all = [];
  byArtist.forEach(list => {
    // Inside one artist: albums spread out, the songs of an album in random order (often-skipped ones later).
    list.sort((p, q) => p.r + p.rate * .4 - q.r - q.rate * .4);
    const inArtist = spread(list, x => x.b).sort((p, q) => p.v - q.v).map(o => o.x);
    const n = inArtist.length, off = rand();
    inArtist.forEach((x, j) => all.push({ i: x.i, v: (j + off + (rand() - .5) * .3) / n + x.rate * .15 * rand() }));
  });
  all.sort((p, q) => p.v - q.v);
  return first >= 0 ? [first, ...all.map(x => x.i)] : all.map(x => x.i);
}
function buildOrder(len, start, inOrder, ids) {
  const idx = Array.from({ length: len }, (_, i) => i);
  if (!P.shuffle || inOrder) return { order: idx, pos: clamp(start, 0, len - 1) };
  const first = start >= 0 ? start : Math.floor(Math.random() * len);
  return { order: ids ? shuffleOrder(ids, idx, first) : [first, ...shuffled(idx.filter(i => i !== first))], pos: 0 };
}
function playCtx(ctx, start = -1, opts = {}) {
  if (!ctx || !ctx.ids.length) { UI.toast('Nothing to play here yet'); return; }
  if (PartyHook.h && PartyHook.h.playCtx(ctx, start)) return;
  if (Remote.on && Remote.playCtx(ctx, start, opts)) return;
  const book = Book.ctxIs(ctx.ids);
  if (opts.shuffle != null && opts.shuffle !== P.shuffle && !book) setShuffle(opts.shuffle, true);
  P.ctx = { type: ctx.type, ref: ctx.ref, name: ctx.name, ids: ctx.ids.slice(), key: ctx.key, recent: ctx.recent, book };
  if (ctx.radio) P.ctx.radio = ctx.radio;
  Autoplay.clear();
  // A book plays in order, from where the listener is in it (unless they picked a file).
  if (book && start < 0) start = Book.startIndex(ctx.ids);
  const o = buildOrder(ctx.ids.length, start < 0 && !P.shuffle ? 0 : start, book, ctx.ids);
  P.order = o.order; P.pos = o.pos; P.fromQueue = false;
  if (start < 0 && !book) {
    const p = skipHidden(P.pos);
    if (p >= P.order.length) { UI.toast('Every song here is hidden'); return; }
    P.pos = p;
  }
  load(P.ctx.ids[P.order[P.pos]], true);
  if (ctx.recent) touchRecent(ctx.recent);
  UI.queue();
}
function playTrackAlone(id) {
  const t = L.tracks[id]; if (!t) return;
  if (t.radio) { Radio.play(t.radio.id); return; }
  if (t.pod) { Pod.play(t); return; }
  if (t.ext) { playCtx(makeCtx('single', t.rel, t.title, [id]), 0); return; }
  const al = albumOf(t);
  playCtx(makeCtx('album', al.key, al.title, al.trackIds, 'album:' + al.key), al.trackIds.indexOf(id));
}
// Play a single searched song: never queue the rest of the search results (which share the same/similar name);
// Autoplay immediately prepares different, highly similar library + external music behind it.
function playSearchTrack(id) {
  const t = L.tracks[id]; if (!t) return;
  if (t.radio) { Radio.play(t.radio.id); return; }
  if (t.pod) { Pod.play(t); return; }
  playCtx(makeCtx('search-single', t.rel, t.title, [id]), 0);
}
// Work out the audio source for a track: the offline copy when there is one, otherwise the stream.
async function resolveSrc(t, forPlayNow) {
  if (t.radio) return navigator.onLine ? { src: Radio.src(t), blob: false } : null;
  if (t.pod) return navigator.onLine ? { src: Pod.src(t), blob: false } : null;
  const url = streamUrl(t.rel);
  const cached = Off.set.has(t.rel);
  // iOS only unlocks <audio> for play() inside the tap itself, so the very first play skips the async cache read when online.
  if (cached && (P.everPlayed || !navigator.onLine || !forPlayNow)) {
    try {
      const m = await (await caches.open(AUDIO_CACHE)).match(url);
      if (m) return { src: URL.createObjectURL(await m.blob()), blob: true };
    } catch (e) { /* fall back to streaming */ }
  } else if (!cached && !navigator.onLine) return null;
  return { src: playUrl(t.rel), blob: false };
}
function setDeckSrc(i, r) {
  if (D.blob[i]) URL.revokeObjectURL(D.blob[i]);
  D.blob[i] = r && r.blob ? r.src : null;
  const el = D.els[i];
  if (!r) { D.rel[i] = null; D.level[i] = 1; }
  if (r) el.src = r.src; else { el.removeAttribute('src'); el.load(); }
}
async function load(id, autoplay, seek = 0) {
  const t = L.tracks[id]; if (!t) return;
  if (t.radio) seek = 0;                           // live: always now
  { const old = curTrack(); if (old && old !== t && !P.pending && !Remote.on) Book.note(old, audio.currentTime, audio.duration, true); }
  if (!seek && Book.is(t)) seek = Book.resumeAt(t);   // a book starts where the listener stopped
  Remote.leave();                                  // playing here: no longer showing another device
  if (autoplay) Remote.hold = Date.now() + 5000;
  const seq = ++P.seq;
  const prepared = D.ready && D.ready.id === id && !seek ? D.ready.deck : -1;
  P.cur = id; P.pending = null; P.listened = 0; P.lastT = 0; P.counted = false; P.scrobbled = false; P.startedAt = Math.floor(Date.now() / 1000); P.seekTo = seek > 0 ? seek : 0; P.dur = 0;
  clearTimeout(SM.cut); SM.cut = 0;
  { const n = peekNext(); SM.want([t.rel, n != null && L.tracks[n] ? L.tracks[n].rel : ''], t.rel); }
  { const up = []; if (P.queue.length) up.push(...P.queue.slice(0, 2)); else if (P.ctx) for (let k = 1; k <= 2 && P.pos + k < P.order.length; k++) up.push(P.ctx.ids[P.order[P.pos + k]]); warmLocal(up); }
  if (prepared >= 0) {
    // The next song is already buffered on the other deck (gapless), or already fading in (crossfade).
    const old = D.i;
    D.ready = null; D.i = prepared;
    if (!D.xf) { D.els[old].pause(); setDeckSrc(old, null); D.fade[D.i] = 1; }
    applyVolume(); applyRate();
    trackChanged();
    P.dur = D.a.duration || 0; P.lastT = D.a.currentTime || 0;
    if (autoplay && D.a.paused) play(); else syncPlayState();
    UI.progress(true); setPositionState();
    saveState();
    return;
  }
  endCrossfade(true); dropPrepared();
  trackChanged();
  const r = await resolveSrc(t, autoplay);
  if (seq !== P.seq) { if (r && r.blob) URL.revokeObjectURL(r.src); return; }
  if (!r) {
    UI.toast(`"${t.title}" isn't downloaded`);
    if (autoplay && P.errors++ < L.tracks.length) setTimeout(() => next(true, true), 300);
    return;
  }
  setDeckSrc(D.i, r);
  D.rel[D.i] = t.rel; D.level[D.i] = SM.level(t.rel); applyVolume(); applyRate();
  if (autoplay) play(); else D.a.load();
  saveState();
  // The first play of an External song takes a few seconds while its source gets it ready: say so, if it does.
  if (t.ext && autoplay) setTimeout(() => { if (seq === P.seq && !D.a.paused && D.a.readyState < 3) UI.toast(`Getting “${t.title}” ready…`); }, 2500);
}
function play() {
  if (Remote.on) { Remote.cmd('play'); return; }
  if (P.pending) { const { id, t } = P.pending; load(id, true, t); return; }
  if (P.cur == null) { shuffleAll(); return; }
  if (FX.needed()) FX.ensure();
  FX.resume();
  const pr = D.a.play();
  if (pr) pr.catch(err => {
    if (err.name === 'NotAllowedError') UI.toast('Tap play to start listening');
    else if (err.name !== 'AbortError') console.warn('play()', err);
  });
}
function pause() { if (Remote.on) { if (Remote.playing()) Remote.cmd('pause'); return; } endCrossfade(true); D.a.pause(); }
function togglePlay() { haptic(); if (PartyHook.h && PartyHook.h.toggle()) return; if (Remote.on) { Remote.cmd(Remote.playing() ? 'pause' : 'play'); return; } if (audio.paused || P.pending) play(); else pause(); }
function shuffleAll() {
  if (!L.tracks.length) return;
  playCtx(makeCtx('library', 'all', 'Your Library', L.tracks.filter(t => !t.ext && !t.radio && !t.pod && !t.book && !Hidden.has(t.id)).map(t => t.id)), -1, { shuffle: true });
  UI.toast('Shuffling your whole library');
}
function next(auto = false, fromError = false) {
  if (PartyHook.h) { PartyHook.h.next(auto, fromError); return; }
  if (Remote.on) { if (!auto) Remote.cmd('next'); return; }
  if (!auto) noteSkip();
  if (auto && !fromError && P.repeat === 2) { audio.currentTime = SM.startAt((curTrack() || {}).rel); play(); return; }
  if (!auto && Book.nextChapter()) return;
  if (P.queue.length) { P.fromQueue = true; load(P.queue.shift(), true); UI.queue(); return; }
  if (!P.ctx) {
    const cur = curTrack();
    if (S.autoplay && cur && !cur.radio && !cur.pod && !Book.is(cur)) { startAutoplay(); return; }
    return;
  }
  let np = P.pos + (P.fromQueue ? 0 : 1);
  if (P.fromQueue) { P.fromQueue = false; np = P.pos + 1; }
  if (SongRadio.is(P.ctx)) { const keep = P.pos; P.pos = np; SongRadio.topUp(); P.pos = keep; }
  np = skipHidden(np);
  if (np >= P.order.length) {
    if (P.repeat === 1 || P.ctx.type === 'radio') {
      if (P.shuffle) P.order = shuffleOrder(P.ctx.ids, P.order);
      np = skipHidden(0);
      if (np >= P.order.length) { pause(); UI.toast('Every song here is hidden'); return; }
    }
    else if (SongRadio.waitNext()) return;
    else if (S.autoplay && P.cur != null && !P.ctx.book && !Book.is(curTrack())) { startAutoplay(); return; }
    else { pause(); if (!Book.is(curTrack())) audio.currentTime = 0; UI.toast(`End of ${P.ctx.name}`); return; }
  }
  P.pos = np;
  load(P.ctx.ids[P.order[np]], true);
  UI.queue();
}
function prev() {
  haptic();
  if (PartyHook.h) { PartyHook.h.prev(); return; }
  if (Remote.on) { Remote.cmd('prev'); return; }
  if (Book.prevChapter()) return;
  if (audio.currentTime > 3 || !P.ctx) { audio.currentTime = 0; return; }
  if (P.fromQueue) { P.fromQueue = false; load(P.ctx.ids[P.order[P.pos]], true); UI.queue(); return; }
  if (P.pos > 0) P.pos--;
  else if (P.repeat === 1) P.pos = P.order.length - 1;
  else { audio.currentTime = 0; return; }
  load(P.ctx.ids[P.order[P.pos]], true);
  UI.queue();
}
// When an album, single song, search result, or queue ends: transition seamlessly into an infinite high-similarity
// stream (library + external mix when a library source is active). Runs synchronously when Autoplay already prefetched
// the upcoming batch so gapless playback and crossfade stay seamless across the transition.
function startAutoplay() {
  const t = curTrack();
  if (!t || t.radio || t.pod || Book.is(t)) { pause(); return; }
  const ready = Autoplay.readyFor(t, P.ctx);
  if (ready) { Autoplay.activate(ready, 0); return; }
  const seq = P.seq, ctx = P.ctx;
  UI.toast('Autoplay: finding similar music…');
  (async () => {
    const r = (await Autoplay.prefetch()) || await (async () => {
      const radio = Autoplay.buildRadioMeta(t, ctx);
      const ids = await SongRadio.fetchBatch({ ids: ctx ? ctx.ids.slice() : [t.id], radio }, { count: 20 });
      return ids.length ? { key: Autoplay.keyFor(t, ctx), trackId: t.id, ids, radio, label: radio.label } : null;
    })();
    if (seq !== P.seq) return;
    if (!r || !r.ids.length) { pause(); UI.toast(`End of ${ctx ? ctx.name : 'the list'}`); return; }
    Autoplay.activate(r, 0);
  })();
}
function setShuffle(on, silent) {
  if (Remote.on) { const v = !Remote.st.shuffle; Remote.cmd('shuffle', { on: v }); if (!silent) UI.toast(v ? 'Shuffle on' : 'Shuffle off'); return; }
  if (P.ctx && P.ctx.book) { if (!silent) UI.toast((curTrack() || {}).pod ? 'Podcast episodes play in order' : 'Books play in order'); updateModes(); return; }
  P.shuffle = on; S.shuffle = on; saveS();
  if (P.ctx) {
    const cur = P.order[P.pos], idx = P.ctx.ids.map((_, i) => i);
    if (on) { P.order = shuffleOrder(P.ctx.ids, idx, cur); P.pos = 0; }
    else { P.order = idx; P.pos = cur; }
  }
  if (!silent) { haptic(); UI.toast(on ? 'Shuffle on' : 'Shuffle off'); }
  updateModes(); UI.queue(); saveState();
}
function cycleRepeat() {
  if (Remote.on) { const m = ((Remote.st.repeat | 0) + 1) % 3; Remote.cmd('repeat', { mode: m }); UI.toast(['Repeat off', 'Repeating this list', 'Repeating this song'][m]); return; }
  P.repeat = (P.repeat + 1) % 3; S.repeat = P.repeat; saveS();
  haptic(); UI.toast(['Repeat off', 'Repeating this list', 'Repeating this song'][P.repeat]);
  if (P.repeat === 0) Autoplay.prefetch(); else Autoplay.clear();
  updateModes(); UI.queue(); saveState();
}
function addToQueue(ids, playNext) {
  ids = ids.filter(id => L.tracks[id]);
  if (!ids.length) return;
  if (PartyHook.h && PartyHook.h.add(ids, playNext)) return;
  if (playNext) P.queue.unshift(...ids); else P.queue.push(...ids);
  if (P.cur == null) {
    // Nothing loaded yet: stage the first queued song instead of blasting it.
    const id = P.queue.shift();
    P.cur = id; P.pending = { id, t: 0 }; P.fromQueue = true; P.dur = 0;
    trackChanged(); UI.progress(true);
  }
  haptic(10);
  UI.toast(ids.length === 1 ? (playNext ? `"${L.tracks[ids[0]].title}" plays next` : 'Added to queue') : `${count(ids.length, 'song')} added to queue`);
  UI.queue(); saveState();
}
function upcoming(n) {
  const out = [];
  if (!P.ctx) return out;
  for (let p = skipHidden(P.pos + 1); p < P.order.length && out.length < n; p = skipHidden(p + 1)) out.push({ id: P.ctx.ids[P.order[p]], pos: p });
  return out;
}
// What's playing and everything up next (your queue, then the rest of what you're playing from), once each,
// for "Save as playlist". Radio streams and songs not in the library can't go in a playlist, so they're left out.
function queueSongs(max = 5000) {
  const ids = P.cur == null ? [] : [P.cur];
  ids.push(...P.queue, ...upcoming(max).map(u => u.id));
  return uniq(ids).filter(id => { const t = L.tracks[id]; return t && !t.ext && !t.radio && !t.pod; }).slice(0, max);
}
// A free name for it: "Queue, Dec 10", then "Queue, Dec 10 (2)" and so on.
function queueSongsName() {
  const base = `Queue, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  let name = base;
  for (let n = 2; U.playlists[name]; n++) name = `${base} (${n})`;
  return name;
}
function queueJump(i) { const id = P.queue.splice(0, i + 1).pop(); if (id == null) return; P.fromQueue = true; load(id, true); UI.queue(); }
function ctxJump(pos) { if (!P.ctx || pos < 0 || pos >= P.order.length) return; if (PartyHook.h && PartyHook.h.jump && PartyHook.h.jump(pos)) return; P.pos = pos; P.fromQueue = false; load(P.ctx.ids[P.order[pos]], true); UI.queue(); }
function queueRemove(i) { P.queue.splice(i, 1); if (!P.queue.length) Autoplay.prefetch(); UI.queue(); saveState(); }
function queueMove(from, to) { const [m] = P.queue.splice(from, 1); P.queue.splice(to, 0, m); UI.queue(); saveState(); }
const QueueHistory = {
  stack: [],
  push(label) {
    if (!P.queue.length) return;
    this.stack.unshift({ at: now(), label: label || `${count(P.queue.length, 'song')}`, ids: P.queue.slice() });
    if (this.stack.length > 10) this.stack.length = 10;
  },
  restore(idx = 0) {
    const snap = this.stack[idx];
    if (!snap) return false;
    P.queue = snap.ids.filter(id => L.tracks[id]);
    this.stack.splice(idx, 1);
    UI.queue(); saveState();
    UI.toast(`Restored ${count(P.queue.length, 'queued song')}`);
    return true;
  },
};
function queueClear() {
  if (!P.queue.length) return;
  QueueHistory.push();
  P.queue = []; Autoplay.prefetch(); UI.queue(); saveState();
  UI.toast('Queue cleared', { action: 'Undo', onAction: () => QueueHistory.restore(0) });
}
function seek(sec) {
  if (!Remote.on && (curTrack() || {}).radio) return;
  if (PartyHook.h && PartyHook.h.seek(sec)) return;
  if (Remote.on) { Remote.cmd('seek', { pos: Math.max(0, +sec || 0) }); return; }
  if (P.pending) { P.pending.t = sec; UI.progress(true); return; }
  endCrossfade(true);
  if (isFinite(audio.duration)) audio.currentTime = clamp(sec, 0, audio.duration);
}

/* Gapless & crossfade */
// Which song would next(true) pick, without changing any state.
function peekNext() {
  if (P.repeat === 2) return null;
  if (P.queue.length) return P.queue[0];
  if (!P.ctx) return Autoplay.nextId();
  const np = skipHidden(P.pos + 1);
  if (np < P.order.length) return P.ctx.ids[P.order[np]];
  const p0 = skipHidden(0);
  if (P.repeat === 1 && !P.shuffle && p0 < P.order.length) return P.ctx.ids[P.order[p0]];
  return Autoplay.nextId();
}
function dropPrepared() {
  D.prepSeq++; D.preparing = null;
  if (D.ready && !D.xf && D.ready.deck !== D.i) setDeckSrc(D.ready.deck, null);
  D.ready = null;
}
async function prepareNext() {
  if (!D.b || D.xf) return;
  const id = peekNext();
  // Reading a downloaded song from Cache Storage can outlast several timeupdates: don't restart it.
  if (id == null || (D.ready && D.ready.id === id) || D.preparing === id || (L.tracks[id] || {}).radio) return;
  dropPrepared();
  D.preparing = id;
  const seq = D.prepSeq, t = L.tracks[id];
  const r = await resolveSrc(t, false);
  if (seq !== D.prepSeq || !r) { if (r && r.blob) URL.revokeObjectURL(r.src); return; }
  D.preparing = null;
  const bi = 1 - D.i;
  setDeckSrc(bi, r);
  D.rel[bi] = t.rel; D.level[bi] = SM.level(t.rel); applyRate();
  SM.want([t.rel]);
  D.els[bi].preload = 'auto';
  D.els[bi].load();
  D.ready = { id, deck: bi };
  // Gapless: have the next song waiting where its sound starts.
  D.els[bi].addEventListener('loadedmetadata', () => { const s0 = SM.startAt(t.rel); if (s0 && D.ready && D.ready.deck === bi && D.ready.id === id && D.els[bi].paused) try { D.els[bi].currentTime = s0; } catch (e) { /* not seekable */ } }, { once: true });
}
function startCrossfade(len) {
  const to = D.ready.deck, from = D.i, el = D.els[to];
  D.xf = { from, to, t0: now(), dur: (len || S.crossfade) * 1000, iv: 0 };
  D.fade[to] = 0; applyVolume();
  try { el.currentTime = SM.startAt(D.rel[to]); } catch (e) { /* not seekable yet */ }
  const pr = el.play(); if (pr) pr.catch(() => endCrossfade(true));
  // Timers keep running in background tabs, unlike requestAnimationFrame.
  D.xf.iv = setInterval(() => {
    const x = D.xf; if (!x) return;
    const p = clamp((now() - x.t0) / x.dur, 0, 1);
    D.fade[x.from] = Math.cos(p * Math.PI / 2); D.fade[x.to] = Math.sin(p * Math.PI / 2);
    applyVolume();
    if (p >= 1) endCrossfade(false);
  }, 50);
  next(true);   // loads the prepared deck, which is already playing
}
// Finish (or cut short) a crossfade: silence the outgoing deck.
function endCrossfade(abort) {
  const x = D.xf; if (!x) return;
  clearInterval(x.iv); D.xf = null;
  const old = D.els[x.from];
  if (x.from !== D.i) { old.pause(); setDeckSrc(x.from, null); }
  D.fade = [1, 1];
  if (abort && x.to !== D.i && D.ready) D.ready = null;
  applyVolume();
}

/* Smart transitions */
// Each song's loudness curve, measured once on the server (GET /api/analysis): where its sound starts and ends, where
// a fade-out begins, and how loud it is overall. With it the player skips silence at either end of a song, stretches a
// crossfade over a song's own fade-out, keeps albums that flow into the next track gapless, and can even out volume.
const SM = {
  data: new Map(), asked: new Map(), cut: 0,
  on: rel => S.smart !== false && feat('smart') && !PartyHook.h && !(rel && Book.is(L.byRel.get(rel))),   // books play as they are
  get(rel) { return (rel && this.data.get(rel)) || null; },
  want(rels, nowRel) {
    const t = now();
    rels = uniq(rels.filter(r => r && r[0] !== '@' && !this.data.has(r) && t - (this.asked.get(r) || 0) > 15000 && !Book.is(L.byRel.get(r))));
    if (!rels.length || !feat('smart')) return;
    rels.forEach(r => this.asked.set(r, t));
    const q = rels.map(r => 'rel=' + encodeURIComponent(r)).join('&') + (nowRel ? '&now=' + encodeURIComponent(nowRel) : '');
    api('/api/analysis?' + q).then(d => Object.entries(d.analysis || {}).forEach(([r, a]) => {
      if (!a || a.failed) return;
      this.data.set(r, a);
      D.els.forEach((el, i) => { if (D.rel[i] === r) D.level[i] = this.level(r); });
      applyVolume();
    })).catch(() => {});
  },
  // Quieter than about -14 LUFS stays as it is; louder masters come down to match (element volume can't go above 1).
  level(rel) { const a = this.get(rel); return !a || !S.matchVol || IOS ? 1 : clamp(Math.pow(10, (-14 - a.lufs) / 20), .25, 1); },
  refresh() { D.els.forEach((el, i) => { D.level[i] = this.level(D.rel[i]); }); applyVolume(); },
  startAt(rel) { const a = this.on(rel) && this.get(rel); return a && a.start > .3 && a.start < (a.dur || 0) - 8 ? a.start : 0; },
  endAt(rel, dur) { const a = this.on(rel) && this.get(rel); return a && dur - a.end > .5 && a.end > 8 && a.end <= dur ? a.end : dur; },
  // A crossfade lasts as long as the setting, or longer to ride out a song's own fade-out (up to 12 s).
  fadeLen(rel, end) {
    const a = this.on(rel) && this.get(rel);
    if (!a) return S.crossfade;
    const fade = end - a.outro;
    return fade > S.crossfade + 1 ? Math.min(fade, 12, Math.max(S.crossfade * 2, 6)) : S.crossfade;
  },
  // Consecutive tracks of an album that run into each other (no silence between them) stay gapless, not crossfaded.
  flows(cur, nextId) {
    const n = L.tracks[nextId], a = this.get(cur && cur.rel), b = this.get(n && n.rel);
    return !!(this.on() && n && a && cur.albumId === n.albumId && n.no === cur.no + 1 && a.end >= a.dur - .5 && (!b || b.start < .3));
  },
};

/* Waveform seek bar */
// Each song's outline (GET /api/waveform: 200 bars, 0-100), made once on the server. A seek bar wrapped in
// <div class="seek"><div class="wv"></div><input type="range"></div> draws it as a mask over the played/unplayed
// colours (the wrapper's --pct), and falls back to the plain bar while there's none.
const WV = {
  data: new Map(), els: [], rel: '', timer: 0, tries: 0,
  on: () => S.wave !== false && feat('waveform'),
  attach(...els) {
    els.filter(Boolean).forEach(el => {
      this.els.push(el);
      if (window.ResizeObserver) new ResizeObserver(() => this.paint(el)).observe(el);
    });
  },
  show(t) {
    clearTimeout(this.timer);
    const rel = t && this.on() && !t.ext && !t.book && t.rel && t.rel[0] !== '@' ? t.rel : '';
    this.rel = rel; this.tries = 0;
    this.els.forEach(el => this.paint(el));
    if (rel && !this.data.has(rel)) this.fetch(rel);
  },
  fetch(rel, soon) {
    api('/api/waveform?rel=' + encodeURIComponent(rel) + (soon ? '&next=1' : '')).then(d => {
      if (Array.isArray(d.peaks)) { this.data.set(rel, d.peaks); if (rel === this.rel) this.els.forEach(el => this.paint(el)); }
      else if (d.peaks === null && !d.pending && !d.busy) this.data.set(rel, null);
      else if (d.pending && rel === this.rel && !soon && ++this.tries < 10) this.timer = setTimeout(() => this.fetch(rel), 1500 + this.tries * 700);
    }).catch(() => {});
  },
  // The next song's outline, made while this one plays.
  prefetch(t) { if (t && this.on() && !t.ext && t.rel && t.rel[0] !== '@' && !this.data.has(t.rel)) this.fetch(t.rel, true); },
  paint(el) {
    const peaks = this.rel && this.data.get(this.rel), w = el.clientWidth, h = el.clientHeight;
    if (!peaks || !w || !h) { if (!peaks) el.classList.remove('has-wave'); return; }
    if (el._wv === this.rel + ':' + w + 'x' + h) { el.classList.add('has-wave'); return; }
    el._wv = this.rel + ':' + w + 'x' + h;
    const n = clamp(Math.round(w / 4), 16, peaks.length), step = w / n, bw = Math.max(1.5, step * .62);
    let rects = '';
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * peaks.length / n), b = Math.max(a + 1, Math.floor((i + 1) * peaks.length / n));
      let sum = 0; for (let k = a; k < b; k++) sum += peaks[k];
      const bh = Math.max(2, h * Math.min(1, sum / (b - a) / 100));
      rects += `<rect x="${(i * step + (step - bw) / 2).toFixed(1)}" y="${((h - bh) / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(1, bw / 2)}"/>`;
    }
    const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${rects}</svg>`)}")`;
    const wv = el.querySelector('.wv');
    wv.style.webkitMaskImage = wv.style.maskImage = url;
    el.classList.add('has-wave');
  },
};

/* Tag editor: admins change songs' tags and covers from the player (when the server allows it, see Features).
   The server writes only what changed and keeps each change so Undo puts it back. */
const TagEdit = {
  can: false,
  FIELDS: [['title', 'Title'], ['artists', 'Artists'], ['album', 'Album'], ['albumartist', 'Album artist'], ['date', 'Year'], ['genre', 'Genre'], ['tracknumber', 'Track'], ['discnumber', 'Disc']],
  ONE: new Set(['title', 'tracknumber']),          // changed one song at a time
  async check() {
    if (!U.token) { this.can = false; return; }
    try { const d = await api('/api/tags/editor'); this.can = !!d.can_edit; LyrSync.can = !!d.can_lyrics; } catch (e) { /* offline: as before */ }
  },
  // Songs the editor can open: the library's own (not another server's, a source's or a station).
  rels(ids) { return ids.map(id => L.tracks[id]).filter(t => t && !t.ext && !t.src && !t.radio && t.rel[0] !== '@').map(t => t.rel); },
  ok(ids) { return this.can && this.rels(ids).length > 0; },
  async read(rels) {
    const songs = (await api('/api/tags/editor', { rels })).songs || [];
    const m = {};
    for (const [k] of this.FIELDS) { const vals = uniq(songs.map(s => s[k] || '')); m[k] = vals.length === 1 ? vals[0] : null; }   // null: several values
    return { songs, many: songs.length > 1, merged: m, covers: songs.filter(s => s.has_cover).length,
      locked: songs.filter(s => !s.writable).length };
  },
  // What the form asks for, against what's there. `vals` is {field: text}; a field with several values counts only when filled in.
  diff(info, vals) {
    const set = {};
    for (const [k] of this.FIELDS) {
      if (!(k in vals) || (info.many && this.ONE.has(k))) continue;
      const v = String(vals[k] || '').trim(), was = info.merged[k];
      if (was === null ? v !== '' : v !== was) set[k] = v;
    }
    return set;
  },
  // A picked image as JPEG (square, at most 1400 pixels, without camera or location data), base64.
  async cover(file) {
    const blob = await squarePhoto(file, 1400, true);
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error("That image couldn't be read.")); r.readAsDataURL(blob); });
  },
  async save(rels, set, cover, removeCover) {
    const d = await api('/api/tags/save', { rels, set, cover: cover || undefined, remove_cover: !!removeCover });
    await refreshLibrary().catch(() => {});
    return d;
  },
  async undo(ids) {
    const d = await api('/api/tags/undo', { ids });
    await refreshLibrary().catch(() => {});
    return d;
  },
};
SIGNOUT.push(() => { TagEdit.can = false; LyrSync.can = false; });

/* Lyrics sync (admins): type or paste a song's lyrics, then time each line by tapping as it starts while the song plays
   in this player. Saved as the song's .lrc file (or in the server's own store), which then comes before LRCLIB.
   The platforms put LyrSync.mount() into a dialog (desktop) or a full-screen sheet (mobile). */
const LyrSync = {
  can: false,
  drafts: new Map(),       // rel → lines, so closing the tool by accident doesn't lose the timing
  ok(t) { return this.can && feat('lyrics') && !!t && !t.ext && !t.src && !t.radio && t.rel[0] !== '@'; },
  stamp(s) { s = Math.max(0, s); const m = Math.floor(s / 60), c = Math.round((s - m * 60) * 100); const x = Math.min(5999, c); return `${String(m).padStart(2, '0')}:${String(Math.floor(x / 100)).padStart(2, '0')}.${String(x % 100).padStart(2, '0')}`; },
  show(s) { return s == null ? '–' : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; },
  parse(d) {
    const tag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, lines = [];
    if (d && d.synced) {
      String(d.synced).split(/\r?\n/).forEach(l => {
        const text = l.replace(tag, '').trim();
        for (const m of l.matchAll(tag)) lines.push({ t: +m[1] * 60 + +m[2] + (m[3] ? +m[3].padEnd(3, '0').slice(0, 3) / 1000 : 0), text: text || '♪' });
      });
      lines.sort((a, b) => a.t - b.t);
      if (lines.length) return { lines, synced: true };
    }
    const plain = d && (d.plain || '');
    return { lines: this.split(plain), synced: false };
  },
  split(text) { return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 2000).map(text => ({ t: null, text })); },
  lrc(t, lines) {
    const head = [['ar', t.artist], ['ti', t.title], ['al', (albumOf(t) || {}).title]].filter(([, v]) => v).map(([k, v]) => `[${k}:${String(v).replace(/[\[\]\n]/g, '')}]`);
    return head.concat(lines.map(l => `[${this.stamp(l.t)}]${l.text === '♪' ? '' : l.text}`)).join('\n');
  },
  async read(t) {
    const q = new URLSearchParams({ artist: artistOf(t).name, title: t.title, album: albumOf(t).name, path: t.rel });
    return this.parse(await (await fetch('/api/lyrics?' + q)).json());
  },
  async save(t, text) {
    const d = await api('/api/lyrics/save', { path: t.rel, lrc: text });
    this.drafts.delete(t.rel);
    const c = curTrack();
    if (c && c.rel === t.rel) { LY.rel = null; loadLyrics(c); LY.rel = c.rel; }
    return d;
  },
  // The tool inside `box`. o.keys: keyboard shortcuts (desktop). o.close() closes its dialog; o.toast(text, {action, onAction}) shows a message.
  // Returns a function that stops it (call it when the dialog closes).
  mount(box, t, o) {
    const st = { lines: [], cur: 0, mode: 'load', raf: 0, shown: -2, keys: null, busy: false };
    const err = m => { const e = box.querySelector('.ls-err'); if (e) e.textContent = m || ''; };
    const here = () => { const c = curTrack(); return !!c && c.rel === t.rel; };
    const timed = () => st.lines.filter(l => l.t != null).length;
    const keep = () => { if (st.lines.length) this.drafts.set(t.rel, st.lines.map(l => ({ ...l }))); };
    const ensure = () => {
      if (Remote.on) { err('This song is playing on another device. Play it on this one to time the lyrics.'); return false; }
      if (!here()) { playTrackAlone(t.id); return false; }
      return true;
    };
    const textMode = () => {
      st.mode = 'text';
      box.innerHTML = `<div class="ls"><p class="ls-help">Type or paste the lyrics, one line for each line that's sung. A line with only ♪ marks a break with no singing.</p>`
        + `<textarea class="field ls-ta" data-drag spellcheck="false" aria-label="Lyrics" placeholder="The lyrics, line by line"></textarea><div class="form-err ls-err" role="alert"></div>`
        + `<div class="ls-btns"><button type="button" class="btn ghost" data-ls="plain">Save without timing</button><button type="button" class="btn light" data-ls="sync">Time the lines</button></div></div>`;
      const ta = box.querySelector('.ls-ta');
      ta.value = st.lines.map(l => l.text).join('\n');
      ta.focus();
    };
    const fromText = () => {
      const ta = box.querySelector('.ls-ta'); if (!ta) return true;
      const old = st.lines, next = this.split(ta.value);
      // Lines that stayed the same (in the same place) keep their time.
      next.forEach((l, i) => { if (old[i] && old[i].text === l.text) l.t = old[i].t; });
      st.lines = next;
      return next.length > 0;
    };
    const row = (l, i) => `<button type="button" class="ls-row${l.t != null ? ' timed' : ''}" data-i="${i}"><span class="ls-t">${this.show(l.t)}</span><span class="ls-x">${esc(l.text)}</span></button>`;
    const syncMode = () => {
      st.mode = 'sync'; st.shown = -2;
      box.innerHTML = `<div class="ls"><div class="ls-bar"><button type="button" class="ls-sk" data-ls="back" aria-label="Back 5 seconds">−5 s</button>`
        + `<button type="button" class="ls-pp" data-ls="pp" aria-label="Play">${ic('play')}</button><button type="button" class="ls-sk" data-ls="fwd" aria-label="Forward 5 seconds">+5 s</button>`
        + `<span class="ls-time">0:00.0</span><span class="ls-count"></span></div>`
        + `<div class="ls-lines" data-drag>${st.lines.map(row).join('')}</div>`
        + `<p class="ls-help">Play the song and ${o.keys ? 'press <kbd>Space</kbd> or <b>Time this line</b>' : 'tap <b>Time this line</b>'} as each line starts. ${o.keys ? '<kbd>Backspace</kbd> takes the last time off, <kbd>↑</kbd> <kbd>↓</kbd> choose the line, <kbd>←</kbd> <kbd>→</kbd> skip 5 seconds. ' : ''}Choose a line to time it again from there.</p>`
        + `<div class="ls-tools"><button type="button" class="ep-link" data-ls="earlier">0.1 s earlier</button><button type="button" class="ep-link" data-ls="later">0.1 s later</button><button type="button" class="ep-link" data-ls="undo">Undo time</button><button type="button" class="ep-link" data-ls="edit">Edit text</button></div>`
        + `<div class="form-err ls-err" role="alert"></div>`
        + `<div class="ls-btns"><button type="button" class="btn ghost" data-ls="save">Save</button><button type="button" class="btn light ls-tap" data-ls="tap">Time this line</button></div></div>`;
      mark(true);
    };
    // Which line is next to time, which one plays now (from the times so far), and the clock.
    const mark = scroll => {
      const rows = box.querySelectorAll('.ls-row');
      rows.forEach((r, i) => { r.classList.toggle('next', i === st.cur); r.classList.toggle('timed', st.lines[i].t != null); r.querySelector('.ls-t').textContent = this.show(st.lines[i].t); });
      const n = timed(), c = box.querySelector('.ls-count');
      if (c) c.textContent = st.cur >= st.lines.length ? (n === st.lines.length ? 'Every line is timed' : `${n} of ${st.lines.length} lines timed`) : `${n} of ${st.lines.length} lines timed`;
      const tap = box.querySelector('[data-ls="tap"]'); if (tap) tap.disabled = st.cur >= st.lines.length;
      const r = rows[Math.min(st.cur, rows.length - 1)];
      if (scroll && r) { const L_ = box.querySelector('.ls-lines'); L_.scrollTop = Math.max(0, r.offsetTop - L_.offsetTop - L_.clientHeight * .4); }
    };
    const tick = () => {
      st.raf = requestAnimationFrame(tick);
      if (st.mode !== 'sync') return;
      const on = here(), now_ = on ? curTime() : 0, playing = on && isPlaying();
      const tm = box.querySelector('.ls-time'); if (tm) tm.textContent = on ? this.show(now_) : 'Not playing';
      const pp = box.querySelector('.ls-pp');
      if (pp && pp.dataset.on !== String(playing)) { pp.dataset.on = playing; pp.innerHTML = ic(playing ? 'pause' : 'play'); pp.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
      let k = -1;
      if (on) st.lines.forEach((l, i) => { if (l.t != null && l.t <= now_ + .05 && (k < 0 || l.t >= st.lines[k].t)) k = i; });
      if (k !== st.shown) { st.shown = k; box.querySelectorAll('.ls-row').forEach((r, i) => r.classList.toggle('on', i === k)); }
    };
    const tap = () => {
      if (st.cur >= st.lines.length || !ensure()) return;
      if (!isPlaying()) { play(); return; }
      err('');
      st.lines[st.cur].t = Math.round(curTime() * 100) / 100;
      st.cur++; keep(); mark(true);
    };
    const undo = () => {
      if (st.cur <= 0) return;
      st.cur--;
      const was = st.lines[st.cur].t; st.lines[st.cur].t = null;
      if (was != null && here()) seek(Math.max(0, was - 3));
      keep(); mark(true);
    };
    const nudge = d => {
      const i = Math.min(st.cur, st.lines.length) - 1, l = st.lines[i];
      if (!l || l.t == null) { err('Time a line first.'); return; }
      l.t = Math.max(0, Math.round((l.t + d) * 100) / 100); err(''); keep(); mark(false);
    };
    const pick = i => {
      if (i < 0 || i > st.lines.length) return;
      st.cur = i; err('');
      const l = st.lines[i], before = st.lines[i - 1];
      const at = l && l.t != null ? l.t - 2 : before && before.t != null ? before.t - 1 : null;
      if (at != null && here()) seek(Math.max(0, at));
      mark(true);
    };
    const save = async lines => {
      if (st.busy) return;
      let text;
      if (lines) {
        const left = lines.filter(l => l.t == null).length;
        if (left) { err(`${count(left, 'line')} ${left === 1 ? "isn't" : "aren't"} timed yet. Time ${left === 1 ? 'it' : 'them'}, or save the lyrics without timing (Edit text).`); return; }
        const bad = lines.findIndex((l, i) => i && l.t < lines[i - 1].t);
        if (bad > 0) { err(`“${lines[bad].text}” is timed before the line above it. Choose it and time it again.`); pick(bad); return; }
        text = this.lrc(t, lines);
      } else {
        if (!fromText()) { err('Add the lyrics first.'); return; }
        text = st.lines.map(l => l.text).join('\n');
      }
      st.busy = true; err('');
      try {
        const d = await this.save(t, text);
        o.close();
        const prev = d.previous || '';
        o.toast(d.unchanged ? 'The lyrics were already like this' : d.where === 'store' ? 'Lyrics saved in Axdio (the music folder is read-only)' : 'Lyrics saved',
          d.unchanged ? {} : { action: 'Undo', onAction: () => this.save(t, prev).then(() => o.toast(prev ? 'The old lyrics are back' : 'Lyrics taken off'), e => o.toast(e.message)) });
      } catch (e) { err(e.message); st.busy = false; }
    };
    box.addEventListener('click', e => {
      const r = e.target.closest('.ls-row'); if (r) { pick(+r.dataset.i); return; }
      const b = e.target.closest('[data-ls]'); if (!b) return;
      const a = b.dataset.ls;
      if (a === 'sync') {
        if (!fromText()) { err('Add the lyrics first.'); return; }
        if (!timed()) st.cur = 0; else { const f = st.lines.findIndex(l => l.t == null); st.cur = f < 0 ? st.lines.length : f; }
        keep(); syncMode();
        if (ensure() && !timed()) { seek(0); }
      }
      else if (a === 'plain') save(null);
      else if (a === 'edit') { keep(); textMode(); }
      else if (a === 'tap') tap();
      else if (a === 'undo') undo();
      else if (a === 'earlier') nudge(-.1);
      else if (a === 'later') nudge(.1);
      else if (a === 'pp') { if (ensure()) isPlaying() ? pause() : play(); }
      else if (a === 'back' || a === 'fwd') { if (ensure()) seek(Math.max(0, curTime() + (a === 'back' ? -5 : 5))); }
      else if (a === 'save') save(st.lines);
    });
    st.keys = e => {
      if (st.mode !== 'sync' || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input, textarea'))) return;
      const k = e.key, act = { ' ': tap, Backspace: undo, ArrowUp: () => pick(Math.max(0, st.cur - 1)), ArrowDown: () => pick(Math.min(st.lines.length, st.cur + 1)),
        ArrowLeft: () => { if (ensure()) seek(Math.max(0, curTime() - 5)); }, ArrowRight: () => { if (ensure()) seek(curTime() + 5); } }[k];
      if (!act) return;
      e.preventDefault(); e.stopPropagation(); act();
    };
    document.addEventListener('keydown', st.keys, true);
    box.innerHTML = `<p class="muted">Reading the lyrics…</p>`;
    (async () => {
      const draft = this.drafts.get(t.rel);
      if (draft) { st.lines = draft.map(l => ({ ...l })); const f = st.lines.findIndex(l => l.t == null); st.cur = f < 0 ? st.lines.length : f; syncMode(); return; }
      let r = { lines: [], synced: false };
      try { r = await this.read(t); } catch (e) { /* offline: start empty */ }
      if (st.mode !== 'load') return;
      st.lines = r.lines;
      if (r.synced) { st.cur = st.lines.length; syncMode(); } else textMode();
    })();
    st.raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(st.raf); st.mode = 'gone'; document.removeEventListener('keydown', st.keys, true); };
  },
};

/* Internet radio: stations everyone on the server can play (admins add them) and each listener's own. They play
   through the server (/api/radio/<id>/stream), which also reads out the song a station says is on. In the player a
   station is a track of its own (rel "@radio:<id>", t.radio): live, so no seeking or length, and nothing goes into
   history, Liked Songs, playlists or downloads. */
const Radio = {
  list: [], canAdd: false, canShare: false, loaded: false, cur: '', timer: 0, retries: 0, arts: new Map(),
  on: () => feat('radio'),
  LIVE: 'Live radio',
  loadCached() { this.list = LS.get('axdio_radio', []) || []; },
  async load() {
    if (!this.on()) { this.set([]); this.loaded = true; return this.list; }
    try {
      const d = await api('/api/radio');
      this.canAdd = !!d.can_add; this.canShare = !!d.can_share;
      this.set(d.stations || []);
      LS.set('axdio_radio', this.list.map(({ url, ...st }) => st));   // addresses stay on the server
    } catch (e) { /* offline, or signed out of a private server */ }
    this.loaded = true;
    return this.list;
  },
  set(list) {
    const same = JSON.stringify(list) === JSON.stringify(this.list);
    this.list = list; this.register();
    if (!same) UI.dirty(['radio', 'home', 'library'], true);
  },
  get(id) { return this.list.find(s => s.id === id) || null; },
  // The stations as tracks of the player (again after every library refresh, which starts L afresh).
  register() {
    if (!L.tracks) return;
    let ar = L.artistByKey.get('@radio-artist'), al = L.albumByKey.get('@radio-album');
    if (!ar) {
      ar = { id: L.artists.length, key: '@radio-artist', name: 'Radio', albumIds: [], trackIds: [], featIds: [], compIds: new Set(), rel: new Map(), cover: '', s: '', mtime: 0, radio: true };
      L.artists.push(ar); L.artistByKey.set(ar.key, ar);
    }
    if (!al) {
      al = { id: L.albums.length, key: '@radio-album', name: 'Radio', title: 'Radio', artistId: ar.id, trackIds: [], mtime: 0, type: 'Radio', comp: false, cover: '', s: '', seen: new Map(), hc: false, radio: true };
      ar.albumIds.push(al.id); L.albums.push(al); L.albumByKey.set(al.key, al);
    }
    for (const st of this.list) {
      const rel = '@radio:' + st.id;
      let t = L.byRel.get(rel);
      if (!t) {
        t = { id: L.tracks.length, rel, title: st.name, artist: st.genre || this.LIVE, artistId: ar.id, albumId: al.id, no: 0, mtime: 0, hc: false, st: '', sa: '', s: '', src: '', radio: st };
        L.tracks.push(t); L.byRel.set(rel, t);
      } else { t.radio = st; t.title = st.name; if (!t.song) t.artist = st.genre || this.LIVE; }
    }
  },
  track(id) { return L.byRel.get('@radio:' + id) || null; },
  ids() { return this.list.map(s => this.track(s.id)).filter(Boolean).map(t => t.id); },
  src: t => `/api/radio/${encodeURIComponent(t.radio.id)}/stream`,
  playing(id) { const t = curTrack(); return !!(t && t.radio && t.radio.id === id); },
  // Play a station (the others follow with next and previous); the one that's on pauses and resumes.
  play(id) {
    const t = this.track(id); if (!t) return;
    if (PartyHook.h) { UI.toast("Radio can't play in a listening party"); return; }
    if (curTrack() === t && !P.pending) { togglePlay(); return; }
    const ctx = this.ctx(id);
    if (ctx) playCtx(ctx, ctx.ids.indexOf(t.id));
  },
  // All stations as one context (next and previous move between them), starting at one of them.
  ctx(id) {
    const ids = this.ids(); if (!ids.length) return null;
    const t = id ? this.track(id) : null;
    return makeCtx('radio', 'stations', 'Radio', ids, 'radio:' + (t ? t.radio.id : this.list[0].id));
  },
  // A station's tile: its initials on a colour of its own (stations have no artwork here).
  art(id) {
    const st = this.get(id) || { name: 'Radio' };
    const key = id + ':' + st.name;
    if (this.arts.has(key)) return this.arts.get(key);
    const words = st.name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || 'R').slice(0, 2)).toUpperCase();
    const bg = PALETTE[hashStr(st.name) % PALETTE.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${bg}"/>`
      + `<text x="60" y="61" dominant-baseline="middle" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="${ini.length > 1 ? 44 : 52}" font-weight="700" fill="#fff">${esc(ini)}</text></svg>`;
    const url = 'data:image/svg+xml,' + encodeURIComponent(svg);
    this.arts.set(key, url);
    return url;
  },
  meta(t) {
    if (t.song) { const [a, s] = t.song.includes(' - ') ? [t.song.split(' - ')[0], t.song.slice(t.song.indexOf(' - ') + 3)] : [t.title, t.song]; return { title: s, artist: a, album: t.title }; }
    return { title: t.title, artist: this.LIVE, album: 'Radio' };
  },
  // The song a station says is on, asked for every 15 seconds while it plays here.
  changed(t) {
    clearTimeout(this.timer);
    if (!t || !t.radio) { this.cur = ''; return; }
    if (P.ctx && P.ctx.type === 'radio') P.ctx.recent = 'radio:' + t.radio.id;
    if (this.cur !== t.rel) { this.cur = t.rel; this.retries = 0; }
    this.timer = setTimeout(() => this.poll(), 3000);
  },
  async poll() {
    clearTimeout(this.timer);
    const t = curTrack(); if (!t || !t.radio) return;
    if (isPlaying() && !Remote.on) {
      try { const d = await api(`/api/radio/${encodeURIComponent(t.radio.id)}/now`); if (curTrack() === t) this.setNow(t, d.title || ''); } catch (e) { /* try again later */ }
    }
    this.timer = setTimeout(() => this.poll(), 15000);
  },
  setNow(t, title) {
    if ((t.song || '') === title) return;
    t.song = title; t.artist = title || t.radio.genre || this.LIVE;
    UI.track(t); updateMediaSession(t); UI.dirty(['radio'], true);
  },
  // The stream broke off or never started: try again twice, then say so.
  lost(t, error) {
    document.body.classList.remove('buffering');
    if (this.retries++ < 2 && navigator.onLine) { setTimeout(() => { if (curTrack() === t) load(t.id, true); }, 1500 * this.retries); return; }
    pause();
    UI.toast(error ? `Couldn't reach ${t.title}. The station may be offline` : `${t.title} stopped sending sound`);
  },
  // Adding, changing and removing (the server checks the address can be played first).
  check: (url, shared) => api('/api/radio/check', { url, shared: !!shared }),
  async save(st, id) {
    const d = await api(id ? `/api/radio/${encodeURIComponent(id)}` : '/api/radio', st);
    await this.load();
    return d;
  },
  async remove(id) {
    await api(`/api/radio/${encodeURIComponent(id)}`, null, 'DELETE');
    const t = this.track(id);
    if (t && curTrack() === t) pause();
    this.list = this.list.filter(s => s.id !== id);
    await this.load();
  },
};

SIGNOUT.push(() => { Radio.canAdd = Radio.canShare = false; Radio.load(); });

/* Audiobooks: songs the server marks as books ("book": true: in an audiobook folder, with an audiobook genre, or an
   .m4b file). They play in order and as they are (no crossfade, no smart transitions, no waveform or lyrics), at
   their own speed, and start where the listener stopped: each file's position is kept here and, signed in, in the
   account (/api/books), so it carries over to their other devices and Subsonic apps. A file's chapters (from its tags
   or a cue sheet) come from /api/books/chapters: next and previous move between them, and the sleep timer can stop
   at the end of one. */
const BOOK_SPEEDS = [.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const Book = {
  prog: {}, ch: new Map(), idx: -1, sent: 0, saved: 0, dirty: new Set(),
  on: () => feat('books'),
  is(t) { return !!(t && ((t.book && feat('books')) || t.pod)); },   // podcast episodes play like books too (see Pod)
  key: () => (U.token ? 'axdio_books_u' : 'axdio_books'),
  speed: () => clamp(+S.bookSpeed || 1, .5, 3),
  setSpeed(r) {
    S.bookSpeed = clamp(+r || 1, .5, 3); saveS(); applyRate(); setPositionState();
    UI.toast(`Books and podcasts play at ${this.speedLabel()}`); UI.book();
  },
  speedLabel: (r = Book.speed()) => `${String(+r.toFixed(2))}×`,
  loadCached() { this.prog = LS.get(this.key(), {}) || {}; },
  store() { LS.set(this.key(), this.prog); },
  // The account's positions; places kept on this device while signed out (or offline) are sent up when newer.
  async load() {
    this.loadCached();
    if (!U.token || !this.on()) { UI.book(); return; }
    try {
      const d = await api('/api/books');
      const theirs = d.progress || {}, local = LS.get('axdio_books', {}) || {};
      const up = [];
      for (const src of [this.prog, local]) for (const [rel, e] of Object.entries(src)) {
        if (!theirs[rel] || (e.at || 0) > (theirs[rel].at || 0)) { theirs[rel] = e; up.push({ rel, pos: e.pos, dur: e.dur, done: !!e.done }); }
      }
      this.prog = theirs; this.store(); LS.del('axdio_books');
      if (up.length) api('/api/books/progress', { items: up.slice(0, 50) }).catch(() => {});
    } catch (e) { /* offline: what this device knows */ }
    UI.book(); UI.dirty(['books', 'home', 'album'], true);
  },
  get(t) { return (t && (t.pod ? Pod.prog : this.prog)[t.rel]) || null; },
  // Where a file starts: a little before where the listener stopped, so they hear the end of the sentence again.
  resumeAt(t) { const e = this.get(t); return e && !e.done && e.pos > 5 ? Math.max(0, e.pos - 3) : 0; },
  // Remember where the listener is in a file: on this device at once, on the server every 30 s and when it matters.
  note(t, pos, dur, now_) {
    if (!this.is(t) || t.ext || !(dur > 0) || !isFinite(dur) || !(pos >= 0)) return;
    const box = t.pod ? Pod : this;                              // a podcast episode's place is kept with the podcasts
    const e = { pos: Math.round(pos * 10) / 10, dur: Math.round(dur * 10) / 10, at: Math.floor(now() / 1000) };
    if (pos >= dur - Math.min(15, dur * .05)) e.done = true;   // the last 15 seconds (or 5% of a short file)
    const old = box.prog[t.rel];
    if (old && !now_ && Math.abs(old.pos - e.pos) < 1) return;
    box.prog[t.rel] = e; box.dirty.add(t.rel);
    if (now_ || now() - box.saved > 5000) { box.saved = now(); box.store(); }
    if (now_ || now() - box.sent > 30000) box.send();
    if (!old || !!old.done !== !!e.done) UI.dirty(t.pod ? ['podcasts', 'podcast', 'home'] : ['books', 'home']);
  },
  send(keepalive) {
    if (!this.dirty.size) return;
    const items = [...this.dirty].slice(0, 50).map(rel => { const e = this.prog[rel] || {}; return { rel, pos: e.pos, dur: e.dur, done: !!e.done }; });
    this.dirty.clear(); this.sent = now();
    if (!U.token) return;
    const headers = { 'Content-Type': 'application/json', 'X-Auth-Token': U.token };
    fetch('/api/books/progress', { method: 'POST', headers, body: JSON.stringify({ items }), keepalive: !!keepalive }).catch(() => {});
  },
  tick(t, el) {
    this.note(t, el.currentTime, el.duration);
    const i = this.chapterAt(t, el.currentTime);
    if (i !== this.idx) { this.idx = i; UI.book(); }
    if (SL.eoc && SL.at && el.currentTime >= SL.at - .25 && !el.paused) {
      setSleep(0); pause(); UI.toast('Sleep timer ended — sweet dreams');
    }
  },
  seeked() { if (SL.eoc && SL.at) { SL.at = this.chapterEnd(); updateSleepUi(); } },
  changed(t) {
    this.idx = -1;
    if (!this.is(t)) { UI.book(); return; }
    applyRate();
    this.chapters(t);
    if (SL.eoc) { SL.at = this.chapterEnd(); if (!SL.at) SL.eot = true; }
    UI.book();
  },
  // A file's chapters ([] while they load, or when it has none).
  chapters(t) {
    if (!this.is(t) || t.ext || t.rel[0] === '@') return [];
    const have = this.ch.get(t.rel);
    if (Array.isArray(have)) return have;
    if (!have) {
      this.ch.set(t.rel, 'loading');
      api('/api/books/chapters?rel=' + encodeURIComponent(t.rel)).then(d => {
        this.ch.set(t.rel, d.chapters || []);
        if (curTrack() === t) { this.idx = -1; if (SL.eoc) SL.at = this.chapterEnd(); UI.book(); }
      }).catch(() => this.ch.delete(t.rel));
    }
    return [];
  },
  chapterAt(t, time) {
    const ch = this.chapters(t);
    let i = -1;
    for (let k = 0; k < ch.length && ch[k].start <= time + .25; k++) i = k;
    return i;
  },
  // Where the chapter playing now ends (0 when there are no chapters).
  chapterEnd() {
    const t = curTrack(), ch = this.chapters(t);
    if (!ch.length) return 0;
    const i = this.chapterAt(t, curTime());
    return i + 1 < ch.length ? ch[i + 1].start : (audio.duration || P.dur || 0);
  },
  nextChapter() {
    const t = curTrack(), ch = this.chapters(t);
    if (!ch.length || Remote.on) return false;
    const i = this.chapterAt(t, curTime());
    if (i + 1 >= ch.length) return false;
    seek(ch[i + 1].start); return true;
  },
  prevChapter() {
    const t = curTrack(), ch = this.chapters(t);
    if (!ch.length || Remote.on) return false;
    const i = this.chapterAt(t, curTime());
    if (i < 0) return false;
    if (curTime() - ch[i].start > 3) { seek(ch[i].start); return true; }   // back to this chapter's start
    if (i > 0) { seek(ch[i - 1].start); return true; }
    return false;                                                          // the first chapter: the file before
  },
  skip(sec) { const t = curTrack(); if (!t) return; seek(Math.max(0, curTime() + sec)); },
  // Books: albums whose files are all books.
  ctxIs(ids) { return ids.length > 0 && ids.every(id => this.is(L.tracks[id])); },
  albums() { return this.on() ? L.albums.filter(al => al.book && al.trackIds.length) : []; },
  // The file of a book to play now: the last one listened to, or the one after it if that one is finished.
  startIndex(ids) {
    let best = -1, at = -1;
    ids.forEach((id, i) => { const e = this.get(L.tracks[id]); if (e && e.at > at) { at = e.at; best = i; } });
    if (best < 0) return 0;
    if (this.get(L.tracks[ids[best]]).done) return best + 1 < ids.length ? best + 1 : 0;
    return best;
  },
  // How far the listener is in a book: {started, done, pct, left (seconds), at, cur (the file to play)}.
  state(al) {
    const ids = al.trackIds;
    let total = 0, heard = 0, at = 0, started = false, done = ids.length > 0;
    for (const id of ids) {
      const t = L.tracks[id], e = this.get(t), d = (e && e.dur) || t.dur || 0;
      total += d;
      if (e) { started = true; at = Math.max(at, e.at || 0); heard += e.done ? d : Math.min(e.pos || 0, d); }
      if (!e || !e.done) done = false;
    }
    return { started, done, at, total, heard, pct: total ? clamp(heard / total, 0, 1) : 0, left: Math.max(0, total - heard), cur: ids[this.startIndex(ids)] };
  },
  // Books the listener is in the middle of, the most recent first.
  inProgress() {
    return this.albums().map(al => [al, this.state(al)]).filter(([, st]) => st.started && !st.done).sort((a, b) => b[1].at - a[1].at).map(x => x[0]);
  },
  // "2 hr 5 min left", "Finished", "4 hr 10 min".
  line(al) {
    const st = this.state(al);
    if (st.done) return 'Finished';
    if (st.started) return st.left > 30 ? `${fmtLong(st.left)} left` : 'Almost finished';
    return st.total ? fmtLong(st.total) : count(al.trackIds.length, 'part');
  },
  // Start over, or mark finished: every file of the book.
  mark(al, finished) {
    const items = al.trackIds.map(id => {
      const t = L.tracks[id], d = (this.get(t) || {}).dur || t.dur || 0;
      if (finished) this.prog[t.rel] = { pos: d, dur: d, at: Math.floor(now() / 1000), done: true }; else delete this.prog[t.rel];
      return finished ? { rel: t.rel, pos: d, dur: d || undefined, done: true } : { rel: t.rel, clear: true };
    });
    this.store();
    if (U.token) api('/api/books/progress', { items: items.slice(0, 50) }).catch(() => UI.toast("Couldn't save that — try again"));
    UI.toast(finished ? `Marked ${al.title} as finished` : `${al.title} starts from the beginning`);
    UI.dirty(['books', 'home', 'album'], true); UI.book();
  },
};
SIGNOUT.push(() => { Book.send(true); LS.del('axdio_books_u'); setTimeout(() => { Book.loadCached(); UI.book(); }, 0); });
window.addEventListener('pagehide', () => { const t = curTrack(); if (Book.is(t) && !P.pending) Book.note(t, audio.currentTime, audio.duration, false); Book.send(true); Pod.send(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { Book.send(true); Pod.send(true); } });

/* Podcasts: each listener follows their own (found by name in Apple's podcast directory, or by the feed's address).
   The server reads the feeds and passes episodes and pictures through (/api/podcasts/...), so the listener's address
   stays private. In the player an episode is a track of its own (rel "@pod:<podcast>/<episode>", t.pod) that plays
   like a book (Book.is): at the book speed, from where the listener stopped, with no crossfade, lyrics, likes,
   history or downloads. Places are kept here and, signed in, in the account (/api/podcasts/progress), so they carry
   over to other devices and Subsonic apps; "done" means played. */
const Pod = {
  list: [], prog: {}, feeds: new Map(), found: new Map(), known: {}, loaded: false, dirty: new Set(), sent: 0, saved: 0,
  on: () => feat('podcasts'),
  key: () => (U.token ? 'axdio_pod_prog_u' : 'axdio_pod_prog'),
  loadCached() {
    this.list = (U.token && LS.get('axdio_podcasts', [])) || [];
    this.prog = LS.get(this.key(), {}) || {};
    this.known = LS.get('axdio_pod_eps', {}) || {};
  },
  store() { LS.set(this.key(), this.prog); },
  // The podcasts followed and where the listener is in their episodes (places kept here while offline go up).
  async load() {
    this.loadCached();
    if (!this.on() || !U.token) { this.list = []; this.loaded = true; UI.dirty(['podcasts', 'library', 'home'], true); return; }
    try {
      const d = await api('/api/podcasts');
      this.list = d.podcasts || [];
      const theirs = d.progress || {}, up = [];
      for (const [rel, e] of Object.entries(this.prog)) {
        if (!theirs[rel] || (e.at || 0) > (theirs[rel].at || 0)) { theirs[rel] = e; up.push({ rel, pos: e.pos, dur: e.dur, done: !!e.done }); }
      }
      this.prog = theirs; this.store();
      LS.set('axdio_podcasts', this.list.map(({ about, ...p }) => p));
      if (up.length) api('/api/podcasts/progress', { items: up.slice(0, 50) }).catch(() => {});
    } catch (e) { /* offline: what this device knows */ }
    this.loaded = true;
    UI.dirty(['podcasts', 'podcast', 'library', 'home'], true); UI.book();
    this.fillInProgress();
  },
  // Episodes the listener is partway through on another device: read those podcasts (the 4 most recent) so they
  // show under "Continue listening" here too.
  async fillInProgress() {
    const pids = uniq(Object.entries(this.prog).filter(([rel, e]) => !e.done && e.pos > 5 && !L.byRel.get(rel))
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).map(([rel]) => rel.slice(5, rel.indexOf('/'))))
      .filter(id => this.following(id) && !this.feeds.has(id)).slice(0, 4);
    let got = 0;
    for (const id of pids) { try { await this.feed(id); got++; } catch (e) { /* offline or gone: skip it */ } }
    if (got) UI.dirty(['podcasts', 'home'], true);
  },
  get(id) { return this.list.find(p => p.id === id) || null; },
  following(id) { return this.list.some(p => p.id === id); },
  // A podcast with its episodes (newest first), from the server; kept for this visit.
  async feed(id, fresh) {
    const d = await api(`/api/podcasts/${encodeURIComponent(id)}${fresh ? '?fresh=1' : ''}`);
    this.feeds.set(id, d); this.register(d);
    const i = this.list.findIndex(p => p.id === id);
    if (i >= 0) { const { episodes, ...p } = d; this.list[i] = { ...this.list[i], ...p }; }
    return d;
  },
  // Find podcasts by name, or read one by its feed's address.
  async search(q) {
    const res = (await api('/api/podcasts/search?q=' + encodeURIComponent(q))).results || [];
    res.forEach(r => this.found.set(r.id, r));
    return res;
  },
  // A podcast to look at (followed, or found in a search): read with its episodes.
  async preview(id) {
    if (this.feeds.has(id)) return this.feeds.get(id);
    const r = this.found.get(id);
    try { return await this.feed(id); } catch (e) { if (e.status !== 404 || !r || !r.feed) throw e; }
    await api('/api/podcasts/search?q=' + encodeURIComponent(r.feed));   // reads the feed, so it can be opened
    return this.feed(id);
  },
  async follow(feedUrl) {
    const d = await api('/api/podcasts', { feed: feedUrl });
    this.feeds.set(d.id, d); this.register(d);
    await this.load();
    return d;
  },
  // Podcasts from another app: an OPML file (what podcast apps export) or a list of feed addresses. Resolves with the
  // server's count ({found, added, already, over}), or null when no file was picked.
  async importFile() {
    const file = await new Promise(resolve => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.opml,.xml,.txt,text/x-opml,text/xml,application/xml,text/plain'; inp.style.display = 'none';
      inp.addEventListener('change', () => { resolve(inp.files[0] || null); inp.remove(); });
      inp.addEventListener('cancel', () => { resolve(null); inp.remove(); });
      document.body.appendChild(inp); inp.click();
    });
    if (!file) return null;
    if (file.size > 2 * 1024 * 1024) throw new Error('That file is too big for a list of podcasts (2 MB at most).');
    const fd = new FormData(); fd.append('file', file, file.name);
    const headers = {}; if (U.token) headers['X-Auth-Token'] = U.token;
    if (DEVICE_ID) headers['X-Axdio-Device'] = DEVICE_ID;
    const res = await fetch('/api/podcasts/opml', { method: 'POST', headers, body: fd, cache: 'no-store' });
    let d = null; try { d = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error((d && d.error) || "Couldn't read that file");
    await this.load();
    return d;
  },
  importNote(d) {
    if (!d) return '';
    const parts = [d.added ? `Following ${count(d.added, 'more podcast')}. Their episodes show up in a moment.` : 'No new podcasts in that file.'];
    if (d.already) parts.push(`${count(d.already, 'podcast')} you already follow.`);
    if (d.over) parts.push(`${count(d.over, 'podcast')} left out: that's the most you can follow.`);
    return parts.join(' ');
  },
  // The followed podcasts as an OPML file, for another podcast app.
  async exportFile() {
    const headers = {}; if (U.token) headers['X-Auth-Token'] = U.token;
    const res = await fetch('/api/podcasts/opml', { headers, cache: 'no-store' });
    if (!res.ok) throw new Error("Couldn't save your podcasts");
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob()); a.download = 'Axdio podcasts.opml';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  async unfollow(id) {
    await api(`/api/podcasts/${encodeURIComponent(id)}`, null, 'DELETE');
    for (const rel of Object.keys(this.prog)) if (rel.startsWith(`@pod:${id}/`)) delete this.prog[rel];
    this.store();
    await this.load();
  },
  // Episodes as tracks of the player (again after every library refresh, which starts L afresh). One album per
  // podcast ("@pod-album:<id>", so the player's "go to album" opens the podcast), all under one artist "Podcasts".
  register(pod) {
    if (!L.tracks) return;
    if (!pod) { for (const [id, k] of Object.entries(this.known)) this.register({ id, title: k.title, image: k.image, episodes: k.eps, partial: true }); return; }
    let ar = L.artistByKey.get('@pod-artist');
    if (!ar) {
      ar = { id: L.artists.length, key: '@pod-artist', name: 'Podcasts', albumIds: [], trackIds: [], featIds: [], compIds: new Set(), rel: new Map(), cover: '', s: '', mtime: 0, pod: true };
      L.artists.push(ar); L.artistByKey.set(ar.key, ar);
    }
    const key = '@pod-album:' + pod.id;
    let al = L.albumByKey.get(key);
    if (!al) {
      al = { id: L.albums.length, key, name: pod.title, title: pod.title, artistId: ar.id, trackIds: [], mtime: 0, type: 'Podcast', comp: false, cover: pod.image || '', s: '', seen: new Map(), hc: false, pod: pod.id };
      ar.albumIds.push(al.id); L.albums.push(al); L.albumByKey.set(key, al);
    }
    if (pod.title) { al.title = al.name = pod.title; }
    if (pod.image) al.cover = pod.image;
    const ids = [];
    for (const e of pod.episodes || []) {
      let t = L.byRel.get(e.rel);
      const info = { pid: pod.id, eid: e.id, date: e.date || 0, image: e.image || '', notes: e.notes || '', show: pod.title };
      if (!t) {
        t = { id: L.tracks.length, rel: e.rel, title: e.title, artist: pod.title, artistId: ar.id, albumId: al.id, no: 0, mtime: e.date || 0, hc: false, st: '', sa: '', s: '', src: '', dur: +e.dur || 0, pod: info };
        L.tracks.push(t); L.byRel.set(e.rel, t);
      } else {
        t.title = e.title; t.artist = pod.title; t.dur = +e.dur || t.dur;
        t.pod = { ...info, notes: info.notes || (t.pod && t.pod.notes) || '' };
      }
      ids.push(t.id);
    }
    if (!pod.partial) al.trackIds = ids;
    else al.trackIds = uniq(al.trackIds.concat(ids));
  },
  // Remember an episode that's playing, so it's still there after a reload (the 40 most recent).
  remember(t) {
    if (!t || !t.pod) return;
    const k = this.known[t.pod.pid] || { title: t.pod.show, image: (this.get(t.pod.pid) || {}).image || '', eps: [], at: 0 };
    k.eps = [{ id: t.pod.eid, rel: t.rel, title: t.title, dur: t.dur, date: t.pod.date, image: t.pod.image }].concat(k.eps.filter(e => e.rel !== t.rel)).slice(0, 10);
    k.at = now(); k.title = t.pod.show || k.title;
    this.known[t.pod.pid] = k;
    const keep = Object.entries(this.known).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
    this.known = Object.fromEntries(keep);
    LS.set('axdio_pod_eps', this.known);
  },
  src: t => `/api/podcasts/${encodeURIComponent(t.pod.pid)}/${encodeURIComponent(t.pod.eid)}/stream`,
  art(rel) {
    const t = L.byRel && L.byRel.get(rel);
    if (!t || !t.pod) return NOART;
    return t.pod.image || (L.albums[t.albumId] || {}).cover || (this.get(t.pod.pid) || {}).image || NOART;
  },
  podOf(t) { return t && t.pod ? L.albums[t.albumId] : null; },
  // Play an episode; the podcast's other episodes follow (older ones next), each from where the listener stopped.
  play(t, list) {
    if (!t || !t.pod) return;
    if (PartyHook.h) { UI.toast("Podcasts can't play in a listening party"); return; }
    if (curTrack() === t && !P.pending) { togglePlay(); return; }
    const al = this.podOf(t), ids = list || (al ? al.trackIds : [t.id]);
    this.remember(t);
    playCtx(makeCtx('album', al ? al.key : 'podcast', al ? al.title : 'Podcast', ids, 'pod:' + t.pod.pid), Math.max(0, ids.indexOf(t.id)));
  },
  // Play a podcast from its card: the episode the listener is in the middle of, else the newest one not played.
  async playLatest(id) {
    let d = this.feeds.get(id);
    if (!d) { try { d = await this.feed(id); } catch (e) { UI.toast(e.message); return; } }
    const al = L.albumByKey.get('@pod-album:' + id); if (!al || !al.trackIds.length) { UI.toast('No episodes yet'); return; }
    const eps = al.trackIds.map(x => L.tracks[x]);
    const t = eps.find(x => this.state(x).started && !this.state(x).done) || eps.find(x => !this.state(x).done) || eps[0];
    this.play(t);
  },
  // How far the listener is in an episode: {started, done, pct, left}.
  state(t) {
    if (!t) return { started: false, done: false, pct: 0, left: 0, dur: 0 };
    const e = Book.get(t), dur = (e && e.dur) || t.dur || 0;
    if (!e) return { started: false, done: false, pct: 0, left: dur, dur };
    if (e.done) return { started: true, done: true, pct: 1, left: 0, dur };
    return { started: e.pos > 5, done: false, pct: dur ? clamp(e.pos / dur, 0, 1) : 0, left: Math.max(0, dur - e.pos), dur };
  },
  // "45 min", "12 min left", "Played".
  line(t) {
    const st = this.state(t);
    if (st.done) return 'Played';
    if (st.started) return st.left > 30 ? `${fmtLong(st.left)} left` : 'Almost done';
    return st.dur ? fmtLong(st.dur) : '';
  },
  // Episodes the listener is in the middle of (from the ones this device knows), the most recent first.
  inProgress() {
    if (!this.on()) return [];
    return Object.entries(this.prog).filter(([rel, e]) => !e.done && e.pos > 5 && L.byRel.get(rel))
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).map(([rel]) => L.byRel.get(rel)).filter(t => t.pod);
  },
  // Played or not played: one episode, or every episode of a podcast.
  mark(t, played) {
    const d = (Book.get(t) || {}).dur || t.dur || 0;
    if (played) this.prog[t.rel] = { pos: d, dur: d, at: Math.floor(now() / 1000), done: true }; else delete this.prog[t.rel];
    this.store();
    if (U.token) api('/api/podcasts/progress', played ? { rel: t.rel, pos: d, dur: d || undefined, done: true } : { rel: t.rel, clear: true }).catch(() => UI.toast("Couldn't save that. Try again"));
    UI.dirty(['podcast', 'podcasts', 'home'], true); UI.book();
  },
  async markAll(id, played) {
    const d = await api(`/api/podcasts/${encodeURIComponent(id)}`, { played });
    this.prog = { ...this.prog, ...(d.progress || {}) };
    if (!played) for (const rel of Object.keys(this.prog)) if (rel.startsWith(`@pod:${id}/`) && !(d.progress || {})[rel]) delete this.prog[rel];
    this.store();
    UI.dirty(['podcast', 'podcasts', 'home'], true); UI.book();
  },
  send(keepalive) {
    if (!this.dirty.size) return;
    const items = [...this.dirty].slice(0, 50).map(rel => { const e = this.prog[rel] || {}; return { rel, pos: e.pos, dur: e.dur, done: !!e.done }; });
    this.dirty.clear(); this.sent = now();
    if (!U.token) return;
    const headers = { 'Content-Type': 'application/json', 'X-Auth-Token': U.token };
    fetch('/api/podcasts/progress', { method: 'POST', headers, body: JSON.stringify({ items }), keepalive: !!keepalive }).catch(() => {});
  },
  // "Today", "Yesterday", "3 Dec", "3 Dec 2024".
  date(sec) {
    if (!sec) return '';
    const d = new Date(sec * 1000), t = new Date(), day = 864e5;
    const days = Math.floor((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / day);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, d.getFullYear() === t.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  },
};
SIGNOUT.push(() => { Pod.send(true); LS.del('axdio_pod_prog_u'); LS.del('axdio_podcasts'); setTimeout(() => { Pod.loadCached(); Pod.list = []; UI.dirty(['podcasts', 'library', 'home'], true); }, 0); });

/* Sleep timer */
const SL = { end: 0, eot: false, eoc: false, at: 0, iv: 0, fade: 1 };
function setSleep(min) {
  clearInterval(SL.iv); SL.end = 0; SL.eot = false; SL.eoc = false; SL.at = 0; SL.fade = 1; applyVolume();
  if (min === 'eot') { SL.eot = true; UI.toast('Sleep timer: stops at the end of this song'); }
  else if (min === 'eoc') {
    // The end of the chapter playing now (a book without chapters: the end of this file).
    SL.eoc = true; SL.at = Book.chapterEnd();
    if (!SL.at) SL.eot = true;
    UI.toast('Sleep timer: stops at the end of this chapter');
  }
  else if (min > 0) {
    SL.end = now() + min * 60000;
    SL.iv = setInterval(sleepTick, 1000);
    UI.toast(`Sleep timer set for ${min >= 60 ? count(min / 60, 'hour') : min + ' min'}`);
  } else UI.toast('Sleep timer off');
  updateSleepUi();
}
function sleepTick() {
  const left = SL.end - now();
  if (left <= 0) { clearInterval(SL.iv); SL.end = 0; pause(); SL.fade = 1; applyVolume(); UI.toast('Sleep timer ended — sweet dreams'); updateSleepUi(); return; }
  if (left < 12000) { SL.fade = clamp(left / 12000, 0.05, 1); applyVolume(); }   // gentle fade (ignored on iOS)
  updateSleepUi();
}
const sleepLabel = () => SL.eoc ? 'End of chapter' : SL.eot ? 'End of song' : SL.end ? fmt((SL.end - now()) / 1000) + ' left' : 'Off';
function updateSleepUi() {
  $$('[data-sleep-btn]').forEach(b => b.classList.toggle('lit', !!(SL.end || SL.eot || SL.eoc)));
  $$('[data-sleep-val]').forEach(e => { e.textContent = sleepLabel(); });
  UI.sleep();
}

/* Persist the session so a reload or app switch resumes where you left off. */
let lastSave = 0;
function saveState(force = true) {
  const t = curTrack();
  if (!t || (!force && now() - lastSave < 8000)) return;
  lastSave = now();
  const c = P.ctx;
  LS.set(K.playback, {
    v: 2, cur: t.rel, t: P.pending ? P.pending.t : (audio.currentTime || 0), dur: audio.duration || P.dur || 0,
    ctx: c ? { type: c.type, ref: c.ref, name: c.name, recent: c.recent, radio: c.radio || null, rels: c.ids.length <= 3000 ? c.ids.map(id => L.tracks[id].rel) : null } : null,
    order: c && P.shuffle && c.ids.length <= 3000 ? P.order : null, pos: P.pos, fromQueue: P.fromQueue,
    queue: P.queue.slice(0, 300).map(id => L.tracks[id].rel),
    // what's needed to play songs of sources again: the one playing, the queue's and the list's around it
    items: uniq([P.cur, ...P.queue.slice(0, 50), ...(c ? P.order.slice(Math.max(0, P.pos - 20), P.pos + 80).map(i => c.ids[i]) : []), SongRadio.is(c) && L.byRel.has(c.ref) ? L.byRel.get(c.ref).id : null])
      .map(id => id != null && L.tracks[id]).filter(x => x && x.ext && x.ext !== Src.LENT && x.item).map(x => x.item),      // a party's own songs come with the party
  });
}
function restoreState() {
  const st = LS.get(K.playback, null);
  if (!st || !st.cur) return;
  for (const x of st.items || []) if (x && x.src && x.path && !L.byRel.has(x.path)) { const own = Src.track(x); if (own.rel !== x.path) L.byRel.set(x.path, own); }
  const t = L.byRel.get(st.cur);
  if (!t) return;
  if (st.ctx) {
    let ids = null;
    if (st.ctx.rels) ids = st.ctx.rels.map(r => L.byRel.get(r)).filter(Boolean).map(x => x.id);
    else if (st.ctx.type === 'library') ids = L.tracks.filter(x => !x.radio && !x.pod && !x.book).map(x => x.id);
    if (ids && ids.length) {
      P.ctx = makeCtx(st.ctx.type, st.ctx.ref, st.ctx.name, ids, st.ctx.recent);
      if (st.ctx.radio && st.ctx.radio.seed) P.ctx.radio = st.ctx.radio;
      const ok = Array.isArray(st.order) && st.order.length === ids.length;
      P.order = ok ? st.order : ids.map((_, i) => i);
      // Where it was in the list: a song can be in it more than once (a song radio that came round again).
      const had = st.ctx.rels && !st.order ? st.ctx.rels.map(r => L.byRel.get(r)) : [];
      const at = had[st.pos] === t ? had.slice(0, st.pos).filter(Boolean).length : ids.indexOf(t.id);
      P.pos = ok ? clamp(st.pos | 0, 0, ids.length - 1) : Math.max(0, at);
      if (P.ctx.ids[P.order[P.pos]] !== t.id && at >= 0 && !st.fromQueue) P.pos = Math.max(0, P.order.indexOf(at));
      P.fromQueue = !!st.fromQueue;
    }
  }
  P.queue = (st.queue || []).map(r => L.byRel.get(r)).filter(Boolean).map(x => x.id);
  P.cur = t.id; P.pending = { id: t.id, t: st.t || 0 }; P.dur = st.dur || 0;
  trackChanged();
  UI.progress(true);
}
// Stage a song (paused) with its album as context — used for share links and Connect hand-offs.
function stageTrack(t, at = 0, autoplay = false) {
  const al = albumOf(t);
  P.ctx = makeCtx('album', al.key, al.title, al.trackIds.slice(), 'album:' + al.key);
  const o = buildOrder(al.trackIds.length, al.trackIds.indexOf(t.id), false, al.trackIds);
  P.order = o.order; P.pos = o.pos; P.fromQueue = false;
  if (autoplay) { load(t.id, true, at); return; }
  P.cur = t.id; P.pending = { id: t.id, t: at }; P.dur = 0;
  trackChanged(); UI.progress(true);
}

/* UI state shared by both views: which row is playing, play/pause icons, like buttons, modes. */
function trackChanged() {
  const t = curTrack();
  $$('.trk.playing').forEach(r => r.classList.remove('playing'));
  if (t) {
    $$(`.trk[data-t="${t.id}"]`).forEach(r => r.classList.add('playing'));
    document.title = `${t.title} • ${t.artist}`;
    refreshLike(t.id);
    Ratings.paint();
    const c = P.ctx;
    $$('[data-ck]').forEach(n => n.classList.toggle('ctx-playing', !!(c && n.dataset.ck === c.recent)));
    updateMediaSession(t);
    if (!t.radio && !Book.is(t)) loadLyricsSoon(t); else { clearTimeout(LY.timer); LY.rel = t.rel; LY.lines = []; LY.idx = -1; LY.synced = false; LY.state = 'none'; UI.lyrics(); }
    const [n1, n2] = P.queue.slice(0, 2).concat(upcoming(2).map(u => u.id)).slice(0, 2).map(id => L.tracks[id]);
    if (n1 && n1.ext) Src.preload(n1.item);                  // the next song up, from a source: all of it ready to play
    if (n2 && n2.ext) Src.warm([n2.item]);                   // and the one after that, ready to start
    if (n1 && !n1.ext) setTimeout(() => { if (curTrack() === t) WV.prefetch(n1); }, 15000);   // its waveform, ready when it starts
    if (SongRadio.is(c) && P.order.length - P.pos <= 6) SongRadio.topUp();
    else if (Autoplay.canContinue(t, c) && !P.queue.length && !upcoming(1).length) Autoplay.prefetch();
  } else document.title = SITE.site_title || 'Axdio';
  updatePlayButtons(); updateModes();
  WV.show(t);
  Radio.changed(t);
  Pod.remember(t);
  Book.changed(t);
  UI.track(t);
  sayNowPlaying(t);
}
// With Now Playing open, a screen reader says the new song when it changes (once, politely, not on every page).
let saidRel = null;
function sayNowPlaying(t) {
  const box = byId('np-say');
  if (!box || !t || t.rel === saidRel) return;
  saidRel = t.rel;
  if (document.querySelector('#fs.open, #player.open')) box.textContent = `Now playing: ${t.title}${t.artist ? ', by ' + t.artist : ''}`;
}
// Liked: in Liked Songs, or (a source's song not in the library yet) liked to go in there once it is.
const isLiked = t => !!t && (U.likedSet.has(t.rel) || Src.liked(t));
function refreshLike(id) {
  const t = L.tracks[id]; if (!t) return;
  const on = isLiked(t);
  const label = on ? 'Remove from Liked Songs' : 'Add to Liked Songs';
  const set = b => { b.classList.toggle('liked', on); setUse(b, on ? 'heart-f' : 'heart'); b.setAttribute('aria-label', label); if (b.dataset.tip != null) b.dataset.tip = label; };
  $$(`[data-act="like"][data-t="${id}"]`).forEach(set);
  if (P.cur === id) $$('[data-act="like-cur"]').forEach(set);
  UI.like(id, on);
}
function updatePlayButtons() {
  const playing = isPlaying();
  document.body.classList.toggle('is-playing', playing);
  $$('[data-pp]').forEach(svg => setUse(svg, playing ? 'pause' : 'play'));
  $$('[data-pc]').forEach(b => { const on = ctxPlaying(CTX.get(b.dataset.pc)) && playing; setUse(b, on ? 'pause' : 'play'); b.setAttribute('aria-label', on ? 'Pause' : 'Play'); });
  $$('[data-act="toggle"]').forEach(b => b.setAttribute('aria-label', playing ? 'Pause' : 'Play'));
  UI.playState(playing);
}
function updateModes() {
  const shuf = Remote.on ? !!Remote.st.shuffle : P.shuffle, rep = Remote.on ? Remote.st.repeat | 0 : P.repeat;
  $$('[data-shuf]').forEach(b => { b.classList.toggle('on', shuf); b.setAttribute('aria-pressed', shuf); });
  const repLabel = ['Repeat', 'Repeat: on (all songs)', 'Repeat: on (this song)'][rep] || 'Repeat';
  $$('[data-rep]').forEach(b => { b.classList.toggle('on', rep > 0); b.classList.toggle('rep-2', rep === 2); b.setAttribute('aria-label', repLabel); });
  UI.modes();
}
let progRaf = 0;
function progLoop() { UI.progress(false); syncLyrics(); progRaf = !audio.paused && !document.hidden ? requestAnimationFrame(progLoop) : 0; }
// Screen readers hear the seek bars as "1:23 of 3:45" and volume as a percentage, not a number out of 1000.
function rangeTexts() {
  for (const k of ['pb', 'fs', 'fp', 'ly']) {
    const r = byId(k + '-range'), c = byId(k + '-cur'), d = byId(k + '-dur');
    if (r && c && d) { const v = `${c.textContent} of ${d.textContent}`; if (r.getAttribute('aria-valuetext') !== v) r.setAttribute('aria-valuetext', v); }
  }
  for (const id of ['vol', 'fs-vol', 'fp-rvol-r']) { const r = byId(id); if (r) { const v = `${Math.round(+r.value)}%`; if (r.getAttribute('aria-valuetext') !== v) r.setAttribute('aria-valuetext', v); } }
}
setInterval(() => { if (!document.hidden) rangeTexts(); }, 1000);
document.addEventListener('input', e => { if (e.target.type === 'range') setTimeout(rangeTexts, 0); }, true);
function syncPlayState() {
  updatePlayButtons();
  if (!audio.paused) { if (!progRaf) progLoop(); P.everPlayed = true; }
  syncMediaSession();
}

/* ======================================================================
   8. Lyrics, media session, Connect & boot
   ====================================================================== */
const LY = { rel: null, lines: [], synced: false, idx: -1, state: 'idle', timer: 0 };
function loadLyricsSoon(t) {
  clearTimeout(LY.timer);
  if (LY.rel === t.rel) return;
  LY.rel = t.rel; LY.lines = []; LY.idx = -1; LY.synced = false; LY.state = 'loading';
  UI.lyrics();
  LY.timer = setTimeout(() => loadLyrics(t), 350);
}
async function loadLyrics(t) {
  if (!feat('lyrics')) { LY.state = 'none'; UI.lyrics(); return; }
  try {
    const q = new URLSearchParams({ artist: artistOf(t).name, title: t.title, album: albumOf(t).name, path: t.rel });
    const d = await (await fetch('/api/lyrics?' + q)).json();
    if (LY.rel !== t.rel) return;
    if (d.synced) {
      const tag = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, lines = [];
      String(d.synced).split(/\r?\n/).forEach(l => {
        const text = l.replace(tag, '').trim();
        for (const m of l.matchAll(tag)) lines.push({ t: +m[1] * 60 + +m[2] + (m[3] ? +m[3].padEnd(3, '0').slice(0, 3) / 1000 : 0), text: text || '♪' });
      });
      lines.sort((a, b) => a.t - b.t);
      LY.lines = lines; LY.synced = lines.length > 0; LY.state = lines.length ? 'ok' : 'none';
    } else if (d.plain) { LY.lines = String(d.plain).split(/\r?\n/).map(text => ({ t: 0, text })); LY.synced = false; LY.state = 'ok'; }
    else LY.state = 'none';
  } catch (e) { if (LY.rel === t.rel) LY.state = navigator.onLine ? 'error' : 'offline'; }
  if (LY.rel === t.rel) { LY.idx = -1; UI.lyrics(); syncLyrics(true); }
}
const lyMsg = () => ({ loading: 'Loading lyrics…', none: "Lyrics aren't available for this song.", error: "Couldn't load lyrics.", offline: 'Lyrics need a connection.' }[LY.state] || '');
function syncLyrics(force) {
  if (!LY.synced || !LY.lines.length) return;
  const cur = (P.pending ? P.pending.t : audio.currentTime) + .25;
  let i = LY.idx;
  if (i < 0 || i >= LY.lines.length || LY.lines[i].t > cur || (LY.lines[i + 1] && LY.lines[i + 1].t <= cur)) {
    i = -1;
    let lo = 0, hi = LY.lines.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (LY.lines[m].t <= cur) { i = m; lo = m + 1; } else hi = m - 1; }
  }
  if (i === LY.idx && !force) return;
  LY.idx = i;
  UI.lyricLine(i, !!force);
}

/* Media Session: notification shade, lock screen, headphones, car controls */
function updateMediaSession(t) {
  if (!('mediaSession' in navigator) || !t) return;
  try {
    const al = albumOf(t);
    // Android can't draw the SVG placeholder the server returns for missing art, so fall back to the PNG app icon.
    // Each size its own copy of the cover (the lock screen and notifications pick the one they need), the full art last.
    const rel = t.hc ? t.rel : al.hc ? al.cover : '';
    const abs = u => (/^https?:/.test(u) ? u : location.origin + u);
    const artwork = rel
      ? [[96, 96], [192, 192], [384, 384], [512, 0]].map(([s, px]) => ({ src: abs(coverUrl(rel, px || undefined)), sizes: `${s}x${s}`, type: 'image/jpeg' }))
      : [{ src: location.origin + '/api/app-icon', sizes: '512x512', type: 'image/png' }];
    const m = t.radio ? Radio.meta(t) : { title: t.title, artist: t.artist, album: al.title };
    navigator.mediaSession.metadata = new MediaMetadata({ ...m, artwork });
  } catch (e) { /* unsupported */ }
}
function setPositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!isFinite(d) || d <= 0) return;
  try { navigator.mediaSession.setPositionState({ duration: d, playbackRate: audio.playbackRate || 1, position: clamp(audio.currentTime, 0, d) }); } catch (e) { /* ignore */ }
}
function bindMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (e) { /* unsupported action */ } };
  const partyToggle = fn => () => { if (PartyHook.h && PartyHook.h.toggle()) return; fn(); };
  set('play', partyToggle(play)); set('pause', partyToggle(pause)); set('stop', partyToggle(pause));
  set('previoustrack', prev); set('nexttrack', () => next());
  const t = curTrack(), book = Book.is(t), live = !!(t && t.radio);
  set('seekto', live ? null : d => { if (d.fastSeek && D.a.fastSeek) D.a.fastSeek(d.seekTime); else seek(d.seekTime); setPositionState(); });
  // An iPhone's lock screen shows either previous/next or skip buttons, and skip handlers take the place of
  // previous/next. Music keeps previous/next there; audiobooks get the book player's 15 s back and 30 s ahead.
  const skips = !live && (!IOS || book);
  set('seekbackward', skips ? d => { seek(Math.max(0, curTime() - (d.seekOffset || (book ? 15 : 10)))); setPositionState(); } : null);
  set('seekforward', skips ? d => { seek(curTime() + (d.seekOffset || (book ? 30 : 10))); setPositionState(); } : null);
}
// Re-assert everything whenever playback (re)starts: the OS notification is built from this state,
// and some Android builds rebuild the session when a new media source starts.
function syncMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = curTrack();
  if (t) updateMediaSession(t);
  try { navigator.mediaSession.playbackState = isPlaying() ? 'playing' : 'paused'; } catch (e) { /* ignore */ }
  bindMediaSession();
  setPositionState();
}

/* Audio element events: only the active deck drives the UI. */
D.els.forEach((el, i) => {
  const active = () => D.els[D.i] === el;
  el.addEventListener('play', () => { if (!active()) return; updatePlayButtons(); if (!progRaf) progLoop(); syncMediaSession(); nowPlaying('STREAMING'); });
  el.addEventListener('pause', () => { if (!active()) return; updatePlayButtons(); saveState(); Book.note(curTrack(), el.currentTime, el.duration, true); syncMediaSession(); nowPlaying('PAUSED'); });
  el.addEventListener('seeked', () => { if (active() && !el.paused) { npLast = 0; nowPlaying('STREAMING'); } });
  el.addEventListener('playing', () => { if (!active()) return; document.body.classList.remove('buffering'); P.errors = 0; P.everPlayed = true; syncMediaSession(); });
  el.addEventListener('waiting', () => { if (active()) document.body.classList.add('buffering'); });
  el.addEventListener('canplay', () => { if (active()) document.body.classList.remove('buffering'); });
  el.addEventListener('loadedmetadata', () => {
    if (!active()) return;
    P.dur = el.duration;
    if (P.seekTo) { el.currentTime = Math.min(P.seekTo, el.duration - 1); P.seekTo = 0; }
    else if (el.currentTime < .2) { const s0 = SM.startAt((curTrack() || {}).rel); if (s0) el.currentTime = s0; }
    UI.progress(true); setPositionState();
  });
  el.addEventListener('seeked', () => { if (active()) { setPositionState(); Book.seeked(); } });
  el.addEventListener('timeupdate', () => {
    if (!active()) return;
    const t = el.currentTime, d = t - P.lastT;
    if (d > 0 && d < 2) P.listened += d;
    P.lastT = t;
    const cur = curTrack();
    if (cur && !P.counted && P.listened >= Math.min(30, (el.duration || 60) * .5)) { P.counted = true; recordPlay(cur); }
    // Scrobbling services count a listen after half the song or 4 minutes (songs over 30 s only).
    if (cur && !cur.radio && !cur.pod && !cur.book && !P.scrobbled && U.token && el.duration > 30 && P.listened >= Math.min(240, el.duration * .5)) {
      P.scrobbled = true;
      if (feat('scrobbling')) api('/api/user/scrobble', { rel_path: cur.rel, started_at: P.startedAt }).catch(() => {});
    }
    if (document.hidden) syncLyrics();
    saveState(false);
    if (Book.is(cur)) Book.tick(cur, el);
    // Where the song's sound really ends (Smart transitions), or the end of the file.
    const dur = el.duration || 0, end = cur ? SM.endAt(cur.rel, dur) : dur, left = end - t;
    if (cur && left < 40) { const n = peekNext(); SM.want([cur.rel, n != null && L.tracks[n] ? L.tracks[n].rel : '']); }
    // Silence at the end is skipped: move on right where the sound stops.
    if (end < dur - .3 && !D.xf && !el.paused && left < 1.2 && !SM.cut) {
      SM.cut = setTimeout(() => {
        SM.cut = 0;
        if (active() && curTrack() === cur && !el.paused && !D.xf && el.currentTime >= end - .15) finishTrack(el);
      }, Math.max(0, left * 1000 / (el.playbackRate || 1) - 40));
    }
    // Buffer the next song on the spare deck near the end, then crossfade into it.
    if (D.b && isFinite(left) && left > 0) {
      if (D.ready && D.ready.id !== peekNext() && !D.xf) dropPrepared();
      const xf = S.crossfade > 0 && cur ? SM.fadeLen(cur.rel, end) : 0;
      if ((S.gapless || S.crossfade > 0) && left < Math.max(20, xf + 12)) prepareNext();
      if (xf > 0 && !PartyHook.h && !D.xf && D.ready && D.ready.id === peekNext() && left <= xf && left > .4 && !cur.book && !(L.tracks[D.ready.id] || {}).book
        && end > xf * 3 && !SL.eot && !el.paused && !SM.flows(cur, D.ready.id)) startCrossfade(xf);
    }
  });
  el.addEventListener('ended', () => { if (active()) finishTrack(el); });
  el.addEventListener('error', () => {
    if (!active()) { if (D.ready && D.ready.deck === i) D.ready = null; return; }
    if (!el.getAttribute('src')) return;
    document.body.classList.remove('buffering');
    const t = curTrack();
    if (t && t.radio) { Radio.lost(t, true); return; }
    if (PartyHook.h) {                                    // the party goes on: try again, less and less often
      if (++P.errors === 2) UI.toast(`Couldn't play ${t ? `"${t.title}"` : 'this song'} — trying again`);
      setTimeout(() => next(true, true), Math.min(500 * 2 ** P.errors, 10000));
      return;
    }
    if (++P.errors >= 4) { UI.toast('Playback stopped — several songs failed to load'); return; }
    UI.toast(`Couldn't play ${t ? `"${t.title}"` : 'this song'} — skipping`);
    setTimeout(() => next(true, true), 900);
  });
});
// A song is over: at the end of the file, or where its sound stops (Smart transitions).
function finishTrack(el) {
  nowPlaying('IDLE');
  { const t = curTrack(); if (t && t.radio) { Radio.lost(t, false); return; } }
  { const t = curTrack(); if (Book.is(t)) Book.note(t, el.duration, el.duration, true); }
  if (SL.eot) { SL.eot = false; SL.eoc = false; updateSleepUi(); UI.toast('Sleep timer ended — sweet dreams'); el.pause(); el.currentTime = 0; return; }
  if (PartyHook.h) { PartyHook.h.ended(); return; }
  next(true);
}
// Admin dashboard "now playing" feed
let npLast = 0;
function nowPlaying(status) {
  const t = curTrack(); if (!t) return;
  if (status === 'STREAMING' && now() - npLast < 4000) return;
  npLast = now();
  const body = t.radio ? { title: 'Radio: ' + t.title, src: Radio.src(t), status }
    : t.pod ? { title: 'Podcast: ' + t.title, src: Pod.src(t), status, pos: audio.currentTime || 0 }
    : { title: t.rel.split('/').pop(), src: streamUrl(t.rel), status, pos: audio.currentTime || 0, duration: audio.duration || P.dur || 0,
        ...(t.ext ? { track: { title: t.title, artist: t.artist, album: (albumOf(t) || {}).title || '', ...(t.item ? { item: t.item } : {}) } } : {}) };
  fetch('/api/player/now_playing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
}
setInterval(() => { if (!audio.paused) nowPlaying('STREAMING'); }, 15000);

/* Connect: your phones and computers see each other. Each player reports what it's playing (a heartbeat, sent at
   once when something changes) and hears about the others through a long poll (/api/devices/wait). While another of
   your devices plays, this one shows that as its own player ("Playing on …") and its controls act there: play and
   pause, skip, seek, volume, shuffle and repeat, and anything you pick to play. "This device" in the device menu brings
   the music here. An account plays on one device at a time: starting one pauses the other (the server sees to it). */
const CONNECT_CAN = ['play', 'pause', 'toggle', 'next', 'prev', 'seek', 'volume', 'mute', 'shuffle', 'repeat', 'play_rels', 'transfer_playback'];
// Each tab is a device of its own (two tabs on one id would keep contradicting each other).
const TAB_ID = (() => { try { let s = sessionStorage.getItem('axdio_tab'); if (!s) { s = Math.random().toString(36).slice(2, 6); sessionStorage.setItem('axdio_tab', s); } return s; } catch (e) { return ''; } })();
const Connect = {
  id: '',
  name: '',
  platform: 'mobile',
  devs: [], active: '', rev: -1, skew: 0, loopN: 0, timer: 0, beating: false, again: false,
  get kind() { return DESKTOP && DESKTOP.app ? DESKTOP.app : this.platform; },
  defaultName() {
    if (DESKTOP && DESKTOP.app === 'windows') return 'Windows app';
    const ua = navigator.userAgent;
    const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser';
    if (this.platform === 'desktop') {
      const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Desktop';
      return `${os} desktop (${br})`;
    }
    const dev = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : 'Phone';
    return `${dev} (${br})`;
  },
  init(platform) {
    this.platform = platform || this.platform;
    let base = LS.raw(K.device);
    if (!base) { base = 'dev_' + Math.random().toString(36).slice(2, 11); LS.setRaw(K.device, base); }
    this.id = base + (TAB_ID ? '.' + TAB_ID : '');
    DEVICE_ID = this.id;
    this.name = S.deviceName || this.defaultName();
    if (!feat('connect')) return;
    this.beat();
    this.loop();
    setInterval(() => { if (!document.hidden || !audio.paused) this.beat(); }, 5000);
    D.els.forEach(el => ['play', 'pause', 'seeked', 'durationchange'].forEach(ev => el.addEventListener(ev, () => { if (el === D.a) this.soon(); })));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.soon(); });
  },
  rename(n) { S.deviceName = n; this.name = n || this.defaultName(); saveS(); this.beat(); },
  // Tell the others soon (changes come in bursts: a new song is a pause, a load and a play).
  soon() { if (!this.id || !feat('connect')) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.beat(), 120); },
  state() {
    const t = Remote.on ? null : curTrack();
    const st = { playing: !!t && !D.a.paused && !P.pending, rel_path: t ? t.rel : '', currentTime: t ? (P.pending ? P.pending.t : D.a.currentTime || 0) : 0,
                 duration: t ? ((P.pending ? P.dur : D.a.duration) || P.dur || 0) : 0, volume: S.volume, muted: !!S.muted, shuffle: P.shuffle, repeat: P.repeat,
                 remote: Remote.on, can: CONNECT_CAN };
    if (!isFinite(st.duration)) st.duration = 0;
    if (t) st.track = { title: t.title, artist: t.artist, album: (albumOf(t) || {}).title || '', ...(t.ext && t.item ? { item: t.item } : {}) };
    return st;
  },
  async beat() {
    if (!this.id || !feat('connect')) return;
    if (this.beating) { this.again = true; return; }
    this.beating = true;
    try {
      const d = await api('/api/devices/heartbeat', { device_id: this.id, device_name: this.name, kind: this.kind, state: this.state() });
      if (d.sv != null && window.AX.Social) window.AX.Social.nudge(d.sv);
      this.take(d);
    } catch (e) { /* offline */ }
    this.beating = false;
    if (this.again) { this.again = false; this.beat(); }
  },
  // Waits for news of the account's devices (and commands for this one), again and again.
  async loop() {
    const my = ++this.loopN;
    let fails = 0;
    while (my === this.loopN) {
      try {
        const d = await api(`/api/devices/wait?device_id=${encodeURIComponent(this.id)}&rev=${this.rev}`);
        if (my !== this.loopN) return;
        fails = 0;
        this.take(d);
      } catch (e) {
        if (my !== this.loopN) return;
        if (e.status === 403 || e.status === 404) return;                  // Connect is off on this server
        await new Promise(r => setTimeout(r, Math.min(15000, 1000 * 2 ** Math.min(4, fails++))));
      }
    }
  },
  // A view of the account's devices from the server, with any commands for this one.
  take(d) {
    if (!d) return;
    if (d.now) this.skew = d.now * 1000 - Date.now();
    for (const c of d.commands || (d.command ? [d.command] : [])) this.run(c);
    if (Array.isArray(d.devices)) {
      this.devs = d.devices; this.active = d.active || '';
      if (d.rev != null) this.rev = d.rev;
      Remote.consider();
    }
  },
  nameOf(id) { const d = this.devs.find(x => x.id === id); return d ? d.name : 'another device'; },
  // Another device asks this one to do something.
  run(c) {
    if (!c || !c.type) return;
    if (c.at && Date.now() + this.skew - c.at * 1000 > 60000) return;     // waited too long: not what anyone wants now
    const k = c.type;
    if (k === 'pause' && Remote.on) return;                                // not playing here anyway
    Remote.leave();
    if (k === 'transfer_playback') {
      const pb = c.playback || {};
      if (pb.item && pb.item.src && !L.byRel.has(pb.rel_path)) Src.track(pb.item);
      const tr = L.byRel.get(pb.rel_path);
      if (!tr) return;
      stageTrack(tr, pb.currentTime || 0, pb.playing !== false);
      UI.toast('Playback moved to this device');
    } else if (k === 'play_rels') {
      for (const [rel, it] of Object.entries(c.items || {})) if (it && it.src && !L.byRel.has(rel)) Src.track(it);
      const ids = (c.rels || []).map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
      if (!ids.length) { UI.toast("That isn't in the library here"); return; }
      const first = c.index >= 0 ? L.byRel.get(c.rels[c.index]) : null, x = c.ctx || {};
      playCtx(makeCtx(x.type || 'list', x.ref || 'connect', x.name || 'Connect', ids, x.recent || undefined), first ? ids.indexOf(first.id) : -1, { shuffle: !!c.shuffle });
    } else if (k === 'play') play();
    else if (k === 'pause') { if (!D.a.paused) { pause(); if (c.why === 'elsewhere') UI.toast(`Playing on ${this.nameOf(c.from)} now`); } }
    else if (k === 'toggle') { if (D.a.paused || P.pending) play(); else pause(); }
    else if (k === 'next') next();
    else if (k === 'prev') prev();
    else if (k === 'seek') seek(+c.pos || 0);
    else if (k === 'volume') setVolume(+c.volume);
    else if (k === 'mute') { if (!!S.muted !== !!c.on) toggleMute(); }
    else if (k === 'shuffle') setShuffle(!!c.on, true);
    else if (k === 'repeat') { P.repeat = clamp(c.mode | 0, 0, 2); S.repeat = P.repeat; saveS(); updateModes(); saveState(); }
    this.soon();
  },
  async list() {
    try { const d = await api('/api/devices/list?device_id=' + encodeURIComponent(this.id)); this.devs = d.devices || []; return this.devs; } catch (e) { return null; }
  },
  async transfer(id, name) {
    const rd = Remote.on ? Remote.dev : null;
    if (rd && rd.id === id) return true;
    const t = curTrack();
    if (!t) { UI.toast('Play something first'); return false; }
    const at = rd ? Remote.pos() : D.a.currentTime || (P.pending ? P.pending.t : 0);
    try {
      const d = await api('/api/devices/transfer', { target_device_id: id, playback: { playing: true, rel_path: t.rel, currentTime: at, ...(t.ext && t.item ? { item: t.item } : {}) } });
      if (!d.success) throw new Error(d.error || 'Device unreachable');
      if (rd) api('/api/devices/command', { target: rd.id, type: 'pause', from: this.id }).catch(() => {});
      else pause();
      UI.toast(`Playing on ${name}`);
      return true;
    } catch (e) { UI.toast(`Couldn't connect to ${name}`); return false; }
  },
  // Bring what another device is playing here.
  pull() {
    const d = Remote.dev, t = curTrack();
    if (!d) return;
    const at = Remote.pos();
    api('/api/devices/command', { target: d.id, type: 'pause', from: this.id }).catch(() => {});
    Remote.leave();
    if (t) stageTrack(t, at, true);
  },
};

// The other device this one shows and controls, while one of them plays.
const Remote = {
  on: false, dev: null, tick: 0, vol: null, volUntil: 0, volT: 0, volNext: null, hold: 0,
  get st() { return (this.dev && this.dev.state) || {}; },
  srvNow() { return (Date.now() + Connect.skew) / 1000; },
  playing() { return !!this.st.playing; },
  pos() {
    const s = this.st;
    let p = s.currentTime || 0;
    if (s.playing) p += Math.max(0, this.srvNow() - (s.at || 0));
    return s.duration ? Math.min(p, s.duration) : p;
  },
  volume() { return this.vol != null && Date.now() < this.volUntil ? this.vol : this.st.muted ? 0 : this.st.volume != null ? this.st.volume : 1; },
  muted() { return !!this.st.muted; },
  // Which device to show, if any: the one playing (the account's active one first). One shown stays while it's paused.
  consider() {
    const localPlaying = !D.a.paused && !P.pending;
    if (PartyHook.h || localPlaying || Date.now() < this.hold || !feat('connect')) { this.leave(); return; }
    const others = Connect.devs.filter(d => d.id !== Connect.id && d.state && !d.state.remote && d.state.rel_path);
    let d = others.find(x => x.id === Connect.active && x.state.playing) || others.find(x => x.state.playing);
    if (!d && this.on) {
      const cur = others.find(x => x.id === this.dev.id);
      if (cur && this.srvNow() - (cur.state.at || 0) < 15 * 60) d = cur;
    }
    if (d) this.show(d); else this.leave();
  },
  show(d) {
    const s = d.state;
    let t = L.byRel.get(s.rel_path);
    if (!t && s.track && s.track.item && s.track.item.src && s.track.item.path === s.rel_path) t = Src.track(s.track.item);
    if (!t) { this.leave(); return; }                                    // not in the library here (or not loaded yet)
    this.on = true; this.dev = d;
    const changed = P.cur !== t.id || !P.pending;
    P.cur = t.id; P.pending = { id: t.id, t: this.pos() }; P.dur = s.duration || (changed ? 0 : P.dur);
    if (changed) trackChanged(); else updatePlayButtons();
    UI.remote(d.name);
    updateModes(); UI.volume(); UI.progress(true); syncMediaSession();
    if (!this.tick) this.tick = setInterval(() => this.frame(), 500);
    this.mirror();
  },
  leave() {
    if (!this.on) return;
    this.on = false; this.dev = null; this.vol = null;
    clearInterval(this.tick); this.tick = 0;
    UI.remote(null);
    updatePlayButtons(); updateModes(); UI.volume(); UI.progress(true); syncMediaSession();
    this.mirror();
    Connect.soon();
  },
  frame() {
    if (!this.on) return;
    if (P.pending) P.pending.t = this.pos();
    UI.progress();
  },
  // For the Windows app: what plays, when it isn't this page's own <audio> (its preload reads this).
  mirror() {
    try {
      const r = document.documentElement;
      if (this.on) r.dataset.axRemote = JSON.stringify({ playing: this.playing(), pos: this.pos(), dur: this.st.duration || 0, at: Date.now(), name: this.dev.name });
      else delete r.dataset.axRemote;
      document.dispatchEvent(new Event('axdio:remote'));
    } catch (e) { /* not there */ }
  },
  // Ask the device shown to do something; shown here at once, and it says what it really did.
  async cmd(type, args = {}) {
    const d = this.dev; if (!d) return;
    const s = d.state, can = s.can || [];
    if (can.length && !can.includes(type)) { UI.toast(`${d.name} can't do that`); return; }
    if (type === 'play' || type === 'pause') { s.currentTime = this.pos(); s.at = this.srvNow(); s.playing = type === 'play'; }
    else if (type === 'seek') { s.currentTime = args.pos; s.at = this.srvNow(); }
    else if (type === 'mute') s.muted = !!args.on;
    else if (type === 'shuffle') s.shuffle = !!args.on;
    else if (type === 'repeat') s.repeat = args.mode;
    if (type !== 'volume') { updatePlayButtons(); updateModes(); this.frame(); UI.volume(); syncMediaSession(); this.mirror(); }
    try { Connect.take(await api('/api/devices/command', { target: d.id, type, from: Connect.id, ...args })); }
    catch (e) {
      UI.toast(e.status === 404 ? `${d.name} isn't there anymore` : `Couldn't reach ${d.name}`);
      if (e.status === 404) { Connect.devs = Connect.devs.filter(x => x.id !== d.id); this.leave(); }
    }
  },
  setVolume(v) {
    this.vol = clamp(v, 0, 1); this.volUntil = Date.now() + 4000;
    UI.volume();
    // At most a few a second while the slider moves, and the last one always.
    if (this.volT) { this.volNext = this.vol; return; }
    this.cmd('volume', { volume: this.vol });
    this.volT = setTimeout(() => { this.volT = 0; if (this.volNext != null) { const n = this.volNext; this.volNext = null; this.setVolume(n); } }, 200);
  },
  // Play a list there instead of here.
  playCtx(ctx, start, opts) {
    const d = this.dev; if (!d) return false;
    let ids = ctx.ids, index = start;
    if (ids.length > 500) { const from = Math.max(0, Math.min(ids.length - 500, (start < 0 ? 0 : start) - 100)); ids = ids.slice(from, from + 500); if (start >= 0) index = start - from; }
    const tracks = ids.map(id => L.tracks[id]).filter(Boolean);
    if (!tracks.length) return true;
    const items = {};
    for (const t of tracks) if (t.ext && t.item && Object.keys(items).length < 100) items[t.rel] = t.item;
    const shuffle = opts && opts.shuffle != null ? !!opts.shuffle : !!d.state.shuffle;
    this.cmd('play_rels', { rels: tracks.map(t => t.rel), index, items, shuffle, ctx: { type: ctx.type, ref: ctx.ref, name: ctx.name, recent: ctx.recent || '' } });
    if (ctx.recent) touchRecent(ctx.recent);
    const t = index >= 0 ? L.tracks[ids[index]] : null;
    if (t) { Object.assign(d.state, { rel_path: t.rel, currentTime: 0, duration: 0, playing: true, at: this.srvNow(), track: { title: t.title, artist: t.artist } }); this.show(d); }
    return true;
  },
};
// The volume the player shows: this device's, or the one it controls.
const volNow = () => Remote.on ? Remote.volume() : S.muted ? 0 : S.volume;
const mutedNow = () => Remote.on ? Remote.muted() || Remote.volume() === 0 : !!S.muted;

/* Share links: /track/<id>, /album/<id>, /artist/<id> open a page with link previews and a player.
   An id is the 64-bit FNV-1a hash of the item's key in base62, the same as server.py's share_id(),
   so a link is ready the moment someone taps Share. */
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
function shareId(kind, ref) {
  const M = BigInt('0xffffffffffffffff'), FNV = BigInt('0x100000001b3'), N = BigInt(62);
  let h = BigInt('0xcbf29ce484222325'), out = '';
  for (const b of new TextEncoder().encode(kind + '\0' + ref)) h = ((h ^ BigInt(b)) * FNV) & M;
  for (let i = 0; i < 11; i++) { out = B62[Number(h % N)] + out; h /= N; }
  return out;
}
// External music has links the same way; the server is told it was shared (the link's id is a hash: it couldn't tell).
const extShared = (o, kind) => { const it = o && o.ext && !Src.isLent(o.ext) && o.item; if (it && it.id) api(`/api/sources/${o.ext}/share`, { kind, id: it.id }).catch(() => {}); };
const trackLink = t => { extShared(t, 'song'); return '/track/' + shareId('t', t.rel); };
const albumLink = al => { extShared(al, 'album'); return '/album/' + shareId('a', al.key); };
const artistLink = ar => { extShared(ar, 'artist'); return '/artist/' + shareId('r', ar.key); };

async function share(title, text, path) {
  if (!feat('sharing')) { UI.toast('Sharing is turned off on this server'); return; }
  const url = (SITE.public_url || location.origin) + path;
  try {
    if (navigator.share && Connect.platform === 'mobile') { await navigator.share({ title, text, url }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); UI.toast('Link copied to clipboard'); }
  catch (e) { UI.toast("Couldn't copy the link"); }
}

/* Online / offline */
function setOnline() {
  const off = !navigator.onLine;
  document.body.classList.toggle('is-offline', off);
  $$('.trk[data-t]').forEach(r => { const t = L.tracks[+r.dataset.t]; if (t) r.classList.toggle('off', off && !Off.set.has(t.rel)); });
  UI.online(off);
}
window.addEventListener('online', setOnline);
window.addEventListener('offline', () => { setOnline(); UI.toast("You're offline — downloads still play"); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveState();
  else { if (!audio.paused && !progRaf) progLoop(); UI.progress(true); }
});
window.addEventListener('pagehide', () => saveState());

/* Shared view helpers: the item model behind cards, rows and tiles in both UIs */
function avatarHtml(cls = '') {
  const label = (U.name || U.username || '').trim();
  const init = esc(label.charAt(0).toUpperCase() || '?');
  const safe = /^(https?:|data:image\/|\/)/i.test(U.avatar || '');
  const showInit = !!(U.token || Profiles.activeId || label);
  const bg = (Profiles.activeId && U.profileColor) ? ` style="background:${esc(U.profileColor)};color:#fff"` : '';
  return `<span class="avatar ${cls}"${bg} data-i="${showInit ? init : ''}">${U.avatar && safe ? img(U.avatar) : showInit ? init : ic('person', 'md')}</span>`;
}
function itAlbum(al) { return { ext: al.ext, k: 'album', id: al.id, title: al.title, sub: `${al.type} • ${albumArtist(al)}`, cover: img(coverUrl(al.cover, 384)), ck: 'album:' + al.key, ts: al.mtime, ids: al.trackIds }; }
function itArtist(ar) { return { ext: ar.ext, k: 'artist', id: ar.id, title: ar.name, sub: 'Artist', cover: img(coverUrl(ar.cover, 384)), circle: true, ck: 'artist:' + ar.key, ts: ar.mtime }; }
function itPlaylist(name) {
  const rels = U.playlists[name] || [];
  return { k: 'playlist', id: name, title: name, sub: `Playlist • ${U.name || 'You'} • ${count(rels.length, 'song')}`, cover: plCover(rels, 'playlist:' + name), ck: 'playlist:' + name, ts: 0 };
}
function itCollab(p) {
  const rels = p.tracks.map(t => t.r), others = [p.owner, ...p.collaborators].filter(n => n !== U.username).length;
  return { k: 'cpl', id: p.id, title: p.name, sub: `Playlist • ${others ? `You + ${count(others, 'other')}` : 'Collaborative'} • ${count(rels.length, 'song')}`,
    cover: plCover(rels), ck: 'cpl:' + p.id, ts: 0, collab: true };
}
function itPlFolder(f) {
  const n = PlFolders.members(f).length;
  return { k: 'plf', id: f.id, title: f.name, sub: `Folder • ${count(n, 'playlist')}`, cover: `<div class="cover-glyph">${ic('folder')}</div>`, ck: 'plf:' + f.id, ts: f.created || 0, folder: true };
}
function itSmart(p) {
  return { k: 'spl', id: p.id, title: p.name, sub: `Smart playlist • ${count(p.rels.length, 'song')}`, cover: Smart.cover(p), ck: 'spl:' + p.id, ts: (p.created || 0), smart: true };
}
// Search results list playlists as { k, name } / { k, id }.
function itSearchPl(x) {
  if (x.k === 'playlist') return itPlaylist(x.name);
  if (x.k === 'cpl') { const p = Collab.get(x.id); return p ? itCollab(p) : null; }
  if (x.k === 'spl') { const p = Smart.get(x.id); return p ? itSmart(p) : null; }
  const m = getMix(x.id); return m ? itMix(m) : null;
}
function itLiked() { return { k: 'liked', id: '', title: 'Liked Songs', sub: `Playlist • ${count(likedCount(), 'song')}`, cover: `<div class="cover-glyph liked-art">${ic('heart-f')}</div>`, ck: 'liked', pinned: true }; }
function itDownloads() { return { k: 'downloads', id: '', title: 'Downloads', sub: `${count(Off.set.size, 'song')} on this device`, cover: `<div class="cover-glyph dl-art">${ic('dl-f')}</div>`, ck: 'downloads', pinned: true }; }
function itRadio() { return { k: 'radio', id: '', title: 'Radio', sub: count(Radio.list.length, 'station'), cover: `<div class="cover-glyph radio-art">${ic('radio')}</div>`, ck: 'radio', pinned: true }; }
function itStation(st) { return { k: 'station', id: st.id, title: st.name, sub: st.genre || (st.shared ? 'Radio station' : 'Your station'), cover: img(Radio.art(st.id)), ck: 'radio:' + st.id }; }
function itPodcasts() { return { k: 'podcasts', id: '', title: 'Podcasts', sub: count(Pod.list.length, 'podcast'), cover: `<div class="cover-glyph pod-art">${ic('podcast')}</div>`, ck: 'podcasts', pinned: true }; }
function itPodcast(p) { return { k: 'pod', id: p.id, title: p.title, sub: p.author || 'Podcast', cover: p.image ? img(p.image) : `<div class="cover-glyph pod-art">${ic('podcast')}</div>`, ck: 'pod:' + p.id }; }
function itBooks() { const n = Book.albums().length; return { k: 'books', id: '', title: 'Audiobooks', sub: count(n, 'book'), cover: `<div class="cover-glyph books-art">${ic('book')}</div>`, ck: 'books', pinned: true }; }
// A book's card: who wrote it and how far the listener is ("2 hr 5 min left"), with a progress bar once started.
function itBook(al) { const st = Book.state(al); return { ...itAlbum(al), sub: `${albumArtist(al)} • ${Book.line(al)}`, pct: st.started && !st.done ? st.pct : null }; }
function itMix(m) { return { k: 'mix', id: m.id, title: m.name, sub: m.desc, cover: mixCover(m), ck: 'mix:' + m.id }; }
function itFromKey(k) {
  const i = k.indexOf(':'), kind = i < 0 ? k : k.slice(0, i), ref = i < 0 ? '' : k.slice(i + 1);
  if (kind === 'album') { const al = L.albumByKey.get(ref); return al ? itAlbum(al) : null; }
  if (kind === 'artist') { const ar = L.artistByKey.get(ref); return ar && ar.trackIds.length ? itArtist(ar) : null; }
  if (kind === 'playlist') return U.playlists[ref] ? itPlaylist(ref) : null;
  if (kind === 'cpl') { const p = Collab.get(ref); return p ? itCollab(p) : null; }
  if (kind === 'spl') { const p = Smart.get(ref); return p ? itSmart(p) : null; }
  if (kind === 'plf') { const f = PlFolders.get(ref); return f ? itPlFolder(f) : null; }
  if (kind === 'mix') { const m = getMix(ref); return m ? itMix(m) : null; }
  if (kind === 'liked') return likedCount() ? itLiked() : null;
  if (kind === 'downloads') return Off.set.size ? itDownloads() : null;
  if (kind === 'books') return Book.albums().length ? itBooks() : null;
  if (kind === 'podcasts') return Pod.on() && Pod.list.length ? itPodcasts() : null;
  if (kind === 'pod') { if (!Pod.on()) return null; const p = Pod.get(ref) || Pod.feeds.get(ref); return p ? itPodcast(p) : null; }
  if (kind === 'genre') { const g = Browse.genre(ref); return g ? itGenre(g) : null; }
  if (kind === 'decade') { const d = Browse.decade(ref); return d ? itDecade(d) : null; }
  if (kind === 'folder') { const n = Browse.foldersOn() && Browse.folder(ref); return n && n.total ? itFolder(n) : null; }
  if (kind === 'radio') { if (!Radio.on()) return null; if (!ref) return Radio.list.length ? itRadio() : null; const st = Radio.get(ref); return st ? itStation(st) : null; }
  return null;
}
function searchItem(s) {
  if (!s || typeof s !== 'object' || !s.k) return null;
  if (s.k === 'track') { const t = L.byRel.get(s.key); return t ? { k: 'track', id: t.id, title: t.title, sub: 'Song • ' + t.artist, cover: img(coverUrl(t.rel, 384)) } : null; }
  return itFromKey(s.k + ':' + s.key);
}
// Track ids behind any item, for "play", "add to queue" and drag-and-drop.
function itemIds(k, id) {
  if (k === 'album') { const al = L.albums[+id]; return al ? al.trackIds.slice() : []; }
  if (k === 'artist') { const ar = L.artists[+id]; return ar ? uniq(popular(ar, 10).concat(ar.albumIds.flatMap(a => L.albums[a].trackIds))) : []; }
  if (k === 'playlist') return (U.playlists[id] || []).map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
  if (k === 'cpl') return Collab.ids(id);
  if (k === 'spl') return Smart.ids(id);
  if (k === 'plf') return PlFolders.ids(id);
  if (k === 'mix') { const m = getMix(id); return m ? m.ids.filter(x => L.tracks[x]) : []; }
  if (k === 'liked') return likedAll().filter(t => !t.ext).map(t => t.id);
  if (k === 'downloads') return [...Off.set].map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
  if (k === 'track') return L.tracks[+id] ? [+id] : [];
  if (k === 'radio') return Radio.ids();
  if (k === 'genre') { const g = Browse.genre(id); return g ? g.ids.slice() : []; }
  if (k === 'decade') { const d = Browse.decade(id); return d ? d.ids.slice() : []; }
  if (k === 'folder') return Browse.foldersOn() ? Browse.folderIds(id) : [];
  if (k === 'books') { const al = Book.inProgress()[0]; return al ? al.trackIds.slice() : []; }   // the book they're in
  if (k === 'station') { const t = Radio.track(id); return t ? [t.id] : []; }
  if (k === 'pod') { const al = L.albumByKey.get('@pod-album:' + id); return al ? al.trackIds.slice() : []; }
  return [];
}
// A playable context for an item (so "play" on a card behaves like opening it and pressing play).
function itemCtx(k, id) {
  const ids = itemIds(k, id); if (!ids.length) return null;
  if (k === 'album') { const al = L.albums[+id]; return makeCtx('album', al.key, al.title, ids, 'album:' + al.key); }
  if (k === 'artist') { const ar = L.artists[+id]; return makeCtx('artist', ar.key, ar.name, ids, 'artist:' + ar.key); }
  if (k === 'playlist') return makeCtx('playlist', id, id, ids, 'playlist:' + id);
  if (k === 'cpl') { const p = Collab.get(id); return makeCtx('playlist', 'cpl:' + id, p ? p.name : 'Playlist', ids, 'cpl:' + id); }
  if (k === 'plf') { const f = PlFolders.get(id); return makeCtx('list', 'plf:' + id, f ? f.name : 'Folder', ids, 'plf:' + id); }
  if (k === 'spl') { const p = Smart.get(id); return makeCtx('playlist', 'spl:' + id, p ? p.name : 'Smart playlist', ids, 'spl:' + id); }
  if (k === 'mix') { const m = getMix(id); return makeCtx('mix', m.id, m.name, ids, 'mix:' + m.id); }
  if (k === 'liked') return makeCtx('liked', '', 'Liked Songs', ids, 'liked');
  if (k === 'downloads') return makeCtx('list', 'downloads', 'Downloads', ids, 'downloads');
  if (k === 'radio' || k === 'station') return Radio.ctx(k === 'station' ? id : '');
  if (k === 'genre') { const g = Browse.genre(id); return makeCtx('list', 'genre:' + g.key, g.name, ids, 'genre:' + g.key); }
  if (k === 'decade') return makeCtx('list', 'decade:' + id, id + 's', ids, 'decade:' + id);
  if (k === 'folder') { const n = Browse.folder(id); return makeCtx('list', 'folder:' + n.path, n.path ? n.name : 'Folders', ids, 'folder:' + n.path); }
  if (k === 'books') { const al = Book.inProgress()[0]; return makeCtx('album', al.key, al.title, ids, 'album:' + al.key); }
  if (k === 'pod') { const al = L.albumByKey.get('@pod-album:' + id); return makeCtx('album', al.key, al.title, ids, 'pod:' + id); }
  return null;
}
// A playlist's cover: the picture its listener chose (`ck` is its key, "playlist:<name>" or "spl:<id>"), else the
// covers of its first four albums. `full` asks for the whole picture (big places) rather than a small copy.
function plCover(rels, ck, full) {
  const own = PlCovers.url(ck);
  if (own) return img(full ? own : own + '?s=384');
  const covers = [], seen = new Set();
  for (const r of rels) {
    const t = L.byRel.get(r); if (!t) continue;
    const al = albumOf(t); if (seen.has(al.id)) continue;
    seen.add(al.id); covers.push(coverUrl(al.cover, 192));
    if (covers.length === 4) break;
  }
  if (!covers.length) return `<div class="cover-glyph">${ic('note')}</div>`;
  if (covers.length < 4) return img(covers[0]);
  return `<div class="mosaic">${covers.map(c => img(c)).join('')}</div>`;
}
/* Browse by genre, decade and folder. Worked out from the library index the first time a page asks (and again once
   the library changes): genres from the songs' genre tags ("Rock; Indie" counts for both, "Hip-Hop" and "hip hop" are
   one genre), decades from their release dates, folders from where the files sit in the music folder. Audiobooks and
   radio stay out; songs shared by other servers have no folder here. */
const GENRE_SPLIT = /[;,/|]/;
const genreKey = s => { const k = String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); return /^(unknown|none|genre|na|other|misc)$/.test(k) ? '' : k; };
const Browse = {
  _for: null, _g: null, _gk: null, _d: null, _f: null,
  _fresh() { if (this._for !== L.tracks) { this._for = L.tracks; this._g = this._gk = this._d = this._f = null; } },
  _ok: t => !t.book && !t.radio && !t.pod && !t.ext,
  // Albums ordered by how many of the group's songs they hold (or by `order`), the songs following their albums.
  _group(g, order) {
    const per = new Map(), arts = new Map(), inG = new Set(g.ids);
    for (const id of g.ids) { const t = L.tracks[id]; if (!t) continue; if (L.albums[t.albumId]) per.set(t.albumId, (per.get(t.albumId) || 0) + 1); if (L.artists[t.artistId]) arts.set(t.artistId, (arts.get(t.artistId) || 0) + 1); }
    g.albumIds = [...per.keys()].sort(order || ((a, b) => per.get(b) - per.get(a) || (L.albums[b].mtime || 0) - (L.albums[a].mtime || 0)));
    g.artistIds = [...arts.keys()].filter(a => L.artists[a] && L.artists[a].trackIds.length).sort((a, b) => arts.get(b) - arts.get(a));
    g.ids = g.albumIds.flatMap(a => L.albums[a].trackIds.filter(id => inG.has(id)));
    return g;
  },
  genres() {
    this._fresh();
    if (this._g) return this._g;
    const map = new Map();
    for (const t of L.tracks) {
      if (!t || !t.genre || !this._ok(t)) continue;
      for (const part of String(t.genre).split(GENRE_SPLIT)) {
        const name = part.trim(), key = genreKey(name);
        if (!key) continue;
        let g = map.get(key);
        if (!g) map.set(key, g = { key, name, names: new Map(), ids: [] });
        if (g.ids[g.ids.length - 1] !== t.id) g.ids.push(t.id);
        g.names.set(name, (g.names.get(name) || 0) + 1);
      }
    }
    for (const g of map.values()) {
      let n = -1; for (const [nm, c] of g.names) if (c > n) { g.name = nm; n = c; }    // the spelling most songs use
      delete g.names;
      this._group(g);
    }
    this._gk = map;
    return (this._g = [...map.values()].sort((a, b) => b.ids.length - a.ids.length || collator.compare(a.name, b.name)));
  },
  genre(key) { this.genres(); return this._gk.get(key) || this._gk.get(genreKey(key)) || null; },
  // The genres of an album, most of its songs first ("Jazz", "Soul").
  albumGenres(al) {
    const c = new Map();
    for (const id of al.trackIds) for (const part of String((L.tracks[id] && L.tracks[id].genre) || '').split(GENRE_SPLIT)) { const k = genreKey(part); if (k) c.set(k, (c.get(k) || 0) + 1); }
    return [...c.keys()].sort((a, b) => c.get(b) - c.get(a)).map(k => this.genre(k)).filter(Boolean);
  },
  // A song's year: its own release date, else its album's.
  year(t) { const al = t && L.albums[t.albumId]; const y = parseInt((t && t.date) || (al && al.date), 10); return y >= 1900 && y <= new Date().getFullYear() + 1 ? y : 0; },
  decades() {
    this._fresh();
    if (this._d) return this._d;
    const map = new Map();
    for (const t of L.tracks) {
      if (!t || !this._ok(t)) continue;
      const y = this.year(t);
      if (!y) continue;
      const key = String(y - y % 10);
      let d = map.get(key);
      if (!d) map.set(key, d = { key, name: key + 's', ids: [] });
      d.ids.push(t.id);
    }
    const when = a => String((L.albums[a] && L.albums[a].date) || '9999');
    for (const d of map.values()) this._group(d, (a, b) => when(a).localeCompare(when(b)) || collator.compare(String((L.albums[a] && L.albums[a].title) || ''), String((L.albums[b] && L.albums[b].title) || '')));
    return (this._d = [...map.values()].sort((a, b) => b.key - a.key));
  },
  decade(key) { return this.decades().find(d => d.key === String(key)) || null; },
  decadeOf: date => { const y = parseInt(date, 10); return y >= 1900 ? String(y - y % 10) : ''; },
  // The music folder as a tree: each folder has its subfolders (paths), the songs right in it, and how many songs it holds in all.
  _folders() {
    this._fresh();
    if (this._f) return this._f;
    const f = new Map(), node = (path, name) => { let n = f.get(path); if (!n) f.set(path, n = { path, name, dirs: [], ids: [], total: 0 }); return n; };
    node('', 'Folders');
    for (const t of L.tracks) {
      if (!t || !this._ok(t) || t.src || typeof t.rel !== 'string' || !t.rel || t.rel[0] === '@' || t.rel.includes('://')) continue;
      const parts = t.rel.split('/'); parts.pop();
      let p = '', n = f.get(''); n.total++;
      for (const part of parts) {
        const child = p ? p + '/' + part : part;
        if (!f.has(child)) n.dirs.push(child);
        n = node(child, part); n.total++; p = child;
      }
      n.ids.push(t.id);
    }
    const base = id => String((L.tracks[id] && L.tracks[id].rel) || '').split('/').pop();
    for (const n of f.values()) {
      n.dirs.sort((a, b) => collator.compare((f.get(a) || {}).name || '', (f.get(b) || {}).name || ''));
      n.ids.sort((a, b) => collator.compare(base(a), base(b)));
    }
    return (this._f = f);
  },
  folder(path) { return this._folders().get(String(path || '').replace(/^\/+|\/+$/g, '')) || null; },
  // Worth showing: turned on by the admin, and more than one folder (a library in one folder has nothing to browse).
  foldersOn: () => feat('folders'),
  hasFolders() { if (!this.foldersOn()) return false; const f = this._folders(); return f.size > 2 || (f.size === 2 && f.get('').ids.length > 0); },
  // The decades of a genre's songs, or the genres of a decade's, as [item, songs], the biggest first.
  related(g, kind) {
    const n = new Map();
    for (const id of g.ids) {
      const t = L.tracks[id];
      if (kind === 'genre') { const y = this.year(t); if (y) { const d = String(y - y % 10); n.set(d, (n.get(d) || 0) + 1); } }
      else for (const part of t.genre.split(GENRE_SPLIT)) { const k = genreKey(part); if (k) n.set(k, (n.get(k) || 0) + 1); }
    }
    return [...n].map(([k, c]) => [kind === 'genre' ? this.decade(k) : this.genre(k), c]).filter(x => x[0])
      .sort((a, b) => kind === 'genre' ? b[0].key - a[0].key : b[1] - a[1]).slice(0, 12);
  },
  // Every song in a folder and its subfolders, in folder order (what "Play" plays).
  folderIds(path) {
    const n = this.folder(path); if (!n) return [];
    const out = [], walk = x => { for (const d of x.dirs) walk(this._f.get(d)); out.push(...x.ids); };
    walk(n);
    return out;
  },
  // Up to four albums from the start of a folder, for its cover.
  folderAlbums(path) {
    const n = this.folder(path); if (!n) return [];
    if (!n.albums) {
      const seen = new Set(), walk = x => {
        for (const id of x.ids) { if (seen.size >= 4) return; seen.add(L.tracks[id].albumId); }
        for (const d of x.dirs) { if (seen.size >= 4) return; walk(this._f.get(d)); }
      };
      walk(n); n.albums = [...seen];
    }
    return n.albums;
  },
};
// A cover made of up to four albums' covers (only ones with artwork), or a glyph when none has any.
function albumsCover(albumIds, glyph = 'note') {
  const al = []; for (const a of albumIds) { if (L.albums[a].hc) al.push(L.albums[a]); if (al.length === 4) break; }
  if (!al.length) return `<div class="cover-glyph">${ic(glyph)}</div>`;
  if (al.length < 4) return img(coverUrl(al[0].cover, 384));
  return `<div class="mosaic">${al.map(a => img(coverUrl(a.cover, 192))).join('')}</div>`;
}
function itGenre(g) { return { k: 'genre', id: g.key, title: g.name, sub: `Genre • ${count(g.ids.length, 'song')}`, cover: albumsCover(g.albumIds, 'genre'), ck: 'genre:' + g.key }; }
function itDecade(d) { return { k: 'decade', id: d.key, title: d.name, sub: `Decade • ${count(d.ids.length, 'song')}`, cover: albumsCover(d.albumIds, 'calendar'), ck: 'decade:' + d.key }; }
function itFolder(n) { return { k: 'folder', id: n.path, title: n.name, sub: `Folder • ${count(n.total, 'song')}`, cover: albumsCover(Browse.folderAlbums(n.path), 'folder'), ck: 'folder:' + n.path }; }
function mixCover(m) {
  const c = m.cover;
  if (c.type === 'band') return `<div class="mixart" style="--m1:${c.m1}">${img(c.img)}<div class="band"><small>${esc(c.label || 'Made for you')}</small>${esc(m.name)}</div></div>`;
  const ids = uniq(m.ids.map(id => L.tracks[id] && L.tracks[id].albumId)).filter(x => x != null).slice(0, 4);
  return `<div class="mixart typo" style="--m1:${c.m1};--m2:${c.m2 || c.m1}"><div class="mt">${esc(m.name)}</div><div class="mg">${ids.length === 4 ? ids.map(a => img(coverUrl(L.albums[a].cover))).join('') : ''}</div></div>`;
}
// Items for "Your Library": pinned first, then sorted by recents / date added / name.
function libItems(filter, q, sort = 'recent') {
  const out = [], seen = new Set();
  const add = it => { if (it && !seen.has(it.ck)) { seen.add(it.ck); out.push(it); } };
  const followed = U.follows.map(k => L.artistByKey.get(k)).filter(a => a && a.trackIds.length);
  const saved = U.saved.map(k => L.albumByKey.get(k)).filter(Boolean);
  if (!filter || filter === 'playlists') {
    add(itLiked());
    if (Off.set.size) add(itDownloads());
    if (Radio.on() && Radio.list.length) add(itRadio());
    if (Book.albums().length) add(itBooks());
    if (Pod.on() && Pod.list.length) add(itPodcasts());
    Object.keys(U.playlists).forEach(n => add(itPlaylist(n)));
    Collab.list.forEach(p => add(itCollab(p)));
    Smart.list.forEach(p => add(itSmart(p)));
  }
  if (filter === 'playlists') RECENTS.filter(r => r.k.startsWith('mix:')).forEach(r => add(itFromKey(r.k)));
  if (!filter) {
    followed.forEach(a => add(itArtist(a)));
    saved.forEach(a => add(itAlbum(a)));
    RECENTS.forEach(r => add(itFromKey(r.k)));
  }
  if (filter === 'artists') { followed.forEach(a => add(itArtist(a))); L.azArtists.forEach(id => add(itArtist(L.artists[id]))); }
  if (filter === 'albums') { saved.forEach(a => add(itAlbum(a))); L.azAlbums.forEach(id => add(itAlbum(L.albums[id]))); }
  if (filter === 'downloaded' && Off.set.size) {
    add(itDownloads());
    const albums = new Set(), pls = new Set();
    Off.set.forEach(r => { const t = L.byRel.get(r); if (t) albums.add(t.albumId); });
    Object.keys(U.playlists).forEach(n => { if (U.playlists[n].some(r => Off.set.has(r))) pls.add(n); });
    pls.forEach(n => add(itPlaylist(n)));
    Collab.list.filter(p => p.tracks.some(t => Off.set.has(t.r))).forEach(p => add(itCollab(p)));
    Smart.list.filter(p => p.rels.some(r => Off.set.has(r))).forEach(p => add(itSmart(p)));
    albums.forEach(id => add(itAlbum(L.albums[id])));
  }
  let list = out.filter(it => it.k !== 'plf');
  // Playlists in a folder show inside it; folders come right after the pinned items, A to Z.
  let folders = [];
  if (!filter || filter === 'playlists') {
    const inF = PlFolders.inAny();
    if (!q) list = list.filter(it => !inF.has(it.ck));
    folders = PlFolders.list().map(itPlFolder).sort((a, b) => collator.compare(a.title, b.title));
    if (q) { const nq = norm(q); folders = folders.filter(it => norm(it.title).includes(nq)); }
  }
  if (q) { const nq = norm(q); list = list.filter(it => norm(it.title + ' ' + it.sub).includes(nq)); }
  const pinned = list.filter(it => it.pinned), rest = list.filter(it => !it.pinned);
  const fav = it => (it.k === 'artist' && U.follows.includes(L.artists[it.id].key)) || (it.k === 'album' && U.saved.includes(L.albums[it.id].key));
  if (sort === 'alpha') rest.sort((a, b) => collator.compare(sortName(a.title), sortName(b.title)));
  else if (sort === 'added') rest.sort((a, b) => (b.ts || recentTs(b.ck) / 1000) - (a.ts || recentTs(a.ck) / 1000));
  else if (filter === 'artists' || filter === 'albums') rest.sort((a, b) => (recentTs(b.ck) - recentTs(a.ck)) || (fav(b) - fav(a)));
  else rest.sort((a, b) => (recentTs(b.ck) - recentTs(a.ck)) || (fav(b) - fav(a)));
  return pinned.concat(folders, rest);
}
// The library list with each open folder's playlists right after it (marked .child), for the sidebar.
function libWithFolders(items) {
  const out = [];
  for (const it of items) {
    out.push(it);
    if (it.k === 'plf' && PlFolders.isOpen(it.id)) PlFolders.members(PlFolders.get(it.id)).forEach(ck => { const c = itFromKey(ck); if (c) out.push(Object.assign(c, { child: it.id })); });
  }
  return out;
}
const emptyHtml = (icon, title, text, btn = '') => `<div class="empty">${ic(icon)}<h2>${esc(title)}</h2><p>${esc(text)}</p>${btn}</div>`;
const COMP_RE = /\b(dj mix|mixed|compilation|vol(ume)?\.?\s*\d|best of|greatest hits|anthology|edition \d)/i;
// Long lists render in chunks as they scroll into view. Returns a disposer.
function chunkRender(root, container, n, render, step = 50) {
  let i = 0;
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  container.appendChild(sentinel);
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { root, rootMargin: '900px 0px' });
  function more() {
    const end = Math.min(n, i + step), parts = [];
    for (; i < end; i++) parts.push(render(i));
    sentinel.insertAdjacentHTML('beforebegin', parts.join(''));
    if (i >= n) { io.disconnect(); sentinel.remove(); } else { io.unobserve(sentinel); io.observe(sentinel); }
  }
  more();
  if (i < n) io.observe(sentinel);
  return () => { io.disconnect(); sentinel.remove(); };
}
// Pointer-driven drag-to-reorder for rows with a [data-drag] handle.
function dragSort(container, rowSel, scrollSel, onDrop) {
  container.addEventListener('pointerdown', e => {
    const handle = e.target.closest('[data-drag]'); if (!handle) return;
    e.preventDefault();
    const rows = $$(`:scope > ${rowSel}`, container), row = handle.closest(rowSel), from = rows.indexOf(row);
    if (from < 0) return;
    const scroller = container.closest(scrollSel), rh = row.getBoundingClientRect().height;
    const y0 = e.clientY, s0 = scroller ? scroller.scrollTop : 0;
    let to = from, lastY = y0, auto = 0;
    handle.setPointerCapture(e.pointerId);
    row.classList.add('dragging'); row.style.contentVisibility = 'visible';
    haptic(10);
    const layout = () => {
      const dy = lastY - y0 + (scroller ? scroller.scrollTop - s0 : 0);
      row.style.transform = `translateY(${dy}px)`;
      to = clamp(from + Math.round(dy / rh), 0, rows.length - 1);
      rows.forEach((r, i) => {
        if (r === row) return;
        const s = from < to && i > from && i <= to ? -rh : from > to && i < from && i >= to ? rh : 0;
        r.style.transition = 'transform .15s'; r.style.transform = s ? `translateY(${s}px)` : '';
      });
    };
    const move = ev => {
      lastY = ev.clientY; layout();
      if (!scroller) return;
      const b = scroller.getBoundingClientRect(), edge = 70;
      const v = ev.clientY < b.top + edge ? -8 : ev.clientY > b.bottom - edge - 120 ? 8 : 0;
      clearInterval(auto);
      if (v) auto = setInterval(() => { scroller.scrollTop += v; layout(); }, 16);
    };
    const up = () => {
      clearInterval(auto);
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      rows.forEach(r => { r.style.transform = ''; r.style.transition = ''; });
      row.classList.remove('dragging'); row.style.contentVisibility = '';
      if (to !== from) { haptic(8); onDrop(from, to); }
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}

/* Server configuration (branding, feature switches, sign-up rules) */
const CREDIT = { text: 'Created by xo.st', url: 'https://xo.st' };
const INVITE_KEY = 'axdio_invite';
const SITE_KEYS = ['site_title', 'accent_color', 'custom_css', 'allow_indexing', 'custom_favicon_url', 'custom_logo_url', 'app_version', 'site_tagline',
  'public_url', 'features', 'announcement', 'registration', 'require_login', 'min_password_length', 'defaults', 'chat_media'];
let siteLive = false;   // set once /api/branding answered; the cached library's copy is older
// Features are on unless the server says otherwise, so older servers keep everything.
const feat = k => !(SITE.features && SITE.features[k] === false);
// Features that need setting up on the server show only once the server says they're ready.
const featOn = k => !!(SITE.features && SITE.features[k] === true);
const minPassword = () => SITE.min_password_length || 4;
function pendingInvite() { try { return sessionStorage.getItem(INVITE_KEY) || ''; } catch (e) { return ''; } }
// An invite link (/?invite=CODE) is remembered for this tab and removed from the address bar.
function takeInviteFromUrl() {
  const u = new URL(location.href), code = (u.searchParams.get('invite') || '').trim().toUpperCase();
  if (!code) return '';
  try { sessionStorage.setItem(INVITE_KEY, code); } catch (e) { /* ignore */ }
  u.searchParams.delete('invite');
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  return code;
}
function showAnnouncement() {
  const a = SITE.announcement;
  let el = byId('ax-announce');
  if (!a || !a.text || LS.raw('axdio_announce_seen') === a.id) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'ax-announce'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.className = 'ax-announce ' + (a.level || 'info');
  el.innerHTML = `<span>${esc(a.text)}</span><button type="button" aria-label="Dismiss">${ic('close')}</button>`;
  el.querySelector('button').onclick = () => { LS.setRaw('axdio_announce_seen', a.id); el.remove(); };
}
/* Sign in with another device: a device that isn't signed in shows a code and a QR code; someone signed in approves it
   (Settings → Sign in a device, or the QR code's /link page), and this device signs in. The QR code is drawn by the
   server (no outside service); its link carries a longer secret than the code, after # so it never reaches logs. */
const QS_LINK = 'axdio_qs_link';
const QuickSignIn = {
  on: () => featOn('quick_signin'),
  button: (cls = 'ax-qs-btn') => featOn('quick_signin') ? `<button type="button" class="${cls}" data-qs-start>${ic('devices')}<span>Sign in with another device</span></button>` : '',
  qrSvg(rows) {
    const n = rows.length, q = 4;
    let d = '';
    rows.forEach((r, y) => { r.replace(/1+/g, (m, x) => { d += `M${x + q} ${y + q}h${m.length}v1h-${m.length}z`; return m; }); });
    return `<svg viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  },
  // The waiting screen, drawn into `box`. back(): show the password form again; done(name): signed in.
  wait(box, { back, done }) {
    let alive = true, timer = 0, tick = 0;
    const stop = () => { alive = false; clearTimeout(timer); clearInterval(tick); };
    const site = esc(SITE.site_title || 'Axdio');
    const frame = inner => {
      box.innerHTML = `<div class="ax-qs">${inner}<button type="button" class="ax-qs-link" data-qs-back>Use a password instead</button></div>`;
      box.querySelector('[data-qs-back]').onclick = () => { stop(); back(); };
    };
    const ended = msg => {
      stop();
      box.querySelectorAll('.ax-qs-qr, .ax-qs-code').forEach(e => e.classList.add('off'));
      const st = box.querySelector('.ax-qs-status'); if (st) st.textContent = msg;
      const again = box.querySelector('[data-qs-again]'); if (again) again.hidden = false;
    };
    const go = async () => {
      stop(); alive = true;
      frame(`<div class="ax-qs-status" role="status">Getting a code…</div>`);
      let s;
      try { s = await api('/api/auth/device/start', {}); }
      catch (e) { frame(`<div class="ax-qs-status ax-qs-err" role="alert">${esc(e.message)}</div><button type="button" class="ax-qs-btn" data-qs-again>Try again</button>`); box.querySelector('[data-qs-again]').onclick = go; return; }
      if (!box.isConnected) return;
      const until = Date.now() + s.expires_in * 1000;
      frame((s.qr ? `<div class="ax-qs-qr">${QuickSignIn.qrSvg(s.qr)}</div>` : '')
        + `<p class="ax-qs-how">On a phone or computer where you're signed in to ${site}, ${s.qr ? 'scan the QR code with the camera, or ' : ''}open <b>Settings → Sign in a device</b> and enter this code:</p>`
        + `<div class="ax-qs-code" aria-label="Code ${esc(s.code.split('').join(' '))}">${esc(s.code)}</div>`
        + `<div class="ax-qs-status" role="status" aria-live="polite"></div><button type="button" class="ax-qs-btn" data-qs-again hidden>Get a new code</button>`);
      box.querySelector('[data-qs-again]').onclick = go;
      const st = box.querySelector('.ax-qs-status');
      const left = () => {
        const sec = Math.max(0, Math.round((until - Date.now()) / 1000));
        if (!box.isConnected) { stop(); return; }
        if (!sec) { ended('This code expired.'); return; }
        st.textContent = `Waiting for approval · expires in ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      };
      left(); tick = setInterval(left, 1000);
      const poll = async () => {
        if (!alive || !box.isConnected) { stop(); return; }
        try {
          const res = await fetch('/api/auth/device/poll', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, poll: s.poll }), cache: 'no-store' });
          const d = await res.json().catch(() => ({}));
          if (!alive) return;
          if (res.status === 410) { ended('This code expired.'); return; }
          if (d.state === 'denied') { ended('The sign-in was turned down on the other device.'); return; }
          if (d.state === 'approved' && d.token) {
            stop(); st.textContent = 'Approved. Signing in…';
            done(await finishSignIn(d, d.username));
            return;
          }
          if (!res.ok && res.status !== 429) { ended(d.error || "Couldn't sign in. Get a new code to try again."); return; }
        } catch (e) { /* offline for a moment: keep trying until the code expires */ }
        timer = setTimeout(poll, 2000);
      };
      timer = setTimeout(poll, 2000);
    };
    go();
    return stop;
  },
  // A visit to /link#<secret> (the QR code), kept until someone here is signed in to approve it.
  pending: () => { try { return sessionStorage.getItem(QS_LINK) || ''; } catch (e) { return ''; } },
  take() { const s = QuickSignIn.pending(); try { sessionStorage.removeItem(QS_LINK); } catch (e) { /* ignore */ } return s; },
  // The approve screen, drawn into `box` (a dialog). close(): close the dialog; cls: the app's button classes.
  approve(box, { secret = '', close, cls = { primary: 'btn primary', ghost: 'btn ghost' } }) {
    let ask = secret ? { secret } : null;
    const btns = (...b) => `<div class="ax-qs-btns">${b.join('')}</div>`;
    const ago = t => { const m = Math.floor((Date.now() / 1000 - t) / 60); return m < 1 ? 'just now' : m === 1 ? 'a minute ago' : `${m} minutes ago`; };
    const enter = (err = '') => {
      box.innerHTML = `<div class="ax-qs-ap"><p>Signing in on a TV, a computer or another phone? Choose <b>Sign in with another device</b> there, then enter the code it shows.</p>`
        + `<label class="ax-qs-lbl" for="ax-qs-in">Code</label><input class="ax-qs-input" id="ax-qs-in" placeholder="ABCD-EFGH" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text">`
        + `<div class="ax-qs-err" role="alert">${esc(err)}</div>` + btns(`<button type="button" class="${cls.ghost}" data-qa="cancel">Cancel</button>`, `<button type="button" class="${cls.primary}" data-qa="next">Continue</button>`) + '</div>';
      const inp = box.querySelector('input');
      inp.addEventListener('input', () => {
        const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        inp.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v;
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); box.querySelector('[data-qa="next"]').click(); } });
      box.querySelector('[data-qa="cancel"]').onclick = () => close();
      box.querySelector('[data-qa="next"]').onclick = () => {
        const v = inp.value.replace(/[^A-Z0-9]/gi, '');
        if (v.length !== 8) { box.querySelector('.ax-qs-err').textContent = 'The code has 8 letters and numbers.'; inp.focus(); return; }
        ask = { code: v }; find();
      };
      setTimeout(() => inp.focus(), 50);
    };
    const find = async () => {
      box.innerHTML = '<div class="ax-qs-ap"><p class="ax-qs-muted">Looking for the device…</p></div>';
      let f;
      try { f = await api('/api/auth/device/find', ask); }
      catch (e) { if (ask.secret) { ask = null; enter(e.status === 404 ? 'That QR code expired or was already used. Enter the code the device shows now.' : e.message); } else enter(e.message); return; }
      box.innerHTML = `<div class="ax-qs-ap"><div class="ax-qs-dev">${esc(f.device)}</div><div class="ax-qs-muted">Asked ${ago(f.asked)} · ${f.same_network ? 'on the same network as this device' : 'on a different network from this device'}</div>`
        + `<p>It will be signed in to your account, <b>@${esc(U.username)}</b>, and can do everything you can in the player. Only approve a device you have in front of you.</p>`
        + '<div class="ax-qs-err" role="alert"></div>'
        + btns(`<button type="button" class="${cls.ghost}" data-qa="no">Not me</button>`, `<button type="button" class="${cls.primary}" data-qa="yes">Approve</button>`) + '</div>';
      const answer = async yes => {
        box.querySelectorAll('[data-qa]').forEach(b => { b.disabled = true; });
        try {
          const r = await api('/api/auth/device/approve', Object.assign({ approve: yes }, ask));
          box.innerHTML = `<div class="ax-qs-ap"><div class="ax-qs-dev">${yes ? 'Approved' : 'Turned down'}</div><p>${yes ? `${esc(r.device)} is signing in now. You can see it, and sign it out, under <b>Signed-in devices</b>.` : `${esc(r.device)} won't be signed in.`}</p>`
            + btns(`<button type="button" class="${cls.primary}" data-qa="close">Done</button>`) + '</div>';
          box.querySelector('[data-qa="close"]').onclick = () => close();
          box.querySelector('[data-qa="close"]').focus();
        } catch (e) { box.querySelector('.ax-qs-err').textContent = e.message; box.querySelectorAll('[data-qa]').forEach(b => { b.disabled = false; }); }
      };
      box.querySelector('[data-qa="no"]').onclick = () => answer(false);
      box.querySelector('[data-qa="yes"]').onclick = () => answer(true);
      box.querySelector('[data-qa="yes"]').focus();
    };
    if (ask) find(); else enter();
  },
};
(() => {   // the QR code's page: keep its secret for the approve screen and show the player's home address
  if (location.pathname !== '/link') return;
  const s = location.hash.slice(1);
  try { if (/^[\w-]{20,}$/.test(s)) sessionStorage.setItem(QS_LINK, s); } catch (e) { /* ignore */ }
  history.replaceState(history.state, '', '/');
})();
// Full-screen sign-in for private servers. Signing in reloads, so the library loads with the new session.
function authGate() {
  if (byId('ax-gate')) return;
  const reg = SITE.registration || 'open', invite = pendingInvite();
  let mode = invite && reg !== 'closed' ? 'register' : 'login';
  const gate = document.createElement('div');
  gate.id = 'ax-gate';
  gate.setAttribute('role', 'dialog'); gate.setAttribute('aria-modal', 'true'); gate.setAttribute('aria-label', 'Sign in');
  const logo = SITE.custom_logo_url && /^(https?:|\/)/.test(SITE.custom_logo_url) ? `<img src="${esc(SITE.custom_logo_url)}" alt="">` : ic('logo');
  const title = esc(SITE.site_title || 'Axdio');
  const tagline = esc(SITE.site_tagline || 'Lossless Self-Hosted Music Streaming');
  const desc = esc(SITE.meta_description || 'A self-hosted personal music server with lossless playback, synced lyrics, playlists, listening stats, and apps for desktop and mobile.');
  const aboutHtml = `<section class="axg-about">`
    + `<div class="axg-brand"><div class="axg-mark">${logo}</div><div><div class="axg-name">${title}</div><div class="axg-tag">${tagline}</div></div></div>`
    + `<p class="axg-desc">${desc}</p>`
    + `<ul class="axg-list">`
    + `<li><b>Lossless playback &amp; synced lyrics</b> — stream your library across desktop, mobile PWA, Windows, Android, and Subsonic apps.</li>`
    + `<li><b>Playlists, podcasts &amp; stats</b> — smart &amp; collaborative playlists, listening stats, Rewind, audiobooks, and internet radio.</li>`
    + `<li><b>Optional playlist import</b> — link YouTube Music (<code>youtube.readonly</code>) or Spotify to import your playlists &amp; liked songs. Tokens are encrypted at rest and never shared.</li>`
    + `<li><b>Private &amp; self-hosted</b> — zero telemetry, end-to-end encrypted messaging, and full data export or account deletion anytime.</li>`
    + `</ul>`
    + `<nav class="axg-links" aria-label="App information"><a href="/about">About ${title}</a><span>·</span><a href="/privacy">Privacy Policy</a><span>·</span><a href="/terms">Terms of Service</a></nav>`
    + `</section>`;
  const draw = () => {
    const r = mode === 'register';
    gate.innerHTML = `<div class="axg-shell">${aboutHtml}<form class="axg-card" novalidate><h1>${r ? 'Create your account' : `Sign in to ${title}`}</h1>`
      + `<p>${r && reg === 'invite' ? 'You need an invite code from the server admin.' : QuickSignIn.pending() ? 'Sign in here first, then approve the other device.' : 'Sign in to access your library, playlists, and listening history.'}</p>`
      + (reg !== 'closed' ? `<div class="axg-seg"><button type="button" class="${r ? '' : 'on'}" data-m="login">Log in</button><button type="button" class="${r ? 'on' : ''}" data-m="register">Sign up</button></div>` : '')
      + discordButton()
      + (r ? '<label>Display name<input name="name" autocomplete="nickname"></label>' : '')
      + '<label>Username<input name="user" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>'
      + `<label>Password<input name="pass" type="password" autocomplete="${r ? 'new-password' : 'current-password'}" required></label>`
      + (r && reg === 'invite' ? `<label>Invite code<input name="invite" value="${esc(invite)}" autocapitalize="characters" spellcheck="false" placeholder="ABCD-1234"></label>` : '')
      + `<div class="axg-err" role="alert"></div><button class="axg-go" type="submit">${r ? 'Sign up' : 'Log in'}</button>`
      + (r || QuickSignIn.pending() ? '' : QuickSignIn.button())
      + (reg === 'closed' ? '<p class="axg-note">Accounts are created by the server admin.</p>' : '') + '</form></div>';
    const form = gate.querySelector('form');
    const qs = gate.querySelector('[data-qs-start]');
    if (qs) qs.onclick = () => {
      gate.innerHTML = `<div class="axg-card axg-center"><div class="axg-mark">${logo}</div><h1>Sign in with another device</h1><div class="axg-qs"></div></div>`;
      QuickSignIn.wait(gate.querySelector('.axg-qs'), { back: draw, done: () => location.reload() });
    };
    gate.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => { mode = b.dataset.m; draw(); }; });
    form.onsubmit = async e => {
      e.preventDefault();
      const f = form.elements, err = form.querySelector('.axg-err'), btn = form.querySelector('.axg-go');
      const u = f.user.value.trim(), p = f.pass.value;
      if (!u || !p) { err.textContent = 'Enter your username and password.'; return; }
      if (r && p.length < minPassword()) { err.textContent = `Use at least ${minPassword()} characters for your password.`; return; }
      btn.disabled = true; err.textContent = '';
      try { await signIn(u, p, r, f.name ? f.name.value.trim() : '', f.invite ? f.invite.value.trim().toUpperCase() : undefined); location.reload(); }
      catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    };
    (form.querySelector('input[name=user]')).focus();
  };
  draw();
  document.body.appendChild(gate);
  if (window.AXOpening) AXOpening.done(); else { const ov = byId('axdio-loading-overlay'); if (ov) ov.remove(); }
}
async function fetchSite() {
  try {
    const res = await fetch('/api/branding', { cache: 'no-store', headers: U.token ? { 'X-Auth-Token': U.token } : {} });
    return res.ok ? await res.json() : null;
  } catch (e) { return null; }
}
const CORE_CSS = `
.ax-announce{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9000;display:flex;align-items:center;gap:10px;max-width:min(640px,calc(100vw - 24px));padding:10px 8px 10px 16px;border-radius:12px;font:600 13.5px/1.4 var(--font,system-ui,sans-serif);color:#fff;background:#1f3b63;box-shadow:0 12px 36px rgba(0,0,0,.55);margin-top:env(safe-area-inset-top)}
.ax-announce.success{background:#14532d}.ax-announce.warning{background:#78350f}
.ax-announce button{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;color:inherit;opacity:.8;flex-shrink:0;background:none;border:0;cursor:pointer}
.ax-announce button:hover{opacity:1;background:rgba(255,255,255,.12)}.ax-announce svg{width:18px;height:18px;fill:currentColor}
#ax-gate{position:fixed;inset:0;z-index:100000;display:grid;place-items:center;padding:28px 20px;background:radial-gradient(120% 70% at 50% 0%,#1d1d1d,#0a0a0a 65%);overflow:auto;font-family:var(--font,system-ui,sans-serif);color:#fff}
#ax-gate .axg-shell{width:100%;max-width:920px;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(300px,380px);gap:40px;align-items:center}
#ax-gate .axg-about{display:flex;flex-direction:column;gap:14px}
#ax-gate .axg-brand{display:flex;align-items:center;gap:14px}
#ax-gate .axg-name{font-size:28px;font-weight:800;letter-spacing:-.02em;line-height:1.1}
#ax-gate .axg-tag{color:#a3a3a3;font-size:14px;margin-top:2px}
#ax-gate .axg-desc{color:#d4d4d4;font-size:15px;line-height:1.55;margin:2px 0 0}
#ax-gate .axg-list{list-style:none;margin:4px 0 0;padding:0;display:flex;flex-direction:column;gap:10px;color:#b5b5b5;font-size:13.5px;line-height:1.45}
#ax-gate .axg-list li{padding-left:14px;position:relative}
#ax-gate .axg-list li::before{content:"";position:absolute;left:0;top:7px;width:6px;height:6px;border-radius:50%;background:var(--accent,#22c55e)}
#ax-gate .axg-list b{color:#fff}#ax-gate .axg-list code{background:rgba(255,255,255,.08);padding:1px 5px;border-radius:4px;font-size:12px;color:#fff}
#ax-gate .axg-links{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:6px;font-size:13.5px;color:#737373}
#ax-gate .axg-links a{color:var(--accent,#22c55e);text-decoration:none;font-weight:600}#ax-gate .axg-links a:hover{text-decoration:underline}
#ax-gate .axg-card{width:100%;max-width:380px;display:flex;flex-direction:column;gap:14px;padding:24px;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
#ax-gate .axg-mark{width:52px;height:52px;border-radius:14px;background:var(--accent,#22c55e);color:var(--on-accent,#000);display:grid;place-items:center;overflow:hidden;flex-shrink:0}
#ax-gate .axg-mark svg{width:28px;height:28px;fill:currentColor}#ax-gate .axg-mark img{width:100%;height:100%;object-fit:cover}
#ax-gate h1{font-size:22px;font-weight:800;letter-spacing:-.02em;margin:0}#ax-gate .axg-card>p{color:#a3a3a3;margin:-6px 0 4px;font-size:13.5px}
@media (max-width:820px){#ax-gate .axg-shell{grid-template-columns:1fr;gap:24px;max-width:440px}#ax-gate .axg-card{max-width:none}}
#ax-gate .axg-seg{display:flex;background:#1a1a1a;border-radius:10px;padding:3px}
#ax-gate .axg-seg button{flex:1;padding:8px;border-radius:8px;font-weight:700;font-size:13.5px;color:#a3a3a3;background:none;border:0;cursor:pointer}
#ax-gate .axg-seg button.on{background:#2a2a2a;color:#fff}
#ax-gate label{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700}
#ax-gate input{height:46px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:#161616;color:#fff;padding:0 14px;font:500 15px var(--font,system-ui,sans-serif);outline:0}
#ax-gate input:focus{border-color:rgba(255,255,255,.35)}
#ax-gate .axg-err{color:#f87171;font-size:13px;min-height:1em}
#ax-gate .axg-go{height:48px;border-radius:999px;border:0;background:var(--accent,#22c55e);color:var(--on-accent,#000);font:800 15px var(--font,system-ui,sans-serif);cursor:pointer}
#ax-gate .axg-go:disabled{opacity:.6}#ax-gate .axg-note{font-size:13px;text-align:center;margin-top:4px}
.ax-discord{display:flex;align-items:center;justify-content:center;gap:10px;height:48px;border-radius:999px;background:#5865f2;color:#fff !important;font:800 15px var(--font,system-ui,sans-serif);text-decoration:none;transition:filter .15s,transform .1s}
.ax-discord:hover{filter:brightness(1.08)}.ax-discord:active{transform:scale(.98)}.ax-discord svg{width:22px;height:22px;fill:currentColor}
.ax-or{display:flex;align-items:center;gap:12px;color:#8a8a8a;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin:4px 0}
.ax-or::before,.ax-or::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.12)}
.ax-qs-btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;height:48px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:none;color:inherit;font:700 15px var(--font,system-ui,sans-serif);cursor:pointer;transition:border-color .15s,transform .1s}
.ax-qs-btn[hidden]{display:none}.ax-qs-btn:hover{border-color:rgba(255,255,255,.55)}.ax-qs-btn:active{transform:scale(.98)}.ax-qs-btn svg{width:20px;height:20px;fill:currentColor}
.ax-qs{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
.ax-qs-qr{width:200px;height:200px;border-radius:12px;overflow:hidden;background:#fff;transition:opacity .2s}.ax-qs-qr svg{display:block;width:100%;height:100%}.ax-qs-qr.off{opacity:.12}
.ax-qs-how{color:#a3a3a3;font-size:14px;line-height:1.5;margin:0;max-width:340px}.ax-qs-how b,.ax-qs-ap b{color:#fff;font-weight:700}
.ax-qs-code{font:700 30px/1 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.12em;padding:12px 18px;border-radius:10px;background:rgba(255,255,255,.07);color:#fff;user-select:all}
.ax-qs-code.off{opacity:.3}
.ax-qs-status{color:#a3a3a3;font-size:13px;font-variant-numeric:tabular-nums;min-height:1.3em}
.ax-qs-err{color:#f87171;font-size:13px;min-height:1em}
.ax-qs-link{background:none;border:0;padding:4px;color:#a3a3a3;font:600 13.5px var(--font,system-ui,sans-serif);cursor:pointer;text-decoration:underline;text-underline-offset:3px}.ax-qs-link:hover{color:#fff}
.ax-qs-ap{display:flex;flex-direction:column;gap:12px}.ax-qs-ap p{margin:0;color:#b3b3b3;font-size:14px;line-height:1.5}
.ax-qs-lbl{font-size:13px;font-weight:700;margin-bottom:-4px}
.ax-qs-input{height:54px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:#121212;color:#fff;padding:0 14px;font:700 24px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.14em;text-align:center;text-transform:uppercase;outline:0;width:100%;box-sizing:border-box}
.ax-qs-input:focus{border-color:rgba(255,255,255,.45)}.ax-qs-input::placeholder{color:#4a4a4a}
.ax-qs-dev{font-size:20px;font-weight:800;letter-spacing:-.01em;color:#fff}.ax-qs-muted{color:#a3a3a3;font-size:13px}.ax-qs-dev+.ax-qs-muted{margin-top:-8px}
.ax-qs-btns{display:flex;justify-content:flex-end;gap:10px;margin-top:6px}
#ax-gate .axg-center{align-items:center;text-align:center}#ax-gate .ax-qs-how{margin:0}#ax-gate .ax-qs-code{font-size:28px}
`;
(() => { const st = document.createElement('style'); st.id = 'ax-core-css'; st.textContent = CORE_CSS; document.head.appendChild(st); })();

/* Library loading & boot */
function applySite(s) {
  // Only known keys are kept; anything else the endpoint returns is ignored.
  Object.keys(SITE).forEach(k => delete SITE[k]);
  SITE_KEYS.forEach(k => { if (s && s[k] != null) SITE[k] = s[k]; });
  document.documentElement.dataset.off = ['lyrics', 'offline', 'connect', 'sharing'].filter(k => !feat(k)).join(' ');
  if (FRESH_DEVICE && SITE.defaults) {
    const d = SITE.defaults;
    if (d.crossfade != null) S.crossfade = Math.max(0, Math.min(12, +d.crossfade || 0));
    if (d.gapless != null) S.gapless = !!d.gapless;
    if (d.normalize != null) S.normalize = !!d.normalize;
  }
  if (document.body) showAnnouncement();
  if (SITE.site_title && P.cur == null) document.title = SITE.site_title;
  if (SITE.site_title) { const m = byId('meta-apple-title'); if (m) m.content = SITE.site_title.slice(0, 30); }
  if (IOS && !STANDALONE) setTimeout(iosLaunchImages, 1500);
  if (!LS.raw(K.accent) && !(U.prefs && U.prefs.theme_accent) && SITE.accent_color) applyAccent(SITE.accent_color);
  const css = byId('axdio-custom-css'); if (css && SITE.custom_css) css.textContent = SITE.custom_css;
  if (SITE.allow_indexing) { const m = byId('meta-robots'); if (m) m.content = 'index, follow'; }
  if (SITE.custom_favicon_url) { const f = document.querySelector('link[rel="icon"]'); if (f) f.href = SITE.custom_favicon_url; }
}
// Each account's library is its own (and someone signed out has their own too), so this device keeps a copy per
// account: signing out or in never shows the last account's music.
const libKey = (who = U.token ? U.username : '') => LIB_URL + '?for=' + encodeURIComponent(who || '');
// Whose library this player should have: the signed-in account's, or '' (signed out).
const libViewer = () => (U.token ? U.username : '') || '';
async function readCachedLibrary() {
  try {
    const c = await caches.open(META_CACHE);
    c.delete(LIB_URL);                                   // the one copy for everyone, from before 2.58.2
    const r = await c.match(libKey());
    const d = r ? await r.json() : null;
    // A copy that isn't this account's (or from before copies said whose they are) isn't used.
    return d && d.viewer === libViewer() ? d : null;
  } catch (e) { return null; }
}
async function forgetCachedLibrary(who) {
  try { await (await caches.open(META_CACHE)).delete(libKey(who)); } catch (e) { /* unavailable */ }
}
async function fetchLibrary() {
  const headers = { 'X-Auth-Token': U.token || '' };
  const key = libKey();
  const res = await fetch(LIB_URL, { cache: 'no-store', headers });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const copy = res.clone();
  const data = await res.json();
  if (key === libKey() && data.viewer === libViewer()) {   // still the same account, and the server agrees it's theirs
    try { await (await caches.open(META_CACHE)).put(key, copy); } catch (e) { /* storage full or unavailable */ }
  }
  return data;
}
function useLibrary(data, source, log) {
  const oldTracks = L.tracks;
  const ms = buildLibrary(data.library);
  L.version = data.version;
  L.viewer = data.viewer;                              // whose library it is (the server says)
  if (!siteLive) applySite(data.settings);
  log('OK', `Indexed ${nf(L.tracks.length)} tracks · ${nf(L.azArtists.length)} artists · ${nf(L.albums.length)} releases in ${ms} ms (${source})`);
  if (oldTracks.length) Src.carry(oldTracks);
  Radio.register();
  Pod.register();
  for (const d of Pod.feeds.values()) Pod.register(d);
  if (oldTracks.length) remapPlayer(oldTracks);
}
// After a library refresh, numeric track ids change: carry the player over by file path.
function remapPlayer(old) {
  const m = id => { const t = old[id] && L.byRel.get(old[id].rel); return t ? t.id : null; };
  P.queue = P.queue.map(m).filter(x => x != null);
  if (P.cur != null) P.cur = m(P.cur);
  if (P.pending) { const id = m(P.pending.id); P.pending = id != null ? { id, t: P.pending.t } : null; }
  if (D.ready) { const id = m(D.ready.id); D.ready = id != null ? { id, deck: D.ready.deck } : null; }
  if (P.ctx) {
    const curIdx = P.order[P.pos];
    const ids = P.ctx.ids.map(m);
    const keep = ids.map((id, i) => [id, i]).filter(x => x[0] != null);
    const remap = new Map(keep.map((x, j) => [x[1], j]));
    P.ctx.ids = keep.map(x => x[0]);
    P.order = P.order.map(i => remap.get(i)).filter(x => x != null);
    P.pos = Math.max(0, P.order.indexOf(remap.get(curIdx)));
  }
  if (P.cur == null) { P.ctx = null; P.order = []; P.pos = -1; }
}
// Load user, offline cache and library (cache first, then the server), then restore the session.
async function boot({ platform = 'mobile', log = () => {}, onLibrary = () => {} } = {}) {
  // The opening picture (opening.js) lights a window for each part that's ready: this device and the server, the
  // library, the account. The door opens when the player is (Boot in the views).
  const lit = n => { if (window.AXOpening) window.AXOpening.step(n); }, tell = t => { if (window.AXOpening) window.AXOpening.say(t); };
  Connect.platform = platform;
  // The service worker (sw.js): the player opens at once from what's kept on this device, and without a connection.
  // Browsers allow it on HTTPS (and on this computer).
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  LS.del('spotdl_lib_cache');   // superseded by Cache Storage (the JSON outgrew localStorage)
  const accent = LS.raw(K.accent);
  if (accent) applyAccent(accent);
  const cachedUser = U.token ? LS.get(K.userCache, null) : null;
  if (cachedUser) applyUser(cachedUser); else loadLocalUser();
  setOnline();
  applyVolume();
  bindMediaSession();

  Radio.loadCached();
  Book.loadCached();
  Pod.loadCached();
  takeInviteFromUrl();
  await takeLoginFromUrl();
  // Started together: this device's downloads, its saved copy of the library, the server's library version (only
  // needed when there is a saved copy, and tiny), and the site settings below.
  const offReady = Off.init(), cachedLib = readCachedLibrary();
  const libVersion = api('/api/library/version').catch(e => ({ error: e }));
  const site = await fetchSite();
  if (site && site.settings) { applySite(site.settings); siteLive = true; }
  if (site && site.settings && site.settings.require_login && !(site.viewer && site.viewer.authenticated)) {
    log('INFO', 'Private server — sign in to continue');
    buildLibrary([]);
    if (U.token) signOut(true);   // the saved session was revoked or has expired
    authGate();
    return;
  }
  await offReady;
  lit(1);
  if (!site && !navigator.onLine) tell('You\u2019re offline. Opening the music saved here.');
  log('OK', `Offline audio cache mounted — ${count(Off.set.size, 'song')} on this device`);
  const cached = await cachedLib;
  if (cached && Array.isArray(cached.library)) { useLibrary(cached, 'local cache', log); onLibrary(); lit(2); }
  else log('INFO', 'No local library cache — fetching manifest from server…');

  let fresh = null, missed = false;
  try {
    if (cached && cached.version != null) {
      const v = await libVersion;
      if (v.error) throw v.error;
      if (v.version !== cached.version || v.count !== cached.cached_count) { log('INFO', 'Library changed on server — syncing…'); fresh = await fetchLibrary(); }
      else log('OK', `Library up to date (v${String(cached.version).slice(0, 12)})`);
    } else fresh = await fetchLibrary();
  } catch (e) {
    missed = true;
    log('WARN', navigator.onLine ? `Library sync failed: ${e.message}` : 'Offline — using cached library');
  }
  if (fresh && Array.isArray(fresh.library)) useLibrary(fresh, 'server', log);
  lit(2);
  if (!L.ready) {
    log('WARN', 'Library unavailable. Reload once you are back online.');
    buildLibrary([]);
  }
  if (U.token) {
    Collab.loadCached(); Smart.loadCached();
    if (await syncUser()) log('OK', `Session restored for ${U.name || U.username}`);
    else log('WARN', 'Could not reach account service — using saved data');
  }
  // Never another account's library: when the one shown isn't this account's (a saved copy, or the account changed
  // meanwhile), it's read again.
  if (L.viewer !== undefined && L.viewer !== libViewer() && navigator.onLine) { log('INFO', 'Library is another account\'s — reading yours…'); await refreshLibrary().catch(() => {}); }
  lit(3);
  Src.likeArrived();
  Radio.register();
  Pod.register();
  restoreState();
  if (missed) Again.need('library');
  // Downloads interrupted by closing the app resume now.
  const pendingDl = LS.get(K.dlQueue, []).filter(r => L.byRel.has(r));
  if (pendingDl.length && navigator.onLine) Off.enqueue(pendingDl);
  Connect.init(platform);
  Live.start();
  await Src.load();
  if (Taste.has()) Taste.loadRecs();
  Radio.load();
  Pod.load();
  TagEdit.check();
  loadApps();
}

// Only the library and the account, for the planet inside Axdio for Android (planet.html): the app plays the music.
async function bootLight(user) {
  const kept = U.token ? LS.get(K.userCache, null) : null;
  if (kept) applyUser(kept); else loadLocalUser();
  U.username = user;
  const cached = await readCachedLibrary();
  if (cached && Array.isArray(cached.library)) useLibrary(cached, 'local cache', () => {});
  await syncUser();
  const v = await api('/api/library/version').catch(() => null);
  if (!L.ready || (v && v.version !== cached.version)) await refreshLibrary();
  Src.load();
}

window.AX = {
  UI, IOS, STANDALONE, IOS_FX_NOTE, IOS_EDGE, IOS_DL_NOTE,
  byId, $$, esc, norm, clamp, fmt, nf, count, ic, EQB, debounce, uniq, now, setUse, collator, haptic, REDUCED, smooth, holdFocus, hashStr, rng, shuffled, pick, dayKey, weekKey, monthYear,
  LS, K, S, saveS, saveSSoon, AUDIO_CACHE, META_CACHE, streamUrl, playUrl, QUALITIES, streamQuality, setQuality, onCellular, SITE, feat, featOn, CREDIT, minPassword, pendingInvite, authGate,
  PH, coverUrl, img, tone, hexRgb, dominant, applyAccent, ACCENTS, setAccent, setThemeColor,
  L, Src, SongRadio, Autoplay, baseTitle, titlesSimilar, genreCompatibility, isLiked, likedAll, likedCount, refreshLibrary, relYear, relDate, sortName, DESKTOP, WINDOWS_APP_URL, appOffer, installApp, iosGuideHtml, iosGuideDue, iosGuideSeen, fileExt, buildLibrary, albumArtist, albumSource, albumOf, artistOf, creditParts, relatedArtists, topArtists, popular, radioIds, MIX, PALETTE, buildMixes, getMix, searchAll, LyrSearch,
  U, Profiles, Taste, api, signIn, signOut, finishSignIn, QuickSignIn, takeDiscordNote, takeLinkedNote, Linked, discordSignIn, discordLink, discordUnlink, discordFinish, discordButton, presenceInfo, presenceSetup, presenceOff, updateProfile, pickImage, squarePhoto, uploadAvatar, removeAvatar, changePassword, listSessions, revokeSession, exportMyData, deleteAccount, subsonicInfo, subsonicPassword, scrobbleInfo, connectListenBrainz, disconnectScrobbler, cacheUser, recordPlay, toggleLike, setLikedMany, toggleFollow, toggleSaveAlbum,
  addToPlaylist, removeFromPlaylist, reorderPlaylist, plCreate, plRename, plDelete, PlIO, PlFolders, PlSort, Hidden, Ratings, pushLibrary, pushPrefs, Collab, Live,
  Smart, Radio, Book, Pod, TagEdit, LyrSync, BOOK_SPEEDS, smartForm, smartFormInit, smartSummary, smartRuleText, fmtLong,
  RECENTS, touchRecent, recentTs, SEARCHES, rememberSearch, forgetSearch, clearSearches,
  Off, ring, dlBadge, dlChanged, updateDlButton, toggleCtxDownload, EQ_BANDS, EQ_PRESETS, EQ_OUTPUTS, eqLabel, FX, setBoost, toggleNormalize, toggleEq, setEqPreset, setEqBand, setEqOutput,
  SIGNOUT, HOME_CARDS, homeCards, Explore, audio, D, P, CTX, SM, WV, makeCtx, setPartyHook, regCtx, curTrack, ctxPlaying, isPlaying, buildOrder, shuffleOrder, playCtx, playTrackAlone, playSearchTrack, load, play, pause, togglePlay, shuffleAll, next, prev,
  setShuffle, cycleRepeat, addToQueue, upcoming, queueSongs, queueSongsName, queueJump, ctxJump, queueRemove, queueMove, queueClear, QueueHistory, seek, setVolume, toggleMute, applyVolume, stageTrack,
  SL, setSleep, sleepLabel, saveState, trackChanged, refreshLike, updatePlayButtons, updateModes, syncMediaSession,
  LY, lyMsg, syncLyrics, Connect, Remote, volNow, mutedNow, curTime, share, shareId, trackLink, albumLink, artistLink, setOnline,
  avatarHtml, libItems, libWithFolders, itPlFolder, itAlbum, itArtist, itPlaylist, itCollab, itSmart, itSearchPl, itLiked, itDownloads, itRadio, itStation, itBooks, itBook, itPodcasts, itPodcast, Browse, albumsCover, itGenre, itDecade, itFolder, itMix, itFromKey, searchItem, itemIds, itemCtx, plCover, PlCovers, mixCover, emptyHtml, COMP_RE, chunkRender, dragSort,
  boot, bootLight,
};
window.Axdio = window.AX;   // debug handle kept from the first mobile release
})();
