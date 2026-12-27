/* Axdio — The planet: the oasis. Brass bowls drift on the water and ring, lanterns sway in the tent, the tea steams over its fire. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js';
const { sin, cos, max, min, random } = Math, HUES = ['#ffd98a', '#ff9d6b', '#7fe0d6', '#fff1cf'], FLAME = ['#ffd36b', '#ff9a3c', '#ff6a2a'], TUNE = [7, 3, 5, 10, 0];
export default function live(w, p) {
  const X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1), q = new T.Quaternion(), q2 = new T.Quaternion(), a = new T.Vector3(), v = new T.Vector3(), zero = new T.Vector3(), up = p.d.clone(), side = new T.Vector3().crossVectors(p.d, p.f).normalize(), mid = p.d.clone().multiplyScalar(R + p.h), at = (m, out) => out.copy(m.d).multiplyScalar(R + m.h);
  const list = (name, n) => Array.from({ length: n }, (_, i) => ({ o: p.parts[name + (i + 1)], i, hit: 0 })).filter(b => b.o), bowls = list('bowl', 5), lamps = list('lamp', 3), spots = bowls.map(b => b.o.home.p.clone()); let next = 5, flame = 0, steam = 0, crackle = 2, blaze = 0, turn = 0;
  const real = (b, out) => b.o.getWorldPosition(out), ring = (b, vol) => { b.hit = 1; real(b, a); w.sound.play('bell', { at: v.copy(a).normalize(), vol, rate: .75 * 2 ** (TUNE[b.i] / 12) }); a.addScaledVector(up, .15); w.fx.put('ring', a, zero, .9, .9, HUES[b.i % 4], .8); w.fx.notes(a, 1, HUES[b.i % 4]); };
  const all = () => bowls.forEach(b => setTimeout(() => ring(b, .4), b.i * 210)), tea = () => { blaze = 6; at(p.marks.pot, a); for (let i = 0; i < 4; i++) w.fx.smoke(a, .22, '#efe9df'); w.sound.play('water', { at: p.marks.pot.d, vol: .4 }); w.sound.play('glass', { at: p.marks.pot.d, vol: .4 }); }, camel = () => { for (const t of [0, 260, 420]) setTimeout(() => w.sound.play('bell', { at: p.d, vol: .4, rate: 1.7 }), t); };
  const act = { bowls: all, tea, camelbell: camel }, off = [w.net?.on?.('oasis', (user, d) => { if (Object.hasOwn(act, d?.did)) act[d.did](); })];
  return {
    use(id) { if (!act[id]) return; act[id](); w.net?.send?.('oasis', { did: id }); },
    stone(on) { if (on) { all(); blaze = 14; } },
    frame(dt) {
      if (w.me.p.distanceToSquared(mid) > 14400) return;
      next -= dt; if (next <= 0 && bowls.length) { next = 5 + random() * 9; ring(bowls[random() * bowls.length | 0], .14); } if (w.music?.on && w.music.newBeat && bowls.length) bowls[turn = (turn + 2) % bowls.length].hit = .6;
      const calm = damp(1.1, dt); for (const b of bowls) { b.hit += -b.hit * calm; const t = w.time * (.7 + b.i * .09) + b.i * 2, g = .035 + .08 * b.hit; b.o.position.copy(spots[b.i]).addScaledVector(up, .025 * sin(t * 1.4)).addScaledVector(side, .22 * sin(t * .31)).addScaledVector(p.f, .22 * cos(t * .27)); b.o.quaternion.copy(b.o.home.q).multiply(q.setFromAxisAngle(Z, g * sin(t * 1.7))).multiply(q2.setFromAxisAngle(X, g * cos(t * 1.3))); }
      for (const l of lamps) l.o.quaternion.copy(l.o.home.q).multiply(q.setFromAxisAngle(Z, .035 * sin(w.time * 1.1 + l.i * 1.7))).multiply(q2.setFromAxisAngle(X, .03 * sin(w.time * .9 + l.i)));
      blaze = max(0, blaze - dt); const burn = min(1, .3 + .4 * w.night + (blaze > 0 ? .4 : 0)); flame -= dt; if (flame <= 0) { flame = .055; at(p.marks.fire, a).addScaledVector(side, (random() - .5) * .26).addScaledVector(p.f, (random() - .5) * .26); v.copy(up).multiplyScalar(.5 + random() * .7 * burn); w.fx.put('puff', a, v, (.1 + random() * .13) * (.6 + burn * .6), .3 + random() * .35 * burn, FLAME[random() * 3 | 0], 1, -.2); if (random() < .08) w.fx.put('spark', a, v.multiplyScalar(1.8), .03, 1.2, '#ffc36b', 1, -.1); }
      steam -= dt; if (steam <= 0) { steam = .9; w.fx.smoke(at(p.marks.steam, a), .16, '#e9e4da'); } crackle -= dt; if (crackle <= 0) { crackle = 3 + random() * 3; w.sound.play('fire', { at: p.marks.fire.d, vol: .2 }); }
    },
    gone() { for (const o of off) o?.(); },
  };
}
