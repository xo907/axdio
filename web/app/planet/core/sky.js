/* Axdio — The planet: the sky, and all the light that comes from it. The air is worked out like the real one's (Sebastien
   Hillaire's method: what the air lets through, light scattered many times, and from those a small picture of the whole sky),
   so sunsets, haze and shadows get their colours by themselves. Clouds are walked through step by step into a round picture of
   the sky, a few tiles per frame. Sky and clouds together light everything (a smooth light from all sides and a small
   mirror picture for shiny things). The moon stands opposite the sun. */
import * as T from '/web/app/planet/lib/three.js';
import { R, clamp, lerp, step3, damp } from '/web/app/planet/core/math.js';
import { U, GLSL } from '/web/app/planet/core/share.js';
import { WIDE } from '/web/app/planet/core/warp.js';
import { paint, run, target } from '/web/app/planet/core/pass.js';
const { sqrt, exp, sin, cos, asin, max, min, PI } = Math, Rg = 6360, Rt = 6460;
export const SUN = 6.2, MOON = .055;                       // strength of the light above the air
const AIR = /* glsl */`
const float Rg = ${Rg}., Rt = ${Rt}., PI = 3.14159265;
// How much a kilometre of air at this height scatters (rayleigh, mie) and takes away.
void air(float h, out vec3 ray, out float mie, out vec3 loss) { float r = exp(-h / 8.), m = exp(-h / 1.2) * mieK; ray = vec3(.005802, .013558, .0331) * r; mie = .003996 * m; loss = ray + mie * 1.11 + vec3(.00065, .001881, .000085) * max(0., 1. - abs(h - 25.) / 15.); }
float toShell(vec3 p, vec3 d, float r) { float b = dot(p, d), c = dot(p, p) - r * r, q = b * b - c; if (q < 0.) return -1.; q = sqrt(q); return c > 0. ? (-b - q >= 0. ? -b - q : -1.) : -b + q; }
vec2 throughUv(float r, float mu) { float H = sqrt(Rt * Rt - Rg * Rg), rho = sqrt(max(0., r * r - Rg * Rg)), d = max(0., -r * mu + sqrt(max(0., r * r * (mu * mu - 1.) + Rt * Rt))), lo = Rt - r, hi = rho + H; return vec2((d - lo) / (hi - lo), rho / H); }`;
const THROUGH = `uniform float mieK; ${AIR}
void main() { float H = sqrt(Rt * Rt - Rg * Rg), rho = H * uv0.y, r = sqrt(rho * rho + Rg * Rg), lo = Rt - r, hi = rho + H, d = lo + uv0.x * (hi - lo), mu = d < 1e-4 ? 1. : clamp((H * H - rho * rho - d * d) / (2. * r * d), -1., 1.);
  vec3 p = vec3(0., r, 0.), v = vec3(sqrt(max(0., 1. - mu * mu)), mu, 0.), sum = vec3(0.), ra, lo3; float mi, dt = d / 40.; for (int i = 0; i < 40; i++) { air(length(p + v * (float(i) + .5) * dt) - Rg, ra, mi, lo3); sum += lo3 * dt; } gl_FragColor = vec4(exp(-sum), 1.); }`;
const MANY = `uniform float mieK; uniform sampler2D through; ${AIR}
vec3 T(vec3 p, vec3 s) { float r = length(p); return texture(through, throughUv(r, dot(p, s) / r)).rgb; }
void main() { float mu = uv0.x * 2. - 1., r = Rg + .05 + uv0.y * (Rt - Rg - .1); vec3 s = vec3(sqrt(max(0., 1. - mu * mu)), mu, 0.), o = vec3(0., r, 0.), L = vec3(0.), F = vec3(0.);
  for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++) { float c = (float(i) + .5) / 4. - 1., a = (float(j) + .5) / 8. * 2. * PI, q = sqrt(1. - c * c); vec3 v = vec3(q * cos(a), c, q * sin(a)); float g = toShell(o, v, Rg), d = g > 0. ? g : toShell(o, v, Rt), dt = d / 20.; vec3 th = vec3(1.), ra, lo; float mi;
    for (int k = 0; k < 20; k++) { vec3 p = o + v * (float(k) + .3) * dt; air(length(p) - Rg, ra, mi, lo); vec3 st = exp(-lo * dt), sc = ra + mi, one = (sc - sc * st) / max(lo, 1e-6); F += th * one; float gs = toShell(p, s, Rg); if (gs < 0.) L += th * one * T(p, s) / (4. * PI); th *= st; }
    if (g > 0.) { vec3 p = normalize(o + v * g) * (Rg + .01); L += th * T(p, s) * max(0., dot(normalize(p), s)) * .3 / PI; } }
  L /= 64.; F /= 64.; gl_FragColor = vec4(L / (1. - F), 1.); }`;
