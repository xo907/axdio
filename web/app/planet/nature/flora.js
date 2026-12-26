/* Axdio — The planet: all plants and loose rocks. Where they stand is worked out by rule (sow.js), the same for everybody;
   here they come and go with the player: cells of land hold them, lists are filled from the cells in view, each plant in the
   version that shows as much as one can see from there; trees too far for that are pictures (far.js).
   flora = new Flora(engine, solids); await flora.open(). */
import * as T from '/web/app/planet/lib/three.js';
import { R, toFace, fromFace } from '/web/app/planet/core/math.js';
import { toReal, toDrawn } from '/web/app/planet/core/warp.js';
import { KINDS } from '/web/app/planet/nature/species.js';
import { Pack, List, unpack } from '/web/app/planet/nature/models.js';
import { Land, trees, small, WOODS, MEADS } from '/web/app/planet/nature/sow.js';
import { Far } from '/web/app/planet/nature/far.js';
import { rock, rockDark, scans } from '/web/app/planet/nature/rock.js';
import { U } from '/web/app/planet/core/share.js';
import { FU, FADE, plant, plantDark, dressPlants, table, season } from '/web/app/planet/nature/look.js';
export const setSeason = season;
const { sqrt, tan, max, min, abs, PI, acos, cos, sin } = Math;
const GONE = 3, OLD = 1e5;                                 // no version: nothing, or a picture; a moment long past
/* One shape of one kind: its versions, fine to coarse, and who is drawn with which. */
class Model {
  constructor(flora, row, shape) { this.flora = flora; this.row = row; this.kind = KINDS[row]; this.shape = shape; this.lods = []; this.pack = null; this.n = 0; }
  // The next version to unpack (coarse ones first, so there's something soon); true when all are there.
  more() {
    const s = this.data; if (!s) return true; let i = s.lod.length - 1; while (i >= 0 && this.lods[i]) i--; if (i < 0) return true; const F = this.flora, k = this.kind, l = this.lods[i] = { parts: k.rock ? s.lod[i] : unpack(s.lod[i], this.pack.bytes) };
    l.seen = new List(l.parts, k.rock ? F.stone : F.mat, this.row, s.s ?? 1, { tint: s.t || 1, name: `${k.key} ${i}` }); if (k.rock) l.seen.mesh.matrixWorld.elements[4] = s.layer; l.seen.mesh.layers.set(2); F.group.add(l.seen.mesh); return i === 0;
  }
  // The version for shadows as coarse as asked, on layer 8 + i.
  shade(i) { const F = this.flora; this.dark ||= []; if (this.dark[i] !== undefined) return this.dark[i]; const at = min(this.data?.lod.length - 1, i + 1), l = this.lods[at]; if (!l) return null; const d = this.dark[i] = new List(l.parts, F.none, this.row, this.data.s ?? 1, { dark: this.kind.rock ? F.stoneDark : F.dark, name: `${this.kind.key} dark ${i}` }); d.mesh.layers.set(8 + i); F.group.add(d.mesh); return d; }
}
// How many metres of open view (no trees) lie in front of what one should see from afar.
const SEEN = { horn: 95, light: 70, drum: 80, carillon: 90, crescent: 70, chimes: 80, harpa: 50, harpb: 50, elder: 55, windmill: 65, mill: 35, observatory: 45, stage: 45, treehouse: 30, balloon: 40, arena: 35, volcano: 40 };
export class Flora {
  constructor(engine, solids) {
    this.e = engine; this.solids = solids; const q = this.q = engine.q; this.group = new T.Group(); this.group.name = 'flora'; this.group.matrixAutoUpdate = false; this.mat = plant(q); this.dark = plantDark(); this.stone = rock(q); this.stoneDark = rockDark(); this.none = new T.MeshBasicMaterial({ side: T.DoubleSide }); this.models = []; this.cells = new Set(); this.packs = new Map(); this.wait = []; this.stale = true; this.loading = 0; this.meads = new Map(); this.todo = []; this.at = new T.Vector3(); this.woods = []; this.eye = new T.Vector3(1e9, 0, 0); this.hard = new T.Vector3(); this.until = Infinity; this.sudden = true; this.look = new T.Quaternion();
    engine.light.all.forEach((l, i) => l.s.camera.layers.enable(8 + i)); this.far = new Far(this); engine.scene.add(this.group);
  }
  async open() {
    table(KINDS); const [w, built] = await Promise.all(['world/places.json', 'places/index.json'].map(u => this.e.assets.json(u).catch(() => ({})))), keep = [...Object.values(w.places || {}).map(p => [...p.d, p.kind === 'view' ? 2.5 : min(8, p.r * .55)]), ...(w.finds || []).map(p => [...p.d, 1.8])]; this.land = new Land(this.e.terrain, keep); this.land.lookouts(Object.entries(SEEN).filter(([k]) => w.places?.[k]).map(([k, far]) => [w.places[k].d, w.places[k].f, w.places[k].r + 5, w.places[k].r + far])); this.land.plant(Object.values(built));
    await Promise.all([dressPlants(this.e.assets, this.q.tex >= 1024 ? 1024 : 512), this.far.open()]); const d = new T.Vector3(); for (let f = 0; f < 6; f++) for (let y = 0; y < WOODS; y++) for (let x = 0; x < WOODS; x++) { fromFace(f, (x + .5) / WOODS * 2 - 1, (y + .5) / WOODS * 2 - 1, d); this.woods.push({ f, x, y, d: d.clone() }); } this.e.each.add(this); this.jump(); return this;
  }
  /* What's to be sown next: small things round the player, then woods, near ones first. */
  *next() { for (;;) { const m = this.todo.pop(); if (m) { if (this.meads.get(m.id) !== m) continue; const c = yield* small(this.land, m.f, m.x, m.y, Math.round(150 * min(1, this.q.flora))); if (c && this.meads.get(m.id) === m) m.cell = this.add(c, m); continue; } const w = this.woods.pop(); if (w) { const c = yield* trees(this.land, w.f, w.x, w.y); if (c) { this.add(c, w); this.far.add(c); } continue; } yield true; } }
  // For so many milliseconds; true when nothing's left.
  sow(ms) { const end = performance.now() + ms; this.gen ||= this.next(); do if (this.gen.next().value === true) return true; while (performance.now() < end); return false; }
  // Which small cells are wanted from here.
  around(c) {
    this.at.copy(c); const [f, a, b] = toFace(c, _q), m = R * PI / 2 / MEADS, far = this.q.small + m, k = Math.ceil(far / m * 1.3), i0 = Math.floor((a * .5 + .5) * MEADS), j0 = Math.floor((b * .5 + .5) * MEADS), want = [];
    for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { let g = f, x = i0 + i, y = j0 + j; fromFace(f, (x + .5) / MEADS * 2 - 1, (y + .5) / MEADS * 2 - 1, _d); const s = _d.angleTo(c) * R; if (s > far) continue; if (x < 0 || y < 0 || x >= MEADS || y >= MEADS) { const q = toFace(_d, _r); g = q[0]; x = min(MEADS - 1, Math.floor((q[1] * .5 + .5) * MEADS)); y = min(MEADS - 1, Math.floor((q[2] * .5 + .5) * MEADS)); } want.push([s, (g * MEADS + y) * MEADS + x, g, x, y]); }
    want.sort((p, q) => q[0] - p[0]); for (const [, id, g, x, y] of want) if (!this.meads.has(id)) { const o = { id, f: g, x, y }; this.meads.set(id, o); this.todo.push(o); } for (const [id, o] of this.meads) { fromFace(o.f, (o.x + .5) / MEADS * 2 - 1, (o.y + .5) / MEADS * 2 - 1, _d); if (_d.angleTo(c) * R > far + m * 1.5) { if (o.cell) this.drop(o.cell); this.meads.delete(id); } }
  }
  // The shapes of a kind; fetches its models the first time.
  model(row, shape) {
    const id = row * 8 + shape; let m = this.models[id]; if (m) return m; m = this.models[id] = new Model(this, row, shape); const f = m.kind.file || 'rock'; if (!this.packs.has(f)) { this.loading++; this.packs.set(f, (m.kind.rock ? scans(this.e.assets, this.q.tex >= 1024 ? 1024 : 512) : Pack.get(f)).catch(e => { console.warn('planet: plants', e.message); this.packs.delete(f); return null; }).finally(() => this.loading--)); }
    this.packs.get(f).then(p => { if (!p) return; m.pack = p; const all = m.kind.rock ? m.kind.rock.map(k => p[k]) : p.head[m.kind.key]; m.data = all?.[shape % all.length]; if (m.data) this.wait.push(m); }); return m;
  }
  // Somebody is suddenly somewhere else: what's near them comes first, and at once.
  jump(ms = 120) { this.woods.sort((a, b) => a.d.dot(this.e.c) - b.d.dot(this.e.c)); this.around(this.e.c); this.gen = null; this.sow(ms); this.stale = this.sudden = true; }       // the nearest last: taken from the end
  // Trunks and rocks near the player can be bumped into, and rocks stood on.
  firm(c) {
    this.hard.copy(c); _v.copy(c).multiplyScalar(R);
    for (const o of this.cells) { const far = o.p.distanceTo(_v) - o.r; if (far > 60 && o.solid) { for (const t of o.solid) this.solids.remove(t); o.solid = null; } else if (far < 36 && !o.solid && o.runs.every(([row], i) => !KINDS[row].rock || o.models[i].data)) this.harden(o); }
  }
  harden(cell) {
    const L = cell.solid = []; cell.runs.forEach(([row, , from, n], ri) => {
      const k = KINDS[row], rock = k.rock && cell.models[ri].data, H = cell.here; if (!k.trunk && !rock) return;
      for (let i = from; i < from + n; i++) {              // the same way round as in look.js
        const p = i * 4, s = H[p + 3], d = new T.Vector3(H[p], H[p + 1], H[p + 2]), h = d.length() - R, a = cell.how[i * 8] / 255 * 2 * PI; d.normalize(); const e = _x.set(0, 1, 0); if (abs(d.y) >= .9) e.set(1, 0, 0); e.cross(d).normalize(); const x = _y.crossVectors(d, e).multiplyScalar(sin(a)).addScaledVector(e, cos(a)), big = (v, m = v.length) => v.map((q, j) => (j < m ? q * s : q));
        L.push(this.solids.add({ d, f: new T.Vector3().crossVectors(x, d), h, shapes: rock ? rock.solid.map(o => (o.round ? { round: big(o.round), y: big(o.y) } : { box: big(o.box, 4), y: big(o.y) })) : [{ round: [0, 0, k.trunk * s], y: [-1, k.high * s * .55], top: false }] }));
      } });
  }
  /* A piece of land with what grows on it: { d: its middle, r: metres round, runs: [[row, shape, first, count] ...], here, how }. */
  add(c) { c.p = new T.Vector3(...c.d).multiplyScalar(R + (c.h || 0)); c.rise = sqrt(2 * (max(0, c.h || 0) + 30)); c.reach = max(...c.runs.map(([k]) => KINDS[k].lod.at(-1) * (KINDS[k].room ? 1.4 : 1))); const n = c.here.length / 4; c.ver = new Uint8Array(n).fill(GONE); c.was = new Uint8Array(n).fill(GONE); c.since = new Float32Array(n).fill(-OLD); c.models = c.runs.map(([k, s]) => this.model(k, s)); this.cells.add(c); this.stale = true; return c; }
  drop(c) { for (const t of c.solid || []) this.solids.remove(t); this.cells.delete(c); this.stale = true; }
  get busy() { return this.wait.length > 0 || this.loading > 0 || this.todo.length > 0 || this.woods.length > 0 || this.far.todo > 0 || this.until < Infinity; }
  // Time stands still (pictures of the world are taken like that): whatever was fading has done so.
  finish() { this.sudden = true; this.until = Infinity; for (const c of this.cells) if (c.live) { c.was.fill(GONE); c.since.fill(OLD); this.far.finish(c); } }
  frame(dt, e) {
    if (!dt) this.finish();
    if (this.at.distanceToSquared(e.c) * R * R > 16) this.around(e.c); this.sow(this.hurry || 1.2); this.far.take(this.hurry ? 14 : 2); const cam = e.camera, zoom = tan(cam.fov * PI / 360) / .5206 / this.q.flora, now = U.axTime.value; FU.flEye.value.copy(cam.position).addScaledVector(e.c, -R);
    if (this.solids && this.hard.distanceToSquared(e.c) * R * R > 25) this.firm(e.c);
    if (this.wait.length) { if (this.wait[0].more()) this.wait.shift(); this.stale = true; }
    if (this.stale || now > this.until || cam.position.distanceToSquared(this.eye) > 1 || abs(cam.quaternion.dot(this.look)) < .9994 || abs(zoom / this.zoom - 1) > .02) { this.zoom = zoom; this.eye.copy(cam.position); this.look.copy(cam.quaternion); this.until = Infinity; this.stale = false; this.fill(e, zoom, now); this.sudden = false; }
  }
  /* The version every plant of a cell shows in from here. One that changes does so in a blink (since: when it began); a bit of slack keeps it from going to and fro. */
  choose(c, eye, zoom, now) {
    const H = c.here, W = c.how, { ver, was, since } = c; for (let ri = 0; ri < c.runs.length; ri++) {
      const run = c.runs[ri], from = run[2], to = from + run[3], m = c.models[ri], k = m.kind, lod = k.lod, a = m.lods, first = a[0] ? 0 : a[1] ? 1 : a[2] ? 2 : GONE, thin = !k.room, z = zoom * zoom, l0 = lod[0] * lod[0], l1 = lod[1] * lod[1], l2 = lod[2] * lod[2];
      for (let i = from; i < to; i++) {
        const p = i * 4, x = H[p] - eye.x, y = H[p + 1] - eye.y, d = H[p + 2] - eye.z, s = H[p + 3], q = (x * x + y * y + d * d) * z / (s * s), f = thin ? .45 + W[i * 8 + 3] * .00216 : 1, e = l2 * f * f, had = ver[i]; let v = q < l0 ? 0 : q < l1 ? 1 : q < e ? 2 : GONE; if (v < had) { const w = q < l0 * .9 ? 0 : q < l1 * .9 ? 1 : q < e * .9 ? 2 : GONE; v = w < had ? w : had; } if (v < first) v = first;
        if (v === had) continue; was[i] = this.sudden ? GONE : had; ver[i] = v; since[i] = this.sudden ? OLD : now; if (k.room && (v === GONE || had === GONE)) this.far.turn(c, ri, i - from, v === GONE, this.sudden ? OLD : now); if (!this.sudden) this.until = now + FADE + .02;
      } }
  }
  // A cell that's too far for models now: all of its trees are pictures.
  rest(c) { c.live = false; c.runs.forEach(([row, , from, n], ri) => { for (let i = from; i < from + n; i++) if (c.ver[i] !== GONE) { c.ver[i] = c.was[i] = GONE; if (KINDS[row].room) this.far.turn(c, ri, i - from, true, OLD); } }); }
  // Fills the lists: who is in view and near enough, and who throws shadows into it.
  fill(e, zoom, now) {
    const cam = e.camera, eye = toReal(cam.position, _eye), rise = sqrt(2 * max(1, eye.length() - R)), bend = sqrt(U.axK.value), wide = e.light.all.length > 2 ? 210 : 0; this.far.n = 0; _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _f.setFromProjectionMatrix(_m); const maps = e.light.all;
    for (const m of this.models) if (m) { for (const l of m.lods) l?.seen.clear(); for (const d of m.dark || []) d?.clear(); }
    const L = e.sky.lamp; _up.set(0, 1, 0); if (abs(L.y) > .92) _up.set(1, 0, 0); _x.crossVectors(_up, L).normalize(); _y.crossVectors(L, _x); cam.getWorldDirection(_v); _v.addScaledVector(e.c, -_v.dot(e.c)); const flat = _v.length(); if (flat > 1e-4) _v.multiplyScalar(1 / flat);
    const tv = tan(cam.fov * PI / 360), side = cos(min(PI, Math.atan(tv * cam.aspect / max(.15, flat - tv * sqrt(max(0, 1 - flat * flat)))) + .1));       // how far to the sides the view reaches along the ground
    for (const c of this.cells) {
      const far = c.p.distanceTo(eye) - c.r, live = far * zoom < c.reach; if (!live && c.live) this.rest(c);
      if (!live) { if (!c.far || far * bend > rise + c.rise) continue; if (far > 230) { const q = c.p.dot(e.c); if (c.p.dot(_v) < sqrt(max(0, c.p.lengthSq() - q * q)) * side - c.r - 14) continue; } }       // over the horizon, or to the side
      c.live = live; if (live) this.choose(c, eye, zoom, now); _s.center.copy(c.p); _s.radius = c.r + 2 + max(0, far) * .07; const seen = _f.intersectsSphere(_s), H = c.here; if (c.far && (seen || far < wide)) this.far.put(c, now, far < wide); if (!live) continue;
      if (seen) for (let ri = 0; ri < c.runs.length; ri++) { const run = c.runs[ri], a = c.models[ri].lods, to = run[2] + run[3]; for (let i = run[2]; i < to; i++) { const v = c.ver[i], w = c.was[i], t = c.since[i], s = now - t; if (v !== GONE) a[v].seen.add(H, c.how, i, t); if (w !== GONE && s >= 0 && s < FADE) a[w].seen.add(H, c.how, i, -t); } }
      // Shadows: whoever stands in the way of the light, in view or not. Within a cell the ground's bend doesn't matter.
      for (let i = 0; i < 2 && i < maps.length; i++) {
        const r = maps[i].r, slide = r * .62 * min(1, flat * 1.4); toDrawn(c.p, _d); _d.sub(cam.position).addScaledVector(_v, -slide); const u = _d.dot(_x), v = _d.dot(_y), all = abs(u) < r - c.r && abs(v) < r - c.r; if (!all && (abs(u) > r + c.r || abs(v) > r + c.r)) continue;
        for (let ri = 0; ri < c.runs.length; ri++) { const run = c.runs[ri], k = KINDS[run[0]], w = k.high * .6 + 1.5; if (!k.room && (i ? k.high < .7 || maps.length < 3 : maps.length < 2)) continue; const D = c.models[ri].shade(i); if (!D) continue; for (let j = run[2], to = run[2] + run[3]; j < to; j++) { if (!all) { const p = j * 4; _p.set(H[p] - c.p.x, H[p + 1] - c.p.y, H[p + 2] - c.p.z); if (abs(u + _p.dot(_x)) > r + w * H[p + 3] || abs(v + _p.dot(_y)) > r + w * H[p + 3]) continue; } D.add(H, c.how, j); } }
      }
    }
    this.far.done(); let calls = 0, tris = 0; const done = l => { l.done(); if (l.n) { calls++; tris += l.n * l.tris; } }; for (const m of this.models) if (m) { for (const l of m.lods) if (l) done(l.seen); for (const d of m.dark || []) if (d) done(d); } this.stats = { calls, tris };
  }
  dispose() { this.e.each.delete(this); this.far.dispose(); for (const m of this.models) if (m) { for (const l of m.lods) l?.seen.dispose(); for (const d of m.dark || []) d?.dispose(); } this.group.removeFromParent(); for (const k of ['mat', 'dark', 'stone', 'stoneDark']) this[k].dispose(); this.none.dispose(); for (const k of ['flC', 'flN', 'flKind']) FU[k].value?.dispose(); for (const c of this.cells) for (const t of c.solid || []) this.solids.remove(t); }
}
const _eye = new T.Vector3(), _m = new T.Matrix4(), _f = new T.Frustum(), _s = new T.Sphere(), _up = new T.Vector3(), _x = new T.Vector3(), _y = new T.Vector3(), _v = new T.Vector3(), _d = new T.Vector3(), _p = new T.Vector3(), _q = [0, 0, 0], _r = [0, 0, 0];
