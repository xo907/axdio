/* Axdio — The planet: the screen over the picture. Everything on it hangs together here; the parts are next to this file:
     talk.js   talking, answers, the card for something new         way.js    what to do next, marks, the compass
     title.js  names of lands and places, chapters, awakenings      tags.js   names and bubbles over heads
     song.js   the song                                             touch.js  stick and buttons for fingers
     breath.js the air left under water                             map.js    the planet from above (atlas.js: what's said about places)
     css.js, icons.js, dom.js, prefs.js                             the look, the icons, small helpers, how one likes it
   The game calls: ask(what can be done here), toast(text), banner({ kind, title, text }), said(user, text, big), talk(o),
   talkNext(close), gift(o), quest(o), letter(id), film(on), veil(on, o), stick(o), open(panel, arg), shut(), back(), menu(),
   person(user), tapped(x, y), loading(k, text), frame(dt), dispose(). modal: keys belong to the screen, not to the player. */
import { R, V3 } from '/web/app/planet/core/math.js';
import { KEYS } from '/web/app/planet/play/input.js';
import { REGIONS } from '/web/app/planet/play/regions.js';
import { dress } from '/web/app/planet/ui/css.js';
import { el, text, esc, cap, keyName, padName } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
import { TalkBox } from '/web/app/planet/ui/talk.js';
import { Titles } from '/web/app/planet/ui/title.js';
import { Way } from '/web/app/planet/ui/way.js';
import { Tags } from '/web/app/planet/ui/tags.js';
import { Song } from '/web/app/planet/ui/song.js';
import { Touch } from '/web/app/planet/ui/touch.js';
import { Breath } from '/web/app/planet/ui/breath.js';
import { PlanetMap } from '/web/app/planet/ui/map.js';
// What opens over the picture: { el, modal, open(arg), shut(), back() -> true when it closed something of its own, key(e), frame(dt), kind() }.
const PANELS = { map: PlanetMap };
const { min, max, floor, round } = Math, _p = new V3(), _s = {};
// Which picture stands for something one can do, by what it's called.
const SIGNS = [[/^talk/i, 'chat'], [/sit|swing|lie down/i, 'sit'], [/^get up/i, 'up'], [/high five/i, 'five'], [/danc/i, 'dance'], [/cheer/i, 'cheer'], [/song|record|music/i, 'notes'], [/fish/i, 'fish'], [/read|book|board/i, 'book'], [/drum/i, 'drum'], [/piano|play/i, 'piano'], [/cloth|wardrobe|dress/i, 'hanger'], [/look|telescope|view/i, 'eye']];
export class Hud {
  constructor(w, root) {
    dress(); this.w = w; this.root = root; this.canvas = root.querySelector('.pn-canvas'); this.panel = null; this.rest = false; this.offer = null; this.covers = new Set(); this.covered = false; this.off = []; this.kind = w.input?.kind || 'keys'; this.stirred = performance.now(); this.W = innerWidth; this.H = innerHeight; this.u = 1; this.T = this.Rr = this.B = this.L = 0;
    this.el = el('div.ph', { set: { 'data-kind': this.kind, 'data-level': w.level || 3 } }); this.probe = el('div.ph-probe', { set: { 'aria-hidden': true } }); this.liveEl = el('div.ph-live', { set: { 'aria-live': 'polite' } }); this.askEl = el('button.ph-ask.ph-plate', { on: { click: () => w.use() } }); this.top = el('div.ph-top'); this.toasts = el('div.ph-toasts', { set: { role: 'status' } }); this.bars = el('div.ph-bars'); this.under = el('div.ph.ph-under', { hidden: true, set: { 'aria-hidden': true }, html: '<div class="ph-veil"><div class="disc"></div><div class="label"><span></span></div></div>' }); root.style.isolation = 'isolate';
    const part = this.parts = { tags: new Tags(this), way: new Way(this), song: new Song(this), touch: new Touch(this), titles: new Titles(this), talk: new TalkBox(this), breath: new Breath(this) }; this.tools = this.toolbar(); this.purseEl = el('div.ph-purse.ph-plate', { hidden: true, html: `${icon('note')}<span></span>` }); this.top.append(part.way.box, this.purseEl, this.tools); this.hear = el('button.ph-hear', { hidden: true, html: `${icon('phones')}<span>Hear the music</span>`, on: { click: () => { w.ax.Party.listenAlong(); this.hear.hidden = true; } } });
    this.el.append(this.probe, part.tags.box, part.breath.box, this.askEl, part.way.strip, this.top, part.song.box, part.touch.stickEl, part.touch.box, part.titles.box, this.hear, part.talk.box, part.talk.card, this.bars, this.toasts, this.liveEl); part.way.open(); this.pans = { map: this.hang(new PlanetMap(this)) }; root.append(this.under, this.el);
    const on = (t, e, f, o) => { t.addEventListener(e, f, o); this.off.push(() => t.removeEventListener(e, f, o)); }; on(window, 'pointermove', e => { if (e.pointerType === 'mouse') this.stir(); }, { passive: true }); on(this.el, 'keydown', e => this.typed(e)); on(this.el, 'focusin', () => this.stir());
    const ro = new ResizeObserver(() => this.measure()); ro.observe(this.probe, { box: 'border-box' }); ro.observe(this.el); this.off.push(() => ro.disconnect(), prefs.on((k, v) => this.liked(k, v))); for (const k of ['size', 'calm']) this.liked(k); this.measure();
    // Things the world tells.
    const hear = (n, f) => { const o = w.on?.(n, f); if (o) this.off.push(o); }; hear('region', ({ region: r }) => this.banner({ kind: 'region', title: r.name, text: r.text, colour: r.accent, i: r.i ?? REGIONS.indexOf(r) })); hear('place', ({ key, place }) => this.came(key, place)); this.does_ = { map: x => this.open('map', x), like: () => part.song.heart(), bare: () => this.bare(), menu: () => this.menu() }; Object.assign(w.does ||= {}, this.does_); this.first = (e, down) => this.key(e, down);
    // What the player's page wants to say, said in the planet's way; and the line to the server.
    const UI = w.ax?.UI; if (UI?.toast) { const was = UI.toast, mine = (t, o) => this.toast(t, o); UI.toast = mine; this.off.push(() => { if (UI.toast === mine) UI.toast = was; }); } const P = w.ax?.Party; if (P?.onLink) this.off.push(P.onLink(s => this.line(s)));
  }
  // Keys and sticks are for the screen, not for me: while somebody talks, a panel is open, or until the button that closed it is let go.
  get modal() { return this.parts.talk.busy || !!this.panel?.modal || this.rest; }
  /* ---- How large everything is ---- */
  measure() { const p = this.probe, c = getComputedStyle(p), n = k => parseFloat(c[k]) || 0; this.W = this.el.clientWidth || innerWidth; this.H = this.el.clientHeight || innerHeight; this.u = n('width') / 100 || 1; this.T = n('paddingTop'); this.Rr = n('paddingRight'); this.B = n('paddingBottom'); this.L = n('paddingLeft'); this.askW = 0; }
  liked(k) { const e = this.el; if (k === 'size') e.style.setProperty('--size', prefs.get('size')); else if (k === 'calm') { const c = prefs.still; e.toggleAttribute('data-calm', c); if (this.w.view) this.w.view.calm = c; } else if (k === 'speed' && this.w.input) this.w.input.speed = prefs.get('speed'); else if (k === 'flip' && this.w.input) this.w.input.flip = prefs.get('flip') ? -1 : 1; }
  toolbar() { const e = el('div.ph-tools.ph-plate', { set: { role: 'toolbar', 'aria-label': 'The planet' }, hidden: true, on: { click: ev => { const k = ev.target.closest('[data-do]')?.dataset.do; if (k) { this.ui('press'); this.does(k); } } } }); return e; }
  // A button at the top right for each part that's there.
  tool(k, sign, name) { const b = el('button', { html: icon(sign), aria: name, set: { 'data-do': k, title: name } }); this.tools.append(b); this.tools.hidden = false; return b; }

