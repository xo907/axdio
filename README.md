<div align="center">
  <img src="docs/logo.svg" alt="Axdio logo" width="112" height="112" />
  <h1>Axdio</h1>
  <p><b>A fast, self-hosted music server with lossless playback, synced lyrics, social features, and native apps.</b></p>
  <p>
    <a href="#quick-start">Quick Start</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#highlights">Features</a> ·
    <a href="#apps">Apps</a> ·
    <a href="#connected-accounts--integrations">Integrations</a> ·
    <a href="#reference">Reference</a>
  </p>
  <p>Created by <a href="https://xo.st">xo.st</a> · <a href="https://xo.st/axdio/">Project page</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="PLUGINS.md">Plugins</a></p>
</div>

---

Point Axdio at your music folder and stream your library to every device — desktop, phone, TV, Windows, Android, or any Subsonic-compatible app — from one lightweight Docker container with zero external database and zero telemetry.

## Screenshots

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Axdio desktop web player" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/connected-accounts.png" alt="Connected music accounts and playlist import" /><br />
      <sub><b>Connected Music Accounts</b> — Link Spotify, YouTube Music, Last.fm &amp; ListenBrainz</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/stats.png" alt="Your listening stats and activity heatmap" /><br />
      <sub><b>Your Stats &amp; Rewind</b> — Listening timelines, heatmap clock &amp; history imports</sub>
    </td>
  </tr>
  <tr>
    <td width="68%" align="center">
      <img src="docs/screenshots/admin-overview.png" alt="Axdio admin panel overview" /><br />
      <sub><b>Admin Panel</b> — Live playback, system health, Plugin Store, backups &amp; updates</sub>
    </td>
    <td width="32%" align="center">
      <img src="docs/screenshots/mobile-home.png" alt="Axdio mobile web player" width="230" /><br />
      <sub><b>Mobile Player</b> — Installable PWA</sub>
    </td>
  </tr>
</table>

---

## Highlights

### Playback & Discovery
- **Lossless audio engine** for FLAC, MP3, M4A/M4B/AAC, OGG/Opus, and WAV with gapless playback, smart silence trimming & fade-aware crossfade, waveform seek bar, 10-band EQ, volume normalization, and optional MP3 data-saver transcoding.
- **Lyrics & Sing Along:** Synced `.lrc` files, embedded tags, and LRCLIB lookup, full-text **Search by lyrics**, and live vocal reduction.
- **Personalized feeds:** Home mixes, **Vibe Tuner**, swipeable **Discover** feed, **Release Radar**, **Time Capsule**, **Axdio Daily** song-guessing game, and **Your Stats** & **Rewind** story cards.
- **Every screen:** Desktop & mobile PWAs, **Immersive Now Playing**, **Car Mode**, **TV / Couch Mode**, **Living-Room Jukebox (QR)**, **Connect** device handoff, and full keyboard & screen-reader support.

### Library, Playlists & Seamless Imports
- **Connected music accounts:** Link **Spotify** (OAuth), **YouTube Music** (Google OAuth or zero-setup browser cookies), **Last.fm**, and **ListenBrainz** to browse & batch-import public, unlisted, and **private** playlists and **Liked Songs**, plus pull live listening history.
- **File & URL imports:** Import/export playlists (M3U/M3U8, CSV, XSPF, or synced playlist URLs) and bring multi-year listening history from Spotify exports, **YouTube Music Google Takeout**, Last.fm CSVs, or ListenBrainz exports.
- **Flexible organization:** Playlist folders, custom playlist covers, per-playlist sorting (including collaborative playlists), 1–5 star ratings, hidden tracks, smarter shuffle, multi-profile switching, and rule-based **Smart playlists**.
- **More than music:** Built-in **Podcasts** (search, RSS follow, OPML import/export, synced progress), **Audiobooks** (chapters & bookmarks), and **Internet Radio**.

### Social & Private Messaging
- **Friends & shared listening:** Friend Activity, **Blend** taste mixes, **Collaborative playlists**, synced **Listening Parties** (with a little 3D planet to walk, dance, hang out and play chess, pool or a paint shooter on together, in the browser and in the Windows and Android apps), **Friends Chart**, **Music Notes**, and shareable track/album/artist links with rich previews.
- **End-to-end encrypted chat:** Direct messages, group chats, secret single-device chats, and **Note to Self** (encrypted self-messages) with E2EE photos, videos, voice notes, disappearing messages, and reactions.

### Self-Hosted & Extensible
- **Simple admin panel:** Branding, feature switches, open/invite/closed sign-ups, TOTP 2FA, login lockout, Discord/webhook notifications, scheduled backups, and built-in `/privacy` & `/terms` pages.
- **Library tools:** In-player **Tag editor** and **Lyrics sync tool** (with Undo), audio-fingerprint library audit, metadata/title fixers, duplicate finder, and cover/artist art fetcher.
- **Plugins & Federation:** Built-in **Plugin Store** (catalogs + GitHub discovery, external library sources, themes) and one-way or two-way **Library sharing** between Axdio servers.

