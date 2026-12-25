/* Axdio — The planet: getting about other than on foot: in the air, on a record, under a glider, in the water.
   Each fills in a pose: (o the sheet, a the Anim). a.go: metres a second, a.bank: how far they lean into a curve (sprung). */
import { clamp, mix, ease, frac, wander, chance, TAU } from '/web/app/planet/people/anim/sums.js';
import { leg, foot, reach, palm, grip, lean, mirror, arm, wrist, AL, AR, LL, LR, RY, RZ, RX, SQ, RP, RT, RH, TURN, PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, CX, BR, HX, HY, HZ, ST, FWD, OUT, TW, EL, WF, WD, GR, TH, UP, KN, LP, WORLD } from '/web/app/planet/people/anim/sheet.js';
const { sin, cos, abs, min, max, PI, sqrt, hypot, atan2 } = Math, SIDES = [[AL, LL, 1], [AR, LR, -1]];
const wave = x => sin(x * TAU), bump = (x, a, b, c, d) => ease(a, b, x) * (1 - ease(c, d, x));

/* In the air. Up: a stretched leap. Over the top it hangs, coming down it reaches for the ground; a long way down it flails. */
export function air(o, a) {
  const s = a.s, t = a.t, left = s.left || 0, r = clamp(s.vy / 6.4, -1, 1), up = max(0, r), fall = ease(.25, -1, r), near = ease(.8, .1, s.high || 0) * ease(-1, -4, s.vy), go = min(1, a.go / 3.2), k = a.kick || 1, long = ease(.8, 1.7, left) * fall * (1 - near), hang = ease(0, .16, left);
  if (a.rode) { trick(o, a, left, near); return; }
  o[SQ] = -.07 * up * ease(.24, .03, left) - .02 * up; o[ST] = .55; o[SX] = mix(-.08, .1, fall) + near * .1; o[PIT] = .1 * go * (1 - fall) + long * .5; o[HX] = -.16 * up + fall * .12 + near * .12 - long * .3; o[SY] = k * .2 * go * (1 - fall); o[YAW] = -k * .14 * go; o[TIP] = -k * .05 * go * (1 - fall); o[HZ] = k * .06 * (1 - near);
  for (const [A, L, e] of SIDES) {
    const lead = e * k, flap = sin(t * 17 + e * .4) * fall * (1 - near), spin = long * (t * 11 + e * 1.4);
    o[A + FWD] = mix(.4 - lead * .5 * go, .15, fall) + near * .25 + long * .6 * sin(spin); o[A + OUT] = mix(1.95 - go * .3 - lead * .2 * go, 1.62, fall) + flap * .2 + long * .55 * cos(spin) - near * .25; o[A + EL] = mix(.3, .5, fall) + go * .4 * up; o[A + TW] = -.2; wrist(o, A, -.3 * up + .25 * flap); grip(o, A, -.08, 0); o[A + UP] = .12;
    const f = go > .3 ? (lead > 0 ? 1.2 : -.6) * go : .5 + e * k * .16, b = go > .3 ? (lead > 0 ? 1.3 : .9) * go + .2 : .95; leg(o, L, mix(mix(.05, f, hang), .5 + lead * .18 * (1 - near), fall * .9) - near * .12 + long * sin(t * 11 + e * 1.6) * .35, .08 + .1 * fall + long * .1, mix(mix(.1, b, hang), .75, fall * .9) - near * .35 + long * cos(t * 11 + e * 1.6) * .35, mix(.7, .1, max(fall, near)) - near * .4);
  }
}

