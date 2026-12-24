/* Axdio — A hot-air balloon on the party planet (loaded by party.js after weather.js, before planet.js).
   It stands on its own field past the game tables, tied down, its burner ticking over. Climb into the basket (four
   seats) and when its time comes it rises, drifts slowly round the whole planet, over the tables, the fire, the record,
   the pond and the moon, through the clouds, and comes down where it started. E up there fires the burner: a roar,
   a flame, the envelope glows, it lifts a little, and everyone sees and hears it. Its times come from the clock and the
   party, so everyone sees it in the same place; the people in it ride along for everyone. With reduced motion it
   doesn't sway. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Balloon) return;
const { UI, REDUCED, haptic } = AX, { S, put, as, rbox } = G;
const { near, toward, tangent, dist, height, face, Beat, P, R, POLE } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, random, floor, round } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const clock = () => (window.AXClock ? window.AXClock() : Date.now()) / 1000;
const ss = (a, b, x) => { const k = min(1, max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const V = new V3(), V2 = new V3(), F = new V3(), TAU = PI * 2;
// Every five minutes: on the ground until 70 s, up from 72, round the planet from 90 to 268, down by 286.
const CYCLE = 300, BOARD = 70, HIGH = 8.2, ALOFT = .25;
const GORES = ['#ff6f7d', '#ffd166', '#4fc3d9', '#ffffff', '#a98af0', '#ffd166'];
const SEATS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

const Balloon = {
  // Where it is in its round at time t (seconds): how far along the route (0..1) and how high above its field.
  at(seed, t) {
    const x = this.test != null ? this.test : ((t + (seed % 997) * 7) % CYCLE + CYCLE) % CYCLE, k = ss(90, 268, x);     // test: a time in the round
    return { x, u: k, alt: HIGH * ss(72, 122, x) * (1 - ss(250, 286, x)), left: x < BOARD ? BOARD - x : 0, back: x < BOARD ? 0 : CYCLE - x };
  },

  /* ---- In the world (world.js calls this while it builds, after the weather) ---- */
  build(w) {
    const lv = w.level, d = P.balloon, f = toward(d, P.games), o = { clean: true, shadow: lv > 1 };
    // Its field: a ring of stones, a post with a lamp, and the stake it's tied to.
    const fg = w.spot(d, f), r = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    w.solid(fg, [as(S.STONE, r.map(i => { const a = i / 12 * TAU; return put(G.lump(.16, 3, .3, i + 3), '#b3adbd', sin(a) * 1.95, .02, cos(a) * 1.95, 1.1, .45, 1); })),
      as(S.WOOD, put(new T.CylinderGeometry(.07, .09, 1.8, 10), '#8a6a48', 2.55, .9, -.6), put(rbox(.62, .3, .05, .02), '#b98a5a', 2.55, 1.32, -.52)),
      as(S.METAL, put(new T.CylinderGeometry(.03, .045, .3, 8), '#7f8a96', 0, .12, -1.25))], { shadow: false });
    w.solid(fg, [put(new T.SphereGeometry(.09, 14, 10), '#ffd27a', 2.55, 1.86, -.6)], { lit: true });
    const lamp = w.halo('#ffc070', 1.7, .4 + .5 * w.hour.glow); lamp.position.set(2.55, 1.86, -.6); fg.add(lamp);
    w.solids.push([near(d, f, 2.55, -.6), .2]);
    // The balloon: basket at the bottom, burner over it, envelope above, all in one group that rides the route.
    const g = new T.Group(), sway = new T.Group(); g.add(sway); w.scene.add(g);
    const wall = .82, half = .8;
    // An open basket: four woven sides, a floor, a padded rim.
    const sides = [0, 1, 2, 3].map(i => { const a = i * PI / 2; return [sin(a), cos(a), a]; });
    w.solid(sway, [as(S.WEAVE, sides.map(([x, z, a]) => put(rbox(half * 2, wall, .09, .04), '#b98a50', x * (half - .045), wall / 2, z * (half - .045), 1, 1, 1, 0, a, 0)), put(rbox(half * 2 - .1, .06, half * 2 - .1, .02), '#a9794b', 0, .03, 0)),
      as(S.SKIN, sides.map(([x, z, a]) => put(new T.CapsuleGeometry(.055, half * 2, 4, 10), '#7a4a2c', x * (half - .045), wall, z * (half - .045), 1, 1, 1, 0, a, PI / 2))),
      as(S.WOOD, SEATS.map(([x, z]) => put(rbox(.42, .08, .42, .03), '#c29466', x * (half - .26), .36, z * (half - .26)))),
      // Sandbags hanging on the sides.
      as(S.KNIT, [0, 1, 2, 3].flatMap(i => [-.35, .35].map(s => { const a = i * PI / 2, x = sin(a), z = cos(a); return put(new T.SphereGeometry(.11, 10, 8), '#d8c29a', x * (half + .08) + z * s, wall - .3, z * (half + .08) - x * s, 1, 1.3, .8); }))),
      // The frame up to the burner, and ropes from the basket's corners to the envelope's mouth.
      as(S.METAL, SEATS.map(([x, z]) => rod([x * (half - .06), wall, z * (half - .06)], [x * .28, 2.05, z * .28], .018, '#5f6670')),
        put(new T.CylinderGeometry(.24, .2, .26, 16), '#9aa3ad', 0, 2.12, 0), put(new T.TorusGeometry(.26, .025, 6, 24), '#c9d0d8', 0, 2.25, 0, 1, 1, 1, PI / 2)),
      as(S.MATTE, SEATS.map(([x, z]) => rod([x * (half - .02), wall + .05, z * (half - .02)], [x * .55, 2.7, z * .55], .01, '#6b5a48')))], o);
    // The envelope: gores of colour, round at the top, narrowing to its mouth over the burner.
    const prof = [], n = lv > 1 ? 22 : 13; for (let i = 0; i <= n; i++) { const a = i / n; const y = 2.65 + a * 5.5, rr = a < .62 ? .55 + 2.05 * sin(a / .62 * PI / 2) ** 1.3 : 2.6 * sqrt1(1 - ((a - .62) / .38) ** 2); prof.push(new T.Vector2(max(.02, rr), y)); }
    prof.push(new T.Vector2(0, 2.65 + 5.5)); const per = lv > 1 ? 4 : 2, NG = 12;
    w.solid(sway, [as(S.POLY, Array.from({ length: NG }, (_, i) => { const geo = new T.LatheGeometry(prof, per, i / NG * TAU, TAU / NG); return { g: geo, c: GORES[i % GORES.length], d: (x, y, z) => { const a = (Math.atan2(x, z) / TAU * NG % 1 + 1) % 1; return .82 + .18 * sin(a * PI); } }; })),
      as(S.KNIT, put(new T.CylinderGeometry(.56, .5, .22, 20, 1, true), '#3f3a52', 0, 2.62, 0), put(new T.TorusGeometry(.56, .035, 6, 24), '#3f3a52', 0, 2.73, 0, 1, 1, 1, PI / 2)),
      as(S.GLOSS, put(new T.CylinderGeometry(.42, .42, .06, 18), '#ffd166', 0, 8.14, 0))], { ...o, s: S.POLY });
    // The flame, a glow round it, and a glow inside the envelope when it burns.
    const flame = new T.Mesh(new T.ConeGeometry(.16, .9, 12, 1, true).translate(0, .45, 0), new T.MeshBasicMaterial({ color: new T.Color('#ffb347').multiplyScalar(2.2), transparent: true, opacity: .85, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }));
    flame.position.y = 2.25; sway.add(flame);
    const core = new T.Mesh(new T.ConeGeometry(.07, .5, 10, 1, true).translate(0, .25, 0), new T.MeshBasicMaterial({ color: new T.Color('#9fd0ff').multiplyScalar(2), transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    core.position.y = 2.25; sway.add(core);
    const fh = w.halo('#ffb050', 2.4, 0); fh.position.y = 2.6; sway.add(fh);
    const inside = w.halo('#ff9a40', 8.5, 0); inside.position.y = 5.2; sway.add(inside);
    const seats = SEATS.map(([x, z], i) => { w.seat(sway, x * (half - .26), .42, z * (half - .26), Math.atan2(x, z), d.clone(), 'Climb into the balloon'); const s = w.seats[w.seats.length - 1]; s.balloon = i; return s; });
    // Where people walk round it while it's down (taken away while it's up).
    const solid = [d.clone(), 1.02]; w.solids.push(solid);
    // Its route: round the planet over the places, and home again, at its height.
    const way = [d, P.games, P.fire, POLE, P.pond, P.camp, P.moon, d].map(x => x.clone().multiplyScalar(R));
    const route = new T.CatmullRomCurve3(way, false, 'centripetal');
    w.balloon = { g, sway, flame, core, fh, inside, seats, solid, route, d, f, burn: 0, lift: 0, next: 2, alt: 0, u: 0, dir: d.clone(), fwd: f.clone(), roll: 0, pitch: 0, lv, night: w.hour.glow };
    this.place(w.balloon, 0, 0, 0);
    w.ticks.push((t, dt) => this.move(w, w.balloon, t, dt));
  },
  // Its place now: along the route and up, facing the way it drifts, swaying a little.
  move(w, B, t, dt) {
    if (AX.Arena && AX.Arena.on) return;
    const a = this.at(w.seed || 7, clock());
    B.u = a.u; B.alt = a.alt; B.lift = max(0, B.lift - dt * .25);
    const up = B.route.getPointAt(a.u, V).normalize(); B.dir.copy(up);
    B.route.getTangentAt(min(.999, max(.001, a.u)), F); tangent(F, up); if (a.u > .001 && a.u < .999) B.fwd.lerp(F, min(1, dt * .8)); else B.fwd.lerp(B.f, min(1, dt * .4)); tangent(B.fwd, up);
    const still = REDUCED.matches, k = min(1, a.alt / 2);
    B.roll = still ? 0 : (sin(t * .43) * .035 + sin(t * 1.1) * .012) * k; B.pitch = still ? 0 : sin(t * .37 + 1) * .03 * k;
    this.place(B, a.alt + B.lift * k, B.roll, B.pitch);
    // The flame: a pilot light all the time, a roar now and then (more on the way up), and when someone fires it.
    if ((B.next -= dt) <= 0) { const climb = a.x > 68 && a.x < 124, up2 = a.alt > ALOFT; B.next = climb ? 1.6 + random() * 1.4 : up2 ? 6 + random() * 6 : 14 + random() * 14; if (climb || up2 || this.near(w, B) < 12) this.roar(B, climb ? .8 : .55, false); }
    B.burn = max(0, B.burn - dt);
    const fire = B.burn > 0 ? min(1, B.burn * 4, (B.burnLong - B.burn) * 8) : 0, flick = .85 + sin(t * 31) * .1 + sin(t * 17.3) * .07;
    B.flame.scale.set(.5 + fire * .7, (.22 + fire * 1.5) * flick, .5 + fire * .7); B.flame.material.opacity = .55 + fire * .4;
    B.core.scale.set(1, .5 + fire * 1.2 * flick, 1);
    B.fh.material.opacity = (.12 + fire * .7) * flick; B.inside.material.opacity = fire * (.12 + B.night * .42) * flick;
    // Down: its field is solid; up: open ground, and nobody can climb in.
    const up3 = a.alt + B.lift > ALOFT; B.solid[1] = up3 ? -1 : 1.02;
    const tm = a.left > 0 ? `${floor(a.left / 60)}:${String(floor(a.left % 60)).padStart(2, '0')}` : '';
    B.g.updateMatrixWorld(true);
    for (const s of B.seats) { s.off = up3; s.anchor.getWorldPosition(V2); s.d.copy(V2).normalize(); s.name = a.left > 0 ? `Climb into the balloon (off in ${tm})` : 'Climb into the balloon'; }
  },
  place(B, alt, roll, pitch) {
    const d = B.dir; B.g.position.copy(d).multiplyScalar(R + height(d) * (1 - min(1, alt / 2)) + alt);
    face(B.g.quaternion, d, B.fwd); B.sway.rotation.set(pitch, 0, roll);
  },
  near(w, B) { return w.cam ? w.cam.position.distanceTo(B.g.position) : 99; },

  /* ---- On the planet ---- */
  open(pl) { this.pl = pl; this.was = false; this.rode = false; this.told = false; },
  shut() { this.pl = null; },
  B() { const w = this.pl && this.pl.w; return w && w.balloon; },
  // Is this person in the basket while it's up?
  aloft(p) { const B = this.B(); return !!(B && p && p.seat >= 0 && B.seats.some(s => s.i === p.seat) && B.alt + B.lift > ALOFT); },
  aboard(p) { const B = this.B(); return !!(B && p && p.seat >= 0 && B.seats.some(s => s.i === p.seat)); },
  // How much further back the camera stands: more the higher you are in it.
  wide() { const B = this.B(), m = this.pl && this.pl.me; return this.aboard(m) ? min(1, (B.alt + B.lift) / HIGH) : 0; },
  tick(dt) {
    const pl = this.pl, B = this.B(), m = pl && pl.me; if (!B || !m) return;
    const on = this.aboard(m), up = B.alt + B.lift > ALOFT;
    if (on && up && !this.was) { pl.live('The balloon takes off'); if (!store.get('axdio_planet_balloonhelp')) { store.set('axdio_planet_balloonhelp', '1'); UI.toast(matchMedia('(pointer: coarse)').matches ? 'Up you go! Tap the button to fire the burner' : 'Up you go! E fires the burner'); } }
    if (on && B.alt > HIGH * .8) this.rode = true;
    if (this.rode && !up) {
      this.rode = false; const n = (+store.get('axdio_planet_balloon') || 0) + 1; store.set('axdio_planet_balloon', String(n));
      if (on) { UI.toast(n === 1 ? 'Back on the ground. What a view' : `Balloon rides: ${n}`); pl.live('The balloon has landed'); }
    }
    this.was = on && up;
  },
  ask(m) {
    const B = this.B(); if (!B) return null;
    if (this.aloft(m)) return { balloon: 'burn', k: 0, label: 'Fire the burner', now: true };
    const k = dist(m.d, B.d); if (k > 3.4 || m.seat >= 0 || B.alt + B.lift <= ALOFT) return null;
    const a = this.at(this.pl.w.seed || 7, clock()), s = round(a.back);
    return { balloon: 'when', k: k + 1, label: s > 90 ? `The balloon is back in ${round(s / 60)} min` : s > 25 ? `The balloon is back in ${round(s / 10) * 10} s` : 'The balloon is coming down' };
  },
  use(a) {
    const pl = this.pl; if (!pl || !a) return;
    if (a.balloon === 'when') { UI.toast(a.label); return; }
    if (a.balloon !== 'burn' || performance.now() < (this.burnAt || 0)) return;
    this.burnAt = performance.now() + 1100; this.fire(pl.me, true); pl.events.push({ k: 'burn' }); pl.poke(); haptic(12);
  },
  // Someone in it fired the burner (this browser, or another through the planet's events).
  seen(p) { if (p && !p.mine && this.aboard(p)) this.fire(p, false); },
  fire(p, mine) { const B = this.B(); if (!B) return; this.roar(B, 1, true); B.lift = min(2.2, B.lift + .55); if (mine) this.pl.live('Whoosh'); },
  roar(B, size, loud) {
    B.burnLong = B.burn = .45 + size * .55;
    const pl = this.pl, w = pl && pl.w; if (!w) return;
    const k = max(0, 1 - this.near(w, B) / 40); if (k > .02) this.whoosh(B.burn, (loud ? .9 : .5) * k);
    if (loud && w.burst && !REDUCED.matches) { B.flame.getWorldPosition(V); w.burst(V.addScaledVector(B.dir, .9).clone(), 10, ['#ffb347', '#ffd166', '#ff7a3a'], 1.2, .6, -1.5); }
  },

  /* ---- The burner's roar, made on the spot: noise through a low filter that swells and fades ---- */
  whoosh(long, vol) {
    const Snd = this.pl && this.pl.Sound, c = Snd && Snd.ctx; if (!c || !Snd.out) return; const lv = Snd.level('planet') * vol; if (lv < .02) return;
    try {
      if (c.state === 'suspended') c.resume().catch(() => {});
      if (!this.noise || this.noise.sampleRate !== c.sampleRate) { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), x = b.getChannelData(0); let l = 0; for (let i = 0; i < x.length; i++) { l = l * .9 + (random() * 2 - 1) * .1; x[i] = l * 3 + (random() * 2 - 1) * .15; } this.noise = b; }
      const t = c.currentTime, s = c.createBufferSource(), lp = c.createBiquadFilter(), bp = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(900, t + .15); lp.frequency.linearRampToValueAtTime(420, t + long + .3);
      bp.type = 'peaking'; bp.frequency.value = 180; bp.gain.value = 9; s.connect(lp); lp.connect(bp); bp.connect(g); g.connect(Snd.out);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv * 3, t + .1); g.gain.setValueAtTime(lv * 3, t + long); g.gain.linearRampToValueAtTime(0, t + long + .35);
      s.start(t, random() * 1.5); s.stop(t + long + .4);
    } catch (e) { /* no sound */ }
  },
};
// A thin straight piece from a to b.
function rod(a, b, r, c) { const A = new V3(...a), B = new V3(...b), m = A.clone().add(B).multiplyScalar(.5), g = new T.CylinderGeometry(r, r, A.distanceTo(B), 6); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V3(0, 1, 0), B.sub(A).normalize())); return put(g, c, m.x, m.y, m.z); }
function sqrt1(x) { return Math.sqrt(max(0, x)); }
AX.Balloon = Balloon;
})();
