/* Axdio — The planet: shoes. Big, chunky toy shoes: a sole shaped like a foot, an upper that runs into it, laces that are laced.
   Everything is worked out for the left foot, in its own metres (x out, y up, z ahead, the ankle over 0, 0), and mirrored. */
import { Field, clamp, mix, ease, noise } from '/web/app/planet/people/field.js';
import { net, slice, hem, normals } from '/web/app/planet/people/mesh.js';
import * as K from '/web/app/planet/people/kit.js';
import { legR } from '/web/app/planet/people/who.js';
const { sin, cos, PI, hypot, abs, min, max, sqrt, sign } = Math, TAU = PI * 2;
// The outline of a foot from above: how far a point is outside it (two balls of different size and all between). k: { w, l } wider, longer.
const outline = (x, z, k) => { const az = -.028 * k.l, bx = .005, bz = .095 * k.l, ra = .0385 * k.w, rb = .0475 * k.w, px = x, pz = z - az, l2 = bx * bx + bz * bz, r = ra - rb, a2 = l2 - r * r, h = px * bx + pz * bz, q = h - l2, x2 = (px * l2 - bx * h) ** 2 + (pz * l2 - bz * h) ** 2, kk = sign(r) * r * r * x2; if (sign(q) * a2 * q * q * l2 > kk) return sqrt(x2 + q * q * l2) / l2 - rb; if (sign(h) * a2 * h * h * l2 < kk) return sqrt(x2 + h * h * l2) / l2 - ra; return (sqrt(x2 * a2 / l2) + h * r) / l2 - ra; };

/* o: sole { h, heel (higher at the back), wedge, out, role, stuff, rings (its profile: [out, share of the height] ...), stripe (rings from, to, of another colour) }, top (height of the upper),
   shaft (tall boots: how high), calf (how wide there), toe (how high the toes are), last { w, l }, parts, seams, cut (g: also cut away where it's above 0), sink (g: a little lower where it's below 0), extra(q). */
