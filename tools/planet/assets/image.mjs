/* Pictures as planes of floats, n x n, that go on at the opposite edge: whatever is done here keeps a tile seamless.
   A surface: { n, r, g, b (linear colour), h (height 0-1), x, y (slope: normal.xy / normal.z, +y up), q (roughness), a (light that gets in, 0-1) }.
   sharp is taken from the folder one stands in (npm i sharp). */
import path from 'node:path'; import { createRequire } from 'node:module';
export const need = createRequire(path.join(process.cwd(), 'x.js')); const sharp = need('sharp'); sharp.concurrency(1); sharp.cache(false); export { sharp };
const { floor, sqrt, exp, min, max, abs, PI, sin, cos, cbrt } = Math, F = n => new Float32Array(n);
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const toLin = v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), toRgb = v => (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
const LIN = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255));
export const hex = s => [1, 3, 5].map(i => toLin(parseInt(s.slice(i, i + 2), 16) / 255));
export const mean = p => { let s = 0; for (const v of p) s += v; return s / p.length; };
export const map = (p, f) => { const o = F(p.length); for (let i = 0; i < o.length; i++) o[i] = f(p[i], i); return o; };

/* ---- Size, blur ---- */
const sinc = x => (abs(x) < 1e-6 ? 1 : sin(PI * x) / (PI * x)), lanc = (x, a) => (abs(x) < a ? sinc(x) * sinc(x / a) : 0);
function line(from, to, lobes) {                          // which source samples make up each new one, and how much
  const s = from / to, k = max(s, 1), r = lobes * k, idx = [], wt = [];
  for (let i = 0; i < to; i++) { const c = (i + .5) * s - .5, a = Math.ceil(c - r), b = floor(c + r), I = [], W = []; let sum = 0; for (let j = a; j <= b; j++) { const w = lanc((j - c) / k, lobes); if (w) { I.push(((j % from) + from) % from); W.push(w); sum += w; } } idx.push(Int32Array.from(I)); wt.push(Float32Array.from(W, w => w / sum)); }
  return [idx, wt];
}
export function resize(p, w, h, W, H = W, lobes = 2) {
  if (w === W && h === H) return p; const t = F(W * h), o = F(W * H); let [I, K] = line(w, W, lobes);
  for (let x = 0; x < W; x++) { const a = I[x], k = K[x], m = a.length; for (let y = 0; y < h; y++) { let s = 0; const r = y * w; for (let j = 0; j < m; j++) s += p[r + a[j]] * k[j]; t[y * W + x] = s; } }
  [I, K] = line(h, H, lobes); for (let y = 0; y < H; y++) { const a = I[y], k = K[y], m = a.length, r = y * W; for (let j = 0; j < m; j++) { const q = a[j] * W, f = k[j]; for (let x = 0; x < W; x++) o[r + x] += t[q + x] * f; } }
  return o;
}
export const half = (p, n) => { const m = n >> 1, o = F(m * m); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const i = 2 * y * n + 2 * x; o[y * m + x] = (p[i] + p[i + 1] + p[i + n] + p[i + n + 1]) / 4; } return o; };
function bell(p, n, s) { const r = Math.ceil(s * 3), k = Float32Array.from({ length: 2 * r + 1 }, (_, i) => exp(-((i - r) ** 2) / (2 * s * s))), sum = k.reduce((a, b) => a + b), t = F(n * n), o = F(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (let j = -r; j <= r; j++) v += p[y * n + (((x + j) % n) + n) % n] * k[j + r]; t[y * n + x] = v / sum; } for (let y = 0; y < n; y++) for (let j = -r; j <= r; j++) { const q = (((y + j) % n + n) % n) * n, w = k[j + r] / sum; for (let x = 0; x < n; x++) o[y * n + x] += t[q + x] * w; } return o; }
export function blur(p, n, sigma) {                       // three box blurs: as good as a bell curve, and quick at any width
  if (sigma < .3) return p; if (sigma < 2.5) return bell(p, n, sigma); if (sigma > n / 12 && n > 128) { const m = n >> 1; return resize(blur(half(p, n), m, sigma / 2), m, m, n, n, 1); }
  let a = Float64Array.from(p), b = new Float64Array(n * n); const ideal = sqrt(12 * sigma * sigma / 3 + 1); let lo = floor(ideal); if (!(lo & 1)) lo--; const many = Math.round((12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9) / (-4 * lo - 4));
  for (let k = 0; k < 3; k++) { const r = ((k < many ? lo : lo + 2) - 1) >> 1, f = 1 / (2 * r + 1);
    for (let y = 0; y < n; y++) { const q = y * n; let s = 0; for (let j = -r; j <= r; j++) s += a[q + ((j % n) + n) % n]; for (let x = 0; x < n; x++) { b[q + x] = s * f; s += a[q + (x + r + 1) % n] - a[q + ((x - r) % n + n) % n]; } }
    const col = new Float64Array(n); for (let j = -r; j <= r; j++) { const q = ((j % n + n) % n) * n; for (let x = 0; x < n; x++) col[x] += b[q + x]; }
    for (let y = 0; y < n; y++) { const q = y * n, i = ((y + r + 1) % n) * n, o = (((y - r) % n + n) % n) * n; for (let x = 0; x < n; x++) { a[q + x] = col[x] * f; col[x] += b[i + x] - b[o + x]; } } }
  return Float32Array.from(a);
}
/* ---- Chance: a number for a grid point, soft noise and cells, all repeating after `f` steps ---- */
const rnd = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export const dice = seed => { let i = 0; return () => rnd(++i, seed, 77); };
export function noise(n, f, seed = 1, oct = 4, gain = .5, fy = f) {            // about 0-1, mean a half
  const o = F(n * n); let amp = 1, sum = 0;
  for (let k = 0; k < oct; k++, f *= 2, fy *= 2, amp *= gain) { sum += amp; for (let y = 0; y < n; y++) { const v = y / n * fy, j = floor(v), t = v - j, ty = t * t * t * (t * (t * 6 - 15) + 10), y0 = j % fy, y1 = (j + 1) % fy;
    for (let x = 0; x < n; x++) { const u = x / n * f, i = floor(u), s = u - i, tx = s * s * s * (s * (s * 6 - 15) + 10), x0 = i % f, x1 = (i + 1) % f, g = (a, b, dx, dy) => { const w = rnd(a, b, seed + k * 31) * 2 * PI; return cos(w) * dx + sin(w) * dy; };
      o[y * n + x] += amp * mix(mix(g(x0, y0, s, t), g(x1, y0, s - 1, t), tx), mix(g(x0, y1, s, t - 1), g(x1, y1, s - 1, t - 1), tx), ty); } } }
  for (let i = 0; i < o.length; i++) o[i] = .5 + o[i] / sum * .9; return o;
}
// Fine grain without any direction (sand, snow, orange skin): mean a half, spread about `amp`; s: size of a grain in pixels.
export function grain(n, s = 1, seed = 1, amp = .25) { const o = F(n * n); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) o[i] = rnd(x, y, seed) - .5; const b = blur(o, n, s); let v = 0; for (const x of b) v += x * x; v = amp / sqrt(v / b.length); return map(b, x => .5 + x * v); }
export function cells(n, f, seed = 1, wild = 1, warp) {   // -> [way to the nearest point, way to the edge between two cells, a number per cell]; in cells. warp: [x, y], planes that bend them (parts of the tile)
  const near = F(n * n), edge = F(n * n), id = F(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const w = y * n + x, u = (x / n + (warp ? warp[0][w] : 0)) * f, v = (y / n + (warp ? warp[1][w] : 0)) * f, i = floor(u), j = floor(v); let d1 = 9, px = 0, py = 0, who = 0; const P = [];
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const cx = ((i + a) % f + f) % f, cy = ((j + b) % f + f) % f, dx = i + a + .5 + (rnd(cx, cy, seed) - .5) * wild - u, dy = j + b + .5 + (rnd(cx, cy, seed + 9) - .5) * wild - v, d = dx * dx + dy * dy; P.push(dx, dy); if (d < d1) { d1 = d; px = dx; py = dy; who = rnd(cx, cy, seed + 5); } }
    let e = 9; for (let k = 0; k < P.length; k += 2) { const ex = P[k] - px, ey = P[k + 1] - py, l = sqrt(ex * ex + ey * ey); if (l > 1e-5) e = min(e, ((P[k] + px) * ex + (P[k + 1] + py) * ey) / 2 / l); }
    const q = y * n + x; near[q] = sqrt(d1); edge[q] = e; id[q] = who; }
  return [near, edge, id];
}

