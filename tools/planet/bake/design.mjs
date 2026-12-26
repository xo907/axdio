/* The plan of the land, drawn by hand: where the coast runs, which ridges, hills, bowls and valleys there are, and what
   shape each region's ground has. Water then works on it (erode.mjs). Everything is in metres on local maps: a map has a
   middle (degrees from the pole, and round it), e grows with the second number, n towards the town. The town's own map is
   the exception: e towards the mountains (+X), n towards the forest and the night side (-Z).
   Lines of sight that matter: town to the two summits (along +e), town to the sea with lighthouse and volcano (along -e). */
import { R, V3, POLE, at, near, toward, clamp, lerp, step3 } from '/web/app/planet/core/math.js';
import { noise, fbm, ridged } from './noise.mjs';
const { sqrt, abs, exp, min, max, pow, sin, cos, PI, hypot, round } = Math;

/* ---- Regions ---- */
export const REGIONS = { meadow: [0, 0], forest: [58, 312], peaks: [82, 8], snow: [122, 335], moon: [90, 270], gold: [82, 92], desert: [148, 60], sea: [95, 180] };
export const KEYS = Object.keys(REGIONS);
const REACH = [345, 275, 300, 330, 350, 400, 400, 620], mids = KEYS.map(k => at(...REGIONS[k]));              // how far each reaches when it meets its neighbours
export const maps = Object.fromEntries(KEYS.map((k, i) => { const c = mids[i], f = i ? toward(c, POLE) : new V3(1, 0, 0); return [k, i ? (e, n) => near(c, f, e, n) : (e, n) => near(c, f, n, e)]; }));
const { meadow: M, forest: F, peaks: P, snow: W, moon: N, gold: G, desert: D, sea: S } = maps;

/* ---- Shapes ---- */
export const smax = (a, b, k) => { const t = max(k - abs(a - b), 0) / k; return max(a, b) + t * t * k * .25; };
export const smin = (a, b, k) => -smax(-a, -b, k);
// A smooth line through points [dir, ...numbers], cut into short straight pieces. find() tells how far a place is from it,
// what the numbers are there, and how far along it is. bend: it winds this many metres to its sides (but not at its ends).
export class Line {
  constructor(pts, step = 14, { closed = false, bend = 0, size = 90, seed = 1 } = {}) {
    const n = pts.length, Q = i => pts[closed ? (i % n + n) % n : clamp(i, 0, n - 1)], out = [], cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    for (let i = 0; i < (closed ? n : n - 1); i++) { const a = Q(i - 1), b = Q(i), c = Q(i + 1), d = Q(i + 2), m = max(1, round(b[0].distanceTo(c[0]) * R / step)); for (let k = 0; k < m; k++) { const t = k / m; out.push([new V3(cr(a[0].x, b[0].x, c[0].x, d[0].x, t), cr(a[0].y, b[0].y, c[0].y, d[0].y, t), cr(a[0].z, b[0].z, c[0].z, d[0].z, t)).normalize(), ...b.slice(1).map((x, q) => lerp(x, c[q + 1], t))]); } }
    out.push(closed ? out[0] : [pts[n - 1][0].clone(), ...pts[n - 1].slice(1)]);
    if (bend) { let s = 0; const was = out.map(q => q[0].clone()), len = was.map((q, i) => i ? s += q.distanceTo(was[i - 1]) * R : 0); out.forEach((q, i) => { const a = was[max(0, i - 1)], b = was[min(was.length - 1, i + 1)], x = new V3().crossVectors(q[0], b.clone().sub(a)).normalize(); q[0].addScaledVector(x, bend / R * noise(len[i] / size, seed * 9.7, .5) * 1.5 * min(1, len[i] / 45, (s - len[i]) / 45)).normalize(); }); }
    const m = this.m = out.length; this.pts = out; this.k = pts[0].length - 1; this.p = new Float64Array(m * 3); this.v = new Float64Array(m * this.k); this.s = new Float64Array(m);
    out.forEach((q, i) => { this.p.set([q[0].x * R, q[0].y * R, q[0].z * R], i * 3); this.v.set(q.slice(1), i * this.k); if (i) this.s[i] = this.s[i - 1] + q[0].distanceTo(out[i - 1][0]) * R; });
    const c = this.mid = out.reduce((a, q) => a.add(q[0]), new V3()).multiplyScalar(R / m); this.r = max(...out.map(q => q[0].clone().multiplyScalar(R).distanceTo(c)));
    this.d = 0; this.at = 0; this.o = new Float64Array(max(1, this.k));
  }
  far(x, y, z) { const c = this.mid; return hypot(x - c.x, y - c.y, z - c.z) - this.r; }
  find(x, y, z) {
    const { p, v, k, m, s, o } = this; let best = 1e18, bi = 0, bt = 0;
    for (let i = 0, a = 0; i < m - 1; i++, a += 3) { const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[a + 3] - ax, by = p[a + 4] - ay, bz = p[a + 5] - az, qx = x - ax, qy = y - ay, qz = z - az; let t = (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz + 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = qx - bx * t, dy = qy - by * t, dz = qz - bz * t, d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; bi = i; bt = t; } }
    for (let c = 0; c < k; c++) o[c] = lerp(v[bi * k + c], v[(bi + 1) * k + c], bt); this.at = lerp(s[bi], s[bi + 1], bt); this.near = bi; return this.d = sqrt(best);
  }
}
const line = (m, pts, opt, step = 14) => new Line(pts.map(p => typeof p[0] === 'number' ? [m(p[0], p[1]), ...p.slice(2)] : p), step, opt || {});
const spot = (d, r, ...v) => ({ d, x: d.x * R, y: d.y * R, z: d.z * R, r, v }), spots = (m, list) => list.map(([e, n, r, ...v]) => spot(m(e, n), r, ...v));
const off = (s, x, y, z) => hypot(x - s.x, y - s.y, z - s.z), bell = q => exp(-q * q);

