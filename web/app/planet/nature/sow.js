/* Axdio — The planet: where everything grows. Worked out from the baked maps by rule and the numbers of a cell alone, so it's
   the same for everybody and nobody has to send or store it. Little by little: every function here is a generator that rests
   after a few plants (the caller watches the clock), and reads the ground's own arrays, so there's no second copy in a worker.
   Trees (kinds with room) stand on a jittered grid; where two would share the room of their crowns the stronger one stays. Small things come in drifts. */
import { R, FACES, V3, hash, clamp, step3, near, toFace } from '/web/app/planet/core/math.js';
import { KINDS } from '/web/app/planet/nature/species.js';
const N = 1024, S = N + 5, B = 513, M = 1025, SIDE = R * Math.PI / 2, Q = Math.PI / 4, { tan, sqrt, floor, min, max, cos, sin, abs, PI } = Math;
export const WOODS = 32, MEADS = 64, STEP = 5;             // cells along a face for trees (29 m) and for small things (15 m); trees that could stand along a cell
const BIO = ['meadow', 'forest', 'rock', 'snow', 'moon', 'gold', 'desert', 'shore'], TREES = [], SMALL = [];
KINDS.forEach((k, i) => { if (!k.grow) return; const g = { i, k, seed: k.patch ? 300 + k.patch : hash(k.key.length, k.key.charCodeAt(0), k.key.charCodeAt(1), k.key.charCodeAt(2)) & 255, w: BIO.map(b => (k.grow[b] || 0)), mesa: k.grow.mesa || 0, up: k.up || [1.2, 400], steep: k.steep || .75, wet: k.wet, clump: k.clump ?? .5, scale: 1 / (k.drift || 40), size: k.size || [.8, 1.2], shapes: k.shapes || k.rock?.length || 1 }; (k.room ? TREES : SMALL).push(g); });
const BY = Object.fromEntries([...TREES, ...SMALL].map(g => [g.k.key, g]));
const f01 = h => (h >>> 0) / 4294967296, soft = t => t * t * (3 - 2 * t);
// Soft noise from 0 to 1, the same everywhere on every machine.
export function noise(x, y, z, s) { const i = floor(x), j = floor(y), k = floor(z), a = soft(x - i), b = soft(y - j), c = soft(z - k); let o = 0; for (let n = 0; n < 8; n++) { const u = n & 1, v = n >> 1 & 1, w = n >> 2; o += f01(hash(i + u, j + v, k + w, s)) * (u ? a : 1 - a) * (v ? b : 1 - b) * (w ? c : 1 - c); } return o; }
/* What the ground is like at a place on a face. */
export class Land {
  constructor(terrain, keep = []) { this.t = terrain; this.keep = keep; this.own = new Map(); this.views = []; this.d = [0, 0, 0]; this.bio = new Float32Array(8); this.h = 0; this.sx = this.sy = 0; this.road = this.wet = this.open = this.free = 0; this.wild = this.night = false; this.arid = 0; this.area = 1; }
  at(f, a, b, all = true) {
    const [n, r, u] = FACES[f], x = tan(a * Q), y = tan(b * Q), k = 1 / sqrt(1 + x * x + y * y), d = this.d; d[0] = (n.x + r.x * x + u.x * y) * k; d[1] = (n.y + r.y * x + u.y * y) * k; d[2] = (n.z + r.z * x + u.z * y) * k; this.area = (1 + x * x) * (1 + y * y) * k * k * k;       // how much land a step on the map covers here, 1 in the middle of a face
    const H = this.t.h; { const p = clamp((a * .5 + .5) * N + 2, 0, S - 2.001), q = clamp((b * .5 + .5) * N + 2, 0, S - 2.001), i = p | 0, j = q | 0, s = p - i, t = q - j, o = f * S * S + j * S + i, h0 = H[o], h1 = H[o + 1], h2 = H[o + S], h3 = H[o + S + 1]; this.h = ((h0 * (1 - s) + h1 * s) * (1 - t) + (h2 * (1 - s) + h3 * s) * t) / 100 - 100; const m = N / SIDE / 100; this.sx = ((h1 - h0) * (1 - t) + (h3 - h2) * t) * m; this.sy = ((h2 - h0) * (1 - s) + (h3 - h1) * s) * m; }
    if (!all) return this; const lerp4 = (A, W, o, x, y, c, st) => { const i = x | 0, j = y | 0, s = x - i, t = y - j, p = o + (j * W + i) * st + c, q = p + W * st; return ((A[p] * (1 - s) + A[p + st] * s) * (1 - t) + (A[q] * (1 - s) + A[q + st] * s) * t) / 255; };
    { const p = clamp((a * .5 + .5) * (B - 1), 0, B - 1.001), q = clamp((b * .5 + .5) * (B - 1), 0, B - 1.001), o = f * 2 * B * B * 4; for (let c = 0; c < 4; c++) { this.bio[c] = lerp4(this.t.bio, B, o, p, q, c, 4); this.bio[c + 4] = lerp4(this.t.bio, B, o + B * B * 4, p, q, c, 4); } }
    { const p = clamp((a * .5 + .5) * (M - 1), 0, M - 1.001), q = clamp((b * .5 + .5) * (M - 1), 0, M - 1.001), o = f * M * M * 4, m = this.t.m; this.road = lerp4(m, M, o, p, q, 0, 4); this.wet = lerp4(m, M, o, p, q, 1, 4); this.open = lerp4(m, M, o, p, q, 2, 4); const w = lerp4(m, M, o, p, q, 3, 4) * 2 - 1; this.wild = w > -.05; this.free = this.h < 0 && this.wild ? 1 : max(0, w); } return this;       // below 0: something built, 0: grass only, above it: how well big plants like it (core/groundwork.js); the sea has none of that. wild: nothing built, so what holds on to bare rock may be here
  }
  // What lies round a cell (100 m each way): bare rock carries what suits the land below it, mesas aren't alpine.
  round(f, a, b) {
    const t = this.t.bio, o = f * 2 * B * B * 4, s = _s.fill(0); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const p = o + (floor(clamp((b + j * .11) * .5 + .5) * (B - 1) + .5) * B + floor(clamp((a + i * .11) * .5 + .5) * (B - 1) + .5)) * 4; for (let c = 0; c < 4; c++) { s[c] += t[p + c]; s[c + 4] += t[p + B * B * 4 + c]; } }
    const all = s[0] + s[1] + s[3] + s[4] + s[5] + s[6] + s[7] * .5 + .01; this.arid = step3(.25, .55, (s[6] + s[5] * .7) / all); this.night = s[4] / all > .5; return this;
  }
  // Trees that places have in them: places: [{ d, f, plants: [[kind, x, z (metres in the place's frame), size] ...] } ...]. They stand whether the ground is free or not.
  plant(places) { for (const p of places) for (const [key, x, z, size = 1] of p.plants || []) { const g = BY[key]; if (!g) continue; const [f, a, b] = toFace(near(new V3(...p.d), new V3(...p.f), x, z)), at = v => min(WOODS - 1, floor((v * .5 + .5) * WOODS)), id = (f * WOODS + at(b)) * WOODS + at(a); if (!this.own.has(id)) this.own.set(id, []); this.own.get(id).push({ g, a, b, size, h: hash(f, floor(a * 1e5), floor(b * 1e5), 91) }); } }
  // Is there a path within m metres?
  path(f, a, b, m) { const k = m / SIDE * 2, t = this.t.m, o = f * M * M * 4; for (let i = 0; i < 4; i++) { const x = floor(clamp((a + (i & 1 ? k : -k)) * .5 + .5) * (M - 1) + .5), y = floor(clamp((b + (i & 2 ? k : -k)) * .5 + .5) * (M - 1) + .5); if (t[o + (y * M + x) * 4] > 24) return true; } return false; }
  // Landmarks are seen from the way that leads to them: no trees round them, nor in a wedge in front. list: [d, f, metres round it, how far ahead].
  lookouts(list) { this.views = list.map(([d, f, r, long]) => [...d, ...f, r / R, long / R]); }
  hides() { const d = this.d; for (const v of this.views) { const c = d[0] * v[0] + d[1] * v[1] + d[2] * v[2]; if (c < .97) continue; const x = d[0] - v[0] * c, y = d[1] - v[1] * c, z = d[2] - v[2] * c, l = sqrt(x * x + y * y + z * z); if (l < v[6] || l < v[7] && x * v[3] + y * v[4] + z * v[5] > l * .955) return true; } return false; }
  // Is this a spot to keep free: a view, something to find, the middle of a place? keep: [x, y, z, metres for big things].
  kept(big) { if (big && this.hides()) return true; const d = this.d; for (const k of this.keep) { const x = d[0] - k[0], y = d[1] - k[1], z = d[2] - k[2], r = (big ? k[3] : 1.5) / R; if (x * x + y * y + z * z < r * r) return true; } return false; }
  get steep() { return sqrt(this.sx * this.sx + this.sy * this.sy); }
}
// How much a kind likes it here: plants per 100 m².
const _s = new Float32Array(8);
function likes(g, L, crowd) { let w = 0; for (let i = 0; i < 8; i++) if (L.bio[i] > .28) { const v = i === 2 ? L.arid * g.mesa + (1 - L.arid) * g.w[L.night ? 4 : 2] : g.w[i]; if (v) w += v * step3(.28, .7, L.bio[i]); } if (w < .0005) return 0;       // only where their own land has the say: no lone red maple in the snow
   const h = L.h, u = g.up; if (h < u[0] || h > u[1]) return 0; w *= step3(u[0], u[0] + min(1.5, (u[1] - u[0]) * .2), h) * (1 - step3(u[1] - min(12, (u[1] - u[0]) * .25), u[1], h)) * (1 - step3(g.steep * .75, g.steep, L.steep)); if (g.wet !== undefined) w *= g.wet > 0 ? step3(g.wet * .3, g.wet, L.wet) : 1 - step3(.05, .3, L.wet); if (g.k.least && L.steep < g.k.least) return 0; if (g.k.scree) w *= .35 + 2.4 * step3(.22, .5, L.steep);
  if (g.clump) { const p = L.d, s = R * g.scale, n = noise(p[0] * s, p[1] * s, p[2] * s, g.seed) * .72 + noise(p[0] * s * 2.7, p[1] * s * 2.7, p[2] * s * 2.7, g.seed + 400) * .28; w *= (1 - g.clump) + g.clump * step3(.42, .66, n) * 2.2; } return w * crowd; }
