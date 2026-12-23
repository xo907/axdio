/* Axdio — Winter on the party planet (loaded by party.js after fishing.js, before planet.js).
   From the first of December to the sixth of January snow falls, and lies on the roofs, the trees and the grass. Lights
   hang along the house and in the big tree, with a star on top, and a snowman stands by the record. G (or the snowball
   button) throws a snowball: at whoever is in front, if anyone is. The others see it through an event of
   /api/party/<id>/world ("snow", and whom it's for). Turned off in the help panel, it's an ordinary planet again. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Winter) return;
const { REDUCED, haptic } = AX, { S, share, merge, put, as, rbox } = G;
const { near, toward, tangent, dist, height, away, Beat, P, R, POLE } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, random } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const BULBS = ['#ff4f5e', '#ffd166', '#4fd08a', '#5fa8ff', '#ff8fd0', '#fff2c8'];
const V = new V3(), V2 = new V3(), BOX = 22;

const Winter = {
  // Is it the season? window.AXSeason ('winter' or '') stands in for the calendar in tests.
  season() { if (window.AXSeason != null) return window.AXSeason === 'winter'; const n = new Date(); return n.getMonth() === 11 || n.getMonth() === 0 && n.getDate() <= 6; },
  on() { return this.season() && store.get('axdio_planet_snow') !== '0'; },
  set(on) { store.set('axdio_planet_snow', on ? '1' : '0'); },

  /* ---- The world in winter (world.js calls this while it builds) ---- */
  build(w) {
    share.snow.value = 1; w.trash.push({ dispose: () => { share.snow.value = 0; } }); w.winter = true;
    this.fall(w); this.lights(w); this.snowman(w);
  },
  // Snowflakes in a box around the camera that moves with it: each flake keeps its place in the world while it falls.
  fall(w) {
    const n = Math.round((w.level > 2 ? 2200 : w.level > 1 ? 1300 : 600) * (REDUCED.matches ? .4 : 1)), at = new Float32Array(n * 3), rnd = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { at.set([random() * BOX, random() * BOX, random() * BOX], i * 3); rnd.set([random(), random()], i * 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(at, 3)); g.setAttribute('aR', new T.BufferAttribute(rnd, 2));
    const u = { uC: { value: new V3() }, uDrift: { value: new V3() }, uT: share.time, uScale: { value: 500 }, uOp: { value: w.hour.stars ? .95 : .85 }, uCol: { value: new T.Color(w.hour.stars ? '#dfe6ff' : '#ffffff') } };
    const m = new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 aR; uniform vec3 uC, uDrift; uniform float uT, uScale; varying float vA;
        void main(){ vec3 b = position - uDrift + vec3(sin(uT * .7 + aR.y * 6.3), 0., cos(uT * .6 + aR.y * 9.1)) * .3; vec3 q = fract((b - uC) / ${BOX}. + .5) - .5, p = uC + q * ${BOX}.;
          float r = length(q) * 2.; vA = (1. - smoothstep(.62, 1., r)) * smoothstep(${R - .1}, ${R + .35}, length(p)); vec4 mv = viewMatrix * vec4(p, 1.);
          gl_PointSize = max(1., uScale * (.045 + aR.x * .05) / -mv.z); vA *= smoothstep(.3, 1.2, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform float uOp; uniform vec3 uCol; varying float vA; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(uCol, smoothstep(.5, .1, d) * vA * uOp); }' });
    const pts = new T.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 46; w.scene.add(pts);
    const down = new V3(), speed = REDUCED.matches ? .35 : 1.05;
    w.ticks.push((t, dt, up) => {
      if (!up) return; const c = w.cam; u.uC.value.copy(c.position).lerp(V.copy(up).multiplyScalar(R + 2.5), .5);
      down.copy(u.uC.value).normalize(); u.uDrift.value.addScaledVector(down, speed * dt); const d = u.uDrift.value; d.set(d.x % BOX, d.y % BOX, d.z % BOX);
      u.uScale.value = w.r.domElement.height / (2 * Math.tan(c.fov * PI / 360));
    });
  },
  // Coloured bulbs along the house's eaves and gable, and round the big tree, twinkling with the music; a star on the tree.
  lights(w) {
    const glow = w.hour.glow, bulbs = (g, list, r = .036, size = .42) => {
      const geo = merge(list.map(([x, y, z], i) => put(new T.SphereGeometry(r, 10, 8), BULBS[i % BULBS.length], x, y, z, 1, 1.3, 1)), S.GLOW); g.add(new T.Mesh(geo, G.mat));
      const pg = new T.BufferGeometry(), pos = new Float32Array(list.length * 3), col = new Float32Array(list.length * 3), base = list.map((_, i) => new T.Color(BULBS[i % BULBS.length]));
      list.forEach(([x, y, z], i) => pos.set([x, y, z], i * 3)); pg.setAttribute('position', new T.BufferAttribute(pos, 3)); pg.setAttribute('color', new T.BufferAttribute(col, 3));
      const pts = new T.Points(pg, new T.PointsMaterial({ map: w.glow, size, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); pts.frustumCulled = false; g.add(pts);
      w.ticks.push(t => { const b = Beat.level, on = floor(Beat.n) % 3; for (let i = 0; i < list.length; i++) { const k = (.35 + glow * .55) * (REDUCED.matches ? 1 : .7 + .3 * sin(t * 2.1 + i * 1.7)) + (b && i % 3 === on ? Beat.hit * b * .8 : 0); col[i * 3] = base[i].r * k; col[i * 3 + 1] = base[i].g * k; col[i * 3 + 2] = base[i].b * k; } pg.attributes.color.needsUpdate = true; });
    };
    // The house: the same place and way round as world.js's house().
    const hd = P.house, h = w.spot(hd, toward(hd, POLE)), list = [];
    for (const s of [-1, 1]) for (let i = 0; i <= 14; i++) { const z = -1.22 + i / 14 * 2.44; list.push([s * 1.6, 1.44 - abs(sin(i / 3.5 * PI)) * .05, z]); }
    for (const s of [-1, 1]) for (let i = 1; i < 9; i++) { const k = i / 9; list.push([s * (1.6 - k * 1.52), 1.44 + k * 1.3 - abs(sin(i / 3 * PI)) * .04, 1.4]); }
    list.push([0, 2.8, 1.4]); bulbs(h, list);
    // The big tree: bulbs wound round its crown, glass baubles, a star.
    const td = P.tree, tg = w.spot(td, toward(td, P.fire)), crown = [[0, 4.9, 0, 1.7], [1.6, 4.25, .2, 1.3], [-1.6, 4.3, -.2, 1.35], [.4, 4.4, 1.4, 1.15], [-.5, 4.5, -1.4, 1.25], [.1, 6, .1, 1.15], [1.1, 5.3, -.8, 1], [-1, 5.4, .8, 1]];
    const on = (i, k, lift, out) => { const [x, y, z, r] = crown[i % crown.length], a = i * 2.399 + k, e = .15 + ((i * .618) % 1) * .75 - lift; return [x + cos(a) * cos(e) * r * out, y + sin(e) * r * out, z + sin(a) * cos(e) * r * out]; };
    bulbs(tg, Array.from({ length: w.level > 1 ? 64 : 40 }, (_, i) => on(i, 0, 0, 1.12)), .085, .75);
    w.solid(tg, [as(S.GLOSS, Array.from({ length: 18 }, (_, i) => { const [x, y, z] = on(i + 7, 1.3, .55, 1.1); return [put(new T.SphereGeometry(.15, 18, 14), ['#d8322f', '#f5b921', '#2458c8', '#e8e6f0', '#1d8a50', '#b65cff'][i % 6], x, y - .14, z), put(new T.CylinderGeometry(.03, .03, .05, 10), '#c9c9d4', x, y - .01, z)]; }))], { shadow: false });
    const star = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * PI * 2 + PI / 2, r = i % 2 ? .17 : .4; star[i ? 'lineTo' : 'moveTo'](cos(a) * r, sin(a) * r); }
    const sg = new T.Group(); sg.position.set(.1, 7.5, .1); tg.add(sg); w.solid(sg, [put(new T.ExtrudeGeometry(star, { depth: .08, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 }), '#ffd45a', 0, 0, -.04)], { lit: true });
    const sh = w.halo('#ffd45a', 3.4, .5 + glow * .5); sg.add(sh); w.ticks.push(t => { if (!REDUCED.matches) sg.rotation.y = t * .5; sh.material.opacity = (.3 + glow * .3) * (.85 + .15 * sin(t * 2.3)) + Beat.hit * Beat.level * .2; });
  },
  // A snowman just off the record, between two paths, looking at the dancers.
  snowman(w) {
    let d = null, best = -1; for (let i = 0; i < 48; i++) { const q = near(POLE, new V3(0, 0, 1), cos(i / 48 * PI * 2) * 6, sin(i / 48 * PI * 2) * 6), k = min(away(q), ...w.solids.map(([c, r]) => dist(c, q) - r - .6)); if (k > best) { best = k; d = q; } }
    w.snowman = d; const g = w.spot(d, toward(d, POLE)), white = '#f4f7fc'; w.solids.push([d, .5]);
    w.solid(g, [as(S.MATTE, put(new T.SphereGeometry(.46, 32, 24), white, 0, .38, 0), put(new T.SphereGeometry(.34, 30, 22), white, 0, 1.02, 0), put(new T.SphereGeometry(.25, 28, 20), white, 0, 1.5, 0), put(new T.ConeGeometry(.045, .26, 14), '#f0762a', 0, 1.5, .34, 1, 1, 1, PI / 2)),
      as(S.GLOSS, [[-.09, 1.58, .21], [.09, 1.58, .21], ...[0, 1, 2].map(i => [0, 1.18 - i * .13, .33 - abs(i - 1) * .015]), ...[-2, -1, 0, 1, 2].map(i => [i * .055, 1.42 - abs(i) * .012 + i * i * .006, .225])].map(([x, y, z], i) => put(new T.SphereGeometry(i < 2 ? .032 : i < 5 ? .036 : .018, 12, 10), '#1d1c22', x, y, z)),
        put(new T.CylinderGeometry(.24, .24, .03, 32), '#2c2a3c', 0, 1.72, 0), put(new T.CylinderGeometry(.16, .17, .28, 32), '#2c2a3c', 0, 1.87, 0), put(new T.CylinderGeometry(.172, .172, .05, 32), '#d8322f', 0, 1.76, 0)),
      as(S.KNIT, put(new T.TorusGeometry(.22, .06, 12, 32), '#d8322f', 0, 1.3, 0, 1, 1, 1, PI / 2), put(rbox(.12, .34, .04, .02), '#d8322f', .12, 1.12, .2, 1, 1, 1, .15, 0, .12)),
      as(S.BARK, [-1, 1].map(s => put(new T.CylinderGeometry(.015, .025, .62, 8), '#6a4430', s * .52, 1.14, 0, 1, 1, 1, 0, 0, -s * 1.05)))]);
    const body = g.children[g.children.length - 1]; w.ticks.push(() => { const k = Beat.hit * Beat.level * (REDUCED.matches ? 0 : .035); body.scale.set(1 + k * .4, 1 - k, 1 + k * .4); });
  },

  /* ---- Snowballs (planet.js passes keys, buttons and others' throws on) ---- */
  open(pl) { this.pl = pl; this.balls = []; this.hits = 0; this.next = 0; this.geo = null; },
  shut() { clearTimeout(this.splatT); clearTimeout(this.hitsT); if (this.geo) this.geo.dispose(); this.geo = null; this.balls = []; this.pl = null; },
  // Whoever's ahead (within reach and roughly where one faces) gets it; otherwise it lands a few steps away.
  target(m) { let to = null, best = .62; for (const p of this.pl.people.values()) { if (p.mine) continue; const k = dist(p.d, m.d); if (k > 12 || k < .4) continue; const a = Math.acos(Math.max(-1, Math.min(1, m.f.dot(toward(m.d, p.d))))) + k * .01; if (a < best) { best = a; to = p; } } return to; },
  throw() {
    const pl = this.pl, m = pl && pl.me, now = performance.now(); if (!m || !pl.w || !pl.w.winter || now < this.next || AX.Games && AX.Games.at) return; this.next = now + 450;
    if (m.seat >= 0 || m.act === 'sit') pl.stand(); if (m.act === 'fish') m.act = 'idle';
    const to = this.target(m); if (to) { m.f.copy(toward(m.d, to.d)); if (m.gf) m.gf.copy(m.f); }
    this.fly(m, to ? to.user : null); pl.events.push(to ? { k: 'snow', to: to.user } : { k: 'snow' }); pl.poke();
    if (!store.get('axdio_planet_snowball')) { store.set('axdio_planet_snowball', '1'); pl.live('Face someone and throw again: it finds them'); }
  },
  // Somebody else threw one.
  seen(p, e) { if (p && !p.mine) this.fly(p, e.to); },
  fly(p, to) {
    const pl = this.pl, w = pl.w; if (!this.geo) this.geo = merge([put(new T.IcosahedronGeometry(.085, 2), '#f6f9ff')], S.MATTE);
    const o = new T.Mesh(this.geo, G.clean); o.castShadow = true; w.scene.add(o);
    const from = p.av.group.position.clone().addScaledVector(p.d, 1.55).addScaledVector(V.crossVectors(p.d, p.f).normalize(), -.25), q = to && pl.people.get(to), land = near(p.d, p.f, 0, 6.5);
    const far = q ? dist(p.d, q.d) : 6.5; this.balls.push({ o, p, to: q ? to : null, from, land, t0: performance.now(), long: (.3 + far / 15) * 1000, high: .5 + far * .09 });
    pl.Sound.play(520, .16, .3 * pl.loud(p.d), 'sine', 260);
  },
  // No snow in Splat Arena, which is drawn with the same paint.
  hush() { share.snow.value = 0; },
  tick(dt, now) {
    const pl = this.pl, w = pl && pl.w; if (!w) return; share.snow.value = w.winter ? 1 : 0; if (!this.balls.length) return;
    this.balls = this.balls.filter(b => {
      const u = min(1, (now - b.t0) / b.long), q = b.to && pl.people.get(b.to), end = q ? V2.copy(q.av.group.position).addScaledVector(q.d, .95) : V2.copy(b.land).multiplyScalar(R + height(b.land) + .06);
      // The thrower's arm swings over.
      if (u < .45 && pl.people.get(b.p.user) === b.p) { const k = u / .45; b.p.av.limbs.ar.rotation.x += -2.6 * sin(k * PI) * (1 - k * .3); }
      b.o.position.copy(b.from).lerp(end, u).addScaledVector(V.copy(b.o.position).normalize(), sin(u * PI) * b.high); if (!REDUCED.matches) b.o.rotation.set(u * 9, u * 7, 0);
      if (u < 1) return true;
      b.o.removeFromParent(); w.burst(end.clone(), q ? 30 : 18, ['#ffffff', '#e4f0ff', '#cfe4ff'], q ? 2.4 : 1.6, .7, 5); const v = pl.loud(b.p.d);
      pl.Sound.play(q ? 150 : 120, .22, .55 * v, 'triangle', 60);
      if (q) { q.snowT = now; if (q.mine) this.hit(b.p); else if (b.p.mine) this.score(q); }
      return false;
    });
  },
  // Hit: a splash of snow on the screen for a moment.
  hit(by) {
    const pl = this.pl, el = pl.el; haptic(35); pl.live(`${Party.nameOf(by.user)} hit you with a snowball`);
    let s = el.querySelector('.pl-splat'); if (!s) { s = document.createElement('div'); s.className = 'pl-splat'; s.setAttribute('aria-hidden', 'true'); el.appendChild(s); }
    s.style.setProperty('--x', `${15 + random() * 70}%`); s.style.setProperty('--y', `${20 + random() * 55}%`); s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); clearTimeout(this.splatT); this.splatT = setTimeout(() => s.classList.remove('on'), 1700);
  },
  score(q) {
    const el = this.pl.el; this.hits++; let c = el.querySelector('.pl-snowhits'); if (!c) { c = document.createElement('span'); c.className = 'pl-gold pl-snowhits'; el.querySelector('.pl-gold').after(c); }
    c.hidden = false; c.textContent = `❄ ${this.hits} ${this.hits === 1 ? 'hit' : 'hits'}`; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); clearTimeout(this.hitsT); this.hitsT = setTimeout(() => { c.hidden = true; }, 4000); this.pl.live(`You hit ${Party.nameOf(q.user)}`);
  },
};

