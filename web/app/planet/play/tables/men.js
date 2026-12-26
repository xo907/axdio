/* Axdio — The planet: the chessmen: turned of boxwood and rosewood, with collars, crosses and finials of brass. The knights'
   heads are carved: a soft shape put together from round ones (carve()), cut out of a grid of little cubes. */
import * as T from '/web/app/planet/lib/three.js';
import { made } from '/web/app/planet/core/stuff.js';
import { put, join } from '/web/app/planet/play/ways.js';
import { turned, bead, flow, slab, oblong } from '/web/app/planet/play/tables/kit.js';
const { sin, cos, PI, min, max, sqrt, abs, hypot, floor } = Math;
export const TALL = { p: .088, r: .1, n: .116, b: .128, q: .15, k: .174 }, FOOT = .0375;
const WOOD = { w: '#ecd2a0', b: '#4d2a20' }, BRASS = '#e2b257';
// The foot they all stand on, up to where the body begins.
const foot = k => [[0, 0], [FOOT * k, 0], ...bead(FOOT * k - .002, .001, .0125, .003), [.0325 * k, .0135], ...flow([[.032 * k, .015], [.029 * k, .019], [.0265 * k, .0225]], 5)];
/* The horse's head as a soft solid: below 0 is inside. Its nose looks along z. Lengths in metres. */
function horse(x, y, z) {
  const melt = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; }, ax = abs(x), bar = (px, ay, az, by, bz, r, s) => { const uy = by - ay, uz = bz - az, t = min(1, max(0, ((y - ay) * uy + (z - az) * uz) / (uy * uy + uz * uz))); return hypot(px, y - ay - uy * t, z - az - uz * t) - (r + (s - r) * t); };
  let d = bar(x * 1.0, .024, -.003, .058, -.011, .0245, .0195); d = melt(d, bar(x * 1.05, .058, -.011, .086, -.003, .019, .0155), .012);                             // the neck
  d = melt(d, bar(x * 1.12, .087, .0, .072, .026, .0165, .0112), .010); d = melt(d, bar(x * 1.0, .0715, .026, .0665, .034, .0112, .0098), .006); d = melt(d, hypot(x * .95, y - .076, z - .008) - .0165, .008);     // head, nose, cheek
  d = melt(d, bar(ax - .0105, .094, -.006, .1115, -.0085, .0062, .0016), .005);                                                                                       // ears
  const back = bar(x, .1, .001, .03, -.029, .0072, .0085) + .0016 * sin((y - z * .4) * 520); d = melt(d, back, .005); d = melt(d, bar(x, .101, .003, .088, .0145, .0055, .0035) + .0008 * sin((y + z) * 700), .004);       // mane, forelock
  const dent = (px, py, pz, r) => { d = max(d, r - hypot(px, y - py, z - pz)); }; dent(ax - .0125, .0655, .0395, .0042); d = max(d, .0014 - max(abs(y - .0615 + (z - .03) * .35), .026 - z)); return d;      // nostrils, mouth
}
/* The skin of such a solid: a point in each cell the surface goes through, joined to its neighbours. */
export function carve(f, lo, hi, step) {
  const n = lo.map((a, i) => Math.ceil((hi[i] - a) / step) + 1), [nx, ny, nz] = n, at = (i, j, k) => (k * ny + j) * nx + i, v = new Float32Array(nx * ny * nz); for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[at(i, j, k)] = f(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
  const pos = [], ix = [], cell = new Int32Array(nx * ny * nz).fill(-1); for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let x = 0, y = 0, z = 0, m = 0; for (const [a, b] of EDGES) { const p = v[at(i + (a & 1), j + (a >> 1 & 1), k + (a >> 2))], q = v[at(i + (b & 1), j + (b >> 1 & 1), k + (b >> 2))]; if (p < 0 === q < 0) continue; const t = p / (p - q); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++; }
    if (m) { cell[at(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / m) * step, lo[1] + (j + y / m) * step, lo[2] + (k + z / m) * step); } }
  const face = (a, b, c, d, turn) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (turn) ix.push(a, b, c, a, c, d); else ix.push(a, c, b, a, d, c); }; for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const s = v[at(i, j, k)] < 0; if (s !== v[at(i + 1, j, k)] < 0) face(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], s); if (s !== v[at(i, j + 1, k)] < 0) face(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], s); if (s !== v[at(i, j, k + 1)] < 0) face(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], s); }
  const nor = new Float32Array(pos.length), e = step * .5; for (let i = 0; i < pos.length; i += 3) { const x = pos[i], y = pos[i + 1], z = pos[i + 2], a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = hypot(a, b, c) || 1; nor[i] = a / l; nor[i + 1] = b / l; nor[i + 2] = c / l; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(ix); return g;
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const heads = {};
/* All men of one colour ('w' or 'b'): { p, r, n, b, q, k } -> geometry. n: how round they are. */
export function men(side, n = 40) {
  const wood = g => made('wood', WOOD[side], g, { by: 'sides' }), brass = g => made('brass', BRASS, g, { by: 'sides' }), ball = (r, y, k = n) => new T.SphereGeometry(r, k, k >> 1).translate(0, y, 0), collar = (r, y, h = .0045) => brass(turned([[r - .003, y], ...bead(r, y, y + h, h * .55, 6), [r - .003, y + h]], n));
  const body = (k, pts, top) => wood(turned([...foot(k), ...pts, [0, top]], n)), all = {};
  all.p = [body(.88, [...flow([[.0225, .023], [.0145, .034], [.0112, .05]], 9), ...bead(.0125, .0505, .0565, .0065, 6), [.0098, .058]], .06), collar(.0262, .0205, .0035), wood(ball(.0168, .0715))];
  all.r = [body(1, [...flow([[.0265, .0225], [.0205, .038], [.0182, .064]], 9), ...bead(.0205, .0645, .0705, .004, 6), ...flow([[.021, .0715], [.0255, .076], [.0262, .082]], 5), [.0262, .088], [.0185, .088], [.0178, .082]], .0815), collar(.0305, .0205), ...Array.from({ length: 6 }, (_, i) => { const s = new T.Shape(), a = PI / 6 * .66; s.absarc(0, 0, .0262, -a, a); s.absarc(0, 0, .0185, a, -a, true); s.closePath(); return wood(put(slab(s, .0872, .0128, .0011, 6), 0, 0, 0, 0, i * PI / 3)); })];
  all.b = [body(1, [...flow([[.0255, .0225], [.0162, .042], [.0126, .074]], 10), ...bead(.0145, .0745, .0795, .0065, 6), [.0108, .0808], ...bead(.0112, .081, .0845, .0035, 5), [.0105, .0855]], .086), collar(.0305, .0205), wood(mitre(n)), brass(ball(.0056, .1235, n >> 1))];
  all.q = [body(1.04, [...flow([[.0268, .0225], [.0172, .046], [.0136, .092]], 11), ...bead(.0155, .0925, .098, .0075, 6), [.0115, .0993], ...bead(.0125, .0995, .1035, .0035, 5), ...flow([[.0118, .1045], [.0155, .118], [.0238, .133]], 8), [.0242, .1355], [.019, .1365], ...flow([[.018, .1362], [.011, .1405]], 3)], .1425), collar(.0318, .0205), brass(crown(.0226, .1345, n)), brass(ball(.0066, .1465, n >> 1))];
  all.k = [body(1.08, [...flow([[.0278, .0225], [.0182, .05], [.0146, .104]], 11), ...bead(.0165, .1045, .1105, .0082, 6), [.0125, .1118], ...bead(.0135, .112, .1165, .0038, 5), ...flow([[.0128, .1175], [.0165, .13], [.0218, .1435]], 8), ...bead(.0208, .1438, .1478, .0016, 5), ...flow([[.0195, .1482], [.0135, .1545], [.006, .1568]], 6)], .157), collar(.033, .0205), collar(.0188, .1385, .003), brass(cross().translate(0, .1565, 0))];
  const head = heads[n] ||= carve(horse, [-.03, .02, -.045], [.03, .118, .05], n > 34 ? .0023 : n > 22 ? .0031 : .0044);
  all.n = [body(1, [...flow([[.0265, .0225], [.0255, .027], [.0262, .0305]], 4)], .031), collar(.0305, .0205), wood(head.clone()), ...[-1, 1].map(s => brass(new T.SphereGeometry(.0025, 14, 10).translate(s * .0128, .0845, .0125))), brass(put(new T.TorusGeometry(.0122, .0011, 8, 28).scale(1, 1.12, 1), 0, .0715, .0245, -.42)), ...[-1, 1].map(s => brass(put(new T.TorusGeometry(.0024, .0009, 6, 14), s * .0123, .068, .0245, 0, PI / 2)))];
  for (const k in all) { all[k].push(made('felt', '#2f5a48', turned([[0, -.0008], [FOOT * .9, -.0008], [FOOT * .9, .0004]], 24), { by: 'sides' })); const g = join(all[k]); g.computeBoundingSphere(); all[k] = g; } return all;
}
// The bishop's hat, with its slit.
function mitre(n) { const g = turned(flow([[.0098, .0855], [.0152, .0935], [.0158, .1015], [.0095, .1145], [.0035, .1195]], 22), n), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = abs((y - .108) * .78 - (x - .006) * .62); if (t < .0021 && x > -.004) { const k = 1 - .3 * sqrt(1 - t / .0021); p.setXYZ(i, x * k, y, z * k); } } g.computeVertexNormals(); return g; }
// The queen's crown: a rim of little points.
function crown(r, y, n) { return T.mergeGeometries([turned([[r - .002, y], ...bead(r + .0008, y, y + .003, .0012, 5), [r - .002, y + .003]], n), ...Array.from({ length: 9 }, (_, i) => { const a = i / 9 * 2 * PI; return new T.SphereGeometry(.003, 12, 8).scale(1, 1.25, 1).translate(sin(a) * r, y + .0045, cos(a) * r); })].map(g => g.toNonIndexed())); }
// The king's cross: four arms that widen.
function cross() { const s = new T.Shape(), a = .0021, b = .0052, l = .0088, h = .0098; s.moveTo(-b * .7, 0); s.lineTo(b * .7, 0); s.lineTo(a, h - a); s.lineTo(l, h - b); s.lineTo(l, h + b); s.lineTo(a, h + a); s.lineTo(b, h + l); s.lineTo(-b, h + l); s.lineTo(-a, h + a); s.lineTo(-l, h + b); s.lineTo(-l, h - b); s.lineTo(-a, h - a); s.closePath(); return new T.ExtrudeGeometry(s, { depth: .0026, bevelEnabled: true, bevelSize: .0008, bevelThickness: .0011, bevelSegments: 3 }).translate(0, 0, -.0013); }
/* The board: a frame of walnut with a line of brass, 64 squares of maple and walnut, each with grain of its own. c: a square, y = 0 its face. */
export function board(c) {
  const a = [], S = c * 8, W = S + .1, dark = ['#6b4029', '#734629', '#633a26'], light = ['#e3c08c', '#dfb981', '#e8c795']; for (let i = 0; i < 64; i++) { const x = i % 8, y = floor(i / 8), odd = (x + y) % 2, g = new T.BoxGeometry(c - .0006, .012, c - .0006), uv = g.attributes.uv, k = (i * 7 + y * 3) % 11, turn = odd ? 1 : 0; for (let j = 0; j < uv.count; j++) { const u = uv.getX(j) * c, v = uv.getY(j) * c; uv.setXY(j, (turn ? v : u) + k * .137, (turn ? u : v) + k * .211); } a.push(made('wood', (odd ? dark : light)[(x * 5 + y * 3) % 3], g.translate((x - 3.5) * c, -.006, (y - 3.5) * c), { by: 'uv' })); }
  const s = oblong(W, W, .012), hole = oblong(S + .0005, S + .0005); s.holes.push(hole); a.push(made('wood', '#4a2a1c', slab(s, -.026, .0275, .0028, 6), { by: 'sides', wear: .12 })); const l = oblong(S + .011, S + .011), li = oblong(S + .0055, S + .0055); l.holes.push(li); a.push(made('brass', BRASS, slab(l, -.002, .0042, .0006, 2), { by: 'sides' })); a.push(made('wood', '#2a1810', new T.BoxGeometry(S, .012, S).translate(0, -.019, 0), { by: 'sides' })); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) a.push(made('brass', BRASS, turned([[0, .0014], [.0072, .0014], ...bead(.0072, .0014, .0036, .0008, 4), [0, .0044]], 20).translate(x * (W / 2 - .017), 0, z * (W / 2 - .017)), { by: 'sides' })); return join(a);
}
export { WOOD };