/* On a record. Sideways like a surfer, looking where it goes; low when it's fast, over the inner edge in a curve. */
const HOME = .086;
export function ride(o, a) {
  const s = a.s, t = a.t, go = ease(.6, 3.5, a.go), fast = ease(4, 17, a.go), b = a.bank, hard = abs(b), sd = a.seed, deck = clamp((s.ahead || 0) * .006, -.1, .14) + clamp(s.rise || 0, -.8, .8) * -.6, wob = wander(t * 1.1, sd), sway = wander(t * .8, sd + 4);
  o[RP] = deck; o[RT] = .32 * b; const yaw = -mix(.7, 1.18, go), low = .05 * go + .055 * fast + .06 * hard + .012 * (1 + sin(t * 3.1)) * go;
  o[YAW] = yaw + b * .12; foot(o, LL, .015 - HOME, 0, mix(.13, .205, go), 0, yaw - .02); foot(o, LR, HOME - .015, 0, -mix(.11, .19, go), 0, yaw - .28); o[LL + KN] = .12 + .2 * go; o[LR + KN] = .1 + .22 * go;
  o[PY] = -.02 - low; o[PX] = b * .05 + sway * .012; o[PZ] = mix(0, .012, fast) + wob * .008; o[SY] = .5 * go + .15 + b * .18; o[PIT] = .1 * go + .08 * fast; lean(o, -.2 * b + sway * .05, .05 + .12 * fast - deck * .7); o[SX] += .06 + .5 * low; o[ST] = .92; o[HX] = .02 - .05 * fast; o[HY] = b * .3; o[HZ] = b * .14 - .03;
  arm(o, AL, .22 + wob * .1, mix(.5, 1.28, go) - b * .3 + sway * .08, 0, mix(.45, .28, go)); arm(o, AR, -.2 - .25 * go - wob * .1, mix(.5, 1.36, go) + b * .32 - sway * .1 + .2 * hard, -.2, mix(.5, .62, go)); wrist(o, AL, -.18 * go); wrist(o, AR, -.3 * go); grip(o, AL, .05, .05); grip(o, AR, .08, .1); if (a.goofy) mirror(o);
}
// A jump off (and back onto) the record: how far through it they are is guessed from how they fall.
function trick(o, a, left, near) {
  const s = a.s, fallT = (s.vy + sqrt(max(0, s.vy * s.vy + 36 * (s.high || 0)))) / 18, u = clamp(left / max(left + fallT, .2)), m = bump(u, .05, .3, .62, .92), kind = a.trick, big = ease(.35, .6, left + fallT); ride(o, a); o[RP] *= 1 - m; o[RT] *= 1 - m; o[PY] = mix(o[PY], -.02, m) + .03 * m; const e = a.goofy ? -1 : 1, lift = .13 * m; void near; void left;
  for (const L of [LL, LR]) { o[L + LY1] += lift + .04 * m; } o[RY] = .02 * m;
  if (kind === 0) { o[TURN] = -e * TAU * ease(.06, .9, u) * big; o[a.goofy ? AR + OUT : AL + OUT] = mix(1.2, .7, m); o[a.goofy ? AL + OUT : AR + OUT] = mix(1.3, .8, m); o[AL + EL] = o[AR + EL] = mix(.4, 1.3, m); }      // once round
  else if (kind === 1) { const A = a.goofy ? AL : AR, B = a.goofy ? AR : AL; o[PY] -= .09 * m; o[SX] += .5 * m; reach(o, A, 0, -e * .19, .07 + lift * .8, -.05, .3, m * big); o[B + OUT] = mix(o[B + OUT], 2.5, m); o[B + FWD] = mix(o[B + FWD], -.3, m); o[B + GR] = -.1; }       // a hand on its edge, the other one up
  else { o[SX] -= .35 * m; o[HX] -= .2 * m; for (const A of [AL, AR]) { o[A + OUT] = mix(o[A + OUT], 2.05, m); o[A + EL] = mix(o[A + EL], .15, m); o[A + FWD] = mix(o[A + FWD], -.15, m); o[A + GR] = -.12; } a.flip = big * ease(.1, .72, u); }           // arms wide, the record flips underneath
}
const LY1 = 1;

