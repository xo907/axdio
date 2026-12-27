/* Axdio — The planet: the tables: chess, noughts and crosses and four in a row in the games garden, pool in The Pocket. One
   sits down at a free side; everybody else sees the game go on. Alone one plays against Tick, a metronome (mind.js), or for
   both sides. The server keeps the games (server.py, party_game); without a party they're only here (tables/rules.js). */
import * as T from '/web/app/planet/lib/three.js';
import { V3, toward, dist, clamp } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { stuff } from '/web/app/planet/core/stuff.js';
import { Chess, Three, Four, SIGN } from '/web/app/planet/play/tables/boards.js';
import { Pool } from '/web/app/planet/play/tables/pool.js';
import { Tick } from '/web/app/planet/play/tables/tick.js';
import { Screen } from '/web/app/planet/play/tables/screen.js';
import { fresh, move, square } from '/web/app/planet/play/tables/rules.js';
import { lay, kindOf } from '/web/app/planet/play/tables/balls.js';
const { PI, abs, min, max, hypot, atan2, sin, cos, tan, sign, exp } = Math, KINDS = { chess: ['town-lanes', .8, 'Play chess'], ttt: ['town-lanes', .8, 'Play tic-tac-toe'], four: ['town-lanes', 1, 'Play four in a row'], pool: ['town-shops', .9, 'Play pool'] }, STILL = { x: 0, y: 0, run: false }, MINE = new Set(['ride', 'throw', 'sit', 'wardrobe', 'angel', 'rocket', 'sparkler', 'emote', 'wheel', 'photo', 'tap', 'aim', 'far', 'use']), _p = new V3(), _t = new V3(), _u = new V3(), _q = new T.Quaternion();
export class Tables {
  constructor(w) { this.key = 'tables'; this.w = w; this.t = {}; this.g = {}; this.ahead = {}; this.wait = 0; this.at = null; this.side = -1; this.calls = new Map(); this.n = 0; this.live = {}; }
  open(w) {
    this.mat = stuff(); (this.mat.defines ||= {}).AX_ALIVE = 1; this.off = [w.on('party', v => this.hear(v))].filter(f => typeof f === 'function'); for (const k in KINDS) w.uses[k] = () => this.enter(k); const kept = w.save?.get?.('tables', {}); this.level = kept?.level ?? 2;
    this.owner = { tell: (n, x) => this.tell(n, x), move: (dt, i) => this.steer(dt, i), leave: () => this.leave(), ask: () => null }; this.hear(w.ax.Party?.v); this.hover();
  }
  hover() { const c = this.w.canvas || this.w.e.r.domElement, f = e => { if (this.at && e.pointerType === 'mouse') this.mouse = [e.clientX, e.clientY]; }; c.addEventListener('pointermove', f); this.off.push(() => c.removeEventListener('pointermove', f)); }
  shut() { if (this.at) this.leave(); for (const f of this.off) f(); for (const k in this.t) this.drop(k); this.worker?.terminate(); this.tick?.dispose(); this.mat.dispose(); }
  get user() { return this.w.user; }
  get api() { return this.w.ax?.api && this.w.ax.Party?.v?.id ? this.w.ax.api : null; }
  // Seated on a chair of a table: then playing is what one can do there.
  ask(w) { if (this.at || w.busy) return null; const id = w.seat?.id; if (!id) return null; for (const k in this.t) if (this.t[k].chairs?.some(c => c.id === id)) return { key: 'table ' + k, say: KINDS[k][2], do: () => this.enter(k), rank: -2 }; return null; }
  seat() { return null; }
  heard(kind, x, user) { if (kind !== 'cue' || !x || user === this.user || !this.g.pool?.u.includes(user)) return; const [a, p, X, Y] = [x.a, x.p, x.x, x.y].map(Number); if ([a, p].every(Number.isFinite)) this.live.pool = { a, p: clamp(p), x: Number.isFinite(X) ? X : null, y: Number.isFinite(Y) ? Y : null, till: this.w.time + 6 }; }

  /* ---- The worker: carves the men, and thinks for Tick ---- */
  work(what, more) {
    if (!this.worker) { this.worker = new Worker('/web/app/planet/play/tables/work.js', { type: 'module' }); this.worker.onmessage = ({ data: d }) => { const c = this.calls.get(d.id); this.calls.delete(d.id); if (c) d.bad ? c[1](new Error(d.bad)) : c[0](d.r); }; this.worker.onerror = e => { for (const c of this.calls.values()) c[1](new Error(e.message || 'worker')); this.calls.clear(); this.worker = null; }; }
    return new Promise((ok, no) => { const id = ++this.n; this.calls.set(id, [ok, no]); this.worker.postMessage({ id, what, ...more }); });
  }
  shapes() { return this.carved ||= this.work('men', { n: [0, 18, 26, 36, 48][this.w.level] || 26, c: .0975 }).then(r => { for (const k in r) { const g = new T.BufferGeometry(), { i, a } = r[k]; for (const n in a) g.setAttribute(n, new T.BufferAttribute(...a[n])); if (i) g.setIndex(new T.BufferAttribute(i, 1)); r[k] = g; } return r; }).catch(e => { this.carved = null; throw e; }); }

