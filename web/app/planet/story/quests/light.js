/* Axdio — The planet: "The last word". Captain Coda's stories end one word early, and so did the one he told his whale. Three
   organ stops lie about the sea: a hermit crab lives in one, one lies in the sand by the wreck where bubbles rise on the
   beat, and the third is thrown about by a geyser in the crater lake. Back at the Organ Light they're pulled in the order of
   the waves, Basso comes up to listen, and somebody finishes a sentence. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, near, dist, toward, tangent, clamp, damp, lerp, step3, place } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { waveAt } from '/web/app/planet/core/water.js';
import { swell, away } from '/web/app/planet/story/signs.js';
import { made } from '/web/app/planet/story/props.js';
const { sin, cos, PI, abs, min, max, floor, round, random } = Math, _a = new V3(), _b = new V3(), _c = new V3(), _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), ZERO = new V3();
// The three stops: the low one is gold, then green, then the high one, coral. sea: what it says when it's found.
const STOPS = [{ c: '#ffc44d', name: 'gold', got: 'The low stop. It hums right up your arm' }, { c: '#5fe0b0', name: 'green', got: 'The middle stop. It smells of old ships' }, { c: '#ff7d6b', name: 'coral', got: 'The high stop. Still warm' }], SHINE = STOPS.map(s => [s.c, '#fff5e1', '#bfe4ff']);
const real = (d, h, out = _a) => out.copy(d).multiplyScalar(R + h), spot = (w, k) => { const p = w.map.places[k]; return { d: new V3(...p.d), f: new V3(...p.f), h: p.h }; };
const stand = (o, d, f, h, x = 0, y = 0, z = 0) => { place(_m, d, f, h); _m.decompose(o.position, o.quaternion, _a); if (x || y || z) o.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z))); };
// Places on the sea floor round a middle, from r0 to r1 metres off and from least to most metres deep, not too near each other.
function floors(w, c, many, r0, r1, least, most, apart = 7) {
  const out = []; for (let i = 0; i < 700 && out.length < many; i++) { const a = i * 2.39996, r = r0 + (r1 - r0) * ((i * .618) % 1), d = near(c.d, c.f, sin(a) * r, cos(a) * r, new V3()), h = w.e.terrain.height(d), deep = w.water(d) - h; if (deep < least || deep > most || out.some(o => dist(o.d, d) < apart)) continue; out.push({ d, f: toward(d, c.d), h }); } return out;
}
const bubbles = (w, d, h, n, wide = .25, up = 1.1) => { for (let i = 0; i < n; i++) w.fx.put('bubble', real(d, h + .15).addScaledVector(_b.set(random() - .5, random() - .5, random() - .5), wide * 2), _c.copy(d).multiplyScalar(up * (.7 + random() * .7)), .04 + random() * .08, 1.5 + random(), '#e8faff', .15, -.6); };

/* ---- The reef: somebody lives in it ---- He runs when one comes near, but has to get his breath back. */
function reef(w, keep, got) {
  const c = spot(w, 'reef'), l = floors(w, c, 9, 12, 32, 1.9, 3.6, 8); if (!l.length) l.push({ ...c }); const legs = [0, 1].map(i => made('crab', STOPS[0].c, i)), g = new T.Group(); g.add(...legs); w.e.scene.add(g); let at = l[0], to = null, k = 0, long = 1, rest = 0, hop = 0, said = 0; const now = { d: at.d.clone(), f: at.f.clone(), h: at.h }, HOLD = 3;
  const flee = () => { const m = w.walk.d; let best = null, far = -1e9; for (const s of l) { if (s === at) continue; const r = dist(s.d, now.d), v = dist(s.d, m) - max(0, r - 15) * 3 - (r < 6 ? 9 : 0) + random() * 5; if (v > far) { far = v; best = s; } } if (!best) return; to = best; k = 0; long = max(1, dist(now.d, to.d)); now.from = now.d.clone(); w.sound.play('scuttle', { at: real(now.d, now.h) }); };
  return {
    at: () => now, high: 1.1, say: () => (keep.c ? 'He holds on tight. Once more, while he gets his breath back' : 'A crab lives in the first stop. Catch him while he gets his breath back'),
    ask: () => (!to && dist(now.d, w.walk.d) < 2.3 && abs(w.walk.y - now.h) < 3.4 ? { key: 'crab', say: 'Pull at the stop', rank: 8, at: { d: now.d, h: now.h + .4 }, do: () => { w.act('pickup'); keep.c = (keep.c || 0) + 1; const p = real(now.d, now.h + .3); w.fx.burst(p, 14, SHINE[0], 2, .6); w.fx.dust(p, 6, '#e6d6ae'); if (keep.c >= HOLD) { got(); return; } w.sound.play('pop', { at: p, step: keep.c }); if (keep.c === 1) w.hud.toast('He holds on with all his legs'); flee(); } } : null),
    frame(dt) {
      const m = w.walk; if (to) {
        k = min(1, k + dt * 6.4 / long); now.d.copy(now.from).lerp(to.d, k).normalize(); now.f.copy(toward(now.d, k < .98 ? to.d : _b.copy(now.d).multiplyScalar(2).sub(m.d).normalize())); now.h = w.solids.floor(now.d, w.e.terrain.height(now.d) + .9); hop += dt; if (random() < dt * 26) w.fx.dust(real(now.d, now.h + .06), 1, '#e6d6ae', .14); if (k >= 1) { at = to; to = null; rest = 4.2; w.fx.dust(real(now.d, now.h + .06), 5, '#e6d6ae'); }
      } else { rest -= dt; const r = dist(now.d, m.d); if (rest > 0 && random() < dt * 7) bubbles(w, now.d, now.h + .3, 1, .06); if (r < 7) { now.f.lerp(toward(now.d, m.d, _b), damp(5, dt)); tangent(now.f, now.d); } if (rest <= 0 && r < 4.6) { if (!said++) w.hud.toast('He has seen you'); flee(); } }
      // Sideways, as crabs go; on the spot he taps his feet with the music.
      const run = !!to, beat = w.music.beat % 1, up = run ? abs(sin(hop * 21)) * .07 : (1 - beat) ** 3 * .035, i = run ? hop * 15 & 1 : floor(w.music.beat) & 1; legs[0].visible = !i; legs[1].visible = !!i; stand(g, now.d, now.f, now.h + up, run ? 0 : sin(w.time * 5) * (rest > 0 ? .09 : .02), run ? PI / 2 : 0, run ? sin(hop * 21) * .14 : 0);
    }, shut() { g.children.slice().forEach(away); g.removeFromParent(); },
  };
}

