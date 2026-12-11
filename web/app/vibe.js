/* Axdio Mood / Vibe Tuner & Instant Radio — web/app/vibe.js
   1-tap mood bar on Home plus a custom Energy / Tempo / External tuner modal that builds a live queue. */
(() => {
'use strict';
const AX = window.AX; if (!AX) return;
const { esc, ic, api, L, Src, makeCtx, playCtx, UI, count } = AX;

const MOODS = [
  { id: 'late-night', label: 'Late Night', icon: 'moon' },
  { id: 'high-energy', label: 'High Energy', icon: 'spark' },
  { id: 'focus', label: 'Focus', icon: 'tune' },
  { id: 'workout', label: 'Workout', icon: 'radio' },
  { id: 'chill', label: 'Chill', icon: 'note' },
  { id: 'melancholy', label: 'Melancholy', icon: 'heart' },
  { id: 'party', label: 'Party', icon: 'party' },
  { id: 'feel-good', label: 'Feel-Good', icon: 'star' },
];

let activeMood = '';

function homeBar() {
  if (!L.ready || !L.tracks.length) return '';
  return `<div class="vb-bar" role="region" aria-label="Vibe Radio">`
    + MOODS.map(m => `<button type="button" class="vb-chip${activeMood === m.id ? ' on' : ''}" data-vb-mood="${m.id}">${ic(m.icon, 'sm')}<span>${m.label}</span></button>`).join('')
    + `<button type="button" class="vb-chip vb-custom" data-vb-open>${ic('tune', 'sm')}<span>Vibe Tuner</span></button></div>`;
}

async function start(opts = {}) {
  const mood = opts.mood || 'custom';
  activeMood = mood;
  document.querySelectorAll('[data-vb-mood]').forEach(b => b.classList.toggle('on', b.dataset.vbMood === mood));
  try {
    UI.toast(opts.label ? `Tuning ${opts.label}…` : 'Tuning your vibe…');
    const d = await api('/api/vibe', {
      mood,
      energy: opts.energy || 3,
      tempo: opts.tempo || 'any',
      include_external: opts.include_external !== false,
    });
    const libIds = (d.tracks || []).map(r => L.byRel.get(r)).filter(Boolean).map(t => t.id);
    const extIds = (d.external || []).map(s => Src.libSong(s) || Src.track(s)).filter(Boolean).map(t => t.id);
    const ids = [];
    const n = Math.max(libIds.length, extIds.length);
    for (let i = 0; i < n && ids.length < 40; i++) {
      if (i < libIds.length) ids.push(libIds[i]);
      if (i < extIds.length && ids.length < 40) ids.push(extIds[i]);
    }
    if (!ids.length) { UI.toast('No matching songs found for that vibe yet'); return false; }
    const name = d.name || 'Vibe Radio';
    playCtx(makeCtx('list', 'vibe:' + mood, name, ids), 0);
    UI.toast(`${name} — ${count(ids.length, 'song')}`);
    return true;
  } catch (e) {
    UI.toast(e.message || "Couldn't start Vibe Radio");
    return false;
  }
}

function open() {
  let energy = 3, tempo = 'any', ext = Src.on();
  const wrap = document.createElement('div');
  wrap.className = 'vb-wrap';
  wrap.innerHTML = `<div class="vb-card" role="dialog" aria-modal="true" aria-label="Vibe Tuner" tabindex="-1">
    <header><b>${ic('tune', 'sm')} Vibe Tuner</b><button class="vb-x" data-vb-close aria-label="Close">${ic('close')}</button></header>
    <p class="vb-sub">Pick an instant mood or dial in energy and pace. Uses your library loudness analysis, genres, taste, and external music.</p>
    <div class="vb-grid">${MOODS.map(m => `<button type="button" class="vb-tile" data-vb-pick="${m.id}">${ic(m.icon)}<span>${m.label}</span></button>`).join('')}</div>
    <div class="vb-sec">
      <div class="vb-row"><span>Energy</span><b id="vb-e-lbl">3 / 5 · Balanced</b></div>
      <input type="range" id="vb-energy" min="1" max="5" step="1" value="3">
      <div class="vb-row" style="margin-top:12px"><span>Pace</span></div>
      <div class="vb-seg">
        <button type="button" class="on" data-vb-t="any">Any</button>
        <button type="button" data-vb-t="slow">Slow</button>
        <button type="button" data-vb-t="mid">Mid</button>
        <button type="button" data-vb-t="fast">Fast</button>
      </div>
      ${Src.on() ? `<label class="vb-chk"><input type="checkbox" id="vb-ext" checked><span>Blend in external music sources</span></label>` : ''}
    </div>
    <div class="vb-foot"><button type="button" class="vb-go" data-vb-go>${ic('play', 'sm')} Play custom vibe</button></div>
  </div>`;
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  const labels = { 1: '1 / 5 · Calm & quiet', 2: '2 / 5 · Mellow', 3: '3 / 5 · Balanced', 4: '4 / 5 · Upbeat', 5: '5 / 5 · Intense' };
  const rng = wrap.querySelector('#vb-energy');
  rng.addEventListener('input', () => { energy = +rng.value; wrap.querySelector('#vb-e-lbl').textContent = labels[energy]; });
  wrap.addEventListener('click', async e => {
    if (e.target === wrap || e.target.closest('[data-vb-close]')) { close(); return; }
    const t = e.target.closest('[data-vb-t]');
    if (t) { tempo = t.dataset.vbT; wrap.querySelectorAll('[data-vb-t]').forEach(x => x.classList.toggle('on', x === t)); return; }
    const p = e.target.closest('[data-vb-pick]');
    if (p) {
      const m = MOODS.find(x => x.id === p.dataset.vbPick);
      const ex = wrap.querySelector('#vb-ext');
      close();
      await start({ mood: p.dataset.vbPick, label: m && m.label, include_external: ex ? ex.checked : true });
      return;
    }
    if (e.target.closest('[data-vb-go]')) {
      const ex = wrap.querySelector('#vb-ext');
      close();
      await start({ mood: 'custom', energy, tempo, include_external: ex ? ex.checked : ext });
    }
  });
}

document.addEventListener('click', e => {
  const m = e.target.closest('[data-vb-mood]');
  if (m) {
    const info = MOODS.find(x => x.id === m.dataset.vbMood);
    start({ mood: m.dataset.vbMood, label: info && info.label });
    return;
  }
  if (e.target.closest('[data-vb-open]')) open();
});

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
.vb-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 0 6px; }
.vb-chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; padding: 7px 13px; border-radius: 999px; background: var(--hover, rgba(255,255,255,.08)); color: var(--text, #fff); font: 600 12.5px/1.1 var(--font, system-ui, sans-serif); border: 1px solid var(--line, rgba(255,255,255,.08)); cursor: pointer; transition: background .15s, border-color .15s, transform .1s; }
.vb-chip .i { width: 15px; height: 15px; flex-shrink: 0; }
.vb-chip:hover { background: var(--hover-2, rgba(255,255,255,.15)); }
.vb-chip:active { transform: scale(.96); }
.vb-chip.on { background: var(--accent, #1ed760); color: var(--on-accent, #000); border-color: transparent; }
.vb-chip.vb-custom { background: linear-gradient(135deg, rgba(30,215,96,.22), rgba(168,85,247,.22)); border-color: rgba(255,255,255,.18); }
.vb-wrap { position: fixed; inset: 0; z-index: 900; display: grid; place-items: center; padding: 16px; background: rgba(0,0,0,.72); backdrop-filter: blur(8px); }
.vb-card { width: min(500px, 100%); max-height: 90vh; overflow-y: auto; border-radius: 18px; padding: 20px; background: #18181b; color: #fff; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 28px 80px rgba(0,0,0,.7); }
.vb-card header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.vb-card header b { display: flex; align-items: center; gap: 8px; font-size: 19px; font-weight: 800; }
.vb-x { width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,.08); color: #fff; display: grid; place-items: center; border: 0; cursor: pointer; }
.vb-sub { font-size: 13px; color: #a1a1aa; margin: 0 0 14px; line-height: 1.45; }
.vb-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 16px; }
.vb-tile { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-radius: 10px; background: rgba(255,255,255,.06); color: #fff; border: 1px solid rgba(255,255,255,.07); font: 700 13.5px/1.2 var(--font, system-ui, sans-serif); cursor: pointer; text-align: left; }
.vb-tile:hover { background: rgba(255,255,255,.12); }
.vb-tile .i { width: 18px; height: 18px; color: var(--accent, #1ed760); }
.vb-sec { padding: 14px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); }
.vb-row { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 8px; color: #d4d4d8; }
.vb-sec input[type=range] { width: 100%; accent-color: var(--accent, #1ed760); }
.vb-seg { display: flex; gap: 6px; }
.vb-seg button { flex: 1; padding: 8px 6px; border-radius: 8px; background: rgba(255,255,255,.08); color: #d4d4d8; border: 0; font: 700 12.5px/1 var(--font, system-ui, sans-serif); cursor: pointer; }
.vb-seg button.on { background: #fff; color: #000; }
.vb-chk { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; color: #d4d4d8; cursor: pointer; }
.vb-chk input { width: 17px; height: 17px; accent-color: var(--accent, #1ed760); }
.vb-foot { margin-top: 16px; display: flex; justify-content: flex-end; }
.vb-go { width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 12px 18px; border-radius: 999px; background: var(--accent, #1ed760); color: var(--on-accent, #000); font: 800 14.5px/1 var(--font, system-ui, sans-serif); border: 0; cursor: pointer; }
` }));

AX.Vibe = { MOODS, homeBar, start, open };
})();
