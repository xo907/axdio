/* Places get level ground that melts into the land round it. Roads find their way over the real ground, are smoothed, and
   then all of them together are cut into the slopes. */
import { R, V3, POLE, clamp, lerp, step3, near, toward } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { Line } from './design.mjs';
import { around, along } from './water.mjs';
const { min, max, abs, sin, cos } = Math;

// Level ground of radius r at height v; its edge wanders, so no circle shows. keep(sample): how much of the ground there has to stay.
export function flatten(grid, h, d, r, v, soft = r * .8 + 5, keep = () => 0) {
  const s = r * .7 + 5; around(grid, d, r + soft * 2, (L, q, x, y, z) => { const e = q <= r ? q : r + (q - r) * (1 + .5 * noise(x / s, y / s, z / s)); h[L] = lerp(h[L], v, (1 - step3(r * .97, r + soft, e)) * (1 - keep(L))); });
}
// The last word on a place: exactly level over all of it, whatever was cut or filled near it since.
export function settle(grid, h, water, bed, bare, { d, r, h: v }) { around(grid, d, r + 5, (L, q) => { if (!bed[L] && (water[L] < .05 || h[L] > water[L] - .05)) h[L] = lerp(v, h[L], q < r + 1.3 ? 0 : max(bare[L], step3(r + 1.3, r + 5, q))); }); }
export function level(grid, h, d, r) { let s = 0, t = 0; around(grid, d, r, (L, q) => { const w = 1 - q / r * .6; s += w * h[L]; t += w; }); return s / t; }

