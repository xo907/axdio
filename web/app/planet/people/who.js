/* Axdio — The planet: the body everyone shares, as soft shapes (field.js) round the bones: trunk, arms, legs, hands, feet.
   Clothes use the same shapes, only wider, so they fit whoever wears them. Heads and everything that makes a cat a cat are
   in kinds.js. */
import { clamp, mix, ease } from '/web/app/planet/people/field.js';
const { sqrt, abs, min, max, sin, cos, PI, hypot, exp } = Math, H = Math.SQRT1_2;

export const BUILD = { tall: 0, legs: 0, arms: 0, wide: 0, head: 0, neck: 0, belly: 0, chest: 0, cheeks: 0, muzzle: 0, ears: 0, tail: 0, hands: 0, feet: 0, nape: 0 };

/* ---- The body all kinds share ---- */
// How thick this one is all over.
const girth = b => (1 + b.tall * .08) * (1 + b.wide * .12);
/* The trunk is one smooth form from the crotch to the neck: half its width and depth, and how far forward its middle is, at
   heights given as shares of the way from the hips (0) to the shoulders (1). */
const TRUNK = [[-.3, .03, .035, 0], [-.2, .074, .066, 0], [-.06, .106, .09, -.002], [.1, .114, .1, .002], [.28, .111, .104, .008], [.46, .106, .098, .01], [.64, .106, .09, .006], [.8, .108, .083, .002], [.94, .094, .07, -.002], [1.06, .064, .056, -.004], [1.16, .053, .05, -.004], [1.5, .05, .048, 0]];
const spline = (T, t, c) => { let i = 0; while (i < T.length - 2 && T[i + 1][0] < t) i++; const a = T[max(0, i - 1)], b = T[i], d = T[i + 1], e = T[min(T.length - 1, i + 2)], w = clamp((t - b[0]) / (d[0] - b[0])); const m0 = (d[c] - a[c]) / (d[0] - a[0] || 1) * (d[0] - b[0]), m1 = (e[c] - b[c]) / (e[0] - b[0] || 1) * (d[0] - b[0]), w2 = w * w, w3 = w2 * w; return (2 * w3 - 3 * w2 + 1) * b[c] + (w3 - 2 * w2 + w) * m0 + (-2 * w3 + 3 * w2) * d[c] + (w3 - w2) * m1; };
export function torso(R, b) {
  const g = girth(b), w = 1 + b.wide * .14, y0 = R.hips.y, y1 = R.armL.y, n = 72, lo = -.3, hi = 1.5, A = new Float64Array(n + 1), B = new Float64Array(n + 1), Z = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) { const t = lo + (hi - lo) * i / n, up = ease(1.02, 1.14, t), belly = exp(-((t - .28) ** 2) / .07), chest = exp(-((t - .74) ** 2) / .03); const nape = 1 + b.nape * .6 * ease(.86, 1.1, t), k = mix(g * w, girth(b), up) * nape; A[i] = spline(TRUNK, t, 1) * k * (1 + b.belly * .2 * belly + b.chest * .1 * chest); B[i] = spline(TRUNK, t, 2) * mix(g, girth(b), up) * nape * (1 + b.belly * .24 * belly + b.chest * .14 * chest); Z[i] = spline(TRUNK, t, 3) + R.chest.z - .006 + b.belly * .02 * belly + b.chest * .006 * chest; }
  return { y0, y1, at(y) { const q = clamp(((y - y0) / (y1 - y0) - lo) / (hi - lo)) * n, i = min(n - 1, q | 0), k = q - i; return [A[i] + (A[i + 1] - A[i]) * k, B[i] + (B[i + 1] - B[i]) * k, Z[i] + (Z[i + 1] - Z[i]) * k]; }, A, B, Z, n, lo, hi };
}
// The trunk as a form. grow: how much wider everywhere (a number, or a function of the height), deep: the same from front to back, if it differs; from, to: only between these heights.
export function trunk(f, R, b, { grow = 0, deep = grow, from = null, to = null, body = torso(R, b), o = {} } = {}) {
  const { A, B, Z, n, lo, hi, y0, y1 } = body, step = (y1 - y0) * (hi - lo) / n, base = y0 + (y1 - y0) * lo, end = y0 + (y1 - y0) * hi, bot = from ?? base, top = to ?? end, a = new Float64Array(n + 1), c = new Float64Array(n + 1), s = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) { const y = base + step * i; a[i] = A[i] + (typeof grow === 'function' ? grow(y) : grow); c[i] = B[i] + (typeof deep === 'function' ? deep(y) : deep); } for (let i = 0; i <= n; i++) { const d = (a[min(n, i + 1)] + c[min(n, i + 1)] - a[max(0, i - 1)] - c[max(0, i - 1)]) / 4 / step; s[i] = 1 / sqrt(1 + d * d); }
  const own = (x, y, z) => { const q = clamp((y - base) / step, 0, n), i = min(n - 1, q | 0), k = q - i, w = a[i] + (a[i + 1] - a[i]) * k, d = c[i] + (c[i + 1] - c[i]) * k, e = z - Z[i] - (Z[i + 1] - Z[i]) * k, u = x / w, v = e / d, k0 = sqrt(u * u + v * v), k1 = sqrt(u * u / (w * w) + v * v / (d * d)); const side = k0 < 1e-6 ? -min(w, d) : k0 * (k0 - 1) / k1 * s[i], over = max(bot - y, y - top); return over <= 0 ? (side < 0 ? max(side, over) : side) : side > 0 ? hypot(side, over) : over; };
  return f.own(own, 0, (bot + top) / 2, 0, max(top - bot, .3) / 2 + .1, .06, { cell: .022, k: 0, ...o });
}
// A point along the arm (0 shoulder, 1 elbow, 2 wrist), on its axis.
export const along = (R, s, t) => { const A = R['arm' + s], B = R['fore' + s], C = R['hand' + s], [a, b, k] = t < 1 ? [A, B, t] : [B, C, t - 1]; return [mix(a.x, b.x, k), mix(a.y, b.y, k), mix(a.z, b.z, k)]; };
export const down = (R, s, t) => { const A = R['thigh' + s], B = R['shin' + s], C = R['foot' + s], [a, b, k] = t < 1 ? [A, B, t] : [B, C, t - 1]; return [mix(a.x, b.x, k), mix(a.y, b.y, k), mix(a.z, b.z, k)]; };
export const armR = (b, limb = 1) => t => { const g = girth(b) * limb; return g * (t < 0 ? .05 : t < 1 ? mix(.05, .041, ease(0, 1, t)) : .041 + .003 * sin(PI * clamp((t - 1) * 1.6)) - .008 * ease(1.15, 2, t)); };
export const legR = (b, limb = 1) => t => { const g = girth(b) * limb; return g * (t < 1 ? mix(.073, .053, ease(0, 1.05, t)) : .053 + .002 * sin(PI * clamp((t - 1) * 1.5)) - .012 * ease(1.2, 2, t)); };
export function arms(f, R, b, { grow = 0, limb = 1, from = 0, to = 2, n = 5, yoke = true, o = {} } = {}) {
  const r = armR(b, limb), g = girth(b), wide = t => (typeof grow === 'function' ? grow(t) : grow); for (const [s, q] of [['L', 1], ['R', -1]]) {
    if (yoke) f.cone(q * .024 * g, R.armL.y + .034, R.neck.z, R['arm' + s].x - q * .012, R.armL.y - .002, R.armL.z, .033 * g + wide(0), .046 * g * limb + wide(0), { cell: .019, k: .045 });          // from the neck down to the shoulder
    f.line(Array.from({ length: n + 1 }, (_, i) => { const t = mix(from, to, i / n), p = along(R, s, t); return [...p, r(t) + wide(t)]; }), { cell: .0155, k: .035, join: 0, ...o });
  } return f;
}
export function legs(f, R, b, { grow = 0, limb = 1, from = -.05, to = 2, n = 5, o = {} } = {}) { const r = legR(b, limb); for (const s of ['L', 'R']) f.line(Array.from({ length: n + 1 }, (_, i) => { const t = mix(from, to, i / n), p = down(R, s, t); p[2] -= .006 * sin(PI * clamp(t - 1)); return [...p, r(t) + (typeof grow === 'function' ? grow(t) : grow)]; }), { cell: .0155, k: .03, join: 0, ...o }); return f; }

