/* Axdio — The party planet (loaded by party.js, after three.js and avatar.js, when someone opens it).
   A tiny round world where the people of a listening party meet: walk around it (WASD, arrows, a thumb stick, or
   tap where to go), dance on the record that's playing, sit by the fire, swing, play the pond's stones like a piano.
   The music is the party's own (party.js keeps everyone at the same moment); the lights, trees and dances follow it.
   Everyone's place on the planet goes through the server (/api/party/<id>/world), chat stays end-to-end encrypted. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, AV = window.AXAvatar, Party = AX && AX.Party;
if (!Party || !T || !AV || AX.Planet) return;
const { UI, U, L, S, D, IOS, REDUCED, esc, img, coverUrl, clamp, norm, haptic, api, fmt } = AX;
const { put, merge, mat } = AV;
const V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, sqrt, exp } = Math;
const R = 15, WALK = 4.3, RUN = 7;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };

const HOURS = {
  night: { sky: ['#0d1338', '#1f2a66', '#3d4590', '#7a6bb0'], grass: ['#4f8f86', '#3d7a7d'], path: '#8a86a8', tree: ['#3f8a80', '#4a7fa0', '#7a6fb8'], hemi: ['#a9b8ff', '#5a5590', 1.75], sun: ['#cfd8ff', 1.35], stars: 1, aurora: 1, glow: 1 },
  dawn: { sky: ['#6f7fc4', '#c79ac6', '#ffb9a8', '#ffe2bd'], grass: ['#a8cf8e', '#8cc191'], path: '#f1d3ae', tree: ['#7dbb8b', '#f2a7a0', '#f6c28b'], hemi: ['#ffe6ea', '#b99ab8', 1.7], sun: ['#ffd9b0', 1.9], stars: .25, aurora: 0, glow: .55 },
  day: { sky: ['#5ab3ee', '#8fd0f5', '#c4e9f7', '#f3fbe9'], grass: ['#9bd67c', '#7fc97f'], path: '#f2dcae', tree: ['#5fb878', '#86cf6e', '#f7a8bd'], hemi: ['#ffffff', '#b6cfa8', 1.75], sun: ['#fff4d8', 1.8], stars: 0, aurora: 0, glow: .3 },
  dusk: { sky: ['#3a3a86', '#8d5aa6', '#ee8a94', '#ffc78f'], grass: ['#86b482', '#6f9f8a'], path: '#e3b795', tree: ['#5f9d86', '#d9808e', '#e8a766'], hemi: ['#fff0ee', '#8f7aa8', 1.75], sun: ['#ffdcbc', 1.75], stars: .6, aurora: 0, glow: .9 },
};
const hourName = () => { const n = new Date(), h = window.AXHour != null ? window.AXHour : n.getHours() + n.getMinutes() / 60; return h < 5 || h >= 21 ? 'night' : h < 9 ? 'dawn' : h < 17 ? 'day' : 'dusk'; };

/* ---- On a ball: places are directions from its middle ---- */
const at = (lat, lon) => { const a = lat * PI / 180, o = lon * PI / 180; return new V3(sin(a) * cos(o), cos(a), sin(a) * sin(o)); };
const tangent = (v, d) => v.addScaledVector(d, -v.dot(d)).normalize();
const toward = (d, to) => { const v = to.clone().addScaledVector(d, -to.dot(d)); return v.lengthSq() < 1e-8 ? tangent(new V3(.3, .5, .8), d) : v.normalize(); };
const dist = (a, b) => Math.acos(clamp(a.dot(b), -1, 1)) * R;
const mtx = new T.Matrix4(), xa = new V3();
const face = (q, d, f) => q.setFromRotationMatrix(mtx.makeBasis(xa.crossVectors(d, f).normalize(), d, f));
const step3 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
// A point a few steps from a place: east and north of it, in the place's own frame (x to its right, z ahead).
const near = (d, f, x, z) => { const r = xa.crossVectors(d, f).normalize().clone(); return d.clone().multiplyScalar(R).addScaledVector(r, x).addScaledVector(f, z).normalize(); };

const POLE = new V3(0, 1, 0);
const P = { fire: at(38, 35), house: at(44, 205), pond: at(62, 300), hop: at(68, 118), tree: at(96, 30), wish: at(98, 215), moon: at(163, 90), camp: at(125, 320) };
const POND = 3.3, DISC = 3.3;
function height(d) {
  const w = .34 * sin(d.x * 5.1 + 1.3) * cos(d.z * 4.3 + .4) + .24 * sin(d.y * 6.3 + d.x * 3.1);
  let flat = 1;
  const plaza = dist(d, POLE);
  flat *= step3(4.4, 7.5, plaza);
  for (const k of ['fire', 'house', 'hop', 'tree', 'wish', 'moon', 'camp']) flat *= step3(2.4, 4.6, dist(d, P[k]));
  const pond = dist(d, P.pond);
  flat *= step3(POND + .4, POND + 2.6, pond);
  let h = w * flat;
  if (pond < POND + .3) h -= .55 * (1 - step3(POND - 1.1, POND + .3, pond));
  return h;
}

/* ---- The beat: a steady pulse that follows what's heard (songs don't carry their tempo) ---- */
const Beat = {
  n: 0, len: .5, last: 0, seen: 0, level: 0, hit: 0,
  tick(dt, t) {
    const E = AX.Vis && AX.Vis.E, playing = Party.active && Party.v.state.playing && !D.a.paused;
    if (E) { E.sample(t); }
    this.level += ((playing ? 1 : 0) - this.level) * min(1, dt * 2.5);
    if (!playing) { this.n += dt / .9 * .5; this.hit = 0; return; }
    this.n += dt / this.len;
    if (E && E.an && E.lastBeat !== this.seen) {
      let gap = E.lastBeat - this.seen; this.seen = E.lastBeat;
      while (gap > .72) gap /= 2; while (gap < .36) gap *= 2;
      if (abs(gap - this.len) < .12) this.len += (gap - this.len) * .1;
      const off = this.n - Math.round(this.n); this.n -= off * .16;
    }
    this.hit = Math.pow(1 - (this.n % 1 + 1) % 1, 2.2);
  },
  get spec() { return AX.Vis ? AX.Vis.E.spec : null; },
};

/* ---- Small sounds: the pond's stones, notes, a hop. Quiet, over the music. ---- */
const Sound = {
  ctx: null, on: store.get('axdio_planet_quiet') !== '1',
  open() { if (this.ctx || !this.on) return; try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.out = this.ctx.createGain(); this.out.gain.value = .16; this.out.connect(this.ctx.destination); } catch (e) { this.ctx = null; } },
  close() { if (this.ctx) this.ctx.close().catch(() => {}); this.ctx = null; },
  toggle() { this.on = !this.on; store.set('axdio_planet_quiet', this.on ? '0' : '1'); if (this.on) this.open(); else this.close(); return this.on; },
  play(freq, long = .9, vol = 1, type = 'sine', to = 0) {
    const c = this.ctx; if (!c || vol < .03) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    const t = c.currentTime, g = c.createGain(); g.connect(this.out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (AX.volNow ? max(.15, AX.volNow()) : 1), t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + long);
    [[1, 1], [2.01, .28], [3, .1]].forEach(([k, a]) => { const o = c.createOscillator(), og = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq * k, t); if (to) o.frequency.exponentialRampToValueAtTime(to * k, t + long * .8); og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + long + .05); });
  },
  chord(list, gap = .07, vol = .7) { list.forEach((f, i) => setTimeout(() => this.play(f, 1.2, vol), i * gap * 1000)); },
};
const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];

