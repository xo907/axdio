/* Axdio — The planet: soft shapes. A Field is a list of simple forms (balls, cones with round ends, boxes, rings, anything
   with a distance function) that flow into each other or are cut out of each other. at(x, y, z) is how far a point is from
   its skin: below 0 inside, above 0 outside. mesh.js turns fields into triangles.
   Every form says how fine its triangles should be (cell, metres) and how softly it joins the ones before it (k). */
const { sqrt, abs, min, max, sin, cos } = Math;
const BALL = 0, CONE = 1, BOX = 2, RING = 3, OWN = 4;

function one(q, x, y, z) {
  const t = q.t;
  if (t === CONE) {
    const px = x - q.x, py = y - q.y, pz = z - q.z, h = px * q.bx + py * q.by + pz * q.bz, w = h - q.l2, cx = px * q.l2 - q.bx * h, cy = py * q.l2 - q.by * h, cz = pz * q.l2 - q.bz * h;
    const x2 = cx * cx + cy * cy + cz * cz, y2 = h * h * q.l2, z2 = w * w * q.l2, k = q.k2 * x2;
    if ((w > 0 ? 1 : w < 0 ? -1 : 0) * q.a2 * z2 > k) return sqrt(x2 + z2) * q.il - q.rb;
    if ((h > 0 ? 1 : h < 0 ? -1 : 0) * q.a2 * y2 < k) return sqrt(x2 + y2) * q.il - q.ra;
    return (sqrt(x2 * q.a2 * q.il) + h * q.rr) * q.il - q.ra;
  }
  if (t === OWN) return q.f(x, y, z);
  let a = x - q.x, b = y - q.y, c = z - q.z; const m = q.m;
  if (m) { const i = a, j = b, l = c; a = m[0] * i + m[1] * j + m[2] * l; b = m[3] * i + m[4] * j + m[5] * l; c = m[6] * i + m[7] * j + m[8] * l; }
  if (t === BALL) { a *= q.a; b *= q.b; c *= q.c; const k0 = sqrt(a * a + b * b + c * c); if (k0 < 1e-6) return -q.r; a *= q.a; b *= q.b; c *= q.c; return k0 * (k0 - 1) / sqrt(a * a + b * b + c * c); }
  if (t === BOX) { a = abs(a) - q.a; b = abs(b) - q.b; c = abs(c) - q.c; const u = a > 0 ? a : 0, v = b > 0 ? b : 0, w = c > 0 ? c : 0; return sqrt(u * u + v * v + w * w) + min(max(a, b, c), 0) - q.r; }
  /* RING */ const u = a * q.a, w = c * q.c, k0 = sqrt(u * u + w * w); if (k0 < 1e-6) return q.r0; const e = k0 * (k0 - 1) / sqrt(u * u * q.a * q.a + w * w * q.c * q.c); return sqrt(e * e + b * b) - q.r;
}
const soft = (a, b, k) => { if (k <= 0) return a < b ? a : b; const h = k - abs(a - b); return h <= 0 ? (a < b ? a : b) : min(a, b) - h * h * h / (6 * k * k); };
export function run(list, x, y, z) { let d = 9; for (let i = 0; i < list.length; i++) { const q = list[i], e = one(q, x, y, z); d = q.o ? -soft(-d, e, q.k) : soft(d, e, q.k); } return d; }

// A turn as nine numbers: rx, ry, rz in turn (x first), the way three.js does its Euler angles; stored the other way round, as points are turned back into the form's own space.
export function turn(rx = 0, ry = 0, rz = 0) { if (!rx && !ry && !rz) return null; const a = cos(rx), b = sin(rx), c = cos(ry), d = sin(ry), e = cos(rz), f = sin(rz); return [c * e, a * f + b * e * d, b * f - a * e * d, -c * f, a * e - b * f * d, b * e + a * f * d, d, -b * c, a * c]; }

