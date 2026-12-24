/* Axdio — The camera on the party planet (loaded by party.js after fireworks.js, before planet.js).
   P (or the camera button) takes the camera out. With a sparkler lit, dragging writes with light in the air, right where
   the finger or the mouse is: the arm follows, and the line stays there for as long as the camera is out. Friends see it
   being written (the arm's two angles go through /api/party/<id>/world as "q"; older servers drop them, and then the
   others see the sparkler's usual loops). The round button takes the picture, to save or share. The clock starts a
   five-second self-timer for a group picture: everyone close by gets the countdown too (a "photo" event), turns to the
   camera and cheers as it goes off. Older servers drop the event, and then it's a timer for oneself. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, Party = AX && AX.Party;
if (!Party || !T || !AX.World || !AX.Fireworks || AX.Photo) return;
const { REDUCED, haptic, UI } = AX, Fireworks = AX.Fireworks, { tangent, dist } = AX.World, V3 = T.Vector3, { min, max, sqrt, round, abs, exp } = Math;
const V = new V3(), V2 = new V3(), V4 = new V3(), O = new V3(), DIR = new V3(), M = new T.Matrix4(), E = new T.Object3D().rotation, Q = new T.Quaternion();     // (this three.js has no Euler of its own)
const clamp = (x, a, b) => min(b, max(a, x));
// How far the arm goes: up over the head, out to the side, and across in front.
const X = [-3.05, .45], Z = [-1.25, 2.95];
// The self-timer, in seconds; how near one has to be to get the countdown, and to be in the picture (turn and cheer).
const TIMER = 5, HEAR = 14, NEAR = 6.5;
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = { close: I('<path d="M6 6l12 12M18 6 6 18"/>'), spark: I('<path d="M5 19 13 11M15 3v3M15 12v3M11 7h-3M22 7h-3M12.5 4.5l1.3 1.3M17.5 9.5l1.3 1.3M17.5 4.5l-1.3 1.3"/>'), wipe: I('<path d="M4 20h16M7 16l-3-3 9-9 7 7-6 6zM10 7l7 7"/>'),
  save: I('<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'), share: I('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v6h14v-6"/>'), timer: I('<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.3 1.6M10 3h4M18.4 6.6l1.3-1.3"/>') };

const Photo = {
  on: false, pen: null,
  CAMERA: I('<path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v10H4z"/><circle cx="12" cy="13.2" r="3.4"/>'),
  open(pl) { this.pl = pl; this.on = false; this.pen = null; this.snapNow = false; this.wrote = false; this.count = null; this.posed = null; },
  shut() { if (this.on) this.close(); this.smile(null); this.pl = null; },
  can() { const pl = this.pl; return !!(pl && pl.w && pl.me && !(AX.Arena && AX.Arena.on) && !(AX.Games && AX.Games.at)); },
  // Pictures can be kept where a file can be saved or shared: inside the Android app only when it can keep them (1.23+).
  keeps() { return !window.AxdioNative || !!(window.AxNative && AxNative.keep); },
  toggle() { if (this.on) this.close(); else this.take(); },

  take() {
    const pl = this.pl; if (!this.can() || this.on) return; this.on = true; this.wrote = false; pl.popup(null); if (pl.panel) pl.sidebar(null);
    const el = this.el = document.createElement('div'); el.className = 'pl-cam'; el.innerHTML = `<i class="pl-cn a"></i><i class="pl-cn b"></i><i class="pl-cn c"></i><i class="pl-cn d"></i><p class="pl-tip" aria-live="polite"></p><b class="pl-count" aria-hidden="true" hidden></b>
      <div class="pl-cbar"><button type="button" data-cam="x" aria-label="Put the camera away" title="Put the camera away (Esc)">${IC.close}</button>${this.keeps() ? '<button type="button" class="pl-shoot" data-cam="shoot" aria-label="Take the picture" title="Take the picture (Enter)"><i></i></button>' : ''}${this.keeps() ? `<button type="button" data-cam="timer" aria-label="Group picture in ${TIMER} seconds" aria-pressed="false" title="Self-timer: a group picture in ${TIMER} seconds (T)">${IC.timer}</button>` : ''}<button type="button" data-cam="spark" aria-label="Light a sparkler" title="Light a sparkler (N)">${IC.spark}</button><button type="button" data-cam="wipe" aria-label="Clear what you wrote" title="Clear (Backspace)" hidden>${IC.wipe}</button></div>`;
    el.addEventListener('click', e => this.click(e)); pl.el.appendChild(el); pl.el.classList.add('pl-photo');
    // Closer, so there's room to write.
    this.far = pl.view.far; pl.view.far = min(pl.view.far, innerWidth < 600 ? 4.3 : 5.4);
    this.paint(); this.sound(0); haptic(8);
  },
  close() {
    const pl = this.pl; this.timer(false); this.on = false; this.up(); this.card(null); if (this.el) this.el.remove(); this.el = null; if (Fireworks.ink) Fireworks.ink.keep = false;
    if (pl && pl.el) { pl.el.classList.remove('pl-photo'); if (pl.view && this.far) pl.view.far = max(pl.view.far, this.far); }
    this.far = 0;
  },
  click(e) {
    const b = e.target.closest('[data-cam]'); if (!b) return; const a = b.dataset.cam; haptic(8); if (this.pl && this.pl.canvas && !b.closest('.pl-snap')) this.pl.canvas.focus({ preventScroll: true });
    if (a === 'x') this.close(); else if (a === 'shoot') this.shoot(); else if (a === 'timer') this.timer(!this.count); else if (a === 'spark') { Fireworks.sparkler(true); this.paint(); } else if (a === 'wipe') { Fireworks.wipe(); this.wrote = false; this.paint(); }
    else if (a === 'save') this.save(); else if (a === 'share') this.share(); else if (a === 'again') this.card(null);
  },
  key(c) {
    if (!this.on) return false;
    if (this.shot) { if (c === 'Escape') { this.card(null); return true; } return c === 'Enter' || c === 'KeyP'; }
    if (c === 'Escape' || c === 'KeyP') { this.close(); return true; }
    if (c === 'Enter' || c === 'NumpadEnter') { if (this.keeps()) this.shoot(); return true; }
    if (c === 'KeyT') { if (this.keeps()) this.timer(!this.count); return true; }
    if (c === 'Backspace' || c === 'Delete') { Fireworks.wipe(); this.wrote = false; this.paint(); return true; }
    return false;
  },
  // What the strip under the picture says, and which buttons it has.
  paint() {
    const el = this.el; if (!el) return; const lit = Fireworks.lit(), touch = matchMedia('(pointer: coarse)').matches;
    const tip = this.count ? 'Everyone close by gets the countdown' : !lit ? 'Light a sparkler to write with light' : this.wrote ? (this.keeps() ? 'Take the picture when it looks right' : 'Looks good') : touch ? 'Draw with your finger to write with light' : 'Drag to write with light';
    const p = el.querySelector('.pl-tip'); if (p.textContent !== tip) p.textContent = tip;
    el.querySelector('[data-cam="spark"]').hidden = !!lit; el.querySelector('[data-cam="wipe"]').hidden = !this.wrote; el.classList.toggle('lit', !!lit);
    const tb = el.querySelector('[data-cam="timer"]'); if (tb) { tb.setAttribute('aria-pressed', String(!!this.count)); tb.setAttribute('aria-label', this.count ? 'Stop the self-timer' : `Group picture in ${TIMER} seconds`); }
  },

  /* ---- The self-timer: a group picture ---- */
  // Which way the camera is, seen from where one stands.
  toCam(out) { const m = this.pl.me; return tangent(out.copy(m.cf || m.f).applyAxisAngle(m.d, this.pl.view.yaw || 0).negate(), m.d); },
  timer(go) {
    const pl = this.pl; if (!pl || !pl.me || (!go && !this.count)) return; if (go && (!this.on || this.shot || !this.keeps())) return;
    const r = v => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)];
    this.count = go ? { at: pl.last + TIMER * 1000, n: TIMER + 1, cheered: false } : null; this.beep(go ? TIMER : -1);
    pl.events.push(go ? { k: 'photo', s: TIMER, v: r(this.toCam(V)) } : { k: 'photo', s: 0 }); pl.poke();
    const n = this.el && this.el.querySelector('.pl-count'); if (n) { n.hidden = !go; n.textContent = go ? TIMER : ''; } if (go) this.count.n = TIMER; this.paint();
  },
  // Somebody else's: if one is close enough, the countdown shows, and one turns to their camera and cheers as it goes.
  seen(p, e) {
    const pl = this.pl; if (!pl || !pl.me || !e || !Number.isFinite(e.s)) return; const now = pl.last;
    if (!e.s) { if (this.posed && this.posed.u === p.user) this.smile(null); return; }
    if (dist(p.d, pl.me.d) > HEAR || (this.posed && this.posed.u !== p.user && this.posed.at > now)) return;
    const v = Array.isArray(e.v) && e.v.length === 3 && e.v.every(Number.isFinite) ? new V3(...e.v) : null; if (!v || v.lengthSq() < .5) return;
    this.posed = { u: p.user, p, at: now + clamp(e.s, 1, 10) * 1000 - 250, v: v.normalize(), n: 99, cheered: false }; haptic(10);
  },
  // The note for those in somebody else's picture.
  smile(t) {
    const pl = this.pl; let el = pl && pl.el && pl.el.querySelector('.pl-smile'); if (!t) { if (el) el.remove(); if (!t) this.posed = null; return; }
    if (!el) { el = document.createElement('button'); el.type = 'button'; el.className = 'pl-smile'; el.innerHTML = `${IC.timer}<span role="status"></span><b></b>`; el.addEventListener('click', () => this.join()); pl.el.appendChild(el); }
    const [a, b, go] = t; el.classList.toggle('go', !!go); el.tabIndex = go ? 0 : -1; if (el.children[1].textContent !== a) el.children[1].textContent = a; if (el.children[2].textContent !== b) el.children[2].textContent = b;
  },
  // Walk over to stand beside them, as seen from their camera.
  join() {
    const pl = this.pl, o = this.posed, who = o && pl && pl.people.get(o.u), m = pl && pl.me; if (!who || !m) return; haptic(8);
    if (m.seat >= 0 || m.act === 'sit') pl.stand(); const side = (o.side = o.side || (Math.random() < .5 ? -1 : 1)) * (1 + Math.random() * .5);
    pl.go = { d: AX.World.near(who.d, tangent(V.copy(o.v), who.d), side, .35), t: 0 }; pl.poke(); if (pl.canvas) pl.canvas.focus({ preventScroll: true });
  },
  beep(n) { const S = this.pl && this.pl.Sound; if (!S || !S.play) return; if (n < 0) S.play(520, .18, .25, 'sine', 380); else S.play(n ? 880 : 1320, n ? .09 : .16, n ? .28 : .34, 'sine'); },
  // Facing the camera, as for a picture (only standing still, and not busy with something else).
  face(m, to, dt, now) {
    const pl = this.pl; if (m.moving || m.seat >= 0 || m.act !== 'idle' || m.air) return false; if (m.f.dot(to) < .999) { if (m.f.dot(to) < -.98) m.f.applyAxisAngle(m.d, .4); m.f.lerp(to, min(1, dt * 7)); tangent(m.f, m.d); if (now - (this.turned || 0) > 300) { this.turned = now; pl.poke(); } } return true;
  },
  // Every frame: one's own countdown, or somebody else's.
  timing(dt, now) {
    const pl = this.pl, m = pl.me, c = this.count;
    if (c) {
      const left = (c.at - now) / 1000, n = max(0, Math.ceil(left));
      if (n !== c.n) { c.n = n; if (n > 0) this.beep(n); const el = this.el && this.el.querySelector('.pl-count'); if (el && n > 0) { el.textContent = n; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); } }
      if (!m.pen) this.face(m, this.toCam(V), dt, now);
      if (!c.cheered && left < .75 && !m.spk && !m.moving && m.seat < 0 && m.act === 'idle') { c.cheered = true; pl.act('cheer'); }
      if (left <= 0) { this.count = null; const el = this.el && this.el.querySelector('.pl-count'); if (el) el.hidden = true; this.beep(0); this.shoot(); this.paint(); }
    }
    const o = this.posed; if (!o) return;
    const who = pl.people.get(o.u), left = (o.at - now) / 1000;
    if (!who || left < -.6 || (this.on && this.count)) { this.smile(null); return; }
    const near = dist(who.d, m.d) < NEAR, n = max(0, Math.ceil(left)), name = Party.nameOf ? Party.nameOf(o.u) : o.u;
    if (left > 0) {
      if (n !== o.n) { o.n = n; if (near) this.beep(n); }
      this.smile(near ? ['Smile! ' + name + "'s group picture", String(n)] : [`Join ${name}'s group picture`, String(n), true]);
      if (near && !m.pen) this.face(m, tangent(V2.copy(o.v), m.d), dt, now);
      if (near && !o.cheered && left < 1.1 && !m.spk && !m.moving && m.seat < 0 && m.act === 'idle') { o.cheered = true; pl.act('cheer'); }
    } else this.smile([near ? 'Smile!' : `${name} took a group picture`, '']);
  },

  /* ---- Writing: the pointer's ray meets the sphere the sparkler's tip can reach; the arm turns to put the tip there ---- */
  down(e) {
    if (!this.on || this.shot) return false; if (this.pen) return true; const pl = this.pl, m = pl.me; if (!Fireworks.lit() || !m.spk) return false;
    if (m.seat >= 0 || m.act !== 'idle') { pl.stand(); pl.poke(); } pl.go = null;
    const was = m.pen; m.pen = { x: was ? was.x : -1.3, z: was ? was.z : .9, down: true, ink: false, t0: this.pl.last, id: e.pointerId, sx: e.clientX, sy: e.clientY, hold: 0 };
    this.pen = m.pen; return true;
  },
  move(e) { const p = this.pen; if (!p || e.pointerId !== p.id) return false; p.sx = e.clientX; p.sy = e.clientY; return true; },
  up(e) { const p = this.pen; if (!p || e && e.pointerId !== p.id) return false; p.down = false; p.ink = false; p.hold = (this.pl ? this.pl.last : 0) + 700; this.pen = null; return true; },
  // Every frame (after the people have been posed, before the sparklers draw).
  tick(dt, now) {
    const pl = this.pl; if (!pl || !pl.me) return; const m = pl.me;
    if (this.on && !this.can()) this.close();
    if (Fireworks.ink) Fireworks.ink.keep = this.on;
    if (this.count || this.posed) this.timing(dt, now);
    // With the camera out and a sparkler lit: stand facing it, as for a picture, and write in front of oneself.
    if (this.on && m.spk && Fireworks.lit() && !m.moving && m.seat < 0 && m.act === 'idle') {
      const to = V.copy(m.cf).applyAxisAngle(m.d, pl.view.yaw || 0).negate(); tangent(to, m.d);
      if (m.f.dot(to) < .999) { if (m.f.dot(to) < -.98) m.f.applyAxisAngle(m.d, .4); m.f.lerp(to, min(1, dt * 7)); tangent(m.f, m.d); if (now - (this.turned || 0) > 300) { this.turned = now; pl.poke(); } }
    }
    const p = m.pen; if (!p) return;
    if (!m.spk || !Fireworks.lit() || !this.on || m.moving || m.act !== 'idle' || m.seat >= 0) { if (this.pen) this.up(); m.pen = null; return; }
    if (!p.down) { if (now > p.hold) m.pen = null; return; }
    const k = m.spk, arm = m.av.limbs.ar, hip = arm.parent; hip.updateWorldMatrix(true, true);
    const sh = V2.setFromMatrixPosition(arm.matrixWorld), tip = V4.setFromMatrixPosition(k.tip.matrixWorld), r = tip.distanceTo(sh);
    // Where the finger points: the near side of that sphere (in front of the body, which faces the camera); past its edge, the nearest point on it.
    const cam = pl.w.cam, rect = pl.canvas.getBoundingClientRect();
    DIR.set((p.sx - rect.left) / rect.width * 2 - 1, 1 - (p.sy - rect.top) / rect.height * 2, .5).unproject(cam).sub(O.copy(cam.position)).normalize();
    const oc = V.copy(O).sub(sh), b = oc.dot(DIR), c = oc.lengthSq() - r * r, q = b * b - c;
    const goal = q >= 0 ? O.addScaledVector(DIR, -b - sqrt(q)) : O.addScaledVector(DIR, -b).sub(sh).setLength(r).add(sh);
    // In the shoulder's own frame, and the two angles that point the sparkler there.
    goal.applyMatrix4(M.copy(hip.matrixWorld).invert()).sub(arm.position).normalize();
    k.g.updateMatrix(); const t0 = V4.copy(k.tip.position).applyMatrix4(k.g.matrix).normalize();
    this.solve(p, t0, goal);
    const was = p.ink; p.ink = now - p.t0 > 110; if (p.ink && !was) this.wrote = true;
    pl.busyUntil = max(pl.busyUntil, now + 500); if (now - (this.sent || 0) > 90) { this.sent = now; pl.poke(); }
    if (this.wrote && this.el && this.el.querySelector('[data-cam="wipe"]').hidden) this.paint();
  },
  // A few Gauss-Newton steps from the last angles: R(x, z)·t0 ≈ goal.
  solve(p, t0, goal) {
    const f = (x, z, out) => out.copy(t0).applyQuaternion(Q.setFromEuler(E.set(x, 0, z))).sub(goal), F = new V3(), A = new V3(), B = new V3(), h = 1e-3;
    let x = p.x, z = p.z;
    for (let i = 0; i < 6; i++) {
      f(x, z, F); if (F.lengthSq() < 1e-7) break; f(x + h, z, A).sub(F).divideScalar(h); f(x, z + h, B).sub(F).divideScalar(h);
      const aa = A.dot(A), ab = A.dot(B), bb = B.dot(B), ga = -A.dot(F), gb = -B.dot(F), det = aa * bb - ab * ab; if (abs(det) < 1e-9) break;
      let dx = (ga * bb - gb * ab) / det, dz = (gb * aa - ga * ab) / det; const s = Math.hypot(dx, dz); if (s > .6) { dx *= .6 / s; dz *= .6 / s; }
      x = clamp(x + dx, X[0], X[1]); z = clamp(z + dz, Z[0], Z[1]);
    }
    p.x = x; p.z = z;
  },
  // What goes to the others: the arm's angles in hundredths, and whether it's writing.
  q() { const p = this.pl && this.pl.me && this.pl.me.pen; return p ? [round(p.x * 100), round(p.z * 100), p.down ? 1 : 0] : 0; },
  // Somebody else's, from the server: the arm moves there smoothly, and writes once it's been down a moment.
  heard(o, q, now) {
    if (!Array.isArray(q) || q.length !== 3 || !q.every(Number.isFinite)) { o.penTo = null; return; }
    o.penTo = { x: clamp(q[0] / 100, X[0], X[1]), z: clamp(q[1] / 100, Z[0], Z[1]), down: q[2] === 1 }; if (!o.penTo.down) o.penDown = 0; else if (!o.penDown) o.penDown = now;
  },
  follow(o, dt, now) {
    const t = o.penTo; if (!t || !o.spk) { o.pen = null; return; } const e = 1 - exp(-dt * 11);
    if (!o.pen) o.pen = { x: t.x, z: t.z }; o.pen.x += (t.x - o.pen.x) * e; o.pen.z += (t.z - o.pen.z) * e; o.pen.ink = t.down && now - o.penDown > 260;
  },

  /* ---- The picture ---- */
  shoot() {
    if (!this.on || this.shot || !this.keeps()) return; if (this.count) this.timer(false); this.snapNow = true; this.sound(1); haptic(18); if (AX.PlanetBook) AX.PlanetBook.mark('photo');
    if (this.el && !REDUCED.matches) { const f = document.createElement('div'); f.className = 'pl-flash'; this.pl.el.appendChild(f); setTimeout(() => f.remove(), 700); }
  },
  // Right after the frame is drawn, while the picture is still there to copy.
  after() {
    if (!this.snapNow || !this.pl || !this.pl.w) return; this.snapNow = false; const pl = this.pl, src = pl.w.r.domElement;
    const W = src.width, H = src.height; if (!W || !H) return; const k = min(1, 2400 / max(W, H)), c = document.createElement('canvas'); c.width = round(W * k); c.height = round(H * k);
    const x = c.getContext('2d'); x.drawImage(src, 0, 0, c.width, c.height);
    // Where and when, small, in the corner.
    const fs = max(13, round(c.height * .024)), when = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), name = (Party.v && Party.v.name) || 'Party planet';
    x.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`; x.textBaseline = 'bottom'; x.shadowColor = 'rgba(10,8,30,.55)'; x.shadowBlur = fs * .7; x.fillStyle = 'rgba(255,255,255,.88)';
    // Narrow pictures: smaller, then a shorter party name, so it fits.
    const room = c.width - round(fs * 2.2), fit = n => `${n} · ${when}`; let nm = name.slice(0, 60), size = fs;
    while (x.measureText(fit(nm)).width > room && size > 11) { size--; x.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`; }
    while (x.measureText(fit(nm)).width > room && nm.length > 4) nm = nm.slice(0, -2).trimEnd() + '…';
    x.fillText(fit(nm), round(fs * 1.1), c.height - round(fs * .9));
    c.toBlob(b => { if (!b || !this.on) return; this.card(new File([b], `axdio-planet-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.png`, { type: 'image/png' })); }, 'image/png');
  },
  // The picture just taken, over the planet.
  card(file) {
    if (this.shotUrl) URL.revokeObjectURL(this.shotUrl); this.shotUrl = null; const old = this.pl && this.pl.el && this.pl.el.querySelector('.pl-snap'); if (old) old.remove(); this.shot = file;
    if (this.el) this.el.hidden = !!file; if (!file || !this.pl || !this.pl.el) return;
    const share = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [file] })), url = this.shotUrl = URL.createObjectURL(file), el = document.createElement('div');
    el.className = 'pl-snap'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Your picture');
    el.innerHTML = `<img alt="Your picture from the planet"><div><button type="button" data-cam="again">Take another</button><button type="button" class="ok" data-cam="save">${IC.save}Save</button>${share ? `<button type="button" class="ok" data-cam="share">${IC.share}Share</button>` : ''}</div>`;
    el.querySelector('img').src = url; el.addEventListener('click', e => this.click(e)); this.pl.el.appendChild(el); el.querySelector('[data-cam="save"]').focus({ preventScroll: true });
  },
  save() { const f = this.shot; if (!f) return; if (window.AxdioNative) { if (window.AxNative && AxNative.keep) AxNative.keep(f, false); return; } const a = document.createElement('a'); a.href = this.shotUrl; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); UI.toast('Picture saved'); },
  async share() { const f = this.shot; if (!f) return; try { await navigator.share({ files: [f], title: 'From the party planet' }); } catch (e) { if (e && e.name !== 'AbortError') UI.toast("Couldn't share the picture"); } },
  // A soft click: out (0), or the shutter (1).
  sound(kind) {
    const c = Fireworks.ctx && Fireworks.ctx(); if (!c) return; const S = this.pl.Sound, lv = S.level('planet'), t = c.currentTime;
    for (const [at, f, v] of kind ? [[0, 3200, .9], [.075, 1900, .6]] : [[0, 2400, .35]]) { const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = Fireworks.noise(c); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 1.4; g.gain.setValueAtTime(v * lv, t + at); g.gain.exponentialRampToValueAtTime(.001, t + at + .05); s.connect(b); b.connect(g); g.connect(S.out); s.start(t + at, Math.random()); s.stop(t + at + .06); }
  },
};

