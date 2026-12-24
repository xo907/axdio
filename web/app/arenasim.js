/* Axdio — Splat Arena: how it moves and how the bots think (loaded by party.js before arena.js).
   Nothing here draws or touches the page, so a fight can also be played out in tests. A direction is a yaw and a pitch:
   yaw 0 looks along +z. Lengths are the planet's: somebody is one and a half high. */
(() => {
'use strict';
const root = typeof window !== 'undefined' ? window : globalThis;
if (root.AXArenaSim) return;
const { sin, cos, tan, PI, abs, min, max, floor, sqrt, atan2, hypot, exp } = Math, TAU = PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = a => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; };
function rng(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

/* ---- Weapons ---- */
const WEAPONS = {
  rifle: { name: 'Assault rifle', dmg: 13, rate: 12, mag: 30, reload: 1.75, spread: .012, bloom: .034, speed: 62, g: 2, life: 1, pel: 1, auto: true, kick: .012, zoom: 1.45, move: 1, tight: .35, near: 1.2, far: 60, low: .7, fit: 10 },
  smg: { name: 'Submachine gun', dmg: 10, rate: 13.5, mag: 32, reload: 1.4, spread: .024, bloom: .045, speed: 52, g: 3, life: .9, pel: 1, auto: true, kick: .009, zoom: 1.25, move: 1.07, tight: .55, near: 1.25, far: 30, low: .45, fit: 6.5 },
  shotgun: { name: 'Pump shotgun', dmg: 10, rate: 1.2, mag: 6, reload: 2.3, spread: .075, bloom: 0, speed: 46, g: 5, life: .4, pel: 8, kick: .055, zoom: 1.15, move: 1, tight: .8, near: 1.35, far: 13, low: .2, fit: 4.2 },
  sniper: { name: 'Sniper rifle', dmg: 72, rate: .85, mag: 5, reload: 2.4, spread: .05, bloom: 0, speed: 110, g: 0, life: .6, pel: 1, kick: .05, zoom: 3.4, move: .92, tight: .012, near: 1, far: 0, low: 1, fit: 15 },
  pistol: { name: 'Pistol', dmg: 24, rate: 4.6, mag: 12, reload: 1.15, spread: .012, bloom: .05, speed: 55, g: 2, life: .9, pel: 1, kick: .02, zoom: 1.3, move: 1.1, tight: .4, near: 1.2, far: 40, low: .55, fit: 9 },
};
const GUNS = Object.keys(WEAPONS), LADDER = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, -1], HAMMER = { reach: 1.9, rate: 1.6, dmg: 55 }, BALLOON = { max: 2, fill: 9, speed: 13.5, g: 15, fuse: 2.2, reach: 2.7, dmg: 75 };
// Where each shot of a spray pushes your aim: [right, up] in radians for shot n. The same every time (with a little wobble), so it can be learned and pulled against, as in CS.
const SPRAY = {
  rifle: n => [n < 5 ? 0 : n < 13 ? .0052 : n < 21 ? -.0062 : n < 26 ? .0048 : -.003, n < 3 ? .0085 : n < 9 ? .0095 : n < 14 ? .005 : .0022],
  smg: n => [n < 4 ? 0 : (floor(n / 4) % 2 ? -.004 : .0042), n < 6 ? .0068 : .0024],
  shotgun: () => [.004, .03],
  sniper: () => [.002, .028],
  pistol: n => [n < 2 ? .0012 : -.0016, n < 3 ? .011 : .008],
};
function kickOf(w, n, r = Math.random) { const k = (SPRAY[w] || SPRAY.rifle)(n); return [k[0] * (.85 + r() * .3) + (r() - .5) * .0012, k[1] * (.9 + r() * .2)]; }
// What somebody carries: rounds left, how long until the next one, balloons. In gun game `only` is the one gun they may use (-1: just the hammer).
class Arms {
  constructor(first = 0) { this.w = first; this.only = null; this.fill(); }
  lock(only) { if (only === this.only) return false; this.only = only; this.load = 0; this.cool = 0; this.heat = 0; if (only != null) { this.swap = .3; if (only >= 0) { this.w = only; this.ammo[only] = this.gun.mag; } } return true; }
  fill() { this.ammo = GUNS.map(g => WEAPONS[g].mag); this.cool = 0; this.load = 0; this.swap = 0; this.heat = 0; this.balloons = BALLOON.max; this.balloonT = 0; this.hit = 0; }
  get gun() { return WEAPONS[GUNS[this.w]]; }
  step(dt) {
    this.cool = max(0, this.cool - dt); this.swap = max(0, this.swap - dt); this.hit = max(0, this.hit - dt); this.heat = max(0, this.heat - dt * 1.9); this.since = (this.since ?? 9) + dt;
    if (this.load > 0) { this.load -= dt; if (this.load <= 0) { this.load = 0; this.ammo[this.w] = this.gun.mag; this.loaded = true; } }
    if (this.balloons < BALLOON.max) { this.balloonT += dt; if (this.balloonT > BALLOON.fill) { this.balloonT = 0; this.balloons++; } }
  }
  take(w) { if (w === this.w || (this.only != null && w !== this.only) || !(w >= 0 && w < GUNS.length)) return false; this.w = w; this.load = 0; this.swap = w === 4 ? .18 : .3; this.cool = 0; this.heat = 0; this.since = 9; return true; }
  reload() { if (this.load || this.only === -1 || this.ammo[this.w] >= this.gun.mag) return false; this.load = this.gun.reload; return true; }
  ready() { return this.only !== -1 && !this.cool && !this.swap && !this.load && !this.hit && this.ammo[this.w] > 0; }
  // Spends a round; how far shots may stray right now.
  fire(moving, aiming) { const g = this.gun; this.ammo[this.w]--; this.n = this.since < 1 / g.rate + .22 ? (this.n || 0) + 1 : 0; this.since = 0; this.cool = 1 / g.rate; const s = (g.spread + g.bloom * this.heat) * (aiming ? g.tight : 1) * (moving && g.pel < 2 ? 1.35 : 1); this.heat = min(1, this.heat + .13); return s; }
  throws() { if (this.only != null || this.balloons < 1 || this.swap || this.hit) return false; this.balloons--; this.hit = .45; this.load = 0; return true; }
  swing() { if (this.hit || this.swap) return false; this.hit = 1 / HAMMER.rate; this.load = 0; return true; }
}

/* ---- The place ---- */
const BODY = .3, STEP = .5, JUMP = 7.06, FALL = 22, CELL = .5, EYE = 1.1;
class Place {
  constructor(map) {
    this.map = map; [this.w, this.d] = map.size; this.boxes = [];
    for (const [x, z, w, d, h, s] of map.boxes) for (const k of x || z ? [1, -1] : [1]) this.boxes.push({ x: x * k, z: z * k, w, d, x0: x * k - w / 2, x1: x * k + w / 2, z0: z * k - d / 2, z1: z * k + d / 2, h, s });
    this.navigate();
  }
  // How far along a line something is in the way (and which way it faces).
  ray(ox, oy, oz, dx, dy, dz, far, out) {
    let t = far, nx = 0, ny = 1, nz = 0, hit = false; const X = this.w / 2, Z = this.d / 2;
    if (dy < 0) { const k = -oy / dy; if (k >= 0 && k < t) { t = k; hit = true; nx = 0; ny = 1; nz = 0; } }
    if (dx) { const k = ((dx > 0 ? X : -X) - ox) / dx; if (k >= 0 && k < t) { t = k; hit = true; nx = dx > 0 ? -1 : 1; ny = nz = 0; } }
    if (dz) { const k = ((dz > 0 ? Z : -Z) - oz) / dz; if (k >= 0 && k < t) { t = k; hit = true; nz = dz > 0 ? -1 : 1; nx = ny = 0; } }
    for (const b of this.boxes) {
      let a = 0, c = t, ax = -1;
      if (dx) { let p = (b.x0 - ox) / dx, q = (b.x1 - ox) / dx; if (p > q) { const s = p; p = q; q = s; } if (p > a) { a = p; ax = 0; } if (q < c) c = q; } else if (ox < b.x0 || ox > b.x1) continue; if (a >= c) continue;
      if (dz) { let p = (b.z0 - oz) / dz, q = (b.z1 - oz) / dz; if (p > q) { const s = p; p = q; q = s; } if (p > a) { a = p; ax = 2; } if (q < c) c = q; } else if (oz < b.z0 || oz > b.z1) continue; if (a >= c) continue;
      if (dy) { let p = -oy / dy, q = (b.h - oy) / dy; if (p > q) { const s = p; p = q; q = s; } if (p > a) { a = p; ax = 1; } if (q < c) c = q; } else if (oy > b.h) continue; if (a >= c) continue;
      if (ax < 0) a = 0; t = a; hit = true; nx = ax === 0 ? (dx > 0 ? -1 : 1) : 0; ny = ax === 1 ? (dy > 0 ? -1 : 1) : 0; nz = ax === 2 ? (dz > 0 ? -1 : 1) : 0; if (ax < 0) ny = 1;
    }
    if (out) { out.hit = hit; out.t = t; out.nx = nx; out.ny = ny; out.nz = nz; } return t;
  }
  clear(ax, ay, az, bx, by, bz) { const dx = bx - ax, dy = by - ay, dz = bz - az, l = hypot(dx, dy, dz); return l < .01 || this.ray(ax, ay, az, dx / l, dy / l, dz / l, l) >= l - .02; }
  sees(a, b) { const y = a.y + eye(a), h = head(b); return this.clear(a.x, y, a.z, b.x, h.y, b.z) || this.clear(a.x, y, a.z, b.x, b.y + .4, b.z); }
  floor(x, z, y, r = .16) { let f = 0; for (const b of this.boxes) if (b.h > f && b.h <= y + .02 && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) f = b.h; return f; }
  // One step of somebody: wx, wz is where they want to go (up to 1), speed how fast.
  move(e, wx, wz, speed, jump, dt) {
    const land = e.y <= this.floor(e.x, e.z, e.y) + .005 && e.vy <= 0, k = 1 - exp(-dt * (land ? 16 : 3.4)); e.vx += (wx * speed - e.vx) * k; e.vz += (wz * speed - e.vz) * k; e.air = !land; if (land) { e.vy = 0; if (jump) { e.vy = JUMP; e.air = true; } }
    const X = this.w / 2 - BODY, Z = this.d / 2 - BODY; let up = 0;
    const block = (x, z) => { let worst = null; for (const b of this.boxes) if (e.y < b.h - .02 && x > b.x0 - BODY && x < b.x1 + BODY && z > b.z0 - BODY && z < b.z1 + BODY) { if (b.h - e.y <= STEP && (land || e.vy < 2)) { up = max(up, b.h); continue; } worst = b; } return worst; };
    let b, x = clamp(e.x + e.vx * dt, -X, X); if ((b = block(x, e.z)) && abs(x - b.x) < abs(e.x - b.x) + 1e-9) { x = e.x; e.vx = 0; } e.x = x;
    let z = clamp(e.z + e.vz * dt, -Z, Z); if ((b = block(e.x, z)) && abs(z - b.z) < abs(e.z - b.z) + 1e-9) { z = e.z; e.vz = 0; } e.z = z;
    if (up > e.y) { const f = this.floor(e.x, e.z, up); if (f > e.y) { e.y = f; if (e.vy < 0) e.vy = 0; } }
    if (!land || e.vy > 0) { e.vy -= FALL * dt; e.y += e.vy * dt; } const f = this.floor(e.x, e.z, e.y + (e.vy <= 0 ? .12 : 0)); if (e.y < f || (e.vy <= 0 && e.y - f < .02)) { if (e.vy < -7) e.thud = true; e.y = f; if (e.vy < 0) e.vy = 0; }
  }

  /* Ways through: a grid, with links for steps, for jumping up and for dropping down. */
  navigate() {
    const W = this.gw = floor(this.w / CELL), D = this.gd = floor(this.d / CELL), n = W * D, H = this.gh = new Float32Array(n), ok = this.ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const [x, z] = this.at(i); let h = 0; for (const b of this.boxes) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) h = max(h, b.h); H[i] = h; let o = abs(x) < this.w / 2 - BODY + .05 && abs(z) < this.d / 2 - BODY + .05 && h < 1.6; for (const b of this.boxes) if (o && b.h > h + STEP && x > b.x0 - BODY - .02 && x < b.x1 + BODY + .02 && z > b.z0 - BODY - .02 && z < b.z1 + BODY + .02) o = false; ok[i] = o ? 1 : 0; }
    // Only what can be walked to from a starting place counts.
    const [sx, sz] = this.map.spawns[0], seen = new Uint8Array(n), todo = [this.cell(sx, sz)]; this.links = Array.from({ length: n }, (_, i) => (ok[i] ? this.link(i) : [])); seen[todo[0]] = 1; while (todo.length) { const i = todo.pop(); for (const [j] of this.links[i]) if (!seen[j]) { seen[j] = 1; todo.push(j); } } this.reach = seen; for (let i = 0; i < n; i++) if (!seen[i]) ok[i] = 0;
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.mark = new Int32Array(n); this.stamp = 0; const r = rng(17); this.spots = []; for (let k = 0; k < 900 && this.spots.length < 26; k++) { const i = floor(r() * n), [x, z] = this.at(i); if (ok[i] && H[i] < 1.4 && this.spots.every(s => hypot(s[0] - x, s[1] - z) > 4)) this.spots.push([x, z]); }
  }
  at(i) { return [(i % this.gw + .5) * CELL - this.w / 2, (floor(i / this.gw) + .5) * CELL - this.d / 2]; }
  cell(x, z) { return clamp(floor((x + this.w / 2) / CELL), 0, this.gw - 1) + clamp(floor((z + this.d / 2) / CELL), 0, this.gd - 1) * this.gw; }
  link(i) {
    const W = this.gw, D = this.gd, x = i % W, z = floor(i / W), H = this.gh, ok = this.ok, out = [], can = (a, b) => a >= 0 && a < W && b >= 0 && b < D && ok[a + b * W] ? a + b * W : -1;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const j = can(x + a, z + b); if (j < 0 || abs(H[j] - H[i]) > STEP) continue; if (a && b && (can(x + a, z) < 0 || can(x, z + b) < 0)) continue; out.push([j, a && b ? 1.414 : 1, 0]); }
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const s of [1, 2]) { const j = can(x + a * s, z + b * s); if (j < 0) continue; const up = H[j] - H[i]; if (up < -STEP) out.push([j, s + 1, 1]); else if (up > STEP && up <= 1.06) out.push([j, s + 5, 2]); }
    return out;
  }
  closest(x, z) { let i = this.cell(x, z); if (this.ok[i]) return i; const cx = i % this.gw, cz = floor(i / this.gw); let best = -1, far = 1e9; for (let r = 1; r < 9 && best < 0; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (max(abs(a), abs(b)) !== r) continue; const u = cx + a, v = cz + b; if (u < 0 || v < 0 || u >= this.gw || v >= this.gd) continue; const j = u + v * this.gw; if (!this.ok[j]) continue; const [px, pz] = this.at(j), l = hypot(px - x, pz - z); if (l < far) { far = l; best = j; } } return best < 0 ? i : best; }
  // The way there, as a few points; `shun` are places to go around: [x, z, how far, how much].
  way(x0, z0, x1, z1, shun) {
    const s = this.closest(x0, z0), e = this.closest(x1, z1), g = this.g, from = this.from, mark = this.mark, m = ++this.stamp * 2, W = this.gw, ex = e % W, ez = floor(e / W), heap = [], est = i => { const a = abs(i % W - ex), b = abs(floor(i / W) - ez); return max(a, b) + .414 * min(a, b); };
    const push = (i, f) => { let k = heap.length; heap.push([f, i]); while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= f) break; heap[k] = heap[p]; k = p; } heap[k] = [f, i]; }, pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; } return top[1]; };
    g[s] = 0; from[s] = -1; mark[s] = m; push(s, est(s)); let found = false;
    while (heap.length) { const i = pop(); if (i === e) { found = true; break; } if (mark[i] === m + 1) continue; mark[i] = m + 1; for (const [j, c, how] of this.links[i]) { if (mark[j] === m + 1 || !this.ok[j]) continue; let q = g[i] + c; if (shun) { const [x, z] = this.at(j); for (const [a, b, r, k] of shun) { const l = hypot(x - a, z - b); if (l < r) q += k * (1 - l / r); } } if (mark[j] === m && q >= g[j]) continue; g[j] = q; from[j] = i; mark[j] = m; push(j, q + est(j)); } }
    if (!found) return []; const cells = []; for (let i = e; i >= 0; i = from[i]) cells.push(i); cells.reverse(); const out = []; let a = 0;
    while (a < cells.length - 1) { let b = a + 1; const jumpy = this.gh[cells[b]] - this.gh[cells[a]] > STEP; if (!jumpy) while (b + 1 < cells.length && b - a < 40 && this.straight(cells[a], cells[b + 1])) b++; const [x, z] = this.at(cells[b]); out.push([x, z, jumpy ? 1 : 0]); a = b; } if (!out.length) out.push([x1, z1, 0]); return out;
  }
  straight(a, b) { const [x0, z0] = this.at(a), [x1, z1] = this.at(b), n = max(1, floor(hypot(x1 - x0, z1 - z0) / .22)); let h = this.gh[a]; for (let k = 1; k <= n; k++) { const i = this.cell(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n); if (!this.ok[i] || abs(this.gh[i] - h) > STEP) return false; h = this.gh[i]; } return true; }
  // Somewhere close where those at `foes` can't see one.
  cover(e, foes, r, far = 9) { let best = null, low = 1e9; for (let k = 0; k < 26; k++) { const a = r() * TAU, l = 1 + r() * far, i = this.closest(e.x + cos(a) * l, e.z + sin(a) * l), [x, z] = this.at(i), y = this.gh[i]; let bad = hypot(x - e.x, z - e.z); for (const f of foes) { const q = hypot(x - f.x, z - f.z); if (this.clear(f.x, (f.y || 0) + EYE, f.z, x, y + 1, z)) bad += 14; if (q < 5) bad += (5 - q) * 2; } if (bad < low) { low = bad; best = [x, z]; } } return best; }
}
const eye = e => (e.slide > 0 ? .62 : e.crouch ? .78 : EYE) * (e.big || 1), head = e => ({ y: e.y + (e.crouch ? .76 : 1.05) * (e.big || 1), r: .43 * (e.big || 1) });

