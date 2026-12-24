/* Axdio — The planet: the unrolled ball, worked out in script like the shaders do (core/share.js has the same sums).
   The planet is a real little ball, but near the ground it's drawn as if it were far bigger, unrolled round the player:
   distances and directions from them stay true, only the bend is gentler. High up it closes into the little ball again.
   "real": metres from the planet's middle on the real ball. "drawn": where that ends up in the picture (same middle under
   the player's feet, so close to them both are the same). Cameras live in the drawn world. */
import * as T from '/web/app/planet/lib/three.js';
import { R, step3 } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
const { sin, cos, atan2, sqrt, max } = Math, C = U.axC.value;
export const WIDE = 6400;                                 // metres: the ball's radius as drawn near the ground
// Where the player is, and how much the ground bends for a camera so many metres over it.
export function centre(d, up = 0) { C.copy(d); U.axK.value = 1 / WIDE + (1 / R - 1 / WIDE) * step3(70, 520, up); }
export const off = () => { U.axK.value = 0; };
export const bend = () => U.axK.value;

export function toDrawn(p, out = new T.Vector3()) {
  const K = U.axK.value; if (!K) return out.copy(p); const r = sqrt(p.x * p.x + p.y * p.y + p.z * p.z), x = p.x / r, y = p.y / r, z = p.z / r, h = r - R, co = x * C.x + y * C.y + z * C.z;
  let tx = x - C.x * co, ty = y - C.y * co, tz = z - C.z * co; const si = sqrt(tx * tx + ty * ty + tz * tz), b = atan2(si, co) * R * K, s = sin(b / 2), up = R + h * cos(b) - 2 / K * s * s, side = (1 / K + h) * sin(b) / max(si, 1e-9);
  return out.set(C.x * up + tx * side, C.y * up + ty * side, C.z * up + tz * side);
}
// And back: the real place of a drawn point.
export function toReal(q, out = new T.Vector3()) {
  const K = U.axK.value; if (!K) return out.copy(q); const W = 1 / K, k = W - R, x = q.x + C.x * k, y = q.y + C.y * k, z = q.z + C.z * k, r = sqrt(x * x + y * y + z * z), co = (x * C.x + y * C.y + z * C.z) / r;
  const tx = x / r - C.x * co, ty = y / r - C.y * co, tz = z / r - C.z * co, si = sqrt(tx * tx + ty * ty + tz * tz), a = atan2(si, co) * W / R, h = r - W, ca = cos(a) * (R + h), sa = sin(a) * (R + h) / max(si, 1e-9);
  return out.set(C.x * ca + tx * sa, C.y * ca + ty * sa, C.z * ca + tz * sa);
}
// A direction at the real place p, turned like the ground there; q: the same as a turn.
const _a = new T.Vector3(), _d = new T.Vector3();
export function turnAt(p, q = new T.Quaternion()) { _d.copy(p).normalize(); const co = _d.dot(C); _a.crossVectors(C, _d); const si = _a.length(); if (si < 1e-7 || !U.axK.value) return q.identity(); return q.setFromAxisAngle(_a.multiplyScalar(1 / si), atan2(si, co) * (R * U.axK.value - 1)); }
const _t = new T.Quaternion();
export const turn = (v, p) => v.applyQuaternion(turnAt(p, _t));

/* What the camera (or a shadow map) can't see isn't drawn: three.js asks with spheres round things where they really are. */
const F = T.Frustum.prototype, ask = F.intersectsSphere, _s = new T.Sphere();
F.intersectsSphere = function (s) { if (!U.axK.value) return ask.call(this, s); toDrawn(s.center, _s.center); const a = Math.acos(Math.min(1, Math.max(-1, s.center.dot(C) / max(1, s.center.length())))); _s.radius = s.radius * (1 + a * a * .25); return ask.call(this, _s); };
