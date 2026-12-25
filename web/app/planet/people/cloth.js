/* Axdio — The planet: how clothes and the things people wear look (on the graphics card): threads from the small pictures of
   tiles.js, seams with stitches along every hem, patterns drawn at any size, felt that catches light at its edges.
   Whose colours: every point knows its slot (top, shoes, hat ...) and which of the three colours it takes, so a new colour is
   only a number and nothing is built again. */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { STUFF } from '/web/app/planet/people/stuffs.js';
import { REST_V, REST_F, TURNED, CORNERS, WARMER, val } from '/web/app/planet/people/paint.js';
export const DYES = 19;

// What each stuff is like, for the vertex shader: two rows of a tiny picture.
let table = null; const list = Object.values(STUFF);
function stuffs(tiles) { if (table) return table; const d = new Float32Array(list.length * 8); list.forEach((s, i) => { d.set([tiles.indexOf(s.tile), 1 / s.size, s.deep, s.rough], i * 4); d.set([s.metal, s.sheen, s.fuzz, s.coat], (list.length + i) * 4); }); table = new T.DataTexture(d, list.length, 2, T.RGBAFormat, T.FloatType); table.needsUpdate = true; return table; }
export function tileTexture({ data, px, n }, sharp = 8) { const t = new T.DataArrayTexture(data, px, px, n); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = sharp; t.needsUpdate = true; return t; }
const flat = new T.DataArrayTexture(new Uint8Array([128, 128, 160, 128]), 1, 1, 1); flat.needsUpdate = true;
export const TILE = val(flat);                             // everyone's cloth looks here: worn smooth until the pictures are there

