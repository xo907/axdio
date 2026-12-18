# Axdio Colab AI (Google Colab GPU Integration)

Use a **Google Colab GPU** (T4, L4, or A100) to power AI music features on your Axdio instance — **without modifying Axdio's core server, core database, or audio files**.

Everything runs as a self-contained Axdio plugin (`colab-ai`) paired with a Google Colab notebook (`axdio_colab_gpu.ipynb`), so you can pause or completely revert it in seconds if it doesn't pan out.

## What You Get

1. **Batch Audio AI Indexing (Colab GPU -> saved locally in Axdio)**
   - Extracts **512-dim CLAP sonic embeddings** (`laion/larger_clap_music_and_speech`), **zero-shot mood tags**, **real BPM**, **musical key**, **energy**, **valence**, and **danceability** on Colab's GPU.
   - Stored in an isolated SQLite database (`config/plugins/data/colab-ai/colab_ai.db`).
   - **Works 24/7 after Colab shuts down:** Once your library is indexed, **For You**, **Deep Cuts**, **Flow From Now Playing**, and **Similar vibe (Colab AI)** run in milliseconds on Axdio's CPU with no GPU needed.
2. **Live GPU AI Playlist Builder (when Colab is running)**
   - Runs **CLAP text-to-music search** + an **Ollama LLM** (default `qwen2.5:7b`) on your Colab GPU behind a temporary Cloudflare Quick Tunnel.
   - Automatically registers its tunnel URL with Axdio via heartbeat — no manual URL copy-pasting each session.
   - Generates curated playlists with custom titles, descriptions, and per-track reasons, and saves them straight into your real Axdio playlists (synced to desktop, mobile, Android, and Subsonic).
   - **Graceful offline fallback:** When you stop Colab, playlist generation automatically falls back to your saved AI index on CPU instead of breaking.

---

## Step-by-Step Setup Instructions

### Prerequisites
- Your Axdio instance must be reachable from Google Colab over **HTTPS** (for example via your domain/reverse proxy, Cloudflare Tunnel, or Tailscale Funnel), because Colab runs on Google's cloud servers.
- Works on both public and private (`require_login: true`) Axdio servers — worker routes are authenticated with a dedicated Bearer token (`axc_...`).

### Step 1: Install the `colab-ai` Plugin in Axdio
No Axdio rebuild or restart is needed. Choose either method:

- **Option A — Upload the ready-made zip (easiest):**
  1. Open your Axdio **Admin Panel** (`/admin`).
  2. Go to **Plugins → Add a plugin → From a file**.
  3. Upload `tools/colab-ai/colab-ai.zip` (rebuild it anytime with `python3 tools/colab-ai/build_zip.py`).
  4. Confirm the install prompt.

- **Option B — Install from folder (if developing locally in Docker):**
  1. Mount `./tools/colab-ai/plugin` into your Axdio container (e.g. `- ./tools/colab-ai/plugin:/plugins-src/colab-ai:ro`).
  2. In **Admin → Plugins → Add a plugin → From a folder**, enter `/plugins-src/colab-ai`.

### Step 2: Copy Your Credentials from Axdio Admin
1. In the Admin Panel sidebar, open **Library → Colab AI**.
2. Copy both values from the **Colab Notebook Credentials** card:
   - **`AXDIO_URL`**: Your Axdio server's public HTTPS address (e.g. `https://music.yourdomain.com`).
   - **`AXDIO_TOKEN`**: Click **Reveal** / **Copy Token** (starts with `axc_`).

### Step 3: Open the Notebook in Google Colab
1. Go to [Google Colab](https://colab.research.google.com/) and upload `tools/colab-ai/axdio_colab_gpu.ipynb` (**File → Upload notebook**).
2. Switch Colab to a GPU runtime: **Runtime → Change runtime type → Hardware accelerator → T4 GPU** (or L4 / A100 if you have Colab Pro).
3. In **Cell 1 (Configure Axdio Connection & Check GPU)**:
   - Paste your `AXDIO_URL` and `AXDIO_TOKEN`.
   - Pick your `LLM_MODEL` (`qwen2.5:7b` fits comfortably on a free 15 GB T4 alongside CLAP; use `qwen2.5:3b` for faster replies).
   - Run **Cell 1** and confirm it prints `Runtime device : cuda (...)`.
4. Run **Cell 2** (installs dependencies, Ollama, and `cloudflared` — takes ~1–2 minutes).
5. Run **Cell 3** (loads CLAP onto the GPU and sends a handshake heartbeat to Axdio).
   - Check **Axdio Admin → Colab AI**: you should now see your Colab GPU listed!

### Step 4: Index Your Library on the Colab GPU (Cell 4)
1. Run **Cell 4 (Batch Index Your Axdio Library on Colab GPU)**.
2. Colab fetches unindexed tracks from Axdio in batches, computes CLAP embeddings + BPM/key/energy/moods on the GPU, and pushes them back to Axdio.
3. **Resumable:** If your library is large or Colab times out, just re-run Cell 4 later — it skips songs that are already indexed.
4. Once complete, you can even close Colab and Axdio will still serve sonic recommendations locally on CPU!

### Step 5: (Optional) Run Live GPU AI Playlists (Cell 5)
1. Run **Cell 5 (Start Live Colab GPU Server)**.
2. Colab starts Ollama (`qwen2.5:7b`) + a token-authenticated FastAPI gateway + a temporary Cloudflare Quick Tunnel (`https://*.trycloudflare.com`) and announces it automatically to Axdio every 45 seconds.
3. Open **Axdio Player → Colab AI** (from the Home card or account menu), or click **Similar vibe (Colab AI)** in any song's menu:
   - You'll see a green **GPU Online** status pill.
   - Type any natural-language playlist request, click **Generate**, then **Play**, **Queue**, or **Save to My Playlists**.
4. When finished, press **Stop** in Colab Cell 5 — it cleanly notifies Axdio to switch back to local CPU mode.

---

## Security Notes
- Both directions (`Colab -> Axdio` and `Axdio -> Colab tunnel`) require `Authorization: Bearer <AXDIO_TOKEN>`, compared with constant-time `hmac.compare_digest`.
- Axdio locks out any IP for 15 minutes after 10 failed token attempts.
- Audio downloads use Axdio's `resolve_safe_music_file()` so path traversal outside your music folder is impossible.
- You can rotate the token anytime under **Admin → Colab AI → Rotate Token**.

---

## Reverting Back / Uninstalling

Because `colab-ai` never modifies Axdio's core code, core SQLite database (`axdio.db`), or music files, reverting is completely clean:

1. **Quick pause (reversible in 1 click, keeps your index):**
   - In **Admin → Colab AI**, turn off **Show Colab AI in the player** — OR go to **Admin → Plugins** and toggle **Colab AI** off.
2. **Full uninstall from your Axdio instance:**
   - Go to **Admin → Plugins → Colab AI → Remove**, and check **Delete plugin data**.
   - This deletes `config/plugins/data/colab-ai/colab_ai.db` (all embeddings, BPM/mood index, and worker tokens) and unloads all routes and UI scripts immediately without restarting Axdio.
   - Any playlists you explicitly saved via **Save to My Playlists** remain normal Axdio playlists unless you delete them yourself.
3. **Revert the repository files (if you also want to remove the files from git):**
   - Delete `tools/colab-ai/` and `tests/test_colab_ai.py` (or run `git revert <commit>` if committed).