  /* ---- Tables come and go with their places ---- */
  look() {
    const w = this.w, all = w.places?.all; if (!all) return; for (const k in KINDS) {
      const a = all[KINDS[k][0]], s = a?.state === 2 && a.spots.find(x => x.id === k), far = s ? dist(s.d, w.walk.d) : 1e9, t = this.t[k]; if (t) { if (!s || far > 110) { if (this.at !== k) this.drop(k); } else t.group.visible = far < 60 || this.at === k; continue; } if (!s || far > 85 || this.making?.has(k)) continue;
      let at; if (k === 'pool') { const m = a.marks.pooltable; at = { d: m.d, f: m.f, h: s.h - KINDS[k][1] }; } else { const seats = [...a.seats].sort((x, y) => dist(x.d, s.d) - dist(y.d, s.d)).slice(0, 2).sort((x, y) => (x.id < y.id ? -1 : 1)); at = { d: s.d, f: toward(s.d, seats[0].d), h: s.h - KINDS[k][1], seats }; }
      const put = t => { t.chairs = at.seats || null; t.spot = s; this.t[k] = t; this.g[k] ||= { ...fresh(k), guess: !!this.api }; t.show(this.g[k]); if (k === 'pool') { t.ended = () => this.ended(k); t.potted = (n, x, y) => { if (n) w.fx.burst(t.real(x, t.face + .05, y, _p), 7, ['#fff1c9'], .6, .5, 'dot'); }; } this.paint(); };
      if (k !== 'chess') put(new { ttt: Three, four: Four, pool: Pool }[k](w, at, this.mat)); else { (this.making ||= new Set()).add(k); this.shapes().then(r => { if (w.alive !== false && a.state === 2) put(new Chess(w, at, this.mat, Object.fromEntries(Object.entries(r).map(([n, g]) => [n, g.clone()])))); }).catch(e => { console.error('planet: chessmen', e); this.no = (this.no || 0) + 1; }).finally(() => { if ((this.no || 0) < 3) this.making.delete(k); }); }
    }
  }
  drop(k) { const t = this.t[k]; if (!t) return; if (this.tick?.table === t) { this.tick.g.removeFromParent(); this.tick.on = false; this.tick.table = null; } t.dispose(); delete this.t[k]; }

  /* ---- The games ---- */
  // What the party says about the tables.
  hear(v) {
    if (!v?.games) return; const all = { ...v.games, ...v.games_more }; for (const k in KINDS) { const g = all[k]; if (!g) continue; const a = this.ahead[k]; if (a) { if (g.n === a.n && g.moves < a.moves && performance.now() - a.at < 5000) { this.g[k] = { ...this.g[k], u: g.u }; continue; } delete this.ahead[k]; } this.accept(k, g); }
    if (this.at && this.side >= 0) { const i = this.g[this.at].u.indexOf(this.user); if (i < 0 && !this.joining) this.out('You got up from the table'); else if (i >= 0) this.side = i; }
    const o = this.at && this.side >= 0 ? this.g[this.at].u[1 - this.side] || null : null; if (this.at && o !== (this.vs || null)) { if (o) this.w.hud?.toast(`${this.w.name(o)} sat down to play`); else this.w.hud?.toast(`${this.w.name(this.vs)} got up${this.level ? '. Tick plays on' : ''}`); } this.vs = o; this.paint();
  }
  accept(k, g) {
    const was = this.g[k]; this.g[k] = g; const t = this.t[k]; if (!t) return; if (was && !was.guess && was.n === g.n && was.moves === g.moves && !!was.over === !!g.over) return; if (was?.guess && k === 'pool') t.seen = -1; this.sel = -1; this.pick = null; if (k === this.at && g.moves < (was?.moves ?? 0)) this.sound('shuffle', .6); if (k === 'pool') { if (this.at === k) t.aim.on = false; } t.show(g);
    if (g.over && was && !was.over && !(k === 'pool' && t.film)) this.cheer(k);
  }
  ended(k) { const g = this.g[k]; this.aimed = null; if (g?.over) this.cheer(k); this.paint(); }
  cheer(k) {
    const g = this.g[k], t = this.t[k], w = g.over.w, mine = k === this.at && this.side >= 0; if (w < 0 && !mine) return; const p = t.real(0, t.face + .45, 0, new V3()); setTimeout(() => { if (!this.t[k] || this.w.alive === false) return; if (w >= 0 && (!mine || w === this.side || this.both)) { this.w.fx.burst(p, 60, ['#ffd166', '#ff8fa3', '#8fe3d0', '#c3aef0'], 2.6, 1.3, 'star'); this.w.sound.play('win', { at: p }); } else this.w.sound.play('lose', { at: p, vol: .6 }); }, k === 'chess' ? 900 : 350);
    if (mine && w === this.side) this.w.say('won', { game: k, over: this.alone ? this.level : null });
  }
  // Tells the server; without one the game is only here.
  async send(k, body, quiet) {
    const api = this.api; if (!api) { const g = this.g[k]; let q = g; if (body.op === 'join') q = { ...g, u: g.u.map((u, i) => (i === body.side ? this.user : u)) }; else if (body.op === 'leave') q = fresh(k, { ...g, u: [null, null], score: [0, 0] }); else if (body.op === 'new') q = fresh(k, g); if (q !== g) this.accept(k, q); this.paint(); return true; }
    try { const v = await api(`/api/party/${this.w.ax.Party.v.id}/game`, { t: k, ...body }); const P = this.w.ax.Party; if (P.v && v?.games) { P.v.games = v.games; P.v.games_more = v.games_more; this.hear(v); } return true; } catch (e) { delete this.ahead[k]; const now = performance.now(); this.rest = now + 4000; if (!quiet && now - (this.warned || -1e9) > 15000) { this.warned = now; this.w.hud?.toast(e?.message || "That didn't go through. Try again"); } this.hear(this.w.ax.Party.v); const t = this.t[k]; if (t && body.op === 'move') { if (k === 'pool') { t.film = null; t.seen = -1; } t.show(this.g[k]); } return false; }
  }
  // A move of mine, or of Tick's: shown at once, then told.
  play(k, d) {
    const g = this.g[k], q = move(k, g, d); if (!q) { this.sound('no', .5); return false; } this.sel = -1; this.pick = null; const body = { op: 'move', n: g.n, k: g.moves, ...d }, t = this.t[k]; q.at = performance.now(); if (this.api) { this.ahead[k] = q; } if (k === 'pool') { t.aim.on = false; const s = q.shot; t.g = q; t.seen = q.n * 1e4 + s.n; t.play(s, this.struck); this.struck = false; this.g[k] = q; this.sent = 0; } else this.accept(k, q); if (this.api) this.send(k, body); this.w.hud?.buzz?.(8); this.paint(); return true;
  }
  sound(n, vol = 1) { const t = this.t[this.at]; if (t) t.sound(n, 0, 0, vol); }