const VIEW = `uniform float mieK, sunUp, eyeKm; uniform vec3 night, nightLow; uniform sampler2D through, many; uniform vec2 power; ${AIR}
vec3 T(vec3 p, vec3 s) { float r = length(p); return texture(through, throughUv(r, dot(p, s) / r)).rgb * step(toShell(p, s, Rg), 0.); }
vec3 M(vec3 p, vec3 s) { float r = length(p); return texture(many, vec2(dot(p, s) / r * .5 + .5, (r - Rg) / (Rt - Rg))).rgb; }
void main() { float a = uv0.x * PI, w = uv0.y * 2. - 1., e = sign(w) * w * w * PI * .5; vec3 v = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)), s = vec3(cos(sunUp), sin(sunUp), 0.), m = -s, o = vec3(0., Rg + eyeKm, 0.), L = vec3(0.), th = vec3(1.), ra, lo; float mi, g = toShell(o, v, Rg), d = g > 0. ? g : toShell(o, v, Rt), was = 0.;
  float cs = dot(v, s), pr = 3. / (16. * PI) * (1. + cs * cs), q = .8, pm = 3. / (8. * PI) * (1. - q * q) * (1. + cs * cs) / ((2. + q * q) * pow(1. + q * q - 2. * q * cs, 1.5)), pn = 3. / (8. * PI) * (1. - q * q) * (1. + cs * cs) / ((2. + q * q) * pow(1. + q * q + 2. * q * cs, 1.5));
  for (int i = 0; i < 32; i++) { float t = (float(i) + .5) / 32.; t = t * t * d; float n = (float(i) + 1.) / 32.; n = n * n * d; float dt = n - was; was = n; vec3 p = o + v * t; air(length(p) - Rg, ra, mi, lo); vec3 st = exp(-lo * dt), sc = ra + mi, k = (1. - st) / max(lo, 1e-6);
    vec3 S = power.x * (T(p, s) * (ra * pr + mi * pm) + M(p, s) * sc) + power.y * (T(p, m) * (ra * pr + mi * pn) + M(p, m) * sc); L += th * S * k; th *= st; }
  L = mix(L, vec3(dot(L, vec3(.3, .5, .2))), .16) * 1.95; float h = max(sin(e), 0.); L += mix(nightLow, night, sqrt(h)); gl_FragColor = vec4(L, 1.); }`;       // a little brighter and paler than the real one: it suits the pictures


