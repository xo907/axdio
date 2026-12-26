/* Axdio — Listening parties (loaded after core.js and social.js).
   Everyone in a party hears the same moment of the same song. The server keeps the party clock
   (what's playing, from where, since when); this file follows it: it loads the party's song, keeps
   the local player within a few tens of milliseconds of the party (nudging the playback rate, or
   seeking when far off), and routes the player's controls to the party while you're in one.
   Both apps show the same party panel (Party.render) and floating reactions.
   The server restarts for every update, and keeps the party meanwhile: this file waits for it (Party.wire), and tells
   when a page is older than its server (Party.onVersion). */
(() => {
'use strict';
const AX = window.AX;
if (!AX || AX.Party) return;
const { UI, api, L, LS, U, P, D, S, esc, ic, img, coverUrl, count, clamp, fmt, feat, makeCtx, load, play, pause, curTrack, trackChanged, haptic, SITE, Src } = AX;
const on = () => !!U.token && feat('party');
// A party's song as a track of the player: the library's, or one the party sent along in `items`: an External song (a
// library source's), or a library song this listener doesn't have. Those play for everyone while they're in the party.
const trackOf = rel => {
  if (!rel) return null;
  const t = L.byRel.get(rel);
  if (t) return t;
  const it = Party.v && Party.v.items && Party.v.items[rel];
  return it && it.src && Src ? Src.track(it) : null;
};
// What the server needs to know about the External songs among some tracks (their title, artists and artwork).
const itemsOf = tracks => {
  const items = {};
  for (const t of tracks) if (t && t.ext && t.item && Object.keys(items).length < 500) items[t.rel] = t.item;
  return items;
};
const rowCover = t => img(coverUrl(t.rel, 96));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// No answer, or somebody else's (a proxy in front of a server that's restarting): the server is away.
const cut = e => !e.status || [502, 503, 504].includes(e.status) || e.status >= 520 || (e.status === 404 && /^Request failed/.test(e.message));
const BLIP = /^(Failed to fetch|Load failed|NetworkError|The network connection|The Internet connection|Request failed \((404|50[234]|52\d|530)\))/;
// The version of this page's scripts, as in the address they came from.
const MINE = (() => { try { return new URL(document.currentScript.src).searchParams.get('v') || ''; } catch (e) { return ''; } })();
// What this tab remembers when its page is loaded again: the party it's in and whether on the planet, one it left that
// the server hasn't heard of yet, the version it was loaded again for, and how often lately.
const tab = {
  get(k) { try { return JSON.parse(sessionStorage.getItem('axdio_party_' + k) || 'null'); } catch (e) { return null; } },
  set(k, v) { try { if (v) sessionStorage.setItem('axdio_party_' + k, JSON.stringify(v)); else sessionStorage.removeItem('axdio_party_' + k); } catch (e) { /* no storage */ } },
};
// There are two planets for now: the new one (web/app/planetdoor.js) opens in a browser that has once been given an address
// with ?planet=next, until it gets one with ?planet=old.
const NEXT = 'axdio_planet_next', which = new URLSearchParams(location.search).get('planet');
if (which === 'next') LS.set(NEXT, 1); else if (which === 'old') LS.del(NEXT);
const next = () => which === 'next' || (which !== 'old' && LS.get(NEXT, 0) === 1);
// Web addresses in a chat message become links (the text is escaped first).
const linkify = s => s.replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
const agoText = AX.agoText || (() => '');
// @mentions: "@ana" names a member by username; guests (no username to type) by their name without spaces.
const AT_RE = /(^|[\s(])@([\p{L}\p{N}_~](?:[\p{L}\p{N}_.~-]{0,38}[\p{L}\p{N}_~])?)/gu;
const atName = m => m.guest ? String(m.display_name || '').replace(/\s*\(guest\)$/, '').replace(/[^\p{L}\p{N}_.~-]/gu, '') : m.username;
const atWho = (members, t) => { t = t.toLowerCase(); return (members || []).find(m => m.username.toLowerCase() === t || atName(m).toLowerCase() === t); };
const mentions = (members, text, u) => { AT_RE.lastIndex = 0; for (const x of String(text || '').matchAll(AT_RE)) { const m = atWho(members, x[2]); if (m && m.username === u) return true; } return false; };
const atText = (members, text) => String(text).replace(AT_RE, (all, pre, t) => { const m = atWho(members, t); return m ? pre + '@' + String(m.display_name || t).replace(/\s*\(guest\)$/, '') : all; });
const atMark = (members, html) => html.replace(AT_RE, (all, pre, t) => { const m = atWho(members, t); return m ? `${pre}<span class="pc-at${m.username === U.username ? ' me' : ''}" title="@${esc(atName(m))}">@${esc(String(m.display_name || t).replace(/\s*\(guest\)$/, ''))}</span>` : all; });
// A song shared in the chat: plain text that reads well anywhere ("🎵 Title — Artist", the phone app's chat shows it as it
// is), marked by an invisible separator in front. Each listener finds it in their own library by its title and artist.
const SONG = '\u2063\u{1F3B5} ';
const songText = t => (SONG + String(t.title).replace(/\s+/g, ' ') + ' — ' + String(t.artist).replace(/\s+/g, ' ')).slice(0, 300);
const songCache = new Map();
const songOf = text => {
  if (typeof text !== 'string' || !text.startsWith(SONG)) return null;
  const body = text.slice(SONG.length), cut = body.lastIndexOf(' — ');
  if (cut <= 0) return null;
  const key = L.tracks.length + '|' + body;
  if (songCache.has(key)) return songCache.get(key);
  const title = body.slice(0, cut).trim(), artist = body.slice(cut + 3).trim(), nt = AX.norm(title), na = AX.norm(artist);
  let t = null;
  for (const x of L.tracks) if (!x.radio && !x.pod && !x.book && AX.norm(x.title) === nt && AX.norm(x.artist) === na && (!t || t.ext)) { t = x; if (!x.ext) break; }
  const r = { title, artist, t };
  if (songCache.size > 200) songCache.clear();
  songCache.set(key, r);
  return r;
};

/* ---- Server clock: the smallest-delay samples are the most accurate ---- */
const Clock = {
  samples: [], offset: 0,
  add(srvNow, t0, t1) {
    const rtt = t1 - t0;
    this.samples.push({ rtt, off: srvNow * 1000 - (t0 + t1) / 2 });
    if (this.samples.length > 12) this.samples.shift();
    this.offset = this.samples.reduce((b, s) => (s.rtt < b.rtt ? s : b)).off;
  },
  now() { return (Date.now() + this.offset) / 1000; },
};

/* ---- One quiet line at the top of the page: the server is away for a moment, or has a new version ---- */
const Line = {
  el: null,
  show(text, o = {}) {
    if (!this.el) { this.el = document.createElement('div'); this.el.id = 'axdio-line'; this.el.setAttribute('role', 'status'); document.body.appendChild(this.el); }
    const el = this.el, key = text + (o.button || ''); clearTimeout(this.t);
    if (el.dataset.k !== key) {
      el.dataset.k = key; el.innerHTML = `<span>${esc(text)}</span>${o.dots ? '<i class="party-dots"><b></b><b></b><b></b></i>' : ''}${o.button ? `<button type="button" class="go">${esc(o.button)}</button><button type="button" class="no" aria-label="Later">${ic('close', 'sm')}</button>` : ''}`;
      if (o.button) { el.querySelector('.go').onclick = o.act; el.querySelector('.no').onclick = () => { this.hide(); o.later(); }; }
    }
    requestAnimationFrame(() => el.classList.add('on'));
    if (o.ms) this.t = setTimeout(() => this.hide(), o.ms);
  },
  hide() { clearTimeout(this.t); if (this.el) { this.el.classList.remove('on'); this.el.dataset.k = ''; } },
  get on() { return !!this.el && this.el.classList.contains('on'); },
};

const LATER = new Set(['add', 'chat', 'remove', 'move', 'settings', 'kick', 'host']);       // asked for while the server is away: done when it's back
const Party = {
  v: null, rev: -1, loopId: 0, seen: new Set(), item: null, blocked: false, lastErr: '', tab: 'queue', live: [], busy: false,
  keys: new Map(), plain: new Map(), keying: false, rekey: false, unread: 0, atMe: 0, emo: false, at: null,
  get active() { return !!(this.v && !this.v.ended); },
  track() { return this.v ? trackOf(this.v.state.rel) : null; },
  now() { return Clock.now(); },                            // the server's clock, in seconds

  /* ---- The planet (planet.js): fetched when first opened, it brings a 3D engine along ---- */
  async planet() {
    if (this.landing) return;
    this.landing = true; this.paint();
    try {
      if (!this.v) await this.create();
      if (!this.active) return;
      for (const [have, src] of next() ? [[() => AX.Planet, '/web/app/planetdoor.js?v=1.0.0']] : [[() => window.THREE, '/web/app/three.js?v=1.0.0'], [() => window.AXStage, '/web/app/stage.js?v=1.0.0'], [() => window.AXAvatar, '/web/app/avatar.js?v=1.0.0'], [() => AX.World, '/web/app/world.js?v=1.0.0'], [() => AX.Games, '/web/app/games.js?v=1.0.0'], [() => AX.Fishing, '/web/app/fishing.js?v=1.0.0'], [() => AX.Winter, '/web/app/winter.js?v=1.0.0'], [() => AX.Fireworks, '/web/app/fireworks.js?v=1.0.0'], [() => AX.Photo, '/web/app/photo.js?v=1.0.0'], [() => AX.Stars, '/web/app/stars.js?v=1.0.0'], [() => AX.Groove, '/web/app/groove.js?v=1.0.0'], [() => AX.Band, '/web/app/band.js?v=1.0.0'], [() => AX.Birds, '/web/app/birds.js?v=1.0.0'], [() => AX.Owl, '/web/app/owl.js?v=1.0.0'], [() => AX.Weather, '/web/app/weather.js?v=1.0.0'], [() => AX.Balloon, '/web/app/balloon.js?v=1.0.0'], [() => AX.PlanetBook, '/web/app/planetbook.js?v=1.0.0'], [() => window.AXArenaSim, '/web/app/arenasim.js?v=1.0.0'], [() => window.AXGuns, '/web/app/arenaguns.js?v=1.0.0'], [() => window.AXGunSound, '/web/app/arenasnd.js?v=1.0.0'], [() => window.AXArenaRadar, '/web/app/arenaradar.js?v=1.0.0'], [() => window.AXArenaMedals, '/web/app/arenamedals.js?v=1.0.0'], [() => window.AXArenaCam, '/web/app/arenacam.js?v=1.0.0'], [() => AX.ArenaMap, '/web/app/arenamap.js?v=1.0.0'], [() => AX.Arena, '/web/app/arena.js?v=1.0.0'], [() => AX.Planet, '/web/app/planet.js?v=1.0.0']]) {
        if (have()) continue;
        await new Promise((ok, no) => { const el = Object.assign(document.createElement('script'), { src }); el.onload = ok; el.onerror = () => { el.remove(); no(new Error("The planet couldn't be loaded. Check your connection and try again")); }; document.head.appendChild(el); });
      }
      if (AX.Planet) await AX.Planet.show();
    } catch (e) { UI.toast(e.message); }
    finally { this.landing = false; this.paint(); }
  },

  /* ---- Joining and leaving ---- */
  async refresh() {
    if (!on() || (this.v && this.wire === 'lost')) return;
    try {
      const t0 = Date.now(), d = await api('/api/party'), t1 = Date.now();
      this.away = false; this.live = d.live || [];
      if (d.party && d.party.id === tab.get('gone')) { if (!this.saying) this.bye(d.party.id); d.party = null; }
      if (d.party) { Clock.add(d.party.now, t0, t1); this.enter(d.party); this.found(); }
      else if (this.v) this.left('');
      this.paint();
    } catch (e) { this.away = cut(e); }
  },
  async create() {
    const t = curTrack();
    const tracks = t ? [t, ...(P.queue.length ? P.queue : (AX.upcoming(50).map(x => x.id))).map(id => L.tracks[id])].filter(x => x && !x.radio && !x.pod) : [];
    const queue = tracks.map(x => x.rel);
    try {
      const t0 = Date.now(), v = await api('/api/party', { queue, items: itemsOf(tracks), pos: t ? (D.a.currentTime || 0) : 0 }), t1 = Date.now();
      Clock.add(v.now, t0, t1);
      this.enter(v);
      UI.toast('Your listening party is on. Share the invite link!');
    } catch (e) { UI.toast(e.message); }
  },
  /* `planet`: the invite came from there, so that's where it leads. */
  async join(code, id, planet) {
    try {
      const t0 = Date.now(), v = await api('/api/party/join', code ? { code } : { id }), t1 = Date.now();
      Clock.add(v.now, t0, t1);
      this.enter(v);
      UI.toast(`You joined ${v.name}`);
      if (planet && feat('planet')) await this.planet();
      if (UI.openParty && !(AX.Planet && AX.Planet.open)) UI.openParty();
    } catch (e) { UI.toast(e.message); if (UI.openParty) UI.openParty(); }
  },
  // Without an account: the invite link's page (partyguest.js) did the asking.
  admit(v, t0, t1) { Clock.add(v.now, t0, t1); this.enter(v); },
  // On the planet, an invitation to the planet.
  link() { return `${SITE.public_url || location.origin}/party/${this.v.code}${AX.Planet && AX.Planet.open ? '?planet=1' : ''}`; },
  async invite() {
    const url = this.link();
    try { if (navigator.share && /Android|iPhone|iPad/.test(navigator.userAgent)) await navigator.share({ title: this.v.name, text: 'Listen with me on Axdio', url }); else { await navigator.clipboard.writeText(url); UI.toast('Invite link copied'); } }
    catch (x) { if (x.name !== 'AbortError') UI.toast(`Party code: ${this.v.code}`); }
  },
  async leave(end) {
    if (!this.v) return;
    const id = this.v.id, op = end ? 'end' : 'leave';
    await Promise.race([api(`/api/party/${id}`, { op }).catch(e => { if (cut(e)) this.bye(id, op); }), sleep(3000)]);     // (or gone already)
    this.left(end ? 'You ended the party' : 'You left the party');
  },
  // Left while the server was away: it's told as soon as it's there, and until then the party doesn't come back here.
  async bye(id, op = 'leave') {
    tab.set('gone', id); this.saying = true;
    for (let n = 0; n < 100; n++) { try { await this.rest(n); await api(`/api/party/${id}`, { op }); break; } catch (e) { if (!cut(e)) break; } }
    tab.set('gone', null); this.saying = false;
  },
  enter(v) {
    const first = !this.v || this.v.id !== v.id;
    if (first) { this.seen = new Set((v.feed || []).map(f => f.id)); this.item = null; this.log = new Map(); this.readBack(v.id); }
    const was = tab.get('here'); tab.set('here', { id: v.id, planet: !!was && was.id === v.id && was.planet });
    AX.setPartyHook(HOOK); this.quieten(true);
    this.apply(v);
    if (first) this.loop(v.id);
  },
  // On the planet, or not any more (planet.js tells): a page that's loaded again goes back there.
  onPlanet(on) { if (this.v) tab.set('here', { id: this.v.id, planet: on }); if (!on && this.fresh) setTimeout(() => this.offer(), 900); },
  /* Everything said while the party lasts: the updates carry only the latest, the rest is asked for once on joining. */
  log: new Map(),
  keep(list) { for (const f of list || []) if (f.kind === 'chat' && !this.log.has(f.id)) this.log.set(f.id, f); },
  get chat() { return [...this.log.values()].sort((a, b) => a.at - b.at); },
  async readBack(id) {
    try {
      const d = await api(`/api/party/${id}/chat`); if (!this.v || this.v.id !== id) return;
      this.keep(d.chat); this.wraps = d.wraps || {}; this.paint(); this.syncKey();
    } catch (e) { /* an older server: what's arrived since */ }
  },
  left(msg) {
    this.loopId++;
    const wasActive = !!this.v;
    this.v = null; this.rev = -1; this.item = null; this.blocked = false; this.wish = ''; this.wraps = {};
    tab.set('here', null); this.found(true); this.quieten(false);
    AX.setPartyHook(null);
    D.els.forEach(el => { el.playbackRate = 1; });
    Src.unlend();
    if (wasActive && msg) UI.toast(msg);
    document.body.classList.remove('in-party');
    this.paint();
  },
  async loop(id) {
    const my = ++this.loopId, here = () => my === this.loopId && !!this.v && this.v.id === id;
    let fails = 0;
    while (here()) {
      let v;
      try {
        v = await Promise.race([api(`/api/party/${id}/wait?rev=${fails ? '-1' + this.where() : this.rev}`), sleep(45000).then(() => { throw new Error('slow'); }), new Promise((ok, no) => { this.ask = no; })]);
        // What was pressed here meanwhile counts for everyone, before the party is followed again.
        if (fails && this.wish) { const w = this.wish; this.wish = ''; if (v.can_control && v.state.rel && v.state.playing !== (w === 'resume')) v = await api(`/api/party/${id}`, { op: w }).catch(() => v); }
      } catch (e) {
        if (!here()) return;
        if (e.status === 410) { this.left('The party has ended'); return; }
        if (e.status === 401 || e.status === 403) { this.left(''); return; }
        this.lose();
        await this.rest(fails++);
        continue;
      }
      if (!here()) return;
      try { this.apply(v, true); } catch (e) { console.error(e); await sleep(1000); }
      fails = 0; this.found();
    }
  },

  /* ---- The server is away: a restart, an update, no network ----
     Party.wire is 'ok' or 'lost'. The music goes on from what's loaded, the planet stays open, and one quiet line says
     so. onLink(fn): fn('lost'), fn('back') when the party is followed again, and fn('ok') a moment later; when it
     returns true for 'lost', it says so itself and the line stays away. Returns how to stop listening. */
  wire: 'ok', wires: new Set(), backs: [], away: false,
  onLink(fn) { this.wires.add(fn); if (this.wire === 'lost') fn('lost'); return () => this.wires.delete(fn); },
  tell(set, x) { let own = false; for (const fn of [...set]) try { own = fn(x) === true || own; } catch (e) { console.error(e); } return own; },
  lose() {
    if (this.wire === 'lost') return;
    this.wire = 'lost'; this.lostAt = performance.now();
    this.owned = this.tell(this.wires, 'lost');
    if (!this.owned) this.lineT = setTimeout(() => this.nudge(), 2000);          // a moment without it needs no words
    if (this.ask) this.ask(new Error('ask again'));
    if (D.a.ended) this.goOn();
  },
  // Somebody pressed something that has to wait.
  nudge() { if (this.wire === 'lost' && !this.owned) Line.show('Reconnecting', { dots: true }); },
  found(quiet) {
    if (this.wire !== 'lost') return;
    this.wire = 'ok'; clearTimeout(this.lineT); P.errors = 0;
    this.backs.splice(0).forEach(ok => ok());
    if (Line.on) quiet ? Line.hide() : Line.show('Back again', { ms: 1800 });
    if (quiet) { this.tell(this.wires, 'ok'); return; }
    if (performance.now() - this.lostAt > 30000 && this.v) this.readBack(this.v.id);
    this.tell(this.wires, 'back');
    // A song that couldn't load meanwhile, or stopped half way and doesn't go on by itself.
    const again = () => { if (this.active && this.wire === 'ok' && this.v.state.playing && !this.blocked && (D.a.error || D.a.readyState < 3)) { this.item = null; this.follow(); } };
    if (D.a.error) again(); else setTimeout(again, 4000);
    setTimeout(() => { if (this.wire === 'ok') { this.tell(this.wires, 'ok'); this.offer(); } }, 2200);
  },
  back() { return this.wire === 'ok' ? Promise.resolve() : new Promise(ok => { this.backs.push(ok); }); },
  // The time until the next try: a second, then slowly up to five, and never the same for every page.
  rest(n) { return new Promise(ok => { const t = setTimeout(ok, Math.min(5000, 1000 * 1.35 ** n) * (.75 + Math.random() * .5)); this.hurry = () => { clearTimeout(t); ok(); }; }); },
  // Where the music is here, for a server that has been away (_party_settle in server.py): it goes on from there.
  where() {
    const st = this.v.state, t = trackOf(st.rel);
    return st.playing && !this.blocked && t && P.cur === t.id && this.item === st.item ? `&item=${encodeURIComponent(st.item)}&pos=${(D.a.currentTime || 0).toFixed(2)}` : '';
  },
  // The song is over and the server away: on to the next in the queue, as the server does too.
  goOn() {
    const v = this.v, q = v && v.queue[0]; if (!q || !v.state.playing) return;
    const t = trackOf(q.r), st = { ...v.state, rel: q.r, item: q.id, by: q.by, auto: !!q.auto, pos: 0, at: Clock.now(), dur: t && t.duration || 0 };
    this.v = { ...v, queue: v.queue.slice(1), queue_len: Math.max(0, v.queue_len - 1), state: st }; this.follow(); this.paint();
  },
  // Pressed while the server is away: heard here at once, and told when it's back.
  ownWay(op) {
    const st = this.v.state, on = op === 'resume'; if (!st.rel || !this.v.can_control) return;
    this.wish = op; this.v = { ...this.v, state: { ...st, playing: on, pos: Math.min(this.target(), st.dur || 1e9), at: Clock.now() } }; this.follow(); this.paint();
  },
  // Requests fail all over the page meanwhile, the games' and the arena's too: the line says it once, instead of a message for each.
  quieten(on) {
    if (on === !!this.loud) return;
    if (!on) { UI.toast = this.loud; this.loud = null; return; }
    const loud = this.loud = UI.toast;
    UI.toast = (m, ...more) => {
      if (this.wire === 'lost' && /isn't downloaded$/.test(m)) return;       // the next song, which comes when the server does
      if (!BLIP.test(m)) return loud(m, ...more);
      if (this.wire === 'lost') this.nudge(); else api('/api/version').then(() => loud("That didn't get through. Try again"), e => (cut(e) ? (this.lose(), this.nudge()) : loud(m, ...more)));
    };
  },

  /* ---- The server has a newer version than this page ----
     onVersion(fn): fn({ version, assets }) when it does, with the addresses of the scripts now ('/web/app/planet/main.js',
     …). When it returns true it takes care of it, and nothing is offered here until the planet closes. Party.version is
     the server's. A page is loaded anew by itself only when that takes nothing from anybody: nothing plays and nobody is
     looking. After it, everything is as before (Party.start). */
  version: '', fresh: null, versions: new Set(),
  onVersion(fn) { this.versions.add(fn); if (this.fresh) fn(this.fresh); return () => this.versions.delete(fn); },
  async news(version, app) {
    this.version = version || this.version;
    if (!app || !MINE || app === MINE || (this.fresh && this.fresh.app === app)) return;
    const f = this.fresh = { version, app, assets: {} };
    try { f.assets = (await api('/api/version')).assets || {}; } catch (e) { /* without the addresses */ }
    if (this.fresh !== f) return;
    this.handled = this.tell(this.versions, f); this.later = false; this.offer();
  },
  offer() {
    const on = !!(AX.Planet && AX.Planet.open) || document.body.classList.contains('on-planet');
    if (!this.fresh || this.later || this.wire === 'lost' || (this.handled && on) || window.AXGuest) return;      // (loading a guest's page again would end their visit)
    if (on && [AX.Games && AX.Games.at, AX.Arena && AX.Arena.on, AX.Band && AX.Band.on].some(Boolean)) return;    // not in the middle of a game: asked again soon
    Line.show('Axdio was updated', { button: 'Load it now', act: () => this.reload(), later: () => { this.later = true; } });
  },
  reload() { tab.set('for', this.fresh && this.fresh.app); location.reload(); },
  // Nothing plays, here or in the party, nobody looks at the page (or has touched it for a while) or is writing something.
  idle() {
    const el = document.activeElement, open = document.body.classList.contains('on-planet') || !!(AX.Planet && AX.Planet.open);
    return !open && !window.AXGuest && D.els.every(x => x.paused) && !(this.v && this.v.state.playing) && (document.hidden || performance.now() - touched > 180000)
      && !(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !document.querySelector('[role="dialog"]:not([hidden]) input, [contenteditable="true"]:focus');
  },
  async op(op, data = {}) {
    if (!this.v) return null;
    const id = this.v.id, here = () => !!this.v && this.v.id === id;       // another party may have begun before the answer is here
    if (this.wire === 'lost') {
      this.nudge();
      if (op === 'pause' || op === 'resume') this.ownWay(op);
      if (!LATER.has(op)) return null;
      await this.back(); if (!here()) return null;
    }
    try {
      const t0 = Date.now(), v = await api(`/api/party/${id}`, { op, ...data }), t1 = Date.now();
      if (v && v.id && here()) { Clock.add(v.now, t0, t1); this.apply(v); }
      return v;
    } catch (e) {
      if (e.status === 410) { if (here()) this.left('The party has ended'); return null; }
      if (cut(e)) { this.lose(); return this.op(op, data); }               // once it's back, or never
      UI.toast(e.message);
      return null;
    }
  },

  /* ---- Following the party ---- */
  apply(v, fromWait) {
    if (v.rev < this.rev && this.v && this.v.id === v.id) return;
    const prevV = this.v;
    this.news(v.version, v.app);
    this.v = v; this.rev = v.rev; this.tyAt = performance.now(); this.tyTick();
    document.body.classList.add('in-party');
    // Reactions and messages that arrived since last time.
    this.keep(v.feed);
    const fresh = (v.feed || []).filter(f => !this.seen.has(f.id));
    fresh.forEach(f => this.seen.add(f.id));
    if (prevV && prevV.id === v.id) fresh.forEach(f => this.announce(f));
    if (prevV && prevV.id === v.id && (this.tab !== 'chat' || !this.panelOpen())) this.unread += fresh.filter(f => f.kind === 'chat' && f.user !== U.username).length;
    this.follow();
    Src.unlend(v.items);                                  // songs that played or were taken off the queue
    this.syncKey();
    this.paint();
    if (fromWait && (!prevV || prevV.state.item !== v.state.item) && v.state.by && v.state.by !== U.username && v.state.rel) {
      const t = trackOf(v.state.rel);
      if (t && UI.toastQuiet) UI.toastQuiet(`${this.nameOf(v.state.by)} picked "${t.title}"`);
    }
  },
  target() {
    const st = this.v.state;
    return st.playing ? st.pos + (Clock.now() - st.at) : st.pos;
  },
  partyIds() {
    const v = this.v, st = v.state;
    const ids = [], items = [];
    const cur = trackOf(st.rel);
    if (cur) { ids.push(cur.id); items.push(st.item); }
    v.queue.forEach(q => { const t = trackOf(q.r); if (t) { ids.push(t.id); items.push(q.id); } });
    this.ctxItems = items;
    return ids;
  },
  follow() {
    const v = this.v, st = v.state;
    const ids = this.partyIds();
    // The party is the player's context, so the queue views show what's coming up in it.
    P.ctx = makeCtx('party', v.id, v.name, ids.length ? ids : [0]);
    P.order = P.ctx.ids.map((_, i) => i); P.pos = 0; P.fromQueue = false; P.queue = [];
    if (!st.rel) { if (!D.a.paused) pause(); UI.queue(); return; }
    const t = trackOf(st.rel);
    if (!t) { UI.toast("This party's song can't play here yet"); return; }
    const target = this.target();
    if (P.cur !== t.id || this.item !== st.item) {
      this.item = st.item;
      load(t.id, st.playing, target > 1.2 ? target : 0);
      if (st.playing) this.watchStart();
    } else if (st.playing && (D.a.paused || P.pending)) {
      if (Math.abs((D.a.currentTime || 0) - target) > .5) D.a.currentTime = target;
      play(); this.watchStart();
    } else if (!st.playing) {
      if (!D.a.paused) pause();
      if (isFinite(D.a.duration) && Math.abs((D.a.currentTime || 0) - target) > .4) D.a.currentTime = Math.min(target, D.a.duration - .2);
    }
    UI.queue();
  },
  // Browsers only start sound after a tap: if it didn't start, offer a button.
  watchStart() {
    clearTimeout(this._ws);
    this._ws = setTimeout(() => {
      const blocked = !!(this.v && this.v.state.playing && D.a.paused);
      if (blocked !== this.blocked) { this.blocked = blocked; this.paint(); }
    }, 1800);
  },
  listenAlong() { this.blocked = false; play(); this.follow(); this.paint(); },
  jumps: { item: null, from: 0, until: 0, wait: 3000, lead: 0, landed: true },
  drift() {
    if (!this.active) return;
    const st = this.v.state, el = D.a;
    if (!st.playing || el.paused || P.pending || el.readyState < 3 || !isFinite(el.duration)) { if (el.playbackRate !== 1) el.playbackRate = 1; return; }
    // On a slow connection a jump takes a while to load, and lands behind again: the next one aims that much further
    // ahead, and waits longer, instead of the song stopping again and again. Somebody seeking counts at once.
    const d = el.currentTime - this.target(), now = performance.now(), J = this.jumps, from = st.at - st.pos;
    if (J.item !== st.item || Math.abs(J.from - from) > .3) Object.assign(J, { item: st.item, from, until: 0, wait: 3000, landed: true });
    if (!J.landed) { J.landed = true; J.lead = clamp(J.lead - d, 0, 4); }
    if (Math.abs(d) > .45 && now >= J.until) {
      el.currentTime = clamp(this.target() + J.lead, 0, el.duration - .2); el.playbackRate = 1;
      J.until = now + J.wait; J.wait = Math.min(J.wait * 2, 30000); J.landed = false;
    }
    else if (Math.abs(d) > .025) el.playbackRate = clamp(1 - d * .6, .94, 1.06);
    else if (el.playbackRate !== 1) el.playbackRate = 1;
  },
  nameOf(u) {
    const m = this.v && this.v.members.find(x => x.username === u);
    return m ? m.display_name : u === U.username ? 'You' : u;
  },

  /* ---- Reactions and messages ---- */
  announce(f) {
    if (f.kind === 'chat' && f.user !== U.username) this.reveal(f).then(t => {
      if (!t || !this.v || !mentions(this.v.members, t, U.username)) return;
      haptic([12, 60, 12]);
      if (AX.Planet && AX.Planet.open) return;
      if (this.tab !== 'chat' || !this.panelOpen()) { this.atMe++; UI.toast(`${this.nameOf(f.user)} mentioned you: ${atText(this.v.members, t)}`); this.paint(); }
    });
    if (AX.Planet && AX.Planet.open && AX.Planet.heard(f)) return;         // shows over whoever it's from
    if (f.kind === 'react') float(f.emoji, f.user === U.username ? '' : this.nameOf(f.user));
    else if (f.kind === 'chat' && f.user !== U.username && !this.panelOpen()) this.reveal(f).then(t => { if (t && !mentions(this.v && this.v.members, t, U.username)) UI.toast(`${this.nameOf(f.user)}: ${t}`); });
    else if (f.kind === 'join' && f.user !== U.username) UI.toast(`${this.nameOf(f.user)} joined the party`);
  },
  panelOpen() { return !!document.querySelector('.party-ui[data-live]'); },

  /* ---- End-to-end encrypted chat ---- */
  // The chat key is made by the host (or the first member with private messages turned on), sealed for every member's
  // private-message key, and passed on to newcomers by whoever has it. A removed member means a new key.
  ctx(v) { return `${this.v.id}|${v}`; },
  aad(v, user) { return `axdio-pchat-v1|${this.v.id}|${v}|${user}`; },
  async syncKey() {
    const v = this.v, S2 = AX.Sealer;
    if (!v || !S2) return;
    // The page has just been loaded, and this browser's own keys aren't there yet.
    if (!S2.ready()) { if (AX.E2EE.state === 'off' && performance.now() < 60000) { clearTimeout(this.keyT); this.keyT = setTimeout(() => this.syncKey(), 500); } return; }
    if (this.keying) { this.rekey = true; return; }        // look again when the current round is done
    this.keying = true; this.rekey = false;
    try {
      for (const m of v.members) if (m.keys) await AX.E2EE.pin(m.username, m.keys);
      if (!v.keyv) { if (v.is_host || !v.members.some(m => m.host && m.keys)) await this.newKey(1); return; }
      const ctx = this.ctx(v.keyv);
      if (!this.keys.has(ctx) && v.my_wrap) { this.keys.set(ctx, await S2.unwrap(v.my_wrap, ctx)); this.paint(); }
      // What was said with earlier keys, for a page that's been loaded again.
      for (const [n, w] of Object.entries(this.wraps || {})) if (!this.keys.has(this.ctx(n))) { this.keys.set(this.ctx(n), await S2.unwrap(w, this.ctx(n))); this.paint(); }
      const raw = this.keys.get(ctx);
      const need = raw ? v.members.filter(m => m.keys && !v.wrapped.includes(m.username)) : [];
      if (need.length) {
        const wraps = {};
        for (const m of need) wraps[m.username] = await S2.wrap(m.username, m.keys, raw, ctx);
        await api(`/api/party/${v.id}`, { op: 'keys', v: v.keyv, wraps }).then(nv => nv && this.v && nv.id === this.v.id && this.apply(nv)).catch(() => {});
      }
    } catch (e) { /* tried again on the next update */ }
    finally { this.keying = false; if (this.rekey) { this.rekey = false; setTimeout(() => this.syncKey(), 0); } }
  },
  async newKey(ver) {
    const S2 = AX.Sealer, raw = S2.newKey(), ctx = this.ctx(ver), wraps = {};
    for (const m of this.v.members) if (m.keys) wraps[m.username] = await S2.wrap(m.username, m.keys, raw, ctx);
    if (!wraps[U.username]) return;
    this.keys.set(ctx, raw);
    const nv = await api(`/api/party/${this.v.id}`, { op: 'keys', v: ver, wraps }).catch(() => null);
    if (nv && this.v && nv.id === this.v.id) this.apply(nv);
  },
  // A chat message's text, or null when this device can't read it (sent before it had the key).
  async reveal(f) {
    if (this.plain.has(f.id)) return this.plain.get(f.id);
    const raw = this.keys.get(this.ctx(f.v));
    if (!raw) return undefined;
    let text = null;
    try { text = (await AX.Sealer.decrypt(raw, f, this.aad(f.v, f.user))).slice(0, 300); } catch (e) { /* not for this key */ }
    this.plain.set(f.id, text);
    return text;
  },
  async say(text, to) {
    const v = this.v, raw = v && this.keys.get(this.ctx(v.keyv));
    if (!raw) { UI.toast(AX.E2EE && AX.E2EE.state === 'ready' ? 'Getting the chat key from the party. Try again in a moment' : window.AXGuest ? "This browser can't do encrypted chat" : 'Party chat is end-to-end encrypted: turn on private messages in Messages to join in'); return false; }
    const box = await AX.Sealer.encrypt(raw, text, this.aad(v.keyv, U.username));
    const r = await this.op('chat', { v: v.keyv, iv: box.iv, ct: box.ct, ...(to ? { to } : {}) });
    const mine = r && (r.feed || []).find(f => f.kind === 'chat' && f.ct === box.ct);
    if (mine) { this.plain.set(mine.id, text); this.stick = true; this.paint(); this.stick = false; }      // your own message is always in view
    return !!r;
  },

  /* ---- Reactions on a chat message: tap a message (or its smiley) to pick one, double-tap for a heart ---- */
  reactsOn(f, text) {
    const rx = (this.v.rx || {})[f.id] || {}, list = Object.entries(rx).filter(([, us]) => us.length);
    const chips = list.map(([e, us]) => {
      const me = us.includes(U.username), names = us.map(u => u === U.username ? 'you' : this.nameOf(u)).join(', ');
      return `<button type="button" class="pc-rx${me ? ' on' : ''}${this.pop === f.id + e ? ' pop' : ''}" data-pa="rx" data-id="${f.id}" data-e="${e}" aria-pressed="${me}" aria-label="${e} ${us.length}, from ${esc(names)}" title="${esc(names)}">${e}${us.length > 1 ? `<b>${us.length}</b>` : ''}</button>`;
    }).join('');
    const pick = text && this.pick === f.id ? `<div class="pc-pick" role="group" aria-label="React or reply">${(this.v.reactions || []).map(e => `<button type="button" data-pa="rx" data-id="${f.id}" data-e="${e}" aria-label="React ${e}"${(rx[e] || []).includes(U.username) ? ' class="on"' : ''}>${e}</button>`).join('')}<button type="button" class="pc-rep" data-pa="reply" data-id="${f.id}">${ic('reply', 'sm')}Reply</button></div>` : '';
    return pick + (chips ? `<div class="pc-rxs">${chips}</div>` : '');
  },
  openPick(el, id) {
    this.pick = this.pick === id ? null : id; this.paint();
    const pk = el.querySelector('.pc-pick'); if (pk) pk.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  },
  toggleRx(id, e) {
    const v = this.v; if (!v) return;
    // Shown at once; the party's answer puts it right.
    const rx = v.rx = Object.assign({}, v.rx), cur = rx[id] = Object.assign({}, rx[id]), us = (cur[e] || []).slice();
    const i = us.indexOf(U.username);
    if (i >= 0) us.splice(i, 1); else { us.push(U.username); this.pop = id + e; setTimeout(() => { if (this.pop === id + e) this.pop = null; }, 600); }
    if (us.length) cur[e] = us; else delete cur[e];
    this.pick = null; this.paint();
    this.op('react', { emoji: e, to: id });
  },

  /* ---- Replies: a reply names the message it answers, and shows a bit of it ---- */
  quoteOf(id) {
    const f = this.log.get(id), text = f && this.plain.get(id);
    if (!f) return null;
    if (text === undefined) this.reveal(f).then(r => { if (r !== undefined) this.paint(); });
    return { name: f.user === U.username ? 'You' : this.nameOf(f.user), text: typeof text === 'string' ? text.replace(/\s+/g, ' ') : '' };
  },
  replyTo(el, id) {
    this.reply = id; this.pick = null; this.paint();
    for (const m of this.mounts) { const i = m.querySelector('#party-msg'); if (i && m.contains(el)) { i.focus(); break; } }
  },
  goTo(el, id) {
    const m = el.querySelector(`.pc-msg[data-mid="${id}"]`); if (!m) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    m.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    m.classList.remove('flash'); m.style.removeProperty('--fl'); void m.offsetWidth; m.classList.add('flash');
    this.flash = { id, until: performance.now() + 1400 };
    setTimeout(() => { if (this.flash && this.flash.id === id && this.flash.until <= performance.now() + 20) { this.flash = null; el.querySelectorAll('.pc-msg.flash').forEach(x => x.classList.remove('flash')); } }, 1400);
  },

  /* ---- "… is typing": only that somebody writes, never what ---- */
  typed(val) {
    const on = !!val.trim(), now = Date.now();
    if (this.tyOff || !this.v) return;
    if (on && now - (this.tySent || 0) > 3500) { this.tySent = now; this.tySay(true); }       // the server shows it for 6 s
    else if (!on && this.tySent) { this.tySent = 0; this.tySay(false); }
  },
  tySay(on) {
    const id = this.v.id;
    // Quietly: a hiccup here is no reason for a message, and a server that doesn't know it is simply not asked again.
    api(`/api/party/${id}`, { op: 'typing', on }).then(v => { if (v && v.id && this.v && this.v.id === id) this.apply(v); }, e => { if (e.status === 400) this.tyOff = true; });
  },
  typers() {
    const v = this.v, t = v && v.typing, at = this.tyAt || 0, now = performance.now();
    return t ? Object.keys(t).filter(u => at + t[u] * 1000 > now && v.members.some(m => m.username === u)) : [];
  },
  // Each name goes when its time is up, also when nothing else changes in the party.
  tyTick() {
    clearTimeout(this.tyT);
    const t = this.v && this.v.typing, now = performance.now();
    const ends = t ? Object.values(t).map(s => this.tyAt + s * 1000 - now).filter(ms => ms > 0) : [];
    if (ends.length) this.tyT = setTimeout(() => { this.paint(); this.tyTick(); }, Math.min(...ends) + 30);
  },
  typingLine(face) {
    const us = this.typers(); if (!us.length) return '';
    const v = this.v, names = us.map(u => this.nameOf(u)), m = v.members.find(x => x.username === us[0]);
    const text = names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : `${names.length} people are typing`;
    return `<div class="pc-ty"><span class="pc-av">${m ? face(m) : ''}</span><div class="pc-bub"><i class="party-dots"><b></b><b></b><b></b></i></div><span class="pc-tyt">${esc(text)}</span></div>`;
  },

  /* ---- @mentions: typing @ offers the people in the party ---- */
  atFind(box) {
    if (this.songs) { this.songFind(box.value); return; }
    const v = this.v, m = v && box.value.slice(0, box.selectionStart).match(/(?:^|[\s(])@([^\s@]{0,32})$/u);
    if (!m) { this.atShow(null); return; }
    const q = m[1].toLowerCase(), plain = s => String(s || '').toLowerCase();
    const list = v.members.filter(x => x.username !== U.username).map(x => {
      const n = plain(x.display_name), t = plain(atName(x));
      const r = !q ? 2 : t.startsWith(q) || n.startsWith(q) ? 0 : n.split(/\s+/).some(w => w.startsWith(q)) ? 1 : t.includes(q) || n.includes(q) ? 2 : -1;
      return { x, r };
    }).filter(o => o.r >= 0).sort((a, b) => a.r - b.r || plain(a.x.display_name).localeCompare(plain(b.x.display_name))).slice(0, 6).map(o => o.x);
    this.atShow(list.length ? { q: m[1], list, sel: 0 } : null);
  },
  atList() {
    if (!this.at) return '';
    if (this.at.k === 'song') return this.at.list.map((t, i) => `<button type="button" role="option" id="pc-at-${i}" tabindex="-1" aria-selected="${i === this.at.sel}" class="pc-sgo${i === this.at.sel ? ' on' : ''}" data-pa="at" data-i="${i}">${rowCover(t)}<b>${esc(t.title)}</b><small>${esc(t.artist)}</small></button>`).join('');
    return this.at.list.map((m, i) => `<button type="button" role="option" id="pc-at-${i}" tabindex="-1" aria-selected="${i === this.at.sel}" class="${i === this.at.sel ? 'on' : ''}" data-pa="at" data-i="${i}"><span class="party-face">${m.avatar ? img(m.avatar) : esc((m.display_name || '?')[0].toUpperCase())}</span><b>${esc(String(m.display_name).replace(/\s*\(guest\)$/, ''))}</b><small>@${esc(atName(m))}</small></button>`).join('');
  },
  atShow(at) {
    if (!at && !this.at) return;
    this.at = at;
    // Only the list and the box change: a redraw of the whole panel on each key would be wasteful.
    for (const el of this.mounts) {
      const l = el.querySelector('.pc-atl'), box = el.querySelector('#party-msg'); if (!l) continue;
      l.innerHTML = this.atList(); l.hidden = !at;
      if (box) { box.setAttribute('aria-expanded', String(!!at)); if (at) box.setAttribute('aria-activedescendant', 'pc-at-' + at.sel); else box.removeAttribute('aria-activedescendant'); }
    }
  },
  atKey(e, el) {
    const n = this.at.list.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.atShow(Object.assign({}, this.at, { sel: (this.at.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n })); return true; }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.atPick(el, this.at.sel); return true; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.atShow(null); return true; }
    return false;
  },
  atPick(el, i) {
    if (this.at && this.at.k === 'song') { this.songPick(el, i); return; }
    const m = this.at && this.at.list[i], box = el.querySelector('#party-msg'); if (!m || !box) { this.atShow(null); return; }
    const end = box.selectionStart, start = box.value.lastIndexOf('@', end - 1), ins = '@' + atName(m) + ' ';
    if (start < 0) { this.atShow(null); return; }
    const rest = box.value.slice(end).replace(/^[^\s@]*\s?/, '');                 // the rest of a word being typed over
    box.value = (box.value.slice(0, start) + ins + rest).slice(0, 300);
    const c = Math.min(start + ins.length, box.value.length);
    box.focus(); box.setSelectionRange(c, c);
    this.atShow(null); haptic(6);
  },

  /* ---- Share a song: the note button turns the box into a search of your library ---- */
  canChat() { const v = this.v; return !!(this.active && v.keyv && this.keys.get(this.ctx(v.keyv))); },
  songMode(el, on) {
    this.songs = on; this.sgNone = false; this.atShow(null);
    const box = el.querySelector('#party-msg');
    if (box) { box.value = ''; this.typed(''); }
    this.paint();
    const b = el.querySelector('#party-msg'); if (b) { b.focus(); if (on) this.songFind(''); }
  },
  songFind(q) {
    const v = this.v, nq = AX.norm(q).trim(), toks = nq.split(/\s+/).filter(Boolean), playing = v.state.rel, queued = new Set(v.queue.map(x => x.r));
    const ok = t => !t.ext && !t.radio && !t.pod && !t.book && t.rel !== playing;
    let list;
    if (!toks.length) {        // nothing typed: what you play most and like, not already up next
      const sc = t => (U.plays.get(t.rel) || 0) * 3 + (U.likedSet.has(t.rel) ? 4 : 0);
      const top = [];
      for (const rel of new Set([...U.plays.keys(), ...U.likedSet])) { const t = L.byRel.get(rel); if (t && ok(t) && !queued.has(t.rel)) top.push([sc(t), t]); }
      list = top.sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1]);
      if (!list.length) list = L.tracks.filter(t => ok(t) && !queued.has(t.rel)).sort((a, b) => b.mtime - a.mtime).slice(0, 6);       // new here: the newest songs
    } else {
      const found = [];
      for (const t of L.tracks) {
        if (!ok(t) || !toks.every(w => t.s.includes(w))) continue;
        found.push([(t.st === nq ? 130 : t.st.startsWith(nq) ? 90 : t.st.includes(nq) ? 55 : 0) + (t.sa.includes(nq) ? 25 : 0) + Math.min(30, (U.plays.get(t.rel) || 0) * 3) + (U.likedSet.has(t.rel) ? 12 : 0), t]);
      }
      list = found.sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1]);
    }
    this.atShow(list.length ? { k: 'song', list, sel: 0 } : null);
    this.sgNone = !list.length && !!toks.length;
    for (const m of this.mounts) { const n = m.querySelector('.pc-sgn'); if (n) n.hidden = !this.sgNone; }
  },
  songPick(el, i) {
    const t = this.at && this.at.list[i]; if (!t) return;
    const to = this.reply; this.reply = null;
    this.songs = false; this.sgNone = false; this.atShow(null); haptic(8);
    const box = el.querySelector('#party-msg'); if (box) box.value = '';
    this.paint();
    const b = el.querySelector('#party-msg'); if (b) b.focus();
    this.say(songText(t), to);
  },
  // From a song's menu anywhere in the app.
  shareSong(t) {
    if (!t || !this.canChat()) return false;
    this.say(songText(t)).then(ok => ok && UI.toast('Sent to the party chat'));
    return true;
  },
  songCard(f, text) {
    const s = songOf(text); if (!s) return '';
    const v = this.v, t = s.t, cover = t ? rowCover(t) : `<span class="pc-sgc">${ic('note')}</span>`;
    let act = '';
    if (!t) act = `<span class="pc-sgs">Not in your library</span>`;
    else if (t.rel === v.state.rel) act = `<span class="pc-sgs on">${AX.EQB || ''}Playing</span>`;
    else if (v.queue.some(x => x.r === t.rel)) act = `<span class="pc-sgs">${ic('check', 'sm')}Up next</span>`;
    else if (v.can_add) act = `<button type="button" class="pc-sga" data-pa="song-add" data-id="${f.id}" aria-label="Add ${esc(t.title)} to the queue">${ic('queue', 'sm')}Add</button>`;
    const btn = act.startsWith('<button');
    return `<div class="pc-song${t ? '' : ' gone'}">${cover}<div class="pc-sgt"><b>${esc(t ? t.title : s.title)}</b><span>${esc(t ? t.artist : s.artist)}</span>${btn ? '' : act}</div>${btn ? act : ''}</div>`;
  },
  songAdd(id) {
    const f = this.chat.find(x => x.id === id), s = f && songOf(this.plain.get(f.id)); if (!s || !s.t) return;
    this.op('add', { rels: [s.t.rel], items: itemsOf([s.t]) }).then(r => r && UI.toast(`Added "${s.t.title}" to the queue`));
  },

  /* ---- Swipe a message to the right to reply (touch) ---- */
  swipe(e, el) {
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    const msg = e.target.closest('.pc-msg'); if (!msg || !msg.querySelector('.pc-bub[data-pa]') || e.target.closest('a,button:not(.pc-bub),.pc-pick')) return;
    const id = msg.dataset.mid, x0 = e.clientX, y0 = e.clientY, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dx = 0, on = false, done = false, icon = null, buzzed = false;
    const move = ev => {
      if (ev.pointerId !== e.pointerId || done) return;
      const ddx = ev.clientX - x0, ddy = ev.clientY - y0;
      if (!on) { if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) return end(); if (ddx < 10 || ddx < Math.abs(ddy) * 1.4) return; on = true;
        icon = document.createElement('i'); icon.className = 'pc-swipe'; icon.innerHTML = ic('reply', 'sm'); msg.appendChild(icon); msg.classList.add('swiping'); }
      dx = Math.max(0, ddx); const shown = dx < 64 ? dx : 64 + (dx - 64) * .25;
      msg.style.transform = `translateX(${shown}px)`; icon.style.opacity = Math.min(1, dx / 64); icon.classList.toggle('go', dx >= 64);
      if (dx >= 64 && !buzzed) { buzzed = true; haptic(10); } else if (dx < 64) buzzed = false;
      if (ev.cancelable) ev.preventDefault();
    };
    const end = () => {
      if (done) return; done = true;
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      if (!on) return;
      this.swiped = performance.now();
      msg.classList.remove('swiping');
      if (!still) msg.style.transition = 'transform .18s ease-out';
      msg.style.transform = '';
      setTimeout(() => { msg.style.transition = ''; if (icon) icon.remove(); }, still ? 0 : 200);
      if (dx >= 64) this.replyTo(el, id);
    };
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  },

  /* ---- The panel ---- */
  mounts: new Set(),
  /* ---- Voting to skip: for who can't skip the song themselves (the server skips it once half the party voted) ---- */
  canVote() { const v = this.v; return !!(v && v.state.rel && !v.can_control && v.skip && v.skip.on); },
  skipBtn() {
    if (!this.canVote()) return '';
    const k = this.v.skip, label = k.mine ? 'Take back your vote to skip' : 'Vote to skip this song';
    return `<button type="button" class="pq-skip${k.mine ? ' on' : ''}" data-pa="skip" aria-pressed="${k.mine}" aria-label="${label}, ${k.votes} of ${k.need} votes" title="${label}"><i style="--f:${Math.min(1, k.votes / k.need)}"></i>${ic('next', 'sm')}<span>Skip</span>${k.votes ? `<b>${k.votes}/${k.need}</b>` : ''}</button>`;
  },
  skipNote() {
    const k = this.v.skip;
    if (!k || !k.votes || this.canVote()) return '';
    return `<p class="pq-skipn">${ic('next', 'sm')}${k.votes} of ${k.need} votes to skip this song</p>`;
  },
  async vote(on) {
    const v = this.v; if (!v) return;
    const r = await this.op('skip', { item: v.state.item, on });
    if (!r || !r.skip) return;
    if (r.state.item !== v.state.item) UI.toast('Skipped');
    else if (on) UI.toast(r.skip.need - r.skip.votes > 0 ? `You voted to skip. ${r.skip.need - r.skip.votes} more and it's skipped` : 'You voted to skip');
  },

  render(el) {
    this.mounts.add(el);
    el.classList.add('party-host');
    if (!el._partyBound) { el._partyBound = true; el.addEventListener('click', e => this.click(e, el)); el.addEventListener('submit', e => this.submit(e)); el.addEventListener('input', e => this.input(e));
      el.addEventListener('keydown', e => {
        if (e.target.id !== 'party-msg') return;
        if (e.key === 'Escape' && this.songs) { e.preventDefault(); e.stopPropagation(); this.songMode(el, false); return; }
        if (this.at && this.atKey(e, el)) return;
        if (e.key === 'Escape' && this.reply) { e.preventDefault(); e.stopPropagation(); this.reply = null; this.paint(); } });
      el.addEventListener('focusin', e => { if (this.songs && !this.at && e.target.id === 'party-msg') this.songFind(e.target.value); });
      el.addEventListener('pointerdown', e => this.swipe(e, el));
      el.addEventListener('mousedown', e => { if (e.target.closest('.pc-atl')) e.preventDefault(); });          // picking a name keeps the box focused
      el.addEventListener('focusout', e => { if (this.at && e.target.id === 'party-msg' && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.pc-atl'))) setTimeout(() => { if (!el.contains(document.activeElement) || document.activeElement.id !== 'party-msg') this.atShow(null); }, 150); }); }
    this.draw(el);
    if (UI.party) UI.party(this.v);                       // the unread count on the party buttons
  },
  paint() {
    for (const el of this.mounts) { if (!el.isConnected) this.mounts.delete(el); else this.draw(el); }
    if (UI.party) UI.party(this.v);
    if (AX.Planet) AX.Planet.partyChanged(this.v);
  },
  planetCard() {
    if (!feat('planet') || (AX.Planet && AX.Planet.open)) return '';
    const n = this.v ? (this.v.planet || []).length : 0;
    return `<button class="party-planet" data-pa="planet"${this.landing ? ' disabled' : ''}><i></i><span><b>${this.landing ? 'Taking off…' : 'Visit the planet'}</b><small>${n ? `${count(n, 'person', 'people')} there now` : 'Walk, dance and hang out in 3D'}</small></span></button>`;
  },
  draw(el) {
    const keep = el.querySelector('#party-msg');
    const typed = keep ? keep.value : '', focused = keep && document.activeElement === keep, caret = keep ? [keep.selectionStart, keep.selectionEnd] : null;
    // A button with focus (keyboard users in the reaction picker) keeps it when an update redraws the panel.
    const act = document.activeElement, was = !focused && act && el.contains(act) && act.dataset && act.dataset.pa ? `[data-pa="${act.dataset.pa}"]` + (act.dataset.id ? `[data-id="${act.dataset.id}"]` : '') + (act.dataset.e ? `[data-e="${act.dataset.e}"]` : '') + (act.dataset.tab ? `[data-tab="${act.dataset.tab}"]` : '') : '';
    const scroll = el.querySelector('.party-feed');
    const atBottom = !scroll || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 40;
    el.innerHTML = this.v ? this.inside() : this.outside();
    const box = el.querySelector('#party-msg');
    if (box) { box.value = typed; if (focused) { box.focus(); if (caret) try { box.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text box */ } } }    // an update doesn't move the caret
    if (was) { try { const b = el.querySelector(was); if (b) b.focus({ preventScroll: true }); } catch (e) { /* an odd id */ } }
    const feed = el.querySelector('.party-feed');
    if (feed && (atBottom || this.stick)) feed.scrollTop = feed.scrollHeight;
    if (feed && this.flash && this.flash.until > performance.now()) {          // the message a quote led to stays lit through redraws
      const m = feed.querySelector(`.pc-msg[data-mid="${this.flash.id}"]`);
      if (m) { m.classList.add('flash'); m.style.setProperty('--fl', `${this.flash.until - 1400 - performance.now()}ms`); }
    }
  },
  replyBar() {
    const q = this.reply && this.quoteOf(this.reply);
    if (!q) { this.reply = null; return ''; }
    return `<div class="pc-replying">${ic('reply', 'sm')}<div class="flex1"><b>Replying to ${esc(q.name === 'You' ? 'yourself' : q.name)}</b><span>${esc(q.text.slice(0, 120)) || '…'}</span></div><button type="button" data-pa="unreply" aria-label="Don't reply" title="Don't reply (Esc)">${ic('close', 'sm')}</button></div>`;
  },
  outside() {
    if (!on()) return `<div class="party-ui"><div class="party-empty">${ic('people', 'xl')}<h3>Listening parties are off</h3><p>${U.token ? 'The server admin turned them off.' : 'Log in to listen together with friends.'}</p></div></div>`;
    const t = curTrack();
    const live = this.live.map(p => `<div class="party-live">${img(coverUrl(p.now && p.now.rel ? p.now.rel : ''))}<div class="flex1"><b>${esc(p.name)}</b><span>${esc(p.host.display_name)} · ${count(p.members, 'listener')}</span></div><button class="btn primary sm" data-pa="join-id" data-id="${esc(p.id)}">Join</button></div>`).join('');
    return `<div class="party-ui"><div class="party-hero"><div class="party-orb">${ic('people', 'xl')}</div><h3>Listen together</h3>
      <p>Start a party and everyone who joins hears the same song at the same moment, wherever they are. Share the queue, react, and chat along.</p>
      <button class="btn primary" data-pa="create">${ic('spark', 'sm')}Start a party${t ? ' with this song' : ''}</button></div>${this.planetCard()}
      <form class="party-join" data-pf="join"><input id="party-code" maxlength="8" placeholder="Party code" autocomplete="off" autocapitalize="characters" aria-label="Party code"><button class="btn ghost sm">Join</button></form>
      ${live ? `<div class="party-sec">Your friends' parties</div>${live}` : ''}</div>`;
  },
  inside() {
    const v = this.v, st = v.state, t = trackOf(st.rel);
    if (this.tab === 'chat') this.unread = this.atMe = 0;
    const face = (m, cls = '') => `<span class="party-face${cls}" title="${esc(m.display_name)}">${m.avatar ? img(m.avatar) : esc((m.display_name || '?')[0].toUpperCase())}</span>`;
    const faces = v.members.slice(0, 5).map(m => face(m)).join('') + (v.members.length > 5 ? `<span class="party-face more">+${v.members.length - 5}</span>` : '');
    const who = u => u === U.username ? 'you' : this.nameOf(u);
    const tabs = [['queue', 'Queue', v.queue_len], ['chat', 'Chat', this.atMe ? '@' + (this.unread > 1 ? ' ' + this.unread : '') : this.unread, true], ['people', 'People', v.members.length], ...(v.is_host ? [['host', '', 0]] : [])];
    let body = '', cls = '';
    if (this.tab === 'queue') {
      cls = ' pq';
      const now = t ? `<div class="pq-label">Now playing</div><div class="pq-row now">${rowCover(t)}<div class="flex1"><b>${esc(t.title)}</b><span>${esc(t.artist)}${st.by ? ` · picked by ${esc(who(st.by))}` : ''}</span></div>${st.playing ? `<span class="pq-eq">${AX.EQB || ''}</span>` : ''}${this.skipBtn()}</div>${this.skipNote()}` : '';
      const rows = v.queue.map((q, i) => { const qt = trackOf(q.r); if (!qt) return ''; const mine = q.by === U.username;
        return `<div class="pq-row">${rowCover(qt)}<div class="flex1"><b>${esc(qt.title)}</b><span>${esc(qt.artist)} · ${q.auto ? 'similar music' : esc(who(q.by))}</span></div><div class="pq-act">`
          + (v.can_control ? `<button data-pa="jump" data-id="${q.id}" title="Play now" aria-label="Play now">${ic('play', 'sm')}</button>${i ? `<button data-pa="up" data-id="${q.id}" data-i="${i}" title="Move up" aria-label="Move up">${ic('up', 'sm')}</button>` : ''}` : '')
          + (v.can_control || mine ? `<button data-pa="remove" data-id="${q.id}" title="Remove" aria-label="Remove">${ic('close', 'sm')}</button>` : '') + `</div></div>`; }).join('');
      body = now + `<div class="pq-label">Up next</div>` + (rows || `<p class="pq-empty">${v.can_add ? 'Nothing up next. Add songs with <b>Add to queue</b>, or tap any song to play it for everyone.' : 'The host picks the songs.'}</p>`);
    } else if (this.tab === 'chat') {
      cls = ' pc';
      const e2ee = !!(AX.E2EE && AX.E2EE.state === 'ready'), key = this.keys.get(this.ctx(v.keyv));
      const time = at => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const feed = [...this.chat, ...(v.feed || []).filter(f => f.kind !== 'react' && f.kind !== 'chat')].sort((a, b) => a.at - b.at).slice(-300);
      const lines = feed.map((f, i) => {
        if (f.kind !== 'chat') {
          const tr = trackOf(f.rel);
          const text = f.kind === 'join' ? `${f.user === U.username ? 'you' : f.name || who(f.user)} joined` : f.kind === 'leave' ? `${who(f.user)} left`
            : f.kind === 'play' ? `${who(f.user)} played ${tr ? tr.title : 'a song'}` : f.kind === 'add' ? `${who(f.user)} added ${f.count > 1 ? count(f.count, 'song') : tr ? tr.title : 'a song'}` : f.text || '';
          return `<div class="pc-sys">${esc(text)}</div>`;
        }
        let text = this.plain.get(f.id);
        if (text === undefined) this.reveal(f).then(r => { if (r !== undefined) this.paint(); });
        const prev = feed[i - 1], next = feed[i + 1], mine = f.user === U.username;
        const first = !prev || prev.kind !== 'chat' || prev.user !== f.user || f.at - prev.at > 300;
        const last = !next || next.kind !== 'chat' || next.user !== f.user || next.at - f.at > 300;
        const m = v.members.find(x => x.username === f.user) || { display_name: f.user };
        const inner = text === undefined ? '<i class="party-dots"><b></b><b></b><b></b></i>' : text === null ? `<em>${ic('lock', 'sm')} Sent before you had the key</em>` : this.songCard(f, text) || atMark(v.members, linkify(esc(text)));
        const atme = !mine && typeof text === 'string' && mentions(v.members, text, U.username);
        const q = f.to ? this.quoteOf(f.to) : null;
        const quote = !f.to ? '' : q ? `<button type="button" class="pc-quote" data-pa="goto" data-id="${f.to}" aria-label="In reply to ${esc(q.name)}${q.text ? ': ' + esc(q.text.slice(0, 80)) : ''}. Show that message"><b>${esc(q.name)}</b><span>${q.text ? esc(q.text.slice(0, 120)) : '…'}</span></button>`
          : `<span class="pc-quote gone"><span>Reply to an earlier message</span></span>`;
        return `<div class="pc-msg${mine ? ' mine' : ''}${atme ? ' atme' : ''}${first ? ' first' : ''}${last ? ' last' : ''}" data-mid="${f.id}">`
          + (!mine ? `<span class="pc-av">${last ? face(m) : ''}</span>` : '')
          + `<div class="pc-col">${first && !mine ? `<span class="pc-name">${esc(m.display_name)}</span>` : ''}<div class="pc-line"><div class="pc-bub${quote ? ' re' : ''}"${text ? ` data-pa="pick" data-id="${f.id}"` : ''}>${quote}${inner}</div>`
          + (text ? `<span class="pc-tools"><button type="button" class="pc-add" data-pa="pick" data-id="${f.id}" aria-label="React to this message" title="React">${ic('smile', 'sm')}</button><button type="button" class="pc-add" data-pa="reply" data-id="${f.id}" aria-label="Reply to this message" title="Reply">${ic('reply', 'sm')}</button></span>` : '') + `</div>`
          + this.reactsOn(f, text) + (last ? `<span class="pc-time">${time(f.at)}</span>` : '') + `</div></div>`;
      }).join('');
      body = `<div class="party-feed"><div class="pc-e2ee">${ic('lock', 'sm')} End-to-end encrypted</div>${lines || this.typers().length ? lines + this.typingLine(face) : `<div class="pc-empty">${ic('chat', 'md')}<p>No messages yet.<br>Say hi to everyone listening.</p></div>`}</div>`
        + (!e2ee ? `<div class="pc-note">${ic('lock', 'sm')}<span>${window.AXGuest ? "This browser can't do encrypted chat. You can still react and wave." : 'Turn on private messages (in Messages) to join the party chat.'}</span></div>`
          : !key ? `<div class="pc-note"><i class="party-dots"><b></b><b></b><b></b></i><span>Getting the chat key…</span></div>`
          : `<div class="pc-reacts${this.emo ? ' on' : ''}">${(v.reactions || []).map(e => `<button type="button" data-pa="react" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
             <div class="pc-atl" id="pc-atl" role="listbox" aria-label="${this.songs ? 'Songs to share' : 'People to mention'}"${this.at ? '' : ' hidden'}>${this.atList()}</div>${this.replyBar()}${this.songs ? `<div class="pc-sgn"${this.sgNone ? '' : ' hidden'}>No songs found</div>` : ''}<form class="pc-say${this.songs ? ' songs' : ''}" data-pf="chat"><button type="button" class="pc-emo${this.emo ? ' on' : ''}" data-pa="emo" aria-label="Reactions"${this.songs ? ' hidden' : ''}>${ic('smile', 'sm')}</button><button type="button" class="pc-emo pc-sgb${this.songs ? ' on' : ''}" data-pa="songs" aria-pressed="${!!this.songs}" aria-label="${this.songs ? 'Back to the message' : 'Share a song'}" title="${this.songs ? 'Back (Esc)' : 'Share a song'}">${ic(this.songs ? 'close' : 'note', 'sm')}</button><input id="party-msg" maxlength="300" placeholder="${this.songs ? 'Find a song to share' : 'Message'}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="pc-atl" aria-expanded="${!!this.at}"${this.at ? ` aria-activedescendant="pc-at-${this.at.sel}"` : ''}><button class="pc-send" aria-label="Send">${ic('send', 'sm')}</button></form>`);
    } else if (this.tab === 'people') {
      cls = ' pp';
      body = v.members.map(m => `<div class="pp-row">${face(m)}<div class="flex1"><b>${esc(m.display_name)}${m.username === U.username ? '<small> · you</small>' : ''}</b><span>${m.guest ? 'Without an account' : '@' + esc(m.username)}${m.keys ? '' : ' · can\'t read the chat'}</span></div>${m.host ? '<span class="pp-tag">Host</span>' : ''}`
        + (v.is_host && !m.host ? `<div class="pp-act">${m.guest ? '' : `<button data-pa="make-host" data-u="${esc(m.username)}" title="Make host">Make host</button>`}<button data-pa="kick" data-u="${esc(m.username)}" title="Remove" aria-label="Remove">${ic('close', 'sm')}</button></div>` : '') + `</div>`).join('')
        + (v.is_host ? '' : `<button class="pp-leave" data-pa="leave">Leave the party</button>`);
    } else {
      cls = ' ps';
      const tog = (k, label, sub, val) => `<label class="ps-row"><div class="flex1"><b>${label}</b><span>${sub}</span></div><input type="checkbox" class="ps-switch" data-ps="${k}"${val ? ' checked' : ''}></label>`;
      body = `<form class="ps-name" data-pf="rename"><input id="party-name" maxlength="60" value="${esc(v.name)}" aria-label="Party name"><button>Rename</button></form>`
        + tog('add', 'Guests add songs', 'Anyone can add to the queue', v.perm.add)
        + tog('control', 'Guests control playback', 'Anyone can pause, skip and seek', v.perm.control)
        + tog('vote', 'Vote to skip', 'Half the party can skip a song', v.perm.vote !== false)
        + tog('auto', 'Keep the music going', 'Similar songs play when the queue runs out', v.perm.auto !== false)
        + tog('visible', 'Visible to friends', 'Friends of people here can join', v.visible)
        + `<button class="pp-leave" data-pa="end">End the party for everyone</button>`;
    }
    return `<div class="party-ui" data-live>
      <div class="pt-head"><div class="flex1"><div class="pt-name"><span class="party-live-dot"></span>${esc(v.name)}</div><div class="pt-sub"><span class="pt-faces">${faces}</span>${count(v.members.length, 'listener')}</div></div>
        <button class="pt-invite" data-pa="invite" title="Copy the invite link">${ic('share', 'sm')}<code>${esc(v.code)}</code></button></div>
      ${this.planetCard()}
      ${this.blocked ? `<button class="party-along" data-pa="along">${ic('play', 'sm')}Tap to listen along</button>` : ''}
      <nav class="pt-tabs">${tabs.map(([k, label, n, hot]) => `<button class="${this.tab === k ? 'on' : ''}${k === 'host' ? ' cog' : ''}" data-pa="tab" data-tab="${k}" ${k === 'host' ? 'aria-label="Settings" title="Settings"' : ''}>${k === 'host' ? ic('gear', 'sm') : label}${n ? `<em class="${hot ? 'hot' : ''}">${n}</em>` : ''}</button>`).join('')}</nav>
      <div class="pt-body${cls}">${body}</div></div>`;
  },
  async click(e, el) {
    const b = e.target.closest('[data-pa]'); if (!b || !el.contains(b)) { if (this.pick && !e.target.closest('.pc-pick')) { this.pick = null; this.paint(); } return; }
    const a = b.dataset.pa, id = b.dataset.id;
    if (a === 'pick') {
      if (e.target.closest('a') || performance.now() - (this.swiped || -1e9) < 450) return;                  // a link in the message
      if (b.classList.contains('pc-bub')) {
        // A second tap soon after is a double-tap: a heart, without the picker.
        if (this.tap && this.tap.id === id && performance.now() - this.tap.t < 320) { clearTimeout(this.tap.timer); this.tap = null; haptic(12); this.toggleRx(id, (this.v.reactions || []).includes('❤️') ? '❤️' : this.v.reactions[0]); return; }
        if (this.tap) clearTimeout(this.tap.timer);
        this.tap = { id, t: performance.now(), timer: setTimeout(() => { this.tap = null; this.openPick(el, id); }, 320) };
        return;
      }
      haptic(8); this.openPick(el, id);
      const first = el.querySelector('.pc-pick button'); if (first) first.focus();
      return;
    }
    if (a === 'rx') { haptic(8); this.toggleRx(id, b.dataset.e); return; }
    if (a === 'reply') { haptic(8); this.replyTo(el, id); return; }
    if (a === 'unreply') { this.reply = null; this.paint(); const i = el.querySelector('#party-msg'); if (i) i.focus(); return; }
    if (a === 'goto') { this.goTo(el, id); return; }
    if (a === 'at') { this.atPick(el, +b.dataset.i); return; }
    if (a === 'song-add') { haptic(8); this.songAdd(id); return; }
    if (a === 'songs') { haptic(8); this.songMode(el, !this.songs); return; }
    if (this.pick) this.pick = null;
    haptic(8);
    if (a === 'create') this.create();
    else if (a === 'planet') this.planet();
    else if (a === 'join-id') this.join('', id);
    else if (a === 'tab') { this.tab = b.dataset.tab; if (this.tab === 'chat') this.unread = this.atMe = 0; this.paint(); }
    else if (a === 'along') this.listenAlong();
    else if (a === 'emo') { this.emo = !this.emo; this.paint(); const i = el.querySelector('#party-msg'); if (i) i.focus(); }
    else if (a === 'invite') this.invite();
    else if (a === 'react') { float(b.dataset.e, ''); this.op('react', { emoji: b.dataset.e }); }
    else if (a === 'toggle') this.op(this.v.state.playing ? 'pause' : 'resume');
    else if (a === 'next') this.op('next');
    else if (a === 'skip') this.vote(b.getAttribute('aria-pressed') !== 'true');
    else if (a === 'prev') this.op('prev');
    else if (a === 'jump') this.op('jump', { id });
    else if (a === 'remove') this.op('remove', { id });
    else if (a === 'up') this.op('move', { id, to: Math.max(0, (+b.dataset.i) - 1) });
    else if (a === 'kick') { if (await UI.confirm({ title: `Remove ${this.nameOf(b.dataset.u)}?`, text: 'They can join again with the code. The chat gets a new key they don\'t have.', ok: 'Remove' })) { const r = await this.op('kick', { user: b.dataset.u }); if (r && AX.Sealer && AX.Sealer.ready() && this.v && this.v.keyv) this.newKey(this.v.keyv + 1); } }
    else if (a === 'make-host') this.op('host', { user: b.dataset.u });
    else if (a === 'leave') this.leave(false);
    else if (a === 'end') { if (await UI.confirm({ title: 'End the party?', text: 'Everyone stops listening together. The music keeps playing for you.', ok: 'End party', danger: true })) this.leave(true); }
  },
  submit(e) {
    const f = e.target.closest('[data-pf]'); if (!f) return;
    e.preventDefault();
    if (f.dataset.pf === 'join') { const c = f.querySelector('#party-code').value.trim(); if (c) this.join(c); }
    else if (f.dataset.pf === 'chat' && this.songs) { if (this.at && this.at.k === 'song') this.songPick(f.closest('.party-host') || f, this.at.sel); }
    else if (f.dataset.pf === 'chat') { const i = f.querySelector('#party-msg'); const text = i.value.trim().slice(0, 300); if (text) {
      i.value = ''; this.atShow(null); this.tySent = 0; const to = this.reply; this.reply = null; if (to) this.paint();
      // Not sent (too fast, offline): the words come back to the box rather than being lost.
      this.say(text, to).then(sent => { if (sent || !this.v) return; for (const m of this.mounts) { const b = m.querySelector('#party-msg'); if (b && !b.value) { b.value = text; if (to && !this.reply) { this.reply = to; this.paint(); } } } }, () => {});
    } }
    else if (f.dataset.pf === 'rename') { const n = f.querySelector('#party-name').value.trim(); if (n) this.op('settings', { name: n }).then(r => r && UI.toast('Renamed')); }
  },
  input(e) {
    if (e.target.id === 'party-msg') { this.atFind(e.target); if (!this.songs) this.typed(e.target.value); return; }
    const c = e.target.closest('[data-ps]'); if (!c) return;
    this.op('settings', { [c.dataset.ps]: c.checked });
  },
};

/* ---- The player's controls, while in a party ---- */
const deny = () => { UI.toast('The host controls playback in this party'); return true; };
const HOOK = {
  toggle() { const v = Party.v; if (!v) return false; if (Party.blocked || (v.state.playing && D.a.paused)) { Party.listenAlong(); return true; } if (!v.can_control) return deny(); Party.op(v.state.playing ? 'pause' : 'resume'); return true; },
  next(auto, failed) { const v = Party.v; if (!v) return; if (failed) { if (Party.wire === 'lost') { P.errors = 0; return; } if (D.a.error || !D.a.readyState) { Party.item = null; Party.follow(); } return; } if (auto) return; if (!v.can_control) { if (!Party.canVote()) deny(); else if (v.skip.mine) UI.toast('You voted to skip this song already'); else Party.vote(true); return; } Party.op('next'); },
  prev() { const v = Party.v; if (!v) return; if (!v.can_control) { deny(); return; } Party.op('prev'); },
  seek(sec) { const v = Party.v; if (!v) return false; if (!v.can_control) return deny(); Party.op('seek', { pos: sec }); return true; },
  ended() {
    const v = Party.v; if (!v) return;
    if (Party.wire === 'lost') { Party.goOn(); return; }
    // The server moves on by itself when it knows the song's length; otherwise the first app to finish tells it.
    if (!v.state.dur) Party.op('ended', { item: v.state.item });
  },
  playCtx(ctx, start) {
    const v = Party.v; if (!v) return false;
    if (ctx && ctx.type === 'party') return false;
    const id = start >= 0 ? ctx.ids[start] : ctx.ids[Math.floor(Math.random() * ctx.ids.length)];
    const t = AX.L.tracks[id]; if (!t) return true;
    if (t.radio) { UI.toast("Radio stations can't play in a party"); return true; }
    if (t.pod) { UI.toast("Podcasts can't play in a party"); return true; }
    if (v.can_control) { Party.op('play', { rel: t.rel, items: itemsOf([t]) }).then(r => r && UI.toast(`Playing "${t.title}" for everyone`)); }
    else if (v.can_add) { Party.op('add', { rels: [t.rel], items: itemsOf([t]) }).then(r => r && UI.toast('Added to the party queue')); }
    else deny();
    return true;
  },
  jump(pos) {
    const v = Party.v; if (!v) return false;
    const id = (Party.ctxItems || [])[pos];
    if (!id || id === v.state.item) return true;
    if (!v.can_control) return deny();
    Party.op('jump', { id });
    return true;
  },
  add(ids, playNext) {
    const v = Party.v; if (!v) return false;
    if (!v.can_add) { UI.toast('The host is choosing the songs in this party'); return true; }
    const tracks = ids.map(id => L.tracks[id]).filter(t => t && !t.radio && !t.pod);
    if (!tracks.length) { UI.toast("Radio stations can't play in a party"); return true; }
    const rels = tracks.map(t => t.rel);
    Party.op('add', { rels, items: itemsOf(tracks), next: !!playNext }).then(r => r && UI.toast(rels.length === 1 ? 'Added to the party queue' : `${count(rels.length, 'song')} added to the party queue`));
    return true;
  },
};

// A song's length, once the player knows it (for songs the server hasn't measured yet).
D.els.forEach(el => el.addEventListener('loadedmetadata', () => {
  const v = Party.v;
  if (v && !v.state.dur && isFinite(el.duration) && el === D.a) Party.op('duration', { item: v.state.item, dur: el.duration });
}));
setInterval(() => Party.drift(), 400);
setInterval(() => {
  if (!Party.active) return;
  const v = Party.v, bar = document.querySelectorAll('[data-party-bar]'), posEl = document.querySelectorAll('[data-party-pos]');
  const pos = Party.target(), dur = v.state.dur || D.a.duration || 0;
  bar.forEach(b => { b.style.width = `${dur ? clamp(pos / dur * 100, 0, 100) : 0}%`; });
  posEl.forEach(p => { p.textContent = fmt(pos); });
}, 500);
// Keep the clock estimate fresh (long polls can't measure it).
setInterval(() => { if (Party.active && !document.hidden) Party.refresh(); }, 30000);
addEventListener('online', () => Party.hurry && Party.hurry());

/* ---- Was the server updated? A party's news say it; other pages ask now and then ---- */
let touched = performance.now(), asked = performance.now();
for (const k of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(k, () => { touched = performance.now(); }, { passive: true, capture: true });
const askVersion = () => { if (Party.v || window.AXGuest || performance.now() - asked < 600000) return; asked = performance.now(); api('/api/version').then(d => Party.news(d.version, ((d.assets || {})['/web/app/party.js'] || '').split('v=')[1]), () => {}); };
setInterval(() => {
  if (!document.hidden) askVersion();
  // Once for each version: if the page is still the old one after it, it's left to its reader.
  if (Party.fresh && Party.fresh.app !== tab.get('for') && Party.wire === 'ok' && Party.idle()) Party.reload(); else Party.offer();
}, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { askVersion(); if (Party.wire === 'lost' && Party.hurry) Party.hurry(); } });

/* ---- Floating reactions ---- */
function float(emoji, who) {
  const layer = document.getElementById('party-float') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'party-float' }));
  const n = document.createElement('div');
  n.className = 'party-emoji';
  n.style.left = `${8 + Math.random() * 20}%`;
  n.style.setProperty('--dx', `${(Math.random() * 80 - 40).toFixed(0)}px`);
  n.style.setProperty('--rot', `${(Math.random() * 40 - 20).toFixed(0)}deg`);
  n.innerHTML = `<span>${esc(emoji)}</span>${who ? `<small>${esc(who)}</small>` : ''}`;
  layer.appendChild(n);
  setTimeout(() => n.remove(), 3200);
}

/* ---- Styles (shared by both apps) ---- */
const css = `
.party-ui { --pc: var(--accent, #1ed760); display: flex; flex-direction: column; gap: 12px; }
.party-ui .flex1 { flex: 1; min-width: 0; }
.party-ui[data-live] { height: 100%; min-height: 0; gap: 0; }
#party-mount { height: 100%; box-sizing: border-box; }
.party-hero { text-align: center; padding: 18px 8px 6px; }
.party-hero h3 { font-size: 22px; margin: 12px 0 6px; }
.party-hero p { color: var(--text-2); line-height: 1.5; font-size: 14px; margin: 0 0 16px; }
.party-orb { width: 86px; height: 86px; margin: 0 auto; border-radius: 50%; display: grid; place-items: center; color: #fff;
  background: conic-gradient(from 0deg, #ff5f6d, #ffc371, #47e891, #3aa0ff, #b86bff, #ff5f6d); animation: party-spin 8s linear infinite; box-shadow: 0 10px 40px rgba(184,107,255,.35); }
.party-orb .i { width: 38px; height: 38px; animation: party-spin 8s linear infinite reverse; }
@keyframes party-spin { to { transform: rotate(360deg); } }
.party-join { display: flex; gap: 8px; align-items: center; }
.party-join input { flex: 1; min-width: 0; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); border-radius: 999px; padding: 10px 16px; color: var(--text, #fff); font: inherit; font-size: 14px; outline: none; text-transform: uppercase; letter-spacing: .2em; text-align: center; }
.party-sec { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .1em; color: var(--text-3, #888); margin-top: 8px; }
.party-live { display: flex; align-items: center; gap: 12px; }
.party-live img { width: 44px; height: 44px; border-radius: 6px; object-fit: cover; flex: none; }
.party-live b { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.party-live span { display: block; font-size: 12.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.party-face { width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,.1); display: grid; place-items: center; font-size: 12px; font-weight: 700; overflow: hidden; flex: none; color: #fff; }
.party-face img { width: 100%; height: 100%; object-fit: cover; }
.party-face.more { font-size: 10.5px; }
.party-live-dot { width: 8px; height: 8px; border-radius: 50%; background: #ef4444; flex: none; box-shadow: 0 0 0 0 rgba(239,68,68,.55); animation: party-live 1.8s ease-out infinite; }
@keyframes party-live { 70% { box-shadow: 0 0 0 7px rgba(239,68,68,0); } }
.party-along { flex: none; margin-top: 12px; border: 0; border-radius: 999px; padding: 11px; font: inherit; font-weight: 700; background: var(--pc); color: var(--on-accent, #000); cursor: pointer; display: flex; justify-content: center; gap: 8px; align-items: center; animation: party-pulse 1.6s ease-in-out infinite; }
@keyframes party-pulse { 50% { transform: scale(1.02); box-shadow: 0 0 24px color-mix(in srgb, var(--pc) 50%, transparent); } }
.party-dots { display: inline-flex; gap: 3px; vertical-align: middle; } .party-dots b { width: 5px; height: 5px; border-radius: 50%; background: currentColor; opacity: .45; animation: party-dot 1s ease-in-out infinite; }
.party-dots b:nth-child(2) { animation-delay: .15s; } .party-dots b:nth-child(3) { animation-delay: .3s; }
@keyframes party-dot { 50% { opacity: 1; transform: translateY(-2px); } }

/* The way to the planet */
.party-planet { position: relative; flex: none; display: flex; align-items: center; gap: 14px; width: 100%; box-sizing: border-box; margin: 0 0 6px; padding: 11px 16px 11px 13px; border: 0; border-radius: 18px; overflow: hidden; text-align: left; font: inherit; color: #fff; cursor: pointer;
  background: radial-gradient(1.5px 1.5px at 62% 24%, #fff, transparent), radial-gradient(1px 1px at 74% 66%, #fff, transparent), radial-gradient(1.5px 1.5px at 88% 34%, #fff, transparent), radial-gradient(1px 1px at 95% 72%, #fff, transparent), linear-gradient(100deg, #1f2a66, #6a549f 70%, #b9739f); }
.party-planet:hover { filter: brightness(1.1); } .party-planet:disabled { cursor: progress; }
.party-planet i { width: 42px; height: 42px; border-radius: 50%; flex: none; background: radial-gradient(circle at 62% 66%, #f2dcae 0 13%, transparent 14%), radial-gradient(circle at 26% 62%, #7fd3ea 0 14%, transparent 15%), radial-gradient(circle at 35% 28%, #d6f5b8, #7fc97f 55%, #4f9f88); animation: party-planet 3s ease-in-out infinite alternate; }
@keyframes party-planet { to { transform: translateY(-3px) rotate(14deg); } }
.party-planet b { display: block; font-size: 15px; } .party-planet small { display: block; font-size: 12.5px; opacity: .85; margin-top: 1px; }

/* Header and tabs */
.pt-head { display: flex; align-items: center; gap: 12px; flex: none; padding: 2px 0 14px; }
.pt-name { display: flex; align-items: center; gap: 9px; font-size: 17px; font-weight: 700; letter-spacing: -.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 4px 0 4px 4px; margin: -4px 0 -4px -4px; }
.pt-sub { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12.5px; color: var(--text-3, #999); }
.pt-faces { display: flex; }
.pt-faces .party-face { width: 22px; height: 22px; font-size: 10px; box-shadow: 0 0 0 2px var(--bg-panel, #121212); }
.pt-faces .party-face + .party-face { margin-left: -6px; }
.pt-invite { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.12); background: none; color: var(--text, #fff); font: inherit; cursor: pointer; transition: background .15s, border-color .15s; }
.pt-invite:hover { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.22); }
.pt-invite .i { width: 15px; height: 15px; opacity: .8; }
.pt-invite code { font: inherit; font-size: 12.5px; font-weight: 700; letter-spacing: .12em; }
.pt-tabs { display: flex; gap: 20px; flex: none; border-bottom: 1px solid rgba(255,255,255,.07); }
.pt-tabs button { position: relative; display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; padding: 10px 0 11px; color: var(--text-3, #9a9a9a); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; transition: color .15s; }
.pt-tabs button:hover { color: var(--text, #fff); }
.pt-tabs button.on { color: var(--text, #fff); }
.pt-tabs button.on::after { content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px; background: var(--pc); }
.pt-tabs button.cog { margin-left: auto; }
.pt-tabs button .i { width: 17px; height: 17px; }
.pt-tabs em { font-style: normal; font-size: 11px; font-weight: 600; color: var(--text-3, #888); }
.pt-tabs em.hot { min-width: 16px; height: 16px; padding: 0 5px; border-radius: 99px; background: var(--pc); color: var(--on-accent, #000); display: grid; place-items: center; font-size: 10px; font-weight: 800; }
.pt-body { flex: 1 1 auto; min-height: 180px; overflow-y: auto; padding-top: 12px; scrollbar-width: thin; }

/* Queue */
.pq-label { font-size: 11px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--text-3, #888); margin: 4px 0 6px; }
.pq-label + .pq-row.now { margin-bottom: 14px; }
.pq-row { display: flex; align-items: center; gap: 12px; padding: 6px 8px; margin: 0 -8px; border-radius: 10px; }
.pq-row:hover { background: rgba(255,255,255,.05); }
.pq-row img { width: 40px; height: 40px; border-radius: 6px; object-fit: cover; flex: none; background: rgba(255,255,255,.06); }
.pq-row b { display: block; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pq-row .flex1 > span { display: block; font-size: 12.5px; color: var(--text-3, #999); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
.pq-row.now b { color: var(--pc); }
.pq-eq { color: var(--pc); flex: none; }
.pq-act { display: flex; gap: 2px; opacity: 0; transition: opacity .15s; }
.pq-row:hover .pq-act, .pq-act:focus-within { opacity: 1; }
@media (hover: none) { .pq-act { opacity: 1; } }
.pq-act button { width: 30px; height: 30px; border: 0; border-radius: 50%; background: none; color: var(--text-2, #bbb); display: grid; place-items: center; cursor: pointer; }
.pq-act button:hover { background: rgba(255,255,255,.08); color: #fff; }
.pq-skip { position: relative; overflow: hidden; flex: none; display: flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px 0 9px; border: 1px solid rgba(255,255,255,.18); border-radius: 99px; background: none; color: var(--text-2, #ccc); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.pq-skip > i { position: absolute; inset: 0; transform-origin: left; transform: scaleX(var(--f, 0)); background: color-mix(in srgb, var(--pc) 22%, transparent); transition: transform .35s ease; }
.pq-skip > * { position: relative; }
.pq-skip b { font-size: 11.5px; font-weight: 700; color: var(--text-3, #999); font-variant-numeric: tabular-nums; }
.pq-skip:hover { border-color: rgba(255,255,255,.35); color: #fff; }
.pq-skip.on { border-color: var(--pc); color: var(--pc); }
.pq-skip.on b { color: inherit; }
.pq-skipn { display: flex; align-items: center; gap: 6px; margin: -8px 0 14px; font-size: 12.5px; color: var(--text-3, #999); }
.pq-skipn .i { color: var(--pc); }
@media (prefers-reduced-motion: reduce) { .pq-skip > i { transition: none; } }
.pq-empty { font-size: 13px; line-height: 1.55; color: var(--text-3, #999); margin: 6px 0; }

/* Chat */
.pt-body.pc { display: flex; flex-direction: column; overflow: hidden; padding-top: 0; }
.party-feed { flex: 1 1 auto; min-height: 120px; overflow-y: auto; display: flex; flex-direction: column; padding: 12px 2px 8px; scrollbar-width: thin; }
.pc-e2ee { align-self: center; display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600; color: var(--text-3, #888); margin-bottom: 14px; }
.pc-e2ee .i { width: 12px; height: 12px; }
.pc-sys { align-self: center; font-size: 11.5px; color: var(--text-3, #888); margin: 6px 0; text-align: center; }
.pc-ty { display: flex; align-items: flex-end; gap: 8px; margin-top: 10px; animation: pc-ty .2s ease-out; }
.pc-ty .pc-bub { padding: 11px 14px; color: var(--text-3, #999); }
.pc-tyt { font-size: 11.5px; color: var(--text-3, #999); margin-bottom: 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
@keyframes pc-ty { from { opacity: 0; transform: translateY(4px); } }
.pc-empty { margin: auto; text-align: center; color: var(--text-3, #888); font-size: 13px; line-height: 1.5; }
.pc-empty .i { opacity: .35; margin-bottom: 6px; }
.pc-empty p { margin: 0; }
.pc-msg { display: flex; align-items: flex-end; gap: 8px; margin-top: 2px; max-width: 86%; }
.pc-msg.first { margin-top: 10px; }
.pc-msg.mine { align-self: flex-end; flex-direction: row-reverse; }
.pc-av { width: 24px; flex: none; }
.pc-av .party-face { width: 24px; height: 24px; font-size: 10px; }
.pc-col { display: flex; flex-direction: column; min-width: 0; }
.pc-msg.mine .pc-col { align-items: flex-end; }
.pc-name { font-size: 11.5px; font-weight: 600; color: var(--text-3, #999); margin: 0 0 3px 12px; }
.pc-bub { padding: 8px 13px; border-radius: 18px; background: rgba(255,255,255,.07); color: var(--text, #f2f2f2); font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.pc-msg:not(.mine):not(.first) .pc-bub { border-top-left-radius: 6px; }
.pc-msg:not(.mine):not(.last) .pc-bub { border-bottom-left-radius: 6px; }
.pc-msg.mine .pc-bub { background: color-mix(in srgb, var(--pc) 22%, rgba(255,255,255,.04)); color: #fff; }
.pc-msg.mine:not(.first) .pc-bub { border-top-right-radius: 6px; }
.pc-msg.mine:not(.last) .pc-bub { border-bottom-right-radius: 6px; }
.pc-bub a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.pc-bub em { font-style: normal; font-size: 12.5px; color: var(--text-3, #999); display: inline-flex; align-items: center; gap: 4px; }
.pc-line { display: flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.pc-msg.mine .pc-line { flex-direction: row-reverse; }
.pc-bub[data-pa] { cursor: pointer; -webkit-tap-highlight-color: transparent; user-select: text; }
.pc-line { position: relative; }
.pc-msg:not(.mine) .pc-line { align-self: flex-start; }
/* React and Reply appear beside the bubble on hover; messages leave room for them, so nothing moves. */
.pc-tools { position: absolute; top: 50%; left: calc(100% + 4px); z-index: 2; display: flex; gap: 1px; padding: 2px; border-radius: 999px; background: #2a2a30; box-shadow: 0 3px 12px rgba(0,0,0,.4); transform: translateY(-50%); opacity: 0; pointer-events: none; transition: opacity .12s; }
.pc-msg.mine .pc-tools { left: auto; right: calc(100% + 4px); }
.pc-msg:hover .pc-tools, .pc-tools:focus-within { opacity: 1; pointer-events: auto; }
@media (hover: hover) { .pc-msg { max-width: min(86%, calc(100% - 64px)); } }
.pc-add { width: 26px; height: 26px; flex: none; border: 0; border-radius: 50%; background: none; color: var(--text-2, #ccc); display: grid; place-items: center; cursor: pointer; transition: background .15s; }
.pc-add .i { width: 15px; height: 15px; }
.pc-add:hover, .pc-add:focus-visible { background: rgba(255,255,255,.1); color: #fff; }
@media (hover: none) { .pc-tools { display: none; } }
.pc-pick { display: grid; grid-template-columns: repeat(5, 34px); gap: 2px; width: max-content; margin: 5px 0 1px; padding: 4px; border-radius: 16px; background: #2a2a30; box-shadow: 0 6px 20px rgba(0,0,0,.35); animation: pc-in .14s ease-out; }
.pc-pick button { width: 34px; height: 34px; border: 0; border-radius: 10px; background: none; font-size: 18px; cursor: pointer; transition: transform .12s, background .15s; }
.pc-pick button:hover, .pc-pick button:focus-visible { background: rgba(255,255,255,.1); transform: scale(1.15); }
.pc-pick button.on { background: color-mix(in srgb, var(--pc) 30%, transparent); }
.pc-rxs { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 4px 0; }
.pc-msg.mine .pc-rxs { justify-content: flex-end; }
.pc-rx { display: inline-flex; align-items: center; gap: 3px; min-width: 32px; height: 24px; padding: 0 8px; border: 1px solid rgba(255,255,255,.1); border-radius: 999px; background: rgba(255,255,255,.05); color: var(--text-2, #ccc); font-size: 13px; cursor: pointer; transition: background .15s, border-color .15s; }
.pc-rx b { font-size: 11.5px; font-weight: 600; }
.pc-rx:hover { background: rgba(255,255,255,.1); }
.pc-rx.on { border-color: color-mix(in srgb, var(--pc) 70%, transparent); background: color-mix(in srgb, var(--pc) 20%, transparent); color: #fff; }
.pc-rx.pop { animation: pc-pop .45s cubic-bezier(.3,1.6,.5,1); }
@keyframes pc-pop { 0% { transform: scale(.4); } 60% { transform: scale(1.25); } 100% { transform: none; } }
@keyframes pc-in { from { opacity: 0; transform: translateY(-4px) scale(.96); } }
@media (prefers-reduced-motion: reduce) { .pc-rx.pop, .pc-pick { animation: none; } .pc-pick button:hover, .pc-pick button:focus-visible { transform: none; } }
.pc-quote { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; min-width: 0; margin: -2px 0 6px; padding: 5px 10px 6px; border: 0; border-left: 3px solid var(--pc); border-radius: 4px 10px 10px 4px; background: rgba(0,0,0,.22); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.pc-quote b { font-size: 11.5px; font-weight: 650; color: color-mix(in srgb, var(--pc) 70%, #fff); }
.pc-quote span { font-size: 12.5px; line-height: 1.35; color: var(--text-2, #ccc); opacity: .85; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.pc-quote:hover { background: rgba(0,0,0,.3); }
.pc-quote:focus-visible { outline: 2px solid var(--pc); outline-offset: 1px; }
.pc-quote.gone { cursor: default; border-left-color: rgba(255,255,255,.2); }
.pc-quote.gone span { font-style: italic; }
.pc-bub.re { min-width: min(180px, 100%); }
.pc-msg.flash .pc-bub { animation: pc-flash 1.3s ease-out var(--fl, 0ms) both; }
@keyframes pc-flash { 0%, 35% { box-shadow: 0 0 0 2px var(--pc); background: color-mix(in srgb, var(--pc) 30%, rgba(255,255,255,.07)); } }
.pc-pick .pc-rep { grid-column: 1 / -1; width: auto; height: 30px; display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 2px; color: var(--text-2, #ddd); font: inherit; font-size: 13px; font-weight: 600; border-top: 1px solid rgba(255,255,255,.08); border-radius: 0 0 10px 10px; }
.pc-pick .pc-rep .i { width: 15px; height: 15px; }
.pc-pick .pc-rep:hover, .pc-pick .pc-rep:focus-visible { transform: none; }
.pc-replying { display: flex; align-items: center; gap: 10px; flex: none; margin-top: 8px; padding: 7px 6px 7px 12px; border-left: 3px solid var(--pc); border-radius: 6px 14px 14px 6px; background: rgba(255,255,255,.05); animation: pc-in .14s ease-out; min-width: 0; }
.pc-replying > .i { width: 16px; height: 16px; color: var(--pc); flex: none; }
.pc-replying .flex1 { min-width: 0; display: flex; flex-direction: column; }
.pc-replying b { font-size: 12px; font-weight: 650; }
.pc-replying span { font-size: 12.5px; color: var(--text-3, #999); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-replying button { width: 32px; height: 32px; flex: none; border: 0; border-radius: 50%; background: none; color: var(--text-3, #999); display: grid; place-items: center; cursor: pointer; }
.pc-replying button:hover { background: rgba(255,255,255,.08); color: #fff; }
.pc-replying + .pc-say { margin-top: 6px; }
@media (prefers-reduced-motion: reduce) { .pc-msg.flash .pc-bub { animation: none; box-shadow: 0 0 0 2px var(--pc); } .pc-replying { animation: none; } }
/* @mentions */
.pc-at { font-weight: 650; color: color-mix(in srgb, var(--pc) 75%, #fff); }
.pc-at.me { padding: 0 4px; margin: 0 -1px; border-radius: 5px; background: color-mix(in srgb, var(--pc) 28%, transparent); color: #fff; }
.pc-msg.atme .pc-bub { box-shadow: inset 3px 0 0 var(--pc); background: color-mix(in srgb, var(--pc) 12%, rgba(255,255,255,.07)); }
.pc-atl { flex: none; display: flex; flex-direction: column; gap: 1px; margin-top: 8px; padding: 4px; border-radius: 14px; background: #2a2a30; box-shadow: 0 6px 20px rgba(0,0,0,.35); animation: pc-in .12s ease-out; max-height: 220px; overflow-y: auto; }
.pc-atl[hidden] { display: none; }
.pc-atl button { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 4px 10px 4px 6px; border: 0; border-radius: 10px; background: none; color: var(--text, #f2f2f2); font: inherit; text-align: left; cursor: pointer; min-width: 0; }
.pc-atl button.on, .pc-atl button:hover { background: rgba(255,255,255,.09); }
.pc-atl .party-face { width: 28px; height: 28px; font-size: 12px; flex: none; }
.pc-atl b { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-atl small { font-size: 12px; color: var(--text-3, #999); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
/* Songs shared in the chat */
.pc-atl:has(.pc-sgo) { max-height: min(204px, 32vh); }
:has(> .pc-atl:not([hidden])) > .party-feed { min-height: 64px; }
.pc-atl .pc-sgo { display: grid; grid-template-columns: 36px minmax(0, 1fr); grid-template-rows: auto auto; column-gap: 10px; row-gap: 0; min-height: 46px; flex: none; }
.pc-sgo img { grid-row: 1 / 3; width: 36px; height: 36px; border-radius: 5px; object-fit: cover; background: rgba(255,255,255,.06); align-self: center; }
.pc-sgo b, .pc-sgo small { align-self: end; }
.pc-sgo small { align-self: start; }
.pc-sgn { flex: none; margin-top: 8px; padding: 10px 14px; border-radius: 14px; background: #2a2a30; color: var(--text-3, #999); font-size: 13px; }
.pc-sgn[hidden] { display: none; }
.pc-say.songs { border-color: color-mix(in srgb, var(--pc) 45%, transparent); }
.pc-sgb.on { color: var(--pc); }
.pc-msg:has(.pc-song) { width: min(300px, 86%); }
.pc-msg:has(.pc-song) .pc-col, .pc-msg:has(.pc-song) .pc-line { flex: 1; min-width: 0; width: 100%; }
.pc-msg:has(.pc-song) .pc-bub { flex: 1; min-width: 0; }
.pc-song { display: flex; align-items: center; gap: 10px; min-width: 0; margin: -3px -7px; }
.pc-song > img, .pc-sgc { width: 46px; height: 46px; border-radius: 7px; object-fit: cover; flex: none; background: rgba(255,255,255,.07); box-shadow: 0 2px 8px rgba(0,0,0,.25); }
.pc-sgc { display: grid; place-items: center; color: var(--text-3, #999); }
.pc-sgt { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.3; }
.pc-sgt b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-sgt span { font-size: 12.5px; color: var(--text-2, #bbb); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-song.gone .pc-sgt { opacity: .75; }
.pc-sga { display: inline-flex; align-items: center; gap: 5px; flex: none; min-height: 32px; padding: 0 12px 0 9px; border: 0; border-radius: 999px; background: var(--pc); color: var(--on-accent, #000); font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: transform .12s, filter .12s; }
.pc-sga:hover { filter: brightness(1.08); }
.pc-sga:active { transform: scale(.95); }
.pc-sga .i { width: 15px; height: 15px; }
.pc-sgt .pc-sgs { display: block; margin-top: 1px; font-size: 11.5px; color: var(--text-3, #999); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-sgt .pc-sgs.on { color: var(--pc); }
.pc-msg.mine .pc-sgs.on { color: #fff; }
.pc-sgs .i, .pc-sgs .eqb { width: 13px; height: 12px; margin-right: 4px; vertical-align: -2px; }
@media (prefers-reduced-motion: reduce) { .pc-sga { transition: none; } .pc-sga:active { transform: none; } }
/* Swipe to reply */
.party-feed { overflow-x: hidden; }
@media (hover: none) { .pc-msg { touch-action: pan-y; } }
.pc-msg { position: relative; }
.pc-swipe { position: absolute; left: -38px; top: 50%; width: 30px; height: 30px; margin-top: -15px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,255,255,.08); color: var(--text-2, #ccc); opacity: 0; transition: background .15s, color .15s, transform .15s; pointer-events: none; }
.pc-swipe .i { width: 15px; height: 15px; }
.pc-swipe.go { background: var(--pc); color: var(--on-accent, #000); transform: scale(1.1); }
.pc-msg.swiping .pc-bub { user-select: none; }
@media (prefers-reduced-motion: reduce) { .pc-atl { animation: none; } .pc-swipe { transition: none; } .pc-swipe.go { transform: none; } }
.pc-time { font-size: 10.5px; color: var(--text-3, #777); margin: 3px 6px 0; }
.pc-reacts { display: none; gap: 4px; padding: 6px 0 2px; overflow-x: auto; scrollbar-width: none; flex: none; }
.pc-reacts.on { display: flex; }
.pc-reacts button { flex: 1 0 32px; height: 34px; border: 0; border-radius: 10px; background: rgba(255,255,255,.05); font-size: 17px; cursor: pointer; transition: transform .12s, background .15s; }
.pc-reacts button:hover { background: rgba(255,255,255,.1); }
.pc-reacts button:active { transform: scale(1.25); }
.pc-say { display: flex; align-items: center; gap: 4px; flex: none; margin-top: 8px; padding: 4px; border-radius: 999px; background: rgba(255,255,255,.06); border: 1px solid transparent; transition: border-color .15s, background .15s; }
.pc-say:focus-within { border-color: rgba(255,255,255,.14); background: rgba(255,255,255,.08); }
.pc-say input { flex: 1; min-width: 0; border: 0; background: none; outline: none; color: var(--text, #fff); font: inherit; font-size: 14px; padding: 7px 4px; }
.pc-emo, .pc-send { width: 34px; height: 34px; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; flex: none; }
.pc-emo { background: none; color: var(--text-3, #999); }
.pc-emo:hover, .pc-emo.on { color: #fff; background: rgba(255,255,255,.08); }
.pc-send { background: var(--pc); color: var(--on-accent, #000); }
.pc-emo .i, .pc-send .i { width: 17px; height: 17px; }
.pc-note { display: flex; align-items: center; gap: 8px; flex: none; margin-top: 8px; padding: 10px 14px; border-radius: 14px; background: rgba(255,255,255,.05); color: var(--text-3, #999); font-size: 12.5px; line-height: 1.4; }
.pc-note .i { width: 15px; height: 15px; flex: none; }

/* People */
.pp-row { display: flex; align-items: center; gap: 12px; padding: 7px 8px; margin: 0 -8px; border-radius: 10px; }
.pp-row:hover { background: rgba(255,255,255,.04); }
.pp-row .party-face { width: 36px; height: 36px; font-size: 14px; }
.pp-row b { display: block; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-row b small { font-weight: 500; color: var(--text-3, #999); }
.pp-row .flex1 > span { display: block; font-size: 12.5px; color: var(--text-3, #999); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-tag { flex: none; font-size: 11px !important; font-weight: 700; color: var(--pc) !important; padding: 3px 9px; border-radius: 99px; background: color-mix(in srgb, var(--pc) 14%, transparent); }
.pp-act { display: flex; align-items: center; gap: 2px; opacity: 0; transition: opacity .15s; }
.pp-row:hover .pp-act, .pp-act:focus-within { opacity: 1; }
@media (hover: none) { .pp-act { opacity: 1; } }
.pp-act button { height: 30px; min-width: 30px; padding: 0 10px; border: 0; border-radius: 99px; background: none; color: var(--text-2, #bbb); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; display: grid; place-items: center; }
.pp-act button:hover { background: rgba(255,255,255,.08); color: #fff; }
.pp-leave { display: block; width: 100%; margin-top: 14px; padding: 11px; border: 0; border-radius: 12px; background: rgba(239,68,68,.08); color: #f87171; font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
.pp-leave:hover { background: rgba(239,68,68,.14); }

/* Settings */
.ps-name { display: flex; gap: 6px; margin-bottom: 10px; }
.ps-name input { flex: 1; min-width: 0; background: rgba(255,255,255,.06); border: 1px solid transparent; border-radius: 10px; padding: 9px 12px; color: var(--text, #fff); font: inherit; font-size: 14px; outline: none; }
.ps-name input:focus { border-color: rgba(255,255,255,.16); }
.ps-name button { border: 0; border-radius: 10px; padding: 0 14px; background: rgba(255,255,255,.08); color: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.ps-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,.05); cursor: pointer; }
.ps-row b { display: block; font-size: 14px; font-weight: 600; }
.ps-row span { display: block; font-size: 12.5px; color: var(--text-3, #999); margin-top: 1px; }
.ps-switch { appearance: none; -webkit-appearance: none; width: 38px; height: 22px; border-radius: 99px; background: rgba(255,255,255,.16); position: relative; cursor: pointer; flex: none; transition: background .2s; margin: 0; }
.ps-switch::after { content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .2s; }
.ps-switch:checked { background: var(--pc); }
.ps-switch:checked::after { transform: translateX(16px); }

.party-page .party-ui[data-live] { height: auto; min-height: calc(100dvh - 190px); }
.party-page .pt-body.pc { min-height: 55vh; }
#party-float { position: fixed; inset: 0; pointer-events: none; z-index: 9999; overflow: hidden; }
.party-emoji { position: absolute; bottom: 90px; display: flex; flex-direction: column; align-items: center; animation: party-rise 3.1s cubic-bezier(.2,.6,.3,1) forwards; }
.party-emoji span { font-size: 42px; filter: drop-shadow(0 4px 10px rgba(0,0,0,.4)); }
.party-emoji small { font-size: 11px; font-weight: 700; background: rgba(0,0,0,.55); color: #fff; padding: 2px 8px; border-radius: 999px; margin-top: 2px; }
@keyframes party-rise { 0% { transform: translate(0, 20px) scale(.4); opacity: 0; } 12% { transform: translate(0, 0) scale(1.15); opacity: 1; }
  100% { transform: translate(var(--dx), -55vh) rotate(var(--rot)) scale(.9); opacity: 0; } }
body.in-party [data-act="party"] { color: var(--accent); }
@media (prefers-reduced-motion: reduce) { .party-live-dot, .party-dots b, .pc-ty, .party-along, .party-orb, .party-orb .i, .party-planet i { animation: none; } }
/* The line: reconnecting, or a new version */
#axdio-line { position: fixed; z-index: 9995; left: 50%; top: calc(max(env(safe-area-inset-top, 0px), var(--app-t, 0px)) + 12px); width: max-content; max-width: calc(100vw - 32px); box-sizing: border-box; display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 0 16px; border-radius: 99px;
  background: rgba(24,24,28,.9); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: 0 6px 24px rgba(0,0,0,.35); color: #f2f2f4; font-size: 13.5px; font-weight: 600; line-height: 1.2; opacity: 0; visibility: hidden; transform: translate(-50%, -8px); transition: opacity .25s, transform .25s, visibility .25s; pointer-events: none; }
#axdio-line.on { opacity: 1; visibility: visible; transform: translate(-50%, 0); }
#axdio-line.on button { pointer-events: auto; }
/* On the planet: between the party's name and the buttons, or on a narrow screen below them; below who's playing and the score. */
body.on-planet #axdio-line { --y: 18px; top: calc(max(env(safe-area-inset-top, 0px), var(--app-t, 0px)) + var(--y)); }
@media (max-width: 1000px) { body.on-planet #axdio-line { --y: 68px; } body.on-planet:has(.pg-top) #axdio-line { --y: 178px; } }
body.on-planet:has(#planet.arena, #planet.banding) #axdio-line { --y: 68px; }
#axdio-line .go { border: 0; border-radius: 99px; margin-left: 5px; padding: 6px 13px; background: var(--accent, #1ed760); color: var(--on-accent, #000); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
#axdio-line .no { width: 28px; height: 28px; margin-right: -10px; border: 0; border-radius: 50%; display: grid; place-items: center; background: none; color: #b9b9c0; cursor: pointer; }
#axdio-line .no:hover { color: #fff; background: rgba(255,255,255,.1); }
#axdio-line .i { width: 14px; height: 14px; }
@media (prefers-reduced-motion: reduce) { #axdio-line { transition: none; transform: translate(-50%, 0); } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));

/* ---- Start: rejoin after a reload, or join from an invite link (/party/CODE → /?party=CODE) ---- */
// The invitation is remembered for this tab until it's used: signing in may load the page again.
const LINK = 'axdio_party_link';
const invited = {
  get() { try { return JSON.parse(sessionStorage.getItem(LINK) || 'null'); } catch (e) { return null; } },
  set(v) { try { if (v) sessionStorage.setItem(LINK, JSON.stringify(v)); else sessionStorage.removeItem(LINK); } catch (e) { /* no storage */ } },
};
async function start() {
  if (window.AXGuest) return;                              // partyguest.js joins
  const qs = new URLSearchParams(location.search), code = qs.get('party'), planet = ['1', 'next'].includes(qs.get('planet')), signin = qs.has('signin');
  // Not signed in after all (or not any more): the invite link's page, where it works without an account.
  const guest = () => { invited.set(null); location.replace(`/party/${encodeURIComponent(code)}?guest=1${planet ? '&planet=1' : ''}`); };
  if (code) {
    if (!U.token && !signin) { guest(); return; }
    invited.set({ code, planet });
    Party.fromInvite = true;                               // the player doesn't put its questions in the way (the taste quiz)
  }
  if (code || which === 'next' || which === 'old') {
    ['party', 'planet', 'signin'].forEach(k => qs.delete(k)); history.replaceState(history.state, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash);
  }
  const had = !!U.token;
  for (let i = 0; i < 60 && !(had && !U.token) && !((L.tracks.length || L.ready) && (U.token || i > 20)); i++) await sleep(250);
  if (!U.token) { if (code && !signin) guest(); else if (code) UI.toast('Log in to join the listening party'); return; }
  Party.start();
}
Party.start = async () => {
  const w = invited.get(), was = tab.get('here'); invited.set(null);
  if (w && w.code) { Party.fromInvite = true; return Party.join(w.code, '', w.planet); }
  await Party.refresh();
  // This tab was in a party and the server is away just now (its page came from the browser's own copy): wait for it, and
  // load the page again then: the account, the library and the keys to its messages started without the server too.
  for (let n = 0; was && !Party.v && Party.away && n < 200; n++) {
    Party.lose(); await Party.rest(n);
    if (await api('/api/version').then(() => true, () => false) && D.els.every(x => x.paused) && few('again')) { location.reload(); return; }
    await Party.refresh();
  }
  if (!Party.v) { Party.found(true); return; }
  if (!was || !was.planet || was.id !== Party.v.id || !feat('planet')) return;
  if (few('opened')) await Party.planet();                 // back to the planet
};
// Not more than three times a minute: a device that can't show the planet, say, would load its page again for ever.
const few = k => { const t = (tab.get(k) || []).filter(x => Date.now() - x < 60000); if (t.length > 2) return false; tab.set(k, [...t, Date.now()]); return true; };
AX.Party = Party;
start();
})();