/* ---- The wreck: something under the sand breathes in time ---- */
const FOUND = ['A clam. It was asleep. It is not any more', 'An old boot. The other one', 'Somebody buried a spoon here. Nobody knows why', 'A second clam. They know each other'];
function wreck(w, keep, got) {
  const c = spot(w, 'wreck'), bay = floors(w, c, 1, 30, 46, 2.9, 3.6)[0] || c, l = floors(w, bay, 5, 0, 15, 2.2, 4.4, 5.5);       // all in one bay, so one sees them together
  if (!l.length) l.push({ ...c }); const right = (keep.w ??= random() * l.length | 0) % l.length, wide = {}, mid = { d: l.reduce((s, x) => s.add(x.d), new V3()).normalize(), f: c.f, h: 0 }; let wrong = 0, busy = false, last = -1;
  l.forEach((x, i) => { x.o = made('heap', false); x.next = random() * 2; w.e.scene.add(x.o); x.h = w.solids.floor(x.d, x.h + .6); stand(x.o, x.d, x.f, x.h - .03, 0, i * 1.7, 0); }); const close = () => { let b = null, far = 2; for (const x of l) { const k = dist(x.d, w.walk.d); if (!x.dug && k < far) { far = k; b = x; } } return b; };
  const dig = async x => {
    if (busy) return; busy = true; w.act('pickup'); const p = real(x.d, x.h + .3, new V3()); w.sound.play('dig', { at: p }); for (let i = 0; i < 3; i++) { w.fx.dust(p, 9, '#e6d6ae', .35); bubbles(w, x.d, x.h, 4); await new Promise(r => setTimeout(r, 190)); } busy = false; if (wide.over) return; x.dug = true; away(x.o); x.o = made('heap', true); w.e.scene.add(x.o); stand(x.o, x.d, x.f, x.h - .03);
    if (l.indexOf(x) === right) { got(); return; } x.clam = made('clam', .15); w.e.scene.add(x.clam); stand(x.clam, x.d, x.f, x.h); x.open = w.time; bubbles(w, x.d, x.h, 12); w.sound.play('clam', { at: p }); w.hud.toast(FOUND[wrong++ % FOUND.length]);
  };
  return {
    at: () => (dist(mid.d, w.walk.d) > 17 ? mid : null), high: 1, say: () => (w.walk.mode === 'dive' || dist(mid.d, w.walk.d) > 40 ? 'By the wreck, dig in the sand where bubbles rise on the beat' : w.input.kind === 'touch' ? 'Dive down, and dig where bubbles rise on the beat' : 'Dive (Z), and dig where bubbles rise on the beat'),
    ask: () => { const x = !busy && close(); return x && w.walk.y - x.h < 1.7 ? { key: 'dig', say: 'Dig here', rank: 8, at: { d: x.d, h: x.h + .4 }, do: () => dig(x) } : null; },
    frame(dt) {
      const b = floor(w.music.beat), tick = b !== last; last = b; l.forEach((x, i) => { if (x.dug) { if (x.clam) { const t = w.time - x.open, y = t < .5 ? sin(t / .5 * PI) * .35 : 0; stand(x.clam, x.d, x.f, x.h + y, 0, 0, sin(w.time * 3 + i) * .03); } return; }
        // The right one: a round puff on every beat, and a glint. The others whenever they like.
        if (i === right) { if (tick) { bubbles(w, x.d, x.h, 7, .16, 1.5); w.fx.put('ring', real(x.d, x.h + .3), ZERO, .8, .5, STOPS[1].c, .9); w.sound.play('bubble', { at: real(x.d, x.h), step: b % 4 }); } x.o.scale.setScalar(1 + .1 * w.music.kick); } else if ((x.next -= dt) < 0) { x.next = .3 + random() ** 2 * 3.4; bubbles(w, x.d, x.h, 2 + random() * 5 | 0, .16, 1.5); } });
    }, shut() { wide.over = true; for (const x of l) { away(x.o); if (x.clam) away(x.clam); } },
  };
}

