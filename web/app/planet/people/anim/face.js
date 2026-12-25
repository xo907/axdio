/* Axdio — The planet: faces, and where people look. A motion says what it feels like (a.face.show('joy', .8)), the mood does the rest; all of it
   on top of the face somebody has at rest. Eyes jump to what's interesting, the head follows and brings them back to the middle, the chest comes along
   if it's far. While somebody talks the mouth makes syllables. */
import { clamp, mix, ease, damp, chance, wander, spring, unspin } from '/web/app/planet/people/anim/sums.js';
import { HX, HY, HZ, SY, CX, SIZE } from '/web/app/planet/people/anim/sheet.js';
import { IHEAD } from '/web/app/planet/people/anim/body.js';
const { sin, cos, abs, min, max, atan2, asin, hypot } = Math;
const PARTS = ['smile', 'open', 'purse', 'skew', 'teeth', 'tongue', 'wide', 'grin', 'blinkL', 'blinkR', 'lookX', 'lookY', 'squint', 'widen', 'droop', 'arc', 'browIn', 'browUp', 'browL', 'browR', 'cheeks', 'puff'], N = PARTS.length;
export const F = Object.fromEntries(PARTS.map((n, i) => [n, i]));
const LOW = new Float64Array(N).fill(-1), HIGH = new Float64Array(N).fill(1); for (const n of ['open', 'purse', 'teeth', 'tongue', 'wide', 'grin', 'blinkL', 'blinkR', 'squint', 'widen', 'droop', 'cheeks', 'puff']) LOW[F[n]] = 0; HIGH[F.wide] = HIGH[F.cheeks] = 1.2; LOW[F.smile] = -1.1;
/* What to add to a face at rest. arc: how shut eyes lie: up is laughing, down asleep. browIn: the inner ends up (worried) or down (cross). */
const row = o => { const r = new Float64Array(N); for (const n in o) r[F[n]] = o[n]; return r; }, shut = (arc, o) => ({ blinkL: 1, blinkR: 1, arc, ...o });
export const FACES = Object.fromEntries(Object.entries({
  happy: { smile: .3, cheeks: .4, squint: .1, browUp: .2 }, joy: { smile: .45, open: .5, cheeks: .7, squint: .16, browUp: .5 }, laugh: shut(.86, { smile: .5, open: .8, cheeks: 1, browUp: .4 }), giggle: shut(.86, { smile: .4, open: .16, cheeks: 1, browUp: .25, browIn: .15 }), bliss: shut(.8, { smile: .35, cheeks: .7, browUp: .3 }),
  sad: { smile: -1.05, browIn: .95, browUp: -.1, droop: .22, squint: .08 }, cry: shut(-.02, { smile: -1.25, open: .4, browIn: 1.1, browUp: -.1, teeth: -.6, cheeks: .3 }), sorry: { smile: -.55, browIn: .8, squint: .1 },
  wow: { smile: -.15, open: .6, purse: .42, widen: 1, browUp: 1, teeth: -.5 }, gasp: { smile: -.6, open: .5, purse: .2, widen: 1, browUp: .85, browIn: .5 }, startle: { widen: .9, browUp: .8, open: .25, smile: -.3 }, fear: { smile: -.7, wide: .5, open: .16, grin: .5, widen: .7, browIn: 1, browUp: .3 },
  sleepy: { droop: .52, smile: -.22, browUp: .22, browIn: .15 }, sleep: shut(-.02, { smile: -.18, open: .06, browUp: .1 }), yawn: shut(-.05, { smile: -.6, open: 1, purse: .45, browUp: .7, browIn: .4, squint: .2, teeth: -.6 }), calm: shut(-.02, { smile: .06 }),
  proud: { smile: .34, droop: .3, browUp: .5, cheeks: .3 }, cheeky: { smile: .32, skew: .16, browL: .75, browR: -.3, squint: .2, cheeks: .3 }, smug: { smile: .25, skew: .18, droop: .34, browL: .5, browR: -.1 }, wink: { blinkL: 1, arc: .8, smile: .45, open: .22, skew: .08, browR: .55, cheeks: .7 },
  think: { smile: -.42, skew: .16, browL: .8, browR: -.35, purse: .3, squint: .08 }, focus: { smile: -.32, browIn: -.55, browUp: -.25, squint: .24 }, cross: { smile: -.9, browIn: -1, browUp: -.35, squint: .2 }, unsure: { smile: -.5, wide: .3, skew: .05, browIn: .55, browUp: .5 }, effort: { smile: -.2, wide: .4, grin: .75, squint: .5, browIn: -.6, browUp: -.4 },
  shy: { smile: .08, cheeks: 1.1, browIn: .55, droop: .16, purse: .12 }, love: { smile: .4, cheeks: 1, browUp: .35, browIn: .2, squint: .1 }, kiss: shut(.75, { smile: -.4, purse: 1, open: .1, cheeks: .6, browUp: .4 }), sing: { smile: .05, browUp: .45, browIn: .35, teeth: -.3 }, cool: { smile: .12, skew: .1, droop: .3, browL: .25, browR: .1 },
  puff: { purse: .55, smile: -.35, puff: 1, browUp: .3, widen: .2 }, chew: { smile: .15, cheeks: .5, puff: .35 }, sip: { purse: .8, smile: -.2, droop: .3, browUp: .3 }, cold: { smile: -.45, wide: .45, open: .06, grin: .65, browIn: .8, squint: .3 },
}).map(([n, o]) => [n, row(o)]));
const MOODS = { happy: ['happy', 1], calm: ['happy', .25], sad: ['sad', .9], surprised: ['wow', .75], sleepy: ['sleepy', 1], proud: ['proud', 1], cheeky: ['cheeky', 1], shy: ['shy', 1], worried: ['sorry', 1], cross: ['cross', .8] };
// Vowels and lips shut: open, round, wide.
const SAY = [[.72, .05, .15], [.42, 0, .55], [.24, 0, .7], [.56, .62, 0], [.3, 1, 0], [.02, .12, 0], [.5, .2, .1], [.12, .45, 0]];
const q = new Float64Array(4), v = new Float64Array(3), k4 = new Float64Array(4);
export class Face {
  constructor() { this.m = new Float64Array(N); this.now = new Float64Array(N); this.rest = new Float64Array(N); this.out = {}; for (const n of PARTS) this.out[n] = 0; this.mine = null; this.y = this.p = 0; this.ty = this.tp = 0; this.hy = new Float64Array(2); this.hp = new Float64Array(2); this.wait = 0; this.n = 0; this.blink = 0; this.syl = 0; this.sayN = 0; this.vow = new Float64Array(3); this.stress = 0; this.talk = 0; this.aim = 1; this.own = false; this.soft = 0; }
  // Feels like this right now, that much.
  show(name, k = 1) { const r = FACES[name], m = this.m; if (r) for (let i = 0; i < N; i++) m[i] += r[i] * k; }
  part(i, x) { this.m[i] += x; }
  // Looks there by itself (turned to its left, up), whatever the game says.
  to(yaw, up) { this.ty = yaw; this.tp = up; this.own = true; }
  /* Where they look. Fills in the head; follow: how much of it the motion leaves to it. */
  turn(o, a, dt, follow) {
    const s = a.s, L = s.look, sd = a.seed; let far = this.ty; if (!this.own) {
      if (L) { const l = hypot(L.x, L.z), y = atan2(L.x, L.z), back = abs(y) > 2.35; this.ty = back ? 0 : clamp(y, -1.5, 1.5); this.tp = back ? 0 : clamp(atan2(L.y - a.eye, max(l, .25)), -.95, .95); }
      else if ((this.wait -= dt) <= 0) { const n = this.n++, r = chance(n, sd * 31 | 0), c = chance(n, sd * 17 + 5 | 0), calm = 1 - .5 * min(1, a.go * .2); if (r < .42) { this.ty = (c - .5) * .16; this.tp = -.04; } else { this.ty = (c < .5 ? -1 : 1) * mix(.25, .95, abs(c - .5) * 2) * calm; this.tp = (chance(n, sd * 7 + 2 | 0) - .55) * .42 * calm; } this.wait = .7 + 3.1 * chance(n, sd * 3 + 9 | 0) * (r < .42 ? 1.3 : .8); }
    } far = abs(this.ty - this.y) + abs(this.tp - this.p); if (far > .5 && this.blink <= 0 && chance(this.n, 77) > .4) this.blink = .13; const e = damp(far > .1 ? 34 : 14, dt); this.y += (this.ty - this.y) * e; this.p += (this.tp - this.p) * e;
    // The head: most of the way when it's far, hardly at all when it's near
    const b = ease(.05, .5, abs(this.y)), hy = this.y * mix(.35, .78, b), hp = this.p * .62; spring(k4, 1.75, .92, dt); go(this.hy, k4, hy); go(this.hp, k4, hp); this.aim = follow; o[HY] += this.hy[0] * .86 * follow; o[HX] -= this.hp[0] * follow; o[HZ] += this.hy[0] * .07 * follow; o[SY] += this.hy[0] * .2 * follow * ease(.3, 1.1, abs(this.hy[0])); o[CX] -= this.hp[0] * .12 * follow; this.own = false;
  }
  // Syllables: how the mouth stands now. Gives also how much stress lies on it, for the head and the hands.
  speak(a, dt, k) {
    this.talk += (k - this.talk) * damp(12, dt); const V = this.vow; if ((this.syl -= dt) <= 0) { const n = this.sayN++, r = chance(n, a.seed * 11 | 0), end = k > .05 && chance(n, 3) < .085; this.word = end ? 5 : r * SAY.length | 0; this.syl = end ? .2 + r * .22 : .085 + .1 * chance(n, 9); if (!end && chance(n, 21) > .66) this.stress = 1; } const w = SAY[this.word || 0], e = damp(30, dt); for (let i = 0; i < 3; i++) V[i] += (w[i] - V[i]) * e; this.stress *= 1 - damp(6, dt);
    const t = this.talk, m = this.m; if (t > .01) { m[F.open] += V[0] * t * (.75 + .3 * this.stress); m[F.purse] += V[1] * t; m[F.wide] += V[2] * t * .8; m[F.smile] -= .12 * t; m[F.browUp] += (this.stress * .55 + wander(a.t * 1.3, a.seed) * .2) * t; m[F.teeth] -= .25 * t; }
  }
  // Sings a long vowel: which one, how loud (0 to 1).
  sing(i, k) { const w = SAY[i % 5], m = this.m; m[F.open] += w[0] * k * 1.1; m[F.purse] += w[1] * k * .85; m[F.wide] += w[2] * k * .4; }
  /* Onto the person, after the bones are set. */
  frame(a, dt) {
    const P = a.person, s = a.s, m = this.m, now = this.now, out = this.out, mood = P.mood, R = this.rest; if (!mood) return;
    // Another look has another face at rest: person.js puts it there itself.
    if (this.mine !== mood || abs(mood.smile - out.smile) > 1e-9 || abs(mood.arc - out.arc) > 1e-9 || abs(mood.skew - out.skew) > 1e-9) { this.mine = mood; for (let i = 0; i < N; i++) R[i] = mood[PARTS[i]] || 0; R[F.lookX] = R[F.lookY] = 0; if (R[F.blinkL] < 1 && R[F.blinkR] < 1) R[F.blinkL] = R[F.blinkR] = 0; }
    const w = MOODS[s.mood]; if (w) this.show(w[0], w[1] * (a.acting ? .5 : 1)); if (s.tired > .3) this.show('sleepy', (s.tired - .3) * .9); if (s.cold > .35) this.show('cold', (s.cold - .35) * 1.3); this.speak(a, dt, clamp((s.talk || 0) + a.say));
    // Eyes: what's left of the way when the head is where it is now
    const b = a.body; b.turned(IHEAD, q, 0); const cp = cos(this.p); unspin(v, 0, q, 0, sin(this.y) * cp, sin(this.p), cos(this.y) * cp); const ex = clamp(atan2(v[0], max(v[2], .08)) / .47, -.92, .92), ey = clamp(asin(clamp(v[1], -1, 1)) / .44, -.9, .9), g = a.eyes; m[F.lookX] += ex * g; m[F.lookY] += ey * g;
    if (this.blink > 0) { this.blink -= dt; m[F.blinkL] += 1; m[F.blinkR] += 1; } const k = damp(13, dt); for (let i = 0; i < N; i++) { const quick = i === F.lookX || i === F.lookY || i === F.open || i === F.purse; now[i] += (m[i] - now[i]) * (quick ? 1 : k); const x = R[i] + now[i]; out[PARTS[i]] = x < LOW[i] ? LOW[i] : x > HIGH[i] ? HIGH[i] : x; }
    // Shut eyes only lie the laughing way when they are shut: a blink on the way there stays a blink
    P.face(out); m.fill(0);
  }
}
function go(s, k, to) { const x = s[0] - to, u = s[1]; s[0] = to + k[0] * x + k[1] * u; s[1] = k[2] * x + k[3] * u; }
void [SIZE, max];
