/* Axdio — What the party planet is painted with (loaded by party.js after three.js, before avatar.js and world.js).
   Surfaces (wood, stone, knitwear, bark…): their textures are worked out on the graphics card when the planet opens,
   so nothing has to be downloaded, and one material draws them all: every corner of a shape says what it's made of.
   Post is what happens to the picture afterwards: soft shade in the corners of things, light that glows, colours.
   window.AXStage */
(() => {
'use strict';
if (window.AXStage) return;
const T = window.THREE;

/* ---- Surfaces ---- */
// [texture, repeats per step, bumps, colour change], [roughness, metal, glow, soft edge light]
const SURF = {
  SKIN: [[0, 1.4, .1, .06], [.5, 0, 0, .55]], WOOD: [[1, .75, .55, .85], [.58, 0, 0, .1]], STONE: [[2, .55, 1.1, .8], [.82, 0, 0, .1]], KNIT: [[3, 1.9, .95, .6], [.92, 0, 0, .6]],
  TURF: [[4, .45, .9, .8], [.95, 0, 0, .2]], SAND: [[5, .5, .8, .7], [.95, 0, 0, .1]], HAIR: [[6, 1.5, .75, .55], [.42, 0, 0, .35]], WEAVE: [[7, 5.5, .5, .34], [.88, 0, 0, .5]],
  PLASTER: [[8, .5, .55, .4], [.9, 0, 0, .1]], BARK: [[9, .6, 1.5, 1], [.92, 0, 0, .1]], METAL: [[0, 1, .12, .05], [.24, 1, 0, 0]], GLOSS: [[0, 1, .04, .03], [.16, 0, 0, .3]],
  STEEL: [[0, 9, .16, .14], [.4, .92, 0, 0]], POLY: [[0, 26, .5, .1], [.6, 0, 0, .06]],
  GLOW: [[0, 1, 0, 0], [1, 0, 2.6, 0]], FUR: [[10, 3.4, .34, .3], [.94, 0, 0, 1]], MATTE: [[0, 2.4, .3, .12], [.68, 0, 0, .25]], LEAF: [[4, 1.2, .35, .35], [.55, 0, 0, .5]],
};
const names = Object.keys(SURF), S = Object.fromEntries(names.map((n, i) => [n, i])), LAYERS = 11;
const share = { tex: { value: null }, sa: { value: names.map(n => new T.Vector4(...SURF[n][0])) }, sb: { value: names.map(n => new T.Vector4(...SURF[n][1])) }, rim: { value: new T.Color('#fff') }, time: { value: 0 }, beat: { value: 0 }, up: { value: new T.Vector3(0, 1, 0) }, snow: { value: 0 }, see: { value: new T.Vector4(0, 0, 0, 0) } };

const NOISE = `
float h1(vec2 p, vec2 per){ p = mod(p, per); vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i,per), h1(i+vec2(1,0),per), f.x), mix(h1(i+vec2(0,1),per), h1(i+vec2(1,1),per), f.x), f.y); }
float fbm(vec2 p, vec2 per){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vn(p, per); p *= 2.; per *= 2.; a *= .5; } return s / .97; }
vec3 voro(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9., id = 0.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(x, y), c = i + g; vec2 o = vec2(h1(c, per), h1(c + 71.3, per)) * .8 + .1; float d = length(g + o - f); if (d < a) { b = a; a = d; id = h1(c + 13.7, per); } else if (d < b) b = d; } return vec3(a, b, id); }`;
// The textures, repeating without a seam: which way each point leans (r, g), lighter or darker (b), how high it is (a).
const PAINT = `precision highp float; varying vec2 u; uniform int layer; ${NOISE}
vec2 at(vec2 p){
  p = fract(p); float h = .5, c = .5;
  if (layer == 0) { h = .5 + .3 * (fbm(p * 24., vec2(24)) - .5); c = h; }
  else if (layer == 1) { float w = fbm(vec2(p.x * 4., p.y * 2.), vec2(4, 2)), r = .5 + .5 * sin((p.x * 7. + w * 3.2) * 6.2832), g = vn(vec2(p.x * 110. + w * 14., p.y * 5.), vec2(110, 5)), k = vn(vec2(p.x * 40. + w * 9., p.y * 2.), vec2(40, 2)); h = .45 * pow(r, .6) + .35 * g + .2 * k; c = .34 + .34 * h + .2 * (w - .5) + .1 * g; }
  else if (layer == 2) { float a = fbm(p * 5., vec2(5)), b = fbm(p * 26. + 3., vec2(26)), v = voro(p * 9., vec2(9)).x; h = a * .55 + b * .3 + (1. - v) * .15; c = .28 + .3 * a + .22 * b - .12 * smoothstep(.62, .74, vn(p * 60., vec2(60))); }
  else if (layer == 3) { float x = fract(p.x * 14.) - .5, y = fract(p.y * 16. + abs(x) * 1.15), q = 1. - pow(abs(abs(x) - .25) * 4., 2.); h = max(0., q) * pow(sin(y * 3.1416), .7); h = h * .85 + .15 * vn(p * 150., vec2(150)); c = .26 + .34 * h; }
  else if (layer == 4) { float a = fbm(p * 7., vec2(7)), b = vn(vec2(p.x * 64. + a * 7., p.y * 22.), vec2(64, 22)), d = vn(vec2(p.x * 26., p.y * 72. + a * 9.), vec2(26, 72)); h = a * .3 + max(b, d) * .7; c = .22 + .24 * a + .32 * max(b, d); }
  else if (layer == 5) { float a = fbm(p * 6., vec2(6)), g = vn(p * 170., vec2(170)); vec3 v = voro(p * 17., vec2(17)), w = voro(p * 8. + .5, vec2(8)); float s = step(.55, v.z) * smoothstep(.3, .1, v.x), l = step(.72, w.z) * smoothstep(.34, .16, w.x); h = a * .3 + g * .14 + s * .3 + l * .45; c = .3 + .24 * a + .1 * g + s * (v.z - .7) * .5 + l * (w.z - .84) * .9; }
  else if (layer == 6) { float a = vn(vec2(p.x * 9., p.y * 2.), vec2(9, 2)), b = vn(vec2(p.x * 54. + a * 5., p.y * 3.), vec2(54, 3)), d = vn(vec2(p.x * 128. + a * 9., p.y * 5.), vec2(128, 5)); h = a * .3 + b * .42 + d * .28; c = .22 + .56 * h; }
  else if (layer == 7) { vec2 q = p * 26.; float k = mod(floor(q.x) + floor(q.y), 2.); vec2 f = fract(q) - .5; float a = k > .5 ? 1. - 2.6 * f.x * f.x - .8 * f.y * f.y : 1. - 2.6 * f.y * f.y - .8 * f.x * f.x; h = clamp(a, 0., 1.) * .8 + .2 * vn(p * 160., vec2(160)); c = .3 + .24 * h + .06 * k; }
  else if (layer == 8) { float a = fbm(p * 5., vec2(5)), b = fbm(vec2(p.x * 11. + a * 3., p.y * 19.), vec2(11, 19)); h = a * .5 + smoothstep(.3, .75, b) * .5; c = .36 + .16 * h + .1 * a; }
  else if (layer == 10) { float a = fbm(p * 8., vec2(8)), b = fbm(p * 5. + 9., vec2(5)), t = vn(vec2(p.x * 90. + a * 16., p.y * 30. + b * 8.), vec2(90, 30)), v = vn(vec2(p.x * 40. + b * 12., p.y * 16. + a * 6.), vec2(40, 16)); h = t * .55 + v * .35 + a * .1; c = .24 + .3 * t + .18 * v + .08 * a; }
  else { float a = fbm(vec2(p.x * 5., p.y * 2.), vec2(5, 2)), r = abs(2. * fbm(vec2(p.x * 13. + a * 4., p.y * 3.), vec2(13, 3)) - 1.); h = smoothstep(0., .42, r) * .75 + .25 * fbm(p * 30., vec2(30)); c = .16 + .4 * h + .14 * a; }
  return vec2(h, c);
}
void main(){ float e = 1. / 512.; vec2 a = at(u); float hx = at(u + vec2(e, 0)).x, hy = at(u + vec2(0, e)).x; vec2 n = vec2(a.x - hx, a.x - hy) * 6.; gl_FragColor = vec4(clamp(n * .5 + .5, 0., 1.), clamp(a.y, 0., 1.), clamp(a.x, 0., 1.)); }`;

const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
class Quad {
  constructor(m) { this.scene = new T.Scene(); this.mesh = new T.Mesh(new T.PlaneGeometry(2, 2), m); this.mesh.frustumCulled = false; this.scene.add(this.mesh); }
  draw(r, target, layer) { r.setRenderTarget(target, layer); r.render(this.scene, quadCam); }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const VS = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fs, uniforms, o = {}) => new Quad(new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false, ...o }));

