/* Axdio — The planet: the camera. It follows a few metres behind, looks where it's turned to, never goes through walls or
   the ground, comes round by itself when nobody turns it, and can be lent out for a while (talking, games, photos, the map). */
import * as T from '/web/app/planet/lib/three.js';
import { R, tangent, clamp, lerp, damp, step3 } from '/web/app/planet/core/math.js';
import { toReal, toDrawn } from '/web/app/planet/core/warp.js';
const V = T.Vector3, { sin, cos, exp, abs, max, min } = Math, _s = new V(), _t = new V(), _a = new V(), _b = new V(), _l = new V(), _q = new T.Quaternion(), _m = new T.Matrix4();
export class View {
  constructor(engine, solids) { this.e = engine; this.solids = solids; this.f = new V(0, 0, 1); this.pitch = .2; this.far = this.want = 5.4; this.near = 5.4; this.up = null; this.fov = 55; this.kick = 0; this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; this.after = 0; this.high = 0; this.lent = null; this.mix = 0; this.follow = true; this.p = new V(); this.q = new T.Quaternion(); }
  // Behind someone who looks along f.
  behind(d, f) { this.f.copy(f); tangent(this.f, d); this.pitch = .2; this.up = null; }
  /* Lends the camera to somebody: fn(camera, dt, view) places it (in the drawn world); it glides there and, after give(), back. */
  lend(fn, time = .9) { this.lent = fn; this.time = time; if (this.mix <= 0) { this.fromP = this.p.clone(); this.fromQ = this.q.clone(); } }
  give() { this.lent = null; }
  shake(k) { if (!this.calm) this.kick = min(1, this.kick + k); }
  /* m: who it follows (play/walk.js), input, dt. */
  frame(dt, m, input) {
    const cam = this.e.camera, d = m.d, f = this.f; tangent(f, d); const [dx, dy, dz] = input.look(), moved = dx || dy; if (dx) f.applyAxisAngle(d, -dx); this.pitch = clamp(this.pitch + dy, -1.25, 1.45); this.want = clamp(this.want * exp(dz * .32), .9, this.most || 13); this.after = moved ? 0 : this.after + dt;
    // Nobody turns it: it comes round behind who walks, and looks a little down or up with the slope.
    if (this.follow && this.after > (input.kind === 'keys' ? 2.2 : .8) && m.speed > 1 && m.mode !== 'held') { _s.crossVectors(d, f); const x = -m.v.dot(_s) / m.speed, z = m.v.dot(f) / m.speed, k = m.mode === 'ride' || m.mode === 'glide' ? 1.5 : .75; if (z > -.6) f.applyAxisAngle(d, -Math.atan2(x, max(z, .15)) * damp(k * min(1, m.speed / 5) * (input.kind === 'keys' ? .5 : 1), dt)); const want = m.mode === 'glide' ? .42 : .2 - clamp(m.rise || 0, -.5, .5) * .35; this.pitch = lerp(this.pitch, want, damp(.35, dt)); }
    const fast = m.mode === 'ride' || m.mode === 'glide', tall = m.mode === 'swim' ? .95 : m.mode === 'ride' ? 1.45 : m.low ? .8 : 1.28; this.up = this.up == null || abs(this.up - m.y) > 6 ? m.y : lerp(this.up, m.y, damp(m.mode === 'air' || fast ? 16 : 11, dt)); this.tall = lerp(this.tall ?? tall, tall, damp(6, dt)); const eye = this.up + this.tall, more = fast ? 1.45 : m.mode === 'swim' ? 1.15 : 1, first = this.want < 1.15; let far = first ? 0 : this.want * more; this.near = first ? 0 : max(this.near, .6);
    const sp = sin(this.pitch), cp = cos(this.pitch); _b.copy(f).negate(); if (far) { const free = this.solids.sight(d, eye, _b, cp, sp, far + .25, .2) - .25; far = max(.35, min(far, free)); } this.near = far < this.near ? lerp(this.near, far, damp(26, dt)) : lerp(this.near, far, damp(3.2, dt)); if (first) this.near = 0;
    const lag = this.calm ? 0 : fast ? .028 : .012; _t.copy(m.v).multiplyScalar(-lag); this.off = this.off ? this.off.lerp(_t, damp(5, dt)) : _t.clone(); const r = R + eye + this.near * sp; _a.copy(d).multiplyScalar(r).addScaledVector(f, -this.near * cp).add(this.off);
    { const real = toReal(_a, _l), h = real.length() - R; _b.copy(real).normalize(); const floor = this.e.terrain.height(_b) + .22, sea = m.water ? m.water(_b) : -99; let up = max(0, floor - h); if (!m.dives && h + up < sea + .22 && sea > floor - .2) up = max(up, sea + .22 - h); _a.addScaledVector(d, up); }
    if (this.kick > .001) { const t = performance.now() / 1000, k = this.kick * this.kick * .09; _a.addScaledVector(d, sin(t * 61) * k).addScaledVector(_s.crossVectors(d, f), sin(t * 47) * k); this.kick *= exp(-4 * dt); }
    // Looks a little above the head from behind, straight ahead from the eyes
    _l.copy(f).multiplyScalar(cp).addScaledVector(d, -sp); _t.copy(_a).add(_l); _m.lookAt(_a, _t, d); this.p.copy(_a); this.q.setFromRotationMatrix(_m); const wide = clamp((m.speed - 7) / 13, 0, 1) * (this.calm ? 3 : 11); let fov = lerp(this.fov, (innerHeight > innerWidth ? 68 : 55) + wide, damp(2.5, dt)); this.fov = fov;
    if (this.lent) this.mix = min(1, this.mix + dt / this.time); else if (this.mix > 0) this.mix = max(0, this.mix - dt / (this.time || .9)); cam.up.copy(d);
    if (this.mix > 0) { const k = step3(0, 1, this.mix); if (this.lent) { cam.position.copy(this.lastP || this.p); this.other ||= { p: new V(), q: new T.Quaternion(), fov: 0 }; this.lent(cam, dt, this); this.other.p.copy(cam.position); this.other.q.copy(cam.quaternion); this.other.fov = cam.fovWant || fov; cam.fovWant = 0; } const o = this.other; cam.position.lerpVectors(this.p, o.p, k); cam.quaternion.slerpQuaternions(this.q, o.q, k); fov = lerp(fov, o.fov, k); } else { cam.position.copy(this.p); cam.quaternion.copy(this.q); }
    this.lastP = (this.lastP || new V()).copy(cam.position); if (abs(cam.fov - fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); } this.first = first && this.mix < .5;
  }
}
export { toDrawn, _q };