  /* ---- Small services for the parts ---- */
  ui(n) { this.w.sound?.ui?.(n); }
  buzz(n = 8) { this.w.ax?.haptic?.(n); }
  tell(t) { this.liveEl.textContent = t; }
  member(u) { return this.w.ax?.Party?.v?.members?.find(m => m.username === u); }
  // While something lies over the picture (talk, film, a panel ...), the rest steps back.
  mark(k, on) { if (on) this.covers.add(k); else this.covers.delete(k); this.el.toggleAttribute('data-' + k, on); this.covered = this.covers.size > 0; }
  // Does what a button is for; false when that part isn't there.
  does(k, arg) { const f = this.does_[k]; if (!f) return false; f(arg); return true; }
  stir() { this.stirred = performance.now(); if (this.calmed) { this.calmed = false; this.el.removeAttribute('data-quiet'); if (this.canvas) this.canvas.style.cursor = ''; } }

  /* ---- Every picture ---- */
  frame(dt) {
    const w = this.w, p = this.parts, i = w.input, now = performance.now(); if (i.first !== this.first) { this.before = i.first; i.first = this.first; } if (i.kind !== this.kind) { this.kind = i.kind; this.el.dataset.kind = i.kind; this.asked = null; this.stir(); p.talk.kind(); this.panel?.kind?.(); this.say(this.offer); }
    if (!this.calmed && now - this.stirred > 3600 && !this.panel) { this.calmed = true; this.el.setAttribute('data-quiet', ''); if (this.canvas && i.kind !== 'touch') this.canvas.style.cursor = 'none'; } p.talk.frame(dt); p.titles.frame(dt); p.way.frame(dt); this.place(); p.tags.frame(dt); p.breath.frame(dt); p.song.frame(dt); p.touch.frame(dt); this.panel?.frame?.(dt); this.pads(); if ((this.slow = (this.slow || 0) - dt) <= 0) { this.slow = .5; this.now_(); }
  }
  // Twice a second.
  now_() { const P = this.w.ax?.Party, blocked = !!(P?.blocked && P.v?.state?.playing); if (this.hear.hidden === blocked) this.hear.hidden = !blocked; const n = this.w.purse?.notes; if (n != null && n !== this.notes) { const was = this.notes; this.notes = n; text(this.purseEl.lastChild, String(n)); if (was != null) { this.purseEl.hidden = false; this.purseEl.style.animation = 'none'; void this.purseEl.offsetWidth; this.purseEl.style.animation = 'ph-in .3s var(--spring)'; clearTimeout(this.purseT); this.purseT = setTimeout(() => { this.purseEl.hidden = true; }, 4200); } } }

