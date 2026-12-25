/* Axdio — The planet: the wardrobe, body part by body part. A piece is a function (M, w): M the workbench (maker.js), w how it's
   worn ({ id, c, p }). What it's made with is in wear.js. */
import { shirt, trousers, collar, patch, band, button, cord, onto, inside, folds, uvLegs, legs, Field, mix, ease } from '/web/app/planet/people/wear.js';
const { sin, abs, max } = Math, BRASS = [214, 160, 82];

export const TOPS = {
  tee(M) { shirt(M, { ease: .013, sleeve: .95, wide: t => .017 + t * .009, hem: -.1, neck: 'crew', boxy: .004, rib: { neck: .013, role: 2 } }); },
};
export const OVERS = {
  denim(M) {
    const S = shirt(M, { slot: 'over', stuff: 'denim', ease: .022, boxy: .007, sleeve: 1.95, wide: t => .024 + .004 * sin(t * 3), hem: .05, neck: 'crew', open: .03, openTop: .026, openLow: .012, sew: 4, seed: 3, thick: .0052, neckHem: { sew: 0 }, coverBy: .03, folds: { gather: 0 }, seams: ({ y01 }) => { const yoke = (x, y, z) => (M.onArm(x, y, z) > 5e-4 ? 1 : y - y01(.8) - abs(x) * .1); return [yoke, (x, y, z) => (M.onArm(x, y, z) > 5e-4 ? 1 : abs(x) - .096 * M.girth + .12 * (y01(.8) - y) + 14 * max(0, yoke(x, y, z)))]; } }), { f, y01, low, cuff } = S, py = y01(.8) + .004, gap = S.cuts[3].g;
    for (const s of [1, -1]) { const px = s * .076 * M.girth, w = .028 * M.girth; patch(M, f, (x, y, z) => (z < 0 ? 1 : inside(x - px, y - py + .031, w, .034, .009)), { slot: 'over', role: 1, stuff: 'denim', sew: 7, up: .0028 }); patch(M, f, (x, y, z) => { const q = abs(x - px); return z < 0 ? 1 : max(inside(x - px, y - py + .008, w + .003, .0165, .006), py - .0245 - y + q * .34); }, { slot: 'over', role: 1, stuff: 'denim', sew: 6, up: .0062, cell: .0135 }); button(M, f, px, py - .0125, { slot: 'over', role: 0, kind: 'rivet', stuff: 'brass', r: .0064, color: BRASS }); }
    band(M, f, low, .034, { slot: 'over', role: 1, stuff: 'denim', sew: 5, up: .0034, also: gap }); band(M, f, cuff, .027, { slot: 'over', role: 1, stuff: 'denim', sew: 5, up: .003, panel: () => 1 });
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) { const y = y01(.13 + i * .235); button(M, f, s * (.03 + .026 * ease(y01(.55), y01(1.05), y) + .012 * ease(y01(.3), S.hemY, y) + .0105), y, { slot: 'over', role: 0, kind: 'rivet', stuff: 'brass', r: .0068, color: BRASS }); }
    collar(M, S, { role: 2, stuff: 'sherpa', stand: .02, fall: .05, gap: .6, point: .014, spread: .3, thick: .0105, lift: .005 });
  },
};
export const LEGS = {
  joggers(M) { const S = trousers(M, { stuff: 'sweat', wide: .02, len: 1.7, rib: { waist: .026, cuff: .026, role: 1 }, tight: .009, top: .13, cuffHem: { sew: 0 }, waistHem: { sew: 0 } }), y = S.top - .012; for (const s of [1, -1]) cord(M, onto(M, S.f, [[s * .012, y, .0032], [s * .017, y - .022, .0032], [s * .02, y - .046, .0032], [s * .021, y - .056, .0045]], .003), { slot: 'legs', role: 2 }); },
};
// A sock: the foot and the leg up to top (as a share of the way down the leg).
export function sock(M, { top = 1.5, stuff = 'cotton', grow = .0035, cuff = .016 } = {}) {
  const R = M.R, b = M.b, f = new Field(), g = M.girth * (1 + b.feet * .16), F = folds(M, { soft: .001, elbow: 0 }), yT = top < 1 ? mix(R.thighL.y, R.shinL.y, top) : mix(R.shinL.y, R.footL.y, top - 1), cut = (x, y) => y - yT;
  legs(f, R, b, { limb: M.kind.limb || 1, grow, from: top - .3, to: 2, n: 3, o: { cell: .02, k: .02 } }); for (const s of ['L', 'R']) { const A = R['foot' + s]; f.ball(A.x, .037 * g, A.z - .012 * g, .038 * g + grow, .038 * g + grow, .043 * g + grow, { cell: .02, k: .025 }); f.ball(A.x, .031 * g, A.z + .05 * g, .043 * g + grow, .031 * g + grow, .064 * g + grow, { cell: .02, k: .03 }); }
  f.bump = F.bump; M.cloth(f, { cuts: [{ g: cut, sew: 0 }], parts: cuff ? [{ g: (x, y, z) => cuff + cut(x, y, z), role: 2, stuff: 'rib' }] : [], uv: uvLegs(M), panel: () => 1, slot: 'socks', stuff, sew: 0 }); M.cover((x, y) => max(cut(x, y), abs(x) - .3) + .014); M.layer('leg', t => (t > top - .1 ? grow : 0));
}
export const SOCKS = { ribbed(M) { sock(M, { top: 1.42, stuff: 'rib' }); } };
