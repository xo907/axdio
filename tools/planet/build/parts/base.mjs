/* Economical shapes for whole towns: soft edges come from shading, not from many faces (a block has 24 corners and 44 triangles),
   so a place stays small enough to load. All stand on y = 0, front at +z, uv in metres. */
import * as T from '/web/app/planet/lib/three.js'; import * as S from '../shapes.mjs';
const { sin, cos, PI, min, max, abs, hypot, round, atan2 } = Math;
export const V = (x, y, z) => new T.Vector3(x, y, z);
/* Collects corners and faces; which way round a face goes is worked out from its normals. */
export class Net {
  constructor() { this.P = []; this.N = []; this.U = []; this.X = []; }
  v(x, y, z, a = 0, b = 0, c = 0, u = 0, w = 0) { const l = hypot(a, b, c) || 1; this.P.push(x, y, z); this.N.push(a / l, b / l, c / l); this.U.push(u, w); return this.P.length / 3 - 1; }
  tri(a, b, c) { this.X.push(a, b, c); return this; }
  quad(a, b, c, d) { this.X.push(a, b, c, a, c, d); return this; }
  done() {
    const { P, N, X } = this, d = (i, j, k) => P[i * 3 + k] - P[j * 3 + k]; for (let i = 0; i < X.length; i += 3) { const [a, b, c] = [X[i], X[i + 1], X[i + 2]], ux = d(b, a, 0), uy = d(b, a, 1), uz = d(b, a, 2), vx = d(c, a, 0), vy = d(c, a, 1), vz = d(c, a, 2), nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; let s = 0; for (const q of [a, b, c]) s += nx * N[q * 3] + ny * N[q * 3 + 1] + nz * N[q * 3 + 2]; if (s < 0) { X[i + 1] = c; X[i + 2] = b; } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.U, 2)); g.setIndex(X); return g;
  }
}
/* A block with soft edges (r; thin ones do without, nobody sees it). grain: 'x' | 'y' | 'z', the way the wood runs (for by: 'uv'). mid: true puts its middle at y = 0. top: [w, d] another size on top. */
export function block(w, h, d, { r = .02, grain = 'y', mid = false, top = null, open = '' } = {}) {
  r = min(w, h, d) < .055 ? 0 : min(r, w / 2.01, h / 2.01, d / 2.01); const m = new Net(), H = [w / 2, h / 2, d / 2], g = 'xyz'.indexOf(grain), a = (g + 1) % 3, b = (g + 2) % 3, id = {}, lift = mid ? 0 : h / 2, skip = open.split(' ').filter(Boolean).map(q => 'xyz'.indexOf(q[1]) * 2 + (q[0] === '+' ? 1 : 0));
  for (let c = 0; c < 8; c++) for (let n = 0; n < 3; n++) { const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1], p = s.map((q, k) => q * (H[k] - (k === n ? 0 : r))), nor = s.map((q, k) => k === n ? q : r > 0 ? 0 : q * .22); if (top) { const t = p[1] / h + .5; p[0] *= 1 + (top[0] / w - 1) * t; p[2] *= 1 + (top[1] / d - 1) * t; }
    const pa = p[a], pb = p[b], u = n === g ? pa : n === b ? (s[b] > 0 ? pa : H[a] * 2 + 2 * H[b] - pa) : (s[a] > 0 ? H[a] + H[b] - pb : 3 * H[a] + 3 * H[b] + pb), v = n === g ? p[g] + s[g] * (H[b] - pb) : p[g]; id[c * 3 + n] = m.v(p[0], p[1] + lift, p[2], ...nor, u, v); }
  const at = (c, n) => id[c * 3 + n];
  for (let n = 0; n < 3; n++) { const o = [0, 1, 2].filter(k => k !== n), A = 1 << o[0], B = 1 << o[1]; for (const s of [0, 1 << n]) if (!skip.includes(n * 2 + (s ? 1 : 0))) m.quad(at(s, n), at(s | A, n), at(s | A | B, n), at(s | B, n)); }
  if (r > 0) { for (let n = 0; n < 3; n++) { const o = [0, 1, 2].filter(k => k !== n), A = 1 << o[0], B = 1 << o[1], C = 1 << n; for (const s of [0, A, B, A | B]) m.quad(at(s, o[0]), at(s | C, o[0]), at(s | C, o[1]), at(s, o[1])); } for (let c = 0; c < 8; c++) m.tri(at(c, 0), at(c, 1), at(c, 2)); }
  return m.done();
}
/* A board or beam from a to b: w across, h up (for one that stands upright: w along x, h along z). The grain runs along it. */
export function bar(a, b, w = .1, h = w, { r = .012 } = {}) {
  const p = V(...a), q = V(...b), dir = q.clone().sub(p), l = dir.length(); dir.normalize(); const g = block(w, l, h, { r }), up = abs(dir.y) > .95 ? V(0, 0, 1) : V(0, 1, 0), side = V().crossVectors(dir, up).normalize(), top = V().crossVectors(side, dir); if (abs(dir.y) > .95) { side.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize(); top.crossVectors(side, dir); }
  return g.applyMatrix4(new T.Matrix4().makeBasis(side, dir, top.multiplyScalar(V().crossVectors(side, dir).dot(top) < 0 ? -1 : 1)).setPosition(p));
}
/* A board bent along points [[x, y, z], ...], w across (its flat side), h thick (along `up`): 8 triangles for each piece. Its edges only look soft. */
export function rail(pts, w = .1, h = w, { up = [0, 1, 0], ends = true } = {}) {
  const m = new Net(), P = pts.map(p => V(...p)), U = V(...up), t = V(), side = V(), top = V(), rows = P.map((p, i) => { t.subVectors(P[min(P.length - 1, i + 1)], P[max(0, i - 1)]).normalize(); side.crossVectors(t, U).normalize(); top.crossVectors(side, t); return [p, side.clone(), top.clone(), t.clone()]; }); let far = 0;
  const F = [[1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0], [-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0]], ids = rows.map(([p, a, b], i) => { if (i) far += p.distanceTo(rows[i - 1][0]); return F.map(([x0, y0, x1, y1, nx, ny], f) => [[x0, y0], [x1, y1]].map(([x, y], e) => { const q = nx ? y : x, n = V().addScaledVector(a, nx || q * .32).addScaledVector(b, ny || q * .32); return m.v(p.x + a.x * x * w / 2 + b.x * y * h / 2, p.y + a.y * x * w / 2 + b.y * y * h / 2, p.z + a.z * x * w / 2 + b.z * y * h / 2, n.x, n.y, n.z, (nx ? y * h : x * w) / 2 + f * .37, far); })); });
  for (let i = 0; i + 1 < rows.length; i++) for (let f = 0; f < 4; f++) m.quad(ids[i][f][0], ids[i][f][1], ids[i + 1][f][1], ids[i + 1][f][0]); if (ends) for (const [i, s] of [[0, -1], [rows.length - 1, 1]]) { const [p, a, b, d] = rows[i], c = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => m.v(p.x + a.x * x * w / 2 + b.x * y * h / 2, p.y + a.y * x * w / 2 + b.y * y * h / 2, p.z + a.z * x * w / 2 + b.z * y * h / 2, d.x * s, d.y * s, d.z * s, x * w / 2, far * (s > 0) + y * h / 2)); m.quad(...c); } return m.done();
}
/* A beam lying on a wall (its x-y plane) from a to b [x, y], w wide, standing out by d: only what one sees of it. */
export function batten(a, b, w = .14, d = .05, long = 1.4) { const m = new Net(), l = hypot(b[0] - a[0], b[1] - a[1]), n = max(1, Math.ceil(l / long)), tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, sx = ty, sy = -tx, c = min(.012, w * .1), ids = []; for (let i = 0; i <= n; i++) { const x = a[0] + tx * l * i / n, y = a[1] + ty * l * i / n, at = (q, z, nq, nz, u) => m.v(x + sx * q, y + sy * q, z, sx * nq, sy * nq, nz, u, l * i / n); ids.push([at(-w / 2, -.02, -1, .15, -w / 2 - d), at(-w / 2 + c, d, -1, .5, -w / 2), at(-w / 2 + c, d, -.4, 1, -w / 2), at(w / 2 - c, d, .4, 1, w / 2), at(w / 2 - c, d, 1, .5, w / 2), at(w / 2, -.02, 1, .15, w / 2 + d)]); } for (let i = 0; i < n; i++) for (const j of [0, 2, 4]) m.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]); return m.done(); }
const area = p => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };
/* A wall, board or door: outline [[x, y], ...] and holes, standing upright from z = 0 (back) to z = depth (front). r: how soft the holes' edges are, rim: the outline's.
   back: true gives it a back too; sides: false leaves the outline's narrow sides out (hidden anyway). */
