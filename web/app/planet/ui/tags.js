/* Axdio — The planet: names over people's heads, and what they say: in a bubble, or a big face. Only transforms change from
   one picture to the next, and never more than two dozen are there at once. */
import { V3, clamp } from '/web/app/planet/core/math.js';
import { el, text, toneOf } from '/web/app/planet/ui/dom.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
const MOST = 24, NEAR = 15, FAR = 40, _p = new V3(), _s = {};
export class Tags {
  constructor(hud) { this.hud = hud; this.w = hud.w; this.box = el('div.ph-tags', { set: { 'aria-hidden': true } }); this.all = new Map(); this.wait = 0; this.seen = []; }
  of(b) { let t = this.all.get(b.user); if (!t) { t = { b, e: el('div.ph-tag' + (b.mine ? '.me' : ''), { html: '<span><i></i></span>', set: { style: `--c:${toneOf(b.user)};opacity:0` } }), said: null, until: 0, o: 0 }; t.name = t.e.querySelector('i'); this.box.append(t.e); this.all.set(b.user, t); } t.b = b; return t; }
  // Somebody says something: text, or a big face that floats up.
  said(user, words, big) {
    const b = this.w.crowd?.all.get(user); if (!b || !words) return false; const t = this.of(b); t.said?.remove(); const e = t.said = el('div.ph-said' + (big ? '.big' : ''), { text: String(words).slice(0, 300) }); t.e.prepend(e); t.big = big; t.until = performance.now() + (big ? 3000 : clamp(2800 + words.length * 65, 3800, 12000)); t.out = false; this.wait = 0; t.wide = 0; t.dx = 0; return true;
  }
  hush(t) { if (!t.said || t.out) return; t.out = true; const e = t.said; e.classList.add('off'); setTimeout(() => { e.remove(); if (t.said === e) t.said = null; }, 260); }
  choose(now) {
    const l = this.w.crowd?.list || [], names = prefs.get('names'); this.seen.length = 0; for (const b of l) { if (b.hide && !b.mine) continue; const t = this.all.get(b.user), says = t && t.said && !t.out; if (b.mine ? !says : !(says || names && b.away < FAR + 4)) continue; if (this.seen.length >= MOST) break; const x = this.of(b); if (!b.mine) text(x.name, this.w.name(b.user)); this.seen.push(x); } for (const [u, t] of this.all) { if (t.until && now > t.until) { t.until = 0; this.hush(t); } if (!this.seen.includes(t)) { if (t.o) { t.o = 0; t.e.style.opacity = 0; } if (!this.w.crowd.all.has(u)) { t.e.remove(); this.all.delete(u); } } } this.seen.forEach((t, i) => { const z = MOST - i; if (t.z !== z) { t.z = z; t.e.style.zIndex = z; } if (t.plain !== !names) { t.plain = !names; t.e.classList.toggle('nameless', !names); } });
  }
  frame(dt) {
    if ((this.wait -= dt) <= 0) { this.wait = .2; this.choose(performance.now()); } const w = this.w, covered = this.hud.covered; for (const t of this.seen) { const b = t.b; _p.copy(b.head).addScaledVector(b.d, .3); const s = w.screen(_p, _s), says = t.said && !t.out, far = says ? NEAR * 2.4 : NEAR, last = says ? 90 : FAR; let o = s.ahead && !covered && !(b.mine && w.view?.first) ? clamp((last - s.far) / (last - far)) : 0; o = Math.round(o * 20) / 20; if (o !== t.o) { t.o = o; t.e.style.opacity = o; } if (!o) continue; const k = clamp(9 / s.far, says ? .8 : .66, 1); t.e.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-100%) scale(${k.toFixed(3)})`;
      if (says && !t.big) { const h = this.hud, half = (t.wide ||= t.said.offsetWidth) / 2 * k + 8 * h.u, dx = Math.round((clamp(s.x, h.L + half, Math.max(h.L + half, h.W - h.Rr - half)) - s.x) / k); if (dx !== t.dx) { t.dx = dx; const most = t.wide / 2 - 22 * h.u; t.said.style.translate = `${dx}px 0`; t.said.style.setProperty('--dx', `${clamp(-dx, -most, most)}px`); } } }
  }
}
