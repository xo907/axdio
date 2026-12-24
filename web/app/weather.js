/* Axdio — Weather on the party planet (loaded by party.js after owl.js, before planet.js).
   Now and then a shower comes over: the clouds grey and thicken, the light goes soft, rain streaks down around you,
   rings splash up on the ground and the pond, and it patters. When it clears by day a rainbow stands in the sky over
   towards the pond. In winter the same weather brings flurries instead: the snow thickens and the wind drives it, then
   it eases off to a few flakes. The times come from the clock and the party, so everyone in it has the same weather.
   No rain while the meteors fall (stars.js). With reduced motion the rain is thinner and slower. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Weather) return;
const { UI, REDUCED } = AX, { share } = G;
const { tangent, dist, height, P, R, POLE, POND, DISC } = AX.World, V3 = T.Vector3, { sin, cos, min, max, floor, random, sqrt } = Math;
const clock = () => (window.AXClock ? window.AXClock() : Date.now()) / 1000;
const hash = (seed, a, b) => { let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(seed | 0, -1640531535); x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; x = Math.imul(x, 1103515245); return ((x ^ (x >>> 15)) >>> 0) / 4294967296; };
const ss = (a, b, x) => { const k = min(1, max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const V = new V3(), V2 = new V3(), F = new V3(), C = new T.Color();
// A shower in some of the 10-minute slots: clouds gather (40 s), rain (2–3½ min), clears (50 s), a rainbow after.
const SLOT = 600, GATHER = 40, BOX = 18, SPLASH = 96;
const grey = (c, k) => { const l = c.r * .3 + c.g * .55 + c.b * .15; return c.clone().lerp(new T.Color(l, l, l * 1.08), .75).multiplyScalar(k); };

const Weather = {
  // The weather at time t (seconds) for this party: cloud, rain (or flurry), rainbow, each 0..1, and the shower's number.
  at(seed, t) {
    if (this.test) return this.test;
    const q = floor(t / SLOT), none = { cloud: 0, rain: 0, bow: 0, q: -1 };
    if (hash(seed, q, 1) > .45) return none;
    const long = 120 + hash(seed, q, 2) * 90, start = q * SLOT + 20 + hash(seed, q, 3) * (SLOT - GATHER - long - 180), x = t - start, end = GATHER + long;
    if (x < 0 || x > end + 140) return none;
    if (AX.Stars && AX.Stars.shower) { const s = AX.Stars.shower(seed, start) || AX.Stars.shower(seed, start + end); if (s && s.start < start + end + 60 && s.end > start) return none; }
    const rain = ss(GATHER - 15, GATHER + 10, x) * (1 - ss(end - 15, end + 15, x)) * (.78 + .22 * sin(x * .09 + q));
    return { cloud: ss(0, GATHER, x) * (1 - ss(end, end + 50, x)), rain, bow: hash(seed, q, 4) < .85 ? ss(end - 5, end + 20, x) * (1 - ss(end + 80, end + 130, x)) : 0, q, wind: hash(seed, q, 5) * 6.283 };
  },

  /* ---- In the world (world.js calls this while it builds, after the owl) ---- */
  build(w) {
    const h = w.hour, still = REDUCED.matches, W = w.weather = { cloud: 0, rain: 0, bow: 0, q: -1, wind: 0, show: { cloud: 0, rain: 0, bow: 0 } };
    // What the sky, clouds, sun and air are without weather, and what they go to in a shower.
    const su = w.skyU, cu = w.cloudU, dark = h.stars ? .55 : .72;
    W.sky = su && ['a', 'b', 'c', 'd'].map(k => [su[k].value.clone(), grey(su[k].value, dark)]);
    W.clouds = cu && [[cu.top.value.clone(), grey(cu.top.value, h.stars ? .7 : .78)], [cu.low.value.clone(), grey(cu.low.value, .6)]];
    W.haze = [w.scene.fog.color.clone(), grey(w.scene.fog.color, dark)]; W.sun = w.sun.intensity; W.stars = h.stars;
    if (!w.winter) this.rain(w, W, still);
    w.ticks.push((t, dt, up) => this.look(w, W, t, dt, up));
  },
  // Raindrops in a box around the camera that moves with it (as winter.js's snow), each a thin streak facing you.
  rain(w, W, still) {
    const n = Math.round((w.level > 2 ? 1800 : w.level > 1 ? 1100 : 450) * (still ? .4 : 1)), pg = new T.PlaneGeometry(1, 1), g = new T.InstancedBufferGeometry();
    g.index = pg.index; g.setAttribute('position', pg.attributes.position); const at = new Float32Array(n * 3), rnd = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { at.set([random() * BOX, random() * BOX, random() * BOX], i * 3); rnd.set([random(), (i + random()) / n], i * 2); }
    g.setAttribute('aP', new T.InstancedBufferAttribute(at, 3)); g.setAttribute('aR', new T.InstancedBufferAttribute(rnd, 2)); g.instanceCount = n; w.trash.push(pg);
    const u = W.u = { uC: { value: new V3() }, uDrift: { value: new V3() }, uFall: { value: new V3(0, -1, 0) }, uDense: { value: 0 }, uOp: { value: w.hour.stars ? .7 : .6 }, uLen: { value: still ? .25 : .62 }, uCol: { value: new T.Color(w.hour.stars ? '#a9bde8' : '#dbe7f2') } };
    const m = new T.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: `attribute vec3 aP; attribute vec2 aR; uniform vec3 uC, uDrift, uFall; uniform float uDense, uLen; varying float vA, vY, vX;
        void main(){ vec3 q = fract((aP - uDrift - uC) / ${BOX}. + .5) - .5, p = uC + q * ${BOX}.; float r = length(q) * 2.;
          vA = (1. - smoothstep(.6, 1., r)) * step(aR.y, uDense) * smoothstep(${R - .2}, ${R + .4}, length(p));
          vec3 ax = normalize(uFall), sd = normalize(cross(ax, normalize(p - cameraPosition)));
          p += sd * position.x * .014 * (1. + aR.x) + ax * position.y * uLen * (.7 + aR.x * .6); vY = position.y + .5; vX = position.x * 2.;
          vec4 mv = viewMatrix * vec4(p, 1.); vA *= smoothstep(1., 2.6, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform float uOp; uniform vec3 uCol; varying float vA, vY, vX; void main(){ gl_FragColor = vec4(uCol, uOp * vA * (.25 + .75 * vY) * (1. - vX * vX)); }' });
    const drops = W.drops = new T.Mesh(g, m); drops.frustumCulled = false; drops.renderOrder = 46; drops.visible = false; w.scene.add(drops);
    // Splashes: rings that open and fade where a drop lands, bigger and slower on the pond.
    const sg = new T.InstancedBufferGeometry(); sg.index = pg.index; sg.setAttribute('position', pg.attributes.position);
    const sat = new Float32Array(SPLASH * 3), sn = new Float32Array(SPLASH * 3), sb = new Float32Array(SPLASH * 3).fill(-99);
    for (const [k, a] of [['aAt', sat], ['aN', sn], ['aB', sb]]) sg.setAttribute(k, new T.InstancedBufferAttribute(a, 3)); sg.instanceCount = SPLASH;
    const sm = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { time: share.time, uOp: { value: 0 }, uCol: u.uCol },
      vertexShader: `attribute vec3 aAt, aN, aB; uniform float time; varying vec2 vQ; varying float vK;
        void main(){ float age = (time - aB.x) / aB.z; vK = age < 0. || age > 1. ? 0. : 1. - age; float s = aB.y * (.2 + .8 * sqrt(clamp(age, 0., 1.)));
          vec3 t1 = normalize(cross(aN, abs(aN.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), t2 = cross(aN, t1);
          vQ = position.xy * 2.; gl_Position = projectionMatrix * viewMatrix * vec4(aAt + aN * .015 + (t1 * position.x + t2 * position.y) * s * 2. * step(.0001, vK), 1.); }`,
      fragmentShader: 'uniform float uOp; uniform vec3 uCol; varying vec2 vQ; varying float vK; void main(){ float d = length(vQ), ring = smoothstep(.62, .86, d) * smoothstep(1., .9, d); gl_FragColor = vec4(uCol * 1.15, ring * vK * uOp); }' });
    const rings = new T.Mesh(sg, sm); rings.frustumCulled = false; rings.renderOrder = 44; rings.visible = false; w.scene.add(rings);
    W.splash = { rings, sm, sat, sn, sb, g: sg, next: 0, owed: 0 };
  },
  // A drop lands somewhere near p (a direction).
  land(w, S, p, t) {
    const k = 1 + sqrt(random()) * 7.5; V2.set(random() - .5, random() - .5, random() - .5); tangent(V2, p).normalize();
    V.copy(p).multiplyScalar(R).addScaledVector(V2, k).normalize();
    if (w.solids.some(([c, x]) => dist(c, V) < x)) return;
    const wet = dist(V, P.pond) < POND - .2, y = wet ? R - .13 : R + height(V) + (dist(V, POLE) < DISC ? .1 : 0), i = S.next; S.next = (S.next + 1) % SPLASH;
    S.sat.set([V.x * y, V.y * y, V.z * y], i * 3); S.sn.set([V.x, V.y, V.z], i * 3); S.sb.set([t - random() * .02, wet ? .2 + random() * .12 : .07 + random() * .05, wet ? .8 + random() * .3 : .28 + random() * .1], i * 3);
    for (const k of ['aAt', 'aN', 'aB']) S.g.attributes[k].needsUpdate = true;
  },
  look(w, W, t, dt, up) {
    const off = AX.Arena && AX.Arena.on, now = off ? { cloud: 0, rain: 0, bow: 0, q: -1 } : this.at(w.seed || 7, clock()), s = W.show, e = min(1, dt * .8);
    Object.assign(W, { cloud: now.cloud, rain: now.rain, bow: now.bow, wind: now.wind || 0 }); if (now.q >= 0) W.q = now.q;
    s.cloud += (now.cloud - s.cloud) * e; s.rain += (now.rain - s.rain) * e; s.bow += (now.bow * (W.stars < 1 ? 1 : 0) - s.bow) * e;
    const k = w.winter ? s.cloud * .8 : s.cloud, su = w.skyU, cu = w.cloudU;
    if (W.sky) ['a', 'b', 'c', 'd'].forEach((n, i) => su[n].value.copy(W.sky[i][0]).lerp(W.sky[i][1], k));
    if (W.clouds) { cu.top.value.copy(W.clouds[0][0]).lerp(W.clouds[0][1], k); cu.low.value.copy(W.clouds[1][0]).lerp(W.clouds[1][1], k); if (cu.more) cu.more.value = k; }
    if (su && su.stars) su.stars.value = W.stars * (1 - k * .85); if (w.starOn) w.starOn.value = W.stars * (1 - k * .8); if (w.auroraOn) w.auroraOn.value = max(.15, 1 - s.cloud * 1.3);
    w.scene.fog.color.copy(W.haze[0]).lerp(W.haze[1], k); w.mist = k * (w.winter ? .7 : .45); w.sun.intensity = W.sun * (1 - k * .45);
    if (!off) { const f = 1 - k * .14; w.post.exposure *= f / (W.ex || 1); W.ex = f; }        // relative, so the arena's own exposure is left alone
    if (su && su.bow) { su.bow.value = s.bow; if (s.bow > .001 && up) this.bowAt(su.bowAt.value, up, dt); }
    if (!up) return;
    // Winter: the snow thickens and the wind drives it.
    const sf = w.snowFall; if (sf) { const f = s.rain; sf.u.uDense.value = .55 + .45 * f; sf.fast = 1 + f * .9; sf.big = 1 + f * .35; F.set(cos(W.wind), 0, sin(W.wind)); tangent(F, up).normalize(); sf.wind.copy(F).multiplyScalar(f * (1.6 + sin(t * .7) * .6) * (REDUCED.matches ? .3 : 1)); }
    const u = W.u; if (!u) return;
    const on = s.rain > .01; W.drops.visible = on; W.splash.rings.visible = on; if (!on) return;
    u.uDense.value = s.rain; W.splash.sm.uniforms.uOp.value = .55 * min(1, s.rain * 1.5);
    const c = w.cam; u.uC.value.copy(c.position).lerp(V.copy(up).multiplyScalar(R + 3), .5);
    F.set(cos(W.wind), 0, sin(W.wind)); tangent(F, up).normalize(); u.uFall.value.copy(up).negate().addScaledVector(F, .16).normalize();
    const d = u.uDrift.value; d.addScaledVector(u.uFall.value, -(REDUCED.matches ? 3.5 : 9.5) * dt); d.set(d.x % BOX, d.y % BOX, d.z % BOX);
    const S = W.splash; S.owed += dt * s.rain * (w.level > 1 ? 70 : 35); while (S.owed >= 1) { S.owed--; this.land(w, S, up, t); }
  },
  // Where the rainbow's middle is: low over towards the pond from where you are, so it stays put as you turn.
  bowAt(o, up, dt) {
    V.copy(P.pond).addScaledVector(up, -up.dot(P.pond)); if (V.lengthSq() < .004) return; V.normalize();
    V2.copy(V).multiplyScalar(cos(.42)).addScaledVector(up, -sin(.42)).normalize(); if (o.lengthSq() < .5) o.copy(V2); else o.lerp(V2, min(1, dt * 2)).normalize();
  },

  /* ---- While the planet is open (planet.js) ---- */
  open(pl) { this.pl = pl; this.said = -1; this.noise = null; },
  shut() { this.hush(true); this.pl = null; },
  tick(dt) {
    const pl = this.pl, w = pl && pl.w, W = w && w.weather; if (!W) return;
    if (W.show.bow > .5 && W.q !== this.said && !(AX.Games && AX.Games.at)) { this.said = W.q; pl.live && pl.live('A rainbow, over towards the pond'); UI.toast('A rainbow!'); }
    this.sound(pl, w, W, dt);
  },
  // Rain pattering, or the wind in a flurry: filtered noise, as loud as the rain is heavy.
  sound(pl, w, W, dt) {
    const Snd = pl.Sound, c = Snd && Snd.ctx, want = W.show.rain * (w.winter ? .4 : .6) * (Snd ? Snd.level('planet') : 0);
    if (!c || !Snd.out) { this.hush(true); return; }
    let N = this.noise;
    if (N && N.c !== c) { this.hush(true); N = null; }
    if (!N) { if (want < .02) return; N = this.noise = this.make(c, Snd.out, w.winter); if (!N) return; }
    const tt = c.currentTime; N.g.gain.setTargetAtTime(want * (w.winter ? 1 + .5 * sin(tt * .6) : 1), tt, .4);
    if (w.winter) N.f.frequency.setTargetAtTime(380 + 260 * W.show.rain + 140 * sin(tt * .45), tt, .3);
    if (want < .01) { N.idle = (N.idle || 0) + dt; if (N.idle > 4) this.hush(); } else N.idle = 0;
  },
  make(c, out, winter) {
    try {
      const len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0); let last = 0;
      for (let i = 0; i < len; i++) { const x = random() * 2 - 1; last = winter ? last * .97 + x * .03 : x; d[i] = winter ? last * 6 : x * (random() < .002 ? 3 : .6); }
      const src = c.createBufferSource(), f = c.createBiquadFilter(), hp = c.createBiquadFilter(), g = c.createGain(); src.buffer = b; src.loop = true;
      f.type = winter ? 'bandpass' : 'lowpass'; f.frequency.value = winter ? 500 : 3200; f.Q.value = winter ? .8 : .4; hp.type = 'highpass'; hp.frequency.value = winter ? 120 : 420;
      g.gain.value = 0; src.connect(hp); hp.connect(f); f.connect(g); g.connect(out); src.start();
      return { c, src, g, f };
    } catch (e) { return null; }
  },
  hush(now) { const N = this.noise; if (!N) return; this.noise = null; try { N.g.gain.setTargetAtTime(0, N.c.currentTime, .1); N.src.stop(N.c.currentTime + (now ? .05 : .5)); } catch (e) { /* closed */ } },
};
AX.Weather = Weather;
})();
