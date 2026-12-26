/* Axdio — The planet: titles: where one has come to, an instrument that wakes, a chapter that's done. One after the other; a line
   like a record's groove draws itself under them, and each land has a groove of its own. */
import { el, esc } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
const LONG = { region: 4.6, place: 2.8, wake: 6, done: 4.6 }, RANK = { wake: 3, done: 2, region: 1, place: 0 }, { sin, exp, PI, abs, max } = Math;
// How the eight lands swing: [waves, how high, where it's loudest ...].
const SWING = [[9, 12, .5], [6, 13, .34, .66], [17, 15, .5], [22, 6, .28, .5, .72], [4, 14, .4, .62], [7, 11, .3, .55, .8], [12, 17, .2, .5, .8], [5, 16, .25, .5, .75]];
export function groove(i = 0, wide = 560, tall = 40) { const [n, a, ...at] = SWING[(i % 8 + 8) % 8]; return [0, 1, 2].map(k => { let p = ''; for (let x = 0; x <= wide; x += 4) { const t = x / wide; let e = 0; for (const c of at) e = max(e, exp(-(((t - c) * (at.length > 1 ? 7.5 : 4.6)) ** 2))); e *= sin(PI * t) ** .5; const y = tall / 2 + (k - 1) * 5.5 * (tall / 40) + sin(t * n * 2 * PI + k * .55) * a * (tall / 40) * e * (1 - k * .2); p += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`; } return `<path pathLength="1" d="${p}"/>`; }).join(''); }
export class Titles {
  constructor(hud) { this.hud = hud; this.w = hud.w; this.box = el('div.ph-title', { set: { 'aria-hidden': true } }); this.line = []; this.now = null; this.t = 0; }
  /* { kind: 'region' | 'place' | 'wake' | 'done', title, text, colour, n, i: which land, long: seconds } */
  show(o) { const kind = LONG[o.kind] ? o.kind : 'region', x = { ...o, kind, since: performance.now() }; if (kind === 'place' || kind === 'region') this.line = this.line.filter(y => y.kind !== kind); this.line.push(x); this.line.sort((a, b) => RANK[b.kind] - RANK[a.kind]); if (this.now && RANK[kind] > RANK[this.now.kind]) this.t = Math.min(this.t, .3); }
  draw(o) {
    const badge = o.kind === 'done' ? `<span class="badge">${icon('check')}${o.n ? `Chapter ${o.n}` : o.n === 0 ? 'Prologue' : 'Story'}</span>` : '', b = this.box; b.className = 'ph-title ' + o.kind; b.style.setProperty('--c', o.colour || (o.kind === 'done' ? 'var(--honey)' : 'var(--coral)')); const small = o.kind === 'place'; b.innerHTML = `${badge}<h2>${esc(o.title)}</h2><svg class="groove" viewBox="0 0 ${small ? 240 : 560} ${small ? 22 : 40}" preserveAspectRatio="none">${groove(o.i || 0, small ? 240 : 560, small ? 22 : 40)}</svg>${o.text ? `<p>${esc(o.text)}</p>` : ''}`; void b.offsetWidth; b.classList.add('on'); this.hud.el.toggleAttribute('data-title', true); this.hud.ui(o.kind === 'place' ? 'place' : 'title'); this.hud.tell(o.text ? `${o.title}. ${o.text}` : o.title);
  }
  frame(dt) {
    if (this.now) { if ((this.t -= dt) > 0) return; this.box.classList.replace('on', 'off'); this.hud.el.toggleAttribute('data-title', false); this.now = null; this.t = .75; return; } if (this.t > 0) { this.t -= dt; return; }
    const o = this.line[0]; if (!o || (o.kind !== 'wake' && (this.w.still || this.hud.covered))) return; this.line.shift(); if (o.kind === 'place' && performance.now() - o.since > 9000) return; this.now = o; this.t = o.long || LONG[o.kind]; this.draw(o);
  }
}
