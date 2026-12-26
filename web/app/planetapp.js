/* Axdio — The planet inside Axdio for Android (web/planet.html).
   The app plays the party's music, knows what's heard and keeps the private messages' keys; this page draws the planet
   and asks the app (window.AxdioNative) for those. It runs before and after party.js: first the player it stands in
   for, then the party's parts the app does. */
(() => {
'use strict';
const AX = window.AX, N = window.AxdioNative;
if (!AX || !N) return;
const byId = id => document.getElementById(id);

if (!window.AxNative) {
  /* ---- The app's player, as this page's audio element ---- */
  const now = { playing: false, held: false };
  const a = AX.D.a;
  for (const el of AX.D.els) {
    const own = (k, d) => Object.defineProperty(el, k, Object.assign({ configurable: true }, d));
    own('paused', { get: () => !now.playing }); own('src', { get: () => '', set() {} });
    own('currentTime', { get: () => (AX.Party && AX.Party.v ? AX.Party.target() : 0), set() {} }); own('duration', { get: () => (AX.Party && AX.Party.v && AX.Party.v.state.dur) || NaN }); own('readyState', { get: () => 0 });
    el.play = () => Promise.resolve(); el.pause = el.load = () => {};
  }

  /* ---- What's heard: the app sends what a browser's analyser would show ---- */
  const E = AX.Vis.E, bins = new Uint8Array(1024);
  E.an = { getByteFrequencyData: b => b.set(bins) }; E.bins = new Uint8Array(1024); E.tried = true;

  /* ---- Notes and questions ---- */
  let tt = 0;
  AX.UI.toast = text => { const b = document.createElement('b'); b.textContent = text; byId('toast').replaceChildren(b); clearTimeout(tt); tt = setTimeout(() => b.remove(), 3200); };
  AX.UI.confirm = ({ title, text = '', ok = 'OK' }) => new Promise(done => {
    const el = byId('ask'), box = document.createElement('div'); box.innerHTML = '<h3></h3><p></p><div><button class="no">Cancel</button><button class="ok"></button></div>';
    box.querySelector('h3').textContent = title; box.querySelector('p').textContent = text; box.querySelector('.ok').textContent = ok;
    const end = v => { el.hidden = true; el.onclick = null; done(v); }; el.replaceChildren(box); el.hidden = false; el.onclick = e => { if (e.target.closest('.ok')) end(true); else if (e.target === el || e.target.closest('.no')) end(false); };
    box.querySelector('.ok').focus();
  });
  // Pictures (the planet camera's) go to the app, which keeps them in the phone's pictures (Axdio for Android 1.23 and later).
  const pics = !!(N.pictures && N.pictures());
  const keep = (file, share) => new Promise(done => {
    const r = new FileReader(); r.onload = () => { N.picture(String(file.name || ''), String(r.result).split(',')[1] || '', !!share); done(); }; r.onerror = () => { AX.UI.toast("Couldn't save the picture"); done(); }; r.readAsDataURL(file);
  });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async o => { if (o.files && o.files.length) { if (pics) await keep(o.files[0], true); return; } N.share(String(o.text || ''), String(o.url || '')); } });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: o => !(o && o.files) || (pics && o.files.length === 1 && /^image\/png$/.test(o.files[0].type)) });

  /* ---- Private messages: their keys never leave the app ---- */
  AX.E2EE = { state: N.chatState() };

  /* ---- The phone's own bars lie over the page: the app says how much of each edge they take (in CSS pixels) ---- */
  const edges = (t, r, b, l) => [['t', t], ['r', r], ['b', b], ['l', l]].forEach(([k, v]) => document.documentElement.style.setProperty('--app-' + k, `${Math.max(0, +v || 0)}px`));
  if (N.insets) edges(...String(N.insets()).split(','));
  else {                                                 // Axdio for Android before 1.21 doesn't say: room for the usual bars
    const guess = () => (innerWidth > innerHeight && innerHeight < 600 ? edges(28, 48, 24, 0) : edges(34, 0, 48, 0));
    guess(); addEventListener('resize', guess);
  }

  window.AxNative = {
    insets: edges,
    keep: pics ? keep : null,
    state(playing, held) { now.playing = playing; now.held = held; const P = AX.Party; if (P && P.blocked !== held) { P.blocked = held; P.paint(); } },
    bins(b64) { const s = atob(b64); for (let i = 0; i < s.length; i++) bins[i] = s.charCodeAt(i); },
    chat(state) { AX.E2EE.state = state; this.keys(); },
    keys() { const P = AX.Party; if (P) P.paint(); },
    back() { const P = AX.Planet; if (!byId('ask').hidden) byId('ask').click(); else if (AX.Arena && AX.Arena.on) AX.Arena.goBack(); else if (P && P.open && !P.side.hidden) P.sidebar(null); else if (P && P.open && !P.pop.hidden) P.popup(null); else if (P && P.open && !P.sayEl.hidden) P.say(false); else if (P && P.open) P.hide(); else N.close(); },
  };
  return;
}

/* ---- After party.js: following, chat and invites are the app's ---- */
const Party = AX.Party;
Party.follow = () => {};
Party.watchStart = () => {};
Party.listenAlong = () => N.along();
Party.where = () => '';                                              // the app tells the server where its music is
Party.syncKey = async () => {};
Party.newKey = async () => { N.rekey(); };
AX.Sealer = { ready: () => AX.E2EE.state === 'ready' };
Party.reveal = async f => {
  if (Party.plain.has(f.id)) return Party.plain.get(f.id);
  const r = JSON.parse(N.reveal(JSON.stringify({ id: f.id, user: f.user, v: f.v, iv: f.iv, ct: f.ct })));
  if (!('t' in r)) return undefined;                                   // the app hasn't got the key yet
  Party.plain.set(f.id, r.t || null);
  return r.t || null;
};
Party.say = async text => { N.say(text); };
const left = Party.left;
Party.left = function (msg) { left.call(this, msg); setTimeout(() => N.close(), 700); };

// "Turn it on" is in the app's Messages; another picture quality starts the page again.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pl="unlock"], [data-pl="picture"]'); if (!b) return;
  e.stopPropagation();
  if (b.dataset.pl === 'unlock') { N.open('chats'); return; }
  localStorage.setItem('axdio_planet_wish', b.dataset.v); localStorage.setItem('axdio_planet_level', '0');
  location.reload();
}, true);

(async () => {
  const fail = text => { byId('wait').textContent = text; setTimeout(() => N.close(), 2600); };
  try {
    AX.U.username = N.user();
    const library = AX.bootLight(N.user()).then(() => Party.paint()).catch(() => {});       // titles, covers and likes, as they come
    await Promise.race([library, new Promise(r => setTimeout(r, 1500))]);
    AX.U.username = AX.U.username || N.user();
    if (!Party.v) await Party.refresh();
    for (let n = 0; !Party.v && Party.away && n < 60; n++) { byId('wait').textContent = 'Reconnecting…'; await Party.rest(n); await Party.refresh(); }      // the server restarts just now
    if (!Party.v) { fail('The party has ended'); return; }
    await Party.planet();
    if (!AX.Planet || !AX.Planet.open) { setTimeout(() => N.close(), 2600); return; }
    const shut = AX.Planet.shut;
    AX.Planet.shut = function () { shut.call(this); if (!this.keepBack) setTimeout(() => N.close(), 380); };       // (keepBack: the new planet opens again by itself)
    byId('wait').style.opacity = 0; setTimeout(() => byId('wait').remove(), 600);
    N.ready();
  } catch (e) { fail("The planet couldn't be opened. Check your connection and try again."); }
})();
})();
