/* Water at work. route() lets rain run off the whole ball: from the sea inwards it finds for every sample the neighbour its
   water goes to (hollows fill up and spill over their lowest lip, so all water reaches the sea). carve() then cuts valleys:
   the more water comes by and the steeper, the deeper (stream power law, solved from the mouths up, Braun & Willett 2013). */
const STEP = 1 / 256;                                      // how finely the flood sorts by height, metres
export class Water {
  constructor(grid) { const n = grid.size, I = () => new Int32Array(n), F = () => new Float32Array(n); Object.assign(this, { grid, order: I(), rec: I(), rank: I(), next: I(), level: F(), len: F(), flow: F(), count: 0, sea: 0 }); }
  // shake: how much chance has a say in which way down is taken, or valleys would run along the grid.
  route(h, shake = 0) {
    const { grid: { N, W, S, canon, off, len: D, area }, order, rec, rank, next, level, len, flow } = this, heads = new Int32Array(230 / STEP).fill(-1), tails = new Int32Array(230 / STEP), top = heads.length - 1; let n = 0, b = 0, dice = this.dice = (this.dice || 77) * 48271 % 2147483647;
    const push = (L, q) => { next[L] = -1; if (heads[q] < 0) heads[q] = L; else next[tails[q]] = L; tails[q] = L; };
    rec.fill(-1); rank.fill(-1);
    for (let f = 0; f < 6; f++) for (let j = 1; j <= N + 1; j++) for (let L = f * S + j * W + 1, e = L + N; L <= e; L++) if (h[L] <= 0 && canon[L] === L) { rec[L] = L; rank[L] = n; order[n++] = L; level[L] = 0; }
    this.sea = n;
    for (let i = 0; i < n; i++) { const L = order[i]; for (let k = 0; k < 8; k++) if (h[canon[L + off[k]]] > 0) { push(L, 0); break; } }
    while (b <= top) {
      const c = heads[b]; if (c < 0) { b++; continue; } heads[b] = next[c];
      const land = rank[c] < 0, hc = h[c], lc = level[c], l = c % S; let best = 0, to = rec[c], far = 1;
      if (land) { rank[c] = n; order[n++] = c; }
      for (let k = 0; k < 8; k++) {
        const m = canon[c + off[k]];
        if (rec[m] < 0) { rec[m] = c; const v = level[m] = h[m] > lc ? h[m] : lc; push(m, Math.min(top, Math.max(b, v / STEP | 0))); }
        else if (land && rank[m] >= 0) { const d = k < 4 ? D[k][l] : D[k - 4][l + off[k]]; if (m === rec[c] && !best) far = d; if (hc >= lc) { let s = (hc - h[m]) / d; if (shake && s > 0) { dice = dice * 48271 % 2147483647; s *= 1 + shake * dice / 2147483647; } if (s > best) { best = s; to = m; far = d; } } }
      }
      if (land) { rec[c] = to; len[c] = far; }
    }
    this.count = n;
    for (let i = 0; i < n; i++) { const L = order[i]; flow[L] = area[L % S]; }
    for (let i = n - 1; i >= this.sea; i--) { const L = order[i]; flow[rec[L]] += flow[L]; }
    return this;
  }
  // Per sample: cut, how hard the water works, and need, how much of it a brook takes to start (as the side of a square,
  // metres), so small slopes stay smooth. lift: how strongly the ground is pushed back up to what was planned.
  carve(h, plan, cut, need, lift) {
    const { order, rec, len, flow, count, sea } = this;
    for (let i = sea; i < count; i++) { const L = order[i], hr = Math.max(0, h[rec[L]]); let v = h[L] + lift * (plan[L] - h[L]); if (v > hr) { const f = cut[L] * Math.min(75, Math.max(0, Math.sqrt(flow[L]) - need[L])) / len[L]; v = (v + f * hr) / (1 + f); } h[L] = v; }
    return this.grid.sync(h);
  }
}
// Soil creeps downhill: rounds off what's sharp. k: 0 to .2, per sample.
export function creep(grid, h, k, times = 1, buf = new Float32Array(grid.size)) {
  const { N, W, S } = grid;
  for (let t = 0; t < times; t++) { for (let f = 0; f < 6; f++) for (let j = 1; j <= N + 1; j++) for (let L = f * S + j * W + 1, e = L + N; L <= e; L++) buf[L] = h[L] + k[L] * ((h[L - 1] + h[L + 1] + h[L - W] + h[L + W]) * .8 + (h[L - 1 - W] + h[L + 1 - W] + h[L - 1 + W] + h[L + 1 + W]) * .2 - h[L] * 4); for (let f = 0; f < 6; f++) for (let j = 1; j <= N + 1; j++) { const L = f * S + j * W + 1; h.set(buf.subarray(L, L + N + 1), L); } grid.sync(h); }
  return h;
}
// What's steeper than loose rock can lie slides down and piles up at the foot. steep: height per metre it holds, per sample.
export function slide(grid, h, steep, times = 8, buf = new Float32Array(grid.size)) {
  const { N, W, S, canon, off, len: D } = grid;
  for (let t = 0; t < times; t++) {
    buf.fill(0);
    for (let f = 0; f < 6; f++) for (let j = 1; j <= N + 1; j++) for (let i = 0, L = f * S + j * W + 1; i <= N; i++, L++) {
      if (canon[L] !== L || h[L] < -2) continue; const l = L - f * S, T = steep[L], v = h[L]; let sum = 0, most = 0;
      for (let k = 0; k < 8; k++) { const d = k < 4 ? D[k][l] : D[k - 4][l + off[k]], e = v - h[L + off[k]] - T * d; if (e > 0) { sum += e; if (e > most) most = e; } }
      if (sum) { const m = most * .3; buf[L] -= m; for (let k = 0; k < 8; k++) { const d = k < 4 ? D[k][l] : D[k - 4][l + off[k]], e = v - h[L + off[k]] - T * d; if (e > 0) buf[canon[L + off[k]]] += m * e / sum; } }
    }
    for (let L = 0; L < h.length; L++) if (canon[L] === L) h[L] += buf[L]; grid.sync(h);
  }
  return h;
}
