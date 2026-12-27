/* Axdio — The planet: how clothes are made. Each is a shell round whoever wears it: the body's own shape, grown by how loose the
   piece is and by what's worn under it, so it fits every kind and build. Lines cut it to size, and every cut edge is rolled in
   like real cloth. What hangs in one's wardrobe is in clothes.js. */
import { Field, clamp, mix, ease, noise } from '/web/app/planet/people/field.js';
import { trunk, arms, legs, along, down } from '/web/app/planet/people/who.js';
import * as K from '/web/app/planet/people/kit.js';
const { sin, cos, PI, hypot, abs, min, max, sqrt, atan2, exp, ceil } = Math, TAU = PI * 2;

/* ---- Where on the cloth: metres round and along, for the threads and patterns ---- */
export const uvTrunk = M => (x, y, z, panel) => { if (panel) return [M.armTurn(x, y, z) * .056, -M.armAt(x, y, z)[0], TAU * .056]; return [atan2(x, z - M.R.chest.z) * .135, y, TAU * .135]; };
export const uvLegs = M => (x, y, z, panel) => { if (panel) { const s = x > 0 ? 1 : -1, A = M.R.thighL; return [atan2((x - s * A.x) * s, z - A.z) * .075, y, TAU * .075]; } return [atan2(x, z - M.R.chest.z) * .135, y, TAU * .135]; };

/* Folds. bump: long soft ones, in the shape itself; fold: tight ones where a sleeve bends or cloth gathers, drawn by the shader:
   (x, y, z) → [phase, how steep]. gather: at height gatherY, all round; knee, stack (over the shoes, at stackY). */
export function folds(M, { soft = .004, elbow = .42, gather = 0, gatherY = 0, reach = .05, pleats = 26, knee = 0, stack = 0, stackY = 0, seed = 0 } = {}) {
  const R = M.R, L = M.arm.L, W = M.arm.W; return {
    bump: (x, y, z) => -noise(x * 8.5 + seed, y * 6 + 3, z * 8.5 + seed) * soft,
    fold(x, y, z) {
      let p = 0, a = 0; const use = (q, v) => { if (v > a) { a = v; p = q; } }, q = M.armAt(x, y, z), t = q[0], r = q[1];
      if (t > .02 && r < .13 && abs(x) > R.armL.x) { if (elbow) { const w = M.armTurn(x, y, z); use((t - L) * 175 + cos(w) * 1.1 + sin(w * 2) * .6, elbow * exp(-(((t - L) / .042) ** 2)) * (.4 + .6 * (.5 + .5 * cos(w)))); use((t - L) * 175 + sin(w) * 1.4, elbow * .55 * exp(-(((t - W + .014) / .03) ** 2))); } return [p, a]; }
      if (gather) use(abs(atan2(x, z - R.chest.z)) * pleats, gather * exp(-(((y - gatherY) / reach) ** 2)));
      if (y < R.hips.y) { const s = x > 0 ? 1 : -1, w = atan2((x - s * R.shinL.x) * s, z - R.shinL.z); if (knee) use((y - R.shinL.y) * 160 + cos(w) * 1.3, knee * exp(-(((y - R.shinL.y) / .04) ** 2)) * (.6 - .4 * cos(w))); if (stack) use((y - stackY) * 170 + cos(w) * 1.6 + sin(w * 2) * .7, stack * exp(-(((y - stackY - .018) / .034) ** 2))); }
      return [p, a];
    } };
}
// Puts p on the skin of a field, off metres above it.
const _g = [0, 0, 0];
export function settle(f, p, off = 0, n = 2) { const h = .004; for (let i = 0; i < n; i++) { const [x, y, z] = p, e = f.at(x, y, z), a = (f.at(x + h, y, z) - e) / h, b = (f.at(x, y + h, z) - e) / h, c = (f.at(x, y, z + h) - e) / h, l = sqrt(a * a + b * b + c * c) || 1, k = clamp((off - e) / l, -.06, .06); _g[0] = a / l; _g[1] = b / l; _g[2] = c / l; p[0] += _g[0] * k; p[1] += _g[1] * k; p[2] += _g[2] * k; } return p; }
// Walks over a field from p towards dir, always off metres above it: how a strap, a collar or a scarf lies. lens: how far along each point is. Gives [x, y, z, normal] ...
export function drape(f, p, dir, lens, off = .004) {
  const out = []; let at = 0; const q = p.slice(0, 3); for (const s of lens) { const o = typeof off === 'function' ? off(s) : off, n = max(1, ceil((s - at) / .012)), d = (s - at) / n; settle(f, q, o); for (let i = 0; i < n && d > 0; i++) { const w = dir[0] * _g[0] + dir[1] * _g[1] + dir[2] * _g[2], a = dir[0] - _g[0] * w, b = dir[1] - _g[1] * w, c = dir[2] - _g[2] * w, l = hypot(a, b, c) || 1; q[0] += a / l * d; q[1] += b / l * d; q[2] += c / l * d; settle(f, q, o); } at = s; out.push([q[0], q[1], q[2], _g.slice()]); } return out;
}
// A line of points as a function of 0..1.
export const path = pts => v => { const q = clamp(v) * (pts.length - 1), i = min(pts.length - 2, q | 0), k = q - i; return [0, 1, 2].map(j => mix(pts[i][j], pts[i + 1][j], k)); };