export function shoe(M, o) {
  const g = 1.16 * M.girth * (1 + M.b.feet * .16) * (o.big || 1), S = { h: .026, heel: .007, out: .006, role: 2, stuff: 'rubber', rings: RINGS.cup, ...o.sole }, k = { w: 1, l: 1, ...o.last }, R = M.R, top = o.top ?? .112, add = [], at = (m, how) => add.push([m, how]);
  const hAt = z => S.h + S.heel * ease(.035, -.03, z) + (S.wedge || 0) * ease(.07, -.03, z), spring = z => .012 * ease(.055, .13, z) ** 1.5;
  // the sole: its outline, ring over ring
  const N = M.level ? 14 : 30, edge = Array.from({ length: 97 }, (_, i) => { const a = i / 96 * TAU, s = sin(a), c = cos(a); let r = .02, e = .2; for (let j = 0; j < 18; j++) { const m = (r + e) / 2; if (outline(s * m, .02 + c * m, k) > 0) e = m; else r = m; } return [s * r, .02 + c * r]; }), run = [0]; edge.forEach((p, i) => i && run.push(run[i - 1] + hypot(p[0] - edge[i - 1][0], p[1] - edge[i - 1][1]) * (p[1] > .05 * k.l || p[1] < -.03 * k.l ? 1.9 : 1)));
  const line = Array.from({ length: N }, (_, i) => { const w = run[96] * i / N; let e = 0; while (run[e + 1] < w) e++; const t = (w - run[e]) / (run[e + 1] - run[e]), x = mix(edge[e][0], edge[e + 1][0], t), z = mix(edge[e][1], edge[e + 1][1], t), h = .001, d = outline(x, z, k), nx = (outline(x + h, z, k) - d) / h, nz = (outline(x, z + h, k) - d) / h; return [x, z, nx, nz]; }), rings = M.level ? S.rings.filter((_, i) => i % 2 === 0 || i === S.rings.length - 1) : S.rings;
  if (S.h > 0) {
    const ring = ([out, y], j) => { const [x, z, nx, nz] = line[j % N], w = S.out + out, zz = z + nz * w; return [x + nx * w, y * hAt(zz) + spring(zz), zz, j / N * .5, y * S.h]; }, sole = (from, to, role) => at(K.grid(to - from, N, (i, j) => ring(rings[from + i], j), { round: true, flip: true }), { role, stuff: S.stuff, color: S.color, lay: 1, sew: 0, wear: .5 }), a = S.stripe && !M.level ? S.stripe : null;
    if (a) { sole(0, a[0], S.role); sole(a[0], a[1], S.stripeRole ?? 1); sole(a[1], rings.length - 1, S.role); } else sole(0, rings.length - 1, S.role);
    const under = K.grid(2, N, (i, j) => { const p = ring(rings[0], j), k = i / 2; return [p[0] * k, spring(.02 + (p[2] - .02) * k), .02 + (p[2] - .02) * k]; }, { round: true, flip: true }); for (let i = 0; i < under.N.length; i += 3) { under.N[i] = under.N[i + 2] = 0; under.N[i + 1] = -1; }       // (its middle is one point: no direction of its own)
    at(under, { role: S.role, stuff: S.stuff, color: S.color, lay: 1, sew: 0, ao: 0 });
  }
  // the upper
  const f = new Field(), y0 = S.h * .72, toe = o.toe ?? 1, w = k.w, l = k.l; f.ball(.0045, y0 + .012, .068 * l, .0455 * w, .0345 * toe, .049, { cell: .0118, k: 0 }); f.cone(.003, y0 + .016, .02 * l, .0045, y0 + .012, .06 * l, .04 * w, .042 * w, { cell: .0118, k: .02 }); f.ball(0, y0 + .022, -.026 * l, .038 * w, .043, .0385, { cell: .0118, k: .028 });
  const ankle = o.shaft ? .0405 : max(.0405, (legR(M.b, M.kind.limb || 1)(1 + clamp((R.shinL.y - top * g) / (R.shinL.y - R.footL.y))) + M.under('leg', 1.6) + .0035) / g); f.cone(0, y0 + .03, -.012, 0, top + .012, -.0095, mix(.0385, ankle, .5), ankle, { cell: .0125, k: .026 }); if (!o.low) f.cone(.002, y0 + .032, .05 * l, 0, top + .006, .006, .0285, .032, { cell: .0125, k: .03 }); if (o.shaft) f.cone(0, top, -.01, 0, o.shaft, -.004, .042, o.calf || .055, { cell: .016, k: .03 }); if (o.shape) o.shape(f, k);
  f.bump = (x, y, z) => -noise(x * 22, y * 22, z * 22) * .0012 + (o.sink ? .003 * ease(.002, -.002, o.sink(x, y, z)) : 0); f.rough = .004; const yT = o.shaft ?? top, rimAt = o.rim || ((x, y, z) => y - yT - (o.shaft ? 0 : .012 * ease(0, -.045, z) - .006 * ease(-.02, .02, z) + .009 * ease(.02, .05, z))), under = (x, y, z) => S.h * .72 - y + spring(z);
  const fold = o.crease === 0 ? null : (x, y, z) => [(y * .55 + z) * 330, .3 * ease(.03, .045, z) * ease(.076, .06, z) + (o.shaft ? .34 * Math.exp(-(((y - .085) / .02) ** 2)) : 0)], cuts = [{ g: rimAt, r: o.pad ?? .0055, deep: .012, sew: o.pad ? 0 : 1 }, { g: under, r: 0, sew: 0 }]; if (o.cut) cuts.push({ g: o.cut, r: .0035, deep: .006 });
  const skin = (q, m, cs, r, ps = [], sm = []) => { cs.forEach((c, i) => slice(q, m, c.g, 1 << i)); for (const p of ps) slice(q, m, p.g, 0, true); if (!M.level) for (const s of sm) slice(q, m, s, 0, true); normals(q, m, .002); hem(q, m, cs.map(c => c.g), bits => { let i = 0; while (i < cs.length && !(bits >> i & 1)) i++; const c = cs[i]; return !c || !c.r ? null : { r: c.r, deep: M.level ? 0 : c.deep, steps: M.level ? 1 : 3 }; }); return m; };
  const parts = o.parts || [], seams = o.seams || []; if (!M.far) at(skin(f, net(f, { scale: M.scale, coarse: .0125, unit: .0062 }), cuts, 0, parts, seams), { role: o.role || 1, stuff: o.stuff || 'leather', cuts, parts, seams, sew: o.sew ?? 1, lay: 1, fold, glow: o.glow });
  // pieces sewn onto it
  const over = (shape, up, how = {}) => { if (M.level > (how.from ?? 1)) return; const p = new Field(); p.list = f.list; p.bump = (x, y, z) => f.bump(x, y, z) - up; p.rough = .002 + up; at(skin(p, net(p, { scale: M.scale, coarse: .0105, unit: .0055, only: (x, y, z, h) => shape(x, y, z) < h * 1.8 + .003 }), [{ g: shape, r: how.r || .0026, deep: .001 }, { g: under, r: 0, sew: 0 }, { g: (x, y, z) => rimAt(x, y, z) + .004, r: .0026, deep: .001 }]), { sew: 1, cuts: [{ g: shape }], lay: 1, ...how }); };
  if (o.extra && !M.far) o.extra({ M, at, f, S, k, y0, top, over, hit: (p, d) => M.hit(f, p, d, .3), hAt, spring });
  // onto both feet
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    const A = R['foot' + n], home = (x, y, z) => [s * (x - A.x) / g, y / g, (z - A.z) / g], back = (fn, whole) => fn && ((x, y, z) => { const q = home(x, y, z), v = fn(...q); return whole ? v : v * g; });
    for (const [m, how] of add) { if (M.level > (how.from ?? 2)) continue; const q = { ...m, P: m.P.slice(), N: m.N.slice(), T: s < 0 ? m.T.map((_, i, T) => T[i - i % 3 + [0, 2, 1][i % 3]]) : m.T }; for (let i = 0; i < q.P.length; i += 3) { q.P[i] = A.x + s * m.P[i] * g; q.P[i + 1] = m.P[i + 1] * g; q.P[i + 2] = A.z + m.P[i + 2] * g; q.N[i] = s * m.N[i]; }
      M.put('wear', q, { slot: 'shoes', ...how, cuts: how.cuts?.map(c => ({ ...c, g: back(c.g) })), seams: how.seams?.map(c => back(c)), parts: how.parts?.map(p => ({ ...p, g: back(p.g) })), uv: back(how.uv, true), fold: back(how.fold, true), bone: o.shaft > .2 ? 'body' : shoeBone(M, n) }); }
    const tall = o.shaft || top; M.solid((x, y, z, d) => { const [a, b, c] = home(x, y, z), e = f.quick(a, b, c, d / g); return max(e, rimAt(a, b, c), under(a, b, c), o.cut ? o.cut(a, b, c) : -1) * g; }, A.x, tall * g / 2, A.z + .03, .16 + tall * .6, { slot: 'shoes', role: o.role || 1, stuff: o.stuff || 'leather', bone: shoeBone(M, n) });
    if (S.h > 0) M.solid((x, y, z) => { const q = home(x, y, z), d = outline(q[0], q[2], k) - S.out, e = abs(q[1] - S.h / 2) - S.h / 2; return (min(max(d, e), 0) + hypot(max(d, 0), max(e, 0))) * g; }, A.x, .02, A.z + .025, .15 * g, { slot: 'shoes', role: S.role, stuff: S.stuff, color: S.color, bone: shoeBone(M, n) });
  }
  const seen = (yT - .014) * g; if (!o.bare) M.cover((x, y) => y - seen); if (o.shaft) M.layer('leg', t => { const y = t < 1 ? mix(R.thighL.y, R.shinL.y, t) : mix(R.shinL.y, R.footL.y, t - 1); return ease(yT * g + .01, yT * g - .01, y) * max(0, ((o.calf || .055) - .042) * g); });
}
// The profile of a sole, from the ground up: [how far out, share of the height].
export const RINGS = {
  cup: [[-.006, 0], [-.001, .04], [.0012, .18], [.0018, .42], [.0012, .58], [-.0008, .62], [.001, .66], [.0008, .92], [-.0012, 1.02], [-.012, 1.04]], flat: [[-.004, 0], [0, .12], [.0008, .5], [0, .88], [-.004, 1.02], [-.014, 1.04]], welt: [[-.007, 0], [-.003, .06], [-.002, .4], [-.002, .52], [.0025, .58], [.003, .78], [.001, .9], [-.012, .96]], chunky: [[-.008, 0], [-.002, .05], [.001, .2], [-.0015, .3], [.0035, .42], [.004, .68], [.001, .74], [.0024, .82], [.0006, .98], [-.012, 1.04]],
};
const shoeBone = (M, n) => { const R = M.R; return function (x, y, z) { const to = ease(R['toe' + n].z - .05, R['toe' + n].z + .012, z) * ease(.12, .05, y), sh = ease(R['foot' + n].y + .02, R['foot' + n].y + .06, y) * .5; this.set('toe' + n, to, 'foot' + n, (1 - to) * (1 - sh), 'shin' + n, (1 - to) * sh); }; };
// Laces across the instep between two rows of eyelets, and a bow.
export function laces({ M, at, hit }, { n = 4, z0 = .056, z1 = .014, w = .0175, r = .0027, role = 3, bow = true, stuff = 'cotton', up = .0035, eyelets = true } = {}) {
  const on = (x, z, h) => { const q = hit([x, .2, z + .06], [0, -.86, -.5]); return q ? q.at.map((v, i) => v + q.n[i] * h) : null; }; let last = null, from = 0;
  for (let i = 0; i < n; i++) { const z = mix(z0, z1, i / (n - 1)), pts = []; for (let j = -2; j <= 2; j++) { const p = on(j / 2 * w, z + (j / 2) * .003 * (i % 2 ? 1 : -1), up + .0014 * (1 - (j / 2) ** 2)); if (p) pts.push([...p, r]); } if (pts.length > 3) { at(K.tube(K.curve(pts, 2), 6, { section: [[1.3, 0], [.7, .6], [-.7, .6], [-1.3, 0], [0, -.55]], capSteps: 1 }), { role, stuff, sew: 0, from: 1 }); last = z; } if (eyelets) for (const s of [1, -1]) { const p = on(s * (w + .001), z, up - .0005); if (p) at(K.move(K.lathe([[.0046, 0], [.0038, .0012], [.0024, .0002]], 9), { at: p, turn: [.5, 0, s * -.35] }), { role: 0, color: [205, 205, 210], stuff: 'steel', sew: 0, from }); } }
  const c = bow && last !== null && on(0, last - .006, up + .003); if (!c || M.level) return; const knot = [], add = (pts, k) => knot.push(K.tube(K.curve(pts.map(p => [...p, r]), k), 4, { capSteps: 1 }));
  for (const s of [1, -1]) { add([[0, 0, 0], [s * .012, .006, .006], [s * .025, .002, .011], [s * .022, -.004, .014], [s * .009, -.001, .008], [0, 0, .001]], 2); add([[0, 0, 0], [s * .008, -.002, .009], [s * .014, -.012, .018], [s * .0145, -.018, .021]], 2); } at(K.move(K.join(...knot, K.ball(.0044, 7)), { at: c }), { role, stuff, sew: 0, from, whole: true });
}
// A tongue that stands up behind the laces.
export const tongue = ({ at, hit, top }, { role = 1, stuff = 'leather', w = .02, up = .016, z0 = .05 } = {}) => { const a = hit([0, .2, z0 + .06], [0, -.86, -.5]), b = hit([0, .2, .07], [0, -.86, -.5]); if (!a || !b) return; const pts = [a.at, [0, (a.at[1] + b.at[1]) / 2 + .003, (a.at[2] + b.at[2]) / 2 + .001], b.at, [0, top + up, .028]]; at(K.sheet((u, v) => { const q = K.curve(pts, 4), e = v * (q.length - 1), i = min(q.length - 2, e | 0), t = e - i, s = u * 2 - 1, p = q[i].map((c, j) => mix(c, q[i + 1][j], t)), n = 1 - .25 * v * v * s * s; return [s * w * (1 + .12 * v), p[1] * (1 - .012 * s * s * n) + .001, p[2] - .008 * s * s, s * w, v * .06]; }, 6, 8, .0036), { role, stuff, sew: 0, lay: 1 }); };

