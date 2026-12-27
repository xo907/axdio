/* Axdio — The planet: the great horn on the hill over Groove Town. First its shape, which the tool that builds it uses too (tools/planet/build/places/horn.mjs), then what lives in it:
   asleep it snores behind shut petals, its brass gone dull. wake() winds the crank; when it's awake (w.awake('horn')) the petals spring open, a wave of polish runs up the horn,
   the record turns, its petals move with the bass, every beat runs up the neck and out of the mouth as light, notes rise. breath(k): it breathes in with Bram, 0 to 1. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js'; import { hook, into } from '/web/app/planet/core/share.js'; import { stuff } from '/web/app/planet/core/stuff.js';
const { sin, cos, PI, min, max, hypot, atan2 } = Math, RAD = PI / 180;

/* ---- Its shape ---- In the place's own metres: x to its left hand, y up from the floor, z ahead. The horn is a line that rises from the cabinet, bends over and
   opens into the mouth. A point on it is told by s (metres along that line and on along the bell), a (round it: 0 on top, a quarter turn is its left side) and how far off its skin it lies. */
export const DECK = 5, NECK = 10.7, BEND = 5.2, OVER = 90 * RAD, END = NECK + BEND * OVER, PETALS = 7, TURN = -58 * RAD, MID = -2.2, DROOP = 1.15;       // the cabinet's top; how much of the neck is straight, how it bends, where the bell begins; the whole horn stands turned round its foot (at z MID), so that both the path and the town look into its mouth; how far its tip hangs asleep
const smooth = t => t * t * (3 - 2 * t), clamp = t => (t < 0 ? 0 : t > 1 ? 1 : t);
// The middle of the neck at s: [y, z] and which way it goes there [y, z].
export const line = s => { if (s < NECK) { const t = clamp(s / NECK); return [DECK + s, -2.2 - .7 * smooth(t), 1, 0]; } const b = (s - NECK) / BEND; return [DECK + NECK + BEND * sin(b), -2.9 + BEND * (1 - cos(b)), cos(b), sin(b)]; };
const THICK = [[0, 1.2], [1.7, 1], [4, 1], [8, 1.26], [10.7, 1.58], [14.5, 2.02], [END, 2.45]];
// How thick the neck is at s.
export const thick = s => { let i = 0; while (i < THICK.length - 2 && s > THICK[i + 1][0]) i++; const slope = j => j <= 0 || j >= THICK.length - 1 ? (THICK[min(j + 1, THICK.length - 1)][1] - THICK[max(j - 1, 0)][1]) / (THICK[min(j + 1, THICK.length - 1)][0] - THICK[max(j - 1, 0)][0]) : (THICK[j + 1][1] - THICK[j - 1][1]) / (THICK[j + 1][0] - THICK[j - 1][0]), [x0, y0] = THICK[i], [x1, y1] = THICK[i + 1], h = x1 - x0, t = clamp((s - x0) / h), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * slope(i + 1); };

/* The bell: its outline when it's wide open [metres ahead of the neck's end, how wide], and which way it runs when it's shut (BUD: [how far along, degrees off the horn's line]): all
   petals lean together to a bud whose tip stays a little open. SHAPE holds the outline for 17 steps from open to shut (rows) at 33 steps along it: ahead, wide, how much it's turned. */