/* ---- Clouds ---- */
const FILL = 1.16;                                         // the sky lights a little more than it would, so that shade stays friendly
const LOW = 460, THICK = 270;                              // metres: where the clouds begin, how thick they are at most
const FRAME = /* glsl */`
vec3 skyDir(vec2 uv, vec3 up, vec3 e, vec3 n) { vec2 p = uv * 2. - 1.; float r = length(p); vec2 a = r > 1e-5 ? p / r : vec2(1., 0.); float h = pow(1. - min(r, 1.), 1.45) * 1.5707963; return up * sin(h) + (e * a.x + n * a.y) * cos(h); }
vec2 skyAt(vec3 v, vec3 up, vec3 e, vec3 n) { float h = asin(clamp(dot(v, up), 0., 1.)); vec2 a = vec2(dot(v, e), dot(v, n)); float l = length(a); return .5 + .5 * (l > 1e-5 ? a / l : vec2(1., 0.)) * (1. - pow(h / 1.5707963, .689655)); }`;
const CLOUDS = `${GLSL.warp}${GLSL.light}
uniform vec3 kE, kN, lamp, lampC, wC, wE, wN, moved; uniform float eye, steps, seed, keep, amb; uniform vec2 jig; uniform sampler2D was; ${FRAME}
const float W = ${WIDE}.;
float body(vec3 d, float hh, float t) {                    // how thick the cloud is at a place: hh 0 at the bottom, 1 at the top
  if (hh <= 0. || hh >= 1.) return 0.; vec3 q = axCloudR * d; float a = texture(axNoise, q * .62 + .5).r, b = texture(axNoise, q * 2.3 + .21).r, k = smoothstep(1. - axCloud.x, 1. - axCloud.x + .4, a * .62 + b * .3 + .07); if (k <= .01) return 0.;
  float top = hh / (.22 + .78 * k * k), g = smoothstep(0., .06, hh) * (1. - smoothstep(.35, 1., top)); if (g <= .01) return 0.;
  vec3 p = q * (600. + ${LOW}. + hh * ${THICK}.) * 1.0; float n = texture(axNoise, p / 560. + vec3(0., axTime * .0004, 0.)).r * .62 + texture(axNoise, p / 233. + .4).r * .22 + texture(axNoise, p / 97.).g * .16, s = clamp((n * g - (1. - k * .92)) / max(k * .92, .01), 0., 1.) * k; if (s <= .003) return 0.;
  float w = texture(axNoise, p / 118. - vec3(0., axTime * .0012, 0.)).g; if (t < 2400.) w = w * .66 + texture(axNoise, p / 41. + vec3(axTime * .002, 0., 0.)).g * .34; w = mix(1. - w, w, .25 * clamp(1. - hh * 6., 0., 1.)); return clamp((s - w * .36 * (1. - s)) * 1.7, 0., 1.);
}
float hg(float c, float g) { return (1. - g * g) / (4. * 3.14159265 * pow(1. + g * g - 2. * g * c, 1.5)); }
void main() {
  vec3 v = skyDir(uv0 + jig, axC, kE, kN); float mu = dot(v, axC); vec3 side = v - axC * mu; float l = length(side); side = l > 1e-5 ? side / l : kE; float r0 = W + eye, rr = r0 * r0 * (mu * mu - 1.), t0 = -r0 * mu + sqrt(rr + (W + ${LOW}.) * (W + ${LOW}.)), t1 = -r0 * mu + sqrt(rr + (W + ${LOW + THICK}.) * (W + ${LOW + THICK}.));
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + seed), dt = min((t1 - t0) / steps, 26.), T = 1., far = 0., fw = 0., cs = dot(v, lamp); vec3 L = vec3(0.), ambHi = axAmbient(axC) / 3.14159265 * amb, ambLo = axAmbient(-axC) / 3.14159265 * amb;
  float ph0 = mix(hg(cs, .78), hg(cs, -.2), .42), ph1 = mix(hg(cs, .45), hg(cs, -.12), .45), ph2 = hg(cs, .15), t = t0 + jit * dt * .34, full = 0.;
  for (int i = 0; i < int(steps) * 3; i++) {               // long strides through clear air, short ones inside a cloud
    if (t > t1 || T < .012) break; float x = t * l, y = r0 + t * mu, r = sqrt(x * x + y * y), al = atan(x, y) * W / AX_R, hh = (r - W - ${LOW}.) / ${THICK}.; if (al > 2.9) break; vec3 d = axC * cos(al) + side * sin(al); float k = body(d, hh, t);
    if (k < .01) { if (full > 0.) { full -= 1.; t += dt * .34; } else t += dt; continue; } if (full <= 0.) { full = 3.; t -= dt * .66; continue; } full = 3.;
    float tau = 0., st1 = dt * .34; for (float j = 1.; j < 6.; j++) { float m = j * j * 8.; vec3 e = normalize(d + lamp * (m / AX_R)); float h2 = hh + m * max(dot(lamp, d), .12) / ${THICK}.; if (h2 > 1.) break; tau += body(e, h2, t) * (2. * j - 1.) * 8.; }
    float sg = .038, od = k * sg * st1, st = exp(-od); vec3 sun = lampC * (ph0 * exp(-sg * tau) + .5 * ph1 * exp(-sg * .32 * tau) + .25 * ph2 * exp(-sg * .1 * tau)) * (1. - .5 * exp(-k * 8. - tau * .05)) * 2.7, S = sun + mix(ambLo, ambHi, .3 + .7 * hh) * (.5 + .5 * (1. - k)) * 1.15;
    L += T * S * (1. - st); far += t * T * (1. - st); fw += T * (1. - st); T *= st; t += st1;
  }
  if (T < .012) T = 0.;
  if (fw > 0.) { float k = exp(-pow(far / fw / 5200., 1.6)); L = L * k + axSky(max(mu, .02), v) * (1. - k) * (1. - T); }
  vec4 now = vec4(L, T); if (keep > 0.) { vec3 p = normalize(v * (fw > 0. ? far / fw : 1600.) + moved); now = mix(now, texture(was, skyAt(p, wC, wE, wN)), keep); } gl_FragColor = now;
}`;