/* ---- Colour: OKLab, where equal steps look equal ---- */
export const toLab = (r, g, b) => { const l = cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
export const fromLab = (L, A, B) => { const l = (L + .3963377774 * A + .2158037573 * B) ** 3, m = (L - .1055613458 * A - .0638541728 * B) ** 3, s = (L - .0894841775 * A - 1.291485548 * B) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.7076147010 * s]; };
export const avg = S => [mean(S.r), mean(S.g), mean(S.b)];
// Takes out wide patches of light and dark (kl) and of colour (kc) broader than `sigma` (a part of the tile), so the repeat doesn't show.
export function even(S, sigma = .08, kl = .85, kc = .7) {
  const { n, r, g, b } = S, N = n * n, L = F(N), A = F(N), B = F(N); for (let i = 0; i < N; i++) { const c = toLab(r[i], g[i], b[i]); L[i] = c[0]; A[i] = c[1]; B[i] = c[2]; }
  const s = sigma * n, l = blur(L, n, s), a = blur(A, n, s), q = blur(B, n, s), ml = mean(L), ma = mean(A), mb = mean(B);
  for (let i = 0; i < N; i++) { const f = mix(1, ml / l[i], kl), c = fromLab(L[i] * f, A[i] * mix(1, f, .5) + (ma - a[i]) * kc, B[i] * mix(1, f, .5) + (mb - q[i]) * kc); r[i] = max(c[0], 0); g[i] = max(c[1], 0); b[i] = max(c[2], 0); }
  return S;
}
// Brings the mean to a colour (linear), with more or less contrast of light (con) and of colour (sat); lift: darks under this part of the mean are halved (shadows that were in the scan).
export function tone(S, to, { con = 1, sat = 1, lift = 0 } = {}) {
  const { r, g, b } = S, N = r.length, L = F(N), A = F(N), B = F(N); for (let i = 0; i < N; i++) { const c = toLab(r[i], g[i], b[i]); L[i] = c[0]; A[i] = c[1]; B[i] = c[2]; }
  const ml = mean(L), ma = mean(A), mb = mean(B), T = toLab(...to), f = T[0] / ml;
  for (let i = 0; i < N; i++) { let l = ml + (L[i] - ml) * con; if (l < ml * lift) l = (l + ml * lift) / 2; const c = fromLab(max(l, 0) * f, T[1] + (A[i] - ma) * sat, T[2] + (B[i] - mb) * sat); r[i] = max(c[0], 0); g[i] = max(c[1], 0); b[i] = max(c[2], 0); }
  for (let t = 0; t < 3; t++) { const m = avg(S); [r, g, b].forEach((p, k) => { const q = to[k] / max(m[k], 1e-6); for (let i = 0; i < N; i++) p[i] = min(p[i] * q, .97); }); } return S;
}
/* ---- Shape ---- */
export const zero = n => ({ n, r: F(n * n).fill(.5), g: F(n * n).fill(.5), b: F(n * n).fill(.5), h: F(n * n).fill(.5), x: F(n * n), y: F(n * n), q: F(n * n).fill(.7), a: F(n * n).fill(1) });
// Slopes of a height map: k is how high 1 is, as a part of the tile's width.
export function slopes(h, n, k) { const x = F(n * n), y = F(n * n), f = k * n / 2; for (let j = 0; j < n; j++) { const u = ((j + n - 1) % n) * n, d = ((j + 1) % n) * n, q = j * n; for (let i = 0; i < n; i++) { const l = (i + n - 1) % n, r = (i + 1) % n; x[q + i] = (h[q + l] - h[q + r]) * f; y[q + i] = (h[d + i] - h[u + i]) * f; } } return [x, y]; }
// The light that gets into hollows: how far a point lies under its surroundings, at several widths. k as in slopes.
export function hollow(h, n, k, strong = 1) { const o = F(n * n).fill(1); for (const s of [2, 5, 12, 30]) { const w = s * n / 1024, b = blur(h, n, w), f = k * n / w * .55 * strong; for (let i = 0; i < o.length; i++) { const d = (b[i] - h[i]) * f; if (d > 0) o[i] *= 1 / (1 + d); } } return o; }
export function stretch(h, lo = .01, hi = .99) { const s = Float32Array.from(h).sort(), a = s[floor(lo * (s.length - 1))], b = s[floor(hi * (s.length - 1))]; return map(h, v => clamp((v - a) / (b - a || 1))); }
// Two surfaces: the second where the mask is, the higher one winning at the border (soft: how wide it blends).
export function over(A, B, mask, soft = .15, fight = .5) {
  const o = zero(A.n); for (let i = 0; i < mask.length; i++) { const m = mask[i], t = m <= 0 ? 0 : m >= 1 ? 1 : clamp((m - .5 + (B.h[i] - A.h[i]) * fight) / soft + .5); for (const k of 'rgbhxyqa') o[k][i] = mix(A[k][i], B[k][i], t); } return o;
}
// Turn by quarter turns and shift (parts of the tile). Slopes turn along.
export function turn(S, q = 0, sx = 0, sy = 0) { const n = S.n, o = zero(n), dx = Math.round(sx * n), dy = Math.round(sy * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let u = (x + dx + n) % n, v = (y + dy + n) % n; for (let k = 0; k < q; k++) [u, v] = [v, n - 1 - u]; const i = y * n + x, j = v * n + u; for (const k of 'rgbhqa') o[k][i] = S[k][j]; let a = S.x[j], b = S.y[j]; for (let k = 0; k < q; k++) [a, b] = [b, -a]; o.x[i] = a; o.y[i] = b; } return o; }

