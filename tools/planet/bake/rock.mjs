/* Steep faces are rock, and rock has a build: beds of different hardness that lean the same way over a whole massif (hard ones
   stand as walls, soft ones wear back to ledges), ribs and gullies that run downhill, and joints that cut it all into blocks.
   Only heights change, by a few metres, and nothing near places, roads and water. */
import { R, V3, rng, clamp, lerp, step3, tangent } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { around } from './water.mjs';
const { min, max, abs, floor, hypot, sqrt } = Math;

// How free each sample is to change: 0 within 12 m of what has to stay, 1 from 20 m on.
export function freedom(grid, { h, wet, bed, road, bare, places }) {
  const { canon, off } = grid, free = grid.make().fill(1); let edge = []; const pin = L => { if (free[L] === 1) { free[L] = 0; edge.push(L); } };
  for (const p of places) around(grid, p.d, p.r + 1.3, pin); grid.each(L => { if (h[L] < .3 || road[L] > 0 || bare[L] > 0 || bed[L] || wet[L] > .02) pin(L); });
  for (let k = 1; k < 24; k++) { const next = [], f = step3(14, 24, k); for (const L of edge) for (const o of off) { const m = canon[L + o]; if (free[m] === 1) { free[m] = min(f, .9999); next.push(m); } } edge = next; }
  return grid.sync(free);
}
// The beds of one region: where each ends (metres across them) and how much of it is ledge; some don't show.
class Beds {
  constructor(seed, thin, thick, bare) { const r = rng(seed); this.e = [-900]; this.a = []; while (this.e.at(-1) < 900) { this.e.push(this.e.at(-1) + lerp(thin, thick, r() ** 1.4)); this.a.push(r() < bare ? 0 : lerp(.32, .56, r())); } this.look = new Uint16Array(3700); for (let q = 0, i = 0; q < 3700; q++) { while (this.e[i + 1] < q / 2 - 900) i++; this.look[q] = i; } this.i = 0; this.mean = (thin + thick) * .06; }
  // From a smooth face to steps: what to add at u. i: which bed it is.
  step(u) { let i = this.look[max(0, (u + 900) * 2 | 0)]; while (this.e[i + 1] < u) i++; this.i = i; const a = this.a[i]; if (!a) return this.mean; const T = this.e[i + 1] - this.e[i], t = (u - this.e[i]) / T; return (t < a ? t * .13 / a : .13 + .87 * (t - a) / (1 - a)) * T - t * T + this.mean; }
}
// By region: which way and how much the beds lean (height for each metre along x, y, z), how thick they are, how strong all of it is.
const LAND = [[[.12, .05, .14], 3, 7, .8], [[-.13, .1, .15], 3, 7, .8], [[.4, 0, -.47], 2.6, 7.5, 1], [[.2, .1, -.16], 3, 8, .5], [[-.2, .3, .1], 2.6, 6, .8], [[.08, .1, .1], 2.4, 6, .75], [[.01, .02, .01], 2.6, 5.4, .7], [[.16, -.1, .2], 2.4, 7, .85]].map(([lean, thin, thick, much], i) => ({ lean, much, small: new Beds(100 + i, thin, thick, .25), large: new Beds(200 + i, 12, 24, .1), j1: tangent(new V3(.7, .1 * i, .6), new V3(.2, 1, .1 * i)), j2: tangent(new V3(-.5, .2, .8 - .1 * i), new V3(1, .1, .3)) }));
const block = (a, b, c) => { let n = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483629); n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296 - .5; };
// Blocks between joints: each a little further out or in than the next.
const blocks = (s, t, bed) => { const i = floor(s), j = floor(t), u = step3(.36, .64, s - i), v = step3(.36, .64, t - j); return lerp(lerp(block(i, j, bed), block(i + 1, j, bed), u), lerp(block(i, j + 1, bed), block(i + 1, j + 1, bed), u), v); };
// broad: the shape of the land without its bumps, on a coarser grid (G); ribs and gullies follow its slopes.
export function rocks(g, [h, free, out, broad, ...reg], n, f) {
  const G = rocks.grid?.N === n ? rocks.grid : rocks.grid = new g.constructor(n), { W } = g, p = new V3(), q = new V3(), a = new V3(), b = new V3(), d = new V3();
  const down = o => { tangent(a.set(.3, .5, .8), o); b.crossVectors(o, a); const e = 5 / R, x = G.at(broad, d.copy(o).addScaledVector(a, e)) - G.at(broad, d.copy(o).addScaledVector(a, -e)), y = G.at(broad, d.copy(o).addScaledVector(b, e)) - G.at(broad, d.copy(o).addScaledVector(b, -e)); const m = hypot(x, y) || 1; return d.copy(a).multiplyScalar(-x / m).addScaledVector(b, -y / m); };
  g.each((L, x, y, z) => {
    const v = h[L], l = L % g.S; out[L] = v; if (!free[L] || v < .5) return; const steep = hypot((h[L + 1] - h[L - 1]) / (2 * g.len[0][l]), (h[L + W] - h[L - W]) / (2 * g.len[2][l])), wide = 6 / R; p.set(x, y, z);
    // How steep it is over some metres: a bump alone is no rock face.
    tangent(a.set(.3, .5, .8), p); b.crossVectors(p, a); const s1 = g.at(h, q.copy(p).addScaledVector(a, wide / 2)) - g.at(h, q.copy(p).addScaledVector(a, -wide / 2)), s2 = g.at(h, q.copy(p).addScaledVector(b, wide / 2)) - g.at(h, q.copy(p).addScaledVector(b, -wide / 2)), tan = min(1.9, hypot(s1, s2) / 6), k0 = step3(.6, .95, max(tan, min(steep, 1.2) * .85)); if (k0 < .01) return;
    let i = 0; for (let c = 1; c < 8; c++) if (reg[c][L] > reg[i][L]) i = c; const land = LAND[i], k = k0 * free[L] * land.much * step3(.35, .6, reg[i][L]); if (k < .01) return; x *= R; y *= R; z *= R;
    // Ribs: noise smeared out along the way water runs.
    let n1 = noise(x / 16, y / 16, z / 16), n2 = noise(x / 6.4, y / 6.4 + 9, z / 6.4), c2 = 1; for (const way of [1, -1]) { q.copy(p); for (let c = 1; c < 7; c++) { q.addScaledVector(down(q), way * 3 / R).normalize(); const X = q.x * R, Y = q.y * R, Z = q.z * R; n1 += noise(X / 16, Y / 16, Z / 16); if (c < 4) { n2 += noise(X / 6.4, Y / 6.4 + 9, Z / 6.4); c2++; } } }
    const rib = 1 - 2 * min(1, abs(n1 / 13) * 2.6), small = 1 - 2 * min(1, abs(n2 / c2) * 2); let r = v + tan * k * (2 * (rib - .25) + .7 * (small - .25));
    // Beds, large and small, a little folded; then the blocks.
    const lean = land.lean[0] * x + land.lean[1] * y + land.lean[2] * z + 2.4 * noise(x / 41, y / 41, z / 41) + .7 * noise(x / 12, y / 12, z / 12), show = step3(-.7, .1, noise(x / 27, y / 27 + 3, z / 27)); r += k * .6 * land.large.step(r + lean); r += k * .9 * show * land.small.step(r + lean);
    const w = 1.1 * noise(x / 9, y / 9, z / 9); r += k * tan * 1.5 * blocks((land.j1.x * x + land.j1.y * y + land.j1.z * z + w) / 4.7, (land.j2.x * x + land.j2.y * y + land.j2.z * z - w) / 5.6, land.small.i);
    out[L] = max(.5, v + clamp(r - v, -7, 7));
  }, f, f + 1);
}