  /* ---- Sitting down and getting up ---- */
  async enter(k) {
    const w = this.w, t = this.t[k]; if (this.at || this.joining) return; if (!t) { w.hud?.toast('The table is being laid. One moment'); return; } const g = this.g[k], had = g.u.indexOf(this.user), on = w.seat && t.chairs ? t.chairs.findIndex(c => c.id === w.seat.id) : -1; let side = had >= 0 ? had : on >= 0 && !g.u[on] ? on : g.u.indexOf(null); if (had < 0 && on < 0 && side >= 0 && !g.u[1 - side] && t.chairs) side = dist(t.chairs[0].d, w.walk.d) <= dist(t.chairs[1].d, w.walk.d) ? 0 : 1;
    this.joining = true; const ok = side < 0 || await this.send(k, { op: 'join', side }); this.joining = false; if (!ok || w.alive === false || !this.t[k]) return; this.at = k; this.owe = null; this.side = side < 0 ? -1 : this.g[k].u.indexOf(this.user); this.vs = this.side >= 0 ? this.g[k].u[1 - this.side] || null : null; const chair = this.side >= 0 && t.chairs?.[this.side]; if (chair && w.seat?.id !== chair.id) { if (w.seat) w.stand(); if (!w.taken(chair)) w.sit(chair); }
    w.act?.(null); w.take(this.owner); w.hud?.mark('table', true); this.screen = new Screen(w.hud, (a, v) => this.does(a, v)); this.sel = -1; this.cur = -1; this.pick = null; this.yaw = this.tilt = 0; this.zoom = 1; this.low = false; this.aimed = null; this.mouse = null; this.ptr = null; this.nudge = 1; this.jumped = true; this.eye = null; w.view.lend((cam, dt) => this.film(cam, dt), .8); w.say('table', { game: k, side: this.side }); this.paint();
  }
  leave() { const k = this.at, side = this.side; if (!k) return; this.out(); if (side >= 0) { this.gone = performance.now(); this.send(k, { op: 'leave' }).then(ok => { if (!ok) this.owe = k; }); } }
  out(why) {
    const w = this.w, k = this.at, t = this.t[k]; this.at = null; this.side = -1; this.vs = null; if (k === 'chess') t?.letGo(); if (k === 'pool' && t) t.aim.on = false; t?.mark?.({}); w.view.give(); this.screen?.shut(); this.screen = null; w.hud?.mark('table', false); if (w.input.stick === STILL) w.input.stick = null; w.free(this.owner); if (w.seat) w.stand(); else if (k === 'pool' && t) w.solids.push?.(w.walk.d, w.walk.y); if (why) w.hud?.toast(why); this.thinks = 0; this.seen = null;
  }
  get alone() { return this.side >= 0 && !this.g[this.at].u[1 - this.side]; }
  get both() { return this.alone && !this.level; }
  get mine() { const g = this.g[this.at]; return !!g && this.side >= 0 && !g.over && (g.turn === this.side || this.both) && !(this.at === 'pool' && this.t.pool.film); }
  does(a, v) {
    const k = this.at; if (!k) return; if (a === 'leave') this.leave(); else if (a === 'new') this.send(k, { op: 'new' }); else if (a === 'resign') { if (this.sure && performance.now() - this.sure < 4000) { this.sure = 0; this.send(k, { op: 'resign' }); } else { this.sure = performance.now(); setTimeout(() => this.paint(), 4100); } } else if (a === 'level') { this.level = +v; this.w.save?.set?.('tables', { ...this.w.save.get('tables', {}), level: this.level }); this.thinks = 0; this.wait2 = .6; } else if (a === 'piece' && this.pick) { const m = this.pick + v; this.play('chess', { m }); } else if (a === 'view') { this.low = !this.low; this.eye = null; }
    if (k === 'pool' && this.aimed && this.mine) { if (a === 'power') { this.aimed.p = v; this.aimed.live = v > 0; } else if (a === 'strike') { if (this.aimed.p > .04) this.strike(); else this.aimed.p = .45; this.aimed && (this.aimed.live = false); } else if (a === 'spin') [this.aimed.sx, this.aimed.sy] = v; } this.paint();
  }