/* ---- Files ---- */
async function planes(file, n, count, lin) {
  const m = await sharp(file).metadata(), deep = m.depth === 'ushort', im = sharp(file, { limitInputPixels: false }), { data, info } = await (deep ? im.toColourspace('rgb16').raw({ depth: 'ushort' }) : im.raw()).toBuffer({ resolveWithObject: true });
  const c = info.channels, w = info.width, h = info.height, src = deep ? new Uint16Array(data.buffer, data.byteOffset, data.length / 2) : data, out = [];
  const wide = Math.max(Math.round(w / h), 1), row = n / wide;       // a scan twice as wide as high comes twice, one above the other
  for (let k = 0; k < count; k++) { const p = F(w * h), at = min(k, c - 1); if (lin) for (let i = 0; i < p.length; i++) p[i] = LIN[src[i * c + at]]; else { const f = 1 / (deep ? 65535 : 255); for (let i = 0; i < p.length; i++) p[i] = src[i * c + at] * f; } const q = resize(p, w, h, n, row), o = wide > 1 ? F(n * n) : q; if (wide > 1) for (let i = 0; i < wide; i++) o.set(q, i * n * row); out.push(o); }
  return out;
}
export const plane = async (file, n) => (await planes(file, n, 1))[0];
// How much rougher a surface gets when bumps too small to see are left out: len = length of the mean normal.
export const rougher = (q, len) => { if (len > .9999) return q; const k = (3 * len - len ** 3) / (1 - len * len); return min(1, (q ** 4 + 1.3 / k) ** .25); };
export async function surface(files, n) {                 // from the maps of a scan
  const S = zero(n); if (files.c) [S.r, S.g, S.b] = (await planes(files.c, n, 3, true)).map(p => map(p, v => max(v, 0)));
  if (files.h) S.h = await plane(files.h, n); if (files.r) S.q = map(await plane(files.r, n), v => clamp(v, .03, 1)); if (files.a) S.a = map(await plane(files.a, n), v => clamp(v));
  if (files.n) { const [x, y, z] = await planes(files.n, n, 3); for (let i = 0; i < n * n; i++) { let a = x[i] * 2 - 1, b = y[i] * 2 - 1, c = max(z[i] * 2 - 1, .06); const l = sqrt(a * a + b * b + c * c); S.q[i] = rougher(S.q[i], min(1, l + .012)); S.x[i] = clamp(a / c, -6, 6); S.y[i] = clamp(b / c, -6, 6); } }
  else if (files.h) [S.x, S.y] = slopes(S.h, n, .04);
  if (!files.a) S.a = hollow(S.h, n, .03); return S;
}
/* ---- Down to bytes, with all the smaller sizes: [{ n, c: RGBA bytes, d: RGBA bytes }, ...] ----
   Four unrelated kinds of noise don't fit in one squeezed block of 4 x 4 pixels. So the bumps lose their very finest grain (soft, in pixels;
   the roughness takes it over), and roughness and hollows are kept half as fine: nobody sees it, and the file is half as big. */
