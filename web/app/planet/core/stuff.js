/* Axdio — The planet: the one material for everything that was made: houses, instruments, furniture, clothes. Each vertex says
   what it's made of, so a whole house or outfit is a single draw call. Attributes:
   position (metres), normal, uv (metres along the surface, grain along v; needn't be there if everything lies "from three sides"),
   tint (4 bytes: sRGB, and how open it is to the light: 255 open, 0 a dark corner), mat (4 bytes: number in STUFF, glow, 0: lies by uv,
   1: from three sides by position, wear 0-255: how much of the finish has rubbed off).
   The pictures come from two texture sets, "stuff" (cloth, leather, metal ...) and "build" (planks, bricks ...). */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
const S = ['plain', 'felt', 'knit', 'rib', 'denim', 'cotton', 'canvas', 'corduroy', 'wool', 'velvet', 'silk', 'leather', 'suede', 'quilt', 'lace', 'straw', 'rope', 'rubber', 'wood', 'paint', 'worn', 'brass', 'steel', 'hammered', 'glaze', 'horn', 'cork', 'paper', 'fur', 'feather', 'vinyl', 'glass'];
const B = ['planks', 'painted', 'parquet', 'logs', 'plaster', 'brick', 'ashlar', 'rubble', 'shingles', 'rooftiles', 'slateroof', 'thatch', 'tiles', 'marble', 'concrete', 'sheet', 'rust', 'carpet', 'canvasroof', 'hay'];
export const STUFF = Object.fromEntries([...S.map((k, i) => [k, i]), ...B.map((k, i) => [k, i + 32])]), NAMES = { stuff: S, build: B };
// [metres a tile covers, roughness, metal, bump, fuzz] until the pictures are here (sizes and roughness then come with them)
const LOOK = { plain: [.4, .55, 0, .3, 0], felt: [.25, .95, 0, .7, .5], knit: [.18, .9, 0, 1, .45], rib: [.12, .9, 0, 1, .4], denim: [.16, .85, 0, .8, .15], cotton: [.14, .88, 0, .7, .15], canvas: [.2, .85, 0, .8, .1], corduroy: [.16, .85, 0, 1, .4], wool: [.22, .95, 0, 1, .6], velvet: [.25, .7, 0, .5, 1], silk: [.3, .35, 0, .4, .35], leather: [.3, .5, 0, .8, .05], suede: [.3, .92, 0, .6, .5], quilt: [.3, .7, 0, 1, .2], lace: [.12, .85, 0, .8, .1], straw: [.2, .75, 0, 1, .05], rope: [.1, .9, 0, 1, .15], rubber: [.3, .65, 0, .4, 0], wood: [.6, .5, 0, .6, 0], paint: [.4, .32, 0, .35, 0], worn: [.6, .45, .1, .6, 0], brass: [.4, .28, 1, .4, 0], steel: [.4, .32, 1, .4, 0], hammered: [.4, .3, 1, 1, 0], glaze: [.5, .14, 0, .3, 0], horn: [.4, .35, 0, .4, 0], cork: [.25, .9, 0, .9, 0], paper: [.4, .85, 0, .4, 0], fur: [.2, .95, 0, 1, .8], feather: [.2, .8, 0, .9, .3], vinyl: [.3, .22, 0, .8, 0], glass: [.6, .05, 0, .1, 0],
  planks: [1.6, .75, 0, 1, 0], painted: [1.6, .55, 0, .9, 0], parquet: [1.6, .45, 0, .6, 0], logs: [1.6, .85, 0, 1, 0], plaster: [2, .85, 0, .7, 0], brick: [1.6, .85, 0, 1, 0], ashlar: [2.2, .8, 0, 1, 0], rubble: [2.4, .85, 0, 1, 0], shingles: [1.6, .8, 0, 1, 0], rooftiles: [1.6, .7, 0, 1, 0], slateroof: [1.6, .55, 0, 1, 0], thatch: [1.6, .95, 0, 1, .1], tiles: [1, .2, 0, .6, 0], marble: [2, .2, 0, .2, 0], concrete: [2, .8, 0, .6, 0], sheet: [1.6, .4, 1, .8, 0], rust: [1.6, .8, .5, .8, 0], carpet: [1, .95, 0, .8, .5], canvasroof: [1.6, .8, 0, .6, .1], hay: [1.2, .95, 0, 1, .1] };
