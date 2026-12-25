/* Axdio — The planet: faces, drawn in the shader so they're crisp at any distance and can do anything.
   Behind the lids sits a real ball, found by following the line of sight: the iris lies deeper than the cornea over it, the
   lid throws a soft shadow on it. The mouth opens into a hollow with teeth and a tongue. All in "face space" (who.js):
   metres from the head bone for a head of average size, x to their left, y up, z ahead. */

export const FACE = /* glsl */`
uniform vec4 uEyeA, uEyeB, uEyeC, uEyeD, uIris, uLook, uLids, uBrowA, uBrowB, uBrowC, uMouthA, uMouthB, uMouthC, uMouthD, uCheekA, uCheekB, uMarks; uniform vec3 uIrisC[4], uWhite, uLashC, uShade, uBrowK, uCheekK, uPaintK, uLipK; uniform vec4 uNoseA;
struct Face { vec3 c; float rough; vec3 n; float soft; float glint; vec3 glow; };
float fLine(vec2 p, vec2 a, vec2 b, out float t) { vec2 d = b - a; t = clamp(dot(p - a, d) / dot(d, d), 0., 1.); return length(p - a - d * t); }
float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fStar(vec2 p, float r) { float a = atan(p.x, p.y), k = 6.2831853 / 5.; a = abs(mod(a + k * .5, k) - k * .5); vec2 q = length(p) * vec2(sin(a), cos(a)) - vec2(0., r); vec2 e = vec2(sin(k * .5), cos(k * .5)) * r * .5 - vec2(0., r); q -= e * clamp(dot(q, e) / dot(e, e), 0., 1.); return length(q) * sign(q.x * e.y - q.y * e.x) * -1.; }
float fHeart(vec2 p, float r) { p /= r; p.y += .55; p.x = abs(p.x); float d = p.y + p.x > 1. ? length(p - vec2(.25, .75)) - .35355 : sqrt(min(dot(p - vec2(0., 1.), p - vec2(0., 1.)), dot(p - .5 * max(p.x + p.y, 0.), p - .5 * max(p.x + p.y, 0.)))) * sign(p.x - p.y); return d * r; }

// The nearest point of an ellipse (half widths r) to p, both in the first quarter: three rounds are plenty.
vec2 fOval(vec2 p, vec2 r) { vec2 t = vec2(.7071); float e = r.x * r.x - r.y * r.y; for (int i = 0; i < 3; i++) { vec2 v = e * t * t * t * vec2(1., -1.) / r, a = r * t - v, b = p - v; t = clamp((b * (length(a) / max(length(b), 1e-5)) + v) / r, 0., 1.); t /= max(length(t), 1e-5); } return r * t; }
// How far p is from the edge of a lid: an arc from corner to corner, h high in the middle.
float fLid(vec2 p, float A, float h) { vec2 q = vec2(abs(p.x), p.y * (h < 0. ? -1. : 1.)); return length(q - fOval(vec2(q.x, max(q.y, 0.)), vec2(A, max(abs(h), .025)))); }

/* One eye. q: the point on the skin, v: the way we look (from the eye outside to the point), s: 1 left, -1 right, px: metres a pixel covers. */
void fEye(vec3 q, vec3 v, float s, float px, mat3 toView, inout Face f) {
  vec3 d = q - vec3(s * uEyeA.x, uEyeA.yz), R = uEyeB.xyz; float ct = cos(uEyeA.w), st = sin(uEyeA.w) * s; vec3 l = vec3(d.x * ct - d.z * st, d.y, d.x * st + d.z * ct);
  if (l.z < 0. || abs(l.x) > R.x * 1.9 || abs(l.y) > R.y * 2.1) return;
  vec2 p = l.xy / R.xy; float o = p.x * s; p.y -= uEyeC.w * o; float aa = px / R.y, A = uEyeB.w, u = p.x / A, k = sqrt(max(1. - u * u, 0.));
  float shut = clamp(s > 0. ? uLook.z : uLook.w, 0., 1.), meet = uLids.z, hi = mix(uEyeC.x * (1. - uLids.x) + uLids.w * .12, meet, shut), lo = mix(-uEyeC.y + uLids.y, meet, shut);
  float dU = fLid(p, A, hi), dL = fLid(p, A, lo), in01 = abs(u) < 1. && p.y < hi * k && p.y > lo * k ? 1. : -1., m = min(dU, dL) * in01, open = smoothstep(-aa * .7, aa * .7, m) * smoothstep(.02, .07, hi - lo), above = smoothstep(-.1, .1, p.y - mix(lo, hi, .35) * k + (1. - k) * .12);
  /* the lids: a fold over them, a warm rim, a little colour */
  float top = uEyeC.x + .2, fold = fLid(p, A * 1.12, top), cr = smoothstep(.075 + aa, 0., fold) * smoothstep(.0, .35, p.y) * uEyeD.z * smoothstep(1.2, .75, abs(p.x)), near = smoothstep(.3, 0., -m) * step(m, 0.);
  f.c *= 1. - cr * vec3(.16, .26, .26); f.c = mix(f.c, f.c * uShade, uEyeD.w * smoothstep(-.02, .1, top * sqrt(max(1. - p.x * p.x / (A * A * 1.25), 0.)) - p.y) * above * step(m, 0.)); f.c *= mix(vec3(1.), vec3(.86, .7, .67), near * near);
  f.n = normalize(f.n + vec3(normalize(p + 1e-4) * near * (1. - near) * .9, 0.) - vec3(0., cr * .22, 0.));
  if (open > 0.) {
    /* the ball */
    vec3 dir = normalize(vec3(v.x * ct - v.z * st, v.y, v.x * st + v.z * ct) / R), org = l / R; org.y -= uEyeC.w * o; float b = dot(org, dir), h = b * b - dot(org, org) + 1.; vec3 hit = normalize(org + dir * max(-b - sqrt(max(h, 0.)), 0.));
    vec3 G = normalize(vec3(uLook.x * .5 - st * .8, uLook.y * .42, 1.)), X = normalize(vec3(G.z, 0., -G.x)), Y = cross(G, X); float si = uIris.x, co = dot(hit, G), rho = co > 0. ? length(hit - G * co) / si : 9.;
    float ball = smoothstep(1.25, .55, length(hit.xy * vec2(.95, .8))); vec3 c = uWhite * mix(vec3(.6, .52, .56), vec3(1.), ball); float ai = aa / si, sealed = smoothstep(1. + ai + .035, 1. - ai - .035, rho);
    if (sealed > 0.) {
      vec3 r = refract(dir, hit, .75); float t = (sqrt(1. - min(si * si, .92)) * .94 - co) / min(dot(r, G), -.2); vec3 w = hit + r * max(t, 0.); vec2 ir = vec2(dot(w, X), dot(w, Y)) / si; float ri = length(ir), an = atan(ir.y, ir.x);
      vec3 lit = s > 0. ? uIrisC[0] : uIrisC[2], dark = s > 0. ? uIrisC[1] : uIrisC[3]; float fine = smoothstep(.05, .012, ai);
      float fa = .5 + .5 * sin(an * 23. + 2.6 * sin(an * 7. + 1.) + ri * 2.), fb = .5 + .5 * sin(an * 47. - ri * 5. + 2.2 * sin(an * 11. + 2.)), fib = mix(.5, fa * .6 + fb * .4, fine);
      vec3 ic = mix(lit, dark, smoothstep(.3, .95, ri)); ic *= .66 + .7 * fib * smoothstep(1.05, .4, ri); ic += lit * .3 * exp(-pow((ri - uIris.y - .1) / .08, 2.)) * (1. - uIris.w);
      ic = mix(ic, dark * .16, smoothstep(.7, .98, ri) * .9); ic += (lit * lit * .8 + lit * .5) * smoothstep(.25, -.85, ir.y) * smoothstep(1., .55, ri) * smoothstep(uIris.y * .8, uIris.y * 1.5, ri + uIris.w); ic *= mix(1.1, .55, smoothstep(-.5, 1., ir.y));
      float pr = uIris.y, pd = ri - pr; if (uIris.z > .5 && uIris.z < 1.5) pd = length(ir * vec2(1. / max(pr * .55, .05), 1. / .86)) * .5 - .5; else if (uIris.z > 1.5 && uIris.z < 2.5) pd = length(ir * vec2(1. / .8, 1. / max(pr * .7, .05))) * .5 - .5; else if (uIris.z > 2.5 && uIris.z < 3.5) pd = fStar(ir, pr * 1.45); else if (uIris.z > 3.5) pd = fHeart(ir, pr * 2.4);
      ic = mix(dark * .035 + .002, ic, smoothstep(-ai - .02, ai + .02, pd)); c = mix(c, ic, sealed);
    }
    float sh = smoothstep(-.02, .62, hi * sqrt(max(1. - hit.x * hit.x / (A * A), 0.)) - hit.y + uEyeC.w * o); c *= mix(vec3(.34, .31, .4), vec3(1.), sh) * mix(vec3(.6, .5, .5), vec3(1.), smoothstep(0., .14, m));
    vec3 ne = hit; ne += (hit - G * co) * .5 * smoothstep(1.15, .85, rho); ne = normalize(ne / R); vec3 n = vec3(ne.x * ct + ne.z * st, ne.y, -ne.x * st + ne.z * ct), nv = normalize(toView * n);
    float g1 = smoothstep(-.012 - aa * .15, .012 + aa * .15, dot(nv, normalize(vec3(-.3, .44, .85))) - .974), g2 = smoothstep(-.006 - aa * .1, .006 + aa * .1, dot(nv, normalize(vec3(.3, -.4, .87))) - .9945);
    f.c = mix(f.c, c, open); f.n = normalize(mix(f.n, n, open)); f.rough = mix(f.rough, .34, open); f.soft *= 1. - open; f.glint = max(f.glint, open * max(g1, g2 * .4));
  }
  /* lashes: a line along the upper lid, thicker towards the outside, and a few long ones */
  float out01 = smoothstep(-.9, 1., o), thick = uEyeD.x * mix(.35, 1.1, out01) * (1. + shut * .3), L = smoothstep(thick + aa, thick - aa * .5, dU) * (1. - open) * mix(1., above, step(.02, hi - lo) * (1. - shut));
  if (uEyeD.y > .5) { vec2 w = vec2(o, p.y); float t; int n = uEyeD.y > 2.5 ? 5 : uEyeD.y > 1.5 ? 1 : 3; for (int i = 0; i < n; i++) { float a = n == 1 ? .97 : mix(.985, .5, float(i) / float(n - 1)); vec2 base = vec2(a * A, hi * sqrt(1. - a * a)), tip = base + (n == 1 ? vec2(.34, mix(.2, -.02, shut)) : normalize(vec2(a * .95, mix(.75 - a * .45, -.35, shut * step(meet, .2)))) * (.3 - float(i) * .025)); float x = fLine(w, base, tip, t), wd = mix(uEyeD.x * .75, .008, t); L = max(L, smoothstep(wd + aa, wd - aa, x)); } }
  L = max(L, smoothstep(uEyeD.x * .26 + aa, uEyeD.x * .26 - aa * .5, dL) * (1. - open) * .55 * (1. - shut)); f.c = mix(f.c, uLashC, L); f.rough = mix(f.rough, .5, L);
}

void fBrow(vec3 q, float px, inout Face f) {
  if (uBrowB.w <= 0.) return; float s = q.x > 0. ? 1. : -1., side = s > 0. ? uBrowC.z : uBrowC.w, x0 = uBrowA.x - uBrowA.z, x = abs(q.x), t = (x - x0) / (2. * uBrowA.z), tc = clamp(t, 0., 1.);
  float mid = uBrowA.y + uBrowB.x * (4. * tc * (1. - tc) - .5) + uBrowB.y * (tc - .5) + (uBrowC.x + side) * .034 + uBrowC.y * (1. - tc) * (1. - tc * .5) * .034, w = uBrowA.w * mix(1., uBrowB.z, tc * tc) * (.55 + .45 * smoothstep(0., .22, tc));
  float dx = (x - x0 - tc * 2. * uBrowA.z), dy = q.y - mid, dd = length(vec2(dx, dy)) - w; if (dd > px * 2. + .002) return;
  /* short hairs, leaning outwards, that thin out at the edges */
  float lean = x - dy * mix(.5, 2.2, tc), h1 = .5 + .5 * sin(lean * 2300. + 3. * sin(lean * 310. + dy * 90.)), h2 = fract(sin(floor(lean * 366.) * 91.7) * 437.5), fine = smoothstep(.0012, .0004, px), a = smoothstep(px * .7 + .0004, -px * .7 - .0010, dd + (.35 + h2 * .9 - h1 * .5) * .0019 * fine) * uBrowB.w;
  f.c = mix(f.c, uBrowK * mix(1., .72 + .5 * h1, fine), a * mix(.93, .8 + .2 * h1, fine)); f.n = normalize(f.n + vec3(0., dy / w * .2, 0.) * a); f.rough = mix(f.rough, .72, a); f.soft *= 1. - a * .6;
}

/* The mouth. uMouthA: where, how round the face is there; B: half width, line, kind (0 plain, 1 cat), lips; C: smile, open, purse, skew; D: teeth, tongue, wide, grin. */
void fMouth(vec3 q, vec3 v, float px, inout Face f) {
  vec3 d = q - uMouthA.xyz; float R = uMouthA.w; if (d.z < -.09 || abs(d.x) > .17 || abs(d.y) > .15) return; float x = atan(d.x, R + d.z) * R, y = d.y;
  float open = uMouthC.y, sm = uMouthC.x, pu = uMouthC.z, W = uMouthB.x * (1. + sm * .22 - pu * .58 + uMouthD.z * .4), u = x / W, uu = min(u * u, 1.), H = .062 * open * mix(1., .72, pu), kind = uMouthB.z;
  float c = sm * W * .5 * (uu - .5) + uMouthC.w * x, cat = kind * (1. - open * .5) * W * .3; c += cat * (abs(sin(min(abs(u), 1.) * 3.14159)) * -1. + .35); float sl = sm * u + uMouthC.w, k = sqrt(max(1. - uu, 0.)), kk = pow(k, .8);
  float top = c + H * mix(.16 + pu * .84, .4, max(0., -sm)) * kk + uMouthD.w * .012 * kk, bot = c - H * mix(1., .75, pu) * kk * (1. - .12 * uu) - uMouthD.w * .012 * kk, a = max(px, .0004);
  float gap = top - bot, m = abs(u) < 1. ? min(top - y, y - bot) / sqrt(1. + sl * sl) : -length(vec2((abs(u) - 1.) * W, y - c)), lw = uMouthB.y * (1. + .5 * smoothstep(.0, .3, sm) * smoothstep(.7, 1., abs(u)));
  float line = smoothstep(lw + a, lw - a, abs(m) < 9. ? (gap > lw * 2. ? abs(m) : -m) : 9.), inside = smoothstep(-a, a, m) * smoothstep(lw, lw * 3., gap);
  /* lips: a soft swelling round it, a shade under the lower one, dimples */
  float lip = uMouthB.w, up = y - top, dn = bot - y, lt = .0085 + lip * .006, inU = smoothstep(lt, lt * .3, up / max(k * 1.15, .08)) * step(0., up), inL = smoothstep(lt * 1.3, lt * .4, dn / max(k * 1.15, .08)) * step(0., dn), on = (inU + inL) * step(abs(u), 1.) ;
  f.c = mix(f.c, uLipK, on * lip); f.rough = mix(f.rough, .32, on * lip * .8); f.n = normalize(f.n + vec3(0., (inU * (.5 - up / lt) * -.5 + inL * (dn / lt - .55) * -.7) * (.35 + lip), 0.) * step(abs(u), 1.));
  f.c *= 1. - .16 * exp(-pow((dn - lt * 1.9) / .0065, 2.)) * smoothstep(1., .2, abs(u)); float dim = length(vec2((abs(u) - 1.09) * W, y - (sm * W * .25 + uMouthC.w * x)) * vec2(1., .55)); f.c *= 1. - .22 * smoothstep(.013, .002, dim) * smoothstep(.1, .7, sm);
  if (inside > 0.) {
    vec2 go = v.xy / max(-v.z, .25); vec2 a1 = vec2(x, y) + go * .007, a2 = vec2(x, y) + go * .02, a3 = vec2(x, y) + go * .045; float u1 = a1.x / W, k1 = sqrt(max(1. - u1 * u1, 0.));
    vec3 cv = mix(vec3(.16, .025, .035), vec3(.035, .004, .008), smoothstep(0., .03, min(top - a3.y, a3.y - bot))); float shine = .55;
    vec2 tg = vec2(a2.x / (W * .66), (a2.y - (bot + H * .06)) / (H * .56 + .003)); float td = length(tg) - 1.; float tm = smoothstep(.06, -.06, td) * uMouthD.y; vec3 tc = mix(vec3(.78, .2, .21), vec3(.93, .42, .4), smoothstep(.0, .9, tg.y + .3)) * (1. - .28 * exp(-tg.x * tg.x * 60.) * smoothstep(.9, 0., tg.y)); cv = mix(cv, tc, tm); shine = mix(shine, .28, tm);
    float th = uMouthD.x * .0155 + uMouthD.w * .03, tl = c + H * mix(.16 + pu * .84, .4, max(0., -sm)) * k1 + uMouthD.w * .012 * k1 - th * (1. - .3 * u1 * u1), tt = smoothstep(-a, a, a1.y - tl) * step(.001, th); float gapT = kind > .5 ? smoothstep(.0011 + a, .0011, abs(a1.x)) : uMouthD.w * .4 * smoothstep(.0009 + a, .0009, abs(mod(a1.x + .0075, .015) - .0075)); vec3 ivory = vec3(.93, .9, .82) * (1. - .5 * gapT) * mix(.6, 1., smoothstep(1., .5, abs(u1)));
    if (kind > .5) tt *= smoothstep(.0145 + a, .0145 - a, abs(a1.x)); cv = mix(cv, ivory, tt); shine = mix(shine, .16, tt);
    cv *= mix(.35, 1., smoothstep(0., .016, top - y)) * mix(.6, 1., smoothstep(0., .008, m)); f.c = mix(f.c, cv, inside); f.rough = mix(f.rough, shine, inside); f.soft *= 1. - inside;
  }
  vec3 ink = mix(f.c * vec3(.3, .16, .16), uLashC, .45); f.c = mix(f.c, ink, line * smoothstep(1.06, .9, abs(u)) * mix(1., .55, inside)); f.rough = mix(f.rough, .55, line);
  if (kind > .5) { float t, nose = fLine(vec2(d.x, q.y), vec2(0., uNoseA.y - .012), vec2(0., uMouthA.y + W * .1), t); f.c = mix(f.c, ink, smoothstep(lw * .8 + a, lw * .8 - a, nose)); }
}

/* Cheeks, freckles and paint. uMarks: freckles, paint, beard shade, unused. */
void fSkin(vec3 q, float px, inout Face f) {
  float s = q.x > 0. ? 1. : -1.; vec2 c = vec2(abs(q.x), q.y) - uCheekA.xy; float r = length(c * vec2(1., 1.22)) / uCheekA.z; f.c = mix(f.c, uCheekK * min(1., .08 + 1.7 * dot(f.c, vec3(.3, .5, .2))), (uCheekA.w + uCheekB.x * .35) * exp(-r * r * 1.6) * smoothstep(0., .06, q.z));
  if (uMarks.x > 0.) { vec2 g = vec2(q.x, q.y * 1.05) / .0125, i = floor(g), h = vec2(fHash(i), fHash(i + 7.3)); float on = step(fHash(i + 3.1), .5 * uMarks.x) * smoothstep(.085, .03, abs(q.y - uCheekA.y - .02)) * smoothstep(.2, .12, abs(q.x)), d = length(fract(g) - .3 - h * .4) * .0125, w = .0009 + .0011 * fHash(i + 1.7); f.c = mix(f.c, f.c * vec3(.62, .43, .33), on * smoothstep(w + px + .0005, w - px, d) * .8 * smoothstep(.0, .05, q.z)); }
  int m = int(uMarks.y + .5); if (m > 0) {
    vec2 k = vec2(abs(q.x), q.y) - uCheekA.xy; float d = 1., al = .92; vec3 col = uPaintK;
    if (m == 1) d = q.x > 0. ? fStar(k - vec2(.0, .012), .026) : 1.;
    else if (m == 2) d = q.x > 0. ? fHeart(k - vec2(.0, .012), .034) : 1.;
    else if (m == 3) d = max(abs(abs(k.y - .008) - .011) - .0055, abs(k.x + .005) - .035 + abs(k.y) * .3);
    else if (m == 4) { float t; d = min(min(fLine(k, vec2(-.045, .012), vec2(.03, .024), t), fLine(k, vec2(-.045, -.002), vec2(.034, -.002), t)), fLine(k, vec2(-.045, -.016), vec2(.03, -.028), t)) - .0028; }
    else if (m == 5) { d = q.x > 0. ? min(length((k - vec2(-.012, -.002)) * vec2(.8, 1.) ) - .0095, max(abs(k.x + .0035) - .0018, abs(k.y - .02) - .022)) : 1.; d = q.x > 0. ? min(d, length((k - vec2(.004, .036)) * vec2(.55, 1.)) - .0052) : d; }
    else if (m == 6) { float a = length(k - vec2(0., -.012)); if (q.x > 0. && k.y > -.012 && a < .04 && a > .016) { d = -.01; float h = (a - .016) / .024 * 5.; col = h < 1. ? vec3(.35, .2, .75) : h < 2. ? vec3(.08, .4, .85) : h < 3. ? vec3(.12, .65, .3) : h < 4. ? vec3(1., .72, .1) : vec3(.9, .13, .12); } }
    else if (m == 7) { vec2 z = vec2(abs(q.x) - .03, q.y - uCheekA.y - .015); d = max(abs(z.y - .012 * sin(q.x * 90.)) - .008, abs(q.x) - .19); }
    else if (m == 8) { d = min(length(k - vec2(-.03, .02)), min(length(k - vec2(0., .012)), length(k - vec2(.03, .018)))) - .0052; }
    else if (m == 9) { vec2 b = q.xy - vec2(uEyeA.x, uEyeA.y); d = q.x > 0. ? max(min(abs(b.x + b.y * .28) - .016, 1.), max(abs(b.y) - .12, -(abs(b.y) - .02))) : 1.; float zig = abs(fract(b.y * 11.) - .5) * .018; d = q.x > 0. ? abs(b.x + (b.y > 0. ? zig : -zig)) - .017 : 1.; d = max(d, abs(b.y) - .115); }
    f.c = mix(f.c, col, smoothstep(px, -px, d) * al * smoothstep(.0, .05, q.z)); f.rough = mix(f.rough, .5, smoothstep(px, -px, d));
  }
}
// The line between the halves of a beak, dark when it's open.
void fBeak(vec3 q, inout Face f) { float g = smoothstep(.0045 + uMouthC.y * .004, .001, abs(q.y - uMouthA.y - .001)) * smoothstep(.208, .225, q.z) * smoothstep(.055, .045, abs(q.x)); f.c = mix(f.c, mix(f.c * .45, vec3(.1, .015, .02), clamp(uMouthC.y * 6., 0., 1.)), g); }
void fAll(vec3 q, vec3 v, float px, mat3 toView, inout Face f) {
  if (q.z < -.02 || q.y < -.12) return; fSkin(q, px, f); if (uMouthB.x > 0.) fMouth(q, v, px, f); else fBeak(q, f); fBrow(q, px, f); fEye(q, v, 1., px, toView, f); fEye(q, v, -1., px, toView, f);
}`;

