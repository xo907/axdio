/* Axdio — The planet: what one hears besides the music. The music is always first: this has an audio context of its own (its own
   thread, so the music can't stutter), stays under the music's loudness, and takes its notes from the song (play/music.js).
     sound.play(name, { at, vol, step, grid ... })    something happens (names: play/sound/kit.js; others do nothing). at: a real
                                                      place, copied; grid: may wait for the next eighth
     const l = sound.loop(name, { at, vol, hz })      goes on: l.set({ vol, rate, hz, at }), l.stop(). Costs nothing while too far away
     sound.ui(name)                                   the screen: buttons, panels
     sound.level('planet' | 'people' | 'games', v)    loudness, 0 to 1 (ui/prefs.js); duck(k): everything but the screen steps back
     sound.add(part)                                  something with frame(dt, sound), and shut() if need be, that listens to the world (beds, instruments)
     sound.ready(name, o)                             will be heard soon: whatever it needs is made now; wakes(key): all of an instrument's great moment
   at may also be a direction only (a place's or a mark's d): then it sounds at the height of that. 24 strips (dull, loud, left or right, how much of it echoes) are used again and again; when all are busy the least
   important one gives way. */
import * as T from '/web/app/planet/lib/three.js';
import { R } from '/web/app/planet/core/math.js';
import { toDrawn, toReal } from '/web/app/planet/core/warp.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
import { Bank } from '/web/app/planet/play/sound/bank.js';
import { KIT, LOOPS, UI, FIRST } from '/web/app/planet/play/sound/kit.js';
import { Voices } from '/web/app/planet/play/sound/voice.js';
import { Moves } from '/web/app/planet/play/sound/moves.js';
import { Moments } from '/web/app/planet/play/sound/moments.js';
import { Water } from '/web/app/planet/play/sound/water.js';
import { Desk } from '/web/app/planet/play/sound/desk.js';
const V3 = T.Vector3, { abs, exp, max, min, pow, random } = Math, MANY = 24, NONE = { set() {}, stop() {} }, _q = new V3(), _r = new V3();
const GESTURES = ['pointerup', 'touchend', 'keydown', 'click'];
// One sound that happens: all it's made of goes through one strip.
class Cue {
  // like: another cue whose time this one shares, so that both stay together.
  constructor(s, def, o, like) { this.s = s; this.def = def; this.vol = (def.vol ?? 1) * (o.vol ?? 1); this.rate = def.tuned ? 1 : o.rate || 1; this.at = o.at ? new V3().copy(o.at) : null; this.time = like?.time || { t: s.ctx.currentTime + (o.grid || def.grid ? s.w.music.grid?.() || 0 : 0), late: 0 }; this.strip = null; this.gone = false; }
  /* id: which sound; hz: how high, or rate: how fast; vol; wait: seconds; loose: how much faster or slower by chance; s: only so
     long; up: seconds until it's there; late: it still makes sense after so many ms of loading. What comes late moves all that
     follows by as much: a tune starts late as a whole, its notes never fall on each other. */
  hit(id, { hz = 0, rate = 1, vol = 1, wait = 0, loose = 0, s = 0, up = 0, late = this.def.late || 220, take = -1 } = {}) {
    const B = this.s.bank; B.ask(late < 500 ? B.best(id, hz) : B.name(id, hz), g => {
      const ctx = this.s.ctx, T = this.time; if (!ctx) return; const over = ctx.currentTime - T.t - wait; if (over > .03) { if (T.late + over > late / 1000) return; T.late += over; T.t += over; }
      const k = g.takes[take < 0 ? this.s.other(id, g.takes.length) : take % g.takes.length], r = (hz && g.hz ? hz / g.hz : rate) * this.rate * (1 + (random() * 2 - 1) * loose), at = max(ctx.currentTime, T.t + wait), long = min(k.long / r, s || 99), st = this.strip = this.strip?.cue === this ? this.strip : this.gone ? null : this.s.strip(this, at + long); if (!st) return;
      const b = ctx.createBufferSource(), v = ctx.createGain(), out = min(.35, long * .3), x = g.loop && up ? random() * max(0, k.long - long * r) : 0; b.buffer = k.b; b.playbackRate.value = r; v.gain.value = up ? 0 : vol; if (up || s) { v.gain.setValueAtTime(up ? 0 : vol, at); if (up) v.gain.linearRampToValueAtTime(vol, at + min(up, long * .6)); if (s) { v.gain.setValueAtTime(vol, at + long - out); v.gain.linearRampToValueAtTime(0, at + long); } } b.connect(v); v.connect(st.dull); b.start(at, k.from + x, long * r); st.runs.push(b); st.until = max(st.until, at + long);
      b.onended = () => { v.disconnect(); const i = st.runs.indexOf(b); if (i >= 0) st.runs.splice(i, 1); };
    }, true);
    return this;
  }
  // A syllable: loudness and pitch are the whole of it.
  say(id, rate, vol, wait = 0) { return this.hit(id, { rate, vol, wait }); }
  fade(s) { const st = this.strip; if (st?.cue !== this) return; const t = this.s.ctx.currentTime; st.loud.gain.cancelScheduledValues(t); st.loud.gain.setTargetAtTime(0, t, s / 2); this.vol = 0; this.gone = true; st.until = t + s * 3; for (const b of st.runs) try { b.stop(st.until); } catch { /* over already */ } }
}
class Loop {
  constructor(s, def, o) { this.s = s; this.def = def; this.vol = 0; this.rate = 1; this.hz = 0; this.at = null; this.strip = null; this.b = null; this.gone = false; this.quiet = 0; this.set(o); }
  set({ vol, rate, hz, at } = {}) { if (vol !== undefined) this.vol = vol; if (rate !== undefined) this.rate = rate; if (hz !== undefined) this.hz = hz; if (at) (this.at ||= new V3()).copy(this.s.real(at)); return this; }
  stop() { this.gone = true; }
  get loud() { return this.gone ? 0 : this.vol * (this.def.vol ?? 1) * this.s.reach(this.at, this.def); }
  frame(dt) {
    const g = this.loud, s = this.s, st = this.strip; if (st && st.cue !== this) { this.strip = this.b = null; return; }
    if (!st) { if (g < .003 || this.asked) return; this.asked = true; s.bank.ask(this.def.id, x => { this.asked = false; if (this.gone || !s.ctx) return; const q = this.strip = s.strip(this, Infinity); if (!q) return; const k = x.takes[0], b = this.b = s.ctx.createBufferSource(); b.buffer = k.b; b.loop = true; this.base = x.hz; b.playbackRate.value = this.was = this.pace; b.connect(q.dull); b.start(0, random() * k.long); q.runs.push(b); q.loud.gain.value = 0; }, true); return; }
    this.quiet = g < .002 ? this.quiet + dt : 0; if (this.quiet > 1.2) { s.free(st); this.strip = this.b = null; return; } const r = this.pace; if (abs(r - this.was) > .002) { this.was = r; this.b.playbackRate.setTargetAtTime(r, s.ctx.currentTime, .07); }
  }
  get pace() { return this.hz && this.base ? this.hz / this.base : this.rate; }
}
export class Sound {
  constructor(w) {
    this.w = w; this.ctx = null; this.strips = []; this.loops = new Set(); this.parts = []; this.ear = new V3(); this.right = new V3(); this.ahead = new V3(); this.ducked = 1; this.turn = 0; this.lasts = {}; this.tick = 0; this.under = false; this.own = this.song = this.was = 1; this.add(new Moves(this)); this.add(new Water(this)); this.add(new Moments(this));
    this.add(this.voices = new Voices(this)); this.carry(); this.unpref = prefs.on(k => { if (k in this.buses) this.mix(); }); this.wake = () => this.open(); this.hide = () => { if (!this.ctx) return; if (document.hidden) this.ctx.suspend(); else this.ctx.resume(); };
    for (const g of GESTURES) addEventListener(g, this.wake, { capture: true, passive: true }); document.addEventListener('visibilitychange', this.hide); if (navigator.userActivation?.hasBeenActive) this.open();
  }
  buses = { planet: null, people: null, games: null, screen: null };
  // How loud the old planet was set, once. It wrote its three numbers down by itself, all alike: only somebody who moved one of them (or had it silent) meant them.
  carry() { if (prefs.get('carried')) return; prefs.set('carried', 1); try { const v = JSON.parse(localStorage.getItem('axdio_planet_vol')), l = ['planet', 'game', 'guns'].map(k => v[k]); if (l.every(x => x === l[0]) && l[0] > 0) return; for (const [k, x] of [['planet', l[0]], ['games', l[1]], ['people', l.some(x => x) ? NaN : 0]]) if (x >= 0 && x <= 1) prefs.set(k, x); } catch { /* never set */ } }
  // With the first touch or key: browsers don't let anything sound before.
  open() {
    if (this.shut) return; if (this.ctx) { if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().then(() => this.heard(), () => {}); else this.heard(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; let c; try { c = this.ctx = new C({ latencyHint: 'interactive' }); } catch { return; }
    const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; }, out = this.end = c.createDynamicsCompressor(); out.threshold.value = -14; out.knee.value = 10; out.ratio.value = 12; out.attack.value = .003; out.release.value = .22; out.connect(c.destination); this.main = gain(0, out); const deep = this.deep = c.createBiquadFilter(); deep.type = 'lowpass'; deep.frequency.value = 20000; deep.Q.value = .5; deep.connect(this.main);
    for (const k in this.buses) this.buses[k] = gain(0, k === 'screen' ? this.main : deep); this.room = c.createConvolver(); this.room.normalize = true; const back = gain(.9, deep); this.room.connect(back);
    for (let i = 0; i < MANY; i++) { const dull = c.createBiquadFilter(), loud = c.createGain(), side = c.createStereoPanner(), send = c.createGain(); dull.type = 'lowpass'; dull.Q.value = .4; dull.connect(loud); loud.connect(side); side.connect(send); send.connect(this.room); send.gain.value = 0; this.strips.push({ dull, loud, side, send, runs: [], cue: null, until: 0, bus: '', weight: 0 }); }
    this.bank = new Bank(c); this.bank.ask(`room@${c.sampleRate}`, g => { this.room.buffer = g.takes[0].b; }); for (const n of FIRST) this.bank.ask(n); this.mix(); if (c.state !== 'running') c.resume().then(() => this.heard(), () => {}); else this.heard();
  }
  heard() { if (this.ctx?.state !== 'running') return; for (const g of GESTURES) if (g !== 'pointerup') removeEventListener(g, this.wake, { capture: true }); }   // one stays: phones stop it now and then (a call)
  // The planet goes down with the music, a little less far (3 dB at a quarter): steps never stand out of a quiet song.
  // And a song that's quiet itself (a lullaby after a dance) takes the planet down with it, by 8 dB at most.
  mix() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const k in this.buses) { const v = prefs.get(k === 'screen' ? 'planet' : k); this.buses[k].gain.setTargetAtTime(v * v * (k === 'screen' ? 1.8 : 1.4 * this.ducked), t, .12); } const A = this.w.ax || {}, v = A.mutedNow?.() ? 0 : A.volNow ? A.volNow() : 1; this.own = v; const M = this.w.music, song = v > 0 && M.on && M.loud ? min(1, max(.4, (M.loud / v / .13) ** .5)) : 1; if (abs(song - this.song) > .04) this.song = song; this.main.gain.setTargetAtTime(pow(min(1, max(0, v)), .8) * this.song, t, v === this.was ? .8 : .15); this.was = v; }
  level(k, v) { if (v === undefined) return prefs.get(k); prefs.set(k, min(1, max(0, v))); }
  duck(k = 1) { this.ducked = k; this.mix(); }
  add(part) { this.parts.push(part); return part; }
  // Another take than the last time.
  other(id, n) { if (n < 2) return 0; let i = random() * (n - 1) | 0; if (i >= (this.lasts[id] ?? n)) i++; return this.lasts[id] = i; }
  since(name, ms) { return performance.now() - (this.lasts['.' + name] ?? -1e9) < ms; }
  /* ---- Where it is ---- */
  // What's only a direction becomes a place: as high as what it was taken from, as I am when it's here, else on the ground.
  real(at) {
    if (at.lengthSq() > 4) return at; const w = this.w, m = w.walk; let h = null; if (m?.d === at || w.me?.d === at) h = m.y; else for (const p of Object.values(w.places?.all || {})) { if (p.d === at) h = p.h; else { for (const k in p.marks) if (p.marks[k].d === at) h = p.marks[k].h; if (h === null) for (const l of [p.spots, p.seats]) for (const s of l || []) if (s.d === at) h = s.h; } if (h !== null) break; }
    _r.copy(at).normalize(); if (h === null) h = m && m.d.distanceTo(_r) * R < 9 ? m.y + 1 : max(w.e.terrain.height(_r), w.water?.(_r) ?? 0) + 1; return _r.multiplyScalar(R + h);
  }
  // How much of something at a real place gets here: whole within `near` metres, then less and less, nothing beyond `far`.
  reach(at, d) { if (!at) return 1; const n = d.near || 3, far = d.far || n * 26, r = at.distanceTo(this.ear); return r <= n ? 1 : r >= far ? 0 : pow(n / r, 1.15) * (1 - ((r - n) / (far - n)) ** 2); }
  set(st, first) {
    const c = st.cue, d = c.def, t = this.ctx.currentTime, at = c.at; let side = 0, dull = 20000; if (at) { const r = at.distanceTo(this.ear), e = this.w.e.camera; toDrawn(at, _q).sub(e.position); const l = _q.length() || 1; side = _q.dot(this.right) / l * .85 * min(1, r / 4); dull = max(600, 19000 * exp(-r / (60 + (d.near || 3) * 5))) * (_q.dot(this.ahead) < 0 ? .7 : 1); }
    const loud = c instanceof Loop ? c.loud : c.vol * this.reach(at, d); st.weight = loud * (d.keep || 1); if (first) { for (const [p, v] of [[st.dull.frequency, dull], [st.loud.gain, loud], [st.side.pan, side]]) { p.cancelScheduledValues(t); p.setValueAtTime(v, t); } return; }
    st.dull.frequency.setTargetAtTime(dull, t, .08); st.loud.gain.setTargetAtTime(loud, t, d.slow || .08); st.side.pan.setTargetAtTime(side, t, .08);
  }
  // A strip for a cue: a free one, or that of something less important.
  strip(cue, until) {
    const t = this.ctx.currentTime, d = cue.def, mine = (cue instanceof Loop ? cue.loud : cue.vol * this.reach(cue.at, d)) * (d.keep || 1); if (mine < .002) return null; let st = null, least = mine; for (const s of this.strips) { if (!s.cue || s.until < t - .02) { st = s; break; } if (s.weight < least) { least = s.weight; st = s; } } if (!st) return null; if (st.cue && st.until >= t && !(st.cue instanceof Loop)) st.cue.gone = true; this.free(st);
    st.cue = cue; st.until = until; const bus = d.bus || 'planet'; if (st.bus !== bus) { if (st.bus) st.side.disconnect(this.buses[st.bus]); st.side.connect(this.buses[bus]); st.bus = bus; } st.send.gain.value = d.send ?? .12; this.set(st, true); return st;
  }
  free(st) { for (const b of st.runs) try { b.stop(); } catch { /* over already */ } st.runs.length = 0; st.cue = null; st.until = 0; st.weight = 0; }
  /* ---- What the game says ---- */
  get live() { return !!this.bank && this.ctx.state === 'running' && this.own > 0; }
  play(name, o = {}) { if (!this.live) return; if (o.at && o.at.lengthSq() < 4) o = { ...o, at: this.real(o.at) }; if (name === 'voice') { this.voices.play(o); return; } const d = KIT[name]; if (!d || (o.at && this.reach(o.at, d) * (o.vol ?? 1) < .004)) return; if (d.rest && this.since(name, d.rest)) return; this.lasts['.' + name] = performance.now(); d.do(new Cue(this, d, o), o, this.w.music, this); }
  ui(name) { if (!this.live) return; const d = UI[name] || UI.press; d.do(new Cue(this, d, {}), {}, this.w.music, this); }
  loop(name, o = {}) { const d = LOOPS[name]; if (!d) return NONE; const l = new Loop(this, d, o); this.loops.add(l); return l; }
  // Runs through a recipe without a sound: only what it needs is asked for.
  ready(name, o = {}, soon = false) { const d = KIT[name], B = this.bank; if (!d || !B) return; const dry = { hit: (id, { hz = 0 } = {}) => { B.ask(B.name(id, hz), null, soon); return dry; }, say: () => dry, fade() {} }; d.do(dry, o, this.w.music, { cue: () => dry, wakes() {}, below: () => 'grass', w: this.w }); }
  wakes(key) { this.ready('wake', { key }, true); this.ready('wake-in', { key }, true); }
  below() { const w = this.w; return w.me && w.ground ? w.ground(w.me) : 'grass'; }
  cue(def, o, like) { return new Cue(this, def, o, like); }
  frame(dt) {
    if (!this.desk && this.w.hud?.tool) this.desk = new Desk(this, this.w.hud); const e = this.w.e.camera, me = this.w.me; e.updateMatrixWorld?.(); const m = e.matrixWorld.elements; this.right.set(m[0], m[1], m[2]); this.ahead.set(-m[8], -m[9], -m[10]); if (this.w.view?.lent) toReal(e.position, this.ear); else if (me?.head) this.ear.copy(me.head); if (!this.live) { if (this.ctx?.state === 'running' && (this.tick += dt) > .5) { this.tick = 0; this.mix(); } return; }
    for (const p of this.parts) p.frame(dt, this); for (const l of this.loops) { if (l.gone && !l.strip) { this.loops.delete(l); continue; } l.frame(dt); }
    // A third of the strips in each frame is near enough: ears are slow.
    this.turn = (this.turn + 1) % 3; const t = this.ctx.currentTime; for (let i = this.turn; i < MANY; i += 3) { const s = this.strips[i]; if (!s.cue) continue; if (s.until < t - .05 && !s.runs.length) { s.cue = null; s.weight = 0; } else if (s.cue.at || s.until === Infinity) this.set(s, false); }
    const under = !!this.w.e.pool; if (under !== this.under) { this.under = under; this.deep.frequency.setTargetAtTime(under ? 520 : 20000, t, under ? .05 : .16); } if ((this.tick += dt) > .4) { this.tick = 0; const A = this.w.ax || {}, v = A.mutedNow?.() ? 0 : A.volNow ? A.volNow() : 1; if (v !== this.own || this.w.music.loud) this.mix(); }
  }
  dispose() { this.shut = true; this.desk?.shut(); this.w.music.dispose?.(); for (const p of this.parts) p.shut?.(); this.unpref(); for (const g of GESTURES) removeEventListener(g, this.wake, { capture: true }); document.removeEventListener('visibilitychange', this.hide); this.loops.clear(); this.bank?.shut(); this.bank = null; const c = this.ctx; this.ctx = null; c?.close().catch(() => {}); }
}