function textures(r, size) {
  const rt = new T.WebGLArrayRenderTarget(size, size, LAYERS, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy: Math.min(8, r.capabilities.getMaxAnisotropy()) });
  const q = pass(PAINT, { layer: { value: 0 } });
  for (let i = 0; i < LAYERS; i++) { rt.texture.generateMipmaps = i === LAYERS - 1; q.mesh.material.uniforms.layer.value = i; q.draw(r, rt, i); }
  r.setRenderTarget(null); q.dispose(); share.tex.value = rt.texture;
  return rt;
}

// Reads a surface from three sides at once, so any shape can wear it without being unwrapped first.
const SIDES = `
uniform mediump sampler2DArray axTex; uniform vec4 axA[${names.length}], axB[${names.length}]; uniform vec3 axRim; uniform float axTime, axBeat, axSnow; uniform vec3 axUp;
varying vec3 vP, vNo; varying float vS; flat varying mat3 vM;
vec4 axSides(vec3 p, vec3 n, float layer, out vec3 lean){ vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; vec4 a = texture(axTex, vec3(p.zy, layer)), b = texture(axTex, vec3(p.xz, layer)), c = texture(axTex, vec3(p.xy, layer)); vec2 x = a.xy * 2. - 1., y = b.xy * 2. - 1., z = c.xy * 2. - 1.; lean = w.x * vec3(0., x.y, x.x) + w.y * vec3(y.x, 0., y.y) + w.z * vec3(z.x, z.y, 0.); return a * w.x + b * w.y + c * w.z; }`;
const V_IN = `attribute float surf; varying vec3 vP, vNo; varying float vS; flat varying mat3 vM;`;
const V_SET = `vP = position; vNo = normal; vS = surf; mat3 axI = mat3(1.);
#ifdef USE_INSTANCING
  axI = mat3(instanceMatrix);
#endif
  vM = mat3(normalize(normalMatrix * axI[0]), normalize(normalMatrix * axI[1]), normalize(normalMatrix * axI[2]));`;
