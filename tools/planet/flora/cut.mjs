/* Plants from scans: cuts single leaves, flowers and twigs out of scanned sheets (ambientCG, Poly Haven, all CC0), and puts them
   together into new pictures: a twig with many leaves, a bough, a flower. A picture is a set of planes like in image.mjs:
   r g b (linear colour), a (cover), x y (slopes, +y up), q (roughness), t (how much light comes through). */
import fs from 'node:fs'; import path from 'node:path';
import { load, scan, CACHE } from '../assets/fetch.mjs'; import { sharp, clamp, mix, step, toLin, rougher } from '../assets/image.mjs';
const { floor, sqrt, min, max, abs, sin, cos, PI, hypot, atan2, round, ceil } = Math, F = n => new Float32Array(n), KEYS = 'rgbaxyqt';
export const blank = (w, h) => ({ w, h, ...Object.fromEntries([...KEYS].map(k => [k, F(w * h)])) });

/* ---- Sheets ---- */
const MAPS = [['c', /(^|_)(Diffuse|diff)$/i], ['n', /(^|_)nor_gl$/i], ['r', /(^|_)rough$/i], ['o', /(^|_)(alpha|opacity|mask)$/i], ['t', /(^|_)translucency$/i]], PARTS = /^(twig|twigs|bark|trunk|branch|branches|leaves|leaf|dry)_/;
// "a:LeafSet016" from ambientCG, "fir_tree_01/twig" a part of a model from Poly Haven: { c: path, n: path, r, o, t }
export async function files(id, px = '2k') {
  if (id.startsWith('a:')) return scan(id, px); const [m, part] = id.split('/'), dir = path.join(CACHE, px, m + (part ? '_' + part : '')), done = path.join(dir, 'done'), out = {};
  if (!fs.existsSync(done)) { fs.mkdirSync(dir, { recursive: true }); const f = JSON.parse(await load('https://api.polyhaven.com/files/' + m)); for (const [k, re] of MAPS) { const n = Object.keys(f).find(x => re.test(x) && (part ? x.startsWith(part + '_') : !PARTS.test(x))), q = n && f[n][px], o = q && (k === 'o' ? q.png || q.jpg : q.jpg || q.png); if (o) { const file = path.join(dir, k + path.extname(o.url)); if (!fs.existsSync(file)) fs.writeFileSync(file, await load(o.url)); } } fs.writeFileSync(done, id); }
  for (const f of fs.readdirSync(dir)) if (/^[a-z]\.(jpg|png)$/.test(f)) out[f[0]] = path.join(dir, f); return out;
}
const LIN = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255));
async function raw(file, n) { const { data, info } = await sharp(file, { limitInputPixels: false }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }); return { d: data, w: info.width, h: info.height, c: info.channels }; }
// All separate things on a sheet, from top to bottom and left to right: each with its own planes. thr: how much cover counts; min: smallest area in pixels.
const had = new Map();
export async function sheet(id, { thr = .4, least = 1800, px = '2k' } = {}) {
  const key = id + thr + least; if (had.has(key)) return had.get(key);
  const f = await files(id, px), C = await raw(f.c), N = f.n && await raw(f.n), Q = f.r && await raw(f.r), O = f.o && await raw(f.o), { w, h } = C, cover = new Uint8Array(w * h), kx = O ? O.w / w : 1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cover[y * w + x] = O ? O.d[(floor(y * kx) * O.w + floor(x * kx)) * O.c] : 255;
  const id2 = new Int32Array(w * h), list = [], st = new Int32Array(w * h), T = thr * 255; let n = 0;
  for (let i = 0; i < w * h; i++) { if (id2[i] || cover[i] < T) continue; n++; let p = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0; st[p++] = i; id2[i] = n; while (p) { const j = st[--p], x = j % w, y = (j - x) / w; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const u = x + a, v = y + b; if (u < 0 || v < 0 || u >= w || v >= h) continue; const k = v * w + u; if (!id2[k] && cover[k] >= T) { id2[k] = n; st[p++] = k; } } } if (area >= least) list.push({ n, x0, x1, y0, y1, area }); }
  const at = (P, x, y, c) => { const k = P.w / w; return P.d[(min(P.h - 1, floor(y * k)) * P.w + min(P.w - 1, floor(x * k))) * P.c + min(c, P.c - 1)]; }, row = (h / 14);
  list.sort((a, b) => floor((a.y0 + a.y1) / 2 / row) - floor((b.y0 + b.y1) / 2 / row) || a.x0 - b.x0);
  const out = list.map(b => { const m = 3, W = b.x1 - b.x0 + 1 + m * 2, H = b.y1 - b.y0 + 1 + m * 2, S = blank(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = clamp(b.x0 - m + x, 0, w - 1), v = clamp(b.y0 - m + y, 0, h - 1), i = y * W + x, j = v * w + u; let own = id2[j] === b.n; if (!own) for (let q = -1; q <= 1 && !own; q++) for (let p = -1; p <= 1; p++) { const k = clamp(v + q, 0, h - 1) * w + clamp(u + p, 0, w - 1); if (id2[k] === b.n) { own = true; break; } } S.a[i] = own ? cover[j] / 255 : 0; S.r[i] = LIN[at(C, u, v, 0)]; S.g[i] = LIN[at(C, u, v, 1)]; S.b[i] = LIN[at(C, u, v, 2)]; if (N) { const nx = at(N, u, v, 0) / 127.5 - 1, ny = at(N, u, v, 1) / 127.5 - 1, nz = max(at(N, u, v, 2) / 127.5 - 1, .15); S.x[i] = clamp(nx / nz, -2, 2); S.y[i] = clamp(ny / nz, -2, 2); } S.q[i] = Q ? at(Q, u, v, 0) / 255 : .6; S.t[i] = 1; } S.box = b; return S; });
  had.set(key, out); return out;
}
export const forget = () => had.clear();
/* ---- One thing ---- */
// Its axis: from where it's held to its tip, in its own pixels. tip: 'n' 'e' 's' 'w', or [x of the foot, y, x of the tip, y] as parts of its box (y down).
export function axis(S, tip = 'n') {
  if (Array.isArray(tip)) { S.ax = [tip[0] * S.w, tip[1] * S.h, tip[2] * S.w, tip[3] * S.h]; return S; }
  const end = side => { let best = null, sum = 0, n = 0; const line = (along, count, across) => { for (let i = 0; i < count; i++) { sum = n = 0; for (let j = 0; j < across; j++) { const [x, y] = along(i, j); if (S.a[y * S.w + x] > .5) { sum += j; n++; } } if (n > 1) { best = along(i, sum / n); return; } } }; ({ n: () => line((i, j) => [j, i], S.h, S.w), s: () => line((i, j) => [j, S.h - 1 - i], S.h, S.w), w: () => line((i, j) => [i, j], S.w, S.h), e: () => line((i, j) => [S.w - 1 - i, j], S.w, S.h) })[side](); return best || [S.w / 2, S.h / 2]; }, back = { n: 's', s: 'n', e: 'w', w: 'e' }[tip]; S.ax = [...end(back), ...end(tip)]; return S;
}
// The colour's mean where it covers.
export function mean(S) { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < S.a.length; i++) { const a = S.a[i]; r += S.r[i] * a; g += S.g[i] * a; b += S.b[i] * a; n += a; } return [r / n, g / n, b / n]; }
// Brings its mean colour to another, keeping what makes it lively; con: contrast; far: how much of the difference in hue between things stays.
export function dye(list, to, { con = 1, far = .5, t = 1 } = {}) {
  const all = [0, 0, 0]; for (const S of list) mean(S).forEach((v, k) => all[k] += v / list.length);
  for (const S of list) { const own = mean(S), from = own.map((v, k) => mix(v, all[k], far)), l0 = (from[0] * .3 + from[1] * .6 + from[2] * .1); for (let i = 0; i < S.a.length; i++) { const f = 'rgb'.split('').map((c, k) => S[c][i] / max(from[k], 1e-4)), l = f[0] * .3 + f[1] * .6 + f[2] * .1; 'rgb'.split('').forEach((c, k) => { S[c][i] = clamp(to[k] * max(0, 1 + (f[k] - 1) * con), 0, .97); }); S.t[i] = clamp(t * (.35 + .65 * clamp(l, 0, 1.5))); } } return list;
}
function half(S) { const w = max(1, S.w >> 1), h = max(1, S.h >> 1), o = blank(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; const i = y * w + x, js = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([p, q]) => min(S.h - 1, y * 2 + q) * S.w + min(S.w - 1, x * 2 + p)); for (const j of js) a += S.a[j]; o.a[i] = a / 4; for (const k of 'rgbxyqt') { let s = 0; for (const j of js) s += S[k][j] * (a > 1e-4 ? S.a[j] / a : .25); o[k][i] = s; } } return o; }
const mips = S => { if (!S.mips) { S.mips = [S]; while (S.mips.at(-1).w > 6 && S.mips.at(-1).h > 6) S.mips.push(half(S.mips.at(-1))); } return S.mips; };

