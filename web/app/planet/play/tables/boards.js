/* Axdio — The planet: the three boards of the games garden: what lies on them and how it moves. Each stands on its table's
   foot at { d, f, h }: y up, z towards the chair of side 0, so whoever sits there has x to the right.
     show(g)        the game as it is now (server.py, game_view); what's new since the last time moves there
     tick(dt)       moves what moves; true while something does
     pick(ray)      the square (or column) under a point of the screen, -1: none; ray(px, py) comes from Table
     mark({ ... })  what to point out: { over, sel, to: [squares], last, check, win }
     at(i)          the middle of a square: [x, z] */
import * as T from '/web/app/planet/lib/three.js';
import { place, clamp, V3 } from '/web/app/planet/core/math.js';
import { toReal } from '/web/app/planet/core/warp.js';
import { made } from '/web/app/planet/core/stuff.js';
import { put, join } from '/web/app/planet/play/ways.js';
import { turned, bead, flow, slab, oblong, Lot } from '/web/app/planet/play/tables/kit.js';
import { TALL, FOOT } from '/web/app/planet/play/tables/men.js';
const { sin, cos, PI, abs, min, max, floor, hypot } = Math, _m = new T.Matrix4(), _o = new V3(), _v = new V3(), _c = new T.Color(), BRASS = '#e2b257', LOW = s => s.toLowerCase();
export const SIGN = ['#dc5038', '#eeb02e'], MARK = ['#d8503a', '#2c7f8a'];                                       // the discs' two colours; cross and ring
export class Table {
  constructor(w, key, at, mat) { this.w = w; this.key = key; this.d = at.d; this.f = at.f; this.h = at.h; this.mat = mat; this.lots = []; const g = this.group = new T.Group(); g.name = 'table ' + key; place(_m, at.d, at.f, at.h); _m.decompose(g.position, g.quaternion, g.scale); g.matrixAutoUpdate = g.matrixWorldAutoUpdate = true; this.top = new T.Group(); this.top.matrixAutoUpdate = true; g.add(this.top); w.e.scene.add(g); g.updateMatrixWorld(true); this.inv = g.matrixWorld.clone().invert(); this.mine = []; }
  lot(g, most, shade) { const l = new Lot(g, this.mat, most, this.top, shade); this.lots.push(l); return l; }
  still(g, more = {}) { const m = new T.Mesh(g, this.mat); m.castShadow = more.shade !== false; m.receiveShadow = true; m.matrixAutoUpdate = true; this.top.add(m); this.mine.push(m); return m; }
  // A point over the table, x, y, z in its own metres, as a real place; and the line of sight through a point of the screen, in its metres.
  real(x, y, z, out = new V3()) { return out.set(x, y, z).applyMatrix4(this.group.matrixWorld); }
  ray(px, py) { const e = this.w.e, cam = e.camera; _v.set(px / e.cw * 2 - 1, 1 - py / e.ch * 2, .5).unproject(cam).sub(cam.position).normalize().multiplyScalar(3).add(cam.position); const o = toReal(cam.position, _o).applyMatrix4(this.inv).clone(), v = toReal(_v, _v).applyMatrix4(this.inv).sub(o).normalize().clone(); return { o, v, on: y => { const k = (y - o.y) / v.y; return k > 0 ? [o.x + v.x * k, o.z + v.z * k] : [99, 99]; } }; }
  sound(name, x, z, vol = 1, more) { this.w.sound.play(name, { at: this.real(x, this.face || 0, z), vol, ...more }); }
  dispose() { for (const l of this.lots) l.dispose(); for (const m of this.mine) m.geometry.dispose(); this.words?.dispose(); this.group.removeFromParent(); }
}
// Marks in the board: thin frames, studs and rings of brass that glow a little.
const frame = (c, wide = .0042) => { const s = oblong(c - .001, c - .001, .003); s.holes.push(oblong(c - .001 - wide * 2, c - .001 - wide * 2, .002)); return slab(s, 0, .0016, .0004, 4); };
const glow = (g, c, k) => made('brass', c, g, { by: 'sides', glow: k });

