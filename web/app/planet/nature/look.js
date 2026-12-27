/* Axdio — The planet: how plants look and move. One material for bark and leaves together, so a whole tree is a single draw
   call however many of its kind are in view. Each corner says what it's of (attributes, packed by tools/planet/flora/pack.mjs):
   position (its w unused), normal, uv, tint (sRGB, and how open to the sky), what (layer in the pictures, how easily the wind moves
   it, its own rhythm, and on bark: moss, on leaves: 0-127 its own shade of green, 128-255 how much it glows).
   Each plant says where it stands (here: place from the planet's middle, size), how (turn, lean, its own chance) and
   more (how far it follows the seasons, which season it's always in otherwise, snow, how dry), and since (the moment it began to show
   in this version; below 0: began to go: for a blink two versions of it are drawn, cut out by the same pattern, so together they're whole).
   What a version has in common sits where a model's matrix would be: [size, row in the kinds' table, how bright a tint of 1 is]. */
import * as T from '/web/app/planet/lib/three.js';
import { U, hook, into } from '/web/app/planet/core/share.js';
import { FEET } from '/web/app/planet/core/grass.js';
import { BARKS, LAYERS } from '/web/app/planet/assets/flora/sets.js';
const at = k => LAYERS.findIndex(l => l.key === k), FIR = at('fir');
export const CROWN = [at('oak'), at('willow')];              // the sheets of twigs: four pictures each, their feet below
export const SKIN = at('skin'), LEAN = 1.2, CUT = .42;                        // steepest lean a plant can have (metres across per metre up); from how much cover a leaf is there
const V3 = T.Vector3, V4 = T.Vector4, dot = (px, srgb) => { const t = new T.DataArrayTexture(new Uint8Array(LAYERS.flatMap(() => px)), 1, 1, LAYERS.length); t.format = T.RGBAFormat; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return t; };
export const FU = {
  flC: { value: dot([90, 110, 60, 255], true) }, flN: { value: dot([128, 128, 150, 128]) },
  flKind: { value: null }, flEye: { value: new V3(0, 0, 0) },                             // the eye (drawn, from the ground under the player)
  flSeason: { value: new V4(0, 1, 0, 0) },                                                // spring, summer, autumn, winter: together 1
};
/* The kinds' table, six numbers of four each. k: see species.js. */
const lin = h => { const c = new T.Color(h); return [c.r, c.g, c.b]; };
export function table(kinds) {
  const a = new Float32Array(kinds.length * 24); kinds.forEach((k, i) => a.set([k.high, k.sway, k.bough, k.flutter, k.feet || 0, k.fall ?? 0, k.bare === undefined ? -1 : LAYERS.findIndex(l => l.key === k.bare), k.petal || 0, ...lin(k.tone || k.autumn?.[0] || '#b8862c'), k.autumn ? 1 : 0, ...(k.over?.[0] === 'moss' ? [-1, 0, 0] : lin(k.over?.[0] || k.autumn?.[1] || '#a5561d')), k.over?.[1] ?? 0, ...(k.spring ? lin(k.spring) : [1, 1, 1]), k.spring ? 1 : 0, ...lin(k.glow || '#000'), k.pulse || 0], i * 24));
  const t = new T.DataTexture(a, 6, kinds.length, T.RGBAFormat, T.FloatType); t.needsUpdate = true; FU.flKind.value?.dispose(); FU.flKind.value = t;
}

