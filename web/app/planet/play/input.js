/* Axdio — The planet: what the player wants. Keys, mouse, fingers and a gamepad all end up as the same few wishes:
   where to walk (x to the right, y ahead), how the look turns (taken once a frame), what's held (run, jump, down), and
   single things ('use', 'map', 'dance1' ...), told to tell(name). */
const { abs, hypot, min, max } = Math;
export const KEYS = { KeyE: 'use', KeyR: 'ride', KeyM: 'map', KeyQ: 'wheel', KeyT: 'say', Enter: 'say', KeyH: 'chat', KeyB: 'book', KeyJ: 'quests', KeyP: 'photo', KeyL: 'like', KeyO: 'songs', KeyF: 'wave', KeyC: 'cheer', KeyX: 'sit', KeyG: 'throw', KeyK: 'rocket', KeyN: 'sparkler', KeyV: 'angel', KeyI: 'wardrobe', KeyY: 'emote', KeyU: 'bare', Escape: 'back', Slash: 'help' };
for (let i = 1; i < 10; i++) KEYS['Digit' + i] = KEYS['Numpad' + i] = 'dance' + i;
const PAD = ['jump', 'back', 'use', 'ride', 'wheel', 'photo', null, 'run', 'map', 'menu', 'run2', 'far', 'wave', 'cheer', 'say', 'sit'];       // the standard layout: A B X Y, shoulders, triggers, select start, sticks, cross
export class Input {
  constructor(canvas, tell) {
    this.canvas = canvas; this.tell = tell; this.keys = new Set(); this.x = this.y = this.lx = this.ly = this.zoom = 0; this.jump = this.run = this.down = false; this.kind = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'; this.hold = new Set(); this.live = new Map(); this.off = []; this.speed = 1; this.flip = 1; this.locks = false; this.asleep = () => false; this.stick = null; this.was = [];
    const on = (el, ev, f, o) => { el.addEventListener(ev, f, o); this.off.push(() => el.removeEventListener(ev, f, o)); };
    on(window, 'keydown', e => this.key(e, true), true); on(window, 'keyup', e => this.key(e, false), true); on(window, 'blur', () => this.clear()); on(document, 'visibilitychange', () => document.hidden && this.clear());
    on(canvas, 'pointerdown', e => this.press(e)); on(canvas, 'pointermove', e => this.drag(e)); for (const k of ['pointerup', 'pointercancel']) on(canvas, k, e => this.lift(e)); on(canvas, 'wheel', e => { e.preventDefault(); if (!this.asleep()) this.zoom += max(-1.2, min(1.2, e.deltaY * (e.deltaMode ? .4 : .0024))); }, { passive: false }); on(canvas, 'contextmenu', e => e.preventDefault());
    on(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.tell('lock', this.locked); });
  }
  clear() { this.keys.clear(); this.hold.clear(); this.live.clear(); this.stick = null; this.tell('stick', null); }
  // Is somebody writing, or is a window of the app open? Then the keys aren't ours.
  typing(e) { const t = e.target; return !!(t?.closest?.('input, textarea, select, [contenteditable]')) || !!document.querySelector('.modal-wrap, #layers .dialog, #layers .sheet'); }
  key(e, down) {
    if (this.typing(e)) { this.keys.clear(); return; } if (this.first?.(e, down)) { e.stopPropagation(); return; } if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || /^(F\d|Media|Audio)/.test(e.key)) return; const c = e.code, btn = e.target?.closest?.('button, a, [role=slider]'); if (btn && (c === 'Enter' || c === 'Space')) return;
    e.stopPropagation(); if (down) this.kind = 'keys'; if (/^(Arrow|Space|Slash|Quote)/.test(c)) e.preventDefault(); if (!down) { this.keys.delete(c); return; } const again = this.keys.has(c); this.keys.add(c); if (e.repeat || again) return; const name = KEYS[c]; if (name) { if (name === 'say') e.preventDefault(); this.tell(name); }
  }
  // A button on the screen: held(name, true / false) for jump, run and down.
  held(name, on) { if (on) this.hold.add(name); else this.hold.delete(name); }

  /* A mouse: dragging looks round, a click does something there. A finger low on the left walks, any other looks round, two zoom, a tap is a click. */
  press(e) {
    this.kind = e.pointerType === 'mouse' ? 'keys' : 'touch'; if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.(); if (this.locked) { this.tell(e.button === 2 ? 'aim' : 'use'); return; } if (this.locks && e.pointerType === 'mouse' && e.button === 0) { this.canvas.requestPointerLock?.()?.catch?.(() => {}); return; }
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* already gone */ } const w = innerWidth, h = innerHeight, walk = e.pointerType !== 'mouse' && e.clientX < w * .45 && e.clientY > h * .3 && !this.stick; const p = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, far: 0, walk, mouse: e.pointerType === 'mouse' }; this.live.set(e.pointerId, p); this.pinch = 0;
  }
  drag(e) {
    if (this.locked) { this.lx += e.movementX * .0024 * this.speed; this.ly += e.movementY * .0022 * this.speed * this.flip; return; } const p = this.live.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.far = max(p.far, hypot(p.x - p.x0, p.y - p.y0));
    if (p.walk) { if (p.far < 5) return; const L = 56; let x = p.x - p.x0, y = p.y - p.y0; const l = hypot(x, y), over = max(0, l - L * 1.25) / max(l, 1); p.x0 += x * over; p.y0 += y * over; x = p.x - p.x0; y = p.y - p.y0; const k = min(1, L / max(1, hypot(x, y))); this.stick = { x: x * k / L, y: -y * k / L, run: hypot(x, y) > L * .92 }; this.tell('stick', { x: p.x0, y: p.y0, dx: x * k, dy: y * k, run: this.stick.run }); return; }
    const two = [...this.live.values()].filter(q => !q.walk); if (two.length > 1) { const s = hypot(two[0].x - two[1].x, two[0].y - two[1].y); if (this.pinch) this.zoom += Math.log(this.pinch / s) * 1.6; this.pinch = s; for (const q of two) q.far = 99; return; } if (p.far < 4 && !p.mouse) return; const s = (p.mouse ? .0042 : .0062) * this.speed; this.lx += dx * s; this.ly += dy * s * .8 * this.flip; this.looked = performance.now();
  }
  lift(e) { const p = this.live.get(e.pointerId); if (!p) return; this.live.delete(e.pointerId); this.pinch = 0; if (p.walk) { this.stick = null; this.tell('stick', null); } if (e.type === 'pointerup' && p.far < 9 && e.timeStamp - p.t < 380) this.tell('tap', { x: e.clientX, y: e.clientY, right: e.button === 2 }); }

  /* Once a frame: gathers everything. */
  frame(dt) {
    const k = this.keys, h = this.hold, has = (...c) => c.some(x => k.has(x)); let x = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), y = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0), run = has('ShiftLeft', 'ShiftRight') || h.has('run'), jump = has('Space') || h.has('jump'), down = has('KeyZ') || h.has('down'); const s = this.stick; if (s) { x += s.x; y += s.y; run ||= s.run; }
    const pads = navigator.getGamepads ? navigator.getGamepads() : []; let g = null; for (const p of pads) if (p?.connected && p.mapping === 'standard') { g = p; break; }
    if (g) { const dead = v => abs(v) < .16 ? 0 : (v - Math.sign(v) * .16) / .84, ax = dead(g.axes[0]), ay = dead(g.axes[1]), bx = dead(g.axes[2]), by = dead(g.axes[3]); if (ax || ay) { this.kind = 'pad'; x += ax; y -= ay; } if (bx || by) { this.kind = 'pad'; this.lx += bx * abs(bx) * 2.9 * dt * this.speed; this.ly += by * abs(by) * 2 * dt * this.speed * this.flip; } g.buttons.forEach((b, i) => { const n = PAD[i], on = b.pressed, was = this.was[i]; this.was[i] = on; if (!n) return; if (on) this.kind = 'pad'; if (n === 'jump') jump ||= on; else if (n === 'run') run ||= on; else if (n === 'run2') { if (on && !was) this.keep = !this.keep; } else if (on && !was) this.tell(n); if (n === 'back') down ||= on; }); if (!ax && !ay) this.keep = false; run ||= !!this.keep; }
    const l = hypot(x, y); if (l > 1) { x /= l; y /= l; } this.x = x; this.y = y; this.run = run; this.jump = jump; this.down = down; if (this.asleep()) { this.x = this.y = 0; this.run = this.jump = this.down = false; }
  }
  look() { const a = [this.lx, this.ly, this.zoom]; this.lx = this.ly = this.zoom = 0; return a; }       // what the look turned by since last asked
  free() { if (this.locked) document.exitPointerLock?.(); }
  close() { this.free(); for (const f of this.off) f(); this.off = []; }
}