  /* ---- What can be done here ---- */
  signOf(o) { return o.icon || SIGNS.find(([r]) => r.test(o.say || ''))?.[1] || 'hand'; }
  ask(o) { this.offer = o; this.say(o); }
  say(o) {
    const e = this.askEl, key = o ? `${o.say}|${o.quiet ? 1 : 0}|${o.news ? 1 : 0}|${o.pulse ? 1 : 0}|${this.kind}` : ''; if (key === this.asked) return; this.asked = key; if (!o) { e.classList.remove('on', 'pulse'); this.beat = null; return; } const k = this.kind, sign = k === 'touch' ? `<span class="round">${icon(this.signOf(o))}</span>` : `<span class="ph-cap"><i></i>${k === 'pad' ? cap(padName('use'), 'pad') : cap(this.keyFor('use'))}</span>`; e.innerHTML = `${sign}<span>${esc(o.say)}</span>`; e.className = `ph-ask ph-plate on${o.news ? ' news' : ''}${o.pulse ? ' pulse' : ''}`; this.beat = o.pulse ? e.querySelector('.ph-cap i') : null; this.askW = 0; this.placed = ''; this.tell(o.say);
  }
  // Next to the thing itself while that's on the screen, else low in the middle.
  place() {
    const o = this.offer, e = this.askEl, w = this.w; if (!o) return; const u = this.u; if (!this.askW) this.askW = e.offsetWidth || 160; const half = this.askW / 2; let x = this.W / 2, y = this.H - this.B - (this.kind === 'touch' ? 150 : 116) * u, at = false;
    if (o.at?.d) { _p.copy(o.at.d).multiplyScalar(R + (o.at.h || 0) + (o.key?.startsWith?.('five') ? -.7 : o.at.f ? 1.05 : .3)); const s = w.screen(_p, _s); if (s.ahead && s.x > -40 && s.x < this.W + 40 && s.y > -60 && s.y < this.H + 40) { x = min(this.W - this.Rr - half - 10 * u, max(this.L + half + 10 * u, s.x)); y = min(y + 30 * u, max(this.T + 150 * u, s.y - 22 * u)); at = Math.abs(x - s.x) < half * .8 && Math.abs(y - s.y + 22 * u) < 2; } }
    if (at !== this.stem) { this.stem = at; e.classList.toggle('at', at); } const t = `translate3d(${round(x - half)}px,${round(y)}px,0) translateY(-100%)`; if (t !== this.placed) { this.placed = t; e.style.transform = t; } if (this.beat) { const b = w.music?.beat || 0, f = b - floor(b); this.beat.style.transform = `scale(${(1.6 - f * .6).toFixed(3)})`; this.beat.style.opacity = (f * .95).toFixed(2); }
  }
  // The key for something, as it's written on the keyboard (keys may have been changed).
  keyFor(name) { for (const c in KEYS) if (KEYS[c] === name) return keyName(c); return ''; }

