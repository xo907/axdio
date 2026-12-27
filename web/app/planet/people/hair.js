/* Axdio — The planet: hair. Solid, sculpted locks like on a carefully made toy: each grows from a spot on the scalp, falls
   along the head, round ears and shoulders, and ends in a point. Locks laid side by side (fan) are each as wide as the way to
   their neighbours, so they fill the head; a cap in the colour of the roots lies under them, so there are never holes.
   Angles round the head: az 0 is the front, 90 their left; el 0 the middle of the head's height, 90 the crown. */
import { Field, clamp, mix, ease, rng } from '/web/app/planet/people/field.js';
import { INDEX } from '/web/app/planet/people/bones.js';
import * as K from '/web/app/planet/people/kit.js';
const { sin, cos, asin, PI, hypot, abs, min, max, pow, atan2 } = Math, RAD = PI / 180;

// The hairline: heights (face space) at angles from the front to the nape.
const LINE = [[0, .428], [22, .422], [42, .385], [56, .315], [68, .235], [80, .22], [92, .25], [104, .215], [118, .12], [140, .055], [180, .035]];
export const lineAt = (line, az) => { az = abs(((az + 540) % 360) - 180); let i = 0; while (i < line.length - 2 && line[i + 1][0] < az) i++; const a = line[i], b = line[i + 1], t = clamp((az - a[0]) / (b[0] - a[0])); return mix(a[1], b[1], t * t * (3 - 2 * t)); };
const unit = v => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class Hair {
  constructor(M, how = {}) {
    this.M = M; this.how = how; const s = M.kind.skull; this.C = M.spot(s[0], s[1], s[2]); this.S = [s[3] * M.k, s[4] * M.k, s[5] * M.k]; this.rnd = rng(how.seed || 7); this.line = how.line || LINE; this.mass = new Field(); this.bone = this.bones();
  }
  // The scalp at two angles: where, and which way is out.
  scalp(az, el, up = 0) { const a = az * RAD, e = el * RAD, n = [cos(e) * sin(a), sin(e), cos(e) * cos(a)], S = this.S, C = this.C, o = unit([n[0] / S[0], n[1] / S[1], n[2] / S[2]]); return { p: C.map((c, i) => c + n[i] * S[i] + o[i] * up), n: o }; }
  // How far a point is off the scalp, about.
  off(x, y, z) { const C = this.C, S = this.S, a = (x - C[0]) / S[0], b = (y - C[1]) / S[1], c = (z - C[2]) / S[2], k0 = hypot(a, b, c), k1 = hypot(a / S[0], b / S[1], c / S[2]); return k0 < 1e-5 ? -S[1] : k0 * (k0 - 1) / k1; }
  az(p) { return atan2(p[0] - this.C[0], p[2] - this.C[2]) / RAD; }
  // The cap under it all, down to the hairline.
  cap(up = .01, line = this.line) {
    const M = this.M, s = M.kind.skull, n = M.level ? 18 : 36, k = M.level ? 4 : 7, S = this.S, m = K.grid(n, k, (i, j) => { const az = i / n * 360, low = asin(clamp((lineAt(line, az) - s[1]) / s[4], -.98, .98)) / RAD, v = j / k; return this.scalp(az, mix(89.5, low, v), up * M.k * (1 - ease(.8, 1, v) * .85)).p; }, { flip: true });
    this.give(m, i => [.3, sin((i / (k + 1) | 0) / n * 60) * .8, .45, ...unit([0, -1, .001])], 'head', { least: .5 }); const C = this.C, H = M.R.head.y; this.mass.own((x, y, z) => max(this.off(x, y, z) - .006, H + lineAt(line, this.az([x, y, z])) * M.k - y), ...C, max(...S) + .01, .05, { k: 0 });
  }
  give(m, strand, bone = this.bone, more = {}) { this.M.put('hair', m, { slot: 'hair', strand, bone, least: .16, ...more }); }
  // Long hair hangs on the bones at the back and at the sides, so it can swing.
  bones() {
    const H = this, R = this.M.R, k = this.M.k; return function (x, y, z) {
      const W = this.W, off = H.off(x, y, z), low = H.C[1] - y, back = ease(.02, -.09, z - H.C[2]), side = ease(.1, .2, abs(x) / k) * (1 - back * .6), hang = (H.how.hang ?? 1) * ease(.02, .2, low / k) * ease(.004, .05, off + max(0, low - .2 * k) * .5), s = x > 0 ? 'L' : 'R', b = hang * (back / (back + side + 1e-4)), t = hang * (side / (back + side + 1e-4)); W.fill(0); W[INDEX.head] = 1 - b - t;
      const q = clamp((R.mane.y - y) / max(.01, R.mane.y - R.mane3.y)), a = clamp(1 - q * 2), c = clamp(q * 2 - 1); W[INDEX.mane] = b * a; W[INDEX.mane2] = b * (1 - a - c); W[INDEX.mane3] = b * c; const e = ease(R['tress' + s].y, R['tress2' + s].y, y); W[INDEX['tress' + s]] = t * (1 - e); W[INDEX['tress2' + s]] = t * e; this.best();
    };
  }
  shoulder(p) { const M = this.M, q = M.armAt(p[0], p[1], p[2]); return q[0] > .2 ? 9 : q[1] - .052 * M.girth; }

  /* The way one lock goes. az, el: where it grows (or at, dir: a place and a direction); way: where it's combed to (0 straight down, 90 towards their left, -90 their right,
     180 up); len: how long (face space) or to: the height it ends at (a number, or (az) → height); lift: how far off the scalp it lies; fall: how hard it hangs; stick: how closely
     it follows the head; curl, turns / wave, waves: how it winds; up: how much it stands up first; push: [x, y, z] a steady wind; flip: its end turns out; hold: up to where along it the head can hold it; free: ignores the head. */
  walk({ az = 0, el = 0, way = 0, len = .2, to, lift = .012, root = .004, fall = 1, stick = 1, curl = 0, turns = 1.5, wave = 0, waves = 2, up = 0, push, flip = 0, free = false, at, dir, hold = .75, id = this.rnd(), n = 8 }) {
    const M = this.M, k = M.k, s = at ? { p: at.slice(), n: unit(dir || [0, 1, 0]) } : this.scalp(az, el, root * k), N = to === undefined ? max(12, Math.ceil(len / .045)) : 26, D = len * k / N, side = [cos(az * RAD), 0, -sin(az * RAD)]; let p = s.p, o = s.n, t = cross(o, side); if (t[1] > 0) t = t.map(v => -v);
    let d = unit(dir ? dir : t.map((v, i) => v * cos(way * RAD) + side[i] * sin(way * RAD) + o[i] * up)); const own = typeof to === 'function', deep = (own ? to(62) : to ?? 1) < .17, all = [{ p, o, d }], C = this.C, S = this.S, R = M.R;
    for (let i = 0; i < N; i++) {
      const u = i / N; d = [d[0], d[1] - fall * 9 * D * (.25 + u), d[2]]; const b = cross(d, o); if (curl) { const q = u * turns * PI * 2 + id * 6, e = curl * D * 34; d = d.map((v, j) => v + (b[j] * cos(q) + o[j] * sin(q) * .8) * e); } if (wave) { const q = cos(u * waves * PI * 2 + id * 6) * wave * D * 40; d = d.map((v, j) => v + b[j] * q); } if (push) d = d.map((v, j) => v + push[j] * D * 10); if (flip && u > .55) d = d.map((v, j) => v + o[j] * flip * D * 30 * (u - .45));
      d = unit(d); p = p.map((v, j) => v + d[j] * D);
      // Eyes stay free: what would fall over them ends above them (a fringe does so by itself), or (when it goes on to the chin) is drawn aside like a curtain.
      if (!free) { const h = (p[1] - R.head.y) / k, a = this.az(p); if (h < .36 && h > .03 && abs(a) < 58 && !(own && to(a) > .25)) { if (deep) { const w = ((a < 0 ? -58 : 58) - a) * ease(.36, .3, h) * RAD, x = p[0] - C[0], z = p[2] - C[2]; p = [C[0] + x * cos(w) + z * sin(w), p[1], C[2] + z * cos(w) - x * sin(w)]; } else if (h < .315 && abs(a) < 50 && i > 1) break; } }
      if (!free) {
        const lie = lift * k, e = this.off(...p); if (e < lie || (stick && e < lie + .02 * k && u < hold)) { const q = unit([(p[0] - C[0]) / S[0] ** 2, (p[1] - C[1]) / S[1] ** 2, (p[2] - C[2]) / S[2] ** 2]), m = (lie - e) * (e < lie ? 1 : .5 * stick), z = dot(d, q); p = p.map((v, j) => v + q[j] * m); if (z < 0 || stick) d = unit(d.map((v, j) => v - q[j] * z * (z < 0 ? 1 : .6 * stick))); o = q; } else { const z = dot(o, d); o = unit(o.map((v, j) => v - d[j] * z)); }
        if (p[1] < R.neck.y + .06) { const near = (x, y, z) => min(M.trunkAt(x, y, z), this.shoulder([x, y, z])) - this.clear, e2 = near(...p); if (e2 < 0) { const h = .004, q = unit([near(p[0] + h, p[1], p[2]) - e2, near(p[0], p[1] + h, p[2]) - e2, near(p[0], p[1], p[2] + h) - e2]), z = dot(d, q); p = p.map((v, j) => v - q[j] * e2); if (z < 0) d = unit(d.map((v, j) => v - q[j] * z)); o = q; } }
      } all.push({ p, o, d }); if (to !== undefined && d[1] < .3 && (p[1] - R.head.y) / k < (typeof to === 'function' ? to(this.az(p), i) : to)) break;
    }
    if (!free && M.blocks.length) { const end = all[all.length - 1].p, low = (end[1] - R.head.y) / k; if (low > .1) for (let i = 4; i < all.length; i++) if (M.blocks.some(f => f(all[i].p))) { all.length = i; break; } }
    const L = [0]; for (let i = 1; i < all.length; i++) L.push(L[i - 1] + hypot(...all[i].p.map((v, j) => v - all[i - 1].p[j]))); const c = max(4, M.level ? Math.round(n * .55) : n), out = []; let i = 0; for (let j = 0; j <= c; j++) { const w = L[L.length - 1] * j / c; while (i < L.length - 2 && L[i + 1] < w) i++; const q = clamp((w - L[i]) / max(1e-6, L[i + 1] - L[i])), A = all[i], B = all[i + 1]; out.push({ p: A.p.map((v, e) => mix(v, B.p[e], q)), o: unit(A.o.map((v, e) => mix(v, B.o[e], q))), d: unit(A.d.map((v, e) => mix(v, B.d[e], q))), u: j / c }); } out.id = id; out.long = L[L.length - 1]; return out;
  }
  clear = .034;                                          // how far long hair stays off the shoulders (clothes lie there)
  // One lock: walk() and how thick: w its width, th its thickness as a share of that, tip: how thick its end is (0 a point), from: where along it it's widest.
  lock({ w = .05, th = .42, tip = .04, wide = .4, belly = .4, ...o }) { const pts = this.walk({ ...o, lift: (o.lift ?? .012) + th * w * .3 }), k = this.M.k; this.sweep(pts, u => { const a = mix(.6, 1, ease(0, wide, u)) * (u > wide ? 1 - (1 - tip) * pow((u - wide) / (1 - wide), 1.8) : 1); return [w * k * .5 * a, w * k * th * .5 * mix(a, 1, .25) * (u > .9 ? mix(1, .35, (u - .9) / .1) : 1)]; }, pts.id, belly); }
  /* Locks side by side. list: what walk() takes, for each; closed: the last one is next to the first. fill: how much they overlap, most, least: how wide they may be,
     thick: metres at their thickest, taper: from where on they get thinner. */
  fan(list, { closed = false, fill = 1.35, most = .13, least = .022, thick = .03, taper = .6, tip = .03, belly = .4 } = {}) {
    const k = this.M.k, P = list.map(o => this.walk(o)), n = P.length, gap = (a, b, j) => hypot(...a[j].p.map((v, i) => v - b[min(j, b.length - 1)].p[i])); P.forEach((pts, i) => {
      const a = closed || i ? P[(i + n - 1) % n] : null, b = closed || i < n - 1 ? P[(i + 1) % n] : null, W = pts.map((_, j) => clamp((a && b ? (gap(pts, a, j) + gap(pts, b, j)) / 2 : gap(pts, a || b, j)) * fill, least * k, most * k)); for (let j = W.length - 2; j > 0; j--) W[j] = (W[j - 1] + 2 * W[j] + W[j + 1]) / 4;
      this.sweep(pts, u => { const q = u * (W.length - 1), e = min(W.length - 2, q | 0), w = mix(W[e], W[e + 1], q - e), a = u > taper ? 1 - (1 - tip) * pow((u - taper) / (1 - taper), 1.7) : 1; return [w * .5 * a, min(thick * k, w * .55) * .5 * mix(.55, 1, ease(0, .3, u)) * mix(a, 1, .2) * (u > .92 ? mix(1, .3, (u - .92) / .08) : 1)]; }, pts.id, belly);
    });
  }
  // A lens with a soft ridge, swept along: its broad side out.
  sweep(pts, size, id, belly = .4) {
    const M = this.M, top = M.level ? 3 : 5, low = M.level ? 1 : 2, S = []; for (let i = 0; i <= top; i++) { const x = -cos(i / top * PI); S.push([x, pow(max(0, 1 - x * x), .6)]); } for (let i = 1; i <= low; i++) { const x = cos(i / (low + 1) * PI); S.push([x, -belly * (1 - x * x)]); }
    const n = S.length, L = pts.length, m = K.empty(), info = []; let was = null;
    for (let i = 0; i < L; i++) {
      const { o, u } = pts[i], a = pts[max(0, i - 1)].p, b = pts[min(L - 1, i + 1)].p, t = unit(b.map((v, j) => v - a[j])), z = dot(o, t), q = unit(o.map((v, j) => v - t[j] * z)), B = cross(t, q), [w, h] = size(u); let c = pts[i].p; for (const f of M.presses) c = f(c, h);
      if (was) this.mass.cone(...was.c, ...c, M.far ? was.r : was.h, M.far ? (w + h) * .5 : h * .8, { k: M.far ? .02 : .006, cell: .03 }); was = !M.far || i % 2 === 0 || i === L - 1 || !was ? { c, r: (w + h) * .5, h: h * .8 } : was; for (let j = 0; j <= n; j++) { const [x, y] = S[j % n]; m.P.push(...c.map((v, e) => v + B[e] * x * w + q[e] * y * h)); info.push([u, x * .98, id, ...t]); }
    } if (M.far) return;
    const r = n + 1, end = m.P.length / 3; for (const i of [0, L - 1]) { const c = [0, 1, 2].map(e => { let s = 0; for (let j = 0; j < n; j++) s += m.P[(i * r + j) * 3 + e]; return s / n; }), h = size(pts[i].u)[1] * (i ? 1 : -.4), d = pts[i].d; m.P.push(...c.map((v, e) => v + d[e] * h)); info.push([i ? 1 : 0, 0, id, ...d]); }
    for (let i = 0; i + 1 < L; i++) for (let j = 0; j < n; j++) { const a = i * r + j, b = a + 1, c = a + r, d = c + 1; m.T.push(a, b, c, b, d, c); } for (let j = 0; j < n; j++) { m.T.push(end, j + 1, j); const e = (L - 1) * r; m.T.push(end + 1, e + j, e + j + 1); }
    m.N = Array.from({ length: m.P.length }, (_, i) => (i % 3 === 1 ? 1 : 0)); K.smooth(m, -2); this.give(m, i => info[i]);
  }
  // Locks from az a to b, n of them, each made by how(t from 0 to 1, az, i).
  row(n, a, b, how) { for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : .5, az = mix(a, b, t) + (this.rnd() - .5) * 4, h = how(t, az, i), j = this.rnd(); if (h) this.lock({ az, ...h, len: h.len * (.93 + j * .14) }); } }
  // All round from one spot, like the whorl of short hair. to: (az) → the height it reaches down to; each may change its lock: (a: which way it goes, 0 to the back) → {...}.
  whorl({ az = 180, el = 70, n = 18, to, len = .75, each = () => ({}), ...o }) { this.fan(Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * 360 - 180; return { az, el, way: a, len, to, lift: .012, n: 9, id: this.rnd(), ...each(a, i) }; }), { closed: true, ...o }); }
  /* ---- Building blocks of the styles ---- */
  // Combed to one spot (az, el): a bun or a tail sits there. The locks run from the hairline to it.
  slick(az = 180, el = 40, { n = 22, thick = .02, down = .012, ...o } = {}) { this.cap(.018); this.whorl({ az, el, n, len: 1.05, to: a => lineAt(this.line, a) + down, fall: 1.1, thick, taper: .86, tip: .5, ...o }); }
  // Combed back from the forehead and the temples, over the crown, for spots low at the back.
  back(n = 13, len = .62, o = {}) { this.fan(Array.from({ length: n }, (_, i) => { const a = (i / (n - 1) * 2 - 1) * 74; return { az: a, el: asin(clamp((lineAt(this.line, a) + .012 - this.M.kind.skull[1]) / this.M.kind.skull[4], -.9, .9)) / RAD, way: 180 - a * .62, len: len - abs(a) * .0012, lift: .018, fall: 0, stick: 1, hold: 1, n: 10, id: this.rnd() }; }), { thick: .03, taper: .85, tip: .6, most: .11, ...o }); }
  // The height hair ends at, all round, from pairs [az, height], a little uneven.
  ends(line, uneven = .012) { return az => lineAt(line, az) + (this.rnd() - .5) * uneven; }
  // Hair wound up into a bun, r big, on the scalp at az, el.
  bun(az, el, r = .1, turns = 3) {
    const k = this.M.k, s = this.scalp(az, el, r * .55 * k), o = s.n, a = unit(cross(o, abs(o[1]) > .9 ? [0, 0, 1] : [0, 1, 0])), b = cross(o, a), N = this.M.level ? 14 : 30, pts = []; r *= k;
    for (let i = 0; i <= N; i++) { const u = i / N, e = mix(-.75, 1.35, u), t = u * turns * PI * 2 + az, q = a.map((v, j) => v * cos(t) + b[j] * sin(t)), n = q.map((v, j) => v * cos(e) + o[j] * sin(e)); pts.push({ p: s.p.map((v, j) => v + n[j] * r * .74), o: unit(n), d: q, u }); }
    this.sweep(pts, u => [r * .36 * mix(.8, 1, sin(u * PI)), r * .34], this.rnd(), .7); this.mass.ball(...s.p, r * .95, r * .95, r * .95, { k: .01, cell: .03 }); const c = K.move(K.ball(r * .8, 10), { at: s.p }); this.give(c, () => [.3, 0, .5, ...a], 'head');
  }
  // A band round where a tail begins.
  tie(az, el, r = .034, role = 2) { const k = this.M.k, s = this.scalp(az, el, .022 * k), t = K.tube(K.disc(r * k, 12).map(([x, y]) => [x, 0, y, .011 * k]), 6, { closed: true }), o = s.n, a = unit(cross(o, abs(o[1]) > .9 ? [0, 0, 1] : [0, 1, 0])); this.M.put('wear', K.move(t, { basis: [a, o, cross(a, o)], at: s.p }), { slot: 'hair', role, stuff: 'velvet', sew: 0, bone: 'head', from: 1 }); }
  // A tail of n locks out of one spot; out: how far it stands off before it falls.
  tail(az, el, len = .42, { n = 7, w = .085, out = .5, fall = 1.1, spread = .5, ...o } = {}) { const s = this.scalp(az, el, .02 * this.M.k), side = [cos(az * RAD), 0, -sin(az * RAD)]; for (let i = 0; i < n; i++) { const t = i / (n - 1) * 2 - 1, u = i % 2 ? .25 : -.1; this.lock({ at: s.p, dir: [s.n[0] + side[0] * t * spread, s.n[1] + out + u, s.n[2] + side[2] * t * spread], az, len: len * (1 - .12 * abs(t)), w, th: .55, fall, stick: 0, lift: .02, n: 10, belly: .8, wide: .35, ...o }); } }
  // A plait: short locks over each other, left and right in turn, along the way a tail would fall.
  plait(az, el, len = .4, { r = .04, n = 9, out = .25, ...o } = {}) {
    const s = this.scalp(az, el, .02 * this.M.k), P = this.walk({ at: s.p, dir: [s.n[0], s.n[1] + out, s.n[2]], az, len, stick: 0, lift: .03, fall: 1.2, n: this.M.level ? 14 : n * 2, ...o }), k = this.M.k, L = P.length - 1, m = this.M.level ? 5 : n;
    for (let i = 0; i < m; i++) for (const q of [1, -1]) { const a = (i + (q > 0 ? 0 : .5)) / m, g = r * k * mix(1, .62, a), pts = Array.from({ length: 6 }, (_, j) => { const u = j / 5, e = min(L, (a + u * 1.5 / m) * L), c = min(L - 1, e | 0), A = P[c], B = P[c + 1], b = cross(A.d, A.o), x = q * g * .85 * cos(u * PI * .8), y = g * .5 * sin(u * PI); return { p: A.p.map((v, w) => mix(v, B.p[w], e - c) + b[w] * x + A.o[w] * y), o: unit(A.o.map((v, w) => v + b[w] * q * .5)), d: A.d, u }; }); this.sweep(pts, u => [g * .62 * mix(.7, 1, sin(u * PI)), g * .55 * mix(.6, 1, sin(u * PI))], (i * 2 + q) * .13 % 1, 1); }
    const e = P[L]; for (let i = -1; i < 2; i++) this.lock({ at: e.p, dir: [e.d[0] + i * .3, e.d[1], e.d[2]], len: .07, w: .036, th: .7, stick: 0, free: true, n: 4 });
  }
  // Small round curls all over: n of them, r big; to(az): how far down.
  curls(n, r, to, { up = .4, puff = 0, top = 90 } = {}) {
    const k = this.M.k, seg = this.M.level ? 5 : 8, m = this.M.level ? n * .55 | 0 : n; for (let i = 0; i < m; i++) { const y = 1 - (i + .5) / m * 1.55, el = asin(clamp(y, -1, 1)) / RAD, az = ((i * 137.508) % 360) - 180, j = this.rnd(), q = r * mix(.82, 1.2, j) * (this.M.level ? 1.3 : 1), s = this.scalp(az, el, (q * up + puff * ease(-.4, .4, y)) * k), h = (s.p[1] - this.M.R.head.y) / k; if (h < to(az) || el > top) continue; let p = s.p; for (const f of this.M.presses) p = f(p, q * k * .5); const b = K.move(K.ball(q * k, seg), { at: p, size: [1, .92, 1] }), t = j * 6; this.give(b, (e, g) => { const x = g.P[e * 3] - p[0], z = g.P[e * 3 + 2] - p[2], y2 = g.P[e * 3 + 1] - p[1]; return [.35 + .5 * clamp(y2 / (q * k) * .5 + .5), sin(atan2(z, x) * 2 + t + y2 / (q * k) * 4) * .9, j, ...unit([-z, .3 * q * k, x + 1e-5])]; }, 'head'); this.mass.ball(...p, q * k * .96, q * k * .96, q * k * .96, { k: .02, cell: .03 }); }
  }
}

