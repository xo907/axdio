/* Lakes, rivers and brooks: levels that only ever go down, beds carved for them, banks that slope to them. */
import { R, V3, lerp, step3 } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { Line, smin } from './design.mjs';
import { soften } from './ways.mjs';
const { min, max, sqrt } = Math;

// Every sample within r metres of dir c: fn(L, distance, x, y, z in metres).
export function around(grid, c, r, fn) {
  const { canon } = grid, seen = new Set(), L0 = grid.nearest(c), todo = [L0], v = new V3(); seen.add(L0);
  while (todo.length) { const L = todo.pop(); grid.dir(L, v); const d = v.distanceTo(c) * R; if (d > r) continue; fn(L, d, v.x * R, v.y * R, v.z * R); for (const o of grid.off) { const m = canon[L + o]; if (!seen.has(m)) { seen.add(m); todo.push(m); } } }
}
// Every sample within r metres of a line: fn(L, distance, line, x, y, z). The line is cut into pieces so each sample only looks at those near it.
export function along(grid, line, r, fn) {
  const { canon } = grid, size = 24, parts = [], best = new Map(), v = new V3();
  for (let i = 0; i < line.m - 1; i += size) parts.push(new Line(line.pts.slice(i, min(line.m, i + size + 1)), 1e9));
  parts.forEach((part, pi) => { const seen = new Set(), todo = []; for (const p of part.pts) { const L = grid.nearest(p[0]); if (!seen.has(L)) { seen.add(L); todo.push(L); } } while (todo.length) { const L = todo.pop(); grid.dir(L, v); const d = part.find(v.x * R, v.y * R, v.z * R); if (d > r) continue; const b = best.get(L); if (!b || d < b[0]) best.set(L, [d, pi]); for (const o of grid.off) { const m = canon[L + o]; if (!seen.has(m)) { seen.add(m); todo.push(m); } } } });
  for (const [L, [d, pi]] of best) { grid.dir(L, v); const x = v.x * R, y = v.y * R, z = v.z * R; parts[pi].find(x, y, z); fn(L, d, parts[pi], x, y, z); }
}
export const outside = (q, r, x, y, z) => q * (1 + .34 * noise(x / r / 1.1, y / r / 1.1, z / r / 1.1) + .12 * noise(x / r * 2.4, y / r * 2.4 + 7, z / r * 2.4) + .05 * noise(x / 8, y / 8, z / 8)) - r;       // metres from the shore of a lake
// kept: [dir, radius] of places the water has to stay out of.
export function lake(grid, h, water, wet, kept, { d, r, level, deep = min(5, r * .16) }) {
  kept = kept.filter(k => k[0].distanceTo(d) * R < r * 2.6 + 6 + k[1]).map(k => [k[0].x * R, k[0].y * R, k[0].z * R, k[1] + 2.5]);
  around(grid, d, r * 2.6 + 6, (L, q, x, y, z) => {
    let e = outside(q, r, x, y, z); for (const k of kept) { const m = k[3] - Math.hypot(x - k[0], y - k[1], z - k[2]); if (m > 0) { if (m > 1.5) return; e = max(e, m); } }
    if (e < 0) { h[L] = min(h[L], level - .12 - deep * (1 - (1 + e / r) ** 2) - .12 * min(3, -e)); water[L] = level; }
    else { h[L] = max(h[L], lerp(level + .1 + min(1.3, e * .09), h[L], step3(r * .3 + 3, r * .7 + 6, e))); h[L] = smin(h[L], level + .4 + e * .5 + e * e * .02, 2); if (e < 2.2) water[L] = level; }
    wet[L] = max(wet[L], 1 - step3(.5, 4 + r * .1, e));
  });
}
// Rivers cut into the shores of lakes: this closes them again, except for the river itself.
export function rim(grid, h, bed, { d, r, level }) { around(grid, d, r * 2 + 12, (L, q, x, y, z) => { const e = outside(q, r, x, y, z); if (e > 0 && e < 9 && !bed[L]) h[L] = max(h[L], level + .1 + .1 * min(e, 9 - e)); }); }
export function river(grid, h, water, wet, bed, line) { // points: [dir, level, width, how steep]
  along(grid, line, 17, (L, d, l, x, y, z) => {
    const lv = l.o[0], w = l.o[1] / 2 * (1 + .3 * noise(x / 10, y / 10, z / 10)), e = d - w, drop = step3(.3, .8, l.o[2]); if (e < 1.2) bed[L] = 1;
    if (h[L] < water[L] - .05 && water[L] > lv - .4 || e > 0 && h[L] < .1) return;
    if (e < 0) { h[L] = min(h[L], lv - .1 - min(.95, w * .42) * sqrt(max(0, 1 - (d / w) ** 2)) - .1); if (lv > .06) water[L] = max(water[L], lv); }
    else { const bank = lv + .08 + e * (.2 + 4 * drop) + e * e * .03; h[L] = e < 6 ? lerp(max(min(h[L], bank + .25 * e), lv + .1 + e * .04), smin(h[L], bank + 1, 2), step3(2, 6, e)) : smin(h[L], bank + 1, 2); if (e < 1.3 && lv > .06) water[L] = max(water[L], lv); }
    wet[L] = max(wet[L], 1 - step3(.2, 3 + w, e));
  });
}
// The points of a river along `path` (dirs, source first): never rising, never under a lake it still has to pass. w0 to w1: its width.
export function course(grid, h, water, path, w0, w1, kept = [], top = 1e9) {
  if (kept.length) { for (const p of path) for (const [d, r] of kept) { const m = p.distanceTo(d) * R, room = r + w1 / 2 + 2.5; if (m < room) { const o = p.clone().sub(d); o.addScaledVector(d, -o.dot(d)).normalize(); p.copy(d).addScaledVector(o, room / R).normalize(); } } path = soften(path, 3, 3); }
  const n = path.length, need = new Array(n), g = path.map(p => grid.at(h, p)), wl = path.map(p => { const w = grid.at(water, p); return w > .1 && grid.at(h, p) < w ? w : 0; }); for (let i = n - 1, m = 0; i >= 0; i--) need[i] = m = max(m, wl[i]);
  let lv = top; const pts = []; for (let i = 0; i < n; i++) { lv = max(need[i], 0, min(lv, wl[i] || min(g[i], g[min(n - 1, i + 1)] + .6) - .28)); pts.push([path[i], lv, lerp(w0, w1, i / (n - 1)), 0]); if (g[i] < -.4 && !wl[i]) break; }
  pts.forEach((p, i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)]; p[3] = (a[1] - b[1]) / max(1, a[0].distanceTo(b[0]) * R); }); return pts;
}
// Where a river drops: place of the lip, way it falls, levels above and below, width.
export function falls(key, pts) {
  const out = []; for (let i = 1; i < pts.length; i++) { let j = i; while (j < pts.length && pts[j - 1][1] - pts[j][1] > .45 * pts[j][0].distanceTo(pts[j - 1][0]) * R) j++; const a = pts[i - 1], b = pts[j - 1]; if (a[1] - b[1] > 2.5) { const f = b[0].clone().sub(a[0]); out.push({ key, d: a[0], f: f.addScaledVector(a[0], -f.dot(a[0])).normalize(), top: a[1], foot: b[1], w: a[2] }); } i = max(i, j); } return out;
}
// Brooks: the largest side arms of what's there, taken from how the rain really runs off.
export function brooks(grid, h, water, wet, bed, kept, flow, may, dry, most = 16) {
  const { order, rec, sea, count, flow: A } = flow, main = new Int32Array(grid.size).fill(-1), mouths = [], out = [];
  for (let i = count - 1; i >= sea; i--) { const L = order[i], r = rec[L]; if (main[r] < 0 || A[L] > A[main[r]]) main[r] = L; }
  for (let i = sea; i < count; i++) { const L = order[i], r = rec[L]; if (A[L] > 3800 && wet[L] < .9 && (wet[r] >= .9 || (h[r] <= 0 && h[L] > 0)) && may(L)) mouths.push(L); } mouths.sort((a, b) => A[b] - A[a]);
  for (const m of mouths) {
    if (out.length >= most) break; const p = []; let long = 0; for (let L = m; L >= 0 && A[L] > 1100 && long < 420 && wet[L] < .95; L = main[L]) { p.push(L); if (main[L] >= 0) long += grid.len[0][L % grid.S]; } if (long < 80 || p.some((L, i) => (wet[L] > .3 && i > 30) || dry(L))) continue;
    const raw = soften([rec[m], ...p].reverse().map(L => grid.dir(L)), 4, 6), path = raw.map((d, i) => { if (i < 3 || i > raw.length - 4) return d.clone(); const x = new V3().crossVectors(d, raw[i + 1].clone().sub(raw[i - 1])).normalize(); return d.clone().addScaledVector(x, 4.2 * noise(i / 6, m % 97, .5) / R).normalize(); }), pts = course(grid, h, water, path, 1.1, 2 + min(1.2, A[m] / 40000), kept); if (pts.length < 12) continue; river(grid, h, water, wet, bed, new Line(pts, 1e9)); out.push({ key: 'brook' + (out.length + 1), w: +pts[pts.length - 1][2].toFixed(1), pts });
  }
  return out;
}
