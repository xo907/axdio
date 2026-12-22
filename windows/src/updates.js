// Updates. An installed Axdio looks for a new version (on GitHub, the "windows-latest" release) a little after
// starting and every few hours, and downloads it in the background; it's installed when Axdio quits, or right away
// from the update screen (update.html), which shows it all as a small story over the player while the music plays on.
//   createUpdates(app's parts) -> { open(), info(), ready(), start(), arrive() }
const { app, WebContentsView, ipcMain, net, shell } = require('electron');
const path = require('path');

const FEED = 'https://github.com/xo907/axdio/releases/download/windows-latest';
const PAGE = 'https://github.com/xo907/axdio/releases/tag/windows-latest';

// "- **Title.** What it does." lines (build/release-notes.md) as the story's chapters. Anything else is plain text.
function readNotes(notes) {
  const text = Array.isArray(notes) ? notes.map(n => (n && n.note) || '').join('\n') : String(notes || '');
  const clean = s => s.replace(/<[^>]*>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim();
  return text.split(/\r?\n/).map(l => /^\s*[-*]\s+(.*)$/.exec(l)).filter(Boolean).map(([, l]) => {
    const m = /^\*\*(.+?)\*\*\s*(.*)$/.exec(l);
    return m ? { title: clean(m[1]).slice(0, 90), text: clean(m[2]).slice(0, 320) } : { title: clean(l).slice(0, 90), text: '' };
  }).filter(n => n.title).slice(0, 6);
}

function createUpdates(ax) {
  const { log, settings, saveNow } = ax;
  const portable = !!process.env.PORTABLE_EXECUTABLE_DIR;
  const st = { phase: 'idle', current: app.getVersion(), version: '', notes: [], percent: null, done: 0, total: 0, error: '', resume: false };
  let updater = ax.updater || null, view = null, wasFull = false, announced = '', asked = false, giveUp = 0;

  const forStory = () => ({ ...st, phase: st.phase === 'idle' ? 'checking' : st.phase, playing: ax.playing() });
  const info = () => ({ phase: st.phase, version: st.version, current: st.current });
  const open = () => !!(view && !view.webContents.isDestroyed());
  function set(change) {
    const phase = st.phase;
    Object.assign(st, change);
    if (open()) view.webContents.send('axdio:update', forStory());
    if (st.phase !== phase) ax.changed(info());
  }

  // ---------- Finding and fetching ----------
  function wire() {
    updater.autoDownload = true;
    updater.disableWebInstaller = true;
    updater.autoInstallOnAppQuit = true;
    updater.logger = { info: m => log('update: ' + m), warn: m => log('update (warn): ' + m), error: m => log('update (error): ' + m), debug: () => {} };
    const news = i => ({ version: String(i.version || ''), notes: readNotes(i.releaseNotes) });
    updater.on('update-available', i => { if (st.phase === 'ready' && i.version === st.version) return; set({ phase: 'downloading', ...news(i), percent: null, done: 0, total: 0, error: '' }); });
    updater.on('update-not-available', () => { if (st.phase !== 'ready') set({ phase: 'none' }); });
    updater.on('download-progress', p => { if (st.phase === 'downloading') set({ percent: Math.max(0, Math.min(100, +p.percent || 0)), done: +p.transferred || 0, total: +p.total || 0 }); });
    updater.on('update-downloaded', i => {
      set({ phase: 'ready', ...news(i), percent: 100, error: '' });
      if (announced !== st.version) { announced = st.version; if (!open()) ax.announce(st.version); }
    });
    updater.on('error', e => {
      log('update error: ' + (e && e.message));
      if (st.phase === 'installing') notInstalled();
      else if (st.phase !== 'ready') set({ phase: 'error', error: '' });
    });
  }
  function start() {
    if (!ax.updater && (!app.isPackaged || portable)) return;                   // the portable app is updated by hand
    if (!updater) { try { ({ autoUpdater: updater } = require('electron-updater')); } catch (e) { log('updater unavailable: ' + e.message); return; } }
    if (process.env.AXDIO_UPDATE_URL) updater.setFeedURL({ provider: 'generic', url: process.env.AXDIO_UPDATE_URL });
    wire();
    setTimeout(() => { if (!asked) look(); }, +process.env.AXDIO_UPDATE_DELAY || 20000);
    setInterval(look, 6 * 3600 * 1000);
  }
  // Looks for an update. Asked for on the screen, it says so there; by itself, it only shows when there's one.
  async function look() {
    if (['downloading', 'installing', 'checking'].includes(st.phase)) return;
    if (st.phase !== 'ready') set({ phase: 'checking', error: '' });
    if (!updater) { await lookByHand(); return; }
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('no answer in time')), +process.env.AXDIO_UPDATE_TIMEOUT || 25000); });
    try { await Promise.race([updater.checkForUpdates(), late]); if (st.phase === 'checking') set({ phase: 'none' }); }
    catch (e) { log('update check failed: ' + e.message); if (st.phase === 'checking' || st.phase === 'downloading') set({ phase: 'error', error: '' }); }
    finally { clearTimeout(timer); }
  }
  // The portable app (and one run from source) only learns which version is the newest.
  async function lookByHand() {
    try {
      const r = await net.fetch((process.env.AXDIO_UPDATE_URL || FEED).replace(/\/$/, '') + '/latest.yml', { signal: AbortSignal.timeout(12000), cache: 'no-store' });
      const v = r.ok && /^version:\s*['"]?(\d+\.\d+\.\d+)/m.exec(await r.text());
      if (!v) throw new Error('no version there (' + r.status + ')');
      set(newer(v[1], st.current) ? { phase: 'portable', version: v[1] } : { phase: 'none' });
    } catch (e) { log('update check failed: ' + e.message); set({ phase: 'error', error: '' }); }
  }
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

  // ---------- The screen ----------
  // A layer over the player in the same window, so nothing under it stops: the music plays on, the page stays as it was.
  function show() {
    const win = ax.window();
    if (!win || win.isDestroyed()) return null;
    if (open()) { view.webContents.focus(); return view; }
    view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'update-preload.js'), contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false } });
    const mine = view, wc = mine.webContents;
    mine.setBackgroundColor('#00000000');
    const fit = () => { if (view === mine && !win.isDestroyed()) { const { width, height } = win.getContentBounds(); mine.setBounds({ x: 0, y: 0, width, height }); } };
    win.contentView.addChildView(mine); fit();
    win.on('resize', fit);
    wc.once('destroyed', () => { if (!win.isDestroyed()) win.removeListener('resize', fit); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', e => e.preventDefault());
    wc.on('render-process-gone', () => hide());                                 // never leave a dead screen over the player
    wc.on('did-fail-load', () => hide());
    wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); } });
    wc.loadFile(path.join(__dirname, 'update.html'));
    wc.once('did-finish-load', () => wc.focus());
    ax.covered(true);
    return mine;
  }
  function hide() {
    if (!view) return;
    const win = ax.window(), old = view;
    view = null;
    if (win && !win.isDestroyed()) {
      try { win.contentView.removeChildView(old); } catch (e) { /* gone already */ }
      if (!wasFull && win.isFullScreen()) win.setFullScreen(false);
      win.webContents.focus();
    }
    if (!old.webContents.isDestroyed()) old.webContents.close();
    ax.covered(false);
  }
  function openStory() {
    const win = ax.window();
    if (!win || win.isDestroyed()) return;
    ax.showWindow();
    if (!open()) {
      asked = true;
      wasFull = win.isFullScreen();
      if (['idle', 'none', 'error', 'portable'].includes(st.phase)) { st.phase = 'idle'; look(); }
      win.setFullScreen(true);
    }
    show();
  }

  // ---------- Installing, and coming back ----------
  async function install() {
    if (st.phase !== 'ready') return;
    const playing = ax.playing();
    set({ phase: 'installing' });
    settings.update = { from: st.current, to: st.version, at: Date.now(), full: true, wasFull, playing };
    saveNow();
    log(`installing ${st.version}`);
    ax.fadeOut(2600);
    setTimeout(() => {
      giveUp = setTimeout(notInstalled, 20000);                                 // it should have closed by now
      try { ax.quitting(true); updater.quitAndInstall(true, true); } catch (e) { log('install failed: ' + e.message); notInstalled(); }
    }, 3400);
  }
  function notInstalled() {
    clearTimeout(giveUp);
    ax.quitting(false);
    const playing = settings.update && settings.update.playing;
    settings.update = null; saveNow();
    set({ phase: 'failed' });
    if (playing) ax.resume();
  }
  // Called once the window is made. After an update, the first thing to see is home; the player loads underneath.
  function arrive({ hidden = false } = {}) {
    const u = settings.update, last = settings.lastVersion;
    settings.update = null; settings.lastVersion = st.current; saveNow();
    const mine = u && Date.now() - u.at < 30 * 60000;                            // from the update screen, just now
    if (mine && u.to !== st.current) { st.phase = 'failed'; st.version = u.to; log(`the update to ${u.to} didn't finish`); }
    else if (mine || (last && last !== st.current && newer(st.current, last))) { st.phase = 'arrived'; st.resume = !!(mine && u.playing); log(`updated from ${mine ? u.from : last}`); }
    else return false;
    if (hidden) { st.phase = 'idle'; return false; }                              // started with Windows: don't pop up
    const win = ax.window();
    wasFull = !!(mine && u.wasFull);
    const layer = show();
    layer.webContents.once('did-finish-load', () => { win.show(); if (mine) win.setFullScreen(true); });
    return true;
  }

  const fromStory = e => open() && e.sender === view.webContents;
  ipcMain.handle('axdio:update-story', e => (fromStory(e) ? forStory() : null));
  ipcMain.on('axdio:update-cmd', (e, c) => {
    if (!fromStory(e)) return;
    if (c === 'install') install();
    else if (c === 'retry') { st.phase = 'idle'; look(); }
    else if (c === 'download') shell.openExternal(PAGE);
    else if (c === 'resume') { if (st.resume) { st.resume = false; ax.resume(); } }
    else if (c === 'closed') { if (st.phase === 'arrived' || st.phase === 'failed') st.phase = 'idle'; hide(); }
  });

  return { open: openStory, info, ready: () => (st.phase === 'ready' ? st.version : ''), start, arrive, showing: open };
}
module.exports = { createUpdates, readNotes };
