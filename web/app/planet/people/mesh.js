/* Axdio — The planet: from soft shapes (field.js) to triangles.
   net() walks an octree down to where the skin of a field runs, as deep as the forms there ask for, puts one point on the
   skin in every last cell and joins the points across every edge the skin crosses (dual contouring, so cells of different
   sizes meet without gaps). slice() cuts such a skin along any line, exactly, and hem() rolls the cut edge in: cloth with
   a real thickness. A skin is { P: [x, y, z ...], T: [a, b, c ...], S: [cell size ...], L: [forms near it ...] }. */
import { Field, run } from '/web/app/planet/people/field.js';
const { sqrt, abs, min, max, floor, ceil, PI, sin, cos } = Math;

const EDGE = [[0, 4], [1, 5], [2, 6], [3, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 1], [2, 3], [4, 5], [6, 7]];         // corner = x * 4 + y * 2 + z
const CF = [[0, 4, 0], [1, 5, 0], [2, 6, 0], [3, 7, 0], [0, 2, 1], [4, 6, 1], [1, 3, 1], [5, 7, 1], [0, 1, 2], [2, 3, 2], [4, 5, 2], [6, 7, 2]];
const CE = [[0, 1, 2, 3, 0], [4, 5, 6, 7, 0], [0, 4, 1, 5, 1], [2, 6, 3, 7, 1], [0, 2, 4, 6, 2], [1, 3, 5, 7, 2]];
const FF = [[[4, 0, 0], [5, 1, 0], [6, 2, 0], [7, 3, 0]], [[2, 0, 1], [6, 4, 1], [3, 1, 1], [7, 5, 1]], [[1, 0, 2], [3, 2, 2], [5, 4, 2], [7, 6, 2]]];
const FE = [[[1, 4, 0, 5, 1, 1], [1, 6, 2, 7, 3, 1], [0, 4, 6, 0, 2, 2], [0, 5, 7, 1, 3, 2]], [[0, 2, 3, 0, 1, 0], [0, 6, 7, 4, 5, 0], [1, 2, 0, 6, 4, 2], [1, 3, 1, 7, 5, 2]], [[1, 1, 0, 3, 2, 0], [1, 5, 4, 7, 6, 0], [0, 1, 5, 0, 4, 1], [0, 3, 7, 2, 6, 1]]];
const EE = [[[3, 2, 1, 0], [7, 6, 5, 4]], [[5, 1, 4, 0], [7, 3, 6, 2]], [[6, 4, 2, 0], [7, 5, 3, 1]]];
const PE = [[3, 2, 1, 0], [7, 5, 6, 4], [11, 10, 9, 8]];

const HB = 17, HM = (1 << HB) - 1, hk = new Int32Array(1 << HB), hv = new Float32Array(1 << HB); let used = [];        // what the field was at the corners so far
const g3 = [0, 0, 0];
// Which way is out, at a point (not made one long).
export function slope(f, list, x, y, z, h, out = g3) {
  const at = f.bump ? (a, b, c) => { const d = run(list, a, b, c); return d + f.bump(a, b, c, d); } : (a, b, c) => run(list, a, b, c);
  const a = at(x + h, y - h, z - h), b = at(x - h, y - h, z + h), c = at(x - h, y + h, z - h), d = at(x + h, y + h, z + h), k = .25 / h;
  out[0] = (a - b - c + d) * k; out[1] = (c + d - a - b) * k; out[2] = (b + d - a - c) * k; return out;
}
// Put point i of a skin back onto the skin.
export function onto(f, m, i, steps = 2, h = .0012) {
  const P = m.P, L = m.L[i]; let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; const far = m.S[i];
  for (let n = 0; n < steps; n++) { let d = run(L, x, y, z); if (f.bump) d += f.bump(x, y, z, d); if (abs(d) < 6e-5) break; slope(f, L, x, y, z, h); const q = g3[0] * g3[0] + g3[1] * g3[1] + g3[2] * g3[2]; if (q < .04) break; let k = d / q; const l = abs(k) * sqrt(q); if (l > far) k *= far / l; x -= g3[0] * k; y -= g3[1] * k; z -= g3[2] * k; }
  P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
}

