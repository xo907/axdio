/* Axdio — The band on the party planet (loaded by party.js after groove.js, before planet.js).
   A stage stands beside the record, facing the dance floor, with drums, a bass, a guitar and keys. Step up to one and
   play along to the song the party plays: the notes come from the song itself (server.py finds them, the same for
   everyone: /api/party/<id>/band), each instrument with its own part, in three difficulties. Notes fall towards the
   line; press its lane as each one reaches it (D F J K, the arrow keys, a gamepad, or tap the lanes). Everyone else
   sees the players on stage playing in time with what they hear: the lights flash on each note that's hit, a miss
   shows, and big combos show above their heads. Cheering in front of the stage fills the players' power faster.
   Hits are judged against what's heard here (the sound card's delay, and a delay one can tap in), and the best score
   for each song, instrument and difficulty is kept in this browser.
   Playing together: everyone on stage fills one band meter with their hits (a miss takes some away); full, the band is
   in sync for a while (points ×2, the lights go wild). Each player in a streak of 10 or more adds a quarter to the
   others' points. Whoever is in front of the stage sees who plays, how it goes and the meter, and can cheer: it fills
   the players' power, and cheering right after a big moment counts extra. */
(() => {
'use strict';
const AX = window.AX, T = window.THREE, G = window.AXStage, Party = AX && AX.Party;
if (!Party || !T || !G || !AX.World || AX.Band) return;
const { REDUCED, haptic, api, esc, D } = AX, { S, merge, put, as, rbox } = G;
const { Beat, near, toward, dist, P, POLE, R } = AX.World, V3 = T.Vector3;
const { sin, cos, abs, min, max, round, floor, PI, exp, random } = Math;
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } } };

const PARTS = ['drums', 'bass', 'guitar', 'keys', 'vocals'], NAMES = ['Drums', 'Bass', 'Guitar', 'Keys', 'Mic'];
const LANE = ['#ff5c8a', '#ffb23e', '#4fe0a0', '#5aa8ff'], KEYS = ['D', 'F', 'J', 'K'], COL = [...LANE, '#c78bff'];      // COL: each instrument's colour
const PADKEYS = ['◀ LB', '▼ X', '▲ A', '▶ B'];
const CODES = [['KeyD', 'ArrowLeft', 'KeyA'], ['KeyF', 'ArrowDown', 'KeyS'], ['KeyJ', 'ArrowUp', 'KeyL'], ['KeyK', 'ArrowRight', 'Semicolon']];
const PADS = [[14, 4, 6], [13, 2], [0, 12, 3], [1, 15, 5, 7]];          // d-pad, face buttons, shoulders: any of them per lane
// Easy, normal, hard: how far ahead notes show (s), and how close a press must be (s).
const LEVELS = [{ name: 'Easy', ahead: 2.1, perfect: .065, good: .14 }, { name: 'Normal', ahead: 1.7, perfect: .052, good: .115 }, { name: 'Hard', ahead: 1.35, perfect: .042, good: .095 }];
// Where each instrument stands on the stage (x to the right as the band sees it, z towards the crowd), and its height.
const SPOTS = [[.25, -.72, .2], [1.5, .3, 0], [-.85, .38, 0], [-1.65, -.5, 0], [.32, .66, 0]];
const STAGE = { w: 4.7, d: 2.5, h: .3 }, BEST = 'axdio_band_best', DELAY = 'axdio_band_delay', LEVEL = 'axdio_band_level';
const BIG = [25, 50, 100, 200, 400], SYNC = 12000;

