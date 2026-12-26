/* The last step on the ground. Where water ran straight along the grid it has left narrow trenches, like cuts with a knife:
   they are filled up to a smooth surface between their shoulders. Valleys stay, and so does everything in `keep`. */
import { R, V3, fromFace, lerp, step3 } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { around } from './water.mjs';
import * as D from './design.mjs';
const { min, max, abs, sin, cos, floor, PI } = Math;

// What must not change: places and the ground round them, roads and water with their edges, the sea, rock towers, mesas, the
// glacier's crevasses. 1: this itself; from 2 up: that many samples from it, there the filling fades.
const FADE = 7;
export function pins(grid, { h, water, wet, bed, road, bare, places }) {
  const { canon, off } = grid, keep = grid.make(), pin = L => { keep[L] = 1; }; for (const p of places) around(grid, p.d, p.r + (p.r > 40 ? 40 : p.kind === 'view' ? 8 : 12), pin); for (const s of D.towers) around(grid, s.d, s.r * 2.6 + 6, pin); for (const s of D.tables) around(grid, s.d, s.r + 42, pin);
  grid.each((L, x, y, z) => { if (h[L] < .3 || road[L] > 0 || bare[L] > 0 || bed[L] || (wet[L] > .02 && h[L] > water[L] - .6) || D.near2('melt', x * R, y * R, z * R) < 40) keep[L] = 1; });
  for (let t = 1; t < FADE + 3; t++) grid.each(L => { if (!keep[L]) for (const o of off) if (keep[canon[L + o]] === t) { keep[L] = t + 1; break; } }); return grid.sync(keep);
}
const pinned = k => k > 0 && k < 3;                                                                              // two samples of ground beside a road stay with it
// How deep the trench is that each sample lies in: how far it is below the lower one of two shoulders, looked for in 16
// directions, but never across something kept. Where the ground goes on rising further out it's a valley and doesn't count,
// and where all is rough (metres, a mean over 15 m, the least of nine so that the trench itself doesn't count) it takes more.
const REACH = [2, 4, 6, 8, 12], RIM = 28, SCALES = [[0, 1, .18, .6, 1.55], [1, 3, .22, 1, 1.55], [2, 4, .28, 1.4, 1.5]];          // samples; [near, far, least depth, more of it on rough ground, how much deeper seen from afar]
const lines = w => Array.from({ length: 16 }, (_, a) => { const c = cos(a * PI / 16), s = sin(a * PI / 16), flat = abs(c) >= abs(s), t = flat ? s / c : c / s, k = flat ? abs(c) : abs(s); return Array.from({ length: 12 }, (_, i) => { const n = i + 1, m = n * t, q = floor(m), on = (n, q) => flat ? n + q * w : n * w + q; return { far: n / k, a: on(n, q), b: on(n, q + 1), c: -on(n, q), d: -on(n, q + 1), t: m - q }; }); });
export function trenches(g, [h, keep, depth, wide, rough], _, f) {
  const { N, W, S } = g, w = N + 1 + 2 * RIM, H = new Float32Array(w * w), K = new Uint8Array(w * w), v = new V3(), dirs = lines(w), ring = [1, w + 1, w, w - 1].flatMap(d => [16 * d, -16 * d]), T = new Float64Array(5), P = new Float64Array(5), M = new Float64Array(5);
  for (let j = 0, o = 0; j < w; j++) for (let i = 0; i < w; i++, o++) { const x = i - RIM, y = j - RIM; if (x >= 0 && y >= 0 && x <= N && y <= N) { const L = f * S + (y + 1) * W + x + 1; H[o] = h[L]; K[o] = pinned(keep[L]); } else { fromFace(f, x / N * 2 - 1, y / N * 2 - 1, v); H[o] = g.at(h, v); K[o] = pinned(keep[g.nearest(v)]); } }
  let B = new Float32Array(w * w); for (let y = 4; y < w - 4; y++) for (let x = 4; x < w - 4; x++) { const o = y * w + x; B[o] = min(1, abs(H[o] - (H[o + 4] + H[o - 4] + H[o + 4 * w] + H[o - 4 * w]) / 4)); }
  for (const [a, b] of [[1, w], [w, 1]]) { const C = new Float32Array(w * w); for (let j = 0; j < w; j++) { let s = 0; for (let i = 0; i < w; i++) { s += B[j * b + i * a]; if (i > 16) s -= B[j * b + (i - 17) * a]; if (i > 7) C[j * b + (i - 8) * a] = s / 17; } } B = C; }
  const side = (o, line, a, b, out) => { let m = -1e9, r = 0; for (const p of line) { while (r < 5 && p.far > REACH[r] + .3) out[r++] = m; if (r > 4 || K[o + p[a]] || K[o + p[b]]) break; m = max(m, H[o + p[a]] * (1 - p.t) + H[o + p[b]] * p.t); } while (r < 5) out[r++] = m; };
  for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) {
    const o = (y + RIM) * w + x + RIM, v0 = H[o], L = f * S + (y + 1) * W + x + 1, bumps = rough[L] = min(B[o], ...ring.map(d => B[o + d])); if (K[o] || ![1, w, w + 1, w - 1].some(s => max(min(H[o + s * 2], H[o - s * 2]), min(H[o + s * 4], H[o - s * 4]), min(H[o + s * 6], H[o - s * 6])) > v0 + .1)) continue;
    T.fill(0); for (const l of dirs) { side(o, l, 'a', 'b', P); side(o, l, 'c', 'd', M); for (let r = 0; r < 5; r++) T[r] = max(T[r], min(P[r], M[r]) - v0); }
    for (const [a, b, least, more, most] of SCALES) if (T[a] >= least + more * bumps && T[b] <= T[a] * most) { depth[L] = T[b]; wide[L] = REACH[a]; break; }
  }
}
// Fills them; gives the number of samples it raised.
export function fill(grid, h, water, keep, depth, wide, rough) {
  const { canon, off, size } = grid, reach = new Float32Array(size), seen = new Uint8Array(size), list = [], a = new V3(); grid.sync(depth);
  // Only what hangs together (a string of pits does too) and is long for its width is a trench; the rest are dents.
  for (let L0 = 0; L0 < size; L0++) {
    if (canon[L0] !== L0 || seen[L0] || depth[L0] <= 0) continue; const part = [L0]; let deep = 0, w = 0, r = 0; seen[L0] = 1;
    for (let i = 0; i < part.length; i++) { const L = part[i]; deep = max(deep, depth[L]); w += wide[L]; r += rough[L]; for (const o of off) for (let m = L, k = 0; k < 3; k++) { m = canon[m + o]; if (!seen[m] && depth[m] > 0) { seen[m] = 1; part.push(m); } } }
    const farthest = p => { let q = -1, end; for (const L of part) { const d = grid.dir(L, a).distanceTo(p); if (d > q) { q = d; end = a.clone(); } } return [q * R, end]; }, long = farthest(farthest(grid.dir(L0))[1])[0], n = part.length;
    if (deep > .4 + r / n && long > max(6, 2.2 * w / n)) for (const L of part) { reach[L] = wide[L] * lerp(.85, .45, step3(.08, .3, rough[L])) + 1; list.push(L); }
  }
  // Their flanks belong to them, as far out as the trench is wide.
  for (let i = 0; i < list.length; i++) { const L = list[i]; for (let k = 0; k < 8; k++) { const m = canon[L + off[k]], r = reach[L] - grid.far(L, k); if (r > 0 && r > reach[m] + .01 && !pinned(keep[m])) { reach[m] = r; list.push(m); } } }
  const all = Int32Array.from(new Set(list)).sort(), n = all.length, by = new Int32Array(n * 8), u = h.slice(); for (let i = 0; i < n; i++) for (let k = 0; k < 8; k++) by[i * 8 + k] = canon[all[i] + off[k]];
  const mean = i => { const o = i * 8; return (u[by[o]] + u[by[o + 2]] + u[by[o + 4]] + u[by[o + 6]]) * .2 + (u[by[o + 1]] + u[by[o + 3]] + u[by[o + 5]] + u[by[o + 7]]) * .05; };
  // A skin stretched over each, held by the ground round it; the ground is raised to it, never cut (in lakes it stays well
  // under water), the creases are smoothed, and it gets the bumps of what's round it.
  for (let t = 0; t < 240; t++) for (let i = 0; i < n; i++) { const j = t & 1 ? n - 1 - i : i, L = all[j]; u[L] += 1.75 * (mean(j) - u[L]); }
  const up = Float32Array.from(all, L => max(0, min(u[L], h[L] < water[L] ? water[L] - .6 : 1e9) - h[L]) * (keep[L] ? step3(2, FADE + 3, keep[L]) : 1)); for (let i = 0; i < n; i++) u[all[i]] = h[all[i]] + up[i];
  for (let t = 0; t < 8; t++) for (let i = 0; i < n; i++) { const L = all[i]; u[L] = lerp(u[L], mean(i), .6 * step3(0, .25, up[i])); }
  for (let i = 0; i < n; i++) { const L = all[i]; grid.dir(L, a).multiplyScalar(R); h[L] = u[L] + min(rough[L], .35 * up[i]) * (2.4 * noise(a.x / 6.7, a.y / 6.7, a.z / 6.7) + .8 * noise(a.x / 2.9, a.y / 2.9 + 7, a.z / 2.9)); }
  grid.sync(h); return up.reduce((s, x) => s + (x > .05), 0);
}
