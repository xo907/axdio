/* What the crew can work out, sample by sample. Every job gets (grid, arrays, extra, face). */
import { R, V3, clamp, lerp, step3, tangent } from '/web/app/planet/core/math.js';
import { noise, fbm } from './noise.mjs';
import * as D from './design.mjs';
export { trenches } from './fill.mjs';
export { rocks } from './rock.mjs';
const { max, min, sin, cos, abs, sqrt, floor, hypot } = Math, w = new Float64Array(8);

// The plan: heights, metres to the coast, how much of a cliff that is, how much of each region.
export function plan(g, [h, coast, cliff, ...reg], _, f) { g.each((L, x, y, z) => { x *= R; y *= R; z *= R; D.regions(x, y, z, w); h[L] = D.plan(x, y, z, w); coast[L] = D.shore.d; cliff[L] = D.shore.steep; for (let i = 0; i < 8; i++) reg[i][L] = w[i]; }, f, f + 1); }
const steepness = (g, h, L) => { const W = g.W, l = L % g.S; return hypot((h[L + 1] - h[L - 1]) / 2 / (g.len[0][l] || 1), (h[L + W] - h[L - W]) / 2 / (g.len[2][l] || 1)); };
// What grows where (the eight biomes).
export function biomes(g, [h, coast, cliff, ...a], _, f) {
  const reg = a.slice(0, 8), bio = a.slice(8), m = new Float64Array(8);
  g.each((L, x, y, z) => {
    x *= R; y *= R; z *= R; const v = h[L], s = steepness(g, h, L), n = noise(x / 21, y / 21, z / 21) + .4 * noise(x / 8, y / 8, z / 8), pk = reg[2][L], sea = reg[7][L]; for (let i = 0; i < 8; i++) m[i] = i === 2 || i === 7 ? 0 : reg[i][L]; m[0] += sea * .72; m[1] += sea * .28;
    const snow = step3(98, 120, v + n * 9) * step3(1.5, .9, s), rock = max(step3(66, 96, v + n * 12), step3(.55, .85, s + n * .08)); m[3] += pk * snow; m[2] += pk * (1 - snow) * rock; m[0] += pk * (1 - snow) * (1 - rock) * .8; m[1] += pk * (1 - snow) * (1 - rock) * .2;
    const cliff = step3(.8, 1.15, s + n * .1) * .92; for (let i = 0; i < 8; i++) if (i !== 2) { m[2] += m[i] * cliff; m[i] *= 1 - cliff; }
    const sh = v < .3 ? 1 : step3(3.4, 1.7, v + n * .5) * step3(36, 20, coast[L]); let t = 0; for (let i = 0; i < 8; i++) { m[i] *= 1 - sh; if (i === 7) m[i] += sh; t += m[i]; } for (let i = 0; i < 8; i++) bio[i][L] = m[i] / t;
  }, f, f + 1);
}
// How much sky is open over each sample.
export function sky(g, [h, out], _, f) {
  const d = new V3(), t = new V3(), r = new V3(), q = new V3(), A = Array.from({ length: 10 }, (_, a) => [cos(a * .6283), sin(a * .6283)]);
  g.each((L, x, y, z) => { if (h[L] < -1) { out[L] = 1; return; } let s = 0; d.set(x, y, z); tangent(t.set(.3, .5, .8), d); r.crossVectors(d, t); for (const [c, k] of A) { let up = 0; for (let m = 3; m < 80; m *= 1.8) { q.copy(d).addScaledVector(t, c * m / R).addScaledVector(r, k * m / R); up = max(up, (g.at(h, q) - h[L] - .25) / m); } s += 1 - up / sqrt(1 + up * up); } out[L] = s / 10; }, f, f + 1);
}
// Smaller and smaller unevenness, as the grid gets finer: rock is craggy, fields are smooth. size: metres from bump to bump.
const ROUGH = [.022, .06, .15, .016, .026, .014, .026, .05];
export function detail(g, [h, coast, cliff, ...a], size, f) {
  const reg = a.slice(0, 8), out = a[8];
  g.each((L, x, y, z) => { const v = h[L]; if (v < .3) { out[L] = v < -.5 ? size * .03 * noise(x * R / size, y * R / size, z * R / size) * min(1, -v / 6) : 0; return; } x *= R; y *= R; z *= R; let k = 0; for (let i = 0; i < 8; i++) k += reg[i][L] * ROUGH[i]; const pk = reg[2][L] * step3(50, 80, v), n = noise(x / size, y / size, z / size + size) + .5 * noise(x / size * 1.9, y / size * 1.9 + size, z / size * 1.9), r = 1 - 2 * abs(noise(x / size / 1.4, y / size / 1.4 + 3, z / size / 1.4)); out[L] = min(1, v / 4) * size * (k * n + pk * .12 * r); }, f, f + 1);
}
// Steps in the rock: level benches with steep faces between, `step` metres high.
const steps = (h, step, sharp) => { const q = h / step, i = floor(q), t = q - i; return (i + (t < sharp ? t * .16 / sharp : .16 + .84 * step3(sharp, 1, t))) * step; };
// Water and slides have rounded the mesas: they get their edge back. A cliff of hard rock with a ledge in it, loose rock at its foot.
const _a = new V3(), _b = new V3();
function mesa(g, h, x, y, z, v) {
  for (const s of D.tables) {
    const m = hypot(x - s.x, y - s.y, z - s.z); if (m > s.r + 50) continue; const [a, b, c] = D.bent(x, y, z), d = hypot(a - s.x, b - s.y, c - s.z) - s.r + 1.3 * noise(x / 7, y / 7, z / 7); if (d <= 0 || d > 40) continue;
    const top = s.v[0], foot = g.at(h, _a.copy(s.d).addScaledVector(_b.set(x - s.x, y - s.y, z - s.z), (s.r + 40) / m / R).normalize()), high = top - foot, t = d / 6.5, cap = max(foot, top - high * .5 * (.5 * step3(0, .36, t) + .5 * step3(.6, 1, t)) - max(0, d - 6.5) * .78);
    const step = s === D.tables[0] && D.RAMP.far(x, y, z) < 50 && D.RAMP.find(x, y, z) < 36 ? D.RAMP.o[0] : 0, low = max(cap, step); if (low < v) v = lerp(v, low, step3(6, 14, high));
  }
  return v;
}
// What only the finest grid can show: dunes, layered rock, terraces, drifts, rock towers.
export function shape(g, [h, coast, cliff, ...a], _, f) {
  const reg = a.slice(0, 8), out = a[8], P = D.PLACES, at = (k, x, y, z) => { const d = P[k].d; return hypot(x - d.x * R, y - d.y * R, z - d.z * R); };
  g.each((L, x, y, z) => {
    let v = h[L]; const v0 = v; x *= R; y *= R; z *= R; if (v < -14) { out[L] = v; return; }
    const de = reg[6][L], sn = reg[3][L], go = reg[5][L], mo = reg[4][L], pk = reg[2][L], s = steepness(g, h, L);
    if (de > .02 && v > .5) {
      if (de > .5) v = D.shelve(x, y, z, v);
      const red = D.near2('red', x, y, z), land = step3(1.5, 5, v) * step3(6, 40, coast[L]);
      // Dunes: long backs across the wind, gentle on one side, a slip face on the other; they fade towards the rocks.
      const field = de * land * step3(52, 105, red) * step3(.5, .28, s) * step3(24, 60, at('oasis', x, y, z)) * step3(34, 70, at('arches', x, y, z)) * step3(29, 19, v0);
      if (field > .01) { const u = (x * .52 - y * .1 + z * .85) + 26 * noise(x / 95, y / 95, z / 95) + 7 * noise(x / 31, y / 31, z / 31), big = .55 + .9 * noise(x / 120 + 9, y / 120, z / 120), q = u / 52 - floor(u / 52), saw = q < .72 ? (q / .72) ** 1.35 : 1 - step3(.72, 1, q) ** .8, u2 = u + .7 * z + 15 * noise(x / 40, y / 40 + 7, z / 40), q2 = u2 / 19 - floor(u2 / 19), s2 = q2 < .7 ? q2 / .7 : (1 - q2) / .3; v += field * (max(0, big) * 11.5 * saw + .9 * s2 - 1.5); }
      // The canyon and the mesas are layered: benches and faces.
      const rock = de * max(step3(105, 60, red), step3(.5, .8, s)) * step3(6, 11, v0) * step3(.3, .6, s); if (rock > .01) { const w = v + 1.3 * noise(x / 45, y / 45, z / 45) + .4 * noise(x / 9, y / 9, z / 9); v = lerp(v, v + steps(w, 5.2, .5) - w, rock * .9); }
      v = mesa(g, h, x, y, z, v);
    }
    if (sn > .05 && v > 3) { const u = x * .8 + z * .6, n = noise((x - u * .55) / 9, y / 9, (z - u * .45) / 9 + u / 46), m = 1 - abs(noise((x - u * .5) / 23, y / 23, (z - u * .4) / 23 + u / 90)); v += sn * step3(.7, .35, s) * (.42 * n + 1.1 * m * m - .5); const gl = D.near2('melt', x, y, z); if (gl < 40) { const t = D.valleys.melt.at, k = step3(33, 20, gl) * step3(60, 120, t), c = t / 15 + 1.1 * noise(x / 30, y / 30, z / 30) + gl * gl * .0012; v += k * (4.2 * (1 - (gl / 33) ** 2) - 3.1 * step3(.76, .9, abs((c - floor(c)) * 2 - 1)) * step3(-.35, .2, noise(x / 26, y / 26, z / 26 + 4))); } }
    if (go > .05) { const d = at('vines', x, y, z), k = go * step3(78, 48, d) * step3(.12, .22, s) * step3(16, 22, d); if (k > .01) v = lerp(v, steps(v, 2.1, .66), k); }
    if (mo > .05) { const d = at('lanterns', x, y, z), k = mo * step3(74, 46, d) * step3(.1, .2, s) * step3(17, 24, d); if (k > .01) v = lerp(v, steps(v, 2.6, .62), k); }
    // Bare mountain: tilted beds stand out of steep faces.
    if (pk > .05 && s > .5) { const u = v + x * .3 - z * .36 + 9 * noise(x / 50, y / 50, z / 50), q = u / 11, t = q - floor(q), here = step3(.05, .45, noise(x / 44, y / 44 + 9, z / 44)); v += pk * step3(.6, 1.1, s) * (here * (1.7 * step3(0, .3, t) * step3(1, .6, t) - .6) + 2.4 * (1 - 2 * abs(noise(x / 15, y / 15 + 5, z / 15))) + 1.2 * (1 - 2 * abs(noise(x / 6, y / 6, z / 6))) + .5 * noise(x / 2.6, y / 2.6, z / 2.6)); }
    if (pk > .5 && v > 90) v = D.crag(x, y, z, v); if (pk > .5) v = D.shelve(x, y, z, v);
    // Sea cliffs: ledges, ribs and gullies.
    const cf = cliff[L] * step3(46, 24, coast[L]) * step3(1.2, 3, v) * step3(.5, 1, s); if (cf > .02) { const q = v + 3 * noise(x / 30, y / 30, z / 30); v = max(.4, v + cf * (.7 * (steps(q, 7.5, .42) - q) + 1.7 * (1 - 2 * abs(noise(x / 9, y / 9, z / 9))) + .5 * noise(x / 3, y / 3, z / 3))); }
    if (v0 < 12) v = D.tower(x, y, z, v); else if (mo > .3) v = D.tower(x, y, z, v);
    out[L] = v0 > .3 ? max(.15, v) : v;
  }, f, f + 1);
}
// How much may grow: groves and clearings; little on steep ground, nothing on roads, in water and at places.
export function growth(g, [h, road, wet, out], places, f) {
  const p = places.map(([x, y, z, r]) => [x, y, z, (r + 1) ** 2, (r * 1.3 + 2) ** 2]), eye = D.maps.meadow;
  const lanes = [[eye(0, 0), eye(1, 0), 62, 620], [eye(0, 0), eye(-1, .02), 62, 240]].map(([a, b, from, to]) => ({ a: a.clone().multiplyScalar(R), f: b.clone().sub(a).normalize(), s: new V3().crossVectors(a, b).normalize(), from, to }));
  g.each((L, x, y, z) => {
    if (h[L] < .5) { out[L] = 0; return; } x *= R; y *= R; z *= R; const s = steepness(g, h, L); let k = clamp(.12 + 1.15 * step3(-.35, .5, fbm(x, y, z, 74, 3)) - .25 * step3(.2, .5, noise(x / 31, y / 31 + 8, z / 31)));
    k *= step3(1.05, .55, s) * (1 - step3(.02, .45, road[L])) * (1 - step3(.08, .6, wet[L]));
    for (const l of lanes) { const u = (x - l.a.x) * l.f.x + (y - l.a.y) * l.f.y + (z - l.a.z) * l.f.z; if (u > l.from && u < l.to) { const v = abs(x * l.s.x + y * l.s.y + z * l.s.z), w = 16 + u * .13; k *= 1 - .88 * step3(w * 1.25, w * .8, v); } }   // the town keeps its views of the mountains and the sea
    for (const q of p) { const dx = x - q[0], dy = y - q[1], dz = z - q[2], d = dx * dx + dy * dy + dz * dz; if (d < q[4]) k *= step3(q[3], q[4], d); } out[L] = k;
  }, f, f + 1);
}