/* ---- Tops, jackets, dresses ---- */
/* r: how wide the hole for the neck is, front: how far it reaches down in front, drop: how much lower it is there */
const NECKS = { crew: { r: .07, front: .086, drop: .006 }, high: { r: .07, front: .086, drop: 0 }, vee: { r: .071, front: .13, drop: .0, vee: .085 }, scoop: { r: .084, front: .12, drop: .035 }, boat: { r: .1, front: .09, drop: -.004 }, wide: { r: .09, front: .1, drop: .014 }, deep: { r: .074, front: .14, drop: .0, vee: .14 } };
/* ease: how far off the body; sleeve: 0 none, 1 elbow, 2 wrist (in between: in between), wide: how loose the sleeve is (a number, or a function of 0..2);
   hem: height of the lower edge (0 hips, 1 shoulders); neck: one of NECKS; open: half the gap in front (or none); flare, boxy: wider below, in the middle;
   rib: { neck, low, cuff } bands; tight: how much the bands pull in; tuck: goes under what's worn on the legs. */
export function shirt(M, o) {
  const R = M.R, b = M.b, g = M.girth, y01 = t => mix(R.hips.y, R.armL.y, t), off = o.ease ?? .012, hemY = y01(o.hem ?? -.1), sl = o.sleeve ?? 2, slot = o.slot || 'top', loose = typeof o.wide === 'function' ? o.wide : () => o.wide ?? .014, f = new Field(), F = folds(M, { gather: .14, gatherY: hemY + .05, seed: o.seed || 1, elbow: sl > 1.1 ? .42 : 0, ...o.folds });
  const own = y => off + (o.flare || 0) * ease(y01(.55), hemY, y) + (o.boxy || 0) * ease(y01(.95), y01(.6), y), grow = y => max(own(y), M.under('trunk', y) + .005), hip = y => ease(R.hips.y + .085, R.thighL.y, y), wide = t => max(loose(t) + (o.puff ? o.puff * exp(-(((t - .28) / .3) ** 2)) : 0), M.under('arm', t) + .0045);
  trunk(f, R, b, { body: M.body, grow: y => grow(y) + .05 * g * hip(y), deep: y => grow(y) + .016 * g * hip(y), from: hemY - .05, o: { cell: o.cell || .0225 } }); arms(f, R, b, { limb: M.kind.limb || 1, grow: wide, from: -.08, to: sl > 0 ? min(2.12, sl + .22) : .2, n: sl > 1 ? 5 : 3, o: { cell: .019, k: .045 } }); if (o.more) o.more(f, { y01, hemY });
  f.bump = F.bump; f.rough = .006;
  const N = NECKS[o.neck || 'crew'], zc = R.neck.z, r = max(N.r * g, M.body.at(R.neck.y)[0] + off + .003), y0 = R.armL.y + .042, plane = (x, z) => y0 - .36 * z - (N.drop + (o.drop || 0)) * ease(-.02, .05, z) - (N.vee ? max(0, N.vee - abs(x) * 1.25) * ease(-.01, .04, z) : 0);
  const lid = o.neck === 'high' ? (x, y, z) => max(min(y - (R.neck.y + (o.up ?? .012) - (z - zc) * .2), r + .022 - hypot(x, z - zc)), y - R.head.y - .02) : (x, y, z) => { const e = z - zc, q = e > 0 ? e * r / (N.front * g) : e; return max(min(r - sqrt(x * x + q * q), y - plane(x, e)), y - R.head.y - .02); };
  const low = (x, y, z) => (M.arms(x, y, z) && M.armAt(x, y, z)[0] > .1 ? -1 : hemY + (o.wave ? o.wave(x, y, z) : 0) - y), end = sl >= 2 ? M.arm.W * .985 + (sl - 2) * .1 : sl < 1 ? sl * M.arm.L : M.arm.L + (sl - 1) * (M.arm.W - M.arm.L), cuff = (x, y, z) => { const t = M.armAt(x, y, z)[0]; return t > end * .5 && M.arms(x, y, z) ? t - end : -1; }, bare = (x, y, z) => M.onArm(x, y, z) + (o.hole ?? .004);
  const cuts = [{ g: lid, ...o.neckHem }, { g: low, ...o.lowHem }, sl > 0 ? { g: cuff, ...o.cuffHem } : { g: bare, ...o.cuffHem }]; if (o.open !== undefined) cuts.push({ g: (x, y, z) => (z > -.02 ? min(o.open + (o.openTop || 0) * ease(y01(.55), y01(1.05), y) + (o.openLow || 0) * ease(y01(.3), hemY, y) - abs(x), z + .02) : -1), line: true, ...o.openHem });
  const parts = o.parts ? o.parts({ lid, low, cuff, end, y01, hemY }) : [], w = o.rib || {}, band = { role: w.role ?? 2, stuff: w.stuff || 'rib' }; if (w.neck) parts.push({ g: (x, y, z) => w.neck + lid(x, y, z), ...band }); if (w.low) parts.push({ g: (x, y, z) => w.low + low(x, y, z), ...band }); if (w.cuff && sl > 0) parts.push({ g: (x, y, z) => w.cuff + cuff(x, y, z), ...band });
  if (o.tight) f.bump = (x, y, z) => { let e = F.bump(x, y, z); const a = low(x, y, z) + (w.low || .04), c = sl > 0 ? cuff(x, y, z) + (w.cuff || .03) : -1; for (const [v, k] of [[a, 1], [c, .8]]) if (v > -.014) e = e * (1 - ease(-.014, .004, v)) + ease(-.014, .008, v) * o.tight * k; return e; };
  M.cloth(f, { cuts, seams: o.noSeams ? [] : [(x, y, z) => M.onArm(x, y, z), ...(o.seams ? o.seams({ y01, low }) : [])], parts, uv: uvTrunk(M), panel: (x, y, z) => (M.onArm(x, y, z) > 0 ? 1 : 0), fold: F.fold, slot, stuff: o.stuff || 'cotton', role: o.role ?? 1, sew: o.sew ?? 2, thick: o.thick ?? .0042, wear: o.wear, bone: o.bone, coarse: o.coarse, glow: o.glow });
  if (o.covers !== false) M.cover((x, y, z) => { let d = max(low(x, y, z), lid(x, y, z), sl > 0 ? cuff(x, y, z) : bare(x, y, z), y - R.armL.y - .085); if (o.open !== undefined) d = max(d, cuts[3].g(x, y, z) + .012); return d + (o.coverBy ?? .02); });
  const T = off + (o.thick ?? .0042); M.layer('trunk', y => (T + own(y) - off) * ease(hemY - .03, hemY - .005, y)); if (sl > 0) M.layer('arm', t => (loose(t) + .004) * (t < sl ? 1 : 0));
  // Where the neckline runs, at an angle round the neck (0 in front).
  const neckAt = a => { const p = [sin(a) * r, y0 + .01, zc + cos(a) * r * (cos(a) > 0 ? N.front * g / r : 1)]; for (let i = 0; i < 6; i++) { settle(f, p, 0, 1); const v = lid(...p), h = .002, u = [0, 1, 2].map(j => { const q = p.slice(); q[j] += h; return (lid(...q) - v) / h; }), l = u[0] ** 2 + u[1] ** 2 + u[2] ** 2 || 1; for (let j = 0; j < 3; j++) p[j] -= u[j] * v / l; } return p; };
  return { f, cuts, low, lid, cuff, end, y01, hemY, neckAt, r, slot };
}
/* A turned-down collar on a neckline: it stands, folds over and lies on the cloth. gap: how far (radians) it's open in front, fall: how long it is,
   point: how much longer at its corners, spread: how far they lean apart. */
