/* Axdio — The planet: where everything grows. Worked out from the baked maps by rule and the numbers of a cell alone, so it's
   the same for everybody and nobody has to send or store it. Little by little: every function here is a generator that rests
   after a few plants (the caller watches the clock), and reads the ground's own arrays, so there's no second copy in a worker.
   Trees (kinds with room) stand on a jittered grid; where two would share the room of their crowns the stronger one stays. Small things come in drifts. */
import { R, FACES, hash, clamp, step3 } from '/web/app/planet/core/math.js';
import { KINDS } from '/web/app/planet/nature/species.js';
const N = 1024, S = N + 5, B = 513, M = 1025, SIDE = R * Math.PI / 2, Q = Math.PI / 4, { tan, sqrt, floor, min, max, cos, sin, abs, PI } = Math;
export const WOODS = 32, MEADS = 64, STEP = 5;             // cells along a face for trees (29 m) and for small things (15 m); trees that could stand along a cell
const BIO = ['meadow', 'forest', 'rock', 'snow', 'moon', 'gold', 'desert', 'shore'], TREES = [], SMALL = [];
KINDS.forEach((k, i) => { if (!k.grow) return; const g = { i, k, w: BIO.map(b => (k.grow[b] || 0)), up: k.up || [1.2, 400], steep: k.steep || .75, wet: k.wet, clump: k.clump ?? .5, scale: 1 / (k.drift || 40), size: k.size || [.8, 1.2], shapes: k.shapes || k.rock?.length || 1 }; (k.room ? TREES : SMALL).push(g); });
const f01 = h => (h >>> 0) / 4294967296, soft = t => t * t * (3 - 2 * t);
// Soft noise from 0 to 1, the same everywhere on every machine.
export function noise(x, y, z, s) { const i = floor(x), j = floor(y), k = floor(z), a = soft(x - i), b = soft(y - j), c = soft(z - k); let o = 0; for (let n = 0; n < 8; n++) { const u = n & 1, v = n >> 1 & 1, w = n >> 2; o += f01(hash(i + u, j + v, k + w, s)) * (u ? a : 1 - a) * (v ? b : 1 - b) * (w ? c : 1 - c); } return o; }
/* What the ground is like at a place on a face. */
export class Land {
  constructor(terrain, clear = []) { this.t = terrain; this.clear = clear; this.d = [0, 0, 0]; this.bio = new Float32Array(8); this.h = 0; this.sx = this.sy = 0; this.road = this.wet = this.open = this.free = 0; this.area = 1; }
  at(f, a, b, all = true) {
    const [n, r, u] = FACES[f], x = tan(a * Q), y = tan(b * Q), k = 1 / sqrt(1 + x * x + y * y), d = this.d; d[0] = (n.x + r.x * x + u.x * y) * k; d[1] = (n.y + r.y * x + u.y * y) * k; d[2] = (n.z + r.z * x + u.z * y) * k; this.area = (1 + x * x) * (1 + y * y) * k * k * k;       // how much land a step on the map covers here, 1 in the middle of a face
    const H = this.t.h; { const p = clamp((a * .5 + .5) * N + 2, 0, S - 2.001), q = clamp((b * .5 + .5) * N + 2, 0, S - 2.001), i = p | 0, j = q | 0, s = p - i, t = q - j, o = f * S * S + j * S + i, h0 = H[o], h1 = H[o + 1], h2 = H[o + S], h3 = H[o + S + 1]; this.h = ((h0 * (1 - s) + h1 * s) * (1 - t) + (h2 * (1 - s) + h3 * s) * t) / 100 - 100; const m = N / SIDE / 100; this.sx = ((h1 - h0) * (1 - t) + (h3 - h2) * t) * m; this.sy = ((h2 - h0) * (1 - s) + (h3 - h1) * s) * m; }
    if (!all) return this; const lerp4 = (A, W, o, x, y, c, st) => { const i = x | 0, j = y | 0, s = x - i, t = y - j, p = o + (j * W + i) * st + c, q = p + W * st; return ((A[p] * (1 - s) + A[p + st] * s) * (1 - t) + (A[q] * (1 - s) + A[q + st] * s) * t) / 255; };
    { const p = clamp((a * .5 + .5) * (B - 1), 0, B - 1.001), q = clamp((b * .5 + .5) * (B - 1), 0, B - 1.001), o = f * 2 * B * B * 4; for (let c = 0; c < 4; c++) { this.bio[c] = lerp4(this.t.bio, B, o, p, q, c, 4); this.bio[c + 4] = lerp4(this.t.bio, B, o + B * B * 4, p, q, c, 4); } }
    { const p = clamp((a * .5 + .5) * (M - 1), 0, M - 1.001), q = clamp((b * .5 + .5) * (M - 1), 0, M - 1.001), o = f * M * M * 4, m = this.t.m; this.road = lerp4(m, M, o, p, q, 0, 4); this.wet = lerp4(m, M, o, p, q, 1, 4); this.open = lerp4(m, M, o, p, q, 2, 4); this.free = lerp4(m, M, o, p, q, 3, 4); }
    for (const c of this.clear) if ((d[0] - c[0]) ** 2 + (d[1] - c[1]) ** 2 + (d[2] - c[2]) ** 2 < c[3]) { this.free = 0; break; } return this;
  }
  get steep() { return sqrt(this.sx * this.sx + this.sy * this.sy); }
}
// How much a kind likes it here: plants per 100 m².
function likes(g, L, crowd) { let w = 0; for (let i = 0; i < 8; i++) if (g.w[i]) w += g.w[i] * L.bio[i]; if (w < .0005) return 0; const h = L.h, u = g.up; if (h < u[0] || h > u[1]) return 0; w *= step3(u[0], u[0] + min(1.5, (u[1] - u[0]) * .2), h) * (1 - step3(u[1] - min(12, (u[1] - u[0]) * .25), u[1], h)) * (1 - step3(g.steep * .75, g.steep, L.steep)); if (g.wet !== undefined) w *= g.wet > 0 ? step3(g.wet * .3, g.wet, L.wet) : 1 - step3(.05, .3, L.wet); if (g.clump) { const p = L.d, s = R * g.scale, n = noise(p[0] * s, p[1] * s, p[2] * s, g.i + 50) * .72 + noise(p[0] * s * 2.7, p[1] * s * 2.7, p[2] * s * 2.7, g.i + 90) * .28; w *= (1 - g.clump) + g.clump * step3(.42, .66, n) * 2.2; } return w * crowd; }
const _e = [0, 0, 0], cross = (a, b, o) => { o[0] = a[1] * b[2] - a[2] * b[1]; o[1] = a[2] * b[0] - a[0] * b[2]; o[2] = a[0] * b[1] - a[1] * b[0]; return o; }, _Y = [0, 1, 0], _X = [1, 0, 0], _f = [0, 0, 0], _Z = [0, 0, 0], _g = [0, 0, 0];
/* Collects what grows in a cell, sorted by model at the end. */
class Bed {
  constructor() { this.list = []; }
  // tilt: how far it follows the slope.
  put(L, f, g, shape, size, h, tilt, sink) {
    const d = L.d, a = f01(hash(h, 11)) * PI * 2, q = this.list; cross(abs(d[1]) < .9 ? _Y : _X, d, _e); const l = 1 / Math.hypot(..._e); for (let i = 0; i < 3; i++) _e[i] *= l; cross(d, _e, _f); const c = cos(a), s = sin(a), x = [_e[0] * c + _f[0] * s, _e[1] * c + _f[1] * s, _e[2] * c + _f[2] * s]; cross(x, d, _Z);
    const r = FACES[f][1], u = FACES[f][2]; for (let i = 0; i < 3; i++) _g[i] = -(L.sx * 'xyz'.split('').map(k => r[k])[i] + L.sy * 'xyz'.split('').map(k => u[k])[i]); const wob = g.k.wobble ?? .05, lx = (x[0] * _g[0] + x[1] * _g[1] + x[2] * _g[2]) * tilt + (f01(hash(h, 12)) - .5) * 2 * wob, lz = (_Z[0] * _g[0] + _Z[1] * _g[1] + _Z[2] * _g[2]) * tilt + (f01(hash(h, 13)) - .5) * 2 * wob, by = v => clamp(floor((v / 1.2 * .5 + .5) * 255 + .5), 0, 255);
    const b = L.bio, own = b[0] + b[1] + b[2], fix = b[3] > max(b[5], .3) ? 255 : b[5] > .3 ? 170 : 85, rad = R + L.h - sink;
    q.push([g.i * 8 + shape, d[0] * rad, d[1] * rad, d[2] * rad, size, a / PI / 2 * 255, by(lx), by(lz), f01(hash(h, 14)) * 255, clamp(own * 1.4 - .2) * 255, fix, clamp(b[3] * 1.3 + step3(100, 126, L.h) * .9) * 255, 0]);
  }
  // { runs: [[row, shape, first, count] ...], here, how, d: middle, r, h } or null when nothing grows.
  done() {
    const q = this.list; if (!q.length) return null; q.sort((a, b) => a[0] - b[0]); const n = q.length, here = new Float32Array(n * 4), how = new Uint8Array(n * 8), runs = [], m = [0, 0, 0]; let r = 0;
    for (let i = 0; i < n; i++) { const p = q[i]; for (let k = 0; k < 4; k++) here[i * 4 + k] = p[k + 1]; for (let k = 0; k < 8; k++) how[i * 8 + k] = p[k + 5]; for (let k = 0; k < 3; k++) m[k] += p[k + 1] / n; const l = runs.at(-1), row = p[0] >> 3, sh = p[0] & 7; if (l && l[0] === row && l[1] === sh) l[3]++; else runs.push([row, sh, i, 1]); }
    let tall = 0; for (const p of q) { const k = KINDS[p[0] >> 3]; r = max(r, Math.hypot(p[1] - m[0], p[2] - m[1], p[3] - m[2]) + max(k.room || 0, k.high * .5) * p[4]); tall = max(tall, k.high * p[4]); } const l = Math.hypot(...m); return { runs, here, how, d: m.map(v => v / l), h: l - R + tall * .4, r, tall };
  }
}
const spot = (cells, i, h) => (i + .5 + (f01(h) - .5) * .86) / cells * 2 - 1;
/* The trees of a cell (f, x, y of WOODS). */
export function* trees(L, f, x, y) {
  const n = STEP, all = WOODS * STEP, G = 2, w = n + G * 2, C = new Array(w * w), bed = new Bed(), cell = SIDE / all;
  for (let j = 0; j < w; j++) { for (let i = 0; i < w; i++) {
    const u = x * n + i - G, v = y * n + j - G; if (u < 0 || v < 0 || u >= all || v >= all) continue; const h = hash(f, u, v, 7), a = spot(all, u, hash(h, 1)), b = spot(all, v, hash(h, 2)); L.at(f, a, b); if (L.free < .5 || L.road > .12 || L.h < .5) continue;
    const per = L.area * cell * cell / 100; let sum = 0; const W = TREES.map(g => (sum += likes(g, L, per))); let p = f01(hash(h, 3)) * max(1, sum); const t = W.findIndex(q => p < q); if (t < 0) continue; const g = TREES[t], z = f01(hash(h, 4)), size = g.size[0] + (g.size[1] - g.size[0]) * z * z; if (L.road > .03 && g.k.room * size > 3) continue;
    C[j * w + i] = { g, h, a, b, size, room: g.k.room * size, rank: hash(h, 5) + size * 2e9 * (g.k.room > 4 ? 1 : .4), u, v };
  } yield; }
  for (let j = G; j < G + n; j++) for (let i = G; i < G + n; i++) { const c = C[j * w + i]; if (!c) continue; let ok = true; for (let q = -G; q <= G && ok; q++) for (let p = -G; p <= G; p++) { const o = C[(j + q) * w + i + p]; if (!o || o === c || o.rank <= c.rank) continue; const far = Math.hypot((c.a - o.a), (c.b - o.b)) * SIDE / 2; if (far < (c.room + o.room) * .5 * (c.g.k.close ?? .8)) { ok = false; break; } } if (!ok) continue; L.at(f, c.a, c.b); bed.put(L, f, c.g, hash(c.h, 6) % c.g.shapes, c.size, c.h, c.g.k.tilt ?? .12, c.g.k.rock ? c.size * .06 : .08 + min(.5, L.steep * (c.g.k.trunk || .2) * 1.2)); }
  return bed.done();
}
/* The small things of a cell (f, x, y of MEADS). many: how many places are tried. */
export function* small(L, f, x, y, many) {
  const bed = new Bed(), cell = SIDE / MEADS; let sum = 0;
  for (let i = 0; i < many; i++) {
    if (i % 24 === 23) yield; const h = hash(f, x, y, i, 21), a = (x + f01(hash(h, 1))) / MEADS * 2 - 1, b = (y + f01(hash(h, 2))) / MEADS * 2 - 1; L.at(f, a, b); if (L.free < .4 || L.road > .3) continue; const per = L.area * cell * cell / 100 / many; sum = 0;
    const W = SMALL.map(g => (sum += likes(g, L, per))), p = f01(hash(h, 3)) * max(1, sum), t = W.findIndex(q => p < q); if (t < 0) continue; const g = SMALL[t], z = f01(hash(h, 4)); bed.put(L, f, g, hash(h, 6) % g.shapes, g.size[0] + (g.size[1] - g.size[0]) * z, h, g.k.tilt ?? .7, g.k.sink ?? .03);
  }
  return bed.done();
}
