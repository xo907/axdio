/* Axdio — The planet: the story as it goes. Quests (story/quests) are lists of steps (story/steps.js); the state says how far
   somebody is in each and is kept with their account (core/save.js, section 'story'). One quest is the one they follow: only
   its step is set up in the world. Who has something else to tell is marked, and can be talked with at any time.
   Friends who follow the same quest near each other go on together: what one of them does counts for all. A step made of
   several parts (q.tell(part), and part(x, user) in what the step gives) is shared from however far: one goes here, one there. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, dist, toward, step3 } from '/web/app/planet/core/math.js';
import { toDrawn } from '/web/app/planet/core/warp.js';
import { Save } from '/web/app/planet/core/save.js';
import { REGIONS } from '/web/app/planet/play/regions.js';
import { Folk } from '/web/app/planet/story/folk.js';
import { Talk } from '/web/app/planet/story/talk.js';
import { STEPS } from '/web/app/planet/story/steps.js';
import { beacon, tick, away } from '/web/app/planet/story/signs.js';
import { made } from '/web/app/planet/story/props.js';
import { chat } from '/web/app/planet/story/chat.js';
import { GIFTS } from '/web/app/planet/story/gifts.js';
import { QUESTS } from '/web/app/planet/story/quests/all.js';
export const TOGETHER = 70;                                   // metres: so near, friends do steps together
const NEW = () => ({ v: 1, on: 'intro', q: {}, done: {}, awake: {}, gear: {}, met: {}, letters: [], told: {} });
const _a = new V3(), _b = new V3(), _m = new T.Matrix4(), first = (a, b) => (a && b ? Math.min(a, b) : a || b);
// Two devices went on without each other: whichever got further counts, for each quest.
Save.rule('story', (mine, theirs) => {
  const both = (a = {}, b = {}) => { const o = { ...b }; for (const k in a) o[k] = first(a[k], b[k]); return o; }, out = { ...theirs, ...mine, q: { ...theirs.q } }; for (const k in mine.q) if (!out.q[k] || (mine.q[k].i || 0) >= (out.q[k].i || 0)) out.q[k] = mine.q[k]; for (const k of ['done', 'awake', 'gear', 'met', 'told']) out[k] = both(mine[k], theirs[k]);
  const all = new Map((theirs.letters || []).map(l => [l.id, l])); for (const l of mine.letters || []) all.set(l.id, { ...l, read: l.read || all.get(l.id)?.read }); out.letters = [...all.values()].sort((a, b) => a.at - b.at); for (const k in out.done) delete out.q[k]; return out;
});
export class Story {
  constructor(w) { this.key = 'story'; this.w = w; w.story = this; this.folk = new Folk(w); this.talk = new Talk(w, this.folk); this.live = null; this.s = NEW(); this.sign = beacon('#ffd98a'); this.sign.visible = false; this.signs = new Map(); this.wait = 0; }
  open(w) {
    this.s = { ...NEW(), ...(Save.get('story') || {}) }; this.off = Save.onChange((n, data) => { if (n !== 'story' || !data) return; const was = this.s; this.s = { ...NEW(), ...data }; this.apply(); if (this.s.on !== was.on || (this.s.q[this.s.on]?.i || 0) !== (was.q[was.on]?.i || 0)) this.begin(); }); w.e.scene.add(this.sign);
    for (const k of Object.keys(this.s.awake)) w.awakened.add(k); w.hushed(); this.apply(); if (this.s.on && this.s.done[this.s.on]) this.s.on = this.suggest(); this.begin();
  }
  // What gifts and awake instruments allow.
  apply() { const g = this.w.walk.gear, s = this.s; g.disc = !!s.gear.disc; g.glider = !!s.gear.glider; for (const k of Object.keys(s.awake)) this.w.awakened.add(k); this.w.say('gear', s.gear); }
  save() { Save.set('story', this.s); }
  has(k) { return !!this.s.gear[k]; }
  /* ---- Quests ---- */
  // new: not begun yet but may be; open: under way; done; null: not yet.
  state(id) { const q = QUESTS[id], s = this.s; return !q ? null : s.done[id] ? 'done' : s.q[id] ? 'open' : (q.needs || []).every(n => (n[0] === '!' ? this.w.awake(n.slice(1)) : s.done[n])) && (!q.when || q.when(this.w, this)) ? 'new' : null; }
  list(...states) { return Object.keys(QUESTS).filter(id => states.includes(this.state(id))); }
  // What to follow when nothing is: the open one, or the next chapter, the nearest first.
  suggest() { const open = this.list('open').filter(id => QUESTS[id].kind === 'main'); if (open.length) return open[0]; const next = this.list('new').filter(id => QUESTS[id].kind === 'main').map(id => { const p = this.w.map.places[this.folk.all[QUESTS[id].who]?.at[0]]; return [p ? dist(_a.set(...p.d), this.w.walk.d) + (QUESTS[id].n || 9) * 60 : 1e9, id]; }).sort((a, b) => a[0] - b[0]); return next[0]?.[1] || null; }
  step(id = this.s.on) { const q = QUESTS[id]; return q?.steps[this.s.q[id]?.i || 0] || null; }
  track(id) { if (id === this.s.on) return; this.s.on = id; this.save(); this.begin(); this.w.say('track', id); }
  // Sets the step up in the world.
  begin() {
    this.end(); const id = this.s.on, w = this.w, def = id && this.state(id) !== 'done' ? this.step(id) : null; if (!def || !this.state(id)) { w.hud?.quest(null); return; } const me = this, turn = this.turn = (this.turn || 0) + 1, i = this.s.q[id]?.i || 0;
    const q = { story: this, id, keep: this.s.q[id]?.k || (this.s.q[id] ? (this.s.q[id].k = {}) : {}), next: () => { if (turn === me.turn) me.next(id, i); }, save: () => { if (turn !== me.turn || me.s.done[id] || (me.s.q[id]?.i || 0) !== i) return; (me.s.q[id] ||= { i }).k = q.keep; me.save(); }, tell: part => w.net?.send('part', { q: id, i, part }) }; try { def.before?.(w, q); this.live = STEPS[def.kind](def, q, w) || {}; } catch (err) { console.error('planet: quest', id, i, err); this.live = {}; } this.live.def = def; this.screen();
  }
  end() { try { this.live?.shut?.(); } catch (err) { console.error(err); } this.live = null; this.sign.visible = false; }
  screen() { const id = this.s.on, q = QUESTS[id], l = this.live, w = this.w; if (!l || !q) return; w.hud?.quest({ id, title: q.title, kind: q.kind, who: q.who, new: !this.s.q[id], get say() { return (typeof l.say === 'function' ? l.say(w) : l.say) || ''; }, get n() { return l.n; }, of: l.of, at: () => { const s = l.at?.(); return s ? _a.copy(s.d).multiplyScalar(R + (s.h || 0) + (l.high ?? 1.8)) : null; }, far: () => { const s = l.at?.(); return s ? dist(s.d, w.walk.d) : null; } }); }
  // The step is done: tell friends, and on to the next one.
  next(id, i, told) {
    const s = this.s, q = QUESTS[id], w = this.w; if (s.done[id] || (s.q[id]?.i || 0) !== i) return; if (!told) w.net?.send('step', { q: id, i }); this.end(); s.q[id] = { i: i + 1, at: Date.now() }; const def = q.steps[i]; def.after?.(w, this); w.sound.play('step-done', { at: w.me.p }); if (i + 1 >= q.steps.length) this.finish(id); else { this.save(); if (s.on === id) setTimeout(() => { if (w.alive && s.on === id && !this.live) this.begin(); }, def.rest ?? 350); }
  }
  finish(id) {
    const s = this.s, q = QUESTS[id], w = this.w; delete s.q[id]; s.done[id] ||= Date.now(); if (q.letter) this.letter(q.letter); if (q.notes) w.purse?.add(q.notes, q.title); this.save(); w.say('quest', { id, q, done: true }); w.hud?.banner({ kind: 'done', title: q.title, text: q.end || 'Finished', n: q.n }); if (s.on === id) { s.on = null; const next = q.then || this.suggest(); setTimeout(() => { if (w.alive && !this.s.on) this.track(next); }, 5200); w.hud?.quest(null); }
  }
  letter(id) { if (this.s.letters.some(l => l.id === id)) return; this.s.letters.push({ id, at: Date.now() }); this.w.say('letter', id); this.w.hud?.letter?.(id); }
  heard(kind, data, user) {
    if (kind === 'part' && data?.q === this.s.on && (this.s.q[data.q]?.i || 0) === data.i) { this.live?.part?.(data.part, user); return; } const w = this.w, b = w.crowd.all.get(user), by = b && !b.hide && dist(b.d, w.walk.d) < TOGETHER; if (!by || !data) return;
    if (kind === 'step' && data.q === this.s.on && this.state(data.q) && (this.s.q[data.q]?.i || 0) === data.i && !w.busy) { const def = this.step(); if (def && !['wake', 'gift', 'talk'].includes(def.kind)) { w.hud?.toast(`${w.name(user)} did it for both of you`); this.next(data.q, data.i, true); } }
    else if (kind === 'wake' && REGIONS.some(r => r.great === data.key) && !w.awake(data.key)) this.shared(data.key, user);
  }
  // A friend woke an instrument and I stood next to it.
  async shared(key, user) { const w = this.w, id = Object.keys(QUESTS).find(k => QUESTS[k].wakes === key), q = QUESTS[id]; this.s.awake[key] = Date.now(); w.hud?.toast(`You were there when ${w.name(user)} woke ${REGIONS.find(r => r.great === key).greatName}`); await this.show(key, { short: true }); this.apply(); if (q && !this.s.done[id]) { if (this.s.on === id) this.end(); for (const x of q.steps) if (x.kind === 'gift') await this.give(x.what, x); this.finish(id); } else this.save(); }
  /* ---- An instrument wakes ---- */
  async wake(key, def = {}) { const w = this.w; this.s.awake[key] = Date.now(); this.save(); w.net?.send('wake', { key }); await this.show(key, def); this.apply(); }
  async show(key, def = {}) {
    const w = this.w, p = w.places.all[key], q = w.map.places[key], r = REGIONS.find(x => x.great === key), d = new V3(...q.d), mark = p?.marks.beam, top = (def.high || (mark ? mark.h - q.h : 30)) * .8, wide = def.wide || Math.max(34, top * 1.5); let t = 0, k = 0, gone = false; const m = w.walk, from = toward(d, m.d); w.act(null); if (w.seat) w.stand(); w.take(this); w.still = true; w.hud?.quest(null); w.hud?.film?.(true);
    const up = new V3().copy(d), at = new V3(), to = new V3(), side = new V3().crossVectors(d, from); w.view.lend((cam, dt) => { t += dt; k = gone ? Math.min(1, k + dt / 8.5) : 0; const s = step3(0, 1, k), a = t * .11 + s * 1.1, c = Math.cos(a), n = Math.sin(a), far = wide * (1 + s * 1.7); at.copy(d).multiplyScalar(R + q.h + top * .45 + 4 + s * (120 + top)).addScaledVector(from, c * far).addScaledVector(side, n * far); const g = w.e.terrain.height(_b.copy(at).normalize()) + R + 3; if (at.length() < g) at.setLength(g); toDrawn(at, cam.position); to.copy(d).multiplyScalar(R + q.h + top * (1 - s) - s * 30).addScaledVector(from, -c * s * 130).addScaledVector(side, -n * s * 130); toDrawn(to, to); up.copy(d); _m.lookAt(cam.position, to, up); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = 50 + s * 12; }, 1.6);
    const beam = mark ? new V3().copy(mark.d).multiplyScalar(R + mark.h) : new V3().copy(d).multiplyScalar(R + q.h + top), wait = s => new Promise(ok => setTimeout(ok, s * 1000)); w.sound.play('wake-in', { key, at: beam }); p?.code?.wake?.(); for (let i = 0; i < (def.short ? 3 : 7) && w.alive; i++) { w.fx.notes(beam, 5 + i * 2, r.accent); w.fx.burst(beam, 14 + i * 6, [r.accent, '#fff5e1', r.tones[2]], 4 + i, 1.6); w.view.shake(.12 + i * .05); await wait(.62); }
    if (!w.alive) return; w.sound.play('wake', { key, at: beam }); w.view.shake(.8); w.fx.burst(beam, 160, [r.accent, '#fff5e1', '#ffd98a', r.tones[0]], 16, 2.6, 'spark'); w.fx.notes(beam, 60, r.accent); gone = true; w.wakes(key); await wait(1.4); w.hud?.banner({ kind: 'wake', title: `${r.greatName} is awake`, text: `${r.name} has its colour back`, colour: r.accent, long: 6 }); await wait(def.short ? 5 : 7.6); w.still = false; w.hud?.film?.(false); w.view.give(); w.free(this); await wait(1.2);
  }
  tell() { return true; }
  leave() {}
  /* ---- A gift: held up into the light ---- */
  async give(what, def = {}) {
    const w = this.w, g = GIFTS[what] || { name: what, text: '' }, m = w.walk; this.s.gear[what] ||= Date.now(); this.save(); this.apply(); if (g.wear) w.say('own', g.wear); if (!w.alive) return; if (w.seat) w.stand(); w.act(null); w.take(this); const o = g.show ? g.show(w) : made(g.prop || 'gift'), p = new V3(); w.e.scene.add(o); w.me.do('receive'); let t = 0; const l = new V3().crossVectors(m.d, m.f);
    w.view.lend((cam, dt) => { t += dt; p.copy(m.d).multiplyScalar(R + m.y + (w.me.person.height || 1.5) + .42 + Math.sin(t * 1.7) * .03); o.position.copy(p).addScaledVector(m.f, .1); _m.makeBasis(l, m.d, m.f); o.quaternion.setFromRotationMatrix(_m).multiply(_q.setFromAxisAngle(_y, t * .9)); o.scale.setScalar((g.size || 1) * step3(0, .35, t)); if (Math.random() < dt * 14) w.fx.put('spark', p, _b.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(1.4), .05, .9, '#ffd98a', 1.4); const a = Math.sin(t * .3) * .25; toDrawn(_a.copy(m.d).multiplyScalar(R + m.y + 1.5).addScaledVector(m.f, 2.9 * Math.cos(a)).addScaledVector(l, 2.9 * Math.sin(a)), cam.position); _m.lookAt(cam.position, toDrawn(_b.copy(m.d).multiplyScalar(R + m.y + 1.32), new V3()), m.d); cam.quaternion.setFromRotationMatrix(_m); cam.fovWant = 44; }, .8);
    w.sound.play('gift', { at: w.me.head }); await new Promise(r => setTimeout(r, 700)); await w.hud?.gift?.({ title: g.name, text: typeof g.text === 'function' ? g.text(w) : g.text, what }); away(o); w.me.do(null); w.view.give(); w.free(this); w.say('gift', { what, g });
  }
  /* ---- What can be done here: the step, then what others have to tell, then a chat ---- */
  ask(w) {
    if (this.talk.who) return null; const l = this.live, a = l?.ask?.(); if (a) return { rank: 7, ...a }; if (w.walk.mode !== 'walk' && w.walk.mode !== 'ride') return null; const p = this.folk.near(w.walk.d, 2.5); if (!p?.body || w.gentle) return null; const at = { d: p.body.d, h: p.body.y + 1.5 };
    for (const id of this.list('open', 'new')) { if (id === this.s.on) continue; const def = this.step(id); if (def?.kind === 'talk' && def.who === p.key) return { key: 'q' + id, say: `Talk to ${p.name}`, at, rank: 6, news: true, do: async () => { const lines = typeof def.lines === 'function' ? def.lines(w, { story: this, keep: {} }) : def.lines, i = this.s.q[id]?.i || 0; if (await this.talk.with(p, lines)) { this.track(id); this.next(id, i); } } }; }
    return { key: 'chat' + p.key, say: `Talk to ${p.name}`, at, rank: 3.5, do: () => this.chat(p) };
  }
  async chat(p) { const s = this.s, lines = chat(this.w, this, p); if (await this.talk.with(p, lines)) { if (!s.met[p.key]) { s.met[p.key] = Date.now(); this.save(); this.w.say('met', p.key); } } }
  /* ---- Every picture ---- */
  frame(dt, w) {
    this.folk.frame(dt, w); this.talk.frame(); tick(w.time, w.music.kick); const l = this.live; l?.frame?.(dt); if (this.live !== l) return;
    const s = l && !l.noBeacon ? l.at?.() : null, k = s ? dist(s.d, w.walk.d) : 0; this.sign.visible = !!s && k > 1.2 && !w.busy; if (this.sign.visible) this.sign.at(s); if ((this.wait -= dt) > 0) return; this.wait = .4;
    // Over the heads of those who have something to tell: a golden note.
    const news = new Set(); for (const id of this.list('open', 'new')) { const def = this.step(id); if (def?.kind === 'talk') news.add(def.who); } for (const p of Object.values(this.folk.all)) { const on = news.has(p.key) && p.body, o = this.signs.get(p.key); if (on && !o) { const n = made('note'); n.scale.setScalar(.6); w.e.scene.add(n); this.signs.set(p.key, n); } else if (!on && o) { away(o); this.signs.delete(p.key); } }
    for (const [k2, o] of this.signs) { const b = this.folk.all[k2].body; if (b) o.userData.b = b; }
    this.float();
  }
  float() { if (this.floats) return; this.floats = true; const w = this.w; w.e.each.add({ frame: () => { for (const o of this.signs.values()) { const b = o.userData.b; if (!b) continue; o.position.copy(b.d).multiplyScalar(R + b.y + (b.person.height || 1.5) + .34 + Math.sin(w.time * 2 + b.y) * .04 + w.music.kick * .05); _m.makeBasis(_a.crossVectors(b.d, b.f), b.d, b.f); o.quaternion.setFromRotationMatrix(_m).multiply(_q.setFromAxisAngle(_y, w.time * 1.1)); o.visible = this.talk.who?.body !== b; } } }); }
  shut() { this.off?.(); this.end(); this.save(); this.talk.dispose(); this.folk.dispose(); for (const o of this.signs.values()) away(o); away(this.sign); }
}
const _q = new T.Quaternion(), _y = new V3(0, 1, 0);