/* ---- Pictures made here ---- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
const glowTex = () => canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); [[0, 1], [.12, .62], [.28, .3], [.5, .11], [.75, .025], [1, 0]].forEach(([k, a]) => g.addColorStop(k, `rgba(255,255,255,${a})`)); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const raw = c => { const k = new T.Color(c); return k.convertLinearToSRGB(); };

/* ---- The world ---- */
class World {
  constructor(canvas, hour, seed) {
    this.hour = HOURS[hour]; this.name = hour; this.mobile = matchMedia('(pointer: coarse)').matches;
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.ratio = min(devicePixelRatio || 1, this.mobile ? 1.6 : 2); r.setPixelRatio(this.ratio);
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(46, 1, .1, 260);
    this.ticks = []; this.solids = []; this.seats = []; this.things = []; this.pads = []; this.hops = [];
    this.glow = glowTex(); this.rand = rng(4242);
    this.scene.fog = new T.Fog(this.hour.sky[3], 16, 62);
    this.sky(); this.lights(); this.ground(); this.plaza(); this.fire(); this.house(); this.pond(); this.mushrooms(); this.swings(); this.wishes(); this.moonseat(); this.camp(); this.nature(); this.air(); this.effects(); this.notes(seed);
    this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.fov = w < h ? 58 : 46; this.cam.updateProjectionMatrix(); }
  // Slow devices get fewer pixels, then no shadows.
  slower() { if (this.ratio > 1) { this.ratio = max(1, this.ratio - .4); this.r.setPixelRatio(this.ratio); this.resize(); } else if (this.sun.castShadow) this.sun.castShadow = false; else return false; return true; }
  dispose() {
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m && m !== mat) { if (m.map) m.map.dispose(); m.dispose(); } if (o.isInstancedMesh) o.dispose(); });
    this.r.dispose(); this.r.forceContextLoss();
  }
  // Things standing on the ground: a group whose y is up and whose z looks ahead.
  spot(d, f, y = 0) { const g = new T.Group(); g.position.copy(d).multiplyScalar(R + height(d) + y); face(g.quaternion, d, tangent(f.clone(), d)); this.scene.add(g); return g; }
  solid(g, parts, o = {}) { const m = new T.Mesh(merge(parts), o.lit ? this.litMat() : mat); m.castShadow = !o.lit && o.shadow !== false; m.receiveShadow = !o.lit; g.add(m); return m; }
  litMat() { return this._lit || (this._lit = new T.MeshBasicMaterial({ vertexColors: true })); }
  halo(color, size, op = 1) { const s = new T.Sprite(new T.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: op, depthWrite: false, blending: T.AdditiveBlending, fog: false })); s.scale.setScalar(size); return s; }
  // A place to sit: `o` carries it, x/y/z in its frame, turned by `turn`.
  seat(o, x, y, z, turn, d, name) { const a = new T.Object3D(); a.position.set(x, y, z); a.rotation.y = turn; o.add(a); this.seats.push({ i: this.seats.length, anchor: a, d, name }); }

  sky() {
    const h = this.hour, c = h.sky.map(raw), m = new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { a: { value: c[0] }, b: { value: c[1] }, c: { value: c[2] }, d: { value: c[3] }, k: { value: 0 } },
      vertexShader: 'varying float y; void main(){ y = uv.y; gl_Position = vec4(position.xy * 2., 1., 1.); }',
      fragmentShader: 'varying float y; uniform vec3 a,b,c,d; uniform float k; void main(){ float t = clamp((y - .18) / .82, 0., 1.); vec3 s = mix(d, c, smoothstep(0., .3, t)); s = mix(s, b, smoothstep(.22, .62, t)); s = mix(s, a, smoothstep(.55, 1., t)); s += vec3(.05,.035,.06) * k * (1. - t); gl_FragColor = vec4(s, 1.); }' });
    const q = new T.Mesh(new T.PlaneGeometry(1, 1), m); q.frustumCulled = false; q.renderOrder = -10; this.scene.add(q); this.skyMat = m;
    this.ticks.push(() => { m.uniforms.k.value = Beat.hit * Beat.level; });
    const r = rng(77), n = 700;
    if (h.stars) for (const [size, part] of [[1.6, .8], [3, .2]]) {
      const p = new Float32Array(floor(n * part) * 3); for (let i = 0; i < p.length; i += 3) { const v = new V3(r() - .5, r() - .5, r() - .5).normalize().multiplyScalar(120); p.set([v.x, v.y, v.z], i); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
      const s = new T.PointsMaterial({ color: '#fff8e8', size: size * this.ratio, sizeAttenuation: false, transparent: true, opacity: h.stars * .85, fog: false, depthWrite: false });
      this.scene.add(new T.Points(g, s)); if (size > 2) this.ticks.push(t => { s.opacity = h.stars * (.65 + .3 * sin(t * 1.7)); });
    }
    // Neighbours in the sky: a moon or sun, a ringed planet, a small pink one.
    const big = (d, size, color, ringed) => { const g = new T.Group(), b = new T.Mesh(new T.SphereGeometry(size, 28, 20), new T.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: .38, fog: false })); g.add(b, Object.assign(this.halo(color, size * 5, .35)));
      if (ringed) { const q = new T.Mesh(new T.RingGeometry(size * 1.4, size * 2.05, 48), new T.MeshBasicMaterial({ color: '#ffe3b8', side: T.DoubleSide, transparent: true, opacity: .65, fog: false })); q.rotation.set(1.25, .3, 0); g.add(q); }
      g.position.copy(d).multiplyScalar(100); this.scene.add(g); this.ticks.push(t => { b.rotation.y = t * .05; if (ringed) g.rotation.z = sin(t * .1) * .1; }); };
    big(at(55, 250), 6.5, this.name === 'night' ? '#fff3cf' : '#fff0b8'); big(at(75, 70), 5, '#f4a9c4', true); big(at(130, 170), 4, '#9ad8e8'); big(at(120, 350), 5.5, '#c9b0f5', true);
    if (h.aurora) {
      const g = new T.CylinderGeometry(70, 78, 34, 90, 1, true), am = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { t: { value: 0 }, k: { value: 0 } },
        vertexShader: 'varying vec2 u; uniform float t; void main(){ u = uv; vec3 p = position; float a = uv.x * 6.2831; p.xz *= 1. + .1 * sin(a * 5. + t * .23) + .05 * sin(a * 11. - t * .31); p.y += 5. * sin(a * 3. + t * .17); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
        fragmentShader: 'varying vec2 u; uniform float t, k; void main(){ float a = u.x * 6.2831; float ray = .55 + .45 * sin(a * 60. + sin(a * 7. + t * .4) * 4.); float veil = .5 + .5 * sin(a * 4. - t * .13); float f = smoothstep(0., .18, u.y) * pow(1. - u.y, 1.6); vec3 c = mix(vec3(.25,.95,.7), vec3(.72,.42,.98), smoothstep(.05, .7, u.y)); gl_FragColor = vec4(c, f * veil * (.35 + .3 * ray) * (.62 + .4 * k)); }' });
      const a = new T.Mesh(g, am); a.position.y = 34; const pivot = new T.Group(); pivot.add(a); this.scene.add(pivot);
      this.ticks.push((t, dt, up) => { am.uniforms.t.value = t; am.uniforms.k.value += (Beat.hit * Beat.level - am.uniforms.k.value) * min(1, dt * 6); if (up) pivot.quaternion.slerp(Q1.setFromUnitVectors(POLE, up), min(1, dt * .5)); });
    }
  }
  lights() {
    const h = this.hour; this.hemi = new T.HemisphereLight(...h.hemi); this.scene.add(this.hemi);
    const s = this.sun = new T.DirectionalLight(...h.sun); s.castShadow = true; s.shadow.mapSize.setScalar(this.mobile ? 1024 : 2048); s.shadow.bias = -.0012; s.shadow.normalBias = .07; s.shadow.radius = 3;
    const c = s.shadow.camera; c.left = c.bottom = -15; c.right = c.top = 15; c.near = 1; c.far = 60; this.scene.add(s, s.target);
  }
  // The light comes with whoever is looking, so no side of the planet is dark.
  light(d, cf) { const s = this.sun; V.copy(d).multiplyScalar(R); s.target.position.copy(V); xa.crossVectors(cf, d).normalize(); s.position.copy(V).addScaledVector(d, 22).addScaledVector(xa, -11).addScaledVector(cf, -7); this.hemi.position.copy(d); }
  ground() {
    const g = new T.IcosahedronGeometry(1, this.mobile ? 26 : 34), p = g.attributes.position, n = g.attributes.normal, cs = new Float32Array(p.count * 3), h = this.hour, d = new V3(), a = new V3(), b = new V3(), u = new V3(), w = new V3();
    const A = new T.Color(h.grass[0]), B = new T.Color(h.grass[1]), W = new T.Color(h.path), C = new T.Color(), ways = [];
    for (const k of ['fire', 'house', 'pond', 'hop', 'tree', 'wish', 'camp']) { const e = P[k], from = k === 'tree' ? P.fire : k === 'wish' ? P.house : k === 'camp' ? P.pond : POLE; for (let i = 0; i <= 26; i++) { const t = i / 26, q = from.clone().lerp(e, t).normalize(), s = xa.crossVectors(from, e).normalize(); ways.push(q.addScaledVector(s, sin(t * PI * 2.2) * .045).normalize().clone()); } }
    for (const [x, y] of [['moon', 'tree'], ['moon', 'wish']]) for (let i = 0; i <= 30; i++) ways.push(P[y].clone().lerp(P[x], i / 30).normalize());
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize(); const y = height(d); p.setXYZ(i, d.x * (R + y), d.y * (R + y), d.z * (R + y));
      u.set(d.z, d.x, d.y); tangent(u, d); w.crossVectors(d, u); const e = .012;
      a.copy(d).addScaledVector(u, e).normalize(); a.multiplyScalar(R + height(a)); b.copy(d).addScaledVector(w, e).normalize(); b.multiplyScalar(R + height(b));
      V.set(p.getX(i), p.getY(i), p.getZ(i)); a.sub(V); b.sub(V); a.cross(b).normalize(); n.setXYZ(i, a.x, a.y, a.z);
      let near2 = -1; for (const q of ways) near2 = max(near2, q.dot(d)); const away = Math.acos(min(1, near2)) * R;
      C.copy(A).lerp(B, clamp(.5 + .5 * sin(d.x * 7 + d.z * 5) * cos(d.y * 8 + d.x * 3), 0, 1));
      const sand = max(1 - step3(.42, .72, away + .1 * sin(d.x * 60) * sin(d.z * 55)), 1 - step3(POND + .25, POND + .75, dist(d, P.pond)), 1 - step3(4.3, 4.8, dist(d, POLE)), 1 - step3(1.7, 2.3, dist(d, P.fire)), 1 - step3(1.3, 1.9, dist(d, P.wish)), 1 - step3(1.4, 2, dist(d, P.moon)));
      C.lerp(W, sand * .85); cs[i * 3] = C.r; cs[i * 3 + 1] = C.g; cs[i * 3 + 2] = C.b;
    }
    g.setAttribute('color', new T.BufferAttribute(cs, 3)); g.deleteAttribute('uv');
    const m = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true; this.scene.add(m);
  }
  // The dance floor is the record that's playing, its cover in the middle, with a ring of lights and two speakers.
  plaza() {
    const g = this.record = new T.Group(); this.scene.add(g);
    const c = this.discCanvas = document.createElement('canvas'); c.width = c.height = 1024; this.discTex = new T.CanvasTexture(c); this.discTex.colorSpace = T.SRGBColorSpace; this.discTex.anisotropy = 8; this.disc(null);
    const cap = new T.RingGeometry(.001, DISC, 72, 14), cp = cap.attributes.position, cn = cap.attributes.normal; for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), a = Math.hypot(x, y) / R, k = a ? sin(a) / (a * R) : 0; V.set(x * k, cos(a), -y * k); cn.setXYZ(i, V.x, V.y, V.z); V.multiplyScalar(R + .11); cp.setXYZ(i, V.x, V.y, V.z); }
    const top = new T.Mesh(cap, new T.MeshLambertMaterial({ map: this.discTex })); top.receiveShadow = true;
    const side = new T.Mesh(new T.CylinderGeometry(DISC, DISC, .12, 64, 1, true), new T.MeshLambertMaterial({ color: '#17182a' })); side.position.y = (R + .11) * cos(DISC / R) - .06; side.scale.set(sin(DISC / R) * (R + .11) / DISC, 1, sin(DISC / R) * (R + .11) / DISC); g.add(top, side);
    let turn = 0; this.ticks.push((t, dt) => { turn += dt * .32 * Beat.level; g.rotation.y = -turn; });
    const n = 36, gm = new T.CapsuleGeometry(.085, .1, 4, 10), lm = new T.MeshBasicMaterial({ color: '#fff' }), ring = this.ring = new T.InstancedMesh(gm, lm, n), o = new T.Object3D(), k = new T.Color(); ring.frustumCulled = false; this.scene.add(ring);
    this.ticks.push(t => { const sp = Beat.spec; for (let i = 0; i < n; i++) { const a = i / n * PI * 2, v = (sp ? sp[floor(abs((i / n * 2 + 1) % 2 - 1) * 40) + 2] || 0 : .2) * Beat.level + .04, d = V.set(sin(a) * 3.75, R, cos(a) * 3.75); o.position.copy(d).normalize().multiplyScalar(R + .3 + v * .5); o.quaternion.setFromUnitVectors(POLE, d.normalize()); o.scale.set(1, .6 + v * 6.5, 1); o.updateMatrix(); ring.setMatrixAt(i, o.matrix); ring.setColorAt(i, k.setHSL((i / n + t * .03) % 1, .85, .62 + v * .15)); } ring.instanceMatrix.needsUpdate = true; ring.instanceColor.needsUpdate = true; });
    for (const x of [-1, 1]) {
      const d = near(POLE, new V3(0, 0, 1), x * 4.9, -1.9), s = this.spot(d, toward(d, POLE)); this.solids.push([d, .75, 2.4, .8]);
      this.solid(s, [put(new T.BoxGeometry(1.15, 2.1, .85), '#f59fb8', 0, 1.1, 0), put(new T.BoxGeometry(1.02, 1.95, .04), '#fff1dc', 0, 1.1, .43), put(new T.CylinderGeometry(.09, .13, .2, 10), '#5b5f77', -.4, .06, .25), put(new T.CylinderGeometry(.09, .13, .2, 10), '#5b5f77', .4, .06, .25), put(new T.ConeGeometry(.16, .34, 14), '#f59fb8', -.38, 2.26, 0, 1, 1, 1, 0, 0, .25), put(new T.ConeGeometry(.16, .34, 14), '#f59fb8', .38, 2.26, 0, 1, 1, 1, 0, 0, -.25)]);
      const cone = (y, r) => { const m = this.solid(s, [put(new T.CylinderGeometry(r, r, .06, 26), '#3d4058', 0, 0, 0, 1, 1, 1, PI / 2), put(new T.TorusGeometry(r, .035, 8, 26), '#ffd166', 0, 0, .03), put(new T.SphereGeometry(r * .45, 14, 10), '#5b5f77', 0, 0, .02, 1, 1, .6)]); m.position.set(0, y, .46); return m; }, lo = cone(.78, .36), hi = cone(1.58, .22);
      this.ticks.push(() => { const e = 1 + Beat.hit * Beat.level * .13; lo.scale.set(e, e, 1 + (e - 1) * 4); hi.scale.setScalar(1 + (e - 1) * .6); s.scale.set(1 + (e - 1) * .1, 1 - (e - 1) * .18, 1); });
    }
    // A mirror ball on a moonbeam.
    const b = new T.Mesh(new T.IcosahedronGeometry(.62, 3), new T.MeshLambertMaterial({ color: '#eef3ff', emissive: '#8fa0ff', emissiveIntensity: .35, flatShading: true })); b.position.y = R + 5.4;
    const line = new T.Mesh(new T.CylinderGeometry(.012, .012, 9, 5), new T.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .4 })); line.position.y = R + 10.4; const hl = this.halo('#c9d4ff', 3.4, .45); hl.position.copy(b.position); this.scene.add(b, line, hl);
    const dots = new T.InstancedMesh(new T.CircleGeometry(.3, 18), new T.MeshBasicMaterial({ transparent: true, opacity: .5, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false }), 26); dots.frustumCulled = false; this.scene.add(dots);
    this.ticks.push(t => { b.rotation.y = t * .5; dots.visible = Beat.level > .05; if (!dots.visible) return; dots.material.opacity = (.16 + .3 * this.hour.glow) * Beat.level * (.6 + Beat.hit * .5); for (let i = 0; i < 26; i++) { const a = i * 2.4 + t * (.22 + (i % 3) * .05), r = 1 + (i * .37 % 1) * 6.2; V.set(sin(a) * r, R, cos(a) * r).normalize(); o.position.copy(V).multiplyScalar(R + height(V) + (r < DISC ? .13 : .05)); o.quaternion.setFromUnitVectors(ZA, V); o.scale.setScalar(.7 + (i % 4) * .2); o.updateMatrix(); dots.setMatrixAt(i, o.matrix); dots.setColorAt(i, k.setHSL((i * .137 + t * .02) % 1, .8, .65)); } dots.instanceMatrix.needsUpdate = true; dots.instanceColor.needsUpdate = true; });
    // The record player's desk: pick a song here.
    const dd = near(POLE, new V3(0, 0, 1), 0, -5.2), j = this.spot(dd, toward(dd, POLE)); this.solids.push([dd, .85]);
    this.solid(j, [put(new T.BoxGeometry(1.7, .75, .8), '#8a5a44', 0, .42, 0), put(new T.BoxGeometry(1.85, .1, .92), '#c98a45', 0, .83, 0), ...[-.42, .42].map(x => put(new T.CylinderGeometry(.33, .33, .05, 26), '#2f3148', x, .91, 0)), ...[-.42, .42].map(x => put(new T.CylinderGeometry(.11, .11, .06, 18), x < 0 ? '#ff8fa3' : '#4ecdc4', x, .915, 0)), put(new T.BoxGeometry(.05, .05, .4), '#ffd166', 0, .92, .05), ...[-.6, -.2, .2, .6].map((x, i) => put(new T.SphereGeometry(.07, 10, 8), ['#ffd166', '#4ecdc4', '#ff8fa3', '#b8de6f'][i], x, .45, .41))]);
    this.things.push({ d: dd, r: 1.9, label: 'Pick a song', act: 'songs' });
  }
  disc(image) {
    const c = this.discCanvas, x = c.getContext('2d'), m = 512; x.clearRect(0, 0, 1024, 1024); x.fillStyle = '#1d1e33'; x.fillRect(0, 0, 1024, 1024);
    for (let r = 215; r < 508; r += 5) { x.strokeStyle = r % 60 < 5 ? 'rgba(255,255,255,.17)' : `rgba(255,255,255,${.035 + (r * 7 % 13) / 260})`; x.lineWidth = 2; x.beginPath(); x.arc(m, m, r, 0, 7); x.stroke(); }
    const g = x.createConicGradient(0, m, m); [0, .5].forEach(o => { g.addColorStop(o + .02, 'rgba(255,255,255,0)'); g.addColorStop(o + .1, 'rgba(190,200,255,.2)'); g.addColorStop(o + .18, 'rgba(255,255,255,0)'); }); x.fillStyle = g; x.beginPath(); x.arc(m, m, 508, 0, 7); x.fill();
    x.save(); x.beginPath(); x.arc(m, m, 205, 0, 7); x.clip();
    if (image) x.drawImage(image, m - 205, m - 205, 410, 410); else { x.fillStyle = '#f59fb8'; x.fillRect(300, 300, 424, 424); x.fillStyle = '#fff1dc'; x.beginPath(); x.arc(m, m, 120, 0, 7); x.fill(); }
    x.restore(); x.fillStyle = '#fff6e6'; x.beginPath(); x.arc(m, m, 14, 0, 7); x.fill(); this.discTex.needsUpdate = true;
  }
  cover(src) { if (this._cover === src) return; this._cover = src; if (!src) { this.disc(null); return; } const i = new Image(); if (/^https:/.test(src)) i.crossOrigin = 'anonymous'; i.onload = () => { if (this._cover === src) try { this.disc(i); } catch (e) { this.disc(null); } }; i.onerror = () => { if (this._cover === src) this.disc(null); }; i.src = src; }
  fire() {
    const d = P.fire, f = toward(d, POLE), g = this.spot(d, f); this.solids.push([d, .75]);
    const s = []; for (let i = 0; i < 9; i++) { const a = i / 9 * PI * 2; s.push(put(new T.SphereGeometry(.17, 10, 8), i % 2 ? '#a9a3b8' : '#8d889f', cos(a) * .62, .06, sin(a) * .62, 1.1, .8, 1)); } for (let i = 0; i < 4; i++) s.push(put(new T.CylinderGeometry(.075, .085, .8, 9), '#7a4d3a', 0, .16, 0, 1, 1, 1, PI / 2 - .3, i * PI / 4 * 1.0, 0)); this.solid(g, s);
    const fl = [['#ff7a45', .3, .85], ['#ffb347', .21, .62], ['#fff0a8', .12, .4]].map(([c, r, h]) => { const m = this.solid(g, [put(new T.SphereGeometry(r, 14, 10), c, 0, h * .3, 0, 1, .9, 1), put(new T.ConeGeometry(r * .92, h, 14), c, 0, h * .62, 0)], { lit: true }); m.position.y = .15; return m; });
    const hl = this.halo('#ff9a4a', 4.6, .5); hl.position.y = .7; const l = new T.PointLight('#ff9a55', 9 * this.hour.glow + 2, 9, 1.6); l.position.y = 1.1; g.add(hl, l);
    this.ticks.push(t => { fl.forEach((m, i) => { m.scale.set(1 + sin(t * 9 + i) * .08, 1 + sin(t * 11 + i * 2) * .13 + Beat.hit * Beat.level * .3, 1 + cos(t * 8 + i) * .08); m.rotation.y = t * (i + 1); }); hl.material.opacity = (.32 + sin(t * 10) * .04 + Beat.hit * Beat.level * .12) * (.5 + this.hour.glow * .5); });
    for (let i = 0; i < 5; i++) { const a = (i + .5) / 5 * PI * 2, x = sin(a) * 1.95, z = cos(a) * 1.95, p = near(d, f, x, z), h = this.spot(p, toward(p, d)); this.solids.push([p, .42]); this.solid(h, [put(new T.CapsuleGeometry(.2, .75, 6, 14), ['#a86b43', '#96603f'][i % 2], 0, .2, 0, 1, 1, 1, 0, 0, PI / 2), ...[-1, 1].map(k => put(new T.CylinderGeometry(.155, .155, .03, 16), '#f0cd9a', k * .57, .2, 0, 1, 1, 1, 0, 0, PI / 2))]); this.seat(h, 0, .24, 0, 0, p, 'Sit by the fire'); }
  }
  house() {
    const d = P.house, f = toward(d, POLE), g = this.spot(d, f), wall = '#fff1dc', roof = '#e06a5a', wood = '#8a5a44'; this.solids.push([d, 1.75, 3, 1.75]); const lamp = '#ffd88a';
    const gable = new T.Shape(); gable.moveTo(-1.32, 0); gable.lineTo(1.32, 0); gable.lineTo(0, 1.15); const gg = new T.ExtrudeGeometry(gable, { depth: 2, bevelEnabled: false });
    this.solid(g, [put(new T.BoxGeometry(2.5, 1.5, 2), wall, 0, .72, 0), put(gg, wall, 0, 1.46, -1), ...[-1, 1].map(x => put(new T.BoxGeometry(1.95, .13, 2.5), roof, x * .72, 2.05, 0, 1, 1, 1, 0, 0, -x * .718)), put(new T.CylinderGeometry(.09, .09, 2.52, 10), '#c9564a', 0, 2.68, 0, 1, 1, 1, PI / 2), put(new T.BoxGeometry(.36, .9, .36), '#c98a7a', .75, 2.6, -.4), put(new T.BoxGeometry(.46, .1, .46), wood, .75, 3.07, -.4),
      put(new T.CapsuleGeometry(.3, .62, 6, 18), wood, 0, .58, .98, 1, 1, .25), put(new T.SphereGeometry(.045, 10, 8), '#ffd166', .19, .58, 1.08), put(new T.BoxGeometry(1.05, .12, .55), '#c9b79c', 0, .05, 1.3), ...[-1, 1].flatMap(x => [put(new T.BoxGeometry(.62, .1, .2), wood, x * .83, .5, 1.05), ...[0, 1, 2].map(i => put(new T.SphereGeometry(.09, 10, 8), ['#ff8fa3', '#ffd166', '#c3aef0'][i], x * .83 + (i - 1) * .19, .61, 1.08))])]);
    this.solid(g, [...[-1, 1].map(x => put(new T.BoxGeometry(.5, .5, .04), lamp, x * .83, .86, 1)), put(new T.CylinderGeometry(.24, .24, .04, 24), lamp, 0, 1.92, 1.0, 1, 1, 1, PI / 2), ...[-1, 1].map(x => put(new T.BoxGeometry(.04, .5, .5), lamp, x * 1.25, .86, 0))], { lit: true });
    this.solid(g, [...[-1, 1].flatMap(x => [put(new T.BoxGeometry(.045, .52, .05), wood, x * .83, .86, 1.02), put(new T.BoxGeometry(.52, .045, .05), wood, x * .83, .86, 1.02)]), put(new T.BoxGeometry(.045, .46, .05), wood, 0, 1.92, 1.02), put(new T.BoxGeometry(.46, .045, .05), wood, 0, 1.92, 1.02)]);
    const hl = this.halo('#ffce7a', 4, .34 * this.hour.glow); hl.position.set(0, 1, 1.4); g.add(hl);
    const puffs = [0, 1, 2, 3].map(() => { const s = new T.Sprite(new T.SpriteMaterial({ map: this.glow, color: '#fff', transparent: true, depthWrite: false })); g.add(s); return s; });
    this.ticks.push(t => puffs.forEach((s, i) => { const k = (t * .16 + i / 4) % 1; s.position.set(.75 + sin(k * 5) * .2 + k * .4, 3.15 + k * 2.1, -.4); s.scale.setScalar(.4 + k * 1.1); s.material.opacity = sin(k * PI) * .4; }));
    const bd = near(d, f, 2.75, 1.5), b = this.spot(bd, toward(bd, POLE)); this.solids.push([bd, .5]); this.solid(b, [put(new T.BoxGeometry(1.7, .09, .5), '#c98a45', 0, .38, 0), put(new T.BoxGeometry(1.7, .42, .08), '#c98a45', 0, .74, -.24, 1, 1, 1, -.12), ...[-.7, .7].map(x => put(new T.BoxGeometry(.1, .4, .42), wood, x, .18, 0))]); this.seat(b, -.4, .33, .04, 0, bd, 'Sit on the bench'); this.seat(b, .4, .33, .04, 0, bd, 'Sit on the bench');
    this.lamp(near(d, f, -2.6, 1.7));
  }
  lamp(d) { const g = this.spot(d, toward(d, POLE)); this.solids.push([d, .2]); this.solid(g, [put(new T.CylinderGeometry(.05, .075, 1.9, 10), '#5b5f77', 0, .95, 0), put(new T.ConeGeometry(.3, .22, 14), '#5b5f77', 0, 2.2, 0), put(new T.CylinderGeometry(.12, .15, .1, 12), '#5b5f77', 0, .05, 0)]); this.solid(g, [put(new T.SphereGeometry(.17, 14, 10), '#ffe6a8', 0, 2.02, 0)], { lit: true }); const h = this.halo('#ffd27a', 3, .55 * this.hour.glow); h.position.y = 2; g.add(h); }
  // Eight stones across the pond: a scale to hop along.
  pond() {
    const d = P.pond, f = toward(d, POLE), h = this.hour, m = new T.MeshLambertMaterial({ color: this.name === 'night' ? '#5a86d6' : this.name === 'dusk' ? '#a08bd6' : '#7fd3ea', transparent: true, opacity: .84, emissive: '#3a6fc0', emissiveIntensity: .16 }), cap = new T.Mesh(new T.SphereGeometry(R - .14, 40, 10, 0, PI * 2, 0, (POND + .3) / R), m); cap.quaternion.setFromUnitVectors(POLE, d); cap.receiveShadow = true; this.scene.add(cap);
    for (let i = 0; i < 8; i++) { const z = 2.95 - i * .843, x = sin(i * 1.1) * .62, p = near(d, f, x, z), g = new T.Group(); g.position.copy(p).multiplyScalar(R - .1); face(g.quaternion, p, toward(p, POLE)); this.scene.add(g); const c = new T.Color().setHSL(i / 8, .62, .72); this.solid(g, [put(new T.CylinderGeometry(.43, .36, .26, 22), '#c9c4d6', 0, -.05, 0), put(new T.CylinderGeometry(.37, .37, .05, 22), c, 0, .1, 0)]); const s = this.halo(c, 1.9, 0); s.position.y = .35; g.add(s); this.pads.push({ d: p, r: .46, y: .03, g, s, i, on: 0 }); }
    this.ticks.push((t, dt) => this.pads.forEach(p => { p.on = max(0, p.on - dt * 1.6); p.s.material.opacity = p.on * .9; p.g.position.setLength(R - .1 - p.on * .05); }));
    const r = rng(9), lilies = []; for (let i = 0; i < 8; i++) { const a = r() * 7, q = 1.7 + r() * 1.3; const x = cos(a) * q * (abs(cos(a)) < .5 ? 1.6 : 1), z = sin(a) * q * .85; if (abs(x) < 1.15 || x * x + z * z > 9) continue; const p = near(d, f, x, z), g = new T.Group(); g.position.copy(p).multiplyScalar(R - .12); face(g.quaternion, p, tangent(new V3(r(), r(), r()), p)); this.scene.add(g); this.solid(g, [put(new T.CylinderGeometry(.3, .3, .03, 18, 1, false, .3, 5.7), '#6fc98f', 0, 0, 0), ...(i % 2 ? [0, 1, 2, 3, 4, 5].map(k => put(new T.SphereGeometry(.09, 8, 6), '#ffc2d6', cos(k) * .09, .08, sin(k) * .09, .7, 1.2, .7)) : [])], { shadow: false }); lilies.push(g); }
    this.ticks.push(t => lilies.forEach((g, i) => g.position.setLength(R - .12 + sin(t * 1.3 + i) * .02)));
  }
  mushrooms() {
    const d = P.hop, f = toward(d, POLE);
    [[0, .8, 1, '#ff6b6b'], [-1.5, -.7, .8, '#ff9f5a'], [1.45, -.9, .88, '#c792ea']].forEach(([x, z, k, c]) => { const p = near(d, f, x, z), g = this.spot(p, f); const m = this.solid(g, [put(new T.CylinderGeometry(.3 * k, .4 * k, .55, 16), '#fff1dc', 0, .25, 0), put(new T.SphereGeometry(1, 26, 14, 0, PI * 2, 0, PI / 2), c, 0, .42, 0, k * .95, k * .62, k * .95), put(new T.CylinderGeometry(k * .95, k * .7, .08, 26), '#ffe3cf', 0, .4, 0), ...[[0, .97, 0], [.55, .74, .3], [-.5, .74, .42], [.1, .74, -.62], [-.55, .66, -.36], [.25, .72, .66]].map(([a, b, e]) => put(new T.SphereGeometry(.14 * k, 10, 8), '#fff8ea', a * k * .95, .42 + (b * .62) * k, e * k * .95, 1, .5, 1))]); const o = { d: p, r: .95 * k, k, m, sq: 0 }; this.hops.push(o); this.ticks.push((t, dt) => { o.sq *= exp(-dt * 5); const e = sin(o.sq * 14) * o.sq * .5 + Beat.hit * Beat.level * .05; m.scale.set(1 + e * .6, 1 - e, 1 + e * .6); }); });
  }
  // The old tree with two swings.
  swings() {
    const d = P.tree, f = toward(d, P.fire), g = this.spot(d, f); this.solids.push([d, .75, 3, .8]); const leaf = this.hour.tree;
    this.solid(g, [put(new T.CylinderGeometry(.42, .68, 3.4, 14), '#8a5a44', 0, 1.6, 0), put(new T.CylinderGeometry(.15, .2, 5.6, 10), '#8a5a44', 0, 3.02, .1, 1, 1, 1, 0, 0, PI / 2), ...[[0, 4.6, 0, 1.9], [1.6, 4, .2, 1.35], [-1.6, 4.1, -.2, 1.4], [.4, 4.2, 1.3, 1.2], [-.5, 4.3, -1.3, 1.3], [.1, 5.8, .1, 1.2], [2.6, 3.6, 0, .75], [-2.6, 3.6, .1, .8]].map(([x, y, z, r], i) => put(new T.SphereGeometry(r, 18, 14), i % 3 ? leaf[0] : leaf[1], x, y, z, 1, .86, 1))]);
    [-1.75, 1.75].forEach((x, i) => { const s = new T.Group(); s.position.set(x, 2.98, .1); g.add(s); this.solid(s, [...[-.3, .3].map(k => put(new T.CylinderGeometry(.016, .016, 2.36, 6), '#f3e2c0', k, -1.18, 0)), put(new T.BoxGeometry(.78, .07, .32), '#e06a5a', 0, -2.38, 0)]); const p = near(d, f, x, .1); this.seat(s, 0, -2.46, 0, 0, p, 'Swing'); const seat = this.seats[this.seats.length - 1]; seat.amp = 0; this.ticks.push((t, dt) => { seat.amp += ((seat.taken ? .62 : .05) - seat.amp) * min(1, dt * .7); s.rotation.x = sin(t * 2.05 + i * 1.4) * seat.amp; }); });
  }
  wishes() {
    const d = P.wish, f = toward(d, P.house), g = this.spot(d, f); this.solids.push([d, .6]);
    this.solid(g, [put(new T.CylinderGeometry(.62, .72, .4, 20), '#c9c4d6', 0, .16, 0), put(new T.CylinderGeometry(.5, .5, .06, 20), '#8d889f', 0, .37, 0)]);
    const ls = [[0, .75, 0, '#ffb86b'], [.3, .62, .18, '#ff8fa3'], [-.28, .6, .16, '#c3aef0']].map(([x, y, z, c]) => { const m = this.solid(g, [put(new T.SphereGeometry(.2, 14, 12), c, 0, 0, 0, 1, 1.2, 1), put(new T.CylinderGeometry(.1, .1, .06, 12), '#fff1dc', 0, -.23, 0)], { lit: true }); m.position.set(x, y, z); return m; }), hl = this.halo('#ffb86b', 2.8, .5 * this.hour.glow); hl.position.y = .7; g.add(hl); this.ticks.push(t => ls.forEach((m, i) => { m.position.y = .66 + sin(t * 1.6 + i * 2) * .05 + i * .02; }));
    this.things.push({ d, r: 2, label: 'Send up a wish', act: 'lantern' });
  }
  // On the far side: a crescent to sit on, among glowing flowers.
  moonseat() {
    const d = P.moon, f = toward(d, P.wish), g = this.spot(d, f); this.solids.push([d, .55]); const s = new T.Shape(); s.absarc(0, 0, 1.45, -2.35, 2.35, false); s.absarc(.62, 0, 1.13, 1.95, -1.95, true);
    const c = new T.ExtrudeGeometry(s, { depth: .3, bevelEnabled: true, bevelSize: .07, bevelThickness: .07, bevelSegments: 3, curveSegments: 30 }); const m = this.solid(g, [put(c, '#ffe9a8', 0, 1.32, .15, 1, 1, 1, 0, PI, PI / 2)], { lit: true }); const hl = this.halo('#ffe08a', 6, .4); hl.position.y = 1.2; g.add(hl); this.seat(m, -.36, .2, 0, 0, d, 'Sit on the moon'); this.seat(m, .36, .2, 0, 0, d, 'Sit on the moon'); this.ticks.push(t => { m.rotation.z = sin(t * .8) * .05; m.position.y = .02 + sin(t * .9) * .03; });
  }
  camp() {
    const d = P.camp, f = toward(d, P.pond), g = this.spot(d, f); this.solids.push([near(d, f, 0, -.35), 1.15]);
    const a = new T.CylinderGeometry(1.25, 1.25, 1.9, 3, 1); this.solid(g, [put(a, '#ffd166', 0, .55, -.35, 1, 1, .95, PI / 2, PI, 0), put(new T.CylinderGeometry(.55, .55, 1.92, 3, 1), '#8a5a44', 0, .28, -.33, 1, 1, .95, PI / 2, PI, 0)]);
    [-1.35, 1.35].forEach((x, i) => { const p = near(d, f, x, 1.25), h = this.spot(p, toward(p, POLE)); this.solid(h, [put(new T.SphereGeometry(.46, 18, 14), ['#ff8fa3', '#6cb8f6'][i], 0, .16, 0, 1.1, .55, 1), put(new T.SphereGeometry(.05, 8, 6), '#fff', 0, .41, 0)]); this.seat(h, 0, .28, .06, 0, p, 'Flop on a cushion'); }); this.lamp(near(d, f, 2.1, -.6));
  }
  nature() {
    const h = this.hour, r = rng(31), o = new T.Object3D(), k = new T.Color(), list = [], clear = (d, m = 0) => dist(d, POLE) > 6.4 + m && dist(d, P.pond) > POND + 1.1 + m && ['fire', 'house', 'hop', 'tree', 'wish', 'moon', 'camp'].every(x => dist(d, P[x]) > (x === 'tree' ? 4.3 : 3.5) + m);
    const any = () => new V3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    const bark = this.name === 'night' ? '#6d5a72' : '#a06f52', trunk = [[.1, .14, .6, .25], [.1, .15, .9, .4], [.08, .12, .8, .35]], kinds = [
      [...[[.78, .7, .85], [.6, .65, 1.28], [.4, .6, 1.7]].map(([a, b, y], i) => put(new T.ConeGeometry(a, b + .25, 16), ['#e6e6e6', '#f3f3f3', '#fff'][i], 0, y, 0))],
      [put(new T.SphereGeometry(.68, 16, 12), '#fff', 0, 1.35, 0, 1, .95, 1), put(new T.SphereGeometry(.42, 14, 10), '#eee', .42, 1.1, .2), put(new T.SphereGeometry(.4, 14, 10), '#f3f3f3', -.4, 1.18, -.12)],
      [put(new T.SphereGeometry(.5, 16, 12), '#fff', 0, 1.35, 0, .9, 1.5, .9)]];
    const groves = kinds.map(() => []); for (let i = 0, n = 0; n < 62 && i < 900; i++) { const d = any(); if (!clear(d) || list.some(q => q.dot(d) > cos(1.75 / R))) continue; list.push(d); groves[floor(r() * 3)].push({ d, s: .85 + r() * .75, a: r() * 7, p: r() * 7 }); this.solids.push([d, .38, 2.6, .85]); n++; }
    groves.forEach((gr, i) => { const m = new T.InstancedMesh(merge(kinds[i]), mat, gr.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; const [r1, r2, th, ty] = trunk[i], stem = new T.InstancedMesh(merge([put(new T.CylinderGeometry(r1, r2, th, 9), bark, 0, ty, 0)]), mat, gr.length); stem.castShadow = true; stem.frustumCulled = false; this.scene.add(m, stem); gr.forEach((e, j) => { m.setColorAt(j, k.set(h.tree[i]).offsetHSL((r() - .5) * .035, 0, (r() - .5) * .07)); e.q = new T.Quaternion(); face(e.q, e.d, tangent(new V3(sin(e.a), cos(e.a * 2), cos(e.a)), e.d)); e.y = R + height(e.d); });
      this.ticks.push(t => { const b = Beat.level; gr.forEach((e, j) => { const s = e.s * (1 + b * Beat.hit * .045), w = sin(t * 1.1 + e.p) * .025 + b * sin(Beat.n * PI + e.p) * .03; o.position.copy(e.d).multiplyScalar(e.y); o.quaternion.copy(e.q).multiply(Q1.setFromAxisAngle(ZA, w)); o.scale.set(e.s * (1 + b * Beat.hit * .02), s * (1 - b * Beat.hit * .08), e.s); o.updateMatrix(); m.setMatrixAt(j, o.matrix); stem.setMatrixAt(j, o.matrix); }); m.instanceMatrix.needsUpdate = stem.instanceMatrix.needsUpdate = true; }); });
    const petal = (c, mid) => merge([put(new T.CylinderGeometry(.013, .013, .2, 5), '#5fae72', 0, .1, 0), ...[0, 1, 2, 3, 4].map(i => put(new T.SphereGeometry(.055, 5, 3), c, cos(i * 1.257) * .062, .21, sin(i * 1.257) * .062, 1, .45, 1)), put(new T.SphereGeometry(.04, 5, 3), mid, 0, .225, 0)]);
    const scatter = (geo, n, ok, size) => { const m = new T.InstancedMesh(geo, mat, n); let c = 0; for (let i = 0; i < n * 12 && c < n; i++) { const d = any(); if (!ok(d)) continue; o.position.copy(d).multiplyScalar(R + height(d) - .01); face(o.quaternion, d, tangent(any(), d)); o.scale.setScalar(size * (.7 + r() * .7)); o.updateMatrix(); m.setMatrixAt(c++, o.matrix); } m.count = c; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); return m; };
    const open = d => dist(d, POLE) > 5 && dist(d, P.pond) > POND + .8 && dist(d, P.fire) > 2.5 && dist(d, P.house) > 2.3;
    this.petal = petal; const n = this.mobile ? 50 : 95; [['#ff8fa3', '#fff1a8'], ['#fff6e6', '#ffc94d'], ['#ffd166', '#ff9f5a'], ['#b79cf2', '#fff1a8'], ['#8fc9ff', '#fff6e6']].forEach(([a, b]) => scatter(petal(a, b), n, d => open(d) && sin(d.x * 9 + a.length) + cos(d.z * 8 + parseInt(a[1], 16)) > -.2, 1.15));
    const g0 = new T.Color(h.grass[0]), blade = merge([-1, 0, 1].map(i => put(new T.ConeGeometry(.032, .26 + (i ? 0 : .08), 5), g0.clone().offsetHSL(0, .02, i * .02 - .06), i * .055, .11, 0, 1, 1, 1, 0, 0, -i * .34))); scatter(blade, this.mobile ? 420 : 900, open, 1);
    scatter(merge([put(new T.SphereGeometry(.26, 10, 8), '#aaa5ba', 0, .07, 0, 1.2, .75, 1), put(new T.SphereGeometry(.15, 9, 7), '#bdb8cb', .26, .04, .1, 1.1, .8, 1)]), 34, d => clear(d, -1), 1);
    // Flowers that glow, more of them on the far side.
    const gm = new T.MeshBasicMaterial({ vertexColors: true, fog: false }), gf = new T.InstancedMesh(merge([put(new T.CylinderGeometry(.015, .015, .34, 5), '#4f9f88', 0, .17, 0), put(new T.SphereGeometry(.085, 10, 8), '#9ff2e0', 0, .38, 0, 1, 1.25, 1)]), gm, 70); let c = 0; for (let i = 0; i < 2000 && c < 70; i++) { const d = any(); if (dist(d, P.moon) > 11 || dist(d, P.moon) < 1.5 || !open(d)) continue; o.position.copy(d).multiplyScalar(R + height(d)); face(o.quaternion, d, tangent(any(), d)); o.scale.setScalar(.7 + r() * .8); o.updateMatrix(); gf.setMatrixAt(c++, o.matrix); } gf.count = c; gf.frustumCulled = false; this.scene.add(gf);
  }
  air() {
    const h = this.hour, r = rng(5);
    // Clouds going round.
    for (let i = 0; i < 9; i++) { const pivot = new T.Group(), parts = []; const n = 3 + floor(r() * 3); for (let j = 0; j < n; j++) parts.push(put(new T.SphereGeometry(.7 + r() * .55, 14, 10), '#ffffff', (j - n / 2) * .85, r() * .3, r() * .5, 1, .62, 1)); const m = new T.Mesh(merge(parts), this._cloud || (this._cloud = new T.MeshLambertMaterial({ color: h.stars === 1 ? '#8b93d0' : '#fff', emissive: h.sky[2], emissiveIntensity: .22, fog: false }))); m.position.y = R + 7.5 + r() * 3.5; pivot.add(m); pivot.rotation.set(r() * 7, r() * 7, r() * 7); this.scene.add(pivot); const ax = new V3(r() - .5, r() - .5, r() - .5).normalize(), sp = .012 + r() * .014; this.ticks.push((t, dt) => pivot.rotateOnWorldAxis(ax, dt * sp)); }
    // Fireflies, or drifting petals by day.
    const n = this.mobile ? 60 : 110, base = [], p = new Float32Array(n * 3), g = new T.BufferGeometry(); for (let i = 0; i < n; i++) base.push([new V3(r() - .5, r() - .5, r() - .5).normalize(), .5 + r() * 2.2, r() * 9]); g.setAttribute('position', new T.BufferAttribute(p, 3)); const m = new T.PointsMaterial({ map: this.glow, color: h.stars ? '#ffeaa0' : '#fff', size: h.stars ? .34 : .2, transparent: true, depthWrite: false, blending: T.AdditiveBlending }), pts = new T.Points(g, m); pts.frustumCulled = false; this.scene.add(pts);
    this.ticks.push(t => { for (let i = 0; i < n; i++) { const [d, y, k] = base[i]; V.set(d.x + sin(t * .21 + k) * .06, d.y + cos(t * .17 + k * 2) * .06, d.z + sin(t * .19 + k * 3) * .06).normalize().multiplyScalar(R + .4 + y + sin(t * .8 + k) * .3); p[i * 3] = V.x; p[i * 3 + 1] = V.y; p[i * 3 + 2] = V.z; } g.attributes.position.needsUpdate = true; m.opacity = (h.stars ? .75 : .5) + Beat.hit * Beat.level * .25; });
  }
  effects() {
    // Flowers that grow where people dance.
    const n = 90, geo = this.petal('#ffffff', '#ffd166'), m = new T.InstancedMesh(geo, mat, n), o = new T.Object3D(), k = new T.Color(); m.frustumCulled = false; this.scene.add(m); const b = this.blooms = Array.from({ length: n }, () => ({ age: 99, d: new V3(0, 1, 0), q: new T.Quaternion() })); let next = 0; for (let i = 0; i < n; i++) m.setColorAt(i, k.set('#fff'));
    this.bloom = d => { const e = b[next], a = Math.random() * 7; xa.set(Math.random() - .5, Math.random() - .5, Math.random() - .5); e.d.copy(d).addScaledVector(xa, 1.3 / R * 1.6).normalize(); if (dist(e.d, P.pond) < POND + .3) return; e.age = 0; e.y = R + height(e.d) + (dist(e.d, POLE) < DISC ? .1 : 0); face(e.q, e.d, tangent(new V3(cos(a), sin(a), .4), e.d)); m.setColorAt(next, k.setHSL(Math.random(), .75, .78)); m.instanceColor.needsUpdate = true; next = (next + 1) % n; };
    this.ticks.push((t, dt) => { b.forEach((e, i) => { e.age += dt; const s = e.age > 24 ? 0 : min(1, e.age * 2.4) * (1 + sin(min(1, e.age * 2.4) * PI) * .35) * min(1, (24 - e.age) / 2) * 1.45; o.position.copy(e.d).multiplyScalar(e.y || R); o.quaternion.copy(e.q); o.scale.setScalar(s || .0001); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.instanceMatrix.needsUpdate = true; });
    // Sparks: for notes, high fives, landings, fireworks.
    const pn = 700, pos = new Float32Array(pn * 3).fill(0), pc = new Float32Array(pn * 3), pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pos, 3)); pg.setAttribute('color', new T.BufferAttribute(pc, 3)); const pts = new T.Points(pg, new T.PointsMaterial({ map: this.glow, size: .42, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); pts.frustumCulled = false; this.scene.add(pts); const ps = Array.from({ length: pn }, () => ({ life: 0, v: new V3(), c: new T.Color(), up: new V3() })); let pi = 0;
    this.burst = (at3, count, color, speed, life = 1, fall = 3) => { for (let i = 0; i < count; i++) { const e = ps[pi]; e.life = e.full = life * (.6 + Math.random() * .6); e.v.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(speed * (.55 + Math.random() * .6)); e.up.copy(at3).normalize(); e.fall = fall; e.c.set(Array.isArray(color) ? color[i % color.length] : color); pos.set([at3.x, at3.y, at3.z], pi * 3); pi = (pi + 1) % pn; } };
    this.ticks.push((t, dt) => { for (let i = 0; i < pn; i++) { const e = ps[i], j = i * 3; if (e.life <= 0) { if (pc[j] || pc[j + 1] || pc[j + 2]) pc[j] = pc[j + 1] = pc[j + 2] = 0; continue; } e.life -= dt; e.v.addScaledVector(e.up, -e.fall * dt).multiplyScalar(exp(-dt * 1.3)); pos[j] += e.v.x * dt; pos[j + 1] += e.v.y * dt; pos[j + 2] += e.v.z * dt; const f = max(0, e.life / e.full); pc[j] = e.c.r * f; pc[j + 1] = e.c.g * f; pc[j + 2] = e.c.b * f; } pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true; });
    this.wishesUp = [];
    this.ticks.push((t, dt) => { this.wishesUp = this.wishesUp.filter(w => { w.age += dt; w.g.position.copy(w.d).multiplyScalar(R + 1.2 + w.age * .75 + w.age * w.age * .012).addScaledVector(w.s, sin(w.age * .7) * .7); w.h.material.opacity = .75 * min(1, (26 - w.age) / 5); if (w.age > 26) { w.g.traverse(o => { if (o.geometry && o.isMesh) o.geometry.dispose(); }); w.g.removeFromParent(); return false; } return true; }); });
  }
  lantern(d, f, i) { if (this.wishesUp.length > 40) return; const g = new T.Group(), c = ['#ffb86b', '#ff8fa3', '#ffe08a', '#c3aef0', '#8fe3d0'][i % 5]; this.solid(g, [put(new T.SphereGeometry(.24, 14, 12), c, 0, 0, 0, 1, 1.25, 1), put(new T.CylinderGeometry(.12, .12, .07, 12), '#fff1dc', 0, -.29, 0)], { lit: true }); const h = this.halo(c, 2.3, .75); g.add(h); g.quaternion.setFromUnitVectors(POLE, d); this.scene.add(g); this.wishesUp.push({ g, h, d: near(d, f, 0, .5), s: xa.crossVectors(d, f).normalize().clone(), age: 0 }); }
  fireworks(d) { let i = 0; const go = () => { if (this.gone) return; const p = near(d, toward(d, POLE.clone().add(ZA).normalize()), (Math.random() - .5) * 14, (Math.random() - .5) * 14).multiplyScalar(R + 6 + Math.random() * 4); this.burst(p, 75, [['#ff8fa3', '#ffd166'], ['#8fe3d0', '#fff'], ['#c3aef0', '#ff8fa3'], ['#ffd166', '#fff6e6']][i % 4], 6, 1.6, 1.6); Sound.play(160, .5, .5, 'triangle', 50); if (++i < 9) setTimeout(go, 260 + Math.random() * 260); }; go(); }
  // Ten golden notes hidden around the planet, the same places for everyone in the party.
  notes(seed) {
    const r = rng(seed), q = new T.Shape(); q.absellipse(0, 0, .17, .13, 0, PI * 2, false, .3); const ex = { depth: .07, bevelEnabled: true, bevelSize: .02, bevelThickness: .02, bevelSegments: 2 }; const geo = merge([put(new T.ExtrudeGeometry(q, ex), '#ffcf4a', -.02, 0, -.035), put(new T.BoxGeometry(.05, .56, .07), '#ffcf4a', .125, .3, 0), put(new T.SphereGeometry(.1, 12, 8), '#ffcf4a', .21, .5, 0, 1.2, .7, .5, 0, 0, -.6)]); this.gold = [];
    for (let i = 0; i < 400 && this.gold.length < 10; i++) { const d = new V3(r() - .5, r() - .5, r() - .5).normalize(); if (this.solids.some(([c, x]) => dist(c, d) < x + .7) || dist(d, P.pond) < POND || this.gold.some(e => dist(e.d, d) < 7)) continue; const g = new T.Group(), m = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true })); g.add(m, this.halo('#ffd45a', 1.6, .55)); g.quaternion.setFromUnitVectors(POLE, d); this.scene.add(g); const e = { d, g, y: R + height(d) + .85, got: false }; this.gold.push(e); this.ticks.push(t => { g.position.copy(d).multiplyScalar(e.y + sin(t * 2 + i) * .1); m.rotation.y = t * 1.8 + i; }); }
  }
  tick(t, dt, up) { for (const f of this.ticks) f(t, dt, up); }
}
const V = new V3(), Q1 = new T.Quaternion(), Q2 = new T.Quaternion(), ZA = new V3(0, 0, 1), V2 = new V3(), M2 = new T.Matrix4(), SC = new V3();

