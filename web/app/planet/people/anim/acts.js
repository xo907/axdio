/* Axdio — The planet: everything people can do on purpose. ACTS is the list: { name, kind, long: seconds (0: until something else), moves: it goes on
   while walking (arms, chest and head only), sits: also on a seat, two: with somebody, feet: it has its own footwork, play(o, a, u, b, w) }.
   play puts it into the pose o that's there already: u seconds since it began, b beats of the music, w how much they stand on their feet (0 when walking or sitting).
   One-handed things are written for "the" hand: a.H, on the side a.e (1 left, -1 right): the right one, unless it holds something or they're left-handed. a.O is the other one. */
import { clamp, mix, ease, frac, wander, TAU } from '/web/app/planet/people/anim/sums.js';
import { arm, arms, wrist, grip, reach, palm, leg, foot, lean, AL, AR, LL, LR, RX, RY, RZ, SQ, TURN, PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, CX, CY, CZ, BR, HX, HY, HZ, ST, FWD, OUT, TW, EL, WF, WD, WR, GR, TH, UP, FO, IK, IX, IY, IZ, SW, LP, LW, LY, LZ, LX, TO, KN, ROOT, HIPS, CHEST, HEAD, THIGH, OTHER, WORLD } from '/web/app/planet/people/anim/sheet.js';
import { bump } from '/web/app/planet/people/anim/idle.js';
const { sin, cos, abs, min, max, PI, floor, exp } = Math;
export const ACTS = {}, SIDES = [[AL, LL, 1], [AR, LR, -1]];
export function act(key, name, kind, long, more, play) { ACTS[key] = { name, kind, long, moves: false, sits: false, two: false, feet: false, ...more, play }; }
const UPPER = { moves: true, sits: true };
/* ---- What bodies do again and again ---- */
// A jump on the spot, x from 0 (leaves) to 1 (lands): how high it is then.
export const arc = x => (x <= 0 || x >= 1 ? 0 : 4 * x * (1 - x));
// Knees give: d metres, with a little squash.
export function dip(o, d) { o[PY] -= d; o[SQ] += d * .35; o[SX] += d * 1.2; o[HX] -= d * .6; }
// A swing that dies away after u = 0.
export const ring = (u, f, k) => (u < 0 ? 0 : exp(-u * k) * sin(u * f * TAU));

/* ---- Hellos ---- */
act('wave', 'Wave', 'hello', 2.2, UPPER, (o, a, u, b, w) => {
  const { H, O, e } = a, k = ease(0, .16, u), x = u * 2.6 * TAU, go = ease(.1, .3, u) * (1 - ease(1.85, 2.2, u)), sw = sin(x) * go, late = sin(x - .9) * go; arm(o, H, .5, 1.6 + .05 * sw, 1.22, 1.2 + .46 * sw); wrist(o, H, -.06, .32 * late, -.35); grip(o, H, .02 - .05 * go, 0); o[H + UP] = .22 * k + .04 * sw; o[H + IK] = 0;
  o[SZ] -= e * (.1 + .025 * sw); o[TIP] += e * .03 * w; o[PX] -= e * .022 * w; o[HZ] += e * (.12 + .05 * sin(x - 1.6) * go); o[SY] += e * .1; o[O + OUT] += .06; o[LL + LP] += .28 * bump(u, .02, .16, .2, .42) * w; o[LR + LP] += .28 * bump(u, .02, .16, .2, .42) * w; dip(o, .03 * bump(u, .28, .4, .42, .6) * w); a.face.show('joy', .85); a.merry = max(a.merry, .7); a.ears = .4; a.gaze = .85;
});
act('bigwave', 'Big wave', 'hello', 2.8, UPPER, (o, a, u, b, w) => {
  const x = u * 1.55 * TAU, go = bump(u, 0, .25, 2.5, 2.8), sw = sin(x) * go; for (const [A, , e] of SIDES) { arm(o, A, .05, 2.42 - .42 * sw * e, .3, .28 + .12 * sin(x - .8)); wrist(o, A, 0, .3 * sin(x - .9) * e, -.3); grip(o, A, -.06, 0); o[A + UP] = .4; } const hop = frac(u * 1.55), y = arc((hop - .15) / .6) * go * w; o[RY] += .085 * y; dip(o, .045 * (1 - ease(0, .12, hop) + ease(.8, 1, hop)) * go * w); o[SZ] += .14 * sw; o[PX] += .02 * sw * w; o[HZ] -= .1 * sin(x - .6) * go; o[SQ] -= .03 * y; o[LL + LP] += .7 * min(1, y * 2); o[LR + LP] += .7 * min(1, y * 2); if (w > .5 && a.past(1.55, .75)) a.lands(.35); a.face.show('joy', 1); a.merry = 1; a.ears = .6;
});
act('nod', 'Nod', 'hello', .8, UPPER, (o, a, u) => { const n = .34 * bump(u, 0, .14, .16, .3) + .24 * bump(u, .32, .45, .48, .66); o[HX] += n - .06 * bump(u, 0, .05, .05, .12); o[SX] += n * .16; a.face.show('happy', .7); a.gaze = .8; });
act('bow', 'Bow', 'hello', 1.8, {}, (o, a, u, b, w) => {
  const { H, O, e } = a, k = ease(.12, .55, u) * (1 - ease(1.05, 1.6, u)), up = bump(u, 0, .12, .14, .3); o[PIT] += .42 * k * w; o[PZ] -= .05 * k * w; o[SX] += .42 * k - .08 * up; o[HX] += .2 * k - .12 * up; o[ST] = mix(o[ST], .1, k); reach(o, H, CHEST, -e * .015, -.035, .15, .1); palm(o, H, 0, 0, -1, -e * .95, .2, 0); grip(o, H, .1, .1); arm(o, O, mix(.1, -.35, k), mix(.35, 1.15, k), 0, .25); wrist(o, O, -.25, 0, .4 * k); grip(o, O, .02, 0); o[LR + LZ] -= .05 * k * w * (e > 0 ? -1 : 1); o[LR + LP] += .25 * k * w; a.face.show('calm', k * .95); a.face.show('happy', .8); a.gaze = 1 - k; a.eyes = 1 - k;
});
act('highfive', 'High five', 'together', 1.1, { two: true }, (o, a, u, b, w) => {
  // Hands meet .38 seconds after it began, halfway between the two
  const { H, O, e } = a, d = clamp(a.s.with?.d ?? 1.15, .5, 2.2), back = bump(u, 0, .16, .18, .34), hit = ease(.2, .38, u) * (1 - ease(.5, .82, u)), after = ring(u - .38, 3, 6), in_ = ease(.08, .38, u) * (1 - ease(.55, 1.02, u)), way = clamp(d / 2 - .4, -.12, .62), hop = arc((u - .14) / .36), home = arc((u - .6) / .36);
  o[RZ] += way * in_ * w; o[RY] += (.05 + .07 * clamp(way * 2.5)) * hop * w + .025 * home * w; dip(o, (.05 * bump(u, 0, .1, .12, .2) + .04 * bump(u, .48, .54, .56, .7)) * w); o[PIT] += (.14 * hit - .06 * back) * w; o[SX] += .08 * hit - .1 * back; o[SY] += e * (.28 * back - .42 * hit + .06 * after); o[YAW] += e * (.12 * back - .2 * hit) * w; o[HX] -= .1 * hit; o[ST] = .8;
  arm(o, H, -.25, 2.15, .9, 1.3); wrist(o, H, -.3, 0, -.4); grip(o, H, -.1, 0); o[H + UP] = .35; const y = a.reachUp(.98); reach(o, H, WORLD, e * .02, y + .03 * after, way * in_ * w + clamp(d / 2 - way * in_ * w, .2, .44) - .03 * abs(after), .5, hit); palm(o, H, 0, .12, 1, 0, 1, -.1, hit); arm(o, O, -.4 * hit + .2 * back, .55 + .35 * hit, 0, .7); grip(o, O, .5, .4);
  o[LL + LP] += .7 * hop * w; o[LR + LP] += .7 * hop * w; if (a.past(1, .38)) a.tell('clap', CLAP); if (w > .5 && u > .5 && a.past(1, .5)) a.lands(.4); a.face.show('joy', 1); a.merry = 1; a.gaze = .7; a.ears = .5;
});
const CLAP = { hard: 1 };

