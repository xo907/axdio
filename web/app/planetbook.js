/* Axdio — The planet book (loaded by party.js after birds.js, before planet.js).
   Everything someone has found and done on the planet in one book: stamps to collect (with a hint for each one still
   missing), the fish, and records (best streak on the beat, stars of their own in the sky, hats found, snowmen...).
   The other planet files keep their parts in the browser as before (axdio_planet_*); this book also keeps them with the
   account (/api/party/book), so they follow people from device to device. A new stamp pops up when it's earned. */
(() => {
'use strict';
const AX = window.AX, Party = AX && AX.Party;
if (!Party || AX.PlanetBook) return;
const { UI, REDUCED, esc, api, haptic } = AX, { max, min, floor, atan2, PI } = Math;
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private window */ } },
};
const KEY = k => 'axdio_planet_' + k;
// The parts kept with the account (server.py's PLANET_BOOK_KEYS), and how two copies of each come together.
const COUNTS = ['fished', 'fallen', 'groove', 'snowmen', 'rolled', 'snowball', 'skated', 'hare', 'birdfed', 'birdhead', 'rocket', 'sparkler', 'bandsongs'];
const KEYS = ['fish', 'gifts', 'mystars', 'stamps', ...COUNTS], OWNER = 'axdio_planet_book_of', SEEN = 'axdio_planet_book_seen', STARS = 150;
const json = s => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } };
function merge(k, a, b) {
  if (a == null || a === b) return b == null ? a : b; if (b == null) return a;
  if (COUNTS.includes(k)) return String(max(+a || 0, +b || 0));
  const x = json(a), y = json(b); if (!x || !y) return x ? a : b;
  if (k === 'fish') { const o = { ...x }; for (const i in y) { const p = Array.isArray(o[i]) ? o[i] : [0, 0], q = Array.isArray(y[i]) ? y[i] : [0, 0]; o[i] = [max(+p[0] || 0, +q[0] || 0), max(+p[1] || 0, +q[1] || 0)]; } return JSON.stringify(o); }
  if (k === 'mystars') { const seen = new Set(), o = []; for (const v of [...(Array.isArray(x) ? x : []), ...(Array.isArray(y) ? y : [])]) { const s = JSON.stringify(v); if (!seen.has(s)) { seen.add(s); o.push(v); } } return JSON.stringify(o.slice(-STARS)); }
  if (k === 'stamps') { const o = { ...x }; for (const i in y) o[i] = o[i] ? min(o[i], y[i]) : y[i]; return JSON.stringify(o); }
  if (k === 'gifts') {                    // today's opened presents, how many ever, the hats found
    const day = max(+x.d || 0, +y.d || 0), got = [...new Set([...(+x.d === day && Array.isArray(x.got) ? x.got : []), ...(+y.d === day && Array.isArray(y.got) ? y.got : [])])];
    return JSON.stringify({ ...x, ...y, d: day, got, n: max(+x.n || 0, +y.n || 0), hats: [...new Set([...(x.hats || []), ...(y.hats || [])])] });
  }
  return b;
}
const local = () => { const o = {}; for (const k of KEYS) { const v = store.get(KEY(k)); if (v != null) o[k] = v; } return o; };

