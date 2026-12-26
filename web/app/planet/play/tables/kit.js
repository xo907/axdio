/* Axdio — The planet: small helpers for what lies on the tables: things turned on a lathe, soft-edged blocks, many of one kind. */
import * as T from '/web/app/planet/lib/three.js';
const { hypot, cos, sin, PI } = Math, _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _p = new T.Vector3(), _s = new T.Vector3();
/* Turned on a lathe: profile [[r, y], ...] from the foot up. Where it bends by more than `sharp` it gets an edge, elsewhere it's round. */
export function turned(p, n = 32, sharp = .55) {
  const pos = [], nor = [], uv = [], ix = [], way = i => { const a = p[i], b = p[i + 1], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; }, rows = []; let v = 0;
  p.forEach((q, i) => { const A = i ? way(i - 1) : null, B = i < p.length - 1 ? way(i) : null; if (i) v += hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]); if (A && B && A[0] * B[0] + A[1] * B[1] > cos(sharp)) { const x = A[0] + B[0], y = A[1] + B[1], l = hypot(x, y); rows.push([q, [x / l, y / l], v, true]); } else { if (A) rows.push([q, A, v, true]); if (B) rows.push([q, B, v, false]); } });
  rows.forEach(([q, k, t, joined], i) => { for (let j = 0; j <= n; j++) { const a = j / n * 2 * PI, c = cos(a), s = sin(a); pos.push(s * q[0], q[1], c * q[0]); nor.push(s * k[0], k[1], c * k[0]); uv.push(j / n * 2 * PI * .03, t); if (joined && i && j < n) { const b = i * (n + 1) + j, d = b - n - 1; ix.push(d, d + 1, b, b, d + 1, b + 1); } } });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g;
}
// Pieces of a profile: a round bead that stands out by `out` between two heights, and a smooth way through some points.
export const bead = (r, y0, y1, out = (y1 - y0) / 2, n = 7) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * PI; return [r + sin(a) * out, (y0 + y1) / 2 - cos(a) * (y1 - y0) / 2]; });
export const flow = (pts, n = 12) => new T.CatmullRomCurve3(pts.map(q => new T.Vector3(q[0], q[1], 0)), false, 'centripetal').getPoints(n).map(q => [q.x, q.y]);
// A flat shape, extruded upwards from y, with soft edges.
export function slab(shape, y, high, soft = .003, curve = 8) { const g = new T.ExtrudeGeometry(shape, { depth: high - soft * 2, bevelEnabled: soft > 0, bevelSize: soft, bevelThickness: soft, bevelOffset: -soft, bevelSegments: 3, curveSegments: curve }); return g.rotateX(-PI / 2).translate(0, y + soft, 0); }
export const oblong = (w, d, r = 0) => { const s = new T.Shape(), x = w / 2, y = d / 2; if (!r) { s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath(); return s; } s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, PI / 2, PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, PI, PI * 1.5); return s; };
// Many of one thing in one draw call: clear(), put() each, done().
export class Lot {
  constructor(g, mat, most, into, shade = true) { const m = this.m = new T.InstancedMesh(g, mat, most); m.frustumCulled = false; m.castShadow = shade; m.receiveShadow = true; m.count = 0; m.visible = false; m.instanceMatrix.setUsage(T.DynamicDrawUsage); this.most = most; into.add(m); }
  clear() { this.m.count = 0; return this; }
  put(x, y, z, ry = 0, s = 1, rx = 0, rz = 0) { const m = this.m; if (m.count >= this.most) return; m.setMatrixAt(m.count++, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(s, s, s))); }
  tint(c) { this.m.setColorAt(this.m.count - 1, c); this.m.instanceColor.needsUpdate = true; }
  done() { const m = this.m; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
  dispose() { this.m.removeFromParent(); this.m.geometry.dispose(); this.m.dispose(); }
}