const ALL = [...S, ...B], one = (list, px) => { const t = new T.DataArrayTexture(new Uint8Array(list.flatMap(() => px)), 1, 1, list.length); t.format = T.RGBAFormat; t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; return t; };
export const MU = { sC: { value: one(S, [255, 255, 255, 128]) }, sN: { value: one(S, [128, 128, 128, 255]) }, bC: { value: one(B, [255, 255, 255, 128]) }, bN: { value: one(B, [128, 128, 128, 255]) }, sK: { value: ALL.map(k => new T.Vector4(1 / LOOK[k][0], LOOK[k][2], LOOK[k][4], LOOK[k][3])) }, sA: { value: ALL.map(k => new T.Vector4(1, 1, 1, LOOK[k][1])) }, sR: { value: ALL.map(() => .5) }, stWinter: { value: 0 } };
// The pictures of a set: colour and shape arrays, layers from assets/tex/sets.js.
export function dressStuff(set, colour, shape, layers) { const names = NAMES[set], at = set === 'build' ? 32 : 0; for (const t of [colour, shape]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; } MU[set === 'build' ? 'bC' : 'sC'].value = colour; MU[set === 'build' ? 'bN' : 'sN'].value = shape; layers.forEach((l, i) => { if (names[i] !== l.key && !(l.key === 'mesh' && names[i] === 'lace')) console.warn('planet: surface', i, 'is', l.key, 'not', names[i]); MU.sK.value[at + i].x = 1 / l.size; MU.sA.value[at + i].set(...l.avg, LOOK[names[i]][1]); MU.sR.value[at + i] = l.rough; }); }