---

## Quick Start

Create a `docker-compose.yml` file (requires Docker & Compose on x86-64 or ARM64):

```yaml
services:
  axdio:
    image: ghcr.io/xo907/axdio:latest
    container_name: axdio
    restart: unless-stopped
    ports:
      - "7865:7865"
    volumes:
      - /path/to/your/music:/music              # your music folder
      - ./config:/app/config                    # settings, accounts, caches & backups
      - /var/run/docker.sock:/var/run/docker.sock   # optional: one-click updates in Admin
    environment:
      - PUID=1000                               # run `id -u`
      - PGID=1000                               # run `id -g`
```

Start Axdio:

```bash
docker compose up -d
```

1. Open **`http://<server>:7865/admin`** to create your admin account (your first library scan runs automatically).
2. Open **`http://<server>:7865/`** to listen.
3. For remote access, mobile PWA install, and E2EE messages, place Axdio behind an HTTPS reverse proxy and set **General → Public URL**.

---

## Apps

| App | Download / Setup | Highlights |
| :--- | :--- | :--- |
| **Web & Mobile PWA** | Built-in (`/` and `/mobile`) | Installable to desktop & iOS/Android home screens, offline downloads, QR quick sign-in |
| **Axdio for Windows** | [Latest installer (`windows-latest`)](https://github.com/xo907/axdio/releases/tag/windows-latest) | Always-on-top mini player, built-in Discord status, media keys, tray playback, theme-matched window buttons, multi-server switcher, auto-updates ([`windows/`](windows/)) |
| **Axdio for Android** | [Latest APK (`android-latest`)](https://github.com/xo907/axdio/releases/download/android-latest/Axdio.apk) | Native playback, offline songs & podcasts, home screen widget, E2EE chats & **Note to Self**, Share-to-chat, EQ, music alarm, ratings, playlist covers, smarter shuffle, self-updater ([`android/`](android/)) |
| **Subsonic Apps** | Settings → Other apps → Subsonic | Works with Symfonium, Feishin, DSub, Substreamer, play:Sub, Tempo, and more at `/rest` (Subsonic 1.16.1 + OpenSubsonic extensions) |

---

## Connected Accounts & Integrations

- **Connected music accounts** (*Settings → Other apps → Connected music accounts* or *+ → Import from Spotify / YouTube Music*):
  - **Spotify:** OAuth 2.0 (admin adds Client ID & Secret under **Admin → Features → Connected music accounts**). Imports public, private & collaborative playlists, Liked Songs, and last 50 plays.
  - **YouTube Music (Google OAuth):** YouTube Data API v3 (`youtube.readonly`). Imports public, unlisted & private playlists and Liked Music.
  - **YouTube Music (Browser cookies):** Zero-config per-listener cookie paste from `music.youtube.com` — unlocks private playlists, Liked Songs, and **live YouTube Music listening history** without Google Cloud setup.
  - **Last.fm & ListenBrainz:** Scrobble plays and pull up to 5,000 recent plays directly into Your Stats (plus ListenBrainz playlists).
  - **Tokens & privacy:** All OAuth tokens and cookies are encrypted at rest with `SECRET_KEY`, excluded from data exports, and deleted immediately on disconnect.
- **Discord:** Optional **Sign in with Discord** (OAuth2 under **Admin → Accounts & access → Discord**) and **Listening to** status via the built-in Windows integration or lightweight desktop helper.
- **Built-in legal pages:** Every server exposes public, branded **`/privacy`** (including Google API Services Limited Use disclosures) and **`/terms`** pages — ready for Google and Spotify OAuth branding. Set an optional **Administrator contact email** under **Admin → General**.

---

## Reference

<details>
<summary><b>Configuration &amp; Environment Variables</b></summary>

Most settings live in the admin panel. The container reads these environment variables (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `CFG_DIR_MUSIC` | `/music` | Music folder inside the container |
| `CONFIG_DIR` | `/app/config` | Settings, accounts (`axdio.db`), caches, and backups |
| `CHAT_DIR` | `$CONFIG_DIR/chat` | Encrypted messages (`chat.db`) and encrypted attachment chunks |
| `PORT` | `7865` | HTTP listen port |
| `PUID` / `PGID` | `1000` | File ownership UID/GID inside the container |
| `SECRET_KEY` | generated | Signs sessions and encrypts app passwords & linked-account tokens (stored in `config/secret_key` by default) |
| `WEB_THREADS` | `48` | Concurrent gunicorn worker threads |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warning`, or `error` |
| `ACCESS_LOG` | off | Set `true` to log every HTTP request |
| `PLUGIN_PIP_ARGS` | none | Extra pip flags when installing plugins |
| `AXDIO_SAFE_MODE` | off | Set `1` to boot without loading any plugins |
| `AXDIO_PLUGIN_CATALOG` | official catalog | Override or disable the official Plugin Store catalog URL |

</details>

<details>
<summary><b>Behind a Reverse Proxy (Caddy &amp; nginx)</b></summary>

Put Axdio behind HTTPS before inviting others, then enable **Security → Redirect HTTP to HTTPS**, keep **Behind a reverse proxy** on, and set **General → Public URL**.

**Caddy**
```caddy
music.example.com {
    reverse_proxy axdio:7865
}
```

**nginx**
```nginx
server {
    server_name music.example.com;
    location / {
        proxy_pass http://127.0.0.1:7865;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;          # start audio right away
        client_max_body_size 64m;     # backups, history imports & image uploads
    }
}
```

</details>

<details>
<summary><b>Private Messages (E2EE), Library Sharing, Plugins &amp; YouTube Cookie Server</b></summary>

- **End-to-end encrypted messages:** Encrypted in the browser/app with Web Crypto (P-256 + AES-256-GCM). Attachments are encrypted client-side in 512 KB chunks with camera/EXIF metadata stripped. Requires HTTPS. Mount a dedicated volume to `CHAT_DIR` if you want chats stored separately from `config`.
- **Library sharing:** Admins can share libraries one-way or two-way between Axdio servers under **Admin → Library sharing**. Songs stream on demand; nothing is copied.
- **Plugins:** Browse the **Plugin Store** in Admin or install from GitHub/GitLab/Codeberg, zip/tar.gz, PyPI, or a local folder. See [PLUGINS.md](PLUGINS.md) and [`examples/plugins/`](examples/plugins).
- **YouTube cookie server:** Optional helper in [`tools/youtube-cookies/`](tools/youtube-cookies) that automatically refreshes cookies for YouTube-enabled plugins over a private network (e.g. Tailscale).

</details>

<details>
<summary><b>Backups &amp; Updating</b></summary>

- **Backups:** Saved daily by default to `config/backups` (keeps the last 7). Covers settings, accounts, likes, playlists, history, and invites (back up `CHAT_DIR` separately).
- **Updating in Admin:** With `/var/run/docker.sock` mounted, click **Update now** under **Admin → Updates** (or enable automatic overnight updates). A helper container recreates Axdio and rolls back automatically if the new version fails health checks.
- **Updating manually:**
  ```bash
  docker compose pull && docker compose up -d
  ```

</details>

<details>
<summary><b>Privacy: Outside Connections &amp; Security</b></summary>

Axdio sends **no telemetry** and bundles its own fonts. The server only contacts external services for features you enable:

| Service | When |
| :--- | :--- |
| **Spotify / Google (YouTube Data API v3) / YouTube Music** | A listener links their account to browse/import playlists or pull listening history |
| **ListenBrainz / Last.fm** | A listener connects scrobbling, imports history/playlists, or uses smart playlist similar-artist rules |
| **Discord** | Someone signs in with Discord, uses Discord status, or admin enables Discord webhooks |
| **LRCLIB** (`lrclib.net`) | Fetching uncached lyrics (toggle under **Features → Lyrics**) |
| **MusicBrainz, Cover Art Archive, iTunes, Deezer** | Missing album covers, artist photos, library audit/fixers, or Release Radar (toggleable in Admin) |
| **Apple Podcasts &amp; podcast hosts** | Podcast search and server-proxied RSS feeds/episodes (toggle under **Features → Podcasts**) |
| **GitHub** (`ghcr.io`, `api.github.com`) | Update checks and Plugin Store discovery (toggleable in Admin) |
| **Other Axdio servers / Cookie server / Webhooks / Plugins** | Only when configured or installed by the admin |

**Security:** Hashed passwords & tokens, failed-login lockout, admin TOTP 2FA, `SameSite` cookies, security headers & HSTS, encrypted app passwords & OAuth tokens, path-traversal guards, and a non-root container. Report vulnerabilities privately via [SECURITY.md](SECURITY.md).

</details>

---

## Development & License

```bash
docker build -t axdio .
docker run --rm -v "$PWD":/src -w /src --entrypoint python axdio -m unittest discover -s tests -v
```

- `server.py` — Flask server (run via gunicorn)
- `web/app/` — Shared player engine & feature modules (`core.js`, `social.js`, `stats.js`, `plugins.js`, …)
- `web/desktop/`, `web/mobile/`, `web/admin/` — Desktop player, mobile player, and admin UI (settings generated from `ADMIN_SCHEMA`)

**Legal:** Axdio plays music you already own and includes no built-in music downloader. Third-party plugins are separate projects with their own licenses.

MIT License — see [LICENSE](LICENSE). Created by [xo.st](https://xo.st).
