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
const { min, max, abs, exp, sin, PI, random } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x));

/* ---- The workshop: a worker or two, and what they've made ---- */
const waiting = new Map(), made = new Map(); let workers = null, count = 0, turn = 0;
function shop() {
  if (workers) return workers; const n = (navigator.hardwareConcurrency || 4) > 4 ? 2 : 1;
  workers = Array.from({ length: n }, () => { const w = new Worker(new URL('make.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' }); w.onmessage = e => { const j = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.error) j.no(new Error(e.data.error)); else j.yes(e.data); }; w.onerror = e => { console.error('people: ' + (e.message || 'the worker did not start')); }; return w; });
  ask({ tiles: 256 }, 0).then(r => { TILE.value = tileTexture(r.tiles); STRANDS.value = strandTexture(r.strands); }).catch(e => console.error(e)); return workers;
}
const ask = (what, n) => new Promise((yes, no) => { const id = ++count; waiting.set(id, { yes, no }); const w = shop(); w[(n ?? turn++) % w.length].postMessage({ id, ...what }); });
// What a look's shapes depend on: everything but colours, patterns and the face that's drawn.
export const shapeOf = l => ({ kind: l.kind, build: l.build || {}, nose: l.nose,  hair: l.hair ? { id: l.hair.id } : null, mark: l.mark | 0, wear: Object.fromEntries(Object.entries(l.wear || {}).filter(([, v]) => v && v.id).map(([k, v]) => [k, { id: v.id }])) });
const sizes = { normal: [4, true], skinWeight: [4, true], color: [4, true], mat: [4, false], dye: [4, false], trim: [4, false], uv: [2, false], position: [3, false], skinIndex: [4, false], tone: [4, true], more: [4, true], comb: [4, true], strand: [4, true], grain: [4, true] };
function geometry(a, info) { const g = new T.BufferGeometry(); for (const [k, v] of Object.entries(a)) if (k === 'index') g.setIndex(new T.BufferAttribute(v, 1)); else g.setAttribute(k, new T.BufferAttribute(v, ...sizes[k])); g.boundingSphere = new T.Sphere(new T.Vector3(0, info.height * .52, 0), info.height * .62 + .25); return g; }
function fetchShape(shape, level) {
  const key = level + JSON.stringify(shape); let m = made.get(key); if (!m) { m = { key, n: 0, late: 0, done: ask({ look: shape, level }).then(r => { m.info = r.info; m.geo = Object.fromEntries(Object.entries(r.groups).map(([k, a]) => [k, geometry(a, r.info)])); return m; }) }; made.set(key, m); } m.n++; return m;
}
// Fur is the skin drawn again further and further out: the same buffers, FUR.shells times. 0: painted fur only (for slower computers); shells(n) changes it for everyone.
export const FUR = { shells: 18 }; export function shells(n) { FUR.shells = n; for (const m of made.values()) if (m.geo?.fur && n) m.geo.fur.instanceCount = n; for (const p of all) p.hairy(); }
const all = new Set(), HIDES = ['skin', 'fur', 'wet', 'scales', 'enamel', 'moon', 'ghost', 'soft', 'vinyl'];
function furOf(m) { if (m.geo.fur || !m.geo.skin) return m.geo.fur; const s = m.geo.skin, g = m.geo.fur = new T.InstancedBufferGeometry(); g.setIndex(s.index); for (const k in s.attributes) g.setAttribute(k, s.attributes[k]); g.instanceCount = FUR.shells || 1; g.boundingSphere = s.boundingSphere; return g; }
const KEEP = 12;                                           // looks nobody wears any more that are kept, for those who change their mind
function release(m) { if (!m || --m.n > 0) return; m.late = performance.now(); const idle = [...made.values()].filter(x => x.n <= 0); if (idle.length > KEEP) { idle.sort((a, b) => a.late - b.late); for (const x of idle.slice(0, idle.length - KEEP)) { made.delete(x.key); x.done.then(() => { for (const g of Object.values(x.geo)) g.dispose(); }, () => {}); } } }