/* ---- The coast of the main land, once round the sea; the number: 0 beach, 1 cliff ---- */
const COAST = [
  [M(-213, 12), 0], [M(-226, 48), .3], [M(-262, 74), 1], [M(-306, 98), 1], [M(-292, 146), 1], [at(33.5, 212.5), .5], [at(37.5, 223), 0], [at(42.5, 230), 0], [at(48, 229), 0], [at(52, 220), .1], [at(55.5, 209), .8], [at(60, 204.5), 1], [at(64.5, 209), 1], [at(68, 222), .6], [at(72, 235), 0], [at(77.5, 240), 0], [at(83, 236), .5],
  [at(88, 225.5), 1], [at(94, 228), 1], [at(99, 240), .4], [at(105, 247), 0], [at(111, 246), .5], [at(117, 247), 1], [at(121, 254), 1], [at(121, 264), .6], [at(125.5, 273), .9], [at(127, 282), 1], [at(121.5, 290), 1], [at(114, 294), 1], [at(106, 296), .6], [at(100, 302), .2], [at(104.5, 309.5), .5], [at(114, 311), 1],
  [at(125, 312), 1], [at(134, 315), 1], [at(141, 322), 1], [at(145.5, 334), 1], [at(146.5, 347), 1], [at(140, 356), .5], [at(135, 7), .1], [at(139, 20), .2], [at(150, 23), .6], [at(159, 15), .4], [at(165, 357), .2], [at(169, 320), 0], [at(170, 240), 0], [at(167.5, 184), .2], [at(162, 154), .7], [at(156, 137), 1],
  [at(150, 126), 1], [at(145.5, 116), .4], [at(141, 107), 0], [at(136, 98), 0], [at(131, 87), .1], [at(126, 77), .4], [at(119, 74), .3], [at(113.5, 82), .8], [at(110.5, 95), 1], [at(106, 107), .7], [at(100, 115), 0], [at(93.5, 118), 0], [at(87.5, 124), .7], [at(81.5, 128), 1], [at(75.5, 122), .9], [at(70, 110), 0], [at(63.5, 105), 0],
  [at(56.5, 110), .2], [at(50.5, 125), 1], [at(44, 130), 1], [at(38, 133), .4], [at(31, 137), 0], [M(-215, -150), 0], [M(-252, -108), .3], [M(-286, -74), 1], [M(-252, -46), .5], [M(-220, -18), 0],
];
export const coast = new Line(COAST, 12, { closed: true });
// Inside or outside, looked at from the middle of the sea (its far side is infinitely far away).
const flat = d => { const k = 1 / (1 - d.x + 1e-9); return [d.y * k, d.z * k]; }, ring = coast.pts.map(p => flat(p[0]));
const atSea = (x, y, z) => { const k = 1 / (1 - x + 1e-9), a = y * k, b = z * k; let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const p = ring[i], q = ring[j]; if ((p[1] > b) !== (q[1] > b) && a < (q[0] - p[0]) * (b - p[1]) / (q[1] - p[1]) + p[0]) c = !c; } return c; };

/* ---- Islands: a line with a breadth to each side, how high in the middle, 0 beach to 1 cliff ---- */
const isle = (kind, h, cliff, m, pts) => ({ kind, h, cliff, wide: max(...pts.map(p => p[p.length - 1])), l: line(m, pts, 0, 9) }), arc = (c, r, a, b, w, k = 12) => { const f = toward(c, POLE); return Array.from({ length: k }, (_, i) => { const t = lerp(a, b, i / (k - 1)); return [near(c, f, sin(t) * r, cos(t) * r), typeof w === 'number' ? w : w(i / (k - 1))]; }); };
const FIRE = at(66, 189), ATOLL = at(103, 184), HOOK = at(118, 176);
export const ISLES = {
  volcano: isle('fire', 95, .16, S, [[near(FIRE, toward(FIRE, POLE), -58, -52), 26], [FIRE, 92], [near(FIRE, toward(FIRE, POLE), 40, 24), 84]]),
  light: isle('rock', 9, .9, S, [[at(34.4, 171.6), 13], [at(35.4, 172.4), 11]]), palm: isle('palm', 25, 0, S, [[at(84, 171), 24], [at(88.5, 169), 46], [at(94, 164), 38], [at(97.5, 159), 17]]),
  atoll: isle('sand', 3.4, 0, S, arc(ATOLL, 78, -.5, 3.5, t => 10 + 7 * sin(t * 9) ** 2)), table: isle('table', 27, 1, S, [[at(88, 199), 26], [at(91.5, 203.5), 38], [at(95, 205), 24]]), bar: isle('sand', 2.6, 0, S, [[at(80, 183), 7], [at(82, 187), 11], [at(82.5, 192), 6]]),
  twins: isle('palm', 13, .3, S, [[at(77.5, 161), 25], [at(75, 158.5), 4], [at(72, 156), 20]]), hook: isle('palm', 15, .25, S, arc(HOOK, 40, .6, 5.3, t => 9 + 11 * sin(t * PI))), red: isle('red', 27, 1, S, [[at(121, 152), 24], [at(125, 156), 32], [at(127, 162), 14]]),
  dark: isle('dark', 19, .8, S, [[at(101, 215), 20], [at(105, 218), 27], [at(107.5, 223), 12]]), gull: isle('rock', 9, .7, S, [[at(62, 160), 11], [at(63.5, 162), 14]]), small: isle('palm', 7, .1, S, [[at(47, 157), 9], [at(49, 160), 15]]), ice: isle('ice', 17, 1, S, [[at(143, 285), 22], [at(147, 292), 27]]),
  far: isle('palm', 16, .3, S, [[at(139, 200), 20], [at(142, 208), 30], [at(143, 217), 14]]),
};
const isles = Object.values(ISLES);

