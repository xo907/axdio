/* Axdio — The planet: the ground. Its shape is baked (tools/planet/bake) and the same for everyone; here it's fetched, looked
   up by scripts (height, normal, biome, mask) and drawn: one flat grid of 32 x 32 cells, laid out again and again in patches
   that get smaller towards the player; the graphics card reads the heights itself and lets the patches melt into each other,
   so nothing has to be built while people walk. */
import * as T from '/web/app/planet/lib/three.js';
import { R, FACES, toFace, fromFace, clamp, near, tangent } from '/web/app/planet/core/math.js';
import { U, hook, into } from '/web/app/planet/core/share.js';
import { toReal } from '/web/app/planet/core/warp.js';
import { ground } from '/web/app/planet/core/groundlook.js';
const N = 1024, S = N + 5, B = 513, M = 1025, L = 5, SIDE = R * Math.PI / 2;
export const BIOMES = ['meadow', 'forest', 'rock', 'snow', 'moon', 'gold', 'desert', 'shore'];
const array = (data, w, h, n, format, type, internal, filter = T.LinearFilter) => { const t = new T.DataArrayTexture(data, w, h, n); t.format = format; t.type = type; if (internal) t.internalFormat = internal; t.magFilter = t.minFilter = filter; t.generateMipmaps = false; t.unpackAlignment = 1; return t; };
Object.assign(U, { axH: { value: null }, axNm: { value: null }, axBio: { value: null }, axMsk: { value: null }, axLod: { value: new T.Vector4(2.1, .84, 0, 32) } });       // split, where melting starts, how high the camera is, cells

const v3 = v => `vec3(${[v.x, v.y, v.z].map(n => (n || 0).toFixed(1))})`;
// For any shader that wants to know the ground. f: face, ab: place on it (-1 to 1).
export const GROUND = /* glsl */`
#ifndef AX_GROUND
#define AX_GROUND
uniform highp usampler2DArray axH; uniform highp sampler2DArray axNm; uniform sampler2DArray axBio, axMsk;
const vec3 AXF[18] = vec3[18](${FACES.flat().map(v3).join(', ')});
vec3 axDir(int f, vec2 ab) { vec2 t = tan(ab * .7853981634); return normalize(AXF[f * 3] + AXF[f * 3 + 1] * t.x + AXF[f * 3 + 2] * t.y); }
float axHeight(int f, vec2 ab) { vec2 q = clamp((ab * .5 + .5) * ${N}. + 2., 0., ${S - 2}.); ivec2 i = ivec2(q); vec2 w = q - vec2(i); vec4 h = vec4(texelFetch(axH, ivec3(i, f), 0).r, texelFetch(axH, ivec3(i + ivec2(1, 0), f), 0).r, texelFetch(axH, ivec3(i + ivec2(0, 1), f), 0).r, texelFetch(axH, ivec3(i + 1, f), 0).r); return mix(mix(h.x, h.y, w.x), mix(h.z, h.w, w.x), w.y) * .01 - 100.; }
vec3 axGroundUp(int f, vec3 d, vec2 s) { vec3 r = AXF[f * 3 + 1], e = normalize(r - d * dot(r, d)); return normalize(d - e * s.x - cross(d, e) * s.y); }       // the ground's normal from its slopes
vec2 axTexel(vec2 ab, float n) { return (ab * .5 + .5) * (n - 1.) / n + .5 / n; }
#endif
`;

