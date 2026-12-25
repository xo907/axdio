/* Axdio — The planet: trees far away, to the horizon, as flat pictures of themselves: all of them in one draw call. The pictures
   are taken here, once, by the graphics card from the coarsest models: 14 looks at each (round it from eye level, from a hill,
   from above), colour and cover in one, which way its leaves face and how open they are in the other, so far woods are lit
   like near ones and take on the seasons' colours too. */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { KINDS } from '/web/app/planet/nature/species.js';
import { Pack, unpack } from '/web/app/planet/nature/models.js';
import { FU, DITHER, CUT, LEAN, THROUGH } from '/web/app/planet/nature/look.js';
import { BARKS, LAYERS } from '/web/app/planet/assets/flora/sets.js';
const RINGS = [[8, 7], [4, 38], [2, 72]], VIEWS = 14, RAD = Math.PI / 180, { sin, cos, ceil, sqrt, max, min } = Math;       // looks round it, from how many degrees up
const SHOTS = RINGS.flatMap(([n, e], r) => Array.from({ length: n }, (_, i) => ({ r, a: i / n * 2 * Math.PI, e: e * RAD })));
export const PU = { flPic: { value: null }, flPic2: { value: null }, flBox: { value: null }, flGrid: { value: new T.Vector4(1, 1, 0, 0) } };       // pictures; measures of each model; tiles across and down, a tile's edge that isn't used, smallest size to look at
const TAKE = [/* glsl */`
in vec4 tint, what; uniform mat4 view; uniform vec4 box; uniform float s; out vec2 vU; out vec4 vT; out vec3 vN, vE; flat out int vL; out float vW;
void main() { vU = uv; vT = tint; vN = normal; vL = int(what.x * 255. + .5); vW = what.w; vec4 p = view * vec4(position * s, 1.); vE = view[2].xyz; gl_Position = vec4(p.x / box.x, p.y / box.y, -p.z / 60., 1.); }`, /* glsl */`
precision highp float; precision highp sampler2DArray; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; in vec2 vU; in vec4 vT; in vec3 vN, vE; flat in int vL; in float vW; uniform sampler2DArray flC;
vec2 oct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 p = n.y >= 0. ? n.xz : (1. - abs(n.zx)) * vec2(n.x >= 0. ? 1. : -1., n.z >= 0. ? 1. : -1.); return p * .5 + .5; }
void main() { bool leaf = vL >= ${BARKS}; vec4 c = texture(flC, vec3(leaf ? vU : (vU - .25) * 32., vL)); if (leaf && c.a < ${CUT}) discard; vec3 t = vT.rgb * vT.rgb * (vT.rgb * .305306011 + .682171111) + vT.rgb * .012522878;
  if (leaf) { float own = (vW > .5 ? .5 : vW * 2.) - .5; c.rgb *= t * (1. + own * .34) * mix(vec3(1.), vec3(1.16, 1., .7), own * .6); } else { c.rgb *= t; if (vW > .02) c.rgb = mix(c.rgb, texture(flC, vec3((vU - .25) * 41.9, 2.)).rgb, smoothstep(.36, .64, vW * 1.15)); }
  o0 = vec4(sqrt(clamp(c.rgb, 0., 1.)), 1.); o1 = vec4(oct(normalize(vN)), vT.a, leaf ? 1. : 0.); }`];
