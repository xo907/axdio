/* People in the photo studio. In the page: await put(look, ...) shows them side by side, view('face' | 'full' | 'back' | ...) looks at them,
   pose(name) bends the bones by hand, face({ smile: 1 }) changes the faces, hour('gold'). */
import { studio } from './studio.js';
import { Person, FUR } from '/web/app/planet/people/person.js';
import { KINDS } from '/web/app/planet/people/kinds.js';
import { TILE } from '/web/app/planet/people/cloth.js';
const s = await studio({ shadow: 2.2 }), all = []; s.sun.shadow.radius = 1.4; s.sun.shadow.normalBias = .008;
export const LOOKS = {
  first: { kind: 'person', skin: ['#efc0a2'], eyes: { c: '#5aa0b4' }, hair: { id: 'tousled', c: ['#9a6238', '#5c3822'] }, wear: { top: { id: 'tee', c: ['#f3ead8', '#d8574a', '#d8574a'], p: 1 }, over: { id: 'denim', c: ['#4a6f9e', '#f1e6cf', '#d99a4e'] }, legs: { id: 'joggers', c: ['#5b5f6b', '#e9e2d2'] }, socks: { id: 'ribbed', c: ['#f3ead8', '#e8b04a'] }, shoes: { id: 'sneakers', c: ['#d8574a', '#f6f0e2', '#f6f0e2'] }, ears: { id: 'headphones', c: ['#f3e9d6', '#8a5a3c', '#2f8f86'] } } },
};
const POSES = {
  rest: () => {}, stand: b => { b.armL.rotation.z = -.62; b.armR.rotation.z = .62; b.foreL.rotation.set(-.25, 0, -.08); b.foreR.rotation.set(-.25, 0, .08); b.chest.rotation.x = .02; b.head.rotation.z = -.05; b.thighL.rotation.z = .03; b.thighR.rotation.z = -.03; },
  wave: b => { POSES.stand(b); b.armR.rotation.set(0, 0, -1.25); b.foreR.rotation.set(0, 0, -.85); b.head.rotation.set(-.04, .1, .12); b.hips.rotation.z = -.05; b.thighL.rotation.z = .1; }, walk: b => { b.armL.rotation.set(.75, 0, -.55); b.armR.rotation.set(-.75, 0, .55); b.foreL.rotation.x = -.5; b.foreR.rotation.x = -1; b.thighL.rotation.x = -.7; b.shinL.rotation.x = .35; b.thighR.rotation.x = .5; b.shinR.rotation.x = .75; b.spine.rotation.x = .08; }, sit: b => { for (const q of 'LR') { b['thigh' + q].rotation.x = -1.5; b['shin' + q].rotation.x = 1.45; b['arm' + q].rotation.set(-.5, 0, q === 'L' ? -.6 : .6); b['fore' + q].rotation.x = -.7; } },
};
// Many at once: sheet([looks], columns, { head: true (only heads), names, level }).
async function sheet(list, cols = 8, { head = false, level = 0, turn: a = 0, w = head ? .66 : .98, h = head ? .72 : 1.62, y = head ? .86 : -.04, pose: ps = 'stand' } = {}) {
  window.level = level; await put(...list); pose(ps); const rows = Math.ceil(list.length / cols); all.forEach((p, i) => { p.group.position.set((i % cols - (cols - 1) / 2) * w, (rows - 1 - Math.floor(i / cols)) * h, 0); p.group.rotation.y = a; });
  const H = Math.max(rows * h, cols * w * innerHeight / innerWidth), cy = y + rows * h / 2, d = H / 2 / Math.tan(8 * Math.PI / 180); s.look(d * .12, cy + d * .06, d, 0, cy, 0, 16);
}
const kinds = (ids = Object.keys(KINDS), wear = {}) => ids.map(k => ({ kind: k, wear }));
async function put(...looks) { while (all.length) all.pop().dispose(); const n = looks.length; await Promise.all(looks.map(async (l, i) => { const p = new Person(typeof l === 'string' ? LOOKS[l] : l, { level: window.level || 0 }); p.group.position.x = (i - (n - 1) / 2) * 1.05; s.scene.add(p.group); all.push(p); await p.ready; })); while (TILE.value.image.width < 2) await new Promise(r => setTimeout(r, 30)); await settle(); }
function pose(n) { for (const p of all) { for (const b of p.rig.bones) b.rotation.set(0, 0, 0); POSES[n]?.(p.bones); } }
const settle = async () => { for (const p of all) p.update(.4); for (const p of all) { p.next = 9; p.update(.4); } };
Object.assign(window, { sheet, kinds, KINDS, FUR,
  LOOKS, all, put, pose,
  face(o) { for (const p of all) p.face(o); }, turn(a) { for (const p of all) p.group.rotation.y = a; },
  view(n) { const V = { full: [1.05, 1.15, 3.1, 0, .76, 0, 30], front: [0, .95, 3.3, 0, .76, 0, 28], face: [.3, 1.2, 1.25, 0, 1.13, .02, 30], near: [.2, 1.16, .72, .03, 1.1, .12, 32], back: [-1, 1.3, -3, 0, .78, 0, 30], side: [3.2, 1, .3, 0, .78, 0, 28], shoes: [.55, .42, .85, .02, .1, .03, 24], hand: [.95, .8, .75, .3, .6, .02, 22], chest: [.35, .85, 1, 0, .68, 0, 28], top: [.5, 2.1, 1.2, 0, 1.2, 0, 32] }; s.look(...V[n]); }, tris: () => all.map(p => p.now?.info), s,
});
s.before = settle; try { await put(...(new URLSearchParams(location.search).get('who') || 'first').split(',')); pose('stand'); view('full'); } catch (e) { console.error(e); } s.go();