/* ---- The stage, built with the world ---- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
function build(w) {
  const d = P.stage, f = toward(d, POLE), g = w.spot(d, f), H = STAGE.h, W2 = STAGE.w / 2, D2 = STAGE.d / 2;
  const top = new T.Group(); top.position.y = H; g.add(top); g.updateMatrixWorld(true);
  // The floor: dark boards on a skirt, a lit edge at the front, steps at both sides.
  w.solid(g, [as(S.WOOD, put(rbox(STAGE.w, H, STAGE.d, .05, 3), '#3a2c3f', 0, H / 2 - .05, 0), [-1, 1].map(k => put(rbox(.5, .14, .5, .03), '#4b3a4f', k * (W2 + .22), .07, -.2)), [-1, 1].map(k => put(rbox(.45, .14, .5, .03), '#4b3a4f', k * (W2 + .22), .05, .3))),
    as(S.MATTE, put(rbox(STAGE.w - .1, .02, STAGE.d - .1, .01), '#2a2131', 0, H - .04, 0))]);
  for (let i = 0; i < 9; i++) w.solid(g, [as(S.WOOD, put(rbox(STAGE.w - .14, .012, .24, .006), i % 2 ? '#5a4252' : '#523c4c', 0, H - .025, -D2 + .2 + i * .265))], { shadow: false });
  // The back: two towers and a beam with lamps, a dark cloth with stars between.
  const truss = [];
  for (const k of [-1, 1]) truss.push(put(rbox(.16, 2.7, .16, .03), '#2c2a36', k * (W2 - .12), H + 1.35, -D2 + .12));
  truss.push(put(rbox(STAGE.w, .16, .16, .03), '#2c2a36', 0, H + 2.7, -D2 + .12), put(rbox(STAGE.w - .4, .1, .1, .02), '#2c2a36', 0, H + 2.62, .1));
  for (const k of [-1, 1]) truss.push(put(rbox(.1, .1, STAGE.d - .3, .02), '#2c2a36', k * (W2 - .12), H + 2.62, -D2 / 2 + .25));
  w.solid(g, [as(S.METAL, truss)]);
  const cloth = canvasTex(512, 256, (x, cw, ch) => { const gr = x.createLinearGradient(0, 0, 0, ch); gr.addColorStop(0, '#1a1430'); gr.addColorStop(1, '#2d1d3e'); x.fillStyle = gr; x.fillRect(0, 0, cw, ch); for (let i = 0; i < 70; i++) { const a = random(), px = random() * cw, py = random() * ch; x.fillStyle = `rgba(255,${200 + floor(a * 55)},${170 + floor(a * 85)},${.35 + a * .5})`; x.beginPath(); x.arc(px, py, .8 + a * 1.8, 0, 7); x.fill(); } x.font = '800 54px system-ui, sans-serif'; x.textAlign = 'center'; x.fillStyle = 'rgba(255,220,240,.16)'; x.fillText('♪ ♫ ♪', cw / 2, ch * .62); });
  w.trash.push(cloth);
  const back = new T.Mesh(new T.PlaneGeometry(STAGE.w - .36, 2.45), new T.MeshBasicMaterial({ map: cloth, color: '#9a8fb0' })); back.position.set(0, H + 1.33, -D2 + .1); g.add(back);
  // The lights: an edge along the front, and a lamp over each instrument whose light falls on the player.
  const led = new T.Mesh(new T.BoxGeometry(STAGE.w - .1, .035, .035), new T.MeshBasicMaterial({ color: '#fff' })); led.position.set(0, H - .03, D2 + .005); g.add(led);
  const cone = new T.CylinderGeometry(.08, .62, 2.55, 28, 1, true); cone.translate(0, -1.275, 0); w.trash.push(cone);
  const beamMat = () => new T.ShaderMaterial({ uniforms: { c: { value: new T.Color('#fff') }, a: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; vY = uv.y; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 c; uniform float a; varying vec3 vN; varying vec3 vV; varying float vY; void main() { float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(c * pow(f, 2.0) * (0.25 + 0.75 * vY) * a, 1.0); }' });
  const lamps = SPOTS.map(([x, z]) => {
    const h = new T.Group(); h.position.set(x, H + 2.55, z * .3 - .15); g.add(h); w.solid(h, [as(S.MATTE, put(new T.CylinderGeometry(.09, .12, .2, 20), '#24222c', 0, 0, 0)), as(S.METAL, put(new T.TorusGeometry(.12, .015, 8, 24), '#9a96a8', 0, -.1, 0, 1, 1, 1, PI / 2))]);
    const lens = new T.Mesh(new T.CircleGeometry(.1, 20), new T.MeshBasicMaterial({ color: '#fff' })); lens.rotation.x = PI / 2; lens.position.y = -.105; h.add(lens);
    const m = beamMat(); w.trash.push(m); const b = new T.Mesh(cone, m); b.renderOrder = 6; b.visible = false; h.add(b);
    h.lookAt(g.localToWorld(new V3(x, H, z))); h.rotateX(-PI / 2);
    return { h, lens, beam: b, m, k: 0, c: new T.Color('#fff') };
  });
  // The instruments.
  const kit = new T.Group(), keys = new T.Group(), guitar = new T.Group(), bass = new T.Group(); kit.userData.clean = keys.userData.clean = guitar.userData.clean = bass.userData.clean = true;
  const [dx, dz, dy] = SPOTS[0]; kit.position.set(dx, dy, dz + .42); top.add(kit);
  w.solid(top, [as(S.WOOD, put(rbox(1.3, dy, .95, .03), '#4b3a4f', dx, dy / 2, dz + .2))]);
  const shell = '#d23a5a', chrome = '#c9c6d6';
  w.solid(kit, [as(S.GLOSS, put(new T.CylinderGeometry(.24, .24, .3, 32), shell, 0, .25, .05, 1, 1, 1, PI / 2), put(new T.CylinderGeometry(.11, .11, .12, 28), shell, -.2, .46, -.06), put(new T.CylinderGeometry(.12, .12, .14, 28), shell, .08, .55, .02, 1, 1, 1, .3, 0, -.25), put(new T.CylinderGeometry(.14, .14, .2, 28), shell, .3, .3, -.12)),
    as(S.MATTE, put(new T.CircleGeometry(.235, 32), '#f4efe6', 0, .25, .205), put(new T.CylinderGeometry(.105, .105, .005, 28), '#f4efe6', -.2, .523, -.06)),
    as(S.METAL, put(new T.CylinderGeometry(.008, .008, .5, 8), chrome, -.2, .2, -.06), put(new T.CylinderGeometry(.008, .008, .78, 8), chrome, -.42, .39, .02), put(new T.CylinderGeometry(.008, .008, .9, 8), chrome, .42, .45, .05), put(new T.TorusGeometry(.24, .01, 8, 40), chrome, 0, .25, .2))]);
  const cym = (x, y, z, r, tilt) => { const m = new T.Mesh(merge([as(S.METAL, put(new T.ConeGeometry(r, .035, 32, 1, true), '#e6b84a', 0, 0, 0))]), G.clean); m.position.set(x, y, z); m.rotation.z = tilt; kit.add(m); return m; };
  const hat = cym(-.42, .78, .02, .14, 0), crash = cym(.42, .92, .05, .19, -.25);
  w.solid(kit, [as(S.METAL, put(new T.ConeGeometry(.14, .03, 32, 1, true), '#d9a83c', -.42, .74, .02, 1, -1, 1))]);
  const stool = new T.Group(); stool.position.set(dx, dy, dz - .2); top.add(stool); w.solid(stool, [as(S.METAL, put(new T.CylinderGeometry(.02, .03, .3, 10), chrome, 0, .15, 0)), as(S.WEAVE, put(new T.CylinderGeometry(.15, .14, .07, 24), '#2a2632', 0, .32, 0))]);
  // Keys on an X stand: four lit zones show which lane is played.
  const [kx, kz] = SPOTS[3]; keys.position.set(kx, 0, kz + .38); top.add(keys);
  const keyTex = canvasTex(512, 64, (x, cw, ch) => { x.fillStyle = '#f7f3ea'; x.fillRect(0, 0, cw, ch); x.fillStyle = '#2a2632'; for (let i = 0; i <= 28; i++) x.fillRect(i * cw / 28 - 1, 0, 2, ch); for (let i = 0; i < 28; i++) if ([0, 1, 3, 4, 5].includes(i % 7)) x.fillRect((i + .68) * cw / 28, 0, cw / 28 * .64, ch * .6); });
  w.trash.push(keyTex);
  w.solid(keys, [as(S.METAL, [-1, 1].flatMap(k => [put(new T.CylinderGeometry(.012, .012, .62, 8), '#3a3844', k * .3, .26, 0, 1, 1, 1, .6), put(new T.CylinderGeometry(.012, .012, .62, 8), '#3a3844', k * .3, .26, 0, 1, 1, 1, -.6)])), as(S.GLOSS, put(rbox(.82, .06, .26, .02), '#23202c', 0, .5, 0))]);
  const kb = new T.Mesh(new T.PlaneGeometry(.76, .13), new T.MeshBasicMaterial({ map: keyTex, color: '#cfc8c0' })); kb.rotation.x = -PI / 2 + .12; kb.position.set(0, .535, .05); keys.add(kb);
  const zones = LANE.map((c, i) => { const z = new T.Mesh(new T.PlaneGeometry(.18, .13), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false })); z.rotation.x = -PI / 2 + .12; z.position.set(-.285 + i * .19, .54, .05); keys.add(z); return z; });
  // A guitar and a bass, on stands until somebody picks them up.
  const axe = (grp, body, long, wide) => { w.solid(grp, [as(S.GLOSS, put(new T.CylinderGeometry(.12 * wide, .12 * wide, .05, 28), body, 0, -.02, 0, 1, 1, 1, PI / 2), put(new T.CylinderGeometry(.09 * wide, .09 * wide, .05, 28), body, 0, .12, 0, 1, 1, 1, PI / 2)), as(S.WOOD, put(rbox(.045, long, .025, .008), '#6b4630', 0, .14 + long / 2, .0), put(rbox(.07, .1, .02, .01), '#3a2a22', 0, .19 + long, 0)), as(S.METAL, put(rbox(.12, .02, .01, .004), '#e8e4f0', 0, -.04, .03), [0, 1, 2].map(i => put(new T.CylinderGeometry(.014, .014, .012, 10), '#e8e4f0', .06, -.08 + i * .04, .03, 1, 1, 1, PI / 2)))]); grp.userData.clean = true; return grp; };
  axe(guitar, '#2f7fd8', .42, 1); axe(bass, '#f0a030', .56, 1.08);
  const stands = [[bass, 1], [guitar, 2]].map(([grp, i]) => { const [x, z] = SPOTS[i], st = new T.Group(); st.position.set(x + .35, 0, z - .25); top.add(st); w.solid(st, [as(S.METAL, put(new T.CylinderGeometry(.01, .01, .3, 8), '#3a3844', 0, .15, 0), [-1, 1].map(k => put(new T.CylinderGeometry(.008, .008, .2, 6), '#3a3844', k * .06, .05, 0, 1, 1, 1, 0, 0, k * .9)))]); return st; });
  const rest = i => { const grp = i === 1 ? bass : guitar, st = stands[i === 1 ? 0 : 1]; st.add(grp); grp.position.set(0, .2, 0); grp.rotation.set(-.15, 0, 0); grp.scale.setScalar(1); };
  rest(1); rest(2);
  // Where each player stands (or sits, at the drums): seats, so the server keeps one player to each.
  const seats = SPOTS.slice(0, 4).map(([x, z, y], i) => { w.seat(top, x, i ? y : y + .3, i ? z : z - .2, 0, near(d, f, x, z), `Play the ${NAMES[i].toLowerCase()}`); const s = w.seats[w.seats.length - 1]; s.band = i; s.at = near(d, f, x, D2 + .45); return s; });       // stepped up to from the front edge
  // The mic on a stand at the front; whoever sings takes it in hand.
  const [mx, mz] = SPOTS[4], stand = new T.Group(); stand.position.set(mx + .42, 0, mz + .3); top.add(stand);
  w.solid(stand, [as(S.METAL, [put(new T.CylinderGeometry(.13, .15, .025, 24), '#2a2832', 0, .012, 0), put(new T.CylinderGeometry(.011, .011, 1.32, 8), '#3a3844', 0, .67, 0), put(new T.CylinderGeometry(.018, .014, .07, 10), '#3a3844', 0, 1.33, -.01, 1, 1, 1, -.5)])]);
  const mic = new T.Group(); mic.userData.clean = true;
  w.solid(mic, [as(S.MATTE, put(new T.CylinderGeometry(.017, .012, .15, 12), '#1d1b22', 0, -.04, 0)), as(S.METAL, [put(new T.SphereGeometry(.032, 14, 10), '#c9c6d6', 0, .055, 0), put(new T.TorusGeometry(.03, .004, 6, 18), '#e6b84a', 0, .03, 0, 1, 1, 1, PI / 2)])]);
  const restMic = () => { stand.add(mic); mic.position.set(0, 1.39, -.03); mic.rotation.set(-.5, 0, 0); mic.scale.setScalar(1); };
  restMic();
  w.solids.push([near(d, f, -1.4, 0), 1.25], [near(d, f, 0, 0), 1.25], [near(d, f, 1.4, 0), 1.25]);
  w.band = { g, top, d, f, led, lamps, kit, hat, crash, keys, zones, guitar, bass, rest, mic, restMic, seats, front: near(d, f, 0, D2 + 1.6) };
}
// The mic's place, made after all the planet's other seats (world.js calls it last), so older pages count the seats the same.
function micSeat(w) {
  const b = w.band; if (!b || b.seats.length > 4) return; const [x, z] = SPOTS[4];
  w.seat(b.top, x, 0, z, 0, near(b.d, b.f, x, z), 'Sing at the mic'); const s = w.seats[w.seats.length - 1]; s.band = 4; s.at = near(b.d, b.f, x, STAGE.d / 2 + .45); b.seats.push(s);
}

/* ---- The song's notes, kept for each song ---- */
const charts = new Map();
function chartOf(rel) {
  if (!rel || !Party.v) return null; let c = charts.get(rel);
  if (!c) { c = { state: 'ask', at: 0, data: null, notes: {} }; charts.set(rel, c); if (charts.size > 12) charts.delete(charts.keys().next().value); }
  const now = performance.now();
  if ((c.state === 'ask' || c.state === 'pending') && now >= c.at) {
    c.state = 'asking'; const id = Party.v.id;
    api(`/api/party/${id}/band?rel=${encodeURIComponent(rel)}`).then(v => { if (v.chart) { c.state = 'ok'; c.data = v.chart; } else if (v.pending || v.busy) { c.state = 'pending'; c.at = performance.now() + 2500; } else c.state = 'none'; })
      .catch(e => { c.state = e && e.status === 404 ? 'none' : 'pending'; c.at = performance.now() + 6000; });
  }
  return c;
}
// One instrument's notes at one difficulty: [{t, lane, n}], n counting from 0.
function notesOf(c, part, lvl) {
  if (!c || c.state !== 'ok') return null; const k = part + ':' + lvl; if (c.notes[k]) return c.notes[k];
  const src = (c.data.parts || {})[PARTS[part]] || [], hl = (c.data.holds || {})[PARTS[part]] || [], out = [];
  for (let i = 0; i + 1 < src.length; i += 2) if ((src[i + 1] >> 2) <= lvl) { const len = (hl[i >> 1] || 0) / 1000; out.push({ t: src[i] / 1000, lane: src[i + 1] & 3, n: out.length, len: len >= (lvl ? .4 : .6) ? len : 0 }); }
  return (c.notes[k] = out);
}
// The last note at or before t (binary search), or -1.
function before(list, t) { let lo = 0, hi = list.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }

