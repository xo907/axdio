/* Axdio — The planet: signs the story sets into the world: a soft column of light where to go, rings of light to ride or fly
   through, golden notes. All light, no lamps: drawn over what's there, beating with the music. */
import * as T from '/web/app/planet/lib/three.js';
import { place, V3 } from '/web/app/planet/core/math.js';
import { U } from '/web/app/planet/core/share.js';
const _m = new T.Matrix4(), T0 = { value: 0 }, BEAT = { value: 0 };
const light = (frag, more = {}) => new T.ShaderMaterial({ uniforms: Object.assign({ tint: { value: new T.Color(more.colour || '#ffd98a') }, on: { value: 1 }, st: T0, sb: BEAT }, U), transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, vertexShader: `#include <common>
varying vec2 q; varying vec3 vP; varying float vFar; void main() { q = uv; vP = position; vec3 transformed = position;
#include <project_vertex>
vFar = length(mvPosition.xyz); }`, fragmentShader: `#include <common>
uniform vec3 tint; uniform float on, st, sb, axGlow; varying vec2 q; varying vec3 vP; varying float vFar; void main() { float a = 0.; ${frag} gl_FragColor = vec4(tint * a * on * axGlow * exp(-vFar * .0012), 1.); }` });
const at = (o, s, up = 0) => { place(_m, s.d, s.f || new V3(0, 0, 1), s.h + up); _m.decompose(o.position, o.quaternion, o.scale); return o; };
export function tick(time, kick) { T0.value = time; BEAT.value = kick; }
// Here: a column of light that thins upwards, and a ring on the ground.
export function beacon(colour) {
  const g = new T.Group(), tube = new T.CylinderGeometry(.9, .75, 26, 40, 1, true).translate(0, 13, 0), a = new T.Mesh(tube, light('float h = q.y, w = sin(q.x * 25.1 + st * .7) * .5 + .5; a = pow(1. - h, 2.6) * (.16 + .12 * w + .12 * sb) * smoothstep(0., .02, h) * smoothstep(3., 9., vFar);', { colour })), b = new T.Mesh(new T.PlaneGeometry(5, 5).rotateX(-Math.PI / 2).translate(0, .07, 0), light('float r = length(q - .5) * 5., k = .95 + .25 * sb; a = exp(-pow((r - k) * 7., 2.)) * .8 + exp(-r * r * 1.6) * .12 + exp(-pow((r - fract(st * .35) * 2.3) * 5., 2.)) * (1. - fract(st * .35)) * .3;', { colour }));
  g.add(a, b); for (const m of [a, b]) { m.frustumCulled = false; m.renderOrder = 55; m.layers.set(3); } g.name = 'beacon'; g.at = s => at(g, s); g.tone = c => { for (const m of [a, b]) m.material.uniforms.tint.value.set(c); }; return g;
}
// A ring to go through, r metres wide; .hit() lets it burst.
export function gate(colour, r = 1.7) {
  const m = new T.Mesh(new T.PlaneGeometry(r * 2.6, r * 2.6), light(`float d = length(q - .5) * ${(r * 2.6).toFixed(2)}, k = d / ${r.toFixed(2)}, w = atan(q.y - .5, q.x - .5); a = exp(-pow((k - 1.) * 16., 2.)) * (1.1 + .9 * sb) + exp(-pow((k - 1.) * 5., 2.)) * .28 + step(k, 1.) * (.035 + .05 * pow(max(0., sin(k * 22. - st * 3.)), 6.) * k) + exp(-pow((k - 1.09) * 40., 2.)) * step(.55, sin(w * 12. + st)) * .7;`, { colour })); m.renderOrder = 56; m.layers.set(3); m.frustumCulled = false; m.at = (s, up = r * .72) => at(m, s, up); m.name = 'gate'; return m;
}
/* Eight lights in a ring on the ground, and one that runs round over them, once in four beats. set({ asked, lit: bits, hand: 0-8, rounds: 0-1, on }):
   the asked ones glow, brighter as the runner comes, and shine once they're struck. wide: metres across. */
