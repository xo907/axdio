/* Axdio Release Radar — web/app/radar.js
   Tracks recent albums & singles from followed, favorite taste, and top-played artists, with 1-click search/get. */
(() => {
'use strict';
const AX = window.AX; if (!AX) return;
const { esc, ic, api, L, Src, UI, HOME_CARDS, count } = AX;

HOME_CARDS.push(() => {
  if (!L.ready) return '';
  return `<button type="button" class="hc" data-radar-open style="--hc1:#0f766e;--hc2:#1e3a8a">
    <div class="hc-ic">${ic('new')}</div>
    <div class="hc-t"><small>RELEASE RADAR</small><b>New releases for you</b><span>Fresh albums &amp; singles from your artists</span></div>
    <span class="hc-go">${ic('play', 'sm')}</span>
  </button>`;
});

async function open() {
  const wrap = document.createElement('div');
  wrap.className = 'rd-wrap';
  wrap.innerHTML = `<div class="rd-card" role="dialog" aria-modal="true" aria-label="Release Radar" tabindex="-1">
    <header>
      <div><small>RELEASE RADAR</small><b>New releases from your artists</b></div>
      <button class="rd-x" data-rd-close aria-label="Close">${ic('close')}</button>
    </header>
    <div class="rd-body"><div class="rd-empty">Checking recent releases from your favorite artists…</div></div>
  </div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);

  const body = wrap.querySelector('.rd-body');
  let releases = [];
  try {
    const d = await api('/api/release-radar');
    releases = d.releases || [];
    if (!releases.length) {
      body.innerHTML = `<div class="rd-empty">No new releases found from the last year for your artists yet.<br><small>Follow more artists or update your Music Taste to expand your radar.</small></div>`;
    } else {
      body.innerHTML = `<div class="rd-sub">Tracking ${count((d.seeds || []).length, 'artist')} · ${count(releases.length, 'recent release')}</div>`
        + `<div class="rd-list">${releases.map((r, i) => `
          <div class="rd-row">
            <div class="rd-art">${r.cover ? `<img src="${esc(r.cover)}" alt="" loading="lazy">` : ic('album')}</div>
            <div class="rd-meta">
              <b>${esc(r.title)}</b>
              <span>${esc(r.artist)} · ${esc(r.type || 'Release')}${r.release_date ? ' · ' + esc(r.release_date) : ''}</span>
            </div>
            ${r.in_library
              ? `<button type="button" class="rd-btn ok" data-rd-play="${i}">In library</button>`
              : `<button type="button" class="rd-btn" data-rd-find="${i}">${d.has_external ? 'Find & Play' : 'Search'}</button>`}
          </div>`).join('')}</div>`;
    }
  } catch (e) {
    body.innerHTML = `<div class="rd-empty">${esc(e.message || "Couldn't load Release Radar right now.")}</div>`;
  }

  wrap.addEventListener('click', async e => {
    if (e.target === wrap || e.target.closest('[data-rd-close]')) { close(); return; }
    const pb = e.target.closest('[data-rd-play]');
    if (pb) {
      const r = releases[+pb.dataset.rdPlay];
      const al = r && L.albums.find(a => a.title.toLowerCase() === r.title.toLowerCase());
      close();
      if (al && UI.openItem) UI.openItem('album', al.id);
      return;
    }
    const fb = e.target.closest('[data-rd-find]');
    if (fb) {
      const r = releases[+fb.dataset.rdFind];
      if (!r) return;
      fb.disabled = true; fb.textContent = 'Looking…';
      try {
        const q = `${r.artist} ${r.title}`.trim();
        const res = await api('/api/sources/search?q=' + encodeURIComponent(q));
        const src = (res.sources || [])[0];
        const alb = src && (src.albums || [])[0];
        const sng = src && (src.songs || [])[0];
        if (alb) {
          const al = Src.libAlbum(alb) || Src.album(alb);
          close();
          if (UI.openItem) UI.openItem('album', al.id);
          return;
        }
        if (sng) {
          const tr = Src.libSong(sng) || Src.track(sng);
          close();
          AX.playTrackAlone(tr.id);
          return;
        }
        fb.disabled = false; fb.textContent = 'Not on sources';
        UI.toast(`No external source copy found for "${r.title}" yet`);
      } catch (ex) {
        fb.disabled = false; fb.textContent = 'Retry';
        UI.toast(ex.message || 'Search failed');
      }
    }
  });
}

document.addEventListener('click', e => { if (e.target.closest('[data-radar-open]')) open(); });

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.rd-wrap { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: 16px; background: rgba(0,0,0,.74); backdrop-filter: blur(8px); }
.rd-card { width: min(620px, 100%); max-height: 86vh; display: flex; flex-direction: column; border-radius: 18px; background: #16181d; color: #fff; border: 1px solid rgba(255,255,255,.1); overflow: hidden; box-shadow: 0 28px 90px rgba(0,0,0,.7); }
.rd-card header { display: flex; align-items: center; justify-content: space-between; padding: 18px 20px 14px; border-bottom: 1px solid rgba(255,255,255,.08); }
.rd-card header small { display: block; font-size: 10.5px; font-weight: 800; letter-spacing: .12em; color: var(--accent, #1ed760); }
.rd-card header b { font-size: 20px; font-weight: 800; }
.rd-x { width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,.08); color: #fff; display: grid; place-items: center; border: 0; cursor: pointer; }
.rd-body { flex: 1; overflow-y: auto; padding: 12px 16px 20px; }
.rd-sub { font-size: 12.5px; color: #a1a1aa; margin: 0 4px 12px; }
.rd-empty { padding: 40px 20px; text-align: center; color: #a1a1aa; font-size: 14px; line-height: 1.5; }
.rd-list { display: flex; flex-direction: column; gap: 8px; }
.rd-row { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.04); }
.rd-art { width: 52px; height: 52px; border-radius: 6px; overflow: hidden; background: #27272a; flex-shrink: 0; display: grid; place-items: center; }
.rd-art img { width: 100%; height: 100%; object-fit: cover; }
.rd-meta { flex: 1; min-width: 0; }
.rd-meta b { display: block; font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-meta span { display: block; font-size: 12.5px; color: #a1a1aa; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-btn { flex-shrink: 0; padding: 7px 13px; border-radius: 999px; border: 1px solid rgba(255,255,255,.3); background: rgba(255,255,255,.08); color: #fff; font: 700 12px/1 var(--font, system-ui, sans-serif); cursor: pointer; }
.rd-btn.ok { background: rgba(30,215,96,.18); border-color: rgba(30,215,96,.45); color: #4ade80; }
.rd-btn:disabled { opacity: .55; }
@media (max-width: 560px) { .rd-wrap { padding: 0; } .rd-card { width: 100vw; height: 100dvh; max-height: none; border-radius: 0; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); } }
` }));

AX.Radar = { open };
})();