/* ---- Feelings ---- */
act('cheer', 'Cheer', 'feeling', 1.6, { moves: true, sits: true }, (o, a, u, b, w) => {
  // Hops on the beat, arms thrown up; the first one winds up
  const f = frac(b), wind = 1 - ease(.02, .3, u), y = arc((f - .16) / .66) * ease(.08, .25, u) * (1 - ease(1.45, 1.6, u)), down = (1 - ease(.0, .15, f)) + ease(.84, 1, f), pump = sin((f - .1) * TAU); o[RY] += .13 * y * w; o[SQ] -= .05 * y * w; dip(o, (.06 * down + .05 * wind) * w); for (const [A, L, e] of SIDES) { arm(o, A, .1 * sin(b * PI + e), mix(1.1, 2.5 + .1 * pump, 1 - wind), .35, mix(1.5, .3 - .14 * pump, 1 - wind)); wrist(o, A, -.1); grip(o, A, .95, .9); o[A + UP] = .42 * (1 - wind); o[L + LP] += (.85 * min(1, y * 2) + .3 * wind) * w; o[L + KN] += .15; o[L + LX] += e * .02 * w; }
  o[SX] -= .12 * (1 - wind); o[HX] -= .16 * (1 - wind) - .05 * down; o[HZ] += .07 * sin(b * PI); if (w > .5 && a.beatPast(.82)) a.lands(.4); a.face.show('joy', 1); a.face.part(1, .25 * y); a.merry = 1; a.ears = .5; a.gaze = .6;
});
act('clap', 'Clap', 'feeling', 2.4, UPPER, (o, a, u, b, w) => {
  // Four claps a second at most, on the beat's halves
  const p = frac(b * 2), open = sin(PI * clamp((p - .08) / .84)) ** .8, x = .012 + .13 * open; for (const [A, , e] of SIDES) { reach(o, A, CHEST, e * x, -.02 + .012 * open, .235 - .02 * open, .35); palm(o, A, -e, .1 * e, 0, 0, .62, .78); grip(o, A, -.03, 0); } const nod = (1 - open); dip(o, .016 * nod * w); o[HX] += .06 * nod - .05; o[HZ] += .06 * sin(b * PI); o[SZ] += .03 * sin(b * PI); o[CX] -= .04; if (a.beatPast(0, 2)) a.tell('clap', SOFT); a.face.show('joy', .75); a.merry = max(a.merry, .8); a.gaze = .9;
});
const SOFT = { hard: .5 };
