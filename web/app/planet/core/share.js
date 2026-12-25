/* Axdio — The planet: what every material on it has in common. three.js puts its shaders together from chunks; here a few
   of those are changed, once, so that anything drawn (plain three.js materials too, also into shadow maps)
   - stands on the unrolled ball (see core/warp.js): the ground round the player bends far less than the real little ball,
   - is lit by the one sun or moon with soft cascaded shadows and passing cloud shadows, and by the sky above it,
   - fades into the air with distance, into just the colour the sky has there.
   U holds the uniforms for that. A material with its own onBeforeCompile must call the one it replaces first (hook() does). */
import * as T from '/web/app/planet/lib/three.js';
import { R } from '/web/app/planet/core/math.js';
const V3 = T.Vector3, V4 = T.Vector4, val = value => ({ value });
const black = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), cube = new T.CubeTexture(Array.from({ length: 6 }, () => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; })), noise = new T.Data3DTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, 1);
for (const t of [black, cube, noise]) t.needsUpdate = true;
export const U = {
  axC: val(new V3(0, 1, 0)), axK: val(0),                               // the middle of what's drawn (the direction the player stands at) and how much the ground bends (1 / metres); 0: not on the planet
  axTime: val(0), axWind: val(new V4(1, 0, 0, .5)),                     // seconds; where the wind blows to and how hard, 0 to 1
  axSun: val(new V3(0, 1, 0)), axSunC: val(new T.Color(1, 1, 1)),       // the sun itself (also when it's down) and its light
  axSM: val(Array.from({ length: 4 }, () => new T.Matrix4())), axSB: val(Array.from({ length: 4 }, () => new V4(0, 0, 0, 0))),       // the shadow maps: where, and (along the normal, in depth, size of a texel, unused)
  axSH: val(Array.from({ length: 9 }, () => new V3())), axEnv: val(cube), axEnvK: val(1),       // light from the sky: smooth all round, and sharp for reflections
  axSkyV: val(black), axSkyX: val(new V3(1, 0, 0)), axAir: val(new V4(0, 0, 90, 0)), axAirC: val(new T.Color(1, 1, 1)), axDip: val(0),       // the sky as a picture (azimuth from the sun, height), the way to the sun along the ground; air: thin haze and mist per metre, how high the mist reaches
  axNoise: val(noise), axWave: val(noise), axCloud: val(new V4(0, 0, 0, 0)), axCloudR: val(new T.Matrix3()), axWet: val(0),       // clouds: how much sky they cover, how dark their shadows are, how high they are; where they've moved to
  axSea: val(new V4(0, 0, 0, 0)),                                       // how deep the eye is under water (metres, 0 above), and the water's colour in this light
  axLampN: val(0), axLampP: val(Array.from({ length: 24 }, () => new V4(0, 0, 0, 1))), axLampC: val(Array.from({ length: 24 }, () => new V4())),       // the lamps round the player (core/lamps.js): where they're drawn and how far they reach, their light
  axNight: val(0),                                                      // 1 when lamps and windows are lit
  axHush: val(cube), axWake: val(new V4(0, 1, 0, -1)), axWakeC: val(new T.Color(1, 1, 1)),       // how pale the lands are (core/hush.js), the ring of colour that runs over one: from where, how far it is by now (metres; -1: none), its light
  axGlow: val(1),                                                       // how bright lamps and glowing things look now (more at night)
};
export const GLSL = { warp: /* glsl */`
#ifndef AX_WARP
#define AX_WARP
#define AX_R ${R.toFixed(1)}
uniform vec3 axC; uniform float axK;
// From a place on the real ball to where it's drawn, counted from the ground under the player (axC * AX_R).
vec3 axWarp(vec3 p) {
  float r = length(p), h = r - AX_R; vec3 d = p / r; float co = dot(d, axC); vec3 t = d - axC * co; float si = length(t), b = atan(si, co) * AX_R * axK, s = sin(b * .5);
  return axC * (h * cos(b) - 2. / axK * s * s) + t / max(si, 1e-7) * ((1. / axK + h) * sin(b));
}
// A direction at p, turned the way the ground there is turned.
vec3 axTurn(vec3 v, vec3 p) {
  vec3 d = normalize(p); float co = dot(d, axC); vec3 t = d - axC * co; float si = length(t); if (si < 1e-6) return v; float al = atan(si, co), de = al * (AX_R * axK - 1.), c = cos(de); vec3 a = cross(axC, t / si);
  return v * c + cross(a, v) * sin(de) + a * dot(a, v) * (1. - c);
}
vec3 axEye() { return cameraPosition - axC * AX_R; }
#endif
`, light: /* glsl */`
#ifndef AX_LIGHT
#define AX_LIGHT
uniform vec3 axSH[9], axSun, axSunC, axSkyX, axAirC; uniform samplerCube axEnv; uniform sampler2D axSkyV; uniform vec4 axAir, axCloud; uniform float axEnvK, axTime, axWet, axGlow, axNight, axDip; uniform mediump sampler3D axNoise; uniform mat3 axCloudR; uniform vec4 axSea; uniform samplerCube axHush; uniform vec4 axWake; uniform vec3 axWakeC;
float axOcc = 1., axLit = 1.;                                // a material can set these before the light is worked out: how open to the sky, how much sun gets there
vec3 axAmbient(vec3 n) {                                     // light from all of the sky on a surface that looks along n
  return max(axSH[0] + axSH[1] * n.y + axSH[2] * n.z + axSH[3] * n.x + axSH[4] * (n.x * n.y) + axSH[5] * (n.y * n.z) + axSH[6] * (3. * n.z * n.z - 1.) + axSH[7] * (n.x * n.z) + axSH[8] * (n.x * n.x - n.y * n.y), vec3(0.));
}
vec3 axMirror(vec3 r, float rough) { return textureLod(axEnv, r, rough * (2. - rough) * 5.).rgb * axEnvK; }
// A colour as pale as its land is just now (p: from the planet's middle), and the light of the ring that wakes it.
vec3 axHushOver(vec3 c, vec3 p) {
  vec2 h = texture(axHush, p).rg * 1.25 - .25; float ring = 0.; if (axWake.w >= 0.) { float s = acos(clamp(dot(normalize(p), axWake.xyz), -1., 1.)) * AX_R - axWake.w; h.r = mix(h.r, h.g, smoothstep(-16., 0., s)); ring = exp(-s * s * (s > 0. ? .5 : .02)) * smoothstep(0., 12., axWake.w); }
  float l = dot(c, vec3(.27, .62, .11)); return mix(c, l * vec3(1.1, 1.05, .98), h.r > 0. ? h.r * .36 : h.r * .56) + axWakeC * ring * (l * 1.6 + .08 * axGlow);
}
// The sky's own colour in a direction (without sun, stars and clouds). up: how high above the horizon, -1 to 1.
vec2 axSkyUv(float up, vec3 v) { vec3 side = v - axC * dot(v, axC); float l = length(side), a = l > 1e-4 ? acos(clamp(dot(side / l, axSkyX), -1., 1.)) : 0., e = asin(clamp(up, -1., 1.)); return vec2(a / 3.14159265, .5 + .5 * sign(e) * sqrt(abs(e) / 1.5707963)); }
// From high up the ball's edge lies lower than level (by axDip), and the sky reaches down to it: how high v is over that edge (a sine).
float axRise(float up) { float e = asin(clamp(up, -1., 1.)) + axDip; return sin(e > 0. ? e * 1.5707963 / (1.5707963 + axDip) : e * 1.5707963 / max(1.5707963 - axDip, .1)); }
vec3 axSky(float up, vec3 v) { return texture(axSkyV, axSkyUv(up, v)).rgb; }
float axCloudAt(vec3 d) { vec3 q = axCloudR * d; float a = texture(axNoise, q * .62 + .5).r, b = texture(axNoise, q * 2.3 + .21).r, c = texture(axNoise, q * 9.1 + .6).g; return smoothstep(1. - axCloud.x, 1. - axCloud.x + .36, a * .62 + b * .3 + c * .14); }
float axCloudShade(vec3 p) { if (axCloud.y <= 0.) return 1.; return 1. - axCloud.y * axCloudAt(normalize(normalize(p) + axSun * (axCloud.z / AX_R))); }
// What's left of a colour after the air between it and the eye, and what the air adds. w: where it's drawn, h: metres above the sea.
vec3 axAirOut(float far, float h) { float a = clamp(length(axEye() + axC * AX_R) - AX_R, 0., 4000.), k = (h - a) / axAir.z, m = exp(-max(a, 0.) / axAir.z) * (abs(k) < 1e-3 ? 1. : (1. - exp(-k)) / k); return exp(-far * (axAir.x * vec3(.42, .86, 1.75) + axAir.y * min(m, 4.) * axAirC)); }
// The same for an eye under water: colours sink into blue-green, light comes from above.
vec3 axDeep(vec3 c, vec3 dir, float far, float h) { float up = dot(dir, axC), way = up > .001 ? min(far, axSea.x / up) : far; vec3 keep = exp(-way * vec3(.17, .046, .038)); if (h < 0.) c *= exp(h * vec3(.12, .02, .014)); return c * keep + axSea.yzw * exp(-max(0., axSea.x - min(way, 22.) * up * .6) * vec3(.075, .03, .022)) * (.72 + .5 * max(up, -.6)) * (1. - keep); }
vec3 axHaze(vec3 c, vec3 w, float h) {
  vec3 v = w - axEye(); float far = length(v); vec3 dir = v / max(far, 1e-4), keep; if (axSea.x > 0.) return axDeep(c, dir, far, h); if (axAir.x + axAir.y <= 0.) return c; keep = axAirOut(far, h);
  return c * keep + axSky(max(dot(dir, axC), .025), dir) * (1. - keep);
}
vec3 axHazeOnly(vec3 c, vec3 w, float h) { return axSea.x > 0. ? c * exp(-length(w - axEye()) * vec3(.17, .046, .038)) : axAir.x + axAir.y <= 0. ? c : c * axAirOut(length(w - axEye()), h); }
#endif
`, shadow: /* glsl */`
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 axSM[NUM_DIR_LIGHT_SHADOWS]; uniform vec4 axSB[NUM_DIR_LIGHT_SHADOWS];
// A soft edge from few looks at the map (Ignacio Castano's tent filters: 4 or 9 looks, each a hardware blend of 4 texels).
float axPcf(sampler2DShadow m, vec3 q, float px) {
  vec2 uv = q.xy / px, b = floor(uv + .5), f = uv + .5 - b; b = (b - .5) * px;
#if AX_LEVEL < 3
  vec2 w0 = 3. - 2. * f, w1 = 1. + 2. * f, u = (2. - f) / w0 - 1., v = f / w1 + 1.;
  return (w0.x * w0.y * texture(m, vec3(b + vec2(u.x, u.y) * px, q.z)) + w1.x * w0.y * texture(m, vec3(b + vec2(v.x, u.y) * px, q.z)) + w0.x * w1.y * texture(m, vec3(b + vec2(u.x, v.y) * px, q.z)) + w1.x * w1.y * texture(m, vec3(b + v * px, q.z))) / 16.;
#else
  vec2 w0 = 4. - 3. * f, w1 = vec2(7.), w2 = 1. + 3. * f, u = (3. - 2. * f) / w0 - 2., v = (3. + f) / w1, w = f / w2 + 2.; float s = 0.;
  s += w0.y * (w0.x * texture(m, vec3(b + vec2(u.x, u.y) * px, q.z)) + w1.x * texture(m, vec3(b + vec2(v.x, u.y) * px, q.z)) + w2.x * texture(m, vec3(b + vec2(w.x, u.y) * px, q.z)));
  s += w1.y * (w0.x * texture(m, vec3(b + vec2(u.x, v.y) * px, q.z)) + w1.x * texture(m, vec3(b + vec2(v.x, v.y) * px, q.z)) + w2.x * texture(m, vec3(b + vec2(w.x, v.y) * px, q.z)));
  s += w2.y * (w0.x * texture(m, vec3(b + vec2(u.x, w.y) * px, q.z)) + w1.x * texture(m, vec3(b + vec2(v.x, w.y) * px, q.z)) + w2.x * texture(m, vec3(b + vec2(w.x, w.y) * px, q.z)));
  return s / 144.;
#endif
}
// How much of the sun reaches w (as it's drawn) with the normal n there: the finest map that covers it, fading into the next.
float axSunSeen(vec3 w, vec3 n) {
  float seen = 1., left = 1.; vec3 q; float e, k;
#define AX_MAP(i) q = (axSM[i] * vec4(w + n * axSB[i].x, 1.)).xyz; e = max(abs(q.x - .5), abs(q.y - .5)) * 2.; if (e < 1.) { k = left * (1. - smoothstep(.84, .99, e)); seen -= k * (1. - axPcf(directionalShadowMap[i], vec3(q.xy, min(q.z, 1.) - axSB[i].y), axSB[i].z)); left -= k; }
  AX_MAP(0)
#if NUM_DIR_LIGHT_SHADOWS > 1
  if (left > .002) { AX_MAP(1) }
#endif
#if NUM_DIR_LIGHT_SHADOWS > 2
  if (left > .002) { AX_MAP(2) }
#endif
#if NUM_DIR_LIGHT_SHADOWS > 3
  if (left > .002) { AX_MAP(3) }
#endif
  return clamp(seen, 0., 1.);
}
#endif
` };

