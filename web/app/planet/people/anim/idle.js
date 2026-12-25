/* Axdio — The planet: what somebody does while doing nothing. Everyone has their own way of standing, fidgets now and then, bobs along with the
   party's music, freezes, tires, shakes off water. All from the time and a number per person, so nothing has to be remembered. */
import { clamp, mix, ease, frac, wander, chance, TAU } from '/web/app/planet/people/anim/sums.js';
import { reach, palm, grip, AL, AR, LL, LR, SQ, PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, CX, CZ, HX, HY, HZ, FWD, OUT, EL, GR, UP, FO, LP, LW, LY, LZ, HIPS, CHEST, HEAD } from '/web/app/planet/people/anim/sheet.js';
const { sin, cos, abs, min, max, floor, PI } = Math, SIDES = [[AL, LL, 1], [AR, LR, -1]];
export const bump = (x, a, b, c, d) => ease(a, b, x) * (1 - ease(c, d, x));

/* ---- Ways to hold one's arms while standing ---- */
const HOLD = [
  null, null,
  (o, e, A) => { reach(o, A, HIPS, e * .128, .055, .03, .35); palm(o, A, -e * .75, -.35, -.35, -e * .15, -.35, .9); grip(o, A, .35, .5); },                                              // hands on hips
  (o, e, A) => { reach(o, A, HIPS, e * .035, .035 + (e > 0 ? .02 : 0), -.135, -.1); palm(o, A, 0, 0, -1, -e * .8, -.5, 0); grip(o, A, .4, .3); },                                        // behind the back
  (o, e, A) => { reach(o, A, HIPS, e * .03, .02, .15 + (e > 0 ? .022 : 0), -.1); palm(o, A, -e * .1, .1, -1, -e * .75, -.65, .1); grip(o, A, .3, .2); },                                   // one over the other in front
];
/* ---- Small things people do: [seconds, how, true if the hands have something to do]; x runs from 0 to 1, k: how much of it (0 at both ends) ---- */
const FIDGETS = [
  // Looks at a shoe, turning it on its heel
  [2.8, (o, a, x, k, e) => { const l = e > 0 ? LL : LR; o[PX] -= e * .03 * k; o[TIP] += e * .03 * k; o[l + LZ] += .05 * k; o[l + LP] -= .42 * k; o[l + LW] += k * (e * .15 + .35 * sin(x * TAU * 2.5)); o[SX] += .14 * k; o[SZ] += e * .06 * k; a.face.to(e * .25, -.75 * k); }],
  // Rocks on heels and toes
  [3.4, (o, a, x, k) => { const w = sin(x * TAU * 2.5); o[PZ] += .025 * w * k; o[PIT] -= .05 * w * k; o[LL + LP] += (w > 0 ? .5 : .3) * w * k; o[LR + LP] += (w > 0 ? .5 : .3) * w * k; o[PY] += .02 * max(0, w) * k; hands(o, 3); }, true],
  // Rolls the shoulders, stretches the neck to both sides
  [3.2, (o, a, x, k) => { const w = x * TAU * 1.5; for (const [A] of SIDES) { o[A + UP] += (.18 + .2 * sin(w * 1.5)) * k; o[A + FO] += .3 * cos(w * 1.5) * k; } o[HZ] += .4 * sin(w) * k; o[HX] += .12 * k; o[CX] -= .08 * k; a.face.show('calm', k * .9); }],
  // Swings both arms and lets them bump together in front
  [3, (o, a, x, k) => { const w = sin(x * TAU * 3 - .6); for (const [A, , e] of SIDES) { o[A + FWD] += .75 * w * k; o[A + OUT] += (-.12 * w + .04) * k; o[A + EL] += .3 * max(0, w) * k; } o[SX] += .06 * w * k; o[PY] -= .012 * abs(w) * k; }, true],
  // Pulls the jacket straight
  [2, (o, a, x, k) => { const tug = bump(x, .3, .4, .45, .6) + bump(x, .6, .68, .72, .85); for (const [A, , e] of SIDES) { reach(o, A, HIPS, e * .1, .05 - .035 * tug, .125, .15); palm(o, A, -e * .3, 0, -1, -e * .1, -1, 0); grip(o, A, .8, .8); } o[CX] -= .1 * tug; o[HX] += .3 * k - .2 * tug; a.face.to(0, -.6 * k * (1 - tug)); }, true],
  // Rubs the neck
  [2.6, (o, a, x, k, e) => { const A = e > 0 ? AL : AR; reach(o, A, HEAD, e * .105, .0 + .02 * sin(x * 60), -.15, .7); palm(o, A, -e * .3, 0, 1, -e * .8, .5, -.2); grip(o, A, .15, .2); o[HX] += .16 * k; o[HZ] -= e * .14 * k; o[SZ] += e * .05 * k; a.face.show('unsure', .4 * k); }, true],
  // Looks far round to one side, as if somebody called
  [2.4, (o, a, x, k, e) => { a.face.to(e * 1.3 * k, .08); o[YAW] += e * .22 * k; o[SY] += e * .25 * k; o[PX] += e * .02 * k; }],
  // Up on the toes for a better view
  [2.2, (o, a, x, k, e) => { const w = ease(0, .3, k); o[LL + LP] += .75 * w; o[LR + LP] += .75 * w; o[SX] -= .06 * w; o[HX] -= .12 * w; o[SQ] -= .015 * w; a.face.to(e * .4 * sin(x * 7), .12); o[AL + OUT] += .12 * w; o[AR + OUT] += .12 * w; }],
  // Hums something, eyes shut, swaying
  [4, (o, a, x, k) => { const w = sin(x * TAU * 2); o[PX] += .022 * w * k; o[SZ] += .06 * w * k; o[HZ] += .13 * w * k; o[HX] -= .06 * k; a.face.show('bliss', k); }],
  // A hand in front of the mouth: a small cough, or a yawn
  [2.2, (o, a, x, k, e) => { const A = e > 0 ? AL : AR; reach(o, A, HEAD, e * .02, .05, .27, .1); palm(o, A, 0, .1, -1, -e * .9, .4, 0); grip(o, A, .55, .3); a.face.show(a.s.tired > .3 ? 'yawn' : 'focus', k * .8); o[HX] += .12 * k + .05 * sin(x * 30) * k; }, true],
];
const hands = (o, n) => { const f = HOLD[n]; if (f) for (const [A, , e] of SIDES) f(o, e, A); };

