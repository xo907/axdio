/* Axdio — The planet: the farm. The weathercock looks into the wind and hops on the beat, the scarecrow dances under his headphones, hens walk about and peck, bubbles rise from the jukebox barn.
   The dinner bell is tied up: the first pull takes the scarf off, from then on it rings for all around. The big pumpkin is a drum. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js';
const { sin, cos, PI, max, min, abs, exp, floor } = Math, HUES = ['#ffd27a', '#ff9d86', '#9fd9e8', '#fff4d8'];
export default function live(w, p) {
  const { bell, scarf, rope, vane, scare, crow, drum } = p.parts, X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1), q = new T.Quaternion(), q2 = new T.Quaternion(), a = new T.Vector3(), v = new T.Vector3(), up = p.d.clone(), fwd = p.f.clone(), side = new T.Vector3().crossVectors(p.d, p.f).normalize();
  const hens = [0, 1, 2, 3].map(i => ({ o: p.parts['hen' + i], x: 0, z: 0, tx: 0, tz: 0, turn: 0, wait: 1 + i * 1.3, peck: 0, i })), base = [0, 1, 2, 3].map(i => i * 1.7);
  const real = (m, out, y = 0) => out.copy(m.d).multiplyScalar(R + m.h + y), turn = (o, axis, t) => { if (o) o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, t)); };
  let swing = 99, tied = true, fall = 9, hit = 9, hop = 0, bub = 0, puff = 0, dance = 0, step = 0, beat = 0;
  const untie = () => { if (!tied) return; tied = false; fall = 0; w.sound?.play?.('wood', { at: p.marks.bellTop.d, vol: .4, rate: 1.3 }); };
  const ring = far => { untie(); swing = fall < .1 ? -.45 : 0; beat = 3; real(p.marks.bellTop, a); w.fx?.notes?.(a, 5, '#ffd98a'); w.sound?.play?.('bell', { at: p.marks.bellTop.d, vol: far ? .5 : .8, rate: 1.12 }); };
  const boom = far => { hit = 0; real(p.marks.drum, a); w.sound?.play?.('drum', { at: p.marks.drum.d, vol: far ? .5 : .85, rate: .8 + .15 * (floor(w.time * 2) % 3) }); w.fx?.burst?.(a, 7, ['#e08a35', '#ffd27a', '#7c9440'], 2.2, .9); };
  const off = [w.net?.on?.('farm', (user, d) => { if (d?.bell) ring(true); else if (d?.drum) boom(true); })];
  return {
    use(id) { if (id === 'bell' && (swing > .7 || swing > 50)) { ring(false); w.net?.send?.('farm', { bell: 1 }); } else if (id === 'drum' && hit > .16) { boom(false); w.net?.send?.('farm', { drum: 1 }); } },
    frame(dt) {
      if (w.me.p.distanceToSquared(real(p, a)) > 14400) return; const m = w.music, on = !!m?.on, t = w.time;
      if (on && m.newBeat) { hop = 1; step++; } hop *= exp(-dt * 5); dance += ((on ? .5 + (m.energy || 0) : 0) - dance) * damp(1.2, dt);
      if (vane) { turn(vane, Y, .9 * sin(t * .11) + .35 * sin(t * .47) + .08 * sin(t * 2.1)); vane.position.copy(vane.home.p).addScaledVector(up, hop * .12); }
      // The scarecrow: the wind moves him a little, the music a lot
      const sw = .035 * sin(t * 1.3) + dance * .13 * sin((on ? (m.beat || 0) : t) * PI); turn(scare, Z, sw); if (scare) scare.quaternion.multiply(q2.setFromAxisAngle(Y, .3 * dance * sin((m?.beat || 0) * PI / 2)));
      if (crow) { turn(crow, Y, .5 * sin(floor(t * .6) * 2.4)); crow.position.copy(crow.home.p).addScaledVector(side, -sw * 1.2).addScaledVector(up, sw * .74 + hop * .05); }
      // Hens: a few steps, a look, some pecking; they step aside for people
      for (const h of hens) { const o = h.o; if (!o) continue; a.copy(o.position).sub(w.me.p); const near = a.lengthSq() < 2.2; h.wait -= near ? dt * 6 : dt;
        if (h.wait <= 0) { h.wait = 2 + Math.random() * 4; const e = near ? Math.atan2(a.dot(side), a.dot(fwd)) : Math.random() * 6.28, l = near ? 1.3 : .4 + Math.random() * .8; h.tx = max(-1.1, min(1.1, h.x + sin(e) * l)); h.tz = max(-1.1, min(1.1, h.z + cos(e) * l)); h.peck = 0; }
        const dx = h.tx - h.x, dz = h.tz - h.z, l = Math.hypot(dx, dz); let bob = 0, tip = 0; if (l > .04) { const s = min(l, dt * (near ? 1.7 : .55)); h.x += dx / l * s; h.z += dz / l * s; let g = Math.atan2(dx, dz) - base[h.i] - h.turn; g = Math.atan2(sin(g), cos(g)); h.turn += g * damp(7, dt); bob = abs(sin(t * 11 + h.i)) * .025; tip = .06 * sin(t * 11 + h.i); } else { h.peck += dt; const c = (h.peck + h.i * .6) % 2.4; tip = c < 1.1 ? .62 * max(0, sin(c / 1.1 * PI * 3)) : 0; }
        o.position.copy(o.home.p).addScaledVector(side, h.x).addScaledVector(fwd, h.z).addScaledVector(up, bob); o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(Y, h.turn)).multiply(q2.setFromAxisAngle(X, tip)); }
      // The bell, its scarf and its rope
      if (swing < 60) { swing += dt; const s = swing > 0 && swing < 8 ? sin(swing * 7.2) * .6 * exp(-swing * .55) : 0; turn(bell, X, s); if (rope) rope.position.copy(rope.home.p).addScaledVector(up, swing > 0 && swing < .5 ? -.2 * sin(swing / .5 * PI) : 0); if (beat && swing > (4 - beat) * .87) { beat--; if (beat) w.sound?.play?.('bell', { at: p.marks.bellTop.d, vol: .28 * beat, rate: 1.12 }); } }
      if (scarf && !tied && fall < 4) { fall += dt; const g = min(1, fall / 1.1); scarf.position.copy(scarf.home.p).addScaledVector(up, -1.95 * g * g + .3 * sin(g * PI)).addScaledVector(fwd, .55 * g); turn(scarf, X, g * 1.1 + .3 * sin(g * 9) * (1 - g)); scarf.scale.setScalar(fall > 3 ? max(.001, 4 - fall) : 1); if (fall >= 4) scarf.visible = false; }
      if (drum && hit < 1.5) { hit += dt; const s = .16 * exp(-hit * 5) * cos(hit * 24); drum.scale.set(1 + s * .6, 1 - s, 1 + s * .6); }
      // Bubbles and notes from the jukebox, smoke from the kitchen
      bub -= dt; if (bub <= 0) { bub = on ? .5 : 2.6; real(p.marks.juke, a).addScaledVector(side, (Math.random() - .5) * 3).addScaledVector(fwd, .3); w.fx?.put?.('bubble', a, v.copy(up).multiplyScalar(.5 + Math.random() * .4), .16 + Math.random() * .16, 3.2, HUES[floor(Math.random() * 4)], .3, 0); if (on && step % 4 === 0) w.fx?.notes?.(a, 1, HUES[floor(Math.random() * 4)]); }
      puff -= dt; if (puff <= 0) { puff = .9; w.fx?.smoke?.(real(p.marks.smoke, a), .5, '#e9e2d6'); }
    },
    gone() { for (const o of off) o?.(); },
  };
}