/* scale: 1 near, 2 and 4 further away; unit: the finest cell there may be; coarse: the largest; only(x, y, z, r): leave out cells where nothing is needed. */
export function net(f, { scale = 1, unit = .005, coarse = .02, smooth = 1, only = null } = {}) {
  const b = f.bounds(), u = unit * scale, wide = max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) + u * 6; let deep = 1; while (u * (1 << deep) < wide) deep++;
  const N = 1 << deep, X0 = (b[0] + b[3]) / 2 - N * u / 2 + u * .137, Y0 = (b[1] + b[4]) / 2 - N * u / 2 + u * .211, Z0 = (b[2] + b[5]) / 2 - N * u / 2 + u * .173, M = N + 1;
  const kids = [], vert = [], sign = [], size = [], P = [], S = [], L = [], T = [], out = { d: 0, want: 0 }, V = new Float64Array(8), soft = (f.rough || 0);
  for (const k of used) hk[k] = 0; used = [];
  const corner = (i, j, k, list) => { const key = i * M * M + j * M + k + 1; let h = Math.imul(key, 0x9E3779B1) >>> (32 - HB); while (hk[h]) { if (hk[h] === key) return hv[h]; h = h + 1 & HM; } const x = X0 + i * u, y = Y0 + j * u, z = Z0 + k * u; let d = run(list, x, y, z); if (f.bump) d += f.bump(x, y, z, d); if (used.length < HM * .8) { hk[h] = key; hv[h] = d; used.push(h); } return d; };
  const node = (v, s, z) => { vert.push(v); sign.push(s); size.push(z); for (let i = 0; i < 8; i++) kids.push(-1); return vert.length - 1; };
  const build = (i, j, k, n, list) => {
    const s = n * u, x = X0 + (i + n / 2) * u, y = Y0 + (j + n / 2) * u, z = Z0 + (k + n / 2) * u, h = s * .8661;
    if (only && !only(x, y, z, h)) return -1;
    list = f.near(list, x, y, z, h, out); const D = out.d; if (!list.length || abs(D) > h * 1.08 + soft + .0005) return -1;
    const want = min(coarse, out.want) * scale;
    if (n > 1 && s > want * 1.3) { let any = false; const me = node(-1, 0, n), H = n / 2; for (let c = 0; c < 8; c++) { const q = build(i + (c >> 2) * H, j + (c >> 1 & 1) * H, k + (c & 1) * H, H, list); if (q >= 0) { kids[me * 8 + c] = q; any = true; } } if (!any) { vert.length--; sign.length--; size.length--; kids.length -= 8; return -1; } return me; }
    let bits = 0; for (let c = 0; c < 8; c++) { V[c] = corner(i + (c >> 2) * n, j + (c >> 1 & 1) * n, k + (c & 1) * n, list); if (V[c] < 0) bits |= 1 << c; }
    let px = 0, py = 0, pz = 0, m = 0; if (bits && bits !== 255) for (const [a, e] of EDGE) if ((bits >> a & 1) !== (bits >> e & 1)) { const t = V[a] / (V[a] - V[e]); px += (a >> 2) + ((e >> 2) - (a >> 2)) * t; py += (a >> 1 & 1) + ((e >> 1 & 1) - (a >> 1 & 1)) * t; pz += (a & 1) + ((e & 1) - (a & 1)) * t; m++; }
    if (m) { px /= m; py /= m; pz /= m; } else px = py = pz = .5;
    P.push(X0 + (i + px * n) * u, Y0 + (j + py * n) * u, Z0 + (k + pz * n) * u); S.push(s); L.push(list); return node(S.length - 1, bits, n);
  };
  const top = build(0, 0, 0, N, f.list), me = { P, S, L, T }; if (top < 0) return me;
  const kid = (n, c) => (vert[n] >= 0 ? n : kids[n * 8 + c]);
  const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) T.push(a, b, c); };
  const cross = (a, b, c, d, dir) => {
    const q = [a, b, c, d]; let least = 1e9, at = 0, flip = false; const E = PE[dir];
    for (let i = 0; i < 4; i++) if (size[q[i]] < least) { least = size[q[i]]; at = i; }
    const e = EDGE[E[at]], s = sign[q[at]], m1 = s >> e[0] & 1, m2 = s >> e[1] & 1; if (m1 === m2) return; flip = !!m1;
    const [i, j, k, l] = q.map(n => vert[n]), dd = (m, n) => { const x = P[m * 3] - P[n * 3], y = P[m * 3 + 1] - P[n * 3 + 1], z = P[m * 3 + 2] - P[n * 3 + 2]; return x * x + y * y + z * z; };
    if (dd(i, l) <= dd(j, k)) { if (!flip) { tri(i, j, l); tri(i, l, k); } else { tri(i, l, j); tri(i, k, l); } } else if (!flip) { tri(i, j, k); tri(j, l, k); } else { tri(i, k, j); tri(j, k, l); }
  };
  const edge = (a, b, c, d, dir) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (vert[a] >= 0 && vert[b] >= 0 && vert[c] >= 0 && vert[d] >= 0) { cross(a, b, c, d, dir); return; } for (const m of EE[dir]) edge(kid(a, m[0]), kid(b, m[1]), kid(c, m[2]), kid(d, m[3]), dir); };
  const face = (a, b, dir) => {
    if (a < 0 || b < 0 || (vert[a] >= 0 && vert[b] >= 0)) return; for (const m of FF[dir]) face(kid(a, m[0]), kid(b, m[1]), m[2]);
    for (const m of FE[dir]) { if (m[0]) edge(kid(a, m[1]), kid(b, m[2]), kid(a, m[3]), kid(b, m[4]), m[5]); else edge(kid(a, m[1]), kid(a, m[2]), kid(b, m[3]), kid(b, m[4]), m[5]); }
  };
  const cell = n => { if (n < 0 || vert[n] >= 0) return; const k = kids.slice(n * 8, n * 8 + 8); for (const q of k) cell(q); for (const m of CF) face(k[m[0]], k[m[1]], m[2]); for (const m of CE) edge(k[m[0]], k[m[1]], k[m[2]], k[m[3]], m[4]); };
  cell(top); tidy(me); for (let i = 0; i < me.S.length; i++) onto(f, me, i, smooth ? 1 : 3); for (let i = 0; i < smooth; i++) relax(f, me); return me;
}
/* A plain skin for someone far away: at() looked at on an even grid (only near where it's 0), one point in every cell the skin runs
   through, then moved onto it once. near(x, y, z): how far things are, read off the grid. */
