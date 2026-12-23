/* Axdio — Splat Arena: the radar in the corner (loaded by party.js before arena.js; arena.js does without it).
   Turns with you: up is where you look. Walls and blocks from above, teammates as arrows, and a red dot where a
   foe just fired, like it sounds. In search and destroy the sites and the glitter bomb, in zombies the sleepyheads close by. */
(() => {
'use strict';
if (window.AXArenaRadar) return;
const { sin, cos, PI, min, max, hypot, atan2 } = Math, TAU = PI * 2, REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const FRIEND = '#7fdcff', FOE = '#ff4f6d', ZOMBIE = '#8ee36a', BOMB = '#ffd23f', SHOT = 1.9;

class Radar {
  // host: the arena's HUD element; small: phones.
  constructor(host, small) {
    const e = this.el = document.createElement('div'); e.className = 'ar-radar'; e.setAttribute('aria-hidden', 'true'); this.cv = document.createElement('canvas'); e.appendChild(this.cv); host.insertBefore(e, host.querySelector('.ar-board'));
    this.x = this.cv.getContext('2d'); this.small = small; this.size = 0; this.next = 0; this.on = true; this.range = small ? 12 : 13;
  }
  show(on) { this.on = on; this.el.hidden = !on; }
  fit() {
    const css = this.el.clientWidth || (this.small ? 96 : 164), dpr = min(2, window.devicePixelRatio || 1), px = Math.round(css * dpr);
    if (px !== this.size) { this.size = px; this.cv.width = this.cv.height = px; } return px;
  }
  // f: the fight; yaw: where the view looks; m: who it's about. Draws at most 30 times a second.
  paint(f, yaw, m, now) {
    if (!this.on || !f.place || !m) return; if (now < this.next) return; this.next = now + 33;
    const S = this.fit(), c = this.x, r = S / 2, k = r / this.range, cy = cos(yaw), sy = sin(yaw), st = f.st, place = f.place, mx = m.x, mz = m.z;
    // Where a spot of the map lands: right is (-cos, sin) of the yaw, up is where you look.
    const at = (x, z) => { const dx = x - mx, dz = z - mz; return [r + (-cy * dx + sy * dz) * k, r - (sy * dx + cy * dz) * k]; };
    const edge = (p, pad) => { const dx = p[0] - r, dy = p[1] - r, l = hypot(dx, dy), lim = r - pad; return l > lim ? [r + dx / l * lim, r + dy / l * lim, true] : [p[0], p[1], false]; };
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S); c.save(); c.beginPath(); c.arc(r, r, r - 1, 0, TAU); c.clip();
    c.fillStyle = 'rgba(28,22,48,.62)'; c.fillRect(0, 0, S, S);
    // The map, turned: x and z of the place straight onto the canvas.
    const a = -k * cy, b = -k * sy, cc = k * sy, d = -k * cy; c.setTransform(a, b, cc, d, r - (a * mx + cc * mz), r - (b * mx + d * mz));
    c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(-place.w / 2, -place.d / 2, place.w, place.d);
    c.lineWidth = 1.6 / k; c.strokeStyle = 'rgba(255,255,255,.5)'; c.strokeRect(-place.w / 2, -place.d / 2, place.w, place.d);
    for (const o of place.boxes) { const t = min(1, o.h / 2.3); c.fillStyle = `rgba(255,236,246,${(.2 + t * .38).toFixed(2)})`; c.fillRect(o.x0, o.z0, o.w, o.d); }
    c.lineWidth = 1 / k; c.strokeStyle = 'rgba(255,255,255,.55)'; for (const o of place.boxes) if (o.h > 1.6) c.strokeRect(o.x0, o.z0, o.w, o.d);
    c.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = S / (this.small ? 96 : 164), u = max(1, dpr) * (this.small ? .82 : 1), pulse = REDUCED.matches ? 0 : (now / 1000) % 1;
    // What the view takes in.
    const fov = .62, g = c.createRadialGradient(r, r, 0, r, r, r * .9); g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(r, r); c.arc(r, r, r * .9, -PI / 2 - fov, -PI / 2 + fov); c.closePath(); c.fill();
    const label = (p, txt, col, hot) => { const [x, y, out] = edge(p, 9 * u); c.beginPath(); c.arc(x, y, 7.5 * u, 0, TAU); c.fillStyle = hot ? col : 'rgba(28,22,48,.8)'; c.fill(); c.lineWidth = 1.5 * u; c.strokeStyle = col; c.stroke(); c.fillStyle = hot ? '#2a2140' : col; c.font = `800 ${(10 * u).toFixed(1)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x, y + .5 * u); return out; };
    const arrow = (x, y, ang, col, s) => { c.save(); c.translate(x, y); c.rotate(ang); c.beginPath(); c.moveTo(0, -6 * s); c.lineTo(4.6 * s, 4.8 * s); c.lineTo(0, 2.6 * s); c.lineTo(-4.6 * s, 4.8 * s); c.closePath(); c.fillStyle = col; c.fill(); c.lineWidth = 1.2 * u; c.strokeStyle = 'rgba(20,14,40,.85)'; c.stroke(); c.restore(); };
    const dot = (p, col, s, alpha = 1) => { c.globalAlpha = alpha; c.beginPath(); c.arc(p[0], p[1], s, 0, TAU); c.fillStyle = col; c.fill(); c.lineWidth = 1.2 * u; c.strokeStyle = 'rgba(20,14,40,.8)'; c.stroke(); c.globalAlpha = 1; };
    // Search and destroy: A and B, and the glitter bomb where your side may know it.
    if (st.mode === 'snd' && place.map.sites) {
      const bomb = st.bomb, attack = m.team === st.attack; place.map.sites.forEach((s, i) => label(at(s[0], s[1]), 'AB'[i], bomb && bomb.site === i ? BOMB : '#fff', bomb && bomb.site === i && pulse < .5));
      if (bomb && bomb.site < 0 && !bomb.by && attack && bomb.p) { const [x, y] = edge(at(bomb.p[0], bomb.p[1]), 7 * u); c.fillStyle = BOMB; c.strokeStyle = 'rgba(20,14,40,.85)'; c.lineWidth = 1.2 * u; c.beginPath(); c.arc(x, y, 5 * u, 0, TAU); c.fill(); c.stroke(); }
    }
    const mine = (e) => !f.foes(m, e), carrier = st.mode === 'snd' && st.bomb && st.bomb.by;
    for (const e of f.ents.values()) {
      if (e.id === m.id || !e.alive) continue;
      if (e.z0) { const p = at(e.x, e.z); if (hypot(p[0] - r, p[1] - r) < r - 3 * u) dot(p, ZOMBIE, (e.big ? 4 : 3) * u); continue; }
      if (!mine(e)) continue;
      const [x, y, out] = edge(at(e.x, e.z), 6 * u); if (e.down) { const s = (3.5 + (pulse < .5 ? 1.5 : 0)) * u; c.beginPath(); c.arc(x, y, s + 1.5 * u, 0, TAU); c.fillStyle = 'rgba(255,90,120,.9)'; c.fill(); c.fillStyle = '#fff'; c.fillRect(x - s * .6, y - 1 * u, s * 1.2, 2 * u); c.fillRect(x - 1 * u, y - s * .6, 2 * u, s * 1.2); continue; }
      arrow(x, y, out ? atan2(y - r, x - r) + PI / 2 : yaw - e.yaw, FRIEND, out ? .8 * u : 1.05 * u);
      if (carrier === e.id) dot([x + 5 * u, y - 5 * u], BOMB, 2.6 * u);
    }
    // A foe who fires shows up where it was, for a moment. Zombies don't shoot, foes with no shots stay hidden.
    if (f.sounds && st.mode !== 'zombies') {
      const last = new Map(); for (const s of f.sounds) { const e = f.ents.get(s.by); if (!e || !e.alive || e.id === m.id || mine(e) || f.now - s.t > SHOT) continue; const o = last.get(s.by); if (!o || s.t > o.t) last.set(s.by, s); }
      for (const s of last.values()) { const age = (f.now - s.t) / SHOT, p = at(s.x, s.z); if (hypot(p[0] - r, p[1] - r) > r - 3 * u) continue; if (!REDUCED.matches && age < .35) { c.globalAlpha = 1 - age / .35; c.beginPath(); c.arc(p[0], p[1], (4 + age * 34) * u, 0, TAU); c.lineWidth = 1.5 * u; c.strokeStyle = FOE; c.stroke(); c.globalAlpha = 1; } dot(p, FOE, 4 * u, age < .6 ? 1 : 1 - (age - .6) / .4); }
    }
    arrow(r, r, 0, '#fff', 1.15 * u); if (carrier === m.id) dot([r + 6 * u, r - 6 * u], BOMB, 2.8 * u);
    c.restore(); c.beginPath(); c.arc(r, r, r - 1, 0, TAU); c.lineWidth = 1.5 * u; c.strokeStyle = 'rgba(255,255,255,.35)'; c.stroke();
  }
}

window.AXArenaRadar = { make: (host, small) => new Radar(host, small) };
})();