export class Terrain {
  constructor(q, urls) {
    this.q = q; this.urls = urls; this.h = new Uint16Array(S * S * 6); this.bio = new Uint8Array(B * B * 4 * 12); this.m = new Uint8Array(M * M * 4 * 6); this.z = []; this.have = 0; const step = q.tex < 1024 ? 2 : 1, n = N / step + 1; this.s = new Uint16Array(n * n * 2 * 6); this.sn = n; this.step = step;
    U.axH.value = array(this.h, S, S, 6, T.RedIntegerFormat, T.UnsignedShortType, 'R16UI', T.NearestFilter); U.axNm.value = array(this.s, n, n, 6, T.RGFormat, T.HalfFloatType, 'RG16F'); U.axBio.value = array(this.bio, B, B, 12, T.RGBAFormat, T.UnsignedByteType); U.axMsk.value = array(this.m, M, M, 6, T.RGBAFormat, T.UnsignedByteType);
    for (const t of [U.axNm.value, U.axMsk.value]) { t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = q.tex < 1024 ? 1 : 4; }
    U.axLod.value.set(q.split, Math.min(.96, (q.split + 1.42) / (2 * q.split)), 0, q.cells); this.group = new T.Group(); this.build();
  }
  /* Fetches everything; where: the direction whose face matters first; places: assets/places/index.json, whose floors keep the grass away. */
  load(where, step, places = {}) {
    const clear = Object.values(places).flatMap(p => { const d = new T.Vector3(...p.d), f = new T.Vector3(...p.f); return (p.clear || []).map(([x, z, w, l = 0, turn = 0, mown = 0]) => { const c = near(d, f, x, z), g = tangent(f.clone(), c), s = new T.Vector3().crossVectors(c, g), v = g.clone().multiplyScalar(Math.cos(turn)).addScaledVector(s, Math.sin(turn)); return { c: c.toArray(), z: v.toArray(), x: new T.Vector3().crossVectors(c, v).toArray(), w: l ? w / 2 : w, l: l / 2, mown }; }); });
    const order = [0, 1, 2, 3, 4, 5].sort((a, b) => FACES[b][0].dot(where) - FACES[a][0].dot(where)), many = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)); let left = 6;
    return new Promise((done, fail) => { for (let i = 0; i < many; i++) { const w = new Worker('/web/app/planet/core/groundwork.js', { type: 'module' }), faces = order.filter((_, k) => k % many === i); let todo = faces.length; w.onerror = e => fail(new Error('ground: ' + (e.message || 'no worker'))); w.onmessage = ({ data: g }) => { if (g.error) { w.terminate(); fail(new Error('ground: ' + g.error)); return; } this.take(g); if (!--todo) w.terminate(); left--; step?.(1 - left / 6); if (!left) done(this); }; w.postMessage({ faces, urls: this.urls, step: this.step, clear }); } });
  }
  take({ f, h, bio, m, s, z }) {
    this.h.set(h, f * S * S); this.bio.set(bio.subarray(0, B * B * 4), f * 2 * B * B * 4); this.bio.set(bio.subarray(B * B * 4), (f * 2 + 1) * B * B * 4); this.m.set(m, f * M * M * 4); this.s.set(s, f * this.sn * this.sn * 2); this.z[f] = z; this.have++;
    for (const [t, l] of [[U.axH.value, [f]], [U.axNm.value, [f]], [U.axBio.value, [f * 2, f * 2 + 1]], [U.axMsk.value, [f]]]) { for (const i of l) t.addLayerUpdate?.(i); t.needsUpdate = true; }
  }
  /* ---- For scripts ---- */
  height(d) { const [f, a, b] = toFace(d, _p), x = clamp((a * .5 + .5) * N + 2, 0, S - 1.001), y = clamp((b * .5 + .5) * N + 2, 0, S - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, o = f * S * S + j * S + i, h = this.h; return ((h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + S] * (1 - u) + h[o + S + 1] * u) * v) / 100 - 100; }
  normal(d, out = new T.Vector3(), e = .7) {              // over about e metres to each side
    const s = Math.abs(d.y) < .9 ? _u.set(0, 1, 0) : _u.set(1, 0, 0); _a.crossVectors(s, d).normalize(); _b.crossVectors(d, _a); const k = e / R, x = (this.height(_v.copy(d).addScaledVector(_a, k)) - this.height(_v.copy(d).addScaledVector(_a, -k))) / (2 * e), y = (this.height(_v.copy(d).addScaledVector(_b, k)) - this.height(_v.copy(d).addScaledVector(_b, -k))) / (2 * e); return out.copy(d).addScaledVector(_a, -x).addScaledVector(_b, -y).normalize();
  }
  biome(d, out = new Float32Array(8)) { const [f, a, b] = toFace(d, _p), x = clamp((a * .5 + .5) * (B - 1), 0, B - 1.001), y = clamp((b * .5 + .5) * (B - 1), 0, B - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v]; out.fill(0); for (let k = 0; k < 4; k++) { const o = ((j + (k >> 1)) * B + i + (k & 1)) * 4, p = f * 2 * B * B * 4 + o, q = p + B * B * 4; for (let c = 0; c < 4; c++) { out[c] += this.bio[p + c] * w[k] / 255; out[c + 4] += this.bio[q + c] * w[k] / 255; } } return out; }
  mask(d, out = new Float32Array(4)) { const [f, a, b] = toFace(d, _p), x = clamp((a * .5 + .5) * (M - 1), 0, M - 1.001), y = clamp((b * .5 + .5) * (M - 1), 0, M - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, o = (f * M * M + j * M + i) * 4, m = this.m; for (let c = 0; c < 4; c++) out[c] = ((m[o + c] * (1 - u) + m[o + 4 + c] * u) * (1 - v) + (m[o + M * 4 + c] * (1 - u) + m[o + M * 4 + 4 + c] * u) * v) / 255; return out; }
  // Where a look from the drawn point o along v (unit) meets the ground: { d, h, far } or null.
  ray(o, v, far = 900) { let was = 0, over = 1; for (let t = .2; t < far;) { toReal(_q.copy(v).multiplyScalar(t).add(o), _r); const r = _r.length(), h = r - R, d = _r.multiplyScalar(1 / r), g = h - this.height(d); if (g < 0) { let a = was, b = t; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; toReal(_q.copy(v).multiplyScalar(m).add(o), _r); const q = _r.length(); if (q - R - this.height(_r.multiplyScalar(1 / q)) < 0) b = m; else a = m; } toReal(_q.copy(v).multiplyScalar(a).add(o), _r).normalize(); return { d: _r.clone(), h: this.height(_r), far: a }; } if (h > 175 && over > h) return null; was = t; over = h; t += clamp(g * .45, .12, 6 + t * .02); } return null; }

  /* ---- Drawing ---- */
  build() {
    const c = this.q.cells, g = this.geo = new T.InstancedBufferGeometry(), p = new Float32Array((c + 1) * (c + 1) * 3), ix = new Uint16Array(c * c * 6); let o = 0;
    for (let j = 0, k = 0; j <= c; j++) for (let i = 0; i <= c; i++) { p[k++] = i; p[k++] = j; p[k++] = 0; } for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) { const a = j * (c + 1) + i; ix.set([a, a + 1, a + c + 2, a, a + c + 2, a + c + 1], o); o += 6; }
    g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(p.length).fill(1), 3)); g.setIndex(new T.BufferAttribute(ix, 1)); this.MAX = 900;
    const list = () => { const a = new T.InstancedBufferAttribute(new Float32Array(this.MAX * 4), 4); a.setUsage(T.DynamicDrawUsage); return a; }; this.seen = list(); this.cast = list(); g.setAttribute('tile', this.seen);
    const shape = s => { s.vertexShader = into(s.vertexShader, '#include <common>', `#include <common>
attribute vec4 tile; uniform vec4 axLod; varying vec3 vAb;       // tile: face, level, corner
${GROUND}
float axMelt(float far, float lv) { float end = axLod.x * ${SIDE.toFixed(3)} / exp2(lv); return clamp((far - end * axLod.y) / (end * (1. - axLod.y)), 0., 1.); }`, '#include <begin_vertex>', `
int f = int(tile.x + .5); float size = 2. / exp2(tile.y); vec2 cell = position.xy, ab = tile.zw + cell / axLod.w * size; vec3 dir = axDir(f, ab); float hi = axHeight(f, ab), co = dot(dir, axC); vec2 far = vec2(atan(length(dir - axC * co), co) * AX_R, axLod.z - hi);
cell -= fract(cell * .5) * 2. * axMelt(length(far), tile.y); cell -= fract(cell * .25) * 4. * axMelt(length(far), tile.y - 1.);
ab = tile.zw + cell / axLod.w * size; dir = axDir(f, ab); hi = axHeight(f, ab); vAb = vec3(ab, tile.x); vec3 transformed = dir * (AX_R + hi);`); };
    this.mat = ground(new T.MeshStandardMaterial({ roughness: 1 }), shape, this.q); this.mesh = new T.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = 'ground'; this.mesh.renderOrder = 40; this.group.add(this.mesh);      // after all that stands on it: its shader is the dearest, and what's hidden costs nothing
    const dark = this.dark = new T.InstancedBufferGeometry(); dark.index = g.index; dark.setAttribute('position', g.attributes.position); dark.setAttribute('tile', this.cast); const m = new T.MeshDepthMaterial({ side: T.DoubleSide }); hook(m, shape, 'ground'); this.caster = new T.Mesh(dark, new T.MeshBasicMaterial()); this.caster.customDepthMaterial = m; this.caster.castShadow = true; this.caster.frustumCulled = false; this.caster.layers.set(1); this.caster.visible = this.q.maps.length > 1; this.group.add(this.caster);
  }
  // Picks the patches for this frame. cam: the camera (drawn world), c: where the player is.
  frame(cam, c) {
    const up = cam.position.length() - R, K = U.axK.value || 1 / R, Rd = 1 / K, eye = Math.acos(Math.min(1, Rd / (Rd + Math.max(up, .5)))), split = this.q.split, reach = this.q.maps.at(-1)[1] * 1.35, list = _list; list.length = 0; let nc = 0; U.axLod.value.z = up; _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _f.setFromProjectionMatrix(_m);
    const cast = this.cast.array, seen = this.seen.array;
    const visit = (f, l, x, y) => {
      const n = 2 ** l, w = 2 / n, o = ((4 ** l - 1) / 3 + y * n + x) * 2, lo = this.z[f][o], hi = this.z[f][o + 1], a = -1 + (x + .5) * w, b = -1 + (y + .5) * w; fromFace(f, a, b, _d); const rad = SIDE / n * .74, s = Math.acos(clamp(_d.dot(c), -1, 1)) * R, flat = Math.max(0, s - rad), dv = up < lo ? lo - up : up > hi ? up - hi : 0, far = Math.hypot(flat, dv);
      if (flat * K > eye + Math.acos(Math.min(1, Rd / (Rd + Math.max(hi, 0) + .5))) + .01) return;       // behind the horizon
      if (l < L && far < split * SIDE / n / 2) { for (let i = 0; i < 4; i++) visit(f, l + 1, x * 2 + (i & 1), y * 2 + (i >> 1)); return; }
      if (flat < reach && nc < this.MAX) { const k = nc++ * 4; cast[k] = f; cast[k + 1] = l; cast[k + 2] = a - w / 2; cast[k + 3] = b - w / 2; }
      _s.center.copy(_d).multiplyScalar(R + (lo + hi) / 2); _s.radius = rad + (hi - lo) / 2; if (_f.intersectsSphere(_s)) list.push([far, f, l, a - w / 2, b - w / 2]);
    };
    for (let f = 0; f < 6; f++) if (this.z[f]) visit(f, 0, 0, 0);
    list.sort((p, q) => p[0] - q[0]); const n = Math.min(list.length, this.MAX); for (let i = 0; i < n; i++) seen.set(list[i].slice(1), i * 4);
    this.geo.instanceCount = n; this.dark.instanceCount = nc; for (const [a, k] of [[this.seen, n], [this.cast, nc]]) { a.clearUpdateRanges(); a.addUpdateRange(0, k * 4); a.needsUpdate = true; } this.count = n;
  }
  dispose() { for (const k of ['axH', 'axNm', 'axBio', 'axMsk']) { U[k].value?.dispose(); U[k].value = null; } this.geo.dispose(); this.dark.dispose(); this.mat.dispose(); this.caster.customDepthMaterial.dispose(); this.caster.material.dispose(); }
}
const _p = [0, 0, 0], _a = new T.Vector3(), _b = new T.Vector3(), _u = new T.Vector3(), _v = new T.Vector3(), _d = new T.Vector3(), _q = new T.Vector3(), _r = new T.Vector3(), _f = new T.Frustum(), _m = new T.Matrix4(), _s = new T.Sphere(), _list = [];
