#!/usr/bin/env python3
"""Axdio cookie server: hands Axdio fresh YouTube cookies from a browser that's signed in to YouTube.

Run it on the computer (or container) where Firefox stays signed in to YouTube. Axdio's server asks it for cookies when
YouTube stops accepting the ones it has, and every few days. Only YouTube's and Google's cookies are handed out, and
only to whoever has the token. Python 3.8+ and nothing else.

    python3 axdio-cookies.py                 # serve on 127.0.0.1:8739 (Tailscale in userspace mode reaches it there)
    python3 axdio-cookies.py --bind 100.x.y.z --port 8739
    python3 axdio-cookies.py --show-token    # the token to paste into Axdio (made on first start)
    python3 axdio-cookies.py --check         # is a profile found and signed in? (no cookie values are shown)

Axdio's setting "Cookie server" is then http://<this computer's address>:8739, with the token next to it. Keep the port
reachable only from Axdio's server (a Tailscale network, a firewall rule): the token guards it, but it's plain HTTP.
"""
import argparse, glob, hmac, json, os, secrets, shutil, sqlite3, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = 1
DOMAINS = ("youtube.com", "google.com")          # the only cookies handed out
SIGNED_IN = (("youtube.com", "LOGIN_INFO"), ("google.com", "__Secure-3PSID"))   # both there: signed in to YouTube
TOKEN_FILE = os.path.expanduser("~/.config/axdio-cookies/token")


def find_profile(given=None):
    """The Firefox profile folder: the one given, or the most recently used one with a cookies.sqlite."""
    if given:
        return given if os.path.isfile(os.path.join(given, "cookies.sqlite")) else None
    pats = ["/home/*/.mozilla/firefox/*/cookies.sqlite", "/home/*/.config/mozilla/firefox/*/cookies.sqlite",
            "/root/.mozilla/firefox/*/cookies.sqlite", "/root/.config/mozilla/firefox/*/cookies.sqlite",
            os.path.expanduser("~/.mozilla/firefox/*/cookies.sqlite")]
    found = sorted({f for p in pats for f in glob.glob(p)}, key=_mtime, reverse=True)
    return os.path.dirname(found[0]) if found else None


def _mtime(path):
    """The newest change to a cookie database, counting its write-ahead log (Firefox writes there first)."""
    return max((os.path.getmtime(f) for f in (path, path + "-wal") if os.path.exists(f)), default=0)


def read_cookies(profile):
    """[(host, path, secure, expiry seconds, name, value)] for YouTube and Google, read from a copy of the database so
    the running Firefox isn't disturbed. Partitioned and container copies are left out; expired ones too."""
    tmp = tempfile.mkdtemp(prefix="axdio-cookies-")
    try:
        os.chmod(tmp, 0o700)
        for suffix in ("", "-wal", "-shm"):
            src = os.path.join(profile, "cookies.sqlite" + suffix)
            if os.path.exists(src): shutil.copyfile(src, os.path.join(tmp, "cookies.sqlite" + suffix))
        db = sqlite3.connect(os.path.join(tmp, "cookies.sqlite"))
        try:
            rows = db.execute("SELECT host, path, isSecure, expiry, name, value, originAttributes FROM moz_cookies").fetchall()
        finally:
            db.close()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    now, out = time.time(), {}
    for host, path, secure, expiry, name, value, origin in rows:
        h = str(host or "").lower()
        if origin or not any(h == d or h.endswith("." + d) for d in DOMAINS): continue
        exp = int(expiry or 0)
        if exp > 10 ** 11: exp //= 1000          # newer Firefox keeps milliseconds
        if exp and exp < now: continue
        out[(h, path, name)] = (h, path or "/", bool(secure), exp, name, value)
    return list(out.values())


def netscape(cookies):
    """Cookies as a Netscape cookies.txt (what yt-dlp and curl read)."""
    lines = ["# Netscape HTTP Cookie File", "# From the Axdio cookie server. Keep this file private.", ""]
    for host, path, secure, exp, name, value in cookies:
        lines.append("\t".join([host, "TRUE" if host.startswith(".") else "FALSE", path, "TRUE" if secure else "FALSE",
                                str(exp), name, value]))
    return "\n".join(lines) + "\n"


