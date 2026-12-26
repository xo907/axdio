/* Axdio — The planet: pool in The Pocket: the balls, the cue, and the line that shows where a shot goes. The table is the
   place's own. x lies along the cloth, as in balls.js; its y is z here.
     show(g)      the game as it is now; a shot nobody has seen yet is played as a film, from the cue to the last ball
     aim          { on, a: which way, p: how hard, sx, sy: where the tip meets the ball, x, y: the cue ball in hand } or on: false
     tick(dt)     true while something moves; film: the shot that's playing, or null */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { made } from '/web/app/planet/core/stuff.js';
import { join } from '/web/app/planet/play/ways.js';
import { turned, bead, Lot } from '/web/app/planet/play/tables/kit.js';
import { Table } from '/web/app/planet/play/tables/boards.js';
import { run, sight, BR } from '/web/app/planet/play/tables/balls.js';
const { sin, cos, PI, min, hypot, floor } = Math, UP = .781, COLOURS = ['#f7f0de', '#f0b020', '#2350b4', '#cf2f28', '#5f3596', '#ea6f28', '#1d7a4a', '#82202f', '#1c1b1e'], _q = new T.Quaternion(), _a = new T.Vector3(), _p = new T.Vector3(), _s = new T.Vector3(1, 1, 1), _m = new T.Matrix4(), ALONG = new T.Vector3(0, 1, 0), STRIKE = .42;
// The balls' look is worked out in the shader, so it stays sharp however near one is: cream, a band or all of it coloured, the number on two sides.
function skin() {
  const N = 128, cv = document.createElement('canvas'), c = cv.getContext('2d'); cv.width = cv.height = N * 4; c.fillStyle = '#fff'; c.fillRect(0, 0, N * 4, N * 4); c.fillStyle = '#000'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${N * .66}px Planet, Georgia, sans-serif`; for (let i = 1; i < 16; i++) { const x = (i % 4 + .5) * N, y = (floor(i / 4) + .5) * N; c.fillText(i, x, y + N * .04, N * .72); if (i === 6 || i === 9) c.fillRect(x - N * .15, y + N * .3, N * .3, N * .05); }
  const t = new T.CanvasTexture(cv); t.flipY = false; t.anisotropy = 4; const m = new T.MeshPhysicalMaterial({ roughness: .16, clearcoat: 1, clearcoatRoughness: .04 }), tones = COLOURS.map(x => new T.Color(x)); (m.defines ||= {}).AX_ALIVE = 1;
  hook(m, s => {
    s.uniforms.bN = { value: t }; s.uniforms.bC = { value: tones }; s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\nattribute float ball; flat varying float vBall; varying vec3 vOn;', '#include <begin_vertex>', '#include <begin_vertex>\nvBall = ball; vOn = normal;');
    s.fragmentShader = into(s.fragmentShader, '#include <common>', '#include <common>\nflat varying float vBall; varying vec3 vOn; uniform sampler2D bN; uniform vec3 bC[9];', '#include <map_fragment>', `
{ vec3 n = normalize(vOn); int b = int(vBall + .5); vec3 own = bC[b > 8 ? b - 8 : b], c = own; float e = fwidth(n.y) + .002; if (b > 8) c = mix(own, bC[0], smoothstep(.5 - e, .5 + e, abs(n.y)));
  if (b == 0) { vec3 a = abs(n); float d = max(a.x, max(a.y, a.z)), w = fwidth(d) + .0004; c = mix(c, vec3(.62, .05, .04), smoothstep(.9925 - w, .9925 + w, d)); }
  else { float r = length(n.xy), w = fwidth(r) + .003, k = 1. - smoothstep(.43 - w, .43 + w, r); if (k > 0.) { vec2 u = n.xy / .43 * .5; if (n.z < 0.) u.x = -u.x; u = vec2(u.x + .5, .5 - u.y); float ink = 1. - texture2D(bN, (vec2(mod(vBall, 4.), floor(vBall / 4.)) + clamp(u, .02, .98)) / 4.).r; c = mix(c, mix(bC[0], vec3(.02), ink), k); } } diffuseColor.rgb *= c; }`);
  }, 'poolball'); m.userData.t = t; return m;
}
// The cue: maple in front, dark wood with brass rings and a wound grip behind. Its tip is at 0, it goes on up along y.
const stick = () => join([made('suede', '#3d6ea8', turned([[0, 0], ...bead(.0048, 0, .006, .0006, 4), [.0054, .009]], 18), { by: 'sides' }), made('glaze', '#f6ecd6', turned([[.0056, .009], [.0058, .032]], 18), { by: 'sides' }), made('wood', '#e6c188', turned([[.0058, .032], [.0118, .78]], 22), { by: 'sides' }), made('brass', '#e2b257', turned([[.0118, .78], ...bead(.012, .78, .796, .0012, 5), [.0121, .796]], 22), { by: 'sides' }), made('wood', '#4a2018', turned([[.0121, .796], [.0132, 1.0]], 22), { by: 'sides' }), made('leather', '#2c4d4a', turned([[.0134, 1.0], ...bead(.0136, 1.0, 1.24, .0012, 8), [.0143, 1.24]], 22), { by: 'sides' }), made('wood', '#4a2018', turned([[.0143, 1.24], [.0152, 1.4]], 22), { by: 'sides' }), made('brass', '#e2b257', turned([[.0142, 1.0], ...bead(.0142, .992, 1.0, .001, 4)], 22), { by: 'sides' }), made('rubber', '#1d1a1c', turned([[.0155, 1.4], ...bead(.0132, 1.4, 1.432, .0026, 7), [0, 1.432]], 22), { by: 'sides' })]);
export class Pool extends Table {
  constructor(w, at, mat) {
    super(w, 'pool', at, mat); this.face = UP; this.half = [1.3, .74]; this.top.position.y = UP; const g = new T.SphereGeometry(BR, w.level > 2 ? 40 : 24, w.level > 2 ? 26 : 16), n = this.num = new T.InstancedBufferAttribute(new Float32Array(16), 1); g.setAttribute('ball', n); this.skin = skin(); this.balls = new Lot(g, this.skin, 16, this.top); this.list = Array.from({ length: 16 }, (_, i) => ({ n: i, on: false, x: 0, y: 0, z: 0, fall: 0, q: new T.Quaternion().setFromEuler(new T.Euler(i * 1.7, i * 2.3, i)) }));
    this.cue = this.still(stick()); this.cue.visible = false; const lit = (g, c, k) => made('paper', c, g, { by: 'sides', glow: k }); this.dots = this.lot(lit(new T.CircleGeometry(.0052, 14).rotateX(-PI / 2), '#fff3d2', 1), 90, false); this.ring = this.lot(lit(new T.RingGeometry(BR - .0035, BR, 44).rotateX(-PI / 2), '#fff3d2', 1), 1, false); this.no = this.lot(lit(new T.RingGeometry(BR + .006, BR + .012, 44).rotateX(-PI / 2), '#ff8a6a', 1), 1, false); this.seen = -1; this.film = null; this.aim = { on: false }; this.stirred = true;
  }
  pick(ray) { return ray.on(UP + BR); }                                                               // a point of the cloth: [x, y]
  put(b) { for (const o of this.list) { o.on = false; o.fall = 0; } for (const [n, x, y] of b) { const o = this.list[n]; o.on = true; o.x = x; o.y = y; o.z = 0; } this.stirred = true; }
  show(g) { this.g = g; const s = g.shot, k = s ? g.n * 1e4 + s.n : 0; if (s && this.seen >= 0 && k > this.seen && g.moves) this.play(s); else if (!this.film) this.put(g.b); this.seen = Math.max(k, g.moves ? 0 : this.seen, 0); }
  // Plays a shot; struck: I've drawn the cue back myself, so it only has to come forward.
  play(s, struck) { this.put(s.b); this.film = { r: run(s.b, s.dx, s.dy, s.p, s.sx, s.sy, true), s, t: struck ? -.1 : -STRIKE - .25, i: 0, h: 0 }; this.look = 0; }
  turn(o, vx, vy, spin, dt) { const v = hypot(vx, vy); if (v > 1e-4) o.q.premultiply(_q.setFromAxisAngle(_a.set(vy / v, 0, -vx / v), v / BR * dt)); if (spin) o.q.premultiply(_q.setFromAxisAngle(ALONG, spin / BR * dt * .4)); }
  // Where the cue lies: the tip at the ball, `back` metres behind it, raised a little so that it clears the cushion.
  hold(x, y, dx, dy, sx, sy, back, up = 0) { const c = this.cue, lean = .085 + up; c.visible = true; _a.set(-dx * cos(lean), sin(lean), -dy * cos(lean)); c.quaternion.setFromUnitVectors(ALONG, _a); c.position.set(x - dy * sx * BR * .55, BR * (1 + sy * .5) + up * .25, y + dx * sx * BR * .55).addScaledVector(_a, BR * .92 + .004 + back); }
  tick(dt) {
    const f = this.film, A = this.aim, calm = this.w.view.calm; let busy = this.stirred || !!f || A.on || this.cue.visible; this.stirred = false; if (!busy) return false; this.dots.clear(); this.ring.clear(); this.no.clear(); this.look = min(1, (this.look || 0) + dt * 4);
    if (f) {
      const s = f.s, c = s.b.find(q => q[0] === 0), was = f.t; f.t += dt; if (was < 0 && f.t >= 0) this.sound('cue', c[1], c[2], .3 + s.p * .7); const t = f.t, back = t < -.1 ? .03 + min(1, (t + STRIKE + .25) / .5) * (.05 + s.p * .22) : t < 0 ? (.08 + s.p * .22) * (-t / .1) ** 1.6 : -min(.05, t * 1.4); if (t < .55) this.hold(c[1], c[2], s.dx, s.dy, s.sx, s.sy, back + (t > .2 ? (t - .2) * .9 : 0), t > .12 ? (t - .12) * .6 : 0); else this.cue.visible = false;
      if (t > 0) {
        const F = f.r.frames, S = f.r.sounds; while (f.i < F.length - 2 && F[f.i + 1].t <= t) { f.i++; for (const q of F[f.i].b) this.turn(this.list[q[0]], q[3], q[4], q[5], F[f.i].t - F[f.i - 1].t); } const a = F[f.i], z = F[min(F.length - 1, f.i + 1)], k = z.t > a.t ? min(1, (t - a.t) / (z.t - a.t)) : 1; for (const q of a.b) { const o = this.list[q[0]], e = z.b.find(r => r[0] === q[0]); if (o.fall) continue; o.x = e ? q[1] + (e[1] - q[1]) * k : q[1] + q[3] * (t - a.t); o.y = e ? q[2] + (e[2] - q[2]) * k : q[2] + q[4] * (t - a.t); }
        while (f.h < S.length && S[f.h][0] <= t) { const [, what, v, x, y, n, h] = S[f.h++]; if (what === 'pot') { const o = this.list[n]; o.fall = .001; o.x = x; o.y = y; o.to = h; this.sound('pocket', x, y, .5 + min(.5, v * .2)); this.potted?.(n, x, y); } else if (v > .06) this.sound(what === 'ball' ? 'ball' : 'cushion', x, y, min(1, .1 + v * .22), { rate: .94 + (f.h * 7 % 13) * .01 }); }
        if (t > f.r.time + .35 && t > .6 && !this.list.some(o => o.fall)) { this.film = null; this.put(this.g.b); this.cue.visible = false; this.ended?.(); } }
    } else if (A.on) {
      const c = this.list[0]; if (A.x != null) { c.on = true; c.x = A.x; c.y = A.y; } const dx = cos(A.a), dy = sin(A.a); this.hold(c.x, c.y, dx, dy, A.sx, A.sy, .012 + A.p * .24 + (A.live || calm ? 0 : sin(this.w.time * 2.2) * .004)); if (A.bad) this.no.put(c.x, .0012, c.y);
      if (!A.far) { const b = []; for (const o of this.list) if (o.on) b.push([o.n, o.x, o.y]); const o = sight(b, c.x, c.y, dx, dy, this.o ||= {}), line = (x, y, dx, dy, from, to) => { for (let l = from; l < to; l += .034) this.dots.put(x + dx * l, .0012, y + dy * l); }; line(c.x, c.y, dx, dy, BR + .02 + (calm ? 0 : this.w.time * .05 % .034), o.l - BR); this.ring.put(o.x, .0013, o.y); if (o.hit) { line(o.hit[1], o.hit[2], o.nx, o.ny, BR + .014, BR + .06 + o.full * .34); const s = dx * -o.ny + dy * o.nx; if (Math.abs(s) > .05) line(o.x, o.y, -o.ny * Math.sign(s), o.nx * Math.sign(s), BR + .014, BR + .02 + Math.abs(s) * .16); } } }
    else this.cue.visible = false;
    this.dots.done(); this.ring.done(); this.no.done(); this.balls.clear(); const m = this.balls.m; for (const o of this.list) { if (!o.on) continue; if (o.fall) { o.fall += dt * 3.4; const k = min(1, o.fall); o.x += (o.to[0] - o.x) * min(1, dt * 14); o.y += (o.to[1] - o.y) * min(1, dt * 14); o.z = -.13 * k * k; if (k >= 1) { o.fall = 0; o.on = false; continue; } } this.num.array[m.count] = o.n; m.setMatrixAt(m.count++, _m.compose(_p.set(o.x, BR + o.z, o.y), o.q, _s)); } this.num.needsUpdate = true; this.balls.done(); return true;
  }
  dispose() { this.balls.dispose(); this.skin.userData.t.dispose(); this.skin.dispose(); super.dispose(); }
}
export { UP, COLOURS };
