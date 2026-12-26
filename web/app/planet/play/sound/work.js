/* Axdio — The planet: works out sounds (make.js) beside the game. In: a name. Out: { name, s } or { name, bad }. */
import { make } from '/web/app/planet/play/sound/make.js';
onmessage = ({ data: name }) => { try { const s = make(name); postMessage({ name, s }, s.ch.map(c => c.buffer)); } catch (e) { postMessage({ name, bad: String(e.message || e) }); } };
