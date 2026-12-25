/* Axdio — The planet: the worker that builds people (person.js asks). In: { id, look, level } or { tiles: size }. Out: the meshes. */
import { build } from '/web/app/planet/people/build.js';
import { tiles, strands } from '/web/app/planet/people/tiles.js';
onmessage = e => {
  const { id, look, level, tiles: px } = e.data;
  try { if (px) { const t = tiles(px), f = strands(px); postMessage({ id, tiles: t, strands: f }, [t.data.buffer, f.data.buffer]); return; } const r = build(look, level), all = []; for (const g of Object.values(r.groups)) for (const a of Object.values(g)) all.push(a.buffer); postMessage({ id, ...r }, all); } catch (x) { postMessage({ id, error: String(x && x.stack || x) }); }
};
