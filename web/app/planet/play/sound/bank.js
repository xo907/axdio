/* Axdio — The planet: all single sounds, fetched (assets/snd, cuts.js) or worked out (make.js, in a worker) when they're first
   wanted, and kept from then on.
     bank.ask(name, fn, soon)  fn({ hz, loop, takes: [{ b, from, long }] }) at once when it's here, or as soon as it is. soon: before
                               everything that's only made in advance
     bank.name(kind, hz)       which one to ask for so that it's bent by half an octave at most: 'bell', 700 -> 'bell@784'
     bank.best(kind, hz)       the same, or while that one isn't made its neighbour, an octave away at most */
import { url } from '/web/app/planet/core/assets.js';
import { CUTS, LEAD, TAIL } from '/web/app/planet/play/sound/cuts.js';
import { made } from '/web/app/planet/play/sound/make.js';
const { abs, log2, max, min, round } = Math;
export class Bank {
  constructor(ctx) { this.ctx = ctx; this.all = new Map(); this.work = null; this.hot = []; this.cold = []; this.at = null; }
  ask(name, fn, soon) {
    let e = this.all.get(name); if (!e) { const cut = name in CUTS; if (!cut && !made(name)) return; this.all.set(name, e = { got: null, wait: [] }); if (cut) this.fetch(name); else { (soon ? this.hot : this.cold).push(name); this.next(); } }
    else if (soon && !e.got) { const i = this.cold.indexOf(name); if (i >= 0) { this.cold.splice(i, 1); this.hot.push(name); this.next(); } } if (e.got) fn?.(e.got); else if (fn && e.wait.length < 24) e.wait.push(fn);
  }
  name(kind, hz) { return hz ? `${kind}@${98 * 2 ** min(5, max(-2, round(log2(hz / 98))))}` : kind; }
  best(kind, hz) { const n = this.name(kind, hz); if (!hz || this.all.get(n)?.got) return n; const own = +n.split('@')[1], o = `${kind}@${hz < own ? own / 2 : own * 2}`; if (!this.all.get(o)?.got) return n; this.ask(n, null, true); return o; }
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
  /* One at a time, so that what's wanted now never waits behind what's made in advance; between two of those the worker rests a
     moment, for the sake of phones. */
  next() {
    if (this.at || !this.ctx) return; const name = this.hot.shift(); if (name) { this.make(name); return; } if (!this.cold.length || this.rest) return;
    this.rest = setTimeout(() => { this.rest = 0; if (this.at || !this.ctx) return; const n = this.hot.shift() || this.cold.shift(); if (n) this.make(n); }, 15);
  }
  make(name) {
    this.at = name; if (this.work === null) try { const w = this.work = new Worker('/web/app/planet/play/sound/work.js', { type: 'module' }); w.onmessage = ({ data: d }) => { this.at = null; if (d.s) this.made(d.name, d.s); else this.lost(d.name); this.next(); }; w.onerror = e => { e.preventDefault?.(); this.work = false; w.terminate(); if (this.at) this.slow(this.at); }; } catch { this.work = false; }
    if (this.work) this.work.postMessage(name); else this.slow(name);
  }
  // Without a worker: between two frames.
  slow(name) { setTimeout(async () => { try { const { make } = await import('/web/app/planet/play/sound/make.js'); if (this.ctx) this.made(name, make(name)); } catch { this.lost(name); } this.at = null; this.next(); }, 60); }
  made(name, s) { if (!this.ctx) return; const b = this.ctx.createBuffer(s.ch.length, s.ch[0].length, s.rate); s.ch.forEach((c, i) => b.copyToChannel(c, i)); this.put(name, { hz: s.hz || 0, loop: !!s.loop, takes: [{ b, from: 0, long: b.duration }] }); }
  shut() { this.ctx = null; clearTimeout(this.rest); this.hot.length = this.cold.length = 0; if (this.work) this.work.terminate(); this.work = false; this.all.clear(); }
}
