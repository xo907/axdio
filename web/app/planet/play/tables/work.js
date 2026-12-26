/* Axdio — The planet: what takes long at the tables is done here, beside the game: carving the chessmen, and thinking (mind.js).
   In: { id, what: 'men', n } or { id, what: 'think', kind, g, level }. Out: { id, r } or { id, bad }. */
import { men, board } from '/web/app/planet/play/tables/men.js';
import { think } from '/web/app/planet/play/tables/mind.js';
const flat = g => ({ i: g.index ? new (g.attributes.position.count > 65535 ? Uint32Array : Uint16Array)(g.index.array) : null, a: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.array, a.itemSize, a.normalized]])) });
onmessage = ({ data: d }) => {
  try {
    if (d.what === 'think') { postMessage({ id: d.id, r: think(d.kind, d.g, d.level) }); return; }
    const w = men('w', d.n), b = men('b', d.n), r = { board: flat(board(d.c)) }; for (const k in w) { r[k.toUpperCase()] = flat(w[k]); r[k] = flat(b[k]); }
    postMessage({ id: d.id, r }, [...new Set(Object.values(r).flatMap(g => [g.i?.buffer, ...Object.values(g.a).map(x => x[0].buffer)]).filter(Boolean))]);
  } catch (e) { postMessage({ id: d.id, bad: String(e.message || e) }); }
};
