/* Axdio — The planet: things with crisp shapes, straight from their outlines: turned on a lathe, swept along a path, cut from
   a sheet, pressed from a plate. Each gives a mesh { P, N, U, T } (points, normals, metres along the surface, triangles)
   that move() puts in place and join() puts together. Everything has soft edges: nothing on this planet is razor sharp. */
import { turn, clamp } from '/web/app/planet/people/field.js';
const { sqrt, abs, min, max, sin, cos, PI, hypot, atan2, ceil } = Math;
export const TAU = PI * 2;
// How finely round things are divided: 1 near, less further away.
let fine = 1; export const detail = v => { fine = v; }; const few = (n, least = 3) => (fine === 1 ? n : max(min(n, least), Math.round(n * fine)));

export const empty = () => ({ P: [], N: [], U: [], T: [] });
export function join(...all) { const o = empty(); for (const m of all.flat()) { if (!m) continue; const n = o.P.length / 3; for (const v of m.P) o.P.push(v); for (const v of m.N) o.N.push(v); for (const v of m.U) o.U.push(v); for (const t of m.T) o.T.push(t + n); } return o; }
// Scale, turn, then put somewhere. at: [x, y, z], turn: [rx, ry, rz], size: number or [x, y, z], or basis: [X, Y, Z] (where its own axes point).
export function move(m, { at = [0, 0, 0], turn: r, size = 1, basis } = {}) {
  const s = Array.isArray(size) ? size : [size, size, size], q = r ? turn(...r) : null, P = m.P, N = m.N, flip = s[0] * s[1] * s[2] < 0;
  const go = (x, y, z, A, i) => { if (q) { const a = q[0] * x + q[3] * y + q[6] * z, b = q[1] * x + q[4] * y + q[7] * z; z = q[2] * x + q[5] * y + q[8] * z; x = a; y = b; } if (basis) { const [X, Y, Z] = basis, a = X[0] * x + Y[0] * y + Z[0] * z, b = X[1] * x + Y[1] * y + Z[1] * z; z = X[2] * x + Y[2] * y + Z[2] * z; x = a; y = b; } A[i] = x; A[i + 1] = y; A[i + 2] = z; };
  for (let i = 0; i < P.length; i += 3) { go(P[i] * s[0], P[i + 1] * s[1], P[i + 2] * s[2], P, i); P[i] += at[0]; P[i + 1] += at[1]; P[i + 2] += at[2]; go(N[i] / s[0], N[i + 1] / s[1], N[i + 2] / s[2], N, i); const l = hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  if (flip) for (let i = 0; i < m.T.length; i += 3) { const a = m.T[i]; m.T[i] = m.T[i + 1]; m.T[i + 1] = a; } return m;
}
export const copy = m => ({ P: m.P.slice(), N: m.N.slice(), U: m.U.slice(), T: m.T.slice() });
export const mirror = m => move(copy(m), { size: [-1, 1, 1] });
// Bend or push every point: fn(x, y, z) gives the new place; normals are worked out again from the triangles.
export function bend(m, fn) { for (let i = 0; i < m.P.length; i += 3) { const q = fn(m.P[i], m.P[i + 1], m.P[i + 2]); m.P[i] = q[0]; m.P[i + 1] = q[1]; m.P[i + 2] = q[2]; } return smooth(m); }
// Normals from the triangles: points at the same place share one unless their old normals differ a lot (a crease).
export function smooth(m, crease = .5) {
  const n = m.P.length / 3, F = new Float64Array(n * 3), P = m.P, T = m.T, at = new Map();
  for (let i = 0; i < T.length; i += 3) { const [a, b, c] = [T[i] * 3, T[i + 1] * 3, T[i + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { F[q] += x; F[q + 1] += y; F[q + 2] += z; } }
  for (let i = 0; i < n; i++) { const k = P[i * 3].toFixed(5) + ',' + P[i * 3 + 1].toFixed(5) + ',' + P[i * 3 + 2].toFixed(5); if (!at.has(k)) at.set(k, []); at.get(k).push(i); }
  const N = new Array(n * 3); for (const l of at.values()) for (const i of l) { let x = 0, y = 0, z = 0; for (const j of l) if (i === j || m.N[i * 3] * m.N[j * 3] + m.N[i * 3 + 1] * m.N[j * 3 + 1] + m.N[i * 3 + 2] * m.N[j * 3 + 2] > crease) { x += F[j * 3]; y += F[j * 3 + 1]; z += F[j * 3 + 2]; } const w = hypot(x, y, z) || 1; N[i * 3] = x / w; N[i * 3 + 1] = y / w; N[i * 3 + 2] = z / w; }
  m.N = N; return m;
}

// A grid of points: at(i, j) gives [x, y, z, u, v] for i in 0..n, j in 0..k; loops say whether it closes round. Normals from the neighbours.
export function grid(n, k, at, { round = false, flip = false } = {}) {
  const m = empty(), w = k + 1; for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) { const q = at(i, j); m.P.push(q[0], q[1], q[2]); m.U.push(q[3] ?? 0, q[4] ?? 0); }
  const P = m.P, id = (i, j) => (i * w + j) * 3; for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) { const a = id(max(0, i - 1), j), b = id(min(n, i + 1), j), c = id(i, round && j === 0 ? k - 1 : max(0, j - 1)), d = id(i, round && j === k ? 1 : min(k, j + 1)); const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2]; let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = (hypot(x, y, z) || 1) * (flip ? -1 : 1); m.N.push(x / l, y / l, z / l); }
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = i * w + j, b = a + 1, c = a + w, d = c + 1; if (flip) m.T.push(a, b, c, b, d, c); else m.T.push(a, c, b, b, c, d); } return m;
}

