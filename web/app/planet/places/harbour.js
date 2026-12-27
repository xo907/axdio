/* Axdio — The planet: the harbour, what moves there: boats on the swell, the crane that is a tone arm (it lowers its needle when music plays,
   and swings when somebody pulls its lever), the barge's lanterns that go round, bollards that ring, piers that play like a marimba, gulls with opinions. */
import * as T from '/web/app/planet/lib/three.js';
import { R, damp } from '/web/app/planet/core/math.js';
const { sin, cos, PI, min, max, abs, floor, random, hypot, atan2 } = Math, X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1), RAD = PI / 180;
// Eight bollards: a major scale; sixty-two planks on each pier: a pentatonic one, up and up.
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12], PENTA = [0, 2, 4, 7, 9], COLOURS = ['#c9503d', '#d9803a', '#e6ad45', '#8a9f4a', '#4b8f88', '#4a7fa3', '#7d7ab8', '#d98fb0'], rate = n => 2 ** (n / 12);
export default function live(w, p) {
  const q = new T.Quaternion(), v = new T.Vector3(), u = new T.Vector3(), M = p.marks, O = new T.Vector3(), ex = new T.Vector3(), ez = new T.Vector3(), here = new T.Vector3(), to = new T.Vector3();
  const real = (m, up = 0) => v.copy(m.d).multiplyScalar(R + m.h + up); O.copy(M.basin.d); ex.copy(M.basinx.d).sub(O).normalize(); ez.copy(M.basinz.d).sub(O).normalize(); const mid = real(p.marks.basin).clone();
  const boats = [['low', .05, .018, .9], ['middle', .06, .028, 1.15], ['high', .07, .045, 1.5], ['float1', .035, .03, 1.7], ['float2', .035, .03, 1.6], ['float3', .035, .03, 1.8]].map(([n, up, roll, pace], i) => ({ o: p.parts[n], up, roll, pace, i, kick: 0 })).filter(b => b.o), arm = p.parts.arm, rim = p.parts.rim, gulls = [1, 2, 3, 4, 5, 6].map((n, i) => ({ o: p.parts['gull' + n], look: 0, want: 0, t: i, hop: 0, tilt: 0 })).filter(g => g.o);
  let near = 0, close = false, swing = 0, swung = 0, dip = 0, turn = 0, speed = 0, plank = -1, side = 0, smoke = 0, wave = 0;
  const lift = (o, m) => o.position.copy(o.home.p).addScaledVector(o.home.d, m), seen = d => { here.subVectors(d, O); return here; };
  function ring(i, far) { const s = p.spots.find(s => s.id === 'bell' + (i + 1)); if (!s) return; w.sound?.play?.('bell', { at: s.d, vol: far ? .5 : .8, rate: rate(SCALE[i]) * .75 }); real(s, .25); w.fx?.notes?.(v, 2, COLOURS[i]); w.fx?.put?.('ring', v, u.copy(s.d).multiplyScalar(.25), .5, .8, COLOURS[i], .6, 0); }
  function pull() { swing = (swing + 1) % 3; if (M.basin) w.sound?.play?.('creak', { at: p.spots.find(s => s.id === 'crane')?.d || M.basin.d, vol: .7, rate: .8 }); }
  const offs = [w.net?.on?.('harbour', (user, d) => { if (!d) return; if (d.b >= 0 && d.b < 8) ring(d.b | 0, true); else if (d.c >= 0 && d.c < 3) { swing = (d.c + 2) % 3; pull(); } })];
  return {
    frame(dt) {
      if ((near -= dt) <= 0) { near = .5; close = !w.me?.p || w.me.p.distanceTo(mid) < 120; } if (!close) return; const m = w.music || {}, on = !!m.on, t = w.time;
      for (const b of boats) { b.kick *= Math.exp(-dt * 2); lift(b.o, sin(t * b.pace + b.i * 1.9) * b.up + (on ? (m.kick || 0) * .02 : 0) - b.kick * .1); b.o.quaternion.copy(b.o.home.q).multiply(q.setFromAxisAngle(Z, sin(t * b.pace * .8 + b.i * 2.3) * b.roll)).multiply(q.setFromAxisAngle(X, sin(t * b.pace * .63 + b.i) * b.roll * .5)); }
      // The tone arm: music lowers it over the record; without any it rests, a little up.
      if (arm) { const goal = [0, .75, -.42][swing] + (on ? .05 * sin(t * .21) : .02 * sin(t * .3)); swung += (goal - swung) * damp(.8, dt); dip += ((on ? .055 : -.03) - dip) * damp(1.2, dt); arm.quaternion.copy(arm.home.q).multiply(q.setFromAxisAngle(Y, swung)).multiply(q.setFromAxisAngle(X, dip + (on ? (m.kick || 0) * .004 : 0))); }
      if (rim) { speed += ((on ? .32 : .03) - speed) * damp(.7, dt); turn = (turn + speed * dt) % (PI * 2); rim.quaternion.copy(rim.home.q).multiply(q.setFromAxisAngle(Y, turn)); }
      // Whoever walks on a pier plays it: every plank its note, higher towards the end.
      if (w.me?.d) { const h = seen(w.me.d), x = h.dot(ex) * R, z = h.dot(ez) * R, r = hypot(x, z), a = atan2(x, -z) / RAD, k = (abs(a) - 47.5) / 76.5; if (r > 14 && r < 17.8 && k > 0 && k < 1 && abs(w.me.y - p.h - .1) < .25) { const i = floor(k * 21), s = a > 0 ? 1 : -1; if (i !== plank || s !== side) { plank = i; side = s; const n = PENTA[i % 5] + 12 * floor(i / 5); w.sound?.play?.('chime', { at: w.me.d, vol: .32, rate: rate(n) * .42 }); w.fx?.notes?.(v.copy(w.me.d).multiplyScalar(R + w.me.y + .15), 1, COLOURS[i % 8]); } } else plank = -1; }
      // Gulls look about, at you when you come close, and say what they think.
      for (const g of gulls) { const o = g.o; if ((g.t -= dt) <= 0) { g.t = 1.2 + random() * 3.5; g.want = (random() - .5) * 2.4; g.tilt = random() < .3 ? .3 : 0; if (w.me?.d) { to.subVectors(w.me.d, o.home.d); const far = to.length() * R; if (far < 7) { q.copy(o.home.q).invert(); to.applyQuaternion(q); g.want = atan2(to.x, to.z); g.t = .5; if (far < 2.4 && g.hop <= 0) { g.hop = 1; g.t = 1.6; w.sound?.play?.('horn', { at: o.home.d, vol: .22, rate: 2.6 + random() * .5 }); if (w.fx?.put) { v.copy(o.home.p).addScaledVector(o.home.d, .5); w.fx.put('feather', v, u.copy(o.home.d).multiplyScalar(.6), .16, 2.2, '#f7f4ec', 0, .35); } } } } } g.hop = max(0, g.hop - dt * 1.8); let d = g.want - g.look; d -= Math.round(d / (PI * 2)) * PI * 2; g.look += d * damp(7, dt); lift(o, sin(g.hop * PI) * .35 + (on ? (m.kick || 0) * .03 : 0)); o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(Y, g.look)).multiply(q.setFromAxisAngle(X, g.tilt * sin(min(1, g.t) * PI))); }
      if (w.fx && M.smoke && (smoke -= dt) <= 0) { smoke = .5; w.fx.smoke(real(M.smoke), .4, '#c9c6c0'); }
      if (on && m.newBeat && w.fx) { wave++; if (wave % 2 === 0) w.fx.notes(real(M['seal' + (1 + (wave >> 1) % 3)] || M.basin, 1.5), 1, '#' + (m.colour?.getHexString?.() || 'ffd98a')); }
    },
    use(id) { if (id.startsWith('bell')) { const i = +id.slice(4) - 1; ring(i); w.net?.send?.('harbour', { b: i }); } else if (id === 'crane') { pull(); w.net?.send?.('harbour', { c: swing }); } },
    gone() { for (const f of offs) typeof f === 'function' && f(); },
  };
}
