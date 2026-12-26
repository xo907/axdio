/* Axdio — The planet: "Count me in". The Thunder Drum lies on its mesa and is bored. Bo, who is tiny and counts everything in
   fours, has four stones stamped awake, each with a rhythm of its own; then one rides down the red road as fast as a record
   goes, hits the skin at its end and is thrown up in one great arc onto the drum. That's the beat it was waiting for. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, near, dist, toward, tangent, clamp, step3 } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { find, along } from '/web/app/planet/story/steps.js';
import { dial, gate, away } from '/web/app/planet/story/signs.js';
import { made } from '/web/app/planet/story/props.js';
const { sin, cos, PI, sqrt, floor, abs, max, min, random } = Math, _a = new V3(), _b = new V3(), _m = new T.Matrix4(), ZERO = new V3(), HOT = ['#ff7ac0', '#ffd98a', '#7fe0d6'], G = 17, touch = w => w.input.kind === 'touch';
const real = (s, up = 0, out = _a) => out.copy(s.d).multiplyScalar(R + s.h + up);
// Lays a flat thing on the ground the way the ground leans there.
const lay = (o, s, w, up = 0) => { const n = w.e.terrain.normal(s.d, new V3(), 1), y = s.h - w.e.terrain.height(s.d) > .06 || n.dot(s.d) < .8 ? s.d : n, z = tangent(new V3().copy(s.f), y), x = new V3().crossVectors(y, z); o.position.copy(real(s)).addScaledVector(y, up); o.quaternion.setFromRotationMatrix(_m.makeBasis(x, y, z)); };

/* ---- The four stones ---- What each one keeps: eight places in four beats. The first asleep one takes the first rhythm, wherever one begins. */
const STONES = [{ key: 'arches', name: 'at the arches' }, { key: 'oasis', name: 'at the oasis' }, { key: 'bones', name: 'at the old bones' }, { key: 'canyon', name: 'in the red canyon' }], RHYTHM = ['x...x...', 'x.x.x...', '..x...x.', 'x..x..x.'].map(s => [...s].map(c => c === 'x')), ROUNDS = 2, bits = l => l.reduce((n, on, i) => n + (on ? 2 ** i : 0), 0);
const CALLS = ['WHAT KEPT YOU?', 'ME AGAIN!', 'I RAN. IT WAS NOTHING.', 'LAST ONE! IT IS A TRICKY ONE!'], AWAKE = ['THAT IS ONE!', 'TWO! TWO ARE UP!', 'THREE! ONE MORE AND IT IS FOUR!', 'FOUR! THAT IS ALL OF THEM! THAT IS THE BEST NUMBER!'];
function stones(q, w) {
  const got = q.keep.got ||= {}, bo = q.story.folk, talk = q.story.talk, all = STONES.map((x, i) => { const o = made('pulse'), l = dial('#ffd98a'); o.visible = l.visible = false; w.e.scene.add(o, l); return { ...x, i, o, l, lit: [], rounds: 0, glow: 0 }; }), up = () => STONES.filter((x, i) => got[i]).length;
  let here = null, stood = null, done = false; const at = x => find(w, [x.key, 'stone']), asked = () => RHYTHM[min(up(), RHYTHM.length - 1)], ground = x => { x.s = at(x); if (!x.s) return; lay(x.o, x.s, w, .02); lay(x.l, x.s, w, .135); };
  // Which of the asked places the beat is at now, and how far off (in beats).
  const now = () => { const x = w.music.beat * 2; let best = -1, far = 9; asked().forEach((on, i) => { if (!on) return; const k = abs(((x - i + 4) % 8 + 8) % 8 - 4) / 2; if (k < far) { far = k; best = i; } }); return [best, far]; };
  const wake = (x, who) => { if (got[x.i]) return; got[x.i] = 1; x.rounds = 1; q.save(); const n = up(), s = x.s || at(x); if (s && dist(s.d, w.walk.d) < 120) { const p = real(s, .4); w.fx.burst(p, 70, HOT, 7, 1.4); w.fx.notes(p, 14, HOT); for (const r of [2, 3.4, 5]) w.fx.put('ring', p, ZERO, r, .9, '#ffd98a', 1.2); w.view.shake(.5); w.sound.play('gate', { at: p, step: n * 2 }); w.sound.play('drum', { at: p, vol: 1, low: true }); w.places.all[x.key]?.code?.stone?.(true); } if (who) w.hud.toast(`${who} woke the stone ${x.name}`); else if (bo.all.bo.body) talk.call(bo.all.bo.body, AWAKE[n - 1]); if (n >= STONES.length && !done) { done = true; setTimeout(() => q.next(), 1500); } };
  const stamp = jumped => {
    const x = here; if (!x || got[x.i] || w.time - (x.last ?? -9) < .12) return; x.last = w.time; const p = real(x.s, .12), [i, far] = now(); if (!jumped) w.act('stamp'); w.fx.dust(p, 5, w.dust?.() || '#d9b184'); if (far * w.music.len > .17 && far > .27 || x.lit[i]) { if (!x.lit[i]) { x.lit = []; w.sound.play('miss', { at: p }); } return; }
    x.lit[i] = w.music.beat; const n = x.lit.filter(Boolean).length; w.fx.put('ring', p, ZERO, 1.5, .45, '#ffd98a', 1.4); w.fx.burst(p, 12, HOT, 3, .5); w.fx.notes(p, 1, '#ffd98a'); w.view.shake(.16); w.sound.play('hit', { at: p, step: n + x.rounds * 3, good: 1 - far * 3 }); w.sound.play('drum', { at: p, vol: .8 });
    if (asked().every((on, k) => !on || x.lit[k])) { x.rounds++; x.lit = []; w.fx.put('ring', p, ZERO, 2.6, .8, '#7fe0d6', 1.4); if (x.rounds >= ROUNDS) wake(x), q.tell(x.i); }
  }, off = w.on('land', ({ x }) => { if (x > .2) stamp(true); });
  return {
    of: STONES.length, get n() { return up(); }, high: 2, say: () => (here && !got[here.i] ? touch(w) ? 'Tap the button when the light meets a bright pad' : 'Stamp when the light meets a bright pad' : up() ? 'Wake the other pulse stones' : 'Find the pulse stones and stamp them awake'),
    at() { let best = null, far = 1e9; for (const x of all) { if (got[x.i]) continue; const s = x.s || at(x), k = s ? dist(s.d, w.walk.d) : 1e9; if (k < far) { far = k; best = s; } } return best; }, part: (i, user) => { const x = all[i]; if (x) wake(x, w.name(user)); },
    ask: () => (here && !got[here.i] ? { key: 'stamp', say: 'Stamp', pulse: true, rank: 8, icon: 'drum', do: () => stamp() } : null),
    frame(dt) {
      if (!done && up() >= STONES.length) { done = true; q.next(); return; } const m = w.walk, b = w.music.beat; here = null; if (stood == null || (stood -= dt) < 0) { stood = .6; for (const x of all) { ground(x); x.far = x.s ? dist(x.s.d, m.d) : 1e9; const see = x.far < 170; x.o.visible = see; x.l.visible = see && x.far < 60; } }
      for (const x of all) {
        if (!x.l.visible) continue; const k = dist(x.s.d, m.d), on = !!got[x.i], hand = ((b * 2) % 8 + 8) % 8, u = { hand, asked: on ? 255 : bits(asked()), rounds: on ? 1 : x.rounds / ROUNDS }; if (k < 1.5 && abs(m.y - x.s.h) < 2.5) here = x; x.lit.forEach((t, i) => { if (t && b - t > 4.4) x.lit[i] = 0; }); u.lit = on ? (w.music.kick > .5 ? 255 : 0) : bits(asked().map((_, i) => !!x.lit[i])); x.glow += ((on ? .7 : here === x ? 1.15 : k < 14 ? .75 : .4) - x.glow) * min(1, dt * 5); u.on = x.glow; x.l.set(u); if (k > 3 && !on) x.rounds = 0;
        // Bo is always there first, and stamps it for you to see.
        const o = bo.all.bo; if (!on && k < 42 && o.stone !== x.i) { o.stone = x.i; const d = near(x.s.d, x.s.f, 1.9, .5, new V3()); bo.put('bo', { d, f: toward(d, x.s.d), h: w.solids.floor(d, x.s.h + 1.5) }); x.hi = 0; } if (o.stone === x.i && o.body && !talk.who) { if (!on && k < 13 && !x.hi) { x.hi = 1; talk.call(o.body, CALLS[up()]); } if (!on && here !== x && k < 20) { const i = floor(hand); if (i !== x.beat) { x.beat = i; if (asked()[i]) { o.body.do('stamp'); w.sound.play('drum', { at: x.o.position, vol: .35 }); } } } else if (on && w.music.newBeat && k < 30 && w.rand() < .5) o.body.do('clap'); }
      }
    },
    shut() { off(); for (const x of all) { away(x.o); away(x.l); } bo.all.bo.stone = null; bo.put('bo', null); },
  };
}