// How far below the next row it is here (kinds with layers stand in rows along the same height, m metres apart).
const off = (L, m) => { const p = L.d, y = L.h + 3.5 * noise(p[0] * 9, p[1] * 9, p[2] * 9, 77); return floor(y / m + .5) * m - y; };
const _e = [0, 0, 0], cross = (a, b, o) => { o[0] = a[1] * b[2] - a[2] * b[1]; o[1] = a[2] * b[0] - a[0] * b[2]; o[2] = a[0] * b[1] - a[1] * b[0]; return o; }, _Y = [0, 1, 0], _X = [1, 0, 0], _f = [0, 0, 0], _Z = [0, 0, 0], _g = [0, 0, 0];
/* Collects what grows in a cell, sorted by model at the end. */
class Bed {
  constructor() { this.list = []; }
  // tilt: how far it follows the slope.
  put(L, f, g, shape, size, h, tilt, sink) {
    if (g.up[1] < 0) { size = min(size, (-.4 - L.h) / (g.k.tall?.[shape] || g.k.high * 1.3)); if (size < .16) return; }       // what lives in the sea stays under water
    const d = L.d, q = this.list; let a = g.k.turn === undefined ? f01(hash(h, 11)) * PI * 2 : g.k.turn + (f01(hash(h, 11)) - .5) * .5 + PI; cross(abs(d[1]) < .9 ? _Y : _X, d, _e); const l = 1 / Math.hypot(..._e); for (let i = 0; i < 3; i++) _e[i] *= l; cross(d, _e, _f); const c = cos(a), s = sin(a), x = [_e[0] * c + _f[0] * s, _e[1] * c + _f[1] * s, _e[2] * c + _f[2] * s]; cross(x, d, _Z);
    const r = FACES[f][1], u = FACES[f][2]; _g[0] = -(L.sx * r.x + L.sy * u.x); _g[1] = -(L.sx * r.y + L.sy * u.y); _g[2] = -(L.sx * r.z + L.sy * u.z); if (g.k.front) { const l = Math.hypot(_g[0], _g[1], _g[2]) || 1, w = [_g[0] / l, _g[1] / l, _g[2] / l]; cross(d, w, x); cross(x, d, _Z); a = Math.atan2(x[0] * _f[0] + x[1] * _f[1] + x[2] * _f[2], x[0] * _e[0] + x[1] * _e[1] + x[2] * _e[2]); if (a < 0) a += PI * 2; }       // its open back goes into the slope
    const wob = g.k.wobble ?? .05, lx = (x[0] * _g[0] + x[1] * _g[1] + x[2] * _g[2]) * tilt + (f01(hash(h, 12)) - .5) * 2 * wob, lz = (_Z[0] * _g[0] + _Z[1] * _g[1] + _Z[2] * _g[2]) * tilt + (f01(hash(h, 13)) - .5) * 2 * wob, by = v => clamp(floor((v / 1.2 * .5 + .5) * 255 + .5), 0, 255);
    const b = L.bio, own = b[0] + b[1] + b[2], fix = b[3] > max(b[5], .3) ? 255 : b[5] > .3 ? 170 : 85, rad = R + L.h - sink;
    q.push([g.i * 8 + shape, d[0] * rad, d[1] * rad, d[2] * rad, size, a / PI / 2 * 255, by(lx), by(lz), f01(hash(h, 14)) * 255, clamp(own * 1.4 - .2) * 255, fix, clamp(b[3] * 1.3 + step3(100, 126, L.h) * .9) * 255, clamp(b[6] * 1.4 + b[5] * .3 + b[7] * .2 + b[2] * L.arid) * 255]);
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
  const n = STEP, all = WOODS * STEP, G = 2, w = n + G * 2, C = new Array(w * w), bed = new Bed(), cell = SIDE / all; L.round(f, (x + .5) / WOODS * 2 - 1, (y + .5) / WOODS * 2 - 1);
  for (let j = 0; j < w; j++) { for (let i = 0; i < w; i++) {
    const u = x * n + i - G, v = y * n + j - G; if (u < 0 || v < 0 || u >= all || v >= all) continue; const h = hash(f, u, v, 7); let a = spot(all, u, hash(h, 1)), b = spot(all, v, hash(h, 2)); L.at(f, a, b); if ((L.free < .1 && !(L.wild && L.steep > .55)) || L.road > .12 || L.h < .2) continue;
    const land = L.area * cell * cell / 100, per = land * step3(.08, .62, L.free); let sum = 0; const W = TREES.map(g => (sum += likes(g, L, g.k.cliff ? land : per))); let p = f01(hash(h, 3)) * max(1, sum); const t = W.findIndex(q => p < q); if (t < 0) continue; const g = TREES[t]; if (g.k.layers) { const k = off(L, g.k.layers) / (L.steep * L.steep) / SIDE * 2, a1 = a + L.sx * k, b1 = b + L.sy * k; if (abs(a1) < 1 && abs(b1) < 1) { L.at(f, a1, b1); if (!L.wild || L.steep < g.k.least * .8) continue; a = a1; b = b1; } } const z = f01(hash(h, 4)), size = g.size[0] + (g.size[1] - g.size[0]) * z * z; if (L.kept(true) || L.path(f, a, b, g.k.trunk || g.k.rock ? 1.5 + min(2.5, g.k.room * size * .5) : 1.5)) continue;
    C[j * w + i] = { g, h, a, b, size, room: g.k.room * size, rank: hash(h, 5) + size * 2e9 * (g.k.room > 4 ? 1 : .4), u, v };
  } yield; }
  for (let j = G; j < G + n; j++) for (let i = G; i < G + n; i++) { const c = C[j * w + i]; if (!c) continue; let ok = true; for (let q = -G; q <= G && ok; q++) for (let p = -G; p <= G; p++) { const o = C[(j + q) * w + i + p]; if (!o || o === c || o.rank <= c.rank) continue; const far = Math.hypot((c.a - o.a), (c.b - o.b)) * SIDE / 2; if (far < (c.room + o.room) * .5 * (c.g.k.close ?? .8)) { ok = false; break; } } if (!ok) continue; L.at(f, c.a, c.b); bed.put(L, f, c.g, hash(c.h, 6) % c.g.shapes, c.size, c.h, c.g.k.tilt ?? .12, c.g.k.deep ? c.size * clamp(c.g.k.high - c.g.k.deep * .5 * L.steep, .8, c.g.k.high * .6) : c.g.k.rock ? c.size * (c.g.k.sink ?? .06 + .42 * min(1.2, L.steep)) : .08 + min(.5, L.steep * (c.g.k.trunk || .2) * 1.2));
    // What always grows (or lies) round its foot.
    for (const [key, m, r0, r1] of c.g.k.skirt || []) for (let i = 0; i < m; i++) { const h = hash(c.h, i, m, key.length + 60), g = BY[key], t = (i + f01(hash(h, 1)) * .8) / m * 2 * PI, q = (r0 + (r1 - r0) * f01(hash(h, 2))) * c.size / SIDE * 2, a = c.a + cos(t) * q, b = c.b + sin(t) * q; if (abs(a) > 1 || abs(b) > 1) continue; L.at(f, a, b); if (L.free <= 0 || L.road > .2 || L.steep > g.steep) continue; bed.put(L, f, g, hash(h, 6) % g.shapes, g.size[0] + (g.size[1] - g.size[0]) * f01(hash(h, 4)), h, g.k.tilt ?? .7, g.k.sink ?? .03); } }
  for (const { g, a, b, size, h } of L.own.get((f * WOODS + y) * WOODS + x) || []) { L.at(f, a, b); bed.put(L, f, g, hash(h, 6) % g.shapes, size, h, .04, .06); }
  return bed.done();
}
/* The small things of a cell (f, x, y of MEADS). many: how many places are tried. */
export function* small(L, f, x, y, many) {
  const bed = new Bed(), cell = SIDE / MEADS; let sum = 0; L.round(f, (x + .5) / MEADS * 2 - 1, (y + .5) / MEADS * 2 - 1);
  for (let i = 0; i < many; i++) {
    if (i % 24 === 23) yield; const h = hash(f, x, y, i, 21), a = (x + f01(hash(h, 1))) / MEADS * 2 - 1, b = (y + f01(hash(h, 2))) / MEADS * 2 - 1; L.at(f, a, b); if ((L.free < .01 && !(L.wild && L.steep > .55)) || L.road > .3) continue; const land = L.area * cell * cell / 100 / many, per = L.free < .01 ? 0 : land * (.3 + .7 * step3(0, .3, L.free)); sum = 0;
    const W = SMALL.map(g => (sum += likes(g, L, g.k.cliff ? land : per))), p = f01(hash(h, 3)) * max(1, sum), t = W.findIndex(q => p < q); if (t < 0 || L.kept(false)) continue; const g = SMALL[t], z = f01(hash(h, 4)); bed.put(L, f, g, hash(h, 6) % g.shapes, g.size[0] + (g.size[1] - g.size[0]) * z, h, g.k.tilt ?? .7, g.k.sink ?? .03);
  }
  return bed.done();
}
