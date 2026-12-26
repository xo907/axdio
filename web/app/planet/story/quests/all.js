/* Axdio — The planet: every quest there is, by its id. A quest: title, kind ('main' | 'side'), n (chapter), who gives it,
   needs: quests that have to be done ('!horn': an instrument awake), steps (story/steps.js), end: a line when it's over,
   then: the quest to follow next (or whatever is nearest), letter: one Opus brings (story/letters.js), notes: golden notes. */
import intro from '/web/app/planet/story/quests/intro.js';
import horn from '/web/app/planet/story/quests/horn.js';
import drum from '/web/app/planet/story/quests/drum.js';
import light from '/web/app/planet/story/quests/light.js';
export const QUESTS = { intro, horn, drum, light };