  /* ---- Mouse, fingers, keys, gamepad ---- */
  tell(n, x) {
    if (n === 'tap') { if (x.right) { this.sel = -1; this.pick = null; this.paint(); return true; } this.w.input.kind === 'touch' && (this.mouse = null); this.tap(x.x, x.y); return true; } if (n === 'use') { this.press(); return true; } if (n === 'far' || n === 'photo') { this.low = !this.low; this.eye = null; return true; } if (n === 'wheel') { if (this.at === 'pool' && this.g.pool.hand) { this.laying = !this.laying; this.paint(); } return true; } return MINE.has(n);
  }
  // The middle button of whatever one has in hand: chooses the square, or strikes.
  press() { if (this.pick) { this.does('piece', 'qrbn'[this.pickAt]); return; } if (!this.mine) { if (this.g[this.at]?.over && this.side >= 0) this.does('new'); return; } if (this.at === 'pool') { if (this.laying) { this.laying = false; this.paint(); } else this.strike(); } else if (this.cur >= 0) this.choose(this.cur); }
  tap(x, y) { const k = this.at, t = this.t[k], ray = t.ray(x, y); if (!this.mine) return; if (k === 'pool') { const p = t.pick(ray), a = this.aimed; if (a && !(a.x != null && hypot(p[0] - a.x, p[1] - a.y) < .05)) { const c = t.list[0]; a.a = atan2(p[1] - c.y, p[0] - c.x); if (this.w.input.kind === 'keys' && !this.low) this.fixed = !this.fixed; } return; } const i = t.pick(ray, j => this.to.includes(j)); this.cur = -1; if (i >= 0) this.choose(i); else { this.sel = -1; this.paint(); } }
  get to() { const g = this.g.chess; if (this.at !== 'chess' || this.sel < 0) return []; if (this.toOf !== g || this.toSel !== this.sel) { this.toOf = g; this.toSel = this.sel; this.toList = [...new Set(g.legal.filter(m => square(m) === this.sel).map(m => square(m.slice(2))))]; } return this.toList; }
  choose(i) {
    const k = this.at, g = this.g[k]; if (k === 'ttt') { this.play(k, { i }); return; } if (k === 'four') { this.play(k, { c: i }); return; } this.pick = null; if (this.sel >= 0 && this.to.includes(i)) { const l = g.legal.filter(m => square(m) === this.sel && square(m.slice(2)) === i); if (l.length > 1) { this.pick = l[0].slice(0, 4); this.pickAt = 0; this.paint(); } else this.play(k, { m: l[0] }); return; } const can = g.legal.some(m => square(m) === i); this.sel = can && this.sel !== i ? i : -1; if (can) this.sound('pick', .5); else if (g.b[i] !== '.' && g.check) this.sound('no', .4); this.paint();
  }
  steer(dt, i) {
    const k = this.at, t = this.t[k], g = this.g[k]; if (!t || !g) { this.leave(); return; } if (!i.stick) i.stick = STILL; const [lx, ly, z] = i.look(); let look = true, p = null; for (const q of i.live.values()) if (!q.walk) p = q; const mine = this.mine, two = i.live.size > 1; this.zoom = clamp(this.zoom * exp(z * .25), .72, 1.25);
    if (p && p !== this.ptr) { this.ptr = p; p.does = ''; if (mine && !two) { const ray = t.ray(p.x0, p.y0); if (k === 'chess') { const s = t.pick(ray); if (s >= 0 && g.legal.some(m => square(m) === s)) { p.does = 'man'; p.sq = s; } } else if (k === 'pool' && this.aimed) { const [x, y] = t.pick(ray), c = t.list[0]; p.does = g.hand && hypot(x - c.x, y - c.y) < (p.mouse ? .055 : .11) ? 'ball' : p.mouse && !this.low ? 'power' : 'turn'; p.a = this.aimed.a; } } }
    const q = this.ptr; if (q?.does && mine) { look = false; const gone = q !== p, moved = q.far > 8; if (two && !gone) q.does = ''; if (q.does === 'man' && moved) { const ray = t.ray(q.x, q.y), [x, z] = ray.on(t.face + .05), n = t.square(x, z); if (this.sel !== q.sq) { this.sel = q.sq; this.paint(); } if (!gone) { t.lift(q.sq, x, z); this.cur = this.to.includes(n) ? n : -1; } else { this.cur = -1; if (this.to.includes(n)) this.choose(n); t.letGo(); if (!this.pick) { this.sel = -1; } this.paint(); } }
      else if (q.does === 'ball' && moved && !gone) { const [x, y] = t.pick(t.ray(q.x, q.y)); this.putBall(x, y); } else if (q.does === 'turn' && !gone) this.aimed.a += this.low ? lx * -.35 : this.swing(t, q, lx, ly); else if (q.does === 'power' && moved) { const [x, y] = t.pick(t.ray(q.x, q.y)), [X, Y] = t.pick(t.ray(q.x0, q.y0)), a = this.aimed, back = -((x - X) * cos(a.a) + (y - Y) * sin(a.a)); if (!gone) { a.p = clamp(back / .42); a.live = true; } else { a.live = false; if (a.p > .04) this.strike(); else a.p = .45; } } if (gone) q.does = ''; }
    if (q !== p) this.ptr = null; if (look) { this.yaw = clamp(this.yaw - lx * .8, -.75, .75); this.tilt = clamp(this.tilt + ly * .7, -.4, .45); }
    // Arrows, stick or cross: from square to square; at the pool table they turn the cue.
    const x = i.x, y = i.y, any = abs(x) > .4 || abs(y) > .4, jump = i.jump && !this.jumped; this.jumped = i.jump; if (jump) this.press(); if (k === 'pool') { if (this.aimed && mine) { const a = this.aimed, fine = i.run ? .15 : 1; if (this.laying && g.hand) { if (x || y) { const s = this.stance(); this.putBall(a.x + (x * s.rx + y * s.fx) * dt * .5 * fine, a.y + (x * s.ry + y * s.fy) * dt * .5 * fine); } } else if (x || y) { this.fixed = true; this.held = min(1, (this.held || 0) + dt * .7); if (abs(x) > .2) a.a += x * (.04 + this.held * .9) * dt * fine; if (abs(y) > .3) a.p = clamp(a.p + y * dt * .6, .05, 1); } else this.held = 0; } }
    else if (any && mine) { this.mouse = null; if ((this.nudge -= dt) <= 0) { this.nudge = this.first ? .16 : .32; this.first = true; this.step(abs(x) >= abs(y) ? sign(x) : 0, abs(y) > abs(x) ? -sign(y) : 0); } } else { this.nudge = 0; this.first = false; }
    if (this.mouse && !p && mine) { const ray = t.ray(...this.mouse); if (k === 'pool') { if (this.aimed && !this.low && !this.fixed && !this.laying) { const [x, y] = t.pick(ray), c = t.list[0]; if (hypot(x - c.x, y - c.y) > .05 && abs(x) < 1.6 && abs(y) < 1.1) this.aimed.a = atan2(y - c.y, x - c.x); } } else this.cur = t.pick(ray, j => this.to.includes(j)); }
  }
  // A finger that goes round the cue ball turns the cue by a part of that, so one can be exact.
  swing(t, q, lx, ly) { if (!lx && !ly) return 0; const c = t.list[0], [x, y] = t.pick(t.ray(q.x, q.y)), b = atan2(y - c.y, x - c.x), was = q.b ?? b; q.b = b; let d = b - was; if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return clamp(d, -.2, .2) * .55; }
  step(x, y) { if (this.pick) { this.pickAt = (this.pickAt + (x || y) + 4) % 4; this.sound('step', .25); this.paint(); return; } const k = this.at, flip = k === 'chess' ? this.side !== this.g.chess.white : this.side === 1, s = flip && this.side >= 0 ? -1 : 1, n = k === 'chess' ? 8 : k === 'ttt' ? 3 : 7; let c = this.cur; if (c < 0) { this.cur = k === 'chess' ? this.g.chess.last?.[1] ?? 36 : k === 'ttt' ? 4 : 3; return; } const X = clamp(c % n + x * s, 0, n - 1), Y = k === 'four' ? 0 : clamp(Math.floor(c / n) + y * s, 0, n - 1); this.cur = Y * n + X; this.sound('step', .25); }
  putBall(x, y) { const p = lay(this.g.pool.b, x, y, this.g.pool.hand), a = this.aimed; if (p) { [a.x, a.y] = p; a.bad = false; } }
  strike() { const a = this.aimed, g = this.g.pool; if (!a || !this.mine || a.p < .03) return; const dx = cos(a.a), dy = sin(a.a); this.struck = true; this.play('pool', { dx, dy, p: max(.02, a.p), sx: a.sx, sy: a.sy, ...(g.hand ? { x: a.x, y: a.y } : {}) }); this.aimed = null; this.fixed = false; }
  // My turn at the pool table: the cue comes out, at the easiest ball or along the table.
  ready() {
    const g = this.g.pool, t = this.t.pool, c = g.b.find(q => q[0] === 0), a = { on: true, a: 0, p: .45, sx: 0, sy: 0, x: null, y: null, bad: false, far: false }; if (g.hand) { const p = lay(g.b, c[1], c[2], g.hand) || [-.7, 0]; [a.x, a.y] = p; } const X = a.x ?? c[1], Y = a.y ?? c[2], own = g.grp[g.turn]; let best = 9; for (const q of g.b) if (q[0] && (g.brk || !own || kindOf(q[0]) === own || !g.b.some(r => kindOf(r[0]) === own))) { const l = hypot(q[1] - X, q[2] - Y); if (l < best) { best = l; a.a = atan2(q[2] - Y, q[1] - X); } } if (g.brk) a.p = .9; this.aimed = t.aim = a; this.fixed = !this.mouse; this.laying = false;
  }

