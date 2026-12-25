/* Axdio — The planet: everything about somebody that swings by itself: hair, ears, tail, wings, cape, scarf, skirt, pack. The end of each bone is a
   weight on a spring, in the person's own space, drawn to where it would be if it were stiff. Speeding up, turning and jumping throw it about, gravity
   and wind pull at it; it never goes further into the body than it lies at rest. Only bones that carry something are worked out. */
import { mul, within, spin, unspin, spring, clamp, wander } from '/web/app/planet/people/anim/sums.js';
import { BONE } from '/web/app/planet/people/anim/body.js';
const { sin, cos, abs, min, max, sqrt, hypot, PI } = Math;
/* f: swings a second, z: how damped, hang: how much gravity turns it when what it's on tilts, air: how far wind and speed push it, wide: how far it may turn,
   in: how far it may swing towards the body (as a share of its length), end: where the last bone's own end is, as a share of the way before it or [x, y, z]. */
const CHAINS = [
  { on: 'head', bones: ['tressL', 'tress2L'], f: 2.7, z: .3, hang: .7, air: .5, wide: .75, in: .05, end: [0, -.12, 0] }, { on: 'head', bones: ['tressR', 'tress2R'], f: 2.7, z: .3, hang: .7, air: .5, wide: .75, in: .05, end: [0, -.12, 0] },
  { on: 'head', bones: ['mane', 'mane2', 'mane3'], f: 2.3, z: .32, hang: .6, air: .5, wide: .7, in: .04, end: [0, -.14, 0] },
  { on: 'head', bones: ['earL', 'ear2L'], f: 4.6, z: .24, hang: .05, air: .3, wide: .5, in: 1, end: 1, ear: 1 }, { on: 'head', bones: ['earR', 'ear2R'], f: 4.4, z: .24, hang: .05, air: .3, wide: .5, in: 1, end: 1, ear: -1 },
  { on: 'hips', bones: ['tail', 'tail2', 'tail3', 'tail4'], f: 2.1, z: .34, hang: .15, air: .3, wide: .6, in: .3, end: 1, tail: 1 },
  { on: 'chest', bones: ['wingL', 'wing2L'], f: 3.2, z: .3, hang: 0, air: .25, wide: .6, in: .2, end: .7, wing: 1 }, { on: 'chest', bones: ['wingR', 'wing2R'], f: 3.2, z: .3, hang: 0, air: .25, wide: .6, in: .2, end: .7, wing: -1 },
  { on: 'chest', bones: ['cape', 'cape2', 'cape3'], f: 1.7, z: .36, hang: .85, air: 1, wide: 1.1, in: .03, end: [0, -.17, -.01] }, { on: 'chest', bones: ['scarf', 'scarf2'], f: 2.2, z: .28, hang: .8, air: .8, wide: 1, in: .05, end: [0, -.12, .01] },
  { on: 'hips', bones: ['skirt'], f: 2.6, z: .3, hang: .5, air: .22, wide: .3, in: .5, end: [0, -.18, 0] }, { on: 'chest', bones: ['pack'], f: 3.4, z: .34, hang: 0, air: 0, wide: .16, in: .1, end: [0, -.16, -.08] },
];
const TOTAL = CHAINS.reduce((n, c) => n + c.bones.length, 0), OF = []; CHAINS.forEach((c, i) => c.bones.forEach((n, j) => OF.push([i, j, n])));
const q = new Float64Array(24), v = new Float64Array(24), K = CHAINS.map(() => new Float64Array(4));
// Which bones the shapes of a geometry hang on: looked up once.
const known = new WeakMap();
function used(g) { let u = known.get(g); if (!u) { u = new Set(); const I = g.attributes.skinIndex?.array, W = g.attributes.skinWeight?.array; if (I) for (let i = 0; i < I.length; i++) if (W[i] > 0) u.add(I[i]); known.set(g, u); } return u; }
export class Springs {
  constructor() { this.X = new Float64Array(TOTAL * 3); this.V = new Float64Array(TOTAL * 3); this.L = new Float64Array(TOTAL * 4); this.O = new Float64Array(TOTAL * 3); this.E = new Float64Array(TOTAL * 3); this.len = new Float64Array(TOTAL); this.on = new Uint8Array(CHAINS.length); this.bones = []; this.late = 0; this.fresh = true; this.meshes = null; this.any = false; this.wx = this.wy = this.wz = 0; }
  fit(person) {
    const R = person.rest; this.all = person.bones; let i = 0; for (const c of CHAINS) { const m = c.bones.length; for (let j = 0; j < m; j++, i++) { const r = R[c.bones[j]], u = R[j ? c.bones[j - 1] : c.on], o = i * 3; this.bones[i] = person.bones[c.bones[j]]; this.O[o] = r.x - u.x; this.O[o + 1] = r.y - u.y; this.O[o + 2] = r.z - u.z; const w = j + 1 < m ? R[c.bones[j + 1]] : null; let x, y, z; if (w) { x = w.x - r.x; y = w.y - r.y; z = w.z - r.z; } else if (Array.isArray(c.end)) [x, y, z] = c.end; else { x = this.O[o] * c.end; y = this.O[o + 1] * c.end; z = this.O[o + 2] * c.end; } const l = this.len[i] = max(hypot(x, y, z), .02); this.E[o] = x / l; this.E[o + 1] = y / l; this.E[o + 2] = z / l; } } this.fresh = true; this.meshes = null;
  }
  look(person) { const l = person.meshes; if (l === this.meshes && l) return; this.meshes = l; const names = person.rig?.skeleton?.bones; this.any = false; CHAINS.forEach((c, i) => { this.on[i] = l && names ? +l.some(m => { const u = used(m.geometry); return c.bones.some(n => u.has(names.indexOf(person.bones[n]))); }) : l === undefined ? 1 : 0; if (this.on[i]) this.any = true; }); }
  /* After the body is set. a: the Anim; half: only every other time (for those further away). */
  frame(a, dt, half) {
    this.look(a.person); this.wx += a.dvx; this.wy += a.dvy; this.wz += a.dvz; this.late += dt; if (!this.any || half && (this.odd = !this.odd)) return; dt = min(this.late, .1); this.late = 0;
    const { X, V, L, O, E, len } = this, s = a.s, B = a.body, t = a.t, wet = s.mode === 'swim' || s.mode === 'dive', turn = clamp(s.turn || 0, -9, 9) * dt, ct = cos(turn), st = sin(turn), kx = clamp(this.wx, -3, 3) * .55, ky = clamp(this.wy, -5, 5) * .4, kz = clamp(this.wz, -3, 3) * .55; this.wx = this.wy = this.wz = 0;
    // The air they feel: how they move, and the wind with its gusts
    const go = 1 / (6 + hypot(s.ahead, s.side, s.vy || 0)), gust = 1 + .5 * wander(t * 1.7, a.seed), W = s.wind, ax = -s.side * go + (W ? W.x : 0) * .5 * gust, az = -s.ahead * go + (W ? W.z : 0) * .5 * gust, ay = -(s.mode === 'air' || s.mode === 'glide' || s.mode === 'dive' ? s.vy || 0 : 0) * go * .9, blow = hypot(ax, ay, az), happy = a.merry;
    let i = 0; for (let c = 0; c < CHAINS.length; c++) {
      const C = CHAINS[c], m = C.bones.length; if (!this.on[c]) { i += m; continue; } const k = spring(K[c], C.f * (wet ? .55 : 1), wet ? .7 : C.z, dt), p = BONE[C.on]; B.turned(p, q, 0); B.place(p, 0, 0, 0, v);
      for (let j = 0; j < m; j++, i++) {
        const o = i * 3, l = len[i], share = (j + 1) / m; spin(v, 3, q, 0, O[o], O[o + 1], O[o + 2]); v[0] += v[3]; v[1] += v[4]; v[2] += v[5];
        // Stiff it would point there; what gravity, air and its own life make of that
        spin(v, 6, q, 0, E[o], E[o + 1], E[o + 2]); let x = v[6], y = v[7], z = v[8]; spin(v, 9, q, 0, 0, -1, 0); const h = C.hang * (wet ? .3 : 1); x -= v[9] * h; y -= (v[10] + 1) * h; z -= v[11] * h; const e = C.air * (.5 + .5 * share), flap = blow * e * .35 * sin(t * (7 + 5 * blow) - j * 1.3 + a.seed); x += ax * e + flap; y += ay * e + blow * e * .22 * (C.air > .6 ? 1 : 0) + (wet ? .12 * C.hang * sin(t * 1.4 + j) : 0); z += az * e;
        if (C.tail) { const w = (.12 + .5 * happy) * sin(t * (1.5 + 9 * happy) - j * .75 + a.seed) * (.4 + .6 * share); spin(v, 12, q, 0, 1, 0, 0); x += v[12] * w; y += v[13] * w; z += v[14] * w; }
        else if (C.ear) { const w = this.twitch(t, a.seed, C.ear) + a.ears * .5, u = a.ears < 0 ? 1 : .4; spin(v, 12, q, 0, C.ear * .8 * -w * u, w * .2, w * .55); x += v[12]; y += v[13]; z += v[14]; }
        else if (C.wing) { const w = a.flap ? sin(t * 19 - j * .9) * .8 * a.flap : .06 * sin(t * 1.8 - j) + .1 * happy * sin(t * 9 - j); spin(v, 12, q, 0, 0, w, 0); x += v[12]; y += v[13]; z += v[14]; }
        { const n = 1 / (hypot(x, y, z) || 1); x *= n; y *= n; z *= n; } const tx = v[0] + x * l, ty = v[1] + y * l, tz = v[2] + z * l;
        if (this.fresh) { X[o] = tx; X[o + 1] = ty; X[o + 2] = tz; V[o] = V[o + 1] = V[o + 2] = 0; } else {
          // The person turns and speeds up: what swings doesn't, at first
          let X0 = X[o] * ct - X[o + 2] * st, Z0 = X[o] * st + X[o + 2] * ct; const u = V[o] * ct - V[o + 2] * st - kx * share, w = V[o + 2] * ct + V[o] * st - kz * share, g = V[o + 1] - ky * share; X0 -= tx; Z0 -= tz; const Y0 = X[o + 1] - ty; X[o] = tx + k[0] * X0 + k[1] * u; X[o + 1] = ty + k[0] * Y0 + k[1] * g; X[o + 2] = tz + k[0] * Z0 + k[1] * w; V[o] = k[2] * X0 + k[3] * u; V[o + 1] = k[2] * Y0 + k[3] * g; V[o + 2] = k[2] * Z0 + k[3] * w;
        }
        // As long as it is, not too far round, and not into the body
        let dx = X[o] - v[0], dy = X[o + 1] - v[1], dz = X[o + 2] - v[2]; { const n = 1 / (hypot(dx, dy, dz) || 1); dx *= n; dy *= n; dz *= n; } const rx = v[6], ry = v[7], rz = v[8]; let dot = dx * rx + dy * ry + dz * rz; const lim = cos(C.wide);
        if (C.in < 1) { v[15] = c < 2 ? O[(c * 2) * 3] : 0; v[16] = 0; v[17] = C.on === 'chest' && C.bones[0] === 'scarf' ? 1 : c < 2 ? 0 : -1; if (c < 2) v[15] = c ? -1 : 1; spin(v, 18, q, 0, v[15], 0, v[17]); const d = (dx - rx) * v[18] + (dy - ry) * v[19] + (dz - rz) * v[20]; if (d < -C.in) { const n = -C.in - d; dx += v[18] * n; dy += v[19] * n; dz += v[20] * n; const r = 1 / hypot(dx, dy, dz); dx *= r; dy *= r; dz *= r; const b = V[o] * v[18] + V[o + 1] * v[19] + V[o + 2] * v[20]; if (b < 0) { V[o] -= v[18] * b; V[o + 1] -= v[19] * b; V[o + 2] -= v[20] * b; } dot = dx * rx + dy * ry + dz * rz; } }
        if (dot < lim) { let ux = dx - rx * dot, uy = dy - ry * dot, uz = dz - rz * dot; const n = 1 / (hypot(ux, uy, uz) || 1), w = sqrt(1 - lim * lim); ux *= n; uy *= n; uz *= n; dx = rx * lim + ux * w; dy = ry * lim + uy * w; dz = rz * lim + uz * w; V[o] *= .8; V[o + 1] *= .8; V[o + 2] *= .8; dot = lim; } X[o] = v[0] + dx * l; X[o + 1] = v[1] + dy * l; X[o + 2] = v[2] + dz * l;
        // The turn from stiff to there, seen from what it hangs on
        const w = sqrt(max(0, (1 + dot) * 2)) || 1e-6; q[4] = (ry * dz - rz * dy) / w; q[5] = (rz * dx - rx * dz) / w; q[6] = (rx * dy - ry * dx) / w; q[7] = w / 2; mul(q, 8, q, 4, q, 0); within(q, 12, q, 0, q, 8); this.bones[i].quaternion.set(q[12], q[13], q[14], q[15]); q[0] = q[8]; q[1] = q[9]; q[2] = q[10]; q[3] = q[11];
      }
    } this.fresh = false;
  }
  // An ear flicks now and then.
  twitch(t, seed, side) { const a = t * .31 + seed * 3.7 + side * .23, n = Math.floor(a), f = a - n, k = sin(n * 12.9898 + seed) * 43758.5453, r = k - Math.floor(k); return r > .55 && f < .09 ? sin(f / .09 * PI * 3) * .5 : 0; }
}
void [unspin, abs];