/* ---- The run, the skin, and up ---- */
const RUN = { road: 'drum', from: .07, to: .87, many: 10 }, SKIN = .985, FAST = 10.5;
function ride(q, w) {
  const list = along(w, RUN), [skin] = along(w, { ...RUN, from: SKIN, many: 1 }), rings = [], o = made('thrower'), glow = dial('#ff7ac0', 6.4); skin.f = toward(skin.d, find(w, ['drum', 0, 0]).d); lay(o, skin, w, .02); lay(glow, skin, w, .24); glow.set({ asked: 255, rounds: 1, on: 0 }); w.e.scene.add(o, glow); let n = q.keep.n || 0, thrown = false, told = 0, slow = -9;
  const show = () => list.forEach((s, i) => { const on = i >= n && i < n + 4; if (on && !rings[i]) { rings[i] = gate(i % 2 ? '#7fe0d6' : '#ff7ac0', 2.5); rings[i].at(s, 1.5); w.e.scene.add(rings[i]); } else if (!on && rings[i]) { away(rings[i]); rings[i] = null; } if (rings[i]) rings[i].material.uniforms.on.value = i === n ? 1.3 : .45; }); show();
  return {
    of: list.length, get n() { return n; }, high: 3, noBeacon: true, say: () => (w.walk.mode === 'ride' || thrown ? 'Down the red road, as fast as it goes, and onto the skin' : touch(w) ? 'Hop on your record and ride down the red road' : 'Hop on your record (R) and ride down the red road'), at: () => list[n] || skin,
    frame(dt) {
      const m = w.walk, fast = m.mode === 'ride' || m.mode === 'air'; glow.set({ hand: (w.music.beat * 2) % 8, on: .5 + .5 * w.music.kick, lit: w.music.kick > .6 ? 255 : 0 }); if (thrown) return;
      // Through a ring, or past it: the next one counts.
      for (let i = min(list.length, n + 3) - 1; i >= n; i--) { const s = list[i]; if (dist(s.d, m.d) < 3.6 && abs(m.y - s.h) < 5) { const p = real(s, 1.4); if (fast) { w.fx.burst(p, 26, HOT, 6, .7); w.fx.notes(p, 3, HOT); w.sound.play('drum', { at: p, vol: .9, step: i }); w.sound.play('gate', { at: p, step: i + 1 }); if (m.mode === 'ride') m.v.multiplyScalar(1.16); w.view.shake(.1); } n = q.keep.n = i + 1; show(); break; } }
      // Whoever goes back up to try again finds the rings lit again.
      if (n > 2 && dist(list[0].d, m.d) < 9) { n = q.keep.n = 0; show(); }
      const k = dist(skin.d, m.d); if (k > 2.7 || abs(m.y - skin.h) > 1.6) return; if (fast && m.speed > FAST) { thrown = true; rings.forEach(away); rings.length = 0; q.keep.n = n; throwUp(w, skin, find(w, ['drum', 0, 0]), () => q.next()); }
      else if (w.time - slow > 1.4) { slow = w.time; m.vy = 8.5; m.y += .2; m.mode = 'air'; m.air = 1; m.since = 1; w.fx.dust(real(skin, .2), 9, '#d9b184'); w.sound.play('skin', { at: real(skin), vol: .5 }); if (++told === 1) w.hud.toast('A little hop. It wants you at full speed, on the record'); }
    },
    shut() { rings.forEach(r => r && away(r)); away(o); away(glow); },
  };
}
// Thrown: a true arc from one place onto another, high over both; the camera flies beside.
function throwUp(w, from, to, then) {
  const m = w.walk, me = w.me, far = dist(from.d, to.d), y0 = from.h + .3, y1 = to.h, top = max(y0, y1) + 21, v = sqrt(2 * G * (top - y0)), long = v / G + sqrt(2 * (top - y1) / G), f = toward(from.d, to.d, new V3()), d0 = from.d.clone(), side = random() < .5 ? 1 : -1, eye = new V3(), look = new V3(); let t = 0, down = false;
  const o = { key: 'thrown', ask: () => null, tell: () => true, leave() {}, move(dt) {
    if (down) return; t = min(long, t + dt); near(d0, f, 0, far * t / long, m.d); tangent(m.f.copy(toward(m.d, t < long * .98 ? to.d : _b.copy(m.d).add(f))), m.d); m.y = y0 + v * t - G / 2 * t * t; m.vy = v - G * t; m.speed = far / long; m.v.copy(m.f).multiplyScalar(m.speed); me.mode = 'air'; const p = _a.copy(m.d).multiplyScalar(R + m.y + .3); if (random() < dt * 60) w.fx.put('spark', p, _b.set(random() - .5, random() - .5, random() - .5).multiplyScalar(1.2), .07, 1.1, HOT[random() * 3 | 0], 1.5, .6);
    if (t < long) return; down = true; m.put(to.d, f, w.solids.floor(to.d, y1 + 1)); w.act('stamp'); boom(w, to); w.view.give(); w.free(o); setTimeout(then, 900);
  } };
  w.act(null); w.take(o); m.mode = 'held'; w.view.shake(.6); const p = real(from, .3); w.fx.burst(p, 60, HOT, 9, 1.2); w.fx.dust(p, 26, '#d9b184', .5); for (const r of [2.6, 4]) w.fx.put('ring', p, ZERO, r, .6, '#ffd98a', 1.3); w.sound.play('skin', { at: p, vol: 1 }); w.sound.play('whoosh', { at: p }); w.say('skin', { awake: false, story: true });
  w.view.lend((cam) => { const k = clamp(t / long), wide = 5 + 5 * sin(k * PI); eye.copy(m.d).multiplyScalar(R + m.y + 2.4 + 3 * sin(k * PI)).addScaledVector(m.f, -wide).addScaledVector(_b.crossVectors(m.d, m.f), side * wide * .75); const g = w.e.terrain.height(_b.copy(eye).normalize()) + R + 1; if (eye.length() < g) eye.setLength(g); toDrawn(eye, cam.position); look.copy(m.d).multiplyScalar(R + m.y + 1).lerp(real(to, 1, _b), .12 + .3 * step3(.3, .9, k)); toDrawn(look, look); _m.lookAt(cam.position, look, m.d); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = 62; }, .45);
}
// And down: the whole mesa jumps.
function boom(w, s) {
  const p = real(s, .25, new V3()), side = new V3().crossVectors(s.d, s.f); w.view.shake(1); w.sound.play('boom', { at: p, vol: 1 }); w.sound.play('drum', { at: p, vol: 1, low: true }); for (const [r, t] of [[3, .7], [6, 1], [10, 1.4], [15, 1.9]]) w.fx.put('ring', p, ZERO, r, t, '#ffd98a', 1.2); w.fx.burst(p, 110, HOT, 13, 1.7); w.fx.notes(p, 24, HOT);
  for (let i = 0; i < 90; i++) { const a = random() * PI * 2, r = 1.5 + random() * 11; _b.copy(s.f).multiplyScalar(cos(a)).addScaledVector(side, sin(a)); w.fx.put('puff', _a.copy(p).addScaledVector(_b, r), _b.multiplyScalar(5 + random() * 7).addScaledVector(s.d, 1 + random() * 3), .5 + random() * .9, 1.4 + random() * 1.4, random() < .5 ? '#d9a06c' : '#ecc88c', 0, .5); }
}