// Which way a plant stands: turned round its foot, then leaning.
export const FRAME = /* glsl */`void flFrame(out vec3 up, out vec3 X, out vec3 Y, out vec3 Z) { up = normalize(here.xyz); vec3 e = normalize(cross(abs(up.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.), up)), f = cross(up, e); float an = how.x * 6.2831853; vec2 l = (how.yz * 2. - 1.) * ${LEAN.toFixed(1)}; X = e * cos(an) + f * sin(an); Z = cross(X, up); Y = normalize(up + X * l.x + Z * l.y); X = normalize(X - Y * dot(X, Y)); Z = cross(X, Y); }`;
/* How much of a plant is there so near the eye: none within a metre, and leaves make way between the eye and the player's back. w: where it's drawn. */
export const NEAR = /* glsl */`uniform vec3 flEye; float flNear(vec3 w, bool soft) { vec3 v = w - flEye; float d = length(v), k = smoothstep(.75, 1.65, d); if (soft && d < 3.6) { vec3 a = axC * 1.05 - flEye; float l = dot(a, a), t = dot(v, a) / l; if (l > 1. && t > 0. && t < .95) k = min(k, max(smoothstep(.3, .95, length(v - a * t)), smoothstep(2.6, 3.5, d))); } return k; }`;
// How far it has come (1: all there) and how much of it is left, from since.
export const FADE = .4, SINCE = /* glsl */`vec2 flSince(float t) { float s = axTime - abs(t); s = s < -1. ? 1. : clamp(s / ${FADE}, 0., 1.); return t >= 0. ? vec2(s, 1.) : vec2(1., 1. - s); }`;
export const GROW = /* glsl */`
attribute vec4 here, how, more, tint, what; attribute float since; uniform highp sampler2D flKind; uniform vec4 flSeason, axWind, axFeet[12]; uniform mediump sampler3D axNoise; uniform float axTime, axGlow;
flat out int fLay; flat out vec4 fHow, fTurn; varying vec2 fUv; varying vec4 fTint, fLeaf; varying vec3 fGlow;        // layer; coming and going, snow, chance; the season's colour and how much of it; uv; tint; shade or moss, looks up, how dry; its own light
${NEAR}
flat out float fWay;
const float FLL[${LAYERS.length}] = float[${LAYERS.length}](${LAYERS.map(l => (l.avg[0] * .27 + l.avg[1] * .62 + l.avg[2] * .11).toFixed(4)).join(', ')});       // how light each picture is on the whole
vec4 flK(int i) { return texelFetch(flKind, ivec2(i, int(modelMatrix[0].y + .5)), 0); }
${FRAME}
${SINCE}
/* Where this corner is (P: from the planet's middle, W: as it's drawn) and where it looks (N, drawn). */
void flGrow(out vec3 P, out vec3 W, out vec3 N) {
  vec4 M = modelMatrix[0], k0 = flK(0), k1 = flK(1); float size = here.w, ph = how.w * 6.2831853; vec3 up, X, Y, Z; flFrame(up, X, Y, Z);
  // Small plants shrink where they'd stand in the eye's way: right before it, or between it and the player's back. Of big ones single leaves go (flNear in the material).
  vec3 W0 = axK > 0. ? axWarp(here.xyz) : here.xyz; fWay = k0.x < 2.4 ? 1. : 0.; if (fWay > 0.) size *= flNear(W0 + up * min(k0.x * size, 1.) * .6, true);
  vec3 q = position * M.x * size, o = X * q.x + Y * q.y + Z * q.z; N = X * normal.x + Y * normal.y + Z * normal.z; int lay = int(what.x * 255. + .5); bool leaf = lay >= ${BARKS};
  // Wind: gusts run over the land (the same as in the grass), the whole plant bends, each bough swings in its own time, leaves tremble.
  vec3 wd = normalize(axWind.xyz - up * dot(axWind.xyz, up) + 1e-5); float H = max(k0.x * size, .001), t = clamp(q.y / H, 0., 1.2), gust = textureLod(axNoise, (here.xyz - wd * axTime * 5.5) * .017, 0.).r, w = axWind.w, slow = 6.6 / sqrt(H + .3), b = what.z * 6.2831853 + ph;
  float bend = k0.y * w * (.3 + gust * gust * 1.7 + (.15 + .5 * gust) * sin(axTime * slow + ph)); o += wd * bend * H * t * t - up * bend * bend * H * t * t * .5;
  float sw = k0.z * size * what.y * what.y * (.2 + w * (.4 + 1.3 * gust)); o += (wd * (.5 + .5 * sin(axTime * slow * 1.43 + b)) + up * .55 * sin(axTime * slow * 1.9 + b * 1.7) + Z * .3 * sin(axTime * slow * 1.27 + b * 2.3)) * sw;
  if (leaf) { float r = axTime * (5. + 3. * fract(what.z * 7.7)) + b * 5. + dot(position, vec3(31., 17., 23.)); vec2 tr = vec2(sin(r), sin(r * 1.31 + 1.7)) * w * (.25 + gust) * what.y; o += (up * tr.x + X * tr.y) * k0.w; N = normalize(N + (X * tr.x + Z * tr.y) * .3); }
  if (k1.x > 0.) { float tall = max(q.y, .01); for (int i = 0; i < 12; i++) { if (axFeet[i].w <= 0.) break; vec3 v = here.xyz + o * .5 - axFeet[i].xyz; float hi = dot(v, up); v -= up * hi; float far = length(v), p = (1. - smoothstep(axFeet[i].w * .3, axFeet[i].w * 1.15, far)) * k1.x * smoothstep(1.2, .3, hi - tall * .5) * t; if (p > 0.) { o += v / max(far, .03) * p * tall * .7 - up * p * tall * .4; } } }
  P = here.xyz + o;
  if (axK > 0.) { W = W0 + axTurn(o, here.xyz); N = axTurn(N, here.xyz); } else W = P;
  fHow = vec4(flSince(since), more.z, how.w);
  fUv = uv; fTint = vec4(tint.rgb * M.z, tint.a); fLay = lay; float life = what.w * 255., glow = 0.; if (leaf) { glow = max(0., life - 127.) / 128.; life = glow > 0. ? .5 : life / 127.; } else if (lay == ${SKIN}) { glow = max(0., life - 127.) / 128.; life = 0.; } else life = what.w;
  fGlow = vec3(0.); if (glow > 0.) { vec4 k5 = flK(5); fGlow = k5.rgb * glow * axGlow * (.72 + .28 * sin(axTime * k5.w + ph + what.z * 2.)); }                                 // glowing things breathe
  vec4 always = more.y < .17 ? vec4(1., 0., 0., 0.) : more.y < .5 ? vec4(0., 1., 0., 0.) : more.y < .84 ? vec4(0., 0., 1., 0.) : vec4(0., 0., 0., 1.), se = mix(always, flSeason, more.x);
  fLeaf = vec4(life, dot(N, axK > 0. ? axTurn(up, here.xyz) : up), more.w, 0.); fTurn = vec4(0.);
  if (leaf) {                                              // every leaf turns in its own time, and falls
    float own = fract(life * .55 + how.w * .75 + what.z * .3), old = clamp((se.z + se.w) * 1.75 - own * .75, 0., 1.); vec4 k2 = flK(2), k3 = flK(3), k4 = flK(4); if (old > 0. && k2.w > 0.) fTurn = vec4(mix(k2.rgb, k3.rgb, clamp(how.w * 1.5 - .4 + (life - .5) * .7, 0., 1.)) * (.8 + .4 * life) / FLL[lay], old); else if (se.x > 0. && k4.w > 0.) fTurn = vec4(k4.rgb / FLL[lay], se.x * .85);
    if (own < (clamp(se.w * 1.6 - .1, 0., 1.) + se.z * .12) * k1.y) { if (k1.z >= 0.) { fLay = int(k1.z + .5); fTurn.a = 0.; } else W = W0; }
  }
  if (fHow.x <= 0. || fHow.y <= 0.) W = W0;                                                // not this version: all its corners in one point, nothing to draw
}`;
const PLACE = /* glsl */`vec3 axP = flP, axW = flW; vec4 mvPosition = vec4(mat3(viewMatrix) * (axK > 0. ? axW - axEye() : axW - cameraPosition), 1.); gl_Position = projectionMatrix * mvPosition;`;
export const DITHER = /* glsl */`vec3 flOwn(float c) { return mix(vec3(1.13, 1.03, .74), vec3(.86, .97, 1.08), c) * (.9 + .2 * fract(c * 7.31)); }       // no two trees have quite the same green
float flDither() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))); }`;

