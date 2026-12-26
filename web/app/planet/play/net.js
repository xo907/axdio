/* Axdio — The planet: the network. One small request at a time says where I am and what I did, and brings who moved, what
   happened and the things everybody shares. The server says when the next is welcome: eight a second beside somebody who
   moves, one in five seconds alone. While the server is away it asks again and again, and what I did meanwhile isn't lost.
     const net = new Net(page(AX))
     net.start(); net.stop()                     stop() says goodbye
     net.again()                                 the server is back: ask now
     net.set({ s, a, i, o, c })                  my body, once a frame (play/world.js, tellOthers)
     net.at(user, time or null, out)             where somebody is: { x, y, z, h, f, m, u, w, far }, as in s, or null. time: server
                                                 seconds; null: now, a moment late, so there's always a way to go on
     net.people                                  Map user -> { user, name, a, i, o, c, look, old }: who's here; look: null when they have none
     net.onPeople((user, person or null) => ...) somebody came or went; net.onLook((user, person) => ...): another look
     net.send(kind, data)                        something happened: the others get it once. data: up to 600 bytes of JSON
     net.on(kind, (user, data, at, kind) => ...) and hear it; '*': all kinds
     net.put(key, value); net.get(key)           a shared thing, up to 2 KB of JSON (null: gone); who writes last is right
     net.claim(key, expected, value)             only while it's what I think (null: nobody's): resolves to true when it was
     net.watch(start, (key, value, by, at) => ...)  all things whose key begins so: now, and whenever one changes, by me too
     net.pace                                    ms from one request to the next, just now
   Keys: 'p:...' stay with the party, 'd:...' until the server's midnight; letters, digits and _ . : ~ -, 40 in all. on, watch and
   the like give a function that ends it. Don't change what get() and watch() give: put() a copy. */
const { min, max, abs, exp, hypot, round } = Math, R = 600;
const KEY = /^[pd]:[A-Za-z0-9_.:~-]{1,38}$/, KIND = /^[a-z][a-z0-9_-]{0,15}$/;
const SOON = 100, LIMIT = 9000, STALE = 6000;              // ms: the least from one request to the next; how long to wait for an answer; an event older than that isn't worth telling
const text = v => JSON.stringify(v ?? null), ended = l => (set => fn => { set.add(fn); return () => set.delete(fn); })(l);

/* ---- How somebody moves: their last states, and a smooth way through them ----
   A state is [x, y, z (a direction, millionths), cm over the sea, heading 0-3599, mode, cm/s, cm/s up, when (ms), moving for
   so many ms (0: at rest since then)]. Between two of them goes a curve that has the right speed at both; after the last one
   they go on for a moment and slow down. When a new state bends the way they were already shown on, they ease over to it. */
