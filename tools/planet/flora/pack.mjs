/* Squeezes plants into a file: "AX01", a head (JSON), then buffers packed by meshoptimizer. Each plant has versions from fine to coarse; each only what it needs. */
import path from 'node:path'; import { pathToFileURL } from 'node:url';
const { round, max, min, abs, hypot } = Math, dir = process.env.MESHOPT || path.join(process.env.HOME, 'axdio-worker/scratch/lead/node_modules/meshoptimizer');
const { MeshoptEncoder: E } = await import(pathToFileURL(path.join(dir, 'meshopt_encoder.js'))); await E.ready;
export class Out {
  constructor() { this.bufs = []; this.n = 0; }
  put(b) { const at = this.n; this.bufs.push(b); this.n += b.length; const pad = -this.n & 3; if (pad) { this.bufs.push(new Uint8Array(pad)); this.n += pad; } return [at, b.length]; }
  verts(a, stride) { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), n = b.length / stride; return [...this.put(E.encodeVertexBuffer(b, n, stride)), n, stride]; }
  index(ix, wide) { const s = wide ? new Uint32Array(ix) : new Uint16Array(ix); return [...this.put(E.encodeIndexBuffer(new Uint8Array(s.buffer), s.length, wide ? 4 : 2)), s.length, wide ? 4 : 2]; }
  file(head) { const h = new TextEncoder().encode(JSON.stringify(head)), pad = -(h.length + 12) & 3, out = new Uint8Array(12 + h.length + pad + this.n), v = new DataView(out.buffer); v.setUint32(0, 0x31505841, true); v.setUint32(4, h.length, true); v.setUint32(8, 12 + h.length + pad, true); out.set(h, 12); let o = 12 + h.length + pad; for (const b of this.bufs) { out.set(b, o); o += b.length; } return out; }
}
/* One version: S a Shape, s: how many metres the biggest number stands for, most: the brightest tint (above 1: lighter than its picture). Bark's uv may be up to 16 tiles; a picture's is 0 to 1. */
export function squeeze(out, S, s, barks, most = 1) {
  const n = S.n, q = new Uint32Array(S.ix), [map, count] = E.reorderMesh(q, true, true), A = new Int16Array(count * 4), B = new Int8Array(count * 4), U = new Uint16Array(count * 2), C = new Uint8Array(count * 4), D = new Uint8Array(count * 4);
  for (let i = 0; i < n; i++) { const j = map[i]; if (j === 0xffffffff) continue; const bark = S.what[i * 4] < barks; for (let k = 0; k < 3; k++) { A[j * 4 + k] = round(S.pos[i * 3 + k] / s * 32767); B[j * 4 + k] = round(S.nor[i * 3 + k] * 127); } for (let k = 0; k < 2; k++) { let v = S.uv[i * 2 + k]; if (bark) v = v / 32 + .25; U[j * 2 + k] = round(max(0, min(1, v)) * 65535); } for (let k = 0; k < 4; k++) C[j * 4 + k] = round(max(0, min(1, S.tint[i * 4 + k] / (k < 3 ? most : 1))) * 255); D[j * 4] = S.what[i * 4]; for (let k = 1; k < 4; k++) D[j * 4 + k] = round(max(0, min(1, S.what[i * 4 + k])) * 255); }
  return { p: out.verts(A, 8), n: out.verts(B, 4), u: out.verts(U, 4), t: out.verts(C, 4), m: out.verts(D, 4), i: out.index(q, count > 65535) };
}
export const reach = S => { let m = 0, r = 0, top = -1e9, low = 1e9; for (let i = 0; i < S.n; i++) { const x = S.pos[i * 3], y = S.pos[i * 3 + 1], z = S.pos[i * 3 + 2]; m = max(m, abs(x), abs(y), abs(z)); r = max(r, hypot(x, z)); top = max(top, y); low = min(low, y); } return { s: m * 1.0001, r, top, low }; };
