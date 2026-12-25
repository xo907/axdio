/* Groove Town's plan, shared by the files that build it (places/town*.mjs): PLAN: houses on the square by name, polar(), at() a house's kit,
   rooms(): floor, ceiling, walls to bump into for a house one can enter. Angles in degrees round the Turntable: 0 is towards the sea (z), 90 towards the south (x). */
import { S, block, panel, rect } from './base.mjs';
const { sin, cos, PI } = Math;
export const RAD = PI / 180, polar = (deg, r) => [sin(deg * RAD) * r, cos(deg * RAD) * r];
// a: where on the ring, r: how far its front is from the middle, w: wide, d: deep, base: height of its floor.
export const PLAN = {
  pocket: { a: 32, r: 18, w: 9, d: 7, base: .17 }, bakery: { a: 57.6, r: 18, w: 6.4, d: 5.6, base: .17 }, post: { a: 104, r: 18, w: 6.4, d: 5.4, base: .34 }, records: { a: 152.5, r: 18, w: 8.6, d: 6.8, base: .17 },
  hall: { a: 191, r: 18.2, w: 6.6, d: 6.4, base: .5 }, tower: { a: 208.6, r: 17.6, w: 4.4, d: 4.4, base: .3 }, cafe: { a: 231.5, r: 18, w: 8, d: 6.6, base: .17 }, maker: { a: 269, r: 18, w: 8, d: 6.8, base: .17 }, threads: { a: 297, r: 18, w: 5.6, d: 5.4, base: .34 }, radio: { a: 315, r: 18, w: 5.4, d: 5, base: .34 },
};
export const at = (k, name) => { const h = PLAN[name], [x, z] = polar(h.a, h.r + h.d / 2); return k.at(x, z, (h.a + 180) * RAD, 0); };
/* What's needed so that people can walk in: kit in the house's middle; h: { w, d, base }; high: the room's height; gaps: [[side, from, to]] doorways in metres along the wall ('front', 'back': x; 'left', 'right': z). */
export function rooms(k, { w, d, base = .17 }, { high = 2.9, gaps = [], thick = .26, floor = ['planks', '#9a6a42'], ceiling = '#e6d8be', beams = '#6b452d', step = true } = {}) {
  k.add(floor[0], floor[1], block(w - .3, .1, d - .3, { r: 0, grain: 'z', open: '-y' }), { y: base - .1 + .004, by: 'uv', inside: true, open: .6 }); k.solid({ box: [0, 0, w / 2, d / 2, 0], y: [-.3, base + .004] });
  k.add('plaster', ceiling, block(w - .3, .06, d - .3, { r: 0, open: '+y' }), { y: base + high - .02, inside: true, open: .5 }); k.add('planks', beams, S.join([-.36, -.12, .12, .36].map(t => S.move(block(.16, .18, d - .34, { r: .02, grain: 'z', open: '+y' }), t * w, 0, 0))), { y: base + high - .2, by: 'uv', inside: true, open: .55 });
  const put = (s, a, b, y0 = -.3, y1 = base + high) => { if (b - a < .05) return; const m = (a + b) / 2, l = (b - a) / 2; k.solid({ box: s === 'front' ? [m, d / 2 - thick / 2, l, thick / 2, 0] : s === 'back' ? [m, -d / 2 + thick / 2, l, thick / 2, 0] : s === 'left' ? [w / 2 - thick / 2, m, thick / 2, l, 0] : [-w / 2 + thick / 2, m, thick / 2, l, 0], y: [y0, y1] }); };
  for (const s of ['front', 'back', 'left', 'right']) { const half = (s === 'front' || s === 'back' ? w : d) / 2, list = gaps.filter(g => g[0] === s).sort((a, b) => a[1] - b[1]); let from = -half; for (const [, a, b, top = 2.3] of list) { put(s, from, a); put(s, a, b, base + top, base + high); from = b; } put(s, from, half); }
  k.solid({ box: [0, 0, w / 2, d / 2, 0], y: [base + high - .02, base + high + .2] }); if (step) for (const [s, a, b] of gaps) if (s === 'front') { const m = (a + b) / 2; k.add('ashlar', '#b9ae9c', block(b - a + .5, base + .2, .42, { r: .035 }), { x: m, y: -.2, z: d / 2 + .12, wear: .25 }); k.solid({ box: [m, d / 2 + .12, (b - a) / 2 + .25, .21, 0], y: [-.2, base] }); } return k;
}
export const board = (k, w, h, text, { colour = '#3a2c22', ink = '#f4e6c8', what = 'painted', frame = '#cf9f4c', font = 'round', thick = .05, size = .7, back = false } = {}) => { k.add(what, colour, panel(rect(0, -h / 2, w, h), thick, { r: .012, back }), { by: 'uv', wear: .3 }); if (frame) k.add('wood', frame, panel(rect(0, -h / 2 - .03, w + .06, h + .06), thick + .012, { holes: [rect(0, -h / 2 + .035, w - .07, h - .07)], r: .01 }), { by: 'uv', small: h < .6 }); if (text) { k.sign(text, 0, 0, thick + .004, 0, w * .92, h * size, { ink, font }); if (back) k.sign(text, 0, 0, -.004, PI, w * .92, h * size, { ink, font }); } return k; };
