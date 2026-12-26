/* Axdio — The planet: all single sounds, fetched (assets/snd, cuts.js) or worked out (make.js, in a worker) when they're first
   wanted, and kept from then on.
     bank.ask(name, fn)      fn({ hz, loop, takes: [{ b, from, long }] }) at once when it's here, or as soon as it is
     bank.name(kind, hz)     which one to ask for so that it's bent by half an octave at most: 'bell', 700 -> 'bell@784' */
import { url } from '/web/app/planet/core/assets.js';
import { CUTS, LEAD, TAIL } from '/web/app/planet/play/sound/cuts.js';
import { made } from '/web/app/planet/play/sound/make.js';
const { abs, log2, max, min, round } = Math;
export class Bank {
  constructor(ctx) { this.ctx = ctx; this.all = new Map(); this.work = null; }
  ask(name, fn) { let e = this.all.get(name); if (!e) { e = { got: null, wait: [] }; if (!(name in CUTS) && !made(name)) return; this.all.set(name, e); if (name in CUTS) this.fetch(name); else this.make(name); } if (e.got) fn?.(e.got); else if (fn && e.wait.length < 12) e.wait.push(fn); }
  name(kind, hz) { return hz ? `${kind}@${98 * 2 ** min(5, max(-2, round(log2(hz / 98))))}` : kind; }
  put(name, got) { const e = this.all.get(name); if (!e || !this.ctx) return; e.got = got; for (const f of e.wait) f(got); e.wait = null; }
  // Didn't come: the next one who wants it tries again, but not at every step.
  lost(name) { setTimeout(() => { if (!this.all.get(name)?.got) this.all.delete(name); }, 15e3); }
  async fetch(name) {
    try {
      const r = await fetch(url(`snd/${name}.mp3`)); if (!r.ok) throw 0; const b = await this.ctx.decodeAudioData(await r.arrayBuffer()), x = b.getChannelData(0), sr = b.sampleRate, [n, long] = CUTS[name], slot = LEAD + long + TAIL, takes = [];
      // Players add a little silence in front of an MP3 or don't: each one starts where it's first heard.
      for (let i = 0; i < n; i++) { const a = round((i * slot + .004) * sr), z = min(x.length, a + round((LEAD + .09) * sr)); let top = 0; for (let j = a; j < z; j++) top = max(top, abs(x[j])); let k = a; while (k < z && abs(x[k]) < top * .06) k++; takes.push({ b, from: max(0, k / sr - .003), long }); }
      this.put(name, { hz: 0, loop: false, takes });
    } catch { this.lost(name); }
  }
  make(name) {
    if (this.work === null) try { const w = this.work = new Worker('/web/app/planet/play/sound/work.js', { type: 'module' }); w.onmessage = ({ data: d }) => { if (d.s) this.made(d.name, d.s); }; w.onerror = e => { e.preventDefault?.(); this.work = false; w.terminate(); for (const [n, x] of this.all) if (!x.got && !(n in CUTS)) this.slow(n); }; } catch { this.work = false; }
    if (this.work) this.work.postMessage(name); else this.slow(name);
  }
  // Without a worker: one at a time, between two frames.
  slow(name) { this.line = (this.line || Promise.resolve()).then(() => new Promise(ok => setTimeout(ok, 60))).then(async () => { if (!this.ctx) return; const { make } = await import('/web/app/planet/play/sound/make.js'); this.made(name, make(name)); }).catch(() => this.lost(name)); }
  made(name, s) { if (!this.ctx) return; const b = this.ctx.createBuffer(s.ch.length, s.ch[0].length, s.rate); s.ch.forEach((c, i) => b.copyToChannel(c, i)); this.put(name, { hz: s.hz || 0, loop: !!s.loop, takes: [{ b, from: 0, long: b.duration }] }); }
  shut() { this.ctx = null; if (this.work) this.work.terminate(); this.work = false; this.all.clear(); }
}