/* ---- The land in large: soft pulls to a height, hills, ridges, bowls, tables ---- */
const pulls = [ // e, n, radius, height, how much
  ...spots(M, [[0, 0, 82, 14, 1], [-120, 0, 70, 8, .95], [-182, -4, 60, 4, .95], [165, 4, 66, 17.5, .8], [255, 12, 72, 22, .8], [350, 14, 80, 28, .7], [-92, 118, 48, 12, .9], [100, 8, 44, 14.8, .9]]),
  ...spots(D, [[-46, 188, 105, 46, .85], [60, 190, 80, 43, .7], [-150, -150, 150, 13, .7], [150, -160, 120, 15, .6]]), ...spots(P, [[-138, -118, 74, 75, .85], [-150, 32, 62, 71, .85]]), ...spots(N, [[116, 30, 60, 26, .4]]), ...spots(W, [[-104, 208, 62, 73, .8], [-158, 280, 72, 56, .85], [-226, 340, 84, 41, .9], [-306, 384, 80, 30, .8]]), ...spots(F, [[0, 0, 60, 23, .7]]),
  spot(at(56, 50), 105, 33, .8), spot(at(40, 40), 95, 30, .5), spot(at(108, 42), 110, 50, .5), spot(at(98, 305), 80, 20, .7),
];
const hills = [ // e, n, radius, height
  ...spots(M, [[78, 118, 72, 32], [-20, -192, 74, 25], [200, 135, 90, 22], [196, -165, 95, 25], [70, -268, 90, 25], [-120, -262, 76, 17], [205, -262, 100, 22], [330, 170, 100, 20], [60, 262, 92, 22], [-88, 285, 80, 21], [-190, 226, 78, 19], [180, 262, 95, 22], [-262, 98, 34, 9], [-282, -72, 26, 6]]),
  ...spots(F, [[-110, 50, 52, 25], [58, 92, 66, 24], [-48, 96, 60, 17], [82, -62, 60, 17], [-86, -78, 58, 14], [-190, -30, 80, 20], [30, -150, 78, 23], [180, 110, 90, 22], [-170, 150, 90, 22], [-20, -78, 40, 11]]),
  ...spots(N, [[-130, 90, 84, 36], [120, 66, 84, 26], [60, -160, 76, 22], [-210, -120, 90, 22], [190, 180, 110, 22], [0, 205, 86, 20], [210, -70, 80, 20], [-60, -210, 86, 16], [-330, 90, 90, 20], [-300, -110, 80, 14]]),
  ...spots(G, [[0, 0, 64, 33], [140, -128, 88, 32], [-215, -50, 100, 22], [60, 265, 100, 20], [220, 180, 90, 18], [-60, -250, 95, 20], [-270, 190, 110, 20], [290, 30, 60, 12], [60, -240, 70, 12]]),
  ...spots(D, [[200, -10, 90, 12], [240, 200, 100, 20]]), spot(at(38, 80), 80, 18), spot(at(66, 62), 90, 22), spot(at(118, 100), 80, 16), spot(at(122, 62), 90, 14), spot(at(58, 280), 90, 20), spot(at(62, 232), 70, 14), spot(at(80, 300), 90, 20), spot(at(84, 246), 60, 12), spot(at(132, 30), 90, 18), spot(at(50, 340), 90, 20), spot(at(70, 345), 80, 16),
];
const ridge = (p, w, m, pts) => ({ p, w, l: line(m, pts, 0, 12) });                                           // p: how the sides fall, 1.1 a sharp crest, 2 a round back; w: how broad
const ridges = [ // e, n, height of the crest
  ridge(1.1, 88, P, [[-318, 74, 30], [-270, 58, 46], [-222, 14, 74], [-176, -20, 108], [-150, -32, 100], [-128, -34, 82], [-104, -20, 108], [-82, -4, 146], [-60, 0, 169], [-38, 6, 126], [-14, 8, 101], [6, 8, 97], [30, 10, 118], [62, 12, 154], [84, 4, 136], [112, -10, 119], [146, -4, 131], [176, 14, 120], [214, -10, 92], [256, -30, 72], [306, -24, 46]]),
  ridge(1.1, 64, P, [[-60, 0, 169], [-74, -40, 132], [-58, -86, 108], [-46, -128, 118], [-66, -176, 98], [-92, -240, 82], [-100, -310, 74]]), ridge(1.1, 48, P, [[-60, 0, 169], [-84, 40, 130], [-100, 88, 99], [-116, 142, 62], [-124, 196, 36]]),
  ridge(1.1, 48, P, [[62, 12, 154], [88, 54, 122], [102, 104, 95], [96, 158, 60], [104, 208, 34]]), ridge(1.1, 58, P, [[146, -4, 131], [152, -58, 106], [148, -122, 98], [180, -184, 74], [205, -260, 50]]), ridge(1.1, 46, P, [[176, 14, 120], [196, 62, 86], [214, 122, 50]]), ridge(1.1, 46, P, [[-176, -20, 108], [-198, -78, 84], [-206, -140, 68]]),
  ridge(1.1, 40, P, [[-222, 14, 74], [-232, 70, 52], [-246, 128, 38]]), ridge(1.1, 40, P, [[-46, -128, 118], [6, -150, 92], [44, -196, 70]]),
  ridge(2, 31, M, [[-50, 80, 18], [-26, 108, 26], [-36, 152, 29], [-78, 184, 27], [-128, 180, 20]]),                                                // the seats of the amphitheatre
  ridge(2, 40, G, [[-232, 96, 26], [-178, 132, 38], [-130, 160, 43], [-78, 196, 38], [-20, 216, 28]]), ridge(2, 34, G, [[180, -60, 26], [150, -120, 44], [96, -160, 36], [60, -200, 24]]), ridge(1.6, 34, N, [[-190, 60, 34], [-130, 92, 54], [-96, 128, 42], [-80, 170, 28]]),
  ridge(1.7, 30, F, [[-46, 34, 38], [-22, 60, 42], [22, 58, 40], [50, 30, 38]]), ridge(1.7, 26, F, [[150, 30, 47], [120, 34, 44], [112, -36, 42], [150, -44, 46]]), ridge(1.7, 48, W, [[-40, 190, 86], [-62, 140, 90], [-24, 96, 80], [60, 150, 88], [120, 210, 92]]), ridge(1.7, 34, at, [[104, 318, 40], [112, 322, 62], [122, 320, 70], [132, 322, 66]]),
];
const bowls = [ // radius, depth, height of the rim
  ...spots(N, [[-90, -112, 32, 10, 4], [92, 132, 40, 11, 4.5], [-236, 48, 28, 8, 3.5], [240, 60, 44, 12, 5], [-10, -262, 36, 10, 4], [134, -236, 24, 7, 3], [-62, 226, 26, 7, 3], [170, -20, 20, 5, 2.4], [-180, -56, 17, 4.5, 2]]), ...spots(W, [[92, -72, 30, 10, 3]]), ...spots(D, [[110, 92, 50, 13, 3]]), ...spots(F, [[-62, -128, 42, 11, 2]]),
];
export const tables = [ // radius of the top, height
  ...spots(D, [[-30, 20, 31, 60], [74, 236, 40, 58], [-215, 175, 30, 52], [205, 118, 25, 36], [-105, 262, 24, 56], [36, -150, 20, 34]]), spot(at(120, 24), 26, 62), spot(at(131, 74), 24, 40),
];
// The way up to the drum: it winds once round the mesa, on a broad step of its foot. Last number: how far from the middle of the mesa.
export const RAMP = line(D, [[-63, 20, 59.6], [-68, -2, 56.1], [-57, -27, 51.9], [-30, -40, 47.3], [2, -35, 42.3], [27, -13, 37.2], [38, 20, 31.9], [31, 55, 26.4], [17, 78, 22.3], [25, 91, 19.9], [46, 88, 16.5]].map(p => [...p, hypot(p[0] + 30, p[1] - 20)]), 0, 8);
const ramp = (x, y, z, h) => { if (RAMP.far(x, y, z) > 50) return h; const d = RAMP.find(x, y, z), [v, r] = RAMP.o; return smax(h, off(tables[0], x, y, z) < r ? v + min(d, 30) * .05 - max(0, d - 38) * .85 : v - max(0, d - 5) * .8, 2); };
// Shelves for paths up steep sides: from the valley past the foot of the fall to the hut, and on along the flank of the spur to the tarn.
export const shelves = [line(P, [[-24, 240, 36.8], [-32, 216, 40.4], [-56, 196, 44.8], [-71, 174, 48.7], [-46, 160, 52.8], [-26, 150, 56], [-34, 134, 58.6], [-50, 124, 61]], 0, 8), line(P, [[-50, 124, 61], [-68, 142, 64.6], [-86, 132, 67.6], [-89, 110, 70.8], [-76, 95, 73.7], [-59, 94, 76.2], [-46, 102, 78.4], [-32, 111, 81]], 0, 8)];
const fins = [[[84, -96, 15], [112, -92, 25], [140, -98, 23], [166, -110, 13]], [[86, -46, 14], [116, -42, 27], [150, -44, 21], [172, -54, 12]], [[96, -124, 12], [126, -122, 20], [152, -130, 13]]].map(p => line(D, p.map(([e, n, h]) => [e, n, h + 8])));
export const towers = [ // radius, height over the ground: stacks in the sea, needles of the night side
  ...[[at(29.5, 203), 6, 15], [at(31.2, 206), 4.5, 9], [at(57, 202), 7, 19], [at(59, 200.5), 5, 12], [at(62.5, 203.5), 6, 15], [at(91, 222), 7, 17], [at(93.5, 224), 5, 10], [at(120, 240), 6, 14], [at(127, 262), 7, 15], [at(148, 329), 7, 14], [at(155, 131), 7, 18], [at(161, 134), 6, 13], [at(80, 131), 6, 14], [at(47.5, 131), 6, 13], [at(110, 107), 6, 15], [at(97.5, 206.5), 6, 17], [at(119.5, 150), 5, 12]].map(([d, r, h]) => spot(d, r, h)),
  ...spots(N, [[60, -184, 6, 17], [84, -178, 5.5, 13], [92, -154, 7, 21], [78, -132, 5, 11], [36, -178, 6.5, 19], [28, -152, 5, 12], [104, -186, 6, 15], [20, -196, 5.5, 14], [56, -212, 7, 22]]),
];

