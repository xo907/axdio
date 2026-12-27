/* What a place is built with (see build/README.md). A file in build/places/ gets one of these, standing where the place is:
   x to the left hand, z ahead (the way the place looks), y up from the ground in its middle, all in metres along the ground.
   Everything ends up bent onto the ball by itself; think flat. */
import * as T from '/web/app/planet/lib/three.js'; import { near, rng, hashText } from '/web/app/planet/core/math.js'; import { made } from '/web/app/planet/core/marks.js'; import * as ground from './ground.mjs'; import * as S from './shapes.mjs';
const { sin, cos, PI, max, min, abs, hypot } = Math, _d = new T.Vector3(), _v = new T.Vector3(), _c = new T.Color();
export class Kit {
  constructor(key, place, seed = key) { this.key = key; this.S = S; this.T = T; this.m = new T.Matrix4(); this.up = null; this.all = { key, d: new T.Vector3(...place.d), f: new T.Vector3(...place.f), h: place.h, r: place.r, pieces: [], solids: [], seats: [], spots: [], lamps: [], marks: {}, parts: {}, clear: [], plants: [], signs: [], rand: rng(hashText(seed)) }; this.rand = this.all.rand; this.opts = {}; }
  // The same kit, standing somewhere else: x, z metres from here, turned (radians, to the left), y above the ground there (abs: true, counted from this kit's floor instead).
  at(x = 0, z = 0, turn = 0, y = 0, { abs: floor = false } = {}) { const k = Object.create(this), g = floor ? y : this.ground(x, z) + y; k.m = this.m.clone().multiply(new T.Matrix4().makeRotationY(turn).setPosition(x, g, z)); return k; }
  // The same kit, but all it makes gets these too, e.g. with({ small: true }).
  with(o) { const k = Object.create(this); k.opts = { ...this.opts, ...o }; return k; }
  between(a, b) { return a + (b - a) * this.rand(); } pick(list) { return list[Math.floor(this.rand() * list.length)]; }
  // How high the ground is at x, z, from this kit's floor.
  ground(x, z) { if (this.part0) return 0; const p = _v.set(x, 0, z).applyMatrix4(this.m), a = this.all; near(a.d, a.f, p.x, p.z, _d); return ground.height(_d) - a.h - p.y; }
  /* Puts a shape there. what: a name from core/marks.js (STUFF), colour: '#rrggbb' or a list to pick from.
     x y z turn tilt lean: where and how it stands (turn round y, tilt round x, lean round z) · wear, glow (always) or lit (when it gets dark: windows, lamps) 0-1 · by: 'uv' (the grain runs along the shape: planks, cloth, wood) or 'sides' (default) ·
     vary: how much its colour differs by chance (.04) · paint(v, n, c): changes the colour c of a corner at v · solid: true (its box), 'round' or 'ramp' · thin, soft: see core/solids.js ·
     open: 0-1, how much sky it sees by itself (window panes .2, rooms .45) · dense: how often the picture repeats (by: 'uv'; 2: bricks half as big) · small: true (only drawn from nearby) · inside: true (likewise, nearer still) */
  add(what, colour, shape, o = {}) {
    o = { ...this.opts, ...o }; const { x = 0, y = 0, z = 0, turn = 0, tilt = 0, lean = 0, wear = 0, glow = 0, lit = 0, vary = .04, by = 'sides', paint, open = 1, dense = 1 } = o; const g = shape.clone(), m = new T.Matrix4().makeRotationFromEuler(new T.Euler(tilt, turn, lean, 'YXZ')).setPosition(x, y, z);
    if (o.solid) this.bump(g, o, m); if (Array.isArray(colour)) colour = this.pick(colour); _c.set(colour); if (vary) { const k = 1 + (this.rand() - .5) * 2 * vary * 2, h = {}; _c.getHSL(h); _c.setHSL((h.h + (this.rand() - .5) * vary * .25 + 1) % 1, min(1, h.s * (1 + (this.rand() - .5) * vary)), min(1, h.l * k)); }
    if (by === 'uv' && this.rand) { const u = g.attributes.uv, du = this.rand() * 3, dv = this.rand() * 3; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * dense + du, u.getY(i) * dense + dv); }
    if (!g.attributes.uv) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); made(what, _c, g, { wear, glow, lit, by, open });
    if (paint) { const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.tint, a = new T.Vector3(), b = new T.Vector3(), c = new T.Color(); for (let i = 0; i < p.count; i++) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(n, i); c.copy(_c); const r = paint(a, b, c) || c, h = r.getHex(); t.array[i * 4] = h >> 16; t.array[i * 4 + 1] = h >> 8 & 255; t.array[i * 4 + 2] = h & 255; } }
    g.applyMatrix4(m); if (this.bow) this.curve(g); g.applyMatrix4(this.m); this.all.pieces.push({ g, small: !!o.small, inside: !!o.inside, part: this.part0 || null, noAO: !!o.noAO }); return this;
  }
  /* The same kit, but all it makes is bent a little by f(v): v is a point in this kit's own metres, to be changed (a house that
     leans, sags and swells). Long things are cut into pieces of `cut` metres first. Seats, lamps, signs and marks move along; solids stay straight. */
  bent(f, cut = .75) { const k = Object.create(this); k.bow = { f, cut, back: this.m.clone().invert(), was: this.bow }; return k; }
  curve(g) { const to = this.bow.back.clone().multiply(this.m), from = to.clone().invert(), rot = new T.Matrix3().setFromMatrix4(to), home = new T.Matrix3().setFromMatrix4(from); S.fine(g, this.bow.cut); const p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), m = new T.Vector3(), s = new T.Vector3(), t = new T.Vector3(), e = .01; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(to); m.fromBufferAttribute(n, i).applyMatrix3(rot).normalize(); s.set(Math.abs(m.y) < .9 ? 0 : 1, Math.abs(m.y) < .9 ? 1 : 0, 0).cross(m).normalize(); t.crossVectors(m, s); a.copy(v).addScaledVector(s, e); b.copy(v).addScaledVector(t, e); this.bow.f(v); this.bow.f(a); this.bow.f(b); m.crossVectors(a.sub(v), b.sub(v)).applyMatrix3(home).normalize(); v.applyMatrix4(from); p.setXYZ(i, v.x, v.y, v.z); n.setXYZ(i, m.x, m.y, m.z); } }
  bump(g, o, m) { g.computeBoundingBox(); const b = g.boundingBox, c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3()), flat = !o.tilt && !o.lean; if (o.solid === 'round') { c.applyMatrix4(m); this.solid({ round: [c.x, c.z, max(s.x, s.z) / 2], y: [c.y - s.y / 2, c.y + s.y / 2], ...only(o) }); return; } if (!flat) { const q = g.clone().applyMatrix4(m); q.computeBoundingBox(); const e = q.boundingBox, a = e.getCenter(new T.Vector3()), r = e.getSize(new T.Vector3()); this.solid({ box: [a.x, a.z, r.x / 2, r.z / 2, 0], y: [e.min.y, e.max.y], ...only(o) }); return; } c.applyMatrix4(m); this.solid({ [o.solid === 'ramp' ? 'ramp' : 'box']: [c.x, c.z, s.x / 2, s.z / 2, o.turn || 0], y: [c.y - s.y / 2, c.y + s.y / 2], ...only(o) }); }
  /* Something one bumps into or stands on: { box: [x, z, half width, half depth, turn], y: [from, to] }, { round: [x, z, r], y }, { ramp: [x, z, half width, half depth, turn], y: [low, high] } (rises along its z), more as in core/solids.js. */
  solid(s) { const a = s.box || s.ramp || s.round, p = _v.set(a[0], 0, a[1]).applyMatrix4(this.m), t = Math.atan2(this.m.elements[8], this.m.elements[0]); const q = { ...s, y: [s.y[0] + p.y, s.y[1] + p.y] }; if (s.round) q.round = [p.x, p.z, a[2]]; else q[s.box ? 'box' : 'ramp'] = [p.x, p.z, a[2], a[3], (a[4] || 0) + t]; if (this.part0) (this.all.parts[this.part0].solids ||= []).push(q); else this.all.solids.push(q); return this; }
  frame(x, y, z, turn) { const p = _v.set(x, y, z); if (this.bow) { const to = this.bow.back.clone().multiply(this.m); p.applyMatrix4(to); this.bow.f(p); p.applyMatrix4(to.invert()); } p.applyMatrix4(this.m); const t = Math.atan2(this.m.elements[8], this.m.elements[0]) + turn; return [p.x, p.y, p.z, t].map(n => +n.toFixed(3)); }
  // Where one can sit or lie: the seat's top in front of its middle, the way one looks along turn. kind: 'chair', 'floor', 'bench', 'lie', 'swing' ... (people/anim.js)
  seat(x, y, z, turn = 0, kind = 'chair') { this.all.seats.push({ at: this.frame(x, y, z, turn), kind }); return this; }
  // Where something can be done: id is what the place's live code (web/app/planet/places/<key>.js) gets, say: what the button says.
  spot(id, x, y, z, { r = 1.6, say = '', turn = 0 } = {}) { this.all.spots.push({ id, at: this.frame(x, y, z, turn), r, say }); return this; }
  // A real light: power about 1 for a lantern, 3 for a street lamp; reach in metres; when: 'night' or 'always'; flicker 0-1. Give the lamp itself lit: 1 as well.
  lamp(x, y, z, { colour = '#ffd9a0', power = 1, reach = 9, when = 'night', flicker = 0 } = {}) { this.all.lamps.push({ at: this.frame(x, y, z, 0), colour, power, reach, when, flicker }); return this; }
  // A named place for the live code.
  mark(name, x = 0, y = 0, z = 0, turn = 0) { this.all.marks[name] = this.frame(x, y, z, turn); return this; }
  // Something that moves by itself: built with its own kit, its zero at x, y, z; the live code gets it as parts[name].
  part(name, x, y, z, turn, make) { const k = Object.create(this); this.all.parts[name] = { at: this.frame(x, y, z, turn) }; k.m = new T.Matrix4(); k.part0 = name; k.bow = null; make(k); return this; }
  // Keeps trees, grass and stones away: a round of r metres, or a box w wide and d deep. Solids that stand on the ground do so by themselves (pack.mjs).
  clear(x, z, r, d = 0, turn = 0, mown = 0) { const p = _v.set(x, 0, z).applyMatrix4(this.m), t = Math.atan2(this.m.elements[8], this.m.elements[0]) + turn; this.all.clear.push([p.x, p.z, r, ...(d || mown ? [d, d ? t : 0] : []), ...(mown ? [1] : [])].map(v => +v.toFixed(2))); return this; }
  lawn(x, z, r, d = 0, turn = 0) { return this.clear(x, z, r, d, turn, 1); }         // short mown grass, no bushes or trees: where people walk and sit
  // How long an edge may be before it's cut so that light can change along it (.8 m): longer for big places, which saves a lot.
  // One of the land's own trees (nature/species.js: 'oak' 16 m, 'young' 10 m, ...) at this place, size times as high.
  plant(kind, x, z, size = 1) { const p = _v.set(x, 0, z).applyMatrix4(this.m); this.all.plants.push([kind, +p.x.toFixed(2), +p.z.toFixed(2), size]); return this; }
  cuts(long) { this.all.cut = long; return this; }
  // Writing: text on a board w by h metres facing z, its middle at x, y, z. The live code draws it. ink, font: 'round' or 'script'.
  sign(text, x, y, z, turn, w, h, { ink = '#3b2a1c', font = 'round', glow = 0 } = {}) { this.all.signs.push({ text, at: this.frame(x, y, z, turn), w, h, ink, font, glow }); return this; }
}
const only = o => Object.fromEntries(['thin', 'soft', 'top', 'see'].filter(k => o[k] !== undefined).map(k => [k, o[k]]));
