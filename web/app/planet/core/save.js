/* Axdio — The planet: what somebody has reached on it (story, finds, look, home, numbers ...), in sections. Each is kept
   in this browser at once, and with an account also on the server: sent every few seconds and when the page closes. So
   it's on their other devices too, and nothing is lost without a connection. No three.js in here.
     Save.rule('stats', (mine, theirs) => ...)      how two copies become one; before load(). Without a rule: union()
     await Save.load(AX.U.username || null)         null: somebody without an account, whose progress stays in this browser
                                                    (and is made part of the account's, once, when they sign in to one)
     const s = Save.get('story', { step: 0 })       a copy to change and set()
     Save.set('story', s)                           names [a-z]{1,16}; 64 KB each, 512 KB in all
     Save.onChange((section, data) => ...)          another device had something new
   Each section has a number, which the server counts up. Who sends an old one is given the newer copy instead: the two
   become one by the section's rule, and that's sent again. */
const KEY = 'axdio_planet_save:', NAME = /^[a-z]{1,16}$/;
const EVERY = 4000, WAIT = 4000, SLOW = 60000;      // ms: between two sends; for the server's answer in load(); at most between tries without a connection
const LAST = 60000;                                 // browsers send 64 KB for a page that's closing, not more
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x), has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const which = x => (plain(x) && x.id != null ? 'id ' + x.id : JSON.stringify(x));

// Do two copies say the same, whatever the order of their keys (the server has its own)?
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(x => has(b, x) && same(a[x], b[x]));
}
// Two copies as one: everything in either of the lists and objects (what has the same `id` is one thing), the larger
// number, true over false, and of two words mine.
export function union(mine, theirs) {
  if (mine == null || theirs == null) return mine ?? theirs;
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const all = new Map(theirs.map(x => [which(x), x]));
    for (const x of mine) { const k = which(x); all.set(k, all.has(k) ? union(x, all.get(k)) : x); }
    return [...all.values()];
  }
  if (plain(mine) && plain(theirs)) { const all = { ...theirs }; for (const k of Object.keys(mine)) all[k] = has(theirs, k) ? union(mine[k], theirs[k]) : mine[k]; return all; }
  if (typeof mine !== typeof theirs) return mine;
  return typeof mine === 'number' ? Math.max(mine, theirs) : typeof mine === 'boolean' ? mine || theirs : mine;
}

// What it needs from the page: where to keep things, and how to ask the server (tests bring their own).
const page = {
  get store() { return globalThis.localStorage; },
  async ask(body, last) {
    const r = await fetch('/api/party/save', { method: body ? 'POST' : 'GET', cache: 'no-store', keepalive: !!last, body, headers: { 'X-Auth-Token': window.AX.U.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) } });
    const d = await r.json().catch(() => null); if (!r.ok || !d) throw Object.assign(new Error((d && d.error) || `Request failed (${r.status})`), { status: r.status });
    return d;
  },
};

export class Progress {
  constructor(io = page, every = EVERY) { this.io = io; this.every = every; this.rules = {}; this.fns = new Set(); this.s = this.open(null); }
  rule(name, fn) { this.rules[name] = fn; }
  onChange(fn) { this.fns.add(fn); return () => this.fns.delete(fn); }
  get(name, or) { const p = this.s.parts.get(name); return p ? JSON.parse(p.text) : or; }
  set(name, data) {
    const text = JSON.stringify(data), S = this.s, p = S.parts.get(name); if (!NAME.test(name) || text === undefined) throw new Error(`Nothing that can be saved: ${name}`);
    if (p && p.text === text) return;
    this.put(S, name, p ? p.n : 0, text, true); this.soon(S, this.every);
  }
  /* True when it's the account's progress as the server has it now. False: only what's in this browser, for now (no
     connection: it goes on trying, and onChange tells) or for good (no account). */
  async load(who) {
    if (this.s) clearTimeout(this.s.timer);
    const S = this.s = this.open(who && !who.startsWith('guest~') ? who : null); if (!S.who) return false;
    let t; const late = new Promise(ok => { t = setTimeout(ok, WAIT, false); }); return Promise.race([this.pull(S), late]).finally(() => clearTimeout(t));
  }
  // Now, not in a few seconds: the planet or its page is about to close.
  flush() { return this.send(this.s, true); }