  /* ---- Words that come and go ---- */
  toast(t, o = {}) {
    if (!t) return; const b = this.toasts, last = b.lastElementChild; if (last && last.words === t && !last.classList.contains('off')) { this.keep(last, o); return; } while (b.children.length > 2) b.firstChild.remove(); const e = el('div.ph-toast.ph-plate', { html: `${o.icon ? icon(o.icon) : ''}<span>${esc(t)}</span>` }); e.words = t; if (o.action) e.append(el('button', { text: o.action, on: { click: () => { this.drop(e); o.onAction?.(); } } })); b.append(e); this.keep(e, o);
  }
  keep(e, o) { clearTimeout(e.t); e.t = setTimeout(() => this.drop(e), o.long ? o.long * 1000 : 2300 + min(4500, e.words.length * 45) + (o.action ? 2000 : 0)); }
  drop(e) { clearTimeout(e.t); e.classList.add('off'); setTimeout(() => e.remove(), 260); }
  banner(o) { this.parts.titles.show({ kind: 'region', ...o }); }
  // Somewhere with a name: said when one hasn't been there for a while.
  came(key, p) { if (!p || p.kind === 'view') return; const t = performance.now(), l = this.lately ||= new Map(); if (t - (l.get(key) ?? -1e9) < 240000) { l.set(key, t); return; } l.set(key, t); const r = REGIONS.find(x => x.key === p.region); this.banner({ kind: 'place', title: p.name, colour: r?.accent, i: r?.i ?? 0 }); }
  said(user, t, big) { return this.parts.tags.said(user, t, big); }
  letter(id) { this.toast('A letter came for you. It is in your book', { icon: 'letter', long: 5 }); this.ui('letter'); return id; }
  // The server is away for a moment: the game goes on, and says so after two seconds.
  line(s) { clearTimeout(this.lineT); if (s === 'lost') { this.lineT = setTimeout(() => { this.away = true; this.loading(null, 'Reconnecting'); }, 2000); return true; } this.loading(1); if (this.away) { this.away = false; if (s === 'back') this.toast('Back again', { icon: 'check' }); } return true; }
  // Something is on its way: k from 0 to 1, or null when nobody knows how long.
  loading(k, t) { if (k != null && k >= 1) { this.wait_?.remove(); this.wait_ = null; return; } if (!this.wait_) { this.wait_ = el('div.ph-toast.ph-plate', { html: '<span class="ph-turn"></span><span></span>' }); this.toasts.prepend(this.wait_); } text(this.wait_.lastChild, t || 'One moment'); }