  /* ---- The camera: over the table from one's own side, as near as everything fits ---- */
  stance() { const o = this.st ||= {}; const s = this.side === 1 ? -1 : 1; if (innerHeight > innerWidth * 1.15) { o.fx = 1; o.fy = 0; o.rx = 0; o.ry = 1; } else { o.fx = 0; o.fy = -s; o.rx = s; o.ry = 0; } return o; }
  film(cam, dt) {
    const k = this.at, t = this.t[k]; if (!t) return; const tall = cam.aspect < .87, side = this.side === 1 ? -1 : 1; let x = 0, y, z, X = 0, Y, Z = 0, fit = null, fov = 0;
    if (k === 'pool') { const a = t.film ? null : t.aim, s = t.film?.s; if (this.low && (a?.on || s)) { const c = s ? s.b.find(q => q[0] === 0) : null, b = c || [0, t.list[0].x, t.list[0].y], n = s ? atan2(s.dy, s.dx) : a.a, d = .95 * this.zoom; x = b[1] - cos(n) * d; z = b[2] - sin(n) * d; y = t.face + .42 + this.tilt * .5; X = b[1] + cos(n) * .55; Z = b[2] + sin(n) * .55; Y = t.face; fov = tall ? 74 : 52; } else { const v = this.stance(), l = tall ? 1.95 : 1.28; x = -v.fx * l + v.fx * .02; z = -v.fy * l; y = 1.93; X = v.fx * (tall ? -.22 : 0); Z = v.fy * -.1; Y = t.face - .1; fit = [1.22, .67, t.face, 1.1]; } }
    else if (k === 'four') { const e = .3 + this.tilt * .8, d = 1.5; x = sin(this.yaw) * d; z = side * cos(this.yaw) * d; x *= side; y = 1.02 + sin(e) * .75; Y = .98; fit = [.5, .05, 0, 1.12, .52, 1.42]; }
    else { const e = (k === 'chess' ? 1.0 : 1.02) + this.tilt * .7, d = tall ? 1.3 : 1.12, a = this.yaw; x = side * sin(a) * cos(e) * d; z = side * cos(a) * cos(e) * d; y = t.face + sin(e) * d; Y = t.face - (k === 'chess' ? 0 : .02); Z = side * (k === 'chess' ? .02 : .03); fit = [k === 'chess' ? .53 : .47, .48, t.face, 1.13]; }
    const E = this.eye ||= { x, y, z, X, Y, Z, fov: 0 }, m = 1 - exp(-dt * 7); E.x += (x - E.x) * m; E.y += (y - E.y) * m; E.z += (z - E.z) * m; E.X += (X - E.X) * m; E.Y += (Y - E.Y) * m; E.Z += (Z - E.Z) * m; t.real(E.x, E.y, E.z, _p); t.real(E.X, E.Y, E.Z, _t); toDrawn(_p, cam.position); cam.up.copy(t.d); cam.lookAt(toDrawn(_t, _u));
    if (fit) { let w = 0; _q.copy(cam.quaternion).invert(); const [a, b, f, more, lo, hi] = fit; for (const p of [-1, 1]) for (const q of [-1, 1]) for (const h of lo ? [lo, hi] : [f]) { toDrawn(t.real(p * a, h, q * b, _u), _u).sub(cam.position).applyQuaternion(_q); w = max(w, abs(_u.y / _u.z), abs(_u.x / _u.z) / cam.aspect * (tall ? .94 : 1)); } fov = clamp(2 * Math.atan(w * more) * 180 / PI, 24, 96) * (k === 'pool' || tall ? 1 : this.zoom); }
    E.fov = E.fov ? E.fov + (fov - E.fov) * m : fov; cam.fovWant = E.fov;
  }

