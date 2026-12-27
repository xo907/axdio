/* Axdio — The planet: grass. Nobody uploads it: a small set of tiles round the player is drawn again and again, each a carpet of
   blades, and the graphics card puts every blade on the ground by itself, reading height, biome and paths from the same
   pictures as the ground. Three rings: fine blades near, fewer and wider ones further out. It bends with the wind and away
   from feet. */
import * as T from '/web/app/planet/lib/three.js';
import { R, toFace, fromFace, hash } from '/web/app/planet/core/math.js';
import { U, hook, into } from '/web/app/planet/core/share.js';
import { GROUND } from '/web/app/planet/core/terrain.js';
import { toReal } from '/web/app/planet/core/warp.js';
const SIDE = R * Math.PI / 2, RINGS = [[512, 3, 0, 6.5, 1, 25], [256, 2, 5, 18, 1.35, 36], [128, 1, 14, 46, 2.3, 40], [64, 1, 38, 112, 4.6, 36]];       // tiles along a face, bends per blade, from and to (m), how much wider, blades along a tile
// biome: [how thick it stands, how high (m), root colour, tip colour, how dry the wind sounds: sway]
const HOW = [[1, .34, '#38571a', '#8fb23c', 1], [.42, .27, '#27401a', '#6d9440', .7], [.34, .17, '#4a5a2a', '#9aa35a', .8], [0, .24, '#7a6f58', '#cdbf98', .8], [.62, .4, '#0f2b3a', '#3f9aa6', .8], [.85, .33, '#6b6a2a', '#c4b255', 1], [.035, .3, '#7a6a3a', '#c8b070', .9], [.13, .46, '#6d7440', '#c6c07c', 1.1]];
// Blossoms among the blades: two colours a biome, and how many. They stand in patches; from afar the ground takes on their colour.
const BLOOM = [['#fff3d6', '#ffc93c', .9], ['#e9e4ff', '#a9c4ff', .4], ['#f7d6ff', '#ffe08a', .55], ['#ffffff', '#cfe0ff', 0], ['#9ff4e4', '#ffe9a0', .8], ['#e8432e', '#5a78d8', .85], ['#ff9ac0', '#ffd9a0', .5], ['#ffd6e4', '#fff3c0', .5]];
const lin = h => { const c = new T.Color(h); return new T.Vector3(c.r, c.g, c.b); };
export const FEET = { axFeet: { value: Array.from({ length: 12 }, () => new T.Vector4(0, 0, 0, 0)) } };                       // who bends it: where (from the planet's middle) and how wide
export const GU = { gMid: { value: new T.Vector3(0, 1, 0) }, gHow: { value: HOW.map(h => new T.Vector4(h[0], h[1], h[4], 0)) }, gRoot: { value: HOW.map(h => lin(h[2])) }, gTip: { value: HOW.map(h => lin(h[3])) }, gBl: { value: BLOOM.flatMap(b => [0, 1].map(i => { const c = lin(b[i]); return new T.Vector4(c.x, c.y, c.z, b[2]); })) } };
// How strong a gust is at P (real metres), and where flowers stand: the same for blades and for the ground far off.
export const FIELD = `float axGust(vec3 P, vec3 wd) { return textureLod(axNoise, (P - wd * axTime * 5.5) * .017, 0.).r; }
float axBlooms(vec3 P) { return smoothstep(.53, .66, textureLod(axNoise, P * .0173 + .7, 0.).r) * (.35 + .65 * smoothstep(.4, .6, textureLod(axNoise, P * .11 + .2, 0.).r)); }
float axHue(vec3 P) { return smoothstep(.47, .53, textureLod(axNoise, P * .0069 + .31, 0.).r); }
float axCorn(vec3 P) { return smoothstep(.45, .485, textureLod(axNoise, P * .0052 + .13, 0.).a); }`;            // where corn stands in Goldhour: whole fields of it
export class Grass {
  constructor(q, terrain) {
    this.q = q; this.terrain = terrain; this.group = new T.Group(); this.on = q.grass > 0; if (!this.on) { this.rings = []; return; } const reach = q.reach / 112, many = q.grass < 1 ? 3 : 4;
    this.rings = RINGS.slice(0, many).map(([tiles, bends, from, to, wide, per], ri) => {
      const side = Math.round(per * Math.sqrt(Math.min(2, q.grass))), g = new T.InstancedBufferGeometry(), pos = [], ix = []; for (let b = 0; b < side * side; b++) { const o = b * (bends * 2 + 1); for (let i = 0; i < bends; i++) { pos.push(b, -1, i / bends, b, 1, i / bends); if (i) { const k = o + i * 2; ix.push(k - 2, k - 1, k, k, k - 1, k + 1); } } pos.push(b, 0, 1); const k = o + bends * 2; ix.push(k - 2, k - 1, k); }
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(pos.length).fill(1), 3)); g.setIndex(new T.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(ix) : new Uint16Array(ix), 1)); const MAX = 420, tile = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); tile.setUsage(T.DynamicDrawUsage); g.setAttribute('tile', tile); g.instanceCount = 0;
      const m = new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: .62, metalness: 0 }), last = ri === many - 1, out = last && many > 3 ? to * Math.max(.6, reach) : to; hook(m, s => { Object.assign(s.uniforms, FEET, GU); this.shade(s, side, 2 / tiles, from, out, wide * (per / side), bends); }, `grass ${side} ${tiles} ${out}`);
      const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'grass'; mesh.layers.set(2); this.group.add(mesh); return { mesh, tile, tiles, from, to: out, MAX, last };
    });
  }
  shade(s, side, size, from, to, wide, bends) {
    s.vertexShader = into(s.vertexShader, '#include <common>', `#include <common>
attribute vec4 tile; varying vec3 gCol; varying vec2 gT; uniform vec4 axFeet[12], gHow[8], axWind; uniform vec3 gMid; uniform vec4 gBl[16]; uniform vec3 gRoot[8], gTip[8]; uniform highp sampler3D axNoise; uniform float axTime;
${GROUND}
${FIELD}
vec4 h4(vec2 p) { vec4 q = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }`, '#include <beginnormal_vertex>', `
vec3 objectNormal = vec3(0., 1., 0.), transformed = vec3(0.); gCol = vec3(0.); gT = vec2(position.z, 0.); {
  float id = position.x, i = mod(id, ${side}.), j = floor(id / ${side}.); vec2 seed = vec2(i, j) + floor(tile.yz * 4096. + .5) * .37 + tile.x * 91.; vec4 r = h4(seed), r2 = h4(seed + 57.3); vec2 ab = tile.yz + (vec2(i, j) + r.xy) / ${side}. * ${size.toFixed(8)}; int f = int(tile.x + .5); ab = clamp(ab, -1., 1.);
  vec3 d = axDir(f, ab); float co = dot(d, gMid), far = atan(length(d - gMid * co), co) * AX_R; vec3 P0 = d * AX_R;
  vec4 mk = textureLod(axMsk, vec3(axTexel(ab, 1025.), f), 0.); vec2 bw = axTexel(ab + (textureLod(axNoise, P0 * .0113, 0.).rb - .5) * .012, 513.); vec4 b0 = textureLod(axBio, vec3(bw, f * 2), 0.), b1 = textureLod(axBio, vec3(bw, f * 2 + 1), 0.);
  vec4 how = vec4(0.), ba = vec4(0.), bb = vec4(0.); vec3 root = vec3(0.), tip = vec3(0.); float sum = 0.; for (int k = 0; k < 8; k++) { float w = k < 4 ? b0[k] : b1[k - 4]; w *= w; how += gHow[k] * w; root += gRoot[k] * w; tip += gTip[k] * w; ba += gBl[k * 2] * w; bb += gBl[k * 2 + 1] * w; sum += w; } how /= sum; root /= sum; tip /= sum; ba /= sum; bb /= sum;
  vec2 sl = textureLod(axNm, vec3(axTexel(ab, float(textureSize(axNm, 0).x)), f), 0.).rg; vec3 up = axGroundUp(f, d, sl); float hi = axHeight(f, ab), clump = textureLod(axNoise, P0 * .043, 0.).r, patchy = textureLod(axNoise, P0 * .0091 + .4, 0.).r;
  float thick = how.x * smoothstep(.95, .55, length(sl)) * smoothstep(.5, .05, mk.r) * smoothstep(.6, .15, mk.g) * smoothstep(.1, .42, mk.a) * smoothstep(.7, 1.6, hi) * mix(1., smoothstep(.12, .5, clump * .7 + patchy * .5), .75), rich = smoothstep(.1, .55, thick);
  float corn = b1.y * b1.y / sum * axCorn(P0) * smoothstep(.5, .56, mk.a) * step(.5, thick); bool ear = corn > r2.w * .9 + .05; how.y = ear ? .86 : how.y * mix(.5, 1., smoothstep(.49, .6, mk.a)); if (corn > .5) { thick = 1.; rich = 1.; }       /* a stalk of corn, or grass: short where people come and go */
  thick = mix(thick * 2.6 * smoothstep(.5, .6, textureLod(axNoise, P0 * .83, 0.).r), thick, rich);      // poor ground: tufts, not single blades
  bool bloom = !ear && fract(r2.w * 19.7 + r.x * 7.1) < ba.a * axBlooms(P0) * .11; bool husk = ear && fract(r2.x * 13.7 + r.w * 3.1) > .3; float in1 = smoothstep(${from.toFixed(1)}, ${(from * 1.28 + .01).toFixed(1)}, far + r2.x * 2.) + ${from ? '0.' : '1.'}, out1 = 1. - smoothstep(${(to * .74).toFixed(1)}, ${to.toFixed(1)}, far + r2.y * 3.), grow = min(in1, 1.) * out1 * mix(1., smoothstep(30., 17., far), smoothstep(.58, .5, mk.a)); float tall = how.y * (ear ? (husk ? .84 + .3 * r.z : .5 + .3 * r.z) * (.86 + .22 * clump) : (.62 + .62 * r.z) * (.72 + .55 * clump) * mix(.5, 1., rich) * (bloom ? 1.12 : 1.)) * grow;
  if (r2.z < thick && tall > .01) {
    float t = position.z, an = r.w * 6.2832; if (husk) t = ${bends > 2 ? 't < .1 ? 0. : t < .5 ? .79 : t < .9 ? .89 : 1.' : bends > 1 ? 't < .1 ? 0. : t < .9 ? .87 : 1.' : 't'}; if (bloom) t = ${bends > 2 ? 't < .1 ? 0. : t < .5 ? .84 : t < .9 ? .93 : 1.' : bends > 1 ? 't < .1 ? 0. : t < .9 ? .88 : 1.' : 't'};       /* a stem and a small head */ vec3 e1 = normalize(cross(d, abs(d.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), e2 = cross(d, e1), face = e1 * cos(an) + e2 * sin(an), side = cross(d, face);
    vec3 wd = normalize(axWind.xyz - d * dot(axWind.xyz, d)); float gust = axGust(P0, wd), flut = sin(axTime * (3. + 3. * r2.w) + r.x * 40. + dot(P0, wd) * 1.7); vec3 lean = face * (.16 + .5 * r2.x) * tall + wd * axWind.w * how.z * tall * (gust * gust * 1.5 + flut * .1 * (.4 + gust)); if (husk) lean *= .55;
    for (int k = 0; k < 12; k++) { if (axFeet[k].w <= 0.) break; vec3 v = P0 + d * hi - axFeet[k].xyz; v -= d * dot(v, d); float l = length(v), p = 1. - smoothstep(axFeet[k].w * .35, axFeet[k].w, l); if (p > 0.) { lean += v / max(l, .02) * p * tall * 1.25; tall *= 1. - .45 * p; } }
    float bend = length(lean); lean *= min(1., tall * .94 / max(bend, 1e-4)); bend = min(bend, tall * .94); float curve = t * t; vec3 at = d * (t * sqrt(max(0., tall * tall - bend * bend * curve))) + lean * curve; vec3 grd = normalize(d * tall + lean * 2. * t);
    float w = (.0062 + .0052 * r2.y) * ${wide.toFixed(2)} * (1. + how.y * .5) * (1. - t * t * .82) * (1. + far * .012) * mix(.72, 1., rich); if (ear) w *= husk ? ${bends > 2 ? '(t < .85 ? .3 : 1.9)' : bends > 1 ? '(t < .5 ? .4 : 2.1)' : '.75'} : .8; w = max(w, far * .00034); if (bloom) w = t < .5 ? .004 : ${bends > 2 ? 't < .9 ? .004 : t < .99 ? .017 + .012 * r.x : 0.' : 't < .99 ? (.02 + .012 * r.x) * ' + (wide > 2 ? '1.8' : '1.2') + ' : 0.'}; transformed = d * (AX_R + hi - .02) + at + side * position.y * w; vec3 n = normalize(cross(side, grd)); n = normalize(n + side * position.y * .55); if (dot(n, up) < 0.) n = -n; objectNormal = normalize(mix(up, n, ${bends > 1 ? '.42' : '.2'}));
    float v1 = textureLod(axNoise, P0 * .0113, 0.).r; vec3 c = mix(root, tip, mix(.66, pow(t, 1.25), exp(-far * .055))) * (.8 + .42 * r.z) * (1. + (v1 - .5) * .45); c = mix(c, c * vec3(1.22, 1.02, .62), step(.78, r2.w) * .55); if (ear) c = mix(vec3(.30, .2, .055), vec3(.86, .6, .2), husk ? smoothstep(.1, .95, t) : t * .75) * (.82 + .36 * r.z) * (1. + (v1 - .5) * .3); c *= .9 + .62 * gust * gust; if (bloom) c = mix(c, mix(ba.rgb, bb.rgb, axHue(P0)) * (.8 + .35 * r.z), smoothstep(.85, .92, t)); float lawn = ear || bloom ? 0. : smoothstep(.62, .52, mk.a); c = mix(c, mix(root, tip, .62) * (.94 + .3 * r.z) * (1. + (v1 - .5) * .45), lawn * .7); gCol = c; gT = vec2(mix(t, .62 + .38 * t, lawn), far);
  }
}`, '#include <begin_vertex>', '');
    s.fragmentShader = into(s.fragmentShader, '#include <common>', `#include <common>
varying vec3 gCol; varying vec2 gT;
#define AX_THROUGH { float th = pow(clamp(dot(geometryViewDir, -directLight.direction), 0., 1.), 3.) * .85 + .22 * clamp(-dot(geometryNormal, directLight.direction) + .35, 0., 1.); reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.05, 1.12, .55) * th * smoothstep(.1, .8, gT.x) * .5; }`, '#include <color_fragment>', 'diffuseColor.rgb = gCol; float near = exp(-gT.y * .06); axOcc = mix(mix(.86, .4, near), 1., gT.x); axLit = mix(mix(.9, .5, near), 1., smoothstep(0., .55, gT.x));       /* the dark between blades is only seen near by */', '#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal; float faceDirection = 1.;', '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.95, roughness, gT.x);');
  }
  /* Which tiles are round the player (or below the camera, when that's elsewhere) and in view. */
  frame(dt, e) {
    if (!this.on) return; const cam = e.camera, c = toReal(cam.position, GU.gMid.value).normalize(); if (c.dot(e.c) > Math.cos(9 / R)) c.copy(e.c); const [f, a, b] = toFace(c, _p); _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _f.setFromProjectionMatrix(_m); const h0 = this.terrain.height(c), high = cam.position.length() - R - h0;
    for (const r of this.rings) {
      const n = r.tiles, m = SIDE / n, k = Math.ceil(r.to / m * 1.25) + 1, i0 = Math.floor((a * .5 + .5) * n), j0 = Math.floor((b * .5 + .5) * n), arr = r.tile.array; let count = 0; _seen.clear();
      if (high < r.to) for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) {
        let ff = f, x = i0 + i, y = j0 + j; if (x < 0 || y < 0 || x >= n || y >= n) { fromFace(f, (x + .5) / n * 2 - 1, (y + .5) / n * 2 - 1, _d); const q = toFace(_d, _q); ff = q[0]; x = Math.min(n - 1, Math.floor((q[1] * .5 + .5) * n)); y = Math.min(n - 1, Math.floor((q[2] * .5 + .5) * n)); const id = hash(ff, x, y); if (_seen.has(id)) continue; _seen.add(id); }
        const ax = (x + .5) / n * 2 - 1, by = (y + .5) / n * 2 - 1; fromFace(ff, ax, by, _d); const s = Math.acos(Math.min(1, _d.dot(c))) * R; if (s - m * .75 > r.to || s + m * .75 < r.from) continue; const h = this.terrain.height(_d); if (h < -.5) continue; _s.center.copy(_d).multiplyScalar(R + h); _s.radius = m * .75 + 1.4; if (!_f.intersectsSphere(_s) || count >= r.MAX) continue; arr[count * 4] = ff; arr[count * 4 + 1] = ax - 1 / n; arr[count * 4 + 2] = by - 1 / n; arr[count * 4 + 3] = 0; count++;
      }
      r.mesh.geometry.instanceCount = count; r.mesh.visible = count > 0; r.tile.clearUpdateRanges(); r.tile.addUpdateRange(0, count * 4); r.tile.needsUpdate = true; r.count = count;
    }
  }
  dispose() { for (const { mesh } of this.rings) { mesh.geometry.dispose(); mesh.material.dispose(); } }
}
const _p = [0, 0, 0], _q = [0, 0, 0], _d = new T.Vector3(), _m = new T.Matrix4(), _f = new T.Frustum(), _s = new T.Sphere(), _seen = new Set();
