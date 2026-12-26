/* The unnamed: small lookouts, knolls, hollows and coves between the places, and where things to collect lie hidden. */
import { R, V3, clamp, tangent, toward, rng } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { KEYS } from './design.mjs';
const { max, min, cos, sin, abs, PI } = Math;
const _f = new V3(), _r = new V3(), _q = new V3();
const frame = d => { tangent(_f.set(.3, .5, .8), d); _r.crossVectors(d, _f); }, go = (d, a, m) => _q.copy(d).addScaledVector(_f, cos(a) * m / R).addScaledVector(_r, sin(a) * m / R).normalize();

// The way one would look from d: where the land falls away and the view is far. Gives the way and how wide the view is.
export function outlook(grid, h, d, eye = 1.7) { frame(d); const h0 = grid.at(h, d) + eye; let best = -1e9, way = null, sum = 0; for (let k = 0; k < 24; k++) { const a = k * PI / 12; let up = -.12, far = 0; for (let s = 8; s < 420; s *= 1.35) { const e = (max(0, grid.at(h, go(d, a, s))) - s * s / 9000 - h0) / s; if (e > up) { up = e; far = s; } } const v = far / 400 - up * 3; sum += v; if (v > best) { best = v; way = go(d, a, 40).clone(); } } return { f: toward(d, way), v: sum / 24 }; }

// How high the ground rises before someone at d who looks along f (metres per metre).
export function blocked(grid, h, d, f) { const x = new V3().crossVectors(d, f), h0 = grid.at(h, d) + 1.7; let up = 0; for (const a of [-.25, 0, .25]) for (let s = 6; s < 90; s *= 1.3) up = max(up, (grid.at(h, _q.copy(d).addScaledVector(f, cos(a) * s / R).addScaledVector(x, sin(a) * s / R).normalize()) - h0) / s); return up; }

// Small places, so that wherever one stands on land the next one is near.
export function views(grid, h, { places, free, coast, reg }, near = 84, most = 200) {
  const list = [], land = [], v = new V3(), pos = Object.values(places).map(p => [p.d, p.r]); grid.each(L => { if (h[L] > .4) land.push(L); });
  const dirs = land.map(L => grid.dir(L)), gap = new Float32Array(land.length).fill(1e9), close = (d, r) => { for (let i = 0; i < land.length; i++) { const m = dirs[i].distanceTo(d) * R - r * .5; if (m < gap[i]) gap[i] = m; } }; pos.forEach(p => close(...p));
  const at = new Map(land.map((L, i) => [L, i]));
  while (list.length < most) {
    let w = 0; for (let i = 1; i < gap.length; i++) if (gap[i] > gap[w]) w = i; if (gap[w] < near) break; const c = dirs[w]; let best = null;
    // Round there, the spot with the most character: high above what's round it, or snugly below it, and not too steep.
    for (let i = 0; i < land.length; i++) { if (dirs[i].distanceTo(c) * R > 44) continue; const L = land[i], d = dirs[i]; if (gap[i] < near * .45 || !free(d)) continue; frame(d); let ring = 0, steep = 0; const h0 = h[L]; for (let k = 0; k < 12; k++) { ring += grid.at(h, go(d, k * PI / 6, 24)); steep = max(steep, abs(grid.at(h, go(d, k * PI / 6, 5)) - h0) / 5); } const up = h0 - ring / 12, sc = (up > 0 ? min(8, up) * 1.25 : min(6, -up)) - max(0, steep - .22) * 14 + (coast[L] < 26 && coast[L] > 6 ? 2.5 : 0) - dirs[i].distanceTo(c) * R * .05; if (!best || sc > best.sc) best = { sc, L, d: d.clone(), up, steep, h: h0 }; }
    if (!best) { gap[w] = 0; continue; }
    const { L, d, up } = best, { f, v: wide } = outlook(grid, h, d), sea = coast[L] < 34, name = sea && best.h < 4 ? 'cove' : up > 3.2 || (sea && best.h > 9) ? 'lookout' : up > 1.2 ? 'knoll' : up < -1.3 ? 'hollow' : 'glade'; let r = 0; for (let i = 1; i < 8; i++) if (reg[i][L] > reg[r][L]) r = i;
    list.push({ d, f, r: clamp(6.6 - max(0, best.steep - .1) * 7, 4, 7) + (name === 'glade' ? .4 : 0), name, region: KEYS[r], kind: 'view' }); close(d, 6);
  }
  return list;
}