const OPEN = [[0, 2.45], [3, 2.97], [5.6, 3.75], [7.6, 4.75], [9.1, 6], [10.1, 7.35], [10.75, 8.75], [10.95, 9.9], [10.6, 10.6]], BUD = [[.3, 20], [.4, 24], [.5, 14], [.6, -4], [.7, -23], [.8, -40], [.9, -47], [1, -34]];
export const COLS = 33, ROWS = 17;
export const { SHAPE, LONG } = (() => {
  const P = OPEN, n = P.length, at = t => { const i = min(n - 2, Math.floor(t)), f = t - i, p = j => P[clamp2(j, n)], c = k => { const [a, b, d, e] = [p(i - 1)[k], p(i)[k], p(i + 1)[k], p(i + 2)[k]]; return .5 * (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f * f * f); }; return [c(0), c(1)]; };
  const M = 800, pts = Array.from({ length: M + 1 }, (_, i) => at(i / M * (n - 1))), far = [0]; for (let i = 1; i <= M; i++) far.push(far[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const long = far[M], dir = u => { const s = u * long; let i = 1; while (i < M && far[i] < s) i++; const a = pts[max(0, i - 4)], b = pts[min(M, i + 3)]; return atan2(b[1] - a[1], b[0] - a[0]); }, sub = 24, steps = (COLS - 1) * sub, dirs = Array.from({ length: steps }, (_, i) => dir((i + .5) / steps));
  const bud = u => { let i = 0; while (i < BUD.length - 2 && u > BUD[i + 1][0]) i++; const [a, x] = BUD[i], [b, y] = BUD[i + 1]; return (x + (y - x) * clamp((u - a) / (b - a))) * RAD; };
  const out = new Float32Array(COLS * ROWS * 3); for (let j = 0; j < ROWS; j++) { let x = OPEN[0][0], r = OPEN[0][1], e0 = 0; for (let i = 0; i <= steps; i++) { const u = i / steps; if (i % sub === 0) out.set([x, r, e0], (j * COLS + i / sub) * 3); if (i < steps) { const l = long / steps; e0 = (dirs[i] - bud(u)) * smooth(clamp((u - .2) / .1)) * j / (ROWS - 1); const e = dirs[i] - e0; x += cos(e) * l; r += sin(e) * l; } } } return { SHAPE: out, LONG: long };
})();
function clamp2(j, n) { return j < 0 ? 0 : j >= n ? n - 1 : j; }
// The outline at u (0-1 along the bell) when it's k shut: [ahead, wide, turned]. The page's shader reads the same table the same way.
export const outline = (u, k) => { const x = clamp(u) * (COLS - 1), y = clamp(k) * (ROWS - 1), i = min(COLS - 2, Math.floor(x)), j = min(ROWS - 2, Math.floor(y)), f = x - i, g = y - j, o = (a, b, c) => SHAPE[(b * COLS + a) * 3 + c]; return [0, 1, 2].map(c => (o(i, j, c) * (1 - f) + o(i + 1, j, c) * f) * (1 - g) + (o(i, j + 1, c) * (1 - f) + o(i + 1, j + 1, c) * f) * g); };
// A point on the horn, in its own metres (before it's turned by TURN round its foot). shut: 1 asleep (as it's built), 0 awake.
export function on(s, a, off = 0, shut = 1) {
  if (s <= END) { const [y, z, ty, tz] = line(s), r = thick(s) + off, c = cos(a) * r; return [sin(a) * r, y + tz * c, z - ty * c]; }
  const u = (s - END) / LONG, k = shut, p = outline(u, k), b = .004, q0 = outline(u - b, k), q1 = outline(u + b, k), l = hypot(q1[0] - q0[0], q1[1] - q0[1]) || 1, tx = (q1[0] - q0[0]) / l, tr = (q1[1] - q0[1]) / l, x = p[0] - tr * off, r = p[1] + tx * off, c = cos(a) * r, [y, z, ty, tz] = line(END); return [sin(a) * r, y + ty * x + tz * c - DROOP * k * u * u, z + tz * x - ty * c];
}

/* ---- What lives in it ---- The horn's own corners carry a number (the last byte of `mat`): 4 the neck, 6 its inside, 3 the bell, 5 its inside; uv.y is how far along the horn they are.
   The shader finds the place's own metres again from where a corner is on the ball, moves it there and puts it back. */
const f1 = v => v.toFixed(5), MOVE = /* glsl */`
uniform highp sampler2D hnShape; uniform vec4 hnAt, hnNow, hnBulge; uniform float hnH; flat out float vHnKind; out float vHnS;
vec2 hnTurn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
float hnSwell(float s) { vec2 a = (s - hnBulge.xz) / 1.5; return hnNow.y + dot(hnBulge.yw, exp(-a * a)); }
void hnMove(inout vec3 p, inout vec3 n, float mark, float s) {
  vHnKind = mark; vHnS = s; if (mark < 2.5 || mark > 6.5) return; vec3 w = p * hnAt.w + hnAt.xyz; float l = length(w), side = length(w.xz), far = atan(side, w.y) * ${R.toFixed(1)}; vec3 q = vec3(w.x / side * far, l - hnH, w.z / side * far - (${f1(MID)})); const float C = ${f1(cos(TURN))}, S = ${f1(sin(TURN))};
  q.xz = vec2(C * q.x - S * q.z, S * q.x + C * q.z); q.z += ${f1(MID)}; n.xz = vec2(C * n.x - S * n.z, S * n.x + C * n.z);
  if (s <= ${f1(END)}) { float t = clamp(s / ${f1(NECK)}, 0., 1.), b = max(0., s - ${f1(NECK)}) / ${f1(BEND)}; vec3 m = vec3(0., ${f1(DECK)} + min(s, ${f1(NECK)}) + ${f1(BEND)} * sin(b), -2.2 - .7 * t * t * (3. - 2. * t) + ${f1(BEND)} * (1. - cos(b))), o = q - m; q = m + o * (1. + hnSwell(s) * smoothstep(0., 1.5, s)); }
  else { const vec3 E = vec3(0., ${f1(line(END)[0])}, ${f1(line(END)[1])}), A = vec3(0., ${f1(cos(OVER))}, ${f1(sin(OVER))}), N = vec3(0., ${f1(sin(OVER))}, ${f1(-cos(OVER))}); float u0 = clamp((s - ${f1(END)}) / ${f1(LONG)}, 0., 1.); vec3 o = q - E; o.y += ${f1(DROOP)} * u0 * u0; vec2 y = vec2(dot(o, A), 0.), d = vec2(o.x, dot(o, N)); y.y = length(d); d /= y.y;
    float u = (u0 * ${COLS - 1}. + .5) / ${COLS}., now = clamp(hnNow.x + hnNow.z * sin(atan(d.x, d.y) * 2. + hnNow.w), 0., 1.);
    vec3 a = texture(hnShape, vec2(u, ${f1((ROWS - .5) / ROWS)})).xyz, b = texture(hnShape, vec2(u, (now * ${ROWS - 1}. + .5) / ${ROWS}.)).xyz; float r = a.z - b.z; y = b.xy + hnTurn(y - a.xy, r); y.y *= 1. + hnSwell(s) * .5 * smoothstep(1., .6, u); q = E + A * y.x + (vec3(1., 0., 0.) * d.x + N * d.y) * y.y; q.y -= ${f1(DROOP)} * now * u0 * u0;
    vec3 c = vec3(1., 0., 0.) * d.x + N * d.y; vec2 m = vec2(dot(n, A), dot(n, c)), g = hnTurn(m, r); n = normalize(n + A * (g.x - m.x) + c * (g.y - m.y)); }
  q.z -= ${f1(MID)}; q.xz = vec2(C * q.x + S * q.z, C * q.z - S * q.x); q.z += ${f1(MID)}; n.xz = vec2(C * n.x + S * n.z, C * n.z - S * n.x);
  far = length(q.xz); float e = far / ${R.toFixed(1)}; w = vec3(q.x / far * sin(e), cos(e), q.z / far * sin(e)) * (q.y + hnH); p = (w - hnAt.xyz) / hnAt.w;
}`;
let shape = null; const table = () => { if (shape) return shape; const d = new Uint16Array(COLS * ROWS * 4); for (let i = 0; i < COLS * ROWS; i++) for (let c = 0; c < 3; c++) d[i * 4 + c] = T.DataUtils.toHalfFloat(SHAPE[i * 3 + c]); shape = new T.DataTexture(d, COLS, ROWS, T.RGBAFormat, T.HalfFloatType); shape.minFilter = shape.magFilter = T.LinearFilter; shape.needsUpdate = true; return shape; };
export default function live(w, p) {
  // One set of numbers for all of it; where a piece's middle is (hnAt) is its own.
  const H = { hnShape: { value: table() }, hnNow: { value: new T.Vector4(1, 0, 0, 0) }, hnBulge: { value: new T.Vector4(-9, 0, -9, 0) }, hnH: { value: R + p.h }, hnShine: { value: 0 }, hnRings: { value: new T.Vector4(-9, 0, -9, 0) }, hnGlow: { value: 0 }, hnC: { value: new T.Color('#ffb65c') } }, own = [], v = new T.Vector3(), u = new T.Vector3(), q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1);
  for (const m of p.pieces) if (m.c) { const o = m.position.clone().applyQuaternion(m.quaternion.clone().invert()), at = { value: new T.Vector4(o.x, o.y, o.z, m.c.s) }, more = s => { Object.assign(s.uniforms, H, { hnAt: at }); };
    m.material = stuff({ packed: true, fine: w.e.q.tex >= 1024 }, s => { more(s); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + MOVE, '#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 hnP = position; hnMove(hnP, objectNormal, floor(mat.w * 255. + .5), uv.y * 64.);', '#include <begin_vertex>', '#include <begin_vertex>\ntransformed = hnP;');
      s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nflat in float vHnKind; in float vHnS; uniform vec4 hnRings; uniform float hnShine, hnGlow; uniform vec3 hnC;', '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ bool its = vHnKind > 2.5 && vHnKind < 6.5; float s = its ? vHnS : 6., dull = smoothstep(-1.5, 1.5, s - hnShine), spots = texture(axNoise, vOP * .045 + .3).r; dull *= .62 + .38 * smoothstep(.3, .7, spots);
if (its && metalnessFactor > .3) { float enamel = smoothstep(.27, .4, diffuseColor.b / max(diffuseColor.g, .001)); metalnessFactor *= 1. - enamel * .9; roughnessFactor = mix(roughnessFactor, vHnKind > 4.5 ? .52 : .34, enamel); diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.3, .6, .1)) * vec3(1.25, .92, .78), dull * enamel * .34); }
if (metalnessFactor > .3) { diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.3, .6, .1)) * mix(vec3(1.12, .68, .33), vec3(.86, .62, .36), smoothstep(.55, .8, spots)), dull * .72); roughnessFactor = mix(roughnessFactor, .55, dull); metalnessFactor *= 1. - dull * .4; if (its) totalEmissiveRadiance += diffuseColor.rgb * hnC * axGlow * 1.6 * exp(-(s - hnShine) * (s - hnShine) * .7); }
if (vHnKind > 4.5 && its) { vec2 a = (s - hnRings.xz) / vec2(1.1); float deep = exp(-max(0., s - 11.) / 4.2); axOcc *= mix(.4, 1., smoothstep(12., 24., s)); totalEmissiveRadiance += (diffuseColor.rgb * .8 + .2) * hnC * axGlow * (hnGlow * deep * 1.5 + dot(hnRings.yw, exp(-a * a)) * .55); } }`); }, 'horn');
    m.customDepthMaterial = hook(new T.MeshDepthMaterial(), s => { more(s); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 mat;' + MOVE, '#include <begin_vertex>', '#include <begin_vertex>\n{ vec3 n = vec3(0., 1., 0.); hnMove(transformed, n, floor(mat.w * 255. + .5), uv.y * 64.); }'); }, 'horn dark'); own.push(m.material, m.customDepthMaterial); }
  const { crank, record, flag, spring, bellows, rod } = p.parts, real = (m, up = 0) => v.copy(m.d).multiplyScalar(R + m.h + up), turned = (o, axis, a) => o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, a)), { sin, exp, random, PI } = Math, GOLDS = ['#ffd98a', '#ffb65c', '#fff1cf', '#ff8f6b'], LEAVES = ['#b98a3e', '#8a9a4a', '#c9693a', '#a8763a'];
  let awake = !!w.awake?.('horn'), shut = awake ? .06 : 1, fast = 0, shine = awake ? 60 : -4, waking = -1, step = 0, breath = 0, held = 0, wind = 0, a = 0, spin = 0, spun = 0, puff = 0, spark = 0, ring = 0, lit = 0;
  // Something blown out of the mouth: n bits of a kind.
  const blow = (kind, n, colours, speed, size, fall, glow = 0) => { const m = p.marks.mouth; if (!m || !w.fx) return; for (let i = 0; i < n; i++) { u.copy(m.f).applyAxisAngle(m.d, (random() - .5) * 1.1).multiplyScalar(speed * (.5 + random())).addScaledVector(m.d, speed * (.15 + random() * .5)); real(m, (random() - .5) * 2.5).addScaledVector(m.f, random() * 4); w.fx.put(kind, v, u, size * (.6 + random() * .8), 2.4 + random() * 2.4, colours[random() * colours.length | 0], glow, fall); } };
  const beat = k => { const b = H.hnBulge.value, r = H.hnRings.value; ring ^= 1; if (ring) { b.x = -1; b.y = k * .075; r.x = 9; r.y = k; } else { b.z = -1; b.w = k * .075; r.z = 9; r.w = k; } };
  return {
    // Bram breathes in, and the horn with him.
    breath(k) { breath = k; held = w.time + 1.2; },
    // He blows: the crank flies round, everything shakes, dust and old leaves come out of the mouth. (The page says 'awake' a few seconds later.)
    wake() { waking = w.time; step = 0; },
    use(id) { if (id === 'crank') { wind = Math.min(9, wind + 4.5); beat(.6); w.sound?.play?.('creak', { at: p.d || p.marks.door.d, vol: .7 }); blow('puff', 3, ['#cbbfa6'], 3, .5, .1); w.fx?.dust?.(real(p.marks.door), 4); } },
    frame(dt) {
      const m = w.music || {}, t = w.time, is = !!w.awake?.('horn'), since = waking >= 0 ? t - waking : -1; if (is !== awake) { awake = is; if (is) { waking = -1; shine = Math.max(shine, -2); blow('leaf', 40, LEAVES, 9, .16, 1.2); blow('glow', 26, GOLDS, 11, .3, -.1, 1); blow('notes', 14, GOLDS, 7, .5, -.15, .9); w.view?.shake?.(.5); for (let i = 0; i < 2; i++) beat(1.4); } } if (since > 12) waking = -1;
      // How far shut: asleep it breathes, waking it shivers, awake it's open and the bass moves it (a spring, so it overshoots).
      if (t > held) breath += (0 - breath) * damp(1.2, dt); const rest = awake ? .08 - (m.bass || 0) * .08 : since >= 0 ? 1 - .3 * Math.min(1, since / 4.5) - .07 * Math.abs(sin(since * 11)) : .97 - .03 * sin(t * 1.15) - .26 * breath; fast += ((rest - shut) * (awake ? 26 : 34) - fast * (awake ? 5.2 : 9)) * Math.min(dt, .05); shut += fast * Math.min(dt, .05); if (shut < 0) { shut = 0; fast *= -.35; }
      const now = H.hnNow.value; now.x = shut; now.y = breath * .07 + (awake ? .012 * sin(t * 1.6) : .01 * sin(t * 1.15 + 2)); now.z = awake ? .035 + .05 * (m.energy || 0) : .012; now.w = t * (awake ? 1.7 : .5);
      // The wave of polish, the light in the throat, the rings on the beat.
      if (awake) shine = Math.min(60, shine + dt * 11); else shine += (-4 - shine) * damp(1, dt); H.hnShine.value = shine; const playing = awake && m.on; lit += ((awake ? .22 + .3 * (w.night || 0) + (m.kick || 0) * .8 : since >= 0 ? since * .1 : .1 * breath) - lit) * damp(9, dt); H.hnGlow.value = lit;
      if (m.colour && playing) H.hnC.value.lerp(m.colour, damp(.8, dt)); if (m.newBeat && playing) { beat(.55 + .6 * (m.kick || .5)); blow(random() < .5 ? 'note' : 'notes', 1 + 2 * (m.energy || 0) | 0, GOLDS, 5, .42, -.16, .8); } const b = H.hnBulge.value, r = H.hnRings.value, go = dt * 26; b.x += go; b.z += go; r.x += go; r.z += go;
      if (since >= 0 && since > step * .62 && step < 8) { step++; beat(.5 + step * .12); blow('puff', 5 + step, ['#b9a98c', '#cbbfa6'], 4 + step * .4, .9, .1); blow('leaf', 2 + step * 2, LEAVES, 5 + step * .5, .15, 1.4); w.view?.shake?.(.12); }
      // The crank and the record.
      wind = Math.max(0, wind - dt * (1.2 + wind * .25)); const want = since >= 0 ? 3 + since * 2.6 : awake ? .5 : wind * .9; spun += (Math.max(want, wind) - spun) * damp(3, dt); a = (a + spun * dt) % (PI * 2); if (crank) turned(crank, Z, a); if (spring) { turned(spring, Z, a); const z = .15 - .28 * cos(a), y = .28 * sin(a) - Math.sqrt(.8649 - z * z) + .92; if (rod) { turned(rod, X, Math.asin(z / .93)); rod.position.copy(rod.home.p).addScaledVector(p.d, y); } if (bellows) bellows.scale.y = 1 + y / .6; } const speed = playing ? 1 : since >= 0 ? since * .2 : wind > .1 ? .35 : 0; spin += speed * dt * 3.49 * .5; if (record) turned(record, Y, -spin % (PI * 2)); if (flag) turned(flag, Y, -.5 + sin(t * .7) * .3 + sin(t * 2.3) * .1);
      // The fire in the yard, the bees by day; only for whoever is there.
      if ((spark -= dt) <= 0 && w.fx) { spark = .22 + random() * .2; const f = p.marks.fire, b = p.marks.bees, near = m => m && w.me?.p && w.me.p.distanceTo(real(m)) < 45; if (near(f)) { u.copy(f.d).multiplyScalar(.7 + random() * .7); w.fx.put('glow', real(f, random() * .25), u, .1 + random() * .16, .5 + random() * .5, GOLDS[random() < .5 ? 1 : 3], 1, -.2); if (random() < .25) { u.copy(f.d).multiplyScalar(1); w.fx.put('spark', real(f, .3), u, .04, 1.4, GOLDS[0], 1, -.1); } } if ((w.night || 0) < .3 && near(b)) { u.set(random() - .5, random() - .5, random() - .5).multiplyScalar(1.6); real(b, random() * .7).addScaledVector(b.f, (random() - .5) * 2.4); w.fx.put('dot', v, u, .035, 1.6, random() < .5 ? '#3a2a16' : '#e6b23c', 0, 0); } }
      if ((puff -= dt) <= 0) { puff = awake ? .7 : 1.4; const far = w.me?.p ? w.me.p.distanceTo(real(p.marks.keeper || p)) : 0; if (far < 120 && w.fx) { if (p.marks.smoke) w.fx.smoke(real(p.marks.smoke), .2 + random() * .1, w.night > .5 ? '#8f93a0' : '#cfc8bc'); if (!awake && sin(t * 1.15) > .3) blow('leaf', 1, LEAVES, 1.6, .16, .25); } }
    },
    gone() { for (const o of own) o.dispose(); },
  };
}
