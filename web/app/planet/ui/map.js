/* Axdio — The planet: the map: the little planet itself, from above. One turns it by dragging (arrow keys, stick), comes nearer
   (wheel, two fingers, + and -), and picks what stands on it: places one has been to by name, others as soft dots, friends by
   their faces, what to do next, the balloons, oneself. A card says what's there and takes one there.
     hud.open('map')            hud.open('map', { place: 'horn' })            hud.open('map', { user: 'ada' })
   Which places somebody has been to is kept in section 'map' of core/save.js: { at: { town: when } }.
   While it's open the engine draws as if one were where the view is, in daylight from behind the left shoulder. */
import * as T from '/web/app/planet/lib/three.js';
import { R, V3, dist, near, toward, tangent, clamp, sunAt } from '/web/app/planet/core/math.js';
import { Save } from '/web/app/planet/core/save.js';
import { KEYS } from '/web/app/planet/play/input.js';
import { REGIONS, REGION } from '/web/app/planet/play/regions.js';
import { el, text, esc, face, metres, toneOf, cap, padName } from '/web/app/planet/ui/dom.js';
import { icon } from '/web/app/planet/ui/icons.js';
import { prefs } from '/web/app/planet/ui/prefs.js';
import { about } from '/web/app/planet/ui/atlas.js';
const { min, max, abs, sin, cos, tan, atan, asin, hypot, exp, pow, PI, round } = Math, _p = new V3(), _q = new T.Quaternion(), _m = new T.Matrix4(), _x = new V3(1, 0, 0), _y = new V3(0, 1, 0), _s = {}, WIDE = 46, LONG = 19, CLOSE = 640;      // degrees of view far out and close by; metres over the sea when closest
const RANK = { me: 0, quest: 1, flag: 2, friend: 3, town: 4, great: 5, place: 6, balloon: 8, dot: 9 }, plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
Save.rule('map', (mine, theirs) => { const at = { ...theirs.at }; for (const k in mine.at) at[k] = at[k] ? min(at[k], mine.at[k]) : mine.at[k]; return { ...theirs, ...mine, at }; });
export class PlanetMap {
  constructor(hud) {
    this.hud = hud; this.w = hud.w; this.key_ = 'map'; this.modal = true; this.q = new T.Quaternion(); this.z = 0; this.zWant = 0; this.o = new V3(0, 1, 0); this.sun = new V3(); this.sun.set = () => this.sun; this.air = { haze: .00009, mist: 0, mistUp: 42 }; this.spin = [0, 0]; this.pins = new Map(); this.lands = []; this.held = new Map(); this.picked = null; this.rise = 1; this.wait = 0;
    this.el = el('div.ph-map', { hidden: true, set: { role: 'dialog', 'aria-label': 'Map of the planet' }, html: `<div class="glass"></div><div class="pins"></div><i class="mid"></i><div class="side"><label class="find ph-plate">${icon('search')}<input type="text" placeholder="Find a place or a friend" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="Find a place or a friend"></label><div class="list ph-plate"></div></div><div class="card ph-plate" hidden></div><div class="tip"></div><button type="button" class="shut ph-plate" aria-label="Close the map">${icon('close')}</button>` });
    const s = x => this.el.querySelector(x); this.glass = s('.glass'); this.box = s('.pins'); this.input = s('input'); this.list = s('.list'); this.card = s('.card'); this.tip = s('.tip'); s('.shut').addEventListener('click', () => hud.shut()); const g = this.glass; g.addEventListener('pointerdown', e => this.down(e)); g.addEventListener('pointermove', e => this.move(e)); for (const k of ['pointerup', 'pointercancel']) g.addEventListener(k, e => this.up(e)); this.el.addEventListener('wheel', e => { if (e.target.closest('.list')) return; e.preventDefault(); this.zoom(-e.deltaY * (e.deltaMode ? .03 : .0011)); }, { passive: false });
    this.input.addEventListener('input', () => { this.at = 0; this.rows(); }); this.input.addEventListener('focus', () => { this.el.classList.add('finds'); this.rows(); }); this.input.addEventListener('keydown', e => this.write(e)); this.list.addEventListener('click', e => { const b = e.target.closest('[data-pin]'); if (b) this.choose(b.dataset.pin); }); this.card.addEventListener('click', e => { const k = e.target.closest('[data-do]')?.dataset.do; if (k) this.act(k); }); this.box.addEventListener('click', e => { const b = e.target.closest('[data-pin]'); if (b) this.choose(b.dataset.pin, true); });
    hud.off.push(this.w.on('place', ({ key, place }) => this.found(key, place)), Save.onChange(n => { if (n === 'map') this.seen_ = null; }));
  }
  get seen() { if (!this.seen_) { this.seen_ = Save.get('map', {}); this.seen_.at ||= {}; } return this.seen_; }
  found(key, p) { if (!p || p.kind === 'view' || this.seen.at[key]) return; this.seen.at[key] = Date.now(); Save.set('map', this.seen); }
  knows(key) { return !!this.seen.at[key]; }
  // May one go there at once?
  may(p) { return p.kind === 'friend' || p.kind === 'town' || !!p.key && (this.knows(p.key) || this.w.awake(p.key)); }