/* ---- Paint in the air ---- */
// Where on a line somebody is met: [how far, whether it's the head], or null.
function meets(ax, ay, az, dx, dy, dz, l, e, r) {
  const b = e.big || 1, at = (y, q) => { const x = e.x - ax, u = y - ay, z = e.z - az, k = x * dx + u * dy + z * dz, off = x * x + u * u + z * z - k * k, w = q * q - off; if (w <= 0) return 1e9; const t = k - sqrt(w); return t > l || k + sqrt(w) < 0 ? 1e9 : max(0, t); };
  const h = head(e), a = at(h.y, h.r + r), c = at(e.y + .4 * b, .35 * b + r), t = min(a, c); return t > l ? null : [t, a <= c + .12];
}
class Shots {
  constructor(place) { this.place = place; this.list = []; this.o = {}; }
  // A shot flies the same way for everyone: its seed says how the pellets spread.
  add(s) {
    const g = WEAPONS[s.w], r = rng(1 + (s.seed % 2147483000)); for (let i = 0; i < 3; i++) r(); let [dx, dy, dz] = s.d; const l = hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; const rx = dz, rz = -dx, rl = hypot(rx, rz) || 1, ux = dy * rz / rl, uy = (dz * rx - dx * rz) / rl, uz = -dy * rx / rl;
    for (let i = 0; i < g.pel; i++) { const a = r() * TAU, q = sqrt(r()) * s.spread, x = cos(a) * q, y = sin(a) * q; this.list.push({ by: s.by, w: s.w, x: s.o[0], y: s.o[1], z: s.o[2], x0: s.o[0], y0: s.o[1], z0: s.o[2], vx: (dx + rx / rl * x + ux * y) * g.speed, vy: (dy + uy * y) * g.speed, vz: (dz + rz / rl * x + uz * y) * g.speed, g: g.g, life: g.life, age: 0, far: 0, c: s.c, r: g.pel > 1 ? .035 : .05 }); }
  }
  toss(s) { this.list.push({ by: s.by, w: 'balloon', x: s.o[0], y: s.o[1], z: s.o[2], x0: s.o[0], y0: s.o[1], z0: s.o[2], vx: s.v[0], vy: s.v[1], vz: s.v[2], g: BALLOON.g, life: BALLOON.fuse, age: 0, far: 0, c: s.c, r: .13 }); }
  step(dt, ents, foes, on) {
    const o = this.o, keep = []; for (const p of this.list) {
      p.age += dt; p.life -= dt; p.vy -= p.g * dt; const v = hypot(p.vx, p.vy, p.vz), l = v * dt, dx = p.vx / v, dy = p.vy / v, dz = p.vz / v; let t = this.place.ray(p.x, p.y, p.z, dx, dy, dz, l, o), who = null, hd = false; const wall = o.hit && t < l, nx = o.nx, ny = o.ny, nz = o.nz;
      for (const e of ents) { if (!e.alive || e.down || e.id === p.by || !foes(p, e)) continue; const m = meets(p.x, p.y, p.z, dx, dy, dz, t, e, p.r); if (m) { t = m[0]; who = e; hd = m[1]; } }
      p.x += dx * t; p.y += dy * t; p.z += dz * t; p.far += t; if (who) on.hit(p, who, hd); else if (wall) on.wall(p, nx, ny, nz); else if (p.life > 0) { keep.push(p); continue; } else if (p.w === 'balloon') on.wall(p, 0, 1, 0);
    } this.list = keep;
  }
}
// How much of its damage a shot still does after flying that far.
const fades = (w, far) => { const g = WEAPONS[w]; return g && g.far ? clamp(g.near - far / g.far, g.low, 1) : 1; };
const splash = (p, e, place) => { const y = e.y + .6, l = max(0, hypot(e.x - p.x, y - p.y, e.z - p.z) - .3); return l > BALLOON.reach || !place.clear(p.x, p.y + .15, p.z, e.x, y, e.z) ? 0 : clamp(1.15 - l / BALLOON.reach, .15, 1); };
// Up at which angle a balloon has to go to come down there; null if it can't.
function lob(dx, dy, far) { const v = BALLOON.speed, g = BALLOON.g, q = v ** 4 - g * (g * far * far + 2 * dy * v * v); return q < 0 ? null : Math.atan((v * v - sqrt(q)) / (g * far)); }