/* ---- The crater: a geyser that won't share ---- Every eight beats it throws the stop up. A ring on the water shows where it will come down. */
function crater(w, keep, got) {
  const lake = w.map.lakes.find(x => x.key === 'crater'), d0 = new V3(...lake.d).normalize(), c = { d: d0, f: tangent(new V3(.3, 1, .2), d0), h: lake.level }, o = made('stop', STOPS[2].c), G = 6.4, LONG = 3.5; o.scale.setScalar(2); o.visible = false; w.e.scene.add(o); let t = -1, bar = -1, land = d0.clone(), ring = 0, missed = 0; const now = { d: d0.clone(), f: c.f, h: lake.level };
  return {
    at: () => (t >= 0 ? { d: land, f: c.f, h: lake.level } : c), high: 1.4, say: () => (dist(d0, w.walk.d) > 24 ? 'The third stop came down in the lake on top of the volcano' : 'Be where the ring is when the stop comes down'),
    frame(dt) {
      const b = w.music.beat, now8 = floor(b / 8), into = b - now8 * 8, by = dist(d0, w.walk.d); if (by > 130) { o.visible = false; t = -1; return; }
      // It gurgles for two beats, then up it goes.
      if (t < 0) { if (into > 5.5 && random() < dt * 60) { bubbles(w, d0, lake.level - .6, 1, .9); if (random() < .2) w.fx.put('puff', real(d0, lake.level + .1), _b.copy(d0).multiplyScalar(1.4), .5, 1, '#eef6f6', 0, -.1); } if (now8 !== bar) { const first = bar < 0; bar = now8; if (first) return; t = 0; const a = random() * PI * 2, r = 3.2 + random() * 3.6; near(d0, c.f, sin(a) * r, cos(a) * r, land); w.sound.play('geyser', { at: real(d0, lake.level) }); if (by < 40) w.view.shake(.25); w.fx.splash(real(d0, lake.level + .1), 1); } }
      if (t < 0) { o.visible = false; return; } t += dt; if (t < 1.1) for (let i = 0; i < 3; i++) { w.fx.put('drop', real(d0, lake.level + .1), _b.copy(d0).multiplyScalar(9 + random() * 4).addScaledVector(_c.set(random() - .5, random() - .5, random() - .5), 2.4), .06 + random() * .1, 1.7, '#e6f7fa', 0, 8); if (i < 2) w.fx.put('puff', real(d0, lake.level + .4), _b.copy(d0).multiplyScalar(5 + random() * 5).addScaledVector(_c, .8), .5 + random() * .7, 1.5, '#f2f9fa', 0, 2.6); }
      const k = min(1, t / LONG), y = G * LONG / 2 * t - G / 2 * t * t; o.visible = true; now.d.copy(d0).lerp(land, k).normalize(); now.h = lake.level + max(-.2, y); stand(o, now.d, c.f, now.h, t * 3.1, 0, t * 2.3); if (random() < dt * 30) w.fx.put('spark', real(now.d, now.h), ZERO, .07, .9, STOPS[2].c, 1.4, .4); if ((ring -= dt) < 0) { ring = .42; w.fx.put('ring', real(land, lake.level + .12), ZERO, 2.4 - k, .6, STOPS[2].c, 1.5); w.fx.put('ring', real(land, lake.level + .13), ZERO, .7, .5, '#fff5e1', 1); }
      if (t > LONG * .6 && y < 2.1 && dist(now.d, w.walk.d) < 2.1 && abs(w.walk.y - now.h) < 3.4) { w.act('pickup'); t = -1; got(); return; } if (t >= LONG) { t = -1; w.fx.splash(real(land, lake.level + .1), .5); w.sound.play('splash', { at: real(land, lake.level), vol: .5 }); if (by < 16 && !missed++) w.hud.toast('The geyser takes it back. It will throw it again'); }
    }, shut() { away(o); },
  };
}

