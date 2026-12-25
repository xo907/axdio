/* Axdio — The planet: how people move. const a = new Anim(person, { on: (what, detail) => {} }); the game sets a.s (a plain object, never replaced)
   and calls a.frame(dt, detail) once a frame: that sets all bones and the face. Nothing is played back: every motion is worked out from what
   somebody does right now, so it fits every speed, slope, build and beat. detail: 0 near, 1 middle (no fingers, no face), 2 far (may be called every few frames).
   a.hand('L' | 'R', matrix): where a fist is, in the group's space: y out of its top (where the thumb is), z the way the arm points; a.head(matrix), a.back(matrix),
   a.deck(matrix): where the record under their feet belongs. anim/ holds the parts: sheet.js what a pose is, body.js pose to bones, feet.js steps, the rest the motions. */
import { Body, IHEAD, ICHEST, IHAND } from '/web/app/planet/people/anim/body.js';
import { Feet, gait } from '/web/app/planet/people/anim/feet.js';
import { air, ride, glide, swim, dive, pickTrick } from '/web/app/planet/people/anim/ways.js';
import { Face } from '/web/app/planet/people/anim/face.js';
import { Springs } from '/web/app/planet/people/anim/springs.js';
import { idle, shake } from '/web/app/planet/people/anim/idle.js';
import { ACTS } from '/web/app/planet/people/anim/acts.js';
import '/web/app/planet/people/anim/dances.js';
import '/web/app/planet/people/anim/deeds.js';
import { HOLDS } from '/web/app/planet/people/anim/holds.js';
import { clamp, ease, spring, chance, wander, damp, H } from '/web/app/planet/people/anim/sums.js';
import { sheet, stand, leg, arm, LL, LR, AL, AR, SQ, RY, PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, BR, HX, HY, HZ, ST, FWD, OUT, WF, GR, KN } from '/web/app/planet/people/anim/sheet.js';
const { sin, cos, abs, min, max, hypot, PI } = Math;
export { ACTS };
const k4 = new Float64Array(4), _g = new Float64Array(16), _p = new Float64Array(3), _q = new Float64Array(4), RIDE = .2;      // RIDE: how far one stands higher on a record than beside it
export class Anim {
  constructor(person, { on } = {}) {
    this.person = person; this.on = on; this.o = sheet(); this.body = new Body(); this.feet = new Feet((n, d) => this.tell(n, d)); this.home = new Float64Array([.012, .015, .16, .012, -.015, -.16]); this.key = ''; this.style = { swing: 1, bounce: 1, sway: 1, out: 0 }; this.face = new Face(); this.springs = new Springs(); this.dvx = this.dvy = this.dvz = this.uy = 0; this.merry = this.ears = this.flap = this.fiddle = 0; this.beat = this.wasBeat = this.heard = this.quiet = 0; this.did = 'idle'; this.didAt = 0; this.deed = null; this.u = this.wasU = 0; this.still = 0; this.dried = -9; this.H = AR; this.O = AL; this.e = -1; this.flicked = 0; this.say = this.above = 0; this.had = null; this.gaze = 1; this.eyes = 1; this.eye = 1.1; this.acting = false; this.time = this.t = this.since = this.go = 0; this.seed = 0; this.pull = 0; this.stroke = ''; this.lap = 1; this.jumps = 0; this.trick = 0; this.flip = 0; this.rode = this.goofy = false; this.drop = 0;
    // Springs [where, how fast]: knees give after a landing; the trunk leans with every start, stop and turn; what hangs swings behind.
    this.knee = new Float64Array(2); this.pitch = new Float64Array(2); this.tip = new Float64Array(2); this.curve = new Float64Array(2); this.hang = new Float64Array(2); this.vx = this.vz = this.vy = 0; this.bank = this.swing = 0;
    this.s = { mode: 'walk', speed: 0, side: 0, ahead: 0, turn: 0, lean: 0, rise: 0, vy: 0, left: 0, high: 0, feet: null, deep: 0, act: 'idle', actAt: 0, with: null, seat: null, top: 0, hold: null, look: null, talk: 0, mood: null, beat: 0, energy: 0, cold: 0, wet: 0, tired: 0, wind: { x: 0, z: 0 }, t: 0, seed: 0 };
  }
  tell(what, detail) { this.on?.(what, detail); }
  frame(dt, detail = 0) {
    const { s, o, body, feet, person } = this; if (person.bones !== this.bones) { this.bones = person.bones; body.fit(person); this.springs.fit(person); feet.known = false; body.known = false; this.eye = person.rest.head.y + .2 * body.m.k; } const m = body.m; body.dt = dt = clamp(dt, 1e-4, .12); this.time += dt; this.since += dt; const t = this.t = s.t || this.time; if (s.seed !== this.seed) { this.seed = s.seed || 0; this.goofy = chance(this.seed * 13 | 0, 5) > .62; } this.go = hypot(s.side, s.ahead); this.tick(s, dt);
    const key = s.mode === 'seat' ? 'seat ' + s.seat : s.mode; if (key !== this.key) { this.enter(this.key, key); this.key = key; }
    this.feel(dt); stand(o); this.breathe(o, t); this.gaze = this.eyes = 1; this.say = this.above = 0; this.merry *= 1 - min(1, dt * 3); this.ears = this.flap = 0; if (detail < 2) this.feelings(s);
    const way = s.mode; if (way === 'air') air(o, this); else if (way === 'ride') ride(o, this); else if (way === 'glide') glide(o, this); else if (way === 'swim') swim(o, this, dt); else if (way === 'dive') dive(o, this, dt); else if (way === 'seat') this.sitting(o, t); else { feet.step(dt, s, m, this.home, detail < 2 ? s.feet : null); this.standing(o, t, this.seed); gait(o, feet, s, m, this.style); feet.write(o, m); }
    this.still = way === 'walk' || way === 'held' ? 1 - ease(.05, .7, feet.u) : 0; this.acts(o, s, t, detail);
    if (way === 'walk' || way === 'held' || way === 'air' || way === 'ride') this.weight(o); if (this.drop) { this.drop *= Math.exp(-dt * 11); o[RY] += this.drop; if (abs(this.drop) < .002) this.drop = 0; }
    if (detail < 2) this.face.turn(o, this, dt, this.gaze); body.aim(o); body.finish(detail < 2); body.write(detail < 1); if (detail < 2) { this.face.frame(this, dt); this.springs.frame(this, dt, detail > 0); }
  }
  // The music's beat: s.beat, or an even one of their own while there's none.
  tick(s, dt) {
    this.wasBeat = this.beat; const b = s.beat || 0; if (b !== this.heard) { const far = b - this.beat; this.heard = b; this.quiet = 0; if (abs(far) > .6) { this.beat = this.wasBeat = b; if (this.deed && this.known) this.body.change(.25, this.deed.feet); } else this.beat += far * (1 - .5 * damp(20, dt)); } else if ((this.quiet += dt) > .4) this.beat += dt * 1.87;
    this.known = true;
  }
  /* What they do on purpose, or, if that's nothing, what people do who do nothing. */
  acts(o, s, t, detail) {
    const way = s.mode, seat = way === 'seat'; if (s.act !== this.did || s.actAt !== this.didAt) { const was = this.deed; this.did = s.act; this.didAt = s.actAt; const A = this.deed = ACTS[s.act] || null; const late = t - s.actAt; this.begun = late >= 0 && late < 3600 ? s.actAt : t; this.u = this.wasU = t - this.begun; if (A || was) this.body.change(A?.quick || .26, !!(A?.feet || was?.feet)); }
    let A = this.deed; this.wasU = this.u; this.u = t - this.begun; if (A?.long && this.u > A.long + .02) { this.body.change(.3, A.feet); A = this.deed = null; } const T = s.hold && way !== 'swim' && way !== 'dive' && way !== 'glide' ? HOLDS[s.hold] || null : null; this.e = T && !T.both ? s.hold === 'cards' ? -1 : 1 : chance(this.seed * 19 | 0, 8) < .11 ? 1 : -1; this.H = this.e > 0 ? AL : AR; this.O = this.e > 0 ? AR : AL;
    const fits = A && (seat ? A.sits : way === 'walk' || way === 'held' ? A.moves || this.still > .3 : A.moves && (way === 'ride' || way === 'air')); if (!!fits !== this.acting) { this.acting = !!fits; if (A) this.body.change(.26, A.feet); } if (fits) this.fiddle = 0; if (fits) A.play(o, this, this.u, this.beat, seat ? 0 : this.still); else if (!seat && detail < 2) { idle(o, this, this.still); shake(o, this, t - this.dried, this.still); }
    if (T !== this.had) { this.had = T; this.body.change(.3, false); } if (T && !(fits && A.thing)) T.play(o, this); if (T === HOLDS.up) this.above = 1;
  }
  // A motion goes over to another pose of its own, quickly: n says which it's in.
  flick(n, time) { if (n !== this.flicked) { this.flicked = n; this.body.change(time, false); } }
  // Has this act just come by x seconds (counted again every 1 / n seconds)? Has the beat just come by x (n times a beat)?
  past(n, x) { const p = this.u * n - x; return Math.floor(p) > Math.floor(this.wasU * n - x) && this.u > this.wasU && (n !== 1 || p < 1); }
  beatPast(x, n = 1) { return Math.floor(this.beat * n - x) > Math.floor(this.wasBeat * n - x) && this.beat - this.wasBeat < .5; }
  lands(hard) { LAND.hard = hard; this.tell('step', LEFT); this.tell('step', RIGHT); this.knee[1] -= hard * .4; }
  // As high as a hand gets with ease, in metres from the floor; share: of that.
  reachUp(share) { const m = this.body.m; return (m.shoulder + m.arm * .93) * share; }
  // Something else begins.
  enter(was, now) {
    const b = this.body, F = this.feet; this.since = 0; if (now === 'ride') this.drop -= RIDE; else if (was === 'ride') this.drop += RIDE;
    if (now === 'air') { this.kick = F.u > .6 ? (F.f[0].down ? 1 : -1) : 0; this.rode = was === 'ride'; if (this.rode) this.trick = pickTrick(this.seed, ++this.jumps); b.change(.16); } else if (was === 'air') { const hard = clamp(-this.vy / 15); this.knee[1] -= .5 + 1.9 * hard; b.change(now === 'ride' ? .2 : .12); LAND.hard = hard; if (now !== 'swim') this.tell('land', LAND); F.known = false; if (F.u > .3) F.phase = this.kick < 0 ? .5 : 0; } else b.change(now === 'swim' || now === 'dive' || was === 'swim' ? .4 : .3);
    if (now !== 'walk' && now !== 'held') F.known = false; if (now !== 'air') this.rode = false; if (now === 'swim') this.stroke = ''; else if ((was === 'swim' || was === 'dive') && now === 'walk') this.dried = this.t;
  }
  // What getting about feels like.
  feelings(s) {
    const F = this.face, way = s.mode, go = this.go, v = s.vy || 0; if (way === 'walk') { const r = ease(5, 7.2, go); if (r > 0) { F.show('happy', .5 * r); F.part(1, .16 * r + .08 * r * sin(this.t * 9)); } if (this.knee[1] < -.9) F.show('effort', .7); } else if (way === 'air') { this.flap = clamp(v * .3); if (this.rode) { F.show('joy', .9); this.merry = 1; } else if (s.left > .85) F.show('wow', ease(.85, 1.2, s.left)); else F.show('joy', .55 * clamp(v * .4 + .4)); this.ears = clamp(v * .1, -.6, .5); }
    else if (way === 'ride') { F.show('joy', .35 + .45 * ease(6, 17, go)); this.merry = max(this.merry, .4); this.ears = -.5 * ease(5, 16, go); } else if (way === 'glide') { F.show('joy', .7); if (v < -3) F.show('wow', .35); this.ears = -.4; this.flap = .15; } else if (way === 'swim') { if (this.stroke === 'crawl') F.show('puff', .45); else F.show('happy', .6); } else if (way === 'dive') { F.show('puff', 1); this.ears = -.3; }
  }
  // What starts, stops, turns and landings do to a body with weight.
  feel(dt) {
    const s = this.s, ax = clamp((s.side - this.vx) / dt, -60, 60), az = clamp((s.ahead - this.vz) / dt, -60, 60); this.dvx = ax * dt; this.dvz = az * dt; this.dvy = clamp((s.vy || 0) - this.uy, -9, 9); this.uy = s.vy || 0; this.vx = s.side; this.vz = s.ahead; if (s.mode === 'air' || s.mode === 'glide') this.vy = s.vy; const turn = clamp((s.turn || 0) * s.ahead * .018 + (s.lean || 0) * .16 * min(1, abs(s.ahead) * .3), -.34, .34);
    spring(k4, 2.3, .62, dt); step(this.pitch, k4, clamp(az * .011, -.3, .3)); step(this.tip, k4, clamp(-ax * .008, -.2, .2) + turn); spring(k4, 2.9, .5, dt); step(this.knee, k4, 0); spring(k4, 1.5, .55, dt); step(this.curve, k4, clamp(s.lean || 0, -1, 1)); this.bank = clamp(this.curve[0], -1.25, 1.25); spring(k4, .85, .32, dt); step(this.hang, k4, this.bank); this.swing = this.bank - this.hang[0];
  }
  weight(o) { const k = this.knee[0], p = this.pitch[0], ride = this.s.mode === 'ride' ? .4 : 1; o[PY] += clamp(k, -.16, .05); o[SQ] += clamp(-k * .7, -.06, .1); o[SX] += clamp(-k * 1.6, -.1, .3); o[HX] += clamp(-k * 1.3 + this.knee[1] * .03, -.2, .25) - p * .4 * ride; o[PIT] += p * ride; if (ride === 1) { o[TIP] += this.tip[0]; o[SZ] += this.tip[0] * .4; } o[AL + OUT] += clamp(-k * 2.4, -.2, .4); o[AR + OUT] += clamp(-k * 2.4, -.2, .4); }
  breathe(o, t) { const b = sin(t * (1.9 + min(2.5, this.go * .5)) + this.seed * 7); o[BR] = b * (.45 + .3 * min(1, this.go * .3)) + .2; o[PY] += b * .0016; }
  standing(o, t, sd) {
    const w = 1 - ease(.05, .8, this.feet.u); if (w <= 0) return; const shift = wander(t * .34, sd), q = ease(-.35, .35, shift) * 2 - 1;
    o[PX] += q * .026 * w; o[TIP] += -q * .05 * w; o[SZ] += q * .075 * w; o[YAW] += q * .05 * w; o[SY] -= q * .06 * w; o[HZ] += -q * .04 * w + wander(t * .5, sd + 3) * .03 * w; o[HX] += wander(t * .37, sd + 5) * .03 * w; o[PY] -= .004 * abs(q) * w; const l = q > 0 ? LR : LL; o[l + KN] += abs(q) * .12 * w;
    for (const a of [AL, AR]) { const e = a === AL ? 1 : -1; o[a + FWD] += (wander(t * .6, sd + e) * .05 + .02) * w; o[a + OUT] += (wander(t * .45, sd + 4 * e) * .025 - e * q * .03) * w; }
  }
  sitting(o, t) {
    const s = this.s, m = this.body.m, top = s.top || 0, K = m.K, sd = this.seed, floor = top < .12, front = (s.front ?? .17); const y = (top + .078 * m.girth - m.hipH) / K, shinLong = m.legB + m.ankle;
    o[PY] = y; o[PZ] = floor ? -.06 : (front - m.legA + .015) / K; o[PIT] = floor ? -.12 : -.05; o[SX] = .12; o[HX] = -.02 + wander(t * .4, sd) * .04; o[ST] = .6; for (const a of [AL, AR]) { arm(o, a, floor ? -.35 : .32, floor ? .5 : .24, floor ? -.1 : -.2, floor ? .12 : .72); o[a + WF] = floor ? -.7 : .1; o[a + GR] = .15; }
    for (const [l, e] of [[LL, 1], [LR, -1]]) { if (floor) leg(o, l, 1.36, .2, .22 + .1 * e, -.1); else { const dangle = top + .078 * m.girth > shinLong * 1.02, sw = dangle ? sin(t * 2.1 + e * 1.3 + sd) * .2 : 0; leg(o, l, dangle ? 1.5 : 1.45, .09, (dangle ? 1.25 : 1.45) + sw, dangle ? .25 : 0); } }
  }
  /* ---- For things held and worn ---- */
  hand(side, out) { const b = this.body, i = IHAND + (side === 'L' ? 0 : 1), u = side === 'L' ? 1 : -1, h = b.m?.hand || 1; if (!b.m) return out.identity(); b.place(i, u * H * .022 * h, -H * .058 * h, 0, _p); return this.matrix(out, i, u); }
  // Where a thing in both hands belongs: between the palms, or over the head when it's held up; upright, turned like the chest.
  both(out) {
    const b = this.body; if (!b.m) return out.identity(); const h = b.m.hand; b.place(IHAND, H * .022 * h, -H * .058 * h, 0, _p); const x = _p[0], y = _p[1], z = _p[2]; b.place(IHAND + 1, -H * .022 * h, -H * .058 * h, 0, _p); _p[0] = (_p[0] + x) / 2; _p[1] = (_p[1] + y) / 2; _p[2] = (_p[2] + z) / 2; if (this.above > 0) { const S = b.m.skull, k = this.above, mx = _p[0], my = _p[1], mz = _p[2]; b.place(IHEAD, S[0], S[1] + S[4] + .06, S[2], _p); _p[0] = mx + (_p[0] - mx) * k; _p[1] = my + (max(my, _p[1]) - my) * k; _p[2] = mz + (_p[2] - mz) * k; }
    b.turned(ICHEST, _q, 0); const l = hypot(_q[1], _q[3]) || 1; _q[0] = _q[2] = 0; _q[1] /= l; _q[3] /= l; return this.fill(out, 0);
  }
  head(out) { const b = this.body; if (!b.m) return out.identity(); const S = b.m.skull; b.place(IHEAD, S[0], S[1], S[2], _p); return this.matrix(out, IHEAD, 0); }
  back(out) { const b = this.body; if (!b.m) return out.identity(); b.place(ICHEST, 0, .05 * b.m.trunk, -.1 * b.m.girth, _p); return this.matrix(out, ICHEST, 0); }
  // The record under their feet: its middle's top; in a trick it may turn over.
  deck(out) { const b = this.body, f = this.rode ? this.flip * PI * 2 : 0, q = b.rootQ, z = sin(f / 2), w = cos(f / 2), lift = this.rode ? max(0, (min(b.feet[1], b.feet[4]) - (b.m?.ankle || 0))) : 0; _q[0] = q[0] * w + q[1] * z; _q[1] = q[1] * w - q[0] * z; _q[2] = q[2] * w + q[3] * z; _q[3] = q[3] * w - q[2] * z; _p[0] = b.at[0]; _p[1] = b.at[1] + lift - (f && f < 6.28 ? .1 * sin(f / 2) : 0); _p[2] = b.at[2]; return this.fill(out, 0); }
  // u: the fist's own axes on the left (1), the right (-1), or the bone's (0).
  matrix(out, i, u) { this.body.turned(i, _q, 0); return this.fill(out, u); }
  fill(out, u) {
    const x = _q[0], y = _q[1], z = _q[2], w = _q[3], e = _g; e[0] = 1 - 2 * (y * y + z * z); e[1] = 2 * (x * y + z * w); e[2] = 2 * (x * z - y * w); e[4] = 2 * (x * y - z * w); e[5] = 1 - 2 * (x * x + z * z); e[6] = 2 * (y * z + x * w); e[8] = 2 * (x * z + y * w); e[9] = 2 * (y * z - x * w); e[10] = 1 - 2 * (x * x + y * y);
    if (u) for (let r = 0; r < 3; r++) { const X = e[r], Y = e[4 + r], Z = e[8 + r]; e[r] = H * (X + u * Y); e[4 + r] = Z; e[8 + r] = H * (u * X - Y); }
    const E = out.elements; for (let c = 0; c < 12; c += 4) { E[c] = e[c]; E[c + 1] = e[c + 1]; E[c + 2] = e[c + 2]; E[c + 3] = 0; } E[12] = _p[0]; E[13] = _p[1]; E[14] = _p[2]; E[15] = 1; return out;
  }
}
const LAND = { hard: 0 }, LEFT = { side: 'L', hard: .5 }, RIGHT = { side: 'R', hard: .5 };
// One step of a spring towards a place: s = [where, how fast].
function step(s, k, to) { const x = s[0] - to, v = s[1]; s[0] = to + k[0] * x + k[1] * v; s[1] = k[2] * x + k[3] * v; }
void [YAW];
