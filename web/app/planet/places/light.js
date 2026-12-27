/* Axdio — The planet: the Organ Light, a lighthouse with a crown of organ pipes, on a rock in the bay. First its shape, which the tool that builds it uses too
   (tools/planet/build/places/light.mjs), then what lives in it. */
const { sin, cos, PI, min, max, abs } = Math, TAU = PI * 2, RAD = PI / 180;

/* ---- Its shape ---- In the place's own metres: x to its left hand, y up from the rock, z ahead (the harbour). Angles go from the front to its left hand. */
export const SEA = -7.5, CROWN = 12, CHEST = 13.25, GALLERY = 32.4, FOCUS = 35.7, COUNT = 28;       // the sea; the floor inside the crown, what the pipes stand on, the floor round the lantern, its light; how many pipes
const WALL = [[-1, 5.1], [0, 4.75], [1.2, 4.42], [6, 4.02], [12, 3.62], [20, 3.24], [27, 2.96], [31, 2.86], [40, 2.8]];
const curve = (P, x) => { let i = 0; while (i < P.length - 2 && x > P[i + 1][0]) i++; const m = j => (j <= 0 || j >= P.length - 1 ? 0 : (P[j + 1][1] - P[j - 1][1]) / (P[j + 1][0] - P[j - 1][0])), [x0, y0] = P[i], [x1, y1] = P[i + 1], h = x1 - x0, t = min(1, max(0, (x - x0) / h)), a = t * t, b = a * t; return (2 * b - 3 * a + 1) * y0 + (b - 2 * a + t) * h * m(i) + (3 * a - 2 * b) * y1 + (b - a) * h * m(i + 1); };
// How thick the tower is at y.
export const wall = y => curve(WALL, y);
/* The pipes of the crown: a (where round the tower), r (how far from its middle its toe is: so that all their fronts are in line), lean (outwards), long, thick, foot (how long its cone is), group. Tuned like a scale, each a step longer than the one before:
   on both sides one row climbs from the front, where one sees the tower over it, to the tall ones at the sides (group 0, copper), another from there to the back (group 1, tin). */
export const LEAN = 7 * RAD, PIPES = Array.from({ length: COUNT }, (_, i) => { const j = min(i, COUNT - i), group = j > 8 ? 1 : 0, long = group ? 8.8 * 1.118 ** (j - 9) : 6.8 * 1.128 ** j, thick = .46 + .29 * ((long - 6.8) / 11) ** .8; return { a: i / COUNT * TAU, r: 6.75 + .75 - thick, lean: LEAN, long, thick, foot: long / 8, group }; });
// A point on pipe p, s metres up along it.
export const along = (p, s) => { const r = p.r + sin(p.lean) * s; return [sin(p.a) * r, CHEST + cos(p.lean) * s, cos(p.a) * r]; };
// Where the three lost stops belong: on the console's board, in its own metres (its middle stands 5.75 m ahead of the tower's).
export const STOPS = [[-.52, 1.92, .15], [0, 2.02, .14], [.52, 1.92, .15]];

/* ---- What lives in it ---- Asleep the sea still works the bellows, and now and then a pipe wheezes. wake() lets the wind in; awake (w.awake('light')) a wave of polish climbs the pipes, they
   jump and shine with the music, notes rise out of them, and the light goes round, one turn in eight bars. fit(i): the stop i (1 to 3) is back in the console; play(): a chord.
   The pipes' corners carry a 2 in mat.z and their own number in mat.w: the shader lifts each along itself and lets it glow. */
import * as T from '/web/app/planet/lib/three.js'; import { R, damp } from '/web/app/planet/core/math.js'; import { hook, into, U } from '/web/app/planet/core/share.js'; import { stuff } from '/web/app/planet/core/stuff.js';
const MOVE = /* glsl */`
uniform float lpNow[${COUNT}]; uniform vec4 lpAt; flat out float vLp; out float vLpY;
void lpMove(inout vec3 p, vec4 m) { vLp = -1.; vLpY = 0.; if (abs(m.z * 255. - 2.) > .5) return; int i = int(m.w * 255. + .5); float a = float(i) * ${(TAU / COUNT).toFixed(6)}, k = lpNow[clamp(i, 0, ${COUNT - 1})]; vLp = k; vLpY = length(p * lpAt.w + lpAt.xyz) - ${R.toFixed(1)};
  p += vec3(sin(a) * ${sin(LEAN).toFixed(5)}, ${cos(LEAN).toFixed(5)}, cos(a) * ${sin(LEAN).toFixed(5)}) * k * .42 / lpAt.w; }`;
