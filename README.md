# Axdio

A self-hosted music server with a polished player for desktop and phones. Point it at your music folder and it streams your library to every device, with lossless playback, lyrics, playlists and offline downloads.

Created by [xo.st](https://xo.st). Read more on the [Axdio page](https://xo.st/axdio/).

## Features

**Listening**
- Desktop and mobile web apps you can install to the home screen, with gapless playback, crossfade, EQ, volume boost and normalization; on an iPhone and iPad a step-by-step Add to Home Screen guide, a proper Home Screen icon and a dark launch screen, and the bottom bar and mini player sit like a native app's (flush with the home indicator, the page scrolling under them, out of the way while you type); the lock screen shows previous and next song for music (15 s back and 30 s ahead for audiobooks), and text fields don't zoom the page
- Synced lyrics (from your own .lrc files first, then lyrics inside the song files, then LRCLIB), a queue you can save as a playlist, a sleep timer, radio and mixes built from your library, and search
- Search by lyrics: type a line you remember and find the song, from the lyrics files, the lyrics inside the songs and the lyrics fetched before (nothing is looked up online for it)
- A waveform seek bar: the song's shape, its loud and quiet parts, drawn in the seek bar with the played part filled in
- Liked songs, playlists and history that sync across devices, live: like a song on the computer and the heart fills on your phone within a second; downloads for offline listening
- Browse by genre, decade and folder: genre and decade pages with their albums, artists and songs, and the music folder the way it's organised on disk (admins can turn folders off)
- Hide songs you don't want to hear: they're skipped in albums, playlists, shuffle, radio and mixes on all your devices (the Android app too), but stay where they are
- Rate songs from 1 to 5 stars in the song menu and Now Playing, on the computer, the phone and in the Android app; ratings follow you to your other devices, Liked Songs can be sorted by them, smart playlists have a Rating rule and a Highest rated order, and Subsonic apps read and set the same ratings
- Smarter shuffle: songs by the same artist and from the same album are spread out, and songs you usually skip come later (a setting, on by default), in the web player and the Android app
- Sort a playlist's page by title, artist, album or rating without changing its saved order (remembered per playlist on each device), or keep its own order
- Playlist folders: group playlists into folders in Your Library (drag them in on the computer), synced across devices
- Playlist covers: give a playlist or smart playlist a picture of your own instead of its album covers (Edit details on the computer, Change cover in its menu on the phone and in the Android app); it shows on all your devices, in the Android app and in Subsonic apps
- Playlist import and export: bring playlists from other apps (M3U/M3U8, CSV such as a Spotify export, XSPF or a plain list of songs), matched to your library with a list of what's missing, and save any playlist as M3U8 or CSV
- Smart playlists: rules such as genre (with hundreds of genres and styles suggested as you type, subgenres and related genres if you like, and songs without a genre tag counted by their artist's), artist (featured artists included), similar artists (the artists people who listen to the ones you name also play, from ListenBrainz, and their side projects if you like), decade, recently added, most played or not played in a while, rule groups ("any of these" inside the others), a preview of the first songs while you edit with why each song is in or why one isn't, and the playlist keeps itself up to date, with External music (a library source such as the Downloader) included when the server has one
- Audiobooks: books play in order and pick up where you stopped on any device, with chapters (from the file or a cue sheet), back 15 and forward 30 seconds, playback speed and a sleep timer that stops at the end of the chapter; Subsonic apps share the same bookmarks
- Internet radio: stations for everyone and your own, played through your server, with the song that's on when the station sends it (also in Subsonic apps)
- Podcasts: find them by name or feed address and follow them; episodes play through your server (so podcast sites don't see listeners' addresses) and pick up where you stopped on any device, at your own speed, with played marks; bring the ones you follow from another podcast app (OPML) or export them; in the web player, the Android app (where episodes can be downloaded to listen offline, new ones come down by themselves, and where you stopped offline reaches the server once back online) and Subsonic apps
- Share links for songs, albums and artists that show the title, artist and artwork in Discord, iMessage, Slack and other apps, and open a page where anyone can listen (after signing in, on a private server)
- Profile photos
- Friends: add people on your server, see what they're playing in Friend Activity, and visit their profiles (everyone can hide their listening or stay out of search)
- Private messages: end-to-end encrypted chats and group chats between friends, with photos, videos and voice messages (encrypted on your device before upload), disappearing messages, songs, albums and artists you can play right from the conversation, reactions and read receipts; on Android, share photos, videos, audio and links into a chat from any app
- Blend: see how well your taste matches a friend's, and play a mix of the music you both love
- Collaborative playlists: invite friends to add, remove and reorder songs together
- Listening parties: friends listen together in sync, with a shared queue (External music from library sources too), live reactions and end-to-end encrypted party chat
- Secret chats: end-to-end encrypted chats that only work on one device on each side, so even your other signed-in devices can't read them
- Axdio Daily: a daily game where everyone on the server names the same song from a 1-second clip, then longer ones, with streaks and a shareable result
- Discover: a swipeable feed of songs you've never played, each starting at its catchiest part, with the next songs loaded ahead so a swipe plays at once
- Levels, streaks and achievements: XP for listening, a daily streak, and 15 badges in bronze, silver and gold
- Music notes: a short line and a song for your friends, shown above their chats for 24 hours
- Release Radar: new albums, EPs and singles from the artists you follow, picked or play most, with the ones not in your library first and **Get it** to bring them in through a library source like the Downloader (an admin can turn it off)
- Friends Chart and Time capsule: this week's top 20 among you and your friends, what you played on this day in earlier years, and forgotten favourites
- Sing along: turn the vocals down live and sing to big synced lyrics
- Moments: share a song from an exact second, as a link or in a chat
- Immersive Now Playing: visuals painted from the album cover that react to the music, plus an ambient full-screen mode for TVs
- Your stats: your own listening numbers for the last 30 days, a year or all time: minutes over time, the weekdays and hours you listen most, top artists, albums, songs, genres and decades, and how much was new to you (only you can see them)
- Bring your listening history: upload what Spotify (Extended streaming history or Account data), Last.fm (a CSV export) or ListenBrainz (an export) has of your listening, see what was found, and add it; each play of a song in your library keeps its date and time, so Your stats, Rewind, Time capsule and play counts go back years from day one. Plays that are already there are left out, and you can remove imported plays again
- Rewind: your month or year in music as story cards (minutes, top artists and songs, your listening clock, streaks and new finds), with a card to save, share or send to a friend
- Smart transitions: silence between songs is skipped, crossfades follow each song's own fade-out, albums that run into the next track stay gapless, and volume can be matched from song to song
- Data saver: stream 320, 192 or 128 kbps MP3 instead of lossless files, with a separate setting for mobile data
- Connect: see your other devices and move playback between them
- Keyboard and screen readers: every part of the computer player works from the keyboard (press ? for shortcuts), dialogs, menus and Now Playing keep focus inside and hand it back when they close, screen readers hear what every button does and where a song is, and the players hold still when the device asks for reduced motion
- Works with Subsonic apps (Symfonium, Feishin, DSub, Substreamer, play:Sub, Tempo and more)
- Scrobbling to ListenBrainz and Last.fm
- Sign in with Discord, and show what you're playing as your Discord status (song, artist, album, artwork and time left)
- Sign in with another device: a TV, computer or phone that isn't signed in shows a code and a QR code, and you approve it from your phone or computer instead of typing your password (web player, private-server sign-in page, Windows and Android apps)

**Running a server**
- An admin panel that covers:
  - branding and a custom domain for links;
  - feature switches;
  - sign-ups (open, invite-only or closed), invites, a private-server mode and maintenance mode;
  - account management, including admin roles, disabling accounts, removing profile photos and signing people out everywhere;
  - login lockout, two-factor sign-in (TOTP) for admins, activity and server logs;
  - Discord and webhook notifications;
  - scheduled backups and restore;
  - library sharing with other Axdio servers, one-way or both ways;
  - plugins: browse the **Plugin Store** (Axdio's own catalog, any you add, and plugins found on GitHub: categories, search, screenshots, READMEs, downloads checked against their catalog's checksum, any listed version installable), or install other people's additions from a link, a file or a folder; turn them off, update them automatically or all at once (with what changed in each), go back to the version they had before their last update, or remove them; plugin makers can check a plugin before publishing it.
- Fresh YouTube cookies without exporting them by hand: a small cookie server next to a browser that stays signed in to YouTube ([tools/youtube-cookies](tools/youtube-cookies)) hands them to Axdio when YouTube stops accepting the old ones and every few days, for plugins that reach YouTube such as the Downloader, with a status card that says whether it's reachable, signed in and working
- A library scanner for FLAC, MP3, M4A/M4B/AAC, OGG/Opus and WAV, with cover art extraction (the front cover when a file has several pictures). Songs without a picture use the cover picture in their folder (cover.jpg, folder.png and the like), else one found online for their album (Cover Art Archive, iTunes, Deezer). Artists show a picture of themselves in the player, the Android app and Subsonic apps: artist.jpg (or folder.jpg, or one named after them) in their folder, else their picture on Deezer. **Metadata & lyrics → Cover art** in the admin panel shows where covers came from and what's still missing. Music files aren't changed
- A tag editor for admins in the player: change a song's, a few songs' or a whole album's title, artists, album, album artist, year, genre, track and disc numbers and cover (FLAC, MP3, M4A/M4B, Ogg, Opus and WAV). It shows what will change before writing anything, and every change can be undone, the old cover included (it's kept for a day). Admins can turn it off under **Features**
- A lyrics sync tool for admins: type or paste a song's lyrics, then time each line by tapping (or pressing Space) as it's sung while the song plays, on a computer or a phone. Saved as a .lrc file next to the song (or in Axdio's settings when the music folder is read-only), so the web player, the Android app and Subsonic apps all show them; Undo puts the old lyrics back. Admins can turn it off under **Features**
- Tools: a library audit that fingerprints songs against their tags and rewrites wrong ones, a fixer for titles and tags ("NERO - 2808" by NERO becomes "2808") that works on a folder, a song or chosen artists, a duplicate finder that keeps the best copy and moves it into its album, and fixers for metadata and lyrics. Whatever deletes or replaces files says so and asks first: Axdio keeps no copies, so its disk doesn't fill up
- One small container: gunicorn, SQLite for accounts, a health check, and a non-root user
- Optional Prometheus metrics at `/metrics` (set a token under **Security**)

## Quick start

You need a machine that stays on (a Linux server, a Raspberry Pi, a NAS, or a Windows or Mac computer with [Docker Desktop](https://www.docker.com/products/docker-desktop/)) with Docker and Compose installed. The image runs on 64-bit Intel/AMD and ARM (Raspberry Pi 4/5).

**1. Make a folder for Axdio** and save this in it as `docker-compose.yml`:

```yaml
services:
  axdio:
    image: ghcr.io/xo907/axdio:latest
    container_name: axdio
    restart: unless-stopped
    ports:
      - "7865:7865"
    volumes:
      - /path/to/your/music:/music            # your music folder
      - ./config:/app/config                  # settings, accounts, caches and backups
      - /var/run/docker.sock:/var/run/docker.sock   # optional: install updates from the admin panel (see Updating)
    environment:
      - PUID=1000                             # the user that owns ./config: run `id -u`
      - PGID=1000                             # and `id -g`
```

**2. Change `/path/to/your/music`** to where your music is. On Windows that looks like `C:/Users/you/Music:/music`. On Linux, set `PUID` and `PGID` to what `id -u` and `id -g` print.

**3. Start it:**

```bash
docker compose up -d
```

**4. Create the admin account** at `http://<server>:7865/admin`, where `<server>` is the machine's address, such as `192.168.1.20` or `localhost`. The first library scan starts by itself; its progress shows under **Maintenance & backups**.

**5. Listen** at `http://<server>:7865/`. Sign-ups are open by default. To choose who can join, use **Accounts & access**, where you can require invite codes, close sign-ups or make accounts yourself.

Next:
- **Outside your home network:** put Axdio behind a reverse proxy with HTTPS (see [Behind a reverse proxy](#behind-a-reverse-proxy)), set **General → Public URL** to its address, and turn on **Security → Redirect HTTP to HTTPS**. Private messages and phone installs need HTTPS.
- **Optional features:** [Plugins](#plugins), [Discord](#discord) sign-in and status, and [Library sharing](#library-sharing) with friends' servers.
- **Keep a backup:** copy the `config` folder somewhere safe, or turn on scheduled backups under **Maintenance & backups**.

To build the image yourself instead, clone the repository and replace the `image:` line with `build: .`:

```bash
git clone https://github.com/xo907/axdio.git
cd axdio
docker compose up -d --build
```

## Windows app

**Axdio for Windows** is your server's player as a desktop app: download `Axdio-Setup-<version>.exe` from the
[latest Windows release](https://github.com/xo907/axdio/releases/tag/windows-latest), run it, and enter your server's
address. It has a mini player that stays on top, Discord status built in (no helper to install), media keys and the
Windows media flyout, play/pause/next under the taskbar thumbnail, in the jump list and in the tray, and it keeps
playing in the tray when the window is closed. It updates itself. It remembers the servers you've used, so switching
between them is one click (Settings → Axdio for Windows, the account menu, Ctrl+Shift+S or the tray menu). It runs the server's own player, so it works with any
Axdio server and picks up new features when the server updates. Its source is in [`windows/`](windows/).

## Android app

**Axdio for Android** plays your server's music in a native app, with downloads, lyrics, lock screen controls (with a like button) and a home
screen widget (from 1.5.0: hold an empty spot on the home screen, choose Widgets, then Axdio) and end-to-end encrypted
private messages (from 1.7.0: the Messages button at the top of Home; from 1.8.0 the pencil there starts a chat or a
group, and the picture and microphone buttons send photos, videos and voice messages; a chat's menu starts a secret chat, and the
phone can approve your new devices for messages), and the web player's equalizer, volume boost and normalization (from 1.11.0:
Settings → Equalizer and volume), and an alarm that wakes you with your music, getting louder gently, with snooze (from 1.12.0:
Settings → Wake up to music). Download
[`Axdio.apk`](https://github.com/xo907/axdio/releases/download/android-latest/Axdio.apk) (always the newest version,
from the [latest Android release](https://github.com/xo907/axdio/releases/tag/android-latest)), open it on your phone
and enter your server's address; it installs over an earlier version and keeps your sign-in and downloads. From 1.9.0
it updates itself: **Settings → App version** checks for a newer version, shows what's new and installs it when you tap
**Update** (it also checks once a day, which you can turn off there). From 1.10.0 you can share photos, videos,
audio files and links from other apps straight into your chats: choose **Axdio** in the share menu (or one of your
recent chats shown there), pick one or more chats, add a message and send; it's encrypted on the phone like anything
sent inside a chat. Its source
is in [`android/`](android); each version's notes and earlier builds are on the
[releases page](https://github.com/xo907/axdio/releases).

## Configuration

Almost everything is set in the admin panel. The container reads these environment variables:

| Variable | Default | What it does |
|---|---|---|
| `CFG_DIR_MUSIC` | `/music` | Music folder inside the container |
| `CONFIG_DIR` | `/app/config` | Where settings, accounts (`axdio.db`), caches and backups live |
| `CHAT_DIR` | `$CONFIG_DIR/chat` | Where private messages and their encrypted photos, videos and voice messages live. Mount a folder of its own here to keep chats on another disk or an encrypted volume |
| `PORT` | `7865` | Port the server listens on |
| `PUID` / `PGID` | `1000` | User and group the server runs as (set `PUID=0` to run as root) |
| `SECRET_KEY` | generated | Signs sessions and encrypts app passwords. By default a random key is created once and kept in `config/secret_key`; if you set it yourself, keep it stable or people get signed out |
| `WEB_THREADS` | `48` | Concurrent requests; each listener holds one while streaming |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warning` or `error` |
| `ACCESS_LOG` | off | `true` to log every request |
| `PLUGIN_PIP_ARGS` | none | Extra pip options for installing plugins, e.g. `--index-url https://pypi.example.com/simple` behind a mirror |
| `AXDIO_SAFE_MODE` | off | `1` starts the server without loading any plugin (see [Plugins](#plugins)) |
| `AXDIO_PLUGIN_CATALOG` | Axdio's catalog on GitHub | The Plugin Store's official catalog: another link (a mirror), or empty to leave it out |

See `.env.example` for a copy you can fill in.

## Behind a reverse proxy

Put Axdio behind HTTPS before inviting people. The proxy must pass the original host and the `X-Forwarded-For` / `X-Forwarded-Proto` headers. Then, in the admin panel under **Security**, turn on **Redirect HTTP to HTTPS** and leave **Behind a reverse proxy** on. Under **General**, set **Public URL** so share and invite links, and the images in link previews, use your domain.

Caddy:

```
music.example.com {
    reverse_proxy axdio:7865
}
```

nginx:

```nginx
server {
    server_name music.example.com;
    location / {
        proxy_pass http://127.0.0.1:7865;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;          # start audio right away
        client_max_body_size 64m;     # backup restores and image uploads
    }
}
```

If the server is exposed directly without a proxy, turn **Behind a reverse proxy** off so visitors can't fake their address.

## Using other apps (Subsonic)

Axdio speaks the Subsonic API (1.16.1, plus the OpenSubsonic `formPost` and `songLyrics` extensions) at `/rest`. Each listener opens **Settings → Other apps → Subsonic-compatible apps** in the web app, creates an app password, and enters the server address, their username and that app password in the app. Starring a song in an app likes it everywhere, and app playlists are the same playlists as in the web app. Admins can switch the API off under **Features**.

## Scrobbling

Listeners connect their own accounts under **Settings → Other apps → Scrobbling**:

- **ListenBrainz** needs only the listener's user token from listenbrainz.org.
- **Last.fm** needs an API account for your server. Create one at <https://www.last.fm/api/account/create> with the callback URL `https://<your domain>/api/user/scrobbling/lastfm/callback`, then enter the key and shared secret under **Features → Last.fm scrobbling**.

A song counts once half of it (or 4 minutes) has played.

## Sharing

Every song, album and artist has a link, like `https://music.example.com/track/B5cqImYpZoB`. Pasted into Discord, iMessage, Slack, Telegram, WhatsApp or X, it shows the title, artist and artwork. The preview image is made once per cover and kept in `config/cards`. Opening the link shows a page with a player:
- On an open server, anyone with the link can listen.
- On a private server (**Accounts & access → Private server**), visitors see the preview and sign in to listen. Turn off **Features → Link previews on a private server** to keep even the preview behind sign-in.

Links stay the same as long as the file (for songs) or the album and artist names don't change. Turn off **Features → Sharing** to switch links off.

## Private messages

Messages are end-to-end encrypted in the browser with Web Crypto (P-256 keys, AES-256-GCM). What the server stores is unreadable to it: public keys, a backup of each person's private keys sealed with a recovery key only they have, conversation keys wrapped for each member, and message ciphertext. Group membership changes are signed by the member who made them, and people can compare a security code (safety number) to be sure nobody swapped keys in between.

- The first time someone opens **Messages**, they turn on private messages and save a 32-character recovery key.
- On another device they either approve it from a device that already works (both show the same six-digit code) or enter the recovery key.
- If a password is reset by an admin, messages stay locked: the password isn't part of the encryption.
- Private messages need HTTPS (browsers only allow Web Crypto on secure connections).

What the server can see: who talks to whom, when, and roughly how long each message is. Like every web app, the encryption code itself is served by your server, so it protects against a curious admin, stolen backups and database leaks, but not against someone who changes the server's code to capture keys as people type.

**Photos, videos and voice messages** are encrypted on the sender's device before they leave it, each with a key of its own that travels inside the (encrypted) message. They're uploaded and downloaded in 512 KB chunks, so large videos don't tie up the server or trip reverse-proxy size limits, and a failed chunk is simply sent again. Photos are redrawn before sending, which removes their location and camera details. People who receive them decrypt them in memory; nothing is saved on their device unless they choose **Save**.

**Disappearing messages**: anyone in a chat can make new messages disappear for everyone after an hour, a day, a week or four weeks. The server deletes them, with their attachments, when the time is up.

Admins can turn messages off, cap group sizes, delete old messages, allow or block photos, videos and voice messages, and set the largest attachment and how much each person can keep stored, all under **Features**.

Chats are stored in their own folder, `CHAT_DIR` (`config/chat` unless you set it): `chat.db` holds conversations and message ciphertext, and `media/` holds the encrypted attachment chunks. To keep chats somewhere else, for example on another disk or an encrypted volume, mount that folder and point `CHAT_DIR` at it:

```yaml
    volumes:
      - /path/to/private/chat:/chat
    environment:
      - CHAT_DIR=/chat
```

Servers from before 2.6.0 kept chats inside `config/axdio.db`; they move into `CHAT_DIR` by themselves the first time the new version starts. Backups include friends and collaborative playlists but not chats, so back up the chat folder too (it's encrypted, so a copy can't be read without people's keys).

## Library sharing

Admins can share their library with other Axdio servers and add the libraries other servers share with them. Shared music appears next to your own, marked with the server it comes from, and plays straight from that server. Nothing is copied.

1. On the server that shares, open **Library sharing → Make a share key**, say who it's for, and send the code to the other admin privately. The code is only shown once.
2. On the other server, open **Library sharing → Add a library** and paste the code. Leave **Share my library with them too** ticked to offer yours back; the first server then sees an offer to accept or decline.

- **One-way or both ways.** Sharing back is optional, and each direction has its own key.
- **Stop at any time.** **Stop sharing** turns a key off at once, and your music disappears from the other server. Removing a library you added tells the other server, so its key for you stops working too.
- **Hide without removing.** Each shared library has a switch that hides it from your listeners.
- Shared libraries are checked for changes every hour (adjustable).
- Your server needs an address the other server can reach. If people reach it by more than one address, set **General → Public URL** first.
- Listeners play shared songs through their own server. The server that shares sees the other server, not who is listening.
- Share links and link previews only cover your own music.

## Discord

**Sign in with Discord.**
1. Make an application at <https://discord.com/developers/applications>.
2. Under **Accounts & access → Discord**, turn on **Sign in with Discord** and enter the application's ID and client secret.
3. On the application's **OAuth2** page, click **Add Redirect**, paste the address shown under the Discord settings (`https://<your domain>/auth/discord/callback`, exactly), and click **Save Changes**.

Discord sends people back to the address they signed in at, so if your server has more than one address, add a redirect for each. "Invalid OAuth2 redirect_uri" from Discord means the address people used isn't in that list.

New accounts made this way follow your sign-up setting (open, invite code or closed). People who already have an account connect Discord under **Settings → Discord**. Accounts made with Discord can add a password later.

**Discord status.** Listeners can show what they're playing (song, artist, album, artwork and time left) as their Discord status. Discord only lets programs on the same computer change someone's status, so each listener sets up a small helper once, on the computer where they use the Discord app:
1. Install Python 3.8 or newer if the computer doesn't have it (free at [python.org](https://www.python.org/downloads/)).
2. Download the helper from **Settings → Discord → Show what I play on Discord**.
3. Open it once: double-click it on Windows, or run `python3 ~/Downloads/axdio-discord.py` on a Mac or Linux.

The helper copies itself into the user's app data folder and starts in the background without a window. From then on it starts by itself at every sign-in:
- Windows: listed as "Axdio Discord status" under Settings → Apps → Startup.
- macOS: a login item (LaunchAgent).
- Linux: a systemd user service, or an autostart entry.

Opening a newly downloaded helper replaces the old one. `axdio-discord.py --run` shows what it's doing in a window, `--stop` stops it until the next sign-in, and `--uninstall` removes it.
- The helper is made for each listener's account. Turning the status off in Settings stops it working, and the helper removes itself the next time it checks in.
- It uses the same application, whose name and icon appear in the status, so name the application after your server.
- Artwork appears when sharing is on and Discord can reach your server's address.
- Discord's phone apps can't show it.

## Plugins

Plugins add what Axdio doesn't come with. They can add pages, menu items, song actions and settings to the player,
restyle it, add pages and tools to the admin panel, and run code of their own on the server. None is installed unless
you install it, and they aren't part of Axdio: anyone can make one and publish it anywhere, and nobody checks them. A plugin can do
anything on your server and in your listeners' browsers, so only install plugins from people you trust.

The **Plugin Store** in the admin panel lists plugins from Axdio's own catalog (kept in this repository, in
[catalog/](catalog)) and from any catalog you add: featured ones, categories, search and filters (category, catalog,
whether it runs code on the server, whether it works with your Axdio version), and a page for each plugin with its
screenshots, README, versions, what it can do and where it comes from, with Install, Update, Turn off and Remove right
there. It also finds plugins on GitHub whose makers gave their repository the topic `axdio-plugin`, marked as found on
GitHub rather than listed in a catalog. Its pictures and READMEs are fetched by your server, so your browser never
contacts the catalogs' servers. Each catalog can be turned off, Axdio's own included, and so can looking on GitHub.

An admin can also add them on the **Plugins** page (**Add a plugin**) from:
- a link to a GitHub, GitLab or Codeberg repository, public or private (with an access token);
- a link to a .zip or .tar.gz;
- a file uploaded from your computer;
- a folder inside the container (for making plugins);
- PyPI (`pypi:package-name`).

Axdio first shows what the plugin is and what it will be able to do, and installs it once you confirm (turn on **Security → Ask for my password before installing plugins** to type your admin password each time too).
Plugins live in `config/plugins`, so they survive restarts and image updates. On the Plugins page you can also:
- turn a plugin off without removing it;
- keep it up to date automatically (from its repository's release tags, checked every 24 hours by default), or update
  it by hand, one at a time or all together under **Updates** at the top of the page, with what changed in each version;
- remove it, along with the Python packages only it needed, and what it saved if you want;
- add **catalogs**: lists of plugins that anyone can publish, which then show up in the Plugin Store.

Making a plugin? [PLUGINS.md](PLUGINS.md) explains how, and how to publish it to the Store. **Plugin Store → Making
plugins → Check a plugin** (or `python3 catalog/check.py`) checks one before you publish it and gives its catalog entry.

A plugin can also add a **library source**: music from somewhere else that shows in the player's own search, artist
and album pages and plays straight from there, until someone gets it into the library. Each source is on unless an
admin turns it off (on the Maintenance page, under Library scanning). Its songs look like any other song;
**Mark External songs** in the same place gives them a small External label.

If a plugin keeps the server from starting, set `AXDIO_SAFE_MODE=1` once: no plugin is loaded, and you can turn it off
or remove it.

**Making a plugin:** [PLUGINS.md](PLUGINS.md) is the guide. A plugin can be as small as a folder with an
`axdio-plugin.json` and a stylesheet. [examples/plugins](examples/plugins) has a complete one (Hello) and a theme
(Midnight).

## Backups and restore

Axdio saves a backup every day by default (**Maintenance & backups → Automatic backups**) to `config/backups`, keeping the last 7. A backup holds:
- settings;
- every account with its likes, playlists and history;
- invites.

It doesn't hold music files, artwork or profile photos (those are in `config/avatars`). You can download a backup at any time and restore all of it or just parts. Because backups contain password hashes and webhook URLs, keep copies somewhere private.

To move a server, copy the whole `config` folder (and your chat folder, if you set `CHAT_DIR` somewhere else). It's everything the server knows.

## Updating

Axdio checks for new versions and shows them under **Updates** in the admin panel, with what's new. It also sends a notification if you've set up notifications.

**From the admin panel.** With the Docker socket mounted (the `/var/run/docker.sock` line in the Quick start), **Update now** installs the new version. Tick **Install new versions automatically** to have it happen at night.
- Axdio downloads the new image, and a short-lived helper container recreates Axdio from it with the same settings: ports, folders, environment, networks and restart policy.
- Listeners are interrupted for about a minute.
- If the new version doesn't report healthy within 5 minutes, the helper puts the previous version back, and the Updates page says what went wrong.

Mounting the socket gives Axdio control over Docker on that machine, which it needs to replace its own container. Leave the line out if you'd rather not allow that; the Updates page then shows the commands to run.

**By hand**, in the folder with `docker-compose.yml`:

```bash
docker compose pull
docker compose up -d
```

If you build from source, run `git pull` and then `docker compose up -d --build` instead. Settings and accounts carry over; older `users.json` files are moved into `axdio.db` automatically on first start.

Coming from 2.2 or earlier: `config/python-packages` and `AUTO_UPDATE_EXTRACTORS` aren't used any more; you can delete that folder.

## Privacy: outside connections

Axdio sends no telemetry, and the apps load nothing from other sites (fonts are bundled). The server contacts other services only for features you use:

| Service | When |
|---|---|
| LRCLIB (lrclib.net) | A listener opens lyrics for a song that isn't cached yet (turn off under **Features → Lyrics**) |
| Deezer and iTunes | An admin runs the library audit or metadata fixer, or the duplicate finder moves a song into its album and looks up its track number there |
| GitHub (ghcr.io, raw.githubusercontent.com) | Checking for new versions of Axdio and reading what's new (turn off under **Updates**) |
| Where a plugin comes from (GitHub, GitLab, Codeberg, PyPI, a link, a catalog) | An admin installs or updates a plugin, adds a catalog, or looks for new versions; with plugins installed, Axdio looks every 24 hours (adjustable) |
| GitHub's API (api.github.com) | An admin opens the Plugin Store: it looks for plugins with the topic axdio-plugin at most twice a day, or on **Look again** (turn off under **Plugins → Updates and the Store**) |
| MusicBrainz and the Cover Art Archive, iTunes, Deezer | Songs without a cover in their file or folder: the album's artist and name (or the song's, for songs without an album) are looked up after a scan and on **Find missing covers**; albums nothing was found for are asked again after a month (turn off under **Library → Find missing covers online**) |
| Deezer | Artists without a picture in their folder: the artist's name, after a scan and on **Find missing covers**; artists nothing was found for are asked again after a month (the same setting turns it off) |
| Deezer | A listener opens Release Radar: the names of up to 10 artists they follow, picked in their music taste or play most, each looked up at most every 12 hours (turn off under **Features → Release Radar**) |
| Apple Podcasts directory (itunes.apple.com) and podcast hosts | A listener searches for a podcast by name (only what they type is sent), and the feeds, episodes and pictures of podcasts they open or follow, read by the server so listeners' addresses stay private (turn off under **Features → Podcasts**) |
| Other Axdio servers | You share libraries with them (songs, artwork and the song list travel between the two servers) |
| Discord | Someone signs in with Discord. The Discord status helper runs on the listener's computer and talks to your server and their Discord app |
| ListenBrainz, Last.fm | A listener connected their account |
| MusicBrainz, ListenBrainz (and Last.fm with an API key) | A smart playlist has a "Similar artists like" rule (the artist names typed in it are sent; with **Side projects too**, MusicBrainz is also asked for those artists' band members), or a genre rule meets songs without a genre tag whose artist has no tagged songs here (those artists' names are sent); answers are kept for a week or a month (turn off under **Features**) |
| Your cookie server, and YouTube (www.youtube.com) | You set up a YouTube cookie server: Axdio asks it every 15 minutes whether it's there and signed in, gets cookies from it every few days and when a plugin says YouTube turned them down, and opens YouTube's account page with them at most hourly to see whether they still work |
| Your Discord or webhook URL | You configured notifications |
| Whatever a plugin needs | You installed that plugin (see its README) |

## Security

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

Built-in protections include:
- hashed passwords and login tokens;
- lockout after repeated failed logins;
- `SameSite` cookies and security headers;
- HSTS when HTTPS is enforced;
- no tokens in URLs;
- path checks on every file access;
- a non-root container.

## Legal

Axdio plays music you already have, and doesn't include any way to download music. Plugins are separate projects by other people, with their own licenses, and Axdio's makers don't check, host or endorse them. You're responsible for the plugins you install and for how your server is used; only use plugins in ways that are allowed where you are.

## Development

```bash
docker build -t axdio .
docker run --rm -v "$PWD":/src -w /src --entrypoint python axdio -m unittest discover -s tests -v
```

The server is `server.py` (Flask, run by gunicorn). The web apps are plain JavaScript in `web/`:
- `web/app/core.js`: the shared player engine;
- `web/app/social.js`: friends, private messages and collaborative playlists;
- `web/desktop/` and `web/mobile/`: the two interfaces;
- `web/app/plugins.js`: what plugins add to the player (see [PLUGINS.md](PLUGINS.md));
- `web/admin/`: the admin panel.

Settings pages in the admin panel are generated from `ADMIN_SCHEMA` in `server.py`, so a new setting only needs an entry there.

## License

MIT, see [LICENSE](LICENSE). Created by [xo.st](https://xo.st). Plugins you install have their own licenses.
