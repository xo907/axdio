/* Axdio — The planet: "Needle drop". Opus welcomes somebody new, the Turntable starts, and one gets a record to ride. */
const touch = w => w.input.kind === 'touch';
export default {
  title: 'Needle drop', kind: 'main', n: 0, who: 'opus', end: 'Side A begins', then: 'horn', letter: 'welcome',
  steps: [
    { kind: 'talk', who: 'opus', put: ['town', 'arrive'], starts: 4.5, say: w => (touch(w) ? 'Walk to the owl: drag anywhere on the left' : 'Walk to the owl: W A S D, or click where to go'), lines: w => [{ act: 'bow' }, "You're new. Or you've been away. We treat it the same.", 'Opus. Postmaster.', 'This is Groove Town. It stands on a record. Everything here does.', w.music.song?.title ? 'It plays whatever your party plays. {song}, at the moment.' : 'It plays whatever your party plays.', { act: 'think' }, "Only it hasn't turned for a while. Nobody has danced on it.", 'I would. But I have the post.', { ask: ["I'll do it", 'Why me?'], then: [[{ act: 'clap' }, 'Splendid. The big round one. You cannot miss it.'], ['You came down from the sky and you have knees.', 'That is more than most applicants.', 'The big round one. You cannot miss it.']] }] },
    { kind: 'dance', at: ['town', 'turntable'], r: 6, beats: 8, say: w => (touch(w) ? 'Dance on the Turntable: hold the wheel button and pick a dance' : 'Dance on the Turntable: press 1 to 9'), beat: (w, n) => w.places.all.town?.code?.beat?.(n), after: w => w.places.all.town?.code?.start?.() },
    { kind: 'talk', who: 'opus', put: ['town', 'baton'], starts: 5, lines: [{ act: 'clap' }, 'There.', { wait: .7 }, 'Did you feel that? It turned.', { mood: 'sad' }, 'The great instruments used to play along, you know. All eight. One heard them from anywhere.', { mood: null }, 'Then people got busy, and it got quiet. Look at the hills: they have gone quite pale.', { act: 'think' }, 'But a town that turns is a start. Everyone who starts something gets one of these.'] },
    { kind: 'gift', what: 'disc' },
    { kind: 'event', on: 'ride', if: x => x === true, say: w => (touch(w) ? 'Hop on your record: tap it at the bottom right' : 'Hop on your record: press R') },
    { kind: 'gates', road: 'horn', from: .12, to: .8, many: 6, how: 'ride', say: 'Ride through the rings, up to the Horn', after: (w, s) => s.folk.put('opus', null) },
  ],
};