/* Under a glider: hands on its bar, the body hanging behind and swinging through the curves. */
export function glide(o, a) {
  const s = a.s, t = a.t, dive = ease(-2.4, -5, s.vy), slow = ease(-1.2, .8, s.vy), near = ease(2.6, .5, s.high ?? 9), b = a.bank, sd = a.seed, open = ease(0, .3, a.since), swing = a.swing; const pitch = mix(mix(.98, 1.38, dive), .55, max(slow * .6, near));
  o[RH] = 1; o[RP] = pitch; o[RT] = .42 * b; o[RY] = mix(.2, .26, dive) - near * .12 + sin(t * 1.7 + sd) * .012; o[RZ] = mix(-.13, -.2, dive) + near * .06; o[RX] = b * .1; o[PIT] = 0; o[SX] = -.22 - .1 * near; o[ST] = .72; o[HX] = .1 * dive - .05 + near * .22; o[HY] = b * .4; o[HZ] = -b * .12; o[SZ] = -b * .14; o[BR] += .2;
  const roll = -.5 * b, c = cos(roll), n = sin(roll); for (const [A, L, e] of SIDES) {
    const x = e * .315; reach(o, A, WORLD, x * c + b * .05, (mix(.93, .84, dive) + x * n) * a.body.m.H, mix(.335, .36, dive) * a.body.m.A, .5, open); o[A + OUT] = 1.7; o[A + EL] = .4; grip(o, A, .92, .9); o[A + WF] = -.25;
    const flut = sin(t * (5.2 + 2.5 * dive) + e * 1.7 + sd) * (.05 + .05 * dive), hang = e * swing * .25; leg(o, L, mix(-.12 - e * .07, -.04, dive) + near * .75 + flut + slow * .3, .07 * (1 - dive) + max(0, e * swing) * .22 + hang * .3, mix(.42 + e * .16, .1, dive) + near * .15 + abs(flut) * 1.2 + slow * .3, mix(.75, 1.05, dive) - near * 1.1); }
  o[YAW] += -swing * .22; o[TIP] += swing * .1;
}

