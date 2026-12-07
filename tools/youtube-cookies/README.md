# Axdio cookie server

YouTube asks most servers to "confirm you're not a bot" unless they send the cookies of a browser that's signed in to
YouTube, and a `cookies.txt` exported by hand stops working after a while. The cookie server fixes that: it runs on a
computer (or container) where Firefox stays signed in to YouTube, and hands that browser's YouTube and Google cookies to
your Axdio server whenever YouTube stops accepting the ones it has, and every few days.

It's one Python file with no dependencies: [axdio-cookies.py](axdio-cookies.py).

## Setting it up

1. On a computer where Firefox is signed in to YouTube (use a separate Google account for this, not your own), copy
   `axdio-cookies.py` somewhere, for example `/opt/axdio-cookies/`.
2. Run it as the user Firefox runs as:

   ```sh
   python3 axdio-cookies.py --check        # {"signed_in": true, ...} when it finds a signed-in profile
   python3 axdio-cookies.py                # serves on 127.0.0.1:8739
   python3 axdio-cookies.py --show-token   # the token for Axdio
   ```

   It picks the most recently used Firefox profile; `--profile <folder>` picks one. `--bind` and `--port` choose where
   it listens. On Tailscale in userspace mode (containers), connections to the node's Tailscale address reach
   `127.0.0.1`, so the default works. Otherwise bind it to the Tailscale or LAN address.
3. Keep it running: a systemd service, or in a container with supervisord, a file like this in its `conf.d`:

   ```ini
   [program:axdio-cookies]
   command=/usr/bin/python3 /opt/axdio-cookies/axdio-cookies.py --port 8739
   user=neko
   environment=HOME="/home/neko"
   autorestart=true
   ```

4. In Axdio's admin panel, on the **Downloader** page, fill in **Cookie server** (`http://<that computer's address>:8739`)
   and **Cookie server token**. The **Cookie server** card above the settings says within a minute whether Axdio can
   reach it, whether the browser is signed in, and whether YouTube accepts the cookies. **Check now** checks again,
   **Refresh now** gets fresh cookies at once.

## What it hands out, and to whom

- Only cookies for `youtube.com` and `google.com` (and their subdomains), never other sites'. Expired, partitioned and
  container cookies are left out.
- Only to requests with the token (`Authorization: Bearer <token>`). It's made the first time and kept in
  `~/.config/axdio-cookies/token`, readable only by that user. Ten wrong tokens lock an address out for 15 minutes, and
  it answers at most 30 requests a minute.
- It reads a copy of Firefox's cookie database, so the running browser isn't disturbed, and logs only that a request
  came, never what was sent.
- It speaks plain HTTP: keep the port reachable only from your Axdio server, over Tailscale or another private network.
  Anyone with the token can sign in to YouTube as that account.

## When the card shows a problem

- **Can't reach the cookie server**: the computer is off, the program isn't running, or the network (Tailscale ACLs,
  a firewall) doesn't let Axdio's server reach the port.
- **The cookie server turned the token down**: copy the token again with `--show-token`.
- **Signed out of YouTube on the cookie server**: sign in to YouTube again in that browser.
- **YouTube doesn't accept the cookies**: open YouTube in that browser (it renews the sign-in), then **Refresh now**.