  /* ---- Open and shut ---- */
  open(arg) {
    const w = this.w, m = w.walk, e = w.e, v = w.view; this.el.hidden = false; this.hud.mark('map', true); this.hud.ui('map'); if (!this.lands.length) this.make(); this.zWant = this.z = .06; this.spin[0] = this.spin[1] = 0; this.o.copy(m.d); this.look(m.d, tangent(v.f.clone(), m.d)); this.rise = prefs.still ? 1 : 0; this.pick(null); this.input.value = ''; this.el.classList.remove('finds'); this.wait = 0; this.was = v.lent; v.lend((cam, dt) => this.fly(cam, dt), prefs.still ? .001 : .45);
    if (e.frame && e.scene) { const own = Object.hasOwn(e, 'frame'), draw = e.frame, me = this; e.frame = function (dt, now, first) { const c = e.c, sun = e.sun, wx = e.weather; e.c = me.o; e.sun = me.sun; e.weather = me.air; try { draw.call(e, dt, now, first); } finally { e.c = c; e.sun = sun; e.weather = wx; sunAt(now, sun); } }; this.undo = () => { if (own) e.frame = draw; else delete e.frame; }; }
    this.gather(); this.rows(); this.hints(); if (arg?.place) this.choose(arg.place); else if (arg?.user) this.choose('u:' + arg.user);
  }
  shut() { if (this.el.hidden) return; this.el.hidden = true; this.input.blur(); this.undo?.(); this.undo = null; const v = this.w.view; if (this.was) v.lend(this.was, .5); else { v.time = prefs.still || this.at_once ? .001 : .8; v.give(); } this.was = null; this.held.clear(); this.hud.mark('map', false); this.hud.ui('close'); }
  back() { if (this.el.classList.contains('finds') && (this.input.value || document.activeElement === this.input)) { this.input.value = ''; this.input.blur(); this.el.classList.remove('finds'); this.rows(); return true; } if (this.picked) { this.pick(null); return true; } return false; }

