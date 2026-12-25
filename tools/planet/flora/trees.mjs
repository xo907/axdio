/* Kinds of trees: from a skeleton to versions fine to coarse. */
import { V3, rng, clamp, lerp, step3 } from '/web/app/planet/core/math.js';
import { crown, curve, noise, thinOut, v, wild } from './grow.mjs'; import { Shape, Cloud, light, pic } from './shape.mjs';
const { sin, cos, sqrt, min, max, abs, PI, floor, ceil, round, hypot, exp } = Math, TAU = PI * 2;
// Masses of leaves over a dome: one on top, rings below it. Every tree gets its own.
export function dome(r, { h, wide, low, top = 1, rings = [[5, .62, .74], [8, .86, .42]], size = .36, flat = .78, off = [0, 0] }) {
  const out = [], tall = h - low, put = (a, q, t, s) => { const w = wide * s * (1 + (r() - .5) * .3); out.push({ p: v(off[0] + cos(a) * q * wide, low + t * tall, off[1] + sin(a) * q * wide), r: [w, w * flat, w] }); };
  for (let i = 0; i < top; i++) put(r() * TAU, i ? .3 : .08, .86 - i * .06, size * 1.08); for (const [n, q, t, s = 1] of rings) { const a0 = r() * TAU; for (let i = 0; i < n; i++) put(a0 + (i + (r() - .5) * .55) / n * TAU, q * (1 - size * .55) * (1 + (r() - .5) * .22), t + (r() - .5) * .16, size * s); } return out;
}
const spin = (r, a) => (r() - .5) * 2 * a;
/* A broad tree. o: what crown() takes, and { bark, leaf: sheet, pics: ['a', ...], cards: [fine, middle, coarse], scale: [...], sit: how leaves sit { out, up, along, wild }, roots: { n, high, far }, moss: (t, a, y, n) => 0-1, tint, fine } */
export function broad(o) {
  const r = rng(o.seed * 7 + 5), k = crown(o), H = max(...o.lobes.map(l => l.p.y + l.r[1])), R0 = o.base, mid = v(0, 0, 0); o.lobes.forEach(l => mid.add(l.p)); mid.multiplyScalar(1 / o.lobes.length); mid.y -= H * .1;
  const roots = o.roots || { n: 5, high: .9, far: .55 }, ph = r() * TAU, flare = (a, y) => { const g = exp(-max(0, y) / roots.high), w = .5 + .5 * cos(a * roots.n + ph + sin(a * 2 + ph) * .7); return 1 + g * (roots.far * (.35 + 1.3 * w * w)) + .05 * noise(cos(a) * 2.2, y * .6, sin(a) * 2.2, o.seed) * (1 + 2 * g); };
  const most = max(...k.branches.map(b => b.p[0][3])), beatOf = l => ((l + 1) * .381966) % 1, sides = [[.3, 18], [.13, 11], [.06, 7], [.026, 5], [0, 3]], lods = [], leafy = o.cards;
  const flexOf = b => { const s = b.p[0][3]; return t => clamp((1 - s / most) * .5 + t * (b.deep ? .5 : .12) * (1 - b.p.at(-1)[3] / most)); };
  for (let q = 0; q < 3; q++) {
    const S = new Shape(), thin = [.0, .03, .075][q] * (o.thinner ?? 1), less = [1, .62, .4][q];
    for (const b of k.branches) { const big = b.p[min(1, b.p.length - 1)][3]; if (big < thin && !b.first) continue; let p = b.p, step = b.first ? [1, 2, 4][q] : big > .08 ? [1, 2, 3][q] : [2, 3, 4][q]; if (q) { let e = p.length; while (e > 2 && p[e - 1][3] < thin) e--; p = p.slice(0, e); } p = p.filter((_, i) => i % step === 0 || i === p.length - 1 || b.first && p[i][1] < 1.6 && !(i % max(1, step >> 1))); if (p.length < 2) continue;
      const n = max(3, round(sides.find(s => big >= s[0])[1] * less)); S.tube(p, { bark: o.bark, sides: b.first ? max(n, [18, 11, 7][q]) : n, seed: b.seed, move: flexOf(b), beat: b.lobe < 0 ? 0 : beatOf(b.lobe), tint: o.barkTint, shape: b.first ? (a, y) => flare(a, y) : null, around: b.first ? max(2, round(TAU * R0 / (o.barkSize || 1.7))) : undefined, moss: o.moss && ((t, a, y, N) => o.moss(big, y, N, a)), cap: q === 0 && big > .02 }); }
    const T = o.thinned?.[q] || thinOut(k.twigs, leafy[q], rng(o.seed + q)), names = q < 2 ? o.pics : ['clump'], P = names.map(n => pic(o.leaf, n)), s = o.scale[q], a = o.sit, up = v(0, 1, 0);
    for (const t of T) { const l = o.lobes[t.lobe], c = v(l.p.x, l.p.y - l.r[1] * .55, l.p.z), out = t.out.clone().normalize(), far = t.p.clone().sub(mid).normalize(), dir = v(0, 0, 0).addScaledVector(t.dir, a.along).addScaledVector(out, a.out).addScaledVector(up, a.up).add(wild(r, a.wild)).normalize(), face = out.clone().multiplyScalar(.8).addScaledVector(far, .5).addScaledVector(up, a.sky ?? .55).add(wild(r, a.turn ?? .75)), heart = c.clone().lerp(mid, .3), size = s * (1 + spin(r, .16)), life = r(), dim = 1 - .1 * r(), P1 = P[floor(r() * P.length)], at = q < 2 ? t.p : t.p.clone().addScaledVector(dir, -P1.h * size * .42);
      S.card(P1, at.clone().addScaledVector(dir, q < 2 ? -.1 * size : 0), dir, face, { scale: size, dish: q ? 0 : .13, curl: q ? 0 : o.curl ?? 0, round: heart, soft: a.soft ?? .72, beat: (beatOf(t.lobe) + (t.seed - .5) * .16 + 1) % 1, live: life, flip: r() < .5, move: [.72, 1], tint: (o.leafTint || [1, 1, 1]).map(c => c * dim), rows: 1 }); }
    lods.push(S);
  }
  const cloud = new Cloud(o.cell || .55).take(lods[0]); lods.forEach((S, q) => light(S, cloud, { strong: o.dense ?? .5, floor: .1, power: .85 })); return { lods, k };
}
