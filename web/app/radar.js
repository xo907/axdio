/* Axdio Release Radar — web/app/radar.js
   New albums, EPs and singles from the artists a listener follows, picked in their music taste or plays most (the
   server looks them up on Deezer, see /api/release-radar). Releases the library doesn't have come first, with Listen
   (the release from a library source) and Get it (the source's plugin brings it into the library); the ones it has
   open their album or play their song. An admin can turn it off (feature "radar"). */
(() => {
'use strict';
const AX = window.AX; if (!AX) return;
const { esc, ic, api, L, Src, UI, HOME_CARDS, count, feat } = AX;

HOME_CARDS.push(() => {
  if (!L.ready || !feat('radar')) return '';
  return `<button type="button" class="hcard rd-hc" data-radar-open><span class="rd-hc-ic">${ic('new')}</span>`
    + `<span class="hcard-t"><small>Release Radar</small><b>New releases</b><span>Albums, EPs and singles from your artists</span></span>`
    + `<span class="hcard-go">${ic('chevron-right')}</span></button>`;
});

// An album name to compare with another: lowercase, no accents, no " - EP" / "(Deluxe Edition)" or punctuation.
const EDITION = /\s*[([][^)\]]*\b(?:deluxe|remaster(?:ed)?|edition|expanded|anniversary|bonus|explicit|clean)\b[^)\]]*[)\]]/gi;
const base = s => String(s || '').replace(/\s*[-–]\s*(?:single|ep)\s*$/i, '').replace(EDITION, '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
const when = d => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  if (!m) return '';
  const t = new Date(+m[1], +m[2] - 1, +m[3]);
  const days = Math.round((Date.now() - t) / 864e5);
  if (days < 0) return 'Out ' + t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return t.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

// The release on the library sources: an album with the same name and artist, or for a single the song. null: none.
async function onSources(r) {
  const res = await api('/api/sources/search?q=' + encodeURIComponent(`${r.artist} ${r.title}`.trim()));
  const want = base(r.title), who = base(r.artist);
  const byArtist = x => !who || base(x).includes(who);
  for (const src of res.sources || []) {
    const al = (src.albums || []).find(a => base(a.title) === want && byArtist(a.artist));
    if (al) return { kind: 'album', item: al };
  }
  if (r.type !== 'Single') return null;
  for (const src of res.sources || []) {
    const sg = (src.songs || []).find(x => base(x.title) === want && byArtist((x.artists || []).join(' ')));
    if (sg) return { kind: 'song', item: sg };
  }
  return null;
}

async function open() {
  const wrap = document.createElement('div');
  wrap.className = 'rd-wrap';
  wrap.innerHTML = `<div class="rd-card" role="dialog" aria-modal="true" aria-label="Release Radar" tabindex="-1">
    <header>
      <div><small>RELEASE RADAR</small><b>New releases from your artists</b></div>
      <button class="rd-x" data-rd-close aria-label="Close">${ic('close')}</button>
    </header>
    <div class="rd-body"><div class="rd-empty">Looking for new releases from your artists…</div></div>
  </div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  wrap.querySelector('.rd-card').focus();

  const body = wrap.querySelector('.rd-body');
  let releases = [];
  const getter = () => Src.list.find(s => s.get);
  const row = (r, i) => `
    <div class="rd-row">
      <div class="rd-art">${r.cover ? `<img src="${esc(r.cover)}" alt="" loading="lazy">` : ic('album')}</div>
      <div class="rd-meta">
        <b>${esc(r.title)}</b>
        <span>${esc(r.artist)} · ${esc(r.type || 'Album')}${r.release_date ? ' · ' + esc(when(r.release_date)) : ''}</span>
      </div>
      <div class="rd-acts">${r.in_library
        ? `<button type="button" class="rd-btn" data-rd-open="${i}">${r.kind === 'song' ? 'Play' : 'Open'}</button>`
        : (Src.on() ? `<button type="button" class="rd-btn" data-rd-listen="${i}">Listen</button>` : '')
          + (getter() ? `<button type="button" class="rd-btn pri" data-rd-get="${i}">Get it</button>` : '')}</div>
    </div>`;
  try {
    const d = await api('/api/release-radar');
    releases = d.releases || [];
    if (!releases.length) {
      body.innerHTML = `<div class="rd-empty">No new releases from your artists in the last year.<br><small>Follow artists, or add some to your music taste, to see theirs here.</small></div>`;
    } else {
      const fresh = releases.map((r, i) => [r, i]).filter(([r]) => !r.in_library);
      const have = releases.map((r, i) => [r, i]).filter(([r]) => r.in_library);
      body.innerHTML = `<div class="rd-sub">From ${count((d.seeds || []).length, 'artist')} you follow, picked or play most · last 12 months</div>`
        + (fresh.length ? `<h3 class="rd-h">Not in your library</h3><div class="rd-list">${fresh.map(([r, i]) => row(r, i)).join('')}</div>` : '')
        + (have.length ? `<h3 class="rd-h">In your library</h3><div class="rd-list">${have.map(([r, i]) => row(r, i)).join('')}</div>` : '');
    }
  } catch (e) {
    body.innerHTML = `<div class="rd-empty">${esc(e.message || "Couldn't load Release Radar right now.")}</div>`;
  }

  const busy = (b, label) => { b.disabled = true; b.dataset.was = b.textContent; b.textContent = label; };
  const free = (b, label) => { b.disabled = false; b.textContent = label || b.dataset.was; };
  wrap.addEventListener('click', async e => {
    if (e.target === wrap || e.target.closest('[data-rd-close]')) { close(); return; }
    const ob = e.target.closest('[data-rd-open]');
    if (ob) {
      const r = releases[+ob.dataset.rdOpen];
      const t = r && L.byRel.get(r.rel);
      if (!t) { UI.toast("Couldn't find it in the library"); return; }
      close();
      if (r.kind === 'song') AX.playTrackAlone(t.id);
      else if (UI.openItem) UI.openItem('album', t.albumId);
      return;
    }
    const lb = e.target.closest('[data-rd-listen]'), gb = e.target.closest('[data-rd-get]');
    const b = lb || gb;
    if (!b) return;
    const r = releases[+(lb ? lb.dataset.rdListen : gb.dataset.rdGet)];
    if (!r) return;
    busy(b, 'Looking…');
    try {
      const hit = await onSources(r);
      if (!hit) { free(b, 'Not found'); b.disabled = true; UI.toast(`“${r.title}” isn't on your music sources yet`); return; }
      if (gb) {
        if (!Src.canGet(hit.item.src)) { free(b); UI.toast(`${Src.name(hit.item.src)} can't add it to the library`); return; }
        await Src.get(hit.item);
        free(b, 'Asked'); b.disabled = true;
        return;
      }
      close();
      if (hit.kind === 'album') { const al = Src.libAlbum(hit.item) || Src.album(hit.item); if (UI.openItem) UI.openItem('album', al.id); }
      else AX.playTrackAlone((Src.libSong(hit.item) || Src.track(hit.item)).id);
    } catch (ex) {
      free(b, 'Try again');
      UI.toast(ex.message || 'Search failed');
    }
  });
}

document.addEventListener('click', e => { if (e.target.closest('[data-radar-open]')) open(); });

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.rd-hc { background: linear-gradient(120deg, #0f766e, #1e3a8a); border: 0; font: inherit; text-align: left; width: 100%; }
.rd-hc:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.rd-hc-ic { width: 56px; height: 56px; border-radius: 12px; background: rgba(255,255,255,.16); display: grid; place-items: center; flex-shrink: 0; position: relative; z-index: 1; }
.rd-hc-ic .i { width: 28px; height: 28px; }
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
.rd-btn.pri { background: #fff; border-color: #fff; color: #000; }
.rd-acts { display: flex; gap: 6px; flex-shrink: 0; }
.rd-h { font-size: 13px; font-weight: 700; color: #e4e4e7; margin: 16px 4px 8px; }
.rd-h:first-of-type { margin-top: 4px; }
.rd-card:focus { outline: none; }
.rd-btn:disabled { opacity: .55; }
@media (max-width: 560px) { .rd-meta span { white-space: normal; } .rd-wrap { padding: 0; } .rd-card { width: 100vw; height: 100dvh; max-height: none; border-radius: 0; padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); } }
` }));

AX.Radar = { open };
})();