/* ---- All three, in any order; friends can share them out ---- */
function dive(q, w) {
  const got = q.keep.got ||= {}, make = [reef, wreck, crater], where = ['reef', 'wreck', 'volcano'].map(k => spot(w, k)), lake = w.map.lakes.find(x => x.key === 'crater'); where[2].d.set(...lake.d).normalize(); where[2].h = lake.level; const live = [], up = () => STOPS.filter((s, i) => got[i]).length; let wait = 0, over = false, on = 0;
  const take = (i, who) => { if (got[i] || over) return; got[i] = 1; q.save(); const l = live[i]; if (l || !who) { const p = _a.copy(w.me.head), s = made('stop', STOPS[i].c); w.fx.burst(p, 50, SHINE[i], 5, 1.3); w.fx.notes(p, 12, SHINE[i]); w.sound.play('organ', { at: p, stop: i, note: i * 2 }); w.sound.play('gate', { at: p, step: up() * 2 }); w.view.shake(.2); if (!who) raise(w, s); else away(s); } l?.shut(); live[i] = null; w.hud.toast(who ? `${who} found the ${STOPS[i].name} stop` : STOPS[i].got); if (up() >= 3) { over = true; setTimeout(() => q.next(), who ? 600 : 2300); } };
  const nearest = () => { let b = 0, far = 1e9; where.forEach((s, i) => { const k = dist(s.d, w.walk.d); if (!got[i] && k < far) { far = k; b = i; } }); return b; };
  return {
    of: 3, get n() { return up(); }, get high() { return live[on]?.high ?? 2; }, at: () => (over ? null : live[on] ? live[on].at() : where[on]), part: (i, user) => { if (make[i]) take(i, w.name(user)); }, ask: () => (over ? null : live[on]?.ask?.() || null),
    say: () => (over ? 'All three' : live[on] && dist(where[on].d, w.walk.d) < 90 ? live[on].say() : ['Find the three stops: this one is at the reef', 'Find the three stops: this one is at the wreck', 'Find the three stops: this one is in the lake of the volcano'][on]),
    frame(dt) { if (!over && up() >= 3) { over = true; q.next(); return; } if ((wait -= dt) < 0) { wait = .5; on = nearest(); make.forEach((f, i) => { const k = dist(where[i].d, w.walk.d); if (!got[i] && !live[i] && k < 150) live[i] = f(w, q.keep, () => { take(i); q.tell(i); }); else if (live[i] && k > 200) { live[i].shut(); live[i] = null; } }); } for (const l of live) l?.frame(dt); }, shut() { over = true; live.forEach(l => l?.shut()); },
  };
}
// What was found, over the head for a moment, turning in its own light.
function raise(w, o) { const t0 = w.time, f = { key: 'raise' + t0, frame(dt) { const t = w.time - t0, m = w.walk; if (t > 2.4) { f.shut(); return; } stand(o, m.d, m.f, m.y + (w.me.person?.height || 1.5) + .3 + .25 * step3(0, .5, t), .25, t * 2.6, 0); o.scale.setScalar(1.7 * step3(0, .3, t) * (1 - step3(2, 2.4, t)) + .001); if (random() < dt * 24) w.fx.put('spark', o.position, _b.set(random() - .5, random() - .5, random() - .5).multiplyScalar(1.6), .05, .9, '#ffd98a', 1.4); }, shut() { away(o); w.features.delete(f.key); } }; w.e.scene.add(o); w.add(f); }