export function collar(M, S, { role = 1, stuff = 'cotton', stand = .018, fall = .036, gap = .3, point = .016, spread = .3, thick = .0032, lift = .007, sew = 1, back = 1, from = 1, round = 0 } = {}) {
  const cols = new Map(), column = u => { let c = cols.get(u); if (c) return c; const a = mix(gap, TAU - gap, u), e = abs(u * 2 - 1), k = e ** 4, s = sin(a), q = cos(a), p = S.neckAt(a), side = (s > 0 ? -1 : 1) * spread * k, len = fall * mix(back, 1, e * e) + point * k - round * ease(.93, 1, e) * fall, st = stand * mix(1, .7, k); const top = [p[0] - s * .003, p[1] + st, p[2] - q * .003], over = [p[0] + s * .006, p[1] + st + .002, p[2] + q * .006];
    c = [[p[0], p[1] - .002, p[2]], top, over, ...drape(S.f, [p[0] + s * .004, p[1], p[2] + q * .004], [s + q * side, -.55, q - s * side], [.004, .3 * len, .55 * len, .8 * len, len], w => thick + lift * (1 - w / len) + .0015)]; cols.set(u, c); return c; };
  M.put('wear', K.sheet((u, v) => [...path(column(u))(v), u * .5, v * (fall + stand)], 30, 7, (u, v) => thick * (1 - .35 * ease(.75, 1, abs(u * 2 - 1))), { round: 1 }), { slot: S.slot, role, stuff, sew: 0, bone: 'stiff', from });
}

