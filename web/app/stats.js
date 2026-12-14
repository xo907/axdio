/* Axdio — Your stats: a listener's own numbers for the last 30 days, a year or all time (loaded after core.js).
   Totals, minutes over time, when they listen (weekday × hour), top artists, albums, songs, genres and decades, and how
   much was new to them. Everything comes from GET /api/stats, which only ever answers for the signed-in listener. */
(() => {
'use strict';
const AX = window.AX;
if (!AX || AX.Stats) return;
const { UI, U, esc, ic, api, coverUrl, L, feat } = AX;
const S = { d: null, el: null, range: '30d', y: 0, busy: 0, view: 'stats', imp: null };
const nf = n => Number(n || 0).toLocaleString();
const on = () => !!(U.token && feat('stats'));
const DAYS = [1, 2, 3, 4, 5, 6, 7].map(i => new Date(2024, 0, i).toLocaleDateString([], { weekday: 'short' }));     // 1 Jan 2024 was a Monday
const DAYS_LONG = [1, 2, 3, 4, 5, 6, 7].map(i => new Date(2024, 0, i).toLocaleDateString([], { weekday: 'long' }));
const fmtHour = h => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
const fmtDay = (iso, o = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString([], o);
const plural = (n, one, many) => `${nf(n)} ${n === 1 ? one : (many || one + 's')}`;
function mins(n) {
  if (n >= 600) return `${nf(Math.round(n / 60))} h`;
  if (n >= 60) return `${Math.floor(n / 60)} h ${n % 60} min`;
  return `${nf(n)} min`;
}
const coverImg = (rel, cls = '') => { const t = rel && L.byRel.get(rel); return t && t.hc ? `<img class="${cls}" src="${esc(coverUrl(rel))}" alt="" loading="lazy">` : `<span class="st-noart ${cls}">${ic('note', 'sm')}</span>`; };
function artistOf(a) {
  const ar = L.artistByKey && L.artistByKey.get(String(a.name || '').toLowerCase());
  if (ar) return ar;
  const t = L.byRel.get(a.rel); return t ? L.artists[t.artistId] : null;
}

/* ---- Loading ---- */
async function load() {
  const n = ++S.busy;
  const q = new URLSearchParams({ range: S.range, tz: String(new Date().getTimezoneOffset()) });
  if (S.range === 'year') q.set('y', S.y);
  let d = null;
  try { d = await api('/api/stats?' + q); } catch (e) { d = { error: (e && e.message) || 'Couldn\'t load your stats.' }; }
  if (n !== S.busy || !S.el) return;
  S.d = d;
  paint();
}

/* ---- Pieces ---- */
function rangeName() {
  const now = new Date().getFullYear();
  return S.range === '30d' ? 'the last 30 days' : S.range === 'year' ? (S.y === now ? 'this year' : String(S.y)) : 'all time';
}
function chips(d) {
  const now = new Date().getFullYear();
  const years = [...new Set([now, ...((d && d.years) || [])])].filter(y => y <= now).sort((a, b) => b - a).slice(0, 6);
  const b = (r, y, label) => { const cur = S.range === r && (r !== 'year' || S.y === y); return `<button class="st-chip${cur ? ' on' : ''}" data-st="range" data-r="${r}" data-y="${y || ''}" aria-pressed="${cur}">${esc(label)}</button>`; };
  return `<div class="st-chips" role="group" aria-label="Period">${b('30d', 0, 'Last 30 days')}${years.map(y => b('year', y, y === now ? 'This year' : String(y))).join('')}${b('all', 0, 'All time')}</div>`;
}
function change(d) {
  if (d.prev_minutes == null) return '';
  const word = S.range === '30d' ? 'the 30 days before' : `${S.y - 1}`;
  if (!d.prev_minutes) return d.minutes ? `<small>Nothing in ${esc(word)} to compare with</small>` : '';
  const p = Math.round((d.minutes - d.prev_minutes) / d.prev_minutes * 100);
  if (p === 0) return `<small>About the same as ${esc(word)}</small>`;
  return `<small>${nf(Math.abs(p))}% ${p > 0 ? 'more' : 'less'} than ${esc(word)}</small>`;
}
function tiles(d) {
  const t = [
    [`${nf(d.minutes)}`, 'minutes listened', d.minutes >= 120 ? `<small>${mins(d.minutes)} of music</small>` + change(d) : change(d)],
    [nf(d.plays), 'plays', `<small>${plural(d.songs, 'song')}</small>`],
    [nf(d.artists), d.artists === 1 ? 'artist' : 'artists', `<small>${plural(d.albums, 'album')}</small>`],
    [nf(d.active_days), d.active_days === 1 ? 'day with music' : 'days with music', d.active_days ? `<small>${mins(d.per_day)} a day on those days</small>` : ''],
    [nf(d.streak), 'current streak (days in a row)', d.longest_streak > 1 ? `<small>Longest in ${esc(rangeName())}: ${plural(d.longest_streak, 'day')}</small>` : ''],
  ];
  return `<div class="st-tiles">${t.map(([v, l, x]) => `<div class="st-tile"><b>${v}</b><span>${esc(l)}</span>${x || ''}</div>`).join('')}</div>`;
}
function bucketName(d, k, long) {
  if (d.step === 'day') return fmtDay(k, long ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'short', day: 'numeric' });
  if (d.step === 'year') return k;
  const [y, m] = k.split('-').map(Number), dt = new Date(y, m - 1, 15);
  return dt.toLocaleDateString([], long || d.range === 'all' ? { month: long ? 'long' : 'short', year: 'numeric' } : { month: 'short' });
}
function timeline(d, W) {
  const tl = d.timeline || [];
  if (!tl.length || !tl.some(t => t.min)) return '';
  const H = innerWidth < 560 ? 160 : 190, top = 10, bot = 26, n = tl.length, gap = n > 40 ? 1 : 2;
  const max = Math.max(...tl.map(t => t.min)), GUT = 52, bw = (W - GUT) / n, hrs = max >= 120, u = hrs ? 60 : 1;
  const nice = (() => { const raw = max / u / 3, p = Math.pow(10, Math.floor(Math.log10(raw || 1))); return u * ([1, 2, 5, 10].map(m => m * p).find(s => s >= raw) || raw); })();
  const scale = Math.max(max, nice * 3), y = v => H - bot - (H - top - bot) * v / scale;
  let grid = '', ticks = '';
  for (let v = nice; v <= scale + .001; v += nice) {
    grid += `<line x1="0" x2="${W - GUT + 4}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`;
    ticks += `<text x="${W}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(hrs ? nf(+(v / 60).toFixed(1)) + ' h' : nf(v) + ' min')}</text>`;
  }
  const every = Math.max(1, Math.ceil(n / Math.max(3, Math.floor((W - GUT) / 90))));
  const bars = tl.map((t, i) => {
    const x = i * bw + gap / 2, w = Math.max(1, bw - gap), h = Math.max(t.min ? 2 : 0, (H - top - bot) * t.min / scale);
    const tip = `${bucketName(d, t.k, true)}: ${mins(t.min)}${t.new ? `, ${plural(t.new, 'new song')}` : ''}`;
    const label = (i % every === 0) ? `<text class="st-x" x="${(x + w / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(bucketName(d, t.k))}</text>` : '';
    return `<g class="st-bar" data-tip="${esc(tip)}"><rect class="st-hit" x="${(i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H - bot}"/>`
      + (h ? `<path d="${barPath(x, H - bot - h, w, h)}"/>` : '') + `<title>${esc(tip)}</title></g>${label}`;
  }).join('');
  const peak = tl.reduce((a, b) => b.min > a.min ? b : a);
  return section('Minutes over time', `Busiest ${d.step}: ${bucketName(d, peak.k, true)}, ${mins(peak.min)}`,
    `<div class="st-chart"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Minutes listened per ${d.step}"><g class="st-grid">${grid}</g>${bars}<g class="st-grid">${ticks}</g></svg><div class="st-tip" hidden></div></div>`);
}
function barPath(x, y, w, h) {   // rounded at the top, square on the baseline
  const r = Math.min(4, w / 2, h);
  return `M${x.toFixed(1)},${(y + h).toFixed(1)}V${(y + r).toFixed(1)}Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)}H${(x + w - r).toFixed(1)}Q${(x + w).toFixed(1)},${y.toFixed(1)} ${(x + w).toFixed(1)},${(y + r).toFixed(1)}V${(y + h).toFixed(1)}Z`;
}
function clock(d) {
  const heat = d.heat || [], total = heat.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
  if (!total) return d.plays && d.old ? section('When you listen', '', '<p class="st-note">These plays come from before Axdio kept the time of each play, so there\'s no clock for them.</p>') : '';
  const max = Math.max(...heat.flat()), byDay = heat.map(r => r.reduce((a, b) => a + b, 0)), byHour = Array.from({ length: 24 }, (_, h) => heat.reduce((s, r) => s + r[h], 0));
  const bestDay = byDay.indexOf(Math.max(...byDay)), bestHour = byHour.indexOf(Math.max(...byHour));
  const level = v => v ? Math.min(4, 1 + Math.floor(4 * v / (max + 1))) : 0;
  let grid = '<div class="st-heat" role="table" aria-label="Plays by weekday and hour">';
  heat.forEach((r, di) => {
    grid += `<div class="st-hr" role="row"><span class="st-hd" role="rowheader">${esc(DAYS[di])}</span>`;
    r.forEach((v, h) => { const tip = `${DAYS_LONG[di]}, ${fmtHour(h)}: ${plural(v, 'play')}`; grid += `<i class="l${level(v)}" role="cell" title="${esc(tip)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}"></i>`; });
    grid += '</div>';
  });
  grid += `<div class="st-hr st-hx" aria-hidden="true"><span class="st-hd"></span>${Array.from({ length: 24 }, (_, h) => `<i>${h % 6 === 0 ? esc(fmtHour(h)) : ''}</i>`).join('')}</div></div>`;
  const legend = `<div class="st-legend" aria-hidden="true"><span>Fewer plays</span>${[0, 1, 2, 3, 4].map(l => `<i class="l${l}"></i>`).join('')}<span>More</span></div>`;
  const busy = d.busiest && d.busiest.minutes ? ` Your biggest day: ${fmtDay(d.busiest.date)}, ${mins(d.busiest.minutes)}.` : '';
  return section('When you listen', '', `<p class="st-lead">You listen most on ${esc(DAYS_LONG[bestDay])}s, and most around ${esc(fmtHour(bestHour))}.${esc(busy)}</p><div class="st-chart st-heatwrap">${grid}<div class="st-tip" hidden></div></div>${legend}`);
}
function discovery(d) {
  if (!d.songs) return '';
  let h;
  if (d.library && d.library.total) {
    h = `<div class="st-new"><div><b>${nf(Math.round(100 * d.library.played / d.library.total))}%</b><span>of the library played at least once</span></div>`
      + `<ul><li><b>${nf(d.library.played)}</b> of ${plural(d.library.total, 'song')} in the library played</li><li><b>${nf(d.artists)}</b> ${d.artists === 1 ? 'artist' : 'artists'} heard</li><li><b>${nf(d.albums)}</b> ${d.albums === 1 ? 'album' : 'albums'} played from</li></ul></div>`;
  } else {
    h = `<div class="st-new"><div><b>${nf(d.new_rate)}%</b><span>of the songs you played in ${esc(rangeName())} were new to you</span></div>`
      + `<ul><li><b>${nf(d.new_songs)}</b> ${d.new_songs === 1 ? 'song' : 'songs'} played for the first time</li><li><b>${nf(d.new_artists)}</b> ${d.new_artists === 1 ? 'artist' : 'artists'} heard for the first time</li></ul></div>`;
  }
  if (d.old && !d.library) h += `<p class="st-note">Songs from your listening before ${d.since ? esc(fmtDay(d.since, { month: 'long', year: 'numeric' })) : 'Axdio kept a log'} count in the totals, but not as new finds.</p>`;
  return section(d.library ? 'How much you\'ve explored' : 'New to you', '', h);
}
function section(title, sub, body, cls = '') { return `<section class="st-sec ${cls}"><div class="st-sh"><h3>${esc(title)}</h3>${sub ? `<span>${esc(sub)}</span>` : ''}</div>${body}</section>`; }
function topArtists(d) {
  if (!d.top_artists.length) return '';
  return section('Top artists', '', `<ol class="st-list">${d.top_artists.map((a, i) => { const ar = artistOf(a), c = ar && ar.cover ? coverUrl(ar.cover) : '';
    return `<li ${ar ? `data-st="open" data-k="artist" data-id="${ar.id}" role="button" tabindex="0"` : ''}><span class="st-n">${i + 1}</span>${c ? `<img class="round" src="${esc(c)}" alt="" loading="lazy">` : coverImg(a.rel, 'round')}<span class="st-t"><b>${esc(a.name)}</b><small>${mins(a.minutes)} · ${plural(a.plays, 'play')}</small></span></li>`; }).join('')}</ol>`);
}
function topAlbums(d) {
  if (!d.top_albums.length) return '';
  return section('Top albums', '', `<ol class="st-list">${d.top_albums.map((a, i) => { const t = L.byRel.get(a.rel);
    return `<li ${t ? `data-st="open" data-k="album" data-id="${t.albumId}" role="button" tabindex="0"` : ''}><span class="st-n">${i + 1}</span>${coverImg(a.rel)}<span class="st-t"><b>${esc(a.title)}</b><small>${esc(a.artist)} · ${plural(a.plays, 'play')}</small></span></li>`; }).join('')}</ol>`);
}
function topSongs(d) {
  if (!d.top_songs.length) return '';
  const can = d.top_songs.some(s => L.byRel.get(s.rel));
  return section('Top songs', '', (can ? `<button class="st-play" data-st="play" data-at="0">${ic('play', 'sm')} Play your top ${d.top_songs.length}</button>` : '')
    + `<ol class="st-list st-two">${d.top_songs.map((s, i) => `<li data-st="play" data-at="${i}" role="button" tabindex="0"><span class="st-n">${i + 1}</span>${coverImg(s.rel)}<span class="st-t"><b>${esc(s.title)}</b><small>${esc(s.artist)} · ${plural(s.plays, 'play')}</small></span></li>`).join('')}</ol>`);
}
function shares(title, items, kind) {
  if (!items.length) return '';
  const max = Math.max(...items.map(x => x.minutes)) || 1;
  const B = AX.Browse;
  return section(title, 'Share of your listening time', `<ul class="st-shares">${items.map(x => {
    const key = kind === 'genre' ? x.key : String(x.decade), name = kind === 'genre' ? x.name : `${x.decade}s`;
    const open = B && (kind === 'genre' ? B.genre(key) : B.decade(key));
    return `<li ${open ? `data-st="open" data-k="${kind}" data-id="${esc(key)}" role="button" tabindex="0"` : ''} title="${esc(`${name}: ${mins(x.minutes)}`)}"><span class="st-sn">${esc(name)}</span><span class="st-track"><i style="width:${Math.max(2, 100 * x.minutes / max).toFixed(1)}%"></i></span><span class="st-sv">${x.share < 1 && x.minutes ? '<1' : nf(x.share)}%</span></li>`;
  }).join('')}</ul>`);
}

/* ---- Bring your listening history (POST /api/stats/import: a preview first, then ?commit=1 adds the plays) ---- */
const HOW = [
  ['Spotify', 'On Spotify\'s Privacy page (spotify.com/account/privacy), ask for <b>Extended streaming history</b> (every year you\'ve used Spotify) or <b>Account data</b> (the last year). Upload the zip as it is — or connect Spotify below to pull your 50 most recent plays.'],
  ['YouTube Music', 'Export your YouTube &amp; YouTube Music history as JSON from <b>Google Takeout</b> (takeout.google.com) and upload the zip or <code>watch-history.json</code> — or connect YouTube Music cookies to pull recent plays directly.'],
  ['Last.fm', 'Pull your recent scrobbles straight from your connected Last.fm account below, or upload a Last.fm CSV export.'],
  ['ListenBrainz', 'Pull your recent listens straight from your connected ListenBrainz account below, or upload an export zip from listenbrainz.org.'],
];
const LIVE_HIST = [
  ['spotify', 'Spotify', 'Last 50 plays'],
  ['ytmusic', 'YouTube Music', 'Recent plays'],
  ['lastfm', 'Last.fm', 'Up to 5,000 scrobbles'],
  ['listenbrainz', 'ListenBrainz', 'Up to 5,000 listens'],
];
function focusTop() { const box = S.el && S.el.querySelector('.st-body'); if (box) box.scrollTop = 0; const f = S.el && S.el.querySelector('.st-body button'); if (f) f.focus(); }
async function loadImported() {
  try {
    const [d, lnk] = await Promise.all([api('/api/stats/import'), api('/api/user/linked').catch(() => null)]);
    if (S.imp) { S.imp.list = d.imported || []; S.imp.linked = lnk; if (S.view === 'import') paint(); }
  } catch (e) { /* the list stays as it was */ }
}
async function pullLinkedHistory(provider, commit) {
  const st = S.imp; if (!st || st.busy) return;
  st.busy = commit ? 'add' : 'pull'; st.pullSrc = provider; st.err = ''; paint();
  try {
    const d = await api('/api/user/linked/' + encodeURIComponent(provider) + '/history' + (commit ? '?commit=1' : ''), {});
    if (S.imp !== st) return;
    st.busy = '';
    st.list = d.imported || st.list;
    if (commit) {
      if (UI.toast) UI.toast(d.plays ? `Added ${plural(d.plays, 'play')} from ${d.name}` : 'Nothing new to add');
      S.view = 'stats'; S.imp = null; S.range = 'all'; S.d = null; paint(); focusTop(); load();
      return;
    }
    st.files = null; st.prev = d; st.prevProvider = provider; paint();
  } catch (e) {
    if (S.imp !== st) return;
    st.busy = ''; st.err = (e && e.message) || 'Couldn\'t fetch history from that account.'; st.prev = null; st.prevProvider = ''; paint();
  }
}
function pickFiles() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = '.zip,.json,.jsonl,.csv,application/zip,application/json,text/csv'; inp.style.display = 'none';
  inp.addEventListener('change', () => { const f = [...inp.files]; inp.remove(); if (f.length && S.imp) { S.imp.files = f; S.imp.prev = null; readFiles(false); } });
  inp.addEventListener('cancel', () => inp.remove());
  document.body.appendChild(inp); inp.click();
}
async function readFiles(commit) {
  const st = S.imp; if (!st || !st.files || st.busy) return;
  const size = st.files.reduce((a, f) => a + f.size, 0);
  if (size > 64 * 1024 * 1024) { st.err = 'Those files are bigger than 64 MB together. Upload them a few at a time.'; st.files = null; paint(); return; }
  st.busy = commit ? 'add' : 'read'; st.err = ''; paint();
  const fd = new FormData(); st.files.forEach(f => fd.append('file', f, f.name));
  const headers = {}; if (U.token) headers['X-Auth-Token'] = U.token;
  let d = null, ok = false;
  try {
    const res = await fetch('/api/stats/import' + (commit ? '?commit=1' : ''), { method: 'POST', headers, body: fd, cache: 'no-store' });
    try { d = await res.json(); } catch (e) { /* not JSON */ }
    ok = res.ok;
    if (!ok && !(d && d.error)) d = { error: res.status === 413 ? 'Those files are too big to upload at once. Upload them a few at a time.' : 'Couldn\'t read those files.' };
  } catch (e) { d = { error: 'Couldn\'t reach the server. Check your connection and try again.' }; }
  if (S.imp !== st) return;
  st.busy = '';
  if (!ok) { st.err = d.error; st.files = null; st.prev = null; paint(); return; }
  st.list = d.imported || st.list;
  if (commit) {
    if (UI.toast) UI.toast(d.plays ? `Added ${plural(d.plays, 'play')} from ${d.name}` : 'Nothing new to add');
    S.view = 'stats'; S.imp = null; S.range = 'all'; S.d = null; paint(); focusTop(); load();
    return;
  }
  st.prev = d; paint();
}
async function removeImported(src, name) {
  const st = S.imp; if (!st || st.busy) return;
  if (st.confirm !== src) { st.confirm = src; paint(); const k = S.el.querySelector('[data-st="remove"][data-sure]'); if (k) k.focus(); return; }   // asked in the row: dialogs open under this overlay on the phone
  st.confirm = null; st.busy = 'remove'; paint();
  try {
    const d = await api('/api/stats/import?source=' + encodeURIComponent(src), undefined, 'DELETE');
    st.list = d.imported || []; st.prev = null; st.files = null;          // what the preview said is out of date now
    if (UI.toast) UI.toast(`Removed ${plural(d.removed, 'play')} from ${name}`);
    if (S.d) S.d.imported = st.list;
  } catch (e) { st.err = (e && e.message) || 'Couldn\'t remove them.'; }
  st.busy = '';
  if (S.imp === st) paint();
}
function preview(p) {
  const range = p.first ? (p.first === p.last ? fmtDay(p.first, { month: 'long', day: 'numeric', year: 'numeric' })
    : `${fmtDay(p.first, { month: 'long', year: 'numeric' })} to ${fmtDay(p.last, { month: 'long', year: 'numeric' })}`) : '';
  const li = [];
  if (p.plays) li.push(`<li><b>${nf(p.songs)}</b> ${p.songs === 1 ? 'song' : 'songs'} from your library${range ? `, ${esc(range)}` : ''}</li>`);
  if (p.already) li.push(`<li><b>${nf(p.already)}</b> ${p.already === 1 ? 'play is' : 'plays are'} already here and left out</li>`);
  if (p.short) li.push(`<li><b>${nf(p.short)}</b> ${p.short === 1 ? 'play was' : 'plays were'} skipped early and ${p.short === 1 ? 'doesn\'t' : 'don\'t'} count</li>`);
  if (p.missing_plays) li.push(`<li><b>${plural(p.missing_plays, 'play')}</b> of ${plural(p.missing_songs, 'song')} that ${p.missing_songs === 1 ? 'isn\'t' : 'aren\'t'} in your library</li>`);
  let h = p.plays ? `<div class="st-new"><div><b>${nf(p.plays)}</b><span>${p.plays === 1 ? 'play' : 'plays'} to add from ${esc(p.name)}</span></div><ul>${li.join('')}</ul></div>`
    : `<div class="st-new st-new1"><ul>${li.join('')}</ul></div>`;
  if (p.missing_top && p.missing_top.length) h += `<p class="st-note">Most played of the ones not in your library: ${p.missing_top.map(m => esc(m.artist ? `${m.artist} – ${m.title}` : m.title) + ` (${nf(m.plays)})`).join(', ')}.</p>`;
  h += `<div class="st-acts">${p.plays ? `<button class="st-play" data-st="add" ${S.imp.busy ? 'disabled' : ''}>${S.imp.busy === 'add' ? 'Adding…' : `Add ${plural(p.plays, 'play')}`}</button>` : ''}`
    + `<button class="st-chip" data-st="cancel" ${S.imp.busy ? 'disabled' : ''}>${p.plays ? 'Cancel' : 'Choose other files'}</button></div>`;
  if (!p.plays) h = `<p class="st-lead">${p.already ? 'Nothing new to add: the plays of songs in your library are already here.' : p.short && !p.missing_plays ? 'Nothing to add: every play was skipped early.' : 'Nothing to add: none of these plays are of songs in your library.'}</p>` + h;
  return h;
}
function paintImport(box) {
  const st = S.imp || {};
  const names = st.files ? (st.files.length === 1 ? st.files[0].name : `${st.files.length} files`) : '';
  let h = `<button class="st-back" data-st="back">${ic('back', 'sm')} Your stats</button>`
    + `<h3 class="st-h">Bring your listening history</h3>`
    + `<p class="st-lead">Add the plays from another music service, with the day and time of each, so your stats, Rewind, Time capsule and play counts include them. Only songs that are in this library are added, and only you can see them.</p>`
    + `<ol class="st-how">${HOW.map(([n, t]) => `<li><b>${esc(n)}</b><span>${t}</span></li>`).join('')}</ol>`;
  const linked = st.linked || {};
  const liveReady = LIVE_HIST.filter(([k]) => linked[k] && linked[k].connected);
  if (st.busy === 'read') h += `<p class="st-lead st-busy" aria-live="polite">Reading ${esc(names)}…</p>`;
  else if (st.busy === 'pull') {
    const lbl = (LIVE_HIST.find(([k]) => k === st.pullSrc) || ['', st.pullSrc])[1];
    h += `<p class="st-lead st-busy" aria-live="polite">Fetching listening history from ${esc(lbl)}…</p>`;
  } else if (st.prev) {
    const srcLabel = st.prevProvider ? ((LIVE_HIST.find(([k]) => k === st.prevProvider) || ['', st.prev.name])[1]) : names;
    const heading = st.prevProvider ? `What was found on ${srcLabel}` : (st.files && st.files.length > 1 ? `What's in these ${st.files.length} files` : 'What\'s in this file');
    h += `<section class="st-sec"><div class="st-sh"><h3>${esc(heading)}</h3><span>${esc(srcLabel)}</span></div>${preview(Object.assign({ files: st.files ? st.files.length : 1 }, st.prev))}</section>`;
  } else {
    if (liveReady.length) {
      h += `<section class="st-sec" style="margin-top:16px"><div class="st-sh"><h3>Pull from connected accounts</h3><span>One-click live import</span></div><div class="st-acts" style="flex-wrap:wrap">${liveReady.map(([k, lbl, note]) => {
        const who = linked[k].user ? ` (${linked[k].user})` : '';
        return `<button class="st-chip" data-st="pull" data-p="${esc(k)}">${esc(lbl)}${esc(who)} · ${esc(note)}</button>`;
      }).join('')}</div></section>`;
    }
    h += `<div class="st-acts" style="margin-top:16px"><button class="st-play" data-st="pick">Choose files</button><span class="st-hint">A zip, JSON or CSV file. Pick several at once if the service gave you more than one.</span></div>`;
  }
  if (st.err) h += `<p class="st-err" role="alert">${esc(st.err)}</p>`;
  const list = st.list || [];
  if (list.length) h += `<section class="st-sec"><div class="st-sh"><h3>Already brought in</h3></div><ul class="st-imp">${list.map(x => {
    const when = `${esc(fmtDay(x.first, { month: 'short', year: 'numeric' }))} to ${esc(fmtDay(x.last, { month: 'short', year: 'numeric' }))}`, a = `data-src="${esc(x.source)}" data-name="${esc(x.name)}"`;
    if (st.confirm === x.source) return `<li class="sure"><span class="st-t"><b>Remove ${plural(x.plays, 'play')} from ${esc(x.name)}?</b><small>They come out of your stats, Rewind and play counts. Plays on Axdio stay.</small></span>`
      + `<span class="st-row"><button class="st-chip" data-st="keep">Keep</button><button class="st-chip st-danger" data-st="remove" data-sure ${a}>Remove</button></span></li>`;
    return `<li><span class="st-t"><b>${esc(x.name)}</b><small>${plural(x.plays, 'play')}, ${when}</small></span><button class="st-chip" data-st="remove" ${a} ${st.busy ? 'disabled' : ''}>${st.busy === 'remove' ? 'Removing…' : 'Remove'}</button></li>`;
  }).join('')}</ul></section>`;
  box.innerHTML = h;
}

/* ---- The overlay ---- */
function paint() {
  const box = S.el && S.el.querySelector('.st-body'), d = S.d;
  if (!box) return;
  if (S.view === 'import') { paintImport(box); return; }
  const sc = box.scrollTop;
  if (!d) { box.innerHTML = chips(null) + '<div class="st-load" aria-busy="true"></div>'; return; }
  if (d.error) { box.innerHTML = chips(null) + `<p class="st-empty">${esc(d.error)}</p>`; return; }
  let h = chips(d);
  if (!d.plays) h += `<p class="st-empty">${S.range === 'all' ? 'No plays yet. Play some music and your stats fill up as you listen.' : `Nothing played in ${esc(rangeName())}.`}</p>`
    + (!d.since || S.range === 'all' ? `<p class="st-empty st-empty2">Listened somewhere else before? <button class="st-link" data-st="import">Bring your listening history</button> from Spotify, YouTube Music, Last.fm or ListenBrainz.</p>` : '');
  else {
    h += tiles(d) + timeline(d, Math.max(260, Math.round(box.clientWidth - (innerWidth < 560 ? 28 : 40)))) + clock(d)
      + `<div class="st-cols">${topArtists(d)}${topAlbums(d)}</div>` + topSongs(d)
      + `<div class="st-cols">${shares('Top genres', d.genres, 'genre')}${shares('Decades', d.decades, 'decade')}</div>` + discovery(d);
    if (d.since) h += `<p class="st-foot">Counting since ${esc(fmtDay(d.since, { month: 'long', day: 'numeric', year: 'numeric' }))}. Only you can see these numbers.</p>`;
    const im = d.imported || [];
    h += `<p class="st-foot st-foot2">${im.length ? `Includes ${esc(im.map(x => `${plural(x.plays, 'play')} from ${x.name}`).join(' and '))}. ` : ''}`
      + `<button class="st-link" data-st="import">${im.length ? 'Manage or add more' : 'Bring your listening history from Spotify, YouTube Music, Last.fm or ListenBrainz'}</button></p>`;
  }
  box.innerHTML = h;
  box.scrollTop = sc;
}
function open() {
  if (!on()) { if (UI.toast) UI.toast('Listening stats are turned off on this server.'); return; }
  close(true);
  S.range = S.range || '30d'; S.y = S.y || new Date().getFullYear(); S.d = null; S.view = 'stats'; S.imp = null;
  const el = S.el = document.createElement('div');
  el.className = 'st'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Your stats');
  el.innerHTML = `<div class="st-card"><header><b>${ic('stats', 'sm')} Your stats</b><button class="st-x" data-st="close" aria-label="Close">${ic('close')}</button></header><div class="st-body"></div></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li[data-st]')) { e.preventDefault(); e.target.click(); } });
  el.addEventListener('pointermove', onHover);
  el.addEventListener('pointerleave', () => el.querySelectorAll('.st-tip').forEach(t => { t.hidden = true; }));
  document.addEventListener('keydown', onKey);
  paint();
  el.querySelector('.st-x').focus();
  load();
}
function onKey(e) { if (e.key === 'Escape' && S.el) { e.stopPropagation(); close(); } }
function close(now) {
  if (!S.el) return;
  const el = S.el; S.el = null; S.busy++;
  document.removeEventListener('keydown', onKey);
  if (now) { el.remove(); return; }
  el.classList.remove('on'); setTimeout(() => el.remove(), 200);
}
function onHover(e) {
  const wrap = e.target.closest('.st-chart'), tip = wrap && wrap.querySelector('.st-tip');
  S.el.querySelectorAll('.st-tip').forEach(t => { if (t !== tip) t.hidden = true; });
  if (!tip) return;
  const m = e.target.closest('[data-tip]');
  if (!m) { tip.hidden = true; return; }
  tip.textContent = m.dataset.tip; tip.hidden = false;
  const r = wrap.getBoundingClientRect(), tw = tip.offsetWidth;
  tip.style.left = Math.max(0, Math.min(r.width - tw, e.clientX - r.left - tw / 2)) + 'px';
  tip.style.top = Math.max(0, e.clientY - r.top - 42) + 'px';
}
function onClick(e) {
  if (e.target === S.el) { close(); return; }
  const b = e.target.closest('[data-st]'); if (!b) return;
  const a = b.dataset.st;
  if (a === 'close') close();
  else if (a === 'import') { S.view = 'import'; S.imp = { files: null, prev: null, prevProvider: '', linked: null, busy: '', err: '', list: (S.d && S.d.imported) || null }; paint(); focusTop(); loadImported(); }
  else if (a === 'back') { S.view = 'stats'; S.imp = null; paint(); focusTop(); }
  else if (a === 'pick') pickFiles();
  else if (a === 'pull') pullLinkedHistory(b.dataset.p, false);
  else if (a === 'add') { if (S.imp && S.imp.prevProvider) pullLinkedHistory(S.imp.prevProvider, true); else readFiles(true); }
  else if (a === 'cancel') { S.imp.files = null; S.imp.prev = null; S.imp.prevProvider = ''; S.imp.err = ''; paint(); }
  else if (a === 'remove') removeImported(b.dataset.src, b.dataset.name);
  else if (a === 'keep') { S.imp.confirm = null; paint(); }
  else if (a === 'range') { S.range = b.dataset.r; if (b.dataset.y) S.y = +b.dataset.y; S.d = null; paint(); load(); }
  else if (a === 'play') {
    const songs = (S.d && S.d.top_songs || []).map(s => L.byRel.get(s.rel)).filter(Boolean), at = (S.d.top_songs[+b.dataset.at] || {}).rel;
    if (!songs.length) return;
    const ids = songs.map(t => t.id), i = Math.max(0, songs.findIndex(t => t.rel === at));
    AX.playCtx(AX.makeCtx('list', 'stats-top', `Your top songs (${rangeName()})`, ids), i);
  } else if (a === 'open' && UI.openItem) { close(true); UI.openItem(b.dataset.k, b.dataset.id); }
}

document.addEventListener('click', e => { const c = e.target.closest('[data-act="stats"]'); if (c) { e.preventDefault(); open(); } });

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.st { position: fixed; inset: 0; z-index: 99975; background: rgba(0,0,0,.7); backdrop-filter: blur(6px); display: grid; place-items: center; opacity: 0; transition: opacity .2s; color: #fff; }
.st.on { opacity: 1; }
.st-card { width: min(940px, 100vw); height: min(92dvh, 1000px); display: flex; flex-direction: column; border-radius: 20px; background: #161616; box-shadow: 0 30px 90px rgba(0,0,0,.6); overflow: hidden; }
.st header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px 6px; }
.st header b { display: inline-flex; align-items: center; gap: 8px; font-size: 20px; font-weight: 900; }
.st header b .i { width: 22px; height: 22px; color: var(--accent, #22c55e); }
.st-x { width: 38px; height: 38px; border: 0; border-radius: 50%; background: rgba(255,255,255,.1); color: #fff; display: grid; place-items: center; cursor: pointer; }
.st-body { flex: 1; overflow-y: auto; padding: 4px 20px 24px; overscroll-behavior: contain; }
.st-chips { display: flex; gap: 8px; overflow-x: auto; padding: 6px 0 14px; scrollbar-width: none; position: sticky; top: -4px; background: #161616; z-index: 2; }
.st-chips::-webkit-scrollbar { display: none; }
.st-chip { flex-shrink: 0; height: 34px; padding: 0 14px; border-radius: 99px; border: 0; background: rgba(255,255,255,.08); color: #fff; font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }
.st-chip:hover { background: rgba(255,255,255,.14); }
.st-chip.on { background: #fff; color: #000; }
.st-load { height: 300px; }
.st-empty { opacity: .7; padding: 50px 10px; text-align: center; }
.st-tiles { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; }
.st-tile { background: rgba(255,255,255,.05); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; min-width: 0; }
.st-tile b { font-size: 26px; font-weight: 900; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.st-tile span { font-size: 13px; opacity: .75; }
.st-tile small { font-size: 12px; opacity: .55; margin-top: 6px; }
.st-tile small + small { margin-top: 2px; }
.st-sec { margin-top: 26px; min-width: 0; }
.st-sh { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.st-sh h3 { margin: 0; font-size: 17px; font-weight: 900; }
.st-sh span { font-size: 12.5px; opacity: .55; text-align: right; }
.st-lead { margin: 0 0 12px; font-size: 14px; opacity: .8; }
.st-note { margin: 10px 0 0; font-size: 12.5px; opacity: .55; }
.st-foot { margin: 28px 0 0; font-size: 12.5px; opacity: .5; text-align: center; }
.st-chart { position: relative; }
.st-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.st-grid line { stroke: rgba(255,255,255,.08); stroke-width: 1; vector-effect: non-scaling-stroke; }
.st-grid text, .st-x { fill: rgba(255,255,255,.5); font-size: 11px; }
.st-bar path { fill: var(--accent, #22c55e); }
.st-bar .st-hit { fill: transparent; }
.st-bar:hover path { opacity: .75; }
.st-tip { position: absolute; z-index: 3; pointer-events: none; background: #fff; color: #000; font-size: 12.5px; font-weight: 600; padding: 6px 10px; border-radius: 8px; white-space: nowrap; box-shadow: 0 6px 20px rgba(0,0,0,.4); }
.st-heat { display: flex; flex-direction: column; gap: 3px; }
.st-hr { display: grid; grid-template-columns: 44px repeat(24, 1fr); gap: 3px; align-items: center; }
.st-hd { font-size: 11.5px; opacity: .6; }
.st-heat i { display: block; height: 20px; border-radius: 4px; background: rgba(255,255,255,.05); }
.st-heat i.l1 { background: color-mix(in srgb, var(--accent, #22c55e) 28%, #161616); }
.st-heat i.l2 { background: color-mix(in srgb, var(--accent, #22c55e) 50%, #161616); }
.st-heat i.l3 { background: color-mix(in srgb, var(--accent, #22c55e) 75%, #161616); }
.st-heat i.l4 { background: var(--accent, #22c55e); }
.st-hx i { background: none !important; height: auto; font-style: normal; font-size: 10.5px; opacity: .5; white-space: nowrap; overflow: visible; }
.st-legend { display: flex; align-items: center; gap: 4px; justify-content: flex-end; margin-top: 8px; font-size: 11.5px; opacity: .7; }
.st-legend i { width: 14px; height: 14px; border-radius: 3px; background: rgba(255,255,255,.05); }
.st-legend i.l1 { background: color-mix(in srgb, var(--accent, #22c55e) 28%, #161616); }
.st-legend i.l2 { background: color-mix(in srgb, var(--accent, #22c55e) 50%, #161616); }
.st-legend i.l3 { background: color-mix(in srgb, var(--accent, #22c55e) 75%, #161616); }
.st-legend i.l4 { background: var(--accent, #22c55e); }
.st-legend span { margin: 0 4px; }
.st-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; }
.st-list { list-style: none; margin: 0; padding: 0; }
.st-list li { display: flex; align-items: center; gap: 12px; padding: 6px 8px; border-radius: 10px; min-width: 0; }
.st-list li[data-st] { cursor: pointer; }
.st-list li[data-st]:hover, .st-shares li[data-st]:hover { background: rgba(255,255,255,.06); }
.st-list img, .st-noart { width: 44px; height: 44px; border-radius: 6px; object-fit: cover; flex-shrink: 0; }
.st-list .round { border-radius: 50%; }
.st-noart { display: grid; place-items: center; background: rgba(255,255,255,.08); }
.st-n { width: 22px; text-align: center; font-weight: 800; opacity: .6; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.st-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.st-t b { font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-t small { font-size: 12.5px; opacity: .6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-two { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(5, auto); grid-auto-flow: column; column-gap: 28px; }
.st-play { display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 16px; border-radius: 99px; border: 0; background: var(--accent, #22c55e); color: #000; font: inherit; font-size: 13.5px; font-weight: 800; cursor: pointer; margin: 0 0 8px; }
.st-play .i { width: 16px; height: 16px; }
.st-shares { list-style: none; margin: 0; padding: 0; }
.st-shares li { display: grid; grid-template-columns: minmax(70px, 34%) 1fr 40px; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 8px; }
.st-shares li[data-st] { cursor: pointer; }
.st-sn { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.st-track { height: 8px; border-radius: 4px; background: rgba(255,255,255,.06); overflow: hidden; }
.st-track i { display: block; height: 100%; border-radius: 4px; background: var(--accent, #22c55e); }
.st-sv { font-size: 12.5px; opacity: .7; text-align: right; font-variant-numeric: tabular-nums; }
.st-new { display: grid; grid-template-columns: minmax(180px, 1fr) 2fr; gap: 20px; align-items: center; background: rgba(255,255,255,.05); border-radius: 12px; padding: 16px 18px; }
.st-new > div b { display: block; font-size: 40px; font-weight: 900; letter-spacing: -.02em; }
.st-new > div span { font-size: 13px; opacity: .7; }
.st-new ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 14px; opacity: .85; }
.st-new ul b { font-variant-numeric: tabular-nums; }
.st-link { border: 0; background: none; padding: 0; color: inherit; font: inherit; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.st-link:hover { opacity: .85; }
.st-empty2 { padding-top: 0; }
.st-foot2 { margin-top: 6px; }
.st-back { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 12px 0 6px; border-radius: 99px; border: 0; background: rgba(255,255,255,.08); color: #fff; font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; margin: 6px 0 14px; }
.st-back:hover { background: rgba(255,255,255,.14); }
.st-back .i { width: 18px; height: 18px; }
.st-h { margin: 0 0 8px; font-size: 22px; font-weight: 900; }
.st-how { list-style: none; margin: 16px 0 18px; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.st-how li { background: rgba(255,255,255,.05); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; line-height: 1.45; }
.st-how li span { opacity: .75; }
.st-how li b { font-size: 15px; }
.st-how li span b { font-size: inherit; font-weight: 700; opacity: 1; }
.st-acts { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; margin-top: 14px; }
.st-acts .st-play { margin: 0; }
.st-play[disabled], .st-chip[disabled] { opacity: .5; cursor: default; }
.st-hint { font-size: 12.5px; opacity: .6; }
.st-busy { opacity: .75; }
.st-err { margin: 12px 0 0; font-size: 14px; color: #fca5a5; }
.st-imp { list-style: none; margin: 0; padding: 0; }
.st-imp li { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,.05); }
.st-imp li + li { margin-top: 6px; }
.st-imp li.sure { flex-wrap: wrap; }
.st-imp li.sure .st-t { flex-basis: 260px; }
.st-imp li.sure .st-t b, .st-imp li.sure .st-t small { white-space: normal; }
.st-new1 { grid-template-columns: 1fr; }
.st-row { display: flex; gap: 8px; margin-left: auto; }
.st-danger { background: #ef4444; color: #fff; }
.st-danger:hover { background: #dc2626; }
.st-sh span { overflow-wrap: anywhere; }
@media (max-width: 760px) {
  .st-tiles { grid-template-columns: 1fr 1fr; }
  .st-tiles .st-tile:first-child { grid-column: 1 / -1; }
  .st-cols { grid-template-columns: 1fr; }
  .st-two { grid-template-columns: 1fr; grid-template-rows: none; grid-auto-flow: row; }
  .st-sh { flex-wrap: wrap; }
  .st-sh span { text-align: left; }
  .st-new { grid-template-columns: 1fr; gap: 12px; }
  .st-how { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .st-card { width: 100vw; height: 100dvh; border-radius: 0; }
  .st header { padding: calc(env(safe-area-inset-top, 0px) + 12px) 14px 4px; }
  .st-body { padding: 4px 14px calc(env(safe-area-inset-bottom, 0px) + 28px); }
  .st-hr { grid-template-columns: 30px repeat(24, 1fr); gap: 2px; }
  .st-heat { gap: 2px; }
  .st-heat i { height: 16px; border-radius: 3px; }
  .st-hx i { font-size: 9.5px; }
}
@media (prefers-reduced-motion: reduce) { .st { transition: none; } }
` }));

AX.Stats = { open, on };
})();