/* ---- Little pictures for the stamps: a 24×24 drawing in the stamp's colour ---- */
const P = {
  fish: '<path d="M4 12c3-5 9-6 13-3l4-3v12l-4-3c-4 3-10 2-13-3z"/><circle cx="8.5" cy="11" r="1.1" fill="#1b1830"/>',
  boot: '<path d="M7 3h7v10c4 .6 7 2 7 5v2H5V5z"/><path d="M5 18h16v2H5z" fill="#1b1830" opacity=".35"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><circle cx="12" cy="15" r="1.6" fill="#1b1830" opacity=".35"/>',
  note: '<path d="M9 17.5V5l10-2v12"/><circle cx="6.5" cy="17.5" r="3"/><circle cx="16.5" cy="15" r="3"/><path d="M9 5l10-2v3L9 8z"/>',
  star: '<path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/>',
  stars: '<path d="M9 4l1.9 4 4.3.5-3.2 3 .9 4.3L9 13.6l-3.9 2.2.9-4.3-3.2-3 4.3-.5z"/><path d="M18 12l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z"/><circle cx="18" cy="5" r="1.3"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5" fill="#1b1830" opacity=".28"/><circle cx="12" cy="12" r="2"/>',
  burst: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M4.9 4.9l3.5 3.5M15.6 15.6l3.5 3.5M4.9 19.1l3.5-3.5M15.6 8.4l3.5-3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="2.6"/>',
  spark: '<path d="M4 21l8-8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M15 3l1.2 3.8L20 8l-3.8 1.2L15 13l-1.2-3.8L10 8l3.8-1.2z"/>',
  camera: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.5-2h6l1.5 2h2A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.6" fill="#1b1830" opacity=".35"/>',
  cup: '<path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 13h3v4h-3zM8 18h8v3H8z"/>',
  bird: '<path d="M4 14c0-4 3-7 7-7 2.5 0 4 1.3 5 3l4 .5-3.5 2C16 17 13 19 9.5 19H3l2.5-2.2C4.6 16 4 15 4 14z"/><circle cx="13.5" cy="10.5" r="1" fill="#1b1830"/>',
  head: '<circle cx="12" cy="16" r="6"/><path d="M8 7.5c0-2 1.6-3.5 3.6-3.5 1.5 0 2.4.8 3 1.8l2.4.3-2.1 1.2c-.3 1.8-2 3-4 3H6.5z"/>',
  gift: '<path d="M4 10h16v10H4zM3 7h18v4H3z"/><path d="M11 7h2v13h-2z" fill="#1b1830" opacity=".3"/><path d="M12 7c-2-4-6-4-5-1.5C7.6 7 10.5 7 12 7zm0 0c2-4 6-4 5-1.5C16.4 7 13.5 7 12 7z"/>',
  hat: '<path d="M6 17c0-6 2.6-11 6-11s6 5 6 11z"/><path d="M4 16h16v3H4z"/><circle cx="12" cy="5" r="2"/>',
  snowman: '<circle cx="12" cy="16" r="5.5"/><circle cx="12" cy="7.5" r="3.8"/><path d="M12 7.6l3 .9-3 .6z" fill="#ff8a3a"/>',
  angel: '<circle cx="12" cy="5.5" r="2.6"/><path d="M12 9c-3 0-4.5 3-4.5 6L5 20h14l-2.5-5c0-3-1.5-6-4.5-6z"/><path d="M8 11C5 10 2.5 11 2 14c2.5 0 4.5-.5 6-1.5zM16 11c3-1 5.5 0 6 3-2.5 0-4.5-.5-6-1.5z"/>',
  skate: '<path d="M6 4h6v8l5 2a2 2 0 0 1 2 2v1H5z"/><path d="M3 19h17a1.5 1.5 0 0 1-1.5 1.5H4z"/>',
  mic: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M6 10a6 6 0 0 0 12 0" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 16h2v4h-2zM8 20h8v2H8z"/>',
  guitar: '<path d="M15 2.5l1.4 1.4-1 1 2.7 2.7 1-1 1.4 1.4-1.6 1.6-1.4-1.4-3.2 3.2c.8 2.2-.2 4.4-2 5.3-1.3 2.4-4.6 3-6.5 1.1s-1.3-5.2 1.1-6.5c.9-1.8 3.1-2.8 5.3-2L15.4 6l-1.4-1.4z"/><circle cx="8.8" cy="15.2" r="1.5" fill="#1b1830" opacity=".4"/>',
  hare: '<path d="M8 3c1.4 0 2 2.5 2 6h-2.5C6.6 6 6.6 3 8 3zm6 0c1.4 0 1.4 3 .5 6H12c0-3.5.6-6 2-6z"/><ellipse cx="11" cy="15" rx="7" ry="5.5"/><circle cx="8.5" cy="13.5" r="1" fill="#1b1830"/><circle cx="19" cy="17" r="2"/>',
};
// [id, name, what to do, picture, colour, winter only, earned?(what's in the book)]
const STAMPS = [
  ['fish1', 'First catch', 'Catch a fish from the jetty', 'fish', '#5fb8ff', 0, s => s.kinds >= 1],
  ['fish6', 'Angler', 'Catch six kinds of fish', 'fish', '#36c28a', 0, s => s.kinds >= 6],
  ['boot', 'Old boot', "Not everything in the pond is a fish", 'boot', '#c28a5a', 0, s => s.boot],
  ['fishall', 'Every fish', 'Catch every kind of fish', 'crown', '#ffc23a', 0, s => s.kinds >= s.allFish],
  ['gold', 'Golden ear', 'Find all ten golden notes in one visit', 'note', '#ffd166', 0, null],
  ['star1', 'Star catcher', 'Catch a falling star', 'star', '#c9b4ff', 0, s => s.stars >= 1],
  ['star10', 'Constellation', 'Keep ten stars of your own in the sky', 'stars', '#8fa6ff', 0, s => s.stars >= 10],
  ['groove8', 'In the groove', 'Dance and step on the beat 8 times in a row', 'disc', '#ffd166', 0, s => s.groove >= 8],
  ['groove16', 'Shining', 'A streak of 16 on the beat', 'disc', '#ff8fd0', 0, s => s.groove >= 16],
  ['groove32', 'Star of the floor', 'A streak of 32 on the beat', 'disc', '#8ff0ff', 0, s => s.groove >= 32],
  ['rocket', 'Fireworks', 'Send up a firework from the crate', 'burst', '#ff6b7d', 0, s => s.rocket],
  ['sparkler', 'Sparkler', 'Light a sparkler and draw with light', 'spark', '#ffad4d', 0, s => s.sparkler],
  ['photo', 'Say cheese', 'Take a picture with the camera', 'camera', '#6fb6ff', 0, null],
  ['win', 'Champion', 'Beat a friend at one of the tables', 'cup', '#ffd45a', 0, null],
  ['birds', 'Bird feeder', 'Scatter seeds for the birds', 'bird', '#ff9d5c', 0, s => s.birdfed >= 1],
  ['birdhead', 'Perch', 'Keep very still while the birds eat', 'head', '#6fd39a', 0, s => s.birdhead >= 1],
  ['stage', 'On stage', 'Play a whole song with the band on the stage', 'guitar', '#4fe0a0', 0, s => s.bandsongs >= 1],
  ['singer', 'Lead singer', 'Sing a whole song at the mic', 'mic', '#c78bff', 0, null],
  ['bandsync', 'In sync', 'Play with friends until the band is in sync', 'disc', '#5aa8ff', 0, null],
  ['allnotes', 'Every note', 'Play a song on stage without missing a note', 'star', '#ff5c8a', 0, null],
  ['gift', 'Present', 'Open a present under the tree', 'gift', '#ff5a5f', 1, s => s.gifts >= 1],
  ['hats', 'Hatter', 'Find every hat in the presents', 'hat', '#5f8cff', 1, s => s.hats >= s.allHats],
  ['snowman', 'Snow builder', 'Build a snowman, best with friends', 'snowman', '#dfeaff', 1, s => s.snowmen >= 1],
  ['angel', 'Snow angel', 'Lie down in the snow', 'angel', '#f2f5ff', 1, null],
  ['skate', 'Skater', 'Glide across the frozen pond', 'skate', '#9fdcff', 1, s => s.skated],
  ['hare', "Hare's friend", 'Pet the hare and it follows you', 'hare', '#e9d6b8', 1, s => s.hare >= 1],
];
const stampPic = (st, got, cls = '') => `<span class="pb-st${got ? '' : ' off'}${cls}" style="--c:${st[4]}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor">${got ? P[st[3]] : '<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor">?</text>'}</svg></span>`;

