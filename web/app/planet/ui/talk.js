/* Axdio — The planet: talking on the screen: who speaks, what they say (it appears as they say it), what one can answer.
   And the card for something one just got. Both give a promise, cover the picture (a tap anywhere goes on) and take the keys. */
import { KEYS } from '/web/app/planet/play/input.js';
import { el, esc, cap, padName } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
const PACE = 36, REST = { '.': .3, '!': .3, '?': .32, '…': .4, ',': .13, ':': .2, ';': .16 }, FEW = 5;            // letters a second, how long one breathes after a sign, and how many answers stand in a column
export class TalkBox {
  constructor(hud) {
    this.hud = hud; this.w = hud.w; this.now = null; this.at = 0; this.cols = 1; this.box = el('div.ph-talk', { hidden: true, html: '<div class="all"><div class="picks" role="listbox" aria-label="What to answer"></div><div class="box ph-plate" role="dialog" aria-label="Talking"><div class="who"><b></b><small></small></div><p><b></b><span></span></p><div class="on-ward"></div></div></div>' });
    const q = s => this.box.querySelector(s); this.picks = q('.picks'); this.who = q('.who b'); this.job = q('.who small'); this.shown = q('p b'); this.rest = q('p span'); this.shown.style.fontWeight = 'inherit'; this.onward = q('.on-ward'); this.box.addEventListener('click', () => this.next(false, true)); this.card = el('div.ph-gift', { hidden: true }); this.card.addEventListener('click', () => this.giftOk?.());
  }
  /* { name, job, text, voice: [Hz, speed], choices, done }: gives the answer's number (0 when there were none), or false when one leaves. */
  open(o) {
    this.finish(false); if (!o) { this.box.hidden = true; this.box.classList.remove('on'); this.hud.mark('talk', false); return Promise.resolve(false); }
    this.who.textContent = o.name || ''; this.job.textContent = o.job || ''; this.text = [...String(o.text || '')]; this.i = 0; this.wait = 0; this.said = 0; this.whole = false; this.picks.replaceChildren(); this.box.classList.remove('whole'); this.show(); this.kind(); if (this.box.hidden) { this.box.hidden = false; this.box.classList.add('on'); this.hud.mark('talk', true); this.hud.ui('open'); } this.hud.tell(`${o.name}: ${o.text}`);
    return new Promise(ok => { this.now = { o, ok }; if (!this.text.length) this.all(); });
  }
  get busy() { return !!this.now || !this.card.hidden; }
  // Ends the line that's there with an answer.
  finish(v) { const n = this.now; if (!n) return; this.now = null; this.quiet(n.o); this.picks.replaceChildren(); this.box.classList.remove('whole'); n.ok(v); }
  quiet(o) { if (!o.over) { o.over = true; o.done?.(); } }
  show() { this.shown.textContent = this.text.slice(0, this.i).join(''); this.rest.textContent = this.text.slice(this.i).join(''); }
  kind() { const k = this.hud.kind; this.onward.innerHTML = k === 'keys' ? cap(this.hud.keyFor('use')) + icon('go') : k === 'pad' ? cap(padName('jump'), 'pad') + icon('go') : icon('go'); }
  // All of it at once, and the answers: a column, or a table when there are many.
  all() {
    const n = this.now; if (!n || this.whole) return; this.whole = true; this.i = this.text.length; this.show(); this.quiet(n.o); const l = n.o.choices; if (!l?.length) { this.box.classList.add('whole'); return; } this.at = 0; this.since = performance.now(); this.picks.classList.toggle('many', l.length > FEW);
    this.picks.replaceChildren(...l.map((t, i) => el('button.ph-pick' + (i ? '' : '.at'), { html: `${this.hud.kind === 'keys' && i < 9 ? cap(String(i + 1)) : ''}<span>${esc(t)}</span>`, set: { role: 'option', 'aria-selected': !i, style: `animation-delay:${i * (l.length > FEW ? 25 : 50)}ms` }, on: { click: e => { e.stopPropagation(); this.pick(i); }, pointerenter: e => e.pointerType === 'mouse' && this.to(i) } }))); const b = [...this.picks.children]; this.cols = l.length > FEW ? b.filter(x => x.offsetTop === b[0].offsetTop).length : 1;
  }
  to(i) { const l = [...this.picks.children]; if (!l.length) return; i = (i + l.length) % l.length; if (i !== this.at) this.hud.ui('move'); this.at = i; l.forEach((b, k) => { b.classList.toggle('at', k === i); b.setAttribute('aria-selected', k === i); }); }
  // Up, down, left or right among the answers.
  step(x, y) { const n = this.picks.children.length; if (!n || !this.whole) return; if (this.cols < 2) { if (y) this.to(this.at + y); return; } const i = this.at + x + y * this.cols; if (i >= 0 && i < n) this.to(i); else if (y > 0 && this.at < n - 1) this.to(n - 1); }
  pick(i) { if (!this.now || !this.whole) return; this.hud.ui('pick'); this.finish(i); }
  /* On: first everything at once, then the next line. A tap somewhere never answers a question; close: one leaves. */
  next(close, tap) { if (this.giftOk) { this.giftOk(); return; } const n = this.now; if (!n) return; if (close) { this.finish(false); return; } if (!this.whole) { this.all(); return; } if (n.o.choices?.length) { if (!tap && performance.now() - this.since > 180) this.pick(this.at); return; } this.hud.ui('next'); this.finish(0); }
  frame(dt) {
    const n = this.now; if (!n || this.whole) return; const [hz = 260, speed = 1] = n.o.voice || []; this.wait -= dt * (.55 + .45 * speed); if (this.wait > 0) return; let c = '';
    while (this.wait <= 0 && this.i < this.text.length) { c = this.text[this.i++]; const end = !/\S/.test(this.text[this.i] || ' '); this.wait += 1 / PACE + (end ? REST[c] || 0 : 0); if (/[\p{L}\p{N}]/u.test(c) && this.said++ % 3 === 0) this.w.sound?.play?.('voice', { hz, speed, letter: c, who: n.o.name }); } this.show(); if (this.i >= this.text.length) this.all();
  }
  // A key while somebody talks; true when it was for this.
  key(e) {
    const c = e.code, go = /^(Enter|NumpadEnter|Space)$/.test(c) || KEYS[c] === 'use', d = /^(?:Digit|Numpad)([1-9])$/.exec(c); if (c === 'Escape') { if (!e.repeat) this.next(true); return true; } if (go) { if (!e.repeat) this.next(false); return true; } if (this.giftOk) return false; if (d) { if (this.whole && +d[1] <= this.picks.children.length) this.pick(+d[1] - 1); return true; }
    const s = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] }[c]; if (s) { this.step(...s); return true; } return false;
  }
  /* A card for something one just got. */
  gift({ title, text, what }) {
    const k = this.hud.kind, c = this.card; this.giftOk?.(true); c.innerHTML = `<div class="card" role="dialog" aria-label="${esc(title)}"><div class="bar"></div><small>This is yours now</small><h2>${esc(title)}</h2><p>${esc(text || '')}</p><span class="ok">${k === 'keys' ? cap(this.hud.keyFor('use')) : k === 'pad' ? cap(padName('jump'), 'pad') : ''}${k === 'touch' ? 'Tap to go on' : 'Thank you'}</span></div>`; c.hidden = false; c.classList.add('on'); this.hud.mark('gift', true); this.hud.ui('gift'); this.hud.tell(`${title}. ${text || ''}`); const from = performance.now();
    return new Promise(ok => { this.giftOk = force => { if (force !== true && performance.now() - from < 350) return; this.giftOk = null; c.hidden = true; c.classList.remove('on'); this.hud.mark('gift', false); this.hud.ui('close'); ok(what); }; });
  }
  dispose() { this.finish(false); this.giftOk?.(true); }
}
