/* Axdio — The planet: how one gets about: walking, running, jumping, swimming, gliding, and riding a record. All sums in
   metres and seconds, worked out in small steps of the same length, so everybody moves alike at any frame rate.
   State: d (where, a direction), y (height over the sea), f (which way the body looks), v (speed along the ground, a vector
   in space), vy, mode: 'walk' | 'air' | 'swim' | 'glide' | 'ride' | 'held' (something else moves them). */
import * as T from '/web/app/planet/lib/three.js';
import { R, tangent, clamp, damp } from '/web/app/planet/core/math.js';
import { waveAt } from '/web/app/planet/core/water.js';
const V = T.Vector3, DT = 1 / 90, G = 17;
export const PACE = { walk: 3.1, run: 7.2, swim: 2.6, dash: 4.4, ride: 15, glide: 11, jump: 6.4, tall: 1.45, r: .28 };
export class Walk {
  constructor(terrain, solids) { this.terrain = terrain; this.solids = solids; this.d = new V(0, 1, 0); this.f = new V(0, 0, 1); this.v = new V(); this.y = 0; this.vy = 0; this.mode = 'walk'; this.left = 0; this.since = 1; this.press = 1; this.air = 0; this.on = { thing: null, shape: null }; this.lakes = []; this.events = []; this.gear = { glider: true, disc: true }; this.lean = 0; this.boost = 0; }
  // Puts someone down somewhere.
  put(d, f, y) { this.d.copy(d).normalize(); if (f) tangent(this.f.copy(f), this.d); this.v.set(0, 0, 0); this.vy = 0; this.y = y ?? this.solids.floor(this.d, 1e4); this.mode = 'walk'; this.air = 0; }
  // How high the water stands at d (or far below, where there is none).
  water(d) { let h = -1e3; for (const l of this.lakes) if (l.d.dot(d) > l.c) h = Math.max(h, l.level); return h > -1e3 ? h : 0; }
  /* want: { dir: where to (unit vector along the ground, or null), run, jump (held), ride (on the record), down }, dt seconds, time for the waves. */
  move(dt, want, time = 0) { this.left = Math.min(this.left + dt, .25); if (want.jump && !this.was) this.press = 0; this.was = !!want.jump; while (this.left >= DT) { this.left -= DT; this.step(DT, want, time); } }
  step(dt, w, time) {
    const { d, v, f, terrain, solids } = this; if (this.mode === 'held') return; this.press += dt; this.since += dt; const go = w.dir ? _w.copy(w.dir) : _w.set(0, 0, 0); if (w.dir) tangent(go, d); const wet = this.water(d) + (this.mode === 'swim' ? waveAt(_a.copy(d).multiplyScalar(R), time) * .6 : 0), ground = solids.floor(d, this.y, PACE.r, this.on), deep = wet - ground;
    // Which way of moving it is now
    const swims = deep > 1.02 && this.y < wet - .78; if (this.mode === 'swim' ? deep < .92 : false) this.mode = 'walk'; if (swims && this.mode !== 'swim' && !(this.mode === 'ride' && v.length() > 7)) { if (this.mode === 'air' || this.mode === 'glide') this.events.push(['splash', Math.min(1, -this.vy / 12)]); this.mode = 'swim'; this.vy *= .3; }
    const grounded = this.mode === 'walk' || this.mode === 'ride'; const slope = this.slope(d); let speed = v.length();
    if (this.mode === 'swim') { const top = w.run ? PACE.dash : PACE.swim; v.lerp(go.multiplyScalar(top), damp(2.6, dt)); this.y += (wet - .98 - this.y) * damp(5, dt); this.vy = 0; if (this.press < .15 && (ground > wet - 1.6 || this.ledge())) { this.vy = PACE.jump * .92; this.mode = 'air'; this.press = 1; this.events.push(['jump']); } }
    else if (this.mode === 'glide') {                       // falls forward: looking down makes it fast, pulling up slows it
      const lift = this.lift ? this.lift(d, this.y) : 0; if (w.dir) { _b.copy(f); _b.lerp(go, damp(1.7, dt)); tangent(f.copy(_b), d); } const aim = PACE.glide * (w.run ? 1.45 : 1), sink = w.run ? -4.2 : -1.75; speed += (aim - speed) * damp(.7, dt); v.copy(f).multiplyScalar(speed); this.vy += (sink + lift - this.vy) * damp(1.9, dt); this.y += this.vy * dt; this.lean += (clamp(_a.crossVectors(f, go).dot(d) * 1.2, -1, 1) - this.lean) * damp(4, dt); if (!w.jump && this.glides > .25 || w.down) { this.mode = 'air'; this.events.push(['fold']); } this.glides += dt; if (this.y <= Math.max(ground, wet - .9)) { this.y = Math.max(ground, wet - .9); this.mode = 'walk'; this.vy = 0; this.events.push(['land', .3]); }
    } else {
      const onDisc = this.mode === 'ride'; if (w.ride && this.gear.disc && !onDisc && this.mode === 'walk') { this.mode = 'ride'; this.events.push(['board']); } else if (onDisc && !w.ride) { this.mode = 'walk'; this.events.push(['unboard']); }
      const ice = this.on.thing ? 0 : this.ice || 0;
      if (this.mode === 'ride') {                           // a record under the feet: glides with its own weight, faster downhill and on the old road
        const top = PACE.ride * (w.run ? 1.25 : 1) * (1 + this.boost * .35), g2 = _b.copy(slope).multiplyScalar(-G * .62); v.addScaledVector(g2, dt); if (w.dir) { const cur = v.length(); _a.copy(go).multiplyScalar(Math.max(cur, .01)); v.lerp(_a, damp(cur > 4 ? 2.3 : 5, dt)); if (cur < top) v.addScaledVector(go, (top - cur) * damp(.95, dt)); } v.multiplyScalar(1 - (w.dir ? .06 : .55) * dt); speed = v.length(); if (speed > top * 1.7) v.multiplyScalar(top * 1.7 / speed);
      } else if (this.mode === 'walk') { const up = w.dir ? clamp(slope.dot(go), -1, 1.4) : 0, top = (w.run ? PACE.run : PACE.walk) * (1 - clamp(up, 0, 1) * .42 + clamp(-up, 0, .6) * .16) * (deep > .3 ? 1 - Math.min(.55, deep * .55) : 1); v.lerp(_a.copy(go).multiplyScalar(top), damp(ice ? 1.1 : w.dir ? 10 : 13, dt)); const st = slope.length(); if (st > 1.05 && !this.on.thing) v.addScaledVector(slope, -G * .9 * Math.min(1, (st - 1.05) * 2) * dt); }
      else v.lerp(_a.copy(go).multiplyScalar(Math.max(speed, w.run ? PACE.run : PACE.walk)), damp(w.dir ? 1.9 : .25, dt));
      const can = this.air < .11 && (this.mode === 'walk' || this.mode === 'ride'); if (this.press < .13 && can) { const soft = this.on.shape?.soft || 0; this.vy = PACE.jump * (1 + soft) + Math.max(0, slope.dot(v)) * .55; this.mode = 'air'; this.rode = onDisc; this.press = 1; this.air = 1; this.since = 0; this.events.push(['jump', soft]); }
      if (this.mode === 'air') { this.air += dt; this.vy -= G * (this.vy > 0 && !w.jump ? 1.75 : this.vy < 0 ? 1.2 : 1) * dt; this.vy = Math.max(this.vy, -34); this.y += this.vy * dt; if (this.vy > 0) { const roof = solids.roof(d, this.y + PACE.tall * .6); if (this.y + PACE.tall > roof) { this.y = roof - PACE.tall; this.vy = 0; } } if (this.press < .2 && this.gear.glider && this.since > .22 && this.y - ground > 1.6) { this.mode = 'glide'; this.glides = 0; this.press = 1; this.vy = Math.max(this.vy, -1); this.events.push(['open']); }
        if (this.vy <= 0 && this.y <= ground) { const hard = -this.vy; this.y = ground; this.vy = 0; const soft = this.on.shape?.soft; if (soft && hard > 3) { this.vy = Math.min(17, Math.max(hard * .92, PACE.jump * (1 + soft))); this.since = 0; this.events.push(['bounce', soft, this.on.thing]); } else { this.mode = w.ride && this.gear.disc ? 'ride' : 'walk'; this.air = 0; this.events.push(['land', Math.min(1, hard / 16)]); } } }
      else { const drop = this.y - ground; if (drop > (this.mode === 'ride' ? .5 : STICK) + speed * dt * 1.2) { this.mode = 'air'; this.vy = this.mode === 'ride' ? 0 : Math.min(0, slope.dot(v)); this.air += dt; this.since = 0; } else { this.air = 0; const fast = this.mode === 'ride' ? 18 : 24; this.y = ground > this.y ? this.y + (ground - this.y) * damp(fast, dt) : Math.max(ground, this.y - Math.max(6, speed * 1.4) * dt); if (ground - this.y > .3) this.y = ground - .3; } }
    }
    // Along the ground, then out of whatever's in the way
    speed = v.length(); if (speed > 1e-4) { const a = speed * dt / R; _a.copy(d); d.multiplyScalar(Math.cos(a)).addScaledVector(_b.copy(v).multiplyScalar(1 / speed), Math.sin(a)).normalize(); const n = solids.push(d, this.y, PACE.r, PACE.tall); const st = !this.on.thing && this.mode === 'walk' ? terrain.height(d) - this.y : 0; if (st > .5 && slope.dot(v) / speed > 1.25) { d.copy(_a); v.multiplyScalar(.2); } tangent(f, d); v.addScaledVector(d, -v.dot(d)); if (n) { const got = _b.subVectors(d, _a).length() * R / dt; if (got < speed * .97) v.multiplyScalar(Math.max(.15, got / speed)); } }
    if (this.mode !== 'glide' && speed > .25 && w.dir) { _b.copy(this.mode === 'ride' ? v : go).normalize(); const turn = _a.crossVectors(f, _b).dot(d); f.lerp(_b, damp(this.mode === 'ride' ? 7 : 11, dt)); if (f.lengthSq() < .01) f.addScaledVector(_a.crossVectors(d, _b), .2); tangent(f, d); this.lean += (clamp(turn * (this.mode === 'ride' ? 1.6 : .8), -1, 1) - this.lean) * damp(6, dt); } else if (this.mode !== 'glide') this.lean += -this.lean * damp(5, dt);
    this.speed = speed; this.deep = Math.max(0, wet - this.y);
  }
  slope(d) { const n = this.terrain.normal(d, _n, .5), u = n.dot(d); return _s.copy(n).multiplyScalar(-1 / u).addScaledVector(d, 1); }       // which way is up, in metres per metre
  ledge() { _b.copy(this.d).addScaledVector(this.f, .9 / R).normalize(); const h = this.solids.floor(_b, this.y + 1.6); return h > this.y + .4 && h < this.y + 1.7; }
}
const STICK = .34, _w = new V(), _a = new V(), _b = new V(), _n = new V(), _s = new V();
