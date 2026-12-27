/* Axdio — The planet: how its people talk: short warm vowels, one for every few letters, on notes of the song that plays, from a
   throat like theirs (an owl hoots, a bear hums, a parrot twitters). Two ways: play({ letter, hz, speed, who }) for each few letters
   of the box they talk in, and play({ say: 'words', at, who }) for something called across, which is laid out at once. */
const hash = t => { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h; };
const { max, min, random, round } = Math, V = 'aeiou';
const LIKE = { a: 'a', e: 'e', i: 'i', o: 'o', u: 'u', y: 'i', ä: 'e', ö: 'o', ü: 'u', é: 'e', è: 'e', á: 'a', à: 'a', í: 'i', ó: 'o', ú: 'u', å: 'o' }, ONSET = { m: 'm', n: 'm', b: 'm', w: 'w', l: 'w', r: 'w', j: 'w', v: 'w', g: 'w', d: 'm' };
const THROAT = { owl: 'owl', bear: 'bear', walrus: 'walrus', parrot: 'parrot', penguin: 'bird', heron: 'bird', cat: 'cat', deer: 'owl', fox: 'small', fennec: 'small', hare: 'small', goat: 'cat', sheep: 'cat', beaver: 'bear', raccoon: 'plain', dog: 'plain', pig: 'pig', person: 'plain' };
// Down the line a sentence goes a little up, and then home: steps of the scale.
const WAY = [0, 1, 0, 2, 1, 0, -1, 1, 2, 0, -1, 0];
const talk = { vol: .34, near: 4, far: 40, send: .07, bus: 'people', keep: 3, late: 90 };
const NEAR = (24 / 600) ** 2;                                           // 24 m, on a ball of one
export class Voices {
  constructor(s) { this.s = s; this.who = new Map(); this.at = 0; this.last = null; this.wait = 0; }
  /* Whose voice it is: the planet's people by key or name, others by what they're called. */
  of(who, hz) {
    const k = String(who || ''); let v = this.who.get(k); if (v && (!hz || v.hz === hz)) return v; const all = this.s.w.story?.folk?.all, f = all && (all[k.replace('folk:', '')] || Object.values(all).find(p => p.name === k)), h = hash(k), at = hz || f?.voice?.[0] || 200 + h % 190;
    v = { hz: at, speed: f?.voice?.[1] || 1, throat: THROAT[f?.look?.kind] || 'plain', i: h % 12 }; this.who.set(k, v); if (f) { this.who.set(f.name, v); this.who.set('folk:' + f.key, v); } for (const a of V) for (const o of ['', ':w', ':m']) this.s.bank.ask(this.name(v, a, o), null, true); return v;
  }
  // Whoever comes near has a voice before they say the first word.
  frame(dt, s) { if ((this.wait -= dt) > 0) return; this.wait = .7; const w = s.w, l = w.story?.folk?.all; if (l) for (const k in l) { const b = l[k].body; if (b && !this.who.has('folk:' + k) && b.d.distanceToSquared(w.walk.d) < NEAR) { this.of(k); break; } } }
  name(v, vowel, onset) { return `say:${vowel}:${v.throat}${onset}@${v.hz}`; }
  vowel(c, i) { return LIKE[c] || V[(c.charCodeAt(0) * 7 + i * 3) % 5]; }
  tone(v, i, up = 0) { return this.s.w.music.near(v.hz * 2 ** (WAY[(i + v.i) % WAY.length] * 2.4 / 12 + up)); }
  play(o) {
    const s = this.s, v = this.of(o.who, o.hz); if (o.say) { this.words(o, v); return; } const now = performance.now(); if (now - this.at < 82 / max(.8, o.speed || 1)) return; this.at = now; const c = String(o.letter || 'a').toLowerCase(), i = v.n = (v.n || 0) + 1, on = ONSET[c];
    // One mouth: the next sound ends the one before.
    if (this.last) this.last.fade(.035); const q = this.last = s.cue(talk, o); q.say(this.name(v, this.vowel(c, i), on ? ':' + on : ''), this.tone(v, i) / v.hz, .8 + random() * .3);
  }
  words(o, v) {
    const s = this.s, q = s.cue({ ...talk, vol: .5, near: 5, far: 60, late: 700 }, o), words = String(o.say).toLowerCase().replace(/[^\p{L}\p{N}?!. ]/gu, '').split(/\s+/).slice(0, 14), pace = .125 / max(.7, min(1.6, v.speed)); let t = 0, i = 0;
    words.forEach((w, n) => { const many = max(1, min(4, round(w.length / 3))), last = n === words.length - 1; for (let k = 0; k < many; k++) { const c = w[k * 3] || w[0]; if (!c) continue; const end = last && k === many - 1, on = ONSET[c]; q.say(this.name(v, this.vowel(w[k * 3 + 1] || c, k), on ? ':' + on : ''), this.tone(v, i++, end && w.endsWith('?') ? 5 / 12 : end ? -3 / 12 : 0) / v.hz, k ? .85 : 1, t); t += pace; } t += /[.!?]$/.test(w) ? .22 : .035; });
  }
}