/* A profile turned round y: [[radius, height, sharp?] ...] from the bottom up (outside to the right). Corners sharper than about
   45 degrees, or marked sharp, keep their edge. flat: how deep it is along z compared to x; arc: part of a full turn. */
export function lathe(prof, seg = 24, { flat = 1, arc = TAU, from = 0, wave = null } = {}) {
  seg = few(seg, 6); const m = empty(), n = prof.length, dir = []; for (let i = 0; i < n - 1; i++) { const x = prof[i + 1][0] - prof[i][0], y = prof[i + 1][1] - prof[i][1], l = hypot(x, y) || 1; dir.push([y / l, -x / l]); }
  const rows = []; let s = 0; for (let i = 0; i < n; i++) { const a = dir[i - 1], b = dir[i], p = prof[i]; if (i) s += hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]); if (a && b && !p[2] && a[0] * b[0] + a[1] * b[1] > .7) { const x = a[0] + b[0], y = a[1] + b[1], l = hypot(x, y) || 1; rows.push([p[0], p[1], x / l, y / l, s, i > 0]); } else { if (a) rows.push([p[0], p[1], a[0], a[1], s, true]); if (b) rows.push([p[0], p[1], b[0], b[1], s, false]); } }
  const R = max(...prof.map(p => p[0])); for (const [r, y, nx, ny, v] of rows) for (let j = 0; j <= seg; j++) { const t = from + arc * j / seg, c = sin(t), d = cos(t), k = wave ? wave(t, y) : 1; m.P.push(r * c * k, y, r * d * flat * k); const l = hypot(nx * c, ny, nx * d / flat) || 1; m.N.push(nx * c / l, ny / l, nx * d / flat / l); m.U.push((t - from) * R, v); }
  const w = seg + 1; for (let i = 0; i + 1 < rows.length; i++) { if (!rows[i + 1][5] || abs(rows[i][4] - rows[i + 1][4]) < 1e-7) continue; const a0 = rows[i][0] < 1e-6, b0 = rows[i + 1][0] < 1e-6; for (let j = 0; j < seg; j++) { const a = i * w + j, b = a + 1, c = a + w, d = c + 1; if (!a0) m.T.push(a, b, c); if (!b0) m.T.push(b, d, c); } } return m;
}
// Rounds the corners of a profile (or any line of points) by r, in n steps.
export function rounded(pts, r, n = 3, closed = false) { n = few(n, 1); const o = [], L = pts.length; for (let i = 0; i < L; i++) { const p = pts[i], a = pts[(i + L - 1) % L], b = pts[(i + 1) % L], q = p[2] ?? r; if ((!closed && (i === 0 || i === L - 1)) || !q) { o.push([p[0], p[1]]); continue; } const da = hypot(a[0] - p[0], a[1] - p[1]), db = hypot(b[0] - p[0], b[1] - p[1]), k = min(q, da * .48, db * .48), s = [p[0] + (a[0] - p[0]) * k / da, p[1] + (a[1] - p[1]) * k / da], e = [p[0] + (b[0] - p[0]) * k / db, p[1] + (b[1] - p[1]) * k / db]; for (let j = 0; j <= n; j++) { const t = j / n, u = 1 - t; o.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); } } return o; }