export function plain(at, lo, hi, c) {
  const n = lo.map((v, i) => ceil((hi[i] - v) / c) + 2), [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz), id = (i, j, k) => (i * ny + j) * nz + k, P = [], N = [], T = [], S = [], cell = new Int32Array(nx * ny * nz).fill(-1);
  const fill = (i, j, k, B) => {
    if (i >= nx || j >= ny || k >= nz) return; if (B === 1) { D[id(i, j, k)] = at(lo[0] + i * c, lo[1] + j * c, lo[2] + k * c); return; } const h = (B - 1) / 2, d = at(lo[0] + (i + h) * c, lo[1] + (j + h) * c, lo[2] + (k + h) * c);
    if (abs(d) > c * (h * 1.7321 + 1.05)) { for (let a = i; a < min(nx, i + B); a++) for (let b = j; b < min(ny, j + B); b++) for (let e = k; e < min(nz, k + B); e++) D[id(a, b, e)] = d; } else for (let q = 0; q < 8; q++) fill(i + (q >> 2) * B / 2, j + (q >> 1 & 1) * B / 2, k + (q & 1) * B / 2, B / 2);
  }; for (let i = 0; i < nx; i += 4) for (let j = 0; j < ny; j += 4) for (let k = 0; k < nz; k += 4) fill(i, j, k, 4);
  const V = new Float64Array(8); for (let i = 0; i + 1 < nx; i++) for (let j = 0; j + 1 < ny; j++) for (let k = 0; k + 1 < nz; k++) {
    let bits = 0; for (let q = 0; q < 8; q++) { V[q] = D[id(i + (q >> 2), j + (q >> 1 & 1), k + (q & 1))]; if (V[q] < 0) bits |= 1 << q; } if (!bits || bits === 255) continue;
    let x = 0, y = 0, z = 0, m = 0; for (const [a, e] of EDGE) if ((bits >> a & 1) !== (bits >> e & 1)) { const t = V[a] / (V[a] - V[e]); x += (a >> 2) + ((e >> 2) - (a >> 2)) * t; y += (a >> 1 & 1) + ((e >> 1 & 1) - (a >> 1 & 1)) * t; z += (a & 1) + ((e & 1) - (a & 1)) * t; m++; }
    x = lo[0] + (i + x / m) * c; y = lo[1] + (j + y / m) * c; z = lo[2] + (k + z / m) * c; const h = .008, p = at(x + h, y - h, z - h), q = at(x - h, y - h, z + h), r = at(x - h, y + h, z - h), s = at(x + h, y + h, z + h), u = p - q - r + s, v = r + s - p - q, w = q + s - p - r, l = sqrt(u * u + v * v + w * w) || 1, d = min(c * .5, max(-c * .5, (p + q + r + s) / 4));
    cell[id(i, j, k)] = P.length / 3; P.push(x - u / l * d, y - v / l * d, z - w / l * d); N.push(u / l, v / l, w / l); S.push(c);
  }
  const quad = (a, b, e, f, flip) => { if (a < 0 || b < 0 || e < 0 || f < 0) return; if (flip) T.push(a, e, b, b, e, f); else T.push(a, b, e, b, f, e); };
  for (let i = 1; i + 1 < nx; i++) for (let j = 1; j + 1 < ny; j++) for (let k = 1; k + 1 < nz; k++) { const v = D[id(i, j, k)] < 0; if (v !== D[id(i + 1, j, k)] < 0) quad(cell[id(i, j - 1, k - 1)], cell[id(i, j, k - 1)], cell[id(i, j - 1, k)], cell[id(i, j, k)], !v); if (v !== D[id(i, j + 1, k)] < 0) quad(cell[id(i - 1, j, k - 1)], cell[id(i - 1, j, k)], cell[id(i, j, k - 1)], cell[id(i, j, k)], !v); if (v !== D[id(i, j, k + 1)] < 0) quad(cell[id(i - 1, j - 1, k)], cell[id(i, j - 1, k)], cell[id(i - 1, j, k)], cell[id(i, j, k)], !v); }
  const near = (x, y, z) => { const a = max(0, min(nx - 1.001, (x - lo[0]) / c)), b = max(0, min(ny - 1.001, (y - lo[1]) / c)), e = max(0, min(nz - 1.001, (z - lo[2]) / c)), i = a | 0, j = b | 0, k = e | 0, u = a - i, v = b - j, w = e - k, L = (p, q, t) => p + (q - p) * t; return L(L(L(D[id(i, j, k)], D[id(i + 1, j, k)], u), L(D[id(i, j + 1, k)], D[id(i + 1, j + 1, k)], u), v), L(L(D[id(i, j, k + 1)], D[id(i + 1, j, k + 1)], u), L(D[id(i, j + 1, k + 1)], D[id(i + 1, j + 1, k + 1)], u), v), w); };
  return { m: { P, N, T, S, U: null }, near };
}
// Fewer triangles for things a few steps away: points closer together than c, looking the same way, become the one in their middle. Only T changes.
export function merge(m, c) {
  const P = m.P, N = m.N, T = m.T, cells = new Map(), to = new Int32Array(P.length / 3).fill(-1), all = [];
  for (const i of T) { if (to[i] >= 0) continue; const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], key = (floor(x / c) + 512) * 1048576 + (floor(y / c) + 512) * 1024 + floor(z / c) + 512; let l = cells.get(key); if (!l) cells.set(key, l = []); let q = l.find(q => q.n[0] * N[i * 3] + q.n[1] * N[i * 3 + 1] + q.n[2] * N[i * 3 + 2] > 0); if (!q) { q = { n: [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], s: [0, 0, 0], i: [] }; l.push(q); all.push(q); } q.i.push(i); q.s[0] += x; q.s[1] += y; q.s[2] += z; to[i] = i; }
  for (const { s, i: I } of all) { let best = I[0], b = 9; for (const i of I) { const d = (P[i * 3] - s[0] / I.length) ** 2 + (P[i * 3 + 1] - s[1] / I.length) ** 2 + (P[i * 3 + 2] - s[2] / I.length) ** 2; if (d < b) { b = d; best = i; } } for (const i of I) to[i] = best; }
  const out = []; for (let i = 0; i < T.length; i += 3) { const a = to[T[i]], b = to[T[i + 1]], d = to[T[i + 2]]; if (a !== b && b !== d && a !== d) out.push(a, b, d); } m.T = out; return m;
}
// Leave out points no triangle uses.
export function tidy(m) {
  const n = m.S.length, to = new Int32Array(n).fill(-1), more = Object.keys(m).filter(k => !'PTSL'.includes(k) && Array.isArray(m[k])); let c = 0; const P = [], S = [], L = [], X = more.map(() => []);
  for (let i = 0; i < m.T.length; i++) { const a = m.T[i]; if (to[a] < 0) { to[a] = c++; P.push(m.P[a * 3], m.P[a * 3 + 1], m.P[a * 3 + 2]); S.push(m.S[a]); L.push(m.L[a]); more.forEach((k, j) => X[j].push(m[k][a])); } m.T[i] = to[a]; }
  m.P = P; m.S = S; m.L = L; more.forEach((k, j) => { m[k] = X[j]; }); return m;
}
// Even the triangles out: every point goes halfway to the middle of its neighbours, along the skin.
export function relax(f, m, k = .55) {
  const n = m.S.length, A = new Float64Array(n * 3), C = new Uint16Array(n), P = m.P, T = m.T;
  for (let i = 0; i < T.length; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; A[a * 3] += P[b * 3]; A[a * 3 + 1] += P[b * 3 + 1]; A[a * 3 + 2] += P[b * 3 + 2]; C[a]++; A[b * 3] += P[a * 3]; A[b * 3 + 1] += P[a * 3 + 1]; A[b * 3 + 2] += P[a * 3 + 2]; C[b]++; }
  for (let i = 0; i < n; i++) if (C[i]) { for (let j = 0; j < 3; j++) P[i * 3 + j] += (A[i * 3 + j] / C[i] - P[i * 3 + j]) * k; onto(f, m, i, 2); }
}
// Normals from the field itself.
export function normals(f, m, h = .0025) { const N = m.N = new Array(m.S.length * 3); for (let i = 0; i < m.S.length; i++) { slope(f, m.L[i], m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2], h); const l = sqrt(g3[0] ** 2 + g3[1] ** 2 + g3[2] ** 2) || 1; N[i * 3] = g3[0] / l; N[i * 3 + 1] = g3[1] / l; N[i * 3 + 2] = g3[2] / l; } return m; }

