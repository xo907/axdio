/* Noise in three dimensions, so the ball has no seams. All of it gives about -1 to 1. */
import { rng } from '/web/app/planet/core/math.js';
const P = new Uint8Array(512), G = new Float64Array(768), { floor, sqrt, abs, cos, sin, PI } = Math;
{ const r = rng(907), a = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) P[i] = a[i & 255]; for (let i = 0; i < 256; i++) { const z = 1 - 2 * (i + .5) / 256, o = i * 2.399963, s = sqrt(1 - z * z); G[i * 3] = s * cos(o); G[i * 3 + 1] = s * sin(o); G[i * 3 + 2] = z; } }
export function noise(x, y, z) {
  const X = floor(x), Y = floor(y), Z = floor(z), i = X & 255, j = Y & 255, k = Z & 255; x -= X; y -= Y; z -= Z;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10), A = P[i] + j, B = P[i + 1] + j, AA = P[A] + k, AB = P[A + 1] + k, BA = P[B] + k, BB = P[B + 1] + k;
  let g = P[AA] * 3; const a = G[g] * x + G[g + 1] * y + G[g + 2] * z; g = P[BA] * 3; const b = G[g] * (x - 1) + G[g + 1] * y + G[g + 2] * z; g = P[AB] * 3; const c = G[g] * x + G[g + 1] * (y - 1) + G[g + 2] * z; g = P[BB] * 3; const d = G[g] * (x - 1) + G[g + 1] * (y - 1) + G[g + 2] * z;
  g = P[AA + 1] * 3; const e = G[g] * x + G[g + 1] * y + G[g + 2] * (z - 1); g = P[BA + 1] * 3; const f = G[g] * (x - 1) + G[g + 1] * y + G[g + 2] * (z - 1); g = P[AB + 1] * 3; const h = G[g] * x + G[g + 1] * (y - 1) + G[g + 2] * (z - 1); g = P[BB + 1] * 3; const l = G[g] * (x - 1) + G[g + 1] * (y - 1) + G[g + 2] * (z - 1);
  const p = a + u * (b - a), q = c + u * (d - c), r = e + u * (f - e), s = h + u * (l - h), m = p + v * (q - p), n = r + v * (s - r); return (m + w * (n - m)) * 1.6;
}
// Several sizes on top of each other; size is the metres from hill to hill of the largest. The offsets keep layers apart.
export function fbm(x, y, z, size, octaves, gain = .5, seed = 0) { let f = 1 / size, a = 1, s = 0, t = 0; for (let o = 0; o < octaves; o++) { const q = seed * 17.3 + o * 31.7; s += a * noise(x * f + q, y * f - q * .7, z * f + q * 1.3); t += a; a *= gain; f *= 2.03; } return s / t; }
// Sharp crests with round valleys between.
export function ridged(x, y, z, size, octaves, gain = .5, seed = 0) { let f = 1 / size, a = 1, s = 0, t = 0, w = 1; for (let o = 0; o < octaves; o++) { const q = seed * 23.1 + o * 41.9, n = 1 - abs(noise(x * f + q, y * f + q * .6, z * f - q)); const r = n * n * w; s += a * r; t += a; w = Math.min(1, r * 1.6); a *= gain; f *= 2.05; } return s / t * 2 - 1; }