/* ---- Icons ---- */
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  dance: I('<circle cx="13" cy="4.5" r="2"/><path d="M5 9l4.5-1.5L14 9l4-3M10 8l-.5 6 4 2-.5 5M9.5 14 6 20"/>'), wave: I('<path d="M7 12V6.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v4.5a7 7 0 0 1-12.3 4.5L4 15a1.6 1.6 0 0 1 2.5-2L8 14.5"/>'),
  cheer: I('<path d="M12 3v3M4.5 6 6.5 8M19.5 6l-2 2M5 20l3.5-9 6 6L5 20zM17 12l3-.5M15 14.5l3 2.5"/>'), sit: I('<path d="M6 4v9h9l1 7M6 20v-7M6 9h6"/>'), jump: I('<path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/>'), chat: I('<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.6A7.5 7.5 0 1 1 20 12z"/>'),
  smile: I('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>'), shirt: I('<path d="M9 4 4 7l1.8 3.5L8 9.5V20h8V9.5l2.2 1L20 7l-5-3a3 3 0 0 1-6 0z"/>'), queue: I('<path d="M4 7h10M4 12h10M4 17h6M18 7v9.5"/><circle cx="16" cy="17" r="2.2"/>'), song: I('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'), help: I('<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.5a2.3 2.3 0 1 1 3.2 2.2c-.7.3-1 .800-1 1.6M12 16.5h.01"/>'), sound: I('<path d="M4 10v4h3l5 4V6l-5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'), quiet: I('<path d="M4 10v4h3l5 4V6l-5 4zM16.5 10l4 4M20.5 10l-4 4"/>'), send: I('<path d="M5 12h13M12.5 6.5 18 12l-5.5 5.5"/>'), pause: I('<path d="M9 6v12M15 6v12"/>'), play: I('<path d="M8 5.5v13l10-6.5z"/>'), next: I('<path d="M6 6v12l9-6zM18 6v12"/>'),
};

