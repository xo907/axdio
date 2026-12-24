/* Axdio — The planet: from light to the screen. One curve for everything (Hajime Uchimura's, made for Gran Turismo): the
   middle stays true, darks get a soft toe, bright things roll off gently instead of clipping. Done per colour channel it turns
   very bright colours paler like film does; a part of the plain hue is kept, so a red coat in the sun stays red. */
import * as T from '/web/app/planet/lib/three.js';
export const TONE = /* glsl */`
vec3 axCurve(vec3 x) {
  const float P = 1., a = 1.04, m = .18, l = .36, c = 1.22; const float l0 = (P - m) * l / a, S0 = m + l0, S1 = m + a * l0, CP = -a / (P - S1);
  vec3 w0 = 1. - smoothstep(vec3(0.), vec3(m), x), w2 = step(vec3(S0), x), w1 = 1. - w0 - w2;
  return m * pow(max(x, 0.) / m, vec3(c)) * w0 + (m + a * (x - m)) * w1 + (P - (P - S1) * exp(CP * (x - S0))) * w2;
}
vec3 axTone(vec3 c) { float p = max(max(c.r, c.g), max(c.b, 1e-5)); vec3 film = axCurve(c), hue = c / p * axCurve(vec3(p)); return mix(film, hue, .35); }`;
let done = false;
// Lets materials that draw straight to the screen use it (renderer.toneMapping = CustomToneMapping); with post-processing it's done there.
export function installTone() { if (done) return; done = true; const C = T.ShaderChunk, was = 'vec3 CustomToneMapping( vec3 color ) { return color; }'; if (!C.tonemapping_pars_fragment.includes(was)) throw new Error('three.js changed its tone mapping'); C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(was, TONE + '\nvec3 CustomToneMapping( vec3 color ) { return axTone(color * toneMappingExposure); }'); }
