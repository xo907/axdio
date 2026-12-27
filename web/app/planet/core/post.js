/* Axdio — The planet: from what the camera saw to the screen: soft shade in corners (GTAO), a glow round bright things,
   the tone curve, a touch of sharpness, and fine grain so skies have no steps. Works at any inner resolution: with less than
   the screen's the picture is enlarged with a sharp filter. */
import * as T from '/web/app/planet/lib/three.js';
import { TONE } from '/web/app/planet/core/tone.js';
import { paint, run, target } from '/web/app/planet/core/pass.js';
const DEPTH = `uniform highp sampler2D depth; uniform vec4 lens; uniform vec2 full; // near, far, half width and height of the view at 1 m; pixels
// Where pixel i is, seen from the eye: always the middle of a pixel, or flat ground would shade itself.
vec3 spot(ivec2 i) { i = clamp(i, ivec2(0), ivec2(full) - 1); float d = texelFetch(depth, i, 0).r * 2. - 1., z = 2. * lens.x * lens.y / (lens.y + lens.x - d * (lens.y - lens.x)); return vec3(((vec2(i) + .5) / full * 2. - 1.) * lens.zw * z, -z); }`;
const AO = `${DEPTH} uniform float reach;
void main() {
  ivec2 at = clamp(ivec2(gl_FragCoord.xy) * 2, ivec2(2), ivec2(full) - 3); vec3 P = spot(at); float z = -P.z; if (z > 260.) { gl_FragColor = vec4(1., z, 0., 1.); return; } vec3 l = spot(at - ivec2(1, 0)), r = spot(at + ivec2(1, 0)), b = spot(at - ivec2(0, 1)), t = spot(at + ivec2(0, 1));
  vec3 dx = abs(r.z - P.z) < abs(l.z - P.z) ? r - P : P - l, dy = abs(t.z - P.z) < abs(b.z - P.z) ? t - P : P - b, N = normalize(cross(dx, dy)), V = normalize(-P); float size = reach * (1. + z * .035), rad = min(size / (lens.w * z) * .5, .16), n1 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), n2 = fract(n1 * 7.31 + .37), sum = 0.; vec2 asp = vec2(lens.w / lens.z, 1.);
  for (int i = 0; i < 2; i++) {
    float ph = (float(i) + n1) * 1.5707963; vec2 w = vec2(cos(ph), sin(ph)); vec3 d = vec3(w, 0.), o = d - dot(d, V) * V, ax = normalize(cross(d, V)), pn = N - ax * dot(N, ax); float pl = length(pn), cn = clamp(dot(pn, V) / max(pl, 1e-4), 0., 1.), n = sign(dot(o, pn)) * acos(cn), lo0 = cos(n + 1.5707963), lo1 = cos(n - 1.5707963), h0 = lo0, h1 = lo1;
    for (int j = 0; j < 4; j++) { float s = (float(j) + n2) / 4.; s = s * s + .012; ivec2 u = ivec2(round(w * asp * rad * s * full)); ivec2 p = at + u, q = at - u, e = ivec2(full); vec3 a = spot(p) - P, c = spot(q) - P; float la = length(a), lc = length(c); if (p.x > 0 && p.y > 0 && p.x < e.x && p.y < e.y) h0 = max(h0, mix(lo0, dot(a / la, V), clamp(1.6 - la / size * 1.6, 0., 1.))); if (q.x > 0 && q.y > 0 && q.x < e.x && q.y < e.y) h1 = max(h1, mix(lo1, dot(c / lc, V), clamp(1.6 - lc / size * 1.6, 0., 1.))); }
    float a0 = -acos(clamp(h1, -1., 1.)), a1 = acos(clamp(h0, -1., 1.)); sum += pl * ((cn + 2. * a0 * sin(n) - cos(2. * a0 - n)) + (cn + 2. * a1 * sin(n) - cos(2. * a1 - n))) * .25;
  }
  gl_FragColor = vec4(clamp(sum * .5, 0., 1.), z, 0., 1.);
}`;
const SOFT = `uniform sampler2D ao; uniform vec2 px; void main() { vec2 c = texture(ao, uv0).rg; float s = 0., w = 0.; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 t = texture(ao, uv0 + (vec2(x, y) + .5) * px).rg; float k = exp(-abs(t.y - c.y) / (c.y * .03 + .02)); s += t.x * k; w += k; } gl_FragColor = vec4(s / max(w, 1e-3), c.y, 0., 1.); }`;
const DOWN = `uniform sampler2D map; uniform vec2 px; uniform float first; vec3 g(float x, float y) { vec3 c = texture(map, uv0 + vec2(x, y) * px).rgb; return all(lessThan(c, vec3(6e4))) ? max(c, vec3(0.)) : vec3(0.); } float k(vec3 c) { return 1. / (1. + max(c.r, max(c.g, c.b)) * first); }
void main() { vec3 a = g(-1., -1.) , b = g(1., -1.), c = g(-1., 1.), d = g(1., 1.), e = g(0., 0.), f = g(-2., 0.), h = g(2., 0.), i = g(0., -2.), j = g(0., 2.), l = g(-2., -2.), m = g(2., -2.), n = g(-2., 2.), o = g(2., 2.);
  vec3 A = (a + b + c + d) * .25, B = (l + i + f + e) * .25, C = (i + m + e + h) * .25, D = (f + e + n + j) * .25, E = (e + h + j + o) * .25; float wa = .5 * k(A), wb = .125 * k(B), wc = .125 * k(C), wd = .125 * k(D), we = .125 * k(E); gl_FragColor = vec4(min((A * wa + B * wb + C * wc + D * wd + E * we) / (wa + wb + wc + wd + we), vec3(4e3)), 1.); }`;