  /* ---- The camera in orbit ---- */
  // Over d, with f at the top of the picture.
  look(d, f) { const x = _p.crossVectors(f, d).normalize(); _m.makeBasis(x, new V3().crossVectors(d, x), d); this.q.setFromRotationMatrix(_m); }
  get wide() { return WIDE * pow(LONG / WIDE, this.z); }
  // How far from the planet's middle: all of it fits when far out.
  get far() { const a = this.hud.W / this.hud.H, t = tan(WIDE * PI / 360) * min(a < 1 ? .94 : .8, a * .94), all = R / sin(atan(t)); return all * pow((R + CLOSE) / all, this.z); }
  // Radians for a pixel, in the middle of the picture.
  get per() { return 2 * tan(this.wide * PI / 360) * (this.far - R) / this.hud.H / R; }
  zoom(k) { this.zWant = clamp(this.zWant + k); this.to = null; }
  turn(dx, dy) { const k = this.per; this.q.multiply(_q.setFromAxisAngle(_y, -dx * k)).multiply(_q.setFromAxisAngle(_x, -dy * k)).normalize(); }
  fly(cam, dt) {
    if (this.to) { const t = this.to; t.k = min(1, t.k + dt / t.long); const k = t.k * t.k * (3 - 2 * t.k); this.q.slerpQuaternions(t.a, t.b, k); this.z = this.zWant = t.z0 + (t.z1 - t.z0) * k; if (t.k >= 1) this.to = null; } else { this.z += (this.zWant - this.z) * (1 - exp(-9 * dt)); if (!this.held.size && (abs(this.spin[0]) > 1 || abs(this.spin[1]) > 1)) { this.turn(this.spin[0] * dt, this.spin[1] * dt); const k = exp(-3.4 * dt); this.spin[0] *= k; this.spin[1] *= k; } const s = this.steer(); if (s) this.turn(-s[0] * 620 * dt, s[1] * 620 * dt); }
    let far = this.far; if (this.rise < 1) { this.rise = min(1, this.rise + dt / 1.15); const k = 1 - pow(1 - this.rise, 3); far = R + 14 * pow((far - R) / 14, k); } this.o.set(0, 0, 1).applyQuaternion(this.q); cam.position.copy(this.o).multiplyScalar(far); cam.quaternion.copy(this.q); cam.fovWant = this.wide; this.dist = far;
    _p.set(-.52, .5, .69).normalize().applyQuaternion(this.q); this.sun.copy(_p);
  }
  // Goes over a place: the shortest way round, and near enough to see it.
  toward(d, z = max(this.zWant, .5)) { const a = this.q.clone(), b = _q.setFromUnitVectors(this.o, d).clone().multiply(a); this.spin[0] = this.spin[1] = 0; if (prefs.still) { this.q.copy(b); this.z = this.zWant = z; return; } this.to = { a, b, k: 0, z0: this.z, z1: z, long: .45 + this.o.angleTo(d) * .35 }; }
  // Arrow keys and the left stick turn it, + and - or the right stick come nearer.
  steer() { const k = this.w.input.keys, has = (...c) => c.some(x => k.has(x)), typing = document.activeElement === this.input; let x = 0, y = 0; if (!typing) { x = (has('ArrowRight') ? 1 : 0) - (has('ArrowLeft') ? 1 : 0); y = (has('ArrowUp') ? 1 : 0) - (has('ArrowDown') ? 1 : 0); if (has('Equal', 'NumpadAdd', 'PageUp')) this.zoom(.013); if (has('Minus', 'NumpadSubtract', 'PageDown')) this.zoom(-.013); } const g = this.hud.pad; if (g) { const [a, b, , c] = g.axes, dead = v => (abs(v) < .18 ? 0 : v); x += dead(a); y -= dead(b); if (dead(c)) this.zoom(-c * .014); } return x || y ? [x, y] : null; }

