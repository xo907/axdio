// "The way home": the landscape behind the update screen (update.html), painted live by one shader.
// The camera comes down out of a night sky, over misty hills, to a small house whose windows light up one by one,
// and the night turns to morning. `home` (0 to 1) is how far along the way it is; everything else follows from it.
//   const scene = createScene(canvas);  scene.home = .4;  scene.light = 1 (walk into the light);  scene.wish() (a shooting star)
// Without WebGL2, or where a processor would have to do a graphics card's work, it returns null and the page keeps its
// plain sky (update.css).
const VERT = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 R; uniform float T, H, L, S, E;   // size, time, home, light, seconds since a wish, a seed for it

float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h1(i), h1(i + 1.), f); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.03 + 17.3; a *= .5; } return s; }
float ridge(float x) { return n1(x) * .55 + n1(x * 2.1 + 5.) * .27 + n1(x * 4.3 + 11.) * .12 + n1(x * 9.1 + 3.) * .06; }
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }

// Hues of the hour: night, the blue before dawn, dawn.
vec3 hour(vec3 night, vec3 blue, vec3 dawn, float d) { return d < .5 ? mix(night, blue, smoothstep(0., 1., d * 2.)) : mix(blue, dawn, smoothstep(0., 1., d * 2. - 1.)); }

vec3 sky(vec2 p, float d, vec2 sun) {
  float y = clamp(p.y + .32, 0., 1.4);
  vec3 low = hour(vec3(.045, .095, .135), vec3(.20, .22, .36), vec3(1.0, .66, .43), d);
  vec3 mid = hour(vec3(.020, .042, .080), vec3(.085, .115, .25), vec3(.62, .43, .52), d);
  vec3 top = hour(vec3(.008, .013, .032), vec3(.030, .045, .12), vec3(.16, .20, .39), d);
  vec3 c = mix(low, mid, smoothstep(.0, .36, y));
  c = mix(c, top, smoothstep(.22, 1.05, y));
  float s = length((p - sun) * vec2(.72, 1.25));
  c += vec3(1., .52, .24) * exp(-s * 3.4) * .55 * smoothstep(.45, 1., d);
  c += vec3(1., .80, .55) * exp(-s * 11.) * .60 * smoothstep(.62, 1., d);
  return c;
}

float stars(vec2 p, float scale, float keep) {
  vec2 g = p * scale, id = floor(g), f = fract(g) - .5;
  float r = h2(id);
  if (r > keep) return 0.;
  vec2 at = (vec2(h2(id + 3.1), h2(id + 7.7)) - .5) * .7;
  float size = mix(.018, .055, pow(h2(id + 1.3), 5.));
  float tw = .62 + .38 * sin(T * (.5 + 1.7 * h2(id + 9.)) + r * 400.);
  return smoothstep(size, 0., length(f - at)) * tw;
}

// Curtains of light: a slow curve, soft below and drawn out above, with fine rays running through it.
vec3 aurora(vec2 p) {
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float k = float(i), t = T * (.022 + .008 * k);
    float x = p.x * (.75 + .22 * k) + k * 3.7;
    float curve = .20 + .15 * k + .26 * (n1(x * 1.15 + t * 2.) - .5) + .10 * (n1(x * 2.9 - t * 3.) - .5);
    float dy = p.y - curve;
    float body = dy > 0. ? exp(-dy * (4.6 - k)) : exp(dy * 26.);
    float rays = .45 + .55 * n1(x * 19. + 2.5 * n1(x * 2.7 + t * 5.) + t * 9.) * (.6 + .4 * n1(x * 47. - t * 14.));
    float span = smoothstep(.05, .55, n1(x * .85 - t * 1.6 + 2.));
    vec3 tint = mix(vec3(.10, .95, .44), vec3(.12, .55, .72), clamp(dy * 2.6 + .12 * k, 0., 1.));
    tint = mix(tint, vec3(.44, .24, .74), clamp(dy * 2.4 - .62, 0., .75));
    c += tint * body * rays * span * (.74 - .15 * k);
  }
  return c;
}

// A tree standing at q = 0, h tall: a slender spruce, its branches ragged and no two alike.
float pine(vec2 q, float h, float lean, float id, float px) {
  q.x -= lean * q.y * q.y / h;
  float y = q.y / h;
  if (y < -.08 || y > 1.04 || abs(q.x) > h * .24) return 0.;
  float side = q.x < 0. ? 3. : 8.;
  float rag = n1(y * 26. + id * 17. + side) * .46 + n1(y * 61. + id * 9. + side) * .30 + .24 * (1. - fract(y * 13. + id));
  float w = h * (.150 + .045 * h1(id + 6.)) * pow(max(1. - y, 0.), .88) * (.42 + .78 * rag) * smoothstep(-.02, .10, y) + h * .010 * step(y, 1.);
  return smoothstep(px, -px, abs(q.x) - w) * smoothstep(1.03, .99, y);
}

