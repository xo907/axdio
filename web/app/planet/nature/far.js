/* Axdio — The planet: trees far away, to the horizon, as flat pictures of themselves: all of them in one draw call. The pictures
   are taken here, once, by the graphics card from the coarsest models: 14 looks at each (round it from eye level, from a hill,
   from above), colour and cover in one, which way its leaves face and how open they are in the other, so far woods are lit
   like near ones and take on the seasons' colours too. Seen from so far a crown is one big shape with smaller ones on it:
   the pictures bend the leaves' normals towards that shape and let less light into its depth. */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { KINDS } from '/web/app/planet/nature/species.js';
import { Pack, unpack } from '/web/app/planet/nature/models.js';
import { FU, FADE, DITHER, CUT, SINCE, THROUGH, CROWN } from '/web/app/planet/nature/look.js';
import { BARKS, LAYERS } from '/web/app/planet/assets/flora/sets.js';
const RINGS = [[8, 7], [4, 38], [2, 72]], VIEWS = 14, RAD = Math.PI / 180, { sin, cos, ceil, sqrt, max, min } = Math;       // looks round it, from how many degrees up
const SHOTS = RINGS.flatMap(([n, e], r) => Array.from({ length: n }, (_, i) => ({ r, a: i / n * 2 * Math.PI, e: e * RAD })));
export const PU = { flPic: { value: null }, flPic2: { value: null }, flBox: { value: null } };       // colour and cover; the rest, half as big; each model's measures and where its tiles are
const TAKE = [/* glsl */`
in vec4 tint, what; uniform mat4 view; uniform vec4 box, crown; uniform float s, light; out vec2 vU; out vec4 vT; out vec3 vN, vE; flat out int vL; out float vW;
void main() { vU = uv; vT = vec4(tint.rgb * light, tint.a); vN = normal; vL = int(what.x * 255. + .5); vW = what.w; vec4 p = view * vec4(position * s, 1.); vE = (position * s - vec3(0., crown.x, 0.)) / crown.zyz; gl_Position = vec4(p.x / box.x, p.y / box.y, -p.z / 60., 1.); }`, /* glsl */`
precision highp float; precision highp sampler2DArray; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; in vec2 vU; in vec4 vT; in vec3 vN, vE; flat in int vL; in float vW; uniform sampler2DArray flC; const float FLL[${LAYERS.length}] = float[${LAYERS.length}](${LAYERS.map(l => (l.avg[0] * .27 + l.avg[1] * .62 + l.avg[2] * .11).toFixed(4)).join(', ')});
vec2 oct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 p = n.y >= 0. ? n.xz : (1. - abs(n.zx)) * vec2(n.x >= 0. ? 1. : -1., n.z >= 0. ? 1. : -1.); return p * .5 + .5; }
void main() { bool leaf = vL >= ${BARKS}; vec4 c = texture(flC, vec3(leaf ? vU : (vU - .25) * 32., vL)); if (leaf && c.a < ${CUT}) discard; vec3 t = vT.rgb * vT.rgb * (vT.rgb * .305306011 + .682171111) + vT.rgb * .012522878;
  vec3 n = normalize(vN); float open = vT.a; if (leaf) { float own = (vW > .5 ? .5 : vW * 2.) - .5, q = length(vE), l = dot(c.rgb, vec3(.27, .62, .11)) / FLL[vL]; c.rgb *= t * (1. + own * .12); if (vL >= ${CROWN[0]} && vL <= ${CROWN[1]}) c.rgb *= mix(.66, 1.16, smoothstep(0., .85, fract(vU.y * 2.))); vec3 whole = normalize(vE + vec3(0., .12, 0.)); n = normalize(mix(n, whole, .5)); open = clamp(open * mix(.5, 1.2, smoothstep(.45, 1.05, q)) * (.92 + .22 * whole.y) * (.72 + .28 * l), 0., 1.); } else { c.rgb *= t; if (vW > .02) c.rgb = mix(c.rgb, texture(flC, vec3((vU - .25) * 41.9, 2.)).rgb, smoothstep(.36, .64, vW * 1.15)); }
  o0 = vec4(sqrt(clamp(c.rgb, 0., 1.)), 1.); o1 = vec4(oct(n), open, leaf ? 1. : 0.); }`];
