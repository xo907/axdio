/* Axdio — Fishing at the party planet's pond (loaded by party.js, between world.js and planet.js).
   From the jetty, a stepping stone or anywhere on the bank: press E to cast. The float bobs and nibbles, and when a fish
   takes it, it goes under (on the beat, while music plays): reel in quickly. Which fish bite depends on the hour and on
   the music. The fish book in this browser keeps what you've caught; the others see the catch (an event through
   /api/party/<id>/world, which knows nothing of fish but their number and length). */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Fishing) return;
const { UI, REDUCED, esc, clamp, haptic } = AX, { S, clean: mat, merge, put, as, rbox } = G;
const { near, toward, tangent, dist, hourName, Beat, P, R, POND } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, random, sqrt } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };

// Name, body, belly, fins, length in cm (from, to), how often it bites, when (any time if empty), its shape, how deep its body is.
// The server only passes on a fish's place in this list: add new ones at the end.
const FISH = [
  ['Pond minnow', '#9db7c9', '#eef4f2', '#7c95a8', [4, 12], 30, '', 'fish', .3],
  ['Bluegill', '#3d7cc2', '#ffcc66', '#2a5890', [9, 25], 22, '', 'fish', .62],
  ['Lily perch', '#7bab4f', '#f6eaa6', '#ff8848', [12, 32], 18, '', 'fish', .45],
  ['Red koi', '#ff6436', '#fff5e8', '#ffb08a', [25, 65], 12, '', 'fish', .38],
  ['Bubble puffer', '#f2d060', '#fff4cc', '#dca13a', [8, 24], 7, '', 'puffer'],
  ['Old boot', '#7a5236', '#3b2a22', '#e9dcc0', [26, 31], 6, '', 'boot'],
  ['Rainbow trout', '#7fa3b8', '#ffd3de', '#ff7aa0', [25, 60], 10, 'day', 'fish', .34],
  ['Sunrise salmon', '#ff946a', '#ffe2c4', '#ff6457', [40, 85], 10, 'dawn', 'fish', .36],
  ['Twilight ray', '#7a5aa8', '#f0c6e0', '#ff9db8', [30, 90], 10, 'dusk', 'ray'],
  ['Moon koi', '#e6eaff', '#ffffff', '#8fa6ff', [30, 75], 10, 'night', 'fish', .38],
  ['Disco guppy', '#b65cff', '#5ee0ff', '#ff5aa6', [3, 9], 11, 'music', 'fish', .5],
  ['Golden record fish', '#ffc23a', '#fff0b0', '#ff9a1a', [30, 50], 1.2, '', 'record', .46],
];
const WHEN = { day: 'Daytime, 9 to 17', dawn: 'Mornings, 5 to 9', dusk: 'Evenings, 17 to 21', night: 'At night, 21 to 5', music: 'While music plays' };
const SAY = { ready: 'Cast', cast: 'Reel in', wait: 'Reel in', bite: 'Reel in now!', reel: '', show: '' };