/* ---- What he says ---- He never stays where he is: four sides of the drum, four things to say. */
const SIDES = [[0, 11], [-11, 0], [0, -11], [11, 0]].map(([x, z]) => ['drum', x, z]), hop = n => (w, s) => s.folk.go('bo', SIDES[n], { pace: 8, hop: .45 }), WAITS = 'You left at two and a half. Nobody leaves at two and a half!';
export default {
  title: 'Count me in', kind: 'main', n: 7, who: 'bo', needs: ['intro'], wakes: 'drum', gift: 'poncho', end: 'The Thunder Drum is awake', letter: 'drum', notes: 20,
  text: 'Somebody on the red mesa is shouting numbers. There are only four of them.',
  steps: [
    { kind: 'talk', who: 'bo', put: SIDES[0], starts: 4, calls: ['ONE!', 'YOU THERE! UP HERE! BY THE DRUM!'], back: 'ONE! AGAIN!', say: 'Find out who is shouting numbers by the Thunder Drum', lines: [{ act: 'cheer' }, 'ONE!', "I'm Bo. Keeper of the Thunder Drum. That was the first thing.", 'I do everything in fours. The other three are over there.'], rest: 60, after: hop(1) },
    { kind: 'talk', who: 'bo', put: SIDES[1], starts: 3.5, back: WAITS, say: 'Go after Bo', lines: ['TWO!', 'This is the biggest drum anywhere. You could park a village on it.', { mood: 'sad' }, 'And it lies here. All day. It is so BORED.', { mood: null }], rest: 60, after: hop(2) },
    { kind: 'talk', who: 'bo', put: SIDES[2], starts: 3.5, back: WAITS, say: 'Go after Bo', lines: ['THREE!', 'It needs a beat with WEIGHT behind it. I jump on it every morning.', { act: 'shy' }, 'I weigh as much as a sandwich.', { act: 'think' }, 'And the four pulse stones nodded off. They used to count it in.'], rest: 60, after: hop(3) },
    { kind: 'talk', who: 'bo', put: SIDES[3], starts: 3.5, back: WAITS, say: 'Go after Bo', lines: ['FOUR!', { act: 'stamp' }, 'STAMP them awake! The arches, the oasis, the old bones, the canyon.', { ask: ['How will I know when?', 'I was born on the beat'], then: [['A light runs round. When it meets a bright pad: STAMP.', 'Jumping counts too. Jumping is stamping with a run-up.'], [{ act: 'laugh' }, 'EVERYBODY says that.', 'The stones will tell us. They are very honest.']] }, "Go! I'll be there before you. I'm always there before anybody."] },
    { kind: 'own', make: stones },
    { kind: 'talk', who: 'bo', put: ['drum', -13.4, -27.6], starts: 4, calls: ['UP HERE! THE ROAD! COME UP!'], back: 'WHERE WERE WE? AH! WEIGHT!', say: 'Back up to Bo, at the top of the red road', lines: [{ act: 'cheer' }, 'ALL FOUR! Can you feel them? In your knees?', 'So. The drum. It wants ONE beat from you. A BIG one.', { act: 'think' }, 'Take your record. Down the red road, through the rings, as fast as it goes.', { ask: ["What's at the bottom?", 'I never brake'], then: [['A skin. I tied it down myself. Very, very tight.', "It throws. I went up on Monday. I'm told I landed on Tuesday."], [{ act: 'clap' }, 'GOOD! Because there is no plan for people who brake!']] }, 'I shall count you in. ONE! TWO! ...', { wait: .4 }, 'GO! I only ever needed two!'] },
    { kind: 'own', make: ride },
    { kind: 'wake', key: 'drum', rest: 100 },
    { kind: 'talk', who: 'bo', put: ['drum', 2.2, 5], starts: 7, say: 'Bo has something to say. For once, quietly', lines: [{ act: 'gasp' }, '...', { wait: .8 }, { act: 'whisper' }, 'thank you', { wait: .6 }, "That was my quiet voice. I've been saving it up.", { mood: 'happy' }, 'They heard that in the SEA! They felt it in the SNOW!', 'Here. My second poncho. Four colours. I counted. FOUR!'] },
    { kind: 'gift', what: 'poncho' },
    { kind: 'event', on: 'skin', if: x => x?.awake, at: w => { const l = w.features.get('ways')?.skins; let best = null, far = 1e9; for (const s of l || []) { const k = dist(s.d, w.walk.d); if (k < far) { far = k; best = s; } } return best && { d: best.d, f: best.f, h: best.h + .5 }; }, say: 'Every drum in the ground is awake now: jump on one', after: (w, s) => s.folk.put('bo', null) },
  ],
};
