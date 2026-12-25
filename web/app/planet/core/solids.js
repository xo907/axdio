/* Axdio — The planet: what one bumps into and stands on, besides the ground. Everything built is a "thing" that stands at d,
   looks along f, with its zero at height h; its solid parts are simple shapes in its own metres along the ground: x to its
   left hand, z ahead, y up. (Along the ground, not through the ball: lay() bends geometry the same way, so a floor of
   sixty metres is as flat for feet as it looks.)
   shapes: { box: [x, z, half width, half depth, turn], y: [from, to] }   a block; its top can be stood on
           { round: [x, z, r], y: [from, to] }                             a post, a drum
           { ramp: [x, z, half width, half depth, turn], y: [low, high] }  rises along its own z; stairs and slopes
   more:   thin: true (one can jump up through it: branches, awnings), soft: how much it throws one up (drums, mushrooms), top: false (can't be stood on) */
import * as T from '/web/app/planet/lib/three.js';
import { R, toFace, fromFace, near, clamp } from '/web/app/planet/core/math.js';
const { sqrt, cos, sin, abs, min, max, asin, floor } = Math, CELLS = 64, SIDE = R * Math.PI / 2 / CELLS, _p = [0, 0, 0], _r = new T.Vector3(), _d = new T.Vector3();
export const STEP = .42;                                  // metres one steps up without a jump
// Where d2 is in the metres of a thing at d looking along f.
export function local(d, f, d2, out) { const x = d2.x - d.x, y = d2.y - d.y, z = d2.z - d.z, c = sqrt(x * x + y * y + z * z), s = 2 * asin(min(1, c / 2)) * R; _r.crossVectors(d, f); const a = d2.dot(_r), b = d2.dot(f), l = sqrt(a * a + b * b); if (l < 1e-12) { out.x = out.z = 0; return out; } out.x = a / l * s; out.z = b / l * s; return out; }
/* Bends geometry that was made in a thing's own metres onto the ball (its vertices are then real places: no matrix needed). */
export function lay(g, d, f, h = 0) {
  const p = g.attributes.position, n = g.attributes.normal, r = _r.clone().crossVectors(d, f).normalize(), q = new T.Vector3(), up = new T.Vector3(), e = new T.Vector3(), a = new T.Vector3(), turn = new T.Quaternion(), m = new T.Matrix4().makeBasis(r, d, f), base = new T.Quaternion().setFromRotationMatrix(m); const out = p.array instanceof Float32Array ? p : new T.BufferAttribute(new Float32Array(p.count * 3), 3), on = n && (n.array instanceof Float32Array ? n : new T.BufferAttribute(new Float32Array(p.count * 3), 3));
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); near(d, f, x, z, up); q.copy(up).multiplyScalar(R + h + y); if (n) { e.set(n.getX(i), n.getY(i), n.getZ(i)).applyQuaternion(base); a.crossVectors(d, up); const s = a.length(); if (s > 1e-7) e.applyQuaternion(turn.setFromAxisAngle(a.multiplyScalar(1 / s), asin(min(1, s)))); on.setXYZ(i, e.x, e.y, e.z); } out.setXYZ(i, q.x, q.y, q.z); }
  g.setAttribute('position', out); if (n) g.setAttribute('normal', on); g.boundingSphere = g.boundingBox = null; g.computeBoundingSphere(); return g;
}
export class Solids {
  constructor(terrain) { this.terrain = terrain; this.cells = new Map(); this.n = 0; }
  cell(f, i, j) { return (f * CELLS + j) * CELLS + i; }
  /* Adds a thing: { d, f, h, shapes }, gives it back (hand it to remove()). */
  add(t) {
    t.id = ++this.n; let far = 0; for (const s of t.shapes) { const a = s.box || s.ramp, q = s.round; far = max(far, a ? sqrt(a[0] * a[0] + a[1] * a[1]) + sqrt(a[2] * a[2] + a[3] * a[3]) : sqrt(q[0] * q[0] + q[1] * q[1]) + q[2]); if (a) { s.c = cos(a[4] || 0); s.s = sin(a[4] || 0); } } t.far = far; t.cells = new Set();
    const [f, a, b] = toFace(t.d, _p), k = Math.ceil((far + 1) / SIDE / .7), i0 = floor((a * .5 + .5) * CELLS), j0 = floor((b * .5 + .5) * CELLS);
    for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { let g = f, x = i0 + i, y = j0 + j; fromFace(f, clamp((x + .5) / CELLS * 2 - 1, -1.6, 1.6), clamp((y + .5) / CELLS * 2 - 1, -1.6, 1.6), _d); if (_d.angleTo(t.d) * R > far + SIDE * 1.1) continue; if (x < 0 || y < 0 || x >= CELLS || y >= CELLS) { const q = toFace(_d, [0, 0, 0]); g = q[0]; x = clamp(floor((q[1] * .5 + .5) * CELLS), 0, CELLS - 1); y = clamp(floor((q[2] * .5 + .5) * CELLS), 0, CELLS - 1); } t.cells.add(this.cell(g, x, y)); }
    for (const c of t.cells) { let l = this.cells.get(c); if (!l) this.cells.set(c, l = []); l.push(t); } return t;
  }
  remove(t) { for (const c of t?.cells || []) { const l = this.cells.get(c), i = l ? l.indexOf(t) : -1; if (i >= 0) l.splice(i, 1); if (l && !l.length) this.cells.delete(c); } }
  at(d) { const [f, a, b] = toFace(d, _p); return this.cells.get(this.cell(f, clamp(floor((a * .5 + .5) * CELLS), 0, CELLS - 1), clamp(floor((b * .5 + .5) * CELLS), 0, CELLS - 1))) || NONE; }
  /* What one would stand on at d for feet at height y (they may step up a little): the height; what: the thing and shape, or null for the ground. */
  floor(d, y, r = .2, what) {
    let top = this.terrain.height(d); if (what) what.thing = what.shape = null;
    for (const t of this.at(d)) { local(t.d, t.f, d, _l); if (_l.x * _l.x + _l.z * _l.z > (t.far + r) ** 2) continue; for (const s of t.shapes) { if (s.top === false) continue; const h = t.h + topAt(s, _l.x, _l.z, r); if (h > top && h <= y + STEP) { top = h; if (what) { what.thing = t; what.shape = s; } } } }
    return top;
  }
  /* The lowest thing over one's head at d, above y. */
  roof(d, y) { let low = Infinity; for (const t of this.at(d)) { local(t.d, t.f, d, _l); for (const s of t.shapes) { if (s.thin || s.ramp) continue; if (topAt(s, _l.x, _l.z, .05) > -1e8 && t.h + s.y[0] >= y) low = min(low, t.h + s.y[0]); } } return low; }
  /* Pushes someone (radius r, from height y to y + tall) at d out of what they stand in. Changes d, gives how often it touched. */
  push(d, y, r = .28, tall = 1.45) {
    let hits = 0; for (let k = 0; k < 3; k++) { let any = 0;
      for (const t of this.at(d)) { local(t.d, t.f, d, _l); if (_l.x * _l.x + _l.z * _l.z > (t.far + r) ** 2) continue; let x = _l.x, z = _l.z, moved = false;
        for (const s of t.shapes) { if (s.thin) continue; const lo = t.h + s.y[0], hi = t.h + (s.ramp ? topAt(s, x, z, r) : s.y[1]); if (y + tall <= lo || y + STEP * .98 >= hi) continue;
          if (s.round) { const u = x - s.round[0], v = z - s.round[1], q = s.round[2] + r, l = u * u + v * v; if (l < q * q) { const m = sqrt(l) || 1e-6; x += u / m * (q - m); z += v / m * (q - m); moved = true; } }
          else { const a = s.box || s.ramp, u = x - a[0], v = z - a[1], p = u * s.c - v * s.s, q = u * s.s + v * s.c, dx = abs(p) - a[2], dz = abs(q) - a[3]; if (dx >= r || dz >= r) continue; let mx = 0, mz = 0; if (dx > 0 && dz > 0) { const l = sqrt(dx * dx + dz * dz); if (l >= r) continue; mx = Math.sign(p) * dx / l * (r - l); mz = Math.sign(q) * dz / l * (r - l); } else if (dx > dz) mx = Math.sign(p) * (r - dx); else mz = Math.sign(q) * (r - dz); x += mx * s.c + mz * s.s; z += -mx * s.s + mz * s.c; moved = true; }
        }
        if (moved) { near(t.d, t.f, x, z, d); any++; } }
      hits += any; if (!any) break; }
    return hits;
  }
  /* How far one can see from the real place (d, y) along the ground direction e and upwards (across and up metres per metre looked), at most far metres, before something's in the way. For the camera. */
  sight(d, y, e, across, up, far, r = .18) {
    let was = 0; for (let s = .2; s <= far + .001; s += .2) { const a = s * across / R; _d.set(d.x * cos(a) + e.x * sin(a), d.y * cos(a) + e.y * sin(a), d.z * cos(a) + e.z * sin(a)); const h = y + up * s; if (h < this.terrain.height(_d) + r) return was;
      for (const t of this.at(_d)) { local(t.d, t.f, _d, _l); if (_l.x * _l.x + _l.z * _l.z > (t.far + r) ** 2) continue; for (const q of t.shapes) { if (q.thin || q.see) continue; const top = topAt(q, _l.x, _l.z, r); if (top > -1e8 && h < t.h + top + r && h > t.h + q.y[0] - r) return was; } } was = s; }
    return far;
  }
}
const NONE = [], _l = { x: 0, z: 0 };
function topAt(s, x, z, r) {                              // height of a shape's top over a point, or nothing
  if (s.round) { const u = x - s.round[0], v = z - s.round[1], q = s.round[2] + r * .5; return u * u + v * v < q * q ? s.y[1] : -1e9; }
  const a = s.box || s.ramp, u = x - a[0], v = z - a[1], p = u * s.c - v * s.s, q = u * s.s + v * s.c, e = r * .5; if (abs(p) > a[2] + e || abs(q) > a[3] + e) return -1e9; return s.ramp ? s.y[0] + (s.y[1] - s.y[0]) * clamp((q / a[3] + 1) / 2, 0, 1) : s.y[1];
}
