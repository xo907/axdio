#!/usr/bin/env node
/* Cross-checks the Android app's private-message encryption against the web player's own code.

   Runs web/app/social.js and web/app/chatmedia.js unchanged (with WebCrypto) in node, against a small pretend
   server kept in memory, for a few pretend people. Nothing touches a real server or real keys.

     node webcheck.mjs gen <out.json>      the web code sets up accounts, chats, a group, a photo, a device link,
                                           a secret chat and a sealed party key, and writes it all out with the
                                           plaintexts, for the Kotlin tests (ChatCryptoTest) to open
     node webcheck.mjs verify <in.json>    opens what the Kotlin code made (written by ChatCryptoTest) with the
                                           web code, and fails loudly if anything doesn't match

   ChatCryptoTest runs both when node is installed; android/app/src/test/resources/e2ee/web-vectors.json is a
   saved `gen` so the Kotlin side is checked without node too. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto, createHash } from 'node:crypto';
import { resolveObjectURL } from 'node:buffer';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const subtle = webcrypto.subtle;
const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => new Uint8Array(Buffer.from(s, 'base64url'));
const sha = b => createHash('sha256').update(b).digest('hex');
const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const fail = m => { throw new Error(m); };
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };

/* ---- A pretend Axdio server: just enough of /api/chat for the web code ---- */
class Server {
  constructor() { this.users = {}; this.convs = {}; this.msgs = {}; this.links = {}; this.files = {}; this.seq = 0; this.n = 0; }
  view(c, me) {
    const people = {};
    for (const p of new Set([...c.members, ...(c.events || []).flatMap(e => [e.by, e.user])])) {
      if (p && this.users[p]) people[p] = { username: p, display_name: p[0].toUpperCase() + p.slice(1), avatar: '', keys: this.pub(p) };
    }
    const ms = this.msgs[c.id] || [];
    return clone(Object.assign({}, c, { people, reads: {}, last: ms[ms.length - 1] || null, unread: 0, unsent: [], hidden: 0 }));
  }
  pub(u) { const e = (this.users[u] || {}).e2ee; return e ? { enc: e.enc, sig: e.sig, fp: e.fp } : null; }
  async api(me, p, body, method) {
    body = clone(body);
    const [route, qs] = p.split('?'), q = new URLSearchParams(qs || ''), m = method || (body === undefined ? 'GET' : 'POST');
    const seg = route.split('/').slice(3).map(decodeURIComponent);   // after /api/chat
    const err = (status, msg) => { const e = new Error(msg); e.status = status; throw e; };
    const conv = id => this.convs[id] || err(404, 'no conversation');
    if (seg[0] === 'keys' && m === 'GET') return clone({ keys: Object.fromEntries(q.get('users').split(',').map(u => [u, this.pub(u)])) });
    if (seg[0] === 'keys') { (this.users[me] = this.users[me] || {}).e2ee = { enc: body.enc, sig: body.sig, fp: body.fp, backup: body.backup }; return { ok: true }; }
    if (seg[0] === 'backup') { const e = this.users[me].e2ee; if (body) e.backup = body.backup; return clone({ backup: e.backup, fp: e.fp }); }
    if (seg[0] === 'link' && seg.length === 1) { const id = 'lnk' + (++this.n); this.links[id] = { user: me, pub: body.pub, state: 'pending' }; return { id, expires: Date.now() / 1000 + 600 }; }
    if (seg[0] === 'links') return clone({ links: Object.entries(this.links).filter(([, l]) => l.user === me && l.state === 'pending').map(([id, l]) => ({ id, pub: l.pub, device: 'Test', created: 0 })) });
    if (seg[0] === 'link' && seg.length === 2) { const l = this.links[seg[1]]; return clone(l.state === 'approved' ? { state: l.state, x: l.x, blob: l.blob } : { state: l.state }); }
    if (seg[0] === 'link' && seg[2] === 'approve') { Object.assign(this.links[seg[1]], { state: 'approved', x: body.x, blob: body.blob }); return { ok: true }; }
    if (seg[0] === 'conversations') return { conversations: Object.values(this.convs).filter(c => c.members.includes(me)).map(c => this.view(c, me)) };
    if (seg[0] === 'dm') { const id = 'dm_' + (++this.n); this.convs[id] = { id, kind: 'dm', members: [me, body.username], events: [], keys: [] }; return this.view(this.convs[id], me); }
    if (seg[0] === 'secret') { const id = 'sc_' + (++this.n); this.convs[id] = { id, kind: 'secret', members: [me, body.username], events: [], keys: [], devices: { [me]: body.device } }; return this.view(this.convs[id], me); }
    if (seg[0] === 'groups') { const ev = body.event; this.convs[ev.conv] = { id: ev.conv, kind: 'group', members: ev.members.slice(), events: [ev], keys: [] }; return this.view(this.convs[ev.conv], me); }
    const c = conv(seg[0]);
    if (seg.length === 1) return this.view(c, me);
    if (seg[1] === 'accept') { c.devices[me] = body.device; return this.view(c, me); }
    if (seg[1] === 'events') {
      const ev = body.event;
      if (ev.n !== c.events.length) err(409, 'stale');
      if (ev.t === 'add') c.members.push(ev.user);
      if (ev.t === 'remove') c.members = c.members.filter(x => x !== ev.user);
      if (ev.t === 'leave') c.members = c.members.filter(x => x !== me);
      c.events.push(ev);
      return c.members.includes(me) ? this.view(c, me) : { ok: true, left: true };
    }
    if (seg[1] === 'keys') {
      const k = body.key, latest = c.keys.length ? c.keys[c.keys.length - 1].v : 0;
      if (k.v !== latest + 1 || k.ev !== c.events.length || JSON.stringify(k.members.slice().sort()) !== JSON.stringify(c.members.slice().sort())) err(409, 'stale');
      c.keys.push(k);
      return this.view(c, me);
    }
    if (seg[1] === 'messages' && m === 'GET') return { messages: clone(this.msgs[c.id] || []), more: false };
    if (seg[1] === 'messages') {
      const msg = { id: body.id, v: body.v, iv: body.iv, ct: body.ct, sig: body.sig, seq: ++this.seq, sender: me, ts: Date.now() / 1000 };
      (this.msgs[c.id] = this.msgs[c.id] || []).push(msg);
      return { message: clone(msg) };
    }
    if (seg[1] === 'files' && seg.length === 2) { const id = 'f' + (++this.n) + 'x'.repeat(20); this.files[id] = []; return { id, chunk: 1000, chunks: Math.max(1, Math.ceil(body.size / 1000)) }; }
    if (seg[1] === 'files' && seg[3] === 'done') return { ok: true };
    if (seg[1] === 'read' || seg[1] === 'hide') return { ok: true };
    err(404, 'not in the pretend server: ' + m + ' ' + p);
  }
  async fetch(me, url, opts = {}) {
    const [, , , , , fid, i] = url.split('/');
    if ((opts.method || 'GET') === 'PUT') { this.files[fid][+i] = new Uint8Array(opts.body); return new Response('{}'); }
    return new Response(this.files[fid][+i]);
  }
}

