/* Axdio — The planet: the windmill. The wings of keys turn slowly in the wind and faster with the music's energy; the fan and the pinwheels follow. Somebody at the rope rings the bell
   for all around; on its own the hoist takes a sack up and lets it down again. */
import * as T from '/web/app/planet/lib/three.js'; import { R, near, damp } from '/web/app/planet/core/math.js';
const { sin, cos, PI, max, min, abs, exp } = Math, HUES = ['#fff4d8', '#ffd27a', '#ff9d86', '#9fd9e8'];
export default function live(w, p) {
  const { sails, fan, bell, rope, sack, line } = p.parts, pins = [0, 1, 2, 3, 4].map(i => p.parts['pin' + i]), X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1), q = new T.Quaternion(), a = new T.Vector3(), v = new T.Vector3(), up = p.d.clone(), side = new T.Vector3().crossVectors(p.d, p.f).normalize();
  const turn = (o, axis, t) => { if (o) o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, t)); }, real = (m, out, y = 0) => out.copy(m.d).multiplyScalar(R + m.h + y);
  let angle = .5, speed = .3, flap = 0, swing = 99, tolls = 0, note = 0, load = 0, creak = 4;
  const ring = far => { swing = 0; tolls = 2; w.sound?.play?.('bell', { at: p.marks.bellTop.d, vol: far ? .6 : .9, rate: .62 }); real(p.marks.bellTop, a); w.fx?.notes?.(a, 6, '#ffd98a'); w.fx?.put?.('ring', a, v.copy(up).multiplyScalar(.2), 1.2, 1.4, '#ffe2a6', 1, 0); };
  const off = [w.net?.on?.('windmill', (user, d) => { if (d?.bell) ring(true); })];
  return {
    use(id) { if (id === 'bell' && (swing > .8)) { ring(false); w.net?.send?.('windmill', { bell: 1 }); } },
    frame(dt) {
      if (w.me.p.distanceToSquared(real(p, a)) > 62500) return;                                       // the wings are seen from far: 250 m
      const m = w.music, on = m?.on; speed += ((on ? .42 + 1.15 * (m.energy || 0) : .28 + .06 * sin(w.time * .13)) - speed) * damp(.7, dt); angle = (angle + speed * dt) % (PI * 200);
      turn(sails, Z, -angle); turn(fan, Z, angle * 3); if (w.me.p.distanceToSquared(a) > 14400) return;
      flap += dt * (1.6 + speed * 5); pins.forEach((o, i) => turn(o, Z, -flap * (.8 + .13 * i) - i));
      // A note leaves the lowest wing on every second beat, the way it moves
      if (on && m.newBeat && ++note % 2 === 0) { const r = 6.2, e = Math.random() * 6.28; real(p.marks.hub, a).addScaledVector(side, sin(e) * r).addScaledVector(up, cos(e) * r); w.fx?.notes?.(a, 1, HUES[(note >> 1) % 4]); }
      swing += dt; const s = swing < 9 ? sin(swing * 4.4) * .62 * exp(-swing * .42) : 0; turn(bell, Z, s); if (rope) { const y = swing < .7 ? -.34 * sin(swing / .7 * PI) : swing < 9 ? s * .1 : 0; rope.position.copy(rope.home.p).addScaledVector(up, y); }
      if (tolls && swing > (3 - tolls) * 1.42) { tolls--; w.sound?.play?.('bell', { at: p.marks.bellTop.d, vol: .5 * (tolls + 1) / 2, rate: .62 }); }
      // The sack: up, a rest, down, a rest: 24 seconds, the same for all
      load = (w.time % 24) / 24; const g = load < .35 ? load / .35 : load < .5 ? 1 : load < .85 ? 1 - (load - .5) / .35 : 0, h = g * g * (3 - 2 * g) * 4.1; if (sack) { sack.position.copy(sack.home.p).addScaledVector(up, h); turn(sack, Z, .05 * sin(w.time * 1.9)); } if (line) line.scale.set(1, max(.1, 5.18 - h), 1);
      creak -= dt; if (creak <= 0) { creak = 6 + Math.random() * 6; w.sound?.play?.('creak', { at: p.d, vol: .22, rate: .7 }); real(p.marks.dust, a); w.fx?.smoke?.(a, .35, '#f6efe0'); }
    },
    gone() { for (const o of off) o?.(); },
  };
}
