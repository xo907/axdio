/* Axdio — The planet: everything that grows (and loose rocks): what it's like and where it's found.
   file: the pack its models are in (assets/flora/<file>.bin); high: metres; sway: how far the wind bends it (part of its height), bough: metres its boughs swing, flutter: metres its leaves tremble;
   lod: how far away (m) the next simpler version takes over, the last is where it goes away (big things then become pictures);
   autumn: two colours its leaves turn to, fall: how many of them drop in winter, bare: the picture of bare twigs that stays, spring: fresh green;
   trunk: metres one bumps into; feet: how easily feet push it aside;
   grow: how many stand on 100 m² of each land; room: radius of the crown (kinds with room are trees), close: how far crowns may reach into each other (1: only touch); size: from, to; shapes: how many;
   up: metres above the sea, steep: up to which slope; wet: likes banks (above 0: from how wet) or not (0); clump, drift: how much it comes in patches, how big (m); tilt: how far it follows the slope. */
export const KINDS = [
  { key: 'oak', file: 'meadow', high: 16, sway: .018, bough: .28, flutter: .035, lod: [15, 42, 120], trunk: .62, autumn: ['#c58a2a', '#a4531c'], fall: 1, spring: '#8fb02f', shapes: 3, room: 9, close: .62, size: [.55, 1.15], grow: { meadow: .16, forest: .25 }, clump: .75, drift: 90 },
  { key: 'giant', file: 'forest', high: 32, sway: .008, bough: .35, flutter: .04, lod: [22, 60, 150], trunk: 1.15, autumn: ['#c9832a', '#9c4a1a'], fall: .9, spring: '#94b838', shapes: 3, room: 10, close: .58, size: [.72, 1.12], grow: { forest: 2.6 }, clump: .3, drift: 70, steep: .85 },
  { key: 'young', file: 'forest', high: 10.5, sway: .03, bough: .16, flutter: .035, lod: [12, 32, 90], trunk: .13, autumn: ['#cf9430', '#b0601f'], fall: .55, spring: '#9cc23c', shapes: 2, room: 3.2, close: .8, size: [.45, 1.2], grow: { forest: 3, meadow: .05 }, clump: .6, drift: 28, steep: .8 },
  // Rocks: scans from assets/rock; tone: their colour here, over: what lies on them (moss, or a colour) and how much.
  { key: 'mossrock', rock: ['moss1', 'moss2', 'moss3', 'moss4', 'moss6'], high: 1, lod: [16, 50, 170], tone: '#8f8a7c', over: ['moss', 1.05], room: 1.6, close: .9, size: [.35, 1.5], grow: { forest: .42, meadow: .035 }, clump: .8, drift: 24, steep: 1.6, tilt: .75, up: [-3, 400] },
  { key: 'boulder', rock: ['egg', 'loaf', 'dome'], high: 1.2, lod: [16, 50, 170], tone: '#a39a88', over: ['moss', .72], room: 1.5, close: .9, size: [.35, 1.35], grow: { meadow: .045, gold: .1, shore: .12 }, clump: .85, drift: 30, steep: 1.6, tilt: .7, up: [-6, 400] },
  { key: 'crag', rock: ['crag', 'wedge', 'block'], high: 1.4, lod: [18, 60, 220], tone: '#9a968f', over: ['moss', .45], room: 1.7, close: .85, size: [.4, 2.2], grow: { rock: .75, snow: .35 }, clump: .7, drift: 34, steep: 1.8, tilt: .8, up: [-6, 400] },
  { key: 'moonrock', rock: ['moon1', 'moon2', 'moon3'], high: 1.6, lod: [18, 60, 200], tone: '#585b70', over: ['#2f5a66', .5], room: 1.5, close: .9, size: [.4, 1.9], grow: { moon: .34 }, clump: .75, drift: 30, steep: 1.8, tilt: .7, up: [-6, 400] },
  { key: 'redrock', rock: ['pair', 'dome', 'block'], high: 1.3, lod: [18, 60, 220], tone: '#b0714c', over: ['#c79a68', .6], room: 1.7, close: .9, size: [.4, 2.1], grow: { desert: .3 }, clump: .8, drift: 40, steep: 1.8, tilt: .7, up: [-6, 400] },
  { key: 'stack', rock: ['stack'], high: 5, lod: [40, 130, 600], tone: '#b36f47', over: ['#c79a68', .5], room: 6, close: 1, size: [.7, 1.5], grow: { desert: .035 }, clump: .9, drift: 80, steep: 1.2, tilt: .4 },
];
export const NUMBER = Object.fromEntries(KINDS.map((k, i) => [k.key, i]));
