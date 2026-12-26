/* Axdio — The planet: sums for standing on a ball.
   A place is a direction from the planet's middle (a unit vector, "d"). Metres are metres along the ground at sea level.
   The ball is cut into the six faces of a cube (each bulged out), which is how the ground is stored and drawn: a place is
   then a face and two numbers from -1 to 1 (a to its right, b up), evenly spaced in angle. */
import * as T from '/web/app/planet/lib/three.js';

export const R = 600;                                     // metres from the middle to sea level
export const FACE = R * Math.PI / 2;                      // metres across a face, along the ground
const { sin, cos, tan, atan, atan2, acos, min, max, abs, sqrt, PI, floor, exp } = Math;
export const V3 = T.Vector3, TAU = PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const step3 = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };       // GLSL's smoothstep
export const damp = (rate, dt) => 1 - exp(-rate * dt);                                                     // how far to go this frame towards something

/* ---- Places ---- */
export const POLE = new V3(0, 1, 0);                      // the town
export const at = (lat, lon) => { const a = lat * PI / 180, o = lon * PI / 180; return new V3(sin(a) * cos(o), cos(a), sin(a) * sin(o)); };       // degrees from the pole, and round it
export const latLon = d => [acos(clamp(d.y, -1, 1)) * 180 / PI, (atan2(d.z, d.x) * 180 / PI + 360) % 360];
export const tangent = (v, d) => v.addScaledVector(d, -v.dot(d)).normalize();                               // v, laid flat on the ground at d
export const toward = (d, to, out = new V3()) => { const k = -to.dot(d); out.copy(to).addScaledVector(d, k); return out.lengthSq() < 1e-12 ? tangent(out.set(.3, .5, .8), d) : out.normalize(); };
export const angle = (a, b) => { const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z; return 2 * Math.asin(min(1, sqrt(x * x + y * y + z * z) / 2)); };       // exact for near places, where acos isn't
export const dist = (a, b) => angle(a, b) * R;            // metres along the ground
const _r = new V3();
// The point (x, z) in the own frame of something that stands at d and looks along f: z metres ahead of it, x metres to its
// left hand (to the right for whoever looks it in the face). It's where face() and place() put the thing's own x and z.
export const near = (d, f, x, z, out = new V3()) => { const s = sqrt(x * x + z * z); if (s < 1e-6) return out.copy(d); _r.crossVectors(d, f).normalize(); const a = s / R, k = sin(a) / s, fx = f.x, fy = f.y, fz = f.z, c = cos(a); return out.set(d.x * c + (_r.x * x + fx * z) * k, d.y * c + (_r.y * x + fy * z) * k, d.z * c + (_r.z * x + fz * z) * k).normalize(); };
// Walk s metres from d along f; both are changed (f stays pointing ahead).
export const walk = (d, f, s) => { const a = s / R, c = cos(a), k = sin(a), x = d.x, y = d.y, z = d.z; d.set(x * c + f.x * k, y * c + f.y * k, z * c + f.z * k).normalize(); f.set(f.x * c - x * k, f.y * c - y * k, f.z * c - z * k); return tangent(f, d); };
// A direction carried along the ground from one place to another without turning it.
export const carry = (v, from, to) => { _q.setFromUnitVectors(from, to); return tangent(v.applyQuaternion(_q), to); };
const _q = new T.Quaternion(), _m = new T.Matrix4(), _x = new V3(), _f = new V3();
// How something stands at d with its z looking along f and its y straight up.
export const face = (q, d, f) => { _x.crossVectors(d, f).normalize(); _f.crossVectors(_x, d); return q.setFromRotationMatrix(_m.makeBasis(_x, d, _f)); };
export const place = (m, d, f, h = 0, scale = 1) => { _x.crossVectors(d, f).normalize(); _f.crossVectors(_x, d); m.makeBasis(_x, d, _f); const r = R + h; if (scale !== 1) m.scale(_x.set(scale, scale, scale)); return m.setPosition(d.x * r, d.y * r, d.z * r); };

// Which way f looks at d as one number (0 to TAU), and back. Measured from a direction carried there from the town, so only the town's exact far side is an odd spot.
const _h = new V3(), _k = new V3();
export const heading = (d, f) => { carry(_h.set(0, 0, 1), POLE, d); return (atan2(_k.crossVectors(_h, f).dot(d), _h.dot(f)) + TAU) % TAU; };
export const aim = (d, a, out = new V3()) => carry(out.set(0, 0, 1), POLE, d).applyAxisAngle(d, a);

/* ---- The six faces: normal, right, up (right x up = normal) ---- */
export const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
].map(a => a.map(v => new V3(...v)));
export function faceOf(d) { const x = abs(d.x), y = abs(d.y), z = abs(d.z); return x >= y && x >= z ? (d.x > 0 ? 0 : 1) : y >= z ? (d.y > 0 ? 2 : 3) : d.z > 0 ? 4 : 5; }
// Where a place is on a face (its own unless another is asked for): out = [face, a, b].
export function toFace(d, out = [0, 0, 0], f = faceOf(d)) { const [n, r, u] = FACES[f], k = 1 / d.dot(n); out[0] = f; out[1] = atan(d.dot(r) * k) * 4 / PI; out[2] = atan(d.dot(u) * k) * 4 / PI; return out; }
export function fromFace(f, a, b, out = new V3()) { const [n, r, u] = FACES[f], x = tan(a * PI / 4), y = tan(b * PI / 4), k = 1 / sqrt(1 + x * x + y * y); return out.set((n.x + r.x * x + u.x * y) * k, (n.y + r.y * x + u.y * y) * k, (n.z + r.z * x + u.z * y) * k); }

/* ---- Chance that's the same for everyone ---- */
export function rng(seed) { let s = (seed | 0) || 1; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const hash = (...a) => { let h = 2166136261; for (const x of a) { h = Math.imul(h ^ (x | 0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15; } return h >>> 0; };
export const hashText = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };

/* ---- The sun goes round an axis through +Z, a little to its side: there the sun never sets, and on the far side it
   never rises. A day takes DAY seconds, by the server's clock, so everyone has the same sky. ---- */
export const DAY = 48 * 60, TILT = 17 * PI / 180, AXIS = new V3(0, 0, 1);
export function sunAt(seconds, out = new V3()) { const p = (seconds / DAY % 1) * TAU, c = cos(TILT); return out.set(sin(p) * c, -cos(p) * c, sin(TILT)); }       // 0: midnight in the town, a half: noon; it rises over +X (the mountains) and sets over -X (the sea)
export const sunHeight = (sun, d) => Math.asin(clamp(sun.dot(d), -1, 1)) * 180 / PI;                        // degrees above the horizon at d
// The hour of the day at a place, 0 to 24, from where the sun is (near the axis the hour hardly matters: use sunHeight).
export function hourAt(sun, d) { const a = atan2(sun.x, -sun.y), b = atan2(d.x, -d.y); return ((a - b) / TAU * 24 + 36) % 24; }
