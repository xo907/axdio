/* Axdio — The planet: a block of noise that repeats without seams, for clouds and for variety on the ground. 64 x 64 x 64, four kinds:
   r: billows (soft noise with round lumps cut in), g: lumps of three sizes, b: soft noise, finer, a: soft noise, coarse. */
const N = 64, out = new Uint8Array(N * N * N * 4), hash = (x, y, z, s) => { let h = x * 73856093 ^ y * 19349663 ^ z * 83492791 ^ s * 40503001; h = Math.imul(h ^ h >>> 16, 0x7feb352d); h = Math.imul(h ^ h >>> 15, 0x846ca68b); return (h ^ h >>> 16) >>> 0; };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (a, b, t) => a + (b - a) * t;
function soft(per, seed) {                                 // Perlin's noise with per cells along each side
  const g = new Float32Array(per ** 3 * 3); for (let i = 0; i < per ** 3; i++) { const h = hash(i, 7, 3, seed), z = (h & 0xffff) / 32768 - 1, a = (h >>> 16) / 65536 * Math.PI * 2, r = Math.sqrt(1 - z * z); g[i * 3] = r * Math.cos(a); g[i * 3 + 1] = r * Math.sin(a); g[i * 3 + 2] = z; }
  const d = (x, y, z, u, v, w) => { const i = (((z + per) % per) * per + (y + per) % per) * per + (x + per) % per; return g[i * 3] * u + g[i * 3 + 1] * v + g[i * 3 + 2] * w; };
  return (x, y, z) => { x *= per; y *= per; z *= per; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = fade(u), b = fade(v), c = fade(w); return lerp(lerp(lerp(d(i, j, k, u, v, w), d(i + 1, j, k, u - 1, v, w), a), lerp(d(i, j + 1, k, u, v - 1, w), d(i + 1, j + 1, k, u - 1, v - 1, w), a), b), lerp(lerp(d(i, j, k + 1, u, v, w - 1), d(i + 1, j, k + 1, u - 1, v, w - 1), a), lerp(d(i, j + 1, k + 1, u, v - 1, w - 1), d(i + 1, j + 1, k + 1, u - 1, v - 1, w - 1), a), b), c); };
}
function lumps(per, seed) {                                // 1 at scattered points, falling off to 0 half way to the next (Worley's noise turned round)
  const p = new Float32Array(per ** 3 * 3); for (let i = 0; i < per ** 3; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = hash(i, c, 11, seed) / 4294967296;
  return (x, y, z) => { x *= per; y *= per; z *= per; const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let m = 9; for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const q = (((k + c + per) % per) * per + (j + b + per) % per) * per + (i + a + per) % per, u = i + a + p[q * 3] - x, v = j + b + p[q * 3 + 1] - y, w = k + c + p[q * 3 + 2] - z, e = u * u + v * v + w * w; if (e < m) m = e; } return Math.max(0, 1 - Math.sqrt(m)); };
}
const s4 = soft(4, 1), s8 = soft(8, 2), s16 = soft(16, 3), s3 = soft(3, 4), s6 = soft(6, 5), s12 = soft(12, 6), l4 = lumps(4, 7), l8 = lumps(8, 8), l16 = lumps(16, 9);
const n = N * N * N, f = new Float32Array(n * 4);
for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
  const u = (x + .5) / N, v = (y + .5) / N, w = (z + .5) / N, a = s4(u, v, w), b = s8(u, v, w), c = s16(u, v, w), q = l4(u, v, w), r = l8(u, v, w), t = l16(u, v, w);
  f[o] = a + b * .5 + c * .25 + (q * .625 + r * .25 + t * .125) * .9; f[o + 1] = q * .5 + r * .32 + t * .18; f[o + 2] = b + c * .6 + s4(u + .3, v, w) * .5; f[o + 3] = s3(u, v, w) + s6(u, v, w) * .5 + s12(u, v, w) * .25;
}
// Every kind spread evenly from 0 to 1, so "more than .7" is always three tenths of the whole.
for (let c = 0; c < 4; c++) { let lo = 1e9, hi = -1e9; for (let i = c; i < n * 4; i += 4) { lo = Math.min(lo, f[i]); hi = Math.max(hi, f[i]); } const bins = new Uint32Array(4096), k = 4095 / (hi - lo); for (let i = c; i < n * 4; i += 4) bins[(f[i] - lo) * k | 0]++; for (let i = 1; i < 4096; i++) bins[i] += bins[i - 1]; for (let i = c; i < n * 4; i += 4) { const p = (f[i] - lo) * k, j = p | 0, a = j ? bins[j - 1] : 0; out[i] = Math.round((a + (bins[j] - a) * (p - j)) / n * 255); } }
// Little waves for water: which way they rise (r, g, b) and how high they are (a).
const wave = new Uint8Array(n * 4), at = (x, y, z) => f[(((z & 63) * N + (y & 63)) * N + (x & 63)) * 4 + 2]; let top = 0; for (let i = 2; i < n * 4; i += 4) top = Math.max(top, Math.abs(f[i]));
for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) { const g = [at(x + 1, y, z) - at(x - 1, y, z), at(x, y + 1, z) - at(x, y - 1, z), at(x, y, z + 1) - at(x, y, z - 1)]; for (let c = 0; c < 3; c++) wave[o + c] = Math.max(0, Math.min(255, Math.round(127.5 + g[c] / top * 230))); wave[o + 3] = Math.round((at(x, y, z) / top * .5 + .5) * 255); }
self.postMessage({ noise: out, wave }, [out.buffer, wave.buffer]);
