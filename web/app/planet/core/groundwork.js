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
self.onmessage = async ({ data: { faces, urls, step } }) => {
  for (const f of faces) try {
    const [h, b, m] = (await Promise.all([urls.h, urls.b, urls.m].map(async u => unpack(await get(u[f]))))).map(q => q.data);
    const n = b.length / 8, bio = new Uint8Array(n * 8); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { bio[i * 4 + k] = b[i * 8 + k]; bio[(n + i) * 4 + k] = b[i * 8 + 4 + k]; }       // two pictures of four instead of one of eight
    const s = slopes(h, f, step), z = spans(h); self.postMessage({ f, h, bio, m, s, z }, [h.buffer, bio.buffer, m.buffer, s.buffer, z.buffer]);
  } catch (e) { self.postMessage({ f, error: String(e.message || e) }); }
};