const VERT = `attribute vec4 mat, tint; flat out vec4 vMat; varying vec3 vOP, vON; varying vec2 vMu; varying vec4 vTint;`;
export const FRAG = (fine = true) => /* glsl */`
flat in vec4 vMat; varying vec3 vOP, vON; varying vec2 vMu; varying vec4 vTint; uniform highp sampler2DArray sC, sN, bC, bN; uniform vec4 sK[${ALL.length}], sA[${ALL.length}]; uniform float sR[${ALL.length}], stWinter;
vec4 mC(int i, vec2 u) { return i < 32 ? texture(sC, vec3(u, float(i))) : texture(bC, vec3(u, float(i - 32))); }
vec4 mN(int i, vec2 u) { return i < 32 ? texture(sN, vec3(u, float(i))) : texture(bN, vec3(u, float(i - 32))); }
// How a bump picture laid over the surface by u tips the normal (worked out from how u changes across the screen).
vec3 tip(vec3 n, vec2 u, vec2 k) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 a = dFdx(u), b = dFdy(u); vec3 q = cross(py, n), r = cross(n, px), t = q * a.x + r * b.x, s = q * a.y + r * b.y; float m = max(dot(t, t), dot(s, s)); return m == 0. ? vec3(0.) : (t * k.x + s * k.y) * inversesqrt(m) * faceSign; }
struct Stuff { vec4 c; vec3 b; float r, o; };
Stuff stuffAt(int i, vec3 n) {
  float z = sK[i].x; Stuff s; vec4 c, m;
  if (vMat.z < .5) { vec2 u = vMu * z; c = mC(i, u); m = mN(i, u); s.b = tip(n, u, m.xy * 2. - 1.); }
  else { vec3 a = abs(vON); vec3 p = vOP * z; vec2 ux = vec2(p.z, p.y), uy = vec2(p.x, p.z), uz = p.xy; ${fine ? `vec3 w = pow(a, vec3(6.)); w /= w.x + w.y + w.z; w = max(w - .12, 0.); w /= w.x + w.y + w.z; c = m = vec4(0.); s.b = vec3(0.);
    if (w.x > 0.) { vec4 t = mN(i, ux); c += mC(i, ux) * w.x; m += t * w.x; s.b += tip(n, ux, t.xy * 2. - 1.) * w.x; } if (w.y > 0.) { vec4 t = mN(i, uy); c += mC(i, uy) * w.y; m += t * w.y; s.b += tip(n, uy, t.xy * 2. - 1.) * w.y; } if (w.z > 0.) { vec4 t = mN(i, uz); c += mC(i, uz) * w.z; m += t * w.z; s.b += tip(n, uz, t.xy * 2. - 1.) * w.z; }` : 'vec2 u = a.x > a.y && a.x > a.z ? ux : a.y > a.z ? uy : uz; c = mC(i, u); m = mN(i, u); s.b = tip(n, u, m.xy * 2. - 1.);'} }
  s.c = vec4(c.rgb / sA[i].rgb, c.a); s.r = clamp(sA[i].w * (1. + (m.z - sR[i]) / max(sR[i], .1) * .9), .04, 1.); s.o = m.w; return s;
}`;
/* A material like that. o: anything for MeshStandardMaterial (or physical: { physical: true }); more(shader): further changes. */
export function stuff(o = {}, more, key = '') {
  const { physical, fine = true, ...rest } = o, m = new (physical ? T.MeshPhysicalMaterial : T.MeshStandardMaterial)({ ...rest });
  hook(m, s => {
    Object.assign(s.uniforms, MU); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + VERT, '#include <begin_vertex>', `#include <begin_vertex>
vMat = floor(mat * 255. + .5); vOP = position; vON = normal; vTint = tint; vMu = uv;`);
    s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nfloat faceSign = 1.;\n' + FRAG(fine) + '\nStuff st; int stI; float stWear;', '#include <map_fragment>', `
faceSign = gl_FrontFacing ? 1. : -1.; stI = int(vMat.x); st = stuffAt(stI, normalize(vNormal) * (gl_FrontFacing ? 1. : -1.)); vec3 paint = vTint.rgb * vTint.rgb * (vTint.rgb * .305306011 + .682171111) + vTint.rgb * .012522878; diffuseColor.rgb *= paint * st.c.rgb;
stWear = vMat.w / 255.; if (stWear > 0.) { float k = smoothstep(.62, .3, st.c.a + (1. - stWear) * .7 - .1); diffuseColor.rgb = mix(diffuseColor.rgb, sA[stI].rgb * .9 * (.6 + .4 * dot(paint, vec3(.33))), k * .8); st.r = mix(st.r, .85, k); }
axOcc = (vTint.a * .85 + .15) * mix(1., st.o, .8); axLit = mix(.55, 1., smoothstep(0., .45, vTint.a));`, '#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(st.r * roughness, .04, 1.);', '#include <metalnessmap_fragment>', 'float metalnessFactor = sK[stI].y * (1. - .8 * stWear * smoothstep(.6, .3, st.c.a));', '#include <normal_fragment_maps>', 'normal = normalize(normal + st.b * sK[stI].w);', '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vMat.y > 0.) totalEmissiveRadiance += paint * (vMat.y / 255.) * axGlow * 2.6;', '#include <aomap_fragment>', `#include <aomap_fragment>
if (sK[stI].z > 0.) { float rim = pow(1. - clamp(dot(normal, geometryViewDir), 0., 1.), 3.); vec3 all = irradiance;
#if NUM_DIR_LIGHTS > 0
 all += directLight.color * clamp(dot(normal, directLight.direction) * .5 + .5, 0., 1.) * .6;
#endif
 reflectedLight.indirectDiffuse += all * (diffuseColor.rgb * .7 + .02) * rim * sK[stI].z * .3183; }`);
    more?.(s);
  }, 'stuff' + fine + key); m.defines = { ...m.defines }; return m;
}
/* Gives a geometry its material: made('brass', '#c9a24b', geometry, { glow: 0-1, wear: 0-1, open: 0-1, by: 'uv' | 'sides' }). Fills tint and mat for all its vertices. */
export function made(name, colour, g, o = {}) { const n = g.attributes.position.count, hex = new T.Color(colour).getHexString(), v = parseInt(hex, 16), tint = new Uint8Array(n * 4), mat = new Uint8Array(n * 4), i = STUFF[name]; if (i === undefined) throw new Error('no such stuff: ' + name); for (let k = 0; k < n; k++) { tint[k * 4] = v >> 16; tint[k * 4 + 1] = v >> 8 & 255; tint[k * 4 + 2] = v & 255; tint[k * 4 + 3] = Math.round((o.open ?? 1) * 255); mat[k * 4] = i; mat[k * 4 + 1] = Math.round((o.glow || 0) * 255); mat[k * 4 + 2] = o.by === 'uv' ? 0 : 1; mat[k * 4 + 3] = Math.round((o.wear || 0) * 255); } g.setAttribute('tint', new T.BufferAttribute(tint, 4, true)); g.setAttribute('mat', new T.BufferAttribute(mat, 4, true)); return g; }
