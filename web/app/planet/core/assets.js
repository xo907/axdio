/* Axdio — The planet: fetches pictures and models, each once, always from this server. Addresses carry a mark of the file's
   contents (assets/list.js, written by tools/planet/list.mjs), so browsers keep a file for good until it really changes. */
import * as T from '/web/app/planet/lib/three.js';
import { LIST } from '/web/app/planet/assets/list.js';
import { SETS } from '/web/app/planet/assets/tex/sets.js';
import { dress } from '/web/app/planet/core/groundlook.js';
import { dressStuff } from '/web/app/planet/core/stuff.js';
export const url = p => '/web/app/planet/assets/' + p + (LIST[p] ? '?v=' + LIST[p][0] : ''), bytes = p => LIST[p]?.[1] || 0, has = p => p in LIST;
export const WORLD = Object.fromEntries('hbm'.split('').map(k => [k, [0, 1, 2, 3, 4, 5].map(f => url(`world/${k}${f}.bin`))]));
export class Assets {
  constructor(renderer, q) { this.r = renderer; this.q = q; this.got = new Map(); this.sets = {}; this.ktx = new T.KTX2Loader().setTranscoderPath('/web/app/planet/lib/basis/').setWorkerLimit(Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 2))).detectSupport(renderer); this.glb = new T.GLTFLoader().setMeshoptDecoder(T.MeshoptDecoder).setKTX2Loader(this.ktx); }
  once(key, make) { let p = this.got.get(key); if (!p) { p = make(); this.got.set(key, p); p.catch(() => this.got.delete(key)); } return p; }       // what failed may be asked for again
  picture(p) { return this.once(p, () => this.ktx.loadAsync(url(p))); }
  model(p) { return this.once(p, () => this.glb.loadAsync(url(p))); }
  json(p) { return this.once(p, async () => { const r = await fetch(url(p)); if (!r.ok) throw new Error(p + ': ' + r.status); return r.json(); }); }
  /* A texture set, first in the smallest size, later sharper: use(colour, shape, layers) is called each time. Waits for the first. */
  async set(name, px, use) {
    const s = SETS[name]; if (!s) return; const sizes = s.px.filter(n => has(`tex/${name}-c-${n}.ktx2`)).sort((a, b) => a - b), all = sizes.filter(n => n <= Math.max(px, sizes[0])), take = async n => { const [c, m] = await Promise.all(['c', 'n'].map(k => this.picture(`tex/${name}-${k}-${n}.ktx2`))); c.colorSpace = T.SRGBColorSpace; m.colorSpace = T.NoColorSpace; const was = this.sets[name]; if (was && was.n > n) { c.dispose(); m.dispose(); return; } this.sets[name] = { n, c, m }; use(c, m, s.layers); if (was) { was.c.dispose(); was.m.dispose(); for (const k of 'cn') this.got.delete(`tex/${name}-${k}-${was.n}.ktx2`); } };
    if (!all.length) return; await take(all[0]); const last = all.at(-1); if (last !== all[0]) this.more = Promise.all([this.more, take(last).catch(() => {})]);
  }
  // The pictures everything needs: the ground, houses, things and clothes.
  basics() { const t = this.q.tex; return Promise.all([this.set('ground', t, (c, n, l) => dress(c, n, l, this.q.sharp)), this.set('build', t, (c, n, l) => dressStuff('build', c, n, l)), this.set('stuff', Math.max(256, t >> 1), (c, n, l) => dressStuff('stuff', c, n, l))]); }
  dispose() { this.ktx.dispose(); for (const { c, m } of Object.values(this.sets)) { c.dispose(); m.dispose(); } this.got.clear(); }
}
