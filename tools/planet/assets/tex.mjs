/* Makes the texture arrays, in a folder with sharp installed (npm i sharp):
     node tex.mjs draw <set> <file.jpg> [layers ...]    only a picture to judge them by (COLS=3 S=280 ONLY=above|flat|close)
     node tex.mjs make <set> [layers ...]               composes layers into WORK, with all mips
     node tex.mjs pack <set> [px ...]                   squeezes them: <set>-c-<px>.ktx2 (colour sRGB + height) and <set>-n-<px>.ktx2 (normal xy, roughness, light in hollows); lowest row first
     node tex.mjs list                                  writes the measured numbers of all sets into sets.js
   CACHE=<folder for downloads>  WORK=<scratch folder>  KTX=<the ktx tool, 4.4>  OUT=<where the arrays go, web/app/planet/assets/tex>  THREADS=2 */
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { scan } from './fetch.mjs'; import { surface, levels, png, avg, mean, clamp, map } from './image.mjs'; import { sheet } from './check.mjs'; import { SETS } from './sets.mjs';
const [what, set, ...rest] = process.argv.slice(2), { KTX = 'ktx', WORK = 'planet-work', OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../web/app/planet/assets/tex') } = process.env, t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4) + ' s', ...a), at = (s, ...f) => path.join(WORK, s, ...f);
async function compose(l, n) {
  const src = []; for (const id of l.from || []) src.push(await surface(await scan(id, l.px || '2k'), n)); const S = await l.make(...src, n);
  for (const k of 'rgbhqaxy') for (let i = 0; i < S[k].length; i++) if (!Number.isFinite(S[k][i])) throw new Error(`${l.key}: ${k} is no number at ${i}`); S.h = map(S.h, v => clamp(v, .01, .99)); return S;
}
const facts = (l, S) => ({ key: l.key, size: l.size, avg: avg(S).map(v => +v.toFixed(4)), rough: +mean(S.q).toFixed(3) });
function run(args) { const r = spawnSync(KTX, args.map(String), { encoding: 'utf8' }); if (r.status) throw new Error((r.stderr || r.stdout || String(r.error)).slice(0, 600)); }

if (what === 'draw') { const { px, layers } = SETS[set], [file, ...keys] = rest, L = []; for (const l of layers) if (!keys.length || keys.includes(l.key)) { const S = await compose(l, px[0]), f = facts(l, S); L.push({ ...f, lv: levels(S), note: f.avg.map(v => v.toFixed(3)).join(' ') + ' r' + f.rough.toFixed(2) }); } await sheet(file, L, { cols: +(process.env.COLS || 3), S: +(process.env.S || 280), only: process.env.ONLY || 'both' }); say(file); }
if (what === 'make') { const { px, layers, soft } = SETS[set]; fs.mkdirSync(at(set), { recursive: true });
  for (const [i, l] of layers.entries()) { if (rest.length && !rest.includes(l.key)) continue; const S = await compose(l, px[0]); for (const [m, L] of levels(S, soft).entries()) { await png(L.c, L.n, at(set, `c-${m}-${i}.png`)); await png(L.d, L.n, at(set, `n-${m}-${i}.png`)); } fs.writeFileSync(at(set, l.key + '.json'), JSON.stringify(facts(l, S))); say(l.key); } }
if (what === 'pack') {                                     // the smaller sizes are the same files, from a later mip on
  const { px, layers, fine = {} } = SETS[set], count = Math.log2(px[0]) + 1, c = { clevel: 4, qlevel: 255, ...fine.c }, d = { q: 1, l: 6, d: 8192, z: 19, ...fine.n }; fs.mkdirSync(OUT, { recursive: true });
  const uastc = l => ['--encode', 'uastc', '--uastc-quality', d.q, '--uastc-rdo', '--uastc-rdo-l', l, '--uastc-rdo-d', d.d, '--zstd', d.z], how = { c: ['--format', 'R8G8B8A8_SRGB', '--assign-tf', 'srgb', ...(c.uastc ? uastc(c.uastc) : ['--encode', 'basis-lz', '--clevel', c.clevel, '--qlevel', c.qlevel, ...(c.more || [])])], n: ['--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', ...uastc(d.l)] };
  for (const p of rest.length ? rest.map(Number) : px) for (const k of process.env.KIND || 'cn') { const files = []; for (let m = Math.log2(px[0] / p); m < count; m++) for (let i = 0; i < layers.length; i++) files.push(at(set, `${k}-${m}-${i}.png`));
    const out = path.join(OUT, `${set}-${k}-${p}.ktx2`); run(['create', ...how[k], '--layers', layers.length, '--levels', Math.log2(p) + 1, '--threads', process.env.THREADS || 2, '--assign-primaries', 'srgb', '--assign-texcoord-origin', 'bottom-left', ...files, out + '.part']); fs.renameSync(out + '.part', out); const s = fs.statSync(out).size / 1e6; say(path.basename(out), s.toFixed(2) + ' MB,', (s / layers.length).toFixed(3) + ' a layer'); }
}
if (what === 'list') { const T = Object.entries(SETS).filter(([s, { layers }]) => layers.every(l => fs.existsSync(at(s, l.key + '.json')))).map(([s, { px, layers }]) => `  ${s}: { px: [${px.join(', ')}], layers: [\n${layers.map(l => { const f = JSON.parse(fs.readFileSync(at(s, l.key + '.json'))); return `    { key: '${f.key}', size: ${f.size}, avg: [${f.avg.join(', ')}], rough: ${f.rough} },`; }).join('\n')}\n  ] },`);
  fs.writeFileSync(path.join(OUT, 'sets.js'), `/* Axdio — The planet: what the texture arrays in this folder hold, layer by layer (made by tools/planet/assets/tex.mjs, measured, don't edit).\n   size: metres one tile covers, avg: mean colour (linear), rough: mean roughness. */\nexport const SETS = {\n${T.join('\n')}\n};\n`); say('sets.js', T.length); }
