/* Axdio — The planet: the workbench a person is built on (in a worker). Pieces (who.js, hair.js, wear.js, things.js) make
   shapes and hand them over; this gives every point its bones, its corner darkness and what it's made of, and packs it all
   into a few meshes: skin, hair, wear, glass. From far away it's all one single skin. */
import { INDEX, NAMES, bones, resting } from '/web/app/planet/people/bones.js';
import { Field, clamp, ease, mix, run } from '/web/app/planet/people/field.js';
import { net, slice, hem, normals, plain, merge } from '/web/app/planet/people/mesh.js';
import { torso, trunk, arms, legs, hands, feet, BUILD } from '/web/app/planet/people/who.js';
import { headScale, kindOf, faceSpace } from '/web/app/planet/people/kinds.js';
import { STUFF } from '/web/app/planet/people/stuffs.js';
import { detail } from '/web/app/planet/people/kit.js';
const { abs, min, max, hypot, atan2, floor, ceil, sqrt, PI, round } = Math, H = Math.SQRT1_2, TAU = PI * 2;
// Whose colours a point takes; the last three are the hair's and the skin's (from far away they're in the same mesh).
export const SLOTS = ['top', 'over', 'legs', 'cape', 'socks', 'shoes', 'gloves', 'belt', 'hat', 'glasses', 'ears', 'neck', 'back', 'bag', 'shoulder', 'pin', 'hair', 'skin', 'skin2'];
export const MOST = [29600, 7800], LOD = [1.28, 2.75, 4.2];              // how coarse near, middle and far are: near stays under 30k triangles, middle under 8k, far under 2k
const LOOKS = [[[.02, .3], [.045, .28], [.09, .22], [.15, .14]], [[.03, .34], [.09, .36]]];        // how far out to look for something in the way of the light, and how much it counts

/* How far the nearest thing is, on a grid that's only worked out where someone asks. */
class Air {
  constructor(S, cell = .031, reach = .15) {
    const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const s of S) [s.x, s.y, s.z].forEach((v, i) => { lo[i] = min(lo[i], v - s.r); hi[i] = max(hi[i], v + s.r); });
    this.S = S; this.c = cell; this.reach = reach; this.o = lo.map((v, i) => max(v, [-1, -.1, -1][i]) - reach); this.n = hi.map((v, i) => ceil((min(v, [1, 2.4, 1][i]) + reach - this.o[i]) / cell) + 1); this.D = new Float32Array(this.n[0] * this.n[1] * this.n[2]).fill(9);
  }
  node(i, j, k) {
    const q = (i * this.n[1] + j) * this.n[2] + k; let d = this.D[q]; if (d < 8) return d; const x = this.o[0] + i * this.c, y = this.o[1] + j * this.c, z = this.o[2] + k * this.c; d = this.reach;
    for (const s of this.S) { const a = x - s.x, b = y - s.y, c = z - s.z, r = s.r + d; if (r <= 0 || a * a + b * b + c * c >= r * r) continue; const e = s.at(x, y, z, d); if (e < d) d = e; } this.D[q] = d; return d;
  }
  at(x, y, z) {
    const a = clamp((x - this.o[0]) / this.c, 0, this.n[0] - 1.001), b = clamp((y - this.o[1]) / this.c, 0, this.n[1] - 1.001), c = clamp((z - this.o[2]) / this.c, 0, this.n[2] - 1.001), i = floor(a), j = floor(b), k = floor(c), u = a - i, v = b - j, w = c - k;
    return mix(mix(mix(this.node(i, j, k), this.node(i + 1, j, k), u), mix(this.node(i, j + 1, k), this.node(i + 1, j + 1, k), u), v), mix(mix(this.node(i, j, k + 1), this.node(i + 1, j, k + 1), u), mix(this.node(i, j + 1, k + 1), this.node(i + 1, j + 1, k + 1), u), v), w);
  }
}

