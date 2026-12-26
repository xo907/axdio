/* Pictures to judge surfaces by, without a browser: each layer lit by a low sun, once from above as 3x3 tiles and once at a flat
   angle from 1.6 m, where a repeat shows first. sheet(file, [{ key, size, lv }], cols) with lv from image.mjs levels(). */
import { sharp, toLin, toRgb, clamp } from './image.mjs';
const { max, sqrt, floor, log2, PI } = Math, LIN = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255));
/* the planet's curve (core/tone.js), sun and sky as in the studio at noon */
const curve = x => { const a = 1.04, m = .18, l0 = .82 * .36 / a, S0 = m + l0, S1 = m + a * l0, t = clamp(x / m), w0 = 1 - t * t * (3 - 2 * t), w2 = x >= S0 ? 1 : 0; return m * (max(x, 0) / m) ** 1.22 * w0 + (m + a * (x - m)) * (1 - w0 - w2) + (1 - (1 - S1) * Math.exp(-a / (1 - S1) * (x - S0))) * w2; };
const film = (c, e = .62) => { const v = c.map(x => x * e), p = max(...v, 1e-5), q = curve(p); return v.map(x => clamp(toRgb(curve(x) * .65 + x / p * q * .35)) * 255); };
const SUN = (v => { const l = sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2); return v.map(x => x / l); })([-.55, .45, .62]);     // x right, y up (or ahead), z out of the surface
function shade(L, u, v, o, w) {                           // adds a sample of a level at u, v (tiles) with weight w: colour, normal, roughness, light
  const n = L.n, x = (u - floor(u)) * n - .5, y = (v - floor(v)) * n - .5, x0 = floor(x), y0 = floor(y), fx = x - x0, fy = y - y0, a = (x0 + n) % n, b = (x0 + 1) % n, c = ((y0 + n) % n) * n, d = ((y0 + 1) % n) * n;
  for (const [i, k] of [[c + a, (1 - fx) * (1 - fy)], [c + b, fx * (1 - fy)], [d + a, (1 - fx) * fy], [d + b, fx * fy]]) { const p = i * 4, q = k * w; o[0] += LIN[L.c[p]] * q; o[1] += LIN[L.c[p + 1]] * q; o[2] += LIN[L.c[p + 2]] * q; o[3] += (L.d[p] / 127.5 - 1) * q; o[4] += (L.d[p + 1] / 127.5 - 1) * q; o[5] += L.d[p + 2] / 255 * q; o[6] += L.d[p + 3] / 255 * q; }
}
function light(o, eye) {                                  // eye: from the surface, same axes as SUN
  const nx = o[3], ny = o[4], nz = sqrt(max(1 - nx * nx - ny * ny, .02)), nl = max(nx * SUN[0] + ny * SUN[1] + nz * SUN[2], 0), hx = SUN[0] + eye[0], hy = SUN[1] + eye[1], hz = SUN[2] + eye[2], hl = sqrt(hx * hx + hy * hy + hz * hz), nh = max((nx * hx + ny * hy + nz * hz) / hl, 0), a2 = max(o[5], .05) ** 4, D = a2 / (PI * (nh * nh * (a2 - 1) + 1) ** 2), nv = max(nx * eye[0] + ny * eye[1] + nz * eye[2], .05), k = sqrt(a2) / 2, sp = .04 * D / (4 * (nl * (1 - k) + k) * (nv * (1 - k) + k)) * nl, sky = o[6] * (.5 + .5 * nz);
  return [o[0] * (1.66 * nl + .42 * sky) + 5.2 * sp + .006, o[1] * (1.49 * nl + .5 * sky) + 4.7 * sp + .007, o[2] * (1.21 * nl + .66 * sky) + 3.8 * sp + .009];
}
const pick = (lv, l) => lv[clamp(Math.round(l), 0, lv.length - 1)];
export function above(lv, S, tiles = 3) { const b = Buffer.alloc(S * S * 3), L = pick(lv, log2(lv[0].n * tiles / S)); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = [0, 0, 0, 0, 0, 0, 0]; shade(L, (x + .5) / S * tiles, (y + .5) / S * tiles, o, 1); const c = film(light(o, [0, 0, 1])); for (let k = 0; k < 3; k++) b[(y * S + x) * 3 + k] = c[k]; } return b; }
// A piece of one tile, one pixel to one.
export const close = (lv, S) => above(lv, S, S / lv[0].n);
export function flat(lv, W, H, size, { up = 1.6, dip = .33, fov = 50 } = {}) {
  const b = Buffer.alloc(W * H * 3), t = Math.tan(fov * PI / 360), cs = Math.cos(dip), sn = Math.sin(dip);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const sx = (2 * (x + .5) / W - 1) * t * W / H, sy = (1 - 2 * (y + .5) / H) * t, dz = -sn + sy * cs, dy = cs + sy * sn, i = (y * W + x) * 3; if (dz > -.012) { b[i] = 168; b[i + 1] = 196; b[i + 2] = 220; continue; }
    const s = up / -dz, X = sx * s, Y = dy * s, dist = sqrt(X * X + Y * Y + up * up), px = 2 * t / H, across = dist * px, along = across * dist / up, l = max(log2(max(across, along / 16) / size * lv[0].n), 0), N = clamp(Math.ceil(along / max(across, 1e-6)), 1, 16), o = [0, 0, 0, 0, 0, 0, 0], L = pick(lv, l);
    for (let k = 0; k < N; k++) { const q = ((k + .5) / N - .5) * along; shade(L, (X + X / Y * q) / size, -(Y + q) / size, o, 1 / N); }
    const c = light(o, [-X / dist, -Y / dist, up / dist]), f = 1 - Math.exp(-dist / 160), e = film([c[0] * (1 - f) + .5 * f, c[1] * (1 - f) + .66 * f, c[2] * (1 - f) + .88 * f]); for (let k = 0; k < 3; k++) b[i + k] = e[k]; }
  return b;
}
export async function sheet(file, layers, { cols = 4, S = 300, only = 'both' } = {}) {
  const W = only === 'both' ? S + Math.round(S * 1.5) + 6 : only === 'flat' ? Math.round(S * 1.6) : S, comp = []; let i = 0;
  for (const { key, size, lv, note = '' } of layers) { const x = (i % cols) * (W + 8), y = floor(i / cols) * (S + 26); i++; const F = Math.round(S * (only === 'flat' ? 1.6 : 1.5));
    if (only !== 'flat') comp.push({ input: only === 'close' ? close(lv, S) : above(lv, S), raw: { width: S, height: S, channels: 3 }, left: x, top: y }); if (only === 'both' || only === 'flat') comp.push({ input: flat(lv, F, S, size, size < 1 ? { up: size * 1.1, dip: .75, fov: 60 } : {}), raw: { width: F, height: S, channels: 3 }, left: x + (only === 'flat' ? 0 : S + 6), top: y });
    comp.push({ input: Buffer.from(`<svg width="${W}" height="26"><rect width="${W}" height="26" fill="#1c1c1e"/><text x="4" y="18" font-size="15" font-family="sans-serif" fill="#fff">${key}  ${size} m  ${note}</text></svg>`), left: x, top: y + S }); }
  await sharp({ create: { width: cols * (W + 8) - 8, height: Math.ceil(layers.length / cols) * (S + 26), channels: 3, background: '#1c1c1e' } }).composite(comp).jpeg({ quality: 90 }).toFile(file);
}
