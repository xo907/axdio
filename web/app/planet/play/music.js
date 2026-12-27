/* Axdio — The planet: the party's music as the planet feels it: beats, how loud its lows, middles and highs are, its colours.
   Analysed by the player's own ear (AX.Vis.E) where the sound comes through this page; elsewhere (in the Android app, or
   when somebody listens on another device) an even pulse at a likely pace keeps things moving. Everything here is smooth.
   Which notes fit (play/sound/tune.js): chroma: how much there is of C, C#, D ...; note(i, octave): the i-th of the five notes
   that go with this song, in Hz (0 is home, octave 4 round middle C); chord(i, octave): of the chord that sounds right now;
   loud: how loud the song is as it's heard, volume and all, over the last seconds (a loud one at full volume: about .16; 0:
   nobody knows): what else sounds keeps under it.
   near(hz): the closest one that fits (near(hz, true): of all seven of the key). Without sound to look at it stays in D major. */
import * as T from '/web/app/planet/lib/three.js';
import { clamp, damp } from '/web/app/planet/core/math.js';
import { Tune } from '/web/app/planet/play/sound/tune.js';
const { abs, floor, pow, round } = Math, LOOK = .33;                  // a look at the notes every third of a second
export class Music {
  constructor(ax) { this.ax = ax; this.on = false; this.beat = 0; this.len = .5; this.seen = 0; this.kick = 0; this.level = 0; this.energy = 0; this.bass = this.mid = this.high = 0; this.bar = 0; this.newBeat = false; this.colour = new T.Color('#f2b36b'); this.want = new T.Color('#f2b36b'); this.other = new T.Color('#5aa7b8'); this.song = null; this.cover = null; this.pos = 0; this.dur = 0; this.spec = new Float32Array(64); this.changed = new Set(); this.count = 0; this.tune = new Tune(); this.ear = null; this.look = 0; this.loud = 0; }
  frame(dt, t) {
    const P = this.ax.Party, st = P?.v?.state, E = this.ax.Vis?.E, playing = !!(P?.active && st?.playing) && (!!window.AXBeat || !this.ax.D?.a?.paused); if (E?.sample) try { E.sample(t); } catch { /* no sound yet */ } this.on = playing;
    if (st) { const key = st.item || st.rel; if (key !== this.key) { this.key = key; this.load(st); } this.dur = st.dur || 0; this.pos = P.pos ? P.pos() : st.playing ? st.pos + (Date.now() / 1000 + (P.skew || 0) - st.at) : st.pos; if (this.dur) this.pos = clamp(this.pos, 0, this.dur); }
    const was = floor(this.beat); if (playing) { this.beat += dt / this.len; if (E?.an && E.lastBeat !== this.seen) { let gap = E.lastBeat - this.seen; this.seen = E.lastBeat; while (gap > .72) gap /= 2; while (gap > 0 && gap < .36) gap *= 2; if (abs(gap - this.len) < .12) this.len += (gap - this.len) * .1; this.beat -= (this.beat - round(this.beat)) * .16; } } else this.beat += dt * .55;
    this.newBeat = floor(this.beat) !== was; if (this.newBeat) this.count++; this.bar = floor(this.beat / 4); const f = this.beat - floor(this.beat); this.level += ((playing ? 1 : 0) - this.level) * damp(2.5, dt); this.kick = pow(1 - f, 2.2) * this.level;
    if (E?.an && E.spec) for (let i = 0; i < 64; i++) this.spec[i] = E.spec[i]; else for (let i = 0; i < 64; i++) this.spec[i] += ((.5 - i / 160) * (.55 + .45 * Math.sin(this.beat * 1.57 + i * .7)) * this.level - this.spec[i]) * damp(8, dt);
    const band = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += this.spec[i]; return s / (b - a); }; const k = damp(9, dt), l = this.level; this.bass += (clamp(band(0, 7) * 1.25) * l - this.bass) * k; this.mid += (clamp(band(7, 30) * 1.5) * l - this.mid) * k; this.high += (clamp(band(30, 64) * 2) * l - this.high) * k; this.energy += (clamp(this.bass * .5 + this.mid * .4 + this.high * .3) - this.energy) * damp(1.4, dt); this.colour.lerp(this.want, damp(.8, dt)); if (playing && E?.an) this.listen(dt, E.an);
  }
  // A finer ear than the player's own, right behind it: that one hears only whole tones down where the bass is.
  listen(dt, an) {
    let e = this.ear; if (e?.an !== an) { e = this.ear = { an, own: null }; try { const a = e.own = an.context.createAnalyser(); a.fftSize = 16384; a.smoothingTimeConstant = 0; an.connect(a); e.db = new Float32Array(a.frequencyBinCount); e.wave = new Float32Array(8192); e.wide = a.context.sampleRate / a.fftSize; } catch { e.own = null; } }
    this.look += dt; if (!e.own || this.look < LOOK) return; e.own.getFloatFrequencyData(e.db); this.tune.hear(e.db, e.wide, this.look); this.look = 0;
    // Quick to rise, slow to fall; the silence between two songs says nothing.
    let p = 0; e.own.getFloatTimeDomainData(e.wave); for (const v of e.wave) p += v * v; const l = Math.sqrt(p / e.wave.length); if (l > .0008) this.loud = this.loud ? this.loud + (l - this.loud) * (l > this.loud ? .3 : .05) : l;
  }
  get chroma() { return this.tune.chroma; }
  note(i, octave) { return this.tune.note(i, octave); }
  chord(i, octave) { return this.tune.chord(i, octave); }
  near(hz, all) { return this.tune.near(hz, all); }
  // Eighths on which something may start: seconds until the next one (0 when one is just being played).
  grid() { const at = (this.beat * 2) % 1; return at < .08 ? 0 : (1 - at) * this.len / 2; }
  dispose() { const e = this.ear; if (e?.own) try { e.an.disconnect(e.own); } catch { /* gone already */ } this.ear = null; this.cover?.dispose(); this.cover = null; }
  // A new song: its cover (for record labels and screens) and the colours in it.
  load(st) {
    const t = st.rel && (this.ax.L?.track?.(st.rel) || this.ax.Party.trackOf?.(st.rel)); this.song = st.rel ? { rel: st.rel, title: t?.title || '', artist: t?.artist || '' } : null; this.tune.fresh(); for (const f of this.changed) f(this.song); if (!st.rel || !this.ax.coverUrl) return; const key = this.key, im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    im.onload = () => { if (key !== this.key) return; try { const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d', { willReadFrequently: false }); x.drawImage(im, 0, 0, 512, 512); this.cover?.dispose(); this.cover = new T.CanvasTexture(c); this.cover.colorSpace = T.SRGBColorSpace; this.cover.anisotropy = 4; this.tones(im); } catch { /* a cover from elsewhere */ } for (const f of this.changed) f(this.song); };
    im.src = this.ax.coverUrl(st.rel, 512);
  }
  tones(im) { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 16, 16); const p = x.getImageData(0, 0, 16, 16).data, h = { h: 0, s: 0, l: 0 }, q = new T.Color(); let best = [], tot = 0; for (let i = 0; i < p.length; i += 4) { q.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255); q.getHSL(h); const w = h.s * (1 - abs(h.l - .52) * 1.5); tot += w; best.push([w, h.h, h.s, h.l]); } best.sort((a, b) => b[0] - a[0]); const a = best[4], b = best.find(z => abs(((z[1] - a[1] + 1.5) % 1) - .5) > .12 && z[0] > .1) || a; if (a[0] < .06) { this.want.set('#f2b36b'); this.other.set('#5aa7b8'); return; } this.want.setHSL(a[1], clamp(a[2], .45, .85), clamp(a[3], .5, .66)); this.other.setHSL(b[1], clamp(b[2], .4, .8), clamp(b[3], .45, .65)); }
}