// The strips with the eyelets, on both sides of the throat.
const stay = (x, y, z) => { const q = abs(abs(x) - .021); return max(q - .0105, z - .073 + q * .35, .045 - y); };

export const SHOES = {
  sneakers(M) {
    const cap = (x, y, z) => z - .083 - (y - .03) * .4, heel = (x, y, z) => -.03 - z - (y - .05) * .25, throat = (x, y, z) => max(abs(x) - .0125 - max(0, .055 - z) * .06, z - .064, .05 - y);
    shoe(M, { stuff: 'leather', role: 1, pad: .0066, parts: [{ g: cap, role: 2, stuff: 'rubber' }, { g: heel, role: 2 }, { g: (x, y, z) => -stay(x, y, z), role: 2 }, { g: (x, y, z) => -throat(x, y, z), role: 1 }], seams: [cap, heel, stay], sole: { stripe: [4, 6] }, sink: throat,
      extra: q => { const { at } = q; tongue(q, { role: 1 }); laces(q, { n: 4, z0: .055, z1: .016, w: .0195 });
        const h = q.hit([.12, .07, -.006], [-1, 0, 0]); if (h) for (const [m, how] of [[K.lathe([[.0185, 0], [.0185, .0016], [.0165, .0028], [0, .0032]], 18), { role: 2, stuff: 'rubber' }], [K.move(K.plate(K.star(.0112, .5, 5, .1), .0016, .0004, { steps: 1 }), { turn: [PI / 2, PI, 0], at: [0, .0036, 0] }), { role: 1 }]]) at(K.move(m, { turn: [0, 0, -PI / 2 + .12], at: [h.at[0] - .0004, h.at[1], h.at[2]] }), { stuff: 'leather', ...how, sew: 0 }); } });
  },
};
export { outline, clamp };
