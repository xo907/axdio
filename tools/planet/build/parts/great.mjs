/* Parts of the great instruments (places/horn, light, drum ...): ways up (climb(): stairs along any line, round a tower or up a slope; landing(): a platform), railing(), rivets(), rope(), strut(). */
import { V, S, T, Net, block, bar, rail, panel, disc, skin, spin, drum, orb, many, atan2 } from './base.mjs'; import { IRON, BRASS, WOOD } from './house.mjs';
const { sin, cos, PI, min, max, abs, hypot, round, ceil, floor } = Math;
export const RAD = PI / 180;
/* Points at even steps along a line: pts [[x, y, z], ...] (a smooth curve through them) -> n + 1 points [x, y, z], and how long it is. */
export const even = (pts, n) => { const c = new T.CatmullRomCurve3(pts.map(p => V(...p)), false, 'centripetal'); c.arcLengthDivisions = 400; return Object.assign(Array.from({ length: n + 1 }, (_, i) => c.getPointAt(i / n).toArray()), { long: c.getLength() }); };
/* Small domes: list [[x, y, z, nx, ny, nz], ...], r wide. */
export const rivets = (list, r = .05, sides = 6) => S.join(list.map(([x, y, z, a, b, c]) => spin([[r, 0], [r * .8, r * .5], [0, r * .75]], sides, { edge: 3 }).applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), V(a, b, c).normalize())).translate(x, y, z)));
/* A round rod from a to b. */
export const strut = (a, b, r = .06, r1 = r, sides = 8) => { const p = V(...a), q = V(...b), l = p.distanceTo(q); return S.lathe([[r, 0], [r1, l]], { sides }).applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0, 1, 0), q.sub(p).normalize())).translate(p.x, p.y, p.z); };
/* A rail along points [x, y, z] (where people walk): posts, a round handrail, lines or bars below it. h: how high; each: metres between posts; solid: one can't walk through it. bars: 'rods' | 'bars'; sharp: straight from point to point instead of a smooth line. */
export function railing(k, pts, o = {}) {
  if (o.sharp) { const { sharp, ...q } = o; for (let i = 0; i + 1 < pts.length; i++) railing(k, [pts[i], pts[i].map((v, j) => (v + pts[i + 1][j]) / 2), pts[i + 1]], q); return k; }
  const { h = .95, each = 1.1, r = .035, colour = BRASS, what = 'brass', post = what, postc = colour, bars = 'rods', solid = true, ball = true, lift = 0, closed = false } = o;
  const c = new T.CatmullRomCurve3(pts.map(p => V(p[0], p[1] + lift, p[2])), closed, 'centripetal'), l = c.getLength(), n = max(1, round(l / each)), P = Array.from({ length: n + (closed ? 0 : 1) }, (_, i) => c.getPointAt(i / n)), fine = Array.from({ length: max(2, ceil(l / .32)) + 1 }, (_, i, a) => c.getPointAt(i / max(2, ceil(l / .32)))), up = y => fine.map(p => [p.x, p.y + y, p.z]);
  k.add(what, colour, S.tube(up(h), r, { sides: 6, steps: fine.length - 1 }), { by: 'uv', wear: .15 });
  k.add(post, postc, S.join(P.map(p => S.move(spin([[r * 1.9, 0], [r * 1.2, .05], [r * .8, .1], [r * .8, h * .55], [r * 1.25, h * .6], [r * .8, h * .65], [r * .8, h]], 6, { edge: .8 }), p.x, p.y, p.z))), { wear: .15 });
  if (ball) k.add(what, colour, S.join(P.filter((_, i) => i === 0 || i === P.length - 1 || i % 4 === 0).map(p => S.move(orb(r * 2.1, 8, 5), p.x, p.y + h + r * 1.4, p.z))), {});
  if (bars === 'rods') k.add(what, colour, S.join([.32, .62].map(t => S.tube(up(h * t), r * .42, { sides: 4, steps: fine.length - 1 }))), { small: true });
  if (bars === 'bars') k.add(what, colour, S.join(Array.from({ length: round(l / .16) }, (_, i, a) => { const p = c.getPointAt((i + .5) / a.length); return S.move(spin([[r * .42, .04], [r * .42, h - .02]], 4), p.x, p.y, p.z); })), { small: true });
  if (solid) for (let i = 0; i < n; i++) { const a = c.getPointAt(i / n), b = c.getPointAt((i + 1) / n % (closed ? 1 : 1.0001)), d = hypot(b.x - a.x, b.z - a.z); k.solid({ box: [(a.x + b.x) / 2, (a.z + b.z) / 2, .05, d / 2 + .03, atan2(b.x - a.x, b.z - a.z)], y: [min(a.y, b.y) - .1, max(a.y, b.y) + h], top: false, see: true }); }
  return k;
}
/* Stairs along a line that goes up: pts [[x, y, z], ...] (the middle of the steps' upper sides), w wide (a number, or f(t)). rise: about how high a step is; string: how high the boards at its sides are;
   left, right: whether there's a railing there (as one goes up); its look: rails {...} as in railing(). Gives back the middle line. */
