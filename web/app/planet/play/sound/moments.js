/* Axdio — The planet: what happens in the story and on the way is heard without anybody asking for it: another region begins
   (in the voice of its great instrument), a quest begins or is done, somebody comes or goes. */
const GREETING = { horn: ['horn', 2], harpa: ['harp', 4], chimes: ['glass', 5], carillon: ['bell', 4], drum: ['skin', 3], light: ['organ', 3], crescent: ['choir', 4], elder: ['breath', 4] };
export class Moments {
  constructor(s) { this.s = s; this.offs = null; this.at = -99; }
  open(w) {
    const s = this.s, on = (n, fn) => this.offs.push(w.on(n, fn)); this.offs = [];
    on('region', ({ region, was }) => { if (!was || w.still || w.time - this.at < 40) return; this.at = w.time; const [id, octave] = GREETING[region.great] || GREETING.carillon; s.play('region', { id, octave }); });
    on('quest', x => { s.play(x?.done ? 'quest-done' : 'quest'); });
    on('won', () => s.play('won')); on('ride', x => { if (!x) s.play('needle-up'); });
  }
  frame(dt, s) { if (!this.offs && s.w.on) this.open(s.w); }
  shut() { for (const f of this.offs || []) f(); this.offs = []; }
}