/* ---- The bots ---- */
// Easy, normal, hard: how fast they notice and turn, how far off they aim at first and once settled, how well they lead,
// how long they pause between bursts, how many balloons they throw.
const LEVELS = [
  { react: .62, off0: .21, off1: .072, settle: .75, turn: 3.6, lead: .25, rest: [.45, .9], balloon: .1, flee: 22, head: .05, strafe: .55, speed: 5.1 },
  { react: .4, off0: .13, off1: .043, settle: .55, turn: 5.6, lead: .6, rest: [.25, .6], balloon: .3, flee: 34, head: .15, strafe: .8, speed: 5.8 },
  { react: .27, off0: .085, off1: .027, settle: .42, turn: 8, lead: .85, rest: [.14, .36], balloon: .5, flee: 42, head: .28, strafe: 1, speed: 6.3 },
];
class Bot {
  constructor(id, level, seed) { this.id = id; this.r = rng(1 + abs(seed) % 2147483000); for (let i = 0; i < 5; i++) this.r(); this.L = LEVELS[level]; this.like = [0, 0, 0, 1, 1, 2, 3][floor(this.r() * 7)]; this.arms = new Arms(this.like); this.ph = this.r() * 9; this.nerve = .75 + this.r() * .5; this.mem = new Map(); this.reset(); }
  reset() { this.mem.clear(); this.target = null; this.goal = null; this.path = []; this.lookT = 0; this.thinkT = this.r() * .1; this.planT = 0; this.side = 1; this.sideT = 0; this.burst = 0; this.rest = 0; this.off = this.L.off0; this.stuck = 0; this.wait = 0; this.hide = 0; this.vy = 0; this.arms.fill(); this.arms.w = this.arms.only != null && this.arms.only >= 0 ? this.arms.only : this.like; this.lane = null; this.crouchT = 0; this.wasX = null; }
  // What it does this instant. c: { place, ents, foes(a, b), mode, st, now, sounds, booms, intel, hold (nobody may move yet) }
  step(e, c, dt) {
    const o = { x: 0, z: 0, jump: false, crouch: false, fire: false, balloon: null, hammer: false, use: null }, L = this.L, now = c.now, r = this.r; this.arms.step(dt); this.e = e;
    if ((this.thinkT -= dt) <= 0) { this.look(e, c, .1); this.thinkT += .1; if (this.thinkT < 0) this.thinkT = .1; } if (e.down) return o; if ((this.planT -= dt) <= 0 || !this.goal) { this.plan(e, c); this.planT = .5 + r() * .4; }
    const t = this.target && c.ents.get(this.target), m = t && this.mem.get(t.id), sees = !!m && now - m.seen < .25 && t.alive && !t.down, d = t ? hypot(t.x - e.x, t.z - e.z) : 99; let yaw = e.yaw, pitch = 0, fine = false;
    /* where to look */
    if (sees) {
      const g = this.arms.gun, fly = d / g.speed, ax = t.x + t.vx * fly * L.lead, az = t.z + t.vz * fly * L.lead, h = head(t), ay = this.headed || d < 4 ? h.y : t.y + .55 * (t.big || 1); this.off += (L.off1 - this.off) * (1 - exp(-dt / L.settle));
      const across = abs((t.vx * (t.z - e.z) - t.vz * (t.x - e.x)) / max(1, d)) / max(3, d), wide = this.off * this.nerve * (e.big ? 1 : 1) + across * (1 - L.lead) * .3 + hypot(e.vx, e.vz) * .0022; yaw = atan2(ax - e.x, az - e.z) + wide * sin(now * 2.7 + this.ph) + wide * .4 * sin(now * 7.1 + this.ph * 2); pitch = atan2(ay - e.y - eye(e), max(.3, d)) + wide * .55 * sin(now * 3.6 + this.ph * 3) + (g.g ? .5 * g.g * fly * fly / max(1, d) : 0); fine = true;
    } else {
      this.off = min(L.off0, this.off + dt * .25); const k = this.recent(now, 5), near = k && hypot(k.x - e.x, k.z - e.z) < 16; if (near) { yaw = atan2(k.x - e.x, k.z - e.z); } else if (this.facing && !this.path.length) yaw = this.facing + sin(now * .8 + this.ph) * .5; else { const p = this.path[min(1, this.path.length - 1)] || this.path[0]; yaw = p && hypot(p[0] - e.x, p[1] - e.z) > .6 ? atan2(p[0] - e.x, p[1] - e.z) : hypot(e.vx, e.vz) > .8 ? atan2(e.vx, e.vz) : e.yaw; yaw += sin(now * 1.3 + this.ph) * .35; }
    }
    const dy = wrap(yaw - e.yaw), dp = pitch - e.pitch, turn = L.turn * dt * (fine ? 1 : .6); e.yaw = wrap(e.yaw + clamp(dy * min(1, dt * L.turn * 2.2), -turn, turn)); e.pitch = clamp(e.pitch + clamp(dp * min(1, dt * L.turn * 2.2), -turn, turn), -1.3, 1.3);
    /* weapon */
    const A = this.arms; if (!A.load && !A.swap && A.only == null) { const want = t && (sees || now - m.seen < 2) ? (d < 5 && this.like !== 1 ? 2 : d > 17 ? (this.like === 3 ? 3 : 0) : this.like === 2 && d > 8 ? 0 : this.like === 3 && d < 9 ? 4 : this.like === 1 && d > 13 ? 0 : A.w === 2 && d > 7.5 ? 0 : A.w) : this.like; if (want !== A.w && A.ammo[want] > 0) A.take(want); }
    if (!A.ammo[A.w] || (!sees && A.ammo[A.w] < A.gun.mag * .55 && !(m && now - m.seen < 1.2))) { if (sees && d < 11 && A.ammo[4] && A.w !== 4 && !A.load && A.only == null) A.take(4); else A.reload(); }
    if (sees && !c.hold) {
      const aim = hypot(wrap(atan2(t.x - e.x, t.z - e.z) - e.yaw), 0), good = aim < max(.05 + this.off * .5, .55 / max(1, d)); if (d < HAMMER.reach && abs(t.y - e.y) < 1.2 && aim < .6) o.hammer = true;
      else if (this.burst > 0) { this.burst -= dt; if (good) o.fire = true; } else if ((this.rest -= dt) <= 0 && good) { this.burst = !A.gun.auto ? .12 : (.25 + r() * .5) * (d < 9 ? 1.8 : 1); this.rest = L.rest[0] + r() * (L.rest[1] - L.rest[0]); }
    }
    /* a balloon over the wall, or into a crowd */
    if (!c.hold && A.balloons && (this.throwT = (this.throwT || 1 + r() * 3) - dt) <= 0) {
      this.throwT = 1.2 + r() * 2; const k = sees ? { x: t.x + t.vx * .5, z: t.z + t.vz * .5, y: t.y } : this.recent(now, 2.6); if (k && r() < L.balloon * (sees ? .5 : 1.6)) { const l = hypot(k.x - e.x, k.z - e.z), up = l > 4.6 && l < 12 ? lob(0, (k.y || 0) - e.y - 1, l) : null, mates = [...c.ents.values()].some(x => x !== e && x.alive && !c.foes(e, x) && hypot(x.x - k.x, x.z - k.z) < 2.4 && c.mode === 'zombies' && x.hurtable); if (up !== null && !mates) { const a = atan2(k.x - e.x, k.z - e.z) + (r() - .5) * this.off, b = c.place.boxes.some(q => q.h > 1.8 && !c.place.clear(e.x, e.y + 1.2, e.z, e.x + sin(a) * 1.5, e.y + 1.2 + tan(up + .2) * 1.5, e.z + cos(a) * 1.5)) ? null : up; if (b !== null) o.balloon = [a, b + (sees ? 0 : .22)]; } }
    }
    /* feet */
    if (c.hold) return o; let wx = 0, wz = 0, busy = false; for (const b of c.booms) { const l = hypot(b.x - e.x, b.z - e.z); if (l < 3.2 && c.foes(b.owner || {}, e) && this.L !== LEVELS[0]) { wx += (e.x - b.x) / max(.2, l) * 1.6; wz += (e.z - b.z) / max(.2, l) * 1.6; busy = true; } }
    const use = this.job && this.job(e, c); if (use && !(sees && d < 12 && use !== 'plant')) { o.use = use; o.crouch = true; }
    else if (sees && !this.hide && !this.rush) {
      // Fighting: keep a good distance, and never stand still for long.
      if ((this.sideT -= dt) <= 0) { this.side = r() < .5 ? -1 : 1; this.sideT = .35 + r() * .8; if (r() < .1 && d < 10) o.jump = true; this.crouchT = r() < .12 * L.strafe && d > 7 ? .7 : 0; } this.crouchT -= dt; o.crouch = this.crouchT > 0; const want = A.only === -1 ? .4 : A.gun.fit, nx = (t.x - e.x) / d, nz = (t.z - e.z) / d, fwd = clamp((d - want) / 3, -1, 1) * .75; wx += nx * fwd + nz * this.side * L.strafe; wz += nz * fwd - nx * this.side * L.strafe; const p = c.place, l = hypot(wx, wz) || 1; if (!p.ok[p.cell(e.x + wx / l * .8, e.z + wz / l * .8)] || abs(p.gh[p.cell(e.x + wx / l * .8, e.z + wz / l * .8)] - e.y) > STEP) { this.side = -this.side; this.sideT = .5; if (!busy) { wx = nz * this.side * L.strafe * .8; wz = -nx * this.side * L.strafe * .8; } } this.path = []; this.goalT = 0;
    } else if (this.goal) { const v = this.follow(e, c, dt); if (v) { wx += v[0]; wz += v[1]; o.jump = v[2]; } }
    for (const x of c.ents.values()) if (x !== e && x.alive && !c.foes(e, x)) { const a = e.x - x.x, b = e.z - x.z, l = hypot(a, b); if (l < .95 && l > .01) { wx += a / l * (.95 - l) * 1.6; wz += b / l * (.95 - l) * 1.6; } }
    const l = hypot(wx, wz); if (l > 1) { wx /= l; wz /= l; } if (o.use) wx = wz = 0; o.x = wx; o.z = wz;
    // Going nowhere? Hop, step aside, think again.
    if (this.wasX != null && (this.stuckT = (this.stuckT || 0) + dt) > .7) { this.stuckT = 0; const far = hypot(e.x - this.wasX, e.z - this.wasZ); this.stuck = l > .4 && far < .3 ? this.stuck + 1 : 0; this.wasX = e.x; this.wasZ = e.z; if (this.stuck) { o.jump = true; this.path = []; this.goalT = 0; if (this.stuck > 1) { this.goal = null; this.hide = 0; this.sideT = 0; } } } else if (this.wasX == null) { this.wasX = e.x; this.wasZ = e.z; }
    return o;
  }
  recent(now, secs) { let best = null; for (const m of this.mem.values()) if (m.at && now - m.at < secs && (!best || m.at > best.at)) best = m; return best; }
  // Eyes and ears, ten times a second. It only knows what it could see or hear, or what a teammate calls out.
  look(e, c, dt) {
    const L = this.L, now = c.now, r = this.r; for (const f of c.ents.values()) {
      if (f === e || !c.foes(e, f)) continue; let m = this.mem.get(f.id); if (!f.alive || f.down) { if (m) this.mem.delete(f.id); if (this.target === f.id) this.target = null; continue; } if (!m) this.mem.set(f.id, m = { id: f.id, aware: 0, seen: -9, at: 0, x: 0, z: 0, y: 0 });
      const d = hypot(f.x - e.x, f.z - e.z), a = abs(wrap(atan2(f.x - e.x, f.z - e.z) - e.yaw)); if ((a < 1.1 || d < 2.2) && c.place.sees(e, f)) { m.aware = min(1.4, m.aware + dt / (L.react * (.65 + d / 26) * (a > .6 ? 1.35 : 1) * (f.crouch ? 1.25 : 1) * (now - m.at < 2 ? .6 : 1))); if (m.aware >= 1) { m.seen = m.at = now; m.x = f.x; m.y = f.y; m.z = f.z; c.intel.set(`${e.team}:${f.id}`, { x: f.x, z: f.z, y: f.y, at: now, by: e.id }); } } else { m.aware = max(0, m.aware - dt * .9); const w = !c.solo && c.intel.get(`${e.team}:${f.id}`); if (w && w.by !== e.id && now - w.at < 3 && now - w.at > .7 && w.at > m.at) { m.at = w.at; m.x = w.x + (r() - .5) * 2; m.z = w.z + (r() - .5) * 2; m.y = w.y; } }
    }
    for (const s of c.sounds) { if (s.t <= (this.heardT || 0)) continue; const f = c.ents.get(s.by); if (!f || !c.foes(e, f) || !f.alive) continue; const d = hypot(s.x - e.x, s.z - e.z), m = this.mem.get(f.id); if (m && d < 19 && now - m.at > .5) { m.at = now; m.x = s.x + (r() - .5) * d * .3; m.z = s.z + (r() - .5) * d * .3; m.y = 0; } } this.heardT = now;
    if (e.hurtBy && now - e.hurtAt < .3) { const f = c.ents.get(e.hurtBy), m = f && this.mem.get(f.id); if (m && now - m.at > .3) { m.at = now; m.x = f.x + (r() - .5) * 2; m.z = f.z + (r() - .5) * 2; m.y = f.y; m.aware = max(m.aware, .5); } }
    let best = null, low = 1e9; for (const m of this.mem.values()) { if (now - m.seen > 1.6) continue; const f = c.ents.get(m.id); if (!f) continue; const s = hypot(f.x - e.x, f.z - e.z) + (now - m.seen > .3 ? 12 : 0) + (f.hp > 45 ? 3 : 0) - (m.id === this.target ? 3.5 : 0) - (e.hurtBy === m.id && now - e.hurtAt < 2 ? 3 : 0); if (s < low) { low = s; best = m.id; } }
    if (best !== this.target) { this.target = best; if (best) { this.off = max(this.off, L.off0 * (.6 + r() * .7)); this.headed = r() < L.head; this.burst = 0; this.rest = r() * .12; } }
  }
  go(x, z, lane) { if (!this.goal || hypot(this.goal[0] - x, this.goal[1] - z) > 1.2) { this.goal = [x, z]; this.path = []; this.goalT = 0; this.lane = lane || null; } }
  follow(e, c, dt) {
    const p = c.place, [gx, gz] = this.goal, far = hypot(gx - e.x, gz - e.z); if (far < .5) { this.path = []; return null; }
    if ((this.goalT = (this.goalT || 0) - dt) <= 0 || !this.path.length) { if (c.ways > 0) { c.ways--; this.path = p.way(e.x, e.z, gx, gz, this.lane); this.goalT = 2.5 + this.r(); if (!this.path.length) { this.goal = null; return null; } } else if (!this.path.length) return null; }
    let n = this.path[0]; while (this.path.length > 1 && hypot(n[0] - e.x, n[1] - e.z) < .4) { this.path.shift(); n = this.path[0]; } const dx = n[0] - e.x, dz = n[1] - e.z, l = hypot(dx, dz) || 1; return [dx / l, dz / l, !!n[2] && l < 1.5];
  }
  // What to be doing: a new look at it every half a second or so.
  plan(e, c) {
    const now = c.now, r = this.r, L = this.L, p = c.place; this.job = null; this.rush = false; this.facing = null; const hot = this.recent(now, 6), inSight = [...this.mem.values()].filter(m => now - m.seen < 1).map(m => c.ents.get(m.id)).filter(Boolean);
    if (c.mode === 'zombies') return this.help(e, c, inSight);
    if (this.hide && (now > this.hide || e.hp > 85)) this.hide = 0; if (!this.hide && inSight.length && (e.hp < L.flee * this.nerve || (this.arms.load > .7 && inSight.length > 1)) && r() < .8) { const s = p.cover(e, inSight, r); if (s) { this.hide = now + 3 + r() * 3; this.go(...s); return; } } if (this.hide) return;
    if (c.mode === 'snd') { if (this.bomb(e, c, inSight, hot)) return; }
    if (hot && hypot(hot.x - e.x, hot.z - e.z) < 24) { const lane = r() < .45 && !this.lane ? [[(hot.x + e.x) / 2, (hot.z + e.z) / 2, 5, 6]] : this.lane; this.go(hot.x, hot.z, lane); if (hypot(hot.x - e.x, hot.z - e.z) < 1.5) hot.at = 0; return; }
    if (this.goal && hypot(this.goal[0] - e.x, this.goal[1] - e.z) > 1.2 && now < (this.roamT || 0)) return; const mates = c.solo ? [] : [...c.ents.values()].filter(x => x !== e && x.alive && x.team === e.team), s = p.spots.map(q => [q, r() * 9 + abs(hypot(q[0] - e.x, q[1] - e.z) - 9) * .5 + (mates.length ? min(14, ...mates.map(x => hypot(x.x - q[0], x.z - q[1]))) * .35 : 0) + (abs(q[0]) > p.w / 2 - 4 ? 4 : 0)]).sort((a, b) => a[1] - b[1])[0]; this.roamT = now + 8; this.go(...s[0]);
  }
  // Search and destroy: attack one place together, guard both, hurry when the glitter bomb ticks.
  bomb(e, c, inSight, hot) {
    const b = c.st.bomb, sites = c.place.map.sites, now = c.now, r = this.r; if (!b) return false; const mates = [...c.ents.values()].filter(x => x.alive && x.team === e.team), i = mates.findIndex(x => x.id === e.id), att = e.team === c.st.attack, spot = (s, far) => { const k = `${s[0]},${s[1]},${c.st.round}`; if (this.postK !== k) { this.postK = k; let best = null, low = 1e9; for (let n = 0; n < 24; n++) { const a = r() * TAU, l = 2 + r() * far, q = c.place.closest(s[0] + cos(a) * l, s[1] + sin(a) * l), [x, z] = c.place.at(q), v = (c.place.clear(x, 1, z, s[0], .8, s[1]) ? 0 : 8) + mates.reduce((t, m) => t + (m.id !== e.id && hypot(m.x - x, m.z - z) < 2 ? 4 : 0), 0) + r() * 3; if (v < low) { low = v; best = [x, z]; } } this.post = best; } return this.post; };
    const on = (x, z, l) => hypot(e.x - x, e.z - z) < l;
    if (att) {
      if (b.site >= 0) { const q = spot(b.p, 6); if (inSight.length) return false; this.go(...q); if (on(...q, 1)) this.facing = atan2(-b.p[0] + (r() - .5) * 8, -b.p[1]); return true; }
      if (b.by === e.id) { const s = sites[b.plan], late = c.st.left < 40; const ahead = mates.filter(m => m.id !== e.id && hypot(m.x - s[0], m.z - s[1]) < 8).length; if (on(...s, 1.6)) { this.go(...s); if (on(...s, 1.4)) { this.job = () => 'plant'; this.rush = true; } return true; } if (hot && !late && inSight.length) return false; if (!late && mates.length > 1 && !ahead && on(...s, 10)) { this.goal = [e.x, e.z]; return true; } this.go(...s, i % 2 ? [[0, 0, 6, 5]] : null); return true; }
      if (!b.by) { let who = null, low = 1e9; for (const m of mates) { const l = hypot(m.x - b.p[0], m.z - b.p[1]); if (l < low) { low = l; who = m; } } if (who && who.id === e.id) { this.go(...b.p); return true; } } if (inSight.length || (hot && now - hot.at < 2.5)) return false; this.go(...spot(sites[b.plan], 4), i % 2 ? [[0, 0, 6, 5]] : null); return true;
    }
    if (b.site >= 0) {
      const close = mates.slice().sort((x, y) => hypot(x.x - b.p[0], x.z - b.p[1]) - hypot(y.x - b.p[0], y.z - b.p[1]))[0], mine = close && close.id === e.id; if (mine || on(...b.p, 1.8)) { if (inSight.length && c.st.left > 9) return false; this.go(...b.p); if (on(...b.p, 1.7) && mine) { this.job = () => 'defuse'; this.rush = c.st.left < 9; } return true; } if (inSight.length) return false; this.go(...spot(b.p, 4)); return true;
    }
    if (inSight.length) return false; const seen = [0, 0]; for (const [k, m] of c.intel) if (k.startsWith(e.team + ':') && now - m.at < 5) seen[hypot(m.x - sites[0][0], m.z - sites[0][1]) < hypot(m.x - sites[1][0], m.z - sites[1][1]) ? 0 : 1]++;
    let s = (i + c.st.round) % 2; if (seen[1 - s] >= 2 && !seen[s] && (i > 1 || mates.length < 3)) s = 1 - s; if (hot && now - hot.at < 2.5 && hypot(hot.x - sites[s][0], hot.z - sites[s][1]) < 9) return false; const q = spot(sites[s], 5); this.go(...q); if (on(...q, 1)) this.facing = atan2(-1, (r() - .5) * 1.2 - sites[s][1] * .05); return true;
  }
  // Beside people against the zombies: stay near them, keep away from arms, help up whoever is down.
  help(e, c, inSight) {
    const all = [...c.ents.values()], us = all.filter(x => x.team === e.team && x.id !== e.id && x.alive), down = us.filter(x => x.down).sort((a, b) => hypot(a.x - e.x, a.z - e.z) - hypot(b.x - e.x, b.z - e.z))[0], bad = all.filter(x => x.z0 && x.alive), close = bad.filter(z => hypot(z.x - e.x, z.z - e.z) < 3.6), p = c.place;
    if (down && !close.length && !us.some(x => x.useOn === down.id)) { this.go(down.x, down.z); this.rush = true; if (hypot(down.x - e.x, down.z - e.z) < 1.9) this.job = () => down.id; return; }
    if (close.length) { let best = null, low = 1e9; for (let k = 0; k < 14; k++) { const a = k / 14 * TAU, q = p.closest(e.x + cos(a) * 6, e.z + sin(a) * 6), [x, z] = p.at(q); let s = 0; for (const b of bad) { const l = hypot(b.x - x, b.z - z); s += 30 / (1 + l * l * .3); const m = hypot(b.x - (x + e.x) / 2, b.z - (z + e.z) / 2); s += 24 / (1 + m * m); } if (min(p.w / 2 - abs(x), p.d / 2 - abs(z)) < 2) s += 4; if (s < low) { low = s; best = [x, z]; } } this.rush = true; this.goal = null; this.go(...best); return; }
    const lead = us.find(x => !x.bot && !x.down) || us[0]; if (lead && hypot(lead.x - e.x, lead.z - e.z) > 6) { this.go(lead.x + (this.r() - .5) * 5, lead.z + (this.r() - .5) * 5); return; } if (inSight.length) return; if (!this.goal || hypot(this.goal[0] - e.x, this.goal[1] - e.z) < 1) { const a = this.r() * TAU, q = p.at(p.closest(e.x + cos(a) * 4, e.z + sin(a) * 4)); this.go(...q); }
  }
}