/* ---- Pictures for the card and the book ---- */
function pic(i, off) {
  const [, b, w, fin, , , , kind, deep = .4] = FISH[i], id = `axf${i}${off ? 'o' : ''}`, f = off ? 'rgba(255,255,255,.16)' : `url(#${id})`, c = off ? 'rgba(255,255,255,.1)' : fin;
  const eye = (x, y) => off ? '' : `<circle cx="${x}" cy="${y}" r="2.4" fill="#16141f"/><circle cx="${x + .8}" cy="${y - .8}" r=".8" fill="#fff"/>`;
  let s;
  if (kind === 'boot') s = `<path d="M18 4h17v20c6 1 14 3 16 8v4H14V8z" fill="${f}"/><path d="M14 33h37v3H14z" fill="${off ? c : '#2a1d16'}"/>${off ? '' : '<path d="M22 9h9M22 14h9M22 19h9" stroke="#e9dcc0" stroke-width="1.6" stroke-linecap="round"/>'}`;
  else if (kind === 'puffer') s = `${Array.from({ length: 14 }, (_, k) => { const a = k / 14 * PI * 2, x = 33 + cos(a) * 15, y = 20 + sin(a) * 15; return `<path d="M${(x + cos(a + .25) * -3.5).toFixed(1)} ${(y + sin(a + .25) * -3.5).toFixed(1)}L${(x + cos(a) * 4).toFixed(1)} ${(y + sin(a) * 4).toFixed(1)}L${(x + cos(a - .25) * -3.5).toFixed(1)} ${(y + sin(a - .25) * -3.5).toFixed(1)}z" fill="${c}"/>`; }).join('')}<path d="M18 20 8 13v14z" fill="${c}"/><circle cx="33" cy="20" r="14.5" fill="${f}"/>${eye(41, 15)}`;
  else if (kind === 'ray') s = `<path d="M32 21q2 8 1 18" stroke="${c}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M32 4C38 6 50 14 60 20 49 22 39 26 32 28 25 26 15 22 4 20 14 14 26 6 32 4z" fill="${f}"/>${eye(28, 10)}${eye(36, 10)}`;
  else { const ry = 5 + deep * 15; s = `<path d="M13 20 2 ${(20 - ry * .75).toFixed(1)}q4 ${(ry * .75).toFixed(1)} 0 ${(ry * 1.5).toFixed(1)}z" fill="${c}"/><path d="M24 ${(21 - ry).toFixed(1)}q8 -7 15 0z" fill="${c}"/><ellipse cx="33" cy="20" rx="21" ry="${ry.toFixed(1)}" fill="${f}"/>${kind === 'record' && !off ? '<circle cx="31" cy="20" r="7" fill="none" stroke="#b07a10" stroke-width="1.2"/><circle cx="31" cy="20" r="3.5" fill="none" stroke="#b07a10" stroke-width="1.2"/>' : ''}${eye(45, 20 - ry * .3)}`; }
  return `<svg viewBox="0 0 64 40" aria-hidden="true">${off ? '' : `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset=".4" stop-color="${b}"/><stop offset="1" stop-color="${w}"/></linearGradient></defs>`}${s}</svg>`;
}

/* ---- Fish to hold up: about a metre long at size 1, nose along +z ---- */
function fishGeo(i) {
  const [, b, w, fin, , , , kind, k = .4] = FISH[i], eyes = (x, y, z) => [-1, 1].map(s => as(S.GLOSS, put(new T.SphereGeometry(1, 12, 9), '#16141f', s * x, y, z, .034)));
  if (kind === 'boot') return merge([as(S.FUR, put(rbox(.22, .46, .24, .05), b, 0, .27, -.1), put(rbox(.22, .16, .46, .06), b, 0, .1, .02)), as(S.GLOSS, put(rbox(.24, .04, .5, .02), w, 0, .02, .02)), [0, 1, 2].map(n => as(S.WEAVE, put(new T.CylinderGeometry(.008, .008, .2, 6), fin, 0, .2 + n * .09, .025, 1, 1, 1, 0, 0, PI / 2)))], S.FUR);
  if (kind === 'puffer') {
    const q = new T.Quaternion(), e = new T.Euler(), n = new V3(), up = new V3(0, 1, 0);
    return merge([put(new T.SphereGeometry(.3, 24, 18), b), put(new T.SphereGeometry(.28, 20, 14), w, 0, -.05, .02, 1, .8, 1), Array.from({ length: 22 }, (_, j) => { const h = 1 - (j + .5) / 22 * 2, r = sqrt(1 - h * h), a = j * 2.39996; n.set(cos(a) * r, h, sin(a) * r); e.setFromQuaternion(q.setFromUnitVectors(up, n)); return put(new T.ConeGeometry(.03, .12, 6), fin, n.x * .31, n.y * .31, n.z * .31, 1, 1, 1, e.x, e.y, e.z); }), put(new T.ConeGeometry(.12, .16, 12), fin, 0, 0, -.36, .3, 1, 1, PI / 2), eyes(.13, .1, .24)], S.GLOSS);
  }
  if (kind === 'ray') return merge([put(new T.SphereGeometry(1, 28, 12), b, 0, 0, 0, .55, .07, .42), put(new T.SphereGeometry(1, 24, 10), w, 0, -.025, 0, .5, .05, .38), put(new T.CylinderGeometry(.006, .02, .6, 8), fin, 0, 0, -.65, 1, 1, 1, PI / 2), eyes(.08, .06, .22)], S.GLOSS);
  const shine = kind === 'record' ? S.METAL : S.GLOSS;
  return merge([as(shine, put(new T.SphereGeometry(1, 24, 16), b, 0, 0, 0, .13, k * .5, .5), put(new T.SphereGeometry(1, 20, 12), w, 0, -k * .14, .03, .12, k * .36, .43)), put(new T.ConeGeometry(k * .48, .34, 14), fin, 0, 0, -.6, .2, 1, 1, PI / 2), put(new T.SphereGeometry(1, 12, 8), fin, 0, k * .48, -.04, .025, k * .24, .2), [-1, 1].map(s => put(new T.SphereGeometry(1, 10, 8), fin, s * .12, -k * .18, .1, .02, .05, .1, 0, s * .5, 0)), eyes(.105, k * .12, .3)], S.GLOSS);
}
const lengthOf = (i, cm) => FISH[i][7] === 'boot' ? .75 : clamp(.26 + cm / 110, .3, 1.05);