// Hiding places for things to collect: many kinds, spread evenly over the regions, never two near each other.
export function finds(grid, h, { places, roads, falls, bridges, rivers, coast, reg, water, growth, road, wet }, want = 45, apart = 25.5) {
  const chance = rng(1907), pool = {}, add = (kind, d, f) => (pool[kind] ??= []).push({ d: d.clone(), f, s: chance() }), v = new V3();
  grid.each((L, x, y, z) => {
    const c = chance(); if (c > .34) return; const d = v.set(x, y, z), h0 = h[L]; if (h0 < -.9) { if (h0 > -7 && coast[L] > -75) add('sunk', d); return; } if (h0 < .5 || road[L] > .02) return;
    frame(d); let ring = 0, far = 0, steep = 0, wall = 0; for (let k = 0; k < 8; k++) { const a = grid.at(h, go(d, k * PI / 4, 4)), b = grid.at(h, go(d, k * PI / 4, 13)); ring += b; steep += abs(a - h0) / 32; wall = max(wall, (b - h0) / 13); far = max(far, (h0 - b) / 13); } ring /= 8;
    if (water[L] > .1 && h0 < water[L] - .7) return add('sunk', d); if (wet[L] > .5) { if (h0 > water[L] && c < .05) add('bank', d); return; } if (steep > .5) return;
    if (h0 - ring > 3.4) add('top', d); else if (wall > .75 && far > .5) add('ledge', d); else if (wall > .8) add('foot', d); else if (ring - h0 > 2.1) add('hollow', d); else if (coast[L] < 24 && h0 < 4 && c < .1) add('shore', d); else if (growth[L] > .82 && c < .06) add('grove', d); else if (growth[L] < .3 && c < .012) add('grass', d);
  });
  for (const f of falls) { const d = f.d.clone().addScaledVector(f.f, (f.top - f.foot) * .16 / R).normalize(); (pool.fall ??= []).push({ d, f: f.f, s: 0 }); } for (const b of bridges) add('bridge', b.d);
  for (const r of roads) for (let i = 4; i < r.pts.length - 4; i++) { const a = r.pts[i - 3], b = r.pts[i], c = r.pts[i + 3], p = b.clone().sub(a).normalize(), q = c.clone().sub(b).normalize(); if (p.dot(q) < .9) { const o = b.clone().multiplyScalar(2).sub(a).sub(c); o.addScaledVector(b, -o.dot(b)).normalize(); add('bend', b.clone().addScaledVector(o, (r.w + 3.5) / R).normalize()); } }
  const out = [], spots = Object.values(places), by = Object.fromEntries(KEYS.map(k => [k, 0])), regionOf = d => { const L = grid.nearest(d); let r = 0; for (let i = 1; i < 8; i++) if (reg[i][L] > reg[r][L]) r = i; return coast[L] < -14 && r !== 3 ? 'sea' : KEYS[r]; };
  const ok = d => grid.at(h, d) > -8 && !out.some(o => o.d.distanceTo(d) * R < apart) && !spots.some(p => p.d.distanceTo(d) * R < p.r + 3); for (const k in pool) { pool[k].sort((a, b) => a.s - b.s); for (const c of pool[k]) c.region = regionOf(c.d); }
  const kinds = Object.keys(pool); for (let round = 0; round < 90; round++) for (let k = 0; k < kinds.length; k++) for (const r of KEYS) { if (by[r] >= want) continue; const list = pool[kinds[k]], c = list.find(c => !c.used && c.region === r && (c.used = 1) && ok(c.d)); if (c) { out.push({ i: out.length, kind: kinds[k], d: c.d, f: c.f || outlook(grid, h, c.d).f, region: r }); by[r]++; } }
  return out;
}
