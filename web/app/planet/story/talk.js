/* Axdio — The planet: talking with somebody. Lines are a list of: 'text', { act: 'laugh' }, { mood: 'sad' }, { wait: 1 }, { run: fn },
   { ask: ['Yes', 'Tell me more'], then: [[...lines], [...lines]] }, { later: true } (they let one go, for now). The camera goes
   between the two; the screen shows the words (hud.talk) and says which answer was picked.
   Nobody is ever held: a direction pressed for a moment, a stick pushed, a finger drawn over the words or Escape, and one walks
   off in the middle of a sentence. at says which line that was, so they can go on from there another time.
   call(body, words): a few words in a bubble over somebody's head, which stop nobody. */
import { R, V3, dist, toward, tangent, near, clamp } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { el } from '/web/app/planet/ui/dom.js';
import * as T from '/web/app/planet/lib/three.js';
const _a = new V3(), _b = new V3(), _m = new T.Matrix4(), _s = {}, WAYS = /^(Arrow(Up|Down|Left|Right)|Key[WASD])$/, OFF = 320, ASKED = 700, DRAWN = 44;       // how long a way is pressed until one goes (ms; longer while there are answers to choose from with the same keys), how far a finger is drawn (px)
export class Talk {
  constructor(w, folk) { this.key = 'talk'; this.w = w; this.folk = folk; this.who = null; this.at = 0; this.later = false; this.calls = new Map(); }
  /* Talks through the lines, from line `from` on; true when they were heard to the end. */
  async with(p, lines, from = 0) {
    if (this.who) return false; const w = this.w, b = p.body; if (!b) return false; this.who = p; this.folk.talking = p; this.later = false; this.at = from; this.hush(b); w.take(this); b.do(null); w.act(null); const m = w.walk, far = dist(m.d, b.d); if (far < 1.1 || far > 2.6) { const f = toward(b.d, m.d), d = near(b.d, f, 0, 1.6, new V3()), y = w.solids.floor(d, m.y + .4); if (Math.abs(y - m.y) < .6) m.put(d, toward(d, b.d), y); } tangent(m.f.copy(toward(m.d, b.d)), m.d); this.t = 0; this.turn = Math.random() < .5 ? 1 : -1; w.view.lend((cam, dt) => this.look(cam, dt), .7);
    let all = true; this.ways(true); try { all = await this.say(p, lines, from, true); } finally { this.ways(false); b.s.talk = 0; b.s.mood = null; this.who = null; this.folk.talking = null; this.asks = false; w.hud.talk?.(null); w.view.give(); w.free(this); } return all;
  }
  async say(p, lines, from = 0, top) {
    const w = this.w, b = p.body, all = typeof lines === 'string' ? [lines] : lines; for (let n = from; n < all.length; n++) { const l = all[n]; if (top) this.at = n; if (!w.alive || !this.who) return false;
      if (typeof l === 'string' && all[n + 1]?.ask && !all[n + 1].text) { this.last = l; continue; }       // a question comes together with its answers
      if (typeof l === 'string') { b.s.talk = 1; const done = w.hud.talk({ name: p.name, job: p.job, text: this.fill(l), voice: p.voice, done: () => { b.s.talk = 0; } }); const r = await done; b.s.talk = 0; if (r === false) return false; }
      else if (l.ask) { this.asks = true; b.s.talk = 1; const i = await w.hud.talk({ name: p.name, job: p.job, text: this.fill(l.text || this.last || ''), voice: p.voice, choices: l.ask, done: () => { b.s.talk = 0; } }); this.asks = false; b.s.talk = 0; if (i === false) return false; w.act('nod'); if (l.then?.[i] && !(await this.say(p, l.then[i]))) return false; }
      else if (l.later) { this.later = true; if (top) this.at = n + 1; return false; }
      else if (l.act) { b.do(l.act); if (w.acts?.[l.act]?.long) setTimeout(() => { if (b.act === l.act) b.do(null); }, w.acts[l.act].long * 1000); } else if ('mood' in l) b.s.mood = l.mood; else if (l.wait) await new Promise(r => setTimeout(r, l.wait * 1000)); else if (l.run) await l.run(w); if (typeof l === 'string') this.last = l; }
    return true;
  }
  fill(t) { const w = this.w, s = w.music.song; return t.replace(/\{name\}/g, w.name(w.user)).replace(/\{song\}/g, s?.title || 'this song').replace(/\{artist\}/g, s?.artist || 'somebody'); }
  /* ---- Walking off ---- */
  // The words lie over the picture and take the keys, so the ways are watched here for as long as somebody talks.
  ways(on) {
    this.off?.(); this.off = null; this.held = null; if (!on || !globalThis.addEventListener) return; let from = null; const key = e => { if (!WAYS.test(e.code) || e.target?.closest?.('input, textarea')) return; if (e.type === 'keyup') { if (this.held?.code === e.code) this.held = null; } else if (!e.repeat) this.held = { code: e.code, t: performance.now() }; };
    const drawn = e => { if (e.pointerType === 'mouse') return; if (e.type === 'pointerdown') from = [e.clientX, e.clientY]; else if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > DRAWN) { from = null; this.go(); } }, all = [['keydown', key], ['keyup', key], ['pointerdown', drawn], ['pointermove', drawn]]; for (const [n, f] of all) addEventListener(n, f, true); this.off = () => { for (const [n, f] of all) removeEventListener(n, f, true); };
  }
  // A stick counts once it has been let go of since they began.
  stick() { let far = 0; for (const p of navigator.getGamepads?.() || []) if (p?.connected && p.mapping === 'standard') far = Math.max(far, Math.hypot(p.axes[0], p.axes[1])); if (far < .3) { this.rested = true; if (this.held?.pad) this.held = null; } else if (far > .7 && this.rested && !this.held) this.held = { pad: true, t: performance.now() }; }
  go() { this.held = null; this.rested = false; this.w.hud.talkNext?.(true); }
  // Over my shoulder, with a slow drift.
  look(cam, dt) { const w = this.w, p = this.who, b = p?.body, m = w.walk; if (!b) return; this.stick(); if (this.held && performance.now() - this.held.t > (this.asks ? ASKED : OFF)) { this.go(); return; } this.t += dt; const tall = b.person.height || 1.5, f = toward(m.d, b.d), l = _a.crossVectors(m.d, f).clone(), far = dist(m.d, b.d); const at = _b.copy(m.d).multiplyScalar(R + Math.max(m.y, b.y - .3) + Math.min(1.5, tall * .55 + .75)).addScaledVector(f, -.95 + Math.sin(this.t * .11) * .12).addScaledVector(l, this.turn * (1.15 + Math.sin(this.t * .13) * .15)); toDrawn(at, cam.position); const to = _a.copy(b.d).multiplyScalar(R + b.y + tall * .72).addScaledVector(m.d, -.06); toDrawn(to, to); to.lerp(toDrawn(_b.copy(w.me.head)), .24); _m.lookAt(cam.position, to, m.d); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = innerHeight > innerWidth ? 58 : 38 + far * 2; }
  tell(n) { if (['use', 'tap', 'say', 'back', 'jump'].includes(n)) { this.w.hud.talkNext?.(n === 'back'); return true; } return n !== 'like'; }
  key(e, down) { if (down && e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.w.hud.talkNext?.(); return true; } return false; }
  leave() { this.who = null; this.w.hud.talkNext?.(true); }
  /* ---- A few words over somebody's head ---- */
  call(b, words) {
    const box = this.w.hud?.parts?.tags?.box; if (!box || !b || !words) return; this.hush(b, true); const e = el('div.ph-tag', { html: '<div class="ph-said"></div>', set: { style: 'opacity:0' } }), said = e.firstChild; said.textContent = this.fill(words); box.append(e); this.calls.set(b, { e, said, until: performance.now() + clamp(2600 + words.length * 62, 3400, 9000), o: 0 }); b.s.talk = 1; const c = this.calls.get(b); setTimeout(() => { if (this.calls.get(b) === c && this.who?.body !== b) b.s.talk = 0; }, 300 + words.length * 45); this.w.sound.play('voice', { at: b.head, say: words, who: b.user });
  }
  hush(b, now) { const c = this.calls.get(b); if (!c) return; this.calls.delete(b); if (now) { c.e.remove(); return; } c.said.classList.add('off'); setTimeout(() => c.e.remove(), 260); }
  frame() {
    if (!this.calls.size) return; const w = this.w, h = w.hud, now = performance.now(); for (const [b, c] of this.calls) { if (now > c.until || !b.group?.parent) { this.hush(b); continue; } const s = w.screen(_a.copy(b.head).addScaledVector(b.d, .3), _s), o = s.ahead && !h.covered ? Math.round(clamp((60 - s.far) / 25) * 20) / 20 : 0; if (o !== c.o) { c.o = o; c.e.style.opacity = o; } if (!o) continue; const k = clamp(9 / s.far, .8, 1), half = (c.wide ||= c.said.offsetWidth) / 2 * k + 8, x = clamp(s.x, half, Math.max(half, (h.W || innerWidth) - half)); c.e.style.transform = `translate3d(${x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-100%) scale(${k.toFixed(3)})`; }
  }
  dispose() { this.ways(false); for (const b of [...this.calls.keys()]) this.hush(b, true); }
}
