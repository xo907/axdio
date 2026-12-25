/* How plants grow, in metres, foot at 0, y up. A skeleton: { branches: [{ p: [[x, y, z, radius], ...], lobe, seed, from }], twigs: [{ p, dir, out, lobe, seed }] }.
   Broad crowns: masses of leaves (lobes) are set first, by hand or by rule; then branches grow from the trunk towards free room inside
   them, as real ones grow towards light (space colonization, Runions et al. 2007), and their thickness follows from how much hangs on them. */
import { V3, rng, clamp, lerp, step3 } from '/web/app/planet/core/math.js';
const { sin, cos, sqrt, min, max, abs, PI, floor, hypot, log } = Math, TAU = PI * 2;
export const v = (x, y, z) => new V3(x, y, z);
export const wild = (r, k = 1) => { const u = r() * 2 - 1, a = r() * TAU, s = sqrt(1 - u * u); return v(s * cos(a) * k, u * k, s * sin(a) * k); };       // a direction by chance
// Soft noise along a line or in space, about -1 to 1.
const h1 = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 2147483648 - 1; };
export function noise(x, y = 0, z = 0, s = 0) { const i = floor(x), j = floor(y), k = floor(z), q = t => t * t * (3 - 2 * t), a = q(x - i), b = q(y - j), c = q(z - k); let o = 0; for (let n = 0; n < 8; n++) { const u = n & 1, w = n >> 1 & 1, e = n >> 2; o += h1(i + u, j + w, k + e, s) * (u ? a : 1 - a) * (w ? b : 1 - b) * (e ? c : 1 - c); } return o; }
// A smooth line through points [x, y, z, radius], n pieces between two of them.
export function curve(pts, n = 6) { const q = i => pts[clamp(i, 0, pts.length - 1)], c = (a, b, d, e, t) => b + .5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a))), o = []; for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < n; k++) { const t = k / n; o.push([0, 1, 2, 3].map(j => c(q(i - 1)[j], q(i)[j], q(i + 1)[j], q(i + 2)[j], t))); } o.push([...pts.at(-1)]); return o; }

/* ---- Broad crowns ---- */
/* o: { seed, trunk: lines [[x, y, z, r], ...] that are there from the start (the first is the trunk), lobes: [{ p, r: [x, y, z half sizes], n: weight }], many: points to reach for,
        step, reach, kill (m), up: how much shoots turn to the sky, base: the trunk's radius, tip: a twig's, gnarl } */
