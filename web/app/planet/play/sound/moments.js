/* Axdio — The planet: what happens in the story and on the way is heard without anybody asking for it: another region begins
   (in the voice of its great instrument), a quest is taken on or done, something is won. And what will be heard soon is
   made before it's needed: the first moments of a story, and everything of a great instrument that's about to wake. */
const GREETING = { horn: ['horn', 2], harpa: ['harp', 4], chimes: ['glass', 5], carillon: ['bell', 4], drum: ['skin', 3], light: ['organ', 3], crescent: ['choir', 4], elder: ['breath', 4] };
const COMING = ['step-done', 'take', 'gift', 'count', 'gate', 'hit', 'miss', 'quest', 'find', 'bell', 'quest-done'];
export class Moments {
  constructor(s) { this.s = s; this.offs = null; this.at = -99; this.wait = 2; this.i = 0; this.last = ''; }
  open(w) {
    const s = this.s, on = (n, fn) => this.offs.push(w.on(n, fn)); this.offs = [];
    on('region', ({ region, was }) => { if (!was || w.still || w.time - this.at < 40) return; this.at = w.time; const [id, octave] = GREETING[region.great] || GREETING.carillon; s.play('region', { id, octave }); });
    on('quest', x => { if (x?.done) s.play('quest-done'); }); on('track', id => { if (id && w.story?.state(id) === 'new') s.play('quest'); });
    // Who plays a table hears it from there.
    on('won', () => { if (!s.since('win', 900)) s.play('won'); }); on('ride', x => { if (!x) s.play('needle-up'); });
  }
  frame(dt, s) {
    const w = s.w; if (!this.offs && w.on) this.open(w); if ((this.wait -= dt) > 0) return; this.wait = .6; if (this.i < COMING.length) { s.ready(COMING[this.i++]); return; }
    const S = w.story, step = S?.s?.on && S.step?.(), key = step?.kind === 'wake' ? step.key : ''; if (key && key !== this.last) s.wakes(key); this.last = key;
  }
  shut() { for (const f of this.offs || []) f(); this.offs = []; }
}
