/* Axdio — The planet: how the baked ground is packed (tools/planet/bake writes it, core/terrain.js reads it).
   Each number is kept as how far it is from what its left, upper and upper-left neighbours suggest; those small numbers,
   low bytes and high bytes apart, squeeze well with gzip. Works in the browser, in workers and in node. */
const MAGIC = 0x31475841;                                  // "AXG1"

export function filter(v, w, h, ch) {                      // -> bytes, ready to be squeezed. v: Uint8Array or Uint16Array, ch numbers per sample
  const two = v.BYTES_PER_ELEMENT === 2, n = w * h, mask = two ? 0xffff : 0xff, half = two ? 0x8000 : 0x80, out = new Uint8Array(n * ch * (two ? 2 : 1)); let o = 0;
  for (let c = 0; c < ch; c++) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++, o++) {
    const l = x ? v[(i - 1) * ch + c] : 0, u = y ? v[(i - w) * ch + c] : 0, q = x && y ? v[(i - w - 1) * ch + c] : 0, p = x && y ? l + u - q : x ? l : u;
    let r = (v[i * ch + c] - p) & mask; r = r >= half ? ((mask + 1 - r) << 1) - 1 : r << 1;
    if (two) { out[o] = r & 255; out[o + n * ch] = r >> 8; } else out[o] = r;
  }
  return out;
}
export function unfilter(b, w, h, ch, two) {
  const n = w * h, mask = two ? 0xffff : 0xff, v = two ? new Uint16Array(n * ch) : new Uint8Array(n * ch); let o = 0;
  for (let c = 0; c < ch; c++) for (let y = 0, i = c; y < h; y++) for (let x = 0; x < w; x++, i += ch, o++) {
    let r = two ? b[o] | b[o + n * ch] << 8 : b[o]; r = r & 1 ? -((r + 1) >> 1) : r >> 1;
    const up = i - w * ch, p = x && y ? v[i - ch] + v[up] - v[up - ch] : x ? v[i - ch] : y ? v[up] : 0;
    v[i] = (p + r) & mask;
  }
  return v;
}
// A whole file: 16 bytes of header, then the squeezed rest. squeeze(bytes) -> gzip'd bytes.
export async function pack(v, w, h, ch, squeeze) { const z = await squeeze(filter(v, w, h, ch)), out = new Uint8Array(16 + z.length), d = new DataView(out.buffer); d.setUint32(0, MAGIC, true); d.setUint32(4, w, true); d.setUint32(8, h, true); d.setUint8(12, ch); d.setUint8(13, v.BYTES_PER_ELEMENT); out.set(z, 16); return out; }
export async function unpack(buf, unsqueeze = gunzip) {
  const d = new DataView(buf); if (d.getUint32(0, true) !== MAGIC) throw new Error('not a ground file');
  const w = d.getUint32(4, true), h = d.getUint32(8, true), ch = d.getUint8(12), two = d.getUint8(13) === 2;
  return { data: unfilter(await unsqueeze(new Uint8Array(buf, 16)), w, h, ch, two), w, h, ch };
}
export async function gunzip(z) {
  if (typeof DecompressionStream !== 'undefined') return new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return (await import('/web/app/planet/lib/three.js')).gunzipSync(z);                                     // browsers from before 2023
}
