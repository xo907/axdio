/* Axdio — The planet: the festival stage, what moves there: lights that go with the music, cymbals that shake on the beat,
   the fire by the meadow, notes that rise from who's playing. */
import * as T from '/web/app/planet/lib/three.js';
import { R, damp } from '/web/app/planet/core/math.js';
const { sin, PI, random } = Math, X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1);
export default function live(w, p) {
  const q = new T.Quaternion(), q2 = new T.Quaternion(), v = new T.Vector3(), u = new T.Vector3(), real = (m, up = 0) => v.copy(m.d).multiplyScalar(R + m.h + up), spots = p.lamps.filter(l => l.when !== 'always' && l.power > 2.1 && l.power < 2.3).slice(0, 8), cymbals = ['drumHat', 'drumCrash', 'drumRide'].map(n => p.parts[n]).filter(Boolean), hit = cymbals.map(() => 0); let next = 0, near = 0, close = false, step = 0;
  return {
    frame(dt) {
      if ((near -= dt) <= 0) { near = .5; close = !w.me?.p || w.me.p.distanceTo(real(p)) < 120; } if (!close) return; const m = w.music || {}, on = !!m.on; if (m.newBeat && on) step++;
      // Lamps take turns: two of the eight lead on every beat, the kick opens all of them.
      for (const [i, l] of spots.entries()) { const lead = on && i % 4 === step % 4, want = on ? .45 + (lead ? .75 : 0) + (m.kick || 0) * .4 + (m.energy || 0) * .3 : .55 + .1 * sin(w.time * .5 + i); l.on = (l.on ?? 1) + (want - (l.on ?? 1)) * damp(lead ? 14 : 5, dt); }
      if (m.newBeat && on) { hit[0] = 1; if (step % 4 === 0) hit[1] = 1; if (step % 2) hit[2] = 1; } for (const [i, c] of cymbals.entries()) { hit[i] *= Math.exp(-dt * (i ? 1.6 : 5)); const a = hit[i] * (i ? .16 : .05), s = w.time * (i === 1 ? 17 : 21); c.quaternion.copy(c.home.q).multiply(q.setFromAxisAngle(X, sin(s) * a)).multiply(q2.setFromAxisAngle(Z, sin(s * .83 + 1) * a)); }
      if (w.fx && p.marks.fire && (next -= dt) <= 0) { next = .07; const f = p.marks.fire; u.copy(f.f).applyAxisAngle(f.d, random() * PI * 2); real(f, .05).addScaledVector(u, random() * .28); w.fx.put('spark', v, u.multiplyScalar(.12).addScaledVector(f.d, 1.1 + random() * .8), .09 + random() * .12, .5 + random() * .35, random() < .5 ? '#ff9a3c' : '#ffd060', .9, -.4); if (random() < .06) w.fx.smoke(real(f, .9), .3, '#8f8a86'); }
      if (on && m.newBeat && step % 2 && w.fx && p.marks.mic) w.fx.notes(real(p.marks[['mic', 'guitar', 'keys', 'bass', 'drums'][step % 5]] || p.marks.mic, 1.7), 1, '#' + (m.colour?.getHexString?.() || 'ffd98a'));
    },
    use(id) { w.say?.('stage', { id }); },
    gone() { for (const l of spots) l.on = 1; },
  };
}