/* Swept along points [x, y, z, r, flat?]: r how thick, flat how much thinner across its own up. section: a closed line of points (radius about 1)
   instead of a circle. up: which way its flat side looks at the start. Ends are round unless caps is false. */
export function tube(pts, sides = 10, { closed = false, caps = true, section = null, up = [0, 1, 0], twist = 0, capSteps = 3 } = {}) {
  sides = few(sides, 4); capSteps = few(capSteps, 1); const n = pts.length, S = section || Array.from({ length: sides }, (_, i) => [cos(i / sides * TAU), sin(i / sides * TAU)]), k = S.length, m = empty(), F = []; let U = up.slice();
  const tan = i => { const a = pts[closed ? (i + n - 1) % n : max(0, i - 1)], b = pts[closed ? (i + 1) % n : min(n - 1, i + 1)], x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  let s = 0; for (let i = 0; i < n; i++) { const t = tan(i); let o = U[0] * t[0] + U[1] * t[1] + U[2] * t[2]; let a = [U[0] - t[0] * o, U[1] - t[1] * o, U[2] - t[2] * o], l = hypot(...a); if (l < 1e-4) { a = abs(t[1]) < .9 ? [0, 1, 0] : [1, 0, 0]; o = a[0] * t[0] + a[1] * t[1] + a[2] * t[2]; a = [a[0] - t[0] * o, a[1] - t[1] * o, a[2] - t[2] * o]; l = hypot(...a); } U = a.map(v => v / l); const B = [U[1] * t[2] - U[2] * t[1], U[2] * t[0] - U[0] * t[2], U[0] * t[1] - U[1] * t[0]]; if (i) s += hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); const w = twist * i / (n - 1), c = cos(w), d = sin(w); F.push({ p: pts[i], t, u: twist ? U.map((v, j) => v * c + B[j] * d) : U, b: twist ? B.map((v, j) => v * c - U[j] * d) : B, r: pts[i][3], f: pts[i][4] ?? 1, s }); }
  let per = 0; const L = S.map((q, i) => { const e = S[(i + 1) % k], v = per; per += hypot(e[0] - q[0], e[1] - q[1]); return v; }); L.push(per);
  const sn = S.map((q, i) => { const a = S[(i + k - 1) % k], b = S[(i + 1) % k], x = b[1] - a[1], y = -(b[0] - a[0]), l = hypot(x, y) || 1; return [x / l, y / l]; });
  const ring = (f, kr, off, nt) => { const base = m.P.length / 3; for (let j = 0; j <= k; j++) { const q = S[j % k], e = sn[j % k], a = q[0] * f.r * kr, b = q[1] * f.r * f.f * kr; m.P.push(...[0, 1, 2].map(c => f.p[c] + f.b[c] * a + f.u[c] * b + f.t[c] * off)); let x = e[0] * f.f, y = e[1]; const l = hypot(x, y) || 1, z = sqrt(max(0, 1 - nt * nt)); x *= z / l; y *= z / l; m.N.push(...[0, 1, 2].map(c => f.b[c] * x + f.u[c] * y + f.t[c] * nt)); m.U.push(L[j] * f.r, f.s + off); } return base; };
  const rows = []; if (!closed && caps) for (let c = capSteps; c > 0; c--) { const a = c / capSteps * PI / 2; rows.push(ring(F[0], max(cos(a), .001), -sin(a) * F[0].r * min(1, F[0].f * 1.2), -sin(a))); }
  for (let i = 0; i < n; i++) { const a = F[max(0, i - 1)], b = F[min(n - 1, i + 1)], dr = (a.r - b.r) / max(1e-6, b.s - a.s); rows.push(ring(F[i], 1, 0, closed ? 0 : clamp(dr, -.7, .7) * .7)); }
  if (!closed && caps) for (let c = 1; c <= capSteps; c++) { const a = c / capSteps * PI / 2; rows.push(ring(F[n - 1], max(cos(a), .001), sin(a) * F[n - 1].r * min(1, F[n - 1].f * 1.2), sin(a))); }
  if (closed) rows.push(ring({ ...F[0], s: s + hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1], pts[0][2] - pts[n - 1][2]) }, 1, 0, 0));
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < k; j++) { const a = rows[i] + j, b = a + 1, c = rows[i + 1] + j, d = c + 1; m.T.push(a, b, c, b, d, c); } return m;
}
// A smooth line through points (each any number of values), n steps between two.
export function curve(pts, n = 6, closed = false) { n = few(n, 1); const o = [], L = pts.length, at = i => pts[closed ? (i + L) % L : clamp(i, 0, L - 1)]; for (let i = 0; i < (closed ? L : L - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); for (let j = 0; j < n; j++) { const t = j / n; o.push(b.map((_, q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t))); } } if (!closed) o.push(pts[L - 1].slice()); return o; }

