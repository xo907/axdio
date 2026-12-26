/* Axdio — The planet: what a step of a story can ask of someone. Each kind is a function (def, q, w) that sets itself up and
   gives { at() -> where it is ({ d, f, h }) or null, ask() -> what can be done here now, frame(dt), shut(), say: text for the
   screen, n, of: how far one is }. When it's done it calls q.next(). def comes from story/quests; places in it are
   ['town', 'mark'], ['town', x, z], { d, f, h } or a function of w. q.keep holds numbers that are saved. Any step may have
   before(w, q), when it's set up (after a reload too), and after(w, story), when it's done. */
import { R, V3, near, dist, toward, clamp, place } from '/web/app/planet/core/math.js';
import * as T from '/web/app/planet/lib/three.js';
import { gate, away } from '/web/app/planet/story/signs.js';
import { made } from '/web/app/planet/story/props.js';
const _p = new V3(), _q = new V3(), real = (s, up = 0) => _p.copy(s.d).multiplyScalar(R + s.h + up);
/* Where something is: marks of a place once it's there, before that the place itself. */
export function find(w, a) {
  if (!a) return null; if (typeof a === 'function') return find(w, a(w)); if (!Array.isArray(a)) return a; const [k, m, z] = a, live = w.places.all[k], map = w.map.places[k]; if (!map) return null;
  if (typeof m === 'number') { const pd = new V3(...map.d), pf = new V3(...map.f), d = near(pd, pf, m, z, new V3()); return { d, f: toward(d, pd), h: w.solids.floor(d, map.h + 30) }; }
  if (live?.state === 2) { const s = live.marks[m] || live.marks.keeper; if (s) return s; } const d = new V3(...map.d), f = new V3(...map.f); return { d, f, h: w.solids.floor(d, map.h + (m ? 30 : 60)), rough: !!m && !!live && live.state !== 2 };
}
const by = (w, s, r, tall = 2.6) => s && !s.rough && dist(s.d, w.walk.d) < r && Math.abs(w.walk.y - s.h) < tall;
// An act on the beat: how far off the beat now is, 0 (on it) to .5.
const off = w => { const f = w.music.beat - Math.floor(w.music.beat); return Math.min(f, 1 - f); };
const spin = (o, s, up, w) => { o.position.copy(real(s, up + Math.sin(w.time * 1.6) * .06)); place(_m, s.d, s.f || w.walk.f, 0); o.quaternion.setFromRotationMatrix(_m).multiply(_t.setFromAxisAngle(_y, w.time * .9)); };
const _m = new T.Matrix4(), _t = new T.Quaternion(), _y = new V3(0, 1, 0);
export const STEPS = {
  /* Go and talk with somebody. starts: they begin by themselves with somebody who came up to them (so many metres) and stopped, never with one
     who only stands there or walks past. calls: what they say from afar meanwhile, in a bubble. Who walks off in the middle goes on from
     there another time: back: what they say first then, later: what the screen says meanwhile. */
  talk(def, q, w) {
    const p = q.story.folk.all[def.who], talk = q.story.talk, from = w.walk.d.clone(); if (def.put) q.story.folk.put(def.who, def.put); let busy = false, came = false, stood = 0, called = 0, wait = 1.8;
    const near = () => p.body ? dist(p.body.d, w.walk.d) : 1e9, level = m => Math.abs(p.body.y - w.walk.y) < m, go = async () => {
      if (busy) return; busy = true; const all = typeof def.lines === 'function' ? def.lines(w, q) : def.lines, left = Math.min(q.keep.l || 0, all.length - 1), at = all[left].ask ? Math.max(0, all.findLastIndex((l, i) => i < left && typeof l === 'string')) : left, first = at ? [def.back || p.back || 'Where was I.'].flat() : [], heard = await talk.with(p, at ? [...first, ...all.slice(at)] : all); busy = came = false; stood = 0; from.copy(w.walk.d); if (heard) { q.next(); return; } q.keep.l = Math.max(at, at + talk.at - first.length); q.save(); wait = 30;
    };
    return { say: () => q.keep.l && def.later ? def.later : typeof def.say === 'function' ? def.say(w) : def.say || `Talk to ${p.name}`, at: () => p.body ? { d: p.body.d, f: p.body.f, h: p.body.y } : q.story.folk.where(p), high: 1.9, ask: () => p.body && !busy && !p.run && near() < 2.6 && level(2) ? { key: 'talk' + p.key, say: `Talk to ${p.name}`, do: go, at: { d: p.body.d, h: p.body.y + 1.5 }, rank: 7, news: !q.keep.l } : null,
      frame(dt) {
        if (busy || !p.body || w.busy || w.still || p.run) { stood = 0; return; } const k = near(), m = w.walk; if (!came && (k > (def.starts || 0) + 3 || k < 6 && dist(from, m.d) > 1.2 && !q.keep.l)) came = true;
        if (def.starts && came && k < def.starts && m.mode === 'walk' && m.speed < .5 && level(1.5) && toward(m.d, p.body.d).dot(m.f) > .3) { if ((stood += dt) > .5) go(); } else stood = 0; if (def.calls && k < 18 && k > 2.4 && (wait -= dt) < 0 && called < def.calls.length) { wait = 26; talk.call(p.body, def.calls[called++]); }
      } };
  },
  // Get somewhere.
  reach(def, q, w) { return { say: def.say, at: () => find(w, def.at), frame() { if (by(w, find(w, def.at), def.r || 3, def.tall)) q.next(); } }; },
  // Dance there for so many beats.
  dance(def, q, w) { let last = -1; return { say: def.say, of: def.beats, get n() { return q.keep.n || 0; }, at: () => find(w, def.at), ask: () => by(w, find(w, def.at), def.r || 4) && w.me.act == null ? { key: 'dance', say: 'Dance', do: () => w.act(w.dances[Math.random() * 3 | 0]), rank: 6 } : null, frame() { const on = w.me.act && (w.acts?.[w.me.act]?.kind === 'dance' || /^dance/.test(w.me.act)) && by(w, find(w, def.at), def.r || 4), b = Math.floor(w.music.beat); if (on && last !== b && last >= 0) { q.keep.n = (q.keep.n || 0) + 1; w.fx.notes(_p.copy(w.me.head), 1); w.sound.play('count', { at: w.me.p, step: q.keep.n }); def.beat?.(w, q.keep.n); if (q.keep.n >= def.beats) { q.next(); return; } } last = b; } }; },
  // Stand still there for so many beats.
  still(def, q, w) { let from = null; return { say: def.say, of: def.beats, get n() { return from == null ? 0 : Math.min(def.beats, Math.floor(w.music.beat - from)); }, at: () => find(w, def.at), frame(dt) { const here = by(w, find(w, def.at), def.r || 2, def.tall) && w.walk.speed < .15 && w.walk.mode === 'walk' && !w.me.act; if (!here) { from = null; return; } from ??= w.music.beat; def.while?.(w, w.music.beat - from, dt, q); if (w.music.beat - from >= def.beats) q.next(); } }; },
  // Through rings, one after the other. on: 'road' key with from, to (0-1) and how many; or pts: a list of places. up: how high over the ground.
  gates(def, q, w) {
    const list = (typeof def.pts === 'function' ? def.pts(w) : def.pts) || along(w, def), rings = []; const show = () => { for (let i = 0; i < list.length; i++) { const on = i >= (q.keep.n || 0) && i < (q.keep.n || 0) + 3; if (on && !rings[i]) { rings[i] = gate(def.colour || '#ffd98a', def.wide || 1.9); rings[i].at(list[i], def.up ?? 1.25); w.e.scene.add(rings[i]); } else if (!on && rings[i]) { away(rings[i]); rings[i] = null; } if (rings[i]) rings[i].material.uniforms.on.value = i === (q.keep.n || 0) ? 1.25 : .35; } }; show(); let was = w.time;
    return { say: def.say, of: list.length, get n() { return q.keep.n || 0; }, at: () => list[q.keep.n || 0], high: 3, noBeacon: true, frame() { const s = list[q.keep.n || 0]; if (!s) return; const k = dist(s.d, w.walk.d), up = Math.abs(w.walk.y + .7 - s.h - (def.up ?? 1.25)); if (k < (def.wide || 1.9) * 1.15 && up < (def.wide || 1.9) * 1.6 && (!def.how || w.walk.mode === def.how || w.walk.mode === 'air')) { q.keep.n = (q.keep.n || 0) + 1; const p = real(s, 1.2); w.fx.burst(p, 26, [def.colour || '#ffd98a', '#fff5e1', '#ff8fa3'], 5, .8); w.fx.notes(p, 4); w.sound.play('gate', { at: p, step: q.keep.n }); if (def.boost) w.walk.v.multiplyScalar(1.12); q.save(); show(); if (q.keep.n >= list.length) { if (def.within && w.time - was > def.within) { q.keep.n = 0; show(); w.hud.toast(def.slow || 'So close. Once more?'); was = w.time; } else q.next(); } else if (q.keep.n === 1) was = w.time; } }, shut() { rings.forEach(away); } };
  },
  // Pick something up. what: a prop (story/props.js); under water too.
  take(def, q, w) {
    const o = made(def.what); w.e.scene.add(o); const spot = () => { const s = find(w, def.at); return s && def.up ? { ...s, h: s.h + def.up } : s; }; return { say: def.say, at: spot, high: 1.6, ask: () => { const s = spot(); return by(w, s, def.r || 1.8, 3) ? { key: 'take', say: def.ask || 'Take it', rank: 7, do: () => { w.act('pickup'); w.sound.play('take', { at: real(s) }); w.fx.burst(real(s, .3), 10, ['#ffd98a', '#fff5e1'], 1.6, .7); q.next(); } } : null; }, frame() { const s = spot(); o.visible = !!s; if (s) spin(o, s, def.float ?? .12, w); }, shut() { away(o); } };
  },
  // Carry something somewhere (without running, riding or flying when it's gentle).
  bring(def, q, w) {
    const m = w.walk, had = { ...m.gear }; w.me.hold = `${def.gentle ? 'carry' : 'hold'}:${def.what}`; if (def.gentle) { w.gentle = true; w.riding = false; m.gear.disc = false; m.gear.glider = !!def.glide && had.glider; } return { say: def.say, at: () => find(w, def.at), ask: () => by(w, find(w, def.at), def.r || 1.8, 2.2) ? { key: 'put', say: def.ask || 'Put it down', rank: 8, do: () => { w.act('putdown'); w.sound.play('put', { at: w.me.p }); def.put?.(w, find(w, def.at)); q.next(); } } : null, frame(dt) { def.while?.(w, dt, q); }, shut() { w.me.hold = null; w.gentle = false; q.story.apply(); } };
  },
  // Until something happens: a name of w.on(), and if: a test of what comes with it.
  event(def, q, w) { const off = w.on(def.on, x => { if (!def.if || def.if(x, w)) setTimeout(() => q.next(), def.wait ?? 600); }); return { say: def.say, at: () => (def.at ? find(w, def.at) : null), shut: off }; },
  // Cheer (or anything else) with somebody, on the beat.
  cheer(def, q, w) {
    const p = q.story.folk.all[def.who]; let used = -9; return { say: def.say, of: def.beats, get n() { return q.keep.n || 0; }, at: () => find(w, def.at) || (p?.body ? { d: p.body.d, h: p.body.y } : null), ask: () => { const s = find(w, def.at) || (p?.body && { d: p.body.d, h: p.body.y }); return by(w, s, def.r || 5) ? { key: 'cheer', say: def.ask || 'Cheer on the beat', rank: 8, pulse: true, do: () => { const b = Math.round(w.music.beat), k = off(w); if (b === used) return; used = b; w.act(def.act || 'cheer'); if (k < .24) { q.keep.n = (q.keep.n || 0) + 1; if (p?.body) p.body.do(def.act || 'cheer'); w.fx.notes(w.me.head, 3); w.sound.play('hit', { at: w.me.p, step: q.keep.n, good: 1 - k * 4 }); def.beat?.(w, q.keep.n, s); if (q.keep.n >= def.beats) q.next(); } else { w.sound.play('miss', { at: w.me.p }); w.hud.toast(w.music.on ? 'On the beat' : 'Wait for the pulse'); } } } : null; } };
  },
  // Keep a list: any order. each: { at, say, ask, do(w) }.
  each(def, q, w) {
    q.keep.got ||= {}; const list = def.list, left = () => list.filter((x, i) => !q.keep.got[i]), close = () => { let best = null, far = 1e9; for (const x of left()) { const s = find(w, x.at), k = s ? dist(s.d, w.walk.d) : 1e8; if (k < far) { far = k; best = x; } } return best; }; const props = list.map(x => { if (!x.what) return null; const o = made(x.what); w.e.scene.add(o); return o; });
    const got = x => { const i = list.indexOf(x); if (q.keep.got[i]) return; q.keep.got[i] = 1; const s = find(w, x.at); if (s) { w.fx.burst(real(s, .8), 22, ['#ffd98a', '#fff5e1', '#8fe3d0'], 3, .9); w.fx.notes(real(s, 1), 5); } w.sound.play('gate', { at: s ? real(s) : w.me.p, step: list.length - left().length }); if (props[i]) { away(props[i]); props[i] = null; } x.done?.(w, s); q.save(); if (!left().length) q.next(); else def.found?.(w, list.length - left().length); };
    return { say: def.say, of: list.length, get n() { return list.length - left().length; }, at: () => { const x = close(); return x && find(w, x.at); }, all: () => left().map(x => find(w, x.at)).filter(Boolean), ask: () => { const x = close(), s = x && find(w, x.at); if (!s || !by(w, s, x.r || 2, x.tall || 3) || x.beats || x.still) return null; return { key: 'each', say: x.ask || def.ask || 'Take it', rank: 7, do: () => { w.act(x.act || 'pickup'); got(x); } }; }, frame(dt) { list.forEach((x, i) => { if (props[i]) { const s = find(w, x.at); props[i].visible = !!s; if (s) spin(props[i], s, x.float ?? .12, w); } }); const x = close(), s = x && find(w, x.at); if (!s) return; if (x.still) { if (by(w, s, x.r || 1.6) && w.walk.speed < .15 && !w.me.act) { x.from ??= w.music.beat; if (w.music.beat - x.from >= x.still) got(x); } else x.from = null; } if (x.beats) { if (by(w, s, x.r || 1.2)) { const b = Math.floor(w.music.beat); if (x.last !== b) { x.last = b; } if (w.walk.air > 0 && !x.up) x.up = true; if (x.up && w.walk.mode === 'walk') { x.up = false; const k = off(w); if (k < .26) { x.n = (x.n || 0) + 1; w.fx.burst(real(s, .1), 12, ['#ffd98a'], 3, .5, 'ring'); w.sound.play('hit', { at: real(s), step: x.n, good: 1 }); if (x.n >= x.beats) got(x); } else { x.n = Math.max(0, (x.n || 0) - 1); w.sound.play('miss', { at: real(s) }); } } } } }, shut() { props.forEach(o => o && away(o)); } };
  },
  // Follow a light along a path without losing it.
  follow(def, q, w) {
    const path = typeof def.path === 'function' ? def.path(w) : def.path.map(a => find(w, a)); let i = q.keep.i || 0, k = 0, wait = 0; const now = { d: path[i].d.clone(), f: path[i].f, h: path[i].h }; return { say: def.say, of: path.length - 1, get n() { return i; }, at: () => now, noBeacon: true, high: 1.4, frame(dt) { const far = dist(now.d, w.walk.d), next = path[Math.min(i + 1, path.length - 1)]; if (far < 5) { const long = Math.max(.1, dist(path[i].d, next.d)); k += dt * (def.pace || 3.4) * clamp(1.6 - far / 5, .25, 1.4) / long; } else if (far > 22) { wait += dt; if (wait > 5) { wait = 0; k = 0; w.hud.toast('It waits for you'); } } now.d.copy(path[i].d).lerp(next.d, clamp(k)).normalize(); now.h = path[i].h + (next.h - path[i].h) * clamp(k); if (w.rand() < dt * 26) { const p = real(now, 1 + Math.sin(w.time * 2.3) * .3); w.fx.put('glow', p, _q.set(0, 0, 0), .5, .6, def.colour || '#bdf5d8', 1.3); if (w.rand() < .3) w.fx.put('dot', p, _q.copy(now.d).multiplyScalar(-.4), .03, 1.4, def.colour || '#bdf5d8', 1.5); } if (k >= 1) { k = 0; i++; q.keep.i = i; q.save(); w.sound.play('gate', { at: real(now), step: i }); if (i >= path.length - 1) q.next(); } } };
  },
  // Repeat a tune by touching things in order (jumping on caps, striking chimes). spots: places, tunes: lists of numbers.
  tune(def, q, w) {
    const at = def.spots.map(a => () => find(w, a)); let show = 0, t = 0, i = 0, wait = 1.2, was = -1; const round = () => q.keep.r || 0, song = () => def.tunes[round()]; const hint = n => { const s = at[n](); if (!s) return; w.fx.put('ring', real(s, .35), _q.set(0, 0, 0), .9, .55, def.colours?.[n] || '#ffd98a', 1.4); w.fx.notes(real(s, .5), 2, def.colours?.[n]); w.sound.play('tune', { at: real(s), note: n }); def.play?.(w, n); };
    return { say: def.say, of: def.tunes.length, get n() { return round(); }, at: () => find(w, def.at || def.spots[0]), frame(dt) { if (!by(w, find(w, def.at || def.spots[0]), def.r || 9, 6)) { show = 0; i = 0; wait = 1; return; } if (wait > 0) { wait -= dt; return; } if (show < song().length) { if ((t -= dt) <= 0) { hint(song()[show++]); t = Math.max(.35, w.music.len); if (show >= song().length) { i = 0; was = -1; } } return; }
      let on = -1; at.forEach((f, n) => { const s = f(); if (s && dist(s.d, w.walk.d) < (def.near || .9) && Math.abs(w.walk.y - s.h) < 1.6) on = n; }); if (on < 0 || on === was) { if (on < 0 && w.walk.mode === 'walk') was = -1; return; } if (def.air && w.walk.air < .02 && w.walk.mode === 'walk') return; was = on; hint(on); if (on === song()[i]) { if (++i >= song().length) { q.keep.r = round() + 1; w.fx.burst(real(at[on](), 1), 30, ['#ffd98a', '#8fe3d0', '#ff8fa3'], 4, 1); w.sound.play('gate', { at: w.me.p, step: q.keep.r + 2 }); q.save(); if (q.keep.r >= def.tunes.length) q.next(); show = 0; wait = 1.6; } } else { w.sound.play('miss', { at: w.me.p }); show = 0; wait = 1.3; } } };
  },
  // Land there from high up, fast.
  land(def, q, w) { const off = w.on('land', ({ x }) => { if (x > (def.hard || .55) && by(w, find(w, def.at), def.r || 8, 4)) { w.view.shake(1); q.next(); } }); return { say: def.say, at: () => find(w, def.at), shut: off }; },
  // Anything else: def.make(q, w) gives the same kind of thing.
  own(def, q, w) { const o = def.make(q, w); o.say ??= def.say; return o; },       // the same object: n may be a getter
  // The instrument wakes.
  wake(def, q, w) { let on = false; return { say: '', at: () => null, frame() { if (on || w.busy || w.still) return; on = true; q.story.wake(def.key, def).then(() => q.next()); } }; },
  gift(def, q, w) { let on = false; return { say: '', at: () => null, frame() { if (on || w.still) return; on = true; q.story.give(def.what, def).then(() => q.next()); } }; },
};
// Places along a road: from, to (0 to 1 of its length), n of them.
export function along(w, { road, from = 0, to = 1, many = 6 }) { const r = w.map.roads.find(x => x.key === road); if (!r) return []; const out = []; for (let i = 0; i < many; i++) { const t = (from + (to - from) * (many > 1 ? i / (many - 1) : 0)) * (r.pts.length - 1), a = Math.min(r.pts.length - 2, t | 0), k = t - a, d = new V3(...r.pts[a]).lerp(new V3(...r.pts[a + 1]), k).normalize(), f = toward(d, new V3(...r.pts[a + 1]).normalize()); if (to < from) f.negate(); out.push({ d, f, h: w.e.terrain.height(d) }); } return out; }
