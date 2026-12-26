/* Axdio — The planet: the rules of the four games, the same as the server's (server.py, game_move). They show my own move at
   once, before the server has said yes; they let somebody play without a party; and the opponent (mind.js) thinks with them.
     fresh(kind, g)       a new game at a table, as the server shows one: { u, score, turn, first, over, n, moves, b ... }
     move(kind, g, d)     the game after a move, or null when it isn't allowed. d as it's sent: { i }, { c }, { m } or a shot
   Chess: a position is { b: 64 numbers (white 1-6 = p n b r q k, black below 0), w: is it White's move, c: who may still
   castle (1 K, 2 Q, 4 k, 8 q), e: the square a pawn has just jumped over, or -1 }. A move is from | to << 6 | piece << 12. */
import { run, free, kindOf, PL } from '/web/app/planet/play/tables/balls.js';
const { abs, floor } = Math, ABC = '.pnbrqk', ROW = 'abcdefgh', START = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const swap = (b, i, c) => b.slice(0, i) + c + b.slice(i + 1);
export function four(b, i) { const r = floor(i / 7), c = i % 7, me = b[i]; for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) { const line = [i]; for (const s of [1, -1]) { let y = r + dr * s, x = c + dc * s; while (y >= 0 && y < 6 && x >= 0 && x < 7 && b[y * 7 + x] === me) { line.push(y * 7 + x); y += dr * s; x += dc * s; } } if (line.length > 3) return line.sort((p, q) => p - q); } return null; }

/* ---- Chess ---- */
export const square = s => (8 - +s[1]) * 8 + ROW.indexOf(s[0]), named = i => ROW[i % 8] + (8 - floor(i / 8)), written = m => named(m & 63) + named(m >> 6 & 63) + (m >> 12 ? ABC[m >> 12] : '');
export const read = s => Int8Array.from(s, k => { const n = ABC.indexOf(k.toLowerCase()); return k === k.toLowerCase() ? -n : n; }), show = b => Array.from(b, n => (n > 0 ? ABC[n].toUpperCase() : ABC[-n])).join('');
const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]], ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]], BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
// From each square: the ways a rook and a bishop go (as lists of squares), and where a knight and a king get to.
const rays = dirs => Array.from({ length: 64 }, (_, i) => dirs.map(([dr, dc]) => { const l = []; for (let r = (i >> 3) + dr, c = (i & 7) + dc; r >= 0 && r < 8 && c >= 0 && c < 8; r += dr, c += dc) l.push(r * 8 + c); return l; }).filter(l => l.length)), one = dirs => rays(dirs).map(l => l.map(x => x[0])), RR = rays(ROOK), BB = rays(BISHOP), NN = one(KNIGHT), KK = one([...ROOK, ...BISHOP]), GONE = new Uint8Array(64); GONE[60] = 3; GONE[63] = 1; GONE[56] = 2; GONE[4] = 12; GONE[7] = 4; GONE[0] = 8;
export function hit(b, i, white) {                                                                            // does White (or Black) attack a square?
  const s = white ? 1 : -1, c = i & 7, p = i + 8 * s; if (p >= 0 && p < 64 && (c && b[p - 1] === s || c < 7 && b[p + 1] === s)) return true; for (const z of NN[i]) if (b[z] === 2 * s) return true; for (const z of KK[i]) if (b[z] === 6 * s) return true;
  for (const l of RR[i]) for (const z of l) { const q = b[z] * s; if (!q) continue; if (q === 4 || q === 5) return true; break; } for (const l of BB[i]) for (const z of l) { const q = b[z] * s; if (!q) continue; if (q === 3 || q === 5) return true; break; } return false;
}
// All moves, also those that leave the king to be taken. some: only those that take something or make a queen.
export function ways(p, some = false, out = []) {
  const { b, w, e } = p, s = w ? 1 : -1; for (let a = 0; a < 64; a++) {
    const k = b[a] * s; if (k <= 0) continue; if (k === 1) { const z = a - 8 * s, last = z < 8 || z > 55, c = a & 7, go = to => { if (last) { out.push(a | to << 6 | 5 << 12); if (!some) out.push(a | to << 6 | 4 << 12, a | to << 6 | 3 << 12, a | to << 6 | 2 << 12); } else out.push(a | to << 6); }; if (!b[z] && (!some || last)) { go(z); if ((w ? a > 47 : a < 16) && !b[z - 8 * s]) out.push(a | (z - 8 * s) << 6); } if (c && (b[z - 1] * s < 0 || z - 1 === e)) go(z - 1); if (c < 7 && (b[z + 1] * s < 0 || z + 1 === e)) go(z + 1); continue; }
    if (k === 2 || k === 6) { for (const z of k === 2 ? NN[a] : KK[a]) if (some ? b[z] * s < 0 : b[z] * s <= 0) out.push(a | z << 6); } if (k > 3 && k < 6) for (const l of RR[a]) for (const z of l) { const q = b[z] * s; if (q > 0) break; if (q || !some) out.push(a | z << 6); if (q) break; } if (k === 3 || k === 5) for (const l of BB[a]) for (const z of l) { const q = b[z] * s; if (q > 0) break; if (q || !some) out.push(a | z << 6); if (q) break; }
    if (k === 6 && !some && a === (w ? 60 : 4)) { const c = w ? p.c : p.c >> 2; if (c & 3 && !hit(b, a, !w)) { if (c & 1 && !b[a + 1] && !b[a + 2] && !hit(b, a + 1, !w)) out.push(a | a + 2 << 6); if (c & 2 && !b[a - 1] && !b[a - 2] && !b[a - 3] && !hit(b, a - 1, !w)) out.push(a | a - 2 << 6); } }
  } return out;
}
export function after(p, m) { const a = m & 63, z = m >> 6 & 63, b = p.b.slice(), k = b[a], s = p.w ? 1 : -1; b[a] = 0; b[z] = m >> 12 ? (m >> 12) * s : k; if (k === s && z === p.e) b[z + 8 * s] = 0; if (k === 6 * s && abs(z - a) === 2) { const r = z > a ? a + 3 : a - 4; b[(a + z) / 2] = b[r]; b[r] = 0; } return { b, w: !p.w, c: p.c & ~(GONE[a] | GONE[z]), e: k === s && abs(z - a) === 16 ? (a + z) / 2 : -1 }; }
export const safe = p => !hit(p.b, p.b.indexOf(p.w ? -6 : 6), p.w);                                             // whoever has just moved may have moved like that
export const legal = p => ways(p).filter(m => safe(after(p, m)));
// The position of a game as the server shows it. It doesn't tell who may still castle: whoever stands at home may.
export function position(g) { if (g.pos) return g.pos; const b = read(g.b), w = g.turn === g.white, k = i => b[i], c = (k(60) === 6 ? (k(63) === 4 ? 1 : 0) | (k(56) === 4 ? 2 : 0) : 0) | (k(4) === -6 ? (k(7) === -4 ? 4 : 0) | (k(0) === -4 ? 8 : 0) : 0), l = g.last; return { b, w, c, e: l && abs(k(l[1])) === 1 && abs(l[0] - l[1]) === 16 ? (l[0] + l[1]) / 2 : -1 }; }
const barely = b => { const l = []; b.forEach((n, i) => { if (n && abs(n) < 6) l.push([abs(n), (i >> 3) + i & 1]); }); return !l.length || l.length === 1 && (l[0][0] === 2 || l[0][0] === 3) || l.every(q => q[0] === 3 && q[1] === l[0][1]); };