/* ---- The fish book ---- */
const Book = {
  get() { let b = null; try { b = JSON.parse(store.get('axdio_planet_fish')); } catch (e) { /* none yet */ } return b && typeof b === 'object' ? b : {}; },
  // Keeps a catch; says whether it's a new kind or the biggest of its kind so far.
  add(i, cm) { const b = this.get(), e = b[i] || [0, 0], out = { first: !e[0], best: e[0] > 0 && cm > e[1] }; b[i] = [e[0] + 1, max(e[1], cm)]; store.set('axdio_planet_fish', JSON.stringify(b)); return out; },
  found() { const b = this.get(); return FISH.filter((_, i) => b[i] && b[i][0]).length; },
};

const Fishing = {
  FISH, Book, pic, wait: 1100,             // how long a bite lasts, in ms
  open(pl) { this.pl = pl; this.st = null; this.gear = new Map(); this.geos = []; this.held = []; this.cardT = 0; this.rod = null; },
  shut() { clearTimeout(this.cardT); for (const g of this.geos) if (g) g.dispose(); if (this.rod) { this.rod.dispose(); this.bob.dispose(); } this.gear = new Map(); this.held = []; this.geos = []; this.rod = null; this.pl = null; this.st = null; },
  parts() {
    if (this.rod) return; const w = this.pl.w;
    this.rod = merge([as(S.WOOD, put(new T.CylinderGeometry(.026, .03, .34, 10), '#8a5a34', 0, .1, 0)), as(S.GLOSS, put(new T.CylinderGeometry(.007, .017, 1.2, 8), '#2c2a3c', 0, .87, 0)), as(S.METAL, put(new T.CylinderGeometry(.045, .045, .05, 16), '#c9c9d4', .05, .16, 0, 1, 1, 1, 0, 0, PI / 2), put(new T.TorusGeometry(.014, .004, 6, 12), '#c9c9d4', 0, .6, .015))]);
    this.bob = merge([put(new T.SphereGeometry(.065, 16, 10, 0, PI * 2, 0, PI / 2), '#ff4a4a'), put(new T.SphereGeometry(.065, 16, 10, 0, PI * 2, PI / 2, PI / 2), '#fffaf0'), put(new T.CylinderGeometry(.007, .007, .11, 6), '#ff4a4a', 0, .09, 0)], S.GLOSS);
    this.lineMat = new T.MeshBasicMaterial({ color: '#fffdf4', transparent: true, opacity: .75 }); w.trash.push(this.lineMat);
  },
  geo(i) { return this.geos[i] || (this.geos[i] = fishGeo(i)); },

  /* ---- What E does here ---- */
  // For planet.js's prompt: while fishing, what pressing does; otherwise "Fish" on the bank, the jetty or a stone.
  ask(m) {
    if (this.st) return SAY[this.st] ? { fish: true, label: SAY[this.st], hot: this.st === 'bite' } : null;
    if (m.wet || m.z > .1 || m.seat >= 0) return null; const k = dist(m.d, P.pond);
    return m.ice && k < POND - .8 ? m.speed > 1.5 ? null : { fish: true, label: 'Fish through the ice' } : k < POND + .85 && (k > POND - .7 || m.pad || this.pl.w.dock(m.d)) ? { fish: true, label: 'Fish' } : null;
  },
  use() {
    const pl = this.pl, m = pl.me, now = performance.now(); if (!m) return;
    // The camera steps aside to show the float.
    if (!this.st) { if (m.seat >= 0) pl.stand(); m.act = 'fish'; m.until = 0; pl.go = null; if (dist(m.d, P.pond) > 1.4) m.f.copy(toward(m.d, P.pond)); m.cf.copy(m.f).applyAxisAngle(m.d, -.7); tangent(m.cf, m.d); pl.view.yaw = 0; pl.view.pitch = max(pl.view.pitch, .55); pl.poke(); this.cast(now); if (!store.get('axdio_planet_fished')) { store.set('axdio_planet_fished', '1'); pl.live('Wait until the float goes under, then reel in'); this.tip(); } return; }
    if (this.st === 'ready') this.cast(now);
    else if (this.st === 'cast' || this.st === 'wait') { this.st = 'ready'; this.say('Too soon. Wait for the float to go under'); pl.Sound.play(240, .18, .3, 'sine', 160); }
    else if (this.st === 'bite') this.reel(now);
  },
  cast(now) { this.st = 'cast'; this.t0 = now; this.kind = this.pick(); this.nibs = []; this.pl.Sound.play(900, .3, .22, 'sine', 260); },
  // Which fish takes the bait: the hour and the music decide who's about. Kinds not found yet come a little more often.
  pick() {
    const h = hourName(), music = Beat.level > .5, b = Book.get(), w = FISH.map((f, i) => (!f[6] || f[6] === h || f[6] === 'music' && music ? f[5] : 0) * (b[i] && b[i][0] ? 1 : 1.35));
    let r = random() * w.reduce((a, x) => a + x, 0); for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return i; return 0;
  },
  reel(now) {
    const pl = this.pl, i = this.kind, [name, , , , [a, b]] = FISH[i], quick = now - this.bitT < 320;
    const cm = Math.round(clamp(a + (b - a) * Math.pow(random(), 1.6) * (quick ? 1.15 : 1), a, b * 1.1)), got = Book.add(i, cm);
    this.st = 'reel'; this.t0 = now; this.fly(pl.me, i, cm); pl.events.push({ k: 'catch', f: i, cm }); pl.poke(); haptic(got.first ? 40 : 20);
    const S2 = pl.Sound, n = Book.found(); S2.chord(got.first ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 783.99, 987.77], .07, .55);
    this.card(i, cm, got.first ? (n === FISH.length ? 'Every fish found!' : 'New in your book') : got.best ? 'Your biggest yet' : quick ? 'Quick hands' : '');
    pl.live(`You caught a ${name}, ${cm} centimetres`);
    if (got.first && n === FISH.length) { pl.w.fireworks(pl.me.d); pl.act('cheer'); }
  },
  say(t) { this.pl.live(t); this.card(-1, 0, t); },

  /* ---- Every frame ---- */
  tick(dt, now, t) {
    const pl = this.pl, w = pl.w, m = pl.me; if (!w || !m) return;
    if (this.st && (m.act !== 'fish' || m.seat >= 0 || m.z > .15)) { this.st = null; if (m.act === 'fish') { m.act = 'idle'; pl.poke(); } }
    if (this.st === 'cast' && now - this.t0 > 550) { this.st = 'wait'; this.t0 = now; this.biteAt = now + (2200 + random() * 6000) * (FISH[this.kind][5] < 5 ? 1.5 : 1); this.nibs = Array.from({ length: floor(random() * 3) }, () => this.t0 + 900 + random() * (this.biteAt - this.t0 - 1400)).sort((a, b) => a - b); this.splash(m, .35); pl.Sound.play(520, .2, .4, 'sine', 170); }
    if (this.st === 'wait') {
      if (this.nibs.length && now > this.nibs[0]) { this.nibs.shift(); this.dip = now; pl.Sound.play(980, .07, .18); w.ripple(this.at(m)); }
      // While music plays, the fish bite on the beat.
      if (now > this.biteAt && (Beat.level < .5 || floor(Beat.n) !== this.beat)) { this.st = 'bite'; this.bitT = now; this.splash(m, 1); pl.Sound.play(330, .35, .7, 'triangle', 110); haptic(30); pl.prompt(); }
    }
    this.beat = floor(Beat.n);
    if (this.st === 'bite' && now - this.bitT > this.wait * (FISH[this.kind][5] < 5 ? .8 : 1)) { this.st = 'ready'; this.say('It got away'); pl.Sound.play(200, .3, .35, 'sine', 120); }
    if (this.st === 'reel' && now - this.t0 > 2600) this.st = 'ready';
    // Rods, lines and floats for everyone holding one.
    for (const p of pl.people.values()) {
      let g = this.gear.get(p.user); const on = p.act === 'fish' && !p.z0 && p.seat < 0 && p.speed < .4;
      if (!on) { if (g) this.drop(p, g); continue; }
      if (!g) g = this.equip(p);
      const mine = p.mine, st = mine ? this.st : 'wait', arm = p.av.limbs.ar; let swing = 0;
      if (mine && st === 'cast') { const u = (now - this.t0) / 550; swing = u < .35 ? -1.3 * u / .35 : -1.3 + 1.6 * (u - .35) / .65; }
      if (mine && st === 'bite') swing = .25 + sin(t * 40) * .05;
      if (p.showT > now) swing = -.9;
      arm.rotation.x += swing; arm.updateWorldMatrix(true, false); const tip = g.rod.localToWorld(V.set(0, 1.47, 0)).clone();
      // Where the float is: in the water ahead, flying there, under it, or hanging from the rod.
      const spot = this.at(p), up = V2.copy(spot).normalize(); let pos, sag = .18, show = true;
      if (st === 'ready' || st === 'reel' || p.showT > now) { pos = tip.clone().addScaledVector(p.d, -.45); sag = 0; }
      else if (st === 'cast') { const u = clamp((now - this.t0) / 550, 0, 1); pos = tip.clone().lerp(spot, u * u).addScaledVector(up, sin(u * PI) * 1.1 * (u > .3 ? 1 : 0)); sag = .04; show = u > .3; }
      else { const dip = mine && this.dip && now - this.dip < 260 ? -.04 * sin((now - this.dip) / 260 * PI) : 0, bite = mine && st === 'bite' ? -.1 - abs(sin(t * 18)) * .03 : 0; pos = spot.clone().addScaledVector(up, sin(t * 2.4 + (p.off || 0)) * .014 + dip + bite); sag = bite ? .02 : .2; }
      g.bob.visible = true; g.bob.position.copy(pos); g.bob.quaternion.setFromUnitVectors(Y, p.d);
      const len = tip.distanceTo(pos); g.line.visible = show; if (show) bend(g.line.geometry, u => V.copy(tip).lerp(pos, u).addScaledVector(p.d, -sag * len * u * (1 - u)));
    }
    for (const [u, g] of this.gear) if (!pl.people.has(u)) { this.drop(null, g); this.gear.delete(u); }
    // Fish in the air and held up.
    this.held = this.held.filter(h => {
      const p = pl.people.get(h.user); if (!p) { h.o.removeFromParent(); return false; } const age = (now - h.t0) / 1000, top = p.av.group.position.clone().addScaledVector(p.d, 2.05);
      if (age < .7) { const u = age / .7, e = 1 - (1 - u) * (1 - u); h.o.position.copy(h.from).lerp(top, e).addScaledVector(p.d, sin(u * PI) * 1.4); h.o.rotation.set(0, 0, 0); h.o.quaternion.setFromUnitVectors(Y, p.d); if (!REDUCED.matches) h.o.rotateY(u * PI * 3); }
      else { h.o.position.copy(top); h.o.quaternion.setFromUnitVectors(Y, p.d); h.o.rotateY(PI / 2 + sin(age * 2) * .3); h.o.children[0].rotation.y = REDUCED.matches ? 0 : sin(age * 14) * .2 * max(0, 1.6 - age); }
      const s = h.size * (age > 2.5 ? max(0, 1 - (age - 2.5) / .3) : min(1, .4 + age * 2)); h.o.scale.setScalar(max(.001, s));
      if (age > 2.8) { h.o.removeFromParent(); return false; } return true;
    });
  },
  // Where someone's float sits: a couple of steps ahead of them, in the water.
  // Clear of the stones if it can be: the same place on every screen.
  at(p) {
    let q = null; for (const z of [1.75, 1.45, 2.1, 1.15, 2.5, .9]) { const c = near(p.d, p.f, 0, z), k = dist(c, P.pond); if (k > POND - .5 || this.pl.w.pads.some(s => dist(s.d, c) < .62)) continue; q = c; break; }
    if (!q) { q = near(p.d, p.f, 0, 1.6); const k = dist(q, P.pond); if (k > POND - .5) q = P.pond.clone().lerp(q, (POND - .5) / k).normalize(); }
    return q.multiplyScalar(R - .13);
  },
  equip(p) {
    this.parts(); const w = this.pl.w, g = { rod: new T.Mesh(this.rod, mat), bob: new T.Mesh(this.bob, mat), line: new T.Mesh(lineGeo(), this.lineMat) };
    g.rod.position.set(0, -.27, .03); g.rod.quaternion.setFromUnitVectors(Y, V.set(0, -.485, .874)); g.rod.castShadow = true; p.av.limbs.ar.add(g.rod);
    g.bob.castShadow = false; g.line.frustumCulled = false; w.scene.add(g.bob, g.line); this.gear.set(p.user, g); return g;
  },
  drop(p, g) { g.rod.removeFromParent(); g.bob.removeFromParent(); g.line.removeFromParent(); g.line.geometry.dispose(); if (p) this.gear.delete(p.user); },
  splash(p, k) { const w = this.pl.w, s = this.at(p); w.ripple(s); w.burst(s.clone().addScaledVector(p.d, .05), floor(8 + 16 * k), ['#e8f8ff', '#bfeaff'], 1.4 + k, .55, 4); },
  // A fish comes out of the water and is held up high: someone's own catch, or what the server says another caught.
  fly(p, i, cm) {
    if (!FISH[i]) return; const w = this.pl.w, o = new T.Group(), m = new T.Mesh(this.geo(i), mat); m.castShadow = true; if (FISH[i][7] !== 'boot') m.rotation.x = -PI / 2; o.add(m);
    if (FISH[i][7] === 'record' || FISH[i][6] === 'night') { const h = w.halo(FISH[i][7] === 'record' ? '#ffc84a' : '#a8b8ff', 1.8, .7); o.add(h); }
    w.scene.add(o); p.showT = performance.now() + 2700; this.splash(p, 1); this.held.push({ user: p.user, o, from: this.at(p), t0: performance.now(), size: lengthOf(i, cm) });
  },
  // Somebody else caught one (planet.js passes the event on).
  seen(p, e) {
    if (!p || !FISH[e.f]) return; const name = FISH[e.f][0]; this.fly(p, e.f, e.cm); this.pl.bubble(p.user, `${name}, ${e.cm} cm`);
    const pl = this.pl, v = pl.loud(p.d); pl.Sound.chord([659.25, 783.99, 987.77], .07, .4 * v); pl.live(`${Party.nameOf(p.user)} caught a ${name}`);
    if (FISH[e.f][5] < 5) UI.toast(`${Party.nameOf(p.user)} caught the ${name}!`);
  },

  /* ---- On screen ---- */
  card(i, cm, note) {
    const el = this.pl.el; if (!el) return; let c = el.querySelector('.pl-catch'); if (!c) { c = document.createElement('button'); c.type = 'button'; c.className = 'pl-catch'; c.dataset.pl = 'fishbook'; el.appendChild(c); }
    c.classList.toggle('miss', i < 0); c.setAttribute('aria-label', i < 0 ? note : 'Open the fish book');
    c.innerHTML = i < 0 ? `<b>${esc(note)}</b>` : `${pic(i)}<span><b>${esc(FISH[i][0])}</b><small>${FISH[i][7] === 'boot' ? 'Size ' + (cm - 18) : cm + ' cm'}${note ? ` · <em>${esc(note)}</em>` : ''}</small></span>`;
    c.hidden = false; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); clearTimeout(this.cardT); this.cardT = setTimeout(() => { c.hidden = true; }, i < 0 ? 2200 : 4200);
  },
  tip() { const el = this.pl.el; if (!el) return; this.card(-1, 0, 'Wait until the float goes under, then reel in'); },
  // The fish page: in the planet book (planetbook.js) when it's there, else a book of its own.
  book() {
    const pl = this.pl; if (!pl || !pl.w) return; if (AX.PlanetBook) { AX.PlanetBook.show('fish'); return; } if (pl.panel === 'fish') { pl.sidebar(null); return; }
    pl.sidebar('fish', 'Fish book', this.page());
  },
  page() {
    const b = Book.get(), n = Book.found();
    return `<p>${n ? `${n} of ${FISH.length} kinds caught.` : 'Nothing caught yet.'} Fish from the jetty, a stone or the bank of the pond. Different fish bite at different hours.</p><div class="pl-fish">${FISH.map((f, i) => { const e = b[i], got = e && e[0]; return `<div class="${got ? '' : 'off'}">${pic(i, !got)}<b>${got ? esc(f[0]) : '?'}</b><small>${got ? `${e[0]} caught · ${f[7] === 'boot' ? 'size ' + (e[1] - 18) : 'best ' + e[1] + ' cm'}` : WHEN[f[6]] || (f[5] < 5 ? 'Very rare' : 'Any time')}</small></div>`; }).join('')}</div>`;
  },
};
const V = new V3(), V2 = new V3(), Y = new V3(0, 1, 0), A = new V3(), B = new V3(), C = new V3(), PT = Array.from({ length: 13 }, () => new V3());

