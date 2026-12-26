/* Axdio — The planet: the models of plants. A file holds a few kinds, each in several shapes and each shape in versions from
   fine to coarse (packed by tools/planet/flora); a version is unpacked when it's first drawn, at most one in a frame. */
import * as T from '/web/app/planet/lib/three.js';
import { url } from '/web/app/planet/core/assets.js';
const D = T.MeshoptDecoder;
export class Pack {
  constructor(buf) { const v = new DataView(buf); if (v.getUint32(0, true) !== 0x31505841) throw new Error('not a pack of plants'); this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, v.getUint32(4, true)))); this.bytes = new Uint8Array(buf, v.getUint32(8, true)); }
  static async get(name) { await D.ready; const r = await fetch(url(`flora/${name}.bin`)); if (!r.ok) throw new Error(`${name}: ${r.status}`); return new Pack(await r.arrayBuffer()); }
}
const PARTS = [['p', 'position', Int16Array, 4], ['n', 'normal', Int8Array, 4], ['u', 'uv', Uint16Array, 2], ['t', 'tint', Uint8Array, 4], ['m', 'what', Uint8Array, 4]];
// The corners of a version: attributes that all lists of it share.
export function unpack(l, bytes) {
  const out = {}; for (const [k, name, Type, parts] of PARTS) { const [at, len, n, stride] = l[k], b = new Uint8Array(n * stride); D.decodeVertexBuffer(b, n, stride, bytes.subarray(at, at + len)); out[name] = new T.BufferAttribute(new Type(b.buffer), parts, true); }
  const [at, len, n, wide] = l.i, b = new Uint8Array(n * wide); D.decodeIndexBuffer(b, n, wide, bytes.subarray(at, at + len)); return { parts: out, index: new T.BufferAttribute(wide === 4 ? new Uint32Array(b.buffer) : new Uint16Array(b.buffer), 1), tris: n / 3 };
}
/* A list of plants drawn from one version: here (place from the planet's middle, size), how (8 bytes, see look.js) and since (when it began to show; below 0: when it began to go) of each. */
export class List {
  constructor(parts, mat, row, size, { dark, tint = 1, name = 'plants', max = 64 } = {}) {
    const g = this.g = new T.InstancedBufferGeometry(); this.dark = !!dark; for (const [k, a] of Object.entries(parts.parts)) g.setAttribute(k, a); g.setIndex(parts.index); this.tris = parts.tris; this.n = 0; this.room(max);
    const m = this.mesh = new T.Mesh(g, mat); m.name = name; m.frustumCulled = false; m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false; m.visible = false; m.matrixWorld.set(size, 0, 0, 0, row, 0, 0, 0, tint, 0, 0, 0, 0, 0, 0, 0); if (dark) { m.customDepthMaterial = dark; m.castShadow = true; } else m.receiveShadow = true;
  }
  room(max) {                                              // more places; what's there stays
    const h = new Float32Array(max * 4), w = new Uint8Array(max * 8); if (this.h) { h.set(this.h); w.set(this.w); this.ha.dispose?.(); } this.max = max; this.h = h; this.w = w; const a = this.ha = new T.InstancedBufferAttribute(h, 4), b = this.wa = new T.InstancedInterleavedBuffer(w, 8, 1); a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage); this.g.setAttribute('here', a); this.g.setAttribute('how', new T.InterleavedBufferAttribute(b, 4, 0, true)); this.g.setAttribute('more', new T.InterleavedBufferAttribute(b, 4, 4, true));
    if (!this.dark) { const s = new Float32Array(max); if (this.s) s.set(this.s); this.s = s; const c = this.sa = new T.InstancedBufferAttribute(s, 1); c.setUsage(T.DynamicDrawUsage); this.g.setAttribute('since', c); }
  }
  clear() { this.n = 0; }
  add(h, w, i, since = 0) { if (this.n === this.max) this.room(this.max * 2); const a = this.n * 4, b = this.n * 8, H = this.h, W = this.w, p = i * 4, q = i * 8; H[a] = h[p]; H[a + 1] = h[p + 1]; H[a + 2] = h[p + 2]; H[a + 3] = h[p + 3]; for (let k = 0; k < 8; k++) W[b + k] = w[q + k]; if (this.s) this.s[this.n] = since; this.n++; }
  done() { const n = this.n; this.g.instanceCount = n; this.mesh.visible = n > 0; if (!n) return; this.ha.clearUpdateRanges(); this.ha.addUpdateRange(0, n * 4); this.ha.needsUpdate = true; this.wa.clearUpdateRanges(); this.wa.addUpdateRange(0, n * 8); this.wa.needsUpdate = true; if (this.sa) { this.sa.clearUpdateRanges(); this.sa.addUpdateRange(0, n); this.sa.needsUpdate = true; } }
  dispose() { this.mesh.removeFromParent(); this.g.dispose(); }
}
