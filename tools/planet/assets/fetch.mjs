/* Fetches scans (all CC0) into a cache folder and gives their maps plain names: c colour, n normal (+y up), r roughness, h height,
   a ambient occlusion, m metal, o opacity. "grass_ground" is from Poly Haven, "a:Ground003" from ambientCG.
   CACHE=<folder> node fetch.mjs 2k grass_ground a:Ground003 ...   (or: import { scan } from './fetch.mjs')
   Whatever arrives is data only: nothing in it is ever run. */
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
export const CACHE = process.env.CACHE || path.join(process.cwd(), 'planet-cache');
const AGENT = { headers: { 'User-Agent': 'asset-fetch' } };
export async function load(url, tries = 4) {
  for (let i = 1; ; i++) try { const r = await fetch(url, AGENT); if (!r.ok) throw new Error(r.status + ' ' + url); return Buffer.from(await r.arrayBuffer()); }
  catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 1500 * i)); }
}
export async function cached(file, url) { if (!fs.existsSync(file)) { const b = await load(url); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.part', b); fs.renameSync(file + '.part', file); } return file; }
// The files of a zip, by its table of contents (names are only compared, never used as paths).
export function unzip(b) {
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; const out = new Map(); let p = b.readUInt32LE(e + 16);
  for (let n = b.readUInt16LE(e + 10); n > 0; n--) {
    const how = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), name = b.toString('utf8', p + 46, p + 46 + nl), at = b.readUInt32LE(p + 42);
    out.set(name, () => { const s = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), z = b.subarray(s, s + size); return how ? zlib.inflateRawSync(z) : z; });
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}
const PH = [['c', /^(Diffuse|diff_png|Color|col_01|col_1|col1|coll1|coll)$/i], ['n', /^nor_gl$/i], ['r', /^Rough$/i], ['h', /^Displacement$/i], ['a', /^AO$/i], ['m', /^Metal$/i], ['o', /^(Mask|Alpha|Opacity)$/i]];
const ACG = [['c', '_Color.'], ['n', '_NormalGL.'], ['r', '_Roughness.'], ['h', '_Displacement.'], ['a', '_AmbientOcclusion.'], ['m', '_Metalness.'], ['o', '_Opacity.']];
// -> { c: path, n: path, ... }
export async function scan(id, px = '2k') {
  const acg = id.startsWith('a:'), dir = path.join(CACHE, px, id.replace(':', '_')), done = path.join(dir, 'done'), out = {};
  if (!fs.existsSync(done)) {
    fs.mkdirSync(dir, { recursive: true });
    if (acg) {
      const zip = unzip(await load(`https://ambientcg.com/get?file=${id.slice(2)}_${px.toUpperCase()}-JPG.zip`));
      for (const [k, part] of ACG) for (const [name, get] of zip) if (name.includes(part)) fs.writeFileSync(path.join(dir, k + '.jpg'), get());
    } else {
      const files = JSON.parse(await load('https://api.polyhaven.com/files/' + id));
      await Promise.all(PH.map(async ([k, re]) => { const f = Object.keys(files).find(x => re.test(x)), q = f && files[f][px], one = q && (k === 'h' ? q.png || q.jpg : q.jpg || q.png); if (one) await cached(path.join(dir, k + path.extname(one.url)), one.url); }));
    }
    fs.writeFileSync(done, id);
  }
  for (const f of fs.readdirSync(dir)) if (/^[a-z]\.(jpg|png)$/.test(f)) out[f[0]] = path.join(dir, f);
  return out;
}
export async function many(jobs, n = 4) { let i = 0; await Promise.all([...Array(n)].map(async () => { while (i < jobs.length) await jobs[i++](); })); }
if (process.argv[1] === fileURLToPath(import.meta.url)) { const [px, ...ids] = process.argv.slice(2); await many(ids.map(id => async () => { try { console.log(id, Object.keys(await scan(id, px)).join('')); } catch (e) { console.log(id, 'FAILED', e.message); } })); }
