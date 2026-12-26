/* The ball's own grid: six faces of (N + 1)² samples, each with a ring of one more sample round it that belongs to its
   neighbours. Samples on an edge are stored on every face they touch, but only one of them counts (canon). So all six faces
   are one graph: a step over an edge is a step like any other, and nothing can differ from face to face. */
import { FACES, R, fromFace, toFace, V3 } from '/web/app/planet/core/math.js';
const { sqrt, tan, PI, max, min } = Math;
const _t = [0, 0, 0];

export class Grid {
  constructor(N) {
    const W = N + 3, S = W * W, size = S * 6, canon = new Int32Array(size), links = [], I = FACES.map(f => f.map(v => [v.x, v.y, v.z])), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    Object.assign(this, { N, W, S, size, canon, off: [1, W + 1, W, W - 1, -1, -W - 1, -W, 1 - W] });
    for (let f = 0, L = 0; f < 6; f++) for (let j = -1; j <= N + 1; j++) for (let i = -1; i <= N + 1; i++, L++) {
      if (i > 0 && j > 0 && i < N && j < N) { canon[L] = L; continue; }
      // As a whole-numbered point on the cube; one step over an edge is one step down on the face behind it.
      const [n, r, u] = I[f], k = i < 0 || j < 0 || i > N || j > N ? N - 2 : N, x = max(-N, min(N, 2 * i - N)), y = max(-N, min(N, 2 * j - N)), p = [0, 1, 2].map(c => n[c] * k + r[c] * x + u[c] * y);
      const g = I.findIndex(a => dot(a[0], p) === N), c = g * S + ((dot(I[g][2], p) + N) / 2 + 1) * W + (dot(I[g][1], p) + N) / 2 + 1;
      canon[L] = c; if (c !== L) links.push(L);
    }
    this.links = Int32Array.from(links);
    this.tan = Float64Array.from({ length: W }, (_, i) => tan(((i - 1) / N * 2 - 1) * PI / 4));
    // Metres to four of the neighbours and the ground each sample stands for: the same on every face.
    const at = (i, j) => fromFace(0, i / N * 2 - 1, j / N * 2 - 1, new V3()), len = this.len = [0, 1, 2, 3].map(() => new Float32Array(S)), area = this.area = new Float32Array(S);
    for (let j = -1; j <= N; j++) { let a = at(-2, j), b = at(-1, j), c = at(-2, j + 1), d = at(-1, j + 1), e = c; for (let i = -1; i <= N + 1; i++) { const l = (j + 1) * W + i + 1; a = b; b = at(i + 1, j); e = c; c = d; d = at(i + 1, j + 1); len[0][l] = a.distanceTo(b) * R; len[1][l] = a.distanceTo(d) * R; len[2][l] = a.distanceTo(c) * R; len[3][l] = a.distanceTo(e) * R; } }
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const l = (j + 1) * W + i + 1; area[l] = len[0][l] * len[2][l] * .97; }
  }
  // Metres from sample L to its neighbour k (as in off).
  far(L, k) { const l = L % this.S; return k < 4 ? this.len[k][l] : this.len[k - 4][l + this.off[k]]; }
  dir(L, out = new V3()) { const { S, W, tan } = this, f = L / S | 0, l = L - f * S, [n, r, u] = FACES[f], x = tan[l % W], y = tan[l / W | 0], k = 1 / sqrt(1 + x * x + y * y); return out.set((n.x + r.x * x + u.x * y) * k, (n.y + r.y * x + u.y * y) * k, (n.z + r.z * x + u.z * y) * k); }
  // fn(L, x, y, z) for every sample that counts (of the faces from a to b).
  each(fn, a = 0, b = 6) {
    const { N, W, S, canon, tan } = this;
    for (let f = a; f < b; f++) { const [n, r, u] = FACES[f];
      for (let j = 0; j <= N; j++) { const y = tan[j + 1], ax = n.x + u.x * y, ay = n.y + u.y * y, az = n.z + u.z * y; let L = f * S + (j + 1) * W + 1;
        for (let i = 0; i <= N; i++, L++) { if (canon[L] !== L) continue; const x = tan[i + 1], k = 1 / sqrt(1 + x * x + y * y); fn(L, (ax + r.x * x) * k, (ay + r.y * x) * k, (az + r.z * x) * k); } } }
  }
  make(fn) { const a = new Float32Array(new SharedArrayBuffer(this.size * 4)); if (fn) { this.each((L, x, y, z) => { a[L] = fn(x, y, z, L); }); this.sync(a); } return a; }
  sync(a) { const { links, canon } = this; for (let i = 0; i < links.length; i++) a[links[i]] = a[canon[links[i]]]; return a; }
  nearest(d) { const [f, a, b] = toFace(d, _t), N = this.N; return this.canon[f * this.S + (Math.round((b + 1) / 2 * N) + 1) * this.W + Math.round((a + 1) / 2 * N) + 1]; }
  // The value at any place, straight lines between the samples.
  at(v, d) {
    const [f, a, b] = toFace(d, _t), { N, W, S } = this, x = (a + 1) / 2 * N, y = (b + 1) / 2 * N, i = min(N - 1, x | 0), j = min(N - 1, y | 0), s = x - i, t = y - j, L = f * S + (j + 1) * W + i + 1;
    return (v[L] * (1 - s) + v[L + 1] * s) * (1 - t) + (v[L + W] * (1 - s) + v[L + W + 1] * s) * t;
  }
  // The same, but rounded (cubic): for slopes without creases.
  smooth(v, d) {
    const [f, a, b] = toFace(d, _t), { N, W, S } = this, x = (a + 1) / 2 * N, y = (b + 1) / 2 * N, i = min(N - 1, x | 0), j = min(N - 1, y | 0), s = x - i, t = y - j, L = f * S + (j + 1) * W + i + 1, row = o => cubic(v[o - (i ? 1 : 0)], v[o], v[o + 1], v[o + (i < N - 1 ? 2 : 1)], s);
    return cubic(row(L - (j ? W : 0)), row(L), row(L + W), row(L + (j < N - 1 ? 2 * W : W)), t);
  }
  // Onto a grid twice as fine (cubic, exact at the old samples) or half as fine.
  finer(v, G) {
    const { N, W, S } = this, o = G.make(), w = G.W;
    for (let f = 0; f < 6; f++) {
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const L = f * S + (j + 1) * W + i + 1, M = f * G.S + (2 * j + 1) * w + 2 * i + 1; o[M] = v[L]; if (i < N) o[M + 1] = (9 * (v[L] + v[L + 1]) - v[L - 1] - v[L + 2]) / 16; if (j < N) o[M + w] = (9 * (v[L] + v[L + W]) - v[L - W] - v[L + 2 * W]) / 16; if (i < N && j < N) { const h = k => (9 * (v[k] + v[k + 1]) - v[k - 1] - v[k + 2]) / 16; o[M + w + 1] = (9 * (h(L) + h(L + W)) - h(L - W) - h(L + 2 * W)) / 16; } }
    }
    return G.sync(o);
  }
  coarser(v, G) { const o = G.make(); for (let f = 0; f < 6; f++) for (let j = 0; j <= G.N; j++) for (let i = 0; i <= G.N; i++) o[f * G.S + (j + 1) * G.W + i + 1] = v[f * this.S + (2 * j + 1) * this.W + 2 * i + 1]; return G.sync(o); }
}
const cubic = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
