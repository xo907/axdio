/* Axdio — The planet: the ways of getting about that awake instruments open, for everybody on the planet alike to see and to
   use once theirs is awake:
     horn       warm up-winds: columns of rising notes that carry gliders
     drum       drum skins set into the land that throw one high
     harpa      strings from the summits down into the lands, to slide along on one's record
     elder      root ways: little doors in hollow stumps, all of them lead to each other
     chimes     the old road glows and carries the record faster
     crescent   a second jump in the air (play/walk.js)
     light      breath under water for as long as one likes
   They stand where they stand from the start, asleep and quiet: so one meets them early and wonders. Balloons: play/balloons.js. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, near, place, dist, toward, tangent, clamp, lerp, damp, step3, hashText, rng } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
import { made, stuff } from '/web/app/planet/core/stuff.js';
import { REGIONS } from '/web/app/planet/play/regions.js';
import { SURF } from '/web/app/planet/core/groundlook.js';
const { sin, cos, PI, min, max, abs, sqrt } = Math, _a = new V3(), _b = new V3(), _c = new V3(), _m = new T.Matrix4(), _m4 = new Float32Array(4), _w8 = new Float32Array(8);
const UP = { r: 6.5, high: 48, wind: 9.5 }, SKIN = { r: 1.55, h: .52 };
// The strings: from a high place down to a low one [place, x, z, metres over the ground there], sag as part of the length.
const LINES = [['harpa', 0, 5, 4, 'town', -34, 30, 3.2], ['harpa', 3, 4, 4, 'tarn', 9, 9, 2.4], ['harpb', 0, 5, 4, 'farm', 12, 10, 2.6], ['harpb', 3, 3, 4, 'chimes', 14, 9, 2.6], ['harpa', -4, 2, 4, 'springhead', 6, 7, 2.4], ['observatory', 5, 6, 3, 'crescent', 14, 14, 2.4], ['carillon', 9, 8, 3, 'windmill', 8, 7, 2.4], ['windmill', -7, 8, 3, 'balloon', 12, 12, 2.4], ['drum', 14, 14, 3, 'oasis', 14, 12, 2.4], ['volcano', 6, 7, 3, 'beach', 10, 10, 2.4], ['horn', 9, 9, 3, 'stage', 22, 14, 2.6]];
// The root doors, one or two in every land: [place, x, z].
const DOORS = [['town', -47, -22], ['picnic', 9, -8], ['elder', 15, 17], ['ring', -9, 7], ['tarn', -10, 8], ['hut', 9, 8], ['igloos', 14, 12], ['lanterns', 13, 9], ['needles', 9, 8], ['vines', 11, 9], ['farm', -13, 11], ['oasis', -15, 11], ['canyon', 8, 7], ['harbour', -17, 13], ['beach', -15, 6]];
export const put = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz))).translate(x, y, z), rod = (r, h, r2 = r, n = 18) => new T.CylinderGeometry(r2, r, h, n), ring = (r, t, n = 48, k = 10) => new T.TorusGeometry(r, t, k, n);
export const join = list => T.mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'tint', 'mat'].includes(k)) q.deleteAttribute(k); return q; }));
/* A drum in the ground: staves, hoops, ropes in a zigzag, a skin that has been danced on for a long time. */
function drum() {
  const a = [], n = 22, r = SKIN.r, h = SKIN.h, side = new T.LatheGeometry([[r * .94, -.5], [r * 1.05, -.12], [r * 1.07, .12], [r * 1.02, h - .06]].map(p => new T.Vector2(...p)), n * 3); a.push(made('worn', '#8f3f2e', side, { wear: .35 }));
  a.push(made('wood', '#6b4326', put(ring(r * 1.06, .05), 0, .1, 0, PI / 2))); a.push(made('brass', '#d3a04a', put(ring(r * 1.03, .045), 0, h - .05, 0, PI / 2), { wear: .2 })); a.push(made('rope', '#e9d9b4', put(ring(r * .995, .05), 0, h + .01, 0, PI / 2)));
  a.push(made('leather', '#ecd9b0', put(new T.CircleGeometry(r, 72), 0, h, 0, -PI / 2), { by: 'sides' })); a.push(made('leather', '#c98f5a', put(new T.RingGeometry(r * .3, r * .34, 72), 0, h + .004, 0, -PI / 2), { by: 'sides' })); a.push(made('leather', '#b8503a', put(new T.CircleGeometry(r * .24, 48), 0, h + .004, 0, -PI / 2), { by: 'sides' }));
  for (let i = 0; i < n; i++) { const t = i / n * 2 * PI, u = (i + .5) / n * 2 * PI, v = (i + 1) / n * 2 * PI, q = (s, y, k) => new T.Vector3(cos(s) * r * k, y, sin(s) * r * k); for (const [p, e] of [[q(t, h - .07, 1.07), q(u, .06, 1.12)], [q(u, .06, 1.12), q(v, h - .07, 1.07)]]) a.push(made('rope', '#e9d9b4', new T.TubeGeometry(new T.LineCurve3(p, e), 1, .017, 6))); a.push(made('brass', '#d3a04a', put(new T.SphereGeometry(.034, 10, 8), cos(t) * r * 1.075, h - .06, sin(t) * r * 1.075))); }
  return join(a);
}
/* A hollow stump with a round door in it, a lamp over it, a mat before it. */
function door() {
  const a = [], g = new T.CylinderGeometry(.82, 1.12, 2.5, 40, 18, false).translate(0, 1.15, 0), p = g.attributes.position, r = rng(5), bark = [...Array(9)].map(() => [r() * 6.28, .5 + r()]); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = Math.atan2(z, x), l = Math.hypot(x, z); if (l < .01) continue; let k = 1 + .045 * sin(t * 7 + y) + .03 * sin(t * 13 - y * 2.1); if (y < .7) for (const [q, w] of bark) k += w * .42 * max(0, cos(t - q)) ** 14 * ((.7 - y) / .95) ** 1.6; if (y > 2) k *= 1 - (y - 2) * .1; p.setXYZ(i, x * k, y + (y > 2.2 ? .12 * sin(t * 3 + 1) : 0), z * k); } g.computeVertexNormals(); a.push(made('logs', '#6d5238', g, { by: 'sides' }));
  for (let i = 0; i < 16; i++) { const t = r() * 6.28, y = r() * 1.6 - .1, l = 1.02 - y * .1; a.push(made('fur', ['#5c7a34', '#6f8f3e', '#4b6a30'][i % 3], put(new T.SphereGeometry(.12 + r() * .16, 12, 9).scale(1, .5, 1), cos(t) * l, y, sin(t) * l))); } for (let i = 0; i < 5; i++) { const t = 2.4 + i * .55, y = .5 + i * .3; a.push(made('horn', '#e2a35a', put(new T.SphereGeometry(.17 - i * .015, 18, 8, 0, 6.3, 0, PI / 2).scale(1, .42, 1), cos(t) * .98, y, sin(t) * .98))); a.push(made('felt', '#f6e6c8', put(new T.CircleGeometry(.165 - i * .015, 18), cos(t) * .98, y, sin(t) * .98, PI / 2))); }
  a.push(made('painted', '#2f6f63', put(rod(.56, .07, .56, 48), 0, .72, 1.0, PI / 2), { by: 'sides', wear: .3 })); a.push(made('wood', '#8a5a34', put(ring(.59, .075, 56, 12), 0, .72, 1.0))); for (const x of [-.27, 0, .27]) a.push(made('wood', '#27584f', put(new T.BoxGeometry(.018, 1.04 - abs(x) * .9, .012), x, .72, 1.04))); for (const y of [.4, 1.04]) a.push(made('steel', '#4a4440', put(new T.BoxGeometry(.62, .055, .02), -.12, y, 1.045), { wear: .4 })); a.push(made('brass', '#e0ac4c', put(new T.SphereGeometry(.05, 18, 12), .36, .72, 1.08))); a.push(made('glass', '#ffcf7a', put(new T.CircleGeometry(.11, 28), 0, 1.02, 1.045), { glow: .5 })); a.push(made('brass', '#e0ac4c', put(ring(.115, .018, 32, 8), 0, 1.02, 1.045)));
  a.push(made('brass', '#c9963e', put(new T.TorusGeometry(.14, .014, 8, 20, PI), 0, 1.5, 1.05, 0, PI / 2))); a.push(made('glass', '#ffd98a', put(new T.SphereGeometry(.085, 20, 14), 0, 1.4, 1.19), { glow: .7 })); a.push(made('straw', '#b98f52', put(rod(.5, .03, .48, 36), 0, .015, 1.62, 0), { by: 'sides' })); return join(a);
}
// Many of one thing, all over the planet: only those near enough to be seen are drawn; keep(c) says which, now and then.
export const many = (g, list, mat, name, far = 230) => { const m = new T.InstancedMesh(g, mat, list.length); m.count = 0; m.visible = m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.name = name; m.keep = c => { let n = 0; for (const s of list) if (dist(s.d, c) < far) { place(_m, s.d, s.f, s.h); m.setMatrixAt(n++, _m); } m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }; return m; };
export class Ways {
  constructor(w) { this.key = 'ways'; this.w = w; this.winds = []; this.skins = []; this.lines = []; this.doors = []; this.near = []; this.wait = 0; this.on = null; this.shine = 0; }
  clear(P) { return [...DOORS.map(([k, x, z]) => [k, x, z, 1.9]), ...LINES.flatMap(([a, x, z, , b, X, Z]) => [[a, x, z, .7], [b, X, Z, .7]])].filter(q => P[q[0]]).map(([k, x, z, r]) => ({ d: P[k].d, f: P[k].f, clear: [[x, z, r]] })); }
  open(w) {
    const e = w.e, P = w.map.places, g = e.terrain, spot = (k, x, z, up = 0) => { const p = P[k], d = near(new V3(...p.d), new V3(...p.f), x, z); return { d, f: toward(d, new V3(...p.d)).negate(), h: g.height(d) + up }; }, ok = d => { const m = g.mask(d, _m4); return m[0] < .1 && m[1] < .1 && m[3] > .2 && g.height(d) > 1.2 && g.normal(d, _a).dot(d) > .965; };
    // Up-winds and skins stand by the views, in turn, never close to each other.
    const views = Object.entries(P).filter(([, p]) => p.kind === 'view').map(([k, p]) => ({ k, d: new V3(...p.d), f: new V3(...p.f) })), far = (l, d, m) => l.every(x => dist(x.d, d) > m); for (const v of views) { const r = rng(hashText(v.k)); for (let i = 0; i < 12; i++) { const t = r() * 6.28, s = 9 + r() * 16, d = near(v.d, v.f, cos(t) * s, sin(t) * s); if (g.height(d) < 1) continue; if (i < 4 && far(this.winds, d, 105)) { this.winds.push({ d, h: g.height(d), v: d.clone() }); break; } if (ok(d) && far(this.skins, d, 80) && far(this.winds, d, 12)) { this.skins.push({ d, f: toward(d, v.d), h: this.level(d) }); break; } } }
    const alive = stuff(); (alive.defines ||= {}).AX_ALIVE = 1; this.mat = alive; e.scene.add(this.drums = many(drum(), this.skins, alive, 'skins')); for (const s of this.skins) s.solid = w.solids.add({ d: s.d, f: s.f, h: s.h, place: { code: { bounce: () => this.boom(s) } }, shapes: [{ round: [0, 0, SKIN.r], y: [-.5, SKIN.h], soft: .2, on: 'skin' }] });
    for (const [k, x, z] of DOORS) if (P[k]) { const s = spot(k, x, z); s.f.copy(toward(s.d, new V3(...P[k].d))); s.key = k; s.h -= .06; s.name = P[k].name; this.doors.push(s); } e.scene.add(this.stumps = many(door(), this.doors, alive, 'doors')); for (const s of this.doors) s.solid = w.solids.add({ d: s.d, f: s.f, h: s.h, shapes: [{ round: [0, 0, 1.02], y: [-.4, 2.5] }] });
    for (const [a, x, z, up, b, X, Z, UP2] of LINES) if (P[a] && P[b]) this.lines.push(this.string(spot(a, x, z, up), spot(b, X, Z, UP2))); e.scene.add(this.cords = this.cord());
    w.walk.lift = (d, y) => { let k = 0; if (w.awake('horn')) for (const u of this.near) { const s = dist(u.d, d), t = y - u.h; if (t < UP.high + 8 && s < UP.r * 1.3) k = max(k, step3(UP.r * 1.3, UP.r * .55, s) * step3(UP.high + 8, UP.high - 8, t)); } return k * UP.wind; }; this.off = w.on('awake', () => this.wake()); this.wake();
  }
  // How high a round thing has to stand so that it doesn't float anywhere.
  level(d) { const g = this.w.e.terrain; let h = g.height(d); tangent(_b.set(.3, .5, .8), d); for (let i = 0; i < 6; i++) { _b.applyAxisAngle(d, PI / 3); h = min(h, g.height(_c.copy(d).addScaledVector(_b, SKIN.r / R).normalize()) + .12); } return h; }
  wake() { const w = this.w, m = w.walk; m.gear.moon = w.awake('crescent'); m.gear.lungs = w.awake('light'); const on = w.awake('drum'); for (const s of this.skins) s.solid.shapes[0].soft = on ? 1.75 : .2; }
  /* ---- Strings ---- */
  // The way of a string: points along it every few metres, hanging a little, never into a hill.
  string(a, b) {
    const long = dist(a.d, b.d), n = clamp(Math.round(long / 5), 24, 170), g = this.w.e.terrain, D = [], h = [], pts = []; for (let i = 0; i <= n; i++) { const t = i / n, d = new V3().copy(a.d).lerp(b.d, t).normalize(); D.push(d); h.push(max(lerp(a.h, b.h, t) - long * .035 * 4 * t * (1 - t), g.height(d) + (i && i < n ? 3.4 : 0))); }
    // Over hills it bows: at each point the mean of what its neighbours need at most, which is never too low and has no corners.
    const most = (i, r) => { let m = -1e9; for (let k = max(0, i - r); k <= min(n, i + r); k++) m = max(m, h[k]); return m; }; for (let i = 0; i <= n; i++) { const r = min(Math.round(n * .055), i, n - i); let sum = 0, all = 0; for (let k = -2 * r; k <= 2 * r; k++) { const w = 2 * r + 1 - abs(k); sum += most(clamp(i + k, 0, n), 2 * r) * w; all += w; } pts.push({ d: D[i], h: r ? sum / all : h[i] }); }
    return { a, b, pts, long, n, mid: pts[n >> 1].d };
  }
  at(l, t, out = {}) { const x = clamp(t) * l.n, i = min(l.n - 1, x | 0), k = x - i, p = l.pts[i], q = l.pts[i + 1]; (out.d ||= new V3()).copy(p.d).lerp(q.d, k).normalize(); out.h = lerp(p.h, q.h, k); tangent((out.f ||= new V3()).subVectors(q.d, p.d), out.d); out.up = (q.h - p.h) / (l.long / l.n); return out; }
  cord() {
    const pos = [], next = [], ext = [], ix = []; this.lines.forEach((l, li) => { l.pts.forEach((p, i) => { const q = l.pts[min(l.n, i + 1)], o = l.pts[max(0, i - 1)]; for (const s of [-1, 1]) { pos.push(p.d.x * (R + p.h), p.d.y * (R + p.h), p.d.z * (R + p.h)); next.push(q.d.x * (R + q.h) - o.d.x * (R + o.h), q.d.y * (R + q.h) - o.d.y * (R + o.h), q.d.z * (R + q.h) - o.d.z * (R + o.h)); ext.push(s, i / l.n, li, l.long); } if (i < l.n) { const e = pos.length / 3 - 2; ix.push(e, e + 1, e + 2, e + 1, e + 3, e + 2); } }); });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('along', new T.Float32BufferAttribute(next, 3)); g.setAttribute('ext', new T.Float32BufferAttribute(ext, 4)); g.setIndex(ix); this.cu = { cOn: { value: 0 }, cBeat: { value: 0 }, cT: { value: 0 } };
    const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: Object.assign(this.cu, U), transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, vertexShader: `#include <common>
attribute vec3 along; attribute vec4 ext; uniform float cOn, cBeat, cT; varying vec4 vE; varying vec3 vW; varying float vThin;
void main() { vec3 up = normalize(position), a = normalize(along), side = normalize(cross(up, a)); float t = ext.y, s = sin(3.14159 * t); vec3 p = position + up * s * sin(t * 47. - cT * 5.1 + ext.z) * (.05 + .3 * cBeat) * cOn + side * s * sin(t * 31. + cT * 4.3 + ext.z * 2.) * .12 * cBeat * cOn;
  vW = axWarp(p); vec3 q = axWarp(p + a), e = axEye(); vec4 v = vec4(mat3(viewMatrix) * (vW - e), 1.); vec2 d = normalize((mat3(viewMatrix) * (q - vW)).xy + 1e-5); float far = length(v.xyz), r = max(.032, far * .0011); vThin = .032 / r; v.xy += vec2(-d.y, d.x) * ext.x * r * 2.6; vE = ext; gl_Position = projectionMatrix * v; }`, fragmentShader: `#include <common>
#include <ax_light>
uniform float cOn, cBeat, cT; varying vec4 vE; varying vec3 vW; varying float vThin; void main() { float x = abs(vE.x) * 2.6, body = smoothstep(1.15, .85, x), run = pow(.5 + .5 * sin(vE.y * vE.w * .12 - cT * 2.4), 12.), halo = exp(-x * x * .9) * .5; vec3 c = mix(vec3(.55, .44, .3) * (axAmbient(axC) + axSunC * .4) / 3.14159, vec3(1., .72, .34) * axGlow * (.75 + 1.5 * cBeat + 2.5 * run), cOn); float a = body * mix(1., .35, 1. - vThin), g = halo * cOn * (.35 + cBeat); if (a + g < .004) discard; gl_FragColor = vec4(axHazeOnly(c, vW, 30.) * (a + g), a); }` })); m.frustumCulled = false; m.layers.set(3); m.renderOrder = 52; m.name = 'strings'; return m;
  }
  // Is there a string to hop onto here? { l, t }.
  reachable(up = 2.4) { const m = this.w.walk; let best = null, k = 2.6; for (const l of this.lines) { if (dist(l.mid, m.d) > l.long * .6 + 12) continue; for (let i = 0; i <= l.n; i++) { const p = l.pts[i], s = dist(p.d, m.d); if (s > l.long / l.n * .6 + 2.6) continue; const q = this.closest(l, i); if (q.s < k && q.h - m.y < up && q.h - m.y > -1.3) { k = q.s; best = { l, t: q.t }; } } } return best; }
  closest(l, i) { let b = { s: 1e9 }; for (let j = -8; j <= 8; j++) { const t = clamp((i + j / 8) / l.n), p = this.at(l, t, _spot), s = dist(p.d, this.w.walk.d); if (s < b.s) b = { s, t, h: p.h }; } return b; }
  // Along it on the record, sparks under it; a jump lets go.
  slide({ l, t }) {
    const w = this.w, m = w.walk, me = w.me, p = this.at(l, t, {}), back = p.f.dot(w.view.f) < 0 && p.up < .12; let v = max(7, m.speed), way = back ? -1 : 1, late = 0; w.sound.play('string', { at: me.p, vol: .8 }); const self = this;
    const o = this.ride = { key: 'string', acts: false, say: 'Let go', leave: (hop = 0) => { if (self.ride !== o) return; self.ride = null; me.mode = 'air'; w.free(o); m.mode = 'air'; m.vy = hop; m.v.copy(p.f).multiplyScalar(way * v * .8); m.y += .1; m.since = 0; m.air = .2; m.press = 1; w.view.follow = true; }, ask: () => ({ key: 'string', say: 'Let go', do: () => o.leave(3), quiet: true }), tell: n => (n === 'use' ? (o.leave(3), true) : n === 'back' ? (o.leave(0), true) : false),
      move: (dt, i) => { const g = -way * p.up * 13; v = clamp(v + (g + (i.run ? 4 : 0) + max(0, i.y) * 2.5 - v * .06) * dt, 6, 27); t += way * v * dt / l.long; if (t <= 0 || t >= 1) { t = clamp(t); self.at(l, t, p); m.d.copy(p.d); m.y = p.h; o.leave(4); return; } self.at(l, t, p); m.d.copy(p.d); m.f.copy(p.f).multiplyScalar(way); m.y = p.h + .06; m.speed = v; m.v.copy(m.f).multiplyScalar(v); m.lean = lerp(m.lean, clamp(i.x, -1, 1) * .7, damp(4, dt)); me.mode = 'ride'; m.vy = p.up * way * v; if ((late -= dt) < 0) { late = .05; const at = _a.copy(m.d).multiplyScalar(R + m.y); w.fx.put('spark', at, _b.copy(m.f).multiplyScalar(-2).addScaledVector(m.d, 1.2 * w.rand()).addScaledVector(_c.crossVectors(m.d, m.f), (w.rand() - .5) * 3), .06, .5, w.rand() < .5 ? '#ffd98a' : '#ff9a4a', 1.2, 3); } if (i.jump && !o.was) o.leave(6.6); o.was = i.jump; } };
    o.was = w.input.jump; w.take(o); m.mode = 'held'; w.say('string', { l });
  }
  /* ---- Root doors ---- */
  async through(s) {
    const w = this.w, list = this.doors.filter(x => x !== s && x.name), rng7 = list.map((x, i) => [dist(x.d, s.d), i]).sort((a, b) => a[0] - b[0]), best = {}, pick = []; for (const [, i] of rng7) { const x = list[i], r = w.map.places[x.key].region; if (!best[r]) { best[r] = 1; pick.push(x); } }
    const n = await w.hud?.talk?.({ name: 'The little door', text: 'It smells of moss, and of somewhere else. Where to?', choices: [...pick.map(x => x.name), 'Stay here'], voice: [180, .7] }); w.hud?.talk?.(null); if (n === false || n == null || !pick[n]) return; const to = pick[n], d = near(to.d, to.f, 0, 2.1), f = to.f.clone(); w.sound.play('door', { at: w.me.p }); await w.go(d, tangent(f, d), w.e.terrain.height(d) + .3, { by: 'root' }); w.say('rootway', { from: s.key, to: to.key });
  }
  ask(w) {
    const m = w.walk; if (w.awake('elder') || this.w.time - (this.knocked || -99) > 8) for (const s of this.doors) { const k = dist(near(s.d, s.f, 0, 1.5, _c), m.d); if (k < 1.5 && abs(s.h - m.y) < 2) return w.awake('elder') ? { key: 'root' + s.key, say: 'Open the little door', do: () => this.through(s), at: { d: s.d, h: s.h + 1.3 }, rank: 3.2 } : { key: 'knock' + s.key, say: 'Knock', do: () => { this.knocked = w.time; w.sound.play('knock', { at: w.me.p }); w.act('receive'); w.hud?.toast('Nobody opens. Behind the door something breathes, very slowly'); }, at: { d: s.d, h: s.h + 1.3 }, rank: 2.2 }; }
    if (w.awake('harpa') && (m.mode === 'walk' || m.mode === 'ride')) { const r = this.reachable(); if (r) return { key: 'string', say: 'Ride the string', do: () => this.slide(this.reachable() || r), at: { d: m.d, h: m.y + 1.9 }, rank: 2.6 }; } return null;
  }
  boom(s) { const w = this.w, p = _a.copy(s.d).multiplyScalar(R + s.h + SKIN.h + .05), on = w.awake('drum'); w.fx.put('ring', p, _b.set(0, 0, 0), on ? 2.4 : 1.2, .5, '#ffd98a', on ? 1.2 : .2); if (on) w.fx.dust(p, 9, w.dust(), .3); w.sound.play(on ? 'skin' : 'skin-dull', { at: p, vol: .9 }); if (on) w.view.shake(.25); w.say('skin', { awake: on }); }
  frame(dt, w) {
    const m = w.walk, on = w.awake('horn'); if ((this.wait -= dt) < 0) { this.wait = .5; this.near = this.winds.filter(u => dist(u.d, m.d) < 170); this.drums.keep(m.d); this.stumps.keep(m.d); }
    // The notes that rise: a few a second for each wind near enough to see.
    if (on) for (const u of this.near) { const s = dist(u.d, m.d); if (w.rand() < dt * (s < 60 ? 9 : 4) * (.6 + w.music.kick)) { const t = w.rand() * 6.28, r = sqrt(w.rand()) * UP.r * .9, p = near(u.d, tangent(_c.set(.3, .5, .8), u.d), cos(t) * r, sin(t) * r, _a), y = w.rand() * UP.high * .7; p.multiplyScalar(R + u.h + 1 + y); w.fx.put(w.rand() < .6 ? 'note' : 'glow', p, _b.copy(u.d).multiplyScalar(7 + w.rand() * 5), s < 60 ? .16 + w.rand() * .12 : .34, 3, w.rand() < .5 ? '#ffd98a' : '#fff1cf', .9, -.5); } }
    const c = this.cu, k = w.awake('harpa') ? 1 : 0; c.cOn.value += (k - c.cOn.value) * damp(1.2, dt); c.cBeat.value = w.music.kick || 0; c.cT.value = w.time % 3600;
    // Falls onto a string: caught by it.
    if (k && !w.busy && (m.mode === 'air' && m.vy < 1 || m.mode === 'glide') && w.time - (this.let || 0) > .6) { const r = this.reachable(.5); if (r) this.slide(r); } if (this.ride) this.let = w.time;
    // The old road: glows with the ice chimes, and carries.
    const ice = w.awake('chimes') ? 1 : 0; this.shine += (ice - this.shine) * damp(.8, dt); SURF.axRoad.value.set(.62, .86, 1, this.shine * (.35 + .65 * (w.music.kick || 0) + .3 * (w.night || 0))); const road = ice && m.mode === 'ride' && w.e.terrain.mask(m.d, _m4)[0] > .45; m.boost = lerp(m.boost, road ? 1 : 0, damp(road ? 1.4 : .7, dt)); if (road && m.speed > 9 && w.rand() < dt * 26) w.fx.put('flake', _a.copy(m.d).multiplyScalar(R + m.y + .08), _b.copy(m.v).multiplyScalar(.35).addScaledVector(m.d, .8 + w.rand()), .05 + w.rand() * .06, .9, '#dff2ff', .7, 1.5);
  }
  shut() { this.off?.(); for (const o of [this.drums, this.stumps, this.cords]) { o?.removeFromParent(); o?.geometry.dispose(); } this.mat?.dispose(); this.cords?.material.dispose(); for (const s of [...this.skins, ...this.doors]) this.w.solids.remove(s.solid); }
}
const _spot = {};
void REGIONS; void _w8;
