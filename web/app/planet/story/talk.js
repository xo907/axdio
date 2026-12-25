/* Axdio — The planet: talking with somebody. Lines are a list of: 'text', { act: 'laugh' }, { mood: 'sad' }, { wait: 1 }, { run: fn },
   { ask: ['Yes', 'Tell me more'], then: [[...lines], [...lines]] }. The camera goes between the two; the screen shows the words
   (hud.talk) and says which answer was picked. */
import { R, V3, dist, toward, tangent, near } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import * as T from '/web/app/planet/lib/three.js';
const _a = new V3(), _b = new V3(), _m = new T.Matrix4();
export class Talk {
  constructor(w, folk) { this.key = 'talk'; this.w = w; this.folk = folk; this.who = null; }
  /* Talks through the lines; true when they were heard to the end. */
  async with(p, lines) {
    if (this.who) return false; const w = this.w, b = p.body; if (!b) return false; this.who = p; this.folk.talking = p; w.take(this); b.do(null); w.act(null); const m = w.walk, far = dist(m.d, b.d); if (far < 1.1 || far > 2.6) { const f = toward(b.d, m.d), d = near(b.d, f, 0, 1.6, new V3()), y = w.solids.floor(d, m.y + .4); if (Math.abs(y - m.y) < .6) m.put(d, toward(d, b.d), y); } tangent(m.f.copy(toward(m.d, b.d)), m.d); this.t = 0; this.turn = Math.random() < .5 ? 1 : -1; w.view.lend((cam, dt) => this.look(cam, dt), .7);
    let all = true; try { all = await this.say(p, lines); } finally { b.s.talk = 0; b.s.mood = null; this.who = null; this.folk.talking = null; w.hud.talk?.(null); w.view.give(); w.free(this); } return all;
  }
  async say(p, lines) {
    const w = this.w, b = p.body; for (const l of typeof lines === 'string' ? [lines] : lines) { if (!w.alive || !this.who) return false;
      if (typeof l === 'string') { b.s.talk = 1; const done = w.hud.talk({ name: p.name, job: p.job, text: this.fill(l), voice: p.voice, done: () => { b.s.talk = 0; } }); const r = await done; b.s.talk = 0; if (r === false) return false; }
      else if (l.ask) { const i = await w.hud.talk({ name: p.name, job: p.job, text: this.fill(l.text || this.last || ''), voice: p.voice, choices: l.ask, done: () => { b.s.talk = 0; } }); if (i === false) return false; w.act('nod'); if (l.then?.[i] && !(await this.say(p, l.then[i]))) return false; }
      else if (l.act) { b.do(l.act); if (w.acts?.[l.act]?.long) setTimeout(() => { if (b.act === l.act) b.do(null); }, w.acts[l.act].long * 1000); } else if ('mood' in l) b.s.mood = l.mood; else if (l.wait) await new Promise(r => setTimeout(r, l.wait * 1000)); else if (l.run) await l.run(w); if (typeof l === 'string') this.last = l; }
    return true;
  }
  fill(t) { const w = this.w, s = w.music.song; return t.replace(/\{name\}/g, w.name(w.user)).replace(/\{song\}/g, s?.title || 'this song').replace(/\{artist\}/g, s?.artist || 'somebody'); }
  // Over my shoulder, with a slow drift.
  look(cam, dt) { const w = this.w, p = this.who, b = p?.body, m = w.walk; if (!b) return; this.t += dt; const tall = b.person.height || 1.5, f = toward(m.d, b.d), l = _a.crossVectors(m.d, f).clone(), far = dist(m.d, b.d); const at = _b.copy(m.d).multiplyScalar(R + Math.max(m.y, b.y - .3) + Math.min(1.5, tall * .55 + .75)).addScaledVector(f, -.95 + Math.sin(this.t * .11) * .12).addScaledVector(l, this.turn * (1.15 + Math.sin(this.t * .13) * .15)); toDrawn(at, cam.position); const to = _a.copy(b.d).multiplyScalar(R + b.y + tall * .72).addScaledVector(m.d, -.06); toDrawn(to, to); to.lerp(toDrawn(_b.copy(w.me.head)), .24); _m.lookAt(cam.position, to, m.d); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = innerHeight > innerWidth ? 58 : 38 + far * 2; }
  tell(n) { if (['use', 'tap', 'say', 'back', 'jump'].includes(n)) { this.w.hud.talkNext?.(n === 'back'); return true; } return n !== 'like'; }
  key(e, down) { if (down && e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.w.hud.talkNext?.(); return true; } return false; }
  leave() { this.who = null; this.w.hud.talkNext?.(true); }
}
