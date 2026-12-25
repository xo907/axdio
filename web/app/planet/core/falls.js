/* Axdio — The planet: waterfalls. Where a river drops steeply the water leaves the rock and falls the way a drop would, slides
   where it hits stone again, breaks up into strands and ends in spray. All falls together are one mesh and one draw call; the
   pattern on them runs by the time a drop has been falling, so it gets faster and longer by itself. */
import * as T from '/web/app/planet/lib/three.js';
import { R } from '/web/app/planet/core/math.js';
import { hook, into } from '/web/app/planet/core/share.js';
const G = 9.8, STEEP = .58, { max, min, hypot } = Math, _b = new T.Vector3(), _p = new T.Vector3(), _q = new T.Vector3(), _n = new T.Vector3();
const gap = (P, i) => max(.05, P[i].distanceTo(P[i + 1]) * R);
// The steep runs of a river: [first point, last point], where it drops by more than a metre or so. P: directions, lv: the water's height there.
export function steeps(P, lv) { const out = []; let a = -1; for (let i = 0; i < P.length; i++) { const on = i < P.length - 1 && (lv[i] - lv[i + 1]) / gap(P, i) > STEEP; if (on && a < 0) a = i; else if (!on && a >= 0) { if (lv[a] - lv[i] > 1.3) out.push([a, i]); a = -1; } } return out; }
// The way a drop takes from point a to point b: [{ x: along (m), y, t: seconds since the lip, free: 1 in the air }].
export function way(P, lv, a, b) {
  const X = [0]; for (let i = a; i < min(P.length - 1, b + 4); i++) X.push(X.at(-1) + gap(P, i)); const rock = x => { let i = 0; while (i < X.length - 2 && X[i + 1] < x) i++; const k = min(1, max(0, (x - X[i]) / (X[i + 1] - X[i]))); return lv[a + i] + (lv[min(lv.length - 1, a + i + 1)] - lv[a + i]) * k; }, foot = lv[b], out = [], dt = .045; let x = -.35, y = lv[a] + .03, vx = 1.7, vy = 0, t = 0, free = 0;
  while (out.length < 110) {
    out.push({ x, y, t, free }); if (y <= foot + .03 && t > .15) break; vy -= G * dt; const nx = x + vx * dt; let ny = y + vy * dt; const g = rock(nx) + .1;
    if (ny < g) { const s = max(0, (rock(nx) - rock(nx + .5)) / .5), l = hypot(1, s), u = min(7, max(1.7, hypot(vx, vy) * .97 + G * s / l * dt * .3)); vx = max(1.5, u / l); vy = -u * s / l; ny = max(foot, min(y, g)); free = max(0, free - .25); } else free = min(1, free + .2);
    x = nx; y = ny; t += dt;
  } return { path: out, X };
}
export class Falls {
  /* rivers: [{ P, lv, w, runs }], share: the water's uniforms (the picture so far, its depth). */
  constructor(q, rivers, share) {
    const pos = [], nor = [], fall = [], kind = [], ix = [], K = q.water > 1 ? 8 : 5, layers = q.water > 1 ? 2 : 1; this.list = []; let seed = 0;
    const put = (p, n, a, b) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); fall.push(...a); kind.push(...b); return pos.length / 3 - 1; };
    for (const { P, lv, w, runs } of rivers) for (const [a, b] of runs) {
      const { path, X } = way(P, lv, a, b), high = lv[a] - path.at(-1).y, last = path.length - 1, wide = w * .62, go = new T.Vector3(); seed += .37;
      const at = x => { let i = 0; while (i < X.length - 2 && X[i + 1] < x) i++; const k = (x - X[i]) / (X[i + 1] - X[i]); return _p.copy(P[a + i]).lerp(P[min(P.length - 1, a + i + 1)], k).normalize(); };
      const dir = (i, out) => { const x0 = path[max(0, i - 3)].x, x1 = path[min(last, i + 3)].x; out.copy(at(x0 - .4)); return out.subVectors(at(x1 + .4), out).addScaledVector(_p, -_p.dot(out)).normalize(); };
      for (let l = 0; l < layers; l++) { let was = -1; for (let i = 0; i <= last; i++) {
        const p = path[i], e = path[min(last, i + 1)], f = path[max(0, i - 1)]; dir(i, go); const d = _q.copy(at(p.x)); _b.crossVectors(d, go).normalize(); const dx = e.x - f.x, dy = e.y - f.y, L = hypot(dx, dy) || 1; _n.copy(d).multiplyScalar(dx / L).addScaledVector(go, -dy / L);       // the sheet looks up and away from the rock
        const spread = wide * (1 - .16 * min(1, p.t * 1.6) + .3 * (1 - min(1, (p.y - path[last].y) / max(1, high * .4))) ** 2), row = pos.length / 3; for (let k = 0; k <= K; k++) { const u = k / K * 2 - 1, out = l * (.1 + .13 * p.t) - u * u * .16 * p.free, v = d.clone().multiplyScalar(R + p.y).addScaledVector(_b, u * spread).addScaledVector(_n, out); put(v, _n.clone().addScaledVector(_b, u * .45).normalize(), [u * spread, p.t, high - (p.y - path[last].y), p.y - path[last].y], [l, seed + l * .43, u, p.free]); }
        if (was >= 0) for (let k = 0; k < K; k++) { const o = was + k, r = row + k; ix.push(o, o + 1, r, o + 1, r + 1, r); } was = row; } }
      const up = at(path[last].x).clone(), foot = up.clone().multiplyScalar(R + path[last].y); dir(last, go); _b.crossVectors(up, go).normalize(); const many = q.water > 1 ? 4 + min(9, high * .8) | 0 : 3, big = .9 + min(3.4, high * .2);
      for (let i = 0; i < many; i++) { const u = (i + .5) / many * 2 - 1, c = foot.clone().addScaledVector(_b, u * wide * 1.05).addScaledVector(go, (i % 3 - .6) * .7).addScaledVector(up, big * (.12 + .22 * (i % 2))), o = pos.length / 3, s = big * (.8 + .5 * ((i * .618) % 1)); for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put(c, up, [s, i * .77 + seed, min(1, high / 6), 0], [9, seed + i * .31, x, y]); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
      this.list.push({ d: up, h: path[last].y, high, w });
    }
    if (!ix.length) return; const g = this.g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('aFall', new T.BufferAttribute(new Float32Array(fall), 4)); g.setAttribute('aKind', new T.BufferAttribute(new Float32Array(kind), 4)); g.setIndex(pos.length / 3 > 65535 ? new T.BufferAttribute(new Uint32Array(ix), 1) : ix);
    const m = new T.MeshStandardMaterial({ roughness: .8, metalness: 0, transparent: true, depthWrite: false, side: T.DoubleSide }); hook(m, s => {
      Object.assign(s.uniforms, share);
      s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aFall, aKind; varying vec4 vFall, vKind; uniform float axTime;', '#include <project_vertex>', `vFall = aFall; vKind = aKind;
#include <project_vertex>
if (aKind.x > 5.) { float a = fract(axTime * .11 + aKind.y); mvPosition.xyz += vec3(aKind.zw * aFall.x * (.7 + .6 * a), aFall.x * .3); mvPosition.xyz += mat3(viewMatrix) * axC * a * aFall.x * .55; vFall.w = sin(a * 3.14159265); gl_Position = projectionMatrix * mvPosition; }`);
      s.fragmentShader = into(s.fragmentShader, '#include <common>', `#include <common>
varying vec4 vFall, vKind; ${q.water > 1 ? 'uniform highp sampler2D wDepth; uniform vec4 wLens;' : ''}
#define AX_THROUGH reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * (.1 + pow(clamp(dot(geometryViewDir, -directLight.direction), 0., 1.), 5.) * .7);`, '#include <map_fragment>', `
{ ${q.water > 1 ? 'float z = texelFetch(wDepth, ivec2(gl_FragCoord.xy), 0).r * 2. - 1., zb = 2. * wLens.x * wLens.y / (wLens.y + wLens.x - z * (wLens.y - wLens.x)) - vViewPosition.z' : 'float zb = 9.'}, a, white; float far = length(vViewPosition);
  if (vKind.x > 5.) {                                      // spray: soft clouds that rise and go
    float r = length(vKind.zw), n = texture(axNoise, vec3(vKind.zw * .17 * (1. + vFall.x * .2), axTime * .05 + vKind.y)).r * .6 + texture(axNoise, vec3(vKind.zw * .5, vKind.y - axTime * .09)).b * .5; a = pow(max(0., 1. - r * r), 1.6) * smoothstep(.2, .9, n) * .42 * vFall.z * vFall.w * clamp(zb / (vFall.x * .8), 0., 1.) * smoothstep(.6, 3., far); white = 1.;
  } else {
    float s = vFall.y - axTime, e = abs(vKind.z), lod = max(0., log2(max(far, 1.) / 26.)); vec3 q = vec3(vFall.x, 0., vKind.y); float n1 = textureLod(axNoise, vec3(q.x * .12, s * .21, q.z), lod).r, n2 = textureLod(axNoise, vec3(q.x * .47, s * .4, q.z + .31), lod + 1.).r, n3 = textureLod(axNoise, vec3(q.x * 1.6, s * .95, q.z + .62), lod + 2.).g;
    float broke = smoothstep(.15, 2.2, vFall.z + n1), n = n1 * .42 + n2 * .4 + n3 * .3 - (vKind.x > .5 ? .13 : 0.); a = mix(.62 + n * .4, smoothstep(.3, .74, n + .16 * (1. - vKind.w)), broke) * smoothstep(1.04, .7, e + (n2 - .5) * .5 * broke) * smoothstep(-.02, .1, vFall.y + .02); a *= clamp(zb / .12, 0., 1.); white = mix(.2 + n * .3, .55 + .6 * n, broke); a = clamp(a * mix(.8, 1.15, smoothstep(4., 0., vFall.w)), 0., .97);
  }
  if (a < .004) discard; diffuseColor = vec4(mix(vec3(.16, .3, .31), vec3(.93, .965, .98), clamp(white, 0., 1.)), a); axOcc = .55 + .45 * min(1., white); axLit = vKind.x > 5. ? .8 : 1.; }`, '#include <normal_fragment_begin>', 'vec3 normal = normalize(vKind.x > 5. ? mat3(viewMatrix) * axC + vec3(0., 0., .6) : vNormal), nonPerturbedNormal = normal; if (dot(normal, vViewPosition) < 0. && vKind.x < 5.) normal = -normal; float faceDirection = 1.;');
    }, 'falls'); this.mesh = new T.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 4; this.mesh.name = 'falls';
  }
}
