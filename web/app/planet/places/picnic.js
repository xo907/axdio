/* Axdio — The planet: the picnic on the hill. The swing swings (and carries whoever sits on it), the kite tugs at its bough, the fire burns, the gramophone hums notes. */
import * as T from '/web/app/planet/lib/three.js'; import { R, near, damp } from '/web/app/planet/core/math.js';
const { sin, cos, PI, max, min, random } = Math, LONG = 5.27, PACE = 1.36, TUNE = [0, 7, 4, 9, 7, 12, 9, 4], HUES = ['#ffd27a', '#ff9d86', '#9fd9e8', '#fff1cf'], FLAME = ['#ffd36b', '#ff9a3c', '#ff6a2a'];
export default function live(w, p) {
  const { swing, kite } = p.parts, X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1), q = new T.Quaternion(), q2 = new T.Quaternion(), a = new T.Vector3(), v = new T.Vector3(), up = p.d.clone(), mid = p.d.clone().multiplyScalar(R + p.h), side = new T.Vector3().crossVectors(p.d, p.f).normalize();
  const at = (m, out) => out.copy(m.d).multiplyScalar(R + m.h), lamp = p.lamps?.find(l => l.flicker > 0);
  let wide = .1, flame = 0, crackle = 1, blaze = 0, song = 0, step = 0, wait = 0, puff = 0, wind = 0;
  const tend = () => { blaze = 12; at(p.marks.fire, a); w.fx.burst(a, 26, FLAME, 2.4, 1.3); w.sound.play('fire', { at: p.marks.fire.d, vol: .6 }); }, play = () => { song = 14; wait = 0; };
  const off = [w.net?.on?.('picnic', (user, d) => { if (d?.fire) tend(); if (d?.song) play(); })];
  return {
    use(id) { if (id === 'fire') { tend(); w.net?.send?.('picnic', { fire: 1 }); } if (id === 'gramophone') { play(); w.net?.send?.('picnic', { song: 1 }); } if (id === 'scope') { w.sound.play('chime', { at: p.marks.lookout.d, vol: .4 }); if (w.view) w.view.want = 5; at(p.marks.lookout, a).addScaledVector(up, 1.3); w.fx.burst(a, 8, HUES, .8, .9, 'star'); } },
    frame(dt) {
      if (w.me.p.distanceToSquared(mid) > 14400) return;
      const s = w.seat?.s, mine = s?.kind === 'swing' && s.place === p, seat = p.seats.find(o => o.kind === 'swing'), full = mine || seat && w.taken?.(seat); wide += ((full ? .4 : .07) - wide) * damp(.7, dt);
      const t = wide * sin(w.time * PACE); if (swing) swing.quaternion.copy(swing.home.q).multiply(q.setFromAxisAngle(X, -t)).multiply(q2.setFromAxisAngle(Z, .012 * sin(w.time * .9)));
      if (mine && w.walk?.mode === 'held') { near(w.seat.d, w.seat.f, 0, LONG * sin(t), w.walk.d); w.walk.y = w.seat.y + LONG * (1 - cos(t)); }
      wind += dt * (.8 + .5 * sin(w.time * .31)); if (kite) kite.quaternion.copy(kite.home.q).multiply(q.setFromAxisAngle(Z, .1 * sin(wind * 2.1) + .05 * sin(wind * 5.3))).multiply(q2.setFromAxisAngle(X, .12 * sin(wind * 1.6)));
      // The fire: small by day, high at night and when somebody tends it
      blaze = max(0, blaze - dt); const burn = min(1, .35 + .5 * w.night + (blaze > 0 ? .5 : 0)); flame -= dt; if (flame <= 0) { flame = .045; at(p.marks.fire, a).addScaledVector(side, (random() - .5) * .32).addScaledVector(p.f, (random() - .5) * .32); v.copy(up).multiplyScalar(.7 + random() * .9 * burn); w.fx.put('puff', a, v, (.14 + random() * .16) * (.6 + burn * .7), .4 + random() * .4 * burn, FLAME[random() * 3 | 0], 1, -.2); if (random() < .16 * burn) { v.multiplyScalar(1.6).addScaledVector(side, random() - .5); w.fx.put('spark', a, v, .035, 1.6, '#ffc36b', 1, -.1); } }
      puff -= dt; if (puff <= 0) { puff = 1.1; at(p.marks.fire, a).addScaledVector(up, 1.1); w.fx.smoke(a, .32, '#cfcac2'); } crackle -= dt; if (crackle <= 0) { crackle = 2.5 + random() * 3; w.sound.play('fire', { at: p.marks.fire.d, vol: .25 + .2 * burn }); }
      const m = w.music; song = max(0, song - dt); if (song > 0) { wait -= dt; if (wait <= 0) { wait += .32; const n = TUNE[step++ % 8]; w.sound.play('chime', { at: p.marks.horn.d, vol: .4, rate: 2 ** (n / 12) }); w.fx.notes(at(p.marks.horn, a), 1, HUES[step % 4]); } } else if (m?.on && m.newBeat) w.fx.notes(at(p.marks.horn, a), 1, HUES[(m.beat | 0) % 4]);
    },
    gone() { for (const o of off) o?.(); },
  };
}