export function levels(S, soft = .6) {
  const N = S.n * S.n, U = F(N), V = F(N), W = F(N); for (let i = 0; i < N; i++) { const l = 1 / sqrt(1 + S.x[i] ** 2 + S.y[i] ** 2); U[i] = S.x[i] * l; V[i] = S.y[i] * l; W[i] = l; }
  let L = { n: S.n, r: S.r, g: S.g, b: S.b, h: S.h, u: U, v: V, w: W, q: map(S.q, v => v ** 4), a: S.a }; const out = [], byte = v => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + .5) | 0);
  for (;;) {
    const n = L.n, f = n >= 64 ? 1 : 0, c = Buffer.alloc(n * n * 4), d = Buffer.alloc(n * n * 4), sq = blur(L.q, n, f * soft * 4), sa = blur(L.a, n, f * soft * 3), su = blur(L.u, n, f * soft), sv = blur(L.v, n, f * soft), sw = blur(L.w, n, f * soft);
    for (let i = 0, o = 0; i < n * n; i++, o += 4) { c[o] = byte(toRgb(L.r[i])); c[o + 1] = byte(toRgb(L.g[i])); c[o + 2] = byte(toRgb(L.b[i])); c[o + 3] = byte(L.h[i]); const u = su[i], v = sv[i], w = sw[i], l = sqrt(u * u + v * v + w * w) || 1; d[o] = byte(u / l * .5 + .5); d[o + 1] = byte(v / l * .5 + .5); d[o + 2] = byte(rougher(sq[i] ** .25, min(l, 1))); d[o + 3] = byte(sa[i]); }
    out.push({ n, c, d });
    if (n === 1) return out; const M = { n: n >> 1 }; for (const k of 'rgbhuvwqa') M[k] = n > 8 ? resize(L[k], n, n, n >> 1) : half(L[k], n); for (const k of 'rgbhwqa') M[k] = map(M[k], v => max(v, 0)); L = M;       // a sharp filter: weaves would shimmer with a plain one
  }
}
// As a file with the lowest row first: that's how WebGL counts (v = 0 is the bottom), so a bump's +y points along +v.
const upend = (b, w) => { const o = Buffer.alloc(b.length); for (let y = 0, h = b.length / w; y < h; y++) b.copy(o, (h - 1 - y) * w, y * w, (y + 1) * w); return o; };
export const png = (raw, n, file, ch = 4) => sharp(upend(raw, n * ch), { raw: { width: n, height: n, channels: ch } }).png({ compressionLevel: 3 }).toFile(file);