// The line: a very thin three-sided tube through 13 points, bent anew every frame.
function lineGeo() { const g = new T.BufferGeometry(), idx = []; for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) { const a = i * 3 + k, b = i * 3 + (k + 1) % 3; idx.push(a, a + 3, b, b, a + 3, b + 3); } g.setAttribute('position', new T.BufferAttribute(new Float32Array(39 * 3), 3)); g.setIndex(idx); return g; }
function bend(g, at) {
  for (let i = 0; i < 13; i++) PT[i].copy(at(i / 12)); const pos = g.attributes.position;
  for (let i = 0; i < 13; i++) { A.copy(PT[min(12, i + 1)]).sub(PT[max(0, i - 1)]).normalize(); B.set(0, 1, 0).cross(A); if (B.lengthSq() < 1e-6) B.set(1, 0, 0); B.normalize(); C.crossVectors(A, B); for (let k = 0; k < 3; k++) { const a = k / 3 * PI * 2; V.copy(PT[i]).addScaledVector(B, cos(a) * .006).addScaledVector(C, sin(a) * .006); pos.setXYZ(i * 3 + k, V.x, V.y, V.z); } }
  pos.needsUpdate = true; g.computeBoundingSphere();
}

const css = `
#planet .pl-catch { position: absolute; left: 50%; top: max(74px, calc(var(--pl-t) + 66px)); transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 9px 20px 9px 12px; border-radius: 22px; background: #fffaf0; color: #2f2b45; box-shadow: 0 8px 28px rgba(20,16,50,.3); max-width: calc(100% - 28px); box-sizing: border-box; text-align: left; z-index: 2; }
#planet .pl-catch.on { animation: pl-pop .34s cubic-bezier(.3,1.6,.5,1); } #planet .pl-catch.miss { padding: 11px 20px; font-size: 14.5px; }
#planet .pl-catch svg { width: 64px; height: 40px; flex: none; } .pl-catch span { min-width: 0; } .pl-catch b { display: block; font-size: 16px; } .pl-catch small { display: block; font-size: 13.5px; opacity: .8; } .pl-catch em { font-style: normal; font-weight: 700; color: #c2410c; opacity: 1; }
#planet .pl-ask.hot { background: #ffd166; animation: pl-hot .45s ease-in-out infinite alternate; } #planet .pl-ask.hot kbd { background: #fffaf0; }
@keyframes pl-hot { to { transform: translateX(-50%) scale(1.08); } }
.pl-fish { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; } .pl-fish > div { display: grid; justify-items: center; text-align: center; gap: 2px; padding: 10px 6px; border-radius: 16px; background: rgba(255,255,255,.08); }
#planet .pl-fish svg { width: 64px; height: 40px; margin-bottom: 4px; } .pl-fish b { font-size: 13.5px; line-height: 1.25; } .pl-fish small { font-size: 12px; line-height: 1.3; opacity: .75; } .pl-fish .off b { opacity: .6; }
@media (prefers-reduced-motion: reduce) { #planet .pl-catch.on, #planet .pl-ask.hot { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Fishing = Fishing;
})();
