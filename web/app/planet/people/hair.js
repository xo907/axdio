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
     it follows the head; curl, turns / wave, waves: how it winds; up: how much it stands up first; push: [x, y, z] a steady wind; flip: its end turns out; free: ignores the head. */
  walk({ az = 0, el = 0, way = 0, len = .2, to, lift = .012, root = .004, fall = 1, stick = 1, curl = 0, turns = 1.5, wave = 0, waves = 2, up = 0, push, flip = 0, free = false, at, dir, id = this.rnd(), n = 8 }) {
    const M = this.M, k = M.k, s = at ? { p: at.slice(), n: unit(dir || [0, 1, 0]) } : this.scalp(az, el, root * k), N = to === undefined ? 12 : 26, D = len * k / N, side = [cos(az * RAD), 0, -sin(az * RAD)]; let p = s.p, o = s.n, t = cross(o, side); if (t[1] > 0) t = t.map(v => -v);
    let d = unit(dir ? dir : t.map((v, i) => v * cos(way * RAD) + side[i] * sin(way * RAD) + o[i] * up)); const all = [{ p, o, d }], C = this.C, S = this.S, R = M.R;
    for (let i = 0; i < N; i++) {
      const u = i / N; d = [d[0], d[1] - fall * 9 * D * (.25 + u), d[2]]; const b = cross(d, o); if (curl) { const q = u * turns * PI * 2 + id * 6, e = curl * D * 34; d = d.map((v, j) => v + (b[j] * cos(q) + o[j] * sin(q) * .8) * e); } if (wave) { const q = cos(u * waves * PI * 2 + id * 6) * wave * D * 40; d = d.map((v, j) => v + b[j] * q); } if (push) d = d.map((v, j) => v + push[j] * D * 10); if (flip && u > .55) d = d.map((v, j) => v + o[j] * flip * D * 30 * (u - .45));
      d = unit(d); p = p.map((v, j) => v + d[j] * D);
      if (!free) {
        const lie = lift * k, e = this.off(...p); if (e < lie || (stick && e < lie + .02 * k && u < .75)) { const q = unit([(p[0] - C[0]) / S[0] ** 2, (p[1] - C[1]) / S[1] ** 2, (p[2] - C[2]) / S[2] ** 2]), m = (lie - e) * (e < lie ? 1 : .5 * stick), z = dot(d, q); p = p.map((v, j) => v + q[j] * m); if (z < 0 || stick) d = unit(d.map((v, j) => v - q[j] * z * (z < 0 ? 1 : .6 * stick))); o = q; } else { const z = dot(o, d); o = unit(o.map((v, j) => v - d[j] * z)); }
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
    for (let i = 0; i + 1 < L; i++) for (let j = 0; j < n; j++) { const a = i * r + j, b = a + 1, c = a + r, d = c + 1; m.T.push(a, c, b, b, c, d); } for (let j = 0; j < n; j++) { m.T.push(end, j, j + 1); const e = (L - 1) * r; m.T.push(end + 1, e + j + 1, e + j); }
    m.N = Array.from({ length: m.P.length }, (_, i) => (i % 3 === 1 ? 1 : 0)); K.smooth(m, -2); this.give(m, i => info[i]);
  }
  // Locks from az a to b, n of them, each made by how(t from 0 to 1, az, i).
  row(n, a, b, how) { for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : .5, az = mix(a, b, t) + (this.rnd() - .5) * 4, h = how(t, az, i), j = this.rnd(); if (h) this.lock({ az, ...h, len: h.len * (.93 + j * .14) }); } }
  // All round from one spot, like the whorl of short hair. to: (az) → the height it reaches down to; each may change its lock: (a: which way it goes, 0 to the back) → {...}.
  whorl({ az = 180, el = 70, n = 18, to, len = .75, each = () => ({}), ...o }) { this.fan(Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * 360 - 180; return { az, el, way: a, len, to, lift: .012, n: 9, id: this.rnd(), ...each(a, i) }; }), { closed: true, ...o }); }
}

/* ---- Styles ---- */
export const STYLES = {
  // Short and tousled, swept to one side.
  tousled(h) {
    h.cap(); const low = az => lineAt([[0, .345], [30, .335], [52, .27], [66, .2], [78, .235], [96, .26], [112, .15], [135, .05], [180, .015]], az) + (h.rnd() - .5) * .012;
    h.whorl({ az: 168, el: 68, n: 21, to: low, each: a => (abs(a) > 110 ? { push: [.42, 0, 0], lift: .024 } : { lift: .014 }), thick: .034 });
    h.fan([[-52, .3], [-26, .39], [2, .43], [28, .43], [56, .37], [84, .28]].map(([az, l], i) => ({ az: 180 - az * 1.2, el: 80, way: 180 + az * .9, len: l, lift: .04, root: -.006, up: .12, fall: .75, stick: .8, push: [.3, 0, .05], flip: .1, id: i / 6 })), { fill: 1.8, thick: .042, most: .12, taper: .46, belly: .7 });
    for (const [az, el, way, len] of [[150, 76, 100, .17], [-130, 74, 235, .16], [176, 62, -20, .2]]) h.lock({ az, el, way, len, w: .066, lift: .03, root: -.004, up: .42, fall: .7, stick: .3, flip: .35, wide: .3, belly: .7 });
  },
};
export function hair(M, id) { const f = STYLES[id]; if (!f) return; const h = new Hair(M, f.how); f(h); const b = h.mass.bounds(); M.solid((x, y, z, d) => h.mass.quick(x, y, z, d), (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2, { slot: 'hair', role: 1, stuff: 'skin', bone: h.bone }); }
