/* Axdio — The planet: everybody on it. A Body is one of them, me included: where they are and what they do, turned into a
   person that moves (people/person.js, people/anim.js), the record they ride, the glider, dust and splashes at their feet.
   Me follows play/walk.js, the others what the network says (play/net.js). */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, near, place, dist, damp, lerp, clamp, tangent, aim, hashText } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { Person } from '/web/app/planet/people/person.js';
import { Anim } from '/web/app/planet/people/anim.js';
import { disc, glider } from '/web/app/planet/people/gear.js';
import { made, PROPS } from '/web/app/planet/story/props.js';
import { FEET } from '/web/app/planet/core/grass.js';
export const MODES = ['walk', 'air', 'swim', 'dive', 'glide', 'ride', 'seat', 'held'], RIDE = .2;      // RIDE: how high the record's top is over the ground
const { max, sin } = Math, _m = new T.Matrix4(), _s = new V3(), _a = new V3(), _b = new V3(), _q = new T.Quaternion(), _n = new V3();
export class Body {
  constructor(w, user, look, mine = false) {
    this.w = w; this.user = user; this.mine = mine; this.look = look; this.d = new V3(0, 1, 0); this.f = new V3(0, 0, 1); this.was = new V3(0, 0, 1); this.v = new V3(); this.y = 0; this.vy = 0; this.mode = 'walk'; this.speed = 0; this.p = new V3(); this.head = new V3(); this.level = -1; this.skip = hashText(user) % 4; this.born = 0; this.act = null; this.seat = null; this.hold = null; this.wet = 0; this.air = 0; this.turning = 0;
    this.person = new Person(look, { level: mine ? 0 : 2 }); this.anim = new Anim(this.person, { on: (n, x) => this.hears(n, x) }); this.group = this.person.group; for (const m of Object.values(this.person.mats || {})) (m.defines ||= {}).AX_ALIVE = 1; this.group.matrixAutoUpdate = true; w.e.scene.add(this.group); const s = this.s = this.anim.s; s.seed = hashText(user) % 1000 / 7; s.feet = (x, z) => { near(this.d, this.f, x, z, _n); return w.solids.floor(_n, this.y + .15, .06) - this.y; };
  }
  wear(look) { this.look = look; this.gear?.forEach(g => g.removeFromParent()); this.gear = null; return this.person.wear(look); }
  // Does something: a key of ACTS, or null; when: planet time it began; more: data for it.
  do(act, when = this.w.time, more = null) { this.act = act; this.s.act = act || 'idle'; this.s.actAt = when; this.s.with = more; }
  hears(n, x) { this.w.steps?.(this, n, x); }
  // Works out how they stand and draws them so. detail: 0 near ... 2 far, 3 out of sight.
  pose(dt, detail, camera) {
    const w = this.w, s = this.s, d = this.d, f = this.f; _s.crossVectors(d, f); const turn = _a.crossVectors(this.was, f).dot(d) / max(dt, 1e-3); this.was.copy(f); this.turning = lerp(this.turning, clamp(turn, -9, 9), damp(12, dt));
    s.mode = this.seat ? this.seat.kind === 'stand' ? 'walk' : 'seat' : this.mode; s.speed = this.speed; s.side = this.v.dot(_s); s.ahead = this.v.dot(f); s.turn = this.turning; s.lean = this.lean || 0; s.vy = this.vy; s.left = this.air = this.mode === 'air' ? this.air + dt : 0; s.t = w.time; s.beat = w.music.beat; s.energy = w.music.on ? w.music.energy : 0; s.hold = this.hold ? this.hold.split(':')[0] : null; s.seat = this.seat?.kind || null; s.top = this.seat?.top ?? 0; if (detail < 3) { const g = w.e.terrain.height(d); s.high = max(0, this.y - g); w.e.terrain.normal(d, _n); s.rise = -_n.dot(f) / max(.2, _n.dot(d)); }
    this.wet = this.mode === 'swim' || this.mode === 'dive' ? 1 : max(0, this.wet - dt / 40); s.wet = this.wet; s.cold = this.mine ? w.cold || 0 : 0;
    const up = this.mode === 'ride' ? RIDE + .02 * sin(w.time * 2.1 + s.seed) : 0; place(_m, d, f, this.y + up); _m.decompose(this.group.position, this.group.quaternion, _b); this.p.copy(d).multiplyScalar(R + this.y); this.head.copy(d).multiplyScalar(R + this.y + up + (this.seat && this.seat.kind !== 'stand' ? (this.seat.top || 0) + .95 : this.person.height || 1.5));
    this.group.visible = detail < 3 && !this.hide; if (detail < 3) { if (detail < 2 || (w.frames + this.skip) % 3 === 0) { this.anim.frame(detail === 2 ? dt * 3 : dt, detail); this.person.update(detail === 2 ? dt * 3 : dt, camera); } } this.carry(dt, detail < 3);
  }
  // What they have in their hands: 'carry:nest' (both arms, in front) or 'hold:lantern' (hangs from the right hand).
  holds(seen) {
    if (this.held?.key !== this.hold) { this.held?.o?.removeFromParent(); this.held?.o?.geometry.dispose(); this.held = null; if (!this.hold) return; const [how, what] = this.hold.split(':'), o = PROPS.includes(what) ? made(what) : null; this.held = { key: this.hold, how, o }; if (o) this.w.e.scene.add(o); }
    const h = this.held, o = h?.o; if (!o) return; o.visible = seen && !this.hide; if (!o.visible) return; if (h.how === 'carry') { this.anim.hand('L', _m); _a.setFromMatrixPosition(_m); this.anim.hand('R', _m); _b.setFromMatrixPosition(_m); _a.add(_b).multiplyScalar(.5); if (_a.z < .12 || _a.y < .4) _a.set(0, (this.person.height || 1.5) * .47, .3); _a.y -= .03; _a.z += .05; o.position.copy(_a).applyQuaternion(this.group.quaternion).add(this.group.position); o.quaternion.copy(this.group.quaternion); } else { this.anim.hand('R', _m); _m.premultiply(this.group.matrixWorld.compose(this.group.position, this.group.quaternion, this.group.scale)); _m.decompose(o.position, o.quaternion, _b); }
  }
  // The record under their feet and the glider over their head.
  carry(dt, seen) {
    if (this.hold || this.held) this.holds(seen);
    const ride = this.mode === 'ride' && seen && !this.hide, fly = this.mode === 'glide' && seen && !this.hide; this.kd = clamp((this.kd || 0) + (ride ? dt : -dt) * 5); this.kg = clamp((this.kg || 0) + (fly ? dt : -dt) * 5); if (!this.gear && (ride || fly)) { const g = this.look.gear || {}; this.gear = [disc(g.disc), glider(g.glider)]; this.w.e.scene.add(...this.gear); } if (!this.gear) return; const [a, b] = this.gear;
    a.visible = this.kd > .02 && seen; b.visible = this.kg > .02 && seen; if (a.visible) { a.position.copy(this.group.position).addScaledVector(this.d, -.022); a.quaternion.copy(this.group.quaternion).multiply(_q.setFromEuler(_e.set(clamp((this.s.ahead || 0) * .006, -.1, .14) + (this.s.rise || 0) * -.6, 0, (this.lean || 0) * -.32))); a.scale.setScalar(.2 + .8 * this.kd); a.spin.rotation.y -= dt * (3.5 + this.speed * .5); }
    if (b.visible) { this.anim.hand?.('L', _m); _a.setFromMatrixPosition(_m); this.anim.hand?.('R', _m); _b.setFromMatrixPosition(_m); _a.add(_b).multiplyScalar(.5); if (_a.lengthSq() < .1) _a.set(0, 1.72, .1); b.position.copy(_a).applyQuaternion(this.group.quaternion).add(this.group.position); b.quaternion.copy(this.group.quaternion).multiply(_q.setFromEuler(_e.set(-.05 + clamp(-this.vy - 1.7, -2, 4) * .09, 0, (this.lean || 0) * -.5 + sin(this.w.time * 1.7) * .02))); b.scale.setScalar(.25 + .75 * this.kg); }
  }
  gone() { this.hold = null; this.holds(false); this.group.removeFromParent(); this.gear?.forEach(g => g.removeFromParent()); this.person.dispose(); }
}
const _e = new T.Euler();
export class Crowd {
  constructor(w) { this.w = w; this.all = new Map(); this.list = []; this.p = {}; this.sorted = 0; }
  get me() { return this.all.get(this.w.user); }
  add(user, look, mine) { const b = new Body(this.w, user, look, mine); this.all.set(user, b); this.list = [...this.all.values()]; this.sorted = 0; return b; }
  remove(user) { const b = this.all.get(user); if (!b) return; b.gone(); this.all.delete(user); this.list = [...this.all.values()]; }
  // The others: where the network says they are a quarter of a second ago.
  follow(b, dt, net) {
    const o = net.at(b.user, null, this.p); if (!o) { b.hide = true; return; } b.hide = false; b.far = o.far; _a.copy(b.d); b.d.set(o.x, o.y, o.z).normalize(); aim(b.d, o.f / 3600 * Math.PI * 2, _b); const jump = dist(_a, b.d) > 12; if (jump) b.f.copy(_b); else { b.f.lerp(_b, damp(14, dt)); tangent(b.f, b.d); } b.y = o.h / 100; b.vy = o.w / 100; b.mode = MODES[o.m] || 'walk'; if (jump || !b.moved) { b.v.set(0, 0, 0); b.moved = true; } else { _a.subVectors(b.d, _a).multiplyScalar(R / max(dt, .001)); if (_a.lengthSq() < 1200) b.v.lerp(_a, damp(10, dt)); } b.speed = lerp(b.speed, b.v.length(), damp(10, dt)); b.lean = lerp(b.lean || 0, clamp(-b.turning * .35, -1, 1), damp(5, dt));
    const p = net.people.get(b.user); if (!p) return; const act = p.a?.[0] || null; if (act !== b.act || (p.a && p.a[1] !== b.s.actAt)) b.do(act, p.a?.[1], p.a?.[2] ?? null); b.hold = p.o || null; if ((p.i || '') !== (b.seat?.id || '')) this.seated(b, p.i);
  }
  seated(b, id) { b.seat = null; if (!id) return; for (const s of this.w.places.seats) if (s.id === id) { b.seat = this.w.seatOf(s); return; } for (const x of this.w.features.values()) if (x.seat && (b.seat = x.seat(id) || null)) return; b.seat = { id, kind: 'floor', top: 0 }; }       // a feature's own seats may move: seat(id) -> { id, kind, top, live(body) }
  frame(dt, camera, net) {
    const w = this.w, near2 = w.e.q.persons, me = this.me; if ((this.sorted -= dt) <= 0) { this.sorted = .25; for (const b of this.list) b.away = toDrawn(b.p, _a).distanceTo(camera.position); this.list.sort((a, b) => (b.mine - a.mine) || a.away - b.away); let i = 0; for (const b of this.list) { b.level = b.mine ? 0 : i < near2[0] && b.away < 14 ? 0 : i < near2[1] && b.away < 45 ? 1 : 2; if (!b.mine) i++; b.person.level?.(b.level); } }
    camera.getWorldDirection(_b); for (const b of this.list) { if (!b.mine && net) this.follow(b, dt, net); if (!b.mine && b.seat?.live) { b.seat.live(b); b.v.set(0, 0, 0); b.speed = 0; } toDrawn(_a.copy(b.d).multiplyScalar(R + b.y + .7), _s); const far = _s.distanceTo(camera.position), front = _s.sub(camera.position).dot(_b), seen = far < 260 && (front > -2 || far < 6); b.pose(dt, seen ? b.level : 3, camera); if (b.mine && w.view.first) b.group.visible = false; }
    const F = FEET.axFeet.value; let n = 0; for (const b of this.list) { if (n > 10) break; if (b.hide || b.away > 50 || b.mode === 'glide' || b.y - w.e.terrain.height(b.d) > 1.1) continue; F[n++].set(b.p.x, b.p.y, b.p.z, b.mode === 'ride' ? 1.3 : b.mode === 'swim' ? .9 : .55 + Math.min(.35, b.speed * .05)); } F[n].w = 0;       // grass and flowers make way for them
    return me;
  }
  // Who stands nearest to d (not me), within r metres.
  nearest(d, r) { let best = null; for (const b of this.list) if (!b.mine && !b.hide) { const k = dist(b.d, d); if (k < r) { r = k; best = b; } } return best; }
  dispose() { for (const b of this.list) b.gone(); this.all.clear(); this.list = []; }
}