// A ball, a box with round edges.
export const ball = (r = 1, seg = 14) => { const n = max(4, ceil(few(seg, 6) * .6)); return lathe(Array.from({ length: n + 1 }, (_, i) => { const a = i / n * PI; return [i === 0 || i === n ? 0 : sin(a) * r, -cos(a) * r]; }), seg); };
export function box(hx, hy, hz, r = .004, n = 2) {
  n = few(n, 1); const m = empty(), R = [hx, hy, hz].map(h => min(r, h * .98)); r = min(...R);
  const steps = h => { const o = []; for (let i = 0; i <= n; i++) o.push(-h + r - r * cos(i / n * PI / 2)); for (let i = 0; i <= n; i++) o.push(h - r + r * sin(i / n * PI / 2)); return o; };
  for (const [a, b, c, s] of [[0, 1, 2, 1], [1, 0, 2, -1], [1, 2, 0, 1], [2, 1, 0, -1], [2, 0, 1, 1], [0, 2, 1, -1]]) { const h = [hx, hy, hz], A = steps(h[a]), B = steps(h[b]), base = m.P.length / 3; for (const p of A) for (const q of B) { const v = [0, 0, 0]; v[a] = p; v[b] = q; v[c] = s * h[c]; const e = v.map((x, i) => clamp(x, -h[i] + r, h[i] - r)), d = v.map((x, i) => x - e[i]), l = hypot(...d) || 1; m.P.push(...e.map((x, i) => x + d[i] / l * r)); m.N.push(...d.map(x => x / l)); m.U.push(p, q); } const w = B.length; for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < w; j++) { const p = base + i * w + j; m.T.push(p, p + w, p + 1, p + 1, p + w, p + w + 1); } } return m;
}

// Triangles for a flat outline (ear by ear; outlines here are short).
function fill(pts) { const n = pts.length, V = pts.map((_, i) => i), T = []; let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; } if (area < 0) V.reverse(); const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); let guard = n * n; while (V.length > 2 && guard--) for (let i = 0; i < V.length; i++) { const a = V[(i + V.length - 1) % V.length], b = V[i], c = V[(i + 1) % V.length], A = pts[a], B = pts[b], C = pts[c]; if (side(A, B, C) <= 1e-12) { if (V.length === 3 || abs(side(A, B, C)) < 1e-12) { V.splice(i, 1); break; } continue; } if (V.some(q => q !== a && q !== b && q !== c && side(A, B, pts[q]) >= 0 && side(B, C, pts[q]) >= 0 && side(C, A, pts[q]) >= 0)) continue; T.push(a, b, c); V.splice(i, 1); break; } return T; }
/* A plate pressed from an outline [[x, y] ...] (anticlockwise), lying in x, y with its middle at z = 0: d thick with edges rounded by r.
   dome: how much its face bulges out. */
