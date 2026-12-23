// Axdio for Windows: the player from your Axdio server, as a desktop app.
// The server's own web player runs in the window; this adds what a browser tab can't: a window of its own with the
// Windows title bar buttons over the player's top bar, play / pause / next under the taskbar thumbnail and in the
// jump list, a mini player that stays on top, Discord status, a tray icon (it keeps playing when the window is
// closed), starting with Windows, updating itself, and remembering where its windows were.
// Media keys and the Windows media overlay come from the player itself (it tells the system what's playing).
const { app, BrowserWindow, WebContentsView, Tray, Menu, nativeImage, ipcMain, shell, session, net, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { Presence } = require('./discord');
const { createUpdates } = require('./updates');

const ASSETS = path.join(__dirname, '..', 'assets');
const asset = name => nativeImage.createFromPath(path.join(ASSETS, name));
const TOP = 64;                                   // the player's top bar (desktop.css --top-h)
const MINI = { width: 400, height: 112 };

// A profile of its own (for trying things out without touching the real one): AXDIO_PROFILE=<folder>.
if (process.env.AXDIO_PROFILE) app.setPath('userData', path.resolve(process.env.AXDIO_PROFILE));

// ---------- Settings (in %APPDATA%\Axdio\settings.json) ----------
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
let settings = { server: '', servers: [], bounds: null, maximized: false, closeToTray: true, trayNoticeShown: false, miniBounds: null, discord: null, update: null, lastVersion: '' };
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/^\uFEFF/, '')) }; } catch (e) { /* first run */ }
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saveTimer);
  try { fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true }); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); } catch (e) { /* read-only profile */ }
}
const LOG_FILE = path.join(app.getPath('userData'), 'axdio-app.log');
function log(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 512 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${msg}\n`);
  } catch (e) { /* nowhere to write */ }
}

// One Axdio at a time: opening it again brings the window back (or, from the jump list, plays, skips…).
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId('com.xo.axdio.desktop');    // the taskbar and notifications know it as Axdio

let win = null, mini = null, tray = null, quitting = false, presence = null;
const now = { playing: false, hasTrack: false, title: '', artist: '', album: '', art: '', pos: 0, dur: 0, liked: null };

const origin = () => { try { return new URL(settings.server).origin; } catch (e) { return ''; } };
const isServer = url => { try { return origin() && new URL(url).origin === origin(); } catch (e) { return false; } };

// ---------- Recent servers ----------
// Servers this app has connected to, newest first, so switching back is one click (the setup page, the tray menu).
// Each has its address and the server's own name (its site title), looked up when connecting.
const MAX_SERVERS = 8;
if (!Array.isArray(settings.servers)) settings.servers = [];
settings.servers = settings.servers.filter(x => x && typeof x.url === 'string' && /^https?:\/\//.test(x.url)).slice(0, MAX_SERVERS);
if (settings.server && !settings.servers.some(x => x.url === settings.server)) settings.servers.unshift({ url: settings.server, name: '', at: Date.now() });
async function serverName(url) {
  try {
    const r = await net.fetch(url + '/api/branding', { signal: AbortSignal.timeout(5000), cache: 'no-store' });
    const d = await r.json();
    return String((d && d.settings && d.settings.site_title) || '').trim().slice(0, 80);
  } catch (e) { return ''; }
}
function rememberServer(url, name) {
  const old = settings.servers.find(x => x.url === url);
  settings.servers = [{ url, name: name || (old && old.name) || '', at: Date.now() }, ...settings.servers.filter(x => x.url !== url)].slice(0, MAX_SERVERS);
  save();
}
function nameServer(url, name) {
  const x = settings.servers.find(y => y.url === url);
  if (x && name && x.name !== name) { x.name = name; save(); refreshTray(); }
}
function serverLabel(x) {
  let host = x.url;
  try { const u = new URL(x.url); host = u.host + u.pathname.replace(/\/$/, ''); } catch (e) { /* as it is */ }
  return x.name && x.name.toLowerCase() !== host.toLowerCase() ? `${x.name} (${host})` : host;
}
// The setup page in "switch" mode: the recent servers, another address, and a way back to the player.
function openSwitcher() {
  if (!win || win.isDestroyed()) return;
  closeMini(); showWindow();
  showLocal('setup.html', { server: settings.server, switch: 1 });
}

// ---------- The window ----------
function onScreen(b) {
  if (!b) return false;
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40;
  });
}

function createWindow() {
  const b = onScreen(settings.bounds) ? settings.bounds : { width: 1320, height: 840 };
  win = new BrowserWindow({
    ...b, minWidth: 820, minHeight: 560, show: false, backgroundColor: '#000000', title: 'Axdio',
    icon: path.join(ASSETS, 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: TOP },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false },
  });
  win.setMenu(null);
  if (settings.maximized) win.maximize();
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });   // --hidden: started with Windows

  const remember = () => {
    if (!win || win.isDestroyed()) return;
    settings.maximized = win.isMaximized();
    if (!settings.maximized && !win.isMinimized() && !win.isFullScreen()) settings.bounds = win.getBounds();
    save();
  };
  ['resize', 'move', 'maximize', 'unmaximize'].forEach(ev => win.on(ev, remember));

  // Closing the window keeps the music going in the tray (unless that's turned off, or Axdio is quitting).
  win.on('close', e => {
    if (quitting || !settings.closeToTray) return;
    e.preventDefault();
    win.hide();
    if (!settings.trayNoticeShown && tray) {
      settings.trayNoticeShown = true; save();
      tray.displayBalloon({ title: 'Axdio is still here', content: 'Your music keeps playing. Click the Axdio icon in the tray to open it again, or right-click it to quit.', icon: asset('icon.png'), noSound: true });
    }
  });
  win.on('show', updateThumbar);

  const wc = win.webContents;
  wc.on('did-finish-load', () => { decorate(); updateThumbar(); if (!isServer(wc.getURL())) setCaption('#000000'); });
  wc.on('did-navigate-in-page', decorate);
  wc.on('did-fail-load', (e, code, desc, url, mainFrame) => {
    if (!mainFrame || code === -3) return;            // -3: navigation replaced by another one
    if (isServer(url)) showLocal('offline.html', { server: settings.server, error: desc });
  });
  wc.on('page-title-updated', (e, title) => { e.preventDefault(); win.setTitle(title || 'Axdio'); });

  // Links: the server's own pages stay in the app (a shared song, album or artist opens in the player); the admin
  // panel and everything else open in the browser.
  wc.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    if (!isServer(url)) { e.preventDefault(); openLink(url); return; }
    const u = new URL(url);
    if (/^\/admin/.test(u.pathname)) { e.preventDefault(); shell.openExternal(url); return; }
    const share = /^\/(track|album|artist)\/[0-9A-Za-z]{11}$/.exec(u.pathname);
    if (share) { e.preventDefault(); wc.loadURL(origin() + u.pathname + '/open' + u.search); }
  });
  wc.on('before-input-event', (e, input) => keys(e, input, wc));

  if (settings.server) { win.loadURL(settings.server); waitForServer(); } else showLocal('setup.html');
}
// A server that takes a while to answer: the opening picture (the same one the player starts with) shows meanwhile,
// instead of no window at all. It goes once the page has something to show.
function waitForServer() {
  const wc = win.webContents, w = win;
  let view = null, timer = 0;
  const end = () => {
    clearTimeout(timer); wc.off('dom-ready', shown); wc.off('did-fail-load', failed);
    const v = view; view = null;
    if (!v || w.isDestroyed()) return;
    v.webContents.executeJavaScript('document.body.style.opacity = 0').catch(() => {});      // the page has the same picture beneath
    setTimeout(() => { if (!w.isDestroyed()) w.contentView.removeChildView(v); if (!v.webContents.isDestroyed()) v.webContents.close(); }, 450);
  };
  const shown = () => setTimeout(end, 150), failed = (e, code, d, url, main) => { if (main && code !== -3) setTimeout(end, 300); };
  wc.once('dom-ready', shown); wc.on('did-fail-load', failed);
  timer = setTimeout(() => {
    if (w.isDestroyed() || updates.showing()) return;
    const v = view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    v.setBackgroundColor('#00000000');
    const fit = () => { if (view === v) { const { width, height } = w.getContentBounds(); v.setBounds({ x: 0, y: 0, width, height }); } };
    w.contentView.addChildView(v); fit(); w.on('resize', fit);
    v.webContents.once('destroyed', () => { if (!w.isDestroyed()) w.removeListener('resize', fit); });
    v.webContents.loadFile(path.join(__dirname, 'opening.html'));
    v.webContents.once('did-finish-load', () => { if (view !== v) return; captionPaint('clear'); if (!process.argv.includes('--hidden')) w.show(); });
  }, 400);
}

function keys(e, input, wc) {
  if (input.type !== 'keyDown') return;
  const k = input.key, ctrl = input.control || input.meta;
  if (k === 'F5' || (ctrl && k.toLowerCase() === 'r')) { e.preventDefault(); input.shift ? wc.reloadIgnoringCache() : wc.reload(); }
  else if (k === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  else if (ctrl && input.shift && k.toLowerCase() === 'i') { e.preventDefault(); wc.toggleDevTools(); }
  else if (ctrl && input.shift && k.toLowerCase() === 'm') { e.preventDefault(); toggleMini(); }
  else if (ctrl && input.shift && k.toLowerCase() === 's') { e.preventDefault(); openSwitcher(); }
  else if (ctrl && input.shift && k.toLowerCase() === 'u') { e.preventDefault(); updates.open(); }
  else if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); wc.setZoomLevel(Math.min(3, wc.getZoomLevel() + 0.5)); }
  else if (ctrl && k === '-') { e.preventDefault(); wc.setZoomLevel(Math.max(-3, wc.getZoomLevel() - 0.5)); }
  else if (ctrl && k === '0') { e.preventDefault(); wc.setZoomLevel(0); }
  else if (input.alt && k === 'ArrowLeft' && wc.navigationHistory.canGoBack()) { e.preventDefault(); wc.navigationHistory.goBack(); }
  else if (input.alt && k === 'ArrowRight' && wc.navigationHistory.canGoForward()) { e.preventDefault(); wc.navigationHistory.goForward(); }
}

function openLink(url) {
  if (/^https?:/i.test(url) || /^mailto:/i.test(url)) shell.openExternal(url);
}

function showLocal(page, query = {}) {
  win.loadFile(path.join(__dirname, page), { query: Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v || '')])) });
}

// The player's top bar becomes the title bar: it drags the window, its buttons and search still work, and it makes
// room for the Windows buttons on the right. Other pages of the server get a thin bar to drag by.
const PLAYER_CSS = `
  #top { -webkit-app-region: drag; }
  #top button, #top input, #top a, #top .search-wrap, #top [data-act], #top .avatar-btn, #top select { -webkit-app-region: no-drag; }
  #top .top-right { margin-right: 138px; }
  .mobile-hint { display: none !important; }
`;
const PAGE_CSS = `
  html::before { content: ""; position: fixed; z-index: 2147483647; top: 0; left: 0; right: 138px; height: 10px; -webkit-app-region: drag; }
`;
// The caption buttons' backdrop follows the colour the page shows behind them (preload.js), so a theme's top bar
// runs to the window's edge; their glyphs turn dark on light themes.
let captionBg = '#000000';
function setCaption(color) {
  if (!win || win.isDestroyed()) return;
  if (color === 'clear') { captionBg = color; captionPaint('#000000', true); return; }
  if (!/^#[0-9a-f]{6}$/i.test(String(color)) || color === captionBg) return;
  captionBg = color;
  captionPaint(color);
}
function captionPaint(color, clear = color === 'clear') {
  if (clear) color = '#000000';
  const n = parseInt(color.slice(1), 16), lum = (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255;
  try { win.setTitleBarOverlay({ color: clear ? '#00000000' : color, symbolColor: lum > .55 ? '#000000' : '#ffffff', height: TOP }); } catch (e) { /* not supported here */ }
}
ipcMain.on('axdio:caption', (e, color) => { if (win && !win.isDestroyed() && e.sender === win.webContents) setCaption(String(color)); });

function decorate() {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents, url = wc.getURL();
  if (!isServer(url)) return;
  wc.executeJavaScript('!!document.getElementById("top")').then(player => wc.insertCSS(player ? PLAYER_CSS : PAGE_CSS)).catch(() => {});
}

// ---------- Driving the player ----------
// The page (preload.js) says what's playing; these drive the player's own controls.
function inPlayer(js) {
  if (!win || win.isDestroyed() || !isServer(win.webContents.getURL())) return Promise.resolve(null);
  return win.webContents.executeJavaScript(`(() => { try { const A = window.AX; if (!A) return null; ${js} } catch (e) { return null; } })()`).catch(() => null);
}
const LIKED_JS = 'const t = A.curTrack(); if (!t) return null; return t.ext ? !!(A.Src && A.Src.liked(t)) : !!(A.U && A.U.likedSet && A.U.likedSet.has(t.rel));';
const control = {
  toggle: () => inPlayer('A.togglePlay(); return 1;'),
  next: () => inPlayer('A.next(); return 1;'),
  prev: () => inPlayer('A.prev(); return 1;'),
  seek: sec => inPlayer(`A.seek(${Math.max(0, +sec || 0)}); return 1;`),
  like: async () => { await inPlayer('const t = A.curTrack(); if (t) A.toggleLike(t); return 1;'); setTimeout(refreshLiked, 250); },
};
async function refreshLiked() {
  const v = await inPlayer(LIKED_JS);
  if (v !== now.liked) { now.liked = v; sendNow(); }
}
function runCommand(c) {
  if (c === 'mini') toggleMini();
  else if (c === 'close-mini') closeMini();
  else if (c === 'expand') { closeMini(); showWindow(); }
  else if (c === 'switch-server') openSwitcher();
  else if (c === 'update') updates.open();
  else if (c.startsWith('seek:')) control.seek(c.slice(5));
  else if (control[c]) control[c]();
}
ipcMain.on('axdio:cmd', (e, c) => runCommand(String(c || '')));

ipcMain.on('axdio:state', (e, s) => {
  if (!win || e.sender !== win.webContents) return;
  const changedTrack = s.title !== now.title || s.artist !== now.artist || s.hasTrack !== now.hasTrack;
  const changedPlay = s.playing !== now.playing || s.hasTrack !== now.hasTrack;
  Object.assign(now, {
    playing: !!s.playing, hasTrack: !!s.hasTrack, title: String(s.title || '').slice(0, 200), artist: String(s.artist || '').slice(0, 200),
    album: String(s.album || '').slice(0, 200), art: /^https?:\/\//.test(s.art || '') ? s.art : '', pos: +s.pos || 0, dur: +s.dur || 0,
  });
  if (changedPlay) updateThumbar();
  if (changedTrack) { now.liked = null; refreshLiked(); }
  if (changedTrack || changedPlay) refreshTray();
  sendNow();
});
function sendNow() { if (mini && !mini.isDestroyed()) mini.webContents.send('axdio:now', now); }
ipcMain.handle('axdio:now', () => now);

function updateThumbar() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  if (!now.hasTrack) { win.setThumbarButtons([]); return; }
  win.setThumbarButtons([
    { tooltip: 'Previous', icon: asset('prev.png'), click: control.prev },
    { tooltip: now.playing ? 'Pause' : 'Play', icon: asset(now.playing ? 'pause.png' : 'play.png'), click: control.toggle },
    { tooltip: 'Next', icon: asset('next.png'), click: control.next },
  ]);
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

// ---------- Mini player ----------
// A small window that stays on top: the artwork, what's playing, the controls. Opening it puts the main window
// away; its open button brings that back.
function toggleMini(force) {
  const open = !!(mini && !mini.isDestroyed());
  if (force === false || (force == null && open)) { closeMini(); showWindow(); return; }
  if (open) { mini.show(); mini.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  const b = settings.miniBounds && onScreen({ ...settings.miniBounds, ...MINI }) ? { x: settings.miniBounds.x, y: settings.miniBounds.y }
    : { x: wa.x + wa.width - MINI.width - 24, y: wa.y + wa.height - MINI.height - 24 };
  mini = new BrowserWindow({
    ...b, ...MINI, frame: false, resizable: false, maximizable: false, minimizable: true, fullscreenable: false, alwaysOnTop: true,
    show: false, title: 'Axdio mini player', backgroundColor: '#121214', icon: path.join(ASSETS, 'icon.png'), roundedCorners: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  mini.setAlwaysOnTop(true, 'floating');
  mini.setMenu(null);
  mini.loadFile(path.join(__dirname, 'mini.html'));
  mini.once('ready-to-show', () => { mini.show(); sendNow(); });
  mini.on('moved', () => { if (mini && !mini.isDestroyed()) { settings.miniBounds = mini.getBounds(); save(); } });
  mini.on('closed', () => { mini = null; refreshTray(); });
  mini.webContents.on('before-input-event', (e, input) => {
    const k = (input.key || '').toLowerCase();
    if (input.type === 'keyDown' && (input.control || input.meta) && input.shift && k === 'm') { e.preventDefault(); toggleMini(false); }
  });
  mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mini.webContents.on('will-navigate', e => e.preventDefault());
  if (win && win.isVisible()) win.hide();
  refreshTray();
  refreshLiked();
}
function closeMini() {
  if (mini && !mini.isDestroyed()) mini.close();
  mini = null;
}

// ---------- Discord status ----------
// The app keeps a key of its own for the server's Discord feed (asked for with the listener's sign-in, through the
// player), and hands what the feed says to Discord on this computer. A helper script set up before stops by itself
// once this key is made (its own stops working).
function discordState() {
  const d = settings.discord;
  return { on: !!(d && d.key && d.server === origin()), connected: presence ? presence.connected : null };
}
function startPresence() {
  if (presence) { presence.stop(); presence = null; }
  const d = settings.discord;
  if (!d || !d.key || d.server !== origin()) return;
  presence = new Presence({
    fetch: (u, o) => net.fetch(u, o), server: d.server, key: d.key,
    onRevoked: () => { log('Discord status was turned off on the server'); settings.discord = null; save(); presence = null; refreshTray(); },
    onChange: () => refreshTray(),
  });
  presence.start();
}
async function setDiscord(on) {
  if (on) {
    const r = await inPlayer("return A.api('/api/user/presence', {}).then(d => d, e => ({ error: e.message }));");
    if (!r) return { error: 'Open the player and sign in first.' };
    if (r.error || !r.key) return { error: r.error || 'This server is older than Axdio 2.22, which Discord status in the app needs.' };
    settings.discord = { server: origin(), key: r.key }; save();
    startPresence();
    log('Discord status on');
  } else {
    if (presence) { await presence.stop(); presence = null; }
    await inPlayer("return A.api('/api/user/presence', undefined, 'DELETE').then(() => 1, () => 0);");
    settings.discord = null; save();
    log('Discord status off');
  }
  refreshTray();
  return discordState();
}
ipcMain.handle('axdio:discord-get', () => discordState());
ipcMain.handle('axdio:discord-set', (e, on) => setDiscord(!!on));

// ---------- Updates (updates.js) ----------
const updates = createUpdates({
  log, settings, saveNow, showWindow: () => { closeMini(); showWindow(); },
  window: () => win,
  playing: () => now.playing && now.hasTrack,
  quitting: on => { quitting = on; },
  changed: info => { refreshTray(); if (win && !win.isDestroyed() && isServer(win.webContents.getURL())) win.webContents.send('axdio:update-info', info); },
  // While the update screen is up, the Windows buttons float over its picture; then back on the player's colour.
  covered: on => { if (win && !win.isDestroyed()) { captionPaint(on ? 'clear' : captionBg); } },
  announce: v => {
    if (!tray) return;
    tray.displayBalloon({ title: `Axdio ${v} is here`, content: 'Click to see what\'s new and update. Or do nothing: it installs when you quit Axdio.', icon: asset('icon.png'), noSound: true });
    onBalloon = () => updates.open();
  },
  // The music goes down with the light, then pauses (so the player remembers the place), and comes back up after.
  fadeOut: ms => inPlayer(`const d = [...document.querySelectorAll('audio')], v = d.map(x => x.volume), t0 = performance.now();
    const step = () => { const k = Math.min(1, (performance.now() - t0) / ${ms}); d.forEach((x, i) => { x.volume = v[i] * (1 - k) * (1 - k); });
      if (k < 1) setTimeout(step, 40); else { if (d.some(x => !x.paused)) A.togglePlay(); setTimeout(() => d.forEach((x, i) => { x.volume = v[i]; }), 400); } }; step(); return 1;`),
  resume: async () => {
    for (let i = 0; i < 40; i++) {                    // the player may still be loading its library (and if another device plays by now, that one keeps the music)
      const r = await inPlayer("if (A.Remote && A.Remote.on) return 1; if (!A.curTrack || !A.curTrack()) return null; if ([...document.querySelectorAll('audio')].some(x => !x.paused)) return 1; A.togglePlay(); return 1;");
      if (r) return;
      await new Promise(res => setTimeout(res, 500));
    }
  },
});
ipcMain.handle('axdio:update-info', () => updates.info());

// ---------- Tray and jump list ----------
function trayMenu() {
  const d = discordState();
  return Menu.buildFromTemplate([
    { label: 'Open Axdio', click: showWindow },
    { label: mini ? 'Close the mini player' : 'Mini player', accelerator: 'Ctrl+Shift+M', click: () => toggleMini() },
    { type: 'separator' },
    ...(now.hasTrack ? [
      { label: (now.title ? `${now.title}${now.artist ? ' · ' + now.artist : ''}` : 'Now playing').slice(0, 64), enabled: false },
      { label: now.playing ? 'Pause' : 'Play', click: control.toggle },
      { label: 'Next', click: control.next },
      { label: 'Previous', click: control.prev },
      { type: 'separator' },
    ] : []),
    { label: 'Show what I play on Discord', type: 'checkbox', checked: d.on, enabled: !!origin(),
      click: m => setDiscord(m.checked).then(r => { if (r && r.error && tray) tray.displayBalloon({ title: 'Discord status', content: r.error, icon: asset('icon.png'), noSound: true }); }) },
    { label: 'Keep playing when the window is closed', type: 'checkbox', checked: settings.closeToTray, click: m => { settings.closeToTray = m.checked; save(); } },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: m => app.setLoginItemSettings({ openAtLogin: m.checked, args: ['--hidden'] }) },
    serverMenu(),
    { type: 'separator' },
    updates.ready() ? { label: `Update to Axdio ${updates.ready()}…`, accelerator: 'Ctrl+Shift+U', click: () => updates.open() }
      : { label: 'Check for updates…', accelerator: 'Ctrl+Shift+U', click: () => updates.open() },
    { label: `Axdio for Windows ${app.getVersion()}`, enabled: false },
    { label: 'Quit Axdio', click: () => { quitting = true; app.quit(); } },
  ]);
}
// Switch server: the recent servers (one click), or another one on the setup page. Also Ctrl+Shift+S in the window
// and Settings → Axdio for Windows in the player.
function serverMenu() {
  const others = settings.servers.filter(x => x.url !== settings.server);
  if (!others.length) return { label: 'Switch server…', accelerator: 'Ctrl+Shift+S', click: openSwitcher };
  return { label: 'Switch server', submenu: [
    ...settings.servers.map(x => ({ label: serverLabel(x).slice(0, 80), type: 'radio', checked: x.url === settings.server,
      click: () => { if (x.url !== settings.server) switchTo(x.url); } })),
    { type: 'separator' },
    { label: 'Another server…', accelerator: 'Ctrl+Shift+S', click: openSwitcher },
  ] };
}
async function switchTo(url) {
  showWindow();
  const r = await connect(url);
  if (!r.ok) {
    refreshTray();                                    // the menu ticks the server still in use again
    if (tray) tray.displayBalloon({ title: 'Switch server', content: r.error, icon: asset('icon.png'), noSound: true });
    openSwitcher();
  }
}
let trayTimer = 0, onBalloon = null;
function refreshTray() {
  clearTimeout(trayTimer);
  trayTimer = setTimeout(() => {
    if (!tray) return;
    tray.setToolTip(now.hasTrack && now.title ? `Axdio · ${now.title}`.slice(0, 120) : 'Axdio');
    tray.setContextMenu(trayMenu());
  }, 60);
}

function createTray() {
  const img = asset('tray.png');
  img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(path.join(ASSETS, 'tray@2x.png')) });
  tray = new Tray(img);
  tray.setToolTip('Axdio');
  tray.setContextMenu(trayMenu());
  tray.on('balloon-click', () => { const f = onBalloon; onBalloon = null; if (f) f(); else showWindow(); });
  tray.on('click', () => { if (win && win.isVisible() && win.isFocused()) win.hide(); else showWindow(); });
}

// The jump list (right-click Axdio on the taskbar): play / pause, next, previous and the mini player, without
// opening the window. Each starts Axdio again with a command; the running Axdio gets it (second-instance).
function setJumpList() {
  const pre = process.defaultApp ? `"${app.getAppPath()}" ` : '';
  const task = (cmd, title, description) => ({ program: process.execPath, arguments: `${pre}--axdio=${cmd}`, iconPath: process.execPath, iconIndex: 0, title, description });
  try {
    app.setUserTasks([
      task('toggle', 'Play / pause', 'Play or pause the music'),
      task('next', 'Next', 'Skip to the next song'),
      task('prev', 'Previous', 'Back to the previous song'),
      task('mini', 'Mini player', 'Open the mini player'),
    ]);
  } catch (e) { log('jump list: ' + e.message); }
}
const commandIn = argv => { const a = (argv || []).find(x => /^--axdio=/.test(x)); return a ? a.slice(8) : ''; };

// ---------- Connecting to a server (setup.html) ----------
function normalize(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s) || /:\d+$/.test(s.split('/')[0]) ? 'http://' : 'https://') + s;
  try { const u = new URL(s); return u.origin + u.pathname.replace(/\/+$/, ''); } catch (e) { return null; }
}

ipcMain.handle('axdio:connect', (e, input) => connect(input));
async function connect(input) {
  const base = normalize(input);
  if (!base) return { ok: false, error: "That doesn't look like a server address." };
  const tries = /^https:/.test(base) && !/^https?:\/\//i.test(String(input).trim()) ? [base, base.replace(/^https:/, 'http:')] : [base];
  for (const url of tries) {
    try {
      const r = await net.fetch(url + '/api/health', { signal: AbortSignal.timeout(8000), cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (r.ok && d && d.status === 'ok') {
        if (url !== settings.server && presence) { presence.stop(); presence = null; }
        if (url !== settings.server) log('switched server');
        settings.server = url; save();
        closeMini();
        win.loadURL(url);
        startPresence();
        rememberServer(url);
        serverName(url).then(name => nameServer(url, name));
        refreshTray();
        return { ok: true, version: d.version };
      }
    } catch (err) { /* try the next, or say so below */ }
  }
  return { ok: false, error: "Couldn't reach an Axdio server there. Check the address, and that the server is running." };
}
ipcMain.handle('axdio:retry', () => { if (settings.server) win.loadURL(settings.server); });
ipcMain.handle('axdio:info', () => ({ server: settings.server, version: app.getVersion() }));
ipcMain.handle('axdio:servers', () => ({ current: settings.server, list: settings.servers.map(x => ({ url: x.url, name: x.name, at: x.at })) }));
ipcMain.handle('axdio:forget', (e, url) => {
  if (url !== settings.server) { settings.servers = settings.servers.filter(x => x.url !== url); save(); refreshTray(); }
  return settings.servers.map(x => ({ url: x.url, name: x.name, at: x.at }));
});

// ---------- Start ----------
app.on('second-instance', (e, argv) => {
  const c = commandIn(argv);
  if (c) runCommand(c); else showWindow();
});
app.on('before-quit', () => { quitting = true; if (presence) presence.stop(); });
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  // The server may ask for the microphone (voice messages), notifications and the mouse (the planet's shooter); nothing else does.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(isServer(details.requestingUrl || wc.getURL()) && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen', 'mediaKeySystem', 'pointerLock'].includes(permission));
  });
  createWindow();
  createTray();
  updates.arrive({ hidden: process.argv.includes('--hidden') });
  setJumpList();
  startPresence();
  updates.start();
  // Servers remembered before names were kept get theirs, quietly.
  settings.servers.filter(x => !x.name).slice(0, 3).forEach(x => serverName(x.url).then(name => nameServer(x.url, name)));
  log(`started ${app.getVersion()}`);
});
