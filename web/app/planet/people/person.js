/* Axdio — The planet: a person, ready to be put into a scene.
   const p = new Person(look, { level }); scene.add(p.group) — feet at 0, 0, 0, looking along +z. The bones are there at once (p.bones by
   name, p.rest where each is at rest), the shapes come from a worker: first a simple one, then the one for its level.
   p.wear(look) changes clothes without a gap, p.level(n) how fine it is (0 near, 1 middle, 2 far), p.face({ smile, open ... }) the
   face, p.update(dt, camera) once a frame. Shapes are shared by everyone who looks alike, and freed when nobody does. */
import * as T from '/web/app/planet/lib/three.js';
import { skeleton, headSize } from '/web/app/planet/people/rig.js';
import { skinMaterial, furMaterial, skinUniforms, strandTexture, STRANDS } from '/web/app/planet/people/paint.js';
import { clothMaterial, clothUniforms, hairMaterial, hairUniforms, tileTexture, TILE } from '/web/app/planet/people/cloth.js';
import { TILES } from '/web/app/planet/people/stuffs.js';
import { kindOf } from '/web/app/planet/people/kinds.js';
import { faceOf } from '/web/app/planet/people/faces.js';
import { SLOTS } from '/web/app/planet/people/maker.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
const { min, max, abs, exp, sin, PI, random, round } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x));

/* ---- The workshop: a worker or two, and what they've made ---- */
const made = new Map(), line = []; let workers = null, count = 0;
function shop() {
  if (workers) return; const n = (navigator.hardwareConcurrency || 4) > 4 ? 2 : 1; workers = []; ask({ tiles: 256 }, -1).then(r => { TILE.value = tileTexture(r.tiles); STRANDS.value = strandTexture(r.strands); }).catch(e => console.error(e));
  for (let i = 0; i < n; i++) { const w = new Worker(new URL('make.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' }), end = (how, x) => { const j = w.job; w.job = null; j?.[how](x); next(); }; w.onmessage = e => (e.data.error ? end('no', new Error(e.data.error)) : end('yes', e.data)); w.onerror = e => { w.dead = true; console.error('people: ' + (e.message || 'the worker did not start')); end('no', new Error('people: no worker')); }; workers.push(w); } next();
}
// The most urgent goes first (a small rank): whoever can't be seen at all yet, then me, then the others. What nobody waits for any more isn't made.
const ask = (what, rank = 0, still = null) => new Promise((yes, no) => { line.push({ id: ++count, what, rank, still, yes, no }); if (workers) next(); else shop(); });
function next() { for (const w of workers) { if (w.job || w.dead) continue; let best = null; for (let i = 0; i < line.length; i++) { const j = line[i]; if (j.still && !j.still()) { line.splice(i--, 1); j.no(null); } else if (!best || j.rank < best.rank) best = j; } if (!best) return; line.splice(line.indexOf(best), 1); w.job = best; w.postMessage({ id: best.id, ...best.what }); } }
// What a look's shapes depend on: everything but colours, patterns and the face that's drawn.
export const shapeOf = l => ({ kind: l.kind, build: l.build || {}, nose: l.nose,  hair: l.hair ? { id: l.hair.id } : null, mark: l.mark | 0, wear: Object.fromEntries(Object.entries(l.wear || {}).filter(([, v]) => v && v.id).map(([k, v]) => [k, { id: v.id }])) });
const sizes = { normal: [4, true], skinWeight: [4, true], color: [4, true], mat: [4, false], dye: [4, false], trim: [4, false], uv: [2, false], position: [3, false], skinIndex: [4, false], tone: [4, true], more: [4, true], comb: [4, true], strand: [4, true], grain: [4, true] };
function geometry(a, info, many) { const g = many ? new T.InstancedBufferGeometry() : new T.BufferGeometry(); for (const [k, v] of Object.entries(a)) if (k === 'index') g.setIndex(new T.BufferAttribute(v, 1)); else g.setAttribute(k, new T.BufferAttribute(v, ...sizes[k])); g.boundingSphere = new T.Sphere(new T.Vector3(0, info.height * .52, 0), info.height * .62 + .25); return g; }
function fetchShape(shape, level, rank) {
  const key = level + JSON.stringify(shape); let m = made.get(key); if (m) m.n++; else { m = { key, n: 1, late: 0 }; made.set(key, m); /* counted before it's asked for: a free worker looks at once whether anybody waits */ m.done = ask({ look: shape, level }, rank, () => m.n > 0).then(r => { m.info = r.info; m.geo = Object.fromEntries(Object.entries(r.groups).map(([k, a]) => [k, geometry(a, r.info, k === 'fur')])); return m; }, e => { made.delete(key); throw e; }); m.done.catch(() => {}); } return m;
}
// Fur is a light skin drawn again further and further out, all in one go: FUR.shells times close up, fewer from a few metres. 0: painted fur only (for slower computers); shells(n) changes it for everyone.
export const FUR = { shells: 16 }; export function shells(n) { FUR.shells = n; for (const p of all) p.hairy(); }
const all = new Set(), HIDES = ['skin', 'fur', 'wet', 'scales', 'enamel', 'moon', 'ghost', 'soft', 'vinyl'];
/* Where people are drawn: set by whoever has the renderer ({ r, scene, camera }). Then the first of each kind of material is made ready beside the game instead of holding a frame up. */
export const STAGE = { r: null, scene: null, camera: null }; const ready = new Map();
function prepare(k, o) { if (!STAGE.r?.compileAsync || !STAGE.scene) return null; let p = ready.get(k); if (!p) ready.set(k, p = Promise.race([STAGE.r.compileAsync(o, STAGE.camera, STAGE.scene).catch(() => {}), new Promise(f => setTimeout(f, 4000))]).then(() => { ready.set(k, null); p.over = true; })); return p.over ? null : p; }
const KEEP = 12;                                           // looks nobody wears any more that are kept, for those who change their mind
function release(m) { if (!m || --m.n > 0) return; m.late = performance.now(); const idle = [...made.values()].filter(x => x.n <= 0); if (idle.length > KEEP) { idle.sort((a, b) => a.late - b.late); for (const x of idle.slice(0, idle.length - KEEP)) { made.delete(x.key); x.done.then(() => { for (const g of Object.values(x.geo)) g.dispose(); }, () => {}); } } }