const css = `
#planet .pl-splat { position: absolute; inset: 0; pointer-events: none; opacity: 0; z-index: 3; background: radial-gradient(circle at calc(var(--x) + 9%) calc(var(--y) - 7%), #f8fbff 0 3%, rgba(248,251,255,0) 4.2%), radial-gradient(circle at calc(var(--x) - 8%) calc(var(--y) + 6%), #f8fbff 0 2.2%, rgba(248,251,255,0) 3.3%), radial-gradient(circle at calc(var(--x) + 4%) calc(var(--y) + 10%), #f4f8ff 0 1.4%, rgba(248,251,255,0) 2.4%), radial-gradient(ellipse 13% 11% at var(--x) var(--y), #fbfdff 0 62%, rgba(232,241,255,.9) 80%, rgba(225,236,255,0) 100%); }
#planet .pl-splat.on { animation: pl-splat 1.7s ease-in forwards; }
@keyframes pl-splat { 0% { opacity: 0; transform: scale(.7); } 8% { opacity: 1; transform: scale(1); } 55% { opacity: .9; transform: translateY(1.5%); } 100% { opacity: 0; transform: translateY(5%); } }
#planet .pl-snowhits { background: #e8f2ff; color: #23406e; } #planet .pl-snowhits.on { animation: pl-pop .34s cubic-bezier(.3,1.6,.5,1); }
@media (prefers-reduced-motion: reduce) { #planet .pl-splat.on { animation: pl-splat-still 1.7s step-end forwards; } @keyframes pl-splat-still { 0% { opacity: .9; } 100% { opacity: 0; } } #planet .pl-snowhits.on { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Winter = Winter;
})();
