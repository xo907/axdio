// Runs in every page of the app's windows, apart from the page's own scripts.
// On the server's player: tells the app what's playing (taskbar buttons, tray, mini player), and gives the player
// what the app adds (window.axdioApp: the mini player, switching servers, Discord status and updates).
// On the app's own pages (connecting to a server, offline, the mini player): gives them what they need from the app.
const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('axdioDesktop', {
    connect: address => ipcRenderer.invoke('axdio:connect', address),
    retry: () => ipcRenderer.invoke('axdio:retry'),
    info: () => ipcRenderer.invoke('axdio:info'),
    servers: () => ipcRenderer.invoke('axdio:servers'),
    forget: url => ipcRenderer.invoke('axdio:forget', String(url)),
    now: () => ipcRenderer.invoke('axdio:now'),
    onNow: fn => ipcRenderer.on('axdio:now', (e, n) => fn(n)),
    cmd: c => ipcRenderer.send('axdio:cmd', String(c)),
  });
} else {
  // "axdioApp", not "axdioDesktop": the player's desktop.js has a function by that name.
  contextBridge.exposeInMainWorld('axdioApp', {
    app: 'windows',
    mini: () => ipcRenderer.send('axdio:cmd', 'mini'),
    switchServer: () => ipcRenderer.send('axdio:cmd', 'switch-server'),
    discord: {
      get: () => ipcRenderer.invoke('axdio:discord-get'),
      set: on => ipcRenderer.invoke('axdio:discord-set', !!on),
    },
    // { phase: 'ready' when one is waiting, version, current }; open() shows the update screen (and looks for one).
    update: {
      get: () => ipcRenderer.invoke('axdio:update-info'),
      open: () => ipcRenderer.send('axdio:cmd', 'update'),
      on: fn => { ipcRenderer.on('axdio:update-info', (e, i) => fn(i)); },
    },
  });

  let last = '', lastPos = -1;
  const deck = () => {
    const audios = [...document.querySelectorAll('audio')].filter(a => a.currentSrc);
    return audios.find(a => !a.paused && !a.ended) || audios.sort((x, y) => y.currentTime - x.currentTime)[0] || null;
  };
  // While the player shows and controls another device (Connect), it says what plays there.
  const remote = () => { try { return JSON.parse(document.documentElement.dataset.axRemote || 'null'); } catch (e) { return null; } };
  const report = force => {
    const a = deck(), r = remote();
    const playing = r ? !!r.playing : !!(a && !a.paused && !a.ended);
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const hasTrack = !!((md && md.title) || a || r);
    const art = md && md.artwork && md.artwork.length ? (md.artwork.find(x => x.sizes === '384x384') || md.artwork[md.artwork.length - 1]).src : '';
    const s = {
      playing, hasTrack,
      title: md ? md.title || '' : '', artist: md ? md.artist || '' : '', album: md ? md.album || '' : '',
      art: art ? new URL(art, location.href).href : '',
      pos: r ? r.pos + (r.playing ? (Date.now() - r.at) / 1000 : 0) : a ? a.currentTime || 0 : 0,
      dur: r ? r.dur || 0 : a && isFinite(a.duration) ? a.duration : 0,
      remote: r ? r.name || '' : '',
    };
    const key = JSON.stringify([s.playing, s.hasTrack, s.title, s.artist, s.art, Math.round(s.dur), s.remote]);
    // Position: sent each second while playing (the mini player moves smoothly in between), and on any jump.
    const jumped = Math.abs(s.pos - lastPos) > 2.5 || !playing;
    if (!force && key === last && !(playing || jumped)) return;
    last = key; lastPos = s.pos;
    ipcRenderer.send('axdio:state', s);
  };
  // Media events don't bubble; caught on the way down, they're seen for every <audio> on the page.
  for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied', 'loadedmetadata', 'seeked', 'durationchange']) {
    document.addEventListener(ev, () => setTimeout(() => report(true), 50), true);
  }
  document.addEventListener('axdio:remote', () => setTimeout(() => report(true), 50));

  // The window's caption buttons (minimise, maximise, close) are drawn by Windows over the top-right corner, on a
  // colour of their own. Tell the app the colour the page shows there, so the buttons sit on the same background
  // under any theme plugin, the admin's custom CSS, or the full-screen player.
  const parse = s => {
    let m = /^rgba?\(([^)]+)\)$/.exec(s || '');
    if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/.exec(s || '');   // e.g. from color-mix()
    return m ? [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]] : null;
  };
  const captionColor = () => {
    const layers = [];
    for (let el = document.elementFromPoint(Math.max(0, innerWidth - 70), 16); el; el = el.parentElement) {
      const c = parse(getComputedStyle(el).backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
    }
    let out = [0, 0, 0];   // translucent layers composite over the first opaque one (or black)
    for (let i = layers.length - 1; i >= 0; i--) { const [r, g, b, a] = layers[i]; out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)]; }
    return '#' + out.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
  };
  let lastCaption = '', captionTimer = 0;
  const caption = () => {
    if (!document.body) return;
    const o = document.getElementById('axdio-loading-overlay');
    const c = (o && !o.classList.contains('out')) || document.querySelector('[data-caption="clear"]') ? 'clear' : captionColor();   // over a picture (the opening, the planet)
    if (c !== lastCaption) { lastCaption = c; ipcRenderer.send('axdio:caption', c); }
  };
  // Themes swap stylesheets and classes; colours may also transition, so look again once that has settled.
  const captionSoon = () => { clearTimeout(captionTimer); setTimeout(caption, 60); captionTimer = setTimeout(caption, 600); };
  window.addEventListener('DOMContentLoaded', () => {
    caption();
    new MutationObserver(captionSoon).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    new MutationObserver(captionSoon).observe(document.head, { childList: true, subtree: true, characterData: true });
    new MutationObserver(captionSoon).observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true });
  });
  window.addEventListener('load', captionSoon);
  setInterval(() => { report(false); caption(); }, 1000);
}