/* ---- Chess ---- */
export const CELL = .0975, UP = .641, ROW = 'abcdefgh', sq = s => (8 - +s[1]) * 8 + ROW.indexOf(s[0]), nameSq = i => ROW[i % 8] + (8 - floor(i / 8));
const START = 'rnbqkbnrpppppppp', WORTH = 'qrbnp', white = k => k !== LOW(k);
// The board after a move that's allowed: 'e2e4', 'e7e8q'.
export function after(b, m) { const l = [...b], a = sq(m), z = sq(m.slice(2)), p = l[a]; l[a] = '.'; if (LOW(p) === 'p' && a % 8 !== z % 8 && l[z] === '.') l[z + (z > a ? -8 : 8)] = '.'; l[z] = m[4] ? (white(p) ? m[4].toUpperCase() : LOW(m[4])) : p; if (LOW(p) === 'k' && abs(z - a) === 2) { const r = z > a ? a + 3 : a - 4; l[(a + z) / 2] = l[r]; l[r] = '.'; } return l.join(''); }
export class Chess extends Table {
  constructor(w, at, mat, shapes) {
    super(w, 'chess', at, mat); this.face = UP; this.half = [CELL * 4 + .05, CELL * 4 + .05]; this.top.position.y = UP; this.men = new Map(); this.out = []; this.board = ''; this.white = 0; this.stirred = true; this.still(shapes.board); this.kinds = {}; for (const k of 'pPnNbBrRqQkK') this.kinds[k] = this.lot(shapes[k], LOW(k) === 'p' ? 8 : 10); this.words = letters(this.top);
    this.last = this.lot(glow(frame(CELL, .006), '#c98f3a', .16), 2, false); this.dots = this.lot(glow(turned([[.0105, 0], ...bead(.0098, 0, .003, .0012, 5), ...flow([[.0092, .0032], [.005, .0044], [0, .0048]], 5)], 22), '#ffd884', .5), 28, false); this.rings = this.lot(glow(put(new T.TorusGeometry(FOOT + .0035, .0026, 10, 44), 0, .002, 0, PI / 2), '#ff9a6a', .55), 12, false); this.sel = this.lot(glow(frame(CELL, .007), '#ffd884', .55), 1, false); this.cur = this.lot(glow(frame(CELL, .0048), '#fff0cc', .4), 1, false); this.warn = this.lot(glow(put(new T.TorusGeometry(FOOT + .005, .0034, 10, 44), 0, .002, 0, PI / 2), '#ff5236', .75), 1, false);
  }
  at(i) { return [(i % 8 - 3.5) * CELL, (floor(i / 8) - 3.5) * CELL]; }
  square(x, z) { const s = this.white ? -1 : 1, c = floor(x * s / CELL + 4), r = floor(z * s / CELL + 4); return c < 0 || c > 7 || r < 0 || r > 7 ? -1 : r * 8 + c; }
  // Men are tall: the one whose body the line of sight goes through counts, not the square behind it. first: a square that may be gone to.
  pick(ray, first) { const base = this.square(...ray.on(UP)); if (first?.(base)) return base; for (let y = .17; y > .004; y -= .008) { const [x, z] = ray.on(UP + y), i = this.square(x, z), m = i >= 0 && this.men.get(i); if (!m || TALL[LOW(m.k)] < y) continue; const s = this.white ? -1 : 1; if (hypot(m.x - x * s, m.z - z * s) < (y > .025 ? .021 : FOOT)) return i; } return base; }
  // Taken men stand beside the board, at the right hand of who took them.
  aside(k, n) { const s = white(k) === (this.white === 0) ? 1 : -1, r = this.white ? -1 : 1; return [-.498 * s * r, (-.49 + n * .07) * s * r]; }
  show(g) {
    const b = g.b, was = this.board, jump = !was || this.white !== g.white; if (b === was && !jump) { this.fallen(g); return; } this.white = g.white; this.top.rotation.y = g.white ? PI : 0; this.stirred = true;
    if (jump) { this.men.clear(); this.out = []; [...b].forEach((k, i) => { if (k !== '.') this.men.set(i, this.man(k, ...this.at(i))); }); for (const side of [0, 1]) { let n = 0; for (const t of WORTH) { const k = side ? t : t.toUpperCase(), had = [...START].filter(x => x === t).length; for (let j = [...b].filter(x => x === k).length; j < had; j++) this.out.push(this.gone(this.man(k, 0, 0), n++)); } } }
    else {
      const off = [], on = []; [...b].forEach((k, i) => { const w = was[i]; if (k === w) return; if (w !== '.') { off.push([w, this.men.get(i)]); this.men.delete(i); } if (k !== '.') on.push([i, k]); }); const back = b === START + '.'.repeat(32) + START.slice(8).toUpperCase() + START.slice(0, 8).toUpperCase(); if (back) { off.push(...this.out.map(m => [m.k, m])); this.out = []; }       // a new game: everybody walks home
      for (const [i, k] of on) { let o = off.findIndex(q => q[0] === k && q[1]); if (o < 0) o = off.findIndex(q => q[1] && LOW(q[0]) === 'p' && white(q[0]) === white(k)); const [x, z] = this.at(i); if (o < 0) { const m = this.man(k, x, z); m.y = .25; m.go = { x, z, X: x, Z: z, t: 0, long: .4, from: .25, high: 0 }; this.men.set(i, m); continue; } const [[, m]] = off.splice(o, 1); m.k = k; this.men.set(i, m); this.send(m, x, z, back ? .5 + (i * 7 % 13) * .02 : 0, true); }
      for (const [, m] of off) if (m) { const n = this.out.filter(q => white(q.k) === white(m.k)).length; this.out.push(m); const [x, z] = this.aside(m.k, n); this.send(m, x, z, .26); m.low = true; }
    }
    this.board = b; this.fallen(g);
  }
  man(k, x, z) { return { k, x, z, y: 0, tip: 0, turn: (white(k) ? PI : 0) + (LOW(k) === 'n' ? .62 : 0), go: null }; }
  gone(m, n) { [m.x, m.z] = this.aside(m.k, n); m.y = -.02; m.low = true; return m; }
  // Off to somewhere: in a bow, taller for long ways and for whoever has been taken.
  send(m, x, z, wait = 0, lands = false) { if (abs(m.x - x) + abs(m.z - z) < 1e-4 && !m.y && !m.tip) return; const far = hypot(x - m.x, z - m.z); m.go = { x: m.x, z: m.z, X: x, Z: z, t: -wait, long: this.w.view.calm ? .01 : m.held ? .13 : .3 + min(.35, far * .5), from: m.y, high: m.held ? .004 : LOW(m.k) === 'n' ? .075 : .03 + far * .12, lands, tip: m.tip }; m.held = false; m.low = false; }
  // The king of whoever lost lies down.
  fallen(g) { const lost = g.over && g.over.w >= 0 ? (1 - g.over.w === g.white ? 'K' : 'k') : ''; for (const m of this.men.values()) { const t = m.k === lost ? 1 : 0; if (!!m.lies !== !!t) { m.lies = t; m.fall = 0; this.stirred = true; if (!t) m.tip = 0; } } }
  lift(i, x, z) { const m = this.men.get(i), s = this.white ? -1 : 1, L = CELL * 4.4; if (!m) return; m.go = null; m.held = true; m.x = clamp(x * s, -L, L); m.z = clamp(z * s, -L, L); m.y = .03; this.stirred = true; }
  letGo() { for (const [i, m] of this.men) if (m.held) this.send(m, ...this.at(i), 0, true); }
  mark({ over = -1, sel = -1, to = null, last = null, check = -1 }) {
    const one = (l, i) => { l.clear(); if (i >= 0) { const [x, z] = this.at(i); l.put(x, .0002, z); } l.done(); }; this.last.clear(); for (const i of last || []) { const [x, z] = this.at(i); this.last.put(x, .0001, z); } this.last.done(); one(this.sel, sel); one(this.cur, over); one(this.warn, check); this.dots.clear(); this.rings.clear(); for (const i of to || []) { const [x, z] = this.at(i); (this.men.has(i) ? this.rings : this.dots).put(x, .0002, z); } this.dots.done(); this.rings.done();
  }
  tick(dt) {
    let busy = this.stirred; this.stirred = false; const all = [...this.men.values(), ...this.out]; for (const m of all) {
      const g = m.go; if (g) { busy = true; g.t += dt; const t = clamp(g.t / g.long), k = t * t * (3 - 2 * t); m.x = g.x + (g.X - g.x) * k; m.z = g.z + (g.Z - g.z) * k; m.y = g.from * (1 - k) + (m.low ? -.02 * k : 0) + sin(k * PI) * g.high; if (t >= 1) { m.go = null; m.y = m.low ? -.02 : 0; const s = this.white ? -1 : 1; if (g.long > .05) this.sound(m.low ? 'take' : 'piece', m.x * s, m.z * s, m.low ? .4 : .7); } }
      if (m.lies && m.fall < 1) { busy = true; m.fall = min(1, m.fall + dt * 1.15); const t = max(0, m.fall - .3) / .7; m.tip = t < .55 ? (t / .55) ** 2.4 * 1.42 : 1.42 - .1 * abs(sin((t - .55) / .45 * PI * 2)) * (1 - t); if (t >= .55 && !m.hit) { m.hit = true; this.sound('take', m.x, m.z, .9); } } else if (!m.lies) m.hit = false; }
    if (!busy) return false; for (const l of Object.values(this.kinds)) l.clear(); for (const m of all) this.kinds[m.k].put(m.x + (m.tip ? sin(m.tip) * .03 : 0), m.y + (m.tip ? sin(m.tip) * FOOT * .82 : 0), m.z, m.tip ? 0 : m.turn, 1, 0, -m.tip); for (const l of Object.values(this.kinds)) l.done(); return true;
  }
}
// The names of rows and columns, burnt into the frame, to be read from both chairs.
function letters(top) {
  const W = 1024, S = CELL * 8 + .1, cv = document.createElement('canvas'), c = cv.getContext('2d'), px = v => (v / S + .5) * W; cv.width = cv.height = W; c.font = '700 30px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e6bd72'; for (let i = 0; i < 8; i++) for (const s of [1, -1]) { const v = (i - 3.5) * CELL, e = S / 2 - .026; for (const [t, x, z] of [[ROW[i], v, e * s], [String(8 - i), -e * s, v]]) { c.save(); c.translate(px(x), px(z)); if (s < 0) c.rotate(PI); c.fillText(t, 0, 0); c.restore(); } }
  const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; const m = new T.Mesh(new T.PlaneGeometry(S, S).rotateX(-PI / 2), new T.MeshStandardMaterial({ map: t, transparent: true, roughness: .5, metalness: .4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.position.y = .0019; m.matrixAutoUpdate = true; m.receiveShadow = true; top.add(m); m.dispose = () => { t.dispose(); m.material.dispose(); m.geometry.dispose(); }; return m;
}

/* ---- Noughts and crosses: crosses of lacquered wood, rings that were turned ---- */
const C3 = .28, UP3 = .616;
export class Three extends Table {
  constructor(w, at, mat) {
    super(w, 'ttt', at, mat); this.face = UP3; this.half = [.5, .5]; this.top.position.y = UP3; this.men = new Array(9).fill(null); this.b = ''; this.stirred = true; const n = w.level > 2 ? 48 : 28;
    const arm = s => put(turned([[0, -.098], [.008, -.0965], ...flow([[.0165, -.09], [.0215, -.066], [.0172, -.03], [.0165, 0], [.0172, .03], [.0215, .066], [.0165, .09]], 26), [.008, .0965], [0, .098]], n >> 1), 0, .0215, 0, PI / 2, s * PI / 4);
    const band = (s, z) => put(new T.TorusGeometry(.0208, .0021, 8, 22), sin(s * PI / 4) * z, .0215, cos(s * PI / 4) * z, 0, s * PI / 4); const x = join([...[-1, 1].map(s => made('paint', MARK[0], arm(s), { by: 'sides', wear: .16 })), ...[-1, 1].flatMap(s => [-.066, .066].map(z => made('brass', BRASS, band(s, z), { by: 'sides' }))), made('brass', BRASS, turned([[0, .034], [.0155, .034], ...bead(.0155, .034, .0445, .003, 6), ...flow([[.0135, .0455], [.007, .049], [0, .05]], 6)], 26), { by: 'sides' })]);
    const o = join([made('paint', MARK[1], put(new T.TorusGeometry(.0725, .0215, 20, n), 0, .0215, 0, PI / 2), { by: 'sides', wear: .16 }), made('brass', BRASS, put(new T.TorusGeometry(.0725, .0026, 8, n), 0, .0425, 0, PI / 2), { by: 'sides' }), ...[0, 1, 2, 3].map(i => made('brass', BRASS, put(new T.TorusGeometry(.0222, .0021, 8, 22), sin(i * PI / 2) * .0725, .0215, cos(i * PI / 2) * .0725, 0, i * PI / 2 + PI / 2), { by: 'sides' }))]);
    this.kinds = [this.lot(x, 5), this.lot(o, 5)]; this.cur = this.lot(glow(frame(C3 - .03, .006), '#fff0cc', .4), 1, false); this.won = this.lot(glow(frame(C3 - .03, .009), '#ffd884', .7), 3, false);
  }
  at(i) { return [(i % 3 - 1) * C3, (floor(i / 3) - 1) * C3]; }
  pick(ray) { const [x, z] = ray.on(UP3), c = floor(x / C3 + 1.5), r = floor(z / C3 + 1.5); return c < 0 || c > 2 || r < 0 || r > 2 ? -1 : r * 3 + c; }
  show(g) { const quiet = !this.b; [...g.b].forEach((c, i) => { const m = this.men[i], k = c === '.' ? -1 : +c; if ((m && !m.off ? m.k : -1) === k) return; this.stirred = true; if (k < 0) { if (m) { m.off = quiet ? 1 : .001; m.wait = i * .03; } } else this.men[i] = { k, y: quiet ? 0 : .22, v: 0, hop: 0, spin: k ? 0 : (i % 2) * PI / 2, off: 0 }; }); this.b = g.b; this.line = g.over?.line || null; this.t = 0; if (this.line) this.stirred = true; }
  mark({ over = -1 }) { this.cur.clear(); if (over >= 0) { const [x, z] = this.at(over); this.cur.put(x, .0004, z); } this.cur.done(); this.won.clear(); for (const i of this.line || []) { const [x, z] = this.at(i); this.won.put(x, .0004, z); } this.won.done(); }
  tick(dt) {
    let busy = this.stirred || !!this.line; this.stirred = false; this.t = (this.t || 0) + dt; this.men.forEach((m, i) => { if (!m) return; if (m.y > 0 || m.v) { busy = true; m.v -= 7 * dt; m.y += m.v * dt; if (m.y <= 0) { m.y = 0; const [x, z] = this.at(i); if (m.hop < 2) this.sound('piece', x, z, m.hop ? .3 : .9); m.v = m.hop++ < 1 ? -m.v * .24 : 0; } } if (m.off) { busy = true; if ((m.wait -= dt) < 0) m.off += dt * 4; if (m.off >= 1) this.men[i] = null; } }); if (!busy) return false;
    for (const l of this.kinds) l.clear(); this.men.forEach((m, i) => { if (!m) return; const [x, z] = this.at(i), n = this.line ? this.line.indexOf(i) : -1, up = n < 0 || this.w.view.calm ? 0 : max(0, sin(this.t * 5 - n * .7)) * .05 * max(0, 1 - max(0, this.t - 3.2)); this.kinds[m.k].put(x, m.y + up + m.off * .1, z, m.spin + m.off * 2, 1 - m.off * .98); }); for (const l of this.kinds) l.done(); return true;
  }
}

/* ---- Four in a row: little records that fall into the frame ---- */
const CX = .114, CY = .108, LOW4 = .61 + CY / 2, TOP4 = 1.29, R4 = .0512;
export class Four extends Table {
  constructor(w, at, mat) {
    super(w, 'four', at, mat); this.face = .92; this.half = [.45, .42]; this.men = new Array(42).fill(null); this.out = []; this.b = ''; this.stirred = true; const n = w.level > 2 ? 48 : 30;
    const rec = c => { const side = [[0, .0112], [.0125, .0112], [.0132, .0098], [.019, .0098], ...[0, 1, 2, 3, 4].flatMap(i => [[.0205 + i * .0048, .0098], [.0215 + i * .0048, .0086], [.0232 + i * .0048, .0086], [.0242 + i * .0048, .0098]]), [.0462, .0098], ...bead(.0468, .0118, .0118, 0, 1)], prof = [...side.slice(0, -2).map(([r, y]) => [r, -y]), [.0468, -.0115], ...bead(R4 - .0035, -.0125, .0125, .0036, 8), [.0468, .0115], ...side.slice(0, -2).reverse()]; return join([made('paint', c, put(turned(prof, n), 0, 0, 0, PI / 2), { by: 'sides', wear: .1 }), ...[-1, 1].map(s => made('paper', '#f6e6c4', put(turned([[0, .0116], [.0112, .0116], [.0114, .0108]].reverse(), 26), 0, 0, 0, s * PI / 2), { by: 'sides' })), ...[-1, 1].map(s => made('brass', BRASS, put(turned([[.0032, .0112], ...bead(.003, .0112, .0132, .0006, 4), [0, .0138]], 14), 0, 0, 0, s * PI / 2), { by: 'sides' }))]); };
    this.kinds = SIGN.map(c => this.lot(rec(c), 24)); this.ghost = this.kinds.length; const hoop = (r, t, c, k) => glow(join([-.0395, .0395].map(z => made('brass', c, new T.TorusGeometry(r, t, 10, 40).translate(0, 0, z), { by: 'sides' }))), c, k); this.cur = this.lot(hoop(.0455, .0024, '#fff0cc', .45), 1, false); this.won = this.lot(hoop(.047, .0042, '#ffd884', .75), 7, false); this.top.visible = true;
  }
  at(i) { return [(i % 7 - 3) * CX, 0]; }
  high(i) { return LOW4 + (5 - floor(i / 7)) * CY; }
  pick(ray) { const { o, v } = ray, k = -o.z / v.z; if (!(k > 0)) return -1; const x = o.x + v.x * k, y = o.y + v.y * k, c = floor(x / CX + 3.5); return c < 0 || c > 6 || y < .5 || y > 1.62 ? -1 : c; }
  low(c) { for (let r = 5; r >= 0; r--) if ((this.b[r * 7 + c] || '.') === '.') return r * 7 + c; return -1; }
  show(g) {
    const quiet = !this.b, empty = !/[01]/.test(g.b); [...g.b].forEach((c, i) => { const m = this.men[i], k = c === '.' ? -1 : +c; if ((m ? m.k : -1) === k) return; this.stirred = true; if (k < 0) { this.men[i] = null; if (m && !quiet && empty) { m.v = -.2 - (i * 5 % 7) * .06; m.x = this.at(i)[0]; this.out.push(m); } } else this.men[i] = { k, y: quiet ? this.high(i) : TOP4 + .07, v: 0, hop: 0, turn: (i * 7 % 10) * .1 }; }); this.b = g.b; this.line = g.over?.line || null; this.t = 0; if (this.line) this.stirred = true;       // a new game: the bottom opens
  }
  mark({ over = -1, turn = 0 }) { const i = over < 0 ? -1 : this.low(over); this.hang = i < 0 ? null : { x: this.at(i)[0], k: turn }; this.stirred = true; this.cur.clear(); if (i >= 0) this.cur.put(this.at(i)[0], this.high(i), 0); this.cur.done(); }
  tick(dt) {
    dt = min(dt, .05); let busy = this.stirred || !!this.line || !!this.hang; this.stirred = false; this.t = (this.t || 0) + dt; this.men.forEach((m, i) => { if (!m) return; const to = this.high(i); if (m.y > to || m.v) { busy = true; m.v -= 8.5 * dt; m.y += m.v * dt; m.turn += dt * 2 * (m.y > to ? 1 : 0); if (m.y <= to) { m.y = to; if (m.v < -.3) this.sound('disc', this.at(i)[0], 0, m.hop ? .35 : 1); m.v = m.v < -.35 && m.hop++ < 2 ? -m.v * .28 : 0; } } });
    if (this.out.length) { busy = true; for (const m of this.out) { m.v -= 8.5 * dt; m.y += m.v * dt; if (m.y < .13 && m.v < 0) { m.y = .13; m.v *= -.3; m.z = m.z || (m.k ? .5 : -.5); if (m.t == null) { m.t = 0; this.sound('disc', m.x, 0, .5); } } if (m.t != null) m.t += dt * 1.6; } this.out = this.out.filter(m => !(m.t >= 1)); }
    if (!busy) return false; for (const l of this.kinds) l.clear(); this.men.forEach((m, i) => { if (m) this.kinds[m.k].put(this.at(i)[0], m.y, 0, 0, 1, 0, m.turn); }); for (const m of this.out) this.kinds[m.k].put(m.x, m.y, (m.t || 0) * m.z, 0, 1 - (m.t || 0) ** 3 * .98, (m.t || 0) * 6 * Math.sign(m.z || 1), m.turn); if (this.hang) this.kinds[this.hang.k].put(this.hang.x, TOP4 + .075 + (this.w.view.calm ? 0 : sin(this.t * 3) * .006), 0, 0, 1, 0, this.t * .6); for (const l of this.kinds) l.done();
    this.won.clear(); (this.line || []).forEach((i, n) => { const s = 1 + (this.w.view.calm ? 0 : .05 * sin(this.t * 6 - n * .8)); this.won.put(this.at(i)[0], this.high(i), 0, 0, s); }); this.won.done(); return true;
  }
}