/* ---- Valleys that lead the water, from the source to the sea: height of the floor, half its width, how steep the sides are ---- */
export const LAKES = { tarn: [P(0, 84), 32, 80], pond: [M(128, -72), 19, 13.4], mirror: [N(0, -40), 44, 12], rink: [W(-20, -30), 25, 56], long: [at(56, 50), 48, 30], oasis: [D(110, 92), 15, 6], glow: [N(-90, -112), 11, 14], hot: [W(100, -78), 8, 47], crater: [FIRE, 11, 64], spring: [F(104, 6), 9, 25] };
const V = (pts, bend, size, seed) => line(M, pts, { bend, size, seed }, 10);
export const valleys = {
  brook: V([[P(0, 118), 79.8, 4, 1], [P(0, 126), 79, 4, 2], [P(1, 137), 50, 8, 1.4], [P(6, 176), 44.5, 9, .5], [P(18, 220), 38, 10, .3], [P(-4, 266), 32.5, 11, .2], [P(8, 312), 28, 12, .15], [at(47, 5), 24.8, 13, .1], [M(412, 26), 22, 12, .1], [M(330, -14), 19.5, 12, .1], [M(250, -46), 17, 12, .1], [M(182, -80), 15, 14, .1], [M(128, -72), 13.3, 18, .1], [M(70, -88), 11.8, 11, .1], [M(10, -82), 10.4, 11, .1], [M(-52, -76), 8.8, 12, .1], [M(-108, -54), 6.2, 14, .05], [M(-162, -38), 3.6, 16, 0], [M(-206, -22), 1.2, 18, 0], [M(-250, -26), -3, 22, 0]], 13, 74, 1),
  wheat: V([[at(56, 55), 29.8, 12, .1], [at(58, 62), 28.6, 12, .2], [at(63, 73), 24.5, 13, .2], [G(-158, 104), 21, 14, .1], [G(-98, 20), 17, 15, .1], [G(-62, -60), 13.6, 16, .2], [G(6, -92), 11, 16, .2], [G(74, -62), 8.8, 16, .1], [G(94, 8), 7.2, 17, .1], [G(132, 66), 5.4, 18, 0], [G(188, 58), 3.6, 18, 0], [G(234, 0), 2, 20, 0], [G(262, -66), .9, 22, 0], [G(292, -118), -3, 26, 0]], 15, 88, 2),
  moss: V([[P(-206, 112), 58, 4, .8], [at(71, 338), 49, 5, .7], [F(192, -2), 41, 5, .8], [F(136, -4), 35.4, 6, .8], [F(120, 0), 34.8, 5, 2], [F(110, 4), 25.2, 8, 1], [F(66, -34), 22, 7, .5], [F(12, -52), 19.5, 8, .4], [F(-52, -34), 17.3, 8, .4], [F(-112, -62), 14.3, 9, .3], [at(64, 283), 11.4, 12, .1], [at(62, 262), 8.4, 13, .1], [at(58, 244), 5.2, 14, .05], [at(52, 233), 2.6, 16, 0], [at(47.5, 226), .8, 18, 0], [at(46, 219), -3, 22, 0]], 12, 62, 3),
  night: V([[N(-30, -36), 11.8, 14, 0], [N(-86, -24), 11.2, 11, .1], [N(-160, -44), 10.5, 11, .1], [N(-236, -10), 9.8, 12, .1], [N(-316, 18), 9.2, 12, .1], [N(-400, 10), 8.6, 11, .1], [N(-470, 21), 8, 9, .2], [N(-500, 22), 7.6, 9, .2]], 13, 80, 4),
  red: V([[P(118, -160), 62, 5, .5], [at(108, 26), 51, 6, .6], [at(117, 37), 42, 6, .8], [at(125, 45), 34, 6, 1.1], [D(-70, 182), 26, 6, 1.5], [D(-10, 168), 20.5, 15, 1.6], [D(28, 124), 14.6, 6, 1.5], [D(72, 98), 9, 8, .8], [D(110, 92), 6, 16, .2], [D(166, 72), 4.6, 9, .3], [D(228, 88), 2.6, 12, .1], [D(284, 78), .9, 16, 0], [D(330, 62), -3, 22, 0]], 13, 66, 5),
  melt: V([[W(74, 130), 76, 20, .1], [W(46, 36), 64, 28, .12], [W(16, -58), 49, 30, .12], [W(-6, -136), 33, 30, .12], [W(-10, -206), 21, 31, .1], [W(-6, -262), 15, 32, 0], [W(0, -300), 14, 32, 0]], 8, 130, 6),
  run: V([[W(-60, 138), 88, 5, .1], [W(-90, 184), 79, 8, .15], [W(-114, 236), 67.5, 9, .15], [W(-156, 286), 55, 9, .15], [W(-208, 328), 43, 10, .1], [W(-258, 360), 34, 12, .1], [W(-300, 382), 30, 14, .1]], 9, 95, 7),
};

