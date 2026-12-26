/* Axdio — The planet: loose rocks: scanned ones (assets/rock, made by the texture tools), drawn like plants, many of a kind in
   one call. Their pictures hold the colour with the light that gets into hollows, and which way the surface looks in the rock's
   own space. Every land tints them, moss, sand or snow lies on their upper sides. */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { FU, FRAME, SINCE, DITHER } from '/web/app/planet/nature/look.js';
import { ROCKS } from '/web/app/planet/assets/rock/rocks.js';
export const RU = { rkC: { value: null }, rkN: { value: null } };
const STAND = /* glsl */`
attribute vec4 here, how, more; attribute float since; uniform highp sampler2D flKind; uniform float axTime; flat out vec4 fHow; flat out vec3 fX, fY, fTone; flat out vec4 fOver; varying vec2 fUv; varying vec3 fAt;
${FRAME}
${SINCE}
void flStone(out vec3 P, out vec3 W) {
  vec4 M = modelMatrix[0]; int row = int(M.y + .5); vec3 up, X, Y, Z; flFrame(up, X, Y, Z); vec3 q = position * here.w, o = X * q.x + Y * q.y + Z * q.z, W0 = here.xyz; P = here.xyz + o; W = P; if (axK > 0.) { W0 = axWarp(here.xyz); W = W0 + axTurn(o, here.xyz); X = axTurn(X, here.xyz); Y = axTurn(Y, here.xyz); } fX = X; fY = Y; fAt = q;
  fHow = vec4(flSince(since), more.z, how.w); fUv = uv; fTone = texelFetch(flKind, ivec2(2, row), 0).rgb * (.86 + .28 * how.w); fOver = texelFetch(flKind, ivec2(3, row), 0); fTone = mix(fTone, vec3(.43, .19, .09), more.w * .8); if (fOver.r < 0.) { if (more.w > .4) fOver = vec4(.52, .31, .16, fOver.w * .8); else fOver.w *= 1. - more.w * 1.5; } if (fHow.x <= 0. || fHow.y <= 0.) W = W0;
}`, PLACE = `vec3 axP, axW; flStone(axP, axW); vec4 mvPosition = vec4(mat3(viewMatrix) * (axK > 0. ? axW - axEye() : axW - cameraPosition), 1.); gl_Position = projectionMatrix * mvPosition;`;
export function rock(q) {
  const rich = q.maps.length > 1, m = new (rich ? T.MeshStandardMaterial : T.MeshLambertMaterial)(rich ? { roughness: 1, metalness: 0 } : {}); m.defines = { ...m.defines, AX_OWN_NORMAL: 1 };
  return hook(m, s => {
    Object.assign(s.uniforms, FU, RU); s.uniforms.rkL = { value: 0 };
    s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\nflat out float fLay;' + STAND, '#include <defaultnormal_vertex>', 'vec3 transformedNormal = vec3(0., 0., 1.); fLay = modelMatrix[1].x;', '#include <project_vertex>', PLACE);
    s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\nflat in float fLay; flat in vec4 fHow, fOver; flat in vec3 fX, fY, fTone; varying vec2 fUv; varying vec3 fAt; uniform highp sampler2DArray rkC, rkN, flC, flN; vec3 rkNor; float rkRough = .85;\n${DITHER}`, '#include <map_fragment>', `
{ float di = flDither(); if (di >= fHow.y || di < 1. - fHow.x) discard; vec4 c = texture(rkC, vec3(fUv, fLay)); vec3 n = normalize(texture(rkN, vec3(fUv, fLay)).xyz * 2. - 1.), Z = cross(fX, fY), N = fX * n.x + fY * n.y + Z * n.z, up = normalize(vAxW + axC / max(axK, 1e-6)); float top = dot(N, up);
vec3 col = c.rgb * fTone * 4.2; vec2 u = fAt.xz * .72; float grain = dot(c.rgb, vec3(1.4));
if (fOver.w > 0.) { float k; if (fOver.r < 0.) { vec4 g = texture(flC, vec3(u, 2.)); k = smoothstep(.3, .72, top * fOver.w + (g.a - .5) * .5 + (.5 - grain) * .3); col = mix(col, g.rgb, k); } else { k = smoothstep(.45, .8, top * fOver.w + (.5 - grain) * .5); col = mix(col, fOver.rgb * (.85 + .3 * grain), k); } rkRough = mix(.85, .96, k); }
if (fHow.z > .01) { float k = smoothstep(.2, .62, top * .8 + fHow.z * .8 - .55 + (grain - .35) * .4); col = mix(col, vec3(.86, .9, .96), k); rkRough = mix(rkRough, .7, k); }
rkNor = normalize(mat3(viewMatrix) * N); diffuseColor.rgb = col; axOcc = c.a * mix(.35, 1., smoothstep(-.1, .5, fAt.y)); axLit = mix(.6, 1., c.a); }`, '#include <normal_fragment_begin>', 'vec3 normal = rkNor, nonPerturbedNormal = vec3(0., 0., 1.); float faceDirection = 1.;', '#include <normal_fragment_maps>', '', ...(rich ? ['#include <roughnessmap_fragment>', 'float roughnessFactor = rkRough;'] : []));
  }, `rock ${rich}`);
}
export function rockDark() { const m = new T.MeshDepthMaterial({ side: T.DoubleSide }); return hook(m, s => { Object.assign(s.uniforms, FU); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + STAND, '#include <project_vertex>', PLACE); }, 'rock dark'); }
/* The scans: { head: { key: { s, lod: [parts, ...] } } } in the shape the packs of plants have. */
export async function scans(assets, px) {
  const [glb, c, n] = await Promise.all([assets.model('rock/rocks.glb'), assets.picture(`tex/rock-c-${px}.ktx2`), assets.picture(`tex/rock-n-${px}.ktx2`)]); c.colorSpace = T.SRGBColorSpace; n.colorSpace = T.NoColorSpace; for (const t of [c, n]) t.anisotropy = 4; RU.rkC.value = c; RU.rkN.value = n; const out = {};
  for (const r of ROCKS) out[r.key] = { ...r, lod: [0, 1, 2].map(i => { const o = glb.scene.getObjectByName(`${r.key}-${i}`); let g = null; o?.traverse(m => { if (m.isMesh) g ||= m.geometry; }); return g && { parts: { position: g.attributes.position, normal: g.attributes.normal, uv: g.attributes.uv }, index: g.index, tris: g.index.count / 3 }; }).filter(Boolean) }; return out;
}
