/* Axdio — Fireworks on the party planet (loaded by party.js after winter.js, before planet.js).
   K (or "Firework" with the dances, or the crate by the campfire) sends a rocket up from where one stands. It bursts on
   the beat of the song, so rockets that friends send up at about the same moment go off together, and those get a
   golden crown. The others see it through an event of /api/party/<id>/world ("rocket": kind "f", colours "c"); older
   servers drop it, and then only the one who sent it sees it. On New Year's Eve a countdown runs, and at midnight
   (by each one's own clock) the sky fills by itself. The bursts light up the ground for a moment; with reduced motion
   they don't flash or flicker. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Fireworks) return;
const { REDUCED, haptic } = AX, { share } = G;
const { near, toward, tangent, dist, height, away, Beat, P, R, POLE } = AX.World, V3 = T.Vector3, { sin, cos, PI, min, max, floor, ceil, random, exp, sqrt, pow } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
// The colours a rocket can have (the event carries two of them by number) and its kinds.
const COLORS = ['#ff4f6e', '#ffb347', '#ffe26a', '#5dff9c', '#4fd8ff', '#6f8bff', '#c77dff', '#ff7fd1', '#ffffff'];
const KINDS = ['peony', 'twotone', 'ring', 'willow', 'crossette', 'heart'], KINDS_N = KINDS.length;     // server.py's PLANET_ROCKETS has how many of each
const V = new V3(), V2 = new V3(), V4 = new V3(), C = new T.Color(), C2 = new T.Color();
const clamp01 = x => min(1, max(0, x)), now = () => (window.AXClock ? window.AXClock() : Date.now());

const Fireworks = {
  /* ---- In the world (world.js calls this while it builds) ---- */
  build(w) {
    const n = this.N = w.level > 2 ? 2600 : w.level > 1 ? 1700 : 800, still = REDUCED.matches;
    // One cloud of sparks for every rocket: where each one is, its colour now, its size.
    const g = new T.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setAttribute('aSize', new T.BufferAttribute(size, 1));
    // By night they add light; by day, against a bright sky, they're drawn in their colours instead (added, they'd only be white).
    const day = w.hour.stars < .5, scale = { value: 600 }, m = new T.ShaderMaterial({ uniforms: { uScale: scale }, defines: day ? { DAY: 1 } : {}, transparent: true, depthWrite: false, blending: day ? T.NormalBlending : T.AdditiveBlending, fog: false,
      vertexShader: `attribute float aSize; uniform float uScale; varying vec3 vC;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); float s = aSize * uScale / max(.5, -mv.z); vC = color * min(1., s * s / 4.); gl_PointSize = max(2., s); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q); if (r > 1.) discard; float k = exp(-r * 4.) * .75 + exp(-r * 22.) * .9;
        #ifdef DAY
        float m = max(max(vC.r, vC.g), vC.b); gl_FragColor = vec4(vC / max(m, .001) * min(1.15, .55 + m * .35), clamp(k * m * 1.4, 0., 1.));
        #else
        gl_FragColor = vec4(vC * k, 1.);
        #endif
        }`, vertexColors: true });
    const pts = new T.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 50; pts.visible = false; w.scene.add(pts); w.trash.push(g, m);
    // Each spark draws a streak behind it: a few fainter, smaller copies along the way it came.
    const TL = this.TL = w.level > 1 ? 4 : 2, lg = new T.BufferGeometry(), lp = new Float32Array(n * TL * 3), lc = new Float32Array(n * TL * 3), ls = new Float32Array(n * TL); lg.setAttribute('position', new T.BufferAttribute(lp, 3)); lg.setAttribute('color', new T.BufferAttribute(lc, 3)); lg.setAttribute('aSize', new T.BufferAttribute(ls, 1));
    const lines = new T.Points(lg, m); lines.frustumCulled = false; lines.renderOrder = 49; lines.visible = false; w.scene.add(lines); w.trash.push(lg);
    // Light written with a sparkler (photo.js): it hangs in the air for a few seconds, and for as long as someone here has the camera out.
    const IN = this.IN = w.level > 2 ? 6000 : w.level > 1 ? 4000 : 1800, ig = new T.BufferGeometry(); for (const [k, n] of [['position', 3], ['color', 3], ['aSize', 1]]) ig.setAttribute(k, new T.BufferAttribute(new Float32Array(IN * n), n));
    const ink = new T.Points(ig, m); ink.frustumCulled = false; ink.renderOrder = 48; ink.visible = false; w.scene.add(ink); w.trash.push(ig);
    this.ink = { g: ig, pts: ink, born: new Float32Array(IN), end: new Float32Array(IN), next: 0, n: 0, keep: false };
    // Each spark: speed, life, colours from and to, drag, how much it falls, what else it does.
    this.s = { g, pos, col, size, pts, scale, lg, lp, lc, ls, lines, vel: new Float32Array(n * 3), life: new Float32Array(n), full: new Float32Array(n), c1: new Float32Array(n * 3), c2: new Float32Array(n * 3), drag: new Float32Array(n), fall: new Float32Array(n), flag: new Uint8Array(n), sz: new Float32Array(n), next: 0, alive: 0 };
    // A glow in the sky where a shell bursts, which also lights the ground for a moment.
    this.flashes = Array.from({ length: 5 }, () => { const s = w.halo('#ffffff', 1, 0); s.visible = false; s.material.opacity = 0; s.renderOrder = 49; w.scene.add(s); return { s, t: 9 }; });
    this.hemi = { k: w.hemi.intensity, c: w.hemi.color.clone(), flash: 0, tint: new T.Color() };
    this.still = still; this.night = w.hour.stars; this.crate(w);
    // A sparkler, the same for everyone: bare wire for the hand, and the grey part that burns down (scaled from its foot).
    const { S, merge, put, as } = G, wire = as(S.METAL, put(new T.CylinderGeometry(.006, .006, .14, 6), '#b8b8b8', 0, .07, 0)), coat = as(S.MATTE, put(new T.CylinderGeometry(.012, .012, .38, 7), '#5a524c', 0, .19, 0));
    this.wand = { wire: merge([wire]), coat: merge([coat]) }; w.trash.push(this.wand.wire, this.wand.coat);
  },
  // A crate of rockets by the campfire, so it's there to find (and to tap on a phone).
  crate(w) {
    const { S, merge, put, as, rbox } = G, f0 = toward(P.fire, POLE); let d = null, f = f0;
    for (let i = 0; i < 24 && !d; i++) { const a = i * 2.39996, k = 2.9 + (i % 3) * .5, q = near(P.fire, f0, sin(a) * k, cos(a) * k); if (away(q) > .35 && !w.solids.some(([c, r]) => dist(c, q) < r + .9) && dist(q, P.pond) > 6) { d = q; f = toward(q, P.fire); } }
    if (!d) return; const g = w.spot(d, f); w.solids.push([d, .42]);
    const tubes = [[-.12, -.1, '#d8322f'], [0, -.1, '#2458c8'], [.12, -.1, '#f5b921'], [-.12, .04, '#1d8a50'], [0, .04, '#ff7fbf'], [.12, .04, '#8a4fd8'], [-.06, .16, '#f0762a'], [.08, .16, '#4fc8d8']];
    w.solid(g, [as(S.WOOD, [put(rbox(.52, .3, .44, .03), '#9a6a3e', 0, .15, 0), put(rbox(.56, .04, .48, .015), '#7a5030', 0, .3, 0)]),
      ...tubes.map(([x, z, c], i) => as(S.MATTE, [put(new T.CylinderGeometry(.045, .045, .34 + (i % 3) * .05, 14), c, x, .44 + (i % 3) * .025, z), put(new T.ConeGeometry(.05, .09, 14), '#f4efe6', x, .65 + (i % 3) * .05, z)]))], { feet: true });
    this.crateAt = d; w.things.push({ d, r: 1.7, label: 'Light a firework', act: 'rocket' });
    // Beside it, a tin of sparklers.
    const b = near(d, f, 1.05, .15); if (w.solids.some(([c, r]) => c !== d && dist(c, b) < r + .4)) return; const h = w.spot(b, f); w.solids.push([b, .22]);
    w.solid(h, [as(S.METAL, [put(new T.CylinderGeometry(.15, .13, .3, 18, 1, true), '#c9ccd2', 0, .15, 0), put(new T.CylinderGeometry(.13, .13, .02, 18), '#9aa0a8', 0, .02, 0), put(new T.TorusGeometry(.15, .012, 6, 22).rotateX(PI / 2), '#e2e5ea', 0, .3, 0)]),
      ...Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, k = .04 + (i % 3) * .03, tl = (i % 2 ? .08 : -.06); return as(S.MATTE, put(new T.CylinderGeometry(.008, .008, .5, 5).rotateX(tl * cos(a) * 2).rotateZ(tl * sin(a) * 2), i % 3 ? '#5a524c' : '#b8b8b8', sin(a) * k, .45, cos(a) * k)); })], { feet: true });
    w.things.push(this.tin = { d: b, r: 1.05, label: 'Take a sparkler', act: 'sparkler' });
  },

  open(pl) { this.pl = pl; this.held = new Set(); this.touched = new Map(); this.kisses = 0; this.hiss = 0; this.rockets = []; this.recent = []; this.wait = 0; this.together = 0; this.showT = []; this.ny = null; this.nyEl = null; this.nySec = null; this.shown = false; if (pl.w && pl.w.hemi && this.hemi) { this.hemi.k = pl.w.hemi.intensity; this.hemi.c.copy(pl.w.hemi.color); } },
  shut() { for (const p of this.held || []) this.drop(p); this.held = null; for (const t of this.showT || []) clearTimeout(t); clearTimeout(this.togT); this.showT = []; this.rockets = []; this.recent = []; if (this.nyEl) this.nyEl.remove(); this.nyEl = null; this.s = null; this.flashes = null; this.pl = null; },
  can() { const pl = this.pl; return !!(pl && pl.w && this.s && pl.me && !(AX.Games && AX.Games.at) && !(AX.Arena && AX.Arena.on)); },

  // One's own rocket: from where one stands, out the way the camera looks.
  launch() {
    const pl = this.pl, m = pl && pl.me; if (!this.can()) return; const t = performance.now(); if (t < this.wait) return; this.wait = t + 450;
    const f = floor(random() * KINDS_N), a = floor(random() * COLORS.length), b = (a + 1 + floor(random() * (COLORS.length - 1))) % COLORS.length;
    if (m.act === 'angel' || m.act === 'sit' && m.seat < 0) pl.stand();
    this.fire(m, m.cf || m.f, f, [a, b], true); pl.events.push({ k: 'rocket', f, c: [a, b] }); pl.poke(); haptic(12);
    if (!store.get('axdio_planet_rocket')) { store.set('axdio_planet_rocket', '1'); pl.live('Fireworks burst on the beat. Send some up with friends at the same time'); }
  },
  // Somebody else's.
  seen(p, e) {
    if (!p || p.mine || !this.can()) return; const f = Number.isInteger(e.f) && e.f >= 0 && e.f < KINDS_N ? e.f : 0, c = Array.isArray(e.c) ? e.c.map(x => (Number.isInteger(x) && x >= 0 && x < COLORS.length ? x : 0)).slice(0, 2) : [0, 2];
    this.fire(p, p.f, f, c.length === 2 ? c : [c[0] || 0, 2], false);
  },
  // How long a rocket climbs: to the first beat at least a second away, when the music plays, so they go off with it.
  fuse() { const base = 1.15; if (Beat.level < .5) return base + random() * .25; const len = Beat.len, k = ceil(Beat.n + base / len); return (k - Beat.n) * len; },
  fire(p, fwd, f, c, mine, from) {
    const d = (from || p.d).clone(), fw = tangent((fwd || p.f).clone(), d), side = V.crossVectors(d, fw).normalize().clone();
    const start = !from && p.av ? p.av.group.position.clone().addScaledVector(d, .9).addScaledVector(fw, .35) : d.clone().multiplyScalar(R + height(d) + .35);
    // It arcs out over the curve of the ground, where the camera sees the sky.
    const fuse = this.fuse(), up = 7.5 + random() * 3, ahead = 13 + random() * 3, drift = (random() - .5) * 4, d0 = start.clone().normalize(), h0 = start.length() - R;
    this.rockets.push({ user: p.user, mine, f, c, d, d0, h0, start, fw: tangent(fw.clone(), d0), side, up, ahead, drift, fuse, t: 0, at: start.clone(), spark: 0 });
    this.whoosh(this.loud(d), fuse);
  },
  loud(d) { const m = this.pl && this.pl.me; return m ? clamp01(1.15 - dist(d, m.d) / 26) * .8 + .2 : .5; },

  /* ---- Every frame ---- */
  tick(dt, t) {
    const pl = this.pl, w = pl && pl.w, s = this.s; if (!w || !s) return;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i], u0 = r.t / r.fuse; r.t += dt; const u = min(1, r.t / r.fuse), h = r.h0 + r.up * (1 - pow(1 - u, 3)), a = r.ahead * pow(u, 1.25) / R;
      r.at.copy(r.d0).multiplyScalar(cos(a)).addScaledVector(r.fw, sin(a)).addScaledVector(r.side, r.drift * u * u / R).normalize().multiplyScalar(R + h);
      // The trail: hot sparks falling behind it.
      r.spark += dt * (w.level > 1 ? 70 : 34) * (1 - u0 * .5);
      while (r.spark >= 1) { r.spark--; const j = this.spark(r.at, 0, 0, 0, .55 + random() * .35, '#ffd08a', '#ff6a20', 1.2, 1.4, .09, 0); if (j < 0) break; const k = j * 3, v = random() * .8; V4.copy(r.at).normalize(); s.vel[k] = (random() - .5) * v - V4.x * 1.2; s.vel[k + 1] = (random() - .5) * v - V4.y * 1.2; s.vel[k + 2] = (random() - .5) * v - V4.z * 1.2; }
      if (u >= 1) { this.rockets.splice(i, 1); this.burst(r); }
    }
    this.wands(dt, t, w);
    this.sparks(dt, t, w); this.inks(t);
    // The glow of a burst and the light it throws.
    const H = this.hemi; if (H && w.hemi) { H.flash *= exp(-dt * 5.5); w.hemi.intensity = H.k + H.flash * (this.night > .5 ? 1.5 : .45); w.hemi.color.copy(H.c).lerp(H.tint, clamp01(H.flash * .8)); }
    for (const e of this.flashes || []) { if (e.t > 3) continue; e.t += dt; const k = max(0, 1 - e.t / .55); e.s.material.opacity = k * k * e.k; e.s.scale.setScalar(e.r * (1 + e.t * .6)); if (k <= 0) { e.s.visible = false; e.t = 9; } }
    this.newYear(t);
  },
  // Adds one spark; returns its number (or -1 when there's no room for more this frame).
  spark(at, vx, vy, vz, life, c1, c2, drag, fall, sz, flag) {
    const s = this.s, n = this.N, i = s.next; if (s.life[i] > 0 && s.full[i] - s.life[i] < .05) return -1; s.next = (i + 1) % n; const k = i * 3;
    s.pos[k] = at.x; s.pos[k + 1] = at.y; s.pos[k + 2] = at.z; s.vel[k] = vx; s.vel[k + 1] = vy; s.vel[k + 2] = vz; s.life[i] = s.full[i] = life;
    C.set(c1); s.c1[k] = C.r; s.c1[k + 1] = C.g; s.c1[k + 2] = C.b; C.set(c2); s.c2[k] = C.r; s.c2[k + 1] = C.g; s.c2[k + 2] = C.b;
    s.drag[i] = drag; s.fall[i] = fall; s.sz[i] = sz; s.flag[i] = flag; s.alive = max(s.alive, 1); return i;
  },
  sparks(dt, t, w) {
    const s = this.s, n = this.N, { pos, col, size, vel, life, full, c1, c2, drag, fall, flag, sz, lp, lc, ls } = s, TL = this.TL, tail = (this.still ? .05 : .12) / TL; let alive = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3; if (life[i] <= 0) { if (size[i]) { size[i] = 0; col[k] = col[k + 1] = col[k + 2] = 0; ls.fill(0, i * TL, i * TL + TL); } continue; }
      life[i] -= dt; alive++; const x = pos[k], y = pos[k + 1], z = pos[k + 2], l = sqrt(x * x + y * y + z * z) || 1, a = exp(-drag[i] * dt), g = fall[i] * dt / l;
      vel[k] = vel[k] * a - x * g; vel[k + 1] = vel[k + 1] * a - y * g; vel[k + 2] = vel[k + 2] * a - z * g;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      const age = 1 - max(0, life[i]) / full[i], fl = flag[i], hot = max(0, 1 - age * 9);
      let b = pow(1 - age, 1.4) * 1.9; if (fl & 1 && !this.still && age > .45) b *= sin(t * 47 + i * 3.7) > .1 ? 1.6 : .08;
      const mix = fl & 4 ? clamp01((age - .35) * 3) : age;
      col[k] = (c1[k] + (c2[k] - c1[k]) * mix + hot) * b; col[k + 1] = (c1[k + 1] + (c2[k + 1] - c1[k + 1]) * mix + hot) * b; col[k + 2] = (c1[k + 2] + (c2[k + 2] - c1[k + 2]) * mix + hot) * b;
      size[i] = sz[i] * (1 + hot * .8);
      for (let j = 0; j < TL; j++) { const q = (i * TL + j) * 3, e = (j + 1) * tail, f = (1 - (j + 1) / (TL + 1)) * .7; lp[q] = pos[k] - vel[k] * e; lp[q + 1] = pos[k + 1] - vel[k + 1] * e; lp[q + 2] = pos[k + 2] - vel[k + 2] * e; lc[q] = col[k] * f; lc[q + 1] = col[k + 1] * f; lc[q + 2] = col[k + 2] * f; ls[i * TL + j] = size[i] * (.85 - j * .1); }
      // A crossette's star splits into four when it's spent.
      if (fl & 2 && life[i] <= 0) { V.set(x, y, z); V2.set(vel[k], vel[k + 1], vel[k + 2]); const sp = V2.length() + 3.2; V4.set(x, y, z).normalize(); const e1 = V2.cross(V4).normalize().clone(); for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vx = (e1.x * p + V4.x * q) * sp, vy = (e1.y * p + V4.y * q) * sp, vz = (e1.z * p + V4.z * q) * sp; this.spark(V, vx, vy, vz, .7 + random() * .2, '#ffffff', '#' + C2.setRGB(c1[k], c1[k + 1], c1[k + 2]).getHexString(), 2.2, 1.6, .17, 0); } this.crackle(this.loud(V.clone().normalize()) * .5, 0, 3); }
    }
    s.alive = alive; s.pts.visible = s.lines.visible = alive > 0;
    if (alive || s.was) { s.g.attributes.position.needsUpdate = s.g.attributes.color.needsUpdate = s.g.attributes.aSize.needsUpdate = s.lg.attributes.position.needsUpdate = s.lg.attributes.color.needsUpdate = s.lg.attributes.aSize.needsUpdate = true; s.scale.value = (w.post && w.post.h ? w.post.h : innerHeight) * .7 / Math.tan(w.cam.fov * PI / 360); }
    s.was = alive > 0;
  },

  // A dot of written light, and every frame: white-hot where it's new, then gold; gone 2 s after its end (which the camera keeps pushing on).
  INK: 7,
  inkAt(at, t) {
    const k = this.ink, i = k.next, a = k.g.attributes.position.array; k.next = (i + 1) % this.IN; k.n = min(this.IN, k.n + 1);
    a[i * 3] = at.x; a[i * 3 + 1] = at.y; a[i * 3 + 2] = at.z; k.born[i] = t; k.end[i] = t + this.INK; k.g.attributes.position.needsUpdate = true;
  },
  inks(t) {
    const k = this.ink; if (!k || !k.n) return; const col = k.g.attributes.color.array, size = k.g.attributes.aSize.array, { born, end } = k, keep = k.keep, day = this.night < .5; let alive = 0;
    for (let i = 0; i < k.n; i++) {
      if (keep && end[i] < t + 2) end[i] = t + 2; const f = clamp01((end[i] - t) / 2); if (f <= 0) { if (size[i]) size[i] = col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; continue; }
      alive++; const hot = clamp01(1 - (t - born[i]) / .4), b = (1.25 + hot * .7) * f * f;
      // By day, against the bright sky and the snow, a deeper orange that still shows.
      col[i * 3] = b; col[i * 3 + 1] = (day ? .5 + hot * .3 : .72 + hot * .26) * b; col[i * 3 + 2] = (day ? .08 + hot * .3 : .34 + hot * .58) * b; size[i] = (day ? .105 : .085) + hot * .03;
    }
    k.g.attributes.color.needsUpdate = k.g.attributes.aSize.needsUpdate = true; k.pts.visible = alive > 0; if (!alive) k.n = k.next = 0;
    const w = this.pl && this.pl.w; if (alive && w && this.s) this.s.scale.value = (w.post && w.post.h ? w.post.h : innerHeight) * .7 / Math.tan(w.cam.fov * PI / 360);     // (sizes follow the window, as the sparks do)
  },
  // Wipe what was written (the camera's "Clear").
  wipe() { const k = this.ink; if (!k) return; k.g.attributes.aSize.array.fill(0); k.g.attributes.aSize.needsUpdate = true; k.n = k.next = 0; k.pts.visible = false; },

  /* ---- The bursts ---- */
  burst(r) {
    const at = r.at, up = V4.copy(at).normalize().clone(), q = this.pl && this.pl.w ? this.pl.w.level : 2, lv = q > 2 ? 1 : q > 1 ? .75 : .42, c1 = COLORS[r.c[0]], c2 = COLORS[r.c[1]];
    const cam = this.pl.w.cam, right = new V3().setFromMatrixColumn(cam.matrixWorld, 0), camUp = new V3().setFromMatrixColumn(cam.matrixWorld, 1), out = (n, fn) => { for (let i = 0; i < n; i++) fn(i, n); };
    const ball = (n, sp, life, a, b, o = {}) => out(n, () => { const z = random() * 2 - 1, a = random() * PI * 2, q = sqrt(1 - z * z); V.set(q * cos(a), q * sin(a), z).multiplyScalar(sp * (.9 + random() * .12)); this.spark(at, V.x, V.y, V.z, life * (.85 + random() * .3), a, b, o.drag || 1.7, o.fall || 1.1, o.sz || .2, o.flag || 0); });
    const kind = KINDS[r.f] || 'peony';
    if (kind === 'peony') ball(floor(130 * lv), 11, 1.7, c1, c1);
    else if (kind === 'twotone') { ball(floor(110 * lv), 11.5, 2, c1, c2, { flag: 4 }); ball(floor(30 * lv), 3.8, 1.3, '#ffffff', c2, { sz: .14 }); }
    else if (kind === 'ring') { const ax = new V3(random() - .5, random() - .5, random() - .5).normalize().lerp(cam.getWorldDirection(new V3()), .7).normalize(), e1 = new V3().crossVectors(ax, up).normalize(), e2 = new V3().crossVectors(ax, e1); out(floor(72 * lv), (i, n) => { const a = i / n * PI * 2, sp = 11; this.spark(at, (e1.x * cos(a) + e2.x * sin(a)) * sp, (e1.y * cos(a) + e2.y * sin(a)) * sp, (e1.z * cos(a) + e2.z * sin(a)) * sp, 1.8, c1, c2, 1.7, .9, .22, 4); }); ball(floor(26 * lv), 2.8, 1.2, c2, c2, { sz: .16 }); }
    else if (kind === 'willow') ball(floor(110 * lv), 9.5, 3.4, '#ffd27a', '#c85a14', { drag: 2.3, fall: 2.4, flag: 1, sz: .17 });
    else if (kind === 'crossette') ball(floor(26 * lv), 10, .75, c1, c1, { flag: 2, sz: .22, fall: .8 });
    else out(floor(90 * lv), (i, n) => { const a = i / n * PI * 2, hx = pow(sin(a), 3), hy = (13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 16, sp = 10; this.spark(at, (right.x * hx + camUp.x * hy) * sp, (right.y * hx + camUp.y * hy) * sp, (right.z * hx + camUp.z * hy) * sp, 1.9, c1, '#ffffff', 1.6, .55, .21, 0); });
    const loud = this.loud(r.d); this.boom(loud, dist(r.d, this.pl.me.d) / 45, kind === 'willow' ? .6 : 1); if (kind === 'willow' || kind === 'crossette') this.crackle(loud * .6, .35, kind === 'willow' ? 14 : 5);
    this.flash(at, kind === 'willow' ? '#ffc070' : c1, kind === 'willow' ? 6 : 7.5, 1);
    if (r.mine) haptic(18);
    // Went off with somebody else's: a golden crown for both.
    const t = performance.now(), with_ = this.recent.filter(e => t - e.t < 280 && e.user !== r.user && e.user && r.user); this.recent = this.recent.filter(e => t - e.t < 1500); this.recent.push({ t, user: r.user, at: at.clone(), mine: r.mine });
    if (with_.length) this.crown(r, with_);
  },
  crown(r, with_) {
    const pl = this.pl, s = new Set([r.user, ...with_.map(e => e.user)]), mid = r.at.clone(); with_.forEach(e => mid.add(e.at)); mid.multiplyScalar(1 / (with_.length + 1));
    const lv = pl.w.level > 1 ? 1 : .5; for (let i = 0; i < floor(70 * lv); i++) { V.set(random() - .5, random() - .5, random() - .5).normalize().multiplyScalar(4.5 + random() * 2.5); this.spark(mid, V.x, V.y, V.z, 2.6 + random(), '#fff1b0', '#ffb030', 1.9, 1.6, .15, 1); }
    pl.Sound.chord([523.25, 659.25, 783.99, 1046.5], .05, .35 * this.loud(r.d)); this.flash(mid, '#ffe08a', 13, 1.2);
    if (!r.mine && !with_.some(e => e.mine)) return; const me = pl.me.user, others = [...s].filter(u => u && u !== me).map(u => Party.nameOf(u)); if (!others.length) return; this.together++; this.chip();
    pl.live(`Together with ${others.length > 1 ? others.slice(0, -1).join(', ') + ' and ' + others[others.length - 1] : others[0]}!`);
  },
  chip() {
    const el = this.pl && this.pl.el; if (!el) return; let c = el.querySelector('.pl-rockets'); if (!c) { c = document.createElement('span'); c.className = 'pl-gold pl-rockets'; el.querySelector('.pl-gold').after(c); }
    c.hidden = false; c.textContent = `🎆 Together ×${this.together}`; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); clearTimeout(this.togT); this.togT = setTimeout(() => { if (c.isConnected && !this.ny) c.hidden = true; }, 20000);
  },
  flash(at, color, size, k) {
    const e = (this.flashes || []).find(x => x.t > 3) || (this.flashes || [])[0]; if (!e) return; const night = this.night > .5 ? 1 : .55, calm = this.still ? .35 : 1;
    e.s.position.copy(at); e.s.material.color.set(color); e.s.visible = true; e.t = 0; e.r = size; e.k = .5 * night * calm * k;
    const H = this.hemi; if (H) { H.flash = min(1.4, H.flash + .9 * calm * k); H.tint.set(color); }
  },

  /* ---- Sparklers: one in the hand draws with light. Touch them together with a friend's, or light yours from theirs ---- */
  FULL: 45000,
  lit() { const m = this.pl && this.pl.me; return m && m.spkEnd > performance.now() ? 1 : 0; },
  sparkler(on) {
    const pl = this.pl, m = pl && pl.me; if (!this.can() || !this.wand) return; const t = performance.now(); on = on == null ? !this.lit() : on;
    if (!on) { m.spkEnd = 0; pl.poke(); return; }
    if (m.act === 'angel' || m.act === 'sit' && m.seat < 0) pl.stand();
    m.spkEnd = t + this.FULL; m.spkFull = this.FULL; pl.poke(); haptic(10);
    if (!store.get('axdio_planet_sparkler')) { store.set('axdio_planet_sparkler', '1'); pl.live('Move or dance to draw with light. Touch sparklers with a friend to make them last'); }
  },
  // Near somebody with a lit one, without one oneself: light it from theirs.
  ask(m) { if (!this.wand || this.lit() || !this.can()) return null; let best = null; for (const p of this.pl.people.values()) { if (p.mine || !p.spk || p.z0) continue; const k = dist(p.d, m.d); if (k < 1.8 && (!best || k < best.k)) best = { k, spark: p.user, label: `Light yours from ${Party.nameOf(p.user)}'s` }; } return best; },
  // A big one (for these big heads), held on past the fist.
  hold(p, w) {
    const g = new T.Group(), coat = new T.Mesh(this.wand.coat, G.clean), wire = new T.Mesh(this.wand.wire, G.clean), tip = new T.Object3D(), halo = w.halo('#ffd27a', .5, 1);
    g.position.set(0, -.27, .02); g.rotation.x = 2.2; g.scale.setScalar(2); coat.position.y = .12; g.add(wire, coat, tip); tip.add(halo); p.av.limbs.ar.add(g);
    // Lit near somebody else's: it was lit from theirs.
    let from = null; for (const q of this.held) if (q !== p && q.spk && dist(q.d, p.d) < 1.9) from = q;
    p.spk = { g, coat, tip, halo, at: performance.now(), last: null, emit: 0, from }; this.held.add(p);
  },
  drop(p, out) {
    const k = p.spk; if (!k) return; if (out && k.last) { for (let i = 0; i < 14; i++) { V.set(random() - .5, random() * .6, random() - .5).multiplyScalar(2); this.spark(k.last, V.x, V.y, V.z, .3 + random() * .3, '#ffffff', '#ff7a2a', 3, 2.5, .03, 0); } }
    k.g.removeFromParent(); k.halo.material.dispose(); p.spk = null; p.spkTo = false; if (this.held) this.held.delete(p);
  },
  wands(dt, t, w) {
    const pl = this.pl, m = pl.me, now = performance.now(); if (!this.wand || !this.held) return;
    const lv = w.level, step = lv > 1 ? .022 : .045, life = lv > 1 ? 1.1 : .7, rate = (lv > 2 ? 110 : lv > 1 ? 75 : 32) * (this.still ? .4 : 1), off = !!(AX.Arena && AX.Arena.on);
    for (const p of pl.people.values()) {
      const want = !off && !p.z0 && p.act !== 'fish' && (p.mine ? m.spkEnd > now : p.k === 1);
      if (want && !p.spk) this.hold(p, w); else if (!want && p.spk) { if (p.mine && m.spkEnd && m.spkEnd <= now) { m.spkEnd = 0; pl.poke(); pl.live('Your sparkler burnt out'); this.drop(p, true); } else this.drop(p, true); }
    }
    for (const p of this.held) if (!pl.people.has(p.user) || pl.people.get(p.user) !== p) this.drop(p);
    if (this.tin) this.tin.label = m.spkEnd > now ? 'Take a new sparkler' : 'Take a sparkler';
    let loud = 0; const lit = [];
    for (const p of this.held) {
      const k = p.spk, rem = p.mine ? clamp01((m.spkEnd - now) / (m.spkFull || this.FULL)) : clamp01(1 - (now - k.at) / this.FULL) * .85 + .15;
      k.coat.scale.y = max(.03, rem); k.tip.position.y = .12 + .38 * max(.03, rem); k.tip.updateWorldMatrix(true, false); const at = V2.setFromMatrixPosition(k.tip.matrixWorld);
      // Spluttering at the end.
      const dying = p.mine && rem < .06, fl = this.still ? .8 : .55 + random() * .45 * (dying && random() < .4 ? .2 : 1);
      k.halo.material.opacity = fl * (this.night > .5 ? .75 : .45); k.halo.scale.setScalar((this.night > .5 ? .95 : .6) * (.8 + fl * .3));
      // The line of light, from where the tip was to where it is.
      if (!k.last) { k.last = at.clone(); if (k.from && k.from.spk && k.from.spk.last) this.puff(V4.copy(at).lerp(k.from.spk.last, .5), p, k.from); k.from = null; }
      // Writing (photo.js says when): the line stays in the air.
      const d = at.distanceTo(k.last), inked = !!(p.pen && p.pen.ink); if (d > 2) k.last.copy(at); else if (d >= step) { const n = min(36, floor(d / step)); for (let i = 1; i <= n; i++) { V4.copy(k.last).lerp(at, i / n); if (inked) this.inkAt(V4, t); else if (this.spark(V4, 0, 0, 0, life, '#fff3c8', '#ff8a2a', 0, 0, .075, 4) < 0) break; } k.last.copy(at); }
      // Sparks flying off it.
      k.emit += dt * rate * (dying ? .4 : 1); while (k.emit >= 1) { k.emit--; const z = random() * 2 - 1, a = random() * PI * 2, q = sqrt(1 - z * z), sp = 1.4 + random() * 2.6; if (this.spark(at, q * cos(a) * sp, q * sin(a) * sp, z * sp, .16 + random() * .32, '#ffffff', random() < .5 ? '#ffb347' : '#ffe08a', 3.2, 2.2, .045, this.still ? 0 : 1) < 0) break; }
      loud = max(loud, p.mine ? 1 : this.loud(p.d) * clamp01(1.4 - dist(p.d, m.d) / 7)); lit.push(p);
    }
    // Close to somebody else's: hold it out to theirs. Close enough: they touch, a golden flash, and both burn longer.
    for (const a of lit) a.spkTo = lit.some(b => b !== a && dist(a.d, b.d) < 1.9);
    for (let i = 0; i < lit.length; i++) for (let j = i + 1; j < lit.length; j++) {
      const a = lit[i], b = lit[j]; if (dist(a.d, b.d) > 1.3) continue; const key = [a.user, b.user].sort().join(' '); if (now - (this.touched.get(key) || -1e9) < 7000) continue; this.touched.set(key, now);
      this.puff(V4.copy(a.spk.last).lerp(b.spk.last, .5), a, b, true);
    }
    // A quiet sizzle while one is near.
    this.hiss -= dt; if (loud > .05 && this.hiss <= 0) { this.hiss = .05 + random() * .09; this.crackle(loud * .16, 0, 1); }
  },
  // Golden sparks where two sparklers meet (lighting one from another, or touching).
  puff(at, a, b, touch) {
    const pl = this.pl, m = pl.me, lv = pl.w.level > 1 ? 1 : .5, mid = at.clone(); for (let i = 0; i < floor((touch ? 60 : 30) * lv); i++) { V.set(random() - .5, random() - .5, random() - .5).normalize().multiplyScalar(1.6 + random() * 2.4); this.spark(mid, V.x, V.y, V.z, .7 + random() * .7, '#fff3b8', '#ffb030', 2.4, 1.2, .045, this.still ? 0 : 1); }
    this.flash(mid, '#ffd88a', touch ? 2.6 : 1.8, .35); const vol = .25 * this.loud(a.d); pl.Sound.chord(touch ? [783.99, 987.77, 1174.66] : [659.25, 987.77], .04, vol);
    this.touched.set([a.user, b.user].sort().join(' '), performance.now());
    const other = a.mine ? b : b.mine ? a : null; if (!other) return; haptic(14);
    if (touch) { m.spkEnd = max(m.spkEnd, min(performance.now() + 60000, m.spkEnd + 20000)); m.spkFull = max(m.spkFull || this.FULL, m.spkEnd - performance.now()); this.kisses++; pl.live(`Sparklers touched with ${Party.nameOf(other.user)}. Yours burns longer`); }
    else pl.live(b.mine ? `${Party.nameOf(a.user)} lit theirs from yours` : `Lit from ${Party.nameOf(b.user)}'s sparkler`);
  },

  /* ---- Sounds ---- */
  noise(c) { if (!this.buf || this.buf.sampleRate !== c.sampleRate) { const b = this.buf = c.createBuffer(1, c.sampleRate * 1.6 | 0, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1; } return this.buf; },
  ctx() { const S = this.pl && this.pl.Sound, c = S && S.ctx; if (!c || S.level('planet') < .01) return null; if (c.state === 'suspended') c.resume().catch(() => {}); return c; },
  whoosh(vol, long) {
    const c = this.ctx(); if (!c) return; const S = this.pl.Sound, lv = S.level('planet') * vol, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise(c); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(3200, t + long * .9);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5 * lv, t + .12); g.gain.exponentialRampToValueAtTime(.001, t + long * .95); s.connect(f); f.connect(g); g.connect(S.out); s.start(t); s.stop(t + long);
  },
  boom(vol, late, k) {
    const c = this.ctx(); if (!c) return; const S = this.pl.Sound, lv = S.level('planet') * vol * k, t = c.currentTime + min(.6, late), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise(c); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(110, t + .7);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.6 * lv, t + .006); g.gain.exponentialRampToValueAtTime(.001, t + 1.5); s.connect(f); f.connect(g); g.connect(S.out); s.start(t, random() * .2); s.stop(t + 1.5);
    const o = c.createOscillator(), og = c.createGain(); o.frequency.setValueAtTime(85, t); o.frequency.exponentialRampToValueAtTime(38, t + .5); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(1.1 * lv, t + .01); og.gain.exponentialRampToValueAtTime(.001, t + .7); o.connect(og); og.connect(S.out); o.start(t); o.stop(t + .75);
  },
  crackle(vol, late, n) {
    const c = this.ctx(); if (!c || vol < .03) return; const S = this.pl.Sound, lv = S.level('planet') * vol, t0 = c.currentTime + late;
    for (let i = 0; i < n; i++) { const t = t0 + random() * (n > 6 ? 1.6 : .5), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise(c); f.type = 'highpass'; f.frequency.value = 2500 + random() * 2500; g.gain.setValueAtTime(.7 * lv, t); g.gain.exponentialRampToValueAtTime(.001, t + .03); s.connect(f); f.connect(g); g.connect(S.out); s.start(t, random()); s.stop(t + .04); }
  },

  /* ---- New Year's Eve: a countdown, then a show ---- */
  // Seconds to the next first of January (by this browser's clock), if it's within the last day of the year, or how long ago it was (negative, for a minute after).
  left() { const d = new Date(now()), y = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear(), s = (new Date(y, 0, 1).getTime() - d.getTime()) / 1000; return s <= 86400 && s > -60 ? s : null; },
  newYear() {
    if (!this.pl || !this.pl.el) return; const s = this.left(); if (s == null) { if (this.ny) { this.ny = null; if (this.nyEl) this.nyEl.hidden = true; const c = this.pl.el.querySelector('.pl-rockets'); if (c && !this.together) c.hidden = true; } return; }
    const el = this.pl.el, sec = ceil(s); if (sec === this.nySec) return; this.nySec = sec; this.ny = true;
    let c = el.querySelector('.pl-rockets'); if (!c) { c = document.createElement('span'); c.className = 'pl-gold pl-rockets'; el.querySelector('.pl-gold').after(c); }
    if (s > 0 && s <= 4 * 3600) { c.hidden = false; const h = floor(sec / 3600), m = floor(sec / 60) % 60, x = sec % 60, two = v => String(v).padStart(2, '0'); c.textContent = `🎆 New Year in ${h ? `${h}:${two(m)}` : m}:${two(x)}`; }
    else if (s <= 0) { c.hidden = false; c.textContent = '🎆 Happy New Year!'; }
    let big = this.nyEl; if (!big) { big = this.nyEl = document.createElement('div'); big.className = 'pl-ny'; big.setAttribute('aria-hidden', 'true'); big.hidden = true; el.appendChild(big); }
    if (s > 0 && s <= 10) { big.hidden = false; big.textContent = String(sec); big.classList.remove('go'); void big.offsetWidth; big.classList.add('go'); if (sec <= 3 || sec === 10) this.pl.live(String(sec)); }
    else if (s <= 0 && s > -12) { if (!this.shown) { this.shown = true; big.hidden = false; big.className = 'pl-ny hny'; big.textContent = 'Happy New Year!'; this.pl.live('Happy New Year!'); this.show(); if (this.pl.me) this.pl.act('cheer'); } }
    else big.hidden = true;
  },
  // Midnight: rockets from all around, for a while, then a golden finish. Only here (everyone has their own).
  show() {
    const pl = this.pl, m = pl && pl.me; if (!m) return; const n = pl.w.level > 1 ? 34 : 20;
    for (let i = 0; i < n; i++) this.showT.push(setTimeout(() => { if (this.pl !== pl || !pl.me) return; const last = i >= n - 6, a = random() * PI * 2, k = 3 + random() * 6, from = near(m.d, m.cf || m.f, sin(a) * k, cos(a) * k + 2); this.fire({ user: '', d: from, f: m.cf || m.f }, m.cf || m.f, last ? 3 : floor(random() * KINDS_N), [floor(random() * COLORS.length), floor(random() * COLORS.length)], false, from); }, i < n - 6 ? i * 650 + random() * 300 : (n - 6) * 650 + 900 + (i - n + 6) * 120));
  },
};