export const STEEP = [P(0, 130), F(117, 2)];                // falls: here the rock stays steep
export const DRY = spots(P, [[-128, 10, 130]]);             // no brooks here: the road needs the valleys on both sides of the pass

/* ---- What each region's ground is like by itself: metres over the sea ---- */
const pm = mids.map(d => d.clone().multiplyScalar(R)), from = (i, x, y, z) => hypot(x - pm[i].x, y - pm[i].y, z - pm[i].z);
const land = [
  (x, y, z) => 18 + 7 * fbm(x, y, z, 200, 3, .45, 1),
  (x, y, z) => 27 + 12 * fbm(x, y, z, 115, 3, .5, 2) - 7 * ridged(x, y, z, 88, 2, .5, 3),
  (x, y, z) => 24 + 34 * bell(from(2, x, y, z) / 215) + 15 * fbm(x, y, z, 130, 4, .5, 4) + 10 * ridged(x, y, z, 96, 3, .5, 14),
  (x, y, z) => 59 + 13 * step3(420, 180, hypot(x - pm[2].x, y - pm[2].y, z - pm[2].z)) + 10 * fbm(x, y, z, 230, 3, .4, 5),
  (x, y, z) => 18 + 8 * fbm(x, y, z, 180, 3, .4, 6),
  (x, y, z) => 15 + 8 * fbm(x, y, z, 210, 2, .4, 7) + 4.6 * sin((x * .62 + y * .78 + 40 * noise(x / 140, y / 140, z / 140)) / 12.5) * (.6 + .5 * noise(x / 90, y / 90 + 3, z / 90)),
  (x, y, z) => 21 + 8 * fbm(x, y, z, 170, 3, .45, 8),
  () => 12,
];
const w8 = new Float64Array(8);
// How much of each region a place belongs to (sum 1).
export function regions(x, y, z, out = w8) {
  const a = 40 * noise(x / 150, y / 150, z / 150) + 15 * noise(x / 48, y / 48 + 9, z / 48), b = 40 * noise(x / 150 + 40, y / 150, z / 150) + 15 * noise(x / 48, y / 48 - 30, z / 48), px = x + a, py = y + b, pz = z + a * .5 - b * .6, k = R / hypot(px, py, pz); let t = 0;
  for (let i = 0; i < 8; i++) { const c = pm[i], d = 2 * R * Math.asin(min(1, hypot(px * k - c.x, py * k - c.y, pz * k - c.z) / (2 * R))) / REACH[i]; t += out[i] = exp(-d * d * 9); }
  for (let i = 0; i < 8; i++) out[i] /= t; return out;
}
export const shore = { d: 0, out: 0, cliff: 0, steep: 0, isle: null, in: 0 };
// Metres to the coast (more than 0: on land), and what kind of coast. shore.out: how far out at sea, with the distances to
// all coasts melted into one, as the nearest alone would leave creases in the sea floor halfway between two.
export function toCoast(x, y, z) {
  const n1 = noise(x / 84, y / 84, z / 84), n2 = noise(x / 27, y / 27, z / 27), n3 = noise(x / 11, y / 11, z / 11), { p, v, m, s: along } = coast; let d = 1e9, a = 0, b = 0, all = 0;
  for (let i = 0; i < m - 1; i++) { const o = i * 3, bx = p[o + 3] - p[o], by = p[o + 4] - p[o + 1], bz = p[o + 5] - p[o + 2], qx = x - p[o], qy = y - p[o + 1], qz = z - p[o + 2], t = clamp((qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz)), dx = qx - bx * t, dy = qy - by * t, dz = qz - bz * t, e = dx * dx + dy * dy + dz * dz, w = 1 / ((e + 600) * (e + 600)); if (e < d) d = e; a += w; b += w * v[i]; all += (along[i + 1] - along[i]) / (e * e * e + 1); }
  d = sqrt(d); if (atSea(x / R, y / R, z / R)) d = -d; const cl = shore.cliff = clamp(b / a + .35 * noise(x / 60, y / 60 + 5, z / 60)); shore.isle = null; const wave = (13 * n1 + 7 * n2 + 2.2 * n3) * (.22 + .78 * cl), sea = d < 0; d += wave; all = pow(max(1, pow(.85 * all, -.2) - wave), -5);
  for (const s of isles) { if (!sea && s.wide - s.l.far(x, y, z) + 12 < d) continue; const q = s.l.find(x, y, z), b = s.l.o[0], e = b - q + (n2 * min(9, b * .3) + n3 * min(3, b * .12)); all += pow(max(1, -e), -5); if (e > d) { d = e; shore.cliff = clamp(s.cliff + .35 * noise(x / 40, y / 40, z / 40)); shore.isle = s; shore.in = e / b; } }
  shore.out = d < 0 ? lerp(-d, pow(all, -.2), step3(3, 26, -d)) : 0; return shore.d = d;
}
// Everything drawn is bent a little, or lines and circles would show.
export const bent = (x, y, z) => [x + 10 * noise(x / 60, y / 60, z / 60) + 3 * noise(x / 19, y / 19, z / 19), y + 10 * noise(x / 60 + 7, y / 60, z / 60) + 3 * noise(x / 19 + 7, y / 19, z / 19), z + 10 * noise(x / 60, y / 60 + 7, z / 60) + 3 * noise(x / 19, y / 19 + 7, z / 19)];
export function plan(x, y, z, w = regions(x, y, z)) {
  const [qx, qy, qz] = bent(x, y, z), c = toCoast(x, y, z), cl = shore.steep = step3(.3, .8, shore.cliff); let h = 0;
  if (c > -30 && !shore.isle) {
    for (let i = 0; i < 8; i++) if (w[i] > .002) h += w[i] * land[i](x, y, z);
    for (const s of hills) { const d = off(s, qx, qy, qz) / s.r; if (d < 2.6) h += s.v[0] * bell(d); }
    for (const s of pulls) { const d = off(s, x, y, z) / s.r; if (d < 2.4) h = lerp(h, s.v[0], s.v[1] * exp(-d * d * d)); }
    for (const r of ridges) { if (r.l.far(qx, qy, qz) > r.w * 3.4) continue; const d = r.l.find(qx, qy, qz) / r.w; if (d > 3.6) continue; const t = r.l.o[0] * (r.p < 1.5 ? 1 + .07 * noise(r.l.at / 17, r.w, 3) : 1); h = r.p < 1.5 ? smax(h, t * exp(-pow(d, r.p)), 8) : smax(h, lerp(min(h, t), t, exp(-pow(d, r.p))), 3); }
    for (const s of bowls) { const d = off(s, qx, qy, qz) / s.r; if (d < 2.2) h += -s.v[0] * exp(-pow(d, 3.4)) + s.v[1] * bell((d - 1.16) / .3); }
    for (const s of tables) { const d = off(s, qx, qy, qz); if (d < s.r * 3) { h += 9 * bell(max(0, d - s.r) / (s.r * .8)); h = max(h, lerp(h, s.v[0], step3(s.r + 8, s.r - 1, d))); } }
    h = shelve(x, y, z, h);
    for (const f of fins) if (f.far(x, y, z) < 30) { const d = f.find(qx, qy, qz); h = max(h, lerp(h, max(h, f.o[0]), step3(8.5, 4, d))); }
    // Valleys: a flat floor, sides that rise faster the further out.
    for (const k in valleys) { const v = valleys[k]; if (v.far(x, y, z) > 150) continue; const d = v.find(x, y, z), s = max(0, d - v.o[1]); if (s > 150) continue; h = smin(h, v.o[0] + min(v.o[1], d) * .03 + s * (.1 + v.o[2]) + s * s * .0045, 6); }
    for (const k in LAKES) { const [c, r, level] = LAKES[k], d = hypot(x - c.x * R, y - c.y * R, z - c.z * R); if (d < r * 2.4) { const rim = level + 1 + max(0, d - r) * .1; h = lerp(h, max(rim, min(h, rim + max(0, d - r) * .55)), step3(r * 2.3, r * 1.1, d)); h = lerp(h, level - 1 - 4 * (1 - d / r), step3(r * 1.08, r * .7, d)); } }
  }
  const s = shore.isle;
  if (s) { const u = shore.in, n = noise(x / 34, y / 34, z / 34); if (s.kind === 'fire') { const d = hypot(x - FIRE.x * R, y - FIRE.y * R, z - FIRE.z * R) * (1 + .1 * n); h = 3 + 104 * exp(-pow(d / 58, 1.35)) * (1 + .1 * n); h = d < 26 ? min(h, 66 + max(0, d - 9) * 1.5) : h; } else h = s.kind === 'sand' ? 1 + (s.h - 1) * step3(0, .8, u) + .6 * n : s.kind === 'table' || s.kind === 'red' || s.kind === 'ice' ? s.h * (1 + .12 * n) : (s.h - 1.5) * step3(0, 1, u) * (1 + .5 * n) + 1.8; }
  // Down to the sea: beaches lie flat, cliffs drop.
  if (c > 0) { const beach = .06 + .052 * c + (s ? max(0, c - 9) * (s.kind === 'fire' ? 1.5 : .6) : .0013 * c * c + .02 * pow(max(0, c - 30), 1.5)); return max(.12, smin(h, beach * pow((c * 2.4 + 1) / beach, cl), 4 * (1 - cl) + 1)); }
  const q = shore.out, stay = .82 + .22 * noise(x / 70, y / 70, z / 70), deep = 45 * stay * (1 - exp(-pow(q / 185, 1.4))) + cl * 5 * step3(0, 8, q) * step3(34, 9, q) + .055 * q * exp(-q / 45), lag = step3(1.06, .82, off(LAG, x, y, z) / LAG.r); h = -max(.1, lerp(deep, min(deep, 2.7 + 1.3 * noise(x / 22, y / 22, z / 22)), lag));
  return h;
}
const LAG = spot(ATOLL, 88);
// The steps for paths, on the plan and once more when water has worked on them.
export const shelve = (x, y, z, h) => { for (const l of shelves) if (l.far(x, y, z) < 40) { const d = max(0, l.find(x, y, z) - 3), v = l.o[0]; h = clamp(h, v - d * .9, v + d * 1.2); } return ramp(x, y, z, h); };
// What stands behind the two harps, so that their level ground isn't the flat top of a mountain: radius, height of the tip.
const crags = spots(P, [[-73, -2, 40, 175.5], [75, 14, 40, 160.5]]);
export function crag(x, y, z, h) { for (const s of crags) { const d = off(s, x, y, z); if (d < s.r) h = smax(h, s.v[0] - d * (1.6 + .35 * noise(x / 6, y / 6, z / 6)) - 1.6 * abs(noise(x / 3.4, y / 3.4, z / 3.4)), 2); } return h; }
// Rock towers, made when the ground is fine enough for them.
export function tower(x, y, z, h) { for (const s of towers) { const d = off(s, x, y, z); if (d > s.r * 2.6) continue; const lean = 1 + .5 * noise(s.x / 7, s.y / 7, s.z / 7), a = noise(x / 2.6, y / 2.6, z / 2.6), e = d * (1 + .34 * a + .25 * noise(x / 7, y / 7 + 3, z / 7)) / s.r, t = s.v[0] + max(0, -h); if (e < 1.7) h = max(h, h + t * max(.92 * (1 - step3(.42 * lean, 1.25, e)), .5 * (1 - step3(.7, 1.7, e))) * (1 + .12 * noise(x / 2, y / 2 + 5, z / 2)) - .9 * step3(.2, 0, abs(a)) * step3(1.4, .6, e)); } return h; }
export const near2 = (k, x, y, z) => { const v = valleys[k]; return v.far(x, y, z) > 200 ? 1e3 : v.find(x, y, z); };

