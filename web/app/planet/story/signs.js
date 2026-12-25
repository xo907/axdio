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
/* A golden note, turning; the shape is solid, its light comes from fx. */
export function away(o) { o?.removeFromParent(); o?.traverse?.(m => { m.geometry?.dispose(); m.material?.dispose?.(); }); }
