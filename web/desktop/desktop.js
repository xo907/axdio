/* ==========================================================================
   Axdio Desktop — mouse & keyboard UI (loaded by web/app.html after core.js)

   The engine (library, player, queue, likes, downloads, EQ, Connect) is
   web/app/core.js; this file renders the desktop layout and plugs into AX.UI.

   1. Setup & helpers     5. Sidebar & right panel
   2. Router              6. Player bar, fullscreen & miniplayer
   3. Views               7. Menus, dialogs, drag & drop
   4. Track tables        8. Actions, shortcuts & boot
   ========================================================================== */
function axdioDesktop() {
'use strict';
const {
  UI, IOS, IOS_FX_NOTE, IOS_DL_NOTE, byId, $$, esc, norm, clamp, fmt, nf, count, ic, EQB, debounce, uniq, now, setUse, collator, rng, shuffled, pick, dayKey, monthYear,
  LS, S, saveS, saveSSoon, META_CACHE, QUALITIES, setQuality, SITE, feat, featOn, CREDIT, minPassword, pendingInvite, coverUrl, img, tone, hexRgb, dominant, ACCENTS, setAccent, setThemeColor,
  L, sortName, fileExt, albumArtist, albumSource, albumOf, artistOf, creditParts, relatedArtists, topArtists, popular, PALETTE, buildMixes, getMix, searchAll, LyrSearch,
  U, Profiles, Taste, signIn, signOut, QuickSignIn, takeDiscordNote, takeLinkedNote, Linked, discordLink, discordUnlink, discordFinish, discordButton, presenceInfo, presenceSetup, presenceOff, updateProfile, pickImage, squarePhoto, uploadAvatar, removeAvatar, changePassword, listSessions, revokeSession, exportMyData, deleteAccount, subsonicInfo, subsonicPassword, scrobbleInfo, connectListenBrainz, disconnectScrobbler, toggleLike, setLikedMany, toggleFollow, toggleSaveAlbum,
  addToPlaylist, removeFromPlaylist, reorderPlaylist, plCreate, plRename, plDelete, PlFolders, Hidden, Ratings, PlSort, PlIO,
  Smart, smartForm, smartFormInit, smartSummary, fmtLong, itSmart, Radio, itStation, Book, BOOK_SPEEDS, itBooks, itBook, Pod, itPodcasts, itPodcast, curTime, Browse, albumsCover, itGenre, itDecade, itFolder, TagEdit, LyrSync,
  RECENTS, touchRecent, SEARCHES, rememberSearch, forgetSearch, clearSearches,
  Off, dlBadge, updateDlButton, toggleCtxDownload, EQ_BANDS, EQ_PRESETS, EQ_OUTPUTS, eqLabel, setBoost, toggleNormalize, toggleEq, setEqPreset, setEqBand, setEqOutput,
  audio, D, P, CTX, WV, makeCtx, regCtx, curTrack, ctxPlaying, isPlaying, playCtx, playTrackAlone, playSearchTrack, Autoplay, play, togglePlay, shuffleAll, next, prev,
  setShuffle, cycleRepeat, addToQueue, upcoming, queueSongs, queueSongsName, queueJump, ctxJump, queueRemove, queueMove, queueClear, QueueHistory, seek, setVolume, toggleMute, stageTrack,
  SL, setSleep, sleepLabel, trackChanged, LY, lyMsg, syncLyrics, Connect, Remote, volNow, mutedNow, share, trackLink, albumLink, artistLink,
  avatarHtml, libItems, libWithFolders, itPlFolder, itAlbum, itArtist, itPlaylist, itSearchPl, itLiked, itDownloads, itMix, itFromKey, searchItem, itemIds, itemCtx, plCover, PlCovers, mixCover, emptyHtml, COMP_RE, chunkRender, dragSort,
  Src, isLiked, relYear, relDate, DESKTOP, WINDOWS_APP_URL, appOffer, installApp, iosGuideHtml, iosGuideDue, iosGuideSeen,
  REDUCED, smooth, holdFocus,
} = window.AX;

/* ======================================================================
   1. Setup & helpers
   ====================================================================== */
Object.assign(S, Object.assign({ sideW: 320, rightW: 340, sideMin: false, panel: '', sideView: 'list', sideFilter: '', notify: false, homeFilter: 'all' }, S));
const shell = byId('shell'), view = byId('view');
const V = { route: null, ctxs: [], cleanup: [], heroEnd: 300, stickAt: 1e9 };
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const vctx = (type, ref, name, ids, recent) => { const c = regCtx(makeCtx(type, ref, name, ids, recent)); V.ctxs.push(c.rid); return c; };
// encodeURIComponent leaves ' ( ) unescaped; any of them would end a CSS url() early.
const cssUrl = u => `url('${String(u).replace(/['"()\\\s]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))}')`;
const chunked = (container, n, render, step = 60) => { const d = chunkRender(view, container, n, render, step); V.cleanup.push(d); return d; };
function paint(rel, el = view) {
  if (!S.dynColor || !rel) return;
  dominant(coverUrl(rel, 96)).then(c => { if (c) el.style.setProperty('--c', tone(c, .32, .25)); });
}
const titleSize = t => t.length > 42 ? 's' : t.length > 26 ? 'm' : t.length > 14 ? 'l' : '';
const credits = t => t.pod ? `<a class="lnk" data-act="go" data-view="album" data-id="${t.albumId}">${esc(t.artist)}</a>` : creditParts(t).map(p => p.sep || !p.artist ? esc(p.text) : `<a class="lnk" data-act="go" data-view="artist" data-id="${p.artist.id}">${esc(p.text.trim())}</a>`).join('');
const playIcon = on => ic(on ? 'pause' : 'play');

/* ======================================================================
   2. Router — real URLs so back/forward, reload and bookmarks work
   ====================================================================== */
const ROUTES = {
  home: () => '/', search: p => '/?search=' + encodeURIComponent(p.q || ''),
  album: p => '/?album=' + encodeURIComponent(p.key), artist: p => '/?artist=' + encodeURIComponent(p.key && p.key.startsWith('@') ? p.key : p.name || p.key),
  playlist: p => '/playlist?playlist=' + encodeURIComponent(p.name), liked: () => '/liked', downloads: () => '/offline', recent: () => '/history',
  mix: p => '/?mix=' + encodeURIComponent(p.id), discog: p => '/?discography=' + encodeURIComponent(p.key),
  list: p => p.kind === 'artists' ? '/artists' : p.kind === 'albums' ? '/albums' : '/?browse=' + encodeURIComponent(p.kind),
  settings: () => '/settings', profile: () => '/profile', lyrics: () => '/?view=lyrics',
  messages: p => '/messages' + (p.c ? '?c=' + encodeURIComponent(p.c) : ''), friends: p => '/friends' + (p.tab ? '?tab=' + p.tab : ''),
  user: p => '/user?u=' + encodeURIComponent(p.u), cpl: p => '/playlist?c=' + encodeURIComponent(p.id),
  spl: p => '/playlist?s=' + encodeURIComponent(p.id), radio: () => '/radio', books: () => '/books', podcasts: () => '/podcasts', podcast: p => '/podcasts?id=' + encodeURIComponent(p.id),
  genre: p => '/?genre=' + encodeURIComponent(p.id), decade: p => '/?decade=' + encodeURIComponent(p.id), folder: p => '/?folder=' + encodeURIComponent(p.id || ''),
  plugin: p => `/x/${encodeURIComponent(p.plugin)}/${encodeURIComponent(p.page || 'main')}` + (p.query && Object.keys(p.query).length ? '?' + new URLSearchParams(p.query) : ''),
};
function parseRoute() {
  const path = location.pathname, q = new URLSearchParams(location.search);
  if (path.startsWith('/x/')) { const seg = path.split('/'); return { view: 'plugin', params: { plugin: decodeURIComponent(seg[2] || ''), page: decodeURIComponent(seg[3] || 'main'), query: Object.fromEntries(q) } }; }
  const simple = { '/liked': 'liked', '/offline': 'downloads', '/history': 'recent', '/settings': 'settings', '/profile': 'profile', '/radio': 'radio', '/books': 'books' };
  if (path === '/podcasts') return q.get('id') ? { view: 'podcast', params: { id: q.get('id') } } : { view: 'podcasts', params: {} };
  if (simple[path]) return { view: simple[path], params: {} };
  if (path === '/artists' || path === '/albums') return { view: 'list', params: { kind: path.slice(1) } };
  if (path === '/playlist' && q.get('c')) return { view: 'cpl', params: { id: q.get('c') } };
  if (path === '/playlist' && q.get('s')) return { view: 'spl', params: { id: q.get('s') } };
  if (path === '/playlist') return { view: 'playlist', params: { name: q.get('playlist') || '' } };
  if (path === '/messages') return { view: 'messages', params: { c: q.get('c') || '' } };
  if (path === '/friends') return { view: 'friends', params: { tab: q.get('tab') || '' } };
  if (path === '/user') return { view: 'user', params: { u: q.get('u') || '' } };
  if (q.has('search')) return { view: 'search', params: { q: q.get('search') || '' } };
  if (q.get('genre')) return { view: 'genre', params: { id: q.get('genre') } };
  if (q.get('decade')) return { view: 'decade', params: { id: q.get('decade') } };
  if (q.has('folder')) return { view: 'folder', params: { id: q.get('folder') || '' } };
  if (q.get('album')) return { view: 'album', params: { key: q.get('album') } };
  if (q.get('artist')) { const k = q.get('artist'); return { view: 'artist', params: { key: k.startsWith('@') ? k : k.toLowerCase() } }; }
  if (q.get('mix')) return { view: 'mix', params: { id: q.get('mix') } };
  if (q.get('discography')) return { view: 'discog', params: { key: q.get('discography') } };
  if (q.get('browse')) return { view: 'list', params: { kind: q.get('browse') } };
  if (q.get('view') === 'lyrics') return { view: 'lyrics', params: {} };
  return { view: 'home', params: {} };
}
const NAV = { idx: 0, max: +sessionStorage.getItem('axdio_nav_max') || 0 };
function go(viewName, params = {}, opts = {}) {
  const url = ROUTES[viewName] ? ROUTES[viewName](params) : '/';
  if (viewName === 'album' && params.key && !params.key.startsWith('@')) touchRecent('album:' + params.key);
  if (viewName === 'artist' && params.key && !params.key.startsWith('@')) touchRecent('artist:' + params.key.toLowerCase());
  if (viewName === 'playlist') touchRecent('playlist:' + params.name);
  if (viewName === 'mix') touchRecent('mix:' + params.id);
  if (viewName === 'spl') touchRecent('spl:' + params.id);
  if (viewName === 'liked') touchRecent('liked');
  if (viewName === 'radio') touchRecent('radio');
  if (viewName === 'podcasts') touchRecent('podcasts');
  if (viewName === 'podcast') touchRecent('pod:' + params.id);
  if (['genre', 'decade', 'folder'].includes(viewName)) touchRecent(viewName + ':' + (params.id || ''));
  if (url === location.pathname + location.search && !opts.force) { view.scrollTo({ top: 0, behavior: smooth() }); return; }
  try { history.replaceState(Object.assign({}, history.state, { scroll: view.scrollTop }), ''); } catch (e) { /* ignore */ }
  if (opts.replace) history.replaceState({ idx: NAV.idx, scroll: 0 }, '', url);
  else { NAV.idx++; NAV.max = NAV.idx; sessionStorage.setItem('axdio_nav_max', NAV.max); history.pushState({ idx: NAV.idx, scroll: 0 }, '', url); }
  render(0);
}
const goAlbum = id => { const al = L.albums[+id]; if (al && al.pod) go('podcast', { id: al.pod }); else if (al) go('album', { key: al.key }); };
const goArtist = id => { const ar = L.artists[+id]; if (ar && ar.pod) go('podcasts'); else if (ar) go('artist', { key: ar.key, name: ar.name }); };
function openItem(k, id) {
  if (k === 'album') goAlbum(id);
  else if (k === 'artist') goArtist(id);
  else if (k === 'playlist') go('playlist', { name: id });
  else if (k === 'cpl') go('cpl', { id });
  else if (k === 'spl') go('spl', { id });
  else if (k === 'plf') { PlFolders.setOpen(id, !PlFolders.isOpen(id)); drawSideList(); }
  else if (k === 'mix') go('mix', { id });
  else if (k === 'liked') go('liked');
  else if (k === 'downloads') go('downloads');
  else if (k === 'radio') go('radio');
  else if (k === 'books') go('books');
  else if (k === 'podcasts') go('podcasts');
  else if (k === 'pod') go('podcast', { id });
  else if (k === 'station') Radio.play(id);
  else if (k === 'list') go('list', { kind: id });
  else if (k === 'genre' || k === 'decade' || k === 'folder') go(k, { id });
  else if (k === 'track') {
    const t = L.tracks[+id];
    if (t) {
      if (V.route && V.route.view === 'search') { rememberSearch('track', t.rel); playSearchTrack(t.id); }
      else playTrackAlone(t.id);
    }
  }
}
window.addEventListener('popstate', e => {
  NAV.idx = (e.state && e.state.idx) || 0;
  render((e.state && e.state.scroll) || 0);
});
function updateNavButtons() {
  byId('nav-back').disabled = NAV.idx <= 0;
  byId('nav-fwd').disabled = NAV.idx >= NAV.max;
}
function render(scroll = 0) {
  const r = parseRoute();
  V.route = r;
  V.ctxs.forEach(id => CTX.delete(id)); V.ctxs = [];
  V.cleanup.forEach(f => f()); V.cleanup = [];
  SEL.reset();
  view.style.removeProperty('--c'); view.style.removeProperty('--lc');
  view.classList.remove('stuck');
  (VIEWS[r.view] || VIEWS.missing)(view, r.params || {});
  view.scrollTop = scroll;
  requestAnimationFrame(() => { measure(); if (scroll) view.scrollTop = scroll; });
  updateNavButtons();
  byId('home-btn').classList.toggle('on', r.view === 'home');
  const qi = byId('q');
  if (r.view === 'search') { if (document.activeElement !== qi) qi.value = r.params.q || ''; }
  else if (document.activeElement !== qi) qi.value = '';
  byId('q-clear').hidden = !qi.value;
  markSideActive();
  byId('btn-lyrics').classList.toggle('on', r.view === 'lyrics');
  renderSocialButtons();
  if (window.AX.Plugins) window.AX.Plugins.route({ view: r.view, params: r.params || {}, path: location.pathname + location.search });
}
// Re-render what changed. The visible view only refreshes immediately when asked (e.g. after a like).
function markDirty(views, nowVisible) {
  if (views.some(v => ['library', 'playlist', 'liked', 'downloads', 'home', 'spl', 'radio', 'books', 'podcasts'].includes(v))) renderSideSoon();
  const v = V.route && V.route.view;
  if (v && views.includes(v) && nowVisible) render(view.scrollTop);
  if (views.includes('settings') && v === 'settings') render(view.scrollTop);
}
function refreshAll() { renderSide(); if (V.route) render(view.scrollTop); renderPanel(); trackChanged(); }
function measure() {
  const act = view.querySelector('.actions'), hero = view.querySelector('.hero-title, .art-name, .page-title, .prof-hero h1');
  V.stickAt = act ? act.offsetTop + act.offsetHeight - 64 : 1e9;
  V.heroEnd = hero ? hero.offsetTop + hero.offsetHeight : 300;
  onScroll();
}
function onScroll() {
  const y = view.scrollTop;
  view.style.setProperty('--p', clamp((y - (V.stickAt - 90)) / 60, 0, 1).toFixed(3));
  view.classList.toggle('stuck', y > V.stickAt);
  hideTip();
}
let scrollRaf = 0;
view.addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; onScroll(); }); closeMenus(); }, { passive: true });

/* ======================================================================
   3. Views
   ====================================================================== */
const VIEWS = {};
const vhead = (title, ctx) => `<div class="vhead">${ctx ? `<button class="big-play" style="width:48px;height:48px" data-act="play-ctx" data-pc="${ctx.rid}" aria-label="Play">${playIcon(ctxPlaying(ctx) && isPlaying())}</button>` : ''}<div class="vh-t">${esc(title)}</div></div>`;
const playBtn = ctx => `<button class="big-play" data-act="play-ctx" data-pc="${ctx.rid}" data-tip="Play" aria-label="Play">${playIcon(ctxPlaying(ctx) && isPlaying())}</button>`;
const shufBtn = () => `<button class="act-btn${P.shuffle ? ' on' : ''}" data-shuf data-act="shuffle" data-tip="Shuffle">${ic('shuffle')}</button>`;
const dlBtn = ctx => `<button class="act-btn" data-act="dl-ctx" data-dlc="${ctx.rid}" data-tip="Download"></button>`;
const moreBtn = (k, id) => `<button class="act-btn" data-act="item-more" data-k="${k}" data-id="${esc(id)}" data-tip="More options">${ic('more-h')}</button>`;
const hoverPlay = it => `<button class="hover-play" data-act="item-play" data-k="${it.k}" data-id="${esc(it.id)}"${it.ck ? ` data-hp="${esc(it.ck)}"` : ''} aria-label="Play">${playIcon(P.ctx && it.ck === P.ctx.recent && isPlaying())}</button>`;
const openAttrs = it => `data-act="open" data-k="${it.k}" data-id="${esc(it.id)}"${it.ck ? ` data-ck="${esc(it.ck)}"` : ''}${it.u ? ` data-u="${esc(it.u)}"` : ''}`;
const cardHtml = it => `<div class="card${it.circle ? ' circle' : ''}${P.ctx && it.ck === P.ctx.recent ? ' ctx-playing' : ''}" ${openAttrs(it)} draggable="true"><div class="card-img">${it.cover}${it.pct != null ? `<div class="card-bar"><i style="width:${Math.max(2, Math.round(it.pct * 100))}%"></i></div>` : ''}${it.k !== 'list' && !it.ext ? hoverPlay(it) : ''}</div><div class="card-t">${esc(it.title)}</div><div class="card-s clamp2">${esc(it.sub)}</div></div>`;
const quickHtml = it => `<div class="qt${P.ctx && it.ck === P.ctx.recent ? ' ctx-playing' : ''}" ${openAttrs(it)} draggable="true"><div class="qt-art">${it.cover}</div><div class="qt-t clamp2">${esc(it.title)}</div>${EQB}${hoverPlay(it)}</div>`;
function shelf(title, items, o = {}) {
  if (!items.length) return '';
  const more = o.more ? `data-act="go" data-view="list" data-kind="${o.more}"` : o.moreAttr || '';
  return `<section class="sec"><div class="sec-h"><div>${o.kicker ? `<div class="kicker">${esc(o.kicker)}</div>` : ''}<h2>${more ? `<a class="lnk" ${more}>${esc(title)}</a>` : esc(title)}</h2></div>${more ? `<button class="more" ${more}>Show all</button>` : ''}</div><div class="shelf">${items.map(cardHtml).join('')}</div></section>`;
}
const loading = () => `<div class="content" style="padding-top:88px"><div class="sk" style="height:36px;width:40%"></div><div class="quick" style="margin-top:24px">${'<div class="sk" style="height:64px"></div>'.repeat(8)}</div></div>`;

// A page a plugin adds (/x/<plugin>/<page>). Plugins set up after the player boots, so it can show before they have.
VIEWS.plugin = (el, p) => {
  const PX = window.AX.Plugins;
  el.innerHTML = '<div class="content px-view"></div>';
  const box = el.firstChild;
  const r = PX && PX.renderPage(box, p.plugin, p.page, p.query);
  if (r) { V.cleanup.push(r.cleanup); return; }
  const known = PX && (PX.info().plugins || {})[p.plugin];
  if (known && !PX.ready) box.innerHTML = '<div class="px-wait"><span class="px-spin"></span></div>';
  else VIEWS.missing(el);
};
VIEWS.missing = el => { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('album', "This isn't available", 'It may have been removed from the library.', '<button class="btn light" data-act="go" data-view="home">Go home</button>')}</div>`; };

VIEWS.home = el => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const f = S.homeFilter || 'all';
  const rand = rng(dayKey() + U.username + Profiles.activeId);
  const hr = new Date().getHours();
  const greet = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const trec = Taste.rec;
  if (Taste.has() && !trec && !Taste._busy) Taste.loadRecs();
  const seen = new Set(), quick = [];
  const addQ = it => { if (it && !seen.has(it.ck) && quick.length < 8) { seen.add(it.ck); quick.push(it); } };
  if (window.AX.likedCount()) addQ(itLiked());
  RECENTS.forEach(r => addQ(itFromKey(r.k)));
  U.history.forEach(h => { const t = L.byRel.get(h.rel_path); if (t) addQ(itAlbum(albumOf(t))); });
  // Populate quick picks from the profile's taste (local + external) before falling back to random library albums.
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
  const chips = [['all', 'All'], ['mixes', 'Made for you'], ['albums', 'Albums'], ['artists', 'Artists']]
    .map(([k, l]) => `<button class="chip${f === k ? ' on' : ''}" data-act="home-filter" data-f="${k}">${l}</button>`).join('');
  let h = `<div class="vbg soft" id="home-bg"></div><div class="content home-top"><div class="chips">${chips}</div>`;
  if (f === 'all') {
    h += `<h1 class="page-title" style="padding-top:28px;font-size:28px">${greet}${U.name ? ', ' + esc(U.name) : ''}</h1><div class="quick">${quick.map(quickHtml).join('')}</div>${window.AX.Vibe ? window.AX.Vibe.homeBar() : ''}${window.AX.homeCards ? window.AX.homeCards() : ''}`;
    if (!Taste.has() && U.history.length < 3) {
      h += `<div class="taste-banner"><div class="flex1"><b>Personalize your music</b><small>Pick your favorite genres and artists so Axdio fills Home with music you love — from your library and external sources.</small></div><button class="btn primary sm" data-act="edit-taste">Pick your taste</button></div>`;
    }
  }
  if (ex && (f === 'all' || f === 'albums')) {
    if (f === 'all' && ex.songIds.length) {
      const ctx = vctx('list', 'explore-songs', 'Songs to try', ex.songIds.slice(0, 10));
      h += `<section class="sec"><div class="sec-h"><div><div class="kicker">New and at random</div><h2>Songs to try</h2></div></div>${tableShell(ctx, { noHead: true })}</section>`;
    }
    for (const sh of ex.shelves) h += shelf(sh.title, sh.items, { kicker: sh.kicker });
  }
  const tops = topArtists(12);
  const jump = RECENTS.map(r => itFromKey(r.k)).filter(it => it && !quick.some(q => q.ck === it.ck)).slice(0, 12);
  if (f === 'all' && jump.length >= 3) h += shelf('Jump back in', jump);
  if (f === 'all') h += shelf('Continue listening', Book.inProgress().slice(0, 14).map(itBook), { moreAttr: 'data-act="go" data-view="books"' });
  if (f === 'all' || f === 'mixes') h += shelf(U.name || 'Made for you', buildMixes().map(itMix), { kicker: U.name ? 'Made for' : '', more: 'mixes' });
  // Taste-driven song picks (blending library + external music)
  if (f === 'all' && trec && (trec.libTrackIds.length || trec.extTrackIds.length)) {
    const pickIds = [];
    const maxN = Math.max(trec.libTrackIds.length, trec.extTrackIds.length);
    for (let i = 0; i < maxN && pickIds.length < 6; i++) {
      if (i < trec.libTrackIds.length) pickIds.push(trec.libTrackIds[i]);
      if (i < trec.extTrackIds.length && pickIds.length < 6) pickIds.push(trec.extTrackIds[i]);
    }
    if (pickIds.length) {
      const ctx = vctx('list', 'taste-picks', 'Picked for your taste', uniq(pickIds));
      h += `<section class="sec"><div class="sec-h"><div><div class="kicker">Based on your music taste</div><h2>Songs picked for you</h2></div><button class="more" data-act="edit-taste">Edit taste</button></div>${tableShell(ctx, { noHead: true })}</section>`;
    }
  }
  // External & relevant taste shelves
  if ((f === 'all' || f === 'albums') && trec) {
    if (trec.libAlbums.length || trec.extAlbums.length) {
      const tasteAlbs = Src.blend(trec.libAlbums.map(itAlbum), trec.extAlbums.map(itAlbum)).slice(0, 14);
      if (tasteAlbs.length) h += shelf('Picked for your taste', tasteAlbs, { kicker: 'Because of what you like', moreAttr: 'data-act="edit-taste"' });
    }
    for (const sh of (trec.extShelves || []).slice(0, 2)) {
      h += shelf(sh.title, sh.albums.slice(0, 14).map(itAlbum), { kicker: sh.kicker });
    }
    for (const [g, als] of Object.entries(trec.byGenre || {}).slice(0, 2)) {
      if (als.length) h += shelf(`Best of ${g}`, als.slice(0, 12).map(itAlbum), { kicker: 'From your favorite genres' });
    }
  }
  if (f === 'all' && Pod.on() && Pod.list.length) h += shelf('Your podcasts', Pod.list.slice(0, 14).map(itPodcast), { moreAttr: 'data-act="go" data-view="podcasts"' });
  if (f === 'all' && Radio.on()) h += shelf('Radio', Radio.list.slice(0, 14).map(itStation), { moreAttr: 'data-act="go" data-view="radio"' });
  if (f === 'all' || f === 'artists') {
    if (tops.length >= 3) h += shelf('Your top artists', tops.map(itArtist));
    else if (trec && (trec.libArtists.length || trec.extArtists.length)) {
      h += shelf('Artists for you', Src.blend(trec.libArtists.map(itArtist), trec.extArtists.map(itArtist)).slice(0, 14), { kicker: 'Matches your music taste', moreAttr: 'data-act="edit-taste"' });
    } else h += shelf('Artists to explore', shuffled(L.artists.filter(a => a.trackIds.length >= 5), rand).slice(0, 12).map(itArtist), { more: 'artists' });
  }
  const anchor = tops[0] || (trec && trec.libArtists[0]) || pick(L.artists.filter(a => a.rel.size), rand);
  if (anchor && (f === 'all' || f === 'albums')) {
    const albs = uniq(relatedArtists(anchor, 12).flatMap(r => r.albumIds.slice(0, 2))).map(id => itAlbum(L.albums[id]));
    const ext = Src.recFor(L.tracks[popular(anchor, 1)[0]]);
    if (albs.length + ext.length >= 3) h += shelf(`More like ${anchor.name}`, Src.blend(shuffled(albs, rand), ext), { kicker: tops[0] || (trec && trec.libArtists[0]) ? 'Because you like' : 'Artists you might like' });
  }
  if (f === 'all' || f === 'albums') h += shelf('Recently added', L.newestAlbums.slice(0, 14).map(id => itAlbum(L.albums[id])), { more: 'recent-albums' });
  const followed = U.follows.map(k => L.artistByKey.get(k)).filter(a => a && a.trackIds.length);
  if (followed.length && (f === 'all' || f === 'albums')) h += shelf('New from artists you follow', uniq(followed.flatMap(a => a.albumIds.slice(0, 2))).sort((a, b) => L.albums[b].mtime - L.albums[a].mtime).slice(0, 12).map(id => itAlbum(L.albums[id])));
  if (f === 'all' || f === 'albums') {
    const played = new Set(U.history.map(x => { const t = L.byRel.get(x.rel_path); return t ? t.albumId : -1; }));
    const unplayed = L.albums.filter(a => a.trackIds.length >= 5 && !played.has(a.id) && !a.book);
    h += shelf('Something different', Src.blend(shuffled(unplayed.length > 12 ? unplayed : L.albums.filter(a => a.trackIds.length && !a.book), rand).slice(0, 12).map(itAlbum), Src.recFor(Src.seedDifferent())), { kicker: 'Picked for today' });
    h += shelf('Fresh singles', L.newestAlbums.map(id => L.albums[id]).filter(a => a.type === 'Single' || a.type === 'EP').slice(0, 14).map(itAlbum), { more: 'singles' });
  }
  if (f === 'artists') h += shelf('All artists', L.azArtists.slice(0, 14).map(id => itArtist(L.artists[id])), { more: 'artists' });
  if (f === 'all' && U.token) h += `<div class="stats-foot"><div class="flex1"><b>Your library</b><div class="muted" style="font-size:13px;margin-top:2px">${count(L.tracks.length, 'song')} • ${count(L.azArtists.length, 'artist')} • ${count(L.albums.length, 'release')}</div></div><button class="btn primary" data-act="shuffle-all">${ic('shuffle', 'md')}Shuffle everything</button></div>`;
  el.innerHTML = h + '</div>';
  fillTables(el);
  const first = quick.find(q => q.k === 'album' && !q.ext && L.albums[q.id]);
  if (first) paint(L.albums[first.id].cover, el);
};

const BROWSE = [
  ['Liked Songs', '#8d67ab', 'data-act="go" data-view="liked"', 'heart-f'],
  ['Recently added', '#e8115b', 'data-act="go" data-view="list" data-kind="recent-albums"', 'new'],
  ['Made for you', '#1e3264', 'data-act="go" data-view="list" data-kind="mixes"', 'spark'],
  ['Discover Weekly', '#477d95', 'data-act="open" data-k="mix" data-id="discover"', 'radio'],
  ['Singles & EPs', '#148a08', 'data-act="go" data-view="list" data-kind="singles"', 'note'],
  ['Compilations & DJ mixes', '#ba5d07', 'data-act="go" data-view="list" data-kind="comps"', 'album'],
  ['All artists', '#509bf5', 'data-act="go" data-view="list" data-kind="artists"', 'person'],
  ['All albums', '#af2896', 'data-act="go" data-view="list" data-kind="albums"', 'album'],
  ['Genres', '#0d73ec', 'data-act="go" data-view="list" data-kind="genres"', 'genre', () => Browse.genres().length > 0],
  ['Decades', '#e13300', 'data-act="go" data-view="list" data-kind="decades"', 'calendar', () => Browse.decades().length > 0],
  ['Folders', '#006450', 'data-act="go" data-view="folder" data-id=""', 'folder', () => Browse.hasFolders()],
  ['Downloaded', '#27856a', 'data-act="go" data-view="downloads"', 'dl-f'],
  ['Recently played', '#503750', 'data-act="go" data-view="recent"', 'history'],
  ['Shuffle everything', '#e91429', 'data-act="shuffle-all"', 'shuffle'],
];
// The library's biggest genres as tiles on the search page, each with the cover of its biggest album.
function genreTiles() {
  const gs = Browse.genres().slice(0, 8);
  if (gs.length < 2) return '';
  const tile = g => { const al = g.albumIds.map(a => L.albums[a]).find(a => a.hc); return `<div class="tile" style="background:${PALETTE[[...g.key].reduce((n, c) => n + c.charCodeAt(0), 0) % PALETTE.length]}" data-act="go" data-view="genre" data-id="${esc(g.key)}"><span>${esc(g.name)}</span>${al ? img(coverUrl(al.cover, 192)) : `<div class="tile-ic">${ic('genre')}</div>`}</div>`; };
  return `<section style="margin-bottom:32px"><div class="sec-h"><h2>Your genres</h2>${Browse.genres().length > gs.length ? '<button class="more" data-act="go" data-view="list" data-kind="genres">Show all</button>' : ''}</div><div class="browse">${gs.map(tile).join('')}</div></section>`;
}
const SR = { f: 'all' };
VIEWS.search = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const q = (p.q || '').trim();
  if (!q) {
    const rand = rng(dayKey());
    const tops = topArtists(8);
    const arts = (tops.length >= 4 ? tops : shuffled(L.artists.filter(a => a.trackIds.length >= 8), rand)).slice(0, 10);
    const recents = SEARCHES.map(s => [s, searchItem(s)]).filter(x => x[1]).slice(0, 10);
    const tile = ([label, color, act, icon]) => `<div class="tile" style="background:${color}" ${act}><span>${esc(label)}</span><div class="tile-ic">${ic(icon)}</div></div>`;
    el.innerHTML = `<div class="content" style="padding-top:88px">`
      + (recents.length ? `<section class="recent-searches" style="margin-bottom:32px"><div class="sec-h"><h2>Recent searches</h2><button class="more" data-act="clear-searches">Clear all</button></div><div class="shelf">${recents.map(([s, it]) => `<div class="card${it.circle ? ' circle' : ''}" ${it.k === 'track' ? `data-act="open" data-k="track" data-id="${it.id}"` : openAttrs(it)}><button class="x" data-act="forget-search" data-sk="${esc(s.k)}" data-skey="${esc(s.key)}" aria-label="Remove">${ic('close', 'sm')}</button><div class="card-img">${it.cover}</div><div class="card-t">${esc(it.title)}</div><div class="card-s clamp2">${esc(it.sub)}</div></div>`).join('')}</div></section>` : '')
      + genreTiles()
      + `<div class="sec-h"><h2>Browse all</h2></div><div class="browse">${BROWSE.filter(b => !b[4] || b[4]()).map(tile).join('')}${arts.map((a, i) => `<div class="tile" style="background:${PALETTE[(i * 3 + 1) % PALETTE.length]}" data-act="open" data-k="artist" data-id="${a.id}"><span>${esc(a.name)}</span>${img(coverUrl(a.cover))}</div>`).join('')}</div></div>`;
    return;
  }
  const redraw = () => { if (V.route.view === 'search' && (V.route.params.q || '').trim() === q) render(view.scrollTop); };
  const res = Src.merge(searchAll(q), q, redraw);
  const ly = LyrSearch.get(q, redraw), lyHits = ly ? ly.hits : [];
  if (SR.f === 'lyrics' && !feat('lyrics')) SR.f = 'all';
  const chips = [['all', 'All'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']].concat(feat('lyrics') ? [['lyrics', 'Lyrics']] : [])
    .map(([k, l]) => `<button class="chip${SR.f === k ? ' on' : ''}" data-act="search-filter" data-f="${k}">${l}</button>`).join('');
  let h = `<div class="content" style="padding-top:76px"><div class="chips" style="position:sticky;top:0;z-index:5;background:var(--panel);padding:12px 0">${chips}</div>${Src.pending(q) && res.top ? Src.searching() : res.top ? Src.hint(q) : ''}`;
  const songs = vctx('search', q, `Search: ${q}`, res.songs);
  const artists = res.artists.map(id => itArtist(L.artists[id])), albums = res.albums.map(id => itAlbum(L.albums[id]));
  const pls = res.playlists.map(itSearchPl).filter(Boolean);
  const none = Src.pending(q) ? `<div class="src-searching"><div class="src-orb">${ic('search')}</div><h3>Searching for “${esc(q)}”</h3><p>Looking beyond your library…</p></div>`
    : Src.canLook(q) ? `<div class="src-none">${emptyHtml('search', `Nothing in your library for “${q}”`, 'Press Enter to look beyond your library.')}</div>`
    : `<div class="src-none">${emptyHtml('search', `No results found for “${q}”`, 'Please make sure your words are spelled correctly, or use fewer or different keywords.')}</div>`;
  if (SR.f === 'songs') h += res.songs.length ? tableShell(songs, {}) : none;
  else if (SR.f === 'artists') h += artists.length ? `<div class="grid">${artists.map(cardHtml).join('')}</div>` : none;
  else if (SR.f === 'albums') h += albums.length ? `<div class="grid">${albums.map(cardHtml).join('')}</div>` : none;
  else if (SR.f === 'playlists') h += pls.length ? `<div class="grid">${pls.map(cardHtml).join('')}</div>` : none;
  else if (SR.f === 'lyrics') h += lyHits.length ? lyricHits(lyHits, q) + lyricNote(ly)
    : !LyrSearch.ok(q) ? `<div class="src-none">${emptyHtml('mic', 'Type a line you remember', 'A few words of the song are enough.')}</div>`
    : !ly ? `<p class="muted lyhit-wait">Looking through lyrics…</p>`
    : `<div class="src-none">${emptyHtml('mic', `No lyrics with “${q}”`, ly.reading ? 'Axdio is still reading the lyrics of your songs, so try again in a while.' : 'Only lyrics Axdio already has are searched: the songs’ own lyrics files, lyrics inside the files and lyrics shown in the player before.')}</div>`;
  else if (!res.top) h += lyHits.length ? `<section class="sec"><div class="sec-h"><h2>Lyrics</h2></div>${lyricHits(lyHits.slice(0, 8), q)}${lyricNote(ly)}</section>` : none;
  else {
    const top = res.top;
    let tc = '';
    if (top.k === 'artist') { const ar = L.artists[top.id]; tc = `<div class="top-card circle" data-act="open" data-k="artist" data-id="${ar.id}" draggable="true"><div class="tc-art">${img(coverUrl(ar.cover, 192))}</div><div class="tc-t">${esc(ar.name)}</div><div class="tc-s"><b>Artist</b>${ar.ext ? '' : count(ar.trackIds.length, 'song')}</div>${hoverPlay(itArtist(ar))}</div>`; }
    else if (top.k === 'album') { const al = L.albums[top.id]; tc = `<div class="top-card" data-act="open" data-k="album" data-id="${al.id}" draggable="true"><div class="tc-art">${img(coverUrl(al.cover, 192))}</div><div class="tc-t">${esc(al.title)}</div><div class="tc-s"><b>${al.type}</b>${esc(albumArtist(al))}</div>${hoverPlay(itAlbum(al))}</div>`; }
    else { const t = L.tracks[top.id]; tc = `<div class="top-card" data-act="open" data-k="track" data-id="${t.id}"><div class="tc-art">${img(coverUrl(t.rel, 192))}</div><div class="tc-t">${esc(t.title)}</div><div class="tc-s"><b>Song</b>${esc(t.artist)}</div><button class="hover-play" data-act="open" data-k="track" data-id="${t.id}" aria-label="Play">${ic('play')}</button></div>`; }
    h += `<div class="res-top"><section><div class="sec-h"><h2>Top result</h2></div>${tc}</section><section><div class="sec-h"><h2>Songs</h2>${res.songs.length > 4 ? '<button class="more" data-act="search-filter" data-f="songs">Show all</button>' : ''}</div>${res.songs.length ? tableShell(songs, { limit: 4, noHead: true, noAlbum: true }) : '<p class="muted">No songs match.</p>'}</section></div>`;
    const shown = new Set(res.songs.slice(0, 4)), lyMore = lyHits.filter(x => !shown.has(x.t.id));
    if (lyMore.length) h += `<section class="sec lyhit-sec"><div class="sec-h"><h2>Lyrics</h2>${lyMore.length > 4 ? '<button class="more" data-act="search-filter" data-f="lyrics">Show all</button>' : ''}</div>${lyricHits(lyMore.slice(0, 4), q)}</section>`;
    h += shelf('Artists', artists.slice(0, 12), { moreAttr: artists.length > 6 ? 'data-act="search-filter" data-f="artists"' : '' });
    h += shelf('Albums', albums.slice(0, 12), { moreAttr: albums.length > 6 ? 'data-act="search-filter" data-f="albums"' : '' });
    h += shelf('Playlists', pls.slice(0, 12));
  }
  el.innerHTML = h + '</div>';
  fillTables(el);
};
// Songs found by their lyrics: cover, title and artist, and the line the words are on. Clicking one plays it.
function lyricHits(hits, q) {
  return `<div class="lyhit-grid">${hits.map(({ t, line }) => `<div class="lyhit" data-act="open" data-k="track" data-id="${t.id}" tabindex="0" role="button" aria-label="${esc(`${t.title} by ${t.artist}: ${line}`)}"><div class="lyhit-top"><div class="lyhit-art">${img(coverUrl(t.rel, 96))}</div><div class="lyhit-meta"><div class="lyhit-t">${esc(t.title)}</div><div class="lyhit-s">${esc(t.artist)}</div></div></div><p class="lyhit-line">${LyrSearch.line(line, q)}</p></div>`).join('')}</div>`;
}
const lyricNote = ly => (ly && ly.reading ? '<p class="muted lyhit-note">Axdio is still reading the lyrics of your songs, so more may turn up in a while.</p>' : '');
// What the sources turned on have for a search, under the library's results (or instead of "No results").
function srcResults(el, q) {
  if (!Src.on() || q.length < 2 || SR.f === 'playlists') return;
  const box = document.createElement('div');
  box.className = 'src-res';
  el.querySelector('.content').appendChild(box);
  const f = SR.f;
  setTimeout(() => {
    if (!box.isConnected) return;
    box.innerHTML = `<div class="src-wait"><span class="src-spin"></span>Looking on ${esc(Src.list.map(x => x.name).join(' and '))}…</div>`;
    Src.search(q).then(r => {
      if (!box.isConnected || !r) return;
      const h = r.sources.map(s => srcSection(s, f, q)).join('');
      box.innerHTML = h;
      if (h.includes('data-src-found')) { const n = el.querySelector('.src-none'); if (n) n.remove(); }
      fillTables(box);
      Src.warm(r.sources.flatMap(s => s.songs).slice(0, 3));
    }).catch(err => { if (box.isConnected) box.innerHTML = `<p class="muted src-err">${esc(err.message)}</p>`; });
  }, 300);
}
function srcSection(s, f, q) {
  if (s.error) return `<p class="muted src-err">${esc(s.error)}</p>`;
  const ids = s.songs.map(x => Src.track(x).id);
  const ctx = vctx('search', `src:${s.id}:${q}`, `${s.name}: ${q}`, ids);
  const arts = s.artists.map(x => Src.card(x)), albs = s.albums.map(x => Src.card(x));
  const head = (title, more) => `<div class="sec-h" data-src-found><div><div class="kicker">On ${esc(s.name)}</div><h2>${esc(title)}</h2></div>${more ? `<button class="more" data-act="search-filter" data-f="${more}">Show all</button>` : ''}</div>`;
  const grid = items => `<div class="grid">${items.map(cardHtml).join('')}</div>`;
  if (f === 'songs') return ids.length ? `<section class="sec">${head('Songs')}${tableShell(ctx, {})}</section>` : '';
  if (f === 'artists') return arts.length ? `<section class="sec">${head('Artists')}${grid(arts)}</section>` : '';
  if (f === 'albums') return albs.length ? `<section class="sec">${head('Albums')}${grid(albs)}</section>` : '';
  let h = '';
  if (ids.length) h += `<section class="sec">${head('Songs', ids.length > 5 ? 'songs' : '')}${tableShell(ctx, { limit: 5, noHead: true })}</section>`;
  if (arts.length) h += `<section class="sec">${head('Artists', arts.length > 6 ? 'artists' : '')}<div class="shelf">${arts.slice(0, 12).map(cardHtml).join('')}</div></section>`;
  if (albs.length) h += `<section class="sec">${head('Albums', albs.length > 6 ? 'albums' : '')}<div class="shelf">${albs.slice(0, 12).map(cardHtml).join('')}</div></section>`;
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
function srcPage(el, key, draw) {
  el.innerHTML = loading();
  const at = location.search;
  Src.page(key).then(d => { if (location.search === at) draw(d); })
    .catch(err => { if (location.search === at) el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('album', "This isn't available", err.message, '<button class="btn light" data-act="go" data-view="home">Go home</button>')}</div>`; });
}
function srcAlbumView(el, p) {
  srcPage(el, p.key, d => {
    const a = d.album, al = Src.album(a);
    al.item = { ...a, kind: 'album' };
    const ids = d.songs.map(x => Src.track(x).id);
    const ctx = vctx('album', a.key, a.title, ids);
    const ar = L.artists[al.artistId];
    const have = ids.filter(id => !L.tracks[id].ext).length;
    const line = (ar ? `<b><a class="lnk" data-act="go" data-view="artist" data-id="${ar.id}">${esc(ar.name)}</a></b>` : '')
      + (a.year ? `<span class="dot"></span><span class="muted">${esc(a.year)}</span>` : '')
      + `<span class="dot"></span><span class="muted">${count(ids.length, 'song')}${have ? ` • ${nf(have)} in your library` : ''}</span>`;
    el.innerHTML = '<div class="vbg"></div>' + vhead(a.title, ctx)
      + heroHtml({ kind: a.type || 'Album', cover: img(coverUrl(a.cover || al.cover)), title: a.title, line })
      + `<div class="actions">${ids.length ? playBtn(ctx) + shufBtn() : ''}${srcGetBtn(al, have === ids.length ? '' : have ? 'Get the rest' : 'Get')}</div>`
      + `<div class="content">${tableShell(ctx, { noAlbum: true, noArt: true, trackNo: ids.every(id => L.tracks[id].no > 0) })}</div>`;
    fillTables(el);
    if (ids.length) paint(L.tracks[ids[0]].rel);
  });
}
function srcArtistView(el, p) {
  srcPage(el, p.key, d => {
    const a = d.artist, ar = Src.artist(a);
    ar.item = { ...a, kind: 'artist' };
    if (a.cover) ar.cover = a.cover;
    const st = V.artist && V.artist.key === p.key ? V.artist : (V.artist = { key: p.key, more: false, disc: 'popular' });
    const ids = d.songs.map(x => Src.track(x).id);
    const ctx = vctx('artist', a.key, a.name, ids);
    const lib = Src.libArtist({ name: a.name, songs: 1 });
    const rels = d.albums.length + d.singles.length;
    const facts = [a.listeners ? a.listeners + ' monthly listeners' : '', a.subscribers ? (/[a-z]{3,}/i.test(a.subscribers) ? a.subscribers : a.subscribers + ' subscribers') : '', rels ? count(rels, 'release') : ''].filter(Boolean).map(esc).join(' • ');
    let h = vhead(a.name, ctx) + `<div class="art-banner"><div class="bimg" style="background-image:${esc(cssUrl(coverUrl(a.cover || ar.cover)))}"></div><div><h1 class="art-name">${esc(a.name)}</h1><div>${facts}</div></div></div>`
      + `<div class="actions">${ids.length ? playBtn(ctx) + shufBtn() : ''}${srcGetBtn(ar, lib ? 'Get the rest' : 'Get everything')}${lib ? `<button class="pill-btn" data-act="go" data-view="artist" data-id="${lib.id}">In your library</button>` : ''}</div><div class="content">`;
    if (ids.length) h += `<section class="sec"><div class="sec-h"><h2>Popular</h2></div>${tableShell(ctx, { limit: st.more ? 10 : 5, noHead: true, noAlbum: true })}${ids.length > 5 ? `<button class="see-more" data-act="artist-more">${st.more ? 'Show less' : 'See more'}</button>` : ''}</section>`;
    h += shelf('Albums', d.albums.map(x => Src.card(x)));
    h += shelf('Singles and EPs', d.singles.map(x => Src.card(x)));
    el.innerHTML = h + '</div>';
    fillTables(el);
    if (ids.length) paint(L.tracks[ids[0]].rel);
  });
}

function heroHtml({ kind, cover, circle, title, desc, line, editable, coverAct }) {
  const pic = coverAct ? `<button type="button" class="hero-cover hero-pick" data-act="${coverAct}" aria-label="Choose cover">${cover}<span class="ph-over">${ic('edit')}<span>Choose cover</span></span></button>` : `<div class="hero-cover${circle ? ' circle' : ''}">${cover}</div>`;
  return `<div class="hero">${pic}<div class="hero-meta"><div class="hero-kind">${esc(kind)}</div><h1 class="hero-title ${titleSize(title)}${editable ? ' editable' : ''}" style="--w:${Math.max(4, ...String(title).split(/\s+/).map(w => w.length))}"${editable ? ` data-act="${editable}" data-tip="Rename"` : ''}>${esc(title)}</h1>${desc ? `<div class="hero-desc">${esc(desc)}</div>` : ''}<div class="hero-line">${line || ''}</div></div></div>`;
}
VIEWS.album = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  if (Src.key(p.key)) { srcAlbumView(el, p); return; }
  const al = L.albumByKey.get(p.key);
  if (!al) { VIEWS.missing(el); return; }
  const ar = al.artistId >= 0 ? L.artists[al.artistId] : null;
  const ctx = vctx('album', al.key, al.title, al.trackIds, 'album:' + al.key);
  const saved = U.saved.includes(al.key);
  const bk = al.book ? Book.state(al) : null;
  const line = (ar ? `<img class="av" src="${esc(coverUrl(ar.cover))}" alt=""><b><a class="lnk" data-act="go" data-view="artist" data-id="${ar.id}">${esc(ar.name)}</a></b>` : '<b>Various Artists</b>')
    + (al.date ? `<span class="dot"></span><span class="muted">${esc(relYear(al.date))}</span>` : '')
    + `<span class="dot"></span><span class="muted">${bk ? (al.trackIds.length > 1 ? count(al.trackIds.length, 'part') + (bk.total ? ', ' + fmtLong(bk.total) : '') : fmtLong(bk.total)) : count(al.trackIds.length, 'song')}</span>`;
  let h = '<div class="vbg"></div>' + vhead(al.title, ctx) + heroHtml({ kind: al.type + (albumSource(al) ? ` · Shared by ${albumSource(al)}` : ''), cover: img(coverUrl(al.cover)), title: al.title, line })
    + (bk && bk.started ? `<div class="content" style="padding-bottom:0"><div class="book-prog">${bk.done ? '' : `<div class="book-bar"><i style="width:${Math.round(bk.pct * 100)}%"></i></div>`}<span>${esc(Book.line(al))}</span></div></div>` : '')
    + `<div class="actions">${playBtn(ctx)}${bk ? '' : shufBtn()}<button class="act-btn${saved ? ' lit' : ''}" data-act="save-album" data-id="${al.id}" data-save="${al.id}" data-tip="${saved ? 'Remove from' : 'Save to'} Your Library">${ic(saved ? 'check-c' : 'add')}</button>${dlBtn(ctx)}${moreBtn('album', al.id)}</div>`
    + `<div class="content">${tableShell(ctx, { noAlbum: !al.comp, noArt: !al.comp, trackNo: !al.comp && realTrackNos(al) })}`
    + `<p class="list-foot">${al.date ? esc(relDate(al.date)) + '<br>' : ''}${browseLinks(al)}${count(al.trackIds.length, 'song')}${al.comp ? ` • ${count(uniq(al.trackIds.map(id => L.tracks[id].artistId)).length, 'artist')}` : ''} • ${esc(fileExt(al.cover))}</p>`;
  if (ar) h += shelf(`More by ${ar.name}`, ar.albumIds.filter(id => id !== al.id).slice(0, 12).map(id => itAlbum(L.albums[id])), { moreAttr: ar.albumIds.length > 6 ? `data-act="go" data-view="discog" data-id="${ar.id}"` : '' });
  el.innerHTML = h + '</div>';
  fillTables(el);
  paint(al.cover);
};
// An album's genres and decade as links to their pages ("Jazz • Soul • 1960s").
function browseLinks(al) {
  if (al.book || al.ext) return '';
  const dec = Browse.decadeOf(al.date);
  const links = Browse.albumGenres(al).slice(0, 3).map(g => `<a class="lnk" data-act="go" data-view="genre" data-id="${esc(g.key)}">${esc(g.name)}</a>`)
    .concat(dec && Browse.decade(dec) ? [`<a class="lnk" data-act="go" data-view="decade" data-id="${dec}">${dec}s</a>`] : []);
  return links.length ? links.join(' • ') + '<br>' : '';
}
// Show tag track numbers only when they're sane (unique and ascending); many files are all tagged "1".
const realTrackNos = al => al.trackIds.every((id, i) => { const n = L.tracks[id].no; return n > 0 && (i === 0 || n > L.tracks[al.trackIds[i - 1]].no); });
VIEWS.artist = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  if (Src.key(p.key)) { srcArtistView(el, p); return; }
  const ar = L.artistByKey.get(p.key);
  if (!ar || !ar.trackIds.length) { VIEWS.missing(el); return; }
  const st = V.artist && V.artist.key === ar.key ? V.artist : (V.artist = { key: ar.key, more: false, disc: 'popular' });
  const pop = popular(ar, 10);
  const ctx = vctx('artist', ar.key, ar.name, uniq(pop.concat(ar.albumIds.flatMap(id => L.albums[id].trackIds), ar.trackIds)), 'artist:' + ar.key);
  const popCtx = vctx('artist', ar.key, ar.name, ctx.ids, 'artist:' + ar.key);
  const following = U.follows.includes(ar.key);
  const plays = ar.trackIds.reduce((s, id) => s + (U.plays.get(L.tracks[id].rel) || 0), 0);
  const badge = !ar.ext ? `<div class="verified">${ic('check-c')}In your library</div>` : ar.ext === Src.FRIEND ? `<div class="verified">${ic('people')}From a friend's listening</div>` : '';
  let h = vhead(ar.name, ctx) + `<div class="art-banner"><div class="bimg" style="background-image:${esc(cssUrl(coverUrl(ar.cover)))}"></div><div>${badge}<h1 class="art-name">${esc(ar.name)}</h1><div>${count(ar.trackIds.length, 'song')} • ${count(ar.albumIds.length, 'release')}${plays ? ` • ${count(plays, 'play')} by you` : ''}</div></div></div>`
    + `<div class="actions">${playBtn(ctx)}${shufBtn()}${!ar.ext ? `<button class="pill-btn${following ? ' on' : ''}" data-act="follow" data-id="${ar.id}" data-follow="${ar.id}">${following ? 'Following' : 'Follow'}</button>${moreBtn('artist', ar.id)}` : ''}</div><div class="content">`;
  const likedN = ar.trackIds.filter(id => U.likedSet.has(L.tracks[id].rel)).length;
  h += `<div class="art-cols"><section><div class="sec-h"><h2>Popular</h2></div>${tableShell(popCtx, { limit: st.more ? 10 : 5, noHead: true, noAlbum: true, plays: true })}${pop.length > 5 ? `<button class="see-more" data-act="artist-more">${st.more ? 'Show less' : 'See more'}</button>` : ''}</section>`
    + (likedN ? `<section><div class="sec-h"><h2>Liked songs</h2></div><div class="liked-card" data-act="go" data-view="liked"><div class="la">${img(coverUrl(ar.cover))}<span class="hd">${ic('heart-f')}</span></div><div><b>You've liked ${count(likedN, 'song')}</b><div class="muted" style="font-size:13px;margin-top:4px">By ${esc(ar.name)}</div></div></div></section>` : '<div></div>') + '</div>';
  const groups = { popular: ar.albumIds.slice().sort((a, b) => albumScore(b) - albumScore(a)), albums: ar.albumIds.filter(id => L.albums[id].type === 'Album'), singles: ar.albumIds.filter(id => ['Single', 'EP'].includes(L.albums[id].type)), comps: [...ar.compIds] };
  const discChips = [['popular', 'Popular releases'], ['albums', 'Albums'], ['singles', 'Singles and EPs'], ['comps', 'Compilations']].filter(([k]) => groups[k].length)
    .map(([k, l]) => `<button class="chip${st.disc === k ? ' on' : ''}" data-act="disc-chip" data-f="${k}">${l}</button>`).join('');
  h += `<section class="sec"><div class="sec-h"><h2><a class="lnk" data-act="go" data-view="discog" data-id="${ar.id}">Discography</a></h2><button class="more" data-act="go" data-view="discog" data-id="${ar.id}">Show all</button></div><div class="chips" style="margin-bottom:12px">${discChips}</div><div class="shelf">${(groups[st.disc] || groups.popular).slice(0, 12).map(id => cardHtml({ ...itAlbum(L.albums[id]), sub: `${L.albums[id].type}${L.albums[id].date ? ' • ' + relYear(L.albums[id].date) : ''}` })).join('')}</div></section>`;
  const extras = [getMix('feat:' + ar.key), getMix('artist-radio:' + ar.key)].filter(Boolean).map(itMix);
  h += shelf(`Featuring ${ar.name}`, extras);
  h += shelf('Fans also like', relatedArtists(ar, 12).map(itArtist));
  h += shelf('Appears on', [...ar.compIds].map(id => itAlbum(L.albums[id])));
  el.innerHTML = h + '</div>';
  fillTables(el);
  paint(ar.cover);
  if (ar.ext && Src.on()) {
    Src.findArtist(ar.name).then(a => {
      if (!a || V.route.view !== 'artist' || V.route.params.key !== p.key) return;
      go('artist', { key: Src.artist(a).key, name: ar.name }, { replace: true });
    });
  } else if (!ar.ext && Src.on()) Src.findArtist(ar.name).then(a => {
    const box = el.querySelector('.actions');
    if (!a || !box || V.route.view !== 'artist' || V.route.params.key !== p.key) return;
    box.insertAdjacentHTML('beforeend', `<button class="pill-btn" data-act="go" data-view="artist" data-id="${Src.artist(a).id}">More releases</button>`);
    // What they made that the library doesn't have.
    Src.page(Src.artist(a).key).then(d => {
      if (V.route.view !== 'artist' || V.route.params.key !== p.key) return;
      const ids = d.songs.map(x => Src.track(x)).filter(t => t.ext).map(t => t.id);
      const albs = d.albums.concat(d.singles).filter(x => !Src.libAlbum(x)).map(x => Src.card(x));
      let more = '';
      if (ids.length) more += `<section class="sec"><div class="sec-h"><h2>More songs by ${esc(ar.name)}</h2></div>${tableShell(vctx('artist', ar.key + ':more', ar.name, ids), { noHead: true, noAlbum: true })}</section>`;
      more += shelf(`More releases by ${ar.name}`, albs);
      const content = el.querySelector('.content');
      if (content && more) { content.insertAdjacentHTML('beforeend', more); fillTables(content); }
    }).catch(() => {});
  });
  function albumScore(id) { const al = L.albums[id]; return al.trackIds.reduce((s, t) => s + (U.plays.get(L.tracks[t].rel) || 0), 0) * 10 + al.trackIds.length / 4 + al.mtime / (ar.mtime || 1); }
};
VIEWS.discog = (el, p) => {
  const ar = L.artistByKey.get(p.key);
  if (!ar) { VIEWS.missing(el); return; }
  const st = V.discog && V.discog.key === ar.key ? V.discog : (V.discog = { key: ar.key, f: 'all' });
  const groups = { all: ar.albumIds, albums: ar.albumIds.filter(id => L.albums[id].type === 'Album'), singles: ar.albumIds.filter(id => ['Single', 'EP'].includes(L.albums[id].type)), comps: [...ar.compIds] };
  const ids = groups[st.f] || groups.all;
  el.innerHTML = `<div class="content"><h1 class="page-title"><a class="lnk" data-act="go" data-view="artist" data-id="${ar.id}">${esc(ar.name)}</a></h1><div class="page-sub">Discography</div><div class="chips" style="margin:20px 0">${[['all', 'All'], ['albums', 'Albums'], ['singles', 'Singles and EPs'], ['comps', 'Compilations']].filter(([k]) => groups[k].length).map(([k, l]) => `<button class="chip${st.f === k ? ' on' : ''}" data-act="discog-filter" data-f="${k}">${l}</button>`).join('')}</div><div class="grid"></div></div>`;
  chunked(el.querySelector('.grid'), ids.length, i => { const al = L.albums[ids[i]]; return cardHtml({ ...itAlbum(al), sub: `${al.type} • ${count(al.trackIds.length, 'song')}${al.date ? ' • ' + relYear(al.date) : ''}` }); }, 48);
};
VIEWS.playlist = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const name = p.name, rels = U.playlists[name];
  if (!rels) { VIEWS.missing(el); return; }
  const ids = rels.map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id), srt = PlSort.get(name);
  const ctx = vctx('playlist', name, name, PlSort.apply(ids, srt), 'playlist:' + name);
  ctx.plName = name;
  const line = `${avatarHtml()}<b>${esc(U.name || 'You')}</b><span class="dot"></span><span class="muted">${count(ids.length, 'song')}</span>`;
  let h = '<div class="vbg"></div>' + vhead(name, ctx) + heroHtml({ kind: 'Playlist', cover: plCover(rels, 'playlist:' + name, true), title: name, line, editable: 'pl-rename', coverAct: PlCovers.can('playlist:' + name) ? 'pl-rename' : '' })
    + `<div class="actions">${ids.length ? playBtn(ctx) + shufBtn() : ''}${dlBtn(ctx)}${moreBtn('playlist', name)}<span class="flex1"></span>${ids.length > 8 ? `<label class="filter-box">${ic('search')}<input id="pl-filter" placeholder="Search in playlist" autocomplete="off"></label>` : ''}${ids.length > 1 ? `<button class="sort-btn" data-act="pl-sort" data-tip="Sort the songs on this page">${PlSort.label(srt)}${ic('down', 'sm')}</button>` : ''}</div><div class="content">`;
  if (ids.length) h += tableShell(ctx, { pl: name, sorted: !!srt });
  h += `<section class="sec"><div class="sec-h"><div><h2>${ids.length ? 'Recommended' : "Let's find something for your playlist"}</h2>${ids.length ? '<div class="kicker" style="margin-top:4px">Based on what\'s in this playlist</div>' : ''}</div></div><label class="filter-box" style="width:min(420px,100%);height:40px;margin-bottom:12px">${ic('search')}<input id="pl-find" placeholder="Search for songs to add" autocomplete="off" style="width:100%"></label><div id="pl-rec"></div></section>`;
  el.innerHTML = h + '</div>';
  fillTables(el);
  paint(PlCovers.url('playlist:' + name) || (ids.length ? L.tracks[ids[0]].rel : ''));
  const recBox = el.querySelector('#pl-rec'), find = el.querySelector('#pl-find');
  const drawRec = () => {
    const q = find.value.trim();
    let recIds;
    if (q) recIds = (searchAll(q) || { songs: [] }).songs.slice(0, 20);
    else {
      const seeds = ids.slice(-6);
      recIds = seeds.length ? uniq(seeds.flatMap(id => AXradio(id))).filter(id => !rels.includes(L.tracks[id].rel)).slice(0, 10) : shuffled(L.tracks.filter(t => !t.radio && !t.pod).map(t => t.id), rng(dayKey())).slice(0, 10);
    }
    const rc = vctx('list', 'rec:' + name, 'Recommended', recIds);
    recBox.innerHTML = recIds.length ? tableShell(rc, { noHead: true, add: true }) : '<p class="muted">No matches.</p>';
    fillTables(recBox);
  };
  find.addEventListener('input', debounce(drawRec, 150));
  drawRec();
  const filter = el.querySelector('#pl-filter');
  if (filter) filter.addEventListener('input', debounce(() => filterTable(el.querySelector('.tt'), filter.value), 120));
};
const AXradio = id => window.AX.radioIds(id, 10).slice(1);
const LIKED = { sort: 'recent' };
VIEWS.liked = el => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const all = window.AX.likedAll();
  if (LIKED.sort === 'title') all.sort((a, b) => collator.compare(a.title, b.title));
  if (LIKED.sort === 'artist') all.sort((a, b) => collator.compare(a.artist, b.artist));
  if (LIKED.sort === 'album') all.sort((a, b) => collator.compare(albumOf(a).title, albumOf(b).title));
  if (LIKED.sort === 'rating') all.sort((a, b) => Ratings.get(b.id) - Ratings.get(a.id));
  const ctx = vctx('liked', '', 'Liked Songs', all.map(t => t.id), 'liked');
  view.style.setProperty('--c', '80, 56, 160');
  const line = `${avatarHtml()}<b>${esc(U.name || 'You')}</b><span class="dot"></span><span class="muted">${count(all.length, 'song')}</span>`;
  let h = '<div class="vbg"></div>' + vhead('Liked Songs', ctx) + heroHtml({ kind: 'Playlist', cover: `<div class="cover-glyph liked-art">${ic('heart-f')}</div>`, title: 'Liked Songs', line })
    + `<div class="actions">${all.length ? playBtn(ctx) + shufBtn() : ''}${dlBtn(ctx)}<span class="flex1"></span>${all.length > 8 ? `<label class="filter-box">${ic('search')}<input id="liked-filter" placeholder="Search in Liked Songs" autocomplete="off"></label>` : ''}<button class="sort-btn" data-act="liked-sort">${{ recent: 'Recently liked', title: 'Title', artist: 'Artist', album: 'Album', rating: 'Highest rated' }[LIKED.sort]}${ic('down', 'sm')}</button></div><div class="content">`;
  h += all.length ? tableShell(ctx, {}) : emptyHtml('heart', 'Songs you like will appear here', 'Save songs by tapping the heart icon.', '<button class="btn light" data-act="go" data-view="search">Find songs</button>');
  el.innerHTML = h + '</div>';
  fillTables(el);
  const input = el.querySelector('#liked-filter');
  if (input) input.addEventListener('input', debounce(() => filterTable(el.querySelector('.tt'), input.value), 120));
};
VIEWS.mix = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const m = getMix(p.id);
  if (!m) { VIEWS.missing(el); return; }
  const ctx = vctx('mix', m.id, m.name, Src.mixIds(m, () => { if (V.route.view === 'mix' && V.route.params.id === p.id) render(view.scrollTop); }), 'mix:' + m.id);
  let h = '<div class="vbg"></div>' + vhead(m.name, ctx) + heroHtml({ kind: 'Mix', cover: mixCover(m), title: m.name, desc: m.desc, line: `<span class="brand-mark" style="width:24px;height:24px">${ic('logo', 'sm')}</span><b>Made for ${esc(U.name || 'you')}</b><span class="dot"></span><span class="muted">${count(ctx.ids.length, 'song')}</span>` })
    + `<div class="actions">${playBtn(ctx)}${shufBtn()}<button class="act-btn" data-act="mix-save" data-id="${esc(m.id)}" data-tip="Save as playlist">${ic('add')}</button>${dlBtn(ctx)}${moreBtn('mix', m.id)}</div><div class="content">${tableShell(ctx, {})}`;
  el.innerHTML = h + '</div>';
  fillTables(el);
  if (S.dynColor) view.style.setProperty('--c', tone(hexRgb(m.cover.m1), .32, .25));
};
/* Smart playlists: the songs their rules pick right now; the rules open in a dialog. */
VIEWS.spl = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const pl = Smart.get(p.id);
  if (!pl) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('tune', "This smart playlist isn't here anymore", 'It may have been deleted on another device.')}</div>`; return; }
  Smart.catchUp();
  const ids = Smart.ids(pl.id);
  const ctx = vctx('playlist', 'spl:' + pl.id, pl.name, ids, 'spl:' + pl.id);
  const line = `${avatarHtml()}<b>${esc(U.name || 'You')}</b><span class="dot"></span><span class="muted">${count(ids.length, 'song')}${pl.duration ? ', ' + fmtLong(pl.duration) : ''}</span>`;
  let h = '<div class="vbg"></div>' + vhead(pl.name, ctx) + heroHtml({ kind: 'Smart playlist', cover: Smart.cover(pl, true), coverAct: PlCovers.can('spl:' + pl.id) ? 'spl-cover' : '', title: pl.name, desc: smartSummary(pl), line, editable: 'spl-edit' })
    + `<div class="actions">${ids.length ? playBtn(ctx) + shufBtn() : ''}${dlBtn(ctx)}<button class="act-btn" data-act="spl-edit" data-tip="Edit rules">${ic('tune')}</button>${moreBtn('spl', pl.id)}<span class="flex1"></span>${ids.length > 8 ? `<label class="filter-box">${ic('search')}<input id="pl-filter" placeholder="Search in playlist" autocomplete="off"></label>` : ''}</div><div class="content">`;
  h += ids.length ? tableShell(ctx, {}) : emptyHtml('tune', 'No songs match yet', 'Songs show up here by themselves once they match the rules. You can also change the rules.', '<button class="btn light" data-act="spl-edit">Edit rules</button>');
  el.innerHTML = h + '</div>';
  fillTables(el);
  paint(PlCovers.url('spl:' + pl.id) || (ids.length ? L.tracks[ids[0]].rel : ''));
  const filter = el.querySelector('#pl-filter');
  if (filter) filter.addEventListener('input', debounce(() => filterTable(el.querySelector('.tt'), filter.value), 120));
};
function splMenu(pl, ids) {
  return [{ label: 'Edit rules', icon: 'tune', act: () => smartDialog(pl.id) },
    PlCovers.can('spl:' + pl.id) ? { label: 'Change cover', icon: 'image', act: () => playlistCoverDlg('spl:' + pl.id, pl.rels) } : null,
    ids.length ? { label: 'Save a copy as a playlist', icon: 'add', act: () => createPlaylistDlg(ids.slice(), pl.name) } : null,
    { label: 'Delete', icon: 'trash', danger: true, act: () => deleteSmartDlg(pl) }];
}
async function smartDialog(id) {
  const pl = id ? Smart.get(id) : null;
  if (id && !pl) return;
  if (!Smart.genres.length) Smart.refresh();
  let form = null, busy = false;
  const saved = await modal({ title: pl ? 'Edit smart playlist' : 'New smart playlist', ok: pl ? 'Save' : 'Create', body: smartForm(pl),
    init: (w, done) => {
      w.querySelector('.modal').classList.add('wide');
      form = smartFormInit(w, id);
      form.done = done;
      const n = w.querySelector('#sp-name'); n.focus(); if (pl) n.select();
    },
    value: () => {
      if (busy) return undefined;
      busy = true;
      form.save().then(p => { busy = false; if (p) form.done(p); });
      return undefined;
    } });
  if (!saved) return;
  toast(pl ? 'Saved' : `Created ${saved.name}`);
  if (!pl) go('spl', { id: saved.id });
}
async function deleteSmartDlg(pl) {
  if (!(await confirmDlg({ title: 'Delete from Your Library?', text: `This will delete ${pl.name} from Your Library on all your devices. The songs stay in the library.`, ok: 'Delete', danger: true }))) return;
  const here = V.route.view === 'spl' && V.route.params.id === pl.id;
  try { await Smart.remove(pl.id); toast(`Removed ${pl.name} from Your Library`); if (here) go('home', {}, { replace: true }); } catch (e) { toast(e.message); }
}
/* Internet radio: the server's stations and the listener's own. A station plays from its card; the song a station
   says is on shows under its name while it plays. */
VIEWS.radio = el => {
  if (!Radio.on()) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('radio', 'Radio is turned off', 'Internet radio is turned off on this server.')}</div>`; return; }
  const sts = Radio.list, ctx = sts.length ? vctx('radio', 'stations', 'Radio', Radio.ids(), 'radio') : null;
  const canAdd = Radio.canAdd || Radio.canShare;
  view.style.setProperty('--c', '120, 52, 22');
  const mine = sts.filter(s => !s.shared).length;
  const line = `<span class="muted">${count(sts.length, 'station')}${mine && mine < sts.length ? ` • ${mine} of them yours` : ''}</span>`;
  let h = '<div class="vbg"></div>' + (ctx ? vhead('Radio', ctx) : '') + heroHtml({ kind: 'Internet radio', cover: `<div class="cover-glyph radio-art">${ic('radio')}</div>`, title: 'Radio', desc: 'Stations from around the world, played through this server.', line })
    + `<div class="actions">${ctx ? playBtn(ctx) : ''}${canAdd ? `<button class="pill-btn with-ic" data-act="radio-add">${ic('plus', 'sm')}Add a station</button>` : ''}</div><div class="content">`;
  if (!sts.length) h += emptyHtml('radio', 'No stations yet', canAdd ? 'Add a station with its stream address. Most stations list it on their website (it often ends in .mp3, .aac, .pls or .m3u).' : 'An admin of this server can add stations for everyone.', canAdd ? '<button class="btn light" data-act="radio-add">Add a station</button>' : '');
  else {
    const t = curTrack(), on = t && t.radio ? t.radio.id : '';
    const card = st => { const it = itStation(st); if (st.id === on && t.song) it.sub = t.song; return cardHtml(it); };
    const shared = sts.filter(s => s.shared), own = sts.filter(s => !s.shared);
    if (shared.length) h += `<section class="sec"><div class="sec-h"><div><h2>${own.length ? 'On this server' : 'Stations'}</h2></div></div><div class="grid">${shared.map(card).join('')}</div></section>`;
    if (own.length) h += `<section class="sec"><div class="sec-h"><div><h2>Your stations</h2></div></div><div class="grid">${own.map(card).join('')}</div></section>`;
    h += '<p class="list-foot">Right-click a station to change or remove it. Song titles show when the station sends them.</p>';
  }
  el.innerHTML = h + '</div>';
};
/* Audiobooks: the books in the library, the ones in progress first. Opening one shows it as an album; playing one
   carries on where the listener stopped. */
VIEWS.books = el => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  if (!Book.on()) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('book', 'Audiobooks are turned off', 'Audiobooks are turned off on this server.')}</div>`; return; }
  touchRecent('books');
  const all = Book.albums(), going = Book.inProgress();
  const states = new Map(all.map(al => [al.id, Book.state(al)]));
  const fresh = all.filter(al => !states.get(al.id).started).sort((a, b) => collator.compare(sortName(a.title), sortName(b.title)));
  const done = all.filter(al => states.get(al.id).done).sort((a, b) => states.get(b.id).at - states.get(a.id).at);
  view.style.setProperty('--c', '60, 74, 42');
  const left = going.reduce((s, al) => s + states.get(al.id).left, 0);
  const line = `<span class="muted">${count(all.length, 'book')}${going.length ? ` • ${going.length} in progress, ${fmtLong(left)} to go` : ''}</span>`;
  const ctx = going.length ? itemCtx('books', '') : null;
  let h = '<div class="vbg"></div>' + vhead('Audiobooks') + heroHtml({ kind: 'Collection', cover: `<div class="cover-glyph books-art">${ic('book')}</div>`, title: 'Audiobooks', desc: 'Books play in order and pick up where you stopped, on any of your devices.', line })
    + `<div class="actions">${ctx ? `<button class="pill-btn with-ic" data-act="item-play" data-k="books" data-id="">${ic('play', 'sm')}Resume ${esc(going[0].title)}</button>` : ''}</div><div class="content">`;
  if (!all.length) h += emptyHtml('book', 'No audiobooks yet', 'Books are the files in an Audiobooks folder, or with the genre Audiobook, and every .m4b file. An admin can choose other folders and genres under Features.');
  else {
    const grid = (title, list) => list.length ? `<section class="sec"><div class="sec-h"><div><h2>${title}</h2></div></div><div class="grid">${list.map(al => cardHtml(itBook(al))).join('')}</div></section>` : '';
    h += grid('Continue listening', going) + grid(going.length || done.length ? 'Not started' : 'Books', fresh) + grid('Finished', done);
  }
  el.innerHTML = h + '</div>';
};
/* Podcasts: the ones the listener follows (newest episode first), finding new ones by name or feed address, and a
   page per podcast with its episodes. Episodes play like books (see Pod in core.js): from where the listener stopped,
   at the book speed. */
const PODQ = { q: '', res: null, busy: false, err: '' };
VIEWS.podcasts = el => {
  if (!Pod.on()) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('podcast', 'Podcasts are turned off', 'Podcasts are turned off on this server.')}</div>`; return; }
  view.style.setProperty('--c', '64, 44, 96');
  const subs = Pod.list, going = Pod.inProgress().slice(0, 5);
  const line = `<span class="muted">${subs.length ? count(subs.length, 'podcast') + ' followed' : 'Follow podcasts to see them here'}</span>`;
  let h = '<div class="vbg"></div>' + vhead('Podcasts') + heroHtml({ kind: 'Collection', cover: `<div class="cover-glyph pod-art">${ic('podcast')}</div>`, title: 'Podcasts', desc: 'Episodes play through this server and pick up where you stopped, on any of your devices.', line })
    + `<div class="actions"><form class="pod-find" data-pod-find><label class="filter-box">${ic('search')}<input id="pod-q" placeholder="Find a podcast by name, or paste its feed address" autocomplete="off" spellcheck="false" maxlength="300" value="${esc(PODQ.q)}"></label><button class="pill-btn" type="submit"${PODQ.busy ? ' disabled' : ''}>${PODQ.busy ? 'Searching…' : 'Search'}</button></form></div><div class="content">`;
  if (PODQ.err) h += `<p class="form-err pod-err" role="alert">${esc(PODQ.err)}</p>`;
  if (PODQ.res) {
    h += `<section class="sec"><div class="sec-h"><div><h2>Results for “${esc(PODQ.q)}”</h2></div><button class="more" data-act="pod-clear">Clear</button></div>`
      + (PODQ.res.length ? `<div class="grid">${PODQ.res.map(r => cardHtml({ ...itPodcast(r), sub: [r.author, r.subscribed || Pod.following(r.id) ? 'Following' : ''].filter(Boolean).join(' • ') })).join('')}</div>` : '<p class="muted">No podcasts found. Try other words, or paste the feed address from the podcast\'s website.</p>')
      + '</section>';
  }
  if (!U.token) h += emptyHtml('podcast', 'Sign in to follow podcasts', 'You can still search for podcasts and play their episodes.');
  else {
    if (going.length) h += `<section class="sec"><div class="sec-h"><div><h2>Continue listening</h2></div></div><div class="eps">${going.map(t => epRow(t, { art: true, show: true })).join('')}</div></section>`;
    const io = `<span class="pod-io"><button class="more" data-act="pod-import" title="Follow the podcasts from another app's OPML file">Import</button>${subs.length ? '<button class="more" data-act="pod-export" title="Save the podcasts you follow as an OPML file">Export</button>' : ''}</span>`;
    if (subs.length) h += `<section class="sec"><div class="sec-h"><div><h2>Your podcasts</h2></div>${io}</div><div class="grid">${subs.map(p => cardHtml({ ...itPodcast(p), sub: [p.author, p.latest ? 'Latest: ' + Pod.date(p.latest) : ''].filter(Boolean).join(' • ') })).join('')}</div></section>`;
    else if (!PODQ.res) h += emptyHtml('podcast', 'No podcasts yet', 'Search for a podcast by name above, or paste the address of its feed (RSS).') + `<p class="pod-imp muted">Following podcasts in another app? <button class="link-btn" data-act="pod-import">Import them from an OPML file</button></p>`;
    else h += `<p class="pod-imp muted">Following podcasts in another app? <button class="link-btn" data-act="pod-import">Import them from an OPML file</button></p>`;
  }
  el.innerHTML = h + '</div>';
  const f = el.querySelector('[data-pod-find]');
  f.addEventListener('submit', e => { e.preventDefault(); podSearch(); });
};
async function podSearch() {
  const inp = byId('pod-q'), q = inp ? inp.value.trim() : PODQ.q;
  if (!q || PODQ.busy) return;
  Object.assign(PODQ, { q, busy: true, err: '' });
  render(view.scrollTop);
  try { PODQ.res = await Pod.search(q); } catch (e) { PODQ.err = e.message; PODQ.res = null; }
  PODQ.busy = false;
  if (V.route.view === 'podcasts') render(view.scrollTop);
}
// One podcast: about it, follow, and its episodes (the newest 50 first, then all of them).
VIEWS.podcast = (el, p) => {
  if (!Pod.on()) { VIEWS.podcasts(el); return; }
  const d = Pod.feeds.get(p.id);
  if (!d) {
    el.innerHTML = loading();
    Pod.preview(p.id).then(() => { if (V.route.view === 'podcast' && V.route.params.id === p.id) render(view.scrollTop); })
      .catch(e => { if (V.route.view === 'podcast' && V.route.params.id === p.id) el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('podcast', "Couldn't open this podcast", e.message, '<button class="btn light" data-act="go" data-view="podcasts">Go to Podcasts</button>')}</div>`; });
    return;
  }
  if (V.podId !== p.id) { V.podId = p.id; V.podAll = false; }
  const al = L.albumByKey.get('@pod-album:' + p.id), eps = al ? al.trackIds.map(id => L.tracks[id]) : [];
  const following = Pod.following(p.id), shown = V.podAll ? eps : eps.slice(0, 50);
  const played = eps.filter(t => Pod.state(t).done).length;
  view.style.setProperty('--c', '64, 44, 96');
  const line = (d.author ? `<b>${esc(d.author)}</b><span class="dot"></span>` : '') + `<span class="muted">${count(eps.length, 'episode')}${played ? ` • ${nf(played)} played` : ''}${d.latest ? ` • Latest: ${esc(Pod.date(d.latest))}` : ''}</span>`;
  let h = '<div class="vbg"></div>' + vhead(d.title) + heroHtml({ kind: 'Podcast', cover: d.image ? img(d.image) : `<div class="cover-glyph pod-art">${ic('podcast')}</div>`, title: d.title, line })
    + `<div class="actions">${eps.length ? `<button class="big-play" data-act="pod-play" data-id="${esc(p.id)}" data-tip="Play" aria-label="Play">${playIcon(P.ctx && P.ctx.recent === 'pod:' + p.id && isPlaying())}</button>` : ''}`
    + (U.token ? `<button class="pill-btn${following ? ' on' : ''}" data-act="pod-follow" data-id="${esc(p.id)}">${following ? 'Following' : 'Follow'}</button>` : '')
    + `${moreBtn('pod', p.id)}</div><div class="content">`;
  if (d.stale) h += '<p class="muted pod-stale">This podcast\'s feed couldn\'t be read just now, so these are the episodes from the last time it could.</p>';
  if (d.about) h += `<div class="pod-about clamp3" data-act="pod-about">${esc(d.about)}</div>`;
  if (!eps.length) h += emptyHtml('podcast', 'No episodes', "This podcast's feed has no episodes to play right now.");
  else h += `<div class="eps">${shown.map(t => epRow(t)).join('')}</div>` + (shown.length < eps.length ? `<button class="see-more" data-act="pod-all">Show all ${nf(eps.length)} episodes</button>` : '');
  el.innerHTML = h + '</div>';
};
// An episode in a list: when, its title and notes, play, how long (or how much is left), played.
function epRow(t, o = {}) {
  const st = Pod.state(t), on = curTrack() === t;
  const meta = [o.show ? t.pod.show : '', Pod.date(t.pod.date)].filter(Boolean).join(' • ');
  return `<div class="ep-row${on ? ' on' : ''}${st.done ? ' played' : ''}${o.art ? ' with-art' : ''}" data-t="${t.id}">`
    + (o.art ? `<div class="ep-art" data-act="go" data-view="album" data-id="${t.albumId}">${img(coverUrl(t.rel))}</div>` : '')
    + `<div class="ep-main"><div class="ep-meta">${esc(meta)}</div><div class="ep-t"><a class="lnk" data-act="ep-play" data-t="${t.id}">${esc(t.title)}</a></div>`
    + (t.pod.notes ? `<div class="ep-n" data-act="ep-notes">${esc(t.pod.notes)}</div>` : '')
    + `<div class="ep-foot"><button class="ep-pb" data-act="ep-play" data-t="${t.id}" aria-label="${on && isPlaying() ? 'Pause' : 'Play'}">${playIcon(on && isPlaying())}</button>`
    + (st.started && !st.done ? `<div class="ep-bar"><i style="width:${Math.max(2, Math.round(st.pct * 100))}%"></i></div>` : '')
    + `<span class="ep-len">${esc(Pod.line(t))}</span><span class="flex1"></span>`
    + `<button class="icon-btn ep-mk${st.done ? ' on' : ''}" data-act="ep-mark" data-t="${t.id}" data-tip="${st.done ? 'Mark as not played' : 'Mark as played'}" aria-label="${st.done ? 'Mark as not played' : 'Mark as played'}">${ic(st.done ? 'check-c' : 'check')}</button>`
    + `<button class="icon-btn" data-act="ep-more" data-t="${t.id}" data-tip="More options" aria-label="More options">${ic('more-h')}</button></div></div></div>`;
}
// The episodes shown around a play button (so next and previous follow the list it's in).
function epList(b) {
  const box = b.closest('.eps');
  const ids = box ? $$('.ep-row[data-t]', box).map(r => +r.dataset.t) : [];
  const t = L.tracks[+b.dataset.t];
  // In a podcast's own list: all its episodes, even the ones not shown yet.
  if (t && V.route.view === 'podcast') { const al = Pod.podOf(t); if (al) return al.trackIds; }
  return ids.length ? ids : null;
}
// The episode playing changed, or play/pause: the rows follow.
function paintEps() {
  const cur = curTrack(), playing = isPlaying();
  $$('.ep-row[data-t]').forEach(r => {
    const on = !!cur && +r.dataset.t === cur.id;
    r.classList.toggle('on', on);
    const b = r.querySelector('.ep-pb'); if (!b) return;
    const want = on && playing ? 'pause' : 'play';
    if (b.querySelector('use').getAttribute('href') !== '#i-' + want) { b.innerHTML = ic(want); b.setAttribute('aria-label', want === 'pause' ? 'Pause' : 'Play'); }
  });
  const big = view.querySelector('[data-act="pod-play"]');
  if (big) { const on = playing && P.ctx && P.ctx.recent === 'pod:' + big.dataset.id; big.innerHTML = playIcon(on); }
}
function episodeMenu(t, o = {}) {
  const st = Pod.state(t), on = curTrack() === t;
  return [{ label: on && isPlaying() ? 'Pause' : 'Play', icon: on && isPlaying() ? 'pause' : 'play', act: () => Pod.play(t) },
    { label: 'Add to queue', icon: 'queue', act: () => addToQueue([t.id]) },
    o.queueIndex != null ? { label: 'Remove from queue', icon: 'minus-c', act: () => queueRemove(o.queueIndex) } : null,
    { label: st.done ? 'Mark as not played' : 'Mark as played', icon: st.done ? 'history' : 'check-c', act: () => Pod.mark(t, !st.done) },
    st.started && !st.done ? { label: 'Start over', icon: 'history', act: () => Pod.mark(t, false) } : null,
    { sep: true },
    { label: 'Go to podcast', icon: 'podcast', act: () => goAlbum(t.albumId) }];
}
function podMenu(id) {
  const d = Pod.feeds.get(id) || Pod.get(id) || Pod.found.get(id), following = Pod.following(id);
  return [{ label: 'Play', icon: 'play', act: () => Pod.playLatest(id) },
    V.route.view !== 'podcast' ? { label: 'Go to podcast', icon: 'podcast', act: () => go('podcast', { id }) } : null,
    U.token && Pod.feeds.has(id) ? { label: 'Mark all as played', icon: 'check-c', act: () => Pod.markAll(id, true).catch(e => toast(e.message)) } : null,
    U.token && Pod.feeds.has(id) ? { label: 'Mark all as not played', icon: 'history', act: () => Pod.markAll(id, false).catch(e => toast(e.message)) } : null,
    following ? { label: 'Check for new episodes', icon: 'history', act: () => podRefresh(id) } : null,
    d && d.link && /^https?:\/\//.test(d.link) ? { label: "Podcast's website", icon: 'external', act: () => window.open(d.link, '_blank', 'noopener') } : null,
    U.token ? { sep: true } : null,
    U.token ? { label: following ? 'Unfollow' : 'Follow', icon: following ? 'check-c' : 'add', on: following, act: () => podFollow(id) } : null];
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
      await Pod.follow(d.feed); toast(`Following ${d.title || 'the podcast'}`);
    }
  } catch (e) { toast(e.message); } finally { if (btn) btn.disabled = false; }
  render(view.scrollTop);
}
async function podRefresh(id) {
  try { await Pod.feed(id, true); toast('Up to date'); } catch (e) { toast(e.message); }
  if (V.route.view === 'podcast') render(view.scrollTop);
}
function radioMenu(id) {
  const st = Radio.get(id); if (!st) return [];
  const t = Radio.track(id);
  return [{ label: Radio.playing(id) && isPlaying() ? 'Pause' : 'Play', icon: Radio.playing(id) && isPlaying() ? 'pause' : 'play', act: () => Radio.play(id) },
    t ? { label: 'Add to queue', icon: 'queue', act: () => addToQueue([t.id]) } : null,
    st.homepage ? { label: "Station's website", icon: 'external', act: () => window.open(st.homepage, '_blank', 'noopener') } : null,
    { label: 'Go to Radio', icon: 'radio', act: () => go('radio') },
    st.editable ? { sep: true } : null,
    st.editable ? { label: 'Edit station', icon: 'edit', act: () => radioDialog(id) } : null,
    st.editable ? { label: 'Remove station', icon: 'trash', danger: true, act: () => removeRadioDlg(st) } : null];
}
// Add or change a station. The address is tried first (by the server), which also fills in the name and genre.
async function radioDialog(id) {
  const st = id ? Radio.get(id) : null;
  if (id && !st) return;
  const share = !st && Radio.canShare, own = !st && Radio.canAdd;
  const v = st || {};
  const body = `<label class="lbl" for="rs-url">Stream address</label><input class="field" id="rs-url" type="url" maxlength="1000" placeholder="https://…" value="${esc(v.url || '')}" autocomplete="off" spellcheck="false">`
    + `<div class="muted rs-found" id="rs-found">${st ? '' : 'The address of the stream itself, or of its .pls or .m3u playlist.'}</div>`
    + `<label class="lbl" for="rs-name">Name</label><input class="field" id="rs-name" maxlength="80" value="${esc(v.name || '')}">`
    + `<div class="rs-row"><div><label class="lbl" for="rs-genre">Genre <span class="muted">(optional)</span></label><input class="field" id="rs-genre" maxlength="60" value="${esc(v.genre || '')}"></div>`
    + `<div><label class="lbl" for="rs-home">Website <span class="muted">(optional)</span></label><input class="field" id="rs-home" type="url" maxlength="1000" value="${esc(v.homepage || '')}" spellcheck="false"></div></div>`
    + (share && own ? '<label class="chk"><input type="checkbox" id="rs-shared" checked> For everyone on this server</label>' : '')
    + (share && !own ? '<p class="muted" style="font-size:13px;margin-top:14px">Stations you add here are for everyone on this server.</p>' : '')
    + '<div class="form-err" id="rs-err" role="alert"></div>';
  let busy = false, checked = '';
  const saved = await modal({ title: st ? 'Edit station' : 'Add a radio station', ok: st ? 'Save' : 'Add station', body,
    init: (w, done) => {
      const q = sel => w.querySelector(sel), err = q('#rs-err'), found = q('#rs-found'), url = q('#rs-url');
      const isShared = () => (st ? st.shared : share && (!own || (q('#rs-shared') || {}).checked));
      // Try the address once it's typed in: says what the station is, and fills in what's still empty.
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
      w._save = async () => {
        if (busy) return; busy = true; err.textContent = '';
        const data = { url: url.value.trim(), name: q('#rs-name').value.trim(), genre: q('#rs-genre').value.trim(), homepage: q('#rs-home').value.trim() };
        if (!st) data.shared = isShared();
        if (checked && checked === data.url) data.skip_check = true;
        const okBtn = w.querySelector('[data-m="ok"]'); okBtn.disabled = true;
        try { done(await Radio.save(data, st && st.id)); } catch (e) { err.textContent = e.message; } finally { busy = false; okBtn.disabled = false; }
      };
      (st ? q('#rs-name') : url).focus();
    },
    value: w => { w._save(); return undefined; } });
  if (!saved) return;
  toast(st ? 'Saved' : `Added ${saved.name}`);
  if (!st && V.route.view !== 'radio') go('radio');
}
async function removeRadioDlg(st) {
  if (!(await confirmDlg({ title: 'Remove this station?', text: st.shared ? `${st.name} will be removed for everyone on this server.` : `${st.name} will be removed from your stations.`, ok: 'Remove', danger: true }))) return;
  try { await Radio.remove(st.id); toast(`Removed ${st.name}`); } catch (e) { toast(e.message); }
}
/* Browse by genre, decade and folder (see Browse in core.js). A genre or a decade is a page like an album's: its
   albums (the ones with most of its songs first; a decade's in order of release), artists and every song. */
function groupView(el, g, kind) {
  const ctx = vctx('list', kind + ':' + g.key, g.name, g.ids, kind + ':' + g.key);
  const line = `<span class="muted">${count(g.ids.length, 'song')} • ${count(g.artistIds.length, 'artist')} • ${count(g.albumIds.length, 'release')}</span>`;
  let h = '<div class="vbg"></div>' + vhead(g.name, ctx) + heroHtml({ kind: kind === 'genre' ? 'Genre' : 'Decade', cover: albumsCover(g.albumIds, kind === 'genre' ? 'genre' : 'calendar'), title: g.name, line })
    + `<div class="actions">${playBtn(ctx)}${shufBtn()}<span class="flex1"></span>${g.ids.length > 8 ? `<label class="filter-box">${ic('search')}<input id="pl-filter" placeholder="Search in ${esc(g.name)}" autocomplete="off"></label>` : ''}</div><div class="content">`;
  const rel = Browse.related(g, kind);
  if (rel.length > 1) h += `<div class="chips browse-chips">${rel.map(([x]) => `<button class="chip" data-act="go" data-view="${kind === 'genre' ? 'decade' : 'genre'}" data-id="${esc(x.key)}">${esc(x.name)}</button>`).join('')}</div>`;
  h += shelf('Albums', g.albumIds.slice(0, 14).map(id => itAlbum(L.albums[id])), { moreAttr: g.albumIds.length > 14 ? `data-act="go" data-view="list" data-kind="${kind}-albums:${esc(g.key)}"` : '' });
  h += shelf('Artists', g.artistIds.slice(0, 14).map(id => itArtist(L.artists[id])));
  h += `<section class="sec"><div class="sec-h"><div><h2>Songs</h2></div></div>${tableShell(ctx, {})}</section>`;
  el.innerHTML = h + '</div>';
  fillTables(el);
  const first = g.albumIds.map(a => L.albums[a]).find(a => a.hc);
  if (first) paint(first.cover);
  const filter = el.querySelector('#pl-filter');
  if (filter) filter.addEventListener('input', debounce(() => filterTable(el.querySelector('.tt'), filter.value), 120));
}
VIEWS.genre = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const g = Browse.genre(p.id);
  if (g) groupView(el, g, 'genre'); else VIEWS.missing(el);
};
VIEWS.decade = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const d = Browse.decade(p.id);
  if (d) groupView(el, d, 'decade'); else VIEWS.missing(el);
};
// A folder of the music folder: its subfolders, then the songs right in it. Play plays everything inside.
VIEWS.folder = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  if (!Browse.foldersOn()) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('folder', 'Browsing by folder is turned off', 'Browsing by folder is turned off on this server.')}</div>`; return; }
  const n = Browse.folder(p.id);
  if (!n || !n.total) { VIEWS.missing(el); return; }
  const name = n.path ? n.name : 'Folders';
  const ctx = vctx('list', 'folder:' + n.path, name, Browse.folderIds(n.path), 'folder:' + n.path);
  const segs = n.path ? n.path.split('/') : [];
  const crumbs = [['', 'Folders'], ...segs.map((x, i) => [segs.slice(0, i + 1).join('/'), x])].slice(0, -1)
    .map(([path, label]) => `<a class="lnk" data-act="go" data-view="folder" data-id="${esc(path)}">${esc(label)}</a>`).join('<span class="crumb-sep">/</span>');
  const counts = `<span class="muted">${n.dirs.length ? count(n.dirs.length, 'folder') + ' • ' : ''}${count(n.total, 'song')}</span>`;
  let h = '<div class="vbg"></div>' + vhead(name, ctx) + heroHtml({ kind: 'Folder', cover: albumsCover(Browse.folderAlbums(n.path), 'folder'), title: name,
    desc: n.path ? '' : 'Your music the way it is organised in the music folder.', line: crumbs ? `<span class="crumbs">${crumbs}</span><span class="dot"></span>${counts}` : counts })
    + `<div class="actions">${playBtn(ctx)}${shufBtn()}</div><div class="content">`;
  if (n.dirs.length) h += `<section class="sec"><div class="sec-h"><div><h2>Folders</h2></div></div><div class="grid" id="fd-grid"></div></section>`;
  const own = n.ids.length ? vctx('list', 'folder:' + n.path, name, n.ids, 'folder:' + n.path) : null;
  if (own) h += `<section class="sec"><div class="sec-h"><div><h2>${n.dirs.length ? 'Songs in this folder' : 'Songs'}</h2></div></div>${tableShell(own, {})}</section>`;
  el.innerHTML = h + '</div>';
  const grid = el.querySelector('#fd-grid');
  if (grid) chunked(grid, n.dirs.length, i => cardHtml(itFolder(Browse.folder(n.dirs[i]))), 48);
  fillTables(el);
  const al = Browse.folderAlbums(n.path).map(a => L.albums[a]).find(a => a.hc);
  if (al) paint(al.cover);
};
VIEWS.downloads = el => {
  const ts = [...Off.set].map(r => L.byRel.get(r)).filter(Boolean).sort((a, b) => collator.compare(a.artist, b.artist) || a.albumId - b.albumId || a.no - b.no);
  const ctx = vctx('list', 'downloads', 'Downloads', ts.map(t => t.id), 'downloads');
  const busy = Off.queue.length + Off.active.size;
  view.style.setProperty('--c', '13, 107, 59');
  let h = '<div class="vbg"></div>' + vhead('Downloads', ctx) + heroHtml({ kind: 'On this device', cover: `<div class="cover-glyph dl-art">${ic('dl-f')}</div>`, title: 'Downloads', line: `<span class="muted">${count(ts.length, 'song')} available offline${busy ? ` • ${busy} downloading` : ''}</span>` })
    + `<div class="actions">${ts.length ? playBtn(ctx) + shufBtn() : ''}${busy ? '<button class="pill-btn" data-act="dl-cancel-all">Cancel downloads</button>' : ''}${ts.length ? '<button class="pill-btn" data-act="dl-remove-all">Remove all</button>' : ''}</div>`
    + `<div class="content"><div class="storage-bar"><i id="st-used" style="width:0"></i></div><div class="muted" id="st-txt" style="font-size:13px;margin-bottom:${IOS_DL_NOTE ? 6 : 20}px">Checking storage…</div>`
    + (IOS_DL_NOTE ? `<div class="muted" style="font-size:13px;margin-bottom:20px">${esc(IOS_DL_NOTE)}</div>` : '');
  h += ts.length ? tableShell(ctx, {}) : emptyHtml('dl', 'No downloads yet', 'Use the download button on any album or playlist to listen without a connection.');
  el.innerHTML = h + '</div>';
  fillTables(el);
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => {
    const u = e.usage || 0, q = e.quota || 1, bar = el.querySelector('#st-used'), txt = el.querySelector('#st-txt');
    if (bar) bar.style.width = clamp(u / q * 100, 1, 100) + '%';
    if (txt) txt.textContent = `${(u / 1e9).toFixed(2)} GB used of ${(q / 1e9).toFixed(0)} GB available to this browser`;
  }).catch(() => {});
};
VIEWS.recent = el => {
  const hist = U.history.filter(x => L.byRel.has(x.rel_path)).slice(0, 400);
  const ids = uniq(hist.map(x => L.byRel.get(x.rel_path).id));
  const ctx = vctx('list', 'history', 'Recently played', ids);
  let h = `<div class="content"><h1 class="page-title">Recently played</h1><div class="page-sub">${U.token ? 'Synced across your devices' : 'On this device'}</div>`;
  if (!ids.length) { el.innerHTML = h + emptyHtml('history', 'Nothing here yet', 'Songs you play will show up here.') + '</div>'; return; }
  const today = new Date().toDateString(), yest = new Date(now() - 864e5).toDateString();
  const groups = [];
  hist.forEach(x => {
    const d = x.last_played ? new Date(x.last_played) : null;
    const label = !d || isNaN(d) ? 'Earlier' : d.toDateString() === today ? 'Today' : d.toDateString() === yest ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, ids: [] });
    const id = L.byRel.get(x.rel_path).id;
    if (!groups[groups.length - 1].ids.includes(id)) groups[groups.length - 1].ids.push(id);
  });
  h += `<div class="tt" data-ctx="${ctx.rid}" style="margin-top:24px"><div class="tt-h"><div>#</div><div>Title</div><div>Album</div><div>Plays</div></div><div class="tt-rows">${groups.map(g => `<div class="day-h">${esc(g.label)}</div>${g.ids.map(id => trRow(L.tracks[id], ctx.ids.indexOf(id), { plays: true })).join('')}`).join('')}</div></div>`;
  el.innerHTML = h + '</div>';
};
VIEWS.list = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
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
  const m = /^(genre|decade)-albums:(.+)$/.exec(p.kind || ''), g = m && (m[1] === 'genre' ? Browse.genre(m[2]) : Browse.decade(m[2]));
  if (g) defs[p.kind] = [`${g.name}: albums`, () => g.albumIds.map(id => itAlbum(L.albums[id]))];
  const d = defs[p.kind];
  if (!d) { VIEWS.missing(el); return; }
  const items = d[1]();
  el.innerHTML = `<div class="content"><h1 class="page-title">${esc(d[0])}</h1><div class="page-sub">${nf(items.length)} items</div><div class="grid" style="margin-top:24px"></div></div>`;
  chunked(el.querySelector('.grid'), items.length, i => cardHtml(items[i]), 48);
};

/* Settings, EQ, profile */
// Discord status inside Axdio for Windows: the app talks to Discord itself. Its state comes from the app.
let DSK_DISCORD = null;
function desktopDiscordRow() {
  if (!DSK_DISCORD) { DESKTOP.discord.get().then(s => { DSK_DISCORD = s || { on: false }; if (V.route && V.route.view === 'settings') render(view.scrollTop); }).catch(() => {}); }
  const on = !!(DSK_DISCORD && DSK_DISCORD.on);
  return setRow({ act: 'desktop-discord', title: 'Show what I play on Discord',
    sub: on ? `On: while Discord is open on this computer, your status shows the song, artist and artwork.${DSK_DISCORD.connected === false ? ' Discord isn\'t open right now.' : ''}` : 'Built into Axdio for Windows: nothing else to install. Your status shows the song, artist and artwork while you listen.',
    ctl: tog(on) });
}
// A row whose only control is a switch is the switch, for the keyboard and screen readers: named by its title.
const setRow = ({ act, title, sub, ctl, attrs = '' }) => {
  const sw = act && ctl && /^<span class="tog[^"]*" role="switch" aria-checked="(true|false)"><\/span>$/.exec(ctl);
  if (sw) { ctl = ctl.replace(/ role="switch" aria-checked="(true|false)"/, ' aria-hidden="true"'); attrs += ` role="switch" aria-checked="${sw[1]}" aria-label="${esc(title)}"`; }
  return setRowHtml({ act, title, sub, ctl, attrs });
};
const setRowHtml = ({ act, title, sub, ctl, attrs = '' }) => `<div class="set-row"${act ? ` data-act="${act}" style="cursor:pointer"` : ''} ${attrs}><div class="meta"><div class="t">${esc(title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div>${ctl || ''}</div>`;
const tog = on => `<span class="tog${on ? ' on' : ''}" role="switch" aria-checked="${!!on}"></span>`;
// Settings come in sections, one shown at a time, picked from the list on the left. Inside a section, related
// rows sit together in a card under a small heading.
let SET_TAB = 'account';
const setGroup = (title, rows) => rows ? `<div class="set-group">${title ? `<div class="set-gh">${esc(title)}</div>` : ''}<div class="set-card">${rows}</div></div>` : '';
VIEWS.settings = el => {
  const accent = (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '').trim().toLowerCase();
  const F = U.token && SITE.features ? SITE.features : {};
  const T = {};   // section key -> [label, icon, html]
  // Account
  T.account = ['Account', 'person', (U.token
    ? setGroup('', setRow({ title: U.name || U.username, sub: `Logged in as @${U.username}`, ctl: `<button class="btn ghost sm" data-act="go" data-view="profile">View profile</button><button class="btn ghost sm" data-act="logout">Log out</button>` }))
    : setGroup('', setRow({ title: 'Not logged in', sub: 'Log in to sync likes, playlists and history across devices.', ctl: '<button class="btn primary sm" data-act="go" data-view="profile">Log in</button>' })))
    + setGroup('Personal', setRow({ title: 'Listening profiles', sub: `Active: ${Profiles.current().name}. Each person on this device gets their own likes, playlists and history.`, ctl: `<button class="btn ghost sm" data-act="switch-profile">Switch</button>` })
      + setRow({ title: 'Music taste', sub: Taste.has() ? `${count((Taste.get().genres || []).length, 'genre')} • ${count((Taste.get().artists || []).length, 'favorite artist')}` : 'Genres and artists you like, for your Home feed', ctl: `<button class="btn ghost sm" data-act="edit-taste">${Taste.has() ? 'Edit' : 'Set up'}</button>` }))
    + (U.token ? setGroup('Sign-in & security', setRow({ title: 'Signed-in devices', sub: 'Where you are logged in', ctl: '<button class="btn ghost sm" data-act="devices-signed">Manage</button>' })
        + (QuickSignIn.on() ? setRow({ title: 'Sign in a device', sub: 'Enter the code a TV, computer or phone shows', ctl: '<button class="btn ghost sm" data-act="qs-approve">Enter code</button>' }) : '')
        + (U.passwordLogin ? '' : setRow({ title: 'Password', sub: 'You sign in with Discord. Set a password to sign in without it too.', ctl: '<button class="btn ghost sm" data-act="change-pw">Set password</button>' })))
      + setGroup('Your data', setRow({ title: 'Download your data', sub: 'Profile, likes, playlists and listening history', ctl: '<button class="btn ghost sm" data-act="export-data">Download</button>' })
        + setRow({ title: 'Delete account', sub: 'Permanently remove your account and everything in it', ctl: '<button class="btn danger sm" data-act="delete-account">Delete</button>' })) : '')];
  // Playback
  T.playback = ['Playback', 'play', setGroup('', setRow({ act: 'set-autoplay', title: 'Autoplay', sub: 'Keep listening to similar songs when your music ends', ctl: tog(S.autoplay) })
    + setRow({ act: 'set-smartshuffle', title: 'Smarter shuffle', sub: 'Spread out songs by the same artist and play songs you often skip less', ctl: tog(S.smartShuffle) })
    + setRow({ title: 'Sleep timer', sub: 'Pause playback after a set time', ctl: `<span class="val" data-sleep-val>${esc(sleepLabel())}</span><button class="btn ghost sm" data-act="sleep-menu">Set</button>` }))
    + setGroup('Between songs', (IOS ? setRow({ title: 'Crossfade and gapless playback', sub: 'Not on iPad: Safari plays one song at a time, so each song starts after the last one ends. Use Axdio on a computer or an Android phone for these.' }) : setRow({ title: 'Crossfade', sub: 'Blend the end of one song into the start of the next', ctl: `<div class="slider-row"><input type="range" class="range" id="set-xf" aria-label="Crossfade length in seconds" min="0" max="12" step="1" value="${S.crossfade}" style="--pct:${S.crossfade / 12 * 100}%"><span id="set-xf-v">${S.crossfade ? S.crossfade + ' s' : 'Off'}</span></div>` })
      + setRow({ act: 'set-gapless', title: 'Gapless playback', sub: 'Albums and DJ mixes flow without silence', ctl: tog(S.gapless) }))
      + (feat('smart') ? setRow({ act: 'set-smart', title: 'Smart transitions', sub: IOS ? 'Skip silence at the start and end of songs' : 'Skip silence, stretch crossfades over a song\'s own fade-out, keep flowing albums gapless', ctl: tog(S.smart !== false) })
        + (IOS ? '' : setRow({ act: 'set-matchvol', title: 'Match volume between songs', sub: 'Bring loud recordings down to the level of the rest', ctl: tog(!!S.matchVol) })) : ''))];
  // Audio
  T.audio = ['Audio', 'volume', (SITE.features && SITE.features.transcoding ? setGroup('', setRow({ title: 'Streaming quality', sub: 'Lossless sounds best; smaller streams start faster. Downloads are always lossless.',
      ctl: `<div class="seg">${Object.entries(QUALITIES).map(([k, l]) => `<button class="${(S.quality || 'original') === k ? 'on' : ''}" data-act="set-quality" data-q="${k}">${esc(l.split(' · ')[0])}</button>`).join('')}</div>` })) : '')
    + setGroup('Equalizer', setRow({ act: 'eq-toggle', title: 'Equalizer', sub: 'Shape the sound with presets or drag the curve', ctl: tog(S.eqOn) })
      + `<div class="set-eq"><div class="chips"><span class="muted set-lbl">Output</span>${EQ_OUTPUTS.map(([k, l]) => `<button class="chip${(S.eqOutput || 'default') === k ? ' on' : ''}" data-act="eq-output" data-o="${k}">${l}</button>`).join('')}</div>`
      + `<div class="chips"><span class="muted set-lbl">Preset</span>${Object.entries(EQ_PRESETS).map(([k, [l]]) => `<button class="chip${S.eqPreset === k ? ' on' : ''}" data-act="eq-preset" data-p="${k}">${l}</button>`).join('')}${S.eqPreset === 'custom' ? '<button class="chip on">Custom</button>' : ''}</div>`
      + `<div class="eq-wrap${S.eqOn ? '' : ' disabled'}"><svg class="eq-svg" viewBox="0 0 600 220" preserveAspectRatio="none"></svg><div class="eq-labels">${EQ_BANDS.map(f => `<span>${f >= 1000 ? f / 1000 + ' kHz' : f + ' Hz'}</span>`).join('')}</div></div></div>`)
    + setGroup('Volume', setRow({ act: 'set-normalize', title: 'Volume normalization', sub: 'Even out loudness between songs', ctl: tog(S.normalize) })
      + setRow({ title: 'Volume boost', sub: 'Louder output for quiet recordings. Very high values can distort.', ctl: `<div class="seg">${[1, 1.5, 2, 3, 4, 6].map(v => `<button class="${S.boost === v ? 'on' : ''}" data-act="boost" data-v="${v}">${v * 100}%</button>`).join('')}</div>` }))
    + (IOS ? `<div class="set-foot">${esc(IOS_FX_NOTE)}</div>` : '')];
  // Appearance
  T.display = ['Appearance', 'image', setGroup('', setRow({ title: 'Accent colour', sub: 'Buttons, progress and highlights', ctl: `<div class="swatches">${ACCENTS.map(c => `<button class="sw${c === accent ? ' on' : ''}" style="background:${c}" data-act="set-accent" data-c="${c}" aria-label="Accent ${c}"></button>`).join('')}<label class="sw custom" aria-label="Custom colour"><input type="color" id="set-color" value="${/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#1ed760'}"></label></div>` })
    + setRow({ act: 'set-dyncolor', title: 'Colourful pages', sub: 'Tint pages with album artwork colours', ctl: tog(S.dynColor) })
    + (feat('waveform') ? setRow({ act: 'set-wave', title: 'Waveform seek bar', sub: 'Show the loud and quiet parts of the song in the seek bar', ctl: tog(S.wave !== false) }) : ''))
    + setGroup('Notifications', setRow({ act: 'set-notify', title: 'Desktop notifications', sub: 'Show the new song when it changes while this tab is in the background', ctl: tog(S.notify) }))];
  // Privacy: friends and private messages
  let priv = '';
  if (socialOn()) {
    const st = Social.me.settings || {};
    priv += setGroup('Friends', setRow({ act: 'set-share-activity', title: 'Share what I listen to', sub: 'Friends see what you are playing and what you played recently', ctl: tog(st.share_activity !== false) })
      + setRow({ act: 'set-discoverable', title: 'Let people find me by name', sub: 'When off, people can only find you by your exact username', ctl: tog(st.discoverable !== false) })
      + setRow({ title: 'Blocked people', sub: `${count((Social.me.blocked || []).length, 'person', 'people')} blocked`, ctl: '<button class="btn ghost sm" data-act="blocked-list">Manage</button>' }));
  }
  if (chatOn()) {
    const labels = { ready: 'On for this device', none: 'Not turned on yet', locked: 'Set up, but locked on this device', unsupported: 'Needs an HTTPS connection', off: '…' };
    priv += setGroup('Private messages', setRow({ title: 'End-to-end encryption', sub: labels[E2EE.state] || '', ctl: E2EE.state === 'ready' ? `<span class="val">${ic('shield', 'sm')} On</span>` : E2EE.state === 'unsupported' ? '' : `<button class="btn primary sm" data-act="go" data-view="messages">${E2EE.state === 'locked' ? 'Unlock' : 'Turn on'}</button>` })
      + (E2EE.state === 'ready' ? setRow({ title: 'Recovery key', sub: 'Unlocks your messages on a new device when your other devices aren\'t around', ctl: '<button class="btn ghost sm" data-act="rk-show">Show</button><button class="btn ghost sm" data-act="rk-new">New</button>' }) : '')
      + (E2EE.state === 'ready' || E2EE.state === 'locked' ? setRow({ title: 'Reset private messages', sub: 'Makes new keys. Earlier messages can no longer be read on any of your devices.', ctl: '<button class="btn danger sm" data-act="e2ee-reset">Reset</button>' }) : ''));
  }
  if (priv) T.social = ['Privacy & social', 'shield', priv];
  // Connections: Discord, other apps and services, the app itself, the server
  let conn = '';
  if (U.token && (featOn('discord_login') || featOn('discord_presence'))) {
    conn += setGroup('Discord', (featOn('discord_login') ? setRow({ title: 'Discord account', sub: U.discord ? `Connected as @${U.discord.username}. You can sign in with Discord.` : 'Connect it to sign in with Discord.',
        ctl: U.discord ? '<button class="btn ghost sm" data-act="discord-unlink">Disconnect</button>' : `<button class="btn ghost sm" data-act="discord-link">${ic('discord', 'sm')}Connect</button>` }) : '')
      + (featOn('discord_presence') && DESKTOP && DESKTOP.discord ? desktopDiscordRow()
        : featOn('discord_presence') ? setRow({ title: 'Show what I play on Discord', sub: U.presence ? 'On. Keep the helper running on the computer where Discord is open.' : 'Your Discord status shows the song, artist, album and artwork while you listen.',
          ctl: `<div style="display:flex;gap:8px"><button class="btn ghost sm" data-act="presence-setup">${U.presence ? 'Set up again' : 'Set up'}</button>${U.presence ? '<button class="btn ghost sm" data-act="presence-off">Turn off</button>' : ''}</div>` }) : ''));
  }
  if (F.linked_accounts || F.scrobbling || F.subsonic) conn += setGroup('Other apps & services',
    (F.linked_accounts ? setRow({ title: 'Connected music accounts', sub: 'Import playlists, Liked Songs and history from Spotify, YouTube Music, Last.fm or ListenBrainz', ctl: '<button class="btn ghost sm" data-act="linked-accounts">Manage</button>' }) : '')
    + (F.scrobbling ? setRow({ title: 'Scrobbling', sub: 'Keep track of what you play on ListenBrainz or Last.fm', ctl: '<button class="btn ghost sm" data-act="scrobbling">Connect</button>' }) : '')
    + (F.subsonic ? setRow({ title: 'Subsonic-compatible apps', sub: 'Symfonium, Substreamer, play:Sub, Feishin, DSub and more can play from this server', ctl: '<button class="btn ghost sm" data-act="subsonic">Set up</button>' }) : ''));
  // Inside Axdio for Windows: which server it's connected to, and switching to another (also Ctrl+Shift+S and the
  // tray menu). Older apps don't have switching here.
  if (DESKTOP && DESKTOP.switchServer) {
    conn += setGroup('Axdio for Windows', (DESKTOP.update ? setRow({ title: APP_UPDATE.phase === 'ready' ? `Axdio ${APP_UPDATE.version} is ready` : 'Updates',
      sub: `You're on ${APP_UPDATE.current || 'the Windows app'}. ${APP_UPDATE.phase === 'ready' ? "See what's new and update now, or it installs when you quit." : 'New versions arrive by themselves. Also Ctrl+Shift+U.'}`,
      ctl: `<button class="btn ${APP_UPDATE.phase === 'ready' ? 'primary' : 'ghost'} sm" data-act="app-update">${APP_UPDATE.phase === 'ready' ? 'Update' : 'Check for updates'}</button>` }) : '') + setRow({ title: 'Server', sub: `Connected to ${SITE.site_title && SITE.site_title.toLowerCase() !== location.host.toLowerCase() ? `${SITE.site_title} at ${location.host}` : location.host}. Also Ctrl+Shift+S, or the tray icon's menu.`,
      ctl: `<button class="btn ghost sm" data-act="switch-server">${ic('pc', 'sm')}Switch server</button>` }));
  }
  // The app, for people using the player in a browser.
  const app = appOffer();
  if (app && app.kind === 'ios') conn += setGroup('Apps', setRow({ title: 'Add to Home Screen', sub: 'The player full screen with its own icon, opened like any other app', ctl: `<button class="btn ghost sm" data-act="install-app">${ic('add-sq', 'sm')}How</button>` }));
  else if (app) conn += setGroup('Apps', setRow({ title: app.name + (app.version ? ` ${app.version}` : ''), sub: app.kind === 'windows' ? 'Mini player, media keys, taskbar controls and Discord status built in' : 'The player in a window of its own, opened like any other app',
    ctl: `<button class="btn ghost sm" data-act="install-app">${ic('dl', 'sm')}Install</button>` }));
  if (conn) T.connections = ['Connections', 'external', conn];
  // Storage
  T.storage = ['Devices & storage', 'devices', setGroup('', setRow({ act: 'rename-device', title: 'Device name', sub: 'How this computer appears in Connect', ctl: `<span class="val">${esc(Connect.name)}</span>` }))
    + setGroup('Storage', setRow({ act: 'go', attrs: 'data-view="downloads"', title: 'Downloads', sub: `${count(Off.set.size, 'song')} saved for offline listening`, ctl: ic('fwd', 'md') })
      + setRow({ title: 'Remove all downloads', ctl: '<button class="btn danger sm" data-act="dl-remove-all">Remove</button>' })
      + setRow({ title: 'Clear cached data', sub: 'Download the library index again. Downloads, likes and playlists are kept.', ctl: '<button class="btn ghost sm" data-act="clear-cache">Clear</button>' }))];
  const plug = window.AX.Plugins ? window.AX.Plugins.settingsHtml() : '';
  if (plug) T.plugins = ['Plugins', 'grid', plug];
  T.about = ['About', 'logo', setGroup('', setRow({ title: 'Version', ctl: `<span class="val">Axdio ${esc(SITE.app_version || '—')} • ${D.els.length === 2 ? 'gapless engine' : 'single deck'}</span>` })
    + setRow({ title: 'Library', ctl: `<span class="val">${nf(L.tracks.length)} songs • ${nf(L.albums.length)} releases</span>` })
    + setRow({ title: 'Keyboard shortcuts', ctl: '<button class="btn ghost sm" data-act="shortcuts">Show</button>' })
    + setRow({ title: 'Mobile site', sub: 'The touch-friendly player for phones and tablets', ctl: '<a class="btn ghost sm" href="/mobile">Open</a>' }))
    + setGroup('Legal', setRow({ title: 'Privacy Policy', ctl: `<a class="btn ghost sm" href="/privacy" target="_blank" rel="noopener">Open</a>` })
      + setRow({ title: 'Terms of Service', ctl: `<a class="btn ghost sm" href="/terms" target="_blank" rel="noopener">Open</a>` }))
    + `<a class="set-credit" href="${esc(CREDIT.url)}" target="_blank" rel="noopener">${esc(CREDIT.text)}</a>`];
  if (!T[SET_TAB]) SET_TAB = 'account';
  const nav = Object.entries(T).map(([k, [l, i]]) => `<button class="set-nav-i${k === SET_TAB ? ' on' : ''}" data-act="set-tab" data-t="${k}"${k === SET_TAB ? ' aria-current="page"' : ''}>${ic(i, 'sm')}<span>${esc(l)}</span></button>`).join('');
  el.innerHTML = `<div class="content set"><h1 class="page-title">Settings</h1><div class="set-layout"><nav class="set-nav" aria-label="Settings sections">${nav}</nav><div class="set-body"><h2 class="set-title">${esc(T[SET_TAB][0])}</h2>${T[SET_TAB][2]}</div></div></div>`;
  const xf = el.querySelector('#set-xf');
  if (xf) xf.addEventListener('input', () => { S.crossfade = +xf.value; xf.style.setProperty('--pct', S.crossfade / 12 * 100 + '%'); el.querySelector('#set-xf-v').textContent = S.crossfade ? S.crossfade + ' s' : 'Off'; saveSSoon(); });
  const col = el.querySelector('#set-color');
  if (col) col.addEventListener('change', e => setAccent(e.target.value));
  const eq = el.querySelector('.eq-svg');
  if (eq) eqEditor(eq, el);
  if (plug) window.AX.Plugins.mount(el);
};
function eqEditor(svg, root) {
  const W = 600, Hh = 220, pad = 24, xs = EQ_BANDS.map((_, i) => pad + i * (W - 2 * pad) / (EQ_BANDS.length - 1));
  const yOf = g => Hh / 2 - g / 12 * (Hh / 2 - 16);
  const draw = () => {
    const pts = S.eq.map((g, i) => [xs[i], yOf(g)]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    svg.innerHTML = [0, .25, .5, .75, 1].map(f => `<line class="grid${f === .5 ? ' zero' : ''}" x1="0" x2="${W}" y1="${16 + f * (Hh - 32)}" y2="${16 + f * (Hh - 32)}"/>`).join('')
      + `<path class="area" d="${d} L${xs[xs.length - 1]},${Hh} L${xs[0]},${Hh} Z"/><path class="curve" d="${d}"/>`
      + pts.map((p, i) => `<circle class="knob" cx="${p[0]}" cy="${p[1]}" r="10"><title>${EQ_BANDS[i]} Hz: ${S.eq[i] > 0 ? '+' : ''}${S.eq[i]} dB</title></circle>`).join('');
  };
  draw();
  let band = -1;
  const setFrom = e => { const r = svg.getBoundingClientRect(), y = (e.clientY - r.top) / r.height * Hh; setEqBand(band, Math.round(clamp((Hh / 2 - y) / (Hh / 2 - 16) * 12, -12, 12) * 2) / 2); draw(); };
  svg.addEventListener('pointerdown', e => {
    if (!S.eqOn) return;
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    band = xs.reduce((b, v, i) => Math.abs(v - x) < Math.abs(xs[b] - x) ? i : b, 0);
    svg.setPointerCapture(e.pointerId);
    $$('[data-act="eq-preset"]', root).forEach(b => b.classList.remove('on'));
    setFrom(e);
  });
  svg.addEventListener('pointermove', e => { if (band >= 0) setFrom(e); });
  const end = () => { if (band >= 0) { band = -1; saveS(); } };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
}
const AUTH = { mode: 'login' };
// Came from a party invite: the party comes first, the taste questions can wait for another visit.
const partyInvite = () => !!(window.AX.Party && window.AX.Party.fromInvite);
function signedIn(who) {
  toast(`Welcome, ${who}!`); refreshAll(); renderMe(); Social.start(); if (window.AX.Party) window.AX.Party.start();
  approvePending();
  if (Taste.needsOnboarding() && !partyInvite()) setTimeout(() => tasteModal({ onboarding: true }), 450);
}
// Sign in a device (Settings, or the QR code another device shows, which opens /link here).
function approveDialog(secret) {
  modal({ title: 'Sign in a device', ok: null, body: '<div class="qs-box"></div>',
    init: (w, done) => QuickSignIn.approve(w.querySelector('.qs-box'), { secret, close: () => done(null), cls: { primary: 'btn light', ghost: 'btn ghost' } }) });
}
function approvePending() {
  if (!QuickSignIn.pending()) return;
  if (!QuickSignIn.on()) { QuickSignIn.take(); return; }
  if (U.token) { approveDialog(QuickSignIn.take()); return; }
  if (document.getElementById('ax-gate')) return;   // the private server's sign-in comes first
  AUTH.mode = 'login'; go('profile');
  toast('Log in here first, then approve the other device');
}
VIEWS.profile = el => {
  if (!U.token) {
    const reg = SITE.registration || 'open';
    if (reg === 'closed') AUTH.mode = 'login';
    const r = AUTH.mode === 'register';
    el.innerHTML = `<div class="content"><div class="auth-card"><h2>${r ? 'Create your account' : `Log in to ${esc(SITE.site_title || 'Axdio')}`}</h2><p class="muted">${r && reg === 'invite' ? 'Sign-ups on this server need an invite code from the admin.' : 'Sync liked songs, playlists and history across all your devices.'}</p>`
      + `<div style="display:flex;justify-content:center;gap:8px;margin:10px 0 14px"><button type="button" class="pill-btn" data-act="switch-profile">Switch profile (${esc(Profiles.current().name)})</button><button type="button" class="pill-btn" data-act="edit-taste">${Taste.has() ? 'Edit music taste' : 'Pick music taste'}</button></div>`
      + (reg !== 'closed' ? `<div class="seg"><button class="${r ? '' : 'on'}" data-act="auth-mode" data-m="login">Log in</button><button class="${r ? 'on' : ''}" data-act="auth-mode" data-m="register">Sign up</button></div>` : '')
      + `<div style="margin-top:16px">${discordButton(r ? 'Sign up with Discord' : 'Continue with Discord')}</div>`
      + `<form id="auth-form" novalidate>${r ? '<label class="lbl" for="au-name">Display name</label><input class="field" id="au-name" autocomplete="nickname">' : ''}<label class="lbl" for="au-user">Username</label><input class="field" id="au-user" autocomplete="username" spellcheck="false" required><label class="lbl" for="au-pass">Password</label><input class="field" id="au-pass" type="password" autocomplete="${r ? 'new-password' : 'current-password'}" required>`
      + (r && reg === 'invite' ? `<label class="lbl" for="au-invite">Invite code</label><input class="field" id="au-invite" value="${esc(pendingInvite())}" spellcheck="false" placeholder="ABCD-1234">` : '')
      + `<div class="form-err" id="au-err" role="alert"></div><button class="btn primary" type="submit" style="width:100%;margin-top:12px">${r ? 'Sign up' : 'Log in'}</button></form>`
      + (r ? '' : QuickSignIn.button())
      + (reg === 'closed' ? '<p class="muted" style="margin-top:16px;font-size:13px">Accounts on this server are created by the admin.</p>' : '') + '</div></div>';
    const form = el.querySelector('#auth-form');
    form.querySelector('#au-user').focus();
    const qs = el.querySelector('[data-qs-start]');
    if (qs) qs.onclick = () => {
      const card = el.querySelector('.auth-card');
      card.innerHTML = '<h2>Sign in with another device</h2><div class="qs-wait"></div>';
      QuickSignIn.wait(card.querySelector('.qs-wait'), { back: () => render(0), done: signedIn });
    };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const u = form.querySelector('#au-user').value.trim(), pw = form.querySelector('#au-pass').value, n = form.querySelector('#au-name'), inv = form.querySelector('#au-invite');
      const err = form.querySelector('#au-err'), btn = form.querySelector('button[type=submit]');
      if (!u || !pw) { err.textContent = 'Enter your username and password.'; return; }
      if (r && pw.length < minPassword()) { err.textContent = `Use at least ${minPassword()} characters for your password.`; return; }
      btn.disabled = true; err.textContent = '';
      try { signedIn(await signIn(u, pw, r, n ? n.value.trim() : '', inv ? inv.value.trim().toUpperCase() : undefined)); }
      catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    });
    return;
  }
  const plays = U.history.reduce((s, x) => s + x.count, 0);
  const tops = topArtists(10);
  let h = `<div class="vbg"></div><div class="prof-hero">${feat('avatars') && !Profiles.isSecondary() ? `<button class="prof-av" data-act="edit-profile" aria-label="Choose photo">${avatarHtml('lg')}<span class="ph-over">${ic('edit')}<span>Choose photo</span></span></button>` : avatarHtml('lg')}<div class="flex1"><div class="hero-kind">${Profiles.isSecondary() ? 'Listening profile' : 'Profile'}</div><h1>${esc(U.name || U.username)}</h1><div class="hero-line"><span class="muted">@${esc(U.username)}</span><span class="dot"></span><span>${count(Object.keys(U.playlists).length, 'playlist')}</span><span class="dot"></span><span>${count(window.AX.likedCount(), 'liked song')}</span><span class="dot"></span><span>${count(U.follows.length, 'following', 'following')}</span><span class="dot"></span><span>${count(plays, 'play')}</span></div></div></div>`
    + `<div class="actions"><button class="pill-btn" data-act="switch-profile">Switch profile</button><button class="pill-btn" data-act="edit-taste">${Taste.has() ? 'Edit music taste' : 'Set music taste'}</button><button class="pill-btn" data-act="edit-profile">Edit profile</button>${feat('stats') && window.AX.Stats ? '<button class="pill-btn" data-act="stats">Your stats</button>' : ''}${socialOn() && !Profiles.isSecondary() ? `<button class="pill-btn" data-act="go" data-view="friends">Friends${Social.me.friends && Social.me.friends.length ? ' · ' + Social.me.friends.length : ''}</button>` : ''}${Profiles.isSecondary() ? '' : '<button class="pill-btn" data-act="change-pw">Change password</button>'}<button class="pill-btn" data-act="logout">Log out</button></div><div class="content">`;
  h += shelf('Top artists', tops.map(itArtist), { kicker: 'Only visible to you' });
  const recentIds = uniq(U.history.map(x => L.byRel.get(x.rel_path)).filter(Boolean).map(t => t.id)).slice(0, 5);
  if (recentIds.length) { const ctx = vctx('list', 'history', 'Recently played', recentIds); h += `<section class="sec"><div class="sec-h"><h2>Recently played</h2><button class="more" data-act="go" data-view="recent">Show all</button></div>${tableShell(ctx, { noHead: true })}</section>`; }
  h += shelf('Playlists', Object.keys(U.playlists).map(itPlaylist));
  h += shelf('Following', U.follows.map(k => L.artistByKey.get(k)).filter(Boolean).map(itArtist));
  el.innerHTML = h + '</div>';
  fillTables(el);
  // The header takes its colour from the profile photo, else from the top artist.
  if (U.avatar && S.dynColor) dominant(U.avatar).then(c => { if (c) view.style.setProperty('--c', tone(c, .32, .25)); });
  else if (tops[0]) paint(tops[0].cover);
};
VIEWS.lyrics = el => {
  const t = curTrack();
  view.style.setProperty('--lc', getComputedStyle(document.documentElement).getPropertyValue('--lc') || '90, 90, 90');
  if (!t) { el.innerHTML = `<div class="lyr-view"><div class="lyr-msg">Play a song to see its lyrics.</div></div>`; return; }
  const edit = LyrSync.ok(t) && LY.state !== 'loading' ? `<button class="pill-btn" data-act="lyr-sync">${LY.state === 'ok' ? (LY.synced ? 'Sync lyrics' : 'Time these lyrics') : 'Add lyrics'}</button>` : '';
  const sing = LY.state === 'ok' && !Book.is(t) ? `<button class="pill-btn with-ic" data-act="karaoke">${ic('karaoke', 'sm')}Sing along</button>` : '';
  el.innerHTML = `<div class="lyr-view${LY.synced ? '' : ' plain'}" id="lyr-view">${edit || sing ? `<div class="lyr-edit">${sing}${edit}</div>` : ''}${LY.state === 'ok' ? LY.lines.map((l, i) => `<div class="ll" data-ly="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('') : `<div class="lyr-msg">${esc(lyMsg())}</div>`}</div>`;
  LY.idx = -1; syncLyrics(true);
};

/* ======================================================================
   4. Track tables — select, double-click to play, drag, right-click
   ====================================================================== */
const TT = new Map();   // table options by context id
function tableShell(ctx, o = {}) {
  TT.set(ctx.rid, o);
  const head = o.noHead ? '' : `<div class="tt-h"><div>#</div><div>Title</div>${o.noAlbum ? '' : '<div>Album</div>'}<div>${o.plays ? 'Plays' : ''}</div></div>`;
  return `<div class="tt${o.noAlbum ? ' no-album' : ''}" data-ctx="${ctx.rid}"${o.pl ? ` data-pl="${esc(o.pl)}"` : ''}${o.cpl ? ` data-cpl="${esc(o.cpl)}"` : ''}${o.sorted ? ' data-sorted="1"' : ''}>${head}<div class="tt-rows"></div></div>`;
}
function trRow(t, i, o = {}) {
  const liked = U.likedSet.has(t.rel) || Src.liked(t), off = !navigator.onLine && !Off.set.has(t.rel);
  return `<div class="tr trk${P.cur === t.id ? ' playing' : ''}${off ? ' off' : ''}${Hidden.has(t.id) ? ' hid' : ''}" data-t="${t.id}" data-i="${i}" draggable="true">`
    + `<div class="c-num"><span class="n">${o.trackNo ? (t.no || i + 1) : i + 1}</span>${EQB}<button class="c-play" data-act="row-play" tabindex="-1" aria-label="Play ${esc(t.title)}">${ic(P.cur === t.id && isPlaying() ? 'pause' : 'play')}</button></div>`
    + `<div class="c-title">${o.noArt ? '' : `<div class="art">${img(coverUrl(t.rel, 96))}</div>`}<div class="flex1"><div class="t">${esc(t.title)}</div><div class="s">${t.ext && !Src.isLent(t.ext) && featOn('ext_badge') ? '<span class="src-badge">External</span>' : ''}${Hidden.has(t.id) ? '<span class="src-badge">Hidden</span>' : ''}<span class="dl-slot" data-dl="${t.id}">${dlBadge(t.rel)}</span><span class="who">${credits(t)}</span></div></div></div>`
    + (o.noAlbum ? '' : `<div class="c-album"><a class="lnk" data-act="go" data-view="album" data-id="${t.albumId}">${esc(albumOf(t).title)}</a></div>`)
    + `<div class="c-end">${o.by ? o.by(t) : ''}${o.add ? `<button class="row-add" data-act="pl-add-one" data-t="${t.id}" data-tip="Add to this playlist">${ic('add')}</button>` : ''}${Src.on() ? `<span class="get-slot">${t.ext ? srcRowGet(t) : ''}</span>` : ''}<button class="row-like${liked ? ' liked' : ''}" data-act="like" data-t="${t.id}" data-tip="${liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${ic(liked ? 'heart-f' : 'heart')}</button>${o.plays ? `<span class="plays">${U.plays.get(t.rel) ? nf(U.plays.get(t.rel)) : ''}</span>` : ''}<button class="row-more" data-act="row-more" data-tip="More options for ${esc(t.title)}">${ic('more-h')}</button></div></div>`;
}
function srcRowGet(t) {
  if (!Src.canGet(t.ext)) return '';
  if (Src.wasAsked(t.item)) return '<span class="row-get asked" data-tip="Asked for">' + ic('check-c') + '</span>';
  return `<button class="row-get" data-act="src-get" data-t="${t.id}" data-tip="Get it into the library">Get</button>`;
}
function drawRows(tt, indices) {
  const ctx = CTX.get(tt.dataset.ctx), o = TT.get(tt.dataset.ctx) || {}, rows = tt.querySelector('.tt-rows');
  if (!ctx || !rows) return;
  if (rows._dispose) rows._dispose();
  rows.innerHTML = '';
  rows._dispose = chunked(rows, indices.length, k => trRow(L.tracks[ctx.ids[indices[k]]], indices[k], o), 80);
}
function fillTables(root) {
  $$('.tt[data-ctx]', root).forEach(tt => {
    const rows = tt.querySelector('.tt-rows');
    if (!rows || rows.dataset.filled) return;
    rows.dataset.filled = '1';
    const ctx = CTX.get(tt.dataset.ctx), o = TT.get(tt.dataset.ctx) || {};
    if (!ctx) return;
    drawRows(tt, ctx.ids.map((_, i) => i).slice(0, o.limit || ctx.ids.length));
  });
  $$('[data-dlc]', root).forEach(updateDlButton);
}
function filterTable(tt, q) {
  if (!tt) return;
  const ctx = CTX.get(tt.dataset.ctx), nq = norm(q.trim());
  const idx = ctx.ids.map((_, i) => i).filter(i => !nq || L.tracks[ctx.ids[i]].s.includes(nq));
  drawRows(tt, idx);
  if (!idx.length) tt.querySelector('.tt-rows').insertAdjacentHTML('afterbegin', `<p class="list-foot">Nothing matches “${esc(q)}”.</p>`);
}
function playRow(row) {
  const tt = row.closest('[data-ctx]'), ctx = tt && CTX.get(tt.dataset.ctx), id = +row.dataset.t, t = L.tracks[id];
  if (!t) return;
  if (!navigator.onLine && !Off.set.has(t.rel)) { toast("This song isn't downloaded"); return; }
  if (!ctx) { playTrackAlone(id); return; }
  if (ctx.type === 'search') {
    if (P.cur === id && P.ctx && P.ctx.type === 'search-single') { togglePlay(); return; }
    rememberSearch('track', t.rel);
    const isLink = /^\s*(?:src:[^:]+:)?(?:https?:\/\/|[\w-]+\.[a-z]{2,}\/)/i.test(ctx.ref || '');
    if (!isLink) { playSearchTrack(id); return; }
  }
  if (P.cur === id && ctxPlaying(ctx)) { togglePlay(); return; }
  playCtx(ctx, +row.dataset.i);
}
// Selection: click, Ctrl/Cmd+click to toggle, Shift+click for a range — like a file manager.
const SEL = {
  tt: null, set: new Set(), anchor: -1,
  reset() { this.tt = null; this.set.clear(); this.anchor = -1; },
  apply() { $$('.tr.sel').forEach(r => r.classList.remove('sel')); if (this.tt) $$('.tr', this.tt).forEach(r => r.classList.toggle('sel', this.set.has(+r.dataset.i))); },
  ids() { const ctx = this.tt && CTX.get(this.tt.dataset.ctx); return ctx ? [...this.set].sort((a, b) => a - b).map(i => ctx.ids[i]).filter(x => x != null) : []; },
  only(tt, i) { this.reset(); this.tt = tt; this.set.add(i); this.anchor = i; this.apply(); },
};
function rowClick(row, e) {
  const tt = row.closest('.tt'), i = +row.dataset.i;
  if (SEL.tt !== tt) { SEL.reset(); SEL.tt = tt; }
  if (e.shiftKey && SEL.anchor >= 0) {
    const rows = $$('.tr', tt).filter(r => !r.hidden), a = rows.findIndex(r => +r.dataset.i === SEL.anchor), b = rows.indexOf(row);
    if (!(e.ctrlKey || e.metaKey)) SEL.set.clear();
    if (a >= 0) rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(r => SEL.set.add(+r.dataset.i));
  } else if (e.ctrlKey || e.metaKey) { if (SEL.set.has(i)) SEL.set.delete(i); else SEL.set.add(i); SEL.anchor = i; }
  else { SEL.set.clear(); SEL.set.add(i); SEL.anchor = i; }
  SEL.apply();
}
function tableKeys(e) {
  const rows = $$('.tr', SEL.tt).filter(r => !r.hidden);
  if (!rows.length) return;
  const cur = rows.findIndex(r => +r.dataset.i === SEL.anchor);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = clamp(cur + (e.key === 'ArrowDown' ? 1 : -1), 0, rows.length - 1), r = rows[n];
    if (e.shiftKey) SEL.set.add(+r.dataset.i); else SEL.set.clear(), SEL.set.add(+r.dataset.i);
    SEL.anchor = +r.dataset.i; SEL.apply();
    r.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); playRow(rows[cur]); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && (SEL.tt.dataset.pl || SEL.tt.dataset.cpl)) { e.preventDefault(); removeSelected(SEL.tt.dataset.pl, SEL.tt.dataset.cpl); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); rows.forEach(r => SEL.set.add(+r.dataset.i)); SEL.apply(); }
}
function removeSelected(name, cpl) {
  const ids = SEL.ids(); if (!ids.length) return;
  const rels = ids.map(id => L.tracks[id].rel);
  if (cpl) { const undo = Collab.remove(cpl, rels); toast(`Removed ${count(ids.length, 'song')}`, { action: 'Undo', onAction: undo }); return; }
  const undo = removeFromPlaylist(name, rels);
  toast(`Removed ${count(ids.length, 'song')} from ${name}`, { action: 'Undo', onAction: undo });
}

/* ======================================================================
   5. Sidebar (Your Library) & right panel (Now Playing / Queue)
   ====================================================================== */
const SIDE = { f: S.sideFilter || '', q: '', find: false };
const SIDE_MIN_W = 280;   // narrowest expanded library where the header and compact chips still fit on one line
const SORTS = { recent: 'Recents', added: 'Recently added', alpha: 'Alphabetical' };
const liHtml = it => `<div class="li${it.circle ? ' circle' : ''}${it.folder ? ' plf' + (PlFolders.isOpen(it.id) ? ' open' : '') : ''}${it.child ? ' child' : ''}${P.ctx && it.ck === P.ctx.recent ? ' ctx-playing' : ''}" ${openAttrs(it)} draggable="true"${S.sideMin ? ` data-tip="${esc(it.title)}"` : ''}><div class="li-art">${it.cover}</div><div class="li-meta"><div class="li-t">${esc(it.title)}</div><div class="li-s">${it.pinned ? `<span class="pin">${ic('pin')}</span>` : ''}<span class="ell">${esc(it.sub)}</span></div></div>${it.folder ? `<span class="plf-chev" aria-hidden="true">${ic('chevron-right', 'sm')}</span>` : `<span class="spk">${ic('volume', 'sm')}</span>`}</div>`;
const SIDE_TABS = [['playlists', 'Playlists'], ['artists', 'Artists'], ['albums', 'Albums'], ['downloaded', 'Downloads']];
function renderSide() {
  const side = byId('side'), min = S.sideMin;
  side.classList.toggle('grid', S.sideView === 'grid');
  side.classList.toggle('compact', S.sideView === 'compact');
  side.classList.toggle('finding', SIDE.find && !min);
  side.innerHTML = `<div class="side-h">`
      + `<button class="side-title" data-act="side-collapse" data-tip="${min ? 'Expand' : 'Collapse'} Your Library">${ic(min ? 'lib' : 'lib-f')}<span>Your Library</span></button>`
      + `<div class="side-find">${ic('search', 'sm')}<input id="side-q" placeholder="Search in Your Library" value="${esc(SIDE.q)}" autocomplete="off" aria-label="Search in Your Library"><button class="icon-btn" data-act="side-find" data-tip="Close search" aria-label="Close search">${ic('close', 'sm')}</button></div>`
      + `<div class="side-acts">`
      + `<button class="icon-btn" data-act="side-find" data-tip="Search in Your Library" aria-label="Search in Your Library">${ic('search', 'sm')}</button>`
      + `<button class="icon-btn" data-act="side-sort" data-tip="Sort: ${SORTS[S.libSort] || 'Recents'}" aria-label="Sort and view">${ic('sort', 'sm')}</button>`
      + `<button class="icon-btn" data-act="create-menu" data-tip="Create" aria-label="Create">${ic('plus', 'sm')}</button>`
      + `</div></div>`
    + `<nav class="side-tabs" role="tablist" aria-label="Filter Your Library">${SIDE_TABS.map(([k, l]) => `<button class="stab${SIDE.f === k ? ' on' : ''}" role="tab" aria-selected="${SIDE.f === k}" data-act="side-filter" data-f="${k}">${l}</button>`).join('')}<i class="stab-ind"></i></nav>`
    + `<div class="side-list" id="side-list"></div><div class="resizer" data-resize="side"></div>`;
  const input = byId('side-q');
  input.addEventListener('input', debounce(() => { SIDE.q = input.value; drawSideList(); }, 120));
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { SIDE.q = ''; SIDE.find = false; renderSide(); } });
  if (SIDE.find && SIDE.focus) { SIDE.focus = false; input.focus(); }
  fitTabs();
  drawSideList();
}
// Tabs keep one line at any library width by tightening their spacing; the underline slides to the chosen tab.
function fitTabs() {
  const nav = document.querySelector('#side .side-tabs'); if (!nav || !nav.offsetWidth) return;
  for (const f of ['', 'tight', 'tighter']) { nav.className = 'side-tabs ' + f; if (nav.scrollWidth <= nav.clientWidth) break; }
  placeTabInd(nav);
}
function placeTabInd(nav) {
  const ind = nav.querySelector('.stab-ind'), on = nav.querySelector('.stab.on');
  const to = on ? { l: on.offsetLeft, w: on.offsetWidth } : null, from = SIDE.ind;
  const set = r => { ind.style.transform = `translateX(${r.l}px)`; ind.style.width = r.w + 'px'; ind.style.opacity = r.w ? 1 : 0; };
  ind.style.transition = 'none';
  set(from || (to ? { l: to.l + to.w / 2, w: 0 } : { l: 0, w: 0 }));
  void ind.offsetWidth;
  ind.style.transition = '';
  set(to || (from ? { l: from.l + from.w / 2, w: 0 } : { l: 0, w: 0 }));
  SIDE.ind = to;
}
new ResizeObserver(() => fitTabs()).observe(byId('side'));
if (document.fonts) document.fonts.ready.then(fitTabs);
let sideDispose = null;
function drawSideList() {
  const box = byId('side-list'); if (!box) return;
  if (sideDispose) { sideDispose(); sideDispose = null; }
  if (!L.ready) { box.innerHTML = '<div class="li"><div class="li-art sk"></div><div class="li-meta"><div class="sk" style="height:14px;width:60%"></div></div></div>'.repeat(6); return; }
  const items = libWithFolders(libItems(SIDE.f, SIDE.q, S.libSort));
  box.innerHTML = '';
  if (!items.length) { box.innerHTML = `<div class="side-empty"><b>${SIDE.q ? 'No matches' : 'Nothing here yet'}</b><p>${SIDE.q ? 'Try a different search.' : 'Save albums, follow artists and make playlists to fill this up.'}</p></div>`; return; }
  sideDispose = chunkRender(box, box, items.length, i => liHtml(items[i]), 80);
  const hints = [];
  if (!Object.keys(U.playlists).length) hints.push(ghostLi('new-playlist', '', 'plus', 'Create playlist', "It's easy, we'll help you"));
  if (!U.follows.length) hints.push(ghostLi('go', 'data-view="list" data-kind="artists"', 'person-add', 'Follow artists', 'Keep your favourites up top', true));
  if (!SIDE.f && !SIDE.q && !S.sideMin && hints.length) box.insertAdjacentHTML('beforeend', hints.join(''));
  markSideActive();
}
const ghostLi = (act, attrs, icon, t, sub, circle) => `<div class="li ghost${circle ? ' circle' : ''}" data-act="${act}" ${attrs}><div class="li-art">${ic(icon)}</div><div class="li-meta"><div class="li-t">${t}</div><div class="li-s">${sub}</div></div></div>`;
const renderSideSoon = debounce(drawSideList, 60);
function routeKey() {
  const r = V.route; if (!r) return '';
  const p = r.params || {};
  return { album: 'album:' + p.key, artist: 'artist:' + p.key, playlist: 'playlist:' + p.name, cpl: 'cpl:' + p.id, spl: 'spl:' + p.id, mix: 'mix:' + p.id, liked: 'liked', downloads: 'downloads', radio: 'radio', books: 'books', podcasts: 'podcasts', podcast: 'pod:' + p.id }[r.view] || '';
}
function markSideActive() { const k = routeKey(); $$('#side .li').forEach(li => li.classList.toggle('active', !!k && li.dataset.ck === k)); }
function layout() {
  shell.style.setProperty('--side-w', (S.sideMin ? 72 : clamp(S.sideW, SIDE_MIN_W, 480)) + 'px');
  // While in a party its panel gets more room (the listener's own width still wins if it's wider).
  const partyWide = RP.mode === 'party' && window.AX.Party && window.AX.Party.v;
  shell.style.setProperty('--right-w', (partyWide ? Math.max(S.rightW, Math.min(500, Math.round(innerWidth * .34))) : S.rightW) + 'px');
  shell.classList.toggle('side-min', !!S.sideMin);
  shell.classList.toggle('no-right', !RP.mode);
  byId('btn-np').classList.toggle('on', RP.mode === 'np');
  byId('btn-queue').classList.toggle('on', RP.mode === 'queue');
  renderSocialButtons();
}
document.addEventListener('pointerdown', e => {
  const rz = e.target.closest('.resizer'); if (!rz) return;
  e.preventDefault();
  rz.classList.add('drag'); rz.setPointerCapture(e.pointerId);
  const which = rz.dataset.resize, x0 = e.clientX, w0 = which === 'side' ? (S.sideMin ? 72 : clamp(S.sideW, SIDE_MIN_W, 480)) : S.rightW;
  const move = ev => {
    const dx = ev.clientX - x0;
    if (which === 'side') { const w = w0 + dx; if (w < 190) S.sideMin = true; else { S.sideMin = false; S.sideW = clamp(w, SIDE_MIN_W, 480); } }
    else S.rightW = clamp(w0 - dx, 280, 480);
    layout();
  };
  const up = () => { rz.classList.remove('drag'); rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); saveS(); if (which === 'side') renderSide(); };
  rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up);
});

const RP = { mode: S.panel || '' };
function setPanel(mode) { RP.mode = RP.mode === mode ? '' : mode; S.panel = RP.mode; saveS(); layout(); renderPanel(); }
function renderPanel() {
  const rp = byId('rp');
  Social.activityOpen = RP.mode === 'friends';
  if (!RP.mode) { rp.innerHTML = ''; return; }
  if (RP.mode === 'friends') { if (socialOn()) renderFriendsPanel(rp); else setPanel('friends'); }
  else if (RP.mode === 'party') renderPartyPanel(rp);
  else if (RP.mode === 'queue') renderQueuePanel(rp); else renderNP(rp);
}
const ctxLabel = () => {
  const c = P.ctx; if (!c) return 'Now playing';
  return c.recent ? `<a class="lnk" data-act="go-ctx">${esc(c.name)}</a>` : esc(c.name);
};
const qrow = (t, kind, i) => `<div class="qrow${kind === 'now' ? ' now' : ''}" data-q="${kind}" data-qi="${i}" data-t="${t.id}"><div class="qa">${img(coverUrl(t.rel, 96))}</div><div class="flex1"><div class="t">${esc(t.title)}</div><div class="s"><span class="dl-slot" data-dl="${t.id}">${dlBadge(t.rel)}</span><span class="ell">${esc(t.artist)}</span></div></div>${kind === 'user' ? `<button class="qx" data-act="q-remove" data-qi="${i}" data-tip="Remove from queue">${ic('close', 'sm')}</button><span data-drag aria-label="Drag to reorder">${ic('drag', 'sm')}</span>` : ''}</div>`;
function renderNP(rp) {
  const t = curTrack();
  const head = `<div class="rp-h"><b>${ctxLabel()}</b>${t ? `<button class="icon-btn" data-act="more-cur" data-tip="More options">${ic('more-h', 'md')}</button>` : ''}<button class="icon-btn" data-act="close-panel" data-tip="Close">${ic('close', 'md')}</button></div>`;
  if (!t) { rp.innerHTML = head + `<div class="rp-body">${emptyHtml('note', 'Nothing playing', 'Pick something to play and it shows up here.')}</div>`; return; }
  if (t.radio) { renderRadioNP(rp, t, head); return; }
  if (t.pod) { renderPodNP(rp, t, head); return; }
  if (Book.is(t)) { renderBookNP(rp, t, head); return; }
  const al = albumOf(t), ar = artistOf(t), liked = isLiked(t), following = U.follows.includes(ar.key);
  const upId = P.queue.length ? P.queue[0] : ((upcoming(1)[0] || {}).id ?? Autoplay.nextId());
  const up = upId != null ? L.tracks[upId] : null;
  rp.innerHTML = head + `<div class="rp-body">`
    + `<div class="np-art">${img(coverUrl(t.rel))}<button class="expand" data-act="fullscreen" data-tip="Full screen">${ic('expand', 'sm')}</button></div>`
    + `<div class="np-meta"><div class="flex1"><div class="np-t"><a class="lnk" data-act="go" data-view="album" data-id="${al.id}">${esc(t.title)}</a></div><div class="np-a">${credits(t)}</div></div><button class="icon-btn pb-like${liked ? ' liked' : ''}" data-act="like-cur" data-tip="${liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}">${ic(liked ? 'heart-f' : 'heart')}</button></div>`
    + Ratings.html('cur', 'np-stars')
    + (LY.state === 'ok' ? `<div class="np-card"><div class="np-card-h"><span>Lyrics</span><button data-act="lyrics">Show lyrics</button></div><div class="lyr-peek" data-act="lyrics"><div id="np-lyr" style="transition:transform .5s var(--ease)">${LY.lines.map((l, i) => `<div class="ll${LY.synced ? '' : ' on'}" data-ly="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('')}</div></div></div>` : '')
    + `<div class="np-card"><div class="about-img" style="background-image:${esc(cssUrl(coverUrl(ar.cover)))}"><span>About the artist</span></div><div class="about-body"><div class="flexrow"><div class="flex1"><b><a class="lnk" data-act="go" data-view="artist" data-id="${ar.id}">${esc(ar.name)}</a></b><div class="muted" style="font-size:13px;margin-top:4px">${count(ar.trackIds.length, 'song')} • ${count(ar.albumIds.length, 'release')} in your library</div></div><button class="pill-btn${following ? ' on' : ''}" data-act="follow" data-id="${ar.id}" data-follow="${ar.id}">${following ? 'Following' : 'Follow'}</button></div></div></div>`
    + `<div class="np-card"><div class="np-card-h"><span>Credits</span><button data-act="credits">Show all</button></div><div class="credits"><div>${credits(t)}<div class="muted">Performed by</div></div><div><a class="lnk" data-act="go" data-view="album" data-id="${al.id}">${esc(al.title)}</a><div class="muted">${esc(al.type)}${al.comp ? ' • Various artists' : ''}</div></div><div>${esc(fileExt(t.rel))}${Off.set.has(t.rel) ? ' • Downloaded' : ''}<div class="muted">Audio file</div></div></div></div>`
    + (up ? `<div class="np-card"><div class="np-card-h"><span>Next in queue</span><button data-act="toggle-queue">Open queue</button></div><div style="padding:0 8px 8px">${qrow(up, P.queue.length ? 'user' : 'ctx', P.queue.length ? 0 : (upcoming(1)[0] || {}).pos)}</div></div>` : '')
    + '</div>';
  syncLyrics(true);
  Ratings.paint();
}
// A station in Now Playing: what's on (when it says), and about the station.
function renderRadioNP(rp, t, head) {
  const st = t.radio, m = Radio.meta(t);
  const about = [st.genre ? `<div>${esc(st.genre)}<div class="muted">Genre</div></div>` : '', `<div>${st.shared ? 'On this server' : 'Your station'}<div class="muted">Added by ${st.shared ? 'an admin' : 'you'}</div></div>`,
    st.homepage ? `<div><a class="lnk" href="${esc(st.homepage)}" target="_blank" rel="noopener">${esc(st.homepage.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a><div class="muted">Website</div></div>` : ''].join('');
  rp.innerHTML = head + `<div class="rp-body">`
    + `<div class="np-art">${img(coverUrl(t.rel))}<button class="expand" data-act="fullscreen" data-tip="Full screen">${ic('expand', 'sm')}</button></div>`
    + `<div class="np-meta"><div class="flex1"><div class="np-t"><a class="lnk" data-act="go" data-view="radio">${esc(t.song ? m.title : st.name)}</a></div><div class="np-a">${esc(t.song ? m.artist : Radio.LIVE)}</div></div></div>`
    + `<div class="np-card"><div class="np-card-h"><span>About the station</span>${st.editable ? '<button data-act="radio-edit-cur">Edit</button>' : ''}</div><div class="credits"><div><b>${esc(st.name)}</b><div class="muted">${t.song ? 'Playing now' : "This station doesn't say what's on"}</div></div>${about}</div></div>`
    + '</div>';
}
// An episode in Now Playing: the podcast, when it came out, how far the listener is, and the episode's notes.
function renderPodNP(rp, t, head) {
  const al = albumOf(t), st = Pod.state(t);
  rp.innerHTML = head + `<div class="rp-body">`
    + `<div class="np-art">${img(coverUrl(t.rel))}<button class="expand" data-act="fullscreen" data-tip="Full screen">${ic('expand', 'sm')}</button></div>`
    + `<div class="np-meta"><div class="flex1"><div class="np-t"><a class="lnk" data-act="go" data-view="album" data-id="${al.id}">${esc(t.title)}</a></div><div class="np-a">${credits(t)}</div></div></div>`
    + `<div class="np-card"><div class="np-card-h"><span>${esc(Pod.date(t.pod.date) || 'Episode')}</span><button data-act="ep-mark" data-t="${t.id}">${st.done ? 'Mark as not played' : 'Mark as played'}</button></div><div class="book-prog">${st.done || !st.started ? '' : `<div class="book-bar"><i style="width:${Math.round(st.pct * 100)}%"></i></div>`}<span>${esc(Pod.line(t))}</span></div>`
    + `<div class="book-acts"><button class="pill-btn" data-act="book-speed">Speed ${esc(Book.speedLabel())}</button><button class="pill-btn" data-act="sleep-menu">Sleep timer${SL.end || SL.eot || SL.eoc ? ': ' + esc(sleepLabel()) : ''}</button><button class="pill-btn" data-act="go" data-view="album" data-id="${al.id}">All episodes</button></div></div>`
    + (t.pod.notes ? `<div class="np-card"><div class="np-card-h"><span>About this episode</span></div><div class="pod-notes">${esc(t.pod.notes)}</div></div>` : '')
    + '</div>';
}
// A book in Now Playing: its chapters (or its parts), and how far the listener is.
function renderBookNP(rp, t, head) {
  const al = albumOf(t), ar = artistOf(t), st = Book.state(al), ch = Book.chapters(t);
  let list = '';
  if (ch.length) {
    const cur = Book.chapterAt(t, curTime()), dur = audio.duration || P.dur || t.dur || 0;
    list = `<div class="np-card"><div class="np-card-h"><span>Chapters</span><span class="muted" style="font-size:13px;font-weight:400">${ch.length}</span></div><div class="chapters" id="np-chapters">${ch.map((c, i) => {
      const len = (i + 1 < ch.length ? ch[i + 1].start : dur) - c.start;
      return `<button class="chap${i === cur ? ' on' : ''}" data-act="book-ch" data-s="${c.start}"><span class="n">${i + 1}</span><span class="t">${esc(c.title)}</span><span class="d">${len > 0 ? fmt(len) : ''}</span></button>`;
    }).join('')}</div></div>`;
  } else if (al.trackIds.length > 1) {
    list = `<div class="np-card"><div class="np-card-h"><span>Parts</span><span class="muted" style="font-size:13px;font-weight:400">${al.trackIds.length}</span></div><div class="chapters" id="np-chapters">${al.trackIds.map((id, i) => {
      const x = L.tracks[id], e = Book.get(x);
      return `<button class="chap${id === t.id ? ' on' : ''}" data-act="book-part" data-id="${al.id}" data-i="${i}"><span class="n">${i + 1}</span><span class="t">${esc(x.title)}</span><span class="d">${e && e.done ? 'Done' : x.dur ? fmt(x.dur) : ''}</span></button>`;
    }).join('')}</div></div>`;
  }
  rp.innerHTML = head + `<div class="rp-body">`
    + `<div class="np-art">${img(coverUrl(t.rel))}<button class="expand" data-act="fullscreen" data-tip="Full screen">${ic('expand', 'sm')}</button></div>`
    + `<div class="np-meta"><div class="flex1"><div class="np-t"><a class="lnk" data-act="go" data-view="album" data-id="${al.id}">${esc(al.trackIds.length > 1 || !ch.length ? t.title : al.title)}</a></div><div class="np-a"><a class="lnk" data-act="go" data-view="artist" data-id="${ar.id}">${esc(ar.name)}</a></div></div></div>`
    + list
    + `<div class="np-card"><div class="np-card-h"><span>${esc(al.title)}</span></div><div class="book-prog">${st.done ? '' : `<div class="book-bar"><i style="width:${Math.round(st.pct * 100)}%"></i></div>`}<span>${esc(Book.line(al))}</span></div>`
    + `<div class="book-acts"><button class="pill-btn" data-act="book-speed">Speed ${esc(Book.speedLabel())}</button><button class="pill-btn" data-act="sleep-menu">Sleep timer${SL.end || SL.eot || SL.eoc ? ': ' + esc(sleepLabel()) : ''}</button><button class="pill-btn" data-act="go" data-view="books">All books</button></div></div>`
    + '</div>';
  const on = rp.querySelector('.chap.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
// The chapter playing changed, the speed or the chapters arrived: the player bar and the panel follow.
function onBook() {
  const t = curTrack(), book = Book.is(t) && !Remote.on;
  document.body.classList.toggle('book', book);
  $$('[data-speed]').forEach(e => { e.textContent = Book.speedLabel(); });
  const sb = byId('btn-speed'); if (sb) sb.classList.toggle('on', Book.speed() !== 1);
  const cb = byId('btn-chapters'); if (cb) cb.classList.toggle('none', !(book && Book.chapters(t).length));
  if (book && RP.mode === 'np') {
    const box = byId('np-chapters'), cur = Book.chapterAt(t, curTime());
    if (box && Book.chapters(t).length && box.querySelector('.chap[data-act="book-ch"]')) {
      $$('.chap', box).forEach((b, i) => b.classList.toggle('on', i === cur));
    } else renderPanel();
  }
}
function chapterMenu() {
  const t = curTrack(), ch = Book.chapters(t), cur = Book.chapterAt(t, curTime());
  return ch.map((c, i) => ({ label: `${i + 1}. ${c.title}`, icon: i === cur ? 'check' : 'blank', note: fmt(c.start), act: () => seek(c.start) }));
}
function bookMenu(al) {
  if (!al.book) return [];
  const st = Book.state(al);
  return [st.started ? { label: 'Start over', icon: 'history', act: () => Book.mark(al, false) } : null, !st.done ? { label: 'Mark as finished', icon: 'check-c', act: () => Book.mark(al, true) } : null];
}
function renderPartyPanel(rp) {
  if (!rp.querySelector('#party-mount')) rp.innerHTML = `<div class="rp-h"><b>Listening party</b><button class="icon-btn" data-act="close-panel" data-tip="Close">${ic('close', 'md')}</button></div><div class="rp-body"><div id="party-mount" style="padding:4px 16px 16px"></div></div>`;
  if (window.AX.Party) window.AX.Party.render(byId('party-mount'));
}
function renderQueuePanel(rp) {
  const t = curTrack();
  let h = `<div class="rp-h"><b>Queue</b><button class="icon-btn" data-act="go" data-view="recent" data-tip="Recently played">${ic('history', 'md')}</button><button class="icon-btn" data-act="close-panel" data-tip="Close">${ic('close', 'md')}</button></div><div class="rp-body" id="rp-body">`;
  if (!t) { rp.innerHTML = h + emptyHtml('queue', 'Add to your queue', 'Tap "Add to queue" from a song\'s menu, or drag songs here.') + '</div>'; return; }
  h += `<div class="q-sec"><span>Now playing</span>${queueSongs(1).length ? '<button data-act="queue-save">Save as playlist</button>' : ''}</div>${qrow(t, 'now', 0)}`;
  if (P.queue.length) h += `<div class="q-sec"><span>Next in queue</span><button data-act="q-clear">Clear queue</button></div><div id="q-user">${P.queue.map((id, i) => qrow(L.tracks[id], 'user', i)).join('')}</div>`;
  else if (QueueHistory && QueueHistory.stack.length) h += `<div class="q-sec"><span>Queue history</span><button data-act="queue-restore">Restore previous (${QueueHistory.stack[0].queue.length})</button></div>`;
  const up = upcoming(80);
  const autoUp = !up.length ? Autoplay.upcoming(40) : null;
  if (up.length) h += `<div class="q-sec"><span>Next from: ${esc(P.ctx.name)}</span></div>${up.map(u => qrow(L.tracks[u.id], 'ctx', u.pos)).join('')}`;
  else if (autoUp && autoUp.ids.length) h += `<div class="q-sec"><span>Autoplay · ${esc(autoUp.label)}</span></div>${autoUp.ids.map((id, i) => qrow(L.tracks[id], 'auto', i)).join('')}`;
  else if (S.autoplay && Autoplay.busy) h += `<p class="list-foot">${ic('radio', 'sm')} Finding similar songs…</p>`;
  else if (S.autoplay) h += `<p class="list-foot">${ic('radio', 'sm')} Autoplay keeps similar music going after this.</p>`;
  rp.innerHTML = h + '</div>';
  const userList = byId('q-user');
  if (userList) dragSort(userList, '.qrow', '.rp-body', queueMove);
}

/* ======================================================================
   6. Player bar, fullscreen & miniplayer
   ====================================================================== */
const pb = { img: byId('pb-img'), t: byId('pb-t'), a: byId('pb-a'), range: byId('pb-range'), cur: byId('pb-cur'), dur: byId('pb-dur'), vol: byId('vol'), mute: byId('btn-mute') };
let lastSec = -1, scrubbing = false, lyrTouched = 0;
function onTrack(t) {
  byId('bar').classList.toggle('idle', !t);
  if (!t) { pb.img.src = window.AX.PH; pb.t.textContent = ''; pb.a.innerHTML = ''; renderPanel(); return; }
  pb.img.src = coverUrl(t.rel);
  document.body.classList.toggle('live', !!t.radio);
  document.body.classList.toggle('pod', !!t.pod);
  pb.t.textContent = t.title; pb.t.dataset.id = t.albumId;
  pb.a.innerHTML = credits(t); pb.a.classList.remove('remote');
  if (S.dynColor) dominant(coverUrl(t.rel)).then(c => { if (c && curTrack() === t) { document.documentElement.style.setProperty('--lc', tone(c, .4, .45, .75)); if (V.route && V.route.view === 'lyrics') view.style.setProperty('--lc', tone(c, .4, .45, .75)); } });
  renderPanel(); renderFs(); renderPip(); notify(t); paintEps();
}
function onPlayState(playing) {
  $$('.hover-play[data-hp]').forEach(b => { const on = playing && P.ctx && b.dataset.hp === P.ctx.recent; b.innerHTML = playIcon(on); b.setAttribute('aria-label', on ? 'Pause' : 'Play'); });
  $$('.tr.playing .c-play').forEach(b => { b.innerHTML = playIcon(playing); });
  $$('.tr:not(.playing) .c-play').forEach(b => { if (b.querySelector('use').getAttribute('href') !== '#i-play') b.innerHTML = ic('play'); });
  byId('pb-play').dataset.tip = playing ? 'Pause' : 'Play';
  renderPip(); paintEps();
}
function onProgress(force) {
  const lt = curTrack();
  if (lt && lt.radio && !Remote.on) {
    [pb.range, byId('fs-range')].forEach(r => { r.value = 0; r.style.setProperty('--pct', '0%'); r.parentElement.style.setProperty('--pct', '0%'); });
    pb.cur.textContent = byId('fs-cur').textContent = fmt(audio.currentTime || 0);
    pb.dur.textContent = byId('fs-dur').textContent = 'Live';
    return;
  }
  const dur = (P.pending ? P.dur : audio.duration) || P.dur || 0, cur = P.pending ? P.pending.t : audio.currentTime || 0, f = dur ? clamp(cur / dur, 0, 1) : 0;
  if (!scrubbing) [pb.range, byId('fs-range')].forEach(r => { r.value = Math.round(f * 1000); r.style.setProperty('--pct', f * 100 + '%'); r.parentElement.style.setProperty('--pct', f * 100 + '%'); });
  const sec = Math.floor(cur);
  if (sec !== lastSec || force) {
    lastSec = sec;
    if (!scrubbing) { pb.cur.textContent = byId('fs-cur').textContent = fmt(cur); }
    pb.dur.textContent = byId('fs-dur').textContent = fmt(dur);
    if (PIP.win) { const r = PIP.win.document.getElementById('pip-prog'); if (r) r.style.width = f * 100 + '%'; }
  }
}
function bindRange(r) {
  r.addEventListener('input', () => {
    scrubbing = true;
    const dur = (P.pending ? P.dur : audio.duration) || 0, v = r.value / 1000;
    r.style.setProperty('--pct', v * 100 + '%'); r.parentElement.style.setProperty('--pct', v * 100 + '%');
    pb.cur.textContent = byId('fs-cur').textContent = fmt(v * dur);
  });
  r.addEventListener('change', () => { const dur = (P.pending ? P.dur : audio.duration) || 0; seek(r.value / 1000 * dur); scrubbing = false; onProgress(true); });
}
bindRange(pb.range); bindRange(byId('fs-range'));
WV.attach(byId('pb-seek'), byId('fs-seek'));
// The player bar and the full-screen view each have a volume rocker; both mirror S.volume.
const vols = [[pb.vol, pb.mute, byId('vol-wrap')], [byId('fs-vol'), byId('fs-mute'), byId('fs-vol-wrap')]];
function onVolume() {
  const v = volNow(), muted = mutedNow();
  vols.forEach(([r, m]) => {
    r.value = Math.round(v * 100); r.style.setProperty('--pct', v * 100 + '%');
    setUse(m, v === 0 ? 'vol-0' : v < .34 ? 'vol-1' : v < .67 ? 'vol-2' : 'volume');
    m.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
  });
  pb.mute.dataset.tip = muted ? 'Unmute' : 'Mute';
  byId('fs-vol-pct').textContent = Math.round(v * 100);
}
const nudgeVolume = d => setVolume(volNow() + d);
vols.forEach(([r, , wrap]) => {
  r.addEventListener('input', () => setVolume(r.value / 100));
  wrap.addEventListener('wheel', e => { e.preventDefault(); nudgeVolume(e.deltaY < 0 ? .05 : -.05); }, { passive: false });
});
// How to add the player to the Home Screen on an iPad (from the top bar, Settings, or once by itself).
function iosGuideDlg() {
  iosGuideSeen();
  return modal({ title: `Add ${SITE.site_title || 'Axdio'} to your Home Screen`, body: iosGuideHtml(), ok: 'Got it', cancel: null });
}
// "Install app" in the top bar, while there's an app for this computer.
function onAppOffer() {
  const o = appOffer(), b = byId('btn-install');
  b.hidden = !o;
  if (o) b.dataset.tip = o.kind === 'ios' ? 'Add to Home Screen' : o.name + (o.version ? ` ${o.version}` : '');
  if (o && o.kind === 'ios' && iosGuideDue()) setTimeout(() => { if (iosGuideDue() && !document.querySelector('.modal-wrap')) iosGuideDlg(); }, 2500);
  if (V.route && V.route.view === 'settings') render(view.scrollTop);
}
// Showing (and controlling) what another device plays, or (name null) not anymore.
function onRemote(name) {
  document.body.classList.toggle('remote', !!name);
  byId('remote-strip').innerHTML = name ? `${ic('devices', 'sm')}Playing on ${esc(name)}` : '';
  const t = curTrack();
  if (name) { pb.a.textContent = `Playing on ${name}`; pb.a.classList.add('remote'); }
  else if (t) { pb.a.innerHTML = credits(t); pb.a.classList.remove('remote'); }
  renderPip();
}
const devIcon = d => (d && /^(desktop|windows)$/.test(d.kind)) || (d && !d.kind && /desktop|pc|mac|win|linux/i.test(d.name)) ? 'pc' : 'phone';
function onQueue() { if (RP.mode) renderPanel(); }
function onLyrics() {
  if (V.route && V.route.view === 'lyrics') VIEWS.lyrics(view);
  if (RP.mode === 'np') renderPanel();
  renderFsLyrics();
}
function onLyricLine(i, force) {
  [byId('lyr-view'), byId('np-lyr'), byId('fs-lines')].forEach(box => {
    if (!box) return;
    $$('.ll', box).forEach((n, k) => { n.classList.toggle('on', k === i); n.classList.toggle('past', k < i); });
  });
  const lv = byId('lyr-view');
  if (lv && i >= 0 && now() - lyrTouched > 3500) { const line = lv.querySelector(`[data-ly="${i}"]`); if (line) view.scrollTo({ top: line.offsetTop - view.clientHeight * .35, behavior: force ? 'auto' : smooth() }); }
  const np = byId('np-lyr');
  if (np) { const pl = i >= 0 ? np.querySelector(`[data-ly="${i}"]`) : null; np.style.transform = `translateY(${pl ? -Math.max(0, pl.offsetTop - 60) : 0}px)`; }
  const fl = byId('fs-lines');
  if (fl && FS.lyr) { const pl = i >= 0 ? fl.querySelector(`[data-ly="${i}"]`) : null; fl.style.transform = `translateY(${pl ? -(pl.offsetTop - fl.parentElement.clientHeight * .35) : 0}px)`; }
}
view.addEventListener('wheel', () => { lyrTouched = now(); }, { passive: true });
function notify(t) {
  if (!S.notify || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(t.title, { body: `${t.artist} — ${albumOf(t).title}`, icon: coverUrl(t.rel), tag: 'axdio-now', silent: true }); } catch (e) { /* not allowed here */ }
}

// The overlay (FS.open) opens and closes at once, but the browser's full-screen mode follows asynchronously.
// FS.req is set while we are entering or leaving browser full screen, so a late `fullscreenchange` from an
// earlier exit can't close the view that was just opened (that made the button need several clicks).
const FS = { open: false, lyr: false, scene: null, idle: 0, clock: 0, lock: null, req: null };
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
// Runs `step` now if nothing is in flight (inside the click, as Safari requires), otherwise after the running one.
function fsQueue(step) {
  const run = () => { try { return Promise.race([step(), new Promise(r => setTimeout(r, 2500))]); } catch (e) { return Promise.reject(e); } };
  const req = FS.req = (FS.req ? FS.req.then(run) : run()).catch(() => {}).finally(() => { if (FS.req === req) FS.req = null; });
}
function fsEnter() {
  const de = document.documentElement, go = de.requestFullscreen || de.webkitRequestFullscreen;
  if (go && (!fsEl() || FS.req)) fsQueue(() => (FS.open && !fsEl() ? go.call(de, { navigationUI: 'hide' }) : null));
}
function fsLeave() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (exit && (fsEl() || FS.req)) fsQueue(() => (!FS.open && fsEl() ? exit.call(document) : null));
}
function openFs() {
  if (!curTrack()) { toast('Play something first'); return; }
  if (FS.open) { fsEnter(); return; }
  FS.open = true; fsEnter();   // ask first, while the click still counts as a user gesture
  byId('fs').classList.add('open'); byId('fs').setAttribute('aria-hidden', 'false'); renderFs(); onVolume();
  FS.letGo = holdFocus(byId('fs'), { focus: false }); byId('fs').focus({ preventScroll: true });
  fsViz(); fsWake(); fsTick(); clearInterval(FS.clock); FS.clock = setInterval(fsTick, 1000);
}
function closeFs() {
  if (!FS.open) return;
  FS.open = false; byId('fs').classList.remove('open', 'idle'); byId('fs').setAttribute('aria-hidden', 'true');
  if (FS.letGo) { FS.letGo(); FS.letGo = null; }
  fsLeave();
  if (FS.scene) FS.scene.stop();
  clearInterval(FS.clock); clearTimeout(FS.idle);
  if (FS.lock) { FS.lock.release().catch(() => {}); FS.lock = null; }
}
// Leaving browser full screen another way (Esc, F11, the browser's own button) closes the view too.
function onFsChange() { if (!fsEl() && FS.open && !FS.req) closeFs(); }
// Visuals painted from the cover and driven by the music (web/app/immersive.js).
function fsViz() {
  const Vis = window.AX.Vis, fs = byId('fs');
  if (!Vis) return;
  if (!FS.scene) FS.scene = Vis.mount(byId('fs-viz'), { art: byId('fs-art'), len: .3 });
  const on = Vis.on && FS.open;
  fs.classList.toggle('viz', on); byId('fs-viz-btn').classList.toggle('on', Vis.on);
  if (on) { const t = curTrack(); FS.scene.setTrack(t ? coverUrl(t.rel) : ''); FS.scene.start(); } else FS.scene.stop();
  fsWake();
}
// Ambient mode: when the mouse rests, the controls and cursor fade away and a clock takes their place, like a TV screensaver.
function fsWake() {
  const fs = byId('fs');
  fs.classList.remove('idle'); clearTimeout(FS.idle);
  if (FS.open) FS.idle = setTimeout(() => { if (FS.open && isPlaying() && !fs.querySelector('.fs-bottom:hover, .fs-top:hover')) fs.classList.add('idle'); else fsWake(); }, 3500);
  if (FS.open && !FS.lock && navigator.wakeLock && isPlaying()) navigator.wakeLock.request('screen').then(l => { if (FS.open) FS.lock = l; else l.release(); }).catch(() => {});
}
function fsTick() {
  const box = byId('fs-clock');
  box.firstElementChild.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const nid = P.queue.length ? P.queue[0] : (upcoming(1)[0] || {}).id, n = nid != null ? L.tracks[nid] : null;
  box.lastElementChild.textContent = n ? `Up next · ${n.title} · ${n.artist}` : '';
}
['mousemove', 'mousedown', 'wheel', 'keydown', 'touchstart'].forEach(ev => byId('fs').addEventListener(ev, () => { if (FS.open) fsWake(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (FS.open && !document.hidden) { FS.lock = null; fsWake(); } });
document.addEventListener('fullscreenchange', onFsChange);
document.addEventListener('webkitfullscreenchange', onFsChange);
function renderFs() {
  if (!FS.open) return;
  const t = curTrack(); if (!t) return;
  byId('fs-bg').style.backgroundImage = cssUrl(coverUrl(t.rel));
  byId('fs-art').src = coverUrl(t.rel);
  byId('fs-title').textContent = t.title;
  byId('fs-artist').textContent = t.artist;
  byId('fs-ctx').textContent = P.ctx ? P.ctx.name : albumOf(t).title;
  if (FS.scene && FS.scene.running) FS.scene.setTrack(coverUrl(t.rel));
  fsTick();
  renderFsLyrics();
}
function renderFsLyrics() {
  const box = byId('fs-lyrics');
  byId('fs').classList.toggle('lyr', FS.lyr);
  byId('fs-lyr-btn').classList.toggle('on', FS.lyr);
  box.hidden = !FS.lyr;
  if (!FS.lyr || !FS.open) return;
  byId('fs-lines').innerHTML = LY.state === 'ok' ? LY.lines.map((l, i) => `<div class="ll${LY.synced ? '' : ' on'}" data-ly="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('') : `<div class="ll on">${esc(lyMsg())}</div>`;
  syncLyrics(true);
}

// Miniplayer in its own always-on-top window (Document Picture-in-Picture, Chrome/Edge 116+).
const PIP = { win: null };
const PIP_CSS = `body{margin:0;background:#121212;color:#fff;font:14px 'Plus Jakarta Sans',system-ui,sans-serif;overflow:hidden;user-select:none}
.pip{position:fixed;inset:0;display:flex;flex-direction:column}.pip-art{flex:1;min-height:0;background:#282828 center/cover no-repeat;position:relative}
.pip-art::after{content:'';position:absolute;inset:0;background:linear-gradient(transparent 45%,rgba(0,0,0,.85))}
.pip-meta{position:absolute;left:14px;right:14px;bottom:62px;z-index:1}.pip-t{font-weight:800;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pip-a{color:#ddd;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}.pip-bar{height:3px;background:rgba(255,255,255,.25);position:absolute;left:0;right:0;bottom:52px;z-index:1}
.pip-bar i{display:block;height:100%;background:#fff;width:0}.pip-ctl{height:52px;display:flex;align-items:center;justify-content:center;gap:18px;background:#181818}
.pip-ctl button{background:none;border:0;color:#fff;cursor:pointer;display:grid;place-items:center;width:36px;height:36px;border-radius:50%}
.pip-ctl button.play{background:#fff;color:#000}.pip-ctl button.liked{color:var(--acc,#1ed760)}.i{width:22px;height:22px;fill:currentColor}`;
async function togglePip() {
  if (DESKTOP && DESKTOP.mini) { DESKTOP.mini(); return; }
  if (PIP.win) { PIP.win.close(); PIP.win = null; return; }
  if (!('documentPictureInPicture' in window)) { toast("Your browser doesn't support the miniplayer yet — try Chrome or Edge"); return; }
  try {
    const w = await window.documentPictureInPicture.requestWindow({ width: 320, height: 380 });
    PIP.win = w;
    const st = w.document.createElement('style'); st.textContent = PIP_CSS; w.document.head.appendChild(st);
    const fonts = document.querySelector('link[href*="/web/fonts/"]'); if (fonts) { const l = fonts.cloneNode(); l.href = fonts.href; w.document.head.appendChild(l); }
    w.document.body.innerHTML = byId('ax-icons').outerHTML + `<div class="pip"><div class="pip-art" id="pip-art"></div><div class="pip-meta"><div class="pip-t" id="pip-t"></div><div class="pip-a" id="pip-a"></div></div><div class="pip-bar"><i id="pip-prog"></i></div><div class="pip-ctl"><button data-p="like" id="pip-like">${ic('heart', 'md')}</button><button data-p="prev">${ic('prev')}</button><button data-p="toggle" class="play" id="pip-pp">${ic('play')}</button><button data-p="next">${ic('next')}</button><button data-p="back" title="Back to the tab">${ic('external', 'md')}</button></div></div>`;
    w.document.body.style.setProperty('--acc', getComputedStyle(document.documentElement).getPropertyValue('--accent'));
    w.document.addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      ({ like: () => toggleLike(curTrack()), prev, toggle: togglePlay, next: () => next(), back: () => w.close() })[b.dataset.p]();
      renderPip();
    });
    w.addEventListener('pagehide', () => { PIP.win = null; byId('btn-pip').classList.remove('on'); });
    byId('btn-pip').classList.add('on');
    renderPip();
  } catch (e) { toast("Couldn't open the miniplayer"); }
}
function renderPip() {
  if (!PIP.win) return;
  const d = PIP.win.document, t = curTrack();
  d.getElementById('pip-art').style.backgroundImage = t ? cssUrl(location.origin + coverUrl(t.rel)) : '';
  d.getElementById('pip-t').textContent = t ? t.title : 'Nothing playing';
  d.getElementById('pip-a').textContent = t ? t.artist : '';
  setUse(d.getElementById('pip-pp'), isPlaying() ? 'pause' : 'play');
  const lk = d.getElementById('pip-like'), on = isLiked(t);
  lk.classList.toggle('liked', on); setUse(lk, on ? 'heart-f' : 'heart');
}

/* ======================================================================
   7. Menus, dialogs, toasts, tooltips, drag & drop
   ====================================================================== */
let MENUS = [], menuBack = null, kbUsed = false;
document.addEventListener('keydown', () => { kbUsed = true; }, true);
document.addEventListener('pointerdown', () => { kbUsed = false; }, true);
// Closing a menu puts keyboard focus back on what opened it (unless something else took it meanwhile).
function closeMenus(depth = 0) {
  const had = MENUS.length > depth;
  MENUS.splice(depth).forEach(m => m.remove());
  if (!had) return;
  const a = document.activeElement, lost = !a || a === document.body || !a.isConnected;
  if (depth > 0 && lost && MENUS[depth - 1]) { const b = MENUS[depth - 1].querySelector('.cm-i.hl') || MENUS[depth - 1]; b.focus({ preventScroll: true }); }
  else if (depth === 0 && lost && menuBack && menuBack.isConnected) menuBack.focus({ preventScroll: true });
  if (depth === 0) menuBack = null;
}
function openMenu(x, y, items, depth = 0, anchor = null) {
  if (depth === 0 && !MENUS.length) menuBack = document.activeElement;
  closeMenus(depth);
  items = items.filter(it => it && !(it.feat && !feat(it.feat)));
  const m = document.createElement('div');
  m.className = 'cm'; m.setAttribute('role', 'menu');
  m.innerHTML = items.map((it, k) => it.sep ? '<div class="cm-sep"></div>'
    : it.find ? `<label class="cm-find">${ic('search')}<input placeholder="${esc(it.find)}" autocomplete="off"></label>`
    : it.head ? `<div class="cm-i" style="pointer-events:none;color:var(--text-2);font-size:12px;font-weight:700">${esc(it.head)}</div>`
    : `<button class="cm-i${it.on ? ' on' : ''}${it.danger ? ' danger' : ''}" data-k="${k}" role="menuitem"${it.disabled ? ' disabled' : ''}>${it.icon ? ic(it.icon) : ''}<span class="ell">${esc(it.label)}</span>${it.sub ? `<span class="sub-arrow">${ic('fwd')}</span>` : it.note ? `<span class="note">${esc(it.note)}</span>` : ''}</button>`).join('');
  document.body.appendChild(m);
  MENUS[depth] = m;
  const w = m.offsetWidth, h = m.offsetHeight;
  let left = x, top = y;
  if (anchor) { left = anchor.right - 4; top = anchor.top - 4; if (left + w > innerWidth - 8) left = anchor.left - w + 4; }
  else if (left + w > innerWidth - 8) left = innerWidth - w - 8;
  if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
  m.style.left = Math.max(8, left) + 'px'; m.style.top = top + 'px';
  let subT = 0;
  const openSub = btn => { const it = items[+btn.dataset.k]; if (it && it.sub) openMenu(0, 0, typeof it.sub === 'function' ? it.sub() : it.sub, depth + 1, btn.getBoundingClientRect()); };
  m.addEventListener('mouseover', e => {
    const b = e.target.closest('.cm-i[data-k]'); if (!b) return;
    $$('.cm-i.hl', m).forEach(x => x.classList.remove('hl')); b.classList.add('hl');
    clearTimeout(subT);
    subT = setTimeout(() => { if (items[+b.dataset.k].sub) openSub(b); else closeMenus(depth + 1); }, 160);
  });
  m.addEventListener('click', e => {
    const b = e.target.closest('.cm-i[data-k]'); if (!b) return;
    const it = items[+b.dataset.k];
    if (it.sub) { openSub(b); return; }
    closeMenus();
    if (it.act) it.act();
  });
  m.tabIndex = -1;
  const find = m.querySelector('.cm-find input');
  // Opened from the keyboard (Enter on a button, the menu key, a submenu by arrow): start on the first item.
  if (!find && kbUsed) { const f = m.querySelector('.cm-i[data-k]:not([disabled])'); if (f) { f.classList.add('hl'); f.focus({ preventScroll: true }); } }
  if (find) {
    find.focus();
    find.addEventListener('input', () => { const q = norm(find.value); $$('.cm-i[data-k]', m).forEach(b => { const it = items[+b.dataset.k]; if (it.filterable) b.hidden = !!q && !norm(it.label).includes(q); }); });
  }
  return m;
}
function menuAt(el, items) { const r = el.getBoundingClientRect(); openMenu(r.left, r.bottom + 6, items); }
function menuKeys(e) {
  const m = MENUS[MENUS.length - 1]; if (!m) return false;
  const btns = $$('.cm-i[data-k]:not([disabled])', m).filter(b => !b.hidden), cur = btns.findIndex(b => b.classList.contains('hl'));
  if (e.key === 'Escape') { e.preventDefault(); closeMenus(MENUS.length - 1); return true; }
  if (e.key === 'Tab') { closeMenus(); return false; }   // focus goes back to the opener, then Tab moves on from there
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = btns[(cur + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]; btns.forEach(b => b.classList.remove('hl')); if (n) { n.classList.add('hl'); n.focus(); } return true; }
  if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); btns[cur].click(); return true; }
  if (e.key === 'ArrowRight' && cur >= 0) { e.preventDefault(); btns[cur].dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; }
  if (e.key === 'ArrowLeft' && MENUS.length > 1) { e.preventDefault(); closeMenus(MENUS.length - 1); return true; }
  return false;
}
document.addEventListener('mousedown', e => { if (MENUS.length && !e.target.closest('.cm')) closeMenus(); }, true);
window.addEventListener('blur', () => closeMenus());
window.addEventListener('resize', () => closeMenus());

// Rate: 5 stars down to 1, and taking the rating off. The songs' own rating is ticked when they all share one.
function ratingSub(ids) {
  const ns = uniq(ids.filter(id => Ratings.ok(L.tracks[id])).map(id => Ratings.get(id))), cur = ns.length === 1 ? ns[0] : -1;
  const rate = n => { const k = Ratings.set(ids, n); if (k) toast(n ? `Rated ${ids.length > 1 ? count(k, 'song') + ' ' : ''}${Ratings.label(n).toLowerCase()}` : 'Rating removed'); };
  return [5, 4, 3, 2, 1].map(n => ({ label: Ratings.label(n), icon: cur === n ? 'check' : 'blank', on: cur === n, act: () => rate(n) }))
    .concat(ns.some(n => n) ? [{ sep: true }, { label: 'Remove rating', icon: 'close', act: () => rate(0) }] : []);
}
function playlistSub(ids, suggested) {
  const names = Object.keys(U.playlists), collabs = Collab.list;
  const has = n => { const s = new Set(U.playlists[n]); return ids.every(id => s.has(L.tracks[id].rel)); };
  const hasC = p => { const s = new Set(Collab.rels(p.id)); return ids.every(id => s.has(L.tracks[id].rel)); };
  return [
    names.length + collabs.length > 6 ? { find: 'Find a playlist' } : null,
    { label: 'New playlist', icon: 'plus', act: () => createPlaylistDlg(ids, suggested) },
    names.length || collabs.length ? { sep: true } : null,
    ...names.map(n => ({ label: n, icon: has(n) ? 'check' : 'blank', on: has(n), filterable: true, act: () => { if (has(n)) toast(`Already in ${n}`); else { addToPlaylist(n, ids); toast(`Added to ${n}`); } } })),
    ...collabs.map(p => ({ label: p.name, icon: hasC(p) ? 'check' : 'people', on: hasC(p), filterable: true, act: () => { if (hasC(p)) toast(`Already in ${p.name}`); else { Collab.add(p.id, ids); toast(`Added to ${p.name}`); } } })),
  ];
}
// Playlist folders: put a playlist in a folder (or take it out), make, rename and delete folders.
function folderItem(ck) {
  const cur = PlFolders.of(ck), list = PlFolders.list().slice().sort((a, b) => collator.compare(a.name, b.name));
  return { label: 'Move to folder', icon: 'folder', sub: () => [
    list.length > 6 ? { find: 'Find a folder' } : null,
    { label: 'New folder', icon: 'plus', act: () => createFolderDlg([ck]) },
    cur ? { label: 'Remove from folder', icon: 'close', act: () => { PlFolders.move(ck, null); toast(`Removed from ${cur.name}`); } } : null,
    list.length ? { sep: true } : null,
    ...list.map(f => ({ label: f.name, icon: cur && cur.id === f.id ? 'check' : 'folder', on: !!cur && cur.id === f.id, filterable: true, act: () => { if (cur && cur.id === f.id) return; PlFolders.move(ck, f.id); toast(`Moved to ${f.name}`); } }))] };
}
async function createFolderDlg(cks = []) {
  const name = await promptDlg({ title: 'Create folder', value: 'New Folder', ok: 'Create' });
  if (!name) return;
  const r = PlFolders.create(name, cks);
  toast(r.error || (cks.length ? `Moved to ${name.trim()}` : `Created ${name.trim()}`));
}
async function renameFolderDlg(f) {
  const name = await promptDlg({ title: 'Rename folder', value: f.name, ok: 'Save' });
  if (name == null) return;
  const err = PlFolders.rename(f.id, name); if (err) toast(err);
}
async function deleteFolderDlg(f) {
  const n = PlFolders.members(f).length;
  if (!(await confirmDlg({ title: 'Delete folder?', text: n ? `${f.name} will be deleted on all your devices. Its ${count(n, 'playlist')} go back to Your Library.` : `${f.name} will be deleted on all your devices.`, ok: 'Delete', danger: true }))) return;
  PlFolders.remove(f.id); toast(`Deleted ${f.name}`);
}
// Export a list of songs as a playlist file other apps (and Axdio's import) read.
const exportItem = (ids, name) => (PlIO.rows(ids).length ? { label: 'Export playlist', icon: 'share', sub: () => [
  { label: 'M3U8 file', note: 'Music players', act: () => PlIO.m3u(name, ids) }, { label: 'CSV file', note: 'Spreadsheets', act: () => PlIO.csv(name, ids) }] } : null);
function dlItem(ids, name) {
  const s = Off.summary(ids), done = s.total && s.done === s.total;
  return { feat: 'offline', label: done ? 'Remove download' : s.busy ? 'Cancel download' : 'Download', icon: done ? 'dl-f' : 'dl', on: done, act: () => toggleCtxDownload(makeCtx('list', 'dl:' + name, name, ids)) };
}
function trackMenu(ids, o = {}) {
  ids = ids.filter(id => L.tracks[id]);
  if (!ids.length) return [];
  if (ids.length === 1 && L.tracks[ids[0]].radio) return radioMenu(L.tracks[ids[0]].radio.id);
  if (ids.length === 1 && L.tracks[ids[0]].pod) return episodeMenu(L.tracks[ids[0]], o);
  ids = ids.filter(id => !L.tracks[id].radio && !L.tracks[id].pod);
  if (!ids.length) return [];
  if (ids.some(id => L.tracks[id].ext)) return srcTrackMenu(ids, o);
  const t = ids.length === 1 ? L.tracks[ids[0]] : null;
  const allLiked = ids.every(id => U.likedSet.has(L.tracks[id].rel)), allHidden = ids.every(id => Hidden.has(id));
  const arts = t ? creditParts(t).filter(p => p.artist).map(p => p.artist) : [];
  return [
    ids.length > 1 ? { head: count(ids.length, 'song') + ' selected' } : null,
    { label: 'Add to playlist', icon: 'pl-add', sub: () => playlistSub(ids) },
    o.plName ? { label: 'Remove from this playlist', icon: 'minus-c', act: () => { const undo = removeFromPlaylist(o.plName, ids.map(id => L.tracks[id].rel)); toast(`Removed from ${o.plName}`, { action: 'Undo', onAction: undo }); } } : null,
    o.cplId ? { label: 'Remove from this playlist', icon: 'minus-c', act: () => { const undo = Collab.remove(o.cplId, ids.map(id => L.tracks[id].rel)); toast('Removed', { action: 'Undo', onAction: undo }); } } : null,
    o.queueIndex != null ? { label: 'Remove from queue', icon: 'minus-c', act: () => queueRemove(o.queueIndex) } : null,
    { label: allLiked ? 'Remove from your Liked Songs' : 'Save to your Liked Songs', icon: allLiked ? 'heart-f' : 'heart', on: allLiked, act: () => t ? toggleLike(t) : setLikedMany(ids, !allLiked) },
    ids.some(id => Ratings.ok(L.tracks[id])) ? { label: 'Rate', icon: 'star', sub: () => ratingSub(ids) } : null,
    { label: 'Add to queue', icon: 'queue', act: () => addToQueue(ids) },
    { label: 'Play next', icon: 'next', act: () => addToQueue(ids, true) },
    dlItem(ids, t ? t.title : count(ids.length, 'song')),
    { label: allHidden ? (t ? 'Unhide song' : 'Unhide these songs') : (t ? 'Hide song' : 'Hide these songs'), icon: 'block', act: () => Hidden.toggle(ids, !allHidden) },
    { sep: true },
    t && !t.radio && !t.pod && !t.book ? { label: 'Start song radio', icon: 'radio', act: () => window.AX.SongRadio.start(t.id) } : null,
    t ? { label: 'Go to song radio', icon: 'radio', act: () => go('mix', { id: 'radio:' + t.rel }) } : null,
    t && arts.length > 1 ? { label: 'Go to artist', icon: 'person', sub: arts.map(a => ({ label: a.name, icon: 'person', act: () => goArtist(a.id) })) } : null,
    t && arts.length <= 1 ? { label: 'Go to artist', icon: 'person', act: () => goArtist((arts[0] || artistOf(t)).id) } : null,
    t ? { label: 'Go to album', icon: 'album', act: () => goAlbum(t.albumId) } : null,
    t ? { label: 'Show credits', icon: 'note', act: () => creditsDialog(t) } : null,
    TagEdit.ok(ids) ? { label: ids.length > 1 ? 'Edit details of these songs' : 'Edit details', icon: 'edit', act: () => tagEditDialog(ids) } : null,
    t && LyrSync.ok(t) ? { label: 'Sync lyrics', icon: 'mic', act: () => lyricSyncDialog(t) } : null,
    t ? { feat: 'sharing', label: 'Copy song link', icon: 'copy', act: () => share(t.title, `${t.title} by ${t.artist}`, trackLink(t)) } : null,
    t && chatOn() ? { label: 'Send to a friend', icon: 'send', act: () => sendToDialog(attachTrack(t)) } : null,
    t && !t.book && window.AX.Party && window.AX.Party.canChat() ? { label: 'Send to the party chat', icon: 'chat', act: () => window.AX.Party.shareSong(t) } : null,
    ...pluginActions(ids),
  ];
}
// Songs from a source (not in the library yet): queue them, get them, or go to where they're from.
function srcTrackMenu(ids, o) {
  const t = ids.length === 1 ? L.tracks[ids[0]] : null;
  return [
    ids.length > 1 ? { head: count(ids.length, 'song') + ' selected' } : null,
    o.queueIndex != null ? { label: 'Remove from queue', icon: 'minus-c', act: () => queueRemove(o.queueIndex) } : null,
    { label: 'Add to queue', icon: 'queue', act: () => addToQueue(ids) },
    { label: 'Play next', icon: 'next', act: () => addToQueue(ids, true) },
    t && t.ext && Src.canGet(t.ext) && !Src.wasAsked(t.item) ? { label: 'Get it into the library', icon: 'dl', act: () => Src.get(t.item) } : null,
    t ? { sep: true } : null,
    t ? { label: 'Start song radio', icon: 'radio', act: () => window.AX.SongRadio.start(t.id) } : null,
    t ? { label: 'Go to artist', icon: 'person', act: () => goArtist(t.artistId) } : null,
    t ? { label: 'Go to album', icon: 'album', act: () => goAlbum(t.albumId) } : null,
  ];
}
// Song actions plugins add, after the player's own.
function pluginActions(ids) {
  const acts = window.AX.Plugins ? window.AX.Plugins.trackActions(ids) : [];
  return acts.length ? [{ sep: true }, ...acts.map(a => ({ label: a.label, icon: menuIcon(a.icon), act: a.run }))] : [];
}
const pluginMenu = () => (window.AX.Plugins ? window.AX.Plugins.menuItems() : []).map(m => ({ label: m.label, icon: menuIcon(m.icon), act: m.run }));
const menuIcon = name => (typeof name === 'string' && /^[a-z0-9-]+$/.test(name) ? name : 'spark');
function itemMenu(k, id) {
  const o = k === 'album' ? L.albums[+id] : k === 'artist' ? L.artists[+id] : null;
  if (o && o.ext) return [{ label: 'Open', icon: k === 'artist' ? 'person' : 'album', act: () => openItem(k, id) },
    o.item.id && Src.canGet(o.ext) && !Src.wasAsked(o.item) ? { label: k === 'artist' ? 'Get everything' : 'Get', icon: 'dl', act: () => Src.get(o.item) } : null,
    o.item.id ? (k === 'artist' ? { feat: 'sharing', label: 'Copy artist link', icon: 'copy', act: () => share(o.name, o.name, artistLink(o)) }
      : { feat: 'sharing', label: 'Copy album link', icon: 'copy', act: () => share(o.title, `${o.title} by ${albumArtist(o)}`, albumLink(o)) }) : null];
  const ids = itemIds(k, id), ctx = itemCtx(k, id);
  const head = [ctx ? { label: 'Play', icon: 'play', act: () => playCtx(ctx, -1) } : null, ids.length ? { label: 'Add to queue', icon: 'queue', act: () => addToQueue(ids) } : null, ids.length ? { label: 'Add to playlist', icon: 'pl-add', sub: () => playlistSub(ids) } : null];
  if (k === 'album') {
    const al = L.albums[+id]; if (!al) return [];
    const saved = U.saved.includes(al.key);
    return [...head, { label: saved ? 'Remove from Your Library' : 'Add to Your Library', icon: saved ? 'check-c' : 'add', on: saved, act: () => toggleSaveAlbum(al) }, dlItem(ids, al.title), ...bookMenu(al), { sep: true },
      al.artistId >= 0 ? { label: 'Go to artist', icon: 'person', act: () => goArtist(al.artistId) } : null,
      TagEdit.ok(al.trackIds) ? { label: 'Edit album details', icon: 'edit', act: () => tagEditDialog(al.trackIds, al) } : null,
      { feat: 'sharing', label: 'Copy album link', icon: 'copy', act: () => share(al.title, `${al.title} by ${albumArtist(al)}`, albumLink(al)) },
      chatOn() ? { label: 'Send to a friend', icon: 'send', act: () => sendToDialog(attachAlbum(al)) } : null];
  }
  if (k === 'artist') {
    const ar = L.artists[+id]; if (!ar) return [];
    const f = U.follows.includes(ar.key);
    return [...head, { label: f ? 'Unfollow' : 'Follow', icon: f ? 'check-c' : 'person-add', on: f, act: () => toggleFollow(ar) }, { label: 'Go to artist radio', icon: 'radio', act: () => go('mix', { id: 'artist-radio:' + ar.key }) },
      { label: 'Discography', icon: 'album', act: () => go('discog', { key: ar.key }) }, { sep: true }, { feat: 'sharing', label: 'Copy artist link', icon: 'copy', act: () => share(ar.name, ar.name, artistLink(ar)) },
      chatOn() ? { label: 'Send to a friend', icon: 'send', act: () => sendToDialog(attachArtist(ar)) } : null];
  }
  if (k === 'plf') { const f = PlFolders.get(id); return f ? [...head, { sep: true }, { label: PlFolders.isOpen(id) ? 'Close folder' : 'Open folder', icon: 'folder', act: () => openItem('plf', id) }, { label: 'Rename', icon: 'edit', act: () => renameFolderDlg(f) }, { label: 'Delete folder', icon: 'trash', danger: true, act: () => deleteFolderDlg(f) }] : []; }
  if (k === 'playlist') return [...head, dlItem(ids, id), exportItem(ids, id), folderItem('playlist:' + id), { sep: true }, { label: 'Edit details', icon: 'edit', act: () => renamePlaylistDlg(id) }, collabOn() ? { label: 'Invite collaborators', icon: 'person-add', act: () => inviteDialog({ personal: id }) } : null, { label: 'Delete', icon: 'trash', danger: true, act: () => deletePlaylistDlg(id) }];
  if (k === 'cpl') { const pl = Collab.get(id); return pl ? [...head, dlItem(ids, pl.name), exportItem(ids, pl.name), folderItem('cpl:' + id), { sep: true }, ...cplMenu(pl)] : []; }
  if (k === 'spl') { const pl = Smart.get(id); return pl ? [...head, dlItem(ids, pl.name), exportItem(ids, pl.name), folderItem('spl:' + id), { sep: true }, ...splMenu(pl, ids)] : []; }
  if (k === 'mix') { const m = getMix(id); return m ? [...head, { label: 'Save as playlist', icon: 'add', act: () => createPlaylistDlg(ids, m.name) }, dlItem(ids, m.name)] : []; }
  if (k === 'liked' || k === 'downloads') return [...head, k === 'liked' ? dlItem(ids, 'Liked Songs') : null, k === 'liked' ? exportItem(ids, 'Liked Songs') : null];
  if (k === 'track') return trackMenu([+id]);
  if (k === 'station') return radioMenu(id);
  if (k === 'radio') return [...head, (Radio.canAdd || Radio.canShare) ? { label: 'Add a station', icon: 'plus', act: () => radioDialog() } : null];
  if (k === 'podcasts') return [{ label: 'Go to Podcasts', icon: 'podcast', act: () => go('podcasts') }];
  if (k === 'pod') return podMenu(id);
  if (k === 'books') return [ctx ? { label: 'Resume', icon: 'play', act: () => playCtx(ctx, -1) } : null, { label: 'Go to Audiobooks', icon: 'book', act: () => go('books') }];
  return head;
}

function modal(o) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(o.title)}"><div class="modal-h"><h3>${esc(o.title)}</h3><button class="icon-btn" data-m="x" aria-label="Close">${ic('close')}</button></div>${o.body || ''}${o.ok === null ? '' : `<div class="btns">${o.cancel === null ? '' : `<button class="btn ghost" data-m="cancel">${esc(o.cancel || 'Cancel')}</button>`}<button class="btn ${o.danger ? 'danger' : 'light'}" data-m="ok">${esc(o.ok || 'OK')}</button></div>`}</div>`;
    document.body.appendChild(wrap);
    closeMenus(); hideTip();
    const box = wrap.querySelector('.modal'), release = holdFocus(box, { focus: false });
    const done = v => { wrap.remove(); document.removeEventListener('keydown', key, true); release(); resolve(v); };
    const okVal = () => (o.value ? o.value(wrap) : true);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) done(null); });
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; if (b.dataset.m === 'ok') { const v = okVal(); if (v !== undefined) done(v); } else done(null); });
    const key = e => {
      if (e.key === 'Escape') { e.stopPropagation(); done(null); }
      else if (e.key === 'Enter' && o.ok !== null && !e.target.closest('textarea, button')) { e.preventDefault(); e.stopPropagation(); const v = okVal(); if (v !== undefined) done(v); }
    };
    document.addEventListener('keydown', key, true);
    if (o.init) o.init(wrap, done); else { const b = wrap.querySelector('[data-m="ok"]'); if (b) b.focus(); }
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
  });
}
const promptDlg = ({ title, value = '', ok = 'Save', label = 'Name', placeholder = '' }) => modal({
  title, ok, body: `<label class="lbl">${esc(label)}</label><input class="field" maxlength="80" value="${esc(value)}" placeholder="${esc(placeholder)}">`,
  init: w => { const i = w.querySelector('input'); i.focus(); i.select(); },
  value: w => w.querySelector('input').value.trim() || null,
});
const confirmDlg = ({ title, text, ok = 'OK', danger }) => modal({ title, ok, danger, body: text ? `<p>${esc(text)}</p>` : '' });
async function createPlaylistDlg(ids = [], suggested) {
  const name = await promptDlg({ title: 'Create playlist', value: suggested || `My Playlist #${Object.keys(U.playlists).length + 1}`, ok: 'Create' });
  if (!name) return;
  const err = plCreate(name, ids);
  if (err) { toast(err); return; }
  toast(ids.length ? `Added to ${name}` : `Created ${name}`);
  go('playlist', { name });
}
// Import: pick a playlist file, see how many of its songs are in the library (and which aren't), name it, save it.
async function importPlaylistDlg() {
  const file = await PlIO.pick();
  if (!file) return;
  let d;
  try { d = await PlIO.read(file); } catch (e) { toast(e.message); return; }
  const none = !d.ids.length;
  const miss = d.missing.length ? `<div class="imp-miss"><div class="imp-mh"><span>Not in your library (${d.missing.length})</span><button class="btn ghost sm" data-imp="copy">Copy list</button></div>`
    + `<ol class="imp-list">${d.missing.slice(0, 500).map(s => `<li><span class="ell">${esc(s.title)}</span>${s.artist ? `<span class="ell muted">${esc(s.artist)}</span>` : ''}</li>`).join('')}</ol>`
    + (d.missing.length > 500 ? `<div class="muted imp-more">and ${d.missing.length - 500} more</div>` : '') + '</div>' : '';
  const name = await modal({
    title: 'Import playlist', ok: none ? null : 'Create playlist',
    body: `<p class="imp-sum">${none ? `None of the ${count(d.total, 'song')} in ${esc(file.name)} are in your library.` : d.ids.length === d.total ? `All ${count(d.total, 'song')} found in your library.` : `Found ${d.ids.length} of ${count(d.total, 'song')} in your library. The ones that aren't are left out.`}</p>`
      + (none ? '' : `<label class="lbl">Name</label><input class="field" maxlength="80" value="${esc(PlIO.freeName(d.name))}">`) + miss
      + (none ? `<div class="btns"><button class="btn light" data-m="cancel">Close</button></div>` : ''),
    init: w => {
      const i = w.querySelector('input'); if (i) { i.focus(); i.select(); } else w.querySelector('[data-m="cancel"]').focus();
      const c = w.querySelector('[data-imp="copy"]');
      if (c) c.addEventListener('click', () => navigator.clipboard.writeText(PlIO.missingText(d)).then(() => toast('Copied the list'), () => toast("Couldn't copy")));
    },
    value: w => { const v = w.querySelector('input').value.trim(); if (!v) { toast('Give your playlist a name'); return undefined; } if (U.playlists[v]) { toast('A playlist with that name already exists'); return undefined; } return v; },
  });
  if (!name) return;
  const err = plCreate(name, d.ids);
  if (err) { toast(err); return; }
  toast(`Created ${name} with ${count(d.ids.length, 'song')}`);
  go('playlist', { name });
}
async function renamePlaylistDlg(name) {
  if (PlCovers.can('playlist:' + name)) { playlistCoverDlg('playlist:' + name, U.playlists[name] || [], name); return; }
  const nn = await promptDlg({ title: 'Edit details', value: name, ok: 'Save' });
  if (!nn || nn === name) return;
  const err = plRename(name, nn);
  if (err) { toast(err); return; }
  if (V.route.view === 'playlist' && V.route.params.name === name) go('playlist', { name: nn }, { replace: true });
}
// A playlist's details: its cover (a picture of your own, or its albums' covers) and, for your own playlists, its name.
function playlistCoverDlg(ck, rels, name) {
  let blob = null, removed = false, preview = '', busy = false, close = null;
  const face = w => {
    const box = w.querySelector('.ph-img');
    box.innerHTML = preview ? `<img src="${preview}" alt="">` : removed ? plCover(rels) : plCover(rels, ck, true);
    w.querySelector('[data-ep="remove"]').hidden = !(preview || (PlCovers.url(ck) && !removed));
  };
  const named = name != null;
  modal({ title: named ? 'Edit details' : 'Change cover', ok: 'Save',
    body: `<div class="ep"><button type="button" class="ph-pick pl-pick" data-ep="pick" aria-label="Choose cover"><span class="ph-img"></span><span class="ph-over">${ic('edit')}<span>Choose cover</span></span></button>`
      + `<div class="ep-side">${named ? `<label class="lbl" for="ep-name">Name</label><input class="field" id="ep-name" maxlength="100" value="${esc(name)}" autocomplete="off">` : '<p class="ep-hint">Pick a picture of your own for this playlist. It shows on all your devices and in Subsonic apps.</p>'}`
      + '<button type="button" class="ep-link" data-ep="remove">Use the album covers</button><div class="form-err" id="ep-err"></div></div></div>',
    init: (w, done) => {
      close = done; face(w);
      if (named) w.querySelector('#ep-name').focus();
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-ep]'); if (!b || busy) return;
        const err = w.querySelector('#ep-err'); err.textContent = '';
        if (b.dataset.ep === 'remove') { if (preview) URL.revokeObjectURL(preview); blob = null; preview = ''; removed = true; face(w); return; }
        const file = await pickImage(); if (!file) return;
        try {
          blob = await squarePhoto(file, 1024, true);
          if (preview) URL.revokeObjectURL(preview);
          preview = URL.createObjectURL(blob); removed = false; face(w);
        } catch (ex) { err.textContent = ex.message; }
      });
    },
    value: w => {
      if (busy) return undefined;
      const nn = named ? w.querySelector('#ep-name').value.trim() : name, err = w.querySelector('#ep-err'), ok = w.querySelector('[data-m="ok"]');
      if (named && !nn) { err.textContent = 'Give your playlist a name'; return undefined; }
      if (named && nn !== name && U.playlists[nn]) { err.textContent = 'A playlist with that name already exists'; return undefined; }
      busy = true; ok.disabled = true; err.textContent = '';
      (async () => {
        try {
          if (blob) await PlCovers.set(ck, blob);
          else if (removed && PlCovers.url(ck)) await PlCovers.remove(ck);
          if (named && nn !== name) {
            const e2 = plRename(name, nn); if (e2) throw new Error(e2);
            if (V.route.view === 'playlist' && V.route.params.name === name) go('playlist', { name: nn }, { replace: true });
          }
          if (preview) URL.revokeObjectURL(preview);
          close(true);
        } catch (ex) { err.textContent = ex.message; busy = false; ok.disabled = false; }
      })();
      return undefined;
    } });
}
async function deletePlaylistDlg(name) {
  if (!(await confirmDlg({ title: 'Delete from Your Library?', text: `This will delete ${name} from Your Library on all your devices.`, ok: 'Delete', danger: true }))) return;
  const here = V.route.view === 'playlist' && V.route.params.name === name;
  plDelete(name);
  toast(`Removed ${name} from Your Library`);
  if (here) go('home', {}, { replace: true });
}
// Tag editor (admins): a song's, a few songs' or an album's tags and cover, written into the files. Save shows what
// will change and asks before anything is written; the toast after it can undo it.
function tagEditDialog(ids, al) {
  const rels = TagEdit.rels(ids);
  let info = null, cover = null, rmCover = false, review = false, busy = false, close = null;
  const t0 = L.byRel.get(rels[0]), name = al ? al.title : rels.length > 1 ? count(rels.length, 'song') : (t0 ? t0.title : '');
  const field = (k, label, wide) => `<div class="te-f${wide ? ' wide' : ''}"><label class="lbl" for="te-${k}">${label}</label><input class="field" id="te-${k}" data-k="${k}" maxlength="500" autocomplete="off" spellcheck="false"></div>`;
  const art = w => {
    const b = w.querySelector('.te-art');
    b.innerHTML = cover ? `<img src="${cover}" alt="">` : rmCover || !info || !info.covers ? `<span class="te-none">${ic('album')}</span>` : img(coverUrl(rels[0], 384));
    b.insertAdjacentHTML('beforeend', `<span class="te-over">${ic('edit')}<span>Choose cover</span></span>`);
    w.querySelector('[data-te="rm"]').hidden = !(cover || (info && info.covers && !rmCover));
  };
  const vals = w => Object.fromEntries([...w.querySelectorAll('.te-form [data-k]')].map(i => [i.dataset.k, i.value]));
  const changes = w => {
    const set = TagEdit.diff(info, vals(w)), rows = [];
    const show = v => v === null ? '<i>several</i>' : v ? esc(v) : '<i>empty</i>';
    for (const [k, label] of TagEdit.FIELDS) if (k in set) rows.push(`<div><span class="muted">${label}</span><span>${show(info.merged[k])} → ${set[k] ? esc(set[k]) : '<i>empty</i>'}</span></div>`);
    if (cover) rows.push(`<div><span class="muted">Cover</span><span>${info.covers ? 'replaced with the picture you chose' : 'added'}</span></div>`);
    else if (rmCover && info.covers) rows.push(`<div><span class="muted">Cover</span><span>taken off</span></div>`);
    return { set, rows };
  };
  const setReview = (w, on) => {
    review = on;
    w.querySelector('.te-form').hidden = on; w.querySelector('.te-review').hidden = !on;
    w.querySelector('[data-m="ok"]').textContent = on ? 'Save to files' : 'Review changes';
  };
  modal({ title: al ? 'Edit album details' : 'Edit details', ok: 'Review changes',
    body: `<div class="te"><div class="te-form"><p class="muted">Reading the tags…</p></div><div class="te-review" hidden></div><div class="form-err" id="te-err"></div></div>`,
    init: async (w, done) => {
      close = done;
      const ok = w.querySelector('[data-m="ok"]'); ok.disabled = true;
      try { info = await TagEdit.read(rels); }
      catch (ex) { w.querySelector('.te-form').innerHTML = `<p>${esc(ex.message)}</p>`; return; }
      const many = info.many;
      w.querySelector('.te-form').innerHTML = `<div class="te-top"><button type="button" class="te-art" data-te="pick" aria-label="Choose cover"></button><div class="te-side"><b>${esc(name)}</b>`
        + `<small>${many ? 'Changes apply to every song here. Fields with several values are left as they are unless you fill them in.' : esc(rels[0])}</small><button type="button" class="ep-link" data-te="rm">Remove cover</button></div></div>`
        + `<div class="te-grid">${many ? '' : field('title', 'Title', true)}${field('artists', 'Artists', true)}${field('album', 'Album')}${field('albumartist', 'Album artist')}${field('date', 'Year')}${field('genre', 'Genre')}${many ? '' : field('tracknumber', 'Track')}${field('discnumber', 'Disc')}</div>`
        + `<p class="ep-note">Separate several artists with a semicolon (;). Changes are written into the music files.${info.locked ? ` ${count(info.locked, 'song')} can't be changed (Axdio can't write tags into that kind of file).` : ''}</p>`;
      for (const i of w.querySelectorAll('.te-form [data-k]')) {
        const v = info.merged[i.dataset.k];
        if (v === null) i.placeholder = 'Several values'; else i.value = v;
      }
      art(w); ok.disabled = false;
      const first = w.querySelector('.te-form [data-k]'); if (first) first.focus();
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-te]'); if (!b || busy) return;
        const err = w.querySelector('#te-err'); err.textContent = '';
        if (b.dataset.te === 'back') { setReview(w, false); return; }
        if (b.dataset.te === 'rm') { cover = null; rmCover = true; art(w); return; }
        const file = await pickImage(); if (!file) return;
        try { cover = await TagEdit.cover(file); rmCover = false; art(w); } catch (ex) { err.textContent = ex.message; }
      });
    },
    value: w => {
      if (busy || !info) return undefined;
      const err = w.querySelector('#te-err'), ok = w.querySelector('[data-m="ok"]');
      err.textContent = '';
      const { set, rows } = changes(w);
      if (!rows.length) { err.textContent = 'Nothing has changed yet.'; if (review) setReview(w, false); return undefined; }
      const n = info.songs.length - info.locked;
      if (!review) {
        w.querySelector('.te-review').innerHTML = `<p>${n > 1 ? `These changes go into ${count(n, 'music file')}:` : 'This change goes into the music file:'}</p><div class="te-rows">${rows.join('')}</div>`
          + `<p class="ep-note">You can undo it right after saving${cover && info.covers ? ' (the old cover too, for a day)' : ''}. Files aren't renamed or moved.</p><button type="button" class="ep-link" data-te="back">Back to editing</button>`;
        setReview(w, true); return undefined;
      }
      busy = true; ok.disabled = true;
      (async () => {
        try {
          const d = await TagEdit.save(rels, set, cover, rmCover && !cover);
          close(true);
          const msg = d.changed ? `Saved ${d.changed > 1 ? 'changes to ' + count(d.changed, 'song') : 'the changes'}` : 'Nothing needed changing';
          toast(d.errors && d.errors.length ? `${msg}. ${count(d.errors.length, 'song')} couldn't be changed.` : msg,
            d.ids && d.ids.length ? { action: 'Undo', onAction: () => TagEdit.undo(d.ids).then(r => toast(r.undone ? 'Changes undone' : 'Nothing to undo'), ex => toast(ex.message)) } : {});
        } catch (ex) { err.textContent = ex.message; busy = false; ok.disabled = false; }
      })();
      return undefined;
    } });
}
// Lyrics sync (admins): the tool lives in core; this is its dialog. The song plays in this player while it's open.
function lyricSyncDialog(t) {
  let stop = null;
  modal({ title: 'Sync lyrics', ok: null, body: `<div class="ls-sub">${esc(t.title)} <span>· ${esc(t.artist)}</span></div><div class="ls-host"></div>`,
    init: (w, done) => { stop = LyrSync.mount(w.querySelector('.ls-host'), t, { keys: true, close: () => done(null), toast }); } })
    .then(() => { if (stop) stop(); });
}
function creditsDialog(t) {
  const al = albumOf(t), rows = [['Title', esc(t.title)], ['Artists', credits(t)], ['Album', `<a class="lnk" data-act="go" data-view="album" data-id="${al.id}" data-m="x">${esc(al.title)}</a> • ${esc(al.type)}`],
    ...(t.src ? [['Source', `Shared by ${esc(L.sources[t.src] || 'another server')}`]] : []),
    ['Track', t.no ? '#' + t.no : '—'], ['Your plays', nf(U.plays.get(t.rel) || 0)], ['Format', esc(fileExt(t.rel)) + (Off.set.has(t.rel) ? ' • downloaded to this device' : '')], ['File', `<span style="word-break:break-all">${esc(t.rel)}</span>`]];
  modal({ title: 'Credits', ok: 'Close', cancel: null, body: `<div class="kbd-grid" style="grid-template-columns:auto 1fr">${rows.map(([k, v]) => `<span class="muted">${k}</span><span>${v}</span>`).join('')}</div>` });
}
// Axdio for Windows: switching servers from the account menu.
// The avatar menu: who you are, where your account lives, and the extras tucked into two submenus so the
// first glance is short. Messages, Downloads and Recently played have their own buttons in the top bar.
const subOf = (label, icon, items) => { items = items.filter(Boolean); return !items.length ? null : items.length === 1 ? items[0] : { label, icon, sub: items }; };
function meMenu() {
  const prof = { label: 'Switch profile', icon: 'people', note: Profiles.list.length > 1 ? `${Profiles.list.length}` : '', act: () => profilesModal() };
  const main = !Profiles.isSecondary() || !U.token;
  const explore = subOf('Explore', 'compass', [
    Radio.on() ? { label: 'Radio', icon: 'radio', act: () => go('radio') } : null,
    Pod.on() ? { label: 'Podcasts', icon: 'podcast', act: () => go('podcasts') } : null,
    feat('discover') && window.AX.Discover ? { label: 'Discover', icon: 'compass', act: () => window.AX.Discover.open() } : null,
    window.AX.Radar ? { label: 'Release Radar', icon: 'new', act: () => window.AX.Radar.open() } : null,
    feat('daily') && window.AX.Daily ? { label: 'Axdio Daily', icon: 'note', act: () => window.AX.Daily.open() } : null,
    window.AX.Vibe ? { label: 'Vibe Tuner', icon: 'tune', act: () => window.AX.Vibe.open() } : null,
    U.token && feat('stats') && window.AX.Stats ? { label: 'Your stats', icon: 'stats', act: () => window.AX.Stats.open() } : null,
    U.token && feat('rewind') && window.AX.Rewind ? { label: 'Your Rewind', icon: 'spark', act: () => window.AX.Rewind.open() } : null,
    U.token && feat('achievements') && window.AX.Achieve ? { label: 'Achievements', icon: 'trophy', act: () => window.AX.Achieve.open() } : null,
    U.token && socialOn() && feat('chart') && window.AX.Chart ? { label: 'Friends Chart', icon: 'chart', act: () => window.AX.Chart.open() } : null,
    U.token && feat('capsule') && window.AX.Capsule ? { label: 'Time capsule', icon: 'history', act: () => window.AX.Capsule.open() } : null,
    ...pluginMenu(),
  ]);
  const listenOn = subOf('Listen on', 'devices', [
    window.AX.CarMode ? { label: 'Car Mode', icon: 'play', act: () => window.AX.CarMode.open() } : null,
    { label: 'TV / Couch Mode', icon: 'pc', act: () => { location.href = '/tv'; } },
    U.token && window.AX.Jukebox ? { label: 'Living-room jukebox', icon: 'queue', act: () => window.AX.Jukebox.open() } : null,
    { label: 'Mobile site', icon: 'phone', act: () => { location.href = '/mobile'; } },
    ...appServerMenu(),
  ]);
  return U.token
    ? [{ head: U.name || U.username }, { label: 'Profile', icon: 'person', act: () => go('profile') }, prof,
      socialOn() && main ? { label: 'Friends', icon: 'people', act: () => go('friends') } : null,
      { label: 'Settings', icon: 'gear', act: () => go('settings') },
      { sep: true }, explore, listenOn,
      { sep: true }, { label: 'Log out', icon: 'logout', act: ACT.logout }]
    : [{ head: Profiles.current().name }, { label: 'Log in or sign up', icon: 'person', act: () => go('profile') }, prof,
      { label: 'Settings', icon: 'gear', act: () => go('settings') },
      { sep: true }, explore, listenOn];
}
const appServerMenu = () => DESKTOP && DESKTOP.switchServer ? [{ label: 'Switch server', icon: 'pc', act: () => DESKTOP.switchServer() },
  DESKTOP.update ? { label: APP_UPDATE.phase === 'ready' ? `Update to Axdio ${APP_UPDATE.version}` : 'Check for updates', icon: 'dl', act: () => DESKTOP.update.open() } : null].filter(Boolean) : [];
// Axdio for Windows 1.3 and newer: a version waiting to be installed shows in the top bar; the app has the rest.
let APP_UPDATE = { phase: '', version: '', current: '' };
function appUpdate(i) {
  const was = APP_UPDATE;
  APP_UPDATE = i || APP_UPDATE;
  byId('btn-app-update').hidden = APP_UPDATE.phase !== 'ready';
  if (V.route && V.route.view === 'settings' && (was.phase === 'ready') !== (APP_UPDATE.phase === 'ready')) render(view.scrollTop);
}
if (DESKTOP && DESKTOP.update) { DESKTOP.update.on(appUpdate); DESKTOP.update.get().then(appUpdate).catch(() => {}); }
function shortcutsDialog() {
  const mod = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';
  const rows = [['Play / pause', 'Space'], ['Next song', `${mod} →`], ['Previous song', `${mod} ←`], ['Volume up / down', `${mod} ↑ / ↓`], ['Search', `${mod} K  or  /`], ['Like the current song', 'Alt Shift B'],
    ['Shuffle', 'Alt S'], ['Repeat', 'Alt R'], ['Queue', 'Alt Q'], ['Lyrics', 'Alt L'], ['Sing along', 'Alt K'], ['Full screen', 'Alt F'], ['Visuals in full screen', 'Alt V'], ['New playlist', 'Alt N'], ['Select all songs in a list', `${mod} A`], ['Remove selected from playlist', 'Delete'], ['Go back / forward', 'Alt ← / →'],
    ...(DESKTOP && DESKTOP.switchServer ? [['Mini player', 'Ctrl Shift M'], ['Switch server', 'Ctrl Shift S']] : []), ...(DESKTOP && DESKTOP.update ? [['Check for updates', 'Ctrl Shift U']] : []), ['Show this list', '?']];
  modal({ title: 'Keyboard shortcuts', ok: 'Done', cancel: null, body: `<div class="kbd-grid">${rows.map(([a, b]) => `<span>${a}</span><span>${b.split('  or  ').map(k => k.split(' ').map(x => `<kbd>${esc(x)}</kbd>`).join('')).join(' or ')}</span>`).join('')}</div>` });
}
function editProfileDialog() {
  const photos = feat('avatars');
  let blob = null, removed = false, preview = '', busy = false, close = null;
  const face = w => {
    const box = w.querySelector('.ph-img');
    box.innerHTML = avatarHtml('xl');
    if (preview) box.querySelector('.avatar').innerHTML = `<img src="${preview}" alt="">`;
    else if (removed) box.querySelector('.avatar').textContent = box.querySelector('.avatar').dataset.i;
    const rm = w.querySelector('[data-ep="remove"]');
    if (rm) rm.hidden = !(preview || (U.avatar && !removed));
  };
  modal({ title: 'Profile details', ok: 'Save',
    body: `<div class="ep">${photos ? `<button type="button" class="ph-pick" data-ep="pick" aria-label="Choose photo"><span class="ph-img"></span><span class="ph-over">${ic('edit')}<span>Choose photo</span></span></button>` : '<span class="ph-img"></span>'}`
      + `<div class="ep-side"><label class="lbl" for="ep-name">Name</label><input class="field" id="ep-name" maxlength="32" value="${esc(U.name)}" autocomplete="nickname">`
      + (photos ? '<button type="button" class="ep-link" data-ep="remove">Remove photo</button>' : '') + '<div class="form-err" id="ep-err"></div></div></div>'
      + (photos ? '<p class="ep-note">Your photo and name are shown to people on this server.</p>' : ''),
    init: (w, done) => {
      close = done; face(w);
      w.querySelector('#ep-name').focus();
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-ep]'); if (!b || busy) return;
        const err = w.querySelector('#ep-err'); err.textContent = '';
        if (b.dataset.ep === 'remove') { blob = null; preview = ''; removed = true; face(w); return; }
        const file = await pickImage(); if (!file) return;
        try {
          blob = await squarePhoto(file);
          if (preview) URL.revokeObjectURL(preview);
          preview = URL.createObjectURL(blob); removed = false; face(w);
        } catch (ex) { err.textContent = ex.message; }
      });
    },
    value: w => {
      if (busy) return undefined;
      const name = w.querySelector('#ep-name').value.trim(), err = w.querySelector('#ep-err'), ok = w.querySelector('[data-m="ok"]');
      busy = true; ok.disabled = true; err.textContent = '';
      (async () => {
        try {
          if (blob) await uploadAvatar(blob);
          else if (removed && U.avatar) await removeAvatar();
          if (name !== U.name) await updateProfile(name);
          if (preview) URL.revokeObjectURL(preview);
          close(true); toast('Profile updated'); refreshAll(); renderMe();
        } catch (ex) { err.textContent = ex.message; busy = false; ok.disabled = false; }
      })();
      return undefined;
    } });
}
function sessionsDialog() {
  const rows = list => list.length ? list.map(x => `<div class="sess-row"><div class="meta"><div class="t">${esc(x.device || 'Device signed in earlier')}</div><div class="s">${x.created ? 'Signed in ' + new Date(x.created * 1000).toLocaleDateString() : 'Sign-in date unknown'}</div></div>${x.current ? '<span class="sess-this">This device</span>' : `<button class="btn ghost sm" data-sess="${esc(x.id)}">Sign out</button>`}</div>`).join('') : '<p>No other devices.</p>';
  modal({ title: 'Signed-in devices', ok: null, body: '<div class="sess-list"><p>Loading…</p></div><div class="btns"><button class="btn ghost" data-sess="others">Sign out everywhere else</button></div>',
    init: w => {
      const list = w.querySelector('.sess-list');
      const load = () => listSessions().then(l => { list.innerHTML = rows(l); }).catch(e => { list.innerHTML = `<p>${esc(e.message)}</p>`; });
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-sess]'); if (!b) return;
        b.disabled = true;
        try { const r = await revokeSession(b.dataset.sess); toast(r.removed ? `Signed out ${count(r.removed, 'device')}` : 'No other devices were signed in'); load(); }
        catch (ex) { toast(ex.message); b.disabled = false; }
      });
      load();
    } });
}
function subsonicDialog() {
  modal({ title: 'Use other apps', ok: null, body: '<div class="ss-box"><p>Loading…</p></div>',
    init: w => {
      const box = w.querySelector('.ss-box');
      const code = (label, v, copy = true) => `<label class="lbl">${label}</label><div class="ss-code"><code>${esc(v)}</code>${copy ? `<button class="btn ghost sm" data-copy="${esc(v)}">Copy</button>` : ''}</div>`;
      const draw = (d, fresh) => {
        box.innerHTML = `<p>Add a Subsonic server in apps like Symfonium (Android), Substreamer and play:Sub (iPhone), Feishin and Sonixd (computer), DSub, Tempo and more. Use these details:</p>`
          + code('Server address', d.server) + code('Username', d.username)
          + (fresh ? code('App password (shown only now)', fresh) + '<p class="ss-note">Save it in the app now. You can make a new one any time.</p>'
            : `<label class="lbl">App password</label><p class="ss-note">${d.has_password ? `Created ${new Date(d.created * 1000).toLocaleDateString()}. Make a new one if you lost it; the old one stops working.` : 'Create one below. Apps use it instead of your real password.'}</p>`)
          + `<div class="btns"><button class="btn ghost" data-ss="revoke"${d.has_password ? '' : ' hidden'}>Turn off app access</button><button class="btn light" data-ss="create">${d.has_password ? 'Make a new app password' : 'Create app password'}</button></div>`;
      };
      w.addEventListener('click', async e => {
        const c = e.target.closest('[data-copy]');
        if (c) { navigator.clipboard.writeText(c.dataset.copy).then(() => toast('Copied'), () => toast("Couldn't copy")); return; }
        const b = e.target.closest('[data-ss]'); if (!b) return;
        b.disabled = true;
        try { const d = await subsonicPassword(b.dataset.ss); draw(d, d.password); if (b.dataset.ss === 'revoke') toast('App access turned off'); }
        catch (ex) { toast(ex.message); b.disabled = false; }
      });
      subsonicInfo().then(d => draw(d)).catch(e => { box.innerHTML = `<p>${esc(e.message)}</p>`; });
    } });
}
function scrobblingDialog() {
  modal({ title: 'Scrobbling', ok: null, body: '<div class="ss-box"><p>Loading…</p></div>',
    init: w => {
      const box = w.querySelector('.ss-box');
      const draw = d => {
        const lb = d.listenbrainz, lf = d.lastfm;
        box.innerHTML = '<p>Send the songs you play here to your listening history. A song counts after half of it (or 4 minutes) has played.</p>'
          + `<label class="lbl">ListenBrainz</label>` + (lb.connected
            ? `<div class="ss-code"><code>Connected as ${esc(lb.user || 'you')}</code><button class="btn ghost sm" data-sc="lb-off">Disconnect</button></div>`
            : `<div class="ss-code"><input class="field" id="lb-token" placeholder="Paste your user token" autocomplete="off" spellcheck="false" style="margin:0"><button class="btn light sm" data-sc="lb-on">Connect</button></div><p class="ss-note">Find it at listenbrainz.org → your profile → User token.</p>`)
          + `<label class="lbl">Last.fm</label>` + (lf.connected
            ? `<div class="ss-code"><code>Connected as ${esc(lf.user || 'you')}</code><button class="btn ghost sm" data-sc="lf-off">Disconnect</button></div>`
            : lf.available ? '<div class="ss-code"><code>Not connected</code><a class="btn light sm" href="/api/user/scrobbling/lastfm/connect">Connect</a></div>'
              : '<p class="ss-note">Last.fm isn\'t set up on this server yet (the admin needs to add a Last.fm API key).</p>')
          + (d.last_error ? `<p class="ss-note" style="color:var(--danger)">Last attempt failed: ${esc(d.last_error)}</p>` : d.last_ok ? `<p class="ss-note">Last scrobble ${new Date(d.last_ok * 1000).toLocaleString()}.</p>` : '');
      };
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-sc]'); if (!b) return;
        b.disabled = true;
        try {
          const a = b.dataset.sc;
          const d = a === 'lb-on' ? await connectListenBrainz(w.querySelector('#lb-token').value.trim())
            : await disconnectScrobbler(a === 'lb-off' ? 'listenbrainz' : 'lastfm');
          draw(d); toast(a === 'lb-on' ? 'ListenBrainz connected' : 'Disconnected');
        } catch (ex) { toast(ex.message); b.disabled = false; }
      });
      scrobbleInfo().then(draw).catch(e => { box.innerHTML = `<p>${esc(e.message)}</p>`; });
    } });
}
function linkedAccountsDialog(initialProvider) {
  if (!U.token) { toast('Log in first to link music accounts'); return; }
  const SERVICES = [
    { id: 'spotify', name: 'Spotify', desc: 'Browse & import public, private and collaborative playlists, Liked Songs, and your 50 most recent plays.', auth: 'oauth', unavail: 'Ask your server admin to add a Spotify Client ID & Secret under Admin → Features → Connected music accounts.' },
    { id: 'youtube', name: 'YouTube Music (Google OAuth)', desc: 'Browse & import all your public, unlisted and private YouTube / YouTube Music playlists and Liked Music via official Google sign-in.', auth: 'oauth', unavail: 'Ask your server admin to add a Google OAuth Client ID & Secret under Admin → Features → Connected music accounts, or use YouTube Music browser cookies below.' },
    { id: 'ytmusic', name: 'YouTube Music (Browser cookies)', desc: 'Works with no Google Cloud setup — unlocks private playlists, Liked Songs AND live YouTube Music listening history.', auth: 'cookie', unavail: '' },
    { id: 'lastfm', name: 'Last.fm', desc: 'Pull up to 5,000 recent scrobbles straight into your listening history (reuses your Scrobbling connection).', auth: 'lastfm', unavail: 'Ask your server admin to add a Last.fm API key under Admin → Features → Last.fm scrobbling.' },
    { id: 'listenbrainz', name: 'ListenBrainz', desc: 'Import your ListenBrainz playlists and pull up to 5,000 recent listens straight into your listening history.', auth: 'lb', unavail: '' },
  ];
  const st = { view: 'accounts', info: null, ytmOpen: false, lbOpen: false, provider: '', playlists: [], q: '', sel: new Set(), preview: null, hist: null, histProvider: '', results: null, busy: '', err: '' };
  modal({
    title: 'Connected music accounts', ok: null, cancel: 'Close', wide: true,
    body: '<div class="la-box" id="la-root"><p class="muted">Loading…</p></div>',
    init: (w, done) => {
      const root = w.querySelector('#la-root');
      const titleEl = w.querySelector('.modal-h h3');
      const setTitle = t => { if (titleEl) titleEl.textContent = t; };
      const draw = () => {
        if (!st.info) { root.innerHTML = st.err ? `<p class="form-err">${esc(st.err)}</p>` : '<p class="muted">Loading…</p>'; return; }
        if (st.view === 'accounts') {
          setTitle('Connected music accounts');
          root.innerHTML = `<p class="la-sub" style="margin:0 0 4px">Link your accounts to browse private playlists &amp; Liked Songs, preview what's in your library, and import playlists or listening history.</p>`
            + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
            + SERVICES.map(sv => {
              const d = st.info[sv.id] || {};
              const badge = d.connected ? `<span class="la-badge on">Connected${d.user ? ' · ' + esc(d.user) : ''}</span>`
                : d.available ? '<span class="la-badge">Not connected</span>' : '<span class="la-badge">Not configured</span>';
              let acts = '';
              if (d.connected) {
                if (d.supports_playlists) acts += `<button class="btn primary sm" data-la="browse" data-p="${sv.id}">Browse playlists</button>`;
                if (d.supports_history) acts += `<button class="btn ghost sm" data-la="hist" data-p="${sv.id}">Import history</button>`;
                acts += `<button class="btn ghost sm" data-la="disconnect" data-p="${sv.id}">Disconnect</button>`;
              } else if (sv.auth === 'oauth') {
                acts = d.available ? `<a class="btn light sm" href="${Linked.connectUrl(sv.id)}">Connect ${esc(sv.name.split(' ')[0])}</a>`
                  : `<span class="la-sub">${esc(sv.unavail)}</span>`;
              } else if (sv.auth === 'cookie') {
                acts = `<button class="btn light sm" data-la="ytm-toggle">${st.ytmOpen ? 'Hide setup' : 'Connect with cookies'}</button>`;
              } else if (sv.auth === 'lastfm') {
                acts = d.available ? `<a class="btn light sm" href="/api/user/scrobbling/lastfm/connect">Connect Last.fm</a>`
                  : `<span class="la-sub">${esc(sv.unavail)}</span>`;
              } else if (sv.auth === 'lb') {
                acts = d.available ? `<button class="btn light sm" data-la="lb-toggle">${st.lbOpen ? 'Hide' : 'Connect ListenBrainz'}</button>` : '';
              }
              let extra = '';
              if (sv.id === 'ytmusic' && !d.connected && st.ytmOpen) {
                extra = `<div style="margin-top:4px"><p class="la-sub" style="margin:0 0 6px">1. Open <b>music.youtube.com</b> signed in and press <b>F12 → Network</b>.<br>2. Click any request to <code>music.youtube.com</code>, copy its <b>Cookie</b> header (or right-click → <b>Copy as cURL</b>, or paste a <code>cookies.txt</code>).<br>3. Paste below — Axdio encrypts your cookies at rest and only uses them for your imports.</p>`
                  + `<textarea class="field la-cookie" id="la-ytm-c" placeholder="Paste Cookie header, cURL command, Request Headers, or cookies.txt…"></textarea>`
                  + `<div class="la-acts" style="margin-top:8px"><button class="btn primary sm" data-la="ytm-save"${st.busy ? ' disabled' : ''}>${st.busy === 'ytm' ? 'Verifying…' : 'Verify &amp; connect'}</button></div></div>`;
              }
              if (sv.id === 'listenbrainz' && !d.connected && st.lbOpen) {
                extra = `<div class="la-bar" style="margin-top:4px"><input class="field" id="la-lb-tok" placeholder="ListenBrainz user token" autocomplete="off"><button class="btn primary sm" data-la="lb-save"${st.busy ? ' disabled' : ''}>Connect</button></div>`;
              }
              return `<div class="la-card"><div class="la-head"><div class="la-title"><b>${esc(sv.name)}</b>${badge}</div></div><div class="la-sub">${esc(sv.desc)}</div><div class="la-acts">${acts}</div>${extra}</div>`;
            }).join('');
          return;
        }
        if (st.view === 'playlists') {
          const label = Linked.LABELS[st.provider] || st.provider;
          setTitle(`${label} playlists`);
          const q = st.q.trim().toLowerCase();
          const shown = st.playlists.filter(p => !q || (p.name || '').toLowerCase().includes(q));
          root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Accounts</button>`
            + `<input class="field" id="la-q" placeholder="Filter playlists…" value="${esc(st.q)}" autocomplete="off">`
            + `<button class="btn ghost sm" data-la="sel-all">Select all</button>`
            + `<button class="btn ghost sm" data-la="sel-none">None</button></div>`
            + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
            + (st.busy === 'list' ? '<p class="muted">Loading your playlists…</p>'
              : st.busy === 'import' ? `<p class="muted">Importing ${count(st.sel.size, 'playlist')} and matching against your library…</p>`
              : !shown.length ? '<p class="muted">No playlists found.</p>'
              : `<div class="la-list">${shown.map(p => {
                  const chk = st.sel.has(p.id) ? ' checked' : '';
                  const badges = (p.is_liked ? '<span class="la-badge on">Liked Songs</span>' : p.private ? '<span class="la-badge priv">Private</span>' : '')
                    + (p.collaborative ? '<span class="la-badge">Collaborative</span>' : '');
                  const cnt = p.count != null ? count(p.count, 'song') : '';
                  return `<div class="la-pl"><input type="checkbox" data-la-chk="${esc(p.id)}"${chk}><div class="la-pl-meta" data-la="toggle" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><span>${cnt}${cnt && badges ? ' · ' : ''}${badges}</span></div><button class="btn ghost sm" data-la="preview" data-id="${esc(p.id)}">Preview</button></div>`;
                }).join('')}</div>`)
            + `<div class="la-foot"><span class="la-sub">${st.sel.size ? `${count(st.sel.size, 'playlist')} selected` : 'Select playlists to import, or click Preview on any playlist.'}</span>`
            + `<button class="btn primary sm" data-la="import-sel"${!st.sel.size || st.busy ? ' disabled' : ''}>Import selected (${st.sel.size})</button></div>`;
          const inp = root.querySelector('#la-q');
          if (inp) inp.addEventListener('input', () => { st.q = inp.value; draw(); const i2 = root.querySelector('#la-q'); if (i2) { i2.focus(); i2.setSelectionRange(st.q.length, st.q.length); } });
          return;
        }
        if (st.view === 'preview') {
          const d = st.preview;
          setTitle(d ? `Preview: ${d.name}` : 'Loading preview…');
          if (st.busy === 'preview' || !d) {
            root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} Playlists</button></div><p class="muted">Reading playlist and matching songs against your library…</p>`;
            return;
          }
          const none = !d.ids.length;
          const sum = none ? `None of the ${count(d.total, 'song')} in this playlist are in your library.`
            : d.ids.length === d.total ? `All ${count(d.total, 'song')} matched in your library!`
            : `Matched ${d.ids.length} of ${count(d.total, 'song')} in your library. Missing songs are listed below.`;
          const miss = d.missing.length ? `<div class="imp-miss"><div class="imp-mh"><span>Not in your library (${d.missing.length})</span><button class="btn ghost sm" data-la="copy-miss">Copy list</button></div>`
            + `<ol class="imp-list">${d.missing.slice(0, 300).map(s => `<li><span class="ell">${esc(s.title)}</span>${s.artist ? `<span class="ell muted">${esc(s.artist)}</span>` : ''}</li>`).join('')}</ol>`
            + (d.missing.length > 300 ? `<div class="muted imp-more">and ${d.missing.length - 300} more</div>` : '') + '</div>' : '';
          root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} Playlists</button></div>`
            + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
            + `<p class="imp-sum" style="margin:0">${sum}</p>`
            + (none ? '' : `<label class="lbl" for="la-pname">Playlist name</label><input class="field" id="la-pname" maxlength="80" value="${esc(PlIO.freeName(d.name))}">`)
            + (!none && d.is_liked ? `<label class="la-chk"><input type="checkbox" id="la-save-likes" checked> Also add these ${count(d.ids.length, 'song')} to Axdio's Liked Songs</label>` : '')
            + miss
            + `<div class="la-foot"><span></span>${none ? '' : `<button class="btn primary sm" data-la="import-one"${st.busy ? ' disabled' : ''}>${st.busy === 'import' ? 'Importing…' : `Import (${count(d.ids.length, 'song')})`}</button>`}</div>`;
          return;
        }
        if (st.view === 'results') {
          setTitle('Import complete');
          const rows = st.results || [];
          root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back-list">${ic('back', 'sm')} More playlists</button><button class="btn ghost sm" data-la="back">Accounts</button></div>`
            + `<div class="la-res">${rows.map(r => r.error
              ? `<div class="la-res-row"><span><b>${esc(r.name)}</b></span><span class="muted" style="color:var(--danger)">${esc(r.error)}</span></div>`
              : `<div class="la-res-row"><div style="min-width:0"><b class="ell" style="display:block">${esc(r.created_name || r.name)}</b><span class="la-sub">${r.found ? `Matched ${r.found} of ${r.total} songs` : `0 of ${r.total} songs in library`}${r.liked_added ? ` · +${r.liked_added} Liked Songs` : ''}</span></div>${r.created_name ? `<button class="btn ghost sm" data-la="open-pl" data-name="${esc(r.created_name)}">Open</button>` : ''}</div>`).join('')}</div>`;
          return;
        }
        if (st.view === 'history') {
          const label = Linked.LABELS[st.histProvider] || st.histProvider;
          setTitle(`Import history from ${label}`);
          if (st.busy === 'hist') {
            root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Accounts</button></div><p class="muted">Fetching your listening history from ${esc(label)}…</p>`;
            return;
          }
          const h = st.hist;
          if (!h) {
            root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Accounts</button></div>${st.err ? `<div class="form-err">${esc(st.err)}</div>` : ''}`;
            return;
          }
          const note = (st.info[st.histProvider] || {}).history_note || '';
          root.innerHTML = `<div class="la-bar"><button class="btn ghost sm" data-la="back">${ic('back', 'sm')} Accounts</button></div>`
            + (st.err ? `<div class="form-err">${esc(st.err)}</div>` : '')
            + `<div class="la-card"><b>${h.plays ? `${nf(h.plays)} new ${h.plays === 1 ? 'play' : 'plays'} ready to add` : 'Nothing new to add'}</b>`
            + `<div class="la-sub">Read ${nf(h.read)} plays · ${nf(h.songs)} matched songs${h.already ? ` · ${nf(h.already)} already here` : ''}${h.missing_plays ? ` · ${nf(h.missing_plays)} plays of songs not in library` : ''}</div>`
            + (h.missing_top && h.missing_top.length ? `<div class="la-sub">Top not in library: ${h.missing_top.slice(0, 5).map(m => esc(m.artist ? `${m.artist} – ${m.title}` : m.title)).join(', ')}</div>` : '')
            + (note ? `<div class="la-sub">${esc(note)}</div>` : '') + `</div>`
            + `<div class="la-foot"><span></span>${h.plays ? `<button class="btn primary sm" data-la="hist-commit"${st.busy ? ' disabled' : ''}>${st.busy === 'commit' ? 'Adding…' : `Add ${nf(h.plays)} plays`}</button>` : ''}</div>`;
        }
      };
      const loadInfo = async () => {
        try {
          st.info = await Linked.info();
          if (initialProvider && st.info[initialProvider] && st.info[initialProvider].connected && st.info[initialProvider].supports_playlists) {
            const p = initialProvider; initialProvider = '';
            await openPlaylists(p); return;
          }
        } catch (e) { st.err = e.message; }
        draw();
      };
      const openPlaylists = async provider => {
        st.provider = provider; st.view = 'playlists'; st.playlists = []; st.sel.clear(); st.q = ''; st.err = ''; st.busy = 'list'; draw();
        try {
          const d = await Linked.playlists(provider);
          st.playlists = d.playlists || [];
        } catch (e) { st.err = e.message; }
        st.busy = ''; draw();
      };
      w.addEventListener('change', e => {
        const cb = e.target.closest('[data-la-chk]'); if (!cb) return;
        if (cb.checked) st.sel.add(cb.dataset.laChk); else st.sel.delete(cb.dataset.laChk);
        draw();
      });
      w.addEventListener('click', async e => {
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
        else if (a === 'toggle') {
          const id = b.dataset.id; if (st.sel.has(id)) st.sel.delete(id); else st.sel.add(id); draw();
        } else if (a === 'sel-all') {
          const q = st.q.trim().toLowerCase();
          st.playlists.filter(p => !q || (p.name || '').toLowerCase().includes(q)).forEach(p => st.sel.add(p.id));
          draw();
        } else if (a === 'sel-none') { st.sel.clear(); draw(); }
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
            renderSide(); toast('Playlist imported');
          } catch (ex) { st.err = ex.message; }
          st.busy = ''; draw();
        } else if (a === 'import-sel') {
          const items = st.playlists.filter(p => st.sel.has(p.id)).map(p => ({ id: p.id, name: p.name, save_as_likes: !!p.is_liked }));
          st.busy = 'import'; st.err = ''; draw();
          try {
            const res = await Linked.importPlaylists(st.provider, items);
            st.results = res.results || []; st.sel.clear(); st.view = 'results';
            renderSide();
            const created = st.results.filter(r => r.created_name).length;
            toast(created ? `Imported ${count(created, 'playlist')}` : 'Import finished');
          } catch (ex) { st.err = ex.message; }
          st.busy = ''; draw();
        } else if (a === 'open-pl') {
          done(true); go('playlist', { name: b.dataset.name });
        } else if (a === 'hist') {
          st.histProvider = b.dataset.p; st.hist = null; st.err = ''; st.view = 'history'; st.busy = 'hist'; draw();
          try { st.hist = await Linked.pullHistory(st.histProvider, false); }
          catch (ex) { st.err = ex.message; }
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
      loadInfo();
    },
  });
}
function deleteAccountDialog() {
  modal({ title: 'Delete your account?', ok: 'Delete account', danger: true,
    body: `<p>Your likes, playlists and listening history are deleted from ${esc(SITE.site_title || 'this server')} for good. Downloads on this device stay until you remove them.</p><label class="lbl">Password</label><input class="field" id="da-pw" type="password" autocomplete="current-password"><div class="form-err" id="da-err" role="alert"></div>`,
    init: w => w.querySelector('#da-pw').focus(),
    value: w => {
      const pw = w.querySelector('#da-pw').value, err = w.querySelector('#da-err');
      if (!pw) { err.textContent = 'Enter your password to confirm.'; return undefined; }
      deleteAccount(pw).then(() => { toast('Your account was deleted'); refreshAll(); renderMe(); }).catch(e => toast(e.message));
      return true;
    } });
}
function changePasswordDialog() {
  const fresh = !U.passwordLogin;
  modal({ title: fresh ? 'Set a password' : 'Change password', ok: fresh ? 'Set password' : 'Update password', body: `${fresh ? '<p>Then you can sign in with your username and password as well as with Discord.</p>' : '<label class="lbl">Current password</label><input class="field" id="cp-old" type="password" autocomplete="current-password">'}<label class="lbl">New password</label><input class="field" id="cp-new" type="password" autocomplete="new-password"><label class="lbl">Confirm new password</label><input class="field" id="cp-new2" type="password" autocomplete="new-password"><div class="form-err" id="cp-err"></div>`,
    init: w => (w.querySelector('#cp-old') || w.querySelector('#cp-new')).focus(),
    value: w => {
      const g = s => (w.querySelector(s) || {}).value || '', err = w.querySelector('#cp-err');
      if (g('#cp-new').length < minPassword()) { err.textContent = `Use at least ${minPassword()} characters.`; return undefined; }
      if (g('#cp-new') !== g('#cp-new2')) { err.textContent = "The new passwords don't match."; return undefined; }
      changePassword(g('#cp-old'), g('#cp-new')).then(() => { U.passwordLogin = true; toast(fresh ? 'Password set' : 'Password updated'); if (V.route.view === 'settings') render(view.scrollTop); }).catch(e => toast(e.message));
      return true;
    } });
}

let toastT = 0;
function toast(msg, o = {}) {
  const host = byId('toast');
  host.innerHTML = `<div class="tst" role="status"><span>${esc(msg)}</span>${o.action ? `<button type="button">${esc(o.action)}</button>` : ''}</div>`;
  const el = host.firstChild;
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (o.action) el.querySelector('button').addEventListener('click', () => { hide(); o.onAction(); });
  clearTimeout(toastT);
  toastT = setTimeout(hide, o.ms || (o.action ? 4500 : 2800));
}
let tipT = 0, tipEl = null;
function showTip(t) {
  hideTip();
  const text = t.dataset.tip; if (!text || !document.body.contains(t)) return;
  tipEl = document.createElement('div'); tipEl.className = 'hover-tip'; tipEl.textContent = text;
  document.body.appendChild(tipEl);
  const r = t.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  let top = r.top - h - 8; if (top < 4) top = r.bottom + 8;
  tipEl.style.left = clamp(r.left + r.width / 2 - w / 2, 4, innerWidth - w - 4) + 'px';
  tipEl.style.top = top + 'px';
}
function hideTip() { clearTimeout(tipT); if (tipEl) { tipEl.remove(); tipEl = null; } }
document.addEventListener('mouseover', e => { const t = e.target.closest('[data-tip]'); if (!t || t.contains(e.relatedTarget)) return; clearTimeout(tipT); tipT = setTimeout(() => showTip(t), 450); });
document.addEventListener('mouseout', e => { const t = e.target.closest('[data-tip]'); if (t && !t.contains(e.relatedTarget)) hideTip(); });
document.addEventListener('mousedown', hideTip, true);

// Drag songs (or whole albums/playlists) onto a playlist, Liked Songs, the queue, or within a playlist.
const DRAG = { ids: null, from: null, ck: null };
document.addEventListener('dragstart', e => {
  const row = e.target.closest && e.target.closest('.tr[data-t]');
  const item = !row && e.target.closest && e.target.closest('[draggable][data-k]');
  let ids = [];
  if (row) {
    const tt = row.closest('.tt'), i = +row.dataset.i;
    if (!(SEL.tt === tt && SEL.set.has(i))) SEL.only(tt, i);
    ids = SEL.ids();
    DRAG.from = (tt.dataset.pl || tt.dataset.cpl) && !tt.dataset.sorted ? { pl: tt.dataset.pl, cpl: tt.dataset.cpl, tt, idx: [...SEL.set].sort((a, b) => a - b) } : null;
    $$('.tr.sel').forEach(r => r.classList.add('dragging-src'));
  } else if (item) { ids = itemIds(item.dataset.k, item.dataset.id); DRAG.from = null; DRAG.ck = ['playlist', 'cpl', 'spl'].includes(item.dataset.k) ? item.dataset.ck : null; }
  else return;
  if (!ids.length && !DRAG.ck) { e.preventDefault(); return; }
  DRAG.ids = ids;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', ids.slice(0, 50).map(id => `${L.tracks[id].title} — ${L.tracks[id].artist}`).join('\n'));
  const ghost = byId('drag-ghost');
  ghost.textContent = DRAG.ck ? item.querySelector('.li-t, .card-t').textContent : ids.length === 1 ? L.tracks[ids[0]].title : count(ids.length, 'song');
  e.dataTransfer.setDragImage(ghost, -12, -8);
  hideTip();
});
document.addEventListener('dragend', () => { DRAG.ids = null; DRAG.from = null; DRAG.ck = null; clearDropMarks(); $$('.dragging-src').forEach(n => n.classList.remove('dragging-src')); });
const clearDropMarks = () => $$('.drop, .drop-above, .drop-below, .rp-drop').forEach(n => n.classList.remove('drop', 'drop-above', 'drop-below', 'rp-drop'));
function dropTarget(target, y) {
  const li = target.closest('.li[data-k], .card[data-k]');
  // A playlist dragged onto a folder goes in it; onto the library's empty space, out of its folder.
  if (DRAG.ck && li && li.dataset.k === 'plf') return { kind: 'plf', el: li, name: li.dataset.id };
  if (DRAG.ck && !li && target.closest('#side-list') && PlFolders.of(DRAG.ck)) return { kind: 'unfolder', el: byId('side-list') };
  if (li && ['playlist', 'cpl', 'liked', 'downloads'].includes(li.dataset.k)) return { kind: li.dataset.k, el: li, name: li.dataset.id };
  if (target.closest('#right') && RP.mode === 'queue') return { kind: 'queue', el: byId('rp-body') };
  const row = target.closest('.tr'), tt = row && row.closest('.tt[data-pl], .tt[data-cpl]');
  if (tt && DRAG.from && DRAG.from.tt === tt) { const r = row.getBoundingClientRect(); return { kind: 'reorder', el: row, after: y > r.top + r.height / 2, tt }; }
  return null;
}
document.addEventListener('dragover', e => {
  if (!DRAG.ids) return;
  const t = dropTarget(e.target, e.clientY);
  clearDropMarks();
  if (!t || !t.el) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = t.kind === 'reorder' ? 'move' : 'copy';
  t.el.classList.add(t.kind === 'reorder' ? (t.after ? 'drop-below' : 'drop-above') : t.kind === 'queue' ? 'rp-drop' : 'drop');
});
document.addEventListener('drop', e => {
  if (!DRAG.ids) return;
  const t = dropTarget(e.target, e.clientY), ids = DRAG.ids;
  clearDropMarks();
  if (!t) return;
  e.preventDefault();
  if (t.kind === 'plf') { const f = PlFolders.get(t.name), cur = PlFolders.of(DRAG.ck); if (f && !(cur && cur.id === f.id)) { PlFolders.move(DRAG.ck, f.id); toast(`Moved to ${f.name}`); } }
  else if (t.kind === 'unfolder') { const cur = PlFolders.of(DRAG.ck); PlFolders.move(DRAG.ck, null); if (cur) toast(`Removed from ${cur.name}`); }
  else if (t.kind === 'playlist') { const n = addToPlaylist(t.name, ids); toast(n ? `Added ${n === 1 ? '1 song' : count(n, 'song')} to ${t.name}` : `Already in ${t.name}`); }
  else if (t.kind === 'cpl') { const pl = Collab.get(t.name), n = Collab.add(t.name, ids); toast(n ? `Added ${n === 1 ? '1 song' : count(n, 'song')} to ${pl ? pl.name : 'the playlist'}` : 'Already there'); }
  else if (t.kind === 'liked') setLikedMany(ids, true);
  else if (t.kind === 'downloads') { const n = Off.enqueue(ids.map(id => L.tracks[id].rel)); toast(n ? `Downloading ${count(n, 'song')}` : 'Already downloaded'); }
  else if (t.kind === 'queue') addToQueue(ids);
  else if (t.kind === 'reorder') {
    const ctx = CTX.get(t.tt.dataset.ctx), name = DRAG.from.pl, moving = DRAG.from.idx, target = +t.el.dataset.i + (t.after ? 1 : 0);
    const rest = ctx.ids.map((_, i) => i).filter(i => !moving.includes(i));
    const at = rest.filter(i => i < target).length;
    const order = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    if (DRAG.from.cpl) {
      // Collaborative: one move per song, each placed before whatever follows it in the new order.
      const newIds = order.map(i => ctx.ids[i]);
      moving.slice().reverse().forEach(i => { const id = ctx.ids[i], next = newIds[newIds.indexOf(id) + 1]; Collab.place(DRAG.from.cpl, L.tracks[id].rel, next != null ? L.tracks[next].rel : null); });
      return;
    }
    const rels = U.playlists[name] || [];
    U.playlists[name] = order.map(i => L.tracks[ctx.ids[i]].rel).concat(rels.filter(r => !L.byRel.has(r)));
    window.AX.pushLibrary(name);
    render(view.scrollTop);
  }
});

/* ======================================================================
   7b. Friends, activity, collaborative playlists & private messages
       (data, polling and encryption live in web/app/social.js)
   ====================================================================== */
const { Social, Chat, E2EE, REACTIONS, attachment, attachTrack, attachAlbum, attachArtist, personAvatar, ago, agoText, previewText, Collab, itCollab } = window.AX;
const socialOn = () => !!U.token && feat('social');
const chatOn = () => socialOn() && feat('chat');
const collabOn = () => socialOn() && feat('collab');
const cardOf = name => Social.cards.get(name) || { username: name, display_name: name, avatar: '' };
const firstName = s => String(s || '').split(' ')[0];

function renderSocialButtons() {
  const f = byId('btn-friends'), m = byId('btn-msgs');
  const pt = byId('btn-party-top'); if (pt) pt.hidden = !U.token || !feat('party') || !window.AX.Party;
  if (f) {
    f.hidden = !socialOn();
    f.classList.toggle('on', RP.mode === 'friends');
    const n = (Social.me.incoming || []).length;
    f.querySelector('.badge').textContent = n || '';
  }
  if (m) {
    m.hidden = !chatOn();
    m.classList.toggle('on', !!V.route && V.route.view === 'messages');
    const n = Chat.ready ? Chat.unreadTotal() : (Social.pulse && Social.pulse.unread) || 0;
    m.querySelector('.badge').textContent = n > 99 ? '99+' : n || '';
  }
}
const lastUnread = new Map();
function notifyNewMessages() {
  for (const c of Chat.list) {
    const was = lastUnread.get(c.id) || 0;
    if (c.unread > was && c.preview && !c.preview.mine && !(V.route.view === 'messages' && V.route.params.c === c.id && !document.hidden)) {
      const who = Chat.title(c), text = previewText(c);
      if (document.hidden && S.notify && window.Notification && Notification.permission === 'granted') {
        try { new Notification(who, { body: text, tag: 'axdio-chat-' + c.id, silent: false }); } catch (e) { /* not allowed here */ }
      } else if (!document.hidden) toast(`${who}: ${text}`, { action: 'Reply', onAction: () => go('messages', { c: c.id }) });
    }
    lastUnread.set(c.id, c.unread || 0);
  }
}
function onSocial(what, data) {
  const v = V.route && V.route.view;
  if (what === 'pulse' || what === 'friends') renderSocialButtons();
  if (what === 'friends') { if (RP.mode === 'friends') renderPanel(); if (v === 'friends' || v === 'user') render(view.scrollTop); }
  if (what === 'activity' && RP.mode === 'friends') renderPanel();
  if (what === 'chats') {
    const first = !Chat.seenOnce; Chat.seenOnce = true;
    if (first) Chat.list.forEach(c => lastUnread.set(c.id, c.unread || 0)); else notifyNewMessages();
    renderSocialButtons();
    if (v === 'messages') { drawChatList(); updateThread(); }
  }
  if (what === 'thread' && v === 'messages' && V.route.params.c === data) updateThread();
  if (what === 'e2ee' && (v === 'messages' || v === 'settings')) render(view.scrollTop);
  if (what === 'link-request') linkRequestDialog(data);
}

/* --- Friend Activity (right panel) --- */
function songLine(now, u) {
  if (!now) return '';
  Social.regSong(now, u);
  const t = L.byRel.get(now.rel), title = t ? t.title : now.title, artist = t ? t.artist : now.artist, album = t ? albumOf(t).title : now.album;
  const aid = now.item && now.item.artist_id ? now.item.artist_id : '', asrc = aid && now.item.src ? now.item.src : '';
  const artHtml = artist
    ? `<a class="lnk fa-art ell" data-act="fa-artist" data-artist="${esc(artist)}" data-u="${esc(u || '')}"${asrc ? ` data-src="${esc(asrc)}" data-aid="${esc(aid)}"` : ''}>${esc(artist)}</a>`
    : '';
  return `<div class="fa-song"><a class="lnk" data-act="fa-play" data-rel="${esc(now.rel)}" data-u="${esc(u || '')}">${esc(title)}</a>${artHtml ? `<span class="dot"></span>${artHtml}` : ''}</div>`
    + (album ? `<div class="fa-ctx">${ic('album', 'sm')}<span class="ell">${esc(album)}</span></div>` : '');
}
function renderFriendsPanel(rp) {
  Social.activityOpen = true;
  if (!Social.activityAt || now() - Social.activityAt > 20000) Social.loadActivity();
  const reqs = Social.me.incoming || [], friends = Social.friends();
  let h = `<div class="rp-h"><b>Friend Activity</b><button class="icon-btn" data-act="go" data-view="friends" data-tip="Find friends">${ic('person-add', 'md')}</button><button class="icon-btn" data-act="close-panel" data-tip="Close">${ic('close', 'md')}</button></div><div class="rp-body fa">`;
  if (friends.length && window.AX.Notes) h += window.AX.Notes.strip();
  if (reqs.length) h += `<div class="q-sec"><span>Friend requests</span></div>` + reqs.map(c => `<div class="fa-row req">${personAvatar(c, 'fa-av')}<div class="flex1" data-act="open-user" data-u="${esc(c.username)}"><b class="ell">${esc(c.display_name)}</b><div class="fa-ctx ell">@${esc(c.username)}</div></div><button class="btn light sm" data-act="friend-act" data-a="accept" data-u="${esc(c.username)}">Accept</button><button class="icon-btn" data-act="friend-act" data-a="decline" data-u="${esc(c.username)}" data-tip="Decline">${ic('close', 'sm')}</button></div>`).join('');
  if (!friends.length) {
    h += `<div class="fa-empty">${ic('people')}<b>See what your friends are playing</b><p>Add friends on ${esc(SITE.site_title || 'Axdio')} and their listening shows up here.</p><button class="btn light sm" data-act="go" data-view="friends">Find friends</button></div>`;
  } else {
    const act = new Map(Social.activity.map(a => [a.username, a]));
    const list = Social.activity.length ? Social.activity : friends.map(f => Object.assign({ now: null }, f));
    h += list.map(a => {
      const n = (act.get(a.username) || a).now, live = n && n.live;
      const pty = (act.get(a.username) || a).party;
      return `<div class="fa-row"><div class="fa-av-wrap" data-act="open-user" data-u="${esc(a.username)}">${personAvatar(a, 'fa-av')}${live ? '<span class="live-dot"></span>' : ''}</div><div class="flex1"><div class="fa-top"><b class="ell lnk" data-act="open-user" data-u="${esc(a.username)}">${esc(a.display_name)}</b><span class="fa-t">${live ? `<span class="fa-eq">${EQB}</span>` : n ? ago(n.t * 1000) : ''}</span></div>${n ? songLine(n, a.username) : `<div class="fa-ctx">${a.sharing === false ? 'Not sharing what they play' : 'Nothing played yet'}</div>`}${pty ? `<button class="fa-party" data-act="party-join" data-id="${esc(pty.id)}">${ic('party', 'sm')}<span class="ell">In ${esc(pty.name)} · Join</span></button>` : ''}</div></div>`;
    }).join('');
  }
  const share = Social.me.settings && Social.me.settings.share_activity !== false;
  h += `<p class="list-foot">Friends ${share ? 'can' : "can't"} see what you play. <a class="lnk" data-act="set-tab" data-t="social">Change</a></p></div>`;
  rp.innerHTML = h;
}

/* --- Friends page --- */
const FR = { tab: 'friends', q: '', results: null, seq: 0 };
function personRow(c, buttons, sub) {
  return `<div class="pr-row">${personAvatar(c, 'pr-av')}<div class="flex1" data-act="open-user" data-u="${esc(c.username)}"><div class="t ell">${esc(c.display_name)}</div><div class="s ell">${sub || '@' + esc(c.username)}</div></div><div class="pr-btns">${buttons}</div></div>`;
}
function stateButtons(c, state) {
  const u = esc(c.username), btn = (a, label, cls = 'ghost') => `<button class="btn ${cls} sm" data-act="friend-act" data-a="${a}" data-u="${u}">${label}</button>`;
  if (state === 'friend') return (chatOn() ? `<button class="btn ghost sm" data-act="dm" data-u="${u}">${ic('chat', 'sm')}Message</button>` : '') + `<button class="icon-btn" data-act="friend-more" data-u="${u}" data-tip="More">${ic('more-h')}</button>`;
  if (state === 'incoming') return btn('accept', 'Accept', 'light') + btn('decline', 'Decline');
  if (state === 'outgoing') return btn('cancel', 'Requested');
  if (state === 'blocked') return btn('unblock', 'Unblock');
  return btn('request', `${ic('person-add', 'sm')}Add friend`, 'light');
}
VIEWS.friends = (el, p) => {
  if (!U.token) { el.innerHTML = `<div class="content" style="padding-top:88px">${emptyHtml('people', 'Friends', 'Log in to add friends, see what they play and send them messages.')}<p style="text-align:center"><button class="btn primary" data-act="go" data-view="profile">Log in</button></p></div>`; return; }
  if (!socialOn()) { VIEWS.missing(el); return; }
  if (p.tab) FR.tab = p.tab;
  const inc = Social.me.incoming || [], out = Social.me.outgoing || [], friends = Social.friends();
  const tabs = [['friends', `Friends${friends.length ? ' · ' + friends.length : ''}`], ['requests', `Requests${inc.length ? ' · ' + inc.length : ''}`], ['find', 'Find people']];
  let h = `<div class="content set"><h1 class="page-title">Friends</h1><div class="chips">${tabs.map(([k, l]) => `<button class="chip${FR.tab === k ? ' on' : ''}" data-act="fr-tab" data-t="${k}">${l}</button>`).join('')}</div><div class="pr-list">`;
  if (FR.tab === 'friends') {
    const act = new Map(Social.activity.map(a => [a.username, a.now]));
    h += friends.length ? friends.map(c => { const n = act.get(c.username); const t = n && L.byRel.get(n.rel); return personRow(c, stateButtons(c, 'friend'), n ? `${n.live ? 'Listening to' : 'Played'} ${esc(t ? t.title : n.title)}` : ''); }).join('')
      : `<div class="fa-empty">${ic('people')}<b>No friends yet</b><p>Find people on this server by their name or username.</p><button class="btn light sm" data-act="fr-tab" data-t="find">Find people</button></div>`;
  } else if (FR.tab === 'requests') {
    h += inc.length ? `<div class="set-sec">Waiting for you</div>` + inc.map(c => personRow(c, stateButtons(c, 'incoming'))).join('') : '';
    h += out.length ? `<div class="set-sec">Sent</div>` + out.map(c => personRow(c, stateButtons(c, 'outgoing'))).join('') : '';
    if (!inc.length && !out.length) h += `<p class="muted" style="padding:24px 0">No requests right now.</p>`;
  } else {
    h += `<label class="filter-box" style="width:min(460px,100%);height:44px;margin:4px 0 16px">${ic('search')}<input id="fr-q" placeholder="Search by name or username" autocomplete="off" value="${esc(FR.q)}" style="width:100%"></label><div id="fr-res"></div>`;
  }
  el.innerHTML = h + '</div></div>';
  const q = el.querySelector('#fr-q');
  if (q) {
    const draw = async () => {
      const box = el.querySelector('#fr-res'), s = ++FR.seq; FR.q = q.value.trim();
      if (FR.q.length < 2) { box.innerHTML = `<p class="muted">Type at least two letters.</p>`; return; }
      const users = await Social.search(FR.q).catch(() => []);
      if (s !== FR.seq) return;
      box.innerHTML = users.length ? users.map(c => personRow(c, stateButtons(c, c.state))).join('') : `<p class="muted">No one found. People can hide from search in their settings; you can still add them by their exact username.</p>`;
    };
    q.addEventListener('input', debounce(draw, 250));
    draw(); q.focus();
  }
};

/* --- Someone's profile --- */
VIEWS.user = (el, p) => {
  const u = String(p.u || '').toLowerCase();
  if (!socialOn() || !u) { VIEWS.missing(el); return; }
  if (u === U.username) { go('profile', {}, { replace: true }); return; }
  el.innerHTML = loading();
  const route = V.route;
  Social.profile(u).then(pr => {
    if (V.route !== route) return;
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
    let h = `<div class="vbg"></div><div class="prof-hero">${personAvatar(pr, 'lg')}<div class="flex1"><div class="hero-kind">Profile</div><h1>${esc(pr.display_name)}</h1><div class="hero-line"><span class="muted">@${esc(pr.username)}</span><span class="dot"></span><span>${count(pr.friends || 0, 'friend')}</span>${pr.mutual ? `<span class="dot"></span><span>${count(pr.mutual, 'mutual friend')}</span>` : ''}</div></div></div>`;
    h += `<div class="actions">${state === 'friend' ? '' : stateButtons(pr, state)}${state === 'friend' ? `<button class="pill-btn on" data-act="friend-more" data-u="${esc(pr.username)}">Friends ${ic('down', 'sm')}</button>${chatOn() ? `<button class="pill-btn" data-act="dm" data-u="${esc(pr.username)}">${ic('chat', 'sm')} Message</button>` : ''}` : ''}</div><div class="content">`;
    if (pr.now) {
      Social.regSong(pr.now, pr.username);
      const t = L.byRel.get(pr.now.rel);
      const title = t ? t.title : pr.now.title, artist = t ? t.artist : pr.now.artist, album = t ? albumOf(t).title : pr.now.album;
      const cov = t ? coverUrl(t.rel) : coverUrl(pr.now.cover || pr.now.rel);
      const aid = pr.now.item && pr.now.item.artist_id ? pr.now.item.artist_id : '', asrc = aid && pr.now.item.src ? pr.now.item.src : '';
      const artistHtml = artist
        ? `<a class="lnk" data-act="fa-artist" data-artist="${esc(artist)}" data-u="${esc(pr.username)}"${asrc ? ` data-src="${esc(asrc)}" data-aid="${esc(aid)}"` : ''}>${esc(artist)}</a>`
        : '';
      h += `<section class="sec"><div class="sec-h"><h2>${pr.now.live ? 'Listening now' : 'Last played'}</h2></div><div class="now-card" data-act="fa-play" data-rel="${esc(pr.now.rel)}" data-u="${esc(pr.username)}">${img(cov)}<div class="flex1"><b>${esc(title)}</b><span>${artistHtml}${artistHtml && album ? ' • ' : ''}${esc(album || '')}</span></div>${pr.now.live ? `<span class="fa-eq">${EQB}</span>` : `<span class="muted">${agoText(pr.now.t * 1000)}</span>`}<button class="big-play" style="width:44px;height:44px" aria-label="Play">${ic('play')}</button></div></section>`;
    }
    if (window.AX.Achieve) h += window.AX.Achieve.profileHtml(pr);
    if (window.AX.ChatMedia) h += window.AX.ChatMedia.blendHtml(pr);
    if (topCards.length) h += shelf('Top artists', topCards, { kicker: 'From their listening' });
    if (recent.length) { const ctx = vctx('list', 'user:' + u, `${pr.display_name}'s recent songs`, recent); h += `<section class="sec"><div class="sec-h"><h2>Recently played</h2></div>${tableShell(ctx, { noHead: true })}</section>`; }
    const shared = (pr.playlists || []).map(x => Collab.get(x.id)).filter(Boolean);
    if (shared.length) h += shelf('Playlists you make together', shared.map(itCollab));
    if (state !== 'friend' && !pr.now) h += `<p class="muted" style="padding:24px 0">${state === 'none' ? `Add ${esc(firstName(pr.display_name))} as a friend to see what they listen to.` : state === 'outgoing' ? 'Your friend request is waiting.' : ''}</p>`;
    el.innerHTML = h + '</div>';
    fillTables(el);
    const firstLibTop = (pr.top_artists || []).map(n => L.artistByKey.get(String(n).toLowerCase())).find(a => a && !a.ext && a.trackIds.length);
    const paintSrc = (firstLibTop && firstLibTop.cover) || (pr.top_artists && pr.top_artists[0] && artCovers[pr.top_artists[0]]) || (pr.now && (pr.now.cover || pr.now.rel)) || '';
    if (paintSrc) paint(paintSrc); else if (pr.avatar && S.dynColor) dominant(pr.avatar).then(c => { if (c && V.route === route) view.style.setProperty('--c', tone(c, .32, .25)); });
    measure();
  }).catch(e => { if (V.route === route) el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('person', "Couldn't open this profile", e.message)}</div>`; });
};
function friendMenu(u) {
  const c = cardOf(u);
  return [{ head: c.display_name }, { label: 'View profile', icon: 'person', act: () => go('user', { u }) },
    chatOn() ? { label: 'Message', icon: 'chat', act: () => openDM(u) } : null,
    chatOn() && E2EE.state === 'ready' ? { label: 'Verify security code', icon: 'shield', act: () => safetyDialog(u) } : null,
    { sep: true }, { label: 'Remove friend', icon: 'minus-c', act: async () => { if (await confirmDlg({ title: `Remove ${c.display_name}?`, text: "You'll stop seeing each other's activity. Your chats and shared playlists stay.", ok: 'Remove' })) friendAct('remove', u); } },
    { label: 'Block', icon: 'block', danger: true, act: async () => { if (await confirmDlg({ title: `Block ${c.display_name}?`, text: "They won't be able to find you, add you or message you, and you'll leave each other's collaborative playlists.", ok: 'Block', danger: true })) friendAct('block', u); } }];
}
async function friendAct(a, u) {
  try {
    const st = await Social.act(a, u);
    toast({ request: st === 'friend' ? "You're now friends" : 'Friend request sent', accept: "You're now friends", decline: 'Request declined', cancel: 'Request cancelled', remove: 'Friend removed', block: 'Blocked', unblock: 'Unblocked' }[a]);
    if (FR.tab === 'find' && V.route.view === 'friends') render(view.scrollTop);
  } catch (e) { toast(e.message); }
}
async function openDM(u) {
  try { const c = await Chat.dm(u); go('messages', { c: c.id }); } catch (e) { toast(e.message); }
}
async function openSelfChat() {
  if (E2EE.state !== 'ready') { go('messages'); return; }
  try { const c = await Chat.self(); go('messages', { c: c.id }); } catch (e) { toast(e.message); }
}

/* --- Private messages --- */
const selfAvatar = (cls = '') => `<span class="avatar self-av ${cls}">${ic('bookmark')}</span>`;
const groupAvatar = c => { const o = Chat.others(c).slice(0, 2); return `<span class="gav">${o.map(m => personAvatar(Chat.card(c, m))).join('') || personAvatar({ display_name: '?' })}</span>`; };
const convAvatar = (c, cls = '') => c.kind === 'self' ? selfAvatar(cls) : c.kind === 'dm' ? personAvatar(Chat.card(c, Chat.peer(c)), cls) : `<span class="${cls}">${groupAvatar(c)}</span>`;
function e2eeGate(st) {
  const site = esc(SITE.site_title || 'Axdio');
  if (st === 'unsupported') return `<div class="gate">${ic('lock')}<h1>Private messages need HTTPS</h1><p>Encryption only works on a secure connection. Open ${site} at its https:// address, or ask the server admin to set up HTTPS.</p></div>`;
  if (st === 'none') return `<div class="gate">${ic('lock')}<h1>Private messages</h1><p>Chat with friends and send each other music. Messages are end-to-end encrypted: they're locked on your device and can only be unlocked on the devices of the people in the conversation. The server and its admins only ever see scrambled data.</p>
    <ul><li>${ic('key', 'sm')}Your keys are made on this device and never leave it unprotected.</li><li>${ic('shield', 'sm')}Check a security code with a friend to be sure nobody is in between.</li><li>${ic('devices', 'sm')}Use your recovery key, or approve new devices from this one.</li></ul>
    <button class="btn primary" data-act="e2ee-setup">Turn on private messages</button></div>`;
  if (st === 'locked') return `<div class="gate">${ic('lock')}<h1>Unlock your messages</h1><p>Private messages are set up on another of your devices. Bring your keys to this one to read and send messages here.</p>
    <div class="gate-opts"><button class="gate-opt" data-act="e2ee-link">${ic('devices')}<b>Approve from another device</b><span>Open ${site} on a device where your messages work and confirm a code.</span></button><button class="gate-opt" data-act="e2ee-unlock">${ic('key')}<b>Use your recovery key</b><span>The 32-character key you saved when you turned on private messages.</span></button></div>
    <button class="lnk muted gate-reset" data-act="e2ee-reset">Lost your recovery key and other devices? Start over</button></div>`;
  return `<div class="gate">${ic('lock')}<h1>Loading messages…</h1></div>`;
}
VIEWS.messages = (el, p) => {
  if (!U.token) { el.innerHTML = `<div class="content" style="padding-top:88px">${emptyHtml('chat', 'Messages', 'Log in to message your friends.')}<p style="text-align:center"><button class="btn primary" data-act="go" data-view="profile">Log in</button></p></div>`; return; }
  if (!chatOn()) { VIEWS.missing(el); return; }
  view.classList.add('fixed');
  V.cleanup.push(() => { view.classList.remove('fixed'); Chat.open = ''; THREAD.cid = ''; });
  if (E2EE.state !== 'ready') { el.innerHTML = e2eeGate(E2EE.state); if (E2EE.state === 'off') E2EE.init(); return; }
  el.innerHTML = `<div class="msg-view"><aside class="msg-list"><div class="ml-h"><h1>Messages</h1><div class="ml-acts"><button class="icon-btn" data-act="self-chat" data-tip="Note to Self" aria-label="Note to Self">${ic('bookmark', 'md')}</button><button class="icon-btn" data-act="new-chat" data-tip="New message" aria-label="New message">${ic('edit', 'md')}</button></div></div><div class="ml-body" id="ml-body"></div></aside><section class="msg-thread" id="msg-thread"></section></div>`;
  if (!Chat.ready) Chat.refresh();
  drawChatList();
  THREAD.cid = null;
  updateThread();
};
function drawChatList() {
  const box = byId('ml-body'); if (!box) return;
  box.closest('.msg-view').classList.toggle('none', Chat.ready && !Chat.list.length);
  const cur = V.route.params.c;
  if (!Chat.ready) { box.innerHTML = '<div class="ml-row"><div class="sk" style="width:48px;height:48px;border-radius:50%"></div><div class="flex1"><div class="sk" style="height:14px;width:60%"></div></div></div>'.repeat(4); return; }
  box.innerHTML = (window.AX.Notes ? window.AX.Notes.strip() : '') + (Chat.list.length ? Chat.list.map(c => `<div class="ml-row${c.id === cur ? ' on' : ''}${c.unread ? ' unread' : ''}" data-act="open-chat" data-c="${c.id}">${convAvatar(c, 'ml-av')}<div class="flex1"><div class="ml-top">${c.secret ? `<span class="ml-lock">${ic('lock', 'sm')}</span>` : ''}<b class="ell">${esc(Chat.title(c))}</b><span class="ml-t">${c.preview ? ago(c.preview.ts) : ''}</span></div><div class="ml-sub"><span class="ell">${esc(previewText(c))}</span>${c.unread ? `<span class="ml-badge">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}</div></div></div>`).join('')
    : `<div class="fa-empty">${ic('chat')}<b>No messages yet</b><p>Chat with a friend, make a group, or keep encrypted notes to yourself.</p><div class="btns"><button class="btn light sm" data-act="new-chat">New message</button><button class="btn ghost sm" data-act="self-chat">Note to Self</button></div></div>`);
}
const THREAD = { cid: null, stick: true };
const dayLabel = ms => { const d = new Date(ms), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' }); };
const timeLabel = ms => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const linkify = s => s.replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
function attCard(a) {
  if (a.k === 'missing') {
    const o = a.orig || {};
    if (o.k === 'track') return `<div class="att" data-act="fa-play" data-rel="${esc(o.rel || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(o.sub || '')}" data-at="${a.at || 0}"><div class="att-art">${ic('note')}</div><div class="att-meta"><b class="ell">${esc(a.title || 'Song')}</b><span class="ell">${esc(a.sub || 'Song')}${a.at ? `<span class="att-at">${ic('play', 'sm')}${fmt(a.at)}</span>` : ''}</span></div><button class="att-play" data-act="fa-play" data-rel="${esc(o.rel || '')}" data-title="${esc(a.title || '')}" data-artist="${esc(o.sub || '')}" data-at="${a.at || 0}" aria-label="Play">${ic('play')}</button></div>`;
    if (o.k === 'artist') return `<div class="att round" data-act="fa-artist" data-artist="${esc(a.title || '')}"><div class="att-art">${ic('person')}</div><div class="att-meta"><b class="ell">${esc(a.title || 'Artist')}</b><span class="ell">Artist</span></div></div>`;
    return `<div class="att missing">${ic('note')}<div class="att-meta"><b class="ell">${esc(a.title || 'Something')}</b><span>${esc(a.sub || '')} • not in this library</span></div></div>`;
  }
  const cover = a.k === 'track' ? img(coverUrl(a.t.rel)) : a.k === 'album' ? img(coverUrl(a.al.cover)) : a.k === 'artist' ? img(coverUrl(a.ar.cover)) : plCover(Collab.rels(a.id));
  return `<div class="att${a.k === 'artist' ? ' round' : ''}" data-act="att-open" data-k="${a.k}" data-id="${esc(a.id)}"><div class="att-art">${cover}</div><div class="att-meta"><b class="ell">${esc(a.title)}</b><span class="ell">${esc(a.sub)}${a.at ? `<span class="att-at">${ic('play', 'sm')}${fmt(a.at)}</span>` : ''}</span></div><button class="att-play" data-act="att-play" data-k="${a.k}" data-id="${esc(a.id)}" data-at="${a.at || 0}" aria-label="Play">${ic('play')}</button></div>`;
}
function reactChips(r) {
  if (!r || !r.size) return '';
  const by = new Map();
  r.forEach((e, u) => { if (!by.has(e)) by.set(e, []); by.get(e).push(u); });
  return `<div class="reacts">${[...by].map(([e, us]) => `<span class="rc${us.includes(U.username) ? ' me' : ''}" data-tip="${esc(us.map(u => u === U.username ? 'You' : cardOf(u).display_name).join(', '))}">${e}${us.length > 1 ? `<small>${us.length}</small>` : ''}</span>`).join('')}</div>`;
}
function msgHtml(c, th, m, grouped) {
  const who = Chat.card(c, m.from);
  let inner;
  if (m.deleted) inner = `<div class="bub gone">${m.mine ? 'You unsent a message' : 'Message unsent'}</div>`;
  else if (m.err === 'keys') inner = `<div class="bub gone">${ic('lock', 'sm')} Sent before this device had the right keys</div>`;
  else if (m.err) inner = `<div class="bub gone">${ic('lock', 'sm')} This message can't be decrypted</div>`;
  else {
    const a = attachment(m.body.a), CM = window.AX.ChatMedia;
    inner = (m.body.f && CM ? CM.html(c.id, m) : '') + (a ? attCard(a) : '') + (m.body.t ? `<div class="bub">${linkify(esc(m.body.t))}</div>` : '');
  }
  const tools = m.deleted || m.err ? '' : `<div class="msg-tools"><button data-act="react-menu" data-m="${m.id}" data-tip="React">${ic('smile', 'sm')}</button>${m.mine ? `<button data-act="unsend" data-m="${m.id}" data-tip="Unsend">${ic('trash', 'sm')}</button>` : ''}</div>`;
  return `<div class="msg${m.mine ? ' mine' : ''}${grouped ? ' grouped' : ''}" data-m="${m.id}">${m.mine ? '' : grouped ? '<span class="mt-av"></span>' : personAvatar(who, 'mt-av')}<div class="msg-col">${!m.mine && !grouped && c.kind === 'group' ? `<div class="msg-who">${esc(who.display_name)}</div>` : ''}<div class="msg-line">${m.mine ? tools : ''}<div class="msg-body">${inner}</div>${m.mine ? '' : tools}</div>${reactChips(th.reacts.get(m.id))}${m.trust === 'unknown' && !m.err ? '<span class="unv" data-tip="Signed with a key this device has never seen, so it can\'t confirm who sent it">Unverified sender</span>' : ''}</div><span class="msg-time">${timeLabel(m.ts)}</span></div>`;
}
function msgsHtml(c, th) {
  if (!th.loaded) return '<div class="mt-loading"><span class="spin-sm"></span></div>';
  let h = th.more ? `<div class="mt-older"><button class="btn ghost sm" data-act="chat-older">Load earlier messages</button></div>` : `<div class="mt-start">${convAvatar(c, 'mt-start-av')}<h2>${esc(Chat.title(c))}</h2><p>${ic('lock', 'sm')} ${c.kind === 'self' ? 'End-to-end encrypted. Only your devices can read these notes.' : `Messages here are end-to-end encrypted. Only ${c.kind === 'dm' ? 'the two of you' : 'the people in this group'} can read them.`}</p></div>`;
  let prevFrom = '', prevTs = 0, prevDay = '', lostRun = 0;
  const flush = () => { if (lostRun) { h += `<div class="mt-note">${ic('lock', 'sm')} ${count(lostRun, 'earlier message')} can't be read on this device</div>`; lostRun = 0; } };
  for (const m of th.msgs) {
    if (m.expires && m.expires <= Date.now()) continue;
    if (m.err === 'keys') { lostRun++; continue; }
    flush();
    const day = new Date(m.ts).toDateString();
    if (day !== prevDay) { h += `<div class="mt-day">${dayLabel(m.ts)}</div>`; prevDay = day; prevFrom = ''; }
    h += msgHtml(c, th, m, m.from === prevFrom && m.ts - prevTs < 5 * 60e3);
    prevFrom = m.from; prevTs = m.ts;
  }
  flush();
  if (c.kind === 'dm') {
    const peer = Chat.peer(c), mine = th.msgs.filter(m => m.mine && !m.deleted), last = mine[mine.length - 1];
    if (last && th.msgs[th.msgs.length - 1] === last && (c.reads || {})[peer] >= last.seq) h += `<div class="mt-seen">Seen</div>`;
  }
  return h + (window.AX.ChatMedia ? window.AX.ChatMedia.pendingHtml(c.id) : '');
}
async function threadBanner(c) {
  const bits = [];
  for (const m of Chat.others(c)) {
    const pin = await E2EE.pin(m);
    if (pin && pin.changed && !pin.changed.seen) bits.push(`<div class="mt-warn">${ic('shield', 'sm')}<span class="flex1">${esc(Chat.card(c, m).display_name)}'s security code changed. This happens when they reset their keys${pin.changed.wasVerified ? ', and you had verified the old one' : ''}.</span><button class="btn ghost sm" data-act="safety" data-u="${esc(m)}">Check</button>${pin.changed.wasVerified ? '' : `<button class="btn ghost sm" data-act="code-seen" data-u="${esc(m)}">OK</button>`}</div>`);
  }
  const problem = await Chat.sendProblem(c);
  if (problem && problem !== 'locked' && !bits.length && !(c.st && c.st.quiet)) bits.push(`<div class="mt-warn">${ic('lock', 'sm')}<span class="flex1">${esc(problem)}</span></div>`);
  return { html: bits.join(''), problem };
}
async function updateThread() {
  const box = byId('msg-thread'); if (!box) return;
  const cid = V.route.params.c || '';
  Chat.open = cid;
  // In a narrow panel only one of the list and the chat shows (desktop.css); a chat that's gone leaves the list.
  box.closest('.msg-view').classList.toggle('open', !!cid && (!Chat.ready || Chat.byId.has(cid)));
  if (!cid) {
    THREAD.cid = '';
    box.innerHTML = `<div class="mt-empty">${ic('lock')}<h2>Your messages</h2><p>End-to-end encrypted chats with friends, or private notes to yourself. Only the people in a conversation can read it — not the server, and not its admins.</p><div class="btns"><button class="btn light" data-act="new-chat">New message</button><button class="btn ghost" data-act="self-chat">${ic('bookmark', 'sm')} Note to Self</button></div></div>`;
    return;
  }
  const c = Chat.byId.get(cid);
  if (!c) { box.innerHTML = Chat.ready ? `<div class="mt-empty">${ic('chat')}<h2>This conversation isn't available</h2></div>` : '<div class="mt-loading"><span class="spin-sm"></span></div>'; return; }
  const th = Chat.thread(cid);
  if (THREAD.cid !== cid) {
    THREAD.cid = cid; THREAD.stick = true;
    const head = c.kind === 'self'
      ? `<div class="mt-who static">${convAvatar(c, 'mt-hav')}<div><b id="mt-title"></b><span>Private • encrypted on your devices</span></div></div><span class="flex1"></span>`
      : c.kind === 'dm'
        ? `<div class="mt-who" data-act="open-user" data-u="${esc(Chat.peer(c))}">${convAvatar(c, 'mt-hav')}<div><b id="mt-title"></b><span>@${esc(Chat.peer(c))}</span></div></div><span class="flex1"></span>${E2EE.state === 'ready' ? `<button class="icon-btn" data-act="safety" data-u="${esc(Chat.peer(c))}" data-tip="Verify security code">${ic('shield', 'md')}</button>` : ''}`
        : `<div class="mt-who" data-act="group-info">${convAvatar(c, 'mt-hav')}<div><b id="mt-title"></b><span id="mt-sub"></span></div></div><span class="flex1"></span><button class="icon-btn" data-act="group-info" data-tip="Group info">${ic('group', 'md')}</button>`;
    box.innerHTML = `<div class="mt-h"><button class="icon-btn mt-back" data-act="chat-back" data-tip="All messages" aria-label="All messages">${ic('back', 'md')}</button>${head}<button class="icon-btn" data-act="chat-more" data-tip="More">${ic('more-h', 'md')}</button></div><div class="mt-banner" id="mt-banner"></div><div class="mt-body" id="mt-body"></div>`
      + `<form class="composer" id="composer"><button type="button" class="icon-btn" data-act="chat-attach" data-tip="Share what's playing" aria-label="Share what's playing">${ic('note')}</button>${window.AX.ChatMedia ? window.AX.ChatMedia.buttons('icon-btn') : ''}<textarea id="mt-input" rows="1" maxlength="4000" placeholder="Message"></textarea><button class="send" type="submit" aria-label="Send">${ic('send')}</button></form>`;
    const body = byId('mt-body'), input = byId('mt-input'), form = byId('composer');
    if (window.AX.ChatMedia) window.AX.ChatMedia.mount(form, cid, box);
    // Turning an iPad, opening a side panel or the keyboard: stay at the newest message. A resize scrolls the list by
    // itself too, so a scroll only counts as the reader's once the size is the one last seen.
    let size = '';
    const sizeNow = () => body.clientWidth + 'x' + body.clientHeight;
    new ResizeObserver(() => { size = sizeNow(); if (THREAD.stick) body.scrollTop = body.scrollHeight; }).observe(body);
    body.addEventListener('scroll', () => {
      if (size && size !== sizeNow()) return;
      THREAD.stick = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
      if (body.scrollTop < 60 && th.more && th.loaded) { const h0 = body.scrollHeight; Chat.older(cid).then(() => { body.scrollTop = body.scrollHeight - h0 + body.scrollTop; }); }
    }, { passive: true });
    const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const text = input.value;
      if (!text.trim()) return;
      input.value = ''; grow(); THREAD.stick = true;
      try { await Chat.send(cid, text); } catch (err) { toast(err.message); input.value = text; grow(); }
    });
    const draft = sessionStorage.getItem('axdio_draft_' + cid);
    if (draft) { input.value = draft; grow(); }
    input.addEventListener('input', debounce(() => sessionStorage.setItem('axdio_draft_' + cid, input.value), 300));
    form.addEventListener('submit', () => sessionStorage.removeItem('axdio_draft_' + cid));
    input.focus();
    if (!th.loaded) Chat.load(cid).catch(e => toast(e.message));
  }
  byId('mt-title').textContent = Chat.title(c);
  const sub = byId('mt-sub'); if (sub) sub.textContent = count(c.st.members.length, 'member');
  byId('mt-input').placeholder = c.kind === 'self' ? 'Write a note to yourself…' : `Message ${c.kind === 'dm' ? firstName(Chat.title(c)) : Chat.title(c)}`;
  const body = byId('mt-body');
  body.innerHTML = msgsHtml(c, th);
  if (window.AX.ChatMedia) window.AX.ChatMedia.hydrate(body);
  if (THREAD.stick) body.scrollTop = body.scrollHeight;
  const { html, problem } = await threadBanner(c);
  if (THREAD.cid !== cid) return;
  byId('mt-banner').innerHTML = (window.AX.ChatMedia ? window.AX.ChatMedia.banner(c) : '') + html;
  const input = byId('mt-input');
  input.disabled = !!problem; byId('composer').classList.toggle('off', !!problem);
  if (th.loaded) Chat.markRead(cid);
}
function chatExtras(c) {
  const CM = window.AX.ChatMedia;
  const secret = c.kind === 'dm' && !c.secret && E2EE.state === 'ready' ? [{ label: 'Start a secret chat', icon: 'lock', act: async () => { try { const s = await Chat.secret(Chat.peer(c)); go('messages', { c: s.id }); } catch (e) { toast(e.message); } } }] : [];
  return secret.concat(CM ? [{ label: c.ttl ? `Disappearing messages: ${CM.ttlName(c.ttl)}` : 'Disappearing messages', icon: 'timer', act: () => CM.ttlDialog(c.id) },
    feat('party') && window.AX.Party ? { label: 'Start a listening party here', icon: 'party', act: () => CM.partyInvite(c.id) } : null] : []);
}
function chatMenu(c) {
  if (c.kind === 'self') {
    const CM = window.AX.ChatMedia;
    return [CM ? { label: c.ttl ? `Disappearing messages: ${CM.ttlName(c.ttl)}` : 'Disappearing messages', icon: 'timer', act: () => CM.ttlDialog(c.id) } : null,
      { sep: true },
      { label: 'Clear chat', icon: 'trash', act: async () => { if (await confirmDlg({ title: 'Clear Note to Self?', text: 'Your notes disappear from all your devices.', ok: 'Clear' })) { await Chat.hide(c.id); go('messages'); } } }];
  }
  if (c.kind === 'dm') {
    const peer = Chat.peer(c);
    return [{ label: 'View profile', icon: 'person', act: () => go('user', { u: peer }) }, E2EE.state === 'ready' ? { label: 'Verify security code', icon: 'shield', act: () => safetyDialog(peer) } : null, ...chatExtras(c), { sep: true },
      { label: 'Clear chat', icon: 'trash', act: async () => { if (await confirmDlg({ title: 'Clear this chat?', text: 'The messages disappear from your devices. The other person keeps their copy.', ok: 'Clear' })) { await Chat.hide(c.id); go('messages'); } } },
      { label: 'Block', icon: 'block', danger: true, act: async () => { if (await confirmDlg({ title: `Block ${Chat.title(c)}?`, text: "They won't be able to message you or find you.", ok: 'Block', danger: true })) friendAct('block', peer); } }];
  }
  const admin = c.st.admin === U.username;
  return [{ label: 'Group info', icon: 'group', act: () => groupInfoDialog(c.id) }, { label: 'Rename group', icon: 'edit', act: () => renameGroupDlg(c.id) }, { label: 'Add people', icon: 'person-add', act: () => addPeopleDlg(c.id) }, ...chatExtras(c), { sep: true },
    { label: 'Clear chat', icon: 'trash', act: async () => { if (await confirmDlg({ title: 'Clear this chat?', text: 'The messages disappear from your devices. Everyone else keeps theirs.', ok: 'Clear' })) { await Chat.hide(c.id); go('messages'); } } },
    { label: 'Leave group', icon: 'logout', danger: true, act: async () => { if (await confirmDlg({ title: 'Leave this group?', text: admin ? "You're the admin; the next person who joined becomes admin." : "You won't get its messages anymore.", ok: 'Leave', danger: true })) { await Chat.leave(c.id); go('messages'); } } }];
}
function friendPicker({ title, ok, exclude = [], multi = true, withName = false, allowSelf = false }) {
  const friends = Social.friends().filter(f => !exclude.includes(f.username));
  if (!friends.length && !allowSelf) { toast(exclude.length ? 'All your friends are already here' : 'Add friends first'); if (!exclude.length) go('friends', { tab: 'find' }); return Promise.resolve(null); }
  const selfBtn = allowSelf ? `<button type="button" class="pick pick-self" data-pick-self>${selfAvatar('pr-av')}<span class="flex1"><b>Note to Self</b><small>Encrypted messages &amp; files just for you</small></span></button>` : '';
  return modal({ title, ok: friends.length ? ok : null,
    body: `${selfBtn}${friends.length ? `<label class="filter-box" style="width:100%;height:40px;margin-bottom:12px">${ic('search')}<input id="fp-q" placeholder="Search friends" autocomplete="off" style="width:100%"></label><div class="pick-list">${friends.map(f => `<label class="pick" data-n="${esc(norm(f.display_name + ' ' + f.username))}"><input type="${multi ? 'checkbox' : 'radio'}" name="pick" value="${esc(f.username)}">${personAvatar(f, 'pr-av')}<span class="flex1"><b>${esc(f.display_name)}</b><small>@${esc(f.username)}</small></span><span class="pick-box">${ic('check', 'sm')}</span></label>`).join('')}</div>${withName ? '<div id="fp-name-wrap" hidden><label class="lbl" for="fp-name">Group name (optional)</label><input class="field" id="fp-name" maxlength="100" placeholder="Name this group"></div>' : ''}<div class="form-err" id="fp-err"></div>` : '<p class="muted" style="font-size:13px;margin-top:4px">Add friends to start a direct chat or group.</p>'}`,
    init: (w, done) => {
      const sb = w.querySelector('[data-pick-self]');
      if (sb) sb.addEventListener('click', () => done({ self: true }));
      const q = w.querySelector('#fp-q');
      if (q) {
        q.addEventListener('input', () => { const n = norm(q.value); w.querySelectorAll('.pick[data-n]').forEach(p => { p.hidden = !!n && !p.dataset.n.includes(n); }); });
        w.addEventListener('change', () => { const wrap = w.querySelector('#fp-name-wrap'); if (wrap) wrap.hidden = w.querySelectorAll('.pick input:checked').length < 2; });
        q.focus();
      }
    },
    value: w => {
      const picked = [...w.querySelectorAll('.pick input:checked')].map(i => i.value);
      if (!picked.length) { w.querySelector('#fp-err').textContent = 'Choose at least one friend.'; return undefined; }
      return { users: picked, name: (w.querySelector('#fp-name') || {}).value || '' };
    } });
}
async function newChatDialog() {
  if (E2EE.state !== 'ready') { go('messages'); return; }
  const r = await friendPicker({ title: 'New message', ok: 'Chat', withName: true, allowSelf: true });
  if (!r) return;
  if (r.self) { await openSelfChat(); return; }
  try {
    if (r.users.length === 1) { await openDM(r.users[0]); return; }
    const c = await Chat.group(r.users, r.name.trim());
    go('messages', { c: c.id });
  } catch (e) { toast(e.message); }
}
async function sendToDialog(att) {
  if (!chatOn()) return;
  if (E2EE.state !== 'ready') { toast('Turn on private messages first'); go('messages'); return; }
  const convs = Chat.list.slice(0, 8);
  const hasSelf = convs.some(c => c.kind === 'self');
  const friends = Social.friends().filter(f => !convs.some(c => c.kind === 'dm' && Chat.peer(c) === f.username));
  const row = (key, avatar, name, sub) => `<label class="pick"><input type="checkbox" value="${esc(key)}">${avatar}<span class="flex1"><b>${esc(name)}</b><small>${esc(sub)}</small></span><span class="pick-box">${ic('check', 'sm')}</span></label>`;
  const a = attachment(att);
  const picked = await modal({ title: 'Send to…', ok: 'Send',
    body: `${a ? attCard(a) : ''}<div class="pick-list" style="margin-top:12px">${hasSelf ? '' : row('self', selfAvatar('pr-av'), 'Note to Self', 'Private encrypted notes')}${convs.map(c => row('c:' + c.id, convAvatar(c, 'pr-av'), Chat.title(c), c.kind === 'self' ? 'Private notes' : c.kind === 'dm' ? 'Chat' : 'Group')).join('')}${friends.map(f => row('u:' + f.username, personAvatar(f, 'pr-av'), f.display_name, '@' + f.username)).join('')}</div><label class="lbl" for="st-msg">Add a message (optional)</label><input class="field" id="st-msg" maxlength="1000" placeholder="Say something about it"><div class="form-err" id="st-err"></div>`,
    value: w => {
      const keys = [...w.querySelectorAll('.pick input:checked')].map(i => i.value);
      if (!keys.length) { w.querySelector('#st-err').textContent = 'Choose who to send it to.'; return undefined; }
      return { keys, text: w.querySelector('#st-msg').value };
    } });
  if (!picked) return;
  let sent = 0;
  for (const k of picked.keys) {
    try {
      const cid = k === 'self' ? (await Chat.self()).id : k.startsWith('c:') ? k.slice(2) : (await Chat.dm(k.slice(2))).id;
      await Chat.send(cid, picked.text, { a: att });
      sent++;
    } catch (e) { toast(e.message); }
  }
  if (sent) toast(sent === 1 ? 'Sent' : `Sent to ${sent} chats`);
}
async function groupInfoDialog(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const admin = c.st.admin;
  modal({ title: Chat.title(c), ok: null,
    body: `<p class="muted" style="margin-bottom:12px">${count(c.st.members.length, 'member')} • end-to-end encrypted</p><div class="pick-list">${c.st.members.map(m => { const card = Chat.card(c, m); return `<div class="pick static">${personAvatar(card, 'pr-av')}<span class="flex1"><b>${esc(m === U.username ? 'You' : card.display_name)}</b><small>${m === admin ? 'Admin' : '@' + esc(m)}</small></span>${m !== U.username && E2EE.state === 'ready' ? `<button class="icon-btn" data-gi="safety" data-u="${esc(m)}" data-tip="Verify security code">${ic('shield', 'sm')}</button>` : ''}${admin === U.username && m !== U.username ? `<button class="icon-btn" data-gi="remove" data-u="${esc(m)}" data-tip="Remove from group">${ic('minus-c', 'sm')}</button>` : ''}</div>`; }).join('')}</div><div class="btns" style="justify-content:flex-start"><button class="btn ghost sm" data-gi="add">${ic('person-add', 'sm')}Add people</button><button class="btn ghost sm" data-gi="rename">${ic('edit', 'sm')}Rename</button><span class="flex1"></span><button class="btn danger sm" data-gi="leave">Leave group</button></div>`,
    init: (w, done) => w.addEventListener('click', async e => {
      const b = e.target.closest('[data-gi]'); if (!b) return;
      const a = b.dataset.gi, u = b.dataset.u;
      done(null);
      if (a === 'safety') safetyDialog(u);
      else if (a === 'add') addPeopleDlg(cid);
      else if (a === 'rename') renameGroupDlg(cid);
      else if (a === 'remove') { if (await confirmDlg({ title: `Remove ${cardOf(u).display_name}?`, text: "They won't see new messages. The group gets a new key.", ok: 'Remove', danger: true })) Chat.removeMember(cid, u).catch(er => toast(er.message)); }
      else if (a === 'leave') { if (await confirmDlg({ title: 'Leave this group?', ok: 'Leave', danger: true })) { await Chat.leave(cid); go('messages'); } }
    }) });
}
async function addPeopleDlg(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const r = await friendPicker({ title: 'Add people', ok: 'Add', exclude: c.st.members });
  if (!r) return;
  for (const u of r.users) { try { await Chat.addMember(cid, u); } catch (e) { toast(e.message); } }
}
async function renameGroupDlg(cid) {
  const c = Chat.byId.get(cid); if (!c) return;
  const name = await promptDlg({ title: 'Rename group', value: c.st.name || '', label: 'Group name', placeholder: 'Name this group' });
  if (name) Chat.rename(cid, name).then(() => toast('Group renamed')).catch(e => toast(e.message));
}
function reactMenu(b) {
  const cid = V.route.params.c, mid = b.dataset.m, mine = ((Chat.thread(cid).reacts.get(mid) || new Map()).get(U.username));
  closeMenus();
  const r = b.getBoundingClientRect(), m = document.createElement('div');
  m.className = 'cm react-pop';
  m.innerHTML = REACTIONS.map(e => `<button class="${e === mine ? 'on' : ''}" data-e="${e}">${e}</button>`).join('');
  document.body.appendChild(m);
  m.style.left = clamp(r.left - m.offsetWidth / 2 + r.width / 2, 8, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = (r.top - m.offsetHeight - 6) + 'px';
  MENUS.push(m);
  m.addEventListener('click', e => { const x = e.target.closest('[data-e]'); if (!x) return; closeMenus(); Chat.react(cid, mid, x.dataset.e).catch(er => toast(er.message)); });
}
async function safetyDialog(user) {
  if (E2EE.state !== 'ready') return;
  const sn = await E2EE.safetyNumber(user), pin = await E2EE.pin(user), name = cardOf(user).display_name;
  if (!sn) { toast(`${name} hasn't turned on private messages yet`); return; }
  const rows = sn.split(' ');
  const ok = await modal({ title: 'Verify security code', ok: pin.verified ? 'Clear verification' : 'Mark as verified', cancel: 'Close',
    body: `<p>Compare these numbers with the ones on ${esc(name)}'s screen, in person or on a call. If they match, nobody has swapped the keys that protect your conversations.</p><div class="sn">${[0, 4, 8].map(i => `<div>${rows.slice(i, i + 4).map(g => `<span>${g}</span>`).join('')}</div>`).join('')}</div>${pin.verified ? `<p class="sn-ok">${ic('shield', 'sm')} You've verified ${esc(name)}</p>` : ''}` });
  if (!ok) return;
  await E2EE.setPin(user, pin.verified ? { verified: false } : { verified: true, changed: pin.changed ? Object.assign({}, pin.changed, { ok: true, seen: true }) : undefined });
  toast(pin.verified ? 'Verification cleared' : `${name} is verified`);
  if (V.route.view === 'messages') { THREAD.cid = null; updateThread(); }
}
const PRESENCE_STEPS = `<ol class="steps"><li><b>Get Python</b> if the computer doesn't have it yet. It's free at <a href="https://www.python.org/downloads/" target="_blank" rel="noopener">python.org</a>.</li><li><b>Download the helper</b> on the computer where you use the Discord app. It's made for your account.</li><li><b>Open it once.</b> On Windows, double-click it. On a Mac or Linux, run <code>python3 ~/Downloads/axdio-discord.py</code> in Terminal. A window says when it's done.</li></ol><p class="steps-done">That's all. It runs in the background and starts by itself whenever you sign in to the computer. While Discord is open, your status shows the song, artist, album, artwork and time left.</p>`;
function presenceDialog() {
  let info = null;
  modal({ title: 'Show what you play on Discord', ok: null,
    body: `<p>Discord only lets programs on your own computer change your status, so this uses a small helper.</p>${PRESENCE_STEPS}<p class="muted" id="pr-state" style="font-size:13px"></p><div class="btns"><button class="btn primary" data-pr="get">${ic('dl', 'sm')}Download the helper</button></div><p class="muted" style="font-size:12.5px;margin:12px 0 0">If double-clicking opens it in a text editor, right-click it and choose Open with › Python. Turning this off removes the helper from your computer the next time it checks in. Discord's phone apps can't show this status.</p>`,
    init: w => {
      const state = w.querySelector('#pr-state');
      presenceInfo().then(d => { info = d; state.textContent = d.enabled ? (d.seen ? `Your helper last checked in ${agoText(d.seen * 1000).toLowerCase()}.` : "Your helper hasn't checked in yet.") : ''; }).catch(() => {});
      w.addEventListener('click', async e => {
        if (!e.target.closest('[data-pr="get"]')) return;
        try { await presenceSetup(); toast('Helper downloaded. Open it once to finish.'); state.textContent = 'Waiting for your helper to start…'; if (V.route.view === 'settings') render(view.scrollTop); }
        catch (ex) { toast(ex.message); }
      });
    } });
}
function recoveryKeyDialog(rk, first) {
  return modal({ title: first ? 'Save your recovery key' : 'Your recovery key', ok: first ? 'Done' : 'Close', cancel: null,
    body: `<p>${first ? "Private messages are on. " : ''}This key unlocks your messages on a new device if none of your other devices are around to approve it. Nobody else has it, not even the server's admins, so it can't be recovered if you lose it.</p><div class="rk">${esc(rk.slice(0, 19))}<br>${esc(rk.slice(20))}</div><div class="btns" style="justify-content:flex-start;margin:12px 0 0"><button class="btn ghost sm" data-rk="copy">${ic('copy', 'sm')}Copy</button><button class="btn ghost sm" data-rk="save">${ic('dl', 'sm')}Save as file</button></div><p class="muted" style="font-size:13px;margin-top:16px">Keep it somewhere safe, like a password manager. Anyone with this key and your password could read your messages.</p>${first ? '<label class="chk"><input type="checkbox" id="rk-ok"> I saved my recovery key</label><div class="form-err" id="rk-err"></div>' : ''}`,
    init: w => w.addEventListener('click', e => {
      const b = e.target.closest('[data-rk]'); if (!b) return;
      if (b.dataset.rk === 'copy') navigator.clipboard.writeText(rk).then(() => toast('Recovery key copied')).catch(() => toast("Couldn't copy it"));
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`${SITE.site_title || 'Axdio'} recovery key for @${U.username}\n\n${rk}\n\nKeep this private. It unlocks your private messages on a new device.\n`], { type: 'text/plain' })); a.download = `${(SITE.site_title || 'axdio').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-recovery-key.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    }),
    value: w => { const c = w.querySelector('#rk-ok'); if (c && !c.checked) { w.querySelector('#rk-err').textContent = 'Save the key first, then tick the box.'; return undefined; } return true; } });
}
async function e2eeSetup(reset) {
  try { const rk = await E2EE.setup(reset); await recoveryKeyDialog(rk, true); toast('Private messages are on'); render(0); }
  catch (e) { toast(e.message); }
}
function unlockDialog() {
  let busy = false;
  modal({ title: 'Unlock with your recovery key', ok: 'Unlock', body: `<p>Enter the recovery key you saved when you turned on private messages.</p><input class="field mono" id="rk-in" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" autocapitalize="characters"><div class="form-err" id="rk-err"></div>`,
    init: (w, done) => { w.querySelector('#rk-in').focus(); w._done = done; },
    value: w => {
      if (busy) return undefined;
      busy = true; w.querySelector('#rk-err').textContent = '';
      E2EE.unlock(w.querySelector('#rk-in').value).then(() => { w._done(true); toast('Messages unlocked'); render(0); }).catch(e => { busy = false; w.querySelector('#rk-err').textContent = e.message; });
      return undefined;
    } });
}
async function linkDialog() {
  let p;
  try { p = await E2EE.requestLink(); } catch (e) { toast(e.message); return; }
  let timer = 0, open = true;
  const result = modal({ title: 'Approve from another device', ok: null,
    body: `<p>On a device where your messages already work, open ${esc(SITE.site_title || 'Axdio')}. A prompt appears there; approve it if it shows this code:</p><div class="link-code">${esc(p.code)}</div><p class="muted link-wait"><span class="spin-sm"></span> Waiting for approval…</p>`,
    init: (w, done) => {
      const tick = async () => {
        if (!open) return;
        try {
          const st = await E2EE.checkLink();
          if (st === 'approved') { done(true); toast('Messages unlocked'); render(0); return; }
          if (st !== 'pending') { w.querySelector('.link-wait').textContent = st === 'denied' ? 'The request was declined.' : 'The request expired. Close this and try again.'; return; }
        } catch (e) { w.querySelector('.link-wait').textContent = e.message; return; }
        timer = setTimeout(tick, 2000);
      };
      timer = setTimeout(tick, 2000);
    } });
  await result;
  open = false; clearTimeout(timer); E2EE.cancelLink();
}
function linkRequestDialog(l) {
  modal({ title: 'Link a new device?', ok: 'Approve', cancel: 'Decline', danger: false,
    body: `<p><b>${esc(l.device || 'A device')}</b> wants to read and send your private messages. Only approve it if you're signing in there yourself and it shows this code:</p><div class="link-code">${esc(l.code)}</div><p class="muted" style="font-size:13px">If you didn't ask for this, decline and change your password.</p>` })
    .then(ok => (ok ? E2EE.approve(l).then(() => toast('Device approved')) : E2EE.deny(l).then(() => toast('Request declined'))).catch(e => toast(e.message)));
}

/* --- Collaborative playlists --- */
function peopleLine(p) {
  const names = [p.owner, ...p.collaborators];
  const cards = names.map(n => Collab.person(p, n));
  const label = names.map(n => n === U.username ? 'You' : firstName(Collab.person(p, n).display_name));
  const text = label.length <= 3 ? label.join(label.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1') : `${label.slice(0, 2).join(', ')} and ${label.length - 2} others`;
  return `<span class="stack">${cards.slice(0, 4).map(c => personAvatar(c)).join('')}</span><b>${esc(text)}</b>`;
}
VIEWS.cpl = (el, p) => {
  if (!L.ready) { el.innerHTML = loading(); return; }
  const pl = Collab.get(p.id);
  if (!pl) { el.innerHTML = `<div class="content" style="padding-top:100px">${emptyHtml('people', "This playlist isn't available", 'It may have been deleted, or you were taken off it.')}</div>`; if (collabOn()) Collab.refresh(); return; }
  const ids = Collab.ids(pl.id), rels = pl.tracks.map(t => t.r), owner = Collab.owns(pl), srt = PlSort.get('cpl:' + pl.id);
  const ctx = vctx('playlist', 'cpl:' + pl.id, pl.name, PlSort.apply(ids, srt), 'cpl:' + pl.id);
  ctx.cplId = pl.id;
  const byRel = new Map(pl.tracks.map(t => [t.r, t]));
  const line = `${peopleLine(pl)}<span class="dot"></span><span class="muted">${count(ids.length, 'song')}</span>`;
  let h = '<div class="vbg"></div>' + vhead(pl.name, ctx) + heroHtml({ kind: 'Collaborative playlist', cover: plCover(rels), title: pl.name, line, editable: owner ? 'cpl-rename' : '' })
    + `<div class="actions">${ids.length ? playBtn(ctx) + shufBtn() : ''}${dlBtn(ctx)}${owner ? `<button class="act-btn" data-act="cpl-invite" data-tip="Invite friends">${ic('person-add')}</button>` : ''}${moreBtn('cpl', pl.id)}<span class="flex1"></span>${ids.length > 8 ? `<label class="filter-box">${ic('search')}<input id="pl-filter" placeholder="Search in playlist" autocomplete="off"></label>` : ''}${ids.length > 1 ? `<button class="sort-btn" data-act="pl-sort" data-tip="Sort the songs on this page">${PlSort.label(srt)}${ic('down', 'sm')}</button>` : ''}</div><div class="content">`;
  if (ids.length) h += tableShell(ctx, { cpl: pl.id, sorted: !!srt, by: t => { const it = byRel.get(t.rel); const c = it && Collab.person(pl, it.by); return c ? `<span class="added-by" data-tip="Added by ${esc(it.by === U.username ? 'you' : c.display_name)}">${personAvatar(c)}</span>` : ''; } });
  h += `<section class="sec"><div class="sec-h"><div><h2>${ids.length ? 'Recommended' : 'Add the first songs'}</h2>${ids.length ? '<div class="kicker" style="margin-top:4px">Based on what\'s in this playlist</div>' : ''}</div></div><label class="filter-box" style="width:min(420px,100%);height:40px;margin-bottom:12px">${ic('search')}<input id="pl-find" placeholder="Search for songs to add" autocomplete="off" style="width:100%"></label><div id="pl-rec"></div></section>`;
  el.innerHTML = h + '</div>';
  fillTables(el);
  if (ids.length) paint(L.tracks[ids[0]].rel);
  const recBox = el.querySelector('#pl-rec'), find = el.querySelector('#pl-find');
  const drawRec = () => {
    const q = find.value.trim();
    const have = new Set(rels);
    const recIds = q ? (searchAll(q) || { songs: [] }).songs.slice(0, 20)
      : ids.length ? uniq(ids.slice(-6).flatMap(id => AXradio(id))).filter(id => !have.has(L.tracks[id].rel)).slice(0, 10) : shuffled(L.tracks.filter(t => !t.radio && !t.pod).map(t => t.id), rng(dayKey())).slice(0, 10);
    const rc = vctx('list', 'rec:cpl:' + pl.id, 'Recommended', recIds);
    recBox.innerHTML = recIds.length ? tableShell(rc, { noHead: true, add: true }) : '<p class="muted">No matches.</p>';
    fillTables(recBox);
  };
  find.addEventListener('input', debounce(drawRec, 150));
  drawRec();
  const filter = el.querySelector('#pl-filter');
  if (filter) filter.addEventListener('input', debounce(() => filterTable(el.querySelector('.tt'), filter.value), 120));
};
async function inviteDialog({ personal, cid }) {
  const pl = cid ? Collab.get(cid) : null;
  const r = await friendPicker({ title: personal ? `Make “${personal}” collaborative` : 'Invite friends', ok: 'Invite', exclude: pl ? [pl.owner, ...pl.collaborators] : [] });
  if (!r) return;
  try {
    if (personal) { const p = await Collab.fromPersonal(personal, r.users); toast('Your friends can now add songs too'); go('cpl', { id: p.id }, { replace: V.route.view === 'playlist' }); }
    else { await Collab.op(cid, { op: 'invite', users: r.users }); toast(r.users.length === 1 ? 'Invited' : `Invited ${r.users.length} friends`); }
  } catch (e) { toast(e.message); }
}
async function newCollabDialog() {
  const name = await promptDlg({ title: 'New collaborative playlist', value: `Our Playlist #${Collab.list.length + 1}`, ok: 'Next' });
  if (!name) return;
  const r = await friendPicker({ title: 'Invite friends', ok: 'Create' });
  if (!r) return;
  try { const p = await Collab.create(name, [], r.users); go('cpl', { id: p.id }); } catch (e) { toast(e.message); }
}
function cplMenu(pl) {
  const owner = Collab.owns(pl);
  return [owner ? { label: 'Invite friends', icon: 'person-add', act: () => inviteDialog({ cid: pl.id }) } : null,
    owner ? { label: 'Rename', icon: 'edit', act: async () => { const n = await promptDlg({ title: 'Rename playlist', value: pl.name }); if (n) Collab.op(pl.id, { op: 'rename', name: n }).catch(() => {}); } } : null,
    owner && pl.collaborators.length ? { label: 'Remove a collaborator', icon: 'minus-c', sub: pl.collaborators.map(u => ({ label: Collab.person(pl, u).display_name, icon: 'person', act: () => Collab.op(pl.id, { op: 'kick', user: u }).then(() => toast('Removed')).catch(() => {}) })) } : null,
    chatOn() ? { label: 'Send to a friend', icon: 'send', act: () => sendToDialog({ k: 'cpl', id: pl.id, title: pl.name }) } : null,
    { sep: true },
    owner ? { label: 'Delete', icon: 'trash', danger: true, act: async () => { if (await confirmDlg({ title: `Delete “${pl.name}”?`, text: 'It disappears for everyone on it.', ok: 'Delete', danger: true })) { await Collab.op(pl.id, { op: 'delete' }).catch(() => {}); if (V.route.view === 'cpl') go('home'); } } }
      : { label: 'Leave playlist', icon: 'logout', danger: true, act: async () => { if (await confirmDlg({ title: `Leave “${pl.name}”?`, text: "It won't be in your library anymore.", ok: 'Leave', danger: true })) { await Collab.op(pl.id, { op: 'leave' }).catch(() => {}); if (V.route.view === 'cpl') go('home'); } } }];
}

/* ======================================================================
   8. Actions, keyboard shortcuts & boot
   ====================================================================== */
const ACT = {
  'install-app': async () => { if (await installApp() === 'ios') iosGuideDlg(); },
  'lyr-sync': () => { const t = curTrack(); if (t) lyricSyncDialog(t); },
  go: b => {
    const v = b.dataset.view, id = b.dataset.id;
    if (v === 'album') goAlbum(id);
    else if (v === 'artist') goArtist(id);
    else if (v === 'discog') { const ar = L.artists[+id]; if (ar) go('discog', { key: ar.key }); }
    else if (v === 'list') go('list', { kind: b.dataset.kind });
    else if (v === 'genre' || v === 'decade' || v === 'folder') go(v, { id: id || '' });
    else if (v === 'search') byId('q').focus();
    else go(v);
  },
  open: async b => {
    if (b.dataset.k === 'fa-artist') {
      const ar = await Social.resolveArtist(b.dataset.id, { username: b.dataset.u || '' });
      if (ar) goArtist(ar.id);
      return;
    }
    openItem(b.dataset.k, b.dataset.id);
  },
  'hist-back': () => history.back(),
  'hist-fwd': () => history.forward(),
  'item-play': b => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'track') { playTrackAlone(+id); return; }
    if (k === 'station') { Radio.play(id); return; }
    if (k === 'pod') { if (P.ctx && P.ctx.recent === 'pod:' + id) togglePlay(); else Pod.playLatest(id); return; }
    const ctx = itemCtx(k, id); if (!ctx) return;
    if (P.ctx && P.ctx.key === ctx.key) togglePlay(); else playCtx(ctx, -1);
  },
  'item-more': b => menuAt(b, itemMenu(b.dataset.k, b.dataset.id)),
  'play-ctx': b => { const ctx = CTX.get(b.dataset.pc); if (!ctx) return; if (ctxPlaying(ctx)) togglePlay(); else playCtx(ctx, -1); },
  toggle: togglePlay, next: () => next(), prev,
  shuffle: () => setShuffle(!P.shuffle), repeat: cycleRepeat, 'shuffle-all': shuffleAll,
  like: b => toggleLike(L.tracks[+b.dataset.t], b),
  'src-get': b => { const o = b.dataset.t != null ? L.tracks[+b.dataset.t] : b.dataset.k === 'artist' ? L.artists[+b.dataset.id] : L.albums[+b.dataset.id]; if (o) Src.get(o.item, b); },
  'like-cur': b => { const t = curTrack(); if (t) toggleLike(t, b); },
  rate: b => { const id = Ratings.idOf(b); if (id != null) Ratings.tap(id, +b.dataset.n); },
  'row-play': b => playRow(b.closest('.tr')),
  'row-more': b => { const row = b.closest('.tr'), tt = row.closest('.tt'), i = +row.dataset.i; if (!(SEL.tt === tt && SEL.set.has(i))) SEL.only(tt, i); menuAt(b, trackMenu(SEL.ids(), { plName: tt.dataset.pl, cplId: tt.dataset.cpl })); },
  'more-cur': b => { const t = curTrack(); if (t) menuAt(b, trackMenu([t.id])); },
  'save-album': b => toggleSaveAlbum(L.albums[+b.dataset.id]),
  follow: b => toggleFollow(L.artists[+b.dataset.id]),
  'dl-ctx': b => { const ctx = CTX.get(b.dataset.dlc); if (ctx) toggleCtxDownload(ctx); },
  'spl-edit': () => smartDialog(V.route.params.id),
  'mix-save': b => { const m = getMix(b.dataset.id); if (m) createPlaylistDlg(m.ids.slice(), m.name); },
  'pl-rename': () => renamePlaylistDlg(V.route.params.name),
  'spl-cover': () => { const pl = Smart.get(V.route.params.id); if (pl) playlistCoverDlg('spl:' + pl.id, pl.rels); },
  'pl-add-one': b => {
    const p = V.route.params;
    if (V.route.view === 'cpl') { if (Collab.add(p.id, [+b.dataset.t])) toast('Added'); return; }
    if (addToPlaylist(p.name, [+b.dataset.t])) toast(`Added to ${p.name}`);
  },
  'new-playlist': () => createPlaylistDlg(),
  'pl-sort': b => { const name = V.route.view === 'cpl' ? 'cpl:' + V.route.params.id : V.route.params.name, cur = PlSort.get(name); menuAt(b, PlSort.OPTS.map(([k, l]) => ({ label: l, icon: cur === k ? 'check' : 'blank', on: cur === k, act: () => { PlSort.set(name, k); render(view.scrollTop); } }))); },
  'liked-sort': b => menuAt(b, [['recent', 'Recently liked'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['rating', 'Highest rated']].map(([k, l]) => ({ label: l, icon: LIKED.sort === k ? 'check' : 'blank', on: LIKED.sort === k, act: () => { LIKED.sort = k; render(view.scrollTop); } }))),
  'artist-more': () => { V.artist.more = !V.artist.more; render(view.scrollTop); },
  'disc-chip': b => { V.artist.disc = b.dataset.f; render(view.scrollTop); },
  'discog-filter': b => { V.discog.f = b.dataset.f; render(view.scrollTop); },
  'search-filter': b => { SR.f = b.dataset.f; render(0); },
  'src-look': () => { lookFurther(); },
  'forget-search': b => { forgetSearch(b.dataset.sk, b.dataset.skey); render(view.scrollTop); },
  'clear-searches': () => { clearSearches(); render(0); },
  'home-filter': b => { S.homeFilter = b.dataset.f; saveS(); render(0); },
  'side-filter': b => { SIDE.f = SIDE.f === b.dataset.f ? '' : b.dataset.f; S.sideFilter = SIDE.f; saveS(); renderSide(); },
  'side-find': () => { SIDE.find = !SIDE.find; SIDE.focus = SIDE.find; if (!SIDE.find) SIDE.q = ''; renderSide(); },
  'side-collapse': () => { S.sideMin = !S.sideMin; saveS(); layout(); renderSide(); },
  'side-sort': b => menuAt(b, [{ head: 'Sort by' }, ...Object.entries(SORTS).map(([k, l]) => ({ label: l, icon: S.libSort === k ? 'check' : 'blank', on: S.libSort === k, act: () => { S.libSort = k; saveS(); renderSide(); } })),
    { sep: true }, { head: 'View as' }, ...[['compact', 'Compact', 'compact'], ['list', 'List', 'list'], ['grid', 'Grid', 'grid']].map(([k, l, i]) => ({ label: l, icon: i, on: S.sideView === k, act: () => { S.sideView = k; saveS(); renderSide(); } }))]),
  'create-menu': b => menuAt(b, [{ label: 'Playlist', icon: 'note', note: 'Create a playlist with songs', act: () => createPlaylistDlg() },
    Smart.on() ? { label: 'Smart playlist', icon: 'tune', note: 'Fills itself from rules you choose', act: () => smartDialog() } : null,
    Radio.on() && (Radio.canAdd || Radio.canShare) ? { label: 'Radio station', icon: 'radio', note: 'Add an internet radio station', act: () => radioDialog() } : null,
    collabOn() ? { label: 'Collaborative playlist', icon: 'people', act: () => newCollabDialog() } : null,
    { label: 'Playlist folder', icon: 'folder', note: 'Group your playlists', act: () => createFolderDlg() },
    { label: 'Import playlist', icon: 'arrow-dn', note: 'From a file another app saved', act: () => importPlaylistDlg() },
    U.token && feat('linked_accounts') ? { label: 'Import from Spotify / YouTube Music', icon: 'link', note: 'Browse your private playlists & Liked Songs', act: () => linkedAccountsDialog() } : null,
    { label: 'Import / sync from link', icon: 'link', note: 'Paste an M3U8, Deezer or public playlist URL', act: () => importPlaylistUrlDlg() },
    queueSongs(1).length ? { label: 'Playlist from queue', icon: 'queue', act: () => createPlaylistDlg(queueSongs(), queueSongsName()) } : null]),
  'eq-output': b => { setEqOutput(b.dataset.o); render(view.scrollTop); },
  'queue-restore': () => { if (QueueHistory.restore(0)) renderPanel(); },
  'switch-profile': () => profilesModal(),
  'set-tab': b => { SET_TAB = b.dataset.t; if (V.route.view === 'settings') render(0); else go('settings'); },
  'edit-taste': () => tasteModal(),
  'me-menu': b => menuAt(b, meMenu()),
  'toggle-np': () => setPanel('np'),
  'toggle-friends': () => setPanel('friends'),
  'party': () => { setPanel('party'); if (window.AX.Party && RP.mode === 'party') window.AX.Party.refresh(); },
  'party-join': b => window.AX.Party && window.AX.Party.join('', b.dataset.id),
  'discord-link': () => discordLink(),
  'discord-unlink': async () => { if (await confirmDlg({ title: 'Disconnect Discord?', text: "You won't be able to sign in with Discord until you connect it again.", ok: 'Disconnect' })) { try { await discordUnlink(); toast('Discord disconnected'); render(view.scrollTop); } catch (e) { toast(e.message); } } },
  'presence-setup': () => presenceDialog(),
  'app-update': () => { if (DESKTOP && DESKTOP.update) DESKTOP.update.open(); },
  'switch-server': () => { if (DESKTOP && DESKTOP.switchServer) DESKTOP.switchServer(); },
  'desktop-discord': async () => {
    const on = !(DSK_DISCORD && DSK_DISCORD.on);
    const r = await DESKTOP.discord.set(on).catch(e => ({ error: e.message }));
    if (r && r.error) { toast(r.error); return; }
    DSK_DISCORD = r || { on };
    U.presence = on;
    toast(on ? 'Discord status is on' : 'Discord status is off');
    render(view.scrollTop);
  },
  'presence-off': async () => { if (await confirmDlg({ title: 'Turn off Discord status?', text: 'The helper on your computer stops working. You can set it up again any time.', ok: 'Turn off' })) { try { await presenceOff(); toast('Discord status turned off'); render(view.scrollTop); } catch (e) { toast(e.message); } } },
  'fa-play': b => Social.playSong(b.dataset.rel || '', { username: b.dataset.u || '', title: b.dataset.title || '', artist: b.dataset.artist || '', at: +b.dataset.at || 0 }),
  'fa-artist': async b => {
    const ar = await Social.resolveArtist(b.dataset.artist || b.dataset.id, { username: b.dataset.u || '', src: b.dataset.src || '', artist_id: b.dataset.aid || '' });
    if (ar) goArtist(ar.id);
  },
  'open-user': b => go('user', { u: b.dataset.u }),
  'friend-act': b => friendAct(b.dataset.a, b.dataset.u),
  'friend-more': b => menuAt(b, friendMenu(b.dataset.u)),
  dm: b => openDM(b.dataset.u),
  'fr-tab': b => { FR.tab = b.dataset.t; go('friends', { tab: FR.tab }, { replace: true, force: true }); },
  'blocked-list': () => {
    const list = Social.me.blocked || [];
    modal({ title: 'Blocked people', ok: 'Done', cancel: null, body: list.length ? `<div class="pick-list">${list.map(c => `<div class="pick static">${personAvatar(c, 'pr-av')}<span class="flex1"><b>${esc(c.display_name)}</b><small>@${esc(c.username)}</small></span><button class="btn ghost sm" data-bl="${esc(c.username)}">Unblock</button></div>`).join('')}</div>` : '<p>Nobody is blocked.</p>',
      init: w => w.addEventListener('click', async e => { const x = e.target.closest('[data-bl]'); if (!x) return; await friendAct('unblock', x.dataset.bl); x.closest('.pick').remove(); }) });
  },
  'set-share-activity': () => Social.setting('share_activity', !(Social.me.settings || {}).share_activity).then(() => render(view.scrollTop)).catch(e => toast(e.message)),
  'set-discoverable': () => Social.setting('discoverable', !(Social.me.settings || {}).discoverable).then(() => render(view.scrollTop)).catch(e => toast(e.message)),
  'chat-back': () => go('messages', {}, { replace: true }),
  'open-chat': b => go('messages', { c: b.dataset.c }, { replace: V.route.view === 'messages' }),
  'new-chat': () => newChatDialog(),
  'self-chat': () => openSelfChat(),
  'chat-older': () => Chat.older(V.route.params.c),
  'chat-more': b => { const c = Chat.byId.get(V.route.params.c); if (c) menuAt(b, chatMenu(c)); },
  'chat-attach': () => { const t = curTrack(); if (!t) { toast('Play something first, then share it here'); return; } Chat.send(V.route.params.c, '', { a: attachTrack(t) }).catch(e => toast(e.message)); },
  'att-open': b => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'track') { const t = L.tracks[+id]; if (t) goAlbum(t.albumId); } else if (k === 'album') goAlbum(id); else if (k === 'artist') goArtist(id); else if (k === 'cpl') go('cpl', { id });
  },
  'att-play': b => {
    const k = b.dataset.k, id = b.dataset.id;
    if (k === 'track' && +b.dataset.at && window.AX.Moments) { window.AX.Moments.play(L.tracks[+id], +b.dataset.at); return; }
    if (k === 'track') { playTrackAlone(+id); return; }
    const ctx = itemCtx(k, id); if (ctx) playCtx(ctx, -1);
  },
  'react-menu': b => reactMenu(b),
  unsend: async b => { if (await confirmDlg({ title: 'Unsend this message?', text: "It's removed for everyone in the chat.", ok: 'Unsend' })) Chat.unsend(V.route.params.c, b.dataset.m).catch(e => toast(e.message)); },
  safety: b => safetyDialog(b.dataset.u),
  'code-seen': async b => { const p = await E2EE.pin(b.dataset.u); if (p && p.changed) await E2EE.setPin(b.dataset.u, { changed: Object.assign({}, p.changed, { seen: true }) }); THREAD.cid = null; updateThread(); },
  'group-info': () => groupInfoDialog(V.route.params.c),
  'e2ee-setup': () => e2eeSetup(false),
  'e2ee-unlock': () => unlockDialog(),
  'e2ee-link': () => linkDialog(),
  'e2ee-reset': async () => { if (await confirmDlg({ title: 'Reset private messages?', text: 'This makes new keys for your account. Messages sent before, in every conversation, can no longer be read on any of your devices, and your friends will see that your security code changed.', ok: 'Reset', danger: true })) e2eeSetup(true); },
  'rk-show': () => { const rk = E2EE.recoveryKey(); if (rk) recoveryKeyDialog(rk, false); else toast("This device doesn't have your recovery key. Make a new one instead."); },
  'rk-new': async () => { if (await confirmDlg({ title: 'Make a new recovery key?', text: 'The old one stops working. Save the new one somewhere safe.', ok: 'Make new key' })) { try { recoveryKeyDialog(await E2EE.newRecoveryKey(), true); } catch (e) { toast(e.message); } } },
  'cpl-rename': async () => { const pl = Collab.get(V.route.params.id); if (!pl) return; const n = await promptDlg({ title: 'Rename playlist', value: pl.name }); if (n) Collab.op(pl.id, { op: 'rename', name: n }).catch(() => {}); },
  'cpl-invite': () => inviteDialog({ cid: V.route.params.id }),
  'toggle-queue': () => setPanel('queue'),
  'close-panel': () => setPanel(RP.mode),
  lyrics: () => { if (V.route.view === 'lyrics') history.back(); else go('lyrics'); },
  credits: () => { const t = curTrack(); if (t) creditsDialog(t); },
  devices: async b => {
    const devs = await Connect.list();
    const rd = Remote.on ? Remote.dev : null;
    const others = (devs || []).filter(d => d.id !== Connect.id && (!rd || d.id !== rd.id));
    const note = d => d.state && d.state.playing ? 'Playing' : d.state && d.state.remote ? 'Remote' : d.is_active ? 'Available' : 'Idle';
    menuAt(b, [{ head: rd ? 'Playing on' : 'Current device' }, rd ? { label: rd.name, icon: devIcon(rd), on: true, note: rd.state.playing ? 'Playing' : 'Paused' } : { label: Connect.name, icon: 'pc', on: true },
      { sep: true }, { head: 'Select another device' },
      ...(rd ? [{ label: 'This computer', icon: 'pc', note: Connect.name, act: () => Connect.pull() }] : []),
      ...(devs === null ? [{ label: "Couldn't reach the server", icon: 'cloud-off', disabled: true }]
        : others.length ? others.map(d => ({ label: d.name, icon: devIcon(d), note: note(d), act: () => Connect.transfer(d.id, d.name) }))
        : rd ? [] : [{ label: 'No other devices found', icon: 'phone', disabled: true }]),
      { sep: true }, { label: 'Rename this device', icon: 'edit', act: ACT['rename-device'] }]);
  },
  mute: toggleMute,
  pip: togglePip,
  fullscreen: () => (FS.open ? closeFs() : openFs()),
  'fs-lyrics': () => { FS.lyr = !FS.lyr; renderFsLyrics(); },
  karaoke: () => { if (window.AX.Karaoke) window.AX.Karaoke.open(); },
  moment: () => { if (window.AX.Moments) window.AX.Moments.open(); },
  'fs-viz': () => { if (!window.AX.Vis) return; window.AX.Vis.toggle(); fsViz(); toast(window.AX.Vis.on ? 'Visuals on' : 'Visuals off'); },
  'q-clear': queueClear,
  'queue-save': b => { const ids = queueSongs(); if (ids.length) menuAt(b, playlistSub(ids, queueSongsName())); },
  'q-remove': b => queueRemove(+b.dataset.qi),
  'go-ctx': () => {
    const k = (P.ctx && P.ctx.recent) || '';
    if (k.startsWith('album:')) go('album', { key: k.slice(6) });
    else if (k.startsWith('artist:')) go('artist', { key: k.slice(7) });
    else if (k.startsWith('playlist:')) go('playlist', { name: k.slice(9) });
    else if (k.startsWith('cpl:')) go('cpl', { id: k.slice(4) });
    else if (k.startsWith('spl:')) go('spl', { id: k.slice(4) });
    else if (k.startsWith('mix:')) go('mix', { id: k.slice(4) });
    else if (k.startsWith('pod:')) go('podcast', { id: k.slice(4) });
    else if (k === 'liked') go('liked');
    else if (k === 'downloads') go('downloads');
    else if (k === 'radio' || k.startsWith('radio:')) go('radio');
    else if (k === 'books') go('books');
  },
  'pb-album': () => { const t = curTrack(); if (t && t.radio) go('radio'); else if (t) goAlbum(t.albumId); },
  'radio-add': () => radioDialog(),
  'ep-play': b => { const t = L.tracks[+b.dataset.t]; if (t) Pod.play(t, epList(b)); },
  'ep-mark': b => { const t = L.tracks[+b.dataset.t]; if (t) Pod.mark(t, !Pod.state(t).done); },
  'ep-more': b => { const t = L.tracks[+b.dataset.t]; if (t) menuAt(b, episodeMenu(t)); },
  'ep-notes': b => { const n = b.closest('.ep-row'); if (n) n.classList.toggle('open'); },
  'pod-play': b => { if (P.ctx && P.ctx.recent === 'pod:' + b.dataset.id) togglePlay(); else Pod.playLatest(b.dataset.id); },
  'pod-follow': b => podFollow(b.dataset.id, b),
  'pod-clear': () => { Object.assign(PODQ, { q: '', res: null, err: '' }); render(view.scrollTop); },
  'pod-import': async () => {
    try { const d = await Pod.importFile(); if (d) toast(Pod.importNote(d), { ms: 6500 }); } catch (e) { toast(e.message); }
  },
  'pod-export': () => Pod.exportFile().catch(e => toast(e.message)),
  'pod-about': b => b.classList.toggle('clamp3'),
  'pod-all': () => { V.podAll = true; render(view.scrollTop); },
  'pod-search': () => podSearch(),
  'pod-refresh': b => podRefresh(b.dataset.id),
  'book-back': () => Book.skip(-15),
  'book-fwd': () => Book.skip(30),
  'book-speed': b => menuAt(b, BOOK_SPEEDS.map(r => ({ label: Book.speedLabel(r), icon: r === Book.speed() ? 'check' : 'blank', act: () => Book.setSpeed(r) }))),
  'book-chapters': b => { const m = chapterMenu(); if (m.length) menuAt(b, m); },
  'book-ch': b => seek(+b.dataset.s),
  'book-part': b => { const al = L.albums[+b.dataset.id]; if (al) playCtx(makeCtx('album', al.key, al.title, al.trackIds, 'album:' + al.key), +b.dataset.i); },
  'radio-edit-cur': () => { const t = curTrack(); if (t && t.radio) radioDialog(t.radio.id); },
  'dl-remove-all': async () => { if (Off.set.size && await confirmDlg({ title: 'Remove all downloads?', text: `${count(Off.set.size, 'song')} will be removed from this browser.`, ok: 'Remove', danger: true })) { await Off.removeAll(); toast('All downloads removed'); } },
  'dl-cancel-all': () => { Off.cancel([...Off.queue, ...Off.active.keys()]); toast('Downloads cancelled'); render(view.scrollTop); },
  'set-autoplay': () => { S.autoplay = !S.autoplay; saveS(); if (S.autoplay) Autoplay.prefetch(); else Autoplay.clear(); UI.queue(); render(view.scrollTop); },
  'set-smartshuffle': () => { S.smartShuffle = !S.smartShuffle; saveS(); render(view.scrollTop); },
  'set-gapless': () => { S.gapless = !S.gapless; saveS(); render(view.scrollTop); },
  'set-smart': () => { S.smart = S.smart === false; saveS(); window.AX.SM.refresh(); render(view.scrollTop); },
  'set-matchvol': () => { S.matchVol = !S.matchVol; saveS(); window.AX.SM.refresh(); render(view.scrollTop); },
  'set-normalize': toggleNormalize,
  'set-dyncolor': () => { S.dynColor = !S.dynColor; saveS(); refreshAll(); },
  'set-wave': () => { S.wave = S.wave === false; saveS(); WV.show(curTrack()); render(view.scrollTop); },
  'set-notify': async () => {
    if (S.notify) { S.notify = false; saveS(); render(view.scrollTop); return; }
    if (!('Notification' in window)) { toast("This browser can't show notifications"); return; }
    const p = await Notification.requestPermission();
    S.notify = p === 'granted'; saveS(); render(view.scrollTop);
    if (!S.notify) toast('Notifications are blocked — allow them in your browser settings');
  },
  'eq-toggle': toggleEq,
  'eq-preset': b => setEqPreset(b.dataset.p),
  boost: b => setBoost(+b.dataset.v),
  'set-accent': b => setAccent(b.dataset.c),
  'rename-device': async () => { const n = await promptDlg({ title: 'Device name', value: Connect.name, ok: 'Save', label: 'Shown to your other devices in Connect' }); if (n) { Connect.rename(n); render(view.scrollTop); } },
  'clear-cache': async () => { if (!(await confirmDlg({ title: 'Clear cached data?', text: 'The library index will be downloaded again. Your downloads, likes and playlists are kept.', ok: 'Clear' }))) return; try { await caches.delete(META_CACHE); } catch (e) { /* ignore */ } location.reload(); },
  shortcuts: shortcutsDialog,
  'sleep-menu': b => menuAt(b, [[5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], Book.is(curTrack()) ? ['eoc', 'End of chapter'] : ['eot', 'End of song']].map(([v, l]) => ({ label: l, icon: 'moon', act: () => setSleep(v) }))
    .concat(SL.end || SL.eot || SL.eoc ? [{ sep: true }, { label: 'Turn off timer', icon: 'close', danger: true, act: () => setSleep(0) }] : [])),
  logout: async () => { if (await confirmDlg({ title: 'Log out?', text: 'Your downloads stay in this browser.', ok: 'Log out' })) { Social.stop(); signOut(); renderMe(); renderSocialButtons(); } },
  'edit-profile': editProfileDialog,
  'change-pw': changePasswordDialog,
  'set-quality': b => { setQuality(b.dataset.q); toast(`Streaming quality: ${QUALITIES[b.dataset.q]}`); },
  'devices-signed': sessionsDialog,
  'qs-approve': () => approveDialog(),
  subsonic: subsonicDialog,
  scrobbling: scrobblingDialog,
  'linked-accounts': () => linkedAccountsDialog(),
  'delete-account': deleteAccountDialog,
  'export-data': () => exportMyData().then(() => toast('Downloading your data'), e => toast(e.message)),
  'auth-mode': b => { AUTH.mode = b.dataset.m; render(0); },
};

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a && !a.closest('.cm')) {
    const fn = ACT[a.dataset.act];
    if (fn) { e.preventDefault(); e.stopPropagation(); fn(a, e); return; }
  }
  const row = e.target.closest('.tr[data-t]');
  if (row) { rowClick(row, e); return; }
  const q = e.target.closest('.qrow[data-q]');
  if (q) { if (q.dataset.q === 'user') queueJump(+q.dataset.qi); else if (q.dataset.q === 'auto') Autoplay.jump(+q.dataset.qi); else if (q.dataset.q === 'ctx') ctxJump(+q.dataset.qi); return; }
  if (SEL.tt && !e.target.closest('.tt, .cm, .modal-wrap')) { SEL.reset(); SEL.apply(); }
});
document.addEventListener('dblclick', e => { const row = e.target.closest('.tr[data-t]'); if (row && !e.target.closest('a, button')) playRow(row); });
document.addEventListener('contextmenu', e => {
  const row = e.target.closest('.tr[data-t]');
  if (row) {
    e.preventDefault();
    const tt = row.closest('.tt'), i = +row.dataset.i;
    if (!(SEL.tt === tt && SEL.set.has(i))) SEL.only(tt, i);
    openMenu(e.clientX, e.clientY, trackMenu(SEL.ids(), { plName: tt.dataset.pl, cplId: tt.dataset.cpl }));
    return;
  }
  const ep = e.target.closest('.ep-row[data-t]');
  if (ep) { e.preventDefault(); openMenu(e.clientX, e.clientY, trackMenu([+ep.dataset.t])); return; }
  const q = e.target.closest('.qrow[data-t]');
  if (q) { e.preventDefault(); openMenu(e.clientX, e.clientY, trackMenu([+q.dataset.t], { queueIndex: q.dataset.q === 'user' ? +q.dataset.qi : null })); return; }
  const it = e.target.closest('[data-k][data-act="open"], .top-card[data-k]');
  if (it) { e.preventDefault(); openMenu(e.clientX, e.clientY, itemMenu(it.dataset.k, it.dataset.id)); return; }
  if (e.target.closest('#bar .pb-left, #rp .np-art')) { const t = curTrack(); if (t) { e.preventDefault(); openMenu(e.clientX, e.clientY, trackMenu([t.id])); } }
});
// Keyboard: the player's clickable cards, rows and sidebar entries are plain elements with data-act / data-view
// (one click handler for all), so make them reachable with Tab and pressable with Enter or Space like buttons.
// Track rows keep their own keys (arrows, Enter plays), set in tableKeys.
const KB_SEL = '[data-act]:not(button):not(a):not(input):not(select):not(textarea):not(label):not([tabindex]), [data-view]:not(button):not(a):not([tabindex]), [role="button"]:not(button):not([tabindex]), [role="switch"]:not(button):not([tabindex])';
let kbPending = 0;
const kbMark = () => { kbPending = 0; for (const n of document.querySelectorAll(KB_SEL)) { if (n.closest('[aria-hidden="true"]')) continue; n.tabIndex = 0;
  // Cards and entries that open a page are links (they also hold their own play/more buttons); the rest are buttons.
  if (!n.getAttribute('role')) n.setAttribute('role', n.dataset.view || n.dataset.act === 'open' || n.dataset.act === 'go' || n.querySelector('button, a, input') ? 'link' : 'button');
  if (!n.getAttribute('aria-label') && !n.textContent.trim() && (n.dataset.tip || n.title)) n.setAttribute('aria-label', n.dataset.tip || n.title); }
  // Icon-only buttons named only by their tooltip ("More options", "Shuffle"…) get that name for screen readers too.
  for (const n of document.querySelectorAll('button[data-tip]:not([aria-label])')) if (!n.textContent.trim()) n.setAttribute('aria-label', n.dataset.tip); };
new MutationObserver(() => { if (!kbPending) kbPending = requestAnimationFrame(kbMark); }).observe(document.body, { childList: true, subtree: true });
kbMark();
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const t = e.target;
    if (t && t.tabIndex === 0 && t.matches && t.matches('[data-act], [data-view], [role="button"], [role="switch"]') && !t.matches('button, a, input, select, textarea, label')) {
      e.preventDefault(); e.stopPropagation();
      const key = t.dataset.act ? `[data-act="${CSS.escape(t.dataset.act)}"]` : t.dataset.view ? `[data-view="${CSS.escape(t.dataset.view)}"]` : '';
      t.click();
      // A setting that redraws its page takes the focused row with it: put focus back on the new one.
      if (key) requestAnimationFrame(() => { if (!t.isConnected && document.activeElement === document.body) { const n = document.querySelector(key); if (n) { kbMark(); n.focus({ preventScroll: true }); } } });
    }
  }
}, true);
document.addEventListener('keydown', e => {
  if (MENUS.length && menuKeys(e)) return;
  if (document.querySelector('.modal-wrap')) return;
  const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
  const mod = e.ctrlKey || e.metaKey;
  if ((mod && e.key.toLowerCase() === 'k') || (!typing && e.key === '/')) { e.preventDefault(); const qi = byId('q'); qi.focus(); qi.select(); return; }
  if (e.key === 'Escape') {
    if (FS.open) closeFs();
    else if (typing) e.target.blur();
    else if (SEL.tt) { SEL.reset(); SEL.apply(); }
    return;
  }
  if (typing) return;
  if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); togglePlay(); }
  else if (mod && e.key === 'ArrowRight') { e.preventDefault(); next(); }
  else if (mod && e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  else if (mod && e.key === 'ArrowUp') { e.preventDefault(); setVolume(volNow() + .1); }
  else if (mod && e.key === 'ArrowDown') { e.preventDefault(); setVolume(volNow() - .1); }
  else if (e.altKey && e.shiftKey && e.code === 'KeyB') { e.preventDefault(); const t = curTrack(); if (t) toggleLike(t); }
  else if (e.altKey && e.code === 'KeyS') { e.preventDefault(); setShuffle(!P.shuffle); }
  else if (e.altKey && e.code === 'KeyR') { e.preventDefault(); cycleRepeat(); }
  else if (e.altKey && e.code === 'KeyQ') { e.preventDefault(); setPanel('queue'); }
  else if (e.altKey && e.code === 'KeyL') { e.preventDefault(); ACT.lyrics(); }
  else if (e.altKey && e.code === 'KeyK' && !document.body.classList.contains('book')) { e.preventDefault(); ACT.karaoke(); }
  else if (e.altKey && e.code === 'KeyF') { e.preventDefault(); ACT.fullscreen(); }
  else if (e.altKey && e.code === 'KeyV' && FS.open) { e.preventDefault(); ACT['fs-viz'](); }
  else if (FS.open && !mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); fsWake(); nudgeVolume(e.key === 'ArrowUp' ? .05 : -.05); }
  else if (FS.open && !mod && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); fsWake(); toggleMute(); }
  else if (e.altKey && e.code === 'KeyN') { e.preventDefault(); createPlaylistDlg(); }
  else if (e.key === '?') { e.preventDefault(); shortcutsDialog(); }
  else if (SEL.tt) tableKeys(e);
});
view.addEventListener('click', e => { const l = e.target.closest('#lyr-view .ll'); if (l && LY.synced) { seek(LY.lines[+l.dataset.ly].t); lyrTouched = 0; if (audio.paused) play(); } });
byId('fs').addEventListener('click', e => { const l = e.target.closest('#fs-lines .ll'); if (l && LY.synced) seek(LY.lines[+l.dataset.ly].t); });

// Top-bar search: typing searches live; the URL follows so results survive reloads and back/forward.
const qi = byId('q');
// A narrow top bar (iPad upright, small windows) cuts the long hint off mid-sentence: say just "Search" there.
new ResizeObserver(() => { qi.placeholder = qi.clientWidth && qi.clientWidth < 300 ? 'Search' : 'What do you want to play?'; }).observe(qi);
qi.addEventListener('focus',() => { if (!V.route || V.route.view !== 'search') go('search', { q: qi.value }); });
qi.addEventListener('input', debounce(() => {
  byId('q-clear').hidden = !qi.value;
  if (V.route && V.route.view === 'search') { history.replaceState({ idx: NAV.idx, scroll: 0 }, '', ROUTES.search({ q: qi.value })); render(0); }
  else go('search', { q: qi.value });
}, 140));
// Enter looks beyond the library (the sources are asked only then); pressed again, it plays the top result.
function lookFurther() {
  if (!Src.enter(qi.value)) return false;
  if (V.route && V.route.view === 'search') { history.replaceState({ idx: NAV.idx, scroll: 0 }, '', ROUTES.search({ q: qi.value })); render(view.scrollTop); }
  else go('search', { q: qi.value });
  return true;
}
qi.addEventListener('keydown', e => {
  if (e.key === 'Enter' && lookFurther()) { e.preventDefault(); return; }
  if (e.key === 'Enter') { const first = view.querySelector('.top-card, .tt .tr'); if (first) { e.preventDefault(); if (first.classList.contains('tr')) playRow(first); else first.click(); } }
  if (e.key === 'ArrowDown') { const first = view.querySelector('.tt'); if (first) { e.preventDefault(); qi.blur(); const r = first.querySelector('.tr'); if (r) SEL.only(first, +r.dataset.i); } }
});
byId('q-clear').addEventListener('click', () => { qi.value = ''; qi.dispatchEvent(new Event('input')); qi.focus(); });
// Home: the header wash follows the colour of whichever quick pick you hover.
view.addEventListener('mouseover', e => {
  const q = e.target.closest('.qt[data-k="album"]');
  if (!q || !S.dynColor || V.route.view !== 'home') return;
  const al = L.albums[+q.dataset.id]; if (al) paint(al.cover);
});

function renderMe() { byId('me-avatar').innerHTML = avatarHtml(); }
function applyBrand() {
  byId('brand-name').textContent = SITE.site_title || 'Axdio';
  if (SITE.custom_logo_url && /^(https?:|\/)/.test(SITE.custom_logo_url)) byId('brand-mark').outerHTML = `<img id="brand-mark" src="${esc(SITE.custom_logo_url)}" alt="">`;
}
function handleDeepLink() {
  const q = new URLSearchParams(location.search), rel = q.get('play');
  const lf = q.get('lastfm');
  if (lf) {
    toast({ connected: 'Last.fm connected', failed: "Couldn't connect Last.fm", unavailable: "Last.fm isn't set up on this server" }[lf] || 'Last.fm');
    history.replaceState(history.state, '', location.pathname);
  }
  if (!rel) return;
  const t = L.byRel.get(rel);
  if (!t) { toast("That song isn't in the library anymore"); go('home', {}, { replace: true }); return; }
  const at = Math.max(0, +q.get('t') || 0);
  stageTrack(t, at);
  go('album', { key: albumOf(t).key }, { replace: true, force: true });
  toast(at ? `Ready to play "${t.title}" from ${fmt(at)}` : `Ready to play "${t.title}"`, { action: 'Play', onAction: play });
}
function showMobileHint() {
  if (!MOBILE_UA || sessionStorage.getItem('axdio_hide_mobile_hint')) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="mobile-hint" id="mobile-hint"><span class="flex1"><b>On a phone?</b><div class="muted" style="font-size:13px">The mobile site is made for touch.</div></span><button class="btn ghost sm" data-act="hide-hint">Stay</button><a class="btn primary sm" href="/mobile">Switch</a></div>`);
  ACT['hide-hint'] = () => { sessionStorage.setItem('axdio_hide_mobile_hint', '1'); byId('mobile-hint').remove(); };
}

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
    setTimeout(() => this.op.done(), Math.max(0, 900 - (Date.now() - this.t0)));   // long enough to be seen
  },
};
if (Boot.op.element) Boot.op.element.addEventListener('click', () => Boot.done());

async function boot() {
  Boot.log('SYS', `Axdio desktop 2.0 — ${D.els.length === 2 ? 'gapless / crossfade' : 'single-deck'} audio engine`);
  NAV.idx = (history.state && history.state.idx) || 0;
  history.replaceState({ idx: NAV.idx, scroll: (history.state && history.state.scroll) || 0 }, '');
  layout(); renderMe(); renderSide(); render(0); renderPanel(); onVolume(); showMobileHint();
  await window.AX.boot({ platform: 'desktop', log: (type, text) => Boot.log(type, text), onLibrary: () => Boot.later(() => { renderSide(); render(view.scrollTop); }) });
  applyBrand();
  handleDeepLink();
  if (pendingInvite() && !U.token && SITE.registration !== 'closed' && !document.getElementById('ax-gate')) { AUTH.mode = 'register'; go('profile'); }
  Boot.pending = null;            // drawn just below
  refreshAll(); renderMe();
  if (U.token) Social.start();
  const note = takeDiscordNote();
  if (note && note.invite) {
    const code = await promptDlg({ title: 'Invite code needed', label: 'This server needs an invite code for new accounts', placeholder: 'ABCD-1234', ok: 'Sign up' });
    if (code) { try { await discordFinish(code.toUpperCase()); toast(`Welcome, ${U.name || U.username}!`); refreshAll(); renderMe(); Social.start(); } catch (e) { toast(e.message); } }
  } else if (note && note.text) setTimeout(() => toast(note.text), 400);
  const lnote = takeLinkedNote();
  if (lnote && lnote.text) setTimeout(() => { toast(lnote.text); if (lnote.connected && U.token) linkedAccountsDialog(lnote.provider); }, 450);
  approvePending();
  attachPlugins();
  Boot.log('OK', 'Startup complete.');
  Boot.done();
  if (Taste.needsOnboarding() && !document.getElementById('ax-gate') && !partyInvite()) {
    setTimeout(() => tasteModal({ onboarding: true }), 1100);
  }
}

/* ======================================================================
   Profiles switcher & Music taste questionnaire
   ====================================================================== */
function profilesModal() {
  let adding = false, editPid = null, pickColor = Profiles.colors[1];
  modal({
    title: "Who's listening?", ok: null, cancel: null, body: '<div id="prof-m-body"></div>',
    init: (w, done) => {
      w.querySelector('.modal').classList.add('wide-prof');
      const box = w.querySelector('#prof-m-body');
      const draw = () => {
        const list = U.token ? (Profiles.list.length ? Profiles.list : [Profiles.current()]) : Profiles.refreshLocalList();
        const tiles = list.map(p => {
          const active = p.id === Profiles.activeId;
          const init = esc((p.name || '?').trim().charAt(0).toUpperCase() || '?');
          const safeAv = p.avatar && /^(https?:|data:image\/|\/)/i.test(p.avatar);
          return `<div class="prof-tile${active ? ' on' : ''}" data-psel="${esc(p.id)}" role="button" tabindex="0">
            <div class="pt-acts">
              <button class="pt-ic" data-pedit="${esc(p.id)}" aria-label="Edit profile" title="Rename">${ic('edit')}</button>
              ${p.is_primary ? '' : `<button class="pt-ic" data-pdel="${esc(p.id)}" aria-label="Delete profile" title="Delete">${ic('trash')}</button>`}
            </div>
            <div class="pt-av" style="background:${esc(p.color || '#1ed760')}">${safeAv ? img(p.avatar) : init}</div>
            <div class="pt-name">${esc(p.name)}</div>
            <div class="pt-sub">${active ? 'Active' : `${count(p.liked_count || 0, 'like')}`}${p.has_pin ? ' · PIN' : ''}${p.clean_mode ? ' · Clean' : ''}</div>
          </div>`;
        }).join('');
        const form = (adding || editPid !== null) ? (() => {
          const cur = editPid !== null ? list.find(x => x.id === editPid) : null;
          const col = cur ? (cur.color || pickColor) : pickColor;
          return `<div class="prof-form">
            <label class="lbl" for="pf-name" style="margin-top:0">${cur ? 'Edit profile' : 'New profile name'}</label>
            <input class="field" id="pf-name" maxlength="32" placeholder="e.g. Alex, Kids, Workout…" value="${esc(cur ? cur.name : '')}">
            ${cur && cur.is_primary ? '' : `<div class="prof-colors">${Profiles.colors.map(c => `<button type="button" class="prof-col${c.toLowerCase() === col.toLowerCase() ? ' on' : ''}" data-pcol="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>`}
            <label class="lbl" for="pf-pin">${cur && cur.has_pin ? 'Change PIN (4–6 digits, leave blank to keep)' : 'Optional PIN lock (4–6 digits)'}</label>
            <input class="field" id="pf-pin" type="password" inputmode="numeric" maxlength="6" placeholder="e.g. 1234">
            ${cur && cur.has_pin ? '<label style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;color:var(--text-2)"><input type="checkbox" id="pf-clear-pin"> Remove PIN lock</label>' : ''}
            <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13.5px"><input type="checkbox" id="pf-clean"${cur && cur.clean_mode ? ' checked' : ''}> Kids / Clean mode (hide explicit songs)</label>
            <div class="form-err" id="pf-err"></div>
            <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
              <button type="button" class="btn ghost sm" data-pcancel>Cancel</button>
              <button type="button" class="btn primary sm" data-psave>${cur ? 'Save' : 'Create & pick music'}</button>
            </div>
          </div>`;
        })() : '';
        box.innerHTML = `<p class="muted" style="margin:0 0 6px;font-size:13.5px">Each profile has its own liked songs, playlists, history and recommendations.</p>
          <div class="prof-grid">${tiles}${list.length < 11 ? `<button type="button" class="prof-tile add" data-padd><div class="pt-av">${ic('plus')}</div><div class="pt-name">Add profile</div><div class="pt-sub">Separate music</div></button>` : ''}</div>
          ${form}
          <div class="prof-foot"><button type="button" class="btn ghost sm" data-ptaste>${ic('spark', 'sm')}Edit music taste</button><button type="button" class="btn light sm" data-pclose>Done</button></div>`;
        const inp = box.querySelector('#pf-name');
        if (inp) setTimeout(() => inp.focus(), 10);
      };
      draw();
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-pclose]')) { done(null); return; }
        if (e.target.closest('[data-ptaste]')) { done(null); tasteModal(); return; }
        if (e.target.closest('[data-padd]')) { adding = true; editPid = null; pickColor = Profiles.colors[(Profiles.list.length + 1) % Profiles.colors.length]; draw(); return; }
        if (e.target.closest('[data-pcancel]')) { adding = false; editPid = null; draw(); return; }
        const colBtn = e.target.closest('[data-pcol]');
        if (colBtn) { pickColor = colBtn.dataset.pcol; box.querySelectorAll('.prof-col').forEach(x => x.classList.toggle('on', x === colBtn)); return; }
        const ed = e.target.closest('[data-pedit]');
        if (ed) { e.stopPropagation(); adding = false; editPid = ed.dataset.pedit; const cur = Profiles.list.find(x => x.id === editPid); pickColor = (cur && cur.color) || pickColor; draw(); return; }
        const del = e.target.closest('[data-pdel]');
        if (del) {
          e.stopPropagation();
          const pid = del.dataset.pdel, cur = Profiles.list.find(x => x.id === pid);
          if (await confirmDlg({ title: `Delete "${cur ? cur.name : 'profile'}"?`, text: 'Its liked songs, playlists and history will be removed.', ok: 'Delete', danger: true })) {
            try { await Profiles.remove(pid); renderMe(); refreshAll(); toast('Profile deleted'); draw(); } catch (ex) { toast(ex.message); }
          }
          return;
        }
        if (e.target.closest('[data-psave]')) {
          const inp = box.querySelector('#pf-name'), err = box.querySelector('#pf-err');
          const pinInp = box.querySelector('#pf-pin'), clrPin = box.querySelector('#pf-clear-pin'), cleanChk = box.querySelector('#pf-clean');
          const name = inp ? inp.value.trim() : '';
          const pinVal = pinInp ? pinInp.value.trim() : '';
          const opts = { clean_mode: !!(cleanChk && cleanChk.checked) };
          if (clrPin && clrPin.checked) opts.pin = '';
          else if (pinVal) opts.pin = pinVal;
          if (!name) { if (err) err.textContent = 'Enter a name for this profile.'; return; }
          try {
            if (editPid !== null) {
              await Profiles.rename(editPid, name, pickColor, opts);
              adding = false; editPid = null; renderMe(); refreshAll(); toast('Profile updated'); draw();
            } else {
              const prof = await Profiles.create(name, pickColor, opts);
              await Profiles.switchTo(prof.id);
              renderMe(); refreshAll();
              done(prof);
              toast(`Switched to ${prof.name}`);
              tasteModal({ onboarding: true });
            }
          } catch (ex) { if (err) err.textContent = ex.message; }
          return;
        }
        const tile = e.target.closest('[data-psel]');
        if (tile) {
          const pid = tile.dataset.psel;
          if (pid === Profiles.activeId) { done(null); return; }
          const targetProf = (U.token ? Profiles.list : Profiles.refreshLocalList()).find(x => x.id === pid);
          if (targetProf && targetProf.has_pin) {
            const entered = await promptDlg({ title: `Enter PIN for ${targetProf.name}`, label: '4–6 digit profile PIN', placeholder: '••••', ok: 'Unlock' });
            if (!entered) return;
            try { await Profiles.verifyPin(pid, entered); } catch (ex) { toast(ex.message || 'Incorrect PIN'); return; }
          }
          const res = await Profiles.switchTo(pid);
          renderMe(); refreshAll(); go('home', {}, { replace: true, force: true });
          done(res.profile);
          toast(`Switched to ${res.profile.name}`);
          if (res.needsOnboarding) setTimeout(() => tasteModal({ onboarding: true }), 250);
        }
      });
    },
  });
}

function tasteModal(opts = {}) {
  const cur = Taste.get();
  const selGenres = new Set((cur.genres || []).map(g => g.trim()).filter(Boolean));
  const selArtists = new Map((cur.artists || []).filter(a => a && a.name).map(a => [a.name.toLowerCase(), a]));
  let step = 1, allGenres = [], artistHits = [], artistBusy = false, qGenre = '', qArtist = '';
  const hasGenre = g => [...selGenres].some(x => x.toLowerCase() === g.toLowerCase());
  const toggleGenre = g => {
    const hit = [...selGenres].find(x => x.toLowerCase() === g.toLowerCase());
    if (hit) selGenres.delete(hit); else if (selGenres.size < 30) selGenres.add(g.trim());
  };
  modal({
    title: '', ok: null, cancel: null, body: '<div class="taste-wrap" id="taste-m-body"></div>',
    init: (w, done) => {
      w.querySelector('.modal').classList.add('wide-taste');
      const h3 = w.querySelector('.modal > h3');
      if (h3) h3.remove();
      const box = w.querySelector('#taste-m-body');

      const fetchArtists = debounce(async () => {
        artistBusy = true; renderResults();
        const d = await Taste.searchArtists(qArtist.trim(), [...selGenres]);
        artistHits = d.artists || [];
        artistBusy = false; renderResults();
      }, 260);

      const renderPicked = () => {
        const el = box.querySelector('#t-picked');
        if (!el) return;
        if (step === 1) {
          el.innerHTML = [...selGenres].map(g => `<span class="taste-tag">${esc(g)}<button type="button" data-rmg="${esc(g)}" aria-label="Remove ${esc(g)}">&times;</button></span>`).join('');
        } else {
          el.innerHTML = [...selArtists.values()].map(a => `<span class="taste-tag">${esc(a.name)}<button type="button" data-rma="${esc(a.name.toLowerCase())}" aria-label="Remove ${esc(a.name)}">&times;</button></span>`).join('');
        }
      };

      const renderResults = () => {
        const body = box.querySelector('#t-body');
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
          if (q && !exact) h += `<div style="margin-bottom:10px"><button type="button" class="tg-pill" data-addcustom="${esc(q)}">+ Add "${esc(q)}" as a favorite artist</button></div>`;
          if (!artistHits.length) {
            h += '<div class="muted" style="padding:28px;text-align:center">Type any artist name above to search your library and external music.</div>';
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
        box.innerHTML = `<div class="taste-head">
            <h3 style="margin:0;font-size:21px;font-weight:800">${step === 1 ? (opts.onboarding ? `What music does ${esc(who)} like?` : 'Favorite genres') : 'Pick favorite artists'}</h3>
            <div class="taste-steps"><span class="taste-dot${step === 1 ? ' on' : ''}"></span><span class="taste-dot${step === 2 ? ' on' : ''}"></span><span>${step} / 2</span></div>
          </div>
          <div class="taste-sub">${step === 1 ? 'Select genres you love — or search to add any genre. Axdio will populate music to match.' : 'Search for any artist (from your library, external sources, or anywhere). We\'ll also surface similar artists.'}</div>
          <div class="taste-search">${ic('search')}<input id="t-q" type="search" autocomplete="off" placeholder="${step === 1 ? 'Search or add any genre…' : 'Search any artist…'}" value="${esc(step === 1 ? qGenre : qArtist)}"></div>
          <div class="taste-picked" id="t-picked"></div>
          <div class="taste-body" id="t-body"></div>
          <div class="taste-foot">
            ${step === 1
              ? `<button type="button" class="btn ghost sm" data-tskip>${opts.onboarding ? 'Skip for now' : 'Cancel'}</button><button type="button" class="btn primary" data-tnext>Next: Favorite artists</button>`
              : `<button type="button" class="btn ghost sm" data-tback>Back</button><button type="button" class="btn primary" data-tdone>Save &amp; populate music</button>`}
          </div>`;
        renderResults();
        const inp = box.querySelector('#t-q');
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
            else { fetchArtists.flush ? fetchArtists.flush() : Taste.searchArtists(val, [...selGenres]).then(d => { artistHits = d.artists || []; artistBusy = false; renderResults(); }); }
          });
          setTimeout(() => inp.focus(), 10);
        }
      };

      renderStep();
      Taste.genres().then(g => { allGenres = g; if (step === 1) renderResults(); });

      box.addEventListener('click', async e => {
        const tg = e.target.closest('[data-tg]');
        if (tg) { toggleGenre(tg.dataset.tg); if (qGenre.trim().toLowerCase() === tg.dataset.tg.toLowerCase()) { qGenre = ''; const inp = box.querySelector('#t-q'); if (inp) inp.value = ''; } renderResults(); return; }
        const rmg = e.target.closest('[data-rmg]');
        if (rmg) { toggleGenre(rmg.dataset.rmg); renderResults(); return; }
        const ta = e.target.closest('[data-ta]');
        if (ta) {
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
          const name = addc.dataset.addcustom.trim();
          if (name && selArtists.size < 40) selArtists.set(name.toLowerCase(), { name });
          qArtist = ''; const inp = box.querySelector('#t-q'); if (inp) inp.value = '';
          renderResults();
          return;
        }
        const rma = e.target.closest('[data-rma]');
        if (rma) { selArtists.delete(rma.dataset.rma); renderResults(); return; }
        if (e.target.closest('[data-tskip]')) {
          if (opts.onboarding) await Taste.skip();
          done(null); return;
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
          btn.disabled = true; btn.textContent = 'Building your feed…';
          await Taste.save({ genres: [...selGenres], artists: [...selArtists.values()], done: true, skipped: false });
          done(true);
          go('home', {}, { replace: true, force: true });
          toast('Your Home feed has been personalized!');
        }
      });
    },
  });
}

async function importPlaylistUrlDlg() {
  if (!U.token) { toast('Log in first to import and sync playlist links'); return; }
  modal({
    title: 'Import / sync from playlist link', ok: null, cancel: 'Close',
    body: `<p class="muted" style="margin:0 0 12px;font-size:13.5px">Paste a public M3U8, CSV, XSPF, Deezer, Spotify, or YouTube playlist URL. Save it to keep re-syncing new songs anytime.</p>
      <label class="lbl" for="ipu-url">Playlist URL</label>
      <input class="field" id="ipu-url" type="url" placeholder="https://…">
      <label class="lbl" for="ipu-name">Playlist name (optional)</label>
      <input class="field" id="ipu-name" placeholder="Leave blank to use source title">
      <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" id="ipu-get"${Src.on() ? ' checked' : ''}> Auto-queue missing songs via external downloader on sync</label>
      <div class="form-err" id="ipu-err"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button type="button" class="btn primary sm" data-ipu-go>Import &amp; save link</button></div>
      <div id="ipu-list" style="margin-top:16px"></div>`,
    init: (w, done) => {
      const box = w.querySelector('#ipu-list'), err = w.querySelector('#ipu-err');
      const loadSynced = async () => {
        try {
          const list = await PlIO.synced.list();
          box.innerHTML = list.length ? `<div class="lbl" style="margin-top:0">Saved playlist links (${list.length})</div>` + list.map(s => `
            <div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--line)">
              <div class="flex1" style="min-width:0"><b class="ell" style="display:block;font-size:13.5px">${esc(s.name)}</b><small class="muted">${s.found || 0}/${s.total || 0} in library</small></div>
              <button type="button" class="btn ghost sm" data-ipu-sync="${esc(s.id)}">Sync now</button>
              <button type="button" class="btn danger sm" data-ipu-del="${esc(s.id)}">Remove</button>
            </div>`).join('') : '';
        } catch (e) { /* ignore */ }
      };
      loadSynced();
      w.addEventListener('click', async e => {
        if (e.target.closest('[data-ipu-go]')) {
          const url = w.querySelector('#ipu-url').value.trim(), name = w.querySelector('#ipu-name').value.trim(), autoGet = !!w.querySelector('#ipu-get').checked;
          if (!url) { err.textContent = 'Paste a playlist link.'; return; }
          err.textContent = '';
          const btn = e.target.closest('[data-ipu-go]'); btn.disabled = true; btn.textContent = 'Importing…';
          try {
            const r = await PlIO.synced.add(url, name, autoGet);
            toast(`Imported "${r.synced.name}" (${r.found} of ${r.total} songs in library)`);
            await AX.api('/api/user/sync').then(() => refreshAll());
            w.querySelector('#ipu-url').value = ''; w.querySelector('#ipu-name').value = '';
            loadSynced();
          } catch (ex) { err.textContent = ex.message; }
          btn.disabled = false; btn.textContent = 'Import & save link';
          return;
        }
        const sb = e.target.closest('[data-ipu-sync]');
        if (sb) {
          sb.disabled = true; sb.textContent = 'Syncing…';
          try {
            const r = await PlIO.synced.sync(sb.dataset.ipuSync);
            toast(`Synced "${r.name}": ${r.found}/${r.total} matched${r.queued ? `, ${r.queued} queued to download` : ''}`);
            refreshAll(); loadSynced();
          } catch (ex) { toast(ex.message); sb.disabled = false; sb.textContent = 'Sync now'; }
          return;
        }
        const db = e.target.closest('[data-ipu-del]');
        if (db) { await PlIO.synced.remove(db.dataset.ipuDel); loadSynced(); toast('Removed synced link'); }
      });
    },
  });
}
// Plugins' player scripts set up now (see web/app/plugins.js), and redraw what they add to.
function attachPlugins() {
  const PX = window.AX.Plugins;
  if (!PX) return;
  const want = new Set();
  const redraw = debounce(() => {
    const v = V.route && V.route.view, all = want.has('all');
    if (v === 'plugin' && (all || want.has('page'))) render(view.scrollTop);
    else if (v === 'home' && (all || want.has('home'))) render(view.scrollTop);
    else if (v === 'settings' && (all || want.has('settings'))) render(view.scrollTop);
    want.clear();
  }, 40);
  PX.attach({ platform: 'desktop', buttonClass: 'btn ghost sm', go: (plugin, page, query) => go('plugin', { plugin, page, query }), refresh: what => { want.add(what); redraw(); } });
  PX.ready = true;
  if (V.route && V.route.view === 'plugin') render(view.scrollTop);
}

Object.assign(UI, {
  party(v) {
    const n = v && window.AX.Party ? window.AX.Party.unread : 0, badge = n > 99 ? '99+' : n || '';
    for (const b of [byId('btn-party'), byId('btn-party-top')]) {
      if (!b) continue;
      b.classList.toggle('on', !!v);
      const e = b.querySelector('.badge'); if (e) e.textContent = badge;
      b.setAttribute('aria-label', n ? `Listening party, ${n} new message${n === 1 ? '' : 's'}` : 'Listening party');
    }
    if (RP.mode === 'party') layout();
  },
  openParty() { if (RP.mode !== 'party') setPanel('party'); },
  book: onBook, track: onTrack, playState: onPlayState, queue: onQueue, progress: onProgress, volume: onVolume, lyrics: onLyrics, lyricLine: onLyricLine,
  remote: onRemote, appOffer: onAppOffer, dirty: markDirty, refresh: refreshAll, toast, confirm: confirmDlg, online: () => { if (V.route) render(view.scrollTop); }, social: onSocial,
  pickPlaylist: ids => openMenu(innerWidth / 2 - 120, innerHeight - 380, playlistSub(ids)), openItem,
});
Object.assign(window.AX, { go, render, SEL, openMenu });   // debug handles
boot().catch(err => { console.error(err); Boot.log('WARN', 'Startup error: ' + err.message); Boot.done(); });
}

// A page cached from an older version may not load the shared scripts yet: fetch whatever is missing first.
(function bootstrap() {
  const need = [!window.AX && '/web/app/core.js?v=3.2.0', !(window.AX && window.AX.Social) && '/web/app/social.js?v=1.0.0', !(window.AX && window.AX.Party) && '/web/app/party.js?v=1.0.0', !(window.AX && window.AX.Vis) && '/web/app/immersive.js?v=1.0.0', !(window.AX && window.AX.ChatMedia) && '/web/app/chatmedia.js?v=1.0.0', !(window.AX && window.AX.Rewind) && '/web/app/rewind.js?v=1.0.0', !(window.AX && window.AX.Stats) && '/web/app/stats.js?v=1.0.0', !(window.AX && window.AX.Daily) && '/web/app/daily.js?v=1.0.0', !(window.AX && window.AX.Discover) && '/web/app/discover.js?v=1.1.0', !(window.AX && window.AX.Achieve) && '/web/app/achieve.js?v=1.0.0', !(window.AX && window.AX.Notes) && '/web/app/notes.js?v=1.0.0', !(window.AX && window.AX.Chart) && '/web/app/charts.js?v=1.0.0', !(window.AX && window.AX.Karaoke) && '/web/app/karaoke.js?v=1.0.0', !(window.AX && window.AX.Moments) && '/web/app/moments.js?v=1.0.0', !(window.AX && window.AX.Plugins) && '/web/app/plugins.js?v=1.0.0'].filter(Boolean);
  const next = () => {
    const src = need.shift();
    if (!src) { axdioDesktop(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = next;
    document.head.appendChild(s);
  };
  next();
})();
