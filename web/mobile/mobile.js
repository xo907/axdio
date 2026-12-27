/* ==========================================================================
   Axdio Mobile — touch UI (loaded by web/mobile.html after web/app/core.js)

   The playback engine, library index, user data and downloads live in core.js;
   this file renders them for phones and plugs into AX.UI.

   1. History / page navigation   3. Sheets, dialogs & toasts   5. Gestures & boot
   2. Views                       4. Overlays (player, lyrics, queue)
   ========================================================================== */
function axdioMobile() {
'use strict';
const {
  UI, libItems, itPlFolder,
  IOS, STANDALONE, IOS_FX_NOTE, IOS_EDGE, IOS_DL_NOTE, byId, $$, esc, norm, clamp, fmt, nf,
  count, ic, EQB, debounce, uniq, now, setUse, collator,
  haptic, hashStr, rng, shuffled, pick, dayKey, weekKey, monthYear,
  LS, K, S, saveS, saveSSoon, AUDIO_CACHE, META_CACHE, streamUrl, QUALITIES, setQuality,
  SITE, feat, featOn, CREDIT, minPassword, pendingInvite, PH, coverUrl, img, tone, hexRgb, dominant, applyAccent,
  ACCENTS, setAccent, setThemeColor, L, sortName, fileExt, buildLibrary, albumArtist, albumSource,
  albumOf, artistOf, creditParts, relatedArtists, topArtists, popular, radioIds, MIX,
  PALETTE, buildMixes, getMix, searchAll, LyrSearch, U, Profiles, Taste, api, signIn, signOut, QuickSignIn, takeDiscordNote, takeLinkedNote, Linked, discordLink, discordUnlink, discordFinish, discordButton, presenceInfo, presenceSetup, presenceOff, listSessions, revokeSession, exportMyData, deleteAccount, subsonicInfo, subsonicPassword, scrobbleInfo, connectListenBrainz, disconnectScrobbler,
  updateProfile, pickImage, squarePhoto, uploadAvatar, removeAvatar, changePassword, cacheUser, recordPlay, toggleLike, setLikedMany, toggleFollow, toggleSaveAlbum,
  addToPlaylist, removeFromPlaylist, reorderPlaylist, plCreate, plRename, plDelete, PlFolders, Hidden, Ratings, PlSort, PlIO, pushLibrary, pushPrefs,
  Smart, smartForm, smartFormInit, smartSummary, fmtLong, Radio, itStation, Book, BOOK_SPEEDS, itBook, Pod, itPodcast, curTime, Browse, albumsCover, itGenre, itDecade, itFolder, TagEdit, LyrSync,
  RECENTS, touchRecent, recentTs, SEARCHES, rememberSearch, forgetSearch, clearSearches, Off,
  ring, dlBadge, dlChanged, updateDlButton, toggleCtxDownload, EQ_BANDS, EQ_PRESETS, EQ_OUTPUTS, eqLabel,
  FX, setBoost, toggleNormalize, toggleEq, setEqPreset, setEqBand, setEqOutput, audio, D,
  P, CTX, WV, makeCtx, regCtx, curTrack, ctxPlaying, isPlaying, buildOrder,
  playCtx, playTrackAlone, playSearchTrack, Autoplay, load, play, pause, togglePlay, shuffleAll, next,
  prev, setShuffle, cycleRepeat, addToQueue, upcoming, queueSongs, queueSongsName, queueJump, ctxJump, queueRemove,
  queueMove, queueClear, QueueHistory, seek, setVolume, toggleMute, applyVolume, stageTrack, SL,
  setSleep, sleepLabel, saveState, trackChanged, refreshLike, updatePlayButtons, updateModes, syncMediaSession,
  LY, lyMsg, syncLyrics, Connect, Remote, volNow, appOffer, installApp, iosGuideHtml, iosGuideDue, iosGuideSeen, share, trackLink, albumLink, artistLink, setOnline, avatarHtml, itAlbum,
  itArtist, itPlaylist, itSearchPl, itLiked, itDownloads, itMix, itFromKey, searchItem, itemIds,
  itemCtx, plCover, PlCovers, mixCover, emptyHtml, COMP_RE, chunkRender, dragSort, Src, isLiked, relYear, relDate,
  REDUCED, smooth, holdFocus,
} = window.AX;

/* ======================================================================
   8. History (back button) & page navigation
   ====================================================================== */
// One browser history entry per open page / tab switch / overlay, so Android back and iOS swipe-back
// close things in the order they were opened.
const H = {
  st: [], skip: 0, waiters: [], pending: [], timer: 0, seq: 0,
  _arm() {
    clearTimeout(this.timer);
    // Watchdog: if iOS Safari/PWA swallows or coalesces popstate (e.g. truncated history on resume or rapid pops),
    // never leave H.skip wedged > 0 (which would trap sheets, overlays, Back and tab switches).
    this.timer = setTimeout(() => { if (this.skip) this._flush(); }, 350);
  },
  _pushState(entry) {
    entry._hid = ++this.seq;
    try { history.pushState({ axd: this.st.length + 1, hid: entry._hid }, ''); } catch (e) { /* ignore */ }
    this.st.push(entry);
  },
  _flush() {
    clearTimeout(this.timer); this.timer = 0;
    this.skip = 0;
    const pend = this.pending.splice(0);
    for (const entry of pend) {
      if (entry._closed) continue;
      this._pushState(entry);
    }
    this.waiters.splice(0).forEach(f => f());
  },
  push(entry) {
    if (!entry || entry._closed) return;
    if (this.skip) { this.pending.push(entry); return; }
    this._pushState(entry);
  },
  top() { return this.pending.length ? this.pending[this.pending.length - 1] : this.st[this.st.length - 1]; },
  pop(n = 1) {
    const total = this.pending.length + this.st.length;
    n = Math.min(n, total);
    if (!n) return Promise.resolve();
    // Pop pending entries (not yet pushed to window.history) first, then real entries in H.st.
    const fromPend = Math.min(n, this.pending.length);
    const fromSt = n - fromPend;
    const closing = this.pending.splice(this.pending.length - fromPend, fromPend).reverse()
      .concat(fromSt ? this.st.splice(this.st.length - fromSt, fromSt).reverse() : []);
    closing.forEach((e, i) => {
      if (!e._closed) {
        e._closed = true;
        try { e.close(i); } catch (err) { console.error('[Axdio] history close error', err); }
      }
    });
    if (!fromSt) return Promise.resolve();
    this.skip++;
    this._arm();
    return new Promise(res => { this.waiters.push(res); history.go(-fromSt); });
  },
  layersOnTop() {
    let n = 0;
    for (let i = this.pending.length - 1; i >= 0; i--) { if (this.pending[i].kind === 'layer') n++; else return n; }
    for (let i = this.st.length - 1; i >= 0 && this.st[i].kind === 'layer'; i--) n++;
    return n;
  },
  pagesOnTop(tab) {
    let n = 0;
    for (let i = this.pending.length - 1; i >= 0; i--) { if (this.pending[i].kind === 'page' && this.pending[i].tab === tab) n++; else return n; }
    for (let i = this.st.length - 1; i >= 0 && this.st[i].kind === 'page' && this.st[i].tab === tab; i--) n++;
    return n;
  },
  closeEntry(entry) {
    if (!entry) return Promise.resolve();
    const pi = this.pending.lastIndexOf(entry);
    if (pi >= 0) return this.pop(this.pending.length - pi);
    const i = this.st.lastIndexOf(entry);
    if (i < 0) {
      if (!entry._closed) {
        entry._closed = true;
        try { entry.close(0); } catch (err) { console.error('[Axdio] history close error', err); }
      }
      return Promise.resolve();
    }
    return this.pop(this.pending.length + (this.st.length - i));
  },
};
window.addEventListener('popstate', ev => {
  if (H.skip) { H.skip--; if (!H.skip) H._flush(); return; }
  // Ignore a delayed popstate whose restored state already matches our current top entry (e.g. after watchdog flush).
  const st = ev && ev.state, top = H.st[H.st.length - 1];
  if (st && top && st.hid && st.hid === top._hid) return;
  const e = H.st.pop();
  if (e && !e._closed) {
    e._closed = true;
    try { e.close(0); } catch (err) { console.error('[Axdio] popstate close error', err); }
  }
});
const afterLayers = fn => H.pop(H.layersOnTop()).then(fn);

let kbLast = false;               // the last input was a key, not a touch or click (see kbEnter)
const T = { tab: 'home', stacks: { home: [], search: [], library: [] }, seq: 0 };
const VIEWS = {};
const curPage = () => { const s = T.stacks[T.tab]; return s[s.length - 1]; };
const KB_TYPING = 'textarea, [contenteditable=""], [contenteditable="true"], input:not([type]), input[type=text], input[type=search], input[type=password], input[type=email], input[type=url], input[type=number], input[type=tel]';
const isTypingEl = el => !!(el && el.matches && el.matches(KB_TYPING) && !el.readOnly && !el.disabled);
function resetViewportScroll(force) {
  const app = byId('app');
  if (app) { if (app.scrollLeft) app.scrollLeft = 0; if (app.scrollTop) app.scrollTop = 0; }
  if (document.documentElement.scrollLeft) document.documentElement.scrollLeft = 0;
  if (document.body.scrollLeft) document.body.scrollLeft = 0;
  if (force || !document.body.classList.contains('kb')) {
    if (window.scrollX || window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }
}
function blurInside(root) {
  const a = document.activeElement;
  if (!a || a === document.body || (root && !root.contains(a))) return;
  const wasTyping = isTypingEl(a);
  try { a.blur(); } catch (e) { /* ignore */ }
  // Removing or hiding (display:none) a focused input on iOS WebKit does not reliably fire focusout,
  // which can leave body.kb stuck (hiding #nav/#mini) and the viewport scrolled off into blank background.
  if (wasTyping) {
    document.body.classList.remove('kb');
    resetViewportScroll(true);
    setTimeout(() => { if (!isTypingEl(document.activeElement)) { document.body.classList.remove('kb'); resetViewportScroll(true); } }, 80);
    setTimeout(() => { if (!isTypingEl(document.activeElement)) { document.body.classList.remove('kb'); resetViewportScroll(true); } }, 350);
  }
}
function clearPageAnim(pg) {
  if (!pg) return;
  if (pg._animTimer) { clearTimeout(pg._animTimer); pg._animTimer = 0; }
  pg.el.classList.remove('enter', 'fade', 'leave');
}
function syncVisiblePages(active) {
  const app = byId('app'), keep = new Set();
  for (const tab of Object.keys(T.stacks)) {
    for (const pg of T.stacks[tab]) {
      keep.add(pg.el);
      if (pg === active) continue;
      if (pg._hideTimer) { clearTimeout(pg._hideTimer); pg._hideTimer = 0; }
      clearPageAnim(pg);
      if (!pg.el.hidden) hidePage(pg);
    }
  }
  // Remove any orphaned non-leaving page nodes so nothing stale can sit on top of the active tab.
  if (app) {
    for (const child of [...app.children]) {
      if (child.classList && child.classList.contains('page') && !keep.has(child) && !child.classList.contains('leave')) {
        child.remove();
      }
    }
  }
}
function mkPage(view, params, tab) {
  const el = document.createElement('section');
  el.className = 'page';
  el.dataset.view = view;
  el.hidden = true;
  byId('app').appendChild(el);
  const pg = { id: ++T.seq, el, view, params: params || {}, tab, scroll: 0, ctxs: [], cleanup: [], dirty: false, state: null, heroEnd: 260, stickAt: 1e9, _hideTimer: 0, _animTimer: 0 };
  let raf = 0;
  el.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; onPageScroll(pg); }); }, { passive: true });
  renderPage(pg);
  return pg;
}
function renderPageError(pg, err) {
  const msg = esc(String((err && err.message) || 'Something went wrong'));
  if (pg.view === 'search' || pg.view === 'find') {
    pg.el.innerHTML = `<header class="root-h">${avatarBtn()}<h1>Search</h1></header>`
      + `<div class="search-box" data-act="nav" data-view="find" role="search">${ic('search')}<span>What do you want to listen to?</span></div>`
      + `<div style="padding-top:24px">${emptyHtml('search', 'Could not load Search', msg, '<button class="btn light" data-act="retry-page">Try again</button>')}</div>`;
    return;
  }
  pg.el.innerHTML = topbar('') + `<div style="padding-top:80px">${emptyHtml('album', 'Something went wrong', msg, '<button class="btn light" data-act="retry-page">Try again</button>')}</div>`;
}
function renderPage(pg, keepScroll) {
  if (!pg) return;
  const y = pg.el.scrollTop;
  pg.ctxs.forEach(id => CTX.delete(id)); pg.ctxs = [];
  pg.cleanup.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); pg.cleanup = [];
  pg.dirty = false;
  try {
    (VIEWS[pg.view] || VIEWS.missing)(pg);
  } catch (err) {
    console.error('[Axdio] view render error:', pg.view, err);
    window.AX._lastViewError = { view: pg.view, message: String((err && err.message) || err), at: Date.now() };
    renderPageError(pg, err);
  }
  try { socialBadges(); } catch (e) { /* ignore */ }
  if (keepScroll) pg.el.scrollTop = y;
  requestAnimationFrame(() => measurePage(pg));
}
function measurePage(pg) {
  const act = pg.el.querySelector('.actions'), hero = pg.el.querySelector('.hero-title, .art-name, .prof-hero h1');
  pg.stickAt = act ? act.offsetTop + act.offsetHeight - 60 : 1e9;
  pg.heroEnd = hero ? hero.offsetTop + hero.offsetHeight : 260;
  onPageScroll(pg);
}
function onPageScroll(pg) {
  const y = pg.el.scrollTop;
  const p = clamp((y - pg.heroEnd * .55) / (pg.heroEnd * .4), 0, 1);
  pg.el.style.setProperty('--p', p.toFixed(3));
  pg.el.style.setProperty('--q', clamp(y / pg.heroEnd, 0, 1).toFixed(3));
  if (y < 600) pg.el.style.setProperty('--scroll', y.toFixed(0));
  pg.el.classList.toggle('stuck', y > pg.stickAt);
}
function pageCtx(pg, type, ref, name, ids, recent) {
  const ctx = regCtx(makeCtx(type, ref, name, ids, recent));
  pg.ctxs.push(ctx.rid);
  return ctx;
}
function showPage(pg, anim) {
  if (!pg) return;
  if (pg._hideTimer) { clearTimeout(pg._hideTimer); pg._hideTimer = 0; }
  const app = byId('app');
  if (app && !pg.el.isConnected) app.appendChild(pg.el);
  clearPageAnim(pg);
  pg.el.hidden = false;
  pg.el.style.display = ''; pg.el.style.opacity = ''; pg.el.style.visibility = ''; pg.el.style.pointerEvents = ''; pg.el.style.transform = '';
  document.body.classList.toggle('in-chat', pg.view === 'thread' && pg.el.classList.contains('chat'));
  // On iOS Safari/standalone PWA, skipping keyframe opacity fades on hidden->visible absolute pages avoids
  // WebKit compositing bugs where a switched tab can stay blank until forced reflow.
  const useAnim = anim && !REDUCED.matches && !(IOS && anim === 'fade');
  if (useAnim) {
    void pg.el.offsetWidth;
    pg.el.classList.add(anim);
    const done = () => { pg.el.removeEventListener('animationend', done); if (pg._animTimer) { clearTimeout(pg._animTimer); pg._animTimer = 0; } pg.el.classList.remove(anim); };
    pg.el.addEventListener('animationend', done, { once: true });
    pg._animTimer = setTimeout(done, 380);
  }
  if (pg.dirty || !pg.el.childElementCount) renderPage(pg);
  pg.el.scrollTop = pg.scroll;
  onPageScroll(pg);
  if (IOS) void pg.el.offsetHeight;
  resetViewportScroll();
  pg._shownOnce = true;
  // Runs synchronously inside the tap that opened the page, so iOS still allows focus() to raise the keyboard.
  if (pg.afterShow) { const f = pg.afterShow; pg.afterShow = null; try { f(); } catch (e) { /* ignore */ } resetViewportScroll(); }
}
function hidePage(pg) {
  if (!pg) return;
  if (pg._hideTimer) { clearTimeout(pg._hideTimer); pg._hideTimer = 0; }
  clearPageAnim(pg);
  blurInside(pg.el);
  pg.scroll = pg.el.scrollTop;
  pg.el.hidden = true;
}
function destroyPage(pg, anim) {
  if (!pg) return;
  if (pg._hideTimer) { clearTimeout(pg._hideTimer); pg._hideTimer = 0; }
  if (pg._animTimer) { clearTimeout(pg._animTimer); pg._animTimer = 0; }
  blurInside(pg.el);
  pg.ctxs.forEach(id => CTX.delete(id)); pg.cleanup.forEach(f => f());
  if (anim && !REDUCED.matches) {
    pg.el.classList.remove('enter', 'fade'); pg.el.classList.add('leave');
    const rm = () => { pg.el.removeEventListener('animationend', rm); pg.el.remove(); };
    pg.el.addEventListener('animationend', rm, { once: true });
    setTimeout(rm, 260);
  } else pg.el.remove();
}
function pushPage(view, params = {}) {
  const tab = T.tab, stack = T.stacks[tab], prev = stack[stack.length - 1];
  const from = document.activeElement;
  if (prev) { prev.scroll = prev.el.scrollTop; blurInside(prev.el); }
  const pg = mkPage(view, params, tab);
  stack.push(pg);
  // Find focuses its <input> synchronously on open: use a fade instead of a horizontal translateX(28%) slide so
  // iOS WebKit never scrolls #app horizontally to keep the translated input in view.
  const anim = view === 'find' ? 'fade' : 'enter';
  showPage(pg, anim);
  kbEnter(pg, from);
  if (window.AX.Plugins) window.AX.Plugins.route({ view, params, tab });
  if (prev) {
    if (prev._hideTimer) clearTimeout(prev._hideTimer);
    if (REDUCED.matches) { if (prev !== curPage() && !prev.el.hidden && stack.includes(prev)) hidePage(prev); }
    else prev._hideTimer = setTimeout(() => { prev._hideTimer = 0; if (prev !== curPage() && !prev.el.hidden && stack.includes(prev)) hidePage(prev); }, 340);
  }
  const entry = { kind: 'page', tab, pg, close: i => { if (T.stacks[tab].includes(pg)) popPage(tab, i === 0, pg); } };
  pg._entry = entry;
  H.push(entry);
  return pg;
}
function popPage(tab, anim = true, targetPg = null) {
  const stack = T.stacks[tab];
  if (stack.length <= 1) return;
  let pg;
  if (targetPg) {
    const idx = stack.lastIndexOf(targetPg);
    if (idx <= 0) return;
    pg = stack.splice(idx, 1)[0];
  } else {
    pg = stack.pop();
  }
  const top = stack[stack.length - 1];
  if (tab === T.tab) { showPage(top); destroyPage(pg, anim); kbLeave(pg, top); } else destroyPage(pg, false);
}
function updateNavTabs(tab) {
  $$('.nav-tab').forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}
function showTab(tab) {
  if (!T.stacks[tab]) return;
  const same = tab === T.tab && curPage();
  if (!same) {
    const cur = curPage();
    if (cur) hidePage(cur);
    T.tab = tab;
  }
  updateNavTabs(tab);
  if (!isTypingEl(document.activeElement)) document.body.classList.remove('kb');
  try {
    if (!T.stacks[tab].length) T.stacks[tab].push(mkPage(tab, {}, tab));
    const target = curPage();
    syncVisiblePages(target);
    if (!same || target.el.hidden || !target.el.isConnected || !target.el.childElementCount) {
      showPage(target, same || IOS ? null : 'fade');
    } else {
      resetViewportScroll();
    }
  } finally {
    updateNavTabs(T.tab);
  }
}
function switchTab(tab) {
  haptic();
  if (tab === T.tab) {
    const st = T.stacks[tab];
    const n = H.pagesOnTop(tab);
    if (n) { H.pop(n); syncVisiblePages(curPage()); updateNavTabs(tab); return; }
    // Pages of this tab that history no longer holds (opened before switching tabs and back): close them all the same.
    if (st.length > 1) { while (st.length > 1) popPage(tab, st.length === 2); syncVisiblePages(curPage()); resetViewportScroll(true); updateNavTabs(tab); return; }
    const pg = curPage();
    syncVisiblePages(pg);
    if (!pg || pg.el.hidden || !pg.el.isConnected || !pg.el.childElementCount) showTab(tab);
    else if (pg.el.scrollTop > 0) pg.el.scrollTo({ top: 0, behavior: smooth() });
    else if (tab === 'search') openPage('find');
    return;
  }
  const top = H.top();
  if (top && top.kind === 'tab') {
    if (top.back === tab) {
      H.closeEntry(top);
      if (T.tab !== tab) showTab(tab);
    } else {
      showTab(tab);
    }
    return;
  }
  const back = T.tab;
  showTab(tab);
  H.push({ kind: 'tab', back, close: () => showTab(back) });
}
function goBack() {
  if (H.pending.length || H.st.length) { H.pop(1); return; }
  if (T.stacks[T.tab].length > 1) popPage(T.tab);
  else if (T.tab !== 'home') showTab('home');
}
function openPage(view, params) {
  if (view === 'album' || view === 'artist') {
    const obj = view === 'album' ? L.albums[params.id] : L.artists[params.id];
    if (!obj) return;
    if (obj.pod) return view === 'album' ? openPage('podcast', { id: obj.pod }) : openPage('podcasts');
    params = { key: obj.key };
    if (!obj.ext) touchRecent(view + ':' + obj.key);
  }
  if (view === 'playlist') touchRecent('playlist:' + params.name);
  if (view === 'cpl') touchRecent('cpl:' + params.id);
  if (view === 'spl') touchRecent('spl:' + params.id);
  if (view === 'mix') touchRecent('mix:' + params.id);
  if (view === 'liked') touchRecent('liked');
  if (view === 'radio') touchRecent('radio');
  if (view === 'books') touchRecent('books');
  if (view === 'podcasts') touchRecent('podcasts');
  if (view === 'podcast') touchRecent('pod:' + params.id);
  if (['genre', 'decade', 'folder'].includes(view)) touchRecent(view + ':' + (params.id || ''));
  haptic(5);
  return pushPage(view, params);
}
function openItem(k, id) {
  switch (k) {
    case 'album': return openPage('album', { id: +id });
    case 'artist': return openPage('artist', { id: +id });
    case 'playlist': return openPage('playlist', { name: id });
    case 'cpl': return openPage('cpl', { id });
    case 'spl': return openPage('spl', { id });
    case 'plf': return openPage('plf', { id });
    case 'mix': return openPage('mix', { id });
    case 'liked': return openPage('liked');
    case 'downloads': return openPage('downloads');
    case 'radio': return openPage('radio');
    case 'books': return openPage('books');
    case 'podcasts': return openPage('podcasts');
    case 'pod': return openPage('podcast', { id });
    case 'station': Radio.play(id); return null;
    case 'list': return openPage('list', { kind: id });
    case 'genre': case 'decade': case 'folder': return openPage(k, { id: id || '' });
    case 'track': {
      const t = L.tracks[+id];
      if (t) {
        const pg = curPage();
        if (pg && pg.view === 'find') playSearchTrack(t.id);
        else playTrackAlone(t.id);
      }
      return null;
    }
    default: return null;
  }
}
// Re-render pages whose data changed. Visible pages refresh now only when `now` is set.
function markDirty(views, nowVisible) {
  const cur = curPage();
  for (const tab of Object.keys(T.stacks)) for (const pg of T.stacks[tab]) {
    if (!views.includes(pg.view)) continue;
    if (pg === cur && nowVisible) renderPage(pg, true); else if (pg !== cur) pg.dirty = true;
  }
}
function refreshAll() {
  for (const tab of Object.keys(T.stacks)) for (const pg of T.stacks[tab]) { if (pg === curPage()) renderPage(pg, true); else pg.dirty = true; }
  trackChanged();
}

/* ======================================================================
   9. Views
   ====================================================================== */
const avatarBtn = () => `<button data-act="nav" data-view="profile" aria-label="Profile">${avatarHtml()}</button>`;
const topbar = (title, ctx) => `<div class="topbar"><button class="tb-btn" data-act="back" aria-label="Back">${ic('back')}</button><div class="tb-title">${esc(title)}</div>${ctx ? `<button class="tb-play" data-act="play-ctx" data-pc="${ctx.rid}" aria-label="Play">${ic(ctxPlaying(ctx) && !audio.paused ? 'pause' : 'play')}</button>` : ''}</div>`;
const playBtn = ctx => `<button class="btn-play" data-act="play-ctx" data-pc="${ctx.rid}" aria-label="Play">${ic(ctxPlaying(ctx) && !audio.paused ? 'pause' : 'play')}</button>`;
const shuffleBtn = () => `<button class="ib${P.shuffle ? ' on' : ''}" data-act="shuffle" data-shuf aria-label="Shuffle">${ic('shuffle')}</button>`;
const dlBtn = ctx => `<button class="ib dl-btn" data-act="dl-ctx" data-dlc="${ctx.rid}" aria-label="Download"></button>`;
function paint(pg, rel) {
  if (!S.dynColor || !rel) return;
  dominant(coverUrl(rel, 96)).then(c => { if (c) pg.el.style.setProperty('--c', tone(c, .3, .25)); });
}
function afterRender(pg) { $$('[data-dlc]', pg.el).forEach(updateDlButton); }

const attrs = it => `data-act="open" data-k="${it.k}" data-id="${esc(it.id)}"${it.ck ? ` data-ck="${esc(it.ck)}"` : ''}${it.u ? ` data-u="${esc(it.u)}"` : ''}`;
const cardHtml = it => `<div class="card${it.circle ? ' circle' : ''}${P.ctx && it.ck === P.ctx.recent ? ' ctx-playing' : ''}" ${attrs(it)}><div class="card-img">${it.cover}${it.pct != null ? `<div class="card-bar"><i style="width:${Math.max(2, Math.round(it.pct * 100))}%"></i></div>` : ''}</div><div class="card-t ell">${esc(it.title)}</div><div class="card-s clamp2">${esc(it.sub)}</div></div>`;
const rowHtml = (it, big) => `<div class="row${big ? ' big' : ''}${it.circle ? ' circle' : ''}" ${attrs(it)}><div class="row-art">${it.cover}</div><div class="meta"><div class="t">${esc(it.title)}</div><div class="s">${it.pinned ? `<span class="pinned">${ic('pin')}</span>` : ''}<span>${esc(it.sub)}</span></div></div></div>`;
const quickHtml = it => `<div class="qt" ${attrs(it)}><div class="qt-art">${it.cover}</div><div class="qt-t clamp2">${esc(it.title)}</div>${EQB}</div>`;
function shelf(title, items, opts = {}) {
  if (!items.length) return '';
  return `<div class="sec-h"><div>${opts.kicker ? `<div class="kicker">${esc(opts.kicker)}</div>` : ''}<h2>${esc(title)}</h2></div>${opts.more ? `<button class="more" ${opts.more}>Show all</button>` : ''}</div><div class="shelf${opts.big ? ' big' : ''}" tabindex="0">${items.map(cardHtml).join('')}</div>`;
}
function trackRow(t, i, o = {}) {
  const liked = isLiked(t);
  const off = !navigator.onLine && !Off.set.has(t.rel);
  const lead = o.num ? `<div class="num"><span class="num-n">${i + 1}</span>${EQB}</div>` : o.noArt ? '' : `<div class="row-art">${img(coverUrl(t.rel, 96))}${EQB}</div>`;
  const tail = o.tail != null ? o.tail : t.ext ? srcRowTail(t)
    : `<button class="row-act${liked ? ' liked' : ''}" data-act="like" data-t="${t.id}" aria-label="${liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${ic(liked ? 'heart-f' : 'heart', 'md')}</button><button class="row-act" data-act="more" data-t="${t.id}" aria-label="More options for ${esc(t.title)}">${ic('more-v', 'md')}</button>`;
  return `<div class="trk${P.cur === t.id ? ' playing' : ''}${off ? ' off' : ''}${Hidden.has(t.id) ? ' hid' : ''}" data-t="${t.id}" data-i="${i}">${o.drag ? `<div class="drag-h" data-drag aria-label="Reorder">${ic('drag')}</div>` : ''}${lead}<div class="meta"><div class="t">${esc(t.title)}</div><div class="s">${t.ext && !Src.isLent(t.ext) && featOn('ext_badge') ? '<span class="src-badge">External</span>' : ''}${Hidden.has(t.id) ? '<span class="src-badge">Hidden</span>' : ''}<span class="dl-slot" data-dl="${t.id}">${dlBadge(t.rel)}</span><span>${esc(o.sub != null ? o.sub : t.artist)}</span></div></div>${tail}</div>`;
}
function srcRowTail(t) {
  const lk = Src.liked(t);
  const more = `<button class="row-act${lk ? ' liked' : ''}" data-act="like" data-t="${t.id}" aria-label="${lk ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${ic(lk ? 'heart-f' : 'heart', 'md')}</button>` + `<button class="row-act" data-act="more" data-t="${t.id}" aria-label="More options for ${esc(t.title)}">${ic('more-v', 'md')}</button>`;
  if (!Src.canGet(t.ext)) return more;
  if (Src.wasAsked(t.item)) return `<span class="row-act liked" aria-label="Asked for">${ic('check-c', 'md')}</span>` + more;
  return `<button class="row-get" data-act="src-get" data-t="${t.id}">Get</button>` + more;
}
function trackList(ctx, o = {}) { return `<div class="rows" data-ctx="${ctx.rid}">${ctx.ids.slice(0, o.limit || ctx.ids.length).filter(id => L.tracks[id]).map((id, i) => trackRow(L.tracks[id], i, o)).join('')}</div>`; }
// Long lists render in chunks as you scroll; disposal is tied to the page.
function chunked(pg, container, n, render, step = 50) {
  const dispose = chunkRender(pg.el, container, n, render, step);
  pg.cleanup.push(dispose);
  return dispose;
}

VIEWS.party = pg => {
  pg.el.innerHTML = topbar('Listening party') + '<div class="party-page"><div></div></div>';
  if (window.AX.Party) window.AX.Party.render(pg.el.querySelector('.party-page > div'));
};
// A page a plugin adds (/x/<plugin>/<page>). Plugins set up after the player boots, so it can show before they have.
VIEWS.plugin = pg => {
  const PX = window.AX.Plugins, p = pg.params;
  pg.el.innerHTML = topbar('') + '<div class="px-view"></div>';
  const box = pg.el.querySelector('.px-view');
  const r = PX && PX.renderPage(box, p.plugin, p.page, p.query);
  if (r) { pg.el.querySelector('.tb-title').textContent = r.title; pg.cleanup.push(r.cleanup); return; }
  const known = PX && (PX.info().plugins || {})[p.plugin];
  if (known && !PX.ready) box.innerHTML = '<div class="px-wait"><span class="px-spin"></span></div>';
  else VIEWS.missing(pg);
};
VIEWS.missing = pg => { pg.el.innerHTML = topbar('') + `<div style="padding-top:80px">${emptyHtml('album', "This isn't available", 'It may have been removed from the library.', '<button class="btn light" data-act="back">Go back</button>')}</div>`; };

function skeletonShelves() {
  const card = '<div><div class="sk" style="aspect-ratio:1"></div><div class="sk" style="height:12px;margin-top:10px;width:80%"></div></div>';
  const sec = `<div class="sec-h"><div class="sk" style="height:22px;width:55%"></div></div><div class="shelf">${card.repeat(4)}</div>`;
  return `<div class="quick">${'<div class="sk" style="height:56px"></div>'.repeat(6)}</div>${sec}${sec}`;
}

// Get the app, at the top of Home (until it's closed, for a month): the Android app, or on an iPhone, how to put the
// player on the Home Screen.
const APP_BANNER = 'axdio_app_banner';
function appBanner() {
  const o = appOffer();
  if (!o || o.kind === 'windows' || Date.now() - (+LS.raw(APP_BANNER) || 0) < 30 * 864e5) return '';
  const close = `<button class="ab-x" data-act="app-banner-close" aria-label="Close">${ic('close')}</button>`;
  if (o.kind === 'ios') return `<div class="app-banner">${close}<div class="ab-ic">${ic('add-sq')}</div><div class="ab-t"><b>Install ${esc(SITE.site_title || 'Axdio')}</b><small>Tap ${ic('share', 'sm')} Share, then <b>Add to Home Screen</b></small></div><button class="btn primary sm" data-act="install-app">How</button></div>`;
  return `<div class="app-banner">${close}<div class="ab-ic">${ic('dl')}</div><div class="ab-t"><b>${esc(o.name)}</b><small>${o.kind === 'android' ? 'Keeps playing in the background, with downloads and lock-screen controls' : 'Open it like any other app'}</small></div><button class="btn primary sm" data-act="install-app">${o.kind === 'android' ? 'Get' : 'Install'}</button></div>`;
}
function onAppOffer() { markDirty(['home', 'settings'], true); }
// How to add the player to the Home Screen on an iPhone or iPad (from the banner, Settings, or once by itself).
function iosGuideSheet() {
  iosGuideSeen();
  openSheet(`<div class="sheet-title">Add ${esc(SITE.site_title || 'Axdio')} to your Home Screen</div><div class="sheet-body">${iosGuideHtml()}`
    + `<div class="ig-btns"><button class="btn primary" data-sa="ok">Got it</button></div></div>`, { ok: (b, close) => close() }, { tall: false });
}
// The first time Home is open on an iPhone that hasn't added the player, the guide comes up by itself (once).
function iosGuideOnce() {
  if (!iosGuideDue()) return;
  setTimeout(() => {
    if (!iosGuideDue() || byId('layers').children.length || document.body.classList.contains('fp-open') || !curPage() || curPage().view !== 'home') return;
    iosGuideSheet();
  }, 2500);
}

VIEWS.home = pg => {
  const hr = new Date().getHours();
  const greet = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  let h = `<header class="root-h home-h">${avatarBtn()}<h1 class="greet">${greet}</h1><button class="hb" data-act="switch-profile" aria-label="Switch profile">${ic('people')}</button>${chatBtn()}${chatOn() ? '' : `<button class="hb" data-act="nav" data-view="recent" aria-label="Recently played">${ic('history')}</button>`}<button class="hb" data-act="nav" data-view="settings" aria-label="Settings">${ic('gear')}</button></header>`;
  if (!L.ready) { pg.el.innerHTML = h + skeletonShelves(); return; }
  const rand = rng(dayKey() + U.username + Profiles.activeId);
  const trec = Taste.rec;
  if (Taste.has() && !trec && !Taste._busy) Taste.loadRecs();
  // Quick picks: pinned + recently used, topped up with taste-matched music (local + external) before daily randoms.
  const seen = new Set(), quick = [];
  const addQ = it => { if (it && !seen.has(it.ck) && quick.length < 8) { seen.add(it.ck); quick.push(it); } };
  if (window.AX.likedCount()) addQ(itLiked());
  RECENTS.forEach(r => addQ(itFromKey(r.k)));
  U.history.forEach(hh => { const t = L.byRel.get(hh.rel_path); if (t) addQ(itAlbum(albumOf(t))); });
  if (trec) {
    Src.blend(trec.libAlbums.map(itAlbum), trec.extAlbums.map(itAlbum)).slice(0, 8).forEach(addQ);
    trec.libArtists.slice(0, 4).forEach(ar => addQ(itArtist(ar)));
    trec.extArtists.slice(0, 4).forEach(ar => addQ(itArtist(ar)));
  }
  const ex = window.AX.Explore ? window.AX.Explore.get() : null;   // new and random music from outside, when there's little of your own
  if (ex) ex.shelves.forEach(sh => sh.items.slice(0, 2).forEach(addQ));
  if (quick.length < 8) {
    const bigAlbums = L.albums.filter(a => a.type === 'Album' && !a.book && !a.ext);
    shuffled(bigAlbums.length > 8 ? bigAlbums : L.albums.filter(a => a.trackIds.length && !a.ext), rand).slice(0, 12).forEach(a => addQ(itAlbum(a)));
  }
  h += appBanner();
  iosGuideOnce();
  h += `<div class="quick">${quick.slice(0, quick.length >= 6 ? (quick.length >= 8 ? 8 : 6) : quick.length).map(quickHtml).join('')}</div>`;
  if (window.AX.Vibe) h += `<div style="padding:2px 16px 0">${window.AX.Vibe.homeBar()}</div>`;
  if (!Taste.has() && U.history.length < 3) {
    h += `<div class="taste-banner"><div class="flex1"><b>Personalize your music</b><small>Pick your favorite genres &amp; artists to auto-populate music you love.</small></div><button class="btn primary sm" data-act="edit-taste">Pick taste</button></div>`;
  }
  // On the phone the cards are a row that scrolls sideways, so it can be focused and scrolled from the keyboard.
  if (window.AX.homeCards) h += `<div class="hc-wrap">${window.AX.homeCards().replace('<div class="hcards">', '<div class="hcards" tabindex="0" role="region" aria-label="Highlights">')}</div>`;
  h += friendsShelf();
  if (ex) {
    if (ex.songIds.length) {
      const ctx = pageCtx(pg, 'list', 'explore-songs', 'Songs to try', ex.songIds);
      h += `<div class="sec-h"><div><div class="kicker">New and at random</div><h2>Songs to try</h2></div></div>${trackList(ctx, { limit: 6 })}`;
    }
    for (const sh of ex.shelves) h += shelf(sh.title, sh.items, { kicker: sh.kicker });
  }

  const jump = RECENTS.map(r => itFromKey(r.k)).filter(it => it && !quick.slice(0, 8).some(q => q.ck === it.ck)).slice(0, 12);
  if (jump.length >= 3) h += shelf('Jump back in', jump);
  h += shelf('Continue listening', Book.inProgress().slice(0, 14).map(itBook), { more: 'data-act="open" data-k="books"' });
  const mixes = buildMixes();
  h += shelf(U.name ? U.name : 'Made for you', mixes.map(itMix), { kicker: U.name ? 'Made for' : '', big: true, more: 'data-act="open" data-k="list" data-id="mixes"' });
  // Taste-driven song picks (blending library + external music)
  if (trec && (trec.libTrackIds.length || trec.extTrackIds.length)) {
    const pickIds = [];
    const maxN = Math.max(trec.libTrackIds.length, trec.extTrackIds.length);
    for (let i = 0; i < maxN && pickIds.length < 6; i++) {
      if (i < trec.libTrackIds.length) pickIds.push(trec.libTrackIds[i]);
      if (i < trec.extTrackIds.length && pickIds.length < 6) pickIds.push(trec.extTrackIds[i]);
    }
    if (pickIds.length) {
      const ctx = pageCtx(pg, 'list', 'taste-picks', 'Picked for your taste', uniq(pickIds));
      h += `<div class="sec-h"><div><div class="kicker">Based on your music taste</div><h2>Songs picked for you</h2></div><button class="more" data-act="edit-taste">Edit taste</button></div>${trackList(ctx)}`;
    }
  }
  if (trec) {
    if (trec.libAlbums.length || trec.extAlbums.length) {
      const tasteAlbs = Src.blend(trec.libAlbums.map(itAlbum), trec.extAlbums.map(itAlbum)).slice(0, 14);
      if (tasteAlbs.length) h += shelf('Picked for your taste', tasteAlbs, { kicker: 'Because of what you like', more: 'data-act="edit-taste"' });
    }
    for (const sh of (trec.extShelves || []).slice(0, 2)) {
      h += shelf(sh.title, sh.albums.slice(0, 14).map(itAlbum), { kicker: sh.kicker });
    }
    for (const [g, als] of Object.entries(trec.byGenre || {}).slice(0, 2)) {
      if (als.length) h += shelf(`Best of ${g}`, als.slice(0, 12).map(itAlbum), { kicker: 'From your favorite genres' });
    }
  }
  if (Pod.on() && Pod.list.length) h += shelf('Your podcasts', Pod.list.slice(0, 14).map(itPodcast), { more: 'data-act="open" data-k="podcasts"' });
  if (Radio.on()) h += shelf('Radio', Radio.list.slice(0, 14).map(itStation), { more: 'data-act="open" data-k="radio"' });
  const tops = topArtists(12);
  if (tops.length >= 3) h += shelf('Your top artists', tops.map(itArtist));
  else if (trec && (trec.libArtists.length || trec.extArtists.length)) {
    h += shelf('Artists for you', Src.blend(trec.libArtists.map(itArtist), trec.extArtists.map(itArtist)).slice(0, 14), { kicker: 'Matches your music taste', more: 'data-act="edit-taste"' });
  } else h += shelf('Artists to explore', shuffled(L.artists.filter(a => a.trackIds.length >= 5), rand).slice(0, 12).map(itArtist), { more: 'data-act="open" data-k="list" data-id="artists"' });
  const anchor = tops[0] || (trec && trec.libArtists[0]) || pick(L.artists.filter(a => a.rel.size), rand);
  if (anchor) {
    const rel = relatedArtists(anchor, 12);
    const albs = uniq(rel.flatMap(r => r.albumIds.slice(0, 2))).map(id => itAlbum(L.albums[id]));
    const ext = Src.recFor(L.tracks[popular(anchor, 1)[0]]);
    if (albs.length + ext.length >= 3) h += shelf(`More like ${anchor.name}`, Src.blend(shuffled(albs, rand), ext), { kicker: tops[0] || (trec && trec.libArtists[0]) ? 'Because you like' : 'Artists you might like' });
  }
  h += shelf('Recently added', L.newestAlbums.slice(0, 14).map(id => itAlbum(L.albums[id])), { more: 'data-act="open" data-k="list" data-id="recent-albums"' });
  const followed = U.follows.map(k => L.artistByKey.get(k)).filter(a => a && a.trackIds.length);
  if (followed.length) h += shelf('New from artists you follow', uniq(followed.flatMap(a => a.albumIds.slice(0, 2))).sort((a, b) => L.albums[b].mtime - L.albums[a].mtime).slice(0, 12).map(id => itAlbum(L.albums[id])));
  const playedAlbums = new Set(U.history.map(x => { const t = L.byRel.get(x.rel_path); return t ? t.albumId : -1; }));
  const unplayed = L.albums.filter(a => a.trackIds.length >= 5 && !playedAlbums.has(a.id));
  h += shelf('Something different', Src.blend(shuffled(unplayed.length > 12 ? unplayed : L.albums.filter(a => a.trackIds.length), rand).slice(0, 12).map(itAlbum), Src.recFor(Src.seedDifferent())), { kicker: 'Picked for today' });
  h += shelf('Fresh singles', L.newestAlbums.map(id => L.albums[id]).filter(a => a.type === 'Single' || a.type === 'EP').slice(0, 14).map(itAlbum), { more: 'data-act="open" data-k="list" data-id="singles"' });
  if (U.token) h += `<div class="stats-foot"><div class="flex1"><b>Your library</b><div class="muted">${count(L.tracks.length, 'song')} • ${count(L.azArtists.length, 'artist')} • ${count(L.albums.length, 'release')}</div></div><button class="btn primary" data-act="shuffle-all">${ic('shuffle', 'md')}Shuffle</button></div>`;
  pg.el.innerHTML = h;
};

VIEWS.recent = pg => {
  const ids = U.history.map(x => L.byRel.get(x.rel_path)).filter(Boolean).map(t => t.id).slice(0, 300);
  const ctx = pageCtx(pg, 'list', 'history', 'Recently played', ids);
  let h = topbar('Recently played') + `<div class="hero" style="padding-bottom:6px"><h1 class="hero-title">Recently played</h1><div class="hero-sub">${U.token ? 'Synced across your devices' : 'On this device'}</div></div>`;
  if (!ids.length) { pg.el.innerHTML = h + emptyHtml('history', 'Nothing here yet', 'Songs you play will show up here.'); return; }
  const today = new Date().toDateString(), yest = new Date(now() - 864e5).toDateString();
  let last = '', rows = '';
  U.history.forEach(x => {
    const t = L.byRel.get(x.rel_path); if (!t) return;
    const i = ids.indexOf(t.id); if (i < 0) return;
    const d = x.last_played ? new Date(x.last_played) : null;
    const label = !d || isNaN(d) ? 'Earlier' : d.toDateString() === today ? 'Today' : d.toDateString() === yest ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (label !== last) { rows += `<div class="q-sec" style="padding-top:22px">${esc(label)}</div>`; last = label; }
    rows += trackRow(t, i, { sub: `${t.artist}${x.count > 1 ? ` • ${count(x.count, 'play')}` : ''}` });
  });
  pg.el.innerHTML = h + `<div class="rows" data-ctx="${ctx.rid}">${rows}</div>`;
};

const BROWSE = [
  ['Liked Songs', '#8d67ab', 'data-act="open" data-k="liked"', 'heart-f'],
  ['Recently added', '#e8115b', 'data-act="open" data-k="list" data-id="recent-albums"', 'new'],
  ['Made for you', '#1e3264', 'data-act="open" data-k="list" data-id="mixes"', 'spark'],
  ['Discover Weekly', '#477d95', 'data-act="open" data-k="mix" data-id="discover"', 'radio'],
  ['Singles & EPs', '#148a08', 'data-act="open" data-k="list" data-id="singles"', 'note'],
  ['Compilations & DJ mixes', '#ba5d07', 'data-act="open" data-k="list" data-id="comps"', 'album'],
  ['All artists', '#509bf5', 'data-act="open" data-k="list" data-id="artists"', 'person'],
  ['All albums', '#af2896', 'data-act="open" data-k="list" data-id="albums"', 'album'],
  ['Genres', '#0d73ec', 'data-act="open" data-k="list" data-id="genres"', 'genre', () => Browse.genres().length > 0],
  ['Decades', '#e13300', 'data-act="open" data-k="list" data-id="decades"', 'calendar', () => Browse.decades().length > 0],
  ['Folders', '#006450', 'data-act="open" data-k="folder" data-id=""', 'folder', () => Browse.hasFolders()],
  ['Downloaded', '#27856a', 'data-act="open" data-k="downloads"', 'dl-f'],
  ['Radio', '#b4521f', 'data-act="open" data-k="radio"', 'radio', () => Radio.on()],
  ['Audiobooks', '#5a6b3a', 'data-act="open" data-k="books"', 'book', () => Book.albums().length > 0],
  ['Podcasts', '#6b4f9a', 'data-act="open" data-k="podcasts"', 'podcast', () => Pod.on()],
  ['Shuffle everything', '#e91429', 'data-act="shuffle-all"', 'shuffle'],
];
VIEWS.search = pg => {
  const safe = (fn, fallback) => { try { return fn(); } catch (e) { console.error('[Axdio] search browse error:', e); return fallback; } };
  let h = `<header class="root-h">${avatarBtn()}<h1>Search</h1></header><div class="search-box" data-act="nav" data-view="find" role="search">${ic('search')}<span>What do you want to listen to?</span></div>`;
  if (!L.ready) { pg.el.innerHTML = h + skeletonShelves(); return; }
  const tile = ([label, color, act, icon]) => `<div class="tile" style="background:${color}" ${act}><span>${esc(label)}</span><div class="tile-ic">${ic(icon)}</div></div>`;
  h += `<div class="sec-h"><h2>Start browsing</h2></div><div class="browse">${BROWSE.slice(0, 4).map(tile).join('')}</div>`;
  const rand = rng(dayKey());
  const tops = safe(() => topArtists(8), []);
  const arts = (tops.length >= 4 ? tops : shuffled(L.artists.filter(a => a && a.trackIds && a.trackIds.length >= 8), rand)).slice(0, 8);
  const allGenres = safe(() => Browse.genres(), []);
  const gs = allGenres.slice(0, 6);
  if (gs.length >= 2) h += `<div class="sec-h"><h2>Your genres</h2>${allGenres.length > gs.length ? '<button class="more" data-act="open" data-k="list" data-id="genres">Show all</button>' : ''}</div><div class="browse">${gs.map(g => { const al = (g.albumIds || []).map(a => L.albums[a]).find(a => a && a.hc); return `<div class="tile" style="background:${PALETTE[[...String(g.key || '')].reduce((n, c) => n + c.charCodeAt(0), 0) % PALETTE.length]}" data-act="open" data-k="genre" data-id="${esc(g.key)}"><span>${esc(g.name)}</span>${al ? img(coverUrl(al.cover, 192)) : `<div class="tile-ic">${ic('genre')}</div>`}</div>`; }).join('')}</div>`;
  h += `<div class="sec-h"><h2>Browse all</h2></div><div class="browse">${BROWSE.slice(4).filter(b => !b[4] || safe(b[4], false)).map(tile).join('')}${arts.map((a, i) => `<div class="tile" style="background:${PALETTE[(i * 3 + 1) % PALETTE.length]}" data-act="open" data-k="artist" data-id="${a.id}"><span>${esc(a.name)}</span>${img(coverUrl(a.cover))}</div>`).join('')}</div>`;
  pg.el.innerHTML = h;
};

/* Active search page */
VIEWS.find = pg => {
  const st = pg.state || (pg.state = { q: '', f: 'top' });
  pg.el.innerHTML = `<div class="find-h"><label class="find-in">${ic('search', 'md')}<input type="search" enterkeyhint="search" placeholder="What do you want to listen to?" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search" value="${esc(st.q)}"><button class="clear" type="button" aria-label="Clear" ${st.q ? '' : 'hidden'}>${ic('close', 'md')}</button></label><button class="find-cancel" data-act="find-cancel">Cancel</button></div><div class="chips find-chips" ${st.q ? '' : 'hidden'}></div><div class="find-body"></div>`;
  const input = pg.el.querySelector('input'), clear = pg.el.querySelector('.clear'), chips = pg.el.querySelector('.find-chips'), body = pg.el.querySelector('.find-body');
  const focusInput = () => { try { input.focus({ preventScroll: true }); } catch (e) { try { input.focus(); } catch (e2) { /* ignore */ } } resetViewportScroll(); };
  const run = () => {
    st.q = input.value;
    clear.hidden = !st.q; chips.hidden = !st.q.trim();
    pg.ctxs.forEach(id => CTX.delete(id)); pg.ctxs = [];
    const q = st.q;
    const redraw = () => { if (st.q === q && body.isConnected) run(); };
    let res = searchAll(st.q);
    try { res = Src.merge(res, st.q, redraw); } catch (e) { console.error('[Axdio] source merge error:', e); }
    if (!res) { renderRecentSearches(body); return; }
    let ly = null;
    try { ly = LyrSearch.get(st.q, redraw); } catch (e) { /* ignore */ }
    if (st.f === 'lyrics' && !feat('lyrics')) st.f = 'top';
    chips.innerHTML = [['top', 'Top'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']].concat(feat('lyrics') ? [['lyrics', 'Lyrics']] : [])
      .map(([id, l]) => `<button class="chip${st.f === id ? ' on' : ''}" data-f="${id}">${l}</button>`).join('');
    body.innerHTML = (Src.pending(st.q) && res.top ? Src.searching() : res.top ? Src.hint(st.q, true) : '') + searchResults(pg, res, st.f, st.q, ly);
  };
  function renderRecentSearches(el) {
    const raw = Array.isArray(SEARCHES) ? SEARCHES : [];
    const items = raw.map(s => { try { return [s, searchItem(s)]; } catch (e) { return [s, null]; } }).filter(x => x[1]);
    if (!items.length) { el.innerHTML = emptyHtml('search', 'Play what you love', 'Search artists, songs, albums and playlists.'); return; }
    el.innerHTML = `<div class="recent-h"><h2>Recent searches</h2></div>${items.map(([s, it]) => `<div class="row${it.circle ? ' circle' : ''}" ${it.k === 'track' ? `data-act="open" data-k="track" data-id="${it.id}"` : attrs(it)}><div class="row-art">${it.cover}</div><div class="meta"><div class="t">${esc(it.title)}</div><div class="s"><span>${esc(it.sub)}</span></div></div><button class="row-act" data-act="forget-search" data-sk="${esc(s.k)}" data-skey="${esc(s.key)}" aria-label="Remove">${ic('close', 'md')}</button></div>`).join('')}<div class="sheet-foot"><button class="btn ghost" data-act="clear-searches">Clear recent searches</button></div>`;
  }
  input.addEventListener('input', debounce(run, 110));
  // The keyboard's Search key looks beyond the library: the sources are asked only then, not once per letter.
  const look = () => { Src.enter(input.value); run(); };
  pg.lookFurther = look;
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { look(); input.blur(); } });
  clear.addEventListener('click', e => { e.preventDefault(); input.value = ''; run(); focusInput(); });
  chips.addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { st.f = b.dataset.f; run(); pg.el.scrollTop = 0; } });
  body.addEventListener('touchstart', () => { if (document.activeElement === input) input.blur(); }, { passive: true });
  pg.rerunSearch = run;
  run();
  if (!st.q && !pg._shownOnce) { if (pg.el.hidden) pg.afterShow = focusInput; else focusInput(); }
};
// Songs found by their lyrics: a row each, with the line the words are on under the artist. Tapping one plays it.
function lyricHits(hits, q) {
  return hits.map(({ t, line }) => `<div class="row lyhit" data-act="open" data-k="track" data-id="${t.id}" aria-label="${esc(`${t.title} by ${t.artist}: ${line}`)}"><div class="row-art">${img(coverUrl(t.rel, 96))}</div><div class="meta"><div class="t">${esc(t.title)}</div><div class="s"><span>${esc(t.artist)}</span></div><div class="lyhit-line">${LyrSearch.line(line, q)}</div></div></div>`).join('');
}
const lyricNote = ly => (ly && ly.reading ? '<p class="lyhit-note">Axdio is still reading the lyrics of your songs, so more may turn up in a while.</p>' : '');
function searchResults(pg, res, f, q, ly) {
  const lyHits = ly ? ly.hits : [];
  const songsCtx = pageCtx(pg, 'search', q, `Search: ${q}`, res.songs);
  const artistIt = res.artists.map(id => L.artists[id]).filter(Boolean).map(itArtist);
  const albumIt = res.albums.map(id => L.albums[id]).filter(Boolean).map(itAlbum);
  const plIt = res.playlists.map(itSearchPl).filter(Boolean);
  const none = Src.pending(q) ? `<div class="src-searching"><div class="src-orb">${ic('search')}</div><h3>Searching for “${esc(q)}”</h3><p>Looking beyond your library…</p></div>`
    : Src.canLook(q) ? `<div class="src-none" data-act="src-look">${emptyHtml('search', `Nothing in your library for “${q}”`, 'Tap Search to look beyond your library.')}</div>`
    : `<div class="src-none">${emptyHtml('search', `No results for “${q}”`, 'Check the spelling, or try fewer or different keywords.')}</div>`;
  if (f === 'songs') return res.songs.length ? trackList(songsCtx) : none;
  if (f === 'artists') return artistIt.length ? artistIt.map(it => rowHtml(it)).join('') : none;
  if (f === 'albums') return albumIt.length ? albumIt.map(it => rowHtml(it, true)).join('') : none;
  if (f === 'playlists') return plIt.length ? plIt.map(it => rowHtml(it, true)).join('') : none;
  if (f === 'lyrics') return lyHits.length ? lyricHits(lyHits, q) + lyricNote(ly)
    : !LyrSearch.ok(q) ? emptyHtml('mic', 'Type a line you remember', 'A few words of the song are enough.')
    : !ly ? '<p class="lyhit-note">Looking through lyrics…</p>'
    : emptyHtml('mic', `No lyrics with “${q}”`, ly.reading ? 'Axdio is still reading the lyrics of your songs, so try again in a while.' : 'Only lyrics Axdio already has are searched: the songs’ own lyrics files, lyrics inside the files and lyrics shown in the player before.');
  if (!res.top) return lyHits.length ? '<div class="sec-h"><h2>Lyrics</h2></div>' + lyricHits(lyHits.slice(0, 8), q) + lyricNote(ly) : none;
  let h = '';
  const top = res.top;
  if (top.k === 'artist') { const ar = L.artists[top.id]; if (ar) h += `<div class="top-res circle" data-act="open" data-k="artist" data-id="${ar.id}"><div class="row-art">${img(coverUrl(ar.cover))}</div><div><div class="t">${esc(ar.name)}</div><div class="s">Artist${ar.ext ? '' : ' • ' + count(ar.trackIds.length, 'song')}</div></div></div>`; }
  else if (top.k === 'album') { const al = L.albums[top.id]; if (al) h += `<div class="top-res" data-act="open" data-k="album" data-id="${al.id}"><div class="row-art">${img(coverUrl(al.cover))}</div><div><div class="t">${esc(al.title)}</div><div class="s">${al.type} • ${esc(albumArtist(al))}</div></div></div>`; }
  else { const t = L.tracks[top.id]; if (t) h += `<div class="top-res" data-act="open" data-k="track" data-id="${t.id}"><div class="row-art">${img(coverUrl(t.rel, 192))}</div><div><div class="t">${esc(t.title)}</div><div class="s">Song • ${esc(t.artist)}</div></div></div>`; }
  if (res.songs.length) h += `<div class="sec-h"><h2>Songs</h2>${res.songs.length > 5 ? '<button class="more" data-act="find-filter" data-f="songs">Show all</button>' : ''}</div>` + trackList(songsCtx, { limit: 5 });
  const shown = new Set(res.songs.slice(0, 5)), lyMore = lyHits.filter(x => !shown.has(x.t.id));
  if (lyMore.length) h += `<div class="sec-h"><h2>Lyrics</h2>${lyMore.length > 3 ? '<button class="more" data-act="find-filter" data-f="lyrics">Show all</button>' : ''}</div>` + lyricHits(lyMore.slice(0, 3), q);
  if (artistIt.length) h += `<div class="sec-h"><h2>Artists</h2>${artistIt.length > 4 ? '<button class="more" data-act="find-filter" data-f="artists">Show all</button>' : ''}</div>` + artistIt.slice(0, 4).map(it => rowHtml(it)).join('');
  if (albumIt.length) h += `<div class="sec-h"><h2>Albums</h2>${albumIt.length > 4 ? '<button class="more" data-act="find-filter" data-f="albums">Show all</button>' : ''}</div>` + albumIt.slice(0, 4).map(it => rowHtml(it, true)).join('');
  if (plIt.length) h += `<div class="sec-h"><h2>Playlists</h2></div>` + plIt.slice(0, 4).map(it => rowHtml(it, true)).join('');
  return h;
}

// What the sources turned on have for a search, under the library's results (or instead of "No results").
function srcFind(pg, body, st) {
  const q = st.q.trim(), f = st.f;
  if (!Src.on() || q.length < 2 || f === 'playlists') return;
  const box = document.createElement('div');
  box.className = 'src-res';
  body.appendChild(box);
  setTimeout(() => {
    if (!box.isConnected || st.q.trim() !== q) return;
    box.innerHTML = `<div class="src-wait"><span class="spin-sm"></span>Looking on ${esc(Src.list.map(x => x.name).join(' and '))}…</div>`;
    Src.search(q).then(r => {
      if (!box.isConnected || !r) return;
      const h = r.sources.map(s => srcSection(pg, s, f, q)).join('');
      box.innerHTML = h;
      if (h.includes('data-src-found')) { const n = body.querySelector('.src-none'); if (n) n.remove(); }
      Src.warm(r.sources.flatMap(s => s.songs).slice(0, 3));
    }).catch(err => { if (box.isConnected) box.innerHTML = `<p class="src-err">${esc(err.message)}</p>`; });
  }, 350);
}
function srcSection(pg, s, f, q) {
  if (s.error) return `<p class="src-err">${esc(s.error)}</p>`;
  const ids = s.songs.map(x => Src.track(x).id);
  const ctx = pageCtx(pg, 'search', `src:${s.id}:${q}`, `${s.name}: ${q}`, ids);
  const arts = s.artists.map(x => Src.card(x)), albs = s.albums.map(x => Src.card(x));
  const head = (title, more) => `<div class="sec-h" data-src-found><div><div class="kicker">On ${esc(s.name)}</div><h2>${esc(title)}</h2></div>${more ? `<button class="more" data-act="find-filter" data-f="${more}">Show all</button>` : ''}</div>`;
  if (f === 'songs') return ids.length ? head('Songs') + trackList(ctx) : '';
  if (f === 'artists') return arts.length ? head('Artists') + arts.map(it => rowHtml(it)).join('') : '';
  if (f === 'albums') return albs.length ? head('Albums') + albs.map(it => rowHtml(it, true)).join('') : '';
  let h = '';
  if (ids.length) h += head('Songs', ids.length > 5 ? 'songs' : '') + trackList(ctx, { limit: 5 });
  if (arts.length) h += head('Artists', arts.length > 4 ? 'artists' : '') + arts.slice(0, 4).map(it => rowHtml(it)).join('');
  if (albs.length) h += head('Albums', albs.length > 4 ? 'albums' : '') + albs.slice(0, 4).map(it => rowHtml(it, true)).join('');
  return h;
}
// Get, for a source's song, album or artist ('' when it can't be got, or the library has all of it).
function srcGetBtn(o, label = 'Get') {
  if (!o || !o.ext || !label || !o.item.id || !Src.canGet(o.ext)) return '';
  if (Src.wasAsked(o.item)) return '<button class="pill-btn" disabled>Asked for</button>';
  const at = o.item.kind === 'song' ? `data-t="${o.id}"` : `data-k="${o.item.kind}" data-id="${o.id}"`;
  return `<button class="pill-btn src-get" data-act="src-get" ${at}>${ic('dl', 'sm')}${esc(label)}</button>`;
}
// A source's album or artist page: read from the source, then drawn like the library's.
function srcPage(pg, draw) {
  pg.el.innerHTML = topbar('') + '<div class="mt-loading" style="padding-top:140px"><span class="spin-sm"></span></div>';
  Src.page(pg.params.key).then(d => {
    if (!pg.el.isConnected) return;
    draw(d);
    afterRender(pg);
    requestAnimationFrame(() => measurePage(pg));
  }).catch(err => { if (pg.el.isConnected) pg.el.innerHTML = topbar('') + `<div style="padding-top:80px">${emptyHtml('album', "This isn't available", err.message, '<button class="btn light" data-act="back">Go back</button>')}</div>`; });
}
function srcAlbumView(pg) {
  srcPage(pg, d => {
    const a = d.album, al = Src.album(a);
    al.item = { ...a, kind: 'album' };
    const ids = d.songs.map(x => Src.track(x).id);
    const ctx = pageCtx(pg, 'album', a.key, a.title, ids);
    const ar = L.artists[al.artistId], have = ids.filter(id => !L.tracks[id].ext).length;
    const by = ar ? `<button class="hero-by" data-act="open" data-k="artist" data-id="${ar.id}">${esc(ar.name)}</button>` : '';
    pg.el.innerHTML = topbar(a.title, ctx) + '<div class="wash"></div>'
      + heroHtml({ cover: img(coverUrl(a.cover || al.cover)), title: a.title, by, sub: [a.type || 'Album', a.year].filter(Boolean).map(esc).join(' • ') })
      + `<div class="actions">${srcGetBtn(al, have === ids.length ? '' : have ? 'Get the rest' : 'Get')}<span class="flex1"></span>${ids.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`
      + trackList(ctx, { num: ids.length > 1 })
      + `<div class="list-foot">${count(ids.length, 'song')}${have ? ` • ${nf(have)} in your library` : ''}</div>`;
    if (ids.length) paint(pg, L.tracks[ids[0]].rel);
  });
}
function srcArtistView(pg) {
  srcPage(pg, d => {
    const a = d.artist, ar = Src.artist(a);
    ar.item = { ...a, kind: 'artist' };
    if (a.cover) ar.cover = a.cover;
    const st = pg.state || (pg.state = { more: false });
    const ids = d.songs.map(x => Src.track(x).id);
    const ctx = pageCtx(pg, 'artist', a.key, a.name, ids);
    const lib = Src.libArtist({ name: a.name, songs: 1 });
    const rels = d.albums.length + d.singles.length;
    const facts = [a.listeners ? a.listeners + ' monthly listeners' : '', rels ? count(rels, 'release') : ''].filter(Boolean).map(esc).join(' • ');
    let h = topbar(a.name, ctx) + `<div class="art-hero">${img(coverUrl(a.cover || ar.cover))}<h1 class="art-name">${esc(a.name)}</h1></div>`
      + `<div class="art-sub">${facts}</div>`
      + `<div class="actions">${srcGetBtn(ar, lib ? 'Get the rest' : 'Get everything')}${lib ? `<button class="pill-btn" data-act="open" data-k="artist" data-id="${lib.id}">In your library</button>` : ''}<span class="flex1"></span>${ids.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`;
    if (ids.length) h += `<div class="sec-h"><h2>Popular</h2></div><div class="rows" data-ctx="${ctx.rid}">${ids.slice(0, st.more ? 10 : 5).map((id, i) => trackRow(L.tracks[id], i, { num: true, sub: albumOf(L.tracks[id]).title })).join('')}</div>`
      + (ids.length > 5 ? `<button class="see-more" data-act="artist-more">${st.more ? 'Show less' : 'See more'}</button>` : '');
    h += shelf('Albums', d.albums.map(x => Src.card(x)));
    h += shelf('Singles and EPs', d.singles.map(x => Src.card(x)));
    pg.el.innerHTML = h;
    if (ids.length) paint(pg, L.tracks[ids[0]].rel);
  });
}

/* Your Library */
const LIB_FILTERS = [['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums'], ['downloaded', 'Downloaded']];
const SORTS = { recent: 'Recents', added: 'Recently added', alpha: 'Alphabetical' };
VIEWS.library = pg => {
  const st = pg.state || (pg.state = { f: '', q: '', searching: false });
  const chips = (st.f ? `<button class="chip x" data-act="lib-filter" data-f="" aria-label="Clear filter">${ic('close', 'sm')}</button>` : '')
    + LIB_FILTERS.filter(([id]) => !st.f || id === st.f).map(([id, l]) => `<button class="chip${st.f === id ? ' on' : ''}" data-act="lib-filter" data-f="${id}">${l}</button>`).join('');
  pg.el.innerHTML = `<div class="lib-top"><header class="root-h">${avatarBtn()}<h1>Your Library</h1><button class="hb" data-act="lib-search" aria-label="Search Your Library">${ic('search')}</button><button class="hb" data-act="new-playlist" aria-label="Create playlist">${ic('plus')}</button></header>${st.searching ? `<div class="filter-in">${ic('search')}<input type="search" placeholder="Search Your Library" value="${esc(st.q)}" autocomplete="off" aria-label="Search Your Library"></div>` : ''}<div class="chips">${chips}</div><div class="lib-bar"><button data-act="lib-sort">${ic('sort', 'sm')}${SORTS[S.libSort]}</button><button class="ib" data-act="lib-view" aria-label="${S.libView === 'grid' ? 'List view' : 'Grid view'}">${ic(S.libView === 'grid' ? 'list' : 'grid', 'md')}</button></div></div><div class="lib-list"></div>`;
  const list = pg.el.querySelector('.lib-list');
  const draw = () => {
    if (!L.ready) { list.innerHTML = '<div class="rows">' + '<div class="row"><div class="row-art sk"></div><div class="meta"><div class="sk" style="height:14px;width:60%"></div></div></div>'.repeat(6) + '</div>'; return; }
    const items = libItems(st.f, st.q, S.libSort);
    list.innerHTML = '';
    if (!items.length) { list.innerHTML = emptyHtml('lib', st.q ? 'No matches' : 'Nothing here yet', st.q ? 'Try a different search.' : 'Follow artists, save albums and create playlists to fill Your Library.'); return; }
    const box = document.createElement('div');
    box.className = S.libView === 'grid' ? 'lib-grid' : 'rows';
    list.appendChild(box);
    chunked(pg, box, items.length, i => S.libView === 'grid' ? cardHtml(items[i]) : rowHtml(items[i], true), 40);
    if (!st.f && !st.q && items.length < 8) {
      const cta = (act, icon, title, sub) => `<div class="row big" ${act}><div class="row-art"><div class="cover-glyph">${ic(icon)}</div></div><div class="meta"><div class="t">${title}</div><div class="s"><span>${sub}</span></div></div></div>`;
      list.insertAdjacentHTML('beforeend', `<div class="rows" style="margin-top:8px">${cta('data-act="new-playlist"', 'plus', 'Create playlist', 'Build your own mix')}${cta('data-act="lib-filter" data-f="artists"', 'person', 'Browse artists', `${nf(L.azArtists.length)} in your library — follow the ones you love`)}${cta('data-act="lib-filter" data-f="albums"', 'album', 'Browse albums', `${nf(L.albums.length)} releases to save`)}</div>`);
    }
  };
  const input = pg.el.querySelector('.filter-in input');
  if (input) {
    input.addEventListener('input', debounce(() => { st.q = input.value; draw(); }, 120));
    if (st.focus) { st.focus = false; input.focus(); }
  }
  draw();
};

/* Detail pages */
function heroHtml({ cover, title, desc, by, sub, xl }) {
  return `<div class="hero"><div class="hero-cover">${cover}</div><h1 class="hero-title${xl ? ' xl' : ''}">${esc(title)}</h1>${desc ? `<div class="hero-desc">${esc(desc)}</div>` : ''}${by || ''}${sub ? `<div class="hero-sub">${sub}</div>` : ''}</div>`;
}
VIEWS.album = pg => {
  if (Src.key(pg.params.key)) { srcAlbumView(pg); return; }
  const al = L.albumByKey.get(pg.params.key);
  if (!al) { VIEWS.missing(pg); return; }
  const ar = al.artistId >= 0 ? L.artists[al.artistId] : null;
  const ctx = pageCtx(pg, 'album', al.key, al.title, al.trackIds, 'album:' + al.key);
  const saved = U.saved.includes(al.key);
  const by = ar ? `<button class="hero-by" data-act="open" data-k="artist" data-id="${ar.id}">${img(coverUrl(ar.cover))}${esc(ar.name)}</button>` : '<div class="hero-by">Various Artists</div>';
  const bk = al.book ? Book.state(al) : null;
  let h = topbar(al.title, ctx) + '<div class="wash"></div>'
    + heroHtml({ cover: img(coverUrl(al.cover)), title: al.title, by, sub: albumSource(al) ? `${al.type} • Shared by ${albumSource(al)}` : `${al.type}${al.date ? ' • ' + relYear(al.date) : ''}${bk && bk.total ? ' • ' + fmtLong(bk.total) : ''}` })
    + (bk && bk.started ? `<div class="book-prog">${bk.done ? '' : `<div class="book-bar"><i style="width:${Math.round(bk.pct * 100)}%"></i></div>`}<span>${esc(Book.line(al))}</span></div>` : '')
    + `<div class="actions"><button class="ib${saved ? ' lit' : ''}" data-act="save-album" data-id="${al.id}" data-save="${al.id}" aria-label="Save to Your Library">${ic(saved ? 'check-c' : 'add')}</button>${dlBtn(ctx)}<button class="ib" data-act="more-ctx" data-k="album" data-id="${al.id}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${bk ? '' : shuffleBtn()}${playBtn(ctx)}</div>`
    + trackList(ctx, { num: al.trackIds.length > 1, noArt: false })
    + `<div class="list-foot">${count(al.trackIds.length, bk ? 'part' : 'song')}${al.comp ? ` • ${count(uniq(al.trackIds.map(id => L.tracks[id].artistId)).length, 'artist')}` : ''}${browseLinks(al)}</div>`;
  if (ar) {
    const more = ar.albumIds.filter(id => id !== al.id).slice(0, 12).map(id => itAlbum(L.albums[id]));
    h += shelf(`More by ${ar.name}`, more, { more: more.length >= 6 ? `data-act="discog" data-id="${ar.id}"` : '' });
  }
  pg.el.innerHTML = h;
  afterRender(pg);
  paint(pg, al.cover);
};
// An album's genres and decade, as links to their pages.
function browseLinks(al) {
  if (al.book || al.ext) return '';
  const dec = Browse.decadeOf(al.date);
  const links = Browse.albumGenres(al).slice(0, 3).map(g => `<a class="lnk" data-act="open" data-k="genre" data-id="${esc(g.key)}">${esc(g.name)}</a>`)
    .concat(dec && Browse.decade(dec) ? [`<a class="lnk" data-act="open" data-k="decade" data-id="${dec}">${dec}s</a>`] : []);
  return links.length ? `<div class="browse-links">${links.join(' • ')}</div>` : '';
}
VIEWS.artist = pg => {
  if (Src.key(pg.params.key)) { srcArtistView(pg); return; }
  const ar = L.artistByKey.get(pg.params.key);
  if (!ar || !ar.trackIds.length) { VIEWS.missing(pg); return; }
  const st = pg.state || (pg.state = { more: false });
  const pop = popular(ar, 10);
  const ctx = pageCtx(pg, 'artist', ar.key, ar.name, uniq(pop.concat(ar.albumIds.flatMap(id => L.albums[id].trackIds), ar.trackIds)), 'artist:' + ar.key);
  const following = U.follows.includes(ar.key);
  const subTxt = !ar.ext ? `${count(ar.trackIds.length, 'song')} • ${count(ar.albumIds.length, 'release')} in your library`
    : ar.ext === Src.FRIEND ? `${count(ar.trackIds.length, 'song')} • from a friend's listening`
    : `${count(ar.trackIds.length, 'song')} • ${count(ar.albumIds.length, 'release')}`;
  let h = topbar(ar.name, ctx) + `<div class="art-hero">${img(coverUrl(ar.cover))}<h1 class="art-name">${esc(ar.name)}</h1></div>`
    + `<div class="art-sub">${subTxt}</div>`
    + `<div class="actions">${!ar.ext ? `<button class="pill-btn${following ? ' on' : ''}" data-act="follow" data-id="${ar.id}" data-follow="${ar.id}">${following ? 'Following' : 'Follow'}</button><button class="ib" data-act="more-ctx" data-k="artist" data-id="${ar.id}" aria-label="More options">${ic('more-v')}</button>` : ''}<span class="flex1"></span>${shuffleBtn()}${playBtn(ctx)}</div>`
    + `<div class="sec-h"><h2>Popular</h2></div><div class="rows" data-ctx="${ctx.rid}">${pop.slice(0, st.more ? 10 : 5).map((id, i) => trackRow(L.tracks[id], i, { num: true, sub: L.tracks[id].artist === ar.name ? albumOf(L.tracks[id]).title : L.tracks[id].artist })).join('')}</div>`
    + (pop.length > 5 ? `<button class="see-more" data-act="artist-more">${st.more ? 'Show less' : 'See more'}</button>` : '');
  const likedN = ar.trackIds.filter(id => U.likedSet.has(L.tracks[id].rel)).length;
  if (likedN) h += `<div class="sec-h"><h2>Liked songs</h2></div><div class="liked-by" data-act="open" data-k="liked"><div class="row-art" style="overflow:visible">${img(coverUrl(ar.cover))}<span class="heart-dot">${ic('heart-f')}</span></div><div class="meta"><div class="t">You've liked ${count(likedN, 'song')}</div><div class="s"><span>By ${esc(ar.name)}</span></div></div></div>`;
  const rel = ar.albumIds.slice().sort((a, b) => popScore(b) - popScore(a)).slice(0, 4);
  if (rel.length) h += `<div class="sec-h"><h2>Popular releases</h2></div>${rel.map(id => rowHtml({ ...itAlbum(L.albums[id]), sub: `${L.albums[id].type} • ${count(L.albums[id].trackIds.length, 'song')}` }, true)).join('')}${ar.albumIds.length > 4 ? `<button class="see-more" data-act="discog" data-id="${ar.id}">See discography</button>` : ''}`;
  const extras = [];
  const feat = getMix('feat:' + ar.key);
  if (feat) extras.push(itMix(feat));
  const radio = getMix('artist-radio:' + ar.key);
  if (radio) extras.push(itMix(radio));
  h += shelf(`Featuring ${ar.name}`, extras);
  h += shelf('Fans also like', relatedArtists(ar, 12).map(itArtist));
  h += shelf('Appears on', [...ar.compIds].map(id => itAlbum(L.albums[id])));
  pg.el.innerHTML = h;
  paint(pg, ar.cover);
  if (ar.ext && Src.on()) {
    Src.findArtist(ar.name).then(a => {
      if (!a || !pg.el.isConnected || pg.params.key !== ar.key) return;
      pg.params.key = Src.artist(a).key;
      renderPage(pg, true);
    });
  } else if (!ar.ext && Src.on()) Src.findArtist(ar.name).then(a => {
    const box = pg.el.querySelector('.actions');
    if (!a || !box || box.querySelector('[data-src-artist]')) return;
    box.querySelector('.flex1').insertAdjacentHTML('beforebegin', `<button class="pill-btn" data-src-artist data-act="open" data-k="artist" data-id="${Src.artist(a).id}">More releases</button>`);
    // What they made that the library doesn't have.
    Src.page(Src.artist(a).key).then(d => {
      if (!pg.el.isConnected || pg.el.querySelector('[data-src-more]')) return;
      const ids = d.songs.map(x => Src.track(x)).filter(t => t.ext).map(t => t.id);
      const albs = d.albums.concat(d.singles).filter(x => !Src.libAlbum(x)).map(x => Src.card(x));
      let more = '';
      if (ids.length) more += `<div class="sec-h" data-src-more><h2>More songs by ${esc(ar.name)}</h2></div>` + trackList(pageCtx(pg, 'artist', ar.key + ':more', ar.name, ids), { num: true });
      more += shelf(`More releases by ${ar.name}`, albs);
      if (more) pg.el.insertAdjacentHTML('beforeend', more);
    }).catch(() => {});
  });
  function popScore(id) { return L.albums[id].trackIds.reduce((s, t) => s + (U.plays.get(L.tracks[t].rel) || 0), 0) * 10 + L.albums[id].trackIds.length / 4 + L.albums[id].mtime / (ar.mtime || 1); }
};
VIEWS.discog = pg => {
  const ar = L.artistByKey.get(pg.params.key);
  if (!ar) { VIEWS.missing(pg); return; }
  const st = pg.state || (pg.state = { f: 'all' });
  const groups = { all: ar.albumIds, albums: ar.albumIds.filter(id => L.albums[id].type === 'Album'), singles: ar.albumIds.filter(id => ['Single', 'EP'].includes(L.albums[id].type)), comps: [...ar.compIds] };
  const ids = groups[st.f] || groups.all;
  pg.el.innerHTML = topbar('Discography') + `<div class="hero" style="padding-bottom:4px"><h1 class="hero-title">${esc(ar.name)}</h1><div class="hero-sub">Discography</div></div><div class="chips">${[['all', 'All'], ['albums', 'Albums'], ['singles', 'Singles and EPs'], ['comps', 'Appears on']].filter(([k]) => groups[k].length).map(([k, l]) => `<button class="chip${st.f === k ? ' on' : ''}" data-act="discog-filter" data-f="${k}">${l}</button>`).join('')}</div><div class="rows"></div>`;
  chunked(pg, pg.el.querySelector('.rows'), ids.length, i => { const al = L.albums[ids[i]]; return rowHtml({ ...itAlbum(al), sub: `${al.type} • ${count(al.trackIds.length, 'song')}${al.date ? ' • ' + relYear(al.date) : ''}` }, true); });
};
VIEWS.playlist = pg => {
  const name = pg.params.name, rels = U.playlists[name];
  if (!rels) { VIEWS.missing(pg); return; }
  const st = pg.state || (pg.state = { edit: false });
  const ids = rels.map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
  // Editing always shows the playlist's own order, so dragging moves songs where you see them.
  const srt = st.edit || ids.length < 2 ? '' : PlSort.get(name);
  const ctx = pageCtx(pg, 'playlist', name, name, PlSort.apply(ids, srt), 'playlist:' + name);
  ctx.plName = name;
  const by = `<div class="hero-by">${avatarHtml()}${esc(U.name || 'You')}</div>`;
  let h = topbar(name, ctx) + '<div class="wash"></div>' + heroHtml({ cover: plCover(rels, 'playlist:' + name, true), title: name, by, sub: count(ids.length, 'song') + (srt ? ' • Sorted by ' + PlSort.label(srt).toLowerCase() : '') });
  h += `<div class="actions">${dlBtn(ctx)}<button class="ib" data-act="pl-add" aria-label="Add songs">${ic('pl-add')}</button>${ids.length > 1 && !st.edit ? `<button class="ib" data-act="pl-sort" aria-label="Sort">${ic('sort')}</button>` : ''}<button class="ib${st.edit ? ' lit' : ''}" data-act="pl-edit" aria-label="Edit playlist">${ic('edit')}</button><button class="ib" data-act="more-ctx" data-k="playlist" data-id="${esc(name)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${st.edit ? '<button class="btn light" data-act="pl-edit">Done</button>' : shuffleBtn() + playBtn(ctx)}</div>`;
  if (!ids.length) h += emptyHtml('note', "Let's start building your playlist", 'Find songs you love and add them here.', '<button class="btn light" data-act="pl-add">Add to this playlist</button>');
  else if (st.edit) h += `<div class="rows" data-ctx="${ctx.rid}" data-sortable>${ids.map((id, i) => trackRow(L.tracks[id], i, { drag: true, tail: `<button class="row-act" data-act="pl-remove" data-t="${id}" aria-label="Remove">${ic('minus-c', 'md')}</button>` })).join('')}</div>`;
  else h += trackList(ctx);
  if (ids.length && !st.edit) {
    const rec = uniq(ids.slice(-6).flatMap(id => radioIds(id, 10).slice(1))).filter(id => !rels.includes(L.tracks[id].rel)).slice(0, 10);
    if (rec.length) h += `<div class="sec-h"><div><h2>Recommended songs</h2><div class="kicker" style="margin-top:4px">Based on what's in this playlist</div></div></div><div class="rows">${rec.map((id, i) => trackRow(L.tracks[id], i, { tail: `<button class="row-act" data-act="pl-add-one" data-t="${id}" aria-label="Add">${ic('add', 'md')}</button>` })).join('')}</div>`;
  }
  pg.el.innerHTML = h;
  afterRender(pg);
  paint(pg, PlCovers.url('playlist:' + name) || (ids.length ? L.tracks[ids[0]].rel : ''));
  const sortable = pg.el.querySelector('[data-sortable]');
  if (sortable) dragSort(sortable, '.trk', '.page', (from, to) => { reorderPlaylist(name, ids, from, to); renderPage(pg, true); });
};
/* Smart playlists: the songs their rules pick right now; the rules open in a sheet. */
VIEWS.spl = pg => {
  const pl = Smart.get(pg.params.id);
  if (!pl) { pg.el.innerHTML = topbar('') + emptyHtml('tune', "This smart playlist isn't here anymore", 'It may have been deleted on another device.'); afterRender(pg); return; }
  Smart.catchUp();
  const ids = Smart.ids(pl.id);
  const ctx = pageCtx(pg, 'playlist', 'spl:' + pl.id, pl.name, ids, 'spl:' + pl.id);
  const by = `<div class="hero-by">${avatarHtml()}${esc(U.name || 'You')}</div>`;
  let h = topbar(pl.name, ctx) + '<div class="wash"></div>' + heroHtml({ cover: Smart.cover(pl, true), title: pl.name, desc: smartSummary(pl), by, sub: `Smart playlist • ${count(ids.length, 'song')}${pl.duration ? ' • ' + fmtLong(pl.duration) : ''}` });
  h += `<div class="actions">${dlBtn(ctx)}<button class="ib" data-act="spl-edit" aria-label="Edit rules">${ic('tune')}</button><button class="ib" data-act="more-ctx" data-k="spl" data-id="${esc(pl.id)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${ids.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`;
  h += ids.length ? `<div class="rows" data-ctx="${ctx.rid}"></div>` : emptyHtml('tune', 'No songs match yet', 'Songs show up here by themselves once they match the rules.', '<button class="btn light" data-act="spl-edit">Edit rules</button>');
  pg.el.innerHTML = h;
  if (ids.length) chunked(pg, pg.el.querySelector('.rows'), ids.length, i => trackRow(L.tracks[ids[i]], i));
  afterRender(pg);
  paint(pg, PlCovers.url('spl:' + pl.id) || (ids.length ? L.tracks[ids[0]].rel : ''));
};
function smartSheet(id) {
  const pl = id ? Smart.get(id) : null;
  if (id && !pl) return;
  if (!Smart.genres.length) Smart.refresh();
  let form = null, busy = false;
  const sh = openSheet(`<div class="sheet-title">${pl ? 'Edit smart playlist' : 'New smart playlist'}</div><div class="sheet-body smart-body">${smartForm(pl)}</div><div class="sheet-foot smart-foot"><button class="btn ghost" data-sa="cancel">Cancel</button><button class="btn light" data-sa="save">${pl ? 'Save' : 'Create'}</button></div>`, {
    cancel: (b, close) => close(),
    save: async (b, close) => {
      if (busy) return;
      busy = true; b.disabled = true;
      const p = await form.save();
      busy = false; b.disabled = false;
      if (!p) return;
      await close();
      toast(pl ? 'Saved' : `Created ${p.name}`);
      if (!pl) afterLayers(() => openPage('spl', { id: p.id }));
    },
  }, { tall: true });
  form = smartFormInit(sh.el, id);
}
async function deleteSmart(pl) {
  if (!(await confirmDlg({ title: `Delete ${pl.name}?`, text: 'This removes the smart playlist from Your Library on all your devices. The songs stay in the library.', ok: 'Delete', danger: true }))) return;
  try {
    await Smart.remove(pl.id);
    const pg = curPage();
    if (pg && pg.view === 'spl' && pg.params.id === pl.id) goBack();
    toast(`Deleted ${pl.name}`);
  } catch (e) { toast(e.message); }
}
/* Audiobooks: the books in the library, the ones in progress first. */
VIEWS.books = pg => {
  if (!Book.on()) { pg.el.innerHTML = topbar('Audiobooks') + `<div style="padding-top:80px">${emptyHtml('book', 'Audiobooks are turned off', 'Audiobooks are turned off on this server.')}</div>`; return; }
  const all = Book.albums(), going = Book.inProgress();
  const states = new Map(all.map(al => [al.id, Book.state(al)]));
  const fresh = all.filter(al => !states.get(al.id).started).sort((a, b) => collator.compare(sortName(a.title), sortName(b.title)));
  const done = all.filter(al => states.get(al.id).done).sort((a, b) => states.get(b.id).at - states.get(a.id).at);
  const left = going.reduce((s, al) => s + states.get(al.id).left, 0);
  pg.el.style.setProperty('--c', '60, 74, 42');
  let h = topbar('Audiobooks') + '<div class="wash"></div>' + heroHtml({ cover: `<div class="cover-glyph books-art">${ic('book')}</div>`, title: 'Audiobooks', desc: 'Books play in order and pick up where you stopped, on any of your devices.', sub: `${count(all.length, 'book')}${going.length ? ` • ${fmtLong(left)} to go` : ''}` });
  if (going.length) h += `<div class="actions"><button class="pill-btn" data-act="book-resume">${ic('play', 'sm')}Resume ${esc(going[0].title)}</button></div>`;
  if (!all.length) h += emptyHtml('book', 'No audiobooks yet', 'Books are the files in an Audiobooks folder, or with the genre Audiobook, and every .m4b file. An admin can choose other folders and genres.');
  const rows = (title, list) => list.length ? `<div class="sec-h"><h2>${title}</h2></div><div class="rows">${list.map(al => bookRow(al)).join('')}</div>` : '';
  h += rows('Continue listening', going) + rows(going.length || done.length ? 'Not started' : 'Books', fresh) + rows('Finished', done);
  pg.el.innerHTML = h;
};
// A book as a row: cover, title, author and how far along (a bar once started).
function bookRow(al) {
  const it = itBook(al);
  return rowHtml(it, true).replace('</div></div></div>', `</div>${it.pct != null ? `<div class="book-bar row-bar"><i style="width:${Math.round(it.pct * 100)}%"></i></div>` : ''}</div></div>`);
}
function speedSheet() {
  openSheet(`<div class="sheet-title">Playback speed<div class="kicker" style="margin-top:4px;font-weight:600">For audiobooks on this device</div></div><div class="sheet-body">${BOOK_SPEEDS.map(r => si('set', r === Book.speed() ? 'check' : 'blank', Book.speedLabel(r), { on: r === Book.speed() }).replace('data-sa="set"', `data-sa="set" data-v="${r}"`)).join('')}</div>`, {
    set: (b, close) => { close(); Book.setSpeed(+b.dataset.v); },
  });
}
function chaptersSheet() {
  const t = curTrack(), ch = Book.chapters(t); if (!ch.length) return;
  const cur = Book.chapterAt(t, curTime());
  openSheet(`<div class="sheet-title">Chapters</div><div class="sheet-body">${ch.map((c, i) => si('go', i === cur ? 'check' : 'blank', `${i + 1}. ${c.title}`, { on: i === cur, note: fmt(c.start) }).replace('data-sa="go"', `data-sa="go" data-s="${c.start}"`)).join('')}</div>`, {
    go: (b, close) => { close(); seek(+b.dataset.s); },
  });
  setTimeout(() => { const on = document.querySelector('#layers .si.on'); if (on) on.scrollIntoView({ block: 'center' }); }, 50);
}
// The chapter, the speed or the chapters changed: the player follows.
function onBook() {
  const t = curTrack(), book = Book.is(t) && !Remote.on;
  document.body.classList.toggle('book', book);
  $$('[data-speed]').forEach(e => { e.textContent = Book.speedLabel(); });
  $$('.speed-btn').forEach(b => b.classList.toggle('on', Book.speed() !== 1));
  const cb = byId('fp-chapters'); if (cb) cb.classList.toggle('none', !(book && Book.chapters(t).length));
  if (book && overlay.player) renderCards();
}

/* Podcasts: the ones the listener follows, finding new ones (by name or feed address), and a page per podcast with
   its episodes. Episodes play like books (Pod in core.js): from where the listener stopped, at the book speed. */
const PODQ = { q: '', res: null, busy: false, err: '' };
const podCover = p => p && p.image ? img(p.image) : `<div class="cover-glyph pod-art">${ic('podcast')}</div>`;
VIEWS.podcasts = pg => {
  if (!Pod.on()) { pg.el.innerHTML = topbar('Podcasts') + `<div style="padding-top:80px">${emptyHtml('podcast', 'Podcasts are turned off', 'Podcasts are turned off on this server.')}</div>`; return; }
  pg.el.style.setProperty('--c', '64, 44, 96');
  const subs = Pod.list, going = Pod.inProgress().slice(0, 5);
  let h = topbar('Podcasts') + '<div class="wash"></div>' + heroHtml({ cover: `<div class="cover-glyph pod-art">${ic('podcast')}</div>`, title: 'Podcasts', desc: 'Episodes play through this server and pick up where you stopped, on any of your devices.', sub: subs.length ? count(subs.length, 'podcast') + ' followed' : '' });
  h += `<form class="pod-find" data-pod-find><label class="search-box pod-q">${ic('search')}<input id="pod-q" type="search" enterkeyhint="search" placeholder="Podcast name or feed address" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="300" value="${esc(PODQ.q)}"></label></form>`;
  if (PODQ.busy) h += '<p class="muted pod-msg">Searching…</p>';
  if (PODQ.err) h += `<p class="form-err pod-msg" role="alert">${esc(PODQ.err)}</p>`;
  if (PODQ.res) {
    h += `<div class="sec-h"><h2>Results</h2><button class="more" data-act="pod-clear">Clear</button></div>`
      + (PODQ.res.length ? `<div class="rows">${PODQ.res.map(r => rowHtml({ ...itPodcast(r), sub: [r.author, r.subscribed || Pod.following(r.id) ? 'Following' : ''].filter(Boolean).join(' • ') }, true)).join('')}</div>` : '<p class="muted pod-msg">No podcasts found. Try other words, or paste the feed address from the podcast\'s website.</p>');
  }
  if (!U.token) h += emptyHtml('podcast', 'Sign in to follow podcasts', 'You can still search for podcasts and play their episodes.');
  else {
    if (going.length) h += `<div class="sec-h"><h2>Continue listening</h2></div><div class="eps">${going.map(t => epRow(t, { art: true, show: true })).join('')}</div>`;
    const io = `<span class="pod-io"><button class="more" data-act="pod-import">Import</button>${subs.length ? '<button class="more" data-act="pod-export">Export</button>' : ''}</span>`;
    if (subs.length) h += `<div class="sec-h"><h2>Your podcasts</h2>${io}</div><div class="rows">${subs.map(p => rowHtml({ ...itPodcast(p), sub: [p.author, p.latest ? 'Latest: ' + Pod.date(p.latest) : ''].filter(Boolean).join(' • ') }, true)).join('')}</div>`;
    else if (!PODQ.res) h += emptyHtml('podcast', 'No podcasts yet', 'Search for a podcast by name above, or paste the address of its feed (RSS).') + `<p class="pod-imp muted">Following podcasts in another app? <button class="link-btn" data-act="pod-import">Import them from an OPML file</button></p>`;
    else h += `<p class="pod-imp muted">Following podcasts in another app? <button class="link-btn" data-act="pod-import">Import them from an OPML file</button></p>`;
  }
  pg.el.innerHTML = h;
  pg.el.querySelector('[data-pod-find]').addEventListener('submit', e => { e.preventDefault(); podSearch(pg); });
};
async function podSearch(pg) {
  const inp = pg.el.querySelector('#pod-q'), q = inp ? inp.value.trim() : '';
  if (!q || PODQ.busy) return;
  if (inp) inp.blur();
  Object.assign(PODQ, { q, busy: true, err: '' });
  renderPage(pg, true);
  try { PODQ.res = await Pod.search(q); } catch (e) { PODQ.err = e.message; PODQ.res = null; }
  PODQ.busy = false;
  renderPage(pg, true);
}
VIEWS.podcast = pg => {
  const id = pg.params.id;
  if (!Pod.on()) { VIEWS.podcasts(pg); return; }
  const d = Pod.feeds.get(id);
  if (!d) {
    const known = Pod.get(id) || Pod.found.get(id) || {};
    pg.el.innerHTML = topbar(known.title || 'Podcast') + '<div style="padding:80px 16px 0"><div class="sk" style="width:200px;height:200px;margin:0 auto 24px"></div><div class="sk" style="height:24px;width:60%;margin:0 auto"></div></div>';
    Pod.preview(id).then(() => renderPage(pg, true)).catch(e => {
      pg.el.innerHTML = topbar(known.title || 'Podcast') + `<div style="padding-top:80px">${emptyHtml('podcast', "Couldn't open this podcast", e.message)}</div>`;
    });
    return;
  }
  const al = L.albumByKey.get('@pod-album:' + id), eps = al ? al.trackIds.map(x => L.tracks[x]) : [];
  const st = pg.state || (pg.state = { all: false });
  const following = Pod.following(id), shown = st.all ? eps : eps.slice(0, 30);
  const played = eps.filter(t => Pod.state(t).done).length;
  pg.el.style.setProperty('--c', '64, 44, 96');
  let h = topbar(d.title) + '<div class="wash"></div>' + heroHtml({ cover: podCover(d), title: d.title, by: d.author ? `<div class="hero-by"><b>${esc(d.author)}</b></div>` : '', sub: `${count(eps.length, 'episode')}${played ? ` • ${nf(played)} played` : ''}` });
  h += `<div class="actions">${U.token ? `<button class="pill-btn${following ? ' on' : ''}" data-act="pod-follow" data-id="${esc(id)}">${following ? 'Following' : 'Follow'}</button>` : ''}<button class="ib" data-act="pod-more" data-id="${esc(id)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>`
    + (eps.length ? `<button class="btn-play" data-act="pod-play" data-id="${esc(id)}" aria-label="Play">${ic(P.ctx && P.ctx.recent === 'pod:' + id && isPlaying() ? 'pause' : 'play')}</button>` : '') + '</div>';
  if (d.stale) h += '<p class="muted pod-msg">This podcast\'s feed couldn\'t be read just now, so these are the episodes from the last time it could.</p>';
  if (d.about) h += `<div class="pod-about clamp3" data-act="pod-about">${esc(d.about)}</div>`;
  if (!eps.length) h += emptyHtml('podcast', 'No episodes', "This podcast's feed has no episodes to play right now.");
  else h += `<div class="eps">${shown.map(t => epRow(t)).join('')}</div>` + (shown.length < eps.length ? `<button class="see-more" data-act="pod-all">Show all ${nf(eps.length)} episodes</button>` : '');
  pg.el.innerHTML = h;
};
// An episode in a list: when, its title and notes, play, how long (or how much is left), played.
function epRow(t, o = {}) {
  const st = Pod.state(t), on = curTrack() === t;
  const meta = [o.show ? t.pod.show : '', Pod.date(t.pod.date)].filter(Boolean).join(' • ');
  return `<div class="ep-row${on ? ' on' : ''}${st.done ? ' played' : ''}" data-t="${t.id}">`
    + `<div class="ep-head">${o.art ? `<div class="ep-art">${img(coverUrl(t.rel))}</div>` : ''}<div class="ep-hm"><div class="ep-meta">${esc(meta)}</div><div class="ep-t" data-act="ep-play" data-t="${t.id}">${esc(t.title)}</div></div></div>`
    + (t.pod.notes ? `<div class="ep-n" data-act="ep-notes">${esc(t.pod.notes)}</div>` : '')
    + `<div class="ep-foot"><button class="ep-pb" data-act="ep-play" data-t="${t.id}" aria-label="Play or pause"><span class="pp-play">${ic('play')}</span><span class="pp-pause">${ic('pause')}</span></button>`
    + (st.started && !st.done ? `<div class="ep-bar"><i style="width:${Math.max(2, Math.round(st.pct * 100))}%"></i></div>` : '')
    + `<span class="ep-len">${esc(Pod.line(t))}</span><span class="flex1"></span>`
    + `<button class="ib ep-mk${st.done ? ' on' : ''}" data-act="ep-mark" data-t="${t.id}" aria-label="${st.done ? 'Mark as not played' : 'Mark as played'}">${ic(st.done ? 'check-c' : 'check')}</button>`
    + `<button class="ib" data-act="ep-more" data-t="${t.id}" aria-label="More options">${ic('more-v')}</button></div></div>`;
}
function epList(b) {
  const t = L.tracks[+b.dataset.t], pg = curPage();
  if (t && pg && pg.view === 'podcast') { const al = Pod.podOf(t); if (al) return al.trackIds; }
  const box = b.closest('.eps');
  const ids = box ? $$('.ep-row[data-t]', box).map(r => +r.dataset.t) : [];
  return ids.length ? ids : null;
}
function episodeSheet(t) {
  if (!t) return;
  const st = Pod.state(t), on = curTrack() === t && isPlaying();
  openSheet(sheetHead(img(coverUrl(t.rel, 96)), t.title, [t.pod.show, Pod.date(t.pod.date)].filter(Boolean).join(' • ')) + '<div class="sheet-body">'
    + si('play', on ? 'pause' : 'play', on ? 'Pause' : 'Play') + si('queue', 'queue', 'Add to queue')
    + si('mark', st.done ? 'history' : 'check-c', st.done ? 'Mark as not played' : 'Mark as played')
    + (st.started && !st.done ? si('over', 'history', 'Start over') : '')
    + si('pod', 'podcast', 'Go to podcast') + '</div>', {
    play: (b, close) => { close(); Pod.play(t); },
    queue: (b, close) => { close(); addToQueue([t.id]); },
    mark: (b, close) => { close(); Pod.mark(t, !st.done); },
    over: (b, close) => { close(); Pod.mark(t, false); },
    pod: thenNav(() => openPage('podcast', { id: t.pod.pid })),
  });
}
function podSheet(id) {
  const d = Pod.feeds.get(id) || Pod.get(id) || Pod.found.get(id) || {}, following = Pod.following(id), have = Pod.feeds.has(id);
  const pg = curPage(), here = pg && pg.view === 'podcast' && pg.params.id === id;
  openSheet(sheetHead(podCover(d), d.title || 'Podcast', d.author || 'Podcast') + '<div class="sheet-body">'
    + si('play', 'play', 'Play') + (here ? '' : si('open', 'podcast', 'Go to podcast'))
    + (U.token && have ? si('all', 'check-c', 'Mark all as played') + si('none', 'history', 'Mark all as not played') : '')
    + (following ? si('fresh', 'history', 'Check for new episodes') : '')
    + (d.link && /^https?:\/\//.test(d.link) ? si('web', 'external', "Podcast's website") : '')
    + (U.token ? si('follow', following ? 'check-c' : 'add', following ? 'Unfollow' : 'Follow', { on: following }) : '') + '</div>', {
    play: (b, close) => { close(); Pod.playLatest(id); },
    open: thenNav(() => openPage('podcast', { id })),
    all: (b, close) => { close(); Pod.markAll(id, true).catch(e => toast(e.message)); },
    none: (b, close) => { close(); Pod.markAll(id, false).catch(e => toast(e.message)); },
    fresh: (b, close) => { close(); Pod.feed(id, true).then(() => { toast('Up to date'); markDirty(['podcast'], true); }, e => toast(e.message)); },
    web: (b, close) => { close(); window.open(d.link, '_blank', 'noopener'); },
    follow: (b, close) => close().then(() => podFollow(id)),
  });
}
async function podFollow(id, btn) {
  if (btn) btn.disabled = true;
  try {
    if (Pod.following(id)) {
      const d = Pod.get(id);
      if (!(await confirmDlg({ title: 'Unfollow this podcast?', text: `${d ? d.title : 'It'} leaves your podcasts, and where you were in its episodes is forgotten.`, ok: 'Unfollow' }))) return;
      await Pod.unfollow(id); toast('Unfollowed');
    } else {
      const d = { ...Pod.found.get(id), ...Pod.feeds.get(id) };
      d.feed = d.feed || (Pod.found.get(id) || {}).feed;
      if (!d.feed) { toast("Couldn't find this podcast's feed. Search for it again"); return; }
      haptic();
      await Pod.follow(d.feed); toast(`Following ${d.title || 'the podcast'}`);
    }
  } catch (e) { toast(e.message); } finally { if (btn) btn.disabled = false; }
  markDirty(['podcast', 'podcasts'], true);
}
/* Internet radio: the server's stations and the listener's own. Tap to play; hold for more. */
VIEWS.radio = pg => {
  if (!Radio.on()) { pg.el.innerHTML = topbar('Radio') + `<div style="padding-top:80px">${emptyHtml('radio', 'Radio is turned off', 'Internet radio is turned off on this server.')}</div>`; return; }
  const sts = Radio.list, ids = Radio.ids(), ctx = ids.length ? pageCtx(pg, 'radio', 'stations', 'Radio', ids, 'radio') : null;
  const canAdd = Radio.canAdd || Radio.canShare;
  pg.el.style.setProperty('--c', '120, 52, 22');
  let h = topbar('Radio', ctx) + '<div class="wash"></div>' + heroHtml({ cover: `<div class="cover-glyph radio-art">${ic('radio')}</div>`, title: 'Radio', desc: 'Stations from around the world, played through this server.', sub: count(sts.length, 'station') });
  h += `<div class="actions">${canAdd ? `<button class="ib" data-act="radio-add" aria-label="Add a station">${ic('plus')}</button>` : ''}<span class="flex1"></span>${ctx ? playBtn(ctx) : ''}</div>`;
  if (!sts.length) h += emptyHtml('radio', 'No stations yet', canAdd ? 'Add a station with its stream address. Most stations list it on their website.' : 'An admin of this server can add stations for everyone.', canAdd ? '<button class="btn light" data-act="radio-add">Add a station</button>' : '');
  else {
    const t = curTrack(), on = t && t.radio ? t.radio.id : '';
    const row = st => { const it = itStation(st); if (st.id === on && t.song) it.sub = t.song; return rowHtml(it, true).replace('class="row', `class="row${st.id === on ? ' on-air' : ''}`); };
    const shared = sts.filter(x => x.shared), own = sts.filter(x => !x.shared);
    if (shared.length) h += (own.length ? '<div class="sec-h"><h2>On this server</h2></div>' : '') + `<div class="rows">${shared.map(row).join('')}</div>`;
    if (own.length) h += `<div class="sec-h"><h2>Your stations</h2></div><div class="rows">${own.map(row).join('')}</div>`;
    h += '<p class="list-foot">Hold a station to change or remove it. Song titles show when the station sends them.</p>';
  }
  pg.el.innerHTML = h;
};
function stationSheet(id) {
  const st = Radio.get(id); if (!st) return;
  const t = Radio.track(id), on = Radio.playing(id) && isPlaying();
  const items = si('play', on ? 'pause' : 'play', on ? 'Pause' : 'Play') + (t ? si('queue', 'queue', 'Add to queue') : '')
    + (st.homepage ? si('web', 'external', "Station's website") : '') + si('all', 'radio', 'Go to Radio')
    + (st.editable ? si('edit', 'edit', 'Edit station') + si('remove', 'trash', 'Remove station', { danger: true }) : '');
  openSheet(sheetHead(img(Radio.art(id)), st.name, (t && t.song) || st.genre || (st.shared ? 'Radio station' : 'Your station')) + `<div class="sheet-body">${items}</div>`, {
    play: (b, close) => { close(); Radio.play(id); },
    queue: (b, close) => { close(); addToQueue([t.id]); },
    web: (b, close) => { close(); window.open(st.homepage, '_blank', 'noopener'); },
    all: thenNav(() => openPage('radio')),
    edit: (b, close) => close().then(() => radioSheet(id)),
    remove: (b, close) => close().then(async () => {
      if (!(await confirmDlg({ title: `Remove ${st.name}?`, text: st.shared ? 'It will be removed for everyone on this server.' : 'It will be removed from your stations.', ok: 'Remove', danger: true }))) return;
      try { await Radio.remove(id); toast(`Removed ${st.name}`); } catch (e) { toast(e.message); }
    }),
  });
}
// Add or change a station. The server tries the address first, which also fills in the name and genre.
function radioSheet(id) {
  const st = id ? Radio.get(id) : null;
  if (id && !st) return;
  const share = !st && Radio.canShare, own = !st && Radio.canAdd, v = st || {};
  let busy = false, checked = '';
  const body = `<div class="rs-form"><label class="lbl" for="rs-url">Stream address</label><input class="field" id="rs-url" type="url" inputmode="url" maxlength="1000" placeholder="https://…" value="${esc(v.url || '')}" autocomplete="off" autocapitalize="off" spellcheck="false">`
    + `<div class="rs-found" id="rs-found">${st ? '' : 'The address of the stream itself, or of its .pls or .m3u playlist.'}</div>`
    + `<label class="lbl" for="rs-name">Name</label><input class="field" id="rs-name" maxlength="80" value="${esc(v.name || '')}">`
    + `<label class="lbl" for="rs-genre">Genre <span class="muted">(optional)</span></label><input class="field" id="rs-genre" maxlength="60" value="${esc(v.genre || '')}">`
    + `<label class="lbl" for="rs-home">Website <span class="muted">(optional)</span></label><input class="field" id="rs-home" type="url" inputmode="url" maxlength="1000" value="${esc(v.homepage || '')}" autocapitalize="off" spellcheck="false">`
    + (share && own ? '<label class="rs-chk"><input type="checkbox" id="rs-shared" checked> For everyone on this server</label>' : '')
    + (share && !own ? '<p class="rs-found">Stations you add here are for everyone on this server.</p>' : '')
    + '<div class="form-err" id="rs-err" role="alert"></div></div>';
  const sh = openSheet(`<div class="sheet-title">${st ? 'Edit station' : 'Add a radio station'}</div><div class="sheet-body smart-body">${body}</div><div class="sheet-foot smart-foot"><button class="btn ghost" data-sa="cancel">Cancel</button><button class="btn light" data-sa="save">${st ? 'Save' : 'Add'}</button></div>`, {
    cancel: (b, close) => close(),
    save: async (b, close) => {
      if (busy) return;
      busy = true; b.disabled = true; err.textContent = '';
      const data = { url: url.value.trim(), name: q('#rs-name').value.trim(), genre: q('#rs-genre').value.trim(), homepage: q('#rs-home').value.trim() };
      if (!st) data.shared = isShared();
      if (checked && checked === data.url) data.skip_check = true;
      try {
        const saved = await Radio.save(data, st && st.id);
        await close();
        toast(st ? 'Saved' : `Added ${saved.name}`);
        if (!st && curPage().view !== 'radio') afterLayers(() => openPage('radio'));
      } catch (e) { err.textContent = e.message; } finally { busy = false; b.disabled = false; }
    },
  }, { tall: true });
  const q = s2 => sh.el.querySelector(s2), url = q('#rs-url'), err = q('#rs-err'), found = q('#rs-found');
  const isShared = () => (st ? st.shared : share && (!own || (q('#rs-shared') || {}).checked));
  const tryUrl = async () => {
    const u = url.value.trim(); if (!u || u === checked || (st && u === st.url)) return;
    checked = u; found.textContent = 'Trying the station…'; err.textContent = '';
    try {
      const d = await Radio.check(u, isShared());
      if (url.value.trim() !== u) return;
      found.textContent = ['Found it', d.name, d.bitrate ? d.bitrate + ' kbps' : '', d.titles ? 'sends song titles' : ''].filter(Boolean).join(' • ');
      [['#rs-name', d.name], ['#rs-genre', d.genre], ['#rs-home', d.homepage]].forEach(([k, val]) => { const f = q(k); if (val && !f.value.trim()) f.value = val; });
    } catch (e) { if (url.value.trim() === u) { found.textContent = ''; err.textContent = e.message; checked = ''; } }
  };
  url.addEventListener('change', tryUrl);
  url.addEventListener('paste', () => setTimeout(tryUrl, 0));
}
VIEWS.liked = pg => {
  const st = pg.state || (pg.state = { q: '', sort: 'recent' });
  const all = window.AX.likedAll();
  if (st.sort === 'title') all.sort((a, b) => collator.compare(a.title, b.title));
  if (st.sort === 'artist') all.sort((a, b) => collator.compare(a.artist, b.artist));
  if (st.sort === 'album') all.sort((a, b) => collator.compare(albumOf(a).title, albumOf(b).title));
  if (st.sort === 'rating') all.sort((a, b) => Ratings.get(b.id) - Ratings.get(a.id));
  const allCtx = pageCtx(pg, 'liked', '', 'Liked Songs', all.map(t => t.id), 'liked');
  const ctx = pageCtx(pg, 'liked', '', 'Liked Songs', [], 'liked');   // the filtered view you tap into
  pg.el.classList.add('liked-page');
  let h = topbar('Liked Songs', allCtx) + '<div class="wash"></div>' + heroHtml({ cover: `<div class="cover-glyph liked-art">${ic('heart-f')}</div>`, title: 'Liked Songs', sub: count(all.length, 'song') })
    + `<div class="actions">${dlBtn(allCtx)}<button class="ib" data-act="liked-sort" aria-label="Sort">${ic('sort')}</button><span class="flex1"></span>${shuffleBtn()}${playBtn(allCtx)}</div>`;
  if (all.length > 8) h += `<div class="filter-in">${ic('search')}<input type="search" placeholder="Find in Liked Songs" value="${esc(st.q)}" autocomplete="off" aria-label="Find in Liked Songs"></div>`;
  h += `<div class="rows" data-ctx="${ctx.rid}"></div>`;
  if (!all.length) h += emptyHtml('heart', 'Songs you like will appear here', 'Save songs by tapping the heart icon.');
  pg.el.innerHTML = h;
  const list = pg.el.querySelector('.rows');
  let dispose = null;
  const draw = () => {
    const nq = norm(st.q.trim());
    const ts = nq ? all.filter(t => t.s.includes(nq)) : all;
    ctx.ids = ts.map(t => t.id);
    if (dispose) dispose();
    list.innerHTML = nq && !ts.length ? `<p class="list-foot">No liked songs match “${esc(st.q)}”.</p>` : '';
    dispose = chunked(pg, list, ts.length, i => trackRow(ts[i], i));
  };
  draw();
  afterRender(pg);
  const input = pg.el.querySelector('.filter-in input');
  if (input) input.addEventListener('input', debounce(() => { st.q = input.value; draw(); }, 120));
};
VIEWS.mix = pg => {
  const m = getMix(pg.params.id);
  if (!m) { VIEWS.missing(pg); return; }
  const ctx = pageCtx(pg, 'mix', m.id, m.name, Src.mixIds(m, () => { if (pg.el.isConnected) renderPage(pg, true); }), 'mix:' + m.id);
  let h = topbar(m.name, ctx) + '<div class="wash"></div>' + heroHtml({ cover: mixCover(m), title: m.name, desc: m.desc, sub: `Made for ${esc(U.name || 'you')} • ${count(ctx.ids.length, 'song')}` })
    + `<div class="actions"><button class="ib" data-act="mix-save" data-id="${esc(m.id)}" aria-label="Save as playlist">${ic('add')}</button>${dlBtn(ctx)}<button class="ib" data-act="more-ctx" data-k="mix" data-id="${esc(m.id)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${shuffleBtn()}${playBtn(ctx)}</div>`
    + `<div class="rows" data-ctx="${ctx.rid}"></div>`;
  pg.el.innerHTML = h;
  chunked(pg, pg.el.querySelector('.rows'), ctx.ids.length, i => trackRow(L.tracks[ctx.ids[i]], i));
  afterRender(pg);
  if (S.dynColor) {
    const n = parseInt(m.cover.m1.slice(1), 16);
    pg.el.style.setProperty('--c', tone([n >> 16, (n >> 8) & 255, n & 255], .3, .25));
  }
};
/* Browse by genre, decade and folder (see Browse in core.js). */
function groupPage(pg, g, kind) {
  const ctx = pageCtx(pg, 'list', kind + ':' + g.key, g.name, g.ids, kind + ':' + g.key), rel = Browse.related(g, kind);
  let h = topbar(g.name, ctx) + '<div class="wash"></div>'
    + heroHtml({ cover: albumsCover(g.albumIds, kind === 'genre' ? 'genre' : 'calendar'), title: g.name, sub: `${kind === 'genre' ? 'Genre' : 'Decade'} • ${count(g.ids.length, 'song')} • ${count(g.artistIds.length, 'artist')}` })
    + `<div class="actions"><span class="flex1"></span>${shuffleBtn()}${playBtn(ctx)}</div>`
    + (rel.length > 1 ? `<div class="chips browse-chips">${rel.map(([x]) => `<button class="chip" data-act="open" data-k="${kind === 'genre' ? 'decade' : 'genre'}" data-id="${esc(x.key)}">${esc(x.name)}</button>`).join('')}</div>` : '')
    + shelf('Albums', g.albumIds.slice(0, 12).map(id => itAlbum(L.albums[id])), { more: g.albumIds.length > 12 ? `data-act="open" data-k="list" data-id="${kind}-albums:${esc(g.key)}"` : '' })
    + shelf('Artists', g.artistIds.slice(0, 12).map(id => itArtist(L.artists[id])))
    + `<div class="sec-h"><h2>Songs</h2></div><div class="rows" data-ctx="${ctx.rid}"></div>`;
  pg.el.innerHTML = h;
  chunked(pg, pg.el.querySelector('.rows[data-ctx]'), ctx.ids.length, i => trackRow(L.tracks[ctx.ids[i]], i));
  afterRender(pg);
  const al = g.albumIds.map(a => L.albums[a]).find(a => a.hc);
  if (al) paint(pg, al.cover);
}
VIEWS.genre = pg => { const g = Browse.genre(pg.params.id); if (g) groupPage(pg, g, 'genre'); else VIEWS.missing(pg); };
VIEWS.decade = pg => { const d = Browse.decade(pg.params.id); if (d) groupPage(pg, d, 'decade'); else VIEWS.missing(pg); };
// A folder of the music folder: its subfolders, then the songs right in it. Play plays everything inside.
VIEWS.folder = pg => {
  if (!Browse.foldersOn()) { pg.el.innerHTML = topbar('Folders') + `<div style="padding-top:80px">${emptyHtml('folder', 'Browsing by folder is turned off', 'Browsing by folder is turned off on this server.')}</div>`; return; }
  const n = Browse.folder(pg.params.id);
  if (!n || !n.total) { VIEWS.missing(pg); return; }
  const name = n.path ? n.name : 'Folders';
  const ctx = pageCtx(pg, 'list', 'folder:' + n.path, name, Browse.folderIds(n.path), 'folder:' + n.path);
  const parent = n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '';
  const up = n.path ? `<a class="lnk" data-act="open" data-k="folder" data-id="${esc(parent)}">${ic('folder', 'sm')}${esc(parent ? parent.split('/').pop() : 'Folders')}</a> • ` : '';
  let h = topbar(name, ctx) + '<div class="wash"></div>'
    + heroHtml({ cover: albumsCover(Browse.folderAlbums(n.path), 'folder'), title: name, desc: n.path ? '' : 'Your music the way it is organised in the music folder.', sub: `${up}${n.dirs.length ? count(n.dirs.length, 'folder') + ' • ' : ''}${count(n.total, 'song')}` })
    + `<div class="actions"><span class="flex1"></span>${shuffleBtn()}${playBtn(ctx)}</div>`;
  if (n.dirs.length) h += '<div class="rows fd-rows"></div>';
  const own = n.ids.length ? pageCtx(pg, 'list', 'folder:' + n.path, name, n.ids, 'folder:' + n.path) : null;
  if (own) h += `${n.dirs.length ? '<div class="sec-h"><h2>Songs in this folder</h2></div>' : ''}<div class="rows" data-ctx="${own.rid}"></div>`;
  pg.el.innerHTML = h;
  if (n.dirs.length) chunked(pg, pg.el.querySelector('.fd-rows'), n.dirs.length, i => rowHtml(itFolder(Browse.folder(n.dirs[i])), true), 40);
  if (own) chunked(pg, pg.el.querySelector('.rows[data-ctx]'), own.ids.length, i => trackRow(L.tracks[own.ids[i]], i));
  afterRender(pg);
  const al = Browse.folderAlbums(n.path).map(a => L.albums[a]).find(a => a.hc);
  if (al) paint(pg, al.cover);
};
// A playlist folder of Your Library: its playlists. Play plays them all, one after another.
VIEWS.plf = pg => {
  const f = PlFolders.get(pg.params.id);
  if (!f) { VIEWS.missing(pg); return; }
  const items = PlFolders.members(f).map(itFromKey).filter(Boolean);
  const ctx = pageCtx(pg, 'list', 'plf:' + f.id, f.name, PlFolders.ids(f.id), 'plf:' + f.id);
  pg.el.innerHTML = topbar(f.name, ctx) + '<div class="wash"></div>'
    + heroHtml({ cover: `<div class="cover-glyph">${ic('folder')}</div>`, title: f.name, sub: `Folder • ${count(items.length, 'playlist')}` })
    + `<div class="actions"><button class="ib" data-act="more-ctx" data-k="plf" data-id="${esc(f.id)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${ctx.ids.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`
    + (items.length ? '<div class="rows plf-rows"></div>' : emptyHtml('folder', 'This folder is empty', 'Open a playlist\'s menu and choose Move to folder to put it here.'));
  if (items.length) chunked(pg, pg.el.querySelector('.plf-rows'), items.length, i => rowHtml(items[i], true), 40);
  afterRender(pg);
};
// Playlist folders: put a playlist in one (or take it out), and make, rename and delete them.
function folderSheet(ck) {
  const cur = PlFolders.of(ck), list = PlFolders.list().slice().sort((a, b) => collator.compare(a.name, b.name));
  const h = { new: (b, close) => close().then(() => createFolder([ck])), out: (b, close) => { close(); PlFolders.move(ck, null); toast(`Removed from ${cur.name}`); } };
  list.forEach((f, i) => { h['f' + i] = (b, close) => { close(); if (cur && cur.id === f.id) return; PlFolders.move(ck, f.id); toast(`Moved to ${f.name}`); }; });
  openSheet(`<div class="sheet-title">Move to folder</div><div class="sheet-body">${si('new', 'plus', 'New folder')}${cur ? si('out', 'close', 'Remove from folder') : ''}`
    + list.map((f, i) => si('f' + i, cur && cur.id === f.id ? 'check' : 'folder', f.name, { on: !!cur && cur.id === f.id })).join('') + '</div>', h);
}
async function createFolder(cks = []) {
  const name = await promptDlg({ title: 'Create folder', value: 'New Folder', ok: 'Create' });
  if (!name) return;
  const r = PlFolders.create(name, cks);
  toast(r.error || (cks.length ? `Moved to ${name.trim()}` : `Created ${name.trim()}`));
}
VIEWS.downloads = pg => {
  const ts = [...Off.set].map(r => L.byRel.get(r)).filter(Boolean).sort((a, b) => collator.compare(a.artist, b.artist) || a.albumId - b.albumId || a.no - b.no);
  const ctx = pageCtx(pg, 'list', 'downloads', 'Downloads', ts.map(t => t.id), 'downloads');
  const busy = Off.queue.length + Off.active.size;
  let h = topbar('Downloads', ctx) + '<div class="wash" style="--c:13,107,59"></div>'
    + heroHtml({ cover: `<div class="cover-glyph dl-art">${ic('dl-f')}</div>`, title: 'Downloads', sub: `${count(ts.length, 'song')} available offline${busy ? ` • ${busy} downloading` : ''}` })
    + `<div class="storage-bar"><i id="st-used" style="width:0"></i></div><div class="storage-leg"><span id="st-txt">Checking storage…</span></div>`
    + (IOS_DL_NOTE ? `<p class="list-foot" style="padding-top:6px">${esc(IOS_DL_NOTE)}</p>` : '')
    + `<div class="actions">${busy ? '<button class="pill-btn" data-act="dl-cancel-all">Cancel downloads</button>' : ''}${ts.length ? '<button class="pill-btn" data-act="dl-remove-all">Remove all</button>' : ''}<span class="flex1"></span>${ts.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`;
  if (!ts.length) h += emptyHtml('dl', 'No downloads yet', 'Tap the download button on any album or playlist to listen without a connection.');
  h += '<div class="rows" data-ctx="' + ctx.rid + '"></div>';
  pg.el.innerHTML = h;
  chunked(pg, pg.el.querySelector('.rows'), ts.length, i => trackRow(ts[i], i));
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => {
    const u = e.usage || 0, q = e.quota || 1;
    const bar = pg.el.querySelector('#st-used'), txt = pg.el.querySelector('#st-txt');
    if (bar) bar.style.width = clamp(u / q * 100, 1, 100) + '%';
    if (txt) txt.textContent = `${(u / 1e9).toFixed(2)} GB used of ${(q / 1e9).toFixed(0)} GB available to this app`;
  }).catch(() => {});
};
VIEWS.list = pg => {
  const kind = pg.params.kind;
  const defs = {
    'recent-albums': ['Recently added', () => L.newestAlbums.map(id => itAlbum(L.albums[id]))],
    singles: ['Singles & EPs', () => L.newestAlbums.filter(id => ['Single', 'EP'].includes(L.albums[id].type)).map(id => itAlbum(L.albums[id]))],
    comps: ['Compilations & DJ mixes', () => L.newestAlbums.filter(id => L.albums[id].comp || COMP_RE.test(L.albums[id].name)).map(id => itAlbum(L.albums[id]))],
    artists: ['All artists', () => L.azArtists.map(id => itArtist(L.artists[id]))],
    albums: ['All albums', () => L.azAlbums.map(id => itAlbum(L.albums[id]))],
    mixes: ['Made for you', () => buildMixes().map(itMix)],
  };
  defs.genres = ['Genres', () => Browse.genres().map(itGenre)];
  defs.decades = ['Decades', () => Browse.decades().map(itDecade)];
  const m = /^(genre|decade)-albums:(.+)$/.exec(kind || ''), g = m && (m[1] === 'genre' ? Browse.genre(m[2]) : Browse.decade(m[2]));
  if (g) defs[kind] = [`${g.name}: albums`, () => g.albumIds.map(id => itAlbum(L.albums[id]))];
  const d = defs[kind];
  if (!d) { VIEWS.missing(pg); return; }
  const items = d[1]();
  const grid = ['mixes', 'genres', 'decades'].includes(kind);
  pg.el.innerHTML = topbar(d[0]) + `<div class="hero" style="padding-bottom:6px"><h1 class="hero-title">${esc(d[0])}</h1><div class="hero-sub">${nf(items.length)} items</div></div><div class="${grid ? 'lib-grid' : 'rows'}"></div>`;
  chunked(pg, pg.el.querySelector(grid ? '.lib-grid' : '.rows'), items.length, i => grid ? cardHtml(items[i]) : rowHtml(items[i], true), 50);
};

/* Settings, equaliser & profile */
const setRow = ({ act, title, sub, val, tog, chev, danger, attrs: extra = '' }) => `<div class="set-row" ${act ? `data-act="${act}"` : ''} ${extra} ${tog != null ? `role="switch" aria-checked="${!!tog}"` : 'role="button"'}><div class="meta"><div class="t"${danger ? ' style="color:var(--danger)"' : ''}>${esc(title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>${val != null ? `<span class="val"${val.attr || ''}>${esc(val.text != null ? val.text : val)}</span>` : ''}${tog != null ? `<span class="tog${tog ? ' on' : ''}" aria-hidden="true"></span>` : ''}${chev ? ic('back', 'chev') : ''}</div>`;
// Settings: a short list of sections, each opening a page of its own (settings with params.sec). Inside a section,
// related rows sit together in a card under a small heading.
const setGroup = (title, rows) => rows ? `${title ? `<div class="set-gh">${esc(title)}</div>` : ''}<div class="set-card">${rows}</div>` : '';
function settingsSections() {
  const accent = (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '').trim().toLowerCase();
  const eqLabel = S.eqOn ? (EQ_PRESETS[S.eqPreset] ? EQ_PRESETS[S.eqPreset][0] : 'Custom') : 'Off';
  const px = window.AX.Plugins, extras = px ? px.menuItems() : [], F = U.token && SITE.features ? SITE.features : {};
  const T = {};   // key -> [label, icon, summary, html]
  T.account = ['Account', 'person', U.token ? '@' + U.username : 'Not logged in',
    setGroup('Personal', setRow({ act: 'switch-profile', title: 'Listening profiles', sub: `Active: ${Profiles.current().name}`, chev: true })
      + setRow({ act: 'edit-taste', title: 'Music taste', sub: Taste.has() ? `${count((Taste.get().genres || []).length, 'genre')} • ${count((Taste.get().artists || []).length, 'favorite artist')}` : 'Pick favorite genres & artists', chev: true })
      + (U.token && !Profiles.isSecondary() && feat('avatars') ? setRow({ act: 'edit-profile', title: 'Edit profile', sub: 'Name and picture', chev: true }) : ''))
    + (U.token ? setGroup('Sign-in & security', (Profiles.isSecondary() ? '' : setRow({ act: 'change-pw', title: U.passwordLogin ? 'Change password' : 'Set a password', sub: U.passwordLogin ? '' : 'You sign in with Discord. Add a password too.', chev: true }))
        + setRow({ act: 'devices-signed', title: 'Signed-in devices', sub: "Sign out devices you don't use", chev: true })
        + (QuickSignIn.on() ? setRow({ act: 'qs-approve', title: 'Sign in a device', sub: 'Enter the code a TV, computer or phone shows', chev: true }) : ''))
      + setGroup('Your data', setRow({ act: 'export-data', title: 'Download your data', sub: 'Your profile, likes, playlists and history', chev: true })
        + setRow({ act: 'delete-account', title: 'Delete account', sub: 'Permanently remove your account', danger: true }))
      : setGroup('', setRow({ act: 'nav', attrs: 'data-view="profile"', title: 'Log in or sign up', sub: 'Sync likes, playlists and history', chev: true })))];
  T.playback = ['Playback', 'play', 'Autoplay, shuffle, sleep timer',
    setGroup('', setRow({ act: 'set-autoplay', title: 'Autoplay', sub: 'Keep listening to similar songs when your music ends', tog: S.autoplay })
      + setRow({ act: 'set-smartshuffle', title: 'Smarter shuffle', sub: 'Spread out artists, play often-skipped songs less', tog: S.smartShuffle })
      + setRow({ act: 'sleep', title: 'Sleep timer', val: { text: sleepLabel(), attr: ' data-sleep-val' } }))
    + setGroup('Between songs', (IOS || D.els.length !== 2 ? '' : setRow({ act: 'set-xf', title: 'Crossfade', sub: 'Blend the end of one song into the next', val: xfLabel() })
        + setRow({ act: 'set-gapless', title: 'Gapless playback', sub: 'Albums and DJ mixes flow without silence', tog: S.gapless !== false }))
      + (feat('smart') ? setRow({ act: 'set-smart', title: 'Smart transitions', sub: 'Skip silence between songs and let albums flow', tog: S.smart !== false })
      + (IOS ? '' : setRow({ act: 'set-matchvol', title: 'Match volume between songs', sub: 'Bring loud recordings down to the rest', tog: !!S.matchVol })) : ''))
    + setGroup('', setRow({ act: 'devices', title: 'Connect to a device', sub: 'Move playback between your phones and computers', chev: true }))];
  T.audio = ['Audio', 'volume', 'Quality, equalizer, volume',
    (SITE.features && SITE.features.transcoding ? setGroup('Streaming quality', setRow({ act: 'quality', attrs: 'data-cell=""', title: 'On Wi-Fi', val: QUALITIES[S.quality] || QUALITIES.original, chev: true })
      + setRow({ act: 'quality', attrs: 'data-cell="1"', title: 'On mobile data', val: S.cellQuality ? QUALITIES[S.cellQuality] : 'Same as Wi-Fi', chev: true })) : '')
    + setGroup('Sound', setRow({ act: 'nav', attrs: 'data-view="eq"', title: 'Equalizer', val: eqLabel, chev: true })
      + setRow({ act: 'set-normalize', title: 'Volume normalization', sub: 'Even out loudness between songs', tog: S.normalize })
      + setRow({ act: 'set-boost', title: 'Volume boost', sub: 'Louder output for quiet tracks', val: Math.round(S.boost * 100) + '%' }))
    + (IOS ? `<p class="list-foot">${esc(IOS_FX_NOTE)}</p>` : '')];
  T.display = ['Appearance', 'image', 'Accent colour, colourful pages',
    setGroup('Accent colour', `<div class="swatches">${ACCENTS.map(c => `<button class="sw${c === accent ? ' on' : ''}" style="background:${c}" data-act="set-accent" data-c="${c}" aria-label="Accent ${c}"></button>`).join('')}<label class="sw custom" aria-label="Custom colour"><input type="color" value="${/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#1ed760'}"></label></div>`)
    + setGroup('', setRow({ act: 'set-dyncolor', title: 'Colourful pages', sub: 'Tint pages with album artwork colours', tog: S.dynColor })
      + (feat('waveform') ? setRow({ act: 'set-wave', title: 'Waveform seek bar', sub: 'Show the shape of the song', tog: S.wave !== false }) : ''))];
  let priv = '';
  if (socialOn()) {
    const ss = Social.me.settings || {};
    priv += setGroup('Friends', setRow({ act: 'set-share-activity', title: 'Share what I listen to', sub: 'Friends see what you play and played recently', tog: ss.share_activity !== false })
      + setRow({ act: 'set-discoverable', title: 'Let people find me by name', sub: 'When off, only your exact username finds you', tog: ss.discoverable !== false })
      + setRow({ act: 'blocked-list', title: 'Blocked people', val: String((Social.me.blocked || []).length), chev: true }));
  }
  if (chatOn()) {
    const labels = { ready: 'On for this phone', none: 'Not turned on yet', locked: 'Locked on this phone', unsupported: 'Needs an HTTPS connection', off: '…' };
    priv += setGroup('Private messages', setRow({ act: 'nav', attrs: 'data-view="messages"', title: 'End-to-end encryption', sub: labels[E2EE.state] || '', chev: true })
      + (E2EE.state === 'ready' ? setRow({ act: 'rk-show', title: 'Recovery key', sub: 'Unlocks your messages on a new device', chev: true }) + setRow({ act: 'rk-new', title: 'Make a new recovery key', sub: 'The old one stops working', chev: true }) : '')
      + (E2EE.state === 'ready' || E2EE.state === 'locked' ? setRow({ act: 'e2ee-reset', title: 'Reset private messages', sub: "Earlier messages can't be read afterwards", danger: true }) : ''));
  }
  if (priv) T.social = ['Privacy & social', 'shield', 'Friends, messages, blocking', priv];
  let conn = '';
  if (U.token && (featOn('discord_login') || featOn('discord_presence'))) conn += setGroup('Discord',
    (featOn('discord_login') ? setRow({ act: U.discord ? 'discord-unlink' : 'discord-link', title: U.discord ? `Connected as @${U.discord.username}` : 'Connect Discord', sub: U.discord ? 'Tap to disconnect' : 'Sign in with Discord too', chev: true }) : '')
    + (featOn('discord_presence') ? setRow({ act: 'presence-setup', title: 'Show what I play on Discord', sub: U.presence ? 'On, using the helper on your computer' : 'Needs a small helper on your computer', chev: true }) : ''));
  if (U.token) conn += setGroup('Other apps & services', (F.linked_accounts ? setRow({ act: 'linked-accounts', title: 'Connected music accounts', sub: 'Spotify, YouTube Music, Last.fm or ListenBrainz', chev: true }) : '')
    + setRow({ act: 'import-url', title: 'Import / sync playlist link', sub: 'M3U8, Deezer, Spotify or YouTube', chev: true })
    + (F.scrobbling ? setRow({ act: 'scrobbling', title: 'Scrobbling', sub: 'ListenBrainz or Last.fm', chev: true }) : '')
    + (F.subsonic ? setRow({ act: 'subsonic', title: 'Subsonic-compatible apps', sub: 'Symfonium, Substreamer, play:Sub and more', chev: true }) : ''));
  { const o = appOffer(); if (o && o.kind !== 'windows') conn += setGroup('App', setRow({ act: 'install-app', title: o.kind === 'ios' ? 'Add to Home Screen' : o.name + (o.version ? ` ${o.version}` : ''),
      sub: o.kind === 'ios' ? 'Open the player like an app, full screen' : o.kind === 'android' ? 'Background play, downloads, lock-screen controls' : 'Open the player like any other app', chev: true })); }
  if (conn) T.connections = ['Connections', 'external', 'Discord, other apps, imports', conn];
  T.storage = ['Devices & storage', 'devices', `${count(Off.set.size, 'song')} downloaded`,
    setGroup('', setRow({ act: 'rename-device', title: 'Device name', sub: 'How this phone appears in Connect', val: Connect.name }))
    + setGroup('Storage', setRow({ act: 'nav', attrs: 'data-view="downloads"', title: 'Downloads', sub: `${count(Off.set.size, 'song')} saved for offline listening`, chev: true })
      + setRow({ act: 'clear-cache', title: 'Clear cached data', sub: 'Refetch the library and artwork colours. Downloads are kept.' })
      + setRow({ act: 'dl-remove-all', title: 'Remove all downloads', danger: true }))];
  T.modes = ['Listening modes', 'tune', 'Car, TV, jukebox, Vibe Tuner',
    setGroup('', setRow({ act: 'car-mode', title: 'Car Mode', sub: 'Big driving controls, screen stays on', chev: true })
      + setRow({ act: 'tv-mode', title: 'TV / Couch Mode', sub: 'Big-screen player with synced lyrics', chev: true })
      + (U.token ? setRow({ act: 'jukebox', title: 'Living-room jukebox', sub: 'Guests scan a QR code to add & upvote songs', chev: true }) : ''))
    + setGroup('Discover', setRow({ act: 'vibe-tuner', title: 'Vibe Tuner', sub: 'Pick a mood or dial in energy and pace', chev: true })
      + (feat('radar') ? setRow({ act: 'release-radar', title: 'Release Radar', sub: 'New releases from your artists', chev: true }) : '')
      + (U.token && feat('stats') && window.AX.Stats ? setRow({ act: 'stats', title: 'Your stats', chev: true }) : ''))
    + (extras.length ? setGroup('Extras', extras.map((m, i) => setRow({ act: 'px-menu', attrs: `data-i="${i}"`, title: m.label, chev: true })).join('')) : '')];
  const plug = px ? px.settingsHtml() : '';
  if (plug) T.plugins = ['Plugins', 'grid', 'Settings from plugins', plug];
  T.about = ['About', 'logo', `Axdio ${SITE.app_version || ''}`.trim(),
    setGroup('', setRow({ act: 'screen-info', title: 'Version', val: `Axdio ${SITE.app_version || '—'}` })
      + setRow({ title: 'Library', val: `${nf(L.tracks.length)} songs` })
      + setRow({ act: 'desktop-site', title: 'Switch to desktop site', chev: true }))
    + `<div style="display:flex;justify-content:center;gap:16px;padding:14px 16px 0;font-size:13px"><a class="muted" href="/privacy" target="_blank" rel="noopener">Privacy Policy</a><a class="muted" href="/terms" target="_blank" rel="noopener">Terms of Service</a></div>`
    + `<a class="set-credit" href="${esc(CREDIT.url)}" target="_blank" rel="noopener">${esc(CREDIT.text)}</a>`];
  return T;
}
VIEWS.settings = pg => {
  const T = settingsSections(), sec = pg.params && pg.params.sec, px = window.AX.Plugins;
  let h;
  if (sec && T[sec]) {
    h = topbar(T[sec][0]) + `<div class="hero" style="padding-bottom:0"><h1 class="hero-title">${esc(T[sec][0])}</h1></div><div class="set-page">${T[sec][3]}</div>`;
  } else {
    h = topbar('Settings') + `<div class="hero" style="padding-bottom:0"><h1 class="hero-title">Settings</h1></div><div class="set-page">`
      + `<div class="set-card"><div class="set-row" data-act="nav" data-view="profile">${avatarHtml()}<div class="meta"><div class="t">${esc(U.token ? U.name || U.username : Profiles.current().name)}</div><div class="s">${U.token ? 'View profile' : 'Log in to sync likes, playlists and history'}</div></div>${ic('back', 'chev')}</div></div>`
      + `<div class="set-card">${Object.entries(T).map(([k, [l, i, sum]]) => `<div class="set-row set-nav" data-act="set-sec" data-sec="${k}" role="button"><span class="set-ic">${ic(i)}</span><div class="meta"><div class="t">${esc(l)}</div>${sum ? `<div class="s">${esc(sum)}</div>` : ''}</div>${ic('back', 'chev')}</div>`).join('')}</div>`
      + (U.token ? `<div class="sheet-foot" style="padding-top:20px"><button class="btn light" data-act="logout">Log out</button></div>` : '')
      + '</div>';
  }
  pg.el.innerHTML = h;
  const color = pg.el.querySelector('input[type=color]');
  if (color) color.addEventListener('change', () => setAccent(color.value));
  if (px && sec === 'plugins') px.mount(pg.el);
};
VIEWS.eq = pg => {
  pg.el.innerHTML = topbar('Equalizer') + `<div class="hero" style="padding-bottom:4px"><h1 class="hero-title">Equalizer</h1></div>`
    + setRow({ act: 'eq-toggle', title: 'Equalizer', sub: 'Applies to everything you play on this device', tog: S.eqOn })
    + `<div class="chips">${EQ_OUTPUTS.map(([k, l]) => `<button class="chip${(S.eqOutput || 'default') === k ? ' on' : ''}" data-act="eq-output" data-o="${k}">${l}</button>`).join('')}</div>`
    + `<div class="chips">${Object.entries(EQ_PRESETS).map(([k, [l]]) => `<button class="chip${S.eqPreset === k ? ' on' : ''}" data-act="eq-preset" data-p="${k}">${l}</button>`).join('')}${S.eqPreset === 'custom' ? '<button class="chip on">Custom</button>' : ''}</div>`
    + `<div class="eq-wrap${S.eqOn ? '' : ' disabled'}"><svg class="eq-svg" viewBox="0 0 320 190" preserveAspectRatio="none"></svg><div class="eq-labels">${EQ_BANDS.map(f => `<span>${f >= 1000 ? f / 1000 + 'k' : f}</span>`).join('')}</div></div>`
    + `<p class="list-foot">Drag the points to shape the sound.</p>`
    + `<div class="set-sec">Volume boost</div><div class="seg">${[1, 1.5, 2, 3, 4, 6].map(v => `<button class="${S.boost === v ? 'on' : ''}" data-act="boost" data-v="${v}">${v * 100}%</button>`).join('')}</div>`
    + setRow({ act: 'set-normalize', title: 'Volume normalization', sub: 'Even out loudness between songs', tog: S.normalize })
    + (IOS ? `<p class="list-foot">${esc(IOS_FX_NOTE)}</p>` : '');
  const svg = pg.el.querySelector('.eq-svg');
  const W = 320, Hh = 190, pad = 16, xs = EQ_BANDS.map((_, i) => pad + i * (W - 2 * pad) / (EQ_BANDS.length - 1));
  const yOf = g => Hh / 2 - g / 12 * (Hh / 2 - 14);
  const draw = () => {
    const pts = S.eq.map((g, i) => [xs[i], yOf(g)]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    svg.innerHTML = [0, .25, .5, .75, 1].map(f => `<line class="grid${f === .5 ? ' zero' : ''}" x1="0" x2="${W}" y1="${14 + f * (Hh - 28)}" y2="${14 + f * (Hh - 28)}"/>`).join('')
      + `<path class="area" d="${d} L${xs[xs.length - 1]},${Hh} L${xs[0]},${Hh} Z"/><path class="curve" d="${d}"/>`
      + pts.map(p => `<circle class="knob" cx="${p[0]}" cy="${p[1]}" r="9"/>`).join('');
  };
  draw();
  let band = -1;
  const setFrom = e => {
    const r = svg.getBoundingClientRect(), y = (e.clientY - r.top) / r.height * Hh;
    setEqBand(band, Math.round(clamp((Hh / 2 - y) / (Hh / 2 - 14) * 12, -12, 12) * 2) / 2);
    draw();
  };
  svg.addEventListener('pointerdown', e => {
    if (!S.eqOn) return;
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    band = xs.reduce((b, v, i) => Math.abs(v - x) < Math.abs(xs[b] - x) ? i : b, 0);
    svg.setPointerCapture(e.pointerId);
    $$('[data-act="eq-preset"]', pg.el).forEach(b => b.classList.remove('on'));
    setFrom(e);
  });
  svg.addEventListener('pointermove', e => { if (band >= 0) setFrom(e); });
  const end = () => { if (band >= 0) { band = -1; saveS(); } };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
};
// Came from a party invite: the party comes first, the taste questions can wait for another visit.
const partyInvite = () => !!(window.AX.Party && window.AX.Party.fromInvite);
function signedIn(who) {
  toast(`Welcome, ${who}!`);
  refreshAll();
  Social.start();
  if (window.AX.Party) window.AX.Party.start();
  approvePending();
  if (Taste.needsOnboarding() && !partyInvite()) setTimeout(() => tasteSheet({ onboarding: true }), 450);
}
// Sign in a device (Settings, or the QR code another device shows, which opens /link here).
function approveSheet(secret) {
  const sh = openSheet('<div class="sheet-title">Sign in a device</div><div class="sheet-body qs-box" style="padding:0 16px 16px"></div>');
  QuickSignIn.approve(sh.el.querySelector('.qs-box'), { secret, close: sh.close, cls: { primary: 'btn primary', ghost: 'btn ghost' } });
}
function approvePending() {
  if (!QuickSignIn.pending()) return;
  if (!QuickSignIn.on()) { QuickSignIn.take(); return; }
  if (U.token) { approveSheet(QuickSignIn.take()); return; }
  if (document.getElementById('ax-gate')) return;   // the private server's sign-in comes first
  openPage('profile', { mode: 'login' });
  toast('Log in here first, then approve the other device');
}
VIEWS.profile = pg => {
  if (!U.token) {
    const reg = SITE.registration || 'open';
    const st = pg.state || (pg.state = { mode: (pg.params && pg.params.mode) || 'login' });
    if (reg === 'closed') st.mode = 'login';
    const r = st.mode === 'register';
    pg.el.innerHTML = topbar('Account') + `<div class="prof-hero">${avatarHtml('lg')}<h1>${r ? 'Create your account' : 'Welcome back'}</h1><div class="muted">${r && reg === 'invite' ? 'Sign-ups here need an invite code from the admin.' : 'Sync liked songs, playlists and history across devices.'}</div></div>`
      + `<div class="auth-card">${reg !== 'closed' ? `<div class="seg" style="margin:0 0 6px"><button class="${r ? '' : 'on'}" data-act="auth-mode" data-m="login">Log in</button><button class="${r ? 'on' : ''}" data-act="auth-mode" data-m="register">Sign up</button></div>` : ''}${discordButton(r ? 'Sign up with Discord' : 'Continue with Discord')}`
      + `<form id="auth-form" novalidate>${r ? '<label class="lbl" for="au-name">Display name</label><input class="input" id="au-name" autocomplete="nickname">' : ''}<label class="lbl" for="au-user">Username</label><input class="input" id="au-user" autocomplete="username" autocapitalize="off" spellcheck="false" required><label class="lbl" for="au-pass">Password</label><input class="input" id="au-pass" type="password" autocomplete="${r ? 'new-password' : 'current-password'}" required>`
      + (r && reg === 'invite' ? `<label class="lbl" for="au-invite">Invite code</label><input class="input" id="au-invite" value="${esc(pendingInvite())}" autocapitalize="characters" spellcheck="false" placeholder="ABCD-1234">` : '')
      + `<div class="form-err" id="au-err" role="alert"></div><button class="btn primary block" type="submit">${r ? 'Sign up' : 'Log in'}</button></form>`
      + (r ? '' : QuickSignIn.button())
      + (reg === 'closed' ? '<p class="muted" style="margin-top:14px;font-size:13px;text-align:center">Accounts on this server are created by the admin.</p>' : '') + '</div>';
    const form = pg.el.querySelector('#auth-form');
    const qs = pg.el.querySelector('[data-qs-start]');
    if (qs) qs.onclick = () => {
      const hero = pg.el.querySelector('.prof-hero');
      hero.querySelector('h1').textContent = 'Sign in with another device';
      hero.querySelector('.muted').remove();
      QuickSignIn.wait(pg.el.querySelector('.auth-card'), { back: () => renderPage(pg), done: signedIn });
    };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const u = form.querySelector('#au-user').value.trim(), p = form.querySelector('#au-pass').value, n = form.querySelector('#au-name'), inv = form.querySelector('#au-invite');
      const err = form.querySelector('#au-err'), btn = form.querySelector('button[type=submit]');
      if (!u || !p) { err.textContent = 'Enter your username and password.'; return; }
      if (r && p.length < minPassword()) { err.textContent = `Use at least ${minPassword()} characters for your password.`; return; }
      btn.disabled = true; err.textContent = '';
      try { signedIn(await signIn(u, p, r, n ? n.value.trim() : '', inv ? inv.value.trim().toUpperCase() : undefined)); }
      catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    });
    return;
  }
  const plays = U.history.reduce((s, h) => s + h.count, 0);
  let h = topbar(U.name || U.username) + `<div class="wash"></div><div class="prof-hero">${feat('avatars') && !Profiles.isSecondary() ? `<button class="prof-av" data-act="edit-profile" aria-label="Edit profile">${avatarHtml('lg')}</button>` : avatarHtml('lg')}<h1>${esc(U.name || U.username)}</h1><div class="muted">${Profiles.isSecondary() ? 'Listening profile · ' : ''}@${esc(U.username)}</div>`
    + `<div class="prof-stats"><div><b>${nf(Object.keys(U.playlists).length)}</b><span>PLAYLISTS</span></div><div><b>${nf(window.AX.likedCount())}</b><span>LIKED</span></div><div><b>${nf(U.follows.length)}</b><span>FOLLOWING</span></div><div><b>${nf(plays)}</b><span>PLAYS</span></div></div>`
    + `<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:10px">${feat('avatars') && !Profiles.isSecondary() ? '<button class="pill-btn" data-act="edit-profile">Edit profile</button>' : ''}${socialOn() && !Profiles.isSecondary() ? `<button class="pill-btn soc" data-act="nav" data-view="friends">Friends${(Social.me.friends || []).length ? ' · ' + Social.me.friends.length : ''}<span class="soc-badge" data-b="req"></span></button>` : ''}<button class="pill-btn" data-act="nav" data-view="settings">${ic('gear', 'sm')} Settings</button></div></div>`;
  const tops = topArtists(10);
  h += shelf('Top artists this month', tops.map(itArtist), { kicker: 'Only visible to you' });
  const recentIds = uniq(U.history.map(x => L.byRel.get(x.rel_path)).filter(Boolean).map(t => t.id)).slice(0, 5);
  if (recentIds.length) { const ctx = pageCtx(pg, 'list', 'history', 'Recently played', recentIds); h += `<div class="sec-h"><h2>Recently played</h2><button class="more" data-act="nav" data-view="recent">Show all</button></div>${trackList(ctx)}`; }
  const pls = Object.keys(U.playlists);
  if (pls.length) h += `<div class="sec-h"><h2>Playlists</h2></div>` + pls.map(n => rowHtml(itPlaylist(n), true)).join('');
  const followed = U.follows.map(k => L.artistByKey.get(k)).filter(Boolean);
  h += shelf('Following', followed.map(itArtist));
  h += `<div class="sheet-foot" style="padding-top:28px"><button class="btn light" data-act="logout">Log out</button></div>`;
  pg.el.innerHTML = h;
  // The header takes its colour from the profile photo, else from the top artist.
  if (U.avatar && S.dynColor) dominant(U.avatar).then(c => { if (c) pg.el.style.setProperty('--c', tone(c, .3, .25)); });
  else if (tops[0]) paint(pg, tops[0].cover);
};

/* ======================================================================
   9b. Friends, activity, collaborative playlists & private messages
       (data, polling and encryption live in web/app/social.js)
   ====================================================================== */
const { Social, Chat, E2EE, REACTIONS, attachment, attachTrack, attachAlbum, attachArtist, personAvatar, ago, agoText, previewText, Collab, itCollab } = window.AX;
const socialOn = () => !!U.token && feat('social');
const chatOn = () => socialOn() && feat('chat');
const collabOn = () => socialOn() && feat('collab');
const cardOf = name => Social.cards.get(name) || { username: name, display_name: name, avatar: '' };
const firstName = s => String(s || '').split(' ')[0];
const unreadCount = () => Chat.ready ? Chat.unreadTotal() : (Social.pulse && Social.pulse.unread) || 0;
const chatBtn = () => chatOn() ? `<button class="hb soc" data-act="nav" data-view="messages" aria-label="Messages">${ic('chat')}<span class="soc-badge" data-b="chat"></span></button>` : '';
function socialBadges() {
  const n = unreadCount(), r = (Social.me.incoming || []).length;
  $$('.soc-badge[data-b="chat"]').forEach(b => { b.textContent = n > 99 ? '99+' : n || ''; });
  $$('.soc-badge[data-b="req"]').forEach(b => { b.textContent = r || ''; });
}
const lastUnread = new Map();
function onSocial(what, data) {
  socialBadges();
  const pg = curPage();
  if (what === 'link-request') { linkRequestDialog(data); return; }
  if (what === 'thread') { if (pg && pg.view === 'thread' && pg.params.c === data) updateThread(pg); return; }
  if (what === 'chats') {
    if (!Chat.seenOnce) { Chat.seenOnce = true; Chat.list.forEach(c => lastUnread.set(c.id, c.unread || 0)); }
    else for (const c of Chat.list) {
      if (c.unread > (lastUnread.get(c.id) || 0) && c.preview && !c.preview.mine && !(pg && pg.view === 'thread' && pg.params.c === c.id) && !document.hidden)
        toast(`${Chat.title(c)}: ${previewText(c)}`, { action: 'Open', onAction: () => afterLayers(() => openPage('thread', { c: c.id })) });
      lastUnread.set(c.id, c.unread || 0);
    }
    if (pg && pg.view === 'thread') updateThread(pg);
    markDirty(['messages'], true);
    return;
  }
  const views = { friends: ['friends', 'user', 'profile', 'home', 'settings'], activity: ['home', 'friends'], e2ee: ['messages', 'thread', 'settings'] }[what];
  if (views) markDirty(views, true);
}

/* --- Home: what friends are playing --- */
function friendsShelf() {
  if (!socialOn()) return '';
  if (now() - Social.activityAt > 60000) Social.loadActivity();
  const items = Social.activity.filter(a => a.now).slice(0, 12);
  if (!items.length) return '';
  return `<div class="sec-h"><h2>Friends are listening to</h2><button class="more" data-act="nav" data-view="friends">See all</button></div><div class="shelf" tabindex="0">${items.map(a => {
    Social.regSong(a.now, a.username);
    const t = L.byRel.get(a.now.rel), title = t ? t.title : a.now.title, cov = t ? coverUrl(t.rel) : coverUrl(a.now.cover || a.now.rel);
    return `<div class="card fr-card" data-act="fa-play" data-rel="${esc(a.now.rel)}" data-u="${esc(a.username)}"><div class="card-img">${img(cov)}</div><span class="fr-av">${personAvatar(a)}${a.now.live ? '<i class="live"></i>' : ''}</span><div class="card-t ell">${esc(title)}</div><div class="card-s ell">${esc(firstName(a.display_name))} • ${a.now.live ? 'now' : ago(a.now.t * 1000)}</div></div>`;
  }).join('')}</div>`;
}

/* --- Friends --- */
function personRow(c, tail, sub) {
  return `<div class="row pr-row"><div class="pr-hit" data-act="open-user" data-u="${esc(c.username)}">${personAvatar(c, 'pr-av')}<div class="meta"><div class="t">${esc(c.display_name)}</div><div class="s"><span>${sub || '@' + esc(c.username)}</span></div></div></div>${tail || ''}</div>`;
}
function stateTail(c, state) {
  const u = esc(c.username), b = (a, label, cls = 'ghost') => `<button class="btn ${cls} sm" data-act="friend-act" data-a="${a}" data-u="${u}">${label}</button>`;
  if (state === 'friend') return `<button class="row-act" data-act="friend-more" data-u="${u}" aria-label="More">${ic('more-v', 'md')}</button>`;
  if (state === 'incoming') return `<div class="pr-btns">${b('accept', 'Accept', 'light')}<button class="row-act" data-act="friend-act" data-a="decline" data-u="${u}" aria-label="Decline">${ic('close', 'md')}</button></div>`;
  if (state === 'outgoing') return b('cancel', 'Requested');
  if (state === 'blocked') return b('unblock', 'Unblock');
  return b('request', 'Add', 'light');
}
VIEWS.friends = pg => {
  if (!socialOn()) { pg.el.innerHTML = topbar('Friends') + `<div style="padding-top:calc(var(--sat) + 70px)">${emptyHtml('people', 'Friends', U.token ? 'Friends are turned off on this server.' : 'Log in to add friends and see what they play.')}</div>`; return; }
  const st = pg.state || (pg.state = { tab: pg.params.tab || 'friends', q: '', seq: 0 });
  const inc = Social.me.incoming || [], out = Social.me.outgoing || [], friends = Social.friends();
  const tabs = [['friends', 'Friends'], ['requests', `Requests${inc.length ? ' · ' + inc.length : ''}`], ['find', 'Find people']];
  let h = topbar('Friends') + `<div class="hero" style="padding-bottom:4px"><h1 class="hero-title">Friends</h1></div><div class="chips">${tabs.map(([k, l]) => `<button class="chip${st.tab === k ? ' on' : ''}" data-act="fr-tab" data-t="${k}">${l}</button>`).join('')}</div><div class="rows">`;
  if (st.tab === 'friends') {
    if (friends.length && window.AX.Notes) h += window.AX.Notes.strip();
    const act = new Map(Social.activity.map(a => [a.username, a.now]));
    const parties = new Map(Social.activity.filter(a => a.party).map(a => [a.username, a.party]));
    if (now() - Social.activityAt > 60000) Social.loadActivity();
    h += friends.length ? friends.map(c => { const n = act.get(c.username), t = n && L.byRel.get(n.rel), pty = parties.get(c.username);
      const title = t ? t.title : (n && n.title), artist = t ? t.artist : (n && n.artist);
      return personRow(c, pty ? `<button class="btn primary sm" data-act="party-join" data-id="${esc(pty.id)}">Join</button>` : stateTail(c, 'friend'),
        pty ? `In ${esc(pty.name)}` : n && title ? `${n.live ? '▶ ' : ''}${esc(title)}${artist ? ` • ${esc(artist)}` : ''}` : ''); }).join('')
      : emptyHtml('people', 'No friends yet', 'Find people on this server by their name or username.', '<button class="btn light" data-act="fr-tab" data-t="find">Find people</button>');
  } else if (st.tab === 'requests') {
    if (inc.length) h += `<div class="set-sec">Waiting for you</div>` + inc.map(c => personRow(c, stateTail(c, 'incoming'))).join('');
    if (out.length) h += `<div class="set-sec">Sent</div>` + out.map(c => personRow(c, stateTail(c, 'outgoing'))).join('');
    if (!inc.length && !out.length) h += `<p class="list-foot">No requests right now.</p>`;
  } else h += `<div class="filter-in" style="margin:6px 16px 10px">${ic('search')}<input type="search" id="fr-q" placeholder="Name or username" autocomplete="off" autocapitalize="off" value="${esc(st.q)}"></div><div id="fr-res"></div>`;
  pg.el.innerHTML = h + '</div>';
  const q = pg.el.querySelector('#fr-q');
  if (q) {
    const draw = async () => {
      const box = pg.el.querySelector('#fr-res'), s = ++st.seq; st.q = q.value.trim();
      if (st.q.length < 2) { box.innerHTML = '<p class="list-foot">Type at least two letters.</p>'; return; }
      const users = await Social.search(st.q).catch(() => []);
      if (s !== st.seq) return;
      box.innerHTML = users.length ? users.map(c => personRow(c, stateTail(c, c.state))).join('') : '<p class="list-foot">No one found. People can hide from search; you can still find them by their exact username.</p>';
    };
    q.addEventListener('input', debounce(draw, 250));
    draw();
    pg.afterShow = () => q.focus();
  }
};
VIEWS.user = pg => {
  const u = String(pg.params.u || '').toLowerCase();
  if (!socialOn() || !u) { VIEWS.missing(pg); return; }
  pg.el.innerHTML = topbar('') + `<div style="padding-top:calc(var(--sat) + 90px);text-align:center"><span class="spin-sm"></span></div>`;
  Social.profile(u).then(pr => {
    if (!pg.el.isConnected) return;
    const state = pr.state;
    const artCovers = pr.top_artist_covers || {};
    const topCards = (pr.top_artists || []).map(n => {
      const ar = L.artistByKey.get(String(n).toLowerCase());
      if (ar && !ar.ext && ar.trackIds.length) return itArtist(ar);
      const cov = artCovers[n] || '';
      return { k: 'fa-artist', id: n, u: pr.username, title: n, sub: 'Artist', cover: img(cov ? coverUrl(cov, 384) : PH), circle: true, ext: Src.FRIEND };
    });
    const ritems = pr.recent_items || {};
    const recent = uniq((pr.recent || []).map(r => L.byRel.get(r) || (ritems[r] ? Src.track(ritems[r]) : null)).filter(Boolean).map(t => t.id)).slice(0, 10);
    let h = topbar(pr.display_name) + `<div class="wash"></div><div class="prof-hero">${personAvatar(pr, 'lg')}<h1>${esc(pr.display_name)}</h1><div class="muted">@${esc(pr.username)} • ${count(pr.friends || 0, 'friend')}${pr.mutual ? ` • ${count(pr.mutual, 'mutual friend')}` : ''}</div><div style="display:flex;gap:10px;margin-top:14px">`
      + (state === 'friend' ? `<button class="pill-btn on" data-act="friend-more" data-u="${esc(u)}">Friends</button>${chatOn() ? `<button class="pill-btn" data-act="dm" data-u="${esc(u)}">Message</button>` : ''}` : stateTail(pr, state)) + `</div></div>`;
    if (pr.now) {
      Social.regSong(pr.now, pr.username);
      const t = L.byRel.get(pr.now.rel);
      const title = t ? t.title : pr.now.title, artist = t ? t.artist : pr.now.artist;
      const cov = t ? coverUrl(t.rel, 96) : coverUrl(pr.now.cover || pr.now.rel, 96);
      const aid = pr.now.item && pr.now.item.artist_id ? pr.now.item.artist_id : '', asrc = aid && pr.now.item.src ? pr.now.item.src : '';
      const artistHtml = artist
        ? `<a class="lnk" data-act="fa-artist" data-artist="${esc(artist)}" data-u="${esc(pr.username)}"${asrc ? ` data-src="${esc(asrc)}" data-aid="${esc(aid)}"` : ''}>${esc(artist)}</a>`
        : '';
      h += `<div class="sec-h"><h2>${pr.now.live ? 'Listening now' : 'Last played'}</h2></div><div class="rows"><div class="row" data-act="fa-play" data-rel="${esc(pr.now.rel)}" data-u="${esc(pr.username)}"><div class="row-art">${img(cov)}</div><div class="meta"><div class="t">${esc(title)}</div><div class="s"><span>${artistHtml}${artistHtml ? ' • ' : ''}${pr.now.live ? 'now' : agoText(pr.now.t * 1000)}</span></div></div><button class="row-act" data-act="fa-play" data-rel="${esc(pr.now.rel)}" data-u="${esc(pr.username)}" aria-label="Play">${ic('play', 'md')}</button></div></div>`;
    }
    if (window.AX.Achieve) h += `<div class="axm-blend-wrap">${window.AX.Achieve.profileHtml(pr)}</div>`;
    if (window.AX.ChatMedia) h += `<div class="axm-blend-wrap">${window.AX.ChatMedia.blendHtml(pr)}</div>`;
    h += shelf('Top artists', topCards, { kicker: 'From their listening' });
    if (recent.length) { const ctx = pageCtx(pg, 'list', 'user:' + u, `${pr.display_name}'s recent songs`, recent); h += `<div class="sec-h"><h2>Recently played</h2></div>${trackList(ctx)}`; }
    const shared = (pr.playlists || []).map(x => Collab.get(x.id)).filter(Boolean);
    if (shared.length) h += `<div class="sec-h"><h2>Playlists you make together</h2></div>` + shared.map(p => rowHtml(itCollab(p), true)).join('');
    if (state !== 'friend' && !pr.now) h += `<p class="list-foot" style="text-align:center">${state === 'outgoing' ? 'Your friend request is waiting.' : `Add ${esc(firstName(pr.display_name))} as a friend to see what they listen to.`}</p>`;
    pg.el.innerHTML = h;
    afterRender(pg);
    const firstLibTop = (pr.top_artists || []).map(n => L.artistByKey.get(String(n).toLowerCase())).find(a => a && !a.ext && a.trackIds.length);
    const paintSrc = (firstLibTop && firstLibTop.cover) || (pr.top_artists && pr.top_artists[0] && artCovers[pr.top_artists[0]]) || (pr.now && (pr.now.cover || pr.now.rel)) || '';
    if (paintSrc) paint(pg, paintSrc);
  }).catch(e => { if (pg.el.isConnected) pg.el.innerHTML = topbar('Profile') + `<div style="padding-top:calc(var(--sat) + 70px)">${emptyHtml('person', "Couldn't open this profile", e.message)}</div>`; });
};
async function friendAct(a, u) {
  try {
    const st = await Social.act(a, u);
    haptic(10);
    toast({ request: st === 'friend' ? "You're now friends" : 'Request sent', accept: "You're now friends", decline: 'Request declined', cancel: 'Request cancelled', remove: 'Friend removed', block: 'Blocked', unblock: 'Unblocked' }[a]);
    const pg = curPage(); if (pg && pg.view === 'friends' && pg.state.tab === 'find') renderPage(pg, true);
  } catch (e) { toast(e.message); }
}
function friendSheet(u) {
  const c = cardOf(u);
  openSheet(sheetHead(personAvatar(c, 'pr-av'), c.display_name, '@' + u) + '<div class="sheet-body">' + si('profile', 'person', 'View profile')
    + (chatOn() ? si('dm', 'chat', 'Message') : '') + (chatOn() && E2EE.state === 'ready' ? si('safety', 'shield', 'Verify security code') : '')
    + si('remove', 'minus-c', 'Remove friend') + si('block', 'block', 'Block', { danger: true }) + '</div>', {
    profile: thenNav(() => openPage('user', { u })),
    dm: (b, close) => close().then(() => openDM(u)),
    safety: (b, close) => close().then(() => safetySheet(u)),
    remove: async (b, close) => { await close(); if (await confirmDlg({ title: `Remove ${c.display_name}?`, text: "You'll stop seeing each other's activity. Chats and shared playlists stay.", ok: 'Remove' })) friendAct('remove', u); },
    block: async (b, close) => { await close(); if (await confirmDlg({ title: `Block ${c.display_name}?`, text: "They won't be able to find you, add you or message you.", ok: 'Block', danger: true })) friendAct('block', u); },
  });
}
async function openDM(u) {
  try { const c = await Chat.dm(u); afterLayers(() => openPage('thread', { c: c.id })); } catch (e) { toast(e.message); }
}
async function openSelfChat() {
  if (E2EE.state !== 'ready') { openPage('messages'); return; }
  try { const c = await Chat.self(); afterLayers(() => openPage('thread', { c: c.id })); } catch (e) { toast(e.message); }
}

/* --- Private messages --- */
const selfAvatar = (cls = '') => `<span class="avatar self-av ${cls}">${ic('bookmark')}</span>`;
const groupAvatar = c => `<span class="gav">${Chat.others(c).slice(0, 2).map(m => personAvatar(Chat.card(c, m))).join('')}</span>`;
const convAvatar = c => c.kind === 'self' ? selfAvatar() : c.kind === 'dm' ? personAvatar(Chat.card(c, Chat.peer(c))) : groupAvatar(c);
function e2eeGate(st) {
  const site = esc(SITE.site_title || 'Axdio');
  if (st === 'unsupported') return `<div class="gate">${ic('lock')}<h1>Private messages need HTTPS</h1><p>Encryption only works on a secure connection. Open ${site} at its https:// address.</p></div>`;
  if (st === 'none') return `<div class="gate">${ic('lock')}<h1>Private messages</h1><p>Chat with friends and send each other music. Messages are end-to-end encrypted: only the people in a conversation can read them. The server and its admins only see scrambled data.</p><button class="btn primary block" data-act="e2ee-setup">Turn on private messages</button></div>`;
  if (st === 'locked') return `<div class="gate">${ic('lock')}<h1>Unlock your messages</h1><p>Private messages are set up on another of your devices. Bring your keys to this phone:</p>
    <button class="gate-opt" data-act="e2ee-link">${ic('devices')}<span><b>Approve from another device</b><small>Confirm a code on a device where messages already work.</small></span></button>
    <button class="gate-opt" data-act="e2ee-unlock">${ic('key')}<span><b>Use your recovery key</b><small>The 32-character key you saved.</small></span></button>
    <button class="gate-reset" data-act="e2ee-reset">Lost both? Start over</button></div>`;
  return `<div class="gate"><span class="spin-sm"></span></div>`;
}
VIEWS.messages = pg => {
  if (!chatOn()) { pg.el.innerHTML = topbar('Messages') + `<div style="padding-top:calc(var(--sat) + 70px)">${emptyHtml('chat', 'Messages', U.token ? 'Messages are turned off on this server.' : 'Log in to message your friends.')}</div>`; return; }
  let h = `<div class="topbar"><button class="tb-btn" data-act="back" aria-label="Back">${ic('back')}</button><div class="tb-title">Messages</div><span class="flex1"></span>${E2EE.state === 'ready' ? `<button class="tb-btn" data-act="self-chat" aria-label="Note to Self">${ic('bookmark')}</button><button class="tb-btn" data-act="new-chat" aria-label="New message">${ic('edit')}</button>` : ''}</div>`;
  if (E2EE.state !== 'ready') { pg.el.innerHTML = h + e2eeGate(E2EE.state); if (E2EE.state === 'off') E2EE.init(); return; }
  if (!Chat.ready) Chat.refresh();
  h += `<div class="hero" style="padding-bottom:8px"><h1 class="hero-title">Messages</h1></div>${window.AX.Notes ? window.AX.Notes.strip() : ''}<div class="rows ml">`;
  h += !Chat.ready ? '<div class="row"><div class="row-art sk" style="border-radius:50%"></div><div class="meta"><div class="sk" style="height:14px;width:60%"></div></div></div>'.repeat(4)
    : Chat.list.length ? Chat.list.map(c => `<div class="row ml-row${c.unread ? ' unread' : ''}" data-act="open-chat" data-c="${c.id}"><div class="ml-av">${convAvatar(c)}</div><div class="meta"><div class="t">${c.secret ? `<span class="ml-lock">${ic('lock', 'sm')}</span>` : ''}${esc(Chat.title(c))}</div><div class="s"><span>${esc(previewText(c))}</span></div></div><div class="ml-end"><span class="ml-t">${c.preview ? ago(c.preview.ts) : ''}</span>${c.unread ? `<span class="ml-badge">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}</div></div>`).join('')
    : emptyHtml('chat', 'No messages yet', 'Messages here are end-to-end encrypted. Chat with a friend, make a group, or keep notes to yourself.', '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn light" data-act="new-chat">New message</button><button class="btn ghost" data-act="self-chat">Note to Self</button></div>');
  pg.el.innerHTML = h + '</div>';
};
const dayLabel = ms => { const d = new Date(ms), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };
const timeLabel = ms => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const linkify = s => s.replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
function attCard(a) {
  if (a.k === 'missing') {
    const o = a.orig || {};
    if (o.k === 'track') return `<div class="att" data-act="fa-play" data-rel="${esc(o.rel || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(o.sub || '')}" data-at="${a.at || 0}"><div class="att-art">${ic('note')}</div><div class="att-meta"><b>${esc(a.title || 'Song')}</b><span>${esc(a.sub || 'Song')}${a.at ? `<span class="att-at">${ic('play', 'sm')}${fmt(a.at)}</span>` : ''}</span></div><button class="att-play" data-act="fa-play" data-rel="${esc(o.rel || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(o.sub || '')}" data-at="${a.at || 0}" aria-label="Play">${ic('play')}</button></div>`;
    if (o.k === 'artist') return `<div class="att round" data-act="fa-artist" data-artist="${esc(a.title || '')}"><div class="att-art">${ic('person')}</div><div class="att-meta"><b>${esc(a.title || 'Artist')}</b><span>Artist</span></div></div>`;
    return `<div class="att missing">${ic('note')}<div class="att-meta"><b>${esc(a.title || 'Something')}</b><span>${esc(a.sub || '')} • not in this library</span></div></div>`;
  }
  const cover = a.k === 'track' ? img(coverUrl(a.t.rel)) : a.k === 'album' ? img(coverUrl(a.al.cover)) : a.k === 'artist' ? img(coverUrl(a.ar.cover)) : plCover(Collab.rels(a.id));
  return `<div class="att${a.k === 'artist' ? ' round' : ''}" data-act="att-open" data-k="${a.k}" data-id="${esc(a.id)}"><div class="att-art">${cover}</div><div class="att-meta"><b>${esc(a.title)}</b><span>${esc(a.sub)}${a.at ? `<span class="att-at">${ic('play', 'sm')}${fmt(a.at)}</span>` : ''}</span></div><button class="att-play" data-act="att-play" data-k="${a.k}" data-id="${esc(a.id)}" data-at="${a.at || 0}" aria-label="Play">${ic('play')}</button></div>`;
}
function reactChips(r) {
  if (!r || !r.size) return '';
  const by = new Map();
  r.forEach((e, u) => { if (!by.has(e)) by.set(e, []); by.get(e).push(u); });
  return `<div class="reacts">${[...by].map(([e, us]) => `<span class="rc${us.includes(U.username) ? ' me' : ''}">${e}${us.length > 1 ? `<small>${us.length}</small>` : ''}</span>`).join('')}</div>`;
}
function msgHtml(c, th, m, grouped) {
  const who = Chat.card(c, m.from);
  let inner;
  if (m.deleted) inner = `<div class="bub gone">${m.mine ? 'You unsent a message' : 'Message unsent'}</div>`;
  else if (m.err) inner = `<div class="bub gone">${ic('lock', 'sm')} This message can't be decrypted</div>`;
  else { const a = attachment(m.body.a), CM = window.AX.ChatMedia; inner = (m.body.f && CM ? CM.html(c.id, m) : '') + (a ? attCard(a) : '') + (m.body.t ? `<div class="bub">${linkify(esc(m.body.t))}</div>` : ''); }
  return `<div class="msg${m.mine ? ' mine' : ''}${grouped ? ' grouped' : ''}" data-m="${m.id}"${m.deleted || m.err ? '' : ` data-sa-msg="1"`}>${m.mine ? '' : grouped ? '<span class="mt-av"></span>' : `<span class="mt-av">${personAvatar(who)}</span>`}<div class="msg-col">${!m.mine && !grouped && c.kind === 'group' ? `<div class="msg-who">${esc(who.display_name)}</div>` : ''}<div class="msg-body">${inner}</div>${reactChips(th.reacts.get(m.id))}${m.trust === 'unknown' && !m.err ? '<span class="unv">Unverified sender</span>' : ''}</div></div>`;
}
function msgsHtml(c, th) {
  if (!th.loaded) return '<div class="mt-loading"><span class="spin-sm"></span></div>';
  let h = th.more ? '<div class="mt-older"><button class="btn ghost sm" data-act="chat-older">Load earlier messages</button></div>'
    : `<div class="mt-start">${convAvatar(c)}<h2>${esc(Chat.title(c))}</h2><p>${ic('lock', 'sm')} ${c.kind === 'self' ? 'End-to-end encrypted. Only your devices can read these notes.' : `End-to-end encrypted. Only ${c.kind === 'dm' ? 'the two of you' : 'people in this group'} can read these messages.`}</p></div>`;
  let prevFrom = '', prevTs = 0, prevDay = '', lost = 0;
  const flush = () => { if (lost) { h += `<div class="mt-note">${ic('lock', 'sm')} ${count(lost, 'earlier message')} can't be read on this device</div>`; lost = 0; } };
  for (const m of th.msgs) {
    if (m.expires && m.expires <= Date.now()) continue;
    if (m.err === 'keys') { lost++; continue; }
    flush();
    const day = new Date(m.ts).toDateString();
    if (day !== prevDay) { h += `<div class="mt-day">${dayLabel(m.ts)} • ${timeLabel(m.ts)}</div>`; prevDay = day; prevFrom = ''; }
    else if (m.ts - prevTs > 30 * 60e3) { h += `<div class="mt-day">${timeLabel(m.ts)}</div>`; prevFrom = ''; }
    h += msgHtml(c, th, m, m.from === prevFrom && m.ts - prevTs < 5 * 60e3);
    prevFrom = m.from; prevTs = m.ts;
  }
  flush();
  if (c.kind === 'dm') {
    const peer = Chat.peer(c), mine = th.msgs.filter(m => m.mine && !m.deleted), last = mine[mine.length - 1];
    if (last && th.msgs[th.msgs.length - 1] === last && (c.reads || {})[peer] >= last.seq) h += '<div class="mt-seen">Seen</div>';
  }
  return h + (window.AX.ChatMedia ? window.AX.ChatMedia.pendingHtml(c.id) : '');
}
VIEWS.thread = pg => {
  const cid = pg.params.c, c = Chat.byId.get(cid);
  if (E2EE.state !== 'ready' || !chatOn()) { pg.el.innerHTML = topbar('Messages') + e2eeGate(E2EE.state); return; }
  if (!c) { pg.el.innerHTML = topbar('Messages') + (Chat.ready ? `<div style="padding-top:calc(var(--sat) + 70px)">${emptyHtml('chat', "This conversation isn't available", '')}</div>` : '<div class="mt-loading" style="padding-top:120px"><span class="spin-sm"></span></div>'); if (!Chat.ready) Chat.refresh(); return; }
  pg.el.classList.add('chat');
  const who = c.kind === 'self' ? '' : c.kind === 'dm' ? `data-act="open-user" data-u="${esc(Chat.peer(c))}"` : 'data-act="group-info"';
  pg.el.innerHTML = `<div class="topbar chat-top"><button class="tb-btn" data-act="back" aria-label="Back">${ic('back')}</button><div class="ct-who" ${who}><span class="ct-av">${convAvatar(c)}</span><div class="ct-t"><b class="ell" data-ct="title"></b><span class="ell" data-ct="sub"></span></div></div>`
    + `${c.kind === 'self' ? '' : c.kind === 'dm' ? `<button class="tb-btn" data-act="safety" data-u="${esc(Chat.peer(c))}" aria-label="Verify security code">${ic('shield')}</button>` : `<button class="tb-btn" data-act="group-info" aria-label="Group info">${ic('group')}</button>`}<button class="tb-btn" data-act="chat-more" aria-label="More">${ic('more-v')}</button></div>`
    + `<div class="mt-banner"></div><div class="mt-body"></div><form class="composer"><button type="button" class="tb-btn" data-act="chat-attach" aria-label="Share what's playing">${ic('note')}</button>${window.AX.ChatMedia ? window.AX.ChatMedia.buttons('tb-btn') : ''}<textarea rows="1" maxlength="4000" placeholder="Message" enterkeyhint="send"></textarea><button class="send" type="submit" aria-label="Send">${ic('send')}</button></form>`;
  const body = pg.el.querySelector('.mt-body'), input = pg.el.querySelector('textarea'), form = pg.el.querySelector('.composer');
  if (window.AX.ChatMedia) window.AX.ChatMedia.mount(form, cid, pg.el);
  pg.stick = true;
  body.addEventListener('scroll', () => {
    pg.stick = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
    const th = Chat.thread(cid);
    if (body.scrollTop < 60 && th.more && th.loaded && !th.busy) { const h0 = body.scrollHeight; Chat.older(cid).then(() => { body.scrollTop = body.scrollHeight - h0 + body.scrollTop; }); }
  }, { passive: true });
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; };
  input.addEventListener('input', grow);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const text = input.value; if (!text.trim()) return;
    input.value = ''; grow(); pg.stick = true; haptic(5);
    try { await Chat.send(cid, text); } catch (err) { toast(err.message); input.value = text; grow(); }
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !IOS && !/Android/.test(navigator.userAgent)) { e.preventDefault(); form.requestSubmit(); } });
  // Long-press a message to react or unsend.
  let lp = 0;
  body.addEventListener('touchstart', e => { const m = e.target.closest('[data-sa-msg]'); if (!m) return; lp = setTimeout(() => { haptic(15); msgSheet(cid, m.dataset.m); }, 450); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(t => body.addEventListener(t, () => clearTimeout(lp), { passive: true }));
  body.addEventListener('contextmenu', e => { const m = e.target.closest('[data-sa-msg]'); if (m) { e.preventDefault(); msgSheet(cid, m.dataset.m); } });
  const th = Chat.thread(cid);
  if (!th.loaded) Chat.load(cid).catch(e => toast(e.message));
  Chat.open = cid;
  pg.cleanup.push(() => { if (Chat.open === cid) Chat.open = ''; });
  updateThread(pg);
};
async function updateThread(pg) {
  const cid = pg.params.c, c = Chat.byId.get(cid), body = pg.el.querySelector('.mt-body');
  if (!c || !body) return;
  Chat.open = cid;
  const th = Chat.thread(cid);
  pg.el.querySelector('[data-ct="title"]').textContent = Chat.title(c);
  pg.el.querySelector('[data-ct="sub"]').textContent = c.kind === 'self' ? 'Private • encrypted' : c.kind === 'dm' ? '@' + Chat.peer(c) : count(c.st.members.length, 'member');
  pg.el.querySelector('textarea').placeholder = c.kind === 'self' ? 'Write a note to yourself…' : `Message ${c.kind === 'dm' ? firstName(Chat.title(c)) : Chat.title(c)}`;
  body.innerHTML = msgsHtml(c, th);
  if (window.AX.ChatMedia) window.AX.ChatMedia.hydrate(body);
  if (pg.stick) body.scrollTop = body.scrollHeight;
  const bits = [];
  for (const m of Chat.others(c)) {
    const pin = await E2EE.pin(m);
    if (pin && pin.changed && !pin.changed.seen) bits.push(`<div class="mt-warn">${ic('shield', 'sm')}<span class="flex1">${esc(Chat.card(c, m).display_name)}'s security code changed.</span><button class="btn ghost sm" data-act="safety" data-u="${esc(m)}">Check</button></div>`);
  }
  const problem = await Chat.sendProblem(c);
  if (problem && problem !== 'locked' && !bits.length && !(c.st && c.st.quiet)) bits.push(`<div class="mt-warn">${ic('lock', 'sm')}<span class="flex1">${esc(problem)}</span></div>`);
  if (!pg.el.isConnected) return;
  pg.el.querySelector('.mt-banner').innerHTML = (window.AX.ChatMedia ? window.AX.ChatMedia.banner(c) : '') + bits.join('');
  pg.el.querySelector('.composer').classList.toggle('off', !!problem);
  pg.el.querySelector('textarea').disabled = !!problem;
  if (th.loaded && curPage() === pg && !document.hidden) Chat.markRead(cid);
}
function msgSheet(cid, mid) {
  const th = Chat.thread(cid), m = th.msgs.find(x => x.id === mid); if (!m) return;
  const mine = (th.reacts.get(mid) || new Map()).get(U.username);
  const sh = openSheet(`<div class="react-row">${REACTIONS.map(e => `<button class="${e === mine ? 'on' : ''}" data-sa="react" data-e="${e}">${e}</button>`).join('')}</div><div class="sheet-body">`
    + (m.body && m.body.t ? si('copy', 'copy', 'Copy text') : '') + (m.mine ? si('unsend', 'trash', 'Unsend', { danger: true }) : '') + `<p class="list-foot" style="text-align:center">${esc(new Date(m.ts).toLocaleString())}</p></div>`, {
    react: (b, close) => { close(); Chat.react(cid, mid, b.dataset.e).catch(e => toast(e.message)); },
    copy: (b, close) => { close(); navigator.clipboard.writeText(m.body.t).then(() => toast('Copied')).catch(() => {}); },
    unsend: async (b, close) => { await close(); if (await confirmDlg({ title: 'Unsend this message?', text: "It's removed for everyone in the chat.", ok: 'Unsend' })) Chat.unsend(cid, mid).catch(e => toast(e.message)); },
  });
  return sh;
}
function chatSheet(c) {
  if (c.kind === 'self') {
    openSheet(sheetHead(convAvatar(c), Chat.title(c), 'Private • encrypted') + '<div class="sheet-body">'
      + (window.AX.ChatMedia ? si('ttl', 'timer', c.ttl ? `Disappearing messages: ${window.AX.ChatMedia.ttlName(c.ttl)}` : 'Disappearing messages') : '')
      + si('clear', 'trash', 'Clear chat') + '</div>', {
      ttl: (b, close) => close().then(() => window.AX.ChatMedia.ttlDialog(c.id)),
      clear: async (b, close) => { await close(); if (await confirmDlg({ title: 'Clear Note to Self?', text: 'Your notes disappear from all your devices.', ok: 'Clear' })) { await Chat.hide(c.id); goBack(); } },
    });
    return;
  }
  const dm = c.kind === 'dm', peer = Chat.peer(c), admin = !dm && c.st.admin === U.username;
  openSheet(sheetHead(convAvatar(c), Chat.title(c), dm ? '@' + peer : count(c.st.members.length, 'member')) + '<div class="sheet-body">'
    + (dm ? si('profile', 'person', 'View profile') : si('info', 'group', 'Group info') + si('rename', 'edit', 'Rename group') + si('add', 'person-add', 'Add people'))
    + (E2EE.state === 'ready' && dm ? si('safety', 'shield', 'Verify security code') : '')
    + (dm && !c.secret && E2EE.state === 'ready' ? si('secret', 'lock', 'Start a secret chat') : '')
    + (window.AX.ChatMedia ? si('ttl', 'timer', c.ttl ? `Disappearing messages: ${window.AX.ChatMedia.ttlName(c.ttl)}` : 'Disappearing messages') + (feat('party') && window.AX.Party ? si('party', 'party', 'Start a listening party here') : '') : '')
    + si('clear', 'trash', 'Clear chat') + (dm ? si('block', 'block', 'Block', { danger: true }) : si('leave', 'logout', 'Leave group', { danger: true })) + '</div>', {
    profile: thenNav(() => openPage('user', { u: peer })),
    info: (b, close) => close().then(() => groupSheet(c.id)),
    rename: (b, close) => close().then(() => renameGroup(c.id)),
    add: (b, close) => close().then(() => addPeople(c.id)),
    safety: (b, close) => close().then(() => safetySheet(peer)),
    ttl: (b, close) => close().then(() => window.AX.ChatMedia.ttlDialog(c.id)),
    secret: (b, close) => close().then(async () => { try { const s = await Chat.secret(peer); openPage('thread', { c: s.id }); } catch (e) { toast(e.message); } }),
    party: (b, close) => close().then(() => window.AX.ChatMedia.partyInvite(c.id)),
    clear: async (b, close) => { await close(); if (await confirmDlg({ title: 'Clear this chat?', text: 'Messages disappear from your devices. Everyone else keeps theirs.', ok: 'Clear' })) { await Chat.hide(c.id); goBack(); } },
    block: async (b, close) => { await close(); if (await confirmDlg({ title: `Block ${Chat.title(c)}?`, text: "They won't be able to message you or find you.", ok: 'Block', danger: true })) { await friendAct('block', peer); goBack(); } },
    leave: async (b, close) => { await close(); if (await confirmDlg({ title: 'Leave this group?', text: admin ? "You're the admin; whoever joined next becomes admin." : "You won't get its messages anymore.", ok: 'Leave', danger: true })) { await Chat.leave(c.id).catch(e => toast(e.message)); goBack(); } },
  });
}
function friendPickerSheet({ title, ok, exclude = [], withName = false, allowSelf = false }) {
  const friends = Social.friends().filter(f => !exclude.includes(f.username));
  if (!friends.length && !allowSelf) { toast(exclude.length ? 'All your friends are already here' : 'Add friends first'); if (!exclude.length) openPage('friends', { tab: 'find' }); return Promise.resolve(null); }
  const selfRow = allowSelf ? `<div class="pick" data-sa="self">${selfAvatar('pr-av')}<div class="meta"><div class="t">Note to Self</div><div class="s"><span>Encrypted messages &amp; files just for you</span></div></div></div>` : '';
  return new Promise(resolve => {
    let result = null;
    const sh = openSheet(`<div class="sheet-title">${esc(title)}</div>${friends.length ? `<div class="filter-in" style="margin:0 16px 8px">${ic('search')}<input type="search" placeholder="Search friends" autocomplete="off"></div>` : ''}<div class="sheet-body">${selfRow}${friends.map(f => `<div class="pick" data-sa="pick" data-u="${esc(f.username)}" data-n="${esc(norm(f.display_name + ' ' + f.username))}">${personAvatar(f, 'pr-av')}<div class="meta"><div class="t">${esc(f.display_name)}</div><div class="s"><span>@${esc(f.username)}</span></div></div><span class="tick">${ic('check')}</span></div>`).join('')}${!friends.length ? '<p class="list-foot" style="padding:12px 16px">Add friends to start a direct chat or group.</p>' : ''}</div>`
      + (friends.length ? `<div class="sheet-foot" style="flex-direction:column;gap:10px">${withName ? '<input class="input" id="gp-name" maxlength="100" placeholder="Group name (optional)" hidden>' : ''}<button class="btn primary block" data-sa="ok" disabled>${esc(ok)}</button></div>` : ''), {
      self: (b, close) => { result = { self: true }; close(); },
      pick: b => {
        b.classList.toggle('on'); haptic(5);
        const n = sh.el.querySelectorAll('.pick.on').length;
        sh.el.querySelector('[data-sa="ok"]').disabled = !n;
        const name = sh.el.querySelector('#gp-name'); if (name) name.hidden = n < 2;
      },
      ok: (b, close) => { result = { users: [...sh.el.querySelectorAll('.pick.on')].map(p => p.dataset.u), name: (sh.el.querySelector('#gp-name') || {}).value || '' }; close(); },
      onClose: () => resolve(result),
    }, { tall: true });
    const q = sh.el.querySelector('input[type=search]');
    if (q) q.addEventListener('input', () => { const n = norm(q.value); sh.el.querySelectorAll('.pick[data-n]').forEach(p => { p.hidden = !!n && !p.dataset.n.includes(n); }); });
  });
}
async function newChat() {
  if (E2EE.state !== 'ready') { openPage('messages'); return; }
  const r = await friendPickerSheet({ title: 'New message', ok: 'Chat', withName: true, allowSelf: true });
  if (!r) return;
  if (r.self) { await openSelfChat(); return; }
  try {
    if (r.users.length === 1) { await openDM(r.users[0]); return; }
    const c = await Chat.group(r.users, r.name.trim());
    openPage('thread', { c: c.id });
  } catch (e) { toast(e.message); }
}
async function sendTo(att) {
  if (!chatOn()) return;
  if (E2EE.state !== 'ready') { toast('Turn on private messages first'); afterLayers(() => openPage('messages')); return; }
  const convs = Chat.list.slice(0, 8);
  const hasSelf = convs.some(c => c.kind === 'self');
  const friends = Social.friends().filter(f => !convs.some(c => c.kind === 'dm' && Chat.peer(c) === f.username));
  const row = (key, avatar, name, sub) => `<div class="pick" data-sa="pick" data-k="${esc(key)}">${avatar}<div class="meta"><div class="t">${esc(name)}</div><div class="s"><span>${esc(sub)}</span></div></div><span class="tick">${ic('check')}</span></div>`;
  const a = attachment(att);
  const sh = openSheet(`<div class="sheet-title">Send to…</div><div class="sheet-body">${a ? `<div style="padding:0 16px 8px">${attCard(a)}</div>` : ''}${hasSelf ? '' : row('self', selfAvatar('pr-av'), 'Note to Self', 'Private encrypted notes')}${convs.map(c => row('c:' + c.id, `<span class="pr-av">${convAvatar(c)}</span>`, Chat.title(c), c.kind === 'self' ? 'Private notes' : c.kind === 'dm' ? 'Chat' : 'Group')).join('')}${friends.map(f => row('u:' + f.username, personAvatar(f, 'pr-av'), f.display_name, '@' + f.username)).join('')}</div>`
    + `<div class="sheet-foot" style="flex-direction:column;gap:10px"><input class="input" id="st-msg" maxlength="1000" placeholder="Add a message (optional)"><button class="btn primary block" data-sa="send" disabled>Send</button></div>`, {
    pick: b => { b.classList.toggle('on'); sh.el.querySelector('[data-sa="send"]').disabled = !sh.el.querySelector('.pick.on'); haptic(5); },
    send: async (b, close) => {
      const keys = [...sh.el.querySelectorAll('.pick.on')].map(p => p.dataset.k), text = sh.el.querySelector('#st-msg').value;
      close();
      let sent = 0;
      for (const k of keys) {
        try { const cid = k === 'self' ? (await Chat.self()).id : k.startsWith('c:') ? k.slice(2) : (await Chat.dm(k.slice(2))).id; await Chat.send(cid, text, { a: att }); sent++; } catch (e) { toast(e.message); }
      }
      if (sent) toast(sent === 1 ? 'Sent' : `Sent to ${sent} chats`);
    },
  }, { tall: true });
}
function groupSheet(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const admin = c.st.admin;
  openSheet(`<div class="sheet-title">${esc(Chat.title(c))}</div><div class="sheet-body">${c.st.members.map(m => { const card = Chat.card(c, m); return `<div class="pick" ${m === U.username ? '' : `data-sa="member" data-u="${esc(m)}"`}>${personAvatar(card, 'pr-av')}<div class="meta"><div class="t">${esc(m === U.username ? 'You' : card.display_name)}</div><div class="s"><span>${m === admin ? 'Admin' : '@' + esc(m)}</span></div></div></div>`; }).join('')}`
    + si('add', 'person-add', 'Add people') + si('rename', 'edit', 'Rename group') + si('leave', 'logout', 'Leave group', { danger: true }) + '</div>', {
    member: (b, close) => {
      const u = b.dataset.u;
      close().then(() => openSheet(sheetHead(personAvatar(cardOf(u), 'pr-av'), cardOf(u).display_name, '@' + u) + '<div class="sheet-body">' + si('profile', 'person', 'View profile')
        + (E2EE.state === 'ready' ? si('safety', 'shield', 'Verify security code') : '') + (admin === U.username ? si('remove', 'minus-c', 'Remove from group', { danger: true }) : '') + '</div>', {
        profile: thenNav(() => openPage('user', { u })),
        safety: (x, cl) => cl().then(() => safetySheet(u)),
        remove: async (x, cl) => { await cl(); if (await confirmDlg({ title: `Remove ${cardOf(u).display_name}?`, text: "They won't see new messages.", ok: 'Remove', danger: true })) Chat.removeMember(cid, u).catch(e => toast(e.message)); },
      }));
    },
    add: (b, close) => close().then(() => addPeople(cid)),
    rename: (b, close) => close().then(() => renameGroup(cid)),
    leave: async (b, close) => { await close(); if (await confirmDlg({ title: 'Leave this group?', ok: 'Leave', danger: true })) { await Chat.leave(cid).catch(e => toast(e.message)); goBack(); } },
  }, { tall: true });
}
async function addPeople(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const r = await friendPickerSheet({ title: 'Add people', ok: 'Add', exclude: c.st.members });
  if (r) for (const u of r.users) { try { await Chat.addMember(cid, u); } catch (e) { toast(e.message); } }
}
async function renameGroup(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const name = await promptDlg({ title: 'Name this group', value: c.st.name || '', ok: 'Save' });
  if (name) Chat.rename(cid, name).then(() => toast('Group renamed')).catch(e => toast(e.message));
}
async function safetySheet(user) {
  if (E2EE.state !== 'ready') return;
  const sn = await E2EE.safetyNumber(user), pin = await E2EE.pin(user), name = cardOf(user).display_name;
  if (!sn) { toast(`${name} hasn't turned on private messages yet`); return; }
  const g = sn.split(' ');
  openSheet(`<div class="sheet-title">Verify security code</div><div class="sheet-body" style="padding:0 20px 8px"><p class="muted" style="font-size:14px;line-height:1.45">Compare these numbers with ${esc(name)}'s screen, in person or on a call. If they match, nobody has swapped the keys protecting your chats.</p><div class="sn">${[0, 3, 6, 9].map(i => `<div>${g.slice(i, i + 3).map(x => `<span>${x}</span>`).join('')}</div>`).join('')}</div>${pin.verified ? `<p class="sn-ok">${ic('shield', 'sm')} Verified</p>` : ''}</div><div class="sheet-foot"><button class="btn ${pin.verified ? 'ghost' : 'primary'} block" data-sa="mark">${pin.verified ? 'Clear verification' : 'Mark as verified'}</button></div>`, {
    mark: async (b, close) => {
      await E2EE.setPin(user, pin.verified ? { verified: false } : { verified: true, changed: pin.changed ? Object.assign({}, pin.changed, { ok: true, seen: true }) : undefined });
      close(); toast(pin.verified ? 'Verification cleared' : `${name} is verified`);
      const pg = curPage(); if (pg && pg.view === 'thread') updateThread(pg);
    },
  });
}
const PRESENCE_STEPS = `<ol class="steps"><li><b>Get Python</b> if the computer doesn't have it yet. It's free at <a href="https://www.python.org/downloads/" target="_blank" rel="noopener">python.org</a>.</li><li><b>Download the helper</b> on the computer where you use the Discord app. It's made for your account.</li><li><b>Open it once.</b> On Windows, double-click it. On a Mac or Linux, run <code>python3 ~/Downloads/axdio-discord.py</code> in Terminal. A window says when it's done.</li></ol><p class="steps-done">That's all. It runs in the background and starts by itself whenever you sign in to the computer. While Discord is open, your status shows the song, artist, album, artwork and time left.</p>`;
function presenceSheet() {
  const sh = openSheet(`<div class="sheet-title">Show what you play on Discord</div><div class="sheet-body" style="padding:0 20px 8px"><p class="muted" style="font-size:14px;line-height:1.45">Discord only lets programs on your own computer change your status, so this uses a small helper. It's easiest to open these settings on that computer and download it there.</p>${PRESENCE_STEPS}<p class="muted" id="pr-state" style="font-size:13px"></p></div>`
    + `<div class="sheet-foot" style="flex-direction:column;gap:10px"><button class="btn primary block" data-sa="get">Download the helper</button>${U.presence ? '<button class="btn ghost block" data-sa="off">Turn off</button>' : ''}</div>`, {
    get: async b => { b.disabled = true; try { await presenceSetup(); toast('Helper downloaded. Move it to your computer and open it there once.'); markDirty(['settings'], true); } catch (e) { toast(e.message); } b.disabled = false; },
    off: async (b, close) => { try { await presenceOff(); close(); toast('Discord status turned off'); markDirty(['settings'], true); } catch (e) { toast(e.message); } },
  });
  presenceInfo().then(d => { const s = sh.el.querySelector('#pr-state'); if (s && d.enabled) s.textContent = d.seen ? `Your helper last checked in ${agoText(d.seen * 1000).toLowerCase()}.` : "Your helper hasn't checked in yet."; }).catch(() => {});
}
function recoverySheet(rk, first) {
  return new Promise(resolve => {
    const sh = openSheet(`<div class="sheet-title">${first ? 'Save your recovery key' : 'Your recovery key'}</div><div class="sheet-body" style="padding:0 20px 8px"><p class="muted" style="font-size:14px;line-height:1.45">This key unlocks your messages on a new device when none of your other devices can approve it. Nobody else has it, not even the server's admins.</p><div class="rk">${esc(rk.slice(0, 19))}<br>${esc(rk.slice(20))}</div><div style="display:flex;gap:10px;justify-content:center;margin-top:14px"><button class="btn ghost sm" data-sa="copy">${ic('copy', 'sm')} Copy</button><button class="btn ghost sm" data-sa="save">${ic('dl', 'sm')} Save file</button></div><p class="muted" style="font-size:12.5px;margin-top:16px;text-align:center">Keep it somewhere safe, like a password manager.</p></div><div class="sheet-foot"><button class="btn primary block" data-sa="done">${first ? "I've saved it" : 'Done'}</button></div>`, {
      copy: () => navigator.clipboard.writeText(rk).then(() => toast('Recovery key copied')).catch(() => toast("Couldn't copy it")),
      save: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`${SITE.site_title || 'Axdio'} recovery key for @${U.username}\n\n${rk}\n\nKeep this private. It unlocks your private messages on a new device.\n`], { type: 'text/plain' })); a.download = 'recovery-key.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
      done: (b, close) => close(),
      onClose: () => resolve(true),
    });
    return sh;
  });
}
async function e2eeSetup(reset) {
  try { const rk = await E2EE.setup(reset); await recoverySheet(rk, true); toast('Private messages are on'); markDirty(['messages', 'settings'], true); }
  catch (e) { toast(e.message); }
}
function unlockSheet() {
  const sh = openSheet(`<div class="sheet-title">Use your recovery key</div><div class="sheet-body" style="padding:0 16px 8px"><input class="input mono" id="rk-in" placeholder="XXXX-XXXX-XXXX-…" autocomplete="off" autocapitalize="characters" spellcheck="false"><div class="form-err" id="rk-err"></div></div><div class="sheet-foot"><button class="btn primary block" data-sa="go">Unlock</button></div>`, {
    go: async (b, close) => {
      b.disabled = true; sh.el.querySelector('#rk-err').textContent = '';
      try { await E2EE.unlock(sh.el.querySelector('#rk-in').value); close(); toast('Messages unlocked'); markDirty(['messages', 'thread', 'settings'], true); }
      catch (e) { sh.el.querySelector('#rk-err').textContent = e.message; b.disabled = false; }
    },
  });
  setTimeout(() => sh.el.querySelector('#rk-in').focus(), 300);
}
async function linkSheet() {
  let p;
  try { p = await E2EE.requestLink(); } catch (e) { toast(e.message); return; }
  let timer = 0, open = true;
  const sh = openSheet(`<div class="sheet-title">Approve from another device</div><div class="sheet-body" style="padding:0 20px 16px;text-align:center"><p class="muted" style="font-size:14px;line-height:1.45">Open ${esc(SITE.site_title || 'Axdio')} on a device where your messages work. Approve the prompt there if it shows this code:</p><div class="link-code">${esc(p.code)}</div><p class="muted link-wait"><span class="spin-sm"></span> Waiting for approval…</p></div>`, {
    onClose: () => { open = false; clearTimeout(timer); E2EE.cancelLink(); },
  });
  const tick = async () => {
    if (!open) return;
    try {
      const st = await E2EE.checkLink();
      if (st === 'approved') { open = false; sh.close(); toast('Messages unlocked'); markDirty(['messages', 'thread', 'settings'], true); return; }
      if (st !== 'pending') { sh.el.querySelector('.link-wait').textContent = st === 'denied' ? 'The request was declined.' : 'The request expired. Try again.'; return; }
    } catch (e) { sh.el.querySelector('.link-wait').textContent = e.message; return; }
    timer = setTimeout(tick, 2000);
  };
  timer = setTimeout(tick, 2000);
}
function linkRequestDialog(l) {
  dialog(`<h3>Link a new device?</h3><p><b>${esc(l.device || 'A device')}</b> wants to read and send your private messages. Approve only if you're signing in there yourself and it shows:</p><div class="link-code">${esc(l.code)}</div><div class="btns"><button class="btn ghost" data-dv="cancel">Decline</button><button class="btn primary" data-dv="ok">Approve</button></div>`)
    .then(ok => (ok ? E2EE.approve(l).then(() => toast('Device approved')) : E2EE.deny(l).then(() => toast('Request declined'))).catch(e => toast(e.message)));
}

/* --- Collaborative playlists --- */
function peopleText(p) {
  const label = [p.owner, ...p.collaborators].map(n => n === U.username ? 'You' : firstName(Collab.person(p, n).display_name));
  return label.length <= 3 ? label.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${label.slice(0, 2).join(', ')} and ${label.length - 2} others`;
}
VIEWS.cpl = pg => {
  const pl = Collab.get(pg.params.id);
  if (!pl) { pg.el.innerHTML = topbar('Playlist') + `<div style="padding-top:calc(var(--sat) + 70px)">${emptyHtml('people', "This playlist isn't available", 'It may have been deleted, or you were taken off it.')}</div>`; return; }
  const st = pg.state || (pg.state = { edit: false });
  const ids = Collab.ids(pl.id), rels = pl.tracks.map(t => t.r), owner = Collab.owns(pl), byRel = new Map(pl.tracks.map(t => [t.r, t]));
  // Editing always shows the playlist's own order, so dragging moves songs where you see them.
  const srt = st.edit || ids.length < 2 ? '' : PlSort.get('cpl:' + pl.id), shown = PlSort.apply(ids, srt);
  const ctx = pageCtx(pg, 'playlist', 'cpl:' + pl.id, pl.name, shown, 'cpl:' + pl.id);
  ctx.cplId = pl.id;
  const by = `<div class="hero-by"><span class="stack">${[pl.owner, ...pl.collaborators].slice(0, 4).map(n => personAvatar(Collab.person(pl, n))).join('')}</span>${esc(peopleText(pl))}</div>`;
  let h = topbar(pl.name, ctx) + '<div class="wash"></div>' + heroHtml({ cover: plCover(rels), title: pl.name, by, sub: `Collaborative • ${count(ids.length, 'song')}` + (srt ? ' • Sorted by ' + PlSort.label(srt).toLowerCase() : '') });
  h += `<div class="actions">${dlBtn(ctx)}<button class="ib" data-act="cpl-add" aria-label="Add songs">${ic('pl-add')}</button>${owner ? `<button class="ib" data-act="cpl-invite" aria-label="Invite friends">${ic('person-add')}</button>` : ''}${ids.length > 1 && !st.edit ? `<button class="ib" data-act="pl-sort" aria-label="Sort">${ic('sort')}</button>` : ''}<button class="ib${st.edit ? ' lit' : ''}" data-act="pl-edit" aria-label="Edit playlist">${ic('edit')}</button><button class="ib" data-act="more-ctx" data-k="cpl" data-id="${esc(pl.id)}" aria-label="More options">${ic('more-v')}</button><span class="flex1"></span>${ids.length ? shuffleBtn() + playBtn(ctx) : ''}</div>`;
  const who = t => { const it = byRel.get(t.rel), c = it && Collab.person(pl, it.by); return c ? `${it.by === U.username ? 'You' : firstName(c.display_name)} • ${t.artist}` : t.artist; };
  if (!ids.length) h += emptyHtml('people', 'Add the first songs', 'Everyone on this playlist can add, remove and reorder songs.', '<button class="btn light" data-act="cpl-add">Add songs</button>');
  else if (st.edit) h += `<div class="rows" data-ctx="${ctx.rid}" data-sortable>${ids.map((id, i) => trackRow(L.tracks[id], i, { drag: true, sub: who(L.tracks[id]), tail: `<button class="row-act" data-act="cpl-remove" data-t="${id}" aria-label="Remove">${ic('minus-c', 'md')}</button>` })).join('')}</div>`;
  else h += `<div class="rows" data-ctx="${ctx.rid}">${shown.map((id, i) => trackRow(L.tracks[id], i, { sub: who(L.tracks[id]) })).join('')}</div>`;
  pg.el.innerHTML = h;
  afterRender(pg);
  if (ids.length) paint(pg, L.tracks[ids[0]].rel);
  const sortable = pg.el.querySelector('[data-sortable]');
  if (sortable) dragSort(sortable, '.trk', '.page', (from, to) => { Collab.move(pl.id, ids, from, to); renderPage(pg, true); });
};
async function inviteSheet({ personal, cid }) {
  const pl = cid ? Collab.get(cid) : null;
  const r = await friendPickerSheet({ title: personal ? `Make “${personal}” collaborative` : 'Invite friends', ok: 'Invite', exclude: pl ? [pl.owner, ...pl.collaborators] : [] });
  if (!r) return;
  try {
    if (personal) {
      const p = await Collab.fromPersonal(personal, r.users);
      toast('Your friends can now add songs too');
      const pg = curPage(); if (pg && pg.view === 'playlist' && pg.params.name === personal) goBack();
      afterLayers(() => openPage('cpl', { id: p.id }));
    } else { await Collab.op(cid, { op: 'invite', users: r.users }); toast(r.users.length === 1 ? 'Invited' : `Invited ${r.users.length} friends`); }
  } catch (e) { toast(e.message); }
}
async function newCollab() {
  const name = await promptDlg({ title: 'Name your collaborative playlist', value: `Our Playlist #${Collab.list.length + 1}`, ok: 'Next' });
  if (!name) return;
  const r = await friendPickerSheet({ title: 'Invite friends', ok: 'Create' });
  if (!r) return;
  try { const p = await Collab.create(name, [], r.users); openPage('cpl', { id: p.id }); } catch (e) { toast(e.message); }
}
function addToCollabSheet(id) {
  const pl = Collab.get(id); if (!pl) return;
  const html = `<div class="sheet-title">Add to ${esc(pl.name)}</div><div class="filter-in" style="margin:0 16px 10px">${ic('search')}<input type="search" placeholder="Search songs" autocomplete="off"></div><div class="sheet-body" id="ca-body"></div>`;
  const sh = openSheet(html, { add: b => { if (Collab.add(id, [+b.dataset.t])) { b.classList.add('on'); b.innerHTML = ic('check-c', 'md'); toast('Added'); } } }, { tall: true });
  const input = sh.el.querySelector('input'), body = sh.el.querySelector('#ca-body');
  const draw = () => {
    const q = input.value.trim(), have = new Set(Collab.rels(id));
    const list = q ? (searchAll(q) || { songs: [] }).songs.slice(0, 30) : shuffled(L.tracks.filter(t => !t.radio && !t.pod).map(t => t.id), rng(dayKey())).slice(0, 20);
    body.innerHTML = `<div class="rows">${list.map((tid, i) => trackRow(L.tracks[tid], i, { tail: `<button class="row-act${have.has(L.tracks[tid].rel) ? ' on' : ''}" data-sa="add" data-t="${tid}" aria-label="Add">${ic(have.has(L.tracks[tid].rel) ? 'check-c' : 'add', 'md')}</button>` })).join('')}</div>`;
  };
  input.addEventListener('input', debounce(draw, 150));
  draw();
}

/* ======================================================================
   10. Sheets, dialogs & toasts
   ====================================================================== */
function openLayer(el, entryClose) {
  let closed = false;
  byId('layers').appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!closed) el.classList.add('open'); }));
  // Keyboard and screen-reader focus moves into the sheet or dialog, stays there, and comes back when it closes.
  const box = el.querySelector('.sheet, .dialog') || el, release = holdFocus(box, { focus: false });
  setTimeout(() => { if (!closed && box.isConnected && !box.contains(document.activeElement)) box.focus({ preventScroll: true }); }, 0);
  const entry = { kind: 'layer', close: () => {
    if (closed) return;
    closed = true;
    blurInside(el);
    el.classList.remove('open');
    setTimeout(() => el.remove(), 320);
    release();
    if (entryClose) entryClose();
  } };
  H.push(entry);
  return entry;
}
function openSheet(html, handlers = {}, opts = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="scrim"></div><div class="sheet${opts.tall ? ' tall' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const entry = openLayer(wrap, handlers.onClose);
  const close = () => H.closeEntry(entry);
  wrap.querySelector('.scrim').addEventListener('click', close);
  wrap.addEventListener('click', e => {
    const b = e.target.closest('[data-sa]');
    if (b && handlers[b.dataset.sa]) { e.stopPropagation(); haptic(5); handlers[b.dataset.sa](b, close); }
  });
  dragToClose(wrap.querySelector('.sheet'), '.sheet-body', close);
  return { el: wrap, close, entry };
}
const si = (sa, icon, label, o = {}) => `<button class="si${o.on ? ' on' : ''}${o.danger ? ' danger' : ''}" data-sa="${sa}">${ic(icon)}<span>${esc(label)}</span>${o.note ? `<span class="note">${esc(o.note)}</span>` : ''}</button>`;
const sheetHead = (cover, title, sub) => `<div class="sheet-head"><div class="row-art">${cover}</div><div class="meta"><div class="t">${esc(title)}</div><div class="s"><span>${esc(sub)}</span></div></div></div>`;
// Close every open overlay, then run fn (e.g. navigate somewhere).
const thenNav = fn => () => afterLayers(fn);

function trackSheet(t, o = {}) {
  if (t.radio) { stationSheet(t.radio.id); return; }
  if (t.pod) { episodeSheet(t, o); return; }
  if (t.ext) { srcTrackSheet(t, o); return; }
  const liked = U.likedSet.has(t.rel), dl = Off.state(t.rel), hidden = Hidden.has(t.id);
  const acts = (window.AX.Plugins ? window.AX.Plugins.trackActions([t.id]) : []).map(a => Object.assign(a, { icon: /^[a-z0-9-]+$/.test(a.icon) ? a.icon : 'spark' }));
  const al = albumOf(t), ar = artistOf(t);
  const html = sheetHead(img(coverUrl(t.rel, 96)), t.title, t.artist) + '<div class="sheet-body">'
    + si('like', liked ? 'heart-f' : 'heart', liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', { on: liked })
    + (Ratings.ok(t) ? `<div class="si si-rate">${ic('star')}<span>Rating</span>${Ratings.html(t.id, '', 'sa')}</div>` : '')
    + si('pl', 'pl-add', 'Add to playlist')
    + (o.plName || o.cplId ? si('pl-rm', 'minus-c', 'Remove from this playlist') : '')
    + si('queue', 'queue', 'Add to queue')
    + si('next', 'next', 'Play next')
    + si('dl', dl === 'done' ? 'dl-f' : 'dl', dl === 'done' ? 'Remove download' : dl === 'busy' ? 'Cancel download' : 'Download', { on: dl === 'done' })
    + si('hide', 'block', hidden ? 'Unhide song' : 'Hide song')
    + (!t.radio && !t.pod && !t.book ? si('sradio', 'radio', 'Start song radio') : '')
    + si('radio', 'radio', 'Go to song radio')
    + si('album', 'album', 'View album')
    + si('artist', 'person', 'View artist')
    + si('share', 'share', 'Share')
    + (chatOn() ? si('send', 'send', 'Send to a friend') : '')
    + (!t.book && window.AX.Party && window.AX.Party.canChat() ? si('pchat', 'chat', 'Send to the party chat') : '')
    + (TagEdit.ok([t.id]) ? si('tags', 'edit', 'Edit details') : '')
    + (LyrSync.ok(t) ? si('lyrsync', 'mic', 'Sync lyrics') : '')
    + (o.player ? si('sleep', 'moon', 'Sleep timer', { note: sleepLabel() }) + si('eq', 'tune', 'Equalizer') : '')
    + acts.map((a, i) => si('px-' + i, a.icon, a.label)).join('')
    + '</div>';
  openSheet(html, {
    ...Object.fromEntries(acts.map((a, i) => ['px-' + i, (b, close) => close().then(a.run)])),
    like: (b, close) => { close(); toggleLike(t); },
    rate: b => Ratings.tap(t.id, +b.dataset.n),
    pl: (b, close) => close().then(() => playlistPicker([t.id])),
    'pl-rm': (b, close) => { close(); if (o.cplId) { const undo = Collab.remove(o.cplId, [t.rel]); toast('Removed', { action: 'Undo', onAction: undo }); } else { const undo = removeFromPlaylist(o.plName, [t.rel]); toast(`Removed from ${o.plName}`, { action: 'Undo', onAction: undo }); } },
    send: (b, close) => close().then(() => sendTo(attachTrack(t))),
    pchat: (b, close) => { close(); window.AX.Party.shareSong(t); },
    tags: (b, close) => close().then(() => tagEditSheet([t.id])),
    lyrsync: (b, close) => close().then(() => lyricSyncSheet(t)),
    queue: (b, close) => { close(); addToQueue([t.id]); },
    next: (b, close) => { close(); addToQueue([t.id], true); },
    hide: (b, close) => { close(); Hidden.toggle([t.id], !hidden); },
    dl: (b, close) => { close(); if (dl === 'done') { Off.remove([t.rel]); toast('Removed from downloads'); } else if (dl === 'busy') Off.cancel([t.rel]); else { Off.enqueue([t.rel]); toast('Downloading'); } },
    sradio: (b, close) => { close(); window.AX.SongRadio.start(t.id); },
    radio: thenNav(() => openPage('mix', { id: 'radio:' + t.rel })),
    album: thenNav(() => openPage('album', { id: al.id })),
    artist: thenNav(() => openPage('artist', { id: ar.id })),
    share: (b, close) => { close(); share(t.title, `${t.title} by ${t.artist}`, trackLink(t)); },
    sleep: (b, close) => close().then(sleepSheet),
    eq: thenNav(() => openPage('eq')),
  });
  Ratings.paint();
}
// A song from a source (not in the library yet): queue it, get it, or go to where it's from.
function srcTrackSheet(t, o) {
  const al = albumOf(t), ar = artistOf(t), can = Src.canGet(t.ext) && !Src.wasAsked(t.item);
  openSheet(sheetHead(img(coverUrl(t.rel, 96)), t.title, !Src.isLent(t.ext) && featOn('ext_badge') ? `${t.artist} • External` : t.artist) + '<div class="sheet-body">'
    + (can ? si('get', 'dl', 'Get it into the library') : '')
    + si('queue', 'queue', 'Add to queue') + si('next', 'next', 'Play next')
    + si('sradio', 'radio', 'Start song radio')
    + si('album', 'album', 'View album') + si('artist', 'person', 'View artist')
    + (o.player ? si('sleep', 'moon', 'Sleep timer', { note: sleepLabel() }) + si('eq', 'tune', 'Equalizer') : '')
    + '</div>', {
    get: (b, close) => { close(); Src.get(t.item); },
    sradio: (b, close) => { close(); window.AX.SongRadio.start(t.id); },
    queue: (b, close) => { close(); addToQueue([t.id]); },
    next: (b, close) => { close(); addToQueue([t.id], true); },
    album: thenNav(() => openPage('album', { id: al.id })),
    artist: thenNav(() => openPage('artist', { id: ar.id })),
    sleep: (b, close) => close().then(sleepSheet),
    eq: thenNav(() => openPage('eq')),
  });
}
function ctxSheet(k, id) {
  const ex = k === 'album' ? L.albums[+id] : k === 'artist' ? L.artists[+id] : null;
  if (ex && ex.ext) {
    const can = ex.item.id && Src.canGet(ex.ext) && !Src.wasAsked(ex.item);
    openSheet(sheetHead(img(coverUrl(ex.cover, 96)), ex.title || ex.name, featOn('ext_badge') ? 'External' : k === 'artist' ? 'Artist' : `${ex.type} • ${albumArtist(ex)}`) + '<div class="sheet-body">'
      + (can ? si('get', 'dl', k === 'artist' ? 'Get everything' : 'Get') : '') + si('open', k === 'artist' ? 'person' : 'album', 'Open') + '</div>', {
      get: (b, close) => { close(); Src.get(ex.item); },
      open: thenNav(() => openItem(k, id)),
    });
    return;
  }
  let cover, title, sub, ids, items = '', h = {};
  if (k === 'album') {
    const al = L.albums[+id]; if (!al) return;
    cover = img(coverUrl(al.cover)); title = al.title; sub = `${al.type} • ${albumArtist(al)}`; ids = al.trackIds;
    const saved = U.saved.includes(al.key);
    items = si('save', saved ? 'check-c' : 'add', saved ? 'Remove from Your Library' : 'Add to Your Library', { on: saved })
      + (al.artistId >= 0 ? si('artist', 'person', 'View artist') : '');
    if (al.book) {
      const st = Book.state(al);
      if (st.started) { items += si('over', 'history', 'Start over'); h.over = (b, close) => { close(); Book.mark(al, false); }; }
      if (!st.done) { items += si('fin', 'check-c', 'Mark as finished'); h.fin = (b, close) => { close(); Book.mark(al, true); }; }
    }
    h.save = (b, close) => { close(); toggleSaveAlbum(al); };
    h.artist = thenNav(() => openPage('artist', { id: al.artistId }));
    h.share = (b, close) => { close(); share(al.title, `${al.title} by ${albumArtist(al)}`, albumLink(al)); };
    if (chatOn()) { items += si('send', 'send', 'Send to a friend'); h.send = (b, close) => close().then(() => sendTo(attachAlbum(al))); }
    if (TagEdit.ok(al.trackIds)) { items += si('tags', 'edit', 'Edit album details'); h.tags = (b, close) => close().then(() => tagEditSheet(al.trackIds, al)); }
  } else if (k === 'artist') {
    const ar = L.artists[+id]; if (!ar) return;
    cover = img(coverUrl(ar.cover)); title = ar.name; sub = 'Artist'; ids = ar.trackIds;
    const f = U.follows.includes(ar.key);
    items = si('follow', f ? 'check-c' : 'person-add', f ? 'Unfollow' : 'Follow', { on: f }) + si('radio', 'radio', 'Go to artist radio') + si('discog', 'album', 'View discography');
    h.follow = (b, close) => { close(); toggleFollow(ar); };
    h.radio = thenNav(() => openPage('mix', { id: 'artist-radio:' + ar.key }));
    h.discog = thenNav(() => openPage('discog', { key: ar.key }));
    h.share = (b, close) => { close(); share(ar.name, ar.name, artistLink(ar)); };
    if (chatOn()) { items += si('send', 'send', 'Send to a friend'); h.send = (b, close) => close().then(() => sendTo(attachArtist(ar))); }
  } else if (k === 'playlist') {
    const rels = U.playlists[id]; if (!rels) return;
    cover = plCover(rels, 'playlist:' + id); title = id; sub = `Playlist • ${count(rels.length, 'song')}`; ids = rels.map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
    items = si('rename', 'edit', 'Rename playlist') + (PlCovers.can('playlist:' + id) ? si('cover', 'image', 'Change cover') : '') + si('add', 'pl-add', 'Add songs') + (collabOn() ? si('invite', 'person-add', 'Invite collaborators') : '') + si('folder', 'folder', 'Move to folder') + exportSi(ids) + si('delete', 'trash', 'Delete playlist', { danger: true });
    h.export = (b, close) => close().then(() => exportSheet(id, ids));
    h.folder = (b, close) => close().then(() => folderSheet('playlist:' + id));
    h.invite = (b, close) => close().then(() => inviteSheet({ personal: id }));
    h.rename = (b, close) => close().then(() => renamePlaylist(id));
    h.cover = (b, close) => close().then(() => playlistCoverSheet('playlist:' + id, rels));
    h.add = (b, close) => close().then(() => addSongsSheet(id));
    h.delete = (b, close) => close().then(() => deletePlaylist(id));
  } else if (k === 'cpl') {
    const pl = Collab.get(id); if (!pl) return;
    const owner = Collab.owns(pl);
    cover = plCover(Collab.rels(id)); title = pl.name; sub = `Collaborative • ${count(pl.tracks.length, 'song')}`; ids = Collab.ids(id);
    items = si('add', 'pl-add', 'Add songs') + (owner ? si('invite', 'person-add', 'Invite friends') + si('rename', 'edit', 'Rename playlist') : '')
      + (chatOn() ? si('send', 'send', 'Send to a friend') : '') + si('folder', 'folder', 'Move to folder') + exportSi(ids) + (owner ? si('delete', 'trash', 'Delete playlist', { danger: true }) : si('leave', 'logout', 'Leave playlist', { danger: true }));
    h.add = (b, close) => close().then(() => addToCollabSheet(id));
    h.export = (b, close) => close().then(() => exportSheet(pl.name, ids));
    h.folder = (b, close) => close().then(() => folderSheet('cpl:' + id));
    h.invite = (b, close) => close().then(() => inviteSheet({ cid: id }));
    h.rename = async (b, close) => { await close(); const n = await promptDlg({ title: 'Rename playlist', value: pl.name, ok: 'Save' }); if (n) Collab.op(id, { op: 'rename', name: n }).catch(() => {}); };
    h.send = (b, close) => close().then(() => sendTo({ k: 'cpl', id, title: pl.name }));
    h.delete = async (b, close) => { await close(); if (await confirmDlg({ title: `Delete ${pl.name}?`, text: 'It disappears for everyone on it.', ok: 'Delete', danger: true })) { await Collab.op(id, { op: 'delete' }).catch(() => {}); const pg = curPage(); if (pg && pg.view === 'cpl') goBack(); } };
    h.leave = async (b, close) => { await close(); if (await confirmDlg({ title: `Leave ${pl.name}?`, text: "It won't be in your library anymore.", ok: 'Leave', danger: true })) { await Collab.op(id, { op: 'leave' }).catch(() => {}); const pg = curPage(); if (pg && pg.view === 'cpl') goBack(); } };
  } else if (k === 'spl') {
    const pl = Smart.get(id); if (!pl) return;
    cover = Smart.cover(pl); title = pl.name; sub = `Smart playlist • ${count(pl.rels.length, 'song')}`; ids = Smart.ids(id);
    items = si('edit', 'tune', 'Edit rules') + (PlCovers.can('spl:' + id) ? si('cover', 'image', 'Change cover') : '') + (ids.length ? si('copy', 'add', 'Save a copy as a playlist') : '') + si('folder', 'folder', 'Move to folder') + exportSi(ids) + si('delete', 'trash', 'Delete smart playlist', { danger: true });
    h.export = (b, close) => close().then(() => exportSheet(pl.name, ids));
    h.edit = (b, close) => close().then(() => smartSheet(id));
    h.cover = (b, close) => close().then(() => playlistCoverSheet('spl:' + id, pl.rels));
    h.folder = (b, close) => close().then(() => folderSheet('spl:' + id));
    h.copy = (b, close) => close().then(() => createPlaylist(ids.slice(), pl.name));
    h.delete = (b, close) => close().then(() => deleteSmart(pl));
  } else if (k === 'plf') {
    const f = PlFolders.get(id); if (!f) return;
    cover = `<div class="cover-glyph">${ic('folder')}</div>`; title = f.name; sub = `Folder • ${count(PlFolders.members(f).length, 'playlist')}`; ids = PlFolders.ids(id);
    items = si('rename', 'edit', 'Rename folder') + si('delete', 'trash', 'Delete folder', { danger: true });
    h.rename = async (b, close) => { await close(); const n = await promptDlg({ title: 'Rename folder', value: f.name, ok: 'Save' }); if (n != null) { const err = PlFolders.rename(id, n); if (err) toast(err); } };
    h.delete = async (b, close) => {
      await close();
      const n = PlFolders.members(f).length;
      if (!(await confirmDlg({ title: 'Delete folder?', text: n ? `${f.name} will be deleted on all your devices. Its ${count(n, 'playlist')} go back to Your Library.` : `${f.name} will be deleted on all your devices.`, ok: 'Delete', danger: true }))) return;
      PlFolders.remove(id); toast(`Deleted ${f.name}`);
      const pg = curPage(); if (pg && pg.view === 'plf') goBack();
    };
  } else if (k === 'mix') {
    const m = getMix(id); if (!m) return;
    cover = mixCover(m); title = m.name; sub = m.desc; ids = m.ids;
    items = si('save', 'add', 'Save as playlist');
    h.save = (b, close) => close().then(() => saveMixAsPlaylist(m));
  } else if (k === 'liked') {
    cover = `<div class="cover-glyph liked-art">${ic('heart-f')}</div>`; title = 'Liked Songs';
    ids = window.AX.likedAll().filter(t => !t.ext).map(t => t.id); sub = count(ids.length, 'song');
  }
  const s = Off.summary(ids);
  items += si('queue', 'queue', 'Add to queue') + si('pl', 'pl-add', 'Add to playlist')
    + si('dl', s.total && s.done === s.total ? 'dl-f' : 'dl', s.total && s.done === s.total ? 'Remove download' : s.busy ? 'Cancel download' : 'Download', { on: s.total && s.done === s.total })
    + (h.share ? si('share', 'share', 'Share') : '');
  h.queue = (b, close) => { close(); addToQueue(ids.slice()); };
  h.pl = (b, close) => close().then(() => playlistPicker(ids.slice()));
  h.dl = (b, close) => { close(); toggleCtxDownload(makeCtx(k, id, title, ids)); };
  openSheet(sheetHead(cover, title, sub) + `<div class="sheet-body">${items}</div>`, h);
}
function playlistPicker(ids, { title = 'Add to playlist', suggested } = {}) {
  const names = Object.keys(U.playlists);
  const single = ids.length === 1 ? L.tracks[ids[0]] : null;
  const inAll = name => { const set = new Set(U.playlists[name]); return ids.every(id => set.has(L.tracks[id].rel)); };
  const pickRow = (sa, name, cover, sub, on) => `<div class="pick${on ? ' on' : ''}" data-sa="${sa}" data-n="${esc(name)}"><div class="row-art">${cover}</div><div class="meta"><div class="t">${esc(name)}</div><div class="s"><span>${esc(sub)}</span></div></div><span class="tick">${ic('check')}</span></div>`;
  const html = `<div class="sheet-title">${esc(title)}</div><div class="sheet-foot" style="padding-top:0"><button class="btn light" data-sa="new">New playlist</button></div><div class="sheet-body">`
    + (single ? pickRow('liked', 'Liked Songs', `<div class="cover-glyph liked-art">${ic('heart-f')}</div>`, count(window.AX.likedCount(), 'song'), U.likedSet.has(single.rel)) : '')
    + names.map(n => pickRow('toggle', n, plCover(U.playlists[n], 'playlist:' + n), count(U.playlists[n].length, 'song'), inAll(n))).join('')
    + Collab.list.map(p => { const set = new Set(Collab.rels(p.id)); return pickRow('ctoggle', p.name, plCover(Collab.rels(p.id)), `Collaborative • ${count(p.tracks.length, 'song')}`, ids.every(id => set.has(L.tracks[id].rel))).replace('data-n=', `data-c="${esc(p.id)}" data-n=`); }).join('')
    + (names.length || Collab.list.length ? '' : '<p class="list-foot" style="text-align:center">You have no playlists yet.</p>') + '</div>';
  openSheet(html, {
    new: (b, close) => close().then(() => createPlaylist(ids, suggested)),
    liked: b => { toggleLike(single); b.classList.toggle('on', U.likedSet.has(single.rel)); },
    ctoggle: b => {
      const id = b.dataset.c, p = Collab.get(id); if (!p) return;
      if (b.classList.contains('on')) { Collab.remove(id, ids.map(i => L.tracks[i].rel)); b.classList.remove('on'); toast(`Removed from ${p.name}`); }
      else { const n = Collab.add(id, ids); b.classList.add('on'); toast(n ? `Added to ${p.name}` : `Already in ${p.name}`); }
      haptic(10);
    },
    toggle: b => {
      const n = b.dataset.n;
      if (inAll(n)) { removeFromPlaylist(n, ids.map(id => L.tracks[id].rel)); b.classList.remove('on'); toast(`Removed from ${n}`); }
      else { const added = addToPlaylist(n, ids); b.classList.add('on'); toast(added ? `Added to ${n}` : `Already in ${n}`); }
      haptic(10);
    },
  }, { tall: names.length > 6 });
}
async function createPlaylist(ids = [], suggested) {
  const base = suggested || `My Playlist #${Object.keys(U.playlists).length + 1}`;
  const name = await promptDlg({ title: 'Give your playlist a name', value: base, ok: 'Create' });
  if (!name) return;
  const err = plCreate(name, ids);
  if (err) { toast(err); return; }
  toast(ids.length ? `Added to ${name}` : `Created ${name}`);
  afterLayers(() => openPage('playlist', { name }));   // close the player first if it's open
}
function renamePages(from, to) { for (const tab of Object.keys(T.stacks)) T.stacks[tab].forEach(pg => { if (pg.view === 'playlist' && pg.params.name === from) pg.params.name = to; }); }
async function renamePlaylist(name) {
  const nn = await promptDlg({ title: 'Rename playlist', value: name, ok: 'Save' });
  if (!nn || nn === name) return;
  renamePages(name, nn);
  const err = plRename(name, nn);
  if (err) { renamePages(nn, name); toast(err); }
}
async function deletePlaylist(name) {
  if (!(await confirmDlg({ title: `Delete ${name}?`, text: 'This removes the playlist from Your Library on all your devices.', ok: 'Delete', danger: true }))) return;
  const pg = curPage();
  if (pg && pg.view === 'playlist' && pg.params.name === name) goBack();
  plDelete(name);
  toast(`Deleted ${name}`);
}
// Export: a list of songs as a playlist file other apps (and Axdio's import) read.
const exportSi = ids => (PlIO.rows(ids).length ? si('export', 'share', 'Export playlist') : '');
function exportSheet(name, ids) {
  openSheet(`<div class="sheet-title">Export ${esc(name)}</div><div class="sheet-body">${si('m3u', 'note', 'M3U8 file', { note: 'Music players' })}${si('csv', 'list', 'CSV file', { note: 'Spreadsheets' })}</div>`, {
    m3u: (b, close) => { PlIO.m3u(name, ids); close(); },
    csv: (b, close) => { PlIO.csv(name, ids); close(); },
  });
}
// Import: pick a playlist file, see how many of its songs are in the library (and which aren't), name it, save it.
async function importPlaylist() {
  const file = await PlIO.pick();
  if (!file) return;
  let d;
  try { d = await PlIO.read(file); } catch (e) { toast(e.message); return; }
  const none = !d.ids.length;
  const sum = none ? `None of the ${count(d.total, 'song')} in ${esc(file.name)} are in your library.` : d.ids.length === d.total ? `All ${count(d.total, 'song')} found in your library.` : `Found ${d.ids.length} of ${count(d.total, 'song')} in your library. The ones that aren't are left out.`;
  const miss = d.missing.length ? `<div class="imp-mh"><span>Not in your library (${d.missing.length})</span><button class="btn ghost sm" data-sa="copy">Copy list</button></div>`
    + `<ol class="imp-list">${d.missing.slice(0, 500).map(s => `<li><span class="ell">${esc(s.title)}</span>${s.artist ? `<span class="ell muted">${esc(s.artist)}</span>` : ''}</li>`).join('')}</ol>`
    + (d.missing.length > 500 ? `<div class="muted imp-more">and ${d.missing.length - 500} more</div>` : '') : '';
  const body = `<div class="rs-form"><p class="imp-sum">${sum}</p>` + (none ? '' : `<label class="lbl" for="imp-name">Name</label><input class="field" id="imp-name" maxlength="80" value="${esc(PlIO.freeName(d.name))}">`)
    + '<div class="form-err" id="imp-err" role="alert"></div>' + miss + '</div>';
  const sh = openSheet(`<div class="sheet-title">Import playlist</div><div class="sheet-body smart-body">${body}</div><div class="sheet-foot smart-foot">${none ? '<button class="btn light" data-sa="cancel">Close</button>' : '<button class="btn ghost" data-sa="cancel">Cancel</button><button class="btn light" data-sa="save">Create playlist</button>'}</div>`, {
    cancel: (b, close) => close(),
    copy: () => navigator.clipboard.writeText(PlIO.missingText(d)).then(() => toast('Copied the list'), () => toast("Couldn't copy")),
    save: async (b, close) => {
      const name = sh.el.querySelector('#imp-name').value.trim(), err = sh.el.querySelector('#imp-err');
      const e = plCreate(name, d.ids);
      if (e) { err.textContent = e; return; }
      await close();
      toast(`Created ${name} with ${count(d.ids.length, 'song')}`);
      afterLayers(() => openPage('playlist', { name }));
    },
  }, { tall: d.missing.length > 8 });
}
async function saveMixAsPlaylist(m) { await createPlaylist(m.ids.slice(), m.name); }
function addSongsSheet(name) {
  const html = `<div class="sheet-title">Add to ${esc(name)}</div><div class="filter-in" style="margin-bottom:10px">${ic('search')}<input type="search" placeholder="Search songs" autocomplete="off" aria-label="Search songs"></div><div class="sheet-body" id="as-body"></div>`;
  const sh = openSheet(html, {
    add: b => { const id = +b.dataset.t; const n = addToPlaylist(name, [id]); b.innerHTML = ic('check-c', 'md'); b.classList.add('liked'); if (n) toast(`Added to ${name}`); haptic(10); },
  }, { tall: true });
  const input = sh.el.querySelector('input'), body = sh.el.querySelector('#as-body');
  const row = id => { const t = L.tracks[id], has = U.playlists[name].includes(t.rel); return `<div class="trk" data-t="${id}"><div class="row-art">${img(coverUrl(t.rel, 96))}</div><div class="meta"><div class="t">${esc(t.title)}</div><div class="s"><span>${esc(t.artist)}</span></div></div><button class="row-act${has ? ' liked' : ''}" data-sa="add" data-t="${id}" aria-label="Add">${ic(has ? 'check-c' : 'add', 'md')}</button></div>`; };
  const draw = () => {
    const res = searchAll(input.value);
    let ids;
    if (res) ids = res.songs.slice(0, 60);
    else {
      const seeds = U.playlists[name].map(r => L.byRel.get(r)).filter(Boolean).slice(-4).map(t => t.id);
      ids = seeds.length ? uniq(seeds.flatMap(id => radioIds(id, 10).slice(1))).slice(0, 30) : U.liked.slice().reverse().map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id).slice(0, 30);
      if (!ids.length) ids = shuffled(L.tracks.filter(t => !t.radio && !t.pod).map(t => t.id)).slice(0, 30);
    }
    body.innerHTML = (res ? '' : '<div class="q-sec">Suggested</div>') + ids.map(row).join('');
  };
  input.addEventListener('input', debounce(draw, 120));
  draw();
}
function sortSheet(current, opts, onPick) {
  openSheet(`<div class="sheet-title">Sort by</div><div class="sheet-body">${opts.map(([k, l]) => si('p', current === k ? 'check' : 'blank', l, { on: current === k }).replace('data-sa="p"', `data-sa="p" data-k="${k}"`)).join('')}</div>`, {
    p: (b, close) => { close(); onPick(b.dataset.k); },
  });
}
function qualitySheet(cell) {
  const cur = cell ? S.cellQuality : (S.quality || 'original');
  const opts = (cell ? [['', 'Same as Wi-Fi']] : []).concat(Object.entries(QUALITIES));
  openSheet(`<div class="sheet-title">${cell ? 'Quality on mobile data' : 'Quality on Wi-Fi'}</div><div class="sheet-body">${opts.map(([k, l]) => si('q', cur === k ? 'check' : 'blank', l, { on: cur === k }).replace('data-sa="q"', `data-sa="q" data-q="${k}"`)).join('')}</div>`, {
    q: (b, close) => { close(); setQuality(b.dataset.q, cell); },
  });
}
function sleepSheet() {
  const opts = [[5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], Book.is(curTrack()) ? ['eoc', 'End of chapter'] : ['eot', 'End of song']];
  const on = SL.end || SL.eot || SL.eoc;
  openSheet(`<div class="sheet-title">Sleep timer${on ? `<div class="kicker" style="margin-top:4px;font-weight:600;color:var(--accent)">${esc(sleepLabel())}</div>` : ''}</div><div class="sheet-body">${opts.map(([v, l]) => `<button class="si" data-sa="set" data-v="${v}">${ic('moon')}<span>${l}</span></button>`).join('')}${on ? si('off', 'close', 'Turn off timer', { danger: true }) : ''}</div>`, {
    set: (b, close) => { close(); setSleep(b.dataset.v === 'eot' || b.dataset.v === 'eoc' ? b.dataset.v : +b.dataset.v); },
    off: (b, close) => { close(); setSleep(0); },
  });
}
const xfLabel = () => S.crossfade ? S.crossfade + ' s' : 'Off';
function xfSheet() {
  openSheet(`<div class="sheet-title">Crossfade</div><div class="sheet-body">${[0, 2, 4, 6, 8, 10, 12].map(v => si('v', S.crossfade === v ? 'check' : 'blank', v ? `${v} seconds` : 'Off', { on: S.crossfade === v }).replace('data-sa="v"', `data-sa="v" data-v="${v}"`)).join('')}${feat('smart') && S.smart !== false ? '<p class="list-foot">Songs of an album that run into each other stay gapless.</p>' : ''}</div>`, {
    v: (b, close) => { close(); S.crossfade = +b.dataset.v; saveS(); markDirty(['settings'], true); },
  });
}
function boostSheet() {
  openSheet(`<div class="sheet-title">Volume boost</div><div class="sheet-body">${[1, 1.5, 2, 3, 4, 6].map(v => si('v', S.boost === v ? 'check' : 'volume', v === 1 ? '100% (off)' : `${v * 100}%`, { on: S.boost === v }).replace('data-sa="v"', `data-sa="v" data-v="${v}"`)).join('')}<p class="list-foot">Very high boost can distort loud songs.</p></div>`, {
    v: (b, close) => { close(); setBoost(+b.dataset.v); },
  });
}
async function devicesSheet() {
  const rd = Remote.on ? Remote.dev : null;
  const hero = rd ? `${ic(devIcon(rd))}<div><small>Playing on</small><b>${esc(rd.name)}</b></div>` : `${ic('phone')}<div><small>Current device</small><b>${esc(Connect.name)}</b></div>`;
  const sh = openSheet(`<div class="dev-hero">${hero}</div><div class="sheet-title" style="text-align:left;padding-bottom:4px">Select a device</div><div class="sheet-body" id="dev-list"><div class="list-foot">Looking for devices…</div></div>`, {
    dev: async (b, close) => {
      if (b.dataset.here) { Connect.pull(); close(); return; }
      b.classList.add('busy');
      if (await Connect.transfer(b.dataset.id, b.dataset.name)) close(); else b.classList.remove('busy');
    },
  });
  const box = sh.el.querySelector('#dev-list');
  const devs = await Connect.list();
  if (!devs) { box.innerHTML = '<div class="list-foot">Couldn’t reach the server.</div>'; return; }
  const others = devs.filter(d => d.id !== Connect.id && (!rd || d.id !== rd.id));
  const what = d => { const st = d.state || {}, t = st.rel_path && L.byRel.get(st.rel_path), title = t ? t.title : st.track && st.track.title; return (st.playing ? 'Playing' : st.remote ? 'Controlling another device' : d.is_active ? 'Available' : 'Idle') + (st.playing && title ? ' • ' + esc(title) : ''); };
  box.innerHTML = (rd ? `<div class="dev" data-sa="dev" data-here="1">${ic('phone')}<div class="meta"><div class="t">This phone</div><div class="s">Play here instead</div></div></div>` : '')
    + (others.length ? others.map(d => `<div class="dev" data-sa="dev" data-id="${esc(d.id)}" data-name="${esc(d.name)}">${ic(devIcon(d))}<div class="meta"><div class="t">${esc(d.name)}</div><div class="s">${what(d)}</div></div></div>`).join('')
      : rd ? '' : `<div class="list-foot">No other devices found. Open ${esc(SITE.site_title || 'the player')} on another phone or computer${U.token ? ' signed in to the same account' : ''}.</div>`);
}
// Tag editor (admins), as on the desktop: edit, then a review of what will change, then it's written. Undo in the toast.
async function tagEditSheet(ids, al) {
  const rels = TagEdit.rels(ids);
  let info = null, cover = null, rmCover = false, busy = false;
  const t0 = L.byRel.get(rels[0]), name = al ? al.title : t0 ? t0.title : '';
  const field = (k, label) => `<div class="te-f"><label class="lbl" for="te-${k}">${label}</label><input class="input" id="te-${k}" data-k="${k}" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
  const sh = openSheet(`<div class="sheet-title">${al ? 'Edit album details' : 'Edit details'}</div><div class="sheet-body te" style="padding:0 16px 16px"><div class="te-form"><p class="muted">Reading the tags…</p></div><div class="te-review" hidden></div><div class="form-err" id="te-err"></div></div>`, {
    pick: async () => {
      const file = await pickImage(); if (!file) return;
      try { cover = await TagEdit.cover(file); rmCover = false; art(); } catch (e) { err().textContent = e.message; }
    },
    rm: () => { cover = null; rmCover = true; art(); },
    back: () => mode(false),
    review: () => {
      err().textContent = '';
      const rows = changes().rows;
      if (!rows.length) { err().textContent = 'Nothing has changed yet.'; return; }
      const n = info.songs.length - info.locked;
      sh.el.querySelector('.te-review').innerHTML = `<p>${n > 1 ? `These changes go into ${count(n, 'music file')}:` : 'This change goes into the music file:'}</p><div class="te-rows">${rows.join('')}</div>`
        + `<p class="te-note">You can undo it right after saving${cover && info.covers ? ' (the old cover too, for a day)' : ''}. Files aren't renamed or moved.</p>`
        + '<button class="btn primary block" data-sa="save">Save to files</button><button class="btn ghost block" data-sa="back" style="margin-top:8px">Back to editing</button>';
      mode(true);
    },
    save: async (b, close) => {
      if (busy) return;
      busy = true; b.disabled = true; err().textContent = '';
      try {
        const d = await TagEdit.save(rels, changes().set, cover, rmCover && !cover);
        close();
        const msg = d.changed ? `Saved ${d.changed > 1 ? 'changes to ' + count(d.changed, 'song') : 'the changes'}` : 'Nothing needed changing';
        toast(d.errors && d.errors.length ? `${msg}. ${count(d.errors.length, 'song')} couldn't be changed.` : msg,
          d.ids && d.ids.length ? { action: 'Undo', onAction: () => TagEdit.undo(d.ids).then(r => toast(r.undone ? 'Changes undone' : 'Nothing to undo'), e => toast(e.message)) } : {});
      } catch (e) { err().textContent = e.message; busy = false; b.disabled = false; }
    },
  }, { tall: true });
  const err = () => sh.el.querySelector('#te-err');
  const mode = on => { sh.el.querySelector('.te-form').hidden = on; sh.el.querySelector('.te-review').hidden = !on; sh.el.querySelector('.sheet-body').scrollTop = 0; };
  const art = () => {
    const b = sh.el.querySelector('.te-art'); if (!b) return;
    b.innerHTML = (cover ? `<img src="${cover}" alt="">` : rmCover || !info.covers ? `<span class="te-none">${ic('album')}</span>` : img(coverUrl(rels[0], 384))) + `<span class="ph-cam">${ic('edit')}</span>`;
    sh.el.querySelector('[data-sa="rm"]').hidden = !(cover || (info.covers && !rmCover));
  };
  const changes = () => {
    const vals = Object.fromEntries([...sh.el.querySelectorAll('.te-form [data-k]')].map(i => [i.dataset.k, i.value]));
    const set = TagEdit.diff(info, vals), rows = [];
    const show = v => v === null ? '<i>several</i>' : v ? esc(v) : '<i>empty</i>';
    for (const [k, label] of TagEdit.FIELDS) if (k in set) rows.push(`<div><span class="muted">${label}</span><span>${show(info.merged[k])} → ${set[k] ? esc(set[k]) : '<i>empty</i>'}</span></div>`);
    if (cover) rows.push(`<div><span class="muted">Cover</span><span>${info.covers ? 'replaced with the picture you chose' : 'added'}</span></div>`);
    else if (rmCover && info.covers) rows.push('<div><span class="muted">Cover</span><span>taken off</span></div>');
    return { set, rows };
  };
  try { info = await TagEdit.read(rels); }
  catch (e) { sh.el.querySelector('.te-form').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  const many = info.many;
  sh.el.querySelector('.te-form').innerHTML = `<div class="ep-m"><button class="te-art" data-sa="pick" aria-label="Choose cover"></button><div class="ep-btns"><button class="ep-link" data-sa="pick">Choose cover</button><button class="ep-link" data-sa="rm">Remove</button></div></div>`
    + `<div class="te-name">${esc(name)}</div>${many ? `<p class="te-note">Changes apply to all ${count(rels.length, 'song')}. Fields with several values are left as they are unless you fill them in.</p>` : ''}`
    + (many ? '' : field('title', 'Title')) + field('artists', 'Artists') + field('album', 'Album') + field('albumartist', 'Album artist')
    + `<div class="te-two">${field('date', 'Year')}${field('genre', 'Genre')}</div><div class="te-two">${many ? '' : field('tracknumber', 'Track')}${field('discnumber', 'Disc')}</div>`
    + `<p class="te-note">Separate several artists with a semicolon (;). Changes are written into the music files.${info.locked ? ` ${count(info.locked, 'song')} can't be changed (Axdio can't write tags into that kind of file).` : ''}</p>`
    + '<button class="btn primary block" data-sa="review">Review changes</button>';
  for (const i of sh.el.querySelectorAll('.te-form [data-k]')) {
    const v = info.merged[i.dataset.k];
    if (v === null) i.placeholder = 'Several values'; else i.value = v;
  }
  art();
}
// Lyrics sync (admins): the tool lives in core; this is its sheet. The song plays in this player while it's open.
function lyricSyncSheet(t) {
  let stop = null;
  const sh = openSheet(`<div class="sheet-title">Sync lyrics</div><div class="sheet-body ls-sheet"><div class="ls-sub">${esc(t.title)} <span>· ${esc(t.artist)}</span></div><div class="ls-host"></div></div>`,
    { onClose: () => { if (stop) stop(); } }, { tall: true });
  stop = LyrSync.mount(sh.el.querySelector('.ls-host'), t, { close: () => sh.close(), toast });
}
// A playlist's cover: a picture of your own, or back to its albums' covers.
function playlistCoverSheet(ck, rels) {
  let blob = null, removed = false, preview = '';
  const sh = openSheet(`<div class="sheet-title">Change cover</div><div class="sheet-body" style="padding:0 16px 16px">`
    + `<div class="ep-m"><button class="ph-pick pl-pick" data-sa="pick" aria-label="Choose a picture"><span class="ph-img"></span><span class="ph-cam">${ic('edit')}</span></button><div class="ep-btns"><button class="ep-link" data-sa="pick">Choose a picture</button><button class="ep-link" data-sa="remove">Use the album covers</button></div></div>`
    + `<p class="pl-pick-note">Shows on all your devices and in Subsonic apps.</p><div class="form-err" id="ep-err"></div><button class="btn primary block" data-sa="save">Save</button></div>`, {
    pick: async () => {
      const file = await pickImage(); if (!file) return;
      try {
        blob = await squarePhoto(file, 1024, true);
        if (preview) URL.revokeObjectURL(preview);
        preview = URL.createObjectURL(blob); removed = false; face();
      } catch (e) { sh.el.querySelector('#ep-err').textContent = e.message; }
    },
    remove: () => { if (preview) URL.revokeObjectURL(preview); blob = null; preview = ''; removed = true; face(); },
    save: async (b, close) => {
      const err = sh.el.querySelector('#ep-err');
      b.disabled = true; err.textContent = '';
      try {
        const had = !!PlCovers.url(ck);
        if (blob) await PlCovers.set(ck, blob);
        else if (removed && had) await PlCovers.remove(ck);
        if (preview) URL.revokeObjectURL(preview);
        close(); if (blob || (removed && had)) toast(blob ? 'Cover changed' : 'Cover removed');
      } catch (e) { err.textContent = e.message; b.disabled = false; }
    },
  });
  function face() {
    const box = sh.el.querySelector('.ph-img'); if (!box) return;
    box.innerHTML = preview ? `<img src="${preview}" alt="">` : removed ? plCover(rels) : plCover(rels, ck, true);
    sh.el.querySelector('[data-sa="remove"]').hidden = !(preview || (PlCovers.url(ck) && !removed));
  }
  face();
}
function editProfileSheet() {
  const photos = feat('avatars');
  let blob = null, removed = false, preview = '';
  const sh = openSheet(`<div class="sheet-title">Edit profile</div><div class="sheet-body" style="padding:0 16px 16px">`
    + (photos ? `<div class="ep-m"><button class="ph-pick" data-sa="pick" aria-label="Change photo"><span class="ph-img"></span><span class="ph-cam">${ic('edit')}</span></button><div class="ep-btns"><button class="ep-link" data-sa="pick">Change photo</button><button class="ep-link" data-sa="remove">Remove</button></div></div>` : '')
    + `<label class="lbl" for="ep-name">Name</label><input class="input" id="ep-name" maxlength="32" value="${esc(U.name)}" autocomplete="nickname"><div class="form-err" id="ep-err"></div><button class="btn primary block" data-sa="save">Save</button></div>`, {
    pick: async () => {
      const file = await pickImage(); if (!file) return;
      try {
        blob = await squarePhoto(file);
        if (preview) URL.revokeObjectURL(preview);
        preview = URL.createObjectURL(blob); removed = false; face();
      } catch (e) { sh.el.querySelector('#ep-err').textContent = e.message; }
    },
    remove: () => { blob = null; preview = ''; removed = true; face(); },
    save: async (b, close) => {
      const name = sh.el.querySelector('#ep-name').value.trim(), err = sh.el.querySelector('#ep-err');
      b.disabled = true; err.textContent = '';
      try {
        if (blob) await uploadAvatar(blob);
        else if (removed && U.avatar) await removeAvatar();
        if (name !== U.name) await updateProfile(name);
        if (preview) URL.revokeObjectURL(preview);
        close(); toast('Profile updated'); refreshAll();
      } catch (e) { err.textContent = e.message; b.disabled = false; }
    },
  });
  function face() {
    const box = sh.el.querySelector('.ph-img'); if (!box) return;
    box.innerHTML = avatarHtml('xl');
    const av = box.querySelector('.avatar');
    if (preview) av.innerHTML = `<img src="${preview}" alt="">`;
    else if (removed) av.textContent = av.dataset.i;
    sh.el.querySelector('[data-sa="remove"]').hidden = !(preview || (U.avatar && !removed));
  }
  face();
}
function sessionsSheet() {
  const sh = openSheet(`<div class="sheet-title">Signed-in devices</div><div class="sheet-body" style="padding:0 16px 16px"><div class="sess-list"><p class="muted">Loading…</p></div><button class="btn light block" data-sa="others" style="margin-top:16px">Sign out everywhere else</button></div>`, {
    others: b => revoke('others', b),
    one: b => revoke(b.dataset.id, b),
  });
  const list = sh.el.querySelector('.sess-list');
  const load = () => listSessions().then(l => {
    list.innerHTML = l.map(x => `<div class="sess-row"><div class="meta"><div class="t">${esc(x.device || 'Device signed in earlier')}</div><div class="s">${x.created ? 'Signed in ' + new Date(x.created * 1000).toLocaleDateString() : 'Sign-in date unknown'}</div></div>${x.current ? '<span class="sess-this">This device</span>' : `<button class="btn ghost sm" data-sa="one" data-id="${esc(x.id)}">Sign out</button>`}</div>`).join('');
  }).catch(e => { list.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
  async function revoke(id, b) {
    b.disabled = true;
    try { const r = await revokeSession(id); toast(r.removed ? `Signed out ${count(r.removed, 'device')}` : 'No other devices were signed in'); load(); }
    catch (e) { toast(e.message); b.disabled = false; }
  }
  load();
}
function subsonicSheet() {
  const sh = openSheet('<div class="sheet-title">Use other apps</div><div class="sheet-body ss-box" style="padding:0 16px 16px"><p class="muted">Loading…</p></div>', {
    copy: b => navigator.clipboard.writeText(b.dataset.v).then(() => toast('Copied'), () => toast("Couldn't copy")),
    create: b => act('create', b), revoke: b => act('revoke', b),
  });
  const box = sh.el.querySelector('.ss-box');
  const code = (label, v, copy = true) => `<label class="lbl">${label}</label><div class="ss-code"><code>${esc(v)}</code>${copy ? `<button class="btn ghost sm" data-sa="copy" data-v="${esc(v)}">Copy</button>` : ''}</div>`;
  const draw = (d, fresh) => {
    box.innerHTML = '<p class="muted" style="margin-bottom:14px">Add a Subsonic server in apps like Symfonium (Android) or Substreamer and play:Sub (iPhone):</p>'
      + code('Server address', d.server) + code('Username', d.username)
      + (fresh ? code('App password (shown only now)', fresh) + '<p class="muted" style="font-size:13px">Save it in the app now. You can make a new one any time.</p>'
        : `<label class="lbl">App password</label><p class="muted" style="font-size:13px">${d.has_password ? `Created ${new Date(d.created * 1000).toLocaleDateString()}. Make a new one if you lost it.` : 'Apps use an app password instead of your real one.'}</p>`)
      + `<button class="btn primary block" data-sa="create" style="margin-top:16px">${d.has_password ? 'Make a new app password' : 'Create app password'}</button>`
      + (d.has_password ? '<button class="btn ghost block" data-sa="revoke" style="margin-top:10px">Turn off app access</button>' : '');
  };
  async function act(a, b) {
    b.disabled = true;
    try { const d = await subsonicPassword(a); draw(d, d.password); if (a === 'revoke') toast('App access turned off'); }
    catch (e) { toast(e.message); b.disabled = false; }
  }
  subsonicInfo().then(d => draw(d)).catch(e => { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
}
function scrobblingSheet() {
  const sh = openSheet('<div class="sheet-title">Scrobbling</div><div class="sheet-body ss-box" style="padding:0 16px 16px"><p class="muted">Loading…</p></div>', {
    'lb-on': b => act(() => connectListenBrainz(sh.el.querySelector('#lb-token').value.trim()), b, 'ListenBrainz connected'),
    'lb-off': b => act(() => disconnectScrobbler('listenbrainz'), b, 'Disconnected'),
    'lf-off': b => act(() => disconnectScrobbler('lastfm'), b, 'Disconnected'),
  });
  const box = sh.el.querySelector('.ss-box');
  const draw = d => {
    const lb = d.listenbrainz, lf = d.lastfm;
    box.innerHTML = '<p class="muted" style="margin-bottom:14px">Songs count after half of them (or 4 minutes) has played.</p><label class="lbl">ListenBrainz</label>'
      + (lb.connected ? `<div class="ss-code"><code>${esc(lb.user || 'Connected')}</code><button class="btn ghost sm" data-sa="lb-off">Disconnect</button></div>`
        : '<input class="input" id="lb-token" placeholder="Paste your ListenBrainz user token" autocomplete="off" spellcheck="false"><button class="btn primary block" data-sa="lb-on" style="margin:10px 0 16px">Connect ListenBrainz</button>')
      + '<label class="lbl">Last.fm</label>'
      + (lf.connected ? `<div class="ss-code"><code>${esc(lf.user || 'Connected')}</code><button class="btn ghost sm" data-sa="lf-off">Disconnect</button></div>`
        : lf.available ? '<a class="btn light block" href="/api/user/scrobbling/lastfm/connect">Connect Last.fm</a>' : '<p class="muted" style="font-size:13px">Last.fm isn\'t set up on this server yet.</p>')
      + (d.last_error ? `<p style="color:var(--danger);font-size:13px;margin-top:12px">Last attempt failed: ${esc(d.last_error)}</p>` : '');
  };
  async function act(fn, b, msg) {
    b.disabled = true;
    try { draw(await fn()); toast(msg); } catch (e) { toast(e.message); b.disabled = false; }
  }
  scrobbleInfo().then(draw).catch(e => { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
}
function linkedAccountsSheet(initialProvider) {
  if (!U.token) { toast('Log in first to link music accounts'); return; }
  const SERVICES = [
    { id: 'spotify', name: 'Spotify', desc: 'Private & public playlists, Liked Songs, and 50 most recent plays.', auth: 'oauth', unavail: 'Admin needs to add Spotify OAuth keys.' },
    { id: 'youtube', name: 'YouTube Music (Google)', desc: 'All public, unlisted and private playlists & Liked Music via Google sign-in.', auth: 'oauth', unavail: 'Admin needs to add Google OAuth keys, or use browser cookies below.' },
    { id: 'ytmusic', name: 'YouTube Music (Cookies)', desc: 'Private playlists, Liked Songs & live listening history with no Google Cloud setup.', auth: 'cookie', unavail: '' },
    { id: 'lastfm', name: 'Last.fm', desc: 'Pull up to 5,000 recent scrobbles into your listening history.', auth: 'lastfm', unavail: 'Admin needs to add a Last.fm API key.' },
    { id: 'listenbrainz', name: 'ListenBrainz', desc: 'Import ListenBrainz playlists & up to 5,000 recent listens.', auth: 'lb', unavail: '' },
  ];
  const st = { view: 'accounts', info: null, ytmOpen: false, lbOpen: false, provider: '', playlists: [], q: '', sel: new Set(), preview: null, hist: null, histProvider: '', results: null, busy: '', err: '' };
  const sh = openSheet('<div class="sheet-title" id="la-title">Connected music accounts</div><div class="sheet-body la-box" id="la-root"><p class="muted">Loading…</p></div><div class="sheet-foot smart-foot" id="la-foot" hidden></div>', {}, { tall: true });
  const root = sh.el.querySelector('#la-root'), titleEl = sh.el.querySelector('#la-title'), foot = sh.el.querySelector('#la-foot');
  const draw = () => {
    foot.hidden = true; foot.innerHTML = '';
    if (!st.info) { root.innerHTML = st.err ? `<p class="form-err">${esc(st.err)}</p>` : '<p class="muted">Loading…</p>'; return; }
    if (st.view === 'accounts') {
      titleEl.textContent = 'Connected music accounts';
      root.innerHTML = (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
        + SERVICES.map(sv => {
          const d = st.info[sv.id] || {};
          const badge = d.connected ? `<span class="la-badge on">Connected${d.user ? ' · ' + esc(d.user) : ''}</span>`
            : d.available ? '<span class="la-badge">Not connected</span>' : '<span class="la-badge">Not set up</span>';
          let acts = '';
          if (d.connected) {
            if (d.supports_playlists) acts += `<button class="btn primary sm" data-la="browse" data-p="${sv.id}">Playlists</button>`;
            if (d.supports_history) acts += `<button class="btn ghost sm" data-la="hist" data-p="${sv.id}">History</button>`;
            acts += `<button class="btn ghost sm" data-la="disconnect" data-p="${sv.id}">Disconnect</button>`;
          } else if (sv.auth === 'oauth') {
            acts = d.available ? `<a class="btn light sm" href="${Linked.connectUrl(sv.id)}">Connect</a>` : `<span class="la-sub">${esc(sv.unavail)}</span>`;
          } else if (sv.auth === 'cookie') {
            acts = `<button class="btn light sm" data-la="ytm-toggle">${st.ytmOpen ? 'Hide setup' : 'Connect with cookies'}</button>`;
          } else if (sv.auth === 'lastfm') {
            acts = d.available ? '<a class="btn light sm" href="/api/user/scrobbling/lastfm/connect">Connect Last.fm</a>' : `<span class="la-sub">${esc(sv.unavail)}</span>`;
          } else if (sv.auth === 'lb') {
            acts = d.available ? `<button class="btn light sm" data-la="lb-toggle">${st.lbOpen ? 'Hide' : 'Connect'}</button>` : '';
          }
          let extra = '';
          if (sv.id === 'ytmusic' && !d.connected && st.ytmOpen) {
            extra = `<p class="la-sub">Paste your Cookie header, cURL, or cookies.txt from <b>music.youtube.com</b>:</p>`
              + `<textarea class="la-cookie" id="la-ytm-c" placeholder="Paste Cookie header or cURL…"></textarea>`
              + `<button class="btn primary block" data-la="ytm-save"${st.busy ? ' disabled' : ''}>${st.busy === 'ytm' ? 'Verifying…' : 'Verify &amp; connect'}</button>`;
          }
          if (sv.id === 'listenbrainz' && !d.connected && st.lbOpen) {
            extra = `<input class="input" id="la-lb-tok" placeholder="ListenBrainz user token" autocomplete="off"><button class="btn primary block" data-la="lb-save"${st.busy ? ' disabled' : ''}>Connect</button>`;
          }
          return `<div class="la-card"><div class="la-head"><div class="la-title"><b>${esc(sv.name)}</b>${badge}</div></div><div class="la-sub">${esc(sv.desc)}</div><div class="la-acts">${acts}</div>${extra}</div>`;
        }).join('');
      return;
    }
    if (st.view === 'playlists') {
      titleEl.textContent = `${Linked.LABELS[st.provider] || st.provider} playlists`;
      const q = st.q.trim().toLowerCase();
      const shown = st.playlists.filter(p => !q || (p.name || '').toLowerCase().includes(q));
      root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Back</button>`
        + `<input class="field" id="la-q" placeholder="Filter playlists…" value="${esc(st.q)}" autocomplete="off">`
        + `<button class="btn ghost sm" data-la="sel-all">All</button><button class="btn ghost sm" data-la="sel-none">None</button></div>`
        + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
        + (st.busy === 'list' ? '<p class="muted">Loading playlists…</p>'
          : st.busy === 'import' ? `<p class="muted">Importing ${count(st.sel.size, 'playlist')}…</p>`
          : !shown.length ? '<p class="muted">No playlists found.</p>'
          : `<div class="la-list">${shown.map(p => {
              const chk = st.sel.has(p.id) ? ' checked' : '';
              const badges = (p.is_liked ? '<span class="la-badge on">Liked Songs</span>' : p.private ? '<span class="la-badge priv">Private</span>' : '');
              const cnt = p.count != null ? count(p.count, 'song') : '';
              return `<div class="la-pl"><input type="checkbox" data-la-chk="${esc(p.id)}"${chk}><div class="la-pl-meta" data-la="toggle" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><span>${cnt}${cnt && badges ? ' · ' : ''}${badges}</span></div><button class="btn ghost sm" data-la="preview" data-id="${esc(p.id)}">Preview</button></div>`;
            }).join('')}</div>`);
      foot.hidden = false;
      foot.innerHTML = `<button class="btn primary" data-la="import-sel"${!st.sel.size || st.busy ? ' disabled' : ''}>Import selected (${st.sel.size})</button>`;
      const inp = root.querySelector('#la-q');
      if (inp) inp.addEventListener('input', () => { st.q = inp.value; draw(); const i2 = root.querySelector('#la-q'); if (i2) { i2.focus(); i2.setSelectionRange(st.q.length, st.q.length); } });
      return;
    }
    if (st.view === 'preview') {
      const d = st.preview;
      titleEl.textContent = d ? d.name : 'Loading preview…';
      if (st.busy === 'preview' || !d) {
        root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} Playlists</button></div><p class="muted">Matching songs against your library…</p>`;
        return;
      }
      const none = !d.ids.length;
      const sum = none ? `None of the ${count(d.total, 'song')} are in your library.`
        : d.ids.length === d.total ? `All ${count(d.total, 'song')} matched!` : `Matched ${d.ids.length} of ${count(d.total, 'song')} in your library.`;
      const miss = d.missing.length ? `<div class="imp-mh"><span>Not in your library (${d.missing.length})</span><button class="btn ghost sm" data-la="copy-miss">Copy</button></div>`
        + `<ol class="imp-list">${d.missing.slice(0, 200).map(s => `<li><span class="ell">${esc(s.title)}</span>${s.artist ? `<span class="ell muted">${esc(s.artist)}</span>` : ''}</li>`).join('')}</ol>` : '';
      root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} Playlists</button></div>`
        + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
        + `<p class="imp-sum">${sum}</p>`
        + (none ? '' : `<label class="lbl" for="la-pname">Playlist name</label><input class="input" id="la-pname" maxlength="80" value="${esc(PlIO.freeName(d.name))}">`)
        + (!none && d.is_liked ? `<label class="la-chk"><input type="checkbox" id="la-save-likes" checked> Also add to Axdio's Liked Songs</label>` : '') + miss;
      if (!none) {
        foot.hidden = false;
        foot.innerHTML = `<button class="btn primary" data-la="import-one"${st.busy ? ' disabled' : ''}>${st.busy === 'import' ? 'Importing…' : `Import (${count(d.ids.length, 'song')})`}</button>`;
      }
      return;
    }
    if (st.view === 'results') {
      titleEl.textContent = 'Import complete';
      root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} More playlists</button><button class="btn ghost sm" data-la="back">Accounts</button></div>`
        + `<div class="la-res">${(st.results || []).map(r => r.error
          ? `<div class="la-res-row"><b>${esc(r.name)}</b><span style="color:var(--danger)">${esc(r.error)}</span></div>`
          : `<div class="la-res-row"><div style="min-width:0"><b class="ell" style="display:block">${esc(r.created_name || r.name)}</b><span class="la-sub">${r.found} of ${r.total} matched${r.liked_added ? ` · +${r.liked_added} likes` : ''}</span></div>${r.created_name ? `<button class="btn ghost sm" data-la="open-pl" data-name="${esc(r.created_name)}">Open</button>` : ''}</div>`).join('')}</div>`;
      return;
    }
    if (st.view === 'history') {
      const label = Linked.LABELS[st.histProvider] || st.histProvider;
      titleEl.textContent = `${label} history`;
      if (st.busy === 'hist') {
        root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Back</button></div><p class="muted">Fetching listening history…</p>`;
        return;
      }
      const h = st.hist;
      root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Back</button></div>`
        + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
        + (h ? `<div class="la-card"><b>${h.plays ? `${nf(h.plays)} new plays ready` : 'Nothing new to add'}</b><div class="la-sub">Read ${nf(h.read)} · ${nf(h.songs)} matched songs${h.already ? ` · ${nf(h.already)} already here` : ''}${h.missing_plays ? ` · ${nf(h.missing_plays)} not in library` : ''}</div></div>` : '');
      if (h && h.plays) {
        foot.hidden = false;
        foot.innerHTML = `<button class="btn primary" data-la="hist-commit"${st.busy ? ' disabled' : ''}>${st.busy === 'commit' ? 'Adding…' : `Add ${nf(h.plays)} plays`}</button>`;
      }
    }
  };
  const openPlaylists = async provider => {
    st.provider = provider; st.view = 'playlists'; st.playlists = []; st.sel.clear(); st.q = ''; st.err = ''; st.busy = 'list'; draw();
    try { st.playlists = (await Linked.playlists(provider)).playlists || []; } catch (e) { st.err = e.message; }
    st.busy = ''; draw();
  };
  sh.el.addEventListener('change', e => {
    const cb = e.target.closest('[data-la-chk]'); if (!cb) return;
    if (cb.checked) st.sel.add(cb.dataset.laChk); else st.sel.delete(cb.dataset.laChk);
    draw();
  });
  sh.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-la]'); if (!b) return;
    const a = b.dataset.la;
    if (a === 'back') { st.view = 'accounts'; st.err = ''; draw(); }
    else if (a === 'back-list') { st.view = 'playlists'; st.err = ''; draw(); }
    else if (a === 'ytm-toggle') { st.ytmOpen = !st.ytmOpen; st.err = ''; draw(); }
    else if (a === 'lb-toggle') { st.lbOpen = !st.lbOpen; st.err = ''; draw(); }
    else if (a === 'ytm-save') {
      const cookie = (root.querySelector('#la-ytm-c') || {}).value || '';
      st.busy = 'ytm'; st.err = ''; draw();
      try { st.info = await Linked.connectYtm(cookie); st.ytmOpen = false; toast('YouTube Music connected'); }
      catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    } else if (a === 'lb-save') {
      const tok = ((root.querySelector('#la-lb-tok') || {}).value || '').trim();
      st.busy = 'lb'; st.err = ''; draw();
      try { await connectListenBrainz(tok); st.info = await Linked.info(); st.lbOpen = false; toast('ListenBrainz connected'); }
      catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    } else if (a === 'disconnect') {
      try { st.info = await Linked.disconnect(b.dataset.p); toast('Disconnected'); }
      catch (ex) { st.err = ex.message; }
      draw();
    } else if (a === 'browse') { await openPlaylists(b.dataset.p); }
    else if (a === 'toggle') { const id = b.dataset.id; if (st.sel.has(id)) st.sel.delete(id); else st.sel.add(id); draw(); }
    else if (a === 'sel-all') { const q = st.q.trim().toLowerCase(); st.playlists.filter(p => !q || (p.name || '').toLowerCase().includes(q)).forEach(p => st.sel.add(p.id)); draw(); }
    else if (a === 'sel-none') { st.sel.clear(); draw(); }
    else if (a === 'preview') {
      st.view = 'preview'; st.preview = null; st.err = ''; st.busy = 'preview'; draw();
      try { st.preview = await Linked.preview(st.provider, b.dataset.id); }
      catch (ex) { st.err = ex.message; st.view = 'playlists'; }
      st.busy = ''; draw();
    } else if (a === 'copy-miss' && st.preview) {
      navigator.clipboard.writeText(PlIO.missingText(st.preview)).then(() => toast('Copied the list'), () => toast("Couldn't copy"));
    } else if (a === 'import-one' && st.preview) {
      const pname = ((root.querySelector('#la-pname') || {}).value || '').trim() || st.preview.name;
      const saveLikes = !!(root.querySelector('#la-save-likes') && root.querySelector('#la-save-likes').checked);
      st.busy = 'import'; st.err = ''; draw();
      try {
        const res = await Linked.importPlaylists(st.provider, [{ id: st.preview.id, name: pname, save_as_likes: saveLikes }]);
        st.results = res.results || []; st.view = 'results';
        refreshAll(); toast('Playlist imported');
      } catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    } else if (a === 'import-sel') {
      const items = st.playlists.filter(p => st.sel.has(p.id)).map(p => ({ id: p.id, name: p.name, save_as_likes: !!p.is_liked }));
      st.busy = 'import'; st.err = ''; draw();
      try {
        const res = await Linked.importPlaylists(st.provider, items);
        st.results = res.results || []; st.sel.clear(); st.view = 'results';
        refreshAll(); toast('Import complete');
      } catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    } else if (a === 'open-pl') {
      await sh.close(); afterLayers(() => openPage('playlist', { name: b.dataset.name }));
    } else if (a === 'hist') {
      st.histProvider = b.dataset.p; st.hist = null; st.err = ''; st.view = 'history'; st.busy = 'hist'; draw();
      try { st.hist = await Linked.pullHistory(st.histProvider, false); } catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    } else if (a === 'hist-commit') {
      st.busy = 'commit'; st.err = ''; draw();
      try {
        const d = await Linked.pullHistory(st.histProvider, true);
        toast(d.plays ? `Added ${count(d.plays, 'play')} from ${d.name}` : 'Nothing new to add');
        st.view = 'accounts';
      } catch (ex) { st.err = ex.message; }
      st.busy = ''; draw();
    }
  });
  Linked.info().then(async d => {
    st.info = d;
    if (initialProvider && d[initialProvider] && d[initialProvider].connected && d[initialProvider].supports_playlists) {
      const p = initialProvider; initialProvider = '';
      await openPlaylists(p); return;
    }
    draw();
  }).catch(e => { st.err = e.message; draw(); });
}
function deleteAccountSheet() {
  const sh = openSheet(`<div class="sheet-title">Delete your account?</div><div class="sheet-body" style="padding:0 16px 16px"><p class="muted" style="margin-bottom:14px">Your likes, playlists and listening history are deleted from ${esc(SITE.site_title || 'this server')} for good.</p><label class="lbl" for="da-pw">Password</label><input class="input" id="da-pw" type="password" autocomplete="current-password"><div class="form-err" id="da-err" role="alert"></div><button class="btn danger block" data-sa="go" style="margin-top:14px">Delete account</button></div>`, {
    go: async (b, close) => {
      const pw = sh.el.querySelector('#da-pw').value, err = sh.el.querySelector('#da-err');
      if (!pw) { err.textContent = 'Enter your password to confirm.'; return; }
      b.disabled = true;
      try { await deleteAccount(pw); close(); toast('Your account was deleted'); refreshAll(); }
      catch (e) { err.textContent = e.message; b.disabled = false; }
    },
  });
}
function changePasswordSheet() {
  const fresh = !U.passwordLogin;
  const sh = openSheet(`<div class="sheet-title">${fresh ? 'Set a password' : 'Change password'}</div><div class="sheet-body" style="padding:0 16px 16px">${fresh ? '<p class="muted" style="font-size:14px">Then you can sign in with a password as well as Discord.</p>' : '<label class="lbl" for="cp-old">Current password</label><input class="input" id="cp-old" type="password" autocomplete="current-password">'}<label class="lbl" for="cp-new">New password</label><input class="input" id="cp-new" type="password" autocomplete="new-password"><label class="lbl" for="cp-new2">Confirm new password</label><input class="input" id="cp-new2" type="password" autocomplete="new-password"><div class="form-err" id="cp-err"></div><button class="btn primary block" data-sa="save">Update password</button></div>`, {
    save: async (b, close) => {
      const g = id => (sh.el.querySelector(id) || {}).value || '', err = sh.el.querySelector('#cp-err');
      if (g('#cp-new').length < minPassword()) { err.textContent = `Use at least ${minPassword()} characters.`; return; }
      if (g('#cp-new') !== g('#cp-new2')) { err.textContent = "The new passwords don't match."; return; }
      b.disabled = true;
      try { await api('/api/user/change_password', { old_password: g('#cp-old'), new_password: g('#cp-new') }); U.passwordLogin = true; close(); toast(fresh ? 'Password set' : 'Password updated'); markDirty(['settings'], true); }
      catch (e) { err.textContent = e.message; b.disabled = false; }
    },
  });
}
function dialog(html, onReady) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="scrim"></div><div class="dialog" role="alertdialog" aria-modal="true">${html}</div>`;
    let result = null;
    const entry = openLayer(wrap, () => resolve(result));
    const finish = v => { result = v; H.closeEntry(entry); };
    wrap.querySelector('.scrim').addEventListener('click', () => finish(null));
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-dv]'); if (b) finish(b.dataset.dv === 'ok' ? (onReady ? onReady.value() : true) : null); });
    if (onReady) onReady.init(wrap, finish);
  });
}
function promptDlg({ title, value = '', ok = 'OK' }) {
  let input;
  return dialog(`<h3>${esc(title)}</h3><input class="field" maxlength="60" value="${esc(value)}" aria-label="${esc(title)}"><div class="btns"><button class="btn ghost" data-dv="cancel">Cancel</button><button class="btn primary" data-dv="ok">${esc(ok)}</button></div>`, {
    init(wrap, finish) {
      input = wrap.querySelector('input');
      input.focus(); input.select();
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(input.value.trim() || null); } });
    },
    value: () => input.value.trim() || null,
  });
}
function confirmDlg({ title, text, ok = 'OK', danger }) {
  return dialog(`<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}<div class="btns"><button class="btn ghost" data-dv="cancel">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-dv="ok">${esc(ok)}</button></div>`);
}
let toastTimer = 0;
function toast(msg, o = {}) {
  const host = byId('toast');
  host.innerHTML = `<div class="tst"><b>${esc(msg)}</b>${o.action ? `<button type="button">${esc(o.action)}</button>` : ''}</div>`;
  const el = host.firstChild;
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (o.action) el.querySelector('button').addEventListener('click', () => { hide(); o.onAction(); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, o.ms || (o.action ? 3800 : 2400));
}
/* ======================================================================
   11. Overlays: full player, lyrics & queue
   ====================================================================== */
const el = {
  mini: byId('mini'), miniArt: byId('mini-art'), miniT: byId('mini-t'), miniS: byId('mini-s'), miniLike: byId('mini-like'), miniProg: byId('mini-prog'), miniSlide: byId('mini-slide'),
  player: byId('player'), fpScroll: byId('fp-scroll'), fpArt: byId('fp-art'), fpTitle: byId('fp-title'), fpArtist: byId('fp-artist'), fpLike: byId('fp-like'),
  fpRange: byId('fp-range'), fpCur: byId('fp-cur'), fpDur: byId('fp-dur'), fpFromK: byId('fp-from-k'), fpFromN: byId('fp-from-n'), fpCards: byId('fp-cards'), fpDev: byId('fp-dev'),
  lyrics: byId('lyrics'), lyBody: byId('ly-body'), lyRange: byId('ly-range'), lyCur: byId('ly-cur'), lyDur: byId('ly-dur'), lyT: byId('ly-t'), lyS: byId('ly-s'),
  queue: byId('queue'), qBody: byId('q-body'), qFrom: byId('q-from'),
};
const overlay = { player: null, lyrics: null, queue: null };
function openOverlay(name) {
  if (overlay[name]) return;
  const node = el[name];
  node.classList.add('open'); node.setAttribute('aria-hidden', 'false');
  const release = holdFocus(node, { focus: false }); node.focus({ preventScroll: true });
  if (name === 'player') { document.body.classList.add('fp-open'); requestAnimationFrame(fitTitle); renderCards(); themePlayer(); }
  if (name === 'queue') renderQueue();
  if (name === 'lyrics') { renderLyrics(); requestAnimationFrame(() => syncLyrics(true)); }
  overlay[name] = { kind: 'layer', close: () => {
    overlay[name] = null;
    node.classList.remove('open', 'dragging'); node.style.transform = ''; node.setAttribute('aria-hidden', 'true'); release();
    if (name === 'player') { document.body.classList.remove('fp-open'); setThemeColor('#121212'); fpViz(); }
  } };
  H.push(overlay[name]);
  if (name === 'player') fpViz();
}
const closeOverlay = name => { if (overlay[name]) H.closeEntry(overlay[name]); };
// Visuals painted from the cover and driven by the music (web/app/immersive.js); they run only while Now Playing is open.
let fpScene = null;
function fpViz() {
  const Vis = window.AX.Vis;
  if (!Vis) return;
  if (!fpScene) fpScene = Vis.mount(byId('fp-viz'), { art: el.fpArt, len: .2 });
  const on = Vis.on && !!overlay.player;
  el.player.classList.toggle('viz', on); byId('fp-viz-btn').classList.toggle('on', Vis.on);
  if (on) { const t = curTrack(); fpScene.setTrack(t ? coverUrl(t.rel) : ''); fpScene.start(); } else fpScene.stop();
}
function themePlayer() {
  const t = curTrack();
  if (!t) return;
  if (!S.dynColor) { ['--pc', '--lc'].forEach(v => document.documentElement.style.removeProperty(v)); el.mini.style.removeProperty('--mc'); return; }
  const src = coverUrl(t.rel);
  dominant(src).then(c => {
    if (!c || curTrack() !== t) return;
    const root = document.documentElement.style;
    root.setProperty('--pc', tone(c, .3, .3));
    root.setProperty('--lc', tone(c, .4, .45, .75));
    el.mini.style.setProperty('--mc', tone(c, .26, .25));
    if (overlay.player) setThemeColor(`rgb(${tone(c, .3, .3)})`);
  });
}
function fitTitle() {
  const box = el.fpTitle, span = box.firstElementChild;
  box.classList.remove('marquee');
  const over = span.scrollWidth - box.clientWidth;
  if (over > 4 && !REDUCED.matches) { box.style.setProperty('--shift', `-${over + 48}px`); box.style.setProperty('--dur', `${Math.max(6, (over + 48) / 28)}s`); box.classList.add('marquee'); }
}
REDUCED.addEventListener('change', () => { if (overlay.player) fitTitle(); });
// AX.UI.track — core has already marked playing rows, like buttons, the tab title and the media session.
function onTrackChange(t) {
  el.mini.classList.toggle('hide', !t);
  if (!t) { closeOverlay('player'); return; }
  const al = albumOf(t), src = coverUrl(t.rel);
  document.body.classList.toggle('live', !!t.radio);
  document.body.classList.toggle('pod', !!t.pod);
  el.miniArt.src = src; el.miniT.textContent = t.title; el.miniS.textContent = t.artist; el.miniS.classList.remove('remote');
  el.fpArt.src = src; el.fpTitle.firstElementChild.textContent = t.title; el.fpArtist.textContent = t.artist;
  if (fpScene && fpScene.running) fpScene.setTrack(src);
  el.lyT.textContent = t.title; el.lyS.textContent = t.artist;
  const c = P.ctx;
  const kind = { radio: 'Playing from', album: 'Playing from album', artist: 'Playing from artist', playlist: 'Playing from playlist', liked: 'Playing from playlist', mix: 'Playing from mix', search: 'Playing from search', library: 'Playing from', list: 'Playing from' }[c && c.type] || 'Now playing';
  el.fpFromK.textContent = P.fromQueue ? 'Playing from queue' : kind;
  el.fpFromN.textContent = c ? c.name : al.title;
  themePlayer();
  if (overlay.player) { requestAnimationFrame(fitTitle); renderCards(); }
  $$('.ep-row[data-t]').forEach(r => r.classList.toggle('on', +r.dataset.t === t.id));
}
// Showing (and controlling) what another device plays, or (name null) not anymore.
function showRemote(name) {
  document.body.classList.toggle('remote', !!name);
  if (!name) { const t = curTrack(); el.miniS.textContent = t ? t.artist : ''; el.miniS.classList.remove('remote'); el.fpDev.innerHTML = ''; return; }
  el.miniS.textContent = `Playing on ${name}`; el.miniS.classList.add('remote');
  const t = curTrack();
  el.fpFromK.textContent = 'Now playing'; el.fpFromN.textContent = t ? albumOf(t).title : '';
  el.fpDev.innerHTML = `${ic(devIcon(Remote.dev), 'sm')}<span class="ell">Playing on ${esc(name)}</span>`;
}
const devIcon = d => (d && /^(desktop|windows)$/.test(d.kind)) || (d && !d.kind && /desktop|pc|mac|win|linux/i.test(d.name)) ? 'pc' : 'phone';
function showVolume() {
  const r = byId('fp-rvol-r'), v = volNow();
  if (r && !r.matches(':active')) { r.value = Math.round(v * 100); r.style.setProperty('--pct', v * 100 + '%'); }
}
byId('fp-rvol-r').addEventListener('input', e => { const v = e.target.value / 100; e.target.style.setProperty('--pct', v * 100 + '%'); setVolume(v); });
let lastSec = -1, scrubbing = false;
function updateProgress(force) {
  const lt = curTrack();
  if (lt && lt.radio && !Remote.on) {
    el.miniProg.style.transform = 'scaleX(0)';
    [el.fpRange, el.lyRange].forEach(r => { r.value = 0; r.style.setProperty('--pct', '0%'); r.parentElement.style.setProperty('--pct', '0%'); });
    el.fpCur.textContent = el.lyCur.textContent = fmt(audio.currentTime || 0);
    el.fpDur.textContent = el.lyDur.textContent = 'Live';
    return;
  }
  const dur = (P.pending ? P.dur : audio.duration) || P.dur || 0;
  const cur = P.pending ? P.pending.t : audio.currentTime || 0;
  const f = dur ? clamp(cur / dur, 0, 1) : 0;
  el.miniProg.style.transform = `scaleX(${f})`;
  if (!scrubbing && (overlay.player || overlay.lyrics || force)) {
    [el.fpRange, el.lyRange].forEach(r => { r.value = Math.round(f * 1000); r.style.setProperty('--pct', f * 100 + '%'); r.parentElement.style.setProperty('--pct', f * 100 + '%'); });
  }
  const sec = Math.floor(cur);
  if (sec !== lastSec || force) {
    lastSec = sec;
    if (!scrubbing) { el.fpCur.textContent = el.lyCur.textContent = fmt(cur); }
    el.fpDur.textContent = el.lyDur.textContent = fmt(dur);
  }
}
function bindRange(r) {
  r.addEventListener('input', () => {
    scrubbing = true;
    const dur = (P.pending ? P.dur : audio.duration) || 0, v = r.value / 1000;
    r.style.setProperty('--pct', v * 100 + '%'); r.parentElement.style.setProperty('--pct', v * 100 + '%');
    el.fpCur.textContent = el.lyCur.textContent = fmt(v * dur);
  });
  r.addEventListener('change', () => {
    const dur = (P.pending ? P.dur : audio.duration) || 0;
    seek(r.value / 1000 * dur);
    scrubbing = false;
    updateProgress(true);
  });
}
bindRange(el.fpRange); bindRange(el.lyRange);
WV.attach(byId('fp-seek'), byId('ly-seek'));

function renderCards() {
  const t = curTrack(); if (!t) { el.fpCards.innerHTML = ''; return; }
  if (t.radio) {
    const st = t.radio;
    const rows = [st.genre ? ['Genre', esc(st.genre)] : null, ['Station', st.shared ? 'On this server' : 'Yours'], st.homepage ? ['Website', `<a class="lnk" href="${esc(st.homepage)}" target="_blank" rel="noopener">${esc(st.homepage.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`] : null].filter(Boolean);
    el.fpCards.innerHTML = `<div class="fp-card rs-card"><div class="fp-card-h"><span>About the station</span>${st.editable ? '<button data-act="radio-edit-cur">Edit</button>' : ''}</div><div class="rs-about"><b>${esc(st.name)}</b><div class="muted">${t.song ? 'Playing now: ' + esc(t.song) : "This station doesn't say what's on"}</div>${rows.map(([k, v]) => `<div class="rs-kv"><span class="muted">${k}</span><span>${v}</span></div>`).join('')}</div></div>`;
    return;
  }
  if (t.pod) {
    const al = albumOf(t), st = Pod.state(t);
    el.fpCards.innerHTML = `<div class="fp-card"><div class="fp-card-h"><span>${esc(Pod.date(t.pod.date) || 'Episode')}</span><button data-act="open" data-k="pod" data-id="${esc(t.pod.pid)}">All episodes</button></div><div class="book-prog">${st.done || !st.started ? '' : `<div class="book-bar"><i style="width:${Math.round(st.pct * 100)}%"></i></div>`}<span>${esc(Pod.line(t))}</span></div>`
      + `<div class="book-acts"><button class="pill-btn" data-act="book-speed">Speed ${esc(Book.speedLabel())}</button><button class="pill-btn" data-act="sleep">Sleep timer</button><button class="pill-btn" data-act="ep-mark" data-t="${t.id}">${st.done ? 'Not played' : 'Mark as played'}</button></div></div>`
      + (t.pod.notes ? `<div class="fp-card"><div class="fp-card-h"><span>About this episode</span></div><div class="pod-notes">${esc(t.pod.notes)}</div></div>` : '');
    void al;
    return;
  }
  if (Book.is(t)) {
    const al = albumOf(t), st = Book.state(al), ch = Book.chapters(t), cur = Book.chapterAt(t, curTime());
    const chap = ch.length ? `<div class="fp-card"><div class="fp-card-h"><span>Chapters</span><button data-act="book-chapters">${ic('list', 'sm')}All ${ch.length}</button></div><div class="book-now"><b>${cur >= 0 ? esc(ch[cur].title) : ''}</b><div class="muted">Chapter ${cur + 1} of ${ch.length}</div></div></div>` : '';
    el.fpCards.innerHTML = chap + `<div class="fp-card"><div class="fp-card-h"><span>${esc(al.title)}</span><button data-act="open" data-k="album" data-id="${al.id}">Open</button></div><div class="book-prog">${st.done ? '' : `<div class="book-bar"><i style="width:${Math.round(st.pct * 100)}%"></i></div>`}<span>${esc(Book.line(al))}</span></div>`
      + `<div class="book-acts"><button class="pill-btn" data-act="book-speed">Speed ${esc(Book.speedLabel())}</button><button class="pill-btn" data-act="sleep">Sleep timer</button></div></div>`;
    return;
  }
  const ar = artistOf(t);
  const up = (P.queue.length ? P.queue.slice(0, 3) : upcoming(3).map(u => u.id)).map(id => L.tracks[id]).filter(Boolean);
  el.fpCards.innerHTML = `<div class="fp-card lyr-card" data-act="open-lyrics"><div class="fp-card-h"><span>Lyrics</span><button data-act="open-lyrics">${ic('mic', 'sm')}Show lyrics</button></div><div class="lyr-peek"><div class="lyr-lines" id="lyr-peek"></div></div></div>`
    + (up.length ? `<div class="fp-card next-card"><div class="fp-card-h"><span>Next in queue</span><button data-act="open-queue">Open queue</button></div><div style="padding:6px 0 8px">${up.map(u => `<div class="row" data-act="open-queue"><div class="row-art">${img(coverUrl(u.rel, 96))}</div><div class="meta"><div class="t">${esc(u.title)}</div><div class="s"><span>${esc(u.artist)}</span></div></div></div>`).join('')}</div></div>` : '')
    + `<div class="fp-card about-card" data-act="open-cur-artist"><div class="about-img">${img(coverUrl(ar.cover))}<span>About the artist</span></div><div class="about-body"><div class="flex1"><b>${esc(ar.name)}</b><div class="muted" style="font-size:13px;margin-top:3px">${count(ar.trackIds.length, 'song')} • ${count(ar.albumIds.length, 'release')}</div></div><button class="pill-btn${U.follows.includes(ar.key) ? ' on' : ''}" data-act="follow" data-id="${ar.id}" data-follow="${ar.id}">${U.follows.includes(ar.key) ? 'Following' : 'Follow'}</button></div></div>`;
  renderLyricsPeek();
}

/* Lyrics (loading & timing live in core; this renders them) */
let lyTouchedAt = 0;
function renderLyrics() {
  const box = el.lyBody;
  box.classList.toggle('lyr-plain', !LY.synced);
  const t = curTrack(), edit = t && LyrSync.ok(t) && LY.state !== 'loading'
    ? `<button class="btn ghost lyr-edit" data-act="lyr-sync">${LY.state === 'ok' ? (LY.synced ? 'Sync lyrics' : 'Time these lyrics') : 'Add lyrics'}</button>` : '';
  box.innerHTML = (LY.state === 'ok' ? LY.lines.map((l, i) => `<div class="ll" data-ly="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('') : `<div class="lyr-msg">${esc(lyMsg())}</div>`) + edit;
  renderLyricsPeek();
}
function renderLyricsPeek() {
  const peek = byId('lyr-peek'); if (!peek) return;
  const card = peek.closest('.fp-card');
  if (card) card.hidden = LY.state === 'none';
  peek.innerHTML = LY.state === 'ok' ? LY.lines.map((l, i) => `<div class="ll${!LY.synced ? ' on' : ''}" data-ly="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('') : `<div class="lyr-msg">${esc(lyMsg())}</div>`;
  LY.idx = -1;
  syncLyrics(true);
}
// AX.UI.lyricLine — core found the active line; highlight it and keep it in view.
function lyricLine(i, force) {
  [el.lyBody, byId('lyr-peek')].forEach(box => {
    if (!box) return;
    $$('.ll', box).forEach((n, k) => { n.classList.toggle('on', k === i); n.classList.toggle('past', k < i); });
  });
  const line = i >= 0 ? el.lyBody.querySelector(`[data-ly="${i}"]`) : null;
  if (overlay.lyrics && line && now() - lyTouchedAt > 3500) el.lyBody.scrollTo({ top: line.offsetTop - el.lyBody.clientHeight * .32, behavior: force ? 'auto' : smooth() });
  const peek = byId('lyr-peek');
  if (peek) { const pl = i >= 0 ? peek.querySelector(`[data-ly="${i}"]`) : null; peek.style.transform = `translateY(${pl ? -Math.max(0, pl.offsetTop - 70) : 0}px)`; }
}
el.lyBody.addEventListener('touchstart', () => { lyTouchedAt = now(); }, { passive: true });
el.lyBody.addEventListener('click', e => { const l = e.target.closest('.ll'); if (l && LY.synced) { seek(LY.lines[+l.dataset.ly].t); lyTouchedAt = 0; if (audio.paused) play(); } });

/* Queue */
function refreshQueue() { if (overlay.queue) renderQueue(); if (overlay.player) renderCards(); }
function renderQueue() {
  const t = curTrack();
  el.qFrom.textContent = P.ctx ? `Playing from ${P.ctx.name}` : '';
  if (!t) { el.qBody.innerHTML = emptyHtml('queue', 'Your queue is empty', 'Play something to get started.'); return; }
  const qrow = (id, idx, kind, removable) => { const x = L.tracks[id]; return `<div class="trk" data-q="${kind}" data-qi="${idx}" data-t="${id}"><div class="row-art">${img(coverUrl(x.rel, 96))}</div><div class="meta"><div class="t">${esc(x.title)}</div><div class="s"><span class="dl-slot" data-dl="${id}">${dlBadge(x.rel)}</span><span>${esc(x.artist)}</span></div></div>${removable ? `<button class="row-act" data-act="q-remove" data-qi="${idx}" aria-label="Remove">${ic('minus-c', 'md')}</button><div class="drag-h" data-drag aria-label="Reorder">${ic('drag')}</div>` : ''}</div>`; };
  let h = `<div class="q-sec"><span>Now playing</span>${queueSongs(1).length ? '<button data-act="queue-save">Save as playlist</button>' : ''}</div><div class="trk playing" data-act="close-queue" data-t="${t.id}"><div class="row-art">${img(coverUrl(t.rel, 96))}${EQB}</div><div class="meta"><div class="t">${esc(t.title)}</div><div class="s"><span>${esc(t.artist)}</span></div></div></div>`;
  if (P.queue.length) h += `<div class="q-sec"><span>Next in queue</span><button data-act="q-clear">Clear queue</button></div><div class="rows" id="q-user">${P.queue.map((id, i) => qrow(id, i, 'user', true)).join('')}</div>`;
  else if (QueueHistory && QueueHistory.stack.length) h += `<div class="q-sec"><span>Queue history</span><button data-act="queue-restore">Restore previous (${QueueHistory.stack[0].queue.length})</button></div>`;
  const up = upcoming(60);
  const autoUp = !up.length ? Autoplay.upcoming(40) : null;
  if (up.length) h += `<div class="q-sec"><span>Next from: ${esc(P.ctx.name)}</span></div><div class="rows">${up.map(u => qrow(u.id, u.pos, 'ctx', false)).join('')}</div>`;
  else if (autoUp && autoUp.ids.length) h += `<div class="q-sec"><span>Autoplay · ${esc(autoUp.label)}</span></div><div class="rows">${autoUp.ids.map((id, i) => qrow(id, i, 'auto', false)).join('')}</div>`;
  else if (S.autoplay && Autoplay.busy) h += `<div class="list-foot">${ic('radio', 'sm')} Finding similar songs…</div>`;
  else if (S.autoplay) h += `<div class="list-foot">${ic('radio', 'sm')} Autoplay will keep similar music going after this.</div>`;
  el.qBody.innerHTML = h;
  const userList = byId('q-user');
  if (userList) dragSort(userList, '.trk', '.q-body', queueMove);
}
el.qBody.addEventListener('click', e => {
  if (e.target.closest('[data-act]')) return;
  const row = e.target.closest('.trk[data-q]'); if (!row) return;
  e.stopPropagation();
  const i = +row.dataset.qi;
  if (row.dataset.q === 'user') queueJump(i); else if (row.dataset.q === 'auto') Autoplay.jump(i); else ctxJump(i);
  haptic();
}, true);

/* ======================================================================
   12. Actions, gestures, Connect & boot
   ====================================================================== */
const ACT = {
  'switch-profile': () => profilesSheet(),
  'edit-taste': () => tasteSheet(),
  'eq-output': b => { setEqOutput(b.dataset.o); renderPage(curPage(), true); },
  'queue-restore': () => { if (QueueHistory && QueueHistory.restore(0)) renderQueue(); },
  'vibe-tuner': () => window.AX.Vibe && window.AX.Vibe.open(),
  'release-radar': () => window.AX.Radar && window.AX.Radar.open(),
  jukebox: () => window.AX.Jukebox && window.AX.Jukebox.open(),
  'car-mode': () => window.AX.CarMode && window.AX.CarMode.open(),
  'tv-mode': () => { location.href = '/tv'; },
  'import-url': () => importPlaylistUrlSheet(),
  'screen-info': () => vpInfo(),
  'install-app': async () => { if (await installApp() === 'ios') iosGuideSheet(); },
  'app-banner-close': b => { LS.setRaw(APP_BANNER, String(Date.now())); const x = b.closest('.app-banner'); if (x) x.remove(); },
  back: goBack,
  'find-cancel': () => {
    const pg = curPage();
    if (pg) blurInside(pg.el);
    if (pg && pg.view === 'find') {
      if (pg._entry && H.top() === pg._entry) { H.closeEntry(pg._entry); return; }
      if (pg._entry) pg._entry._closed = true;
      popPage(pg.tab, true, pg);
      return;
    }
    goBack();
  },
  tab: b => switchTab(b.dataset.tab),
  'retry-page': () => { const pg = curPage(); if (pg) { renderPage(pg); showPage(pg); } },
  nav: b => { const cur = curPage(); if (cur && b.dataset.view === cur.view) return; openPage(b.dataset.view, {}); },
  'set-sec': b => openPage('settings', { sec: b.dataset.sec }),
  open: async b => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'fa-artist') {
      const ar = await Social.resolveArtist(id, { username: b.dataset.u || '' });
      if (ar) openPage('artist', { id: ar.id });
      return;
    }
    const pg = curPage();
    if (pg && pg.view === 'find') {
      const key = k === 'album' ? L.albums[+id] && L.albums[+id].key : k === 'artist' ? L.artists[+id] && L.artists[+id].key : k === 'track' ? L.tracks[+id] && L.tracks[+id].rel : id;
      if (key != null) rememberSearch(k, key);
    }
    openItem(k, id);
  },
  discog: b => openPage('discog', { key: L.artists[+b.dataset.id].key }),
  'play-ctx': b => {
    const ctx = CTX.get(b.dataset.pc); if (!ctx) return;
    haptic();
    if (ctxPlaying(ctx)) togglePlay(); else playCtx(ctx, -1);
  },
  toggle: togglePlay,
  next: () => { haptic(); next(); },
  prev,
  shuffle: () => setShuffle(!P.shuffle),
  repeat: cycleRepeat,
  'shuffle-all': () => { haptic(); shuffleAll(); },
  like: b => toggleLike(L.tracks[+b.dataset.t], b),
  'src-get': async b => {
    const o = b.dataset.t != null ? L.tracks[+b.dataset.t] : b.dataset.k === 'artist' ? L.artists[+b.dataset.id] : L.albums[+b.dataset.id];
    if (!o) return;
    haptic();
    await Src.get(o.item, b);
    if (Src.wasAsked(o.item) && b.isConnected && b.classList.contains('row-get')) b.outerHTML = `<span class="row-act liked" aria-label="Asked for">${ic('check-c', 'md')}</span>`;
  },
  'like-cur': b => toggleLike(curTrack(), b),
  rate: b => { const id = Ratings.idOf(b); if (id != null) Ratings.tap(id, +b.dataset.n); },
  more: b => {
    const row = b.closest('[data-ctx]'), ctx = row && CTX.get(row.dataset.ctx);
    trackSheet(L.tracks[+b.dataset.t], { plName: ctx && ctx.plName, cplId: ctx && ctx.cplId });
  },
  'more-cur': () => { const t = curTrack(); if (t) trackSheet(t, { player: true }); },
  'more-ctx': b => ctxSheet(b.dataset.k, b.dataset.id),
  'open-player': () => { if (curTrack()) { haptic(); openOverlay('player'); } },
  'close-player': () => closeOverlay('player'),
  viz: () => { if (!window.AX.Vis) return; haptic(); window.AX.Vis.toggle(); fpViz(); toast(window.AX.Vis.on ? 'Visuals on' : 'Visuals off'); },
  'open-lyrics': () => openOverlay('lyrics'),
  'close-lyrics': () => closeOverlay('lyrics'),
  'lyr-sync': () => { const t = curTrack(); if (t) lyricSyncSheet(t); },
  'open-queue': () => openOverlay('queue'),
  'party': () => afterLayers(() => openPage('party')),
  'party-join': b => window.AX.Party && window.AX.Party.join('', b.dataset.id),
  'close-queue': () => closeOverlay('queue'),
  'open-cur-artist': () => { const t = curTrack(); if (t && t.radio) afterLayers(() => openPage('radio')); else if (t && t.pod) afterLayers(() => openPage('podcast', { id: t.pod.pid })); else if (t) afterLayers(() => openPage('artist', { id: t.artistId })); },
  'open-ctx': () => {
    const c = P.ctx; if (!c) return;
    const k = c.recent || '';
    if (k.startsWith('album:')) { const al = L.albumByKey.get(k.slice(6)); if (al) afterLayers(() => openPage('album', { id: al.id })); }
    else if (k.startsWith('artist:')) { const ar = L.artistByKey.get(k.slice(7)); if (ar) afterLayers(() => openPage('artist', { id: ar.id })); }
    else if (k.startsWith('playlist:')) afterLayers(() => openPage('playlist', { name: k.slice(9) }));
    else if (k.startsWith('mix:')) afterLayers(() => openPage('mix', { id: k.slice(4) }));
    else if (k === 'liked') afterLayers(() => openPage('liked'));
    else if (k === 'downloads') afterLayers(() => openPage('downloads'));
    else if (k === 'radio' || k.startsWith('radio:')) afterLayers(() => openPage('radio'));
    else if (k === 'books') afterLayers(() => openPage('books'));
    else if (k.startsWith('pod:')) afterLayers(() => openPage('podcast', { id: k.slice(4) }));
  },
  devices: devicesSheet,
  sleep: sleepSheet,
  'share-cur': () => { const t = curTrack(); if (!t) return; if (window.AX.Moments) window.AX.Moments.open(t); else share(t.title, `${t.title} by ${t.artist}`, trackLink(t)); },
  karaoke: () => { if (window.AX.Karaoke) window.AX.Karaoke.open(); },
  'dl-ctx': b => { const ctx = CTX.get(b.dataset.dlc); if (ctx) toggleCtxDownload(ctx); },
  'save-album': b => toggleSaveAlbum(L.albums[+b.dataset.id]),
  follow: b => toggleFollow(L.artists[+b.dataset.id]),
  'artist-more': () => { const pg = curPage(); pg.state.more = !pg.state.more; renderPage(pg, true); },
  'discog-filter': b => { const pg = curPage(); pg.state.f = b.dataset.f; renderPage(pg, true); },
  'find-filter': b => { const pg = curPage(); if (pg && pg.view === 'find' && pg.rerunSearch) { pg.state.f = b.dataset.f; pg.rerunSearch(); pg.el.scrollTop = 0; } },
  'forget-search': b => { forgetSearch(b.dataset.sk, b.dataset.skey); const pg = curPage(); if (pg && pg.rerunSearch) pg.rerunSearch(); },
  'clear-searches': () => { clearSearches(); const pg = curPage(); if (pg && pg.rerunSearch) pg.rerunSearch(); },
  'src-look': () => { const pg = curPage(); if (pg && pg.lookFurther) pg.lookFurther(); },
  'new-playlist': () => {
    const collab = collabOn() && Social.friends().length;
    const radio = Radio.on() && (Radio.canAdd || Radio.canShare);
    openSheet(`<div class="sheet-title">Create</div><div class="sheet-body">${si('pl', 'note', 'Playlist', { note: 'Just for you' })}${Smart.on() ? si('spl', 'tune', 'Smart playlist', { note: 'Fills itself' }) : ''}${collab ? si('cpl', 'people', 'Collaborative playlist', { note: 'With friends' }) : ''}${radio ? si('rs', 'radio', 'Radio station', { note: 'From the internet' }) : ''}${si('plf', 'folder', 'Playlist folder', { note: 'Group your playlists' })}${si('imp', 'arrow-dn', 'Import playlist', { note: 'From a file' })}${U.token && feat('linked_accounts') ? si('lnk', 'link', 'Import from Spotify / YouTube Music', { note: 'Private playlists & Liked Songs' }) : ''}</div>`, {
      plf: (b, close) => close().then(() => createFolder()),
      imp: (b, close) => { importPlaylist(); close(); },      // the file picker has to open from the tap itself (iPhone)
      lnk: (b, close) => close().then(() => linkedAccountsSheet()),
      pl: (b, close) => close().then(() => createPlaylist([])), cpl: (b, close) => close().then(newCollab), spl: (b, close) => close().then(() => smartSheet()), rs: (b, close) => close().then(() => radioSheet()),
    });
  },
  'spl-edit': () => smartSheet(curPage().params.id),
  'radio-add': () => radioSheet(),
  'ep-play': b => { const t = L.tracks[+b.dataset.t]; if (!t) return; haptic(); Pod.play(t, epList(b)); },
  'ep-mark': b => { const t = L.tracks[+b.dataset.t]; if (t) { haptic(); Pod.mark(t, !Pod.state(t).done); } },
  'ep-more': b => { const t = L.tracks[+b.dataset.t]; if (t) episodeSheet(t); },
  'ep-notes': b => { const n = b.closest('.ep-row'); if (n) n.classList.toggle('open'); },
  'pod-play': b => { haptic(); if (P.ctx && P.ctx.recent === 'pod:' + b.dataset.id) togglePlay(); else Pod.playLatest(b.dataset.id); },
  'pod-follow': b => podFollow(b.dataset.id, b),
  'pod-more': b => podSheet(b.dataset.id),
  'pod-all': () => { const pg = curPage(); pg.state = { ...(pg.state || {}), all: true }; renderPage(pg, true); },
  'pod-clear': () => { Object.assign(PODQ, { q: '', res: null, err: '' }); renderPage(curPage(), true); },
  'pod-import': async () => {
    try { const d = await Pod.importFile(); if (d) toast(Pod.importNote(d), { ms: 6500 }); } catch (e) { toast(e.message); }
  },
  'pod-export': () => Pod.exportFile().catch(e => toast(e.message)),
  'pod-about': b => b.classList.toggle('clamp3'),
  'book-back': () => Book.skip(-15),
  'book-fwd': () => Book.skip(30),
  'book-speed': speedSheet,
  'book-chapters': chaptersSheet,
  'book-resume': () => { const ctx = itemCtx('books', ''); if (ctx) playCtx(ctx, -1); },
  'radio-edit-cur': () => { const t = curTrack(); if (t && t.radio) radioSheet(t.radio.id); },
  'lib-filter': b => { const pg = curPage(); pg.state.f = pg.state.f === b.dataset.f ? '' : b.dataset.f; renderPage(pg); },
  'lib-sort': () => sortSheet(S.libSort, Object.entries(SORTS), k => { S.libSort = k; saveS(); markDirty(['library'], true); }),
  'lib-view': () => { S.libView = S.libView === 'grid' ? 'list' : 'grid'; saveS(); markDirty(['library'], true); },
  'lib-search': () => { const pg = curPage(); pg.state.searching = !pg.state.searching; pg.state.q = ''; pg.state.focus = pg.state.searching; renderPage(pg); },
  'pl-sort': () => { const pg = curPage(), name = pg.view === 'cpl' ? 'cpl:' + pg.params.id : pg.params.name; sortSheet(PlSort.get(name), PlSort.OPTS, k => { PlSort.set(name, k); renderPage(pg); }); },
  'liked-sort': () => { const pg = curPage(); sortSheet(pg.state.sort, [['recent', 'Recently liked'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['rating', 'Highest rated']], k => { pg.state.sort = k; renderPage(pg); }); },
  'pl-add': () => addSongsSheet(curPage().params.name),
  'pl-add-one': b => { const n = curPage().params.name; addToPlaylist(n, [+b.dataset.t]); toast(`Added to ${n}`); haptic(10); },
  'pl-edit': () => { const pg = curPage(); pg.state.edit = !pg.state.edit; renderPage(pg, true); },
  'pl-remove': b => { const pg = curPage(), t = L.tracks[+b.dataset.t]; const undo = removeFromPlaylist(pg.params.name, [t.rel]); toast(`Removed from ${pg.params.name}`, { action: 'Undo', onAction: undo }); },
  'mix-save': b => { const m = getMix(b.dataset.id); if (m) saveMixAsPlaylist(m); },
  'q-clear': queueClear,
  'queue-save': () => { const ids = queueSongs(); if (ids.length) playlistPicker(ids, { title: `Save ${count(ids.length, 'song')} as a playlist`, suggested: queueSongsName() }); },
  'q-remove': b => { queueRemove(+b.dataset.qi); haptic(); },
  'px-menu': b => { const it = window.AX.Plugins && window.AX.Plugins.menuItems()[+b.dataset.i]; if (it) it.run(); },
  'dl-remove-all': async () => { if (Off.set.size && await confirmDlg({ title: 'Remove all downloads?', text: `${count(Off.set.size, 'song')} will be removed from this device.`, ok: 'Remove', danger: true })) { await Off.removeAll(); toast('All downloads removed'); } },
  'dl-cancel-all': () => { Off.cancel([...Off.queue, ...Off.active.keys()]); toast('Downloads cancelled'); markDirty(['downloads'], true); },
  'set-autoplay': () => { S.autoplay = !S.autoplay; saveS(); if (S.autoplay) Autoplay.prefetch(); else Autoplay.clear(); UI.queue(); markDirty(['settings'], true); },
  'set-smartshuffle': () => { S.smartShuffle = !S.smartShuffle; saveS(); markDirty(['settings'], true); },
  'set-smart': () => { S.smart = S.smart === false; saveS(); window.AX.SM.refresh(); markDirty(['settings'], true); },
  'set-xf': xfSheet,
  'set-gapless': () => { S.gapless = S.gapless === false; saveS(); markDirty(['settings'], true); },
  'set-matchvol': () => { S.matchVol = !S.matchVol; saveS(); window.AX.SM.refresh(); markDirty(['settings'], true); },
  'set-normalize': toggleNormalize,
  'set-wave': () => { S.wave = S.wave === false; saveS(); WV.show(curTrack()); refreshAll(); },
  'set-dyncolor': () => { S.dynColor = !S.dynColor; saveS(); if (!S.dynColor) $$('.page').forEach(p => p.style.removeProperty('--c')); themePlayer(); refreshAll(); },
  'set-boost': boostSheet,
  boost: b => setBoost(+b.dataset.v),
  'set-accent': b => setAccent(b.dataset.c),
  'eq-toggle': toggleEq,
  'eq-preset': b => setEqPreset(b.dataset.p),
  'rename-device': async () => { const n = await promptDlg({ title: 'Device name', value: Connect.name, ok: 'Save' }); if (n) { Connect.rename(n); markDirty(['settings'], true); } },
  'clear-cache': async () => { if (!(await confirmDlg({ title: 'Clear cached data?', text: 'The library will be downloaded again. Your downloads, likes and playlists are kept.', ok: 'Clear' }))) return; try { await caches.delete(META_CACHE); } catch (e) { /* ignore */ } location.reload(); },
  'desktop-site': () => { document.cookie = 'axdio_view=desktop; path=/; max-age=31536000; samesite=lax'; location.href = '/'; },
  logout: async () => { if (await confirmDlg({ title: 'Log out?', text: 'Downloads stay on this device.', ok: 'Log out' })) { Social.stop(); signOut(); } },
  'fa-play': b => Social.playSong(b.dataset.rel || '', { username: b.dataset.u || '', title: b.dataset.title || '', artist: b.dataset.artist || '', at: +b.dataset.at || 0 }),
  'fa-artist': async b => {
    const ar = await Social.resolveArtist(b.dataset.artist || b.dataset.id, { username: b.dataset.u || '', src: b.dataset.src || '', artist_id: b.dataset.aid || '' });
    if (ar) openPage('artist', { id: ar.id });
  },
  'discord-link': () => discordLink(),
  'discord-unlink': async () => { if (await confirmDlg({ title: 'Disconnect Discord?', text: "You won't be able to sign in with Discord until you connect it again.", ok: 'Disconnect' })) { try { await discordUnlink(); toast('Discord disconnected'); markDirty(['settings'], true); } catch (e) { toast(e.message); } } },
  'presence-setup': () => presenceSheet(),
  'open-user': b => openPage('user', { u: b.dataset.u }),
  'friend-act': b => friendAct(b.dataset.a, b.dataset.u),
  'friend-more': b => friendSheet(b.dataset.u),
  dm: b => openDM(b.dataset.u),
  'fr-tab': b => { const pg = curPage(); pg.state.tab = b.dataset.t; renderPage(pg); },
  'blocked-list': () => {
    const list = Social.me.blocked || [];
    openSheet(`<div class="sheet-title">Blocked people</div><div class="sheet-body">${list.length ? list.map(c => `<div class="pick">${personAvatar(c, 'pr-av')}<div class="meta"><div class="t">${esc(c.display_name)}</div><div class="s"><span>@${esc(c.username)}</span></div></div><button class="btn ghost sm" data-sa="unblock" data-u="${esc(c.username)}">Unblock</button></div>`).join('') : '<p class="list-foot" style="text-align:center">Nobody is blocked.</p>'}</div>`,
      { unblock: async b => { await friendAct('unblock', b.dataset.u); b.closest('.pick').remove(); } });
  },
  'set-share-activity': () => Social.setting('share_activity', !(Social.me.settings || {}).share_activity).then(() => markDirty(['settings'], true)).catch(e => toast(e.message)),
  'set-discoverable': () => Social.setting('discoverable', !(Social.me.settings || {}).discoverable).then(() => markDirty(['settings'], true)).catch(e => toast(e.message)),
  'open-chat': b => openPage('thread', { c: b.dataset.c }),
  'new-chat': () => newChat(),
  'self-chat': () => openSelfChat(),
  'chat-older': () => Chat.older(curPage().params.c),
  'chat-more': () => { const c = Chat.byId.get(curPage().params.c); if (c) chatSheet(c); },
  'chat-attach': () => { const t = curTrack(); if (!t) { toast('Play something first, then share it here'); return; } Chat.send(curPage().params.c, '', { a: attachTrack(t) }).catch(e => toast(e.message)); },
  'att-open': b => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'track') { const t = L.tracks[+id]; if (t) openPage('album', { id: t.albumId }); } else if (k === 'album') openPage('album', { id: +id }); else if (k === 'artist') openPage('artist', { id: +id }); else if (k === 'cpl') openPage('cpl', { id });
  },
  'att-play': b => { const k = b.dataset.k, id = b.dataset.id; if (k === 'track' && +b.dataset.at && window.AX.Moments) { window.AX.Moments.play(L.tracks[+id], +b.dataset.at); return; } if (k === 'track') { playTrackAlone(+id); return; } const ctx = itemCtx(k, id); if (ctx) playCtx(ctx, -1); },
  safety: b => safetySheet(b.dataset.u),
  'group-info': () => groupSheet(curPage().params.c),
  'e2ee-setup': () => e2eeSetup(false),
  'e2ee-unlock': () => unlockSheet(),
  'e2ee-link': () => linkSheet(),
  'e2ee-reset': async () => { if (await confirmDlg({ title: 'Reset private messages?', text: "New keys for your account: messages sent before can't be read on any of your devices, and friends see that your security code changed.", ok: 'Reset', danger: true })) e2eeSetup(true); },
  'rk-show': () => { const rk = E2EE.recoveryKey(); if (rk) recoverySheet(rk, false); else toast("This phone doesn't have your recovery key. Make a new one instead."); },
  'rk-new': async () => { if (await confirmDlg({ title: 'Make a new recovery key?', text: 'The old one stops working.', ok: 'Make new key' })) { try { recoverySheet(await E2EE.newRecoveryKey(), true); } catch (e) { toast(e.message); } } },
  'cpl-add': () => addToCollabSheet(curPage().params.id),
  'cpl-invite': () => inviteSheet({ cid: curPage().params.id }),
  'cpl-remove': b => { const pg = curPage(), t = L.tracks[+b.dataset.t]; const undo = Collab.remove(pg.params.id, [t.rel]); toast('Removed', { action: 'Undo', onAction: undo }); },
  'edit-profile': editProfileSheet,
  'change-pw': changePasswordSheet,
  quality: b => qualitySheet(!!b.dataset.cell),
  'devices-signed': sessionsSheet,
  'qs-approve': () => approveSheet(),
  subsonic: subsonicSheet,
  scrobbling: scrobblingSheet,
  'linked-accounts': () => linkedAccountsSheet(),
  'delete-account': deleteAccountSheet,
  'export-data': () => exportMyData().then(() => toast('Downloading your data'), e => toast(e.message)),
  'auth-mode': b => { const pg = curPage(); pg.state.mode = b.dataset.m; renderPage(pg); },
};

/* Gestures: long-press menus, swipe-to-queue, swipe-to-skip, drag-to-close */
const G = { row: null, x0: 0, y0: 0, dx: 0, mode: '', lp: 0, lpAt: 0 };
function longPress(target) {
  const t = target.dataset.t != null && target.classList.contains('trk') ? L.tracks[+target.dataset.t] : null;
  if (t && !target.dataset.q) { const list = target.closest('[data-ctx]'), ctx = list && CTX.get(list.dataset.ctx); trackSheet(t, { plName: ctx && ctx.plName, cplId: ctx && ctx.cplId }); return; }
  const k = target.dataset.k;
  if (k === 'album' || k === 'artist' || k === 'playlist' || k === 'mix' || k === 'liked') ctxSheet(k, target.dataset.id);
  else if (k === 'station') stationSheet(target.dataset.id);
  else if (k === 'pod') podSheet(target.dataset.id);
  else if (target.classList.contains('ep-row')) episodeSheet(L.tracks[+target.dataset.t]);
  else if (k === 'track') trackSheet(L.tracks[+target.dataset.id]);
}
// On-screen keyboard: while a text field has focus on a touch screen, body.kb hides the bottom bar and mini player
// (iOS keeps fixed bars on the page behind the keyboard and shows them floating mid-screen as it scrolls the page up).
// When the keyboard goes away, iOS can leave the whole page scrolled up by its height: put it back.
const touchScreen = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })();
if (touchScreen) {
  const clearKbSoon = () => {
    if (isTypingEl(document.activeElement)) return;   // moved to the next field: the keyboard stays up
    document.body.classList.remove('kb');
    resetViewportScroll(true);
  };
  document.addEventListener('focusin', e => {
    if (isTypingEl(e.target)) { document.body.classList.add('kb'); resetViewportScroll(); }
  });
  document.addEventListener('focusout', () => {
    setTimeout(clearKbSoon, 60);
    // iOS keyboard dismissal animates for ~250-350ms and can adjust viewport scroll at the end.
    setTimeout(clearKbSoon, 340);
  });
  if (window.visualViewport) {
    const onVv = () => {
      if (!isTypingEl(document.activeElement)) {
        document.body.classList.remove('kb');
        resetViewportScroll(true);
      } else {
        resetViewportScroll();
      }
    };
    window.visualViewport.addEventListener('resize', onVv);
    window.visualViewport.addEventListener('scroll', onVv);
  }
}
// iPhone/iPad: keep the root anchored at (0, 0) after rotation, resume, or keyboard dismissal
// (the full-screen height itself is handled by CSS 100vh in standalone mode rather than negative bottom offsets).
const VP = { probe: null };
function vpProbe() {
  if (!VP.probe) {
    VP.probe = document.createElement('div');
    VP.probe.setAttribute('aria-hidden', 'true');
    VP.probe.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;visibility:hidden;pointer-events:none;z-index:-1;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)';
    document.body.appendChild(VP.probe);
  }
  const r = VP.probe.getBoundingClientRect(), cs = getComputedStyle(VP.probe);
  const land = matchMedia('(orientation: landscape)').matches;
  const sw = screen.width || 0, sh = screen.height || 0;
  const screenH = land ? Math.min(sw, sh) : Math.max(sw, sh);
  const bodyH = Math.round(document.body.getBoundingClientRect().height);
  const navEl = byId('nav');
  const navBottom = navEl ? Math.round(navEl.getBoundingClientRect().bottom) : 0;
  return { boxH: Math.round(r.bottom), bodyH, navBottom, screenH, innerH: window.innerHeight, vvH: window.visualViewport ? Math.round(visualViewport.height) : null,
    clientH: document.documentElement.clientHeight, sat: parseFloat(cs.paddingTop) || 0, sab: parseFloat(cs.paddingBottom) || 0, land };
}
if (IOS) {
  const resetView = () => {
    if (!isTypingEl(document.activeElement)) { document.body.classList.remove('kb'); resetViewportScroll(true); }
    else resetViewportScroll();
    if (VP.info) vpInfo(true);
  };
  window.addEventListener('load', resetView);
  window.addEventListener('resize', resetView);
  window.addEventListener('orientationchange', () => setTimeout(resetView, 300));
  window.addEventListener('pageshow', resetView);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resetView(); });
}
// Screen numbers for checking this on a phone: tap Version in Settings, or open the player with ?debug=vp.
function vpInfo(refresh) {
  if (refresh && !VP.info) return;
  if (!refresh && VP.info) { VP.info.remove(); VP.info = null; return; }
  const m = vpProbe();
  if (!VP.info) {
    VP.info = document.createElement('pre');
    VP.info.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(var(--sat) + 12px);z-index:100000;margin:0;padding:12px 14px;border-radius:8px;background:#f2f2f2;color:#000;font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;user-select:text;-webkit-user-select:text';
    VP.info.addEventListener('click', () => vpInfo());
    document.body.appendChild(VP.info);
  }
  VP.info.textContent = `Screen check (tap to close)\nscreen ${screen.width} x ${screen.height}${m.land ? ', sideways' : ''}\nwindow ${window.innerWidth} x ${m.innerH}, visible ${m.vvH}, page ${m.clientH}\nbody ${m.bodyH}, nav bottom ${m.navBottom}, fixed box ${m.boxH} of ${m.screenH}\nsafe area top ${m.sat}, bottom ${m.sab}\nHome Screen app ${STANDALONE ? 'yes' : 'no'}, iPhone/iPad ${IOS ? 'yes' : 'no'}\nAxdio ${SITE.app_version || ''}`;
}
if (/[?&]debug=vp\b/.test(location.search)) setTimeout(() => vpInfo(), 800);
const PRESSABLE = '.trk[data-t], .ep-row[data-t], .row[data-k], .card[data-k], .qt[data-k], .top-res[data-k]';
document.addEventListener('touchstart', e => {
  if (e.touches.length > 1) return;
  const row = e.target.closest(PRESSABLE);
  if (!row || e.target.closest('button, input, [data-drag], .sheet .trk')) { G.row = null; return; }
  G.row = row; G.edge = IOS_EDGE(e.touches[0].clientX); G.x0 = e.touches[0].clientX; G.y0 = e.touches[0].clientY; G.dx = 0; G.mode = '';
  clearTimeout(G.lp);
  G.lp = setTimeout(() => { G.mode = 'lp'; G.lpAt = now(); haptic(18); longPress(row); }, 480);
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!G.row || G.mode === 'lp') return;
  const dx = e.touches[0].clientX - G.x0, dy = e.touches[0].clientY - G.y0;
  if (!G.mode && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
    clearTimeout(G.lp);
    const canSwipe = G.row.classList.contains('trk') && !G.edge && !G.row.closest('#queue, #layers') && dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4;
    G.mode = canSwipe ? 'swipe' : 'scroll';
    if (canSwipe) { G.row.style.contentVisibility = 'visible'; G.row.insertAdjacentHTML('afterbegin', `<div class="swipe-hint">${ic('queue')}</div>`); }
  }
  if (G.mode === 'swipe') {
    const was = G.dx >= 90;
    G.dx = Math.max(0, Math.min(dx, 160));
    G.row.style.transform = `translateX(${G.dx}px)`;
    if (!was && G.dx >= 90) haptic(12);
  }
}, { passive: true });
function endTouch() {
  clearTimeout(G.lp);
  if (G.mode === 'swipe' && G.row) {
    const row = G.row, done = G.dx >= 90;
    row.style.transition = 'transform .25s var(--ease)'; row.style.transform = '';
    setTimeout(() => { row.style.transition = ''; row.style.contentVisibility = ''; const h = row.querySelector('.swipe-hint'); if (h) h.remove(); }, 260);
    if (done) addToQueue([+row.dataset.t]);
    G.lpAt = now();
  }
  G.row = null; G.mode = '';
}
document.addEventListener('touchend', endTouch, { passive: true });
document.addEventListener('touchcancel', endTouch, { passive: true });
document.addEventListener('contextmenu', e => {
  const row = e.target.closest(PRESSABLE);
  if (!row) return;
  e.preventDefault();
  if (now() - G.lpAt > 800) { G.lpAt = now(); longPress(row); }
});
// Capture phase: the click synthesised after a long-press or swipe must not reach whatever just opened under the finger.
document.addEventListener('click', e => {
  if (now() - G.lpAt < 650) { e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a && !a.closest('[data-sa]')) {
    const fn = ACT[a.dataset.act];
    if (fn) { e.preventDefault(); fn(a, e); }
    return;
  }
  const row = e.target.closest('.trk[data-t]');
  if (row && !row.closest('#layers, #queue')) playRow(row);
});
function playRow(row) {
  const id = +row.dataset.t, t = L.tracks[id]; if (!t) return;
  if (!navigator.onLine && !Off.set.has(t.rel)) { toast("This song isn't downloaded"); return; }
  const list = row.closest('[data-ctx]'), ctx = list && CTX.get(list.dataset.ctx);
  if (!ctx) { playTrackAlone(id); return; }
  if (ctx.type === 'search') {
    if (P.cur === id && P.ctx && P.ctx.type === 'search-single') { togglePlay(); return; }
    haptic();
    rememberSearch('track', t.rel);
    const isLink = /^\s*(?:src:[^:]+:)?(?:https?:\/\/|[\w-]+\.[a-z]{2,}\/)/i.test(ctx.ref || '');
    if (!isLink) { playSearchTrack(id); return; }
  }
  if (P.cur === id && ctxPlaying(ctx)) { togglePlay(); return; }
  haptic();
  playCtx(ctx, +row.dataset.i);
}
// Keyboard and screen readers: cards, tiles, song rows and settings rows are plain elements with data-act (one click
// handler for all), so make them reachable with Tab and named as links or buttons, like the desktop player does.
const KB_SEL = '[data-act]:not(button):not(a):not(input):not(select):not(textarea):not(label):not([tabindex]), .trk[data-t]:not([tabindex]), [role="button"]:not(button):not([tabindex]), [role="switch"]:not(button):not([tabindex])';
const KB_ANY = '[data-act], .trk[data-t], [role="button"], [role="switch"]';
let kbPending = 0;
const kbMark = () => {
  kbPending = 0;
  for (const n of document.querySelectorAll(KB_SEL)) {
    if (n.closest('[aria-hidden="true"]')) continue;
    n.tabIndex = 0;
    // Ones that open a page, or hold their own buttons (a song row's heart and menu), are links; the rest buttons.
    if (!n.getAttribute('role')) n.setAttribute('role', n.dataset.act === 'open' || n.dataset.act === 'nav' || n.querySelector('button, a, input') ? 'link' : 'button');
  }
};
// Only element additions matter: the clock and progress texts change all the time while playing.
new MutationObserver(rs => { if (!kbPending && rs.some(r => [...r.addedNodes].some(n => n.nodeType === 1))) kbPending = requestAnimationFrame(kbMark); }).observe(document.body, { childList: true, subtree: true });
kbMark();
document.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') kbLast = true; }, true);
document.addEventListener('pointerdown', () => { kbLast = false; }, true);
// A page opened from the keyboard takes the focus (its title, so a screen reader says where you are); going back
// returns it to what opened the page.
function kbEnter(pg, from) {
  if (!kbLast || pg.el.contains(document.activeElement)) return;
  pg.opener = from;
  const h = pg.el.querySelector('h1') || pg.el;
  h.tabIndex = -1; h.focus({ preventScroll: true });
}
function kbLeave(pg, top) {
  if (!kbLast) return;
  const o = pg.opener;
  if ((IOS || touchScreen) && isTypingEl(o)) return;
  const same = !o || o.isConnected ? null : Object.keys(o.dataset).length && [...top.el.querySelectorAll(o.tagName)].find(n => Object.keys(o.dataset).every(k => n.dataset[k] === o.dataset[k]));
  if (o && o.isConnected && top.el.contains(o)) o.focus({ preventScroll: true });
  else if (same) { kbMark(); same.focus({ preventScroll: true }); }
  else { const h = top.el.querySelector('h1') || top.el; h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select')) return;
  // A focused button or link handles its own Enter/Space; the elements made focusable above get a click.
  const own = e.target.tabIndex === 0 && e.target.matches && e.target.matches(KB_ANY) && !/^(BUTTON|A)$/.test(e.target.tagName) ? e.target : null;
  const ctl = (e.key === ' ' || e.key === 'Enter') && (own || e.target.closest && e.target.closest('button, a[href], [role=button], [role=switch]'));
  if (ctl) {
    if (!/^(BUTTON|A)$/.test(ctl.tagName)) {
      e.preventDefault();
      if (e.repeat) return;
      // A setting that redraws its page takes the focused row with it: put the focus on the new one.
      const key = ctl.dataset.act ? `[data-act="${CSS.escape(ctl.dataset.act)}"]` : '', page = ctl.closest('.page'), i = key && page ? [...page.querySelectorAll(key)].indexOf(ctl) : -1;
      ctl.click();
      if (i >= 0) requestAnimationFrame(() => { if (!ctl.isConnected && page.isConnected && !page.hidden && (document.activeElement === document.body || !document.activeElement)) { kbMark(); const n = page.querySelectorAll(key)[i]; if (n) n.focus({ preventScroll: true }); } });
    }
    return;
  }
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowRight' && e.shiftKey) next();
  else if (e.key === 'ArrowLeft' && e.shiftKey) prev();
  else if (e.key === 'Escape') goBack();
});

// Drag a panel down to dismiss it (full player, lyrics, queue, sheets).
function dragToClose(panel, scrollSel, onClose, filter) {
  let y0 = 0, x0 = 0, dy = 0, t0 = 0, active = false, decided = false;
  const scroller = () => (scrollSel ? panel.querySelector(scrollSel) : null);
  panel.addEventListener('touchstart', e => {
    if (e.touches.length > 1 || e.target.closest('input[type=range], [data-drag], .shelf, .eq-svg') || (filter && !filter(e))) { active = false; return; }
    const sc = scroller();
    if (sc && sc.scrollTop > 0 && sc.contains(e.target)) { active = false; return; }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; dy = 0; t0 = now(); active = true; decided = false;
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!active) return;
    const d = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (!decided) {
      if (Math.abs(d) < 8 && Math.abs(dx) < 8) return;
      decided = true;
      if (d <= 0 || Math.abs(dx) > Math.abs(d)) { active = false; return; }
      panel.classList.add('dragging');
    }
    dy = Math.max(0, d);
    e.preventDefault();
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = () => {
    if (!active) return;
    active = false;
    panel.classList.remove('dragging');
    if (!decided) return;
    const v = dy / Math.max(1, now() - t0);
    if (dy > 140 || (dy > 40 && v > .6)) { panel.style.transform = ''; onClose(); }
    else panel.style.transform = '';
  };
  panel.addEventListener('touchend', end, { passive: true });
  panel.addEventListener('touchcancel', end, { passive: true });
}
dragToClose(el.player, null, () => closeOverlay('player'), () => el.fpScroll.scrollTop <= 0);
dragToClose(el.lyrics, null, () => closeOverlay('lyrics'), e => !el.lyBody.contains(e.target) || el.lyBody.scrollTop <= 0);
dragToClose(el.queue, null, () => closeOverlay('queue'), e => !el.qBody.contains(e.target) || el.qBody.scrollTop <= 0);

// Horizontal swipes on the mini player and full-player artwork skip tracks.
function swipeSkip(target, moveEl) {
  let x0 = 0, y0 = 0, dx = 0, on = false, decided = false;
  target.addEventListener('touchstart', e => { if (e.target.closest('button') || IOS_EDGE(e.touches[0].clientX)) { on = false; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; on = true; decided = false; }, { passive: true });
  target.addEventListener('touchmove', e => {
    if (!on) return;
    const ddx = e.touches[0].clientX - x0, ddy = e.touches[0].clientY - y0;
    if (!decided) { if (Math.abs(ddx) < 10 && Math.abs(ddy) < 10) return; decided = true; if (Math.abs(ddy) > Math.abs(ddx)) { on = false; return; } }
    dx = ddx; moveEl.style.transition = 'none'; moveEl.style.transform = `translateX(${dx}px)`; moveEl.style.opacity = String(1 - Math.min(.6, Math.abs(dx) / 300));
  }, { passive: true });
  target.addEventListener('touchend', () => {
    if (!on) return;
    on = false;
    moveEl.style.transition = ''; moveEl.style.opacity = '';
    if (Math.abs(dx) > 70) {
      G.lpAt = now();
      moveEl.style.transform = `translateX(${dx > 0 ? 40 : -40}px)`;
      setTimeout(() => { moveEl.style.transform = ''; }, 30);
      if (dx < 0) next(); else { if (audio.currentTime > 3) audio.currentTime = 0; prev(); }
    } else moveEl.style.transform = '';
  }, { passive: true });
}
swipeSkip(el.mini, el.miniSlide);
swipeSkip(el.fpArt, el.fpArt);

/* Boot */
const Boot = {
  op: window.AXOpening || { step() {}, say() {}, done(then) { const o = byId('axdio-loading-overlay'); if (o) o.remove(); if (then) then(); } }, t0: (window.AXOpening || {}).t0 || Date.now(),
  log(type, text) { console[type === 'WARN' ? 'warn' : 'debug']('[Axdio] ' + text); },
  // Drawing the library while the opening picture still covers the page is wasted (start-up draws it again at the
  // end): it waits until the picture is tapped away, takes itself away, or start-up finishes.
  covered() { return !this.closing && !!this.op.element; },
  later(fn) {
    if (!this.covered()) return fn();
    this.pending = fn;
    clearTimeout(this.lt); this.lt = setTimeout(() => this.flush(), Math.max(0, 11900 - (Date.now() - this.t0)));
  },
  flush() { const fn = this.pending; this.pending = null; clearTimeout(this.lt); if (fn) fn(); },
  done() {
    this.flush();
    if (this.closing) return;
    this.closing = true;
    setTimeout(() => this.op.done(), Math.max(0, 1000 - (Date.now() - this.t0)));   // long enough to be seen
  },
};
if (Boot.op.element) Boot.op.element.addEventListener('click', () => Boot.done());

async function boot() {
  Boot.log('SYS', `Axdio mobile engine 3.1 — ${IOS ? 'iOS' : /Android/.test(navigator.userAgent) ? 'Android' : 'mobile'} session, ${D.els.length === 2 ? 'gapless' : 'single-deck'} audio`);
  if (history.state && history.state.axd) {
    if (history.state.axd > 0 && history.length > history.state.axd) { H.skip++; H._arm(); history.go(-history.state.axd); }
    else { try { history.replaceState(null, ''); } catch (e) { /* ignore */ } }
  }
  document.cookie = 'axdio_view=; path=/; max-age=0';
  showTab('home');
  await AX.boot({ platform: 'mobile', log: (type, text) => Boot.log(type, text), onLibrary: () => Boot.later(refreshAll) });
  Boot.pending = null;            // drawn just below
  refreshAll();
  if (U.token) Social.start();
  const note = takeDiscordNote();
  if (note && note.invite) {
    const code = await promptDlg({ title: 'Invite code for this server', value: '', ok: 'Sign up' });
    if (code) { try { await discordFinish(code.toUpperCase()); toast(`Welcome, ${U.name || U.username}!`); refreshAll(); Social.start(); } catch (e) { toast(e.message); } }
  } else if (note && note.text) setTimeout(() => toast(note.text), 600);
  const lnote = takeLinkedNote();
  if (lnote && lnote.text) setTimeout(() => { toast(lnote.text); if (lnote.connected && U.token) linkedAccountsSheet(lnote.provider); }, 650);
  attachPlugins();
  handleDeepLink();
  approvePending();
  if (pendingInvite() && !U.token && SITE.registration !== 'closed' && !document.getElementById('ax-gate')) openPage('profile', { mode: 'register' });
  Boot.log('OK', 'Startup complete.');
  Boot.done();
  if (Taste.needsOnboarding() && !document.getElementById('ax-gate') && !partyInvite()) {
    setTimeout(() => { if (!byId('layers').children.length) tasteSheet({ onboarding: true }); }, 1300);
  }
}

/* ======================================================================
   Profiles switcher & Music taste questionnaire (sheets)
   ====================================================================== */
function profilesSheet() {
  let adding = false, editPid = null, pickColor = Profiles.colors[1];
  const sh = openSheet('<div class="sheet-title">Who\'s listening?</div><div class="sheet-body" id="m-prof-body"></div><div class="sheet-foot" style="gap:10px;border-top:1px solid var(--line)"><button class="btn ghost" style="flex:1" data-ptaste>Music taste</button><button class="btn light" style="flex:1" data-pclose>Done</button></div>', {}, { tall: true });
  const body = sh.el.querySelector('#m-prof-body');
  const draw = () => {
    const list = U.token ? (Profiles.list.length ? Profiles.list : [Profiles.current()]) : Profiles.refreshLocalList();
    const tiles = list.map(p => {
      const active = p.id === Profiles.activeId;
      const init = esc((p.name || '?').trim().charAt(0).toUpperCase() || '?');
      const safeAv = p.avatar && /^(https?:|data:image\/|\/)/i.test(p.avatar);
      return `<div class="prof-tile${active ? ' on' : ''}" data-psel="${esc(p.id)}" role="button" tabindex="0">
        <div class="pt-acts">
          <button class="pt-ic" data-pedit="${esc(p.id)}" aria-label="Edit profile">${ic('edit')}</button>
          ${p.is_primary ? '' : `<button class="pt-ic" data-pdel="${esc(p.id)}" aria-label="Delete profile">${ic('trash')}</button>`}
        </div>
        <div class="pt-av" style="background:${esc(p.color || '#1ed760')}">${safeAv ? img(p.avatar) : init}</div>
        <div class="pt-name">${esc(p.name)}</div>
        <div class="pt-sub">${active ? 'Active' : count(p.liked_count || 0, 'like')}${p.has_pin ? ' · PIN' : ''}${p.clean_mode ? ' · Clean' : ''}</div>
      </div>`;
    }).join('');
    const form = (adding || editPid !== null) ? (() => {
      const cur = editPid !== null ? list.find(x => x.id === editPid) : null;
      const col = cur ? (cur.color || pickColor) : pickColor;
      return `<div class="prof-form">
        <label class="lbl" for="mpf-name" style="margin-top:0">${cur ? 'Edit profile' : 'New profile name'}</label>
        <input class="input" id="mpf-name" maxlength="32" placeholder="e.g. Alex, Kids, Workout…" value="${esc(cur ? cur.name : '')}">
        ${cur && cur.is_primary ? '' : `<div class="prof-colors">${Profiles.colors.map(c => `<button type="button" class="prof-col${c.toLowerCase() === col.toLowerCase() ? ' on' : ''}" data-pcol="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>`}
        <label class="lbl" for="mpf-pin">${cur && cur.has_pin ? 'Change PIN (4–6 digits, blank keeps current)' : 'Optional PIN lock (4–6 digits)'}</label>
        <input class="input" id="mpf-pin" type="password" inputmode="numeric" maxlength="6" placeholder="e.g. 1234">
        ${cur && cur.has_pin ? '<label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;color:var(--text-2)"><input type="checkbox" id="mpf-clear-pin"> Remove PIN lock</label>' : ''}
        <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13.5px"><input type="checkbox" id="mpf-clean"${cur && cur.clean_mode ? ' checked' : ''}> Kids / Clean mode (hide explicit songs)</label>
        <div class="form-err" id="mpf-err"></div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button type="button" class="btn ghost" style="flex:1" data-pcancel>Cancel</button>
          <button type="button" class="btn primary" style="flex:1" data-psave>${cur ? 'Save' : 'Create'}</button>
        </div>
      </div>`;
    })() : '';
    body.innerHTML = `<p class="muted" style="padding:0 16px 6px;font-size:13px;text-align:center">Each profile keeps its own likes, playlists, history and music taste.</p>
      <div class="prof-grid">${tiles}${list.length < 11 ? `<button type="button" class="prof-tile add" data-padd><div class="pt-av">${ic('plus')}</div><div class="pt-name">Add profile</div><div class="pt-sub">Separate music</div></button>` : ''}</div>${form}`;
    const inp = body.querySelector('#mpf-name');
    if (inp) setTimeout(() => inp.focus(), 60);
  };
  draw();
  sh.el.addEventListener('click', async e => {
    if (e.target.closest('[data-pclose]')) { sh.close(); return; }
    if (e.target.closest('[data-ptaste]')) { sh.close(); setTimeout(() => tasteSheet(), 200); return; }
    if (e.target.closest('[data-padd]')) { adding = true; editPid = null; pickColor = Profiles.colors[(Profiles.list.length + 1) % Profiles.colors.length]; draw(); return; }
    if (e.target.closest('[data-pcancel]')) { adding = false; editPid = null; draw(); return; }
    const colBtn = e.target.closest('[data-pcol]');
    if (colBtn) { pickColor = colBtn.dataset.pcol; body.querySelectorAll('.prof-col').forEach(x => x.classList.toggle('on', x === colBtn)); return; }
    const ed = e.target.closest('[data-pedit]');
    if (ed) { e.stopPropagation(); adding = false; editPid = ed.dataset.pedit; const cur = Profiles.list.find(x => x.id === editPid); pickColor = (cur && cur.color) || pickColor; draw(); return; }
    const del = e.target.closest('[data-pdel]');
    if (del) {
      e.stopPropagation();
      const pid = del.dataset.pdel, cur = Profiles.list.find(x => x.id === pid);
      if (await confirmDlg({ title: `Delete "${cur ? cur.name : 'profile'}"?`, text: 'Its liked songs, playlists and history will be removed.', ok: 'Delete', danger: true })) {
        try { await Profiles.remove(pid); refreshAll(); toast('Profile deleted'); draw(); } catch (ex) { toast(ex.message); }
      }
      return;
    }
    if (e.target.closest('[data-psave]')) {
      const inp = body.querySelector('#mpf-name'), err = body.querySelector('#mpf-err');
      const pinInp = body.querySelector('#mpf-pin'), clrPin = body.querySelector('#mpf-clear-pin'), cleanChk = body.querySelector('#mpf-clean');
      const name = inp ? inp.value.trim() : '';
      const pinVal = pinInp ? pinInp.value.trim() : '';
      const opts = { clean_mode: !!(cleanChk && cleanChk.checked) };
      if (clrPin && clrPin.checked) opts.pin = '';
      else if (pinVal) opts.pin = pinVal;
      if (!name) { if (err) err.textContent = 'Enter a name for this profile.'; return; }
      try {
        if (editPid !== null) {
          await Profiles.rename(editPid, name, pickColor, opts);
          adding = false; editPid = null; refreshAll(); toast('Profile updated'); draw();
        } else {
          const prof = await Profiles.create(name, pickColor, opts);
          await Profiles.switchTo(prof.id);
          refreshAll();
          sh.close();
          toast(`Switched to ${prof.name}`);
          setTimeout(() => tasteSheet({ onboarding: true }), 240);
        }
      } catch (ex) { if (err) err.textContent = ex.message; }
      return;
    }
    const tile = e.target.closest('[data-psel]');
    if (tile) {
      const pid = tile.dataset.psel;
      if (pid === Profiles.activeId) { sh.close(); return; }
      const targetProf = (U.token ? Profiles.list : Profiles.refreshLocalList()).find(x => x.id === pid);
      if (targetProf && targetProf.has_pin) {
        const entered = await promptDlg({ title: `PIN for ${targetProf.name}`, value: '', ok: 'Unlock' });
        if (!entered) return;
        try { await Profiles.verifyPin(pid, entered); } catch (ex) { toast(ex.message || 'Incorrect PIN'); return; }
      }
      haptic();
      const res = await Profiles.switchTo(pid);
      showTab('home');
      refreshAll();
      sh.close();
      toast(`Switched to ${res.profile.name}`);
      if (res.needsOnboarding) setTimeout(() => tasteSheet({ onboarding: true }), 260);
    }
  });
}

function tasteSheet(opts = {}) {
  const cur = Taste.get();
  const selGenres = new Set((cur.genres || []).map(g => g.trim()).filter(Boolean));
  const selArtists = new Map((cur.artists || []).filter(a => a && a.name).map(a => [a.name.toLowerCase(), a]));
  let step = 1, allGenres = [], artistHits = [], artistBusy = false, qGenre = '', qArtist = '';
  const hasGenre = g => [...selGenres].some(x => x.toLowerCase() === g.toLowerCase());
  const toggleGenre = g => {
    const hit = [...selGenres].find(x => x.toLowerCase() === g.toLowerCase());
    if (hit) selGenres.delete(hit); else if (selGenres.size < 30) selGenres.add(g.trim());
  };
  const sh = openSheet('<div id="m-taste-wrap" style="display:flex;flex-direction:column;flex:1;min-height:0"></div>', {}, { tall: true });
  const wrap = sh.el.querySelector('#m-taste-wrap');

  const fetchArtists = debounce(async () => {
    artistBusy = true; renderResults();
    const d = await Taste.searchArtists(qArtist.trim(), [...selGenres]);
    artistHits = d.artists || [];
    artistBusy = false; renderResults();
  }, 260);

  const renderPicked = () => {
    const el = wrap.querySelector('#mt-picked');
    if (!el) return;
    if (step === 1) {
      el.innerHTML = [...selGenres].map(g => `<span class="taste-tag">${esc(g)}<button type="button" data-rmg="${esc(g)}" aria-label="Remove ${esc(g)}">&times;</button></span>`).join('');
    } else {
      el.innerHTML = [...selArtists.values()].map(a => `<span class="taste-tag">${esc(a.name)}<button type="button" data-rma="${esc(a.name.toLowerCase())}" aria-label="Remove ${esc(a.name)}">&times;</button></span>`).join('');
    }
  };

  const renderResults = () => {
    const body = wrap.querySelector('#mt-body');
    if (!body) return;
    if (step === 1) {
      const q = qGenre.trim(), ql = q.toLowerCase();
      const list = allGenres.filter(g => !ql || g.name.toLowerCase().includes(ql));
      const exact = q && (allGenres.some(g => g.name.toLowerCase() === ql) || hasGenre(q));
      let h = '<div class="taste-genres">';
      if (q && !exact) h += `<button type="button" class="tg-pill" data-tg="${esc(q)}">+ Add "${esc(q)}"</button>`;
      h += list.map(g => `<button type="button" class="tg-pill${hasGenre(g.name) ? ' on' : ''}" data-tg="${esc(g.name)}">${esc(g.name)}${g.count ? `<small>${g.count}</small>` : ''}</button>`).join('');
      h += '</div>';
      body.innerHTML = h;
    } else {
      const q = qArtist.trim(), ql = q.toLowerCase();
      if (artistBusy && !artistHits.length) { body.innerHTML = '<div class="muted" style="padding:32px;text-align:center">Searching artists…</div>'; return; }
      const exact = q && (artistHits.some(a => a.name.toLowerCase() === ql) || selArtists.has(ql));
      let h = '';
      if (q && !exact) h += `<div style="padding:0 16px 10px"><button type="button" class="tg-pill" data-addcustom="${esc(q)}">+ Add "${esc(q)}"</button></div>`;
      if (!artistHits.length) {
        h += '<div class="muted" style="padding:28px 16px;text-align:center">Type any artist name above to search your library and external music.</div>';
      } else {
        h += '<div class="taste-artists">' + artistHits.map((a, i) => {
          const on = selArtists.has(a.name.toLowerCase());
          const init = esc((a.name || '?').trim().charAt(0).toUpperCase() || '?');
          const meta = a.in_library ? (a.count ? count(a.count, 'song') : 'In library') : (a.ext ? 'External' : 'Artist');
          return `<button type="button" class="ta-card${on ? ' on' : ''}" data-ta="${i}">
            <span class="ta-chk">${ic('check')}</span>
            <div class="ta-av">${a.cover ? `<img src="${esc(a.cover)}" alt="" loading="lazy">` : init}</div>
            <div class="ta-name">${esc(a.name)}</div>
            <div class="ta-meta">${esc(meta)}</div>
          </button>`;
        }).join('') + '</div>';
      }
      body.innerHTML = h;
    }
    renderPicked();
  };

  const renderStep = () => {
    const who = Profiles.current().name;
    wrap.innerHTML = `<div class="taste-head">
        <h3>${step === 1 ? (opts.onboarding ? `What does ${esc(who)} like?` : 'Favorite genres') : 'Favorite artists'}</h3>
        <div class="taste-steps"><span class="taste-dot${step === 1 ? ' on' : ''}"></span><span class="taste-dot${step === 2 ? ' on' : ''}"></span><span>${step}/2</span></div>
      </div>
      <div class="taste-sub">${step === 1 ? 'Pick genres you love, or search to add any genre.' : 'Search any artist from your library or external music — we\'ll populate relevant music too.'}</div>
      <div class="taste-search">${ic('search')}<input id="mt-q" type="search" autocomplete="off" placeholder="${step === 1 ? 'Search or add any genre…' : 'Search any artist…'}" value="${esc(step === 1 ? qGenre : qArtist)}"></div>
      <div class="taste-picked" id="mt-picked"></div>
      <div class="sheet-body" id="mt-body"></div>
      <div class="taste-foot">
        ${step === 1
          ? `<button type="button" class="btn ghost" data-tskip>${opts.onboarding ? 'Skip' : 'Cancel'}</button><button type="button" class="btn primary" style="flex:1" data-tnext>Next: Artists</button>`
          : `<button type="button" class="btn ghost" data-tback>Back</button><button type="button" class="btn primary" style="flex:1" data-tdone>Save &amp; populate</button>`}
      </div>`;
    renderResults();
    const inp = wrap.querySelector('#mt-q');
    if (inp) {
      inp.addEventListener('input', () => {
        if (step === 1) { qGenre = inp.value; renderResults(); }
        else { qArtist = inp.value; fetchArtists(); }
      });
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const val = inp.value.trim();
        if (!val) return;
        if (step === 1) { if (!hasGenre(val)) toggleGenre(val); qGenre = ''; inp.value = ''; renderResults(); }
        else { Taste.searchArtists(val, [...selGenres]).then(d => { artistHits = d.artists || []; artistBusy = false; renderResults(); }); }
      });
    }
  };

  renderStep();
  Taste.genres().then(g => { allGenres = g; if (step === 1) renderResults(); });

  wrap.addEventListener('click', async e => {
    const tg = e.target.closest('[data-tg]');
    if (tg) { haptic(); toggleGenre(tg.dataset.tg); if (qGenre.trim().toLowerCase() === tg.dataset.tg.toLowerCase()) { qGenre = ''; const inp = wrap.querySelector('#mt-q'); if (inp) inp.value = ''; } renderResults(); return; }
    const rmg = e.target.closest('[data-rmg]');
    if (rmg) { toggleGenre(rmg.dataset.rmg); renderResults(); return; }
    const ta = e.target.closest('[data-ta]');
    if (ta) {
      haptic();
      const a = artistHits[+ta.dataset.ta];
      if (!a) return;
      const k = a.name.toLowerCase();
      if (selArtists.has(k)) selArtists.delete(k);
      else if (selArtists.size < 40) selArtists.set(k, { name: a.name, ...(a.key ? { key: a.key } : {}), ...(a.cover ? { cover: a.cover } : {}), ...(a.ext ? { ext: a.ext } : {}) });
      renderResults();
      return;
    }
    const addc = e.target.closest('[data-addcustom]');
    if (addc) {
      haptic();
      const name = addc.dataset.addcustom.trim();
      if (name && selArtists.size < 40) selArtists.set(name.toLowerCase(), { name });
      qArtist = ''; const inp = wrap.querySelector('#mt-q'); if (inp) inp.value = '';
      renderResults();
      return;
    }
    const rma = e.target.closest('[data-rma]');
    if (rma) { selArtists.delete(rma.dataset.rma); renderResults(); return; }
    if (e.target.closest('[data-tskip]')) {
      if (opts.onboarding) await Taste.skip();
      sh.close(); return;
    }
    if (e.target.closest('[data-tnext]')) {
      step = 2; renderStep();
      artistBusy = true; renderResults();
      const d = await Taste.searchArtists(qArtist.trim(), [...selGenres]);
      artistHits = d.artists || []; artistBusy = false; renderResults();
      return;
    }
    if (e.target.closest('[data-tback]')) { step = 1; renderStep(); return; }
    if (e.target.closest('[data-tdone]')) {
      const btn = e.target.closest('[data-tdone]');
      btn.disabled = true; btn.textContent = 'Building feed…';
      await Taste.save({ genres: [...selGenres], artists: [...selArtists.values()], done: true, skipped: false });
      sh.close();
      showTab('home');
      refreshAll();
      toast('Your Home feed has been personalized!');
    }
  });
}

function importPlaylistUrlSheet() {
  if (!U.token) { toast('Log in first to import playlist links'); return; }
  const sh = openSheet(`<div class="sheet-title">Import / sync playlist link</div>
    <div class="sheet-body" style="padding:0 16px 20px">
      <p class="muted" style="font-size:13px;margin-bottom:10px">Paste a public M3U8, CSV, XSPF, Deezer, Spotify, or YouTube playlist URL.</p>
      <label class="lbl" for="mipu-url">Playlist URL</label>
      <input class="input" id="mipu-url" type="url" placeholder="https://…">
      <label class="lbl" for="mipu-name">Playlist name (optional)</label>
      <input class="input" id="mipu-name" placeholder="Leave blank for source title">
      <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" id="mipu-get"${Src.on() ? ' checked' : ''}> Auto-queue missing songs on sync</label>
      <div class="form-err" id="mipu-err"></div>
      <button type="button" class="btn primary block" style="margin-top:12px" data-mipu-go>Import &amp; save link</button>
      <div id="mipu-list" style="margin-top:16px"></div>
    </div>`, {}, { tall: true });
  const listEl = sh.el.querySelector('#mipu-list'), errEl = sh.el.querySelector('#mipu-err');
  const loadSynced = async () => {
    try {
      const list = await PlIO.synced.list();
      listEl.innerHTML = list.length ? `<div class="lbl">Saved links (${list.length})</div>` + list.map(s => `
        <div style="display:flex;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--line)">
          <div class="flex1" style="min-width:0"><b class="ell" style="display:block;font-size:14px">${esc(s.name)}</b><small class="muted">${s.found || 0}/${s.total || 0} in library</small></div>
          <button type="button" class="pill-btn" data-mipu-sync="${esc(s.id)}">Sync</button>
          <button type="button" class="pill-btn" style="border-color:var(--danger);color:var(--danger)" data-mipu-del="${esc(s.id)}">×</button>
        </div>`).join('') : '';
    } catch (e) { /* ignore */ }
  };
  loadSynced();
  sh.el.addEventListener('click', async e => {
    if (e.target.closest('[data-mipu-go]')) {
      const url = sh.el.querySelector('#mipu-url').value.trim(), name = sh.el.querySelector('#mipu-name').value.trim(), autoGet = !!sh.el.querySelector('#mipu-get').checked;
      if (!url) { errEl.textContent = 'Paste a playlist link.'; return; }
      errEl.textContent = '';
      const btn = e.target.closest('[data-mipu-go]'); btn.disabled = true; btn.textContent = 'Importing…';
      try {
        const r = await PlIO.synced.add(url, name, autoGet);
        toast(`Imported "${r.synced.name}" (${r.found}/${r.total} in library)`);
        sh.el.querySelector('#mipu-url').value = ''; sh.el.querySelector('#mipu-name').value = '';
        refreshAll(); loadSynced();
      } catch (ex) { errEl.textContent = ex.message; }
      btn.disabled = false; btn.textContent = 'Import & save link';
      return;
    }
    const sb = e.target.closest('[data-mipu-sync]');
    if (sb) {
      sb.disabled = true; sb.textContent = '…';
      try {
        const r = await PlIO.synced.sync(sb.dataset.mipuSync);
        toast(`Synced "${r.name}": ${r.found}/${r.total} matched`);
        refreshAll(); loadSynced();
      } catch (ex) { toast(ex.message); sb.disabled = false; sb.textContent = 'Sync'; }
      return;
    }
    const db = e.target.closest('[data-mipu-del]');
    if (db) { await PlIO.synced.remove(db.dataset.mipuDel); loadSynced(); toast('Removed link'); }
  });
}
// Plugins' player scripts set up now (see web/app/plugins.js), and redraw what they add to.
function attachPlugins() {
  const PX = window.AX.Plugins;
  if (!PX) return;
  const want = new Set();
  const redraw = debounce(() => {
    const all = want.has('all'), cur = curPage();
    for (const tab of Object.keys(T.stacks)) for (const pg of T.stacks[tab]) {
      const hit = all || (pg.view === 'plugin' && want.has('page')) || (pg.view === 'home' && want.has('home')) || (pg.view === 'settings' && (want.has('settings') || want.has('menu')));
      if (!hit || !['plugin', 'home', 'settings'].includes(pg.view)) continue;
      if (pg === cur) renderPage(pg, true); else pg.dirty = true;
    }
    want.clear();
  }, 40);
  PX.attach({ platform: 'mobile', buttonClass: 'btn light sm', go: (plugin, page, query) => afterLayers(() => openPage('plugin', { plugin, page, query })), refresh: what => { want.add(what); redraw(); } });
  PX.ready = true;
}
function handleDeepLink() {
  const q = new URLSearchParams(location.search);
  if (location.pathname.startsWith('/x/')) {
    const seg = location.pathname.split('/');
    history.replaceState(history.state, '', '/');
    openPage('plugin', { plugin: decodeURIComponent(seg[2] || ''), page: decodeURIComponent(seg[3] || 'main'), query: Object.fromEntries(q) });
    return;
  }
  const lf = q.get('lastfm');
  if (lf) {
    toast({ connected: 'Last.fm connected', failed: "Couldn't connect Last.fm", unavailable: "Last.fm isn't set up on this server" }[lf] || 'Last.fm');
    history.replaceState(history.state, '', location.pathname);
    return;
  }
  const play = q.get('play'), album = q.get('album'), artist = q.get('artist');
  if (!play && !album && !artist) return;
  history.replaceState(history.state, '', location.pathname);
  if (play) {
    const t = L.byRel.get(play);
    if (!t) { toast("That song isn't in the library anymore"); return; }
    P.queue = [];
    const at = Math.max(0, +q.get('t') || 0);
    stageTrack(t, at);
    toast(at ? `Ready to play "${t.title}" from ${fmt(at)}` : `Ready to play "${t.title}"`, { action: 'Play', onAction: play });
    return;
  }
  const al = album ? L.albumByKey.get(album) : null, ar = artist ? L.artistByKey.get(artist.toLowerCase()) : null;
  // External albums and artists (from a shared link) open their page from the source.
  const ext = !al && !ar && [album, artist].find(k => k && Src.key(k));
  if (!al && !ar && !ext) return;
  // Deep links render as a page without a history entry (browsers ignore entries pushed before a tap).
  const pg = mkPage(ext ? (ext === album ? 'album' : 'artist') : al ? 'album' : 'artist', { key: ext || (al ? al.key : ar.key) }, 'home');
  hidePage(curPage());
  T.stacks.home.push(pg);
  showPage(pg, 'fade');
}

// Plug this view into the engine.
Object.assign(UI, {
  party(v) { document.querySelectorAll('[data-act="party"]').forEach(b => b.classList.toggle('on', !!v)); },
  // Back leaves the planet (web/app/planet.js) like any other layer.
  planetBack(close) { const e = { kind: 'layer', close }; H.push(e); return () => H.closeEntry(e); },
  openParty() { if (!(curPage() && curPage().view === 'party')) afterLayers(() => openPage('party')); },
  book: onBook, track: onTrackChange, queue: refreshQueue, progress: updateProgress, lyrics: renderLyrics, lyricLine,
  remote: showRemote, volume: showVolume, appOffer: onAppOffer, dirty: markDirty, refresh: refreshAll, toast, confirm: confirmDlg, pickPlaylist: playlistPicker, social: onSocial, openItem,
});
Object.assign(window.AX, { H, T, openPage, toast });   // debug handles
boot().catch(err => {
  console.error(err);
  Boot.log('WARN', 'Startup error: ' + err.message);
  Boot.done();
});
}

// Flask caches the page template until the server restarts, so an older shell may still be served
// that neither loads core.js nor carries the data-* hooks it drives. Upgrade it in place.
(function bootstrap() {
  [['mini-pp', 'data-pp'], ['fp-pp', 'data-pp'], ['ly-pp', 'data-pp'], ['q-pp', 'data-pp'], ['fp-shuf', 'data-shuf'], ['q-shuf', 'data-shuf'],
   ['fp-rep', 'data-rep'], ['q-rep', 'data-rep'], ['fp-sleep', 'data-sleep-btn']].forEach(([id, attr]) => {
    const el = document.getElementById(id); if (el && !el.hasAttribute(attr)) el.setAttribute(attr, '');
  });
  // A page cached from an older version may not load the shared scripts yet: fetch whatever is missing first.
  const need = [!window.AX && '/web/app/core.js?v=3.9.1', !(window.AX && window.AX.Social) && '/web/app/social.js?v=1.0.0', !(window.AX && window.AX.Party) && '/web/app/party.js?v=1.0.0', !(window.AX && window.AX.Vis) && '/web/app/immersive.js?v=1.0.0', !(window.AX && window.AX.ChatMedia) && '/web/app/chatmedia.js?v=1.0.0', !(window.AX && window.AX.Rewind) && '/web/app/rewind.js?v=1.0.0', !(window.AX && window.AX.Stats) && '/web/app/stats.js?v=1.0.0', !(window.AX && window.AX.Daily) && '/web/app/daily.js?v=1.0.0', !(window.AX && window.AX.Discover) && '/web/app/discover.js?v=1.1.0', !(window.AX && window.AX.Achieve) && '/web/app/achieve.js?v=1.0.0', !(window.AX && window.AX.Notes) && '/web/app/notes.js?v=1.0.0', !(window.AX && window.AX.Chart) && '/web/app/charts.js?v=1.0.0', !(window.AX && window.AX.Karaoke) && '/web/app/karaoke.js?v=1.0.0', !(window.AX && window.AX.Moments) && '/web/app/moments.js?v=1.0.0', !(window.AX && window.AX.Plugins) && '/web/app/plugins.js?v=1.0.0'].filter(Boolean);
  const next = () => {
    const src = need.shift();
    if (!src) { axdioMobile(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = next;
    s.onerror = () => { const o = document.getElementById('axdio-loading-overlay'); if (o) o.remove(); };
    document.head.appendChild(s);
  };
  next();
})();