/* ---- Sleepyheads ---- */
class Zombie {
  constructor(id, kind, seed) { this.id = id; this.kind = kind; this.r = rng(1 + abs(seed) % 2147483000); for (let i = 0; i < 5; i++) this.r(); this.arms = null; this.reset(); }
  reset() { this.path = []; this.t = this.r(); this.wind = 0; this.cool = .5; this.target = null; this.stuckT = 0; this.x = null; this.ph = this.r() * 9; }
  step(e, c, dt) {
    const o = { x: 0, z: 0, jump: false, bite: null, up: false }, r = this.r; if (c.freeze || !c.live) return o; let best = null, low = 1e9; for (const f of c.ents.values()) if (f.alive && !f.down && f.team !== e.team) { const l = hypot(f.x - e.x, f.z - e.z) - (f.id === this.target ? 2.5 : 0); if (l < low) { low = l; best = f; } } if (!best) return o; this.target = best.id;
    const d = hypot(best.x - e.x, best.z - e.z), p = c.place, reach = this.kind === 'big' ? 1.65 : 1.2; this.cool -= dt; let gx = best.x, gz = best.z; if (this.kind === 'fast' && d > 3) { gx += best.vx * .7; gz += best.vz * .7; }
    // It lifts its arms first: step back in time and it misses.
    if (this.wind > 0) { o.up = true; this.wind -= dt; if (this.wind <= 0) { this.cool = .8 + r() * .4; if (d < reach + .5 && abs(best.y - e.y) < 2.6) o.bite = best.id; } e.yaw += clamp(wrap(atan2(best.x - e.x, best.z - e.z) - e.yaw), -3 * dt, 3 * dt); return o; } if (d < reach && this.cool <= 0 && abs(best.y - e.y) < 2.6) { this.wind = this.kind === 'fast' ? .36 : .5; return o; }
    if ((this.t -= dt) <= 0) { this.t = .6 + r() * .5 + d * .03; const a = p.closest(e.x, e.z), b = p.closest(gx, gz); if (d < 9 && p.straight(a, b)) this.path = []; else if (c.ways > 0) { c.ways--; this.path = p.way(e.x, e.z, gx, gz); } else this.t = .05; }
    while (this.path.length > 1 && hypot(this.path[0][0] - e.x, this.path[0][1] - e.z) < .4) this.path.shift(); const n = this.path[0]; let dx = (n ? n[0] : gx) - e.x, dz = (n ? n[1] : gz) - e.z, l = hypot(dx, dz) || 1; dx /= l; dz /= l; if (d < reach * .8) dx = dz = 0; if (n && n[2] && l < 1.4) o.jump = true;
    for (const x of c.ents.values()) if (x !== e && x.z0 && x.alive) { const a = e.x - x.x, b = e.z - x.z, q = hypot(a, b); if (q < 1 && q > .01) { dx += a / q * (1 - q) * 1.5; dz += b / q * (1 - q) * 1.5; } } if (this.kind !== 'fast') { const s = sin(c.now * 1.7 + this.ph) * .22; [dx, dz] = [dx + dz * s, dz - dx * s]; }
    l = hypot(dx, dz); if (l > 1) { dx /= l; dz /= l; } o.x = dx; o.z = dz; if (l > .1) e.yaw = wrap(e.yaw + clamp(wrap(atan2(dx, dz) - e.yaw), -5 * dt, 5 * dt)); e.pitch = 0;
    if ((this.stuckT += dt) > .8) { this.stuckT = 0; if (this.x != null && l > .3 && hypot(e.x - this.x, e.z - this.zz) < .25) { o.jump = true; this.t = 0; this.path = []; } this.x = e.x; this.zz = e.z; } return o;
  }
  speed(wave) { return { nap: 2.8 + min(2.6, wave * .28), fast: 5.4 + min(1.1, wave * .1), big: 2.8 + min(1.6, wave * .14) }[this.kind]; }
}