/* Standing about: w is how much they really stand (0: they walk). */
export function idle(o, a, w) {
  const s = a.s, t = a.t, sd = a.seed, n0 = sd * 97 | 0, cold = s.cold || 0, tired = s.tired || 0, free = !s.hold; if (w <= .02) { doing(a, 0); return; }
  // Along with the music: down on every beat, over to the other side on every second, some with a foot
  const E = ease(.12, .55, s.energy || 0) * w * (.55 + .45 * chance(n0, 1)), b = a.beat; if (E > .01) {
    const d = (.5 + .5 * cos(b * TAU)) ** 1.4, late = (.5 + .5 * cos((b - .1) * TAU)) ** 1.4, sw = sin(b * PI), kind = chance(n0, 2) * 3 | 0; o[PY] -= (.02 * d - .004) * E; o[HX] += (.13 * late - .04) * E; o[SX] += .035 * d * E; o[PX] += .018 * sw * E; o[SZ] += .05 * sw * E; o[HZ] -= .05 * sin((b - .15) * PI) * E; o[AL + UP] += .07 * late * E; o[AR + UP] += .07 * late * E; o[AL + EL] += (.25 + .12 * d) * E; o[AR + EL] += (.25 + .12 * d) * E;
    if (kind) { const l = kind > 1 ? LL : LR; o[l + LP] -= .34 * (1 - d) * E; o[PX] += (l === LL ? -.02 : .02) * E; } a.merry = max(a.merry, E * .5); a.face.show('happy', E * .5);
  }
  // Freezing: arms round oneself, shivering, from foot to foot
  if (cold > .35 && free) { doing(a, 9); const c = ease(.3, .7, cold) * w, sh = sin(t * 41) * .6 + sin(t * 57 + 1) * .4; for (const [A, , e] of SIDES) { reach(o, A, CHEST, -e * .1, .0 + (e > 0 ? .035 : -.005), .125 + (e > 0 ? .02 : 0), .05); palm(o, A, 0, 0, -1, -e, .25, 0); grip(o, A, .25, .2); o[A + UP] += .3 * c; } o[SX] += .14 * c; o[HX] += .08 * c; o[SY] += .02 * sh * c; o[HY] += .025 * sh * c; o[CZ] += .012 * sh * c; const f = sin(t * 3.1); o[PX] += .03 * f * c; o[LL + LY] += .03 * max(0, -f) * c; o[LR + LY] += .03 * max(0, f) * c; return; }
  if (tired > .35) { const c = ease(.35, .9, tired) * w, nod = ease(.4, 1, wander(t * .5, sd)) * ease(.6, .9, tired); o[SX] += .13 * c; o[HX] += .14 * c + .3 * nod; o[PY] -= .012 * c; o[AL + UP] -= .08 * c; o[AR + UP] -= .08 * c; o[PX] += .012 * wander(t * .6, sd + 1) * c; a.face.show('sleep', nod); }
  // A way of standing for half a minute or so, a fidget now and then. The arms change over by themselves (body.js).
  const n = t / 24 + chance(n0, 5), slot = floor(n), f = frac(n), way = chance(slot, n0) * 6.5 | 0, quiet = w > .9 && E < .25 && free, still = quiet && way > 1 && way < 5 && f > .02 && f < .97, m = t / 8.5 + chance(n0, 6), sl = floor(m), r = chance(sl, n0 + 3), i = r < .62 ? r / .62 * FIDGETS.length | 0 : -1, F = i < 0 ? null : FIDGETS[i], long = F ? F[0] / 8.5 : 1, x = F ? (frac(m) - chance(sl, n0 + 4) * (1 - long)) / long : 2, fid = F && x > 0 && x < 1 && (free || !F[2]) && w > .6;
  doing(a, fid && F[2] ? 10 + i : still ? way : 0); if (still && !(fid && F[2])) hands(o, way); if (fid) F[1](o, a, x, bump(x, 0, .22, .8, 1) * w, chance(sl, n0 + 8) < .5 ? 1 : -1);
}
const doing = (a, n) => { if (a.fiddle !== n) { a.fiddle = n; a.body.change(.42, false); } };
// Out of the water: shakes like a dog. u: seconds since.
export function shake(o, a, u, w) { const k = bump(u, .3, .45, .95, 1.3) * w; if (k <= 0) return; const x = sin(u * 46), y = sin(u * 46 - .9); o[SY] += .3 * y * k; o[YAW] += .1 * x * k; o[HY] -= .42 * sin(u * 46 - 1.9) * k; o[SX] += .2 * k; o[HX] += .12 * k; o[PY] -= .035 * k; for (const [A, , e] of SIDES) { o[A + OUT] += .45 * k; o[A + FWD] += .4 * y * e * k; o[A + GR] = mix(o[A + GR], 0, k); } a.face.show('effort', k); }
