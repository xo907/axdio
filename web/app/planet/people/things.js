/* Axdio — The planet: things people put on: hats, glasses, headphones, scarves, bags, wings, instruments and small friends. */
import { K, mix, ease, TAU } from '/web/app/planet/people/wear.js';
const { sin, cos, PI, hypot, abs, min, max } = Math, BRASS = [222, 178, 104];
// How far the head reaches from its middle at height y (face space) in the direction az (degrees).
export const reach = (M, az, y, pad = 0) => { const a = az * PI / 180, h = M.R.head, k = M.k, c = [h.x, h.y + y * k, h.z - .012 * k], d = [sin(a), 0, cos(a)], q = M.hit(M.head, [c[0] + d[0] * .7, c[1], c[2] + d[2] * .7], [-d[0], 0, -d[2]], .8); return (q ? hypot(q.at[0] - c[0], q.at[2] - c[2]) / k : .25) + pad; };
export const EARS = {
  headphones(M) {
    const k = M.k, s = M.kind.skull, thick = M.hairUp || 0, y0 = .185, x0 = max(s[3] * .985, .2) + thick * .5, topY = s[1] + s[4] + thick + .022, z0 = s[2] - .006, sp = (x, y, z) => M.spot(x, y, z), put = (m, how) => M.put('wear', m, { slot: 'ears', sew: 0, bone: 'head', ...how });
    // the band: a shell outside, padded where it touches
    const n = M.level ? 10 : 18, bandOf = (r, w0, h, from, how) => { const pts = []; for (let i = from; i <= n - from; i++) { const a = mix(-.05, PI + .05, i / n); pts.push([...sp(-cos(a) * (x0 + .02 + r), y0 + .05 + sin(a) * (topY - y0 - .05 + r), z0), w0 * k]); } put(K.tube(pts, 8, { section: K.rounded([[-1, -h], [1, -h], [1, h], [-1, h]], .45, 2, true), up: [-1, 0, 0], capSteps: 2 }), how); };
    bandOf(.0085, .021, .26, 0, { role: 1, stuff: 'plastic' }); bandOf(-.004, .0215, .5, M.level ? 2 : 4, { role: 2, stuff: 'leather' });
    for (const q of [1, -1]) {
      const c = [q * (x0 + .014), y0 + .008, z0 + .004], cup = (m, how) => { K.move(m, { size: k, turn: [0, 0, -q * PI / 2] }); put(K.move(m, { turn: [0, q * .06, q * .05], at: sp(...c) }), how); };
      cup(K.lathe(K.rounded([[.03, -.03], [.064, -.03], [.07, -.016], [.066, -.003], [.03, -.003]], .012, 1), 22), { role: 2, stuff: 'leather' });                                        // the cushion
      cup(K.lathe(K.rounded([[.057, -.004], [.0685, -.004], [.0685, .014], [.061, .026], [.049, .031], [.044, .031]], .006, 2), 24), { role: 1, stuff: 'plastic' });                  // the shell
      cup(K.move(K.tube(K.disc(.0545, 22).map(([a, b]) => [a, 0, b, .0034]), 4, { closed: true }), { at: [0, .0292, 0] }), { role: 0, color: BRASS, stuff: 'brass' });
      cup(K.lathe(K.rounded([[.047, .029], [.047, .034], [.043, .0365], [.019, .0365], [.0175, .038], [0, .038]], .0015, 1), 20), { role: 3, stuff: 'plastic' }); cup(K.lathe([[.0065, .037], [.006, .0405], [0, .0415]], 12), { role: 0, color: BRASS, stuff: 'brass', from: 1 });
      for (const z of [1, -1]) put(K.tube([[...sp(q * (x0 + .026), y0 + .07, z0 + z * .012), .0042 * k], [...sp(q * (x0 + .026), y0 + .053, z0 + z * .048), .0042 * k], [...sp(q * (x0 + .025), y0 + .008, z0 + z * .07), .0046 * k]], 7), { role: 0, color: BRASS, stuff: 'brass', from: 1 });       // the fork that holds it
      put(K.move(K.box(.011 * k, .034 * k, .0165 * k, .0075 * k, 2), { at: sp(q * (x0 + .0255), y0 + .083, z0), turn: [0, 0, q * .06] }), { role: 1, stuff: 'plastic' });
      M.solid((x, y, z) => { const [a, b, e] = M.face(x, y, z); return max(hypot(b - c[1], e - c[2]) - .062, abs(a - c[0] - q * .002) - .028) * k; }, ...sp(...c), .09 * k, { slot: 'ears', role: 1, stuff: 'plastic', bone: 'head' });
    }
    M.solid((x, y, z) => { const [a, b, e] = M.face(x, y, z), r = hypot(a / (x0 + .024), (b - y0 - .05) / (topY - y0 - .045)); return b < y0 + .05 ? 1 : max(abs(r - 1) * .25 - .008, abs(e - z0) - .02) * k; }, ...sp(0, .4, z0), .34 * k, { slot: 'ears', role: 1, stuff: 'plastic', bone: 'head' });
    // hair lies flat under the band and the cups; what would end under a cup ends before it
    M.blocks.push(p => { const [a, b, e] = M.face(...p); return hypot(b - y0 - .008, e - z0 - .004) < .074 && abs(a) > s[3] * .8; });
    M.presses.push(p => { const [a, b, e] = M.face(...p), r = hypot(a, b - .28), on = ease(.13, .026, abs(e - z0)) * (b > y0 + .05 ? 1 : 0), lim = mix(s[3], s[4], ease(0, .24, b - .22)) + .006 + thick * .4; if (on > 0 && r > lim) { const m = mix(1, lim / r, on); return M.spot(a * m, .28 + (b - .28) * m, e); } const d = hypot(b - y0 - .008, e - z0 - .004); if (d < .084 && abs(a) > s[3] * .8) { const m = min(1, (x0 - .016) / max(abs(a), .01)); return M.spot(a * mix(m, 1, ease(.056, .084, d)), b, e); } return p; });
  },
};
export { TAU };
