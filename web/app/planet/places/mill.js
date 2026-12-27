/* Axdio — The planet: the music mill. The brook turns the wheel, the wheel the cylinder, both once in 32 beats, so a paddle dips into the water on every other beat;
   the swan turns the other way round, pins pluck the comb. Whoever winds the crank makes it run faster for a while, with a little tune that all around hear. */
import * as T from '/web/app/planet/lib/three.js'; import { R, near, damp } from '/web/app/planet/core/math.js'; import { local } from '/web/app/planet/core/solids.js';
const { sin, cos, PI, max, min } = Math, TAU = PI * 2, TUNE = [0, 4, 7, 12, 9, 7, 4, 7, 5, 9, 12, 16, 14, 12, 7, 12], SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16], HUES = ['#ffd27a', '#ff9d86', '#9fd9e8', '#fff1cf'];
export default function live(w, p) {
  const { wheel, cylinder, gear, cog, pinion, crank, dancer, float } = p.parts, X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), q = new T.Quaternion(), a = new T.Vector3(), b = new T.Vector3(), v = new T.Vector3(), up = p.d.clone(), side = new T.Vector3().crossVectors(p.d, p.f).normalize();
  const turn = (o, axis, t) => { if (o) o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, t)); }, spot = (name, x, y, out, z = 0) => { const m = p.marks[name]; near(m.d, m.f, x, z, out); return out.multiplyScalar(R + m.h + y); };
  const here = { x: 0, z: 0 }; let key = -1, t = 0, spin = 0, rate = .2, wound = 0, note = 0, wait = 0, drip = 0, puff = 0, creak = 3, bite = 0, bob = 0;
  const wind = () => { wound = min(14, wound + 7); wait = 0; w.sound.play('creak', { at: p.marks.comb.d, vol: .4, rate: 1.4 }); }, catchIt = () => { bite = 1.6; };
  const off = [w.net?.on?.('mill', (user, d) => { if (d?.wind) wind(); if (d?.fish) catchIt(); })];
  return {
    use(id) { if (id === 'wind') { wind(); w.net?.send?.('mill', { wind: 1 }); } if (id === 'fish') { catchIt(); w.net?.send?.('mill', { fish: 1 }); w.sound.play('splash', { at: p.marks.gil.d, vol: .35, rate: 1.5 }); w.me.do?.('fishing', w.time); } },
    frame(dt) {
      if (w.me.p.distanceToSquared(a.copy(p.d).multiplyScalar(R + p.h)) > 14400) return;
      const m = w.music, on = m?.on, want = TAU / 32 * (on ? 2 : 1.3) * (wound > 0 ? 2.6 : 1); rate += (want - rate) * damp(1.6, dt); t += rate * dt; wound = max(0, wound - dt);
      turn(wheel, X, t); turn(cylinder, X, t); turn(gear, X, t); turn(cog, X, t); turn(pinion, X, -t * 30 / 12); turn(crank, X, -t * 22 / 12); spin += dt * (.5 + rate * 1.6); turn(dancer, Y, -spin); if (dancer) dancer.position.copy(dancer.home.p).addScaledVector(up, on ? .05 * Math.abs(sin((m.beat || 0) * PI)) : 0);
      // Notes jump off the comb: with the beat of the music, or the mill's own tune when it's wound up
      wait -= dt; if (wound > 0 && wait <= 0) { wait += .19; const n = TUNE[note++ % TUNE.length]; w.sound.play('harp', { at: p.marks.comb.d, vol: .5, rate: 2 ** (n / 12) }); spot('comb', (n / 16 - .5) * 3.7, .1, a); w.fx.notes(a, 1, HUES[note % 4]); } else if (on && m.newBeat && wound <= 0) { spot('comb', sin((m.beat || 0) * 2.4) * 1.85, .1, a); w.fx.notes(a, 1, HUES[(m.beat | 0) % 4]); }
      // The ten stone keys before the box ring when somebody steps on them
      local(p.d, p.f, w.me.d, here); const on8 = Math.abs(here.z - 2.65) < .75 ? Math.floor((here.x - 6.41) / .58) : -1, k8 = on8 >= 0 && on8 < 10 && w.me.y - p.h < .3 ? on8 : -1; if (k8 !== key) { key = k8; if (k8 >= 0) { near(p.d, p.f, 6.7 + k8 * .58, 2.65, a); w.sound.play('harp', { at: p.d, vol: .5, rate: 2 ** (SCALE[k8] / 12) }); a.multiplyScalar(R + p.h + .2); w.fx.notes(a, 1, HUES[k8 % 4]); } }
      // Drops off the paddles, foam where they dip
      drip -= dt; if (drip <= 0) { drip = .07; spot('spray', (Math.random() - .5) * 1.5, .15 + Math.random() * 1.1, a); v.copy(p.f).multiplyScalar(-.5 - Math.random()).addScaledVector(up, .6 + Math.random() * 1.4).addScaledVector(side, (Math.random() - .5) * .8); w.fx.put('drop', a, v, .05 + Math.random() * .05, .8, '#dff3f7', 0, 6);
        if (p.marks.fall) { spot('fall', (Math.random() - .5) * 1.4, -1.2 - Math.random() * 1.6, a, 2.6 + Math.random() * .8); v.copy(p.f).multiplyScalar(.5 + Math.random() * .6).addScaledVector(up, -Math.random()); w.fx.put('drop', a, v, .05 + Math.random() * .06, .7, '#e6f4f7', 0, 8); if (Math.random() < .35) { spot('spray', (Math.random() - .5) * 1.5, 0, a, 4.7 + Math.random() * .8); v.copy(up).multiplyScalar(.3); w.fx.put('puff', a, v, .22 + Math.random() * .2, .9, '#f2f9fa', 0, .3); } } }
      if (p.marks.smoke) { puff -= dt; if (puff <= 0) { puff = .8; const s = p.marks.smoke; w.fx.smoke(a.copy(s.d).multiplyScalar(R + s.h), .5, '#e9e6df'); } }
      creak -= dt; if (creak <= 0) { creak = 5 + Math.random() * 5; w.sound.play('water', { at: p.marks.spray.d, vol: .35 }); }
      if (float) { bite = max(0, bite - dt); bob = sin(w.time * 1.7) * .025 - (bite > 0 ? .16 * Math.abs(sin(bite * 9)) : 0); float.position.copy(float.home.p).addScaledVector(up, bob); }
    },
    gone() { for (const o of off) o?.(); },
  };
}