const UP = `uniform sampler2D map, fine; uniform vec2 px; uniform float mixIn; void main() { vec3 s = texture(map, uv0).rgb * 4.; for (int i = 0; i < 4; i++) { float a = i < 2 ? -1. : 1., b = (i & 1) == 0 ? -1. : 1.; s += texture(map, uv0 + vec2(a, b) * px).rgb + 2. * texture(map, uv0 + (i < 2 ? vec2(b, 0.) : vec2(0., b)) * px).rgb; } gl_FragColor = vec4(mix(texture(fine, uv0).rgb, s / 16., mixIn), 1.); }`;
// Eyes: how bright the middle of the picture is on the whole, and from that how far they open (in stops), slowly. Kept in one pixel.
const EYES = `uniform sampler2D map, was; uniform float exposure, up, down, most, aim; void main() { float s = 0., w = 0.; for (int y = 0; y < 9; y++) for (int x = 0; x < 16; x++) { vec2 q = (vec2(x, y) + .5) / vec2(16., 9.); vec3 c = texture(map, q).rgb; float l = dot(c, vec3(.2126, .7152, .0722)) * exposure; if (!(l >= 0. && l < 1e4)) continue; float k = exp(-dot(q - vec2(.5, .42), q - vec2(.5, .42)) * 5.) / (1. + l * 1.6); s += log2(l + .003) * k; w += k; }
  float mean = s / max(w, 1e-3), want = clamp((aim - mean) * .55, -.45, most), old = texelFetch(was, ivec2(0), 0).r; if (!(abs(old) < 9.)) old = want; gl_FragColor = vec4(mix(old, want, want > old ? up : down), mean, 0., 1.); }`;