export const THROUGH = /* glsl */`
// The sun behind a leaf: it lights up from inside when one looks towards the sun, and hardly from elsewhere. Leaves shade each other less for that than the shadow map says.
#define AX_THROUGH if (flThin > 0.) { float in1 = max(axS, .22 * axOcc * axLit), to = clamp(dot(geometryViewDir, -directLight.direction), 0., 1.), th = to * to * to * .85 + .1 * clamp(.2 - dot(geometryNormal, directLight.direction), 0., 1.); reflectedLight.directDiffuse += directionalLights[0].color * in1 * diffuseColor.rgb * vec3(1.05, 1.22, .3) * th * flThin; }
`;
const FRAG = q => /* glsl */`
flat in int fLay; flat in vec4 fHow, fTurn; flat in float fWay; varying vec2 fUv; varying vec4 fTint, fLeaf; varying vec3 fGlow; uniform highp sampler2DArray flC, flN; vec3 flBump = vec3(0.); float flThin = 0., flRough = .8;
${DITHER}
${NEAR}
vec3 flTip(vec3 n, vec2 u, vec2 k) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 a = dFdx(u), b = dFdy(u); vec3 c = cross(py, n), d = cross(n, px), t = c * a.x + d * b.x, s = c * a.y + d * b.y; float m = max(dot(t, t), dot(s, s)); return m == 0. ? vec3(0.) : (t * k.x + s * k.y) * inversesqrt(m) * (gl_FrontFacing ? 1. : -1.); }
${THROUGH}
`;
/* The material. kinds that glow or snow need nothing else: it's all in the attributes. */
export function plant(q) {
  const rich = q.maps.length > 1, m = new (rich ? T.MeshStandardMaterial : T.MeshLambertMaterial)({ side: T.DoubleSide, ...(rich ? { roughness: 1, metalness: 0 } : {}) }); m.alphaToCoverage = q.msaa > 0; m.defines = { ...m.defines, AX_OWN_NORMAL: 1 };
  return hook(m, s => {
    Object.assign(s.uniforms, FEET, FU);
    s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + GROW, '#include <beginnormal_vertex>', 'vec3 flP, flW, flN; flGrow(flP, flW, flN); vec3 objectNormal = flN;', '#include <defaultnormal_vertex>', 'vec3 transformedNormal = mat3(viewMatrix) * flN;', '#include <begin_vertex>', 'vec3 transformed = vec3(0.);', '#include <project_vertex>', PLACE);
    s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG(q), '#include <map_fragment>', `
{ float di = flDither(); bool leaf = fLay >= ${BARKS}; if (di >= fHow.y || di < 1. - fHow.x || fWay < .5 && di >= flNear(vAxW, leaf)) discard;
float own1 = leaf ? fLeaf.x : fHow.w; vec2 u = leaf ? fUv : (fUv - .25) * 32.; vec4 c = texture(flC, vec3(u, fLay)), n = texture(flN, vec3(u, fLay)); vec3 ti = fTint.rgb * fTint.rgb * (fTint.rgb * .305306011 + .682171111) + fTint.rgb * .012522878;
if (leaf) {
  if (fLay >= ${CROWN[0]} && fLay <= ${CROWN[1]} && fLay != ${FIR}) { vec3 g = cross(dFdx(vViewPosition), dFdy(vViewPosition)); c.a *= smoothstep(.1, .46, abs(dot(g, vViewPosition)) / max(length(g) * length(vViewPosition), 1e-9)); }       // pictures of twigs seen from their edge would look like blades
  ${q.msaa > 0 ? `c.a = clamp((c.a - ${CUT}) / max(fwidth(c.a), .06) + .5, 0., 1.); if (c.a < .02) discard;` : `if (c.a < ${CUT}) discard;`}
  if (fLay >= ${CROWN[0]} && fLay <= ${CROWN[1]}) c.rgb *= mix(.66, 1.16, smoothstep(0., .85, fract(fUv.y * 2.)));       // twigs are darker where they come out of the crown, light at their tips: that gives it depth
  float own = fLeaf.x - .5; c.rgb = mix(c.rgb * flOwn(fHow.w), fTurn.rgb * dot(c.rgb, vec3(.27, .62, .11)), fTurn.a) * ti * (1. + own * .22) * mix(vec3(1.), vec3(1.16, 1., .7), own * .5) * mix(vec3(.96, 1.08, .7), vec3(1.), smoothstep(.1, .8, fTint.a));       // deep in a crown all light has been through leaves
  flThin = n.a * 1.25; flRough = n.b;
} else {
  float mo = fLeaf.x; if (mo > .02) { vec2 v = u * 1.31, gx = dFdx(u) * 1.31, gy = dFdy(u) * 1.31; vec4 g = textureGrad(flC, vec3(v, 2.), gx, gy), h = textureGrad(flN, vec3(v, 2.), gx, gy); float k = smoothstep(.36, .64, mo * 1.15 + (g.a - .5) * .35 - (c.a - .5) * .5); c.rgb = mix(c.rgb, g.rgb * 1.7, k); n = mix(n, h, k); ti = mix(ti, vec3(1.), k); }
  c.rgb *= ti * mix(vec3(1.22, 1.14, .74), vec3(1.), smoothstep(.15, .85, fTint.a)); flRough = n.b; axOcc = n.a;
}
if (fHow.z > .01) { vec3 g = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); float top = dot(mat3(viewMatrix) * normalize(vAxW + axC / max(axK, 1e-6)), dot(g, vViewPosition) < 0. ? -g : g), k = leaf ? smoothstep(.3, .66, fHow.z * (top * .85 + .12 + (textureLod(flC, vec3(u, fLay), log2(float(textureSize(flC, 0).x) / 22.)).a - .8) * 1.1 + (n.y - .5) * .9 + (own1 - .5) * .3) * smoothstep(.05, .5, fTint.a)) : smoothstep(.12, .6, fHow.z * 1.1 + fLeaf.y * 1.1 - .77 + (own1 - .5) * .3);       // it lies on what one sees from above, not under the boughs, thickest in the middle of a twig: its tips look out
  c.rgb = mix(c.rgb, vec3(.84, .88, .95), k); flRough = mix(flRough, .7, k); flThin *= 1. - k * .8; }
diffuseColor = vec4(c.rgb, leaf ? c.a : 1.); flBump = vec3(n.xy * 2. - 1., leaf ? .9 : 1.25);
 axOcc *= fTint.a * .92 + .08; axLit = mix(.4, 1., smoothstep(.02, .4, fTint.a)); }`,
      '#include <emissivemap_fragment>', 'totalEmissiveRadiance += fGlow * (.06 + .8 * dot(diffuseColor.rgb, vec3(.4)));', '#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal; float faceDirection = 1.;', '#include <normal_fragment_maps>', 'normal = normalize(normal + flTip(normal, fLay < ' + BARKS + ' ? fUv * 32. : fUv, flBump.xy) * flBump.z);', ...(rich ? ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(flRough, .12, 1.);', '#include <lights_physical_fragment>', `$&\nif (fLay >= ${BARKS}) { material.specularColor = material.specularColorBlended = vec3(.02); material.specularF90 = .22; }       // a crown's leaves look every way: together they never shine like one sheet`] : []));
  }, `plant ${rich} ${q.msaa > 0}`);
}
/* The same for shadow maps. */
export function plantDark() {
  const m = new T.MeshDepthMaterial({ side: T.DoubleSide }); return hook(m, s => {
    Object.assign(s.uniforms, FEET, FU);
    s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + GROW, '#include <begin_vertex>', 'vec3 flP, flW, flN; flGrow(flP, flW, flN); vec3 transformed = vec3(0.);', '#include <project_vertex>', PLACE);
    s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nflat in int fLay; flat in vec4 fHow, fTurn; varying vec2 fUv; varying vec4 fTint, fLeaf; uniform highp sampler2DArray flC;', '#include <map_fragment>', `if (fLay >= ${BARKS} && texture(flC, vec3(fUv, fLay)).a < .6) discard;`);
  }, 'plant dark');
}
/* The pictures. px: 512 or 1024. */
export async function dressPlants(assets, px) {
  const [c, n] = await Promise.all([assets.picture(`tex/flora-c-${px}.ktx2`), assets.picture('tex/flora-n-512.ktx2')]); c.colorSpace = T.SRGBColorSpace; n.colorSpace = T.NoColorSpace; for (const t of [c, n]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = px > 512 ? 8 : 2; } const was = [FU.flC.value, FU.flN.value]; FU.flC.value = c; FU.flN.value = n; for (const t of was) if (t !== c && t !== n) t.dispose();
}
/* 0 spring, 1 summer, 2 autumn, 3 winter, and anything between; it goes round. */
export function season(x) { x = ((x % 4) + 4) % 4; const i = Math.floor(x), t = T.MathUtils.smoothstep(x - i, .25, .75), v = [0, 0, 0, 0]; v[i] = 1 - t; v[(i + 1) % 4] += t; FU.flSeason.value.set(...v); }
export { U };