export class Ways {
  constructor(grid, h, water, avoid, pin) {
    const n = grid.size; Object.assign(this, { grid, h, water, pin, roads: [], cost: new Float32Array(n), from: new Int32Array(n), done: new Uint8Array(n), on: new Uint8Array(n), hard: new Float32Array(n) });
    // How unpleasant each sample is to cross: steep ground, water, and a little chance so that ways wind.
    grid.each((L, x, y, z) => { let s = 0; for (let k = 0; k < 8; k++) s = max(s, abs(h[grid.canon[L + grid.off[k]]] - h[L]) / grid.far(L, k)); const wet = h[L] < water[L]; this.hard[L] = 1 + .55 * noise(x * R / 36, y * R / 36, z * R / 36) + (s > .22 ? (s - .22) * 5 : 0) + (wet ? 11 : 0) + (h[L] < .5 && !wet ? 12 : 0) + (h[L] < -.8 && water[L] <= 0 ? 60 : 0) + avoid(L); }); grid.sync(this.hard);
    const o = grid.off; this.steps = []; for (let k = 0; k < 8; k++) this.steps.push([o[k], 0], [o[k], o[(k + 1) % 8]]);
  }
  // The easiest way from a to b (or, without b, to any road there is), as samples. again: whether to use roads there are.
  find(a, b, steep, again) {
    const { grid, h, cost, from, done, on, hard, steps } = this, { canon } = grid, L0 = grid.nearest(a), goal = b ? grid.nearest(b) : -1, p = new V3(), q = new V3(), heap = [], key = [];
    cost.fill(1e18); done.fill(0); const push = (L, k) => { let i = heap.length; heap.push(L); key.push(k); while (i) { const j = i - 1 >> 1; if (key[j] <= k) break; heap[i] = heap[j]; key[i] = key[j]; i = j; } heap[i] = L; key[i] = k; };
    const pop = () => { const L = heap[0], l = heap.pop(), k = key.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let j = 2 * i + 1; if (j >= n) break; if (j + 1 < n && key[j + 1] < key[j]) j++; if (key[j] >= k) break; heap[i] = heap[j]; key[i] = key[j]; i = j; } heap[i] = l; key[i] = k; } return L; };
    cost[L0] = 0; from[L0] = L0; push(L0, 0); let end = -1;
    while (heap.length) {
      const L = pop(); if (done[L]) continue; done[L] = 1; if (L === goal || (!b && on[L] > 1 && L !== L0)) { end = L; break; } grid.dir(L, p);
      for (const [s, t] of steps) { let m = canon[L + s]; if (t) m = canon[m + t]; if (done[m] || m === L) continue; grid.dir(m, q); const d = p.distanceTo(q) * R, g = abs(h[m] - h[L]) / d, c = cost[L] + d * ((on[m] ? (again ? .45 : 4) : 1) * (hard[L] + hard[m]) / 2 + g * 6 + (g > steep ? (g - steep) * 150 : 0)); if (c < cost[m]) { cost[m] = c; from[m] = L; push(m, c + (b ? q.distanceTo(b) * R * .4 : 0)); } }
    }
    if (end < 0) return null; const out = [end]; while (out[out.length - 1] !== L0) out.push(from[out[out.length - 1]]); return out.reverse();
  }
  // One more road from a to b, or to the nearest road there is. Where roads run already it uses them: only what's new is
  // built (the longest new piece), and joined to them.
  add(key, w, stops, { steep = .12, trim = 0, height } = {}) {
    let path = []; for (let i = 0; i < max(1, stops.length - 1); i++) { const p = this.find(stops[i], stops[i + 1], steep, true); if (!p) return null; path.push(...p.slice(i ? 1 : 0)); }
    for (let i = 0; i < path.length; i++) { const j = path.lastIndexOf(path[i], i + 40); if (j > i) path.splice(i, j - i); } if (trim) path = path.filter(L => this.grid.dir(L).distanceTo(stops[0]) * R > trim); let from = 0, long = 0; for (let i = 0, s = 0; i <= path.length; i++) if (i === path.length || this.on[path[i]] === 2) { if (i - s > long) { long = i - s; from = s; } s = i + 1; }
    if (long < 3) return null; const joined = [from > 0, from + long < path.length]; path = path.slice(max(0, from - 1), from + long + 1); return this.lay(key, w, steep, path, joined[0] ? this.join(path[0]) : [this.grid.dir(path[0]), height], joined[1] ? this.join(path[path.length - 1]) : []);
  }
  join(L) { const e = this.grid.dir(L); let best = 1, out = null; for (const r of this.roads) r.pts.forEach((p, i) => { const d = p.distanceTo(e); if (d < best) { best = d; out = [p, r.v[i]]; } }); return out; }
  // One long way round through all points, ending where it starts.
  loop(key, w, stops, steep = .12) {
    let all = []; stops.forEach((s, i) => { const p = this.find(s, stops[(i + 1) % stops.length], steep); if (!p) throw new Error('no way round at stop ' + i); for (const L of p) for (const o of this.grid.off) this.on[this.grid.canon[L + o]] = 1; all.push(...p.slice(1)); });
    for (let i = 0; i < all.length; i++) { const j = all.lastIndexOf(all[i], i + 60); if (j > i) all.splice(i, j - i); }                                   // no going there and back
    all = [all[all.length - 1], ...all]; return this.lay(key, w, steep, all, [stops[0]], [stops[0]]);
  }
  // A road along a line that the plan has made room for (a shelf, a ramp). Others may only join it at its lower end.
  along(key, w, line, steep = .14) {
    const { grid, on } = this, pts = soften(line.pts.map(p => p[0]), 4, 2), ends = [pts[0], pts[pts.length - 1]].map(d => grid.nearest(d)), [a, b] = ends.map(L => on[L] ? this.join(L) || [] : []), was = on.slice(); if (a[0]) pts[0] = a[0]; if (b[0]) pts[pts.length - 1] = b[0];
    this.lay(key, w, steep, pts.map(d => grid.nearest(d)), a, b, pts); on.forEach((x, L) => { if (x > 1 && was[L] < 2) on[L] = 1; }); on[(line.pts[0][1] < line.pts[line.m - 1][1] ? ends[0] : ends[1])] = 2;
  }
  lay(key, w, steep, path, [a, ha], [b, hb], pts) {
    const { grid } = this; pts ??= soften(path.map(L => grid.dir(L)), 4, 12, a, b || grid.dir(path[path.length - 1])); const road = { key, w, pts, v: grade(grid, this.h, this.water, pts, steep * 1.12, this.pin, ha, hb) }; this.roads.push(road);
    for (const L of path) for (const o of grid.off) { const m = grid.canon[L + o]; this.on[m] = max(this.on[m], 1); } for (const L of path) this.on[L] = 2; return road;
  }
}
// Trails down a steep hill from d, one for each of 48 ways to set out: each keeps to one slope and so winds round the hill
// until the ground is as low as `foot`. off: how far it is from the ground at worst.
export function trails(grid, h, d, steep, foot) {
  const out = []; for (let k = 0; k < 48; k++) {
    let at = d, v = grid.at(h, d), way = near(d, toward(d, POLE), sin(k * .1309), cos(k * .1309)).sub(d).normalize(), off = 0; const pts = [d];
    while (pts.length < 300 && grid.at(h, at) > foot) { let best = 1e9, to = null, e0 = 0; v -= steep * 3; for (let a = -.6; a < .61; a += .05) { const q = near(at, way, sin(a) * 3, cos(a) * 3), e = abs(grid.at(h, q) - v), s = e + a * a * 2.2; if (s < best) { best = s; to = q; e0 = e; } } if (pts.length > 4) off = max(off, e0); way = to.clone().sub(at); way.addScaledVector(to, -way.dot(to)).normalize(); pts.push(at = to); }
    out.push({ pts, off, steep, end: at });
  } return out;
}
// Points -> a smooth line of points every step metres; the ends stay where they are.
export function soften(p, step = 4, rounds = 12, a = p[0], b = p[p.length - 1]) {
  p = p.slice(); if (p.length < 2) p = [a, b]; p[0] = a; p[p.length - 1] = b;
  const even = () => { let long = 0; const s = [0]; for (let i = 1; i < p.length; i++) s.push(long += p[i].distanceTo(p[i - 1]) * R); const n = max(1, Math.round(long / step)), o = []; for (let k = 0, i = 1; k <= n; k++) { const t = long * k / n; while (i < p.length - 1 && s[i] < t) i++; o.push(p[i - 1].clone().lerp(p[i], clamp((t - s[i - 1]) / (s[i] - s[i - 1] || 1))).normalize()); } return o; };
  p = even(); for (let r = 0; r < rounds; r++) p = p.map((v, i) => i && i < p.length - 1 ? v.clone().multiplyScalar(2).add(p[i - 1]).add(p[i + 1]).normalize() : v); return even();
}
// The height of the road at each point: the ground's, but never steeper than `steep`, over the water where there is some,
// and exactly `pin(point)` where that gives a height. The mean of the highest and the lowest line that keep to the slope.
export function grade(grid, h, water, pts, steep, pin = () => null, a, b) {
  const n = pts.length, s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + pts[i].distanceTo(pts[i - 1]) * R);
  const low = pts.map(p => { const w = grid.at(water, p), g = grid.at(h, p); return g < w ? w + 1.1 : max(.7, w > .1 ? w + .5 : 0); }), pins = pts.map(pin); if (a != null) pins[0] = a; if (b != null) pins[n - 1] = b;
  const rise = s.map((x, i) => i ? steep * (x - s[i - 1]) : 0), held = pins.map((p, i) => p == null ? -1 : i).filter(i => i >= 0); for (let k = 1; k < held.length; k++) { const i = held[k - 1], j = held[k], m = abs(pins[i] - pins[j]) / (s[j] - s[i]) * 1.01; if (m > steep) for (let q = i + 1; q <= j; q++) rise[q] = m * (s[q] - s[q - 1]); }       // only between two that ask for more is it steeper
  const under = v => { v = v.slice(); for (let i = 1; i < n; i++) v[i] = min(v[i], v[i - 1] + rise[i]); for (let i = n - 2; i >= 0; i--) v[i] = min(v[i], v[i + 1] + rise[i + 1]); return v; }, over = v => under(v.map(x => -x)).map(x => -x);
  const top = under(pins.map(p => p ?? 1e6)), foot = over(pins.map(p => p ?? -1e6)); let v = pts.map((p, i) => clamp(max(grid.at(h, p), low[i]), foot[i], top[i]));
  for (let r = 0; r < 10; r++) v = v.map((x, i) => pins[i] ?? (i && i < n - 1 ? (v[i - 1] + 2 * x + v[i + 1]) / 4 : x));
  const u = under(v), o = over(v), wet = over(low); v = u.map((x, i) => clamp(max((x + o[i]) / 2, wet[i]), foot[i], top[i])); for (let r = 0; r < 4; r++) v = v.map((x, i) => pins[i] ?? (i && i < n - 1 ? (v[i - 1] + 2 * x + v[i + 1]) / 4 : x)); return v;
}
// Where a road runs far above or below the ground, the land itself comes to meet it, wide and soft, or there'd be dams and
// trenches. Cutting and filling does the rest.
export function meet(grid, h, water, wet, { pts, v }) {
  let e = pts.map((p, i) => v[i] - max(grid.at(h, p), grid.at(water, p))); for (let r = 0; r < 4; r++) e = e.map((x, i) => ((e[i - 1] ?? x) + 2 * x + (e[i + 1] ?? x)) / 4);
  for (let i = 0; i < e.length; i++) {
    if (abs(e[i]) < 1.2) continue; let j = i, most = 0; while (j < e.length && abs(e[j]) >= 1.2) most = max(most, abs(e[j++])); const a = max(0, i - 3), b = min(e.length, j + 3); i = j; if (b - a < 4) continue;
    along(grid, new Line(pts.slice(a, b).map((p, k) => [p, e[a + k] * min(1, (k + (a ? 0 : 4)) / 4, (b - a - 1 - k + (b < e.length ? 0 : 4)) / 4)]), 1e9), 9 + 4.5 * most, (L, d, l) => { const o = l.o[0], k = 1 - step3(0, 9 + 4.5 * abs(o), d); if (k > 0 && h[L] > .3) h[L] = max(.3, h[L] + o * k * (1 - wet[L])); });
  }
  grid.sync(h);
}
// Cuts all roads into the ground at once: level across, the hill above cut back, the slope below filled up. Where two meet
// their heights blend. The bed of a river stays free under a bridge. rock: a trail on a mountainside, with steep walls and little earth moved.
export function cutRoads(grid, h, water, mask, bare, roads) {
  const n = grid.size, sum = new Float32Array(n), all = new Float32Array(n), up = new Float32Array(n).fill(1e9), down = new Float32Array(n).fill(-1e9), much = new Float32Array(n), hit = [];
  for (const r of roads) { const line = new Line(r.pts.map((p, i) => [p, r.v[i]]), 1e9), half = r.w / 2; r.line = line;
    along(grid, line, half + 12, (L, d, l) => { if (up[L] > 1e8) hit.push(L); const v = l.o[0], e = d - half - .35, k = max(0, 1 - d / (half + 2.2)) ** 2; if (k) { sum[L] += k * v; all[L] += k; } const o = max(0, e), q = r.rock ? 4.5 : 1; up[L] = min(up[L], v + (o * .3 + o * o * .1) * q); down[L] = max(down[L], v - (o * .18 + o * o * .085) * q); much[L] = max(much[L], step3(half + 12, half + 5, d)); const m = 1 - step3(half * .5, half * 1.3, d); bare[L] = max(bare[L], m); if (!r.run) mask[L] = max(mask[L], m); }); }
  for (const L of hit) { if ((water[L] > .05 && h[L] < water[L] - .05) || (h[L] < -.2 && !all[L])) continue; const v = all[L] ? sum[L] / all[L] : 0, on = min(1, all[L] * 14), g = clamp(h[L], min(down[L], up[L]), max(down[L], up[L])); h[L] = lerp(lerp(h[L], g, much[L]), v, on); }
}
// Where roads cross water: middle, direction, length and height of each bridge.
export function bridges(grid, h, water, roads) {
  const out = []; for (const r of roads) for (let i = 1, a = -1; i < r.pts.length; i++) { const p = r.pts[i], wet = i < r.pts.length - 1 && grid.at(water, p) > .1 && grid.at(h, p) < grid.at(water, p); if (wet && a < 0) a = i - 1; if (!wet && a >= 0) { const b = i, m = a + b >> 1, d = r.pts[a].clone().add(r.pts[b]).normalize(), f = r.pts[b].clone().sub(r.pts[a]).normalize(), long = r.pts[a].distanceTo(r.pts[b]) * R; if (long < 60 && !out.some(q => q.d.distanceTo(d) * R < 9)) out.push({ key: r.key, d, f: f.addScaledVector(d, -f.dot(d)).normalize(), w: r.w, long, h: max(r.v[a], r.v[b], r.v[m]) }); a = -1; } } return out;
}
