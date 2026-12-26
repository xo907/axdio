/* Where land and fresh water meet: the ground comes down over some metres, goes on under the water at the same gentle slope
   and only then gets deep. So the edge of the water is a smooth line, whatever the grid. Calm rivers get such banks too;
   gorges, falls and springs stay as they are, and so does all that lies under places and roads: there the slope starts at their edge. */
import { R, V3, clamp, lerp, step3, tangent } from '/web/app/planet/core/math.js';
import { noise } from './noise.mjs';
import { Line, smax } from './design.mjs';
import { around, along, outside } from './water.mjs';
const { min, max, hypot } = Math;

const DRAWN = 1.05;                                                                                              // the page draws a lake's water as a disc of 1.12 r: the land has to begin before that
export function shores(grid, { h, water, wet, places, roads, lakes, rivers }) {
  const { canon, off } = grid, sea = new Map(), v = new V3(), t1 = new V3(), t2 = new V3();
  // What one water asks of a sample s metres from its edge (below 0: under water), level lv. Under water the deepest counts, so
  // they stay open where they meet; on land the highest, so nothing runs out. wide: how far the slope reaches; room: how far the
  // ground has to stay above the water (all: over any hole); calm: 0 to 1; half: half the width of a river, 0 for a lake.
  const ask = (L, s, lv, x, y, z, { wide, room, all: over, calm = 1, half = 0 }) => {
    let o = sea.get(L); if (!o) sea.set(L, o = { top: 1e9, low: 1e9, high: 1e9, dry: -1e9, rim: -1e9, calm: 1, s: 1e9, lv: 0, half: 0 }); const g = h[L], beach = step3(-.25, .3, noise(x / 13, y / 13 + 5, z / 13));
    if (s > 0) { const up = lv + lerp(.36, .17, beach) * s + .045 * s * s, dry = lv + min(.16 * s, .32) + .1 * step3(2, 5, s) * noise(x / 4, y / 4, z / 4); o.high = min(o.high, max(up, lerp(up, g, step3(wide * .5, wide, s)))); o.dry = max(o.dry, over ? dry : lerp(dry, min(dry, g), max(step3(room, room + 4, s), step3(2, 4, dry - g)))); }
    else { const d = -s; o.top = min(o.top, lv - min(.5, .15 * d)); o.low = min(o.low, lv - lerp(.32, .19, beach) * d - .16 * max(0, d - 1.5) ** 2); if (half && lv > o.rim - .45) o.rim = -1e9; }
    o.calm = min(o.calm, lerp(calm, 1, step3(2, 7, s))); if (s < o.s) { o.s = s; o.lv = lv; o.half = half; } return o;
  };
  for (const { d, r, level } of lakes) {
    const cx = d.x * R, cy = d.y * R, cz = d.z * R, e = (x, y, z) => outside(hypot(x - cx, y - cy, z - cz), r, x, y, z);
    around(grid, d, r * 2.2 + 12, (L, q, x, y, z) => {
      const was = e(x, y, z); if (was > 14 && q > r * DRAWN + 14) return; tangent(t1.set(.3, .5, .8), v.set(x / R, y / R, z / R)); t2.crossVectors(v, t1);
      const slope = hypot(...[t1, t2].map(t => (e(x + t.x * .5, y + t.y * .5, z + t.z * .5) - e(x - t.x * .5, y - t.y * .5, z - t.z * .5)))), s = smax(was / clamp(slope, .6, 2), q - r * (DRAWN - .03 + .03 * noise(x / 9, y / 9, z / 9)), 1.5), wide = 7.5 + 2 * noise(x / 19, y / 19 + 3, z / 19);
      if (s < wide || was < 3) { const o = ask(L, s, level, x, y, z, { wide, room: was < 3 ? 1e3 : 4, all: was < 1 }); if (s > 0 && q < r * 1.12 + .6) o.rim = level + min(.1, .2 * s); }
    });
  }
  for (const { w, pts } of rivers) {
    // How calm it is along the way, on both sides: not where it drops, springs or has high walls.
    const n = pts.length, long = [0]; for (let i = 1; i < n; i++) long.push(long[i - 1] + pts[i][0].distanceTo(pts[i - 1][0]) * R); const lake = grid.at(water, pts[0][0]) > grid.at(h, pts[0][0]) + .6;
    const calm = pts.map((p, i) => { const a = pts[max(0, i - 1)][0], b = pts[min(n - 1, i + 1)][0]; t1.copy(b).sub(a).normalize(); t2.crossVectors(p[0], t1).normalize(); let drop = 0; for (let j = max(0, i - 3); j <= min(n - 1, i + 3); j++) drop = max(drop, pts[j][3]); const k = (1 - step3(.05, .13, drop)) * (lake ? 1 : step3(4, 14, long[i])); return [1, -1].map(s => k * (1 - step3(2.2, 4.5, grid.at(h, v.copy(p[0]).addScaledVector(t2, s * (p[2] / 2 + 5) / R).normalize()) - p[1]))); });
    const even = i => [0, 1].map(s => { let a = 0, k = 0; for (let j = max(0, i - 2); j <= min(n - 1, i + 2); j++) { a += calm[j][s]; k++; } return a / k; }), line = new Line(pts.map((p, i) => [...p, ...even(i)]), 1e9);
    along(grid, line, 15, (L, d, l, x, y, z) => {
      const half = l.o[1] / 2 * (1 + .3 * noise(x / 10, y / 10, z / 10)), s = d - half, wide = 6 + 1.6 * noise(x / 15, y / 15 + 3, z / 15); if (s > wide || (s > 0 && l.o[0] < .3 && h[L] < .1)) return;
      const i = l.near, a = l.pts[i][0], b = l.pts[i + 1][0], side = v.crossVectors(a, b).dot(t1.set(x, y, z)); ask(L, s, l.o[0], x, y, z, { wide, room: max(3, w * .85 - half + .6), calm: lerp(l.o[4], l.o[3], step3(-1, 1, side / v.length())), half });
    });
  }
  // The edges of places and roads: the ground beside them falls off no steeper than about 16 degrees, and so on into the water.
  // Where they lie high over it, on a bank or a wall, only nothing is taken from under them. A road is dry over its whole width.
  const fixed = new Set(), held = new Map(), hold = (L, high, d, road) => {
    const o = sea.get(L); if (!o) return; const up = high - o.lv, soft = 1 - step3(1.6, 2.6, up), low = .3 * d * d / (d + .6) - up; let e = o.lv - low - .8 * max(0, low - .45) ** 2; if (o.half && (road ? o.s < 0 : o.s < -o.half * .5)) e = -1e9;
    held.set(L, max(held.get(L) ?? -1e9, lerp(min(h[L], high - .8 * d), e, soft)));
  };
  const open = o => o && o.half && o.s < -.6 * max(0, o.half - 1.2);                                              // the bed of a river: nothing is ever filled in there
  for (const p of places) around(grid, p.d, p.r + 14, (L, q) => { if (q < p.r + 1.3) fixed.add(L); else hold(L, p.h, q - p.r - 1.3); });
  for (const { pts, w } of roads) { const line = new Line(pts.map(d => { const g = grid.at(h, d); return [d, g, g > grid.at(water, d) ? 1 : 0]; }), 1e9); along(grid, line, w / 2 + 9, (L, d, l) => { const e = d - w / 2 - .5, dry = l.o[1] > .99; if (e < 0) { fixed.add(L); if (dry && h[L] < water[L] - .05 && !open(sea.get(L))) h[L] = l.o[0]; } else if (dry) hold(L, l.o[0], e, true); }); }
  const done = []; for (const [L, o] of sea) { if (fixed.has(L)) continue; const g = h[L], n = o.low < 1e8 ? min(max(g, o.low), o.top) : max(min(g, o.high), o.dry); o.most = open(o) ? g : 1e9; done.push([L, min(o.most, max(o.rim, lerp(g, smax(n, held.get(L) ?? -1e9, .2), o.calm)))]); }
  for (const [L, n] of done) h[L] = n; for (let t = 0; t < 2; t++) for (const [L] of done) { const o = sea.get(L); let s = 0; for (const k of off) s += h[canon[L + k]]; h[L] = min(o.most, max(o.rim, lerp(h[L], s / 8, .3 * o.calm))); }
  // Mud and pebbles lie as far up as the ground is less than about half a metre over the water.
  for (const [L] of done) { const o = sea.get(L); grid.dir(L, v).multiplyScalar(R); wet[L] = lerp(wet[L], 1 - step3(.2, .62, h[L] - o.lv + .16 * noise(v.x / 2.6, v.y / 2.6, v.z / 2.6)), o.calm); }
  grid.sync(h); grid.sync(wet); return done.length;
}