// One of the two beams: a long soft cone, bright along its middle, drawn over what's there.
const BEAM = 150, cone = s => { const g = new T.CylinderGeometry(9.5, .75, BEAM, 28, 30, true); g.translate(0, BEAM / 2, 0); g.rotateX(s * PI / 2); return g; };
const glow = () => new T.ShaderMaterial({ uniforms: Object.assign({ tint: { value: new T.Color('#ffdf9c') }, on: { value: 0 } }, U), transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, vertexShader: `#include <common>
varying vec3 vN, vP; varying float vS; void main() { vS = abs(position.z) / ${BEAM.toFixed(1)}; vN = mat3(viewMatrix) * mat3(modelMatrix) * normal; vec3 transformed = position;
#include <project_vertex>
vP = mvPosition.xyz; }`, fragmentShader: `#include <common>
uniform vec3 tint; uniform float on, axGlow; varying vec3 vN, vP; varying float vS; void main() { float f = abs(dot(normalize(vN), normalize(vP))), start = smoothstep(1., 14., length(vP)); gl_FragColor = vec4(tint * on * axGlow * start * pow(f, 2.2) * pow(1. - vS, 1.7) * (.22 + 1.1 * exp(-vS * 9.)), 1.); }` });

export default function live(w, p) {
  const now = new Float32Array(COUNT), want = new Float32Array(COUNT), H = { lpNow: { value: now }, lpShine: { value: 0 }, lpC: { value: new T.Color('#ffb65c') } }, own = [], v = new T.Vector3(), u = new T.Vector3(), q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1), GOLDS = ['#ffd98a', '#fff1cf', '#8fe3d6', '#ff9f86'];
  for (const m of p.pieces) if (m.c) { const o = m.position.clone().applyQuaternion(m.quaternion.clone().invert()), at = { value: new T.Vector4(o.x, o.y, o.z, m.c.s) }, more = s => { Object.assign(s.uniforms, H, { lpAt: at }); };
    m.material = stuff({ packed: true, fine: w.e.q.tex >= 1024 }, s => { more(s); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\n' + MOVE, '#include <begin_vertex>', '#include <begin_vertex>\nlpMove(transformed, mat);');
      s.fragmentShader = into(s.fragmentShader, '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nflat in float vLp; in float vLpY; uniform float lpShine; uniform vec3 lpC;', '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vLp > -.5) { float y = vLpY - lpShine; if (metalnessFactor > .3) { float dull = smoothstep(-2., 2., y) * (.5 + .5 * smoothstep(.3, .7, texture(axNoise, vOP * .045 + .3).r)); diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.3, .6, .1)) * vec3(.86, .72, .5), dull * .12); roughnessFactor = mix(roughnessFactor + .06, .44, dull); metalnessFactor *= .6 - dull * .24; }
totalEmissiveRadiance += diffuseColor.rgb * lpC * axGlow * (max(vLp, 0.) * 1.15 + 1.4 * exp(-y * y * .3)); }`); }, 'light');
    m.customDepthMaterial = hook(new T.MeshDepthMaterial(), s => { more(s); s.vertexShader = into(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 mat;' + MOVE, '#include <begin_vertex>', '#include <begin_vertex>\nlpMove(transformed, mat);'); }, 'light dark'); own.push(m.material, m.customDepthMaterial); }
  const { vane, bell, lens, lungs, boom, roll } = p.parts, knobs = [1, 2, 3].map(i => p.parts['knob' + i]), turned = (o, axis, a) => o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, a)), H0 = R + p.h, rnd = Math.random, SIDE = new T.Vector3().crossVectors(p.d, p.f);
  const beams = glow(); own.push(beams); if (lens) for (const s of [1, -1]) { const m = new T.Mesh(cone(s), beams); m.frustumCulled = false; m.renderOrder = 5; lens.add(m); own.push(m.geometry); }
  const dullest = H0 - R + CHEST - 4, brightest = H0 - R + 50; let awake = !!w.awake?.('light'), shine = awake ? brightest : dullest, a = 0, speed = 0, on = 0, swing = 0, since = -1, step = 0, wheeze = 3, smoke = 0, chord = -1, run = 0; for (const k of knobs) if (k) k.visible = awake;
  // The open end of pipe i on the ball, into v; and something that rises out of it.
  const mouth = i => { const P = PIPES[i], [x, y, z] = along(P, P.long); return v.copy(p.d).multiplyScalar(H0 + y).addScaledVector(SIDE, x).addScaledVector(p.f, z); }, puff = (i, kind, n, size, colour, shining = 0) => { if (!w.fx) return; for (let j = 0; j < n; j++) { u.copy(p.d).multiplyScalar(1.6 + rnd() * 2).addScaledVector(p.f, cos(PIPES[i].a) * .8 + (rnd() - .5)).addScaledVector(SIDE, sin(PIPES[i].a) * .8 + (rnd() - .5)); w.fx.put(kind, mouth(i), u, size * (.7 + rnd() * .6), 2 + rnd() * 1.6, colour, shining, -.05); } };
  const hit = (i, k) => { i = (i % COUNT + COUNT) % COUNT; want[i] = max(want[i], k); }, CHORD = [0, 4, 7, 12, 16], sing = (rate, vol = .6) => w.sound?.play?.('organ', { at: p.d, vol, rate });
  return {
    // Stop i (1 to 3) is back where it belongs (or not).
    fit(i, yes = true) { const k = knobs[i - 1]; if (!k) return; if (yes && !k.visible) { hit(i * 9, 1); hit(i * 9 + 1, .7); puff(i * 9 % COUNT, 'note', 3, .5, ['#ffc44d', '#5fe0b0', '#ff7d6b'][i - 1], .8); sing([1, 1.25, 1.5][i - 1], .5); } k.visible = yes; },
    // The wind comes in: pipe after pipe wakes, round and round. (The page says 'awake' a few seconds later.)
    wake() { since = 0; step = 0; },
    play() { chord = 0; },
    use(id) { if (id === 'play') chord = 0; if (id === 'bell') { swing = 1; w.sound?.play?.('bell', { at: p.d, vol: .8, rate: .8 }); } },
    frame(dt) {
      if (w.me?.p && w.me.d && w.me.d.dot(p.d) < .2) return; dt = min(dt, .1); const m = w.music || {}, t = w.time, is = !!w.awake?.('light'), night = w.night || 0, playing = is && m.on; if (is !== awake) { awake = is; for (const k of knobs) if (k) k.visible = is; if (is) for (let i = 0; i < COUNT; i++) { hit(i, 1.2); puff(i, 'note', 2, .55, GOLDS[i % 4], .8); } since = -1; }
      // Waking: faster and faster round the crown.
      if (since >= 0) { since += dt; while (step < since * since * 2.2 && step < 90) { hit(step, .8); if (step % 3 === 0) puff(step % COUNT, 'puff', 2, .7, '#e9dfca'); step++; } if (since > 12) since = -1; }
      if (chord >= 0) { const was = chord; chord += dt; for (let j = 0; j < 5; j++) if (was <= j * .13 && chord > j * .13) { const i = CHORD[j] + 3; if (awake) { hit(i, 1.1); hit(-i, 1.1); puff(i % COUNT, 'note', 2, .5, GOLDS[j % 4], .8); sing(.5 * 2 ** (CHORD[j] / 12), .4); } else { hit(i, .3); puff(i % COUNT, 'puff', 1, .6, '#d8cfbb'); if (!j) sing(.31, .18); } } if (chord > 1) chord = -1; }
      if (playing) { if (m.newBeat) { run++; const k = .6 + .5 * (m.energy || 0); for (let j = 0; j < 4; j++) hit(run * 2 + j * 7, k); const i = (run * 2 + 7 * (rnd() * 4 | 0)) % COUNT; puff(i, rnd() < .5 ? 'note' : 'notes', 1, .5, GOLDS[run % 4], .8); } } else if (awake) for (let i = 0; i < COUNT; i += 1) want[i] = max(want[i], .22 * max(0, sin(t * 1.1 - i / COUNT * TAU * 2)) ** 3);
      else if ((wheeze -= dt) <= 0) { wheeze = 4 + rnd() * 5; const i = rnd() * COUNT | 0; hit(i, .28); puff(i, 'puff', 2, .5, '#d8d2c4'); }
      const up = damp(18, dt), down = damp(3.2, dt), fall = 1 - damp(4.5, dt); for (let i = 0; i < COUNT; i++) { const g = want[i]; now[i] += (g - now[i]) * (g > now[i] ? up : down); want[i] = g * fall; }
      shine = awake ? min(brightest, shine + dt * 9) : dullest; H.lpShine.value = shine; if (m.colour && playing) H.lpC.value.lerp(m.colour, damp(.6, dt) * .6);
      // The light: one turn in 8 bars.
      speed += ((awake ? TAU / (32 * (playing && m.len || .5)) : 0) - speed) * damp(.8, dt); a = (a + speed * dt) % TAU; if (lens) turned(lens, Y, a); if (roll) turned(roll, X, a * 5); on += ((awake ? (.05 + .95 * night) * (1 + .25 * (m.kick || 0) * night) : 0) - on) * damp(2, dt); beams.uniforms.on.value = on; beams.visible = on > .004;
      // The sea works the bellows; the whale looks into the wind; the bell swings.
      const s = sin(t * .8) * .65 + sin(t * 1.37 + 1) * .35, k = awake ? 1.3 : 1; if (boom) turned(boom, Z, s * .075 * k); if (lungs) lungs.scale.y = 1 - s * .075 * k; if (vane) turned(vane, Y, .5 * sin(t * .13) + .12 * sin(t * .9)); swing *= 1 - damp(.45, dt); if (bell) turned(bell, X, sin(t * 5.2) * swing * .6 + .03 * sin(t * 1.1));
      if ((smoke -= dt) <= 0) { smoke = .9; if (p.marks.smoke && w.fx?.smoke) w.fx.smoke(v.copy(p.marks.smoke.d).multiplyScalar(R + p.marks.smoke.h), .32 + rnd() * .15, night > .5 ? '#8f93a0' : '#e4e0d8'); }
    },
    gone() { for (const o of own) o.dispose(); },
  };
}