/* Patterns: k tells how much of the second and the third colour there is at p (metres along the cloth). px: metres a pixel covers. */
export const PATTERNS = /* glsl */`
float pSoft(float d, float px) { return smoothstep(px, -px, d); }
float pHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float pNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(pHash(i), pHash(i + vec2(1., 0.)), f.x), mix(pHash(i + vec2(0., 1.)), pHash(i + 1.), f.x), f.y); }
float pStar(vec2 p, float r) { float a = atan(p.x, p.y), k = 6.2831853 / 5.; a = abs(mod(a + k * .5, k) - k * .5); vec2 q = length(p) * vec2(sin(a), cos(a)) - vec2(0., r), e = vec2(sin(k * .5), cos(k * .5)) * r * .5 - vec2(0., r); q -= e * clamp(dot(q, e) / dot(e, e), 0., 1.); return -length(q) * sign(q.x * e.y - q.y * e.x); }
float pHeart(vec2 p, float r) { p /= r; p.y += .55; p.x = abs(p.x); if (p.y + p.x > 1.) return (length(p - vec2(.25, .75)) - .35355) * r; vec2 a = p - vec2(0., 1.), b = p - .5 * max(p.x + p.y, 0.); return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y) * r; }
float pBar(vec2 p, vec2 a, vec2 b, float r) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)) - r; }
float pNote(vec2 p, float r) { p /= r; float s = .28; vec2 q = p - vec2(-.42, -.62); q = vec2(q.x * .94 + q.y * s, q.y * .94 - q.x * s); float d = length(q * vec2(.82, 1.2)) - .3; vec2 w = p - vec2(.5, -.44); w = vec2(w.x * .94 + w.y * s, w.y * .94 - w.x * s); d = min(d, length(w * vec2(.82, 1.2)) - .3); d = min(d, min(pBar(p, vec2(-.13, -.55), vec2(-.13, .62), .06), pBar(p, vec2(.79, -.37), vec2(.79, .8), .06))); return min(d, max(abs(p.y - .62 - (p.x + .13) * .195) - .17, abs(p.x - .33) - .5)) * r; }
float pBolt(vec2 p, float r) { p /= r; float a = max(max(p.x * .9 + p.y * .32 - .42, -p.x * .92 - p.y * .1 - .34), max(-p.y - .12, p.y - 1.)), b = max(max(p.x * .93 + p.y * .22 - .28, -p.x * .86 - p.y * .42 - .38), max(p.y - .16, -p.y - 1.)); b = max(max(-(p.x + .5) + (p.y + 1.) * .0, p.x - .55 + (.16 - p.y) * .42), max(p.y - .16, -p.x * .55 - p.y * .5 - .5)); return min(a, b) * r; }
float pDisc(vec2 p, float r, float px, out float groove) { float l = length(p); groove = smoothstep(-.2, .6, sin(l * 6.2831853 / (r * .075))) * smoothstep(r * .045, r * .02, px) * step(r * .42, l); return l - r; }
/* returns x: second colour, y: third colour, z: a little darker or lighter */
vec3 fPattern(vec4 pat, vec2 p, vec3 rest, float px, float cell) {
  int id = int(pat.x + .5); if (id == 0) return vec3(0.); float s = pat.y; vec3 k = vec3(0.); if (cell > 0. && id < 30) { p = (floor(p / cell) + .5) * cell; px = max(px * .5, cell * .02); }
  if (id < 30) { p /= s; px /= s; } vec2 f, i;
  if (id == 1) { float y = fract(p.y / .036); k.x = pSoft(abs(y - .5) * .036 - .0072, px); }
  else if (id == 2) { float y = fract(p.y / .09); k.x = pSoft(abs(y - .5) * .09 - .0215, px); k.y = pSoft(abs(abs(y - .5) * .09 - .031) - .0032, px); }
  else if (id == 3) { float x = fract(p.x / .024); k.x = pSoft(abs(x - .5) * .024 - .0026, px); }
  else if (id == 4) { f = abs(fract(p / .034) - .5) * .034; k.x = .5 * (pSoft(f.x - .0085, px) + pSoft(f.y - .0085, px)); }
  else if (id == 5) { f = abs(fract(p / .1) - .5) * .1; float a = pSoft(f.x - .019, px), b = pSoft(f.y - .019, px), c = pSoft(abs(f.x - .035) - .0022, px), d = pSoft(abs(f.y - .035) - .0022, px); k.x = (a + b) * .5; k.y = max(c, d) * .85; }
  else if (id == 6) { vec2 q = p / .034; q.x += step(1., mod(q.y, 2.)) * .5; f = (fract(q) - .5) * .034; k.x = pSoft(length(f) - .0085, px); }
  else if (id == 7) { vec2 q = p / .05; float o = step(1., mod(q.y, 2.)); q.x += o * .5; i = floor(q); f = (fract(q) - .5) * .05; float a = pHash(i) * 6.28, c = cos(a), d = sin(a), r = pSoft(pStar(vec2(f.x * c - f.y * d, f.x * d + f.y * c), .0145), px); k.x = r * step(.33, pHash(i + 3.)); k.y = r - k.x; }
  else if (id == 8) { vec2 q = p / .046; float o = step(1., mod(q.y, 2.)); q.x += o * .5; i = floor(q); f = (fract(q) - .5) * .046; float r = pSoft(pHeart(f, .019), px); k.x = r * step(.33, pHash(i + 3.)); k.y = r - k.x; }
  else if (id == 9) { vec2 q = p / .058; float o = step(1., mod(q.y, 2.)); q.x += o * .5; i = floor(q); f = (fract(q) - .5) * .058; float a = (pHash(i) - .5) * .9, c = cos(a), d = sin(a), r = pSoft(pNote(vec2(f.x * c - f.y * d, f.x * d + f.y * c), .0165), px); k.x = r * step(.4, pHash(i + 5.)); k.y = r - k.x; }
  else if (id == 10) { float y = p.y + sin(p.x * 130.) * .0055, w = fract(y / .034); k.x = pSoft(abs(w - .5) * .034 - .0065, px); }
  else if (id == 11) { float a = pNoise(p * 26.) * .65 + pNoise(p * 58. + 7.) * .35, b = pNoise(p * 24. + 31.) * .65 + pNoise(p * 61. + 17.) * .35; k.x = smoothstep(.55 - px * 30., .55 + px * 30., a); k.y = smoothstep(.61 - px * 30., .61 + px * 30., b); k.x *= 1. - k.y; }
  else if (id == 12) { k.x = smoothstep(.78, .42, rest.y); }
  else if (id == 13) { float y = mod(p.y, .15), z = abs(fract(p.x / .03) - .5) * .03; k.x = pSoft(abs(y - .032 - z) - .0042, px) + pSoft(abs(y - .078 + z) - .0042, px); f = vec2((fract(p.x / .03 + .5) - .5) * .03, y - .055); k.y = pSoft(abs(f.x) + abs(f.y) - .0068, px); k.x = min(1., k.x + pSoft(abs(y - .01) - .003, px) + pSoft(abs(y - .1) - .003, px)); }
  else if (id == 14) { vec2 q = vec2(p.x + p.y * .62, p.x - p.y * .62) / .062; f = abs(fract(q) - .5); i = floor(q); k.x = mod(i.x + i.y, 2.); vec2 g = abs(fract(q + .5) - .5) * .062; k.y = max(pSoft(g.x - .0009, px), pSoft(g.y - .0009, px)) * step(.25, abs(fract((p.y) / .009) - .5) * 2.); }
  else if (id == 15) { vec2 q = p / .056; float o = step(1., mod(q.y, 2.)); q.x += o * .5; i = floor(q); f = (fract(q) - .5) * .056 + (vec2(pHash(i), pHash(i + 9.)) - .5) * .012; float a = atan(f.y, f.x) + pHash(i + 2.) * 6., l = length(f), z = .0098 * (.82 + .3 * cos(a * 5.)); k.x = pSoft(l - z, px); k.y = pSoft(l - .0036, px); k.x *= 1. - k.y; }
  else if (id == 16) { float l = length(p - vec2(0., .62 / s)); k.x = (.5 + .5 * sin(l * 900.)) * .5 * smoothstep(.003, .001, px); k.z = sin(l * 120.) * .06; k.y = pSoft(l - .028, px); }
  else if (id == 17) { float a = pNoise(p * 9. + pNoise(p * 17.) * 2.), b = pNoise(p * 11. + 13. + pNoise(p * 15. + 5.) * 2.); k.x = smoothstep(.35, .7, a); k.y = smoothstep(.45, .8, b) * .85; k.x *= 1. - k.y; }
  else if (id == 18) { vec2 q = p / .062; float o = step(1., mod(q.y, 2.)); q.x += o * .5; i = floor(q); f = (fract(q) - .5) * .062; float r = pSoft(pBolt(f, .02), px); k.x = r * step(.33, pHash(i + 3.)); k.y = r - k.x; }
  else if (id == 19) { vec2 q = p / .04; i = floor(q); f = (fract(q) - .5) * .04; float a = pHash(i) * 6.28, h = pHash(i + 5.); f = vec2(f.x * cos(a) - f.y * sin(a), f.x * sin(a) + f.y * cos(a)); float d = h < .3 ? abs(length(f) - .007) - .0018 : h < .6 ? pBar(f, vec2(-.009, 0.), vec2(.009, 0.), .0021) : h < .85 ? max(abs(f.x) * .87 + f.y * .5, -f.y) - .006 : length(f) - .0036; float r = pSoft(d, px); k.x = r * step(.45, pHash(i + 8.)); k.y = r - k.x; }
  else if (id == 20) { vec2 q = p / .03; i = floor(q); float b = 9., b2 = 9.; for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) { vec2 o = vec2(x, y), h = vec2(pHash(i + o), pHash(i + o + 4.)); float l = length(o + .15 + .7 * h - fract(q)) * (.85 + .3 * h.x); if (l < b) { b2 = b; b = l; } } float w = pNoise(p * 160.); k.x = smoothstep(.12, .06, abs(b - .3) - .02 - .05 * w) * step(.25, w + .1); k.y = smoothstep(.24, .16, b); }
  else if (id == 21) { float x = p.x / .02, c = floor(x), h = .018 + .085 * pHash(vec2(c, 3.)) * (.6 + .4 * sin(c * .9)), y = rest.y - .575; float in1 = pSoft(abs(fract(x) - .5) * .02 - .0068, px) * step(0., y) * step(y, h) * pSoft(abs(fract(y / .0115) - .5) * .0115 - .0042, px); k.x = in1 * step(y, h * .72); k.y = in1 - k.x; }
  else {
    /* a picture on the chest */
    if (rest.z < 0.) return k; vec2 q = vec2(rest.x, rest.y - uChest.x) / uChest.y; float d = 9.;
    if (id == 30) { d = pStar(q, .047); k.y = pSoft(abs(d - .006) - .0014, px); }
    else if (id == 31) d = pHeart(q - vec2(0., .002), .07);
    else if (id == 32) d = pNote(q, .04);
    else if (id == 33) { d = pBolt(q, .05); k.y = pSoft(abs(d - .006) - .0014, px); }
    else if (id == 34) { float g, l = length(q); d = pDisc(q, .052, px, g); k.x = pSoft(d, px); k.z = -g * .16 * k.x; float a = atan(q.y, q.x); k.z += k.x * .14 * pow(abs(sin(a + .6)), 12.) * step(.02, l); k.y = pSoft(l - .0185, px); k.x *= 1. - k.y; float h = pSoft(l - .0035, px); k.y *= 1. - h; return k; }
    else if (id == 35) { float l = length(q); d = l - .05; k.x = pSoft(d, px); vec2 e = vec2(abs(q.x), q.y); k.y = max(pSoft(length((e - vec2(.0165, .012)) * vec2(1., .62)) - .0062, px), pSoft(max(abs(length(q - vec2(0., .004)) - .028) - .0026, q.y + .004), px)); k.x *= 1. - k.y; return k; }
    else if (id == 36) { d = max(length(q) - .048, .04 - length(q - vec2(.02, .012))); k.y = pSoft(pStar(q - vec2(.026, .006), .0125), px); }
    else if (id == 37) { float cap = max(length(q * vec2(.86, 1.) - vec2(0., .004)) - .042, -q.y + .002), st = pBar(q, vec2(0., -.002), vec2(0., -.036), .0135); k.y = max(pSoft(st, px) * (1. - pSoft(cap, px)), pSoft(min(length(q - vec2(-.02, .019)) - .0075, min(length(q - vec2(.012, .03)) - .0062, length(q - vec2(.027, .012)) - .0056)), px) * pSoft(cap, px)); k.x = pSoft(cap, px) * (1. - k.y); return k; }
    else if (id == 38) { vec2 e = vec2(abs(q.x), q.y); d = min(length(q * vec2(.84, 1.) + vec2(0., .008)) - .038, max(max(e.x * .96 + e.y * .28 - .0475, -e.x * .5 + e.y * .86 - .034), -(e.y - .0))); d = min(d, max(max(abs(e.x - .0275) * 1.35 + (e.y - .046), -.02 - e.y), -1.)); k.x = pSoft(d, px); k.y = max(pSoft(length((e - vec2(.0165, -.002)) * vec2(1., .7)) - .0052, px), pSoft(length((q + vec2(0., .0135)) * vec2(.8, 1.2)) - .0036, px)); k.x *= 1. - k.y; return k; }
    else if (id == 39) { float l = length(q - vec2(0., -.026)); if (q.y > -.026 && l < .07) { float w = (l - .022) / .048; if (w > 0. && w < 1.) { k.x = step(fract(w * 2.5), .5); k.y = 1. - k.x; k *= pSoft(l - .07, px); } } return k; }
    else if (id == 40) { float l = length(q), a = atan(q.y, q.x), ray = pBar(vec2(l, 0.), vec2(.037, 0.), vec2(.052, 0.), 0.); d = min(l - .027, max(abs(mod(a, .785398) - .3927) * l - .0038, abs(l - .0435) - .0085)); }
    else if (id == 41) { vec2 e = q; float y = e.y; for (int n = -3; n < 4; n++) { float h = .018 + .05 * abs(sin(float(n) * 1.7 + .9)); d = min(d, pBar(e, vec2(float(n) * .0135, -h * .5), vec2(float(n) * .0135, h * .5), .0042)); } }
    k.x = max(k.x, pSoft(d, px)); k.x *= 1. - k.y;
  }
  return k;
}`;

