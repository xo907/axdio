/* Axdio — The planet: finding one's way: what to do next in one line, marks on the picture where that is, and a compass
   made of the dots on a turntable's edge, with the quest, friends and the pin from the map on it. */
import { R, V3, heading, dist, clamp } from '/web/app/planet/core/math.js';
import { el, text, face, toneOf, metres } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
const { atan2, abs, min, max, hypot, PI } = Math, DEG = 180 / PI, WIDE = 62, DOTS = 20, PER = 2.6, SHOWS = 9, _t = new V3(), _r = new V3(), _s = {}, RING = 2 * PI * 17;     // WIDE: degrees to each side; PER: u for a degree; SHOWS: seconds in full
class Mark {
  constructor(way, cls, colour, sign) { this.p = new V3(); this.on = false; this.way = way; this.e = el('div.ph-mark' + (cls ? '.' + cls : ''), { html: `<div class="to"></div><div class="pt">${sign}</div><small></small>`, set: { style: `--c:${colour}`, 'aria-hidden': true } }); [this.to, this.pt, this.m] = this.e.children; way.hud.el.insertBefore(this.e, way.hud.askEl); }
  // Where it is on the screen: over the thing itself, or at the edge with an arrow.
  frame(show, far) {
    const h = this.way.hud, w = h.w; if (show !== this.shown) { this.shown = show; this.e.classList.toggle('on', show); } if (!show) return; const s = w.screen(this.p, _s), W = h.W, H = h.H, u = h.u, x0 = h.L + 34 * u, x1 = W - h.Rr - 34 * u, y0 = h.T + 104 * u, y1 = H - h.B - 104 * u; let x = s.x, y = s.y, edge = false; if (!s.ahead || x < x0 || x > x1 || y < y0 || y > y1) { let dx = x - W / 2, dy = y - H / 2; if (!s.ahead) { dx = -dx; dy = abs(dy) + H * .3; } const k = min(abs((dx > 0 ? x1 - W / 2 : W / 2 - x0) / (dx || 1e-3)), abs((dy > 0 ? y1 - H / 2 : H / 2 - y0) / (dy || 1e-3))); edge = !s.ahead || k < 1; if (edge) { x = W / 2 + dx * k; y = H / 2 + dy * k; const a = atan2(dy, dx); this.to.style.transform = `rotate(${a.toFixed(3)}rad)`; } }
    if (edge !== this.edge) { this.edge = edge; this.e.classList.toggle('edge', edge); } this.e.style.transform = `translate3d(${x.toFixed(1)}px,${(y - (edge ? 0 : 20 * u)).toFixed(1)}px,0) translate(-50%,-50%)`; if (!edge) text(this.m, metres(far));
  }
}
export class Way {
  constructor(hud) {
    this.hud = hud; this.w = hud.w; this.q = null; this.wait = 0; this.full = 0; this.far = null; this.pins = new Map(); this.box = el('button.ph-quest.ph-plate', { aria: 'What to do next', html: `<span class="ph-dial"><svg class="ring" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/><circle class="on" cx="20" cy="20" r="17"/></svg><span class="sign"></span></span><span class="tx"><b></b><p><span></span> <em></em></p></span><span class="m"></span>`, on: { click: () => this.tap() } });
    this.sign = this.box.querySelector('.sign'); this.ring = this.box.querySelector('.ring .on'); this.ring.style.strokeDasharray = RING; this.title = this.box.querySelector('b'); this.sayEl = this.box.querySelector('p span'); this.count = this.box.querySelector('em'); this.m = this.box.querySelector('.m'); this.strip = el('div.ph-way', { html: '<div class="band"><div class="dots"></div></div>', set: { 'aria-hidden': true } }); this.dots = this.strip.querySelector('.dots');
  }
  open() { this.quest = new Mark(this, '', 'var(--honey)', icon('note')); this.pin = new Mark(this, 'pin', 'var(--coral)', icon('flag')); }
  // The quest's line. o as in story/story.js: { id, title, kind, say, n, of, at(), far() }.
  set(o) { const was = this.q; this.q = o; this.wait = 0; this.box.classList.toggle('on', !!o); if (!o) { this.quest.on = false; this.shows(0); return; } this.box.classList.toggle('side', o.kind === 'side'); this.quest.e.style.setProperty('--c', o.kind === 'side' ? 'var(--sea)' : 'var(--honey)'); this.sign.innerHTML = this.quest.pt.innerHTML = icon(o.kind === 'side' ? 'star' : 'note'); this.key = null; if (was?.id !== o.id) { this.box.classList.remove('new'); void this.box.offsetWidth; this.box.classList.add('new'); } this.look(); }
  tap() { if (this.small) this.shows(SHOWS); else if (!this.hud.does('quests')) this.shows(0); }
  shows(s) { this.full = s; const small = s <= 0; if (small !== this.small) { this.small = small; this.box.classList.toggle('small', small); } const line = !small && !!this.q; if (line !== this.line) { this.line = line; this.hud.el.toggleAttribute('data-line', line); } }
  // Five times a second: what it says, how far, who else is about.
  look() {
    const q = this.q, w = this.w; if (q) { const say = q.say || '', n = q.of ? q.n || 0 : 0, key = `${q.id}|${say}|${n}`; if (key !== this.key) { const told = this.told !== say; this.key = key; text(this.title, q.title || ''); text(this.sayEl, say); text(this.count, q.of > 1 ? `${n} of ${q.of}` : ''); this.box.classList.toggle('on', !!say); this.ring.style.strokeDashoffset = RING * (1 - (q.of ? n / q.of : 0)); this.shows(max(this.full, told ? SHOWS : 3.5)); if (told) { this.told = say; if (say) this.hud.tell(`${q.title}: ${say}`); } }
      let p = null; try { p = q.at?.(); this.far = q.far?.() ?? null; } catch { p = null; } this.quest.on = !!p && !!say; if (p) { this.quest.p.copy(p); this.quest.d = (this.quest.d || new V3()).copy(p).normalize(); if (this.far == null) this.far = dist(this.quest.d, w.walk.d); } else this.far = null; text(this.m, this.far == null ? (q.of > 1 ? `${n}/${q.of}` : '') : metres(this.far)); }
    // On the compass: the quest, the pin, friends (nearest first, twelve at most).
    const want = new Map(); if (this.quest.on && this.far > 3) want.set('quest', [this.quest.d, `var(--${q.kind === 'side' ? 'sea' : 'honey'})`, () => icon(q.kind === 'side' ? 'star' : 'note')]); if (this.pin.on) want.set('pin', [this.pin.d, 'var(--coral)', () => icon('flag')]); let n = 0; for (const b of w.crowd?.list || []) if (!b.mine && !b.hide && n < 12) { n++; want.set('u:' + b.user, [b.d, toneOf(b.user), () => { const m = this.hud.member(b.user); return face(b.user, m?.display_name || b.user, m?.avatar); }]); }
    for (const [k, x] of this.pins) if (!want.has(k)) { x.e.remove(); this.pins.delete(k); } for (const [k, [d, c, html]] of want) { let x = this.pins.get(k); if (!x) { x = { e: el('div.pin', { html: html(), set: { style: `--c:${c};z-index:${k === 'quest' ? 3 : k === 'pin' ? 2 : 1}` } }) }; this.strip.append(x.e); this.pins.set(k, x); } x.d = d; }
    const show = this.pins.size > 0 && prefs.get('compass') && !w.busy; if (show !== this.strips) { this.strips = show; this.strip.classList.toggle('on', show); }
  }
  // The pin one sets on the map: { d, h } or null.
  put(o) { const p = this.pin; p.on = !!o; if (o) { p.d = (p.d || new V3()).copy(o.d); p.p.copy(o.d).multiplyScalar(R + (o.h || 0) + 2); p.name = o.name; p.after = o.then; } this.wait = 0; }
  frame(dt) {
    const w = this.w; if (this.full > 0 && (this.full -= dt) <= 0) this.shows(0); if ((this.wait -= dt) <= 0) { this.wait = .2; this.look(); } const free = !w.busy && !this.hud.covered; this.quest.frame(this.quest.on && free && this.far > 4.5, this.far); let far = 0; if (this.pin.on) { far = dist(this.pin.d, w.walk.d); if (far < 5) { const go = this.pin.after, name = this.pin.name; this.put(null); if (go) go(); else this.hud.toast(name ? `Here it is: ${name}` : 'You are there'); } } this.pin.frame(this.pin.on && free, far);
    if (!this.strips) return; const d = w.walk.d, f = w.view.f, u = this.hud.u; _r.crossVectors(f, d); const turn = heading(d, f) * DEG * PER; this.dots.style.transform = `translate3d(${((turn % DOTS + DOTS) % DOTS * u - DOTS * u * .5).toFixed(1)}px,0,0)`;
    for (const x of this.pins.values()) { _t.copy(x.d).addScaledVector(d, -x.d.dot(d)); const a = atan2(_t.dot(_r), _t.dot(f)) * DEG, k = clamp(a, -WIDE, WIDE), out = abs(a) > WIDE; x.e.style.transform = `translate3d(${(k * PER * u).toFixed(1)}px,0,0) scale(${out ? .74 : 1})`; if (out !== x.out) { x.out = out; x.e.style.opacity = out ? .72 : 1; } }
  }
}
