/* Pictures of the baked ground, to judge it by: maps of the whole ball, and views from the ground the way the page draws
   them (near the ground the ball is unrolled onto one of 4.5 km radius, see core/warp.js). */
import { deflateSync } from 'node:zlib'; import { writeFileSync } from 'node:fs';
import { R, V3, at, near, tangent, clamp, lerp, step3 } from '/web/app/planet/core/math.js';
const { sin, cos, sqrt, max, min, PI, atan2, tan, exp, abs } = Math;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
export function png(file, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h), chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8); let c = ~0; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; b.writeUInt32BE(~c >>> 0, 8 + data.length); return b; };
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 4 })), chunk('IEND', Buffer.alloc(0))]));
}
/* ---- Colours: linear light, one per biome (meadow forest rock snow moon gold desert shore) ---- */
const lin = c => [c >> 16, c >> 8 & 255, c & 255].map(v => (v / 255) ** 2.2), out8 = v => 255 * min(1, max(0, v)) ** (1 / 2.2);
export const TINT = ['7a9a45', '3f5c30', '8a8780', 'e9eef4', '3a5566', 'c8a24a', 'c98a58', 'dcc79c'].map(c => lin(parseInt(c, 16)));
const ROCK = lin(0x7d766c), ROAD = lin(0xb89b74), WATER = lin(0x2b6f7c), DEEP = lin(0x0f3550), HAZE = lin(0xb7cfe2), SKY = lin(0x5d93cf), SAND = lin(0xd8c795), RED = lin(0xa85f3c);
const norm = new V3(), t1 = new V3(), t2 = new V3(), tq = new V3();
// Pictures of one size side by side on one sheet.
export function sheet(file, list, w, h, cols) { const rows = Math.ceil(list.length / cols), W = cols * (w + 4), px = new Uint8Array(W * rows * (h + 4) * 3).fill(20); list.forEach((a, i) => { const X = i % cols * (w + 4), Y = (i / cols | 0) * (h + 4); for (let y = 0; y < h; y++) px.set(a.subarray(y * w * 3, (y + 1) * w * 3), ((Y + y) * W + X) * 3); }); png(file, W, rows * (h + 4), px); }
// A world to look at: heights (with water levels, if known), biome weights and masks on grids.
export class World {
  constructor(grid, h, more = {}) { Object.assign(this, { grid, h }, more); }
  normal(d, e = 600 / this.grid.N, out = norm) { const g = this.grid, f = tangent(t1.set(.3, .5, .8), d), r = t2.crossVectors(d, f), k = (u, v) => g.smooth(this.h, tq.copy(d).addScaledVector(f, u / R).addScaledVector(r, v / R)); const a = (k(-e, 0) - k(e, 0)) / (2 * e), b = (k(0, -e) - k(0, e)) / (2 * e); return out.copy(d).addScaledVector(f, a).addScaledVector(r, b).normalize(); }
  tint(d, steep, c) {
    const { grid: g, bio, bgrid, mask, mgrid } = this; c[0] = c[1] = c[2] = 0;
    if (bio) for (let k = 0; k < 8; k++) { const w = bgrid.at(bio[k], d); c[0] += TINT[k][0] * w; c[1] += TINT[k][1] * w; c[2] += TINT[k][2] * w; } else { c[0] = c[1] = c[2] = .3; }
    const r = step3(.75, .55, steep); if (r) { const red = bio ? bgrid.at(bio[6], d) + bgrid.at(bio[2], d) * step3(.2, .6, this.dry ? this.grid.at(this.dry, d) : 0) : 0; for (let i = 0; i < 3; i++) c[i] = lerp(c[i], lerp(ROCK[i], RED[i], clamp(red)), r * .8); }
    if (mask) { const r = clamp(mgrid.at(mask.road, d)); if (r > 0) for (let i = 0; i < 3; i++) c[i] = lerp(c[i], ROAD[i], r * .9); }
    return c;
  }
  level(d) { return this.water ? this.grid.at(this.water, d) : 0; }                                          // how high the water stands here (0: the sea)
  // What the map or a view sees at d: colour in linear light. sun: direction in the local frame of d.
  shade(d, sun, c, soft) {
    const g = this.grid, h = g.smooth(this.h, d), wl = this.level(d), n = this.normal(d, soft); const l = max(0, n.dot(sun)), up = .5 + .5 * n.dot(d);
    this.tint(d, n.dot(d), c); if (h < wl) for (let i = 0; i < 3; i++) c[i] = lerp(c[i], SAND[i], h < 0 ? .7 : .3);
    const sky = .32 * up; c[0] *= l * 1.35 + sky * .8; c[1] *= l * 1.25 + sky * .95; c[2] *= l * 1.05 + sky * 1.2;
    if (h < wl) { const w = 1 - exp(-(wl - h) / 4.5); for (let i = 0; i < 3; i++) c[i] = lerp(c[i] * [.55, .9, .95][i], lerp(WATER[i], DEEP[i], 1 - exp(-(wl - h) / 16)) * .9, w); }
    return h;
  }
  // The whole ball: the pole at the top, the middle of the picture at lon0; as seen from outside, so lon grows to the left.
  map(file, w = 1600, lon0 = 0, draw) {
    const h = w / 2, px = new Uint8Array(w * h * 3), c = [0, 0, 0], sun = new V3(), e = new V3(), n = new V3();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const lat = (y + .5) / h * 180, lon = lon0 + 180 - (x + .5) / w * 360, d = at(lat, lon); e.set(sin(lon * PI / 180), 0, -cos(lon * PI / 180)); n.crossVectors(d, e); sun.copy(d).multiplyScalar(.7).addScaledVector(e, -.55).addScaledVector(n, .45).normalize(); this.shade(d, sun, c); const o = (y * w + x) * 3; px[o] = out8(c[0]); px[o + 1] = out8(c[1]); px[o + 2] = out8(c[2]); }
    draw?.(px, w, h, d => { const lat = Math.acos(clamp(d.y, -1, 1)) / PI * 180, lon = atan2(d.z, d.x) / PI * 180; return [((lon0 + 180 - lon) / 360 % 1 + 1) % 1 * w, lat / 180 * h]; }); png(file, w, h, px);
  }
  // A map of the land round one place, m metres to each side, f at the top.
  chart(file, d0, f0, m, w = 900, draw) {
    const px = new Uint8Array(w * w * 3), c = [0, 0, 0], d = new V3(), sun = new V3(), r = new V3().crossVectors(f0, d0);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { near(d0, f0, -(x + .5 - w / 2) / w * 2 * m, (w / 2 - y - .5) / w * 2 * m, d); const up = tangent(t1.copy(f0), d).clone(), rt = r.crossVectors(up, d); sun.copy(d).multiplyScalar(.7).addScaledVector(rt, -.55).addScaledVector(up, .45).normalize(); this.shade(d, sun, c); const o = (y * w + x) * 3; px[o] = out8(c[0]); px[o + 1] = out8(c[1]); px[o + 2] = out8(c[2]); }
    draw?.(px, w, w, q => { const a = q.dot(d0), x = q.dot(r.crossVectors(f0, d0)), y = q.dot(f0), s = Math.acos(clamp(a, -1, 1)) * R / (sqrt(x * x + y * y) || 1); return [w / 2 + x * s / m / 2 * w, w / 2 - y * s / m / 2 * w]; }); if (file) png(file, w, w, px); return px;
  }
  // From the ground: standing at d0, looking along f0, eye metres up. Every column of the picture walks away from the eye.
  look(file, d0, f0, { eye = 1.7, w = 1200, hgt = 560, fov = 75, pitch = 0, sun = null, far = 1500, posts = [], trees = false } = {}) {
    const px = new Uint8Array(w * hgt * 3), g = this.grid, big = 4500, ground = max(g.at(this.h, d0), this.level(d0)), H = ground + eye, foc = w / 2 / tan(fov * PI / 360), mid = hgt / 2 + pitch * foc, c = [0, 0, 0], d = new V3(), dir = new V3(), rt = new V3().crossVectors(d0, f0), s0 = sun || new V3().copy(d0).multiplyScalar(.55).addScaledVector(rt, .7).addScaledVector(f0, -.35).normalize();
    for (let x = 0; x < w; x++) {
      const a = atan2(x + .5 - w / 2, foc), ca = cos(a); dir.copy(f0).multiplyScalar(ca).addScaledVector(rt, -sin(a)); let top = hgt, s = .6;
      while (s < far && top > 0) {
        d.copy(d0).multiplyScalar(cos(s / R)).addScaledVector(dir, sin(s / R)); let h = g.at(this.h, d); const wl = this.level(d); const wet = h < wl; if (wet) h = wl;
        let tall = 0; if (trees && this.scatter && !wet && s > 8) tall = this.trees(d);
        const t = s / big, Y = (big + h + tall) * cos(t) - big - H, X = (big + h + tall) * sin(t), y = mid - Y / (X * ca) * foc;
        if (y < top) {
          const y0 = max(0, Math.ceil(y)); this.shade(d, s0, c, max(.8, s * .004)); const lit = this.lit(d, h, s0); if (wet) { const k = .35; for (let i = 0; i < 3; i++) c[i] = lerp(c[i], HAZE[i], k); }
          if (!lit) { c[0] *= .32; c[1] *= .38; c[2] *= .5; } const fog = 1 - exp(-s / 1500 - (s / 1300) ** 2 * .5); for (let i = 0; i < 3; i++) c[i] = lerp(c[i], HAZE[i], fog);
          if (tall) { c[0] = lerp(.05, HAZE[0], fog) * (lit ? 1.2 : .7); c[1] = lerp(.1, HAZE[1], fog) * (lit ? 1.2 : .7); c[2] = lerp(.04, HAZE[2], fog); }
          for (let q = y0; q < min(top, hgt); q++) { const o = (q * w + x) * 3; px[o] = out8(c[0]); px[o + 1] = out8(c[1]); px[o + 2] = out8(c[2]); } top = min(top, y0);
        }
        s += max(.25, s * .0045);
      }
      for (let q = 0; q < top; q++) { const o = (q * w + x) * 3, t = clamp((mid - q) / hgt * 1.4); for (let i = 0; i < 3; i++) px[o + i] = out8(lerp(HAZE[i], SKY[i], t)); }
    }
    for (const p of posts) { // poles that show where places are
      const x = p.d.dot(rt), z = p.d.dot(f0), y = p.d.dot(d0), s = atan2(sqrt(x * x + z * z), y) * R; if (s < 4) continue; const a = atan2(-x, z); if (abs(a) > fov * PI / 360) continue; const X = Math.round(w / 2 + tan(a) * foc), t = s / big, b = g.at(this.h, p.d), yy = k => mid - ((big + b + k) * cos(t) - big - H) / ((big + b + k) * sin(t) * cos(a)) * foc, y1 = yy(p.tall || 6), y0 = yy(0), hw = max(.5, (p.wide || .5) * foc / s / 2);
      for (let q = max(0, y1 | 0); q < min(hgt, y0); q++) for (let u = Math.floor(X - hw); u <= X + hw; u++) { if (u < 0 || u >= w) continue; const o = (q * w + u) * 3; px[o] = p.c?.[0] ?? 230; px[o + 1] = p.c?.[1] ?? 60; px[o + 2] = p.c?.[2] ?? 60; } }
    if (file) png(file, w, hgt, px); return px;
  }
  lit(d, h, sun) { const g = this.grid, up = sun.dot(d), f = t1.copy(sun).addScaledVector(d, -up), k = f.length(); if (up <= 0) return false; f.multiplyScalar(1 / k); const rise = up / k; for (let s = 2.5; s < 420; s *= 1.22) { const q = tq.copy(d).addScaledVector(f, s / R).normalize(); if (g.at(this.h, q) > h + s * rise + s * s / 9000 + .3) return false; } return true; }
  trees(d) { const k = this.mgrid.at(this.scatter, d); if (k <= .02) return 0; const x = d.x * R, y = d.y * R, z = d.z * R, q = 6.5, i = Math.round(x / q), j = Math.round(y / q), l = Math.round(z / q); let r = Math.sin(i * 127.1 + j * 311.7 + l * 74.7) * 43758.5453; r -= Math.floor(r); if (r > k) return 0; const ox = i * q - x, oy = j * q - y, oz = l * q - z, e = (ox * ox + oy * oy + oz * oz) - (ox * d.x + oy * d.y + oz * d.z) ** 2, m = 2.1 + r * 2; return e < m * m ? (5 + 7 * r) * sqrt(1 - e / m / m) + 1.5 : 0; }
}
