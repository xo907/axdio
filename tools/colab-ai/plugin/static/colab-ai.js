// Axdio Colab AI — Player UI (desktop & mobile)
Axdio.plugin('colab-ai', cai => {
  const isEnabled = () => cai.config.colab_ai_enabled !== false;

  const PRESETS = [
    'Late-night neon drive with moody synths',
    'Deep focus instrumental & calm vibes',
    'High-energy workout bangers',
    'Hidden gems I have never played',
    'Rainy Sunday acoustic chill',
    'Upbeat feel-good road trip mix',
  ];

  const state = {
    status: null,
    tab: 'for-you',
    seedRel: '',
    generated: null,
    suggestions: null,
    busyGen: false,
    busySug: false,
  };

  function songCover(rel) {
    const s = cai.song(rel);
    return (s && s.cover) || '';
  }

  function renderTrackRows(tracks, groupKey) {
    if (!tracks || !tracks.length) {
      return '<div class="cai-empty">No matching songs found yet. Play or like a few songs, or run the Colab indexer.</div>';
    }
    return `<div class="cai-list">${tracks.map((t, idx) => {
      const cov = songCover(t.rel);
      const ai = t.ai || {};
      const pills = [];
      if (ai.bpm) pills.push(`<span class="cai-pill">${cai.esc(ai.bpm)} BPM</span>`);
      if (ai.moods && ai.moods.length) pills.push(`<span class="cai-pill">${cai.esc(ai.moods[0])}</span>`);
      return `<div class="cai-row" data-cai-play="${cai.esc(groupKey)}" data-cai-idx="${idx}">
        <div class="cai-art">${cov ? `<img src="${cai.esc(cov)}" alt="" loading="lazy">` : cai.icon('note', 'sm')}</div>
        <div class="cai-meta">
          <div class="cai-t">${cai.esc(t.title)}</div>
          <div class="cai-a">${cai.esc(t.artist)}${t.album ? ' · ' + cai.esc(t.album) : ''}</div>
          ${t.reason ? `<div class="cai-why">${cai.esc(t.reason)}</div>` : ''}
        </div>
        <div class="cai-tags">${pills.join('')}
          <button type="button" class="cai-btn sm" data-cai-q="${cai.esc(t.rel)}" title="Add to queue">${cai.icon('queue', 'sm')}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  function statusHtml(st) {
    if (!st) return '<span class="cai-status"><span class="cai-dot"></span>Checking Colab GPU…</span>';
    const idx = st.index || {};
    const cov = idx.total ? `${idx.indexed}/${idx.total} indexed` : '0 indexed';
    if (st.online) {
      return `<span class="cai-status on"><span class="cai-dot"></span>${cai.esc(st.gpu_name || 'Colab GPU')} online · ${cai.esc(cov)}</span>`;
    }
    return `<span class="cai-status"><span class="cai-dot"></span>Colab offline · Local AI (${cai.esc(cov)})</span>`;
  }

  async function saveAsPlaylist(name, tracks, btn) {
    const cleanName = String(name || '').trim();
    if (!cleanName) { cai.toast('Enter a playlist name first'); return; }
    const rels = (tracks || []).map(t => t.rel).filter(Boolean);
    if (!rels.length) return;
    if (btn) btn.disabled = true;
    try {
      const res = await cai.api('playlist/save', { method: 'POST', body: { name: cleanName, tracks: rels } });
      cai.toast(`Saved "${res.name}" (${res.count} songs) to your playlists`);
    } catch (e) {
      cai.toast(e.message || 'Could not save playlist');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  cai.page('main', {
    title: 'Colab AI',
    icon: 'spark',
    async render(el, params) {
      if (!cai.user()) {
        el.innerHTML = `<div class="cai-page"><div class="cai-card"><div class="cai-empty">Sign in to use Colab AI smart playlists and suggestions.</div></div></div>`;
        return;
      }
      if (!isEnabled()) {
        el.innerHTML = `<div class="cai-page"><div class="cai-card"><div class="cai-empty">Colab AI is currently turned off by the server admin.</div></div></div>`;
        return;
      }

      if (params && params.seed) {
        state.tab = 'similar';
        state.seedRel = String(params.seed);
      }

      el.innerHTML = `<div class="cai-page">
        <section class="cai-hero">
          <div class="cai-hero-title">
            <div class="cai-badge-ic">${cai.icon('spark')}</div>
            <div>
              <h1>Colab AI</h1>
              <p>GPU-powered sonic similarity, smart suggestions & natural-language playlists</p>
            </div>
          </div>
          <div id="cai-status">${statusHtml(state.status)}</div>
        </section>

        <section class="cai-card">
          <h2>${cai.icon('spark', 'sm')} AI Playlist Builder</h2>
          <p class="cai-sub">Describe a mood, moment, BPM, decade, or vibe. Uses your Colab GPU LLM when online and your local AI audio index when offline.</p>
          <form class="cai-form" id="cai-gen-form">
            <div class="cai-input-row">
              <input class="cai-prompt" id="cai-prompt" type="text" maxlength="400" placeholder="e.g. 45-minute rainy late-night synthwave drive around 105 BPM…" autocomplete="off">
              <button type="submit" class="cai-btn primary" id="cai-gen-btn">${cai.icon('spark', 'sm')}<span>Generate</span></button>
            </div>
            <div class="cai-controls">
              <div class="cai-opts">
                <label>Length
                  <select id="cai-count">
                    <option value="12">12 songs</option>
                    <option value="20">20 songs</option>
                    <option value="25" selected>25 songs</option>
                    <option value="40">40 songs</option>
                  </select>
                </label>
                <label><input type="checkbox" id="cai-taste" checked> Personalize with my taste</label>
              </div>
            </div>
            <div class="cai-chips">${PRESETS.map(p => `<button type="button" class="cai-chip" data-cai-preset="${cai.esc(p)}">${cai.esc(p)}</button>`).join('')}</div>
          </form>
          <div id="cai-gen-out" style="margin-top:16px"></div>
        </section>

        <section class="cai-card">
          <h2>${cai.icon('compass', 'sm')} Smart Suggestions</h2>
          <p class="cai-sub">Instant mixes computed from Colab audio embeddings, BPM, moods, and your listening profile.</p>
          <div class="cai-tabs" id="cai-tabs">
            <button type="button" class="cai-tab${state.tab === 'for-you' ? ' on' : ''}" data-cai-tab="for-you">For You</button>
            <button type="button" class="cai-tab${state.tab === 'deep-cuts' ? ' on' : ''}" data-cai-tab="deep-cuts">Deep Cuts</button>
            <button type="button" class="cai-tab${state.tab === 'flow' ? ' on' : ''}" data-cai-tab="flow">Flow From Now Playing</button>
            <button type="button" class="cai-tab${state.tab === 'similar' ? ' on' : ''}" data-cai-tab="similar">Sounds Like…</button>
          </div>
          <div id="cai-sug-out"><div class="cai-empty">Loading suggestions…</div></div>
        </section>
      </div>`;

      const statusBox = el.querySelector('#cai-status');
      const genForm = el.querySelector('#cai-gen-form');
      const promptInput = el.querySelector('#cai-prompt');
      const countSelect = el.querySelector('#cai-count');
      const tasteCheck = el.querySelector('#cai-taste');
      const genBtn = el.querySelector('#cai-gen-btn');
      const genOut = el.querySelector('#cai-gen-out');
      const sugOut = el.querySelector('#cai-sug-out');

      function drawGenerated() {
        const g = state.generated;
        if (!g) { genOut.innerHTML = ''; return; }
        const badge = g.used_live_llm
          ? `Curated on ${g.gpu_name || 'Colab GPU'}`
          : (g.engine === 'colab-clap-text' ? 'CLAP GPU text match' : (g.engine === 'local-ai-index' ? 'Local Colab AI index' : 'Library metadata match'));
        genOut.innerHTML = `
          ${g.note ? `<div class="cai-note">${cai.esc(g.note)}</div>` : ''}
          <div class="cai-res-head">
            <div class="cai-res-title">
              <h3>${cai.esc(g.title)}</h3>
              <span>${cai.esc(g.description || '')} · ${g.tracks.length} songs · ${cai.esc(badge)}</span>
            </div>
            <div class="cai-actions">
              <button type="button" class="cai-btn primary sm" data-cai-playall="gen">${cai.icon('play', 'sm')} Play</button>
              <button type="button" class="cai-btn sm" data-cai-queueall="gen">${cai.icon('queue', 'sm')} Queue</button>
            </div>
          </div>
          <div class="cai-save-row">
            <input type="text" id="cai-save-name" value="${cai.esc(g.title)}" maxlength="100" aria-label="Playlist name">
            <button type="button" class="cai-btn primary sm" id="cai-save-btn">Save to My Playlists</button>
          </div>
          ${renderTrackRows(g.tracks, 'gen')}
        `;
        genOut.querySelector('#cai-save-btn')?.addEventListener('click', ev => {
          const nm = genOut.querySelector('#cai-save-name')?.value || g.title;
          saveAsPlaylist(nm, g.tracks, ev.currentTarget);
        });
      }

      function drawSuggestions() {
        const s = state.suggestions;
        if (!s) return;
        const engineLabel = s.engine === 'colab-embeddings' ? 'Colab audio embeddings' : 'Listening profile & tags';
        const heading = s.seed ? `Similar to ${s.seed.title} — ${s.seed.artist}` : (s.title || 'Smart Suggestions');
        const defaultName = s.seed ? `Similar to ${s.seed.title}` : heading;
        sugOut.innerHTML = `
          <div class="cai-res-head">
            <div class="cai-res-title">
              <h3>${cai.esc(heading)}</h3>
              <span>${(s.tracks || []).length} songs · ${cai.esc(engineLabel)}</span>
            </div>
            <div class="cai-actions">
              <button type="button" class="cai-btn primary sm" data-cai-playall="sug">${cai.icon('play', 'sm')} Play</button>
              <button type="button" class="cai-btn sm" data-cai-queueall="sug">${cai.icon('queue', 'sm')} Queue</button>
              <button type="button" class="cai-btn sm" id="cai-sug-save">Save Playlist</button>
              <button type="button" class="cai-btn sm" id="cai-sug-refresh">Refresh</button>
            </div>
          </div>
          ${renderTrackRows(s.tracks || [], 'sug')}
        `;
        sugOut.querySelector('#cai-sug-save')?.addEventListener('click', ev => {
          saveAsPlaylist(defaultName, s.tracks || [], ev.currentTarget);
        });
        sugOut.querySelector('#cai-sug-refresh')?.addEventListener('click', () => loadSuggestions());
      }

      async function loadSuggestions() {
        if (state.busySug) return;
        state.busySug = true;
        sugOut.innerHTML = '<div class="cai-empty">Building smart suggestions…</div>';
        try {
          if (state.tab === 'similar') {
            const cur = cai.track();
            const rel = state.seedRel || (cur && cur.rel) || '';
            if (!rel) {
              sugOut.innerHTML = '<div class="cai-empty">Play any song or choose <b>Similar vibe (Colab AI)</b> from a song\'s menu to explore sonic matches.</div>';
              return;
            }
            state.seedRel = rel;
            state.suggestions = await cai.api(`similar?rel=${encodeURIComponent(rel)}&limit=24`);
          } else if (state.tab === 'flow') {
            const cur = cai.track();
            const q = cur && cur.rel ? `&seed=${encodeURIComponent(cur.rel)}` : '';
            state.suggestions = await cai.api(`suggestions?mode=flow&limit=24${q}`);
          } else {
            state.suggestions = await cai.api(`suggestions?mode=${encodeURIComponent(state.tab)}&limit=24`);
          }
          drawSuggestions();
        } catch (e) {
          sugOut.innerHTML = `<div class="cai-empty">${cai.esc(e.message || 'Could not load suggestions')}</div>`;
        } finally {
          state.busySug = false;
        }
      }

      async function generate(promptText) {
        if (state.busyGen) return;
        const prompt = String(promptText || '').trim();
        if (!prompt) { cai.toast('Type a mood or playlist idea first'); return; }
        state.busyGen = true;
        genBtn.disabled = true;
        genOut.innerHTML = '<div class="cai-empty">Asking Colab AI to curate your playlist…</div>';
        try {
          const res = await cai.api('playlist/generate', {
            method: 'POST',
            body: {
              prompt,
              count: Number(countSelect.value) || 25,
              include_taste: !!tasteCheck.checked,
            },
          });
          state.generated = res;
          drawGenerated();
        } catch (e) {
          genOut.innerHTML = `<div class="cai-empty">${cai.esc(e.message || 'Playlist generation failed')}</div>`;
        } finally {
          state.busyGen = false;
          genBtn.disabled = false;
        }
      }

      genForm.addEventListener('submit', e => { e.preventDefault(); generate(promptInput.value); });
      el.addEventListener('click', e => {
        const preset = e.target.closest('[data-cai-preset]');
        if (preset) {
          promptInput.value = preset.dataset.caiPreset;
          generate(promptInput.value);
          return;
        }
        const tabBtn = e.target.closest('[data-cai-tab]');
        if (tabBtn) {
          state.tab = tabBtn.dataset.caiTab;
          el.querySelectorAll('[data-cai-tab]').forEach(b => b.classList.toggle('on', b.dataset.caiTab === state.tab));
          loadSuggestions();
          return;
        }
        const qBtn = e.target.closest('[data-cai-q]');
        if (qBtn) {
          e.stopPropagation();
          cai.queue([qBtn.dataset.caiQ], false);
          cai.toast('Added to queue');
          return;
        }
        const playAll = e.target.closest('[data-cai-playall]');
        if (playAll) {
          const list = playAll.dataset.caiPlayall === 'gen' ? (state.generated && state.generated.tracks) : (state.suggestions && state.suggestions.tracks);
          if (list && list.length) cai.play(list.map(t => t.rel), 0);
          return;
        }
        const qAll = e.target.closest('[data-cai-queueall]');
        if (qAll) {
          const list = qAll.dataset.caiQueueall === 'gen' ? (state.generated && state.generated.tracks) : (state.suggestions && state.suggestions.tracks);
          if (list && list.length) { cai.queue(list.map(t => t.rel), false); cai.toast(`Queued ${list.length} songs`); }
          return;
        }
        const row = e.target.closest('[data-cai-play]');
        if (row) {
          const list = row.dataset.caiPlay === 'gen' ? (state.generated && state.generated.tracks) : (state.suggestions && state.suggestions.tracks);
          if (list && list.length) cai.play(list.map(t => t.rel), Number(row.dataset.caiIdx) || 0);
        }
      });

      drawGenerated();
      cai.api('status').then(st => {
        state.status = st;
        if (statusBox) statusBox.innerHTML = statusHtml(st);
        if (st && st.default_count && countSelect) {
          const opt = [...countSelect.options].find(o => Number(o.value) === Number(st.default_count));
          if (opt) countSelect.value = opt.value;
        }
      }).catch(() => {});
      loadSuggestions();
    },
  });

  cai.menu({
    label: 'Colab AI',
    icon: 'spark',
    when: () => !!cai.user() && isEnabled(),
    run: () => cai.go('main'),
  });

  cai.homeCard({
    label: 'Colab GPU',
    title: 'Colab AI',
    sub: 'Smart playlists & sonic suggestions',
    icon: 'spark',
    color: 'linear-gradient(125deg, #059669, #2563eb 58%, #6d28d9)',
    when: () => !!cai.user() && isEnabled(),
    run: () => cai.go('main'),
  });

  cai.trackAction({
    label: 'Similar vibe (Colab AI)',
    icon: 'spark',
    when: songs => !!cai.user() && isEnabled() && songs && songs.length === 1 && songs[0] && !String(songs[0].rel || '').startsWith('@'),
    run: songs => {
      cai.go('main', { seed: songs[0].rel });
    },
  });
});