/* ---- The web code for one person, in a sandbox of its own (its own "browser") ---- */
function fakeIndexedDB() {
  const stores = {};
  const req = fn => { const r = {}; queueMicrotask(() => { try { r.result = fn(); r.onsuccess && r.onsuccess(); } catch (e) { r.error = e; r.onerror && r.onerror(); } }); return r; };
  return {
    open() {
      const r = {};
      const db = {
        objectStoreNames: { contains: n => n in stores }, createObjectStore: n => { stores[n] = new Map(); },
        transaction: name => ({ objectStore: () => { const s = stores[name] || (stores[name] = new Map()); return { get: k => req(() => s.get(k)), put: (v, k) => req(() => { s.set(k, v); }), delete: k => req(() => { s.delete(k); }) }; } }),
      };
      queueMicrotask(() => { r.result = db; r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess(); });
      return r;
    },
  };
}
function browser(username, server) {
  const el = () => ({ appendChild() {}, addEventListener() {}, style: {} });
  const ctx = {
    console, crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa, Blob, URL, Response, DOMException, queueMicrotask,
    Uint8Array, ArrayBuffer, DataView, setTimeout, clearTimeout, setInterval: () => 0, isSecureContext: true,
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0' },
    document: { addEventListener() {}, hidden: false, head: el(), body: el(), createElement: el, querySelector: () => null },
    indexedDB: fakeIndexedDB(), fetch: (url, opts) => server.fetch(username, url, opts),
  };
  ctx.window = ctx;
  ctx.AX = {
    UI: {}, U: { username, token: 't-' + username }, LS: { get: (k, d) => d, set() {} }, K: {}, SITE: { chat_media: { photo: true, video: true, voice: true } },
    api: (p, body, method) => server.api(username, p, body, method), feat: () => true, esc: s => String(s), ic: () => '',
    uniq: a => [...new Set(a)], now: () => Date.now(), L: { byRel: new Map(), albumByKey: new Map(), artistByKey: new Map() },
    Collab: { get() {}, refresh() {} }, SIGNOUT: [],
  };
  vm.createContext(ctx);
  vm.runInContext(src('web/app/social.js'), ctx, { filename: 'web/app/social.js' });
  // chatmedia.js keeps upload() and fetchFile() to itself; hand them out for the check (the file is otherwise run as is).
  const cm = src('web/app/chatmedia.js'), mark = 'AX.ChatMedia = {';
  if (!cm.includes(mark)) fail("chatmedia.js changed: can't find upload()/fetchFile()");
  vm.runInContext(cm.replace(mark, 'AX.ChatMedia = { upload, fetchFile, '), ctx, { filename: 'web/app/chatmedia.js' });
  return ctx.AX;
}
const fileBytes = async url => new Uint8Array(await resolveObjectURL(url).arrayBuffer());
const bodyOf = m => m.body && Object.fromEntries(Object.entries(m.body).filter(([k]) => k !== 'at'));

