/* Axdio — The planet: what the ground is made of. Every biome has three surfaces: the usual one, another that comes in patches,
   and one for where it's too steep for anything to lie; the two strongest biomes at a place melt into each other by the height
   of their grains, so pebbles stick out of sand rather than fading into it. Roads, shores, wet banks and snow come on top. */
import * as T from '/web/app/planet/lib/three.js';
import { U, hook, into } from '/web/app/planet/core/share.js';
import { GROUND } from '/web/app/planet/core/terrain.js';
import { GU, FIELD } from '/web/app/planet/core/grass.js';
export const LAYERS = ['turf', 'meadow', 'litter', 'moss', 'cliff', 'scree', 'snow', 'ice', 'ash', 'slate', 'stubble', 'redrock', 'dune', 'beach', 'pebbles', 'path', 'cobble', 'seabed', 'mud', 'field'];
const AVG = { turf: '#6b7f3a', meadow: '#8c8f4a', litter: '#6e5a3e', moss: '#5c6b32', cliff: '#8b8880', scree: '#8d8a82', snow: '#eef2f6', ice: '#c4dbe8', ash: '#4a4a52', slate: '#5b5d66', stubble: '#b99a5b', redrock: '#a8623f', dune: '#d0a878', beach: '#dccba6', pebbles: '#9a9284', path: '#9b7f5d', cobble: '#96918a', seabed: '#b9ad8c', mud: '#6d5a45', field: '#7d6245' };       // until the pictures are here
// biome: [usual, tint], [patches, tint], [steep, tint], from how steep (metres up per metre), to, how much of the patches, their size (m)
const c = (r, g, b) => [r, g, b], LOOK = [
  [['turf', c(1, 1.04, .9)], ['meadow', c(1, 1, .88)], ['cliff', c(1.04, 1, .92)], .72, 1.0, .55, 26],
  [['litter', c(.86, .84, .8)], ['moss', c(.9, 1, .84)], ['cliff', c(.72, .76, .68)], .8, 1.1, .75, 15],
  [['scree', c(1, 1, 1.02)], ['meadow', c(.86, .92, .8)], ['cliff', c(1, 1, 1.03)], .62, .95, .5, 22],
  [['snow', c(1, 1, 1)], ['ice', c(.95, 1, 1.03)], ['cliff', c(.82, .88, .98)], .85, 1.2, .3, 30],
  [['ash', c(.62, .72, 1.02)], ['moss', c(.36, .62, .82)], ['slate', c(.7, .76, 1)], .7, 1.0, .6, 19],
  [['stubble', c(1.05, 1, .9)], ['field', c(1.02, .96, .84)], ['redrock', c(.96, 1, .9)], .75, 1.05, .35, 34],
  [['dune', c(1.06, .98, .9)], ['redrock', c(1.4, 1.14, .98)], ['redrock', c(1.45, 1.12, .92)], .74, .98, .25, 40],
  [['beach', c(1.03, 1.01, .97)], ['pebbles', c(1, 1, 1)], ['cliff', c(1, .97, .9)], .7, 1.0, .3, 17],
];
const small = (px, srgb) => { const t = new T.DataArrayTexture(px, 1, 1, LAYERS.length); t.format = T.RGBAFormat; t.type = T.UnsignedByteType; if (srgb) t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; return t; };
export const SURF = { axGc: { value: small(new Uint8Array(LAYERS.flatMap(k => { const n = parseInt(AVG[k].slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255, 128]; })), true) }, axGn: { value: small(new Uint8Array(LAYERS.flatMap(() => [128, 128, 225, 255]))) },
  axGV: { value: LOOK.map(b => { const c = new T.Color(AVG[b[2][0]]); return new T.Vector3(c.r * b[2][1][0], c.g * b[2][1][1], c.b * b[2][1][2]); }) }, axGT: { value: LOOK.flatMap(b => b.slice(0, 3).map(([k, t]) => new T.Vector4(...t, LAYERS.indexOf(k)))) }, axGB: { value: LOOK.map(b => new T.Vector4(b[3], b[4], b[5], 1 / b[6])) }, axGS: { value: LAYERS.map(() => .5) }, axPaved: { value: Array.from({ length: 6 }, () => new T.Vector4(0, 0, 0, 2)) }, axSnow: { value: new T.Vector2(112, 0) }, axRoad: { value: new T.Vector4(.6, .86, 1, 0) } };       // paved: places with cobbles (direction, cosine of how far); snow: from which height it stays, and how much lies everywhere (winter); road: the light in the old road's grooves