/* Cut a skin along g(x, y, z) = 0 and keep where g is below 0 (or both sides: `both`, when it's only a seam or a change of colour).
   Points near the line are moved onto it, so no slivers. Every point on the line gets the bit `mark` in Z. */
export function slice(f, m, g, mark = 0, both = false) {
  const P = m.P, n0 = m.S.length, G = new Float64Array(n0), Z = m.Z || (m.Z = new Array(n0).fill(0)); let mixed = false, pos = false;
  const tilt = (x, y, z, v, h = .0015) => [(g(x + h, y, z) - v) / h, (g(x, y + h, z) - v) / h, (g(x, y, z + h) - v) / h];
  const pull = i => { for (let r = 0; r < 3; r++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], v = g(x, y, z); if (abs(v) < 1e-5) return; const t = tilt(x, y, z, v), s = slope(f, m.L[i], x, y, z, .0012), q = s[0] * s[0] + s[1] * s[1] + s[2] * s[2] || 1, k = (t[0] * s[0] + t[1] * s[1] + t[2] * s[2]) / q; const a = t[0] - s[0] * k, b = t[1] - s[1] * k, c = t[2] - s[2] * k, w = a * a + b * b + c * c; if (w < .02) return; const e = v / w, far = min(1, m.S[i] / (abs(e) * sqrt(w))); P[i * 3] -= a * e * far; P[i * 3 + 1] -= b * e * far; P[i * 3 + 2] -= c * e * far; onto(f, m, i, 1); } };
  for (let i = 0; i < n0; i++) { G[i] = g(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); if (abs(G[i]) < m.S[i] * .3) { pull(i); const v = g(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); if (abs(v) < m.S[i] * .06) G[i] = 0; else G[i] = v; } if (G[i] > 0) pos = true; else if (G[i] < 0) mixed = true; }
  if (!pos && !both) { for (let i = 0; i < n0; i++) if (G[i] === 0) Z[i] |= mark; } if (!pos) return m; if (!mixed && !both) { m.T = []; return tidy(m); }
  const val = Array.from(G), seen = new Map(), T = m.T, keep = [], more = Object.keys(m).filter(k => !'PTSLZ'.includes(k) && Array.isArray(m[k]));
  const mid = (a, b) => { const key = a < b ? a * 1048576 + b : b * 1048576 + a; let q = seen.get(key); if (q !== undefined) return q; const t = val[a] / (val[a] - val[b]); q = m.S.length; for (let j = 0; j < 3; j++) P.push(P[a * 3 + j] + (P[b * 3 + j] - P[a * 3 + j]) * t); m.S.push(min(m.S[a], m.S[b])); m.L.push(m.L[t < .5 ? a : b]); Z.push(Z[a] & Z[b]); for (const k of more) m[k].push(m[k][t < .5 ? a : b]); val.push(0); onto(f, m, q, 2); pull(q); seen.set(key, q); return q; };
  const put = (a, b, c, s) => { if (s <= 0 || both) keep.push(a, b, c); };
  for (let i = 0; i < T.length; i += 3) {
    const v = [T[i], T[i + 1], T[i + 2]], s = v.map(a => (val[a] > 0 ? 1 : val[a] < 0 ? -1 : 0)), lo = min(...s), hi = max(...s);
    if (lo >= 0 && hi > 0) { put(...v, 1); continue; } if (hi <= 0) { put(...v, lo); continue; }
    const zero = s.indexOf(0);
    if (zero >= 0) { const a = v[zero], b = v[(zero + 1) % 3], c = v[(zero + 2) % 3], q = mid(b, c); put(a, b, q, s[(zero + 1) % 3]); put(a, q, c, s[(zero + 2) % 3]); continue; }
    const one = s[0] === s[1] ? 2 : s[1] === s[2] ? 0 : 1, a = v[one], b = v[(one + 1) % 3], c = v[(one + 2) % 3], p = mid(a, b), q = mid(a, c); put(a, p, q, s[one]); put(p, b, c, -s[one]); put(p, c, q, -s[one]);
  }
  m.T = keep; for (let i = 0; i < m.S.length; i++) if (val[i] === 0) Z[i] |= mark; return tidy(m);
}
// The open edges of a skin, as pairs of points in the direction their triangle goes.
export function rim(m) { const n = new Map(), T = m.T, E = []; for (let i = 0; i < T.length; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; n.set(a * 1048576 + b, 1); } for (let i = 0; i < T.length; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; if (!n.has(b * 1048576 + a)) E.push(a, b); } return E; }
/* Roll the open edges in. style(bits) says how for the lines a point lies on: { r (half the thickness), deep (how far it goes back inside), steps } or null.
   Needs normals. lines: the g of each bit (to know which way is out). New points keep the numbers of the point they came from in `from`. */
