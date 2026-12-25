/* Axdio — The planet: the hush. Lands nobody listens to have pale colours, like a sleeve left in the sun; when their
   instrument wakes, a ring of colour runs out over them. How pale it is where, is kept in a small picture of the whole ball
   that every material looks at (axHushOver in core/share.js): R after the ring has passed, G before. People keep their colours (AX_ALIVE). */
import * as T from '/web/app/planet/lib/three.js';
import { V3 } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
const N = 64, FACE = [(s, t) => [1, -t, -s], (s, t) => [-1, -t, s], (s, t) => [s, 1, t], (s, t) => [s, -1, -t], (s, t) => [s, -t, 1], (s, t) => [-s, -t, -1]], byte = v => Math.max(0, Math.min(255, Math.round((v + .25) / 1.25 * 255)));
export class Hush {
  constructor(terrain) {
    this.now = new Float32Array(8); this.was = new Float32Array(8); this.w = new Uint8Array(N * N * 6 * 8); const d = new V3(), b = new Float32Array(8); let o = 0; for (const f of FACE) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { terrain.biome(d.set(...f((i + .5) / N * 2 - 1, (j + .5) / N * 2 - 1)).normalize(), b); for (let k = 0; k < 8; k++) this.w[o++] = b[k] * 255; }
    this.px = FACE.map(() => new Uint8Array(N * N * 2)); const t = this.map = new T.CubeTexture(this.px.map(p => new T.DataTexture(p, N, N, T.RGFormat))); t.format = T.RGFormat; t.type = T.UnsignedByteType; t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false; t.flipY = false; U.axHush.value = t; this.wave = null; this.paint();
  }
  paint() { let o = 0; for (const p of this.px) for (let i = 0; i < N * N; i++, o += 8) { let a = 0, b = 0, s = 0; for (let k = 0; k < 8; k++) { const w = this.w[o + k]; s += w; a += w * this.now[k]; b += w * this.was[k]; } s = s || 1; p[i * 2] = byte(a / s); p[i * 2 + 1] = byte(b / s); } for (const i of this.map.image) i.needsUpdate = true; this.map.needsUpdate = true; }
  // How pale each land is, 0 to 1 (below 0: more colour than usual).
  set(levels) { this.now.set(levels); this.was.set(levels); this.paint(); }
  /* A land gets its colours: from d outwards, at so many metres a second. Resolves when it's all over it. */
  wake(i, d, colour, { to = -.18, speed = 34, far = 620 } = {}) { this.was.set(this.now); this.now[i] = to; this.paint(); U.axWakeC.value.set(colour); return new Promise(done => { this.wave = { d: d.clone(), r: 0, speed, far, done }; U.axWake.value.set(d.x, d.y, d.z, 0); }); }
  frame(dt) { const w = this.wave; if (!w) return; w.r += dt * w.speed * (.35 + .65 * Math.min(1, w.r / 60)); U.axWake.value.w = w.r; if (w.r > w.far) { this.wave = null; this.was.set(this.now); this.paint(); U.axWake.value.w = -1; w.done(); } }
  dispose() { U.axWake.value.w = -1; this.map.dispose(); }
}
