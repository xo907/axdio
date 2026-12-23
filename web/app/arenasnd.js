/* Axdio — Splat Arena: how the guns sound (loaded by party.js before arena.js).
   Nothing is recorded: each sound is worked out once, as samples, from what makes it up in a real gun. A shot is the
   crack at the muzzle, the blast behind it, the thump in the chest and the bark of the barrel, driven hard the way a
   microphone hears it, then the bolt or slide working; its echo is a sound of its own, so it can carry farther than
   the shot and stop when the next one comes. AXGunSound.shot/tail/part(…, rate) give arrays; arena.js plays them. */
(() => {
'use strict';
if (window.AXGunSound) return;
const { PI, sin, exp, tan, tanh, abs, max, min, floor, pow } = Math, TAU = PI * 2;
const dice = n => () => { n = n + 0x6D2B79F5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// A filter whose pitch may move: kind 0 lets lows through, 1 a band, 2 highs. cut: Hz, or a function of the time.
function sieve(d, rate, kind, cut, q = .7) {
  let a = 0, b = 0, g = 0, k = 1 / q, h = 0; const moves = typeof cut === 'function';
  for (let i = 0; i < d.length; i++) {
    if (!(i & 15) && (moves || !i)) { g = tan(PI * min(.46, max(20, moves ? cut(i / rate) : cut) / rate)); h = 1 / (1 + g * (g + k)); }
    const x = d[i] - b, u = h * (a + g * x), v = b + g * u; a = 2 * u - a; b = 2 * v - b; d[i] = kind === 0 ? v : kind === 1 ? u * k : d[i] - k * u - v;
  } return d;
}
const noise = (n, r) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = r() * 2 - 1; return d; };
const add = (to, d, vol, at = 0) => { for (let i = 0, n = min(d.length, to.length - at); i < n; i++) to[at + i] += d[i] * vol; return to; };
const fade = (d, rate, f) => { for (let i = 0; i < d.length; i++) d[i] *= f(i / rate); return d; };
const level = (d, to) => { let m = 1e-6; for (const x of d) m = max(m, abs(x)); for (let i = 0; i < d.length; i++) d[i] *= to / m; return d; };
const drop = (from, to, t0) => t => to + (from - to) * exp(-t / t0);

// Metal on metal: a tick, the tones the part rings with (never in tune with each other), and the weight behind it.
function clank(to, rate, r, at, vol, { f = 2400, ring = .018, low = 0, tick = 1 }) {
  const n = floor(rate * max(.03, ring * 5)), i0 = floor(at * rate), d = sieve(noise(floor(rate * .012), r), rate, 1, f * 1.5, .9); fade(d, rate, t => exp(-t / .0016)); add(to, d, vol * tick * 1.6, i0);
  const tones = [1, 1.47, 2.09, 2.56, 3.39].map((m, i) => [f * m * (.97 + r() * .06), ring / (1 + i * .45), .5 / (1 + i * .5), r() * TAU]); if (low) tones.push([low, .014, .9, 0]);
  for (let i = 0; i < n && i0 + i < to.length; i++) { const t = i / rate; let x = 0; for (const [w, k, v, p] of tones) if (w < rate * .45) x += sin(TAU * w * t + p) * v * exp(-t / k); to[i0 + i] += x * vol * min(1, t / .0002); }
}
// A part sliding along another.
const slide = (to, rate, r, at, long, vol, f0, f1) => add(to, fade(sieve(noise(floor(rate * long), r), rate, 1, t => f0 + (f1 - f0) * t / long, 1.6), rate, t => pow(sin(PI * min(1, t / long)), .7) * (.75 + .25 * sin(t * 900))), vol, floor(at * rate));

/* crack: the first milliseconds. blast: [how fast it falls, the slower rest, how much of that]. air: the filter's way
   down. body: [Hz from, to, how long, how much]. bark: what rings in the barrel. work: the action [when, how loud, what]. */
const GUN = {
  rifle: { crack: 1, blast: [.017, .062, .5], air: [11500, 750, .03], body: [165, 50, .062, 1.15], bark: [[430, 2.2, .7], [980, 2.6, .55], [2150, 3, .32]], drive: 3.4, vol: 1, work: [[.034, .16, { f: 2300, ring: .012, low: 320 }], [.071, .2, { f: 3100, ring: .014, low: 420 }]],
    tail: { long: 1.25, fall: .23, air: [3600, 420, .2], hits: [[.021, .5], [.047, .42], [.083, .3], [.14, .2]], low: 95 } },
  smg: { crack: .8, blast: [.011, .036, .42], air: [12500, 1200, .02], body: [215, 78, .038, .85], bark: [[690, 2.4, .65], [1500, 2.8, .5], [2900, 3, .3]], drive: 2.9, vol: .8, work: [[.027, .2, { f: 2900, ring: .009, low: 480 }], [.052, .24, { f: 3700, ring: .011, low: 560 }]],
    tail: { long: .8, fall: .14, air: [4200, 700, .13], hits: [[.017, .4], [.039, .3], [.066, .2]], low: 130 } },
  shotgun: { crack: .85, blast: [.032, .12, .66], air: [8200, 330, .055], body: [118, 34, .125, 1.6], bark: [[260, 1.8, .85], [620, 2.2, .6], [1350, 2.4, .3]], drive: 4.1, vol: 1.15, work: [],
    tail: { long: 1.75, fall: .33, air: [2500, 240, .3], hits: [[.026, .55], [.061, .5], [.108, .36], [.19, .24]], low: 62 } },
  sniper: { crack: 1.35, blast: [.026, .15, .62], air: [13500, 380, .05], body: [132, 32, .15, 1.6], bark: [[210, 1.8, .7], [540, 2, .65], [1650, 2.6, .4]], drive: 4.6, vol: 1.28, work: [],
    tail: { long: 2.9, fall: .62, air: [3000, 210, .5], hits: [[.034, .5], [.085, .5], [.155, .42], [.27, .32], [.43, .22]], low: 52 } },
  pistol: { crack: 1.05, blast: [.012, .05, .46], air: [12000, 850, .024], body: [195, 60, .05, 1], bark: [[560, 2.4, .7], [1240, 2.8, .5], [2600, 3, .3]], drive: 3.2, vol: .9, work: [[.03, .22, { f: 2700, ring: .012, low: 390 }], [.064, .24, { f: 3500, ring: .015, low: 500 }]],
    tail: { long: 1, fall: .18, air: [3800, 520, .16], hits: [[.019, .45], [.043, .36], [.076, .26]], low: 105 } },
};
// The shot itself, dry and close. No two are quite the same: `n` picks one.
function shot(kind, rate, n = 0) {
  const g = GUN[kind], r = dice(n * 977 + kind.length * 131 + kind.charCodeAt(1)), one = .97 + r() * .06, len = floor(rate * max(.24, g.blast[1] * 4.2)), out = new Float32Array(len);
  const [fast, slow, rest] = g.blast, [a0, a1, at] = g.air, raw = noise(len, r), blast = sieve(raw.slice(), rate, 0, drop(a0 * one * .62, a1 * one, at * .8), .75);
  add(out, fade(blast, rate, t => min(1, t / .00035) * ((1 - rest) * exp(-t / fast) + rest * exp(-t / slow))), 1.5);
  for (const [f, q, v] of g.bark) add(out, fade(sieve(raw.slice(), rate, 1, f * one, q), rate, t => min(1, t / .0008) * exp(-t / (slow * .75))), v * 2.3);
  // Driven as hard as a microphone up close would be. The thump goes in afterwards: together they'd only be a dull roar.
  for (let i = 0; i < len; i++) out[i] = tanh(out[i] * g.drive); fade(out, rate, t => .34 + .66 * exp(-t / (slow * .55)));
  const [b0, b1, bl, bv] = g.body; let turn = 0; for (let i = 0; i < len; i++) { const t = i / rate; turn += TAU * (b1 + (b0 * one - b1) * exp(-t / (bl * .42))) / rate; out[i] += tanh(sin(turn + .5) * 1.6) * exp(-t / (bl * .7)) * min(1, t / .0012) * bv * .56; }
  // The crack: one steep swing of the air, and grit on top of it.
  const cr = floor(rate * .0009), sharp = fade(sieve(noise(floor(rate * .012), r), rate, 2, 3400, .8), rate, t => exp(-t / .0024)); for (let i = 0; i < cr * 2; i++) out[i] += (1 - i / cr) * g.crack * .9; add(out, sharp, g.crack * .55);
  for (let i = 0; i < len; i++) out[i] = tanh(out[i] * .95);
  sieve(out, rate, 2, 30, .7); level(out, .92); for (const [w, v, how] of g.work) clank(out, rate, r, w * (.96 + r() * .08), v, how);
  return level(fade(out, rate, t => min(1, (len / rate - t) / .03)), .95);
}
// What comes back from around: a few walls first, then everything at once, duller as it goes. Two ears.
function tail(kind, rate) {
  const g = GUN[kind].tail, len = floor(rate * g.long), dry = shot(kind, rate, 9); sieve(dry, rate, 0, 2600, .6);
  const ears = [0, 1].map(e => {
    const r = dice(71 + e * 313 + kind.length * 17), out = new Float32Array(len), wash = sieve(noise(len, r), rate, 0, drop(...g.air), .6); sieve(wash, rate, 2, 90, .7);
    let slow = 1, want = 1; add(out, fade(wash, rate, t => { if (r() < .0007) want = .6 + r() * .8; slow += (want - slow) * .0012; return min(1, t / .028) * exp(-t / g.fall) * slow; }), 1.5);
    g.hits.forEach(([w, v], i) => { const d = sieve(dry.slice(), rate, 0, 2300 / (1 + i * .55), .6); add(out, d, v * (e === i % 2 ? 1 : .6), floor(rate * (w + e * .0035 + r() * .002))); });
    for (let i = 0; i < len; i++) { const t = i / rate; out[i] += sin(TAU * g.low * t) * exp(-t / (g.fall * .55)) * min(1, t / .02) * .3; } return fade(out, rate, t => min(1, (g.long - t) / .2));
  }), top = max(...ears.map(d => d.reduce((m, x) => max(m, abs(x)), 0))); for (const d of ears) for (let i = 0; i < len; i++) d[i] *= .9 / top; return ears;
}
// The rest of the gun: hands, magazine, bolt, pump, a shell on the floor.
const PART = {
  release: [.12, (o, s, r) => { clank(o, s, r, .002, .7, { f: 2600, ring: .007, low: 700 }); clank(o, s, r, .03, .35, { f: 3600, ring: .006 }); }],
  magout: [.26, (o, s, r) => { slide(o, s, r, 0, .13, .5, 1500, 3100); clank(o, s, r, .125, .5, { f: 1700, ring: .012, low: 300 }); }],
  magin: [.32, (o, s, r) => { slide(o, s, r, 0, .1, .4, 2600, 1300); clank(o, s, r, .1, 1, { f: 1500, ring: .013, low: 210 }); clank(o, s, r, .128, .75, { f: 3300, ring: .012, low: 420 }); }],
  back: [.24, (o, s, r) => { clank(o, s, r, .002, .45, { f: 3000, ring: .008 }); slide(o, s, r, .005, .085, .55, 1900, 3600); clank(o, s, r, .088, .9, { f: 2100, ring: .016, low: 330 }); }],
  home: [.28, (o, s, r) => { slide(o, s, r, 0, .042, .45, 3400, 2100); clank(o, s, r, .042, 1, { f: 1850, ring: .02, low: 250 }); clank(o, s, r, .056, .6, { f: 3900, ring: .024 }); }],
  pumpback: [.26, (o, s, r) => { slide(o, s, r, 0, .11, .75, 900, 2200); clank(o, s, r, .105, 1, { f: 1250, ring: .017, low: 190 }); clank(o, s, r, .118, .5, { f: 2700, ring: .012 }); }],
  pumpon: [.28, (o, s, r) => { slide(o, s, r, 0, .09, .7, 2200, 1000); clank(o, s, r, .088, 1, { f: 1450, ring: .019, low: 160 }); clank(o, s, r, .101, .6, { f: 3100, ring: .014 }); }],
  shell: [.2, (o, s, r) => { slide(o, s, r, 0, .06, .4, 1100, 1900); clank(o, s, r, .06, .8, { f: 1700, ring: .008, low: 340 }); clank(o, s, r, .082, .7, { f: 2900, ring: .009, low: 600 }); }],
  lift: [.12, (o, s, r) => { clank(o, s, r, .002, .8, { f: 2500, ring: .012, low: 450 }); slide(o, s, r, .006, .05, .3, 2300, 2900); }],
  brass: [.5, (o, s, r) => { [[.002, 1], [.095, .55], [.16, .3], [.2, .16]].forEach(([w, v]) => clank(o, s, r, w, v, { f: 4300, ring: .034, tick: .4 })); }],
  hull: [.3, (o, s, r) => { [[.002, 1], [.1, .5], [.16, .22]].forEach(([w, v]) => clank(o, s, r, w, v, { f: 1300, ring: .007, low: 420, tick: .5 })); }],
  cloth: [.2, (o, s, r) => slide(o, s, r, 0, .18, .6, 700, 1500)],
  hit: [.07, (o, s, r) => { clank(o, s, r, .0005, 1, { f: 2050, ring: .0055, low: 900, tick: 1.4 }); }],
  dink: [.4, (o, s, r) => { clank(o, s, r, .0005, 1, { f: 2350, ring: .05, low: 700, tick: 1.6 }); }],
};
function part(name, rate, n = 0) { const [long, make] = PART[name], o = new Float32Array(floor(rate * long)); make(o, rate, dice(n * 77 + name.length * 19 + name.charCodeAt(0))); return level(fade(o, rate, t => min(1, (long - t) / .02)), .9); }
window.AXGunSound = { shot, tail, part, GUN, PARTS: Object.keys(PART), SHOTS: 4 };
})();
