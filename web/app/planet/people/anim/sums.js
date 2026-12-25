/* Axdio — The planet: sums for moving bones. Turns are quaternions, four numbers each, kept in long flat arrays, so a frame
   makes nothing new. Springs are worked out exactly, so they're the same at 20 and at 240 frames a second.
   Everywhere: positive leans forward, turns to one's own left, and tips over to one's own left. */
const { sin, cos, sqrt, exp, atan2, floor, round, PI } = Math, H = Math.SQRT1_2;
export const TAU = PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), mix = (a, b, k) => a + (b - a) * k, ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const frac = x => x - floor(x), wrap = a => a - TAU * round(a / TAU), damp = (rate, dt) => 1 - exp(-rate * dt);
// Chance that's the same for everyone: 0 to 1 from whole numbers.
export const chance = (a, b = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// Slow wandering between -1 and 1.
export const wander = (t, seed = 0) => (sin(t * 1.13 + seed * 5.1) + sin(t * .71 + seed * 2.3 + 1.7) + sin(t * 1.93 + seed * 8.7 + .4) * .6) / 2.6;

/* ---- Turns: o[i ...] is the answer ---- */
export function mul(o, i, a, j, b, k) { const x = a[j], y = a[j + 1], z = a[j + 2], w = a[j + 3], X = b[k], Y = b[k + 1], Z = b[k + 2], W = b[k + 3]; o[i] = w * X + x * W + y * Z - z * Y; o[i + 1] = w * Y - x * Z + y * W + z * X; o[i + 2] = w * Z + x * Y - y * X + z * W; o[i + 3] = w * W - x * X - y * Y - z * Z; }
// b, seen from a: a back, then b.
export function within(o, i, a, j, b, k) { const x = -a[j], y = -a[j + 1], z = -a[j + 2], w = a[j + 3], X = b[k], Y = b[k + 1], Z = b[k + 2], W = b[k + 3]; o[i] = w * X + x * W + y * Z - z * Y; o[i + 1] = w * Y - x * Z + y * W + z * X; o[i + 2] = w * Z + x * Y - y * X + z * W; o[i + 3] = w * W - x * X - y * Y - z * Z; }
// Turned round, then bent forward, then tipped over: how trunks, heads and feet are described.
export function ypl(o, i, yaw, pitch, lean) { const cy = cos(yaw / 2), sy = sin(yaw / 2), cx = cos(pitch / 2), sx = sin(pitch / 2), cz = cos(lean / 2), sz = -sin(lean / 2), x = cy * sx, y = sy * cx, z = -sy * sx, w = cy * cx; o[i] = x * cz + y * sz; o[i + 1] = y * cz - x * sz; o[i + 2] = w * sz + z * cz; o[i + 3] = w * cz - z * sz; }
export function about(o, i, x, y, z, angle) { const s = sin(angle / 2); o[i] = x * s; o[i + 1] = y * s; o[i + 2] = z * s; o[i + 3] = cos(angle / 2); }
// Three axes at right angles (the columns) as a turn.
export function basis(o, i, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const t = ax + by + cz; let x, y, z, w, s; if (t > 0) { s = sqrt(t + 1) * 2; w = s / 4; x = (bz - cy) / s; y = (cx - az) / s; z = (ay - bx) / s; } else if (ax > by && ax > cz) { s = sqrt(1 + ax - by - cz) * 2; w = (bz - cy) / s; x = s / 4; y = (bx + ay) / s; z = (cx + az) / s; } else if (by > cz) { s = sqrt(1 + by - ax - cz) * 2; w = (cx - az) / s; x = (bx + ay) / s; y = s / 4; z = (cy + bz) / s; } else { s = sqrt(1 + cz - ax - by) * 2; w = (ay - bx) / s; x = (cx + az) / s; y = (cy + bz) / s; z = s / 4; }
  o[i] = x; o[i + 1] = y; o[i + 2] = z; o[i + 3] = w;
}
// From a towards b by k, the short way.
export function toward(o, i, a, j, b, k, t) { const s = a[j] * b[k] + a[j + 1] * b[k + 1] + a[j + 2] * b[k + 2] + a[j + 3] * b[k + 3] < 0 ? -t : t, u = 1 - t, x = a[j] * u + b[k] * s, y = a[j + 1] * u + b[k + 1] * s, z = a[j + 2] * u + b[k + 2] * s, w = a[j + 3] * u + b[k + 3] * s, l = 1 / sqrt(x * x + y * y + z * z + w * w); o[i] = x * l; o[i + 1] = y * l; o[i + 2] = z * l; o[i + 3] = w * l; }
// A point (or a direction) turned.
export function spin(o, i, q, j, x, y, z) { const a = q[j], b = q[j + 1], c = q[j + 2], w = q[j + 3], u = 2 * (b * z - c * y), v = 2 * (c * x - a * z), t = 2 * (a * y - b * x); o[i] = x + w * u + b * t - c * v; o[i + 1] = y + w * v + c * u - a * t; o[i + 2] = z + w * t + a * v - b * u; }
export function unspin(o, i, q, j, x, y, z) { const a = -q[j], b = -q[j + 1], c = -q[j + 2], w = q[j + 3], u = 2 * (b * z - c * y), v = 2 * (c * x - a * z), t = 2 * (a * y - b * x); o[i] = x + w * u + b * t - c * v; o[i + 1] = y + w * v + c * u - a * t; o[i + 2] = z + w * t + a * v - b * u; }
// A turn as axis times angle, and back.
export function toVec(o, i, q, j) { const s = q[j + 3] < 0 ? -1 : 1, x = q[j] * s, y = q[j + 1] * s, z = q[j + 2] * s, l = sqrt(x * x + y * y + z * z), k = l < 1e-7 ? 2 : 2 * atan2(l, q[j + 3] * s) / l; o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; }
export function fromVec(o, i, x, y, z) { const a = sqrt(x * x + y * y + z * z), k = a < 1e-7 ? .5 : sin(a / 2) / a; o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; o[i + 3] = cos(a / 2); }

/* ---- Springs ---- */
/* How a spring gets from where it is (x away from rest, moving at v) through dt: x' = a x + b v, v' = c x + d v. f: swings a second,
   z: how much it's damped (1 not at all bouncy, .3 very). The same four numbers do for everything with this f, z and dt. */
export function spring(out, f, z, dt) {
  const w = f * TAU, e = exp(-z * w * dt); if (z < .999) { const q = w * sqrt(1 - z * z), s = sin(q * dt), c = cos(q * dt), k = z * w / q; out[0] = e * (c + k * s); out[1] = e * s / q; out[2] = -e * s * w * w / q; out[3] = e * (c - k * s); } else { out[0] = e * (1 + w * dt); out[1] = e * dt; out[2] = -e * w * w * dt; out[3] = e * (1 - w * dt); } return out;
}
export { H };
