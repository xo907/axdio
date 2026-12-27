/* Axdio — The planet: the arches. Wind goes through the carillon in the big arch, the drums answer whoever taps them, gong and bell swing when they're struck, the painted wall taps out its four rhythms, a small fire lights it. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js';
const { sin, max, min, random } = Math, HUES = ['#ffd98a', '#ff9d6b', '#7fe0d6', '#fff1cf'], FLAME = ['#ffd36b', '#ff9a3c', '#ff6a2a'], TUNE = [0, 3, 5, 7, 10, 12, 15], ROWS = ['x...x...', 'x.x.x...', '..x...x.', 'x..x..x.'].join('');
export default function live(w, p) {
  const X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1), q = new T.Quaternion(), q2 = new T.Quaternion(), a = new T.Vector3(), v = new T.Vector3(), up = p.d.clone(), side = new T.Vector3().crossVectors(p.d, p.f).normalize(), mid = p.d.clone().multiplyScalar(R + p.h), at = (m, out) => out.copy(m.d).multiplyScalar(R + m.h);
  const bars = Array.from({ length: 7 }, (_, i) => ({ o: p.parts['gong' + (i + 1)], hit: 0, i })).filter(b => b.o); const swings = ['gong', 'bell'].map((name, i) => ({ o: p.parts[name], m: p.marks[name], hit: 0, i })).filter(b => b.o && b.m), fires = ['fire', 'fire2', 'fire3'].map(n => p.marks[n]).filter(Boolean); let gust = 0, next = 6, flame = 0, crackle = 1, row = -1, wait = 0, last = 0, blaze = 0, turn = 0;
  const ring = (b, vol) => { b.hit = 1; w.sound.play('chime', { at: p.marks.chimes.d, vol, rate: 2 ** (TUNE[b.i] / 12) }); w.fx.notes(at(p.marks.chimes, a).addScaledVector(side, (b.i - 3) * -.66), 1, HUES[b.i % 4]); }, touch = () => { gust = 1.6; for (const b of bars) setTimeout(() => ring(b, .4), b.i * 95); };
  const tap = i => { w.sound.play('drum', { at: p.marks.drums.d, vol: .75, rate: [1, 1.26, .84, 1.5][i % 4] }); w.fx.notes(at(p.marks.drums, a), 1, HUES[i % 4]); w.fx.burst(a, 6, HUES, 1.4, .5); }, strike = i => { const b = swings.find(b => b.i === i); if (!b) return; b.hit = 1; w.sound.play('bell', { at: b.m.d, vol: i ? .7 : .9, rate: i ? 1.12 : .42 }); at(b.m, a); w.fx.put('ring', a, v.set(0, 0, 0), i ? .8 : 1.6, .8, HUES[i], 1); w.fx.notes(a, 2, HUES[i]); }, roll = () => { [0, 220, 330, 550, 660, 880].forEach((t, i) => setTimeout(() => tap(i), t)); }, tell = () => { if (row < 0) { row = 0; wait = 0; blaze = 10; } };
  const off = [w.net?.on?.('arches', (user, d) => { if (d?.chimes) touch(); if (d?.drums) roll(); if (d?.wall) tell(); if (d?.gong) strike(0); if (d?.bell) strike(1); })];
  return {
    use(id) { if (id === 'chimes') touch(); else if (id === 'drums') roll(); else if (id === 'wall') tell(); else if (id === 'gong') strike(0); else if (id === 'bell') strike(1); else return; w.net?.send?.('arches', { [id]: 1 }); },
    stone(on) { if (on) { touch(); strike(0); blaze = 14; } },
    frame(dt) {
      if (w.me.p.distanceToSquared(mid) > 14400) return;
      gust = max(0, gust - dt * .5); next -= dt; if (next <= 0 && bars.length) { next = 4 + random() * 9; gust = max(gust, .5); ring(bars[random() * bars.length | 0], .16); } if (w.music?.on && w.music.newBeat && bars.length) bars[last = (last + 3) % bars.length].hit = .5;
      const calm = damp(1.4, dt); for (const b of bars) { b.hit += -b.hit * calm; const g = .025 + .06 * gust + .1 * b.hit, t = w.time * (2.1 + b.i * .17) + b.i * 1.3; b.o.quaternion.copy(b.o.home.q).multiply(q.setFromAxisAngle(Z, g * sin(t))).multiply(q2.setFromAxisAngle(X, g * .8 * sin(t * .83 + 1))); }
      for (const b of swings) { b.hit += -b.hit * damp(.6, dt); b.o.quaternion.copy(b.o.home.q).multiply(q.setFromAxisAngle(b.i ? Z : X, (.012 + (b.i ? .42 : .16) * b.hit) * sin(w.time * (b.i ? 5.2 : 2.6)))); }
      // The wall's rhythms, one row after the other: two places to a beat
      if (row >= 0) { wait -= dt; if (wait <= 0) { wait += row % 8 === 7 ? .5 : .25; if (ROWS[row] === 'x') { w.sound.play('drum', { at: p.marks.wall.d, vol: .6, rate: 1 + (row >> 3) * .12 }); at(p.marks.wall, a).addScaledVector(up, 1.3 - (row >> 3) * .32); w.fx.put('ring', a, v.set(0, 0, 0), .5, .4, HUES[row >> 3], 1); w.fx.notes(a, 1, HUES[row >> 3]); } if (++row >= ROWS.length) row = -1; } }
      blaze = max(0, blaze - dt); const burn = min(1, .3 + .5 * w.night + (blaze > 0 ? .45 : 0)); flame -= dt; if (flame <= 0) { flame = .05; turn = (turn + 1) % 5; at(fires[turn < 3 ? 0 : turn - 2] || p.marks.fire, a).addScaledVector(side, (random() - .5) * .34).addScaledVector(p.f, (random() - .5) * .34); v.copy(up).multiplyScalar(.6 + random() * .9 * burn); w.fx.put('puff', a, v, (.12 + random() * .16) * (.6 + burn * .7), .35 + random() * .4 * burn, FLAME[random() * 3 | 0], 1, -.2); if (random() < .12 * burn) { v.multiplyScalar(1.7).addScaledVector(side, random() - .5); w.fx.put('spark', a, v, .035, 1.5, '#ffc36b', 1, -.1); } }
      crackle -= dt; if (crackle <= 0) { crackle = 2.5 + random() * 3; w.sound.play('fire', { at: p.marks.fire.d, vol: .15 + .2 * burn }); }
    },
    gone() { for (const o of off) o?.(); },
  };
}
