/* Axdio — The party planet (loaded by party.js, after world.js and what that needs, when someone opens it).
   A tiny round world where the people of a listening party meet: walk around it (WASD, arrows, a thumb stick, or
   tap where to go), dance on the record that's playing, sit by the fire, swing, play the pond's stones like a piano.
   The music is the party's own (party.js keeps everyone at the same moment); the lights, trees and dances follow it.
   Everyone's place on the planet goes through the server (/api/party/<id>/world), chat stays end-to-end encrypted. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, AV = window.AXAvatar, Party = AX && AX.Party;
if (!Party || !T || !AV || !AX.World || AX.Planet) return;
const { UI, U, L, S, D, IOS, REDUCED, esc, img, coverUrl, clamp, norm, haptic, api, fmt } = AX;
const V3 = T.Vector3, { sin, cos, PI, abs, min, max, floor, sqrt, exp } = Math;
const { World, Beat, HOURS, hourName, at, tangent, toward, dist, near, face, height, P, POLE, R, POND, DISC } = AX.World, Games = AX.Games, Arena = AX.Arena, Fishing = AX.Fishing, Winter = AX.Winter, Fireworks = AX.Fireworks || { open() {}, shut() {}, tick() {}, launch() {}, seen() {}, sparkler() {}, ask() { return null; }, lit() { return 0; } };
const Stars = AX.Stars || { open() {}, shut() {}, tick() {}, ask() { return null; }, take() {} };
const Birds = AX.Birds || { open() {}, shut() {}, tick() {}, ask() { return null; }, feed() {} };
const Owl = AX.Owl || { open() {}, shut() {}, tick() {}, ask() { return null; }, use() {} };
const Weather = AX.Weather || { open() {}, shut() {}, tick() {} };
const Balloon = AX.Balloon || { open() {}, shut() {}, tick() {}, ask() { return null; }, use() {}, seen() {}, aloft() { return false; }, wide() { return 0; } };
const Book = AX.PlanetBook || { open() {}, shut() {}, tick() {}, mark() {}, show() { Fishing.book(); } };
const Groove = AX.Groove || { open() {}, shut() {}, tick() {}, ask() { return null; }, hit() {}, g() { return 0; } }; const Band = AX.Band || { on: false, open() {}, shut() {}, tick() {}, key() { return false; }, enter() {}, j() { return null; }, heard() {} };
const Photo = AX.Photo || { on: false, open() {}, shut() {}, toggle() {}, key() { return false; }, down() { return false; }, move() { return false; }, up() { return false; }, tick() {}, after() {}, q() { return 0; }, heard() {}, follow() {}, seen() {} };
const WALK = 4.7, RUN = 7.4, xa = new V3(), V = new V3(), V2 = new V3(), Q2 = new T.Quaternion(), SC = new V3();
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };

/* ---- Small sounds: the pond's stones, notes, a hop. Quiet, over the music. ---- */
const Sound = {
  ctx: null, on: true, vols: null,
  // How loud each kind is, apart from the music: { planet, game, guns }. To begin with as loud as the music is turned up (or silent, for whoever had the planet's sounds off).
  level(k) {
    if (!this.vols) { let v = null; try { v = JSON.parse(store.get('axdio_planet_vol')); } catch (e) { /* never set */ } const d = store.get('axdio_planet_quiet') === '1' ? 0 : AX.volNow ? max(.25, AX.volNow()) : 1; this.vols = {}; for (const q of ['planet', 'game', 'guns']) this.vols[q] = v && isFinite(v[q]) ? clamp(+v[q], 0, 1) : d; if (!v) store.set('axdio_planet_vol', JSON.stringify(this.vols)); }
    return this.vols[k];
  },
  set(k, v) { this.level(k); this.vols[k] = clamp(v, 0, 1); store.set('axdio_planet_vol', JSON.stringify(this.vols)); },
  open() { if (this.ctx || !this.on) return; try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.out = this.ctx.createGain(); this.out.gain.value = .16; this.out.connect(this.ctx.destination); } catch (e) { this.ctx = null; } },
  close() { if (this.ctx) this.ctx.close().catch(() => {}); this.ctx = null; },
  play(freq, long = .9, vol = 1, type = 'sine', to = 0) {
    const c = this.ctx, lv = this.level('planet'); if (!c || vol < .03 || lv < .01) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    const t = c.currentTime, g = c.createGain(); g.connect(this.out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * lv, t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + long);
    [[1, 1], [2.01, .28], [3, .1]].forEach(([k, a]) => { const o = c.createOscillator(), og = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq * k, t); if (to) o.frequency.exponentialRampToValueAtTime(to * k, t + long * .8); og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + long + .05); });
  },
  chord(list, gap = .07, vol = .7) { list.forEach((f, i) => setTimeout(() => this.play(f, 1.2, vol), i * gap * 1000)); },
};
const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];

/* ---- Icons ---- */
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  heart: I('<path d="M12 19.5S4.5 15 4.5 9.6A4.1 4.1 0 0 1 12 7.3a4.1 4.1 0 0 1 7.5 2.3C19.5 15 12 19.5 12 19.5z"/>'),
  dance: I('<circle cx="13" cy="4.5" r="2"/><path d="M5 9l4.5-1.5L14 9l4-3M10 8l-.5 6 4 2-.5 5M9.5 14 6 20"/>'), wave: I('<path d="M7 12V6.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v4.5a7 7 0 0 1-12.3 4.5L4 15a1.6 1.6 0 0 1 2.5-2L8 14.5"/>'),
  cheer: I('<path d="M12 3v3M4.5 6 6.5 8M19.5 6l-2 2M5 20l3.5-9 6 6L5 20zM17 12l3-.5M15 14.5l3 2.5"/>'), sit: I('<path d="M6 4v9h9l1 7M6 20v-7M6 9h6"/>'), snowman: I('<circle cx="12" cy="15.5" r="5"/><circle cx="12" cy="6.5" r="3.5"/><path d="M7.5 12.5 4 10.5M16.5 12.5l3.5-2"/>'), jump: I('<path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/>'), snow: I('<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M3.8 11l3.4 1-1 3.3M20.2 13l-3.4-1 1-3.3M6.2 5.7l1 3.3-3.4 1M17.8 18.3l-1-3.3 3.4-1"/>'), chat: I('<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.6A7.5 7.5 0 1 1 20 12z"/>'),
  smile: I('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>'), shirt: I('<path d="M9 4 4 7l1.8 3.5L8 9.5V20h8V9.5l2.2 1L20 7l-5-3a3 3 0 0 1-6 0z"/>'), queue: I('<path d="M4 7h10M4 12h10M4 17h6M18 7v9.5"/><circle cx="16" cy="17" r="2.2"/>'), song: I('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'), invite: I('<circle cx="9.5" cy="8" r="3.5"/><path d="M3 20a6.5 6.5 0 0 1 13 0M18.5 7v6M15.5 10h6"/>'), help: I('<circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.5a2.3 2.3 0 1 1 3.2 2.2c-.7.3-1 .800-1 1.6M12 16.5h.01"/>'), sound: I('<path d="M4 10v4h3l5 4V6l-5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'), quiet: I('<path d="M4 10v4h3l5 4V6l-5 4zM16.5 10l4 4M20.5 10l-4 4"/>'), send: I('<path d="M5 12h13M12.5 6.5 18 12l-5.5 5.5"/>'), pause: I('<path d="M9 6v12M15 6v12"/>'), play: I('<path d="M8 5.5v13l10-6.5z"/>'), next: I('<path d="M6 6v12l9-6zM18 6v12"/>'),
};