const LAST = `${TONE} uniform sampler2D map, ao, glow, eyes; uniform vec2 px, screen; uniform float exposure, shade, bloom, sharp, warm, grey, fade, time; uniform vec3 tint;
vec3 at(vec2 u) { vec3 c = texture(map, u).rgb; return all(lessThan(c, vec3(6e4))) ? c : vec3(0.); }      // what isn't a number stays out
vec3 cubic(vec2 u) { vec2 p = u / px, c = floor(p - .5) + .5, f = p - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), s = w1 + w2, o = w2 / s; vec2 a = (c - 1.) * px, b = (c + o) * px, d = (c + 2.) * px;
  vec3 r = at(vec2(b.x, a.y)) * s.x * w0.y + at(vec2(a.x, b.y)) * w0.x * s.y + at(b) * s.x * s.y + at(vec2(d.x, b.y)) * w3.x * s.y + at(vec2(b.x, d.y)) * s.x * w3.y; return max(r / (s.x * w0.y + w0.x * s.y + s.x * s.y + w3.x * s.y + s.x * w3.y), 0.); }
void main() {
  vec3 c = screen.x > 1.01 ? cubic(uv0) : at(uv0); float a = shade > 0. ? texture(ao, uv0).r : 1.; c *= mix(1., mix(a, 1., .12), shade); if (bloom > 0.) c = mix(c, texture(glow, uv0).rgb, bloom); float expo = exposure * exp2(texelFetch(eyes, ivec2(0), 0).r); c *= expo * tint; vec3 o = axTone(c);
  if (sharp > 0.) { vec3 n = axTone(at(uv0 + vec2(0., px.y)) * expo * tint), s = axTone(at(uv0 - vec2(0., px.y)) * expo * tint), e = axTone(at(uv0 + vec2(px.x, 0.)) * expo * tint), w = axTone(at(uv0 - vec2(px.x, 0.)) * expo * tint), lo = min(min(n, s), min(e, w)), hi = max(max(n, s), max(e, w)); vec3 k = sqrt(clamp(min(min(lo, o), 1. - max(hi, o)) / max(max(hi, o), 1e-3), 0., 1.)) * -sharp; o = clamp((o + (n + s + e + w) * k) / (1. + 4. * k), min(lo, o) * .8, max(hi, o) * 1.1 + .01); }
  float l = dot(o, vec3(.2126, .7152, .0722)); o = mix(vec3(l), o, grey); vec2 q = uv0 - .5; o *= 1. - dot(q, q) * .2; o *= fade; o = mix(o * 12.92, 1.055 * pow(max(o, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, o)); o += (fract(52.9829189 * fract(dot(gl_FragCoord.xy + mod(time, 8.) * 5.588, vec2(.06711056, .00583715)))) - .5) / 255.; gl_FragColor = vec4(o, 1.);
}`;
export class Post {
  constructor(renderer, q) {
    this.r = renderer; this.q = q; const v = () => ({ value: null }), n2 = () => ({ value: new T.Vector2() }); this.w = this.h = 0;
    this.ao = paint(AO, { depth: v(), lens: { value: new T.Vector4() }, full: n2(), reach: { value: .55 } }); this.soft = paint(SOFT, { ao: v(), px: n2() }); this.down = paint(DOWN, { map: v(), px: n2(), first: { value: 1 } }); this.upp = paint(UP, { map: v(), fine: v(), px: n2(), mixIn: { value: .6 } });
    this.eyes = paint(EYES, { map: v(), was: v(), most: { value: 1 }, aim: { value: -2 }, exposure: { value: 1 }, up: { value: 1 }, down: { value: 1 } }); this.e1 = target(1, 1, { minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.e2 = target(1, 1, { minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.then = 0;
    this.last = paint(LAST, { map: v(), ao: v(), glow: v(), eyes: v(), px: n2(), screen: n2(), exposure: { value: 1 }, shade: { value: 0 }, bloom: { value: 0 }, sharp: { value: .16 }, warm: { value: 0 }, grey: { value: 1.1 }, fade: { value: 1 }, time: { value: 0 }, tint: { value: new T.Color(1, 1, 1) } });
  }
  size(w, h) {                                             // inner size in pixels
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (w === this.w && h === this.h) return; this.free(); this.w = w; this.h = h; const q = this.q;
    this.hdr = new T.WebGLRenderTarget(w, h, { samples: q.msaa, type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: true }); this.hdr.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); this.hdr.depthTexture.minFilter = this.hdr.depthTexture.magFilter = T.NearestFilter;
    if (q.ao) { const a = w >> 1, b = h >> 1; this.a1 = target(a, b, { format: T.RGFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter }); this.a2 = target(a, b, { format: T.RGFormat }); }
    if (q.bloom) { this.chain = []; for (let i = 0, a = w, b = h; i < 6 && b > 12; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.chain.push([target(a, b), target(a, b)]); } }
  }
  /* After the scene was drawn into this.hdr. */
  show(cam, exposure, o = {}) {
    const { r, q } = this, L = this.last.uniforms; L.map.value = this.hdr.texture; L.px.value.set(1 / this.w, 1 / this.h); r.getDrawingBufferSize(_s); L.screen.value.set(_s.x / this.w, _s.y / this.h);
    if (q.ao) { const u = this.ao.uniforms, t = Math.tan(cam.fov * Math.PI / 360) / cam.zoom; u.depth.value = this.hdr.depthTexture; u.lens.value.set(cam.near, cam.far, t * cam.aspect, t); u.full.value.set(this.w, this.h); run(r, this.ao, this.a1); this.soft.uniforms.ao.value = this.a1.texture; this.soft.uniforms.px.value.set(1 / this.a1.width, 1 / this.a1.height); run(r, this.soft, this.a2); L.ao.value = this.a2.texture; }
    if (q.bloom) { let from = this.hdr.texture, w = this.w, h = this.h; const d = this.down.uniforms, u = this.upp.uniforms, c = this.chain; c.forEach(([t], i) => { d.map.value = from; d.px.value.set(1 / w, 1 / h); d.first.value = i ? 0 : 1; run(r, this.down, t); from = t.texture; w = t.width; h = t.height; }); for (let i = c.length - 2; i >= 0; i--) { u.map.value = from; u.fine.value = c[i][0].texture; u.px.value.set(1 / c[i + 1][0].width, 1 / c[i + 1][0].height); run(r, this.upp, c[i][1]); from = c[i][1].texture; } L.glow.value = from; }
    { const e = this.eyes.uniforms, now = performance.now(), dt = o.first || !this.then ? 9 : Math.min(.2, (now - this.then) / 1000); this.then = now; e.map.value = q.bloom ? this.chain[Math.min(2, this.chain.length - 1)][0].texture : this.hdr.texture; e.was.value = this.e1.texture; e.exposure.value = exposure; const night = Math.min(1, Math.max(0, Math.log2(exposure) / 4)); e.most.value = 1.1 - .9 * night; e.aim.value = -2 - night; e.up.value = 1 - Math.exp(-dt * 1.3); e.down.value = 1 - Math.exp(-dt * 2.6); run(r, this.eyes, this.e2); [this.e1, this.e2] = [this.e2, this.e1]; L.eyes.value = this.e1.texture; }
    L.exposure.value = exposure; L.shade.value = q.ao ? o.shade ?? .85 : 0; L.bloom.value = q.bloom ? o.bloom ?? .055 : 0; L.fade.value = o.fade ?? 1; L.time.value = (L.time.value + 1) % 8; L.sharp.value = o.sharp ?? .14; run(r, this.last, o.to || null);
  }
  free() { this.hdr?.depthTexture?.dispose(); for (const t of [this.hdr, this.a1, this.a2, ...(this.chain || []).flat()]) t?.dispose(); this.hdr = this.a1 = this.a2 = this.chain = null; }
  dispose() { this.free(); this.e1.dispose(); this.e2.dispose(); for (const m of [this.ao, this.soft, this.down, this.upp, this.eyes, this.last]) m.dispose(); }
}
const _s = new T.Vector2();