/* ---- gen: the web code makes everything the Kotlin side has to open ---- */
async function gen(out) {
  const srv = new Server(), people = {}, ax = {};
  for (const u of ['alice', 'bob', 'carol']) {
    ax[u] = browser(u, srv);
    await ax[u].E2EE.init();
    const rk = await ax[u].E2EE.setup();
    people[u] = { rk, backup: srv.users[u].e2ee.backup, pub: srv.pub(u) };
  }
  const A = ax.alice, B = ax.bob, C = ax.carol;
  const text = 'Hello from the web player ✓ "quoted" \\ back-slash\nnew line, tab\t, emoji 🎵 and ünïcödé';
  // A one-to-one chat with a song attached and a reaction.
  const dm = await A.Chat.dm('bob');
  await A.Chat.send(dm.id, text);
  const sent = await A.Chat.send(dm.id, 'Listen to this', { a: { k: 'track', rel: 'Artist/Album/01 Song.flac', title: 'Song', sub: 'Artist', at: 42 } });
  await A.Chat.react(dm.id, sent.id, '🔥');
  // A photo: encrypted in chunks by chatmedia.js.
  const photo = Uint8Array.from({ length: 2500 }, (_, i) => (i * 7 + 3) & 255);
  const f = await A.ChatMedia.upload(dm.id, new Blob([photo]), 'image');
  await A.Chat.post(dm.id, { t: '', f: Object.assign({}, f, { kind: 'image', mime: 'image/jpeg', w: 10, h: 10 }) }, 0, [f.id]);   // as ChatMedia.send does
  // A group with a name; carol leaves and bob writes under a new key version.
  const g = await A.Chat.group(['bob', 'carol'], 'Weekend mix');
  await A.Chat.send(g.id, 'Group hello');
  await C.Chat.refresh();
  await C.Chat.leave(g.id);
  await B.Chat.refresh();
  await B.Chat.send(g.id, 'Bob here, after Carol left');
  // A secret chat: alice's and bob's browsers' own device keys.
  const sc = await A.Chat.secret('bob');
  await B.Chat.refresh();
  await B.Chat.acceptSecret(sc.id);
  await A.Chat.refresh();
  await A.Chat.send(sc.id, 'Only on this device');
  // Linking: the "new device" key pair is made here so the Kotlin side can open what alice's browser seals to it.
  const eph = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephPub = b64u(await subtle.exportKey('raw', eph.publicKey));
  const { id: linkId } = await srv.api('alice', '/api/chat/link', { pub: ephPub });
  const [pending] = await A.E2EE.links();
  await A.E2EE.approve(pending);
  // A party key sealed for bob.
  const praw = A.Sealer.newKey();
  const sealed = await A.Sealer.wrap('bob', srv.pub('bob'), praw, 'pt_test|1');

  // What the web shows, as a check on the check: bob's browser reads everything back.
  await B.Chat.refresh();
  const expect = {};
  for (const cid of [dm.id, g.id]) { await B.Chat.load(cid); expect[cid] = B.Chat.thread(cid).msgs.map(m => ({ id: m.id, from: m.from, body: bodyOf(m), trust: m.trust, err: m.err })); }
  for (const cid of Object.keys(expect)) for (const m of expect[cid]) if (m.err || m.trust !== 'ok') fail('the web code itself could not read ' + cid);
  const v = {
    note: 'Made by android/tools/e2ee/webcheck.mjs gen from web/app/social.js and chatmedia.js. Test data only: pretend people and keys.',
    people,
    convs: Object.fromEntries(Object.values(srv.convs).map(c => [c.id, Object.assign(clone(c), { messages: clone(srv.msgs[c.id] || []) })])),
    dm: dm.id, group: g.id, secret: sc.id, expect,
    group_name: 'Weekend mix', group_members: ['alice', 'bob'],
    file: { ref: f, chunks: srv.files[f.id].map(b64u), sha256: sha(photo), size: photo.length },
    link: { id: linkId, pub: ephPub, eph: await subtle.exportKey('jwk', eph.privateKey), code: pending.code, x: srv.links[linkId].x, blob: srv.links[linkId].blob },
    safety: { alice_bob: await A.E2EE.safetyNumber('bob') },
    sealed: { ctx: 'pt_test|1', w: sealed, raw: b64u(praw) },
  };
  fs.writeFileSync(out, JSON.stringify(v, null, 1) + '\n');
  console.log('web vectors written: ' + out);
}