export class Field {
  constructor(from) { this.list = from ? from.list.slice() : []; this.bump = null; this.rough = 0; }
  add(q, { k = .02, cell = 0, cut = false, tag = '' } = {}) { q.k = k; q.o = cut ? 1 : 0; q.cell = cell || Math.min(.02, Math.max(.0055, q.size * .3)); q.tag = tag; this.list.push(q); return this; }
  // A ball with three radii, maybe turned.
  ball(x, y, z, rx, ry = rx, rz = rx, o = {}) { const r = max(rx, ry, rz); return this.add({ t: BALL, x, y, z, a: 1 / rx, b: 1 / ry, c: 1 / rz, r: min(rx, ry, rz), m: o.turn ? turn(...o.turn) : null, size: min(rx, ry, rz), X: x, Y: y, Z: z, R: r }, o); }
  // From a to b, ra thick at one end and rb at the other.
  cone(ax, ay, az, bx, by, bz, ra, rb = ra, o = {}) {
    const x = bx - ax, y = by - ay, z = bz - az, l2 = max(x * x + y * y + z * z, 1e-9), rr = ra - rb; if (rr * rr >= l2 * .98) return ra > rb ? this.ball(ax, ay, az, ra, ra, ra, o) : this.ball(bx, by, bz, rb, rb, rb, o);
    return this.add({ t: CONE, x: ax, y: ay, z: az, bx: x, by: y, bz: z, l2, il: 1 / l2, rr, a2: l2 - rr * rr, k2: Math.sign(rr) * rr * rr, ra, rb, size: min(ra, rb), X: ax + x / 2, Y: ay + y / 2, Z: az + z / 2, R: sqrt(l2) / 2 + max(ra, rb) }, o);
  }
  // A line of points [x, y, z, r], each joined to the next: limbs, tails, horns.
  line(pts, o = {}) { for (let i = 1; i < pts.length; i++) { const [a, b, c, r] = pts[i - 1], [d, e, f, s] = pts[i]; this.cone(a, b, c, d, e, f, r, s, i > 1 ? { ...o, k: o.join ?? Math.min(r, s) * .5 } : o); } return this; }
  box(x, y, z, hx, hy, hz, r = .01, o = {}) { return this.add({ t: BOX, x, y, z, a: hx - r, b: hy - r, c: hz - r, r, m: o.turn ? turn(...o.turn) : null, size: max(r * 1.6, min(hx, hy, hz) * .6), X: x, Y: y, Z: z, R: sqrt(hx * hx + hy * hy + hz * hz) }, o); }
  // Lies flat (round y), R1 wide along x and R2 along z, r thick.
  ring(x, y, z, R1, R2, r, o = {}) { return this.add({ t: RING, x, y, z, a: 1 / R1, c: 1 / R2, r, r0: min(R1, R2) - r, m: o.turn ? turn(...o.turn) : null, size: r, X: x, Y: y, Z: z, R: max(R1, R2) + r }, o); }
  own(f, x, y, z, R, size, o = {}) { return this.add({ t: OWN, f, size, X: x, Y: y, Z: z, R }, o); }
  with(f, o = {}) { for (const q of f.list) this.list.push(o.k === undefined && !o.cell ? q : { ...q, k: o.k ?? q.k, cell: o.cell || q.cell }); return this; }
  // The same forms on the other side of the body.
  both(f) { const n = this.list.length; f(this, 1); f(this, -1); return n; }
  at(x, y, z) { const d = run(this.list, x, y, z); return this.bump ? d + this.bump(x, y, z, d) : d; }
  // How far the nearest form is, if that's less than d (else d): quick, and without how they flow together.
  quick(x, y, z, d) { const L = this.list; for (let i = 0; i < L.length; i++) { const q = L[i], a = x - q.X, b = y - q.Y, c = z - q.Z, r = q.R + d; if (q.o || r <= 0 || a * a + b * b + c * c >= r * r) continue; const e = one(q, x, y, z); if (e < d) d = e; } return d; }
  // Which of the forms may matter within h of a point; out.d is how far the point is, out.want the finest cell a form right there asks for.
  near(list, x, y, z, h, out) {
    const n = list.length, D = _d; let m = 9, big = 0, cut = false; for (let i = 0; i < n; i++) { const q = list[i], e = D[i] = one(q, x, y, z); if (q.o) cut = true; else if (e < m) m = e; if (q.k > big) big = q.k; }
    const keep = []; let d = 9, want = 1; for (let i = 0; i < n; i++) { const q = list[i], e = D[i], lim = 2.2 * h + q.k;
      if (q.o ? e < -d + lim : cut ? e < d + lim || e < m + 2.2 * h + big : e < m + 2.2 * h + big) { keep.push(q); if (q.cell < want && abs(e) < h + q.cell * 1.2) want = q.cell; }
      d = q.o ? -soft(-d, e, q.k) : soft(d, e, q.k); }
    out.d = this.bump ? d + this.bump(x, y, z, d) : d; out.want = want; return keep;
  }
  // The box all of it fits in.
  bounds() { const b = [9, 9, 9, -9, -9, -9]; for (const q of this.list) if (!q.o) { b[0] = min(b[0], q.X - q.R); b[1] = min(b[1], q.Y - q.R); b[2] = min(b[2], q.Z - q.R); b[3] = max(b[3], q.X + q.R); b[4] = max(b[4], q.Y + q.R); b[5] = max(b[5], q.Z + q.R); } return b; }
}
const _d = new Float64Array(4096);
export { soft };
export const carve = (a, b, k) => -soft(-a, b, k);           // a without b

/* ---- Small sums used by everyone ---- */
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export function rng(seed) { let s = (seed | 0) || 1; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash3 = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 ^ 0x5bd1e995) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// Smooth chance, -1 to 1, one bump a unit.
export function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  const e = mix(mix(hash3(i, j, k), hash3(i + 1, j, k), a), mix(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), a), b), f = mix(mix(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), a), mix(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), a), b);
  return mix(e, f, c) * 2 - 1;
}
