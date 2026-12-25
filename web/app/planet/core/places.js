/* Axdio — The planet: everything people built. Made beforehand by tools/planet/build and packed; here it's fetched when
   someone comes near, drawn in as much detail as one can see from where one stands, and taken away again. From afar one
   sees the simplest version of all of it (assets/far.bin), so landmarks are always there. */
import * as T from '/web/app/planet/lib/three.js';
import { R, near, place, angle } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
import { stuff } from '/web/app/planet/core/stuff.js';
import { url } from '/web/app/planet/core/assets.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
const D = T.MeshoptDecoder, _v = new T.Vector3(), _m = new T.Matrix4();
/* Where something at [x, y, z, turn] of a place really is: { d, f, h }. */
export function spotAt(p, [x, y, z, t = 0]) { const d = near(p.d, p.f, x, z, new T.Vector3()), f = p.f.clone().addScaledVector(d, -p.f.dot(d)).normalize(), l = new T.Vector3().crossVectors(d, f); return { d, f: f.multiplyScalar(Math.cos(t)).addScaledVector(l, Math.sin(t)), h: p.h + y }; }
function open(buf) { const v = new DataView(buf); if (v.getUint32(0, true) !== 0x31505841) throw new Error('not a place'); return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, v.getUint32(4, true)))), bytes: new Uint8Array(buf, v.getUint32(8, true)) }; }
// One version of a mesh, unpacked when it's first needed.
function unpack(l, bytes, r, s) {
  const g = new T.BufferGeometry(), verts = ([at, len, n, stride], Type, parts, name) => { const out = new Uint8Array(n * stride); D.decodeVertexBuffer(out, n, stride, bytes.subarray(at, at + len)); g.setAttribute(name, new T.BufferAttribute(new Type(out.buffer), parts, true)); }; verts(l.p, Int16Array, 4, 'position'); verts(l.n, Int8Array, 4, 'normal'); verts(l.u, Int16Array, 2, 'uv'); verts(l.t, Uint8Array, 4, 'tint'); verts(l.m, Uint8Array, 4, 'mat');
  const [at, len, n, wide] = l.i, ix = new Uint8Array(n * wide); D.decodeIndexBuffer(ix, n, wide, bytes.subarray(at, at + len)); g.setIndex(new T.BufferAttribute(wide === 4 ? new Uint32Array(ix.buffer) : new Uint16Array(ix.buffer), 1)); g.boundingSphere = new T.Sphere(new T.Vector3(), r / s); return g;
}
class Piece extends T.Mesh {
  constructor(c, bytes, mat, q) { super(Piece.none, mat); this.c = c; this.bytes = bytes; this.at = -1; this.geo = []; this.position.fromArray(c.o); if (q) this.quaternion.fromArray(q); this.scale.setScalar(c.s); this.castShadow = this.receiveShadow = true; if (c.k) this.layers.set(2); this.updateMatrix(); this.matrixAutoUpdate = false; this.top = this.position.length() - R + c.r; }
  // e: how many metres off is too little to see.
  pick(e) { const l = this.c.lod; let i = l.length - 1; while (i > 0 && l[i].e > e) i--; if (i === this.at) return; this.at = i; this.geometry = this.geo[i] ||= unpack(l[i], this.bytes, this.c.r, this.c.s); }
  dispose() { for (const g of this.geo) g?.dispose(); }
}
Piece.none = new T.BufferGeometry();
export class Places {
  constructor(e, solids) { this.e = e; this.solids = solids; this.group = new T.Group(); this.group.name = 'places'; this.group.matrixWorldAutoUpdate = true; this.mat = stuff({ packed: true, fine: e.q.tex >= 1024 }); this.all = {}; this.seats = new Set(); this.spots = new Set(); this.wait = 0; this.live = null; e.scene.add(this.group); }
  /* The list of places and how they look from afar. live(key, place) is asked for a place's own code when it's there. */
  async open(live) {
    this.live = live; await D.ready; const [index, far] = await Promise.all([this.e.assets.json('places/index.json'), fetch(url('far.bin')).then(r => r.ok ? r.arrayBuffer() : null)]); const f = far && open(far);
    for (const [key, p] of Object.entries(index)) { const a = this.all[key] = { key, d: new T.Vector3(...p.d), f: new T.Vector3(...p.f), h: p.h, far: p.far, clear: p.clear, hasLive: !!p.live, state: 0, seats: [], spots: [], lamps: [], solids: [], parts: {}, marks: {}, pieces: [] }; a.coarse = (f?.head[key]?.chunks || []).map(c => new Piece(c, f.bytes, this.mat, f.head[key].q)); if (a.coarse.length) this.group.add(...a.coarse); } return this;
  }
  async fetch(a) {
    a.state = 1; try { const r = await fetch(url(`places/${a.key}.bin`)); if (!r.ok) throw new Error(a.key + ': ' + r.status); const { head: h, bytes } = open(await r.arrayBuffer()); if (a.state !== 1) return;
      a.pieces = h.chunks.map(c => new Piece(c, bytes, this.mat, h.q)); a.marks = Object.fromEntries(Object.entries(h.marks).map(([k, m]) => [k, spotAt(a, m)]));
      for (const [name, p] of Object.entries(h.parts)) { const g = new T.Group(), s = spotAt(a, p.at); g.name = name; place(_m, s.d, s.f, s.h); _m.decompose(g.position, g.quaternion, g.scale); g.home = { ...s, p: g.position.clone(), q: g.quaternion.clone() }; if (p.mesh) { const m = new Piece(p.mesh, bytes, this.mat); g.add(m); g.piece = m; } a.parts[name] = g; }
      if (this.solids) for (const s of h.solids) { const b = s.box || s.ramp || s.round, w = spotAt(a, [b[0], 0, b[1], s.round ? 0 : b[4]]), { box, ramp, round, ...more } = s; a.solids.push(this.solids.add({ d: w.d, f: w.f, h: a.h, place: a, shapes: [{ ...more, ...(box ? { box: [0, 0, b[2], b[3], 0] } : ramp ? { ramp: [0, 0, b[2], b[3], 0] } : { round: [0, 0, b[2]] }) }] })); }
      for (const s of h.seats) { const q = { ...spotAt(a, s.at), kind: s.kind, place: a, id: `${a.key}.${a.seats.length}` }; a.seats.push(q); this.seats.add(q); } for (const s of h.spots) { const q = { ...spotAt(a, s.at), r: s.r, say: s.say, id: s.id, place: a }; a.spots.push(q); this.spots.add(q); }
      for (const l of h.lamps) { const s = spotAt(a, l.at); a.lamps.push(this.e.lamps.add({ ...l, p: s.d.multiplyScalar(R + s.h) })); } if (h.signs.length) a.pieces.push(signs(a, h.signs));
      this.group.add(...a.pieces, ...Object.values(a.parts)); if (a.coarse.length) this.group.remove(...a.coarse); a.state = 2; if (a.hasLive && this.live) a.code = await this.live(a.key, a);
    } catch (err) { console.warn('planet:', err.message || err); if (a.state === 1) { a.state = 0; a.not = performance.now() + 8000; } }
  }
  drop(a) { a.code?.gone?.(); a.code = null; for (const s of a.solids) this.solids?.remove(s); for (const s of a.seats) this.seats.delete(s); for (const s of a.spots) this.spots.delete(s); for (const l of a.lamps) this.e.lamps.remove(l); this.group.remove(...a.pieces, ...Object.values(a.parts)); for (const p of a.pieces) p.dispose(); for (const g of Object.values(a.parts)) g.piece?.dispose(); a.solids = []; a.seats = []; a.spots = []; a.lamps = []; a.pieces = []; a.parts = {}; if (a.coarse.length) this.group.add(...a.coarse); a.state = 0; }
  // Is it below the horizon? For something r metres round p whose top is so high.
  frame(dt, e) {
    const c = e.c, reach = 190 * Math.sqrt(e.q.flora), now = performance.now(); if ((this.wait -= dt) <= 0) { this.wait = .4; let busy = 0; for (const a of Object.values(this.all)) if (a.state === 1) busy++; for (const a of Object.values(this.all).map(a => [angle(a.d, c) * R - a.far, a]).sort((x, y) => x[0] - y[0])) { const [far, p] = a; if (far < reach && !p.state && busy < 2 && !(p.not > now)) { busy++; this.fetch(p); } else if (far > reach + 70 && p.state === 2) this.drop(p); } }
    const eye = e.camera.position, K = U.axK.value || 1 / R, Rd = 1 / K, up = Math.max(.5, eye.length() - R), hz = Math.acos(Rd / (Rd + up)), off = 1.25 / (e.post.h / 2 / Math.tan(e.camera.fov * Math.PI / 360)) / Math.sqrt(e.q.flora), small = e.q.small;
    const show = (m, inside) => { const p = m.position, l = p.length(), s = Math.acos(Math.min(1, (p.x * c.x + p.y * c.y + p.z * c.z) / l)) * R; if ((s - m.c.r) * K > hz + Math.acos(Rd / (Rd + Math.max(m.top, 0) + 1))) { m.visible = false; return; } const far = Math.max(.5, toDrawn(p, _v).distanceTo(eye) - m.c.r); m.visible = !m.c.k || far < (m.c.k === 'i' ? 26 : small); if (m.visible) m.pick(far * off); };
    for (const a of Object.values(this.all)) { if (a.state === 2) { for (const m of a.pieces) if (m.c) show(m); else { const s = angle(a.d, c) * R; m.visible = s < a.far + 60; } for (const g of Object.values(a.parts)) if (g.piece) { const far = toDrawn(g.position, _v).distanceTo(eye) - g.piece.c.r; g.piece.pick(Math.max(.5, far) * off); g.visible = !g.hide && far < 900; } a.code?.frame?.(dt, e); } else for (const m of a.coarse) show(m); }
  }
  dispose() { for (const a of Object.values(this.all)) { if (a.state === 2) this.drop(a); a.state = 3; for (const m of a.coarse) m.dispose(); } this.mat.dispose(); this.group.removeFromParent(); }
}
/* All writing of a place on one picture, one draw call. */
const FONT = { round: '"SF Pro Rounded", ui-rounded, "Nunito", "Varela Round", "Quicksand", system-ui, sans-serif', script: '"Snell Roundhand", "Segoe Script", "Brush Script MT", cursive' };
function signs(a, list) {
  const PX = 160, W = 1024, cv = document.createElement('canvas'); let x = 0, y = 0, row = 0; const put = list.map(s => { const k = Math.min(1, 1000 / (s.w * PX)), w = Math.ceil(s.w * PX * k), h = Math.ceil(s.h * PX * k); if (x + w > W) { x = 0; y += row + 4; row = 0; } const r = { s, x, y, w, h }; x += w + 4; row = Math.max(row, h); return r; }), H = 2 ** Math.ceil(Math.log2(Math.max(64, y + row))); cv.width = W; cv.height = H; const c = cv.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle';
  const pos = [], nor = [], uv = [], ix = []; for (const { s, x, y, w, h } of put) { const lines = String(s.text).split('\n'); let px = h / lines.length * .82; c.font = `700 ${px}px ${FONT[s.font]}`; const wide = Math.max(...lines.map(t => c.measureText(t).width)); if (wide > w * .94) { px *= w * .94 / wide; c.font = `700 ${px}px ${FONT[s.font]}`; } c.fillStyle = s.ink; lines.forEach((t, i) => c.fillText(t, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * px * 1.12)); const o = spotAt(a, s.at), l = new T.Vector3().crossVectors(o.d, o.f), p = o.d.clone().multiplyScalar(R + o.h), n = pos.length / 3; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = p.clone().addScaledVector(l, i * s.w / 2).addScaledVector(o.d, j * s.h / 2); pos.push(q.x, q.y, q.z); nor.push(o.f.x, o.f.y, o.f.z); uv.push((x + (i + 1) / 2 * w) / W, 1 - (y + (1 - j) / 2 * h) / H); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: t, transparent: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false })); m.receiveShadow = true; m.name = 'signs'; m.dispose = () => { g.dispose(); t.dispose(); m.material.dispose(); }; return m;
}