export function panel(outline, depth = .1, { holes = [], r = .02, rim = r, back = false, sides = true, lie = false } = {}) {
  const m = new Net(), rings = [outline, ...holes].map((p, i) => (area(p) > 0) === (i === 0) ? p.map(q => [...q]) : p.map(q => [...q]).reverse()), flat = [], uv = (x, y, z) => lie ? [y, x + z] : [x + z, y];
  rings.forEach((p, k) => { const n = p.length, e = k ? r : rim, out = p.map((a, i) => { const b = p[(i + 1) % n], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; }), front = [], had = [];
    for (let i = 0; i < n; i++) { const a = out[(i + n - 1) % n], b = out[i], dot = a[0] * b[0] + a[1] * b[1], s = e / max(.35, 1 + dot), x = p[i][0] - (a[0] + b[0]) * s, y = p[i][1] - (a[1] + b[1]) * s; front.push(m.v(x, y, depth, 0, 0, 1, ...uv(x, y, 0))); flat.push([x, y]); had.push([a, b, dot > .78]); }
    if (k || sides) { const S = had.map(([a, b, soft], i) => { const [x, y] = p[i], q = soft ? [(a[0] + b[0]), (a[1] + b[1])] : null, mk = nn => [m.v(x, y, depth - e, nn[0], nn[1], 0, ...uv(x, y, e)), m.v(x, y, 0, nn[0], nn[1], 0, ...uv(x, y, depth))]; const A = mk(q || a), B = q ? A : mk(b); return [A, B]; });
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, [, B] = S[i], [A] = S[j]; m.quad(B[0], A[0], A[1], B[1]); if (e > 0) { m.quad(front[i], front[j], A[0], B[0]); if (!had[i][2]) m.tri(front[i], S[i][0][0], S[i][1][0]); } } }
    rings[k] = { n }; });
  const pts = flat.map(q => new T.Vector2(...q)), c = pts.slice(0, rings[0].n), hs = []; let o = rings[0].n; for (const q of rings.slice(1)) { hs.push(pts.slice(o, o + q.n)); o += q.n; } const faces = T.ShapeUtils.triangulateShape(c, hs), ix = []; { let v = 0; for (let i = 0; i < m.P.length / 3 && ix.length < flat.length; i++) if (m.N[i * 3 + 2] === 1) ix.push(i); }
  for (const f of faces) m.tri(...f.map(i => ix[i])); if (back) { const b = flat.map(([x, y]) => m.v(x, y, 0, 0, 0, -1, ...uv(x, y, 0))); for (const f of faces) m.tri(...f.map(i => b[i])); } return m.done();
}
// Outlines to use as walls' holes, windows, doors: their middle at x, bottom at y. arch: how high the round top is (0 flat, w / 2 a half circle, more: pointed).
export const rect = (x, y, w, h) => [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + h], [x - w / 2, y + h]];
export const arch = (x, y, w, h, top = w * .22, n = 6) => { const p = [[x - w / 2, y], [x + w / 2, y]]; for (let i = 0; i <= n; i++) { const a = i / n * PI; p.push([x + cos(a) * w / 2, y + h - top + sin(a) * top]); } return p; };
export const disc = (x, y, r, n = 14, sq = 1) => Array.from({ length: n }, (_, i) => [x + cos(i / n * PI * 2) * r, y + sin(i / n * PI * 2) * r * sq]);
export const inset = (p, e) => { const s = area(p) > 0 ? 1 : -1, n = p.length; return p.map((c, i) => { const a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = hypot(c[0] - a[0], c[1] - a[1]) || 1, lb = hypot(b[0] - c[0], b[1] - c[1]) || 1, na = [(c[1] - a[1]) / la, -(c[0] - a[0]) / la], nb = [(b[1] - c[1]) / lb, -(b[0] - c[0]) / lb], k = e * s / max(.35, 1 + na[0] * nb[0] + na[1] * nb[1]); return [c[0] - (na[0] + nb[0]) * k, c[1] - (na[1] + nb[1]) * k]; }); };
/* A smooth surface from f(u, v) -> [x, y, z], u and v 0 to 1, seen from the side its corners go round to the left. su, sv: metres along u and v for uv. */
export function skin(f, cols, rows, { su = 1, sv = 1, flip = false, uv = null } = {}) {
  const P = [], U = [], X = []; for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { P.push(...f(i / cols, j / rows)); U.push(...(uv ? uv(i / cols, j / rows) : [i / cols * su, j / rows * sv])); } for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i, b = a + cols + 1; X.push(...(flip ? [a, b, b + 1, a, b + 1, a + 1] : [a, b + 1, b, a, a + 1, b + 1])); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(X); g.computeVertexNormals(); const n = g.attributes.normal, bare = i => hypot(n.getX(i), n.getY(i), n.getZ(i)) < .5; for (let i = 0; i < n.count; i++) if (bare(i)) { const j = [i + 1, i - 1, i + cols + 1, i - cols - 1].find(j => j >= 0 && j < n.count && !bare(j)); if (j !== undefined) n.setXYZ(i, n.getX(j), n.getY(j), n.getZ(j)); } return g;       // (a corner where its side has no length borrows its neighbour's normal)
}
/* Something flat on the ground (or a floor): between two radii. uv runs along it (u) and across (v), so bricks lie in rings. bump: how much higher its middle is. */
export function ring(r0, r1, { sides = 48, from = 0, arc = PI * 2, y = 0, rows = 1, bump = 0 } = {}) { const mid = (r0 + r1) / 2; return skin((u, v) => { const a = from + u * arc, r = r1 + (r0 - r1) * v; return [sin(a) * r, y + bump * (1 - (2 * v - 1) ** 2), cos(a) * r]; }, sides, rows, { uv: (u, v) => [(u - .5) * arc * mid, v * (r1 - r0)] }); }
/* A way along points [[x, z], ...], w wide (a number or f(t)): smooth, with its middle a little higher (bump), its edges at `edge`. at(x, z): height of the ground there. */
export function lane(pts, w, { step = 1, bump = .03, edge = -.03, at = () => 0, cols = 4 } = {}) {
  const c = new T.CatmullRomCurve3(pts.map(p => V(p[0], 0, p[1])), false, 'centripetal'), long = c.getLength(), rows = max(2, round(long / step)), wide = typeof w === 'function' ? w : () => w, q = V(), t = V(), line = Array.from({ length: rows + 1 }, (_, i) => { c.getPointAt(i / rows, q); c.getTangentAt(i / rows, t); return [q.x, q.z, t.z, -t.x]; });
  const g = skin((u, v) => { const [x, z, sx, sz] = line[round(v * rows)], k = (u - .5) * wide(v), a = x + sx * k, b = z + sz * k; return [a, at(a, b) + edge + (bump - edge) * (1 - (2 * u - 1) ** 4), b]; }, cols, rows, { uv: (u, v) => [(u - .5) * wide(v), v * long] }); const n = g.attributes.normal; let up = 0; for (let i = 0; i < n.count; i++) up += n.getY(i); if (up < 0) { const x = g.index.array; for (let i = 0; i < x.length; i += 3) { const s = x[i + 1]; x[i + 1] = x[i + 2]; x[i + 2] = s; } g.computeVertexNormals(); } return g;
}
/* A cloth, seen from both sides (two sheets a hair apart): f(u, v). */
export const cloth = (f, cols, rows, o = {}) => { const a = skin(f, cols, rows, o), b = skin(f, cols, rows, { ...o, flip: !o.flip }), t = .004; for (const g of [a, b]) { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t); } return S.join(a, b); };
/* Turned things (S.lathe) with fewer corners: profile [[r, y], ...]. */
export const spin = (p, sides = 14, o = {}) => S.lathe(p, { sides, ...o });
export const drum = (r0, r1, h, { sides = 14, r = .015, open = false } = {}) => { r = min(r, h / 2.1, r0 / 1.1, r1 / 1.1); return S.lathe([...(open ? [] : [[0, 0]]), [r0 - r, 0], [r0, r], [r1, h - r], [r1 - r, h], ...(open ? [] : [[0, h]])], { sides, edge: 1.2 }); };
export const orb = (r, sides = 10, rings = 6, squash = 1) => S.ball(r, { sides, rings, y: 0, squash });
/* Letters and notes as outlines to cut or hang: a note (one or two heads), a treble-like curl, a heart, a star. Middle at 0, about h high. */
export const NOTE = h => { const p = [[-.32, -.5], [-.05, -.42], [.1, -.22], [.1, .28], [.42, .1], [.44, .24], [.12, .5], [0, .5], [0, -.12], [-.2, -.08], [-.42, -.2], [-.46, -.38]]; return p.map(([x, y]) => [x * h, y * h]); };
export const HEART = (h, n = 14) => Array.from({ length: n }, (_, i) => { const t = i / n * PI * 2; return [-(16 * sin(t) ** 3) / 32 * h, (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t)) / 32 * h]; });
export const STAR = (r, n = 5, k = .5) => Array.from({ length: n * 2 }, (_, i) => { const a = PI / 2 + i / n * PI, q = i % 2 ? r * k : r; return [cos(a) * q, sin(a) * q]; });
/* The same shape many times: places [[x, y, z, turn, tilt, lean, size], ...] -> one geometry. */
export const many = (g, places) => S.join(places.map(([x = 0, y = 0, z = 0, turn = 0, tilt = 0, lean = 0, s = 1]) => g.clone().applyMatrix4(new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(tilt, turn, lean, 'YXZ')), V(s, s, s)))));
// A gentle, never quite straight town: gives f(v) for k.bent(): lean (metres per metre up, to x and z), wobble (m), sag of long things.
export const crooked = (seed, { lean = [0, 0], wob = .03, from = .3 } = {}) => { const a = seed * 1.7, b = seed * 2.9 + 1, c = seed * .77 + 2; return v => { const k = min(1, max(0, v.y - from) / 1.4), y = max(0, v.y - from); v.x += lean[0] * y + wob * k * sin(v.y * 1.25 + v.z * .8 + a); v.z += lean[1] * y + wob * k * sin(v.y * 1.05 + v.x * .75 + b); v.y += wob * .9 * k * sin(v.x * .85 + v.z * .6 + c); }; };
export { S, T, atan2 };
