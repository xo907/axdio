/* Axdio — The planet: the air one has left under water: a ring of bubbles next to the head. They pop one after the other. */
import { V3, clamp } from '/web/app/planet/core/math.js';
import { el } from '/web/app/planet/ui/dom.js';
const N = 10, LOW = 3, { sin, cos, PI, ceil } = Math, _p = new V3(), _s = {};
export class Breath {
  constructor(hud) { this.hud = hud; this.w = hud.w; this.n = N; this.box = el('div.ph-air', { set: { role: 'meter', 'aria-label': 'Air', 'aria-valuemin': 0, 'aria-valuemax': N }, html: Array.from({ length: N }, (_, i) => { const a = i / N * 2 * PI; return `<i style="--x:${sin(a).toFixed(3)};--y:${(-cos(a)).toFixed(3)}"></i>`; }).join('') }); this.dots = [...this.box.children]; }
  frame() {
    const w = this.w, m = w.walk, b = m.breath ?? 1, on = m.mode === 'dive' && b < 1 && !this.hud.covered; if (on !== this.on) { this.on = on; this.box.classList.toggle('on', on); } if (!on || !w.me?.head) return;
    const n = ceil(b * N - .001); if (n !== this.n) { if (n < this.n) this.hud.ui('bubble'); this.n = n; this.dots.forEach((d, i) => d.classList.toggle('gone', N - i > n)); this.box.classList.toggle('low', n <= LOW); this.box.setAttribute('aria-valuenow', n); if (n === LOW) this.hud.tell('Little air left'); }
    const h = this.hud, u = h.u, s = w.screen(_p.copy(w.me.head), _s), near = s.ahead && !w.view.first, k = clamp(6.5 / s.far, .8, 1.15), x = near ? clamp(s.x + 78 * u * k, 40 * u, h.W - 40 * u) : h.W / 2, y = near ? clamp(s.y - 16 * u, 90 * u, h.H - 60 * u) : h.H - h.B - 120 * u; this.box.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
  }
}