/* ---- Styles ---- */
const OPEN = [[0, .425], [20, .4], [40, .3], [60, .16], [80, .06], [110, -.02], [180, -.05]], FRINGE = [[0, .335], [34, .325], [50, .26]];
// At a parting the locks in front go to either side, like a curtain.
const part = (a, k = .34) => (abs(a) < 34 ? { push: [(a < 0 ? -1 : 1) * (1 - abs(a) * .02) * k, 0, -.08], hold: 1, wave: 0 } : {});
export const STYLES = {
  // Short and tousled, swept to one side.
  tousled(h) {
    h.cap(); const low = az => lineAt([[0, .345], [30, .335], [52, .27], [66, .2], [78, .235], [96, .26], [112, .15], [135, .05], [180, .015]], az) + (h.rnd() - .5) * .012;
    h.whorl({ az: 168, el: 68, n: 21, to: low, each: a => (abs(a) > 110 ? { push: [.42, 0, 0], lift: .024 } : { lift: .014 }), thick: .034 });
    h.fan([[-52, .3], [-26, .39], [2, .43], [28, .43], [56, .37], [84, .28]].map(([az, l], i) => ({ az: 180 - az * 1.2, el: 80, way: 180 + az * .9, len: l, lift: .04, root: -.006, up: .12, fall: .75, stick: .8, push: [.3, 0, .05], flip: .1, id: i / 6 })), { fill: 1.8, thick: .042, most: .12, taper: .46, belly: .7 });
    for (const [az, el, way, len] of [[150, 76, 100, .17], [-130, 74, 235, .16], [176, 62, -20, .2]]) h.lock({ az, el, way, len, w: .066, lift: .03, root: -.004, up: .42, fall: .7, stick: .3, flip: .35, wide: .3, belly: .7 });
  },
  // Short and neat, a parting on one side.
  neat(h) { h.cap(); h.whorl({ az: 40, el: 62, n: 22, to: h.ends([[0, .385], [40, .375], [60, .26], [78, .2], [100, .235], [118, .13], [180, .03]], .006), thick: .024, tip: .2, fall: .9 }); h.fan([-70, -45, -20, 5, 28].map((az, i) => ({ az: 38, el: 66 - i * 3, way: -62 - i * 9, len: .33, lift: .034, up: .3, fall: .55, stick: .7, id: i / 5 })), { fill: 1.9, thick: .04, most: .11, taper: .5, belly: .7 }); },
  // Millimetres.
  buzz(h) { h.cap(.012); },
  // Close at the sides, a swept-over top.
  undercut(h) { h.cap(.012); h.whorl({ az: 70, el: 58, n: 22, to: h.ends([[0, .37], [30, .35], [50, .39], [70, .4], [180, .36]], .02), len: .7, thick: .045, tip: .15, fall: .8, each: a => ({ lift: .036, up: .2 }) }); h.fan(Array.from({ length: 6 }, (_, i) => ({ az: 66, el: 44 + i * 8, way: -82 + i * 6, len: .32, lift: .06, up: .35, fall: .75, stick: .7, id: i / 6 })), { fill: 1.9, thick: .045, most: .12, taper: .5, belly: .7 }); },
  // Up and back from the forehead.
  quiff(h) { h.cap(.014); h.whorl({ az: 180, el: 60, n: 18, to: h.ends([[0, .42], [40, .37], [66, .22], [80, .2], [112, .16], [180, .03]]), thick: .02, tip: .2 }); for (let j = 0; j < 2; j++) h.fan(Array.from({ length: 7 }, (_, i) => ({ az: -46 + i * 15, el: 38 + j * 16, way: 180 - (i - 3) * 8, len: .27 - j * .03, up: .75, lift: .075 - j * .02, fall: .9, stick: .55, push: [.1, 0, -.35], id: (i * 3 + j) / 21 % 1 })), { fill: 1.75, thick: .07, most: .12, taper: .5, belly: .9 }); },
  // Every which way, like after a night out.
  spiky(h) { h.cap(); h.whorl({ az: 180, el: 70, n: 20, to: h.ends([[0, .37], [40, .35], [62, .24], [80, .22], [112, .14], [180, .02]]), thick: .03 }); for (const [el, n, len] of [[34, 13, .15], [54, 10, .17], [74, 6, .18], [89, 2, .18]]) for (let i = 0; i < n; i++) { const az = (i + (el % 4 ? .5 : 0)) / n * 360 - 180; h.lock({ az, el, way: az * .2, len, up: 1.1, fall: .3, root: -.02, stick: 0, w: .12, th: .7, tip: 0, wide: .16, belly: .9, n: 5 }); } },
  mohawk(h) { h.cap(.011); for (let i = 0; i < 14; i++) { const u = i / 13, az = u < .55 ? 0 : 180, el = u < .55 ? 40 + u / .55 * 48 : 88 - (u - .55) / .45 * 78; for (const s of [-1, 1]) h.lock({ az: az + s * 5, el, way: 180, up: 3.2, len: .25 - abs(u - .4) * .13, fall: -.05, root: -.02, stick: 0, free: true, w: .1, th: .9, wide: .22, belly: .95, n: 5 }); } },
  // To the chin, with a fringe.
  bob(h) { h.cap(); h.whorl({ az: 180, el: 78, n: 25, to: h.ends([...FRINGE, [58, .1], [70, .05], [180, .035]]), len: .9, thick: .034, tip: .45, taper: .8, each: a => ({ lift: abs(a) > 128 ? .016 : .034, flip: abs(a) > 128 ? 0 : -.12 }) }); },
  // Longer in front than at the back, no fringe.
  lob(h) { h.cap(); h.whorl({ az: 30, el: 70, n: 25, to: h.ends([[0, .42], [24, .4], [42, .28], [56, .0], [80, -.02], [130, .03], [180, .05]]), len: 1, thick: .034, tip: .3, taper: .74, each: () => ({ lift: .03 }) }); },
  // A soft bowl.
  bowl(h) { h.cap(); h.whorl({ az: 180, el: 88, n: 25, to: h.ends([[0, .325], [50, .3], [80, .25], [110, .21], [180, .16]], .004), len: .8, thick: .04, tip: .8, taper: .9, each: () => ({ lift: .03 }) }); },
  pixie(h) { h.cap(); h.whorl({ az: 150, el: 72, n: 22, to: h.ends([[0, .36], [40, .33], [62, .19], [80, .15], [100, .2], [180, .0]]), thick: .028, flip: .12 }); h.fan([[0, .3], [1, .36], [2, .4], [3, .38], [4, .3]].map(([i, l]) => ({ az: 62 - i * 4, el: 48 + i * 9, way: -66 + i * 5, len: l * .84, lift: .036, up: .25, fall: .95, stick: .8, id: i / 5 })), { fill: 1.8, thick: .036, most: .1, taper: .45 }); },
  // Over one eye.
  sweep(h) { h.cap(); h.whorl({ az: 120, el: 74, n: 22, to: h.ends([[0, .4], [40, .33], [62, .12], [80, .06], [110, .1], [180, -.03]]), thick: .03 }); h.fan(Array.from({ length: 6 }, (_, i) => ({ az: 48 - i * 3, el: 56 + i * 6, way: -66 + i * 5, len: .42 - i * .02, lift: .042, up: .2, fall: 1, stick: .85, id: i / 6 })), { fill: 1.8, thick: .04, most: .11, taper: .5 }); },
  // Long and straight, a parting in the middle.
  long(h) { h.cap(); h.whorl({ az: 0, el: 82, n: 26, to: h.ends([[0, .425], [22, .4], [40, .31], [54, -.04], [70, -.13], [120, -.22], [180, -.25]], .03), len: 1.35, thick: .036, taper: .8, tip: .2, each: a => ({ n: 11, lift: .022, ...part(a) }) }); },
  // Long and straight with a straight fringe and side locks to the chin.
  hime(h) { h.cap(); h.whorl({ az: 180, el: 82, n: 27, to: h.ends([...FRINGE.slice(0, 2), [42, .3], [50, .07], [66, .04], [74, -.2], [180, -.27]], .004), len: 1.35, thick: .034, taper: .92, tip: .75, each: () => ({ n: 10, lift: .024 }) }); },
  wavy(h) { h.cap(); h.whorl({ az: 24, el: 78, n: 23, to: h.ends([[0, .42], [24, .39], [42, .28], [54, -.02], [80, -.12], [180, -.2]], .05), len: 1.35, thick: .045, taper: .72, tip: .12, fill: 1.5, each: a => ({ n: 13, lift: .036, wave: .3, waves: 2.4, ...part(a, .28) }) }); },
  // Big loose curls to the shoulders.
  curly(h) { h.cap(.02); h.whorl({ az: 20, el: 76, n: 21, to: h.ends([[0, .39], [30, .31], [50, .06], [80, -.04], [180, -.12]], .06), len: 1.1, thick: .06, taper: .84, tip: .35, fill: 1.5, most: .12, each: () => ({ n: 14, lift: .045, wave: .42, waves: 3.6 }) }); for (let i = 0; i < 12; i++) h.lock({ az: i * 30 - 165, el: 60 + i % 3 * 8, way: 0, len: .5, to: abs(i * 30 - 165) < 40 ? .36 : -.02, w: .1, th: .7, lift: .07, up: .2, wave: .5, waves: 2.6, tip: .3, n: 12, belly: .8 }); },
  // Short, tight, round.
  curls(h) { h.cap(.02); h.curls(96, .052, az => lineAt([[0, .385], [40, .36], [62, .22], [80, .23], [110, .17], [180, .06]], az), { up: .3, puff: .012 }); },
  afro(h) { h.cap(.09, [[0, .41], [40, .37], [62, .2], [180, .04]]); h.curls(120, .062, az => lineAt([[0, .4], [44, .34], [62, .14], [180, .02]], az), { up: .3, puff: .1 }); },
  // Two clouds.
  puffs(h) { h.slick(180, 86, { n: 20 }); for (const s of [1, -1]) { const c = h.scalp(s * 62, 52, .075 * h.M.k).p, R = .115; for (let i = 0; i < (h.M.level ? 14 : 30); i++) { const y = 1 - (i + .5) / (h.M.level ? 14 : 30) * 2, t = i * 2.4, q = pow(1 - y * y, .5), r = (h.M.level ? .058 : .046) * h.M.k, p = c.map((v, j) => v + [q * cos(t), y, q * sin(t)][j] * R * .72 * h.M.k); h.give(K.move(K.ball(r, 7), { at: p }), () => [.4 + y * .3, sin(t * 3), i / 30, 0, 1, .1], 'head', { least: .3 }); } h.mass.ball(...c, R * h.M.k, R * h.M.k, R * h.M.k, { cell: .03 }); h.tie(s * 62, 52, .042); } },
  ponytail(h) { h.slick(180, 48); h.tie(180, 48); h.tail(180, 48, .52, { out: .5, n: 8, w: .1 }); for (const s of [1, -1]) h.lock({ az: s * 50, el: 22, way: 0, len: .24, w: .034, lift: .02, stick: .9 }); },
  // Low, over the shoulder blades.
  lowtail(h) { h.slick(180, -12, { n: 24 }); h.back(13, .85); h.tie(180, -12, .03); h.tail(180, -12, .36, { out: -.4, n: 6, w: .075, spread: .3 }); },
  pigtails(h) { h.slick(0, 88, { n: 24, each: a => ({ stick: 1 }) }); for (const s of [1, -1]) { h.tie(s * 98, 14, .03); h.tail(s * 98, 14, .36, { out: .15, n: 6, w: .08, spread: .4 }); } for (const [i, l] of [[-2, .15], [-1, .17], [0, .16], [1, .17], [2, .15]]) h.lock({ az: i * 13, el: 52, way: i * 6, len: l, w: .075, lift: .022 }); },
  // Wound like springs.
  drills(h) { h.slick(0, 88, { n: 24 }); for (const s of [1, -1]) { h.tie(s * 95, 22, .032); for (let i = 0; i < 3; i++) h.lock({ at: h.scalp(s * (90 + i * 9), 20, .05 * h.M.k).p, dir: [s * .8, .1, -.2 + i * .15], az: s * 95, len: .5, w: .085, th: .8, curl: 1.1, turns: 4.5, fall: 1.4, stick: 0, lift: .03, tip: .25, n: 22, belly: 1 }); } h.fan([-32, -16, 0, 16, 32].map((az, i) => ({ az, el: 58, way: az * .4, len: .2, lift: .02, id: i / 5 })), { thick: .03, tip: .5, taper: .8 }); },
  plait(h) { h.slick(180, 6, { n: 24 }); h.back(13, .75); h.plait(180, 6, .46, { r: .052, out: -.2, n: 9 }); h.lock({ az: 46, el: 24, way: 0, len: .23, w: .034, lift: .02 }); h.lock({ az: -46, el: 24, way: 0, len: .23, w: .034, lift: .02 }); },
  plaits(h) { h.slick(0, 88, { n: 24 }); for (const s of [1, -1]) { h.plait(s * 100, -6, .36, { r: .038, out: -.1, n: 8 }); } h.fan([-30, -10, 10, 30].map((az, i) => ({ az, el: 60, way: az * .5, len: .21, lift: .022, id: i / 4 })), { thick: .03, tip: .3 }); },
  // A crown of plaits round the head.
  crown(h) { h.slick(180, 86, { n: 22 }); const N = h.M.level ? 14 : 26; for (let i = 0; i < N; i++) for (const q of [1, -1]) { const a = (i + (q > 0 ? 0 : .5)) / N * 360, pts = Array.from({ length: 5 }, (_, j) => { const u = j / 4, s = h.scalp(a + u * 21, 47 + q * 6.5 * cos(u * PI) , (.028 + .016 * sin(u * PI)) * h.M.k); return { p: s.p, o: s.n, d: [0, 0, 1], u }; }); h.sweep(pts, u => [.026 * h.M.k, .02 * h.M.k * mix(.6, 1, sin(u * PI))], (i * 7 % 10) / 10, 1); } },
  topknot(h) { h.slick(180, 84); h.tie(180, 84, .05); h.bun(180, 84, .1); },
  bun(h) { h.slick(180, 22); h.back(); h.bun(180, 22, .115); for (const s of [1, -1]) h.lock({ az: s * 48, el: 26, way: 0, len: .26, w: .032, lift: .02, wave: .1 }); },
  buns(h) { h.slick(0, 88, { n: 24 }); for (const s of [1, -1]) h.bun(s * 66, 50, .092); h.fan([-34, -17, 0, 17, 34].map((az, i) => ({ az, el: 58, way: az * .4, len: .2, lift: .02, id: i / 5 })), { thick: .03, tip: .4, taper: .8 }); },
  // Half of it up, the rest long.
  halfup(h) { STYLES.long(h); h.fan(Array.from({ length: 11 }, (_, i) => ({ az: -100 + i * 20, el: 40, way: 180, len: .34, lift: .04, fall: 0, stick: 1, id: i / 11 })), { thick: .026, tip: .5 }); h.bun(180, 74, .082); },
  dreads(h) { h.cap(.03); for (const [el, n, to] of [[18, 16, -.12], [42, 14, -.08], [66, 11, -.04], [84, 6, .0]]) for (let i = 0; i < n; i++) { const az = (i + el % 3 * .3) / n * 360 - 180; if (abs(az) < 44) continue; h.lock({ az, el, way: 0, len: 1, to: to + h.rnd() * .09, w: .066, th: .85, tip: .75, wide: .1, lift: .014 + el * .0005, belly: .95, wave: .05, n: 7 }); } for (const az of [-40, -27, -14, -3, 9, 22, 35]) h.lock({ az, el: 33, way: 180 - az * .9, len: .36, w: .066, th: .95, tip: .6, lift: .022, root: -.012, fall: .15, belly: .95, hold: 1, n: 8 }); },
  // Short in front, long behind.
  mullet(h) { h.cap(); h.whorl({ az: 170, el: 72, n: 23, to: h.ends([[0, .35], [40, .32], [60, .2], [80, .2], [104, .16], [122, -.02], [180, -.14]], .03), len: 1.1, thick: .034, taper: .6, flip: .22 }); for (const i of [-2, -1, 0, 1, 2]) h.lock({ az: i * 14 + 6, el: 60, way: i * 10 + 20, len: .2, w: .08, lift: .03, up: .3 }); },
  // What's left stands at the sides.
  professor(h) { for (const s of [1, -1]) for (let i = 0; i < 11; i++) h.lock({ az: s * (84 + i % 6 * 19), el: i < 6 ? 0 : 20, way: s * 60, len: .15, up: .8, fall: .35, stick: .2, root: -.02, w: .12, th: .75, wide: .25, wave: .15, belly: .9, n: 6 }); },
};
export function hair(M, id) { const f = STYLES[id]; if (!f) return; const h = new Hair(M, f.how); f(h); const b = h.mass.bounds(); M.solid((x, y, z, d) => h.mass.quick(x, y, z, d), (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2, { slot: 'hair', role: 1, stuff: 'skin', bone: h.bone }); }
