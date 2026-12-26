/* Axdio — The planet: water is heard where it is: the two nearest falls, the nearest bit of a river, and the surf along the
   nearest coast. Looked for a little at a time: one sees to water that's 50 m away long before one gets there. */
import * as T from '/web/app/planet/lib/three.js';
import { R, near } from '/web/app/planet/core/math.js';
const V3 = T.Vector3, { cos, min, sin, PI } = Math, RINGS = [10, 26, 55, 100], WAYS = 10, _d = new V3(), _s = new V3(), PART = 420;
export class Water {
  constructor(s) { this.s = s; this.pts = null; this.i = 0; this.best = 1e9; this.found = new V3(); this.wide = 4; this.k = 0; this.sum = new V3(); this.hits = 0; this.wait = 0; }
  read(map) {
    const p = this.pts = []; for (const r of map.rivers || []) for (const [x, y, z, h] of r.pts) p.push(x * (R + h), y * (R + h), z * (R + h), r.w); this.pts = new Float32Array(p); this.falls = (map.falls || []).map(f => ({ at: new V3(...f.d).normalize().multiplyScalar(R + f.foot + min(3, (f.top - f.foot) * .2)), big: min(1.25, .4 + (f.top - f.foot) * f.w / 90), loop: null })); this.river = this.s.loop('brook', { vol: 0 }); this.surf = this.s.loop('surf', { vol: 0 });
  }
  frame(dt, s) {
    const w = s.w; if (!this.pts) { if (w.map?.rivers) this.read(w.map); return; } const p = this.pts, me = s.ear, n = p.length; if (!n) return;
    for (let k = 0; k < PART; k += 4) { const x = p[this.i] - me.x, y = p[this.i + 1] - me.y, z = p[this.i + 2] - me.z, d = x * x + y * y + z * z; if (d < this.best) { this.best = d; this.found.set(p[this.i], p[this.i + 1], p[this.i + 2]); this.wide = p[this.i + 3]; } if ((this.i += 4) >= n) { this.i = 0; this.river.set({ at: this.found, vol: .35 + min(.6, this.wide * .08), rate: 1.12 - min(.3, this.wide * .03) }); this.best = 1e9; break; } }
    const f = this.falls[(this.fall = ((this.fall || 0) + 1) % this.falls.length)]; if (f) { const d = f.at.distanceTo(me); if (d < 200) f.loop ||= s.loop('fall', { at: f.at, vol: f.big, rate: 1.25 - f.big * .35 }); else if (f.loop) { f.loop.stop(); f.loop = null; } }
    // Round about in rings: where land turns into sea. The middle of all of it is where the waves come from.
    if ((this.wait -= dt) > 0) return; const h0 = w.walk.d, e = w.e.terrain, g = w.walk.f, a = (this.k % WAYS) / WAYS * PI * 2, r = RINGS[this.k / WAYS | 0]; near(h0, g, sin(a) * r, cos(a) * r, _d); const wet = e.height(_d) < 0; if (this.k === 0) { this.here = e.height(h0) < 0; } if (wet !== this.here) { this.sum.addScaledVector(_d, 1 / r); this.hits += 1 / r; }
    if (++this.k < WAYS * RINGS.length) return; this.k = 0; this.wait = .15; if (this.hits) { _s.copy(this.sum).normalize().multiplyScalar(R + .5); this.surf.set({ at: _s, vol: .75 }); } else this.surf.set({ vol: 0 }); this.sum.set(0, 0, 0); this.hits = 0;
  }
}
