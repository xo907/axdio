/* Axdio — The planet: puts the picture together: renderer, camera, light, sky, ground, and what others hang into the scene. */
import * as T from '/web/app/planet/lib/three.js';
import { R, sunAt, DAY } from '/web/app/planet/core/math.js';
import { U, install } from '/web/app/planet/core/share.js';
import * as Warp from '/web/app/planet/core/warp.js';
import { LEVELS } from '/web/app/planet/core/quality.js';
import { Terrain } from '/web/app/planet/core/terrain.js';
import { Sky } from '/web/app/planet/core/sky.js';
import { Light } from '/web/app/planet/core/light.js';
import { Post } from '/web/app/planet/core/post.js';
import { Grass } from '/web/app/planet/core/grass.js';
import { Water, WATER } from '/web/app/planet/core/water.js';
import { Assets, WORLD } from '/web/app/planet/core/assets.js';
import { Lamps } from '/web/app/planet/core/lamps.js';
import { warm } from '/web/app/planet/core/pass.js';
export class Engine {
  constructor(canvas, level = 3, more = {}) {
    install(level); this.level = level; this.pool = 0; const q = this.q = { ...LEVELS[level], ...more }; this.canvas = canvas;
    const r = this.r = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' }); r.toneMapping = T.NoToneMapping; r.outputColorSpace = T.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.info.autoReset = false; r.setPixelRatio(1);
    this.scene = new T.Scene(); this.camera = new T.PerspectiveCamera(55, 1, .15, 9000); this.camera.layers.mask = 5; this.c = new T.Vector3(0, 1, 0); this.sun = new T.Vector3(); this.scale = 1; this.weather = {}; this.each = new Set();       // things with frame(dt, engine)
    this.assets = new Assets(r, q); this.terrain = new Terrain(q, WORLD); this.sky = new Sky(r, q); this.light = new Light(this.scene, q); this.post = new Post(r, q); this.grass = new Grass(q, this.terrain); this.lamps = new Lamps(level); this.each.add(this.grass); this.each.add(this.lamps); this.scene.add(this.terrain.group, this.grass.group, this.sky.dome, this.lamps.mesh);
  }
  // Lakes and rivers come from places.json.
  waters(places) { this.water = new Water(this.q, places); this.each.add(this.water); this.scene.add(this.water.group); }
  // clear: more that keeps plants away, like the places' own: [{ d, f, clear: [[x, z, r] or [x, z, w, d, turn]] }].
  async load(where, step, clear = []) { const built = this.assets.json('places/index.json').catch(() => ({})); await Promise.all([built.then(p => this.terrain.load(where, step, [...Object.values(p), ...clear])), this.sky.noise(), this.assets.basics()]); }
  size(w = this.canvas.clientWidth, h = this.canvas.clientHeight, dpr = devicePixelRatio) { const px = Math.min(dpr, this.q.px); this.r.setSize(Math.round(w * dpr), Math.round(h * dpr), false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.post.size(w * px * this.scale, h * px * this.scale); this.cw = w; this.ch = h; }
  /* Makes the shaders of all that hangs in the scene ready before they're needed, many side by side. Otherwise the first picture
     stands still until they're done one after the other: seconds on a fast computer, most of a minute on a slow one. */
  async warm() {
    const r = this.r, cam = this.camera, s = this.scene, sea = this.water?.group, was = cam.layers.mask, dark = []; if (!r.extensions.has('KHR_parallel_shader_compile') || !this.post.hdr) return;
    r.setRenderTarget(this.post.hdr); sea?.removeFromParent(); s.traverse(o => { if (o.isMesh && o.castShadow && o.customDepthMaterial) dark.push(Object.create(o, { material: { value: o.customDepthMaterial } })); });
    const jobs = [warm(r), r.compileAsync(s, cam), r.compileAsync({ traverse: f => dark.forEach(f), traverseVisible() {} }, cam, s)]; if (sea) { s.add(sea); cam.layers.set(WATER); jobs.push(r.compileAsync(sea, cam, s)); cam.layers.mask = was; }       // (water is drawn by itself, without lights)
    r.setRenderTarget(null); await Promise.race([Promise.all(jobs), new Promise(f => setTimeout(f, 40000))]).catch(() => {});
  }
  /* One picture. now: the planet's time in seconds. The camera stands in the drawn world, c is where the player is. */
  frame(dt, now, first = false) {
    const cam = this.camera, up = Math.max(0, cam.position.length() - R); sunAt(now, this.sun); U.axTime.value = now % 7200; Warp.centre(this.c, up); U.axDip.value = Math.acos(1 / (1 + U.axK.value * up)); cam.updateMatrixWorld(); this.scene.updateMatrixWorld();
    const air = U.axAir.value, w = this.weather; air.set((w.haze ?? .00042), (w.mist ?? .00055), w.mistUp ?? 42, 0);
    { const deep = U.axSea.value, b = this.sea = Math.max(0, R + this.pool - cam.position.length()); deep.x = b; if (b > 0) { const k = U.axSH.value, a = this.c, s = U.axSunC.value, l = Math.abs(this.sun.dot(a)) * .8, v = i => Math.max(0, k[0].getComponent(i) + k[1].getComponent(i) * a.y + k[2].getComponent(i) * a.z + k[3].getComponent(i) * a.x); deep.y = .03 * (v(0) + s.r * l); deep.z = .125 * (v(1) + s.g * l); deep.w = .15 * (v(2) + s.b * l); } }
    if (first) this.sky.settle(this.c, this.sun, up, w); else this.sky.frame(dt, this.c, this.sun, up, w);
    this.terrain.frame(cam, this.c); for (const o of this.each) o.frame(dt, this); this.light.first ||= first; this.light.frame(cam, this.c, this.sky.lamp, 1);
    const r = this.r; r.info.reset(); r.setRenderTarget(this.post.hdr); r.render(this.scene, cam);
    if (this.water) { const was = cam.layers.mask; cam.layers.set(WATER); r.autoClear = false; r.shadowMap.autoUpdate = false; r.setRenderTarget(this.post.hdr); r.render(this.scene, cam); r.autoClear = true; r.shadowMap.autoUpdate = true; cam.layers.mask = was; }       // water and whatever is see-through, over a copy of the rest
    this.post.show(cam, this.sky.exposure * (this.bright || 1), { fade: this.fade ?? 1, first });
  }
  dispose() { for (const o of this.each) o.dispose?.(); this.terrain.dispose(); this.sky.dispose(); this.light.dispose(); this.post.dispose(); this.assets.dispose(); this.r.dispose(); Warp.off(); }
}
export { DAY };
