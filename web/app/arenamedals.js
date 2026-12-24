/* Axdio — Splat Arena: medals (loaded by party.js before arena.js; arena.js does without it).
   A row of badges under the crosshair when you do something worth it: two splats close together, a streak without
   being splatted, a long shot, paying back whoever got you, ending somebody's streak, saving a teammate. The others'
   big streaks show in the feed, and the end of a match lists what you earned. Only what the fight already says. */
(() => {
'use strict';
if (window.AXArenaMedals) return;
const { hypot } = Math, REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const CHAIN = 4.2, LONG = 22, CLOSE = 2.4, SAVE = 2.5, KEEP = 2.4, MOST = 4;

// Glyphs on a 24 grid. Colour sets: gold for the big ones, pink, blue, green.
const ICON = {
  drops: n => [[12, 13], [7, 15, 17, 15], [6, 12, 18, 12, 12, 17]][n - 2].reduce((h, v, i, a) => i % 2 ? h : h + `<path d="M${v} ${a[i + 1] - 5.5}c2.6 3.2 3.9 5.2 3.9 6.9a3.9 3.9 0 0 1-7.8 0c0-1.7 1.3-3.7 3.9-6.9z"/>`, ''),
  many: '<path d="M12 2.5l2.3 5.6 6 .5-4.6 3.9 1.4 5.9L12 15.3l-5.1 3.1 1.4-5.9-4.6-3.9 6-.5z"/><circle cx="5" cy="20.5" r="1.6"/><circle cx="12" cy="21.3" r="1.6"/><circle cx="19" cy="20.5" r="1.6"/>',
  flame: '<path d="M12 2c1 3.6 5.8 5.8 5.8 11.2A5.8 5.8 0 0 1 6.2 13.2c0-2.4 1.2-4.1 2.6-5.3.2 1.8.9 3 2.1 3.6C10.6 8 11.2 4.7 12 2z"/>',
  first: '<path d="M13.5 2L5 13.5h6L9.8 22l9.2-12.2h-6.2z"/>',
  star: '<path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.2l-5.9 3.3 1.3-6.6L2.5 9.3l6.6-.8z"/>',
  long: '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2.6"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="currentColor" stroke-width="2.4"/>',
  close: '<path d="M4 12h9" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M12 6l7 6-7 6z"/><circle cx="20.5" cy="12" r="2"/>',
  back: '<path d="M9 4L3 9.5 9 15v-3.6c4.5 0 7.6 1.4 10 5.6-.8-5.4-3.9-9-10-9.6z"/>',
  end: '<path d="M5 9.5l3.2 2.6L12 5l3.8 7.1L19 9.5l-1.5 8.5h-11z"/><path d="M4 21L20 3" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".9"/>',
  shield: '<path d="M12 2.5l7.8 3v6c0 5-3.4 8.6-7.8 10-4.4-1.4-7.8-5-7.8-10v-6z"/><path d="M8.2 12l2.7 2.7 5-5.2" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  ghost: '<path d="M12 2.5a7 7 0 0 1 7 7V21l-2.4-1.8L14.3 21 12 19.2 9.7 21l-2.3-1.8L5 21V9.5a7 7 0 0 1 7-7z"/><circle cx="9.3" cy="10" r="1.5" fill="#fff"/><circle cx="14.7" cy="10" r="1.5" fill="#fff"/>',
  hammer: '<path d="M4 6.5h10v5H4z"/><path d="M14 7.5h4.5v3H14z"/><path d="M8 11.5h2.6v10H8z"/>',
  drop: '<path d="M12 2.5c4 4.8 6.3 8.3 6.3 11.3a6.3 6.3 0 0 1-12.6 0c0-3 2.3-6.5 6.3-11.3z"/><path d="M9 14.5a3 3 0 0 0 3 3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
  crown: '<path d="M3 8l4.5 4L12 4.5l4.5 7.5L21 8l-1.8 11H4.8z"/>'
};
const SET = { gold: ['#ffe27a', '#f0a51c'], pink: ['#ffb3c7', '#f0567f'], blue: ['#a6e9ff', '#3aa3e0'], green: ['#c4f59a', '#4fbf4a'], purple: ['#dac4ff', '#8b63e6'] };
// name, glyph, colours, how much it counts (the best of a moment makes the sound)
const KIND = {
  double: ['Double splat', ICON.drops(2), 'pink', 3], triple: ['Triple splat', ICON.drops(3), 'gold', 5], fury: ['Fury', ICON.drops(4), 'gold', 7], frenzy: ['Frenzy', ICON.many, 'gold', 9],
  s3: ['Hot streak', ICON.flame, 'pink', 4], s5: ['On fire', ICON.flame, 'gold', 6], s7: ['Unstoppable', ICON.flame, 'gold', 8], s10: ['Legend', ICON.crown, 'gold', 10],
  first: ['First splat', ICON.first, 'blue', 2], head: ['Headshot', ICON.star, 'gold', 2], long: ['Longshot', ICON.long, 'blue', 3], close: ['Point blank', ICON.close, 'pink', 2],
  back: ['Payback', ICON.back, 'purple', 3], end: ['Streak ended', ICON.end, 'purple', 4], save: ['Saved a friend', ICON.shield, 'green', 3], ghost: ['From beyond', ICON.ghost, 'purple', 4],
  bonk: ['Bonk', ICON.hammer, 'pink', 2], splash: ['Splash', ICON.drop, 'blue', 2], clutch: ['Clutch', ICON.crown, 'gold', 8]
};
const MULTI = [null, null, 'double', 'triple', 'fury'], STREAK = { 3: 's3', 5: 's5', 7: 's7', 10: 's10' }, LOUD = { 5: 'is on fire', 7: 'is unstoppable', 10: 'is a legend' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

class Medals {
  /* host: the arena HUD; o.sound(list of notes), o.feed(html), o.buzz(ms) */
  constructor(host, o = {}) {
    this.o = o; const e = this.el = document.createElement('div'); e.className = 'ar-medals'; e.setAttribute('aria-hidden', 'true'); host.insertBefore(e, host.querySelector('.ar-board'));
    this.n = null; this.keep = KEEP; this.reset();
  }
  reset() { this.got = new Map(); this.streak = new Map(); this.chain = 0; this.lastT = -9; this.killer = null; this.anyKo = false; this.round = 0; this.hurts = []; this.el.textContent = ''; }
  // a new match starts afresh
  check(st) { const n = st && st.n; if (n !== this.n) { this.n = n; this.reset(); if (st && st.phase !== 'lobby' && st.phase !== 'count') this.anyKo = true; } }
  start() { this.round = 0; }      // the start of every round (S&D) or the match
  hurt(f, x, now) { const m = f.mine, e = f.ents.get(x.id); if (m && e && x.id !== m.id && !e.z0 && e.team === m.team && f.st.mode !== 'ffa' && f.st.mode !== 'gun') { this.hurts.push([x.by, now]); if (this.hurts.length > 12) this.hurts.shift(); } }
  ko(f, x, me, now) {
    const st = f.st, mode = st.mode, e = f.ents.get(x.id), by = x.by && f.ents.get(x.by), zed = !!(e && e.z0); this.check(st);
    if (!e) return; const had = zed ? 0 : this.streak.get(x.id) || 0;
    if (!zed) {
      this.streak.set(x.id, 0);
      if (x.by && x.by !== x.id && by && !by.z0) {
        const s = (this.streak.get(x.by) || 0) + 1; this.streak.set(x.by, s);
        if (x.by !== me && LOUD[s] && mode !== 'zombies') this.o.feed && this.o.feed(`<b>${esc(by.name)}</b> ${LOUD[s]}`);
        if (x.by !== me && had >= 5 && x.id !== me) this.o.feed && this.o.feed(`<b>${esc(by.name)}</b> ended <b>${esc(e.name)}</b>'s streak`);
      }
      if (x.id === me) { this.chain = 0; if (x.by && x.by !== me) this.killer = x.by; }
    }
    const first = !this.anyKo && !zed && mode !== 'zombies' && !!x.by && x.by !== x.id; if (!zed) this.anyKo = true;
    if (x.by !== me || x.id === me) return;
    const m = f.mine, got = [];
    this.chain = now - this.lastT <= CHAIN ? this.chain + 1 : 1; this.lastT = now;
    if (this.chain >= 2) got.push(MULTI[this.chain] || 'frenzy');
    if (zed) { this.give(got); return; }
    this.round++;
    const s = this.streak.get(me) || 0; if (STREAK[s]) got.push(STREAK[s]);
    if (first) got.push('first');
    if (x.head) got.push('head');
    const far = m ? hypot(m.x - e.x, m.z - e.z) : 0, gun = x.w && x.w !== 'hammer' && x.w !== 'balloon';
    if (x.w === 'hammer') got.push('bonk'); else if (x.w === 'balloon') got.push('splash'); else if (gun && far >= LONG) got.push('long'); else if (gun && far > 0 && far <= CLOSE && x.w !== 'shotgun') got.push('close');
    if (this.killer && x.id === this.killer) { got.push('back'); this.killer = null; }
    if (had >= 3) got.push('end');
    if (this.hurts.some(([who, t]) => who === x.id && now - t <= SAVE)) { got.push('save'); this.hurts = this.hurts.filter(([who]) => who !== x.id); }
    if (m && (!m.alive || m.down)) got.push('ghost');
    this.give(got);
  }
  won(f, x) {
    // S&D: your team won the round while you were the last one standing and you splatted someone in it.
    const m = f.mine; if (!m || !m.alive || f.st.mode !== 'snd' || x.team !== m.team || !this.round) return;
    let mates = 0; for (const e of f.ents.values()) if (e.id !== m.id && e.team === m.team && !e.z0) { mates++; if (e.alive) return; }
    if (mates) this.give(['clutch']);
  }
  give(list) {
    if (!list.length) return; let best = 0;
    for (const k of list) { const d = KIND[k]; if (!d) continue; this.got.set(k, (this.got.get(k) || 0) + 1); best = Math.max(best, d[3]); this.show(k); }
    const tunes = [[1047, 1319], [1047, 1319, 1568], [988, 1319, 1568, 1976], [1047, 1319, 1568, 2093, 2637]], i = best >= 8 ? 3 : best >= 5 ? 2 : best >= 3 ? 1 : 0;
    if (this.o.sound) this.o.sound(tunes[i], best >= 5); if (best >= 5 && this.o.buzz) this.o.buzz(best >= 8 ? [20, 40, 30] : 25);
  }
  show(k) {
    const [name, g, c] = KIND[k], d = document.createElement('div'), [a, b] = SET[c]; d.className = 'ar-medal';
    d.innerHTML = `<i style="--a:${a};--b:${b}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${g}</svg></i><b>${esc(name)}</b>`;
    this.el.appendChild(d); while (this.el.children.length > MOST) this.el.firstChild.remove();
    if (!REDUCED.matches) d.animate([{ transform: 'scale(1.9) rotate(-14deg)', opacity: 0 }, { transform: 'scale(.92) rotate(3deg)', opacity: 1, offset: .55 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.2,1.2,.4,1)' });
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, this.keep * 1000);
  }
  // what you earned this match, the best first
  list() { return [...this.got].map(([k, n]) => ({ k, n, name: KIND[k][0], w: KIND[k][3] })).sort((a, b) => b.w - a.w || b.n - a.n); }
  summary() {
    const l = this.list(); if (!l.length) return '';
    return `<div class="ar-won" aria-label="Your medals">${l.slice(0, 8).map(x => { const [, g, c] = KIND[x.k], [a, b] = SET[c]; return `<span><i style="--a:${a};--b:${b}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${g}</svg></i>${esc(x.name)}${x.n > 1 ? ` <em>×${x.n}</em>` : ''}</span>`; }).join('')}</div>`;
  }
}
window.AXArenaMedals = { make: (host, o) => new Medals(host, o), KIND };
})();
