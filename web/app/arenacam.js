/* Axdio — Splat Arena: the killcam (loaded by party.js before arena.js; arena.js does without it).
   Keeps the last few seconds of the fight: where everyone was, the paint in the air, who fired. When you are out in
   search and destroy it plays them back over the shoulder of whoever splatted you, slowing down for the shot that did it.
   The splat that wins a match (or a round of search and destroy) is played back for everyone: the final killcam. */
(() => {
'use strict';
if (window.AXArenaCam) return;
const { sin, cos, PI, min, max, abs, hypot, atan2, exp } = Math, TAU = PI * 2;
const wrap = a => { a %= TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; };
const KEEP = 6.5, EVERY = 1 / 30, SLOW = .32, SLOW_BEFORE = .38, SLOW_AFTER = .28, AFTER = .55, NEED = .8;
const FIELDS = ['x', 'y', 'z', 'yaw', 'pitch', 'vx', 'vz', 'alive', 'down', 'air', 'crouch', 'slide', 'w', 'load', 'aim', 'busy', 'big', 'z0', 'team', 'life', 'look', 'name', 'kind', 'up', 'hp', 'max', 'id', 'bot'];
const MOVES = ['x', 'y', 'z', 'vx', 'vz'];

class Cam {
  // a: the arena (AX.Arena); o: { snd, label(ko) → [title, line] }.
  constructor(a, o) {
    this.a = a; this.o = o; this.tape = []; this.shots = []; this.kos = []; this.last = -9; this.run = null; this.wait = null; this.on = true;
    const e = this.el = document.createElement('div'); e.className = 'ar-kc'; e.hidden = true;
    e.innerHTML = '<i class="bar top"></i><i class="bar bot"></i><div class="ar-kc-tag"><b></b><span></span></div><div class="ar-kc-run"><u></u></div><button type="button" class="ar-kc-skip">Skip</button>';
    e.querySelector('button').addEventListener('click', ev => { ev.stopPropagation(); this.skip(); });
    a.el.appendChild(e);
  }
  // Every frame of a fight: what everyone looks like right now, at most 30 times a second.
  rec(f, now) {
    const t = now / 1000, st = f.st; if (!st || st.mode === 'zombies' || (st.phase !== 'live' && st.phase !== 'between' && st.phase !== 'over')) return; if (t - this.last < EVERY) return; this.last = t;
    const e = []; for (const x of f.ents.values()) { if (!x.life || x.z0) continue; const r = {}; for (const k of FIELDS) r[k] = x[k]; e.push(r); }
    const s = []; for (const x of f.shots.list) { if (s.length >= 90) break; s.push({ by: x.by, w: x.w, x: x.x, y: x.y, z: x.z, vx: x.vx, vy: x.vy, vz: x.vz, far: x.far, age: x.age }); }
    this.tape.push({ t, e, s }); while (this.tape.length && this.tape[0].t < t - KEEP) this.tape.shift();
    while (this.shots.length && this.shots[0].t < t - KEEP) this.shots.shift(); while (this.kos.length && this.kos[0].t < t - KEEP) this.kos.shift();
  }
  shot(x) { this.shots.push({ t: performance.now() / 1000, w: x.w, by: x.by, o: x.o }); }
  // Someone was splatted. Out in search and destroy: your own killcam starts in a moment.
  ko(x, f, me) {
    const t = performance.now() / 1000, by = f.ents.get(x.by), e = f.ents.get(x.id); if (!by || !e || by.z0 || e.z0 || x.by === x.id || f.st.mode === 'zombies') return;
    const k = { t, id: x.id, by: x.by, w: x.w, head: !!x.head }; this.kos.push(k);
    if (x.id === me && f.st.mode === 'snd' && this.on) this.wait = { at: t + .95, k, back: 3.2, final: false };
  }
  // The match or the round is over. If a splat ended it, play it back for everyone.
  final(f) {
    if (!this.on || f.st.mode === 'zombies') return false; const t = performance.now() / 1000, k = this.kos[this.kos.length - 1]; if (!k || t - k.t > 2.5) return false;
    this.stop(); this.wait = { at: t + .55, k, back: f.st.mode === 'snd' ? 1.8 : 3, final: true }; this.a.el.classList.add('kc'); return true;
  }
  live() { return !!this.run; }
  pending() { return !!this.wait || !!this.run; }
  // Called each frame by the arena: { ents, shots, dt } while playing back, otherwise null.
  play(dt, now) {
    const t = now / 1000, a = this.a, f = a.fight;
    if (this.wait && t >= this.wait.at) { const w = this.wait; this.wait = null; if (!this.begin(w, t)) this.stop(true); }
    const r = this.run; if (!r) return null; const st = f && f.st;
    // The final one may run on into the countdown (slow phones fall behind the server's clock), not into the next round.
    if (!st || st.phase === 'lobby' || (st.phase === 'count' && !r.final) || (st.phase === 'live' && r.ph !== 'live') || (!r.final && f.mine && f.mine.alive)) { this.stop(); return null; }
    // Slow round the shot that did it.
    const k = r.k, slow = r.rt > k.t - SLOW_BEFORE && r.rt < k.t + SLOW_AFTER, rate = slow ? SLOW : 1, step = min(dt, .1) * rate; r.rt += step;
    if (r.rt >= r.end || r.rt > this.tape[this.tape.length - 1].t) { this.stop(); return null; }
    const out = this.at(r.rt); if (!out) { this.stop(); return null; }
    // What was fired between the last frame and this one: the shooter's own gun sounds close, like it did for them.
    for (const s of this.shots) if (s.t > r.prev && s.t <= r.rt) { const q = a.folk.get(s.by); if (q) { q.kick = 1; q.flash = .05; } const e = out.ents.get(s.by); this.o.snd.gun(s.w, s.by === k.by ? null : (e ? { x: e.x, y: e.y, z: e.z } : null), s.by); }
    if (!r.hit && r.rt >= k.t) { r.hit = true; const q = a.folk.get(k.id), v = out.ents.get(k.id); if (q && v) { q.e = v; a.puff(q, k.by); } if (this.o.buzz) this.o.buzz(30); }
    if (r.hit) { const v = out.ents.get(k.id); if (v) v.alive = false; }
    r.prev = r.rt; const p = (r.rt - r.start) / (r.end - r.start); if (abs(p - r.shown) > .004) { r.shown = p; this.bar.style.transform = `scaleX(${max(0, min(1, p)).toFixed(3)})`; }
    out.dt = step; this.now = out; return out;
  }
  begin(w, t) {
    const k = w.k; if (!this.tape.length || this.tape[0].t > k.t - NEED || !this.tape.some(x => x.t >= k.t)) return false; const a = this.a, f = a.fight, by = f.ents.get(k.by), e = f.ents.get(k.id); if (!by || !e) return false;
    const start = max(this.tape[0].t, k.t - w.back), end = k.t + AFTER;
    this.run = { k, final: w.final, ph: f.st.phase, start, end, rt: start, prev: start, hit: false, shown: -1, pos: null, ents: new Map() };
    const [title, line] = this.o.label(k, w.final); const el = this.el; el.querySelector('.ar-kc-tag b').textContent = title; el.querySelector('.ar-kc-tag span').innerHTML = line; this.bar = el.querySelector('.ar-kc-run u'); this.bar.style.transform = 'scaleX(0)';
    el.classList.toggle('touch', !!a.touch); el.hidden = false; a.el.classList.add('kc'); el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    for (const q of a.folk.values()) q.born = 1; return true;
  }
  // Everyone as they were at time t, between the two kept moments round it.
  at(t) {
    const T = this.tape; let i = T.length - 1; while (i > 0 && T[i].t > t) i--; const A = T[i], B = T[i + 1] || A, u = B === A ? 0 : min(1, max(0, (t - A.t) / (B.t - A.t))), ents = this.run.ents, seen = new Set();
    const nb = new Map(); for (const x of B.e) nb.set(x.id, x);
    for (const x of A.e) {
      let v = ents.get(x.id); if (!v) ents.set(x.id, v = {}); Object.assign(v, x); const y = nb.get(x.id); seen.add(x.id);
      if (y && y.life === x.life && y.alive === x.alive) { for (const k of MOVES) v[k] = x[k] + (y[k] - x[k]) * u; v.yaw = x.yaw + wrap(y.yaw - x.yaw) * u; v.pitch = x.pitch + (y.pitch - x.pitch) * u; }
    }
    for (const id of [...ents.keys()]) if (!seen.has(id)) ents.delete(id);
    const d = t - A.t, shots = A.s.map(s => ({ ...s, x: s.x + s.vx * d, y: s.y + s.vy * d, z: s.z + s.vz * d, far: s.far + hypot(s.vx, s.vy, s.vz) * d, age: s.age + d }));
    return { ents, shots };
  }
  // Over the shoulder of whoever did it, looking where they looked.
  look(cam, dt) {
    const r = this.run, out = this.now, a = this.a, f = a.fight; if (!r || !out) return; const e = out.ents.get(r.k.by); if (!e) return;
    const yaw = e.yaw, pitch = e.pitch || 0, big = e.big || 1, eye = (e.slide > 0 ? .62 : e.crouch ? .78 : 1.5) * big, x = e.x, y = e.y + eye + .18, z = e.z;
    const back = -1, fx = sin(yaw), fz = cos(yaw), rx = -cos(yaw), rz = sin(yaw);
    const dx = fx * back * .93 + rx * .32, dy = .28, dz = fz * back * .93 + rz * .32, l = hypot(dx, dy, dz), far = 2.1 * big, place = f.place;
    const hit = place.ray ? place.ray(x, y, z, dx / l, dy / l, dz / l, far) : far, go = max(.35, (typeof hit === 'number' ? hit : far) - .2);
    const px = x + dx / l * go, py = y + dy / l * go, pz = z + dz / l * go;
    if (!r.pos) r.pos = { x: px, y: py, z: pz }; else { const k = 1 - exp(-dt * 14); r.pos.x += (px - r.pos.x) * k; r.pos.y += (py - r.pos.y) * k; r.pos.z += (pz - r.pos.z) * k; }
    cam.position.set(r.pos.x, r.pos.y, r.pos.z); cam.up.set(0, 1, 0);
    const cp = cos(pitch); cam.lookAt(x + fx * cp * 30, y + sin(pitch) * 30, z + fz * cp * 30);
    const k = r.k, close = r.rt > k.t - SLOW_BEFORE && r.rt < k.t + SLOW_AFTER + .2, want = close && !this.o.calm() ? 52 : 64; cam.fov += (want - cam.fov) * (1 - exp(-dt * 7)); cam.updateProjectionMatrix();
  }
  skip() { if (this.run || this.wait) this.stop(); }
  stop(any) {
    const was = !!this.run || !!any || (this.a.el && this.a.el.classList.contains('kc')); this.run = null; this.wait = null; this.now = null; if (!was) return; const a = this.a; this.el.hidden = true; this.el.classList.remove('in'); if (a.el) a.el.classList.remove('kc');
    // We were drawn too while it played; we aren't any more.
    const me = this.o.me(), q = a.folk.get(me); if (q) { a.folk.delete(me); a.drop(q); }
    if (a.menus) { a.menuK = ''; a.menus(); }
  }
  forget() { this.stop(); this.tape = []; this.shots = []; this.kos = []; }
  drop() { this.stop(); this.el.remove(); }
}

const css = `
.ar-kc { position: absolute; inset: 0; pointer-events: none; z-index: 6; }
.ar-kc .bar { position: absolute; left: 0; right: 0; height: 8vh; background: #0b0710; transform: scaleY(1); }
.ar-kc .bar.top { top: 0; transform-origin: top; } .ar-kc .bar.bot { bottom: 0; transform-origin: bottom; }
.ar-kc.in .bar { animation: ar-kc-bar .35s cubic-bezier(.2,.8,.2,1) both; }
@keyframes ar-kc-bar { from { transform: scaleY(0); } }
.ar-kc-tag { position: absolute; top: calc(8vh + 14px); left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 5px; text-align: center; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.5); }
.ar-kc-tag > b { font: 800 15px/1 system-ui, sans-serif; letter-spacing: .16em; text-transform: uppercase; padding: 7px 14px 6px; border-radius: 999px; background: linear-gradient(90deg, #ff4f8a, #ff9a3d); box-shadow: 0 4px 16px rgba(255,79,138,.45); text-shadow: none; }
.ar-kc-tag span { font: 600 15px/1.3 system-ui, sans-serif; } .ar-kc-tag span em { font-style: normal; opacity: .8; }
.ar-kc.in .ar-kc-tag { animation: ar-kc-tag .45s .1s cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes ar-kc-tag { from { opacity: 0; transform: translateX(-50%) scale(.8); } }
.ar-kc-run { position: absolute; left: 50%; bottom: calc(8vh + 16px); width: min(320px, 60vw); height: 4px; margin-left: min(-160px, -30vw); border-radius: 4px; background: rgba(255,255,255,.25); overflow: hidden; }
.ar-kc-run u { position: absolute; inset: 0; background: #fff; transform-origin: left; transform: scaleX(0); }
.ar-kc-skip { position: absolute; right: 18px; bottom: calc(8vh + 8px); pointer-events: auto; font: 600 14px system-ui, sans-serif; color: #fff; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.35); border-radius: 999px; padding: 7px 16px; cursor: pointer; }
.ar-kc-skip:hover, .ar-kc-skip:focus-visible { background: rgba(255,255,255,.3); }
.ar-kc:not(.touch) .ar-kc-skip::after { content: 'Space'; margin-left: 8px; font-size: 11px; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.22); }
.ar.kc :is(.ar-menu, .ar-cross, .ar-keys, .ar-ask, .ar-ban, .ar-hurt, .ar-radar, .ar-life, .ar-gun, .ar-wait, .ar-hit, .ar-dirs, .ar-scope, .ar-grab, .ar-rush, .ar-board, .ar-song, .ar-top) { visibility: hidden; }
@media (max-width: 760px) { .ar-kc .bar { height: 6vh; } .ar-kc-tag { top: calc(6vh + 10px); } .ar-kc-tag > b { font-size: 13px; } .ar-kc-tag span { font-size: 13px; } .ar-kc-run { bottom: calc(6vh + 12px); } .ar-kc-skip { bottom: calc(6vh + 4px); right: 12px; } }
@media (prefers-reduced-motion: reduce) { .ar-kc.in .bar, .ar-kc.in .ar-kc-tag { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));

window.AXArenaCam = { make: (a, o) => new Cam(a, o) };
})();
