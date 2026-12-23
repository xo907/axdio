/* Axdio — Winter on the party planet (loaded by party.js after fishing.js, before planet.js).
   From the first of December to the sixth of January snow falls, and lies on the roofs, the trees and the grass. Lights
   hang along the house and in the big tree, with a star on top, and a snowman stands by the record. G (or the snowball
   button) throws a snowball: at whoever is in front, if anyone is. The others see it through an event of
   /api/party/<id>/world ("snow", and whom it's for). Six presents are hidden every day, in the same places for the whole
   party; they jingle when you're near. Opened ones are kept in this browser, and some hold a winter hat for the avatar. Everyone leaves footprints that the
   snow fills in again, and a white hare hops about (each browser has its own): pet it and it follows you. Turned off in the help panel, it's an ordinary planet again. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Winter) return;
const { REDUCED, haptic, esc } = AX, { S, share, merge, put, as, rbox } = G;
const { near, toward, tangent, dist, height, away, face, Beat, P, R, POLE, DISC } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, random } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const BULBS = ['#ff4f5e', '#ffd166', '#4fd08a', '#5fa8ff', '#ff8fd0', '#fff2c8'];
const V = new V3(), V2 = new V3(), BOX = 22;
// three.js's MultiplyBlending (the copy here leaves the name out).
const MULTIPLY = T.MultiplyBlending || 4, PRINT_LIFE = 40, GIFTS = 6, WRAP = [['#d8322f', '#ffd45a'], ['#2458c8', '#f4f7fc'], ['#1d8a50', '#ff5a6e'], ['#8a4fd8', '#ffd45a'], ['#f5b921', '#d8322f'], ['#f4f7fc', '#2fae7a'], ['#ff7fbf', '#ffffff']];
// Presents opened in all → the hat (avatar.js's number) inside. Past these, a surprise.
const HATS = [[1, 10, 'Bobble hat'], [3, 11, 'Santa hat'], [6, 13, 'Earmuffs'], [10, 12, 'Antlers']];
const TREATS = ['Fireworks!', 'A bunch of flowers', 'Golden glitter', 'A little tune'];
// What's been opened: today's presents (days in UTC, so the whole party shares them), how many ever, the hats found.
const Gifts = {
  day: () => floor(Date.now() / 864e5),
  get() {
    let g = null; try { g = JSON.parse(store.get('axdio_planet_gifts')); } catch (e) { /* none yet */ } g = g && typeof g === 'object' ? g : {};
    if (g.d !== this.day() || !Array.isArray(g.got)) { g.d = this.day(); g.got = []; } g.n = Number.isInteger(g.n) ? g.n : 0; if (!Array.isArray(g.hats)) g.hats = []; return g;
  },
  put(g) { store.set('axdio_planet_gifts', JSON.stringify(g)); },
};
const giftPic = (a = '#d8322f', b = '#ffd45a') => `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="19" width="34" height="24" rx="3" fill="${a}"/><rect x="4" y="13" width="40" height="9" rx="2.5" fill="${a}"/><path d="M4 18h40v4H4z" fill="#000" opacity=".12"/><rect x="21" y="13" width="6" height="30" fill="${b}"/><path d="M24 13c-4-9-15-8-12-2 2 3 8 3 12 2zm0 0c4-9 15-8 12-2-2 3-8 3-12 2z" fill="none" stroke="${b}" stroke-width="3.2" stroke-linejoin="round"/></svg>`;