const KEPT = 6, ON = 400, EASE = 110, FALL = new Set([1, 3, 4]);         // ON: ms they go on without news; EASE: how fast a mistake is made good; FALL: modes whose upward speed says where they go
const state = () => ({ x: 0, y: 0, z: 0, h: 0, f: 0, m: 0, u: 0, w: 0, t: 0, run: 0, jump: false, vx: 0, vy: 0, vz: 0, vh: 0, more: null });
const _a = state(), _b = state();
export class Track {
  constructor() { this.l = Array.from({ length: KEPT }, state); this.n = 0; this.ex = this.ey = this.ez = this.eh = 0; this.et = 0; this.delay = 250; this.want = 250; this.got = 0; this.t = 0; this.seen = -1e9; this.now = null; }
  get last() { return this.l[KEPT - 1]; }
  // A new state, which came at `now` (ms); more: { a, i, o, c } at that time.
  put(s, more, now) {
    const was = this.last, k = 1 / hypot(s[0], s[1], s[2]), x = s[0] * k, y = s[1] * k, z = s[2] * k, first = !this.n; let t = s[8]; const run = s[9];
    if (!first && t <= was.t) { if (x === was.x && y === was.y && z === was.z && s[4] === was.f) { was.more = more; was.m = s[5]; return; } t = was.t + 1; }
    const shown = !first && now - this.seen < 400; if (shown) this.curve(this.t, _a);
    if (!first) {
      // They stood still until they went: that's when the way begins, however long ago the last word was.
      const from = run ? t - run : t - min(t - was.t, 600); if (!was.run && from > was.t + 1) { const o = this.push(); this.copy(o, was); o.t = from; }
      if (this.got) { const wait = t - was.t < 5000 ? min(now - this.got, 2500) : 0, late = min(max(0, now - t) + wait - 80, 2600); this.want += (late - this.want) * (late > this.want ? .5 : .08); this.want = max(200, this.want); }
    }
    this.got = run ? now : 0;
    const p = this.last, o = this.push(), dt = max(1, t - p.t), far = first ? 0 : hypot(x - p.x, y - p.y, z - p.z) * R; o.x = x; o.y = y; o.z = z; o.h = s[3]; o.f = s[4]; o.m = s[5]; o.u = s[6]; o.w = s[7]; o.t = t; o.run = run; o.more = more; o.jump = far > 12 && far / dt * 1000 > 60;
    this.slope(KEPT - 2); this.slope(KEPT - 1); if (first) { this.now = more; this.delay = this.want; }
    if (shown) { this.curve(this.t, _b); const q = exp(min(0, this.et - this.t) / EASE), dx = _a.x - _b.x, dy = _a.y - _b.y, dz = _a.z - _b.z, off = hypot(dx, dy, dz) * R > 4 ? 0 : 1; this.ex = off && this.ex * q + dx; this.ey = off && this.ey * q + dy; this.ez = off && this.ez * q + dz; this.eh = off && this.eh * q + _a.h - _b.h; this.et = this.t; }
  }
  push() { const o = this.l.shift(); this.l.push(o); this.n = min(KEPT, this.n + 1); return o; }
  copy(o, p) { for (const k in p) o[k] = p[k]; o.vx = o.vy = o.vz = o.vh = 0; o.jump = false; }
  // How fast they go at one of the states (a millisecond's way), from its neighbours.
  slope(i) {
    const l = this.l, b = l[i], a = i > KEPT - this.n ? l[i - 1] : null, c = l[i + 1]; b.vx = b.vy = b.vz = b.vh = 0; if (!b.run || i < KEPT - this.n) return;
    const p = a && !b.jump ? 1 / (b.t - a.t) : 0, n = c && !c.jump ? 1 / (c.t - b.t) : 0; if (!p && !n) return;
    const k = p && n ? n / (p + n) : p ? 0 : 1, one = q => (p ? (b[q] - a[q]) * p : 0) * (1 - k) + (n ? (c[q] - b[q]) * n : 0) * k; let x = one('x'), y = one('y'), z = one('z'), v = hypot(x, y, z);
    const way = p ? hypot(b.x - a.x, b.y - a.y, b.z - a.z) * p : 1e9, next = n ? hypot(c.x - b.x, c.y - b.y, c.z - b.z) * n : 1e9, most = 3 * min(way, next); let to = v; if (!c && b.u && b.m < 6) to = b.u / 100 / R / 1000; to = min(to, most); if (v > 1e-12) { b.vx = x * to / v; b.vy = y * to / v; b.vz = z * to / v; }
    b.vh = !c && FALL.has(b.m) ? b.w / 1000 : one('h');
  }
  // Where the way is at t.
  curve(t, o) {
    const l = this.l, first = KEPT - this.n; let i = KEPT - 1; while (i > first && l[i].t > t) i--;
    const a = l[i], b = l[i + 1], s = t - a.t; o.f = a.f; o.m = a.m; o.u = a.u; o.w = a.w; o.more = a.more; if (s <= 0 || (b && b.jump)) { o.x = a.x; o.y = a.y; o.z = a.z; o.h = a.h; if (s > 0) o.u = 0; return o; }
    if (!b) { const q = min(s, ON), k = q * (1 - q / ON / 2); o.x = a.x + a.vx * k; o.y = a.y + a.vy * k; o.z = a.z + a.vz * k; o.h = a.h + a.vh * k; if (a.run) { o.u = a.u * (1 - q / ON); o.w = a.w * (1 - q / ON); } return o; }
    const T = b.t - a.t, k = s / T, k2 = k * k, k3 = k2 * k, p = 2 * k3 - 3 * k2 + 1, q = 3 * k2 - 2 * k3, m = (k3 - 2 * k2 + k) * T, n = (k3 - k2) * T, turn = ((b.f - a.f + 5400) % 3600) - 1800;
    o.x = a.x * p + b.x * q + a.vx * m + b.vx * n; o.y = a.y * p + b.y * q + a.vy * m + b.vy * n; o.z = a.z * p + b.z * q + a.vz * m + b.vz * n; o.h = a.h * p + b.h * q + a.vh * m + b.vh * n; o.f = (a.f + turn * k + 3600) % 3600; o.u = a.u + (b.u - a.u) * k; o.w = a.w + (b.w - a.w) * k; return o;
  }
  // Where they are for whoever looks now: a little late, so that the next state is there in time, and never by leaps.
  play(now, o) {
    const dt = min(100, max(0, now - this.seen)); this.seen = now; const e = this.want - this.delay, l = this.last; this.delay += !l.run && now - this.delay > l.t ? e : max(-.3 * dt, min(.3 * dt, e)); const t = this.t = max(this.t, now - this.delay);
    this.curve(t, o); this.now = o.more || this.now; const q = exp((this.et - t) / EASE); if (q > .004) { o.x += this.ex * q; o.y += this.ey * q; o.z += this.ez * q; o.h += this.eh * q; } return o;
  }
}