const Book = {
  STAMPS, merge,
  open(pl) {
    this.pl = pl; this.page = this.page || 'stamps'; this.queue = []; this.popT = 0; this.t = 0; this.keep = false; this.srv = null; this.last = null; this.busy = false; this.who = '';
    const help = pl.el && pl.el.querySelector('.pl-r [data-pl="help"]');
    if (help) {
      const b = this.btn = document.createElement('button'); b.type = 'button'; b.className = 'pb-btn'; b.title = 'Planet book (B)'; b.setAttribute('aria-label', 'Planet book');
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13"/></svg><i></i>';
      b.addEventListener('click', () => this.show()); help.before(b);
    }
    this.check(true); this.dot();
    this.syncT = setTimeout(() => this.sync(), 400);
  },
  shut() { clearTimeout(this.syncT); clearTimeout(this.popT); if (this.btn) this.btn.remove(); if (this.popEl) this.popEl.remove(); this.btn = this.popEl = null; this.push(); this.pl = null; },
  tick(dt) {
    this.t += dt; if (this.t < 1.5) return; this.t = 0; this.check();
    if ((this.n = (this.n || 0) + 1) % 10 === 0) this.push();          // every 15 s, only if something changed
  },

  /* ---- With the account ---- */
  async sync() {
    if (!this.pl || this.busy) return; this.busy = true;
    try {
      const r = await api('/api/party/book'); if (!this.pl || !r || !r.keep) return;
      const srv = r.book || {}, owner = store.get(OWNER);
      // Another account's book in this browser: theirs is with them, start from this account's.
      if (owner && owner !== r.who) for (const k of KEYS) store.set(KEY(k), srv[k] == null ? null : srv[k]);
      this.keep = true; this.who = r.who; this.srv = srv; this.v = r.v; store.set(OWNER, r.who);
      await this.send(); this.last = JSON.stringify(local());
    } catch (e) { /* offline or an older server: the book stays in this browser */ } finally { this.busy = false; }
    this.check(true); if (this.pl && this.pl.panel === 'book') this.draw();
  },
  // Brings this browser's book and the account's together, both ways. If another device wrote meanwhile, the server
  // says so and sends its copy: that's brought in too, and it goes again.
  async send() {
    for (let i = 0; i < 4; i++) {
      const mine = local(), all = {}; for (const k of KEYS) { const v = merge(k, mine[k], this.srv[k]); if (v != null) all[k] = v; }
      for (const k of KEYS) if (all[k] !== mine[k]) store.set(KEY(k), all[k]);
      if (KEYS.every(k => all[k] === this.srv[k])) return;
      const r = await api('/api/party/book', { book: all, v: this.v }); if (!r || !r.book) return;
      this.srv = r.book; this.v = r.v; if (!r.stale) return;
    }
  },
  push() { if (!this.keep || this.busy || !this.srv) return; const s = JSON.stringify(local()); if (s === this.last) return; this.last = s; this.busy = true; this.send().catch(() => { this.last = null; }).finally(() => { this.busy = false; }); },

  /* ---- Stamps ---- */
  state() {
    const F = AX.Fishing && AX.Fishing.FISH || [], fish = json(store.get(KEY('fish'))) || {}, g = json(store.get(KEY('gifts'))) || {}, stars = json(store.get(KEY('mystars'))), n = k => +store.get(KEY(k)) || 0;
    let kinds = 0, caught = 0, big = null; F.forEach((f, i) => { const e = fish[i]; if (!Array.isArray(e) || !e[0]) return; kinds++; caught += +e[0] || 0; if (f[7] !== 'boot' && (!big || e[1] > big[1])) big = [f[0], e[1]]; });
    const boot = F.findIndex(f => f[7] === 'boot');
    return { kinds, caught, big, allFish: F.length || 99, boot: boot >= 0 && Array.isArray(fish[boot]) && fish[boot][0] > 0, stars: Array.isArray(stars) ? stars.length : 0, starList: Array.isArray(stars) ? stars : [],
      gifts: +g.n || 0, hats: Array.isArray(g.hats) ? g.hats.length : 0, allHats: AX.Winter && AX.Winter.HATS ? AX.Winter.HATS.length : 4, hatList: Array.isArray(g.hats) ? g.hats : [],
      groove: n('groove'), snowmen: n('snowmen'), hare: n('hare'), birdfed: n('birdfed'), birdhead: n('birdhead'), rocket: n('rocket'), sparkler: n('sparkler'), skated: n('skated'), bandsongs: n('bandsongs') };
  },
  got() { return json(store.get(KEY('stamps'))) || {}; },
  // New stamps since the last look. The first look in a browser (or after a book arrived from another device) just takes note.
  check(quiet) {
    const s = this.state(), got = this.got(), day = floor(Date.now() / 864e5), fresh = [];
    for (const st of STAMPS) if (!got[st[0]] && st[6] && st[6](s)) { got[st[0]] = day; fresh.push(st); }
    if (quiet && store.get(KEY('stamps')) == null) { store.set(KEY('stamps'), JSON.stringify(got)); store.set(SEEN, String(Object.keys(got).length)); return; }
    if (!fresh.length) return; store.set(KEY('stamps'), JSON.stringify(got)); fresh.forEach(st => this.pop(st)); this.dot();
  },
  mark(id) {
    const st = STAMPS.find(x => x[0] === id), got = this.got(); if (!st || got[id]) return;
    got[id] = floor(Date.now() / 864e5); store.set(KEY('stamps'), JSON.stringify(got)); if (this.pl) { this.pop(st); this.dot(); }
  },
  dot() { if (!this.btn) return; const n = Object.keys(this.got()).length - (+store.get(SEEN) || 0); this.btn.classList.toggle('new', n > 0); this.btn.setAttribute('aria-label', n > 0 ? `Planet book, ${n} new` : 'Planet book'); },
  pop(st) {
    const pl = this.pl; if (!pl || !pl.el) return; this.queue.push(st); if (this.queue.length > 1) return;
    const next = () => {
      const s = this.queue[0]; if (!s || !this.pl) { this.queue = []; return; }
      if (this.popEl) this.popEl.remove();
      const all = STAMPS.length, have = Object.keys(this.got()).length, e = this.popEl = document.createElement('button'); e.type = 'button'; e.className = 'pb-pop';
      e.innerHTML = `${stampPic(s, true, ' big')}<span><small>New stamp · ${have} of ${all}</small><b>${esc(s[1])}</b></span>`;
      e.addEventListener('click', () => this.show('stamps')); pl.el.appendChild(e); pl.live(`New stamp in your planet book: ${s[1]}`);
      if (pl.Sound) pl.Sound.chord([587.33, 739.99, 880, 1174.66], .075, .55); haptic(30);
      void e.offsetWidth; e.classList.add('on');
      this.popT = setTimeout(() => { e.classList.remove('on'); e.classList.add('out'); this.popT = setTimeout(() => { e.remove(); if (this.popEl === e) this.popEl = null; this.queue.shift(); next(); }, 380); }, 3400);
    };
    next();
  },

  /* ---- The book ---- */
  show(page) {
    const pl = this.pl; if (!pl || !pl.w) return;
    if (pl.panel === 'book' && (!page || page === this.page)) { pl.sidebar(null); return; }
    if (page) this.page = page; this.check(); pl.sidebar('book', 'Planet book', '<div class="pb"></div>'); this.draw();
    store.set(SEEN, String(Object.keys(this.got()).length)); this.dot();
  },
  draw() {
    const pl = this.pl, el = pl && pl.panel === 'book' && pl.side.querySelector('.pb'); if (!el) return;
    const tabs = [['stamps', 'Stamps'], ['fish', 'Fish'], ['records', 'Records']].filter(t => t[0] !== 'fish' || AX.Fishing);
    el.innerHTML = `<div class="pb-tabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" data-pb="${k}" aria-selected="${this.page === k}">${n}</button>`).join('')}</div><div class="pb-page" role="tabpanel">${this.page === 'fish' && AX.Fishing ? AX.Fishing.page() : this.page === 'records' ? this.records() : this.stamps()}</div>`;
    el.querySelectorAll('[data-pb]').forEach(b => b.addEventListener('click', () => { this.page = b.dataset.pb; this.draw(); const t = el.querySelector(`[data-pb="${this.page}"]`); if (t) t.focus({ preventScroll: true }); }));
  },
  where() { return this.keep ? 'Kept with your account, on every device.' : 'Kept in this browser.'; },
  stamps() {
    const got = this.got(), n = STAMPS.filter(s => got[s[0]]).length, winter = AX.Winter && AX.Winter.season && AX.Winter.season(), day = floor(Date.now() / 864e5);
    const when = d => d === day ? 'Today' : d === day - 1 ? 'Yesterday' : new Date(d * 864e5).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `<div class="pb-bar"><b>${n} of ${STAMPS.length}</b><span style="--p:${(n / STAMPS.length * 100).toFixed(1)}%"></span></div><p class="pb-where">${this.where()}</p>`
      + `<div class="pb-grid">${STAMPS.map(s => { const g = got[s[0]]; return `<div class="${g ? 'got' : 'off'}">${stampPic(s, g)}<b>${g ? esc(s[1]) : '?'}</b><small>${g ? when(g) : esc(s[2]) + (s[5] && !winter ? ' (in winter)' : '')}</small></div>`; }).join('')}</div>`;
  },
  records() {
    const s = this.state(), HATS = AX.Winter && AX.Winter.HATS || [], rows = [
      ['Best streak on the beat', s.groove ? `${s.groove} steps` : '–'], ['Fish caught', s.caught ? `${s.caught}, ${s.kinds} ${s.kinds === 1 ? 'kind' : 'kinds'}` : '–'],
      ['Biggest fish', s.big ? `${esc(s.big[0])}, ${s.big[1]} cm` : '–'], ['Presents opened', s.gifts || '–'], ['Snowmen built', s.snowmen || '–'],
      ['Birds fed', s.birdfed ? `${s.birdfed} ${s.birdfed === 1 ? 'time' : 'times'}` : '–'], ['A bird on your head', s.birdhead ? `${s.birdhead} ${s.birdhead === 1 ? 'time' : 'times'}` : '–'],
      ['The hare followed you', s.hare ? `${s.hare} ${s.hare === 1 ? 'time' : 'times'}` : '–'], ['Songs played on stage', s.bandsongs || '–']];
    // Your stars, seen from above the planet's top: the ones caught last shine brightest.
    const list = s.starList, dots = list.map((v, i) => { const [x, y, z] = v.map(c => c / 1000), a = atan2(z, x), d = min(1, Math.acos(Math.max(-1, Math.min(1, y))) / PI) * 46, k = .45 + .55 * (i + 1) / list.length;
      return `<circle cx="${(50 + Math.cos(a) * d).toFixed(1)}" cy="${(50 + Math.sin(a) * d).toFixed(1)}" r="${(1.1 + k * 1.4).toFixed(2)}" opacity="${k.toFixed(2)}"/>`; }).join('');
    return `<div class="pb-sky"><svg viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="pbsky"><stop offset="0" stop-color="#2b2a5e"/><stop offset="1" stop-color="#0e0d24"/></radialGradient></defs><circle cx="50" cy="50" r="49" fill="url(#pbsky)"/><g fill="#fff6d6">${dots}</g></svg>`
      + `<p><b>${s.stars ? `${s.stars} ${s.stars === 1 ? 'star' : 'stars'} of your own` : 'No stars of your own yet'}</b>${s.stars ? 'They shine in the planet\'s night sky.' : 'Catch a falling star at night and it stays in the sky for you.'}</p></div>`
      + (HATS.length ? `<h4>Hats from presents</h4><div class="pb-hats">${HATS.map(h => { const has = s.hatList.includes(h[1]); return `<div class="${has ? 'got' : 'off'}">${stampPic(['', '', '', 'hat', has ? '#ff8fd0' : '#888'], has)}<small>${has ? esc(h[2]) : 'Not found yet'}</small></div>`; }).join('')}</div>` : '')
      + `<h4>Records</h4><dl class="pb-rec">${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl><p class="pb-where">${this.where()}</p>`;
  },
};

const css = `
#planet .pb-btn { position: relative; } #planet .pb-btn svg { width: 22px; height: 22px; } #planet .pb-btn i { position: absolute; top: 6px; right: 6px; width: 8px; height: 8px; border-radius: 50%; background: #ff5a7a; box-shadow: 0 0 0 2px rgba(18,18,34,.8); display: none; } #planet .pb-btn.new i { display: block; }
#planet .pb-tabs { display: flex; gap: 4px; padding: 4px; margin: 2px 0 14px; border-radius: 22px; background: rgba(255,255,255,.08); position: sticky; top: 0; z-index: 1; backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); }
#planet .pb-tabs button { flex: 1; height: 36px; border-radius: 18px; font-weight: 700; font-size: 14px; opacity: .75; } #planet .pb-tabs button:not([aria-selected="true"]):hover { opacity: 1; background: rgba(255,255,255,.08); } #planet .pb-tabs button[aria-selected="true"] { background: #ffd166; color: #3a2b10; opacity: 1; }
.pb-bar { display: flex; align-items: center; gap: 12px; } .pb-bar b { white-space: nowrap; font-size: 15px; } .pb-bar span { flex: 1; height: 8px; border-radius: 4px; background: linear-gradient(90deg, #ffd166, #ff8fd0) 0 0 / var(--p) 100% no-repeat, rgba(255,255,255,.12); }
#planet .pb-where { margin: 6px 0 14px; font-size: 12.5px; opacity: .65; }
.pb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; } .pb-grid > div { display: grid; justify-items: center; align-content: start; text-align: center; gap: 3px; padding: 12px 6px 10px; border-radius: 16px; background: rgba(255,255,255,.07); }
.pb-grid > .got { background: rgba(255,255,255,.12); } .pb-grid b { font-size: 13.5px; line-height: 1.25; margin-top: 4px; } .pb-grid small { font-size: 12px; line-height: 1.3; opacity: .72; } .pb-grid .off b { opacity: .55; }
.pb-st { --c: #ffd166; width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; flex: none; color: #1b1830; background: radial-gradient(circle at 35% 30%, rgba(255,255,255,.55), transparent 55%), var(--c); box-shadow: 0 0 0 3px rgba(255,255,255,.9), 0 0 0 5px var(--c), 0 6px 16px rgba(0,0,0,.35); transform: rotate(-6deg); }
#planet .pb-st svg { width: 30px; height: 30px; } .pb-st.off { background: rgba(255,255,255,.06); color: rgba(255,255,255,.4); box-shadow: 0 0 0 2px rgba(255,255,255,.18) inset; transform: none; } .pb-grid .got:nth-child(even) .pb-st { transform: rotate(5deg); }
.pb-st.big { width: 64px; height: 64px; } #planet .pb-st.big svg { width: 36px; height: 36px; }
#planet .pb-pop { position: absolute; left: 50%; top: max(112px, calc(var(--pl-t) + 104px)); z-index: 6; display: flex; align-items: center; gap: 16px; padding: 12px 24px 12px 14px; border-radius: 46px; background: rgba(20,19,38,.82); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px) saturate(1.4); box-shadow: 0 12px 40px rgba(0,0,0,.4), 0 0 0 1px rgba(255,255,255,.12) inset; text-align: left; transform: translate(-50%, -16px); opacity: 0; transition: opacity .3s, transform .38s cubic-bezier(.2,1.4,.4,1); pointer-events: auto; }
#planet .pb-pop.on { opacity: 1; transform: translate(-50%, 0); } #planet .pb-pop.out { opacity: 0; transform: translate(-50%, -10px); }
#planet .pb-pop.on .pb-st { animation: pb-slam .55s cubic-bezier(.3,1.5,.5,1) both; } #planet .pb-pop span:last-child { display: grid; gap: 1px; } #planet .pb-pop small { font-size: 12.5px; opacity: .75; font-weight: 600; white-space: nowrap; } #planet .pb-pop b { font-size: 18px; }
@keyframes pb-slam { 0% { transform: scale(1.9) rotate(-28deg); opacity: 0; } 55% { transform: scale(.9) rotate(-4deg); opacity: 1; } 100% { transform: scale(1) rotate(-6deg); } }
.pb-sky { display: flex; gap: 14px; align-items: center; margin-bottom: 8px; } #planet .pb-sky svg { width: 112px; height: 112px; flex: none; filter: drop-shadow(0 6px 18px rgba(80,70,200,.35)); } .pb-sky p { margin: 0; display: grid; gap: 3px; font-size: 13.5px; line-height: 1.4; } .pb-sky p b { font-size: 15px; }
.pb-hats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; } .pb-hats > div { display: grid; justify-items: center; gap: 8px; text-align: center; padding: 10px 2px 8px; } .pb-hats .pb-st { width: 44px; height: 44px; } #planet .pb-hats .pb-st svg { width: 26px; height: 26px; } .pb-hats small { font-size: 12px; line-height: 1.25; opacity: .8; } .pb-hats .off small { opacity: .5; }
.pb-rec { margin: 0; display: grid; gap: 2px; } .pb-rec div { display: flex; justify-content: space-between; gap: 12px; padding: 9px 2px; border-bottom: 1px solid rgba(255,255,255,.08); } .pb-rec dt { opacity: .78; } .pb-rec dd { margin: 0; font-weight: 700; text-align: right; }
@media (max-width: 600px) { #planet .pb-pop { top: max(104px, calc(var(--pl-t) + 98px)); padding: 10px 20px 10px 12px; max-width: calc(100% - 32px); box-sizing: border-box; } #planet .pb-pop b { font-size: 16px; } }
@media (max-width: 420px) { #planet .pl-r .pb-btn { width: 32px; } }
@media (prefers-reduced-motion: reduce) { #planet .pb-pop, #planet .pb-pop.on, #planet .pb-pop.out { transition: opacity .2s; transform: translate(-50%, 0); } #planet .pb-pop.on .pb-st { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.PlanetBook = Book;
})();
