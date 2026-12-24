/* Axdio — The planet: the skeleton every character has.
   Someone stands at 0,0,0 with y up and looks along +z, so their own left hand is at +x (names ending in L) and the
   right one at -x (R). In the rest pose the arms hang 45 degrees out from the body and every bone's own axes are the
   character's, so a pose is simply how far each bone turns from there: rotation (x, y, z) = 0 is the rest pose.
   Lengths are metres for an average build, 1.5 tall; bones(shape) makes them for anyone. */
import * as T from '/web/app/planet/lib/three.js';

// name: [parent, x, y, z] (from its parent, at rest). Left ones only: the right ones are their mirror image.
const SPINE = { root: [null, 0, 0, 0], hips: ['root', 0, .47, 0], spine: ['hips', 0, .09, .004], chest: ['spine', 0, .13, .002], neck: ['chest', 0, .155, -.006], head: ['neck', 0, .055, .006] };
const H = Math.SQRT1_2;
const SIDE = {
  clav: ['chest', .035, .105, 0], arm: ['clav', .095, 0, 0], fore: ['arm', .155 * H, -.155 * H, 0], hand: ['fore', .15 * H, -.15 * H, 0], fingers: ['hand', .055 * H, -.055 * H, .004], thumb: ['hand', .012, -.012, .032],
  thigh: ['hips', .082, -.035, 0], shin: ['thigh', .004, -.185, .004], foot: ['shin', 0, -.185, -.004], toe: ['foot', 0, -.04, .085],
  ear: ['head', .2, .5, 0], ear2: ['ear', .03, .13, 0],                                   // where they sit depends on who it is (body.js moves them)
  tress: ['head', .3, .22, -.06], tress2: ['tress', .02, -.13, 0], wing: ['chest', .06, .06, -.12], wing2: ['wing', .24, .06, -.03],
};
const LOOSE = { tail: ['hips', 0, .01, -.11], tail2: ['tail', 0, .05, -.12], tail3: ['tail2', 0, .08, -.1], tail4: ['tail3', 0, .1, -.05], mane: ['head', 0, .16, -.27], mane2: ['mane', 0, -.14, -.03], mane3: ['mane2', 0, -.15, 0],
  cape: ['chest', 0, .1, -.12], cape2: ['cape', 0, -.18, -.03], cape3: ['cape2', 0, -.18, -.02], scarf: ['chest', .06, .1, .13], scarf2: ['scarf', 0, -.13, .02], skirt: ['hips', 0, -.02, 0], pack: ['chest', 0, 0, -.13] };

export const LIST = [];                                    // [name, parent, x, y, z], parents first
for (const [n, a] of Object.entries(SPINE)) LIST.push([n, ...a]);
for (const [n, [p, x, y, z]] of Object.entries(SIDE)) for (const [s, k] of [['L', 1], ['R', -1]]) LIST.push([n + s, SPINE[p] ? p : p + s, x * k, y, z]);
for (const [n, a] of Object.entries(LOOSE)) LIST.push([n, ...a]);
export const NAMES = LIST.map(b => b[0]), INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i]));

/* How someone is built: every number 0 is average, -1 and 1 as far as it goes.
   tall, legs (their share of the height), arms, wide (shoulders and hips apart), head (its size), neck. */
export const SHAPE = { tall: 0, legs: 0, arms: 0, wide: 0, head: 0, neck: 0 };
export function bones(shape = {}, more = {}) {
  const s = { ...SHAPE, ...shape }, tall = 1 + s.tall * .16, leg = 1 + s.legs * .22, trunk = 1 - s.legs * .1, arm = 1 + s.arms * .16 + s.legs * .05, wide = 1 + s.wide * .2;
  return LIST.map(([n, p, x, y, z]) => {
    let k = [1, 1, 1]; if (/^(thigh|shin)/.test(n) || n === 'hips') k = [1, leg, 1]; else if (/^(spine|chest)$/.test(n)) k = [1, trunk, 1]; else if (/^(fore|hand)[LR]$/.test(n)) k = [arm, arm, 1]; else if (/^neck$|^head$/.test(n)) k = [1, trunk * (n === 'head' ? 1 + s.neck * .5 : 1), 1];
    if (/^(clav|arm|thigh)[LR]$/.test(n)) k = [wide, k[1], 1];
    const m = more[n] || [x * k[0], y * k[1], z * k[2]];
    return { name: n, parent: p, x: m[0] * tall, y: m[1] * tall, z: m[2] * tall };
  });
}
export const headSize = shape => (1 + ((shape || {}).head || 0) * .18) * (1 + ((shape || {}).tall || 0) * .1);        // the head grows by itself: a tall one isn't a giant
// The skeleton for three.js, and where each bone is at rest (from the feet).
export function skeleton(shape, more) {
  const list = bones(shape, more), by = {}, rest = {};
  const all = list.map(b => { const o = by[b.name] = new T.Bone(); o.name = b.name; o.position.set(b.x, b.y, b.z); if (b.parent) by[b.parent].add(o); const q = b.parent ? rest[b.parent] : { x: 0, y: 0, z: 0 }; rest[b.name] = { x: q.x + b.x, y: q.y + b.y, z: q.z + b.z }; return o; });
  all[0].updateMatrixWorld(true); return { bones: all, by, rest, skeleton: new T.Skeleton(all) };
}
