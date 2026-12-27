/* Axdio — The planet: how loud everything is: a small desk that opens from the speaker at the top right. The music first (where
   a page may set it), then the planet, its people and its games; each lets one hear itself when it's let go.
   It hangs itself into the screen (ui/hud.js), like any panel there: open(), shut(), key(e), pad(o). */
import { el } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
import { lengths } from '/web/app/planet/ui/css.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
const { max, min, round } = Math, STEP = .05;
const CSS = lengths(`
.ph-desk { position: absolute; top: calc(var(--t) + var(--m) + 64u); right: calc(var(--r) + var(--m)); width: min(330u, calc(100% - var(--l) - var(--r) - 2 * var(--m))); max-height: calc(100% - var(--t) - var(--b) - 2 * var(--m) - 64u); overflow: auto; box-sizing: border-box; padding: 12u 18u 10u; pointer-events: auto; z-index: 3; transform-origin: 92% 0; animation: ph-desk .22s var(--out); } .ph-desk[hidden] { display: none; }
@keyframes ph-desk { from { opacity: 0; transform: scale(.94); } } .ph[data-calm] .ph-desk { animation: none; }
.ph-desk label { display: grid; grid-template-columns: 26u 1fr auto; align-items: center; column-gap: 10u; padding: 5u 0; } .ph-desk label + label { border-top: 1px solid var(--hair); } .ph-desk .i { font-size: 22u; color: var(--honey); } .ph-desk b { font-size: 17u; font-weight: 700; } .ph-desk output { font-size: 15u; color: var(--dim); font-variant-numeric: tabular-nums; } .ph-desk p { margin: 4u 0 8u; font-size: 15u; color: var(--dim); }
.ph-desk input { grid-column: 1 / -1; -webkit-appearance: none; appearance: none; width: 100%; height: 40u; margin: 0; background: none; cursor: pointer; touch-action: pan-y; outline: 0; }
.ph-desk input::-webkit-slider-runnable-track { height: 8u; border-radius: 4u; background: linear-gradient(90deg, var(--honey) var(--v), rgb(255 245 225 / .18) var(--v)); } .ph-desk input::-moz-range-track { height: 8u; border-radius: 4u; background: rgb(255 245 225 / .18); } .ph-desk input::-moz-range-progress { height: 8u; border-radius: 4u; background: var(--honey); }
.ph-desk input::-webkit-slider-thumb { -webkit-appearance: none; width: 26u; height: 26u; margin-top: -9u; border: 0; border-radius: 50%; background: radial-gradient(circle, var(--on) 0 14%, var(--cream) 18%); box-shadow: 0 2u 6u rgb(16 11 24 / .45); } .ph-desk input::-moz-range-thumb { width: 26u; height: 26u; border: 0; border-radius: 50%; background: radial-gradient(circle, var(--on) 0 14%, var(--cream) 18%); box-shadow: 0 2u 6u rgb(16 11 24 / .45); }
.ph-desk input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4u rgb(255 207 112 / .5); } .ph-desk input:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 4u rgb(255 207 112 / .5); }`);
const ROWS = [['music', 'notes', 'Music'], ['planet', 'planet', 'Planet'], ['people', 'people', 'People'], ['games', 'crown', 'Games']];
let may = null;
// On iPhones and in the Android app only the buttons of the device set the music.
const settable = ax => { if (may === null) { const a = document.createElement('audio'); a.volume = .5; may = a.volume === .5 && !window.AxdioNative; } return may && !!ax.setVolume; };
export class Desk {
  constructor(sound, hud) {
    this.s = sound; this.hud = hud; this.modal = true; this.at = 0; const ax = this.ax = sound.w.ax || {}; if (!document.getElementById('ph-desk')) { const s = document.createElement('style'); s.id = 'ph-desk'; s.textContent = CSS; document.head.append(s); }
    const own = settable(ax), rows = ROWS.filter(([k]) => k !== 'music' || own); this.el = el('div.ph-desk.ph-plate', { hidden: true, set: { role: 'dialog', 'aria-label': 'How loud everything is' }, html: `${rows.map(([k, i, n]) => `<label>${icon(i)}<b>${n}</b><output></output><input type="range" min="0" max="100" step="1" data-k="${k}" aria-label="${n}"></label>`).join('')}${own ? '' : '<p>The buttons on your device set the music.</p>'}`, on: { input: e => this.set(e.target.dataset.k, e.target.value / 100), change: e => this.sample(e.target.dataset.k), keydown: e => this.typed(e) } });
    this.list = [...this.el.querySelectorAll('input')]; hud.hang(this); this.button = hud.tool('loud', 'volume', 'Sound'); this.button.setAttribute('aria-expanded', 'false'); hud.does_.loud = () => (hud.panel === this ? hud.shut() : this.show());
    // A touch anywhere else closes it.
    this.off = e => { if (!this.el.contains(e.target) && !this.button.contains(e.target)) hud.shut(); };
  }
  show() { const h = this.hud; if (h.parts.talk.busy || this.s.w.still) return; h.shut(); h.panel = this; h.stir(); this.open(); }
  open() { this.el.hidden = false; this.button.setAttribute('aria-expanded', 'true'); for (const e of this.list) this.look(e); this.focus(this.at); addEventListener('pointerdown', this.off, true); }
  shut() { if (this.el.hidden) return; this.el.hidden = true; this.button.setAttribute('aria-expanded', 'false'); removeEventListener('pointerdown', this.off, true); }
  value(k) { return k === 'music' ? this.ax.volNow?.() ?? 1 : prefs.get(k); }
  look(e) { const n = round(this.value(e.dataset.k) * 100); if (+e.value !== n) e.value = n; e.style.setProperty('--v', `${n}%`); e.previousElementSibling.textContent = n ? n : 'Off'; }
  set(k, v) { v = min(1, max(0, v)); if (k === 'music') { this.ax.setVolume(v); this.s.mix(); } else this.s.level(k, v); const e = this.list.find(x => x.dataset.k === k); if (e) this.look(e); }
  sample(k) {
    const s = this.s; if (k === 'planet') { s.play('step', { on: 'grass' }); setTimeout(() => s.play('step', { on: 'grass' }), 190); setTimeout(() => s.play('chime', { step: 2 }), 380); } else if (k === 'people') s.play('voice', { say: 'Hello there', who: 'folk:opus' }); else if (k === 'games') { s.play('cue', { vol: .8 }); setTimeout(() => s.play('ball'), 210); }
  }
  focus(i) { this.at = (i + this.list.length) % this.list.length; this.list[this.at].focus({ preventScroll: true }); }
  turn(way) { const k = this.list[this.at].dataset.k; this.set(k, this.value(k) + way * STEP); clearTimeout(this.t); this.t = setTimeout(() => this.sample(k), 160); }
  // Up and down choose, left and right turn; the hud calls key() when nothing in here has the focus.
  key(e) { const c = e.code; if (c === 'Escape') this.hud.shut(); else if (c === 'ArrowUp' || c === 'ArrowDown') this.focus(this.at + (c === 'ArrowUp' ? -1 : 1)); else if (c === 'ArrowLeft' || c === 'ArrowRight') this.turn(c === 'ArrowLeft' ? -1 : 1); else return false; return true; }
  typed(e) { const i = this.list.indexOf(e.target); if (i >= 0) this.at = i; if (this.key(e)) { e.preventDefault(); e.stopPropagation(); } }
  pad(o) { if (o.up || o.down) this.focus(this.at + (o.up ? -1 : 1)); else if (o.left || o.right) this.turn(o.left ? -1 : 1); else if (o.a) this.hud.shut(); }
}
