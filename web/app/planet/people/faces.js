/* Axdio — The planet: which faces there are. Eyes, brows, mouths and everything painted on are numbers for the shader in
   face.js; faceOf(look, kind) puts them together. Free of three.js. */
const { min, max } = Math;
// r: how wide and high compared to the kind's own eyes; top, low: how far the lids are open; tilt: outer corners up; iris: its size, pupil: its share, shape: 0 round, 1 slit, 2 lying, 3 star, 4 heart; toy: a painted toy's eye.
export const EYES = {
  round: { name: 'Round' }, almond: { name: 'Almond', r: [1.12, .9], top: .72, low: .68, tilt: .13, iris: .88 }, big: { name: 'Sparkling', r: [1.14, 1.12], top: .88, iris: .95, pupil: .54 }, gentle: { name: 'Gentle', r: [1.06, .98], top: .74, low: .84, tilt: -.1 }, sleepy: { name: 'Sleepy', top: .38, low: .82, crease: .8, tilt: -.06 }, dreamy: { name: 'Dreamy', top: .52, low: .8, crease: .9, tilt: -.16, iris: .92, pupil: .52 },
  narrow: { name: 'Narrow', r: [1.12, .86], top: .56, low: .52, tilt: .08 }, foxy: { name: 'Foxy', r: [1.14, .92], top: .7, low: .62, tilt: .21, iris: .88 }, wide: { name: 'Wide awake', r: [1.05, 1.1], top: 1, low: .96, iris: .64, pupil: .5 }, toy: { name: 'Buttons', r: [.72, .82], top: 1, low: 1, iris: 1.45, pupil: .66, toy: 1, lash: .05, crease: 0 }, sunny: { name: 'Sunny', shut: 1, arc: .4, lash: .2 }, calm: { name: 'Calm', shut: 1, arc: -.45, lash: .17 },
};
export const LASHES = { none: 'None', three: 'Long', wing: 'Winged', five: 'Very long' }; const LASH = ['none', 'three', 'wing', 'five'];
export const PUPILS = { round: 'Round', slit: 'Slits', lying: 'Lying', star: 'Stars', heart: 'Hearts' }; const PUPIL = ['round', 'slit', 'lying', 'star', 'heart'];
// w: half width, t: thickness, arch, tilt (outer end up), end: how thick the outer end is, up: how high
export const BROWS = { soft: { name: 'Soft', w: .05, t: .0078, arch: .017, tilt: -.004, end: .25 }, thin: { name: 'Thin', w: .05, t: .0044, arch: .02, tilt: -.002, end: .3 }, bushy: { name: 'Bushy', w: .055, t: .0125, arch: .012, tilt: -.002, end: .5 }, straight: { name: 'Straight', w: .05, t: .0084, arch: .003, tilt: .002, end: .35 }, bold: { name: 'Bold', w: .055, t: .0105, arch: .012, tilt: .014, end: .2 }, round: { name: 'Rounded', w: .045, t: .0076, arch: .03, tilt: -.006, end: .4, up: .006 }, short: { name: 'Short', w: .02, t: .0095, arch: .004, tilt: 0, end: .8, up: .008 }, none: { name: 'None', on: 0 } };
// w: half width, line, kind: 1 a cat's, lips: how full, smile: how it is at rest
export const MOUTHS = { smile: { name: 'Smile', w: .045, line: .0028, lips: .1, smile: .5 }, wide: { name: 'Wide smile', w: .064, line: .003, lips: .1, smile: .62 }, small: { name: 'Small', w: .026, line: .0028, lips: .15, smile: .3 }, grin: { name: 'Grin', w: .052, line: .0028, lips: .05, smile: .7, grin: .8 }, lips: { name: 'Full lips', w: .04, line: .0024, lips: .75, smile: .35 }, smirk: { name: 'Smirk', w: .044, line: .0029, lips: .1, smile: .4, skew: .16 }, cat: { name: 'Kitten', w: .042, line: .0028, lips: 0, smile: .55, kind: 1 }, laugh: { name: 'Laughing', w: .05, line: .0026, lips: .05, smile: .9, open: .55 }, shy: { name: 'Shy', w: .03, line: .003, lips: .05, smile: .15 } };
export const PAINTS = { none: 'None', star: 'Star', heart: 'Heart', stripes: 'Stripes', whiskers: 'Whiskers', note: 'Note', rainbow: 'Rainbow', band: 'Band', dots: 'Dots', bolt: 'Bolt' }; const PAINT = Object.keys(PAINTS);

// All the numbers for the shader: { uEyeA: [..], ... }, and how the face is at rest (person.js moves it from there).
export function faceOf(l, kind) {
  const F = kind.face, e = l.eyes || {}, own = kind.eyes || {}, usual = { r: [1, 1.02], top: .8, low: .88, tilt: .05, iris: .9, pupil: .5, toy: 0, lash: .135, crease: .5 }, E = EYES[e.id] && e.id !== own.id ? { ...usual, ...EYES[e.id] } : { ...usual, ...EYES[own.id], ...own }, big = 1 + (e.size || 0) * .16, B = { ...BROWS.soft, ...kind.brows, ...BROWS[l.brows?.id] }, m = { ...MOUTHS.smile, ...kind.mouth, ...MOUTHS[l.mouth?.id] }, c = l.cheeks || {}, shape = max(0, PUPIL.indexOf(e.pupil ?? own.shape ?? 'round'));
  const x = F.eye[0] * (1 + (e.apart || 0) * .12), y = F.eye[1] + (e.high || 0) * .02, rx = F.r[0] * E.r[0] * big, ry = F.r[1] * E.r[1] * big;
  return {
    set: {
      uEyeA: [x, y, F.eye[2], F.turn], uEyeB: [rx, ry, F.r[2] * (E.toy ? .8 : 1), .97], uEyeC: [E.top, E.low, 0, E.tilt + (e.tilt || 0) * .12], uEyeD: [E.lash, max(0, LASH.indexOf(e.lash ?? own.lash)), E.crease * (F.crease ?? 1), e.shade ? .75 : 0], uIris: [E.iris, E.pupil, shape, E.toy],
      uBrowA: [F.brow[0] + (x - F.eye[0]) * .7, F.brow[1] + (B.up || 0) + max(0, ry - F.r[1]) * .8, B.w, B.t], uBrowB: [B.arch, B.tilt, B.end, B.on ?? 1], uMouthA: [...F.mouth, F.round], uMouthB: [m.w * (F.mouthK ?? 1), m.line, m.kind || 0, l.mouth?.lip ? max(m.lips, .7) : m.lips], uCheekA: [F.cheek[0], F.cheek[1], F.cheek[2], c.blush ?? kind.blushK ?? .3], uMarks: [c.freckles || 0, max(0, PAINT.indexOf(c.paint || 'none')), 0, 0], uNoseA: [0, F.nose ?? .15, .23, .02],
    },
    colour: { uLashC: e.lashC || '#2a1c1c', uShade: e.shade, uLipK: l.mouth?.lip || kind.lip || '#c4685f', uCheekK: c.c || kind.blush || '#f0786a', uPaintK: c.paintC || '#ffffff', uWhite: kind.white || '#f7f3ee' },
    rest: { smile: m.smile, open: m.open || 0, skew: m.skew ?? .03, grin: m.grin || 0, arc: E.arc ?? -.42, blinkL: E.shut || 0, blinkR: E.shut || 0 },
  };
}