/* ---- Places: where, room (metres), and what they look at ---- */
export const PLACES = {};
const put = (region, m, list) => { for (const [key, e, n, r, name, look, kind] of list) PLACES[key] = { d: n === null ? e : m(e, n), r, name, region, kind: kind || 'place', look }; };
put('meadow', M, [['town', 0, 0, 58, 'Groove Town', M(-200, 0), 'town'], ['stage', -92, 118, 30, 'The festival stage', M(-46, 142)], ['horn', 78, 118, 12, 'The Horn', M(0, 0), 'instrument'], ['mill', 106, -96, 12, 'The mill', M(128, -72)], ['arena', 100, 8, 18, 'The arena', M(0, 0)], ['picnic', -20, -192, 14, 'Picnic hill', M(-70, 0)]]);
put('forest', F, [['elder', 0, 0, 24, 'The Elder Tree', F(-60, 60), 'instrument'], ['ruins', -110, 50, 14, 'The old ruins', F(0, 0)], ['ring', 84, -78, 10, 'The mushroom ring', F(0, 0)], ['treehouse', 58, 92, 10, 'The treehouse', F(0, 0)], ['springhead', 90, 16, 8, 'The springhead', F(120, 0)]]);
put('peaks', P, [['harpa', -60, 0, 6, 'The Great Harp', P(62, 12), 'instrument'], ['harpb', 62, 12, 6, 'The Great Harp, east', P(-60, 0), 'instrument'], ['tarn', 42, 104, 12, 'The tarn', P(0, 80)], ['hut', -50, 122, 12, 'The mountain hut', P(0, 300)], ['cave', 38, 178, 8, 'The way into the Undertone', P(-20, 260)], ['pass', -128, -34, 8, 'The pass', P(-128, 200)]]);
put('snow', W, [['chimes', -96, 44, 16, 'The Ice Chimes', W(0, 0), 'instrument'], ['rink', -20, -30, 22, 'The frozen lake', W(0, 100)], ['hotspring', 86, -62, 14, 'The hot springs', W(100, -78)], ['igloos', 100, 40, 18, 'The igloos', W(0, 0)], ['slope', -60, 138, 6, 'The sledge run', W(-200, 210)]]);
put('moon', N, [['crescent', 14, 26, 18, 'The Crescent', N(0, -60), 'instrument'], ['observatory', -130, 90, 12, 'The observatory', N(0, 0)], ['lanterns', 116, 36, 16, 'The lantern terraces', N(0, -40)], ['glowpond', -68, -122, 10, 'The glow pond', N(-90, -112)], ['needles', 60, -160, 12, 'The stone needles', N(0, -40)]]);
put('gold', G, [['carillon', 0, 0, 14, 'The Carillon', G(100, 100), 'instrument'], ['windmill', -130, 160, 10, 'The windmill', G(0, 0)], ['farm', 46, 128, 16, 'Sunflower farm', G(0, 0)], ['balloon', -110, -170, 18, 'The balloon meadow', G(0, 0)], ['vines', 146, -96, 14, 'The vineyard', G(300, -60)]]);
put('desert', D, [['drum', -30, 20, 22, 'The Thunder Drum', D(100, 80), 'instrument'], ['oasis', 80, 72, 20, 'The oasis', D(110, 92)], ['arches', 126, -70, 14, 'The arches', D(0, 0)], ['canyon', -7, 173, 10, 'The red canyon', D(28, 124)], ['bones', -130, -86, 12, 'The old bones', D(0, 0)]]);
put('sea', S, [['harbour', M(-206, 16), null, 20, 'The harbour', M(-400, 20)], ['beach', at(42.3, 233.4), null, 18, 'The long beach', at(50, 200)], ['light', at(35, 172), null, 9, 'The Organ Light', M(-206, 16), 'instrument'], ['volcano', near(FIRE, toward(FIRE, POLE), 10, 24), null, 10, 'The volcano', FIRE], ['reef', at(102, 180), null, 12, 'The reef', ATOLL], ['wreck', at(82, 187), null, 10, 'The wreck', FIRE], ['islet1', at(77.5, 161), null, 8, 'The twins', at(72, 156)], ['islet2', near(HOOK, toward(HOOK, POLE), 6, -39), null, 8, 'The hook', HOOK], ['islet3', at(63, 161.4), null, 8, 'Gull rock', M(-206, 16)]]);

/* ---- Roads that are planned: the Groove, once round the ball, and long ways between regions; every other place gets a
   path to the nearest road by itself ---- */
export const GROOVE = [M(0, 0), M(-166, 20), at(41, 238), at(60, 248), N(-14, 64), F(-36, 24), P(-128, -34), W(64, 34), D(48, 88), D(110, 52), G(-56, 14)];
export const WAYS = [ // key, width, through
  ['town-peaks', 3.2, [M(0, 0), M(210, 20), P(-24, 240)]], ['town-forest', 3, [M(0, 0), M(60, 60), at(36, 318), F(-36, 24)]], ['town-gold', 3, [M(0, 0), M(-60, -190), at(42, 104), G(-130, 160)]],
  ['coast', 2.4, [M(-190, 34), M(-280, 112), at(41, 238)]], ['coast-south', 2.4, [M(-190, -40), at(34, 147), at(47, 131), G(20, 230)]], ['cape', 2.4, [N(-14, 64), N(-250, 30), at(88, 229)]], ['peaks-gold', 2.6, [P(-24, 240), at(56, 62), G(-56, 14)]], ['needles-way', 2.2, [N(14, 26), N(-60, -96), N(60, -146)]],
];
