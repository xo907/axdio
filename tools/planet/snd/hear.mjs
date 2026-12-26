/* Axdio — The planet: works out the sounds of play/sound/make.js and tells what they're like; with a folder they're written there as WAV.
     node tools/planet/snd/hear.mjs [folder] [name ...]      names as in make(): 'bell', 'horn@110', 'say:a:bear@120' */
import { writeFileSync, mkdirSync } from 'node:fs';
import { make, kinds } from '../../../web/app/planet/play/sound/make.js';
const [, , dir, ...names] = process.argv; if (dir) mkdirSync(dir, { recursive: true });
for (const n of names.length ? names : [...kinds, 'say:a:plain@220', 'say:o:owl@290', 'say:e:bear@120', 'say:a:parrot@560:x']) {
  const t = performance.now(), s = make(n), ms = performance.now() - t, c = s.ch[0]; let peak = 0, sum = 0, bad = 0; for (const v of c) { peak = Math.max(peak, Math.abs(v)); sum += v * v; if (!Number.isFinite(v)) bad++; }
  const jump = s.loop ? Math.abs(c[0] - c[c.length - 1]).toFixed(3) : ''; console.log(n.padEnd(20), `${(c.length / s.rate).toFixed(2)} s`, `${ms.toFixed(0)} ms`, `peak ${peak.toFixed(2)}`, `rms ${Math.sqrt(sum / c.length).toFixed(3)}`, bad ? `NOT NUMBERS ${bad}` : '', jump && `seam ${jump}`);
  if (dir) { const h = Buffer.alloc(44), m = s.ch.length, b = Buffer.alloc(c.length * 2 * m); for (let i = 0; i < c.length; i++) for (let k = 0; k < m; k++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.ch[k][i])) * 32767), (i * m + k) * 2); h.write('RIFF', 0); h.writeUInt32LE(36 + b.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(m, 22); h.writeUInt32LE(s.rate, 24); h.writeUInt32LE(s.rate * 2 * m, 28); h.writeUInt16LE(2 * m, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.length, 40); writeFileSync(`${dir}/${n.replace(/[:@]/g, '_')}.wav`, Buffer.concat([h, b])); }
}