const REST = { smile: .5, open: 0, purse: 0, skew: .03, teeth: 1, tongue: 1, wide: 0, grin: 0, blinkL: 0, blinkR: 0, lookX: 0, lookY: 0, squint: 0, widen: 0, droop: 0, arc: -.42, browIn: 0, browUp: 0, browL: 0, browR: 0, cheeks: 0, puff: 0 };
export class Person {
  constructor(look, { level = 0 } = {}) {
    this.group = new T.Group(); this.look = null; this.want = level; this.first = level === 0; this.now = null; this.waits = []; this.held = []; this.away = 0; this.uSkin = skinUniforms(); this.uCloth = clothUniforms(); this.uHair = hairUniforms();
    this.mats = { skin: skinMaterial(this.uSkin), wear: clothMaterial(TILES, this.uCloth), glass: clothMaterial(TILES, this.uCloth, { glass: true }), hair: hairMaterial(this.uHair), far: clothMaterial(TILES, { ...this.uSkin, ...this.uCloth }, { far: true }), fur: furMaterial(this.uSkin) }; for (const k in this.mats) this.mats[k].userData.key = k; all.add(this); this.mood = { ...REST }; this.f = { ...REST }; this.t = random() * 9; this.next = 1 + random() * 3; this.wear(look);
  }
  // Puts on a look; resolves when it's there.
  wear(look) {
    const was = this.shape && JSON.stringify([this.shape.kind, this.shape.build, this.shape.wear]); this.look = look; this.shape = shapeOf(look); this.kind = kindOf(look); this.k = headSize(look.build) * (this.kind.headK || 1);
    if (JSON.stringify([this.shape.kind, this.shape.build, this.shape.wear]) !== was) { const s = skeleton(look.build, this.kind.joints ? this.kind.joints(look.build || {}, look, this.k) : {}); this.nextRig = s; if (!this.rig) this.setRig(s); } return this.ready = this.load(this.want);
  }
  setRig(s) { if (this.rig) { for (const b of s.bones) { const o = this.rig.by[b.name]; if (o) b.quaternion.copy(o.quaternion); } this.group.remove(this.rig.bones[0]); this.rig.skeleton.dispose(); } this.rig = s; this.bones = s.by; this.rest = s.rest; this.group.add(s.bones[0]); this.height = s.rest.head.y + .52 * this.k; }
  level(n) { if (n === this.want) return this.ready; this.want = n; return this.ready = this.load(n); }
  // The simple shape is always there: it's what one sees first and from far away, and close up it casts the shadow.
  async load(level) {
    const no = this.turnNo = (this.turnNo || 0) + 1, shape = this.shape, rig = this.nextRig, late = () => this.turnNo !== no || this.gone; for (const m of this.waits) release(m); this.waits = []; const far = fetchShape(shape, 2, this.now ? 1 : 0), fine = level < 2 ? fetchShape(shape, level, this.first ? .5 : 2 - level * .5) : null; this.waits = fine ? [far, fine] : [far];
    try { await far.done; if (late()) return; if (!fine || !this.now) { await this.show(far, far, rig, late); if (!fine || late()) return; } await fine.done; if (!late()) await this.show(fine, far, rig, late); } catch (e) { if (e) console.error(e); }
  }
  async show(m, far, rig, late) {
    const list = Object.entries(m.geo).map(([k, g]) => this.mesh(k, g, m)), cast = m === far ? null : this.mesh('wear', far.geo.wear, far); this.paint(m.info);
    if (STAGE.r) { const wait = list.map(o => prepare(o.material.userData.key, o)).filter(Boolean); if (wait.length) { await Promise.all(wait); if (late()) return; } }
    if (rig && rig !== this.rig) this.setRig(rig); m.n++; far.n++; for (const x of this.held) release(x); this.held = [m, far]; this.now = m; for (const o of this.meshes || []) this.group.remove(o); const I = m.info; this.uSkin.uHead.value.set(...I.head); this.uCloth.uChest.value.set(I.chest[0], I.chest[1], 0, 0); this.height = I.height;
    this.meshes = list; if (cast) { cast.name = 'shade'; cast.layers.set(1); cast.receiveShadow = false; this.meshes = [...list, cast]; } for (const o of this.meshes) { o.castShadow = o === cast || m === far; o.bind(this.rig.skeleton, _one); this.group.add(o); } this.hairy();
  }
  mesh(k, g, m) { const o = new T.SkinnedMesh(g, this.mats[m.info.far ? 'far' : k]); o.name = k; o.receiveShadow = true; o.boundingSphere = g.boundingSphere; if (k === 'fur') o.onBeforeRender = () => { g.instanceCount = this.uSkin.uFur.value.y; }; return o; }
  hairy() { const o = this.meshes?.find(m => m.name === 'fur'), on = !!o && FUR.shells > 0, n = on ? max(4, round(FUR.shells * clamp(1.25 - this.away * .11, .35))) : 1; if (o) o.visible = on; this.uSkin.uFur.value.set((this.kind.fur || 0) * 1.4, n, 11, on ? 1 : 0); }
  // Colours and everything drawn: only numbers, so it's there in the next picture.
  paint(info) {
    const l = this.look, u = this.uSkin, K = this.kind, D = this.uCloth.uDye.value, P = this.uCloth.uPat.value, own = K.coats?.[0] || ['#e9b699'], skin = l.skin || l.fur || own, F = faceOf(l, K);
    for (let i = 0; i < 5; i++) { u.uSkin.value[i].set(skin[i] || own[i] || skin[0]); D[17 * 3 + i].copy(u.uSkin.value[i]); } for (const k in F.set) u[k].value.set(...F.set[k]); for (const k in F.colour) if (F.colour[k]) u[k].value.set(F.colour[k]); Object.assign(this.mood, F.rest);
    const H = this.uHair, h = l.hair?.c || ['#3a241a']; H.uHairB.value.set(h[0]); H.uHairA.value.set(h[1] || h[0]); if (!h[1]) H.uHairA.value.multiplyScalar(.45); H.uHairC.value.set(h[2] || h[0]); H.uHairK.value.set(l.hair?.fade ?? .5, h[2] ? .22 : 0, 0, 0); u.uBrowK.value.set(l.brows?.c || h[0]); if (!l.brows?.c) u.uBrowK.value.multiplyScalar(.62);
    u.uHide.value.x = max(0, HIDES.indexOf(K.fur ? 'fur' : K.hide || 'skin')); if (K.glow) { _c.set(K.glow[0]); u.uGlow.value.set(_c.r, _c.g, _c.b, K.glow[1]); } else u.uGlow.value.w = 0; const e = l.eyes || {}, mine = K.eyes?.c || '#6aa8bf'; [e.c || mine, e.c2 || e.c || mine].forEach((c, i) => { u.uIrisC.value[i * 2].set(c); u.uIrisC.value[i * 2 + 1].set(c).multiplyScalar(.28); });
    SLOTS.forEach((s, i) => { if (i > 16) return; const w = s === 'hair' ? { c: [h[0], h[0], h[2] || h[0]] } : l.wear?.[s], cs = w?.c || ['#8a8f98']; for (let j = 0; j < 3; j++) D[i * 3 + j].set(cs[j] || cs[0]); P[i].set(w?.p || 0, w?.s || 1, 0, 0); });
  }
  face(o) { Object.assign(this.mood, o); }
  update(dt, camera) {
    if (camera && this.kind.fur && this.want === 0 && (this.look2 = (this.look2 || 0) - dt) < 0) { this.look2 = .3; const d = toDrawn(this.group.position, _v).distanceTo(camera.position); if (abs(d - this.away) > .5) { this.away = d; this.hairy(); } }
    const f = this.f, m = this.mood, u = this.uSkin, k = 1 - exp(-dt * 14); for (const n in m) f[n] += (m[n] - f[n]) * (n.startsWith('look') || n.startsWith('blink') ? 1 - exp(-dt * 26) : k);
    this.t += dt; this.next -= dt; let bl = 0; if (this.next < 0) { const q = -this.next / .16; bl = q < 1 ? sin(q * PI) : 0; if (q >= 1) this.next = 1.4 + random() * 4.2; }
    u.uLook.value.set(f.lookX, f.lookY, clamp(max(f.blinkL, bl)), clamp(max(f.blinkR, bl))); u.uLids.value.set(f.droop, f.squint, f.arc, f.widen); u.uMouthC.value.set(f.smile, max(0, f.open), f.purse, f.skew); u.uMouthD.value.set(f.teeth, f.tongue, f.wide, f.grin); u.uBrowC.value.set(f.browUp, f.browIn, f.browL, f.browR); u.uCheekB.value.set(f.cheeks, f.puff, 0, 0);
  }
  dispose() { all.delete(this); this.gone = true; this.turnNo = -1; for (const m of [...this.waits, ...this.held]) release(m); this.waits = []; this.held = []; this.now = null; for (const o of this.meshes || []) this.group.remove(o); for (const m of Object.values(this.mats)) m.dispose(); this.rig.skeleton.dispose(); this.group.removeFromParent(); }
}
const _one = new T.Matrix4(), _c = new T.Color(), _v = new T.Vector3();