/* ---- The order of the waves ---- At the end of the jetty, just over the water, stands a small console. One wave in four beats rolls in and breaks on
   the posts; whoever pulls the stop of its colour just then has the right note. */
const NEED = 8, EVERY = 4, COMES = 9, JETTY = .95, order = n => [0, 2, 1, 0, 1, 2, 2, 0, 1, 2, 0, 1][((n % 12) + 12) % 12], HERE = 28.9;
const quay = (w, x, z, f) => { const c = spot(w, 'light'), d = near(c.d, c.f, x, z, new V3()), sea = w.water(d), t = tangent(new V3().copy(f || c.f), d); return { d, f: t, h: max(sea + JETTY, w.solids.floor(d, sea + 2)) }; };
// It stays there until the story has been told.
function desk(w) {
  let g = w.features.get('wave-desk'); if (g) return g; const s = quay(w, -.3, HERE), back = s.f.clone().negate(), o = made('console', STOPS.map(x => x.c)), knobs = STOPS.map(x => made('stop', x.c)), all = [o, ...knobs]; stand(o, s.d, back, s.h); all.forEach(x => w.e.scene.add(x)); knobs.forEach(x => x.scale.setScalar(1.3));
  const at = STOPS.map((x, i) => quay(w, -.3 + (i - 1) * 1.1, HERE - .95)), heads = STOPS.map((x, i) => quay(w, -.3 + (i - 1) * 1.1, HERE - .16)), wall = { d: s.d, f: s.f, h: s.h, shapes: [{ box: [0, 0, 1.6, .3, 0], y: [0, 1.7] }] }; w.solids.add(wall); let gone = 0;
  g = { key: 'wave-desk', d: s.d, at, down: [0, 0, 0], on: -1, frame(dt) { knobs.forEach((x, i) => { g.down[i] = max(0, g.down[i] - dt * 2.2); stand(x, heads[i].d, back, s.h + 1 - .13 * step3(0, 1, g.down[i]) + (i === g.on ? .03 + .03 * w.music.kick : 0)); }); if (!w.story.s.q.light && dist(s.d, w.walk.d) > 40 && (gone += dt) > 1) g.shut(); }, shut() { all.forEach(away); w.solids.remove(wall); w.features.delete('wave-desk'); } }; w.add(g); return g;
}
function pull(q, w) {
  const c = spot(w, 'light'), FOOT = 32, FAR = 84, k = desk(w), at = k.at, sea = w.water(k.d), waves = [0, 1, 2].map(() => { const s = swell(24); s.visible = false; w.e.scene.add(s); return s; }); let hit = {}, told = 0, over = false, was = w.music.beat, use = -9; const d = new V3(), f = new V3(), coda = q.story.folk.all.coda;
  const mine = () => { let b = -1, far = 1.25; at.forEach((s, i) => { const r = dist(s.d, w.walk.d); if (r < far && abs(w.walk.y - s.h) < 2) { far = r; b = i; } }); return b; };
  const play = i => {
    const b = w.music.beat; if (over || b - use < .4 && b >= use) return; use = b; k.down[i] = 1; w.act('pickup'); const p = real(at[i].d, at[i].h + 1.6, new V3()), n = round(b / EVERY), off = abs(b - n * EVERY); w.sound.play('organ', { at: p, stop: i, note: i * 2, beat: n }); w.fx.notes(p, 3, STOPS[i].c);
    if (off > 1.05 || hit[n]) return; if (order(n) !== i) { w.sound.play('miss', { at: p }); if (told++ % 3 === 0) w.hud.toast(`That wave was ${STOPS[order(n)].name}`); return; }
    hit = { [n]: 1 }; q.keep.n = (q.keep.n || 0) + 1; q.save(); coda.body?.do(q.keep.n % 4 ? 'conduct' : 'cheer'); const foot = near(c.d, c.f, 0, FOOT, _c), y = real(foot, sea + .5, new V3()); w.view.shake(.18); w.sound.play('hit', { at: p, step: q.keep.n, good: 1 - off * .6 }); w.sound.play('surf', { at: y, vol: .9 });
    for (let j = 0; j < 30; j++) { near(c.d, c.f, (random() - .5) * 17, FOOT, d); w.fx.put(j % 3 ? 'drop' : 'puff', real(d, sea + .4), _b.copy(d).multiplyScalar(5 + random() * 7).addScaledVector(c.f, random() - 1), j % 3 ? .08 + random() * .1 : .8 + random(), 1.5, j % 2 ? '#eefafc' : STOPS[i].c, j % 2 ? 0 : .7, 7); } w.fx.notes(y, 9, SHINE[i]);
    // Out there somebody hears it, nearer each time.
    near(c.d, c.f, sin(q.keep.n * 1.9) * 22, 165 - q.keep.n * 13, d); if (q.keep.n > 1) for (let j = 0; j < 26; j++) w.fx.put('puff', real(d, sea + .3), _b.copy(d).multiplyScalar(5 + random() * 7).addScaledVector(_c.set(random() - .5, random() - .5, random() - .5), 1.4), .8 + random() * .9, 2, '#eef8fa', .1, 3); if (q.keep.n === 3) w.hud.toast('Something breathed out there'); if (q.keep.n > 2) w.sound.play('whale', { at: real(d, sea), vol: .2 + q.keep.n * .06 }); if (q.keep.n >= NEED) { over = true; setTimeout(() => q.next(), 1500); }
  };
  return {
    of: NEED, get n() { return q.keep.n || 0; }, high: 2.6, at: () => at[order(floor(w.music.beat / EVERY) + 1)], say: () => (dist(k.d, w.walk.d) > 9 ? 'Down to the end of the jetty, to the console by the water' : 'As a wave breaks, pull the stop of its colour'), ask: () => { const i = over ? -1 : mine(); return i < 0 ? null : { key: 'stop' + i, say: `Pull the ${STOPS[i].name} stop`, rank: 8, pulse: abs(w.music.beat - round(w.music.beat / EVERY) * EVERY) < .6, at: { d: at[i].d, h: at[i].h + 1.3 }, do: () => play(i) }; },
    frame() {
      if (!over && (q.keep.n || 0) >= NEED) { over = true; q.next(); return; } const b = w.music.beat; if (abs(b - was) > 6) hit = {}; was = b; const first = floor(b / EVERY); k.on = mine(); for (const o of waves) o.visible = false;
      if (dist(k.d, w.walk.d) < 60 && !over) for (let n = first; n < first + 4; n++) { const left = n * EVERY - b, o = waves[((n % 3) + 3) % 3]; if (left > COMES || left < -.9 || hit[n]) continue; const near1 = clamp(1 - left / COMES), z = FOOT + (FAR - FOOT) * (1 - near1) + min(0, left) * -1.2; near(c.d, c.f, 0, z, d); f.copy(toward(d, c.d)); o.visible = true; o.at({ d, f, h: sea + waveAt(real(d, sea), w.time) * .4 }); o.tone(STOPS[order(n)].c); o.set(left < 0 ? 1 + left / .9 : .3 + .95 * min(1, near1 * 1.4), step3(.8, 1, near1)); o.scale.set(.75 + .4 * near1, .6 + .7 * near1 * near1, 1); }
    }, shut() { over = true; k.on = -1; coda.body?.do(null); waves.forEach(away); },
  };
}