/* ---- What one sees when looking up ---- */
export const DOME = /* glsl */`
uniform sampler2D cloudA, cloudB; uniform float cloudMix, stars, space, discs; uniform vec3 aE, aN, aC, bE, bN, bC, sunSee, moonSee; uniform mat3 starTurn; ${FRAME}
float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 starsAt(vec3 v) { vec3 c = vec3(0.); for (int k = 0; k < 2; k++) { float g = k == 0 ? 46. : 97.; vec3 q = v * g, i = floor(q), f = q - i - .5; float a = h31(i + float(k) * 17.); if (a > .86) { vec3 o = (vec3(h31(i + 3.1), h31(i + 5.7), h31(i + 9.2)) - .5) * .6; float d = length(f - o), b = pow(fract(a * 91.7), 5.) + .06; b *= .75 + .25 * sin(axTime * (1. + 3. * fract(a * 37.)) + a * 90.); c += mix(vec3(1., .78, .6), vec3(.7, .84, 1.), fract(a * 53.)) * b * smoothstep(.11, .0, d) * (k == 0 ? 1.4 : .5); } }
  float band = exp(-pow(dot(v, normalize(vec3(.35, .55, .75))) * 3.1, 2.)); vec4 n = texture(axNoise, v * .9), m = texture(axNoise, v * 2.7 + .3); return c + mix(vec3(.5, .58, .95), vec3(.95, .72, .6), m.b * .5) * band * pow(n.r * .55 + m.r * .4 + m.g * .2, 3.2) * .075; }
// The cloud picture is coarser than the screen: read smoothly (a cubic curve from four looks), or one sees its dots.
vec4 cloudAt(sampler2D s, vec2 uv, bool fine) { if (!fine) return texture(s, uv); vec2 n = vec2(textureSize(s, 0)), p = uv * n - .5, f = fract(p); p -= f; vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = 2. / 3. - f * f * (1. - .5 * f), w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3, g0 = w0 + w1, g1 = w2 + w3, h0 = (p - .5 + w1 / g0) / n, h1 = (p + 1.5 + w3 / g1) / n; return (texture(s, h0) * g0.x + texture(s, vec2(h1.x, h0.y)) * g1.x) * g0.y + (texture(s, vec2(h0.x, h1.y)) * g0.x + texture(s, h1) * g1.x) * g1.y; }
vec3 domeAt(vec3 v, bool full) {
  float mu = axRise(dot(v, axC)); vec3 side = v - axC * dot(v, axC), c = axSky(mu, v) * mix(1., exp(-asin(clamp(mu, 0., 1.)) * 6.5), space);      // from far above only a rim of air is left
  if (full) {
    if (stars > .001) c += starsAt(starTurn * v) * stars * smoothstep(-.02, .22, mu + space);
    float s = dot(v, axSun), m = -s, hz = smoothstep(-.012, .004, mu + space); float ds = acos(clamp(s, -1., 1.)), dm = acos(clamp(m, -1., 1.));
    c += sunSee * discs * hz * (smoothstep(.0165, .0145, ds) * (1. - .45 * pow(ds / .0165, 2.)) * 210. + exp(-ds * 46.) * .9 + exp(-ds * 11.) * .09);
    if (dm < .3) { float k = smoothstep(.0305, .0292, dm); vec3 e = normalize(v + axSun * m), q = v * 13.; float cr = texture(axNoise, v * 7. + .1).g, big = texture(axNoise, v * 2.6 + .6).r; vec3 face = moonSee * (.62 + .5 * smoothstep(.35, .7, big)) * (.8 + .4 * cr); c = mix(c, c + face * 26., k * hz * discs) + moonSee * discs * hz * (exp(-dm * 30.) * .55 + exp(-dm * 9.) * .06); }
  }
  if (axCloud.x > 0. && mu > 0.) { vec3 cv = side / max(length(side), 1e-5) * sqrt(max(0., 1. - mu * mu)) + axC * mu; if (full) { vec3 q = axCloudR * v; cv += (texture(axNoise, q * 6.3).rgb - .5) * .006 + (texture(axNoise, q * 17. + .3).rgb - .5) * .0032; } vec4 a = cloudAt(cloudA, skyAt(cv, aC, aE, aN), full), b = cloudAt(cloudB, skyAt(cv, bC, bE, bN), full), k = mix(a, b, cloudMix); if (full) { float e = (texture(axNoise, axCloudR * v * 13.).b - .5) * 1.9 * k.a * (1. - k.a), n = clamp(k.a + e, 0., 1.); k.rgb *= (1. - n) / max(1. - k.a, .02); k.a = n; } float f = smoothstep(0., .035, mu) * (1. - space); c = mix(c, c * k.a + k.rgb, f); }
  return c;
}`;
const FACES = `vec3 faceDir(int f, vec2 u) { vec2 p = u * 2. - 1.; return normalize(f == 0 ? vec3(1., -p.y, -p.x) : f == 1 ? vec3(-1., -p.y, p.x) : f == 2 ? vec3(p.x, 1., p.y) : f == 3 ? vec3(p.x, -1., -p.y) : f == 4 ? vec3(p.x, -p.y, 1.) : vec3(-p.x, -p.y, -1.)); }`;