const LESS = [`out vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0., 1.); }`, /* glsl */`
precision highp float; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; uniform sampler2D a, b; uniform ivec4 at; void main() { ivec2 p = (ivec2(gl_FragCoord.xy) - at.xy) * at.z; vec4 c = vec4(0.), d = vec4(0.); for (int j = 0; j < at.z; j++) for (int i = 0; i < at.z; i++) { vec4 e = texelFetch(a, p + ivec2(i, j), 0); c += e; d += texelFetch(b, p + ivec2(i, j), 0) * e.a; } float n = float(at.z * at.z); o0 = c / n; o1 = d / n; }`];
/* Where a tree's picture stands and which it is. */
const STAND = /* glsl */`
attribute vec4 here, how, more; uniform highp sampler2D flKind, flBox; uniform vec4 flSeason, flEye, flGrid; flat out vec3 fX, fY; flat out vec4 fTurn, fHow; flat out float fPick; varying vec4 fUv;
vec2 flTile(float model, int ring, float az, vec2 c) { int n = ring == 0 ? 8 : ring == 1 ? 4 : 2, first = ring == 0 ? 0 : ring == 1 ? 8 : 12; int k = int(mod(az, float(n))); float i = model * ${VIEWS}. + float(first + k); vec2 t = vec2(mod(i, flGrid.x), floor(i / flGrid.x)); return (t + .5 + c * (.5 - flGrid.z)) / flGrid.xy; }
void flStand(vec3 eye, bool sun, out vec3 P, out vec3 W) {
  float size = here.w, model = floor(more.w * 255. + .5); vec4 b = texelFetch(flBox, ivec2(0, int(model)), 0), b2 = texelFetch(flBox, ivec2(1, int(model)), 0); vec3 up = normalize(here.xyz), e = normalize(cross(abs(up.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), up)), f = cross(up, e);
  float an = how.x * 6.2831853; vec3 X = e * cos(an) + f * sin(an), W0 = here.xyz; if (axK > 0.) { W0 = axWarp(here.xyz); X = axTurn(X, here.xyz); up = axTurn(up, here.xyz); } vec3 Z = cross(X, up); fX = X; fY = up;
  float mid = (b.y + b.z) * .5 * size, far = length(W0 - flEye.xyz) * flEye.w / size; vec3 V = sun ? eye : normalize(eye - W0 - up * mid), L = vec3(dot(V, X), dot(V, up), dot(V, Z)); float el = asin(clamp(L.y, -1., 1.)) * 57.29578, az = atan(L.x, L.z) / 6.2831853 + 1.;
  int ring = el < 21. ? 0 : el < 56. ? 1 : 2; float th = ring == 0 ? ${(7 * RAD).toFixed(5)} : ring == 1 ? ${(38 * RAD).toFixed(5)} : ${(72 * RAD).toFixed(5)}, n = ring == 0 ? 8. : ring == 1 ? 4. : 2., k = az * n, k0 = floor(k), t = smoothstep(.3, .7, k - k0); vec2 c = position.xy;
  fUv = vec4(flTile(model, ring, k0, c), flTile(model, ring, k0 + 1., c)); fPick = t; vec3 R = normalize(cross(up, V)), U = cross(V, R); vec2 h = vec2(b.x, (b.z - b.y) * .5 * cos(th) + b.x * sin(th)) * size; vec3 o = R * c.x * h.x + U * c.y * h.y;
  P = here.xyz * (1. + mid / length(here.xyz)) + o; W = W0 + up * mid + o; if (!sun) W += V * b.x * size * .25; fHow = vec4(clamp((far / b.w - .88) / .12, 0., 1.), size, how.w, b2.y); if (!sun && fHow.x <= 0.) W = W0;
  vec4 always = more.y < .17 ? vec4(1., 0., 0., 0.) : more.y < .5 ? vec4(0., 1., 0., 0.) : more.y < .84 ? vec4(0., 0., 1., 0.) : vec4(0., 0., 0., 1.), se = mix(always, flSeason, more.x); int row = int(b2.x + .5); vec4 k2 = texelFetch(flKind, ivec2(2, row), 0), k3 = texelFetch(flKind, ivec2(3, row), 0), k4 = texelFetch(flKind, ivec2(4, row), 0);
  float old = clamp((se.z + se.w) * 1.75 - how.w * .75 * .75, 0., 1.); fTurn = vec4(0.); if (old > 0. && k2.w > 0.) fTurn = vec4(mix(k2.rgb, k3.rgb, clamp(how.w * 1.5 - .4, 0., 1.)) / b2.z, old); else if (se.x > 0. && k4.w > 0.) fTurn = vec4(k4.rgb / b2.z, se.x * .85);
}`;
const PLACE = `vec3 axP, axW; flStand(EYE, axP, axW); vec4 mvPosition = vec4(mat3(viewMatrix) * (axK > 0. ? axW - axEye() : axW - cameraPosition), 1.); gl_Position = projectionMatrix * mvPosition;`;
const LOOK = /* glsl */`flat in vec3 fX, fY; flat in vec4 fTurn, fHow; flat in float fPick; varying vec4 fUv; uniform sampler2D flPic, flPic2; uniform vec4 flGrid; float flThin = 0.; vec3 flNor;
${DITHER}
vec3 flUnoct(vec2 e) { e = e * 2. - 1.; vec3 v = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); if (v.y < 0.) v.xz = (1. - abs(v.zx)) * vec2(v.x >= 0. ? 1. : -1., v.z >= 0. ? 1. : -1.); return normalize(v); }`;
const _c = new T.Color();
export class Far {
  constructor(flora) { this.flora = flora; this.q = flora.q; this.models = []; this.ids = new Map(); this.n = 0; }
  async open() {
    this.pack = await Pack.get('far'); const { q } = this; KINDS.forEach((k, row) => { const all = this.pack.head[k.key]; all?.forEach((data, shape) => { this.ids.set(row * 8 + shape, this.models.length); this.models.push({ row, shape, data }); }); }); const n = this.models.length * VIEWS; if (!n) return this;
    const px = this.px = [0, 64, 96, 128, 192][q.tex < 1024 ? (q.msaa ? 2 : 1) : q.flora > 1 ? 4 : 3], across = this.across = Math.floor(min(4096, this.flora.e.r.capabilities.maxTextureSize) / px), down = this.down = ceil(n / across), w = min(n, across); this.across = w; const o = { count: 2, depthBuffer: false, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true };
    this.sheet = new T.WebGLRenderTarget(w * px, down * px, o); PU.flPic.value = this.sheet.textures[0]; PU.flPic2.value = this.sheet.textures[1]; for (const t of this.sheet.textures) t.anisotropy = 1; PU.flGrid.value.set(w, down, 2.5 / px, 0);
    const b = new Float32Array(this.models.length * 8); this.models.forEach(({ row, data: d }, i) => { const k = KINDS[row]; b.set([d.r, d.low, d.top, k.lod.at(-1), row, 0, this.light(d), 0], i * 8); }); const t = PU.flBox.value = new T.DataTexture(b, 2, this.models.length, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
    this.todo = SHOTS.length * this.models.length; this.build(); return this;
  }
  // How light the leaves in a model's picture are on the whole (what the seasons' colours are measured by).
  light(d) { const l = unpack(d.lod[0], this.pack.bytes).parts.what.array, n = new Map(); for (let i = 0; i < l.length; i += 4) if (l[i] >= BARKS) n.set(l[i], (n.get(l[i]) || 0) + 1); const [k] = [...n].sort((a, b) => b[1] - a[1])[0] || [BARKS], a = LAYERS[k].avg; return a[0] * .27 + a[1] * .62 + a[2] * .11; }
  build() {
    const g = this.g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(12).fill(1), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0; const { q } = this, rich = q.maps.length > 1;
    const m = this.mat = new (rich ? T.MeshStandardMaterial : T.MeshLambertMaterial)({ ...(rich ? { roughness: .78, metalness: 0 } : {}), side: T.DoubleSide }); m.alphaToCoverage = q.msaa > 0; m.defines = { ...m.defines, AX_OWN_NORMAL: 1 };
    hook(m, s => { Object.assign(s.uniforms, FU, PU); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + STAND, '#include <defaultnormal_vertex>', 'vec3 transformedNormal = vec3(0., 0., 1.);', '#include <project_vertex>', PLACE.replace('EYE', 'flEye.xyz, false'));
      s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + LOOK + THROUGH, '#include <map_fragment>', `
{ float di = flDither(); if (di < 1. - fHow.x) discard; vec2 u = di < fPick ? fUv.zw : fUv.xy, gx = dFdx(fUv.xy), gy = dFdy(fUv.xy); float lo = min(log2(max(max(length(gx * vec2(textureSize(flPic, 0))), length(gy * vec2(textureSize(flPic, 0)))), 1.)), 3.); vec4 c = textureLod(flPic, u, lo), d = textureLod(flPic2, u, lo); float a = c.a * (1. + lo * .22);
${q.msaa > 0 ? 'a = clamp((a - .4) / max(fwidth(a), .12) + .5, 0., 1.); if (a < .02) discard;' : 'if (a < .42) discard;'}
vec3 rgb = c.rgb / max(c.a, .01); rgb *= rgb; d /= max(c.a, .01); float leaf = smoothstep(.3, .7, d.a); rgb = mix(rgb, fTurn.rgb * dot(rgb, vec3(.27, .62, .11)), fTurn.a * leaf) * (.92 + .16 * fHow.z); flThin = leaf * .75; vec3 n = flUnoct(d.xy); flNor = normalize(mat3(viewMatrix) * (fX * n.x + fY * n.y + cross(fX, fY) * n.z)); diffuseColor = vec4(rgb, a); axOcc = d.z * .92 + .08; axLit = mix(.3, 1., smoothstep(.05, .5, d.z)); }`, '#include <normal_fragment_begin>', 'vec3 normal = flNor, nonPerturbedNormal = vec3(0., 0., 1.); float faceDirection = 1.;'); }, `far plants ${rich} ${q.msaa > 0}`);
    const mesh = this.mesh = new T.Mesh(g, m); mesh.name = 'far plants'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(2); mesh.visible = false; this.flora.group.add(mesh); this.room(4096);
  }
  room(max) { const h = new Float32Array(max * 4), w = new Uint8Array(max * 8); if (this.h) { h.set(this.h); w.set(this.w); } this.h = h; this.w = w; this.max = max; this.ha = new T.InstancedBufferAttribute(h, 4); this.wa = new T.InstancedInterleavedBuffer(w, 8, 1); this.g.setAttribute('here', this.ha); this.g.setAttribute('how', new T.InterleavedBufferAttribute(this.wa, 4, 0, true)); this.g.setAttribute('more', new T.InterleavedBufferAttribute(this.wa, 4, 4, true)); }
  // Trees that have come into being: they stay.
  add(c) {
    if (!this.g) return; let added = 0; const from = this.n; for (const [row, shape, at, n] of c.runs) { const id = this.ids.get(row * 8 + shape); if (id === undefined) continue; while (this.n + n > this.max) this.room(this.max * 2); this.h.set(c.here.subarray(at * 4, (at + n) * 4), this.n * 4); this.w.set(c.how.subarray(at * 8, (at + n) * 8), this.n * 8); for (let i = 0; i < n; i++) this.w[(this.n + i) * 8 + 7] = id; this.n += n; added += n; }
    if (added) { this.ha.addUpdateRange(from * 4, added * 4); this.ha.needsUpdate = true; this.wa.addUpdateRange(from * 8, added * 8); this.wa.needsUpdate = true; this.g.instanceCount = this.n; this.mesh.visible = !this.todo; }
  }
  /* Takes some pictures (a few a frame). */
  take(many = 6) {
    if (!this.todo) return; const r = this.flora.e.r, { px } = this, ss = this.q.msaa ? 4 : 3, was = r.getRenderTarget(), auto = r.autoClear, alpha = r.getClearAlpha(); r.getClearColor(_c);
    if (!this.big) { this.big = new T.WebGLRenderTarget(px * ss, px * ss, { count: 2, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.cam = new T.Camera(); const mk = ([v, f], u, more) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: v, fragmentShader: f, uniforms: u, side: T.DoubleSide, ...more }); this.shot = mk(TAKE, { flC: FU.flC, view: { value: new T.Matrix4() }, box: { value: new T.Vector4() }, s: { value: 1 } }); this.less = mk(LESS, { a: { value: this.big.textures[0] }, b: { value: this.big.textures[1] }, at: { value: new T.Vector4() } }, { depthTest: false, depthWrite: false, blending: T.NoBlending }); this.body = new T.Mesh(new T.BufferGeometry(), this.shot); this.body.frustumCulled = false; this.flat = new T.Mesh(new T.PlaneGeometry(2, 2), this.less); this.flat.frustumCulled = false; for (const t of this.sheet.textures) t.generateMipmaps = false; }
    r.setClearColor(0, 0); for (let i = 0; i < many && this.todo; i++) {
      const id = --this.todo, mi = (id / VIEWS) | 0, m = this.models[mi], v = SHOTS[id % VIEWS], d = m.data, mid = (d.low + d.top) / 2; if (this.now !== mi) { this.now = mi; this.body.geometry.dispose(); const g = this.body.geometry = new T.BufferGeometry(), u = unpack(d.lod[0], this.pack.bytes); for (const [k, a] of Object.entries(u.parts)) g.setAttribute(k, a); g.setIndex(u.index); }
      const V = new T.Vector3(sin(v.a) * cos(v.e), sin(v.e), cos(v.a) * cos(v.e)), X = new T.Vector3(cos(v.a), 0, -sin(v.a)), U = V.clone().cross(X), u = this.shot.uniforms; u.view.value.set(X.x, X.y, X.z, 0, U.x, U.y, U.z, -mid * U.y, V.x, V.y, V.z, -mid * V.y, 0, 0, 0, 1); u.box.value.set(d.r, (d.top - d.low) / 2 * cos(v.e) + d.r * sin(v.e), 0, 0).multiplyScalar(1 / (1 - 5 / px)); u.s.value = d.s;
      r.autoClear = true; r.setRenderTarget(this.big); r.render(this.body, this.cam); const x = id % this.across * px, y = ((id / this.across) | 0) * px; this.less.uniforms.at.value.set(x, y, ss, 0); this.sheet.viewport.set(x, y, px, px); this.sheet.scissor.set(x, y, px, px); this.sheet.scissorTest = true; if (!this.todo) for (const t of this.sheet.textures) t.generateMipmaps = true; r.autoClear = false; r.setRenderTarget(this.sheet); r.render(this.flat, this.cam);
    }
    r.autoClear = auto; r.setClearColor(_c, alpha); r.setRenderTarget(was); if (!this.todo) { this.big.dispose(); this.shot.dispose(); this.less.dispose(); this.body.geometry.dispose(); this.flat.geometry.dispose(); this.big = null; this.mesh.visible = this.n > 0; }
  }
  dispose() { this.g?.dispose(); this.mat?.dispose(); this.sheet?.dispose(); this.big?.dispose(); PU.flBox.value?.dispose(); }
}