export class Maker {
  constructor(look, level = 0) {
    this.look = look; this.level = level; this.far = level === 2; this.scale = LOD[level]; this.kind = kindOf(look); const b = this.b = { ...BUILD, ...look.build }; for (const k in this.kind.soft) b[k] = (b[k] || 0) + this.kind.soft[k]; this.k = headScale(look); detail(level ? .5 : 1);
    this.list = bones(b, this.kind.joints ? this.kind.joints(b, look, this.k) : {}); const R = this.R = resting(this.list); this.body = torso(R, b);
    this.turn = 0; this.parts = []; this.jobs = []; this.solids = []; this.covers = []; this.presses = []; this.blocks = []; this.leaves = []; this.tailLine = null; this.horns = null; this.W = new Float32Array(NAMES.length); this.idx = [0, 0, 0, 0]; this.wgt = [1, 0, 0, 0]; this.layers = { trunk: [], arm: [], leg: [] };
    this.skin = new Field(); this.head = new Field(); const f = trunk(new Field(), R, b, { body: this.body }); this.trunkAt = (x, y, z) => f.at(x, y, z);
    this.girth = (1 + b.tall * .08) * (1 + b.wide * .12); this.arm = { L: hypot(R.foreL.x - R.armL.x, R.foreL.y - R.armL.y), W: hypot(R.handL.x - R.armL.x, R.handL.y - R.armL.y), K: hypot(R.fingersL.x - R.armL.x, R.fingersL.y - R.armL.y) }; this._a = [0, 0];
  }
  /* ---- Where on the body ---- */
  // Metres along the arm from the shoulder, and from its axis (the same two numbers' box every time: read them at once).
  armAt(x, y, z) { const A = this.R.armL, ax = abs(x) - A.x, ay = y - A.y, pz = z - A.z, t = (ax - ay) * H, o = this._a, px = t < 0 ? ax : ax - t * H, py = t < 0 ? ay : ay + t * H; o[0] = t; o[1] = sqrt(px * px + py * py + pz * pz); return o; }
  // Which way round the arm: 0 ahead, a quarter up and out.
  armTurn(x, y, z) { const A = this.R.armL, ax = abs(x) - A.x, ay = y - A.y, t = (ax - ay) * H; return atan2((ax - t * H + ay + t * H) * H, z - A.z); }
  // More than 0 where a point belongs to a sleeve (beyond the armhole).
  onArm(x, y, z) { const A = this.R.armL, r = this.armAt(x, y, z)[1]; return min(abs(x) - (A.x - .012 + (A.y - y) * .1), .105 * this.girth - r); }
  // Whether a point is nearer to the arm than to the trunk.
  arms(x, y, z) { return this.armAt(x, y, z)[1] - .046 * this.girth < this.trunkAt(x, y, z); }
  face(x, y, z) { const h = this.R.head; return [(x - h.x) / this.k, (y - h.y) / this.k, (z - h.z) / this.k]; }
  spot(x, y, z) { const h = this.R.head, k = this.k; return [h.x + x * k, h.y + y * k, h.z + z * k]; }                 // from face space
  faced(f) { return faceSpace(f, this.R, this.k, this.far); }
  /* Ears, fins and feathers (leaves, see kinds.js): how much of a point is on one, how far along it that is, and whether on its hollow side. */
  onLeaf(p) { let v = 0; for (const l of this.leaves) v = max(v, ease(.007, .001, l.d(...p)) * ease(.02, .16, l.along(...p))); return v; }
  alongLeaf(p) { let v = 0, b = .02; for (const l of this.leaves) { const d = l.d(...p); if (d < b) { b = d; v = l.along(...p); } } return v; }
  inner(p) { let v = 0; for (const l of this.leaves) if (l.d(...p) < .006) v = max(v, l.inner(...p)); return v; }
  // Where a straight line from o along d first meets a field: { at, n } or null.
  hit(f, o, d, far = 1.2) { let t = 0; for (let i = 0; i < 90 && t < far; i++) { const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t, e = f.at(x, y, z); if (e < 2e-4) { const h = .003, n = [f.at(x + h, y, z) - f.at(x - h, y, z), f.at(x, y + h, z) - f.at(x, y - h, z), f.at(x, y, z + h) - f.at(x, y, z - h)], l = hypot(...n) || 1; return { at: [x, y, z], n: n.map(v => v / l) }; } t += max(e * .85, 4e-4); } return null; }
  /* Layers: what's worn already, so the next piece goes over it. where: 'trunk' (by height), 'arm', 'leg' (by share of the way down); fn gives how far it stands off the body there. */
  layer(where, fn) { this.layers[where].push(fn); }
  under(where, t) { let d = 0; for (const f of this.layers[where]) d = max(d, f(t)); return d; }