export function plate(line, d = .006, r = .002, { steps = 2, dome = 0 } = {}) {
  let a = 0; const L = line.length; for (let i = 0; i < L; i++) { const p = line[i], q = line[(i + 1) % L]; a += p[0] * q[1] - q[0] * p[1]; } if (a < 0) line = line.slice().reverse();
  const nrm = line.map((p, i) => { const e = line[(i + L - 1) % L], f = line[(i + 1) % L], x1 = p[1] - e[1], y1 = -(p[0] - e[0]), x2 = f[1] - p[1], y2 = -(f[0] - p[0]), a1 = hypot(x1, y1) || 1, a2 = hypot(x2, y2) || 1; let x = x1 / a1 + x2 / a2, y = y1 / a1 + y2 / a2; const l = x * x + y * y; const k = 2 / max(l, .5); return [x * k, y * k]; });
  const m = empty(), rows = []; for (const [s, z] of [[-1, -d / 2], [1, d / 2]]) for (let i = 0; i <= steps; i++) { const t = (s < 0 ? i : steps - i) / steps * PI / 2; rows.push([-r + r * sin(t), z - s * r + s * r * cos(t), sin(t), s * cos(t)]); }
  const w = L + 1; let u = 0; const run = [0]; for (let i = 0; i < L; i++) { const p = line[i], q = line[(i + 1) % L]; u += hypot(q[0] - p[0], q[1] - p[1]); run.push(u); }
  for (const [o, z, a1, b1] of rows) for (let j = 0; j <= L; j++) { const p = line[j % L], n = nrm[j % L], l = hypot(n[0], n[1]) || 1; m.P.push(p[0] + n[0] * o, p[1] + n[1] * o, z); m.N.push(n[0] / l * a1, n[1] / l * a1, b1); m.U.push(run[j], z); }
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < L; j++) { const p = i * w + j; m.T.push(p, p + 1, p + w, p + 1, p + w + 1, p + w); }
  const T = fill(line), cx = line.reduce((s, p) => s + p[0], 0) / L, cy = line.reduce((s, p) => s + p[1], 0) / L; for (const s of [-1, 1]) { const base = m.P.length / 3; if (dome && s > 0) { const rings = 3; for (let q = 0; q <= rings; q++) { const k = 1 - q / rings; for (let j = 0; j < L; j++) { const p = line[j], n = nrm[j], x = p[0] - n[0] * r, y = p[1] - n[1] * r; m.P.push(cx + (x - cx) * k, cy + (y - cy) * k, d / 2 + dome * (1 - k * k)); const dx = (x - cx) * k, dy = (y - cy) * k, rr = hypot(x - cx, y - cy) || 1, g = 2 * dome * k / rr, ll = hypot(g, 1), e = hypot(dx, dy) || 1; m.N.push(dx / e * g / ll, dy / e * g / ll, 1 / ll); m.U.push(x * k, y * k); } } for (let q = 0; q < rings; q++) for (let j = 0; j < L; j++) { const p = base + q * L + j, o = base + q * L + (j + 1) % L; m.T.push(p, o, p + L, o, o + L, p + L); } continue; } line.forEach((p, j) => { const n = nrm[j]; m.P.push(p[0] - n[0] * r, p[1] - n[1] * r, s * d / 2); m.N.push(0, 0, s); m.U.push(p[0], p[1]); }); for (let i = 0; i < T.length; i += 3) if (s > 0) m.T.push(base + T[i], base + T[i + 1], base + T[i + 2]); else m.T.push(base + T[i], base + T[i + 2], base + T[i + 1]); }
  return m;
}
/* A sheet with a thickness: at(u, v) for u, v in 0..1 gives the middle of the cloth, thick its half thickness (a number or a function of u, v).
   Its rims are round. Lapels, brims, capes, scarves, wings, petals. */
