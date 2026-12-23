/* Axdio Living-Room Jukebox (Host QR Queue & Guest Upvoting) — web/app/jukebox.js
   Distinct from Listening Parties: the host plays on one speaker/TV, and anyone in the room scans a QR code
   (no account needed) to search, queue, and upvote songs. */
(() => {
'use strict';
const AX = window.AX; if (!AX) return;
const { esc, ic, api, U, L, Src, P, curTrack, coverUrl, addToQueue, playTrackAlone, UI } = AX;

const JK = {
  code: '', url: '', qr: '', room: null, poll: null, lastSeq: 0, lastNowRel: '',
  active() { return !!this.code; },
  async start(opts = {}) {
    if (!U.token) { UI.toast('Log in first to host a Jukebox'); return null; }
    const d = await api('/api/jukebox/start', opts);
    this.code = d.room.code; this.url = d.url; this.qr = d.qr_svg || ''; this.room = d.room; this.lastSeq = d.room.seq;
    this.startPoll();
    this.syncNow(true);
    return d;
  },
  startPoll() {
    clearInterval(this.poll);
    this.poll = setInterval(() => this.tick(), 3000);
  },
  async tick() {
    if (!this.code) return;
    try {
      const d = await api('/api/jukebox/' + encodeURIComponent(this.code));
      this.room = d;
      this.syncNow(false);
      // Auto-feed the top-voted guest song into the host queue whenever P.queue is empty & a song is playing
      if (d.queue && d.queue.length && !P.queue.length) {
        await this.popAndQueue(false);
      }
      this.redraw();
    } catch (e) {
      if (e.status === 404) this.stopLocal();
    }
  },
  async syncNow(force) {
    if (!this.code) return;
    const t = curTrack();
    const rel = t ? t.rel : '';
    if (!force && rel === this.lastNowRel) return;
    this.lastNowRel = rel;
    try {
      await api('/api/jukebox/' + encodeURIComponent(this.code) + '/now', {
        now_playing: t ? { title: t.title, artist: t.artist, album: t.album || '', rel: t.rel, cover: coverUrl(t.cover || t.rel, 240) } : null,
      });
    } catch (e) { /* ignore */ }
  },
  async popAndQueue(playNow = false, itemId = '') {
    if (!this.code) return null;
    const d = await api('/api/jukebox/' + encodeURIComponent(this.code) + '/pop', itemId ? { id: itemId } : {});
    this.room = d.room;
    const it = d.item;
    if (!it) return null;
    let tr = L.byRel.get(it.rel);
    if (!tr && it.ext) tr = Src.libSong(it.ext) || Src.track(it.ext);
    if (!tr) { UI.toast(`Couldn't resolve "${it.title}"`); return null; }
    // who picked it, for the TV's resting screen
    (this.by || (this.by = new Map())).set(tr.rel, it.added_by); if (this.by.size > 200) this.by.delete(this.by.keys().next().value);
    if (playNow) playTrackAlone(tr.id);
    else addToQueue([tr.id], true);
    UI.toast(`Jukebox: "${tr.title}" (by ${it.added_by})`);
    this.redraw();
    return tr;
  },
  async closeRoom() {
    if (!this.code) return;
    const c = this.code;
    this.stopLocal();
    try { await api('/api/jukebox/' + encodeURIComponent(c) + '/close', {}); } catch (e) { /* ignore */ }
    UI.toast('Jukebox ended');
  },
  stopLocal() {
    clearInterval(this.poll); this.poll = null; this.code = ''; this.url = ''; this.qr = ''; this.room = null;
    this.redraw();
  },
  _wrap: null,
  redraw() {
    const w = this._wrap;
    if (!w || !w.isConnected) return;
    const body = w.querySelector('#jk-body');
    if (!body) return;
    if (!this.code || !this.room) {
      body.innerHTML = `<div class="jk-start">
        <p>Start a Jukebox on this speaker. Guests scan a QR code on their phone (no login required) to search songs, add to the queue, and upvote what plays next.</p>
        <label class="jk-chk"><input type="checkbox" id="jk-ext" ${Src.on() ? 'checked' : ''}><span>Allow guests to search external music sources</span></label>
        <button type="button" class="jk-primary" data-jk-start>${ic('queue', 'sm')} Start Jukebox &amp; show QR code</button>
      </div>`;
      return;
    }
    const q = this.room.queue || [];
    body.innerHTML = `<div class="jk-top">
        <div class="jk-qr">${this.qr || `<div class="jk-code-big">${esc(this.code)}</div>`}</div>
        <div class="jk-info">
          <small>SCAN TO ADD SONGS (NO LOGIN)</small>
          <div class="jk-code">${esc(this.code)}</div>
          <div class="jk-url">${esc(this.url)}</div>
          <div class="jk-btns">
            <button type="button" class="jk-btn" data-jk-copy>Copy link</button>
            <button type="button" class="jk-btn danger" data-jk-end>End Jukebox</button>
          </div>
        </div>
      </div>
      <div class="jk-qh"><b>Upvoted Guest Queue (${q.length})</b>${q.length ? '<button type="button" class="jk-btn" data-jk-next>Play top voted now</button>' : ''}</div>
      <div class="jk-list">${q.length ? q.map(it => `
        <div class="jk-row">
          <div class="jk-votes">▲ ${it.votes}</div>
          <div class="jk-meta"><b>${esc(it.title)}</b><span>${esc(it.artist)} · added by ${esc(it.added_by)}</span></div>
          <button type="button" class="jk-btn" data-jk-play="${esc(it.id)}">Play</button>
        </div>`).join('') : '<div class="jk-empty">Waiting for guests to scan the QR code and queue songs…</div>'}</div>`;
  },
  async open() {
    if (!U.token) { UI.toast('Log in first to host a Jukebox'); return; }
    const wrap = document.createElement('div');
    wrap.className = 'jk-wrap';
    wrap.innerHTML = `<div class="jk-card" role="dialog" aria-modal="true" aria-label="Living-Room Jukebox" tabindex="-1">
      <header><b>${ic('queue', 'sm')} Living-Room Jukebox</b><button class="jk-x" data-jk-close aria-label="Close">${ic('close')}</button></header>
      <div id="jk-body"></div>
    </div>`;
    const close = () => { wrap.remove(); this._wrap = null; document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(wrap);
    this._wrap = wrap;
    this.redraw();
    wrap.addEventListener('click', async e => {
      if (e.target === wrap || e.target.closest('[data-jk-close]')) { close(); return; }
      if (e.target.closest('[data-jk-start]')) {
        const allow_external = !!wrap.querySelector('#jk-ext')?.checked;
        try { await this.start({ allow_external }); this.redraw(); } catch (ex) { UI.toast(ex.message); }
        return;
      }
      if (e.target.closest('[data-jk-copy]')) {
        try { await navigator.clipboard.writeText(this.url); UI.toast('Jukebox link copied'); } catch (ex) { UI.toast(this.url); }
        return;
      }
      if (e.target.closest('[data-jk-end]')) { await this.closeRoom(); return; }
      if (e.target.closest('[data-jk-next]')) { await this.popAndQueue(true); return; }
      const p = e.target.closest('[data-jk-play]');
      if (p) { await this.popAndQueue(true, p.dataset.jkPlay); }
    });
  },
};

AX.SIGNOUT.push(() => JK.stopLocal());

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.jk-wrap { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: 16px; background: rgba(0,0,0,.74); backdrop-filter: blur(8px); }
.jk-card { width: min(580px, 100%); max-height: 88vh; overflow-y: auto; border-radius: 18px; padding: 20px; background: #16181d; color: #fff; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 28px 90px rgba(0,0,0,.7); }
.jk-card header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.jk-card header b { display: flex; align-items: center; gap: 8px; font-size: 19px; font-weight: 800; }
.jk-x { width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,.08); color: #fff; display: grid; place-items: center; border: 0; cursor: pointer; }
.jk-start p { font-size: 14px; color: #a1a1aa; line-height: 1.5; margin: 0 0 14px; }
.jk-chk { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; font-size: 13.5px; cursor: pointer; }
.jk-chk input { width: 18px; height: 18px; accent-color: var(--accent, #1ed760); }
.jk-primary { width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 13px 18px; border-radius: 999px; background: var(--accent, #1ed760); color: #000; font: 800 14.5px/1 var(--font, system-ui, sans-serif); border: 0; cursor: pointer; }
.jk-top { display: flex; gap: 18px; align-items: center; padding: 14px; border-radius: 14px; background: rgba(255,255,255,.05); margin-bottom: 16px; flex-wrap: wrap; }
.jk-qr { width: 152px; height: 152px; border-radius: 10px; overflow: hidden; background: #fff; padding: 6px; flex-shrink: 0; }
.jk-qr svg { width: 100%; height: 100%; display: block; }
.jk-info { flex: 1; min-width: 180px; }
.jk-info small { font-size: 10.5px; font-weight: 800; letter-spacing: .1em; color: var(--accent, #1ed760); }
.jk-code { font: 800 30px/1.15 'JetBrains Mono', ui-monospace, monospace; letter-spacing: .12em; margin: 4px 0; }
.jk-url { font-size: 12px; color: #a1a1aa; word-break: break-all; margin-bottom: 10px; }
.jk-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.jk-btn { padding: 7px 13px; border-radius: 999px; border: 1px solid rgba(255,255,255,.28); background: rgba(255,255,255,.08); color: #fff; font: 700 12px/1 var(--font, system-ui, sans-serif); cursor: pointer; }
.jk-btn.danger { border-color: #f3727f; color: #f3727f; background: transparent; }
.jk-qh { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; font-size: 14.5px; }
.jk-list { display: flex; flex-direction: column; gap: 8px; }
.jk-row { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,.04); }
.jk-votes { min-width: 44px; padding: 6px 8px; border-radius: 8px; background: rgba(30,215,96,.18); color: #4ade80; font-weight: 800; font-size: 13px; text-align: center; }
.jk-meta { flex: 1; min-width: 0; }
.jk-meta b { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.jk-meta span { display: block; font-size: 12px; color: #a1a1aa; margin-top: 2px; }
.jk-empty { padding: 24px 12px; text-align: center; color: #a1a1aa; font-size: 13.5px; }
` }));

AX.Jukebox = JK;
})();
