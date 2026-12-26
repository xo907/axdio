/* Axdio — The planet: how pool balls move. server.py (pool_run) works out the same shot with the same steps in the same order,
   and nothing but + - * / and square roots, so both come to the same result: change one and change the other. Lengths are
   metres on the cloth, its middle at 0, 0, x along it. Free of anything a page needs: the opponent (mind.js) thinks with it too. */
const { sqrt, hypot, min, max } = Math;
export const PL = 1.12, PW = .56, BR = .032, SPEED = 9.5, KITCHEN = -.56;            // half the cloth, a ball, the hardest shot, the line for the break
const RAILS = (() => { const L = PL, W = PW, c = .095, s = .07, out = []; for (const y of [1, -1]) for (const x of [1, -1]) out.push([x * s, y * W, x * (L - c), y * W], [x * (L - c), y * W, x * (L - c + .045), y * (W + .07)], [x * L, y * (W - c), x * (L + .07), y * (W - c + .045)], [x * s, y * W, x * (s - .01), y * (W + .07)]); for (const x of [1, -1]) out.push([x * L, -(W - c), x * L, W - c]); return out; })();
export const POCKETS = [...[1, -1].flatMap(x => [1, -1].map(y => [x * (PL + .028), y * (PW + .028), .07])), ...[1, -1].map(y => [0, y * (PW + .05), .06])];
export const kindOf = n => (n > 0 && n < 8 ? 'solid' : n > 8 ? 'stripe' : '');
export const free = (balls, x, y) => balls.every(q => (x - q[1]) ** 2 + (y - q[2]) ** 2 >= (2 * BR + 1e-6) ** 2);
/* Plays a shot. balls: [[number, x, y]], the cue ball is 0. film: also keeps where every ball was, 60 times a second, as
   { t, b: [[number, x, y, roll x, roll y, turning]] }, and what was heard as [when, 'ball' | 'rail' | 'pot', how hard, x, y, number, pocket]. */
export function run(balls, dx, dy, power, side, follow, film) {
  const R = BR, D = 2 * R, v = power * SPEED, frames = [], sounds = [], potted = []; let B = balls.map(([n, x, y]) => [n, x, y, 0, 0, 0, 0, 0]), first = null, cushion = false, time = 0, next = 0;
  for (const q of B) if (q[0] === 0) { q[3] = dx * v; q[4] = dy * v; q[5] = dx * v * follow; q[6] = dy * v * follow; q[7] = -side * v * .7; }
  for (let it = 0; it < 40000; it++) {
    let top = 0; for (const q of B) { let m = q[3] * q[3] + q[4] * q[4]; const w = q[5] * q[5] + q[6] * q[6]; if (w > m) m = w; if (m > top) top = m; }
    if (film && (time >= next || top === 0)) { frames.push({ t: time, b: B.map(q => [q[0], q[1], q[2], q[5], q[6], q[7]]) }); next = time + 1 / 62; }
    if (top === 0) break;
    const dt = top > 4 ? .001 : top > 1 ? .0025 : top > .09 ? .005 : .01; time += dt;
    for (const q of B) {
      if (q[3] === 0 && q[4] === 0 && q[5] === 0 && q[6] === 0) continue;
      const sx = q[3] - q[5], sy = q[4] - q[6], s = sqrt(sx * sx + sy * sy);
      if (s > 7 * dt) { const a = 2 * dt / s; q[3] -= sx * a; q[4] -= sy * a; q[5] += 2.5 * sx * a; q[6] += 2.5 * sy * a; }                    // sliding: the cloth pulls speed and roll together
      else { q[3] -= sx / 3.5; q[4] -= sy / 3.5; const m = sqrt(q[3] * q[3] + q[4] * q[4]); if (m <= .22 * dt) q[3] = q[4] = 0; else { const a = 1 - .22 * dt / m; q[3] *= a; q[4] *= a; } q[5] = q[3]; q[6] = q[4]; }      // rolling, slower and slower
      q[7] *= 1 - .5 * dt; q[1] += q[3] * dt; q[2] += q[4] * dt;
    }
    const n = B.length;
    for (let i = 0; i < n; i++) {
      const p = B[i]; let still = p[3] === 0 && p[4] === 0;
      for (let j = i + 1; j < n; j++) {
        const q = B[j]; let x = p[1] - q[1]; if (x >= D || x <= -D) continue; let y = p[2] - q[2]; if (y >= D || y <= -D) continue;
        if (still && q[3] === 0 && q[4] === 0) continue;
        const c = x * x + y * y - D * D; if (c >= 0) continue;
        const vx = p[3] - q[3], vy = p[4] - q[4], b = x * vx + y * vy; if (b >= 0) continue;
        const a = vx * vx + vy * vy; let t = (b + sqrt(b * b - a * c)) / a; if (t > dt) t = dt;                          // back to the moment they touched
        p[1] -= p[3] * t; p[2] -= p[4] * t; q[1] -= q[3] * t; q[2] -= q[4] * t;
        x = p[1] - q[1]; y = p[2] - q[2]; const m = sqrt(x * x + y * y); x /= m; y /= m;
        const k = (vx * x + vy * y) * .975; p[3] -= k * x; p[4] -= k * y; q[3] += k * x; q[4] += k * y;
        p[1] += p[3] * t; p[2] += p[4] * t; q[1] += q[3] * t; q[2] += q[4] * t; still = false;
        if (film) sounds.push([time, 'ball', -k, p[1], p[2]]);
        if (first === null && (p[0] === 0 || q[0] === 0)) first = p[0] === 0 ? q[0] : p[0];
      }
    }
    let gone = false;
    for (const q of B) {
      const x = q[1], y = q[2]; if (-PL + R < x && x < PL - R && -PW + R < y && y < PW - R) continue; if (q[3] === 0 && q[4] === 0) continue;
      let into = null; for (const h of POCKETS) if ((x - h[0]) * (x - h[0]) + (y - h[1]) * (y - h[1]) < h[2] * h[2]) { into = h; break; }
      if (!into && -PL - .06 < x && x < PL + .06 && -PW - .06 < y && y < PW + .06) {
        for (const [x1, y1, x2, y2] of RAILS) {
          const ex = x2 - x1, ey = y2 - y1; let k = ((q[1] - x1) * ex + (q[2] - y1) * ey) / (ex * ex + ey * ey); k = k < 0 ? 0 : k > 1 ? 1 : k;
          let nx = q[1] - (x1 + ex * k), ny = q[2] - (y1 + ey * k), m = nx * nx + ny * ny; if (m >= R * R || m === 0) continue;
          m = sqrt(m); nx /= m; ny /= m; q[1] += nx * (R - m); q[2] += ny * (R - m);
          const vn = q[3] * nx + q[4] * ny; if (vn >= 0) continue;
          const slip = (q[4] * nx - q[3] * ny - q[7]) * .14; q[3] += slip * ny - 1.76 * vn * nx; q[4] -= slip * nx + 1.76 * vn * ny; q[7] += slip * 2;
          const w = (q[5] * nx + q[6] * ny) * 1.5; q[5] -= w * nx; q[6] -= w * ny; if (first !== null) cushion = true; if (film) sounds.push([time, 'rail', -vn, q[1], q[2]]);
        }
        continue;
      }
      potted.push(q[0]); if (film) sounds.push([time, 'pot', hypot(q[3], q[4]), x, y, q[0], into || [x, y, .06]]); q[0] = -1; gone = true;
    }
    if (gone) B = B.filter(q => q[0] >= 0);
  }
  const r5 = v => Math.round(v * 1e5) / 1e5; return { balls: B.map(q => [q[0], r5(q[1]), r5(q[2])]), first, potted, cushion, frames, sounds, time };
}
/* What the cue ball at x, y meets when it's sent along dx, dy: { l: how far it rolls, x, y: where it is then, hit: the ball or null,
   nx, ny: which way that one goes, full: 1 straight on ... 0 only just touched }. */