const swap = (s, list) => { for (const [a, b] of list) { if (!s.includes(a)) console.warn('stage: no ' + a); s = s.replace(a, b); } return s; };
function bind(sh, more = {}) { Object.assign(sh.uniforms, { axTex: share.tex, axA: share.sa, axB: share.sb, axRim: share.rim, axTime: share.time, axBeat: share.beat, axUp: share.up, axSnow: share.snow, axSee: share.see }, more); }
// What stands between the camera and whoever it follows goes see-through (planet.js sets axSee: the place looked at, in
// view space, and how much), and so does anything right in front of the lens. A dither, so it needs no sorting.
const SEE = `uniform vec4 axSee; float axB2(vec2 a){ a = floor(a); return fract(dot(a, vec2(.5, a.y * .75))); }
void axSeeThrough(){ if (axSee.w <= 0.) return; vec3 p = -vViewPosition, f = axSee.xyz; float L = length(f), t = dot(p, f) / (L * L), d = length(p - f * t), r = .16 + t * .62;
  float k = (1. - smoothstep(r * .6, r, d)) * smoothstep(.0, .06, t) * (1. - smoothstep(L - 1.2, L - .7, t * L)) * .82; k = max(k, 1. - smoothstep(.45, .95, length(p)));
  if (k * axSee.w > axB2(gl_FragCoord.xy * .5) * .25 + axB2(gl_FragCoord.xy) + .001) discard; }`;
