/* Axdio — The door to the new planet (web/app/planet/), loaded by party.js when somebody opens it. It stands in for
   AX.Planet: the player and the party talk to it as they did to the old one. It shows a record that turns while the
   planet comes in, hands the planet what it needs from the page, and puts it away again. The planet itself is made of
   modules, fetched from here. */
(() => {
'use strict';
const AX = window.AX, Party = AX && AX.Party;
if (!Party || AX.Planet) return;
const { UI, U, api, coverUrl } = AX;
const LINES = ['Dusting off the record', 'Lowering the needle', 'Waking the town', 'Tuning the hills', 'Letting the birds out', 'Pouring the sea', 'Lighting the lamps'];
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };

const Door = {
  next: true, open: false, el: null, g: null, look: null, off: [], back: null, tries: 0,

  async show(o = {}) {
    if (this.open || !Party.active) return;
    let test; try { test = document.createElement('canvas').getContext('webgl2'); } catch (e) { /* none */ }
    if (!test) { UI.toast("This device can't show 3D pictures (WebGL is off), so the planet can't open here"); return; }
    const x = test.getExtension('WEBGL_lose_context'); if (x) x.loseContext();
    this.open = true; this.id = Party.v.id; this.lastFocus = document.activeElement; this.frame();
    const turn = this.turn = (this.turn || 0) + 1, here = () => this.open && this.turn === turn;
    try {
      this.step(.02);
      const [m, mine] = await Promise.all([import('/web/app/planet/main.js'), api('/api/party/look2').catch(() => ({}))]);
      if (!here()) return;
      this.look = mine.look || this.look;
      const g = await m.open({
        root: this.el, ax: AX, door: this, user: U.username, look: this.look, old: mine.old || null, spot: o.spot || mine.spot || null, level: o.level,
        clock: () => (Party.now ? Party.now() : Date.now() / 1000), step: (k, t) => this.step(k, t), started: w => { this.w = w; },
        slow: ms => this.slower(ms), broken: err => this.broken(err),
      });
      if (!here()) { g.close(); return; }
      this.g = g; this.w = g.w; if (AX.Vis) AX.Vis.E.attach(); this.step(1);
      this.listen(g.w.e.r.domElement, 'webglcontextlost', e => { e.preventDefault(); this.broken(new Error('context lost')); });
      if (Party.onLink) this.off.push(Party.onLink(s => { if (s === 'back' && this.open) this.w.net?.again?.(); }));
      if (Party.onPlanet) { const t = setTimeout(() => Party.onPlanet(true), 4000); this.off.push(() => { clearTimeout(t); Party.onPlanet(false); }); }
      this.el.classList.add('ready'); setTimeout(() => this.wait && this.wait.remove(), 900);
      g.w.run(); if (!mine.spot && !o.spot) g.w.arrive();
    } catch (e) { console.error(e); if (here()) { this.shut(); UI.toast("The planet couldn't be drawn on this device"); } }
  },
  // Pictures stay slow even with few pixels, or the graphics gave up: again where one was, one level simpler.
  slower() { const n = this.w.level; if (n > 1 && !+store.get('axdio_planet_quality')) this.again(n - 1); },
  broken(err) { console.error(err); if (!this.open) return; const n = this.w ? this.w.level : 2; if (this.tries++ < 2) this.again(Math.max(1, n - 1)); else { this.hide(); UI.toast('The 3D picture stopped. Open the planet again to go back'); } },
  async again(level) { const spot = this.w && this.w.me ? this.w.spotNow() : null; this.keepBack = true; this.shut(); this.keepBack = false; await new Promise(r => setTimeout(r, 200)); await this.show({ level, spot }); },
  hide() { if (!this.open) return; if (this.back) { const b = this.back; this.back = null; b(); } else this.shut(); },
  shut() {
    if (!this.open) return;
    this.open = false; const el = this.el, g = this.g; this.g = null; this.w = null; this.off.forEach(f => f()); this.off = [];
    if (Party.active && Party.v.id === this.id) api(`/api/party/${this.id}/roam`, { bye: true }).catch(() => {});
    try { if (g) g.close(); } catch (e) { console.error(e); }
    document.body.classList.remove('on-planet'); el.classList.add('out'); setTimeout(() => el.remove(), 450); this.el = null;
    if (this.back && !this.keepBack) { const b = this.back; this.back = null; b(); }
    if (this.lastFocus && this.lastFocus.isConnected) this.lastFocus.focus({ preventScroll: true });
    Party.paint();
  },

  /* ---- The frame, and the record that turns while things come in ---- */
  frame() {
    const el = this.el = document.createElement('div'), t = Party.track && Party.track(), at = Math.random() * LINES.length | 0; el.id = 'planet-next'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The party planet'); el.dataset.caption = 'clear';
    el.innerHTML = `<div class="pd-wait" role="status"><div class="pd-disc"><i></i><b></b><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="97"/><circle class="on" cx="100" cy="100" r="97"/></svg></div><p></p><button type="button" aria-label="Back to the music">Back</button></div>`;
    const w = this.wait = el.firstElementChild; if (t && coverUrl) w.querySelector('b').style.backgroundImage = `url("${coverUrl(t.rel || t.id, 256)}")`; w.querySelector('p').textContent = LINES[at]; let n = at; const lines = setInterval(() => { w.querySelector('p').textContent = LINES[++n % LINES.length]; }, 2600); this.off = [() => clearInterval(lines)];
    w.querySelector('button').onclick = () => this.hide(); document.body.appendChild(el); document.body.classList.add('on-planet');
    // Back closes what's open on the planet first, then the planet.
    const grab = () => { this.back = UI.planetBack(() => { this.back = null; if (!this.open) return; if (this.g && this.g.hud.back()) setTimeout(() => this.open && !this.back && grab(), 60); else this.shut(); }); }; if (UI.planetBack && !this.back) grab();
  },
  step(k, text) { const w = this.wait; if (!w) return; w.style.setProperty('--k', Math.max(0, Math.min(1, k))); if (text) w.querySelector('p').textContent = text; },
  listen(t, e, f) { t.addEventListener(e, f); this.off.push(() => t.removeEventListener(e, f)); },

  /* ---- What the party tells ---- */
  // A reaction or a message shows over whoever it's from. True: nothing else needs to show it.
  heard(f) {
    const hud = this.g && this.g.hud, w = this.w; if (!hud || !w.crowd.all.has(f.user)) return false;
    if (f.kind === 'react') { hud.said(f.user, f.emoji, true); return true; }
    if (f.kind === 'chat') { Party.reveal(f).then(t => { if (t && this.g) this.g.hud.said(f.user, t); }); return true; }
    return false;
  },
  partyChanged(v) { if (!this.open) return; if (!v || v.id !== this.id) { this.hide(); return; } if (this.w) this.w.say('party', v); },
  saveLook(look) { if (look) this.look = look; return api('/api/party/look2', { look: this.look }); },

  /* ---- What Axdio for Android asks before it closes the planet (planetapp.js) ---- */
  get side() { const h = this.g && this.g.hud; return { hidden: !(h && (h.panel || h.modal)) }; }, sidebar() { if (this.g) this.g.hud.back(); },
  pop: { hidden: true }, popup() {}, sayEl: { hidden: true }, say() {},
};
AX.Planet = Door;

const css = document.createElement('style');
css.textContent = `
#planet-next { position: fixed; inset: 0; z-index: 9900; background: #1b1622; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; transition: opacity .4s; animation: pd-in .35s ease; } #planet-next.out { opacity: 0; pointer-events: none; } @keyframes pd-in { from { opacity: 0; } }
#planet-next .pn-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: 0; touch-action: none; }
.pd-wait { position: absolute; inset: 0; z-index: 9; display: grid; place-content: center; justify-items: center; gap: 30px; color: #fff5e1; background: radial-gradient(90% 70% at 50% 42%, #4a3a55, #2a2233 58%, #1b1622); transition: opacity .8s; } .ready > .pd-wait { opacity: 0; pointer-events: none; }
.pd-disc { --s: min(52vmin, 340px); position: relative; width: var(--s); height: var(--s); border-radius: 50%; box-shadow: 0 30px 80px #0009; }
.pd-disc i { position: absolute; inset: 4.5%; border-radius: 50%; background: conic-gradient(from 20deg, #fff0 0 8%, #ffffff24 13%, #fff0 19% 50%, #fff0 58%, #ffffff24 63%, #fff0 69%), repeating-radial-gradient(circle, #17131c 0 1.4px, #241d2b 1.6px 3px); }
.pd-disc b { position: absolute; inset: 33%; border-radius: 50%; background: #ff7a5c center/cover; box-shadow: 0 0 0 5px #17131c, 0 0 0 6px #fff1; animation: pd-turn 5.4s linear infinite; } .pd-disc b::after { content: ''; position: absolute; inset: 45%; border-radius: 50%; background: #1b1622; }
.pd-disc svg { position: absolute; inset: 0; transform: rotate(-90deg); } .pd-disc circle { fill: none; stroke: #fff2; stroke-width: 3; } .pd-disc .on { stroke: #ffcf70; stroke-linecap: round; stroke-dasharray: 610; stroke-dashoffset: calc(610 * (1 - var(--k, 0))); transition: stroke-dashoffset .5s; }
@keyframes pd-turn { to { transform: rotate(360deg); } }
.pd-wait p { margin: 0; font-weight: 700; font-size: 18px; letter-spacing: .01em; } .pd-wait button { position: absolute; left: calc(18px + env(safe-area-inset-left, 0px)); top: calc(16px + max(env(safe-area-inset-top, 0px), var(--app-t, 0px))); height: 44px; padding: 0 18px; border: 0; border-radius: 22px; background: #fff1; color: #fff5e1; font: inherit; font-weight: 700; font-size: 15px; cursor: pointer; } .pd-wait button:hover { background: #fff2; }
body.on-planet #toast { z-index: 9990; bottom: 150px; } body.on-planet #party-float, body.on-planet .mobile-hint { display: none; }
@media (prefers-reduced-motion: reduce) { .pd-disc b, #planet-next { animation: none; } }`;
document.head.appendChild(css);
})();