export function sight(balls, x, y, dx, dy, o = {}) {
  let l = 9, hit = null; for (const q of balls) { if (!q[0]) continue; const a = q[1] - x, b = q[2] - y, along = a * dx + b * dy, r = 4 * BR * BR - (a * a + b * b - along * along); if (along <= 0 || r <= 0) continue; const k = along - sqrt(r); if (k < l) { l = max(0, k); hit = q; } }
  const wall = min(dx > 0 ? (PL - BR - x) / dx : dx < 0 ? (-PL + BR - x) / dx : 9, dy > 0 ? (PW - BR - y) / dy : dy < 0 ? (-PW + BR - y) / dy : 9); if (wall < l) { l = max(0, wall); hit = null; }
  o.l = l; o.x = x + dx * l; o.y = y + dy * l; o.hit = hit; if (hit) { o.nx = (hit[1] - o.x) / (2 * BR); o.ny = (hit[2] - o.y) / (2 * BR); o.full = min(1, max(0, o.nx * dx + o.ny * dy)); } return o;
}
// Where the cue ball may be laid down when somebody wants it at x, y: never on another one, behind the line for the break; or null.
export function lay(balls, x, y, hand) {
  const rest = balls.filter(q => q[0]), e = 1e-4, clamp = (v, a, b) => min(b, max(a, v)); x = clamp(x, -PL + BR + e, hand === 2 ? KITCHEN : PL - BR - e); y = clamp(y, -PW + BR + e, PW - BR - e);
  for (const q of rest) { const l = hypot(x - q[1], y - q[2]); if (l < 2 * BR + .0005 && l > 0) { x = q[1] + (x - q[1]) / l * (2 * BR + .001); y = q[2] + (y - q[2]) / l * (2 * BR + .001); } }
  return Math.abs(x) <= PL - BR && Math.abs(y) <= PW - BR && (hand !== 2 || x <= KITCHEN) && free(rest, x, y) ? [x, y] : null;
}