/* ---- In the water. Its surface is .98 m over their zero. ---- */
export function swim(o, a, dt) {
  const s = a.s, v = a.go, was = a.stroke, kind = v < (was === 'tread' ? .5 : .3) ? 'tread' : v > (was === 'crawl' ? 3.05 : 3.45) ? 'crawl' : 'breast'; if (kind !== was) { a.stroke = kind; if (was) a.body.change(.45); if (kind !== 'tread') a.pull = .55; }
  o[RH] = 1; a.lap = (kind === 'tread' ? .62 : kind === 'crawl' ? mix(.86, 1.1, ease(3, 4.6, v)) : mix(.62, .98, ease(.4, 3, v))); const before = a.pull; a.pull += a.lap * dt; const p = frac(a.pull), full = (x) => Math.floor(a.pull - x) !== Math.floor(before - x); if (kind === 'tread') tread(o, a, p); else if (kind === 'breast') { breast(o, a, p, 0); if (full(.12)) a.tell('stroke', STROKE); } else { crawl(o, a, p); if (full(.02) || full(.52)) a.tell('stroke', STROKE); } void s;
}
const STROKE = { hard: .6 };
// Head over water: hands scull, legs go round like an egg beater.
function tread(o, a, p) {
  const t = a.t, sd = a.seed, b = sin(t * 2.3 + sd); o[RP] = .2; o[RY] = .185 + b * .014; o[RZ] = -.02; o[SX] = .06; o[ST] = .8; o[HX] = -.1; o[HY] = wander(t * .4, sd) * .35; o[TIP] = wander(t * .6, sd + 2) * .06;
  for (const [A, L, e] of SIDES) { const q = p + (e < 0 ? .5 : 0), sc = sin(t * 3.6 + sd); arm(o, A, .85 + .16 * sin(t * 3.6 + sd + 1.5), 1.02 + .3 * sc, .35, .42 - .14 * sc); wrist(o, A, .12 - .2 * sc, 0, -.35 * cos(t * 3.6 + sd)); grip(o, A, .08, .1); leg(o, L, .78 + .28 * wave(q), .42 + .16 * wave(q + .25), 1.35 + .55 * wave(q + .3), .2 + .4 * wave(q + .55), .2 * wave(q + .5)); }
}
/* Breaststroke: pull, breathe, tuck the legs, kick, glide. under: how much of it happens under water (0 to 1). */
function breast(o, a, p, under) {
  const v = clamp(a.go / 2.6), out = bump(p, .02, .24, .3, .5), inn = bump(p, .26, .46, .5, .66), tuck = bump(p, .34, .56, .6, .74), kick = bump(p, .6, .72, .76, .9), rise = bump(p, .16, .4, .48, .72), glide = 1 - max(out, inn, tuck, kick), tip = mix(1.32, 1.06, rise * (1 - under));
  o[RP] = mix(.95, tip, max(v, .4)); o[RY] = .375 + .05 * rise * (1 - under) - .02 * glide; o[RZ] = -.14 - .02 * kick + .03 * rise; o[SX] = -.3 - .22 * rise + .1 * glide; o[PIT] = .1 * tuck - .04; o[ST] = .84; o[HX] = .1 * glide - .1 * rise * (1 - under); o[HZ] = wander(a.t * .4, a.seed) * .06; o[BR] += rise;
  for (const [A, L, e] of SIDES) {
    arm(o, A, 2.78 - .62 * out - 1.32 * inn, .14 + .95 * out + .22 * inn, -.25 * inn + .2 * out, .1 + .35 * out + 1.95 * inn); wrist(o, A, .3 * out - .25 * inn, 0, -.5 * out + .2 * inn); grip(o, A, .02, .1); o[A + UP] = .16 * glide;
    leg(o, L, -.04 + .72 * tuck + .22 * kick + e * .02, .05 + .4 * tuck + .72 * kick, .08 + 1.95 * tuck + .62 * kick, .95 - 1.35 * tuck - 1.1 * kick, .35 * kick + .25 * tuck);
  }
}
// Crawl: arms go round against each other, the body rolls with them, legs flutter; a breath at every second stroke.
function crawl(o, a, p) {
  const roll = wave(p + .03), turn = bump(p, .5, .62, .8, .95); o[RP] = 1.4; o[RY] = .39; o[RZ] = -.13; o[YAW] = roll * .3; o[SY] = roll * .26; o[SX] = -.2; o[ST] = .55; o[HX] = -.3 - .1 * turn; o[HY] = -.95 * turn; o[HZ] = -.12 * turn; o[BR] += turn;
  for (const [A, L, e] of SIDES) {
    // Round it goes: in at the front, down and back under the body, out at the hip and over
    const q = frac(p + (e > 0 ? 0 : .5)), pull = ease(.08, .56, q), over = ease(.56, 1, q), f = 2.82 - 2.75 * pull - 3.53 * over, h = bump(q, .56, .72, .82, 1), c = bump(q, .1, .3, .4, .55); arm(o, A, f, .16 + .72 * h + .12 * c, -.2 * c, .1 + 1.25 * h + .85 * c); wrist(o, A, .15 * c - .25 * h); grip(o, A, .02, .1); o[A + UP] = .22 * (1 - pull) * (1 - h);
    const k = wave(p * 3 + (e > 0 ? 0 : .5)), late = wave(p * 3 + (e > 0 ? 0 : .5) - .14); leg(o, L, .02 + .24 * k, .05, .2 - .18 * late, .95 + .15 * late);
  }
}
/* Under water: along wherever they go; slow, they float with it. */
export function dive(o, a, dt) {
  const s = a.s, v = hypot(a.go, s.vy || 0), up = atan2(s.vy || 0, max(a.go, .25)), w = ease(.3, 1.2, v); a.lap = mix(.45, .95, clamp(v / 3)); a.pull += a.lap * dt; const p = frac(a.pull); breast(o, a, p, 1); o[RP] = mix(.55 + .08 * sin(a.t * .9 + a.seed), clamp(PI / 2 - .12 - up, .2, 2.7), w); o[RY] = .3 + .02 * sin(a.t * 1.1 + a.seed); o[RT] = a.bank * .4;
  if (v < .8) { const k = 1 - w; for (const [A, L, e] of SIDES) { o[A + FWD] = mix(o[A + FWD], 1 + .2 * sin(a.t * 1.3 + e), k); o[A + OUT] = mix(o[A + OUT], 1.1 + .25 * sin(a.t * 1.7), k); o[A + EL] = mix(o[A + EL], .5, k); o[L + TF1] = mix(o[L + TF1], .3 + .3 * sin(a.t * 1.6 + e * 1.5), k); o[L + KB1] = mix(o[L + KB1], .7 + .3 * cos(a.t * 1.6 + e * 1.5), k); } }
}
const TF1 = 10, KB1 = 13;
// Which trick comes next.
export const pickTrick = (seed, n) => Math.floor(chance(seed * 7 | 0, n) * 3);
void [PX, PZ, CX, WD, TH, LP, palm, RZ];