  /* ---- In this browser: "<number>!<JSON>" while the server hasn't got it, else "<number>:<JSON>" ---- */
  open(who) {
    const S = { who, at: KEY + encodeURIComponent(who || '') + ':', parts: new Map(), out: new Map(), no: new Map(), known: false, off: !who, fails: 0, sent: 0, timer: 0, seen: 0 };
    try { const st = this.io.store; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (!k.startsWith(S.at)) continue; const m = /^(\d+)([!:])([^]+)$/.exec(st.getItem(k)); try { JSON.parse(m[3]); S.parts.set(k.slice(S.at.length), { n: +m[1], mine: m[2] === '!', text: m[3] }); } catch (e) { /* broken: as if it weren't there */ } } } catch (e) { /* no storage */ }
    return S;
  }
  // `mine`: the server hasn't got it yet.
  put(S, name, n, text, mine) { S.parts.set(name, { n, text, mine }); try { this.io.store.setItem(S.at + name, n + (mine ? '!' : ':') + text); } catch (e) { /* full, or none: the server has it soon */ } }

  /* ---- On the server ---- */
  async pull(S) {
    const sent = S.sent; let d; try { d = await this.io.ask(); } catch (e) { this.failed(S, e); return false; }
    if (S !== this.s) return false;
    if (S.sent !== sent) { this.soon(S, 500); return false; }              // from before what went out meanwhile, perhaps
    S.fails = 0; S.seen = Date.now(); if (!d.keep || d.who !== S.who) { S.off = true; return false; }           // signed in as somebody else by now, or not at all
    S.known = true; for (const name of new Set([...Object.keys(d.sections), ...S.parts.keys()])) this.meet(S, name, d.sections[name] || { n: 0 });
    // What they reached here before they had an account, or weren't signed in.
    const G = this.open(null); for (const [name, g] of G.parts) { const p = S.parts.get(name), was = p && JSON.parse(p.text), all = p ? this.one(name, was, JSON.parse(g.text)) : JSON.parse(g.text); if (!p || !same(all, was)) { this.put(S, name, p ? p.n : 0, JSON.stringify(all), true); this.tell(name); } this.io.store.removeItem(G.at + name); }
    this.soon(S, this.every); return true;
  }
  one(name, mine, theirs) { return same(mine, theirs) ? mine : (this.rules[name] || union)(mine, theirs); }
  // The server's copy of a section and the one here. They have to become one only when both changed (or the server has
  // lost something: an older backup); otherwise whichever did is simply the newer one.
  meet(S, name, { n, data }) {
    const p = S.parts.get(name), was = p && JSON.parse(p.text), all = !p || (!p.mine && n >= p.n) ? data : data == null || n === p.n ? was : this.one(name, was, data);
    this.put(S, name, n, JSON.stringify(all ?? null), !same(all, data)); if (!p || !same(all, was)) this.tell(name);
  }
  tell(name) { for (const fn of [...this.fns]) try { fn(name, this.get(name)); } catch (e) { console.error(e); } }
  soon(S, ms) { if (!S.timer && !S.off && (!S.known || this.due(S).length)) S.timer = setTimeout(() => { S.timer = 0; if (S.known) this.send(S); else this.pull(S); }, ms); }
  // What the server should get: not what's on its way already, nor what it has refused.
  due(S) { return [...S.parts].filter(([name, p]) => p.mine && S.out.get(name) !== p.text && S.no.get(name) !== p.text); }
  async send(S, last) {
    if (S.off || (!last && (!S.known || S.out.size))) return;
    let list = this.due(S), room = LAST; if (last) list = list.sort((a, b) => a[1].text.length - b[1].text.length).filter(([, p]) => (room -= new TextEncoder().encode(p.text).length + 60) > 0);
    if (!list.length) return;
    clearTimeout(S.timer); S.timer = 0; S.sent++; for (const [name, p] of list) S.out.set(name, p.text);
    const landed = () => { for (const [name, p] of list) if (S.out.get(name) === p.text) S.out.delete(name); };
    let d; try { d = await this.io.ask(`{"who":${JSON.stringify(S.who)},"sections":{${list.map(([name, p]) => `"${name}":{"n":${p.n},"data":${p.text}}`)}}}`, last); } catch (e) { landed(); this.failed(S, e); return; }
    landed(); if (S !== this.s) return;
    S.fails = 0; let old = false;
    for (const [name, sent] of list) {
      const r = (d.sections || {})[name], no = (d.refused || {})[name], p = S.parts.get(name);
      if (no) { S.no.set(name, sent.text); console.warn(`The planet's "${name}" is only kept in this browser: ${no}`); }
      else if (r && r.stale) { old = true; this.meet(S, name, r); }
      else if (r) this.put(S, name, r.n, p.text, p.text !== sent.text);
    }
    this.soon(S, old ? this.every / 8 : this.every);
  }
  // Without a connection, or while the server restarts: tried again, less and less often. When it's told no, that's it until the next load().
  failed(S, e) { if ([400, 401, 403, 409, 413].includes(e.status)) S.off = true; else if (S === this.s) this.soon(S, Math.min(SLOW, this.every * 2 ** S.fails++) * (.75 + Math.random() * .5)); }
}

export const Save = new Progress();
if (globalThis.document) {
  addEventListener('pagehide', () => Save.send(Save.s, true));
  addEventListener('online', () => { const S = Save.s; if (S.fails) { clearTimeout(S.timer); S.timer = 0; Save.soon(S, 500); } });
  // Phones close hidden pages without a word. And whoever comes back after a while may have been on another device.
  document.addEventListener('visibilitychange', () => { const S = Save.s; if (document.hidden) Save.send(S, true); else if (S.known && !S.out.size && Date.now() - S.seen > 60000) Save.pull(S); });
}