/* ---- Pool ---- */
export function rack() {
  const mix = l => { for (let i = l.length; i-- > 1;) { const j = floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }, D = .064 * 1.004; let a = mix([1, 2, 3, 4, 5, 6, 7]), z = mix([9, 10, 11, 12, 13, 14, 15]); if (Math.random() < .5) [a, z] = [z, a]; const o = new Array(15).fill(0); o[4] = 8; o[10] = a.pop(); o[14] = z.pop(); const rest = mix([...a, ...z]), out = [[0, -.7, 0]]; let i = 0;
  for (let r = 0; r < 5; r++) for (let k = 0; k <= r; k++, i++) out.push([o[i] || rest.pop(), .56 + r * D * .8660254, (k - r / 2) * D]); return out;
}
// What a shot means (server.py, pool_judge). r: what run() gave; g changes.
export function judge(g, side, r) {
  const broke = g.brk, mine = g.grp[side], left = g.b.filter(q => mine && kindOf(q[0]) === mine).length; let foul = ''; const { first, potted } = r;
  if (potted.includes(0)) foul = 'The cue ball went in'; else if (first == null) foul = 'No ball was hit'; else if (!broke && mine && kindOf(first) !== mine && !(first === 8 && !left)) foul = left ? 'The wrong ball was hit first' : 'The 8 has to come first'; else if (!broke && !mine && first === 8) foul = 'The 8 was hit first'; else if (!broke && !potted.length && !r.cushion) foul = 'No ball reached a cushion';
  g.brk = false; if (potted.includes(8) && !broke) { const won = !foul && !!mine && !left; g.over = { w: won ? side : 1 - side, why: won ? 'The 8 is in' : foul ? `${foul}, with the 8` : 'The 8 went in too early' }; return g; }
  if (!broke && !mine && !foul) { const n = potted.find(x => kindOf(x)); if (n) { g.grp[side] = kindOf(n); g.grp[1 - side] = kindOf(n) === 'solid' ? 'stripe' : 'solid'; } } const own = g.grp[side]; if (foul || !potted.some(n => kindOf(n) && (!own || kindOf(n) === own))) g.turn = 1 - side; g.hand = foul ? 1 : 0; g.foul = foul; return g;
}

/* ---- All of them ---- */
export function fresh(kind, g = {}) {
  const first = g.first == null ? 0 : 1 - g.first, o = { u: g.u || [null, null], score: g.score || [0, 0], turn: first, first, over: null, n: (g.n || 0) + 1, moves: 0 };
  if (kind === 'ttt') o.b = '.'.repeat(9); else if (kind === 'four') { o.b = '.'.repeat(42); o.last = null; } else if (kind === 'chess') { o.pos = { b: read(START), w: true, c: 15, e: -1 }; Object.assign(o, { b: START, white: first, last: null, check: false, half: 0, seen: {}, legal: legal(o.pos).map(written) }); } else Object.assign(o, { b: rack(), brk: true, hand: 2, grp: ['', ''], foul: '', shot: null }); return o;
}
export function move(kind, was, d) {
  if (was.over) return null; const g = { ...was, moves: was.moves + 1, score: [...was.score] }, side = g.turn, done = (w, why, more) => { g.over = { w, why, ...more }; };
  if (kind === 'ttt') { if (g.b[d.i] !== '.') return null; g.b = swap(g.b, d.i, side); const l = LINES.find(x => x.every(i => g.b[i] === String(side))); if (l) done(side, 'Three in a row', { line: l }); else if (!g.b.includes('.')) done(-1, 'Nobody has three in a row'); g.turn = 1 - side; }
  else if (kind === 'four') { let i = -1; for (let r = 5; r >= 0; r--) if (g.b[r * 7 + d.c] === '.') { i = r * 7 + d.c; break; } if (i < 0) return null; g.b = swap(g.b, i, side); g.last = i; const l = four(g.b, i); if (l) done(side, 'Four in a row', { line: l }); else if (!g.b.includes('.')) done(-1, 'The board is full'); g.turn = 1 - side; }
  else if (kind === 'chess') {
    if (!g.legal.includes(d.m)) return null; const p = position(was), a = square(d.m), z = square(d.m.slice(2)), quiet = abs(p.b[a]) !== 1 && !p.b[z], q = after(p, a | z << 6 | (d.m[4] ? ABC.indexOf(d.m[4]) : 0) << 12), all = legal(q), key = show(q.b) + q.w + q.c + q.e; g.b = show(q.b); if (was.pos) g.pos = q; g.last = [a, z]; g.turn = 1 - side; g.check = hit(q.b, q.b.indexOf(q.w ? 6 : -6), !q.w); g.legal = all.map(written); g.half = quiet ? (was.half || 0) + 1 : 0; g.seen = quiet ? { ...was.seen } : {}; g.seen[key] = (g.seen[key] || 0) + 1;
    if (!all.length) done(g.check ? side : -1, g.check ? 'Checkmate' : 'Stalemate'); else if (barely(q.b)) done(-1, 'Neither side can win'); else if (g.half > 99) done(-1, '50 moves without a capture'); else if (g.seen[key] > 2) done(-1, 'The same position three times'); if (g.over) g.legal = [];
  } else {
    let b = g.b.map(q => [...q]); if (g.hand) { b = b.filter(q => q[0]); if (!free(b, d.x, d.y)) return null; b.unshift([0, d.x, d.y]); } const r = run(b, d.dx, d.dy, d.p, d.sx, d.sy), broke = g.brk; g.grp = [...g.grp]; judge(g, side, r); g.shot = { n: (was.shot?.n || 0) + 1, by: side, b, dx: d.dx, dy: d.dy, p: d.p, sx: d.sx, sy: d.sy, in: r.potted }; const l = r.balls.map(q => [...q]);
    if (broke && r.potted.includes(8)) { let x = PL / 2; while (!free(l, x, 0)) x -= .016; l.push([8, x, 0]); } if (r.potted.includes(0)) l.unshift([0, -.7, 0]); if (g.hand && !free(l.slice(1), l[0][1], l[0][2])) out: for (let x = -50; x < 51; x++) for (let y = -24; y < 25; y++) if (free(l.slice(1), x / 50, y / 50)) { l[0] = [0, x / 50, y / 50]; break out; } g.b = l;
  }
  if (g.over && g.over.w >= 0) g.score[g.over.w]++; return g;
}
