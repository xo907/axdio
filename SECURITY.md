# Security policy

## Reporting a vulnerability

Please report security problems privately, not in public issues. Use this repository's **Security → Report a vulnerability** (GitHub private advisories), or contact the author through [xo.st](https://xo.st). Include steps to reproduce and the version (shown in the admin panel under About).

## Supported versions

Security fixes go into the latest release. Update with `docker compose pull && docker compose up -d` (or rebuild from source).

## Running Axdio safely

- Serve it over HTTPS behind a reverse proxy, then turn on **Security → Redirect HTTP to HTTPS**.
- Keep **Behind a reverse proxy** on only when a proxy really sits in front; otherwise visitors could fake their address.
- Use **Accounts & access → Sign-ups: invite code required** or **closed** on public servers, and consider **Private server**.
- Backups and the `config` folder contain password hashes, login token hashes, webhook URLs and the session key. Keep them private.
- Custom `<head>` HTML runs in every listener's browser. Only paste code you trust.
- **Sign in with another device** lets someone who is signed in approve a device that shows a code. Codes work once, for 5 minutes, and wrong codes are limited per account and per address; the approve screen names the device and says whether it's on the same network. It signs in to the player only, never the admin panel. Turn it off under **Features → Sign in with another device**.
- **Plugins** run with full access to the server and their scripts run in listeners' browsers; nobody reviews them, not even those in Axdio's own catalog. Installing one always shows what it is, where it comes from and what it can do (and whether its download matched its catalog's checksum), and waits for the admin to confirm; turn on **Security → Ask for my password before installing plugins** to also ask for the admin's password, so a signed-in admin session left open can't install code without it. The Plugin Store fetches catalogs' pictures and READMEs through the server (only links a catalog lists, only real PNG/JPEG/WebP/GIF pictures, never SVG) and draws READMEs without any of their HTML, so a catalog can't run scripts in the admin panel or learn admins' addresses. `AXDIO_SAFE_MODE=1` starts the server without loading any plugin.
- A **YouTube cookie server** hands out the YouTube and Google cookies of the browser it runs next to, to anyone with its token, over plain HTTP. Keep its port reachable only from your Axdio server (Tailscale or another private network), and sign that browser in with a Google account kept for this. Axdio stores the cookies in `config/youtube-cookies` (readable only by Axdio's user), never logs or shows their values, and sends them only to YouTube.
- Internet radio streams through the server. Stations listeners add can only reach addresses on the public internet (checked on every connection); stations admins add can also reach your own network, so add only stations you trust there. **Features → Listeners can add their own stations** turns listeners' own stations off.