const C = T.ShaderChunk, WAS = { ...C }; let level = 0;
function change(name, ...pairs) { let s = WAS[name]; for (const [from, to] of pairs) { if (!s.includes(from)) throw new Error('three.js changed ' + name); s = s.replace(from, to); } C[name] = s; }
const cut = (name, from, to) => { const s = WAS[name], i = s.indexOf(from), j = s.indexOf(to, i); if (i < 0 || j < 0) throw new Error('three.js changed ' + name); return s.slice(i, j + to.length); };
export const LAMPS = [0, 3, 8, 14, 24];                    // how many lamps light things at once, by level
/* Puts it all in (again with another level: the materials there are then need needsUpdate). */
export function install(lv = 3) {
  if (level === lv) return; const first = !level; level = lv;
  C.ax_warp = GLSL.warp; C.ax_light = GLSL.warp + GLSL.light;
  C.common = WAS.common + `\n#define AX_LEVEL ${lv}\n#define AX_LAMPS ${LAMPS[lv]}\n` + GLSL.warp;
  C.project_vertex = /* glsl */`
vec4 mvPosition = vec4(transformed, 1.);
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec3 axP = (modelMatrix * mvPosition).xyz, axW = axP;
if (axK > 0.) { axW = axWarp(axP); mvPosition = vec4(mat3(viewMatrix) * (axW - axEye()), 1.); } else mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`;
  C.worldpos_vertex = /* glsl */`
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
  vec4 worldPosition = vec4(axK > 0. ? axW + axC * AX_R : axW, 1.);
#endif`;
  change('defaultnormal_vertex', ['transformedNormal = normalMatrix * transformedNormal;', /* glsl */`transformedNormal = normalMatrix * transformedNormal;
#ifndef AX_OWN_NORMAL
if (axK > 0.) {
  vec4 axN = vec4(position, 1.);
  #ifdef USE_BATCHING
    axN = batchingMatrix * axN;
  #endif
  #ifdef USE_INSTANCING
    axN = instanceMatrix * axN;
  #endif
  transformedNormal = mat3(viewMatrix) * axTurn(normalize(transformedNormal * mat3(viewMatrix)), (modelMatrix * axN).xyz);
}
#endif`]);
  C.fog_pars_vertex = WAS.fog_pars_vertex + '\nvarying vec3 vAxW; varying vec4 vAxP;';                                   // where it's drawn (from under the player); where it is (from the planet's middle) and how high above the sea
  C.fog_vertex = WAS.fog_vertex + '\nvAxW = axW; vAxP = vec4(axP, length(axP) - AX_R);';
  C.fog_pars_fragment = WAS.fog_pars_fragment + '\nvarying vec3 vAxW; varying vec4 vAxP;\n#if AX_LAMPS > 0\nuniform int axLampN; uniform vec4 axLampP[AX_LAMPS], axLampC[AX_LAMPS];\n#endif\n' + GLSL.light;
  C.opaque_fragment = WAS.opaque_fragment + /* glsl */`
#ifndef AX_NO_AIR
if (axK > 0.) {
  #if !defined(AX_ALIVE) && !defined(AX_ADDS)
    gl_FragColor.rgb = axHushOver(gl_FragColor.rgb, vAxP.xyz);
  #endif
  #ifdef AX_ADDS
    gl_FragColor.rgb = axHazeOnly(gl_FragColor.rgb, vAxW, vAxP.w);
  #else
    gl_FragColor.rgb = axHaze(gl_FragColor.rgb, vAxW, vAxP.w);
  #endif
}
#endif`;
  // Shadows: no varyings, all worked out per pixel from vAxW.
  change('shadowmap_pars_vertex', ['varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', '']);
  change('shadowmap_vertex', ['vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;', '']);
  change('shadowmap_pars_fragment', ['varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];', '']); C.shadowmap_pars_fragment += GLSL.shadow;
  const dir = cut('shadowmask_pars_fragment', '#if NUM_DIR_LIGHT_SHADOWS > 0', '#pragma unroll_loop_end'); change('shadowmask_pars_fragment', [dir, '#if NUM_DIR_LIGHT_SHADOWS > 0\n shadow *= receiveShadow ? axSunSeen(vAxW, vec3(0.)) : 1.;']);
  const all = cut('lights_fragment_begin', 'DirectionalLight directionalLight;', '#pragma unroll_loop_end');
  change('lights_fragment_begin', [all, /* glsl */`
  vec3 axN = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
  if (axK > 0.) {
    getDirectionalLightInfo(directionalLights[0], directLight); float axS = axLit;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      if (receiveShadow && axS > 0.) axS *= axSunSeen(vAxW, axN);
    #endif
    if (axS > 0.) axS *= axCloudShade(vAxP.xyz);
    directLight.color *= axS;
    #ifdef AX_THROUGH
      AX_THROUGH
    #endif
    RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    #if AX_LAMPS > 0
      for (int i = 0; i < AX_LAMPS; i ++) { if (i >= axLampN) break; vec3 l = axLampP[i].xyz - vAxW; float q = dot(l, l), r = axLampP[i].w; if (q > r * r) continue; float k = 1. - q * q / (r * r * r * r); directLight.direction = normalize(mat3(viewMatrix) * l); directLight.color = axLampC[i].rgb * (k * k / (q + .3)) * mix(axOcc, 1., .5); directLight.visible = true; RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); }
    #endif
  } else {
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_DIR_LIGHTS; i ++) {
      getDirectionalLightInfo(directionalLights[ i ], directLight);
      #if defined(USE_SHADOWMAP) && ( UNROLLED_LOOP_INDEX < 1 ) && NUM_DIR_LIGHT_SHADOWS > 0
        if (receiveShadow) directLight.color *= axSunSeen(vAxW, axN);
      #endif
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
    #pragma unroll_loop_end
  }`], ['vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );\n if (axK > 0.) irradiance += axAmbient(transformNormalByInverseViewMatrix(geometryNormal, viewMatrix)) * axOcc;'],
  ['#ifdef USE_RETROREFLECTION', 'if (axK > 0.) { vec3 axRv = transformDirectionByInverseViewMatrix(normalize(mix(reflect(-geometryViewDir, radianceNormal), radianceNormal, pow4(material.roughness))), viewMatrix); radiance += axMirror(axRv, material.roughness) * clamp(axOcc * 1.6 - .25, 0., 1.); }\n #ifdef USE_RETROREFLECTION'],
  ['clearcoatRadiance += getIndirectLightRadiance(', 'if (axK > 0.) clearcoatRadiance += axMirror(transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), material.clearcoatRoughness) * axOcc;\n clearcoatRadiance += getIndirectLightRadiance(']);
  // Little pictures that always face the eye.
  if (first) { const s = T.ShaderLib.sprite.vertexShader, a = 'vec4 mvPosition = modelViewMatrix[ 3 ];'; if (!s.includes(a)) throw new Error('three.js changed sprites'); T.ShaderLib.sprite.vertexShader = C.sprite_vert = s.replace(a, 'vec3 axP = modelMatrix[3].xyz, axW = axP; vec4 mvPosition = modelViewMatrix[3]; if (axK > 0.) { axW = axWarp(axP); mvPosition = vec4(mat3(viewMatrix) * (axW - axEye()), 1.); }'); }
  if (first) T.Material.prototype.onBeforeCompile = function (s) { Object.assign(s.uniforms, U); };
}
/* Adds to a material's shaders without losing what's shared: hook(material, (shader) => { shader.vertexShader = ... }, 'a name for this change'). */
export function hook(m, fn, key) { const was = m.onBeforeCompile; m.onBeforeCompile = function (s, r) { was.call(m, s, r); fn(s, r); }; const k = m.customProgramCacheKey, had = Object.hasOwn(m, 'customProgramCacheKey') ? k.call(m) : ''; m.customProgramCacheKey = () => had + '|' + (key || fn.toString()); return m; }
// Writes a shader from a template with chunks swapped: into(s.vertexShader, '#include <begin_vertex>', code, ...) replaces, code containing $& keeps the old.
export const into = (text, ...pairs) => { for (let i = 0; i < pairs.length; i += 2) { if (!text.includes(pairs[i])) throw new Error('nothing to change: ' + pairs[i]); text = text.replace(pairs[i], () => pairs[i + 1].replace('$&', pairs[i])); } return text; };
