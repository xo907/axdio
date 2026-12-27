/* Axdio — The planet: gets the ground of some faces ready, away from the page: unpacks the files, works out how steep it is
   everywhere, and how high and low each patch goes. Asked with { faces, urls: { h, b, m }, n (cells per patch), half }, answers once per face. */
import { unpack } from '/web/app/planet/core/codec.js';
import { FACES, R } from '/web/app/planet/core/math.js';
const N = 1024, S = N + 5, M = N + 1, L = 5;               // cells per side; heights with their border; samples; finest level of patches
const half = new Float32Array(1), bits = new Uint32Array(half.buffer);
function toHalf(v) { half[0] = v; const x = bits[0], s = x >>> 16 & 0x8000; let e = (x >>> 23 & 255) - 112, m = x & 0x7fffff; if (e <= 0) { if (e < -10) return s; m |= 0x800000; const k = 14 - e; return s | (m >> k) + (m >> k - 1 & 1); } if (e >= 31) return s | 0x7bff; return (s | e << 10 | m >> 13) + (m >> 12 & 1); }
const get = async u => { for (let i = 0; ; i++) { try { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return await r.arrayBuffer(); } catch (e) { if (i > 3) throw e; await new Promise(k => setTimeout(k, 800 * (i + 1))); } } };

function slopes(h, f, step) {                              // the way up, in metres per metre, along two right-angled directions on the ground (see axGroundUp in terrain.js)
  const [n, r, u] = FACES[f], m = N / step + 1, out = new Uint16Array(m * m * 2), t = new Float64Array(M + 2); for (let i = -1; i <= M; i++) t[i + 1] = Math.tan((i / N * 2 - 1) * Math.PI / 4);
  const p = (i, j, o) => { const x = t[i + 1], y = t[j + 1], k = R / Math.sqrt(1 + x * x + y * y); o[0] = (n.x + r.x * x + u.x * y) * k; o[1] = (n.y + r.y * x + u.y * y) * k; o[2] = (n.z + r.z * x + u.z * y) * k; }, a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], e = [0, 0, 0];
  for (let j = 0, o = 0; j < M; j += step) for (let i = 0; i < M; i += step, o += 2) {
    p(i + 1, j, a); p(i - 1, j, b); p(i, j + 1, c); p(i, j - 1, e); const x = t[i + 1], y = t[j + 1], k = 1 / Math.sqrt(1 + x * x + y * y), dx = (n.x + r.x * x + u.x * y) * k, dy = (n.y + r.y * x + u.y * y) * k, dz = (n.z + r.z * x + u.z * y) * k;
    const dr = dx * r.x + dy * r.y + dz * r.z; let e1x = r.x - dx * dr, e1y = r.y - dy * dr, e1z = r.z - dz * dr; const q = 1 / Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z); e1x *= q; e1y *= q; e1z *= q; const e2x = dy * e1z - dz * e1y, e2y = dz * e1x - dx * e1z, e2z = dx * e1y - dy * e1x;
    const ax = a[0] - b[0], ay = a[1] - b[1], az = a[2] - b[2], bx = c[0] - e[0], by = c[1] - e[1], bz = c[2] - e[2], a1 = ax * e1x + ay * e1y + az * e1z, a2 = ax * e2x + ay * e2y + az * e2z, b1 = bx * e1x + by * e1y + bz * e1z, b2 = bx * e2x + by * e2y + bz * e2z;
    const w = (j + 2) * S + i + 2, ha = (h[w + 1] - h[w - 1]) / 100, hb = (h[w + S] - h[w - S]) / 100, det = a1 * b2 - a2 * b1; out[o] = toHalf((ha * b2 - hb * a2) / det); out[o + 1] = toHalf((hb * a1 - ha * b1) / det);
  }
  return out;
}
function spans(h) {                                        // lowest and highest metre of each patch, level by level
  const out = new Float32Array((4 ** (L + 1) - 1) / 3 * 2), at = l => (4 ** l - 1) / 3 * 2, k = 2 ** L, c = N / k;
  for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { let lo = 65535, hi = 0; for (let j = 0; j <= c; j++) for (let i = 0, w = (y * c + j + 2) * S + x * c + 2; i <= c; i++, w++) { const v = h[w]; if (v < lo) lo = v; if (v > hi) hi = v; } const o = at(L) + (y * k + x) * 2; out[o] = lo / 100 - 100; out[o + 1] = hi / 100 - 100; }
  for (let l = L - 1; l >= 0; l--) for (let y = 0, q = 2 ** l; y < q; y++) for (let x = 0; x < q; x++) { const o = at(l) + (y * q + x) * 2, p = at(l + 1); let lo = 1e9, hi = -1e9; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const w = p + ((y * 2 + j) * q * 2 + x * 2 + i) * 2; lo = Math.min(lo, out[w]); hi = Math.max(hi, out[w + 1]); } out[o] = lo; out[o + 1] = hi; }
  return out;
}
/* What may grow (the mask's last number): baked is how well big plants like it. From here on: 0 nothing (floors, houses, paving),
   128 grass only, above it bigger things too. clear: what's built, each { c, x, z: its middle and its two sides (unit), w, l: half its size in metres (l 0: round), mown: a lawn }. */