/* ---- Hands: three fingers and a thumb, a little curled; paws are rounder with short fingers ---- */
const D = s => [s * H, -H, 0], Nn = s => [-s * H, -H, 0];                                                  // along the arm; out of the palm
export function hands(f, R, b, { size = 1, long = 1, thick = 1, grow = 0, spread = 1, thumb = 1, curl = 1 } = {}) {
  const k = 1.06 * size * girth(b) * (1 + b.hands * .16); for (const [n, s] of [['L', 1], ['R', -1]]) {
    const W = R['hand' + n], d = D(s), m = Nn(s), at = (a, c, z) => [W.x + d[0] * a * k + m[0] * c * k, W.y + d[1] * a * k + m[1] * c * k, W.z + z * k];
    f.cone(...at(-.022, 0, 0), ...at(.01, 0, 0), .0315 * k * thick + grow, .029 * k + grow, { cell: .0105, k: .014 }); f.ball(...at(.036, .001, -.001), .036 * k + grow, .021 * k * thick + grow, .0385 * k * spread + grow, { turn: [0, 0, -s * PI / 4], cell: .0095, k: .024 });
    for (let i = -1; i < 2; i++) { const z = i * .0272 * spread - .001, l = (i === 0 ? .057 : i < 0 ? .049 : .053) * long, r = (.0132 - abs(i) * .0004) * thick; f.line([[...at(.05, .001, z * .93), r * k * 1.04 + grow], [...at(.055 + l * .55, .005 * curl, z * 1.03), r * k + grow], [...at(.055 + l * .97, .016 * curl, z * 1.06), r * k * .92 + grow]], { cell: .0068, k: .0065, join: 0 }); }
    if (thumb) f.line([[...at(.012, .004, .02 * spread), .0165 * k * thick + grow], [...at(.03, .01, .048 * spread), .0148 * k * thick + grow], [...at(.054 + .006 * long, .015, .0575 * spread), .0132 * k * thick + grow]], { cell: .0072, k: .014, join: 0 });
  } return f;
}
export function feet(f, R, b, { size = 1, toes = 4, long = 1, wide = 1, grow = 0 } = {}) {
  const k = size * girth(b) * (1 + b.feet * .16); for (const [n, s] of [['L', 1], ['R', -1]]) {
    const A = R['foot' + n], x = A.x, z = A.z, y0 = 0; f.ball(x, .034 * k, z - .012 * k, .037 * k + grow, .036 * k + grow, .042 * k + grow, { cell: .01, k: .022 }); f.ball(x + s * .003, .029 * k, z + .045 * k * long, .043 * k * wide + grow, .031 * k + grow, .056 * k * long + grow, { cell: .01, k: .03 });
    if (toes) for (let i = 0; i < toes; i++) { const t = toes > 1 ? i / (toes - 1) : .5, r = (toes === 3 ? .0205 : mix(.0195, .013, t)) * k, w = mix(-.026, .029, t) * s * k * wide, l = (.093 - (toes === 3 ? .008 * abs(t - .5) * 2 : .017 * t * t)) * k * long; f.ball(x + w + s * .003, r * .95, z + l, r + grow, r * .92 + grow, r * 1.12 + grow, { cell: .0065, k: .009 }); }
    f.box(x, y0 - .05, z + .03, .09, .05, .14, .004, { cut: true, k: .006, cell: .012 });
  } return f;
}