/* ---- Painting: y runs down; angle 0 points up, turns clockwise ---- */
// Puts S onto C with its foot at (x, y), so many pixels long. wide: broader or narrower, bend: it curves to its right (radians over its length),
// tilt: turned away round its length (-1 to 1: the far half gets narrower), dip: its tip leans away, light: brighter or darker, hue: warmer (+) or cooler, shade: how dark it makes what lies under it.
export function stamp(C, S, x, y, long, angle, { wide = 1, bend = 0, tilt = 0, dip = 0, light = 1, hue = 0, shade = .5, flip = false, through = 1, cover = 1, flat = 1 } = {}) {
  const [bx, by, tx, ty] = S.ax || axis(S).ax, L = hypot(tx - bx, ty - by), ux = (tx - bx) / L, uy = (ty - by) / L, len = long * (1 - abs(dip) * .5), sc = L / len, lod = clamp(floor(Math.log2(max(sc / max(wide, .4), 1)) + .35), 0, mips(S).length - 1), M = mips(S)[lod], k = 1 / (1 << lod);
  // how far it reaches to both sides of its axis, in its own pixels
  let out = 0, lo = 0, hi = L; for (const [px, py] of [[0, 0], [S.w, 0], [0, S.h], [S.w, S.h]]) { const s = (px - bx) * ux + (py - by) * uy, t = abs((px - bx) * uy - (py - by) * ux); out = max(out, t); lo = min(lo, s); hi = max(hi, s); }
  const R = ceil(hypot(hi / sc, out / sc * wide) * 1.15 + 6), ca = cos(angle), sa = sin(angle), K = bend / len, x0 = max(0, floor(x - R)), x1 = min(C.w - 1, ceil(x + R)), y0 = max(0, floor(y - R)), y1 = min(C.h - 1, ceil(y + R));
  const wr = wide * (1 - max(0, tilt) * .75), wl = wide * (1 - max(0, -tilt) * .75), warm = [1 + hue * .35, 1 + hue * .06, 1 - hue * .3];
  const place = (px, py) => {                              // a pixel -> how far along and across the thing's own line, which may bend
    const dx = px - x, dy = py - y, s = dx * sa - dy * ca, t = dx * ca + dy * sa; if (abs(K) < 1e-6) return [s, t]; const g = K < 0 ? -1 : 1, r = 1 / abs(K), q = r - t * g; return [atan2(s, q) * r, (r - hypot(s, q)) * g];
  };
  const pick = (s, t) => { const c = (flip ? -t : t) / (t > 0 ? wr : wl) * sc, a = s * sc; return [bx + ux * a - uy * c, by + uy * a + ux * c]; };
  if (shade > 0) { const m2 = mips(S)[min(mips(S).length - 1, lod + 2)], k2 = m2.w / S.w, o = long * .035 + 2; for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const c = j * C.w + i; if (C.a[c] < .02) continue; const [s, t] = place(i - o * .4, j - o), [u, v] = pick(s, t), a = tap(m2, m2.a, u * k2, v * k2); if (a > .02) { const f = 1 - a * shade; C.r[c] *= f; C.g[c] *= f; C.b[c] *= f; C.t[c] *= 1 - a * .55; } } }
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const [s, t] = place(i + .5, j + .5), [u, v] = pick(s, t); if (u < 0 || v < 0 || u > S.w || v > S.h) continue; const p = u * k - .5, q = v * k - .5, a = clamp(tap(M, M.a, p, q) * cover); if (a < .004) continue;
    const c = j * C.w + i, A = max(tap(M, M.a, p, q), 1e-4), g = n => tapA(M, n, p, q) / A, turn = angle + (abs(K) > 1e-6 ? s * K : 0), ct = cos(turn), st = sin(turn); let nx = g(M.x), ny = g(M.y);
    // the thing's own frame: up is along its axis; image +y up. Slopes are turned like the thing itself.
    { const ax = ux, ay = -uy, sx = nx * ay - ny * ax, sy = nx * ax + ny * ay; nx = (flip ? -1 : 1) * sx * flat; ny = sy * flat; nx += tilt * (t > 0 ? .9 : .5); ny += dip * .8; const rx = nx * ct + ny * st, ry = ny * ct - nx * st; nx = rx; ny = ry; }
    const f = light * (1 - max(0, -dip) * .1), r = clamp(g(M.r) * f * warm[0]), gg = clamp(g(M.g) * f * warm[1]), b = clamp(g(M.b) * f * warm[2]), tr = g(M.t) * through, qq = g(M.q), B = C.a[c], o = a + B * (1 - a); if (o < 1e-4) continue;
    const m = (n, val) => { C[n][c] = (val * a + C[n][c] * B * (1 - a)) / o; }; m('r', r); m('g', gg); m('b', b); m('x', nx); m('y', ny); m('q', qq); m('t', tr * (1 - B * .35)); C.a[c] = o;
  } return C;
}
function tap(M, P, x, y) { const i = floor(x), j = floor(y), u = x - i, v = y - j, g = (a, b) => (a < 0 || b < 0 || a >= M.w || b >= M.h ? 0 : P[b * M.w + a]); return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; }
function tapA(M, P, x, y) { const i = floor(x), j = floor(y), u = x - i, v = y - j, g = (a, b) => { if (a < 0 || b < 0 || a >= M.w || b >= M.h) return 0; const k = b * M.w + a; return P[k] * M.a[k]; }; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; }
/* A stem along points [x, y], r0 to r1 pixels thick: round, with a little life in its colour. */
export function stem(C, pts, r0, r1, col, { seed = 1, shade = .4, rough = .8, through = 0, knots = .15 } = {}) {
  const line = smooth(pts), len = line.at(-1)[2]; let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9; for (const [x, y] of line) { bx0 = min(bx0, x); bx1 = max(bx1, x); by0 = min(by0, y); by1 = max(by1, y); }
  const m = max(r0, r1) * 2 + 3; for (let j = max(0, floor(by0 - m)); j <= min(C.h - 1, by1 + m); j++) for (let i = max(0, floor(bx0 - m)); i <= min(C.w - 1, bx1 + m); i++) {
    let best = 1e9, at = 0, dx = 0, dy = 1, side = 0; for (let k = 0; k < line.length - 1; k++) { const [ax, ay, s0] = line[k], [bx, by, s1] = line[k + 1], ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1e-9, t = clamp(((i + .5 - ax) * ex + (j + .5 - ay) * ey) / l2), qx = i + .5 - ax - ex * t, qy = j + .5 - ay - ey * t, d = qx * qx + qy * qy; if (d < best) { best = d; at = mix(s0, s1, t); const l = sqrt(l2); dx = ex / l; dy = ey / l; side = qx * -dy + qy * dx; } }
    const t = at / len, n1 = sin(at * .11 + seed * 7) * .5 + sin(at * .37 + seed * 3) * .5, r = mix(r0, r1, t ** .8) * (1 + n1 * knots), d = sqrt(best), a = clamp(r - d + .5), c = j * C.w + i; if (a <= 0) { if (shade && d < r * 2.2 && C.a[c] > .02) { const f = 1 - shade * (1 - (d - r) / (r * 1.2)) * .6; C.r[c] *= f; C.g[c] *= f; C.b[c] *= f; } continue; }
    const e = clamp(side / max(r, .3), -1, 1), nz = sqrt(max(.12, 1 - e * e)), sx = e / nz * .9, nx = sx * -dy, ny = -(sx * dx), life = 1 + n1 * .18 + sin(at * 1.7 + side * 2.3 + seed) * .09, B = C.a[c], o = a + B * (1 - a), put = (n, val) => { C[n][c] = (val * a + C[n][c] * B * (1 - a)) / o; }; put('r', col[0] * life); put('g', col[1] * life); put('b', col[2] * life); put('x', nx); put('y', ny); put('q', rough); put('t', through); C.a[c] = o;
  } return C;
}
export function smooth(pts, n = 7) { const out = [], q = i => pts[clamp(i, 0, pts.length - 1)], c = (a, b, d, e, t) => b + .5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a))); for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < n; k++) { const t = k / n; out.push([c(q(i - 1)[0], q(i)[0], q(i + 1)[0], q(i + 2)[0], t), c(q(i - 1)[1], q(i)[1], q(i + 1)[1], q(i + 2)[1], t)]); } out.push([...pts.at(-1)]); let s = 0; out.forEach((p, i) => { if (i) s += hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]); p[2] = s; }); return out; }
// Where one is on a smooth line, 0 to 1: [x, y, angle].
export function on(line, t) { const s = t * line.at(-1)[2]; let i = 1; while (i < line.length - 1 && line[i][2] < s) i++; const a = line[i - 1], b = line[i], k = clamp((s - a[2]) / max(b[2] - a[2], 1e-6)); return [mix(a[0], b[0], k), mix(a[1], b[1], k), atan2(b[0] - a[0], -(b[1] - a[1]))]; }
// A whole picture as one thing to stamp again (a twig into a bough). Its foot is the middle of the lower edge unless said otherwise.
export function thing(C, foot = [.5, 1], tip = [.5, 0]) { C.ax = [foot[0] * C.w, foot[1] * C.h, tip[0] * C.w, tip[1] * C.h]; C.mips = null; return C; }
export function shrink(C, n = 1) { let S = C; for (let i = 0; i < n; i++) S = half(S); S.mips = null; return S; }
