/* Axdio — Shooting stars on the party planet (loaded by party.js after photo.js, before planet.js).
   From dusk to dawn a shooting star crosses the sky now and then, and every so often there's a meteor shower: they all
   come from one point of the sky. The times come from the clock and the party, so everyone in it sees them at the same
   moment ("did you see that?"), each above where they stand. Now and then one falls all the way down, close to you, and
   lies there glowing. Catch it (E) and it flies back up to become a star of your own: it stays in your sky, and stars
   of yours close to each other are joined into a constellation. Kept in this browser. With reduced motion the stars
   don't streak: the fallen one just glows into place. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Stars) return;
const { UI, REDUCED, haptic } = AX, { share } = G;
const { near, tangent, dist, height, Beat, P, R, POLE, DISC, POND } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, random } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const clock = () => (window.AXClock ? window.AXClock() : Date.now()) / 1000;
const V = new V3(), V2 = new V3(), V4 = new V3(), SIDE = new V3(), C = new T.Color();
const N = 14, SKY = 118, SLOT = .5, SHOWER = 85, QUARTER = 900, KEEP = 150, MINE = 'axdio_planet_mystars';
// The same numbers for everyone in the party: slot a of kind b.
const hash = (seed, a, b) => { let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(seed | 0, -2048144777); x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; x = Math.imul(x, 1103515245); return ((x ^ (x >>> 15)) >>> 0) / 4294967296; };
const starPic = '<svg viewBox="0 0 48 48" aria-hidden="true"><defs><radialGradient id="pl-sg"><stop offset="0" stop-color="#fff8dc"/><stop offset="1" stop-color="#ffd25a" stop-opacity="0"/></radialGradient></defs><circle cx="24" cy="24" r="23" fill="url(#pl-sg)"/><path d="M24 7l4.6 10.6 11.4 1-8.7 7.5 2.7 11.2L24 31.3l-10 6 2.7-11.2L8 18.6l11.4-1z" fill="#ffd94d" stroke="#fff3c2" stroke-width="1.5" stroke-linejoin="round"/></svg>';

const Stars = {
  // Your own stars, as directions (thousandths).
  mine() { let a = null; try { a = JSON.parse(store.get(MINE)); } catch (e) { /* none yet */ } return Array.isArray(a) ? a.filter(v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)).slice(-KEEP) : []; },

  /* ---- In the world (world.js calls this while it builds) ---- */
  build(w) {
    const h = w.hour; w.starsUp = null; if (!h.stars) return;
    // Streaks: one quad each, facing the camera, bright at the head and fading along the tail.
    const pos = new Float32Array(N * 12), uv = new Float32Array(N * 8), col = new Float32Array(N * 12), idx = [];
    for (let i = 0; i < N; i++) { uv.set([0, -1, 0, 1, 1, -1, 1, 1], i * 8); const o = i * 4; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aUV', new T.BufferAttribute(uv, 2)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexColors: true, side: T.DoubleSide,
      vertexShader: 'attribute vec2 aUV; varying vec2 u; varying vec3 c; void main(){ u = aUV; c = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 u; varying vec3 c; void main(){ float a = (pow(u.x, 2.2) * exp(-u.y * u.y * 3.2) + smoothstep(.8, .95, u.x) * exp(-u.y * u.y * 1.4) * 1.6) * smoothstep(1., .93, u.x); gl_FragColor = vec4(c * a, 1.); }' });
    const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 46; w.scene.add(mesh); w.trash.push(g, m);
    const S = w.starsUp = { g, pos, col, list: [], fallen: null, rising: null, sky: null, on: h.stars };
    // A streak from a to b (world), taking `long` seconds, head `wide` across, its colour; `rise` and `land` say what it is.
    S.add = (a, b, long, wide, color, o = {}) => { if (S.list.length >= N) S.list.shift(); const e = { a: a.clone(), b: b.clone(), t: 0, long, wide, c: new T.Color(color), trail: o.trail || .38, ease: o.ease || 0, land: o.land || null, rise: o.rise || null, k: o.k || 1 }; S.list.push(e); return e; };
    w.ticks.push((t, dt) => this.draw(w, S, dt));
    this.sky(w, S); this.star(w, S);
  },
  draw(w, S, dt) {
    const cam = w.cam.position; let j = 0;
    S.list = S.list.filter(e => { e.t += dt; if (e.t < e.long) return true; if (e.land) e.land(); if (e.rise) e.rise(); return false; });
    for (const e of S.list) {
      const u = e.t / e.long, p = e.ease ? u * u * (3 - 2 * u) * .3 + u * u * .7 : u, fade = min(1, u * 8) * min(1, (1 - u) * (e.land || e.rise ? 30 : 5)) * e.k;
      V.copy(e.a).lerp(e.b, p); V2.copy(e.a).lerp(e.b, max(0, p - e.trail)); V4.copy(V).sub(V2); const L = V4.length(); if (L < 1e-4) continue; V4.divideScalar(L);
      SIDE.copy(cam).sub(V).cross(V4).normalize(); const hw = e.wide, tw = e.wide * .2, o = j * 12;
      V.addScaledVector(V4, hw);
      S.pos.set([V2.x - SIDE.x * tw, V2.y - SIDE.y * tw, V2.z - SIDE.z * tw, V2.x + SIDE.x * tw, V2.y + SIDE.y * tw, V2.z + SIDE.z * tw, V.x - SIDE.x * hw, V.y - SIDE.y * hw, V.z - SIDE.z * hw, V.x + SIDE.x * hw, V.y + SIDE.y * hw, V.z + SIDE.z * hw], o);
      C.copy(e.c).multiplyScalar(fade * S.on); for (let q = 0; q < 4; q++) S.col.set([C.r, C.g, C.b], o + q * 3); j++;
    }
    for (let i = j; i < N; i++) S.col.fill(0, i * 12, i * 12 + 12);
    S.g.attributes.position.needsUpdate = S.g.attributes.color.needsUpdate = true;
  },
  // The stars you've caught: bigger, warmer, with a glint, joined when they're close.
  sky(w, S) {
    const n = KEEP, pos = new Float32Array(n * 3), born = new Float32Array(n).fill(-1e4), g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aT', new T.BufferAttribute(born, 1)); g.setDrawRange(0, 0);
    const u = { time: share.time, px: { value: w.ratio }, on: { value: S.on }, beat: { value: 0 } }, m = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: u,
      vertexShader: 'attribute float aT; uniform float time, px, beat; varying float k; void main(){ float age = time - aT, pop = exp(-max(0., age) * 1.6); k = .82 + .18 * sin(time * 1.3 + position.x) + beat * .25 + pop * 1.4; gl_PointSize = (26. + pop * 50. + beat * 4.) * px; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float k; uniform float on; void main(){ vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q), a = exp(-r * 40.) * 1.6 + exp(-r * 9.) * .45 + exp(-r * 2.5) * .12 + (exp(-abs(q.x) * 28.) * exp(-q.y * q.y * 4.) + exp(-abs(q.y) * 28.) * exp(-q.x * q.x * 4.)) * .55; gl_FragColor = vec4(vec3(1., .86, .55) * a * k * on, 1.); }' });
    const pts = new T.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 41; w.scene.add(pts);
    // The lines: thin flat strips across the sky (this three.js has no lines), soft at the edges.
    const lp = new Float32Array(n * 12), lv = new Float32Array(n * 4), li = []; for (let i = 0; i < n; i++) { lv.set([-1, 1, -1, 1], i * 4); const o = i * 4; li.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.BufferAttribute(lp, 3)); lg.setAttribute('aV', new T.BufferAttribute(lv, 1)); lg.setIndex(li); lg.setDrawRange(0, 0);
    const lm = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { k: { value: .45 * S.on } }, vertexShader: 'attribute float aV; varying float v; void main(){ v = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float v; uniform float k; void main(){ gl_FragColor = vec4(vec3(1., .85, .54) * k * (1. - v * v), 1.); }' }), lines = new T.Mesh(lg, lm); lines.frustumCulled = false; lines.renderOrder = 41; w.scene.add(lines);
    w.trash.push(g, m, lg, lm);
    const sky = S.sky = { n: 0, links: 0, pts: [],
      set(list, fresh) {
        sky.pts = list.map(v => new V3(v[0], v[1], v[2]).normalize().multiplyScalar(SKY)); sky.n = sky.pts.length; sky.links = 0;
        sky.pts.forEach((p, i) => { pos.set([p.x, p.y, p.z], i * 3); if (fresh && i === sky.n - 1) born[i] = share.time.value; });
        // Each star joins the nearest earlier one, if it's close enough: a few lines make a shape.
        for (let i = 1; i < sky.n; i++) { let b = -1, best = .8; for (let k = 0; k < i; k++) { const c = sky.pts[i].dot(sky.pts[k]) / (SKY * SKY); if (c > best) { best = c; b = k; } } if (b < 0) continue; const a = sky.pts[i], q = sky.pts[b]; V.copy(a).sub(q); SIDE.copy(a).add(q).cross(V).normalize().multiplyScalar(.2); V.normalize().multiplyScalar(1.4); lp.set([q.x + V.x - SIDE.x, q.y + V.y - SIDE.y, q.z + V.z - SIDE.z, q.x + V.x + SIDE.x, q.y + V.y + SIDE.y, q.z + V.z + SIDE.z, a.x - V.x - SIDE.x, a.y - V.y - SIDE.y, a.z - V.z - SIDE.z, a.x - V.x + SIDE.x, a.y - V.y + SIDE.y, a.z - V.z + SIDE.z], sky.links * 12); sky.links++; }
        g.setDrawRange(0, sky.n); lg.setDrawRange(0, sky.links * 6); g.attributes.position.needsUpdate = g.attributes.aT.needsUpdate = lg.attributes.position.needsUpdate = true;
      } };
    sky.set(this.mine(), false);
    w.ticks.push(() => { u.px.value = w.ratio; u.beat.value = Beat.hit * Beat.level; });
  },
  // The one that fell: a little star a hand above the grass, turning, with a beam to find it by.
  star(w, S) {
    const shape = new T.Shape(); for (let i = 0; i <= 10; i++) { const a = i / 10 * PI * 2 + PI / 2, r = i % 2 ? .11 : .26; if (i) shape.lineTo(cos(a) * r, sin(a) * r); else shape.moveTo(cos(a) * r, sin(a) * r); }
    const sg = new T.ExtrudeGeometry(shape, { depth: .05, bevelEnabled: true, bevelThickness: .03, bevelSize: .025, bevelSegments: 2 }); sg.center();
    const sm = new T.MeshBasicMaterial({ color: new T.Color('#ffe38a').multiplyScalar(1.5), fog: false }), body = new T.Mesh(sg, sm);
    const g = new T.Group(), spin = new T.Group(); spin.add(body); g.add(spin); const halo = w.halo('#ffd25a', 3, 1); spin.add(halo);
    const beamG = new T.CylinderGeometry(.5, .1, 26, 20, 1, true).translate(0, 13, 0), beamM = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { time: share.time, k: { value: 0 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 u; uniform float time, k; void main(){ float a = pow(1. - u.y, 1.6) * (.55 + .45 * sin(u.x * 18.85 + time * 1.7) * sin(u.y * 9. - time * 2.3)); gl_FragColor = vec4(vec3(1., .82, .45) * a * k * .5, 1.); }' }), beam = new T.Mesh(beamG, beamM);
    beam.frustumCulled = false; beam.renderOrder = 44; g.add(beam); g.visible = false; w.scene.add(g); w.trash.push(sg, sm, beamG, beamM);
    S.fallen = { g, spin, halo, beam, beamM, d: null, t: 0, on: false, light: w.lampLight('#ffd27a', 0, 6) };
    if (S.fallen.light) { S.fallen.light.position.set(0, .6, 0); g.add(S.fallen.light); }
    w.ticks.push((t, dt) => {
      const f = S.fallen; if (!f.on) return; f.t += dt; const grow = min(1, f.t * 2.2), still = REDUCED.matches;
      f.spin.position.y = .55 + (still ? 0 : sin(t * 2.1) * .08); f.spin.rotation.y = still ? .4 : t * 1.4; f.spin.scale.setScalar(grow * (1 + Beat.hit * Beat.level * .12));
      f.halo.material.opacity = (.45 + .15 * sin(t * 3.1)) * grow; f.beamM.uniforms.k.value = grow * (f.near ? .55 : 1); if (f.light) f.light.intensity = 2.2 * grow * (1 + .2 * sin(t * 3.1));
    });
  },

  /* ---- On the planet ---- */
  open(pl) { this.pl = pl; this.slot = floor(clock() / SLOT); this.wait = []; this.shown = -1; this.chime = 0; this.cardT = 0; this.first = !this.mine().length ? performance.now() + 22000 + random() * 12000 : 0; this.next = floor(clock() / 300); },
  shut() { clearTimeout(this.cardT); this.wait = []; this.pl = null; },
  S() { const w = this.pl && this.pl.w; return w && w.starsUp; },
  // A meteor shower in this quarter of an hour, if there is one: when it starts, and the point they come from.
  shower(seed, now) {
    if (this.test && now < this.test.end) return this.test;
    const q = floor(now / QUARTER); if (hash(seed, q, 7) > .42) return null; const start = q * QUARTER + 40 + hash(seed, q, 8) * (QUARTER - SHOWER - 80);
    return { start, end: start + SHOWER, x: hash(seed, q, 9) * 1.2 - .6, y: .95 + hash(seed, q, 10) * .2, q };
  },
  tick(dt, now) {
    const pl = this.pl, w = pl && pl.w, S = w && w.starsUp, m = pl && pl.me; if (!S || !m || AX.Arena && AX.Arena.on) return;
    const t = clock(), slot = floor(t / SLOT), seed = w.seed || 7, still = REDUCED.matches, sh = this.shower(seed, t);
    // What the clock says should start now. Older slots (a tab that slept) are skipped.
    if (slot !== this.slot) {
      for (let s = max(this.slot + 1, slot - 2); s <= slot; s++) {
        const at = s * SLOT, inShower = sh && at >= sh.start && at < sh.end, env = inShower ? min(1, 2.4 * sin((at - sh.start) / (sh.end - sh.start) * PI)) : 0;
        const p = (.045 + env * .55) * min(1, S.on * 1.4); if (!still && hash(seed, s, 1) < p) this.wait.push({ at: at + hash(seed, s, 2) * SLOT, s, sh: inShower ? sh : null });
      }
      this.slot = slot;
    }
    this.wait = this.wait.filter(e => { if (e.at > t) return true; this.streak(w, S, e.s, e.sh, seed); return false; });
    if (sh && t >= sh.start && t < sh.end && this.shown !== sh.start) { this.shown = sh.start; if (!still) { UI.toast('A meteor shower! Look up'); pl.Sound.chord([523.25, 783.99, 1046.5, 1567.98], .12, .18); } pl.live('A meteor shower'); }
    // Now and then one comes all the way down: in a shower, at its height; otherwise about every ten minutes; and soon on a first night.
    const f = S.fallen; let drop = false;
    if (sh && !sh.dropped && t >= sh.start + SHOWER * .5 && t < sh.end) { sh.dropped = true; drop = true; }
    const five = floor(t / 300); if (five !== this.next) { this.next = five; if (hash(seed, five, 11) < .5) this.wait5 = five * 300 + hash(seed, five, 12) * 280; }
    if (this.wait5 && t >= this.wait5) { this.wait5 = 0; drop = true; }
    if (this.first && performance.now() > this.first) { this.first = 0; drop = true; }
    if (drop && !f.on && !f.coming && !S.rising) this.fall();
    // Gone after a few minutes if nobody comes for it; it chimes when you're close.
    if (f.on) {
      const k = dist(f.d, m.d); f.near = k < 4; if (f.t > 240) this.gone(f);
      else if (k < 9 && now > this.chime) { this.chime = now + 1600 + k * 220; const v = .04 + .16 * (1 - k / 9); [2637, 3136, 3951].forEach((q, i) => setTimeout(() => this.pl === pl && pl.Sound.play(q, .5, v, 'sine'), i * 110)); }
    }
  },
  // A shooting star across what you're looking at: in a shower, away from the shower's point.
  streak(w, S, s, sh, seed) {
    const cam = w.cam, r = (b) => hash(seed, s, b); let x0, y0, ang;
    if (sh) { const a = r(3) * PI * 2, d = .15 + r(4) * .5; x0 = sh.x + cos(a) * d; y0 = sh.y + sin(a) * d * .6 - .2; ang = a; if (y0 < .15) return; }
    else { x0 = r(3) * 1.6 - .8; y0 = .35 + r(4) * .55; ang = PI + (r(5) - .5) * 1.6 + (x0 < 0 ? -.5 : .5) * (r(6) < .5 ? 1 : -1); }
    const len = .25 + r(7) * .45, x1 = x0 + cos(ang) * len, y1 = y0 + sin(ang) * len * .7, a = this.ray(cam, x0, y0), b = this.ray(cam, x1, y1);
    const big = r(13), color = big > .93 ? '#b8ffcf' : big > .8 ? '#ffe2a8' : '#dfe8ff';
    S.add(a, b, .45 + r(14) * .55, (big > .8 ? .55 : .32) * (.8 + r(15) * .5), C.set(color).multiplyScalar(big > .8 ? 2.4 : 1.7), { trail: .45 });
  },
  ray(cam, x, y) { V.set(x, y, .5).unproject(cam).sub(cam.position).normalize(); return cam.position.clone().addScaledVector(V, 80); },
  // A star comes down a few steps ahead of you, where there's room.
  fall() {
    const pl = this.pl, w = pl && pl.w, S = w && w.starsUp, m = pl && pl.me; if (!S || !m) return false; const f = S.fallen;
    const fwd = tangent(w.cam.getWorldDirection(new V3()), m.d.clone()), ok = d => dist(d, POLE) > DISC + 1 && dist(d, P.pond) > POND + 1.2 && !w.solids.some(([c, r]) => dist(c, d) < r + .6);
    // Somewhere you can see it land: on the screen, not too near the edges.
    const seen = q => { V.copy(q).multiplyScalar(R + height(q) + .55).project(w.cam); return V.z < 1 && abs(V.x) < .7 && V.y > -.6 && V.y < 0; };
    let d = null, close = null; for (let i = 0; i < 120 && !d; i++) { const q = i < 60 ? near(m.d, fwd, (random() - .5) * 6, 2.2 + random() * 3.8) : near(m.d, fwd.clone().applyAxisAngle(m.d, (random() - .5) * 3.2), 0, 1.8 + random() * (i < 100 ? 4 : 8)); if (!ok(q)) continue; if (seen(q)) d = q; else if (!close || dist(q, m.d) < dist(close, m.d)) close = q; }
    d = d || close; if (!d) return false;
    const y = R + height(d), land = d.clone().multiplyScalar(y + .55); f.d = d; f.coming = true;
    const done = () => {
      f.coming = false; if (!this.pl) return; f.on = true; f.t = 0; f.near = false; f.g.position.copy(d).multiplyScalar(y); f.g.quaternion.setFromUnitVectors(POLE, d); f.g.visible = true;
      w.burst(land, 60, ['#fff6d6', '#ffd25a', '#ffffff', '#ffb347'], 3.6, 1.2, 2.5); pl.Sound.play(70, .6, .5, 'sine', 40); pl.Sound.chord([1318.5, 1760, 2349.3], .05, .2); haptic(20);
      if (!store.get('axdio_planet_fallen')) { store.set('axdio_planet_fallen', '1'); UI.toast('A star fell nearby. Go and catch it'); } pl.live('A star fell nearby');
    };
    if (REDUCED.matches) { done(); return true; }
    const from = land.clone().addScaledVector(d, 40).addScaledVector(fwd, 22).addScaledVector(V.crossVectors(d, fwd).normalize(), (random() - .5) * 30);
    S.add(from, land, 1.7, .75, C.set('#ffe7a8').multiplyScalar(2.6), { trail: .3, ease: 1, land: done }); pl.Sound.play(1800, 1.6, .08, 'sine', 300);
    return true;
  },
  gone(f) { f.on = false; f.g.visible = false; if (f.light) f.light.intensity = 0; },
  ask(m) {
    const S = this.S(), f = S && S.fallen; if (!f || !f.on || m.seat >= 0) return null; const k = dist(f.d, m.d);
    return k < 1.5 ? { star: true, k, label: 'Catch the star', hot: true } : null;
  },
  // Caught: it goes back up, and stays in your sky.
  take() {
    const pl = this.pl, w = pl && pl.w, S = w && w.starsUp, m = pl && pl.me, f = S && S.fallen; if (!f || !f.on || !m) return;
    const fwd = tangent(w.cam.getWorldDirection(new V3()), m.d.clone()), up = fwd.clone().addScaledVector(f.d, -.12 + random() * .14).addScaledVector(V.crossVectors(f.d, fwd).normalize(), (random() - .5) * .5).normalize();   // just over the edge of the world ahead: where the camera sees the sky
    const from = f.g.position.clone().addScaledVector(f.d, .55), list = this.mine(); list.push([up.x, up.y, up.z].map(v => Math.round(v * 1000))); while (list.length > KEEP) list.shift(); store.set(MINE, JSON.stringify(list));
    this.gone(f); w.burst(from, 70, ['#fff6d6', '#ffd25a', '#ffffff'], 3.2, 1.2, -1.2); pl.Sound.chord([783.99, 1046.5, 1318.5, 1568, 2093], .07, .35); haptic(30);
    m.f.copy(fwd); if (m.gf) m.gf.copy(m.f); pl.act('cheer'); pl.poke();
    const before = S.sky.links, arrive = () => { if (!this.pl || !w.starsUp) return; S.rising = null; S.sky.set(this.mine(), true); pl.Sound.chord([1568, 2093, 2637], .09, .22); if (S.sky.links > before && S.sky.links >= 2) setTimeout(() => this.pl === pl && this.card(S.sky.n, true), 900); };
    if (REDUCED.matches) arrive(); else S.rising = S.add(from, up.clone().multiplyScalar(SKY), 2.3, .5, C.set('#ffe7a8').multiplyScalar(2.4), { trail: .25, ease: 1, rise: arrive });
    this.card(list.length, false); pl.live(`You caught a star. ${list.length} in your sky`);
  },
  card(n, shape) {
    const el = this.pl && this.pl.el; if (!el) return; let c = el.querySelector('.pl-star'); if (!c) { c = document.createElement('div'); c.className = 'pl-catch pl-star'; c.setAttribute('role', 'status'); el.appendChild(c); }
    const title = shape ? 'Your stars make a shape' : n === 1 ? 'A star of your own' : 'Another star of your own', note = shape ? `${n} stars, joined up in your sky` : n === 1 ? 'It stays in your sky' : `${n} in your sky`;
    c.innerHTML = `${starPic}<span><b>${title}</b><small>${note}</small></span>`; c.hidden = false; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
    clearTimeout(this.cardT); this.cardT = setTimeout(() => { c.hidden = true; }, 5200);
  },
  // For tests (and the curious): a shower starting now, for a while.
  storm(sec = SHOWER) { const t = clock(); this.test = { start: t, end: t + sec, x: 0, y: 1, q: -1 }; this.shown = -1; },
};
const css = `#planet .pl-star svg { width: 44px; height: 44px; } #planet .pl-star em { color: #a16207; }`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Stars = Stars;
})();
