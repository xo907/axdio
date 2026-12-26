/* Axdio — The planet: Groove Town, what moves there. The Turntable turns while music plays and carries the cover of the song on
   its label; its arm swings in, follows the song and goes back to rest. The metronome on the town hall swings with the beat, the
   fountain's cups fill and spill in time, chimneys smoke, vanes turn. beat(n) and start() belong to the first story. */
import * as T from '/web/app/planet/lib/three.js';
import { R, clamp, damp, hourAt } from '/web/app/planet/core/math.js';
const { PI, sin, cos, acos, sqrt, floor, random } = Math, Y = new T.Vector3(0, 1, 0), X = new T.Vector3(1, 0, 0), Z = new T.Vector3(0, 0, 1);
const TURN = 100 / 3 / 60 * PI * 2, REST = 47, IN = 35, OUT = 13.7, RAD = PI / 180;       // the arm: degrees off the line from its tower to the spindle: at rest, at the first groove, at the last
export default function live(w, p) {
  const { record, label, arm } = p.parts, q = new T.Quaternion(), q2 = new T.Quaternion(), v = new T.Vector3(), u = new T.Vector3(), real = (m, up = 0) => v.copy(m.d).multiplyScalar(R + m.h + up), turned = (o, axis, a) => o.quaternion.copy(o.home.q).multiply(q.setFromAxisAngle(axis, a));
  let speed = 0, a = 0, at = REST, lift = 0, lit = 0, near = 0, next = 0, puff = 0, woken = 0, forced = 0, tick = 0; const own = [];
  // What's on the label: the cover of the song, or the town's own first side.
  const disc = label && cover(); if (disc) { label.add(disc.mesh); own.push(disc); } const show = () => disc?.show(w.music?.cover || null); w.music?.changed?.add(show); show();
  const needle = p.lamps.find(l => l.when === 'always' && l.reach === 6), stack = () => Object.values(w.places?.all || {}).filter(x => /^town/.test(x.key) && x.state === 2), cups = Array.from({ length: 9 }, (_, i) => p.marks['cup' + i]).filter(Boolean), swing = Object.entries(p.parts).filter(([k]) => /^pendulum/.test(k)).map(x => x[1]), vanes = Object.entries(p.parts).filter(([k]) => /^vane/.test(k)).map(x => x[1]);
  return {
    frame(dt) {
      const m = w.music || {}, on = !!m.on || forced > w.time; speed += ((on && at < IN + 1 ? 1 : on ? .55 : 0) - speed) * damp(on ? 1.6 : 1.1, dt); if (speed > .002) { a = (a - speed * TURN * dt) % (PI * 2); if (record) turned(record, Y, a); if (label) turned(label, Y, a); }
      // The arm: up, across, down; then slowly inwards with the song.
      const part = m.dur ? clamp(m.pos / m.dur) : .1, r = 5.3 + (2.1 - 5.3) * part, want = on ? acos((75.69 + 79.21 - r * r) / (2 * 8.7 * 8.9)) / RAD : REST, off = want - at, far = Math.abs(off) > .8; lift += ((far || at > IN + 2 ? 1 : 0) - lift) * damp(far ? 3 : 1.6, dt); if (far ? lift > .75 : true) at += clamp(off * damp(far ? 1.4 : 3, dt), -11 * dt, 11 * dt);
      if (arm) { arm.quaternion.copy(arm.home.q).multiply(q.setFromAxisAngle(Y, (at - REST) * RAD)).multiply(q2.setFromAxisAngle(X, -lift * .035 + sin(w.time * 1.3) * .0006 * speed)); if (needle) { v.set(0, -1.55, 8.9).applyQuaternion(arm.quaternion).add(arm.position); needle.p.copy(v); needle.on = .35 + .65 * speed + (m.kick || 0) * .5; } }
      lit += ((woken > w.time ? 1 : 0) - lit) * damp(4, dt); if (disc) disc.glow((w.night || 0) * .5 + lit * .8 + (m.kick || 0) * .12 * speed);
      // A metronome's arm goes from side to side once in two beats.
      for (const o of swing) turned(o, Z, sin((m.beat || 0) * PI) * .3); for (const [i, o] of vanes.entries()) turned(o, Y, 1.9 + sin(w.time * .23 + i * 2) * .5 + sin(w.time * .61 + i) * .22);
      if ((tick -= dt) <= 0 && w.e?.sun) { tick = 1; const h = hourAt(w.e.sun, p.d); if (p.parts.minute) turned(p.parts.minute, Z, -h % 1 * PI * 2); if (p.parts.hour) turned(p.parts.hour, Z, -h / 12 * PI * 2); }       // the clock tells the planet's own time
      if ((near -= dt) > 0) return; const far2 = w.me?.p ? w.me.p.distanceTo(real(p.marks.turntable || p)) : 0; if (far2 > 130) { near = 1; return; } if (!w.fx) return;
      // Water: from the top cup down to the next and on into the basin, more of it on the beat.
      if (far2 < 60 && cups.length) { next -= dt; if (next <= 0 || m.newBeat) { next = .07; const n = m.newBeat ? 7 : 2; for (let i = 0; i < n; i++) { const c = random() * cups.length | 0, s = cups[c], e = random() * PI * 2, side = .5 + random() * .35, k = c ? .34 : .44; u.copy(s.f).applyAxisAngle(s.d, e); real(s, .02).addScaledVector(u, k); u.multiplyScalar(side).addScaledVector(s.d, .5 + random() * .4); w.fx.put('drop', v, u, .03 + random() * .03, c > 3 ? .55 : .8, '#d6f2f4', 0, 9); } if (m.newBeat && m.on) { real(cups[0], .1); u.copy(cups[0].d).multiplyScalar(3.2 + (m.kick || 0)); for (let i = 0; i < 9; i++) { w.fx.put('drop', v, u.clone().addScaledVector(cups[0].f, (random() - .5) * .8), .05, .9, '#e6f8f8', .15, 8); } } } }
      if ((puff -= dt) <= 0) { puff = .55; for (const x of stack()) for (const k in x.marks) if (/^smoke/.test(k) && random() < .55) w.fx.smoke(real(x.marks[k]), .34 + random() * .2, w.night > .5 ? '#8f93a0' : '#dcd8d0'); else if (/^steam/.test(k)) w.fx.smoke(real(x.marks[k]), .3 + random() * .25, '#fff6e6'); }
      if (m.newBeat && m.on && far2 < 45 && arm) { v.set(0, -.6, 8.9).applyQuaternion(arm.quaternion).add(arm.position); if (random() < .5) w.fx.notes(v, 1, '#' + (m.colour?.getHexString?.() || 'ffd98a')); }
    },
    use(id) { w.say?.('town', { id }); },
    // The first dance on the Turntable: every beat wakes it a little more; then it starts.
    beat(n) { woken = w.time + .5; const s = p.marks.turntable; if (!s) return; for (let i = 0; i < 6; i++) { u.copy(s.f).applyAxisAngle(s.d, i / 6 * PI * 2 + n); w.fx?.notes(real(s, .3).addScaledVector(u, 5.2), 1); } },
    start() { forced = w.time + 24; woken = w.time + 6; const s = p.marks.turntable; if (!s) return; for (let i = 0; i < 16; i++) { u.copy(s.f).applyAxisAngle(s.d, i / 16 * PI * 2); w.fx?.burst(real(s, .4).addScaledVector(u, 5.7), 8, ['#ffd98a', '#fff5e1', '#ff8fa3', '#8fe3d0'], 4, 1.1); } },
    gone() { w.music?.changed?.delete(show); for (const o of own) o.dispose(); },
  };
}
// A round picture on the label; without a cover it's the town's own record.
function cover() {
  const c = document.createElement('canvas'), S = 512; c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#e2694f'; x.fillRect(0, 0, S, S); x.strokeStyle = '#f4e3bf'; x.lineWidth = 7; for (const r of [.47, .2]) { x.beginPath(); x.arc(S / 2, S / 2, S * r, 0, 7); x.stroke(); } x.fillStyle = '#f4e3bf'; x.textAlign = 'center'; x.textBaseline = 'middle'; const round = (text, r, from, px) => { x.font = `700 ${px}px "SF Pro Rounded", ui-rounded, Nunito, Quicksand, system-ui, sans-serif`; const step = px * .72 / r; [...text].forEach((ch, i) => { x.save(); x.translate(S / 2, S / 2); x.rotate(from + (i - (text.length - 1) / 2) * step); x.fillText(ch, 0, -r); x.restore(); }); }; round('GROOVE TOWN', S * .37, 0, 58); round('SIDE A · 33⅓', S * .37, PI, 40); x.font = '700 54px system-ui, sans-serif'; for (const s of [-1, 1]) x.fillText('♪', S / 2 + s * S * .3, S / 2);
  const own = new T.CanvasTexture(c); own.colorSpace = T.SRGBColorSpace; own.anisotropy = 8; const g = new T.CircleGeometry(1.86, 64); g.rotateX(-PI / 2); g.rotateY(PI); g.translate(0, .022, 0); const m = new T.MeshStandardMaterial({ map: own, emissiveMap: own, emissive: 0xffffff, emissiveIntensity: 0, roughness: .55 }), mesh = new T.Mesh(g, m); mesh.receiveShadow = true; mesh.name = 'cover';
  return { mesh, show(t) { m.map = m.emissiveMap = t || own; }, glow(k) { m.emissiveIntensity = k; }, dispose() { mesh.removeFromParent(); g.dispose(); m.dispose(); own.dispose(); } };
}
