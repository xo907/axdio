/* Axdio — Games on the party planet (loaded by party.js, between world.js and planet.js).
   Four tables stand in a clearing: tic-tac-toe, chess, pool and an upright four-in-a-row frame. Walk up, sit down, and the camera goes over the board;
   everyone else sees the pieces and balls move where they stand. The server knows the rules and has the last word
   (/api/party/<id>/game). A table is played the same way with a mouse, a finger or the keyboard. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Games) return;
const { U, UI, REDUCED, esc, clamp, haptic, api } = AX, { S, clean: mat, merge, put, as, rbox, lump } = G;
const { near, toward, P, POLE } = AX.World, V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, sqrt, exp, hypot } = Math;
const NAMES = { ttt: 'tic-tac-toe', chess: 'chess', pool: 'pool', four: 'four in a row' }, COL = ['#ff6f8f', '#3fa9d8'];
const COLORS = ['#fffaf0', '#f5b921', '#2458c8', '#d8322f', '#6a3aa0', '#f0762a', '#1d8a50', '#8c2434', '#1d1c22'], colorOf = n => COLORS[n > 8 ? n - 8 : n];
const kindOf = n => (n > 0 && n < 8 ? 'solid' : n > 8 ? 'stripe' : '');

/* ---- Pool: how the balls move. server.py (pool_run) works out the same shot with the same steps in the same order, and
   nothing but + - * / and square roots, so both come to the same result. Change one and change the other. ---- */
const PL = 1.12, PW = .56, BR = .032, SPEED = 9.5, KITCHEN = -.56;
const RAILS = (() => { const L = PL, W = PW, c = .095, s = .07, out = []; for (const y of [1, -1]) for (const x of [1, -1]) out.push([x * s, y * W, x * (L - c), y * W], [x * (L - c), y * W, x * (L - c + .045), y * (W + .07)], [x * L, y * (W - c), x * (L + .07), y * (W - c + .045)], [x * s, y * W, x * (s - .01), y * (W + .07)]); for (const x of [1, -1]) out.push([x * L, -(W - c), x * L, W - c]); return out; })();
const POCKETS = [...[1, -1].flatMap(x => [1, -1].map(y => [x * (PL + .028), y * (PW + .028), .07])), ...[1, -1].map(y => [0, y * (PW + .05), .06])];
// Plays a shot. `film`: also keep where every ball was, about 60 times a second, and what was heard.
function run(balls, dx, dy, power, side, follow, film) {
  const R = BR, D = 2 * R, v = power * SPEED, frames = [], sounds = [], potted = []; let B = balls.map(([n, x, y]) => [n, x, y, 0, 0, 0, 0, 0]), first = null, cushion = false, time = 0, next = 0;
  for (const q of B) if (q[0] === 0) { q[3] = dx * v; q[4] = dy * v; q[5] = dx * v * follow; q[6] = dy * v * follow; q[7] = -side * v * .7; }
  const shoot = () => frames.push({ t: time, b: B.map(q => [q[0], q[1], q[2]]) });
  for (let it = 0; it < 40000; it++) {
    let top = 0; for (const q of B) { let m = q[3] * q[3] + q[4] * q[4]; const w = q[5] * q[5] + q[6] * q[6]; if (w > m) m = w; if (m > top) top = m; }
    if (film && (time >= next || top === 0)) { shoot(); next = time + 1 / 62; }
    if (top === 0) break;
    const dt = top > 4 ? .001 : top > 1 ? .0025 : top > .09 ? .005 : .01; time += dt;
    for (const q of B) {
      if (q[3] === 0 && q[4] === 0 && q[5] === 0 && q[6] === 0) continue;
      const sx = q[3] - q[5], sy = q[4] - q[6], s = sqrt(sx * sx + sy * sy);
      if (s > 7 * dt) { const a = 2 * dt / s; q[3] -= sx * a; q[4] -= sy * a; q[5] += 2.5 * sx * a; q[6] += 2.5 * sy * a; }
      else {
        q[3] -= sx / 3.5; q[4] -= sy / 3.5; const m = sqrt(q[3] * q[3] + q[4] * q[4]);
        if (m <= .22 * dt) q[3] = q[4] = 0; else { const a = 1 - .22 * dt / m; q[3] *= a; q[4] *= a; }
        q[5] = q[3]; q[6] = q[4];
      }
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
        const a = vx * vx + vy * vy; let t = (b + sqrt(b * b - a * c)) / a; if (t > dt) t = dt;
        p[1] -= p[3] * t; p[2] -= p[4] * t; q[1] -= q[3] * t; q[2] -= q[4] * t;
        x = p[1] - q[1]; y = p[2] - q[2]; const m = sqrt(x * x + y * y); x /= m; y /= m;
        const k = (vx * x + vy * y) * .975; p[3] -= k * x; p[4] -= k * y; q[3] += k * x; q[4] += k * y;
        p[1] += p[3] * t; p[2] += p[4] * t; q[1] += q[3] * t; q[2] += q[4] * t; still = false;
        if (film) sounds.push([time, 'ball', -k]);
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
          const w = (q[5] * nx + q[6] * ny) * 1.5; q[5] -= w * nx; q[6] -= w * ny; if (first !== null) cushion = true; if (film) sounds.push([time, 'rail', -vn]);
        }
        continue;
      }
      potted.push(q[0]); if (film) sounds.push([time, 'pot', 1, q[0], into || [x, y]]); q[0] = -1; gone = true;
    }
    if (gone) B = B.filter(q => q[0] >= 0);
  }
  const r5 = v => Math.round(v * 1e5) / 1e5; return { balls: B.map(q => [q[0], r5(q[1]), r5(q[2])]), first, potted, cushion, frames, sounds, time };
}
const free = (balls, x, y) => balls.every(q => (x - q[1]) ** 2 + (y - q[2]) ** 2 >= (2 * BR + 1e-6) ** 2);

