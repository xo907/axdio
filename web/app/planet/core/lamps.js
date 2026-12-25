/* Axdio — The planet: lamps. Hundreds may be lit; the ones that matter most from where the camera is light everything round
   them (the shared shaders ask U.axLampP and U.axLampC), and all of them have a soft glow one sees from afar. */
import * as T from '/web/app/planet/lib/three.js';
import { R, step3, clamp } from '/web/app/planet/core/math.js';
import { U, LAMPS, hook, into } from '/web/app/planet/core/share.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
const MAX = 512, _v = new T.Vector3(), _c = new T.Color();
export class Lamps {
  constructor(level) {
    this.n = LAMPS[level]; this.all = new Set(); this.best = []; this.night = 0; const g = this.geo = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.at = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.col = new T.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); g.setAttribute('at', this.at); g.setAttribute('col', this.col); g.instanceCount = 0;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexShader: '#include <common>\nattribute vec4 at; attribute vec3 col; varying vec2 q; varying vec3 tint; void main() { vec3 w = axWarp(at.xyz); vec4 p = vec4(mat3(viewMatrix) * (w - axEye()), 1.); float far = length(p.xyz); q = position.xy; tint = col * exp(-far * .0016); p.xy += position.xy * at.w * (1. + far * .012); p.z += .25; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec2 q; varying vec3 tint; void main() { float r = length(q); if (r > 1.) discard; float k = 1. - r; gl_FragColor = vec4(tint * (k * k * k * .3 + pow(k, 12.)), 1.); }' })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 60; this.mesh.name = 'glow'; this.mesh.layers.set(3); this.changed = true;
  }
  /* A lamp: { p (its real place, metres from the planet's middle), colour, power, reach, when: 'night' | 'always', flicker, glow: size of its halo (m) or 0 }. Change on (0-1) or power as you like; hand it to remove() when it's gone. */
  add(l) { l.c ||= new T.Color(l.colour || '#ffd9a0'); l.on ??= 1; l.seed = Math.random() * 99; this.all.add(l); this.changed = true; return l; }
  remove(l) { this.all.delete(l); this.changed = true; }
  frame(dt, e) {
    const time = U.axTime.value, dark = this.night = U.axNight.value = step3(4, -5, e.sky.deg + (e.weather.cover > .8 ? -3 : 0)), eye = e.camera.position, list = this.best; let n = 0, m = 0; list.length = 0; const g = U.axGlow.value;
    for (const l of this.all) { const k = l.on * (l.when === 'always' ? 1 : dark); if (k < .01) continue; toDrawn(l.p, _v); const far = _v.distanceTo(eye); if (far > 900) continue; const f = l.flicker ? 1 - l.flicker * (.5 + .5 * Math.sin(time * 11 + l.seed) * Math.sin(time * 7.3 + l.seed * 2)) : 1; l.now = k * f * l.power; if (l.glow !== 0 && m < MAX) { this.at.setXYZW(m, l.p.x, l.p.y, l.p.z, (l.glow || .22 + l.power * .1)); const b = l.now * g * (dark * .8 + .12); this.col.setXYZ(m, l.c.r * b, l.c.g * b, l.c.b * b); m++; } if (far < l.reach + 60) { l.rank = l.now * l.reach / (far + 3); l.q ||= new T.Vector3(); l.q.copy(_v); list.push(l); } }
    list.sort((a, b) => b.rank - a.rank); const N = Math.min(this.n, list.length), cut = list.length > this.n ? list[this.n].rank : 0, C = U.axC.value; for (; n < N; n++) { const l = list[n], k = l.now * g * 2.4 * clamp((l.rank - cut) / (l.rank * .3 + 1e-6)); U.axLampP.value[n].set(l.q.x - C.x * R, l.q.y - C.y * R, l.q.z - C.z * R, l.reach); U.axLampC.value[n].set(l.c.r * k, l.c.g * k, l.c.b * k, 0); } U.axLampN.value = n;       // the last ones fade in, so nothing jumps
    this.geo.instanceCount = m; for (const [a, s] of [[this.at, 4], [this.col, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, m * s); a.needsUpdate = true; } this.mesh.visible = m > 0;
  }
  dispose() { this.geo.dispose(); this.mesh.material.dispose(); U.axLampN.value = 0; }
}