/* ---- Trousers, shorts ---- */
/* top: how high (0 hips, 1 shoulders), len: 1 knee, 2 ankle, wide: how loose (a number, or a function of 0..2), rib: { waist, cuff } bands */
export function trousers(M, o) {
  const R = M.R, b = M.b, y01 = t => mix(R.hips.y, R.armL.y, t), top = y01(o.top ?? .16), end = o.len ?? 1.92, off = o.ease ?? .007, w = o.rib || {}, loose = typeof o.wide === 'function' ? o.wide : t => mix(off, o.wide ?? .014, ease(0, 1.4, t)), wide = t => max(loose(t), M.under('leg', t) + .004), f = new Field(), endY = end < 1 ? mix(R.thighL.y, R.shinL.y, end) : mix(R.shinL.y, R.footL.y, end - 1), F = folds(M, { elbow: 0, gather: .2, gatherY: top - .045, reach: .028, knee: end > 1 ? .3 : 0, stack: end > 1.6 ? o.stack ?? .4 : 0, stackY: endY + (w.cuff || 0), seed: 5 + (o.seed || 0), ...o.folds });
  trunk(f, R, b, { body: M.body, grow: y => max(off, M.under('trunk', y) + .004), to: top + .05, o: { cell: .022 } }); legs(f, R, b, { limb: M.kind.limb || 1, grow: wide, from: -.08, to: min(2.25, end + .25), n: 6, o: { cell: .02, k: .036 } }); if (o.more) o.more(f, { y01, endY }); f.bump = F.bump; f.rough = .006;
  const low = (x, y, z) => endY - y + (o.slant || 0) * z, waist = (x, y, z) => y - top - z * .04, band = { role: w.role ?? 2, stuff: w.stuff || 'rib' }, parts = o.parts ? o.parts({ low, waist, top, endY, y01 }) : []; if (w.waist) parts.push({ g: (x, y, z) => w.waist + waist(x, y, z), ...band }); if (w.cuff) parts.push({ g: (x, y, z) => w.cuff + low(x, y, z), ...band });
  if (o.tight) f.bump = (x, y, z) => { const e = F.bump(x, y, z), c = low(x, y, z) + (w.cuff || .03); return c > -.014 ? e * (1 - ease(-.014, .004, c)) + ease(-.014, .01, c) * o.tight : e; };
  M.cloth(f, { cuts: [{ g: waist, ...o.waistHem }, { g: low, ...o.cuffHem }], seams: o.noSeams ? [] : [(x, y, z) => (abs(x) > .05 && y < top ? z - R.thighL.z + .004 : 1)], parts, uv: uvLegs(M), panel: (x, y) => (y < R.hips.y - .045 ? 1 : 0), fold: F.fold, slot: o.slot || 'legs', stuff: o.stuff || 'cotton', role: o.role ?? 1, sew: o.sew ?? 2, thick: o.thick ?? .0042, wear: o.wear });
  M.cover((x, y, z) => max(low(x, y, z), waist(x, y, z), abs(x) - .24 * M.girth) + .02); M.layer('trunk', y => (off + .0045) * ease(top + .02, top - .005, y)); return { f, low, waist, top, endY, y01, slot: o.slot || 'legs' };
}

