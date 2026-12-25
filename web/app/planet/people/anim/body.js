/* Axdio — The planet: from a pose (sheet.js) to bones, for any build. Hands and feet that touch something get there by solving the two bones
   behind them; hips sink as far as the legs need; a change of motion dies away on top of the new one instead of jumping. */
import { mul, within, ypl, about, basis, toward, spin, unspin, toVec, fromVec, clamp, ease, wrap, H } from '/web/app/planet/people/anim/sums.js';
import { RX, RY, RZ, TURN, SQ, RP, RT, RH, PX, PY, PZ, PIT, YAW, TIP, SX, SY, SZ, CX, CY, CZ, BR, HX, HY, HZ, ST, AL, AR, FWD, OUT, TW, EL, WF, WD, WR, GR, TH, UP, FO, IK, IX, IY, IZ, SW, SP, HW, MX, MY, MZ, NX, NY, NZ, LL, LR, LX, LY, LZ, LP, LW, LT, TO, KN, HS, FK, TF, TA, TT, KB, ROOT, HIPS, CHEST, HEAD, THIGH, OTHER } from '/web/app/planet/people/anim/sheet.js';
const { sin, cos, sqrt, abs, min, max, exp, atan2, hypot, PI } = Math;

/* The bones this moves itself, by number (left ones first): */
export const NAMES = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'clavR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'fingersL', 'fingersR', 'thumbL', 'thumbR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR'];
const hips = 0, spine = 1, chest = 2, neck = 3, head = 4, clav = 5, uarm = 7, fore = 9, hand = 11, fingers = 13, thumb = 15, thigh = 17, shin = 19, footB = 21, toe = 23, N = NAMES.length;
export const BONE = Object.fromEntries(NAMES.map((n, i) => [n, i]));
// The rest of a pose, for changing over: the whole (8 numbers), the hips (3), feet (6), where the knees point (6), toes (2)
const VH = 8, VF = 11, VP = 17, VT = 23, VN = 25;
const SOFT = 13;                                           // the first 13 (trunk, head, arms) change over softly by themselves; legs by where the feet are