export function dial(colour, wide = 2.3) {
  const m = new T.Mesh(new T.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2), light(`vec2 c = (q - .5) * 2.; float r = length(c), n = mod(atan(-c.x, -c.y) / 6.28318531 * 8. + 8., 8.), i = mod(floor(n + .5), 8.), away = abs(n - floor(n + .5)), h = abs(n - hand); h = min(h, 8. - h); float is = mod(floor(asked / exp2(i) + .01), 2.), hit = mod(floor(lit / exp2(i) + .01), 2.), edge = fwidth(r) * 1.5, pad = smoothstep(.37 + edge, .37 - edge, away) * smoothstep(edge, -edge, abs(r - .73) - .1), behind = mod(hand - n + 8., 8.);
a = pad * (is * (.24 + .9 * exp(-h * h * 2.2) + 1.25 * hit) + .05) + exp(-pow((r - .73) * 9., 2.)) * exp(-behind * 1.3) * (.3 + .25 * sb) + exp(-pow((r - .9) * 60., 2.)) * step(n, rounds * 8.) * 1.1 + exp(-r * r * 7.) * (.1 + .2 * sb) * rounds;`, { colour }));
  Object.assign(m.material.uniforms, { asked: { value: 0 }, lit: { value: 0 }, hand: { value: 0 }, rounds: { value: 0 } }); m.material.fragmentShader = m.material.fragmentShader.replace('uniform vec3 tint;', 'uniform vec3 tint; uniform float asked, lit, hand, rounds;'); m.renderOrder = 54; m.layers.set(3); m.frustumCulled = false; m.name = 'dial'; m.set = o => { for (const k in o) m.material.uniforms[k].value = o[k]; }; return m;
}
/* A wave of light that rolls over the sea, wide metres across, its crest along x and its foot towards z. .set(on, tip): how bright, and how near it is to breaking (0-1). */
export function swell(wide = 22) {
  const geo = new T.PlaneGeometry(wide, 7, 44, 18).rotateX(-Math.PI / 2), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / wide * 2, z = p.getZ(i); p.setY(i, 1.25 * Math.exp(-((z + .3) ** 2) * .55) * (1 - x * x) ** .7 || 0); p.setZ(i, z - x * x * 3.2); }
  const m = new T.Mesh(geo, light(`float x = abs(q.x - .5) * 2., z = (q.y - .5) * 7., crest = exp(-pow(z * 1.5 - .1, 2.)), ends = 1. - smoothstep(.55, 1., x), l = sin(q.x * 46. + sin(st * 1.7 + q.x * 9.) * 2.) * .5 + .5, foam = pow(max(0., sin(q.x * 130. + st * 5.) * sin(q.y * 44. - st * 7.)), 3.); a = ends * (crest * (.62 + .3 * l + .35 * sb) + exp(-pow(z * 1.5 - .1, 2.) * 14.) * 1.1 + exp(-abs(z) * .7) * .14 + foam * (.25 + tip) * exp(-abs(z) * .9));`, {}));
  m.material.uniforms.tip = { value: 0 }; m.material.fragmentShader = m.material.fragmentShader.replace('uniform vec3 tint;', 'uniform vec3 tint; uniform float tip;'); m.renderOrder = 54; m.layers.set(3); m.frustumCulled = false; m.name = 'swell'; m.at = s => at(m, s); m.tone = c => m.material.uniforms.tint.value.set(c); m.set = (on, tip = 0) => { m.material.uniforms.on.value = on; m.material.uniforms.tip.value = tip; }; return m;
}
/* A golden note, turning; the shape is solid, its light comes from fx. */
export function away(o) { o?.removeFromParent(); o?.traverse?.(m => { m.geometry?.dispose(); m.material?.dispose?.(); }); }