/* ---- Things sewn or pinned onto cloth ---- */
/* A patch that follows the cloth under it: pockets, badges, straps. shape(x, y, z): below 0 inside; up: how far it stands off. */
export function patch(M, f, shape, { up = .004, slot = 'top', role = 2, stuff = 'cotton', uv = uvTrunk(M), panel = null, thick = .003, only = null, sew = 1, cell = .0185, bone, from = 1, cuts = null, parts = [], glow = 0, line = false } = {}) {
  if (M.level > from) return null; const p = new Field(); p.list = f.list; const was = f.bump; p.bump = (x, y, z, d) => (was ? was(x, y, z, d) : 0) - up; p.rough = (f.rough || 0) + up;
  return M.cloth(p, { cuts: cuts || [{ g: shape, r: thick, deep: .001, line }], parts, coarse: cell, uv, panel, slot, role, stuff, sew, bone, glow, solid: false, only: only || ((x, y, z, h) => h > .035 || shape(x, y, z) < h * 1.8 + .004) });
}
// A band along an edge: from where g is 0 to wide metres inside it.
export const band = (M, f, g, wide, o = {}) => patch(M, f, (x, y, z) => max(g(x, y, z), -wide - g(x, y, z), o.also ? o.also(x, y, z) : -1), { ...o, cuts: [{ g, r: .0028, deep: .001 }, { g: (x, y, z) => -wide - g(x, y, z), r: .0028, deep: .001, two: true }, ...(o.also ? [{ g: o.also, r: .0028, deep: .001, sew: 0 }] : [])] });
// A button (or a rivet, a snap) on the cloth at x, y, seen from the front (or from the back: side -1).
export function button(M, f, x, y, { r = .009, slot = 'top', role = 3, stuff = 'plastic', kind = 'four', bone = 'body', side = 1, color, from = 0, glow = 0 } = {}) {
  if (M.level > from) return; const h = M.hit(f, [x, y, .5 * side], [0, 0, -side]); if (!h) return; const n = h.n, X = [n[2], 0, -n[0]], l = hypot(...X) || 1; X[0] /= l; X[2] /= l; const Y = [n[1] * X[2] - n[2] * X[1], n[2] * X[0] - n[0] * X[2], n[0] * X[1] - n[1] * X[0]];
  const prof = kind === 'rivet' ? [[0, .55], [.62, .44], [1, 0]] : kind === 'snap' ? [[0, .34], [.42, .34], [.56, .2], [.82, .42], [1.04, 0]] : [[0, .16], [.54, .18], [.72, .44], [.9, .44], [1.02, 0]], all = [K.move(K.lathe(prof.map(([a, b]) => [a * r, b * r]).reverse(), 12), { turn: [PI / 2, 0, 0] })], at = h.at;
  if (kind === 'four') for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) all.push(K.move(K.lathe([[.13 * r, .0], [.13 * r, .04 * r], [0, .04 * r]], 5), { turn: [PI / 2, 0, 0], at: [a * r * .23, b * r * .23, .15 * r] })); M.put('wear', K.move(K.join(...all), { basis: [X, Y, n], at }), { slot, role, stuff, color, sew: 0, lay: 1, glow, from, bone: function () { this.bone(bone, ...at); } });
}
export const buttons = (M, f, ys, o = {}) => ys.forEach(y => button(M, f, o.x || 0, y, o));
// A line of points on the front of a field, following its shape: placket edges, zips, cords. pts: [x, y] pairs; up: off the cloth.
export const onto = (M, f, pts, up = .002, side = 1) => pts.map(([x, y, r]) => { const h = M.hit(f, [x, y, .5 * side], [0, 0, -side]); return h ? [h.at[0] + h.n[0] * up, h.at[1] + h.n[1] * up, h.at[2] + h.n[2] * up, r] : null; }).filter(Boolean);
export const cord = (M, pts, o = {}) => { if (M.level > (o.from ?? 0) || pts.length < 2) return; M.put('wear', K.tube(K.curve(pts, o.steps || 3, o.closed), o.sides || 6, { closed: !!o.closed, up: o.up || [0, 0, 1], section: o.section }), { slot: o.slot || 'top', role: o.role ?? 3, stuff: o.stuff || 'cotton', color: o.color, sew: 0, bone: o.bone || 'body', glow: o.glow }); };
// A box with round corners, flat: how far a point is outside it.
export const inside = (x, y, w, h, r) => { const a = abs(x) - w + r, b = abs(y) - h + r; return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - r; };
export { along, down, trunk, arms, legs, K, Field, clamp, mix, ease, noise, TAU };