const css = `
#planet .pl-rockets { background: #241a4a; color: #ffe6a8; } #planet .pl-rockets.on { animation: pl-pop .34s cubic-bezier(.3,1.6,.5,1); }
#planet .pl-ny { position: absolute; left: 0; right: 0; top: 26%; text-align: center; pointer-events: none; font-weight: 800; font-size: min(26vmin, 190px); line-height: 1; color: #fff; text-shadow: 0 0 24px rgba(255,214,120,.85), 0 0 70px rgba(255,120,190,.6), 0 4px 18px rgba(10,8,30,.5); z-index: 5; font-variant-numeric: tabular-nums; }
#planet .pl-ny.go { animation: pl-ny 1s ease-out both; } #planet .pl-ny.hny { font-size: min(13vmin, 96px); padding: 0 16px; animation: pl-hny 12s ease-out both; }
@keyframes pl-ny { 0% { transform: scale(1.5); opacity: 0; } 18% { transform: scale(1); opacity: 1; } 80% { opacity: 1; } 100% { transform: scale(.9); opacity: 0; } }
@keyframes pl-hny { 0% { transform: scale(.6); opacity: 0; } 6% { transform: scale(1.06); opacity: 1; } 10% { transform: scale(1); } 75% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { #planet .pl-rockets.on, #planet .pl-ny.go { animation: none; } #planet .pl-ny.hny { animation: pl-hny-still 12s step-end both; } @keyframes pl-hny-still { 0% { opacity: 1; } 100% { opacity: 0; } } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Fireworks = Fireworks;
})();
