/* Axdio — The owl in the big tree (loaded by party.js after birds.js, before planet.js).
   At night an owl sits on a stub of a branch on the old tree with the swings: a snowy owl in winter, a little brown one
   the rest of the year. It watches whoever is nearest, turning its head after you as you walk round the tree, and when
   you've gone too far round it whips its head back the other way. It blinks slowly, bobs to the music and hoots now and
   then. Hoot to it (E) and it hoots back a little tune: hoot the same back, in the same rhythm. Get three right and it
   flies a round over your head and leaves you a feather. Run at it and it puffs itself up. Each browser has its own owl. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Owl) return;
const { UI, REDUCED, haptic } = AX, { S, put, as, share } = G;
const { near, toward, tangent, dist, height, face, Beat, P, R } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, random, atan2, hypot } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const V = new V3(), V2 = new V3(), X = new V3(), Y = new V3(), Z = new V3(), SIZE = 1.05, TAU = PI * 2;
// Where it sits, in the tree's own frame (x to its right, y up, z towards the fire): on a short branch of its own.
const SEAT = [.04, 2.17, .84];
const KINDS = {
  snowy: { name: 'snowy owl', back: '#e9ecf0', belly: '#f7f8fa', disc: '#fbfcfd', wing: '#dde2ea', bar: '#5b5f6a', eye: '#ffd23a', beak: '#3a3a40', tufts: false },
  brown: { name: 'owl', back: '#8a6040', belly: '#c9a47a', disc: '#e2c79e', wing: '#77502f', bar: '#4a3020', eye: '#ffad2e', beak: '#d8c29a', tufts: true },
};
const NOTE = { owl: 410, you: 315 };

const Owl = {
  /* ---- In the world (world.js calls this while it builds, after the birds) ---- */
  build(w) {
    w.owl = null; const tg = w.treeG; if (!tg || w.hour.stars < 1) return;
    const k = KINDS[w.winter ? 'snowy' : 'brown'], o = { clean: true, shadow: w.level > 1 };
    // Its branch, sticking out of the trunk.
    w.solid(tg, [as(S.BARK, put(new T.CylinderGeometry(.045, .1, .95, 12), '#7a5038', SEAT[0], SEAT[1] - .1, SEAT[2] - .3, 1, 1, 1, PI / 2 - .14, 0, 0), put(new T.CylinderGeometry(.012, .025, .28, 6), '#6c4630', SEAT[0] + .12, SEAT[1] - .02, SEAT[2] + .05, 1, 1, 1, .4, 0, -.9))], { shadow: o.shadow });
    tg.updateMatrixWorld(true);
    const seat = new V3(...SEAT).applyMatrix4(tg.matrixWorld), up = P.tree.clone(), fwd = new V3(0, 0, 1).transformDirection(tg.matrixWorld); tangent(fwd, up);
    const g = new T.Group(), body = new T.Group(); g.add(body); g.scale.setScalar(SIZE); w.scene.add(g);
    w.solid(body, [as(S.FUR, put(new T.SphereGeometry(.16, 22, 16), k.back, 0, .2, -.01, 1, 1.3, .95), put(new T.SphereGeometry(.14, 20, 14), k.belly, 0, .19, .045, .96, 1.18, .82),
        put(new T.BoxGeometry(.12, .018, .13), k.back, 0, .06, -.15, 1, 1, 1, .7, 0, 0),
        // Bars and flecks on the breast.
        [[-.05, .25], [.04, .21], [-.02, .15], [.06, .12], [-.07, .1], [.01, .27], [.07, .26]].map(([x, y], i) => put(new T.SphereGeometry(.018, 8, 6), k.bar, x, y, .155 - abs(x) * .35 - abs(y - .2) * .4, 1.4, .45, .5))),
      as(S.MATTE, [-1, 1].map(x => put(new T.SphereGeometry(.03, 10, 8), '#b8a27a', x * .05, .01, .075, 1.2, .5, 1.5)))], o);
    // The head on its own, to turn; the eyes on their own again, to blink.
    const head = new T.Group(); head.position.set(0, .37, .01); body.add(head);
    w.solid(head, [as(S.FUR, put(new T.SphereGeometry(.135, 22, 16), k.back, 0, .06, 0, 1.12, .92, .9), [-1, 1].map(x => put(new T.SphereGeometry(.078, 18, 12), k.disc, x * .062, .052, .098, 1, 1.05, .42)),
        k.tufts ? [-1, 1].map(x => put(new T.ConeGeometry(.03, .09, 8), k.back, x * .085, .17, .02, 1, 1, .6, 0, 0, -x * .45)) : [], put(new T.SphereGeometry(.03, 10, 8), k.bar, 0, .12, .1, 1.6, .5, .5)),
      as(S.GLOSS, put(new T.ConeGeometry(.018, .055, 10), k.beak, 0, .018, .14, 1, 1, 1, PI * .64, 0, 0))], o);
    const eyes = new T.Group(); eyes.position.set(0, .066, .122); head.add(eyes);
    w.solid(eyes, [as(S.GLOW, [-1, 1].map(x => put(new T.SphereGeometry(.043, 18, 12), new T.Color(k.eye).multiplyScalar(.8), x * .062, 0, 0, 1, 1, .6))), as(S.GLOSS, [-1, 1].map(x => put(new T.SphereGeometry(.024, 12, 10), '#0b0a0e', x * .062, 0, .02, 1, 1, .5)))], { ...o, lit: false });
    const glint = w.halo(k.eye, .55, .32); glint.position.set(0, 0, .03); eyes.add(glint);
    const wings = [-1, 1].map(s => { const p = new T.Group(); p.position.set(s * .14, .31, -.01); body.add(p); w.solid(p, [as(S.FUR, put(new T.SphereGeometry(.16, 16, 12), k.wing, s * .01, -.13, -.01, .24, 1, .72), [0, 1, 2].map(i => put(new T.SphereGeometry(.02, 8, 6), k.bar, s * .03, -.07 - i * .06, .05 - i * .02, .5, .5, 1.6)))], o); return p; });
    w.owl = { k, g, body, head, eyes, glint, wings, seat, up, fwd, p: seat.clone(), f: fwd.clone(), u: up.clone(), yaw: 0, pitch: 0, roll: 0, turn: 0, blink: 3, lid: .6, puff: 0, bob: 0, say: 0, fly: null, feather: null };
    this.place(w.owl);
  },

  /* ---- On the planet ---- */
  open(pl) { this.pl = pl; this.game = null; this.round = 0; this.next = 6 + random() * 10; this.greet = false; this.who = null; },
  shut() { this.pl = null; this.game = null; },
  O() { const w = this.pl && this.pl.w; return w && w.owl; },
  tick(dt) {
    const pl = this.pl, w = pl && pl.w, O = w && w.owl, m = pl && pl.me; if (!O || !m || AX.Arena && AX.Arena.on) return;
    const far = dist(P.tree, m.d), still = REDUCED.matches;
    // Whom it watches: you if you're about, else whoever is nearest.
    let who = null, best = 16; for (const p of pl.people.values()) { if (p.z0) continue; const k = dist(p.d, P.tree) - (p.mine ? 3 : 0); if (k < best) { best = k; who = p; } }
    this.who = who;
    if (!O.fly) {
      // Someone running right under it: it puffs itself up and glares.
      if (who && dist(who.d, P.tree) < 3.2 && who.speed > 6 && O.puff <= 0) { O.puff = 2.2; this.ruffle(.5); }
      // Coming near for the first time tonight, when it knows you already: a hello.
      if (!this.greet && far < 8 && +store.get('axdio_planet_owl') > 0) { this.greet = true; this.next = 0; this.calls = [0, .32]; }
      // Now and then, by itself.
      if (!this.game && (this.next -= dt) <= 0) { this.next = 22 + random() * 30; if (far < 30) this.sing(this.calls || [0, 1.1, 1.38, 1.62], far); this.calls = null; }
    }
    this.play(w, O, dt, m);
    if (O.go && (O.go -= dt) <= 0) { O.go = 0; this.takeOff(w, O, m); }
    this.flight(w, O, dt, m);
    this.feather(w, O, dt, m);
    if (far > 28 && !O.fly) { O.g.visible = false; return; } O.g.visible = true;
    // The head: towards whoever it watches, turning further than you'd think, then whipping round the other way.
    const g = this.game, listen = g && (g.st === 'listen' || g.st === 'yours');
    let ty = O.turn, tp = 0;
    if (O.fly) { ty = 0; tp = -.2; }
    else if (who) { this.headAt(who, V); V.sub(O.p); X.crossVectors(O.u, O.f); const x = V.dot(X), y = V.dot(O.u), z = V.dot(O.f); const a = atan2(x, z); let t = a + Math.round((O.yaw - a) / TAU) * TAU; if (abs(t) > 3.5) t -= Math.sign(t) * TAU; ty = t; tp = atan2(y, hypot(x, z)); }
    else if ((O.look = (O.look || 0) - dt) < 0) { O.look = 2 + random() * 4; O.turn = (random() - .5) * 3; }
    const whip = abs(ty - O.yaw) > 2.2, rate = still ? 3 : whip ? 16 : 5;
    O.yaw += (ty - O.yaw) * min(1, dt * rate); O.pitch += (max(-.9, min(.5, tp)) - O.pitch) * min(1, dt * 4);
    O.roll += ((listen ? .38 * sin(O.side || 1) : 0) - O.roll) * min(1, dt * 5);
    // After a long while looking far round, it shuffles round on its branch to face you.
    if (!O.fly) { if (abs(O.yaw) > 1.5) O.twist = (O.twist || 0) + dt; else O.twist = 0; if (O.twist > 2.5 && who && who.speed < .3) { O.twist = 0; const a = O.yaw * .8; O.f.applyAxisAngle(O.u, a); O.yaw -= a; O.hop = .25; } }
    // Eyes: half shut when nobody is near, wide when someone is, a slow blink now and then.
    O.blink -= dt; const wide = who && dist(who.d, P.tree) < 9 || g ? 1 : .55, bl = O.blink < 0 ? max(.08, abs(O.blink + .14) / .14) : 1; if (O.blink < -.28) O.blink = 2.5 + random() * 5;
    O.lid += (wide - O.lid) * min(1, dt * 3); O.eyes.scale.y = O.lid * bl; O.glint.material.opacity = .32 * O.lid * bl * (O.puff > 0 ? 1.6 : 1);
    // Hooting: the head dips and the throat swells; puffed up: bigger all over.
    O.say = max(0, O.say - dt); O.puff = max(0, O.puff - dt); O.hop = max(0, (O.hop || 0) - dt);
    const hoot = O.say > 0 ? sin((1 - O.say / .34) * PI) : 0, beat = Beat.hit * Beat.level * (still ? .3 : 1), pf = O.puff > 0 ? min(1, O.puff * 2, (2.2 - O.puff) * 6) : 0;
    O.head.rotation.set(-O.pitch + hoot * .35 + beat * .12, O.yaw, O.roll, 'YXZ'); O.head.scale.setScalar(1 + pf * .08);
    O.body.scale.set(1 + pf * .2 + hoot * .04, 1 + pf * .1, 1 + pf * .2 + hoot * .06); O.body.position.y = O.hop > 0 ? sin(O.hop / .25 * PI) * .08 : 0;
    if (!O.fly) for (const [i, wg] of O.wings.entries()) wg.rotation.z = (i ? 1 : -1) * pf * .5;
    this.place(O);
  },
  place(O) { O.g.position.copy(O.p); face(O.g.quaternion, O.u, tangent(V2.copy(O.f), O.u)); },
  headAt(p, out) { const a = p.av; if (a && a.head) return a.head.getWorldPosition(out); return out.copy(p.d).multiplyScalar(R + height(p.d) + 1.4); },

  /* ---- Hooting to each other ---- */
  ask(m) {
    const O = this.O(); if (!O || m.seat >= 0 || m.ice) return null; const f = O.feather;
    if (f && dist(f.d, m.d) < 1.7 && f.y < 1.3) return { owl: 'feather', k: 1, label: f.down ? 'Pick up the feather' : 'Catch the feather' };
    const g = this.game, k = dist(P.tree, m.d); if (O.fly || k > 7.5) return null;
    if (g) return { owl: 'hoot', k: 0, label: g.st === 'yours' ? 'Hoot back' : 'Listen…', now: true };
    return { owl: 'hoot', k: 1.8, label: 'Hoot to the owl' };
  },
  use(a) { if (a && a.owl === 'feather') this.take(); else this.hoot(); },
  hoot() {
    const pl = this.pl, O = this.O(), m = pl && pl.me; if (!O || !m || O.fly) return; const g = this.game, t = share.time.value;
    if (g && g.st !== 'yours') return;
    this.voice(NOTE.you, .3, .5, false); this.puffs(this.headAt(m, V).addScaledVector(m.d, .25), '#dfe6ff'); haptic(6);
    if (!g) { this.game = { st: 'listen', t: .9 + random() * .3, n: 0 }; O.side = random() < .5 ? 1 : -1; this.round = this.round || 1; return; }
    g.mine.push(t); g.t = 1.7; if (g.mine.length >= g.tune.length) g.t = .45;
  },
  // The game: it listens, hoots a tune, you hoot it back, it says whether that was it.
  play(w, O, dt, m) {
    const g = this.game, pl = this.pl; if (!g) return;
    if (dist(P.tree, m.d) > 9) { this.game = null; return; }
    g.t -= dt;
    if (g.st === 'listen' && g.t <= 0) {
      const n = this.round + 1 + (+store.get('axdio_planet_owl') >= 3 ? 1 : 0), tune = [0]; let at = 0;
      for (let i = 1; i < n; i++) { at += random() < .5 ? .34 : .72; tune.push(at); }
      if (n > 2 && new Set(tune.slice(1).map((x, i) => Math.round((x - tune[i]) * 100))).size < 2) tune[n - 1] = tune[n - 2] + (tune[n - 1] - tune[n - 2] > .5 ? .34 : .72);
      Object.assign(g, { st: 'say', tune, t: tune[n - 1] + .55, mine: [] }); this.sing(tune, 0); pl.live(`The owl hoots ${n} times`);
    } else if (g.st === 'say' && g.t <= 0) { g.st = 'yours'; g.t = 4.5; O.side = -(O.side || 1); }
    else if (g.st === 'yours' && g.t <= 0) {
      if (!g.mine.length) { this.game = null; return; }
      const a = g.tune, b = g.mine.map(x => x - g.mine[0]); let good = a.length === b.length;
      for (let i = 1; good && i < a.length; i++) { const want = a[i] - a[i - 1], got = b[i] - b[i - 1]; if (abs(got - want) > max(.17, want * .38)) good = false; }
      if (good) this.right(w, O, m); else this.wrong(O, a.length === b.length ? 'rhythm' : b.length < a.length ? 'few' : 'many');
    }
  },
  right(w, O, m) {
    const pl = this.pl; this.game = null; haptic(10); O.hop = .25;
    setTimeout(() => { if (this.pl !== pl) return; this.voice(NOTE.owl * 1.12, .2, .55, false, 1.2); O.say = .34; }, 250);
    if (this.round < 3) { this.round++; this.next = 30; pl.live('That was it. Hoot again for a longer one'); if (!store.get('axdio_planet_owlhelp')) { store.set('axdio_planet_owlhelp', '1'); UI.toast('The owl liked that. Hoot again'); } return; }
    this.round = 0; this.next = 40; pl.live('The owl takes off'); O.go = .7;
  },
  wrong(O, why) {
    const pl = this.pl; this.game = null; O.side = -(O.side || 1); O.roll = .5 * O.side;
    setTimeout(() => { if (this.pl !== pl) return; this.voice(NOTE.owl * .92, .3, .45, false, 1.28); O.say = .34; }, 300);
    pl.live(why === 'few' ? 'Not quite: it hooted more times' : why === 'many' ? 'Not quite: it hooted fewer times' : 'Not quite: listen to the rhythm');
  },
  // A call: hoots at the times given (in seconds); the last one long and wavering, like an owl's.
  sing(times, far) {
    const pl = this.pl, O = this.O(); if (!O) return; const vol = .55 * max(0, 1 - far / 30) + .02;
    times.forEach((t, i) => setTimeout(() => { if (this.pl !== pl || !this.O()) return; const last = i === times.length - 1 && times.length > 2 && times[i] - times[i - 1] > .5; this.voice(NOTE.owl * (last ? .97 : 1), last ? .62 : .28, vol, last); O.say = .34; this.puffs(V.copy(O.head.getWorldPosition(V)).addScaledVector(O.f, .2), O.k.eye); }, t * 1000));
  },
  puffs(at, c) { const w = this.pl && this.pl.w; if (w && w.burst && !REDUCED.matches) w.burst(at.clone(), 4, c, .5, .9, -.5); },

  /* ---- A round over your head, and a feather ---- */
  takeOff(w, O, m) {
    if (O.fly || !this.pl) return; const pts = [O.p.clone(), O.p.clone().addScaledVector(O.u, .5).addScaledVector(O.f, .6)], c = m.d.clone(), f0 = toward(c, P.tree), rm = REDUCED.matches;
    const at = (d, y) => d.clone().multiplyScalar(R + height(d) + y);
    if (!rm) for (let i = 0; i <= 8; i++) pts.push(at(near(c, f0.clone().applyAxisAngle(c, -i / 8 * TAU * .9), 0, 2.6), 2.4 + sin(i * .9) * .25));
    else pts.push(at(near(c, f0, 0, 1.2), 2.2));
    pts.push(O.p.clone().addScaledVector(O.u, .9).addScaledVector(O.f, 1.1), O.p.clone());
    const curve = new T.CatmullRomCurve3(pts, false, 'centripetal'), L = curve.getLength();
    O.fly = { curve, u: 0, long: L / (rm ? 1.6 : 3.4), drop: rm ? .45 : .5, home: O.f.clone() }; this.ruffle(.35); haptic(8);
  },
  flight(w, O, dt, m) {
    const F = O.fly; if (!F) return; F.u = min(1, F.u + dt / F.long); const t = share.time.value;
    F.curve.getPointAt(F.u, O.p); O.u.copy(O.p).normalize(); F.curve.getTangentAt(F.u, V); if (F.u < .98) { O.f.copy(V); tangent(O.f, O.u); } else O.f.lerp(F.home, .2);
    const land = F.u > .93, flap = F.u < .12 || land ? 1 : .35 + .35 * sin(t * 1.3);
    for (const [i, wg] of O.wings.entries()) wg.rotation.z = (i ? 1 : -1) * (land && F.u > .99 ? 0 : 1.35 + sin(t * 9) * .55 * flap);
    O.body.rotation.x = .9 * (1 - (land ? (F.u - .93) / .07 : 0));
    if (F.drop && F.u > F.drop) { F.drop = 0; this.dropFeather(w, O, m); }
    if (F.u >= 1) { O.fly = null; O.f.copy(F.home); O.p.copy(O.seat); O.u.copy(O.up); O.body.rotation.x = 0; for (const wg of O.wings) wg.rotation.z = 0; O.hop = .25; }
  },
  dropFeather(w, O, m) {
    if (O.feather) this.gone(w, O);
    const k = O.k, g = new T.Group(); w.solid(g, [as(S.GLOW, put(new T.SphereGeometry(.09, 14, 8), new T.Color(k.back).multiplyScalar(.3), 0, 0, 0, .3, .05, 1)), as(S.FUR, put(new T.SphereGeometry(.085, 14, 8), k.back, 0, .006, 0, .28, .05, .96), [-1, 1].map(s => put(new T.SphereGeometry(.02, 6, 4), k.bar, 0, .012, s * .04, .26, .05, .5))),
      as(S.MATTE, put(new T.CylinderGeometry(.004, .004, .22, 5), '#f3ead8', 0, .012, -.02, 1, 1, 1, PI / 2, 0, 0))], { shadow: false }); g.scale.setScalar(1.6); w.scene.add(g);
    const halo = w.halo(k.eye, .9, .45); g.add(halo);
    let d = null; for (let i = 0; i < 12 && !d; i++) { const q = near(m.d, m.f, (random() - .5) * 1.6, .7 + random() * .6); if (!w.solids.some(([c, r]) => dist(c, q) < r + .2)) d = q; }
    d = d || m.d.clone(); const top = O.p.length() - R - height(d);
    O.feather = { g, halo, d, y: max(1.6, top), t: 0, down: false, sp: random() * 6 };
  },
  feather(w, O, dt) {
    const f = O.feather; if (!f) return; f.t += dt; const t = f.t, still = REDUCED.matches;
    if (!f.down) { f.y = max(.03, f.y - dt * (still ? .5 : .42)); if (f.y <= .03) { f.down = true; f.y = .03; } }
    const sway = f.down || still ? 0 : sin(t * 2.6 + f.sp), up = f.d, fw = toward(f.d, P.tree), side = V2.crossVectors(up, fw);
    f.g.position.copy(up).multiplyScalar(R + height(up) + f.y).addScaledVector(side, sway * .35);
    face(f.g.quaternion, up, fw); f.g.rotateZ(sway * .5); f.g.rotateY(f.down ? f.sp : t * .8);
    f.halo.material.opacity = .27 + .1 * sin(t * 2.2);
    if (t > 240) this.gone(w, O);
  },
  gone(w, O) { const f = O.feather; if (!f) return; w.scene.remove(f.g); f.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map !== w.glow) o.material.dispose(); }); O.feather = null; },
  take() {
    const pl = this.pl, w = pl && pl.w, O = w && w.owl; if (!O || !O.feather) return; const f = O.feather;
    w.burst(f.g.position.clone(), 18, [O.k.eye, '#ffffff', O.k.back], 1.4, .8, 1); this.gone(w, O); haptic(14);
    const n = (+store.get('axdio_planet_owl') || 0) + 1; store.set('axdio_planet_owl', String(n));
    UI.toast(n === 1 ? 'The owl gave you a feather' : `Owl feathers: ${n}`); pl.live(`You picked up an owl feather. You have ${n}`);
    pl.Sound.chord([784, 1046.5, 1318.5], .09, .45);
  },

  /* ---- Sounds, made on the spot ---- */
  // A hoot: a soft swell and fall, a little breath, and for the long one a quaver.
  voice(freq, long, vol, quaver, rise = 0) {
    const Snd = this.pl && this.pl.Sound, c = Snd && Snd.ctx; if (!c || !Snd.out) return; const lv = Snd.level('planet') * vol; if (lv < .02) return;
    try {
      if (c.state === 'suspended') c.resume().catch(() => {});
      const t = c.currentTime, o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), g2 = c.createGain(), lp = c.createBiquadFilter();
      o.type = 'sine'; o2.type = 'triangle'; lp.type = 'lowpass'; lp.frequency.value = 1400;
      const f0 = freq * (rise ? 1 : 1.04), f1 = rise ? freq * rise : freq * .9;
      for (const x of [o, o2]) { x.frequency.setValueAtTime(f0 * .96, t); x.frequency.linearRampToValueAtTime(f0, t + .06); x.frequency.exponentialRampToValueAtTime(f1, t + long); }
      g2.gain.value = .18; o.connect(g); o2.connect(g2); g2.connect(g); g.connect(lp); lp.connect(Snd.out);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lv * 2.2, t + .07); g.gain.setValueAtTime(lv * 2.2, t + long * .55); g.gain.linearRampToValueAtTime(0, t + long + .05);
      if (quaver) { const q = c.createOscillator(), qg = c.createGain(); q.frequency.value = 17; qg.gain.value = lv * .9; q.connect(qg); qg.connect(g.gain); q.start(t); q.stop(t + long + .1); }
      o.start(t); o2.start(t); o.stop(t + long + .1); o2.stop(t + long + .1);
    } catch (e) { /* no sound */ }
  },
  ruffle(vol) { if (AX.Birds && AX.Birds.pl) AX.Birds.flutter(vol); },
  // For tests: the tune it hooted, and the times to answer it with.
  tune() { return this.game && this.game.tune; },
};
AX.Owl = Owl;
})();
