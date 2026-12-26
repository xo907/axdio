/* Axdio — The planet: how somebody likes the screen, the sounds and the controls on this device. Kept in the browser.
     prefs.get('names')              prefs.set('names', false)            prefs.on((key, value) => ...) gives back how to stop
   Volumes go from 0 to 1: 'planet' (wind, water, steps, animals), 'people' (voices, what others do), 'games'. */
const KEY = 'axdio_planet_screen', FIRST = { size: 1, names: true, calm: null, speed: 1, flip: false, planet: .8, people: .8, games: .8, near: true, keys: {}, hints: {}, compass: true };
let kept = null; const fns = new Set();
const all = () => { if (!kept) { try { kept = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { kept = {}; } } return kept; };
export const prefs = {
  get(k) { const v = all()[k]; return v === undefined ? FIRST[k] : v; },
  set(k, v) { all()[k] = v; try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* full, or a private window: then for now */ } for (const f of fns) f(k, v); },
  on(f) { fns.add(f); return () => fns.delete(f); },
  get still() { const c = this.get('calm'); return c == null ? matchMedia('(prefers-reduced-motion: reduce)').matches : c; },           // fewer movements, as asked for here or on the whole device
};