function grows(m, f, clear) {
  for (let i = 3; i < m.length; i += 4) m[i] = 128 + (m[i] >> 1); const [n, r, u] = FACES[f], q = M - 1, dot = (a, b) => a[0] * b.x + a[1] * b.y + a[2] * b.z;
  for (const { c, x, z, w, l, mown } of clear) {
    const k = dot(c, n); if (k < .35) continue; const a = Math.atan(dot(c, r) / k) * 4 / Math.PI, b = Math.atan(dot(c, u) / k) * 4 / Math.PI, far = (Math.hypot(w, l) + 1.2) / R * 4 / Math.PI * 1.5, i0 = Math.max(0, Math.ceil((a - far + 1) / 2 * q)), i1 = Math.min(q, Math.floor((a + far + 1) / 2 * q)), j0 = Math.max(0, Math.ceil((b - far + 1) / 2 * q)), j1 = Math.min(q, Math.floor((b + far + 1) / 2 * q));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const s = Math.tan((i / q * 2 - 1) * Math.PI / 4), t = Math.tan((j / q * 2 - 1) * Math.PI / 4), h = R / Math.sqrt(1 + s * s + t * t), px = (n.x + r.x * s + u.x * t) * h, py = (n.y + r.y * s + u.y * t) * h, pz = (n.z + r.z * s + u.z * t) * h, e = Math.abs(px * x[0] + py * x[1] + pz * x[2]), g = Math.abs(px * z[0] + py * z[1] + pz * z[2]);
      const out = l ? (e < w && g < l ? Math.max(e - w, g - l) : Math.hypot(Math.max(0, e - w), Math.max(0, g - l))) : Math.hypot(e, g) - w, v = Math.min(255, mown ? 128 + Math.max(0, out * 90) : Math.max(0, out * 255)), o = (j * M + i) * 4 + 3; if (v < m[o]) m[o] = v;
    }
  }
}
self.onmessage = async ({ data: { faces, urls, step, clear } }) => {
  for (const f of faces) try {
    const [h, b, m] = (await Promise.all([urls.h, urls.b, urls.m].map(async u => unpack(await get(u[f]))))).map(q => q.data);
    const n = b.length / 8, bio = new Uint8Array(n * 8); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { bio[i * 4 + k] = b[i * 8 + k]; bio[(n + i) * 4 + k] = b[i * 8 + 4 + k]; }       // two pictures of four instead of one of eight
    grows(m, f, clear); const s = slopes(h, f, step), z = spans(h); self.postMessage({ f, h, bio, m, s, z }, [h.buffer, bio.buffer, m.buffer, s.buffer, z.buffer]);
  } catch (e) { self.postMessage({ f, error: String(e.message || e) }); }
};
