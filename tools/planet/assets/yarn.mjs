/* Yarn, straw and cords as round tubes laid over each other, as in the real thing: whatever lies in front hides what's behind.
   Drawn twice as fine, then halved; bumps and hollows come from the heights. */
import { zero, half, slopes, hollow, stretch, map, clamp } from './image.mjs';
const { floor, ceil, sqrt, max, sin, asin, PI, hypot, abs } = Math;
const roll = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// Soft chance along a thread (l: how far, in its own steps) and round it (a): fibres that run along it.
export const fibre = (l, a) => { const i = floor(l), j = floor(a), t = l - i, s = a - j, u = t * t * (3 - 2 * t), v = s * s * (3 - 2 * s), p = roll(i, j), q = roll(i, j + 1); return p + (roll(i + 1, j) - p) * u + (q + (roll(i + 1, j + 1) - q) * u - p - (roll(i + 1, j) - p) * u) * v; };
/* threads: [{ at(t) -> [x, y, z] (parts of the tile: x right, y down, z up), t: [from, to], r: radius (or r(t)), flat: how much lower than round, tint(l, a, t) -> [r, g, b] (l: length so far, a: angle round it, -1.57 to 1.57),
   ply: [strands, turns per tile of length, depth], q: roughness }]. Returns { S, cover (0-1: a thread is there), z (heights in tiles) }. deep: how high z = 1 is for the bumps (1: true), steep: their steepest slope. */
export function threads(n, list, { deep = 1, steep = 2.6, ground = [.2, .2, .2], bottom = 0, dim = .8 } = {}) {
  const N = n * 2, Z = new Float32Array(N * N).fill(bottom), C = [0, 1, 2].map(k => new Float32Array(N * N).fill(ground[k])), Q = new Float32Array(N * N).fill(.9), on = new Float32Array(N * N);
  for (const o of list) {
    const [a, b] = o.t, r0 = typeof o.r === 'function' ? o.r : () => o.r, probe = 48; let len = 0; for (let i = 0, p = o.at(a); i < probe; i++) { const q = o.at(a + (b - a) * (i + 1) / probe); len += hypot(q[0] - p[0], q[1] - p[1]); p = q; }
    const steps = max(2, ceil(len * N * 2.2)), dt = (b - a) / steps, high = 1 - (o.flat || 0); let l = 0, p = o.at(a), before = o.at(a - dt);
    for (let i = 0; i <= steps; i++) {
      const t = a + dt * i, next = o.at(t + dt), dx = next[0] - before[0], dy = next[1] - before[1], d = hypot(dx, dy) || 1e-9, bx = -dy / d, by = dx / d, r = r0(t), w = ceil(r * N * 1.6);
      for (let j = 1 - w; j < w; j++) { const u = j / w, c = sqrt(1 - u * u), e = asin(u); let h = p[2] + r * c * high, dark = 1;
        if (o.ply) { const s = 1 - abs(sin(o.ply[0] / 2 * (e + 2 * PI * o.ply[1] * l))); h -= r * o.ply[2] * s * s; dark = 1 - o.ply[2] * 1.1 * s ** 3; }
        const x = ((floor((p[0] + bx * r * u) * N) % N) + N) % N, y = ((floor((p[1] + by * r * u) * N) % N) + N) % N, k = y * N + x; if (h <= Z[k]) continue;
        Z[k] = h; on[k] = 1; const m = o.tint(l, e, t); C[0][k] = m[0] * dark; C[1][k] = m[1] * dark; C[2][k] = m[2] * dark; Q[k] = o.q ?? .85; }
      l += hypot(next[0] - p[0], next[1] - p[1]); before = p; p = next;
    }
  }
  const S = zero(n), [x, y] = slopes(Z, N, deep), z = half(Z, N), soft = p => half(map(p, v => clamp(v, -steep, steep)), N); S.x = soft(x); S.y = soft(y);
  [S.r, S.g, S.b] = C.map(p => half(p, N)); S.q = half(Q, N); S.a = hollow(z, n, deep, dim); S.h = stretch(z, .005, .995); return { S, z, cover: half(on, N) };
}
