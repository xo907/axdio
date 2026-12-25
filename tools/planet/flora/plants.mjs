/* Every plant: how it's made. group: the file it comes in; make(seed) gives its versions, fine to coarse. */
import { rng, clamp, step3 } from '/web/app/planet/core/math.js';
import { broad, dome } from './trees.mjs'; import { v, noise } from './grow.mjs'; import { needle, palm, fern, clump } from './small.mjs';
const { sin, cos, PI, max, min } = Math, TAU = PI * 2;
export const PLANTS = {
  oak: { group: 'meadow', seeds: [11, 24, 37], make(seed) {
    const r = rng(seed), H = 14.5 + r() * 2.5, W = 8.2 + r() * 1.2, a = r() * TAU, fork = 2.9 + r() * .7, limb = (i, n) => { const b = a + (i + (r() - .5) * .4) / n * TAU, l = W * (.42 + r() * .12), h = fork + 1.6 + r() * 1.6; return [[cos(b) * .15, fork - .3 + r() * .5, sin(b) * .15, .3], [cos(b) * l * .4, fork + .9 + r() * .3, sin(b) * l * .4, .22], [cos(b + .25) * l * .75, h - .2, sin(b + .25) * l * .75, .17], [cos(b + .1) * l, h + .9, sin(b + .1) * l, .13]]; };
    const lean = [(r() - .5) * .8, (r() - .5) * .8], trunk = [[[0, -1, 0, .7], [0, .4, 0, .66], [lean[0] * .4, fork * .55, lean[1] * .4, .56], [lean[0], fork, lean[1], .5], [lean[0] * 1.4, fork + 2, lean[1] * 1.4, .34], [lean[0], fork + 4.4, lean[1], .24]], ...[0, 1, 2, 3].map(i => limb(i, 4))];
    return broad({ seed, trunk, lobes: dome(r, { h: H, wide: W, low: 3.4, top: 2, rings: [[6, .66, .7], [9, .97, .36]], size: .33, flat: .74 }), many: 3000, base: .62, tip: .011, step: .44, reach: 4.5, kill: .9, bark: 'oakbark', leaf: 'oak', pics: ['a', 'b', 'c'], cards: [2300, 1000, 250], scale: [1.05, 1.5, 1.12], sit: { along: .55, out: .7, up: .25, wild: .45 }, roots: { n: 6, high: .75, far: .6 }, moss: (big, y, n) => (big > .3 ? step3(1.6, -.1, y) * .85 : 0) + max(0, n.y - .2) * .9 * step3(.05, .2, big) });
  } },
  /* The giants of the forest: a straight grey trunk like a pillar on spread, mossy roots, the crown high up and wide. */
  giant: { group: 'forest', seeds: [5, 18, 42], make(seed) {
    const r = rng(seed), H = 29 + r() * 5, W = 9.5 + r() * 1.5, a = r() * TAU, fork = 10 + r() * 3, lean = [(r() - .5) * 1.6, (r() - .5) * 1.6], limb = i => { const b = a + (i + (r() - .5) * .5) / 5 * TAU, l = W * (.4 + r() * .16), h = fork + 4.5 + r() * 5, y = fork - 1.5 + r() * 4; return [[lean[0] * .8, y, lean[1] * .8, .34], [lean[0] + cos(b) * l * .35, y + 2.4, lean[1] + sin(b) * l * .35, .26], [lean[0] + cos(b + .2) * l * .75, h - .8, lean[1] + sin(b + .2) * l * .75, .19], [lean[0] + cos(b) * l, h + 1.4, lean[1] + sin(b) * l, .13]]; };
    const trunk = [[[0, -1.6, 0, 1.15], [0, .5, 0, 1.05], [lean[0] * .25, 4, lean[1] * .25, .86], [lean[0] * .6, fork * .7, lean[1] * .6, .74], [lean[0], fork + 2, lean[1], .6], [lean[0] * 1.3, fork + 8, lean[1] * 1.3, .4], [lean[0], H * .82, lean[1], .2]], ...[0, 1, 2, 3, 4].map(limb)];
    return broad({ seed, trunk, lobes: dome(r, { h: H, wide: W, low: fork + 1, top: 2, rings: [[5, .5, .8], [8, .78, .52], [8, .95, .2]], size: .34, flat: .7 }), many: 3000, base: 1.05, tip: .013, step: .6, reach: 6, kill: 1.25, bark: 'beechbark', barkSize: 2.2, leaf: 'beech', pics: ['a', 'b', 'c'], cards: [2100, 900, 260], scale: [1.55, 2.25, 1.62], sit: { along: .6, out: .7, up: .15, wild: .4, sky: .75 }, roots: { n: 7, high: 1.25, far: 1.25 }, cell: .8, dense: .5, moss: (big, y, n) => (big > .4 ? step3(4.2, -.4, y) * 1.1 : 0) + max(0, n.y - .1) * 1.1 * step3(.06, .25, big) });
  } },
  /* Young beeches between them. */
  young: { group: 'forest', seeds: [3, 9], make(seed) {
    const r = rng(seed), H = 8.5 + r() * 2.5, W = 3 + r() * .7, lean = [(r() - .5) * 1.4, (r() - .5) * 1.4], trunk = [[[0, -.6, 0, .13], [0, .3, 0, .12], [lean[0] * .5, H * .35, lean[1] * .5, .095], [lean[0], H * .65, lean[1], .06], [lean[0] * 1.1, H * .9, lean[1] * 1.1, .03]]];
    return broad({ seed, trunk, lobes: dome(r, { h: H, wide: W, low: 1.7, top: 1, rings: [[4, .45, .78], [5, .75, .5], [5, .95, .2]], size: .42, flat: .75, off: [lean[0] * .7, lean[1] * .7] }), many: 900, base: .125, tip: .008, step: .34, reach: 3, kill: .65, bark: 'beechbark', barkSize: 2.2, leaf: 'beech', pics: ['a', 'b', 'c'], cards: [620, 260, 90], scale: [1.05, 1.55, 1.05], sit: { along: .75, out: .55, up: .05, wild: .35, sky: 1.1 }, roots: { n: 5, high: .3, far: .5 }, dense: .6, thinner: .5, moss: (big, y) => (big > .07 ? step3(1.2, -.1, y) * .8 : 0) });
  } },
  /* ---- Peaks and snow ---- */
  fir: { group: 'peaks', seeds: [4, 13, 21], make(seed) { const r = rng(seed); return needle({ seed, high: 17 + r() * 5, wide: 3.4 + r() * .7, low: 1.3, base: .34, bark: 'pinebark', leaf: 'fir', gap: .52, many: 7, droop: [-.32, .55], sag: .26, tint: [.86, .95, .92], roots: .6 }); } },
  larch: { group: 'peaks', seeds: [6, 17], make(seed) { const r = rng(seed); return needle({ seed, high: 14 + r() * 4, wide: 3 + r() * .5, low: 2.4, base: .27, bark: 'pinebark', leaf: 'fir', gap: .66, many: 5, droop: [-.12, .5], sag: .14, lift: .22, gaps: .16, tint: [1.32, 1.42, .8], each: 1.1, full: t => (1 - t) ** .75 * min(1, .6 + t * 2.4) }); } },
  dwarf: { group: 'peaks', seeds: [2, 8], make(seed) { const r = rng(seed); return needle({ seed, high: 2.6 + r() * .9, wide: 1.7 + r() * .3, low: .15, base: .1, bark: 'pinebark', leaf: 'fir', gap: .34, many: 6, droop: [.1, .8], sag: .1, lift: .3, gaps: .2, tint: [.95, 1.02, .82], lean: 1.2, each: .8, full: t => (1 - t) ** .5 * min(1, .75 + t), roots: .3 }); } },
  /* ---- Warm coasts ---- */
  coco: { group: 'shore', seeds: [3, 7, 12], make(seed) { const r = rng(seed); return palm({ seed, high: 8 + r() * 3.5, lean: 2 + r() * 2.4, base: .24, top: .13, fronds: 19, long: 4.1, wide: 1.45, arch: 1.3, bark: 'palmbark', leaf: 'palm', dead: 2, nuts: 6 }); } },
  date: { group: 'shore', seeds: [5, 9], make(seed) { const r = rng(seed); return palm({ seed, high: 8.5 + r() * 4, lean: .3 + r() * .9, base: .3, top: .22, fronds: 34, long: 3.3, wide: .95, arch: .95, bark: 'palmbark', leaf: 'palm', tint: [.82, .95, .92], dead: 7, nuts: 0 }); } },
  /* ---- Small things ---- */
  fern: { group: 'forest', seeds: [1, 2, 3], far: false, make: seed => fern({ seed, n: [11, 9, 7][seed - 1], long: [.95, .8, .62][seed - 1] }) },
  poppies: { group: 'meadow', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 9, high: [.34, .6], round: .55, head: ['poppy', 'poppy2'], size: .085, leaf: 'leaves', leafSize: .26, face: .5 }) },
  daisies: { group: 'meadow', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 15, high: [.18, .36], round: .5, head: ['daisy', 'daisy2'], size: .06, leaf: 'leaves2', leafSize: .2, face: .8 }) },
  corn: { group: 'meadow', seeds: [1], far: false, make: seed => clump({ seed, n: 9, high: [.36, .62], round: .5, head: ['cornflower'], size: .065, face: .55 }) },
  butter: { group: 'meadow', seeds: [1], far: false, make: seed => clump({ seed, n: 14, high: [.2, .42], round: .55, head: ['buttercup', 'star'], size: .042, leaf: 'leaves2', leafSize: .24, face: .75 }) },
  clover: { group: 'meadow', seeds: [1], far: false, make: seed => clump({ seed, n: 13, high: [.12, .26], round: .5, head: ['clover'], size: .042, leaf: 'leaves2', leafSize: .26, face: .8, cup: -.3 }) },
  glove: { group: 'forest', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 5, high: [.8, 1.35], round: .42, stalk: ['spikes', 'foxglove'], spike: true, leaf: 'leaves', leafSize: .4 }) },
  bells: { group: 'forest', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 13, high: [.24, .4], round: .6, stalk: ['spikes', 'bluebell'], spike: true, cross: false }) },
  lupin: { group: 'peaks', seeds: [1], far: false, make: seed => clump({ seed, n: 7, high: [.5, .85], round: .45, stalk: ['spikes', 'lupin'], spike: true, leaf: 'leaves2', leafSize: .32 }) },
  heather: { group: 'peaks', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 9, high: [.26, .42], round: .42, stalk: ['spikes', 'heather'], spike: true, stalkWide: 1.5 }) },
  seeds: { group: 'meadow', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 11, high: [.55, .95], round: .45, stalk: ['spikes', seed > 1 ? 'seeds2' : 'seeds'], spike: true, cross: false }) },
  wheat: { group: 'gold', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 16, high: [.85, 1.1], round: .5, stalk: ['spikes', 'wheat'], spike: true, cross: false }) },
  reeds: { group: 'meadow', seeds: [1, 2], far: false, make: seed => clump({ seed, n: 9, high: [1.3, 2.1], round: .5, stalk: ['spikes', 'reed'], spike: true, cross: false }) },
  gazania: { group: 'gold', seeds: [1], far: false, make: seed => clump({ seed, n: 11, high: [.14, .28], round: .5, head: ['gazania'], size: .085, leaf: 'leaves', leafSize: .24, face: .85 }) },
  /* ---- Bushes ---- */
  hazel: { group: 'meadow', seeds: [2, 7, 15], make(seed) { return bush({ seed, high: 2.5 + (seed % 3) * .4, wide: 1.9, stems: 6, leaf: 'beech', bark: 'beechbark', cards: [330, 150, 56], scale: [.62, .92, .56], tint: [1.12, 1.1, .95] }); } },
};
function bush({ seed, high, wide, stems, leaf, bark, cards, scale, tint, dense = .7, low = .25, thin }) {
  const r = rng(seed * 3 + 1), a0 = r() * TAU, trunk = Array.from({ length: stems }, (_, i) => { const a = a0 + (i + (r() - .5) * .5) / stems * TAU, l = wide * (i ? .3 + r() * .28 : .06), h = high * (.5 + r() * .22); return [[cos(a) * .06, i ? 0 : -.3, sin(a) * .06, .035], [cos(a) * l * .35, h * .35, sin(a) * l * .35, .028], [cos(a) * l * .8, h * .75, sin(a) * l * .8, .02], [cos(a) * l, h, sin(a) * l, .013]]; });
  return broad({ seed, trunk, lobes: dome(r, { h: high, wide, low, top: 1, rings: [[4, .5, .72], [7, .85, .38], [6, .9, .1]], size: .42, flat: .8 }), many: 700, base: .05, tip: .006, step: .2, reach: 1.6, kill: .36, bark, barkSize: 1, leaf, pics: ['a', 'b', 'c'], cards, scale, sit: { along: .5, out: .7, up: .3, wild: .45, sky: .7 }, roots: { n: 5, high: .1, far: .2 }, cell: .28, dense, thinner: .3, thin: thin ?? .016, barkTint: [.8, .75, .7], leafTint: tint });
}
