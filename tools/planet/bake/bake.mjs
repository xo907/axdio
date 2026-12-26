/* Works out the whole ground of the planet and writes it to web/app/planet/assets/world/.
     node tools/planet/bake/bake.mjs                        the real thing (four minutes, 1.4 GB)
     node tools/planet/bake/bake.mjs --n=256 --pics=folder  a rough one in seconds, to try things: only pictures, no files
     --out=folder  write somewhere else   --only=words  which pictures (pictures.mjs)
   What it does, in order: the plan (design.mjs) → water carves it, from coarse to fine (erode.mjs) → what's special about
   each region (jobs.mjs, shape) → places, lakes, rivers, roads → narrow trenches filled (fill.mjs), gentle shores (shores.mjs) →
   what grows where → files, map. The same every time. */
import './load.mjs';
import { gzipSync } from 'node:zlib'; import { mkdirSync, writeFileSync, renameSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const { R, V3, clamp, lerp, step3, toward, near, fromFace, latLon, POLE } = await import('/web/app/planet/core/math.js'), { pack } = await import('/web/app/planet/core/codec.js');
const { Grid } = await import('./grid.mjs'), { noise } = await import('./noise.mjs'), { Water, creep, slide } = await import('./erode.mjs'), D = await import('./design.mjs'), { lake, rim, river, course, falls, brooks, around } = await import('./water.mjs'), { flatten, settle, level, Ways, soften, grade, trails, meet, cutRoads, bridges } = await import('./ways.mjs'), { views, finds, outlook, blocked } = await import('./spots.mjs'), { crew, dismiss } = await import('./crew.mjs'), { pins, fill } = await import('./fill.mjs'), { shores } = await import('./shores.mjs'), { World } = await import('./view.mjs'), { atlas } = await import('./atlas.mjs');
const { max, min, round, abs } = Math, arg = (k, d) => { const a = process.argv.find(a => a.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const LAST = +arg('n', 1024), OUT = arg('out', LAST === 1024 ? fileURLToPath(new URL('../../../web/app/planet/assets/world/', import.meta.url)) : ''), PICS = arg('pics', ''), T0 = Date.now(); let t0 = T0;
const say = (...a) => { const t = Date.now(); console.log(((t - T0) / 1000).toFixed(1).padStart(6) + ' s', `(${((t - t0) / 1000).toFixed(1)})`, ...a); t0 = t; };

/* ---- The plan, and water at work on it ---- */
// By region: how hard water works there, how much of it makes a brook (side of a square, m), how steep loose ground lies.
const HARD = [.016, .034, .062, .009, .014, .009, .014, .03], NEED = [27, 24, 20, 40, 32, 38, 27, 20], HOLD = [.6, .66, .74, .85, .62, .6, 1.9, .8], TIMES = { 128: 60, 256: 30, 512: 12, 1024: 4 }, COARSE = min(512, LAST);
let g, h, H0, coast, cliff, reg, G = new Grid(128);
for (let n = 128; ; n *= 2) {
  const wasH = h, was0 = H0, old = g; g = G;
  if (n <= COARSE) { const a = Array.from({ length: 11 }, () => g.make()); await crew('plan', n, a); a.forEach(x => g.sync(x)); [H0, coast, cliff, ...reg] = a; } else { const up = a => old.finer(a, g); H0 = up(H0); coast = up(coast); cliff = up(cliff); reg = reg.map(up); }
  if (old) { const less = old.make(); for (let L = 0; L < less.length; L++) less[L] = wasH[L] - was0[L]; h = old.finer(less, g); const more = g.make(); await crew('detail', n, [H0, coast, cliff, ...reg, more], 942 / n * 7.2); g.sync(more); for (let L = 0; L < h.length; L++) { H0[L] += more[L]; h[L] = H0[L] > 0 ? max(.12, h[L] + H0[L]) : H0[L]; } } else h = H0.slice();
  const water = new Water(g), F32 = () => new Float32Array(g.size), cut = F32(), need = F32(), k = F32(), hold = F32(), buf = F32();
  for (let L = 0; L < h.length; L++) { let a = 0, b = 0, c = 0; for (let i = 0; i < 8; i++) { const w = reg[i][L]; a += w * HARD[i]; b += w * NEED[i]; c += w * HOLD[i]; } const up = reg[2][L] * step3(46, 78, H0[L]); cut[L] = a; need[L] = lerp(b, 13, up); k[L] = h[L] > 0 ? .06 - .45 * min(.07, a) : H0[L] < -9 ? .14 : 0; hold[L] = lerp(lerp(c, 1.65, up), 2.6, cliff[L] * step3(60, 30, coast[L])); }
  for (const d of D.STEEP) around(g, d, 30, (L, q) => { hold[L] = lerp(3, hold[L], step3(20, 30, q)); });
  for (let i = 0; i < TIMES[n]; i++) { water.route(h, .9).carve(h, H0, cut, need, .06); creep(g, h, k, 1, buf); if (i % 6 === 3) slide(g, h, hold, 1, buf); }
  slide(g, h, hold, 4, buf); if (n < LAST) { say('carved', n); G = new Grid(n * 2); continue; }
  const o = g.make(); await crew('shape', n, [h, coast, cliff, ...reg, o]); h = g.sync(o); g.flow = water; say('carved', n, 'and shaped'); break;
}

/* ---- Places, lakes, rivers, brooks ---- */
const F = () => g.make(), water = F(), wet = F(), road = F(), bare = F(), bed = new Uint8Array(g.size), P = D.PLACES, fixed = { town: 14, arena: 14.8, stage: 12.2, rink: 56, harbour: 1.3, beach: 1.6, drum: 60, reef: -1.4, tarn: 80.7, hut: 61, mill: 14.4, crescent: 13, hotspring: 47.7, oasis: 6.9, springhead: 25.8, glowpond: 14.7, light: 7.5, wreck: 1.3 };
for (const k in P) { const p = P[k]; p.h = fixed[k] ?? max(level(g, h, p.d, p.r), 1.2); flatten(g, h, p.d, p.r, p.h, p.r < 7 ? 3.5 : p.r + 6); }
around(g, near(P.harbour.d, toward(P.harbour.d, P.harbour.look), 0, 47), 27, (L, q, x, y, z) => { h[L] = min(h[L], lerp(-3.4, h[L], step3(19, 26, q + 2 * noise(x / 9, y / 9, z / 9)))); });          // boats need depth right at the quay
const lakes = Object.entries(D.LAKES).map(([key, [d, r, level]]) => ({ key, d, r, level })).filter(l => l.key !== 'rink'); const apart = Object.values(P).map(p => [p.d, p.r]); for (const l of lakes) lake(g, h, water, wet, apart, l); g.sync(h); g.sync(water);
const WIDTH = { brook: [2.4, 6.2], wheat: [4, 7], moss: [1.8, 4.6], night: [3, 4.6], red: [1.4, 3.6] }, rivers = [], drops = [];
for (const k in WIDTH) {
  const v = D.valleys[k], p = v.pts, path = p.map((q, i) => { const a = p[max(0, i - 1)][0], b = p[min(p.length - 1, i + 1)][0], x = new V3().crossVectors(q[0], b.clone().sub(a)).normalize(), room = max(0, q[2] - WIDTH[k][1] * .7) * .85 * min(1, i / 5, (p.length - 1 - i) / 5); return q[0].clone().addScaledVector(x, room * clamp(1.7 * noise(v.s[i] / 27, k.length * 7.7, 2.5), -1, 1) / R).normalize(); });
  const pts = course(g, h, water, soften(path, 3, 5), ...WIDTH[k], apart); river(g, h, water, wet, bed, new D.Line(pts, 1e9)); rivers.push({ key: k, w: WIDTH[k][1], pts }); drops.push(...falls(k, pts)); g.sync(h); g.sync(water);
}
g.flow.route(h); for (const r of brooks(g, h, water, wet, bed, apart, g.flow, L => reg[3][L] + reg[6][L] + reg[5][L] * .6 < .4, L => D.DRY.some(s => g.dir(L).distanceTo(s.d) * R < s.r), LAST < 512 ? 5 : 16)) { rivers.push(r); drops.push(...falls(r.key, r.pts)); } delete g.flow; for (const l of lakes) rim(g, h, bed, l); g.sync(h); g.sync(water); g.sync(wet);
const faces = new Set(['stage', 'cave', 'canyon', 'hotspring', 'springhead', 'glowpond', 'mill', 'arches', 'harpa', 'harpb', 'reef', 'rink']); for (const k in P) { const p = P[k]; p.f = toward(p.d, p.look); if (!faces.has(k) && blocked(g, h, p.d, p.f) > .2) { p.f = outlook(g, h, p.d).f; console.log('looks elsewhere:', k); } }
say('places, lakes, rivers', rivers.length, 'falls', drops.map(f => `${f.key} ${f.top.toFixed(0)}>${f.foot.toFixed(0)}`).join(', '));

/* ---- Roads ---- */
const mids = g.N > 512 ? new Grid(512) : g, g2 = LAST > 256 ? new Grid(256) : g, g1 = new Grid(128), down = (a, G) => { let q = g, v = a; while (q.N > G.N) { const m = q.N / 2 === mids.N ? mids : q.N / 2 === g2.N ? g2 : g1; v = q.coarser(v, m); q = m; } return v; };
// Roads go round places, not through them.
const spots = Object.values(P), shy = G => L => { const v = G.dir(L); for (const p of spots) { const q = v.distanceTo(p.d) * R; if (q < p.r + 9 && p.r < 40) return q < p.r + 3 ? 5 : 2.5; } return 0; }, pin = d => { for (const p of spots) if (p.d.distanceTo(d) * R < p.r + 2.5) return p.h; return null; }, ways = new Ways(g2, down(h, g2), down(water, g2), shy(g2), pin);
ways.loop('groove', 4.2, D.GROOVE); for (const [key, w, stops] of D.WAYS) ways.add(key, w, stops) || console.log('no way', key);
ways.along('hut', 2.6, D.shelves[0]); ways.along('tarn', 2.2, D.shelves[1]); ways.along('drum', 2.4, D.RAMP);
for (const k in P) if (!['town', 'harpa', 'harpb', 'reef', 'wreck', 'light', 'islet1', 'islet2', 'islet3', 'volcano', 'drum', 'hut', 'tarn'].includes(k)) ways.add(k, 2.4, [P[k].d], { trim: k === 'rink' ? P[k].r + 2 : P[k].r * .7, height: P[k].h });
{ const v = D.valleys.run, l = soften(v.pts.map(p => p[0]), 4, 2), r = { key: 'run', w: 7, pts: l, v: grade(g, h, water, l, .24, pin), run: true }; ways.add('runout', 2.2, [l[l.length - 1]], { height: r.v[l.length - 1] }); ways.roads.push(r); }
// Trails that wind down from the volcano to a beach and from both summits to the nearest road.
const from = d => { const v = g.at(h, d); let m = 1e9; for (const r of ways.roads) r.pts.forEach((p, i) => { m = min(m, p.distanceTo(d) * R + 5 * abs(r.v[i] - v)); }); return m; };          // how far to the nearest road, climbing counts five times
for (const [k, w, slopes, foot] of [['volcano', 2, [.17], 1.3], ['harpa', 1.6, [.3, .34, .38], 84], ['harpb', 1.6, [.3, .34, .38], 84]]) {
  const best = slopes.flatMap(s => trails(g, h, P[k].d, s, foot)).map(t => [t.off * 12 + t.pts.length * .3 + (foot > 2 ? from(t.end) : 0), t]).sort((a, b) => a[0] - b[0])[0][1], pts = soften(best.pts, 3, 6), v = grade(g, h, water, pts, best.steep * 1.15, pin);
  if (foot > 2) ways.add(k + '-foot', 1.8, [best.end], { steep: .2, height: v[v.length - 1] }); ways.roads.push({ key: k, w, pts, v, rock: foot > 2 }); console.log('trail', k, 'off by', best.off.toFixed(1), 'to the road', from(best.end).toFixed(0));
}
for (const r of ways.roads) if (!r.rock) meet(g, h, water, wet, r);
for (const r of ways.roads) { const e = r.pts.map((p, i) => r.v[i] - g.at(h, p)), s = []; for (let i = 0; i < e.length; i++) { if (abs(e[i]) < 4) continue; let j = i, m = i; while (j < e.length && abs(e[j]) >= 4) { if (abs(e[j]) > abs(e[m])) m = j; j++; } s.push(`${e[m].toFixed(1)} for ${(j - i) * 4} m at ${latLon(r.pts[m]).map(x => x.toFixed(0))}`); i = j; } if (s.length) console.log('far from the ground:', r.key, s.join('; ')); }
cutRoads(g, h, water, road, bare, ways.roads); for (const p of spots) settle(g, h, water, bed, bare, p); g.sync(h); g.sync(road); g.sync(bare); const roads = ways.roads, long = r => r.pts.reduce((s, p, i) => i ? s + p.distanceTo(r.pts[i - 1]) * R : 0, 0), over = bridges(g, h, water, roads); say('roads', roads.length, (roads.reduce((s, r) => s + long(r), 0) / 1000).toFixed(1), 'km:', roads.map(r => r.key + ' ' + long(r).toFixed(0)).join(', '), '; bridges', over.length);

/* ---- Small places between, hidden things ---- */
const free = d => { if (g.at(wet, d) > .02 || spots.some(p => p.d.distanceTo(d) * R < p.r + 14) || roads.some(r => r.pts.some(q => q.distanceTo(d) * R < r.w / 2 + 12))) return false; const v = new V3(); for (let k = 0; k < 8; k++) if (g.at(wet, near(d, toward(d, POLE), 13 * Math.sin(k * .785), 13 * Math.cos(k * .785), v)) > .3) return false; return true; };
const small = views(g1, down(h, g1), { places: P, free, coast: down(coast, g1), reg: reg.map(r => down(r, g1)) }); // They melt into the land as far as there's room before the next road or place.
const room = d => { let m = 24; for (const p of spots) m = min(m, p.d.distanceTo(d) * R - p.r); for (const r of roads) for (const q of r.pts) m = min(m, q.distanceTo(d) * R - r.w / 2 - 2); return m; };
small.forEach((p, i) => { p.h = max(.8, level(g, h, p.d, p.r)); flatten(g, h, p.d, p.r, p.h, clamp((room(p.d) - p.r) * .5, 3, 14), L => max(bare[L], wet[L])); P['view' + (i + 1)] = p; }); for (const k in P) settle(g, h, water, bed, bare, P[k]); g.sync(h); say('views', small.length);
const grow = F(), plant = async () => { await crew('growth', LAST, [h, bare, wet, grow], Object.values(P).map(p => [p.d.x * R, p.d.y * R, p.d.z * R, p.r])); g.sync(grow); }; await plant();
const hidden = finds(g2, down(h, g2), { places: P, roads, falls: drops, bridges: over, rivers, coast: down(coast, g2), reg: reg.map(r => down(r, g2)), water: down(water, g2), growth: down(grow, g2), road: down(road, g2), wet: down(wet, g2) }); say('finds', hidden.length, JSON.stringify(hidden.reduce((a, f) => (a[f.kind] = (a[f.kind] || 0) + 1, a), {})));

/* ---- The last steps on the ground: narrow trenches filled, shores made gentle; what's under places and roads stays as it is ---- */
if (LAST === 1024) { const keep = pins(g, { h, water, wet, bed, road, bare, places: Object.values(P) }), found = [F(), F(), F()]; await crew('trenches', LAST, [h, keep, ...found]); say('trenches filled:', fill(g, h, water, keep, ...found), 'samples raised'); say('shores:', shores(g, { h, water, wet, places: Object.values(P), roads, lakes, rivers }), 'samples'); await plant(); }

/* ---- What grows where, open sky ---- */
const hb = down(h, mids), rb = reg.map(r => down(r, mids)), cb = down(coast, mids), kb = down(cliff, mids), bio = Array.from({ length: 8 }, () => mids.make()), open = mids.make(); await crew('biomes', mids.N, [hb, cb, kb, ...rb, ...bio]); bio.forEach(b => mids.sync(b)); await crew('sky', mids.N, [hb, open]); mids.sync(open); dismiss(); say('biomes, sky');

/* ---- Files ---- */
const world = new World(g, h, { bio, bgrid: mids, mask: { road }, mgrid: g, water, scatter: grow, dry: reg[6] });
if (OUT) {
  mkdirSync(OUT, { recursive: true }); const zip = b => gzipSync(b, { level: 9 }), n = 1024, m = LAST === n, v = new V3(), by = x => round(255 * clamp(x)); let total = 0;
  const put = async (name, data) => { writeFileSync(OUT + '/.' + name, data); renameSync(OUT + '/.' + name, OUT + '/' + name); total += data.length; };
  for (let f = 0; f < 6; f++) {
    const a = new Uint16Array((n + 5) ** 2); for (let j = 0, o = 0; j < n + 5; j++) for (let i = 0; i < n + 5; i++, o++) { const x = i - 2, y = j - 2; a[o] = round(((m && x >= 0 && y >= 0 && x <= n && y <= n ? h[f * g.S + (y + 1) * g.W + x + 1] : g.smooth(h, fromFace(f, x / n * 2 - 1, y / n * 2 - 1, v))) + 100) * 100); } await put(`h${f}.bin`, await pack(a, n + 5, n + 5, 1, zip));
    const b = new Uint8Array(513 * 513 * 8), w = new Float64Array(8); for (let j = 0, o = 0; j < 513; j++) for (let i = 0; i < 513; i++) { fromFace(f, i / 256 - 1, j / 256 - 1, v); let left = 255, top = 0; for (let k = 0; k < 8; k++) { left -= b[o + k] = by(w[k] = mids.at(bio[k], v)); if (w[k] > w[top]) top = k; } b[o + top] += left; o += 8; } await put(`b${f}.bin`, await pack(b, 513, 513, 8, zip));
    const c = new Uint8Array(1025 * 1025 * 4); for (let j = 0, o = 0; j < 1025; j++) for (let i = 0; i < 1025; i++, o += 4) { fromFace(f, i / 512 - 1, j / 512 - 1, v); c[o] = by(g.at(road, v)); c[o + 1] = by(g.at(wet, v)); c[o + 2] = by(mids.at(open, v)) & 254; c[o + 3] = by(g.at(grow, v)) & 252; } await put(`m${f}.bin`, await pack(c, 1025, 1025, 4, zip));
  }
  const p5 = d => [d.x, d.y, d.z].map(x => +x.toFixed(6)), r2 = x => +x.toFixed(2);
  await put('places.json', JSON.stringify({ version: 1, places: Object.fromEntries(Object.entries(P).map(([k, p]) => [k, { d: p5(p.d), f: p5(p.f), r: r2(p.r), h: r2(p.h), name: p.name, region: p.region, kind: p.kind }])), roads: roads.map(r => ({ key: r.key, w: r.w, pts: r.pts.map(p5) })), rivers: rivers.map(r => ({ key: r.key, w: r.w, pts: r.pts.map(p => [...p5(p[0]), r2(p[1])]) })), lakes: lakes.map(l => ({ key: l.key, d: p5(l.d), r: l.r, level: l.level })), finds: hidden.map(f => ({ i: f.i, kind: f.kind, d: p5(f.d), f: p5(f.f), region: f.region })), bridges: over.map(b => ({ key: b.key, d: p5(b.d), f: p5(b.f), w: b.w, long: r2(b.long), h: r2(b.h) })), falls: drops.map(f => ({ key: f.key, d: p5(f.d), f: p5(f.f), top: r2(f.top), foot: r2(f.foot), w: r2(f.w) })) })); say('files', (total / 1048576).toFixed(2), 'MB'); say('map', (atlas(OUT + '/map.webp', mids, { h: hb, coast: cb, bio, grow: down(grow, mids), water: down(water, mids), roads, rivers }) / 1024).toFixed(0), 'KB');
}
let lo = 1e9, hi = -1e9, sea = 0, all = 0; g.each(L => { const a = g.area[L % g.S]; all += a; if (h[L] <= 0) sea += a; lo = min(lo, h[L]); hi = max(hi, h[L]); }); console.log(`heights ${lo.toFixed(1)} to ${hi.toFixed(1)} m, sea ${(sea / all * 100).toFixed(1)} %`); for (const k in P) if (P[k].kind !== 'view') process.stdout.write(`${k} ${P[k].h.toFixed(1)}  `); console.log();
if (PICS) { const { pictures } = await import('./pictures.mjs'); await pictures(PICS, world, { places: P, roads, rivers, lakes, D }, arg('only', '')); say('pictures'); }
