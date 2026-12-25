/* Axdio — The planet: feet that stay where they're put. The game moves the body; a foot on the ground runs back under it just as fast, so it
   never slides, at any speed, in any direction, turning or not. In between it swings to where the body will need it next.
   gait() then moves everything above the feet to the same clock. */
import { clamp, mix, ease, frac, wrap, damp, TAU } from '/web/app/planet/people/anim/sums.js';
import { PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, HX, HY, HZ, ST, AL, AR, FWD, OUT, TW, EL, WF, GR, TH, UP, LL, LR, LX, LY, LZ, LP, LW, TO, FK, HS, KN } from '/web/app/planet/people/anim/sheet.js';
const { sin, cos, abs, min, max, exp, hypot, sqrt, PI } = Math, cyc = x => cos(x * TAU);

const foot = side => ({ side, x: 0, z: 0, yaw: 0, g: 0, h: 0, down: true, u: 0, T: .25, x0: 0, z0: 0, yaw0: 0, g0: 0, g1: 0, pitch: 0, off: 0, pl: 0, age: 9, tall: 1, tx: 0, tz: 0, ty: 0 });
export class Feet {
  constructor(hear) { this.f = [foot(1), foot(-1)]; this.phase = 0; this.going = false; this.wait = 0; this.hear = hear; this.D = .62; this.rate = 1; this.u = 0; this.run = 0; this.fast = 0; this.known = false; this.load = 0; this.fwd = 1; this.across = 0; }
  // Both where they belong, at once.
  put(m, home) { for (const f of this.f) { f.x = f.side * (m.home + (home ? home[f.side > 0 ? 0 : 3] : 0) * m.K); f.z = (home ? home[f.side > 0 ? 1 : 4] : 0) * m.K; f.yaw = home ? home[f.side > 0 ? 2 : 5] : f.side * .16; f.g = f.h = f.pitch = f.pl = 0; f.down = true; f.age = 9; } this.going = false; this.known = true; }
  /* One frame. home: [out, ahead, yaw] of the left foot, then of the right one, when standing. ground: (x, z) => height, or null. */
  step(dt, s, m, home, ground) {
    const K = m.K, vx = s.side || 0, vz = s.ahead || 0, v = hypot(vx, vz), turn = clamp(s.turn || 0, -12, 12), q = 1 / sqrt(K), u = this.u = v * q, c = cos(turn * dt), n = sin(turn * dt), rise = clamp(s.rise || 0, -1.2, 1.2); if (!this.known) this.put(m, home);
    for (const f of this.f) if (f.down) { const x = f.x * c - f.z * n - vx * dt, z = f.x * n + f.z * c - vz * dt; f.x = x; f.z = z; f.yaw = wrap(f.yaw - turn * dt); f.age += dt; } else f.g0 -= rise * vz * dt;
    // How quick the steps are, and which share of the time a foot is down: over a half it's a walk, under it both leave the ground
    const beat = (1.3 + 4.2 * (1 - exp(-u / 2.4))) * q, pace = v / beat, D = this.D = clamp(.25 * (1 + u * .012) * K / max(pace, .01), .12, .635 - .02 * min(u, 2)), run = this.run = ease(1.9, 2.9, u), fast = this.fast = ease(4, 7, u); this.rate = beat / 2;
    if (this.going ? v < .1 : v > .16) { this.going = !this.going; if (this.going) this.start(vx, vz, v, D); }
    const ahead = v > .05 ? vz / v : 1; { const k = damp(9, dt) * ease(.02, .4, v); this.fwd += (ahead - this.fwd) * k; this.across += ((v > .05 ? vx / v : 0) - this.across) * damp(9, dt); }
    if (this.going) {
      this.phase = frac(this.phase + this.rate * dt); const hold = D / this.rate, half = hold / 2, a = clamp(turn * half, -.6, .6), ca = cos(a), sa = sin(a), fwd = max(ahead, 0), PL = ahead >= 0 ? -mix(.34, mix(.16, -.05, fast), run) * min(1, u) * fwd * (1 - clamp(rise) * .6) : .3 * -ahead, P0 = mix(.72, 1.02, run) * min(1, .25 + u * .8) * mix(.35, 1, fwd), slim = mix(1, .62, ease(.4, 3, u));
      for (const f of this.f) {
        const ph = frac(this.phase + (f.side > 0 ? 0 : .5)), wx = f.side * m.home * slim, tx0 = wx + vx * half, tz0 = vz * half + (.012 - .03 * run) * K; let tx = tx0 * ca + tz0 * sa; const tz = tz0 * ca - tx0 * sa, ty = a + f.side * .1 * (1 - run * .7); if (abs(vx) > .3 * v) tx = f.side > 0 ? max(tx, -.01) : min(tx, .01);
        // Where it's going to land follows what the body does, softly
        if (f.down) { f.tx = tx; f.tz = tz; f.ty = ty; } else { const k = damp(24, dt); f.tx += (tx - f.tx) * k; f.tz += (tz - f.tz) * k; f.ty += wrap(ty - f.ty) * k; }
        if (ph < D && (f.down || f.u > .4)) {
          if (!f.down) { const late = ph / this.rate; f.x = f.tx - vx * late; f.z = f.tz - vz * late; f.yaw = wrap(f.ty); f.down = true; f.age = late; f.pl = PL; f.g = ground ? ground(f.x, f.z) : rise * f.z; this.lands(f, u); }
          const t = ph / D, t0 = mix(.5, .42, run); f.pitch = f.pl * (1 - ease(0, mix(.2, .3, run), t)) + P0 * max(0, (t - t0) / (1 - t0)) ** 1.6; f.off = f.pitch; f.h = 0; f.u = 0; const far = -(f.x * vx + f.z * vz) / max(v, .1); if (far > .37 * K) this.phase = frac(this.phase + (D - ph) * min(1, dt * 24));
        } else {
          if (f.down) this.lift(f); f.T = (1 - D) / this.rate; const w = f.u = max(0, (ph - D) / (1 - D)); this.swing(f, w, f.tx, f.tz, f.ty, min(v * f.T * .8, .4 * K) / max(v, .01) * vx, min(v * f.T * .8, .4 * K) / max(v, .01) * vz, f.tall = (mix(.035 + .012 * u, .1, run) + .1 * fast) * K * (1 + clamp(s.deep || 0, 0, .7) * 1.6), ground, rise, dt);
          f.pitch = f.off * (1 - ease(.1, mix(.8, .7, run), w)) + PL * ease(.5, .95, w) + run * (.2 + .4 * fast) * max(0, sin(PI * min(1, w * 2.2)));
        }
      }
    } else {
      this.wait -= dt; const both = this.f[0].down && this.f[1].down, quick = clamp(.27 - abs(turn) * .02, .13, .27); let worst = null, by = 1; for (const f of this.f) { const i = f.side > 0 ? 0 : 3, hx = f.side * (m.home + home[i] * K), hz = home[i + 1] * K, hy = home[i + 2]; if (!f.down) { f.u += dt / f.T; const k = damp(24, dt); f.tx += (hx - f.tx) * k; f.tz += (hz - f.tz) * k; f.ty += wrap(hy + clamp(turn * f.T * .5, -.4, .4) - f.ty) * k; if (f.u >= 1) { f.x = f.tx; f.z = f.tz; f.yaw = f.ty; f.down = true; f.age = 0; f.pitch = f.h = f.u = 0; f.g = ground ? ground(f.x, f.z) : rise * f.z; this.wait = .04; this.lands(f, .4); } else { this.swing(f, f.u, f.tx, f.tz, f.ty, 0, 0, f.tall, ground, rise, dt); f.pitch += (f.off * (1 - ease(.1, .7, f.u)) + .22 * sin(PI * f.u) - f.pitch) * damp(30, dt); } } else { f.pitch += -f.pitch * damp(16, dt); f.off = f.pitch; const e = hypot(f.x - hx, f.z - hz) / (.055 * K) + abs(wrap(f.yaw - hy)) / .42; if (e > by) { by = e; worst = f; } } }
      if (worst && both && this.wait <= 0) { const f = worst, i = f.side > 0 ? 0 : 3, d = hypot(f.x - f.side * (m.home + home[i] * K), f.z - home[i + 1] * K); this.lift(f); f.tx = f.side * (m.home + home[i] * K); f.tz = home[i + 1] * K; f.ty = home[i + 2]; f.T = quick + min(.06, d * .2); f.tall = (.028 + d * .12) * K; }
    }
    // The ground under them
    const near = damp(28, dt); for (const f of this.f) if (f.down) { const g = ground ? ground(f.x, f.z) : rise * f.z; f.g += (g - f.g) * (ground ? near : 1); f.h = 0; }
    const [A, B] = this.f, load = A.down === B.down ? 0 : A.down ? 1 : -1; this.load += (load - this.load) * damp(14, dt);
  }
  // Which foot goes first: the one behind, or the one on the side it goes to.
  start(vx, vz, v, D) { const [a, b] = this.f; let i = 0; if (!a.down || !b.down) { i = a.down ? 1 : 0; this.phase = frac(D + this.f[i].u * (1 - D) - i * .5); return; } if (abs(vx) > abs(vz)) i = vx > 0 ? 0 : 1; else i = (a.x - b.x) * vx + (a.z - b.z) * vz > .01 * v ? 1 : 0; this.phase = frac(D - i * .5); a.pl = b.pl = 0; }
  lift(f) { f.down = false; f.u = 0; f.x0 = f.x; f.z0 = f.z; f.yaw0 = f.yaw; f.g0 = f.g1 = f.g; f.off = f.pitch; }
  // On its way: leaves and arrives as the ground goes by, high enough for a step up.
  swing(f, u, tx, tz, yaw, mx, mz, tall, ground, rise, dt) {
    const u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = 1 - a, c = u3 - 2 * u2 + u + u3 - u2; f.x = f.x0 * a + tx * b - mx * c; f.z = f.z0 * a + tz * b - mz * c; f.yaw = f.yaw0 + wrap(yaw - f.yaw0) * ease(.1, .9, u); const g = ground ? ground(tx, tz) : rise * tz; f.g1 += (g - f.g1) * damp(26, dt); const up = f.g1 > f.g0 ? ease(0, .55, u) : ease(.4, 1, u); f.g = f.g0 + (f.g1 - f.g0) * up; f.h = tall * u * (1 - u) ** 1.35 / .2;
  }
  lands(f, u) { const d = f.side > 0 ? LEFT : RIGHT; d.hard = clamp(.18 + u * .1); this.hear?.('step', d); }
  // Into the pose.
  write(o, m) { for (const f of this.f) { const l = f.side > 0 ? LL : LR; o[l + FK] = o[l + HS] = 0; o[l + LX] = (f.x - f.side * m.home) / m.K; o[l + LZ] = f.z / m.K; o[l + LY] = (f.g + f.h) / m.K; o[l + LP] = f.pitch; o[l + LW] = f.yaw; o[l + TO] = f.down ? 0 : -min(max(f.pitch, 0), 1.15) * ease(0, .3, f.u); } }
}
const LEFT = { side: 'L', hard: 0 }, RIGHT = { side: 'R', hard: 0 };

