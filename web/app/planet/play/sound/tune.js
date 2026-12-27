/* Axdio — The planet: which notes fit the song that plays. It looks at the sound's spectrum a few times a second, folds what
   stands out into the twelve notes of an octave, and finds the key: the scale everything on the planet plays in. Only sums
   (no page, no audio), so it can be tried on anything: see tools/planet/snd/tune.mjs.
     hear(db, wide, dt)   one look: loudness (dB) of bins that are wide Hz apart, dt seconds after the last one
     chroma, now          how much there is of C, C#, D ... (0-1): over the last 8 seconds, and right now (the chord)
     note(i, octave)      the i-th note of the five that fit best, in Hz; 0 is home, 5 the same an octave higher
     chord(i, octave)     the i-th note of the chord that sounds right now
     near(hz, all)        the closest of those five; all: of the seven of the key (for a tune somebody wrote) */
const { abs, atan2, cos, exp, floor, log2, max, min, pow, round, sin, sqrt, PI } = Math, TAU = PI * 2;
// How often each step of a scale is heard in music in major and in minor (Albrecht and Shanahan, 2013).
const PROFILE = [[.238, .006, .111, .006, .137, .094, .016, .214, .009, .080, .008, .081], [.220, .006, .104, .123, .019, .103, .012, .214, .062, .022, .061, .052]].map(p => { const m = p.reduce((a, b) => a + b) / 12, d = sqrt(p.reduce((a, b) => a + (b - m) ** 2, 0)); return p.map(x => (x - m) / d); });
const FIVE = [[0, 2, 4, 7, 9], [0, 3, 5, 7, 10]];                     // the five notes that go with everything, in major and in minor
const SEVEN = [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10]];
const LOW = 62, HIGH = 2100, LOOK = 26;                              // Hz that count; how many bins to each side make up the surroundings
export class Tune {
  constructor() { this.chroma = new Float32Array(12); this.now = new Float32Array(12); this.fits = new Float32Array(24); this.one = new Float32Array(12); this.sums = null; this.fresh(); this.chroma.set([.1, 0, .9, 0, .5, 0, .6, .2, 0, .8, 0, .4]); this.home = 2; this.minor = false; this.off = 0; this.tx = this.ty = 0; this.sure = 0; this.triad = [0, 4, 7]; this.root = 2; }
  // Another song: what was heard before counts for little.
  fresh() { this.age = 0; this.rival = -1; this.since = 0; this.heard = 0; for (let i = 0; i < 24; i++) this.fits[i] *= .2; for (let i = 0; i < 12; i++) this.chroma[i] *= .25; this.tx *= .1; this.ty *= .1; }
  hear(db, wide, dt) {
    const a = max(2, floor(LOW / wide)), b = min(db.length - 2, floor(HIGH / wide)), one = this.one, n = b + LOOK + 2; if (!this.sums || this.sums.length < n + 1) this.sums = new Float64Array(n + 1); const s = this.sums; let top = -200; s[0] = 0; for (let k = 0; k < n; k++) { const v = db[k] > -160 ? db[k] : -160; s[k + 1] = s[k] + v; if (k >= a && k <= b && v > top) top = v; } if (top < -92) return false;
    one.fill(0); let x = 0, y = 0;
    for (let k = a; k <= b; k++) {
      const v = db[k], l = db[k - 1], r = db[k + 1]; if (v <= l || v < r || v < top - 46) continue; const lo = max(0, k - LOOK), hi = k + LOOK + 1, over = v - (s[hi] - s[lo]) / (hi - lo); if (over < 7) continue;
      const p = .5 * (l - r) / (l - 2 * v + r || -1), f = (k + p) * wide, m = 69 + 12 * log2(f / 440), w = pow(10, (v - .25 * (l - r) * p - top) / 34) * min(1, (over - 5) / 9) * exp(-(((m - 62) / 19) ** 2)), t = (m - floor(m)) * TAU; x += w * cos(t); y += w * sin(t);
      // A tone is also a sign of the deeper ones it may be an overtone of.
      let c = w; for (let h = 1; h < 6; h++) { const q = m - this.off - 12 * log2(h), i = round(q), d = q - i; one[((i % 12) + 12) % 12] += c * exp(-d * d * 14); c *= .55; }
    }
    let most = 0; for (let i = 0; i < 12; i++) most = max(most, one[i]); if (!(most > 0)) return false; this.age += dt;
    const slow = 1 - exp(-dt / min(8, 1.2 + this.age)), quick = 1 - exp(-dt / .7), turn = 1 - exp(-dt / 12); for (let i = 0; i < 12; i++) { const v = one[i] / most; this.chroma[i] += (v - this.chroma[i]) * slow; this.now[i] += (v - this.now[i]) * quick; } this.tx += (x - this.tx) * turn; this.ty += (y - this.ty) * turn; if (this.tx * this.tx + this.ty * this.ty > 1e-6) this.off += (atan2(this.ty, this.tx) / TAU - this.off) * min(1, dt * .8);
    this.key(dt); this.chords(); return true;
  }
  // The key that fits best; another one takes over only when it has been better for a while.
  key(dt) {
    const c = this.chroma; let m = 0, d = 0; for (let i = 0; i < 12; i++) m += c[i] / 12; for (let i = 0; i < 12; i++) d += (c[i] - m) ** 2; d = sqrt(d) || 1; let best = 0, next = -1; const f = this.fits, k = 1 - exp(-dt / min(5, 1 + this.age * .5));
    for (let j = 0; j < 24; j++) { const p = PROFILE[j / 12 | 0], h = j % 12; let s = 0; for (let i = 0; i < 12; i++) s += (c[(i + h) % 12] - m) * p[i]; f[j] += (s / d - f[j]) * k; if (f[j] > f[best]) best = j; } for (let j = 0; j < 24; j++) if (j !== best && !this.same(j, best)) next = max(next, f[j]); this.sure = max(0, min(1, (f[best] - next) * 5)) * min(1, this.age / 6);
    const mine = this.home + (this.minor ? 12 : 0); if (best === mine) { this.rival = -1; return; } if (best !== this.rival) { this.rival = best; this.since = 0; } this.since += dt; if (this.age > 1.6 && this.since > (this.age < 8 ? .8 : 3) && f[best] > f[mine] + (this.age < 8 ? .01 : .05)) { this.home = best % 12; this.minor = best > 11; this.rival = -1; }
  }
  // Major and minor with the same notes (C and A minor).
  same(a, b) { return (a > 11 ? a - 9 : a) % 12 === (b > 11 ? b - 9 : b) % 12; }
  // The chord of this moment: the third that's there more, and the root whose three notes stand out.
  chords() { const c = this.now, five = FIVE[+this.minor]; let best = -9, root = this.root, minor = this.triad[1] === 3; for (let r = 0; r < 12; r++) for (let m = 0; m < 2; m++) { const s = c[r] * 1.1 + c[(r + (m ? 3 : 4)) % 12] * .8 + c[(r + 7) % 12] - c[(r + (m ? 4 : 3)) % 12] * .5 - c[(r + 6) % 12] * .3 + (r === this.root && (m > 0) === minor ? .22 : 0) + (five.includes((r - this.home + 12) % 12) ? .12 : 0); if (s > best) { best = s; root = r; this.third = m ? 3 : 4; } } this.root = root; this.triad[1] = this.third; }
  // Hz of a step above (or below) a note, with the octave called 4 round middle C whatever the key.
  hz(from, step, octave) { return 440 * pow(2, (from - (from > 6 ? 12 : 0) + step + 12 * octave - 57 + this.off) / 12); }
  note(i, octave = 4) { const k = floor(i / 5); return this.hz(this.home, FIVE[+this.minor][i - k * 5], octave + k); }
  chord(i, octave = 4) { const k = floor(i / 3); return this.hz(this.root, this.triad[i - k * 3], octave + k); }
  near(hz, all = false) { const m = 12 * log2(hz / 440) - this.off, l = (all ? SEVEN : FIVE)[+this.minor]; let best = 0, far = 99; for (const s of l) { const d = m - (this.home - 9 + s), q = d - 12 * round(d / 12); if (abs(q) < abs(far)) { far = q; best = m - q; } } return 440 * pow(2, (best + this.off) / 12); }
  get name() { return 'C C# D D# E F F# G G# A A# B'.split(' ')[this.home] + (this.minor ? ' minor' : ' major'); }
}