/* ---- Being there ---- */
const Planet = {
  open: false, el: null, w: null, people: new Map(), keys: new Set(), events: [], since: -1,

  async show() {
    if (this.open || !Party.active) return;
    let test; try { test = document.createElement('canvas').getContext('webgl2'); } catch (e) { /* none */ }
    if (!test) { UI.toast("This device can't show 3D pictures (WebGL is off), so the planet can't open here"); return; }
    const x = test.getExtension('WEBGL_lose_context'); if (x) x.loseContext();
    this.open = true; this.id = Party.v.id; this.busyUntil = 0; this.since = -1; this.events = []; this.ask = null; this.go = null; this.goldN = 0; this.panel = null; this.typing = false; this.lastFocus = document.activeElement;
    this.frame();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 60)));
    if (!this.open) return;
    try { const hour = hourName(); let seed = 7; for (const c of this.id) seed = (seed * 31 + c.charCodeAt(0)) % 2147483646 + 1; this.w = new World(this.canvas, hour, seed); }
    catch (e) { console.error(e); this.shut(); UI.toast("The planet couldn't be drawn on this device"); return; }
    let look = null; try { look = (await api('/api/party/look')).look; } catch (e) { /* the one from their name */ }
    if (!this.open) return;
    this.first = !look; this.look = AV.clean(look || AV.fromName(U.username));
    // Land by the record, at a place of one's own.
    let a = 0; for (const c of U.username) a = (a * 31 + c.charCodeAt(0)) % 360;
    const d = at(24, a), me = this.me = { user: U.username, mine: true, av: AV.make(this.look), d, f: toward(d, POLE), cf: toward(d, POLE), z: 0, vz: 0, act: 'idle', seat: -1, stride: 0, speed: 0, floor: R };
    this.w.scene.add(me.av.group); this.tag(me); this.people.set(U.username, me);
    this.view = { yaw: 0, pitch: .46, far: 7.6, fly: REDUCED.matches ? 1 : 0, shift: 0, up: 0 };
    if (AX.Vis) AX.Vis.E.attach(); Sound.open();
    this.last = performance.now(); this.t0 = this.last; this.slow = 0; this.frames = 0;
    this.raf = requestAnimationFrame(n => this.loop(n)); this.exchange(); this.now();
    this.el.classList.add('ready');
    if (this.first) setTimeout(() => this.open && this.maker(), REDUCED.matches ? 200 : 2700); else if (store.get('axdio_planet_seen') !== '1') this.help(true);
  },
  hide() { if (!this.open) return; if (this.back) { const b = this.back; this.back = null; b(); } else this.shut(); },
  shut() {
    if (!this.open) return;
    this.open = false; this.back = null; cancelAnimationFrame(this.raf); clearTimeout(this.net); clearInterval(this.nowT); clearTimeout(this.saveT); if (this.dirty) this.saveLook();
    if (Party.active && Party.v.id === this.id) api(`/api/party/${this.id}/world`, { leave: true }).catch(() => {});
    this.off.forEach(f => f()); Sound.close(); document.body.classList.remove('on-planet');
    for (const p of this.people.values()) AV.dispose(p.av); this.people.clear(); this.keys.clear();
    const el = this.el, w = this.w; this.w = null; this.el = null; el.classList.add('out'); if (w) { w.gone = true; w.dispose(); } setTimeout(() => el.remove(), 450);
    if (this.lastFocus && this.lastFocus.isConnected) this.lastFocus.focus({ preventScroll: true });
    Party.paint();
  },

  /* ---- The frame: buttons, panels, fingers and keys ---- */
  frame() {
    const h = HOURS[hourName()], el = this.el = document.createElement('div'); el.id = 'planet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The party planet'); el.style.setProperty('--sky', `linear-gradient(${h.sky.join(',')})`);
    const b = (a, icon, label, more = '') => `<button type="button" data-pl="${a}" aria-label="${label}" title="${label}" ${more}>${IC[icon]}</button>`;
    el.innerHTML = `<canvas tabindex="-1"></canvas><div class="pl-tags"></div><div class="pl-veil"><b>Flying to the planet</b><i></i></div>
      <header class="pl-top"><button type="button" class="pl-party" data-pl="party"><span class="pl-dot"></span><b></b><small></small></button><span class="pl-gold" hidden></span><div class="pl-r">${b('maker', 'shirt', 'Your avatar')}${b('sound', Sound.on ? 'sound' : 'quiet', 'Planet sounds')}${b('help', 'help', 'How it works')}${b('close', 'close', 'Leave the planet')}</div></header>
      <button type="button" class="pl-ask" hidden></button><button type="button" class="pl-along" data-pl="along" hidden>Tap to hear the music</button><div class="pl-stick" hidden><i></i></div>
      <footer class="pl-bot"><div class="pl-now"><button type="button" class="pl-cover" data-pl="party" aria-label="The party"></button><div><b></b><small></small><span><i></i></span></div>${b('toggle', 'pause', 'Pause')}${b('next', 'next', 'Next song')}</div>
        <div class="pl-pop" hidden></div>
        <div class="pl-acts">${b('dances', 'dance', 'Dance')}${b('faces', 'smile', 'React')}${b('wave', 'wave', 'Wave')}${b('cheer', 'cheer', 'Cheer')}${b('sit', 'sit', 'Sit down')}${b('jump', 'jump', 'Jump')}${b('chat', 'chat', 'Chat')}${b('songs', 'song', 'Add a song')}</div>
        <form class="pl-say" hidden><input maxlength="300" placeholder="Say something" autocomplete="off" aria-label="Say something to the party"><button aria-label="Send">${IC.send}</button></form></footer>
      <aside class="pl-side" hidden></aside><div class="pl-live" aria-live="polite"></div>`;
    document.body.appendChild(el); document.body.classList.add('on-planet');
    this.canvas = el.querySelector('canvas'); this.tags = el.querySelector('.pl-tags'); this.askEl = el.querySelector('.pl-ask'); this.side = el.querySelector('.pl-side'); this.pop = el.querySelector('.pl-pop'); this.sayEl = el.querySelector('.pl-say'); this.stick = el.querySelector('.pl-stick');
    this.off = []; const on = (t, e, f, o) => { t.addEventListener(e, f, o); this.off.push(() => t.removeEventListener(e, f, o)); };
    on(el, 'click', e => this.click(e)); on(this.askEl, 'click', () => this.use());
    on(this.sayEl, 'submit', e => { e.preventDefault(); const i = this.sayEl.querySelector('input'), t = i.value.trim(); if (t) { i.value = ''; Party.say(t); } this.say(false); });
    on(window, 'keydown', e => this.key(e, true), true); on(window, 'keyup', e => this.key(e, false), true); on(window, 'blur', () => this.keys.clear());
    on(window, 'resize', () => this.w && this.w.resize()); on(document, 'visibilitychange', () => { this.keys.clear(); this.last = performance.now(); this.poke(); });
    on(this.canvas, 'webglcontextlost', e => { e.preventDefault(); if (this.open) { this.hide(); UI.toast('The 3D picture stopped. Open the planet again to go back'); } });
    this.fingers(on);
    if (UI.planetBack) this.back = UI.planetBack(() => { this.back = null; this.shut(); });
    this.nowT = setInterval(() => this.now(), 500); this.canvas.focus({ preventScroll: true });
  },
  click(e) {
    const b = e.target.closest('[data-pl]'); if (!b || !this.w && b.dataset.pl !== 'close') return;
    const a = b.dataset.pl; haptic(8); if (a !== 'chat' && !this.side.contains(b)) this.canvas.focus({ preventScroll: true });
    if (a === 'close') this.hide(); else if (a === 'side-close') this.sidebar(null); else if (a === 'maker') this.maker(); else if (a === 'party') this.party(); else if (a === 'songs') this.songs(); else if (a === 'help') this.help();
    else if (a === 'sound') { const on = Sound.toggle(); b.innerHTML = on ? IC.sound : IC.quiet; UI.toast(on ? 'Planet sounds on' : 'Planet sounds off'); }
    else if (a === 'dances' || a === 'faces') this.popup(a); else if (a === 'act') { this.act(b.dataset.a); } else if (a === 'react') { Party.op('react', { emoji: b.dataset.e }); this.popup(null); }
    else if (a === 'wave' || a === 'cheer') this.act(a); else if (a === 'sit') this.sit(); else if (a === 'jump') this.jump(); else if (a === 'chat') this.say(this.sayEl.hidden);
    else if (a === 'toggle') Party.op(Party.v.state.playing ? 'pause' : 'resume'); else if (a === 'next') Party.op('next'); else if (a === 'along') Party.listenAlong();
    else if (a === 'opt') { this.look = AV.clean({ ...this.look, [b.dataset.k]: +b.dataset.v }); this.wear(b.dataset.k); } else if (a === 'tab') { this.tab = b.dataset.k; this.drawMaker(); } else if (a === 'dice') { this.look = AV.clean(AV.random()); this.wear(); } else if (a === 'add') this.add(b);
  },
  popup(kind) {
    const p = this.pop; if (!kind || this.popKind === kind && !p.hidden) { p.hidden = true; this.popKind = null; return; }
    this.popKind = kind; p.hidden = false;
    p.innerHTML = kind === 'dances' ? AV.DANCES.map(([k, n], i) => `<button type="button" data-pl="act" data-a="${k}"><kbd>${i + 1}</kbd>${n}</button>`).join('') : (Party.v.reactions || []).map(e => `<button type="button" class="e" data-pl="react" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('');
  },
  say(on) { this.sayEl.hidden = !on; if (on) { this.popup(null); this.sayEl.querySelector('input').focus(); } else this.canvas.focus({ preventScroll: true }); },
  key(e, down) {
    if (document.querySelector('.modal-wrap, #layers .dialog, #layers .sheet')) return;
    const t = e.target, typing = t && t.closest && t.closest('input, textarea, select, [contenteditable]');
    if (typing) { if (down && e.key === 'Escape') { e.stopPropagation(); t.blur(); if (this.sayEl.contains(t)) this.say(false); } this.keys.clear(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || /^(F\d|Media)/.test(e.key)) return;
    e.stopPropagation(); const c = e.code || '', focused = t && t.closest && t.closest('#planet button');
    if (!down) { this.keys.delete(c); return; }
    if (focused && (c === 'Enter' || c === 'Space')) return;            // a focused button is pressed
    if (/^(Arrow|Space)/.test(c)) e.preventDefault();
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(c)) { this.keys.add(c); if (!c.startsWith('Shift')) this.go = null; return; }
    if (e.repeat) return;
    if (c === 'Space') this.jump(); else if (c === 'KeyE') this.use(); else if (c === 'Enter' || c === 'KeyT') { e.preventDefault(); this.say(true); } else if (/^(Digit|Numpad)[1-6]$/.test(c)) this.act('dance' + c.slice(-1)); else if (c === 'KeyF') this.act('wave'); else if (c === 'KeyC') this.act('cheer'); else if (c === 'KeyX') this.sit(); else if (c === 'KeyQ') this.popup('faces');
    else if (c === 'Escape') { if (!this.side.hidden) this.sidebar(null); else if (!this.pop.hidden) this.popup(null); else this.hide(); }
  },
  // One finger low on the left walks, any other looks around, two zoom; a tap (or click) goes there.
  fingers(on) {
    const c = this.canvas, live = new Map(); let pinch = 0;
    on(c, 'pointerdown', e => { if (!this.w) return; c.setPointerCapture(e.pointerId); const walk = e.pointerType !== 'mouse' && e.clientX < innerWidth * .5 && e.clientY > innerHeight * .4 && ![...live.values()].some(p => p.walk); live.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), walk, far: 0 }); pinch = 0; if (document.activeElement && this.sayEl.contains(document.activeElement)) this.say(false); });
    on(c, 'pointermove', e => {
      const p = live.get(e.pointerId); if (!p || !this.view) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.far = max(p.far, Math.hypot(p.x - p.x0, p.y - p.y0));
      if (p.walk) { if (p.far < 9) return; const x = p.x - p.x0, y = p.y - p.y0, l = Math.hypot(x, y), k = min(1, 52 / l); this.thumb = [x * k / 52, -y * k / 52]; this.go = null; this.stick.hidden = false; this.stick.style.transform = `translate(${p.x0}px,${p.y0}px)`; this.stick.firstChild.style.transform = `translate(${x * k}px,${y * k}px)`; return; }
      const look = [...live.values()].filter(q => !q.walk);
      if (look.length > 1) { const s = Math.hypot(look[0].x - look[1].x, look[0].y - look[1].y); if (pinch) this.view.far = clamp(this.view.far * pinch / s, 3.2, 17); pinch = s; return; }
      if (p.far > 6) { this.view.yaw -= dx * .0062; this.view.pitch = clamp(this.view.pitch + dy * .0045, .06, 1.25); this.view.held = performance.now(); }
    });
    const up = e => { const p = live.get(e.pointerId); if (!p) return; live.delete(e.pointerId); pinch = 0; if (p.walk) { this.thumb = null; this.stick.hidden = true; } if (e.type === 'pointerup' && p.far < 9 && performance.now() - p.t < 400) this.tap(e.clientX, e.clientY); };
    on(c, 'pointerup', up); on(c, 'pointercancel', up); on(c, 'wheel', e => { e.preventDefault(); if (this.view) this.view.far = clamp(this.view.far * exp(e.deltaY * .0011), 3.2, 17); }, { passive: false });
  },
  tap(x, y) {
    if (!this.me) return; const cam = this.w.cam, dir = V.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, .5).unproject(cam).sub(cam.position).normalize().clone(), o = cam.position;
    for (const p of this.people.values()) if (!p.mine) { V2.copy(p.av.group.position).addScaledVector(p.d, .75).sub(o); const k = V2.dot(dir); if (k > 0 && V2.addScaledVector(dir, -k).length() < .6) { this.go = { d: p.d.clone(), person: p.user, t: 0 }; return; } }
    const b = o.dot(dir), c = o.lengthSq() - (R + .1) ** 2, q = b * b - c; if (q < 0) return; const d = o.clone().addScaledVector(dir, -b - sqrt(q)).normalize();
    let seat = null, best = .85; for (const s of this.w.seats) { const k = dist(s.d, d); if (k < best && !s.taken) { best = k; seat = s; } }
    this.go = { d: seat ? seat.d.clone() : d, seat, t: 0 };
  },

  /* ---- What one can do ---- */
  poke() { if (!this.open || !this.me) return; this.busyUntil = performance.now() + 900; if (!this.flying) { clearTimeout(this.net); this.net = setTimeout(() => this.exchange(), 25); } else this.again = true; },
  stand() { const m = this.me; if (m.seat >= 0) { const s = this.w.seats[m.seat]; s.taken = null; m.seat = -1; m.d = near(s.d, m.f, 0, .75); m.z = .3; m.vz = 1.5; } m.act = 'idle'; m.until = 0; },
  act(a) { const m = this.me; if (!m) return; if (m.act === a && a.startsWith('dance')) { m.act = 'idle'; } else { if (m.seat >= 0 || m.act === 'sit') this.stand(); m.act = a; m.until = a.startsWith('dance') ? 0 : performance.now() + 2300; } this.go = null; this.poke(); },
  sit(seat) {
    const m = this.me; if (!m) return; if (m.seat >= 0 || m.act === 'sit') { this.stand(); this.poke(); return; }
    if (!seat) { let best = 1.7; for (const s of this.w.seats) if (!s.taken && dist(s.d, m.d) < best) { best = dist(s.d, m.d); seat = s; } }
    m.act = 'sit'; m.until = 0; this.go = null; if (seat && !seat.taken) { m.seat = seat.i; seat.taken = m.user; Sound.play(220, .25, .25); } this.poke();
  },
  jump() { const m = this.me; if (!m) return; if (m.seat >= 0 || m.act === 'sit') this.stand(); if (m.z > .02) return; m.vz = 6.4; m.air = true; Sound.play(300, .22, .35, 'sine', 560); this.events.push({ k: 'jump' }); this.poke(); },
  use() {
    const a = this.ask; if (!a) return; if (a.seat) this.sit(a.seat); else if (a.act === 'songs') this.songs(); else if (a.act === 'stand') { this.stand(); this.poke(); }
    else if (a.act === 'lantern') { if (performance.now() < (this.wishAt || 0)) return; this.wishAt = performance.now() + 1500; this.happens('lantern', this.me); this.events.push({ k: 'lantern' }); this.poke(); }
    else if (a.person) { this.events.push({ k: 'five', to: a.person }); this.happens('five', this.me, a.person); this.poke(); }
  },
  happens(k, p, to) {
    if (!p) return; const pos = p.av.group.position.clone().addScaledVector(p.d, 1.2), vol = this.loud(p.d);
    if (k === 'jump' && !p.mine) { if (p.z < .05) { p.vz = 6.4; p.air = true; } }
    if (k === 'lantern') { this.w.lantern(p.d, p.f, floor(Math.random() * 5)); Sound.chord([523.25, 659.25, 783.99], .09, .4 * vol); }
    if (k === 'five') { const q = this.people.get(to); if (!q) return; for (const [x, y] of [[p, q], [q, p]]) { if (x.seat < 0) { x.f = toward(x.d, y.d); if (x.gf) x.gf.copy(x.f); } x.five = performance.now() + 650; } pos.lerp(q.av.group.position.clone().addScaledVector(q.d, 1.2), .5); this.w.burst(pos, 26, ['#ffd166', '#ff8fa3', '#8fe3d0'], 3, .8); Sound.play(900, .12, .6 * vol, 'square', 300); if (to === U.username) { haptic(30); this.live(`${Party.nameOf(p.user)} gave you a high five`); } }
    if (k === 'stars') { this.w.fireworks(this.me.d); if (!p.mine) UI.toast(`${Party.nameOf(p.user)} found every golden note!`); }
  },
  live(t) { const l = this.el && this.el.querySelector('.pl-live'); if (l) l.textContent = t; },
  loud(d) { return clamp(1.15 - dist(d, this.me.d) / 13, 0, 1); },

  /* ---- Moving over the ball ---- */
  walk(m, dir, speed, dt) { const k = xa.crossVectors(m.d, dir).normalize(), q = Q2.setFromAxisAngle(k, speed * dt / R); m.d.applyQuaternion(q).normalize(); tangent(m.f.applyQuaternion(q), m.d); if (m.cf) tangent(m.cf.applyQuaternion(q), m.d); },
  bump(m) { let hit = false; for (const [c, r] of this.w.solids) { const need = r + .28; if (c.dot(m.d) < cos((need + .1) / R)) continue; const k = dist(c, m.d); if (k < need) { const away = toward(m.d, c).negate(); m.d.addScaledVector(away, (need - k) / R).normalize(); hit = true; } } tangent(m.f, m.d); if (m.cf) tangent(m.cf, m.d); return hit; },
  // The ground under someone: grass, the record, a stone in the pond (which rings), or the water's floor.
  under(p) {
    let y = R + height(p.d); if (dist(p.d, POLE) < DISC) y = R + .12;
    let pad = null; if (dist(p.d, P.pond) < POND + .5) { for (const s of this.w.pads) if (dist(s.d, p.d) < s.r) { pad = s; y = R + s.y; } p.wet = !pad && y < R - .2; } else p.wet = false;
    if (pad !== p.pad) { p.pad = pad; if (pad && p.z < .3) { pad.on = 1; Sound.play(SCALE[pad.i], 1.5, .9 * this.loud(p.d)); } }
    return y;
  },
  fall(p, dt) {
    const y = this.under(p); p.floor += (y - p.floor) * min(1, dt * 14);
    if (p.vz || p.z > 0) { p.z += p.vz * dt; p.vz -= 17 * dt; if (p.z <= 0) { if (p.air && p.vz < -4) { this.w.burst(V.copy(p.d).multiplyScalar(p.floor + .1), 7, this.w.hour.path, 1.5, .5, 2); if (p.pad) { p.pad.on = 1; Sound.play(SCALE[p.pad.i], 1.5, .9 * this.loud(p.d)); } } p.z = 0; p.vz = 0; p.air = false; } }
    if (p.seat < 0 && p.vz <= 0) for (const h of this.w.hops) if (p.z < .75 && dist(h.d, p.d) < h.r) { p.vz = 10.5; p.z = max(p.z, .05); p.air = true; h.sq = 1; Sound.play(170, .4, .6 * this.loud(p.d), 'sine', 520); if (p.mine) haptic(15); break; }
  },
  own(dt, now) {
    const m = this.me, k = this.keys, has = (...a) => a.some(x => k.has(x)); let x = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), y = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0), run = has('ShiftLeft', 'ShiftRight'), force = 1;
    if (this.thumb) { [x, y] = this.thumb; force = min(1, Math.hypot(x, y)); run = force > .96; }
    if (this.maker.on) { x = y = 0; this.go = null; }
    const v = this.view, moving = x || y; let dir = null;
    if (moving) { this.go = null; const cf = V.copy(m.cf).applyAxisAngle(m.d, v.yaw).clone(), right = new V3().crossVectors(cf, m.d); dir = cf.multiplyScalar(y).addScaledVector(right, x); tangent(dir, m.d); }
    else if (this.go) {
      const g = this.go, left = dist(m.d, g.d), who = g.person && this.people.get(g.person); if (who) g.d.copy(who.d); g.t += dt;
      if (left < (g.person ? 1.15 : g.seat ? 1.05 : .15) || g.t > 25 || g.stuck > .7) { this.go = null; if (g.seat && left < 1.8) this.sit(g.seat); else if (g.person && left < 1.9) { this.ask = { person: g.person }; this.use(); } } else { dir = toward(m.d, g.d); run = left > 9; }
    }
    if (dir) {
      if (m.seat >= 0 || m.act !== 'idle') this.stand();
      const speed = (run ? RUN : WALK) * max(.35, force) * (m.wet ? .6 : 1), turn = 1 - exp(-dt * 13); if (m.f.dot(dir) < -.98) m.f.applyAxisAngle(m.d, .4); m.f.lerp(dir, turn); tangent(m.f, m.d);
      const was = this.go ? dist(m.d, this.go.d) : 0; this.walk(m, dir, speed, dt); const hit = this.bump(m); if (this.go) this.go.stuck = hit && was - dist(m.d, this.go.d) < speed * dt * .25 ? (this.go.stuck || 0) + dt : 0;
      // The camera comes round behind by itself.
      if (now - (v.held || 0) > 700) { const side = x && moving ? -x : 0; if (side) m.cf.applyAxisAngle(m.d, side * dt * 1.15); else if (this.go && !REDUCED.matches) { m.cf.lerp(m.f, min(1, dt * 1.1)); tangent(m.cf, m.d); } if (moving && y > 0) v.yaw *= exp(-dt * .8); }
      m.want = speed; this.busyUntil = now + 500; if (!m.moving) { m.moving = true; this.poke(); }
    } else { m.want = 0; if (m.moving) { m.moving = false; this.poke(); } if (m.seat < 0 && m.act !== 'sit') this.bump(m); }
    m.speed += (m.want - m.speed) * min(1, dt * 12);
    if (m.until && now > m.until) { m.until = 0; m.act = 'idle'; this.poke(); }
    if (m.seat < 0) this.fall(m, dt); this.gold();
    if (!this.askT || now > this.askT) { this.askT = now + 120; this.prompt(); }
  },
  others(p, dt, now) {
    if (p.m && now - p.heard < 450) { const k = xa.crossVectors(p.gd, p.gf).normalize(); p.gd.applyQuaternion(Q2.setFromAxisAngle(k, WALK * dt / R)).normalize(); tangent(p.gf, p.gd); }
    const far = dist(p.d, p.gd); if (far > 9) p.d.copy(p.gd); else p.d.lerp(p.gd, 1 - exp(-dt * 8)).normalize();
    const v = min(RUN * 1.2, dist(p.d, p.was || p.d) / max(dt, .001)); (p.was = p.was || new V3()).copy(p.d); p.speed += ((p.m || far > .3 ? v : 0) - p.speed) * min(1, dt * 9);
    if (p.f.dot(p.gf) < -.98) p.f.applyAxisAngle(p.d, .3); p.f.lerp(p.gf, 1 - exp(-dt * 10)); tangent(p.f, p.d); if (p.seat < 0) this.fall(p, dt);
  },
  gold() { const m = this.me; for (const g of this.w.gold) if (!g.got && dist(g.d, m.d) < .85 && m.z < 1.6) { g.got = true; g.g.visible = false; this.goldN++; this.w.burst(g.g.position, 34, ['#ffd45a', '#fff3c0'], 3.2, .9); Sound.chord([SCALE[this.goldN % 8] * 2, SCALE[(this.goldN + 2) % 8] * 2, SCALE[(this.goldN + 4) % 8] * 2], .06, .6); haptic(20); const e = this.el.querySelector('.pl-gold'), all = this.w.gold.length; e.hidden = false; e.textContent = `♪ ${this.goldN} of ${all}`; if (this.goldN === all) { e.textContent = '♪ All found!'; this.act('cheer'); this.happens('stars', m); this.events.push({ k: 'stars' }); this.poke(); setTimeout(() => { if (!this.open) return; this.goldN = 0; e.hidden = true; this.w.gold.forEach(x => { x.got = false; x.g.visible = true; }); }, 45000); } } },
  prompt() {
    const m = this.me; let a = null, best = 99;
    if (this.maker.on) a = null; else if (m.seat >= 0) a = { act: 'stand', label: 'Stand up' };
    else {
      for (const s of this.w.seats) { const k = dist(s.d, m.d); if (!s.taken && k < 1.55 && k < best) { best = k; a = { seat: s, label: s.name }; } }
      for (const t of this.w.things) { const k = dist(t.d, m.d); if (k < t.r && k < best) { best = k; a = { act: t.act, label: t.label }; } }
      for (const p of this.people.values()) if (!p.mine && !p.z0) { const k = dist(p.d, m.d); if (k < 1.65 && k < best + .3) { best = k; a = { person: p.user, label: `High five ${Party.nameOf(p.user)}` }; } }
    }
    this.ask = a; const e = this.askEl, text = a ? a.label : ''; if (e.dataset.t !== text) { e.dataset.t = text; e.hidden = !a; e.innerHTML = a ? `<kbd>E</kbd>${esc(text)}` : ''; }
  },

  /* ---- Every frame ---- */
  loop(now) {
    if (!this.open || !this.w) return; this.raf = requestAnimationFrame(n => this.loop(n));
    const real = (now - this.last) / 1000, dt = clamp(real, .001, .05), t = (now - this.t0) / 1000, w = this.w, m = this.me; this.last = now;
    if (t > 4 && real < .5) { this.frames++; this.slow += real; if (this.frames === 90) { if (this.slow / 90 > .03 && !this.steady) this.steady = !w.slower(); this.frames = this.slow = 0; } }
    Beat.tick(dt, now / 1000); this.own(dt, now);
    const bloom = floor(Beat.n / 2) !== this.bar; this.bar = floor(Beat.n / 2);
    for (const p of this.people.values()) {
      if (!p.mine) this.others(p, dt, now); const g = p.av.group, doze = p.z0; let pose = doze ? 'sleep' : p.act;
      if (p.seat >= 0) { const s = w.seats[p.seat]; s.anchor.updateWorldMatrix(true, false); s.anchor.matrixWorld.decompose(g.position, g.quaternion, SC); p.d.copy(g.position).normalize(); p.f.set(0, 0, 1).applyQuaternion(g.quaternion); tangent(p.f, p.d); p.floor = g.position.length(); if (pose === 'idle') pose = 'sit'; }
      else { g.position.copy(p.d).multiplyScalar(p.floor + p.z); face(g.quaternion, p.d, p.f); if (p.air || p.z > .12) pose = 'air'; else if (p.speed > .4) pose = 'walk'; }
      if (p.five > now) pose = 'cheer'; p.stride += p.speed * dt * 2.5;
      AV.pose(p.av, pose, dt, t + (p.off || 0), Beat.n, Beat.level * (REDUCED.matches ? .3 : 1), clamp(p.speed / WALK, 0, 1.25), p.stride);
      if (bloom && pose.startsWith('dance')) w.bloom(p.d); if (p.wet && p.speed > 1 && Math.random() < dt * 9) w.burst(V.copy(p.d).multiplyScalar(R), 2, '#bfeaff', 1.6, .5, 4);
    }
    w.tick(t, dt, m.d); this.camera(dt, t); w.light(m.d, m.cf); w.r.render(w.scene, w.cam); this.labels(now);
  },
  camera(dt, t) {
    const v = this.view, m = this.me, cam = this.w.cam, mk = this.maker.on, e = min(1, dt * 5); if (v.fly < 1) v.fly = min(1, v.fly + dt / 3); const fly = 1 - Math.pow(1 - v.fly, 3);
    v.mk = (v.mk || 0) + ((mk ? 1 : 0) - (v.mk || 0)) * e; const up = v.lookUp = (v.lookUp || m.d.clone()).lerp(m.d, 1 - exp(-dt * 12)).normalize();
    const back = V.copy(m.cf).applyAxisAngle(m.d, v.yaw).negate(); if (v.mk > .01) { V2.copy(m.f).applyAxisAngle(m.d, v.yaw + .25); if (V2.dot(back) < -.95) V2.applyAxisAngle(m.d, .5); back.lerp(V2, v.mk); } tangent(back, up);
    const pitch = v.pitch * (1 - v.mk) + .1 * v.mk; let far = (v.far * (1 - v.mk) + (innerWidth > 760 ? 4.4 : 6.2) * v.mk) * fly + 62 * (1 - fly); const feet = m.d.clone().multiplyScalar(m.floor + m.z * .55); if (m.seat >= 0) feet.copy(m.av.group.position);
    const aim = v.aim = (v.aim || feet.clone()).lerp(feet, 1 - exp(-dt * 16)), eye = 1.25 * (1 - v.mk) + .78 * v.mk, p = pitch + (1 - fly) * .5; let clear = 1; if (v.fly === 1 && !mk) for (let i = 3; i <= 10 && clear === 1; i++) { V2.copy(aim).addScaledVector(up, eye + sin(p) * far * i / 10).addScaledVector(back, cos(p) * far * i / 10); const alt = V2.length() - R; if (alt > 3.2) break; V2.normalize(); for (const [c, , top, wide] of this.w.solids) if (top && alt < top && dist(c, V2) < wide + .2) { clear = max(.2, (i - 1.5) / 10); break; } }
    v.clear = (v.clear || 1) + (clear - (v.clear || 1)) * min(1, dt * (clear < (v.clear || 1) ? 9 : 2.2)); far *= v.clear;
    cam.position.copy(aim).addScaledVector(up, eye + sin(p) * far).addScaledVector(back, cos(p) * far);
    const low = R + 1; if (cam.position.length() < low) cam.position.setLength(low);
    cam.up.copy(up); cam.lookAt(V2.copy(aim).addScaledVector(up, eye).multiplyScalar(fly));
    this.w.ring.visible = !mk;
    const wide = innerWidth > 760, sx = v.mk * (wide ? 190 : 0), sy = v.mk * (wide ? 0 : innerHeight * .24); if (v.mk > .004) cam.setViewOffset(innerWidth, innerHeight, sx, sy, innerWidth, innerHeight); else if (cam.view && cam.view.enabled) cam.clearViewOffset();
  },
  tag(p) { const e = document.createElement('div'); e.className = 'pl-tag' + (p.mine ? ' me' : ''); e.innerHTML = '<div class="pl-b"></div><span></span>'; e.lastChild.textContent = p.mine ? 'You' : Party.nameOf(p.user); this.tags.appendChild(e); p.tag = e; p.bub = e.firstChild; },
  labels(now) {
    const cam = this.w.cam, W = innerWidth, H = innerHeight, o = cam.position;
    for (const p of this.people.values()) {
      if (p.bubT && now > p.bubT) { p.bubT = 0; p.bub.className = 'pl-b'; }
      V.copy(p.av.group.position).addScaledVector(p.d, p.act === 'sit' || p.seat >= 0 || p.z0 ? 1.5 : 1.85); const far = V.distanceTo(o); V2.copy(V).sub(o).normalize(); const b = o.dot(V2), c = o.lengthSq() - (R - .3) ** 2, q = b * b - c, hid = q > 0 && -b - sqrt(q) > 0 && -b - sqrt(q) < far; V.project(cam);
      const show = !hid && V.z < 1 && far < 34 && this.view.fly > .75 && !(this.maker.on && !p.mine); if (!show) { if (p.shown !== 0) { p.shown = 0; p.tag.style.visibility = 'hidden'; } continue; } if (p.shown !== 1) { p.shown = 1; p.tag.style.visibility = ''; }
      p.tag.style.transform = `translate(${((V.x + 1) / 2 * W).toFixed(1)}px,${((1 - V.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%) scale(${clamp(9 / far, .6, 1).toFixed(3)})`; p.tag.style.zIndex = String(999 - floor(far * 10));
      const z = p.z0 ? 1 : 0; if (p.zz !== z) { p.zz = z; p.tag.classList.toggle('doze', !!z); }
    }
  },
  bubble(user, text, big) { const p = this.people.get(user); if (!p) return; p.bub.textContent = text; p.bub.className = 'pl-b'; void p.bub.offsetWidth; p.bub.className = 'pl-b on' + (big ? ' big' : ''); p.bubT = performance.now() + (big ? 3200 : clamp(3000 + text.length * 70, 4000, 12000)); },
  // Something the party said (party.js tells): a reaction or a message shows over whoever it's from.
  heard(f) {
    if (!this.w || !this.people.has(f.user)) return false;
    if (f.kind === 'react') { this.bubble(f.user, f.emoji, true); if (f.emoji === '🎉') { const p = this.people.get(f.user); this.w.burst(p.av.group.position.clone().addScaledVector(p.d, 1.9), 46, ['#ff8fa3', '#ffd166', '#8fe3d0', '#c3aef0'], 4, 1.3); } return true; }
    if (f.kind === 'chat') { Party.reveal(f).then(t => { if (t && this.open) { this.bubble(f.user, t); if (f.user !== U.username) this.live(`${Party.nameOf(f.user)}: ${t}`); } }); return true; }
    return false;
  },

  /* ---- Everyone else, through the server ---- */
  async exchange() {
    clearTimeout(this.net); if (!this.open || !this.me) return; if (this.flying) { this.again = true; return; } this.flying = true; this.again = false; const m = this.me, id = this.id, sent = this.events.splice(0, 4), away = document.hidden, r = v => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]; let wait = 700;
    try {
      const v = await api(`/api/party/${id}/world`, { since: this.since, events: sent, me: { d: r(m.d), f: r(m.f), m: m.moving ? 1 : 0, a: m.act, s: m.seat, z: away } }); this.fails = 0; if (!this.open || this.id !== id) { this.flying = false; return; }
      this.since = v.n; const now = performance.now();
      for (const [u, x] of Object.entries(v.people)) {
        let p = this.people.get(u); if (p && p.mine) continue; const d = new V3(...x.d), f = tangent(new V3(...x.f), d);
        if (!p) { p = { user: u, av: AV.make(x.look || AV.fromName(u)), d: d.clone(), f: f.clone(), gd: d, gf: f, z: 0, vz: 0, seat: -1, stride: 0, speed: 0, floor: R + 4, off: Math.random() * 6 }; this.w.scene.add(p.av.group); this.tag(p); this.people.set(u, p); this.w.burst(d.clone().multiplyScalar(R + 1), 30, ['#fff', '#ffd166'], 2.5, .9); }
        else AV.dress(p.av, x.look || AV.fromName(u));
        p.gd.copy(d); p.gf.copy(f); p.m = x.m; p.act = x.a; p.z0 = x.z; p.heard = now; if (p.seat !== x.s) { if (p.seat >= 0 && this.w.seats[p.seat].taken === u) this.w.seats[p.seat].taken = null; p.seat = x.s < this.w.seats.length ? x.s : -1; if (p.seat >= 0) this.w.seats[p.seat].taken = u; }
        if (x.m) this.busyUntil = max(this.busyUntil, now + 1200);
      }
      for (const [u, p] of this.people) if (!p.mine && !v.who.includes(u)) { if (p.seat >= 0) this.w.seats[p.seat].taken = null; AV.dispose(p.av); p.tag.remove(); this.people.delete(u); }
      if (m.seat >= 0 && v.seat < 0 && !this.again) { m.seat = -1; m.act = 'idle'; m.d = near(m.d, m.f, 0, .9); UI.toast('Someone just sat there'); }
      for (const e of v.events) this.happens(e.k, this.people.get(e.u), e.to);
      wait = away ? 5000 : v.who.length < 2 ? 3000 : now < this.busyUntil ? 110 + 9 * v.who.length : 650;       // a crowd asks less often, each
    } catch (e) { this.events.unshift(...sent); if (e.status === 403 && this.open) { this.flying = false; this.hide(); UI.toast(e.message); return; } wait = min(8000, 1000 * (this.fails = (this.fails || 0) + 1)); }
    this.flying = false; if (this.open) this.net = setTimeout(() => this.exchange(), this.again || this.events.length ? 60 : wait);
  },
  // The party changed (party.js tells): someone came or went, another song, or it's over.
  partyChanged(v) { if (!this.open) return; if (!v || v.id !== this.id) { this.hide(); return; } const n = (v.planet || []).join(); if (n !== this.who) { this.who = n; this.poke(); } this.now(); },
  now() {
    const v = Party.v, el = this.el; if (!v || !el) return; const t = Party.track(), st = v.state, src = t ? coverUrl(t.cover || t.rel, 640) : ''; if (this.w) this.w.cover(t ? src : '');
    const set = (q, s) => { const e = el.querySelector(q); if (e.textContent !== s) e.textContent = s; }; set('.pl-party b', v.name); set('.pl-party small', `${this.people.size || 1} here${v.members.length > this.people.size ? ` · ${v.members.length} listening` : ''}`);
    set('.pl-now b', t ? t.title : 'Nothing playing yet'); set('.pl-now small', t ? t.artist : 'Add a song to start the music'); const c = el.querySelector('.pl-cover'), cs = t ? t.rel : ''; if (c.dataset.s !== cs) { c.dataset.s = cs; c.innerHTML = t ? img(coverUrl(t.rel, 96)) : IC.song; }
    const dur = st.dur || D.a.duration || 0; el.querySelector('.pl-now span i').style.width = `${dur && t ? clamp(Party.target() / dur * 100, 0, 100) : 0}%`;
    for (const a of ['toggle', 'next']) el.querySelector(`[data-pl="${a}"]`).hidden = !v.can_control || !t; const b = el.querySelector('[data-pl="toggle"]'), k = st.playing ? 'pause' : 'play'; if (b.dataset.k !== k) { b.dataset.k = k; b.innerHTML = IC[k]; b.title = k === 'pause' ? 'Pause' : 'Play'; b.setAttribute('aria-label', b.title); }
    el.querySelector('.pl-along').hidden = !Party.blocked; el.querySelector('.pl-acts [data-pl="songs"]').hidden = !v.can_add;
  },

  /* ---- Panels ---- */
  sidebar(kind, title, html) { const s = this.side; if (this.panel === 'maker' && kind !== 'maker') { this.maker.on = false; if (this.dirty) this.saveLook(); if (this.first) { this.first = false; if (!this.saved) this.saveLook(); if (store.get('axdio_planet_seen') !== '1' && !kind) setTimeout(() => this.open && this.help(true), 500); } } this.panel = kind; s.hidden = !kind; s.className = `pl-side ${kind || ''}`; if (!kind) { s.innerHTML = ''; this.canvas.focus({ preventScroll: true }); return null; } this.popup(null); s.innerHTML = `<div class="pl-h"><b>${title}</b><button type="button" data-pl="side-close" aria-label="Close">${IC.close}</button></div><div class="pl-in">${html}</div>`; return s.querySelector('.pl-in'); },
  party() { if (this.panel === 'party') { this.sidebar(null); return; } const p = this.sidebar('party', 'The party', '<div class="pl-mount"></div>'); Party.render(p.firstChild); },
  help(first) { if (this.panel === 'help') { this.sidebar(null); return; } store.set('axdio_planet_seen', '1'); const k = matchMedia('(pointer: coarse)').matches, r = (a, b) => `<li><span>${a}</span>${b}</li>`; this.sidebar('help', first ? 'Welcome to the planet' : 'How it works', `<p>Everyone here hears the same song at the same moment. Walk all the way round and see what you find.</p><ul>${k ? r('Walk', 'Drag on the left, or tap where to go') + r('Look around', 'Drag anywhere else, pinch to zoom') : r('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'Walk (hold Shift to run)') + r('<kbd>Space</kbd>', 'Jump') + r('<kbd>E</kbd>', 'Sit, high five, send a wish') + r('<kbd>1</kbd>–<kbd>6</kbd>', 'Dance') + r('<kbd>F</kbd> <kbd>C</kbd> <kbd>X</kbd>', 'Wave, cheer, sit down') + r('<kbd>Q</kbd> <kbd>Enter</kbd>', 'React, chat') + r('Mouse', 'Drag to look, scroll to zoom, click to go there')}</ul><p>There are ten golden notes hidden around the planet. The stones in the pond play a scale, and the mushrooms are bouncy.</p>`); },
  maker() { if (this.panel === 'maker') { this.sidebar(null); return; } if (this.me.seat >= 0 || this.me.act !== 'idle') { this.stand(); this.poke(); } this.saved = false; this.sidebar('maker', this.first ? 'Make yourself' : 'Your avatar', '<div class="pl-mk"></div>'); this.view.yaw = 0; this.maker.on = true; this.tab = this.tab || 'you'; this.drawMaker(); },
  drawMaker(keep) {
    const tabs = { you: ['You', ['kind', 'skin', 'eyes']], hair: ['Hair', ['hair', 'hairc']], outfit: ['Outfit', ['top', 'topc', 'legc']], extras: ['Extras', ['hat', 'hatc', 'extra', 'extrac']] }, l = this.look, el = this.side.querySelector('.pl-mk'); if (!el) return; const y = this.side.querySelector('.pl-in').scrollTop;
    const row = c => { const n = c.names, cs = c.colors && c.colors(l); return `<h4>${c.label}</h4><div class="${n ? 'pl-ch' : 'pl-co'}">${(n || cs).map((x, i) => `<button type="button" data-pl="opt" data-k="${c.key}" data-v="${i}" aria-pressed="${l[c.key] === i}" ${n ? `>${x}` : `style="--c:${x}" aria-label="${c.label} ${i + 1}">`}</button>`).join('')}</div>`; };
    const skip = k => (k === 'hairc' && !l.hair) || (k === 'hatc' && !l.hat) || (k === 'extrac' && !l.extra);
    el.innerHTML = `<nav>${Object.entries(tabs).map(([k, [n]]) => `<button type="button" data-pl="tab" data-k="${k}" aria-pressed="${this.tab === k}">${n}</button>`).join('')}</nav>${tabs[this.tab][1].filter(k => !skip(k)).map(k => row(AV.CHOICES.find(c => c.key === k))).join('')}<div class="pl-end"><button type="button" data-pl="dice">Surprise me</button><button type="button" class="ok" data-pl="side-close">Done</button></div>`; this.side.querySelector('.pl-in').scrollTop = keep ? y : 0;
  },
  wear(k) { AV.dress(this.me.av, this.look); this.w.burst(this.me.av.group.position.clone().addScaledVector(this.me.d, .9), 14, ['#fff', '#ffd166'], 2, .6, 1); Sound.play(k ? 660 : 520, .3, .3); const f = document.activeElement, q = f && f.dataset && f.dataset.pl === 'opt' ? `[data-k="${f.dataset.k}"][data-v="${f.dataset.v}"]` : f && f.dataset && f.dataset.pl === 'dice' ? '[data-pl="dice"]' : ''; this.drawMaker(true); if (q) { const n = this.side.querySelector(q); if (n) n.focus({ preventScroll: true }); } this.dirty = true; clearTimeout(this.saveT); this.saveT = setTimeout(() => this.saveLook(), 1200); },
  saveLook() { clearTimeout(this.saveT); this.dirty = false; this.saved = true; api('/api/party/look', { look: this.look }).catch(e => { this.dirty = true; UI.toast(e.message); }); },
  songs() {
    if (this.panel === 'songs') { this.sidebar(null); return; } if (!Party.v.can_add) { UI.toast('The host is choosing the songs in this party'); return; }
    const p = this.sidebar('songs', 'Pick a song', '<input class="pl-q" type="search" placeholder="Search your library" aria-label="Search your library"><div class="pl-list"></div>'), q = p.querySelector('input'), list = p.querySelector('.pl-list');
    const find = () => { const s = norm(q.value.trim()).split(/\s+/).filter(Boolean), out = []; if (s.length) { for (const t of L.tracks) { if (!t || t.radio || t.pod) continue; const h = norm(`${t.title} ${t.artist} ${t.album || ''}`); if (s.every(x => h.includes(x))) { out.push(t); if (out.length > 39) break; } } } else for (let i = 0; i < 300 && out.length < 20 && L.tracks.length; i++) { const t = L.tracks[floor(Math.random() * L.tracks.length)]; if (t && !t.radio && !t.pod && !out.includes(t)) out.push(t); }
      list.innerHTML = out.length ? `${s.length ? '' : '<h4>A few ideas</h4>'}${out.map(t => `<button type="button" data-pl="add" data-id="${t.id}">${img(coverUrl(t.rel, 96))}<span><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span><em>Add</em></button>`).join('')}` : '<p>Nothing here by that name.</p>'; };
    let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(find, 120); }); find(); if (!this.w.mobile) q.focus();
  },
  async add(b) { const t = L.tracks[+b.dataset.id]; if (!t || b.disabled) return; b.disabled = true; const r = await Party.op('add', { rels: [t.rel] }); b.querySelector('em').textContent = r ? 'Added' : 'Add'; if (!r) b.disabled = false; else if (this.me) this.act('cheer'); },
};
Planet.maker.on = false;

const css = `
#planet { position: fixed; inset: 0; z-index: var(--planet-z, 780); overflow: hidden; background: var(--sky); color: #fff; font-family: inherit; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; transition: opacity .42s; --glass: rgba(26,25,52,.62); --pad: max(14px, env(safe-area-inset-left)); }
#planet.out { opacity: 0; pointer-events: none; }
#planet [hidden] { display: none !important; }
#planet canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; touch-action: none; opacity: 0; transition: opacity .9s; }
#planet.ready canvas { opacity: 1; }
#planet button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; padding: 0; }
#planet button:focus-visible, #planet input:focus-visible { outline: 2px solid #ffd166; outline-offset: 2px; }
#planet svg { width: 21px; height: 21px; display: block; }
#planet kbd { font: 700 11.5px/1 inherit; font-family: inherit; display: inline-grid; place-items: center; min-width: 21px; height: 21px; padding: 0 5px; border-radius: 6px; background: rgba(255,255,255,.18); box-sizing: border-box; }
.pl-veil { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 18px; font-size: 21px; pointer-events: none; transition: opacity .7s; text-shadow: 0 1px 14px rgba(20,16,50,.45); }
.pl-veil i { width: 44px; height: 44px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #d6f5b8, #7fc97f 60%, #4f9f88); animation: pl-hop .9s cubic-bezier(.3,0,.7,1) infinite alternate; }
@keyframes pl-hop { from { transform: translateY(8px) scale(1.08,.92); } to { transform: translateY(-18px); } }
#planet.ready .pl-veil { opacity: 0; }
.pl-top { position: absolute; top: max(14px, env(safe-area-inset-top)); left: var(--pad); right: max(14px, env(safe-area-inset-right)); display: flex; align-items: center; gap: 10px; pointer-events: none; }
.pl-top > * { pointer-events: auto; }
#planet .pl-party { display: flex; align-items: center; gap: 9px; height: 44px; padding: 0 17px; border-radius: 22px; background: var(--glass); backdrop-filter: blur(14px); min-width: 0; font-size: 14.5px; }
.pl-party b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; } .pl-party small { white-space: nowrap; font-size: 13px; opacity: .82; }
.pl-dot { width: 8px; height: 8px; border-radius: 50%; background: #ff8fa3; flex: none; }
.pl-gold { height: 36px; padding: 0 14px; border-radius: 18px; display: grid; place-items: center; background: #ffd166; color: #4a3512; font-weight: 700; font-size: 13.5px; white-space: nowrap; }
.pl-r { margin-left: auto; display: flex; gap: 2px; padding: 0 4px; height: 44px; border-radius: 22px; background: var(--glass); backdrop-filter: blur(14px); align-items: center; flex: none; }
.pl-r button { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; }
.pl-r button:hover, .pl-acts button:hover, .pl-now > button:hover { background: rgba(255,255,255,.16); }
.pl-bot { position: absolute; left: var(--pad); right: max(14px, env(safe-area-inset-right)); bottom: max(16px, env(safe-area-inset-bottom)); display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: end; gap: 10px 14px; pointer-events: none; }
.pl-bot > * { pointer-events: auto; }
.pl-now { justify-self: start; display: flex; align-items: center; gap: 11px; padding: 7px 9px 7px 7px; width: min(290px, 100%); box-sizing: border-box; border-radius: 18px; background: var(--glass); backdrop-filter: blur(14px); grid-row: 2; }
#planet .pl-cover { width: 46px; height: 46px; border-radius: 12px; overflow: hidden; flex: none; background: rgba(255,255,255,.14); display: grid; place-items: center; } .pl-cover img { width: 100%; height: 100%; object-fit: cover; }
.pl-now > div { flex: 1; min-width: 0; } .pl-now b, .pl-now small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pl-now b { font-size: 14px; } .pl-now small { font-size: 12.5px; opacity: .8; margin-top: 1px; }
.pl-now span { display: block; height: 3px; border-radius: 2px; background: rgba(255,255,255,.2); margin-top: 6px; overflow: hidden; } .pl-now span i { display: block; height: 100%; background: #ffd166; border-radius: 2px; }
.pl-now > button:not(.pl-cover) { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; flex: none; }
.pl-acts { grid-column: 2; grid-row: 2; display: flex; gap: 2px; padding: 6px; border-radius: 28px; background: var(--glass); backdrop-filter: blur(14px); }
.pl-acts button { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; transition: transform .12s; } .pl-acts button:active { transform: scale(.88); }
.pl-pop { grid-column: 1 / -1; grid-row: 1; justify-self: center; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; padding: 7px; border-radius: 24px; background: var(--glass); backdrop-filter: blur(14px); animation: pl-in .22s ease-out; }
#planet .pl-pop button { display: flex; align-items: center; gap: 7px; height: 38px; padding: 0 14px 0 9px; border-radius: 19px; font-size: 14px; font-weight: 600; } #planet .pl-pop .e { font-size: 23px; padding: 0 8px; } .pl-pop button:hover { background: rgba(255,255,255,.16); }
@keyframes pl-in { from { opacity: 0; transform: translateY(10px); } }
.pl-say { position: absolute; left: 50%; bottom: 72px; transform: translateX(-50%); width: min(440px, 100%); display: flex; background: #fffaf0; border-radius: 25px; padding: 4px; box-sizing: border-box; box-shadow: 0 8px 30px rgba(20,16,50,.35); }
.pl-say input { flex: 1; min-width: 0; border: 0; background: none; color: #2f2b45; font: inherit; font-size: 16px; padding: 0 16px; height: 42px; outline: none !important; user-select: text; -webkit-user-select: text; } .pl-say input::placeholder { color: #77718f; }
#planet .pl-say button { width: 42px; height: 42px; border-radius: 50%; background: #ff8fa3; color: #40202a; display: grid; place-items: center; flex: none; }
#planet .pl-ask, #planet .pl-along { position: absolute; left: 50%; bottom: calc(max(16px, env(safe-area-inset-bottom)) + 82px); transform: translateX(-50%); display: flex; align-items: center; gap: 9px; height: 44px; padding: 0 20px 0 13px; border-radius: 22px; background: #fffaf0; color: #2f2b45; font-weight: 700; font-size: 15px; white-space: nowrap; box-shadow: 0 6px 22px rgba(20,16,50,.3); }
#planet .pl-ask kbd { background: #ffd166; color: #4a3512; } #planet .pl-along { bottom: auto; top: 40%; padding: 0 24px; height: 52px; background: #ffd166; font-size: 16px; }
.pl-bot:has(.pl-pop:not([hidden])) .pl-say { bottom: 122px; }
#planet:has(.pl-pop:not([hidden])) .pl-ask, #planet:has(.pl-say:not([hidden])) .pl-ask { display: none; }
.pl-tags { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.pl-tag { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; gap: 5px; transform-origin: 50% 100%; will-change: transform; }
.pl-tag > span { font-size: 13px; font-weight: 700; padding: 3px 10px; border-radius: 11px; background: rgba(26,25,52,.55); white-space: nowrap; max-width: 170px; overflow: hidden; text-overflow: ellipsis; } .pl-tag.me > span { background: none; padding: 0; height: 0; opacity: 0; }
.pl-tag.doze > span::after { content: ' · dozing'; font-weight: 500; }
.pl-b { display: none; max-width: 240px; width: max-content; padding: 9px 15px; border-radius: 19px; background: #fffaf0; color: #2f2b45; font-size: 15px; line-height: 1.35; overflow-wrap: anywhere; box-shadow: 0 4px 16px rgba(20,16,50,.25); text-align: center; }
.pl-b.on { display: block; animation: pl-pop .28s cubic-bezier(.3,1.7,.5,1); } .pl-b.big { font-size: 34px; line-height: 1; padding: 9px 11px; border-radius: 50%; }
@keyframes pl-pop { from { transform: scale(.3) translateY(18px); opacity: 0; } }
.pl-stick { position: absolute; left: -58px; top: -58px; width: 116px; height: 116px; border-radius: 50%; background: rgba(255,255,255,.16); border: 2px solid rgba(255,255,255,.34); pointer-events: none; box-sizing: border-box; } .pl-stick i { position: absolute; left: 31px; top: 31px; width: 50px; height: 50px; border-radius: 50%; background: rgba(255,255,255,.82); }
.pl-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.pl-side { position: absolute; top: max(70px, calc(env(safe-area-inset-top) + 58px)); right: max(14px, env(safe-area-inset-right)); bottom: max(16px, env(safe-area-inset-bottom)); width: 364px; display: flex; flex-direction: column; border-radius: 24px; background: rgba(30,28,58,.9); backdrop-filter: blur(20px); overflow: hidden; animation: pl-side .28s ease-out; z-index: 2; }
.pl-side.help { bottom: auto; max-height: calc(100% - 90px); }
@keyframes pl-side { from { opacity: 0; transform: translateX(24px); } }
.pl-h { display: flex; align-items: center; justify-content: space-between; padding: 14px 10px 8px 20px; flex: none; } .pl-h b { font-size: 18px; } #planet .pl-h button { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; } .pl-h button:hover { background: rgba(255,255,255,.12); }
.pl-in { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 20px 20px; scrollbar-width: thin; font-size: 14.5px; line-height: 1.5; } .pl-side.party .pl-in { overflow: hidden; } .pl-mount { height: 100%; --bg-panel: #1e1c3a; --accent: #ffd166; --on-accent: #3a2b10; user-select: text; -webkit-user-select: text; }
.pl-in p { margin: 0 0 14px; } .pl-in ul { list-style: none; margin: 0 0 16px; padding: 0; } .pl-in li { display: grid; grid-template-columns: 116px 1fr; gap: 10px; align-items: center; padding: 6px 0; } .pl-in li > span { display: flex; gap: 3px; font-weight: 700; align-items: center; }
.pl-in h4 { margin: 18px 0 9px; font-size: 14px; font-weight: 700; }
.pl-mk nav { display: flex; gap: 4px; background: rgba(255,255,255,.08); border-radius: 19px; padding: 4px; position: sticky; top: 0; z-index: 1; backdrop-filter: blur(20px); } #planet .pl-mk nav button { flex: 1; height: 34px; border-radius: 16px; font-weight: 600; font-size: 14px; } #planet .pl-mk nav [aria-pressed="true"] { background: #fffaf0; color: #2f2b45; }
.pl-ch { display: flex; flex-wrap: wrap; gap: 7px; } #planet .pl-ch button { height: 38px; padding: 0 15px; border-radius: 19px; background: rgba(255,255,255,.1); font-size: 14px; } #planet .pl-ch button:hover { background: rgba(255,255,255,.18); } #planet .pl-ch [aria-pressed="true"] { background: #ffd166; color: #3a2b10; font-weight: 700; }
.pl-co { display: grid; grid-template-columns: repeat(8, 1fr); gap: 8px; } #planet .pl-co button { aspect-ratio: 1; border-radius: 50%; background: var(--c); } #planet .pl-co [aria-pressed="true"] { box-shadow: 0 0 0 3px #1e1c3a, 0 0 0 6px #fff; }
#planet:has(.pl-side.maker) .pl-bot { visibility: hidden; }
.pl-end { display: flex; gap: 10px; margin-top: 24px; } #planet .pl-end button { flex: 1; height: 46px; border-radius: 23px; font-weight: 700; background: rgba(255,255,255,.12); } #planet .pl-end .ok { background: #ff8fa3; color: #40202a; }
.pl-q { width: 100%; box-sizing: border-box; height: 44px; border: 0; border-radius: 22px; padding: 0 18px; font: inherit; font-size: 16px; background: #fffaf0; color: #2f2b45; user-select: text; -webkit-user-select: text; } .pl-q::placeholder { color: #77718f; }
.pl-list { margin-top: 10px; } #planet .pl-list button { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 7px 8px; border-radius: 14px; } #planet .pl-list button:hover { background: rgba(255,255,255,.1); } .pl-list img { width: 44px; height: 44px; border-radius: 10px; object-fit: cover; flex: none; } .pl-list span { flex: 1; min-width: 0; } .pl-list b, .pl-list small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pl-list small { font-size: 12.5px; opacity: .8; } .pl-list em { font-style: normal; font-weight: 700; font-size: 13px; color: #ffd166; }
body.on-planet #toast { z-index: 9990; bottom: 150px; } body.on-planet #party-float { display: none; } body.on-planet .mobile-hint { display: none; }
@media (max-width: 960px) { .pl-bot { grid-template-columns: minmax(0, 1fr); justify-items: center; } .pl-now { grid-row: 1; grid-column: 1; justify-self: center; } .pl-acts { grid-column: 1; grid-row: 3; } .pl-pop { grid-row: 2; } #planet .pl-ask { bottom: calc(max(16px, env(safe-area-inset-bottom)) + 146px); } }
@media (max-width: 760px) { .pl-acts { width: 100%; box-sizing: border-box; justify-content: space-between; } .pl-acts button { width: 40px; height: 44px; } .pl-r button { width: 36px; } #planet .pl-ask kbd, .pl-pop kbd { display: none; } #planet .pl-ask { padding: 0 20px; } #planet .pl-pop button { padding: 0 14px; } #planet .pl-pop .e { padding: 0 7px; }
  .pl-side { left: 8px; right: 8px; width: auto; top: auto; bottom: max(8px, env(safe-area-inset-bottom)); height: 62%; animation-name: pl-in; } .pl-side.maker { height: 50%; } .pl-side.help { height: auto; max-height: 75%; } }
@media (max-height: 480px) and (min-width: 600px) { .pl-bot { grid-template-columns: minmax(0, 1fr) auto; } .pl-now { grid-row: 2; justify-self: start; width: 230px; } .pl-acts { grid-column: 2; grid-row: 2; width: auto; } .pl-pop { grid-row: 1; } #planet .pl-ask { bottom: 82px; } .pl-side, .pl-side.maker { height: auto; top: 64px; left: auto; right: 14px; width: 330px; bottom: 10px; } }
@media (prefers-reduced-motion: reduce) { .pl-veil i, .pl-side, .pl-pop, .pl-b.on { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Planet = Planet;
})();