export function hem(f, m, lines, style) {
  const E = rim(m), done = new Map(), P = m.P, N = m.N, from = m.from || (m.from = Array.from({ length: m.S.length }, (_, i) => i)), H = m.H || (m.H = new Array(m.S.length).fill(0));
  const strip = (i, bits) => {
    const key = i; if (done.has(key)) return done.get(key); const st = style(bits & m.Z[i] ? bits & m.Z[i] : m.Z[i]); if (!st) { done.set(key, null); return null; }
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; let a = 0, b = 0, c = 0;
    lines.forEach((g, k) => { if (!(m.Z[i] >> k & 1)) return; const v = g(x, y, z), h = .0015; let u = (g(x + h, y, z) - v) / h, w = (g(x, y + h, z) - v) / h, q = (g(x, y, z + h) - v) / h; const o = u * nx + w * ny + q * nz; u -= nx * o; w -= ny * o; q -= nz * o; const l = sqrt(u * u + w * w + q * q) || 1; a += u / l; b += w / l; c += q / l; });
    const l = sqrt(a * a + b * b + c * c) || 1; a /= l; b /= l; c /= l; const r = st.r, out = [i];
    for (let s = 1; s <= st.steps + (st.deep ? 1 : 0); s++) { const last = s > st.steps, p = last ? PI : PI * s / st.steps, k = r * cos(p) - r, e = r * sin(p) - (last ? st.deep : 0), id = m.S.length; P.push(x + nx * k + a * e, y + ny * k + b * e, z + nz * k + c * e); N.push(nx * cos(p) + a * sin(p), ny * cos(p) + b * sin(p), nz * cos(p) + c * sin(p)); m.S.push(m.S[i]); m.L.push(m.L[i]); m.Z.push(m.Z[i]); from.push(i); H.push(last ? 2 : p / PI); out.push(id); }
    done.set(key, out); return out;
  };
  for (let i = 0; i < E.length; i += 2) { const bits = m.Z[E[i]] & m.Z[E[i + 1]]; if (!bits) continue; const a = strip(E[i], bits), b = strip(E[i + 1], bits); if (!a || !b) continue; for (let s = 1; s < min(a.length, b.length); s++) m.T.push(a[s - 1], a[s], b[s - 1], b[s - 1], a[s], b[s]); }
  return m;
}
export { Field };
