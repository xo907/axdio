/* Axdio — Dancing to the beat on the party planet (loaded by party.js after stars.js, before planet.js).
   Dance while the music plays and a ring shows the beat: press E (or tap the ring) as it closes. Steps on the beat make
   a streak, and the streak shows: a glow at your feet, then sparkles, then a light from the sky, which everyone at the
   party sees (the server passes on how well, 1 to 3). Dancing near friends who are in the groove too, steps right on
   the beat count twice. The best streak is kept in this browser. The timing follows what the planet hears (world.js's
   Beat) and learns, step by step, how late this device and its owner hear it. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Groove) return;
const { REDUCED, haptic } = AX, { Beat, dist } = AX.World, { abs, min, max, round, floor, random, PI } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };
const BEST = 'axdio_planet_groove', STEPS = [8, 16, 32], PERFECT = 85, GOOD = 165, NEAR = 5;
const COLORS = ['#ffd166', '#ff8fd0', '#8ff0ff'], NAMES = ['In the groove', 'Shining', 'Star of the floor'];
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 880, 783.99];       // steps on the beat play a little tune
const tierOf = n => n >= STEPS[2] ? 3 : n >= STEPS[1] ? 2 : n >= STEPS[0] ? 1 : 0;

// A soft ring for the feet and a fading light, drawn once.
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
const ringTex = () => tex(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.52, 'rgba(255,255,255,.08)'); r.addColorStop(.74, 'rgba(255,255,255,1)'); r.addColorStop(.86, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });

const Groove = {
  open(pl) {
    this.pl = pl; this.n = 0; this.lastIdx = -99; this.tier = 0; this.offs = []; this.wordT = 0; this.was = false; this.beat = -1; this.top = 0;
    this.best = +store.get(BEST) || 0; this.parts = null; this.el = null;
  },
  shut() {
    if (this.el) this.el.remove(); this.el = null; this.pl = null; this.parts = null;
  },
  // Dancing, standing, while music plays.
  on() { const m = this.pl && this.pl.me; return !!m && typeof m.act === 'string' && m.act.startsWith('dance') && m.seat < 0 && Beat.level > .6; },
  ask(m) { return this.on() ? { groove: true, label: 'Step on the beat' } : null; },
  // For the server: how well one dances now.
  g() { return this.on() ? this.tier : 0; },
  // How much later than the planet's beat the music is heard here: the sound card's delay, and what this person's steps
  // showed (the middle of their last good steps, at most 120 ms either way).
  device() { const c = AX.FX && AX.FX.ctx; return c ? min(.35, (c.outputLatency || 0) + (c.baseLatency || 0)) : 0; },
  learnt() { const o = this.offs; return o.length >= 4 ? max(-120, min(120, o.reduce((a, x) => a + x, 0) / o.length)) : 0; },
  late() { return this.device() + this.learnt() / 1000; },
  // Where the beat is, as heard: whole numbers are beats.
  pos() { return Beat.n - this.late() / Beat.len; },

  /* ---- A step ---- */
  hit() {
    if (!this.on()) return; const p = this.pos(), idx = round(p); if (idx === this.lastIdx) return;
    const ms = (p - idx) * Beat.len * 1000, a = abs(ms), pl = this.pl, m = pl.me, w = pl.w, S = pl.Sound;
    this.lastIdx = idx;
    if (a > GOOD) { this.word(ms < 0 ? 'Early' : 'Late', 'miss'); if (this.n >= STEPS[0]) S.play(196, .35, .22, 'triangle', 150); this.drop(); return; }
    this.offs.push(ms + this.learnt()); if (this.offs.length > 12) this.offs.shift();
    const perfect = a <= PERFECT, friends = this.friends(), add = perfect && friends.length ? 2 : 1, before = tierOf(this.n);
    this.n += add; this.top = max(this.top, this.n);
    this.word(perfect ? (add > 1 ? 'Perfect ×2' : 'Perfect') : 'Good', perfect ? 'perfect' : 'good');
    S.play(NOTES[this.n % NOTES.length] * (perfect ? 1 : .5), .22, perfect ? .2 : .14, 'triangle');
    if (perfect && w && !REDUCED.matches) w.burst(m.av.group.position.clone().addScaledVector(m.d, .15), w.level > 1 ? 7 : 4, COLORS[max(0, this.tier - 1)], 1.6, .55, -1);
    const now = tierOf(this.n);
    if (now > before) {
      this.tier = now; S.chord([523.25, 659.25, 783.99, 1046.5].map(f => f * (1 + (now - 1) * .125)), .06, .45); haptic(25);
      this.word(NAMES[now - 1], 'big', 1600); pl.live(`${NAMES[now - 1]}: ${this.n} steps on the beat`); pl.poke();
    }
    if (this.n > this.best) this.best = max(this.best, +store.get(BEST) || 0);      // the planet book may have brought a better one from another device
    if (this.n > this.best && this.n >= STEPS[0]) { if (this.best >= STEPS[0] && !this.beatBest) { this.beatBest = true; this.word('New best!', 'big', 1400); } this.best = this.n; store.set(BEST, String(this.n)); }
  },
  // The streak ends.
  drop() { if (this.n >= STEPS[0]) this.pl.live(`Streak of ${this.n}`); const had = this.tier; this.n = 0; this.tier = 0; this.beatBest = false; if (had && this.pl) this.pl.poke(); },
  // Friends close by who are in the groove too.
  friends() { const m = this.pl.me, out = []; for (const p of this.pl.people.values()) if (!p.mine && p.g > 0 && typeof p.act === 'string' && p.act.startsWith('dance') && dist(p.d, m.d) < NEAR) out.push(p); return out; },
  word(t, k, long = 650) { const e = this.el && this.el.querySelector('.w'); if (!e) return; e.textContent = t; e.className = 'w ' + k; e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; this.wordT = performance.now() + long; },

  /* ---- On screen ---- */
  hud() {
    if (this.el || !this.pl || !this.pl.el) return this.el; const e = this.el = document.createElement('div'); e.className = 'pl-groove'; e.hidden = true;
    e.innerHTML = '<b class="w" aria-hidden="true"></b><button type="button" class="r" aria-label="Step on the beat (E)"><i></i><span>0</span></button><small aria-hidden="true"></small>';
    const b = e.querySelector('.r'); b.addEventListener('pointerdown', ev => { ev.preventDefault(); this.hit(); }); b.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); this.hit(); } });
    this.pl.el.appendChild(e); return e;
  },
  tick(dt, now) {
    const pl = this.pl; if (!pl || !pl.w || !pl.me) return; const on = this.on();
    if (on !== this.was) { this.was = on; const e = this.hud(); if (e) e.hidden = !on; pl.el.classList.toggle('grooving', on); if (!on) { this.drop(); this.lastIdx = -99; } else this.beatBest = false; }
    if (on) {
      const p = this.pos(), idx = round(p), e = this.el, f = ((p % 1) + 1) % 1;
      if (this.n && idx - this.lastIdx > 2) { this.word('Keep to the beat', 'miss', 900); this.drop(); }
      if (e) {
        const ring = e.firstChild.nextSibling.firstChild, k = REDUCED.matches ? 1 : 1 + (1 - f) * .85;
        ring.style.transform = `scale(${k.toFixed(3)})`; ring.style.opacity = REDUCED.matches ? (f < .15 || f > .92 ? 1 : .45) : (.35 + f * .65).toFixed(2);
        const c = this.tier ? COLORS[this.tier - 1] : '#fffaf0'; ring.style.borderColor = c;
        const num = e.querySelector('span'); if (num.textContent !== String(this.n)) num.textContent = this.n;
        const fr = this.friends(), cap = fr.length ? `Perfect ×2 with ${Party.nameOf(fr[0].user)}${fr.length > 1 ? ` +${fr.length - 1}` : ''}` : this.best ? `Best ${this.best}` : 'Press E as the ring closes';
        const sm = e.querySelector('small'); if (sm.textContent !== cap) sm.textContent = cap; e.style.setProperty('--gc', c);
        if (this.wordT && now > this.wordT) { this.wordT = 0; e.querySelector('.w').className = 'w'; }
      }
    }
    this.auras(dt, now);
  },
  // The glow, the sparkles and the light, for everyone in the groove.
  build() {
    const w = this.pl.w, rt = ringTex(); w.trash.push(rt);
    const mk = (map, c) => { const m = new T.MeshBasicMaterial({ map, color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }); w.trash.push(m); return m; };
    const ring = new T.PlaneGeometry(1.5, 1.5); ring.rotateX(-PI / 2); ring.translate(0, .03, 0);
    const beam = new T.CylinderGeometry(.3, .5, 7, 24, 1, true); beam.translate(0, 3.5, 0);
    // The light is brightest through its middle and fades at its sides and towards the sky, like a beam in the air.
    const lit = new T.ShaderMaterial({ uniforms: { c: { value: new T.Color(COLORS[2]) }, a: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; vY = uv.y; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 c; uniform float a; varying vec3 vN; varying vec3 vV; varying float vY; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(c * pow(f, 3.0) * pow(1.0 - vY, 1.4) * smoothstep(0.0, 0.06, vY) * a, 1.0); }' });
    w.trash.push(ring, beam, lit); this.parts = { ring, beam, lit, rings: COLORS.map(c => mk(rt, c)) };
  },
  auras(dt, now) {
    const pl = this.pl, w = pl.w; let any = false;
    const pulse = REDUCED.matches ? .8 : .55 + Beat.hit * Beat.level * .6, cross = floor(Beat.n) !== this.beat; this.beat = floor(Beat.n);
    for (const p of pl.people.values()) {
      const t = p.mine ? (this.on() ? this.tier : 0) : typeof p.act === 'string' && p.act.startsWith('dance') && !p.z0 && p.seat < 0 ? min(3, p.g | 0) : 0;
      if (!t && !p.gv) continue; any = true;
      if (!this.parts) this.build();
      let v = p.gv; if (!v) { v = p.gv = { ring: new T.Mesh(this.parts.ring, this.parts.rings[0]), beam: new T.Mesh(this.parts.beam, this.parts.lit), k: 0, t: 0 }; v.ring.renderOrder = v.beam.renderOrder = 5; p.av.group.add(v.ring, v.beam); }
      if (v.ring.parent !== p.av.group) p.av.group.add(v.ring, v.beam);           // the avatar was made again
      if (t) v.t = t; v.k += ((t ? 1 : 0) - v.k) * min(1, dt * (t ? 5 : 2.5));
      v.ring.visible = v.k > .02; v.beam.visible = v.k > .02 && v.t >= 3;
      if (!v.ring.visible) { if (!t) { v.ring.removeFromParent(); v.beam.removeFromParent(); p.gv = null; } continue; }
      v.ring.material = this.parts.rings[v.t - 1]; const s = (.75 + v.t * .18) * (REDUCED.matches ? 1 : 1 + Beat.hit * Beat.level * .12); v.ring.scale.set(s, 1, s);
      if (v.beam.visible) v.beam.scale.set(1, .4 + v.k * .6, 1);
      v.ring.material.opacity = v.k * pulse; if (v.beam.visible) this.parts.lit.uniforms.a.value = v.k * (.75 + (REDUCED.matches ? 0 : Beat.hit * Beat.level * .5));
      // Sparkles rising on every beat, from the second step up.
      if (cross && t >= 2 && !REDUCED.matches && w.level > 1 && random() < .85) w.burst(p.av.group.position.clone().addScaledVector(p.d, .25), t >= 3 ? 6 : 4, COLORS[t - 1], 1.3, .9, -1.2);
    }
    return any;
  },
};
AX.Groove = Groove;

const css = `
#planet .pl-groove { position: absolute; right: max(24px, calc(var(--pl-r) + 14px)); bottom: max(22px, calc(var(--pl-b) + 14px)); display: grid; justify-items: center; gap: 6px; pointer-events: none; --gc: #fffaf0; }
#planet .pl-groove[hidden] { display: none; }
#planet.grooving .pl-ask { display: none; }
#planet .pl-groove .r { pointer-events: auto; position: relative; width: 68px; height: 68px; border-radius: 50%; border: 0; padding: 0; background: rgba(28,22,58,.55); box-shadow: 0 0 0 3px var(--gc) inset, 0 6px 22px rgba(20,16,50,.35); color: #fff; font: 800 24px/1 inherit; font-family: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
#planet .pl-groove .r:active { background: rgba(60,48,120,.7); }
#planet .pl-groove .r:focus-visible { outline: 3px solid #ffd166; outline-offset: 4px; }
#planet .pl-groove .r i { position: absolute; inset: -2px; border-radius: 50%; border: 3px solid #fffaf0; pointer-events: none; will-change: transform; }
#planet .pl-groove .r span { position: relative; text-shadow: 0 1px 6px rgba(0,0,0,.4); }
#planet .pl-groove small { font-size: 13px; font-weight: 700; color: #fff; text-shadow: 0 1px 8px rgba(20,16,50,.7); white-space: nowrap; }
#planet .pl-groove .w { position: absolute; bottom: calc(100% + 2px); font-size: 19px; font-weight: 800; color: #fff; white-space: nowrap; text-shadow: 0 1px 10px rgba(20,16,50,.6); opacity: 0; }
#planet .pl-groove .w.perfect { color: #ffd166; animation: pl-gw .65s ease-out; } #planet .pl-groove .w.good { color: #fff; animation: pl-gw .65s ease-out; }
#planet .pl-groove .w.miss { color: #c9c3e6; font-size: 16px; animation: pl-gw .9s ease-out; } #planet .pl-groove .w.big { color: var(--gc); font-size: 26px; animation: pl-gb 1.6s ease-out; }
@keyframes pl-gw { 0% { opacity: 0; transform: translateY(8px) scale(.9); } 15% { opacity: 1; transform: none; } 70% { opacity: 1; } 100% { opacity: 0; transform: translateY(-10px); } }
@keyframes pl-gb { 0% { opacity: 0; transform: scale(.6); } 12% { opacity: 1; transform: scale(1.12); } 22% { transform: none; } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-12px); } }
@media (prefers-reduced-motion: reduce) { #planet .pl-groove .w.perfect, #planet .pl-groove .w.good, #planet .pl-groove .w.miss, #planet .pl-groove .w.big { animation: pl-gr 1s linear; } @keyframes pl-gr { 0%, 75% { opacity: 1; } 100% { opacity: 0; } } }
#planet .pl-groove .w { right: 0; transform-origin: right bottom; }
@media (min-width: 961px) { #planet:has(.pl-side:not([hidden])) .pl-groove { right: 406px; } }
@media (max-width: 960px) { #planet .pl-groove { right: max(14px, var(--pl-r)); bottom: calc(max(16px, calc(var(--pl-b) + 8px)) + 140px); } #planet .pl-groove .r { width: 76px; height: 76px; } #planet .pl-groove small { white-space: normal; max-width: 150px; text-align: center; } }
@media (max-height: 480px) and (min-width: 600px) { #planet .pl-groove { bottom: calc(var(--pl-b) + 80px); } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
})();