  /* ---- Tick ---- */
  tickNow(dt) {
    const k = this.at || this.host, t = this.t[k], want = k === this.at ? this.alone && this.level > 0 : !!k; if (this.at && this.w.net && this.told !== want) { this.told = want; this.w.net.put?.('p:tick:' + k, want ? 1 : null); } if (!this.at) this.told = null;
    if (want && t && this.tick?.table !== t) { this.tick ||= new Tick(this.w, this.mat); this.tick.table = t; const s = this.at ? this.side : this.g[k].u.findIndex(Boolean), o = s === 1 ? 1 : -1; this.tick.k = 0; if (k === 'pool') this.tick.sit(t, .55, .845, o * .665, o < 0 ? 0 : PI, .55); else this.tick.sit(t, 0, .46, o * (k === 'four' ? 1.02 : k === 'chess' ? .97 : .92), o < 0 ? 0 : PI, k === 'four' ? 1.3 : 1.05); }
    if (!this.tick) return; this.tick.on = !!want; if (!want && this.tick.k <= 0 && this.tick.table) { this.tick.g.removeFromParent(); this.tick.table = null; } const g = this.at && this.g[this.at], his = this.at && want && !g.over && g.turn !== this.side && !(k === 'pool' && t.film); this.tick.frame(dt, his);
    if (!his) { this.thinks = 0; this.wait2 = .55; return; } if (this.thinks || (this.wait2 -= dt) > 0 || performance.now() < (this.rest || 0)) return; const n = this.thinks = ++this.n, stamp = g.n * 1e4 + g.moves, { pos, seen, ...plain } = g; void pos; void seen; this.work('think', { kind: k, g: plain, level: this.level }).then(d => { if (this.thinks !== n || this.at !== k || !this.alone || !this.level) return; const now = this.g[k]; if (now.n * 1e4 + now.moves !== stamp || now.over) return; this.tick.nod(); this.play(k, d); this.thinks = 0; this.wait2 = 1; }).catch(e => { console.error('planet: Tick', e); this.wait2 = 2; if (this.thinks === n) this.thinks = 0; });
  }