  /* ---- Talking, the story ---- */
  talk(o) { return this.parts.talk.open(o); }
  talkNext(close) { this.parts.talk.next(!!close); }
  gift(o) { return this.parts.talk.gift(o); }
  quest(o) { this.q = o; this.parts.way.set(o); }
  film(on) { this.mark('film', !!on); }
  stick(o) { this.parts.touch.stick(o); }
  bare(on = !this.el.hasAttribute('data-bare')) { this.el.toggleAttribute('data-bare', on); if (on) this.toast(this.kind === 'touch' ? 'Tap with two fingers to see it all again' : 'Press U to see it all again', { long: 2.4 }); }
  /* The picture closes like an iris onto a record that turns, and opens again somewhere else. */
  veil(on, o = {}) {
    const c = this.canvas, v = this.under, still = prefs.still, wait = ms => new Promise(ok => setTimeout(ok, ms)); if (on) { const n = v.querySelector('.label span'), t = o?.name || ''; n.textContent = t; const art = !t && this.w.music?.song && this.w.ax?.coverUrl ? this.w.ax.coverUrl(this.w.music.song.rel, 256) : ''; v.querySelector('.label').style.background = art ? `url("${art}") center / cover` : ''; v.hidden = false; this.mark('veil', true); this.ui('veil'); } else this.ui('unveil');
    if (c?.animate) { const far = 'circle(74% at 50% 50%)', none = 'circle(0% at 50% 50%)', a = still ? { opacity: 1 } : { clipPath: far }, b = still ? { opacity: 0 } : { clipPath: none }; this.iris?.cancel(); this.iris = c.animate(on ? [a, b] : [b, a], { duration: on ? 460 : 620, easing: on ? 'cubic-bezier(.6, 0, .3, 1)' : 'cubic-bezier(.5, 0, .2, 1)', fill: 'forwards' }); } const disc = v.querySelector('.disc'); if (on && !still) this.turn = disc.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 2600, iterations: Infinity });
    return wait(on ? 480 : 340).then(() => { if (!on) setTimeout(() => { if (this.veiled) return; v.hidden = true; this.turn?.cancel(); this.iris?.cancel(); this.iris = null; }, 320); this.veiled = on; this.mark('veil', on); });
  }

  /* ---- Keys and buttons that are for the screen ---- */
  key(e, down) { if (down && this.parts.talk.busy) { this.stir(); if (this.parts.talk.key(e)) { e.preventDefault(); this.w.input.kind = 'keys'; return true; } } else if (this.panel?.key) { if (!down) { this.w.input.keys.delete(e.code); return false; } this.stir(); if (this.panel.key(e)) { e.preventDefault(); this.w.input.kind = 'keys'; return true; } if (this.panel.modal) return true; } const b = this.w.busy; return b && typeof b.key !== 'function' ? false : this.before?.(e, down) || false; }
  // Writing: Escape leaves the line, nothing else gets out of here to the player's page.
  typed(e) { if (e.target.closest?.('input, textarea')) { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } } }
  // The gamepad, for the screen: A goes on, X too, the cross and the left stick choose. (B comes as 'back'.)
  pads() {
    if (this.w.input.kind !== 'pad' && !this.parts.talk.busy && !this.panel) { this.rest = false; return; } let g = this.pad = null; for (const p of navigator.getGamepads?.() || []) if (p?.connected && p.mapping === 'standard') { g = this.pad = p; break; } if (!g) { this.rest = false; return; } const was = this.padWas ||= [], hit = i => { const on = !!g.buttons[i]?.pressed, r = on && !was[i]; was[i] = on; return r; }, sx = g.axes[0], sy = g.axes[1], far = Math.abs(sx) > .55 || Math.abs(sy) > .55, new_ = far && !this.padFar; this.padFar = far || this.padFar && (Math.abs(sx) > .3 || Math.abs(sy) > .3); const side = Math.abs(sx) > Math.abs(sy), a = hit(0), x = hit(2), up = hit(12) || new_ && !side && sy < 0, down = hit(13) || new_ && !side && sy > 0, left = hit(14) || new_ && side && sx < 0, right = hit(15) || new_ && side && sx > 0; if (this.rest && !g.buttons[0].pressed && !g.buttons[1].pressed) this.rest = false;
    const t = this.parts.talk; if (this.panel?.pad && !t.busy) { this.panel.pad({ a, x, up, down, left, right }); return; } if (!t.busy) return; const go = a || x; if (go || up || down || left || right) { this.w.input.kind = 'pad'; this.stir(); } if (go) { t.next(); this.rest = true; } else if (up || down) t.step(0, up ? -1 : 1); else if (left || right) t.step(left ? -1 : 1, 0);
  }

  /* ---- Panels ---- */
  // open('map', arg): opens it, or closes it when it's there and nothing special is wanted. False when there's no such panel.
  open(name, arg) { const P = PANELS[name]; if (!P) return false; const p = this.pans[name] ||= this.hang(new P(this)); if (this.panel === p) { if (arg === undefined) this.shut(); else p.open(arg); return true; } if (this.parts.talk.busy || this.w.still) return false; this.shut(); this.panel = p; this.stir(); p.open(arg); return true; }
  hang(p) { this.el.insertBefore(p.el, this.toasts); return p; }
  shut() { const p = this.panel; if (!p) return; this.panel = null; p.shut(); if (this.w.input.kind === 'pad') this.rest = true; if (this.el.contains(document.activeElement)) document.activeElement.blur(); }
  // Closes the uppermost thing; false when there was nothing.
  back() { if (this.parts.talk.busy) { this.parts.talk.next(true); return true; } if (this.panel) { if (!this.panel.back?.()) this.shut(); return true; } if (this.el.hasAttribute('data-bare')) { this.bare(false); return true; } return false; }
  menu() {}
  person() {}
  tapped() { this.stir(); return false; }
  dispose() { this.shut(); for (const f of this.off) f(); this.off = []; if (this.w.input?.first === this.first) this.w.input.first = this.before; clearTimeout(this.lineT); clearTimeout(this.purseT); this.parts.talk.dispose(); this.iris?.cancel(); this.turn?.cancel(); this.el.remove(); this.under.remove(); }
}
