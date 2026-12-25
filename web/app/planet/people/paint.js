/* Axdio — The planet: what people are made of, on the graphics card. Every material here is one of three.js' own with a few
   lines changed, so the planet's light, shadows and air work on them like on everything else.
   All of them know the rest pose: vRest is where a point was before anyone moved, and patterns, eyes and stitches are drawn there. */
import * as T from '/web/app/planet/lib/three.js';
import { hook, into } from '/web/app/planet/core/share.js';
import { FACE, MOVE } from '/web/app/planet/people/face.js';
const val = value => ({ value }), V4 = (...a) => val(new T.Vector4(...a)), RGB = c => val(new T.Color(c));

/* ---- What they share ---- */
export const REST_V = /* glsl */`
varying vec3 vRest; varying vec3 vTurnX, vTurnY;
#ifdef USE_SKINNING
#define PE_TURN mat3(modelViewMatrix) * mat3(skinMatrix)
#else
#define PE_TURN mat3(modelViewMatrix)
#endif`;
export const REST_F = /* glsl */`
varying vec3 vRest; varying vec3 vTurnX, vTurnY;
mat3 peTurned() { vec3 x = normalize(vTurnX), y = normalize(vTurnY); return mat3(x, y, cross(x, y)); }          // from the rest pose to what the eye sees`;
export const TURNED = 'mat3 peTurnM = PE_TURN; vTurnX = peTurnM[0]; vTurnY = peTurnM[1];';
// Dark corners: light from all round, tinted by what it bounced off, and less mirror.
export const CORNERS = /* glsl */`
{ vec3 peAO = pow(vec3(max(peOpen, .02)), mix(vec3(1.), vec3(.62, .84, .92), peSoft)); reflectedLight.indirectDiffuse *= peAO; reflectedLight.indirectSpecular *= smoothstep(.0, .85, peOpen); reflectedLight.directDiffuse *= mix(1., smoothstep(0., .5, peOpen), .55); reflectedLight.directSpecular *= smoothstep(.1, .7, peOpen); }`;
// Shade on living things stays warm, however blue the sky is: k is how much of the sky's colour is left out.
export const WARMER = k => ` { vec3 a = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(.01)); reflectedLight.indirectDiffuse = diffuseColor.rgb * mix(a, vec3(dot(a, vec3(.34, .46, .2))) * vec3(1.05, .99, .93), ${k.toFixed(2)}); }`;

/* ---- Skin and faces ---- */
const SKIN_LIGHT = /* glsl */`
// Light goes a little way into skin and comes out warmer: it wraps round, red the furthest.
float peSoft = 0., peOpen = 1., peFuzz = 0.; vec3 peDeep = vec3(1., .35, .2);
void RE_Direct_Skin(const in IncidentLight L, const in vec3 gp, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial material, inout ReflectedLight R) {
  float nl = dot(n, L.direction); vec3 w = vec3(.34, .15, .09) * peSoft, s = max((nl + w) / (1. + w), 0.); s *= mix(vec3(1.), s / max(s + .06, .001), .35 * peSoft); float edge = smoothstep(-.12, .12, nl) * smoothstep(.62, .12, nl);
  vec3 lit = s * L.color; R.directDiffuse += lit * BRDF_Lambert(material.diffuseContribution) * (1. + edge * peSoft * peDeep * .55);
  R.directSpecular += saturate(nl) * L.color * BRDF_GGX(L.direction, v, n, material) * material.multiScatteringCompensation; R.directSpecular += peFuzz * material.diffuseContribution * L.color * saturate(nl * .6 + .4) * pow(1. - saturate(dot(n, v)), 3.) * .16;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`;
/* What skins are like besides soft: uHide.x: 1 fur (combed streaks; real hairs come over it, see furMaterial), 2 wet, 3 scales, 4 enamel (its last colour is metal),
   5 moon dust, 6 a ghost, 7 a mushroom, 8 a record. q: face space, r: the rest pose, metres from the middle of the head or the chest. */
