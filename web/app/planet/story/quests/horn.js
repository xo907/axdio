/* Axdio — The planet: "A frog in the throat". The Horn is quiet because swallows nest in it. They move house, Bram takes a
   breath, and the meadows get their colour back. */
import { flock } from '/web/app/planet/story/birds.js';
const at = w => w.places.all.town?.marks.nest;
export default {
  title: 'A frog in the throat', kind: 'main', n: 1, who: 'bram', needs: ['intro'], wakes: 'horn', gift: 'glider', end: 'The Horn is awake', letter: 'horn',
  text: "The Horn over the town hasn't sounded since spring. Its keeper says it's nothing. Loudly.",
  steps: [
    { kind: 'talk', who: 'bram', starts: 3, lines: ['HELLO!', { act: 'shy' }, 'Sorry. HELLO. No. Hello.', "I'm Bram. I keep the Horn.", "It hasn't sounded since spring. People ask. I say it's resting.", { mood: 'sad' }, 'Come closer. I have to whisper this.', { act: 'whisper' }, "THERE'S A FAMILY OF SWALLOWS IN IT!", { wait: .5 }, { mood: null }, 'They came in April. They have children. How could I?', { ask: ['Blow anyway?', 'Could they move?'], then: [[{ act: 'gasp' }, 'NO!', 'Sorry. No.', "I'd sooner be quiet for the rest of my life. But they might move, if somebody asked nicely."], ["They'd want a view. And a breeze. And music.", { act: 'think' }, "The ledge under the town clock. That's where I'd live, if I were eleven grams."]] }, "Climb up to the lip and ask them. But stand still. They don't trust people who fidget."] },
    { kind: 'still', at: ['horn', 'lip'], r: 2.2, beats: 6, say: 'Climb to the lip of the Horn and stand quite still', while: (w, n, dt, q) => { (q.birds ||= flock(w, 3)).circle(w.me.head, Math.max(.35, 4 - n * .6), dt); }, after: (w, s) => { w.sound.play('swallow', { at: w.me.head }); s.w.hud.toast('One lands on your shoulder. You may take the nest.'); } },
    { kind: 'take', what: 'nest', at: ['horn', 'lip'], r: 3, say: 'Take the nest. Gently', ask: 'Take the nest', float: 0 },
    { kind: 'bring', what: 'nest', gentle: true, at: ['town', 'nest'], r: 2.2, say: 'Carry the nest to the ledge under the town clock. Walk, do not run', ask: 'Put the nest down', while: (w, dt, q) => { (q.birds ||= flock(w, 3)).circle(w.me.head, 2.2, dt); }, after: w => { const s = at(w); if (s) w.places.all.town?.code?.nest?.(s); w.hud.toast('Home. You can hear them discussing the curtains.'); } },
    { kind: 'talk', who: 'bram', starts: 4, lines: [{ act: 'gasp' }, 'You came back without a nest.', 'Is it good there? Do they have a breeze?', { ask: ['The best one in town', 'They sang all the way'], then: [[{ mood: 'happy' }, 'Good. Good, good, good.'], [{ mood: 'happy' }, 'They SANG?', 'Sorry. They sang?']] }, 'Then I suppose... it is time.', { act: 'polish' }, { wait: .8 }, "I haven't done this for so long. What if nothing comes out?", 'Would you cheer? On the beat? It helps bears.'] },
    { kind: 'cheer', who: 'bram', at: ['horn', 'keeper'], r: 7, beats: 8, act: 'cheer', say: 'Cheer for Bram, on the beat', beat: (w, n) => w.places.all.horn?.code?.breath?.(n / 8) },
    { kind: 'wake', key: 'horn', high: 34 },
    { kind: 'talk', who: 'bram', starts: 9, lines: [{ act: 'cheer' }, 'IT WORKED!', "I'm not sorry this time!", { wait: .5 }, { mood: 'happy' }, 'Look at the hills. Look at them. I had forgotten that green.', 'Here. I built this when I was young. I was going to fly.', { act: 'shy' }, 'Then I grew into a bear.'] },
    { kind: 'gift', what: 'glider' },
    { kind: 'event', on: 'open', say: w => (w.input.kind === 'touch' ? 'Jump off somewhere high, and tap jump again in the air' : 'Jump off somewhere high, and press Space again in the air') },
  ],
};
