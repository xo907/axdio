/* Axdio — The planet: how it opens and closes. open({ root, ax, user, look, spot, clock, level }) puts the picture and the
   screen over it into root and gives { w, close }. The player's own page calls it through web/app/planetdoor.js. */
import { World } from '/web/app/planet/play/world.js';
import { Hud } from '/web/app/planet/ui/hud.js';
import { guess, PICK } from '/web/app/planet/core/quality.js';
import { ACTS } from '/web/app/planet/people/anim.js';
import { Story } from '/web/app/planet/story/story.js';
import { Ways } from '/web/app/planet/play/ways.js';
import { Balloons } from '/web/app/planet/play/balloons.js';
import { Whale } from '/web/app/planet/play/whale.js';
import { Tables } from '/web/app/planet/play/tables.js';
import { Net, page } from '/web/app/planet/play/net.js';
// Somebody who hasn't got a look for this planet yet.
const PLAIN = { v: 2, kind: 'person', skin: ['#e2a684'], eyes: { c: '#5f9fb0' }, hair: { id: 'tousled', c: ['#7a4a2c', '#2c1a14'] }, wear: { top: { id: 'tee', c: ['#f3ead8', '#d8574a'] }, legs: { id: 'joggers', c: ['#5b5f6b', '#e9e2d2'] }, shoes: { id: 'sneakers', c: ['#d8574a', '#f6f0e2', '#f6f0e2'] } } };
// The others: their bodies come and go with the network, and what they do is told to everything here.
function company(w, ax) {
  if (!ax?.U?.token || !ax.Party?.v) return null; const net = w.net = new Net(page(ax));
  net.onPeople((user, p) => { if (p) w.crowd.add(user, p.look || PLAIN); else w.crowd.remove(user); }); net.onLook((user, p) => w.crowd.all.get(user)?.wear(p.look || PLAIN)); net.on('*', (user, data, at, kind) => w.heard(kind, data, user)); net.start(); return net;
}
export async function open(o) {
  const canvas = document.createElement('canvas'); canvas.className = 'pn-canvas'; canvas.tabIndex = -1; o.root.prepend(canvas); const level = o.level || +localStorage.getItem(PICK) || guess(); const w = new World(canvas, { ...o, level }); w.acts = ACTS; const hud = w.hud = new Hud(w, o.root), size = () => w.e.size(); addEventListener('resize', size);
  w.add(new Ways(w)); w.add(new Balloons(w)); w.add(new Whale(w)); w.add(new Tables(w)); if (o.story !== false) w.add(new Story(w)); let net = null; const close = () => { net?.stop(); removeEventListener('resize', size); hud.dispose(); w.close(); }; o.started?.(w); await w.open(o.spot, o.look || PLAIN, o.step); net = company(w, o.ax); return { w, hud, close };
}
