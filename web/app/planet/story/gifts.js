/* Axdio — The planet: what the story gives. text: what it's for (touch or not); wear: the piece it adds to the wardrobe
   (people/wear.js); prop or show: what is held up. */
import { disc, glider } from '/web/app/planet/people/gear.js';
const how = (keys, touch, pad) => w => (w.input.kind === 'touch' ? touch : w.input.kind === 'pad' ? pad : keys);
export const GIFTS = {
  disc: { name: 'Your own record', size: 1, text: how('Press R to hop on. Shift makes it faster, Space jumps.', 'Tap the record at the bottom right to hop on.', 'Press B to hop on.'), show: w => disc(w.me.look.gear?.disc || {}) },
  glider: { name: 'The Horn glider', size: .55, text: how('Jump, and press Space again in the air. Warm air rises where notes go up.', 'Jump, and tap jump again in the air. Warm air rises where notes go up.', 'Jump, and press A again in the air. Warm air rises where notes go up.'), show: w => glider(w.me.look.gear?.glider || {}) },
  leafcape: { name: 'Leaf cape', text: 'Grown, not sewn. It rustles when a slow song comes on.', wear: ['cape', 'leafcape'] },
  anorak: { name: 'Red anorak and grip boots', text: 'So the mountains can see you coming.', wear: ['top', 'anorak'] },
  earmuffs: { name: 'Earmuffs and scarf', text: 'You still hear everything. Only warmer.', wear: ['ears', 'earmuffs'] },
  robe: { name: 'Night robe', text: 'For people who stay up to look.', wear: ['top', 'robe'] },
  strawhat: { name: 'Straw hat', text: 'It has been late for thirty years. It looks good on you.', wear: ['hat', 'strawhat'] },
  poncho: { name: 'Drumlands poncho', text: 'Four colours. Of course it has four.', wear: ['cape', 'poncho'] },
  captain: { name: "Captain's cap", text: 'The sea will still not listen to you. But it will look twice.', wear: ['hat', 'captain'] },
  baton: { name: "The postmaster's baton", text: 'For whoever begins.', prop: 'stop' },
};
