/* Axdio — Joining a listening party from its invite link without an account (web/party.html).
   A name is all it takes: the server lets the guest into this one party, and what it plays comes along with it. They
   meet the others on the planet. Leaving it leaves the party. The chat is end-to-end encrypted for them too: this page
   makes keys for the visit, and whoever has the party's chat key seals it for them like for any member. */
(() => {
'use strict';
const AX = window.AX, G = window.AXGuest;
if (!AX || !AX.Party || !G) return;
const { Party, U, UI, SITE, D, LS, api } = AX, byId = id => document.getElementById(id);
const NAME = 'axdio_guest_name', LOOK = 'axdio_guest_look', LOOK2 = 'axdio_guest_look2';       // LOOK2: on the new planet
U.token = ''; U.username = '';                              // whatever else this browser knows, here it's a guest

let tt = 0;
UI.toast = text => { const b = document.createElement('b'); b.textContent = text; byId('toast').replaceChildren(b); clearTimeout(tt); tt = setTimeout(() => b.remove(), 3200); };

/* ---- The page: the invitation, or what became of it ---- */
const card = (head, text, { form = false, button = 'Join the party' } = {}) => {
  byId('gate').hidden = false; byId('gate').style.opacity = 1; byId('head').textContent = head; byId('text').textContent = text;
  byId('form').hidden = !form; byId('go').disabled = false; byId('go').textContent = button; byId('signin').hidden = false;
};
const people = n => (n === 1 ? '1 person is listening' : `${n} people are listening`);
async function look() {
  try {
    const d = await api('/api/party/guest?code=' + encodeURIComponent(G.code));
    card(d.name, `${d.host} invited you to listen together. ${people(d.members)} right now.`, { form: true });
    byId('name').value = LS.get(NAME, '') || '';
    if (matchMedia('(pointer: fine)').matches) byId('name').focus();
  } catch (e) {
    if (e.status === 404) card('This party has ended', 'Ask whoever invited you for a new link.');
    else card("The party couldn't be opened", e.status ? e.message : 'Check your connection and open the link again.');
  }
}
byId('signin').addEventListener('click', () => { try { sessionStorage.setItem('axdio_party_link', JSON.stringify({ code: G.code, planet: true })); } catch (e) { /* no storage */ } });

/* ---- In, and out again ---- */
const base = Party.left;
let hooked = false, switching = false;
const out = head => { U.token = ''; card(head, 'You can come back as long as the party is on.', { form: true, button: 'Join again' }); };
const bye = () => { if (Party.v && U.token) fetch(`/api/party/${Party.v.id}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Auth-Token': U.token }, body: '{"op":"leave"}' }).catch(() => {}); };
Party.left = function (msg) {
  if (!this.v) return;
  D.els.forEach(el => el.pause());
  base.call(this, '');
  if (AX.Planet && AX.Planet.open) AX.Planet.shut();
  if (msg !== 'The party has ended') { out(msg || 'You left the party'); return; }
  // Over for everyone, or only for this guest (removed, or away too long)?
  U.token = ''; card(msg, 'Ask whoever invited you for a new link.');
  api('/api/party/guest?code=' + encodeURIComponent(G.code)).then(() => { if (!Party.v) out("You're not in the party any more"); }, () => {});
};
function hook() {
  if (hooked) return; hooked = true;
  const P = AX.Planet, shut = P.shut, save = P.saveLook;
  P.shut = function () { shut.call(this); if (!switching && !this.keepBack && Party.v) { bye(); Party.left('You left the party'); } };       // (keepBack: the new planet opens again by itself)
  P.saveLook = function (look) { const r = save.call(this, look); LS.set(P.next ? LOOK2 : LOOK, this.look); return r; };
}
// Another picture quality, or snow turned on or off, opens the planet again, and isn't leaving.
document.addEventListener('click', e => { if (e.target.closest('[data-pl="picture"], [data-pl="snow"]')) { switching = true; setTimeout(() => { switching = false; }, 1500); } }, true);
window.addEventListener('pagehide', bye);
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

byId('form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = byId('name').value.trim(), err = byId('err'), go = byId('go');
  if (!name) { err.textContent = 'Type a name so the others know who you are.'; byId('name').focus(); return; }
  err.textContent = ''; go.disabled = true; go.textContent = 'Taking off…'; LS.set(NAME, name);
  D.els.forEach(el => { try { el.load(); } catch (x) { /* nothing there yet */ } });       // iPhones: this tap allows sound later on
  try {
    const keys = await AX.E2EE.guest().catch(() => null);
    const t0 = Date.now(), d = await api('/api/party/guest', { code: G.code, name, look: LS.get(LOOK, null), look2: LS.get(LOOK2, null), keys }), t1 = Date.now();
    U.token = d.token; U.username = d.party.me;
    await AX.E2EE.guestReady();
    Party.admit(d.party, t0, t1);
    await Party.planet();
    if (!Party.v) return;
    if (AX.Planet && AX.Planet.open) { hook(); byId('gate').style.opacity = 0; setTimeout(() => { if (AX.Planet.open) byId('gate').hidden = true; }, 500); }
    else card(`You're in ${Party.v.name}`, "The planet can't be shown on this device, but you hear the party's music. Close this page to leave.");
  } catch (x) {
    U.token = '';
    if (x.status === 404) card('This party has ended', 'Ask whoever invited you for a new link.');
    else { card(byId('head').textContent, byId('text').textContent, { form: true }); err.textContent = x.status ? x.message : "That didn't work. Check your connection and try again."; }
  }
});

(async () => {
  try { const s = (await api('/api/branding')).settings; if (s) Object.assign(SITE, s); } catch (e) { /* as it comes */ }
  AX.buildLibrary([]); AX.applyVolume();
  look();
})();
})();