/* ---- Basso ---- One guest for the end of the story: he lies off the jetty until it's told, then goes his way. */
const DEEP = -.62;
function basso(w, rise = false) {
  let g = w.features.get('basso'); if (g) return g; const whale = w.features.get('whale'), Beast = whale?.wild?.constructor; if (!Beast) return null; const c = spot(w, 'light'), b = new Beast(whale), home = near(c.d, c.f, 0, 47, new V3()), side = new V3().crossVectors(c.d, c.f), LEAP = 3.4; b.f.copy(side); tangent(b.f, home); b.d.copy(home); b.y = rise ? -14 : DEEP; b.blow = rise ? 99 : 3; whale.hidden = true; let t = rise ? 0 : 99, bye = 0, high = false;
  g = { key: 'basso', b, home, sing() { whale.sing(b, 'basso'); }, go() { bye ||= .01; },
    frame(dt) {
      t += dt; const sea = w.water(b.d) + waveAt(real(b.d, 0), w.time) * .5 + DEEP; if (!bye && (whale.mine || dist(home, w.walk.d) > 420 || !w.story.s.q.light)) bye = .01;
      if (bye) { bye += dt; near(b.d, toward(b.d, near(c.d, c.f, 0, 170, _c)), 0, dt * 5, b.d); b.f.lerp(toward(b.d, near(c.d, c.f, 0, 160, _c)), damp(.8, dt)); tangent(b.f, b.d); b.sp = 5; b.pitch = lerp(b.pitch, bye > 6 ? -.55 : 0, damp(1, dt)); b.y = bye > 6 ? b.y - dt * 2.4 : lerp(b.y, sea, damp(2, dt)); if (bye > 13) { g.shut(); return; } }
      else if (t < 1.6) { b.y = -14 + t * 3; b.sp = 9; } else if (t < 1.6 + LEAP) {        // out of the water, all of him, and down again beside the rock
        const u = (t - 1.6) / LEAP, a = u * 2 - 1; near(home, side, 0, a * 17, b.d); b.f.copy(side); tangent(b.f, b.d); b.y = -8 + 15.5 * (1 - a * a); b.pitch = -a * .95; b.roll = sin(u * PI) * .5; b.sp = 11; if (!high && b.y > DEEP) { high = true; b.burst(1.4); w.view.shake(.7); g.sing(); } if (u > .8 && high === true) { high = 2; b.burst(2); w.view.shake(1); }
      } else { near(home, side, 0, sin(w.time * .13) * 5, _c); const k = dist(b.d, _c); if (k > .4) { b.d.lerp(_c, damp(.7, dt)).normalize(); } tangent(b.f, b.d); b.sp = min(3, .3 + k * .3); b.y = lerp(b.y, sea + sin(w.time * .8) * .06, damp(1.3, dt)); b.pitch = lerp(b.pitch, 0, damp(1.2, dt)); b.roll = lerp(b.roll, .1, damp(1, dt)); if (t < 90 && b.blow > 20) b.blow = 1.2; } b.draw(dt);
    }, shut() { b.end(); whale.hidden = false; w.features.delete('basso'); } }; w.add(g); return g;
}
// The sea goes quiet, then he comes: the camera looks past the lighthouse keeper's shoulder.
function rise(q, w) {
  const EIGHT = 9.2, o = { key: 'rise', ask: () => null, tell: () => true, leave() {} }; let on = false, t = 0; return { say: '', at: () => null, noBeacon: true, frame(dt) { if (on) { t += dt; if (t > EIGHT && on !== 2) { on = 2; w.still = false; w.hud?.film?.(false); w.view.give(); w.free(o); setTimeout(() => q.next(), 500); } return; } if (w.busy || w.still) return; on = true; const b = basso(w, true); if (!b) { q.next(); return; } const c = spot(w, 'light'), eye = near(c.d, c.f, -8, 21, new V3()), side = new V3().crossVectors(c.d, c.f), at = new V3(), to = new V3(), ys = max(w.solids.floor(eye, c.h + 6), 3) + 3.2;
    w.act(null); if (w.seat) w.stand(); w.take(o); w.still = true; w.hud?.film?.(true); w.sound.play('deep', { at: real(b.home, 0) }); w.view.lend(cam => { const s = step3(0, EIGHT, t); real(eye, ys + s * 1.4, at).addScaledVector(side, s * 4); toDrawn(at, cam.position); real(b.home, 2 + max(0, b.b.y) * .62, to).addScaledVector(side, clamp((dist(b.b.d, b.home)) / 17) * 5 * (b.b.d.dot(side) > b.home.dot(side) ? 1 : -1)); toDrawn(to, to); _m.lookAt(cam.position, to, c.d); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = 58; }, 1.1);
    for (const r of [4, 7, 11]) w.fx.put('ring', real(b.home, w.water(b.home) + .1), ZERO, r, 2.4, '#dff6fa', .4); } };
}