def health(profile):
    """What Axdio's status card shows: is a profile there, is it signed in to YouTube. Never any cookie values."""
    if not profile: return {"ok": False, "version": VERSION, "profile": False, "signed_in": False, "cookies": 0,
                            "error": "No Firefox profile with cookies was found."}
    try:
        cookies = read_cookies(profile)
    except Exception as ex:
        return {"ok": False, "version": VERSION, "profile": True, "signed_in": False, "cookies": 0,
                "error": f"Couldn't read the browser's cookies ({type(ex).__name__})."}
    have = {(h.lstrip("."), n) for h, _, _, _, n, _ in cookies}
    return {"ok": True, "version": VERSION, "profile": True, "signed_in": all(k in have for k in SIGNED_IN),
            "cookies": len(cookies), "changed": int(_mtime(os.path.join(profile, "cookies.sqlite")))}


def load_token(path=TOKEN_FILE):
    """The token Axdio sends, made (and kept private) the first time."""
    if os.path.isfile(path):
        with open(path) as f: tok = f.read().strip()
        if len(tok) >= 20: return tok
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    tok = secrets.token_urlsafe(32)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f: f.write(tok + "\n")
    return tok


class Limiter:
    """A few requests a minute are plenty for Axdio; wrong tokens lock an address out for a while."""
    def __init__(self):
        self.lock, self.hits, self.bad = threading.Lock(), [], {}

    def allow(self, addr):
        now = time.time()
        with self.lock:
            self.hits = [t for t in self.hits if now - t < 60]
            bad = [t for t in self.bad.get(addr, []) if now - t < 900]
            self.bad[addr] = bad
            if len(self.hits) >= 30 or len(bad) >= 10: return False
            self.hits.append(now)
            return True

    def failed(self, addr):
        with self.lock: self.bad.setdefault(addr, []).append(time.time())


def make_handler(profile_arg, token, limiter):
    class Handler(BaseHTTPRequestHandler):
        server_version = "axdio-cookies/%d" % VERSION
        sys_version = ""

        def log_message(self, fmt, *args):      # requests only, never what was sent
            sys.stderr.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), fmt % args))

        def send(self, code, body, kind="application/json"):
            data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            addr = self.client_address[0]
            if not limiter.allow(addr): return self.send(429, {"error": "Too many requests. Try again in a minute."})
            path = self.path.split("?", 1)[0]
            if path not in ("/health", "/cookies.txt"): return self.send(404, {"error": "Not found."})
            sent = self.headers.get("Authorization", "")
            if not hmac.compare_digest(sent.encode(), ("Bearer " + token).encode()):
                limiter.failed(addr)
                return self.send(401, {"error": "Wrong token."})
            profile = find_profile(profile_arg)
            if path == "/health": return self.send(200, health(profile))
            if not profile: return self.send(503, {"error": "No Firefox profile with cookies was found."})
            try:
                cookies = read_cookies(profile)
            except Exception as ex:
                return self.send(503, {"error": f"Couldn't read the browser's cookies ({type(ex).__name__})."})
            if not cookies: return self.send(503, {"error": "The browser has no YouTube cookies. Sign in to YouTube in it."})
            self.send(200, netscape(cookies), "text/plain")
    return Handler


def main(argv=None):
    ap = argparse.ArgumentParser(description="Hands Axdio fresh YouTube cookies from a signed-in Firefox.")
    ap.add_argument("--bind", default="127.0.0.1", help="address to listen on (default 127.0.0.1)")
    ap.add_argument("--port", type=int, default=8739)
    ap.add_argument("--profile", help="Firefox profile folder (default: the most recently used one)")
    ap.add_argument("--token-file", default=TOKEN_FILE)
    ap.add_argument("--show-token", action="store_true", help="print the token for Axdio's settings and stop")
    ap.add_argument("--check", action="store_true", help="say whether a signed-in profile is found and stop")
    a = ap.parse_args(argv)
    token = load_token(a.token_file)
    if a.show_token: return print(token)
    if a.check:
        h = health(find_profile(a.profile))
        print(json.dumps({k: v for k, v in h.items() if k != "changed"}))
        return 0 if h.get("signed_in") else 1
    srv = ThreadingHTTPServer((a.bind, a.port), make_handler(a.profile, token, Limiter()))
    print("Axdio cookie server on %s:%d (profile: %s)" % (a.bind, a.port, find_profile(a.profile) or "not found yet"), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    sys.exit(main())
