/* Axdio Car Mode (Driving UI + Screen Wake Lock) — web/app/carmode.js
   High-contrast, oversized touch targets for mounted phones (especially iOS Safari/PWA) with Wake Lock. */
(() => {
'use strict';
const AX = window.AX; if (!AX) return;
const { esc, ic, curTrack, isPlaying, isLiked, coverUrl, togglePlay, next, prev, toggleLike, shuffleAll, playCtx, makeCtx, buildMixes, U, L, UI, audio } = AX;

let wrap = null, wake = null, iv = null;

async function holdWake() {
  try { if ('wakeLock' in navigator && !wake) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* unsupported or blocked */ }
}
function dropWake() {
  try { if (wake) { wake.release(); wake = null; } } catch (e) { /* ignore */ }
}

function sync() {
  if (!wrap) return;
  const t = curTrack(), playing = isPlaying(), liked = t ? isLiked(t) : false;
  const art = wrap.querySelector('#cm-art'), title = wrap.querySelector('#cm-t'), sub = wrap.querySelector('#cm-s');
  const pp = wrap.querySelector('#cm-pp'), lk = wrap.querySelector('#cm-like'), prog = wrap.querySelector('#cm-prog');
  if (t) {
    art.src = coverUrl(t.cover || t.rel, 384);
    title.textContent = t.title;
    sub.textContent = t.artist;
  } else {
    art.removeAttribute('src');
    title.textContent = 'Nothing playing';
    sub.textContent = 'Tap a shortcut below to start music';
  }
  pp.innerHTML = ic(playing ? 'pause' : 'play');
  lk.classList.toggle('on', liked);
  lk.innerHTML = ic(liked ? 'heart-f' : 'heart');
  const pct = audio && isFinite(audio.duration) && audio.duration > 0 ? Math.min(100, (audio.currentTime / audio.duration) * 100) : 0;
  if (prog) prog.style.width = pct + '%';
}

function close() {
  if (!wrap) return;
  clearInterval(iv); iv = null;
  dropWake();
  wrap.remove(); wrap = null;
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('visibilitychange', onVis);
}
function onKey(e) { if (e.key === 'Escape') close(); }
function onVis() { if (!document.hidden && wrap) holdWake(); }

function open() {
  if (wrap) return;
  wrap = document.createElement('section');
  wrap.className = 'car-wrap';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', 'Car Mode');
  wrap.innerHTML = `
    <div class="car-top">
      <span class="car-badge">CAR MODE</span>
      <button type="button" class="car-exit" data-car-close>Exit</button>
    </div>
    <div class="car-main">
      <img class="car-art" id="cm-art" alt="">
      <div class="car-meta">
        <div class="car-t" id="cm-t"></div>
        <div class="car-s" id="cm-s"></div>
      </div>
    </div>
    <div class="car-bar"><i id="cm-prog"></i></div>
    <div class="car-ctrl">
      <button type="button" class="car-btn" data-car-prev aria-label="Previous">${ic('prev')}</button>
      <button type="button" class="car-play" id="cm-pp" data-car-toggle aria-label="Play or pause">${ic('play')}</button>
      <button type="button" class="car-btn" data-car-next aria-label="Next">${ic('next')}</button>
    </div>
    <div class="car-quick">
      <button type="button" class="car-like" id="cm-like" data-car-like aria-label="Like">${ic('heart')}</button>
      <button type="button" class="car-pill" data-car-liked>Liked</button>
      <button type="button" class="car-pill" data-car-mix>Taste Mix</button>
      <button type="button" class="car-pill" data-car-shuf>Shuffle All</button>
    </div>`;
  document.body.appendChild(wrap);
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);
  holdWake();
  sync();
  iv = setInterval(sync, 500);

  wrap.addEventListener('click', e => {
    if (e.target.closest('[data-car-close]')) { close(); return; }
    if (e.target.closest('[data-car-toggle]')) { togglePlay(); sync(); return; }
    if (e.target.closest('[data-car-prev]')) { prev(); sync(); return; }
    if (e.target.closest('[data-car-next]')) { next(); sync(); return; }
    if (e.target.closest('[data-car-like]')) { const t = curTrack(); if (t) toggleLike(t); sync(); return; }
    if (e.target.closest('[data-car-shuf]')) { shuffleAll(); sync(); return; }
    if (e.target.closest('[data-car-liked]')) {
      const ids = U.liked.map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
      if (ids.length) playCtx(makeCtx('liked', 'liked', 'Liked Songs', ids), 0);
      else UI.toast('No liked songs yet');
      sync(); return;
    }
    if (e.target.closest('[data-car-mix]')) {
      const mixes = buildMixes();
      const m = mixes.find(x => x.id === 'taste-mix') || mixes[0];
      if (m) playCtx(makeCtx('mix', m.id, m.name, m.ids), 0);
      else shuffleAll();
      sync();
    }
  });
}

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.car-wrap { position: fixed; inset: 0; z-index: 950; background: #050507; color: #fff; display: flex; flex-direction: column; justify-content: space-between;
  padding: calc(env(safe-area-inset-top, 0px) + 16px) max(20px, env(safe-area-inset-right, 0px)) calc(env(safe-area-inset-bottom, 0px) + 20px) max(20px, env(safe-area-inset-left, 0px)); }
.car-top { display: flex; align-items: center; justify-content: space-between; }
.car-badge { font: 800 13px/1 var(--font, system-ui, sans-serif); letter-spacing: .16em; color: var(--accent, #1ed760); }
.car-exit { padding: 10px 22px; border-radius: 999px; background: rgba(255,255,255,.14); color: #fff; font: 800 16px/1 var(--font, system-ui, sans-serif); border: 0; cursor: pointer; }
.car-main { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 18px; flex: 1; justify-content: center; min-height: 0; }
.car-art { width: min(44vw, 210px); height: min(44vw, 210px); border-radius: 16px; object-fit: cover; background: #18181b; box-shadow: 0 20px 50px rgba(0,0,0,.7); }
.car-meta { width: 100%; max-width: 560px; }
.car-t { font-size: clamp(24px, 6.5vw, 38px); font-weight: 900; letter-spacing: -.02em; line-height: 1.12; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.car-s { font-size: clamp(17px, 4.5vw, 24px); color: #a1a1aa; font-weight: 600; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.car-bar { height: 6px; border-radius: 99px; background: rgba(255,255,255,.16); overflow: hidden; margin: 8px 0 18px; }
.car-bar i { display: block; height: 100%; width: 0; background: var(--accent, #1ed760); border-radius: inherit; transition: width .35s linear; }
.car-ctrl { display: flex; align-items: center; justify-content: center; gap: 28px; margin-bottom: 18px; }
.car-btn { width: 76px; height: 76px; border-radius: 50%; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; border: 0; cursor: pointer; }
.car-btn .i { width: 40px; height: 40px; }
.car-play { width: 108px; height: 108px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; border: 0; cursor: pointer; box-shadow: 0 14px 40px rgba(255,255,255,.18); }
.car-play .i { width: 52px; height: 52px; }
.car-quick { display: flex; align-items: center; gap: 10px; }
.car-like { width: 60px; height: 60px; border-radius: 50%; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; border: 0; cursor: pointer; flex-shrink: 0; }
.car-like.on { color: var(--accent, #1ed760); }
.car-like .i { width: 30px; height: 30px; }
.car-pill { flex: 1; height: 56px; border-radius: 14px; background: rgba(255,255,255,.12); color: #fff; font: 800 15px/1 var(--font, system-ui, sans-serif); border: 0; cursor: pointer; }
` }));

AX.CarMode = { open, close };
})();