// What the air leaves of light from outside, for a place at height km and a direction so far up (for the light's own colour).
function through(km, mu, mie = 1) { const o = Rg + km, b = o * mu, d = -b + sqrt(max(0, b * b - o * o + Rt * Rt)), g = b * b - o * o + Rg * Rg; if (mu < 0 && g > 0) return [0, 0, 0]; let r = 0, g2 = 0, bl = 0; const n = 60; for (let i = 0; i < n; i++) { const t = (i + .5) / n * d, h = sqrt(o * o + t * t + 2 * o * t * mu) - Rg, ra = exp(-h / 8), mi = exp(-h / 1.2) * mie * .00444, oz = max(0, 1 - Math.abs(h - 25) / 15); r += (.005802 * ra + mi + .00065 * oz) * d / n; g2 += (.013558 * ra + mi + .001881 * oz) * d / n; bl += (.0331 * ra + mi + .000085 * oz) * d / n; } return [exp(-r), exp(-g2), exp(-bl)]; }

export class Sky {
  constructor(renderer, q) {
    this.r = renderer; this.q = q; this.sun = new T.Vector3(0, 1, 0); this.lamp = new T.Vector3(0, 1, 0); this.mie = 1.35; this.cover = .42; this.exposure = 1; this.want = 1; this.floor = new T.Color(.1, .13, .05); this.km = .5;
    this.t1 = target(256, 64); this.t2 = target(32, 32); this.t3 = target(160, 200); this.t3.texture.wrapS = this.t3.texture.wrapT = T.ClampToEdgeWrapping;
    const mie = { value: this.mie }, th = { value: this.t1.texture }, mn = { value: this.t2.texture };
    this.p1 = paint(THROUGH, { mieK: mie }); this.p2 = paint(MANY, { mieK: mie, through: th }); this.p3 = paint(VIEW, { mieK: mie, through: th, many: mn, sunUp: { value: 1 }, eyeKm: { value: .5 }, night: { value: new T.Color() }, nightLow: { value: new T.Color() }, power: { value: new T.Vector2(SUN, MOON) } });
    const n = q.clouds; this.pan = [0, 1, 2].map(() => ({ t: target(n, n), C: new T.Vector3(0, 1, 0), E: new T.Vector3(1, 0, 0), N: new T.Vector3(0, 0, 1) })); this.tile = 0; this.tiles = q.clouds > 700 ? 8 : 6;
    this.pc = paint(CLOUDS, { kE: { value: new T.Vector3() }, kN: { value: new T.Vector3() }, lamp: { value: this.lamp }, lampC: { value: new T.Color() }, eye: { value: 2 }, steps: { value: q.steps }, seed: { value: 0 }, amb: { value: 1 }, was: { value: null }, keep: { value: 0 }, jig: { value: new T.Vector2() }, moved: { value: new T.Vector3() }, wC: { value: new T.Vector3() }, wE: { value: new T.Vector3() }, wN: { value: new T.Vector3() } }); this.seen = 0;
    this.u = { cloudA: { value: this.pan[0].t.texture }, cloudB: { value: this.pan[1].t.texture }, cloudMix: { value: 0 }, stars: { value: 0 }, space: { value: 0 }, discs: { value: 1 }, sunSee: { value: new T.Color() }, moonSee: { value: new T.Color() }, starTurn: { value: new T.Matrix3() } }; for (const [k, i] of [['a', 0], ['b', 1]]) for (const c of 'CEN') this.u[k + c] = { value: this.pan[i][c].clone() };
    this.env = new T.WebGLCubeRenderTarget(q.sky > 1 ? 128 : 64, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, depthBuffer: false }); this.small = target(24, 4, { minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.lod = q.sky > 1 ? 5 : 4;
    this.pe = paint(`${GLSL.warp}${GLSL.light}${DOME}${FACES} uniform int face; uniform vec3 ground; void main() { vec3 v = faceDir(face, uv0); float mu = dot(v, axC); vec3 c = min(domeAt(normalize(v + axC * max(0., .01 - mu)), false), vec3(60.)), g = ground * (axAmbient(axC) + axSunC * max(dot(axC, axSun), 0.)) / 3.14159265; gl_FragColor = vec4(mix(c, mix(axSky(.02, v), g, smoothstep(0., -.25, mu)), smoothstep(.01, -.01, mu)), 1.); }`, { ...this.u, face: { value: 0 }, ground: { value: this.floor } });
    this.ps = paint(`${GLSL.warp}${GLSL.light}${FACES} uniform float lod; void main() { int f = int(gl_FragCoord.x) / 4; vec2 u = (vec2(mod(floor(gl_FragCoord.x), 4.), floor(gl_FragCoord.y)) + .5) / 4.; gl_FragColor = vec4(textureLod(axEnv, faceDir(f, u), lod).rgb, 1.); }`, { lod: { value: this.lod } });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 1, 3, -1, 1, -1, 3, 1]), 3));
    this.dome = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { ...this.u, back: { value: new T.Matrix4() } }, depthWrite: false, depthFunc: T.LessEqualDepth, vertexShader: 'uniform mat4 back; varying vec3 vd; void main() { vec4 a = back * vec4(position.xy, 1., 1.), b = back * vec4(position.xy, -1., 1.); vd = a.xyz / a.w - b.xyz / b.w; gl_Position = vec4(position.xy, 1., 1.); }', fragmentShader: `${GLSL.warp}${GLSL.light}${DOME} varying vec3 vd; void main() { vec3 v = normalize(vd), c = domeAt(v, true); if (axSea.x > 0. && dot(v, axC) < .02) c = axDeep(c, v, 4000., 0.); gl_FragColor = vec4(c, 1.); }` }));
    this.dome.frustumCulled = false; this.dome.renderOrder = 50; this.dome.name = 'sky'; this.dome.onBeforeRender = (r, s, cam) => { this.dome.material.uniforms.back.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); };
    U.axSkyV.value = this.t3.texture; U.axEnv.value = this.env.texture; this.sh = Array.from({ length: 9 }, () => new T.Vector3()); this.age = 1e9; this.first = true; this.lum = 5; this.lightning = 0;
  }
  /* The noise block is made away from the page; until it's there the sky is clear. */
  noise() { return this._noise ||= new Promise(done => { const w = new Worker('/web/app/planet/core/noisework.js', { type: 'module' }); w.onmessage = ({ data }) => { w.terminate(); for (const [k, d] of [['axNoise', data.noise], ['axWave', data.wave]]) { const t = new T.Data3DTexture(d, 64, 64, 64); t.format = T.RGBAFormat; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.generateMipmaps = true; t.needsUpdate = true; U[k].value = t; } done(); }; w.onerror = () => { w.terminate(); done(); }; }); }
  frameOf(p, c) { p.C.copy(c); p.E.set(Math.abs(c.y) < .9 ? 0 : 1, Math.abs(c.y) < .9 ? 1 : 0, 0); p.E.addScaledVector(c, -p.E.dot(c)).normalize(); p.N.crossVectors(c, p.E); }
  /* Where the sun is and what the weather's like, for someone at c. Call it every frame; it does the work bit by bit. */
  frame(dt, c, sun, up, o = {}) {
    const u = this.u, h = asin(clamp(sun.dot(c), -1, 1)), deg = h * 180 / PI; U.axSun.value.copy(sun); this.sun.copy(sun); const x = U.axSkyX.value.copy(sun).addScaledVector(c, -sun.dot(c)); if (x.lengthSq() < 1e-8) x.set(c.y, c.z, c.x).addScaledVector(c, -(c.x * c.y + c.y * c.z + c.z * c.x)); x.normalize();
    const day = step3(-7, 3, deg), space = step3(150, 620, up); this.day = day; this.deg = deg; u.space.value = space;
    // The light everything casts shadows from: the sun, or the moon once it's gone. Both are weak where they change over.
    const s = through(this.km, sin(h) + .012, this.mie), m = through(this.km, -sin(h) + .012, this.mie), sf = step3(-1.6, 1.2, deg), mf = step3(3.2, -3.5, deg) * (deg > 0 ? 0 : 1), storm = 1 - .82 * step3(.62, .95, o.cover ?? this.cover); const C = U.axSunC.value; this.lamp.copy(sun).multiplyScalar(deg > -1.4 ? 1 : -1);
    if (deg > -1.4) C.setRGB(s[0] * SUN * sf * storm, s[1] * SUN * sf * storm, s[2] * SUN * sf * storm); else C.setRGB(m[0] * MOON * .74 * mf * storm, m[1] * MOON * .9 * mf * storm, m[2] * MOON * 1.25 * mf * storm);
    u.sunSee.value.setRGB(s[0], s[1], s[2]).multiplyScalar(SUN * .16); u.moonSee.value.setRGB(.8, .92, 1.1).multiplyScalar(MOON * step3(8, -6, deg)); u.stars.value = max(.16 * step3(-3, -13, deg), .22 * space) * (1 - .6 * step3(.5, .9, this.cover)); u.starTurn.value.setFromMatrix4(_m.makeRotationZ(-Math.atan2(sun.x, -sun.y)));
    const night = this.p3.uniforms.night.value.setRGB(.0014, .0024, .0062), low = this.p3.uniforms.nightLow.value.setRGB(.0032, .0052, .0102); if (o.glow) { night.add(o.glow); low.add(o.glow); }
    this.age += dt; const turned = Math.abs(h - (this.drawn ?? 9)) > .0022;
    if (this.first) { run(this.r, this.p1, this.t1); run(this.r, this.p2, this.t2); }
    if (turned || this.first) { this.drawn = h; this.p3.uniforms.sunUp.value = h; run(this.r, this.p3, this.t3); }
    const cl = U.axCloud.value; this.cover = o.cover ?? this.cover; cl.set(this.cover > .02 ? this.cover * .7 + .1 : 0, day > .02 && this.cover > .02 ? .72 * step3(-1, 6, deg) : 0, LOW * .72, THICK);
    this.clouds(c, up, this.first); this.light(dt, c); this.first = false;
    // How the eye gets used to the light: mostly, not all the way, so that nights are nights.
    const l = v => v.x * .2126 + v.y * .7152 + v.z * .0722, lit = (C.r * .2126 + C.g * .7152 + C.b * .0722) * (.3 + .7 * Math.abs(sin(h))) + max(.004, l(_v.copy(this.sh[0]).addScaledVector(this.sh[1], c.y).addScaledVector(this.sh[2], c.z).addScaledVector(this.sh[3], c.x))); this.want = .72 * Math.pow(6 / lit, .74); this.exposure = this.lum === 5 || !(this.exposure > 0) ? this.want : lerp(this.exposure, this.want, damp(.7, dt)); this.lum = lit; U.axGlow.value = Math.pow(1 / this.exposure, .86) * 1.5;
  }
  clouds(c, up, all) {                                     // the next few tiles; when a picture is whole, the old one melts into it
    if (U.axCloud.value.x <= 0) return; const n = this.tiles * this.tiles, p = this.pan[2], q = this.pc.uniforms, t = p.t; const go = i => { const w = t.width / this.tiles, x = i % this.tiles, y = i / this.tiles | 0; t.scissorTest = true; t.scissor.set(Math.floor(x * w), Math.floor(y * w), Math.ceil(w), Math.ceil(w)); run(this.r, this.pc, t); };
    for (let k = all ? n : 1; k > 0; k--) {
      if (!this.tile) { this.frameOf(p, c); q.kE.value.copy(p.E); q.kN.value.copy(p.N); q.lampC.value.copy(U.axSunC.value).multiplyScalar(this.deg > -1.4 ? 1 : .2); q.amb.value = lerp(.22, 1, this.day); q.eye.value = min(up, LOW - 40); q.seed.value = Math.random(); const w = this.pan[1], far = w.C.angleTo(p.C) * R; q.was.value = w.t.texture; q.wC.value.copy(w.C); q.wE.value.copy(w.E); q.wN.value.copy(w.N); q.moved.value.subVectors(p.C, w.C).multiplyScalar(R); if (all && !this.again || far > 90) this.seen = 0; q.keep.value = this.seen ? Math.min(.72, this.seen / (this.seen + 1)) : 0; this.seen++; q.jig.value.set((Math.random() - .5) / p.t.width, (Math.random() - .5) / p.t.width); } const keep = _c.copy(U.axC.value); U.axC.value.copy(p.C); go(this.tile); U.axC.value.copy(keep); this.tile++;
      if (this.tile === n) { this.tile = 0; const [a, b, d] = this.pan; this.pan = [b, d, a]; for (const [s, i] of [['a', 0], ['b', 1]]) { const e = this.pan[i]; for (const v of 'CEN') this.u[s + v].value.copy(e[v]); this.u['cloud' + s.toUpperCase()].value = e.t.texture; } if (all) { this.u.cloudA.value = this.pan[1].t.texture; for (const v of 'CEN') this.u['a' + v].value.copy(this.pan[1][v]); } }
    }
    this.u.cloudMix.value = all ? 1 : this.tile / n;
  }
  light(dt, c) {                                           // sky and clouds as light: drawn into a small cube, summed up once it has been read back
    if (this.age < (this.first ? 0 : 1.1) && !this.first) { this.ease(dt); return; } this.age = 0; const was = U.axEnv.value; U.axEnv.value = _dark; for (let f = 0; f < 6; f++) { this.pe.uniforms.face.value = f; this.pe.uniformsNeedUpdate = true; run(this.r, this.pe, this.env, f); } U.axEnv.value = was; run(this.r, this.ps, this.small);
    if (this.first) { const px = new Uint16Array(24 * 4 * 4); this.r.readRenderTargetPixels(this.small, 0, 0, 24, 4, px); this.sum(px, true); } else if (!this.busy) { this.busy = true; const px = this._px ||= new Uint16Array(24 * 4 * 4); this.r.readRenderTargetPixelsAsync(this.small, 0, 0, 24, 4, px).then(() => this.sum(px)).catch(() => {}).finally(() => { this.busy = false; }); }
    this.ease(dt);
  }
  sum(px, now) {
    const a = this.sh; for (const v of a) v.set(0, 0, 0); const h = T.DataUtils.fromHalfFloat, B = [.282095 * PI, .488603 * 2 * PI / 3, 1.092548 * PI / 4, .315392 * PI / 4, .546274 * PI / 4];
    for (let f = 0; f < 6; f++) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const o = (j * 24 + f * 4 + i) * 4, u = (i + .5) / 2 - 1, v = (j + .5) / 2 - 1, k = 1 / sqrt(1 + u * u + v * v), w = .25 * k * k * k, [x, y, z] = [[1, -v, -u], [-1, -v, u], [u, 1, v], [u, -1, -v], [u, -v, 1], [-u, -v, -1]][f].map(n => n * k), L = _v.set(h(px[o]), h(px[o + 1]), h(px[o + 2])); if (!(L.x + L.y + L.z < 1e5)) continue;
      const Y = [.282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)]; for (let n = 0; n < 9; n++) a[n].addScaledVector(L, w * Y[n]); }
    [0, 1, 1, 1, 2, 2, 3, 2, 4].forEach((b, n) => a[n].multiplyScalar(B[b] * FILL)); if (now) a.forEach((v, n) => U.axSH.value[n].copy(v));
  }
  ease(dt) { const k = damp(1.6, dt); this.sh.forEach((v, n) => U.axSH.value[n].lerp(v, k)); }
  settle(c, sun, up, o) { this.first = true; this.age = 1e9; this.lum = 5; for (let i = 0; i < (this.passes || 2); i++) { this.first = true; this.tile = 0; this.again = i > 0; this.frame(0, c, sun, up, o); } this.again = false; this.lum = 5; this.frame(0, c, sun, up, o); this.lum = 4; }
  dispose() { for (const t of [this.t1, this.t2, this.t3, this.env, this.small, ...this.pan.map(p => p.t)]) t.dispose(); for (const m of [this.p1, this.p2, this.p3, this.pc, this.pe, this.ps, this.dome.material]) m.dispose(); this.dome.geometry.dispose(); }
}
const _m = new T.Matrix4(), _v = new T.Vector3(), _c = new T.Vector3(), _dark = U.axEnv.value;