// On the jetty, with the sea behind him.
const BESIDE = w => quay(w, 1, 27.3, toward(spot(w, 'light').d, near(spot(w, 'light').d, spot(w, 'light').f, 0, -9)));
/* ---- What he says ---- Every sentence with a story in it stops one word short. Until the last. */
export default {
  title: 'The last word', kind: 'main', n: 8, who: 'coda', needs: ['intro'], wakes: 'light', gift: 'captain', end: 'The Organ Light is awake', letter: 'light', notes: 20,
  text: 'Out on its rock stands a lighthouse that used to sing ships home. Its keeper tells very good stories. Nearly.',
  steps: [
    { kind: 'talk', who: 'coda', starts: 4, back: 'As I was just about to', say: 'Go out to the Organ Light and hear a story', lines: ['Ahoy. You find me in the middle of a very long', { wait: .7 }, { act: 'think' }, "I'm Captain Coda. I keep the Organ Light. The sea is its bellows, and it sang every ship safely", { ask: ['Home?', 'You left off a word.'], then: [['If you say so.', 'I find people like to finish things them'], ['Did I? I do that. A story that never ends can never go', { wait: .6 }, 'Hm.']] }, "It doesn't sing now. Three of its stops are gone. One night, one storm, one very large", { act: 'spyglass' }, 'The first lies on the reef. Somebody has moved in. The second is in the sand by the old wreck.', 'And the third went straight up, and came down in the lake on top of the', { wait: .5 }, 'It smokes. You will know it.', 'Ride your record out over the water. Go fast and the sea will carry you. Go slowly and it'] },
    { kind: 'own', make: dive },
    { kind: 'talk', who: 'coda', starts: 5, back: 'So there we were, he and', say: 'Bring the three stops to Captain Coda', lines: [{ act: 'gasp' }, 'All three. I had already told people they were', { wait: .6 }, 'But a stop is only a voice. The breath was his. Basso. He slept under this rock, and the light breathed with him.', { mood: 'sad' }, 'One evening he looked out at the wide water. A long time. Whales have a way of looking.', "So I said: you may go, old friend. Go and see it all. Unless you'd rather", { wait: 1.4 }, 'And he went.', { ask: ["Unless he'd rather what?", 'Would he come back?'], then: [["That's the word. I had it ready. It has been in my mouth for thirty"], ['He might, if he heard his tune. He was always very']] }, { mood: null }, 'There is a small console at the end of the jetty. We used to play it with the waves.', 'Each wave has its colour. Pull the stop that matches, just as it breaks.'], after: (w, s) => s.folk.go('coda', BESIDE(w), { pace: 3 }) },
    { kind: 'own', before: w => { const p = w.story.folk.all.coda; if (!p.run) w.story.folk.put('coda', BESIDE); }, make: pull },
    { kind: 'own', before: desk, make: rise },
    { kind: 'talk', who: 'coda', put: BESIDE, starts: 7, before: w => { basso(w); desk(w); }, back: 'Give me a moment. Where was I.', say: 'Captain Coda has something to say to somebody', lines: [{ act: 'gasp' }, 'Basso.', { wait: .8 }, { mood: 'sad' }, 'You got big. You were always big.', "I've told a thousand stories since you left, and stopped every one of them a word", { wait: 1 }, 'No. Not this one.', 'I said you may go. I said, unless you would rather', { wait: 1.6 }, { mood: 'happy' }, 'stay.', { run: w => { const b = w.features.get('basso'); if (!b) return; b.sing(); w.fx.notes(b.b.p, 26, SHINE.flat()); w.view.shake(.25); } }, { wait: 1.4 }] },
    { kind: 'wake', key: 'light', high: 42, wide: 74, rest: 100 },
    { kind: 'talk', who: 'coda', put: BESIDE, starts: 8, before: w => { basso(w); desk(w); }, say: 'Hear how the story ends', lines: [{ act: 'laugh' }, 'Hear that? That is him, breathing. The whole light is singing with it.', 'He says he would have stayed. He says nobody asked.', { wait: .7 }, { mood: 'happy' }, "So he'll go where he likes, and come when he is called. That's better than staying. That's visiting.", "Here. A captain needs a cap. It's a little big. So is the sea.", { act: 'think' }, 'The end.', { wait: .6 }, 'Oh, I like that. The end!'] },
    { kind: 'gift', what: 'captain' },
    { kind: 'event', on: 'whale', if: x => x?.on, before: w => w.features.get('basso')?.go(), at: ['beach', 'whale'], say: 'Go to any beach, whistle for Basso, and climb on', after: (w, s) => s.folk.put('coda', null) },
  ],
};