/* ---- How it reaches the server from a page (tests bring their own) ---- */
export const page = ax => ({
  id: () => ax.Party.v && ax.Party.v.id, user: ax.U.username, clock: () => ax.Party.now(), name: u => ax.Party.nameOf(u), heads: () => (ax.Party.v && ax.Party.v.planet || '').length, news: (v, app) => ax.Party.news && ax.Party.news(v, app),
  async ask(id, body, { last = false, signal } = {}) {
    const r = await fetch(`/api/party/${id}/roam`, { method: 'POST', cache: 'no-store', keepalive: last, signal, headers: { 'Content-Type': 'application/json', 'X-Auth-Token': ax.U.token || '' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => null); if (!r.ok || !d) throw Object.assign(new Error((d && d.error) || `Request failed (${r.status})`), { status: r.status, wait: d && d.wait }); return d;
  },
});

export class Net {
  constructor(io) {
    this.io = io; this.user = io.user; this.on_ = false; this.people = new Map(); this.looks = new Map(); this.things = new Map(); this.mine = new Map(); this.shown = new Map(); this.watchers = new Set(); this.ears = new Map(); this.comers = new Set(); this.lookers = new Set();
    this.onPeople = ended(this.comers); this.onLook = ended(this.lookers); this.said = []; this.puts = new Map(); this.claims = []; this.out = null; this.q = 0; this.n = null; this.pace = 1000; this.turn = 0; this.asked = -1e9; this.fails = 0; this.other = false;
    this.me = { s: new Array(8).fill(0), a: null, act: null, i: '', o: '', c: '', here: false, run: 0, rest: 0, was: 0, moved: 0 }; this.hide = () => this.bye(); this.show = () => { if (this.on_ && (this.left || !document.hidden)) { if (this.left) this.anew(); this.soon(); } };
  }
  time() { return this.io.clock() * 1000; }

  /* ---- On and off ---- */
  start() {
    if (this.on_) return; this.on_ = true; this.anew(); if (globalThis.addEventListener) { addEventListener('pagehide', this.hide); addEventListener('pageshow', this.show); } globalThis.document?.addEventListener('visibilitychange', this.show); this.run(++this.turn);
  }
  // From now on it's another visit: the server takes nothing from the one before any more.
  anew() { this.y = max((this.y || 0) + 1, round(this.time())); this.left = false; this.q = 0; this.n = null; if (this.out) this.out.q = ++this.q; }
  stop() {
    if (!this.on_) return; this.bye(); this.on_ = false; this.turn++; this.wake?.(); if (globalThis.removeEventListener) { removeEventListener('pagehide', this.hide); removeEventListener('pageshow', this.show); } globalThis.document?.removeEventListener('visibilitychange', this.show);
    for (const c of [...this.claims, ...(this.out ? this.out.claims : [])]) c.done(false); this.claims = []; this.out = null;
  }
  bye() { const id = this.io.id(); if (!this.on_ || this.left) return; this.left = true; this.ctl?.abort(); if (id) this.io.ask(id, { y: this.y, bye: true }, { last: true }).catch(() => {}); }
  again() { if (this.on_) { this.fails = 0; this.ctl?.abort(); this.soon(); } }

  /* ---- The loop ---- */
  async run(turn) {
    while (this.on_ && this.turn === turn) {
      const id = this.io.id(); this.asked = performance.now(); this.hurry = false; let wait = 1000;
      if (id && !this.left) {
        const ctl = this.ctl = new AbortController(), late = setTimeout(() => ctl.abort(), LIMIT), body = this.body();
        try { const d = await this.io.ask(id, body, { signal: ctl.signal }); if (this.turn !== turn) return; this.fails = 0; this.take(d); wait = this.hurry ? SOON : this.pace; }
        catch (e) { if (this.turn !== turn) return; if (e.status === 413 || e.status === 400) this.refused(); wait = e.status === 429 ? e.wait || 1000 : e.status === 410 || e.status === 403 ? 5000 : min(5000, 700 * 1.6 ** this.fails++) * (.8 + Math.random() * .4); if (!('status' in e) && e.name !== 'AbortError' && !(e instanceof TypeError)) console.error('planet: network', e); }
        clearTimeout(late); this.ctl = null;
      }
      if (globalThis.document?.hidden) wait = max(wait, 2000); this.due = this.asked + wait; await new Promise(go => { this.wake = go; this.timer = setTimeout(go, max(0, this.due - performance.now())); }); clearTimeout(this.timer); this.wake = null;
    }
  }
  // Not at the next turn but now, or as soon as the server likes it.
  soon() { if (!this.wake) { this.hurry = true; return; } const at = max(performance.now(), this.asked + SOON); if (at >= this.due) return; this.due = at; clearTimeout(this.timer); this.timer = setTimeout(this.wake, at - performance.now()); }
  // What goes along: my body, and what I did since the last answer. A call without an answer is made again as it was (q), and the server carries it out once.
  body() {
    const b = { y: this.y }, m = this.me, now = this.time(); if (this.n !== null) b.n = this.n;
    if (m.here) { const at = round(m.run ? m.was : m.rest); b.s = [...m.s, at, m.run ? min(60000, max(1, at - round(m.run))) : 0]; if (m.a) b.a = m.a; if (m.i) b.i = m.i; if (m.o) b.o = m.o; if (m.c) b.c = m.c; }
    if (!this.out && (this.said.length || this.puts.size || this.claims.length)) {
      const o = this.out = { q: ++this.q, e: null, t: null, x: null, claims: [] }, said = this.said.splice(0, 12).filter(e => now - e.at < STALE); if (said.length) o.e = said.map(e => [e.kind, e.data]);
      for (const [k, v] of this.puts) { if (o.t && Object.keys(o.t).length > 11) break; (o.t ||= {})[k] = v; this.puts.delete(k); }
      for (const c of this.claims) if (o.claims.length < 4 && !(o.x && c.key in o.x) && !(o.t && c.key in o.t)) { o.claims.push(c); (o.x ||= {})[c.key] = [this.things.get(c.key)?.[0] || 0, c.value]; } this.claims = this.claims.filter(c => !o.claims.includes(c));
    }
    const o = this.out; if (o) { b.q = o.q; if (o.e) b.e = o.e; if (o.t) b.t = o.t; if (o.x) b.x = o.x; } return b;
  }
  refused() { const o = this.out; this.out = null; if (!o) return; for (const k of Object.keys(o.t || {})) if (!this.puts.has(k)) { this.mine.delete(k); this.tell(k); } for (const c of o.claims) c.done(false); }

  /* ---- The answer ---- */
  take(d) {
    if (d.left) { this.anew(); this.hurry = true; return; }     // (the server took this visit for one that has ended)
    this.pace = d.wait || 1000; if (this.other !== !!d.other) { this.other = !!d.other; this.onOther?.(this.other); } if (d.other) { this.n = null; return; }
    this.n = d.n; this.io.news?.(d.ver, d.app); const now = this.time();
    if (d.who) { const here = new Set(d.who); for (const u of [...this.people.keys()]) if (!here.has(u)) { this.people.delete(u); this.looks.delete(u); this.call(this.comers, u, null); } }
    for (const u in d.looks || {}) if (u !== this.user) { this.looks.set(u, d.looks[u]); const p = this.people.get(u); if (p) { [p.look, p.old] = d.looks[u]; this.call(this.lookers, u, p); } }
    for (const u in d.p || {}) {
      if (u === this.user) continue; const x = d.p[u], more = { a: x.a || null, i: x.i || '', o: x.o || '', c: x.c || '' }; let p = this.people.get(u); const come = !p;
      if (come) { const [look, old] = this.looks.get(u) || [null, null], name = this.io.name; this.people.set(u, p = { user: u, track: new Track(), look, old, ...more, get name() { return name ? name(u) : u; } }); } p.track.put(x.s, more, now); if (come) this.call(this.comers, u, p);
    }
    this.settle(d); for (const [, u, kind, data, at] of d.e || []) { this.call(this.ears.get(kind), u, data, at, kind); this.call(this.ears.get('*'), u, data, at, kind); }
  }
  call(set, ...a) { if (set) for (const fn of [...set]) try { fn(...a); } catch (e) { console.error('planet:', e); } }

  /* ---- Me ---- */
  set({ s, a, i, o, c }) {
    const m = this.me, now = this.time(), heads = this.io.heads ? this.io.heads() : 0; if (heads !== this.heads) { this.heads = heads; if (this.pace > 400) this.soon(); }      // the party tells at once when somebody lands: not only at the next turn, seconds later
    let same = m.here; for (let k = 0; k < 8; k++) if (m.s[k] !== s[k]) { m.s[k] = s[k]; same = false; } let news = false;
    if (!m.here) { m.here = true; m.rest = now; m.run = 0; news = true; } else if (!same) { if (!m.run) { m.run = m.was || now; news = true; } m.moved = now; } else if (m.run && now - m.moved > 90) { m.rest = m.moved; m.run = 0; }       // at rest since the last frame that was different
    m.was = now; const act = a ? a[0] : null, when = a ? a[1] : 0; if (act !== m.act || when !== m.when || i !== m.i || o !== m.o || c !== m.c) news = true; m.a = a; m.act = act; m.when = when; m.i = i || ''; m.o = o || ''; m.c = c || ''; if (news && this.pace < 400) this.soon();
  }
  /* ---- The others ---- */
  at(user, time, out) { const p = this.people.get(user); if (!p) return null; const t = p.track; if (time != null) return t.curve(time * 1000, out); t.play(this.time(), out); const n = t.now; if (n) { p.a = n.a; p.i = n.i; p.o = n.o; p.c = n.c; } out.far = t.want > 1000; return out; }

  /* ---- Events ---- */
  send(kind, data = null) { if (!KIND.test(kind) || text(data).length > 600) throw new Error(`Nothing that can be told: ${kind}`); this.said.push({ kind, data, at: this.time() }); if (this.said.length > 60) this.said.shift(); this.soon(); }
  on(kind, fn) { let s = this.ears.get(kind); if (!s) this.ears.set(kind, s = new Set()); s.add(fn); return () => s.delete(fn); }

  /* ---- Shared things: `things` is what the server says (key -> [number, value, by, ms]), `mine` what I put since ---- */
  check(key, value) { if (!KEY.test(key) || text(value).length > 2048) throw new Error(`Nothing that can be shared: ${key}`); }
  get(key) { return this.mine.has(key) ? this.mine.get(key) : this.things.get(key)?.[1] ?? null; }
  put(key, value = null) { this.check(key, value); this.mine.set(key, value); this.puts.delete(key); this.puts.set(key, value); this.tell(key); this.soon(); }
  claim(key, expected, value) {
    this.check(key, value); if (text(this.get(key)) !== text(expected)) return Promise.resolve(false);
    return new Promise(done => { this.claims.push({ key, expected: text(expected), value, tries: 0, done }); this.soon(); });
  }
  watch(start, fn) { const w = { start, fn }; this.watchers.add(w); for (const [k, v] of this.shown) if (k.startsWith(start)) this.call([fn], k, JSON.parse(v), this.by(k), this.when(k)); return () => this.watchers.delete(w); }
  by(k) { return this.mine.has(k) ? this.user : this.things.get(k)?.[2] ?? null; }
  when(k) { return this.mine.has(k) ? this.time() / 1000 : (this.things.get(k)?.[3] || 0) / 1000; }
  // Tells those who watch, if there's something else to see now.
  tell(key) { const v = this.get(key), t = text(v), was = this.shown.get(key) ?? 'null'; if (t === was) return; if (v === null) this.shown.delete(key); else this.shown.set(key, t); for (const w of [...this.watchers]) if (key.startsWith(w.start)) this.call([w.fn], key, v, this.by(key), this.when(key)); }
  settle(d) {
    const T = this.things, news = new Set(), o = this.out, lost = d.lost || {}; if (d.all) for (const k of T.keys()) if (!d.t || !(k in d.t)) { T.delete(k); news.add(k); }
    for (const from of [lost, d.t || {}]) for (const k in from) { if (from[k][1] === null) T.delete(k); else T.set(k, from[k]); news.add(k); }
    if (o) {
      this.out = null; for (const k in o.t || {}) if (!this.puts.has(k)) { this.mine.delete(k); news.add(k); }
      for (const c of o.claims) { const x = lost[c.key]; if (!x || (x[2] === this.user && text(x[1]) === text(c.value))) c.won = true; else if (text(x[1]) === c.expected && c.tries++ < 3) this.claims.push(c); else c.won = false; }
    }
    for (const k of news) this.tell(k); if (o) for (const c of o.claims) if ('won' in c) c.done(c.won); if (this.said.length || this.puts.size || this.claims.length) this.hurry = true;
  }
}