  /* ---- Bones ---- */
  set(...a) { const W = this.W; W.fill(0); for (let i = 0; i < a.length; i += 2) W[INDEX[a[i]]] += a[i + 1]; return this.best(); }
  best() { const W = this.W, I = this.idx, G = this.wgt; let s = 0; for (let j = 0; j < 4; j++) { let b = 0, v = -1; for (let i = 0; i < W.length; i++) if (W[i] > v) { v = W[i]; b = i; } I[j] = v > .004 ? b : 0; G[j] = v > .004 ? v : 0; s += G[j]; W[b] = -2; } for (let j = 0; j < 4; j++) G[j] /= s || 1; if (!s) G[0] = 1; }
  // Everything on the body: a smooth answer anywhere in space, so clothes move like the skin under them.
  weigh(x, y, z, { head = 0, stiff = 0 } = {}) {
    const R = this.R, W = this.W, s = x >= 0 ? 'L' : 'R', ax = abs(x), g = this.girth, q = this.armAt(x, y, z), t = q[0], r = q[1], D = this.trunkAt(x, y, z); W.fill(0);
    const dA = r - .046 * g, arm = ease(-.05, .042, D - dA) * ease(-.075, -.01, t), L = this.arm, i = n => INDEX[n];
    if (arm > 0) { const e = ease(L.L - .038, L.L + .038, t), w = ease(L.W - .022, L.W + .022, t), f = ease(L.K - .012, L.K + .016, t), th = ease(.017, .034, z - R.handL.z) * ease(L.W + .002, L.W + .02, t), c = ease(.05, -.045, t) * .45; W[i('clav' + s)] += arm * c; W[i('arm' + s)] += arm * (1 - c) * (1 - e); W[i('fore' + s)] += arm * e * (1 - w); W[i('hand' + s)] += arm * w * (1 - max(f, th)); W[i('thumb' + s)] += arm * w * th; W[i('fingers' + s)] += arm * w * f * (1 - th); }
    let rest = 1 - arm; const yy = y - (min(ax, .16) - .08) * .35, leg = ease(R.thighL.y + .05, R.thighL.y - .055, yy) * rest;
    if (leg > 0) { const l = ease(-.03, .03, x), kn = ease(R.shinL.y + .04, R.shinL.y - .04, y), an = ease(R.footL.y + .024, R.footL.y - .02, y), to = ease(R.toeL.z - .035, R.toeL.z + .012, z) * ease(.1, .06, y); for (const [q, k] of [['L', l], ['R', 1 - l]]) { const v = leg * k; W[i('thigh' + q)] += v * (1 - kn); W[i('shin' + q)] += v * kn * (1 - an); W[i('foot' + q)] += v * an * (1 - to); W[i('toe' + q)] += v * an * to; } }
    rest -= leg; const sp = ease(R.spine.y - .06, R.spine.y + .05, y), ch = ease(R.chest.y - .07, R.chest.y + .04, y), near = ease(.125 * g, .07 * g, ax) * (1 - stiff), ne = max(ease(R.neck.y - .03, R.neck.y + .025, y) * near, head), hd = max(ease(R.head.y - .025, R.head.y + .035, y) * near, head), cl = ease(.03, .115, ax) * ease(R.chest.y + .02, R.armL.y, y) * .45 * (1 - ne);
    W[i('hips')] += rest * (1 - sp); W[i('spine')] += rest * sp * (1 - ch); const c = rest * ch; W[i('head')] += c * hd; W[i('neck')] += c * (1 - hd) * ne; W[i('clav' + s)] += c * (1 - hd) * (1 - ne) * cl; W[i('chest')] += c * (1 - hd) * (1 - ne) * (1 - cl); this.best();
  }
  // A share q of what was just worked out goes to one more bone: a skirt or a cape that swings.
  lean(name, q) { const W = this.W; W.fill(0); for (let j = 0; j < 4; j++) W[this.idx[j]] += this.wgt[j] * (1 - q); W[INDEX[name]] += q; return this.best(); }
  bone(how, x, y, z) { if (typeof how === 'function') how.call(this, x, y, z); else if (!how || how === 'body') this.weigh(x, y, z); else if (how === 'stiff') this.weigh(x, y, z, { stiff: 1 }); else this.set(how, 1); }

