/* Axdio — The planet: does every sound the game asks for exist? Looks through all its scripts for play('x'), ui('x'), loop('x') and
   the tables' sound('x'), and compares with play/sound/kit.js; then runs through every recipe, in a major and a minor key, and
   checks that all it's made of can be made and every note is a number.
     node --import ./tools/planet/web.mjs tools/planet/snd/names.mjs [all]      all: also says which names nobody uses */
import { readdirSync, readFileSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { KIT, UI, LOOPS, FIRST } from '/web/app/planet/play/sound/kit.js'; import { made } from '/web/app/planet/play/sound/make.js'; import { CUTS } from '/web/app/planet/play/sound/cuts.js'; import { Tune } from '/web/app/planet/play/sound/tune.js';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../web/app/planet'), bad = [], used = { play: new Set(['voice']), ui: new Set(), loop: new Set() };
const files = readdirSync(DIR, { recursive: true }).filter(f => f.endsWith('.js') && !f.startsWith('lib') && f !== path.join('play', 'sound.js'));
// Which list a call belongs to, and what comes before the bracket.
const CALLS = [['play', /(?:\bsound\??|\bs)\.play\??\.?\(/g, KIT], ['play', /(?:\bt|this)\.sound\(/g, KIT], ['ui', /(?:\bsound\??|hud\??|this)\.ui\??\.?\(/g, UI], ['loop', /(?:\bsound|\bs)\.loop\(/g, LOOPS]];
for (const f of files) {
  const src = readFileSync(path.join(DIR, f), 'utf8'); for (const [kind, call, list] of CALLS) for (const m of src.matchAll(call)) {
    // The first argument, up to a comma outside of brackets; all the words it may turn out to be (a ? 'b' : 'c'), but not what's compared.
    let i = m.index + m[0].length, deep = 0, q = ''; const from = i; for (; i < src.length; i++) { const c = src[i]; if (q) { if (c === q) q = ''; } else if (c === "'" || c === '`') q = c; else if ('([{'.includes(c)) deep++; else if (')]}'.includes(c)) { if (!deep--) break; } else if (c === ',' && !deep) break; }
    for (const w of src.slice(from, i).replace(/[=!]==?\s*'[^']*'/g, '').matchAll(/'([\w-]+)'/g)) { used[kind].add(w[1]); if (!(w[1] in list) && !(kind === 'play' && w[1] === 'voice')) bad.push(`${f}:${src.slice(0, m.index).split('\n').length}: ${kind}('${w[1]}') doesn't exist`); }
  }
}
const GREAT = ['horn', 'harpa', 'chimes', 'carillon', 'drum', 'light', 'crescent', 'elder'], ASK = [{}, { rate: 1.5 }, { rate: 2.8 }, { step: 7, good: 1, low: true, hard: 1 }, { note: 4, stop: 0, beat: 3 }, { stop: 1 }, { stop: 2 }], needs = new Set();
for (const minor of [false, true]) for (const home of [0, 5, 11]) {
  const m = Object.assign(new Tune(), { home, minor, root: home, len: .5 }); let now = ''; const dry = { hit(id, { hz = 0, rate = 1, vol = 1, wait = 0 } = {}) { needs.add(id); if (!(id in CUTS) && !made(id)) bad.push(`${now}: nothing is called '${id}'`); if (![hz, rate, vol, wait].every(Number.isFinite) || vol < 0 || hz && (hz < 24 || hz > 9000)) bad.push(`${now}: ${id} ${hz} Hz, rate ${rate}, vol ${vol}, after ${wait} s`); return dry; }, say: () => dry, fade() {} }, s = { cue: () => dry, wakes() {}, below: () => 'grass', w: { music: m } };
  for (const [l, all] of [['', KIT], ['ui ', UI]]) for (const n in all) for (const o of n === 'wake' ? GREAT.map(key => ({ key })) : n === 'region' ? [{ id: 'horn', octave: 2 }] : ASK) { now = l + n; all[n].do(dry, o, m, s); }
}
for (const n of FIRST) { const id = n.split('@')[0]; needs.add(id); if (!(id in CUTS) && !made(id)) bad.push(`FIRST: nothing is called '${id}'`); }
if (process.argv[2] === 'all') { console.log('Not asked for by name:', Object.keys(KIT).filter(k => !used.play.has(k)).join(' '), '| ui:', Object.keys(UI).filter(k => !used.ui.has(k)).join(' ')); console.log('Recorded but in no recipe:', Object.keys(CUTS).filter(k => !needs.has(k)).join(' ') || 'none'); }
console.log(bad.length ? [...new Set(bad)].join('\n') : `${used.play.size} sounds, ${used.ui.size} of the screen and ${used.loop.size} that go on are asked for: all exist`); process.exitCode = bad.length ? 1 : 0;
