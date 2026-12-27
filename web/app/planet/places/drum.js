/* Axdio — The planet: the Thunder Drum. First its measures, which the tool that builds it uses too (tools/planet/build/places/drum.mjs), then what lives in it: asleep the mallets sway in their forks and the ropes
   creak; awake they come down on the rim on one and three, the skin jumps with the kick, rings of light run over it, and it throws up whoever jumps on its middle. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js';
export const SKIN = 9, SOFT = 4.66, PIVOT = [17, 16.8, -8], UP = [-.42, .86, .28], HIT = [-8, -5.4, 13.1];       // the skin's height, how wide its middle is that throws one up; the left mallet's axle, which way it stands raised and where it hits, seen from there
const { sin, PI, max, min, abs, exp, random } = Math, HOT = ['#ffc56a', '#ff8f5a', '#6fe6d8', '#fff1cf'], TONES = [1.5, 1.25, 1, .75];
export default function live(w, p) {
  const v = new T.Vector3(), u = new T.Vector3(), o = new T.Vector3(), q = new T.Quaternion(), zero = new T.Vector3(), real = (m, up = 0) => v.copy(m.d).multiplyScalar(R + m.h + up);
  const arms = [['left', 1], ['right', -1]].map(([name, s], i) => { const a = new T.Vector3(UP[0] * s, UP[1], UP[2]).normalize(), b = new T.Vector3(HIT[0] * s, HIT[1], HIT[2]).normalize(), far = a.angleTo(b); return { part: p.parts[name], axis: a.clone().cross(b).normalize(), far, tip: b.clone().multiplyScalar(16.3), i, now: .07, last: 0 }; });
  const { skin, light } = p.parts, mid = p.marks.mid, power = p.lamps.map(l => l.power); let awake = !!w.awake?.('drum'), wave = 0, fast = 0, creak = 6, puff = 0, waking = -1, spark = 0;
  const hitAt = a => o.copy(a.tip).applyQuaternion(a.part.home.q).add(a.part.home.p);
  const play = i => { const m = p.marks['d' + i]; if (!m) return; w.sound?.play?.('drum', { at: real(m), vol: .8, rate: TONES[i] }); w.fx?.notes?.(real(m, .15), 1, HOT[i]); w.fx?.put?.('ring', real(m, .04), zero, .5, .4, HOT[i], 1); };
  const off = w.net?.on?.('drum4', (user, d) => play(max(0, min(3, d?.i | 0))));
  const boom = (k, at) => { fast += k; if (!awake) return; for (const r of [3, 5.4]) w.fx?.put?.('ring', at, zero, r, .7, '#ffc56a', 1); };
  return {
    wake() { waking = w.time; },
    use(id) { const i = +id.slice(1); if (id[0] === 'd' && i >= 0) { play(i); w.net?.send?.('drum4', { i }); } },
    // Somebody was thrown up by its middle.
    bounce() { if (!w.me?.p) return; boom(3.2, v.copy(w.me.p)); w.sound?.play?.('drum', { at: v, vol: awake ? .9 : .45, rate: awake ? .8 : .6 }); if (awake) w.fx?.burst?.(v, 14, HOT, 4, .8); },
    frame(dt) {
      const is = !!w.awake?.('drum'); if (is !== awake) { awake = is; waking = -1; if (is) { fast += 6; w.fx?.burst?.(real(mid, .5), 80, HOT, 12, 1.8); } } if (light) light.hide = !awake;
      const m = w.music || {}, t = w.time, far = w.me?.p ? w.me.p.distanceTo(real(mid)) : 999, playing = awake && m.on, beat = m.beat || 0, since = waking >= 0 ? t - waking : -1; if (far > 700) return;
      for (const a of arms) {
        if (!a.part) continue; let want = awake ? .1 + .05 * sin(t * .9 + a.i * PI) : .16 + .035 * sin(t * .55 + a.i * 2.1); if (since >= 0) want = .1 + .14 * abs(sin(since * 5 + a.i * PI / 2));
        if (playing) { const x = (beat / 4 + a.i * .5) % 1; want = x > .82 ? 1 - ((1 - x) / .18) ** 2 * .72 : x < .5 ? 1 - .72 * (1 - (1 - x / .5) ** 2.4) : .28; const n = Math.floor(beat / 4 + a.i * .5); if (n !== a.last) { a.last = n; if (far < 160) { hitAt(a); w.fx?.put?.('ring', o, zero, 2.6, .5, HOT[a.i * 2], 1); w.fx?.burst?.(o, 10, HOT, 5, .7); if (far < 60) w.sound?.play?.('wood', { at: o, vol: .35, rate: .5 }); fast += 1.1; } } }
        a.now += (want - a.now) * (playing ? damp(26, dt) : damp(2.2, dt)); a.part.quaternion.copy(a.part.home.q).multiply(q.setFromAxisAngle(a.axis, a.now * a.far));
      }
      if (far > 160) return;
      // The skin: a spring that's tied down at its edge, so only its middle goes up and down.
      if (playing && m.newBeat) { fast += .9 + 1.4 * (m.kick || .5); if (far < 60 && (Math.floor(beat) & 1) === 0) w.fx?.put?.('ring', real(mid, .06), zero, 9.6, .9, '#ffc56a', .7); }
      const h = min(dt, .04); fast += (-wave * 420 - fast * 7) * h; wave += fast * h * 6; wave = max(-2, min(2, wave)); if (skin) skin.scale.y = 1 + wave * 1.1; if (light) light.scale.y = max(.3, 1 + wave * .3);
      const glow = awake ? .9 + .6 * (m.kick || 0) : .4; for (let i = 0; i < 6 && i < p.lamps.length; i++) p.lamps[i].power = power[i] * glow;
      if (!awake && (creak -= dt) < 0) { creak = 7 + random() * 9; if (far < 45) w.sound?.play?.('creak', { at: arms[random() * 2 | 0].part.home.p, vol: .25 }); }
      if ((puff -= dt) < 0) { puff = 1.1; if (p.marks.smoke) w.fx?.smoke?.(real(p.marks.smoke), .16, w.night > .5 ? '#8f93a0' : '#d8cbb8'); }
      if ((spark -= dt) < 0 && far < 45 && p.marks.fire) { spark = .3; u.copy(p.marks.fire.d).multiplyScalar(.7 + random() * .6); w.fx?.put?.('glow', real(p.marks.fire, .1), u, .08, .7, '#ffb65c', 1, -.05); }
      if (playing && far < 60 && random() < dt * 2.5) { u.copy(mid.d).multiplyScalar(1.4 + random()); o.copy(mid.f).applyAxisAngle(mid.d, random() * PI * 2).multiplyScalar(random() * 9.5); w.fx?.put?.('note', real(mid, .3).add(o), u, .3, 1.8, HOT[random() * 4 | 0], .8, -.05); }
    },
    gone() { if (typeof off === 'function') off(); p.lamps.forEach((l, i) => { l.power = power[i]; }); },
  };
}