export function climb(k, pts, w = 1.2, { rise = .18, what = 'planks', colour = ['#a8703f', '#9d6638', '#b27a48'], edge = '#7a5236', edgew = 'planks', string = .3, thick = .06, left = true, right = true, rails = {}, every = 1.4, solid = true, over = .035 } = {}) {
  const line = even(pts, 160), c = new T.CatmullRomCurve3(line.map(p => V(...p))), y0 = line[0][1], y1 = line.at(-1)[1], n = max(1, round((y1 - y0) / rise)), wide = typeof w === 'function' ? w : () => w;
  const find = y => { let i = 1; while (i < 160 && line[i][1] < y) i++; const a = line[i - 1], b = line[i], f = min(1, max(0, (y - a[1]) / (b[1] - a[1] || 1))); return [a[0] + (b[0] - a[0]) * f, y, a[2] + (b[2] - a[2]) * f, (i - 1 + f) / 160]; }, side = (t, s) => { const a = line[max(0, floor(t * 160 - .5))], b = line[min(160, ceil(t * 160 + .5))], dx = b[0] - a[0], dz = b[2] - a[2], l = hypot(dx, dz) || 1; return [dz / l * s, -dx / l * s]; };       // s 1: to the left of the way up
  const steps = []; for (let i = 0; i < n; i++) { const a = find(y0 + (y1 - y0) * i / n), b = find(y0 + (y1 - y0) * (i + 1) / n), y = y0 + (y1 - y0) * (i + 1) / n, run = hypot(b[0] - a[0], b[2] - a[2]), t = (a[3] + b[3]) / 2, turn = atan2(b[0] - a[0], b[2] - a[2]); steps.push([(a[0] + b[0]) / 2, y, (a[2] + b[2]) / 2, turn, max(.2, run + over), wide(t)]); }
  for (const [x, y, z, turn, deep, wd] of steps) k.add(what, colour, block(wd, thick, deep, { r: .012, grain: 'x' }), { x, y: y - thick, z, turn: turn + (k.rand() - .5) * .02, by: 'uv', wear: .3 });
  const M = max(6, ceil(line.length / 5)), path = (s, off, dy) => Array.from({ length: M + 1 }, (_, i) => { const t = i / M, p = c.getPoint(t), [x, z] = side(t, s), q = wide(t) / 2 + off; return [p.x + x * q, p.y + dy, p.z + z * q]; });
  if (string) k.add(edgew, edge, S.join([1, -1].map(s => rail(path(s, .02, -string * .28), .055, string))), { by: 'uv', wear: .2 });
  for (const [s, yes] of [[1, left], [-1, right]]) if (yes) railing(k, path(s, .02, string * .2), { h: .95 - string * .2, ...rails, ...(typeof yes === 'object' ? yes : {}) });
  if (solid) { const m = max(1, ceil(even(pts, 20).long / every)); for (let i = 0; i < m; i++) { const a = c.getPoint(i / m), b = c.getPoint((i + 1) / m), d = hypot(b.x - a.x, b.z - a.z); k.solid({ ramp: [(a.x + b.x) / 2, (a.z + b.z) / 2, wide((i + .5) / m) / 2 + .05, d / 2 + .06, atan2(b.x - a.x, b.z - a.z)], y: [a.y - .02, b.y + .02] }); } }
  return line;
}
/* A floor of boards: outline [[x, z], ...], its upper side at y, boards along `along` (degrees). beams: a rim of boards round it. solid: boxes [[x, z, half w, half d, turn], ...] to stand on (its bounding box if left out). */
export function landing(k, outline, y, { thick = .09, what = 'planks', colour = '#a8703f', along = 0, rim = .22, edge = '#7a5236', solid = null, wear = .3 } = {}) {
  const c = cos(along * RAD), s = sin(along * RAD), p = outline.map(([x, z]) => [x * c - z * s, -(x * s + z * c)]); k.add(what, colour, S.turn(panel(p, thick, { r: .012, back: true }), 0, -PI / 2), { y: y - thick, turn: along * RAD, by: 'uv', wear });
  if (rim) { const q = [...outline, outline[0], outline[1]].map(([x, z]) => [x, y - thick - rim / 2 + .02, z]); for (let i = 0; i < outline.length; i++) k.add(what, edge, bar(q[i], q[i + 1], .07, rim), { by: 'uv', wear: .15 }); }
  const xs = outline.map(q => q[0]), zs = outline.map(q => q[1]); for (const b of solid || [[(min(...xs) + max(...xs)) / 2, (min(...zs) + max(...zs)) / 2, (max(...xs) - min(...xs)) / 2, (max(...zs) - min(...zs)) / 2, 0]]) k.solid({ box: b, y: [y - thick - rim * .5, y] });
  return k;
}
export { V, S, T, Net, block, bar, rail, panel, disc, skin, spin, drum, orb, many, IRON, BRASS, WOOD };