// Makes them smaller, into their tile. Where nothing is, the second picture takes over what's next to it, so edges aren't lit wrongly.
const LESS = [`void main() { gl_Position = vec4(position.xy, 0., 1.); }`, /* glsl */`
precision highp float; layout(location = 0) out vec4 o; uniform sampler2D a, b; uniform ivec4 at; vec4 sum(ivec2 p, int from, int to, int by) { ivec2 m = textureSize(a, 0) - 1; vec4 s = vec4(0.); float w = 0.; for (int j = from; j < to; j += by) for (int i = from; i < to; i += by) { ivec2 q = clamp(p + ivec2(i, j), ivec2(0), m); vec4 e = texelFetch(a, q, 0); s += at.w == 0 ? e : texelFetch(b, q, 0) * e.a; w += at.w == 0 ? 1. : e.a; } return w > 0. ? s / w : vec4(-1.); }
void main() { ivec2 p = (ivec2(gl_FragCoord.xy) - at.xy) * at.z; o = sum(p, 0, at.z, 1); if (o.a < 0. || o.b < 0.) o = sum(p, -2 * at.z, 3 * at.z, max(1, at.z / 2)); if (o.b < 0.) o = vec4(.5, .5, .75, 1.); }`];
/* Where a tree's picture stands and which it is. */
const STAND = /* glsl */`
attribute vec4 here, how, more; attribute float since; uniform highp sampler2D flKind, flBox; uniform vec4 flSeason; uniform vec3 flEye; uniform float axTime; flat out vec3 fX, fY; flat out vec4 fTurn, fHow; flat out float fPick; varying vec4 fUv;
${SINCE}
vec2 flTile(vec4 at, float edge, int ring, float az, vec2 c) { int n = ring == 0 ? 8 : ring == 1 ? 4 : 2, first = ring == 0 ? 0 : ring == 1 ? 8 : 12; return at.xy + (vec2(first + int(mod(az, float(n))), 0) + .5 + c * (.5 - edge)) * at.zw; }
void flStand(vec3 eye, bool sun, out vec3 P, out vec3 W) {
  float size = here.w, model = floor(more.w * 255. + .5); vec4 b = texelFetch(flBox, ivec2(0, int(model)), 0), b2 = texelFetch(flBox, ivec2(1, int(model)), 0), b3 = texelFetch(flBox, ivec2(2, int(model)), 0); vec3 up = normalize(here.xyz), e = normalize(cross(abs(up.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), up)), f = cross(up, e);
  float an = how.x * 6.2831853; vec3 X = e * cos(an) + f * sin(an), W0 = here.xyz; if (axK > 0.) { W0 = axWarp(here.xyz); X = axTurn(X, here.xyz); up = axTurn(up, here.xyz); } vec3 Z = cross(X, up); fX = X; fY = up;
  float mid = (b.y + b.z) * .5 * size; vec3 V = sun ? eye : normalize(eye - W0 - up * mid), L = vec3(dot(V, X), dot(V, up), dot(V, Z)); float el = asin(clamp(L.y, -1., 1.)) * 57.29578, az = atan(L.x, L.z) / 6.2831853 + 1.;
  int ring = el < 21. ? 0 : el < 56. ? 1 : 2; float th = ring == 0 ? ${(7 * RAD).toFixed(5)} : ring == 1 ? ${(38 * RAD).toFixed(5)} : ${(72 * RAD).toFixed(5)}, n = ring == 0 ? 8. : ring == 1 ? 4. : 2., k = az * n, k0 = floor(k), t = smoothstep(.485, .515, k - k0); vec2 c = position.xy;
  fUv = vec4(flTile(b3, b2.w, ring, k0, c), flTile(b3, b2.w, ring, k0 + 1., c)); fPick = t; vec3 R = normalize(cross(up, V)), U = cross(V, R); vec2 h = vec2(b.x, (b.z - b.y) * .5 * cos(th) + b.x * sin(th)) * size; vec3 o = R * c.x * h.x + U * c.y * h.y;
  P = here.xyz * (1. + mid / length(here.xyz)) + o; W = W0 + up * mid + o; W += V * b.x * size * (sun ? -.7 : .25); fHow = vec4(flSince(since), how.w, more.z); if (!sun && min(fHow.x, fHow.y) <= 0.) W = W0;
  vec4 always = more.y < .17 ? vec4(1., 0., 0., 0.) : more.y < .5 ? vec4(0., 1., 0., 0.) : more.y < .84 ? vec4(0., 0., 1., 0.) : vec4(0., 0., 0., 1.), se = mix(always, flSeason, more.x); int row = int(b2.x + .5); vec4 k2 = texelFetch(flKind, ivec2(2, row), 0), k3 = texelFetch(flKind, ivec2(3, row), 0), k4 = texelFetch(flKind, ivec2(4, row), 0);
  float old = clamp((se.z + se.w) * 1.75 - how.w * .75 * .75, 0., 1.); fTurn = vec4(0.); if (old > 0. && k2.w > 0.) fTurn = vec4(mix(k2.rgb, k3.rgb, clamp(how.w * 1.5 - .4, 0., 1.)) / b2.z, old); else if (se.x > 0. && k4.w > 0.) fTurn = vec4(k4.rgb / b2.z, se.x * .85);
}`;
const PLACE = `vec3 axP, axW; flStand(EYE, axP, axW); vec4 mvPosition = vec4(mat3(viewMatrix) * (axK > 0. ? axW - axEye() : axW - cameraPosition), 1.); gl_Position = projectionMatrix * mvPosition;`;
const LOOK = /* glsl */`flat in vec3 fX, fY; flat in vec4 fTurn, fHow; flat in float fPick; varying vec4 fUv; uniform sampler2D flPic, flPic2; float flThin = 0.; vec3 flNor;
${DITHER}
vec3 flUnoct(vec2 e) { e = e * 2. - 1.; vec3 v = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); if (v.y < 0.) v.xz = (1. - abs(v.zx)) * vec2(v.x >= 0. ? 1. : -1., v.z >= 0. ? 1. : -1.); return normalize(v); }`;
const _c = new T.Color();
export class Far {
  constructor(flora) { this.flora = flora; this.q = flora.q; this.models = []; this.ids = new Map(); this.n = 0; }
  async open() {
    this.pack = await Pack.get('far'); const { q } = this; KINDS.forEach((k, row) => { const all = this.pack.head[k.key]; if (all) for (let shape = 0; shape < (k.shapes || 1); shape++) { const data = all[shape]; this.ids.set(row * 8 + shape, data ? this.models.length : this.ids.get(row * 8 + shape % all.length)); if (data) this.models.push({ row, shape, data }); } }); if (!this.models.length) return this;
    // Every model gets a row of tiles, as big as it's seen where it becomes a picture; high ones first, low ones fill up what's left beside them.
    const W = min(4096, this.flora.e.r.capabilities.maxTextureSize), sharp = q.tex < 1024 ? (q.msaa ? 800 : 500) : q.flora > 1 ? 1700 : 1100, rows = []; let H = 0; for (const m of this.models) { const k = KINDS[m.row], d = m.data; m.px = min(Math.floor(W / VIEWS / 16), max(2, ceil(sharp * max(2 * d.r, d.top - d.low) * k.size[1] / k.lod.at(-1) / 16))) * 16; }
    for (const m of [...this.models].sort((a, b) => b.px - a.px)) { let r = rows.find(r => r.x + m.px * VIEWS <= W); if (!r) { rows.push(r = { x: 0, y: H }); H += m.px; } m.x = r.x; m.y = r.y; r.x += m.px * VIEWS; }
    const o = { depthBuffer: false, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, generateMipmaps: true }; this.sheets = [new T.WebGLRenderTarget(W, H, o), new T.WebGLRenderTarget(W / 2, H / 2, o)]; PU.flPic.value = this.sheets[0].texture; PU.flPic2.value = this.sheets[1].texture;
    const b = new Float32Array(this.models.length * 12); this.models.forEach(({ row, data: d, x, y, px }, i) => b.set([d.r, d.low, d.top, KINDS[row].lod.at(-1), row, 0, this.light(d), 2.5 / px, x / W, y / H, px / W, px / H], i * 12)); const t = PU.flBox.value = new T.DataTexture(b, 3, this.models.length, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
    this.todo = SHOTS.length * this.models.length; this.build(); return this;
  }
  // How light the leaves in a model's picture are on the whole (what the seasons' colours are measured by).
  light(d) { const l = unpack(d.lod[0], this.pack.bytes).parts.what.array, n = new Map(); for (let i = 0; i < l.length; i += 4) if (l[i] >= BARKS) n.set(l[i], (n.get(l[i]) || 0) + 1); const [k] = [...n].sort((a, b) => b[1] - a[1])[0] || [BARKS], a = LAYERS[k].avg; return a[0] * .27 + a[1] * .62 + a[2] * .11; }
  build() {
    const g = this.g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(12).fill(1), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0; const { q } = this, rich = q.maps.length > 1;
    const m = this.mat = new (rich ? T.MeshStandardMaterial : T.MeshLambertMaterial)({ ...(rich ? { roughness: .78, metalness: 0 } : {}), side: T.DoubleSide }); m.alphaToCoverage = q.msaa > 0; m.defines = { ...m.defines, AX_OWN_NORMAL: 1 };
    hook(m, s => { Object.assign(s.uniforms, FU, PU); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + STAND, '#include <defaultnormal_vertex>', 'vec3 transformedNormal = vec3(0., 0., 1.);', '#include <project_vertex>', PLACE.replace('EYE', 'flEye, false'));
      s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + LOOK + THROUGH, '#include <map_fragment>', `
{ float di = flDither(); if (di >= fHow.y || di < 1. - fHow.x) discard; vec2 u = di < fPick ? fUv.zw : fUv.xy, gx = dFdx(fUv.xy), gy = dFdy(fUv.xy); float lo = min(log2(max(max(length(gx * vec2(textureSize(flPic, 0))), length(gy * vec2(textureSize(flPic, 0)))), 1.)), 4.); vec4 c = textureLod(flPic, u, lo), d = textureLod(flPic2, u, max(lo - 1., 0.)); float a = c.a * (1. + lo * .22);
${q.msaa > 0 ? 'a = clamp((a - .4) / max(fwidth(a), .12) + .5, 0., 1.); if (a < .02) discard;' : 'if (a < .42) discard;'}
vec3 rgb = c.rgb / max(c.a, .01); rgb *= rgb; float leaf = smoothstep(.3, .7, d.a); rgb = mix(rgb * mix(vec3(1.), flOwn(fHow.z), leaf), fTurn.rgb * dot(rgb, vec3(.27, .62, .11)), fTurn.a * leaf); rgb *= mix(vec3(1.), mix(vec3(.96, 1.08, .7), vec3(1.), smoothstep(.1, .8, d.z)), leaf); vec3 n = flUnoct(d.xy); if (fHow.w > .01) rgb = mix(rgb, vec3(.84, .88, .95), smoothstep(.3, .95, fHow.w * (n.y * .75 + .05 + (d.z - .4) * .9))); flThin = leaf * .75 * (1. - fHow.w * .7); flNor = normalize(mat3(viewMatrix) * (fX * n.x + fY * n.y + cross(fX, fY) * n.z)); diffuseColor = vec4(rgb, a); axOcc = d.z * .92 + .08; axLit = mix(.3, 1., smoothstep(.05, .5, d.z)); }`, '#include <normal_fragment_begin>', 'vec3 normal = flNor, nonPerturbedNormal = vec3(0., 0., 1.); float faceDirection = 1.;'); }, `far plants ${rich} ${q.msaa > 0}`);
    const mesh = this.mesh = new T.Mesh(g, m); mesh.name = 'far plants'; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(2); mesh.visible = false; this.flora.group.add(mesh); this.room(4096);
    // In the wide shadow maps too: pictures turned to the light.
    if (q.maps.length > 2) { this.none = new T.MeshBasicMaterial({ side: T.DoubleSide }); const d = this.dark = hook(new T.MeshDepthMaterial({ side: T.DoubleSide }), s => { Object.assign(s.uniforms, FU, PU); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + STAND, '#include <project_vertex>', PLACE.replace('EYE', 'vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z), true')); s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec4 fUv; uniform sampler2D flPic;', '#include <map_fragment>', 'if (texture(flPic, fUv.xy).a < .45) discard;'); }, 'far plants dark');
      const shade = this.shade = new T.Mesh(g, this.none); shade.name = 'far plants dark'; shade.frustumCulled = false; shade.castShadow = true; shade.customDepthMaterial = d; shade.visible = false; shade.layers.set(10); shade.layers.enable(11); this.flora.group.add(shade); }
  }
  // The list of pictures that are drawn now: here and how as for models (its last byte: whose picture), since when it shows.
  room(max) { const h = new Float32Array(max * 4), w = new Uint8Array(max * 8), s = new Float32Array(max); if (this.h) { h.set(this.h); w.set(this.w); s.set(this.s); } this.h = h; this.w = w; this.s = s; this.max = max; const a = this.ha = new T.InstancedBufferAttribute(h, 4), b = this.wa = new T.InstancedInterleavedBuffer(w, 8, 1), c = this.sa = new T.InstancedBufferAttribute(s, 1); this.sent = [[a, 4], [b, 8], [c, 1]]; for (const k of [a, b, c]) k.setUsage(T.DynamicDrawUsage); this.g.setAttribute('here', a); this.g.setAttribute('how', new T.InterleavedBufferAttribute(b, 4, 0, true)); this.g.setAttribute('more', new T.InterleavedBufferAttribute(b, 4, 4, true)); this.g.setAttribute('since', c); }
  // The trees of a cell get ready to be pictures.
  add(c) {
    const at = []; let n = 0; for (const [row, shape, , k] of c.runs) { const id = this.ids.get(row * 8 + shape); at.push(id === undefined ? -1 : n); if (id !== undefined) n += k; } if (!n) return; const p = c.far = { n, at, h: new Float32Array(n * 4), w: new Uint8Array(n * 8), s: new Float32Array(n).fill(1e5) };
    c.runs.forEach(([row, shape, from, k], ri) => { const a = at[ri]; if (a < 0) return; p.h.set(c.here.subarray(from * 4, (from + k) * 4), a * 4); p.w.set(c.how.subarray(from * 8, (from + k) * 8), a * 8); for (let i = 0; i < k; i++) p.w[(a + i) * 8 + 7] = this.ids.get(row * 8 + shape); });
  }
  // A tree becomes a picture (on) or a model, from the moment t on.
  turn(c, ri, i, on, t) { const p = c.far; if (p && p.at[ri] >= 0) p.s[p.at[ri] + i] = on ? t : -t; }
  finish(c) { const p = c.far; if (p) for (let i = 0; i < p.n; i++) p.s[i] = p.s[i] < 0 ? -1e5 : 1e5; }
  // Lists a cell's trees; all: also those that are models just now (their pictures throw the shadows in the wide maps).
  put(c, now, all) { const p = c.far, { h, w, s } = p; while (this.n + p.n > this.max) this.room(this.max * 2); const H = this.h, W = this.w; for (let i = 0; i < p.n; i++) { const t = s[i]; if (t < 0 && !all && (now + t < 0 || now + t > FADE)) continue; const a = this.n * 4, b = this.n * 8, q = i * 4, r = i * 8; H[a] = h[q]; H[a + 1] = h[q + 1]; H[a + 2] = h[q + 2]; H[a + 3] = h[q + 3]; for (let k = 0; k < 8; k++) W[b + k] = w[r + k]; this.s[this.n++] = t; } }
  done() { const n = this.n; if (!this.g) return; this.g.instanceCount = n; if (n) for (const [a, k] of this.sent) { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true; } this.show(n > 0 && !this.todo); }
  show(on) { this.mesh.visible = on; if (this.shade) this.shade.visible = on; }
  /* Takes some pictures (a few a frame). */
  take(many = 6) {
    if (!this.todo) return; const r = this.flora.e.r, ss = this.q.msaa ? 4 : 3, was = r.getRenderTarget(), auto = r.autoClear, alpha = r.getClearAlpha(); r.getClearColor(_c);
    if (!this.big) { const most = max(...this.models.map(m => m.px)) * ss; this.big = new T.WebGLRenderTarget(most, most, { count: 2, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.cam = new T.Camera(); const mk = ([v, f], u, more) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: v, fragmentShader: f, uniforms: u, side: T.DoubleSide, ...more }); this.shot = mk(TAKE, { flC: FU.flC, view: { value: new T.Matrix4() }, box: { value: new T.Vector4() }, crown: { value: new T.Vector4() }, s: { value: 1 }, light: { value: 1 } }); this.less = mk(LESS, { a: { value: this.big.textures[0] }, b: { value: this.big.textures[1] }, at: { value: new T.Vector4() } }, { depthTest: false, depthWrite: false, blending: T.NoBlending }); this.body = new T.Mesh(new T.BufferGeometry(), this.shot); this.body.frustumCulled = false; this.flat = new T.Mesh(new T.PlaneGeometry(2, 2), this.less); this.flat.frustumCulled = false; for (const s of this.sheets) s.texture.generateMipmaps = false; }
    r.setClearColor(0, 0); for (let i = 0; i < many && this.todo; i++) {
      const id = --this.todo, mi = (id / VIEWS) | 0, m = this.models[mi], v = SHOTS[id % VIEWS], d = m.data, px = m.px, mid = (d.low + d.top) / 2; if (this.now !== mi) { this.now = mi; this.body.geometry.dispose(); const g = this.body.geometry = new T.BufferGeometry(), u = unpack(d.lod[0], this.pack.bytes); for (const [k, a] of Object.entries(u.parts)) g.setAttribute(k, a); g.setIndex(u.index);
        const P = u.parts.position.array, W = u.parts.what.array, k = d.s / 32767; let lo = 1e9, hi = 0, r2 = 0; for (let j = 0; j < P.length; j += 4) if (W[j] >= BARKS) { const y = P[j + 1] * k; lo = min(lo, y); hi = max(hi, y); r2 = max(r2, P[j] ** 2 + P[j + 2] ** 2); } this.shot.uniforms.crown.value.set((lo + hi) / 2, max(.5, (hi - lo) / 2), max(.5, sqrt(r2) * k), 0); }
      const V = new T.Vector3(sin(v.a) * cos(v.e), sin(v.e), cos(v.a) * cos(v.e)), X = new T.Vector3(cos(v.a), 0, -sin(v.a)), U = V.clone().cross(X), u = this.shot.uniforms; u.view.value.set(X.x, X.y, X.z, 0, U.x, U.y, U.z, -mid * U.y, V.x, V.y, V.z, -mid * V.y, 0, 0, 0, 1); u.box.value.set(d.r, (d.top - d.low) / 2 * cos(v.e) + d.r * sin(v.e), 0, 0).multiplyScalar(1 / (1 - 5 / px)); u.s.value = d.s; u.light.value = d.t || 1;
      this.big.viewport.set(0, 0, px * ss, px * ss); r.autoClear = true; r.setRenderTarget(this.big); r.render(this.body, this.cam); r.autoClear = false;
      this.sheets.forEach((s, h) => { const x = (m.x + id % VIEWS * px) >> h, y = m.y >> h, w = px >> h; this.less.uniforms.at.value.set(x, y, ss << h, h); s.viewport.set(x, y, w, w); s.scissor.set(x, y, w, w); s.scissorTest = true; if (!this.todo) s.texture.generateMipmaps = true; r.setRenderTarget(s); r.render(this.flat, this.cam); });
    }
    r.autoClear = auto; r.setClearColor(_c, alpha); r.setRenderTarget(was); if (!this.todo) { this.big.dispose(); this.shot.dispose(); this.less.dispose(); this.body.geometry.dispose(); this.flat.geometry.dispose(); this.big = null; this.show(this.n > 0); }
  }
  dispose() { this.g?.dispose(); this.mat?.dispose(); this.dark?.dispose(); this.none?.dispose(); for (const s of this.sheets || []) s.dispose(); this.big?.dispose(); PU.flBox.value?.dispose(); }
}