// Left out where a discard would cost too much (the lowest quality level sets share.seeOff before anything is drawn).
const see = () => share.seeOff ? 'void axSeeThrough(){}' : SEE;
const RIM = `{ float nv = saturate(dot(normal, normalize(vViewPosition))); totalEmissiveRadiance += diffuseColor.rgb * axRim * axEdge * pow(1. - nv, 2.6) * .55; }`;
// The one material everything built from shapes is drawn with.
function surfaces(o = {}) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...o });
  m.onBeforeCompile = sh => {
    bind(sh);
    sh.vertexShader = swap(sh.vertexShader, [['#include <common>', '#include <common>\n' + V_IN], ['#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + V_SET]]);
    sh.fragmentShader = swap(sh.fragmentShader, [['#include <common>', '#include <common>\n' + SIDES + see()],
      ['#include <color_fragment>', `axSeeThrough();
#include <color_fragment>
  int axS = int(vS + .5); vec4 axK = axA[axS], axL = axB[axS]; vec3 axN = normalize(vNo), axLean; vec4 axT = axSides(vP * axK.y, axN, axK.x, axLean); float axEdge = axL.w;
  diffuseColor.rgb *= mix(1., axT.b * 2., axK.w);
  if (axS == ${S.STONE}) { float moss = smoothstep(.72, .98, axN.y * .45 + axT.a * .85); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16, .29, .1) * (.6 + axT.b), moss * .75); }
#ifndef AX_CLEAN
  // Snow (winter.js) lies on whatever faces the sky, but not on skin, hair, lights, metal or anything shiny.
  if (axSnow > 0. && axS != ${S.SKIN} && axS != ${S.HAIR} && axS != ${S.GLOW} && axS != ${S.METAL} && axS != ${S.STEEL} && axS != ${S.GLOSS}) { vec3 axU = normalize(-vViewPosition - viewMatrix[3].xyz); float snow = axSnow * smoothstep(.42, .8, dot(normalize(vM * axN), axU) + (axT.a - .5) * .45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .94, 1.) * (.9 + axT.b * .16), snow); }
#endif`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(axL.x + (.5 - axT.a) * .22 * axK.w, .05, 1.);'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = axL.y;'],
      ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#ifndef FLAT_SHADED
  normal = normalize(vM * (axN + axLean * axK.z)) * faceDirection;
#endif`],
      ['#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * axL.z; if (axL.z > 0.) diffuseColor.rgb *= .1;\n  ${RIM}
  if (axS == ${S.SKIN}) { float nv = saturate(dot(normal, normalize(vViewPosition))); totalEmissiveRadiance += diffuseColor.rgb * vec3(.34, .1, .06) * (1. - nv) * axRim; }`]]);
  };
  m.customProgramCacheKey = () => 'ax-surfaces' + (share.seeOff ? '-0' : '');
  return m;
}
const mat = surfaces();
// The same, for what snow should never cover: people, and the boards and cloth of the games.
const clean = surfaces(); clean.defines = { AX_CLEAN: '' };

/* ---- Shapes: everything that moves together becomes one mesh; its corners carry their colour and surface ---- */
const col = new T.Color(), M = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), W = new T.Vector3(), EU = new T.Object3D();
function merge(parts, surf = S.MATTE) {
  let n = 0; const list = parts.flat(9).filter(Boolean).map(p => { const g = p.g.index ? p.g.toNonIndexed() : p.g; if (g !== p.g) p.g.dispose(); n += g.attributes.position.count; return { g, c: p.c, s: p.s == null ? surf : p.s, d: p.d }; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), cs = new Float32Array(n * 3), sf = new Float32Array(n); let o = 0;
  for (const { g, c, s, d } of list) {
    const k = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(c); sf.fill(s, o, o + k);
    for (let i = 0; i < k; i++) { const f = d ? d(pos[(o + i) * 3], pos[(o + i) * 3 + 1], pos[(o + i) * 3 + 2]) : 1; cs[(o + i) * 3] = col.r * f; cs[(o + i) * 3 + 1] = col.g * f; cs[(o + i) * 3 + 2] = col.b * f; }
    o += k; g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.setAttribute('normal', new T.BufferAttribute(nor, 3)); out.setAttribute('color', new T.BufferAttribute(cs, 3)); out.setAttribute('surf', new T.BufferAttribute(sf, 1));
  return out;
}
function put(g, c, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) { EU.rotation.set(rx, ry, rz); g.applyMatrix4(M.compose(V.set(x, y, z), Q.copy(EU.quaternion), W.set(sx, sy, sz))); return { g, c }; }
// Made of something: as(S.WOOD, part, part…).
const as = (s, ...parts) => { for (const p of parts.flat(9)) if (p && p.s == null) p.s = s; return parts; };
// A box with soft edges.
function rbox(w, h, d, r = .05, n = 3) {
  r = Math.min(r, w / 2, h / 2, d / 2) * .999; const k = n * 2 + 1, g = new T.BoxGeometry(1, 1, 1, k, k, k), p = g.attributes.position, q = g.attributes.normal, half = [w / 2, h / 2, d / 2], a = [0, 0, 0], e = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    for (let j = 0; j < 3; j++) { const t = Math.round((p.getComponent(i, j) + .5) * k), side = t <= n ? -1 : 1, s = side < 0 ? t / n : (k - t) / n; a[j] = side * (half[j] - r); e[j] = side * Math.tan((1 - s) * Math.PI / 4); }
    const l = Math.hypot(...e) || 1; const on = [0, 1, 2].map(j => a[j] + e[j] / l * r); p.setXYZ(i, ...on); q.setXYZ(i, e[0] / l, e[1] / l, e[2] / l);
  }
  // The flat of each face stays flat: corners of a face's middle point straight out.
  return g;
}
// A lumpy ball: rocks, hedges, the crown of a tree.
function lump(r, detail, rough, seed = 1) {
  const g = new T.IcosahedronGeometry(r, detail), p = g.attributes.position, v = new T.Vector3(), f = (x, y, z) => Math.sin(x * 2.1 + seed) * Math.cos(y * 2.7 + seed * 1.7) * .5 + Math.sin(z * 3.3 + x * 1.9 + seed * 2.3) * .3 + Math.sin(y * 6.1 + z * 5.3 + seed * 3.1) * .2;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); v.multiplyScalar(r * (1 + rough * f(v.x * 1.6, v.y * 1.6, v.z * 1.6))); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); smooth(g); return g;
}
// Corners at the same place share one direction, so a shape made of loose triangles looks round.
function smooth(g) { const p = g.attributes.position, n = g.attributes.normal, m = new Map(), key = i => `${Math.round(p.getX(i) * 900)},${Math.round(p.getY(i) * 900)},${Math.round(p.getZ(i) * 900)}`; for (let i = 0; i < p.count; i++) { const k = key(i), e = m.get(k) || [0, 0, 0]; e[0] += n.getX(i); e[1] += n.getY(i); e[2] += n.getZ(i); m.set(k, e); } for (let i = 0; i < p.count; i++) { const e = m.get(key(i)), l = Math.hypot(...e) || 1; n.setXYZ(i, e[0] / l, e[1] / l, e[2] / l); } return g; }

/* ---- After the picture ---- */
const LUM = 'float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }';
class Post {
  // level 3: everything; 2: no corner shade; 1: glow only, no smoothed edges beyond the screen's own
  constructor(r, level) { this.r = r; this.kind = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float') ? T.HalfFloatType : T.UnsignedByteType; this.level = level; this.exposure = 1; this.mips = []; this.make(); }
  make() {
    const tex = () => ({ value: null }), px = () => ({ value: new T.Vector2() });
    this.first = pass(`varying vec2 u; uniform sampler2D t; uniform vec2 px; ${LUM} vec3 g(vec2 o){ vec3 c = min(texture2D(t, u + o * px).rgb, vec3(24.)); return c / (1. + lum(c)); } void main(){ vec3 c = (g(vec2(-1,-1)) + g(vec2(1,-1)) + g(vec2(-1,1)) + g(vec2(1,1))) * .25; c /= max(.05, 1. - lum(c)); float l = max(max(c.r, c.g), c.b), k = max(0., l - .95); k = min(k, k * k * 1.6 + .0); gl_FragColor = vec4(c * k / max(l, .001), 1.); }`, { t: tex(), px: px() });
    this.down = pass('varying vec2 u; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = texture2D(t, u).rgb * 4.; c += texture2D(t, u + px * vec2(-1,-1)).rgb + texture2D(t, u + px * vec2(1,-1)).rgb + texture2D(t, u + px * vec2(-1,1)).rgb + texture2D(t, u + px * vec2(1,1)).rgb; gl_FragColor = vec4(c / 8., 1.); }', { t: tex(), px: px() });
    this.upp = pass('varying vec2 u; uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c = (texture2D(t, u + px * vec2(-1,-1)).rgb + texture2D(t, u + px * vec2(1,-1)).rgb + texture2D(t, u + px * vec2(-1,1)).rgb + texture2D(t, u + px * vec2(1,1)).rgb) * 2.; c += texture2D(t, u + px * vec2(-2,0)).rgb + texture2D(t, u + px * vec2(2,0)).rgb + texture2D(t, u + px * vec2(0,-2)).rgb + texture2D(t, u + px * vec2(0,2)).rgb; gl_FragColor = vec4(c / 12. * k, 1.); }', { t: tex(), px: px(), k: { value: 1 } }, { blending: T.AdditiveBlending, transparent: true });
    // How much of the sky each point is hidden from by what's around it.
    this.shade = pass(`varying vec2 u; uniform highp sampler2D d; uniform vec2 px; uniform mat4 inv; uniform float size, near, far;
      vec3 at(vec2 p){ vec4 v = inv * vec4(vec3(p, texture2D(d, p).r) * 2. - 1., 1.); return v.xyz / v.w; }
      void main(){ vec3 p = at(u); if (-p.z > 46.) { gl_FragColor = vec4(1.); return; }
        vec3 r = at(u + vec2(px.x, 0.)) - p, l = p - at(u - vec2(px.x, 0.)), t = at(u + vec2(0., px.y)) - p, b = p - at(u - vec2(0., px.y)); vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
        float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832, o = 0., rad = .62; vec2 s = vec2(size) * rad / max(.4, -p.z);
        for (int i = 0; i < 12; i++) { float f = (float(i) + .5) / 12., g = a + float(i) * 2.39996; vec3 v = at(u + vec2(cos(g), sin(g)) * s * vec2(px.x / px.y, 1.) * sqrt(f)) - p; float q = dot(v, v); o += max(0., dot(n, v) / sqrt(q + .0004) - .12) * smoothstep(rad * rad * 1.6, 0., q); }
        gl_FragColor = vec4(vec3(mix(clamp(1. - o / 12. * 2.1, 0., 1.), 1., smoothstep(26., 46., -p.z))), 1.); }`, { d: tex(), px: px(), inv: { value: new T.Matrix4() }, size: { value: 1 }, near: { value: .1 }, far: { value: 260 } });
    this.soft = pass('varying vec2 u; uniform sampler2D t; uniform vec2 px; void main(){ float s = 0.; for (int y = -1; y < 3; y++) for (int x = -1; x < 3; x++) s += texture2D(t, u + (vec2(x, y) - .5) * px).r; gl_FragColor = vec4(vec3(s / 16.), 1.); }', { t: tex(), px: px() });
    this.last = pass(`varying vec2 u; uniform sampler2D t, b, o; uniform float glow, ao, exposure, vig, sat; uniform vec3 tint; uniform float time; ${LUM}
      vec3 neutral(vec3 c){ float s = .8 - .04, d = .15, x = min(c.r, min(c.g, c.b)), f = x < .08 ? x - 6.25 * x * x : .04; c -= f; float p = max(c.r, max(c.g, c.b)); if (p < s) return c; float e = 1. - s, q = 1. - e * e / (p + e - s); c *= q / p; float g = 1. - 1. / (d * (p - q) + 1.); return mix(c, vec3(q), g); }
      void main(){ vec3 c = texture2D(t, u).rgb; float a = mix(1., texture2D(o, u).r, ao); c *= mix(vec3(a), vec3(1.), .35 * smoothstep(.6, 2., lum(c))) ; c = mix(c, c * mix(tint, vec3(1.), a), ao); c += texture2D(b, u).rgb * glow; c *= exposure;
        vec2 q = u - .5; c *= 1. - vig * smoothstep(.18, .85, dot(q, q) * 1.9); c = neutral(c); float l = lum(c); c = max(vec3(0.), mix(vec3(l), c, sat)); c = mix(c, c * c * (3. - 2. * c), .16);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(.0031308)), vec3(1. / 2.4)) - .055, step(.0031308, c)); c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.; gl_FragColor = vec4(c, 1.); }`,
      { t: tex(), b: tex(), o: tex(), glow: { value: .5 }, ao: { value: 0 }, exposure: { value: 1 }, vig: { value: .3 }, sat: { value: 1.06 }, tint: { value: new T.Color('#5a4a78') }, time: { value: 0 } });
  }
  size(w, h) {
    this.free(); const o = { type: this.kind, depthBuffer: false }; w = Math.max(8, Math.floor(w)); h = Math.max(8, Math.floor(h)); this.w = w; this.h = h;
    this.main = new T.WebGLRenderTarget(w, h, { type: this.kind, samples: this.level > 1 ? 4 : 2 });
    if (this.level > 2) { this.main.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); this.a1 = new T.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false }); this.a2 = new T.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false }); }
    for (let i = 0, x = w >> 1, y = h >> 1; i < 6 && x > 4 && y > 4; i++, x >>= 1, y >>= 1) this.mips.push(new T.WebGLRenderTarget(x, y, o));
  }
  free() { for (const t of [this.main, this.a1, this.a2, ...this.mips]) if (t) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); } this.main = this.a1 = this.a2 = null; this.mips = []; }
  run(scene, cam) {
    const r = this.r, set = (q, t, w, h) => { const u = q.mesh.material.uniforms; u.t.value = t.texture; u.px.value.set(1 / w, 1 / h); };
    r.setRenderTarget(this.main); r.render(scene, cam); const auto = r.autoClear;
    r.shadowMap.autoUpdate = false; r.autoClear = false;
    set(this.first, this.main, this.w, this.h); this.first.draw(r, this.mips[0]);
    for (let i = 1; i < this.mips.length; i++) { set(this.down, this.mips[i - 1], this.mips[i - 1].width, this.mips[i - 1].height); this.down.draw(r, this.mips[i]); }
    for (let i = this.mips.length - 1; i > 0; i--) { set(this.upp, this.mips[i], this.mips[i].width * 1.4, this.mips[i].height * 1.4); this.upp.mesh.material.uniforms.k.value = .85; this.upp.draw(r, this.mips[i - 1]); }
    const u = this.last.mesh.material.uniforms; u.t.value = this.main.texture; u.b.value = this.mips[0].texture; u.exposure.value = this.exposure; u.ao.value = 0;
    if (this.a1) {
      const s = this.shade.mesh.material.uniforms; s.d.value = this.main.depthTexture; s.px.value.set(1 / this.w, 1 / this.h); s.inv.value.copy(cam.projectionMatrixInverse); s.size.value = cam.projectionMatrix.elements[5] * .5; this.shade.draw(r, this.a1);
      set(this.soft, this.a1, this.a1.width, this.a1.height); this.soft.draw(r, this.a2); u.o.value = this.a2.texture; u.ao.value = 1;
    }
    this.last.draw(r, null); r.autoClear = auto; r.shadowMap.autoUpdate = true;
  }
  dispose() { this.free(); for (const q of [this.first, this.down, this.upp, this.shade, this.soft, this.last]) q.dispose(); }
}

window.AXStage = { S, SEE, see, share, mat, clean, surfaces, merge, put, as, rbox, lump, smooth, textures, bind, swap, SIDES, V_IN, V_SET, RIM, NOISE, Post, Quad, pass };
})();