const css = `
#planet.pl-photo .pl-bot, #planet.pl-photo .pl-top, #planet.pl-photo .pl-ask, #planet.pl-photo .pl-tags, #planet.pl-photo .pl-side, #planet.pl-photo .pl-stick { visibility: hidden; }
.pl-cam { position: absolute; inset: 0; pointer-events: none; z-index: 4; }
.pl-cn { position: absolute; width: 34px; height: 34px; border: 0 solid rgba(255,255,255,.85); filter: drop-shadow(0 1px 3px rgba(10,8,30,.4)); }
.pl-cn.a { top: max(18px, calc(var(--pl-t) + 10px)); left: max(18px, var(--pad)); border-width: 3px 0 0 3px; border-top-left-radius: 10px; }
.pl-cn.b { top: max(18px, calc(var(--pl-t) + 10px)); right: max(18px, var(--pl-r)); border-width: 3px 3px 0 0; border-top-right-radius: 10px; }
.pl-cn.c { bottom: max(18px, calc(var(--pl-b) + 10px)); left: max(18px, var(--pad)); border-width: 0 0 3px 3px; border-bottom-left-radius: 10px; }
.pl-cn.d { bottom: max(18px, calc(var(--pl-b) + 10px)); right: max(18px, var(--pl-r)); border-width: 0 3px 3px 0; border-bottom-right-radius: 10px; }
.pl-tip { position: absolute; top: max(28px, calc(var(--pl-t) + 20px)); left: 50%; transform: translateX(-50%); margin: 0; padding: 9px 16px; border-radius: 20px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); font-size: 14px; font-weight: 600; white-space: nowrap; max-width: calc(100% - 110px); overflow: hidden; text-overflow: ellipsis; }
.pl-cbar { position: absolute; left: 50%; bottom: max(30px, calc(var(--pl-b) + 22px)); transform: translateX(-50%); display: flex; align-items: center; gap: 22px; pointer-events: auto; }
#planet .pl-cbar > button:not(.pl-shoot) { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); }
#planet .pl-cbar > button:not(.pl-shoot):hover { background: rgba(255,255,255,.22); }
#planet .pl-shoot { width: 74px; height: 74px; border-radius: 50%; border: 4px solid #fff; display: grid; place-items: center; box-shadow: 0 4px 22px rgba(10,8,30,.35); }
.pl-shoot i { width: 58px; height: 58px; border-radius: 50%; background: #fff; transition: transform .12s, background .2s; }
.pl-shoot:active i { transform: scale(.88); } .pl-cam.lit .pl-shoot i { background: radial-gradient(circle at 50% 45%, #fff 0 38%, #ffe6a0 70%, #ffc45a); }
#planet .pl-cbar > button[aria-pressed="true"], #planet .pl-cbar > button[aria-pressed="true"]:hover { background: #ffd166; color: #3a2a0e; }
.pl-count { position: absolute; left: 50%; top: 25%; transform: translate(-50%, -50%); font-size: min(150px, 30vw); font-weight: 800; line-height: 1; color: #fff; text-shadow: 0 4px 30px rgba(10,8,30,.5), 0 0 60px rgba(255,209,102,.55); font-variant-numeric: tabular-nums; }
.pl-count.go { animation: pl-count 1s ease-out both; }
@keyframes pl-count { from { opacity: .2; transform: translate(-50%, -50%) scale(1.45); } 20% { opacity: 1; transform: translate(-50%, -50%) scale(1); } to { transform: translate(-50%, -50%) scale(.9); } }
#planet .pl-smile { position: absolute; border: 0; font: inherit; left: 50%; top: max(76px, calc(var(--pl-t) + 66px)); transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 9px; max-width: calc(100% - 28px); padding: 7px 8px 7px 14px; border-radius: 22px; background: #ffd166; color: #3a2a0e; font-weight: 700; font-size: 14px; box-shadow: 0 6px 24px rgba(10,8,30,.3); pointer-events: none; animation: pl-snap .35s cubic-bezier(.2,.8,.2,1) both; }
#planet .pl-smile.go { pointer-events: auto; cursor: pointer; } #planet .pl-smile.go:hover { background: #ffdc85; }
#planet .pl-smile svg { width: 20px; height: 20px; flex: none; } #planet .pl-smile span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
#planet .pl-smile b { min-width: 30px; height: 30px; border-radius: 15px; display: grid; place-items: center; background: #3a2a0e; color: #ffd166; font-variant-numeric: tabular-nums; } #planet .pl-smile b:empty { display: none; }
.pl-flash { position: absolute; inset: 0; background: #fff; pointer-events: none; z-index: 6; animation: pl-flash .6s ease-out both; }
@keyframes pl-flash { from { opacity: .85; } to { opacity: 0; } }
.pl-snap { position: absolute; inset: 0; z-index: 7; display: grid; place-items: center; align-content: center; gap: 18px; padding: max(20px, var(--pl-t)) 20px max(20px, var(--pl-b)); background: rgba(10,8,30,.55); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: pl-snap .35s cubic-bezier(.2,.8,.2,1) both; }
.pl-snap img { max-width: min(92vw, 1100px); max-height: calc(100dvh - 170px - var(--pl-t) - var(--pl-b)); border-radius: 14px; border: 6px solid #fff; box-shadow: 0 24px 70px rgba(0,0,0,.5); transform: rotate(-1.2deg); background: #fff; }
.pl-snap > div { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
#planet .pl-snap button { height: 46px; padding: 0 20px; border-radius: 23px; display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; background: var(--glass); backdrop-filter: var(--frost); -webkit-backdrop-filter: var(--frost); box-shadow: var(--edge); }
#planet .pl-snap button.ok { background: #ffd166; color: #3a2a0e; }
@keyframes pl-snap { from { opacity: 0; transform: scale(1.04); } }
@media (max-width: 600px) { .pl-tip { font-size: 13px; } .pl-cbar { gap: 14px; } #planet .pl-smile { top: max(100px, calc(var(--pl-t) + 92px)); font-size: 13px; } }
@media (prefers-reduced-motion: reduce) { .pl-snap, .pl-smile, .pl-count.go { animation: none; } .pl-snap img { transform: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
AX.Photo = Photo;
})();
