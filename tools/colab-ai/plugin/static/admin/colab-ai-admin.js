// Axdio Colab AI — Admin Panel Page (Library -> Colab AI)
AxdioAdmin.page('colab-ai', async el => {
  const { api, esc, ic, nf, ago, fmtBytes, toast, fail, confirmDlg, settingsCard, every } = AxdioAdmin;
  let showToken = false;

  async function draw() {
    let d;
    try {
      d = await api('/api/admin/plugins/colab-ai/status');
    } catch (e) {
      el.innerHTML = `<section class="card"><div class="card-b"><div class="empty">Could not load Colab AI status: ${esc(e.message)}</div></div></section>`;
      return;
    }
    const w = d.worker || {};
    const idx = d.index || {};
    const online = !!d.active_endpoint && !!w.online;
    const pct = Math.max(0, Math.min(100, Number(idx.coverage_pct || 0)));
    const masked = d.worker_token ? (d.worker_token.slice(0, 8) + '••••••••••••••••••••••••') : '—';
    const axdioUrl = d.server_url || location.origin;

    el.innerHTML = `
      <section class="card">
        <div class="card-h">
          <div>
            <h3>Google Colab GPU Connection</h3>
            <div class="muted">${online ? `Connected to ${esc(w.gpu_name || 'Colab GPU')}${w.vram_gb ? ` (${w.vram_gb} GB VRAM)` : ''}` : 'Colab notebook is currently offline — listeners automatically fall back to your saved AI index on CPU.'}</div>
          </div>
          <span class="badge ${online ? 'ok' : ''}">${online ? 'GPU Online' : 'Offline'}</span>
        </div>
        <div class="card-b">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:14px">
            <div><div class="dim" style="font-size:12px">Active Colab URL</div><div class="mono" style="word-break:break-all">${esc(d.active_endpoint || 'None')}</div></div>
            <div><div class="dim" style="font-size:12px">LLM Model</div><div class="mono">${esc(w.llm_model || d.llm_model || '—')}</div></div>
            <div><div class="dim" style="font-size:12px">Audio Embedding Model</div><div class="mono">${esc(idx.emb_model || w.clap_model || 'Not indexed yet')}</div></div>
            <div><div class="dim" style="font-size:12px">Last Heartbeat</div><div>${w.last_seen ? esc(ago(w.last_seen)) : 'Never'}</div></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            <button type="button" class="btn primary" id="cai-test-btn">${ic('spark', 'sm')} Test Colab GPU</button>
            <button type="button" class="btn ghost" id="cai-refresh-btn">Refresh status</button>
            ${d.active_endpoint ? '<button type="button" class="btn ghost" id="cai-clear-ep-btn">Mark offline</button>' : ''}
          </div>
          <div id="cai-test-out" class="muted" style="margin-top:10px;font-size:13px"></div>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          <div>
            <h3>Colab Notebook Credentials</h3>
            <div class="muted">Paste these into Cell 2 of <code>tools/colab-ai/axdio_colab_gpu.ipynb</code> in Google Colab.</div>
          </div>
        </div>
        <div class="card-b">
          <div style="display:grid;gap:10px;margin-bottom:12px">
            <div>
              <div class="dim" style="font-size:12px;margin-bottom:4px">AXDIO_URL (must be reachable from Google Colab over HTTPS)</div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <code class="mono" style="padding:6px 10px;border-radius:8px;background:var(--elev);border:1px solid var(--line)">${esc(axdioUrl)}</code>
                <button type="button" class="btn ghost sm" id="cai-copy-url">Copy URL</button>
              </div>
            </div>
            <div>
              <div class="dim" style="font-size:12px;margin-bottom:4px">AXDIO_TOKEN (shared Bearer secret for worker sync & Colab tunnel)</div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <code class="mono" style="padding:6px 10px;border-radius:8px;background:var(--elev);border:1px solid var(--line)">${esc(showToken ? d.worker_token : masked)}</code>
                <button type="button" class="btn ghost sm" id="cai-toggle-tok">${showToken ? 'Hide' : 'Reveal'}</button>
                <button type="button" class="btn ghost sm" id="cai-copy-tok">Copy Token</button>
                <button type="button" class="btn ghost sm" id="cai-rotate-tok">Rotate Token</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          <div>
            <h3>Local Audio AI Index (Runs 24/7 on CPU)</h3>
            <div class="muted">Embeddings, BPM, key, and moods pushed by Colab stay saved in <code>config/plugins/data/colab-ai/colab_ai.db</code> even after Colab shuts down.</div>
          </div>
          <span class="badge">${nf(idx.indexed)} / ${nf(idx.total)} (${pct}%)</span>
        </div>
        <div class="card-b">
          <div style="height:10px;border-radius:999px;background:var(--elev-2);overflow:hidden;margin-bottom:12px">
            <div style="height:100%;width:${pct}%;background:var(--accent);transition:width .3s"></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:18px;font-size:13px;color:var(--text-2);margin-bottom:14px">
            <span>With CLAP embeddings: <b style="color:var(--text)">${nf(idx.with_embeddings)}</b></span>
            <span>With BPM analysis: <b style="color:var(--text)">${nf(idx.with_bpm)}</b></span>
            <span>Index size: <b style="color:var(--text)">${esc(fmtBytes(d.db_bytes))}</b></span>
            <span>Last indexed: <b style="color:var(--text)">${idx.last_updated ? esc(ago(idx.last_updated)) : 'Never'}</b></span>
          </div>
          <button type="button" class="btn danger" id="cai-clear-idx-btn">Clear AI Index</button>
        </div>
      </section>

      ${settingsCard('colab-ai')}

      <section class="card">
        <div class="card-h">
          <div>
            <h3>Reverting or Removing Colab AI</h3>
            <div class="muted">Colab AI runs completely isolated as a plugin and never modifies Axdio's core database or audio files.</div>
          </div>
        </div>
        <div class="card-b" style="font-size:13.5px;color:var(--text-2);display:grid;gap:6px">
          <div>1. <b>Pause instantly:</b> Turn off <b>Show Colab AI in the player</b> above, or disable the plugin under <b>Plugins</b>.</div>
          <div>2. <b>Full clean revert:</b> Go to <b>Plugins → Colab AI → Remove</b> and check <b>Delete plugin data</b> to wipe all embeddings and tokens.</div>
        </div>
      </section>
    `;

    el.querySelector('#cai-refresh-btn')?.addEventListener('click', draw);
    el.querySelector('#cai-toggle-tok')?.addEventListener('click', () => { showToken = !showToken; draw(); });
    el.querySelector('#cai-copy-url')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(axdioUrl); toast('Copied Axdio URL'); } catch (e) { window.prompt('Copy URL:', axdioUrl); }
    });
    el.querySelector('#cai-copy-tok')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(d.worker_token || ''); toast('Copied Colab worker token'); } catch (e) { window.prompt('Copy token:', d.worker_token || ''); }
    });
    el.querySelector('#cai-rotate-tok')?.addEventListener('click', async () => {
      if (!await confirmDlg('Rotate Colab worker token?', 'Any currently running Colab notebook will lose access until you update AXDIO_TOKEN.', 'Rotate token', true)) return;
      try { await api('/api/admin/plugins/colab-ai/token/rotate', {}); toast('Worker token rotated'); draw(); } catch (e) { fail(e); }
    });
    el.querySelector('#cai-clear-ep-btn')?.addEventListener('click', async () => {
      try { await api('/api/admin/plugins/colab-ai/endpoint/clear', {}); toast('Marked Colab offline'); draw(); } catch (e) { fail(e); }
    });
    el.querySelector('#cai-clear-idx-btn')?.addEventListener('click', async () => {
      if (!await confirmDlg('Clear Colab AI index?', 'This removes all stored embeddings, BPM, and mood data for Colab AI. Your music files and Axdio playlists are untouched.', 'Clear index', true)) return;
      try { const r = await api('/api/admin/plugins/colab-ai/index/clear', {}); toast(`Cleared ${nf(r.removed)} indexed track(s)`); draw(); } catch (e) { fail(e); }
    });
    el.querySelector('#cai-test-btn')?.addEventListener('click', async ev => {
      const btn = ev.currentTarget;
      const out = el.querySelector('#cai-test-out');
      btn.disabled = true;
      out.textContent = 'Pinging Colab GPU…';
      try {
        const r = await api('/api/admin/plugins/colab-ai/test', {});
        const h = r.health || {};
        out.textContent = `Connected in ${r.latency_ms} ms — ${h.gpu_name || 'Colab GPU'} · LLM: ${h.llm_ready ? (h.llm_model || 'ready') : 'not loaded'} · CLAP: ${h.clap_ready ? 'ready' : 'not loaded'}`;
        toast('Colab GPU responded!');
        draw();
      } catch (e) {
        out.textContent = e.message || 'Ping failed';
        fail(e);
      } finally {
        btn.disabled = false;
      }
    });
  }

  await draw();
  every(30000, draw);
});