export function crown(o) {
  const r = rng(o.seed), { step = .42, reach = 4.2, kill = .85, up = .12, tip = .011, gnarl = .06, many = 2600 } = o, X = [], par = [], lobeOf = [], fixed = [];
  const add = (x, y, z, p, l) => { X.push(x, y, z); par.push(p); lobeOf.push(l); return par.length - 1; };
  o.trunk.forEach((line, li) => { const c = curve(line, 8); let from = -1, far = 0; if (li) { let best = 1e9; for (let i = 0; i < par.length; i++) { const d = hypot(X[i * 3] - c[0][0], X[i * 3 + 1] - c[0][1], X[i * 3 + 2] - c[0][2]); if (d < best) { best = d; from = i; } } } let last = c[0]; if (from < 0) from = add(...c[0].slice(0, 3), -1, -1); for (const p of c) { far = hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]); if (far >= step * .95) { from = add(p[0], p[1], p[2], from, -1); last = p; } } });
  for (let i = 0; i < par.length; i++) fixed.push(i);
  // Points to reach for: more of them near the skin of a lobe than inside it, more above than below.
  const A = [], sum = o.lobes.reduce((s, l) => s + (l.n ?? l.r[0] * l.r[1] * l.r[2]), 0); o.lobes.forEach((l, li) => { const n = Math.round(many * (l.n ?? l.r[0] * l.r[1] * l.r[2]) / sum); for (let i = 0; i < n; i++) { const d = wild(r), q = .35 + .65 * r() ** .45; if (d.y < -.35 && r() < .6) d.y *= -.6; A.push([l.p.x + d.x * l.r[0] * q, l.p.y + d.y * l.r[1] * q, l.p.z + d.z * l.r[2] * q, li, -1, 1e9]); } });
  let from = 0; const kids = new Map(); for (let turn = 0; turn < 260 && A.length; turn++) {
    const n = par.length; for (const a of A) for (let i = from; i < n; i++) { const d = (a[0] - X[i * 3]) ** 2 + (a[1] - X[i * 3 + 1]) ** 2 + (a[2] - X[i * 3 + 2]) ** 2; if (d < a[5]) { a[5] = d; a[4] = i; } } from = n;
    const pull = new Map(); for (const a of A) { const far = sqrt(a[5]); if (turn > 40 || far < reach) { const i = a[4], p = pull.get(i) || [0, 0, 0, a[3]]; p[0] += (a[0] - X[i * 3]) / far; p[1] += (a[1] - X[i * 3 + 1]) / far; p[2] += (a[2] - X[i * 3 + 2]) / far; pull.set(i, p); } } if (!pull.size) break;
    let grew = 0; for (const [i, p] of pull) { const w = wild(r, .22), q = par[i], l = hypot(p[0], p[1], p[2]) || 1; let dx = p[0] / l + w.x, dy = p[1] / l + w.y + up, dz = p[2] / l + w.z; if (q >= 0) { dx += (X[i * 3] - X[q * 3]) / step * .55; dy += (X[i * 3 + 1] - X[q * 3 + 1]) / step * .55; dz += (X[i * 3 + 2] - X[q * 3 + 2]) / step * .55; } const m = step / (hypot(dx, dy, dz) || 1), k = kids.get(i) || 0; if (k > 2) continue; kids.set(i, k + 1); add(X[i * 3] + dx * m, X[i * 3 + 1] + dy * m, X[i * 3 + 2] + dz * m, i, p[3]); grew++; }
    if (!grew) break; for (let j = A.length - 1; j >= 0; j--) { const a = A[j]; for (let i = n; i < par.length; i++) if ((a[0] - X[i * 3]) ** 2 + (a[1] - X[i * 3 + 1]) ** 2 + (a[2] - X[i * 3 + 2]) ** 2 < kill * kill) { A[j] = A.at(-1); A.pop(); break; } }
  }
  return dress(o, X, par, lobeOf, fixed.length, r, tip, gnarl, step);
}
// From loose nodes to branches with thickness, and where leaves hang.
function dress(o, X, par, lobeOf, fixed, r, tip, gnarl, step) {
  const n = par.length, kid = Array.from({ length: n }, () => []), load = new Float64Array(n); for (let i = 1; i < n; i++) if (par[i] >= 0) kid[par[i]].push(i); for (let i = n - 1; i >= 0; i--) { if (!kid[i].length) load[i] = 1; if (par[i] >= 0) load[par[i]] += load[i]; }
  const e = log(load[0]) / log(o.base / tip), R = Float64Array.from(load, l => tip * l ** (1 / e)); for (let k = 0; k < 3; k++) for (let i = 1; i < n; i++) if (par[i] >= 0 && kid[i].length === 1) for (let c = 0; c < 3; c++) X[i * 3 + c] = lerp(X[i * 3 + c], (X[par[i] * 3 + c] + X[kid[i][0] * 3 + c]) / 2, .5);
  const branches = [], st = [[0, -1, 0]]; while (st.length) { const [from, before, deep] = st.pop(), p = []; if (before >= 0) p.push(before); let i = from; for (;;) { p.push(i); if (!kid[i].length) break; let best = kid[i][0]; for (const k of kid[i]) if (load[k] > load[best] || i < fixed && k < fixed && best >= fixed) best = k; for (const k of kid[i]) if (k !== best) st.push([k, i, deep + 1]); i = best; }
    const s = r() * 1e6 | 0, b = { seed: r(), lobe: lobeOf[p.at(-1)], deep, first: before < 0, p: p.map((j, k) => { const w = min(1, k / 3) * gnarl * (deep ? 1 : .5) * min(2.2, .4 + R[j] * 5), t = k * step; return [X[j * 3] + noise(t * .55, 0, 0, s) * w, X[j * 3 + 1] + noise(t * .55, 9, 0, s) * w * .7, X[j * 3 + 2] + noise(t * .55, 0, 9, s) * w, k === 0 && before >= 0 ? min(R[j], R[p[1]] * 1.15) : R[j]]; }) }; branches.push(b); }
  // Leaves hang where it's thin enough.
  const thin = o.thin ?? .03, twigs = []; for (const b of branches) for (let k = 1; k < b.p.length; k++) { const p = b.p[k], q = b.p[k - 1]; if (p[3] > thin || b.lobe < 0) continue; const end = k === b.p.length - 1, l = o.lobes[b.lobe], dir = v(p[0] - q[0], p[1] - q[1], p[2] - q[2]).normalize(); for (let j = end ? 0 : 1; j < 2; j++) { const t = end && !j ? 1 : r(), at = v(lerp(q[0], p[0], t), lerp(q[1], p[1], t), lerp(q[2], p[2], t)); twigs.push({ p: at, dir, out: v((at.x - l.p.x) / l.r[0], (at.y - l.p.y) / l.r[1] + .15, (at.z - l.p.z) / l.r[2]), lobe: b.lobe, seed: b.seed, end }); } }
  return { branches, twigs };
}
/* Keeps so many of them, as evenly spread as can be: again and again the one with the most room round it. */
export function thinOut(twigs, many, r) { if (twigs.length <= many) return twigs; const left = twigs.map(t => ({ t, d: 1e9, w: t.end ? 1.5 : 1 })), out = []; let next = floor(r() * left.length); for (let k = 0; k < many; k++) { const a = left[next]; out.push(a.t); a.d = -1; let best = -1; for (let i = 0; i < left.length; i++) { const b = left[i]; if (b.d < 0) continue; const d = b.t.p.distanceToSquared(a.t.p); if (d < b.d) b.d = d; if (best < 0 || b.d * b.w > left[best].d * left[best].w) best = i; } if (best < 0) break; next = best; } return out; }
