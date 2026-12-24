/* Axdio — Avatars of the party planet (loaded by party.js after three.js and stage.js when the planet opens).
   A little someone made of round shapes: AXAvatar.make(look) builds it, .pose(avatar, state, …) moves it, and
   AXAvatar.CHOICES says what the avatar maker offers. A look is a few small numbers (kept with the account);
   someone who hasn't made one gets one from their name. */
(() => {
'use strict';
if (window.AXAvatar) return;
const T = window.THREE, { S, clean: mat, merge, put, as, rbox } = window.AXStage;

const COLORS = ['#ff8fa3', '#ff6b6b', '#ff9f5a', '#ffd166', '#b8de6f', '#5fc98b', '#4ecdc4', '#6cb8f6', '#5a7de0', '#9b7bea', '#d98be8', '#fff6e6', '#b9c0cf', '#5b5f77', '#2f3148', '#8a5a44'];
const SKINS = ['#ffe3cf', '#ffd3b0', '#f2b88c', '#d99a6c', '#b57548', '#8a5433', '#5f3a26', '#f7c6d4', '#bfe3c0', '#bcd7f5', '#d9c8f5', '#fff1c9'];
const FURS = ['#fff4e2', '#f3c78f', '#e58f4e', '#a86b43', '#5e463d', '#8f97a8', '#3f4257', '#f6a9bb', '#9fd6a3', '#9cc7f2', '#c3aef0', '#ffe27a'];
const HAIRS = ['#33251f', '#5d3a26', '#94582f', '#c98a45', '#f0cd7a', '#e06a4a', '#f59fb8', '#a78bfa', '#6cb8f6', '#6fd0a4', '#f4f1ea', '#5b5f77'];

const CHOICES = [
  { key: 'kind', label: 'Who', names: ['Person', 'Cat', 'Bunny', 'Bear', 'Fox', 'Frog', 'Axolotl', 'Chick'] },
  { key: 'skin', label: 'Colour', colors: l => (l.kind ? FURS : SKINS) },
  { key: 'eyes', label: 'Face', names: ['Happy', 'Sparkly', 'Cheeky', 'Sleepy', 'Sunny', 'Surprised'] },
  { key: 'hair', label: 'Hair', names: ['None', 'Short', 'Bob', 'Long', 'Buns', 'Curly', 'Spiky', 'Ponytail', 'Pigtails'] },
  { key: 'hairc', label: 'Hair colour', colors: () => HAIRS },
  { key: 'top', label: 'Outfit', names: ['T-shirt', 'Hoodie', 'Dungarees', 'Dress', 'Striped jumper', 'Raincoat', 'Pyjamas'] },
  { key: 'topc', label: 'Outfit colour', colors: () => COLORS },
  { key: 'legc', label: 'Shoes and trousers', colors: () => COLORS },
  { key: 'hat', label: 'On your head', names: ['Nothing', 'Headphones', 'Beanie', 'Crown', 'Flowers', 'Mushroom', 'Wizard hat', 'Bow', 'Halo', 'Party hat', 'Bobble hat', 'Santa hat', 'Antlers', 'Earmuffs'], free: 10 },      // past `free`: found in presents (winter.js)
  { key: 'hatc', label: 'Its colour', colors: () => COLORS },
  { key: 'extra', label: 'Something extra', names: ['Nothing', 'Glasses', 'Star shades', 'Scarf', 'Backpack', 'Wings', 'Cape', 'Guitar'] },
  { key: 'extrac', label: 'Its colour', colors: () => COLORS },
];
const size = (c, l) => (c.names || c.colors(l)).length;

function clean(l) {
  const out = {};
  for (const c of CHOICES) { const v = l && Number.isInteger(l[c.key]) && l[c.key] >= 0 ? l[c.key] : 0; out[c.key] = v % size(c, out); }
  return out;
}
// The same little someone for a name every time, on everyone's screen.
function fromName(name) {
  let h = 2166136261;
  for (const ch of String(name)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  return random(next);
}
function random(r = Math.random) {
  const l = {};
  for (const c of CHOICES) l[c.key] = Math.floor(r() * (c.free || size(c, l)));
  if (l.kind && r() < .7) l.hair = 0;
  if (!l.kind && !l.hair) l.hair = 1 + Math.floor(r() * 8);
  if (l.kind) l.skin = [0, 1, 0, 3, 2, 8, 7, 11][l.kind];
  return l;
}

/* ---- Shapes: everything that moves together becomes one mesh with coloured corners ---- */
const fine = matchMedia('(pointer: coarse)').matches ? .8 : 1, N = (n, k = 1) => Math.max(5, Math.round(n * k * fine));     // phones get slightly simpler shapes
const ball = (c, x, y, z, sx, sy, sz, rx, ry, rz, a = 26, b = 20) => put(new T.SphereGeometry(1, N(a), N(b)), c, x, y, z, sx, sy, sz, rx, ry, rz);
const small = (...a) => { while (a.length < 10) a.push(a.length > 6 ? 0 : a[4]); return ball(...a, 16, 12); };
const pill = (c, r, len, x, y, z, rx, ry, rz) => put(new T.CapsuleGeometry(r, len, N(7), N(18)), c, x, y, z, 1, 1, 1, rx, ry, rz);
const cone = (c, r, h, x, y, z, rx, ry, rz, n = 26) => put(new T.ConeGeometry(r, h, n), c, x, y, z, 1, 1, 1, rx, ry, rz);
const tube = (c, r1, r2, h, x, y, z, rx, ry, rz, n = 30) => put(new T.CylinderGeometry(r1, r2, h, n), c, x, y, z, 1, 1, 1, rx, ry, rz);
const ring = (c, r, t, x, y, z, rx, ry, rz, arc = Math.PI * 2) => put(new T.TorusGeometry(r, t, N(12), N(40), arc), c, x, y, z, 1, 1, 1, rx, ry, rz);
const dome = (c, r, theta, x, y, z, sx, sy, sz, rx) => put(new T.SphereGeometry(r, N(34), N(22), 0, Math.PI * 2, 0, theta), c, x, y, z, sx, sy, sz, rx);
const shade = (c, k) => { const x = new T.Color(c); return k < 1 ? x.multiplyScalar(k) : x.lerp(new T.Color('#fff'), k - 1); };
function star(r, d) { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, k = i % 2 ? r * .5 : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); } return new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: r * .12, bevelThickness: d * .5, bevelSegments: 3 }); }
// What each choice is made of.
const CLOTH = [S.WEAVE, S.KNIT, S.WEAVE, S.WEAVE, S.KNIT, S.GLOSS, S.WEAVE], HATS = [0, S.GLOSS, S.KNIT, S.METAL, S.SKIN, S.GLOSS, S.WEAVE, S.WEAVE, S.GLOW, S.MATTE, S.KNIT, S.WEAVE, S.BARK, S.FUR], EXTRAS = [0, S.GLOSS, S.GLOSS, S.KNIT, S.WEAVE, S.SKIN, S.WEAVE, S.GLOSS];
const body = l => (!l.kind ? S.SKIN : l.kind === 5 || l.kind === 6 ? S.SKIN : S.FUR);
const made = (p, s, f) => { const n = p.length; f(); for (let i = n; i < p.length; i++) if (p[i].s == null) p[i].s = s; };