const REST = { smile: .5, open: 0, purse: 0, skew: .03, teeth: 1, tongue: 1, wide: 0, grin: 0, blinkL: 0, blinkR: 0, lookX: 0, lookY: 0, squint: 0, widen: 0, droop: 0, arc: -.42, browIn: 0, browUp: 0, browL: 0, browR: 0, cheeks: 0, puff: 0 };
export class Person {
  constructor(look, { level = 0 } = {}) {
    this.group = new T.Group(); this.look = null; this.want = level; this.now = null; this.uSkin = skinUniforms(); this.uCloth = clothUniforms(); this.uHair = hairUniforms();
    this.mats = { skin: skinMaterial(this.uSkin), wear: clothMaterial(TILES, this.uCloth), glass: clothMaterial(TILES, this.uCloth, { glass: true }), hair: hairMaterial(this.uHair), far: clothMaterial(TILES, { ...this.uSkin, ...this.uCloth }, { far: true }), fur: furMaterial(this.uSkin) }; all.add(this); this.mood = { ...REST }; this.f = { ...REST }; this.t = random() * 9; this.next = 1 + random() * 3; this.wear(look);
  }
  // Puts on a look; resolves when it's there.
  wear(look) {
    const was = this.shape && JSON.stringify([this.shape.kind, this.shape.build, this.shape.wear]); this.look = look; this.shape = shapeOf(look); this.kind = kindOf(look); this.k = headSize(look.build) * (this.kind.headK || 1);
    if (JSON.stringify([this.shape.kind, this.shape.build, this.shape.wear]) !== was) { const s = skeleton(look.build, this.kind.joints ? this.kind.joints(look.build || {}, look, this.k) : {}); this.nextRig = s; if (!this.rig) this.setRig(s); } return this.ready = this.load(this.want);
  }
  setRig(s) { if (this.rig) { for (const b of s.bones) { const o = this.rig.by[b.name]; if (o) b.quaternion.copy(o.quaternion); } this.group.remove(this.rig.bones[0]); this.rig.skeleton.dispose(); } this.rig = s; this.bones = s.by; this.rest = s.rest; this.group.add(s.bones[0]); this.height = s.rest.head.y + .52 * this.k; }
  level(n) { if (n === this.want) return this.ready; this.want = n; return this.ready = this.load(n); }
  async load(level) {
    const turnNo = this.turnNo = (this.turnNo || 0) + 1, shape = this.shape, rig = this.nextRig; if (!this.now && level < 2) { const far = fetchShape(shape, 2); far.done.then(() => { if (this.turnNo === turnNo && !this.now) this.show(far, rig); else release(far); }, () => {}); }
    const m = fetchShape(shape, level); await m.done; if (this.turnNo !== turnNo || this.gone) { release(m); return; } this.show(m, rig);
  }
  show(m, rig) {
    if (rig && rig !== this.rig) this.setRig(rig); release(this.now); this.now = m; for (const o of this.meshes || []) this.group.remove(o); const I = m.info; this.uSkin.uHead.value.set(...I.head); this.uCloth.uChest.value.set(I.chest[0], I.chest[1], 0, 0); this.height = I.height; this.paint();
    if (this.kind.fur && this.want === 0 && !m.info.far) furOf(m); this.meshes = Object.entries(m.geo).map(([k, g]) => { const o = new T.SkinnedMesh(g, this.mats[m.info.far ? 'far' : k]); o.name = k; o.castShadow = k !== 'glass' && k !== 'fur'; o.receiveShadow = true; o.boundingSphere = g.boundingSphere; o.bind(this.rig.skeleton, _one); this.group.add(o); return o; }); this.hairy();
  }
  hairy() { const o = this.meshes?.find(m => m.name === 'fur'), on = !!o && FUR.shells > 0; if (o) o.visible = on; this.uSkin.uFur.value.set((this.kind.fur || 0) * 1.4, FUR.shells || 1, 11, on ? 1 : 0); }
  // Colours and everything drawn: only numbers, so it's there in the next picture.
  paint() {
    const l = this.look, u = this.uSkin, K = this.kind, D = this.uCloth.uDye.value, P = this.uCloth.uPat.value, own = K.coats?.[0] || ['#e9b699'], skin = l.skin || l.fur || own, F = faceOf(l, K);
    for (let i = 0; i < 5; i++) { u.uSkin.value[i].set(skin[i] || own[i] || skin[0]); D[17 * 3 + i].copy(u.uSkin.value[i]); } for (const k in F.set) u[k].value.set(...F.set[k]); for (const k in F.colour) if (F.colour[k]) u[k].value.set(F.colour[k]); Object.assign(this.mood, F.rest);
    const H = this.uHair, h = l.hair?.c || ['#3a241a']; H.uHairB.value.set(h[0]); H.uHairA.value.set(h[1] || h[0]); if (!h[1]) H.uHairA.value.multiplyScalar(.45); H.uHairC.value.set(h[2] || h[0]); H.uHairK.value.set(l.hair?.fade ?? .5, h[2] ? .22 : 0, 0, 0); u.uBrowK.value.set(l.brows?.c || h[0]); if (!l.brows?.c) u.uBrowK.value.multiplyScalar(.62);
    u.uHide.value.x = max(0, HIDES.indexOf(K.fur ? 'fur' : K.hide || 'skin')); if (K.glow) { _c.set(K.glow[0]); u.uGlow.value.set(_c.r, _c.g, _c.b, K.glow[1]); } else u.uGlow.value.w = 0; const e = l.eyes || {}, mine = K.eyes?.c || '#6aa8bf'; [e.c || mine, e.c2 || e.c || mine].forEach((c, i) => { u.uIrisC.value[i * 2].set(c); u.uIrisC.value[i * 2 + 1].set(c).multiplyScalar(.28); });
    SLOTS.forEach((s, i) => { if (i > 16) return; const w = s === 'hair' ? { c: [h[0], h[0], h[2] || h[0]] } : l.wear?.[s], cs = w?.c || ['#8a8f98']; for (let j = 0; j < 3; j++) D[i * 3 + j].set(cs[j] || cs[0]); P[i].set(w?.p || 0, w?.s || 1, 0, 0); });
  }
  face(o) { Object.assign(this.mood, o); }
  update(dt) {
    const f = this.f, m = this.mood, u = this.uSkin, k = 1 - exp(-dt * 14); for (const n in m) f[n] += (m[n] - f[n]) * (n.startsWith('look') || n.startsWith('blink') ? 1 - exp(-dt * 26) : k);
    this.t += dt; this.next -= dt; let bl = 0; if (this.next < 0) { const q = -this.next / .16; bl = q < 1 ? sin(q * PI) : 0; if (q >= 1) this.next = 1.4 + random() * 4.2; }
    u.uLook.value.set(f.lookX, f.lookY, clamp(max(f.blinkL, bl)), clamp(max(f.blinkR, bl))); u.uLids.value.set(f.droop, f.squint, f.arc, f.widen); u.uMouthC.value.set(f.smile, max(0, f.open), f.purse, f.skew); u.uMouthD.value.set(f.teeth, f.tongue, f.wide, f.grin); u.uBrowC.value.set(f.browUp, f.browIn, f.browL, f.browR); u.uCheekB.value.set(f.cheeks, f.puff, 0, 0);
  }
  dispose() { all.delete(this); this.gone = true; this.turnNo = -1; release(this.now); this.now = null; for (const o of this.meshes || []) this.group.remove(o); for (const m of Object.values(this.mats)) m.dispose(); this.rig.skeleton.dispose(); this.group.removeFromParent(); }
}
const _one = new T.Matrix4(), _c = new T.Color();