/* ---- A fight, as one browser runs it: moves its own player (and the bots, when it's the one asked to), flies the
        paint, says what was hit, and takes in what the server and the others say. ---- */
const near0 = (a, b) => { const d = (a - b) % 1e8; return d > 5e7 ? d - 1e8 : d < -5e7 ? d + 1e8 : d; };
const BIG = { nap: 1, fast: .86, big: 1.45 }, RUN = 5.7, SPRINT = 7.9, SLIDE = { from: 11.6, to: 5, long: .72, rest: .3 }, F = { crouch: 1, air: 2, aim: 4, load: 8, busy: 16, up: 32, slide: 64 };
class Fight {
  constructor(me, on) { this.me = me; this.on = on || (() => {}); this.ents = new Map(); this.st = null; this.since = -1; this.out = []; this.brains = new Map(); this.place = null; this.shots = null; this.sounds = []; this.intel = new Map(); this.arms = new Arms(); this.now = 0; this.shift = null; this.t0 = null; this.fx = [0, 0, 0, 0]; this.tab = {}; this.seed = 1 + (Math.random() * 1e9 | 0); this.maps = null; this.using = {}; }
  get mine() { return this.ents.get(this.me); }
  get runner() { return !!this.st && this.st.runner === this.me; }
  foes(a, b) { return a.id !== b.id && (this.st.mode === 'ffa' || this.st.mode === 'gun' || a.team !== b.team); }
  // Gun game: which step of the ladder somebody is on, and the gun that goes with it.
  rung(id) { return min(LADDER.length - 1, (this.tab[id] || [])[4] || 0); }
  ladder() {
    const on = this.st && this.st.mode === 'gun', lock = (A, id) => A.lock(on ? LADDER[this.rung(id)] : null); if (lock(this.arms, this.me)) this.on('swap', {});
    for (const [id, b] of this.brains) if (b.arms) lock(b.arms, id);
  }
  owns(e) { return e.id === this.me || (e.bot && this.runner); }
  secs(ms) { return near0(ms, this.t0) / 1000; }
  // How long until the clock on the server gets there.
  get left() { return this.st && this.st.ends ? max(0, this.secs(this.st.ends) - this.now - this.shift) : 0; }
  /* what goes out */
  row(e) { return { l: e.life, p: [e.x, e.y, e.z].map(v => Math.round(v * 100) / 100), r: [Math.round(e.yaw * 1000) / 1000, Math.round(e.pitch * 1000) / 1000], f: (e.crouch ? F.crouch : 0) | (e.air ? F.air : 0) | (e.aim ? F.aim : 0) | (e.load ? F.load : 0) | (e.useOn ? F.busy : 0) | (e.up ? F.up : 0) | (e.slide > 0 ? F.slide : 0), w: e.w, u: e.useOn || null }; }
  send(hidden) { const e = this.mine, b = { op: 'sync', since: this.since, sv: this.st ? this.st.sv : 0, hidden: !!hidden, ev: this.out.splice(0, 60) }; if (e && e.life) b.me = this.row(e); if (this.runner) { b.bots = {}; for (const x of this.ents.values()) if (x.bot && x.alive) b.bots[x.id] = this.row(x); } return b; }
  say(x) { if (x.k === 'h' && x.w === 'shotgun') { const o = this.out.find(y => y.k === 'h' && y.w === x.w && y.to === x.to && y.by === x.by); if (o) { o.f = min(1, o.f + x.f); return; } } this.out.push(x); }
  /* what comes in; `took` is how long the answer was on its way */
  take(v, now, took = 0) {
    if (this.t0 == null) this.t0 = v.t; const s = this.secs(v.t) + took / 2 - now; this.shift = this.shift == null || abs(s - this.shift) > .5 ? s : this.shift + (s - this.shift) * .1;
    if (v.st) this.state(v.st); this.tab = v.tab; this.fx = v.fx; this.fxAt = now; this.ladder();
    for (const [id, r] of Object.entries(v.rows)) {
      const e = this.ents.get(id); if (!e) continue; const [hp, life, x, y, z, yaw, pitch, f, w, at, bits, use] = r, fresh = life !== e.life; e.alive = hp >= 0; e.hp = max(0, hp); e.down = !!(bits & 2); e.safe = !!(bits & 4); e.used = use; if (fresh) { e.life = life; Object.assign(e, { x, y, z, yaw, pitch, vx: 0, vy: 0, vz: 0, buf: [], hurtBy: null, useOn: null, air: false, crouch: false, slide: 0, sprint: false }); if (id === this.me) this.arms.fill(); const b = this.brains.get(id); if (b) b.reset(); }
      if (this.owns(e)) continue; e.w = w; e.crouch = !!(f & F.crouch); e.air = !!(f & F.air); e.aim = !!(f & F.aim); e.load = !!(f & F.load); e.busy = !!(f & F.busy); e.up = !!(f & F.up); e.slide = f & F.slide ? 1 : 0; const t = this.secs(at), last = e.buf[e.buf.length - 1]; if (!last || t > last[0] + .001) { e.buf.push([t, x, y, z, yaw, pitch]); if (e.buf.length > 12) e.buf.shift(); }
    }
    for (const [n, , x] of v.ev) { if (n > this.since) this.heard(x, now); } this.since = v.en;
  }
  state(st) {
    const was = this.st; this.st = st; if (!this.place || this.place.id !== st.map) { this.place = new Place(this.maps[st.map]); this.place.id = st.map; this.shots = new Shots(this.place); this.brains.clear(); this.on('map', { map: st.map }); }
    for (const id of [...this.ents.keys()]) if (!st.who[id]) { this.ents.delete(id); this.brains.delete(id); this.on('gone', { id }); }
    for (const [id, w] of Object.entries(st.who)) { let e = this.ents.get(id); if (!e) this.ents.set(id, e = { id, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, life: 0, hp: 0, alive: false, down: false, w: 0, buf: [], at: -9, big: BIG[w.z] || 1 }); Object.assign(e, { name: w.name, team: w.team, bot: w.bot, z0: !!w.z, kind: w.z, max: w.max, look: w.look }); }
    if (was && (was.n !== st.n || was.round !== st.round)) { this.intel.clear(); this.shots.list = []; } if (was && was.runner !== st.runner) for (const e of this.ents.values()) e.buf = []; this.on('state', { was, st });
  }
  heard(x, now) {
    if (x.k === 's') { this.shoot(x, false); return; } if (x.k === 'g') { this.shots.toss({ ...x, c: x.by }); this.on('toss', x); return; }
    if (x.k === 'm') { this.on('swing', x); const e = this.mine, z = this.ents.get(x.by); if (x.to === this.me && e && z && hypot(z.x - e.x, z.z - e.z) < (x.w === 'bigbite' ? 2.6 : 2.2)) this.say({ k: 'h', by: x.by, to: this.me, w: x.w, life: e.life, f: 1 }); return; }
    if (x.k === 'hurt') { const e = this.ents.get(x.id); if (e) { e.hurtBy = x.by; e.hurtAt = now; } } if (x.k === 'ko' && x.id === this.me) this.arms.load = 0; if (x.k === 'drop' && x.what === 'balloon') { this.arms.fill(); for (const b of this.brains.values()) if (b.arms) b.arms.fill(); } this.on(x.k, x);
  }
  shoot(s, own) { this.shots.add({ ...s, c: s.by }); this.sounds.push({ x: s.o[0], z: s.o[2], by: s.by, t: this.now }); if (this.sounds.length > 40) this.sounds.shift(); this.on('shot', { ...s, own }); }
  /* somebody of ours pulls the trigger */
  fire(e, arms, aim) {
    const ey = e.y + eye(e), cp = cos(e.pitch), d = [sin(e.yaw) * cp, sin(e.pitch), cos(e.yaw) * cp], spread = arms.fire(hypot(e.vx, e.vz) > 1.5 || e.air, aim), s = { k: 's', w: GUNS[arms.w], o: [e.x, ey, e.z].map(v => Math.round(v * 100) / 100), d: d.map(v => Math.round(v * 1e4) / 1e4), spread: Math.round(spread * 1e4) / 1e4, seed: this.seed = (this.seed * 48271) % 2147483647 }; if (e.id !== this.me) s.by = e.id; this.say(s); this.shoot({ ...s, by: e.id }, e.id === this.me); e.shotAt = this.now;
  }
  throw(e, yaw, up) { const v = BALLOON.speed, c = cos(up), s = { k: 'g', o: [e.x + sin(yaw) * .3, e.y + eye(e), e.z + cos(yaw) * .3], v: [sin(yaw) * c * v, sin(up) * v, cos(yaw) * c * v] }; s.o = s.o.map(q => Math.round(q * 100) / 100); s.v = s.v.map(q => Math.round(q * 100) / 100); if (e.id !== this.me) s.by = e.id; this.say(s); this.shots.toss({ ...s, by: e.id, c: e.id }); this.on('toss', { ...s, by: e.id }); }
  // A hammer or an arm: whoever is right in front of it.
  swing(e, w, to) {
    let hit = to ? this.ents.get(to) : null; if (!hit) { let low = HAMMER.reach; for (const f of this.ents.values()) if (f.alive && !f.down && this.foes(e, f)) { const d = hypot(f.x - e.x, f.z - e.z) - ((f.big || 1) - 1) * .4; if (d < low && abs(f.y - e.y) < 1.3 && (d < .6 || abs(wrap(atan2(f.x - e.x, f.z - e.z) - e.yaw)) < .8)) { low = d; hit = f; } } }
    const s = { k: 'm', w }; if (e.id !== this.me) s.by = e.id; if (hit) s.to = hit.id; this.say(s); this.on('swing', { ...s, by: e.id }); e.swungAt = this.now; if (hit) this.judge(e.id, hit, w, 1, false, true);
  }
  // Who says so: the shooter for their own, whoever is hit when it's a bot's, the bots' own browser between bots.
  judge(by, e, w, f, hd, own) { const s = this.ents.get(by), me = by === this.me, mine = me || (s && s.bot && (e.id === this.me || (e.bot && this.runner))); if (!s || (own && !me && !e.bot && e.id !== this.me)) return; if (mine) { const x = { k: 'h', to: e.id, w, life: e.life, f: Math.round(f * 100) / 100, h: hd ? 1 : 0 }; if (!me) x.by = by; this.say(x); } if (me) this.on('mark', { e, head: hd, w }); }
  step(dt, now, inp) {
    this.now = now; if (!this.st || !this.place) return; const live = this.st.phase === 'live', hold = this.st.phase === 'count' && this.st.mode !== 'zombies', view = now + this.shift - .17;
    for (const e of this.ents.values()) if (!this.owns(e) && e.alive) { const b = e.buf; if (!b.length) continue; let i = b.length - 1; while (i > 0 && b[i][0] > view) i--; const p = b[i], q = b[i + 1] || p, k = q === p ? 0 : clamp((view - p[0]) / (q[0] - p[0]), 0, 1), x = p[1] + (q[1] - p[1]) * k, y = p[2] + (q[2] - p[2]) * k, z = p[3] + (q[3] - p[3]) * k, g = 1 - exp(-dt * 20), far = hypot(x - e.x, z - e.z) > 4; const nx = far ? x : e.x + (x - e.x) * g, nz = far ? z : e.z + (z - e.z) * g; if (!far) { const s = 1 - exp(-dt * 9); e.vx += ((nx - e.x) / dt - e.vx) * s; e.vz += ((nz - e.z) / dt - e.vz) * s; } e.x = nx; e.z = nz; e.y += (y - e.y) * g; e.yaw = wrap(e.yaw + wrap(p[4] + wrap(q[4] - p[4]) * k - e.yaw) * g); e.pitch += (p[5] + (q[5] - p[5]) * k - e.pitch) * g; }
    let rest = min(dt, .25); while (rest > 1e-4) { const h = min(rest, 1 / 40); rest -= h; this.tick(h, now - rest, inp, live, hold); }
  }
  tick(dt, now, inp, live, hold) {
    const st = this.st, p = this.place, me = this.mine, busy = ['live', 'count', 'between'].includes(st.phase); this.arms.step(dt);
    const c = { place: p, ents: this.ents, foes: (a, b) => this.foes(a, b), mode: st.mode, solo: st.mode === 'ffa' || st.mode === 'gun', now, hold, live, sounds: this.sounds, intel: this.intel, ways: 2, freeze: this.fx[1] - (now - this.fxAt) > 0, booms: this.shots.list.filter(s => s.w === 'balloon').map(s => ({ x: s.x, z: s.z, owner: this.ents.get(s.by) })), st: { bomb: st.bomb, attack: st.attack, round: st.round, left: this.left } };
    if (me && me.alive && busy) { const o = inp && inp.brain ? this.auto(me, inp.brain, c, dt) : inp; if (o) this.own(me, o, dt, hold); }
    if (this.runner && busy) for (const e of [...this.ents.values()]) {
      if (!e.bot || !e.alive) continue; let b = this.brains.get(e.id); if (!b) this.brains.set(e.id, b = e.z0 ? new Zombie(e.id, e.kind, this.seed + e.id.length * 77 + parseInt(e.id.slice(1), 10) * 991) : new Bot(e.id, st.level, this.seed + parseInt(e.id.slice(1), 10) * 7919)); if (!e.z0 && st.mode === 'gun' && b.arms.lock(LADDER[this.rung(e.id)])) b.reset();
      if (e.z0) { const o = b.step(e, c, dt); p.move(e, o.x, o.z, c.freeze ? 0 : b.speed(st.wave), o.jump, dt); e.up = o.up; if (o.bite) this.swing(e, e.kind === 'big' ? 'bigbite' : 'bite', o.bite); continue; }
      const o = b.step(e, c, dt); this.act(e, b.arms, o, dt, hold, b.L.speed);
    }
    this.shots.step(dt, [...this.ents.values()], (s, e) => { const o = this.ents.get(s.by); return !!o && this.foes(o, e); }, { hit: (s, e, hd) => { if (s.w === 'balloon') this.pop(s); else { this.judge(s.by, e, s.w, s.w === 'shotgun' ? fades(s.w, s.far) * .125 : fades(s.w, s.far), hd && s.w !== 'shotgun'); this.on('splat', { s, e, head: hd }); } }, wall: (s, nx, ny, nz) => { if (s.w === 'balloon') this.pop(s); else this.on('splat', { s, nx, ny, nz }); } });
  }
  pop(s) { this.on('pop', { s }); const by = this.ents.get(s.by); if (by) for (const e of this.ents.values()) if (e.alive && !e.down && this.foes(by, e)) { const k = splash(s, e, this.place); if (k) this.judge(s.by, e, 'balloon', k, false); } }
  act(e, arms, o, dt, hold, speed) {
    e.rest = max(0, (e.rest || 0) - dt); if (e.slide > 0) { e.slide = e.air || e.down || hold ? 0 : max(0, e.slide - dt); if (!e.slide) e.rest = 3; }
    else if (!e.rest && !e.air && !e.down && !hold && !o.use && !o.crouch && hypot(e.vx, e.vz) > speed * .9 && (e.rest = .5, this.brains.get(e.id).r() < (speed > 5.5 ? .16 : .06))) { const l = hypot(o.x, o.z) || 1; e.slide = SLIDE.long; e.sx = o.x / l; e.sz = o.z / l; if (!this.place.clear(e.x, e.y + .4, e.z, e.x + e.sx * 4, e.y + .4, e.z + e.sz * 4)) e.slide = 0; else this.on('slide', { by: e.id }); }
    e.w = arms.w; e.load = arms.load > 0; e.crouch = (o.crouch || e.slide > 0) && !e.air; e.aim = o.fire; e.useOn = hold ? null : o.use; if (e.down) { e.vx = e.vz = 0; e.useOn = null; return; } this.place.move(e, hold ? 0 : o.x, hold ? 0 : o.z, e.slide > 0 ? 8.6 : speed * arms.gun.move * (e.crouch ? .55 : 1), o.jump && !hold, dt); if (hold || e.useOn) return;
    if (o.hammer && arms.swing()) this.swing(e, 'hammer'); else if (o.balloon && arms.throws()) this.throw(e, ...o.balloon); else if (o.fire && arms.ready()) this.fire(e, arms, false);
  }
  auto(e, b, c, dt) { b.arms = this.arms; const o = b.step(e, c, 0.0001 + dt); return { ...o, yaw: e.yaw, pitch: e.pitch, brainy: true, speed: b.L.speed }; }
  // Running on without shooting turns into a sprint by itself; `slide` out of one is a slide (thumbs and gamepads have one button for that and crouching). A jump keeps its speed.
  dash(e, o, dt, hold) {
    const ahead = o.x * sin(e.yaw) + o.z * cos(e.yaw), go = !hold && !o.speed && !e.useOn && ahead > .55 && !o.aim && !o.fire && !(o.crouch && !o.slid && !(e.slide > 0)); if (!o.crouch) o.slid = false; e.rest = max(0, (e.rest || 0) - dt); e.go = go ? (e.go || 0) + dt : 0; const press = o.slide && !e.pressed; e.pressed = !!o.slide;
    if (press && !e.air && !(e.slide > 0) && !e.rest && !hold && !e.useOn && !o.speed && hypot(e.vx, e.vz) > RUN * .85 && hypot(o.x, o.z) > .5) { const l = hypot(o.x, o.z); e.slide = SLIDE.long; e.sx = o.x / l; e.sz = o.z / l; e.sprint = false; this.on('slide', {}); return; }
    if (e.slide > 0) { e.slide -= dt; const l = hypot(o.x, o.z); if (l > .3) { const k = min(1, dt * 1.6); e.sx += (o.x / l - e.sx) * k; e.sz += (o.z / l - e.sz) * k; const n = hypot(e.sx, e.sz) || 1; e.sx /= n; e.sz /= n; } if (e.slide <= 0 || hypot(e.vx, e.vz) < 2.5 && e.slide < SLIDE.long - .15 || (!o.slide && e.slide < SLIDE.long - .3)) { e.slide = 0; e.rest = SLIDE.rest; o.slid = !!o.slide && !!o.crouch && l > .3; e.go = 1; } return; }
    e.sprint = e.go > .14 && (!e.air || e.sprint);
  }
  own(e, o, dt, hold) {
    const A = this.arms; e.yaw = o.yaw; e.pitch = o.pitch; e.w = A.w; e.load = A.load > 0; if (e.down) { e.vx = e.vz = 0; e.useOn = null; e.crouch = e.sprint = false; e.slide = 0; return; } e.aim = !!o.aim; this.dash(e, o, dt, hold); e.crouch = e.slide > 0 || (!!o.crouch && !o.slid && (!e.air || e.crouch)); e.useOn = hold ? null : o.use || null; if (o.swap != null) { if (A.take(o.swap)) this.on('swap', {}); o.swap = null; } if (o.reload) { if (A.reload()) this.on('load', {}); o.reload = false; }
    const s = e.slide > 0, still = hold || e.useOn, q = 1 - e.slide / SLIDE.long, v = s ? SLIDE.from + (SLIDE.to - SLIDE.from) * q * q : (o.speed || (e.sprint ? SPRINT : RUN)) * A.gun.move * (e.crouch ? .55 : 1) * (e.aim ? .78 : 1); this.place.move(e, still ? 0 : s ? e.sx : o.x, still ? 0 : s ? e.sz : o.z, v, o.jump && !hold, dt); if (s && e.air && o.jump) { e.slide = 0; e.rest = SLIDE.rest; } if (o.jump && !o.held) o.jump = false; if (hold || e.useOn) return;
    if (o.hammer || (o.fire && A.only === -1)) { if (A.swing()) this.swing(e, 'hammer'); o.hammer = false; } else if (o.balloon) { if (A.throws()) this.throw(e, ...(o.brainy ? o.balloon : [e.yaw, min(1.4, e.pitch + .28)])); o.balloon = null; } else if (o.fire) { if (A.ready()) { this.fire(e, A, e.aim); this.on('kick', {}); } else if (!A.ammo[A.w] && !A.load && !A.swap && !A.hit && A.reload()) this.on('load', {}); }
    if (!A.ammo[A.w] && !A.load && !A.cool && !A.hit && A.reload()) this.on('load', {});
  }
}

root.AXArenaSim = { Fight, SPRAY, kickOf, RUN, SPRINT, SLIDE, WEAPONS, GUNS, LADDER, HAMMER, BALLOON, Arms, Place, Shots, Bot, Zombie, LEVELS, meets, fades, splash, lob, eye, head, wrap, rng, EYE };
})();