void main() {
  vec2 p = (gl_FragCoord.xy - .5 * R) / R.y;
  float wide = min(R.x / R.y, 2.2);
  float come = smoothstep(0., .72, H);                     // coming down and in
  float d = min(smoothstep(.38, 1.10, H) * 1.06, 1.);                         // the hour
  p += vec2(sin(T * .11), cos(T * .083)) * .0022;           // the camera breathes
  float tilt = mix(.60, 0., 1. - pow(1. - come, 2.2));
  float zoom = mix(.86, 1.34, smoothstep(.08, 1., H)) * (1. + L * L * 2.6);

  vec2 home = vec2(wide * .235, -.205);                     // where the house stands on the screen
  vec2 sun = home + vec2(-.10, .115 - tilt * .3);

  vec2 sp = p + vec2(0., tilt * .55);
  vec3 c = sky(sp, d, sun);
  float night = 1. - smoothstep(.18, .78, d);
  vec2 st = p * mat2(.9986, -.0523, .0523, .9986) + vec2(T * .0007, tilt * .38);
  float up = smoothstep(-.22, .25, sp.y);
  float tw = stars(st, 26., .30) + .75 * stars(st + 4., 47., .26) + .4 * stars(st + 9., 80., .30);
  c += vec3(.86, .93, 1.) * tw * up * night * 1.25;
  float along = dot(sp, vec2(.80, .60)), off = dot(sp - vec2(.10 * wide, .16), vec2(-.60, .80));     // the Milky Way
  float way = exp(-off * off * 26.) * (.35 + .9 * fbm(vec2(along * 3.1, off * 7.) + 2.)) * (1. - .75 * smoothstep(.45, .8, fbm(vec2(along * 4.7 + 9., off * 13.))));
  c += (vec3(.105, .130, .205) * way + vec3(.10, .055, .09) * way * way) * up * night * .95;
  c += vec3(.8, .9, 1.) * way * up * night * .9 * stars(st + 13., 120., .42);
  vec2 bg = floor(st * 7.), bf = fract(st * 7.) - .5; float br = h2(bg + 21.);                          // a few bright ones
  if (br < .13) {
    float bl = length(bf - (vec2(h2(bg + 2.), h2(bg + 5.)) - .5) * .6);
    c += mix(vec3(.72, .86, 1.), vec3(1., .86, .70), h2(bg + 8.)) * (exp(-bl * 95.) * 1.3 + exp(-bl * 17.) * .085) * (.8 + .2 * sin(T * 1.3 + br * 90.)) * up * night * smoothstep(.5, .3, max(abs(bf.x), abs(bf.y)));
  }
  c += aurora(sp - vec2(0., .02)) * (1. - smoothstep(.10, .72, d)) * mix(1., .82, come);

  // A wish: a shooting star, now and then.
  if (S < 1.6) {
    float k = S / 1.15;
    vec2 a = vec2(mix(-.45, .15, h1(E)) * wide, .43 - .10 * h1(E + 2.)), dir = normalize(vec2(.92, -.30 - .16 * h1(E + 5.)));
    vec2 hd = a + dir * k * .62, v = p - hd;
    float al = dot(v, -dir), ac = abs(dot(v, vec2(-dir.y, dir.x)));
    float tr = smoothstep(.24, 0., al) * step(0., al) * smoothstep(.0016 + .0012 * (1. - al), 0., ac);
    c += vec3(.85, 1., .93) * (tr + .9 * exp(-length(v) * 420.)) * sin(3.14159 * clamp(k, 0., 1.)) * (night * .8 + .2);
  }

  // Thin cloud, lit from under as the sun comes.
  float cl = smoothstep(.50, .92, fbm(vec2(sp.x * 1.5 - T * .006, sp.y * 6.5 + 3.)));
  c = mix(c, hour(vec3(.05, .08, .12), vec3(.22, .22, .36), vec3(1., .69, .55), d), cl * smoothstep(-.12, .2, sp.y) * smoothstep(.75, .25, sp.y) * mix(.16, .50, d));

  // ---------- The hills, far to near ----------
  vec3 haze = hour(vec3(.050, .110, .145), vec3(.23, .25, .39), vec3(.98, .68, .50), d);
  vec3 dark = hour(vec3(.006, .013, .020), vec3(.022, .030, .062), vec3(.082, .056, .105), d);
  vec3 mauve = hour(vec3(.022, .050, .070), vec3(.105, .120, .225), vec3(.56, .335, .425), d);          // between the two
  float glowAmt = smoothstep(.16, .5, H);
  vec3 warm = vec3(1., .63, .27);
  vec2 q0 = vec2(9.); float houseScale = .0;
  for (int i = 0; i < 6; i++) {
    float k = float(i) / 5.;                                // 0 far, 1 near
    float z = mix(1., zoom, .20 + .95 * k);
    vec2 u = (p - home) / z;                                // zooming in on the house
    u.y += tilt * (.62 + .75 * k) / z;
    float freq = mix(2.1, .95, k), amp = mix(.17, .10, k);
    float base = mix(.125, -.175, pow(k, .86));
    float x = u.x * freq + float(i) * 7.31 + 1.7;
    float y = base + amp * (ridge(x) - .5);
    if (i == 4) {                                           // the house's hill: a gentle rise, level where it stands
      float near = exp(-u.x * u.x * 9.);
      y = mix(base + .7 * amp * (ridge(x) - .5) - .035 * u.x * u.x, .0, near) - .004 * n1(u.x * 90.) ;
    }
    if (i == 5) y = -.135 + .10 * (ridge(x * 1.2) - .5) - .10 * exp(-u.x * u.x * 5.);
    float px = .9 / (R.y * z);
    vec3 hill = k < .45 ? mix(mix(haze, mauve, .22), mauve, k / .45) : mix(mauve, dark, pow((k - .45) / .55, .72));
    float under = max(y - u.y, 0.);
    hill = mix(hill, mix(haze, mauve, k), (1. - k) * .62 * smoothstep(.0, .15, under));                    // mist settles in the valleys
    hill += haze * .10 * exp(-under * 90.) * (1. - k * .5);                                 // a rim of light
    hill += vec3(1., .50, .22) * .30 * exp(-under * 34.) * exp(-abs(u.x + .10) * 3.) * smoothstep(.55, 1., d) * (1. - k * .55);

    // The woods along the nearer hills: thickets and clearings, small and tall together
    float tree = 0.;
    if (i >= 2) {
      float n = i == 2 ? 120. : i == 3 ? 74. : i == 4 ? 44. : 25.;
      for (int j = -2; j <= 2; j++) {
        float id = floor(u.x * n) + float(j), r = h1(id + float(i) * 31.);
        float tx = (id + .5 + (r - .5) * 1.1) / n;
        float wood = n1(tx * (i == 5 ? 2.6 : 4.2) + float(i) * 3.7);
        if (i == 4) wood -= .9 * smoothstep(.25, .13, abs(tx + .02));
        if (i == 5) wood += .34 * smoothstep(.42, .95, abs(tx + .22)) - .25 * smoothstep(.30, .05, abs(tx + .02));
        float grow = smoothstep(.44, .74, wood) * step(h1(id * 3.3 + 1.), .86);
        if (grow <= .0) continue;
        float tyx = tx * freq + float(i) * 7.31 + 1.7, ty;
        if (i == 4) ty = mix(base + .7 * amp * (ridge(tyx) - .5) - .035 * tx * tx, 0., exp(-tx * tx * 9.)) - .006;
        else if (i == 5) ty = -.135 + .10 * (ridge(tyx * 1.2) - .5) - .10 * exp(-tx * tx * 5.) - .010;
        else ty = base + amp * (ridge(tyx) - .5) - .003;
        float th = (i == 2 ? .017 : i == 3 ? .034 : i == 4 ? .074 : .200) * mix(.42, 1.18, h1(id * 1.7 + 4.)) * mix(.55, 1.12, grow);
        tree = max(tree, pine(u - vec2(tx, ty), th, .016 * sin(T * (.5 + .3 * r) + id * 1.3), id + float(i) * 13., px));
      }
    }

    if (i == 4) {                                           // ---------- The house ----------
      vec2 q = u / .070;
      float e = px / .070;
      // light it throws on the air and the ground
      float gl = glowAmt * mix(1., .52, smoothstep(.6, 1., d));
      c += warm * gl * .34 * exp(-length(q - vec2(0., .55)) * 1.05);
      float roof = max((abs(q.x) * 1.02 + q.y - 1.83) * .70, .80 - q.y);
      float body = box(q - vec2(0., .42), vec2(.82, .50));
      float gable = max((abs(q.x) * 1.02 + q.y - 1.68) * .70, .8 - q.y);
      float chim = min(box(q - vec2(.47, 1.50), vec2(.082, .33)), box(q - vec2(.47, 1.82), vec2(.108, .028)));
      float solid = min(min(body, gable), min(roof, chim));
      // smoke
      vec2 m = q - vec2(.47, 1.86);
      if (m.y > 0. && m.y < 5.) {
        float sway = .32 * m.y * (n1(m.y * .7 - T * .22) - .35) + .10 * m.y;
        float w = .06 + .15 * m.y;
        float a = exp(-pow((m.x - sway) / w, 2.)) * (.45 + .55 * fbm(vec2(m.x * 2.2, m.y * 1.6 - T * .5))) * exp(-m.y * .55) * smoothstep(0., .25, m.y);
        c = mix(c, mix(haze * 1.5 + .05, vec3(1., .82, .70), d * .8), a * .46 * glowAmt);
      }
      vec3 wall = mix(dark * 1.5 + vec3(.012, .012, .014), vec3(.20, .135, .135), d * .75);
      vec3 hc = wall * (1. - .16 * smoothstep(.25, .75, abs(fract(q.y * 9.) - .5) * 2.));            // boards
      hc = mix(hc, dark * .85, smoothstep(e, -e, min(max(roof, -gable), chim)));               // the roof's edge, the chimney
      hc += vec3(1., .55, .30) * .28 * smoothstep(.55, 1., d) * smoothstep(-.07, 0., roof) * step(roof, 0.) * step(q.x, .0) * step(.86, q.y);
      // windows, one by one
      float on0 = smoothstep(.22, .27, H), on1 = smoothstep(.40, .45, H), on2 = smoothstep(.58, .63, H), on3 = smoothstep(.74, .80, H);
      float fl = .94 + .06 * n1(T * 2.3);
      vec2 w0 = abs(q - vec2(-.49, .47)), w1 = abs(q - vec2(.49, .47));
      float f0 = smoothstep(e, -e, box(w0, vec2(.135, .175))) * (1. - .75 * smoothstep(e * 1.4, 0., min(w0.x, w0.y) - .012));
      float f1 = smoothstep(e, -e, box(w1, vec2(.135, .175))) * (1. - .75 * smoothstep(e * 1.4, 0., min(w1.x, w1.y) - .012));
      float door = smoothstep(e, -e, min(box(q - vec2(0., .22), vec2(.125, .28)), length(q - vec2(0., .50)) - .125));
      float attic = smoothstep(e, -e, length(q - vec2(0., 1.13)) - .120);
      vec3 lamp = vec3(1., .74, .38) * (1.05 + .35 * smoothstep(.7, .2, q.y)) * fl;
      hc = mix(hc, mix(dark * .7, lamp, on0), f0);
      hc = mix(hc, mix(dark * .7, lamp, on1), f1);
      hc = mix(hc, mix(dark * .7, vec3(.16, .95, .43) * 1.05, on2), attic);                   // Axdio's own window
      hc = mix(hc, mix(dark * .6, vec3(1., .82, .52) * 1.18, max(on3, L)), door);
      // its light on the grass
      float lawn = exp(-pow(u.x / (.030 + under * .85), 2.)) * exp(-under * 22.) * max(on3, L);
      float pool = exp(-pow(u.x / .115, 2.)) * exp(-under * 46.) * (on0 + on1) * .5;
      hill += warm * (lawn * .85 + pool * .34) * mix(1., .6, d);
      c = mix(c, hc, smoothstep(e, -e, solid));
      c += vec3(.12, .95, .42) * .16 * on2 * exp(-length(q - vec2(0., 1.13)) * 4.0);
      c += warm * .20 * (on0 * exp(-length(q - vec2(-.49, .47)) * 3.2) + on1 * exp(-length(q - vec2(.49, .47)) * 3.2));
      q0 = q;
    }
    float a = max(smoothstep(px, -px, u.y - y), tree);
    if (tree > .0 && u.y > y) hill = i == 2 ? mix(mauve, dark, .16) : i == 3 ? mix(mauve, dark, .50) : dark * (i == 4 ? 1.25 : .9);
    c = mix(c, hill, a);

    // Mist drifting between this hill and the next
    float bank = exp(-pow((u.y - (y - .055 - .05 * k)) / (.050 + .030 * k), 2.));
    float mist = bank * smoothstep(.28, .82, fbm(vec2(u.x * 2.3 + T * (.010 + .010 * k) + float(i) * 5., u.y * 5. - T * .006)));
    c = mix(c, haze * 1.12 + warm * .05 * glowAmt * exp(-abs(u.x) * 6.) * k, mist * mix(.62, .30, k) * (i == 5 ? .5 : 1.));
  }

  // Fireflies in the grass, on their way in too
  for (int i = 0; i < 12; i++) {
    float f = float(i), s = h1(f + 2.);
    vec2 at = home + vec2((h1(f) - .5) * 1.05, -.03 - .20 * h1(f + 7.));
    at += vec2(sin(T * (.13 + .10 * s) + f * 2.1) * .055, sin(T * (.21 + .11 * s) + f) * .026) - vec2(0., tilt * 1.3);
    float b = pow(max(0., sin(T * (.45 + .5 * s) + f * 1.9)), 3.);
    float r = length(p - at);
    c += mix(vec3(.45, 1., .52), vec3(1., .85, .45), s) * b * (exp(-r * 520.) * .95 + exp(-r * 95.) * .10) * smoothstep(.30, .52, H) * (1. - smoothstep(.72, .98, d));
  }

  // Walking into the light
  if (L > 0.) {
    float r = length((p - home - vec2(0., .02)) * vec2(1., .86));
    float open = L * L * 2.6;
    float up = smoothstep(0., .25, L), core = exp(-r * r / (open * open * .16 + .0006)) * up, halo = exp(-r / (open * .42 + .012)) * up;
    c = 1. - (1. - min(c, 1.)) * (1. - vec3(1., .56, .28) * halo * .85);                      // light over light, never a disc
    c = 1. - (1. - c) * (1. - vec3(1., .93, .80) * core);
  }

  c *= 1. - .30 * dot(p / vec2(wide, 1.), p / vec2(wide, 1.)) * (1. - L);
  c = c / (1. + max(c - .82, 0.) * .72);                                                    // highlights roll off, like film
  c = pow(max(c, 0.), vec3(.94));
  c = mix(c, vec3(1., .965, .895), smoothstep(.58, 1., L));
  c += (h2(gl_FragCoord.xy + fract(T) * 61.) - .5) * .022;                                  // grain; it also keeps the sky from banding
  o = vec4(c, 1.);
}`;

function createScene(canvas, { still = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram();
  try {
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  } catch (e) { console.error('scene: ' + e.message); return null; }
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(['R', 'T', 'H', 'L', 'S', 'E'].map(n => [n, gl.getUniformLocation(pr, n)]));

  const me = { home: 0, light: 0, scale: Math.min(1.5, window.devicePixelRatio || 1), onframe: null };
  let cur = 0, vel = 0, light = 0, wishAt = -9, seed = 1, t = 40, last = 0, raf = 0, slow = 0, seen = 0;
  const size = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth * me.scale)), h = Math.max(1, Math.round(canvas.clientHeight * me.scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  };
  const draw = () => {
    size();
    gl.uniform2f(u.R, canvas.width, canvas.height); gl.uniform1f(u.T, t); gl.uniform1f(u.H, cur); gl.uniform1f(u.L, light);
    gl.uniform1f(u.S, t - wishAt); gl.uniform1f(u.E, seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const frame = ms => {
    raf = requestAnimationFrame(frame);
    const gap = last ? (ms - last) / 1000 : .016, dt = Math.min(.05, gap);
    // Still: for people who prefer less motion, the picture only changes with the progress.
    if (still && Math.abs(me.home - cur) < .002 && light === me.light && seen > 2) { last = ms; return; }
    last = ms; seen++;
    if (!still) t += dt;
    // A heavy, critically damped camera: it never jumps, however the download goes.
    const k = .55; vel += (k * k * (me.home - cur) - 2 * k * vel) * dt; cur += vel * dt;
    if (still) { cur = me.home; vel = 0; light = me.light; }
    light += Math.sign(me.light - light) * Math.min(Math.abs(me.light - light), dt / 2.2);
    // A slow graphics card gets a coarser picture instead of a stuttering one.
    if (seen > 20) { slow = gap > .030 ? slow + 1 : Math.max(0, slow - .5); if (slow > 24 && me.scale > .45) { me.scale = Math.max(.45, me.scale * .75); slow = 0; } }
    draw();
    if (me.onframe) me.onframe(cur);
  };
  me.start = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
  me.stop = () => { cancelAnimationFrame(raf); raf = 0; };
  me.jump = (home, l) => { me.home = cur = home; vel = 0; if (l != null) me.light = light = l; };
  me.wish = () => { if (!still) { wishAt = t; seed = Math.random() * 90; } };
  me.paint = (time, home, l = 0, s = 9) => { t = time; cur = home; light = l; wishAt = t - s; draw(); };   // one frame, for tests
  me.error = () => gl.getError();
  return me;
}