  /* ---- Once a frame ---- */
  frame(dt) {
    if ((this.wait -= dt) <= 0) { this.wait = .5; this.look(); this.back(); this.host = this.w.net ? Object.keys(KINDS).find(x => this.t[x] && this.w.net.get?.('p:tick:' + x) && this.g[x]?.u.filter(Boolean).length === 1) || null : null; }       // host: where Tick plays with somebody else
    const k = this.at, g = this.g[k], t = this.t[k];
    if (k && t && g) { if (k === 'pool') { if (this.mine && !this.aimed) { this.ready(); this.paint(); } if (!this.mine && !t.film && this.aimed) { this.aimed = null; t.aim = { on: false }; } if (this.aimed) this.share(dt); } else { const mine = this.mine, l = g.last; t.mark({ over: mine ? this.cur : -1, turn: g.turn, sel: this.sel, to: this.to, last: k === 'chess' ? l : null, check: k === 'chess' && g.check ? g.b.indexOf((g.turn === g.white) ? 'K' : 'k') : -1 }); } if ((this.painted = (this.painted || 0) - dt) <= 0) this.paint(); }
    else if (this.t.chess && this.g.chess && this.marked !== this.g.chess) { this.marked = this.g.chess; this.t.chess.mark({ last: this.g.chess.last }); }
    const q = this.t.pool, o = this.live.pool; if (q && !this.aimed) { if (o && !q.film && this.w.time < o.till && this.g.pool && !this.g.pool.over) { const a = q.aim.far ? q.aim : (q.aim = { on: true, far: true, a: o.a, p: 0, sx: 0, sy: 0, x: null, y: null }); let d = o.a - a.a; d = atan2(sin(d), cos(d)); const m = min(1, dt * 8); a.a += d * m; a.p += (o.p - a.p) * m; a.x = o.x; a.y = o.y; } else if (q.aim.far) { q.aim = { on: false }; this.live.pool = null; q.stirred = true; } }
    this.tickNow(dt); for (const n in this.t) if (this.t[n].group.visible) this.t[n].tick(dt);
  }
  // Two of us at the pool table: the other sees my cue move.
  share(dt) { if (!this.w.net || (this.sent = (this.sent || 0) - dt) > 0) return; const a = this.aimed, s = `${a.a.toFixed(2)} ${a.p.toFixed(1)} ${a.x} ${a.y}`; if (s === this.said) { if ((this.sent2 = (this.sent2 || 0) + 1) < 8) { this.sent = .4; return; } } this.sent2 = 0; this.said = s; this.sent = .4; this.w.net.send('cue', { a: +a.a.toFixed(3), p: +a.p.toFixed(2), x: a.x == null ? null : +a.x.toFixed(3), y: a.y == null ? null : +a.y.toFixed(3) }); }
  // The page was loaded again in the middle of a game: back to the chair, or up from it when it's far away.
  back() {
    if (this.owe && !this.joining && performance.now() > (this.rest || 0)) { const k = this.owe; if (!this.g[k]?.u.includes(this.user)) this.owe = null; else { this.gone = performance.now(); this.send(k, { op: 'leave' }, true).then(ok => { if (ok && this.owe === k) this.owe = null; }); } }
    if (this.at || this.joining || this.owe || !this.api || this.w.still || performance.now() - (this.gone || -1e9) < 6000) return; for (const k in KINDS) if (this.g[k]?.u.includes(this.user)) { const t = this.t[k]; if (t && dist(t.d, this.w.walk.d) < 7) this.enter(k); else if ((this.lost = (this.lost || 0) + 1) > 16) { this.lost = 0; this.gone = performance.now(); this.send(k, { op: 'leave' }); } return; }
  }