/* ---- Being there ---- */
const Planet = {
  Sound, open: false, el: null, w: null, people: new Map(), keys: new Set(), events: [], since: -1,

  async show() {
    if (this.open || !Party.active) return;
    let test; try { test = document.createElement('canvas').getContext('webgl2'); } catch (e) { /* none */ }
    if (!test) { UI.toast("This device can't show 3D pictures (WebGL is off), so the planet can't open here"); return; }
    const x = test.getExtension('WEBGL_lose_context'); if (x) x.loseContext();
    this.open = true; this.id = Party.v.id; this.busyUntil = 0; this.since = -1; this.events = []; this.ask = null; this.go = null; this.goldN = 0; this.panel = null; this.unread = 0; this.typing = false; this.lastFocus = document.activeElement;
    this.frame();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 60)));
    if (!this.open) return;
    try { const hour = hourName(); let seed = 7; for (const c of this.id) seed = (seed * 31 + c.charCodeAt(0)) % 2147483646 + 1; this.w = new World(this.canvas, hour, seed, Sound, +store.get('axdio_planet_wish') || 0); }
    catch (e) { console.error(e); this.shut(); UI.toast("The planet couldn't be drawn on this device"); return; }
    let look = null, spot = null, known = true; try { ({ look, spot } = await api('/api/party/look')); } catch (e) { look = this.look; known = false; /* the server is away: the one of before, or from their name */ }
    if (!this.open) return;
    this.first = !look && known; this.look = AV.clean(look || AV.fromName(U.username));
    // Land by the record, at a place of one's own. Who was here a moment ago (the page was loaded again) is back where they stood or sat.
    let a = 0; for (const c of U.username) a = (a * 31 + c.charCodeAt(0)) % 360;
    const d = spot ? new V3(...spot.d).normalize() : at(24, a), f = spot ? tangent(new V3(...spot.f), d) : toward(d, POLE), me = this.me = { user: U.username, mine: true, av: AV.make(this.look), d, f, cf: f.clone(), z: 0, vz: 0, act: 'idle', seat: -1, stride: 0, speed: 0, floor: R };
    const chair = spot && this.w.seats[spot.s], still = spot && spot.on ? this.stillAt(Party.v) : null; if (chair && !chair.taken && !chair.game && chair.band == null) { me.seat = spot.s; me.act = 'sit'; chair.taken = me.user; }
    this.w.scene.add(me.av.group); this.tag(me); this.people.set(U.username, me);
    this.view = { yaw: 0, pitch: .46, far: 7.6, fly: REDUCED.matches ? 1 : 0, shift: 0, up: 0 };
    if (AX.Vis) AX.Vis.E.attach(); Sound.open();
    this.last = performance.now(); this.t0 = this.last; this.slow = 0; this.frames = 0;
    this.raf = requestAnimationFrame(n => this.loop(n)); this.exchange(); this.now(); this.openGames(still); Arena.open(this); Fishing.open(this); Winter.open(this); Fireworks.open(this); Photo.open(this); Stars.open(this); Birds.open(this); Owl.open(this); Weather.open(this); Balloon.open(this); Groove.open(this); Band.open(this); Book.open(this);
    this.el.classList.add('ready');
    // The server restarts for updates: people walk about meanwhile, and the boards are as it has them after it. (A page from before 2.107 hasn't got this part of party.js.)
    if (Party.onLink) this.off.push(Party.onLink(s => { if (s !== 'back' || !this.open) return; Games.latest = {}; Games.update(Party.v); this.fails = 0; this.exchange(); }));
    if (Party.onPlanet) { const t = setTimeout(() => Party.onPlanet(true), 4000); this.off.push(() => { clearTimeout(t); Party.onPlanet(false); }); }
    if (still) (still.k ? Games.enter(still.k, still.i) : Arena.enter()); else if (chair && chair.band != null) Band.enter(chair);
    if (this.first) setTimeout(() => this.open && !Games.at && !Arena.on && this.panel !== 'maker' && this.maker(), REDUCED.matches ? 200 : 2700); else if (store.get('axdio_planet_seen') !== '1') this.help(true);
  },
  // Where somebody still is whose page was loaded again: at a table (which one, which side), or in the arena.
  stillAt(v) { for (const [k, g] of Object.entries({ ...v.games, ...v.games_more })) { const i = g.u.indexOf(U.username); if (i >= 0) return { k, i }; } return v.arena && v.arena.who.includes(U.username) ? { arena: true } : null; },
  // The tables, which get up from wherever the server still has me: not when I'm about to sit down there again.
  openGames(still) {
    const v = Party.v, free = all => Object.fromEntries(Object.entries(all || {}).map(([k, g]) => [k, { ...g, u: g.u.map(u => (u === U.username ? null : u)) }]));
    if (still && still.k) Party.v = { ...v, games: free(v.games), games_more: free(v.games_more) };
    Games.open(this); Party.v = v;
  },
  hide() { if (!this.open) return; if (Arena.on) Arena.leave(); if (this.back) { const b = this.back; this.back = null; b(); } else this.shut(); },
  shut() {
    if (!this.open) return;
    this.open = false; this.back = null; cancelAnimationFrame(this.raf); clearTimeout(this.net); clearInterval(this.nowT); clearTimeout(this.saveT); if (this.dirty) this.saveLook();
    if (Party.active && Party.v.id === this.id) api(`/api/party/${this.id}/world`, { leave: true }).catch(() => {});
    this.off.forEach(f => f()); this.away(null); this.awayAt = -1; Sound.close(); document.body.classList.remove('on-planet');
    for (const p of this.people.values()) AV.dispose(p.av); this.people.clear(); this.keys.clear();
    this.see(0, true); Book.shut(); Band.shut(); Groove.shut(); Photo.shut(); Stars.shut(); Birds.shut(); Owl.shut(); Weather.shut(); Balloon.shut(); Fishing.shut(); Winter.shut(); Fireworks.shut(); Arena.shut(); Games.shut(); const el = this.el, w = this.w; this.w = null; this.el = null; el.classList.add('out'); if (w) { w.gone = true; w.dispose(); } setTimeout(() => el.remove(), 450);
    if (this.lastFocus && this.lastFocus.isConnected) this.lastFocus.focus({ preventScroll: true });
    Party.paint();
  },

  /* ---- The frame: buttons, panels, fingers and keys ---- */
  frame() {
    const h = HOURS[hourName()], el = this.el = document.createElement('div'); el.id = 'planet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The party planet'); el.dataset.caption = 'clear'; el.style.backgroundColor = h.sky[1]; el.style.setProperty('--sky', `linear-gradient(${h.sky.join(',')})`);
    const b = (a, icon, label, more = '') => `<button type="button" data-pl="${a}" aria-label="${label}" title="${label}" ${more}>${IC[icon]}</button>`;
    el.innerHTML = `<canvas tabindex="-1"></canvas><div class="pl-drag"></div><div class="pl-tags"></div><div class="pl-veil"><b>Flying to the planet</b><i></i></div>
      <header class="pl-top"><button type="button" class="pl-party" data-pl="party"><span class="pl-dot"></span><b></b><small></small></button><div class="pl-chips"><span class="pl-gold" hidden></span></div><div class="pl-r">${b('invite', 'invite', 'Invite people here')}${AX.Photo ? `<button type="button" data-pl="photo" aria-label="Camera" title="Camera (P)">${AX.Photo.CAMERA}</button>` : ''}${b('maker', 'shirt', 'Your avatar')}${b('sound', 'sound', 'Volume')}${b('help', 'help', 'How it works')}${b('close', 'close', 'Leave the planet')}</div></header>
      <button type="button" class="pl-ask" hidden></button><button type="button" class="pl-along" data-pl="along" hidden>Tap to hear the music</button><div class="pl-stick" hidden><i></i></div>
      <footer class="pl-bot"><div class="pl-now"><button type="button" class="pl-cover" data-pl="party" aria-label="The party"></button><div><b></b><small></small><span><i></i></span></div>${b('like', 'heart', 'Like this song', 'aria-pressed="false" hidden')}${b('toggle', 'pause', 'Pause')}${b('next', 'next', 'Next song')}</div>
        <div class="pl-pop" hidden></div>
        <div class="pl-acts">${b('dances', 'dance', 'Dance')}${b('faces', 'smile', 'React')}${b('wave', 'wave', 'Wave')}${b('cheer', 'cheer', 'Cheer')}${b('sit', 'sit', 'Sit down')}${b('jump', 'jump', 'Jump')}${Winter.on() ? b('snowball', 'snow', 'Throw a snowball') + b('roll', 'snowman', 'Roll a snowball') : ''}${b('chat', 'chat', 'Chat')}${b('songs', 'song', 'Add a song')}</div>
        <form class="pl-say" hidden><input maxlength="300" placeholder="Say something" autocomplete="off" aria-label="Say something to the party"><button aria-label="Send">${IC.send}</button></form></footer>
      <aside class="pl-side" hidden></aside><div class="pl-vol" hidden></div><div class="pl-live" aria-live="polite"></div>`;
    document.body.appendChild(el); document.body.classList.add('on-planet');
    this.canvas = el.querySelector('canvas'); this.tags = el.querySelector('.pl-tags'); this.askEl = el.querySelector('.pl-ask'); this.side = el.querySelector('.pl-side'); this.pop = el.querySelector('.pl-pop'); this.sayEl = el.querySelector('.pl-say'); this.stick = el.querySelector('.pl-stick');
    this.off = []; const on = (t, e, f, o) => { t.addEventListener(e, f, o); this.off.push(() => t.removeEventListener(e, f, o)); };
    on(el, 'click', e => this.click(e)); on(el, 'input', e => { const k = e.target.dataset.vol; if (k) this.setVol(k, +e.target.value / 100, e.target); }); on(el, 'change', e => { const k = e.target.dataset.vol; if (k) this.sample(k); }); on(this.askEl, 'click', () => this.use());
    on(this.sayEl, 'submit', e => { e.preventDefault(); const i = this.sayEl.querySelector('input'), t = i.value.trim(); if (t) { i.value = ''; Party.say(t); } this.say(false); });
    on(window, 'keydown', e => this.key(e, true), true); on(window, 'keyup', e => this.key(e, false), true); on(window, 'blur', () => { this.keys.clear(); if (Band.downs) Band.downs.forEach(x => x.clear()); });
    on(window, 'resize', () => this.w && this.w.resize()); on(document, 'visibilitychange', () => { this.keys.clear(); this.last = performance.now(); this.poke(); });
    on(this.canvas, 'webglcontextlost', e => { e.preventDefault(); if (this.open) { this.hide(); UI.toast('The 3D picture stopped. Open the planet again to go back'); } });
    this.fingers(on);
    // Back leaves the arena first, then the planet.
    const grab = () => { this.back = UI.planetBack(() => { this.back = null; if (Arena.on) { Arena.goBack(); setTimeout(() => this.open && !this.back && grab(), 60); } else this.shut(); }); }; if (UI.planetBack) grab();
    this.nowT = setInterval(() => this.now(), 500); this.canvas.focus({ preventScroll: true });
  },
  click(e) {
    const b = e.target.closest('[data-pl]'); if (!b || !this.w && b.dataset.pl !== 'close') return;
    const a = b.dataset.pl; haptic(8); if (a !== 'chat' && !this.side.contains(b)) this.canvas.focus({ preventScroll: true });
    if (a === 'close') this.hide(); else if (a === 'invite') Party.invite(); else if (a === 'side-close') this.sidebar(null); else if (a === 'maker') this.maker(); else if (a === 'party') this.party(); else if (a === 'songs') this.songs(); else if (a === 'help') this.help();
    else if (a === 'sound') this.sounds(); else if (a === 'fishbook') Fishing.book(); else if (a === 'snowball') Winter.throw(); else if (a === 'roll') Winter.roll(); else if (a === 'snow') { Winter.set(b.dataset.v === '1'); this.hide(); setTimeout(() => Party.planet(), 750); }
    else if (a === 'dances' || a === 'faces') this.popup(a); else if (a === 'act') { this.act(b.dataset.a); } else if (a === 'react') { Party.op('react', { emoji: b.dataset.e }); this.popup(null); }
    else if (a === 'angel') { this.popup(null); Winter.angel(); } else if (a === 'rocket') { this.popup(null); Fireworks.launch(); } else if (a === 'sparkler') { this.popup(null); Fireworks.sparkler(); } else if (a === 'photo') Photo.toggle(); else if (a === 'wave' || a === 'cheer') this.act(a); else if (a === 'sit') this.sit(); else if (a === 'jump') this.jump(); else if (a === 'chat') this.chat(); else if (a === 'like') this.like(); else if (a === 'unlock') { Party.tab = 'chat'; this.sidebar(null); this.party(); }
    else if (a === 'near') { this.near = b.dataset.v === '1'; store.set('axdio_planet_near', b.dataset.v); this.awayAt = -1; b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    else if (a === 'picture') { store.set('axdio_planet_wish', b.dataset.v); store.set('axdio_planet_level', '0'); this.hide(); setTimeout(() => Party.planet(), 750); }
    else if (a === 'toggle') Party.op(Party.v.state.playing ? 'pause' : 'resume'); else if (a === 'next') Party.op('next'); else if (a === 'along') Party.listenAlong();
    else if (a === 'opt') { this.look = AV.clean({ ...this.look, [b.dataset.k]: +b.dataset.v }); this.wear(b.dataset.k); } else if (a === 'tab') { this.tab = b.dataset.k; this.drawMaker(); } else if (a === 'dice') { this.look = AV.clean(AV.random()); this.wear(); } else if (a === 'add') this.add(b);
  },
  popup(kind) {
    const p = this.pop; if (!kind || this.popKind === kind && !p.hidden) { p.hidden = true; this.popKind = null; return; }
    this.popKind = kind; p.hidden = false;
    p.innerHTML = kind === 'dances' ? AV.DANCES.map(([k, n], i) => `<button type="button" data-pl="act" data-a="${k}"><kbd>${i + 1}</kbd>${n}</button>`).join('') + (this.w && this.w.angels ? '<button type="button" data-pl="angel"><kbd>V</kbd>Snow angel</button>' : '') + '<button type="button" data-pl="rocket"><kbd>K</kbd>Firework</button><button type="button" data-pl="sparkler"><kbd>N</kbd>Sparkler</button>' : (Party.v.reactions || []).map(e => `<button type="button" class="e" data-pl="react" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('');
  },
  say(on) { if (on && window.AXGuest && !(AX.E2EE && AX.E2EE.state === 'ready')) { Party.say(''); return; } this.sayEl.hidden = !on; if (on) { this.popup(null); this.sayEl.querySelector('input').focus(); } else this.canvas.focus({ preventScroll: true }); },
  key(e, down) {
    if (document.querySelector('.modal-wrap, #layers .dialog, #layers .sheet')) return;
    const t = e.target, typing = t && t.closest && t.closest('input, textarea, select, [contenteditable]');
    if (typing) { if (down && e.key === 'Escape') { e.stopPropagation(); t.blur(); if (this.sayEl.contains(t)) this.say(false); else if (Arena.on && Arena.adding) this.sidebar(null); } this.keys.clear(); return; }
    if (this.volKey(e, down)) return; if (Arena.on) { Arena.key(e, down); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || /^(F\d|Media)/.test(e.key)) return;
    e.stopPropagation(); const c = e.code || '', focused = t && t.closest && t.closest('#planet button');
    if (!down) { this.keys.delete(c); if (Games.at) Games.key(e, false); if (Band.on) Band.key(e, false); return; }
    if (focused && (c === 'Enter' || c === 'Space')) return;            // a focused button is pressed
    if (/^(Arrow|Space)/.test(c)) e.preventDefault();
    if (Games.at && Games.key(e, true)) return;
    if (Band.on && Band.key(e, true)) return;
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(c)) { this.keys.add(c); if (!c.startsWith('Shift')) this.go = null; return; }
    if (e.repeat) return;
    if (Photo.on && Photo.key(c)) { e.preventDefault(); return; }
    if (c === 'Space') this.jump(); else if (c === 'KeyE') this.use(); else if (c === 'Enter' || c === 'KeyT') { e.preventDefault(); this.say(true); } else if (/^(Digit|Numpad)[1-6]$/.test(c)) this.act('dance' + c.slice(-1)); else if (c === 'KeyF') this.act('wave'); else if (c === 'KeyC') this.act('cheer'); else if (c === 'KeyX') this.sit(); else if (c === 'KeyQ') this.popup('faces'); else if (c === 'KeyL') this.like(); else if (c === 'KeyH') this.chat(); else if (c === 'KeyB') Book.show(); else if (c === 'KeyG') Winter.throw(); else if (c === 'KeyR') Winter.roll(); else if (c === 'KeyV' && this.w.angels) Winter.angel(); else if (c === 'KeyK') Fireworks.launch(); else if (c === 'KeyN') { Fireworks.sparkler(); if (Photo.on) Photo.paint(); } else if (c === 'KeyP') Photo.toggle();
    else if (c === 'Escape') { if (!this.side.hidden) this.sidebar(null); else if (!this.pop.hidden) this.popup(null); else this.hide(); }
  },
  // One finger low on the left walks, any other looks around, two zoom; a tap (or click) goes there.
  fingers(on) {
    const c = this.canvas, live = new Map(); let pinch = 0;
    on(c, 'pointerdown', e => { if (!this.w) return; if (Arena.on) { if (e.pointerType !== 'mouse') c.setPointerCapture(e.pointerId); Arena.down(e); return; } c.setPointerCapture(e.pointerId); if (Games.at) { Games.down(e); return; } if (Photo.down(e)) return; const walk = e.pointerType !== 'mouse' && e.clientX < innerWidth * .55 && e.clientY > innerHeight * .28 && ![...live.values()].some(p => p.walk); live.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, walk, far: 0 }); pinch = 0; if (document.activeElement && this.sayEl.contains(document.activeElement)) this.say(false); });
    on(c, 'pointermove', e => {
      if (Arena.on) { Arena.drags(e); return; }
      if (Games.at && this.w) { Games.drags(e); return; }
      if (Photo.move(e)) return;
      const p = live.get(e.pointerId); if (!p || !this.view) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.far = max(p.far, Math.hypot(p.x - p.x0, p.y - p.y0));
      if (p.walk) { if (p.far < 6) return; let x = p.x - p.x0, y = p.y - p.y0; const l = Math.hypot(x, y), over = max(0, l - 60) / max(l, 1); p.x0 += x * over; p.y0 += y * over; x = p.x - p.x0; y = p.y - p.y0; const k = min(1, 52 / max(1, Math.hypot(x, y))); this.thumb = [x * k / 52, -y * k / 52]; this.go = null; this.stick.hidden = false; this.stick.style.transform = `translate(${p.x0}px,${p.y0}px)`; this.stick.firstChild.style.transform = `translate(${x * k}px,${y * k}px)`; return; }
      const look = [...live.values()].filter(q => !q.walk);
      if (look.length > 1) { const s = Math.hypot(look[0].x - look[1].x, look[0].y - look[1].y); if (pinch) this.view.far = clamp(this.view.far * pinch / s, 3.2, 17); pinch = s; return; }
      if (p.far > 6) { this.view.yaw -= dx * .0062; this.view.pitch = clamp(this.view.pitch + dy * .0045, .06, 1.25); this.view.held = performance.now(); }
    });
    const up = e => { if (Arena.on) { Arena.up(e); live.delete(e.pointerId); return; } if (Photo.up(e)) return; if (Games.at && this.w && !live.has(e.pointerId)) { Games.up(e); return; } const p = live.get(e.pointerId); if (!p) return; live.delete(e.pointerId); pinch = 0; if (p.walk) { this.thumb = null; this.stick.hidden = true; } if (e.type === 'pointerup' && p.far < 9 && e.timeStamp - p.t < 400) this.tap(e.clientX, e.clientY); };
    on(c, 'pointerup', up); on(c, 'pointercancel', up); on(c, 'wheel', e => { e.preventDefault(); if (Arena.on) Arena.wheel(e); else if (Games.at) Games.wheel(e); else if (this.view) this.view.far = clamp(this.view.far * exp(e.deltaY * .0011), 3.2, 17); }, { passive: false });
  },
  tap(x, y) {
    if (!this.me) return; const cam = this.w.cam, dir = V.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2, .5).unproject(cam).sub(cam.position).normalize().clone(), o = cam.position;
    for (const g of Object.values(this.w.tables)) { V2.copy(g.g.position).addScaledVector(g.d, g.high); const k = V2.clone().sub(o).dot(g.d) / dir.dot(g.d); if (k > 0 && o.clone().addScaledVector(dir, k).distanceTo(V2) < (g.k === 'pool' ? 1 : .62)) { this.go = { d: g.d.clone(), game: g.k, t: 0 }; return; } }
    for (const p of this.people.values()) if (!p.mine) { V2.copy(p.av.group.position).addScaledVector(p.d, .75).sub(o); const k = V2.dot(dir); if (k > 0 && V2.addScaledVector(dir, -k).length() < .6) { this.go = { d: p.d.clone(), person: p.user, t: 0 }; return; } }
    const b = o.dot(dir), c = o.lengthSq() - (R + .1) ** 2, q = b * b - c; if (q < 0) return; const d = o.clone().addScaledVector(dir, -b - sqrt(q)).normalize();
    let seat = null, best = .85; for (const s of this.w.seats) { const k = dist(s.d, d); if (k < best && !s.taken && !s.off) { best = k; seat = s; } }
    this.go = { d: seat ? (seat.at || seat.d).clone() : d, seat, t: 0 };
  },

  /* ---- What one can do ---- */
  poke() { if (!this.open || !this.me) return; this.busyUntil = performance.now() + 900; if (!this.flying) { clearTimeout(this.net); this.net = setTimeout(() => this.exchange(), 25); } else this.again = true; },
  stand() { const m = this.me; if (Balloon.aloft(m)) return; if (m.seat >= 0) { const s = this.w.seats[m.seat]; s.taken = null; m.seat = -1; m.d = near(s.d, m.f, 0, .75); m.z = .3; m.vz = 1.5; } m.act = 'idle'; m.until = 0; },
  act(a) { const m = this.me; if (!m) return; if (m.act === a && a.startsWith('dance')) { m.act = 'idle'; } else { if (m.seat >= 0 || m.act === 'sit') this.stand(); m.act = a; m.until = a.startsWith('dance') ? 0 : performance.now() + 2300; } this.go = null; this.poke(); },
  sit(seat) {
    const m = this.me; if (!m) return; if (m.seat >= 0 || m.act === 'sit') { this.stand(); this.poke(); return; }
    if (!seat) { let best = 1.7; for (const s of this.w.seats) if (!s.taken && !s.off && dist(s.at || s.d, m.d) < best) { best = dist(s.at || s.d, m.d); seat = s; } }
    if (seat && seat.game) { this.go = null; Games.enter(seat.game, seat.side); return; }
    if (seat && seat.band != null) { this.go = null; Band.enter(seat); return; }
    m.act = 'sit'; m.until = 0; this.go = null; if (seat && !seat.taken && !seat.off) { m.seat = seat.i; seat.taken = m.user; Sound.play(220, .25, .25); } this.poke();
  },
  jump() { const m = this.me; if (!m || Balloon.aloft(m)) return; if (m.seat >= 0 || m.act === 'sit' || m.act === 'angel') this.stand(); if (m.z > .02) { this.jumpSoon = this.last + 240; return; } this.jumpSoon = 0; m.vz = 6.4; m.air = true; Sound.play(300, .22, .35, 'sine', 560); this.events.push({ k: 'jump' }); this.poke(); },
  use() {
    const a = this.ask; if (Fishing.st) { Fishing.use(); return; } if (!a) return; if (a.groove) Groove.hit(); else if (a.fish) Fishing.use(); else if (a.roll) Winter.leave(a); else if (a.gift) Winter.unwrap(a.gift); else if (a.hare) Winter.pet(); else if (a.star) Stars.take(); else if (a.bird) Birds.feed(); else if (a.owl) Owl.use(a); else if (a.balloon) Balloon.use(a); else if (a.act === 'arena') { this.thumb = null; this.stick.hidden = true; Arena.enter(); } else if (a.game) Games.enter(a.game); else if (a.seat) this.sit(a.seat); else if (a.act === 'songs') this.songs(); else if (a.act === 'stand') { this.stand(); this.poke(); } else if (a.act === 'rocket') Fireworks.launch(); else if (a.act === 'sparkler' || a.spark) Fireworks.sparkler(true);
    else if (a.act === 'lantern') { if (performance.now() < (this.wishAt || 0)) return; this.wishAt = performance.now() + 1500; this.happens('lantern', this.me); this.events.push({ k: 'lantern' }); this.poke(); }
    else if (a.person) { this.events.push({ k: 'five', to: a.person }); this.happens('five', this.me, a.person); this.poke(); }
  },
  happens(k, p, to, e) {
    if (!p) return; const pos = p.av.group.position.clone().addScaledVector(p.d, 1.2), vol = this.loud(p.d);
    if (k === 'jump' && !p.mine) { if (p.z < .05) { p.vz = 6.4; p.air = true; } }
    if (k === 'lantern') { this.w.lantern(p.d, p.f, floor(Math.random() * 5)); Sound.chord([523.25, 659.25, 783.99], .09, .4 * vol); }
    if (k === 'five') { const q = this.people.get(to); if (!q) return; for (const [x, y] of [[p, q], [q, p]]) { if (x.seat < 0) { x.f = toward(x.d, y.d); if (x.gf) x.gf.copy(x.f); } x.five = performance.now() + 650; } pos.lerp(q.av.group.position.clone().addScaledVector(q.d, 1.2), .5); this.w.burst(pos, 26, ['#ffd166', '#ff8fa3', '#8fe3d0'], 3, .8); Sound.play(900, .12, .6 * vol, 'square', 300); if (to === U.username) { haptic(30); this.live(`${Party.nameOf(p.user)} gave you a high five`); } }
    if (k === 'catch' && e && !p.mine) Fishing.seen(p, e);
    if (k === 'snow' && e) Winter.seen(p, e);
    if (k === 'gift' && e) Winter.opened(p, e);
    if (k === 'rocket' && e) Fireworks.seen(p, e);
    if (k === 'photo' && e && !p.mine) Photo.seen(p, e);
    if (k === 'burn') Balloon.seen(p);
    if (k === 'stars') { this.w.fireworks(this.me.d); if (!p.mine) UI.toast(`${Party.nameOf(p.user)} found every golden note!`); }
  },
  live(t) { const l = this.el && this.el.querySelector('.pl-live'); if (l) l.textContent = t; },
  loud(d) { return clamp(1.15 - dist(d, this.me.d) / 13, 0, 1); },

  /* ---- Moving over the ball ---- */
  walk(m, dir, speed, dt) { const k = xa.crossVectors(m.d, dir).normalize(), q = Q2.setFromAxisAngle(k, speed * dt / R); m.d.applyQuaternion(q).normalize(); tangent(m.f.applyQuaternion(q), m.d); if (m.cf) tangent(m.cf.applyQuaternion(q), m.d); },
  bump(m) { let hit = false; for (const [c, r] of this.w.solids) { const need = r + .28; if (c.dot(m.d) < cos((need + .1) / R)) continue; const k = dist(c, m.d); if (k < need) { const away = toward(m.d, c).negate(); m.d.addScaledVector(away, (need - k) / R).normalize(); hit = true; } } tangent(m.f, m.d); if (m.cf) tangent(m.cf, m.d); return hit; },
  // The ground under someone: grass, the record, a stone in the pond (which rings), the jetty, or the water's floor.
  under(p) {
    let y = R + height(p.d); if (dist(p.d, POLE) < DISC) y = R + .12;
    let pad = null; if (dist(p.d, P.pond) < POND + 1.3) { for (const s of this.w.pads) if (dist(s.d, p.d) < s.r) { pad = s; y = R + s.y; } const dock = !pad && this.w.dock(p.d); if (dock) y = R + .1; p.ice = !dock && !!this.w.ice && (pad || y < Winter.ICE); if (p.ice && !pad) y = Winter.ICE; p.wet = !pad && y < R - .2; } else p.wet = p.ice = false;
    if (pad !== p.pad) { p.pad = pad; if (pad && p.z < .3) { pad.on = 1; Sound.play(SCALE[pad.i], 1.5, .9 * this.loud(p.d)); } }
    return y;
  },
  fall(p, dt) {
    const y = this.under(p); p.floor += (y - p.floor) * min(1, dt * 14);
    if (p.vz > 0 && p.z <= 0) p.spinning = p.ice && !REDUCED.matches;
    if (p.vz || p.z > 0) { p.z += p.vz * dt; p.vz -= 17 * dt; if (p.z <= 0) { if (p.spinning) { p.spinning = false; if (p.ice) Winter.landed(p); } if (p.air && p.vz < -4) { this.w.burst(V.copy(p.d).multiplyScalar(p.floor + .1), 7, this.w.hour.path, 1.5, .5, 2); if (p.pad) { p.pad.on = 1; Sound.play(SCALE[p.pad.i], 1.5, .9 * this.loud(p.d)); } } p.z = 0; p.vz = 0; p.air = false; } }
    if (p.seat < 0 && p.vz <= 0) for (const h of this.w.hops) if (p.z < .75 && dist(h.d, p.d) < h.r) { p.vz = 10.5; p.z = max(p.z, .05); p.air = true; h.sq = 1; Sound.play(170, .4, .6 * this.loud(p.d), 'sine', 520); if (p.mine) haptic(15); break; }
  },
  // On the way to a tapped place: keep to the edge of whatever stands in between.
  around(m, dir) {
    const g = this.go, end = dist(m.d, g.d); let best = 9, hit = null; for (const e of this.w.solids) { const [c, r] = e, k = dist(c, m.d); if (k > r + 2.6 || k - r > end || k - r > best || dist(c, g.d) < r + .3) continue; const t = toward(m.d, c), need = r + .4, lim = k > need ? Math.asin(need / k) : PI / 2 + .12, a = Math.acos(clamp(t.dot(dir), -1, 1)); if (a < lim) { best = k - r; hit = { e, t, lim, s: V2.crossVectors(t, dir).dot(m.d) < 0 ? -1 : 1 }; } }
    if (!hit) return; if (g.by !== hit.e) { g.by = hit.e; g.side = hit.s; } dir.copy(hit.t).applyAxisAngle(m.d, g.side * hit.lim); tangent(dir, m.d);
  },
  own(dt, now) {
    const m = this.me, k = this.keys, has = (...a) => a.some(x => k.has(x)); let x = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), y = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0), run = has('ShiftLeft', 'ShiftRight'), force = 1;
    if (this.jumpSoon) { if (now > this.jumpSoon) this.jumpSoon = 0; else if (m.z <= .02) this.jump(); }
    if (this.thumb) { [x, y] = this.thumb; force = min(1, Math.hypot(x, y)); run = force > .9; force = .3 + force * .7; }
    this.far = x || y ? (this.far || 0) + dt : 0; if (this.far > 1.6 && y > 0) run = true;           // keep going and it becomes a run
    if (this.maker.on || Games.at) { x = y = 0; this.go = null; }
    const v = this.view, moving = x || y; let dir = null;
    // A look round with the mouse or a finger stays a moment, then the camera takes it from there.
    const free = now - (v.held || 0) > (moving ? 450 : 900); if ((moving || this.go) && free && v.yaw) { m.cf.applyAxisAngle(m.d, v.yaw); tangent(m.cf, m.d); v.yaw = 0; }
    if (moving) { this.go = null; const cf = V.copy(m.cf).applyAxisAngle(m.d, v.yaw).clone(), right = new V3().crossVectors(cf, m.d); dir = cf.multiplyScalar(y).addScaledVector(right, x); tangent(dir, m.d); }
    else if (this.go) {
      const g = this.go, left = dist(m.d, g.d), who = g.person && this.people.get(g.person); if (who) g.d.copy(who.d); g.t += dt;
      if (left < (g.person ? 1.15 : g.game ? (g.game === 'pool' ? 1.6 : 1.25) : g.seat ? 1.05 : .15) || g.t > 25 || g.stuck > 2.2) { this.go = null; if (g.game) { if (left < 2.6) Games.enter(g.game); } else if (g.seat && left < 1.8) this.sit(g.seat); else if (g.person && left < 1.9) { this.ask = { person: g.person }; this.use(); } } else { dir = toward(m.d, g.d); run = left > 9; }
    }
    const ice = m.ice && m.seat < 0; if (!ice) m.iceT = 0; else if (this.go && dist(m.d, this.go.d) < .7) { this.go = null; dir = null; }
    if (dir || ice && m.vel && m.vel.lengthSq() > .0025) {
      if (dir && (m.seat >= 0 || m.act !== 'idle')) this.stand();
      if (dir && this.go) this.around(m, dir);
      if (ice) { m.pace = Winter.skate(this, m, dir, run, force, dt); } else {
      m.pace = (m.pace || 0) + (((run ? RUN : WALK) * max(.35, force) * (m.wet ? .7 : 1) * Winter.drag()) - (m.pace || 0)) * min(1, dt * 7); const speed = m.pace, turn = 1 - exp(-dt * 11); if (m.f.dot(dir) < -.98) m.f.applyAxisAngle(m.d, .4); m.f.lerp(dir, turn); tangent(m.f, m.d);
      const was = this.go ? dist(m.d, this.go.d) : 0; this.walk(m, dir, speed, dt); const hit = this.bump(m); if (this.go) this.go.stuck = hit && was - dist(m.d, this.go.d) < speed * dt * .25 ? (this.go.stuck || 0) + dt : max(0, (this.go.stuck || 0) - dt * .2); }
      const speed = m.pace;
      // The camera swings round behind by itself: quickest when walking sideways, not at all when coming towards it.
      if (free) {
        const side = V2.crossVectors(m.cf, m.f).dot(m.d), ahead = m.cf.dot(m.f), calm = REDUCED.matches ? .5 : 1;
        v.swing = (v.swing || 0) + (side * (this.go ? 2.3 : ahead < -.5 ? .35 : 1.55) * calm * min(1, m.speed / WALK) - (v.swing || 0)) * min(1, dt * 5);
        m.cf.applyAxisAngle(m.d, v.swing * dt); tangent(m.cf, m.d); v.pitch += (clamp(v.pitch, .34, .62) - v.pitch) * min(1, dt * 1.2);
      } else v.swing = 0;
      m.want = speed; this.busyUntil = now + 500; if (!m.moving) { m.moving = true; this.poke(); }
    } else { m.want = 0; m.pace = 0; v.swing = 0; if (m.moving) { m.moving = false; this.poke(); } if (m.seat < 0 && m.act !== 'sit') this.bump(m); }
    m.speed += (m.want - m.speed) * min(1, dt * 12);
    if (m.until && now > m.until) { m.until = 0; m.act = 'idle'; this.poke(); }
    if (m.seat < 0) this.fall(m, dt); this.gold();
    if (!this.askT || now > this.askT) { this.askT = now + 120; this.prompt(); }
  },
  others(p, dt, now) {
    if (p.m && now - p.heard < 450) { const k = xa.crossVectors(p.gd, p.gf).normalize(); p.gd.applyQuaternion(Q2.setFromAxisAngle(k, WALK * dt / R)).normalize(); tangent(p.gf, p.gd); }
    const far = dist(p.d, p.gd); if (far > 9) p.d.copy(p.gd); else p.d.lerp(p.gd, 1 - exp(-dt * 8)).normalize();
    const v = min(RUN * 1.2, dist(p.d, p.was || p.d) / max(dt, .001)); (p.was = p.was || new V3()).copy(p.d); p.speed += ((p.m || far > .3 ? v : 0) - p.speed) * min(1, dt * 9);
    if (p.f.dot(p.gf) < -.98) p.f.applyAxisAngle(p.d, .3); p.f.lerp(p.gf, 1 - exp(-dt * 10)); tangent(p.f, p.d); if (p.seat < 0) this.fall(p, dt);
  },
  gold() { const m = this.me; for (const g of this.w.gold) if (!g.got && dist(g.d, m.d) < .85 && m.z < 1.6) { g.got = true; g.g.visible = false; this.goldN++; this.w.burst(g.g.position, 34, ['#ffd45a', '#fff3c0'], 3.2, .9); Sound.chord([SCALE[this.goldN % 8] * 2, SCALE[(this.goldN + 2) % 8] * 2, SCALE[(this.goldN + 4) % 8] * 2], .06, .6); haptic(20); const e = this.el.querySelector('.pl-gold'), all = this.w.gold.length; e.hidden = false; e.textContent = `♪ ${this.goldN} of ${all}`; if (this.goldN === all) { e.textContent = '♪ All found!'; Book.mark('gold'); this.act('cheer'); this.happens('stars', m); this.events.push({ k: 'stars' }); this.poke(); setTimeout(() => { if (!this.open) return; this.goldN = 0; e.hidden = true; this.w.gold.forEach(x => { x.got = false; x.g.visible = true; }); }, 45000); } } },
  prompt() {
    const m = this.me; let a = null, best = 99;
    if (this.maker.on || Games.at || Band.on) a = null; else if (m.seat >= 0) a = Balloon.ask(m) || { act: 'stand', label: 'Stand up' };
    else {
      for (const s of this.w.seats) { const k = dist(s.at || s.d, m.d); if (!s.game && !s.taken && !s.off && k < (s.at ? 1.2 : 1.8) && k < best) { best = k; a = { seat: s, label: s.name }; } }
      for (const t of this.w.things) { const k = dist(t.d, m.d); if (k < t.r && k < best) { best = k; a = { act: t.act, label: t.label }; } }
      for (const t of Object.values(this.w.tables)) { const k = dist(t.d, m.d); if (k < (t.k === 'pool' ? 2.3 : 1.75) && k < best) { best = k; a = { game: t.k, label: Games.label(t.k) }; } }
      for (const p of this.people.values()) if (!p.mine && !p.z0) { const k = dist(p.d, m.d); if (k < 1.65 && k < best + .3) { best = k; a = { person: p.user, label: `High five ${Party.nameOf(p.user)}` }; } }
      const k = Fireworks.ask(m); if (k) { best = k.k; a = k; }
      const g = Winter.ask(m); if (g && g.k < best + .4) { best = g.k; a = g; }
      const st = Stars.ask(m); if (st && st.k < best + .4) { best = st.k; a = st; }
      const bd = !a && Birds.ask(m); if (bd) a = bd;
      const ow = Owl.ask(m); if (ow && (ow.now || ow.owl === 'feather' || !a)) a = ow;
      const bl = !a && Balloon.ask(m); if (bl) a = bl;
      const f = Fishing.ask(m); if (f && (Fishing.st || !a)) a = f; else if (Fishing.st) a = null;
      const gr = Groove.ask(m); if (gr && !Fishing.st) a = gr;
    }
    this.ask = a; const e = this.askEl, text = a ? a.label : ''; if (e.dataset.t !== text) { e.dataset.t = text; e.hidden = !a; e.innerHTML = a ? `<kbd>E</kbd>${esc(text)}` : ''; } e.classList.toggle('hot', !!(a && a.hot));
  },

  /* ---- Every frame ---- */
  loop(now) {
    if (!this.open || !this.w) return; this.raf = requestAnimationFrame(n => this.loop(n));
    const real = (now - this.last) / 1000, dt = clamp(real, .001, .05), t = (now - this.t0) / 1000, w = this.w, m = this.me; this.last = now;
    if (Arena.on) { this.see(0, true); Winter.hush(); Beat.tick(dt, now / 1000); this.hear(now); Arena.frame(clamp(real, .001, .1), now, real); return; }
    if (t > 4 && real < .5 && !+store.get('axdio_planet_wish')) { this.frames++; this.slow += real; if (this.frames === 90) { if (this.slow / 90 > .0235 && !this.steady) this.steady = !w.slower(); this.frames = this.slow = 0; } }
    Beat.tick(dt, now / 1000); this.own(dt, now);
    const bloom = floor(Beat.n / 2) !== this.bar; this.bar = floor(Beat.n / 2);
    for (const p of this.people.values()) {
      if (!p.mine) { this.others(p, dt, now); Photo.follow(p, dt, now); } const g = p.av.group, doze = p.z0; let pose = doze ? 'sleep' : p.act;
      const ps = p.seat >= 0 && w.seats[p.seat]; if (ps) { const s = ps; s.anchor.updateWorldMatrix(true, false); s.anchor.matrixWorld.decompose(g.position, g.quaternion, SC); p.d.copy(g.position).normalize(); p.f.set(0, 0, 1).applyQuaternion(g.quaternion); tangent(p.f, p.d); p.floor = g.position.length(); if (pose === 'idle') pose = 'sit'; }
      else { g.position.copy(p.d).multiplyScalar(p.floor + p.z); face(g.quaternion, p.d, p.f); if (p.air || p.z > .12) pose = p.spinning ? 'spin' : 'air'; else if (p.speed > .4) pose = p.ice ? p.mine && !p.push ? 'glide' : 'skate' : 'walk';
        // A jump on the ice turns round and round, and lands facing the way it began.
        if (p.spinning) p.spin = (p.spin || 0) + dt * 15; else if (p.spin) { const to = Math.round(p.spin / (PI * 2)) * PI * 2; p.spin += (to - p.spin) * min(1, dt * 14); if (abs(to - p.spin) < .02) p.spin = 0; } if (p.spin) g.rotateY(p.spin); }
      if (pose === 'idle' && p.spk) pose = p.pen ? 'draw' : p.spkTo ? 'sparkto' : 'spark'; if (p.band && (pose === 'sit' || pose === 'idle')) pose = p.band.pose; p.av.pen = p.pen; if (p.five > now) pose = 'cheer'; p.stride += p.speed * dt * 2.5;
      AV.pose(p.av, pose, dt, t + (p.off || 0), Beat.n, Beat.level * (REDUCED.matches ? .3 : 1), clamp(p.speed / WALK, 0, 1.25), p.stride);
      if (bloom && pose.startsWith('dance')) w.bloom(p.d); if (p.wet && p.speed > 1 && Math.random() < dt * 9) { w.burst(V.copy(p.d).multiplyScalar(R), 2, '#bfeaff', 1.6, .5, 4); if (Math.random() < .3) w.ripple(p.av.group.position); }
    }
    Photo.tick(dt, now); Fishing.tick(dt, now, t); Winter.tick(dt, now); Fireworks.tick(dt, t); Stars.tick(dt, now); Birds.tick(dt, now); Owl.tick(dt, now); Weather.tick(dt, now); Balloon.tick(dt, now); Groove.tick(dt, now); Band.tick(dt, now); Book.tick(dt); this.hear(now); w.tick(t, dt, m.d); Games.tick(dt); this.camera(dt, t); Games.camera(w.cam, dt); this.see(dt); w.light(m.d, m.cf); this.feet(); w.grass(w.cam); w.draw(); Photo.after(); this.labels(now);
  },
  // The music comes from the speakers by the record: walking away it fades and echoes, on the far side it's a party in the
  // distance. In the Android app, the app does that to its own sound.
  near: store.get('axdio_planet_near') !== '0', heardAt: 0, awayAt: -1,
  canFade: () => !!(window.AxdioNative ? window.AxdioNative.far : AX.FX.ctx),
  hear(now) {
    const gone = now - this.heardAt; if (gone < 90) return; this.heardAt = now;
    const k = Arena.on ? 0 : clamp((dist(this.me.d, POLE) - 6) / 34, 0, 1), to = Arena.on ? Arena.hush() : this.near ? k * k * (3 - 2 * k) : 0; let v = to;
    if (Arena.on || this.hushed) { const at = max(0, this.awayAt), step = min(gone, 500) * .00034; v = at + clamp(to - at, -step, step); this.hushed = Arena.on || v !== to; }        // down as a match starts, and swelling back when it's decided
    if (Math.abs(v - this.awayAt) < .004 && (v || !this.awayAt) && !(this.hushed && v !== this.awayAt)) return; this.awayAt = v; this.away(v);
  },
  away(v) { if (window.AxdioNative) { if (window.AxdioNative.far) window.AxdioNative.far(v || 0); } else AX.FX.setAway(v); },
  // The grass gives way to the people nearest the camera.
  feet() { const w = this.w.walkers, m = this.me; let i = 0; for (const p of [...this.people.values()].sort((a, b) => b.d.dot(m.d) - a.d.dot(m.d))) { if (i > 7) break; if (p.seat < 0 && !p.z0) { const g = p.av.group.position; w[i++].set(g.x, g.y, g.z, p.z > .5 ? 0 : 1); } } for (; i < 8; i++) w[i].w = 0; },
  camera(dt, t) {
    const v = this.view, m = this.me, cam = this.w.cam, mk = this.maker.on, e = min(1, dt * 5); if (v.fly < 1) v.fly = min(1, v.fly + dt / 3); const fly = 1 - Math.pow(1 - v.fly, 3);
    v.mk = (v.mk || 0) + ((mk ? 1 : 0) - (v.mk || 0)) * e; const up = v.lookUp = (v.lookUp || m.d.clone()).lerp(m.d, 1 - exp(-dt * 12)).normalize();
    const back = V.copy(m.cf).applyAxisAngle(m.d, v.yaw).negate(); if (v.mk > .01) { V2.copy(m.f).applyAxisAngle(m.d, v.yaw + .25); if (V2.dot(back) < -.95) V2.applyAxisAngle(m.d, .5); back.lerp(V2, v.mk); } tangent(back, up);
    const pitch = v.pitch * (1 - v.mk) + .1 * v.mk; let far = (v.far * (1 - v.mk) + (innerWidth > 760 ? 4.4 : 6.2) * v.mk) * fly + 62 * (1 - fly); const feet = m.d.clone().multiplyScalar(m.floor + m.z * .55); if (m.seat >= 0) feet.copy(m.av.group.position);
    const aim = v.aim = (v.aim || feet.clone()).lerp(feet, 1 - exp(-dt * 16)), eye = 1.25 * (1 - v.mk) + .78 * v.mk; let p = pitch + (1 - fly) * .5;
    // Up in the balloon: further back and a little higher, to see the planet below.
    v.bw = (v.bw || 0) + (Balloon.wide() - (v.bw || 0)) * min(1, dt * .8); if (v.bw > .002) { far *= 1 + v.bw * 1.6; p += v.bw * .3; }
    // Something in the way: look from higher up, and only then from closer. A solid can say how high it reaches, how wide
    // it is up there, and where it starts (a tree's crown).
    const free = q => { for (let i = 3; i <= 10; i++) { V2.copy(aim).addScaledVector(up, eye + sin(q) * far * i / 10).addScaledVector(back, cos(q) * far * i / 10); const alt = V2.length() - R; if (alt > 7.6) break; V2.normalize(); for (const [c, , top, wide, low] of this.w.solids) if (top && alt < top && !(alt < low) && c.dot(V2) > .97 && dist(c, V2) < wide + .3) return max(.3, (i - 1.5) / 10); } return 1; };
    let clear = 1, lift = 0; if (v.fly === 1 && !mk && m.seat < 0) { clear = free(p); if (clear < 1) for (const k of [.22, .44, .66]) { if (p + k > 1.3) break; const c = free(p + k); if (c > clear) { clear = c; lift = k; } if (c === 1) break; } }
    v.lift = (v.lift || 0) + (lift - (v.lift || 0)) * min(1, dt * (lift > (v.lift || 0) ? 6 : 1.6)); p += v.lift;
    v.clear = (v.clear || 1) + (clear - (v.clear || 1)) * min(1, dt * (clear < (v.clear || 1) ? 9 : 2.2)); far *= v.clear;
    cam.position.copy(aim).addScaledVector(up, eye + sin(p) * far).addScaledVector(back, cos(p) * far);
    const low = R + 1; if (cam.position.length() < low) cam.position.setLength(low);
    cam.up.copy(up); cam.lookAt(V2.copy(aim).addScaledVector(up, eye).multiplyScalar(fly));
    this.w.ring.visible = !mk;
    v.sd = (v.sd || 0) + ((this.panel && !mk ? 1 : 0) - (v.sd || 0)) * e; const wide = innerWidth > 760, k2 = max(v.mk, v.sd), sx = k2 * (wide ? 190 : 0), sy = wide ? 0 : innerHeight * (v.mk * .24 + v.sd * .26); if (k2 > .004) cam.setViewOffset(innerWidth, innerHeight, sx, sy, innerWidth, innerHeight); else if (cam.view && cam.view.enabled) cam.clearViewOffset();
  },
  // Whatever stands between the camera and you goes see-through (stage.js's axSee), and so does what's right at the lens.
  // Not at a game table, in the avatar maker, taking a picture, flying in, or in the arena.
  see(dt, off) {
    const s = window.AXStage && window.AXStage.share.see, v = this.view, m = this.me; if (!s) return;
    const on = !off && v && m && m.av && v.fly === 1 && !Games.at && !this.maker.on && !Photo.on ? 1 : 0; if (!v || off) { s.value.w = 0; return; }
    v.see = (v.see || 0) + (on - (v.see || 0)) * min(1, dt * 4); if (v.see < .01) { s.value.w = 0; return; }
    const cam = this.w.cam; cam.updateMatrixWorld(); V2.copy(m.av.group.position).addScaledVector(m.d, .9).applyMatrix4(cam.matrixWorldInverse); s.value.set(V2.x, V2.y, V2.z, v.see);
  },
  tag(p) { const e = document.createElement('div'); e.className = 'pl-tag' + (p.mine ? ' me' : ''); e.innerHTML = '<div class="pl-b"></div><span></span>'; e.lastChild.textContent = p.mine ? 'You' : Party.nameOf(p.user); e.style.visibility = 'hidden'; p.shown = 0; this.tags.appendChild(e); p.tag = e; p.bub = e.firstChild; },
  labels(now) {
    const cam = this.w.cam, W = innerWidth, H = innerHeight, o = cam.position;
    for (const p of this.people.values()) {
      if (p.bubT && now > p.bubT) { p.bubT = 0; p.bub.className = 'pl-b'; }
      V.copy(p.av.group.position).addScaledVector(p.d, p.act === 'angel' ? 1.05 : p.act === 'sit' || p.seat >= 0 || p.z0 ? 1.5 : 1.85); const far = V.distanceTo(o); V2.copy(V).sub(o).normalize(); const b = o.dot(V2), c = o.lengthSq() - (R - .3) ** 2, q = b * b - c, hid = q > 0 && -b - sqrt(q) > 0 && -b - sqrt(q) < far; V.project(cam);
      const show = !hid && V.z < 1 && far < 34 && this.view.fly > .75 && !(this.maker.on && !p.mine); if (!show) { if (p.shown !== 0) { p.shown = 0; p.tag.style.visibility = 'hidden'; } continue; } if (p.shown !== 1) { p.shown = 1; p.tag.style.visibility = ''; }
      p.tag.style.transform = `translate(${((V.x + 1) / 2 * W).toFixed(1)}px,${((1 - V.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%) scale(${clamp(9 / far, .6, 1).toFixed(3)})`; p.tag.style.zIndex = String(999 - floor(far * 10));
      const z = p.z0 ? 1 : 0; if (p.zz !== z) { p.zz = z; p.tag.classList.toggle('doze', !!z); }
    }
  },
  bubble(user, text, big) { const p = this.people.get(user); if (!p) return; p.bub.textContent = text; p.bub.className = 'pl-b'; void p.bub.offsetWidth; p.bub.className = 'pl-b on' + (big ? ' big' : ''); p.bubT = performance.now() + (big ? 3200 : clamp(3000 + text.length * 70, 4000, 12000)); },
  // Something the party said (party.js tells): a reaction or a message shows over whoever it's from.
  heard(f) {
    if (!this.w || !this.people.has(f.user)) return false;
    if (f.kind === 'react') { this.bubble(f.user, f.emoji, true); if (f.emoji === '🎉') { const p = this.people.get(f.user); this.w.burst(p.av.group.position.clone().addScaledVector(p.d, 1.9), 46, ['#ff8fa3', '#ffd166', '#8fe3d0', '#c3aef0'], 4, 1.3); } return true; }
    if (f.kind === 'chat') { if (this.panel !== 'chat' && f.user !== U.username) { this.unread = (this.unread || 0) + 1; this.badge(); } Party.reveal(f).then(t => { if (t && this.open) { this.bubble(f.user, t); if (f.user !== U.username) this.live(`${Party.nameOf(f.user)}: ${t}`); } }); return true; }
    return false;
  },

  /* ---- Everyone else, through the server ---- */
  async exchange() {
    clearTimeout(this.net); if (!this.open || !this.me) return; if (this.flying) { this.again = true; return; } this.flying = true; this.again = false; const m = this.me, id = this.id, sent = this.events.splice(0, 4), pile = this.w.winter ? Winter.outgoing() : null, away = document.hidden, r = v => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]; let wait = 700;
    try {
      const v = await api(`/api/party/${id}/world`, { since: this.since, events: sent, me: { d: r(m.d), f: r(m.f), m: m.moving ? 1 : 0, a: m.act, s: m.seat, z: away, b: Winter.cm(), k: Fireworks.lit(), q: Photo.q(), g: Groove.g(), j: Band.j() }, ...(this.w.winter ? { pn: Winter.pn == null ? -1 : Winter.pn, ...(pile ? { pile } : {}) } : {}) }); this.fails = 0; if (!this.open || this.id !== id) { this.flying = false; return; }
      this.since = v.n; const now = performance.now(); if (v.piles) Winter.heard(v.piles, v.pn); else Winter.sending = null;
      for (const [u, x] of Object.entries(v.people)) {
        let p = this.people.get(u); if (p && p.mine) continue; const d = new V3(...x.d), f = tangent(new V3(...x.f), d);
        if (!p) { p = { user: u, av: AV.make(x.look || AV.fromName(u)), d: d.clone(), f: f.clone(), gd: d, gf: f, z: 0, vz: 0, seat: -1, stride: 0, speed: 0, floor: R + 4, off: Math.random() * 6 }; this.w.scene.add(p.av.group); this.tag(p); this.people.set(u, p); this.w.burst(d.clone().multiplyScalar(R + 1), 30, ['#fff', '#ffd166'], 2.5, .9); }
        else AV.dress(p.av, x.look || AV.fromName(u));
        p.gd.copy(d); p.gf.copy(f); p.m = x.m; p.b = x.b || 0; p.k = x.k || 0; p.g = x.g || 0; Band.heard(p, x.j); Photo.heard(p, x.q, now); p.act = x.a; p.z0 = x.z; p.heard = now; if (p.seat !== x.s) { if (p.seat >= 0 && this.w.seats[p.seat].taken === u) this.w.seats[p.seat].taken = null; p.seat = x.s < this.w.seats.length ? x.s : -1; if (p.seat >= 0) this.w.seats[p.seat].taken = u; }
        if (x.m || x.q) this.busyUntil = max(this.busyUntil, now + 1200);
      }
      for (const [u, p] of this.people) if (!p.mine && !v.who.includes(u)) { if (p.seat >= 0) this.w.seats[p.seat].taken = null; AV.dispose(p.av); p.tag.remove(); if (p.ball) p.ball.removeFromParent(); this.people.delete(u); }
      if (m.seat >= 0 && v.seat < 0 && !this.again) { m.seat = -1; m.act = 'idle'; m.d = near(m.d, m.f, 0, .9); UI.toast('Someone just sat there'); }
      for (const e of v.events) this.happens(e.k, this.people.get(e.u), e.to, e);
      wait = away ? 5000 : v.who.length < 2 ? 3000 : now < this.busyUntil ? 110 + 9 * v.who.length : 650;       // a crowd asks less often, each
    } catch (e) { this.events = [...sent, ...this.events].slice(-4); Winter.failed(); if (e.status === 403 && this.open) { this.flying = false; this.hide(); UI.toast(e.message); return; } wait = min(5000, 1000 * 1.35 ** (this.fails = (this.fails || 0) + 1)) * (.75 + Math.random() * .5); }
    this.flying = false; if (this.open) this.net = setTimeout(() => this.exchange(), this.again || this.events.length || Winter.out && Winter.out.length ? 60 : wait);
  },
  // The party changed (party.js tells): someone came or went, another song, or it's over.
  partyChanged(v) { if (!this.open) return; if (!v || v.id !== this.id) { this.hide(); return; } const n = (v.planet || []).join(); if (n !== this.who) { this.who = n; this.poke(); } Games.update(v); Arena.update(v); this.now(); },
  now() {
    const v = Party.v, el = this.el; if (!v || !el) return; const t = Party.track(), st = v.state, src = t ? coverUrl(t.cover || t.rel, 640) : ''; if (this.w) this.w.cover(t ? src : '');
    const set = (q, s) => { const e = el.querySelector(q); if (e.textContent !== s) e.textContent = s; }; set('.pl-party b', v.name); set('.pl-party small', `${this.people.size || 1} here${v.members.length > this.people.size ? ` · ${v.members.length} listening` : ''}`);
    set('.pl-now b', t ? t.title : 'Nothing playing yet'); set('.pl-now small', t ? t.artist : 'Add a song to start the music'); const c = el.querySelector('.pl-cover'), cs = t ? t.rel : ''; if (c.dataset.s !== cs) { c.dataset.s = cs; c.innerHTML = t ? img(coverUrl(t.rel, 96)) : IC.song; }
    const lk = el.querySelector('[data-pl="like"]'), liked = !!t && AX.isLiked(t); lk.hidden = !t || !U.username || !!window.AXGuest; if (lk.getAttribute('aria-pressed') !== String(liked)) { lk.setAttribute('aria-pressed', liked); lk.title = liked ? 'Remove from Liked Songs' : 'Like this song'; lk.setAttribute('aria-label', lk.title); } this.lines();
    const dur = st.dur || D.a.duration || 0; el.querySelector('.pl-now span i').style.width = `${dur && t ? clamp(Party.target() / dur * 100, 0, 100) : 0}%`;
    for (const a of ['toggle', 'next']) el.querySelector(`[data-pl="${a}"]`).hidden = !v.can_control || !t; const b = el.querySelector('[data-pl="toggle"]'), k = st.playing ? 'pause' : 'play'; if (b.dataset.k !== k) { b.dataset.k = k; b.innerHTML = IC[k]; b.title = k === 'pause' ? 'Pause' : 'Play'; b.setAttribute('aria-label', b.title); }
    el.querySelector('.pl-along').hidden = !Party.blocked; el.querySelector('.pl-acts [data-pl="songs"]').hidden = !v.can_add;
  },

  /* ---- Panels ---- */
  sidebar(kind, title, html) { const s = this.side; if (this.panel === 'maker' && kind !== 'maker') { this.maker.on = false; if (this.dirty) this.saveLook(); if (this.first) { this.first = false; if (!this.saved) this.saveLook(); if (store.get('axdio_planet_seen') !== '1' && !kind) setTimeout(() => this.open && this.help(true), 500); } } this.panel = kind; s.hidden = !kind; s.className = `pl-side ${kind || ''}`; if (!kind) { s.innerHTML = ''; this.canvas.focus({ preventScroll: true }); if (Arena.on) Arena.aside(); return null; } this.popup(null); s.innerHTML = `<div class="pl-h"><b>${title}</b><button type="button" data-pl="side-close" aria-label="Close">${IC.close}</button></div><div class="pl-in">${html}</div>`; return s.querySelector('.pl-in'); },
  party() { if (this.panel === 'party') { this.sidebar(null); return; } const p = this.sidebar('party', 'The party', '<div class="pl-mount"></div>'); Party.render(p.firstChild); },
  help(first) { if (this.panel === 'help') { this.sidebar(null); return; } store.set('axdio_planet_seen', '1'); const k = matchMedia('(pointer: coarse)').matches, r = (a, b) => `<li><span>${a}</span>${b}</li>`; this.sidebar('help', first ? 'Welcome to the planet' : 'How it works', `<p>Everyone here hears the same song at the same moment. Walk all the way round and see what you find.</p><ul>${k ? r('Walk', 'Drag on the left, or tap where to go. The camera follows') + r('Look around', 'Drag anywhere else, pinch to zoom') : r('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'Walk. The camera follows, and you run after a moment (or hold Shift)') + r('<kbd>Space</kbd>', 'Jump') + r('<kbd>E</kbd>', 'Sit, play, high five, send a wish') + r('<kbd>1</kbd>–<kbd>6</kbd>', 'Dance. While music plays, press E on the beat') + r('<kbd>F</kbd> <kbd>C</kbd> <kbd>X</kbd>', 'Wave, cheer, sit down') + r('<kbd>Q</kbd> <kbd>L</kbd>', 'React, like the song') + r('<kbd>B</kbd>', 'Your planet book: stamps, fish and records') + (this.w.winter ? r('<kbd>G</kbd>', 'Throw a snowball, at whoever you face') + r('<kbd>R</kbd>', 'Roll a snowball. Three on top of each other make a snowman') + r('<kbd>V</kbd>', 'Make a snow angel') : '') + r('<kbd>K</kbd>', 'Send up a firework') + r('<kbd>N</kbd>', 'Light a sparkler, move to draw with light') + r('<kbd>P</kbd>', 'Camera: drag to write with your sparkler, Enter takes the picture, T for a group picture') + r('<kbd>Enter</kbd> <kbd>H</kbd>', 'Say something, see the chat') + (this.canVol() ? r('<kbd>−</kbd> <kbd>+</kbd>', 'Music volume') : '') + r('Mouse', 'Drag to look, scroll to zoom, click to go there')}</ul><p>Dance while the music plays and step on the beat (${k ? 'tap the ring' : '<kbd>E</kbd>'}) as the ring closes: a long streak makes you glow, sparkle and shine for everyone, and with friends in the groove beside you it grows twice as fast. There are ten golden notes hidden around the planet. The stones in the pond play a scale, the mushrooms are bouncy, and from the jetty you can fish: different fish bite at different hours. In a clearing there are tables for chess, tic-tac-toe, pool and four in a row: sit down, or watch. Under the balloon arch is Splat Arena, a paint fight with friends, bots or zombies. Send up fireworks from the crate by the campfire${k ? ' or with the dances' : ''}: they burst on the beat, so go off together with friends. Next to it is a tin of sparklers: wave one to draw with light, and touch sparklers with a friend to make both last longer. Take the camera out (${k ? 'the camera button' : '<kbd>P</kbd>'}) to write your names in light and keep the picture. Its self-timer takes a group picture: everyone close by gets the countdown and turns to the camera.${this.w.winter ? ` It's winter: throw snowballs${k ? ' with the snowball button' : ''}, roll big ones and build snowmen together (they stay for the party), lie down for a snow angel (with the dances), and see the tree lit up at night. The pond is frozen: skate on it, jump to spin, or fish through the ice. A white hare lives here: walk up to it quietly and it may follow you. Six presents are hidden every day: listen for the bells, and press ${k ? 'the button' : '<kbd>E</kbd>'} to open one. Some have a winter hat inside.` : ''}</p><div class="pl-ch"><button type="button" data-pl="fishbook">Your fish book</button></div><h4>Picture</h4><div class="pl-ch">${[['0', 'Automatic'], ['3', 'Finest'], ['2', 'Balanced'], ['1', 'Light']].map(([v, n]) => `<button type="button" data-pl="picture" data-v="${v}" aria-pressed="${(store.get('axdio_planet_wish') || '0') === v}">${n}</button>`).join('')}</div>${Winter.season() ? `<h4>Snow</h4><div class="pl-ch">${[['1', 'Winter'], ['0', 'No snow']].map(([v, n]) => `<button type="button" data-pl="snow" data-v="${v}" aria-pressed="${(v === '1') === !!this.w.winter}">${n}</button>`).join('')}</div>` : ''}`); },
  /* How loud things are: here, and in the arena's menu. Where a page may not set the music's volume (the Android app, iPhones), the device's buttons do. */
  canVol() { if (this.volOk == null) { const a = document.createElement('audio'); a.volume = .5; this.volOk = !window.AxdioNative && a.volume === .5 && !!AX.setVolume; } return this.volOk; },
  mixer() { const s = (k, n, v) => `<label>${n}<input type="range" min="0" max="100" step="1" value="${Math.round(v * 100)}" data-vol="${k}" style="--v:${Math.round(v * 100)}%"><output>${Math.round(v * 100)}</output></label>`; return `<div class="pl-mix">${this.canVol() ? s('music', 'Music', AX.volNow()) : '<p>The volume buttons on your device set the music.</p>'}${s('planet', 'Planet sounds', Sound.level('planet'))}${s('game', 'Arena sounds', Sound.level('game'))}${s('guns', 'Guns', Sound.level('guns'))}</div>`; },
  sounds() { if (this.panel === 'sound') { this.sidebar(null); return; } this.sidebar('sound', 'Volume', `${this.mixer()}${this.canFade() ? `<h4>Music on the planet</h4><div class="pl-ch">${[['1', 'Fades as you walk away'], ['0', 'Same everywhere']].map(([v, n]) => `<button type="button" data-pl="near" data-v="${v}" aria-pressed="${(v === '1') === this.near}">${n}</button>`).join('')}</div>` : ''}`); },
  setVol(k, v, from) { v = clamp(v, 0, 1); if (k === 'music') AX.setVolume(v); else Sound.set(k, v); for (const e of this.el.querySelectorAll(`[data-vol="${k}"]`)) { const n = Math.round(v * 100); if (e !== from) e.value = n; e.style.setProperty('--v', `${n}%`); e.nextElementSibling.textContent = n; } },
  // A taste of what was just set.
  sample(k) { if (k === 'planet') { Sound.open(); Sound.play(523.25, .6, .8); } else if (k !== 'music') Arena.sample(k); },
  // - and +: the music, also in the middle of a match.
  nudge(by) {
    if (!this.canVol()) return; const v = clamp(Math.round((AX.volNow() + by) * 20) / 20, 0, 1), e = this.el.querySelector('.pl-vol'); this.setVol('music', v); e.innerHTML = `${v ? IC.sound : IC.quiet}<i style="--v:${Math.round(v * 100)}%"></i><b>${Math.round(v * 100)}</b>`; e.hidden = false; clearTimeout(this.volT); this.volT = setTimeout(() => { e.hidden = true; }, 1300);
  },
  volKey(e, down) { const by = /^(Minus|NumpadSubtract)$/.test(e.code) ? -.05 : /^(Equal|NumpadAdd)$/.test(e.code) ? .05 : 0; if (!by || e.ctrlKey || e.metaKey || e.altKey) return false; e.preventDefault(); e.stopPropagation(); if (down) this.nudge(by); return true; },
  maker() { if (this.panel === 'maker') { this.sidebar(null); return; } Games.leave(); if (this.me.seat >= 0 || this.me.act !== 'idle') { this.stand(); this.poke(); } this.saved = false; this.sidebar('maker', this.first ? 'Make yourself' : 'Your avatar', '<div class="pl-mk"></div>'); this.view.yaw = 0; this.maker.on = true; this.tab = this.tab || 'you'; this.drawMaker(); },
  drawMaker(keep) {
    const tabs = { you: ['You', ['kind', 'skin', 'eyes']], hair: ['Hair', ['hair', 'hairc']], outfit: ['Outfit', ['top', 'topc', 'legc']], extras: ['Extras', ['hat', 'hatc', 'extra', 'extrac']] }, l = this.look, el = this.side.querySelector('.pl-mk'); if (!el) return; const y = this.side.querySelector('.pl-in').scrollTop;
    // Winter hats show once found in a present (winter.js), or while worn.
    const row = c => { const n = c.names, cs = c.colors && c.colors(l), shut = c.free && Winter.on() ? Winter.locked(c.key) : 0; return `<h4>${c.label}</h4><div class="${n ? 'pl-ch' : 'pl-co'}">${(n || cs).map((x, i) => c.free && i >= c.free && l[c.key] !== i && !Winter.has(c.key, i) ? '' : `<button type="button" data-pl="opt" data-k="${c.key}" data-v="${i}" aria-pressed="${l[c.key] === i}" ${n ? `>${x}` : `style="--c:${x}" aria-label="${c.label} ${i + 1}">`}</button>`).join('')}</div>${shut ? `<p class="pl-lock">🎁 ${shut} more ${shut === 1 ? 'hat is' : 'hats are'} hidden in presents on the planet</p>` : ''}`; };
    const skip = k => (k === 'hairc' && !l.hair) || (k === 'hatc' && !l.hat) || (k === 'extrac' && !l.extra);
    el.innerHTML = `<nav>${Object.entries(tabs).map(([k, [n]]) => `<button type="button" data-pl="tab" data-k="${k}" aria-pressed="${this.tab === k}">${n}</button>`).join('')}</nav>${tabs[this.tab][1].filter(k => !skip(k)).map(k => row(AV.CHOICES.find(c => c.key === k))).join('')}<div class="pl-end"><button type="button" data-pl="dice">Surprise me</button><button type="button" class="ok" data-pl="side-close">Done</button></div>`; this.side.querySelector('.pl-in').scrollTop = keep ? y : 0;
  },
  // Everything said since the party began (party.js keeps it; it's unlocked here, on this device).
  chat() {
    if (this.panel === 'chat') { this.sidebar(null); return; } this.unread = 0; this.badge();
    this.sidebar('chat', 'Party chat', '<div class="pl-msgs" role="log" aria-label="Messages"></div><form class="pl-write"><input maxlength="300" placeholder="Say something" autocomplete="off" aria-label="Say something to the party"><button aria-label="Send">' + IC.send + '</button></form>');
    const f = this.side.querySelector('.pl-write'), i = f.querySelector('input'); f.addEventListener('submit', e => { e.preventDefault(); const t = i.value.trim(); if (t) { i.value = ''; Party.say(t); } i.focus({ preventScroll: true }); }); this.drawn = ''; this.lines(true); if (!this.w.mobile) i.focus({ preventScroll: true });
  },
  lines(end) {
    const el = this.panel === 'chat' && this.side.querySelector('.pl-msgs'); if (!el) return; const list = Party.chat, ready = !!(AX.E2EE && AX.E2EE.state === 'ready'), sig = ready + list.map(f => f.id + (Party.plain.get(f.id) === undefined ? '?' : '')).join() + Party.v.members.length; if (sig === this.drawn) return; this.drawn = sig;
    const low = end || el.scrollHeight - el.scrollTop - el.clientHeight < 60, time = t => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.side.querySelector('.pl-write').hidden = !ready; if (!ready && window.AXGuest) { el.innerHTML = '<div class="pl-none"><b>Party chat is private</b><p>This browser can\'t open encrypted messages. You can still react, wave and dance with everyone.</p></div>'; return; } if (!ready) { el.innerHTML = '<div class="pl-none"><b>Party chat is private</b><p>Messages are locked so only the people here can read them. Turn on private messages to join in.</p><button type="button" data-pl="unlock">Turn it on</button></div>'; return; }
    if (!list.length) { el.innerHTML = `<div class="pl-none">${IC.chat}<b>Nobody has said anything yet</b><p>Whatever is said in the party shows here, and above whoever says it.</p></div>`; return; }
    el.innerHTML = list.map((f, i) => { const text = Party.plain.get(f.id); if (text === undefined) Party.reveal(f).then(r => { if (r !== undefined) this.lines(); }).catch(() => {}); const p = list[i - 1], n = list[i + 1], first = !p || p.user !== f.user || f.at - p.at > 300, last = !n || n.user !== f.user || n.at - f.at > 300, mine = f.user === U.username;
      return `<div class="pl-m${mine ? ' mine' : ''}${first ? ' first' : ''}">${first && !mine ? `<small>${esc(Party.nameOf(f.user))}</small>` : ''}<p>${text === undefined ? '…' : text === null ? '<em>Sent before you could read along</em>' : esc(text)}</p>${last ? `<time>${time(f.at)}</time>` : ''}</div>`; }).join(''); if (low) el.scrollTop = el.scrollHeight;
  },
  badge() { for (const b of this.el ? this.el.querySelectorAll('.pl-acts [data-pl="chat"], .pg-chat') : []) { b.dataset.n = this.unread ? (this.unread > 9 ? '9+' : this.unread) : ''; b.setAttribute('aria-label', this.unread ? `Chat, ${this.unread} new` : 'Chat'); } },
  like() { const t = Party.track(); if (!t || window.AXGuest) return; const was = AX.isLiked(t); AX.toggleLike(t); if (!was && AX.isLiked(t)) { this.w.burst(this.me.av.group.position.clone().addScaledVector(this.me.d, 1.5), 22, ['#ff5f86', '#ff9fb6'], 2.6, 1, 1); Sound.chord([659.25, 880], .08, .5); haptic(15); } this.now(); },
  wear(k) { AV.dress(this.me.av, this.look); this.w.burst(this.me.av.group.position.clone().addScaledVector(this.me.d, .9), 14, ['#fff', '#ffd166'], 2, .6, 1); Sound.play(k ? 660 : 520, .3, .3); const f = document.activeElement, q = f && f.dataset && f.dataset.pl === 'opt' ? `[data-k="${f.dataset.k}"][data-v="${f.dataset.v}"]` : f && f.dataset && f.dataset.pl === 'dice' ? '[data-pl="dice"]' : ''; this.drawMaker(true); if (q) { const n = this.side.querySelector(q); if (n) n.focus({ preventScroll: true }); } this.dirty = true; clearTimeout(this.saveT); this.saveT = setTimeout(() => this.saveLook(), 1200); },
  saveLook() { clearTimeout(this.saveT); this.dirty = false; this.saved = true; api('/api/party/look', { look: this.look }).catch(e => { this.dirty = true; UI.toast(e.message); }); },
  songs() {
    if (this.panel === 'songs') { this.sidebar(null); return; } if (!Party.v.can_add) { UI.toast('The host is choosing the songs in this party'); return; }
    const p = this.sidebar('songs', 'Pick a song', '<input class="pl-q" type="search" placeholder="Search your library" aria-label="Search your library"><div class="pl-list"></div>'), q = p.querySelector('input'), list = p.querySelector('.pl-list');
    const find = () => { const s = norm(q.value.trim()).split(/\s+/).filter(Boolean), out = []; if (s.length) { for (const t of L.tracks) { if (!t || t.radio || t.pod) continue; const h = norm(`${t.title} ${t.artist} ${t.album || ''}`); if (s.every(x => h.includes(x))) { out.push(t); if (out.length > 39) break; } } } else for (let i = 0; i < 300 && out.length < 20 && L.tracks.length; i++) { const t = L.tracks[floor(Math.random() * L.tracks.length)]; if (t && !t.radio && !t.pod && !out.includes(t)) out.push(t); }
      list.innerHTML = out.length ? `${s.length ? '' : '<h4>A few ideas</h4>'}${out.map(t => `<button type="button" data-pl="add" data-id="${t.id}">${img(coverUrl(t.rel, 96))}<span><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span><em>Add</em></button>`).join('')}` : '<p>Nothing here by that name.</p>'; };
    let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(find, 120); }); q.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing || !q.value.trim()) return; e.preventDefault(); clearTimeout(tm); find(); const b = list.querySelector('[data-pl="add"]'); if (b) { this.add(b); q.select(); } }); find(); if (!this.w.mobile) q.focus();
  },
  async add(b) { const t = L.tracks[+b.dataset.id]; if (!t || b.disabled) return; b.disabled = true; const r = await Party.op('add', { rels: [t.rel] }); b.querySelector('em').textContent = r ? 'Added' : 'Add'; if (!r) b.disabled = false; else if (this.me && !Arena.on) this.act('cheer'); },
};
Planet.maker.on = false;