/* ---- The tables ---- */
const flat = (color, opacity = 1) => new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
const plate = (geo, color, op) => { const m = new T.Mesh(geo.rotateX(-PI / 2), flat(color, op)); m.renderOrder = 3; m.visible = false; return m; };
const turned = (pts, n = 28) => new T.LatheGeometry(pts.map(([a, b]) => new T.Vector2(a, b)), n);
function build(w) {
  const d = P.games, f = toward(d, POLE), tables = w.tables = {};
  const place = (k, x, z, high, half) => { const c = near(d, f, x, z), g = w.spot(c, f), top = new T.Group(); top.userData.clean = true; top.position.y = high; g.add(top); g.updateMatrixWorld(true); return tables[k] = { k, d: c, g, top, high, half, w }; };
  // Two round tables with stools.
  for (const [k, x, edge, seat] of [['chess', -1.75, '#7a4e34', '#8f6fd8'], ['ttt', 1.75, '#8a5a3c', '#f2a03d']]) {
    const t = place(k, x, 1.75, .62, k === 'chess' ? [.47, .47] : [.42, .42]); w.solids.push([t.d, .6]);
    w.solid(t.g, [put(turned([[0, .56], [.52, .56], [.6, .575], [.615, .597], [.6, .618], [0, .62]], 56), edge), put(turned([[.3, 0], [.3, .04], [.12, .09], [.075, .2], [.075, .46], [.2, .57]], 32), '#6a4430')], { s: S.WOOD });
    const tf = toward(t.d, POLE); t.seats = [0, 1].map(i => { const p = near(t.d, tf, 0, i ? -1.02 : 1.02), h = w.spot(p, toward(p, t.d)); w.solids.push([p, .26]); w.solid(h, [as(S.WOOD, put(turned([[.2, 0], [.21, .03], [.12, .07], [.1, .28], [.21, .33], [0, .34]], 32), edge)), as(S.WEAVE, put(new T.SphereGeometry(.23, 32, 16), i ? COL[1] : COL[0], 0, .345, 0, 1, .22, 1))]); w.seat(h, 0, .27, 0, 0, p, `Play ${NAMES[k]}`); const s = w.seats[w.seats.length - 1]; s.game = k; s.side = i; return s; });
  }
  tttTable(tables.ttt, w); chessTable(tables.chess, w); poolTable(place('pool', 0, -1.05, .78, [PL + .17, PW + .17]), w); fourTable(place('four', 0, -2.8, .92, [.42, .45]), w);
  w.lamp(near(d, f, -2.25, -.95)); w.lamp(near(d, f, 2.25, -.95));
}
const CELL3 = .235, CELL = .1;
function tttTable(t, w) {
  w.solid(t.top, [put(rbox(.78, .03, .78, .012), '#f3dfb8', 0, .012, 0), [-1, 1].flatMap(k => [put(rbox(.014, .012, .7, .004), '#8a5a3c', k * CELL3 / 2, .027, 0), put(rbox(.7, .012, .014, .004), '#8a5a3c', 0, .027, k * CELL3 / 2)])], { s: S.WOOD }); t.y = .028;
  const x = merge([-1, 1].map(k => put(rbox(.2, .03, .042, .013), COL[0], 0, .017, 0, 1, 1, 1, 0, k * PI / 4)), S.GLOSS), o = merge([put(new T.TorusGeometry(.066, .019, 16, 44), COL[1], 0, .017, 0, 1, 1, .9, PI / 2)], S.GLOSS);
  t.at = i => [(i % 3 - 1) * CELL3, (floor(i / 3) - 1) * CELL3]; t.pieces = Array.from({ length: 9 }, () => null); t.hover = plate(new T.PlaneGeometry(CELL3 * .92, CELL3 * .92), '#ffffff', .5); t.top.add(t.hover); t.win = [0, 1, 2].map(() => { const m = plate(new T.PlaneGeometry(CELL3 * .94, CELL3 * .94), '#ffd166', .85); t.top.add(m); return m; });
  t.show = g => { t.pieces.forEach((m, i) => { const c = g.b[i], key = c === '.' ? '' : c; if ((m ? m.key : '') === key) return; if (m) { t.top.remove(m); t.pieces[i] = null; } if (key) { const n = new T.Mesh(key === '0' ? x : o, mat), [a, b] = t.at(i); n.key = key; n.castShadow = n.receiveShadow = true; n.position.set(a, t.y, b); n.drop = t.ready && !REDUCED.matches ? 1 : 0; t.top.add(n); t.pieces[i] = n; } });
    t.win.forEach((m, i) => { const l = g.over && g.over.line; m.visible = !!l; if (l) { const [a, b] = t.at(l[i]); m.position.set(a, t.y + .001, b); } }); t.ready = true; };
  t.tick = dt => { for (const m of t.pieces) if (m && m.drop > 0) { m.drop = max(0, m.drop - dt * 4.5); m.position.y = t.y + m.drop * m.drop * .5; } };
  w.trash.push({ dispose: () => { x.dispose(); o.dispose(); } });
}
// Four in a row: a frame standing on its own, turned so the players sit to either side. Discs drop from the top and
// bounce; when a new game begins, the old ones fall out of the bottom.
const C4 = .1, C4R = .04;
function fourTable(t, w) {
  const tf = toward(t.d, POLE); t.top.rotation.y = PI / 2; t.g.updateMatrixWorld(true); w.solids.push([t.d, .5]);
  const X = 3.5 * C4 + .045, Y = 3 * C4 + .04, frame = new T.Shape(); { const r = .05; frame.moveTo(-X + r, -Y); frame.lineTo(X - r, -Y); frame.quadraticCurveTo(X, -Y, X, -Y + r); frame.lineTo(X, Y - r); frame.quadraticCurveTo(X, Y, X - r, Y); frame.lineTo(-X + r, Y); frame.quadraticCurveTo(-X, Y, -X, Y - r); frame.lineTo(-X, -Y + r); frame.quadraticCurveTo(-X, -Y, -X + r, -Y); }
  t.at = i => [(i % 7 - 3) * C4, (2.5 - floor(i / 7)) * C4]; for (let i = 0; i < 42; i++) { const h = new T.Shape(), [a, b] = t.at(i); h.absarc(a, b, C4R + .006, 0, PI * 2, true); frame.holes.push(h); }
  const slab = new T.ExtrudeGeometry(frame, { depth: .03, bevelEnabled: true, bevelSize: .005, bevelThickness: .005, bevelSegments: 2, curveSegments: w.level > 1 ? 18 : 12 }); slab.translate(0, 0, -.015);
  const H = t.high, post = (x, z) => put(new T.CylinderGeometry(.022, .026, H + Y + .05, 16), '#e8c078', x, (Y + .05 - H) / 2, z);
  w.solid(t.top, [as(S.GLOSS, put(slab, '#4b3a8c')), as(S.METAL, [-1, 1].map(k => post(k * (X + .02), 0)), [-1, 1].map(k => put(new T.SphereGeometry(.032, 18, 12), '#f5d68a', k * (X + .02), Y + .06, 0))), as(S.WOOD, [-1, 1].map(k => put(rbox(.07, .05, .46, .02), '#7a4e34', k * (X + .02), .025 - H, 0)), put(rbox(2 * X + .1, .03, .07, .012), '#7a4e34', 0, -Y - .03, 0))]); t.y = 0;
  t.seats = [0, 1].map(i => { const p = near(t.d, tf, i ? -1 : 1, 0), h = w.spot(p, toward(p, t.d)); w.solids.push([p, .26]); w.solid(h, [as(S.WOOD, put(turned([[.2, 0], [.21, .03], [.12, .07], [.1, .28], [.21, .33], [0, .34]], 32), '#6a4a8c')), as(S.WEAVE, put(new T.SphereGeometry(.23, 32, 16), COL[i], 0, .345, 0, 1, .22, 1))]); w.seat(h, 0, .27, 0, 0, p, `Play ${NAMES.four}`); const s = w.seats[w.seats.length - 1]; s.game = 'four'; s.side = i; return s; });
  const disc = c => merge([put(new T.CylinderGeometry(C4R, C4R, .024, 32), c, 0, 0, 0, 1, 1, 1, PI / 2), [-1, 1].map(k => put(new T.TorusGeometry(C4R * .62, .0045, 8, 28), c, 0, 0, k * .012))], S.GLOSS), geo = [disc(COL[0]), disc(COL[1])];
  const ghost = [0, 1].map(i => new T.MeshBasicMaterial({ color: COL[i], transparent: true, opacity: .55, depthWrite: false, fog: false }));
  t.hover = new T.Mesh(geo[0], ghost[0]); t.hover.visible = false; t.top.add(t.hover); t.ghost = ghost;
  t.spot = [-1, 1].map(k => { const m = new T.Mesh(new T.RingGeometry(C4R * .86, C4R * 1.08, 32), flat('#ffffff', .6)); m.position.z = k * .022; m.renderOrder = 3; m.visible = false; t.top.add(m); return m; });
  t.win = Array.from({ length: 7 }, () => [-1, 1].map(k => { const m = new T.Mesh(new T.RingGeometry(C4R * 1.02, C4R * 1.32, 32), flat('#ffd166', .95)); m.position.z = k * .023; m.renderOrder = 3; m.visible = false; t.top.add(m); return m; }));
  t.pieces = Array.from({ length: 42 }, () => null); t.gone = [];
  t.show = g => {
    const clear = t.ready && !/[01]/.test(g.b) && t.pieces.some(m => m);
    t.pieces.forEach((m, i) => { const c = g.b[i], key = c === '.' ? '' : c; if ((m ? m.key : '') === key) return; if (m) { t.pieces[i] = null; if (clear && !REDUCED.matches) { m.vy = -.3 - Math.random() * .4; t.gone.push(m); } else t.top.remove(m); } if (key) { const n = new T.Mesh(geo[+key], mat), [a, b] = t.at(i); n.key = key; n.castShadow = n.receiveShadow = true; n.position.set(a, b, 0); n.to = b; if (t.ready && !REDUCED.matches) { n.position.y = Y + .09; n.vy = 0; n.bounce = 0; } t.top.add(n); t.pieces[i] = n; } });
    const l = g.over && g.over.line; t.win.forEach((pair, j) => pair.forEach(m => { m.visible = !!(l && l[j] != null); if (m.visible) { const [a, b] = t.at(l[j]); m.position.x = a; m.position.y = b; } })); t.ready = true;
  };
  t.tick = dt => { dt = min(dt, .1); if (dt > .04) { t.tick(dt / 2); t.tick(dt / 2); return; }
    const k = dt; for (const m of t.pieces) if (m && m.vy != null) { m.vy -= 7.5 * k; m.position.y += m.vy * k; if (m.position.y <= m.to) { m.position.y = m.to; if (m.bounce < 2 && m.vy < -.35) { m.vy *= -.28; m.bounce++; if (t.land) t.land(m.bounce); } else { m.vy = null; if (t.land && m.bounce < 2) t.land(3); } } }
    if (t.gone.length) t.gone = t.gone.filter(m => { m.vy -= 7.5 * k; m.position.y += m.vy * k; const fall = -Y - .06 - m.position.y; if (fall > 0) m.scale.setScalar(max(.01, 1 - fall * 2.4)); if (fall > .4) { t.top.remove(m); return false; } return true; });
    if (t.win[0][0].visible) { const p = 1 + sin(performance.now() / 170) * .1; for (const pair of t.win) for (const m of pair) m.scale.setScalar(p); }
  };
  w.trash.push({ dispose: () => { geo.forEach(g => g.dispose()); ghost.forEach(m => m.dispose()); } });
}
// The chessmen: turned on a lathe, but for the knight's head.
function chessmen(c, dark) {
  const base = [[.037, 0], [.038, .008], [.032, .016], [.03, .02]], man = pts => put(turned([[0, 0], ...base, ...pts, [0, pts[pts.length - 1][1]]], 30), c), ball = (r, y) => put(new T.SphereGeometry(r, 22, 16), c, 0, y, 0), ring = (r, y, q = .006) => put(new T.TorusGeometry(r, q, 10, 28), c, 0, y, 0, 1, 1, 1, PI / 2);
  const s = new T.Shape(); s.moveTo(-.026, 0); s.lineTo(.026, 0); s.bezierCurveTo(.03, .03, .012, .034, .012, .046); s.lineTo(.034, .04); s.bezierCurveTo(.046, .044, .044, .058, .036, .064); s.lineTo(.012, .088); s.lineTo(.006, .102); s.lineTo(-.004, .09); s.bezierCurveTo(-.036, .08, -.04, .04, -.026, 0);
  const head = new T.ExtrudeGeometry(s, { depth: .02, bevelEnabled: true, bevelSize: .005, bevelThickness: .007, bevelSegments: 3, curveSegments: 14 });
  const all = { p: [man([[.017, .03], [.013, .058], [.022, .063], [.012, .068]]), ball(.021, .082)],
    r: [man([[.025, .03], [.021, .075], [.029, .082], [.03, .092]]), Array.from({ length: 6 }, (_, i) => put(new T.BoxGeometry(.013, .014, .011), c, sin(i * PI / 3) * .0235, .098, cos(i * PI / 3) * .0235, 1, 1, 1, 0, i * PI / 3))],
    n: [man([[.028, .024], [.026, .03]])], h: [put(head, c, -.004, 0, -.013, 1.2, 1.15, 1.2), [-1, 1].map(z => put(new T.SphereGeometry(.0048, 12, 8), dark ? '#fff4dc' : '#38303f', .008, .078, z * .0205))],
    b: [man([[.02, .03], [.013, .078], [.024, .084], [.013, .09]]), put(new T.SphereGeometry(.022, 24, 18), c, 0, .108, 0, 1, 1.35, 1), ball(.007, .142)],
    q: [man([[.024, .03], [.014, .1], [.026, .107], [.016, .113], [.028, .143], [.022, .144]]), Array.from({ length: 8 }, (_, i) => put(new T.SphereGeometry(.0065, 10, 8), c, sin(i * PI / 4) * .026, .146, cos(i * PI / 4) * .026)), ball(.012, .152)],
    k: [man([[.025, .03], [.015, .108], [.028, .115], [.017, .121], [.026, .15], [.012, .16]]), put(new T.BoxGeometry(.009, .036, .009), c, 0, .178, 0), put(new T.BoxGeometry(.026, .009, .009), c, 0, .182, 0)] };
  for (const k of 'rbqkp') all[k].push(ring(.03, .018, .005)); return Object.fromEntries(Object.entries(all).map(([k, p]) => [dark ? k : k.toUpperCase(), merge(p.flat(9), dark ? S.GLOSS : S.MATTE)]));
}
const TALL = { p: .1, r: .105, n: .13, b: .145, q: .16, k: .19 };
function chessTable(t, w) {
  // The knight's head is a part of its own: it leans back and shows whoever plays its side.
  const dress = (m, k) => { m.geometry = geo[k]; m.key = k; while (m.children.length) m.remove(m.children[0]); if (k !== 'n' && k !== 'N') return; const h = new T.Mesh(geo[k === 'n' ? 'h' : 'H'], mat); h.castShadow = h.receiveShadow = true; h.position.y = .026; m.add(h); turn(m); }, turn = m => { const h = m.children[0], s = t.viewer === 1 ? -1 : 1; if (h) h.rotation.set(-.5 * s, s < 0 ? PI : 0, 0); };
  t.face = side => { t.viewer = side; for (const m of t.men.values()) turn(m); };
  const tiles = []; for (let i = 0; i < 64; i++) tiles.push(put(new T.BoxGeometry(CELL, .012, CELL), (i + floor(i / 8)) % 2 ? '#7d543c' : '#dcb885', (i % 8 - 3.5) * CELL, .024, (floor(i / 8) - 3.5) * CELL));
  w.solid(t.top, [put(rbox(.9, .03, .9, .012), '#5d3a28', 0, .012, 0), tiles], { s: S.WOOD }); t.y = .0302;
  const geo = { ...chessmen('#fffaf0', false), ...chessmen('#38303f', true) }, sq = (c, o) => { const m = plate(new T.PlaneGeometry(CELL, CELL), c, o); t.top.add(m); return m; };
  t.white = 0; t.at = i => { const s = t.white ? -1 : 1; return [(i % 8 - 3.5) * CELL * s, (floor(i / 8) - 3.5) * CELL * s]; }; t.square = (x, z) => { const s = t.white ? -1 : 1, c = floor(x * s / CELL + 4), r = floor(z * s / CELL + 4); return c < 0 || c > 7 || r < 0 || r > 7 ? -1 : r * 8 + c; };
  t.last = [sq('#ffd166', .5), sq('#ffd166', .5)]; t.check = sq('#ff4d5e', .7); t.sel = sq('#5fd08a', .75); t.hover = sq('#ffffff', .38); t.dots = Array.from({ length: 28 }, () => { const m = plate(new T.CircleGeometry(CELL * .17, 24), '#2f9e62', .85); t.top.add(m); return m; }); t.rings = Array.from({ length: 12 }, () => { const m = plate(new T.RingGeometry(CELL * .38, CELL * .48, 32), '#e0483f', .9); t.top.add(m); return m; });
  t.men = new Map(); t.board = '';
  const add = (i, k) => { const m = new T.Mesh(geo[k], mat); m.castShadow = m.receiveShadow = true; m.key = k; const [a, b] = t.at(i); m.position.set(a, t.y, b); dress(m, k); t.top.add(m); t.men.set(i, m); return m; };
  t.show = g => {
    const jump = !t.ready || t.white !== g.white || g.moves !== t.moves + 1; t.white = g.white; t.moves = g.moves; t.ready = true;
    if (jump) { for (const m of t.men.values()) t.top.remove(m); t.men.clear(); [...g.b].forEach((k, i) => { if (k !== '.') add(i, k); }); }
    else if (g.b !== t.board) {                              // whoever left a square goes where the same one turned up
      const off = [], on = []; [...g.b].forEach((k, i) => { const was = t.board[i]; if (k === was) return; if (was !== '.') { off.push([i, was, t.men.get(i)]); t.men.delete(i); } if (k !== '.') on.push([i, k]); });
      for (const [i, k] of on) { let o = off.findIndex(q => q[1] === k); if (o < 0) o = off.findIndex(q => q[1].toLowerCase() === 'p' && (q[1] === 'p') === (k === k.toLowerCase())); if (o < 0) { add(i, k); continue; } const [[, was, m]] = off.splice(o, 1), [a, b] = t.at(i); if (was !== k) dress(m, k); m.go = [m.position.x, m.position.z, a, b, REDUCED.matches ? 1 : 0, m.lift ? 1 : 0]; m.lift = false; t.men.set(i, m); }
      for (const [, , m] of off) if (m) { m.out = REDUCED.matches ? 1 : 0; (t.gone = t.gone || []).push(m); }
    }
    t.board = g.b; t.last.forEach((m, i) => { m.visible = !!g.last; if (g.last) { const [a, b] = t.at(g.last[i]); m.position.set(a, t.y, b); } });
    t.check.visible = g.check; if (g.check) { const [a, b] = t.at(g.b.indexOf(whites(g) ? 'K' : 'k')); t.check.position.set(a, t.y, b); }
  };
  t.tick = dt => {
    for (const m of t.men.values()) if (m.go) { const o = m.go; o[4] = min(1, o[4] + dt * (o[5] ? 9 : 3.4)); const k = o[4] * o[4] * (3 - 2 * o[4]); m.position.set(o[0] + (o[2] - o[0]) * k, t.y + sin(k * PI) * (o[5] ? .01 : .07), o[1] + (o[3] - o[1]) * k); if (o[4] === 1) m.go = null; }
    if (t.gone) t.gone = t.gone.filter(m => { m.out += dt * 3; if (m.out >= 1) { t.top.remove(m); return false; } m.scale.setScalar(1 - m.out * m.out); return true; });
  };
  w.trash.push({ dispose: () => Object.values(geo).forEach(g => g.dispose()) });
}
const whites = g => (g.turn === g.white);                    // whether White is to move
function ballSkin(n) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = n > 8 ? COLORS[0] : colorOf(n); x.fillRect(0, 0, 256, 128); if (n > 8) { x.fillStyle = colorOf(n); x.fillRect(0, 32, 256, 64); }
  if (n) for (const u of [64, 192]) { x.fillStyle = COLORS[0]; x.beginPath(); x.arc(u, 64, 21, 0, 7); x.fill(); x.fillStyle = '#1d1c22'; x.font = `800 ${n > 9 ? 25 : 30}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, u, 66); } else { x.fillStyle = '#e0483f'; for (const [u, v] of [[64, 64], [192, 64], [0, 64], [128, 64], [256, 64]]) { x.beginPath(); x.arc(u, v, 5, 0, 7); x.fill(); } }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
function poolTable(t, w) {
  const tf = toward(t.d, POLE); for (const x of [-.62, 0, .62]) w.solids.push([near(t.d, tf, x, 0), .84]);
  const wood = '#7d4529', felt = '#1c8a68', edge = '#157355', out = .19, X = PL + out, Z = PW + out;
  // The frame, with round holes where the pockets are.
  const frame = new T.Shape(); { const r = .09; frame.moveTo(-X + r, -Z); frame.lineTo(X - r, -Z); frame.quadraticCurveTo(X, -Z, X, -Z + r); frame.lineTo(X, Z - r); frame.quadraticCurveTo(X, Z, X - r, Z); frame.lineTo(-X + r, Z); frame.quadraticCurveTo(-X, Z, -X, Z - r); frame.lineTo(-X, -Z + r); frame.quadraticCurveTo(-X, -Z, -X + r, -Z); }
  const hole = new T.Shape(), a = PL + .062, b = PW + .062, pr = .076; { hole.moveTo(-a + pr, -b); hole.lineTo(-pr, -b); hole.absarc(0, -b, pr * .95, PI, 0, false); hole.lineTo(a - pr, -b); hole.absarc(a - .024, -b + .024, pr, -PI * .82, PI * .32, false); hole.lineTo(a, b - pr); hole.absarc(a - .024, b - .024, pr, -PI * .32, PI * .82, false); hole.lineTo(pr, b); hole.absarc(0, b, pr * .95, 0, PI, false); hole.lineTo(-a + pr, b); hole.absarc(-a + .024, b - .024, pr, PI * .18, PI * 1.32, false); hole.lineTo(-a, -b + pr); hole.absarc(-a + .024, -b + .024, pr, PI * .68, PI * 1.82, false); } frame.holes.push(hole);
  const rail = new T.ExtrudeGeometry(frame, { depth: .1, bevelEnabled: true, bevelSize: .008, bevelThickness: .01, bevelSegments: 3, curveSegments: 20 });
  const cloth = new T.Shape(); { const e = .064, q = [[PL + e, PW + e], [PL + e, -PW - e], [-PL - e, -PW - e], [-PL - e, PW + e]]; q.forEach(([x, y], i) => (i ? cloth.lineTo(x, y) : cloth.moveTo(x, y))); }
  // Cushions: strips whose noses are exactly where the balls bounce.
  const strip = (x1, y1, x2, y2, bx, by, e1, e2) => { const s = new T.Shape(); s.moveTo(x1, y1); s.lineTo(x2, y2); s.lineTo(x2 + bx + e2[0], y2 + by + e2[1]); s.lineTo(x1 + bx + e1[0], y1 + by + e1[1]); return put(new T.ExtrudeGeometry(s, { depth: .046, bevelEnabled: false }), edge, 0, .046, 0, 1, 1, 1, PI / 2); }, c = .095, q = .062, strips = [];
  for (const y of [1, -1]) for (const x of [1, -1]) strips.push(strip(x * .07, y * PW, x * (PL - c), y * PW, 0, y * q, [x * -.009, 0], [x * .04, 0])); for (const x of [1, -1]) strips.push(strip(x * PL, -(PW - c), x * PL, PW - c, x * q, 0, [0, -.04], [0, .04]));
  w.solid(t.top, [as(S.WOOD, put(rail, wood, 0, .052, 0, 1, 1, 1, PI / 2), put(rbox(X * 2 - .08, .2, Z * 2 - .08, .03), '#5f3320', 0, -.17, 0), [-1, 1].flatMap(x => [-1, 1].map(z => put(turned([[.05, -.84], [.075, -.8], [.05, -.72], [.1, -.4], [.12, -.24], [0, -.2]], 24), wood, x * (PL - .02), 0, z * (PW - .02))))),
    as(S.MATTE, put(new T.ExtrudeGeometry(cloth, { depth: .004, bevelEnabled: false, curveSegments: 24 }), felt, 0, -.004, 0, 1, 1, 1, -PI / 2), strips, POCKETS.map(([x, y, r]) => put(new T.CylinderGeometry(r * .98, r * .98, .004, 32), '#0b0a10', x, -.0005, y))),
    as(S.GLOSS, [-1, 1].flatMap(y => [-.75, -.5, -.25, .25, .5, .75].map(k => put(new T.CylinderGeometry(.009, .009, .004, 14), '#fff1d0', k * PL, .063, y * (PW + .13)))), [-1, 1].flatMap(x => [-.5, 0, .5].map(k => put(new T.CylinderGeometry(.009, .009, .004, 14), '#fff1d0', x * (PL + .13), .063, k * PW))))]);
  const line = new T.Mesh(new T.PlaneGeometry(.006, PW * 2).rotateX(-PI / 2), flat('#bfe8d4', .4)); line.position.set(KITCHEN, .001, 0); t.top.add(line);
  const geo = new T.SphereGeometry(BR, 28, 20); t.balls = Array.from({ length: 16 }, (_, n) => { const map = ballSkin(n), m = new T.Mesh(geo, new T.MeshStandardMaterial({ map, roughness: .22, metalness: 0, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .16 })); w.trash.push(map); m.castShadow = true; m.receiveShadow = true; m.visible = false; t.top.add(m); m.rotation.set(n * 2.1, n * 1.3, n * .7); return m; });
  t.shade = t.balls.map(() => { const m = plate(new T.CircleGeometry(BR * 1.1, 20), '#06231a', .4); t.top.add(m); return m; });
  t.put = list => { const seen = new Set(); for (const [n, x, y] of list) { const m = t.balls[n]; seen.add(n); if (m.visible && t.ready) { const dx = x - m.position.x, dy = y - m.position.z, l = hypot(dx, dy); if (l > 1e-6 && l < .3) m.quaternion.premultiply(Q.setFromAxisAngle(V.set(dy / l, 0, -dx / l), l / BR)); } m.visible = true; m.scale.setScalar(1); m.position.set(x, BR, y); t.shade[n].visible = true; t.shade[n].position.set(x + .006, .0015, y + .006); } t.balls.forEach((m, n) => { if (!seen.has(n)) { m.visible = t.shade[n].visible = false; } }); };
  t.cue = new T.Group(); t.cue.userData.clean = true; w.solid(t.cue, [as(S.WOOD, put(new T.CylinderGeometry(.0065, .0115, .85, 16), '#eccb92', 0, -.425, 0), put(new T.CylinderGeometry(.0115, .016, .5, 16), '#5a2438', 0, -1.1, 0)), as(S.GLOSS, put(new T.CylinderGeometry(.0065, .0065, .022, 16), '#fff6e6', 0, .008, 0), put(new T.CylinderGeometry(.006, .0065, .009, 16), '#3f7fd0', 0, .023, 0))]); t.cue.rotation.order = 'YXZ'; t.cue.visible = false; t.top.add(t.cue);
  const bar = (color, op, wide) => { const m = plate(new T.PlaneGeometry(1, 1), color, op); m.wide = wide; m.set = (x1, y1, x2, y2) => { const l = hypot(x2 - x1, y2 - y1); m.visible = l > .002; m.position.set((x1 + x2) / 2, .004, (y1 + y2) / 2); m.scale.set(l, 1, m.wide); m.rotation.y = -Math.atan2(y2 - y1, x2 - x1); }; t.top.add(m); return m; };
  t.aim = bar('#ffffff', .9, .0075); t.hit = bar('#ffd166', .95, .0085); t.off = bar('#ffffff', .45, .006); t.ghost = plate(new T.RingGeometry(BR * .8, BR, 36), '#ffffff', .95); t.grip = plate(new T.RingGeometry(BR * 1.5, BR * 1.95, 40), '#ffd166', .95); t.top.add(t.ghost, t.grip);
}
const V = new V3(), W = new V3(), Q = new T.Quaternion(), M = new T.Matrix4();

/* ---- Playing ---- */
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = { leave: I('<path d="M10 5H5v14h5M10 12h10M16 8l4 4-4 4"/>'), again: I('<path d="M5 12a7 7 0 1 0 2.2-5.1L5 9M5 4.500V9h4.500"/>'), flag: I('<path d="M6 21V4M6 5h11l-2.500 4 2.500 4H6"/>'), chat: I('<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.6A7.5 7.5 0 1 1 20 12z"/>'), left: I('<path d="M14.500 6 8.500 12l6 6"/>'), right: I('<path d="M9.500 6l6 6-6 6"/>') };
const PIECE = { q: ['♛', 'Queen'], r: ['♜', 'Rook'], b: ['♝', 'Bishop'], n: ['♞', 'Knight'] }, MAN = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };
const nameSq = i => 'abcdefgh'[i % 8] + (8 - floor(i / 8)), sqOf = s => (8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0]);
const Games = {
  build, run, NAMES, at: null, side: -1, k: 0, g: {}, latest: {}, box: [0, 0, 0, 0],
  open(planet) { this.pl = planet; this.at = null; this.side = -1; this.k = 0; this.g = {}; this.film = null; this.seen = ''; this.busy = false; this.aim = [1, 0]; this.power = 0; this.spin = [0, 0]; const f = planet.w && planet.w.tables.four; if (f) f.land = n => { if (!this.pl || n > 2) return; const vol = this.pl.loud(f.d) * (this.at === 'four' ? 1 : .5) * (n > 1 ? .4 : 1); this.pl.Sound.play(n > 1 ? 330 : 260, .06, vol, 'triangle', 150); if (n === 1 && this.at === 'four') haptic(10); }; this.update(Party.v, true); },
  shut() { this.at = null; this.pl = null; this.el = null; this.film = null; },
  mine() { const g = this.g[this.at]; return !!g && this.side >= 0 && !g.over && !this.busy && !this.film && (g.turn === this.side || !g.u[g.turn]); },
  alone() { const g = this.g[this.at]; return this.side >= 0 && !g.u[1 - this.side]; },
  // What it says when someone comes near: play with whoever waits there, or look on.
  label(k) { const g = this.latest[k]; if (!g || !g.u.includes(null)) return `Watch the ${NAMES[k]}`; const who = g.u.find(u => u); return who ? `Play ${NAMES[k]} with ${Party.nameOf(who)}` : `Play ${NAMES[k]}`; },
  async op(k, body) { const v = await api(`/api/party/${this.pl.id}/game`, { t: k, ...body }); if (this.pl && Party.active) { Party.v.games = v.games; Party.v.games_more = v.games_more; this.update(v); } return v; },
  async enter(k, side) {
    if (this.at || this.entering) return; this.entering = true; const pl = this.pl, g = this.latest[k]; let watch = !!g && !g.u.includes(null);
    try { if (!watch) await this.op(k, g && side != null && g.u[side] === null ? { op: 'join', side } : { op: 'join' }); }
    catch (e) { if (e.status !== 409) { UI.toast(e.message); this.entering = false; return; } watch = true; }
    this.entering = false; if (!this.pl || !pl.w) return; const t = pl.w.tables[k], m = pl.me;
    this.at = k; this.side = watch ? -1 : (this.latest[k] ? this.latest[k].u.indexOf(U.username) : -1); this.box = null; this.sel = null; this.cur = -1; this.drag = null; pl.keys.clear(); pl.thumb = null; pl.go = null; pl.popup(null); if (pl.panel) pl.sidebar(null);
    if (this.side >= 0) { if (m.seat >= 0 || m.act !== 'idle') pl.stand(); const s = t.seats && t.seats[this.side]; if (s && !s.taken) { m.seat = s.i; m.act = 'sit'; m.until = 0; s.taken = m.user; } else if (!t.seats) { m.d = near(t.d, toward(t.d, POLE), this.side ? .45 : -.45, 1.22); m.f = toward(m.d, t.d); m.cf = m.f.clone(); } pl.poke(); }
    pl.Sound.chord([392, 523.25], .08, .4); this.fresh(); this.hud(); this.paint(); if (k === 'chess') t.face(this.side); pl.live(this.words().join('. '));
  },
  leave(told) {
    if (!this.at) return; const k = this.at, was = this.side, pl = this.pl; this.quiet(pl.w.tables[k]); this.at = null; this.side = -1; this.from = k; this.drag = null; if (this.el) { this.el.remove(); this.el = null; } pl.el.classList.remove('gaming');
    if (was >= 0) { if (pl.me.seat >= 0) pl.stand(); pl.poke(); if (!told) this.op(k, { op: 'leave' }).catch(() => {}); } pl.canvas.focus({ preventScroll: true });
  },
  // The boards as the server has them now (with every change in the party).
  update(v, first) {
    if (!this.pl || !v || !this.pl.w) return; const all = { ...v.games, ...v.games_more };
    for (const [k, g] of Object.entries(all)) {
      const was = this.latest[k]; if (was && !first && this.g[k] && (g.n < was.n || (g.n === was.n && g.moves < was.moves))) continue; this.latest[k] = g; const t = this.pl.w.tables[k]; if (!t) continue;
      if (first && g.u.includes(U.username)) this.op(k, { op: 'leave' }).catch(() => {});
      if (k === 'pool') { this.reel(first); continue; } const old = this.g[k], moved = old && (g.n !== old.n || g.moves !== old.moves); this.g[k] = g; t.show(g);
      if (moved) { if (k === this.at) { this.sel = null; this.drag = null; this.pick = null; } const vol = this.pl.loud(t.d) * (this.at === k ? 1 : .5); if (g.moves > old.moves && k !== 'four') this.pl.Sound.play(k === 'chess' ? 240 : g.b.length % 2 ? 520 : 440, .09, vol, 'triangle', 150); this.told(k, old, g); }
    }
    if (this.at && this.side >= 0 && this.latest[this.at] && this.latest[this.at].u[this.side] !== U.username) { this.leave(true); UI.toast('You got up from the table'); return; }
    if (this.at) this.paint();
  },
  told(k, old, g) {
    const pl = this.pl, t = pl.w.tables[k];
    if (g.over && !old.over) { const w = g.over.w; if (w >= 0 && (g.u[w] || this.at === k)) { t.top.getWorldPosition(V); pl.w.burst(V.clone(), 46, ['#ffd166', '#ff8fa3', '#8fe3d0', '#c3aef0'], 3, 1.2); } if (this.at === k) { if (w === this.side) { pl.Sound.chord([523.25, 659.25, 783.99, 1046.5], .09, .8); haptic(40); if (AX.PlanetBook && !this.alone()) AX.PlanetBook.mark('win'); } else pl.Sound.chord([392, 329.63], .16, .5); } }
    if (this.at !== k) return; if (g.u[1 - this.side] && !old.u[1 - this.side] && this.side >= 0) pl.Sound.chord([392, 523.25, 659.25], .07, .5);
    this.paint(); let s = ''; if (k === 'chess' && g.last && g.moves > old.moves) s = `${whites(g) ? 'Black' : 'White'}: ${MAN[g.b[g.last[1]].toLowerCase()]} ${nameSq(g.last[0])} to ${nameSq(g.last[1])}. `; pl.live(s + this.words().join('. '));
  },
  /* Pool: a shot is played out on the table before what came of it counts. */
  reel(first) {
    const g = this.latest.pool, t = this.pl.w.tables.pool, id = g.shot ? `${g.n}.${g.shot.n}` : `${g.n}.0`, old = this.g.pool;
    if (this.film) { if (this.film.id === id || this.film.waits) return; }
    if (g.shot && id !== this.seen && !first && old && !document.hidden && this.seen === `${g.n}.${g.shot.n - 1}`) { this.roll(g.shot, id); return; }
    this.seen = id; this.g.pool = g; t.ready = false; t.put(g.b); t.ready = true; if (old && (old.n !== g.n || old.moves !== g.moves)) this.told('pool', old, g); if (this.at === 'pool' && (!old || old.n !== g.n || old.moves !== g.moves)) this.fresh();
  },
  roll(s, id, waits) { const f = this.film = { ...run(s.b, s.dx, s.dy, s.p, s.sx, s.sy, true), id, t: -.28, i: 0, si: 0, s, waits, sinks: [] }; f.start = s.b; this.pl.w.tables.pool.put(s.b); if (this.at === 'pool') this.paint(); return f; },
  rolling(dt) {
    const f = this.film, t = this.pl.w.tables.pool, S = this.pl.Sound, vol = this.pl.loud(t.d) * (this.at === 'pool' ? 1 : .6), s = f.s, c = s.b.find(q => q[0] === 0); f.t += dt * (f.t > 9 ? 2.2 : 1);
    if (f.t < 0) { this.stick(c[1], c[2], s.dx, s.dy, .02 + (.05 + s.p * .24) * sqrt(max(0, -f.t / .28)), s.sx, s.sy); return; }
    if (!f.hit) { f.hit = true; S.play(620, .05, vol * (.3 + s.p * .7), 'triangle', 300); if (this.at === 'pool') haptic(12); } t.cue.visible = f.t < .25 && t.cue.visible;
    while (f.i < f.frames.length - 1 && f.frames[f.i + 1].t <= f.t) f.i++; const a = f.frames[f.i], b = f.frames[f.i + 1];
    if (b) { const k = (f.t - a.t) / (b.t - a.t), to = new Map(b.b.map(q => [q[0], q])); t.put(a.b.map(q => { const z = to.get(q[0]); return z ? [q[0], q[1] + (z[1] - q[1]) * k, q[2] + (z[2] - q[2]) * k] : q; })); } else t.put(a.b);
    let n = 0; for (; f.si < f.sounds.length && f.sounds[f.si][0] <= f.t; f.si++) { const [, k, v, ball, h] = f.sounds[f.si]; if (k === 'pot') { S.play(190, .32, vol * .9, 'sine', 80); f.sinks.push({ n: ball, h, t: 0 }); if (this.at === 'pool') haptic(18); } else if (n++ < 3 && v > .06) k === 'ball' ? S.play(1500 + Math.random() * 300, .045, vol * min(1, .1 + v * .3), 'triangle', 900) : S.play(150, .09, vol * min(.6, v * .2), 'sine', 90); }
    for (const q of f.sinks) { q.t += dt * 4.5; if (q.t < 1) { const m = t.balls[q.n]; m.visible = true; m.position.set(q.h[0], BR - q.t * q.t * .09, q.h[1]); m.scale.setScalar(1 - q.t * .25); } }
    if (f.i >= f.frames.length - 1 && f.sinks.every(q => q.t >= 1) && !f.waits) { this.film = null; this.seen = f.id; const old = this.g.pool, g = this.latest.pool, id = g.shot ? `${g.n}.${g.shot.n}` : `${g.n}.0`; if (id === f.id) { this.g.pool = g; t.ready = false; t.put(g.b); t.ready = true; if (old) this.told('pool', old, g); this.fresh(); this.paint(); } else this.reel(); }
  },
  // A new turn at the table: the cue points at a ball that may be hit.
  fresh() {
    this.sel = null; this.pick = null; this.spin = [0, 0]; this.power = 0; const g = this.g[this.at]; if (this.at !== 'pool' || !g) return; const c = g.b.find(q => q[0] === 0); if (!c) return; this.ball = [c[1], c[2]]; const mine = g.grp[g.turn], left = g.b.filter(q => q[0] && (!mine ? q[0] !== 8 || g.brk : kindOf(q[0]) === mine)), list = left.length ? left : g.b.filter(q => q[0] === 8);
    let best = 1e9, to = null; for (const q of list) { const l = hypot(q[1] - c[1], q[2] - c[2]); if (l < best) { best = l; to = q; } } if (to) this.point(to[1], to[2]); if (this.el) this.dials();
  },
  point(x, y) { const dx = x - this.ball[0], dy = y - this.ball[1], l = hypot(dx, dy); if (l > .01) this.aim = [dx / l, dy / l]; },
  turn(a) { const c = cos(a), s = sin(a), [x, y] = this.aim, nx = x * c - y * s, ny = x * s + y * c, l = hypot(nx, ny); this.aim = [nx / l, ny / l]; },
  stick(x, y, dx, dy, gap, sx, sy) { const c = this.pl.w.tables.pool.cue; c.visible = true; c.position.set(x - dx * (gap + BR) - dy * sx * BR * .5, BR + .012 + sy * BR * .4, y - dy * (gap + BR) + dx * sx * BR * .5); const back = min(dx > 0 ? (x + PL) / dx : dx < 0 ? (x - PL) / dx : 9, dy > 0 ? (y + PW) / dy : dy < 0 ? (y - PW) / dy : 9); c.rotation.set(PI / 2 + clamp(.045 / max(.04, back - gap - BR), .07, .6), Math.atan2(dx, dy), 0); },
  lines(t) {
    const g = this.g.pool, on = this.at === 'pool' && this.mine(), h = on && g.hand; t.grip.visible = !!h; if (!on) { this.quiet(t); if (this.film && this.film.t < .25) t.cue.visible = true; return; }
    const [x, y] = this.ball, [dx, dy] = this.aim; if (h) { t.balls[0].visible = t.shade[0].visible = true; t.balls[0].position.set(x, BR, y); t.shade[0].position.set(x + .006, .0015, y + .006); t.grip.position.set(x, .003, y); const p = 1 + sin(performance.now() / 260) * .06; t.grip.scale.set(p, 1, p); }
    let l = 9, hit = null; for (const q of g.b) { if (!q[0]) continue; const a = q[1] - x, b = q[2] - y, along = a * dx + b * dy, off = a * a + b * b - along * along, r = 4 * BR * BR - off; if (along <= 0 || r <= 0) continue; const k = along - sqrt(r); if (k < l) { l = max(0, k); hit = q; } }
    const wall = min(dx > 0 ? (PL - BR - x) / dx : dx < 0 ? (-PL + BR - x) / dx : 9, dy > 0 ? (PW - BR - y) / dy : dy < 0 ? (-PW + BR - y) / dy : 9); if (wall < l) { l = max(0, wall); hit = null; }
    const gx = x + dx * l, gy = y + dy * l; t.aim.set(x + dx * BR, y + dy * BR, gx - dx * BR * .9, gy - dy * BR * .9); if (l < 2.2 * BR) t.aim.visible = false; t.ghost.visible = true; t.ghost.position.set(gx, .004, gy); t.hit.visible = t.off.visible = false;
    if (hit) { const nx = (hit[1] - gx) / (2 * BR), ny = (hit[2] - gy) / (2 * BR), full = clamp(nx * dx + ny * dy, 0, 1), mine = g.grp[g.turn], bad = mine && kindOf(hit[0]) !== mine && !(hit[0] === 8 && !g.b.some(q => kindOf(q[0]) === mine)) || (!mine && !g.brk && hit[0] === 8); t.hit.set(hit[1], hit[2], hit[1] + nx * (.08 + full * .3), hit[2] + ny * (.08 + full * .3)); t.hit.material.color.set(bad ? '#ff5a5a' : '#ffd166'); t.ghost.material.color.set(bad ? '#ff5a5a' : '#ffffff'); const s = dx * -ny + dy * nx, side = s < 0 ? -1 : 1, cut = sqrt(max(0, 1 - full * full)); if (cut > .05) t.off.set(gx, gy, gx - ny * side * cut * .22, gy + nx * side * cut * .22); } else t.ghost.material.color.set('#ffffff');
    this.stick(x, y, dx, dy, .02 + this.power * .24, this.spin[0], this.spin[1]);
  },
  quiet(t) { for (const k of ['aim', 'hit', 'off', 'ghost', 'grip', 'cue', 'hover', 'sel']) if (t[k]) t[k].visible = false; if (t.dots) for (const m of [...t.dots, ...t.rings]) m.visible = false; },
  async shoot() {
    if (this.at !== 'pool' || !this.mine() || this.power < .02) { this.power = 0; this.dials(); return; } const g = this.g.pool, r = v => +v.toFixed(12); let [dx, dy] = this.aim; const l = hypot(dx, dy); dx = r(dx / l); dy = r(dy / l);
    const s = { dx, dy, p: +this.power.toFixed(4), sx: +this.spin[0].toFixed(3), sy: +this.spin[1].toFixed(3) }, b = g.b.filter(q => q[0] || !g.hand).map(q => q.slice()); if (g.hand) { s.x = +this.ball[0].toFixed(5); s.y = +this.ball[1].toFixed(5); b.unshift([0, s.x, s.y]); }
    this.power = 0; this.spinOpen(false); const f = this.roll({ ...s, b }, `${g.n}.${g.shot ? g.shot.n + 1 : 1}`, true); this.dials();
    try { await this.op('pool', { op: 'move', n: g.n, k: g.moves, ...s }); f.waits = false; } catch (e) { if (!this.pl) return; this.film = null; UI.toast(e.message); this.reel(true); this.pl.w.tables.pool.put(this.latest.pool.b); this.fresh(); this.paint(); }
  },
  async move(body) { if (this.busy || !this.mine()) return; const k = this.at, g = this.g[k]; this.busy = true; this.sel = null; this.pick = null; this.paint(); try { await this.op(k, { op: 'move', n: g.n, k: g.moves, ...body }); } catch (e) { UI.toast(e.message); const m = this.pl && this.pl.w.tables[k]; if (m && m.men) this.settle(m); } this.busy = false; if (this.at) this.paint(); },
  settle(t) { for (const [i, m] of t.men) if (m.lift) { m.lift = false; const [a, b] = t.at(i); m.go = [m.position.x, m.position.z, a, b, 0, 1]; } },
  targets() { const g = this.g.chess; return this.sel == null || !g ? [] : g.legal.filter(m => sqOf(m) === this.sel); },
  own(i) { const g = this.g.chess, p = g.b[i]; return p && p !== '.' && (p !== p.toLowerCase()) === whites(g); },
  tapSquare(i) {
    const g = this.g[this.at]; if (!this.mine() || i < 0) { this.sel = null; return; } if (this.at === 'ttt') { if (g.b[i] === '.') { haptic(10); this.move({ i }); } return; } if (this.at === 'four') { if (g.b[i] === '.') { haptic(10); this.move({ c: i }); } return; }
    const to = this.targets().filter(m => sqOf(m.slice(2)) === i); if (to.length) { haptic(12); const t = this.pl.w.tables.chess; if (to.length > 1) { this.settle(t); this.pick = to; this.paint(); const b = this.el.querySelector('.pg-pick button'); if (b) b.focus({ preventScroll: true }); } else this.move({ m: to[0] }); return; }
    this.pick = null; if (this.own(i)) { const had = this.sel === i; this.sel = had && !this.drag ? null : i; haptic(6); if (!had) this.pl.live(`${MAN[g.b[i].toLowerCase()]} ${nameSq(i)}, ${this.targets().length} moves`); } else this.sel = null; this.paint();
  },

  /* ---- Mouse and fingers, on the table itself ---- */
  ray(e) { const cam = this.pl.w.cam, t = this.pl.w.tables[this.at]; t.top.updateWorldMatrix(true, false); M.copy(t.top.matrixWorld).invert(); const o = cam.position.clone().applyMatrix4(M), d = V.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2, .5).unproject(cam).applyMatrix4(M).sub(o).normalize().clone(); return y => { const k = (y - o.y) / d.y; return [o.x + d.x * k, o.z + d.z * k]; }; },
  // The column under the pointer, on the upright frame (or just above it).
  column(e) { const cam = this.pl.w.cam, t = this.pl.w.tables.four; t.top.updateWorldMatrix(true, false); M.copy(t.top.matrixWorld).invert(); const o = cam.position.clone().applyMatrix4(M), d = V.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2, .5).unproject(cam).applyMatrix4(M).sub(o); if (abs(d.z) < 1e-6) return -1; const k = -o.z / d.z, x = o.x + d.x * k, y = o.y + d.y * k, c = floor(x / C4 + 3.5); return c < 0 || c > 6 || y < -.4 || y > .56 ? -1 : c; },
  square(e) {
    if (this.at === 'four') return this.column(e); const on = this.ray(e); if (this.at === 'ttt') { const [x, z] = on(.03), c = floor(x / CELL3 + 1.5), r = floor(z / CELL3 + 1.5); return c < 0 || c > 2 || r < 0 || r > 2 ? -1 : r * 3 + c; }
    const t = this.pl.w.tables.chess, g = this.g.chess, base = t.square(...on(t.y)); if (this.targets().some(m => sqOf(m.slice(2)) === base)) return base;
    for (let y = .18; y > 0; y -= .015) { const [x, z] = on(t.y + y), i = t.square(x, z); if (i < 0 || g.b[i] === '.' || TALL[g.b[i].toLowerCase()] < y) continue; const [a, b] = t.at(i); if (hypot(a - x, b - z) < (y > .03 ? .021 : .036)) return i; } return base;
  },
  down(e) {
    if (this.k < .6 || this.drag) return; this.hint = true; if (this.at === 'pool') {
      if (!this.mine()) return; const [x, y] = this.ray(e)(BR), g = this.g.pool, px = this.px || 200, near = hypot(x - this.ball[0], y - this.ball[1]) * px; this.drag = { id: e.pointerId, x, y, x0: e.clientX, y0: e.clientY, far: 0, t: e.timeStamp, ball: g.hand && near < (e.pointerType === 'mouse' ? 22 : 38) ? [this.ball[0], this.ball[1]] : null }; return; }
    const i = this.square(e); this.cur = -1; if (!this.mine()) return; if (this.at === 'ttt' || this.at === 'four') { this.drag = { id: e.pointerId, i }; return; }
    const had = this.sel; this.drag = { id: e.pointerId, i, x0: e.clientX, y0: e.clientY, far: 0, had: had === i }; if (this.own(i)) { if (had !== i) this.tapSquare(i); } else this.drag.i = -1;
  },
  drags(e) {
    const p = this.drag; if (!p || p.id !== e.pointerId) { if (e.pointerType === 'mouse' && this.k > .9 && this.at !== 'pool') { this.over = this.mine() ? this.square(e) : -1; } return; }
    if (this.at === 'pool') {
      if (!this.mine()) { this.drag = null; return; } p.far = max(p.far, hypot(e.clientX - p.x0, e.clientY - p.y0)); if (p.far < 5) return; const [x, y] = this.ray(e)(BR);
      if (p.ball) this.lay(p.ball[0] + x - p.x, p.ball[1] + y - p.y);
      else { const [cx, cy] = this.ball, ax = p.x - cx, ay = p.y - cy, bx = x - cx, by = y - cy, l = max(.05, hypot(ax, ay) * hypot(bx, by)); this.turn(clamp((ax * by - ay * bx) / l, -.6, .6)); p.x = x; p.y = y; } return;
    }
    if (this.at === 'ttt' || this.at === 'four') { this.over = this.square(e); return; } p.far = max(p.far, hypot(e.clientX - p.x0, e.clientY - p.y0)); if (p.i < 0 || p.far < 7 || this.sel !== p.i) return;
    const t = this.pl.w.tables.chess, m = t.men.get(p.i), [x, z] = this.ray(e)(t.y + .03), L = CELL * 4.4; if (m) { m.go = null; m.lift = true; m.position.set(clamp(x, -L, L), t.y + .035, clamp(z, -L, L)); } this.over = t.square(x, z);
  },
  up(e) {
    const p = this.drag; if (!p || p.id !== e.pointerId) return; this.drag = null; const done = e.type === 'pointerup';
    if (this.at === 'pool') { if (done && p.far < 5 && !p.ball && this.mine()) { const [x, y] = this.ray(e)(BR), px = this.px || 200; let best = max(BR * 1.3, 20 / px), to = null; for (const q of this.g.pool.b) { const l = q[0] ? hypot(q[1] - x, q[2] - y) : 9; if (l < best) { best = l; to = q; } } this.point(to ? to[1] : x, to ? to[2] : y); haptic(6); } return; }
    if (this.at === 'ttt' || this.at === 'four') { this.over = -1; if (done && this.square(e) === p.i) this.tapSquare(p.i); return; }
    const t = this.pl.w.tables.chess; this.over = -1; if (p.far >= 7 && p.i >= 0) { const [x, z] = this.ray(e)(t.y + .03), i = t.square(x, z); if (done && i !== p.i && this.targets().some(m => sqOf(m.slice(2)) === i)) this.tapSquare(i); else this.settle(t); this.paint(); return; }
    if (!done) return; if (p.i < 0) this.tapSquare(this.square(e)); else if (p.had) { this.sel = null; this.paint(); }
  },
  wheel(e) { if (this.at === 'pool' && this.mine()) { const d = e.deltaY || e.deltaX; this.turn(clamp(d, -120, 120) * (e.shiftKey ? .00002 : .00012)); } },
  // Lay the cue ball down: never on another one, and behind the line for the break.
  lay(x, y) { const g = this.g.pool, rest = g.b.filter(q => q[0]), e = 1e-4; x = clamp(x, -PL + BR + e, g.hand === 2 ? KITCHEN : PL - BR - e); y = clamp(y, -PW + BR + e, PW - BR - e); for (const q of rest) { const l = hypot(x - q[1], y - q[2]); if (l < 2 * BR + .0005 && l > 0) { x = q[1] + (x - q[1]) / l * (2 * BR + .001); y = q[2] + (y - q[2]) / l * (2 * BR + .001); } } if (abs(x) <= PL - BR && abs(y) <= PW - BR && (g.hand !== 2 || x <= KITCHEN) && free(rest, x, y)) this.ball = [x, y]; },

  /* ---- Keys: arrows and Enter play every game ---- */
  key(e, down) {
    const c = e.code || ''; if (!down) { this.held && this.held.delete(c); return true; } if (c === 'Escape') { if (!this.pl.side.hidden) this.pl.sidebar(null); else if (this.pick || this.sel != null) { this.pick = null; this.sel = null; this.paint(); } else if (this.spinOn) this.spinOpen(false); else this.leave(); return true; }
    if (c === 'KeyH' || c === 'KeyT') { if (!e.repeat) { e.preventDefault(); this.pl.chat(); } return true; } const arrow = /^Arrow/.test(c), go = c === 'Enter' || c === 'Space' || c === 'NumpadEnter'; if (go) e.preventDefault(); this.hint = true;
    if (this.at === 'pool') {
      if (e.target.closest && e.target.closest('.pg-ball') && arrow) { const s = this.spin, k = .1; this.setSpin(s[0] + (c === 'ArrowRight' ? k : c === 'ArrowLeft' ? -k : 0), s[1] + (c === 'ArrowUp' ? k : c === 'ArrowDown' ? -k : 0)); return true; }
      if (arrow || /^Key[WASD]$/.test(c) || /^Shift/.test(c)) (this.held = this.held || new Set()).add(c); else if (go && !e.repeat && this.mine()) { if (!this.power) this.power = .5; this.shoot(); } return true;
    }
    if (!this.mine()) return true; if (this.at === 'four') { if (c === 'ArrowLeft' || c === 'ArrowRight') { const flip = this.side === 1 ? -1 : 1; this.cur = this.cur < 0 ? 3 : clamp(this.cur + (c === 'ArrowRight' ? flip : -flip), 0, 6); this.pl.live(`Column ${this.side === 1 ? 7 - this.cur : this.cur + 1}${this.g.four.b[this.cur] === '.' ? '' : ', full'}`); } else if ((go || c === 'ArrowDown') && !e.repeat) { if (this.cur < 0) this.cur = 3; else this.tapSquare(this.cur); } return true; }
    const n = this.at === 'ttt' ? 3 : 8; if (arrow) { if (this.cur < 0) { this.cur = n === 3 ? 4 : this.sel != null ? this.sel : whites(this.g.chess) ? 52 : 12; return true; } const flip = this.side === 1 !== (n === 8 && this.pl.w.tables.chess.white === 1) ? -1 : 1; let x = this.cur % n, y = floor(this.cur / n); x = clamp(x + (c === 'ArrowRight' ? flip : c === 'ArrowLeft' ? -flip : 0), 0, n - 1); y = clamp(y + (c === 'ArrowDown' ? flip : c === 'ArrowUp' ? -flip : 0), 0, n - 1); this.cur = y * n + x; const b = this.g[this.at].b[this.cur]; this.pl.live(n === 8 ? `${nameSq(this.cur)}${b === '.' ? '' : ` ${b === b.toLowerCase() ? 'black' : 'white'} ${MAN[b.toLowerCase()]}`}` : `Row ${y + 1}, column ${x + 1}, ${b === '.' ? 'empty' : b === '0' ? 'X' : 'O'}`); } else if (go && !e.repeat && this.cur >= 0) this.tapSquare(this.cur);
    return true;
  },
  holding(dt) {
    const h = this.held; if (!h || !h.size || this.at !== 'pool' || !this.mine()) { this.heldFor = 0; return; } const has = c => h.has(c), fine = has('ShiftLeft') || has('ShiftRight'), t = this.heldFor = (this.heldFor || 0) + dt, a = (has('ArrowRight') ? 1 : 0) - (has('ArrowLeft') ? 1 : 0), p = (has('ArrowUp') ? 1 : 0) - (has('ArrowDown') ? 1 : 0);
    if (a) this.turn(a * dt * (fine ? .015 : .05 + min(1, t * .8) * .7)); if (p) { this.power = clamp(this.power + p * dt * (fine ? .15 : .55), 0, 1); this.dials(); }
    const g = this.g.pool, x = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0), y = (has('KeyS') ? 1 : 0) - (has('KeyW') ? 1 : 0); if (g.hand && (x || y)) { const s = this.pose.s, k = dt * (fine ? .08 : .4); this.lay(this.ball[0] + (x * s[1] + y * s[0]) * k, this.ball[1] + (y * s[1] - x * s[0]) * k); }
  },

  /* ---- Every frame ---- */
  tick(dt) {
    const w = this.pl.w, k = REDUCED.matches ? 9 : 2.1; this.k = clamp(this.k + (this.at ? dt : -dt) * k, 0, 1); w.tables.ttt.tick(dt); w.tables.chess.tick(dt); w.tables.four.tick(dt); if (this.film) this.rolling(dt); this.holding(dt); this.lines(w.tables.pool);
    const t = this.at && w.tables[this.at]; if (t && this.at === 'four') {
      const g = this.g.four, c = !this.mine() ? -1 : this.cur >= 0 ? this.cur : this.over == null ? -1 : this.over, ok = c >= 0 && g.b[c] === '.'; t.hover.visible = ok; for (const m of t.spot) m.visible = ok;
      if (ok) { const x = (c - 3) * C4, low = (() => { for (let r = 5; r >= 0; r--) if (g.b[r * 7 + c] === '.') return r; return 0; })(), y = (2.5 - low) * C4; t.hover.material = t.ghost[g.turn]; t.hover.position.set(x, .4 + (REDUCED.matches ? 0 : sin(performance.now() / 300) * .008), 0); for (const m of t.spot) { m.position.x = x; m.position.y = y; } }
    } else if (t && this.at !== 'pool') {
      const mine = this.mine(), i = !mine ? -1 : this.cur >= 0 ? this.cur : this.over == null ? -1 : this.over, ok = i >= 0 && (this.at === 'chess' || this.g.ttt.b[i] === '.' || this.cur >= 0); t.hover.visible = ok; if (ok) { const [a, b] = t.at(i); t.hover.position.set(a, t.y + .0012, b); }
      if (t.sel) { const s = mine ? this.sel : null; t.sel.visible = s != null; if (s != null) { const [a, b] = t.at(s); t.sel.position.set(a, t.y + .0006, b); } let d = 0, r = 0; const done = new Set(); if (s != null) for (const m of this.targets()) { const q = sqOf(m.slice(2)); if (done.has(q)) continue; done.add(q); const o = this.g.chess.b[q] === '.' ? t.dots[d++] : t.rings[r++]; if (!o) continue; const [a, b] = t.at(q); o.visible = true; o.position.set(a, t.y + .0018, b); } for (; d < t.dots.length; d++) t.dots[d].visible = false; for (; r < t.rings.length; r++) t.rings[r].visible = false; }
    }
    const me = this.pl.me; me.av.group.visible = !(this.k > .55 && this.at && this.side >= 0);
  },
  // Over the table: as close as it fits between the buttons, turned so the long side has the room.
  camera(cam, dt) {
    if (this.k <= 0) return; const key = this.at || this.from, t = this.pl.w.tables[key], W0 = innerWidth, H0 = innerHeight, low = H0 <= 480 && W0 >= 600, wide = W0 > 760, side = this.pl.panel, st = getComputedStyle(this.pl.el), n = v => parseFloat(st.getPropertyValue(v)) || 0;
    if (this.edgeAt !== W0 + 'x' + H0) { this.edgeAt = W0 + 'x' + H0; const p = document.createElement('div'); p.style.cssText = 'position:absolute;visibility:hidden;padding:var(--pl-t) var(--pl-r) var(--pl-b) var(--pl-l)'; this.pl.el.appendChild(p); const c = getComputedStyle(p); this.edge = ['Top', 'Right', 'Bottom', 'Left'].map(x => parseFloat(c['padding' + x]) || 0); p.remove(); } void n;
    const E = this.edge, pool = key === 'pool'; let box = low ? [10 + E[0], (pool ? 82 : 14) + E[1], 10 + E[2], 236 + E[3]] : [(pool && !wide ? 176 : 160) + E[0], pool ? 74 + E[1] : 14, (pool && !(wide && !side) ? 140 : 82) + E[2], pool && wide ? 74 : 14]; if (side) { if (wide) box[1] = 392 + (pool ? 66 : 0); else box[2] = max(box[2], H0 * .62 + 16); }
    if (!this.box || !this.at) this.box = this.box || box; this.box = this.box.map((v, i) => v + (box[i] - v) * min(1, dt * 7)); const B = this.box, w = max(60, W0 - B[1] - B[3]), h = max(60, H0 - B[0] - B[2]), tall = pool && h > w, up4 = key === 'four', tilt = pool ? 0 : up4 ? 1.36 : key === 'chess' ? .5 : .4;
    const q = this.pose = { s: pool ? (tall ? [-1, 0] : [0, 1]) : [0, this.side === 1 ? -1 : 1] }, a = tall ? t.half[1] + .03 : t.half[0] + .03, b = up4 ? t.half[1] + .03 : (tall ? t.half[0] : t.half[1]) * cos(tilt) + .03 + (tilt ? .06 : 0), fov = Math.tan(cam.fov * PI / 360); let D = max(2 * a / w, 2 * b / h) * H0 / (2 * fov); if (tilt && !up4) D += t.half[1] * sin(tilt) * .9; this.px = H0 / (2 * fov * D);
    t.top.updateWorldMatrix(true, false); const m = t.top.matrixWorld.elements, C = V.setFromMatrixPosition(t.top.matrixWorld).clone(), X = new V3(m[0], m[1], m[2]), up = new V3(m[4], m[5], m[6]), Z = new V3(m[8], m[9], m[10]), down = X.multiplyScalar(q.s[0]).addScaledVector(Z, q.s[1]).normalize(), eye = C.clone().addScaledVector(up, cos(tilt) * D).addScaledVector(down, sin(tilt) * D);
    const head = up.clone().multiplyScalar(sin(tilt)).addScaledVector(down, -cos(tilt)); Q.setFromRotationMatrix(M.lookAt(eye, C, head)); const k = this.k * this.k * (3 - 2 * this.k), v = cam.view && cam.view.enabled ? cam.view : { offsetX: 0, offsetY: 0 }, ox = (B[1] - B[3]) / 2, oy = (B[2] - B[0]) / 2; cam.position.lerp(eye, k); cam.quaternion.slerp(Q, k); cam.setViewOffset(W0, H0, v.offsetX + (ox - v.offsetX) * k, v.offsetY + (oy - v.offsetY) * k, W0, H0); cam.updateMatrixWorld();
    if (pool && this.el) { const p = this.el.querySelector('.pg-power'), x = min(W0 - B[1] + 10, B[3] + w / 2 + a * this.px + 14), y = B[0] + h / 2, hh = clamp(b * 2 * this.px, 170, h); p.style.left = `${x}px`; p.style.top = `${y - hh / 2}px`; p.style.height = `${hh}px`; }
  },

  /* ---- What it says around the board ---- */
  hud() {
    const pl = this.pl, k = this.at, el = this.el = document.createElement('div'); el.className = `pg ${k}`; pl.el.classList.add('gaming');
    el.innerHTML = `<div class="pg-top"><div class="pg-who"></div><p class="pg-say"></p><p class="pg-hint"></p></div><div class="pg-pick" hidden></div>
      ${k === 'pool' ? `<div class="pg-power" role="slider" tabindex="0" aria-label="Power. Pull down and let go to shoot" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div><i></i></div><b></b></div><div class="pg-spin" hidden><div class="pg-ball" tabindex="0" role="group" aria-label="Where the cue hits the ball. Use the arrow keys"><i></i></div></div>` : ''}
      <div class="pg-bot">${k === 'pool' ? `<div class="pg-aim"><button type="button" data-pg="spin" class="pg-spot" aria-label="Spin" title="Spin"><i></i></button><button type="button" data-pg="l" aria-label="Aim a little to the left">${ICON.left}</button><div class="pg-dial" aria-hidden="true"></div><button type="button" data-pg="r" aria-label="Aim a little to the right">${ICON.right}</button></div>` : ''}
      <div class="pg-acts"><button type="button" data-pg="leave">${ICON.leave}<span></span></button><button type="button" data-pg="again">${ICON.again}<span>New game</span></button><button type="button" data-pg="flag">${ICON.flag}<span>Give up</span></button><button type="button" data-pl="chat" class="pg-chat" aria-label="Chat">${ICON.chat}</button></div></div>`;
    pl.el.insertBefore(el, pl.side); el.addEventListener('click', e => this.click(e)); if (k === 'pool') this.gear(el);
  },
  click(e) {
    const b = e.target.closest('[data-pg]'); if (!b) return; const a = b.dataset.pg, f = () => this.pl && this.pl.canvas.focus({ preventScroll: true }); haptic(8);
    if (a === 'leave') { this.leave(); return; } if (a === 'again' || a === 'flag') { if (a === 'flag' && !b.dataset.sure) { b.dataset.sure = 1; b.lastChild.textContent = 'Really?'; setTimeout(() => { delete b.dataset.sure; if (b.isConnected) b.lastChild.textContent = 'Give up'; }, 3000); return; } this.op(this.at, { op: a === 'again' ? 'new' : 'resign' }).catch(x => UI.toast(x.message)); f(); }
    else if (a === 'promo') { this.pick = null; this.move({ m: b.dataset.m }); f(); } else if (a === 'spin') this.spinOpen(!this.spinOn); else if (a === 'l' || a === 'r') { if (this.mine()) this.turn((a === 'r' ? 1 : -1) * .0035); }
  },
  // The slider pulls the cue back and lets go; the dial turns it finely; the big ball is where the cue hits.
  gear(el) {
    const grab = (n, start, move, end) => { let id = null; const stop = e => { if (e.pointerId !== id) return; id = null; end(e.type === 'pointerup'); }; n.addEventListener('pointerdown', e => { if (id !== null) return; e.preventDefault(); if (start(e) === false) return; id = e.pointerId; n.setPointerCapture(id); }); n.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); }); n.addEventListener('pointerup', stop); n.addEventListener('pointercancel', stop); };
    const p = el.querySelector('.pg-power'), d = el.querySelector('.pg-dial'), s = el.querySelector('.pg-ball'); let y0 = 0, x0 = 0, off = 0;
    grab(p, e => { if (!this.mine()) return false; y0 = e.clientY; this.power = 0; p.classList.add('on'); this.hint = true; }, e => { const k = clamp((e.clientY - y0 - 6) / max(60, min(p.clientHeight - 60, innerHeight - y0 - 22)), 0, 1), was = this.power; this.power = k ? .03 + .97 * Math.pow(k, 1.5) : 0; if (floor(was * 10) !== floor(this.power * 10)) haptic(4); this.dials(); }, ok => { p.classList.remove('on'); if (ok && this.power) this.shoot(); else { this.power = 0; this.dials(); } this.pl && this.pl.canvas.focus({ preventScroll: true }); });
    grab(d, e => { if (!this.mine()) return false; x0 = e.clientX; }, e => { const k = e.clientX - x0; x0 = e.clientX; off += k; d.style.backgroundPositionX = `${off}px`; this.turn(k * .0011); }, () => {});
    const spin = e => { const r = s.getBoundingClientRect(); this.setSpin((e.clientX - r.left - r.width / 2) / (r.width / 2) * 1.25, -(e.clientY - r.top - r.height / 2) / (r.height / 2) * 1.25); }; grab(s, e => { if (!this.mine()) return false; spin(e); }, spin, () => { haptic(6); }); s.addEventListener('dblclick', () => this.setSpin(0, 0));
  },
  setSpin(x, y) { const l = hypot(x, y); if (l > 1) { x /= l; y /= l; } if (hypot(x, y) < .1) x = y = 0; this.spin = [x, y]; this.dials(); },
  spinOpen(on) { this.spinOn = on; const e = this.el && this.el.querySelector('.pg-spin'); if (!e) return; e.hidden = !on; if (on) e.firstChild.focus({ preventScroll: true }); else if (e.contains(document.activeElement)) this.pl.canvas.focus({ preventScroll: true }); },
  dials() { const el = this.el; if (!el || this.at !== 'pool') return; const p = el.querySelector('.pg-power'), v = Math.round(this.power * 100); p.style.setProperty('--p', this.power.toFixed(3)); p.setAttribute('aria-valuenow', v); p.querySelector('b').textContent = v ? `${v}%` : ''; for (const i of el.querySelectorAll('.pg-spot i, .pg-ball i')) i.style.transform = `translate(-50%,-50%) translate(${this.spin[0] * (i.parentNode.clientWidth * .36)}px,${-this.spin[1] * (i.parentNode.clientWidth * .36)}px)`; },
  words() {
    const k = this.at, g = this.g[k]; if (!g) return ['']; const name = i => (i === this.side ? 'You' : g.u[i] ? Party.nameOf(g.u[i]) : k === 'ttt' ? (i ? 'O' : 'X') : k === 'four' ? (i ? 'Blue' : 'Pink') : k === 'chess' ? (i === g.white ? 'White' : 'Black') : `Player ${i + 1}`), me = g.turn === this.side, alone = this.alone(), sign = i => (k === 'ttt' ? (i ? 'O' : 'X') : k === 'four' ? (i ? 'Blue' : 'Pink') : k === 'chess' ? (i === g.white ? 'White' : 'Black') : g.grp[i] ? (g.grp[i] === 'solid' ? 'solids' : 'stripes') : '');
    if (this.film) return ['']; if (g.over) return [g.over.w < 0 ? 'A draw' : g.over.w === this.side ? 'You won!' : `${name(g.over.w)} won`, g.over.why]; if (this.busy) return [''];
    const touch = matchMedia('(pointer: coarse)').matches, who = alone ? `${k === 'pool' ? (g.grp[g.turn] ? `Now the ${sign(g.turn)}` : 'Your shot') : `${sign(g.turn)} to move`}` : me ? 'Your turn' : g.u[g.turn] ? `${name(g.turn)}'s turn` : `Waiting for a player`; let hint = '';
    if (k === 'pool') { if (g.foul) hint = `${g.foul}. ${this.mine() ? 'Put the cue ball anywhere' : ''}`; else if (this.mine() && g.hand === 2) hint = 'Break! Drag the cue ball to move it'; else if (this.mine() && !g.grp[0] && !g.brk) hint = 'Any ball but the 8'; else if (this.mine() && !g.b.some(q => kindOf(q[0]) === g.grp[g.turn]) && g.grp[g.turn]) hint = 'Now the 8'; if (this.mine() && g.moves < 3 && !g.foul) hint = `${hint ? hint + '. ' : ''}${touch ? 'Tap a ball to aim, drag to turn, pull the slider to shoot' : 'Click a ball to aim, drag or scroll to turn, pull the slider to shoot'}`; }
    else if (k === 'chess' && g.check) hint = 'Check!'; else if (alone && g.moves < 2) hint = 'You move for both sides until someone joins';
    if (k === 'four' && this.mine() && g.moves < 2) hint = `${hint ? hint + '. ' : ''}${touch ? 'Tap a column to drop a disc' : 'Click a column, or use the arrow keys and Enter'}`;
    return [who, hint];
  },
  paint() {
    const el = this.el, k = this.at, g = this.g[k]; if (!el || !g) return; const live = this.film ? g : g, alone = this.alone(), set = (q, t) => { const e = el.querySelector(q); if (e.textContent !== t) e.textContent = t; }, sign = i => (k === 'four' ? `<i class="pg-d" style="--c:${COL[i]}"></i>` : k === 'ttt' ? `<i class="pg-x" style="color:${['#ff8fa8', '#6fc8f0'][i]}">${i ? '○' : '✕'}</i>` : k === 'chess' ? `<i class="pg-c ${i === g.white ? 'w' : 'b'}"></i>` : '');
    const html = [0, 1].map(i => { const u = this.latest[k].u[i], left = k === 'pool' && g.grp[i] ? live.b.map(q => q[0]).filter(n => kindOf(n) === g.grp[i]).sort((a, b) => a - b) : null; return `<div class="${!g.over && g.turn === i ? 'on' : ''}">${sign(i)}<span><b>${u ? esc(u === U.username ? 'You' : Party.nameOf(u)) : 'Empty seat'}</b>${left ? `<small class="pg-left" aria-label="${left.length} left">${(left.length ? left : [8]).map(n => `<i class="${n > 8 ? 's' : ''}" style="--c:${colorOf(n)}"></i>`).join('')}</small>` : k === 'pool' && !alone ? '<small>open</small>' : ''}</span><em>${this.latest[k].score[i]}</em></div>`; }).join(''); const who = el.querySelector('.pg-who'); if (who.dataset.h !== html) { who.dataset.h = html; who.innerHTML = html; }
    const [a, b] = this.words(); set('.pg-say', a || ''); set('.pg-hint', b || ''); el.classList.toggle('mine', this.mine()); el.classList.toggle('over', !!g.over);
    set('[data-pg="leave"] span', this.side < 0 ? 'Stop watching' : 'Leave'); el.querySelector('[data-pg="again"]').hidden = this.side < 0 || !(g.over || (alone && g.moves)); el.querySelector('[data-pg="flag"]').hidden = this.side < 0 || alone || !!g.over || !g.moves;
    const p = el.querySelector('.pg-pick'), show = this.pick && this.mine(); p.hidden = !show; const sig = show ? this.pick.join() : ''; if (p.dataset.s !== sig) { p.dataset.s = sig; p.innerHTML = show ? `<b>Turn the pawn into</b>${['q', 'r', 'b', 'n'].map(x => { const m = this.pick.find(y => y[4] === x); return m ? `<button type="button" data-pg="promo" data-m="${m}"><i>${PIECE[x][0]}</i>${PIECE[x][1]}</button>` : ''; }).join('')}` : ''; }
    if (!this.mine()) this.spinOpen(false); this.dials(); this.pl.badge();
  },
};