  /* ---- What's written ---- */
  paint() {
    this.painted = .5; const k = this.at, s = this.screen, g = this.g[k]; if (!k || !s || !g) return; const w = this.w, alone = this.alone, both = this.both, tick = alone && this.level > 0, watch = this.side < 0, me = watch ? 0 : this.side, touch = w.input.kind === 'touch', pad = w.input.kind === 'pad', playing = k === 'pool' && this.t.pool.film, turn = g.turn, member = u => w.hud?.member?.(u), left = i => (k === 'pool' && g.grp[i] ? (playing ? this.t.pool.list.filter(o => o.on).map(o => o.n) : g.b.map(q => q[0])).filter(n => kindOf(n) === g.grp[i]).sort((a, b) => a - b).concat(playing ? [] : g.b.some(q => kindOf(q[0]) === g.grp[i]) ? [] : [8]) : null);
    const names = [0, 1].map(i => (i === this.side ? 'You' : g.u[i] ? w.name(g.u[i]) : tick ? 'Tick' : both ? 'You, too' : 'Free seat')), signs = i => (k === 'chess' ? (i === g.white ? 'White' : 'Black') : k === 'ttt' ? (i ? 'Rings' : 'Crosses') : k === 'four' ? SIGN[i] : g.grp[i] ? null : 'Open table'), sides = [me, 1 - me].map(i => ({ user: g.u[i], name: names[i], avatar: member(g.u[i])?.avatar || null, tick: tick && i !== this.side, on: !g.over && !playing && turn === i, sign: signs(i), score: g.score[i], left: left(i) }));
    let line = '', warm = false; if (playing) line = ''; else if (g.over) { const o = g.over, who = o.w < 0 ? 'A draw' : o.w === this.side && !both ? 'You win' : both ? `${k === 'chess' ? signs(o.w) + ' wins' : k === 'ttt' ? signs(o.w) + ' win' : 'That side wins'}` : `${names[o.w] === 'Free seat' ? 'The other side' : names[o.w]} wins`; line = `${who}. ${o.why}`; }
    else if (this.pick) line = 'Your pawn made it. What should it be?'; else if (k === 'chess' && g.check) { line = this.mine ? 'Check! Your king needs help' : 'Check!'; warm = true; } else if (k === 'pool' && g.foul && this.mine) line = `${g.foul}. ${touch ? 'Drag' : pad ? 'LB moves' : 'Drag'} the cue ball where you like${pad ? ' it' : ''}`; else if (k === 'pool' && this.mine && this.laying) line = 'Put the cue ball down'; else if (k === 'pool' && this.mine) line = g.moves < 3 || this.w.time - (this.since ||= this.w.time) < 25 ? touch ? 'Tap to aim, turn it with a finger, pull the slider and let go' : pad ? 'Turn with the left stick, A shoots' : this.low ? 'Drag to aim, W and S for power, Space shoots' : 'Point to aim, pull the mouse back and let go' : 'Your shot'; else if (this.mine) line = both ? `${k === 'four' ? 'Next colour' : signs(turn)}, your move` : 'Your move'; else if (tick) line = 'Tick is thinking'; else if (watch) line = g.u[turn] ? `${names[turn]} to play` : ''; else line = `${names[turn]} is thinking`;
    const sure = this.sure && performance.now() - this.sure < 4000, buttons = []; if (!watch && g.over) buttons.push(['new', 'play', 'Play again', true]); else if (alone && g.moves) buttons.push(['new', 'reply', 'Start over']); else if (!watch && !alone && g.moves) buttons.push(['resign', 'flag', sure ? 'Tap again to give up' : 'Give up']); if (k === 'pool') buttons.push(['view', 'eye', this.low ? 'From above' : 'Along the cue']); buttons.push(['leave', 'leave', watch ? 'Stop watching' : 'Get up']); const a = this.aimed; s.show({ kind: k, sides, line, warm, buttons, level: alone ? this.level : null, pick: this.pick ? this.pick + this.pickAt : null, pool: k === 'pool' && this.mine && a ? a : null });
  }
}