const Winter = {
  // Is it the season? window.AXSeason ('winter' or '') stands in for the calendar in tests.
  season() { if (window.AXSeason != null) return window.AXSeason === 'winter'; const n = new Date(); return n.getMonth() === 11 || n.getMonth() === 0 && n.getDate() <= 6; },
  on() { return this.season() && store.get('axdio_planet_snow') !== '0'; },
  set(on) { store.set('axdio_planet_snow', on ? '1' : '0'); },

  /* ---- The world in winter (world.js calls this while it builds) ---- */
  build(w) {
    share.snow.value = 1; w.trash.push({ dispose: () => { share.snow.value = 0; } }); w.winter = true;
    this.fall(w); this.lights(w); this.snowman(w); this.gifts(w); this.prints(w); this.hare(w);
  },
  // Footprints: whoever walks leaves a trail pressed into the snow, which the falling snow fills in again in a while.
  // One mesh for all of them, the oldest making room for new ones; each darkens the snow under it a little.
  prints(w) {
    const n = w.level > 2 ? 420 : w.level > 1 ? 280 : 150, geo = new T.PlaneGeometry(.19, .34).rotateX(-PI / 2), born = new Float32Array(n).fill(-1e4), side = new Float32Array(n);
    geo.setAttribute('aT', new T.InstancedBufferAttribute(born, 1)); geo.setAttribute('aS', new T.InstancedBufferAttribute(side, 1));
    const night = w.hour.stars ? 1 : 0, m = new T.ShaderMaterial({ uniforms: { uT: share.time, uTint: { value: new T.Color(night ? '#a3acd0' : '#bcc6e2') } }, transparent: true, depthWrite: false, blending: MULTIPLY, premultipliedAlpha: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `attribute float aT, aS; uniform float uT; varying vec2 vU; varying float vA, vS;
        void main(){ vU = uv * 2. - 1.; vS = aS; float age = uT - aT; vA = age < 0. ? 0. : (1. - smoothstep(${(PRINT_LIFE * .35).toFixed(1)}, ${PRINT_LIFE.toFixed(1)}, age)) * min(1., age * 6. + .5);
          vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); vA *= 1. - smoothstep(16., 30., -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uTint; varying vec2 vU; varying float vA, vS;
        void main(){ if (vA < .004) discard; float a = abs(vS), boot = step(a, 1.5); vec2 q = vec2(vU.x - sign(vS) * boot * .1 * vU.y, vU.y);
          float toe = length(vec2(q.x / .82, (q.y - .3) / .66)), heel = length(vec2(q.x / .66, (q.y + .6) / .36)), d = boot > .5 ? min(toe, heel) : a < 2.5 ? length(q / .62) : length(vec2(q.x / .5, q.y / .95));
          float k = smoothstep(1., .72, d) * mix(.85, .78 + .22 * smoothstep(-.3, .3, sin(q.y * 34.)), boot) * vA;
          gl_FragColor = vec4(mix(vec3(1.), uTint, k), 1.); }` });
    const mesh = new T.InstancedMesh(geo, m, n); mesh.frustumCulled = false; mesh.renderOrder = 3; const o = new T.Object3D(), zero = new T.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero); w.scene.add(mesh); let next = 0;
    w.prints = {
      // A print at d, pointing along f, of the left (-1) or right (1) foot; sideways from the middle by `off`.
      // s = ±2 is a small round paw, ±3 a hare's long hind foot.
      add(d, f, s, y, off = .11, k = 1) {
        const i = next; next = (next + 1) % n; V.crossVectors(d, f).normalize(); o.position.copy(d).multiplyScalar(y + .012).addScaledVector(V, -Math.sign(s) * off); face(o.quaternion, d, f); o.scale.setScalar(k * (.92 + random() * .12)); o.updateMatrix();
        // Only what changed goes to the graphics card.
        mesh.setMatrixAt(i, o.matrix); born[i] = share.time.value; side[i] = s; const { aT, aS } = geo.attributes, im = mesh.instanceMatrix;
        im.addUpdateRange(i * 16, 16); aT.addUpdateRange(i, 1); aS.addUpdateRange(i, 1); im.needsUpdate = aT.needsUpdate = aS.needsUpdate = true;
      },
    };
  },
  // Today's presents: away from paths' middles, the pond and each other; the same for everyone in the party.
  gifts(w) {
    let s = ((w.seed || 7) * 7919 + Gifts.day() * 104729) % 2147483646 + 1; const r = () => (s = s * 16807 % 2147483647) / 2147483647, got = Gifts.get().got;
    w.gifts = []; const glow = w.hour.glow;
    for (let i = 0; i < 600 && w.gifts.length < GIFTS; i++) {
      const d = new V3(r() - .5, r() - .5, r() - .5).normalize(), n = w.gifts.length, [a, b] = WRAP[floor(r() * WRAP.length)], k = .8 + r() * .38, turn = r() * PI * 2;
      if (dist(d, POLE) < 7 || dist(d, P.pond) < 4.6 || w.solids.some(([c, x]) => dist(c, d) < x + 1.4) || w.gifts.some(e => dist(e.d, d) < 6.5) || (w.snowman && dist(w.snowman, d) < 2)) continue;
      const g = w.spot(d, tangent(new V3(cos(turn), sin(turn), cos(turn * 3)), d)), box = new T.Group(), lid = new T.Group(); g.add(box); box.add(lid); box.scale.setScalar(k); lid.position.y = .34;
      w.solid(box, [as(S.WEAVE, put(rbox(.44, .32, .44, .035), a, 0, .16, 0)), as(S.GLOSS, put(rbox(.1, .325, .446, .02), b, 0, .16, 0), put(rbox(.446, .325, .1, .02), b, 0, .16, 0))], { clean: true });
      w.solid(lid, [as(S.WEAVE, put(rbox(.48, .1, .48, .035), a, 0, 0, 0)), as(S.GLOSS, put(rbox(.11, .106, .486, .02), b, 0, 0, 0), put(rbox(.486, .106, .11, .02), b, 0, 0, 0), [-1, 1].map(x => put(new T.TorusGeometry(.075, .026, 10, 22), b, x * .08, .1, 0, 1, 1, .55, 0, 0, x * .5)), put(new T.SphereGeometry(.04, 14, 10), b, 0, .07, 0), [-1, 1].map(x => put(rbox(.05, .012, .17, .005), b, x * .06, .056, .08, 1, 1, 1, 0, x * .5, 0)))], { clean: true });
      const h = w.halo(b === '#ffffff' || b === '#f4f7fc' ? a : b, 1.5, .18 + glow * .5); h.position.y = .3; g.add(h);
      const e = { i: n, d, g, box, lid, h, a, b, k, got: got.includes(n), t0: 0 }; g.visible = !e.got; w.gifts.push(e); w.solids.push([d, .3]);
      const ph = r() * 9;
      w.ticks.push(t => {
        if (!g.visible) return;
        if (e.t0) { const u = min(1, (performance.now() - e.t0) / 900); lid.position.y = .34 + u * 1.3; lid.rotation.set(u * 2.2, u * 4, u * .6); lid.scale.setScalar(1 - u * u); box.scale.setScalar(k * (1 - max(0, u - .5) * 2)); if (u >= 1) g.visible = false; return; }
        // Something inside wants out: a wiggle every few seconds, more when someone's near.
        const q = (t + ph) % (e.near ? 1.6 : 4.5), on = !REDUCED.matches && q < .5, x = on ? sin(q * PI * 2 / .5 * 2) * (e.near ? .14 : .08) : 0;
        box.rotation.set(0, 0, x); box.position.y = on ? abs(sin(q * PI / .5)) * (e.near ? .09 : .04) : 0; lid.position.y = .34 + (on ? abs(x) * .3 : 0); h.material.opacity = (.1 + glow * .3) * (1 + (e.near ? .6 : 0)) + Beat.hit * Beat.level * .08;
      });
    }
  },
  // A snow hare: hops about leaving its tracks, bolts from anyone running at it, and lets you pet it if you come quietly.
  // Then it follows you for a while. Each browser has its own (it isn't shared with the party).
  hare(w) {
    const ok = d => dist(d, POLE) > DISC + 1.6 && dist(d, P.pond) > 4.8 && !w.solids.some(([c, r]) => dist(c, d) < r + .45);
    let d = null; for (let i = 0; i < 200 && !d; i++) { const q = new V3(random() - .5, random() - .5, random() - .5).normalize(); if (ok(q) && dist(q, POLE) < 22) d = q; } if (!d) return;
    const g = new T.Group(), ears = new T.Group(), fur = '#f3f5fb', tip = '#34303c'; w.scene.add(g); g.add(ears); ears.position.set(0, .45, .17);
    w.solid(g, [as(S.FUR, put(new T.SphereGeometry(.2, 24, 18), fur, 0, .19, -.03, 1, .85, 1.3), [-1, 1].map(x => put(new T.SphereGeometry(.14, 18, 14), fur, x * .1, .14, -.12, .9, 1, 1.15)), put(new T.SphereGeometry(.125, 22, 16), fur, 0, .37, .2, 1, .95, 1.15), put(new T.SphereGeometry(.065, 14, 10), '#ffffff', 0, .24, -.3),
        [-1, 1].map(x => put(new T.SphereGeometry(.045, 12, 10), fur, x * .065, .04, .14, 1, .7, 1.7)), [-1, 1].map(x => put(new T.SphereGeometry(.06, 12, 10), fur, x * .13, .05, -.13, .9, .6, 1.9))),
      as(S.GLOSS, [-1, 1].map(x => put(new T.SphereGeometry(.024, 12, 10), '#1d1c22', x * .078, .405, .285)), put(new T.SphereGeometry(.02, 10, 8), '#e98aa6', 0, .37, .335))], { clean: true });
    w.solid(ears, [as(S.FUR, [-1, 1].map(x => [put(new T.SphereGeometry(.048, 14, 12), fur, x * .045, .13, -.02, 1, 3.4, .55, -.25, 0, -x * .16), put(new T.SphereGeometry(.036, 12, 10), tip, x * .07, .255, -.058, 1, 1.5, .6, -.25, 0, -x * .16)]))], { clean: true });
    const H = w.hare = { d, f: tangent(new V3(1, 0, 0), d.clone()), g, ears, st: 'sit', t: 2, hop: null, gap: 0, to: null, friend: 0, ok };
    w.ticks.push((t, dt) => this.hop(H, t, dt));
  },
  hop(H, t, dt) {
    const pl = this.pl, w = pl && pl.w, m = pl && pl.me; if (!m || !w) return; const k = dist(m.d, H.d), now = performance.now();
    if (H.friend && now > H.friend || H.friend && k > 20) { H.friend = 0; H.st = 'sit'; H.t = 2; }
    if (!H.friend && H.st !== 'flee' && (k < 3.6 && m.speed > 5.6 || k < 2.4 && m.z > .5 || k < .7 && m.speed > .5)) this.scare(H, m.d);
    if (H.hop) {
      const h = H.hop; h.u = min(1, h.u + dt / h.long); H.d.copy(h.from).lerp(h.to, h.u).normalize(); const up = sin(h.u * PI);
      H.y = up * h.high; H.g.scale.set(1, 1 - up * .08 + (h.u > .85 ? (h.u - .85) * -.6 : 0), 1 + up * .22);
      if (h.u >= 1) { H.hop = null; H.y = 0; H.g.scale.setScalar(1); this.tracks(H, w); H.gap = H.st === 'flee' || H.friend ? .03 : .12 + random() * .3; }
    } else if ((H.gap -= dt) <= 0) {
      if (H.friend) { H.to = near(m.d, m.f, 0, -1.2); if (dist(H.d, H.to) > 1.5) this.leap(H, true); else { H.f.lerp(toward(H.d, m.d), min(1, dt * 4)); tangent(H.f, H.d); } }
      else if (H.st === 'sit') { if (k < 6) { H.f.lerp(toward(H.d, m.d), min(1, dt * 1.5)); tangent(H.f, H.d); } if ((H.t -= dt) < 0) { const a = (random() - .5) * 2.4, f = H.f.clone().applyAxisAngle(H.d, a); H.to = near(H.d, f, 0, 3 + random() * 4); H.st = 'hop'; } }
      else if (dist(H.d, H.to) < .45) { H.st = 'sit'; H.t = 2 + random() * 5; }
      else this.leap(H, H.st === 'flee');
    }
    // Ears turn now and then; the nose twitches with the beat.
    const e = H.ears, q = (t * .7 + H.d.x * 9) % 5; e.rotation.set(H.hop ? .5 * sin(H.hop.u * PI) : REDUCED.matches ? 0 : q < .3 ? sin(q / .3 * PI) * .3 : 0, 0, 0);
    if (dist(H.d, m.d) < 30) { H.g.position.copy(H.d).multiplyScalar(R + height(H.d) + (H.y || 0)); face(H.g.quaternion, H.d, H.f); }
  },
  // One hop along the way to H.to, round whatever stands in the way.
  leap(H, fast) {
    const want = toward(H.d, H.to), len = fast ? (H.friend && dist(H.d, H.to) > 3 ? 1.3 : .85) : .5; let dir = null;
    for (const a of [0, .5, -.5, 1, -1, 1.6, -1.6]) { const f = want.clone().applyAxisAngle(H.d, a), to = near(H.d, f, 0, len); const free = dist(to, P.pond) > 4.3 && dist(to, POLE) > DISC + .3 && !this.pl.w.solids.some(([c, r]) => dist(c, to) < r + .2); if (H.ok(to) || free && (H.friend || dist(to, POLE) > dist(H.d, POLE))) { dir = f; break; } }
    if (!dir) { H.st = 'sit'; H.t = .5; H.to = null; return; }
    H.f.copy(dir); H.hop = { from: H.d.clone(), to: near(H.d, dir, 0, len), u: 0, long: fast ? .26 : .36, high: fast ? .3 : .2 };
  },
  // Away from `from`, quick, somewhere it can be.
  scare(H, from) {
    if (H.friend) return; const away = toward(H.d, from).negate(); let to = null;
    for (const a of [0, .6, -.6, 1.2, -1.2, 2, -2]) { const q = near(H.d, away.clone().applyAxisAngle(H.d, a), 0, 6 + random() * 3); if (H.ok(q)) { to = q; break; } }
    if (!to) return; H.to = to; H.st = 'flee'; H.gap = 0;
  },
  // Hare tracks: the long hind feet side by side ahead of the two small front paws, one behind the other.
  tracks(H, w) {
    if (!w.prints || dist(H.d, POLE) < DISC + .3 || dist(H.d, P.pond) < 4.3) return; const y = R + height(H.d), f = H.f;
    for (const s of [-3, 3]) w.prints.add(V2.copy(H.d).addScaledVector(f, .13 / R).normalize(), f, s, y, .07, .55);
    w.prints.add(V2.copy(H.d).addScaledVector(f, -.08 / R).normalize(), f, 2, y, .015, .32); w.prints.add(V2.copy(H.d).addScaledVector(f, -.2 / R).normalize(), f, -2, y, .015, .32);
  },
  pet() {
    const pl = this.pl, w = pl && pl.w, m = pl && pl.me, H = w && w.hare; if (!H || !m) return;
    H.friend = performance.now() + 60000; H.st = 'sit'; H.hop = null; H.f.copy(toward(H.d, m.d)); m.f.copy(toward(m.d, H.d)); if (m.gf) m.gf.copy(m.f);
    w.burst(H.g.position.clone().addScaledVector(H.d, .5), 26, ['#ff8fb8', '#ffd1e1', '#ffffff'], 1.6, .9, -1); pl.Sound.chord([1318.5, 1568, 2093], .05, .25); haptic(15);
    const n = (+store.get('axdio_planet_hare') || 0) + 1; store.set('axdio_planet_hare', String(n)); pl.live(n === 1 ? 'The hare likes you. It follows you for a while' : 'The hare follows you');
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
  open(pl) { this.pl = pl; this.balls = []; this.hits = 0; this.next = 0; this.geo = null; this.bell = 0; const n = Gifts.get().got.length; if (n && pl.w && pl.w.winter) this.chip(n); },
  shut() { clearTimeout(this.splatT); clearTimeout(this.hitsT); clearTimeout(this.cardT); if (this.geo) this.geo.dispose(); this.geo = null; this.balls = []; this.pl = null; },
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
  /* ---- Presents ---- */
  Gifts, HATS,
  // Is a winter hat found here? (The avatar maker shows only those, and whatever one wears.)
  has(key, i) { return key === 'hat' && Gifts.get().hats.includes(i); },
  locked(key) { return key === 'hat' ? HATS.filter(([, h]) => !Gifts.get().hats.includes(h)).length : 0; },
  // For planet.js's prompt: the nearest present in reach.
  ask(m) {
    const w = this.pl && this.pl.w; if (!w || !w.gifts || m.seat >= 0 || m.z > .6) return null; let a = null;
    for (const e of w.gifts) { const k = dist(e.d, m.d); if (!e.got && k < 1.35 && (!a || k < a.k)) a = { gift: e, k, label: 'Open the present' }; }
    const H = w.hare, k = H ? dist(H.d, m.d) : 99; if (k < 1.5 && !H.hop && !H.friend && H.st !== 'flee' && (!a || k < a.k)) a = { hare: true, k, label: 'Pet the hare' }; return a;
  },
  unwrap(e) {
    const pl = this.pl, w = pl && pl.w, m = pl && pl.me; if (!w || !m || e.got) return; const g = Gifts.get(); e.got = true; e.t0 = performance.now();
    if (!g.got.includes(e.i)) { g.got.push(e.i); g.n++; } const hat = HATS.find(([n, h]) => g.n >= n && !g.hats.includes(h)); if (hat) g.hats.push(hat[1]); Gifts.put(g);
    m.f.copy(toward(m.d, e.d)); if (m.gf) m.gf.copy(m.f); m.cf.copy(m.f).applyAxisAngle(m.d, -.75); tangent(m.cf, m.d); pl.view.yaw = 0; pl.view.pitch = max(pl.view.pitch, .45); pl.act('cheer'); pl.events.push({ k: 'gift', g: e.i }); pl.poke(); haptic(hat ? 45 : 25);
    const at = e.g.position.clone().addScaledVector(e.d, .5), S2 = pl.Sound; w.burst(at, 46, [e.a, e.b, '#ffffff', '#ffd45a'], 3.4, 1.1, 3); S2.chord([783.99, 987.77, 1174.66, 1567.98], .06, .5);
    const all = g.got.length >= GIFTS, n = g.got.length; let what;
    if (hat) what = { title: `A ${hat[2]}!`, note: 'Wear it', hat: hat[1] };
    else { const i = floor(random() * TREATS.length); what = { title: TREATS[i] }; setTimeout(() => this.treat(i, e), 500); }
    if (all) { what.note = what.hat ? what.note : 'All six found today. More tomorrow'; setTimeout(() => { if (this.pl === pl && pl.w) pl.w.fireworks(m.d); }, 900); }
    this.card(what, e, n); this.chip(n); pl.live(`You opened a present: ${what.title.replace(/!$/, '')}. ${n} of ${GIFTS} today`);
  },
  treat(i, e) {
    const pl = this.pl, w = pl && pl.w, m = pl && pl.me; if (!w || !m) return; const at = m.av.group.position.clone().addScaledVector(m.d, 1.4);
    if (i === 0) w.fireworks(m.d);
    else if (i === 1) for (let k = 0; k < 14; k++) setTimeout(() => this.pl === pl && pl.w && w.bloom(m.d), k * 70);
    else if (i === 2) { w.burst(at, 90, ['#ffd45a', '#fff3c0', '#ffb43a'], 4.2, 1.6, 1.2); pl.Sound.chord([1046.5, 1318.5, 1568, 2093], .05, .3); }
    else [659.25, 659.25, 659.25, 0, 659.25, 659.25, 659.25, 0, 659.25, 783.99, 523.25, 587.33, 659.25].forEach((f, k) => f && setTimeout(() => this.pl === pl && pl.Sound.play(f, .45, .32, 'triangle'), k * 170));
  },
  // Somebody else opened one: their present bursts, wherever it was for them.
  // Somebody else opened one.
  opened(p, e) { if (!p || p.mine || !this.pl) return; const w = this.pl.w, q = w && w.gifts && w.gifts[e.g], c = q ? [q.a, q.b] : WRAP[e.g % WRAP.length]; if (!w) return; w.burst(p.av.group.position.clone().addScaledVector(p.d, 1), 34, [...c, '#ffffff'], 3, 1, 3); this.pl.Sound.chord([783.99, 987.77, 1174.66], .06, .4 * this.pl.loud(p.d)); this.pl.live(`${Party.nameOf(p.user)} opened a present`); },
  // A bell tinkles now and then from a present close by; it's louder the nearer it is.
  listen(now) {
    const pl = this.pl, w = pl.w, m = pl.me; if (!w.gifts || !m) return; let best = null, k = 99;
    for (const e of w.gifts) { const d = e.got ? 99 : dist(e.d, m.d); e.near = d < 4; if (d < k) { k = d; best = e; } }
    if (!best || k > 8 || now < this.bell) return; this.bell = now + 2300 + k * 250; const v = .05 + .2 * (1 - k / 8);
    [2093, 2637, 2349.3].forEach((f, i) => setTimeout(() => this.pl === pl && pl.Sound.play(f, .35, v, 'sine'), i * 90));
  },
  chip(n) {
    const el = this.pl.el; if (!el) return; let c = el.querySelector('.pl-gifts'); if (!c) { c = document.createElement('span'); c.className = 'pl-gold pl-gifts'; el.querySelector('.pl-gold').after(c); }
    c.hidden = false; c.textContent = `🎁 ${n}/${GIFTS}`; c.setAttribute('aria-label', `Presents today: ${n} of ${GIFTS}`); c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
  },
  card(what, e, n) {
    const el = this.pl.el; if (!el) return; let c = el.querySelector('.pl-gift'); if (!c) { c = document.createElement('button'); c.type = 'button'; c.className = 'pl-catch pl-gift'; el.appendChild(c); c.addEventListener('click', () => { const h = +c.dataset.hat; c.hidden = true; if (h) this.wear(h); }); }
    c.dataset.hat = what.hat || ''; c.setAttribute('aria-label', what.hat ? `${what.title} Wear it` : what.title);
    c.innerHTML = `${giftPic(e.a, e.b)}<span><b>${esc(what.title)}</b><small>${what.note ? `<em>${esc(what.note)}</em>` : `${n} of ${GIFTS} today`}</small></span>`;
    c.hidden = false; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); clearTimeout(this.cardT); this.cardT = setTimeout(() => { c.hidden = true; }, what.hat ? 9000 : 4200);
  },
  wear(h) {
    const pl = this.pl, AV = window.AXAvatar; if (!pl || !pl.me || !AV) return;
    pl.look = AV.clean({ ...pl.look, hat: h, ...(h === 11 || h === 12 ? { hatc: 1 } : h === 10 && !pl.look.hatc ? { hatc: 8 } : {}) }); pl.wear('hat'); pl.live('You put it on. Change it in Your avatar');
  },
  // No snow in Splat Arena, which is drawn with the same paint.
  hush() { share.snow.value = 0; },
  tick(dt, now) {
    const pl = this.pl, w = pl && pl.w; if (!w) return; share.snow.value = w.winter ? 1 : 0; if (w.gifts) this.listen(now); if (w.prints) this.steps(w); if (!this.balls.length) return;
    this.balls = this.balls.filter(b => {
      const u = min(1, (now - b.t0) / b.long), q = b.to && pl.people.get(b.to), end = q ? V2.copy(q.av.group.position).addScaledVector(q.d, .95) : V2.copy(b.land).multiplyScalar(R + height(b.land) + .06);
      // The thrower's arm swings over.
      if (u < .45 && pl.people.get(b.p.user) === b.p) { const k = u / .45; b.p.av.limbs.ar.rotation.x += -2.6 * sin(k * PI) * (1 - k * .3); }
      b.o.position.copy(b.from).lerp(end, u).addScaledVector(V.copy(b.o.position).normalize(), sin(u * PI) * b.high); if (!REDUCED.matches) b.o.rotation.set(u * 9, u * 7, 0);
      if (u < 1) return true;
      b.o.removeFromParent(); w.burst(end.clone(), q ? 30 : 18, ['#ffffff', '#e4f0ff', '#cfe4ff'], q ? 2.4 : 1.6, .7, 5); const v = pl.loud(b.p.d);
      pl.Sound.play(q ? 150 : 120, .22, .55 * v, 'triangle', 60);
      if (q) { q.snowT = now; if (q.mine) this.hit(b.p); else if (b.p.mine) this.score(q); }
      const H = w.hare; if (H && dist(H.d, V.copy(end).normalize()) < 3) this.scare(H, V);
      return false;
    });
  },
  // A print for each foot that comes down in the snow (not on the record, the stones, the jetty or in the water), two on landing.
  steps(w) {
    for (const p of this.pl.people.values()) {
      const z = p.z, was = p.zTop || 0; p.zTop = z > .04 ? max(was, z) : 0; if (p.seat >= 0 || p.wet || p.pad || p.z0 || dist(p.d, POLE) < DISC + .1 || abs(p.floor - R - height(p.d)) > .08) { p.foot = null; continue; }
      if (z > .04) continue;
      if (was > .3) { for (const s of [-1, 1]) w.prints.add(p.d, p.f, s, p.floor, .13); if (p.mine) this.crunch(.9); p.foot = null; continue; }
      if (p.speed < .4) { p.foot = null; continue; }
      const k = floor(p.stride / (PI / 2)); if (p.foot === k) continue; const first = p.foot == null; p.foot = k; if (first) continue;
      V2.copy(p.d).addScaledVector(p.f, .1 / R).normalize(); w.prints.add(V2, p.f, k % 2 ? 1 : -1, p.floor, .11); if (p.mine) this.crunch(min(1, p.speed / 4));
    }
  },
  // The snow squeaks a little underfoot (only one's own steps).
  crunch(v) {
    const S2 = this.pl.Sound, c = S2.ctx, lv = S2.level('planet') * v; if (!c || lv < .02 || c.state !== 'running') return;
    if (!this.noise || this.noise.sampleRate !== c.sampleRate) { const b = this.noise = c.createBuffer(1, c.sampleRate * .12 | 0, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (random() * 2 - 1) * (random() < .3 ? 1 : .35); }
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.playbackRate.value = .8 + random() * .4;
    f.type = 'bandpass'; f.frequency.value = 1400 + random() * 900; f.Q.value = .9; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.32 * lv, t + .012); g.gain.exponentialRampToValueAtTime(.001, t + .11);
    s.connect(f); f.connect(g); g.connect(S2.out); s.start(t); s.stop(t + .13);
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
#planet .pl-gifts { background: #d8322f; color: #fff; } #planet .pl-gifts.on { animation: pl-pop .34s cubic-bezier(.3,1.6,.5,1); }
#planet .pl-mk .pl-lock { margin: 8px 2px 0; font-size: 13px; opacity: .78; } #planet .pl-gift svg { width: 44px; height: 44px; } #planet .pl-gift em { color: #b91c1c; }
#planet .pl-snowhits { background: #e8f2ff; color: #23406e; } #planet .pl-snowhits.on { animation: pl-pop .34s cubic-bezier(.3,1.6,.5,1); }
@media (prefers-reduced-motion: reduce) { #planet .pl-splat.on { animation: pl-splat-still 1.7s step-end forwards; } @keyframes pl-splat-still { 0% { opacity: .9; } 100% { opacity: 0; } } #planet .pl-snowhits.on, #planet .pl-gifts.on { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Winter = Winter;
})();