const css = `
#planet.gaming .pl-bot, #planet.gaming .pl-ask, #planet.gaming .pl-gold { display: none !important; }
.pg { position: absolute; inset: 0; pointer-events: none; animation: pl-in .3s ease-out; } .pg > *, .pg-bot > * { pointer-events: auto; }
.pg p { margin: 0; text-shadow: 0 1px 8px rgba(10,8,30,.75), 0 0 2px rgba(10,8,30,.6); }
.pg-top { position: absolute; top: calc(max(14px, calc(var(--pl-t) + 6px)) + 52px); left: 10px; right: 10px; display: flex; flex-direction: column; align-items: center; gap: 3px; text-align: center; pointer-events: none !important; }
.pg-who { display: flex; gap: 6px; max-width: 100%; } .pg-who > div { display: flex; align-items: center; gap: 9px; height: 42px; padding: 0 8px 0 13px; border-radius: 21px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); min-width: 0; transition: background .2s; } .pg-who > .on { background: #fffaf0; color: #2f2b45; }
.pg-who span { min-width: 0; text-align: left; } .pg-who b { display: block; font-size: 14px; line-height: 1.2; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pg-who small { display: block; font-size: 12px; opacity: .8; } .pg-who em { font-style: normal; font-weight: 800; font-size: 14px; line-height: 26px; min-width: 26px; height: 26px; border-radius: 13px; text-align: center; background: rgba(255,255,255,.16); } .pg-who .on em { background: rgba(47,43,69,.12); }
.pg-x { font-style: normal; font-weight: 800; font-size: 19px; line-height: 1; } .pg-who .on .pg-x { filter: brightness(.72) saturate(1.5); } .pg-c { width: 16px; height: 16px; border-radius: 50%; box-shadow: 0 0 0 2px rgba(140,130,160,.8); } .pg-c.w { background: #fff4dc; } .pg-c.b { background: #2b2531; } .pg-d { width: 18px; height: 18px; border-radius: 50%; background: radial-gradient(circle, transparent 40%, rgba(255,255,255,.35) 42% 50%, transparent 52%), var(--c); box-shadow: 0 0 0 2px rgba(75,58,140,.9); flex: none; }
.pg-left { display: flex !important; gap: 2px; height: 10px; margin-top: 2px; opacity: 1 !important; } .pg-left i { width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 .5px rgba(255,255,255,.55); } .pg-left .s { background: linear-gradient(#fffaf0 24%, var(--c) 24% 76%, #fffaf0 76%); }
.pg-say { font-size: 17px; font-weight: 800; min-height: 22px; line-height: 22px; } .pg-hint { font-size: 13.5px; line-height: 1.3; max-width: min(760px, 100%); }
.pg-bot { position: absolute; left: 10px; right: 10px; bottom: max(14px, calc(var(--pl-b) + 8px)); display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none !important; }
.pg-acts, .pg-aim, .pg-pick, .pg-spin { display: flex; align-items: center; gap: 2px; padding: 5px; border-radius: 27px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); }
#planet .pg button { height: 44px; min-width: 44px; border-radius: 22px; display: flex; align-items: center; justify-content: center; gap: 7px; font-weight: 700; font-size: 14px; } #planet .pg-acts button { padding: 0 15px 0 12px; } #planet .pg-acts .pg-chat { padding: 0; position: relative; } .pg button:hover { background: rgba(255,255,255,.16); } #planet .pg.over [data-pg="again"] { background: #ffd166; color: #33240a; }
.pg-chat[data-n]:not([data-n=""])::after { content: attr(data-n); position: absolute; top: 2px; right: 0; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; box-sizing: border-box; background: #ff6b8f; color: #33101c; font-size: 11.5px; line-height: 18px; font-weight: 800; }
.pg-pick { position: absolute; left: 50%; bottom: calc(max(14px, calc(var(--pl-b) + 8px)) + 64px); transform: translateX(-50%); flex-wrap: wrap; justify-content: center; } .pg-pick b { font-size: 13.5px; padding: 0 8px 0 12px; } #planet .pg-pick button { padding: 0 12px; } .pg-pick i { font-style: normal; font-size: 24px; line-height: 1; }
.pg-dial { width: min(230px, 42vw); height: 40px; border-radius: 12px; cursor: ew-resize; touch-action: none; background: repeating-linear-gradient(90deg, rgba(255,255,255,.62) 0 2px, transparent 2px 10px) 0 50% / 300px 18px repeat-x; -webkit-mask: linear-gradient(90deg, transparent, #000 25% 75%, transparent); mask: linear-gradient(90deg, transparent, #000 25% 75%, transparent); }
.pg-spot { position: relative; } .pg-spot::before { content: ''; width: 30px; height: 30px; border-radius: 50%; background: radial-gradient(circle at 36% 30%, #fff, #e9dfcf 75%); } .pg-spot i, .pg-ball i { position: absolute; left: 50%; top: 50%; width: 8px; height: 8px; border-radius: 50%; background: #e0483f; transform: translate(-50%,-50%); pointer-events: none; }
.pg-spin { position: absolute; left: 50%; bottom: calc(max(14px, calc(var(--pl-b) + 8px)) + 126px); transform: translateX(-50%); padding: 12px; border-radius: 90px; } .pg-ball { position: relative; width: 136px; height: 136px; border-radius: 50%; background: linear-gradient(rgba(47,43,69,.2), rgba(47,43,69,.2)) 50% 50% / 100% 1px no-repeat, linear-gradient(rgba(47,43,69,.2), rgba(47,43,69,.2)) 50% 50% / 1px 100% no-repeat, radial-gradient(circle at 36% 30%, #fff, #e9dfcf 75%); touch-action: none; cursor: crosshair; } .pg-ball i { width: 20px; height: 20px; }
.pg-power { position: absolute; width: 52px; border-radius: 26px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); touch-action: none; cursor: grab; box-sizing: border-box; padding: 8px; } .pg-power.on { cursor: grabbing; } .pg-power > div { position: relative; height: 100%; border-radius: 18px; background: linear-gradient(#8fe3a0, #ffd166 50%, #ff5a5a); -webkit-mask: linear-gradient(#000, #000); overflow: hidden; } .pg-power > div::before { content: ''; position: absolute; inset: 0; background: rgba(20,18,40,.66); top: calc(var(--p, 0) * 100%); }
.pg-power i { position: absolute; left: 0; right: 0; height: 40px; top: calc(var(--p, 0) * (100% - 40px)); border-radius: 18px; background: #fffaf0; display: block; } .pg-power i::after { content: ''; position: absolute; left: 50%; top: 14px; width: 9px; height: 9px; border: solid #2f2b45; border-width: 0 2.5px 2.5px 0; transform: translateX(-50%) rotate(45deg); box-sizing: border-box; } .pg-power b { position: absolute; right: calc(100% + 8px); top: calc(8px + var(--p, 0) * (100% - 56px) + 8px); font-size: 15px; padding: 3px 9px; border-radius: 11px; background: #fffaf0; color: #2f2b45; } .pg-power b:empty { display: none; }
.pg.pool:not(.mine) .pg-power, .pg.pool:not(.mine) .pg-aim { opacity: .35; pointer-events: none; } .pg-power, .pg-aim { transition: opacity .25s; }
@media (min-width: 761px) and (min-height: 481px) { #planet:not(:has(.pl-side:not([hidden]))) .pg.pool .pg-bot { flex-direction: row; justify-content: center; } .pg.pool .pg-spin { bottom: calc(max(14px, calc(var(--pl-b) + 8px)) + 68px); } }
@media (min-width: 761px) { #planet:has(.pl-side:not([hidden])) .pg { right: 378px; } #planet:has(.pl-side:not([hidden])) .pg.pool .pg-spin { bottom: calc(max(14px, calc(var(--pl-b) + 8px)) + 126px); } }
@media (max-width: 760px) { #planet:has(.pl-side:not([hidden])) .pg-bot { display: none; } }
@media (max-height: 480px) and (min-width: 600px) { #planet.gaming .pl-top { display: none; } .pg-top { top: calc(var(--pl-t) + 10px); left: calc(var(--pl-l) + 12px); right: auto; width: 212px; align-items: stretch; text-align: left; } .pg-who { flex-direction: column; } .pg-hint { font-size: 12.5px; } .pg-bot { right: auto; left: calc(var(--pl-l) + 12px); width: 212px; align-items: flex-start; gap: 5px; bottom: calc(var(--pl-b) + 8px); } #planet .pg-acts button { padding: 0 10px; min-width: 40px; } .pg-acts button:not([data-pg="again"]) span { display: none; } .pg-dial { width: 72px; } #planet .pg-aim button { min-width: 40px; height: 40px; } .pg-spin { left: calc(var(--pl-l) + 236px); bottom: 20px; transform: none; } .pg-pick { left: auto; right: 14px; transform: none; bottom: 12px; } }
@media (max-width: 420px) { .pg-who b { max-width: 96px; } #planet .pg-acts button { padding: 0 11px 0 9px; } .pg-hint { font-size: 13px; } }
@media (prefers-reduced-motion: reduce) { .pg { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Games = Games;
})();
