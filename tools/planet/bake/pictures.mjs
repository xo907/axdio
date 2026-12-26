/* Which pictures to make of a bake, to look at: --pics=folder, --only=a word or several with | between them. */
import { V3, at, toward } from '/web/app/planet/core/math.js';
import { sheet } from './view.mjs';
export async function pictures(dir, world, { places, D }, only) {
  const { meadow: M, forest: F, peaks: P, snow: W, moon: N, gold: G, desert: E, sea: S } = D.maps, want = k => !only || k.match(new RegExp(only));
  const posts = Object.values(places).filter(p => p.kind !== 'view').map(p => ({ d: p.d, tall: p.kind === 'instrument' ? 22 : 5, wide: p.kind === 'instrument' ? 2.4 : .6 }));
  if (want('map')) world.map(`${dir}/map.png`, 1600);
  for (const k of Object.keys(D.maps)) if (want('c-' + k)) { const c = D.maps[k](0, 0), f = k === 'meadow' ? new V3(1, 0, 0) : toward(c, at(0, 0)); world.chart(`${dir}/c-${k}.png`, c, f, k === 'sea' ? 520 : 340, 900); }
  // Sheets of views: [from, towards, eye height]
  const V = {
    town: [[M(0, 0), M(-300, 0), 1.7], [M(0, 0), M(300, 0), 1.7], [M(0, 0), M(0, 300), 1.7], [M(0, 0), M(0, -300), 1.7], [M(-50, 0), M(300, 0), 30], [M(50, 0), M(-300, 0), 30]],
    meadow: [[M(-150, -60), M(0, 0), 1.7], [M(150, 60), M(300, 0), 1.7], [M(78, 118), M(0, 0), 3], [M(-20, -192), M(-80, 0), 1.7], [M(250, -100), M(860, 100), 1.7], [M(-228, 8), M(-500, 40), 1.7]],
    peaks: [[P(0, 330), P(0, 0), 1.7], [P(34, 112), P(0, 0), 1.7], [P(-128, -30), P(-60, 0), 1.7], [P(-300, 150), P(0, 0), 20], [P(-60, -3), P(62, 12), 3], [P(120, -330), P(60, 0), 6]],
    forest: [[F(0, 26), F(0, -60), 1.7], [F(-110, 50), F(0, 0), 1.7], [F(104, 20), F(140, -6), 1.7], [F(0, 200), F(0, 0), 30], [F(-60, -160), F(0, 0), 5], [F(170, 60), P(0, 0), 1.7]],
    snow: [[W(-20, -80), W(0, 100), 1.7], [W(-96, 60), W(-300, 0), 1.7], [W(-60, 138), W(-260, 40), 1.7], [W(0, -330), W(0, 0), 4], [W(92, -72), W(0, 0), 1.7], [W(0, 0), P(0, 0), 20]],
    moon: [[N(6, 40), N(0, -100), 1.7], [N(-130, 90), N(0, -40), 2], [N(60, -160), N(0, 0), 1.7], [N(130, 60), N(-200, -60), 10], [N(-330, 20), N(0, 0), 1.7], [N(0, -250), N(0, 0), 30]],
    gold: [[G(0, 0), G(300, 60), 1.7], [G(120, 60), G(0, 0), 1.7], [G(-130, 160), G(60, -60), 1.7], [G(-110, -170), G(0, 0), 1.7], [G(-250, 0), P(0, 0), 1.7], [G(200, -160), G(0, 0), 30]],
    desert: [[E(-30, 30), E(110, 90), 2], [E(120, 90), E(-30, 20), 1.7], [E(-10, 172), E(20, 140), 1.7], [E(-130, -80), E(-30, 20), 1.7], [E(-200, -200), E(0, 0), 20], [E(200, -40), E(0, 100), 1.7]],
    sea: [[at(41.5, 213.5), S(0, 200), 1.7], [at(38, 206), at(55, 214), 25], [S(120, -10), S(-60, 200), 1.7], [at(35, 172), M(0, 0), 3], [S(-200, 0), S(0, 200), 40], [S(300, 100), S(0, 100), 30]],
  };
  for (const k in V) if (want('v-' + k)) sheet(`${dir}/v-${k}.png`, V[k].map(([d, to, eye]) => world.look('', d, toward(d, to), { eye, posts, w: 760, hgt: 380, fov: 72 })), 760, 380, 2);
}