/* ---- verify: the web code opens what the Kotlin code made ---- */
async function verify(file) {
  const k = JSON.parse(fs.readFileSync(file, 'utf8'));
  const srv = new Server();
  for (const [u, p] of Object.entries(k.people)) srv.users[u] = { e2ee: Object.assign({ backup: p.backup }, p.pub) };
  for (const c of Object.values(k.convs)) {
    srv.convs[c.id] = { id: c.id, kind: c.kind, members: c.members, events: c.events || [], keys: c.keys || [], ...(c.devices ? { devices: c.devices } : {}) };
    srv.msgs[c.id] = (c.messages || []).map(m => Object.assign({}, m, { seq: ++srv.seq, ts: Date.now() / 1000 }));
  }
  srv.files[k.file.ref.id] = k.file.chunks.map(unb64u);
  let checks = 0;
  const ok = (cond, what) => { if (!cond) fail(what); checks++; };
  for (const [u, p] of Object.entries(k.people)) {
    const X = browser(u, srv);
    await X.E2EE.init();
    ok(X.E2EE.state === 'locked', `${u}: keys should be on the server`);
    await X.E2EE.unlock(p.rk);                       // opens the Kotlin-made recovery backup
    ok(X.E2EE.state === 'ready' && X.E2EE.recoveryKey() === p.rk, `${u}: recovery key didn't unlock`);
    await X.Chat.refresh();
    for (const [cid, want] of Object.entries(k.expect[u] || {})) {
      const c = X.Chat.byId.get(cid);
      ok(c, `${u}: can't see ${cid}`);
      ok(c.st.ok, `${u}: ${cid} not trusted: ${c.st.problem}`);
      if (want.name) same(c.st.name, want.name, `${u}: group name`);
      if (want.members) same(c.st.members.slice().sort(), want.members.slice().sort(), `${u}: group members`);
      await X.Chat.load(cid);
      const got = X.Chat.thread(cid).msgs.map(m => ({ id: m.id, body: bodyOf(m), trust: m.trust, err: m.err }));
      same(got, want.messages.map(m => ({ id: m.id, body: m.body, trust: 'ok', err: '' })), `${u}: messages in ${cid}`);
      const th = X.Chat.thread(cid);
      for (const r of want.reactions || []) same(th.reacts.get(r.id) && th.reacts.get(r.id).get(r.from), r.e, `${u}: reaction`);
    }
    if (u === k.file.reader) {
      const bytes = await fileBytes(await X.ChatMedia.fetchFile(k.file.conv, k.file.ref));
      same(sha(bytes), k.file.sha256, `${u}: attachment`);
      checks++;
    }
    if (u === k.sealed.to) same(b64u(await X.Sealer.unwrap(k.sealed.w, k.sealed.ctx)), k.sealed.raw, `${u}: sealed party key`);
    if (k.safety[u]) for (const [other, num] of Object.entries(k.safety[u])) same(await X.E2EE.safetyNumber(other), num, `${u}: safety number`);
    if (k.device && k.device.reader === u) ok(await X.Device.trusted(k.device.user, k.device.card), `${u}: device card not trusted`);
    if (k.device && k.device.reader === u) ok(!(await X.Device.trusted(k.device.user, Object.assign({}, k.device.card, { id: 'someone-else' }))), `${u}: tampered device card trusted`);
  }
  // Linking: a fresh browser for the account asks, and opens what the Kotlin side sealed to it.
  const L = browser(k.link.user, srv);
  await L.E2EE.init();
  const eph = { privateKey: await subtle.importKey('jwk', k.link.eph, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) };
  srv.links[k.link.id] = { user: k.link.user, pub: k.link.pub, state: 'approved', x: k.link.x, blob: k.link.blob };
  L.E2EE.pending = { id: k.link.id, eph, pub: k.link.pub };
  ok(await L.E2EE.checkLink() === 'approved' && L.E2EE.state === 'ready', 'link: not adopted');
  same(L.E2EE.recoveryKey(), k.people[k.link.user].rk, 'link: recovery key');
  // A message the web writes now, with the keys the link brought, for the account's other member to read in Kotlin (not needed: covered by gen).
  console.log(`web code opened the Kotlin output: ${checks} checks passed`);
}

const [mode, file] = process.argv.slice(2);
(mode === 'gen' ? gen(file) : mode === 'verify' ? verify(file) : Promise.reject(new Error('usage: webcheck.mjs gen|verify <file>')))
  .catch(e => { console.error('FAILED: ' + (e && e.stack || e)); process.exit(1); });