  /* ---- Cloth: a field cut to size ---- */
  /* cuts: [{ g, r, deep, steps, sew, line, two }] lines where it ends (it's kept where g < 0; line: this edge runs up and down; two: it's the other edge of a band);
     seams: [g] lines sewn together; parts: [{ g, role, stuff }] where it's another colour or cloth (g > 0). Everything else says how it looks: see put(). */
  cloth(f, o = {}) { if (o.solid !== false) this.shade(f, o.cuts, o); if (!this.far) this.jobs.push([f, o, this.turn]); }
  // Made when everything is on, so what later pieces (turn: the how manieth it is) hide can be left out.
  weave(f, { cuts = [], seams = [], parts = [], coarse = .0235, unit = .0058, only = null, smooth = 1, thick = .0045, ...how }, turn) {
    const C = this.covers.filter(c => c.turn > turn).map(c => c.g), seen = C.length ? (x, y, z, r) => { if (only && !only(x, y, z, r)) return false; for (const g of C) if (g(x, y, z) < -r - .006) return false; return true; } : only;
    const m = net(f, { scale: this.scale, coarse, unit, only: seen, smooth }), near = !this.level; if (!m.T.length) return; cuts.forEach((c, i) => slice(f, m, c.g, 1 << i)); if (near) for (const g of seams) slice(f, m, g, 0, true); for (const p of parts) slice(f, m, p.g, 0, true);
    scraps(m); normals(f, m, .004); hem(f, m, cuts.map(c => c.g), bits => { let i = 0; while (i < cuts.length && !(bits >> i & 1)) i++; const c = cuts[i] || {}; return c.r === 0 ? null : { r: c.r || thick, deep: near ? c.deep ?? .014 : 0, steps: near ? c.steps || 2 : 1 }; });
    this.put('wear', m, { ...how, cuts, seams, parts });
  }
  /* Hand a mesh over. kind: 'skin', 'hair', 'wear', 'glass'.
     slot: whose colours; role: 0 its own `color`, 1..3 the wearer's colours; stuff: what it's made of (stuffs.js); uv: (x, y, z, panel) → [u, v, wraps round after] in metres;
     fold: (x, y, z) → [phase, depth] waves in the cloth; bone: a bone's name, or how to share between them; glow: 0..1; from: seen up to this level (0 near only). */
  put(group, m, o = {}) { if (this.far || (o.from ?? 2) < this.level) return; if (this.level && group === 'glass') return; this.parts.push({ group, m, o, turn: this.turn }); }
  // Something that keeps light away (and, from far away, is all there is of it): at(x, y, z, d) how far a point is from it (nobody asks further than d), all of it within r of x, y, z.
  solid(at, x, y, z, r, o = {}) { this.solids.push({ at, x, y, z, r, o }); }
  shade(f, cuts = [], o = {}) { const b = f.bounds(), G = cuts.map(c => c.g); this.solid((x, y, z, d) => { let e = f.quick(x, y, z, d); for (let i = 0; i < G.length && e < d; i++) { const v = G[i](x, y, z); if (v > e) e = v; } return e; }, (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2, hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2, o); }
  // Skin that's under something isn't built: g is below 0 there.
  cover(g) { this.covers.push({ g, turn: this.turn }); }
  hidden(x, y, z) { let d = 9; for (const { g } of this.covers) { const v = g(x, y, z); if (v < d) d = v; } return d; }

  /* ---- Finish ---- */
  open(x, y, z, nx, ny, nz, list) {
    let o = 1; if (list && !this.level) o -= .2 * (1 - clamp(run(list, x + nx * .008, y + ny * .008, z + nz * .008) / .008)); for (const [h, w] of LOOKS[this.level ? 1 : 0]) o -= (1 - clamp(this.air.at(x + nx * h, y + ny * h, z + nz * h) / h)) * w; return clamp(o, .04, 1);
  }
  finish() {
    if (this.far) return { wear: this.oneSkin() };
    const cloths = []; for (const j of this.jobs) { const n = this.parts.length; this.weave(...j); if (this.parts.length > n) cloths.push({ j, p: this.parts[n] }); } for (const p of this.parts) this.trim(p); this.fit(cloths);
    const out = {}, room = {}; this.air = new Air(this.solids); for (const p of this.parts) (room[p.group] ||= []).push(p);
    for (const [name, parts] of Object.entries(room)) out[name] = this.pack(name, parts); return out;
  }
  // Whoever wears a lot stays under the limit too: small details of things go first, then the largest cloths are woven again, coarser.
  fit(cloths) {
    let left = this.parts.reduce((s, p) => s + p.m.T.length / 3, 0) - MOST[this.level]; const woven = new Set(cloths.map(c => c.p)), less = (c, over, who) => { for (const p of this.parts) if (left > 0 && !woven.has(p) && p.m.N && p.m.T.length > over * 3 && who.includes(p.group)) { const n = p.m.T.length; merge(p.m, c); left -= (n - p.m.T.length) / 3; } };
    if (this.level) less(.012, 60, ['wear']); else less(.005, 700, ['wear']); less(this.level ? .02 : .008, this.level ? 60 : 500, ['wear']); less(this.level ? .016 : .007, 40, ['hair']); if (left <= 0) return; const fine = this.scale; cloths.sort((a, b) => b.p.m.T.length - a.p.m.T.length);
    for (const { j, p } of cloths) { if (left <= 0) break; const was = p.m.T.length / 3, at = this.parts.indexOf(p); this.scale = fine * clamp(sqrt(was / max(1, was - left)) * 1.06, 1.12, 1.4); this.weave(...j); const q = this.parts.pop(); if (q === p) break; this.trim(q); this.parts[at] = q; left -= was - q.m.T.length / 3; } this.scale = fine;
  }
  // Leaves out what later pieces hide.
  // (whole: all of it or nothing: a bow whose half is under a trouser leg would look like a scrap.)
  trim({ m, o, turn, group }) { const C = this.covers.filter(c => c.turn > turn); if (!C.length || group === 'skin' || group === 'hair') return; const n = m.P.length / 3, gone = new Uint8Array(n), T = []; let all = 0; for (let i = 0; i < n; i++) all += gone[i] = C.some(c => c.g(m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2]) < (o.whole ? .012 : -.004)) ? 1 : 0; if (o.whole) { if (all > n * .12) m.T = []; return; } for (let i = 0; i < m.T.length; i += 3) if (!(gone[m.T[i]] && gone[m.T[i + 1]] && gone[m.T[i + 2]])) T.push(m.T[i], m.T[i + 1], m.T[i + 2]); m.T = T; }
  pack(name, list) {
    const P = [], N = [], C = [], M = [], D = [], U = [], E = [], I = [], G = [], X = [], T = [], wear = name === 'wear' || name === 'glass';
    for (const { m, o } of list) {
      const slot = max(0, SLOTS.indexOf(o.slot)), seen = new Map(), st = STUFF[o.stuff] || STUFF.cotton, n = m.P.length / 3, Q = m.P, root = new Int32Array(n), F = m.from; for (let i = 0; i < n; i++) { let r = i; if (F) while (F[r] !== r) r = F[r]; root[i] = r; }
      const corner = (i, key, panel, role, stuff, wrap) => {
        const id = i * 64 + key; let q = seen.get(id); if (q !== undefined) return q; q = P.length / 3; seen.set(id, q); const x = Q[i * 3], y = Q[i * 3 + 1], z = Q[i * 3 + 2], nx = m.N[i * 3], ny = m.N[i * 3 + 1], nz = m.N[i * 3 + 2], r = root[i] * 3, bx = Q[r], by = Q[r + 1], bz = Q[r + 2], h = m.H ? m.H[i] : 0;
        let ao = o.ao === 0 ? 1 : max(o.least || 0, this.open(x, y, z, nx, ny, nz, o.fine && m.L[i])); if (h > 1) ao *= .3; P.push(x, y, z); N.push(nx, ny, nz); this.bone(o.bone, bx, by, bz); I.push(...this.idx); G.push(...this.wgt);
        if (wear) {
          const col = role ? WHITE : o.color ? (typeof o.color === 'function' ? o.color(x, y, z) : o.color) : WHITE; C.push(col[0], col[1], col[2], ao * 255); M.push(stuff.id, (o.glow || 0) * 255, o.lay ?? (o.uv || m.U ? 0 : 1), (o.wear ?? .35) * 255);
          let u = 0, v = 0; if (o.uv) { const w = o.uv(bx, by, bz, panel); u = w[0]; v = w[1]; if (wrap && w[2] && u < 0) u += w[2]; } else if (m.U) { u = m.U[i * 2]; v = m.U[i * 2 + 1]; } U.push(u, v);
          let e = .2, s = .2, flags = panel ? 2 : 0; if (o.cuts) for (const c of o.cuts) { if (c.sew === 0) continue; const d = -c.g(bx, by, bz); if (c.two) { s = d; flags |= 4; } else if (d < e) { e = d; flags = flags & 6 | (c.line ? 1 : 0); } } if (o.seams && !(flags & 4)) for (const g of o.seams) { const d = abs(g(bx, by, bz)); if (d < s) s = d; }
          const w = o.fold && h < 2 ? o.fold(bx, by, bz) : FLAT; E.push(h > 0 ? -.01 : e, s, w[0], w[1]); D.push(slot, role, flags | (o.sew ?? 1) << 3, (o.gloss || 0) * 255);
        } else if (name === 'hair') { X.push(...o.strand(i, m)); D.push(ao * 255); } else X.push(...o.skin.call(this, x, y, z, nx, ny, nz, ao)); return q;
      };
      for (let i = 0; i < m.T.length; i += 3) {
        const a = m.T[i], b = m.T[i + 1], c = m.T[i + 2]; let panel = 0, role = o.role ?? 1, stuff = st, key = 0, wrap = 0;
        if (wear && (o.panel || o.parts || o.uv)) { const A = root[a] * 3, B = root[b] * 3, K = root[c] * 3, x = (Q[A] + Q[B] + Q[K]) / 3, y = (Q[A + 1] + Q[B + 1] + Q[K + 1]) / 3, z = (Q[A + 2] + Q[B + 2] + Q[K + 2]) / 3; if (o.panel) panel = o.panel(x, y, z); if (o.parts) o.parts.forEach((p, j) => { if (p.g(x, y, z) > 0) { role = p.role ?? role; stuff = p.stuff ? STUFF[p.stuff] : stuff; key = j + 1; } }); if (o.uv) { const u = o.uv(Q[A], Q[A + 1], Q[A + 2], panel), w = u[2]; if (w) { const v = o.uv(Q[B], Q[B + 1], Q[B + 2], panel)[0], e = o.uv(Q[K], Q[K + 1], Q[K + 2], panel)[0]; if (max(u[0], v, e) - min(u[0], v, e) > w / 2) wrap = 1; } } }
        const k = (key * 3 + panel) * 2 + wrap; T.push(corner(a, k, panel, role, stuff, wrap), corner(b, k, panel, role, stuff, wrap), corner(c, k, panel, role, stuff, wrap));
      }
    }
    const n = P.length / 3, q = { position: new Float32Array(P), normal: new Int8Array(n * 4), skinIndex: new Uint8Array(I), skinWeight: new Uint8Array(n * 4), index: n > 65535 ? new Uint32Array(T) : new Uint16Array(T) };
    for (let i = 0; i < n; i++) { for (let j = 0; j < 3; j++) q.normal[i * 4 + j] = round(N[i * 3 + j] * 127); let left = 255; for (let j = 3; j > 0; j--) { const w = round(G[i * 4 + j] * 255); q.skinWeight[i * 4 + j] = w; left -= w; } q.skinWeight[i * 4] = left; }
    if (wear) { q.color = new Uint8Array(C.map(round)); q.mat = new Uint8Array(M.map(round)); q.uv = new Float32Array(U); q.trim = new Float32Array(E); q.dye = new Uint8Array(D.map(round)); return q; }
    if (name === 'hair') { q.strand = new Uint8Array(n * 4); q.grain = new Int8Array(n * 4); for (let i = 0; i < n; i++) { const e = i * 6; q.strand[i * 4] = round(X[e] * 255); q.strand[i * 4 + 1] = round((X[e + 1] * .5 + .5) * 255); q.strand[i * 4 + 2] = round(X[e + 2] * 255); q.strand[i * 4 + 3] = round(D[i]); for (let j = 0; j < 3; j++) q.grain[i * 4 + j] = round(X[e + 3 + j] * 127); } return q; }
    q.tone = new Uint8Array(n * 4); q.more = new Uint8Array(n * 4); q.comb = new Int8Array(n * 4); for (let i = 0; i < n; i++) { const e = i * 12; for (let j = 0; j < 4; j++) { q.tone[i * 4 + j] = round(clamp(X[e + j]) * 255); q.more[i * 4 + j] = round(clamp(X[e + 4 + j]) * 255); q.comb[i * 4 + j] = round(clamp(X[e + 8 + j], -1, 1) * 127); } } return q;
  }
  // From far away: one skin round everything, every triangle in the colour of what lies outermost there.
  oneSkin() {
    const S = this.solids.filter(s => s.o.slot); let who = S[0]; const at = (x, y, z) => { let d = 9; for (const s of S) { const a = x - s.x, b = y - s.y, c = z - s.z, r = s.r + d; if (r < 0 || a * a + b * b + c * c >= r * r) continue; const e = s.at(x, y, z, d); if (e < d - .0005) { d = e; who = s; } } return d; };
    let c = S.some(s => s.o.slot === 'cape') ? .066 : .058; const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const s of S) [s.x, s.y, s.z].forEach((v, i) => { lo[i] = min(lo[i], v - s.r); hi[i] = max(hi[i], v + s.r); }); [[-.95, .95], [-.06, 2.6], [-.9, .75]].forEach(([a, b], i) => { lo[i] = max(lo[i], a) - c * 1.5; hi[i] = min(hi[i], b) + c * 1.5; });
    let q = plain(at, lo, hi, c); for (let i = 0; i < 2 && q.m.T.length > 6000; i++) q = plain(at, lo, hi, c *= Math.sqrt(q.m.T.length / 5400));      // big hair, wings: a little coarser, never more than 2000 triangles
    const { m, near } = q, by = new Map(); for (let i = 0; i < m.T.length; i += 3) { const a = m.T[i] * 3, b = m.T[i + 1] * 3, e = m.T[i + 2] * 3, x = (m.P[a] + m.P[b] + m.P[e]) / 3, y = (m.P[a + 1] + m.P[b + 1] + m.P[e + 1]) / 3, z = (m.P[a + 2] + m.P[b + 2] + m.P[e + 2]) / 3; at(x, y, z); const o = who.o, tone = o.tone ? o.tone(x, y, z) : 0, key = tone * 100 + S.indexOf(who); if (!by.has(key)) by.set(key, { m: { ...m, T: [] }, o: { ...o, slot: tone > 2 ? 'skin2' : o.slot, role: o.tone ? tone % 3 + 1 : o.role ?? 1, lay: 1, uv: null, fold: null, parts: null, cuts: null, seams: null, panel: null, sew: 0 } }); by.get(key).m.T.push(m.T[i], m.T[i + 1], m.T[i + 2]); }
    this.air = { at: near }; return this.pack('wear', [...by.values()]);
  }
}
const WHITE = [255, 255, 255], FLAT = [0, 0];
// Cutting can leave crumbs behind: pieces of a skin smaller than a thumbnail go.
function scraps(m) {
  const n = m.S.length, up = new Int32Array(n).map((_, i) => i), top = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, T = m.T, P = m.P, size = new Float64Array(n); for (let i = 0; i < T.length; i += 3) { const a = top(T[i]), b = top(T[i + 1]); up[a] = b; up[top(T[i + 2])] = top(b); }
  for (let i = 0; i < T.length; i += 3) { const [a, b, c] = [T[i] * 3, T[i + 1] * 3, T[i + 2] * 3], u = [0, 1, 2].map(j => P[b + j] - P[a + j]), v = [0, 1, 2].map(j => P[c + j] - P[a + j]); size[top(T[i])] += hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; }
  let most = 0; for (const s of size) most = max(most, s); const least = min(6e-4, most * .3), keep = []; for (let i = 0; i < T.length; i += 3) if (size[top(T[i])] >= least) keep.push(T[i], T[i + 1], T[i + 2]); if (keep.length < T.length) m.T = keep;
}
export { Field, clamp, ease, mix, trunk, arms, legs, hands, feet, TAU };