  /* ---- Fingers and mouse ---- */
  down(e) { this.glass.setPointerCapture?.(e.pointerId); this.held.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp }); this.spin[0] = this.spin[1] = 0; this.to = null; this.gap = 0; if (this.input === document.activeElement) this.input.blur(); }
  move(e) {
    const p = this.held.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y, dt = max(1, e.timeStamp - (p.last || p.t)); p.x = e.clientX; p.y = e.clientY; p.last = e.timeStamp; p.far = max(p.far || 0, hypot(p.x - p.x0, p.y - p.y0)); const n = this.held.size; this.turn(dx / n, dy / n); if (n === 1) { const k = min(1, dt / 60); this.spin[0] += (dx / dt * 1000 - this.spin[0]) * k; this.spin[1] += (dy / dt * 1000 - this.spin[1]) * k; return; }
    const [a, b] = this.held.values(), gap = hypot(a.x - b.x, a.y - b.y); if (this.gap) this.zoom(Math.log(gap / this.gap) * .62); this.gap = gap; this.pinched = true;
  }
  up(e) { const p = this.held.get(e.pointerId); if (!p) return; this.held.delete(e.pointerId); if (e.timeStamp - (p.last || 0) > 90) this.spin[0] = this.spin[1] = 0; if (this.pinched) { if (!this.held.size) this.pinched = false; return; } if (e.type === 'pointerup' && (p.far || 0) < 7 && e.timeStamp - p.t < 420) this.tap(e.clientX, e.clientY); }
  // The ground under a point of the picture.
  ground(x, y) { const h = this.hud, t = tan(this.wide * PI / 360), v = _p.set((x / h.W * 2 - 1) * t * h.W / h.H, (1 - y / h.H * 2) * t, -1).normalize().applyQuaternion(this.q), o = this.o, D = this.dist, b = v.dot(o) * D, c = D * D - (R + 12) ** 2, k = b * b - c; return k < 0 ? null : new V3().copy(o).multiplyScalar(D).addScaledVector(v, -b - Math.sqrt(k)).normalize(); }
  tap(x, y) { if (this.el.classList.contains('finds')) { this.el.classList.remove('finds'); return; } if (this.picked) { this.pick(null); return; } const d = this.ground(x, y); if (d) this.choose(this.spot(d).id, true); }
  // Any spot one points at can carry one's own flag.
  spot(d) { const h = max(this.w.e.terrain?.height?.(d) ?? 0, this.w.water?.(d) ?? 0); return this.pin('spot', { kind: 'spot', d, h, name: 'This spot' }); }

  /* ---- What stands on it ---- */
  make() {
    const w = this.w; this.places = Object.entries(w.map.places).filter(([, p]) => p.kind !== 'view').map(([key, p]) => ({ key, p, d: new V3(...p.d) })); for (const [key, p] of Object.entries(w.map.places)) if (p.kind === 'view') this.pin(key, { kind: 'dot', key, d: new V3(...p.d), h: p.h });
    for (const r of REGIONS) { const d = new V3(); for (const x of this.places) if (x.p.region === r.key) d.add(x.d); d.normalize(); const e = el('div.land', { text: r.name, set: { style: `--c:${r.accent}`, 'aria-hidden': true } }); this.box.prepend(e); this.lands.push({ r, d, e, p: d.clone().multiplyScalar(R + 40), off: 0, want: 0, w: 0, h: 0 }); }
  }
  region(d) { let best = null, far = 1e9; for (const x of this.places) { const k = dist(x.d, d); if (k < far) { far = k; best = x.p.region; } } return REGION[best]; }
  pin(id, o) {
    let x = this.pins.get(id); if (!x) { x = { id, e: el('button.pin', { set: { 'data-pin': id, tabindex: -1 }, html: '<span class="pt"></span><span class="nm"></span>' }), p: new V3(), on: null }; [x.pt, x.nm] = x.e.children; this.box.append(x.e); this.pins.set(id, x); } Object.assign(x, o); x.p.copy(x.d).multiplyScalar(R + (x.h || 0) + 2); x.rank = RANK[x.kind] ?? 7; const key = `${x.kind}|${x.name}|${x.sign}|${x.known}|${x.colour}|${x.avatar}`; if (key === x.key_) return x; x.key_ = key;
    x.e.className = `pin ${x.kind}${x.known === false ? ' far' : ''}${x === this.picked ? ' at' : ''}`; x.on = x.named = x.low = null; x.e.style.setProperty('--c', x.colour || 'var(--cream)'); x.pt.innerHTML = x.kind === 'friend' ? face(x.user, x.name, x.avatar) : x.sign ? icon(x.sign) : ''; x.nm.textContent = x.name || ''; x.e.setAttribute('aria-label', x.name || 'Something nobody has told you about'); x.w = 0; return x;
  }
  // Twice a second: who and what is where.
  gather() {
    const w = this.w, m = w.walk, keep = new Set(['spot']); const put = (id, o) => { keep.add(id); this.pin(id, o); }; for (const { key, p, d } of this.places) { const known = this.knows(key) || w.awake(key) || p.kind === 'town', a = about(key), r = REGION[p.region]; put(key, { kind: p.kind === 'town' ? 'town' : p.kind === 'instrument' ? 'great' : 'place', key, d, h: p.h, name: known ? p.name : '', known, sign: known ? a.sign : p.kind === 'instrument' ? 'note' : '', colour: p.kind === 'instrument' && !w.awake(key) ? '#cfc4d6' : r?.accent, region: r }); } for (const k in w.map.places) if (w.map.places[k].kind === 'view') keep.add(k);
    for (const b of w.crowd.list) if (!b.mine && !b.hide) { const f = this.hud.member(b.user); put('u:' + b.user, { kind: 'friend', user: b.user, b, d: b.d, h: b.y, name: w.name(b.user), avatar: f?.avatar || '', colour: toneOf(b.user) }); } put('me', { kind: 'me', d: m.d, h: m.y, name: 'You' }); const way = this.hud.parts.way, q = this.hud.q; if (q && way.quest.on && way.quest.d) put('quest', { kind: 'quest', d: way.quest.d, h: way.quest.p.length() - R, name: q.title, sign: q.kind === 'side' ? 'star' : 'note', colour: q.kind === 'side' ? 'var(--sea)' : 'var(--honey)' }); if (way.pin.on) put('flag', { kind: 'flag', d: way.pin.d, h: 0, name: way.pin.name || 'Your flag', sign: 'flag', colour: 'var(--coral)' });
    for (const b of w.features?.get?.('balloons')?.list || []) put('b' + b.k, { kind: 'balloon', d: b.d, h: b.h, name: 'Balloon', sign: 'balloon', colour: '#fff5e1' }); for (const [id, x] of this.pins) if (!keep.has(id) || id === 'spot' && this.picked !== x) { x.e.remove(); this.pins.delete(id); if (this.picked === x) this.pick(null); }
  }

  /* ---- Every picture ---- */
  frame(dt) {
    if ((this.wait -= dt) <= 0) { this.wait = .5; this.gather(); if (this.picked) this.info(); this.rows(true); } const w = this.w, W = this.hud.W, H = this.hud.H, u = this.hud.u, o = this.o, edge = R / this.dist, near_ = this.z; this.tidy = (this.tidy || 0) - dt; const sort = this.tidy <= 0; if (sort) this.tidy = .16; const show = [];
    for (const x of this.pins.values()) { const k = x.d.dot(o), on = k > edge + (x.kind === 'dot' ? .07 : .015) && (x.kind !== 'dot' || near_ > .34) && this.rise > .6; if (on !== x.on) { x.on = on; x.e.classList.toggle('on', on); } if (!on) continue; if (x.kind === 'friend' || x.kind === 'me' || x.kind === 'balloon') x.p.copy(x.d).multiplyScalar(R + (x.b ? x.b.y : x.kind === 'me' ? w.walk.y : x.h) + 2); const s = w.screen(x.p, _s); x.x = s.x; x.y = s.y; const out = s.x < -60 || s.x > W + 60 || s.y < -60 || s.y > H + 60; if (!out) x.e.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`; if (sort && !out) show.push(x); }
    const me = this.pins.get('me'); if (me?.on) { const v = w.view.f, q = _q.copy(this.q).invert(); _p.copy(v).applyQuaternion(q); me.pt.style.transform = `rotate(${(-Math.atan2(_p.y, _p.x) + PI / 2).toFixed(2)}rad)`; }
    for (const l of this.lands) { const k = l.d.dot(o), on = k > edge + .1 && near_ < .42 && this.rise > .7; if (on !== l.on) { l.on = on; l.e.classList.toggle('on', on); } if (on) { const s = w.screen(l.p, _s); l.x = s.x; l.y = s.y; l.off += (l.want - l.off) * min(1, dt * 7); l.e.style.transform = `translate3d(${s.x.toFixed(1)}px,${(s.y + l.off).toFixed(1)}px,0) translate(-50%,-50%)`; } } if (sort) this.names(show, u);
  }
  // Names only where they have room, the important ones first. A land's name comes after people, the quest and the town: it
  // moves up or down to the nearest free line, and the smaller names make room for it.
  names(l, u) { const taken = []; let lands = false; l.sort((a, b) => a.rank - b.rank || (b.d.dot(this.o) - a.d.dot(this.o))); for (const x of l) { if (!lands && x.rank > RANK.town) { lands = true; this.wide(taken, u); } const r = (x.kind === 'dot' ? 4 : 15) * u; let on = !!x.name && (x.rank < 6 || this.z > .22 || x === this.picked) && x.kind !== 'balloon'; const hits = (a, b, c, d) => taken.some(t => a < t[2] && c > t[0] && b < t[3] && d > t[1]); if (on) { x.w ||= x.nm.offsetWidth || x.name.length * 9 * u; const a = [x.x - x.w / 2, x.y + r + 2 * u, x.x + x.w / 2, x.y + r + 22 * u]; if (x !== this.picked && hits(...a)) on = false; else taken.push(a); } const low = x.rank >= 6 && x !== this.picked && hits(x.x - r * .7, x.y - r * .7, x.x + r * .7, x.y + r * .7); taken.push([x.x - r, x.y - r, x.x + r, x.y + r]); if (on !== x.named) { x.named = on; x.e.classList.toggle('named', on); } if (low !== x.low) { x.low = low; x.e.classList.toggle('low', low); } } }

  wide(taken, u) { for (const l of this.lands) { if (!l.on || l.x === undefined) continue; l.w ||= l.e.offsetWidth; l.h ||= l.e.offsetHeight; const w = l.w / 2 + 4 * u, h = l.h / 2 + 2 * u; let best = 0, least = 1e9; for (const o of [l.want, 0, 24, -24, 46, -46, 68, -68]) { const y = l.y + (o === l.want ? o : o * u), n = taken.reduce((s, t) => s + max(0, min(l.x + w, t[2]) - max(l.x - w, t[0])) * max(0, min(y + h, t[3]) - max(y - h, t[1])), 0); if (n < least) { least = n; best = y - l.y; } if (!n) break; } l.want = best; taken.push([l.x - w, l.y + best - h, l.x + w, l.y + best + h]); } }

  /* ---- Finding ---- */
  rows(quiet) {
    const s = plain(this.input.value.trim()), here = this.w.walk.d, all = [...this.pins.values()], far = x => dist(x.d, here); if (quiet && this.list.matches(':hover, :focus-within')) return; const fr = all.filter(x => x.kind === 'friend' && (!s || plain(x.name).includes(s))).sort((a, b) => far(a) - far(b)), pl = all.filter(x => x.key && x.known && (!s || plain(x.name).includes(s) || plain(x.region?.name).includes(s))).sort((a, b) => (s ? (plain(b.name).startsWith(s) ? 1 : 0) - (plain(a.name).startsWith(s) ? 1 : 0) : 0) || far(a) - far(b));
    const row = x => `<button type="button" data-pin="${esc(x.id)}" class="row${x === this.picked ? ' at' : ''}">${x.kind === 'friend' ? face(x.user, x.name, x.avatar) : `<span class="sg" style="--c:${x.colour}">${icon(x.sign || 'pin')}</span>`}<span class="t"><b>${esc(x.name)}</b><small>${esc(x.region?.name || this.region(x.d)?.name || '')}</small></span><span class="m">${metres(far(x))}</span></button>`, n = this.places.length, k = this.places.filter(x => this.knows(x.key)).length, html = `${fr.length ? `<h3>Friends</h3>${fr.map(row).join('')}` : ''}${pl.length ? `<h3>Places <span>${k} of ${n} found</span></h3>${pl.map(row).join('')}` : ''}${!fr.length && !pl.length ? `<p>${s ? 'Nothing by that name yet. Places show up here once you have been there' : 'Places show up here once you have been there'}</p>` : ''}`; this.hits = [...fr, ...pl]; if (html !== this.html) { this.html = html; this.list.innerHTML = html; }
  }
  write(e) { if (e.key === 'Enter') { e.preventDefault(); const x = this.hits?.[0]; if (x && this.input.value) { this.choose(x.id); this.input.blur(); this.el.classList.remove('finds'); } } else if (e.key === 'ArrowDown') { e.preventDefault(); this.list.querySelector('.row')?.focus(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.back(); } }
  // Letters go into the search by themselves.
  key(e) {
    const c = e.code; if (KEYS[c] === 'map' && !this.input.value) { this.hud.shut(); return true; } if (c === 'Escape') { if (!this.back()) this.hud.shut(); return true; } if (e.ctrlKey || e.metaKey || e.altKey || c === 'Tab') return false; if (/^(Arrow|Page|Equal|Minus|Numpad(Add|Subtract))/.test(c)) { this.w.input.keys.add(c); return true; } if ((c === 'Enter' || c === 'Space') && !e.target.closest?.('button')) { this.nearest(); return true; } if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key)) { this.input.focus(); return false; } return false;
  }
  pad({ a, x }) { if (a) { const f = document.activeElement; if (this.picked && this.card.contains(f)) f.click(); else if (this.picked) { const b = this.card.querySelector('.ph-btn:not(:disabled)'); if (b) b.click(); } else this.nearest(); } else if (x && this.picked) this.act('flag'); }
  // What's nearest to the middle of the picture (Enter, or A on a gamepad).
  nearest() { const W = this.hud.W / 2, H = this.hud.H / 2; let best = null, far = 90 * this.hud.u; for (const x of this.pins.values()) if (x.on && x.kind !== 'me' && x.kind !== 'dot') { const k = hypot(x.x - W, x.y - H); if (k < far) { far = k; best = x; } } if (best) this.choose(best.id, true); }

  /* ---- What's picked ---- */
  choose(id, stay) { const x = this.pins.get(id); if (!x || x.kind === 'dot') { if (x) this.choose(this.spot(x.d).id, stay); return; } this.pick(x); this.hud.ui('pick'); if (!stay || x.d.dot(this.o) < .9 || this.z < .3) this.toward(x.d); this.el.classList.remove('finds'); }
  pick(x) { this.picked?.e.classList.remove('at'); this.picked = x; this.said = null; this.card.hidden = !x; this.el.classList.toggle('has', !!x); if (x) { x.e.classList.add('at'); this.info(); this.hud.tell(x.name || 'Something'); } this.tidy = 0; }
  info() {
    const x = this.picked, w = this.w, far = dist(x.d, w.walk.d), r = x.region || this.region(x.d), a = x.key ? about(x.key) : null, may = this.may(x), busy = !!w.gentle, name = x.name || 'Something new', line = x.kind === 'me' ? 'This is where you are' : x.kind === 'friend' ? this.does(x.b) : x.kind === 'quest' ? this.hud.q?.say || '' : x.kind === 'balloon' ? "One of Ambrose's balloons. They stop in every land" : x.kind === 'spot' ? '' : x.kind === 'flag' ? 'You put your flag here' : x.known ? a?.text || '' : 'You have not been here yet';
    const key = [x.id, name, line, metres(far), may, busy, this.hud.kind].join('|'); if (key === this.said) return; const same = this.said?.startsWith(x.id + '|'); this.said = key; const go = may && x.kind !== 'me', b = (k, i, t, cls = '') => `<button type="button" class="ph-btn ${cls}" data-do="${k}">${icon(i)}<span>${t}</span></button>`, focus = same && this.card.contains(document.activeElement) ? document.activeElement.dataset.do : null;
    this.card.innerHTML = `<div class="hd">${x.kind === 'friend' ? face(x.user, x.name, x.avatar) : `<span class="sg" style="--c:${x.colour || 'var(--cream)'}">${icon(x.kind === 'me' ? 'person' : x.sign || (x.kind === 'spot' ? 'pin' : 'search'))}</span>`}<div><h2>${esc(name)}</h2><small>${esc(r?.name || '')}${x.kind === 'me' ? '' : ` · ${metres(far)}`}</small></div></div>${line ? `<p>${esc(line)}</p>` : ''}${x.known ? this.todo(x.key) : ''}${x.kind === 'me' ? '' : `<div class="btns">${go ? b('go', 'go', busy ? 'Not while you carry something' : x.kind === 'friend' ? 'Go to them' : 'Go there', 'main') : ''}${x.kind === 'quest' ? '' : x.kind === 'flag' ? b('unflag', 'close', 'Take the flag away') : b('flag', 'flag', 'Show me the way', go ? '' : 'main')}</div>`}`; const g = this.card.querySelector('[data-do="go"]'); if (g) g.disabled = busy; if (focus) this.card.querySelector(`[data-do="${focus}"]`)?.focus();
  }
  // What one can do there, as far as the place says so itself.
  todo(key) { const l = [...new Set((this.w.places?.spots || []).filter(s => s.place?.key === key && s.say).map(s => s.say))].slice(0, 5); return l.length ? `<ul>${l.map(t => `<li>${icon(this.hud.signOf({ say: t }))}<span>${esc(t)}</span></li>`).join('')}</ul>` : ''; }
  // What a friend is up to.
  does(b) { const w = this.w, p = this.places.filter(x => dist(x.d, b.d) < x.p.r + 8).sort((a, c) => dist(a.d, b.d) - dist(c.d, b.d))[0], at = p ? ` at ${/^The /.test(p.p.name) ? p.p.name[0].toLowerCase() + p.p.name.slice(1) : p.p.name}` : '', m = b.mode; return b.act && w.dances.includes(b.act) ? `Dancing${at}` : b.seat ? `Sitting${at}` : (m === 'glide' ? 'Up in the air' : m === 'ride' ? 'Out on the record' : m === 'swim' || m === 'dive' ? 'In the water' : b.speed > 5 ? 'Running about' : b.speed > .5 ? 'Out for a walk' : 'Standing about') + at; }
  act(k) {
    const x = this.picked, hud = this.hud, way = hud.parts.way; if (!x) return; if (k === 'unflag') { way.put(null); this.pick(null); this.gather(); return; } if (k === 'flag') { way.put({ d: x.d, h: x.h, name: x.kind === 'spot' ? '' : x.name || 'Something new' }); hud.shut(); hud.toast(x.name && x.kind !== 'spot' ? `Follow the flag to ${/^The /.test(x.name) ? x.name[0].toLowerCase() + x.name.slice(1) : x.name}` : 'Follow the flag', { icon: 'flag' }); return; } if (k === 'go') this.travel(x);
  }
  // There at once: on dry ground in front of it, looking at it.
  travel(x) {
    const w = this.w, g = w.e.terrain; if (w.gentle || w.still) return; if (x.kind === 'friend') { const b = x.b, d = near(b.d, b.f, .9, 1.7, new V3()); this.leap(d, toward(d, b.d), b.y + .6, x.name); return; }
    const p = w.map.places[x.key], c = x.d, f = new V3(...p.f), r = p.r || 10; let best = null, top = -1e9; for (const k of [.72, .95, 1.25]) for (let i = 0; i < 12; i++) { const a = i * PI / 6, d = near(c, f, sin(a) * r * k, cos(a) * r * k, new V3()), h = g.height(d), e = near(c, f, sin(a) * r * k + 1.5, cos(a) * r * k + 1.5, new V3()), dry = h - (w.water?.(d) ?? 0), v = (dry > .15 ? 50 : 0) - abs(g.height(e) - h) * 9 - abs(h - p.h) * 1.5 - (1 - cos(a)) * 5 - abs(k - .95) * 6; if (v > top) { top = v; best = { d, h }; } } this.leap(best.d, toward(best.d, c), best.h + .4, x.name);
  }
  // The picture closes over the planet and opens down there.
  leap(d, f, h, name) { this.w.go(d, f, h, { by: 'map', name }); setTimeout(() => { if (this.hud.panel === this) { this.at_once = true; this.hud.shut(); this.at_once = false; } }, 470); }
  // How to use it, for what's in one's hands.
  hints() { const k = this.hud.kind; this.tip.innerHTML = k === 'touch' ? '' : k === 'pad' ? `${cap(padName('jump'), 'pad')}<span>Pick</span>${cap(padName('back'), 'pad')}<span>Back</span>` : `${cap('Drag')}<span>Turn</span>${cap('Wheel')}<span>Nearer</span>${cap('A–Z')}<span>Find</span>${cap(this.hud.keyFor('map') || 'Esc')}<span>Close</span>`; this.el.classList.toggle('pads', k === 'pad'); }
  kind() { this.hints(); if (this.picked) this.info(); }
  dispose() { this.shut(); this.el.remove(); }
}