const css = `
/* What the screen's edges are taken by: a notch, and in the Android app its status and navigation bars (planetapp.js). */
:root { --pl-t: max(env(safe-area-inset-top, 0px), var(--app-t, 0px)); --pl-r: max(env(safe-area-inset-right, 0px), var(--app-r, 0px)); --pl-b: max(env(safe-area-inset-bottom, 0px), var(--app-b, 0px)); --pl-l: max(env(safe-area-inset-left, 0px), var(--app-l, 0px)); }
#planet { position: fixed; inset: 0; z-index: var(--planet-z, 780); overflow: hidden; background-image: var(--sky); color: #fff; font-family: inherit; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; transition: opacity .42s; --glass: rgba(18,18,34,.46); --frost: blur(26px) saturate(1.5); --edge: inset 0 0 0 1px rgba(255,255,255,.1), 0 8px 28px rgba(10,8,30,.22); --win: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)); --pad: max(14px, var(--pl-l)); }
#planet.out { opacity: 0; pointer-events: none; }
#planet [hidden] { display: none !important; }
#planet canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; touch-action: none; opacity: 0; transition: opacity .9s; }
#planet.ready canvas { opacity: 1; }
#planet button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; padding: 0; }
#planet button:focus-visible, #planet input:focus-visible { outline: 2px solid #ffd166; outline-offset: 2px; }
#planet svg { width: 21px; height: 21px; display: block; }
#planet kbd { font: 700 11.5px/1 inherit; font-family: inherit; display: inline-grid; place-items: center; min-width: 21px; height: 21px; padding: 0 5px; border-radius: 6px; background: rgba(255,255,255,.18); box-sizing: border-box; }
.pl-veil { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 18px; font-size: 21px; pointer-events: none; transition: opacity .7s; text-shadow: 0 1px 14px rgba(20,16,50,.45); }
.pl-veil i { width: 44px; height: 44px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #d6f5b8, #7fc97f 60%, #4f9f88); animation: pl-hop .9s cubic-bezier(.3,0,.7,1) infinite alternate; }
@keyframes pl-hop { from { transform: translateY(8px) scale(1.08,.92); } to { transform: translateY(-18px); } }
#planet.ready .pl-veil { opacity: 0; }
.pl-top { position: absolute; top: max(14px, calc(var(--pl-t) + 6px)); left: var(--pad); right: max(14px, var(--pl-r)); padding-right: var(--win); display: flex; align-items: center; gap: 10px; pointer-events: none; }
.pl-drag { position: absolute; top: 0; left: env(titlebar-area-x, 0); width: env(titlebar-area-width, 0); height: env(titlebar-area-height, 0); -webkit-app-region: drag; } .pl-top button { -webkit-app-region: no-drag; }
.pl-top > * { pointer-events: auto; }
#planet .pl-party { display: flex; align-items: center; gap: 9px; height: 44px; padding: 0 17px; border-radius: 22px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); min-width: 0; font-size: 14.5px; }
.pl-party b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; } .pl-party small { white-space: nowrap; font-size: 13px; opacity: .82; }
.pl-dot { width: 8px; height: 8px; border-radius: 50%; background: #ff8fa3; flex: none; }
.pl-chips { display: flex; gap: 8px; min-width: 0; pointer-events: none; } .pl-chips:not(:has(> :not([hidden]))) { display: none; }
@media (max-width: 600px) { .pl-chips { position: absolute; top: 52px; left: 0; right: 0; justify-content: center; gap: 6px; } .pl-chips .pl-gold { height: 30px; padding: 0 11px; font-size: 12.5px; box-shadow: 0 3px 12px rgba(10,8,30,.22); } #planet:has(.pl-chips > :not([hidden])) .pl-catch { top: max(110px, calc(var(--pl-t) + 102px)); } }
.pl-gold { height: 36px; padding: 0 14px; border-radius: 18px; display: grid; place-items: center; background: #ffd166; color: #4a3512; font-weight: 700; font-size: 13.5px; white-space: nowrap; }
.pl-r { margin-left: auto; display: flex; gap: 2px; padding: 0 4px; height: 44px; border-radius: 22px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); align-items: center; flex: none; }
.pl-r button { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; }
.pl-r button:hover, .pl-acts button:hover, .pl-now > button:hover { background: rgba(255,255,255,.16); }
.pl-bot { position: absolute; left: var(--pad); right: max(14px, var(--pl-r)); bottom: max(16px, calc(var(--pl-b) + 8px)); display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: end; gap: 10px 14px; pointer-events: none; }
.pl-bot > * { pointer-events: auto; }
.pl-now { justify-self: start; display: flex; align-items: center; gap: 11px; padding: 7px 9px 7px 7px; width: min(330px, 100%); box-sizing: border-box; border-radius: 18px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); grid-row: 2; }
#planet .pl-cover { width: 46px; height: 46px; border-radius: 12px; overflow: hidden; flex: none; background: rgba(255,255,255,.14); display: grid; place-items: center; } .pl-cover img { width: 100%; height: 100%; object-fit: cover; }
.pl-now > div { flex: 1; min-width: 0; } .pl-now b, .pl-now small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pl-now b { font-size: 14px; } .pl-now small { font-size: 12.5px; opacity: .8; margin-top: 1px; }
.pl-now span { display: block; height: 3px; border-radius: 2px; background: rgba(255,255,255,.2); margin-top: 6px; overflow: hidden; } .pl-now span i { display: block; height: 100%; background: #ffd166; border-radius: 2px; }
.pl-now > button:not(.pl-cover) { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; flex: none; }
.pl-acts { grid-column: 2; grid-row: 2; display: flex; gap: 2px; padding: 6px; border-radius: 28px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); }
.pl-acts button { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; transition: transform .12s; } .pl-acts button:active { transform: scale(.88); }
.pl-pop { grid-column: 1 / -1; grid-row: 1; justify-self: center; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; padding: 7px; border-radius: 24px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); animation: pl-in .22s ease-out; }
#planet .pl-pop button { display: flex; align-items: center; gap: 7px; height: 38px; padding: 0 14px 0 9px; border-radius: 19px; font-size: 14px; font-weight: 600; } #planet .pl-pop .e { font-size: 23px; padding: 0 8px; } .pl-pop button:hover { background: rgba(255,255,255,.16); }
@keyframes pl-in { from { opacity: 0; transform: translateY(10px); } }
.pl-say { position: absolute; left: 50%; bottom: 72px; transform: translateX(-50%); width: min(440px, 100%); display: flex; background: #fffaf0; border-radius: 25px; padding: 4px; box-sizing: border-box; box-shadow: 0 8px 30px rgba(20,16,50,.35); }
.pl-say input { flex: 1; min-width: 0; border: 0; background: none; color: #2f2b45; font: inherit; font-size: 16px; padding: 0 16px; height: 42px; outline: none !important; user-select: text; -webkit-user-select: text; } .pl-say input::placeholder { color: #77718f; }
#planet .pl-say button { width: 42px; height: 42px; border-radius: 50%; background: #ff8fa3; color: #40202a; display: grid; place-items: center; flex: none; }
#planet .pl-ask, #planet .pl-along { position: absolute; left: 50%; bottom: calc(max(16px, calc(var(--pl-b) + 8px)) + 82px); transform: translateX(-50%); display: flex; align-items: center; gap: 9px; height: 44px; padding: 0 20px 0 13px; border-radius: 22px; background: #fffaf0; color: #2f2b45; font-weight: 700; font-size: 15px; white-space: nowrap; box-shadow: 0 6px 22px rgba(20,16,50,.3); }
#planet .pl-ask kbd { background: #ffd166; color: #4a3512; } #planet .pl-along { bottom: auto; top: 40%; padding: 0 24px; height: 52px; background: #ffd166; font-size: 16px; }
.pl-bot:has(.pl-pop:not([hidden])) .pl-say { bottom: 122px; }
#planet:has(.pl-pop:not([hidden])) .pl-ask, #planet:has(.pl-say:not([hidden])) .pl-ask { display: none; }
.pl-tags { position: absolute; inset: 0; isolation: isolate; pointer-events: none; overflow: hidden; }
.pl-tag { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; gap: 5px; transform-origin: 50% 100%; will-change: transform; }
.pl-tag > span { font-size: 13px; font-weight: 700; padding: 3px 10px; border-radius: 11px; background: rgba(26,25,52,.55); white-space: nowrap; max-width: 170px; overflow: hidden; text-overflow: ellipsis; } .pl-tag.me > span { background: none; padding: 0; height: 0; opacity: 0; }
.pl-tag.doze > span::after { content: ' · dozing'; font-weight: 500; }
.pl-b { display: none; max-width: 240px; width: max-content; padding: 9px 15px; border-radius: 19px; background: #fffaf0; color: #2f2b45; font-size: 15px; line-height: 1.35; overflow-wrap: anywhere; box-shadow: 0 4px 16px rgba(20,16,50,.25); text-align: center; }
.pl-b.on { display: block; animation: pl-pop .28s cubic-bezier(.3,1.7,.5,1); } .pl-b.big { font-size: 34px; line-height: 1; padding: 9px 11px; border-radius: 50%; }
@keyframes pl-pop { from { transform: scale(.3) translateY(18px); opacity: 0; } }
.pl-stick { position: absolute; left: -58px; top: -58px; width: 116px; height: 116px; border-radius: 50%; background: rgba(255,255,255,.16); border: 2px solid rgba(255,255,255,.34); pointer-events: none; box-sizing: border-box; } .pl-stick i { position: absolute; left: 31px; top: 31px; width: 50px; height: 50px; border-radius: 50%; background: rgba(255,255,255,.82); }
.pl-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.pl-side { position: absolute; top: max(74px, calc(var(--pl-t) + 66px)); right: max(14px, var(--pl-r)); bottom: max(16px, calc(var(--pl-b) + 8px)); width: 364px; display: flex; flex-direction: column; border-radius: 26px; background: rgba(20,19,38,.74); backdrop-filter: blur(34px) saturate(1.5); -webkit-backdrop-filter: blur(34px) saturate(1.5); box-shadow: var(--edge); overflow: hidden; animation: pl-side .28s ease-out; z-index: 2; }
.pl-mix { display: grid; gap: 14px; margin: 6px 0 14px; } #planet .pl-mix label { display: grid; grid-template-columns: 112px 1fr 28px; align-items: center; gap: 12px; margin: 0; font-size: 14.5px; font-weight: 600; } .pl-mix p { margin: 0; } .pl-mix output { text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; opacity: .85; }
#planet .pl-mix input { appearance: none; -webkit-appearance: none; width: 100%; max-width: none; min-width: 0; height: 28px; margin: 0; background: linear-gradient(90deg, #ffd166 var(--v), rgba(255,255,255,.2) 0) center / 100% 6px no-repeat; border-radius: 3px; cursor: pointer; } #planet .pl-mix input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; border-radius: 50%; background: #fffaf0; } #planet .pl-mix input::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 50%; background: #fffaf0; }
.pl-vol { position: absolute; left: 50%; top: calc(var(--pl-t) + 84px); transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 9px 16px 9px 12px; border-radius: 22px; background: rgba(28,22,48,.82); font-weight: 700; font-size: 14px; pointer-events: none; font-variant-numeric: tabular-nums; } .pl-vol[hidden] { display: none; } .pl-vol svg { width: 21px; height: 21px; } .pl-vol i { width: 130px; height: 6px; border-radius: 3px; background: linear-gradient(90deg, #ffd166 var(--v), rgba(255,255,255,.2) 0); } .pl-vol b { min-width: 25px; text-align: right; }
.pl-side.help, .pl-side.sound { bottom: auto; max-height: calc(100% - 90px); }
@keyframes pl-side { from { opacity: 0; transform: translateX(24px); } }
.pl-h { display: flex; align-items: center; justify-content: space-between; padding: 14px 10px 8px 20px; flex: none; } .pl-h b { font-size: 18px; } #planet .pl-h button { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; } .pl-h button:hover { background: rgba(255,255,255,.12); }
.pl-in { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 20px 20px; scrollbar-width: thin; font-size: 14.5px; line-height: 1.5; } .pl-side.party .pl-in { overflow: hidden; } .pl-mount { height: 100%; --bg-panel: #1e1c3a; --accent: #ffd166; --on-accent: #3a2b10; user-select: text; -webkit-user-select: text; }
.pl-in p { margin: 0 0 14px; } .pl-in ul { list-style: none; margin: 0 0 16px; padding: 0; } .pl-in li { display: grid; grid-template-columns: 116px 1fr; gap: 10px; align-items: center; padding: 6px 0; } .pl-in li > span { display: flex; gap: 3px; font-weight: 700; align-items: center; }
.pl-in h4 { margin: 18px 0 9px; font-size: 14px; font-weight: 700; }
.pl-mk nav { display: flex; gap: 4px; background: rgba(255,255,255,.08); border-radius: 19px; padding: 4px; position: sticky; top: 0; z-index: 1; backdrop-filter: blur(20px); } #planet .pl-mk nav button { flex: 1; height: 34px; border-radius: 16px; font-weight: 600; font-size: 14px; } #planet .pl-mk nav [aria-pressed="true"] { background: #fffaf0; color: #2f2b45; }
.pl-ch { display: flex; flex-wrap: wrap; gap: 7px; } #planet .pl-ch button { height: 38px; padding: 0 15px; border-radius: 19px; background: rgba(255,255,255,.1); font-size: 14px; } #planet .pl-ch button:hover { background: rgba(255,255,255,.18); } #planet .pl-ch [aria-pressed="true"] { background: #ffd166; color: #3a2b10; font-weight: 700; }
.pl-co { display: grid; grid-template-columns: repeat(8, 1fr); gap: 8px; } #planet .pl-co button { aspect-ratio: 1; border-radius: 50%; background: var(--c); } #planet .pl-co [aria-pressed="true"] { box-shadow: 0 0 0 3px #1e1c3a, 0 0 0 6px #fff; }
#planet:has(.pl-side.maker) .pl-bot { visibility: hidden; }
.pl-end { display: flex; gap: 10px; margin-top: 24px; } #planet .pl-end button { flex: 1; height: 46px; border-radius: 23px; font-weight: 700; background: rgba(255,255,255,.12); } #planet .pl-end .ok { background: #ff8fa3; color: #40202a; }
.pl-q { width: 100%; box-sizing: border-box; height: 44px; border: 0; border-radius: 22px; padding: 0 18px; font: inherit; font-size: 16px; background: #fffaf0; color: #2f2b45; user-select: text; -webkit-user-select: text; } .pl-q::placeholder { color: #77718f; }
.pl-list { margin-top: 10px; } #planet .pl-list button { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 7px 8px; border-radius: 14px; } #planet .pl-list button:hover { background: rgba(255,255,255,.1); } .pl-list img { width: 44px; height: 44px; border-radius: 10px; object-fit: cover; flex: none; } .pl-list span { flex: 1; min-width: 0; } .pl-list b, .pl-list small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pl-list small { font-size: 12.5px; opacity: .8; } .pl-list em { font-style: normal; font-weight: 700; font-size: 13px; color: #ffd166; }
#planet .pl-now [data-pl="like"][aria-pressed="true"] { color: #ff6b8f; } .pl-now [aria-pressed="true"] svg { fill: currentColor; animation: pl-pop .3s cubic-bezier(.3,1.7,.5,1); }
.pl-acts button { position: relative; } .pl-acts [data-n]:not([data-n=""])::after { content: attr(data-n); position: absolute; top: 3px; right: 1px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; box-sizing: border-box; background: #ff6b8f; color: #33101c; font-size: 11.5px; line-height: 18px; font-weight: 800; }
.pl-side.chat .pl-in { display: flex; flex-direction: column; overflow: hidden; padding: 0; } .pl-msgs { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 12px; scrollbar-width: thin; user-select: text; -webkit-user-select: text; display: flex; flex-direction: column; } .pl-msgs > :first-child { margin-top: auto; }
.pl-m { align-self: flex-start; max-width: 82%; margin-top: 3px; } .pl-m.first { margin-top: 13px; } .pl-m small { display: block; font-size: 13px; font-weight: 700; margin: 0 0 4px 13px; color: #ffd8a0; } .pl-m p { margin: 0; padding: 8px 13px; border-radius: 17px; background: rgba(255,255,255,.13); overflow-wrap: anywhere; line-height: 1.4; width: fit-content; } .pl-m time { display: block; font-size: 12px; opacity: .72; margin: 4px 13px 0; } .pl-m em { opacity: .8; }
.pl-m.mine { align-self: flex-end; } .pl-m.mine p { background: #ffd166; color: #33240a; margin-left: auto; } .pl-m.mine time { text-align: right; }
.pl-write { display: flex; gap: 6px; margin: 0 12px 12px; padding: 4px; border-radius: 25px; background: rgba(255,255,255,.12); flex: none; } .pl-write input { flex: 1; min-width: 0; border: 0; background: none; color: #fff; font: inherit; font-size: 16px; height: 42px; padding: 0 14px; outline: none !important; user-select: text; -webkit-user-select: text; } .pl-write input::placeholder { color: rgba(255,255,255,.72); } .pl-write:focus-within { box-shadow: 0 0 0 2px #ffd166; } #planet .pl-write button { width: 42px; height: 42px; border-radius: 50%; background: #ffd166; color: #33240a; display: grid; place-items: center; flex: none; }
.pl-none { margin: auto !important; text-align: center; padding: 20px 12px; display: grid; justify-items: center; gap: 8px; } .pl-none p { margin: 0; opacity: .85; max-width: 260px; } #planet .pl-none svg { width: 34px; height: 34px; opacity: .8; } #planet .pl-none button { margin-top: 8px; height: 44px; padding: 0 22px; border-radius: 22px; background: #ffd166; color: #33240a; font-weight: 700; }
@media (min-width: 961px) { #planet:has(.pl-side:not([hidden])) .pl-bot { right: 392px; grid-template-columns: minmax(0, 1fr) auto; } #planet:has(.pl-side:not([hidden])) .pl-ask { left: calc(50% - 190px); } }
@media (min-width: 961px) and (max-width: 1240px) { #planet:has(.pl-side:not([hidden])) .pl-bot { grid-template-columns: minmax(0, 1fr); justify-items: center; } #planet:has(.pl-side:not([hidden])) .pl-now { grid-row: 1; justify-self: center; } #planet:has(.pl-side:not([hidden])) .pl-acts { grid-column: 1; grid-row: 3; } }
body.on-planet #toast { z-index: 9990; bottom: calc(150px + var(--pl-b)); } body.on-planet #party-float { display: none; } body.on-planet .mobile-hint { display: none; }
@media (max-width: 960px) { .pl-bot { grid-template-columns: minmax(0, 1fr); justify-items: center; } .pl-now { grid-row: 1; grid-column: 1; justify-self: center; } .pl-acts { grid-column: 1; grid-row: 3; } .pl-pop { grid-row: 2; } #planet .pl-ask { bottom: calc(max(16px, calc(var(--pl-b) + 8px)) + 146px); } }
@media (max-width: 760px) { .pl-acts { width: 100%; box-sizing: border-box; justify-content: space-between; } .pl-acts button { width: 40px; height: 44px; } .pl-r button { width: 36px; } #planet .pl-ask kbd, .pl-pop kbd { display: none; } #planet .pl-ask { padding: 0 20px; } #planet .pl-pop button { padding: 0 14px; } #planet .pl-pop .e { padding: 0 7px; }
  .pl-side { left: 8px; right: 8px; width: auto; top: auto; bottom: max(8px, calc(var(--pl-b) + 4px)); height: 62%; animation-name: pl-in; } .pl-side.maker { height: 50%; } .pl-side.help, .pl-side.sound { height: auto; max-height: 75%; } }
@media (max-height: 480px) and (min-width: 600px) { .pl-bot { grid-template-columns: minmax(0, 1fr) auto; } .pl-now { grid-row: 2; justify-self: start; width: min(330px, 100%); } .pl-acts button { width: 44px; } .pl-acts { grid-column: 2; grid-row: 2; width: auto; } .pl-pop { grid-row: 1; } #planet .pl-ask { bottom: calc(var(--pl-b) + 82px); } .pl-side, .pl-side.maker { height: auto; top: calc(var(--pl-t) + 64px); left: auto; right: max(14px, var(--pl-r)); width: 330px; bottom: calc(var(--pl-b) + 10px); } }
@media (prefers-reduced-motion: reduce) { .pl-veil i, .pl-side, .pl-pop, .pl-b.on { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Planet = Planet;
})();
