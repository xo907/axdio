/* Axdio — The planet: the game itself: the loop, me, what one can do where one stands, and who has the controls. Everything
   else hangs into it:
     w.add(feature)        { key, open(w), shut(), frame(dt, w), ask(w) -> null | { say, do(), at, rank }, heard(kind, data, user, w),
                             clear(places) -> [{ d, f, clear }] where no plants may grow, seat(id) (see play/crowd.js) }
     w.does.name = fn      what a key, a button or a tap does ('use', 'map', 'throw' ... see play/input.js)
     w.uses.id = fn(spot)  what a spot of a place does ('chess', 'wardrobe' ...); otherwise the place's own code is asked
     w.take(owner)         somebody else has the controls until w.free(owner): owner.tell(name, x) -> true if it was for them,
                           owner.move(dt) moves me (walk is 'held'), owner.ask(w), owner.leave() when somebody wants out
     w.on(name, fn)        things that happen here: 'region', 'place', 'seat', 'act', 'land', 'splash', 'find' ...; w.say(name, data) tells them
   Places' own code (places/<key>.js) is given w too. All places are { d, f, h }: a direction, where the front looks, metres over the sea. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, clamp, damp, lerp, tangent, toward, dist, near, toFace, heading, hourAt, sunHeight, hashText, rng } from '/web/app/planet/core/math.js';
import { toDrawn, toReal } from '/web/app/planet/core/warp.js';
import { Engine } from '/web/app/planet/core/engine.js';
import { Solids } from '/web/app/planet/core/solids.js';
import { Places } from '/web/app/planet/core/places.js';
import { Walk } from '/web/app/planet/play/walk.js';
import { View } from '/web/app/planet/play/view.js';
import { Input } from '/web/app/planet/play/input.js';
import { Music } from '/web/app/planet/play/music.js';
import { Fx } from '/web/app/planet/play/fx.js';
import { Sound } from '/web/app/planet/play/sound.js';
import { Crowd, MODES } from '/web/app/planet/play/crowd.js';
import { Hush } from '/web/app/planet/core/hush.js';
import { Flora } from '/web/app/planet/nature/flora.js';
import { SURF } from '/web/app/planet/core/groundlook.js';
import { REGIONS } from '/web/app/planet/play/regions.js';
const { min, max, abs, sin, cos, floor, PI } = Math, _a = new V3(), _b = new V3(), _c = new V3(), _p = new V3(), _w8 = new Float32Array(8), _m4 = new Float32Array(4), CELL = 128;
export class World {
  constructor(canvas, o) {
    this.o = o; this.ax = o.ax || {}; this.user = o.user; this.clock = o.clock; this.save = o.save || null; this.net = null; this.hud = null; this.canvas = canvas; this.time = this.clock(); this.frames = 0; this.features = new Map(); this.does = {}; this.uses = {}; this.ears = {}; this.busy = null; this.seat = null; this.riding = false; this.goal = null; this.offer = null; this.region = null; this.weights = new Float32Array(8); this.weather = {}; this.awakened = new Set(); this.cold = 0; this.alive = true; this.rand = rng(hashText(o.user) ^ Date.now());
    const e = this.e = new Engine(canvas, o.level, o.more); this.level = o.level; e.weather = this.weather; this.solids = new Solids(e.terrain); this.places = new Places(e, this.solids); this.walk = new Walk(e.terrain, this.solids); this.view = new View(e, this.solids); this.input = new Input(canvas, (n, x) => this.tell(n, x)); this.input.asleep = () => !!this.hud?.modal || !!this.still; this.music = new Music(this.ax); this.fx = new Fx(e); this.sound = new Sound(this); this.crowd = new Crowd(this); this.wantScale = 1; this.pace = { n: 0, t: 0, bad: 0, good: 0, top: 1 };
    Object.assign(this.does, { use: () => this.use(), ride: () => this.ride(), sit: () => this.sit(), wave: () => this.act('wave'), cheer: () => this.act('cheer'), tap: x => this.tap(x), back: () => this.back(), far: () => { this.view.want = this.view.want < 1.15 ? 5.4 : this.view.want < 4 ? 1 : 3; } }); for (let i = 1; i < 10; i++) this.does['dance' + i] = () => this.act(this.dances[i - 1]);
    this.dances = ['dance1', 'dance2', 'dance3', 'dance4', 'dance5', 'dance6', 'disco', 'robot', 'twist'];
  }
  /* ---- Coming here ---- */
  // spot: { d, f, h } to start at; step(k, text): how far it is with loading.
  async open(spot, look, step = () => {}) {
    const e = this.e; this.map = await e.assets.json('world/places.json'); this.waters(this.map); e.waters(this.map); ['town', 'harbour', 'mill'].forEach((k, i) => { const p = this.map.places[k]; SURF.axPaved.value[i].set(...p.d, cos((p.r + 4) / R)); }); const t = this.map.places.town, own = hashText(this.user || '') % 628 / 100, d = spot ? new V3(...spot.d).normalize() : near(new V3(...t.d), new V3(...t.f), 4.2 + cos(own) * 1.7, 19.2 + sin(own) * 1.7, new V3()), f = spot?.f ? new V3(...spot.f) : toward(d, new V3(...t.d)); this.walk.d.copy(d); e.c = this.walk.d; step(.05); e.size(); const warm = e.warm();       // while things are fetched
    await Promise.all([e.load(d, k => step(.05 + k * .5), [...this.features.values()].flatMap(x => x.clear?.(this.map.places) || [])), this.places.open((key, p) => this.livecode(key, p))]); if (!this.alive) return; this.hush = new Hush(e.terrain); e.each.add(this.hush); this.hushed(); step(.6); if (!this.o.bare) try { this.flora = await new Flora(e, this.solids).open(); } catch (err) { console.error('planet: plants', err); this.flora = null; } e.size(); const me = this.crowd.add(this.user, look, true); this.me = me; me.d = this.walk.d; me.f = this.walk.f; me.v = this.walk.v; await this.around(d, 6000); step(.8); await Promise.race([me.person.ready, new Promise(r => setTimeout(r, 9000))]); this.walk.put(d, f, spot ? this.solids.floor(d, (spot.h ?? 1e4) + .6) : undefined); this.view.behind(this.walk.d, this.walk.f); step(.9);
    for (const x of this.features.values()) await this.start(x); await warm; await e.warm(); if (!this.alive) return; this.input.first = (ev, down) => { const b = this.busy, k = b?.keyed || (typeof b?.key === 'function' ? b.key : null); return k ? k.call(b, ev, down) || false : false; }; step(1);
  }
  // How pale the lands are: the story says which instruments are awake.
  hushed() { this.hush.set(REGIONS.map(r => this.awakened.has(r.great) ? -.18 : r.key === 'meadow' ? .28 : 1)); }
  // An instrument wakes: colour runs out from it.
  wakes(key) { if (this.awakened.has(key)) return Promise.resolve(); this.awakened.add(key); const r = REGIONS.find(x => x.great === key), p = this.map.places[key]; this.say('awake', { key, region: r }); return r ? this.hush.wake(r.i, new V3(...p.d).normalize(), r.accent) : Promise.resolve(); }
  // Until the places near d are there (or it takes too long).
  async around(d, long = 4000) { const t0 = performance.now(), want = Object.values(this.places.all).filter(p => dist(p.d, d) < p.far + 60); while (performance.now() - t0 < long && want.some(p => p.state !== 2)) { this.places.wait = 0; this.places.frame(.5, this.e); await new Promise(r => setTimeout(r, 30)); } }
  async livecode(key, p) { try { const m = await import(this.o.url ? this.o.url(`/web/app/planet/places/${key}.js`) : `/web/app/planet/places/${key}.js`); return m.default(this, p) || {}; } catch (err) { console.error('planet:', key, err); return {}; } }
  add(x) { this.features.set(x.key, x); return x; }
  async start(x) { try { await x.open?.(this); x.open_ = true; } catch (err) { console.error('planet:', x.key, err); this.features.delete(x.key); } }
  // Rivers are many small round waters; lakes and the sea are found by themselves.
  waters(m) {
    const cells = this.wet = new Map(), put = (d, r, level) => { const x = { d, c: cos(r / R), level }, seen = new Set(), n = Math.ceil(r / 7) + 1; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { _a.copy(d); const s = abs(d.y) < .9 ? _b.set(0, 1, 0) : _b.set(1, 0, 0), u = tangent(_c.copy(s), d); _p.crossVectors(d, u); _a.addScaledVector(u, i * 7 / R).addScaledVector(_p, j * 7 / R).normalize(); const [q, a, b] = toFace(_a, _f3), k = (q * CELL + floor(min(.9999, b * .5 + .5) * CELL)) * CELL + floor(min(.9999, a * .5 + .5) * CELL); if (!seen.has(k)) { seen.add(k); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(x); } } };
    for (const l of m.lakes) put(new V3(...l.d).normalize(), l.r, l.level); for (const r of m.rivers) for (const p of r.pts) put(new V3(p[0], p[1], p[2]).normalize(), r.w * .62, p[3]); this.walk.water = d => this.water(d); this.view.water = d => this.water(d);
  }
  water(d) { const [q, a, b] = toFace(d, _f3), l = this.wet.get((q * CELL + floor(min(.9999, b * .5 + .5) * CELL)) * CELL + floor(min(.9999, a * .5 + .5) * CELL)); let h = -1e3; if (l) for (const x of l) if (x.d.dot(d) > x.c && x.level > h) h = x.level; return h > -1e3 ? h : 0; }
  /* ---- The loop ---- */
  run() { this.last = performance.now(); const go = ms => { if (!this.alive) return; this.raf = requestAnimationFrame(go); const dt = min(.1, max(0, (ms - this.last) / 1000)); this.beatPace((ms - this.last) / 1000); this.last = ms; try { this.frame(dt); this.fails = 0; } catch (err) { console.error(err); if ((this.fails = (this.fails || 0) + 1) > 30) { this.alive = false; this.o.broken?.(err); } } }; this.raf = requestAnimationFrame(go); }
  frame(dt, first = false) {
    const real = this.clock(), off = real - this.time - dt; this.time += dt + (abs(off) > 2 ? off : off * min(1, dt)); this.frames++; const m = this.walk, input = this.input, view = this.view; input.frame(dt); this.music.frame(dt, this.time); this.move(dt); view.frame(dt, m, input); const e = this.e; e.c = m.d; { const p = toReal(e.camera.position, _p), h = p.length() - R, w = this.water(p.normalize()); e.pool = w > 0 && h < w && h > w - 30 ? w : 0; } this.land(dt); this.crowd.frame(dt, e.camera, this.net); for (const x of this.features.values()) if (x.open_) x.frame?.(dt, this); this.fx.frame(dt); this.places.frame(dt, e); this.offers(dt); this.sound.frame(dt); if (this.scale !== this.wantScale) { this.scale = this.wantScale; e.scale = this.scale; e.size(); } e.frame(dt, this.time, first); this.hud?.frame(dt); this.tellOthers();
  }
  // Pictures come too slowly or have time to spare: fewer or more pixels, then another quality level.
  beatPace(dt) { const p = this.pace; if (document.hidden || dt > .5 || this.o.fixed) { p.n = p.t = 0; return; } p.n++; p.t += dt; if (p.t < 1.5) return; const ms = p.t / p.n * 1000; p.n = p.t = 0; this.ms = ms; if (ms > 23) { p.good = 0; p.bad++; if (this.wantScale > .52) { p.top = min(p.top, this.wantScale); this.wantScale = max(.5, this.wantScale * (ms > 34 ? .78 : .88)); } else if (p.bad > 8) this.o.slow?.(ms); } else { p.bad = 0; if (ms < 18 && ++p.good > (this.wantScale >= p.top * .99 ? 14 : 3)) { p.good = 0; if (this.wantScale < 1) this.wantScale = min(1, this.wantScale * 1.1); } } }
  /* ---- Me ---- */
  move(dt) {
    const m = this.walk, i = this.input, me = this.me, v = this.view; if (this.busy) { this.busy.move?.(dt, i, this); }
    const go = !this.busy || this.busy.walks, want = this.want ||= { dir: null, run: false, jump: false, ride: false, down: false }; want.dir = null; want.run = i.run && !this.gentle; want.jump = i.jump && go && !this.gentle; want.ride = this.riding; want.down = i.down; want.tilt = i.y < 0 ? -v.pitch : v.pitch;
    if (go && (i.x || i.y)) { this.goal = null; _b.crossVectors(v.f, m.d); want.dir = _dir.copy(v.f).multiplyScalar(i.y).addScaledVector(_b, i.x); if (want.dir.lengthSq() < 1e-6) want.dir = null; else { const k = min(1, want.dir.length()); want.dir.normalize(); want.slow = k; } } else if (go && this.goal) this.follow(want, dt);
    if (this.seat && !this.busy && (want.dir || i.jump) && this.time - this.satAt > .5) this.stand(); if (me.act && want.dir && !this.moves(me.act)) this.act(null); if (me.act && this.actEnds && this.time > this.actEnds) this.act(null);
    m.ice = this.weights[3] > .5 && this.water(m.d) > this.e.terrain.height(m.d) ? 1 : 0; if (m.mode !== 'held' || !this.busy) m.move(dt, want, this.time); if (m.mode !== 'ride' && m.mode !== 'air' && this.riding && (m.mode === 'swim' || m.mode === 'glide')) this.riding = false; if (m.mode === 'dive' && this.rand() < dt * (2 + m.speed)) this.fx.put('bubble', _p.copy(me.head).addScaledVector(m.f, .3), _a.copy(m.d).multiplyScalar(.7 + this.rand() * .5), .025 + this.rand() * .035, 1.6, '#e4f8ff', 0, -.6); me.y = m.y; me.vy = m.vy; me.speed = m.speed; me.lean = m.lean; if (m.mode !== 'held') me.mode = m.mode; for (const ev of m.events) this.moved(...ev); m.events.length = 0;
  }
  // Things that happen while getting about: noise, dust, drops.
  moved(k, x, thing) {
    const m = this.walk, p = _p.copy(m.d).multiplyScalar(R + m.y + .05); if (k === 'land') { if (x > .25) this.fx.dust(p, 3 + x * 9 | 0, this.dust()); if (x > .7) this.view.shake(x * .5); this.sound.play('land', { at: p, vol: .3 + x * .7 }); } else if (k === 'jump') this.sound.play('jump', { at: p, vol: .4 }); else if (k === 'splash') { this.fx.splash(p, x); this.sound.play('splash', { at: p, vol: .4 + x * .6 }); } else if (k === 'bounce') { this.fx.notes(p, 3, '#ffd98a'); this.sound.play('bounce', { at: p, vol: .8 }); thing?.place?.code?.bounce?.(thing); } else if (k === 'open') this.sound.play('glider', { at: p }); else if (k === 'moon') { this.fx.put('ring', p, _a.set(0, 0, 0), .9, .5, '#ffeaa0', 1.2); this.fx.burst(p, 9, ['#ffeaa0', '#c8d2e6'], 1.4, .7, 'star'); this.sound.play('moonstep', { at: p, vol: .6 }); } else if (k === 'dive' || k === 'surface') { this.fx.splash(_p.copy(m.d).multiplyScalar(R + this.water(m.d)), k === 'dive' ? .35 : .2 + x * .3); this.sound.play(k, { at: p, vol: .6 }); } else if (k === 'board') { this.fx.notes(p, 4, '#ffd98a'); this.sound.play('board', { at: p }); }
    this.say(k, { x, thing });
  }
  dust() { const w = this.weights; return w[6] > .4 ? '#d9b184' : w[3] > .4 ? '#f3f7fb' : w[7] > .4 ? '#efe2c2' : w[4] > .4 ? '#6d78a8' : '#a9a184'; }
  // A step: from people/anim.js, for everybody near.
  steps(b, n, x) { if (n === 'step') { const wet = this.water(b.d) - b.y; _p.copy(b.p); if (wet > .04 && wet < 1) this.fx.splash(_p, .05 + b.speed * .03); else if (b.speed > 5.5 && this.rand() < .6) this.fx.dust(_p, 1, this.dust(), .16); this.sound.play('step', { at: b.p, vol: b.mine ? .35 : .5, hard: x?.hard, on: wet > .04 ? 'water' : this.ground(b), user: b.user }); } else this.sound.play(n, { at: b.head, vol: .5, user: b.user, ...x }); }
  ground(b) { const s = b.mine && this.walk.on.shape; if (s) return s.on || 'wood'; const g = this.e.terrain, m = g.mask(b.d, _m4); if (m[0] > .5) return 'path'; g.biome(b.d, _w8); let k = 0; for (let i = 1; i < 8; i++) if (_w8[i] > _w8[k]) k = i; return ['grass', 'leaves', 'rock', 'snow', 'moss', 'grass', 'sand', 'sand'][k]; }
  moves(a) { return this.acts?.[a]?.moves; }
  act(name, more = null) {
    const me = this.me; if (!name || me.act === name && !this.acts?.[name]?.long) { me.do(null); this.actEnds = 0; return; } if (this.busy && !this.busy.acts) return; const a = this.acts?.[name]; if (this.acts && !a) return; if (this.seat && !a?.sits) this.stand(); this.goal = null; me.do(name, this.time, more); this.actEnds = a?.long ? this.time + a.long : 0; this.say('act', { name, kind: a?.kind });
  }
  ride() { const m = this.walk; if (this.busy || !m.gear.disc) return; if (this.seat) this.stand(); this.riding = !this.riding; if (this.riding && (m.mode === 'swim' || m.mode === 'glide')) this.riding = false; this.say('ride', this.riding); }
  /* ---- Sitting ---- */
  // A seat as bodies need it: the floor under it and how high it is over that.
  seatOf(s) { near(s.d, s.f, 0, .6, _a); let y = this.solids.floor(_a, s.h - .1, .05); if (s.h - y > 1.3) y = s.h - 1.2; return { id: s.id, kind: s.kind, d: s.d, f: s.f, y: min(y, s.h), top: max(0, s.h - y), s }; }
  taken(s) { for (const b of this.crowd.list) if (!b.mine && !b.hide && b.seat?.id === s.id) return b; return null; }
  sit(s) {
    if (this.busy) return; if (this.seat) { this.stand(); return; } const m = this.walk; if (m.mode !== 'walk' && !s) return; if (!s) { let best = 1.6; for (const x of this.places.seats) { const k = dist(x.d, m.d); if (k < best && abs(x.h - m.y) < 1.6 && !this.taken(x)) { best = k; s = x; } } } this.goal = null; if (!s) { this.act('sit'); return; } if (this.taken(s)) { this.hud?.toast('That seat is taken'); return; }
    const q = this.seatOf(s); this.me.do(null); this.riding = false; this.seat = this.me.seat = q; this.satAt = this.time; m.mode = 'held'; m.v.set(0, 0, 0); m.speed = 0; m.vy = 0; m.d.copy(q.d); m.f.copy(q.f); m.y = q.y; this.sound.play('sit', { at: this.me.p }); this.say('seat', { seat: s });
  }
  stand() { const q = this.seat, m = this.walk; if (!q) return; this.seat = this.me.seat = null; const d = near(q.d, q.f, 0, .62, new V3()), y = this.solids.floor(d, q.y + q.top + .2, .15); m.put(d, q.f, y); this.solids.push(m.d, m.y); this.say('stand', { seat: q.s }); }
  /* ---- Tapping somewhere: walk there, and do what's there ---- */
  // The real place under a point of the screen: { d, h } or null.
  under(x, y, far = 260) { const cam = this.e.camera, o = cam.position, dir = _dir2.set(x / this.e.cw * 2 - 1, 1 - y / this.e.ch * 2, .5).unproject(cam).sub(o).normalize(); let t = .3, was = t; for (let i = 0; i < 260 && t < far; i++) { toReal(_a.copy(o).addScaledVector(dir, t), _b); const h = _b.length() - R; _b.normalize(); if (h < max(this.solids.floor(_b, h + .4, .05), this.water(_b))) { let lo = was, hi = t; for (let k = 0; k < 9; k++) { const q = (lo + hi) / 2; toReal(_a.copy(o).addScaledVector(dir, q), _b); const g = _b.length() - R; _b.normalize(); if (g < max(this.solids.floor(_b, g + .4, .05), this.water(_b))) hi = q; else lo = q; } toReal(_a.copy(o).addScaledVector(dir, hi), _b); const g = _b.length() - R; return { d: _b.clone().normalize(), h: g, t: hi, dir }; } was = t; t += .12 + t * .035; } return null; }
  tap({ x, y, right }) {
    if (this.hud?.tapped?.(x, y)) return; const o = this.e.camera.position, hit = this.under(x, y); let far = hit ? hit.t + .6 : 60; _dir2.set(x / this.e.cw * 2 - 1, 1 - y / this.e.ch * 2, .5).unproject(this.e.camera).sub(o).normalize();
    for (const b of this.crowd.list) if (!b.mine && !b.hide) { toDrawn(_a.copy(b.d).multiplyScalar(R + b.y + .8), _b).sub(o); const t = _b.dot(_dir2); if (t > 0 && t < far && _b.addScaledVector(_dir2, -t).length() < .7) { this.hud?.person?.(b.user); return; } }
    if (this.busy || !hit) return; if (right) return; const m = this.walk; if (this.input.kind === 'keys' && dist(hit.d, m.d) < 1.1) { this.use(); return; } let goal = { d: hit.d, h: hit.h, t: 0, near: .3 };
    for (const s of this.places.spots) if (dist(s.d, hit.d) < 1.1 && abs(s.h - hit.h) < 2) goal = { d: s.d, h: s.h, near: min(s.r, 1.4) * .8, t: 0, then: () => this.spot(s) }; if (!goal.then) for (const s of this.places.seats) if (dist(s.d, hit.d) < .65 && abs(s.h - hit.h) < 1 && !this.taken(s)) goal = { d: s.d, h: s.h, near: 1.1, t: 0, then: () => this.sit(s) }; if (this.seat) this.stand(); this.goal = goal; this.fx.put('ring', _p.copy(hit.d).multiplyScalar(R + hit.h + .06), _a.set(0, 0, 0), .34, .5, '#fff4d8', .5);
  }
  follow(want, dt) { const g = this.goal, m = this.walk, k = dist(g.d, m.d); g.t += dt; if (k < g.near || g.t > 40) { this.goal = null; if (k < g.near + .4) g.then?.(); return; } if (g.best == null || k < g.best - .15) { g.best = k; g.stuck = 0; } else if ((g.stuck += dt) > 1.6) { this.goal = null; if (k < 2.4) g.then?.(); return; } want.dir = _dir.copy(toward(m.d, g.d)); if (g.stuck > .5) { _b.crossVectors(m.d, want.dir); want.dir.addScaledVector(_b, g.stuck > 1 ? -1.4 : 1.4).normalize(); if (g.stuck > .9) want.jump = true; } want.run = k > 7 && !this.gentle; }
  /* ---- What can be done here ---- */
  offers(dt) {
    if ((this.offerWait = (this.offerWait || 0) - dt) > 0) return; this.offerWait = .1; const m = this.walk; let best = null, top = -1e9; const put = (o, rank) => { if (o && rank > top) { top = rank; best = o; } };
    if (this.busy) best = this.busy.ask?.(this) || null; else if (this.still || this.hud?.modal) best = null; else {
      for (const x of this.features.values()) if (x.open_ && x.ask) { const o = x.ask(this); if (o) put(o, (o.rank ?? 4) - (o.at ? 0 : .5)); }
      if (this.seat) put({ key: 'stand', say: 'Get up', do: () => this.stand(), quiet: true }, 0); else if (m.mode === 'walk' || m.mode === 'ride') {
        for (const s of this.places.spots) { const k = dist(s.d, m.d); if (k < s.r && abs(s.h - m.y) < 2.4 && !s.off) put({ key: s.place.key + s.id, say: s.say, do: () => this.spot(s), at: s }, 3 - k / s.r); }
        if (m.mode === 'walk') for (const s of this.places.seats) { const k = dist(s.d, m.d); if (k < 1.15 && abs(s.h - m.y) < 1.4 && !s.off && !this.taken(s)) put({ key: s.id, say: s.kind === 'swing' ? 'Swing' : s.kind === 'lie' ? 'Lie down' : 'Sit down', do: () => this.sit(s), at: s }, 1.6 - k); }
        const b = this.crowd.nearest(m.d, 1.9); if (b && !b.seat && b.speed < 1) put({ key: 'five' + b.user, say: `High five ${this.name(b.user)}`, do: () => this.five(b), at: { d: b.d, h: b.y + 1.5 } }, 1.4);
      } }
    this.offer = best; this.hud?.ask(best);
  }
  use() { if (this.offer) this.offer.do?.(); }
  spot(s) { const fn = this.uses[s.id] || this.uses[`${s.place.key}.${s.id}`]; this.sound.ui('use'); if (fn) fn(s); else s.place.code?.use?.(s.id, s); this.say('use', { id: s.id, place: s.place.key }); }
  five(b) { const m = this.walk; m.f.copy(toward(m.d, b.d)); this.act('highfive', { d: dist(m.d, b.d), to: b.user }); this.net?.send('five', { to: b.user }); this.say('five', { user: b.user }); }
  name(u) { return this.ax.Party?.nameOf ? this.ax.Party.nameOf(u) : u; }
  /* ---- Who has the controls ---- */
  tell(n, x) { if (n === 'stick') { this.hud?.stick(x); return; } if (n === 'lock') return; if (this.input.asleep() && n !== 'back') return; if (this.busy?.tell?.(n, x)) return; const fn = this.does[n]; if (fn) fn(x); else if (n === 'aim') this.does.throw?.(); }
  take(o) { if (this.busy && this.busy !== o) this.busy.leave?.(); this.goal = null; this.riding = false; this.busy = o; this.offerWait = 0; }
  free(o) { if (o && this.busy !== o) return; this.busy = null; this.offerWait = 0; if (this.walk.mode === 'held' && !this.seat) this.walk.put(this.walk.d, this.walk.f, this.solids.floor(this.walk.d, this.walk.y + .5)); this.me.mode = 'walk'; }
  back() { if (this.hud?.back()) return; if (this.busy) { this.busy.leave?.(); return; } if (this.seat) { this.stand(); return; } if (this.me.act) { this.act(null); return; } this.hud?.menu?.(); }
  /* ---- Where I am ---- */
  land(dt) {
    const m = this.walk, e = this.e, me = this.me; this.night = e.lamps.night || 0; e.terrain.biome(m.d, _w8); for (let i = 0; i < 8; i++) this.weights[i] = lerp(this.weights[i], _w8[i], this.frames < 3 ? 1 : damp(.5, dt)); let h = 0, k = 0, u = 0, top = 0; for (let i = 0; i < 8; i++) { const w = this.weights[i], a = REGIONS[i].air; h += a[0] * w; k += a[1] * w; u += a[2] * w; if (w > this.weights[top]) top = i; } const x = this.weather, sky = this.sky || {}; x.haze = h * (1 + (sky.haze || 0) * 3); x.mist = k * (1 + (sky.mist || 0) * 3); x.mistUp = u; if (sky.cover != null) x.cover = sky.cover; this.cold = clamp(this.weights[3] * .7 + clamp((m.y - 120) / 60) * .5 - (this.warm || 0));
    if (this.weights[top] > .55 && this.region !== REGIONS[top]) { this.regionFor = this.regionNext === top ? this.regionFor + dt : 0; this.regionNext = top; if (this.regionFor > 1.2 || !this.region) { const was = this.region; this.region = REGIONS[top]; this.say('region', { region: this.region, was }); } } else this.regionNext = -1;
    if ((this.placeWait = (this.placeWait || 0) - dt) < 0) { this.placeWait = .5; let best = null, far = 1e9; for (const [key, p] of Object.entries(this.map.places)) { if (p.kind === 'view') continue; const v = p.v ||= new V3(...p.d), q = dist(v, m.d) - p.r; if (q < 6 && q < far) { far = q; best = key; } } if (best !== this.place) { this.place = best; if (best) this.say('place', { key: best, place: this.map.places[best] }); } this.hour = hourAt(e.sun, m.d); this.sunUp = sunHeight(e.sun, m.d); }
    if (me && !this.busy) { const v = this.view, s = me.s, side = v.f.dot(_a.crossVectors(m.d, m.f)), ahead = v.f.dot(m.f), b = this.crowd.nearest(m.d, 4); if (b && b.s.talk) s.look = this.toBody(b.head); else if (ahead > -.2) { (s.look ||= {}).x = side * 6; s.look.y = 1.3 - sin(v.pitch - .2) * 5; s.look.z = ahead * 6; } else s.look = null; }
  }
  toBody(p, out = {}) { const m = this.walk; _a.copy(p).addScaledVector(m.d, -(R + m.y)); _b.crossVectors(m.d, m.f); out.x = _a.dot(_b); out.y = p.dot(m.d) - R - m.y; out.z = _a.dot(m.f); return out; }
  /* ---- Going far at once: d, f, h ---- */
  async go(d, f, h, o = {}) { if (this.still) return; this.still = true; this.busy?.leave?.(); if (this.seat) this.stand(); this.act(null); this.riding = false; await this.hud?.veil?.(true, o); this.walk.put(d, f || toward(d, new V3(0, 1, 0)), h); this.e.c = this.walk.d; this.view.behind(this.walk.d, this.walk.f); this.flora?.jump?.(); await this.around(d, 4000); this.walk.put(d, this.walk.f, this.solids.floor(d, h ?? 1e4)); this.frame(.016, true); await this.hud?.veil?.(false, o); this.still = false; this.say('go', o); }
  /* ---- The camera comes down from the sky to me ---- */
  arrive(long = 6) { const m = this.walk; if (this.view.calm) return Promise.resolve(); let t = 0; this.still = true; const up = 1500, turn = new T.Matrix4(), tip = new V3(); return new Promise(done => { this.view.lend((cam, dt) => { t += dt / long; const k = min(1, t), s = 1 - (1 - k) ** 3.2, h = up * (1 - s) ** 2.2 + 3.4, back = 5.4 + 260 * (1 - s) ** 1.6 * min(1, (1 - k) * 3); _a.copy(m.d).multiplyScalar(R + m.y + h).addScaledVector(m.f, -back); _b.copy(m.d).multiplyScalar(R + m.y + 1.3); tip.copy(m.d); turn.lookAt(_a, _b, tip.addScaledVector(m.f, .6 * (1 - s))); cam.position.copy(_a); cam.quaternion.setFromRotationMatrix(turn); if (t >= 1) { this.view.give(); this.still = false; done(); } }, 0); }); }
  /* ---- Telling and hearing ---- */
  on(n, fn) { (this.ears[n] ||= new Set()).add(fn); return () => this.ears[n].delete(fn); }
  say(n, x) { const l = this.ears[n]; if (l) for (const fn of l) try { fn(x); } catch (err) { console.error(err); } }
  awake(key) { return this.awakened.has(key); }
  tellOthers() { const n = this.net; if (!n) return; const m = this.walk, me = this.me, s = this.sent ||= [0, 0, 0, 0, 0, 0, 0, 0]; s[0] = Math.round(m.d.x * 1e6); s[1] = Math.round(m.d.y * 1e6); s[2] = Math.round(m.d.z * 1e6); s[3] = Math.round(m.y * 100); s[4] = Math.round(heading(m.d, m.f) / (2 * PI) * 3600) % 3600; s[5] = MODES.indexOf(me.mode); s[6] = Math.round(m.speed * 100); s[7] = Math.round(m.vy * 100); n.set({ s, a: me.act ? [me.act, me.s.actAt, me.s.with] : null, i: this.seat?.id || this.busy?.sid || '', o: me.hold || '', c: this.busy?.key || '' }); }
  // Somebody did something.
  heard(kind, data, user) { const b = this.crowd.all.get(user); if (kind === 'five' && b) { b.do('highfive', this.time, { to: data.to }); setTimeout(() => { if (!this.alive) return; const p = _p.copy(b.head); this.fx.burst(p, 24, ['#ffd166', '#ff8fa3', '#8fe3d0'], 3, .8, 'star'); this.sound.play('clap', { at: p }); }, 380); if (data.to === this.user && !this.busy) { this.walk.f.copy(toward(this.walk.d, b.d)); this.act('highfive', { to: user }); } } for (const x of this.features.values()) x.heard?.(kind, data, user, this); }
  // A place on the screen: { x, y, far, ahead } for a real point.
  screen(p, out = {}) { const cam = this.e.camera; toDrawn(p, _a); out.far = _a.distanceTo(cam.position); _a.project(cam); out.ahead = _a.z < 1 && _a.z > -1; out.x = (_a.x * .5 + .5) * this.e.cw; out.y = (.5 - _a.y * .5) * this.e.ch; return out; }
  spotNow() { const m = this.walk, r = x => +x.toFixed(6); return { d: [r(m.d.x), r(m.d.y), r(m.d.z)], f: [r(m.f.x), r(m.f.y), r(m.f.z)], h: +m.y.toFixed(2) }; }
  close() { this.alive = false; cancelAnimationFrame(this.raf); for (const x of this.features.values()) try { x.shut?.(); } catch (err) { console.error(err); } this.input.close(); this.sound.dispose(); this.crowd.dispose(); this.places.dispose(); this.fx.dispose(); this.e.dispose(); }
}
const _f3 = [0, 0, 0], _dir = new V3(), _dir2 = new V3();
