/* Axdio — The planet: cuts the recorded sounds. From long recordings (steps, splashes, pages ...) it takes the cleanest single ones,
   makes them equally loud and puts those of a kind into one file, each at its own place: assets/snd/<kind>.mp3, and
   play/sound/cuts.js says where they lie. The game trims the starts again, since players differ in how they open an MP3.
     node tools/planet/snd/cut.mjs <folder with the recordings, <Freesound number>.mp3> [kind ...]
   Where each comes from: assets/CREDITS.md. All CC0. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const RATE = 44100, HOP = 220, LEAD = .03, TAIL = .07, here = new URL('../../../web/app/planet/', import.meta.url).pathname, [, , dir, ...only] = process.argv;
/* from: recordings; n: how many to keep; long: seconds each at most; gap: closest two may be; low, high: what's cut off below and above; loud: how loud its loudest twentieth of a second gets */
const KINDS = {
  'step-grass': { from: [149233], n: 10, long: .4, gap: .3, low: 90 },
  'step-leaves': { from: [119765, 496420], n: 10, long: .42, gap: .32, low: 120 },
  'step-rock': { from: [813622, 208103], n: 9, long: .3, gap: .28, low: 70 },
  'step-snow': { from: [215690], n: 10, long: .45, gap: .35, low: 80 },
  'step-moss': { from: [770095], n: 10, long: .38, gap: .28, low: 60, high: 7000 },
  'step-sand': { from: [384082, 564893], n: 10, long: .42, gap: .35, low: 80 },
  'step-path': { from: [98493, 750797], n: 10, long: .38, gap: .3, low: 90 },
  'step-wood': { from: [208104], n: 10, long: .32, gap: .28, low: 60 },
  'step-water': { from: [861369, 531566], n: 9, long: .55, gap: .4, low: 100 },
  'step-metal': { from: [208101], n: 9, long: .45, gap: .3, low: 90, high: 9000 },
  'step-carpet': { from: [148466], n: 9, long: .3, gap: .28, low: 50, high: 6000 },
  splash: { from: [585744, 398032, 212143, 320330], n: 5, long: 1.7, gap: 1.6, low: 60 },
  plop: { from: [50623, 321490], n: 8, long: .8, gap: .6, low: 90 },
  swim: { from: [438845], n: 7, long: .9, gap: .8, low: 110 },
  page: { from: [271459, 397548, 346835], n: 6, long: .6, gap: .5, low: 200 },
  paper: { from: [353125, 320148], n: 5, long: .6, gap: .45, low: 200 },
  cloth: { from: [334219, 19291, 320144, 163164], n: 6, long: .6, gap: .4, low: 120 },
  door: { from: [344360], n: 2, long: 1.5, gap: 1.2, low: 60 },
  knock: { from: [66397, 268500, 629987], n: 6, long: .28, gap: .12, low: 70 },
  clap: { from: [151219, 463686, 789991, 362954], n: 7, long: .4, gap: .25, low: 150 },
  snap: { from: [369549, 387082, 332604], n: 6, long: .25, gap: .2, low: 250 },
  needle: { from: [59287, 337735], n: 2, long: 1.1, gap: 1, low: 60 },
  scratch: { from: [431779, 205984, 71853], n: 4, long: .5, gap: .4, low: 120 },
  wicker: { from: [687266], n: 5, long: .8, gap: .7, low: 100 },
  latch: { from: [126041], n: 2, long: .5, gap: .4, low: 120 },
};
const read = (id, k) => { const f = `${dir}/${id}.mp3`; if (!existsSync(f)) { console.log('no', id); return new Float32Array(0); } const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', RATE, '-af', `highpass=f=${k.low}${k.high ? `,lowpass=f=${k.high}` : ''}`, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.length & ~3))); };
// How loud it is, a value every 5 ms.
const hull = a => { const n = Math.floor(a.length / HOP), e = new Float32Array(n), o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < HOP; j++) s += a[i * HOP + j] ** 2; e[i] = Math.sqrt(s / HOP); } for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 2); j++) { s += e[j]; c++; } o[i] = s / c; } return o; };
function find(id, k) {
  const a = read(id, k), e = hull(a), gap = Math.round(k.gap * RATE / HOP), tops = []; for (let i = 0; i < e.length; i++) { let best = e[i] > .002; for (let j = Math.max(0, i - gap); best && j < Math.min(e.length, i + gap); j++) if (e[j] > e[i] || e[j] === e[i] && j < i) best = false; if (best) tops.push(i); }
  if (!tops.length) return []; const loud = tops.map(i => e[i]).sort((x, y) => y - x), mid = loud[Math.floor(loud.length * .35)], cuts = [];
  for (const t of tops) { if (e[t] < mid * .3) continue; let s = t; while (s > 0 && t - s < gap * .6 && (e[s] > e[t] * .1 || e[s - 1] > e[t] * .1)) s--; const next = tops.find(x => x > t && e[x] > mid * .3), end = Math.min(e.length, s + Math.round(k.long * RATE / HOP), next ? next - 6 : 1e9); let before = 0; for (let i = Math.max(0, s - 8); i < s; i++) before = Math.max(before, e[i]); cuts.push({ id, a, s: s * HOP, end: end * HOP, top: e[t], bad: Math.abs(Math.log(e[t] / mid)) + before / e[t] * 3 + Math.max(0, k.long * .7 - (end - s) * HOP / RATE) / k.long * 2 }); }
  return cuts;
}
mkdirSync(here + 'assets/snd', { recursive: true }); const list = here + 'play/sound/cuts.js', kept = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8').match(/CUTS = (\{[\s\S]*\});/)[1].replace(/'/g, '"').replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/,\s*\}/, '}')) : {};
for (const [name, k] of Object.entries(KINDS)) {
  if (only.length && !only.includes(name)) continue; const all = k.from.flatMap(id => { const c = find(id, k).sort((x, y) => x.bad - y.bad); return c.slice(0, Math.ceil(k.n / k.from.length) + 2); }).sort((x, y) => x.bad - y.bad).slice(0, k.n); if (!all.length) { console.log(name, 'nothing'); continue; }
  const slot = Math.round((LEAD + k.long + TAIL) * RATE), out = new Float32Array(slot * all.length);
  all.forEach((c, i) => { const n = c.end - c.s, at = i * slot + Math.round(LEAD * RATE), p = c.a.subarray(c.s, c.end), e = hull(p); let top = 0, peak = 0; for (const v of e) top = Math.max(top, v); for (const v of p) peak = Math.max(peak, Math.abs(v)); const g = Math.min(.2 / top, .92 / peak), fade = Math.min(n * .45, .12 * RATE); for (let j = 0; j < n; j++) out[at + j] = p[j] * g * Math.min(1, j / 90) * Math.min(1, (n - j) / fade) ** 1.5; });
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', RATE, '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', `${here}assets/snd/${name}.mp3`], { input: Buffer.from(out.buffer) }); if (r.status) console.log(String(r.stderr)); kept[name] = [all.length, k.long]; console.log(name, all.length, [...new Set(all.map(c => c.id))].join(' '), all.map(c => c.bad.toFixed(1)).join(' '));
}
writeFileSync(list, `/* Axdio — The planet: the recorded sounds in assets/snd: how many of each kind, and how many seconds each. Written by tools/planet/snd/cut.mjs. */\nexport const LEAD = ${LEAD}, TAIL = ${TAIL};\nexport const CUTS = {\n${Object.entries(kept).sort().map(([k, v]) => `  '${k}': [${v}],`).join('\n')}\n};\n`);