/* How the skin follows a face: cheeks go up with a smile, the chin down when the mouth opens. */
export const MOVE = /* glsl */`
uniform vec4 uMouthA, uMouthB, uMouthC, uCheekA, uCheekB, uLook, uEyeA;
vec3 fMove(vec3 q, vec3 n) {
  float s = q.x > 0. ? 1. : -1., front = smoothstep(.0, .12, q.z); vec2 c = vec2(abs(q.x), q.y) - uCheekA.xy + vec2(.02, -.012); float puff = exp(-dot(c, c) / .0042) * front;
  vec3 m = n * puff * (max(uMouthC.x, 0.) * .011 + uCheekB.y * .02) + vec3(0., puff * max(uMouthC.x, 0.) * .006, 0.);
  float jaw = smoothstep(uMouthA.y + .02, uMouthA.y - .055, q.y) * front * smoothstep(.16, .06, abs(q.x)); m.y -= jaw * uMouthC.y * .024; m.z -= jaw * uMouthC.y * .006;
  if (uMouthB.x <= 0.) m.y += (smoothstep(.0, -.005, q.y - uMouthA.y) * -.055 + smoothstep(.0, .012, q.y - uMouthA.y) * smoothstep(.06, .03, q.y - uMouthA.y) * .014) * uMouthC.y * smoothstep(.2, .29, q.z) * smoothstep(.06, .04, abs(q.x));          // a beak opens
  return m;
}`;
