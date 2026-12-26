/* Axdio — The planet: for fingers: the stick under the left thumb, and round the right one the buttons: jump, the record, the
   wheel, and whatever can be done here. */
import { el } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
export class Touch {
  constructor(hud) {
    this.hud = hud; const w = this.w = hud.w; this.stickEl = el('div.ph-stick', { html: '<i></i>', set: { 'aria-hidden': true } }); this.knob = this.stickEl.firstChild; const b = (k, i, n) => `<button type="button" class="ph-plate${k === 'use' ? ' gone' : ''}" data-do="${k}" aria-label="${n}">${icon(i)}</button>`;
    this.box = el('div.ph-touch', { html: b('jump', 'jump', 'Jump') + b('ride', 'disc', 'Your record') + b('wheel', 'dance', 'Dances and more') + b('use', 'hand', 'Do this') }); const [jump, ride, wheel, use] = this.box.children; Object.assign(this, { jump, ride, wheel, use }); const press = (e, on) => { e.preventDefault(); w.input.kind = 'touch'; jump.classList.toggle('held', on); w.input.held(this.dives ? 'down' : 'jump', on); if (!on) { w.input.held('jump', false); w.input.held('down', false); } };
    jump.addEventListener('pointerdown', e => { try { jump.setPointerCapture(e.pointerId); } catch { /* gone */ } hud.buzz(8); press(e, true); }); for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) jump.addEventListener(k, e => press(e, false)); const tap = (e, fn) => e.addEventListener('pointerdown', ev => { ev.preventDefault(); hud.buzz(8); e.classList.add('held'); setTimeout(() => e.classList.remove('held'), 140); fn(); }); tap(ride, () => w.does.ride?.()); tap(wheel, () => hud.does('wheel')); tap(use, () => w.use()); for (const e of [ride, wheel, use]) e.addEventListener('click', ev => { if (ev.detail === 0) (e === ride ? w.does.ride?.() : e === wheel ? hud.does('wheel') : w.use()); }); this.wait = 0;
  }
  // The stick: { x, y, dx, dy, run } while a finger walks, else null.
  stick(o) { const s = this.stickEl; if (!!o !== this.on) { this.on = !!o; s.classList.toggle('on', this.on); } if (!o) return; s.style.transform = `translate3d(${o.x}px,${o.y}px,0)`; this.knob.style.transform = `translate3d(${o.dx}px,${o.dy}px,0)`; if (o.run !== this.run) { this.run = o.run; s.classList.toggle('run', !!o.run); } }
  sign(e, name) { if (e.sign !== name) { e.sign = name; e.innerHTML = icon(name); } }
  frame(dt) {
    if (this.hud.kind !== 'touch' || (this.wait -= dt) > 0) return; this.wait = .12; const w = this.w, m = w.walk, g = m.gear || {}, busy = !!w.busy && !w.busy.walks, hide = (e, no) => { if (e.gone !== no) { e.gone = no; e.classList.toggle('gone', no); } }; hide(this.jump, busy); hide(this.ride, busy || !g.disc); hide(this.wheel, busy && !w.busy?.acts); if (this.lit !== w.riding) { this.lit = w.riding; this.ride.classList.toggle('lit', !!w.riding); } this.dives = m.mode === 'swim' || m.mode === 'dive'; this.sign(this.jump, this.dives ? 'down' : m.mode === 'air' && g.glider ? 'glider' : 'jump'); const o = this.hud.offer; hide(this.use, !o || !!o.quiet && !w.seat); if (o) this.sign(this.use, this.hud.signOf(o));
  }
}
