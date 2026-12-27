/* Axdio — The planet: from a look to meshes. build(look, level) puts everything together in the right order: clothes first (they hide
   skin and flatten hair), then skin and hair, then corner darkness. Runs in a worker (make.js), and anywhere else without three.js. */
import { Maker } from '/web/app/planet/people/maker.js';
import { trunk, arms, legs, hands, feet } from '/web/app/planet/people/who.js';
import { net, slice, normals } from '/web/app/planet/people/mesh.js';
import { ease } from '/web/app/planet/people/field.js';
import { SOCKS, LEGS, TOPS, OVERS, GLOVES } from '/web/app/planet/people/clothes.js';
import { SHOES } from '/web/app/planet/people/shoes.js';
import { EARS, HATS, GLASSES, NECK, CAPES, BAGS, BACK, PINS, FRIENDS } from '/web/app/planet/people/things.js';
import { hair, STYLES } from '/web/app/planet/people/hair.js';
import { loose, lie } from '/web/app/planet/people/kinds.js';
const { max } = Math, NONE = [0, 0, 0, 0];
// No hairs, no triangles: under clothes, on noses and pads.
function bald(g) { const T = g.index, c = g.comb, on = i => c[i * 4 + 3] > 2, keep = []; for (let i = 0; i < T.length; i += 3) if (on(T[i]) || on(T[i + 1]) || on(T[i + 2])) keep.push(T[i], T[i + 1], T[i + 2]); g.index = new T.constructor(keep); }
export const PIECES = { socks: SOCKS, shoes: SHOES, legs: LEGS, top: TOPS, over: OVERS, gloves: GLOVES, neck: NECK, bag: BAGS, back: BACK, cape: CAPES, pin: PINS, shoulder: FRIENDS, hat: HATS, glasses: GLASSES, ears: EARS };        // in the order they're put on: later ones lie over (and hide) earlier ones

export function build(look, level = 0) {
  const t0 = performance.now(), M = new Maker(look, level), K = M.kind, { R, b } = M, w = look.wear || {}, limb = K.limb || 1, S = M.skin, style = STYLES[look.hair?.id];
  // the bare one
  K.head(M.faced(M.head), b, look, M); trunk(S, R, b, { body: M.body }); arms(S, R, b, { limb }); legs(S, R, b, { limb }); (K.hands || hands)(S, R, b, M); (K.feet || feet)(S, R, b, M); if (K.more) K.more(S, R, b, M); const body = S.list.slice(); S.list.push(...M.head.list);
  M.hairUp = style ? .016 : 0; for (const slot in PIECES) { const it = w[slot], fn = it && PIECES[slot][it.id]; if (fn) { M.turn++; fn(M, it); } }
  // skin, where it shows
  const onHead = (x, y, z) => M.head.at(x, y, z) < .012 * M.k && y > R.neck.y, tone = K.tone ? (q, p, on) => K.tone(q, p, M, on, look) : () => NONE, bone = function (x, y, z) { if (loose(M, x, y, z)) return; const d = M.head.at(x, y, z); M.weigh(x, y, z, { head: d < .03 ? ease(.022, -.012, d) * ease(R.neck.y, R.head.y + .01, y) : 0 }); };
  const B = { list: body }, far = { slot: 'skin', stuff: 'skin', bone, tone: (x, y, z) => { const t = tone(M.face(x, y, z), [x, y, z], onHead(x, y, z)); let c = 0, m = .5; t.forEach((v, i) => { if (v > m) { m = v; c = i + 1; } }); return c; } }; M.shade(M.head, [], far); const f = new M.skin.constructor(); f.list = B.list; M.shade(f, M.covers.length ? [{ g: (x, y, z) => -.004 - M.hidden(x, y, z) }] : [], far);
  const only = M.covers.length ? (x, y, z, r) => M.hidden(x, y, z) > -r * 1.9 : null, how = { bone, skin: (x, y, z, nx, ny, nz, ao) => { const q = M.face(x, y, z), p = [x, y, z], on = onHead(x, y, z), t = tone(q, p, on), c = K.fur ? lie(M, K, q, [nx, ny, nz], p, on, t) : NONE; if (K.fur && M.covers.length) c[3] *= ease(-.002, .034, M.hidden(x, y, z)); return [...t, ao, K.warm ? K.warm(q, p, M, on) : 0, K.thin && on ? K.thin(q) : M.leaves.length && on ? M.inner(p) * .8 : 0, on ? 1 : 0, ...c]; } };
  const skin = (name, scale, more) => { const cells = { unit: .0078, coarse: .026, only }, most = name === 'fur' ? 1e5 : level ? 2500 : 12500; let m = net(S, { ...cells, scale }); if (m.T.length > most * 3) m = net(S, { ...cells, scale: scale * Math.sqrt(m.T.length / 3 / most) * 1.05 }); if (M.covers.length) slice(S, m, (x, y, z) => -.004 - M.hidden(x, y, z)); normals(S, m); if (m.T.length) M.put(name, m, { ...how, ...more }); };
  if (!M.far) { skin('skin', M.scale, { fine: 1 }); if (K.fur && !level) skin('fur', M.scale * 1.75); }         // hairs grow on a lighter skin: it's drawn many times
  if (style) hair(M, look.hair.id);
  const groups = M.finish(); if (groups.fur) bald(groups.fur); const tris = Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, g.index.length / 3])), h = R.head; let top = h.y + .52 * M.k; for (const g of Object.values(groups)) for (let i = 1; i < g.position.length; i += 3) top = max(top, g.position[i]);
  const by = {}; for (const { m, o } of M.parts) by[o.slot || 'skin'] = (by[o.slot || 'skin'] || 0) + m.T.length / 3; return { groups, info: { ms: performance.now() - t0, far: M.far, tris, by, head: [h.x, h.y, h.z, M.k], chest: [R.chest.y + .004, M.girth], height: top } };
}