/* Everything above the feet while going: hips that fall from step to step, shoulders against them, arms against the legs. k: how much of it. */
export function gait(o, F, s, m, st) {
  const u = F.u, run = F.run, fast = F.fast, p = F.phase, D = F.D, w = min(1, u * 1.3), walk = w * (1 - run), on = p - D / 2, rise = clamp(s.rise || 0, -.9, .9), back = F.fwd, up = clamp(rise * back), down = clamp(-rise * back), deep = clamp(s.deep || 0), A = st.swing;
  // Hips: up over the leg one stands on in a walk, down into it in a run
  o[PY] += -.012 * w - .02 * run - .012 * fast - up * .02 * w - down * .035 * w + cyc(2 * on) * (.013 * walk - (.034 - .004 * fast) * run) * st.bounce; o[PX] += cyc(on) * (.024 * walk + .012 * run * (1 - fast * .5)) * st.sway; o[PZ] += (.01 * walk - .012 * run) * back;
  o[TIP] += -cyc(on + .03) * (.07 * walk + .055 * run) * st.sway + F.across * (.03 * w + .08 * run + .08 * fast); o[YAW] += -cyc(p) * (.13 * walk + .2 * run + .1 * fast) * back; o[PIT] += (.02 * w + .07 * run + .12 * fast) * back + up * .12 * w - down * .07 * w;
  o[SY] += cyc(p - .03) * (.24 * walk + .4 * run + .16 * fast) * back; o[SZ] += cyc(on - .02) * (.085 * walk + .06 * run) * st.sway; o[SX] += (.03 * w + .06 * run + .1 * fast) * back + up * .14 * w - down * .08 * w + cyc(2 * on - .12) * (.012 * walk + .045 * run); o[SZ] += F.across * (.03 * w + .07 * run);
  o[ST] = mix(o[ST], .82, w); o[HX] += -.03 * w - .05 * run - .1 * fast + cyc(2 * on - .2) * (.018 * walk + .035 * run) + rise * back * -.1 * w; o[HZ] += -cyc(on - .06) * (.045 * walk + .03 * run) * st.sway; o[HY] += cyc(p - .1) * .03 * w;
  for (const [a, g] of ARMS) {
    const c = cyc(p + g - .045), late = cyc(p + g - .11), fw = -c, el = -late; o[a + FWD] += (fw * (.5 * walk + (.72 + .4 * fast) * run) * A + .05 * walk + .12 * run) * back; o[a + OUT] = mix(o[a + OUT], mix(.24, .42 - .08 * fast, run) + st.out + deep * .5, w) + (.05 * walk + .1 * run) * abs(late); o[a + EL] = mix(o[a + EL], mix(.36 + .22 * max(0, el), 1.32 + .3 * fast + .34 * el, run) * (1 - deep * .3), w); o[a + TW] += mix(0, -.42 - .12 * fw, run); o[a + WF] += (.14 * late * walk + .22 * late * run); o[a + GR] = mix(o[a + GR], mix(.32, .72, run), w); o[a + TH] = mix(o[a + TH], mix(.25, .7, run), w); o[a + UP] += run * .06 + abs(cyc(on)) * .02 * run; o[a + FWD] += deep * .25 * w;
  }
  o[LL + KN] += .04 * walk; o[LR + KN] += .04 * walk;
}
const ARMS = [[AL, 0], [AR, .5]];
