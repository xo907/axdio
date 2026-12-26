/* Axdio — The planet: small helpers for the screen: elements, text, faces. */
import { hashText } from '/web/app/planet/core/math.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// An element: el('button.ph-go', { aria: 'Go on', html, on: { click } }).
export function el(kind, o = {}) {
  const [tag, ...names] = kind.split('.'), e = document.createElement(tag || 'div'); if (names.length) e.className = names.join(' '); if (tag === 'button') e.type = 'button';
  if (typeof o === 'string') { e.innerHTML = o; return e; } if (o.html != null) e.innerHTML = o.html; if (o.text != null) e.textContent = o.text; if (o.aria) e.setAttribute('aria-label', o.aria); if (o.hidden) e.hidden = true; for (const k in o.set || {}) e.setAttribute(k, o.set[k]); for (const k in o.on || {}) e.addEventListener(k, o.on[k]); return e;
}
export const text = (e, t) => { if (e.shown !== t) { e.shown = t; e.textContent = t; } };                     // only touches the page when it's something else
const TONES = ['#ff7a5c', '#ffcf70', '#5cc3bd', '#b9a2f2', '#93cf87', '#f59bbf', '#86b9f4', '#e9b689'];
export const toneOf = user => TONES[hashText(user) % TONES.length];                                              // everybody has a colour of their own
const first = name => ([...String(name || '?').trim()][0] || '?').toUpperCase();
// A round picture of somebody, or their first letter on their colour.
export const face = (user, name, avatar) => `<span class="ph-face" style="--c:${toneOf(user)}">${avatar ? `<img src="${esc(avatar)}" alt="" draggable="false">` : `<i>${esc(first(name))}</i>`}</span>`;
export const metres = m => (m < 1000 ? `${Math.max(0, Math.round(m))} m` : `${(m / 1000).toFixed(1)} km`);
export const minutes = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
// How a key or a button is called on the thing in one's hands.
const PADS = { use: 'X', jump: 'A', back: 'B', ride: 'Y', wheel: 'LB', photo: 'RB', map: 'Back', menu: 'Start', say: 'Left', chat: 'Left', run: 'RT' }, NAMES = { Escape: 'Esc', Space: 'Space', Enter: 'Enter', Slash: '?', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', Backquote: '`', Minus: '-', Equal: '+', Comma: ',', Period: '.', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export const keyName = code => NAMES[code] || String(code || '').replace(/^(Key|Digit|Numpad)/, '');
export const padName = what => PADS[what] || '';
export const cap = (label, more = '') => `<kbd class="ph-k${label.length > 1 ? ' w' : ''}${more ? ' ' + more : ''}">${esc(label)}</kbd>`;
