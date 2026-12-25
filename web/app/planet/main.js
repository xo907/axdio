/* Axdio — The planet: how it opens and closes. open({ root, ax, user, look, spot, clock, level }) puts the picture and the
   screen over it into root and gives { w, close }. The player's own page calls it through web/app/planetdoor.js. */
import { World } from '/web/app/planet/play/world.js';
import { Hud } from '/web/app/planet/ui/hud.js';
import { guess, PICK } from '/web/app/planet/core/quality.js';
import { ACTS } from '/web/app/planet/people/anim.js';
export async function open(o) {
  const canvas = document.createElement('canvas'); canvas.className = 'pn-canvas'; canvas.tabIndex = -1; o.root.prepend(canvas); const level = o.level || +localStorage.getItem(PICK) || guess(); const w = new World(canvas, { ...o, level }); w.acts = ACTS; const hud = w.hud = new Hud(w, o.root), size = () => w.e.size(); addEventListener('resize', size);
  const close = () => { removeEventListener('resize', size); hud.dispose(); w.close(); }; o.started?.(w); await w.open(o.spot, o.look, o.step); return { w, hud, close };
}