const HIDE = /* glsl */`
uniform vec4 uHide, uFur; varying vec4 vComb; float peMetal = 0.;
float peH3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float peN3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(peH3(i), peH3(i + vec3(1., 0., 0.)), f.x), mix(peH3(i + vec3(0., 1., 0.)), peH3(i + vec3(1., 1., 0.)), f.x), f.y), mix(mix(peH3(i + vec3(0., 0., 1.)), peH3(i + vec3(1., 0., 1.)), f.x), mix(peH3(i + vec3(0., 1., 1.)), peH3(i + vec3(1.)), f.x), f.y), f.z); }
void peHide(vec3 q, vec3 r, float px, bool head, inout Face F) {
  int k = int(uHide.x + .5); if (k == 0) return; float pad = max(vTone.z, vTone.w);
  if (k == 1) { float l = vComb.w * (1. - pad), fine = smoothstep(.0026, .0007, px); vec3 g = normalize(vComb.xyz + vec3(0., -1e-4, 0.)), s = r - g * dot(r, g) * .93; float a = peN3(s * 700.) * .6 + peN3(s * 300. + 7.) * .4; F.c *= mix(1., .58, uFur.w * min(l * 1.4, 1.)) * (1. + (a - .5) * .75 * fine * (1. - uFur.w) * min(l * 2., 1.)); F.n = normalize(F.n + cross(g, F.n) * (a - .5) * .9 * fine * l); F.rough = mix(.96, .3, vTone.z); F.soft *= .55; if (head && q.z > 0.) F.c *= mix(.3, 1., smoothstep(1., 1.26, length(vec2((abs(q.x) - uEyeA.x) / cos(uEyeA.w), q.y - uEyeA.y) / uEyeB.xy))); }
  else if (k == 2) { float a = peN3(r * 46.), b = peN3(r * 170.); F.c *= .93 + .14 * a; F.rough = .27 + .16 * b; F.n = normalize(F.n + (vec3(peN3(r * 90. + 3.), b, peN3(r * 90. + 9.)) - .5) * .05); }
  else if (k == 3) { vec3 p = r * vec3(74., 66., 74.), i = floor(p), f = fract(p), away = vec3(0.); float a = 9., b = 9., id = 0.; for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) for (int z = -1; z < 2; z++) { vec3 o = vec3(x, y, z), c = i + o, h = vec3(peH3(c), peH3(c + 5.3), peH3(c + 9.1)), d = o + .5 + (h - .5) * .5 - f; float l = dot(d, d); if (l < a) { b = a; a = l; id = h.x; away = d; } else if (l < b) b = l; } float fine = smoothstep(.006, .0016, px) * (1. - pad), edge = smoothstep(.0, .34, sqrt(b) - sqrt(a)); F.c *= mix(1., (.7 + .36 * edge) * (.93 + .14 * id), fine); F.n = normalize(F.n - away * .5 * fine * (1.1 - edge)); F.rough = mix(.46, .34, id); F.soft *= .5; }
  else if (k == 4) { peMetal = vTone.w; float a = peN3(r * 21.), b = peN3(r * 210.); F.c *= mix(.97 + .06 * a, .82 + .3 * a, peMetal); F.rough = mix(.15 + .05 * a, .24 + .16 * b, peMetal); F.soft = 0.; F.n = normalize(F.n + (vec3(a, peN3(r * 21. + 4.), peN3(r * 21. + 8.)) - .5) * .02); }
  else if (k == 5) { float a = peN3(q * 11.) * .55 + peN3(q * 27.) * .3 + peN3(q * 80.) * .15; F.c *= .86 + .26 * a; F.rough = .9; F.soft = .35; F.n = normalize(F.n + (vec3(peN3(q * 60.), peN3(q * 60. + 5.), peN3(q * 60. + 9.)) - .5) * .16); }
  else if (k == 6) { F.rough = .5; F.soft = .8; F.c *= .94 + .1 * peN3(r * 13.); }
  else if (k == 7) { float a = peN3(r * 24.) * .6 + peN3(r * 71.) * .4; F.c *= .9 + .18 * a; F.rough = mix(.72, .42, vTone.y); F.n = normalize(F.n + (vec3(peN3(r * 50.), peN3(r * 50. + 5.), peN3(r * 50. + 9.)) - .5) * .07); }
  else { F.soft *= .15; F.rough = .3; if (head) { vec2 c = q.xy - vec2(0., .275); float l = length(c); if (l > .162 && l < .262 && abs(F.n.z) > .7) { float fine = smoothstep(.0022, .0007, px), w = l * 1450., band = sin(l * 210.) * sin(l * 87. + 1.); vec2 o = c / l; F.n = normalize(F.n + vec3(o * cos(w) * .3 * fine, 0.)); F.rough = .24 + .06 * band; float a = atan(c.y, c.x); F.c = F.c * (.82 + .1 * band) + (F.c * .6 + .05) * (pow(abs(cos(a - .9)), 26.) + pow(abs(cos(a + .5)), 40.) * .6) * .5; } } }
}
`;
export function skinUniforms() {
  return { uHead: V4(0, .9, 0, 1), uSkin: val(Array.from({ length: 5 }, () => new T.Color('#e8b090'))), uFaceOn: val(1), uGlow: V4(0, 0, 0, 0), uHide: V4(0, 0, 0, 0), uFur: V4(.03, 18, 11, 0), uStrands: STRANDS,
    uEyeA: V4(.097, .2, .162, .26), uEyeB: V4(.056, .064, .056, .97), uEyeC: V4(.86, .9, 2.25, .05), uEyeD: V4(.13, 0, .55, 0), uIris: V4(.66, .46, 0, 0), uIrisC: val(['#7ab8c9', '#1f4f63', '#7ab8c9', '#1f4f63'].map(c => new T.Color(c))), uWhite: RGB('#f6f1ec'), uLashC: RGB('#2a1a1a'), uShade: RGB('#c98f86'),
    uLook: V4(0, 0, 0, 0), uLids: V4(0, 0, -.42, 0), uBrowA: V4(.1, .304, .05, .0095), uBrowB: V4(.016, -.004, .42, 1), uBrowC: V4(0, 0, 0, 0), uBrowK: RGB('#5b3a28'),
    uMouthA: V4(0, .07, .2, .17), uMouthB: V4(.042, .0032, 0, .12), uMouthC: V4(.55, 0, 0, .03), uMouthD: V4(1, 1, 0, 0), uLipK: RGB('#c8746a'), uCheekA: V4(.152, .118, .05, .32), uCheekB: V4(0, 0, 0, 0), uCheekK: RGB('#e8705f'), uMarks: V4(0, 0, 0, 0), uPaintK: RGB('#ffffff'), uNoseA: V4(0, .141, .229, .02) };
}
export const STRANDS = val(new T.DataTexture(new Uint8Array([140, 128, 128, 128]), 1, 1)); STRANDS.value.needsUpdate = true;          // how hairs stand, seen from above (tiles.js): height, which one, where its tuft leans
export function strandTexture({ data, px }) { const t = new T.DataTexture(data, px, px, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; }
const TONES = 'float a = vTone.x, b = vTone.y, p = vTone.z, h = vTone.w; vec3 c = uSkin[0]; c = mix(c, uSkin[1], a); c = mix(c, uSkin[2], b); c = mix(c, uSkin[3], p); c = mix(c, uSkin[4], h);';
export function skinMaterial(u = skinUniforms()) {
  const m = new T.MeshStandardMaterial({ roughness: .52, metalness: 0 }); m.userData.u = u;
  return hook(m, s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = into(s.vertexShader, '#include <skinning_pars_vertex>', '$&' + REST_V + '\nattribute vec4 tone, more, comb; varying vec4 vTone, vMore, vComb; uniform vec4 uHead;\n' + MOVE,
      '#include <begin_vertex>', '$&\nvRest = position; vTone = tone; vMore = more; vComb = comb; { vec3 q = (position - uHead.xyz) / uHead.w; if (more.w > .5 && q.z > -.05) transformed += fMove(q, normal) * uHead.w; }', '#include <project_vertex>', '$&\n' + TURNED);
    s.fragmentShader = into(s.fragmentShader, '#include <common>', '$&\nuniform vec3 uSkin[5]; uniform vec4 uHead, uGlow; uniform float uFaceOn; varying vec4 vTone, vMore;' + REST_F, '#include <lights_physical_pars_fragment>', '$&\n' + SKIN_LIGHT + FACE + HIDE,
      '#include <clearcoat_normal_fragment_maps>', /* glsl */`$&
      mat3 peM = peTurned(); Face F; { ${TONES}
        float n = sin(vRest.x * 31. + sin(vRest.y * 23.) * 1.7) * sin(vRest.y * 37. + sin(vRest.z * 29.) * 1.3) * sin(vRest.z * 33. + 1.); c *= 1. + n * .035; c = mix(c, c * vec3(1.06, .8, .76), vMore.y * step(uHide.x, .5));
        F.c = c; F.rough = mix(mix(roughnessFactor, .42, p), .36, h); F.soft = 1. - h * .8; F.glint = 0.; F.glow = vec3(0.); F.n = vec3(0.); }
      vec3 peQ = (vRest - uHead.xyz) / uHead.w, peN0 = normalize(normal * peM); F.n = peN0; float peP = length(fwidth(vRest)) * .6; peHide(peQ, vRest - vec3(0., vMore.w > .5 ? uHead.y : uHead.y * .72, 0.), peP, vMore.w > .5, F); if (uFaceOn > .5 && vMore.w > .5) { vec3 peV = normalize(-vViewPosition * peM); float px = peP / uHead.w; fAll(peQ, peV, px, peM, F); }
      diffuseColor.rgb = F.c; roughnessFactor = F.rough; metalnessFactor = peMetal; normal = normalize(normal + peM * (normalize(F.n) - peN0)); if (dot(normal, normalize(vViewPosition)) < .02) normal = normalize(normal + normalize(vViewPosition) * .05); peSoft = F.soft; peOpen = vMore.x; peFuzz = F.soft; peDeep = mix(vec3(1., .35, .2), F.c * 1.4, .35);`,
      '#include <aomap_fragment>', '$&\n' + CORNERS + WARMER(.6) + /* glsl */`
      { vec3 all = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(.02)); totalEmissiveRadiance += F.glint * (vec3(dot(all, vec3(.33))) * 2.2 + .012) + F.glow; }
      #if NUM_DIR_LIGHTS > 0
      if (vMore.z > 0.) { vec3 L = directionalLights[0].direction, V = normalize(vViewPosition); float through = pow(saturate(dot(-V, normalize(L + normal * .25))), 3.) + .25 * saturate(-dot(normal, L)); totalEmissiveRadiance += vMore.z * through * directionalLights[0].color * F.c * vec3(1., .3, .18) * .22; }
      #endif
      if (uGlow.w > 0.) totalEmissiveRadiance += uGlow.rgb * uGlow.w * (.35 + .65 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 1.5)) * F.c;`);
  }, 'people-skin');
}
/* ---- Fur: the skin again and again (18 times or so, all in one go), each a little further out, and only where a hair is that long ---- */
export function furMaterial(u) {
  const m = new T.MeshStandardMaterial({ roughness: .9, metalness: 0 }); m.userData.u = u;
  return hook(m, s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = into(s.vertexShader, '#include <skinning_pars_vertex>', '$&' + REST_V + '\nattribute vec4 tone, more, comb; varying vec4 vTone, vMore, vComb; varying vec3 vOut, vLie; varying float vShell; uniform vec4 uHead, uFur;\n' + MOVE,
      '#include <begin_vertex>', /* glsl */`$&
      vRest = position; vTone = tone; vMore = more; vComb = comb; vOut = normal; vShell = (float(gl_InstanceID) + 1.) / uFur.y; { vec3 q = (position - uHead.xyz) / uHead.w; if (more.w > .5 && q.z > -.05) transformed += fMove(q, normal) * uHead.w;
      float l = comb.w * uFur.x * uHead.w; vec3 way = normal * (1. - .3 * vShell) + comb.xyz * vShell * .85; vLie = normalize(normal * .7 + comb.xyz * (.4 + .9 * vShell)); transformed += way * (l * vShell); }`, '#include <project_vertex>', '$&\n' + TURNED);
    s.fragmentShader = into(s.fragmentShader, '#include <common>', '$&\nuniform vec3 uSkin[5]; uniform vec4 uHead, uFur; uniform sampler2D uStrands; varying vec4 vTone, vMore, vComb; varying vec3 vOut, vLie; varying float vShell;' + REST_F, '#include <lights_physical_pars_fragment>', /* glsl */`$&
      float peSoft = 0., peOpen = 1., peTip = 1.; vec3 peTone = vec3(0.), peHair = vec3(0., 1., 0.);
      void RE_Direct_Fur(const in IncidentLight L, const in vec3 gp, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial material, inout ReflectedLight R) {
        float nl = dot(n, L.direction), s = saturate((nl + .3) / 1.3), th = dot(peHair, normalize(L.direction + v)), rim = pow(1. - saturate(dot(n, v)), 2.5); R.directDiffuse += s * L.color * BRDF_Lambert(material.diffuseContribution) * mix(.6, 1.12, peTip);
        R.directSpecular += L.color * ((peTone * .7 + .05) * pow(max(1. - th * th, 0.), 22.) * .22 * smoothstep(-.1, .4, nl) + peTone * rim * (.12 + .5 * saturate(dot(-v, L.direction))) * smoothstep(-.7, .3, nl) * .6) * peTip;
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Fur
      ` + FACE, '#include <clearcoat_normal_fragment_maps>', /* glsl */`$&
      float peT; { vec3 q = (vRest - uHead.xyz) / uHead.w, P = vRest * uFur.z, X = dFdx(P), Y = dFdy(P), m = abs(vOut); vec2 w, gx, gy; if (m.x > m.y && m.x > m.z) { w = P.zy; gx = X.zy; gy = Y.zy; } else if (m.y > m.z) { w = P.xz; gx = X.xz; gy = Y.xz; } else { w = P.xy; gx = X.xy; gy = Y.xy; }
        float room = 1. - vTone.z * 2.; if (vMore.w > .5 && q.z > .02) { vec2 e = vec2((abs(q.x) - uEyeA.x) / cos(uEyeA.w), q.y - uEyeA.y) / uEyeB.xy; room = min(room, smoothstep(.93, 1.16, length(e))); }
        vec4 t = textureGrad(uStrands, w, gx, gy); w += (t.zw - .5) * vShell * vShell * .11; t = textureGrad(uStrands, w, gx, gy); peT = t.r * room; if (vComb.w < .015 || peT < vShell) discard;
        ${TONES} mat3 M = peTurned(); Face F; F.c = c; F.rough = .9; F.n = vOut; F.soft = 0.; F.glint = 0.; F.glow = vec3(0.); if (vMore.w > .5 && q.z > 0.) { float px = length(fwidth(q)) * .6; fSkin(q, px, F); F.soft = 1.; if (uMouthB.x > 0.) { fMouth(q, normalize(-vViewPosition * M), px, F); if (F.soft < .6) discard; } else fBeak(q, F); fBrow(q, px, F); }
        c = F.c * (.86 + .28 * t.g) * mix(.62, 1.1, smoothstep(0., .9, vShell)); diffuseColor.rgb = c; peTone = c; peTip = smoothstep(-.1, .85, vShell); peOpen = vMore.x * mix(.55, 1., vShell); peSoft = .5; peHair = normalize(M * vLie); roughnessFactor = .92; normal = normalize(normal + M * vComb.xyz * vShell * .35); { vec3 v = normalize(vViewPosition); float d = dot(normal, v); if (d < .02) normal = normalize(normal + v * (.05 - d)); } }`,
      '#include <aomap_fragment>', '$&\n' + CORNERS + WARMER(.45) + '{ vec3 all = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(.02)); reflectedLight.indirectSpecular *= .3; reflectedLight.indirectDiffuse += all * peTone * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.) * .5; }');
  }, 'people-fur');
}
export { val, V4, RGB };