const Band = {
  build, micSeat,
  open(pl) {
    this.pl = pl; this.on = false; this.el = null; this.run = null; this.ck = null; this.res = null; this.cal = null; this.pads = []; this.sent = []; this.lastJ = ''; this.downs = [0, 1, 2, 3].map(() => new Set()); this.gp = 0;
    this.lvl = clampLvl(store.get(LEVEL) == null ? 1 : +store.get(LEVEL)); this.delay = +store.get(DELAY) || 0; this.learn = [];
    this.crew = []; this.meter = 0; this.sync = 0; this.hot = 0; this.cheering = new Set(); this.roarAt = 0; this.wel = null; this.after = null; this.beatN = 0;
  },
  shut() { if (this.on) this.leave(true); if (this.el) this.el.remove(); if (this.wel) this.wel.remove(); this.el = this.wel = null; this.pl = null; },
  // The seat one is on, if it's the band's.
  mine() { const pl = this.pl, m = pl && pl.me, b = pl && pl.w && pl.w.band; if (!m || !b || m.seat < 0) return -1; const s = pl.w.seats[m.seat]; return s && s.band != null ? s.band : -1; },
  partOf(p) { const w = this.pl && this.pl.w; if (!w || !w.band || p.seat < 0) return -1; const s = w.seats[p.seat]; return s && s.band != null ? s.band : -1; },

  /* ---- Getting on and off the stage ---- */
  enter(seat) {
    const pl = this.pl, m = pl.me; if (!m || seat.taken) return; if (m.seat >= 0) pl.stand();
    m.act = 'idle'; m.until = 0; m.seat = seat.i; seat.taken = m.user; pl.go = null; pl.thumb = null; if (pl.stick) pl.stick.hidden = true; pl.keys.clear();
    this.on = true; this.inst = seat.band; this.run = null; this.res = null; this.hud(); this.el.hidden = false; pl.el.classList.add('banding'); this.paint(true);
    pl.Sound.chord([392, 493.88, 587.33], .05, .3); haptic(15); pl.live(`You're on the ${NAMES[seat.band].toLowerCase()}. Press ${KEYS.join(' ')} as the notes reach the line${seat.band === 4 ? ', and keep holding the long ones' : ''}`); pl.poke();
  },
  leave(quiet) {
    const pl = this.pl; this.on = false; if (this.downs) this.downs.forEach(x => x.clear()); this.run = null; this.cal = null; this.paintCal(); if (this.el) this.el.hidden = true; if (!pl) return; pl.el && pl.el.classList.remove('banding');
    if (!quiet && pl.me && pl.me.seat >= 0) { pl.stand(); pl.poke(); }
  },
  setLevel(l) { this.lvl = clampLvl(l); store.set(LEVEL, String(this.lvl)); this.run = null; this.paint(true); },

  /* ---- The clock: where the song is, as it's heard here ---- */
  late() { const c = AX.FX && AX.FX.ctx, dev = c ? min(.35, (c.outputLatency || 0) + (c.baseLatency || 0)) : 0, o = this.learn, l = o.length >= 6 ? [...o].sort((a, b) => a - b)[o.length >> 1] : 0; return dev + this.delay / 1000 + max(-.06, min(.06, l)); },
  // Where the song is: what this player plays, if it's near where the party is.
  src(st) { const raw = Party.target(), a = D && D.a; return a && !a.paused && st.playing && a.currentTime > 0 && abs(a.currentTime - raw) < 1.5 ? a.currentTime : raw; },
  clock(dt) {
    const v = Party.v, st = v && v.state; if (!st || !st.rel) { this.ck = null; return null; }
    const raw = this.src(st);
    const c = this.ck;
    if (!c || c.item !== st.item || abs(raw - c.t) > .3 || !st.playing) this.ck = { item: st.item, rel: st.rel, t: raw, playing: st.playing };
    else { c.t += dt; c.t += (raw - c.t) * min(1, dt * 4); c.playing = true; }
    return this.ck;
  },

  /* ---- Playing ---- */
  start(ck, notes) {
    const L = LEVELS[this.lvl], from = ck.t - this.late() + .25;
    this.run = { item: ck.item, rel: ck.rel, notes, lvl: this.lvl, inst: this.inst, next: max(0, before(notes, from) + 1), judged: new Map(), score: 0, combo: 0, top: 0, n: [0, 0, 0], power: 0, star: 0, last: -1, lastLane: 0, lastT: 0, miss: -9, from, words: [], flash: [0, 0, 0, 0], L, pos: from, joined: from > 8, hold: null, best: 0, beat: 0 };
    const old = this.bestOf(ck.rel, this.inst, this.lvl); this.run.best = old && !this.run.joined ? old[0] : 0;
  },
  // The song jumped (someone seeked): a long note ends, notes from the new place on can be played (again), and the
  // run no longer counts as a best (going back could play the same notes twice). Pauses don't come here.
  jump(r, pos) {
    if (r.hold) { r.hold = null; }
    if (pos < r.pos) for (let i = max(0, before(r.notes, pos)); i < r.notes.length; i++) { const q = r.notes[i]; if (q.t > pos) r.judged.delete(q.n); }
    r.next = max(0, before(r.notes, pos) + 1); r.from = pos; r.jumped = 1; r.best = 0; r.pos = pos;
  },
  press(lane, by) {
    if (!this.on) return; if (by) this.downs[lane].add(by); if (this.cal) { this.calTap(); return; }
    const r = this.run; this.flashLane(lane); if (!r || !this.ck || !this.ck.playing) return;
    const pos = r.pos, L = r.L, list = r.notes; let best = null, bd = 9;
    for (let i = max(0, r.next - 4); i < list.length; i++) { const q = list[i]; if (q.t > pos + L.good) break; if (q.lane !== lane || r.judged.has(q.n)) continue; const e = abs(q.t - pos); if (e < bd) { bd = e; best = q; } }
    if (!best || bd > L.good) return;                     // nothing to play there: no harm done
    const off = pos - best.t, perfect = bd <= L.perfect; this.learn.push(off); if (this.learn.length > 16) this.learn.shift();
    this.judge(best, perfect ? 2 : 1, off);
  },
  // A finger, key or button let go: a long note held on it ends there.
  release(lane, by) { this.downs[lane].delete(by); const r = this.run, h = r && r.hold; if (h && h.lane === lane && !this.downs[lane].size) this.held(r, false); },
  // A long note's end: held all the way, or let go early (what was held still counts).
  held(r, all) {
    const h = r.hold; r.hold = null; if (!h) return;
    if (all) { r.score += round(150 * this.mult(r)); this.word('Held!', COL[4], h.lane); r.flash[h.lane] = performance.now(); }
    else if (r.pos < h.end - .15) this.word('Let go early', '#c9c3e6', h.lane);
  },
  mult(r) { return (1 + min(3, floor(r.combo / 10))) * (r.star || this.synced() ? 2 : 1) * this.together(); },
  judge(q, how, off) {
    const r = this.run; r.judged.set(q.n, how); this.sent.push([q.n, how]); if (this.sent.length > 12) this.sent.shift();
    if (how) {
      r.combo++; r.top = max(r.top, r.combo); r.n[how === 2 ? 0 : 1]++; const mult = 1 + min(3, floor(r.combo / 10)); r.score += round((how === 2 ? 100 : 50) * mult * (r.star || this.synced() ? 2 : 1) * this.together());
      if (q.len) { if (r.hold) this.held(r, false); r.hold = { q, lane: q.lane, end: q.t + q.len, acc: 0 }; }
      if (r.best && !r.beat && r.score > r.best) { r.beat = 1; this.big('New best!'); this.pl.Sound.chord([659.25, 830.61, 987.77], .04, .25); }
      r.power = min(1, r.power + (how === 2 ? .022 : .01)); r.last = q.n; r.lastLane = q.lane; r.lastT = performance.now();
      this.word(how === 2 ? 'Perfect' : off < 0 ? 'Good · early' : 'Good · late', how === 2 ? LANE[q.lane] : '#fff', q.lane);
      if (BIG.includes(r.combo)) { this.big(`${r.combo} in a row!`); this.hot = performance.now(); }
      if (r.power >= 1 && !r.star) { r.star = performance.now() + 9000; r.power = 1; this.hot = performance.now(); this.big('Big moment! Points ×2'); this.pl.Sound.chord([523.25, 659.25, 783.99, 1046.5], .05, .35); haptic(30); }
    } else { if (r.combo >= 10) this.word(`Combo ${r.combo} lost`, '#c9c3e6', q.lane); r.combo = 0; r.n[2]++; r.miss = performance.now(); }
    this.feed(how); this.pl.poke();
  },
  word(t, c, lane) { const r = this.run; if (!r) return; r.words.push({ t, c, lane, at: performance.now() }); if (r.words.length > 4) r.words.shift(); },
  big(t) { const e = this.el && this.el.querySelector('.bd-big'); if (!e) return; e.textContent = t; e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; e.classList.add('on'); clearTimeout(this.bigT); this.bigT = setTimeout(() => e.classList.remove('on'), 1800); this.pl.live(t); },
  flashLane(l) { if (this.run) this.run.flash[l] = performance.now(); else (this.flash0 = this.flash0 || [0, 0, 0, 0])[l] = performance.now(); },
  // The song ended or changed: how it went.
  finish(r) {
    const total = r.n[0] + r.n[1] + r.n[2]; if (total < 8) return;
    const acc = (r.n[0] + r.n[1] * .6) / total, stars = acc >= .95 ? 5 : acc >= .85 ? 4 : acc >= .7 ? 3 : acc >= .5 ? 2 : 1, t = Party.track ? Party.track() : null;
    let all = {}; try { all = JSON.parse(store.get(BEST) || '{}') || {}; } catch (e) { all = {}; }
    const key = `${r.rel}|${r.inst}|${r.lvl}`, old = all[key], best = !r.joined && !r.jumped && (!old || r.score > old[0]);
    if (best) { all[key] = [r.score, stars, r.top, Date.now()]; const ks = Object.keys(all); if (ks.length > 400) ks.sort((a, b) => all[a][3] - all[b][3]).slice(0, ks.length - 400).forEach(k => delete all[k]); store.set(BEST, JSON.stringify(all)); }
    let n = +store.get('axdio_band_songs') || 0; store.set('axdio_band_songs', String(n + 1));
    if (!r.joined) { store.set('axdio_planet_bandsongs', String(max(+store.get('axdio_planet_bandsongs') || 0, n) + 1)); const B = AX.PlanetBook; if (B) { if (B.check) B.check(); if (B.mark && r.inst === 4) B.mark('singer'); if (B.mark && r.n[2] === 0 && total >= 20 && !r.jumped && !r.skip) B.mark('allnotes'); } }
    const crew = (this.lastCrew || []).filter(c => c.score > 0);
    this.res = { band: crew.length >= 2 ? crew : null, title: this.title || (t && t.title) || 'This song', inst: r.inst, lvl: r.lvl, score: r.score, acc, stars, top: r.top, n: r.n, best, old: old && old[0], joined: r.joined, jumped: r.jumped, full: r.n[2] === 0 && total >= 20 && !r.jumped && !r.skip, at: performance.now() };
    this.paintResult(); this.pl.Sound.chord(stars >= 4 ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [392, 493.88, 587.33], .08, .35);
  },
  bestOf(rel, inst, lvl) { try { const a = JSON.parse(store.get(BEST) || '{}'); return (a && a[`${rel}|${inst}|${lvl}`]) || null; } catch (e) { return null; } },

  /* ---- Sound delay: tap along with the song's beat ---- */
  // Listening only: the notes and beat lines leave the road, so the taps follow the sound, not the picture. Each tap is
  // set against the song's nearest beat; after ten, the middle ones' average is added to the delay.
  calibrate() { if (!this.run || !this.ck || !this.ck.playing) { this.pl.live('Setting the sound delay needs a song playing'); return; } if (this.run.hold) this.held(this.run, false); this.cal = { taps: [], marks: [] }; this.paint(true); this.paintCal(); this.pl.live('Listen, and tap any lane on the beat you hear. Ten taps'); },
  calTap() {
    const c = this.cal, ch = chartOf(this.ck && this.ck.rel), beats = ch && ch.data && ch.data.beats; if (!c || c.done != null || !beats || !this.run) return;
    const pos = this.run.pos * 1000; let b = 1e9; for (const x of beats) { if (abs(x - pos) < abs(b)) b = x - pos; if (x > pos + 1000) break; }
    this.flashLane(1); if (abs(b) >= 280) { c.marks.push({ off: null, at: performance.now() }); this.paintCal(); return; }   // nowhere near a beat: not counted
    c.taps.push(-b); c.marks.push({ off: -b, at: performance.now() }); if (c.marks.length > 12) c.marks.shift();
    if (c.taps.length >= 10) { const s = [...c.taps].sort((a, b2) => a - b2), mid = s.slice(2, -2), o = mid.reduce((a, x) => a + x, 0) / mid.length; this.setDelay(this.delay + o); c.done = this.delay; c.at = performance.now(); this.pl.live(`Sound delay set to ${this.delay} ms`); haptic(20); this.pl.Sound.chord([523.25, 659.25, 783.99], .04, .25); }
    this.paint(true); this.paintCal();
  },
  setDelay(ms) { this.delay = round(max(-250, min(400, ms))); store.set(DELAY, String(this.delay)); this.learn = []; },
  endCal() { this.cal = null; this.paint(true); this.paintCal(); },
  paintCal() {
    const e = this.el && this.el.querySelector('.bd-calp'); if (!e) return; const c = this.cal; e.hidden = !c; if (!c) return;
    const n = c.taps.length, sg = v => `${v > 0 ? '+' : ''}${round(v)} ms`, last = c.marks[c.marks.length - 1];
    e.querySelector('.cp-dots').innerHTML = Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    e.querySelector('.cp-line').innerHTML = '<s></s>' + c.marks.filter(m => m.off != null).map((m, i, a) => `<i style="left:${(50 + max(-50, min(50, m.off / 5))).toFixed(1)}%;opacity:${(.35 + .65 * (i + 1) / a.length).toFixed(2)}"></i>`).join('');
    e.querySelector('.cp-say').textContent = c.done != null ? `Done: sound delay ${sg(c.done)}` : !last ? 'Listen, and tap any lane (or Space) on each beat you hear' : last.off == null ? 'That was between beats: try again' : abs(last.off) < 25 ? 'Right on the beat' : `${abs(round(last.off))} ms ${last.off > 0 ? 'late' : 'early'}`;
    e.querySelector('.cp-now').textContent = `Now ${this.delay ? sg(this.delay) : '0 ms'}${n && c.done == null ? ` · ${n} of 10` : ''}`;
    e.classList.toggle('done', c.done != null);
  },

  /* ---- Keys, gamepads and fingers ---- */
  key(e, down) {
    if (!this.on) return false; const c = e.code || '';
    if (!down) { const l = CODES.findIndex(x => x.includes(c)); if (l >= 0) this.release(l, 'k' + c); return l >= 0; }
    if (c === 'Escape') { e.preventDefault(); if (this.cal) this.endCal(); else if (this.res) { this.res = null; this.paintResult(); } else this.leave(); return true; }
    const lane = CODES.findIndex(x => x.includes(c)); if (lane >= 0) { e.preventDefault(); if (!e.repeat) this.press(lane, 'k' + c); return true; }
    if (c === 'Space' && this.cal) { e.preventDefault(); this.calTap(); return true; }
    if (/^Key[WS]$|^Space$|^Shift/.test(c)) return true;     // no walking or jumping off mid-song
    return false;
  },
  pad() {
    let g = null; try { for (const p of navigator.getGamepads ? navigator.getGamepads() : []) if (p && p.connected) { g = p; break; } } catch (e) { return; } this.gpOn = !!g; if (!g) return;
    PADS.forEach((list, lane) => { const on = list.some(b => g.buttons[b] && g.buttons[b].pressed), was = this.pads[lane]; this.pads[lane] = on; if (on && !was) this.press(lane, 'g'); else if (!on && was) this.release(lane, 'g'); if (on) this.gp = performance.now(); });
    const back = g.buttons[8] && g.buttons[8].pressed; if (back && !this.padBack) this.leave(); this.padBack = back;
  },

  /* ---- On screen ---- */
  hud() {
    if (this.el || !this.pl || !this.pl.el) return this.el; const e = this.el = document.createElement('div'); e.className = 'pl-band'; e.hidden = true;
    e.innerHTML = `<div class="bd-bar"><b class="bd-what"></b><span class="bd-pb"></span><div class="bd-lv" role="radiogroup" aria-label="Difficulty">${LEVELS.map((l, i) => `<button type="button" role="radio" data-l="${i}">${l.name}</button>`).join('')}</div><button type="button" class="bd-cal">Sound delay</button><button type="button" class="bd-out" aria-label="Leave the stage (Esc, or Back on a gamepad)">Leave</button></div>
      <div class="bd-road"><canvas aria-hidden="true"></canvas><div class="bd-crew pl-crew" hidden></div><div class="bd-lanes">${KEYS.map((k, i) => `<button type="button" data-lane="${i}" aria-label="Lane ${i + 1} (${k})"></button>`).join('')}</div><b class="bd-big" aria-hidden="true"></b><div class="bd-msg"></div><div class="bd-calp" role="dialog" aria-label="Sound delay" hidden><b>Sound delay</b><p class="cp-say" aria-live="polite"></p><div class="cp-dots" aria-hidden="true"></div><div class="cp-scale" aria-hidden="true"><span>early</span><div class="cp-line"></div><span>late</span></div><p class="cp-now"></p><div class="cp-btns"><button type="button" class="cp-zero">Set to 0</button><button type="button" class="cp-done">Done</button></div></div></div><div class="bd-res" hidden></div>`;
    e.querySelector('.bd-lv').addEventListener('click', ev => { const b = ev.target.closest('[data-l]'); if (b) { this.setLevel(+b.dataset.l); b.blur(); } });
    e.querySelector('.bd-cal').addEventListener('click', ev => { ev.currentTarget.blur(); this.cal ? this.endCal() : this.calibrate(); });
    e.querySelector('.cp-done').addEventListener('click', ev => { ev.currentTarget.blur(); this.endCal(); });
    e.querySelector('.cp-zero').addEventListener('click', ev => { ev.currentTarget.blur(); this.setDelay(0); if (this.cal) { this.cal = { taps: [], marks: [] }; } this.pl.live('Sound delay set to 0 ms'); this.paint(true); this.paintCal(); });
    e.querySelector('.bd-out').addEventListener('click', () => this.leave());
    e.querySelectorAll('.bd-lanes button').forEach(b => { b.addEventListener('pointerdown', ev => { ev.preventDefault(); try { b.setPointerCapture(ev.pointerId); } catch (x) { /* fine */ } this.press(+b.dataset.lane, 'p' + ev.pointerId); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, ev => this.release(+b.dataset.lane, 'p' + ev.pointerId)); b.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); this.press(+b.dataset.lane); } }); });
    e.querySelector('.bd-res').addEventListener('click', ev => { if (ev.target.closest('.bd-again')) { this.res = null; this.paintResult(); } });
    this.cv = e.querySelector('canvas'); this.cx = this.cv.getContext('2d'); this.pl.el.appendChild(e); return e;
  },
  // The bits around the road that change now and then.
  paint(force) {
    const e = this.el; if (!e || !this.on) return; const r = this.run, ch = this.ck && chartOf(this.ck.rel);
    const what = `${NAMES[this.inst]}${r ? ` · ${r.score.toLocaleString()}` : ''}`, w = e.querySelector('.bd-what'); if (w.textContent !== what) w.textContent = what;
    // One's best for this song on this instrument and difficulty, and when it's beaten.
    const old = this.ck && this.ck.rel ? this.bestOf(this.ck.rel, this.inst, this.lvl) : null, pb = e.querySelector('.bd-pb');
    const pt = r && r.beat ? 'New best!' : r && (r.joined || r.jumped) ? '' : old ? `Best ${old[0].toLocaleString()} ${'★'.repeat(old[1])}` : this.ck && this.ck.rel ? 'First time on this song' : '';
    if (pb.textContent !== pt) { pb.textContent = pt; pb.hidden = !pt; pb.classList.toggle('new', !!(r && r.beat)); }
    if (force) e.querySelectorAll('.bd-lv button').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.l === this.lvl)));
    const cal = e.querySelector('.bd-cal'), ct = this.cal ? 'Done' : `Sound delay${this.delay ? ` ${this.delay > 0 ? '+' : ''}${this.delay} ms` : ''}`; if (cal.textContent !== ct) cal.textContent = ct;
    const msg = this.cal ? '' : !this.ck ? 'Waiting for a song' : !this.ck.playing ? 'The music is paused' : !ch || ch.state === 'asking' || ch.state === 'ask' || ch.state === 'pending' ? 'Listening to the song…' : ch.state === 'none' ? "This song can't be played on stage. The next one can" : '';
    const m = e.querySelector('.bd-msg'); if (m.textContent !== msg) { m.textContent = msg; m.hidden = !msg; }
    const cw = e.querySelector('.bd-crew'), many = this.crew.length >= 2, fans = this.fans(), html = many || fans ? this.crewHtml(performance.now(), true) + (fans ? `<p class="bd-fans">${fans} cheering</p>` : '') : '';
    if (cw.innerHTML !== html) cw.innerHTML = html; cw.hidden = !html;
  },
  paintResult() {
    const e = this.el && this.el.querySelector('.bd-res'); if (!e) return; const s = this.res; e.hidden = !s; if (!s) return;
    const pct = round(s.acc * 100), st = '★'.repeat(s.stars) + '☆'.repeat(5 - s.stars);
    e.innerHTML = `<small>${esc(NAMES[s.inst])} · ${LEVELS[s.lvl].name}</small><b class="t">${esc(s.title)}</b><div class="st" aria-label="${s.stars} of 5 stars">${st}</div>
      <div class="sc">${s.score.toLocaleString()}</div>${s.best && s.old ? '<div class="nb">New best!</div>' : s.full ? '<div class="nb">Every note!</div>' : s.joined ? '<div class="nb dim">Joined partway: not counted as a best</div>' : s.jumped ? '<div class="nb dim">The song jumped: not counted as a best</div>' : s.old ? `<div class="nb dim">Best ${s.old.toLocaleString()}</div>` : ''}
      <dl><dt>Hit</dt><dd>${pct}%</dd><dt>Best combo</dt><dd>${s.top}</dd><dt>Perfect</dt><dd>${s.n[0]}</dd><dt>Good</dt><dd>${s.n[1]}</dd><dt>Missed</dt><dd>${s.n[2]}</dd></dl>${s.band ? `<p class="bd-band">The band: ${s.band.reduce((a, c) => a + c.score, 0).toLocaleString()}<br>${s.band.map(c => `<span style="--c:${COL[c.i]}"><i></i>${esc(c.name)} ${c.score.toLocaleString()}</span>`).join(' ')}</p>` : ''}<button type="button" class="bd-again">Play on</button>`;
    this.pl.live(`${s.title}: ${s.stars} of 5 stars, ${s.score} points, ${pct}% hit`);
  },
  // The road: notes falling towards the line.
  draw(now) {
    const cv = this.cv, x = this.cx; if (!cv) return; const r = this.run, box = cv.getBoundingClientRect(), dpr = min(2, devicePixelRatio || 1), W = round(box.width * dpr), H = round(box.height * dpr);
    if (!W || !H) return; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    x.setTransform(dpr, 0, 0, dpr, 0, 0); const w = box.width, h = box.height; x.clearRect(0, 0, w, h);
    const hitY = h - (matchMedia('(pointer: coarse)').matches ? 74 : 58), topW = w * .46, botW = w * .96, cxm = w / 2;
    const at = (lane, y) => { const k = y / hitY, ww = topW + (botW - topW) * min(1.15, k); return cxm - ww / 2 + ww * (lane + .5) / 4; }, width = y => (topW + (botW - topW) * min(1.15, y / hitY)) / 4;
    // the road itself
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(20,14,40,0)'); g.addColorStop(.25, 'rgba(20,14,40,.55)'); g.addColorStop(1, 'rgba(20,14,40,.78)');
    x.fillStyle = g; x.beginPath(); x.moveTo(cxm - topW / 2, 0); x.lineTo(cxm + topW / 2, 0); x.lineTo(cxm + botW / 2 * 1.06, h); x.lineTo(cxm - botW / 2 * 1.06, h); x.closePath(); x.fill();
    const fl = r ? r.flash : this.flash0 || [0, 0, 0, 0];
    for (let i = 0; i <= 4; i++) { x.strokeStyle = i % 4 ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.28)'; x.lineWidth = 1; x.beginPath(); x.moveTo(cxm - topW / 2 + topW * i / 4, 0); x.lineTo(cxm - botW / 2 * 1.06 + botW * 1.06 * i / 4, h); x.stroke(); }
    for (let i = 0; i < 4; i++) { const k = fade(now, fl[i], 220); if (k > 0) { const gg = x.createLinearGradient(0, hitY, 0, hitY * .35); gg.addColorStop(0, hexA(LANE[i], .42 * k)); gg.addColorStop(1, hexA(LANE[i], 0)); x.fillStyle = gg; const a = at(i, hitY), ww = width(hitY), b = at(i, hitY * .35), wb = width(hitY * .35); x.beginPath(); x.moveTo(a - ww / 2, hitY); x.lineTo(a + ww / 2, hitY); x.lineTo(b + wb / 2, hitY * .35); x.lineTo(b - wb / 2, hitY * .35); x.fill(); } }
    const L = r ? r.L : LEVELS[this.lvl], pos = r ? r.pos : 0, yOf = t => hitY * (1 - (t - pos) / L.ahead);
    // the beat, as lines across
    const ch = this.ck && chartOf(this.ck.rel), beats = ch && ch.data && ch.data.beats;
    if (r && beats && !this.cal) { let i0 = 0, hi = beats.length - 1; while (i0 < hi) { const m = (i0 + hi) >> 1; if (beats[m] / 1000 < pos - .2) i0 = m + 1; else hi = m; } for (let i = i0; i < beats.length; i++) { const t = beats[i] / 1000; if (t < pos - .2) continue; if (t > pos + L.ahead) break; const y = yOf(t), ww = width(y); x.strokeStyle = `rgba(255,255,255,${i % 4 ? .07 : .16})`; x.lineWidth = i % 4 ? 1 : 2; x.beginPath(); x.moveTo(cxm - ww * 2, y); x.lineTo(cxm + ww * 2, y); x.stroke(); } }
    // the targets
    for (let i = 0; i < 4; i++) {
      const cx = at(i, hitY), rr = width(hitY) * .36, k = fade(now, fl[i], 160);
      x.lineWidth = 3; x.strokeStyle = LANE[i]; x.fillStyle = hexA(LANE[i], .14 + k * .5); x.beginPath(); x.ellipse(cx, hitY, rr * (1 + k * .12), rr * .5 * (1 + k * .12), 0, 0, 7); x.fill(); x.stroke();
      const pad = this.gpOn && now - this.gp < 60000; if (pad || !matchMedia('(pointer: coarse)').matches) { x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '700 13px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText(pad ? PADKEYS[i] : KEYS[i], cx, hitY + rr * .5 + 18); }
    }
    if (!r || this.cal) return;            // setting the delay: by ear only
    // the notes
    const list = r.notes;
    for (let i = max(0, r.next - 6); i < list.length; i++) {
      const q = list[i]; if (q.t > pos + L.ahead) break; const j = r.judged.get(q.n);
      if (q.len) {                                        // a long note: its tail, shorter as it's held
        const hd = r.hold && r.hold.q === q; if (j > 0 && !hd) continue;
        const y1 = min(hitY, yOf(hd ? pos : q.t)), y2 = max(0, yOf(min(q.t + q.len, pos + L.ahead))), a1 = at(q.lane, y1), a2 = at(q.lane, y2), w1 = width(y1) * .2, w2 = width(y2) * .2;
        if (y1 > y2) { x.globalAlpha = j === 0 ? .25 : hd ? .95 : .7; x.fillStyle = j === 0 ? '#777' : hd ? '#fff' : hexA(LANE[q.lane], .85); x.beginPath(); x.moveTo(a1 - w1, y1); x.lineTo(a1 + w1, y1); x.lineTo(a2 + w2, y2); x.lineTo(a2 - w2, y2); x.closePath(); x.fill();
          if (hd) { x.fillStyle = hexA(LANE[q.lane], .9); x.beginPath(); x.ellipse(a1, y1, w1 * 2.4, w1 * 1.1, 0, 0, 7); x.fill(); } x.globalAlpha = 1; }
        if (hd) continue;
      }
      if (j > 0) continue; const y = yOf(q.t); if (y > h + 20) continue;
      const cx = at(q.lane, y), s = width(y) * .34 * (.55 + .45 * min(1.1, y / hitY)), gone = j === 0;
      x.globalAlpha = gone ? .3 : min(1, y / (hitY * .18)); x.fillStyle = gone ? '#777' : LANE[q.lane]; x.beginPath(); x.ellipse(cx, y, s, s * .52, 0, 0, 7); x.fill();
      if (!gone) { x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.ellipse(cx, y - s * .12, s * .5, s * .2, 0, 0, 7); x.fill(); }
      x.globalAlpha = 1;
    }
    // power, combo and the words
    const ph = hitY * .7, py = hitY * .2, px = cxm + botW / 2 * .98 + 14 > w - 8 ? w - 12 : cxm + botW / 2 * .98 + 6;
    x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(px - 3, py, 6, ph); const pw = r.star ? max(0, (r.star - now) / 9000) : r.power;
    x.fillStyle = r.star ? `hsl(${(now / 6) % 360},90%,65%)` : '#ffd166'; x.fillRect(px - 3, py + ph * (1 - pw), 6, ph * pw);
    const mult = 1 + min(3, floor(r.combo / 10));
    x.textAlign = 'center'; x.fillStyle = '#fff';
    if (r.combo >= 4) { x.font = '800 30px system-ui, sans-serif'; x.globalAlpha = .9; x.fillText(String(r.combo), cxm, hitY * .42); x.font = '700 12px system-ui, sans-serif'; x.globalAlpha = .7; x.fillText(mult > 1 ? `in a row · ×${mult}` : 'in a row', cxm, hitY * .42 + 17); x.globalAlpha = 1; }
    for (const wd of r.words) { const k = 1 - fade(now, wd.at, 700); if (k >= 1) continue; x.globalAlpha = 1 - k * k; x.fillStyle = wd.c; x.font = '800 15px system-ui, sans-serif'; x.fillText(wd.t, at(wd.lane, hitY), hitY - 34 - (REDUCED.matches ? 0 : k * 16)); }
    x.globalAlpha = 1;
  },

  /* ---- Each frame ---- */
  tick(dt) {
    const now = performance.now(), pl = this.pl;          // one clock with the presses (the frame's time can be a little behind)
    if (!pl || !pl.w || !pl.w.band || !pl.me) return;
    if (this.on && this.mine() < 0) this.leave(true);                 // stood up some other way, or someone was faster
    const ck = this.clock(dt), w = pl.w, b = w.band;
    if (this.on) {
      this.pad(); const ch = ck && chartOf(ck.rel); let r = this.run;
      if (r && (!ck || ck.item !== r.item)) { this.finish(r); this.run = r = null; this.sent = []; }
      const notes = ck && notesOf(ch, this.inst, this.lvl);
      if (!r && notes && ck.playing) { this.start(ck, notes); r = this.run; this.title = (Party.track && Party.track() || {}).title; }
      if (r && ck) {
        const pos = ck.t - this.late();
        if (pos - r.pos > 1.5 || pos < r.pos - .6) this.jump(r, pos);        // a seek: the notes skipped over don't count, the ones gone back to can be played again
        r.pos = ck.playing ? pos : r.pos;
        const list = r.notes; while (r.next < list.length && list[r.next].t < r.pos - r.L.good) { const q = list[r.next++]; if (r.judged.has(q.n) || q.t <= r.from) continue; if (this.cal) { r.judged.set(q.n, 0); r.skip = 1; } else this.judge(q, 0, 0); }   // while tapping in the delay, notes go by uncounted
        if (r.hold) { const h = r.hold; if (!this.downs[h.lane].size) this.held(r, false); else if (r.pos >= h.end) this.held(r, true); else if (ck.playing) { h.acc += dt * 160 * this.mult(r); const n = floor(h.acc); if (n) { r.score += n; h.acc -= n; } r.flash[h.lane] = now - 60; } }
        if (r.star && now > r.star) { r.star = 0; r.power = 0; }
        // Cheering in front of the stage fills the power.
        const fans = this.fans(); if (fans && !r.star) { r.power = min(1, r.power + dt * .012 * min(3, fans)); if (!this.cheerSaid || now - this.cheerSaid > 12000) { this.cheerSaid = now; this.word('The crowd cheers!', '#ffd166', 1); } }
        if (r.power >= 1 && !r.star) { r.star = now + 9000; this.hot = now; this.big('Big moment! Points ×2'); }
      }
      if (this.res && now - this.res.at > 14000) { this.res = null; this.paintResult(); }
      if (this.cal && (c => c.done != null ? now - c.at > 2200 : !this.run || !ck || !ck.playing)(this.cal)) this.endCal();     // done, or the song stopped
      this.draw(now); if (!this.pt || now - this.pt > 250) { this.pt = now; this.paint(); }
    }
    this.stage(dt, now, ck); this.band(dt, now, ck);
  },
  /* ---- Playing together, and the crowd ---- */
  synced() { return this.sync > performance.now(); },
  // Each other player in a streak of 10 or more adds a quarter to one's points.
  together() { let k = 0; for (const c of this.crew) if (!c.p.mine && c.combo >= 10) k++; return 1 + .25 * min(3, k); },
  // A note somebody on stage played (or let by) fills the band meter (or takes some away), while two or more play.
  feed(how) { if (this.crew.length < 2 || this.synced()) return; this.meter = how ? min(1, this.meter + (how === 2 ? .014 : .009)) : max(0, this.meter - .03); },
  band(dt, now, ck) {
    const pl = this.pl, w = pl.w, b = w.band, crew = this.crew, n = crew.length, m = pl.me, item = ck ? ck.item : null;
    // A new song: what the band made of the last one, and the meter starts again.
    if (item !== this.item) { const was = (this.lastCrew || []).filter(c => c.score > 0); if (this.item != null && was.length) this.after = { at: now, list: was }; this.item = item; this.meter = 0; this.sync = 0; this.lastCrew = []; }
    if (n) this.lastCrew = crew.map(c => ({ name: c.p.mine ? 'You' : Party.nameOf(c.p.user), i: c.i, score: c.p.mine ? c.score : max(c.score, c.p.bs || 0) }));
    if (n < 2) { this.meter = max(0, this.meter - dt * .15); if (!n) this.sync = 0; }
    else if (!this.synced()) {
      if (this.meter < 1) this.meter = max(0, this.meter - dt * .004);
      else {
        this.sync = now + SYNC; this.hot = now; this.meter = 0; this.pt = 0;
        if (this.on) { this.big('The band is in sync! Points ×2'); if (AX.PlanetBook && AX.PlanetBook.mark) AX.PlanetBook.mark('bandsync'); pl.Sound.chord([392, 523.25, 659.25, 783.99, 1046.5], .06, .4); haptic([20, 40, 20]); } else if (this.near()) this.roar(1);
        pl.live('The band is in sync');
      }
    }
    // In sync: the stage throws sparks on the beat.
    if (this.synced() && !REDUCED.matches && w.level > 1) { const bn = floor(Beat.n); if (bn !== this.beatN) { this.beatN = bn; w.burst(b.top.localToWorld(new V3((random() - .5) * 3.4, 2.5, .3)), 12, LANE, 1.8, .9, -.5); } }
    // Cheers in front of the stage: the crowd is heard, and cheering just after a big moment counts extra.
    const cur = new Set();
    for (const p of pl.people.values()) if (p.seat < 0 && p.act === 'cheer' && dist(p.d, b.front) < 7) {
      cur.add(p.user); if (this.cheering.has(p.user) || !n) continue;
      if (this.on || this.near()) this.roar(p.mine ? 1 : .7);
      const r = this.run; if (this.on && r && !p.mine && !r.star && now - this.hot < 4000) { r.power = min(1, r.power + .12); this.word('The crowd goes wild!', '#ffd166', 2); }
    }
    this.cheering = cur;
    this.watch(now);
  },
  near() { const pl = this.pl; return !!(pl && pl.me && pl.w.band && dist(pl.me.d, pl.w.band.front) < 10); },
  // A crowd's roar: noise shaped like voices, and a whoop or two.
  roar(k) {
    const now = performance.now(); if (now - this.roarAt < 350) return; this.roarAt = now;
    const S = this.pl.Sound, c = S.ctx, lv = S.level('planet'); if (!c || lv < .01) return;
    try {
      if (!this.noise) { const len = floor(c.sampleRate * 1.6), bf = c.createBuffer(1, len, c.sampleRate), d = bf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = (random() * 2 - 1) * (.6 + .4 * sin(i / c.sampleRate * 2 * PI * 7)); this.noise = bf; }
      const t = c.currentTime, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = 800 + random() * 600; f.Q.value = .8;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.1 * k * lv, t + .12); g.gain.exponentialRampToValueAtTime(.001, t + 1.5); src.connect(f); f.connect(g); g.connect(S.out); src.start(t); src.stop(t + 1.6);
    } catch (e) { /* no sound then */ }
    S.play(500 + random() * 220, .45, .12 * k, 'sine', 820 + random() * 200);
  },
  // Cheering from in front of the stage, with a button for it there.
  cheer() { const pl = this.pl; if (!pl || !pl.me || this.on) return; pl.act('cheer'); haptic(12); if (!REDUCED.matches && pl.w.level > 1) pl.w.burst(pl.me.av.group.position.clone().addScaledVector(pl.me.d, 2), 14, ['#ffd166', '#ff5c8a', '#4fe0a0', '#5aa8ff'], 2, .8, -.8); },
  // Who's on stage and how it goes, for the players (above the road) and for those in front of the stage.
  crewHtml(now, me) {
    const crew = this.crew, sync = this.synced(), k = sync ? (this.sync - now) / SYNC : this.meter;
    const li = crew.map(c => `<li style="--c:${COL[c.i]}"><i></i><span>${esc(c.p.mine ? 'You' : Party.nameOf(c.p.user))}</span><em>${NAMES[c.i]}</em><b>${c.combo >= 10 ? (c.star ? '★ ' : '') + c.combo : c.star ? '★' : ''}</b>${me ? '' : `<small>${(c.p.mine ? c.score : max(c.score, c.p.bs || 0)).toLocaleString()}</small>`}</li>`).join('');
    const meter = crew.length >= 2 ? `<div class="bw-m${sync ? ' sync' : ''}"><span>${sync ? 'In sync! ×2' : 'Band'}</span><div><i style="width:${round(k * 100)}%"></i></div>${me && this.together() > 1 ? `<b>×${this.together()}</b>` : ''}</div>` : '';
    return `<ul>${li}</ul>${meter}`;
  },
  watch(now) {
    const pl = this.pl; if (!pl.el) return; const A = AX.Arena, show = !this.on && !(A && A.on) && this.near() && (this.crew.length || (this.after && now - this.after.at < 12000));
    let e = this.wel;
    pl.el.classList.toggle('bdwatch', !!show);           // (a new stamp shows below the card, not over its Cheer button)
    if (!show) { if (e && !e.hidden) e.hidden = true; return; }
    if (!e) {
      e = this.wel = document.createElement('div'); e.className = 'pl-bdw'; e.setAttribute('aria-live', 'off');
      e.innerHTML = `<div class="bw-h"><b>On stage</b></div><div class="bw-c pl-crew"></div><button type="button" class="bw-cheer">Cheer${matchMedia('(pointer: coarse)').matches ? '' : ' <kbd>C</kbd>'}</button>`;
      e.querySelector('.bw-cheer').addEventListener('click', ev => { ev.currentTarget.blur(); this.cheer(); }); pl.el.appendChild(e);
    }
    if (e.hidden) e.hidden = false;
    if (this.wt && now - this.wt < 200) return; this.wt = now;
    const a = this.after, last = !this.crew.length && a, html = last ? `<p class="bw-after">That song: ${a.list.map(c => `<span style="--c:${COL[c.i]}"><i></i>${esc(c.name)} <b>${c.score.toLocaleString()}</b></span>`).join('')}</p>` : this.crewHtml(now, false);
    const c = e.querySelector('.bw-c'); if (c.innerHTML !== html) c.innerHTML = html;
    e.querySelector('.bw-h b').textContent = last ? 'The band played' : this.synced() ? 'The band is in sync!' : 'On stage';
    e.querySelector('.bw-cheer').hidden = !!last; e.classList.toggle('hot', now - this.hot < 4000 && !last);
  },
  fans() { const pl = this.pl, b = pl.w.band; let n = 0; for (const p of pl.people.values()) if (!p.mine && p.seat < 0 && p.act === 'cheer' && dist(p.d, b.front) < 6) n++; return n; },
  // For the server: playing, how it goes.
  j() { if (!this.on || this.mine() < 0) return null; const r = this.run; return { i: this.inst, l: this.lvl, c: r ? r.combo : 0, s: r && r.star ? 1 : 0, o: r && r.hold ? 1 : 0, p: r ? r.score : 0, k: r ? r.item : null, h: this.sent.slice(-12) }; },
  // What the server said about someone else.
  heard(p, j) {
    if (!j) { p.bj = null; return; } p.bj = j; const m = p.bm || (p.bm = new Map()), fresh = p.bk === j.k;
    if (!fresh) { p.bk = j.k; m.clear(); }
    for (const [n, q] of j.h || []) { if (fresh && !m.has(n) && this.ck && j.k === this.ck.item) this.feed(q); m.set(n, q); }       // notes first seen now fill the band meter
    if (m.size > 80) for (const k of [...m.keys()].slice(0, m.size - 60)) m.delete(k);
    if (j.k != null && j.p != null) { if (p.bsK !== j.k) { p.bsK = j.k; p.bs = 0; } p.bs = max(p.bs, j.p); }       // their points in this song, kept past its end
  },

  /* ---- The stage and the players, for everyone ---- */
  stage(dt, now, ck) {
    const pl = this.pl, w = pl.w, b = w.band, quiet = REDUCED.matches, sync = this.synced(); let anyStar = sync; const t = now / 1000, used = [0, 0, 0, 0, 0], crew = [];
    for (const p of pl.people.values()) {
      const i = this.partOf(p); if (i < 0) { if (p.band) this.drop(p); continue; } used[i] = 1;
      let lane = 0, since = 9, hit = 0, miss = 9, star = false, combo = 0, held = false;
      if (p.mine) { const r = this.run; if (r) { held = !!r.hold; since = r.last >= 0 ? (r.pos - r.notes[r.last].t) : 9; lane = r.lastLane; star = !!r.star; combo = r.combo; miss = (now - r.miss) / 1000; hit = since < 9; } }
      else if (p.bj && ck) {
        const j = p.bj, list = notesOf(chartOf(ck.rel), i, j.l), pos = ck.t - this.late(); combo = j.c; star = j.s === 1; held = j.o === 1;
        if (list && j.k === ck.item) { const k = before(list, pos); if (k >= 0) { const q = list[k], said = p.bm.get(q.n); lane = q.lane; since = pos - q.t; hit = said === 0 ? 0 : said || combo > 0 ? 1 : 0; if (said === 0) miss = since; } }
        else { const f = ((Beat.n % 1) + 1) % 1; since = f * Beat.len; hit = 1; lane = floor(Beat.n) % 4; }
      }
      if (star) anyStar = true;
      p.bdPop = BIG.some(x => (p.bdC || 0) < x && combo >= x);           // (others' combos come a few notes at a time)
      if (p.mine ? this.run && ck && this.run.item === ck.item : p.bj && ck && p.bj.k === ck.item) {
        crew.push({ p, i, combo, star, score: p.mine ? this.run.score : p.bj.p || 0 });
        if (!p.mine && (p.bdPop || (star && !p.bdS))) this.hot = now;      // a big moment of theirs: time to cheer
      }
      p.bdC = combo; p.bdS = star;
      const bd = p.band || (p.band = { i, pose: 'band' + i, lit: 0 }); bd.i = i; bd.pose = 'band' + i; bd.lane = lane; bd.since = hit ? since : 9; bd.miss = miss; bd.star = star; bd.hold = held; p.av.band = bd;
      this.hold(p, i);
      // The lamp over the player: on while they play, a flash in the lane's colour on each note hit.
      const lp = b.lamps[i], k = held ? .8 + .2 * abs(sin(t * 9)) : hit ? exp(-max(0, since) * 7) : 0; lp.k += ((.28 + k * .9) - lp.k) * min(1, dt * 18); lp.c.set(star || sync ? `hsl(${(t * 140 + i * 90) % 360},90%,62%)` : LANE[lane]);
      lp.m.uniforms.c.value.copy(lp.c); lp.m.uniforms.a.value = lp.k * (quiet ? .6 : 1) * (.55 + .6 * w.hour.glow); lp.beam.visible = true; lp.lens.material.color.copy(lp.c).multiplyScalar(.6 + lp.k);
      if (i === 3) b.zones.forEach((z, n) => { z.material.opacity = n === lane ? k * .9 : z.material.opacity * .9; });
      if (i === 0) { const s = lane === 2 ? k : 0, c = lane === 3 ? k : 0; b.hat.rotation.x = s * .12; b.crash.rotation.x = c * .3 * (quiet ? .3 : 1); }
      // Combos everyone can see, over the player's head.
      this.tag(p, combo, star);
      if (hit && since >= 0 && since < dt * 1.5 && !quiet && w.level > 1 && (star || sync || combo >= 25)) w.burst(p.av.group.position.clone().addScaledVector(p.d, 1.3), star ? 6 : 3, star ? ['#fff', LANE[lane]] : LANE[lane], 1.4, .6, -.6);
    }
    crew.sort((a, c) => a.i - c.i); this.crew = crew;
    b.lamps.forEach((lp, i) => { if (!used[i]) { lp.k *= .9; lp.beam.visible = lp.k > .02; lp.m.uniforms.a.value = lp.k * .5; lp.lens.material.color.set('#fff').multiplyScalar(.5); } });
    const lv = (Beat.level || 0) * (.5 + Beat.hit * .8); b.led.material.color.set(anyStar ? `hsl(${(t * 90) % 360},90%,60%)` : '#ff8fc8').multiplyScalar(.35 + lv + (anyStar && !quiet ? .6 * abs(sin(t * 9)) : 0));
    for (const k of [1, 2]) if (!used[k] && b[k === 1 ? 'bass' : 'guitar'].userData.on) { const grp = b[k === 1 ? 'bass' : 'guitar']; grp.userData.on = null; b.rest(k); }
    if (!used[4] && b.mic.userData.on) { b.mic.userData.on = null; b.restMic(); }
  },
  // A guitar or bass goes with its player; drummers get sticks.
  hold(p, i) {
    const b = this.pl.w.band, av = p.av;
    if (i === 1 || i === 2) { const grp = i === 1 ? b.bass : b.guitar; if (grp.parent !== av.hip) { av.hip.add(grp); grp.position.set(.02, .26, .2); grp.rotation.set(.05, 0, -1.05); grp.scale.setScalar(1); grp.userData.on = p.user; } }
    if (i === 4 && b.mic.parent !== av.limbs.ar) { av.limbs.ar.add(b.mic); b.mic.position.set(0, -.34, .05); b.mic.rotation.set(-1.25, 0, 0); b.mic.scale.setScalar(1.7); b.mic.userData.on = p.user; }
    if (i === 0 && (!p.sticks || p.sticks[0].parent !== av.limbs.al)) {
      if (!this.stickGeo) { this.stickGeo = merge([as(S.WOOD, put(new T.CylinderGeometry(.008, .012, .3, 8), '#e9cf9a', 0, .15, 0))]); this.pl.w.trash.push(this.stickGeo); }
      p.sticks = [av.limbs.al, av.limbs.ar].map(l => { const s = new T.Mesh(this.stickGeo, G.clean); s.position.set(0, -.3, .02); s.rotation.x = 1.75; l.add(s); return s; });
    }
  },
  drop(p) { if (p.sticks) { p.sticks.forEach(s => s.removeFromParent()); p.sticks = null; } p.av.band = null; p.band = null; this.tag(p, 0, false); },
  tag(p, combo, star) {
    if (!p.tag) return; let e = p.bdTag; const txt = combo >= 10 ? `${star ? '★ ' : ''}${combo} in a row` : star ? '★ Big moment' : '';
    if (!e && !txt) return; if (!e) { e = p.bdTag = document.createElement('b'); e.className = 'pl-bdc'; p.tag.appendChild(e); }
    if (e.textContent !== txt) { e.textContent = txt; e.hidden = !txt; e.classList.toggle('star', star); if (p.bdPop) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } }
  },
};
function fade(now, at, ms) { return min(1, max(0, 1 - (now - at) / ms)); }
function clampLvl(l) { return l === 0 || l === 2 ? l : 1; }
function hexA(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`; }
AX.Band = Band;

const css = `
#planet .pl-band { position: absolute; inset: 0; pointer-events: none; display: grid; grid-template-rows: auto 1fr; justify-items: center; padding: max(66px, calc(env(safe-area-inset-top) + 62px)) 12px 0; z-index: 3; }
#planet .pl-band[hidden] { display: none; }
#planet.banding .pl-ask, #planet.banding .pl-groove, #planet.banding .pl-acts, #planet.banding .pl-stick, #planet.banding .pl-gold { display: none !important; }
#planet .pl-band .bd-bar { pointer-events: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; padding: 6px 8px 6px 16px; border-radius: 22px; background: var(--glass, rgba(28,22,58,.6)); backdrop-filter: var(--frost, blur(14px)); -webkit-backdrop-filter: var(--frost, blur(14px)); box-shadow: var(--edge, none); font-size: 14px; max-width: 100%; }
#planet .pl-band .bd-what { font-weight: 800; white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 9ch; }
#planet .pl-band .bd-pb { font-size: 12px; font-weight: 700; opacity: .75; white-space: nowrap; font-variant-numeric: tabular-nums; } #planet .pl-band .bd-pb[hidden] { display: none; }
#planet .pl-band .bd-pb.new { opacity: 1; color: #241a40; background: #ffd166; padding: 2px 8px; border-radius: 10px; font-weight: 800; animation: pl-bdp .7s ease-out; }
#planet .pl-band .bd-lv { display: flex; background: rgba(255,255,255,.1); border-radius: 16px; padding: 2px; }
#planet .pl-band .bd-lv button, #planet .pl-band .bd-cal, #planet .pl-band .bd-out { height: 32px; padding: 0 12px; border-radius: 15px; font-weight: 700; font-size: 13px; color: #fff; }
#planet .pl-band .bd-lv button[aria-checked="true"] { background: #fff; color: #241a40; }
#planet .pl-band .bd-cal, #planet .pl-band .bd-out { background: rgba(255,255,255,.12); }
#planet .pl-band .bd-cal:hover, #planet .pl-band .bd-out:hover, #planet .pl-band .bd-lv button:hover:not([aria-checked="true"]) { background: rgba(255,255,255,.22); }
#planet .pl-band .bd-road { position: relative; align-self: end; width: min(560px, 100%); height: min(64vh, 600px); margin-bottom: max(8px, var(--pl-b, 0px)); }
#planet .pl-band canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#planet .pl-band .bd-lanes { position: absolute; left: 0; right: 0; bottom: 0; height: 44%; display: grid; grid-template-columns: repeat(4, 1fr); pointer-events: auto; touch-action: none; }
#planet .pl-band .bd-lanes button { -webkit-tap-highlight-color: transparent; border-radius: 0; }
#planet .pl-band .bd-lanes button:focus-visible { outline: 2px solid #ffd166; outline-offset: -4px; }
@media (pointer: fine) { #planet .pl-band .bd-lanes { pointer-events: none; } #planet .pl-band .bd-lanes button { pointer-events: auto; height: 70px; align-self: end; } }
#planet .pl-band .bd-msg { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); padding: 10px 16px; border-radius: 14px; background: rgba(20,14,40,.72); font-weight: 700; font-size: 15px; text-align: center; max-width: 86%; }
#planet .pl-band .bd-msg[hidden] { display: none; }
#planet .pl-band .bd-calp { pointer-events: auto; position: absolute; left: 50%; top: 22%; transform: translateX(-50%); width: min(340px, calc(100% - 24px)); padding: 16px 18px 14px; border-radius: 22px; background: rgba(26,18,52,.9); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: 0 10px 40px rgba(0,0,0,.4); text-align: center; display: grid; gap: 8px; }
#planet .pl-band .bd-calp[hidden] { display: none; }
#planet .pl-band .bd-calp > b { font-size: 17px; }
#planet .pl-band .bd-calp p { margin: 0; font-size: 14px; line-height: 1.35; } #planet .pl-band .bd-calp .cp-say { font-weight: 700; min-height: 2.7em; display: grid; place-items: center; }
#planet .pl-band .bd-calp.done .cp-say { color: #4fe0a0; font-weight: 800; }
#planet .pl-band .bd-calp .cp-now { font-size: 12px; opacity: .75; font-variant-numeric: tabular-nums; }
#planet .pl-band .cp-dots { display: flex; justify-content: center; gap: 6px; } #planet .pl-band .cp-dots i { width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,.18); transition: background .15s; } #planet .pl-band .cp-dots i.on { background: #ffd166; box-shadow: 0 0 6px #ffd166; }
#planet .pl-band .cp-scale { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; opacity: .9; } #planet .pl-band .cp-scale span { opacity: .7; width: 4.2ch; }
#planet .pl-band .cp-line { position: relative; flex: 1; height: 22px; border-radius: 11px; background: linear-gradient(90deg, rgba(90,168,255,.25), rgba(255,255,255,.08) 40%, rgba(255,255,255,.08) 60%, rgba(255,92,138,.25)); }
#planet .pl-band .cp-line s { position: absolute; left: 50%; top: 3px; bottom: 3px; width: 2px; margin-left: -1px; background: #4fe0a0; border-radius: 1px; }
#planet .pl-band .cp-line i { position: absolute; top: 5px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: #ffd166; }
#planet .pl-band .cp-btns { display: flex; gap: 8px; justify-content: center; margin-top: 2px; } #planet .pl-band .cp-btns button { height: 36px; padding: 0 16px; border-radius: 18px; font-weight: 800; font-size: 14px; color: #fff; background: rgba(255,255,255,.12); } #planet .pl-band .cp-btns .cp-done { background: #fff; color: #241a40; }
#planet .pl-band .bd-big { position: absolute; left: 0; right: 0; top: 14%; text-align: center; font-size: 26px; font-weight: 900; color: #ffd166; text-shadow: 0 2px 16px rgba(20,14,40,.8); opacity: 0; }
#planet .pl-band .bd-big.on { animation: pl-bdb 1.8s ease-out; }
@keyframes pl-bdb { 0% { opacity: 0; transform: scale(.6); } 12% { opacity: 1; transform: scale(1.12); } 22% { transform: none; } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-14px); } }
#planet .pl-band .bd-res { pointer-events: auto; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, calc(100% - 32px)); padding: 20px 22px 18px; border-radius: 22px; background: rgba(26,18,52,.9); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); box-shadow: 0 18px 60px rgba(0,0,0,.45); text-align: center; display: grid; gap: 4px; }
#planet .pl-band .bd-res[hidden] { display: none; }
#planet .pl-band .bd-res small { opacity: .7; font-weight: 700; }
#planet .pl-band .bd-res .t { font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#planet .pl-band .bd-res .st { font-size: 28px; color: #ffd166; letter-spacing: 3px; }
#planet .pl-band .bd-res .sc { font-size: 34px; font-weight: 900; font-variant-numeric: tabular-nums; }
#planet .pl-band .bd-res .nb { font-weight: 800; color: #ffd166; } #planet .pl-band .bd-res .nb.dim { color: #c9c3e6; font-weight: 600; font-size: 13px; }
#planet .pl-band .bd-res dl { display: grid; grid-template-columns: 1fr auto; gap: 3px 14px; margin: 10px 4px 12px; text-align: left; font-size: 14px; }
#planet .pl-band .bd-res dt { opacity: .75; } #planet .pl-band .bd-res dd { margin: 0; font-weight: 800; font-variant-numeric: tabular-nums; }
#planet .pl-band .bd-again { height: 40px; border-radius: 20px; background: #fff !important; color: #241a40 !important; font-weight: 800; }
#planet .pl-crew ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 6px; justify-content: center; }
#planet .pl-crew li { display: flex; align-items: center; gap: 5px; padding: 3px 9px 3px 7px; border-radius: 12px; background: rgba(255,255,255,.1); font-size: 13px; white-space: nowrap; }
#planet .pl-crew li i, #planet .pl-bdw .bw-after i, #planet .pl-band .bd-band i { width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: 0 0 6px var(--c); display: inline-block; }
#planet .pl-crew li span { font-weight: 800; max-width: 10ch; overflow: hidden; text-overflow: ellipsis; } #planet .pl-crew li em { font-style: normal; opacity: .7; }
#planet .pl-crew li b { color: #ffd166; font-variant-numeric: tabular-nums; } #planet .pl-crew li b:empty { display: none; } #planet .pl-crew li small { opacity: .8; font-variant-numeric: tabular-nums; }
#planet .pl-crew .bw-m { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12px; font-weight: 800; }
#planet .pl-crew .bw-m > div { flex: 1; height: 8px; border-radius: 4px; background: rgba(255,255,255,.14); overflow: hidden; }
#planet .pl-crew .bw-m i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #ff5c8a, #ffb23e, #4fe0a0, #5aa8ff); transition: width .25s linear; }
#planet .pl-crew .bw-m.sync span { color: #ffd166; } #planet .pl-crew .bw-m.sync i { animation: pl-bws 1s linear infinite; background-size: 200% 100%; }
@keyframes pl-bws { to { background-position: -200% 0; } }
#planet .pl-band .bd-crew { position: absolute; left: 10%; right: 10%; top: 0; padding: 6px 8px; border-radius: 14px; background: rgba(20,14,40,.55); }
#planet .pl-band .bd-crew[hidden], #planet .pl-bdw[hidden], #planet .pl-bdw .bw-cheer[hidden] { display: none; }
#planet .pl-band .bd-fans { margin: 5px 0 0; text-align: center; font-size: 12px; font-weight: 800; color: #ffd166; }
#planet .pl-band .bd-band { margin: 0 0 12px; font-size: 13px; line-height: 1.7; } #planet .pl-band .bd-band span { white-space: nowrap; margin: 0 4px; } #planet .pl-band .bd-band i { margin-right: 4px; }
#planet .pl-bdw { position: absolute; z-index: 2; left: 50%; top: max(66px, calc(env(safe-area-inset-top) + 62px)); transform: translateX(-50%); width: min(420px, calc(100% - 24px)); padding: 10px 12px 12px; border-radius: 20px; background: var(--glass, rgba(28,22,58,.6)); backdrop-filter: var(--frost, blur(14px)); -webkit-backdrop-filter: var(--frost, blur(14px)); box-shadow: var(--edge, none); color: #fff; display: grid; gap: 8px; text-align: center; }
#planet .pl-bdw .bw-h { font-size: 13px; letter-spacing: .02em; opacity: .9; }
#planet .pl-bdw .bw-after { margin: 0; font-size: 13px; line-height: 1.8; } #planet .pl-bdw .bw-after span { white-space: nowrap; margin: 0 6px; } #planet .pl-bdw .bw-after i { margin-right: 5px; }
#planet .pl-bdw .bw-cheer { justify-self: center; height: 40px; padding: 0 22px; border-radius: 20px; background: #ffd166; color: #3a2a10; font-weight: 800; font-size: 15px; display: flex; align-items: center; gap: 8px; }
#planet .pl-bdw .bw-cheer kbd { background: rgba(58,42,16,.15); color: inherit; }
#planet .pl-bdw.hot .bw-cheer { animation: pl-bwh .6s ease-in-out infinite alternate; box-shadow: 0 0 0 4px rgba(255,209,102,.35), 0 0 24px rgba(255,209,102,.7); }
@keyframes pl-bwh { to { transform: scale(1.08); } }
#planet.banding .pl-bdw { display: none; }
#planet.banding .pb-pop { top: max(150px, calc(var(--pl-t, 0px) + 146px)); }
#planet.bdwatch:not(.banding) .pb-pop { top: max(200px, calc(var(--pl-t, 0px) + 196px)); }
#planet .pl-tag .pl-bdc { display: block; margin-top: 2px; padding: 2px 8px; border-radius: 10px; background: rgba(255,92,138,.85); color: #fff; font-size: 12px; font-weight: 800; white-space: nowrap; text-align: center; }
#planet .pl-tag .pl-bdc[hidden] { display: none; } #planet .pl-tag .pl-bdc.star { background: linear-gradient(90deg, #ff5c8a, #ffb23e, #4fe0a0, #5aa8ff); }
#planet .pl-tag .pl-bdc.pop { animation: pl-bdp .7s ease-out; }
@keyframes pl-bdp { 0% { transform: scale(.7); } 30% { transform: scale(1.3); } 100% { transform: none; } }
@media (max-width: 600px) { #planet.banding .pl-now { display: none !important; } #planet .pl-band { padding-top: max(60px, calc(env(safe-area-inset-top) + 56px)); } #planet .pl-band .bd-bar { gap: 6px; padding: 5px 6px 5px 12px; font-size: 13px; } #planet .pl-band .bd-lv button, #planet .pl-band .bd-cal, #planet .pl-band .bd-out { padding: 0 9px; } #planet .pl-band .bd-road { height: min(60vh, 520px); } }
@media (prefers-reduced-motion: reduce) { #planet .pl-band .bd-big.on { animation: pl-bdr 1.8s linear; } @keyframes pl-bdr { 0%, 80% { opacity: 1; } 100% { opacity: 0; } } #planet .pl-tag .pl-bdc.pop, #planet .pl-band .bd-pb.new { animation: none; } #planet .pl-bdw.hot .bw-cheer, #planet .pl-crew .bw-m.sync i { animation: none; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
})();