export function sheet(at, n, k, thick = .004, { round = 2, loop = false } = {}) {
  n = few(n, 2); k = few(k, 2); round = few(round, 1); const mid = grid(n, k, (i, j) => at(i / n, j / k), { round: loop }), m = empty(), w = k + 1, th = (i, j) => (typeof thick === 'function' ? thick(i / n, j / k) : thick), P = mid.P, N = mid.N;
  const put = (i, j, o, dx, dy, dz, nx, ny, nz) => { const q = (i * w + j) * 3; m.P.push(P[q] + N[q] * o + dx, P[q + 1] + N[q + 1] * o + dy, P[q + 2] + N[q + 2] * o + dz); m.N.push(nx, ny, nz); m.U.push(mid.U[(i * w + j) * 2], mid.U[(i * w + j) * 2 + 1]); return m.P.length / 3 - 1; };
  for (const s of [1, -1]) { const base = m.P.length / 3; for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) { const q = (i * w + j) * 3; put(i, j, s * th(i, j), 0, 0, 0, N[q] * s, N[q + 1] * s, N[q + 2] * s); } for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = base + i * w + j, b = a + 1, c = a + w, d = c + 1; if (s > 0) m.T.push(a, c, b, b, c, d); else m.T.push(a, b, c, b, d, c); } }
  const line = []; for (let j = 0; j < k; j++) line.push([0, j]); for (let i = 0; i < n; i++) line.push([i, k]); for (let j = k; j > 0; j--) line.push([n, j]); for (let i = n; i > 0; i--) line.push([i, 0]);
  const L = line.length, rim = []; for (let e = 0; e <= L; e++) { const [i, j] = line[e % L], q = (i * w + j) * 3, out = [0, 0, 0], add = (a, b) => { const A = (a[0] * w + a[1]) * 3, B = (b[0] * w + b[1]) * 3, d = [P[A] - P[B], P[A + 1] - P[B + 1], P[A + 2] - P[B + 2]], l = hypot(...d) || 1; for (let c = 0; c < 3; c++) out[c] += d[c] / l; };
    if (i === 0) add([0, j], [1, j]); if (i === n) add([n, j], [n - 1, j]); if (!loop) { if (j === 0) add([i, 0], [i, 1]); if (j === k) add([i, k], [i, k - 1]); } const l = hypot(...out) || 1, o = out.map(v => v / l), t = th(i, j), row = []; for (let s = 0; s <= round * 2; s++) { const a = PI * s / (round * 2), c = cos(a), d = sin(a); row.push(put(i, j, c * t, o[0] * d * t, o[1] * d * t, o[2] * d * t, N[q] * c + o[0] * d, N[q + 1] * c + o[1] * d, N[q + 2] * c + o[2] * d)); } rim.push(row); }
  for (let e = 0; e < L; e++) { const [i, j] = line[e], [i2, j2] = line[(e + 1) % L]; if (loop && j === j2 && (j === 0 || j === k)) continue; const a = rim[e], b = rim[e + 1]; for (let s = 0; s + 1 < a.length; s++) m.T.push(a[s], b[s], a[s + 1], b[s], b[s + 1], a[s + 1]); }
  return m;
}

/* ---- Outlines ---- */
export const disc = (r, n = 24, sy = 1) => Array.from({ length: n = few(n, 6) }, (_, i) => [cos(i / n * TAU) * r, sin(i / n * TAU) * r * sy]);
export const star = (r, k = .52, n = 5, soft = .14) => rounded(Array.from({ length: n * 2 }, (_, i) => { const a = i / n * PI + PI / 2, q = i % 2 ? r * k : r; return [cos(a) * q, sin(a) * q]; }), r * soft, 3, true);
export const heart = (r, n = 28) => Array.from({ length: n = few(n, 12) }, (_, i) => { const t = -i / n * TAU + PI, s = sin(t); return [r * 1.02 * s * s * s, r * (.83 * cos(t) - .32 * cos(2 * t) - .13 * cos(3 * t) - .05 * cos(4 * t))]; });
export const slab = (x, y, r = .004, n = 3) => rounded([[-x, -y], [x, -y], [x, y], [-x, y]], r, n, true);
export const petal = (r, w = .5, n = 14) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU; return [sin(a) * r * w * (1 + .25 * cos(a)), r * .5 - cos(a) * r * .5]; });