const CLOTH_LIGHT = /* glsl */`
float peSoft = 0., peOpen = 1., peSheen = 0., peFuzz = 0.; vec3 peTone = vec3(1.);
void RE_Direct_Cloth(const in IncidentLight L, const in vec3 gp, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial material, inout ReflectedLight R) {
  float nl = dot(n, L.direction), w = .22 * peFuzz + .1 * peSheen, s = saturate((nl + w) / (1. + w)), nv = saturate(dot(n, v)); vec3 lit = s * L.color;
  R.directDiffuse += lit * BRDF_Lambert(material.diffuseContribution); R.directSpecular += saturate(nl) * L.color * BRDF_GGX(L.direction, v, n, material) * material.multiScatteringCompensation;
  vec3 h = normalize(L.direction + v); float nh = saturate(dot(n, h)), sn = sqrt(1. - nh * nh); R.directSpecular += peSheen * lit * (peTone * .85 + .05) * pow(sn, 3.) * .5 / (4. * (saturate(nl) + nv - saturate(nl) * nv) + .1) + peFuzz * lit * peTone * pow(1. - nv, 3.5) * .3;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Cloth
`;
// A hem: the ridge of the cloth folded in under it, and one or two rows of stitches. e: how far from the edge, E: the way in.
const SEWN = /* glsl */`
void peHem(float e, vec3 E, float al, int sew, vec3 thread, float px, float fine, inout vec3 c, inout vec3 n) {
  if (e < 0. || e > .024) return; if (sew < 6) { c *= 1. - .3 * exp(-pow((e - .0175) / .0016, 2.)) * fine; n = normalize(n + E * smoothstep(.0145, .017, e) * smoothstep(.0205, .0178, e) * .55 * fine); } if (sew == 3) return;
  float o = sew == 2 || sew == 4 || sew == 7 ? (e < .00965 ? e - .0068 : e - .0125) : e - .0085, t = fract(al / .0068), line = smoothstep(.00115 + px, .00075 - px * .3, abs(o)) * smoothstep(.5, .42, abs(t - .5) + .1) * fine;
  c = mix(c, thread, line * .85); n = normalize(n + E * line * clamp(o / .0011, -1., 1.) * .8); c *= 1. - .22 * smoothstep(.0032, .001, abs(o)) * (1. - line) * fine;
}`;
// The face as it's seen from far away: eyes, brows and a mouth, nothing more.
const FACE_FAR = /* glsl */`
uniform vec4 uHead, uEyeA, uEyeB, uIris, uLook, uBrowA, uBrowB, uMouthA, uMouthB, uCheekA; uniform vec3 uIrisC[4], uWhite, uBrowK, uLashC, uCheekK;
void peFar(vec3 q, float px, inout vec3 c) {
  if (q.z < .02 || q.y < -.02) return; float side = q.x > 0. ? uLook.z : uLook.w, s = q.x > 0. ? 1. : -1.; vec2 a = vec2(abs(q.x), q.y); float ck = length((a - uCheekA.xy) * vec2(1., 1.2)) / uCheekA.z; c = mix(c, uCheekK, uCheekA.w * exp(-ck * ck * 1.6));
  vec2 e = (a - uEyeA.xy) / (uEyeB.xy * vec2(1., max(1. - side, .08))); float r = length(e), w = px / uEyeB.x + .04, i = length(e - vec2(uLook.x * s * .3, uLook.y * .3)) / max(uIris.x, .1); vec3 k = mix(uWhite, mix(uIrisC[0] * .5, uIrisC[1] * .25, .5), smoothstep(1. + w, 1. - w, i)); k = mix(k, uLashC, max(smoothstep(.8, 1., r) * step(0., e.y), step(.9, side))); c = mix(c, k, smoothstep(1. + w, 1. - w, r));
  if (uBrowB.w > 0.) c = mix(c, uBrowK, smoothstep(uBrowA.w + px, uBrowA.w - px, length(vec2(max(abs(a.x - uBrowA.x) - uBrowA.z, 0.), a.y - uBrowA.y))));
  if (uMouthB.x > 0.) { vec2 m = vec2(q.x, q.y - uMouthA.y); float d = abs(m.y - .3 * (m.x * m.x / uMouthB.x - uMouthB.x * .4)); c = mix(c, uLashC, .75 * smoothstep(.006 + px, .002, d) * smoothstep(uMouthB.x + px, uMouthB.x - px, abs(m.x))); }
}`;
export const clothUniforms = () => ({ uTiles: TILE, uStuff: val(null), uDye: val(Array.from({ length: DYES * 3 }, () => new T.Color('#888'))), uPat: val(Array.from({ length: DYES }, () => new T.Vector4(0, 1, 0, 0))), uChest: val(new T.Vector4(.69, 1, 0, 0)) });
export function clothMaterial(tiles, u = clothUniforms(), { glass = false, far = false } = {}) {
  u.uStuff.value = stuffs(tiles); const m = new T.MeshStandardMaterial({ roughness: 1, metalness: 1, side: T.DoubleSide, ...(glass ? { transparent: true, depthWrite: false } : {}) }); m.userData.u = u;
  return hook(m, s => {
    Object.assign(s.uniforms, u); s.vertexShader = into(s.vertexShader, '#include <skinning_pars_vertex>', '$&' + REST_V + /* glsl */`
      attribute vec4 color, mat, dye, trim; uniform sampler2D uStuff; varying vec4 vPaint, vStuffA, vStuffB, vDye, vMat, vWeave; varying vec2 vFold;`,
      '#include <begin_vertex>', /* glsl */`$&
      vRest = position; vPaint = color; vDye = vec4(dye.xyz, dye.w / 255.); vMat = vec4(mat.x, mat.y / 255., mat.z, mat.w / 255.); vWeave = vec4(uv, trim.xy); vFold = trim.zw; { int i = int(mat.x + .5); vStuffA = texelFetch(uStuff, ivec2(i, 0), 0); vStuffB = texelFetch(uStuff, ivec2(i, 1), 0); }`, '#include <project_vertex>', '$&\n' + TURNED);
    s.fragmentShader = into(s.fragmentShader, '#include <common>', /* glsl */`$&
      uniform mediump sampler2DArray uTiles; uniform vec3 uDye[${DYES * 3}]; uniform vec4 uPat[${DYES}], uChest; varying vec4 vPaint, vStuffA, vStuffB, vDye, vMat, vWeave; varying vec2 vFold;` + REST_F + PATTERNS + SEWN + (far ? FACE_FAR : ''), '#include <lights_physical_pars_fragment>', '$&\n' + CLOTH_LIGHT,
      '#include <clearcoat_normal_fragment_maps>', /* glsl */`$&
      mat3 peM = peTurned(); vec3 peN0 = normalize(normal * peM), peN1 = peN0, dX = dFdx(vRest), dY = dFdy(vRest), pX = cross(dY, peN0), pY = cross(peN0, dX); float px = max(length(dX), length(dY)) * .7; vec2 uvm = vWeave.xy; bool back = !gl_FrontFacing;
      /* threads */
      vec2 run = vMat.z < .5 ? uvm : vec2(vRest.x + vRest.y + vRest.z); vec4 th; float on = vStuffA.y, deep = vStuffA.z; if (vMat.z < .5) { vec2 a = dFdx(uvm), b = dFdy(uvm); vec3 t = pX * a.x + pY * b.x, bt = pX * a.y + pY * b.y; float k = inversesqrt(max(max(dot(t, t), dot(bt, bt)), 1e-18)); th = texture(uTiles, vec3(uvm * on, vStuffA.x)); vec2 n = (th.xy * 2. - 1.) * deep; peN1 = normalize(peN0 + (t * n.x + bt * n.y) * k); }
      else { vec3 w = pow(abs(peN0), vec3(4.)); w /= w.x + w.y + w.z; vec4 a = texture(uTiles, vec3(vRest.zy * on, vStuffA.x)), b = texture(uTiles, vec3(vRest.xz * on, vStuffA.x)), c = texture(uTiles, vec3(vRest.xy * on, vStuffA.x)); th = a * w.x + b * w.y + c * w.z; vec2 na = (a.xy * 2. - 1.) * deep * w.x, nb = (b.xy * 2. - 1.) * deep * w.y, nc = (c.xy * 2. - 1.) * deep * w.z; peN1 = normalize(peN0 + vec3(0., na.y, na.x) + vec3(nb.x, 0., nb.y) + vec3(nc.x, nc.y, 0.)); uvm = vRest.xy; }
      /* whose colour, and a pattern */
      int slot = int(vDye.x + .5), role = int(vDye.y + .5); vec3 c = pow(vPaint.rgb, vec3(2.2)); if (role > 0) c *= uDye[slot * 3 + role - 1];
      if (role == 1 && uPat[slot].x > .5) { bool knitted = vStuffB.z > .2 && abs(vStuffA.x - 3.) < 1.1; vec3 k = fPattern(uPat[slot], uvm, vRest, px, knitted ? 1. / (on * 6.) : 0.); c = mix(c, uDye[slot * 3 + 1], k.x); c = mix(c, uDye[slot * 3 + 2], k.y); c *= 1. + k.z; }
      float cloudy = pNoise(vRest.xy * 19. + vRest.z * 11.) * .6 + pNoise(vRest.zy * 43. + vRest.x * 23.) * .4; c *= mix(1., .86 + .28 * cloudy, .5); c *= mix(1., .5 + .8 * th.z, clamp(deep, 0., 1.) * .62);
      if (abs(vStuffA.x - 5.) < .5) { c = mix(c, vec3(dot(c, vec3(.33))) * 1.5 + .06, smoothstep(.45, .85, th.z) * .22 + smoothstep(.55, .8, cloudy) * .1); }
      /* folds: soft waves, sharper at their crests */
      if (vFold.y > .004) { float w = vFold.x + (pNoise(vRest.xy * 15. + vRest.z * 11.) - .5) * 2.4, h = sin(w), a = vFold.y * smoothstep(.02, .005, px); vec3 W = pX * dFdx(vFold.x) + pY * dFdy(vFold.x); W /= max(length(W), 1e-9); peN1 = normalize(peN1 - W * cos(w) * (1. + .45 * h) * a); c *= 1. + min(h, 0.) * a * .55; }
      /* seams: a groove, and stitches beside it */
      int fl = int(vDye.z + .5), sew = fl >> 3; if (sew > 0 && !back) {
        float e = vWeave.z, sd = vWeave.w, fine = smoothstep(.0024, .0009, px); vec3 E = pX * dFdx(e) + pY * dFdy(e), Q = pX * dFdx(sd) + pY * dFdy(sd); E /= max(length(E), 1e-9); Q /= max(length(Q), 1e-9); vec3 thread = role > 0 ? mix(c * 1.6 + .035, uDye[slot * 3 + 2], sew > 3 ? 1. : .0) : c * 1.5 + .03;
        float al = (fl & 1) == 1 ? run.y : run.x, as = (fl & 2) == 2 ? run.x : run.y; peHem(e, E, al, sew, thread, px, fine, c, peN1);
        if ((fl & 4) == 4) peHem(sd, Q, al, sew, thread, px, fine, c, peN1);
        else if (sd < .02) { float g = exp(-pow(sd / .0014, 2.)) * fine; c *= 1. - .42 * g; peN1 = normalize(peN1 - Q * smoothstep(.0046, .0, sd) * smoothstep(.0, .0004, sd) * .5 * fine); if (sew != 3) { float t = fract(as / .0068), line = smoothstep(.00115 + px, .00075 - px * .3, abs(sd - .0058)) * smoothstep(.5, .42, abs(t - .5) + .1) * fine; c = mix(c, thread, line * .8); } }
      }
      ${far ? 'if (slot > 16) peFar((vRest - uHead.xyz) / uHead.w, px / uHead.w, c);' : ''}
      peOpen = vPaint.a; if (back) { c *= .5; peOpen *= .55; }
      diffuseColor.rgb = c; roughnessFactor = clamp(vStuffA.w * (.72 + .56 * th.w) , .04, 1.); roughnessFactor = max(roughnessFactor, min(1., .02 + px * 6.)); metalnessFactor = vStuffB.x; peSheen = vStuffB.y; peFuzz = vStuffB.z; peTone = c; peSoft = vStuffB.z * .5;
      normal = normalize(normal + peM * (peN1 - peN0)); { vec3 v = normalize(vViewPosition); float f = dot(normal, v); if (f < .03) normal = normalize(normal + v * (.05 - f)); }`,
      '#include <aomap_fragment>', '$&\n' + CORNERS + /* glsl */`
      { float nv = saturate(dot(normal, normalize(vViewPosition))); vec3 all = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(.02)); reflectedLight.indirectDiffuse += all * peTone * (peFuzz * .35 * pow(1. - nv, 3.) + peSheen * .3 * pow(1. - nv, 4.)); totalEmissiveRadiance += peTone * vMat.y * 2.6; }`);
    if (glass) s.fragmentShader = into(s.fragmentShader, '#include <opaque_fragment>', 'diffuseColor.a = mix(vDye.w, 1., pow(1. - saturate(dot(normal, normalize(vViewPosition))), 4.) * .8); diffuseColor.a = clamp(diffuseColor.a + dot(reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3(.33)), 0., 1.);\n$&');
  }, glass ? 'people-glass' : far ? 'people-far' : 'people-cloth');
}

