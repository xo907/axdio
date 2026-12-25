/* Axdio — The planet: all plants and loose rocks. Where they stand is worked out by rule in a worker (sow.js), the same for
   everybody; here they come and go with the player: cells of land hold them, lists are filled from the cells in view, each
   plant in the version that shows as much as one can see from there. flora = new Flora(engine, solids); await flora.open(). */
import * as T from '/web/app/planet/lib/three.js';
import { R, near, toFace, fromFace } from '/web/app/planet/core/math.js';
import { toReal, toDrawn } from '/web/app/planet/core/warp.js';
import { KINDS } from '/web/app/planet/nature/species.js';
import { Pack, List, unpack } from '/web/app/planet/nature/models.js';
import { Land, trees, small, WOODS, MEADS } from '/web/app/planet/nature/sow.js';
import { Far } from '/web/app/planet/nature/far.js';
import { rock, rockDark, scans } from '/web/app/planet/nature/rock.js';
import { FU, plant, plantDark, dressPlants, table, season } from '/web/app/planet/nature/look.js';
export const setSeason = season;
const { sqrt, tan, max, min, abs, PI, acos, cos, sin } = Math;
/* One shape of one kind: its versions, fine to coarse, and who is drawn with which. */
class Model {
  constructor(flora, row, shape) { this.flora = flora; this.row = row; this.kind = KINDS[row]; this.shape = shape; this.lods = []; this.pack = null; this.n = 0; }
  // The next version to unpack (coarse ones first, so there's something soon); true when all are there.
  more() {
    const s = this.data; if (!s) return true; let i = s.lod.length - 1; while (i >= 0 && this.lods[i]) i--; if (i < 0) return true; const F = this.flora, k = this.kind, l = this.lods[i] = { parts: k.rock ? s.lod[i] : unpack(s.lod[i], this.pack.bytes), from: 0, to: 0 };
    l.seen = new List(l.parts, k.rock ? F.stone : F.mat, this.row, s.s ?? s.layer, 0, 1, { name: `${k.key} ${i}` }); if (k.rock) l.seen.mesh.matrixWorld.elements[4] = s.layer; l.seen.mesh.layers.set(2); F.group.add(l.seen.mesh); this.range(); return i === 0;
  }
  range() { const d = this.kind.lod, n = this.lods.length; let was = 0; for (let i = 0; i < n; i++) { const l = this.lods[i]; if (!l) continue; l.from = was; l.to = was = d[i] ?? d.at(-1); const m = l.seen.mesh.matrixWorld.elements; m[2] = l.from; m[3] = l.to; } }
  // The version for shadows as coarse as asked, on layer 8 + i.
  shade(i) { const F = this.flora; this.dark ||= []; if (this.dark[i] !== undefined) return this.dark[i]; const at = min(this.data?.lod.length - 1, i + 1), l = this.lods[at]; if (!l) return null; const d = this.dark[i] = new List(l.parts, F.none, this.row, this.data.s ?? 1, 0, 1e9, { dark: this.kind.rock ? F.stoneDark : F.dark, name: `${this.kind.key} dark ${i}` }); d.mesh.layers.set(8 + i); F.group.add(d.mesh); return d; }
}
export class Flora {
  constructor(engine, solids) {
    this.e = engine; this.solids = solids; const q = this.q = engine.q; this.group = new T.Group(); this.group.name = 'flora'; this.group.matrixAutoUpdate = false; this.mat = plant(q); this.dark = plantDark(); this.stone = rock(q); this.stoneDark = rockDark(); this.none = new T.MeshBasicMaterial({ side: T.DoubleSide }); this.models = []; this.cells = new Set(); this.packs = new Map(); this.wait = []; this.stale = true; this.loading = 0; this.meads = new Map(); this.todo = []; this.at = new T.Vector3(); this.woods = []; this.eye = new T.Vector3(1e9, 0, 0); this.look = new T.Quaternion();
    engine.light.all.forEach((l, i) => l.s.camera.layers.enable(8 + i)); this.far = new Far(this); engine.scene.add(this.group);
  }
  async open() {
    table(KINDS); const index = await this.e.assets.json('places/index.json').catch(() => ({})), clear = Object.values(index).flatMap(p => (p.clear || []).map(([x, z, r]) => { const d = near(new T.Vector3(...p.d), new T.Vector3(...p.f), x, z); return [d.x, d.y, d.z, (r / R) ** 2]; })); this.land = new Land(this.e.terrain, clear);
    await Promise.all([dressPlants(this.e.assets, this.q.tex >= 1024 ? 1024 : 512), this.far.open()]); const d = new T.Vector3(); for (let f = 0; f < 6; f++) for (let y = 0; y < WOODS; y++) for (let x = 0; x < WOODS; x++) { fromFace(f, (x + .5) / WOODS * 2 - 1, (y + .5) / WOODS * 2 - 1, d); this.woods.push({ f, x, y, d: d.clone() }); } this.e.each.add(this); this.jump(); return this;       // the nearest last: taken from the end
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
  jump(ms = 120) { this.woods.sort((a, b) => a.d.dot(this.e.c) - b.d.dot(this.e.c)); this.around(this.e.c); this.gen = null; this.sow(ms); this.stale = true; }
  /* A piece of land with what grows on it: { d: its middle, r: metres round, runs: [[row, shape, first, count] ...], here, how }. */
  add(c) { c.p = new T.Vector3(...c.d).multiplyScalar(R + (c.h || 0)); c.reach = max(...c.runs.map(([k]) => KINDS[k].lod.at(-1) * 1.4)); c.models = c.runs.map(([k, s]) => this.model(k, s)); this.cells.add(c); this.stale = true; return c; }
  drop(c) { this.cells.delete(c); this.stale = true; }
  get busy() { return this.wait.length > 0 || this.loading > 0 || this.todo.length > 0 || this.woods.length > 0 || this.far.todo > 0; }
  frame(dt, e) {
    if (this.at.distanceToSquared(e.c) * R * R > 16) this.around(e.c); this.sow(this.hurry || 1.2); this.far.take(this.hurry ? 14 : 2); const cam = e.camera, zoom = tan(cam.fov * PI / 360) / .5206 / this.q.flora; FU.flEye.value.set(cam.position.x - e.c.x * R, cam.position.y - e.c.y * R, cam.position.z - e.c.z * R, zoom);
    if (this.wait.length && this.wait[0].more()) this.wait.shift(), this.stale = true; else if (this.wait.length) this.stale = true;
    if (this.stale || cam.position.distanceToSquared(this.eye) > 1 || abs(cam.quaternion.dot(this.look)) < .9994 || abs(zoom / this.zoom - 1) > .02) { this.zoom = zoom; this.eye.copy(cam.position); this.look.copy(cam.quaternion); this.fill(e, zoom); this.stale = false; }
  }
  // Who is in view, and near enough for which version.
  fill(e, zoom) {
    const cam = e.camera, eye = toReal(cam.position, _eye); _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _f.setFromProjectionMatrix(_m); const maps = e.light.all;
    for (const m of this.models) if (m) { for (const l of m.lods) l?.seen.clear(); for (const d of m.dark || []) d?.clear(); }
    const L = e.sky.lamp; _up.set(0, 1, 0); if (abs(L.y) > .92) _up.set(1, 0, 0); _x.crossVectors(_up, L).normalize(); _y.crossVectors(L, _x); cam.getWorldDirection(_v); _v.addScaledVector(e.c, -_v.dot(e.c)); const flat = _v.length(); if (flat > 1e-4) _v.multiplyScalar(1 / flat);
    for (const c of this.cells) {
      const far = c.p.distanceTo(eye) - c.r; if (far * zoom > c.reach) continue; _s.center.copy(c.p); _s.radius = c.r + 2 + max(0, far) * .07; const seen = _f.intersectsSphere(_s), H = c.here;
      if (seen) c.runs.forEach(([, , from, n], ri) => { const m = c.models[ri]; if (!m.lods.length) return; for (let i = from; i < from + n; i++) { const p = i * 4, x = H[p] - eye.x, y = H[p + 1] - eye.y, z = H[p + 2] - eye.z, d = sqrt(x * x + y * y + z * z), k = zoom / H[p + 3]; for (const l of m.lods) if (l && (d + 1.5) * k > l.from * .87 && (d - 1.5) * k < l.to) l.seen.add(H, c.how, i); } });
      // Shadows: whoever stands in the way of the light, in view or not.
      maps.forEach(({ r }, i) => { if (i > 1) return; toDrawn(c.p, _d); _d.sub(cam.position).addScaledVector(_v, -r * .62 * min(1, flat * 1.4)); if (abs(_d.dot(_x)) > r + c.r || abs(_d.dot(_y)) > r + c.r + 8) return; c.runs.forEach(([k, , from, n], ri) => { const m = c.models[ri], w = KINDS[k].high * .5, D = m.shade(i); if (!D) return; for (let j = from; j < from + n; j++) { const p = j * 4, s = H[p + 3]; toDrawn(_p.set(H[p], H[p + 1], H[p + 2]), _d); _d.sub(cam.position).addScaledVector(_v, -r * .62 * min(1, flat * 1.4)).addScaledVector(e.c, w * s); if (abs(_d.dot(_x)) < r + w * s * 1.2 + 1.5 && abs(_d.dot(_y)) < r + w * s * 1.2 + 1.5) D.add(H, c.how, j); } }); });
    }
    let calls = 0, tris = 0; for (const m of this.models) if (m) { for (const l of m.lods) if (l) { l.seen.done(); if (l.seen.n) { calls++; tris += l.seen.n * l.seen.tris; } } for (const d of m.dark || []) if (d) { d.done(); if (d.n) { calls++; tris += d.n * d.tris; } } } this.stats = { calls, tris };
  }
  dispose() { this.e.each.delete(this); this.far.dispose(); for (const m of this.models) if (m) { for (const l of m.lods) l?.seen.dispose(); for (const d of m.dark || []) d?.dispose(); } this.group.removeFromParent(); for (const k of ['mat', 'dark', 'stone', 'stoneDark']) this[k].dispose(); this.none.dispose(); for (const k of ['flC', 'flN', 'flKind']) FU[k].value?.dispose(); }
}
const _eye = new T.Vector3(), _m = new T.Matrix4(), _f = new T.Frustum(), _s = new T.Sphere(), _up = new T.Vector3(), _x = new T.Vector3(), _y = new T.Vector3(), _v = new T.Vector3(), _d = new T.Vector3(), _p = new T.Vector3(), _q = [0, 0, 0], _r = [0, 0, 0];
