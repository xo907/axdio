/* Axdio — The planet: the worker that builds people (person.js asks). In: { id, look, level } or { tiles: size }. Out: the meshes.
   What it has made it keeps in the browser (as long as Axdio is the same version), so whoever was here before is there at once next time. */
import { build } from '/web/app/planet/people/build.js';
import { tiles, strands } from '/web/app/planet/people/tiles.js';
const VERSION = new URL(import.meta.url).searchParams.get('v'), MOST = 90; let store = null, n = 0;
const asked = r => new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
// Without a version (dev pages) or where a browser has no room for it, everything is simply made again.
const open = () => store ??= !VERSION || !self.indexedDB ? Promise.resolve(null) : new Promise(done => { const r = indexedDB.open('axdio-people', 1); r.onupgradeneeded = () => r.result.createObjectStore('shapes').createIndex('at', 'at'); r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(null); setTimeout(done, 1500, null); });
async function kept(key) { try { const db = await open(); if (!db) return null; const q = await asked(db.transaction('shapes').objectStore('shapes').get(key)); return q?.v === VERSION ? q.r : null; } catch (e) { return null; } }
async function keep(key, r) {
  try { const db = await open(); if (!db) return; const s = db.transaction('shapes', 'readwrite').objectStore('shapes'); s.put({ v: VERSION, at: Date.now(), r }, key); if (n++ % 12) return;
    let left = await asked(s.count()) - MOST; const c = s.index('at').openCursor(); c.onsuccess = () => { const q = c.result; if (!q) return; if (left-- > 0 || q.value.v !== VERSION) q.delete(); q.continue(); }; } catch (e) { /* full, or not allowed: it's only there to save time */ }
}
onmessage = async e => {
  const { id, look, level, tiles: px } = e.data;
  try {
    if (px) { const t = tiles(px), f = strands(px); postMessage({ id, tiles: t, strands: f }, [t.data.buffer, f.data.buffer]); return; }
    const key = level + JSON.stringify(look); let r = await kept(key); if (!r) { r = build(look, level); await keep(key, r); } const all = []; for (const g of Object.values(r.groups)) for (const a of Object.values(g)) all.push(a.buffer); postMessage({ id, ...r }, all);
  } catch (x) { postMessage({ id, error: String(x && x.stack || x) }); }
};
