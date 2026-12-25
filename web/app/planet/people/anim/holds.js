/* Axdio — The planet: things in their hands. What a hand does with a thing goes over everything else those arms would do; the rest of them walks,
   sits and dances on. A word nobody knows changes nothing. Things hang on a.hand('L' | 'R'): in the fist, its top is y.
   both: neither hand is free then. */
import { mix, wander } from '/web/app/planet/people/anim/sums.js';
import { arm, wrist, grip, reach, palm, AL, AR, CX, SX, SY, HX, WD, UP, CHEST, HEAD } from '/web/app/planet/people/anim/sheet.js';
const { sin, min, PI } = Math, SIDES = [[AL, 1], [AR, -1]];
// The right one, quiet: a little of the way still goes through it.
const right = (o, a, f, out, tw, el, g = .95) => { const s = sin(a.t * 1.3 + a.seed) * .02, w = sin(a.feet.phase * PI * 2) * .06 * min(1, a.go * .4); arm(o, AR, f + s + w, out, tw, el - s); wrist(o, AR, 0); grip(o, AR, g, .9); };
export const HOLDS = {
  carry: { both: true, play(o, a) { const s = wander(a.t * .6, a.seed) * .006; for (const [A, e] of SIDES) { reach(o, A, CHEST, e * .125, -.125 + s, .215, .22); palm(o, A, -e * .12, 1, 0, -e * .45, 0, .9); grip(o, A, .12, .05); o[A + UP] = .06; } o[CX] -= .06; o[HX] += .05; o[SY] *= .5; } },
  up: { both: true, play(o) { for (const [A] of SIDES) { arm(o, A, .1, 2.52, .85, .55); wrist(o, A, -.5, 0, .2); grip(o, A, .15, .1); o[A + UP] = .5; } o[SX] -= .05; } },
  hold: { play: (o, a) => right(o, a, .42, .24, 0, .85) }, lantern: { play: (o, a) => right(o, a, .62, .26, 0, .72) }, cup: { play: (o, a) => right(o, a, .42, .2, -.1, 1.42, .75) }, balloon: { play: (o, a) => right(o, a, .55, .36, 0, 1.55) }, umbrella: { play: (o, a) => right(o, a, .52, .14, -.25, 1.78) },
  sparkler: { play: (o, a) => right(o, a, 1.0, .42, .1, .85, .9) }, rod: { play: (o, a) => { right(o, a, .5, .22, 0, 1.15); o[AR + WD] = -.35; } }, cue: { play: (o, a) => { right(o, a, .62, .34, 0, 1.0); o[AR + WD] = .1; } }, net: { play: (o, a) => right(o, a, .35, .3, 0, 1.3) }, baton: { play: (o, a) => right(o, a, .4, .25, 0, 1.2, .8) }, spyglass: { play: (o, a) => right(o, a, .3, .22, 0, 1.0) },
  mic: { play: o => { reach(o, AR, HEAD, -.045, .03, .275, .35); palm(o, AR, .5, .15, -.85, .75, .1, .5); grip(o, AR, .95, .9); } },
  camera: { both: true, play(o) { for (const [A, e] of SIDES) { reach(o, A, CHEST, e * .075, -.045, .21, .3); palm(o, A, -e, .1, -.25, -e * .15, .5, .85); grip(o, A, .5, .4); } } },
  book: { play: o => { reach(o, AR, CHEST, -.11, -.08, .1, -.1); palm(o, AR, 1, .1, -.2, .1, -.6, .8); grip(o, AR, .45, .4); } },
  map: { both: true, play(o) { for (const [A, e] of SIDES) { reach(o, A, CHEST, e * .13, -.06, .235, .25); palm(o, A, -e * .5, .55, -.65, -e * .2, .6, .75); grip(o, A, .7, .7); } o[HX] += .2; } },
  cards: { play: o => { reach(o, AL, CHEST, .075, -.0, .23, .2); palm(o, AL, -.55, .1, -.8, -.35, .85, .35); grip(o, AL, .55, .3); } },
  guitar: { both: true, play: (o, a) => strings(o, a, 0) }, bass: { both: true, play: (o, a) => strings(o, a, 1) },
  tambourine: { play: (o, a) => right(o, a, .55, .3, 0, 1.3) }, flag: { play: (o, a) => right(o, a, .6, .3, 0, 1.45) }, letter: { play: (o, a) => right(o, a, .55, .2, 0, 1.25, .6) },
};
HOLDS.basket = HOLDS.box = HOLDS.nest = HOLDS.carry;
/* A guitar on its strap: the left hand on its neck (n: how far up, 0 to 1), the right one over the strings (down: how low, 0 to 1). bass: a longer neck. */
export function strings(o, a, bass = 0, n = .3 + .1 * wander(a.t * .4, a.seed), down = .5, press = 1) {
  reach(o, AL, CHEST, mix(.24, .16, n) + .03 * bass, mix(.0, -.05, n) + .02, .17 + .03 * n, .1); palm(o, AL, -.35, .72, -.6, -.45, .55, .7); grip(o, AL, mix(.35, .6, press), .5); reach(o, AR, CHEST, -.055, mix(-.105, -.165, down), .185, .55); palm(o, AR, .12, 0, -1, .88, -.42, .1); grip(o, AR, bass ? .35 : .55, .55); o[CX] -= .05;
}