const PALM = .04, DEEP = .018;                             // the middle of the palm: along the hand, and out of it
const q = new Float64Array(64), v = new Float64Array(32);  // scratch
export class Body {
  constructor() {
    this.L = new Float64Array(N * 4); this.G = new Float64Array(N * 4); this.P = new Float64Array(N * 3); this.B = new Float64Array(N * 3); for (let i = 0; i < N; i++) this.L[i * 4 + 3] = this.G[i * 4 + 3] = 1;
    this.root = new Float64Array(8); this.rootQ = new Float64Array([0, 0, 0, 1]); this.at = new Float64Array(3); this.feet = new Float64Array(6); this.footQ = new Float64Array(8); this.pole = new Float64Array(6); this.toes = new Float64Array(2); this.long = new Float64Array(4).fill(1); this.wasLong = new Float64Array(4).fill(1); this.planted = [true, true]; this.tilt = new Float64Array(4);
    // What was shown last, and what's left of it: 13 turns, 2 feet's turns (3 numbers each), then the rest.
    this.wasL = new Float64Array(SOFT * 4 + 8); this.wasV = new Float64Array(VN); this.agoL = new Float64Array(SOFT * 4 + 8); this.agoV = new Float64Array(VN); this.x = new Float64Array(45 + VN); this.w = new Float64Array(45 + VN); this.rate = 16; this.left = 0; this.gap = [0, 0]; this.late = [0, 0]; this.fresh = 0; this.sunk = 0; this.dt = 1 / 60;
  }
  /* Takes someone's measures. */
  fit(person) {
    const R = person.rest, by = person.bones, o = this.B; this.bones = NAMES.map(n => by[n]); this.top = by.root; NAMES.forEach((n, i) => { const r = R[n], u = i ? R[by[n].parent.name] : ZERO; o[i * 3] = r.x - u.x; o[i * 3 + 1] = r.y - u.y; o[i * 3 + 2] = r.z - u.z; });
    const len = i => hypot(o[i * 3], o[i * 3 + 1], o[i * 3 + 2]), b = person.look?.build || {}, girth = (1 + (b.tall || 0) * .08) * (1 + (b.wide || 0) * .12), k = person.k || 1.04, S = person.kind?.skull || [0, .272, -.01, .262, .243, .25];
    const m = this.m = { K: (R.thighL.y - R.footL.y) / .37, ankle: R.footL.y, hipH: R.thighL.y, home: R.footL.x, legA: len(shin), legB: len(footB), armA: len(fore), armB: len(hand), ball: R.toeL.z - R.footL.z, wide: R.armL.x / .13, trunk: (R.armL.y - R.hips.y) / .325, girth, k, skull: S.map(e => e * k), hand: girth * (1 + (b.hands || 0) * .16) * 1.06, belly: 1 + (b.belly || 0) * .24, shoulder: R.armL.y, arm: 0, H: R.head.y / .9 };
    m.arm = m.armA + m.armB; m.leg = m.legA + m.legB; m.A = m.arm / .305;
    // How each long bone lies at rest, with the axis its joint bends about
    this.R = new Float64Array(32); const rest = (i, child, hx, hy) => { const x = o[child * 3], y = o[child * 3 + 1], z = o[child * 3 + 2], l = hypot(x, y, z), ux = x / l, uy = y / l, uz = z / l, d = hx * ux + hy * uy; let ax = hx - ux * d, ay = hy - uy * d, az = -uz * d; const e = hypot(ax, ay, az); ax /= e; ay /= e; az /= e; basis(this.R, i, ax, ay, az, -ux, -uy, -uz, ay * -uz + az * uy, az * -ux + ax * uz, ax * -uy + ay * ux); };
    rest(0, fore, -H, -H); rest(4, fore + 1, -H, H); rest(8, hand, -H, -H); rest(12, hand + 1, -H, H); rest(16, shin, 1, 0); rest(20, shin + 1, 1, 0); rest(24, footB, 1, 0); rest(28, footB + 1, 1, 0); this.toeY = o[toe * 3 + 1]; return m;
  }
  /* ---- The pose as it's meant ---- */
  aim(o) {
    const { L, G, P, B, m, root } = this, K = m.K; root[0] = o[RX] * K; root[1] = o[RY] * K; root[2] = o[RZ] * K; root[3] = o[TURN]; root[4] = o[SQ]; root[5] = o[RP]; root[6] = o[RT]; root[7] = o[RH]; this.settle();
    P[0] = B[0] + o[PX] * K; P[1] = B[1] + o[PY] * K; P[2] = B[2] + o[PZ] * K; ypl(L, 0, o[YAW], o[PIT], o[TIP]); for (let i = 0; i < 4; i++) G[i] = L[i];
    ypl(L, spine * 4, o[SY] * .45, o[SX] * .45, o[SZ] * .45); ypl(L, chest * 4, o[SY] * .55 + o[CY], o[SX] * .55 + o[CX] - o[BR] * .05, o[SZ] * .55 + o[CZ]); this.go(spine, hips); this.go(chest, spine);
    // The head: level as far as it's asked to be, then turned; the neck does a good third of it.
    const st = o[ST], y = atan2(2 * (G[8] * G[10] + G[9] * G[11]), 1 - 2 * (G[8] * G[8] + G[9] * G[9])); ypl(q, 20, root[3], 0, 0); within(q, 24, this.rootQ, 0, q, 20); ypl(q, 20, y * (1 - st * .8), 0, 0); mul(q, 0, q, 24, q, 20); toward(q, 4, G, chest * 4, q, 0, st); ypl(q, 8, o[HY], o[HX], o[HZ]); mul(q, 12, q, 4, q, 8); within(q, 16, G, chest * 4, q, 12); toVec(v, 0, q, 16); let a = hypot(v[0], v[1], v[2]); const lim = a > 1.15 ? (1.15 + .25 * (1 - exp(-(a - 1.15) * 2))) / a : 1; for (let i = 0; i < 3; i++) v[i] *= lim; fromVec(L, neck * 4, v[0] * .38, v[1] * .38, v[2] * .38); fromVec(L, head * 4, v[0] * .62, v[1] * .62, v[2] * .62); this.go(neck, chest); this.go(head, neck);
    const first = o[AL + SP] === OTHER && o[AL + IK] > 0 ? 1 : 0; this.arm(o, first ? AR : AL, first); this.arm(o, first ? AL : AR, 1 - first); this.leg(o, LL, 0); this.leg(o, LR, 1);
    this.blend();
  }
  // How the whole body lies: its turn, and where its zero is then.
  settle() { const r = this.root, Q = this.rootQ, h = r[7] * this.B[1]; ypl(Q, 0, r[3], r[5], r[6]); spin(this.at, 0, Q, 0, 0, h, 0); this.at[0] = r[0] - this.at[0]; this.at[1] = r[1] + h - this.at[1]; this.at[2] = r[2] - this.at[2]; }
  // Bone i goes where its parent p takes it.
  go(i, p) { const { L, G, P, B } = this; mul(G, i * 4, G, p * 4, L, i * 4); spin(P, i * 3, G, p * 4, B[i * 3], B[i * 3 + 1], B[i * 3 + 2]); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
  /* A point of a space, as a point of the body: into v at i. */
  spot(sp, side, x, y, z, i) {
    const { G, P, m } = this, s = side ? -1 : 1; let b = -1; if (sp === ROOT) { v[i] = x * m.K; v[i + 1] = y * m.H; v[i + 2] = z * m.K; return; } if (sp > OTHER) { const S = this.root[4]; unspin(v, i, this.rootQ, 0, x - this.at[0], y - this.at[1], z - this.at[2]); v[i] /= 1 + S * .5; v[i + 1] /= 1 - S; v[i + 2] /= 1 + S * .5; return; }
    if (sp === HEAD) { b = head; x *= m.k; y *= m.k; z *= m.k; } else if (sp === CHEST) { b = chest; x *= m.wide; y *= m.trunk; z *= m.girth; } else if (sp === HIPS) { b = hips; x *= m.wide * m.girth; y *= m.trunk; z *= m.girth; } else if (sp === THIGH) { b = thigh + side; x *= s * m.girth; y *= m.K; z *= m.girth; } else { const u = side ? 1 : -1, h = m.hand, X = x, Z = z; b = hand + 1 - side; z = y * h; x = H * (X + u * Z + u * (PALM - DEEP)) * h; y = H * (u * X - Z - PALM - DEEP) * h; }
    spin(v, i, G, b * 4, x, y, z); v[i] += P[b * 3]; v[i + 1] += P[b * 3 + 1]; v[i + 2] += P[b * 3 + 2];
  }
  // A direction of a space likewise.
  way(sp, x, y, z, i, side) { const b = sp === HEAD ? head : sp === CHEST ? chest : sp === HIPS ? hips : sp === THIGH ? thigh + side : -1; if (b < 0) { v[i] = x; v[i + 1] = y; v[i + 2] = z; } else spin(v, i, this.G, b * 4, x, y, z); const l = hypot(v[i], v[i + 1], v[i + 2]) || 1; v[i] /= l; v[i + 1] /= l; v[i + 2] /= l; }
  // Two bones from s (in v) to t (in v), the joint between them towards n: their turns into q at i and i + 4. Gives how far they had to stretch.
  two(s, t, n, la, lb, rest, i, give) {
    let ux = v[t] - v[s], uy = v[t + 1] - v[s + 1], uz = v[t + 2] - v[s + 2], d = sqrt(ux * ux + uy * uy + uz * uz) || 1e-6; ux /= d; uy /= d; uz /= d; const all = la + lb, near = all * .955; d = max(d, sqrt(la * la + lb * lb - 1.68 * la * lb)); let e = d; if (d > near) e = near + (all - near) * (1 - exp(-(d - near) / (all - near))) * .985; const k = min(d / e, give);
    const dot = v[n] * ux + v[n + 1] * uy + v[n + 2] * uz; let nx = v[n] - ux * dot, ny = v[n + 1] - uy * dot, nz = v[n + 2] - uz * dot; const l = sqrt(nx * nx + ny * ny + nz * nz) || 1e-6; nx /= l; ny /= l; nz /= l;
    const c = clamp((la * la + e * e - lb * lb) / (2 * la * e), -1, 1), w = sqrt(1 - c * c), ax = ux * c + nx * w, ay = uy * c + ny * w, az = uz * c + nz * w; let bx = ux * e - ax * la, by = uy * e - ay * la, bz = uz * e - az * la; const r = sqrt(bx * bx + by * by + bz * bz) || 1; bx /= r; by /= r; bz /= r;
    const hx = ny * uz - nz * uy, hy = nz * ux - nx * uz, hz = nx * uy - ny * ux; basis(q, 40, hx, hy, hz, -ax, -ay, -az, hy * -az + hz * ay, hz * -ax + hx * az, hx * -ay + hy * ax); q[44] = -this.R[rest]; q[45] = -this.R[rest + 1]; q[46] = -this.R[rest + 2]; q[47] = this.R[rest + 3]; mul(q, i, q, 40, q, 44);
    basis(q, 40, hx, hy, hz, -bx, -by, -bz, hy * -bz + hz * by, hz * -bx + hx * bz, hx * -by + hy * bx); rest += 8; q[44] = -this.R[rest]; q[45] = -this.R[rest + 1]; q[46] = -this.R[rest + 2]; q[47] = this.R[rest + 3]; mul(q, i + 4, q, 40, q, 44); return k;
  }
  arm(o, a, side) {
    const { L, G, P, m } = this, s = side ? -1 : 1, c = (clav + side) * 4, u = (uarm + side) * 4, f = (fore + side) * 4, h = (hand + side) * 4, un = (uarm + side) * 3, fwd = o[a + FWD], out = o[a + OUT], k = o[a + IK], face = o[a + HW], sp = o[a + SP]; let up = -cos(out) * cos(fwd), ahead = cos(out) * sin(fwd);
    if (k > 0) { this.spot(sp, side, o[a + IX], o[a + IY], o[a + IZ], 0); const e = (clav + side) * 3; for (let i = 0; i < 3; i++) v[3 + i] = P[chest * 3 + i]; spin(v, 6, G, chest * 4, this.B[e], this.B[e + 1], this.B[e + 2]); unspin(v, 3, G, chest * 4, v[0] - v[3] - v[6], v[1] - v[4] - v[7], v[2] - v[5] - v[8]); const l = max(hypot(v[3], v[4], v[5]), m.arm * .7); up += (v[4] / l - up) * k; ahead += (v[5] / l - ahead) * k; }
    // The shoulder goes along when the arm goes up or forward.
    const r = (o[a + UP] + o[BR] * .09 + .4 * ease(-.2, 1, up)) / 2, y = -(o[a + FO] + .26 * ahead * (ahead > 0 ? 1 : .6)) / 2; L[c] = sin(y) * sin(r); L[c + 1] = s * sin(y) * cos(r); L[c + 2] = s * cos(y) * sin(r); L[c + 3] = cos(y) * cos(r); this.go(clav + side, chest);
    // By angles: swung, raised, turned about itself; the elbow; half of the hand's roll
    const x = -fwd / 2, z = (out - PI / 4) / 2; q[0] = sin(x) * cos(z); q[1] = -s * sin(x) * sin(z); q[2] = s * cos(x) * sin(z); q[3] = cos(x) * cos(z); both(q, 4, s, H, -H, 0, -o[a + TW]); mul(q, 8, q, 0, q, 4); within(L, u, L, c, q, 8);
    both(q, 0, s, -H, -H, 0, clamp(o[a + EL], 0, 2.65)); both(q, 16, s, H, -H, 0, -o[a + WR] * .5); mul(L, f, q, 0, q, 16); this.go(uarm + side, clav + side); this.long[side] = 1;
    if (face > 0) { this.way(sp, o[a + MX], o[a + MY], o[a + MZ], 6, side); this.way(sp, o[a + NX], o[a + NY], o[a + NZ], 9, side); this.facing(side, 20); }
    if (k > 0) {
      // By where the palm goes: straight on from the forearm, or as it's turned
      let lb = m.armB; for (let i = 0; i < 3; i++) { v[12 + i] = P[un + i]; v[15 + i] = v[i]; } lb += PALM * m.hand * (1 - min(1, face)); if (face > 0) { spin(v, 18, q, 20, s * H * (PALM - DEEP) * m.hand, -H * (PALM + DEEP) * m.hand, 0); const e = min(1, face); v[15] -= v[18] * e; v[16] -= v[19] * e; v[17] -= v[20] * e; }
      spin(v, 21, G, chest * 4, s * .42, -1, -.5); const w = o[a + SW] * s; if (w) { let ux = v[15] - v[12], uy = v[16] - v[13], uz = v[17] - v[14]; const d = hypot(ux, uy, uz) || 1; ux /= d; uy /= d; uz /= d; const t = v[21] * ux + v[22] * uy + v[23] * uz, nx = v[21] - ux * t, ny = v[22] - uy * t, nz = v[23] - uz * t, C = cos(w), S = sin(w); v[21] = nx * C + (uy * nz - uz * ny) * S; v[22] = ny * C + (uz * nx - ux * nz) * S; v[23] = nz * C + (ux * ny - uy * nx) * S; }
      const long = this.two(12, 15, 21, m.armA, lb, side * 4, 24, 1.13); within(q, 32, G, c, q, 24); within(q, 36, q, 24, q, 28); mul(q, 36, q, 36, q, 16); toward(L, u, L, u, q, 32, k); toward(L, f, L, f, q, 36, k); this.long[side] = 1 + (long - 1) * k; this.go(uarm + side, clav + side);
    }
    this.go(fore + side, uarm + side); both(q, 0, s, -H, -H, 0, o[a + WD]); both(q, 4, s, 0, 0, -1, o[a + WF]); mul(q, 8, q, 16, q, 0); mul(L, h, q, 8, q, 4);
    if (face > 0) { within(q, 0, G, f, q, 20); toward(L, h, L, h, q, 0, face); const w = clamp(wrap(2 * atan2((L[h] - s * L[h + 1]) * H, L[h + 3])), -2.6, 2.6) * .5; both(q, 0, s, H, -H, 0, w); mul(q, 4, L, f, q, 0); within(q, 8, q, 0, L, h); for (let i = 0; i < 4; i++) { L[f + i] = q[4 + i]; L[h + i] = q[8 + i]; } this.go(fore + side, uarm + side); }        // the forearm takes half of the roll
    this.go(hand + side, fore + side); if (!(k > .5 && sp === HEAD)) this.clear(side); both(L, (fingers + side) * 4, s, 0, 0, -1, o[a + GR] * 1.7 - .22); both(L, (thumb + side) * 4, s, .57, -.57, -.6, o[a + TH] * .9);
  }
  // A hand that would be inside the head goes round it instead, whatever the build.
  clear(side) {
    const { L, G, P, m } = this, s = side ? -1 : 1, h = hand + side, u = uarm + side, f = fore + side, S = m.skull, r = .034 * m.hand; spin(v, 0, G, h * 4, s * .03 * m.hand, -.03 * m.hand, 0); for (let i = 0; i < 3; i++) v[i] += P[h * 3 + i]; unspin(v, 3, G, head * 4, v[0] - P[head * 3], v[1] - P[head * 3 + 1], v[2] - P[head * 3 + 2]); let x = (v[3] - S[0]) / (S[3] + r), y = (v[4] - S[1]) / (S[4] + r), z = (v[5] - S[2]) / (S[5] + r); const e = sqrt(x * x + y * y + z * z); if (e >= 1) return;
    // Out sideways rather than up: that's where the arm can go
    const k = (sqrt(max(0, 1 - y * y)) - sqrt(x * x + z * z)); let a = x, c = z; const l = sqrt(a * a + c * c); if (l < .2 || a * s < 0) { a = s; c = z; const n = sqrt(a * a + c * c); a /= n; c /= n; } else { a /= l; c /= l; } spin(v, 6, G, head * 4, a * k * (S[3] + r), 0, c * k * (S[5] + r)); for (let i = 0; i < 3; i++) { v[12 + i] = P[u * 3 + i]; v[15 + i] = P[h * 3 + i] + v[6 + i]; v[21 + i] = P[f * 3 + i] - P[u * 3 + i] + v[6 + i] * .5; }
    const t = this.long[side], q0 = G[h * 4], q1 = G[h * 4 + 1], q2 = G[h * 4 + 2], q3 = G[h * 4 + 3]; this.long[side] = max(t, this.two(12, 15, 21, m.armA, m.armB, side * 4, 24, 1.13)); mul(q, 48, G, f * 4, this.R, side * 4 + 8); within(L, u * 4, G, (clav + side) * 4, q, 24); this.go(u, clav + side); within(q, 48, G, f * 4, G, h * 4); within(L, f * 4, q, 24, q, 28); this.go(f, u); q[52] = q0; q[53] = q1; q[54] = q2; q[55] = q3; within(L, h * 4, G, f * 4, q, 52); this.go(h, f);
  }
  // How a hand is turned whose palm looks along v[6..] and whose fingers point along v[9..]: into q at i.
  facing(side, i) {
    const s = side ? -1 : 1; let nx = v[9], ny = v[10], nz = v[11], mx = v[6], my = v[7], mz = v[8]; const d = nx * mx + ny * my + nz * mz; mx -= nx * d; my -= ny * d; mz -= nz * d; const l = hypot(mx, my, mz) || 1; mx /= l; my /= l; mz /= l; basis(q, 40, nx, ny, nz, mx, my, mz, ny * mz - nz * my, nz * mx - nx * mz, nx * my - ny * mx); basis(q, 44, s * H, -H, 0, -s * H, -H, 0, 0, 0, -s); q[44] = -q[44]; q[45] = -q[45]; q[46] = -q[46]; mul(q, i, q, 40, q, 44);
  }
  leg(o, l, side) {
    const { G, P, B, m, feet, footQ, pole } = this, s = side ? -1 : 1, K = m.K, f = side * 3, r = side * 4, y = thigh * 3 + side * 3;
    if (o[l + FK] > .5) {
      const x = -o[l + TF] / 2, z = s * o[l + TA] / 2, t = s * o[l + TT] / 2, sx = sin(x), cx = cos(x), sz = sin(z), cz = cos(z), st = sin(t), ct = cos(t); q[0] = sx * cz; q[1] = -sx * sz; q[2] = cx * sz; q[3] = cx * cz; q[4] = 0; q[5] = st; q[6] = 0; q[7] = ct; mul(q, 8, q, 0, q, 4); mul(q, 12, G, 0, q, 8); about(q, 16, 1, 0, 0, o[l + KB]); mul(q, 20, q, 12, q, 16); spin(v, 0, G, 0, B[y], B[y + 1], B[y + 2]); const a = (shin + side) * 3, b = (footB + side) * 3; spin(v, 3, q, 12, B[a], B[a + 1], B[a + 2]); spin(v, 6, q, 20, B[b], B[b + 1], B[b + 2]);
      for (let i = 0; i < 3; i++) feet[f + i] = P[i] + v[i] + v[3 + i] + v[6 + i]; spin(pole, f, q, 12, 0, 0, 1); ypl(q, 0, o[l + LW], o[l + LP], o[l + LT]); mul(footQ, r, q, 20, q, 0); this.toes[side] = -o[l + TO]; this.planted[side] = false; return;
    }
    // The sole on its spot; on tiptoe it rolls over the ball, on the heel over the heel.
    const p = o[l + LP], sp = sin(p), cp = cos(p), back = p > 0 ? m.ball : -.042 * m.girth, w = o[l + LW], cw = cos(w), sw = sin(w), hy = m.ankle * cp + back * sp, hz = m.ankle * sp + back * (1 - cp); let x = s * m.home + o[l + LX] * K + hz * sw, Y = o[l + LY] * K + hy, z = B[(footB + side) * 3 + 2] + B[(shin + side) * 3 + 2] + B[y + 2] + B[2] + o[l + LZ] * K + hz * cw; const S = 1 + this.root[4] * .5, h = o[l + HS]; x /= S; z /= S; Y /= 1 - this.root[4]; ypl(footQ, r, w, p, o[l + LT]);
    if (this.tilt[side * 2] || this.tilt[side * 2 + 1]) { if (h < .5) { ypl(q, 0, 0, this.tilt[side * 2], this.tilt[side * 2 + 1]); mul(q, 4, q, 0, footQ, r); for (let i = 0; i < 4; i++) footQ[r + i] = q[4 + i]; } }
    if (h > 0) { spin(v, 0, G, 0, x - B[0], Y - B[1], z - B[2]); x += (P[0] + v[0] - x) * h; Y += (P[1] + v[1] - Y) * h; z += (P[2] + v[2] - z) * h; mul(q, 0, G, 0, footQ, r); toward(footQ, r, footQ, r, q, 0, h); }
    feet[f] = x; feet[f + 1] = Y; feet[f + 2] = z; const yaw = clamp(wrap(w - o[YAW]), -1.2, 1.2) * .55 + s * o[l + KN]; spin(pole, f, G, 0, sin(yaw), .3, cos(yaw)); this.toes[side] = p > 0 ? -min(p, 1.15) - o[l + TO] : -o[l + TO]; this.planted[side] = h < .5 && o[l + LY] < .004;
  }
  /* ---- Changing over ---- */
  // Something else begins: whatever is shown now dies away within about `time` seconds. legs: the feet too.
  change(time = .28, legs = true) { this.legsToo = this.fresh ? this.legsToo || legs : legs; this.fresh = this.fresh ? max(min(this.fresh, time), .12) : time; }
  blend() {
    const { L, wasL, wasV, agoL, agoV, x, w, dt } = this, V = this.values(), F = 45 + VF;
    if (this.fresh && this.known) {
      const t = max(this.fresh, .05), k = 1 / max(dt, 1e-3); this.rate = 4.7 / t; if (!this.left) { x.fill(0); w.fill(0); this.gap[0] = this.gap[1] = this.late[0] = this.late[1] = 0; } this.left = 1; const legs = this.legsToo; for (let i = 0; i < (legs ? SOFT + 2 : SOFT); i++) { const j = i * 4, a = i < SOFT ? L : this.footQ, e = i < SOFT ? j : (i - SOFT) * 4; within(q, 0, a, e, wasL, j); toVec(x, i * 3, q, 0); within(q, 0, agoL, j, wasL, j); toVec(w, i * 3, q, 0); const l = hypot(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]), c = l * k > 14 ? 14 / l : k; for (let n = 0; n < 3; n++) w[i * 3 + n] *= c; }
      for (let i = 0; i < (legs ? VN : VF); i++) { const j = 45 + i, a = i === 3 || i === 5 || i === 6; let e = wasV[i] - agoV[i]; x[j] = wasV[i] - V[i]; if (a) { x[j] = wrap(x[j]); e = wrap(e); } w[j] = clamp(e * k, -8, 8); }
      if (legs) for (let n = 0; n < 2; n++) { this.gap[n] = hypot(x[F + n * 3], x[F + 2 + n * 3]); this.late[n] = 0; } if (legs && this.gap[0] > .03 && this.gap[1] > .03) this.late[this.gap[0] < this.gap[1] ? 0 : 1] = min(.09, t * .3);
    }
    this.fresh = 0; if (this.left > 0) {
      const r = this.rate, e = exp(-r * dt); let far = 0; for (let i = 0; i < 45 + VN; i++) { if (i >= F && i < F + 6 || i >= SOFT * 3 && i < 45) { const n = i < 45 ? (i - SOFT * 3) / 3 | 0 : (i - F) / 3 | 0; if (this.late[n] > 0) { w[i] = 0; far = 1; continue; } } const j = w[i] + r * x[i]; x[i] = (x[i] + j * dt) * e; w[i] = (w[i] - j * r * dt) * e; const a = abs(x[i]); if (a > far) far = a; } this.late[0] -= dt; this.late[1] -= dt;
      for (let i = 0; i < SOFT + 2; i++) { const a = i < SOFT ? L : this.footQ, j = i < SOFT ? i * 4 : (i - SOFT) * 4; fromVec(q, 0, x[i * 3], x[i * 3 + 1], x[i * 3 + 2]); mul(q, 4, a, j, q, 0); for (let n = 0; n < 4; n++) a[j + n] = q[4 + n]; } for (let i = 0; i < VN; i++) V[i] += x[45 + i];
      // Elbows never go past straight on the way
      for (let n = 0; n < 2; n++) { const j = (fore + n) * 4, e = n ? -1 : 1, c = L[j + 3] < 0 ? -1 : 1; if ((L[j] + e * L[j + 1]) * c > 0) { const k = (L[j] - e * L[j + 1]) * .5, l = 1 / (sqrt(L[j + 3] * L[j + 3] + 2 * k * k) || 1); L[j] = k * l; L[j + 1] = -e * k * l; L[j + 2] = 0; L[j + 3] *= l; } }
      for (let n = 0; n < 2; n++) if (this.gap[n] > .03) { const f = min(1, hypot(x[F + n * 3], x[F + 2 + n * 3]) / this.gap[n]); V[VF + 1 + n * 3] += min(.07, this.gap[n] * .45) * 4 * f * (1 - f); } this.take(V); if (far < 5e-4) this.left = 0;
    }
    // Remember what's shown, for the next change
    agoL.set(wasL); agoV.set(wasV); for (let i = 0; i < SOFT * 4; i++) wasL[i] = L[i]; for (let i = 0; i < 8; i++) wasL[SOFT * 4 + i] = this.footQ[i]; wasV.set(V); if (!this.known) { agoL.set(wasL); agoV.set(wasV); this.known = true; }
  }
  values() { const V = this.V ||= new Float64Array(VN), { root, P, feet, pole, toes } = this; for (let i = 0; i < VH; i++) V[i] = root[i]; for (let i = 0; i < 3; i++) V[VH + i] = P[i]; for (let i = 0; i < 6; i++) { V[VF + i] = feet[i]; V[VP + i] = pole[i]; } V[VT] = toes[0]; V[VT + 1] = toes[1]; return V; }
  take(V) { const { root, P, feet, pole, toes } = this; for (let i = 0; i < VH; i++) root[i] = V[i]; for (let i = 0; i < 3; i++) P[i] = V[VH + i]; for (let i = 0; i < 6; i++) { feet[i] = V[VF + i]; pole[i] = V[VP + i]; } toes[0] = V[VT]; toes[1] = V[VT + 1]; this.settle(); }
  /* ---- As it's shown ---- */
  finish(fine = true) {
    const { L, G, P, B, m, feet, footQ, pole } = this; for (let i = 0; i < 4; i++) G[i] = L[i];
    // Hips sink until both planted feet are within reach.
    let low = 0; for (let n = 0; n < 2; n++) if (this.planted[n]) { const y = (thigh + n) * 3; spin(v, 0, G, 0, B[y], B[y + 1], B[y + 2]); const dx = P[0] + v[0] - feet[n * 3], dz = P[2] + v[2] - feet[n * 3 + 2], r = m.leg * 1.012, h = dx * dx + dz * dz, top = feet[n * 3 + 1] + sqrt(max(r * r - h, .0064)) - P[1] - v[1]; if (top < low) low = top; } this.sunk += (max(low, -.3) - this.sunk) * (1 - exp(-this.dt * 32)); P[1] += this.sunk;
    for (let i = 1; i < 5; i++) this.go(i, i - 1); for (let n = 0; n < 2; n++) { this.go(clav + n, chest); this.go(uarm + n, clav + n); this.goLong(fore + n, uarm + n, this.long[n]); this.goLong(hand + n, fore + n, this.long[n]); if (fine) { this.go(fingers + n, hand + n); this.go(thumb + n, hand + n); } }
    for (let n = 0; n < 2; n++) {
      const a = thigh + n; spin(P, a * 3, G, 0, B[a * 3], B[a * 3 + 1], B[a * 3 + 2]); for (let i = 0; i < 3; i++) { P[a * 3 + i] += P[i]; v[12 + i] = P[a * 3 + i]; v[15 + i] = feet[n * 3 + i]; v[21 + i] = pole[n * 3 + i]; } const k = this.two(12, 15, 21, m.legA, m.legB, 16 + n * 4, 24, 1.1); this.long[2 + n] = k; for (let i = 0; i < 4; i++) { G[a * 4 + i] = q[24 + i]; G[(shin + n) * 4 + i] = q[28 + i]; G[(footB + n) * 4 + i] = footQ[n * 4 + i]; }
      within(L, a * 4, G, 0, q, 24); within(L, (shin + n) * 4, q, 24, q, 28); within(L, (footB + n) * 4, q, 28, footQ, n * 4); this.goLong(shin + n, a, k, true); this.goLong(footB + n, shin + n, k, true); about(L, (toe + n) * 4, 1, 0, 0, this.toes[n]); this.go(toe + n, footB + n);
    }
  }
  goLong(i, p, k, keep) { const { L, G, P, B } = this; if (!keep) mul(G, i * 4, G, p * 4, L, i * 4); spin(P, i * 3, G, p * 4, B[i * 3] * k, B[i * 3 + 1] * k, B[i * 3 + 2] * k); P[i * 3] += P[p * 3]; P[i * 3 + 1] += P[p * 3 + 1]; P[i * 3 + 2] += P[p * 3 + 2]; }
  // Onto three.js's bones.
  write(fine = true) {
    const { L, P, B, bones, root, top, long, wasLong } = this, r = root[4]; top.position.set(this.at[0], this.at[1], this.at[2]); top.quaternion.set(this.rootQ[0], this.rootQ[1], this.rootQ[2], this.rootQ[3]); top.scale.set(1 + r * .5, 1 - r, 1 + r * .5); bones[0].position.set(P[0], P[1], P[2]);
    for (let i = 0; i < N; i++) { if (!fine && i >= fingers && i < thigh) continue; bones[i].quaternion.set(L[i * 4], L[i * 4 + 1], L[i * 4 + 2], L[i * 4 + 3]); }
    for (let n = 0; n < 4; n++) if (long[n] !== wasLong[n]) { wasLong[n] = long[n]; const i = n < 2 ? fore + n : shin + n - 2, j = n < 2 ? hand + n : footB + n - 2, k = long[n]; bones[i].position.set(B[i * 3] * k, B[i * 3 + 1] * k, B[i * 3 + 2] * k); bones[j].position.set(B[j * 3] * k, B[j * 3 + 1] * k, B[j * 3 + 2] * k); }
  }
  // Where a point of a bone is, for the outside: from the person's feet, with the whole body's own moves. into out (x, y, z).
place(i, x, y, z, out) { const { G, P, root, at } = this, S = root[4]; spin(v, 0, G, i * 4, x, y, z); spin(out, 0, this.rootQ, 0, (v[0] + P[i * 3]) * (1 + S * .5), (v[1] + P[i * 3 + 1]) * (1 - S), (v[2] + P[i * 3 + 2]) * (1 + S * .5)); out[0] += at[0]; out[1] += at[1]; out[2] += at[2]; return out; }
  // How a bone is turned, for the outside: into out at j.
  turned(i, out, j) { mul(out, j, this.rootQ, 0, this.G, i * 4); }
}
// A turn about an axis given for the left side; on the right (s = -1) its mirror image.
function both(o, i, s, x, y, z, angle) { const n = sin(angle / 2); o[i] = x * n; o[i + 1] = s * y * n; o[i + 2] = s * z * n; o[i + 3] = cos(angle / 2); }
export { hips as IHIPS, chest as ICHEST, head as IHEAD, hand as IHAND, uarm as IARM, footB as IFOOT, toe as ITOE, thigh as ITHIGH, shin as ISHIN, fore as IFORE };
const ZERO = { x: 0, y: 0, z: 0 };