/* ---- Hair ---- */
export const hairUniforms = () => ({ uHairA: val(new T.Color('#3a241a')), uHairB: val(new T.Color('#6b4228')), uHairC: val(new T.Color('#e8b060')), uHairK: val(new T.Vector4(.5, 0, 0, 0)) });          // roots, lengths, streaks; how far down the colour changes, how many streaks
export function hairMaterial(u = hairUniforms()) {
  const m = new T.MeshStandardMaterial({ roughness: .5, metalness: 0, side: T.DoubleSide }); m.userData.u = u;
  return hook(m, s => {
    Object.assign(s.uniforms, u); s.vertexShader = into(s.vertexShader, '#include <skinning_pars_vertex>', '$&' + REST_V + '\nattribute vec4 strand, grain; varying vec4 vStrand; varying vec3 vGrain;', '#include <begin_vertex>', '$&\nvRest = position; vStrand = strand;', '#include <project_vertex>', '$&\n' + TURNED + ' vGrain = peTurnM * grain.xyz;');
    s.fragmentShader = into(s.fragmentShader, '#include <common>', '$&\nuniform vec3 uHairA, uHairB, uHairC; uniform vec4 uHairK; varying vec4 vStrand; varying vec3 vGrain;' + REST_F, '#include <lights_physical_pars_fragment>', /* glsl */`$&
      float peSoft = 0., peOpen = 1.; vec3 peGrain = vec3(0., 1., 0.), peTone = vec3(0.); float peShift = 0.;
      // Two bands of shine across the strands, as on real hair: a sharp pale one and a wide one in the hair's own colour.
      vec3 peBands(vec3 L, vec3 v, vec3 n) { vec3 h = normalize(L + v), t1 = normalize(peGrain + n * (peShift - .06)), t2 = normalize(peGrain + n * (peShift + .16)); float a = dot(t1, h), b = dot(t2, h); return vec3(.05, .048, .045) * pow(max(1. - a * a, 0.), 90.) * 2.4 + peTone * pow(max(1. - b * b, 0.), 18.) * .55; }
      void RE_Direct_Hair(const in IncidentLight L, const in vec3 gp, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial material, inout ReflectedLight R) {
        float nl = dot(n, L.direction), s = saturate((nl + .25) / 1.25); R.directDiffuse += s * L.color * BRDF_Lambert(material.diffuseContribution); R.directSpecular += peBands(L.direction, v, n) * L.color * smoothstep(-.1, .35, nl); float rim = pow(1. - saturate(dot(n, v)), 3.) * saturate(dot(-v, L.direction) * .6 + .4); R.directSpecular += peTone * L.color * rim * .35 * smoothstep(-.5, .3, nl);
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Hair
      `, '#include <clearcoat_normal_fragment_maps>', /* glsl */`$&
      { mat3 M = peTurned(); vec3 g = normalize(vGrain), n0 = normal, side = normalize(cross(n0, g)); float al = vStrand.x, ac = vStrand.y * 2. - 1., id = vStrand.z, w = max(fwidth(ac), fwidth(id) * .0);
        /* a few soft grooves, and fine hairs between them */
        float q = ac * 6. + id * 31., f1 = sin(q * 1.7 + sin(al * 4. + id * 20.) * .5), f2 = sin(q * 5.1 + id * 9. + sin(al * 5. + id * 11.) * .5), f3 = sin(q * 19. + id * 40. + sin(al * 11.) * .4); float show = smoothstep(.2, .04, w), fine = smoothstep(.05, .012, w); float lines = (f1 * .4 + f2 * .28) * show + f3 * .16 * fine;
        normal = normalize(n0 + side * (cos(q * 1.7 + sin(al * 4. + id * 20.) * .5) * .15 * show + cos(q * 5.1 + id * 9. + sin(al * 5. + id * 11.) * .5) * .1 * show + cos(q * 19. + id * 40. + sin(al * 11.) * .4) * .07 * fine)); peGrain = normalize(g + side * lines * .05); peShift = lines * .06 + (id - .5) * .08;
        float t = smoothstep(uHairK.x - .35, uHairK.x + .35, al + (id - .5) * .16 + lines * .05); vec3 c = mix(uHairA, uHairB, t); float streak = step(1. - uHairK.y, fract(id * 7.31)) * smoothstep(.0, .2, al); c = mix(c, uHairC, streak * .85); c *= (.88 + .24 * id) * (.97 + .1 * lines); c *= mix(.72, 1.08, smoothstep(0., .5, al));
        diffuseColor.rgb = c; peTone = mix(c * 1.6 + .02, vec3(dot(c, vec3(.33))), .1); peOpen = vStrand.w * mix(.8, 1., 1. - abs(ac) * .35); peSoft = .4; roughnessFactor = .56; vec3 v = normalize(vViewPosition); float d = dot(normal, v); if (d < .02) normal = normalize(normal + v * (.05 - d)); }`,
      '#include <aomap_fragment>', '$&\n' + CORNERS + '{ vec3 v = normalize(vViewPosition), up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz); vec3 all = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(.01)); reflectedLight.indirectSpecular *= .35; reflectedLight.indirectSpecular += peBands(normalize(up + v * .55), v, normal) * all * 1.1; reflectedLight.indirectDiffuse *= 1.25; }' + WARMER(.4));
  }, 'people-hair');
}
