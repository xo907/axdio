/* Axdio — The planet: what one hears of getting about: the record hums, climbing through the notes of the song as it gets
   faster, and scratches in sharp turns; air rushes by when gliding, falling and riding. */
const { abs, max, min, PI, atan2 } = Math, LADDER = [0, 2, 3, 5, 7, 8, 10], SOUR = 1.15;
export class Moves {
  constructor(s) { this.s = s; this.hum = this.air = null; this.way = 0; this.was = null; this.rung = 0; }
  frame(dt, s) {
    const w = s.w, m = w.walk, music = w.music; if (!m) return; const ride = m.mode === 'ride' && w.riding, v = m.mode === 'held' ? 0 : m.speed ?? m.v.length(), fall = m.mode === 'air' ? max(0, -m.vy - 6) : 0; this.hum ||= s.loop('hum'); this.air ||= s.loop('rush');
    if (ride) { const at = min(LADDER.length - 1, v / 15 * (LADDER.length - 1)); if (abs(at - this.rung) > .7) this.rung = Math.round(at); this.hum.set({ vol: .22 + .5 * min(1, v / 15), hz: music.note(LADDER[this.rung], 2) }); } else this.hum.set({ vol: 0 });
    const glide = m.mode === 'glide', wind = glide ? .25 + min(1, v / 14) * .55 + min(.3, max(0, -m.vy) * .05) : ride ? max(0, v - 6) / 9 * .3 : m.mode === 'dive' ? .12 + v * .04 : min(.8, fall * .06); this.air.set({ vol: wind, rate: .7 + min(1.1, (v + fall) / 22) });
    // How fast the way one rides turns.
    if (ride && v > 7) { const f = m.f, u = this.was; if (u) { const c = f.x * u.x + f.y * u.y + f.z * u.z, a = abs(atan2(Math.sqrt(max(0, 1 - c * c)), c)) / max(dt, .004); this.way += (a - this.way) * min(1, dt * 7); if (this.way > SOUR + .06 * (15 - v) && this.way < PI * 4) { this.way = 0; s.play('scratch', { at: w.me.p, vol: min(1, v / 14) }); } } (this.was ||= f.clone()).copy(f); } else { this.was = null; this.way = 0; }
  }
}