const HEAD = .44;                      // the head's radius; it sits at y = 0 of the head group's own middle
function head(l, c) {
  const p = [], k = l.kind, s = c.skin, pink = '#ff9db0', dark = shade(s, .8), light = shade(s, 1.55);
  p.push(ball(s, 0, 0, 0, HEAD * 1.09, HEAD * .97, HEAD, 0, 0, 0, 40, 30));
  for (const x of [-1, 1]) {
    p.push(small(k === 5 ? '#f59aa4' : pink, x * .285, -.105, .325, .075, .045, .02, 0, x * .72, 0));
    if (k === 0) p.push(small(s, x * .47, -.03, 0, .07, .09, .06));
    if (k === 1) p.push(cone(s, .16, .26, x * .27, .42, 0, 0, 0, -x * .38), cone(pink, .09, .17, x * .268, .41, .075, .1, 0, -x * .38));
    if (k === 2) p.push(pill(s, .1, .42, x * .17, .66, -.03, -.12, 0, -x * .16), pill(pink, .052, .34, x * .17, .66, .055, -.12, 0, -x * .16));
    if (k === 3) p.push(small(s, x * .34, .33, 0, .145, .145, .1), small(light, x * .34, .325, .07, .085, .085, .05));
    if (k === 4) p.push(cone(s, .18, .34, x * .27, .44, 0, 0, 0, -x * .3), cone('#4a3531', .09, .15, x * .305, .55, .005, 0, 0, -x * .3), cone('#fff4e2', .09, .18, x * .262, .41, .1, .12, 0, -x * .3), small('#fff4e2', x * .22, -.15, .22, .22, .2, .19));
    if (k === 5) p.push(small(s, x * .24, .36, .08, .16, .16, .15));
    if (k === 6) for (let i = -1; i < 2; i++) p.push(pill('#ff7f9f', .035, .22, x * .58, .06 + i * .13, -.05, 0, 0, -x * (1.35 - i * .42)), small('#ff7f9f', x * (.69 - Math.abs(i) * .02), .085 + i * .185, -.05, .055));
  }
  if (k === 1) p.push(small('#ff8ea4', 0, -.075, .435, .034, .024, .02), ...[-1, 1].flatMap(x => [0, 1].map(i => tube(dark, .006, .006, .2, x * .44, -.1 - i * .055, .27, 0, x * .5, Math.PI / 2 + x * (i ? .14 : -.06), 5))));
  if (k === 2) p.push(small('#ff8ea4', 0, -.075, .437, .032, .024, .02), small('#fff', 0, -.195, .405, .036, .04, .014));
  if (k === 3) p.push(small(light, 0, -.115, .365, .16, .115, .1), small('#4a3530', 0, -.07, .462, .046, .034, .026));
  if (k === 4) p.push(small('#fff4e2', 0, -.13, .37, .13, .09, .12), small('#3a2b2b', 0, -.09, .487, .038, .032, .026));
  if (k === 7) p.push(cone('#ff9f4a', .085, .17, 0, -.085, .5, Math.PI / 2, 0, 0, 12), ...[-1, 0, 1].map(i => small(shade(s, .92), i * .06, .47 - Math.abs(i) * .02, 0, .035, .1, .035, 0, 0, -i * .5)));
  for (const q of p) if (q.c === '#4a3530' || q.c === '#3a2b2b') q.s = S.GLOSS;                // noses shine
  /* mouth */
  const ink = '#5b3640', mz = k === 3 || k === 4 ? .455 : .413, my = k === 3 || k === 4 ? -.155 : -.15;
  if (k !== 7) {
    if (l.eyes === 5) p.push(small('#a4485a', 0, my - .025, mz - .012, .032, .042, .02));
    else if (l.eyes === 1 || l.eyes === 4) p.push(put(new T.SphereGeometry(1, 22, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#a4485a', 0, my, mz - .018, .066, .07, .028, 0, 0, 0), small('#ff9db0', 0, my - .045, mz - .008, .036, .02, .016));
    else if (l.eyes === 2 || k === 1 || k === 2) p.push(ring(ink, .034, .009, -.034, my, mz, .12, 0, Math.PI, Math.PI), ring(ink, .034, .009, .034, my, mz, .12, 0, Math.PI, Math.PI));
    else p.push(ring(ink, .052, .0105, 0, my + .012, mz, .12, 0, Math.PI, Math.PI));
  }
  made(p, S.HAIR, () => hair(p, l, c)); made(p, HATS[l.hat], () => hat(p, l, c)); made(p, EXTRAS[l.extra], () => {
  if (l.extra === 1) p.push(ring('#3b3f58', .115, .014, -.155, .015, .43, 0, -.28, 0), ring('#3b3f58', .115, .014, .155, .015, .43, 0, .28, 0), pill('#3b3f58', .012, .05, 0, .03, .465, 0, 0, Math.PI / 2));
  if (l.extra === 2) for (const x of [-1, 1]) p.push(put(star(.15, .03), c.extra, x * .16, .01, .425, 1, 1, 1, 0, x * .28, 0));
  });
  return merge(p, body(l));
}
function hair(p, l, c) {
  const h = c.hair, n = l.hair, R = HEAD;
  if (!n) return;
  const cap = (theta, tilt, y = .018) => p.push(dome(h, R * 1.075, theta, 0, y, -.02, 1.085, .99, 1.02, tilt));
  const fringe = (list) => list.forEach(([x, y, r, s = 1]) => p.push(small(h, x, y, .33 - Math.abs(x) * .28, r * 1.25, r * s, r * .62, -.35, x * 1.1, -x * .9)));
  const soft = [[-.27, .2, .125], [-.1, .255, .135], [.09, .262, .13], [.26, .205, .12]];
  if (n === 1) { cap(1.5, -.52); fringe([[-.24, .215, .12], [-.04, .27, .15], [.17, .255, .135]]); p.push(small(h, .05, .46, -.02, .11, .06, .1, 0, 0, .4)); }
  if (n === 2) { cap(1.72, -.62); fringe(soft); for (const x of [-1, 1]) p.push(ball(h, x * .39, -.07, -.03, .13, .28, .22)); p.push(ball(h, 0, -.1, -.26, .37, .29, .2)); }
  if (n === 3) { cap(1.72, -.62); fringe(soft); for (const x of [-1, 1]) p.push(ball(h, x * .4, -.14, -.05, .11, .36, .17)); p.push(ball(h, 0, -.29, -.29, .36, .52, .17)); }
  if (n === 4) { cap(1.6, -.55); fringe(soft); for (const x of [-1, 1]) p.push(ball(h, x * .34, .44, -.06, .17, .16, .17)); }
  if (n === 5) { cap(1.6, -.55); const g = 2.39996; for (let i = 0; i < 34; i++) { const y = 1 - i / 25, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * g, z = Math.sin(a) * r, x = Math.cos(a) * r; if (z > .35 && y < .52) continue; p.push(small(h, x * .47, y * .43 + .04, z * .43 - .03, .125)); } }
  if (n === 6) { cap(1.5, -.5); for (let i = 0; i < 15; i++) { const a = i / 15 * Math.PI * 2, r = i % 2 ? .3 : .16; p.push(cone(h, .13, .32, Math.cos(a) * r, .42 - r * .35, Math.sin(a) * r - .05, Math.sin(a) * r * 3, 0, -Math.cos(a) * r * 3, 9)); } fringe([[-.2, .25, .11], [0, .28, .12], [.2, .25, .11]]); }
  if (n === 7) { cap(1.6, -.6); fringe([[-.24, .21, .12], [-.03, .27, .15], [.18, .25, .13]]); p.push(ball(h, 0, .27, -.5, .13, .13, .13), ball(h, 0, .02, -.6, .14, .32, .13, .25), ring(c.top, .075, .03, 0, .25, -.42, .3, 0, 0)); }
  if (n === 8) { cap(1.6, -.55); fringe(soft); for (const x of [-1, 1]) p.push(ball(h, x * .55, -.08, -.08, .115, .25, .115, 0, 0, x * .28), ring(c.top, .055, .026, x * .485, .13, -.08, 0, Math.PI / 2, 0)); }
}
function hat(p, l, c) {
  const h = c.hat, d = shade(h, .8), n = l.hat;
  if (n === 1) { p.push(ring('#3d4058', .485, .032, 0, .02, -.02, 0, 0, 0, Math.PI)); for (const x of [-1, 1]) p.push(tube(h, .15, .15, .11, x * .5, -.02, -.02, 0, 0, Math.PI / 2), tube('#3d4058', .1, .1, .125, x * .505, -.02, -.02, 0, 0, Math.PI / 2)); }
  if (n === 2) p.push(dome(h, .5, 1.35, 0, .06, -.03, 1.07, 1, 1, -.22), put(new T.TorusGeometry(.475, .062, 14, 44), d, 0, .16, -.05, 1.06, 1, 1, Math.PI / 2 - .22, 0, 0), ball('#fff6e6', 0, .57, -.13, .115, .115, .115));
  if (n === 3) { p.push(tube('#ffd166', .23, .22, .1, 0, .46, 0)); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; p.push(cone('#ffd166', .075, .16, Math.cos(a) * .19, .56, Math.sin(a) * .19, 0, 0, 0, 8), small(i % 2 ? h : '#fff', Math.cos(a) * .195, .65, Math.sin(a) * .195, .03)); } }
  if (n === 4) for (let i = 0; i < 11; i++) { const a = i / 11 * Math.PI * 2, x = Math.cos(a) * .41, z = Math.sin(a) * .39 - .03, y = .27 - z * .16; const f = [h, '#fff6e6', '#ffd166'][i % 3]; for (let j = 0; j < 5; j++) { const b = j / 5 * Math.PI * 2; p.push(small(f, x + Math.cos(b) * .047 * Math.abs(Math.sin(a)) , y + Math.sin(b) * .047, z + Math.cos(b) * .047 * Math.abs(Math.cos(a)), .034)); } p.push(small(i % 3 === 2 ? '#ff9f5a' : '#ffc94d', x * 1.06, y, z * 1.06, .03)); }
  if (n === 5) { p.push(dome(h, .56, 1.62, 0, .16, -.03, 1.12, .82, 1.08, 0), tube('#fff1dc', .56, .42, .07, 0, .14, -.03)); for (const [x, y, z, r] of [[0, .61, .02, .1], [.33, .47, .2, .08], [-.31, .47, .24, .085], [.25, .46, -.34, .09], [-.34, .44, -.26, .08], [.02, .43, .49, .06]]) p.push(small('#fff8ea', x, y, z, r, r * .55, r, z * 1.5, 0, -x * 1.7)); }
  if (n === 6) p.push(tube(d, .52, .54, .045, 0, .27, -.04, -.1), cone(h, .35, .62, 0, .56, -.09, -.16, 0, .05, 22), cone(h, .115, .3, .035, .88, -.17, -.5, 0, -.35), tube('#ffd166', .325, .34, .07, 0, .325, -.045, -.12), put(star(.075, .02), '#ffd166', .1, .5, .16, 1, 1, 1, -.42, .3, 0));
  if (n === 7) { for (const x of [-1, 1]) p.push(put(new T.SphereGeometry(1, 24, 18), h, x * .13 + .17, .43, .1, .14, .1, .065, 0, 0, x * .3)); p.push(small(d, .17, .43, .11, .05, .055, .06)); }
  if (n === 8) p.push(ring('#ffe9a0', .26, .032, 0, .68, 0, Math.PI / 2 - .12, 0, 0));
  if (n === 9) p.push(cone(h, .21, .5, 0, .63, 0, 0, 0, -.08), ball('#fff6e6', .02, .89, 0, .07, .07, .07), ...[0, 1, 2, 3, 4].map(i => small(['#ffd166', '#fff', '#4ecdc4'][i % 3], Math.cos(i * 2.4) * (.165 - i * .02), .5 + i * .06, Math.sin(i * 2.4) * (.165 - i * .02), .03)));
  // Found in presents in winter: a bobble hat, a Santa hat, antlers with a glowing nose, earmuffs.
  if (n === 10) { const wool = '#fff6e6'; p.push(dome(h, .5, 1.42, 0, .05, -.03, 1.07, 1.12, 1.02, -.2), put(new T.TorusGeometry(.48, .075, 14, 44), d, 0, .14, -.05, 1.07, 1, 1, Math.PI / 2 - .2, 0, 0)); for (const [y, r] of [[.33, .43], [.46, .33]]) p.push(put(new T.TorusGeometry(r, .03, 10, 40), wool, 0, y, -.02 - (y - .14) * .2, 1.07, 1, 1, Math.PI / 2 - .2, 0, 0)); p.push(as(S.FUR, ball(wool, 0, .68, -.15, .15, .14, .15))[0]); }
  if (n === 11) p.push(as(S.FUR, put(new T.TorusGeometry(.46, .085, 14, 44), '#fff6e6', 0, .17, -.04, 1.07, 1, 1, Math.PI / 2 - .2, 0, 0))[0], dome(h, .49, 1.3, 0, .1, -.04, 1.06, .9, 1, -.2), cone(h, .3, .46, .02, .56, -.16, -.6, 0, -.08, 24), cone(h, .13, .3, .06, .62, -.45, -1.75, 0, -.2, 16), as(S.FUR, ball('#fff6e6', .08, .55, -.62, .1, .1, .1))[0]);
  if (n === 12) {
    const bark = '#9a6a45'; for (const x of [-1, 1]) p.push(as(S.BARK, tube(bark, .022, .036, .34, x * .22, .5, -.06, 0, 0, -x * .42, 10), tube(bark, .018, .022, .2, x * .36, .72, -.06, 0, 0, -x * .95, 9), tube(bark, .016, .022, .2, x * .27, .76, -.08, 0, 0, x * .2, 9), tube(bark, .016, .02, .16, x * .18, .52, -.06, 0, 0, x * .9, 9), small(bark, x * .45, .76, -.06, .022), small(bark, x * .25, .86, -.08, .02), small(bark, x * .11, .55, -.06, .02)));
    p.push(as(S.GLOW, ball(h, 0, -.08, l.kind === 3 || l.kind === 4 ? .49 : .45, .07, .065, .065))[0]);
  }
  if (n === 13) { p.push(as(S.GLOSS, ring(d, .49, .026, 0, .03, -.02, 0, 0, 0, Math.PI))[0]); for (const x of [-1, 1]) p.push(ball(h, x * .47, -.02, -.02, .11, .15, .14), ball(shade(h, 1.4), x * .5, -.01, .03, .06, .08, .07)); }
}
const IRIS = ['#7a4a35', '#4f7d5a', '#4a78b0', '#8a6238', '#7a5aa8', '#3f8f92'];
function eyes(l) {
  const p = [], n = l.eyes, ink = '#33283a', y = l.kind === 5 ? .33 : .035, z = l.kind === 5 ? .2 : .395, dx = l.kind === 5 ? .24 : .16;
  for (const x of [-1, 1]) {
    const w = (n === 2 && x > 0);
    if (n === 4 || w) p.push(ring(ink, .05, .014, x * dx, 0, z + .012, 0, x * .3, 0, Math.PI));
    else if (n === 3) p.push(ring(ink, .05, .014, x * dx, .01, z + .012, 0, x * .3, Math.PI, Math.PI));
    else { const r = n === 1 || n === 5 ? 1.18 : 1; p.push(small(ink, x * dx, 0, z, .057 * r, .076 * r, .032, 0, x * .35, 0), small(IRIS[(l.hairc + l.kind) % IRIS.length], x * dx, -.022 * r, z + .0085, .041 * r, .043 * r, .026, 0, x * .35, 0), small(ink, x * dx, -.004, z + .0135, .025 * r, .034 * r, .024, 0, x * .35, 0), as(S.GLOW, small('#ffffff', x * dx + .019, .031 * r, z + .028, .0165 * r))[0]); if (n === 1) p.push(as(S.GLOW, small('#ffffff', x * dx - .021, -.03, z + .028, .0095))[0]); }
  }
  const g = merge(p, S.GLOSS); g.userData = { y }; return g;
}
function torso(l, c) {
  const p = [], t = c.top, n = l.top, d = shade(t, .82), legs = c.legs, s = c.skin;
  const base = (col, w = 1) => p.push(put(new T.SphereGeometry(1, N(34), N(26)), col, 0, .16, 0, .235 * w, .27, .2 * w));
  if (n === 2) { base('#fff6e6'); p.push(dome(t, .27, 1.7, 0, .13, 0, .93, .9, .82, Math.PI), put(rbox(.23, .16, .035, .015), t, 0, .22, .185, 1, 1, 1, -.22)); for (const x of [-1, 1]) p.push(pill(t, .024, .24, x * .13, .32, .11, -.75, 0, x * .1), small('#ffd166', x * .085, .28, .192, .024)); }
  else if (n === 3) { base(t); p.push(put(new T.CylinderGeometry(.17, .36, .3, 40), t, 0, .02, 0), put(new T.TorusGeometry(.345, .028, 12, 44), shade(t, 1.6), 0, -.12, 0, 1, 1, 1, Math.PI / 2), ring(shade(t, 1.6), .13, .03, 0, .37, .01, Math.PI / 2, 0, 0)); }
  else if (n === 4) { base(t, 1.03); for (const y of [.05, .17, .29]) p.push(put(new T.TorusGeometry(.232 * Math.sqrt(1 - Math.pow((y - .16) / .285, 2)), .024, 12, 44), '#fff6e6', 0, y, 0, 1.03, .88, 1, Math.PI / 2)); }
  else { base(t, n === 1 || n === 5 ? 1.08 : 1); }
  if (n === 0) p.push(put(star(.07, .015), shade(t, 1.7), 0, .19, .193));
  if (n === 1) p.push(ring(d, .16, .055, 0, .375, -.03, Math.PI / 2 + .25, 0, 0), put(rbox(.21, .11, .05, .024), d, 0, .08, .2, 1, 1, 1, .16), ...[-1, 1].map(x => pill('#fff6e6', .011, .1, x * .05, .29, .2, -.35, 0, 0)));
  if (n === 5) p.push(put(new T.CylinderGeometry(.2, .32, .28, 40), t, 0, .04, 0), ring(d, .15, .045, 0, .38, 0, Math.PI / 2, 0, 0), ...[.05, .17, .28].map(y => small('#fff6e6', 0, y, .245 - y * .1, .026)));
  if (n === 6) p.push(ring('#fff6e6', .13, .032, 0, .375, .01, Math.PI / 2 + .1, 0, 0), ...[.08, .2, .31].map(y => small('#fff6e6', 0, y, .212 - Math.abs(y - .16) * .25, .02)), ...[0, 1, 2, 3, 4, 5].map(i => small(shade(t, 1.55), Math.sin(i * 1.05 + .5) * .22, .1 + (i % 2) * .15, Math.cos(i * 1.05 + .5) * .185, .03)));
  if (n !== 3 && n !== 5) p.push(ball(legs, 0, -.035, 0, .205, .12, .175));
  const cloth = p.length, k = l.kind; for (const q of p) q.s = q.c === '#ffd166' ? S.METAL : CLOTH[n];
  if (k === 1) p.push(pill(s, .045, .34, 0, .05, -.34, -.95, 0, 0), pill(s, .045, .13, 0, .26, -.5, -.1, 0, 0));
  if (k === 2) p.push(ball('#fff', 0, .02, -.24, .1, .1, .1));
  if (k === 3) p.push(small(s, 0, .03, -.22, .07));
  if (k === 4) p.push(ball(s, 0, .06, -.38, .13, .13, .25, .45), ball('#fff4e2', 0, .17, -.56, .1, .1, .13, .55));
  if (k === 6) p.push(ball(s, 0, 0, -.32, .035, .12, .24, .2));
  if (k === 7) p.push(cone(s, .1, .2, 0, .07, -.26, -2, 0, 0));
  for (let i = cloth; i < p.length; i++) p[i].s = body(l);
  const e = c.extra, ed = shade(e, .8);
  made(p, EXTRAS[l.extra], () => {
  if (l.extra === 3) p.push(ring(e, .165, .066, 0, .39, .01, Math.PI / 2, 0, 0), put(new T.CapsuleGeometry(.06, .2, 4, 10), ed, .1, .25, .215, 1, 1, .5, -.1, 0, .1));
  if (l.extra === 4) p.push(put(new T.CapsuleGeometry(.17, .14, 6, 16), e, 0, .2, -.27, 1, 1, .72), put(new T.CapsuleGeometry(.1, .05, 5, 12), ed, 0, .12, -.4, 1, .8, .5), ...[-1, 1].map(x => ring(ed, .12, .022, x * .13, .22, .04, 0, Math.PI / 2, 0)));
  if (l.extra === 5) for (const x of [-1, 1]) p.push(ball(shade(e, 1.55), x * .33, .36, -.24, .25, .17, .025, 0, x * .5, x * .55), ball(shade(e, 1.3), x * .27, .13, -.22, .17, .12, .025, 0, x * .5, -x * .4));
  if (l.extra === 6) p.push(put(new T.CylinderGeometry(.15, .36, .58, 36, 3, true, Math.PI * .58, Math.PI * .84), e, 0, .11, .0), put(new T.CylinderGeometry(.145, .35, .575, 36, 3, true, Math.PI * .58, Math.PI * .84).scale(-1, 1, 1), ed, 0, .11, .0), ring(e, .14, .035, 0, .39, 0, Math.PI / 2, 0, 0));
  if (l.extra === 7) p.push(put(new T.CylinderGeometry(.17, .17, .08, 32), e, .07, .1, -.27, 1, 1, 1, Math.PI / 2), put(new T.CylinderGeometry(.125, .125, .08, 32), e, -.05, .28, -.27, 1, 1, 1, Math.PI / 2), tube('#5d3a26', .04, .04, .09, .035, .15, -.28, Math.PI / 2, 0, 0), put(rbox(.05, .46, .04, .015), '#8a5a44', -.22, .52, -.27, 1, 1, 1, 0, 0, .58), put(rbox(.09, .13, .05, .02), '#5d3a26', -.35, .71, -.27, 1, 1, 1, 0, 0, .58));
  });
  return merge(p);
}
const arm = (l, c) => { const sl = l.top === 0 || l.top === 3 ? .1 : .2, t = l.top === 2 ? '#fff6e6' : c.top; return merge([pill(c.skin, .056, .2, 0, -.13, 0), as(CLOTH[l.top], put(new T.CapsuleGeometry(.074, sl * .7, N(7), N(18)), t, 0, -.04 - sl * .32, 0), ring(shade(t, .84), .066, .014, 0, -.085 - sl * .66, 0, Math.PI / 2)), ball(c.skin, 0, -.27, 0, .075, .078, .072), ball(c.skin, 0, -.25, .058, .028, .04, .028)], body(l)); };
const leg = (l, c) => { const bare = l.top === 3 || l.top === 5, shoe = l.top === 6 ? '#fff6e6' : shade(c.legs, l.top === 5 ? 1 : .66), st = l.top === 5 ? S.GLOSS : l.top === 6 ? S.FUR : S.MATTE; return merge([as(bare ? body(l) : S.WEAVE, pill(bare ? c.skin : l.top === 6 ? c.top : c.legs, .078, .1, 0, -.09, 0)), as(st, ball(shoe, 0, -.195, .035, .097, .072, .137)), as(S.MATTE, ball('#fff4e6', 0, -.236, .036, .1, .03, .141)), l.top === 6 ? null : as(S.WEAVE, [0, 1].map(i => pill('#fff4e6', .008, .055, 0, -.143 + i * -.012, .085 + i * .032, 0, 0, Math.PI / 2)))]); };

/* ---- The avatar ---- */
const JOINTS = ['y', 'lean', 'turn', 'roll', 'hx', 'hy', 'hz', 'alx', 'alz', 'arx', 'arz', 'llx', 'lrx', 'llz', 'lrz', 'sq', 'sway'];
function make(look) {
  const g = new T.Group(), hip = new T.Group(), hd = new T.Group(), limbs = {}, j = {};
  g.add(hip); hip.add(hd); hd.position.y = .78;
  const add = (parent, name) => { const m = new T.Mesh(new T.BufferGeometry(), mat); m.castShadow = m.receiveShadow = true; parent.add(m); limbs[name] = m; return m; };
  add(hip, 'torso'); add(hd, 'head'); add(hd, 'eyes'); add(hip, 'al').position.set(-.215, .31, 0); add(hip, 'ar').position.set(.215, .31, 0); add(hip, 'll').position.set(-.105, -.02, 0); add(hip, 'lr').position.set(.105, -.02, 0);
  limbs.eyes.castShadow = false;
  JOINTS.forEach(k => { j[k] = 0; });
  const a = { group: g, hip, head: hd, limbs, j, blink: 2 + Math.random() * 3, look: null };
  dress(a, look);
  return a;
}
function dress(a, look) {
  const l = clean(look), key = JSON.stringify(l);
  if (a.key === key) return;
  a.key = key; a.look = l;
  const c = { skin: (l.kind ? FURS : SKINS)[l.skin], hair: HAIRS[l.hairc], top: COLORS[l.topc], legs: COLORS[l.legc], hat: COLORS[l.hatc], extra: COLORS[l.extrac] };
  const geo = { torso: torso(l, c), head: head(l, c), eyes: eyes(l), al: arm(l, c), ar: arm(l, c), ll: leg(l, c), lr: leg(l, c) };
  for (const k in geo) { a.limbs[k].geometry.dispose(); a.limbs[k].geometry = geo[k]; }
  a.limbs.eyes.position.y = geo.eyes.userData.y;
}
function dispose(a) { for (const k in a.limbs) a.limbs[k].geometry.dispose(); a.group.removeFromParent(); }

const { sin, cos, PI, abs, max, min, floor, exp } = Math;
// Where every joint should be. t: seconds; b: beats so far (whole numbers land on the beat); v: walking speed 0..1.
const POSES = {
  idle: (o, t, b, v, bop) => { o.y = sin(t * 2.2) * .008 + bop * abs(sin(b * PI)) * .035; o.hz = bop * sin(b * PI) * .07; o.hx = bop * .05 * cos(b * PI * 2); o.alz = -.16 - sin(t * 2.2) * .03; o.arz = .16 + sin(t * 2.2) * .03; },
  walk: (o, t, b, v, bop, w) => { const s = sin(w), c = cos(w); o.y = abs(c) * .055 * v; o.llx = s * .95 * v; o.lrx = -s * .95 * v; o.alx = -s * .85 * v; o.arx = s * .85 * v; o.alz = -.22; o.arz = .22; o.lean = .1 * v; o.roll = c * .05 * v; o.hz = -c * .04 * v; },
  air: (o, t) => { o.alz = -2.1 + sin(t * 22) * .25; o.arz = 2.1 - sin(t * 22) * .25; o.llx = .4; o.lrx = -.35; o.hx = -.15; },
  sit: (o, t, b, v, bop) => { o.y = -.1; o.llx = -1.45 + bop * sin(b * PI) * .16; o.lrx = -1.45 - bop * sin(b * PI) * .16; o.alx = -.45; o.arx = -.45; o.alz = -.1; o.arz = .1; o.lean = -.05; o.hz = bop * sin(b * PI) * .1; o.hx = -.05 + sin(t * 1.1) * .03; },
  wave: (o, t) => { o.arz = 2.6 + sin(t * 11) * .35; o.alz = -.2; o.hz = -.12; o.y = abs(sin(t * 5)) * .03; },
  cheer: (o, t) => { const k = abs(sin(t * 7)); o.y = k * .2; o.alz = -2.6 + k * .4; o.arz = 2.6 - k * .4; o.llx = .2 * k; o.lrx = -.2 * k; o.hx = -.15; },
  fish: (o, t) => { o.y = sin(t * 2.2) * .008; o.arx = -1.15 + sin(t * 1.3) * .04; o.arz = .06; o.alx = -.95 + sin(t * 1.3) * .04; o.alz = .32; o.hx = .14; o.lean = .03; },        // holding a rod out over the water (fishing.js)
  // On the ice (winter.js): pushing off one foot then the other, coasting with the arms out, a spin in the air.
  skate: (o, t, b, v, bop, w) => { const s = sin(w * .55); o.y = -.05 + abs(s) * .015; o.lean = .3 * min(1, v + .3); o.sway = s * .07; o.roll = -s * .1; o.llx = max(0, s) * .85; o.lrx = max(0, -s) * .85; o.alx = -s * .7; o.arx = s * .7; o.alz = -.45; o.arz = .45; o.hx = -.2; o.hz = s * .05; },
  glide: (o, t) => { o.y = -.03; o.lean = .2; o.alz = -1.15 + sin(t * 1.6) * .06; o.arz = 1.15 + sin(t * 1.6) * .06; o.lrx = .55; o.hx = -.15; o.roll = sin(t * 1.6) * .03; },
  spin: o => { o.y = .04; o.alx = -1.3; o.arx = -1.3; o.alz = -.35; o.arz = .35; o.lrx = .3; o.hx = -.1; },
  // A snow angel (winter.js): flat on the back in the snow, arms and legs sweeping out and in. w: the sweep so far.
  angel: (o, t, b, v, bop, w) => { const k = .5 - .5 * cos(w); o.y = -.1; o.lean = -1.52; o.alz = -.3 - k * 1.95; o.arz = .3 + k * 1.95; o.alx = .12; o.arx = .12; o.llz = -.04 - k * .5; o.lrz = .04 + k * .5; o.hx = -.12 + sin(t * .9) * .04; },
  // Holding a sparkler up (fireworks.js), drawing loops in the air: on the beat when there's music.
  spark: (o, t, b, v, bop) => { const q = bop > .25 ? b * PI * .5 : t * 2.6; o.y = sin(t * 2.2) * .008 + bop * abs(sin(b * PI)) * .03; o.arx = -.55 + sin(q * 2) * .45; o.arz = 1.85 + sin(q) * .4; o.alz = -.18; o.hx = -.1 + sin(q * 2) * .05; o.hz = -.06; o.sway = sin(q) * .03; },
  // Writing with it (photo.js): the arm goes where the pen is (a.pen: the arm's two angles, worked out there).
  draw: (o, t, b, v, bop, w, a) => { const q = a.pen || { x: -1, z: 1 }; o.arx = q.x; o.arz = q.z; o.alz = -.2; o.y = sin(t * 2.2) * .006; o.hx = -.06; },
  sparkto: (o, t) => { o.y = sin(t * 2.2) * .008; o.arx = -1.45 + sin(t * 5) * .06; o.arz = .22 + sin(t * 3.1) * .05; o.alz = -.2; o.lean = .07; o.hx = .06; },     // holding it out to a friend's
  sleep: (o, t) => { o.y = -.12; o.llx = -1.45; o.lrx = -1.45; o.alz = -.1; o.arz = .1; o.alx = -.3; o.arx = -.3; o.hx = .32 + sin(t * 1.5) * .05; o.hz = .2; o.lean = .06; },
  // Playing in the band (band.js): a.band.since is how long ago the last note was hit (s), .lane which, .miss how long
  // ago one was missed, .star a big moment. Drums sitting, sticks coming down on each note; guitar and bass strumming
  // with the other hand along the neck; keys with both hands down on the keyboard.
  band0: (o, t, b, v, bop, w, a) => { const q = a.band || {}, k = exp(-max(0, q.since ?? 9) * 14), l = q.lane | 0, up = 1 - k; o.y = -.1; o.llx = -1.45; o.lrx = -1.45 + (l === 0 ? k * .3 : 0); o.alz = -.25; o.arz = .25 + (l === 3 ? .7 * (1 - up * .5) : 0);
    o.alx = -.75 - (l === 1 ? up * .55 : .35) - (l === 0 ? (1 - k) * .1 : 0); o.arx = -.75 - (l === 2 || l === 3 ? up * .55 : .35); o.hx = .08 + bop * abs(sin(b * PI)) * .14 + (q.star ? abs(sin(b * PI)) * .2 : 0) + exp(-(q.miss ?? 9) * 3) * .2; o.hz = sin(b * PI) * .06 * bop; o.lean = .06; },
  band1: (o, t, b, v, bop, w, a) => POSES.band2(o, t, b, v, bop * .7, w, a, .6),
  band2: (o, t, b, v, bop, w, a, soft = 1) => { const q = a.band || {}, k = exp(-max(0, q.since ?? 9) * 11), l = q.lane | 0, s = sin(b * PI); o.y = bop * abs(s) * .03; o.sway = s * .03 * bop; o.arx = -.55 - k * .35 * soft; o.arz = .45 - k * .2; o.alx = -1.15 + l * .06; o.alz = -.55 - l * .09;
    o.lean = q.star ? -.14 : .04; o.hx = q.star ? -.2 + abs(s) * .45 : .1 + bop * abs(s) * .08 + exp(-(q.miss ?? 9) * 3) * .22; o.hz = -.12 + s * .05; o.llx = q.star ? max(0, s) * -.25 : 0; },
  band3: (o, t, b, v, bop, w, a) => { const q = a.band || {}, k = exp(-max(0, q.since ?? 9) * 14), l = q.lane | 0, s = sin(b * PI); o.y = bop * abs(s) * .025; o.alx = -1.05 + (l < 2 ? k * .22 : 0); o.arx = -1.05 + (l >= 2 ? k * .22 : 0); o.alz = .05 + (l === 0 ? -.12 : 0); o.arz = -.05 + (l === 3 ? .12 : 0);
    o.hx = .18 + bop * abs(s) * .1 + exp(-(q.miss ?? 9) * 3) * .2; o.hz = s * .08 * bop; o.sway = s * .03 * bop; o.lean = q.star ? -.1 : .05; },
  // The mic: one hand holds it up to the mouth, the other reaches out on each note, and up while a long one is held.
  band4: (o, t, b, v, bop, w, a) => { const q = a.band || {}, k = exp(-max(0, q.since ?? 9) * 9), s = sin(b * PI), hold = q.hold ? 1 : 0; o.y = bop * abs(s) * .035; o.sway = s * .04 * bop; o.arx = -2.5; o.arz = -.3;
    o.alx = -.35 - k * .55 - hold * .9; o.alz = -.35 - k * .35 - hold * .55; o.hx = q.star ? -.22 + abs(s) * .3 : -.06 - hold * .12 + exp(-(q.miss ?? 9) * 3) * .22; o.hz = s * .07 * bop; o.lean = q.star || hold ? -.1 : .03; o.llx = q.star ? max(0, s) * -.25 : 0; },
  // The bop
  dance1: (o, t, b) => { const k = abs(sin(b * PI)), s = sin(b * PI); o.y = k * .11 - .03; o.sq = (1 - k) * .1; o.sway = s * .09; o.roll = -s * .1; o.hz = s * .16; o.alz = -.9 - k * .5; o.arz = .9 + k * .5; o.alx = -.6 * k; o.arx = -.6 * k; },
  // Hands in the air
  dance2: (o, t, b) => { const s = sin(b * PI); o.y = abs(s) * .07; o.sway = s * .12; o.roll = -s * .13; o.alz = -2.7 + s * .38; o.arz = 2.7 + s * .38; o.hz = s * .14; o.hx = -.15; o.llx = max(0, s) * -.35; o.lrx = max(0, -s) * -.35; },
  // The twirl
  dance3: (o, t, b) => { const q = b % 4, e = q < 2 ? 0 : (q - 2) / 2, s = e * e * (3 - 2 * e); o.turn = s * PI * 2; o.y = abs(sin(b * PI)) * .08; o.alz = -1.5 - sin(b * PI) * .25; o.arz = 1.5 - sin(b * PI) * .25; o.hz = sin(b * PI) * .1; o.llx = q < 2 ? sin(b * PI) * .4 : .1; o.lrx = -o.llx; },
  // The robot
  dance4: (o, t, b) => { const i = floor(b * 2) % 8, z = min(1, (b * 2 % 1) * 5), L = [[-1.5, 0], [-1.5, -1.5], [0, -1.5], [-2.8, 0], [-1.5, -2.8], [0, -2.8], [-2.8, -2.8], [0, 0]], A = L[(i + 7) % 8], B = L[i]; o.alx = A[0] + (B[0] - A[0]) * z; o.arx = A[1] + (B[1] - A[1]) * z; o.alz = -.15; o.arz = .15; o.hy = (i % 4 < 2 ? .5 : -.5) * z; o.turn = (i % 4 < 2 ? -.25 : .25); o.y = -.02 + (1 - z) * .03; },
  // The wiggle
  dance5: (o, t, b) => { const s = sin(b * PI * 2), k = sin(b * PI); o.sway = s * .1; o.roll = s * .17; o.hz = -s * .2; o.turn = k * .35; o.alz = -1 + s * .5; o.arz = 1 + s * .5; o.alx = -.8; o.arx = -.8; o.y = -.05 + abs(s) * .025; },
  // Jumping jacks for joy
  dance6: (o, t, b) => { const k = abs(sin(b * PI)), i = floor(b) % 2 ? 1 : -1; o.y = k * .3; o.sq = max(0, .14 - k * .5); o.alz = -.5 - k * 2.2; o.arz = .5 + k * 2.2; o.llx = k * .5 * i; o.lrx = -k * .5 * i; o.hx = -.12 * k; },
};
const goal = {};
function pose(a, name, dt, t, beat, bop = 1, speed = 0, stride = 0) {
  for (const k of JOINTS) goal[k] = 0;
  (POSES[name] || POSES.idle)(goal, t, beat, speed, bop, stride, a);
  const j = a.j, fast = 1 - Math.exp(-dt * (name === 'draw' ? 30 : name === 'walk' || name === 'dance4' || name.startsWith('band') ? 24 : 15));
  // A twirl ends where it began: no unwinding.
  if (abs(goal.turn - j.turn) > PI) j.turn += goal.turn > j.turn ? PI * 2 : -PI * 2;
  for (const k of JOINTS) j[k] += (goal[k] - j[k]) * fast;
  const L = a.limbs, h = a.hip;
  h.position.set(j.sway, .27 + j.y, 0); h.rotation.set(j.lean, j.turn, j.roll); h.scale.set(1 + j.sq * .5, 1 - j.sq, 1 + j.sq * .5);
  a.head.rotation.set(j.hx, j.hy, j.hz);
  L.al.rotation.set(j.alx, 0, j.alz); L.ar.rotation.set(j.arx, 0, j.arz); L.ll.rotation.set(j.llx, 0, j.llz); L.lr.rotation.set(j.lrx, 0, j.lrz);
  a.blink -= dt;
  const shut = name === 'sleep' ? .12 : a.blink < 0 ? .1 : 1;
  if (a.blink < -.12) a.blink = 1.6 + Math.random() * 4;
  L.eyes.scale.y += (shut - L.eyes.scale.y) * min(1, dt * 40);
}

window.AXAvatar = { CHOICES, COLORS, size, clean, random, fromName, make, dress, dispose, pose,
  DANCES: [['dance1', 'Bop'], ['dance2', 'Hands up'], ['dance3', 'Twirl'], ['dance4', 'Robot'], ['dance5', 'Wiggle'], ['dance6', 'Jump']] };
})();
