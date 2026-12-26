/* Axdio — The planet: every sound by its name: what it's made of, how far it carries, where its notes come from.
     name: { do(c, o, m, s), vol, near, far, send, bus, keep, rest, late, grid, slow }
   c.hit(id, { hz, vol, wait, ... }) adds a single sound (play/sound.js); o: what play() was given; m: the music (m.note(i, octave),
   m.chord(i, octave) in Hz); near: metres within which it's as loud as it gets; far: beyond it's gone; send: how much echoes;
   keep: how much it matters when too much sounds at once; rest: ms before it may come again; late: may load that long (ms). */
const { floor, max, min, random } = Math, pick = a => a[random() * a.length | 0];
const GROUND = { grass: 1, leaves: .8, rock: .8, snow: 1, moss: .9, sand: .8, path: .7, wood: .75, water: .9, metal: .6, carpet: .8 }, ALSO = { stone: 'rock', gravel: 'path', felt: 'carpet', skin: 'carpet', brass: 'metal', glass: 'metal', paper: 'carpet' };
const ground = on => ALSO[on] || (on in GROUND ? on : 'grass');
// Notes one after the other: n of them from step i, gap seconds apart.
const run = (c, id, m, list, octave, gap, vol, wait = 0, more) => { list.forEach((i, k) => c.hit(id, { hz: m.note(i, octave), vol: vol * (.8 + .2 * k / list.length), wait: wait + k * gap, ...more })); return c; };
// The voice of each great instrument: low, middle and high part of the moment it wakes.
const GREAT = {
  horn: (c, m) => { [[0, 2, 1], [2, 2, .75], [0, 3, .9], [1, 3, .6], [2, 3, .5]].forEach(([i, o, v], k) => { c.hit('horn', { hz: m.chord(i, o), vol: v, wait: k * .11 }); c.hit('horn', { hz: m.chord(i, o), vol: v * .55, wait: 3.6 + k * .08 }); }); },
  harpa: (c, m) => { for (let i = 0; i < 20; i++) c.hit('harp', { hz: m.note(i - 5, 3), vol: .42 + .02 * i, wait: i * .055 }); for (let i = 0; i < 14; i++) c.hit('harp', { hz: m.note(14 - i, 3), vol: .5 - i * .02, wait: 1.7 + i * .09 }); for (let i = 0; i < 3; i++) c.hit('harp', { hz: m.chord(i, 3), vol: .7, wait: 3.6 + i * .05 }); },
  chimes: (c, m) => { for (let i = 0; i < 18; i++) c.hit('glass', { hz: m.note((i * 3) % 11, 5), vol: .55 - i * .02, wait: i * .13 + (i % 3) * .02 }); for (let i = 0; i < 3; i++) c.hit('glass', { hz: m.chord(i, 4), vol: .9 }); },
  carillon: (c, m) => { [[0, 3, 0, 1], [2, 3, .3, .8], [1, 4, .6, .7], [0, 4, .9, .8], [0, 5, 1.35, .6], [2, 4, 1.8, .6], [1, 4, 2.25, .6], [0, 4, 2.7, .7], [0, 3, 3.6, .9]].forEach(([i, o, w, v]) => c.hit('bell', { hz: m.chord(i, o), vol: v, wait: w })); },
  drum: (c, m) => { const hz = m.note(0, 2); [0, .5, .75, 1, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].forEach((w, i) => c.hit(i % 3 ? 'drum' : 'boom', { hz: i % 3 ? hz : hz / 2, vol: i % 3 ? .6 : 1, wait: w * m.len * 2 })); c.hit('boom', { hz: hz / 2, vol: 1, wait: 8 * m.len }); },
  light: (c, m) => { [[0, 2, 1], [0, 3, .8], [2, 3, .6], [1, 4, .5], [0, 4, .5]].forEach(([i, o, v], k) => { c.hit('organ', { hz: m.chord(i, o), vol: v, wait: k * .04 }); c.hit('organ', { hz: m.chord(i, o), vol: v * .7, wait: 3 }); }); },
  crescent: (c, m) => { [[0, 3, 1], [2, 3, .8], [1, 4, .7], [0, 5, .4]].forEach(([i, o, v], k) => c.hit('choir', { hz: m.chord(i, o), vol: v, wait: k * .35 })); for (let i = 0; i < 9; i++) c.hit('glass', { hz: m.note(i, 5), vol: .2, wait: 1 + i * .32 }); },
  elder: (c, m) => { [[0, 3, .9], [2, 3, .7], [1, 4, .7], [0, 4, .7], [2, 4, .5]].forEach(([i, o, v], k) => { c.hit('breath', { hz: m.chord(i, o), vol: v, wait: k * .28 }); c.hit('breath', { hz: m.chord(i, o), vol: v * .6, wait: 2.9 + k * .2 }); }); },
};
const step = { vol: .62, near: 2.2, far: 38, send: .05, do(c, o) { const on = ground(o.on), hard = o.hard ?? .5, v = GROUND[on] * (.62 + .55 * hard); c.hit('step-' + on, { vol: v, loose: .07, rate: 1.04 - .1 * hard }); if (hard > .75) c.hit('cloth', { vol: .07, loose: .15, rate: 1.2 }); } };
export const KIT = {
  /* ---- Bodies ---- */
  step,
  land: { vol: .7, near: 3, far: 50, do(c, o, m, s) { const on = ground(o.on || s.below()); c.hit('step-' + on, { vol: 1, rate: .84, loose: .05 }).hit('step-' + on, { vol: .55, rate: 1, wait: .035 }).hit('drum', { hz: 62, vol: .28 }); } },
  jump: { vol: .4, near: 2, far: 25, do(c) { c.hit('cloth', { rate: 1.25, loose: .1, vol: .8 }); } },
  stroke: { vol: .5, near: 3, far: 45, do(c) { c.hit('swim', { loose: .08 }); } },
  splash: { vol: .8, near: 5, far: 110, send: .16, do(c, o) { c.hit('splash', { loose: .08, rate: 1.1 - .2 * min(1, o.vol || 0) }); } },
  dive: { vol: .7, near: 4, far: 70, do(c) { c.hit('splash', { rate: 1.2, vol: .6 }).hit('drop', { hz: 260, vol: .3, wait: .1 }).hit('drop', { hz: 330, vol: .22, wait: .2 }); } },
  surface: { vol: .6, near: 4, far: 70, do(c) { c.hit('swim', { rate: 1.1 }).hit('plop', { vol: .5, wait: .05 }); } },
  sit: { vol: .4, near: 2, far: 18, do(c) { c.hit('cloth', { rate: .92, loose: .08 }).hit('step-carpet', { vol: .4, wait: .08, rate: .85 }); } },
  clap: { vol: .45, near: 3, far: 60, send: .18, bus: 'people', do(c) { c.hit('clap', { loose: .07 }); } },
  snap: { vol: .4, near: 2.5, far: 40, send: .16, bus: 'people', do(c) { c.hit('snap', { loose: .06 }); } },
  stamp: { ...step, vol: .8, do(c, o, m, s) { c.hit('step-' + ground(o.on || s.below()), { rate: .86, loose: .05 }).hit('drum', { hz: 70, vol: .22 }); } },
  robot: { vol: .3, near: 2, far: 25, rest: 90, bus: 'people', do(c, o, m) { c.hit('thumb', { hz: m.note(pick([0, 1, 2, 3, 5]), 5), vol: .5, s: .09 }).hit('tick', { vol: .4 }); } },
  swallow: { vol: .5, near: 2.5, far: 25, do(c) { c.hit('gulp', { hz: 160, loose: .06 }); } },
  /* ---- Getting about ---- */
  bounce: { vol: .7, near: 4, far: 60, send: .22, do(c, o, m) { const i = pick([0, 1, 2, 3, 4, 5]); c.hit('boing', { hz: m.note(i, 3), vol: .8 }).hit('thumb', { hz: m.note(i, 5), vol: .4, wait: .03 }); } },
  glider: { vol: .55, near: 3, far: 60, do(c, o, m) { c.hit('cloth', { rate: .8, vol: .9 }).hit('whoosh', { vol: .6 }).hit('harp', { hz: m.note(2, 4), vol: .25, wait: .1 }).hit('harp', { hz: m.note(4, 4), vol: .25, wait: .19 }); } },
  moonstep: { vol: .5, near: 3, far: 60, send: .4, do(c, o, m) { run(c, 'glass', m, [2, 4, 5], 5, .055, .6); } },
  board: { vol: .55, near: 3, far: 40, do(c, o, m) { c.hit('needle', { vol: .9, take: 1 }); run(c, 'thumb', m, [0, 2, 3], 4, .06, .5, .05); } },
  scratch: { vol: .3, near: 3, far: 45, rest: 420, do(c) { c.hit('scratch', { loose: .14, rate: .95 }); } },
  string: { vol: .7, near: 5, far: 130, send: .3, do(c, o, m) { const i = pick([0, 2, 3]); c.hit('harp', { hz: m.note(i, 2), vol: 1 }).hit('harp', { hz: m.note(i + 2, 3), vol: .5, wait: .04 }).hit('whoosh', { vol: .3 }); } },
  /* ---- Things ---- */
  take: { vol: .5, near: 3, far: 35, send: .16, do(c, o, m) { c.hit('tap', { vol: .6 }); run(c, 'thumb', m, [2, 4], 4, .07, .7); } },
  put: { vol: .5, near: 3, far: 35, do(c, o, m) { c.hit('step-wood', { vol: .5, rate: 1.1 }); run(c, 'thumb', m, [4, 2], 4, .08, .6); } },
  door: { vol: .55, near: 3, far: 40, late: 900, do(c) { c.hit('latch', { vol: .4 }).hit('door', { vol: .9, wait: .08 }); } },
  knock: { vol: .65, near: 3, far: 40, late: 900, do(c) { for (let i = 0; i < 3; i++) c.hit('knock', { wait: i * .16, vol: .8 + (i === 2) * .2, loose: .03 }); } },
  drum: { vol: .75, near: 6, far: 140, send: .16, keep: 1.4, do(c, o, m) { const hz = m.note(o.step || 0, o.low ? 1 : 2); c.hit('drum', { hz }); if (o.low) c.hit('boom', { hz: hz / 2 < 40 ? hz : hz / 2, vol: .5, s: 1.4 }); } },
  skin: { vol: .65, near: 5, far: 110, send: .16, do(c, o, m) { c.hit('skin', { hz: m.note(o.step ?? pick([0, 2, 3]), 3) }); } },
  'skin-dull': { vol: .4, near: 4, far: 60, do(c, o, m) { c.hit('skin', { hz: m.note(0, 2), vol: .6, s: .16 }).hit('tap', { vol: .4 }); } },
  boom: { vol: 1, near: 14, far: 320, send: .35, keep: 2, late: 900, do(c, o, m) { c.hit('boom', { hz: m.note(0, 1) }).hit('gong', { hz: m.note(0, 2), vol: .4 }); } },
  whoosh: { vol: .6, near: 4, far: 70, do(c) { c.hit('whoosh', { loose: .12 }); } },
  bell: { vol: .75, near: 6, far: 160, send: .3, do(c, o, m) { c.hit('bell', { hz: m.note(o.step ?? 2, 4) }).hit('bell', { hz: m.note((o.step ?? 2) + 2, 4), vol: .5, wait: .34 }); } },
  burner: { vol: .7, near: 7, far: 160, rest: 260, late: 500, do(c) { c.hit('fire', { s: 1.1, loose: .06 }); } },
  basket: { vol: .55, near: 3, far: 35, do(c) { c.hit('wicker', { loose: .1 }); } },
  disc: { vol: .4, near: 2, far: 22, bus: 'games', do(c) { c.hit('knock', { rate: 1.7, loose: .08, vol: .7 }).hit('tick', { vol: .5 }); } },
  piece: { vol: .5, near: 2, far: 22, bus: 'games', do(c) { c.hit('knock', { rate: 1.35, loose: .06 }); } },
  cards: { vol: .45, near: 2, far: 22, bus: 'games', do(c) { c.hit('page', { rate: 1.35, loose: .08, s: .3 }); } },
  shutter: { vol: .4, do(c) { c.hit('latch', { rate: 1.8, s: .16 }).hit('tick', { wait: .07 }); } },
  pop: { vol: .5, near: 3, far: 50, do(c, o, m) { c.hit('drop', { hz: m.note(o.step ?? pick([0, 2, 4]), 5) }); } },
  sparkle: { vol: .35, near: 4, far: 60, send: .4, do(c, o, m) { run(c, 'glass', m, [5, 7, 9, 10], 5, .05, .6); } },
  flash: { vol: .8, near: 18, far: 420, send: .4, do(c) { c.hit('boom', { hz: 70, vol: .8, s: 1.6, loose: .1 }).hit('fire', { rate: 1.9, vol: .3, s: .9, wait: .05 }); } },
  /* ---- The whale ---- */
  whale: { vol: .9, near: 26, far: 520, send: .7, keep: 2, late: 1200, do(c, o, m) { const i = pick([0, 1, 2]); c.hit('whale', { hz: m.note(i, 2) }).hit('whale', { hz: m.note(i, 3), vol: .32, wait: .5 }); } },
  spout: { vol: .7, near: 14, far: 200, do(c) { c.hit('whoosh', { rate: .8 }).hit('fall', { s: 1.5, vol: .7, rate: 1.4 }); } },
  breach: { vol: 1, near: 24, far: 380, send: .35, keep: 2, do(c) { c.hit('splash', { rate: .62 }).hit('splash', { rate: .8, wait: .12, vol: .8 }).hit('boom', { hz: 48, vol: .8, s: 2 }); } },
  whistle: { vol: .4, near: 5, far: 160, send: .4, do(c, o, m) { c.hit('whistle', { hz: m.near(1568) }); } },
  /* ---- The story ---- */
  hit: { vol: .6, near: 5, far: 60, send: .22, keep: 2, do(c, o, m) { const g = max(0, min(1, o.good ?? 1)), i = (o.step || 0) % 11; c.hit('thumb', { hz: m.note(i, 4), vol: .9 }); if (g > .45) c.hit('glass', { hz: m.note(i, 5), vol: .5 * g, wait: .015 }); if (g > .85) c.hit('glass', { hz: m.note(i + 2, 5), vol: .3, wait: .075 }); } },
  miss: { vol: .45, near: 5, far: 40, keep: 2, do(c, o, m) { c.hit('wood', { hz: m.note(2, 3), vol: .7, s: .16 }).hit('wood', { hz: m.note(0, 3), vol: .6, wait: .11, s: .2 }); } },
  gate: { vol: .6, near: 8, far: 90, send: .3, keep: 2, do(c, o, m) { const i = (o.step || 0) % 13; c.hit('bell', { hz: m.note(i, 4), vol: .8 }).hit('glass', { hz: m.note(i, 5), vol: .4, wait: .02 }).hit('harp', { hz: m.note(i + 2, 4), vol: .35, wait: .07 }); } },
  count: { vol: .5, near: 5, far: 40, send: .2, keep: 2, do(c, o, m) { const i = (o.step || 0) % 11; c.hit('thumb', { hz: m.note(i, 4) }).hit('thumb', { hz: m.note(i + 2, 4), vol: .5, wait: .06 }); } },
  tune: { vol: .7, near: 6, far: 70, send: .3, keep: 2, do(c, o, m) { const i = o.note ?? o.step ?? 0; c.hit('thumb', { hz: m.note(i, 4) }).hit('bell', { hz: m.note(i, 5), vol: .3 }); } },
  gift: { vol: .6, near: 6, far: 60, send: .3, keep: 3, late: 700, do(c, o, m) { c.hit('paper', { vol: .6 }); run(c, 'harp', m, [0, 2, 3, 5, 7, 8, 10], 4, .07, .7, .1); c.hit('bell', { hz: m.note(10, 4), vol: .5, wait: .62 }).hit('glass', { hz: m.note(12, 5), vol: .3, wait: .7 }); } },
  'step-done': { vol: .55, near: 6, far: 50, send: .28, keep: 3, late: 700, do(c, o, m) { run(c, 'thumb', m, [0, 2, 5], 4, .1, .9); run(c, 'bell', m, [5], 4, 0, .4, .2); } },
  'quest-done': { vol: .7, near: 8, far: 80, send: .35, keep: 3, late: 1500, do(c, o, m) { run(c, 'bell', m, [0, 2, 3, 5], 4, .13, .8); for (let i = 0; i < 3; i++) c.hit('choir', { hz: m.chord(i, 4), vol: .35, wait: .4 }).hit('harp', { hz: m.chord(i, 4), vol: .6, wait: .52 + i * .03 }); c.hit('drum', { hz: m.note(0, 2), vol: .6, wait: .52 }); run(c, 'glass', m, [5, 7, 8, 10, 12], 5, .07, .35, .62); } },
  quest: { vol: .4, send: .2, keep: 2, late: 700, do(c, o, m) { c.hit('page', { vol: .6 }); run(c, 'harp', m, [0, 3], 4, .12, .6, .1); } },
  region: { vol: .3, send: .7, keep: 3, slow: .5, late: 2500, do(c, o, m) { [0, 2, 3].forEach((i, k) => c.hit(o.id, { hz: m.chord(i, o.octave), vol: .8 - k * .15, wait: k * .42 })); } },
  won: { vol: .55, send: .25, keep: 3, late: 700, bus: 'games', do(c, o, m) { run(c, 'thumb', m, [0, 2, 3, 5, 7], 4, .1, .9); run(c, 'glass', m, [5, 7, 8], 5, .08, .5, .45); } },
  'needle-up': { vol: .3, do(c) { c.hit('scratch', { rate: 1.5, s: .14, vol: .5 }).hit('needle', { take: 1, vol: .6, wait: .08, s: .3 }); } },
  find: { vol: .55, near: 5, far: 50, send: .32, keep: 3, late: 700, do(c, o, m) { run(c, 'glass', m, [0, 2, 4, 5], 5, .06, .7); c.hit('harp', { hz: m.note(0, 4), vol: .6 }); } },
  'wake-in': { vol: .9, near: 160, far: 900, send: .5, keep: 5, late: 2500, do(c, o, m, s) { c.hit('swell', { hz: m.note(0, 3), vol: .9 }).hit('swell', { hz: m.note(3, 3), vol: .5 }); s.swell = c; for (let i = 0; i < 9; i++) c.hit('drum', { hz: m.note(0, 1), vol: .12 + i * .05, wait: .4 + i * .46 }); } },
  wake: { vol: 1.1, near: 180, far: 1200, send: .7, keep: 6, late: 3000, do(c, o, m, s) { s.swell?.fade(.25); s.swell = null; c.hit('boom', { hz: m.note(0, 1), vol: .9 }).hit('gong', { hz: m.note(0, 2), vol: .5 }); const b = s.cue({ ...KIT.wake, vol: .28 }, o); for (let i = 0; i < 3; i++) b.hit('choir', { hz: m.chord(i, 4), wait: .15 + i * .1 }); (GREAT[o.key] || GREAT.carillon)(s.cue({ ...KIT.wake, vol: .62 }, o), m); run(s.cue({ ...KIT.wake, vol: .3 }, o), 'glass', m, [0, 2, 4, 5, 7, 9, 10, 12], 5, .12, .6, .3); } },
};
/* ---- What goes on ---- */
export const LOOPS = {
  hum: { id: 'hum', vol: .5, near: 3, far: 60, send: .1, slow: .12, keep: 2 }, wind: { id: 'wind', vol: .8, near: 8, far: 200, send: 0, slow: .25, keep: 2 }, rush: { id: 'rush', vol: .7, near: 5, far: 90, send: 0, slow: .18, keep: 2 },
  brook: { id: 'brook', vol: .55, near: 6, far: 65, send: .05, slow: .3 }, fall: { id: 'fall', vol: .9, near: 12, far: 190, send: .12, slow: .3 }, surf: { id: 'surf', vol: .9, near: 14, far: 170, send: .05, slow: .4 }, fire: { id: 'fire', vol: .5, near: 3, far: 40, send: 0, slow: .2 },
};
/* ---- The screen: felt, wood and paper; notes only where something good happens ---- */
const S = { bus: 'screen', send: .06, keep: 3 };
export const UI = {
  press: { ...S, vol: .2, do(c) { c.hit('tap', { loose: .04 }); } },
  tick: { ...S, vol: .1, rest: 30, do(c) { c.hit('tick', { loose: .05 }); } },
  use: { ...S, vol: .24, do(c, o, m) { c.hit('tap', {}).hit('thumb', { hz: m.note(2, 4), vol: .5, wait: .012 }); } },
  pick: { ...S, vol: .26, do(c, o, m) { c.hit('tap', { vol: .7 }); run(c, 'thumb', m, [2, 4], 4, .06, .6); } },
  open: { ...S, vol: .24, do(c, o, m) { c.hit('page', { vol: .8, loose: .06 }).hit('thumb', { hz: m.note(0, 4), vol: .35, wait: .05 }); } },
  close: { ...S, vol: .2, do(c) { c.hit('page', { rate: 1.2, vol: .8, s: .28 }).hit('tap', { rate: .84, wait: .1, vol: .7 }); } },
  map: { ...S, vol: .28, do(c) { c.hit('paper', { rate: .8 }).hit('page', { wait: .1, vol: .8 }); } },
  no: { ...S, vol: .22, do(c, o, m) { c.hit('wood', { hz: m.note(1, 3), s: .12 }).hit('wood', { hz: m.note(0, 3), wait: .1, s: .16 }); } },
  send: { ...S, vol: .24, do(c, o, m) { c.hit('drop', { hz: m.note(3, 5), vol: .7 }).hit('page', { rate: 1.5, vol: .3, s: .2 }); } },
  like: { ...S, vol: .32, send: .2, do(c, o, m) { run(c, 'thumb', m, [3, 5], 4, .09, .8); c.hit('glass', { hz: m.note(7, 5), vol: .35, wait: .18 }); } },
  gift: { ...S, vol: .3, send: .2, do(c) { c.hit('paper', {}); } },
  letter: { ...S, vol: .28, do(c) { c.hit('paper', { rate: 1.1 }).hit('page', { wait: .16, vol: .6 }); } },
  veil: { ...S, vol: .22, late: 500, do(c) { c.hit('whoosh', { rate: .8 }); } },
  unveil: { ...S, vol: .26, send: .25, late: 900, do(c, o, m) { c.hit('whoosh', { vol: .6 }); run(c, 'harp', m, [0, 2, 3, 5], 4, .08, .5, .15); } },
  bubble: { ...S, vol: .16, rest: 60, do(c, o, m) { c.hit('drop', { hz: m.note(pick([0, 1, 2, 3, 4]), 5), loose: .02 }); } },
};
UI.next = { ...UI.press, vol: .14 }; UI.move = UI.tick;
// Loaded with the first touch, in this order, so that the first of them is there at once; the rest when it's wanted.
export const FIRST = ['tap', 'tick', 'step-grass', 'step-path', 'cloth', 'page', 'thumb@392', 'thumb@196', 'step-leaves', 'step-wood', 'step-rock', 'drum@49', 'glass@784', 'bell@392', 'harp@392', 'thumb@784', 'step-sand', 'step-snow', 'step-moss', 'step-water', 'splash', 'plop', 'swim', 'hum', 'rush', 'wind', 'whoosh', 'boing@196', 'needle', 'bell@784', 'glass@1568', 'wood@196', 'paper', 'clap', 'snap', 'skin@196', 'drum@98', 'harp@784'];
