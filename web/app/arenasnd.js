/* Axdio — Splat Arena: how the guns sound (loaded by party.js before arena.js).
   Recordings of the real thing: an M4-pattern AR-15, a Carl Gustav M45 (9 mm, like the submachine gun here), a Benelli
   Nova pump shotgun, a Tikka T3 bolt-action and a Walther PPQ, each up close and from farther off with the echo of the
   place. Where they come from is in sounds/CREDITS.md. One file holds one gun's; CLIPS says where in it, in seconds. */
(() => {
'use strict';
if (window.AXGunSound) return;
const CLIPS = {
  rifle: { near: [[0.25, 0.951], [1.451, 0.951]], far: [[2.652, 1.701], [4.604, 1.701]] },
  smg: { near: [[0.25, 0.701], [1.201, 0.701], [2.152, 0.701]], far: [[3.104, 1.301], [4.655, 1.301]] },
  shotgun: { near: [[0.25, 1.201], [1.701, 1.201]], far: [[3.152, 1.901], [5.304, 1.901]] },
  sniper: { near: [[0.25, 1.401], [1.901, 1.401]], far: [[3.553, 2.701], [6.504, 2.701]] },
  pistol: { near: [[0.25, 0.801], [1.301, 0.801], [2.353, 0.801]], far: [[3.404, 1.401], [5.055, 1.401]] },
  hands: { 'rifle.out': [[0.25, 0.31]], 'rifle.in': [[0.81, 0.22]], 'rifle.bolt': [[1.28, 0.376]], 'smg.out': [[1.906, 0.33]], 'smg.in': [[2.486, 0.45]], 'smg.bolt': [[3.186, 0.359]], 'pistol.out': [[3.795, 0.2]], 'pistol.in': [[4.245, 0.29]], 'pistol.bolt': [[4.785, 0.54]], 'sniper.out': [[5.575, 0.42]], 'sniper.in': [[6.245, 0.52]], lift: [[7.015, 0.32]], back: [[7.585, 0.53]], home: [[8.365, 0.34]], lock: [[8.955, 0.22]], shell: [[9.425, 0.62], [10.295, 0.67]], rack: [[11.215, 0.56]], brass: [[12.025, 0.48], [12.755, 0.37], [13.375, 0.37]] }
};
const got = {}, turn = {}; let late = null, going = null;
// Decoders put a little silence in front (every browser its own): the first shot, which starts at .25, tells how much.
function lag(b) { const d = b.getChannelData(0), r = b.sampleRate; for (let i = r * .2 | 0; i < r * .45; i++) if (Math.abs(d[i]) > .12) return i / r - .2508; return 0; }
function load(c) {
  return going || (going = (async () => {
    for (const k of Object.keys(CLIPS)) { if (got[k]) continue; const r = await fetch(`/web/app/sounds/${k}.mp3`); if (!r.ok) throw new Error(k); const a = await r.arrayBuffer(), b = await new Promise((ok, no) => { const p = c.decodeAudioData(a, ok, no); if (p && p.catch) p.catch(no); }); if (late == null) late = lag(b); got[k] = b; }
  })().catch(() => { going = null; }));
}
// A piece to play: [the sound, from where, how long], or null while it isn't here yet. Takes follow each other.
function clip(file, name) { const b = got[file], l = CLIPS[file][name]; if (!b || !l) return null; const k = file + name, n = turn[k] = ((turn[k] || 0) + 1) % l.length; return [b, Math.max(0, l[n][0] + (late || 0) - .001), l[n][1]]; }
window.AXGunSound = { load, near: w => clip(w, 'near'), far: w => clip(w, 'far'), part: k => clip('hands', k), CLIPS };
})();