// The pictures (from assets/tex): colour and shape of all surfaces, and how many metres each covers.
export function dress(colour, shape, layers, sharp = 8) { for (const t of [colour, shape]) t.wrapS = t.wrapT = T.RepeatWrapping; colour.anisotropy = sharp; SURF.axGc.value = colour; SURF.axGn.value = shape; layers.forEach((l, i) => { const k = LAYERS.indexOf(l.key); if (k !== i) throw new Error('ground pictures in another order: ' + l.key); SURF.axGS.value[i] = 1 / l.size; }); }

export function ground(m, shape, q) {
  return hook(m, s => {
    Object.assign(s.uniforms, SURF, GU); shape(s); const fine = q.tex >= 1024 || q.maps.length > 1;
    s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>
varying vec3 vAb; ${GROUND}
uniform highp sampler2DArray axGc, axGn; uniform vec4 axGT[24], axGB[8], axPaved[6]; uniform vec3 axGV[8]; uniform float axGS[${LAYERS.length}]; uniform vec2 axSnow; uniform vec4 gHow[8], axRoad; uniform vec3 gRoot[8], gTip[8]; uniform vec4 gBl[16], axWind;
${FIELD}
vec3 gC, gB; float gR, gO, gW, gH;                            // summed up: colour, bump, roughness, dark corners, weight; height of the last
vec3 gD, gE, gF, gN; vec2 gM; float gFar, gHi;                // here: up, the face's two directions, the ground's normal; metres on the face; how far away; height
vec2 gGx, gGy, gHd; float gPx, gPic;                              // how the metres change from pixel to pixel (looks inside branches must not guess that), metres a pixel covers
// Looking along the ground needs many reads of a picture (textureGrad). Only the first one of colour gets them; shape and the finer and
// wider looks are read once, as sharp as lies between a pixel's long and short side: a third of the cost, and nobody sees it.
float gLod; float lod(vec2 x, vec2 y) { return .16 * log2(max(dot(x, x), dot(y, y)) + 1e-12) + .34 * log2(abs(x.x * y.y - x.y * y.x) + 1e-12); }
#define LOOK3(u, gx, gy) a4 = textureGrad(axGc, vec3(u, l.w), gx, gy); n = textureLod(axGn, vec3(u, l.w), lod(gx, gy) + gPic);
float far3(float scale) { return log2(max(gPx * scale * 64., 1.)); }
void lay(vec4 l, float w, bool side) {
  if (w < .03) return; int i = int(l.w + .5); float z = axGS[i]; vec4 a, a4, n; vec3 b; float r, o; vec2 k;
  if (!side) {
    vec2 u = gM * z; float at = gLod + log2(z); a = textureGrad(axGc, vec3(u, l.w), gGx * z, gGy * z); vec4 m = textureLod(axGn, vec3(u, l.w), at);
    ${fine ? 'if (gFar > 14.) { a4 = textureLod(axGc, vec3(u.yx * vec2(-.187, .187), l.w), at - 2.42); a = mix(a, a4, smoothstep(14., 70., gFar) * .72); }' : ''}
    k = m.xy * 2. - 1.; b = gE * k.x + gF * k.y; r = m.z; o = m.w;
  } else {
    vec3 t = pow(abs(vec3(dot(gN, gE), dot(gN, gF), dot(gN, gD) * .7)), vec3(4.)); t /= t.x + t.y + t.z; a = vec4(0.); b = vec3(0.); r = o = 0.; z *= .62;
    if (t.x > .04) { LOOK3(vec2(gM.y, gHi) * z, vec2(gGx.y, gHd.x) * z, vec2(gGy.y, gHd.y) * z) k = n.xy * 2. - 1.; a += a4 * t.x; b += (gF * k.x + gD * k.y) * t.x; r += n.z * t.x; o += n.w * t.x; }
    if (t.y > .04) { LOOK3(vec2(gM.x, gHi) * z, vec2(gGx.x, gHd.x) * z, vec2(gGy.x, gHd.y) * z) k = n.xy * 2. - 1.; a += a4 * t.y; b += (gE * k.x + gD * k.y) * t.y; r += n.z * t.y; o += n.w * t.y; }
    if (t.z > .04) { LOOK3(gM * z, gGx * z, gGy * z) k = n.xy * 2. - 1.; a += a4 * t.z; b += (gE * k.x + gF * k.y) * t.z; r += n.z * t.z; o += n.w * t.z; }
    b *= 1.35;
  }
  ${fine ? `if (gFar < 15.) {                                       // close up: the same stuff once more, finer, or it would be a blur
    float t = smoothstep(15., 2.5, gFar), q = z * (side ? 5.3 : 3.9); vec2 u = gM, gx = gGx, gy = gGy; if (side) { vec3 s = abs(vec3(dot(gN, gE), dot(gN, gF), dot(gN, gD) * .8)); if (s.x > s.y && s.x > s.z) { u = vec2(gM.y, gHi); gx = vec2(gGx.y, gHd.x); gy = vec2(gGy.y, gHd.y); } else if (s.y > s.z) { u = vec2(gM.x, gHi); gx = vec2(gGx.x, gHd.x); gy = vec2(gGy.x, gHd.y); } }
    vec2 j = u.yx * vec2(q, -q) + .31; float at = lod(gx * q, gy * q) + gPic; a4 = textureLod(axGc, vec3(j, l.w), at); n = textureLod(axGn, vec3(j, l.w), at); vec3 mean = textureLod(axGc, vec3(.5, .5, l.w), 9.).rgb; a.rgb *= mix(vec3(1.), clamp(a4.rgb / max(mean, vec3(.02)), .45, 1.9), t * .6); a.a = mix(a.a, a.a * .7 + a4.a * .3, t); vec2 e = n.xy * 2. - 1.; b += (gE * -e.y + gF * e.x) * t * (side ? .55 : .4); o *= mix(1., n.w, t * .6);
  }` : ''}
  gH = a.a; w *= .06 + pow(clamp(a.a + w * .5, 0., 1.6), 4.); gC += a.rgb * l.rgb * w; gB += b * w; gR += r * w; gO += o * w; gW += w;
}
// rock: what the colour of its rock is multiplied by
void biome(int i, float w, float steep, vec3 n, vec3 rock) { vec4 b = axGB[i]; float st = smoothstep(b.x, b.y, steep + (n.z - .5) * .5), al = smoothstep(.5, .66, textureLod(axNoise, gD * (600. * .19) * b.w + float(i) * .37, far3(.19 * b.w)).r * .8 + n.y * .25) * step(.001, b.z); al *= min(1., b.z * 1.6); if (i == 3) al *= smoothstep(.17, .06, steep); if (i == 5) al *= smoothstep(.44, .24, steep); lay(vec4(axGT[i * 3 + 2].rgb * rock, axGT[i * 3 + 2].w), w * st, true); lay(axGT[i * 3], w * (1. - st) * (1. - al), false); lay(axGT[i * 3 + 1], w * (1. - st) * al, false); }`, '#include <map_fragment>', `
int face = int(vAb.z + .5); vec2 ab = vAb.xy; gD = normalize(vAxP.xyz); gE = normalize(AXF[face * 3 + 1] - gD * dot(AXF[face * 3 + 1], gD)); gF = cross(gD, gE); gM = ab * 471.238898; gFar = length(vViewPosition); gHi = vAxP.w; gGx = dFdx(gM); gGy = dFdy(gM); gHd = vec2(dFdx(gHi), dFdy(gHi)); gPx = max(length(gGx), length(gGy)) + .0001; { float soft = 1. + 2.6 * smoothstep(50., 240., gFar); gGx *= soft; gGy *= soft; gHd *= soft; } gPic = log2(float(textureSize(axGc, 0).x)); gLod = lod(gGx, gGy) + gPic;       // far off only the colour of rows and stones is left, or they shimmer
vec2 sl = texture(axNm, vec3(axTexel(ab, ${q.tex < 1024 ? '513.' : '1025.'}), face)).rg; float steep = length(sl); gN = normalize(gD - gE * sl.x - gF * sl.y); gC = gB = vec3(0.); gR = gO = gW = 0.;
// n1 and n2 also say where grass stands (grass.js: patchy, clump)
vec3 nP = gD * 600.; vec4 n1 = texture(axNoise, nP * .0091 + .4), n2 = texture(axNoise, nP * .043); vec3 nz = vec3(n1.r, n2.b, texture(axNoise, nP * .19).b); vec4 mk = texture(axMsk, vec3(axTexel(ab, 1025.), face)); vec2 bw = axTexel(ab + (nz.xy - .5) * .02 + (nz.zy - .5) * .006, 513.);
vec4 b0 = texture(axBio, vec3(bw, face * 2)), b1 = texture(axBio, vec3(bw, face * 2 + 1));
// the map calls every slope highland rock; the night, gold and canyon lands have rock of their own colour, so there it's theirs
{ float own = b1.x + b1.y + b1.z, k = smoothstep(.02, .07, own); b1.xyz *= 1. + b0.z * k / max(own, .001); b0.z *= 1. - k; }
int i1 = 7, i2 = 7; float w1 = 0., w2 = 0.; for (int i = 0; i < 8; i++) { float w = i < 4 ? b0[i] : b1[i - 4]; if (w > w1) { i2 = i1; w2 = w1; i1 = i; w1 = w; } else if (w > w2) { i2 = i; w2 = w; } }
float t2 = w2 / max(w1 + w2, .001); t2 = smoothstep(.12, .5, t2) * .5;
vec3 rk = mix(axGV[i1], axGV[i2], t2); biome(i1, 1. - t2, steep, nz, rk / axGV[i1]); if (t2 > .02) biome(i2, t2, steep, nz, rk / axGV[i2]);       // where two lands meet their rocks have one colour, or blue slate would lie in blotches in red cliffs
float deep = smoothstep(-.6, -3.2, gHi + (nz.y - .5) * 2.); if (deep > .01) { float o = gW; vec3 oc = gC, ob = gB; float r = gR, oo = gO; gC = gB = vec3(0.); gR = gO = gW = 0.; lay(vec4(1., 1., .98, 17.), 1., false); float k = max(gW, 1e-4), h = max(o, 1e-4); gC = mix(oc / h, gC / k, deep); gB = mix(ob / h, gB / k, deep); gR = mix(r / h, gR / k, deep); gO = mix(oo / h, gO / k, deep); gW = 1.; }
vec3 col = gC / gW, bump = gB / gW; float ro = gR / gW, ao = gO / gW, hold = gH;
{ // under grass it's darker and has the grass's colour; further off than blades are drawn, it looks like them
  float cl = n2.r, pa = n1.r, k = mix(gHow[i1].x, gHow[i2].x, t2) * smoothstep(.95, .55, steep) * smoothstep(.5, .05, mk.r) * smoothstep(.1, .42, mk.a) * smoothstep(.7, 1.6, gHi) * mix(1., smoothstep(.12, .5, cl * .7 + pa * .5), .75); vec3 ro3 = mix(gRoot[i1], gRoot[i2], t2), ti = mix(gTip[i1], gTip[i2], t2), all = mix(ro3, ti, .68) * (.9 + .3 * nz.z) * (1. + (nz.x - .5) * .4);
  float corn = (i1 == 5 ? 1. - t2 : i2 == 5 ? t2 : 0.) * axCorn(gD * 600.) * smoothstep(.5, .56, mk.a); all = mix(all, vec3(.66, .45, .15) * (.8 + .4 * nz.z), corn); ro3 = mix(ro3, vec3(.34, .23, .08), corn);
  float off = smoothstep(18., 80., gFar); if (off > .01 && k > .02) { vec3 P = gD * 600., wd = normalize(axWind.xyz - gD * dot(axWind.xyz, gD)); float g = axGust(P, wd); all *= mix(1., .9 + .62 * g * g, off * .9); float hu = axHue(P); vec4 bl = mix(mix(gBl[i1 * 2], gBl[i2 * 2], t2), mix(gBl[i1 * 2 + 1], gBl[i2 * 2 + 1], t2), hu); all = mix(all, bl.rgb * .8, bl.a * axBlooms(P) * .3 * off); }      // wind and flowers
  float l = dot(col, vec3(.3, .6, .1)); float away = max(smoothstep(8., 55., gFar), smoothstep(.6, .5, mk.a) * .85); col = mix(col, mix(ro3 * (.55 + l * 1.2), all, away), min(1., k * 1.25) * mix(.72, .84, away));
}
{ // what lies on top: roads and squares, banks, snow
  float road = mk.r, wet = mk.g * smoothstep(8., 1., steep * 8.); if (road > .02) { bool stone = false; for (int i = 0; i < 6; i++) if (dot(gD, axPaved[i].xyz) > axPaved[i].w) stone = true; gC = gB = vec3(0.); gR = gO = gW = 0.; vec3 dust = mix(vec3(1., .97, .92), vec3(1.62, 1.36, 1.08), stone ? 0. : (i1 > 5 ? 1. - t2 : 0.) + (i2 > 5 ? t2 : 0.)); lay(vec4(dust, stone ? 16. : 15.), 1., false); float k = smoothstep(.3, .62, road + (gH - .5) * .3 + (nz.z - .5) * .3 - (1. - gH) * .1); col = mix(col, gC / gW, k); bump = mix(bump, gB / gW, k); ro = mix(ro, gR / gW, k); ao = mix(ao, gO / gW, k); }
  if (wet > .02) { gC = gB = vec3(0.); gR = gO = gW = 0.; lay(vec4(1., 1., .96, 14.), 1., false); float k = smoothstep(.35, .8, wet + (gH - .5) * .5); col = mix(col, gC / gW, k); bump = mix(bump, gB / gW, k); ro = mix(ro, gR / gW, k); }
  float top = smoothstep(axSnow.x - 14., axSnow.x + 14., gHi + (nz.x - .5) * 46.) , sn = max(top, axSnow.y) * smoothstep(1.15, .6, steep + (nz.z - .5) * .5); if (sn > .02 && gHi > .4) { gC = gB = vec3(0.); gR = gO = gW = 0.; lay(vec4(1., 1., 1., 6.), 1., false); float k = smoothstep(.3, .7, sn + (.5 - hold) * .4); col = mix(col, gC / gW, k); bump = mix(bump, gB / gW, k); ro = mix(ro, gR / gW, k); ao = mix(ao, 1., k); }
}
{ float v = (nz.x - .5) * .5 + (nz.y - .5) * .34; col *= 1. + v; col = mix(col, col * vec3(1.1, 1.0, .82), clamp(nz.x * 2.2 - .9, 0., 1.) * .5 * (b0.x + b0.y + b1.y)); }
if (axRoad.w > .003 && mk.r > .3) { float q = (1. - mk.r) * 5.5, l = pow(.5 + .5 * cos(q * 6.2832), 14.) * smoothstep(.34, .6, mk.r); totalEmissiveRadiance += axRoad.rgb * axRoad.w * axGlow * l * (.5 + .5 * smoothstep(.35, .75, texture(axNoise, gD * 600. * .021 + vec3(axTime * .03, 0., 0.)).r)) * exp(-gFar * .004); }
float shore = smoothstep(1.1, .1, gHi + (nz.y - .5) * .7) * step(-3., gHi), damp = max(max(shore, smoothstep(.45, .95, mk.g)), axWet * .8); col *= mix(1., .56, damp); ro = mix(ro, .42, damp * .85);
if (gHi < .2) { vec3 q = vAxP.xyz; float t = axTime * .35, a = textureLod(axNoise, q / 5.3 + vec3(t * .06, t * .04, 0.), far3(.19)).g, b = textureLod(axNoise, q / 4.7 - vec3(0., t * .05, t * .06) + .4, far3(.21)).g; col *= 1. + pow(1. - abs(a - b), 9.) * 1.5 * exp(gHi * .28) * smoothstep(.2, -.35, gHi); }       // light dancing on the sea floor
diffuseColor.rgb = col; axOcc = ao * mix(.64, 1., mk.b);`, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(ro, .08, 1.);', '#include <normal_fragment_maps>', `
{ vec3 up = normalize(vAxW + axC / axK), t = gD + up, n = normalize(gN + bump * ${fine ? '.95' : '.8'}); n = n - t * (dot(t, n) / (1. + dot(gD, up))) + up * (2. * dot(gD, n)); normal = normalize(mat3(viewMatrix) * n); }`, '#include <normal_fragment_begin>', 'vec3 normal = vec3(0., 0., 1.), nonPerturbedNormal = normal; float faceDirection = 1.;');
  }, 'ground' + q.tex);
}
