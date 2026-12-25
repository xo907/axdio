/* Axdio — The planet: small pictures of cloth, leather, wood and metal that repeat without seams, worked out from their
   threads: a height for every spot, and from that the bumps. Red and green: which way the surface tilts; blue: how high
   (low is darker); alpha: how rough. One layer each, in the order of TILES (stuffs.js). */
import { TILES } from '/web/app/planet/people/stuffs.js';
const { sin, cos, abs, floor, max, min, PI, sqrt, exp, hypot } = Math, TAU = PI * 2, fr = x => x - floor(x), sm = (a, b, x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const h2 = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// Smooth chance that repeats after p cells across and w cells up.
function vn(x, y, p, w = p) { const i = floor(x), j = floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), m = (n, q) => ((n % q) + q) % q, H = (q, r) => h2(m(q, p), m(r, w) + p * 17); return (H(i, j) * (1 - a) + H(i + 1, j) * a) * (1 - b) + (H(i, j + 1) * (1 - a) + H(i + 1, j + 1) * a) * b; }
const fbm = (u, v, p, o = 4) => { let s = 0, a = .5, t = 0; for (let i = 0; i < o; i++) { s += a * vn(u * p, v * p, p); t += a; a *= .5; p *= 2; } return s / t; };
function cells(u, v, p) { let a = 9, b = 9, id = 0; const x = u * p, y = v * p, i = floor(x), j = floor(y), m = n => ((n % p) + p) % p; for (let q = -1; q < 2; q++) for (let w = -1; w < 2; w++) { const c = m(i + q), d = m(j + w), px = i + q + .15 + .7 * h2(c, d + 91), py = j + w + .15 + .7 * h2(c + 47, d), l = hypot(px - x, py - y); if (l < a) { b = a; a = l; id = h2(c + 5, d + 9); } else if (l < b) b = l; } return [a, b, id]; }
// One V of plain knitting: two leaning loops side by side. x, y in stitches.
function stitch(x, y) { const u = fr(x) - .5, s = u < 0 ? -1 : 1, a = abs(u) * 2, yy = fr(y + a * .62 + .1), across = 1 - (2 * a - 1) ** 2 * 1.02, along = sin(PI * yy); return [max(0, across) ** .5 * (.45 + .55 * along ** .6), a, yy, s]; }
const HEIGHT = {        // (u, v) in 0..1 → [height 0..1, roughness 0..1 (half: as the stuff says)]
  smooth: (u, v) => [.5 + (fbm(u, v, 6, 3) - .5) * .5 + (vn(u * 90, v * 90, 90) - .5) * .06, .5 + (fbm(u + .3, v, 8, 3) - .5) * .5],
  jersey: (u, v) => { const [h] = stitch(u * 16, v * 20); return [h * .8 + vn(u * 64, v * 64, 64) * .2, .55]; },
  rib: (u, v) => { const x = u * 6, r = sm(-.55, .75, cos(x * TAU)), [h] = stitch(x * 2 + .5, v * 14); return [r * .75 + h * .25 * (.4 + r * .6), .55]; },
  knit: (u, v) => { const n = (vn(u * 9, v * 9, 9) - .5) * .12, [h, a, y] = stitch(u * 6 + n, v * 7 + n); const strand = .5 + .5 * sin((a * 2.2 + y * 1.4) * 14); return [h * .82 + strand * .1 * h + vn(u * 70, v * 70, 70) * .1, .5 + .2 * (1 - h)]; },
  cable: (u, v) => { const x = u * 2, i = floor(x), c = fr(x) - .5; if (abs(c) < .31) { const p = v * 2 + i * .5, w = sin(p * TAU) * .135, up = cos(p * TAU) > 0, a = abs(c - w), b = abs(c + w), A = sqrt(max(0, 1 - (a / .15) ** 2)), B = sqrt(max(0, 1 - (b / .15) ** 2)), over = up ? A : B, r = over > .05 ? over : (up ? B : A) * .72, m = over > .05 === up ? c - w : c + w, ply = .5 + .5 * cos((v * 20 + m * (over > .05 === up ? 9 : -9)) * TAU); return [.18 + r * .66 + ply * .16 * r, .5]; } const [h] = stitch(x * 5, v * 11); return [h * .34, .55]; },
  denim: (u, v) => { const x = u * 34, y = v * 34, t = fr((x + y) / 2), w = sm(0, .28, t) * sm(1, .72, t), th = .5 + .5 * sin(y * TAU), n = vn(u * 60, v * 18, 60, 18); return [w * .7 + th * .12 + n * .18, .45 + .2 * w]; },
  canvas: (u, v) => { const x = u * 22, y = v * 22, o = (floor(x) + floor(y)) % 2, a = sin(PI * fr(x)), b = sin(PI * fr(y)); return [(o ? a * (.55 + .45 * b) : b * (.55 + .45 * a)) * .85 + vn(u * 80, v * 80, 80) * .15, .5]; },
  felt: (u, v) => { let h = 0; for (let k = 0; k < 3; k++) { const a = (fbm(u, v, 4 + k * 3, 3) - .5) * 26; h = max(h, vn(u * (22 + k * 18) + a, v * (30 - k * 7) - a * .7, 22 + k * 18, 30 - k * 7)); } return [h * .5 + fbm(u, v, 14, 3) * .35 + vn(u * 90, v * 90, 90) * .15, .5]; },
  cord: (u, v) => { const x = fr(u * 9), r = sqrt(max(0, 1 - (2 * x - 1) ** 2)); return [r * .85 + vn(u * 90, v * 30, 90, 30) * .15 * r, .5 + .25 * r]; },
  sherpa: (u, v) => { const [a, b] = cells(u + (fbm(u, v, 6, 2) - .5) * .08, v + (fbm(v, u, 6, 2) - .5) * .08, 11), c = cells(u, v, 27)[0]; return [sm(.85, .05, a) * .72 + sm(.7, .1, c) * .28 * sm(0, .3, b - a), .5]; },
  satin: (u, v) => [.5 + .22 * sin((v * 40 + .15 * sin(u * TAU * 3)) * TAU) * .5 + (vn(u * 10, v * 80, 10, 80) - .5) * .35, .5 + (vn(u * 6, v * 60, 6, 60) - .5) * .4],
  ripstop: (u, v) => { const g = max(sm(.44, .5, abs(fr(u * 6) - .5)), sm(.44, .5, abs(fr(v * 6) - .5))), w = .5 + .25 * sin(u * 60 * TAU) * sin(v * 60 * TAU); return [w * .5 + g * .5, .5]; },
  leather: (u, v) => { const [a, b] = cells(u, v, 13), [c, d] = cells(u + .4, v + .2, 29); return [sm(0, .24, b - a) * .72 + sm(0, .25, d - c) * .16 + fbm(u, v, 5, 3) * .12, .42 + .3 * sm(.2, 0, b - a)]; },
  metal: (u, v) => { const s = vn(u * 5, v * 170, 5, 170) * .5 + vn(u * 11, v * 96, 11, 96) * .5; return [.5 + (s - .5) * .45, .42 + .3 * fbm(u, v, 5, 4)]; },
  wood: (u, v) => { const w = fbm(u, v, 3, 3) * .34, r = fr((u + w * .5) * 7 + .5 * sin(v * TAU) * .3), g = sm(0, .7, r) * sm(1, .8, r), p = sm(.72, .9, vn(u * 90, v * 7, 90, 7)); return [.35 + g * .5 - p * .3 + vn(u * 40, v * 12, 40, 12) * .15, .5]; },
  straw: (u, v) => { const x = u * 8, y = v * 8, o = (floor(x) + floor(y)) % 2, a = fr(x), b = fr(y), n = o ? sin(PI * a) * (.6 + .4 * sin(PI * b)) + .14 * sin(b * 3 * TAU) : sin(PI * b) * (.6 + .4 * sin(PI * a)) + .14 * sin(a * 3 * TAU); return [n * .8, .45]; },
  feather: (u, v) => { const y = v * 5, o = floor(y) % 2 * .5, x = fr(u * 5 + o) - .5, z = fr(y), edge = sm(.5, .38, hypot(x, z * .55)), barb = .5 + .5 * sin((z * 9 - abs(x) * 12) * TAU); return [edge * (.5 + .3 * (1 - z)) + barb * .15 + sm(.03, 0, abs(x)) * .12, .5]; },
};
/* Hairs from above, for fur: every point says how high the hair there is (0..1, pointed), which one it is, and which way its tuft leans. n: hairs along one side. */
export function strands(px = 256, n = 52, tufts = 8) {
  const d = new Uint8Array(px * px * 4), h = (i, j, s) => { let v = Math.imul(i + 131 * s, 374761393) + Math.imul(j + 57 * s, 668265263) | 0; v = Math.imul(v ^ v >>> 13, 1274126177); return ((v ^ v >>> 16) >>> 0) / 4294967296; }, w = (a, m) => (a % m + m) % m;
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    let best = 0, id = 0; const u = x / px * n, v = y / px * n, i = Math.floor(u), j = Math.floor(v); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const p = w(i + a, n), q = w(j + b, n), l = Math.hypot(i + a + .15 + .7 * h(p, q, 1) - u, j + b + .15 + .7 * h(p, q, 2) - v) / .86, k = l < 1 ? (.42 + .58 * h(p, q, 3) ** .6) * (1 - l ** 1.7) * 1.12 : 0; if (k > best) { best = k; id = h(p, q, 4); } }
    let near = 9, tx = 0, ty = 0; const e = x / px * tufts, f = y / px * tufts, k = Math.floor(e), m = Math.floor(f); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const p = w(k + a, tufts), q = w(m + b, tufts), X = k + a + .2 + .6 * h(p, q, 5) - e, Y = m + b + .2 + .6 * h(p, q, 6) - f, l = X * X + Y * Y; if (l < near) { near = l; tx = X; ty = Y; } }
    const o = (y * px + x) * 4; d[o] = Math.min(255, best * 255); d[o + 1] = id * 255; d[o + 2] = 128 - tx * 127; d[o + 3] = 128 - ty * 127;
  } return { data: d, px };
}
export function tiles(px = 256) {
  const n = TILES.length, out = new Uint8Array(px * px * 4 * n), H = new Float32Array(px * px), Q = new Float32Array(px * px);
  for (let l = 0; l < n; l++) { const fn = HEIGHT[TILES[l]], base = l * px * px * 4; for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const r = fn((x + .5) / px, (y + .5) / px); H[y * px + x] = r[0]; Q[y * px + x] = r[1]; }
    const k = px / 256 * 3.2; for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = y * px + x, a = H[y * px + (x + 1) % px] - H[y * px + (x + px - 1) % px], b = H[(y + 1) % px * px + x] - H[(y + px - 1) % px * px + x], nx = -a * k, ny = -b * k, s = 1 / sqrt(nx * nx + ny * ny + 1), o = base + i * 4; out[o] = 127.5 + 127 * nx * s; out[o + 1] = 127.5 + 127 * ny * s; out[o + 2] = max(0, min(255, H[i] * 255)); out[o + 3] = max(0, min(255, Q[i] * 255)); } }
  return { data: out, px, n };
}
