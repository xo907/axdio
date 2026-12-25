/* Axdio — The planet: the skeleton every character has, for three.js. The bones themselves (names, lengths, rest pose, what
   the axes mean) are in bones.js. */
import * as T from '/web/app/planet/lib/three.js';
import { bones, resting } from '/web/app/planet/people/bones.js';
export { LIST, NAMES, INDEX, SHAPE, bones, headSize, resting } from '/web/app/planet/people/bones.js';

// Where each bone is at rest is from the feet.
export function skeleton(shape, more) {
  const list = bones(shape, more), by = {}, rest = resting(list);
  const all = list.map(b => { const o = by[b.name] = new T.Bone(); o.name = b.name; o.position.set(b.x, b.y, b.z); if (b.parent) by[b.parent].add(o); return o; });
  all[0].updateMatrixWorld(true); return { bones: all, by, rest, skeleton: new T.Skeleton(all) };
}
