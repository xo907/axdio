/* Axdio — Birds on the party planet (loaded by party.js after stars.js, before planet.js).
   From dawn to dusk a few little birds peck about the grass: robins and blue tits in winter, sparrows and goldfinches
   the rest of the year. Run at them and they're off, up to the roof of the house, the bench, the tent or a mushroom,
   and back down a while later. Stand still and they hop closer; they bob along when the music's on. Scatter seeds (E)
   and they come for them, and if you keep still one may land on your head and ride along while you walk. Now and then
   a flock crosses the sky, or geese in a V. Each browser has its own birds (nothing is sent). At night they sleep. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Birds) return;
const { UI, REDUCED, haptic } = AX, { S, put, as, share } = G;
const { near, toward, tangent, dist, height, face, Beat, P, R, POLE, DISC, POND } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, random, sqrt } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const V = new V3(), V2 = new V3(), V4 = new V3(), Q = new T.Quaternion(), M4 = new T.Matrix4(), O = new T.Object3D(), SEEDS = 14, BIG = 1.6;
const KINDS = {
  robin: { name: 'robin', back: '#7d5b3f', head: '#7d5b3f', face: '#e5602f', breast: '#ea6a34', belly: '#f2e8da', wing: '#6c4c33', tail: '#5d4430', beak: '#2c2420', song: [2700, 4200], notes: [5, 8] },
  tit: { name: 'blue tit', back: '#8aa35a', head: '#3b80d6', face: '#f6f6f2', breast: '#f2cf3a', belly: '#f0d65a', wing: '#4a89d8', tail: '#3c70c4', beak: '#2a2a30', song: [4300, 5600], notes: [3, 4] },
  sparrow: { name: 'sparrow', back: '#8f6b47', head: '#7c7874', face: '#dccfbc', breast: '#cdbda6', belly: '#e6dccd', wing: '#7a5232', tail: '#6a4b31', beak: '#3a3030', song: [3200, 4400], notes: [2, 3] },
  finch: { name: 'goldfinch', back: '#c8a46c', head: '#2b2524', face: '#d8352a', breast: '#e9d9bf', belly: '#f4ece0', wing: '#f1c533', tail: '#2b2524', beak: '#ead6b8', song: [3600, 5400], notes: [6, 10] },
};
const floorAt = d => dist(d, POLE) < DISC ? R + .12 : R + height(d);
const ok = (w, d) => dist(d, P.pond) > POND + .7 && !w.solids.some(([c, r]) => dist(c, d) < r + .25);

const Birds = {
  /* ---- In the world (world.js calls this while it builds, after winter) ---- */
  build(w) {
    w.birds = null; if (w.hour.stars >= 1) return;
    const n = w.level > 2 ? 7 : w.level > 1 ? 6 : 4, kinds = w.winter ? ['robin', 'tit', 'robin', 'sparrow', 'tit', 'robin', 'sparrow'] : ['sparrow', 'finch', 'robin', 'tit', 'sparrow', 'finch', 'sparrow'];
    // Where they like to peck about: a few steps from each place, and out in the meadow.
    const patches = [];
    for (const k of ['house', 'fire', 'camp', 'games', 'wish', 'hop', 'tree']) { const c = P[k], f = toward(c, POLE); for (let i = 0; i < 40; i++) { const q = near(c, f, (random() - .5) * 7, (random() - .5) * 7); if (ok(w, q) && dist(q, c) > 2.4 && dist(q, POLE) > DISC + .6) { patches.push(q); break; } } }
    // Where they sit when they've flown up: places on things, in each thing's own frame.
    const frame = (d, f) => { const o = d.clone().multiplyScalar(R + height(d)), x = new V3().crossVectors(d, f).normalize(), z = tangent(f.clone(), d); return (a, b, c) => ({ p: o.clone().addScaledVector(x, a).addScaledVector(d, b).addScaledVector(z, c), x, z, d }); };
    const perches = [];
    { const f = toward(P.house, POLE), at = frame(P.house, f); perches.push([-1.05, -.75, -.45, -.15, .15, .45, .75, 1.05].map((z, i) => { const s = at(0, 2.81, z); s.f = i % 2 ? s.x.clone() : s.x.clone().negate(); return s; })); }
    { const hf = toward(P.house, POLE), bd = near(P.house, hf, 2.75, 1.5), at = frame(bd, toward(bd, POLE)); perches.push([-.6, -.2, .2, .6].map(x => { const s = at(x, .885, -.255); s.f = s.z.clone(); return s; })); }
    { const f = toward(P.camp, P.pond), at = frame(P.camp, f); perches.push([-1.1, -.75, -.4, -.05, .3].map((z, i) => { const s = at(0, 1.66, z); s.f = i % 2 ? s.x.clone() : s.x.clone().negate(); return s; })); }
    { const f = toward(P.hop, POLE); perches.push([[0, .8, 1], [-1.5, -.7, .8], [1.45, -.9, .88]].flatMap(([x, z, k]) => { const p = near(P.hop, f, x, z), at = frame(p, f); return [[-.18, 0], [.18, .05]].map(([a, b]) => { const s = at(a * k, 1.02 * k, b * k); s.f = s.z.clone().negate(); s.y0 = 1.02 * k; return s; }); })); }
    const list = [];
    for (let i = 0; i < n; i++) list.push(this.bird(w, KINDS[kinds[i]], i));
    const B = w.birds = { list, patches, perches, F: { st: 'ground', c: patches[0] || this.spot(w, P.fire, 2.5, 4) || P.fire.clone(), t: 25 + random() * 30 }, seeds: null, head: null };
    for (const b of list) { b.d = near(B.F.c, toward(B.F.c, POLE), (random() - .5) * 2.2, (random() - .5) * 2.2); if (!ok(w, b.d)) b.d.copy(B.F.c); b.p.copy(b.d).multiplyScalar(floorAt(b.d)); b.f = tangent(new V3(random() - .5, random() - .5, random() - .5), b.d.clone()); }
    this.crumbs(w, B); this.sky(w, B);
  },
  // A round little bird: body, head, face, beak, tail and legs in one mesh, the two wings on their own to flap.
  bird(w, k, i) {
    const g = new T.Group(), body = new T.Group(); g.add(body); g.scale.setScalar(BIG); w.scene.add(g);
    const o = { clean: true, shadow: w.level > 1 };
    w.solid(body, [as(S.FUR, put(new T.SphereGeometry(.085, 20, 14), k.back, 0, .15, -.01, 1, .92, 1.3), put(new T.SphereGeometry(.074, 18, 12), k.breast, 0, .138, .045, .96, .98, .95), put(new T.SphereGeometry(.066, 16, 12), k.belly, 0, .112, 0, .95, .8, 1.1),
        put(new T.SphereGeometry(.064, 18, 14), k.head, 0, .235, .075), put(new T.SphereGeometry(.05, 16, 12), k.face, 0, .222, .1, 1.05, .95, .9), put(new T.BoxGeometry(.085, .014, .14), k.tail, 0, .165, -.15, 1, 1, 1, .38, 0, 0)),
      as(S.GLOSS, [-1, 1].map(x => put(new T.SphereGeometry(.0135, 10, 8), '#121014', x * .042, .245, .118)), put(new T.ConeGeometry(.017, .055, 10), k.beak, 0, .228, .156, 1, 1, 1, PI / 2, 0, 0)),
      as(S.MATTE, [-1, 1].map(x => put(new T.CylinderGeometry(.006, .006, .09, 6), '#8a5a44', x * .026, .045, 0)))], o);
    const wings = [-1, 1].map(s => { const p = new T.Group(); p.position.set(s * .068, .17, .0); body.add(p); w.solid(p, [as(S.FUR, put(new T.SphereGeometry(.06, 14, 10), k.wing, s * .056, 0, -.025, 1, .2, 1.35))], o); p.rotation.z = -s * 1.4; return p; });
    return { k, g, body, wings, st: 'ground', p: new V3(), d: new V3(0, 1, 0), f: new V3(1, 0, 0), up: new V3(0, 1, 0), hop: null, gap: random(), fly: null, wait: 0, peck: 0, ph: random() * 9, i, look: 0 };
  },
  // Seeds on the ground: little grains, one mesh for all of them.
  crumbs(w, B) {
    const geo = new T.SphereGeometry(.04, 8, 6).scale(1, .6, 1.4), m = new T.MeshStandardMaterial({ color: '#d4a868', roughness: .8 }), mesh = new T.InstancedMesh(geo, m, SEEDS); mesh.frustumCulled = false; mesh.count = 0; w.scene.add(mesh); w.trash.push(geo, m);
    B.crumbMesh = mesh;
  },
  // A flock far off in the sky: flat birds whose wings bend in the vertex shader.
  sky(w, B) {
    if (REDUCED.matches) return; const N = w.level > 1 ? 22 : 12, s = .95;
    const L = [[-.05, .12], [-.5, .08], [-.05, -.1], [-.05, -.1], [-.5, .08], [-s, -.22]], pos = [0, 0, .42, -.07, 0, -.25, .07, 0, -.25];
    for (const sg of [1, -1]) for (const [x, z] of L) pos.push(x * sg, 0, z);
    const geo = new T.InstancedBufferGeometry(), p = new Float32Array(pos), aw = new Float32Array(p.length / 3); for (let i = 0; i < aw.length; i++) aw[i] = abs(p[i * 3]) / s;
    geo.setAttribute('position', new T.BufferAttribute(p, 3)); geo.setAttribute('aW', new T.BufferAttribute(aw, 1)); const ph = new Float32Array(N); for (let i = 0; i < N; i++) ph[i] = random(); geo.setAttribute('aP', new T.InstancedBufferAttribute(ph, 1));
    const h = w.hour, c = new T.Color(w.name === 'dusk' ? '#2a1f33' : w.name === 'dawn' ? '#3b3550' : '#36425a').lerp(new T.Color(h.sky[2]), .18);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { time: share.time, rate: { value: 8 }, c: { value: c }, a: { value: 0 } },
      vertexShader: 'attribute float aW, aP; uniform float time, rate; void main(){ vec3 p = position; float f = sin(time * rate * (.9 + aP * .25) + aP * 6.283); p.y += aW * aW * f * .6 + aW * .08; p.z -= aW * aW * abs(f) * .12; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.); }',
      fragmentShader: 'uniform vec3 c; uniform float a; void main(){ gl_FragColor = vec4(c, a); }' });
    const mesh = new T.InstancedMesh(geo, m, N); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 42; w.scene.add(mesh); w.trash.push(geo, m);
    B.flock = { mesh, m, N, on: null, next: 14 + random() * 14 };
  },

  /* ---- On the planet ---- */
  open(pl) { this.pl = pl; this.still = 0; this.song = 3 + random() * 3; this.ruffle = null; },
  shut() { this.pl = null; },
  B() { const w = this.pl && this.pl.w; return w && w.birds; },
  tick(dt, now) {
    const pl = this.pl, w = pl && pl.w, B = w && w.birds, m = pl && pl.me; if (!B || !m || AX.Arena && AX.Arena.on) return;
    const F = B.F, t = share.time.value, calm = m.speed < .3 && m.z < .05; this.still = calm ? this.still + dt : 0;
    // Who'd frighten them: anyone running close by, jumping near, or walking right into them (seeds make them bolder).
    let fright = null;
    if (F.st === 'ground') for (const p of pl.people.values()) {
      if (p.z0 || p.seat >= 0) continue; let k = 99; for (const b of B.list) if (b.st === 'ground' && !b.fly) k = min(k, dist(b.d, p.d));
      if (k < 4 && p.speed > 6 || k < 2.6 && p.z > .45 || k < (B.seeds ? .55 : 1.5) && p.speed > (B.seeds ? 3 : 1.5)) { fright = p; break; }
    }
    if (fright) this.scare(w, B, fright.d);
    // The flock moves on now and then; from a perch they come back down, near you if you're about and calm.
    F.t -= dt;
    if (F.t < 0 && !B.seeds) {
      if (F.st === 'perch' || random() < .55) { const nearMe = dist(F.c, m.d) < 14 && m.speed < 5 ? this.spot(w, m.d, 2.6, 4.5) : null; this.land(w, B, nearMe || B.patches[(random() * B.patches.length) | 0] || F.c); }
      else this.perch(w, B, null);
    }
    // Keep still and they come closer, a hop at a time.
    if (F.st === 'ground' && !B.seeds && this.still > 2.5 && (F.pull = (F.pull || 0) - dt) < 0) {
      F.pull = 1.4; const k = dist(F.c, m.d), to = toward(F.c, m.d); if (k > 2 && k < 11) { for (const r of [0, .6, -.6, 1.2, -1.2]) { const q = near(F.c, to.clone().applyAxisAngle(F.c, r), 0, min(.7, k - 1.9)); if (ok(w, q) && dist(q, m.d) < k) { F.c.copy(q); break; } } F.t = max(F.t, 12); }
    }
    // Seeds: eaten one by one; when they're gone the birds stay about.
    const sd = B.seeds; if (sd) { sd.t += dt; if (sd.t > 60 || !sd.list.some(c => c.on)) { B.seeds = null; B.crumbMesh.count = 0; F.t = 20 + random() * 20; } }
    // One may come to sit on your head if you've fed them and keep still.
    if (sd && sd.head && !B.head && this.still > 2.2 && sd.t > 3.5) { sd.head = false; const b = B.list.filter(b => b.st === 'ground' && !b.fly).sort((a, c) => (c.k.name === 'robin') - (a.k.name === 'robin') || dist(a.d, m.d) - dist(c.d, m.d))[0]; if (b) this.toHead(w, B, b); }
    for (const b of B.list) this.move(w, B, b, dt, t, m);
    this.sing(w, B, dt, m);
    this.flockTick(w, B, dt, t);
  },
  // A free spot between a and b steps away from d.
  spot(w, d, a, b) { const f = toward(d, POLE); for (let i = 0; i < 24; i++) { const q = near(d, f.clone().applyAxisAngle(d, random() * PI * 2), 0, a + random() * (b - a)); if (ok(w, q)) return q; } return null; },
  scare(w, B, from) {
    const ground = B.list.filter(b => b.st === 'ground' && !b.fly && b !== B.head); if (!ground.length) return;
    this.flutter(min(1, .3 + .7 * (1 - dist(from, this.pl.me.d) / 14)));
    if (random() < .65) this.perch(w, B, from); else { const away = toward(B.F.c, from).negate(); let q = null; for (const a of [0, .7, -.7, 1.4, -1.4]) { const c = near(B.F.c, away.clone().applyAxisAngle(B.F.c, a), 0, 8 + random() * 5); if (ok(w, c) && dist(c, POLE) > DISC) { q = c; break; } } if (q) this.land(w, B, q); else this.perch(w, B, from); }
    if (B.seeds) { B.seeds = null; B.crumbMesh.count = 0; }
  },
  // All of them fly up to one of the places to sit, away from `from`.
  perch(w, B, from) {
    const F = B.F, c = F.c, list = B.perches.filter(s => s.length).map(s => ({ s, k: dist(V.copy(s[0].p).normalize(), c) - (from ? min(6, dist(V, from)) * 2 : 0) + random() * 3 })).sort((a, b) => a.k - b.k);
    if (!list.length) return; const slots = list[0].s.slice().sort(() => random() - .5);
    F.st = 'perch'; F.t = 12 + random() * 16; F.c = V.copy(slots[0].p).normalize().clone();
    B.list.forEach((b, i) => { if (b === B.head) return; const s = slots[i % slots.length]; this.go(b, s.p.clone(), { st: 'perch', s }, i * .06 + random() * .2); });
  },
  // All of them down to the ground about d.
  land(w, B, d) {
    const F = B.F; F.st = 'ground'; F.c = d.clone(); F.t = 30 + random() * 40; const f = toward(d, POLE);
    B.list.forEach((b, i) => { if (b === B.head) return; let q = near(d, f.clone().applyAxisAngle(d, i * 2.4), 0, .2 + random() * 1.1); if (!ok(w, q)) q = d.clone(); this.go(b, q.clone().multiplyScalar(floorAt(q)), { st: 'ground', d: q }, .1 + i * .12 + random() * .5); });
  },
  // A flight from where the bird is to `to` (a point in the world), up in an arc.
  go(b, to, then, wait = 0) {
    const a = b.p.clone(), L = a.distanceTo(to), mid = a.clone().add(to).multiplyScalar(.5), up = V.copy(mid).normalize();
    const lift = then.st === 'head' ? .8 + L * .2 : min(5, 1 + L * .28), c = mid.addScaledVector(up, lift);
    b.fly = { a, c, e: to, u: 0, long: max(.6, (L + lift) / (then.st === 'head' ? 4 : 5.5)), then }; b.wait = wait; b.hop = null; b.peck = 0;
  },
  toHead(w, B, b) { this.go(b, this.headAt(this.pl.me), { st: 'head' }, 0); B.head = b; b.headT = 35 + random() * 45; },
  headAt(m) {
    const a = m.av, geo = a.limbs.head.geometry; if (!geo.boundingBox || geo !== this._hg) { geo.computeBoundingBox(); this._hg = geo; }
    a.group.updateMatrixWorld(true); return new V3(0, geo.boundingBox.max.y - .015, -.02).applyMatrix4(a.head.matrixWorld);
  },
  move(w, B, b, dt, t, m) {
    const k = b.k, still = REDUCED.matches, wl = b.wings[0], wr = b.wings[1], beat = Beat.hit * Beat.level * (still ? .3 : 1);
    let flap = 0, spread = 0;
    if (b.fly && (b.wait -= dt) <= 0) {
      const f = b.fly; if (f.then.st === 'head') f.e.copy(this.headAt(m));
      f.u = min(1, f.u + dt / f.long); const u = f.u, a = (1 - u) * (1 - u), c = 2 * u * (1 - u), e = u * u;
      V2.copy(b.p); b.p.set(0, 0, 0).addScaledVector(f.a, a).addScaledVector(f.c, c).addScaledVector(f.e, e); b.up.copy(b.p).normalize();
      V4.copy(b.p).sub(V2); if (V4.lengthSq() > 1e-9) { b.f.copy(V4); tangent(b.f, b.up); }
      flap = u < .85 ? 1 : .5; spread = 1; b.body.rotation.x = -.25 * (1 - u) + (u > .85 ? -.3 : 0);
      if (u >= 1) {
        b.fly = null; const th = f.then; b.st = th.st; b.body.rotation.x = 0;
        if (th.st === 'ground') { b.d.copy(th.d); b.gap = .3 + random(); }
        else if (th.st === 'perch') { b.s = th.s; b.f.copy(th.s.f); b.d.copy(b.p).normalize(); }
        else if (th.st === 'head') this.onHead(b);
      }
    } else if (b.fly) { /* waiting its turn to take off */ }
    else if (b.st === 'ground') {
      if (b.hop) {
        const h = b.hop; h.u = min(1, h.u + dt / .15); b.d.copy(h.from).lerp(h.to, h.u).normalize(); b.p.copy(b.d).multiplyScalar(floorAt(b.d) + sin(h.u * PI) * .06); spread = .25;
        if (h.u >= 1) { b.hop = null; b.gap = dist(b.d, B.F.c) > 1.4 || B.seeds ? .04 + random() * .15 : .08 + random() * .5; }
      } else if ((b.gap -= dt) <= 0) {
        // Where to next: a seed, or somewhere about the flock.
        const sd = B.seeds; let to = null;
        if (sd) { let best = 9; for (const c of sd.list) if (c.on) { const q = dist(c.d, b.d) + (c.by && c.by !== b ? .5 : 0); if (q < best) { best = q; to = c; } } }
        if (to && dist(to.d, b.d) < .27) { to.by = b; b.peck = .32; b.gap = .4; if ((to.n = (to.n || 0) + 1) >= 3) { to.on = false; this.seedsDraw(B); } b.f.lerp(toward(b.d, to.d), .7); tangent(b.f, b.d); }
        else {
          const behind = dist(b.d, B.F.c) > 1.4, goal = to ? to.d : behind || random() < .3 ? near(B.F.c, toward(B.F.c, POLE).applyAxisAngle(B.F.c, random() * 6.3), 0, random() * 1.2) : null;
          if (goal) { const dir = toward(b.d, goal), L = min(dist(b.d, goal) - (to ? .2 : 0), to ? .16 : behind ? .24 + random() * .1 : .12 + random() * .14), q = near(b.d, dir, 0, L); if (ok(w, q)) { b.f.copy(dir); b.hop = { from: b.d.clone(), to: q, u: 0 }; } else b.gap = .5; }
          else { b.gap = .4 + random() * 1.4; if (random() < .55) b.peck = .3; else b.look = (random() - .5) * 1.6; }
          if (!to && this.still > 1 && dist(b.d, m.d) < 6 && random() < .5) { b.f.lerp(toward(b.d, m.d), .6); tangent(b.f, b.d); }
        }
      }
      if (!b.hop) b.p.copy(b.d).multiplyScalar(floorAt(b.d)); b.up.copy(b.d);
      b.peck = max(0, b.peck - dt); const pk = b.peck > 0 ? sin((1 - b.peck / .32) * PI) : 0; b.body.rotation.x = pk * .75 + beat * .22;
    } else if (b.st === 'perch') { b.up.copy(b.p).normalize(); b.body.rotation.x = beat * .2; if ((b.gap -= dt) <= 0) { b.gap = .8 + random() * 2.5; b.look = (random() - .5) * 2; } }
    else if (b.st === 'head') {
      b.p.copy(this.headAt(m)); b.up.copy(b.p).normalize(); b.f.copy(m.f); tangent(b.f, b.up); b.body.rotation.x = beat * .2; if ((b.gap -= dt) <= 0) { b.gap = .8 + random() * 2.5; b.look = (random() - .5) * 2; }
      // Off it goes if you run or jump, or after a good while.
      if ((b.headT -= dt) < 0 || m.speed > 6.2 || m.z > .45 || m.ice && m.speed > 3) this.offHead(w, B, b, m);
    }
    // Wings: folded, spread for a hop, beating in flight.
    const beatW = sin(t * (b.k.name === 'robin' ? 26 : 30) + b.ph) * .95 * flap + .15, wingZ = s => flap ? s * beatW : s * (spread * 1.7 - 1.4);
    wl.rotation.z = wingZ(-1); wr.rotation.z = wingZ(1);
    // Only where it can be seen from.
    if (dist(V.copy(b.p).normalize(), m.d) > 26) { b.g.visible = false; return; } b.g.visible = true;
    b.g.position.copy(b.p); V.copy(b.f).applyAxisAngle(b.up, b.look * (b.st === 'ground' && !b.hop ? 1 : .6)); face(b.g.quaternion, b.up, tangent(V, b.up));
  },
  onHead(b) {
    const pl = this.pl; if (!pl) return; b.gap = 1; const n = (+store.get('axdio_planet_birdhead') || 0) + 1; store.set('axdio_planet_birdhead', String(n));
    if (n === 1) UI.toast(`A ${b.k.name} landed on your head. Walk gently`); pl.live(`A ${b.k.name} is sitting on your head`); this.chirp(b, .5); haptic(12);
  },
  offHead(w, B, b, m) {
    B.head = null; b.st = 'ground'; const q = this.spot(w, m.d, 2.5, 4.5); if (q) this.go(b, q.clone().multiplyScalar(floorAt(q)), { st: 'ground', d: q }); else { b.st = 'perch'; const s = B.perches[0][0]; this.go(b, s.p.clone(), { st: 'perch', s }); }
    this.flutter(.5);
  },
  ask(m) {
    const B = this.B(); if (!B || B.seeds || m.seat >= 0 || m.ice) return null; let k = 99; for (const b of B.list) if (b !== B.head) k = min(k, dist(V.copy(b.p).normalize(), m.d));
    return k < 6 ? { bird: true, k: 1.7, label: 'Scatter seeds' } : null;
  },
  feed() {
    const pl = this.pl, w = pl && pl.w, B = w && w.birds, m = pl && pl.me; if (!B || !m) return;
    const list = []; for (let i = 0; i < 40 && list.length < SEEDS; i++) { const a = random() * PI * 2, r = .5 + random() * .85, q = near(m.d, m.f, cos(a) * r, sin(a) * r + .25); if (ok(w, q)) list.push({ d: q, y: floorAt(q), on: true, rot: random() * 6 }); }
    if (!list.length) return; const n = +store.get('axdio_planet_birdfed') || 0; store.set('axdio_planet_birdfed', String(n + 1));
    B.seeds = { list, t: 0, head: !B.head && (n < 2 || random() < .55) }; this.seedsDraw(B);
    w.burst(V.copy(m.d).multiplyScalar(R + .9).addScaledVector(m.f, .3), 22, ['#d4a868', '#c08a50', '#f0d9a8'], 1.6, .55, 5); pl.act('wave'); haptic(8);
    [0, 60, 130].forEach((d, i) => setTimeout(() => this.pl === pl && pl.Sound.play(1900 - i * 300, .09, .08, 'triangle', 900), d));
    // Everyone near enough comes down for them.
    const F = B.F; F.st = 'ground'; F.c = m.d.clone(); F.t = 60;
    B.list.forEach((b, i) => { if (b === B.head || dist(V.copy(b.p).normalize(), m.d) > 18) return; const c = list[i % list.length]; this.go(b, c.d.clone().multiplyScalar(c.y), { st: 'ground', d: c.d.clone() }, .5 + i * .22 + random() * .4); });
    pl.live('You scattered some seeds');
  },
  seedsDraw(B) {
    const sd = B.seeds, mesh = B.crumbMesh; if (!sd) { mesh.count = 0; return; } let j = 0;
    for (const c of sd.list) { if (!c.on) continue; O.position.copy(c.d).multiplyScalar(c.y + .012); face(O.quaternion, c.d, tangent(V.set(cos(c.rot), sin(c.rot), .3), c.d)); O.updateMatrix(); mesh.setMatrixAt(j++, O.matrix); }
    mesh.count = j; mesh.instanceMatrix.needsUpdate = true;
  },
  /* ---- Sounds, made on the spot ---- */
  chirp(b, vol) {
    const pl = this.pl; if (!pl) return; const k = b.k, [lo, hi] = k.song, n = k.notes[0] + ((random() * (k.notes[1] - k.notes[0] + 1)) | 0); let at = 0;
    for (let i = 0; i < n; i++) { const f = lo + random() * (hi - lo), long = k.name === 'goldfinch' ? .05 : .07 + random() * .06, to = f * (k.name === 'blue tit' && i === n - 1 ? .7 : .88 + random() * .3); setTimeout(() => this.pl === pl && pl.Sound.play(f, long, vol, 'sine', to), at); at += long * 1000 + (k.name === 'goldfinch' ? 25 : 50 + random() * 70); }
  },
  sing(w, B, dt, m) {
    if ((this.song -= dt) > 0) return; const bs = B.list.filter(b => !b.fly); const b = bs[(random() * bs.length) | 0]; if (!b) return;
    const k = dist(V.copy(b.p).normalize(), m.d); this.song = (B.seeds || b.st === 'head' ? 1.5 : 3.5) + random() * 5; if (k > 14) return;
    this.chirp(b, (b.st === 'head' ? .22 : .3) * (1 - k / 14) + .02);
  },
  // Wings taking off: a little burst of noise that flutters.
  flutter(vol) {
    const Snd = this.pl && this.pl.Sound, c = Snd && Snd.ctx; if (!c || !Snd.out) return; const lv = Snd.level('planet') * vol; if (lv < .03) return;
    if (!this.ruffle || this.ruffle.sampleRate !== c.sampleRate) { const len = (c.sampleRate * .55) | 0, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) { const s = i / c.sampleRate; d[i] = (random() * 2 - 1) * (.55 + .45 * sin(s * PI * 2 * 19)) * Math.exp(-s * 5.5) * min(1, s * 80); } this.ruffle = buf; }
    try { const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.ruffle; bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = .7; g.gain.value = lv * 1.4; src.connect(bp); bp.connect(g); g.connect(Snd.out); src.start(); } catch (e) { /* no sound */ }
  },
  /* ---- A flock across the sky, where you're looking ---- */
  flockTick(w, B, dt, t) {
    const F = B.flock; if (!F) return; const cam = w.cam;
    if (!F.on) {
      if ((F.next -= dt) > 0 || REDUCED.matches) return; F.next = 50 + random() * 70; cam.updateWorldMatrix(true, false); const eye = new V3().setFromMatrixPosition(cam.matrixWorld);
      const geese = random() < .4, dir = random() < .5 ? 1 : -1, y0 = .42 + random() * .3, ray = (x, y) => V.set(x, y, .5).unproject(cam).sub(eye).normalize().clone();
      const n = geese ? 7 + ((random() * 5) | 0) : F.N, D = geese ? 58 : 50, offs = [];
      for (let i = 0; i < n; i++) { if (geese) { const r = (i + 1) >> 1, s = i % 2 ? 1 : -1; offs.push([s * r * 1.1, 0, -r * 2.1, 1.5]); } else { const a = random() * PI * 2, e = sqrt(random()) * 3.2; offs.push([cos(a) * e, (random() - .5) * 1.6, sin(a) * e * .8, .75 + random() * .2]); } }
      F.on = { o: eye, D, a: ray(-1.3 * dir, y0), b: ray(1.3 * dir, y0 + (random() - .5) * .25), t: 0, long: geese ? 30 + random() * 8 : 18 + random() * 6, offs, geese };
      F.m.uniforms.rate.value = geese ? 4.2 : 9; F.mesh.count = n; F.mesh.visible = true;
    }
    const e = F.on; e.t += dt; const u = e.t / e.long; if (u >= 1) { F.on = null; F.mesh.visible = false; return; }
    F.m.uniforms.a.value = min(1, u * 8, (1 - u) * 8) * .85; const c = V.copy(e.a).lerp(e.b, u).normalize(), fwd = V2.copy(e.b).sub(e.a).addScaledVector(c, -V2.copy(e.b).sub(e.a).dot(c)).normalize(); c.multiplyScalar(e.D).add(e.o); const up = V4.copy(e.o).sub(c).normalize(); tangent(fwd, up);   // seen from below: wings and the V face whoever watches
    const side = new V3().crossVectors(up, fwd);
    e.offs.forEach(([x, y, z, s], i) => {
      const wob = e.geese ? sin(t * .6 + i) * .15 : 1; O.position.copy(c).addScaledVector(side, x + (e.geese ? 0 : sin(t * .9 + i * 1.7) * .7) * 1).addScaledVector(up, y + sin(t * 1.1 + i * 2.3) * .35 * wob).addScaledVector(fwd, z + (e.geese ? 0 : cos(t * .7 + i) * .6));
      face(O.quaternion, up, fwd); O.scale.setScalar(s); O.updateMatrix(); F.mesh.setMatrixAt(i, O.matrix);
    });
    F.mesh.instanceMatrix.needsUpdate = true;
  },
  // For tests: a flock now.
  flockNow() { const B = this.B(); if (B && B.flock && !B.flock.on) B.flock.next = 0; },
};
AX.Birds = Birds;
})();
