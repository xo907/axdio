"""End-to-end tests for the Axdio server, run against a throwaway config and music folder.

Run inside the app image (it has Flask, mutagen and ffmpeg):
    docker build -t axdio .
    docker run --rm -v "$PWD":/src -w /src --entrypoint python axdio -m unittest discover -s tests -v
"""
import array, calendar, contextlib, gzip, zipfile, hashlib, io, json, math, os, re, shutil, subprocess, sys, tempfile, threading, time, unittest, unittest.mock, urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="axdio-test-"))
MUSIC, CONFIG = TMP / "music", TMP / "config"
SONGS = [("Test Artist", "First Album", "Opening", 1, 12.0), ("Test Artist", "First Album", "Second Song", 2, 9.5),
         ("Other Artist", "Other Album", "Something Else", 1, 7.25)]

def make_music():
    for artist, album, title, n, secs in SONGS:
        d = MUSIC / artist / album
        d.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=44100:duration={secs}",
                        "-ac", "2", "-metadata", f"title={title}", "-metadata", f"artist={artist}", "-metadata", f"album={album}",
                        "-metadata", f"tracknumber={n}", str(d / f"{n:02d} - {title}.flac")], check=True)

make_music()
os.environ.update(CONFIG_DIR=str(CONFIG), CFG_DIR_MUSIC=str(MUSIC), SECRET_KEY="test-secret-key-for-unit-tests-only")
CONFIG.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT))
import server  # noqa: E402  (imports after the environment is prepared)

server.scan_library()


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.app.config["TESTING"] = True

    def setUp(self):
        self.c = server.app.test_client()

    def settings(self, **values):
        server.cfg_save(values)

    def register(self, name, password="long-password-1", **extra):
        r = self.c.post("/api/auth/register", json={"username": name, "password": password, **extra})
        return r

    def token(self, name, password="long-password-1"):
        r = self.c.post("/api/auth/login", json={"username": name, "password": password})
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()["token"]

    def admin(self):
        self.settings(admin_user="root", admin_password=server.hash_pw("admin-password-1"))
        c = server.app.test_client()
        r = c.post("/admin/login", data={"username": "root", "password": "admin-password-1"})
        self.assertEqual(r.status_code, 302)
        return c

    def rel(self, title):
        return next(k for k, v in server.library_cache_data.items() if v.get("title") == title)


class TestBasics(Base):
    def test_logo_upload(self):
        """A logo upload is recognised by its bytes (the Plugin Store's own picture check once took over that name and
        broke it) and served with its type."""
        png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"\x00\x00\x00\x10" * 2 + b"\x08\x06\x00\x00\x00" + b"\x00" * 40
        a = self.admin()
        r = a.post("/api/admin/v2/upload/logo", data={"file": (io.BytesIO(png), "logo.png")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 200, r.get_json())
        self.addCleanup(lambda: a.post("/api/admin/v2/upload/logo/delete"))
        r = self.c.get("/api/branding/logo")
        self.assertEqual((r.status_code, r.mimetype), (200, "image/png"))
        r.close()
        r = a.post("/api/admin/v2/upload/logo", data={"file": (io.BytesIO(b"GIF89a" + b"\x00" * 40), "logo.gif")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 400)

    def test_home_screen_icon_and_manifest(self):
        """iPhones can't use the SVG placeholder or a small favicon as a Home Screen icon: without an uploaded app icon,
        Axdio's own square PNG is sent in the size asked for, and the manifest lists those sizes. An uploaded app icon
        (or a big PNG favicon) replaces it."""
        def size(r):
            self.assertEqual((r.status_code, r.mimetype), (200, "image/png"))
            self.assertEqual(r.data[:8], b"\x89PNG\r\n\x1a\n")
            return int.from_bytes(r.data[16:20], "big")
        for ask, want in (("180", 180), ("192", 192), ("512", 512), ("", 512), ("100", 180), ("4000", 512), ("x", 512)):
            r = self.c.get("/api/app-icon", query_string={"s": ask} if ask else None)
            self.assertEqual(size(r), want, ask); r.close()
        m = self.c.get("/manifest.json")
        self.assertEqual(m.mimetype, "application/manifest+json")
        m = m.get_json()
        self.assertEqual((m["display"], m["start_url"], m["scope"], m["id"]), ("standalone", "/", "/", "/"))
        self.assertEqual({(i["sizes"], i["purpose"]) for i in m["icons"]}, {("192x192", "any"), ("192x192", "maskable"), ("512x512", "any"), ("512x512", "maskable")})
        for i in m["icons"]:
            r = self.c.get(i["src"]); self.assertEqual(f"{size(r)}x{size(r)}", i["sizes"]); r.close()
        for page in ("/mobile", "/"):
            html = self.c.get(page, headers={"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"}).get_data(as_text=True)
            self.assertIn('rel="apple-touch-icon" sizes="180x180" href="/api/app-icon?s=180"', html)
            self.assertIn('name="apple-mobile-web-app-title"', html)
            # The whole screen, edge to edge (the phone page and the iPad's computer-style page pad the safe areas themselves).
            self.assertRegex(html, r'name="viewport" content="[^"]*viewport-fit=cover')
        # A small favicon doesn't stand in (it would be a blur); a big PNG one does; an uploaded app icon wins.
        def png(w):
            return b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + w.to_bytes(4, "big") * 2 + b"\x08\x06\x00\x00\x00" + b"\x00" * 40
        a = self.admin()
        self.addCleanup(lambda: (a.post("/api/admin/v2/upload/favicon/delete"), a.post("/api/admin/v2/upload/app_icon/delete")))
        a.post("/api/admin/v2/upload/favicon", data={"file": (io.BytesIO(png(32)), "f.png")}, content_type="multipart/form-data")
        r = self.c.get("/api/app-icon?s=180"); self.assertEqual(size(r), 180); r.close()
        a.post("/api/admin/v2/upload/favicon", data={"file": (io.BytesIO(png(256)), "f.png")}, content_type="multipart/form-data")
        r = self.c.get("/api/app-icon?s=180"); self.assertEqual(size(r), 256); r.close()
        r = a.post("/api/admin/v2/upload/app_icon", data={"file": (io.BytesIO(png(1024)), "i.png")}, content_type="multipart/form-data")
        self.assertEqual(r.status_code, 200, r.get_json())
        r = self.c.get("/api/app-icon?s=180"); self.assertEqual(size(r), 1024); r.close()
        m = self.c.get("/manifest.json").get_json()
        self.assertTrue(all(i["src"].startswith("/api/app-icon?v=") and i["sizes"] == "512x512" for i in m["icons"]))

    def test_now_playing_is_a_labelled_dialog(self):
        """Screen readers treat Now Playing (computer full screen, phone player, lyrics, queue) as a labelled dialog that
        hides the page behind it, and both players have the quiet region that says the next song."""
        pages = (("/", "Mozilla/5.0 (X11; Linux x86_64) Chrome/120", ['id="fs" role="dialog" aria-modal="true" aria-label="Now Playing"']),
                 ("/mobile", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
                  [f'id="{k}" role="dialog" aria-modal="true" aria-label="{v}"' for k, v in (("player", "Now Playing"), ("lyrics", "Lyrics"), ("queue", "Queue"))]))
        for page, ua, needles in pages:
            html = self.c.get(page, headers={"User-Agent": ua}).get_data(as_text=True)
            for n in needles:
                self.assertIn(n, html, page)
            self.assertIn('id="np-say" class="sr-only" role="status" aria-live="polite"', html, page)

    def test_health_and_headers(self):
        r = self.c.get("/api/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["version"], server.AXDIO_VERSION)
        self.assertEqual(r.headers["X-Content-Type-Options"], "nosniff")
        self.assertIn("frame-ancestors", r.headers["Content-Security-Policy"])

    def test_scan_found_the_songs(self):
        titles = {v["title"] for v in server.library_cache_data.values()}
        self.assertEqual(titles, {s[2] for s in SONGS})
        e = server.library_cache_data[self.rel("Opening")]
        self.assertAlmostEqual(e["duration"], 12.0, places=1)

    def test_library_is_gzipped(self):
        r = self.c.get("/api/library/cache", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
        data = json.loads(gzip.decompress(r.data))
        self.assertEqual(len(data["library"]), 2)

    def test_library_tracks_carry_genre_date_and_path(self):
        """Browse by genre, decade and folder is worked out in the player from the library index, so every song in it
        must keep its genre tag, its release date and its path in the music folder."""
        rel = self.rel("Opening")
        with server.library_cache_lock:
            old = dict(server.library_cache_data[rel])
            server.library_cache_data[rel].update(genre="Jazz; Soul", date="1967-03-01")
        self.addCleanup(lambda: (server.library_cache_data.__setitem__(rel, old), server.rebuild_in_memory_tree()))
        server.rebuild_in_memory_tree()
        data = self.c.get("/api/library/cache").get_json()
        tracks = {t["rel_path"]: t for a in data["library"] for al in a["albums"] for t in al["tracks"]}
        self.assertEqual(set(tracks), set(server.library_cache_data))
        self.assertEqual((tracks[rel]["genre"], tracks[rel]["date"]), ("Jazz; Soul", "1967-03-01"))
        self.assertIn("/", rel)                     # songs sit in folders (Artist/Album/file), which the folder view shows
        self.assertTrue(all("genre" in t for t in tracks.values()))
        self.assertEqual(server._clean_genre("(17)"), "Rock")

    def test_browse_by_folder_switch(self):
        """Admins can turn browsing by folder off (folder names can say more than the tags); the player hears it from
        the public settings."""
        self.assertTrue(self.c.get("/api/library/cache").get_json()["settings"]["features"]["folders"])
        admin = self.admin()
        self.addCleanup(lambda: self.settings(feature_folders=True))
        r = admin.post("/api/admin/v2/config", json={"values": {"feature_folders": False}})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertFalse(server.cfg()["feature_folders"])
        self.assertFalse(self.c.get("/api/library/cache").get_json()["settings"]["features"]["folders"])

    def test_path_traversal_is_refused(self):
        for bad in ("../config/settings.json", "../../etc/passwd", "Test Artist/../../config/secret_key"):
            self.assertEqual(self.c.get("/api/stream_path", query_string={"path": bad}).status_code, 404, bad)


class TestAccounts(Base):
    def setUp(self):
        super().setUp()
        self.settings(registration="open", require_login=False, min_password_length=8, maintenance_mode=False)

    def test_register_login_sync(self):
        self.assertEqual(self.register("alice").status_code, 200)
        tok = self.token("alice")
        rel = self.rel("Opening")
        h = {"X-Auth-Token": tok}
        self.assertTrue(self.c.post("/api/user/sync", json={"liked_songs": [rel], "playlists": {"Mix": [rel]}}, headers=h).get_json()["success"])
        self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=h)
        d = self.c.get("/api/user/sync", headers=h).get_json()
        self.assertEqual(d["liked_songs"], [rel])
        self.assertEqual(d["history"][0]["count"], 1)
        self.assertEqual(d["skips"], {})
        # Stored in SQLite with hashed tokens only.
        row = json.loads(server.db().execute("SELECT data FROM users WHERE username='alice'").fetchone()[0])
        self.assertTrue(all(len(t) == 64 for t in row["tokens"]))
        self.assertNotIn(tok, json.dumps(row))

    def test_token_in_url_is_ignored(self):
        self.register("bob")
        tok = self.token("bob")
        anon = server.app.test_client()   # no session cookie from the login above
        self.assertFalse(anon.get("/api/user/sync", query_string={"token": tok}).get_json()["authenticated"])

    def test_short_password_and_bad_username(self):
        self.assertEqual(self.register("carol", "short").status_code, 400)
        self.assertEqual(self.register("Bad Name!", "long-password-1").status_code, 400)

    def test_closed_and_invite_only(self):
        self.settings(registration="closed")
        self.assertEqual(self.register("dave").status_code, 403)
        admin = self.admin()
        self.settings(registration="invite")
        self.assertEqual(self.register("dave").status_code, 403)
        code = admin.post("/api/admin/v2/invites", json={"max_uses": 1}).get_json()["invites"][0]["code"]
        self.assertEqual(self.register("dave", invite_code=code).status_code, 200)
        self.assertEqual(self.register("erin", invite_code=code).status_code, 403)   # single use

    def test_private_server(self):
        self.register("frank")
        tok = self.token("frank")
        self.settings(require_login=True)
        anon = server.app.test_client()
        try:
            self.assertEqual(anon.get("/api/library/version").status_code, 401)
            self.assertEqual(anon.get("/api/library/version", headers={"X-Auth-Token": tok}).status_code, 200)
            self.assertEqual(server.app.test_client().get("/api/health").status_code, 200)
        finally:
            self.settings(require_login=False)

    def test_disable_and_sign_out_everywhere(self):
        self.register("gina")
        tok = self.token("gina")
        admin = self.admin()
        admin.post("/api/admin/v2/users/gina/signout")
        self.assertEqual(self.c.get("/api/user/sessions", headers={"X-Auth-Token": tok}).status_code, 401)
        admin.post("/api/admin/v2/users/gina/update", json={"disabled": True})
        self.assertEqual(self.c.post("/api/auth/login", json={"username": "gina", "password": "long-password-1"}).status_code, 403)

    def test_self_service(self):
        self.register("hank")
        tok = self.token("hank")
        h = {"X-Auth-Token": tok}
        self.token("hank")   # a second device
        self.assertEqual(len(self.c.get("/api/user/sessions", headers=h).get_json()["sessions"]), 3)
        self.assertEqual(self.c.post("/api/user/sessions/revoke", json={"others": True}, headers=h).get_json()["removed"], 2)
        export = json.loads(self.c.get("/api/user/export", headers=h).data)
        self.assertNotIn("password", export["account"])
        self.assertEqual(self.c.post("/api/user/delete_account", json={"password": "wrong"}, headers=h).status_code, 400)
        self.assertEqual(self.c.post("/api/user/delete_account", json={"password": "long-password-1"}, headers=h).status_code, 200)
        self.assertNotIn("hank", server.users_data)

    def test_login_lockout(self):
        self.settings(login_max_attempts=3)
        env = {"REMOTE_ADDR": "10.9.9.9"}
        for _ in range(3):
            self.assertEqual(self.c.post("/api/auth/login", json={"username": "x", "password": "y"}, environ_base=env).status_code, 401)
        self.assertEqual(self.c.post("/api/auth/login", json={"username": "x", "password": "y"}, environ_base=env).status_code, 429)
        self.settings(login_max_attempts=10)


class TestAdmin(Base):
    def test_admin_api_needs_login(self):
        self.assertEqual(self.c.get("/api/admin/v2/config").status_code, 401)

    def test_settings_validation_and_saving(self):
        admin = self.admin()
        self.assertEqual(admin.post("/api/admin/v2/config", json={"values": {"accent_color": "red"}}).status_code, 400)
        huge = admin.post("/api/admin/v2/config", data='{"values": {"chat_group_max": 1e999}}', content_type="application/json")
        self.assertEqual(huge.status_code, 400)   # a number too big for the server is a plain "must be a number", not a crash
        r = admin.post("/api/admin/v2/config", json={"values": {"site_title": "Test Server"}})
        self.assertIn("site_title", r.get_json()["changed"])
        raw = json.loads((CONFIG / "settings.json").read_text())
        self.assertNotIn("scan_interval", raw)   # defaults aren't frozen into the file
        self.assertEqual(self.c.get("/api/branding").get_json()["settings"]["site_title"], "Test Server")

    def test_text_on_the_accent_colour_is_readable(self):
        # black once white would be under 3:1; the default green used to get white text (2.3:1)
        for accent, ink in (("#22c55e", "#000"), ("#1ed760", "#000"), ("#14b8a6", "#000"), ("#f97316", "#000"), ("#f5f5f5", "#000"),
                            ("#3b82f6", "#fff"), ("#8b5cf6", "#fff"), ("#f43f5e", "#fff"), ("#1e3a8a", "#fff"), ("red", "#000"), (None, "#000")):
            self.assertEqual(server.on_accent(accent), ink, accent)
        self.settings(accent_color="#3b82f6")
        try:
            page = self.c.get("/admin/login").get_data(as_text=True)
            self.assertIn("--on-accent: #fff", page)
        finally:
            self.settings(accent_color="#22c55e")

    def test_albums_without_art_get_a_cover_of_their_own(self):
        """core.js draws one from the album's name: the same each time, different between albums, a valid small SVG."""
        node = shutil.which("node")
        if not node: self.skipTest("needs node")
        src = (ROOT / "web" / "app" / "core.js").read_text(encoding="utf-8")
        fn = src[src.index("const madeCovers"):]
        fn = fn[:fn.index("\n}\n") + 3]
        keys = ["Disc 1\nAct 1", "Disc 2\nAct 1", "Disc 1\nAct 2", "", "Ünïcødé ★ <&>\n\"Q\""]
        out = json.loads(subprocess.run([node, "-e", fn + "console.log(JSON.stringify(JSON.parse(require('fs').readFileSync(0)).map(k => [madeCover(k), madeCover(k)])))"],
                                        input=json.dumps(keys), capture_output=True, text=True, timeout=60).stdout)
        import xml.etree.ElementTree as ET
        for a, b in out:
            self.assertEqual(a, b)
            self.assertTrue(a.startswith("data:image/svg+xml,"))
            svg = urllib.parse.unquote(a.split(",", 1)[1])
            self.assertLess(len(svg), 2500)
            self.assertTrue(ET.fromstring(svg).tag.endswith("svg"))
        self.assertEqual(len({a for a, _ in out}), len(keys))

    def test_maintenance_mode(self):
        admin = self.admin()
        self.settings(maintenance_mode=True)
        try:
            self.assertEqual(self.c.get("/api/library/version").status_code, 503)
            self.assertEqual(admin.get("/api/library/version").status_code, 200)
        finally:
            self.settings(maintenance_mode=False)

    def test_backups(self):
        admin = self.admin()
        names = [b["name"] for b in admin.post("/api/admin/v2/backups").get_json()["backups"]]
        self.assertTrue(names)
        with gzip.open(CONFIG / "backups" / names[0], "rt") as f:
            self.assertEqual(json.load(f)["format"], "axdio-backup")
        self.assertEqual(admin.get("/api/admin/v2/backups/..%2Fsettings.json").status_code, 404)


class TestSecurityExtras(Base):
    def test_admin_two_factor(self):
        admin = self.admin()
        secret = admin.post("/api/admin/v2/2fa", json={"action": "start"}).get_json()["secret"]
        now = int(time.time() // 30)
        self.assertEqual(admin.post("/api/admin/v2/2fa", json={"action": "confirm", "code": "000000"}).status_code, 400)
        self.assertTrue(admin.post("/api/admin/v2/2fa", json={"action": "confirm", "code": server.totp_code(secret, now)}).get_json()["enabled"])
        c = server.app.test_client()
        r = c.post("/admin/login", data={"username": "root", "password": "admin-password-1"})
        self.assertEqual(r.status_code, 200)
        self.assertIn(b'name="code"', r.data)                       # asks for the code, not signed in yet
        self.assertEqual(c.get("/api/admin/v2/me").status_code, 401)
        self.assertEqual(c.post("/admin/login", data={"code": server.totp_code(secret, now)}).status_code, 200)   # already used
        self.assertEqual(c.post("/admin/login", data={"code": server.totp_code(secret, now + 1)}).status_code, 302)
        self.assertEqual(c.get("/api/admin/v2/me").status_code, 200)
        c.post("/api/admin/v2/2fa", json={"action": "disable", "code": server.totp_code(secret, now - 1)})   # older than last use
        self.assertTrue(c.get("/api/admin/v2/2fa").get_json()["enabled"])
        server.set_admin_totp("root", "builtin", None)

    def test_metrics(self):
        self.assertEqual(self.c.get("/metrics").status_code, 404)   # off without a token
        self.settings(metrics_token="abc123")
        self.assertEqual(self.c.get("/metrics", headers={"Authorization": "Bearer nope"}).status_code, 404)
        r = self.c.get("/metrics", headers={"Authorization": "Bearer abc123"})
        self.assertIn(b"axdio_library_tracks 3", r.data)
        self.settings(metrics_token="")


    def test_odd_bodies_are_not_server_errors(self):
        # A body that is a list, a string or a number, or fields of the wrong type, get an answer, never a 500.
        self.register("oddbody")
        tok = self.token("oddbody")
        paths = ["/api/auth/register", "/api/auth/login", "/api/auth/exchange", "/api/auth/device/poll", "/api/user/sync",
                 "/api/user/profile", "/api/user/profiles", "/api/user/record_play", "/api/user/record_skip",
                 "/api/player/now_playing", "/api/devices/heartbeat", "/api/devices/command", "/api/party/guest",
                 "/api/jukebox/zz/add", "/api/jukebox/zz/vote", "/api/user/sessions/revoke"]
        wrong = json.dumps({"rel_path": [1], "src": 5, "title": {}, "status": [], "username": 5, "password": [], "display_name": 5})
        for p in paths:
            typed = p in ("/api/auth/register", "/api/auth/login", "/api/user/record_play", "/api/player/now_playing")
            for body in ("[]", '"str"', "5", "{bad") + ((wrong,) if typed else ()):
                for h in ({"X-Auth-Token": tok}, {}):
                    r = self.c.post(p, data=body, headers=dict(h, **{"Content-Type": "application/json"}))
                    self.assertLess(r.status_code, 500, (p, body))
        server._login_fails.clear()   # the bad logins above would lock this address for the tests after


class TestStreaming(Base):
    def test_original_with_range(self):
        r = self.c.get("/api/stream_path", query_string={"path": self.rel("Opening")}, headers={"Range": "bytes=0-99"})
        self.assertEqual(r.status_code, 206)
        self.assertEqual(len(r.data), 100)

    def test_ranges_past_the_end_and_suffix_ranges(self):
        rel = self.rel("Opening")
        whole = self.c.get("/api/stream_path", query_string={"path": rel}).data
        size = len(whole)
        get = lambda rng: self.c.get("/api/stream_path", query_string={"path": rel}, headers={"Range": rng})
        r = get("bytes=10-99999999")                 # an end past the file is cut to it
        self.assertEqual((r.status_code, r.headers["Content-Range"]), (206, f"bytes 10-{size - 1}/{size}"))
        self.assertEqual((r.data, int(r.headers["Content-Length"])), (whole[10:], size - 10))
        r = get("bytes=-50")                         # the last 50 bytes
        self.assertEqual((r.status_code, r.data, r.headers["Content-Range"]), (206, whole[-50:], f"bytes {size - 50}-{size - 1}/{size}"))
        r = get(f"bytes=-{size + 100}")              # more than the file: all of it
        self.assertEqual(r.data, whole)
        for rng in (f"bytes={size}-", f"bytes={size + 5}-{size + 9}", "bytes=20-10"):
            r = get(rng)
            self.assertEqual((r.status_code, r.headers["Content-Range"]), (416, f"bytes */{size}"), rng)

    def test_data_saver_size_is_exact(self):
        rel = self.rel("Second Song")
        r = self.c.get("/api/stream_path", query_string={"path": rel, "q": "low"})
        self.assertEqual(r.mimetype, "audio/mpeg")
        body = r.data
        self.assertEqual(len(body), int(r.headers["Content-Length"]))
        samples = round(9.5 * 48000)
        self.assertEqual(len(body), (samples // 1152 + 2) * 3 * 128)
        time.sleep(0.5)
        cached = self.c.get("/api/stream_path", query_string={"path": rel, "q": "low"}, headers={"Range": "bytes=0-"})
        self.assertEqual(cached.data, body)
        cached.close()


    def test_start_cache(self):
        """The first part of a song kept on the server's own disk: the stream begins from it, and the rest comes from
        the music folder; a changed file isn't served from it."""
        rel = self.rel("Opening")
        whole = (MUSIC / rel).read_bytes()
        old = server.START_BYTES
        server.START_BYTES = 1000                        # a small copy, so the rest comes from the file
        try:
            for _ in range(100):                          # songs earlier tests played are kept in the background: let them be
                with server._start_lock: busy = bool(server._start_waiting)
                if not busy: break
                time.sleep(0.05)
            server._start_forget(rel)
            self.assertIsNone(server.start_cache_get(rel))
            self.assertEqual(self.c.post("/api/library/warm", json={"rels": [rel, "../etc/passwd", 5]}).status_code, 200)
            for _ in range(50):
                if server.start_cache_get(rel): break
                time.sleep(0.1)
            m = server.start_cache_get(rel)
            self.assertEqual((m["len"], m["size"]), (1000, len(whole)))
            with server.app.test_request_context(headers={"Range": "bytes=0-"}):
                self.assertIsNotNone(server.start_cache_stream(rel, None))     # it's the copy that answers
            r = self.c.get("/api/stream_path", query_string={"path": rel}, headers={"Range": "bytes=0-"})
            self.assertEqual((r.status_code, r.data), (206, whole))
            r = self.c.get("/api/stream_path", query_string={"path": rel}, headers={"Range": "bytes=500-1499"})
            self.assertEqual((r.data, r.headers["Content-Range"]), (whole[500:1500], f"bytes 500-1499/{len(whole)}"))
            # The library says the file changed: the copy isn't used.
            with server.library_cache_lock: server.library_cache_data[rel]["mtime"] += 1
            try: self.assertIsNone(server.start_cache_get(rel))
            finally:
                with server.library_cache_lock: server.library_cache_data[rel]["mtime"] -= 1
            r = self.c.get("/api/stream_path", query_string={"path": rel}, headers={"Range": "bytes=0-"})
            self.assertEqual(r.data, whole)
            r.close()
        finally:
            server.START_BYTES = old
            server._start_forget(rel)


class TestLikedOrder(Base):
    def setUp(self):
        super().setUp()
        self.settings(registration="open", require_login=False, min_password_length=8, maintenance_mode=False)
        if "likes" not in server.users_data: self.register("likes")
        self.h = {"X-Auth-Token": self.token("likes")}
        with server.users_lock:
            u = server.users_data["likes"]; u["liked_songs"] = []; u.pop("liked_at", None)
            (u.get("preferences") or {}).pop("external_likes", None)

    def sync(self, liked, at=None):
        body = {"liked_songs": liked}
        if at is not None: body["liked_at"] = at
        self.c.post("/api/user/sync", json=body, headers=self.h)
        return self.c.get("/api/user/sync", headers=self.h).get_json()

    def test_newest_like_last_whatever_order_a_client_sends(self):
        a, b, c = "x/a.flac", "x/b.flac", "x/c.flac"
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_000): self.sync([a])
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_100): self.sync([a, b])
        # A device sends its list in another order: the server keeps like order, and new likes go last.
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_200): d = self.sync([c, b, a])
        self.assertEqual(d["liked_songs"], [a, b, c])
        self.assertEqual(d["liked_at"], {a: 1_800_000_000, b: 1_800_000_100, c: 1_800_000_200})
        # Unliked and liked again: newest.
        self.sync([b, c])
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_300): d = self.sync([a, b, c])
        self.assertEqual(d["liked_songs"], [b, c, a])

    def test_client_time_and_old_likes_without_times(self):
        with server.users_lock: server.users_data["likes"]["liked_songs"] = ["old/1.flac", "old/2.flac"]
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_500):
            # An External song liked earlier on a phone arrived in the library: its like time comes along;
            # a time from the future is not believed.
            d = self.sync(["old/2.flac", "new/b.flac", "new/a.flac", "old/1.flac"],
                          {"new/a.flac": 1_800_000_050, "new/b.flac": 9_999_999_999, "old/1.flac": 5})
        self.assertEqual(d["liked_songs"], ["old/1.flac", "old/2.flac", "new/a.flac", "new/b.flac"])
        self.assertNotIn("old/1.flac", d["liked_at"])

    def test_moved_song_keeps_like_time(self):
        with unittest.mock.patch.object(server.time, "time", return_value=1_800_000_000): self.sync(["x/a.flac"])
        server.remap_song_paths({"x/a.flac": "y/a.flac"})
        d = self.c.get("/api/user/sync", headers=self.h).get_json()
        self.assertEqual((d["liked_songs"], d["liked_at"]), (["y/a.flac"], {"y/a.flac": 1_800_000_000}))

    def liked(self):
        return self.c.get("/api/user/sync", headers=self.h).get_json()["liked_songs"]

    def test_likes_sent_as_changes(self):
        """The player sends what was liked and unliked, so a device that's behind can't take other likes away."""
        have = [f"x/{i}.flac" for i in range(100)]
        self.sync(have)
        post = lambda **b: self.c.post("/api/user/sync", json=b, headers=self.h)
        self.assertTrue(post(likes={"add": {"x/new.flac": 1_700_000_000}, "remove": ["x/3.flac"]}).get_json()["success"])
        self.assertEqual(set(self.liked()), set(have) - {"x/3.flac"} | {"x/new.flac"})
        self.assertEqual(server.users_data["likes"]["liked_at"]["x/new.flac"], 1_700_000_000)
        post(playlists={"P": ["x/1.flac"]})
        self.assertEqual(len(self.liked()), 100)
        song = lambda t: {"src": "s", "id": t, "path": f"@s:{t}", "title": t, "artists": ["Nobody Known"]}
        post(external_likes={"add": {"@s:a": song("a"), "@s:b": song("b")}})
        post(external_likes={"add": {"@s:c": song("c")}, "remove": ["@s:a"]})
        self.assertEqual(set(server.users_data["likes"]["preferences"]["external_likes"]), {"@s:b", "@s:c"})

    def test_an_old_whole_list_never_loses_likes(self):
        """Older players and the Android app send their whole list, which may be an old one."""
        have = [f"x/{i}.flac" for i in range(100)]
        self.sync(have)
        # A device that hasn't read the account: its short list only adds.
        phone = {"X-Auth-Token": self.token("likes")}
        self.c.post("/api/user/sync", json={"liked_songs": ["x/new.flac"]}, headers=phone)
        self.assertEqual(len(self.liked()), 101)
        # One that read it, and then sends a short list anyway.
        self.c.get("/api/user/sync", headers=phone)
        self.c.post("/api/user/sync", json={"liked_songs": have[:11]}, headers=phone)
        self.assertEqual(len(self.liked()), 101)
        # A like from another device since it last read them stays; the song it unliked goes.
        self.c.post("/api/user/sync", json={"likes": {"add": {"x/other.flac": time.time()}}}, headers=self.h)
        self.c.post("/api/user/sync", json={"liked_songs": have[1:] + ["x/new.flac"]}, headers=phone)
        self.assertEqual(set(self.liked()), set(have[1:]) | {"x/new.flac", "x/other.flac"})

    def test_an_old_list_of_external_likes_never_loses_them(self):
        song = lambda t, a="Nobody Known": {"src": "s", "id": t, "path": f"@s:{t}", "title": t, "artists": [a], "at": 1_700_000_000}
        likes = {f"@s:{i}": song(str(i)) for i in range(20)}
        likes["@s:in"] = song("Opening", "Test Artist")                 # it's in the library by now
        save = lambda x: self.c.post("/api/user/profile", json={"preferences": {"external_likes": x}}, headers=self.h)
        kept = lambda: set(server.users_data["likes"]["preferences"]["external_likes"])
        with server.users_lock: server.users_data["likes"].setdefault("preferences", {})["external_likes"] = dict(likes)
        save({"@s:0": likes["@s:0"]})
        self.assertEqual(kept(), set(likes) - {"@s:in"})                # moved to Liked Songs by the player; the rest stays
        self.c.get("/api/user/sync", headers=self.h)
        save({k: v for k, v in likes.items() if k not in ("@s:in", "@s:5")})
        self.assertEqual(kept(), set(likes) - {"@s:in", "@s:5"})        # one unliked by a device that knew them all

class TestPlaylistChanges(Base):
    """A device that's behind never undoes what another one did to the playlists."""
    def setUp(self):
        super().setUp()
        self.settings(registration="open", require_login=False, min_password_length=8, maintenance_mode=False)
        if "plsync" not in server.users_data: self.register("plsync")
        self.h, self.phone = ({"X-Auth-Token": self.token("plsync")} for _ in range(2))
        with server.users_lock:
            u = server.users_data["plsync"]; u["playlists"] = {"P": ["a", "b", "c"], "Q": ["x"]}; u["preferences"] = {}

    def post(self, h, **body): return self.c.post("/api/user/sync", json=body, headers=h).get_json()
    def change(self, *changes): return self.post(self.h, playlist_changes=list(changes))["playlists"]
    def read(self, h): return self.c.get("/api/user/sync", headers=h).get_json()["playlists"]

    def test_changes_are_merged(self):
        P = lambda base, now, **k: {"name": "P", "base": base, "now": now, **k}
        self.assertEqual(self.change(P(["a", "b"], ["a", "b", "n"])), {"P": ["a", "b", "c", "n"], "Q": ["x"]})   # behind: c stays
        self.assertEqual(self.change(P(["a", "b"], ["a", "b", "n"]))["P"], ["a", "b", "c", "n"])                 # sent twice
        self.assertEqual(self.change(P(["a", "b"], ["b"]))["P"], ["b", "c", "n"])
        self.assertEqual(self.change(P(["b", "n"], ["n", "b"]))["P"], ["c", "n", "b"])                           # moved; c stays before n
        self.assertEqual(self.change(P(["c", "n", "b"], ["c", "n"]))["P"], ["c", "n"])                           # up to date: exactly this
        # A new playlist with a name that's there already: both devices' songs. One deleted elsewhere: back only with new songs.
        self.assertEqual(self.change(P(None, ["z"]))["P"], ["c", "n", "z"])
        gone = {"name": "G", "base": ["a", "b"], "now": ["a"]}
        self.assertNotIn("G", self.change(gone))
        self.assertEqual(self.change({**gone, "now": ["a", "b", "c"]})["G"], ["a", "b", "c"])
        self.assertEqual(self.change({"name": "G", "base": ["a"], "now": None}, None, {"name": 5}, {"name": " ", "now": []}),
                         {"P": ["c", "n", "z"], "Q": ["x"]})

    def test_rename(self):
        with server.users_lock:
            server.users_data["plsync"]["preferences"] = {"pl_covers": {"playlist:P": "/api/playlist-cover/" + "a" * 20 + ".jpg"},
                                                          "pl_folders": [{"id": "f", "name": "F", "items": ["playlist:P"]}]}
        ren = {"name": "R", "from": "P", "base": ["a"], "now": ["a"]}
        self.assertEqual(self.change(ren), {"R": ["a", "b", "c"], "Q": ["x"]})              # songs added elsewhere come along
        self.assertEqual(self.change(ren, {"name": "P", "base": None, "now": ["new"]}), {"R": ["a", "b", "c"], "Q": ["x"], "P": ["new"]})
        prefs = server.users_data["plsync"]["preferences"]
        self.assertEqual(list(prefs["pl_covers"]), ["playlist:R"])
        self.assertEqual(prefs["pl_folders"][0]["items"], ["playlist:R"])

    def test_an_old_whole_set_never_loses_playlists(self):
        """Older players and the Android app send all their playlists, which may be old ones."""
        self.post(self.phone, playlists={"New": ["n"], "P": ["a", "z"]})                   # never read the account: only adds
        self.assertEqual(self.read(self.h), {"P": ["a", "b", "c", "z"], "Q": ["x"], "New": ["n"]})
        have = self.read(self.phone)
        self.change({"name": "P", "base": have["P"], "now": have["P"] + ["other"]}, {"name": "Made", "base": None, "now": ["m"]})
        # What it did itself counts; what the other device did meanwhile stays.
        self.post(self.phone, playlists={"P": ["b", "a", "z", "mine"], "Renamed": ["n"]})
        self.assertEqual(self.read(self.h), {"P": ["b", "a", "z", "mine", "other"], "Renamed": ["n"], "Made": ["m"]})

    def test_an_old_whole_set_leaving_out_a_lot(self):
        songs = [f"s{i}" for i in range(50)]
        with server.users_lock: server.users_data["plsync"]["playlists"] = {n: songs for n in "ABCD"}
        self.read(self.phone)
        self.post(self.phone, playlists={})
        self.read(self.phone)
        self.post(self.phone, playlists={**{n: songs for n in "BCD"}, "A": songs[:3]})
        self.assertEqual(self.read(self.h), {n: songs for n in "ABCD"})

class TestLibraryAnswer(Base):
    """/api/library/cache, compressed as browsers ask for it."""
    def setUp(self):
        super().setUp()
        # Music nobody owns is nobody's here; test_owners, which CI runs first in the same process, leaves it everyone's.
        self.addCleanup(server.cfg_save, {"library_unowned_shared": server.cfg().get("library_unowned_shared", False)})
        self.settings(registration="open", require_login=False, min_password_length=8, library_per_listener=True, library_unowned_shared=False)
        for u in ("gzone", "gztwo"):
            if u not in server.users_data: self.register(u)
        self.one, self.two = ({"X-Auth-Token": self.token(u), "Accept-Encoding": "gzip"} for u in ("gzone", "gztwo"))
        # A source that can Get songs, as with the Downloader: music nobody has is nobody's.
        server.LIBRARY_SOURCES["gz-src"] = {"id": "gz-src", "name": "Src", "get": lambda *a: None}
        self.addCleanup(server.LIBRARY_SOURCES.pop, "gz-src", None)
        self.addCleanup(server.library_unclaim, [self.rel(t) for t in ("Opening", "Second Song", "Something Else")])

    def songs(self, h):
        r = self.c.get("/api/library/cache", headers=h)
        self.assertEqual(r.headers.get("Content-Encoding"), "gzip")
        d = json.loads(gzip.decompress(r.data))
        return d["viewer"], {t["rel_path"] for a in d["library"] for al in a["albums"] for t in al["tracks"]}

    def test_each_listener_gets_their_own_and_it_is_never_old(self):
        """One compressed copy was kept for everybody until a scan changed something: listeners got each other's library,
        or their own from before songs joined it, and Liked Songs showed only a few songs."""
        a, b, c = (self.rel(t) for t in ("Opening", "Second Song", "Something Else"))
        self.c.post("/api/user/sync", json={"likes": {"add": {a: time.time()}}}, headers=self.one)
        self.assertEqual(self.songs(self.one), ("gzone", {a}))
        self.assertEqual(self.songs(self.two), ("gztwo", set()))
        self.c.post("/api/user/sync", json={"likes": {"add": {b: time.time(), c: time.time()}}}, headers=self.one)
        self.assertEqual(self.songs(self.one), ("gzone", {a, b, c}))
        self.assertEqual(self.songs({"X-Auth-Token": "", "Accept-Encoding": "gzip"}), ("", set()))
        with unittest.mock.patch.object(server.gzip, "compress", side_effect=AssertionError("compressed again")):
            r = self.c.get("/api/library/cache", headers=self.one)
        self.assertEqual(r.headers.get("Content-Encoding"), "gzip")          # the same library again: the kept copy

    def test_liked_songs_are_in_the_library_when_it_is_read(self):
        """The player reads its library before its likes, so liked songs join it then, not only with the likes."""
        a = self.rel("Opening")
        with server.users_lock: server.users_data["gztwo"]["liked_songs"] = [a]
        self.addCleanup(server.users_data["gztwo"].update, liked_songs=[])
        self.assertEqual(self.c.get("/api/library/version", headers=self.two).get_json()["count"], 1)
        self.assertEqual(self.songs(self.two), ("gztwo", {a}))

    def test_a_folder_that_cannot_be_read_keeps_its_songs(self):
        a, walk = self.rel("Opening"), os.walk
        def broken(top, onerror=None, **k):
            for root, dirs, files in walk(top, **k):
                if "Test Artist" in dirs:
                    dirs.remove("Test Artist")
                    if onerror: onerror(PermissionError(13, "no", os.path.join(root, "Test Artist")))
                yield root, dirs, files
        with unittest.mock.patch.object(server.os, "walk", broken): server.scan_library()
        self.assertIn(a, server.library_cache_data)
        self.assertEqual(server.SCAN["removed"], 0)

class TestSubsonic(Base):
    def setUp(self):
        super().setUp()
        if "sub" not in server.users_data: self.register("sub")
        self.tok = self.token("sub")
        self.pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers={"X-Auth-Token": self.tok}).get_json()["password"]

    def call(self, method, **params):
        salt = "s4lt"
        q = {"u": "sub", "t": hashlib.md5((self.pw + salt).encode()).hexdigest(), "s": salt, "v": "1.16.1", "c": "test", "f": "json", **params}
        return self.c.get(f"/rest/{method}", query_string=q)

    def test_ping_and_errors(self):
        self.assertEqual(self.call("ping.view").get_json()["subsonic-response"]["status"], "ok")
        bad = self.c.get("/rest/ping", query_string={"u": "sub", "p": "nope", "f": "json"}).get_json()["subsonic-response"]
        self.assertEqual(bad["error"]["code"], 40)

    def test_browse_search_star_stream(self):
        r = self.call("search3", query="", songCount=50).get_json()["subsonic-response"]["searchResult3"]
        self.assertEqual(len(r["song"]), 3)
        song = next(s for s in r["song"] if s["title"] == "Opening")
        self.call("star", id=song["id"])
        liked = self.c.get("/api/user/sync", headers={"X-Auth-Token": self.tok}).get_json()["liked_songs"]
        self.assertIn(song["path"], liked)
        other = next(s for s in r["song"] if s["title"] != "Opening")
        with unittest.mock.patch.object(server.time, "time", return_value=time.time() + 5): self.call("star", id=other["id"])
        starred = self.call("getStarred2").get_json()["subsonic-response"]["starred2"]["song"]
        self.assertEqual([s["id"] for s in starred[:2]], [other["id"], song["id"]])   # newest like first
        self.assertGreater(starred[0]["starred"], starred[1]["starred"])
        self.call("unstar", id=other["id"])
        album = self.call("getAlbum", id=song["albumId"]).get_json()["subsonic-response"]["album"]
        self.assertEqual(album["songCount"], 2)
        s = self.call("stream", id=song["id"])
        self.assertEqual(s.status_code, 200)
        self.assertTrue(s.data.startswith(b"fLaC"))
        s.close()

    def test_hidden_songs_left_out(self):
        h = {"X-Auth-Token": self.tok}
        songs = self.call("search3", query="", songCount=50).get_json()["subsonic-response"]["searchResult3"]["song"]
        hid = next(s for s in songs if s["title"] == "Opening")
        r = self.c.post("/api/user/profile", json={"preferences": {"hidden": [hid["path"], hid["path"], 5, "", "x" * 2000]}}, headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.get("/api/user/sync", headers=h).get_json()["preferences"]["hidden"], [hid["path"]])
        for _ in range(3):
            rnd = self.call("getRandomSongs", size=50).get_json()["subsonic-response"]["randomSongs"]["song"]
            self.assertEqual(len(rnd), len(songs) - 1)
            self.assertNotIn(hid["id"], [s["id"] for s in rnd])
            other = next(s for s in songs if s["id"] != hid["id"])
            sim = self.call("getSimilarSongs2", id=other["id"]).get_json()["subsonic-response"]["similarSongs2"]["song"]
            self.assertNotIn(hid["id"], [s["id"] for s in sim])
        d = self.c.get("/api/discover?n=30", headers=h)
        if d.status_code == 200: self.assertNotIn(hid["path"], json.dumps(d.get_json()))
        self.c.post("/api/user/profile", json={"preferences": {"hidden": "nope"}}, headers=h)
        self.assertEqual(server.users_data["sub"]["preferences"]["hidden"], [])
        self.assertEqual(len(self.call("getRandomSongs", size=50).get_json()["subsonic-response"]["randomSongs"]["song"]), len(songs))

    def test_set_rating(self):
        h = {"X-Auth-Token": self.tok}
        songs = self.call("search3", query="", songCount=50).get_json()["subsonic-response"]["searchResult3"]["song"]
        a, b = songs[0], songs[1]
        self.assertNotIn("userRating", a)
        self.assertEqual(self.call("setRating", id=a["id"], rating=4).get_json()["subsonic-response"]["status"], "ok")
        self.call("setRating", id=b["id"], rating=2)
        got = self.call("getSong", id=a["id"]).get_json()["subsonic-response"]["song"]
        self.assertEqual(got["userRating"], 4)
        # The players see it too (and are told the settings changed).
        self.assertEqual(self.c.get("/api/user/sync", headers=h).get_json()["preferences"]["ratings"], {a["path"]: 4, b["path"]: 2})
        self.call("setRating", id=b["id"], rating=0)
        self.assertNotIn("userRating", self.call("getSong", id=b["id"]).get_json()["subsonic-response"]["song"])
        bad = self.call("setRating", id=a["id"], rating=6).get_json()["subsonic-response"]
        self.assertEqual(bad["status"], "failed")
        self.assertEqual(self.call("setRating", id=a["id"]).get_json()["subsonic-response"]["error"]["code"], 10)
        self.assertEqual(self.call("setRating", id="nope", rating=3).get_json()["subsonic-response"]["status"], "ok")   # albums, artists: no rating here
        self.assertEqual(server.users_data["sub"]["preferences"]["ratings"], {a["path"]: 4})

    def test_xml(self):
        import xml.etree.ElementTree as ET
        q = {"u": "sub", "p": self.pw, "v": "1.16.1", "c": "test"}
        root = ET.fromstring(self.c.get("/rest/getArtists", query_string=q).data)
        self.assertEqual(root.get("status"), "ok")


def image_bytes(codec="png", size="640x480"):
    return subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size={size}", "-frames:v", "1",
                           "-f", "image2pipe", "-vcodec", codec, "-"], capture_output=True, check=True).stdout

def jpeg_size(data):
    """(width, height) from a JPEG's SOF marker."""
    i = 2
    while i < len(data):
        marker, length = data[i + 1], int.from_bytes(data[i + 2:i + 4], "big")
        if marker in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
        i += 2 + length
    return None


class TestSharing(Base):
    def test_ids_match_the_web_apps(self):
        # The same inputs give these ids in web/app/core.js shareId().
        self.assertEqual(server.share_id("r", "deadmau5"), "20CvRJNXP7x")
        self.assertEqual(server.share_id("a", "*\x01ビートルズ — ça ☕"), "7XFXdOTPv5e")

    def test_pages(self):
        rel = self.rel("Opening")
        sid = server.share_id("t", rel)
        html = self.c.get(f"/track/{sid}").get_data(as_text=True)
        self.assertIn('<meta property="og:title" content="Opening">', html)
        self.assertIn("Test Artist", html)
        self.assertIn("/api/stream_path?path=", html)
        album = self.c.get("/album/" + server.share_id("a", "test artist\x01first album"))
        self.assertEqual(album.status_code, 200)
        self.assertIn("Second Song", album.get_data(as_text=True))
        self.assertEqual(self.c.get("/artist/" + server.share_id("r", "other artist")).status_code, 200)
        self.assertEqual(self.c.get("/track/AAAAAAAAAAA").status_code, 404)
        # Without art: a note for songs and albums, a person for artists.
        self.assertEqual(self.c.get(f"/track/{sid}/cover.jpg").data, server.DEFAULT_SVG_NOTE)
        self.assertEqual(self.c.get("/album/" + server.share_id("a", "test artist\x01first album") + "/cover.jpg").data, server.DEFAULT_SVG_NOTE)
        self.assertEqual(self.c.get("/artist/" + server.share_id("r", "other artist") + "/cover.jpg").data, server.DEFAULT_SVG_COVER)
        r = self.c.get(f"/track/{sid}/open")
        self.assertEqual(r.status_code, 302)
        self.assertIn("play=", r.headers["Location"])

    def test_preview_image_without_art(self):
        # Link previews still get a picture: a tile in the site's colour with a note (a person for artists).
        sid = server.share_id("t", self.rel("Opening"))
        self.assertIn(f'property="og:image" content="http://localhost/track/{sid}/card.jpg?v=', self.c.get(f"/track/{sid}").get_data(as_text=True))
        for url in (f"/track/{sid}/card.jpg", "/artist/" + server.share_id("r", "other artist") + "/card.jpg"):
            r = self.c.get(url)
            self.assertEqual(r.status_code, 200)
            self.assertEqual(jpeg_size(r.data), (1200, 630))
            r.close()
        self.assertTrue(list(server.CARDS_DIR.glob("blank-note-*.png")) and list(server.CARDS_DIR.glob("blank-person-*.png")))

    def test_preview_image(self):
        rel = self.rel("Second Song")
        cover = server.COVERS_CACHE_DIR / (hashlib.md5(rel.encode()).hexdigest() + ".jpg")
        cover.write_bytes(image_bytes("mjpeg", "300x300"))
        server.library_cache_data[rel]["has_cover"] = True   # as the scanner marks songs with embedded art
        server.rebuild_in_memory_tree()
        try:
            sid = server.share_id("t", rel)
            html = self.c.get(f"/track/{sid}").get_data(as_text=True)
            self.assertIn('property="og:image"', html)
            self.assertIn('name="theme-color" content="#', html)
            r = self.c.get(f"/track/{sid}/card.jpg")
            self.assertEqual(r.status_code, 200)
            self.assertEqual(jpeg_size(r.data), (1200, 630))
            r.close()
        finally:
            cover.unlink(missing_ok=True)
            server.library_cache_data[rel]["has_cover"] = False
            server.rebuild_in_memory_tree()

    def test_private_server(self):
        rel = self.rel("Opening")
        sid = server.share_id("t", rel)
        self.settings(require_login=True)
        anon = server.app.test_client()
        try:
            html = anon.get(f"/track/{sid}").get_data(as_text=True)
            self.assertIn("og:title", html)
            self.assertNotIn("stream_path", html)
            self.assertNotIn(Path(rel).name, html)
            self.assertIn("/?next=", anon.get(f"/track/{sid}/open").headers["Location"])
            self.settings(share_previews=False)
            self.assertEqual(anon.get(f"/track/{sid}").status_code, 302)
            self.assertEqual(anon.get(f"/track/{sid}/cover.jpg").status_code, 404)
        finally:
            self.settings(require_login=False, share_previews=True)

    def test_sharing_off(self):
        sid = server.share_id("t", self.rel("Opening"))
        self.settings(feature_sharing=False)
        try: self.assertEqual(self.c.get(f"/track/{sid}").status_code, 404)
        finally: self.settings(feature_sharing=True)


class TestAvatars(Base):
    def test_upload_replace_and_remove(self):
        self.register("ivy")
        h = {"X-Auth-Token": self.token("ivy")}
        r = self.c.post("/api/user/avatar", data=image_bytes(), headers={**h, "Content-Type": "image/png"})
        self.assertEqual(r.status_code, 200, r.get_json())
        url = r.get_json()["avatar"]
        self.assertRegex(url, r"^/api/avatar/[0-9a-f]{20}\.jpg$")
        img = self.c.get(url)
        self.assertEqual(jpeg_size(img.data), (512, 512))
        img.close()
        self.assertEqual(self.c.get("/api/user/sync", headers=h).get_json()["avatar"], url)
        self.assertEqual(self.c.post("/api/user/avatar", data=b"<svg></svg>", headers=h).status_code, 400)
        url2 = self.c.post("/api/user/avatar", data=image_bytes("mjpeg"), headers=h).get_json()["avatar"]
        self.assertEqual(self.c.get(url).status_code, 404)   # the old photo is deleted
        self.assertEqual(self.c.post("/api/user/profile", json={"avatar": "javascript:alert(1)"}, headers=h).status_code, 400)
        self.admin().post("/api/admin/v2/users/ivy/remove_avatar")
        self.assertEqual(self.c.get(url2).status_code, 404)
        self.assertEqual(server.users_data["ivy"]["avatar"], "")

    def test_playlist_folders_kept_tidy(self):
        self.register("fay")
        h = {"X-Auth-Token": self.token("fay")}
        raw = [{"id": "f1", "name": "  Road  ", "items": ["playlist:Drive", "cpl:abc", "playlist:Drive", "bogus", 5], "created": 1700000000},
               {"id": "f2", "name": "Work", "items": ["playlist:Drive", "spl:s1"]},          # Drive is in f1 already
               {"id": "f1", "name": "Same id"}, {"id": "", "name": "No id"}, {"id": "f3", "name": " "}, "junk"]
        r = self.c.post("/api/user/profile", json={"preferences": {"pl_folders": raw, "theme_accent": "#123456"}}, headers=h)
        self.assertEqual(r.status_code, 200)
        got = self.c.get("/api/user/sync", headers=h).get_json()["preferences"]
        self.assertEqual(got["pl_folders"], [{"id": "f1", "name": "Road", "items": ["playlist:Drive", "cpl:abc"], "created": 1700000000},
                                             {"id": "f2", "name": "Work", "items": ["spl:s1"], "created": 0}])
        self.assertEqual(got["theme_accent"], "#123456")
        many = [{"id": "x%d" % i, "name": "F%d" % i, "items": []} for i in range(server.PL_FOLDERS_MAX + 5)]
        self.c.post("/api/user/profile", json={"preferences": {"pl_folders": many}}, headers=h)
        self.assertEqual(len(server.users_data["fay"]["preferences"]["pl_folders"]), server.PL_FOLDERS_MAX)
        self.c.post("/api/user/profile", json={"preferences": {"pl_folders": "nope"}}, headers=h)
        self.assertEqual(server.users_data["fay"]["preferences"]["pl_folders"], [])

    def test_turned_off(self):
        self.register("jay")
        h = {"X-Auth-Token": self.token("jay")}
        self.settings(feature_avatars=False)
        try: self.assertEqual(self.c.post("/api/user/avatar", data=image_bytes(), headers=h).status_code, 403)
        finally: self.settings(feature_avatars=True)


def b64(n, fill="A"):
    return fill * n

def fake_keys(tag="A"):
    return {"enc": b64(87, tag), "sig": b64(87, tag), "fp": (tag.lower() * 64)[:64] if tag.lower() in "abcdef" else "a" * 64,
            "backup": {"salt": b64(22), "iv": b64(16), "ct": b64(40)}}

def sealed(): return {"iv": b64(16), "ct": b64(40)}


class Social(Base):
    def user(self, name):
        if name not in server.users_data: self.register(name)
        return {"X-Auth-Token": self.token(name)}

    def friends(self, a, b):
        ha, hb = self.user(a), self.user(b)
        self.c.post("/api/social/friends/request", json={"username": b}, headers=ha)
        self.c.post("/api/social/friends/accept", json={"username": a}, headers=hb)
        return ha, hb


class TestFriends(Social):
    def test_requests_search_and_blocking(self):
        ha, hb = self.user("sam"), self.user("tia")
        self.assertEqual(self.c.get("/api/social/search?q=ti", headers=ha).get_json()["users"][0]["username"], "tia")
        pulse = self.c.get("/api/social/pulse", headers=hb).get_json()
        self.assertEqual(self.c.post("/api/social/friends/request", json={"username": "tia"}, headers=ha).get_json()["state"], "outgoing")
        after = self.c.get("/api/social/pulse", headers=hb).get_json()
        self.assertEqual(after["requests"], 1)
        self.assertGreater(after["f"], pulse["f"])
        self.assertEqual(self.c.post("/api/social/friends/accept", json={"username": "sam"}, headers=hb).get_json()["state"], "friend")
        self.assertEqual([f["username"] for f in self.c.get("/api/social/me", headers=ha).get_json()["friends"]], ["tia"])
        self.c.post("/api/social/friends/block", json={"username": "sam"}, headers=hb)
        self.assertEqual(self.c.get("/api/social/me", headers=ha).get_json()["friends"], [])
        self.assertEqual(self.c.post("/api/social/friends/request", json={"username": "tia"}, headers=ha).status_code, 403)
        self.assertEqual(self.c.get("/api/social/search?q=tia", headers=ha).get_json()["users"], [])
        self.c.post("/api/social/settings", json={"discoverable": False}, headers=ha)
        self.user("uma")
        self.assertEqual(self.c.get("/api/social/search?q=sa", headers=self.user("uma")).get_json()["users"], [])
        self.assertEqual(len(self.c.get("/api/social/search?q=sam", headers=self.user("uma")).get_json()["users"]), 1)   # exact username still works

    def test_activity_and_profiles(self):
        ha, hb = self.friends("vic", "wes")
        rel = self.rel("Opening")
        c = server.app.test_client()
        c.post("/api/auth/login", json={"username": "wes", "password": "long-password-1"})
        c.post("/api/player/now_playing", json={"src": "/api/stream_path?path=" + rel, "status": "STREAMING"})
        now = self.c.get("/api/social/activity", headers=ha).get_json()["friends"][0]["now"]
        self.assertEqual(now["rel"], rel)
        self.assertTrue(now["live"])
        prof = self.c.get("/api/social/users/wes", headers=ha).get_json()
        self.assertEqual(prof["state"], "friend")
        self.assertEqual(prof["now"]["rel"], rel)
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=hb)
        self.assertIsNone(self.c.get("/api/social/activity", headers=ha).get_json()["friends"][0]["now"])
        stranger = self.c.get("/api/social/users/wes", headers=self.user("xan")).get_json()
        self.assertEqual(stranger["state"], "none")
        self.assertNotIn("recent", stranger)


class TestCollabPlaylists(Social):
    def test_editing_together(self):
        ha, hb = self.friends("yan", "zed")
        hc = self.user("amy")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        pl = self.c.post("/api/social/playlists", json={"name": "Road trip", "tracks": [one], "collaborators": ["zed", "amy"]}, headers=ha).get_json()
        self.assertEqual(pl["collaborators"], ["zed"])   # amy isn't yan's friend
        op = lambda h, **d: self.c.post(f"/api/social/playlists/{pl['id']}", json=d, headers=h)
        self.assertEqual([t["r"] for t in op(hb, op="add", rels=[two, three, one]).get_json()["tracks"]], [one, two, three])
        self.assertEqual([t["by"] for t in op(hb, op="move", rel=three, before=one).get_json()["tracks"]], ["zed", "yan", "zed"])
        self.assertEqual(op(hb, op="rename", name="Mine now").status_code, 403)
        self.assertEqual(op(hc, op="add", rels=[two]).status_code, 404)
        self.assertEqual(len(op(ha, op="remove", rels=[one]).get_json()["tracks"]), 2)
        self.assertEqual(len(self.c.get("/api/social/playlists", headers=hb).get_json()["playlists"]), 1)
        op(hb, op="leave")
        self.assertEqual(self.c.get("/api/social/playlists", headers=hb).get_json()["playlists"], [])
        self.assertTrue(op(ha, op="delete").get_json()["deleted"])


    def test_undo_puts_removed_songs_back_in_place(self):
        ha, hb = self.friends("una", "vik")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        pl = self.c.post("/api/social/playlists", json={"name": "Undo", "tracks": [one], "collaborators": ["vik"]}, headers=ha).get_json()
        op = lambda h, **d: self.c.post(f"/api/social/playlists/{pl['id']}", json=d, headers=h).get_json()
        op(hb, op="add", rels=[two, three])
        order = lambda p: [(t["r"], t["by"]) for t in p["tracks"]]
        full = order(op(ha, op="remove", rels=[]))
        self.assertEqual(full, [(one, "una"), (two, "vik"), (three, "vik")])
        op(ha, op="remove", rels=[one, three])
        self.assertEqual(order(op(ha, op="restore", rels=[one, three])), full)   # same places, same "added by"
        op(ha, op="remove", rels=[two])
        self.assertEqual(order(op(hb, op="restore", rels=[two]))[-1], (two, "vik"))   # vik didn't remove it: added at the end as his
        op(ha, op="remove", rels=[one])
        server._PL_UNDO.clear()                                                    # forgotten (e.g. a restart): back at the end
        self.assertEqual([t["r"] for t in op(ha, op="restore", rels=[one])["tracks"]][-1], one)
        self.assertEqual(len(op(ha, op="restore", rels=[one])["tracks"]), 3)      # already there: nothing doubled


class TestMessages(Social):
    def test_keys_dm_and_messages(self):
        ha, hb = self.friends("bea", "cal")
        self.assertEqual(self.c.post("/api/chat/keys", json={"enc": "x"}, headers=ha).status_code, 400)
        self.assertEqual(self.c.post("/api/chat/keys", json=fake_keys("A"), headers=ha).status_code, 200)
        self.assertEqual(self.c.post("/api/chat/keys", json=fake_keys("B"), headers=ha).status_code, 409)   # needs reset=true
        self.c.post("/api/chat/keys", json=fake_keys("C"), headers=hb)
        keys = self.c.get("/api/chat/keys?users=bea,cal,nobody", headers=ha).get_json()["keys"]
        self.assertEqual(keys["bea"]["enc"], "A" * 87)
        self.assertIsNone(keys["nobody"])
        conv = self.c.post("/api/chat/dm", json={"username": "cal"}, headers=ha).get_json()
        self.assertEqual(self.c.post("/api/chat/dm", json={"username": "bea"}, headers=hb).get_json()["id"], conv["id"])
        cid = conv["id"]
        msg = dict(sealed(), id="m" * 20, v=1, sig=b64(86))
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=ha).status_code, 409)   # no key yet
        key = {"v": 1, "conv": cid, "by": "bea", "ts": 1, "ev": 0, "members": ["bea", "cal"], "sig": b64(86),
               "wraps": {m: dict(sealed(), e=b64(87)) for m in ("bea", "cal")}, "fps": {m: "a" * 64 for m in ("bea", "cal")}}
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": dict(key, members=["bea"])}, headers=ha).status_code, 409)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key}, headers=ha).status_code, 200)
        sent = self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=ha).get_json()["message"]
        self.assertEqual(sent["sender"], "bea")
        self.assertEqual(self.c.get("/api/social/pulse", headers=hb).get_json()["unread"], 1)
        got = self.c.get(f"/api/chat/{cid}/messages", headers=hb).get_json()["messages"]
        self.assertEqual(got[0]["ct"], msg["ct"])
        self.c.post(f"/api/chat/{cid}/read", json={"seq": sent["seq"]}, headers=hb)
        self.assertEqual(self.c.get("/api/social/pulse", headers=hb).get_json()["unread"], 0)
        self.assertEqual(self.c.delete(f"/api/chat/{cid}/messages/{msg['id']}", headers=hb).status_code, 403)
        self.assertEqual(self.c.delete(f"/api/chat/{cid}/messages/{msg['id']}", headers=ha).status_code, 200)
        self.assertTrue(self.c.get(f"/api/chat/{cid}/messages", headers=hb).get_json()["messages"][0]["deleted"])
        self.assertEqual(self.c.get(f"/api/chat/{cid}/messages", headers=self.user("dee")).status_code, 404)
        self.assertEqual(self.c.post("/api/chat/dm", json={"username": "dee"}, headers=ha).status_code, 403)   # not friends
        self.c.post("/api/social/friends/block", json={"username": "bea"}, headers=hb)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=dict(msg, id="n" * 20), headers=ha).status_code, 403)

    def test_self_messages(self):
        h = self.user("solo")
        other = self.user("nosey")
        self.assertEqual(self.c.post("/api/chat/keys", json=fake_keys("S"), headers=h).status_code, 200)
        conv = self.c.post("/api/chat/self", json={}, headers=h).get_json()
        self.assertEqual((conv["kind"], conv["members"]), ("self", ["solo"]))
        self.assertEqual(self.c.post("/api/chat/dm", json={"username": "solo"}, headers=h).get_json()["id"], conv["id"])
        cid = conv["id"]
        key = {"v": 1, "conv": cid, "by": "solo", "ts": 1, "ev": 0, "members": ["solo"], "sig": b64(86),
               "wraps": {"solo": dict(sealed(), e=b64(87))}, "fps": {"solo": "a" * 64}}
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key}, headers=h).status_code, 200)
        msg = dict(sealed(), id="selfmsg1" + "0" * 12, v=1, sig=b64(86))
        sent = self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=h).get_json()["message"]
        self.assertEqual(sent["sender"], "solo")
        self.assertEqual(self.c.get("/api/social/pulse", headers=h).get_json()["unread"], 0)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "file", "size": 64}, headers=h).status_code, 200)
        # Strictly private: another listener cannot view, message or attach files to it.
        self.assertEqual(self.c.get(f"/api/chat/{cid}", headers=other).status_code, 404)
        self.assertEqual(self.c.get(f"/api/chat/{cid}/messages", headers=other).status_code, 404)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=dict(msg, id="selfmsg2" + "0" * 12), headers=other).status_code, 404)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "file", "size": 64}, headers=other).status_code, 404)
        # Clearing hides it from the list until reopened or messaged again.
        self.assertEqual(self.c.post(f"/api/chat/{cid}/hide", json={}, headers=h).status_code, 200)
        self.assertEqual(self.c.get("/api/chat/conversations", headers=h).get_json()["conversations"], [])
        self.assertEqual(self.c.post("/api/chat/self", json={}, headers=h).get_json()["id"], cid)

    def test_groups_and_account_removal(self):
        ha, hb = self.friends("eve", "fay")
        _, hc = self.friends("eve", "gus")
        self.friends("eve", "hal")
        ev = {"t": "create", "by": "eve", "n": 0, "prev": "", "ts": 1, "sig": b64(86), "conv": "gr_" + "G" * 22, "members": ["eve", "fay", "gus"]}
        self.assertEqual(self.c.post("/api/chat/groups", json={"event": dict(ev, members=["eve", "fay", "zzz"])}, headers=ha).status_code, 403)
        conv = self.c.post("/api/chat/groups", json={"event": ev}, headers=ha).get_json()
        cid = conv["id"]
        event = lambda h, **e: self.c.post(f"/api/chat/{cid}/events", json={"event": dict({"prev": b64(43), "ts": 2, "sig": b64(86), "conv": cid}, **e)}, headers=h)
        self.assertEqual(event(hb, t="remove", by="fay", n=1, user="gus").status_code, 403)   # only the admin
        self.assertEqual(event(ha, t="add", by="eve", n=1, user="hal").get_json()["members"], ["eve", "fay", "gus", "hal"])
        self.assertEqual(event(ha, t="add", by="eve", n=1, user="hal").status_code, 409)       # stale event number
        self.assertTrue(event(hc, t="leave", by="gus", n=2).get_json()["left"])
        admin = self.admin()
        admin.post("/api/admin/v2/users/eve/delete")
        c = self.c.get(f"/api/chat/{cid}", headers=hb).get_json()
        self.assertEqual(c["members"], ["fay", "hal"])
        self.assertEqual(c["events"][-1]["t"], "gone")
        self.assertEqual(self.c.get("/api/social/me", headers=hb).get_json()["friends"], [])

    def test_linking_a_device(self):
        h = self.user("ida")
        self.c.post("/api/chat/keys", json=fake_keys("A"), headers=h)
        lid = self.c.post("/api/chat/link", json={"pub": b64(87)}, headers=h).get_json()["id"]
        self.assertEqual(self.c.get("/api/social/pulse", headers=h).get_json()["links"], 1)
        self.assertEqual(self.c.get("/api/chat/links", headers=h).get_json()["links"][0]["id"], lid)
        self.assertEqual(self.c.post(f"/api/chat/link/{lid}/approve", json={"x": b64(87), "blob": sealed()}, headers=self.user("jo")).status_code, 404)
        self.c.post(f"/api/chat/link/{lid}/approve", json={"x": b64(87), "blob": sealed()}, headers=h)
        self.assertEqual(self.c.get(f"/api/chat/link/{lid}", headers=h).get_json()["state"], "approved")

    def test_turned_off(self):
        h = self.user("kim")
        self.settings(feature_chat=False)
        try:
            self.assertEqual(self.c.get("/api/chat/conversations", headers=h).status_code, 403)
            self.assertEqual(self.c.get("/api/social/me", headers=h).status_code, 200)
        finally: self.settings(feature_chat=True)


class TestLibrarySharing(Social):
    """The test server shares its library with itself over real HTTP."""
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        from werkzeug.serving import make_server
        import threading
        cls.httpd = make_server("127.0.0.1", 0, server.app, threaded=True)
        cls.port = cls.httpd.server_port
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def test_share_connect_play_and_stop(self):
        admin = self.admin()
        url = f"http://127.0.0.1:{self.port}"
        self.settings(public_url=url)
        try:
            made = admin.post("/api/admin/v2/federation/shares", json={"label": "Friend's server"}).get_json()
            self.assertTrue(made["key"].startswith("axs_"))
            self.assertEqual(admin.post("/api/admin/v2/federation/remotes", json={"url": url, "key": "axs_" + "x" * 40}).status_code, 400)
            r = admin.post("/api/admin/v2/federation/remotes", json={"code": made["code"]}).get_json()
            rid = r["view"]["remotes"][0]["id"]
            server.fed_sync(rid, force=True)
            shared = [t["rel_path"] for a in server.cached_prebuilt_tree for al in a["albums"] for t in al["tracks"] if t["rel_path"].startswith("@")]
            self.assertEqual(len(shared), len(server.library_cache_data))
            rel = next(x for x in shared if x.endswith("01 - Opening.flac"))
            song = self.c.get("/api/stream_path", query_string={"path": rel}, headers={"Range": "bytes=0-99"})
            self.assertEqual(song.status_code, 206)
            self.assertEqual(song.data[:4], b"fLaC")
            self.assertEqual(len(song.data), 100)
            song.close()
            self.assertIn(rel, [e[0] for e in server.fed_library_entries()])
            self.assertEqual(server._track_meta(rel)["title"], "Opening")
            # Shared songs never get public share pages.
            self.assertNotIn(rel, {v["t"]["rel_path"] for v in server.share_index()["track"].values()})
            view = admin.get("/api/admin/v2/federation").get_json()
            self.assertEqual(view["shares"][0]["peer_url"], url)
            admin.delete(f"/api/admin/v2/federation/shares/{view['shares'][0]['id']}")
            server.fed_sync(rid)
            self.assertEqual(admin.get("/api/admin/v2/federation").get_json()["remotes"][0]["status"], "revoked")
            self.assertFalse([1 for a in server.cached_prebuilt_tree for al in a["albums"] for t in al["tracks"] if t["rel_path"].startswith("@")])
            admin.delete(f"/api/admin/v2/federation/remotes/{rid}")
        finally:
            self.settings(public_url="")

    def test_share_back_offer(self):
        admin = self.admin()
        url = f"http://127.0.0.1:{self.port}"
        self.settings(public_url=url)
        try:
            made = admin.post("/api/admin/v2/federation/shares", json={"label": "Both ways"}).get_json()
            r = admin.post("/api/admin/v2/federation/remotes", json={"url": url, "key": made["key"], "share_back": True}).get_json()
            self.assertIn("offer", r["message"])
            view = admin.get("/api/admin/v2/federation").get_json()
            # The other side (here, the same server) already has the connection, so the offer is recorded as known.
            self.assertEqual(len(view["remotes"]), 1)
            for x in view["remotes"]: admin.delete(f"/api/admin/v2/federation/remotes/{x['id']}")
            for x in admin.get("/api/admin/v2/federation").get_json()["shares"]: admin.delete(f"/api/admin/v2/federation/shares/{x['id']}")
        finally:
            self.settings(public_url="")

    def test_federation_needs_a_key(self):
        self.assertEqual(self.c.get("/api/federation/library").status_code, 401)
        self.assertEqual(self.c.get("/api/federation/library", headers={"Authorization": "Bearer axs_nope"}).status_code, 401)


class TestDiscord(Social):
    def fake_discord(self, uid="123456789012345678", username="Night.Owl", name="Night Owl"):
        def fake(url, data=None, headers=None, timeout=10):
            if url.endswith("/oauth2/token"): return {"access_token": "at", "token_type": "Bearer"}
            if url.endswith("/users/@me"): return {"id": uid, "username": username, "global_name": name, "avatar": None}
            return {}
        server._http_json, self._orig = fake, server._http_json

    def tearDown(self):
        if hasattr(self, "_orig"): server._http_json = self._orig

    def sign_in(self, c, link=False):
        r = c.get("/auth/discord" + ("?link=1" if link else ""))
        self.assertEqual(r.status_code, 302, r.data[:200])
        self.assertIn("discord.com/oauth2/authorize", r.headers["Location"])
        state = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["Location"]).query)["state"][0]
        return c.get("/auth/discord/callback", query_string={"code": "abc", "state": state})

    def test_sign_up_link_and_unlink(self):
        c = server.app.test_client()
        self.assertIn("discord=unavailable", c.get("/auth/discord").headers["Location"])
        self.settings(discord_login=True, discord_client_id="123456789012345678", discord_client_secret="s3cret", registration="open")
        try:
            self.fake_discord()
            loc = self.sign_in(c).headers["Location"]
            code = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)["login"][0]
            d = c.post("/api/auth/exchange", json={"code": code}).get_json()
            self.assertEqual(d["username"], "night.owl")
            self.assertEqual(d["display_name"], "Night Owl")
            self.assertEqual(c.post("/api/auth/exchange", json={"code": code}).status_code, 400)   # single use
            h = {"X-Auth-Token": d["token"]}
            sync = c.get("/api/user/sync", headers=h).get_json()
            self.assertFalse(sync["password_login"])
            self.assertEqual(sync["discord"]["username"], "Night.Owl")
            self.assertEqual(c.post("/api/user/discord/unlink", headers=h).status_code, 400)
            self.assertEqual(c.post("/api/user/change_password", json={"new_password": "long-password-9"}, headers=h).status_code, 200)
            self.assertEqual(c.post("/api/user/discord/unlink", headers=h).status_code, 200)
            # Linking it to another account, then signing in with Discord lands in that account.
            self.register("pia")
            c2 = server.app.test_client()
            c2.post("/api/auth/login", json={"username": "pia", "password": "long-password-1"})
            self.assertIn("discord=linked", self.sign_in(c2, link=True).headers["Location"])
            loc = self.sign_in(server.app.test_client()).headers["Location"]
            code = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)["login"][0]
            self.assertEqual(server.app.test_client().post("/api/auth/exchange", json={"code": code}).get_json()["username"], "pia")
        finally:
            self.settings(discord_login=False, discord_client_id="", discord_client_secret="", registration="open")

    def test_redirect_follows_the_page_address(self):
        """Behind a proxy that doesn't pass on the host, the sign-in page's address is what Discord must send people back to."""
        self.settings(discord_login=True, discord_client_id="123456789012345678", discord_client_secret="s3cret", registration="open")
        try:
            sent = []
            def fake(url, data=None, headers=None, timeout=10):
                if url.endswith("/oauth2/token"):
                    sent.append(urllib.parse.parse_qs(data.decode() if isinstance(data, bytes) else urllib.parse.urlencode(data))["redirect_uri"][0])
                    return {"access_token": "at"}
                if url.endswith("/users/@me"): return {"id": "423456789012345678", "username": "proxied"}
                return {}
            server._http_json, self._orig = fake, server._http_json
            c = server.app.test_client()
            r = c.get("/auth/discord", query_string={"o": "https://music.example.com"})
            q = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["Location"]).query)
            self.assertEqual(q["redirect_uri"], ["https://music.example.com/auth/discord/callback"])
            c.get("/auth/discord/callback", query_string={"code": "abc", "state": q["state"][0]})
            self.assertEqual(sent, ["https://music.example.com/auth/discord/callback"])   # the same one, for the token
            for bad in ("javascript:alert(1)", "https://evil.example.com/x?y", ""):
                r = c.get("/auth/discord", query_string={"o": bad})
                q = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["Location"]).query)
                self.assertEqual(q["redirect_uri"], ["http://localhost/auth/discord/callback"])
            d = self.admin().get("/api/admin/v2/discord").get_json()
            self.assertEqual((d["server_sees"], d["redirect_path"]), ("http://localhost", "/auth/discord/callback"))
        finally:
            self.settings(discord_login=False, discord_client_id="", discord_client_secret="", registration="open")

    def test_invite_only_and_closed(self):
        self.settings(discord_login=True, discord_client_id="123456789012345678", discord_client_secret="s3cret", registration="invite")
        try:
            self.fake_discord(uid="223456789012345678", username="guest")
            c = server.app.test_client()
            self.assertIn("discord=invite", self.sign_in(c).headers["Location"])
            self.assertEqual(c.post("/api/auth/discord/finish", json={"invite_code": "NOPE"}).status_code, 403)
            code = self.admin().post("/api/admin/v2/invites", json={"max_uses": 1}).get_json()["invites"][0]["code"]
            self.assertEqual(c.post("/api/auth/discord/finish", json={"invite_code": code}).get_json()["username"], "guest")
            self.settings(registration="closed")
            self.fake_discord(uid="323456789012345678", username="stranger")
            self.assertIn("discord=no-account", self.sign_in(server.app.test_client()).headers["Location"])
        finally:
            self.settings(discord_login=False, discord_client_id="", discord_client_secret="", registration="open")


class TestDiscordStatus(Social):
    def test_helper_uses_the_page_address(self):
        self.settings(discord_client_id="123456789012345678", discord_presence=True)
        try:
            h = self.user("ada")
            made = self.c.post("/api/user/presence", headers=dict(h, Origin="https://music.example.com")).get_json()
            self.assertIn("SERVER = 'https://music.example.com'", made["script"])
            self.settings(public_url="https://tunes.example.org/")
            made = self.c.post("/api/user/presence", headers=dict(h, Origin="https://music.example.com")).get_json()
            self.assertIn("SERVER = 'https://tunes.example.org'", made["script"])
        finally:
            self.settings(discord_client_id="", public_url="")

    @unittest.skipIf(os.name == "nt", "on Windows the helper installs itself in the real profile and registry")
    def test_helper_sets_itself_up(self):
        """Opened once, the helper installs itself, runs in the background, starts at sign-in, and can be removed."""
        import socket
        from werkzeug.serving import make_server
        self.settings(discord_client_id="123456789012345678", discord_presence=True)
        srv = make_server("127.0.0.1", 0, server.app, threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        home = TMP / "helper-home"
        env = dict(os.environ, HOME=str(home), XDG_DATA_HOME=str(home / "data"), XDG_CONFIG_HOME=str(home / "config"), PATH="/usr/local/bin:/usr/bin:/bin")
        data, autostart = home / "data" / "Axdio", home / "config" / "autostart" / "axdio-discord.desktop"
        def running():
            try: socket.create_connection(("127.0.0.1", 47823), timeout=1).close(); return True
            except OSError: return False
        def wait(cond, secs=20):
            for _ in range(secs * 10):
                if cond(): return True
                time.sleep(0.1)
            return False
        def helper(h):
            made = self.c.post("/api/user/presence", headers=h).get_json()
            key = re.search(r"KEY = '(axp_[^']+)'", made["script"]).group(1)
            f = home / "Downloads" / "axdio-discord.py"
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(server.presence_helper(f"http://127.0.0.1:{srv.server_port}", key))
            return f
        try:
            h = self.user("bo")
            f = helper(h)
            out = subprocess.run([sys.executable, str(f)], env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
            self.assertIn("All set", out.stdout, out.stdout + out.stderr)
            self.assertTrue((data / "axdio-discord.py").exists())
            self.assertIn("--background", autostart.read_text())
            self.assertTrue(wait(running), "the background copy didn't start")
            self.assertTrue(wait(lambda: "Showing what you play" in (data / "axdio-discord.log").read_text() if (data / "axdio-discord.log").exists() else False))
            # Opening it again replaces the running copy instead of starting a second one.
            out = subprocess.run([sys.executable, str(f)], env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
            self.assertIn("Replaced the copy that was already running", out.stdout)
            self.assertTrue(wait(running))
            out = subprocess.run([sys.executable, str(data / "axdio-discord.py"), "--uninstall"], env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
            self.assertIn("Removed", out.stdout)
            self.assertTrue(wait(lambda: not running()))
            self.assertFalse(autostart.exists() or (data / "axdio-discord.py").exists())

            # Turned off in Settings: the helper removes itself when it next checks in.
            f = helper(h)
            subprocess.run([sys.executable, str(f)], env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
            self.assertTrue(autostart.exists())
            self.assertTrue(wait(running))
            self.assertEqual(self.c.delete("/api/user/presence", headers=h).status_code, 200)
            subprocess.run([sys.executable, str(data / "axdio-discord.py"), "--stop"], env=env, capture_output=True, timeout=30)
            subprocess.Popen([sys.executable, str(data / "axdio-discord.py"), "--background"], env=env, stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).wait(timeout=60)   # as at the next sign-in
            self.assertFalse(autostart.exists() or (data / "axdio-discord.py").exists())
            self.assertFalse(running())
        finally:
            if running():
                with socket.create_connection(("127.0.0.1", 47823), timeout=2) as c: c.sendall(b"axdio-stop")
            srv.shutdown()
            self.settings(discord_client_id="")

    def test_helper_and_feed(self):
        self.settings(discord_client_id="123456789012345678", discord_presence=True)
        try:
            h = self.user("rex")
            made = self.c.post("/api/user/presence", headers=h).get_json()
            compile(made["script"], "axdio-discord.py", "exec")
            key = re.search(r"KEY = '(axp_[^']+)'", made["script"]).group(1)
            self.assertEqual(made["key"], key)          # Axdio for Windows keeps the key itself (2.22)
            feed = lambda: self.c.get("/api/presence", headers={"Authorization": "Bearer " + key})
            self.assertEqual(feed().get_json()["activity"], None)
            rel = self.rel("Opening")
            c = server.app.test_client()
            c.post("/api/auth/login", json={"username": "rex", "password": "long-password-1"})
            c.post("/api/player/now_playing", json={"src": "/api/stream_path?path=" + urllib.parse.quote(rel), "status": "STREAMING", "pos": 3})
            act = feed().get_json()["activity"]
            self.assertEqual((act["details"], act["state"], act["type"]), ("Opening", "Test Artist", 2))
            self.assertEqual(act["timestamps"]["end"] - act["timestamps"]["start"], 12)
            self.assertIn("/track/", act["assets"]["large_image"])
            c.post("/api/player/now_playing", json={"src": "/api/stream_path?path=" + urllib.parse.quote(rel), "status": "PAUSED", "pos": 5})
            self.assertIsNone(feed().get_json()["activity"])
            again = self.c.post("/api/user/presence", json={}, headers=h).get_json()["key"]
            self.assertEqual(feed().status_code, 401)                # the old key stops: a helper set up before stops
            key = again
            self.assertEqual(feed().status_code, 200)
            self.c.delete("/api/user/presence", headers=h)
            self.assertEqual(feed().status_code, 401)
        finally:
            self.settings(discord_client_id="")

    def test_helper_talks_to_discord(self):
        """The helper's Discord connection against a stand-in for the Discord app's local socket."""
        import socket as sk, struct, threading
        ns = {"__name__": "helper"}
        exec(server.presence_helper("https://music.example.com", "axp_test"), ns)
        run = TMP / "ipc"; run.mkdir(exist_ok=True)
        path = str(run / "discord-ipc-0")
        got = []
        srv = sk.socket(sk.AF_UNIX, sk.SOCK_STREAM); srv.bind(path); srv.listen(1)
        def fake_discord():
            conn, _ = srv.accept()
            def frame():
                op, n = struct.unpack("<II", conn.recv(8)); return op, json.loads(conn.recv(n))
            def send(op, d): b = json.dumps(d).encode(); conn.sendall(struct.pack("<II", op, len(b)) + b)
            got.append(frame()); send(1, {"cmd": "DISPATCH", "evt": "READY"})
            got.append(frame()); send(1, {"cmd": "SET_ACTIVITY", "evt": None, "data": {}})
            conn.close()
        t = threading.Thread(target=fake_discord, daemon=True); t.start()
        old = os.environ.get("XDG_RUNTIME_DIR"); os.environ["XDG_RUNTIME_DIR"] = str(run)
        try:
            d = ns["Discord"]()
            self.assertTrue(d.connect("123456789012345678"))
            d.set_activity({"type": 2, "details": "Opening", "state": "Test Artist"})
            d.close()
        finally:
            if old is None: os.environ.pop("XDG_RUNTIME_DIR", None)
            else: os.environ["XDG_RUNTIME_DIR"] = old
            t.join(5); srv.close()
        self.assertEqual(got[0], (0, {"v": 1, "client_id": "123456789012345678"}))
        self.assertEqual(got[1][0], 1)
        self.assertEqual(got[1][1]["cmd"], "SET_ACTIVITY")
        self.assertEqual(got[1][1]["args"]["activity"]["details"], "Opening")


def make_wheel(folder, name, version, files, requires=(), scripts=None, entry_points=None, top_level=None):
    """A tiny wheel standing in for a real plugin, so installing one needs no network."""
    import base64 as b64, zipfile
    mod = name.replace("-", "_")
    info = f"{mod}-{version}.dist-info"
    files = dict(files)
    files[f"{info}/METADATA"] = "Metadata-Version: 2.1\nName: %s\nVersion: %s\n%s" % (name, version, "".join(f"Requires-Dist: {r}\n" for r in requires))
    files[f"{info}/WHEEL"] = "Wheel-Version: 1.0\nGenerator: axdio-tests\nRoot-Is-Purelib: true\nTag: py3-none-any\n"
    groups = dict(entry_points or {})
    if scripts: groups["console_scripts"] = scripts
    if groups: files[f"{info}/entry_points.txt"] = "".join(f"[{g}]\n" + "".join(f"{k} = {v}\n" for k, v in eps.items()) for g, eps in groups.items())
    if top_level: files[f"{info}/top_level.txt"] = top_level + "\n"
    record = []
    for path, text in files.items():
        data = text.encode()
        digest = b64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
        record.append(f"{path},sha256={digest},{len(data)}")
    record.append(f"{info}/RECORD,,")
    files[f"{info}/RECORD"] = "\n".join(record) + "\n"
    whl = Path(folder) / f"{mod}-{version}-py3-none-any.whl"
    with zipfile.ZipFile(whl, "w") as z:
        for path, text in files.items(): z.writestr(path, text)
    return whl

FAKE_PLUGIN = """AXDIO_API = 1
AXDIO_MIN = "2.8.0"
VERSION = "%s"

def register(api):
    from flask import jsonify
    api.add_plugin("fake-tool", {"name": "Fake Tool", "package": "fake-tool", "license": "MIT", "part": True, "home": "https://example.com/tool", "desc": "Comes with it."})
    api.add_plugin("fake-extra", {"name": "Fake Extra", "package": "fake-extra", "license": "MIT", "command": "fake-extra", "home": "https://example.com/extra", "desc": "Optional."})
    api.settings({"id": "fakeplug", "title": "Fake plugin", "fields": [{"key": "fakeplug_on", "type": "bool", "label": "Fake switch", "default": True}]})
    api.route("hello")(lambda: jsonify({"hello": VERSION, "on": api.core.cfg().get("fakeplug_on")}))
    api.admin_page("fakepage", "Fake page", "plugins", "fake.js")
    api.hook("busy", lambda: False)
"""
FAKE_EXTRA = """import sys
def main():
    print("extra ok")
"""
EXAMPLES = ROOT / "examples" / "plugins"
PROBE_SERVER = '''
import time
from flask import jsonify

SEEN = []

def register(api):
    api.on("play", lambda e: SEEN.append(("play", e["user"], e["rel"])))
    api.on("library", lambda e: SEEN.append(("library", tuple(e["updated"]))))
    api.on("signed_in", lambda e: SEEN.append(("signed_in", e["user"], e["how"])))
    api.on("settings", lambda e: SEEN.append(("settings", tuple(e["keys"]))))
    api.filter("page_html", lambda html, ctx: html.replace("</body>", "<!--probe:" + ctx["page"] + "--></body>"))
    api.filter("public_settings", lambda s, ctx: dict(s, probe=True))
    api.every(10, lambda: SEEN.append(("job",)), first=0)
    api.client(script="probe.js", where=["app", "share"])
    api.save("state", {"n": 1})

    @api.route("hi/<name>", access="public")
    def hi(name):
        return jsonify({"hi": name, "user": api.user(), "state": api.load("state")})

    @api.route("mine", access="user")
    def mine():
        api.set_user_data(api.user(), "seen", True)
        return jsonify({"user": api.user(), "store": api.user_data(api.user(), "note")})

    @api.route("boom", access="public")
    def boom():
        raise RuntimeError("kaboom")

    @api.web("page", access="user")
    def page():
        return "<!doctype html><title>Probe</title><p>probe page</p>"

    @api.web("secret", access="admin")
    def secret():
        return "admins only"
'''


def tar_of(folder, prefix, extra=None):
    """A .tar.gz of a folder with everything inside `prefix/`, as GitHub makes them."""
    import io, tarfile
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        tf.add(str(folder), arcname=prefix)
        for name, data in (extra or {}).items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    return buf.getvalue()

def zip_of(folder):
    import io, zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for f in sorted(Path(folder).rglob("*")):
            if f.is_file(): z.write(f, str(f.relative_to(folder)))
    return buf.getvalue()


class FakeWeb:
    """Stands in for GitHub and the rest of the internet: url -> body (bytes, dict or list), or a function of the token."""
    def __init__(self):
        self.routes, self.calls = {}, []

    def __call__(self, url, token=None, token_kind="bearer", accept=None, max_bytes=5 << 20, method="GET", timeout=30, headers=None):
        self.calls.append((url, token, method))
        r = self.routes.get(url)
        if callable(r): r = r(token)
        if r is None:
            raise server.PluginSourceError("Not found. Check the link" + ("." if token else ". If it's a private repository, add an access token."), 404)
        body, hdrs = r if isinstance(r, tuple) else (r, {})
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        return hdrs, b"" if method == "HEAD" else body


class TestPlugins(Base):
    """Plugins come from anywhere an admin chooses: they're looked at first, installed after the admin's password, and
    can then be turned off, updated and removed. What they add reaches the server, the player and the admin panel."""
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.tmp = TMP / "plugins-src"
        cls.wheels = cls.tmp / "wheels"
        cls.wheels.mkdir(parents=True, exist_ok=True)
        make_wheel(cls.wheels, "fake-dep", "1.0.0", {"fake_dep/__init__.py": "VALUE = 42\n"})
        make_wheel(cls.wheels, "fake-tool", "1.0.0", {"fake_tool/__init__.py": ""})
        make_wheel(cls.wheels, "fake-extra", "3.0.0", {"fake_extra/__init__.py": FAKE_EXTRA}, scripts={"fake-extra": "fake_extra:main"})
        cls.pip_args, server.PLUGIN_PIP_ARGS = server.PLUGIN_PIP_ARGS, ["--no-index", "--find-links", str(cls.wheels)]
        cls.real_http, cls.web = server._http, FakeWeb()
        server._http = cls.web

    @classmethod
    def tearDownClass(cls):
        server.PLUGIN_PIP_ARGS, server._http = cls.pip_args, cls.real_http

    def setUp(self):
        super().setUp()
        self.web.routes.clear(); self.web.calls.clear()

    def copy_example(self, name, version=None, **changes):
        dst = self.tmp / f"{name}-{time.time_ns()}"
        shutil.copytree(EXAMPLES / name, dst)
        m = json.loads((dst / "axdio-plugin.json").read_text())
        if version: m["version"] = version
        m.update(changes)
        (dst / "axdio-plugin.json").write_text(json.dumps(m))
        return dst

    def probe(self, **manifest):
        d = self.tmp / f"probe-{time.time_ns()}"
        (d / "static").mkdir(parents=True)
        (d / "server.py").write_text(PROBE_SERVER)
        (d / "static" / "probe.js").write_text("Axdio.plugin('probe', p => { window.probeReady = true; });\n")
        (d / "axdio-plugin.json").write_text(json.dumps({"id": "probe", "name": "Probe", "version": "0.1.0", "server": "server.py", **manifest}))
        return d

    def wait_job(self, a):
        for _ in range(900):
            v = a.get("/api/admin/v2/plugins").get_json()
            if v["job"]["state"] != "running": break
            time.sleep(0.2)
        with server._plugins_lock:
            st = server.plugins_state(); st["checked"] = time.time(); server.plugins_save(st)   # no update checks behind the tests' back
        return v

    def install(self, a, body=None, files=None, password=None, auto_update=None, ok=True):
        r = a.post("/api/admin/v2/plugins/inspect", data=files, content_type="multipart/form-data") if files else a.post("/api/admin/v2/plugins/inspect", json=body)
        self.assertEqual(r.status_code, 200, r.get_json())
        pv = r.get_json()
        self.assertEqual(pv["ask_password"], bool(password))
        r = a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], **({"password": password} if password else {}), **({} if auto_update is None else {"auto_update": auto_update})})
        self.assertEqual(r.status_code, 200, r.get_json())
        v = self.wait_job(a)
        if ok: self.assertEqual(v["job"]["state"], "done", v["job"])
        return pv, {p["id"]: p for p in v["plugins"]}

    def remove(self, a, pid, delete_data=False):
        r = a.post(f"/api/admin/v2/plugins/{pid}", json={"action": "remove", "delete_data": delete_data})
        self.assertEqual(r.status_code, 200, r.get_json())
        v = self.wait_job(a)
        self.assertEqual(v["job"]["state"], "done", v["job"])
        return {p["id"]: p for p in v["plugins"]}

    def test_links_become_sources(self):
        P = server.parse_source
        self.assertEqual(P("https://github.com/someone/thing"), {"type": "github", "repo": "someone/thing", "branch": None})
        self.assertEqual(P("github.com/someone/thing.git"), {"type": "github", "repo": "someone/thing", "branch": None})
        self.assertEqual(P("someone/thing"), {"type": "github", "repo": "someone/thing", "branch": None})
        self.assertEqual(P("https://github.com/someone/thing/tree/dev/next"), {"type": "github", "repo": "someone/thing", "branch": "dev/next"})
        self.assertEqual(P("https://gitlab.com/group/sub/thing/-/tree/main"), {"type": "gitlab", "repo": "group/sub/thing", "branch": "main"})
        self.assertEqual(P("https://codeberg.org/someone/thing/src/branch/main"), {"type": "codeberg", "repo": "someone/thing", "branch": "main"})
        self.assertEqual(P("https://example.com/p/thing-1.0.zip"), {"type": "url", "url": "https://example.com/p/thing-1.0.zip"})
        self.assertEqual(P("https://github.com/someone/thing/archive/refs/tags/v1.tar.gz")["type"], "url")
        self.assertEqual(P("pypi:axdio-thing"), {"type": "pypi", "package": "axdio-thing"})
        self.assertEqual(P("https://pypi.org/project/axdio-thing/"), {"type": "pypi", "package": "axdio-thing"})
        self.assertEqual(P("/src/thing/"), {"type": "folder", "path": "/src/thing"})
        for bad in ("", "http://example.com/x.zip", "pypi:not a name", "https://github.com/onlyowner"):
            with self.assertRaises(ValueError, msg=bad): P(bad)
        self.assertEqual(server.source_label({"type": "github", "repo": "a/b", "branch": None}), "GitHub · a/b")

    def test_archives_unpack_safely(self):
        import io, zipfile, tarfile
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("../evil.txt", "no")
            z.writestr("/abs.txt", "no")
            z.writestr("plug/axdio-plugin.json", "{}")
            link = zipfile.ZipInfo("plug/link"); link.external_attr = 0o120777 << 16
            z.writestr(link, "/etc/passwd")
        dest = self.tmp / f"unpack-{time.time_ns()}"
        root = server._unpack(buf.getvalue(), dest)
        self.assertEqual(root, dest / "plug")
        self.assertEqual(sorted(str(p.relative_to(dest)) for p in dest.rglob("*") if p.is_file()), ["plug/axdio-plugin.json"])
        self.assertFalse((self.tmp / "evil.txt").exists())
        tbuf = io.BytesIO()
        with tarfile.open(fileobj=tbuf, mode="w:gz") as tf:
            sym = tarfile.TarInfo("x/sym"); sym.type = tarfile.SYMTYPE; sym.linkname = "/etc"
            tf.addfile(sym)
            data = b"hello"
            f = tarfile.TarInfo("x/../../up.txt"); f.size = len(data); tf.addfile(f, io.BytesIO(data))
            f = tarfile.TarInfo("x/ok.txt"); f.size = len(data); tf.addfile(f, io.BytesIO(data))
        dest = self.tmp / f"unpack-{time.time_ns()}"
        root = server._unpack(tbuf.getvalue(), dest)
        self.assertEqual([p.name for p in root.rglob("*")], ["ok.txt"])
        big = io.BytesIO()
        with zipfile.ZipFile(big, "w", zipfile.ZIP_DEFLATED) as z: z.writestr("a.bin", b"\0" * (3 << 20))
        limit, server.PLUGIN_MAX_UNPACKED = server.PLUGIN_MAX_UNPACKED, 1 << 20
        try:
            with self.assertRaises(ValueError): server._unpack(big.getvalue(), self.tmp / f"unpack-{time.time_ns()}")
        finally:
            server.PLUGIN_MAX_UNPACKED = limit
        with self.assertRaises(ValueError): server._unpack(b"just text", self.tmp / f"unpack-{time.time_ns()}")

    def test_what_isnt_a_plugin_is_refused(self):
        a = self.admin()
        def err(files):
            d = self.tmp / f"bad-{time.time_ns()}"
            for name, text in files.items():
                (d / name).parent.mkdir(parents=True, exist_ok=True)
                (d / name).write_text(text)
            r = a.post("/api/admin/v2/plugins/inspect", json={"folder": str(d)})
            self.assertEqual(r.status_code, 400, r.get_json())
            return r.get_json()["error"]
        self.assertIn("isn't an Axdio plugin", err({"README.md": "hi"}))
        self.assertIn("can't be used", err({"axdio-plugin.json": '{"id": "Bad Id"}'}))
        self.assertIn("can't be used", err({"axdio-plugin.json": '{"id": "install"}'}))
        self.assertIn("must start with \"thing_\"", err({"axdio-plugin.json": json.dumps({"id": "thing", "settings": {"id": "thing", "fields": [
            {"key": "admin_password", "type": "text", "label": "Sneaky", "default": ""}]}})}))
        self.assertIn("Update Axdio first", err({"axdio-plugin.json": '{"id": "thing", "api": 3}'}))
        self.assertIn("needs Axdio 9.0.0", err({"axdio-plugin.json": '{"id": "thing", "axdio": ">=9.0.0"}'}))
        self.assertIn("doesn't have it", err({"axdio-plugin.json": '{"id": "thing", "app": {"scripts": ["gone.js"]}}'}))
        self.assertIn("isn't in the plugin", err({"axdio-plugin.json": '{"id": "thing", "server": "../../server.py"}'}))
        self.assertIn("no folder", a.post("/api/admin/v2/plugins/inspect", json={"folder": "/nowhere/at/all"}).get_json()["error"])
        self.assertEqual(self.c.post("/api/admin/v2/plugins/inspect", json={"folder": "/tmp"}).status_code, 401)   # admins only

    def test_a_folder_plugin_from_a_file(self):
        a = self.admin()
        self.register("hellofan")
        tok = self.token("hellofan")
        hu = {"X-Auth-Token": tok}
        anon = server.app.test_client()
        data = zip_of(EXAMPLES / "hello")
        import io
        # With Security → "Ask for my password before installing plugins" on, installing asks for the admin's password
        # (off by default: self.install() installs without one).
        self.addCleanup(server.cfg_save, {"plugins_ask_password": False})
        server.cfg_save({"plugins_ask_password": True})
        r = a.post("/api/admin/v2/plugins/inspect", data={"file": (io.BytesIO(data), "hello.zip")}, content_type="multipart/form-data")
        pv = r.get_json()
        self.assertEqual((pv["id"], pv["name"], pv["version"], pv["source"]), ("hello", "Hello", "1.0.0", "Uploaded file · hello.zip"))
        self.assertEqual(pv["adds"], {"server": True, "app": True, "admin": False, "share": False, "settings": True})
        self.assertNotIn("replaces", pv)
        self.assertTrue(pv["ask_password"])
        self.assertEqual(a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"]}).status_code, 403)
        r = a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], "password": "wrong"})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.c.get("/api/plugins/hello/stats").status_code, 404)
        r = a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], "password": "admin-password-1"})
        self.assertEqual(r.status_code, 200, r.get_json())
        v = {p["id"]: p for p in self.wait_job(a)["plugins"]}
        h = v["hello"]
        self.assertEqual((h["installed"], h["kind"], h["enabled"], h["loaded"], h["can_update"], h["error"]), ("1.0.0", "folder", True, True, False, None))
        self.assertEqual(h["settings"], ["hello"])
        self.assertTrue((server.PLUGIN_LOCAL / "hello" / "server.py").is_file())
        self.assertEqual(a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], "password": "admin-password-1"}).status_code, 400)   # used up
        server.cfg_save({"plugins_ask_password": False})
        # Its route, for signed-in listeners only, and the play event it counts.
        self.assertEqual(anon.get("/api/plugins/hello/stats").status_code, 401)
        self.assertEqual(self.c.get("/api/plugins/hello/stats", headers=hu).get_json(), {"user": "hellofan", "plays": 0, "greeting": "Hello"})
        self.c.post("/api/user/record_play", json={"rel_path": self.rel("Opening")}, headers=hu)
        for _ in range(50):
            if self.c.get("/api/plugins/hello/stats", headers=hu).get_json()["plays"] == 1: break
            time.sleep(0.1)
        self.assertEqual(self.c.get("/api/plugins/hello/stats", headers=hu).get_json()["plays"], 1)
        saved = server.PLUGIN_DATA / "hello" / "plays.json"
        for _ in range(50):
            if saved.exists(): break
            time.sleep(0.1)
        self.assertEqual(json.loads(saved.read_text()), {"hellofan": 1})
        # Its files, and what it adds to the player's pages (its setting is public, so the player gets it).
        r = self.c.get("/plugins/hello/hello.js")
        self.assertIn(b"Axdio.plugin('hello'", r.data); r.close()
        self.assertEqual(self.c.get("/plugins/hello/../server.py").status_code, 404)
        self.assertEqual(self.c.get("/plugins/hello/server.py").status_code, 404)                 # only static/ is served
        page = self.c.get("/", headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}).get_data(as_text=True)
        self.assertIn('<link rel="stylesheet" href="/plugins/hello/hello.css?v=1.0.0">', page)
        self.assertIn('<script src="/plugins/hello/hello.js?v=1.0.0"></script>', page)
        self.assertLess(page.index("/web/desktop/desktop.js"), page.index("/plugins/hello/hello.js"))
        info = json.loads(re.search(r'<script type="application/json" id="axdio-plugins">(.*?)</script>', page).group(1))
        self.assertEqual(info["plugins"]["hello"], {"name": "Hello", "version": "1.0.0", "config": {"hello_greeting": "Hello"}})
        self.assertIn("/plugins/hello/hello.js", self.c.get("/x/hello/main").get_data(as_text=True))     # the plugin's own page address
        self.assertEqual(self.c.get("/api/branding").get_json()["settings"]["plugins"]["hello"]["config"], {"hello_greeting": "Hello"})
        self.assertIn("hello", [s["id"] for s in a.get("/api/admin/v2/config").get_json()["schema"]])
        # What its player script keeps for each listener.
        self.assertEqual(anon.put("/api/plugin-store/hello/announce", json={"value": True}).status_code, 401)
        self.assertEqual(self.c.put("/api/plugin-store/hello/announce", json={"value": True}, headers=hu).status_code, 200)
        self.assertEqual(self.c.get("/api/plugin-store/hello/announce", headers=hu).get_json()["value"], True)
        self.assertEqual(self.c.get("/api/plugin-store/hello", headers=hu).get_json(), {"announce": True})
        self.assertEqual(self.c.put("/api/plugin-store/hello/x", json={"value": "a" * 70000}, headers=hu).status_code, 400)
        self.assertEqual(self.c.put("/api/plugin-store/hello/bad key", json={"value": 1}, headers=hu).status_code, 400)
        self.assertEqual(self.c.get("/api/user/export", headers=hu).get_json()["account"]["plugins"], {"hello": {"announce": True}})
        # Turned off: nothing of it is used, and back on.
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/hello", json={"enabled": False}).get_json()["plugins"]}
        self.assertEqual((v["hello"]["enabled"], v["hello"]["loaded"]), (False, False))
        self.assertEqual(self.c.get("/api/plugins/hello/stats", headers=hu).status_code, 404)
        self.assertNotIn("/plugins/hello/", self.c.get("/", headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}).get_data(as_text=True))
        self.assertNotIn("hello", [s["id"] for s in a.get("/api/admin/v2/config").get_json()["schema"]])
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/hello", json={"enabled": True}).get_json()["plugins"]}
        self.assertTrue(v["hello"]["loaded"])
        self.assertEqual(self.c.get("/api/plugins/hello/stats", headers=hu).get_json()["plays"], 1)      # its data was kept
        # A file-installed plugin is updated by installing a newer file: its settings, data and choices are kept.
        newer = self.copy_example("hello", "1.1.0")
        a.post("/api/admin/v2/plugins/hello", json={"auto_update": True})
        self.settings(hello_greeting="Hi there")
        pv2, v = self.install(a, files={"file": (io.BytesIO(zip_of(newer)), "hello-1.1.0.zip")})
        self.assertEqual(pv2["replaces"], {"version": "1.0.0", "source": "Uploaded file · hello.zip", "same_source": False, "auto_update": True})
        self.assertEqual((v["hello"]["installed"], v["hello"]["auto_update"]), ("1.1.0", True))
        self.assertEqual(self.c.get("/api/plugins/hello/stats", headers=hu).get_json(), {"user": "hellofan", "plays": 1, "greeting": "Hi there"})
        self.assertEqual(a.post("/api/admin/v2/plugins/hello", json={"action": "update"}).status_code, 200)
        v = self.wait_job(a)
        self.assertEqual(v["job"]["state"], "error")
        self.assertIn("installed from a file", v["job"]["message"])
        # Removed, with what it saved.
        v = self.remove(a, "hello", delete_data=True)
        self.assertNotIn("hello", v)
        self.assertFalse((server.PLUGIN_LOCAL / "hello").exists())
        self.assertFalse((server.PLUGIN_DATA / "hello").exists())
        self.assertEqual(self.c.get("/plugins/hello/hello.js").status_code, 404)
        with server._db_lock: self.assertEqual(server.db().execute("SELECT COUNT(*) FROM plugin_store WHERE plugin = 'hello'").fetchone()[0], 0)

    def github(self, repo, versions, private_token=None, files_token=None):
        """A fake GitHub repository with a version tag (and archive) for each of `versions`. A private one shows its tags
        to `private_token`, and its files only to `files_token` (the token with "Contents" permission, by default the same)."""
        files_token = files_token or private_token
        def gate(body, who=private_token):
            return (lambda token: body if token in (who, files_token) and (who != files_token or token == files_token) else None) if private_token else body
        base = f"https://api.github.com/repos/{repo}"
        self.web.routes[f"{base}/tags?per_page=100"] = gate([{"name": f"v{v}"} for v in versions] + [{"name": "nightly"}])
        for v in versions:
            src = self.copy_example("hello", v)
            self.web.routes[f"{base}/tarball/v{v}"] = gate(tar_of(src, f"{repo.replace('/', '-')}-abc{v}"), files_token)

    def test_a_plugin_from_github_updates_itself(self):
        a = self.admin()
        self.github("someone/hello-plugin", ["1.0.0", "1.1.0"])
        pv, v = self.install(a, {"link": "https://github.com/someone/hello-plugin"})
        self.assertEqual((pv["version"], pv["source"], pv["source_url"], pv["private"]), ("1.1.0", "GitHub · someone/hello-plugin", "https://github.com/someone/hello-plugin", False))
        h = v["hello"]
        self.assertEqual((h["installed"], h["source_type"], h["can_update"], h["update"]), ("1.1.0", "github", True, False))
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/check").get_json()["plugins"]}
        self.assertFalse(v["hello"]["update"])
        # A new release: found, and installed (it would be on its own with automatic updates on).
        self.github("someone/hello-plugin", ["1.0.0", "1.1.0", "1.2.0"])
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/check").get_json()["plugins"]}
        self.assertEqual((v["hello"]["update"], v["hello"]["latest"]), (True, "1.2.0"))
        a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        v = {p["id"]: p for p in self.wait_job(a)["plugins"]}
        self.assertEqual((v["hello"]["installed"], v["hello"]["update"]), ("1.2.0", False))
        a.post("/api/admin/v2/plugins/hello", json={"action": "reinstall"})
        self.assertEqual(self.wait_job(a)["job"]["state"], "done")
        self.assertIn(("https://api.github.com/repos/someone/hello-plugin/tarball/v1.2.0", None, "GET"), self.web.calls)
        self.remove(a, "hello", delete_data=True)

    def test_a_private_repository_needs_a_token_and_keeps_it(self):
        a = self.admin()
        self.github("me/private-hello", ["2.0.0"], private_token="secret-token-123")
        r = a.post("/api/admin/v2/plugins/inspect", json={"link": "me/private-hello"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("private repository, add an access token", r.get_json()["error"])
        # A token that can't see the repository, and one that sees it but lacks the "Contents" permission, are told apart.
        r = a.post("/api/admin/v2/plugins/inspect", json={"link": "me/private-hello", "token": "someone-elses-token"})
        self.assertIn("doesn't show me/private-hello to this access token", r.get_json()["error"])
        self.github("me/private-hello", ["2.0.0"], private_token="metadata-only-token", files_token="secret-token-123")
        r = a.post("/api/admin/v2/plugins/inspect", json={"link": "me/private-hello", "token": "metadata-only-token"})
        self.assertIn("Contents to Read-only", r.get_json()["error"])
        self.github("me/private-hello", ["2.0.0"], private_token="secret-token-123")
        self.web.calls.clear()
        pv, v = self.install(a, {"link": "me/private-hello", "token": "secret-token-123"})
        self.assertTrue(pv["private"])
        self.assertEqual((v["hello"]["installed"], v["hello"]["private"], v["hello"]["can_token"]), ("2.0.0", True, True))
        # The token is used for this repository only, never shown, and kept where only the server can read it.
        self.assertTrue(all(t == "secret-token-123" and u.startswith("https://api.github.com/repos/me/private-hello/") for u, t, _ in self.web.calls))
        listing = a.get("/api/admin/v2/plugins").get_data(as_text=True)
        self.assertNotIn("secret-token-123", listing)
        self.assertNotIn("secret-token-123", server.ACTIVITY_FILE.read_text() if server.ACTIVITY_FILE.exists() else "")
        self.assertEqual(oct(server.PLUGINS_FILE.stat().st_mode & 0o777), "0o600")
        self.github("me/private-hello", ["2.0.0", "2.1.0"], private_token="secret-token-123")
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/check").get_json()["plugins"]}
        self.assertEqual(v["hello"]["latest"], "2.1.0")
        # A new token replaces it; an empty one removes it (and the repository can't be read then).
        a.post("/api/admin/v2/plugins/hello", json={"token": ""})
        self.assertFalse({p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}["hello"]["private"])
        a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        v = self.wait_job(a)
        self.assertEqual(v["job"]["state"], "error")
        self.assertIn("add an access token", v["job"]["message"])
        a.post("/api/admin/v2/plugins/hello", json={"token": "secret-token-123"})
        a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        self.assertEqual({p["id"]: p for p in self.wait_job(a)["plugins"]}["hello"]["installed"], "2.1.0")
        self.remove(a, "hello", delete_data=True)

    def test_tokens_stay_with_their_host(self):
        # A redirect to another host drops the token (GitHub's archive downloads redirect to a signed address).
        h = server._TokenSafeRedirect()
        import urllib.request as ur
        req = ur.Request("https://api.github.com/repos/a/b/tarball/v1", headers={"Authorization": "Bearer t"})
        new = h.redirect_request(req, None, 302, "Found", {}, "https://codeload.github.com/a/b/legacy.tar.gz/v1?token=x")
        self.assertIsNone(new.get_header("Authorization"))
        new = h.redirect_request(req, None, 302, "Found", {}, "https://api.github.com/repositories/1/tarball/v1")
        self.assertEqual(new.get_header("Authorization"), "Bearer t")

    def test_server_code_events_filters_and_pages(self):
        a = self.admin()
        self.register("prober")
        tok = self.token("prober")
        hu = {"X-Auth-Token": tok}
        src = self.probe(settings={"id": "probe", "title": "Probe", "fields": [{"key": "probe_level", "type": "number", "label": "Level", "default": 3, "public": True},
                                                                                  {"key": "probe_key", "type": "secret", "label": "Key", "default": "", "public": True}]})
        pv, v = self.install(a, {"folder": str(src)})
        self.assertEqual((pv["source"], v["probe"]["kind"], v["probe"]["adds"]["server"]), (f"Folder · {src}", "folder", True))
        mod = sys.modules["axdio_plugins.probe"]
        anon = server.app.test_client()
        self.assertEqual(anon.get("/api/plugins/probe/hi/there").get_json(), {"hi": "there", "user": None, "state": {"n": 1}})
        self.assertEqual(anon.get("/api/plugins/probe/mine").status_code, 401)
        server._store_put("probe", "prober", "note", "hi")
        self.assertEqual(self.c.get("/api/plugins/probe/mine", headers=hu).get_json(), {"user": "prober", "store": "hi"})
        with server._db_lock: self.assertEqual(server.db().execute("SELECT value FROM plugin_store WHERE plugin='probe' AND user='prober' AND key='seen'").fetchone()[0], "true")
        r = self.c.get("/api/plugins/probe/boom")
        self.assertEqual(r.status_code, 500)
        self.assertIn("kaboom", {p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}["probe"]["note"])
        # Its own pages: for listeners signed in, and for admins.
        self.assertEqual(anon.get("/plugins/probe/page").status_code, 302)
        self.assertIn(b"probe page", self.c.get("/plugins/probe/page", headers=hu).data)
        self.assertEqual(self.c.get("/plugins/probe/secret", headers=hu).status_code, 404)
        self.assertEqual(a.get("/plugins/probe/secret").data, b"admins only")
        # Events, filters and a scheduled job.
        self.c.post("/api/auth/login", json={"username": "prober", "password": "long-password-1"})
        self.c.post("/api/user/record_play", json={"rel_path": self.rel("Opening")}, headers=hu)
        server.refresh_library_entry(self.rel("Second Song"))
        self.settings(probe_level=5)
        for _ in range(60):
            kinds = {e[0] for e in mod.SEEN}
            if {"play", "library", "signed_in", "settings", "job"} <= kinds: break
            time.sleep(0.1)
        self.assertIn(("play", "prober", self.rel("Opening")), mod.SEEN)
        self.assertIn(("library", (self.rel("Second Song"),)), mod.SEEN)
        self.assertIn(("signed_in", "prober", "password"), mod.SEEN)
        self.assertIn(("settings", ("probe_level",)), mod.SEEN)
        self.assertIn(("job",), mod.SEEN)
        page = self.c.get("/", headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}).get_data(as_text=True)
        self.assertIn("<!--probe:app--></body>", page)
        self.assertIn('/plugins/probe/probe.js?v=0.1.0', page)
        info = json.loads(re.search(r'id="axdio-plugins">(.*?)</script>', page).group(1))
        self.assertEqual(info["plugins"]["probe"]["config"], {"probe_level": 5})          # secret settings never reach the player
        self.assertTrue(self.c.get("/api/branding").get_json()["settings"]["probe"])
        # Changed on disk, the folder says there's an update; reinstalling it loads the new code without a restart.
        (src / "server.py").write_text(PROBE_SERVER.replace('"hi": name', '"hello": name'))
        v = {p["id"]: p for p in a.post("/api/admin/v2/plugins/check").get_json()["plugins"]}
        self.assertTrue(v["probe"]["update"])
        a.post("/api/admin/v2/plugins/probe", json={"action": "update"})
        self.assertEqual(self.wait_job(a)["job"]["state"], "done")
        self.assertEqual(self.c.get("/api/plugins/probe/hi/you").get_json()["hello"], "you")
        # Safe mode: installed, but nothing of it runs.
        server.SAFE_MODE = True
        try:
            self.assertEqual(self.c.get("/plugins/probe/probe.js").status_code, 404)
            self.assertNotIn("/plugins/probe/", self.c.get("/", headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}).get_data(as_text=True))
            self.assertTrue(a.get("/api/admin/v2/plugins").get_json()["safe_mode"])
        finally:
            server.SAFE_MODE = False
        self.remove(a, "probe", delete_data=True)
        self.assertNotIn("axdio_plugins.probe", sys.modules)
        self.assertEqual(self.c.get("/api/plugins/probe/hi/x").status_code, 404)
        self.assertNotIn("probe_level", server.SCHEMA_FIELDS)

    def test_a_plugin_that_cant_start_says_why(self):
        a = self.admin()
        src = self.probe()
        (src / "server.py").write_text("def register(api):\n    raise RuntimeError('missing a thing')\n")
        pv, v = self.install(a, {"folder": str(src)}, ok=False)
        self.assertIn("missing a thing", v["probe"]["error"])
        self.assertFalse(v["probe"]["loaded"])
        self.assertEqual(self.c.get("/plugins/probe/probe.js").status_code, 404)
        self.remove(a, "probe")

    def test_a_python_package_plugin(self):
        a = self.admin()
        d = self.tmp / f"pkg-{time.time_ns()}"
        (d / "axdio_pkgdemo" / "static").mkdir(parents=True)
        (d / "pyproject.toml").write_text('''[build-system]
requires = ["setuptools>=61"]
build-backend = "setuptools.build_meta"

[project]
name = "axdio-pkgdemo"
version = "0.3.0"
description = "A packaged plugin for the tests."
license = {text = "MIT"}
authors = [{name = "Tester"}]
dependencies = ["fake-dep"]

[project.entry-points."axdio.plugins"]
pkgdemo = "axdio_pkgdemo"

[tool.setuptools]
packages = ["axdio_pkgdemo"]

[tool.setuptools.package-data]
axdio_pkgdemo = ["static/*"]
''')
        (d / "axdio_pkgdemo" / "__init__.py").write_text('''AXDIO_API = 2
from flask import jsonify
import fake_dep

def register(api):
    api.client(style="demo.css")
    api.route("value", access="public")(lambda: jsonify({"value": fake_dep.VALUE, "dir": api.dir.name}))
''')
        (d / "axdio_pkgdemo" / "static" / "demo.css").write_text("body { --demo: 1; }\n")
        pv, v = self.install(a, {"folder": str(d)})
        self.assertEqual((pv["id"], pv["name"], pv["author"], pv["license"], pv["requires"]), ("pkgdemo", "Pkgdemo", "Tester", "MIT", ["fake-dep"]))
        self.assertEqual((v["pkgdemo"]["kind"], v["pkgdemo"]["installed"]), ("package", "0.3.0"))
        self.assertIn("fake-dep", server.plugin_versions())
        self.assertEqual(self.c.get("/api/plugins/pkgdemo/value").get_json(), {"value": 42, "dir": "axdio_pkgdemo"})
        r = self.c.get("/plugins/pkgdemo/demo.css"); self.assertIn(b"--demo", r.data); r.close()
        # Removing it uninstalls it and what only it needed.
        self.remove(a, "pkgdemo")
        self.assertNotIn("axdio-pkgdemo", server.plugin_versions())
        self.assertNotIn("fake-dep", server.plugin_versions())

    def test_a_package_made_for_older_axdio(self):
        # Plugins made for Axdio 2.8-2.11 had no manifest or entry point: their module's AXDIO_API and register() say
        # what they are, and their package name (without "axdio-") is their id, as those versions knew them.
        a = self.admin()
        d = self.tmp / f"old-{time.time_ns()}"
        (d / "axdio_oldstyle").mkdir(parents=True)
        (d / "pyproject.toml").write_text('[build-system]\nrequires = ["setuptools>=61"]\nbuild-backend = "setuptools.build_meta"\n\n'
                                          '[project]\nname = "axdio-oldstyle"\nversion = "1.2.0"\ndescription = "Made for Axdio 2.10."\n\n'
                                          '[tool.setuptools]\npackages = ["axdio_oldstyle"]\n')
        (d / "axdio_oldstyle" / "__init__.py").write_text('AXDIO_API = 1\nAXDIO_MIN = "2.8.0"\n\ndef register(api):\n'
                                                          '    api.route("ping")(lambda: {"pong": api.version})\n')
        pv, v = self.install(a, {"folder": str(d)})
        self.assertEqual((pv["id"], pv["name"], pv["version"], pv["adds"]["server"]), ("oldstyle", "Oldstyle", "1.2.0", True))
        self.assertEqual((v["oldstyle"]["kind"], v["oldstyle"]["installed"], v["oldstyle"]["error"]), ("package", "1.2.0", None))
        self.assertEqual(a.get("/api/admin/plugins/oldstyle/ping").get_json(), {"pong": 2})
        self.remove(a, "oldstyle")
        self.assertNotIn("axdio-oldstyle", server.plugin_versions())

    def test_a_plugin_from_pypi(self):
        a = self.admin()
        make_wheel(self.wheels, "axdio-fromindex", "1.4.0", {"axdio_fromindex/__init__.py": "AXDIO_API = 2\ndef register(api):\n    api.route('ping', access='public')(lambda: {'pong': True})\n"},
                   entry_points={"axdio.plugins": {"fromindex": "axdio_fromindex"}})
        orig = server.pypi_json
        server.pypi_json = lambda pkg: {"info": {"name": "axdio-fromindex", "version": "1.4.0", "summary": "From the index.", "author": "Someone", "license": "MIT", "requires_dist": None}}
        try:
            pv, v = self.install(a, {"link": "pypi:axdio-fromindex"})
        finally:
            server.pypi_json = orig
        self.assertEqual((pv["name"], pv["version"], pv["source"]), ("Fromindex", "1.4.0", "PyPI · axdio-fromindex"))
        self.assertEqual(v["fromindex"]["installed"], "1.4.0")
        self.assertEqual(self.c.get("/api/plugins/fromindex/ping").get_json(), {"pong": True})
        self.remove(a, "fromindex")
        self.assertNotIn("axdio-fromindex", server.plugin_versions())

    def test_plugins_from_before_2_12_carry_on(self):
        # Axdio 2.8-2.11 installed plugins from a list of its own (the only one was a GitHub release), remembering only
        # their id. The first start of 2.12 finds their package, and where it came from, so they load and update as before.
        a = self.admin()
        make_wheel(self.wheels, "axdio-fakeplug", "1.0.0", {"axdio_fakeplug/__init__.py": FAKE_PLUGIN % "1.0.0", "axdio_fakeplug/static/fake.js": "window.fakeLoaded = true;\n"},
                   requires=["fake-tool"], top_level="axdio_fakeplug")
        server._ensure_env()
        server._pip(["install", "axdio-fakeplug==1.0.0"])
        dist = server._env_dists()["axdio-fakeplug"]
        Path(dist._path, "direct_url.json").write_text(json.dumps({"url": "https://github.com/someone/axdio-fakeplug/archive/refs/tags/v1.0.0.tar.gz", "archive_info": {}}))
        with server._plugins_lock:
            st = server.plugins_state()
            st["plugins"]["fakeplug"] = {"auto_update": True, "installed": 1}
            server.plugins_save(st)
        server.migrate_plugin_records()
        rec = server.plugin_record("fakeplug")
        self.assertEqual((rec["kind"], rec["package"], rec["module"], rec["source"], rec["version"], rec["ref"], rec["auto_update"]),
                         ("package", "axdio-fakeplug", "axdio_fakeplug", {"type": "github", "repo": "someone/axdio-fakeplug", "branch": None}, "1.0.0", "v1.0.0", True))
        server.load_plugins()
        v = {p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}
        self.assertEqual((v["fakeplug"]["name"], v["fakeplug"]["loaded"], v["fakeplug"]["source"]), ("Fakeplug", True, "GitHub · someone/axdio-fakeplug"))
        self.assertEqual(a.get("/api/admin/plugins/fakeplug/hello").get_json(), {"hello": "1.0.0", "on": True})
        self.assertEqual(self.c.get("/api/admin/plugins/fakeplug/hello").status_code, 401)        # admins only
        self.assertEqual([(p["id"], p["script"]) for p in a.get("/api/admin/v2/plugins/ui").get_json()["pages"]], [("fakepage", "/admin/plugins/fakeplug/fake.js")])
        r = a.get("/admin/plugins/fakeplug/fake.js"); self.assertIn(b"fakeLoaded", r.data); r.close()
        self.assertEqual(self.c.get("/admin/plugins/fakeplug/fake.js").status_code, 404)
        self.assertEqual(self.c.get("/plugins/fakeplug/fake.js").status_code, 404)             # its admin page's script isn't public
        r = a.get("/plugins/fakeplug/fake.js"); self.assertEqual(r.status_code, 200); r.close()
        # Its add-ons: one comes with it, one is optional and installed on its own.
        self.assertEqual((v["fake-tool"]["installed"], v["fake-tool"]["part"], v["fake-tool"]["addon_of"]), ("1.0.0", True, "Fakeplug"))
        self.assertIsNone(v["fake-extra"]["installed"])
        r = a.post("/api/admin/v2/plugins/fake-tool", json={"action": "remove"})
        self.assertEqual(r.status_code, 409)
        self.assertIn("comes with Fakeplug", r.get_json()["error"])
        with self.assertRaises(server.PluginMissing):
            with server.plugin_module_session("fake_extra", "fake-extra"): pass
        a.post("/api/admin/v2/plugins/fake-extra", json={"action": "install"})
        v = {p["id"]: p for p in self.wait_job(a)["plugins"]}
        self.assertEqual(v["fake-extra"]["installed"], "3.0.0")
        self.assertEqual(subprocess.run([server.plugin_command("fake-extra")], capture_output=True, text=True, timeout=60).stdout.strip(), "extra ok")
        a.post("/api/admin/v2/plugins/fake-extra", json={"action": "remove"})
        v = {p["id"]: p for p in self.wait_job(a)["plugins"]}
        self.assertIsNone(v["fake-extra"]["installed"])
        self.assertNotIn("fake-extra", server.plugin_versions())
        self.assertIn("fake-tool", server.plugin_versions())
        # Removing the plugin takes its add-ons, and what they brought along, with it.
        v = self.remove(a, "fakeplug")
        self.assertNotIn("fakeplug", v); self.assertNotIn("fake-tool", v)
        self.assertEqual(a.get("/api/admin/plugins/fakeplug/hello").status_code, 404)
        self.assertEqual(a.get("/api/admin/v2/plugins/ui").get_json()["pages"], [])
        self.assertNotIn("fakeplug", [s["id"] for s in a.get("/api/admin/v2/config").get_json()["schema"]])
        self.assertFalse(server.PLUGIN_ENV.exists(), (server.plugins_state(), server.plugin_versions()))
        self.assertEqual(a.get("/api/admin/v2/system").get_json()["plugins"], {})

    def test_catalogs_list_plugins_to_install(self):
        a = self.admin()
        self.web.routes["https://plugins.example.com/list.json"] = {"name": "Example list", "plugins": [
            {"id": "hello", "name": "Hello", "description": "Says hello.", "author": "Axdio", "source": "https://github.com/someone/hello-plugin"},
            {"name": "Broken", "source": "not a link at all"}, "junk"]}
        v = a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://plugins.example.com/list.json"}).get_json()
        self.assertEqual([(c["name"], c["count"]) for c in v["catalogs"]], [("Example list", 1)])
        self.assertEqual([(p["name"], p["source"], p["catalog"]) for p in v["available"]], [("Hello", "https://github.com/someone/hello-plugin", "Example list")])
        self.web.routes["https://plugins.example.com/nope.json"] = b"<html>"
        self.assertEqual(a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://plugins.example.com/nope.json"}).status_code, 400)
        v = a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://plugins.example.com/list.json", "remove": True}).get_json()
        self.assertEqual((v["catalogs"], v["available"]), ([], []))

    # --- The Plugin Store ---
    PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 40

    def store_setup(self):
        """An official catalog in the new format (relative links) and another in the first format."""
        self.real_official, server.OFFICIAL_CATALOG = server.OFFICIAL_CATALOG, "https://cat.example.com/axdio/plugins.json"
        self.addCleanup(setattr, server, "OFFICIAL_CATALOG", self.real_official)
        self.addCleanup(server.cfg_save, {"plugins_official_catalog": True, "plugins_github_discovery": True, "plugins_github_token": ""})
        server.cfg_save({"plugins_github_discovery": False})
        with server._plugins_lock:
            st = server.plugins_state(); st.pop("official", None); st.pop("github", None); st["catalogs"] = []; server.plugins_save(st)
        server._store_readmes.clear()
        self.web.routes["https://cat.example.com/axdio/plugins.json"] = {"name": "Axdio plugins", "format": 2, "plugins": [
            {"id": "midnight", "name": "Midnight", "description": "A theme.", "source": "packages/midnight.zip", "category": "themes",
             "icon": "icons/midnight.png", "screenshots": ["shots/1.png", "javascript:alert(1)", "http://elsewhere.example.com/2.png"],
             "readme": "../docs/midnight.md", "featured": True, "tags": ["Dark", ""], "added": "2026-09-26", "axdio": "2.12.0",
             "sha256": "AB" * 32, "size": 1052, "adds": {"app": True, "share": True},
             "versions": [{"version": "1.0.0", "date": "2026-09-26", "notes": "First."}, {"version": "1.1.0", "date": "2026-10-01", "sha256": "nope"}]},
            {"id": "future", "name": "Future", "source": "https://github.com/someone/future", "category": "made-up", "axdio": "99.0.0"},
            {"id": "old-api", "name": "Old API", "source": "https://github.com/someone/old-api", "api": 9},
            {"id": "ceiling", "name": "Ceiling", "source": "https://github.com/someone/ceiling", "axdio_max": "2.0.0"},
            {"name": "No source"}, {"id": "BAD ID", "name": "Bad id", "source": "someone/bad-id"}]}
        self.web.routes["https://other.example.com/list.json"] = {"name": "Other list", "plugins": [
            {"id": "midnight", "name": "Midnight copy", "source": "https://github.com/someone/midnight"},
            {"id": "lyrics", "name": "Lyrics", "description": "Old format.", "source": "https://github.com/someone/lyrics"}]}

    def test_store_lists_every_catalog_once_with_compatibility(self):
        a = self.admin()
        self.store_setup()
        self.assertEqual(a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://other.example.com/list.json"}).status_code, 200)
        v = a.get("/api/admin/v2/plugins/store").get_json()
        by = {p["key"]: p for p in v["plugins"]}
        self.assertEqual(list(by), ["midnight", "future", "old-api", "ceiling", "bad-id", "lyrics"])
        m = by["midnight"]
        # Relative links are relative to the catalog; links that aren't https (or the catalog's own host) are dropped.
        self.assertEqual(m["source"], "https://cat.example.com/axdio/packages/midnight.zip")
        self.assertEqual(m["icon"], "https://cat.example.com/axdio/icons/midnight.png")
        self.assertEqual(m["screenshots"], ["https://cat.example.com/axdio/shots/1.png"])
        self.assertEqual(m["readme"], "https://cat.example.com/docs/midnight.md")
        self.assertEqual((m["official"], m["catalog"], m["also_in"], m["featured"], m["tags"]), (True, "Axdio", ["Other list"], True, ["dark"]))
        self.assertEqual((m["version"], m["updated"], m["sha256"], m["size"]), ("1.1.0", "2026-10-01", "ab" * 32, 1052))
        self.assertEqual([x["version"] for x in m["versions"]], ["1.1.0", "1.0.0"])
        self.assertEqual(m["versions"][0]["sha256"], "")
        self.assertEqual(m["adds"]["share"], True); self.assertEqual(m["adds"]["server"], False)
        self.assertEqual(m["compat"]["level"], "ok")
        self.assertEqual(by["future"]["compat"]["level"], "block"); self.assertIn("99.0.0", by["future"]["compat"]["why"])
        self.assertEqual(by["old-api"]["compat"]["level"], "block")
        self.assertEqual(by["ceiling"]["compat"]["level"], "warn")
        self.assertEqual(by["future"]["category"], "other")
        self.assertEqual((by["bad-id"]["id"], by["bad-id"]["source"]), ("", "someone/bad-id"))
        self.assertEqual((by["lyrics"]["official"], by["lyrics"]["category"], by["lyrics"]["adds"]), (False, "other", None))
        self.assertEqual({c["id"]: c["count"] for c in v["categories"]}["themes"], 1)
        self.assertEqual([(s["name"], s["count"], s["enabled"]) for s in v["sources"]], [("Axdio", 4 + 1, True), ("Other list", 2, True), ("GitHub", 0, False)])
        # The old Plugins page list still works, with the first format.
        self.assertIn("Lyrics", [p["name"] for p in a.get("/api/admin/v2/plugins").get_json()["available"]])
        # The official catalog is looked at again only when it's old (or asked to).
        n = len(self.web.calls)
        a.get("/api/admin/v2/plugins/store")
        self.assertEqual(len(self.web.calls), n)
        a.get("/api/admin/v2/plugins/store?refresh=1")
        self.assertGreater(len(self.web.calls), n)
        # Each catalog can be turned off, the official one too (that's a setting).
        v = a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://other.example.com/list.json", "enabled": False}).get_json()
        self.assertEqual([p["key"] for p in v["store"]["plugins"]], ["midnight", "future", "old-api", "ceiling", "bad-id"])
        self.assertEqual(v["available"], [])
        v = a.post("/api/admin/v2/plugins/catalogs", json={"official": True, "enabled": False}).get_json()
        self.assertEqual(v["store"]["plugins"], [])
        self.assertFalse(server.cfg()["plugins_official_catalog"])
        self.assertEqual(a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://nowhere.example.com/x.json", "enabled": True}).status_code, 404)
        v = a.post("/api/admin/v2/plugins/catalogs", json={"url": "https://other.example.com/list.json", "enabled": True}).get_json()
        self.assertEqual([p["key"] for p in v["store"]["plugins"]], ["midnight", "lyrics"])
        self.assertEqual(v["store"]["plugins"][0]["name"], "Midnight copy")
        # A catalog that can't be reached keeps what it had, and says why.
        server.cfg_save({"plugins_official_catalog": True})
        self.web.routes.pop("https://cat.example.com/axdio/plugins.json")
        v = a.get("/api/admin/v2/plugins/store?refresh=1").get_json()
        self.assertTrue(v["sources"][0]["error"]); self.assertEqual(v["sources"][0]["count"], 5)
        # Listeners can't see any of it.
        self.assertEqual(server.app.test_client().get("/api/admin/v2/plugins/store").status_code, 401)

    GH_SEARCH = "https://api.github.com/search/repositories?q=" + urllib.parse.quote("topic:axdio-plugin fork:false archived:false") + "&sort=updated&order=desc&per_page=100"

    def gh_repo(self, full, **kw):
        return {"full_name": full, "name": full.split("/")[1], "owner": {"login": full.split("/")[0]}, "default_branch": "main",
                "description": f"{full} on GitHub", "html_url": f"https://github.com/{full}", "stargazers_count": 3, "topics": ["axdio-plugin"],
                "created_at": "2026-10-01T10:00:00Z", "pushed_at": "2026-11-20T10:00:00Z", "updated_at": "2026-11-20T10:00:00Z", **kw}

    def gh_setup(self):
        self.store_setup()
        server.cfg_save({"plugins_github_discovery": True})
        self.repos = [self.gh_repo("someone/lyrics-plus", stargazers_count=42), self.gh_repo("other/no-manifest", license={"spdx_id": "MIT"}, topics=["axdio-plugin", "themes", "dark"]),
                      self.gh_repo("someone/a-fork", fork=True), self.gh_repo("copycat/midnight")]
        self.web.routes[self.GH_SEARCH] = lambda token: ({"total_count": 4, "items": self.repos}, {"X-RateLimit-Remaining": "9"})
        raw = "https://raw.githubusercontent.com"
        self.web.routes[f"{raw}/someone/lyrics-plus/main/axdio-plugin.json"] = {
            "id": "lyrics-plus", "name": "Lyrics Plus", "description": "Better lyrics.", "version": "1.0.0", "axdio": "2.12.0", "category": "player",
            "icon": "store/icon.png", "screenshots": ["store/1.png"], "server": "plugin.py", "app": {"scripts": ["app.js"]}, "requires": ["requests>=2"]}
        self.web.routes[f"{raw}/copycat/midnight/main/axdio-plugin.json"] = {"id": "midnight", "name": "Midnight (copy)"}
        rel = "https://api.github.com/repos/{}/releases?per_page=20"
        self.web.routes[rel.format("someone/lyrics-plus")] = ([
            {"tag_name": "v1.2.0", "published_at": "2026-11-18T09:00:00Z", "body": "- Faster"}, {"tag_name": "v1.3.0-beta", "prerelease": True},
            {"tag_name": "v2.0.0", "draft": True}, {"tag_name": "nightly"}, {"tag_name": "v1.1.0", "published_at": "2026-11-01T09:00:00Z"}], {"X-RateLimit-Remaining": "50"})
        self.web.routes[rel.format("other/no-manifest")] = []
        self.web.routes[rel.format("copycat/midnight")] = []

    def gh_calls(self, since):
        return sorted(u for u, _, _ in self.web.calls[since:] if "github" in u)

    def gh_age(self, seconds):
        with server._plugins_lock:
            st = server.plugins_state(); st["github"]["checked"] -= seconds; server.plugins_save(st)

    def test_store_finds_plugins_on_github(self):
        a = self.admin()
        self.gh_setup()
        v = a.get("/api/admin/v2/plugins/store").get_json()
        by = {p["key"]: p for p in v["plugins"]}
        self.assertEqual([k for k in by if by[k]["discovered"]], ["lyrics-plus", "no-manifest"])     # not forks; a catalog's entry wins
        self.assertEqual((by["midnight"]["catalog"], by["midnight"]["also_in"]), ("Axdio", ["GitHub"]))
        lp = by["lyrics-plus"]
        self.assertEqual((lp["name"], lp["catalog"], lp["catalog_key"], lp["official"], lp["source"], lp["repo"], lp["stars"]),
                         ("Lyrics Plus", "GitHub", "github", False, "https://github.com/someone/lyrics-plus", "someone/lyrics-plus", 42))
        # The newest release is its version (not drafts or pre-releases), with the release notes; links are relative to the repository.
        self.assertEqual((lp["version"], [x["version"] for x in lp["versions"]], lp["versions"][0]["notes"], lp["updated"]), ("1.2.0", ["1.2.0", "1.1.0"], "- Faster", "2026-11-20"))
        self.assertEqual(lp["icon"], "https://raw.githubusercontent.com/someone/lyrics-plus/main/store/icon.png")
        self.assertEqual((lp["category"], lp["adds"]["server"], lp["adds"]["app"], lp["adds"]["requires"], lp["compat"]["level"]), ("player", True, True, ["requests>=2"], "ok"))
        # Without a manifest, what the repository says (a plugin that's a Python package); a topic can be its category.
        nm = by["no-manifest"]
        self.assertEqual((nm["name"], nm["author"], nm["license"], nm["category"], nm["tags"], nm["adds"], nm["homepage"], nm["id"]),
                         ("no-manifest", "other", "MIT", "themes", ["themes", "dark"], None, "https://github.com/other/no-manifest", ""))
        src = v["sources"][-1]
        self.assertEqual((src["key"], src["discovered"], src["count"], src["enabled"], src["token"], src["error"]), ("github", True, 3, True, False, None))
        # Kept: the Store doesn't ask GitHub again for hours, and "Look again" at most once a minute.
        n = len(self.web.calls)
        a.get("/api/admin/v2/plugins/store"); a.get("/api/admin/v2/plugins/store?refresh=1")
        self.assertEqual(self.gh_calls(n), [])
        # When it looks again, only repositories that changed are read again.
        self.gh_age(61)
        self.repos[1] = dict(self.repos[1], pushed_at="2026-12-01T10:00:00Z")
        n = len(self.web.calls)
        a.get("/api/admin/v2/plugins/store?refresh=1")
        self.assertEqual(self.gh_calls(n), sorted([self.GH_SEARCH, "https://api.github.com/repos/other/no-manifest/releases?per_page=20",
                                                   "https://raw.githubusercontent.com/other/no-manifest/main/axdio-plugin.json"]))
        # When GitHub says to wait, the Store keeps what it found and waits.
        def limited(token):
            raise server.PluginSourceError("limited", 403, {"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": str(int(time.time()) + 1800)})
        self.web.routes[self.GH_SEARCH] = limited
        self.gh_age(server.GITHUB_STALE + 1)
        v = a.get("/api/admin/v2/plugins/store").get_json()
        src = v["sources"][-1]
        self.assertEqual(src["count"], 3); self.assertIn("wait", src["error"])
        self.assertAlmostEqual(src["wait_until"], time.time() + 1800, delta=60)
        self.assertIn("lyrics-plus", [p["key"] for p in v["plugins"]])
        self.gh_age(server.GITHUB_STALE + 1)
        n = len(self.web.calls)
        a.get("/api/admin/v2/plugins/store?refresh=1")
        self.assertEqual(self.gh_calls(n), [])
        # It can be turned off (a setting), and back on.
        v = a.post("/api/admin/v2/plugins/catalogs", json={"discovered": True, "enabled": False}).get_json()
        self.assertFalse(server.cfg()["plugins_github_discovery"])
        self.assertEqual([p["key"] for p in v["store"]["plugins"] if p["discovered"]], [])
        self.assertFalse(v["store"]["sources"][-1]["enabled"])
        n = len(self.web.calls)
        a.get("/api/admin/v2/plugins/store?refresh=1")
        self.assertEqual(self.gh_calls(n), [])
        server.cfg_save({"plugins_github_discovery": True})
        # Its README is the repository's.
        self.web.routes["https://raw.githubusercontent.com/someone/lyrics-plus/HEAD/README.md"] = b"# Lyrics Plus"
        self.assertEqual(a.get("/api/admin/v2/plugins/store/lyrics-plus/readme").get_json()["text"], "# Lyrics Plus")

    def test_github_discovery_saves_requests(self):
        """Without a token the look reads a limited number of repositories' releases (the rest wait for the next look),
        and a token, when there is one, goes only to GitHub's API."""
        a = self.admin()
        self.gh_setup()
        real, server.GITHUB_RELEASES_NO_TOKEN = server.GITHUB_RELEASES_NO_TOKEN, 0
        self.addCleanup(setattr, server, "GITHUB_RELEASES_NO_TOKEN", real)
        v = a.get("/api/admin/v2/plugins/store").get_json()
        lp = next(p for p in v["plugins"] if p["key"] == "lyrics-plus")
        self.assertEqual((lp["version"], lp["versions"]), ("1.0.0", []))           # the manifest's, until its releases are read
        self.assertFalse([u for u, _, _ in self.web.calls if "/releases" in u])
        server.cfg_save({"plugins_github_token": "ghp_TestToken123"})
        self.gh_age(61)
        n = len(self.web.calls)
        v = a.get("/api/admin/v2/plugins/store?refresh=1").get_json()
        lp = next(p for p in v["plugins"] if p["key"] == "lyrics-plus")
        self.assertEqual(lp["version"], "1.2.0")
        self.assertTrue(v["sources"][-1]["token"])
        calls = self.web.calls[n:]
        self.assertTrue([u for u, _, _ in calls if "/releases" in u])
        for u, token, _ in calls:
            if "github" in u: self.assertEqual(token, "ghp_TestToken123" if u.startswith("https://api.github.com/") else None, u)
        # Nothing about GitHub is shown to listeners, and the token isn't in the Store's answer.
        self.assertNotIn("ghp_TestToken123", json.dumps(v))

    def test_github_entries_are_checked(self):
        e = server.github_entry
        self.assertIsNone(e({"full_name": "../etc"}, {}, []))
        self.assertIsNone(e(self.gh_repo("a/b", private=True), {}, []))
        self.assertIsNone(e(self.gh_repo("a/b", archived=True), {}, []))
        x = e(self.gh_repo("a/b"), {"id": "BAD ID", "name": ["not", "text"], "icon": "javascript:alert(1)", "screenshots": "nope", "api": "x", "category": "weird"}, [])
        self.assertEqual((x["id"], x["name"], x["icon"], x["screenshots"], x["api"], x["category"]), ("", "b", "", [], None, "other"))
        self.assertEqual(e(self.gh_repo("a/b"), {"api": "9"}, [])["api"], 9)
        self.assertEqual(server.store_compat(e(self.gh_repo("a/b"), {"api": 9}, []))["level"], "block")

    def test_versions_compare_like_people_read_them(self):
        V = server._vtuple
        self.assertEqual(V("1.2"), V("1.2.0")); self.assertEqual(V("v1.2.0"), V("1.2.0")); self.assertEqual(V("1.0.0+build.5"), V("1.0.0"))
        self.assertGreater(V("1.10.0"), V("1.9.0")); self.assertGreater(V("2.33.0"), V("2.12.0"))
        # A test version comes before its release, in the order they're made; after the release before it.
        order = ["1.2.9", "2.0.0.dev1", "2.0.0a1", "2.0.0-beta.2", "2.0.0-beta.10", "2.0.0rc1", "2.0.0", "2.0.0.post1", "2.0.1"]
        self.assertEqual(sorted(reversed(order), key=V), order)
        self.assertLess(V(""), V("0.1")); self.assertLess(V("nightly"), V("1.0"))
        self.assertTrue(server._test_version("2.0.0-rc.1")); self.assertFalse(server._test_version("2.0.0")); self.assertFalse(server._test_version("nightly"))
        # Updates: a release after its release candidate is one; the same version written shorter isn't.
        gh = {"source": {"type": "github"}}
        self.assertTrue(server.has_update(dict(gh, version="2.0.0-rc.1"), {"version": "2.0.0"}))
        self.assertFalse(server.has_update(dict(gh, version="1.2"), {"version": "1.2.0"}))
        self.assertTrue(server.has_update({"source": {"type": "pypi"}, "version": "1.0.0rc1"}, {"version": "1.0.0"}))
        self.assertFalse(server.has_update({"source": {"type": "pypi"}, "version": "1.0.0"}, {"version": "1.0.0rc1"}))

    def test_catalog_entries_in_both_formats(self):
        base = "https://cat.example.com/x/plugins.json"
        # The first format: just what's needed to install it.
        old = server.catalog_entry({"id": "lyrics", "name": "Lyrics", "description": "Old format.", "source": "https://github.com/someone/lyrics"}, base)
        self.assertEqual((old["id"], old["version"], old["versions"], old["adds"], old["category"], old["sha256"], old["icon"]), ("lyrics", "", [], None, "other", "", ""))
        self.assertEqual(server.store_compat(old)["level"], "ok")
        for bad in ({"name": "No source"}, {"source": "https://github.com/a/b"}, {"name": "Bad", "source": "ftp://x"}, "junk", None):
            self.assertIsNone(server.catalog_entry(bad, base), bad)
        # The second: versions in version order (1.10 after 1.9); the newest release is its version, not a test version.
        p = {"id": "b", "name": "B", "source": "b.zip", "axdio": "2.12.0", "versions": [
            {"version": "2.0.0-beta.1", "date": "2026-12-01", "source": "b-2b1.zip"},
            {"version": "1.9.0", "date": "2026-11-01", "source": "b-19.zip", "sha256": "9" * 64},
            {"version": "1.10.0", "date": "2026-11-15", "source": "b.zip", "axdio": "99.0.0"},
            {"date": "2026-01-01"}, "junk"]}
        e = server.catalog_entry(p, base)
        self.assertEqual([(v["version"], v["test"]) for v in e["versions"]], [("2.0.0-beta.1", True), ("1.10.0", False), ("1.9.0", False)])
        self.assertEqual((e["version"], e["updated"]), ("1.10.0", "2026-11-15"))
        self.assertEqual(e["versions"][2]["source"], "https://cat.example.com/x/b-19.zip")
        # Installing: its newest needs a newer Axdio, so the newest that works here (never the test version).
        src, sha, want, info = server.store_download(e)
        self.assertEqual((src["url"], sha, want, info["version"], info["newest"]), ("https://cat.example.com/x/b-19.zip", "9" * 64, None, "1.9.0", False))
        # The test version can still be picked by hand.
        self.assertEqual(server.store_download(e, "2.0.0-beta.1")[3]["version"], "2.0.0-beta.1")
        # Only test versions: the newest of them.
        e = server.catalog_entry({"name": "C", "source": "c.zip", "versions": [{"version": "1.0.0-rc.1"}, {"version": "1.0.0-rc.2"}]}, base)
        self.assertEqual(e["version"], "1.0.0-rc.2")

    def test_store_pictures_come_through_the_server_and_only_from_catalogs(self):
        a = self.admin()
        self.store_setup()
        shutil.rmtree(server.STORE_IMAGES, ignore_errors=True)
        a.get("/api/admin/v2/plugins/store")
        icon = "https://cat.example.com/axdio/icons/midnight.png"
        self.web.routes[icon] = self.PNG
        r = a.get("/api/admin/v2/plugins/store/image", query_string={"u": icon})
        self.assertEqual((r.status_code, r.mimetype, r.data), (200, "image/png", self.PNG))
        self.assertIn("default-src 'none'", r.headers["Content-Security-Policy"])
        n = len(self.web.calls)
        self.assertEqual(a.get("/api/admin/v2/plugins/store/image", query_string={"u": icon}).status_code, 200)
        self.assertEqual(len(self.web.calls), n)                    # kept
        # Not a proxy for anything else, and only pictures (no SVG, which can carry scripts).
        self.web.routes["https://evil.example.com/x.png"] = self.PNG
        self.assertEqual(a.get("/api/admin/v2/plugins/store/image", query_string={"u": "https://evil.example.com/x.png"}).status_code, 404)
        shot = "https://cat.example.com/axdio/shots/1.png"
        self.web.routes[shot] = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        self.assertEqual(a.get("/api/admin/v2/plugins/store/image", query_string={"u": shot}).status_code, 404)
        self.assertEqual(server.app.test_client().get("/api/admin/v2/plugins/store/image", query_string={"u": icon}).status_code, 401)

    def test_store_installs_check_checksums_and_any_version(self):
        a = self.admin()
        self.store_setup()
        h10, h11 = zip_of(self.copy_example("hello", "1.0.0")), zip_of(self.copy_example("hello", "1.1.0"))
        sha = lambda b: hashlib.sha256(b).hexdigest()
        base = "https://cat.example.com/axdio/"
        self.web.routes[base + "plugins.json"] = {"name": "Axdio plugins", "format": 2, "plugins": [
            {"id": "hello", "name": "Hello", "source": "packages/hello.zip", "sha256": sha(h11), "versions": [
                {"version": "1.1.0", "date": "2026-11-01"},
                {"version": "1.0.0", "date": "2026-10-01", "source": "packages/hello-1.0.zip", "sha256": sha(h10)},
                {"version": "0.9.0", "date": "2026-09-01"}]},
            {"name": "Hello 2", "source": "packages/hello-2.zip", "versions": [
                {"version": "2.0.0", "axdio": "99.0.0"}, {"version": "1.0.0", "source": "packages/hello-1.0.zip", "sha256": sha(h10)}]},
            {"id": "tampered", "name": "Tampered", "source": "packages/tampered.zip", "sha256": "0" * 64},
            {"id": "wrong-id", "name": "Wrong id", "source": "packages/wrong.zip"},
            {"id": "repo-plug", "name": "Repo plug", "source": "https://github.com/someone/repo-plug",
             "versions": [{"version": "1.2.0"}, {"version": "1.0.0", "sha256": "1" * 64}]}]}
        self.web.routes[base + "packages/hello.zip"] = h11
        self.web.routes[base + "packages/hello-1.0.zip"] = h10
        self.web.routes[base + "packages/tampered.zip"] = zip_of(self.copy_example("hello", id="tampered"))
        self.web.routes[base + "packages/wrong.zip"] = h10
        self.web.routes["https://api.github.com/repos/someone/repo-plug/tags?per_page=100"] = [{"name": "v1.2.0"}, {"name": "v1.0.0"}]
        self.web.routes["https://api.github.com/repos/someone/repo-plug/tarball/v1.0.0"] = h10
        self.addCleanup(lambda: server.plugin_record("hello") and self.remove(a, "hello"))
        ins = lambda key, **b: a.post(f"/api/admin/v2/plugins/store/{key}/inspect", json=b)
        # The newest version: the plugin's own download, checked against its checksum.
        a.get("/api/admin/v2/plugins/store")
        pv = ins("hello").get_json()
        self.assertIn("id", pv, pv)
        self.assertEqual((pv["id"], pv["version"], pv["checksum"], pv["store"]["version"], pv["store"]["newest"]), ("hello", "1.1.0", "ok", "1.1.0", True))
        # A download that doesn't match is never unpacked or offered.
        r = ins("tampered")
        self.assertEqual(r.status_code, 400); self.assertIn("checksum", r.get_json()["error"])
        # A catalog that names a different plugin than the download is.
        r = ins("wrong-id")
        self.assertEqual(r.status_code, 400); self.assertIn("\"hello\"", r.get_json()["error"])
        # Versions: listed ones only, not ones for a newer Axdio, and only where the catalog says where to get them.
        self.assertIn("isn't in the Store", ins("hello", version="5.0.0").get_json()["error"])
        self.assertIn("99.0.0", ins("hello-2", version="2.0.0").get_json()["error"])
        later = ins("hello-2").get_json()          # its newest needs a newer Axdio: the newest one that works here
        self.assertEqual((later["version"], later["checksum"], later["store"]["newest"]), ("1.0.0", "ok", False))
        self.assertIn("doesn't say where", ins("hello", version="0.9.0").get_json()["error"])
        # Installing the reviewed download, then going back to an older version from the Store.
        r = a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], "password": "admin-password-1"})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(self.wait_job(a)["job"]["state"], "done")
        self.assertEqual(server.plugin_record("hello")["version"], "1.1.0")
        pv = ins("hello", version="1.0.0").get_json()
        self.assertEqual((pv["version"], pv["checksum"], pv["store"]["newest"], pv["replaces"]["version"]), ("1.0.0", "ok", False, "1.1.0"))
        a.post("/api/admin/v2/plugins/install", json={"preview": pv["preview"], "password": "admin-password-1", "auto_update": False})
        self.assertEqual(self.wait_job(a)["job"]["state"], "done")
        self.assertEqual(server.plugin_record("hello")["version"], "1.0.0")
        st = {p["key"]: p for p in a.get("/api/admin/v2/plugins/store").get_json()["plugins"]}
        self.assertEqual((st["hello"]["installed"]["version"], st["hello"]["installed"]["update"], st["hello"]["installed"]["same_source"]), ("1.0.0", True, True))
        # The Plugins page and its update centre know of the newer version too (1.0.0's own download never changes),
        # and Update takes the catalog's newest download, checked against its checksum.
        server.plugins_check_latest()
        pl = {p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}["hello"]
        self.assertEqual((pl["update"], pl["latest"], pl["update_info"]["to"], pl["update_info"]["checked"]), (True, "1.1.0", "1.1.0", True))
        r = a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(self.wait_job(a)["job"]["state"], "done")
        rec = server.plugin_record("hello")
        self.assertEqual((rec["version"], rec["source"]["url"]), ("1.1.0", base + "packages/hello.zip"))
        server.plugins_check_latest()
        self.assertFalse({p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}["hello"]["update"])
        # A repository's older version comes from its tag, checked against that version's checksum.
        r = ins("repo-plug", version="1.0.0")
        self.assertEqual(r.status_code, 400); self.assertIn("checksum", r.get_json()["error"])
        self.assertIn(("https://api.github.com/repos/someone/repo-plug/tarball/v1.0.0", None, "GET"), self.web.calls)
        # Links and uploads say nothing about checksums; listeners can't use any of it.
        self.assertIsNone(server.preview_plugin({"type": "upload", "name": "h.zip"}, upload=h10)["checksum"])
        self.assertEqual(server.app.test_client().post("/api/admin/v2/plugins/store/hello/inspect", json={}).status_code, 401)

    def test_updates_check_their_catalogs_checksum(self):
        a = self.admin()
        self.store_setup()
        h10, h11 = zip_of(self.copy_example("hello", "1.0.0")), zip_of(self.copy_example("hello", "1.1.0"))
        swapped = zip_of(self.copy_example("hello", "1.1.0", description="Changed after the catalog was made."))
        sha = lambda b: hashlib.sha256(b).hexdigest()
        base = "https://cat.example.com/axdio/"
        link = base + "packages/hello.zip"
        self.web.routes[base + "plugins.json"] = {"name": "Axdio plugins", "format": 2, "plugins": [
            {"id": "hello", "name": "Hello", "source": "packages/hello.zip", "sha256": sha(h11), "versions": [{"version": "1.1.0"}]},
            {"id": "repo-plug", "name": "Repo plug", "source": "https://github.com/someone/repo-plug", "versions": [
                {"version": "1.2.0", "sha256": "2" * 64}, {"version": "1.1.0"},
                {"version": "1.0.0", "source": "https://elsewhere.example.com/r.zip", "sha256": "1" * 64}]}]}
        a.get("/api/admin/v2/plugins/store")
        self.web.routes[link] = h10
        self.install(a, {"link": link})
        self.wait_job(a)
        self.addCleanup(lambda: server.plugin_record("hello") and self.remove(a, "hello"))
        # An update from the same source as the catalog's entry is checked against the catalog's checksum.
        self.web.routes[link] = h11
        self.assertEqual(a.post("/api/admin/v2/plugins/hello", json={"action": "update"}).status_code, 200)
        job = self.wait_job(a)["job"]
        self.assertEqual(job["state"], "done", job)
        self.assertIn("matched its catalog's checksum", job["message"])
        self.assertEqual(server.plugin_record("hello")["version"], "1.1.0")
        # A download that was changed after the catalog was made isn't installed.
        self.web.routes[link] = swapped
        a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        job = self.wait_job(a)["job"]
        self.assertEqual(job["state"], "error"); self.assertIn("checksum", job["message"])
        self.assertNotEqual(server.plugin_record("hello")["description"], "Changed after the catalog was made.")
        # Repositories: the checksum of the version tag that will be downloaded, only from the same source.
        src = server.parse_source("https://github.com/someone/repo-plug")
        self.assertEqual(server.update_checksum("repo-plug", src, {"version": "1.2.0", "ref": "v1.2.0"}), "2" * 64)
        self.assertIsNone(server.update_checksum("repo-plug", src, {"version": "1.1.0", "ref": "v1.1.0"}))      # none given
        self.assertIsNone(server.update_checksum("repo-plug", src, {"version": "1.0.0", "ref": "v1.0.0"}))      # comes from elsewhere
        self.assertIsNone(server.update_checksum("repo-plug", src, {"version": "1.3.0", "ref": "v1.3.0"}))      # newer than the catalog
        self.assertIsNone(server.update_checksum("repo-plug", server.parse_source("https://github.com/other/repo-plug"), {"version": "1.2.0", "ref": "v1.2.0"}))
        self.assertIsNone(server.update_checksum("repo-plug", dict(src, branch="main"), {"ref": "abc"}))
        # A failing automatic update is tried again for the same version only after a day.
        server._auto_tried.clear(); self.addCleanup(server._auto_tried.clear)
        latest = {"version": "1.2.0", "ref": "v1.2.0"}
        self.assertTrue(server.auto_update_due("hello", latest))
        server._auto_tried["hello"] = (json.dumps(latest, sort_keys=True), time.time())
        self.assertFalse(server.auto_update_due("hello", latest))
        self.assertTrue(server.auto_update_due("hello", {"version": "1.3.0", "ref": "v1.3.0"}))
        self.assertTrue(server.auto_update_due("hello", latest, now=time.time() + 86401))

    def test_going_back_to_the_previous_version(self):
        a = self.admin()
        link = "https://plugs.example.com/hello.zip"
        self.web.routes[link] = zip_of(self.copy_example("hello", "1.0.0"))
        self.install(a, {"link": link}, auto_update=True)
        self.addCleanup(lambda: server.plugin_record("hello") and self.remove(a, "hello"))
        plugs = {p["id"]: p for p in self.wait_job(a)["plugins"]}
        self.assertIsNone(plugs["hello"]["previous"])                       # nothing to go back to yet
        self.assertEqual(a.post("/api/admin/v2/plugins/hello", json={"action": "rollback"}).status_code, 409)
        self.web.routes[link] = zip_of(self.copy_example("hello", "1.1.0", description="The new one."))
        a.post("/api/admin/v2/plugins/hello", json={"action": "update"})
        v = self.wait_job(a)
        self.assertEqual(v["job"]["state"], "done", v["job"])
        plugs = {p["id"]: p for p in v["plugins"]}
        self.assertEqual((plugs["hello"]["installed"], plugs["hello"]["previous"]), ("1.1.0", "1.0.0"))
        # Going back puts the kept files in place, turns automatic updates off, and keeps the newer one to come back to.
        self.web.routes.clear()                                             # no download needed
        self.assertEqual(a.post("/api/admin/v2/plugins/hello", json={"action": "rollback"}).status_code, 200)
        v = self.wait_job(a)
        self.assertEqual(v["job"]["state"], "done", v["job"]); self.assertIn("back to version 1.0.0", v["job"]["message"])
        plugs = {p["id"]: p for p in v["plugins"]}
        self.assertEqual((plugs["hello"]["installed"], plugs["hello"]["previous"], plugs["hello"]["auto_update"]), ("1.0.0", "1.1.0", False))
        self.assertEqual(json.loads((server.PLUGIN_LOCAL / "hello" / "axdio-plugin.json").read_text())["version"], "1.0.0")
        self.assertEqual(json.loads((server.PLUGIN_PREV / "hello" / "axdio-plugin.json").read_text())["description"], "The new one.")
        self.assertEqual(server.plugin_record("hello")["source"], {"type": "url", "url": link})
        # And forward again.
        a.post("/api/admin/v2/plugins/hello", json={"action": "rollback"})
        self.assertEqual(server.plugin_record("hello")["version"] if self.wait_job(a)["job"]["state"] == "done" else None, "1.1.0")
        # Removing the plugin removes the kept version too.
        self.remove(a, "hello")
        self.assertFalse((server.PLUGIN_PREV / "hello").exists())
        self.assertNotIn("hello", server.plugins_state().get("previous", {}))

    def test_update_centre(self):
        """Every waiting update with what changed and whether it's checked; Update all goes through them one by one."""
        a = self.admin()
        self.store_setup()
        sha = lambda b: hashlib.sha256(b).hexdigest()
        base = "https://cat.example.com/axdio/"
        h10, h13 = zip_of(self.copy_example("hello", "1.0.0")), zip_of(self.copy_example("hello", "1.3.0"))
        m10, m11 = zip_of(self.copy_example("midnight", "1.0.0")), zip_of(self.copy_example("midnight", "1.1.0"))
        self.web.routes[base + "plugins.json"] = {"name": "Axdio plugins", "format": 2, "plugins": [
            {"id": "hello", "name": "Hello", "source": "packages/hello.zip", "sha256": sha(h13), "versions": [
                {"version": "1.3.0", "date": "2026-12-01", "notes": "Says hello louder."}, {"version": "1.2.0", "notes": "Fixes."},
                {"version": "1.0.0", "notes": "First."}]},
            {"id": "midnight", "name": "Midnight", "source": "packages/midnight.zip", "versions": [
                {"version": "1.1.0", "axdio": "99.0.0", "notes": "Needs the future."}, {"version": "1.0.0"}]}]}
        a.get("/api/admin/v2/plugins/store")
        self.web.routes[base + "packages/hello.zip"], self.web.routes[base + "packages/midnight.zip"] = h10, m10
        self.install(a, {"link": base + "packages/hello.zip"})
        self.install(a, {"link": base + "packages/midnight.zip"})
        self.addCleanup(lambda: server.plugin_record("hello") and self.remove(a, "hello"))
        self.addCleanup(lambda: server.plugin_record("midnight") and self.remove(a, "midnight"))
        self.assertEqual(a.post("/api/admin/v2/plugins/update-all", json={}).status_code, 400)       # nothing waiting yet
        with server._plugins_lock:
            st = server.plugins_state()
            st["latest"].update(hello={"version": None, "ref": "new"}, midnight={"version": None, "ref": "new"}); server.plugins_save(st)
        plugs = {p["id"]: p for p in a.get("/api/admin/v2/plugins").get_json()["plugins"]}
        hi, mid = plugs["hello"]["update_info"], plugs["midnight"]["update_info"]
        self.assertEqual([n["version"] for n in hi["notes"]], ["1.3.0", "1.2.0"])             # only what's newer than 1.0.0
        self.assertEqual(hi["notes"][0]["notes"], "Says hello louder.")
        self.assertTrue(hi["checked"]); self.assertEqual(hi["compat"]["level"], "ok"); self.assertEqual(hi["catalog"], "Axdio")
        self.assertFalse(mid["checked"]); self.assertEqual(mid["compat"]["level"], "block")
        # Update all leaves out the version made for a newer Axdio, and updates the rest one after another.
        self.web.routes[base + "packages/hello.zip"], self.web.routes[base + "packages/midnight.zip"] = h13, m11
        v = a.post("/api/admin/v2/plugins/update-all", json={}).get_json()
        self.assertEqual(v["queue"]["ids"], ["hello"])
        for _ in range(900):
            v = a.get("/api/admin/v2/plugins").get_json()
            if v["queue"]["state"] != "running": break
            time.sleep(0.2)
        self.wait_job(a)
        self.assertEqual(v["queue"]["results"][0]["ok"], True, v["queue"])
        self.assertEqual((server.plugin_record("hello")["version"], server.plugin_record("midnight")["version"]), ("1.3.0", "1.0.0"))
        server._plugin_queue["state"] = "running"                          # one at a time
        try: self.assertEqual(a.post("/api/admin/v2/plugins/update-all", json={}).status_code, 409)
        finally: server._plugin_queue["state"] = "done"
        # A download that doesn't match its checksum fails on its own without stopping the others.
        with server._plugins_lock:
            st = server.plugins_state(); st["latest"]["hello"] = {"version": None, "ref": "newer"}; server.plugins_save(st)
        self.web.routes[base + "packages/hello.zip"] = zip_of(self.copy_example("hello", "1.3.0", description="Swapped."))
        a.post("/api/admin/v2/plugins/update-all", json={"ids": ["hello", "midnight"]})
        for _ in range(900):
            v = a.get("/api/admin/v2/plugins").get_json()
            if v["queue"]["state"] != "running": break
            time.sleep(0.2)
        self.wait_job(a)
        self.assertEqual([(r["id"], r["ok"]) for r in v["queue"]["results"]], [("hello", False)])
        self.assertIn("checksum", v["queue"]["results"][0]["message"])
        self.assertTrue(any("Updated 0 of 1 plugin; 1 didn't update" in e["msg"] for e in list(server._activity)[-10:]))

    def test_store_readmes(self):
        a = self.admin()
        self.store_setup()
        a.get("/api/admin/v2/plugins/store")
        self.web.routes["https://cat.example.com/docs/midnight.md"] = b"# Midnight\n\nDeep blue."
        r = a.get("/api/admin/v2/plugins/store/midnight/readme").get_json()
        self.assertEqual((r["text"], r["links"]), ("# Midnight\n\nDeep blue.", "https://cat.example.com/docs/"))
        # Without one in the catalog, a GitHub repository's README, with its links going to GitHub's pages.
        self.web.routes["https://raw.githubusercontent.com/someone/future/HEAD/README.md"] = b"Hello"
        r = a.get("/api/admin/v2/plugins/store/future/readme").get_json()
        self.assertEqual((r["text"], r["links"]), ("Hello", "https://github.com/someone/future/blob/HEAD/"))
        self.assertEqual(a.get("/api/admin/v2/plugins/store/old-api/readme").get_json()["text"], "")     # none there
        self.assertEqual(a.get("/api/admin/v2/plugins/store/nothing/readme").status_code, 404)

    def test_publish_check(self):
        """Check a plugin before publishing: what stops it installing, what the Store would show badly, and its catalog
        entry with the download's checksum. Nothing is installed."""
        import struct
        png = lambda w, h: b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + struct.pack(">II", w, h) + b"\x08\x06\x00\x00\x00" + b"\x00" * 40
        self.assertEqual(server.image_size(png(256, 128)), (256, 128))
        a = self.admin()
        good = self.probe(description="Probes.", author="Me", license="MIT", homepage="https://example.com/probe", axdio="2.12.0",
                          category="developer", tags=["test"], icon="store/icon.png", screenshots=["store/1.png"], version="1.2.0")
        (good / "store").mkdir()
        (good / "store" / "icon.png").write_bytes(png(256, 256)); (good / "store" / "1.png").write_bytes(png(1280, 800))
        (good / "README.md").write_text("# Probe\n")
        check = lambda body=None, **kw: a.post("/api/admin/v2/plugins/publish-check", **({"json": body} if body is not None else kw))
        r = check({"folder": str(good)}).get_json()
        self.assertTrue(r["ready"], r)
        self.assertEqual([f for f in r["findings"] if f["level"] != "ok"], [])
        self.assertEqual((r["info"]["id"], r["entry"]["category"], r["entry"]["icon"], r["entry"]["version"]), ("probe", "developer", "store/icon.png", "1.2.0"))
        self.assertNotIn("sha256", r["entry"])                      # a folder has no checksum
        self.assertIsNone(server.plugin_record("probe"))             # nothing was installed
        # A file: its exact size and checksum go in the entry.
        z = zip_of(good)
        r = check(data={"file": (io.BytesIO(z), "probe-1.2.0.zip")}, content_type="multipart/form-data").get_json()
        self.assertTrue(r["ready"], r)
        self.assertEqual((r["entry"]["sha256"], r["entry"]["size"], r["entry"]["versions"][0]["sha256"]), (hashlib.sha256(z).hexdigest(), len(z), hashlib.sha256(z).hexdigest()))
        # What's wrong is said, and what's only missing is a suggestion.
        bad = self.probe(category="music", icon="store/icon.svg", screenshots=["store/nope.png"], axdio="99.0.0")
        m = json.loads((bad / "axdio-plugin.json").read_text()); del m["version"]; (bad / "axdio-plugin.json").write_text(json.dumps(m))
        (bad / "store").mkdir(); (bad / "store" / "icon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'/>")
        (bad / "helpers.py").write_text("def broken(:\n    pass\n")
        (bad / "static" / ".env").write_text("TOKEN=x")
        (bad / "__pycache__").mkdir(); (bad / "__pycache__" / "x.pyc").write_bytes(b"\0")
        r = check({"folder": str(bad)}).get_json()
        self.assertFalse(r["ready"])
        errs = " | ".join(f["text"] for f in r["findings"] if f["level"] == "error")
        warns = " | ".join(f["text"] for f in r["findings"] if f["level"] == "warn")
        for bit in ("no \"version\"", "\"music\" isn't a Store category", "icon.svg", "SVG", "store/nope.png", "helpers.py, line 1", "static/.env"):
            self.assertIn(bit, errs)
        for bit in ("needs Axdio 99.0.0", "README", "no \"license\""):
            self.assertIn(bit, warns)
        r = check(data={"file": (io.BytesIO(zip_of(bad)), "bad.zip")}, content_type="multipart/form-data").get_json()
        self.assertIn("__pycache__", " | ".join(f["text"] for f in r["findings"] if f["level"] == "warn"))   # a folder's copy leaves it out
        self.assertEqual(r["findings"][0]["level"], "error")         # what to fix comes first
        # Not a plugin at all.
        empty = self.tmp / f"empty-{time.time_ns()}"; empty.mkdir(); (empty / "x.txt").write_text("x")
        r = check({"folder": str(empty)}).get_json()
        self.assertEqual((r["ready"], r["info"], r["entry"]), (False, None, None))
        # A GitHub repository: its newest tag against the manifest's version, and its topic.
        api_base = "https://api.github.com/repos/someone/probe"
        old = self.probe(version="1.1.0", icon="store/icon.png"); (old / "store").mkdir(); (old / "store" / "icon.png").write_bytes(png(200, 100))
        self.web.routes[f"{api_base}/tags?per_page=100"] = [{"name": "v1.2.0"}, {"name": "v1.0.0"}]
        self.web.routes[f"{api_base}/tarball/v1.2.0"] = zip_of(old)
        self.web.routes[api_base] = {"default_branch": "main", "topics": ["music"]}
        r = check({"link": "https://github.com/someone/probe"}).get_json()
        errs = " | ".join(f["text"] for f in r["findings"] if f["level"] == "error")
        warns = " | ".join(f["text"] for f in r["findings"] if f["level"] == "warn")
        self.assertIn("newest tag is v1.2.0", errs)
        self.assertIn("topic axdio-plugin", warns)
        self.assertIn("200×100", warns)
        self.assertEqual(r["entry"]["source"], "https://github.com/someone/probe")
        self.assertEqual(r["entry"]["icon"], "https://raw.githubusercontent.com/someone/probe/v1.2.0/store/icon.png")
        self.assertEqual(r["entry"]["sha256"], hashlib.sha256(zip_of(old)).hexdigest())
        self.assertFalse(any(server.PLUGIN_STAGE.iterdir()) if server.PLUGIN_STAGE.exists() else False)   # downloads aren't kept
        # Only admins.
        self.assertIn(server.app.test_client().post("/api/admin/v2/plugins/publish-check", json={"folder": str(good)}).status_code, (401, 403))
        # The same from a terminal.
        out = subprocess.run([sys.executable, str(ROOT / "catalog" / "check.py"), str(good)], capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn("Ready to publish.", out.stdout)
        out = subprocess.run([sys.executable, str(ROOT / "catalog" / "check.py"), "--json", str(bad)], capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 1, out.stderr)
        self.assertFalse(json.loads(out.stdout)["ready"])

    def test_official_catalog_in_the_repository(self):
        """catalog/plugins.json is current with the example plugins, and its packages install."""
        import importlib.util
        spec = importlib.util.spec_from_file_location("catalog_build", ROOT / "catalog" / "build.py")
        build = importlib.util.module_from_spec(spec); spec.loader.exec_module(build)
        self.assertEqual(build.build(write=False), [], "run python3 catalog/build.py")
        base = "https://raw.githubusercontent.com/xo907/axdio/main/catalog/plugins.json"
        data = json.loads((ROOT / "catalog" / "plugins.json").read_text())
        entries = [server.catalog_entry(p, base) for p in data["plugins"]]
        self.assertTrue(entries and all(entries))
        for e in entries:
            self.assertTrue(e["icon"].startswith("https://raw.githubusercontent.com/xo907/axdio/main/catalog/icons/"))
            self.assertTrue((ROOT / "catalog" / "icons" / e["icon"].rsplit("/", 1)[1]).is_file())
            self.assertIn(e["category"], server.STORE_CATEGORIES)
            self.assertEqual(e["readme"], f"https://raw.githubusercontent.com/xo907/axdio/main/examples/plugins/{e['id']}/README.md")
            pkg = (ROOT / "catalog" / "packages" / f"{e['id']}.zip").read_bytes()
            self.assertEqual(e["sha256"], hashlib.sha256(pkg).hexdigest())
        # Installing one from the Store is installing its package.
        a = self.admin()
        mid = next(e for e in entries if e["id"] == "midnight")
        self.web.routes[mid["source"]] = (ROOT / "catalog" / "packages" / "midnight.zip").read_bytes()
        self.install(a, {"link": mid["source"]})
        v = self.wait_job(a)
        self.assertEqual([(p["id"], p["installed"]) for p in v["plugins"]], [("midnight", "1.0.0")])
        self.real_official, server.OFFICIAL_CATALOG = server.OFFICIAL_CATALOG, base
        self.addCleanup(setattr, server, "OFFICIAL_CATALOG", self.real_official)
        self.web.routes[base] = data
        with server._plugins_lock:
            st = server.plugins_state(); st.pop("official", None); server.plugins_save(st)
        s = {p["key"]: p for p in a.get("/api/admin/v2/plugins/store").get_json()["plugins"]}
        self.assertEqual((s["midnight"]["installed"]["version"], s["midnight"]["installed"]["same_source"], s["midnight"]["installed"]["update"]), ("1.0.0", True, False))
        self.assertIsNone(s["hello"]["installed"])
        a.post("/api/admin/v2/plugins/midnight", json={"action": "remove"})
        self.wait_job(a)

    def test_audit_repair_needs_a_plugin(self):
        rel = self.rel("Opening")
        with server.audit_lock: server.audit_db[rel] = {"status": "mismatch", "mtime": (MUSIC / rel).stat().st_mtime, "size": (MUSIC / rel).stat().st_size}
        try:
            server.audit_state["logs"].clear()
            self.assertFalse(server.repair_track(rel))
            self.assertIn("needs a plugin that can do it", "\n".join(server.audit_state["logs"]))
        finally:
            with server.audit_lock: server.audit_db.pop(rel, None)


class TestSharedMatching(Base):
    """Helpers the library audit shares with plugins."""
    def test_credits(self):
        self.assertTrue(server.same_credits(["Daft Punk", "Pharrell Williams", "Nile Rodgers"], "Get Lucky",
                                            "Daft Punk", "Get Lucky (feat. Pharrell Williams & Nile Rodgers)"))
        self.assertTrue(server.same_credits(["Dua Lipa"], "Levitating", "Dua Lipa", "Levitating"))
        self.assertFalse(server.same_credits(["Dua Lipa"], "Levitating", "Dua Lipa", "Levitating (feat. DaBaby)"))
        self.assertFalse(server.same_credits(["Adele"], "Hello", "Lionel Richie", "Hello"))
        # Catalogs often leave the featured artist out: the same recording, but not a library copy of it.
        self.assertTrue(server.same_credits(["The Weeknd", "Playboi Carti"], "Timeless (feat Playboi Carti)", "The Weeknd", "Timeless", strict=False))
        self.assertFalse(server.same_credits(["The Weeknd", "Playboi Carti"], "Timeless (feat Playboi Carti)", "The Weeknd", "Timeless"))
        self.assertFalse(server.same_credits(["Dua Lipa"], "Levitating", "Dua Lipa", "Levitating (feat. DaBaby)", strict=False))
        self.assertTrue(server.same_credits(["Tyler, The Creator"], "EARFQUAKE", "Tyler, The Creator", "EARFQUAKE"))


    def test_library_copies_need_the_same_artists(self):
        entries = {"Dua Lipa/Future Nostalgia/Levitating.flac": {"title": "Levitating", "artist": "Dua Lipa"},
                   "Dua Lipa/Moonlight/Levitating (feat. DaBaby).flac": {"title": "Levitating (feat. DaBaby)", "artist": "Dua Lipa"},
                   "The Weeknd/Starboy/Starboy.flac": {"title": "Starboy", "artist": "The Weeknd"}}
        for rel, v in entries.items():
            (MUSIC / rel).parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=1", "-metadata", f"title={v['title']}",
                            "-metadata", f"artist={v['artist']}", str(MUSIC / rel)], check=True)
        with server.library_cache_lock:
            saved = dict(server.library_cache_data)
            server.library_cache_data.update(entries)
        try:
            copies = lambda title, artists: server.library_copies({"title": title, "artists": artists})
            self.assertEqual(copies("Levitating", ["Dua Lipa"]), ["Dua Lipa/Future Nostalgia/Levitating.flac"])
            self.assertEqual(copies("Levitating (feat. DaBaby)", ["Dua Lipa", "DaBaby"]), ["Dua Lipa/Moonlight/Levitating (feat. DaBaby).flac"])
            self.assertEqual(copies("Starboy", ["The Weeknd", "Daft Punk"]), ["The Weeknd/Starboy/Starboy.flac"])
            self.assertEqual(copies("Levitating", ["Someone Else"]), [])
            # A file tagged with both artists but no 'feat.' in its title is the other recording too.
            rel = "Dua Lipa/Club/Levitating.flac"
            (MUSIC / rel).parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=1", "-metadata", "title=Levitating",
                            "-metadata", "artist=Dua Lipa;DaBaby", str(MUSIC / rel)], check=True)
            server.write_track_tags(MUSIC / rel, {"artists": ["Dua Lipa", "DaBaby"]})
            with server.library_cache_lock: server.library_cache_data[rel] = {"title": "Levitating", "artist": "Dua Lipa"}
            self.assertNotIn(rel, copies("Levitating", ["Dua Lipa"]))
            self.assertIn(rel, copies("Levitating", ["Dua Lipa", "DaBaby"]))
            (MUSIC / rel).unlink()
            # A copy that was deleted outside Axdio isn't one, and leaves the library.
            (MUSIC / "The Weeknd/Starboy/Starboy.flac").unlink()
            self.assertEqual(copies("Starboy", ["The Weeknd", "Daft Punk"]), [])
            self.assertNotIn("The Weeknd/Starboy/Starboy.flac", server.library_cache_data)
        finally:
            for rel in entries: (MUSIC / rel).unlink(missing_ok=True)
            with server.library_cache_lock:
                server.library_cache_data.clear()
                server.library_cache_data.update(saved)


class TestFilesAndLibrary(Social):
    """Changes made on the Files page reach the library at once, without a rescan."""
    def make(self, rel, title):
        p = MUSIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=500:duration=2",
                        "-metadata", f"title={title}", "-metadata", "artist=Mover", str(p)], check=True)
        server.refresh_library_entry(rel)
        return rel

    def test_delete_leaves_the_library_at_once(self):
        a = self.admin()
        one = self.make("Mover/Gone/01 - One.flac", "One")
        two = self.make("Mover/Gone/02 - Two.flac", "Two")
        keep = self.make("Mover/Kept/Stay.flac", "Stay")
        version = server.library_version
        server.audit_put(one, {"status": "ok"}, flush=True)
        r = a.post("/api/admin/files/delete", json={"path": "Mover/Gone"}).get_json()
        self.assertEqual(r["removed_songs"], 2)
        self.assertNotIn(one, server.library_cache_data)
        self.assertNotIn(two, server.library_cache_data)
        self.assertNotIn(one, server.audit_db)
        self.assertIn(keep, server.library_cache_data)
        self.assertNotEqual(server.library_version, version)              # the apps resync
        self.assertEqual(server.library_copies({"title": "One", "artists": ["Mover"]}), [])   # a plugin may fetch it again
        self.assertEqual(a.post("/api/admin/files/delete", json={"path": "../config"}).status_code, 403)
        a.post("/api/admin/files/delete", json={"path": "Mover"})

    def test_skips_counted_and_taken_off_by_a_full_play(self):
        h = self.user("skipper")
        one, two = self.rel("Opening"), "Skips/Album/01 - Two.flac"   # a path is enough: no file, so other tests keep their library
        for _ in range(3): self.assertEqual(self.c.post("/api/user/record_skip", json={"rel_path": one}, headers=h).status_code, 200)
        self.c.post("/api/user/record_skip", json={"rel_path": two}, headers=h)
        self.assertEqual(self.c.get("/api/user/sync", headers=h).get_json()["skips"], {one: 3, two: 1})
        self.c.post("/api/user/record_play", json={"rel_path": one}, headers=h)
        self.c.post("/api/user/record_play", json={"rel_path": two}, headers=h)
        self.assertEqual(self.c.get("/api/user/sync", headers=h).get_json()["skips"], {one: 2})
        self.assertEqual(self.c.post("/api/user/record_skip", json={"rel_path": ["x"]}, headers=h).status_code, 400)
        self.assertFalse(server.app.test_client().post("/api/user/record_skip", json={"rel_path": one}).get_json()["success"])
        old = server.SKIPS_KEEP
        try:
            server.SKIPS_KEEP = 2
            for r in ("a.flac", "b.flac", one): self.c.post("/api/user/record_skip", json={"rel_path": r}, headers=h)
            self.assertEqual(set(self.c.get("/api/user/sync", headers=h).get_json()["skips"]), {"b.flac", one})
        finally: server.SKIPS_KEEP = old
        self.assertIn("skips", json.loads(self.c.get("/api/user/export", headers=h).data)["account"])

    def test_rename_keeps_likes_playlists_and_history(self):
        a = self.admin()
        h = self.user("rena")
        song = self.make("Mover/Old Album/01 - Song.flac", "Song")
        other = self.make("Mover/Old Album/02 - Other.flac", "Other")
        self.c.post("/api/user/sync", json={"liked_songs": [song], "playlists": {"Mix": [other, song]}}, headers=h)
        with server.users_lock: server.users_data["rena"]["history"] = [{"rel_path": song, "count": 3}]
        for _ in range(2): self.c.post("/api/user/record_skip", json={"rel_path": song}, headers=h)
        pl = self.c.post("/api/social/playlists", json={"name": "Together", "tracks": [song]}, headers=h).get_json()
        r = a.post("/api/admin/files/rename", json={"path": "Mover/Old Album", "new_name": "New Album"}).get_json()
        self.assertEqual(r["moved_songs"], 2)
        new_song, new_other = "Mover/New Album/01 - Song.flac", "Mover/New Album/02 - Other.flac"
        self.assertIn(new_song, server.library_cache_data)
        self.assertNotIn(song, server.library_cache_data)
        sync = self.c.get("/api/user/sync", headers=h).get_json()
        self.assertEqual(sync["liked_songs"], [new_song])
        self.assertEqual(sync["playlists"]["Mix"], [new_other, new_song])
        self.assertEqual(sync["history"][0]["rel_path"], new_song)
        self.assertEqual(sync["skips"], {new_song: 2})
        tracks = [t["r"] for t in server._pl_get(pl["id"])["tracks"]] if hasattr(server, "_pl_get") else \
                 [t["r"] for p in server._pl_rows() if p["id"] == pl["id"] for t in p["tracks"]]
        self.assertEqual(tracks, [new_song])
        # A file: its extension stays, and nothing is overwritten.
        r = a.post("/api/admin/files/rename", json={"path": new_song, "new_name": "Renamed"}).get_json()
        self.assertEqual(r["new_name"], "Renamed.flac")
        self.assertIn("Mover/New Album/Renamed.flac", server.library_cache_data)
        self.assertEqual(a.post("/api/admin/files/rename", json={"path": "Mover/New Album/Renamed.flac", "new_name": "02 - Other.flac"}).status_code, 409)
        a.post("/api/admin/files/delete", json={"path": "Mover"})

    def test_songs_deleted_elsewhere_leave_when_played(self):
        rel = self.make("Mover/Elsewhere/Gone.flac", "Gone")
        (MUSIC / rel).unlink()
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": rel}).status_code, 404)
        for _ in range(50):
            if rel not in server.library_cache_data: break
            time.sleep(0.1)
        self.assertNotIn(rel, server.library_cache_data)


class TestAssetVersions(Base):
    def test_pages_point_at_the_current_files(self):
        r = self.c.get("/")
        html = r.get_data(as_text=True)
        stamps = re.findall(r"/web/(?:app|desktop)/[a-z]+\.js\?v=([0-9a-f]{10})", html)
        self.assertTrue(stamps, html[:500])
        self.assertNotIn("?v=3.2.0", html)
        js = self.c.get("/web/desktop/desktop.js")
        self.assertRegex(js.get_data(as_text=True), r"/web/app/core\.js\?v=[0-9a-f]{10}")
        again = self.c.get("/web/desktop/desktop.js", headers={"If-None-Match": js.headers["ETag"]})
        self.assertEqual(again.status_code, 304)
        # A changed file gets a new address (checked on a copy: the code may be read-only).
        web = TMP / "assets" / "web" / "app"
        web.mkdir(parents=True, exist_ok=True)
        (web / "x.js").write_text("1")
        orig = server.SCRIPT_DIR
        server.SCRIPT_DIR = TMP / "assets"
        try:
            first = server._asset_stamp("/web/app/x.js")
            os.utime(web / "x.js", ns=(0, 10**18))
            self.assertNotEqual(server._asset_stamp("/web/app/x.js"), first)
            self.assertIsNone(server._asset_stamp("/web/app/missing.js"))
        finally:
            server.SCRIPT_DIR = orig


class TestOpening(unittest.TestCase):
    def test_the_same_everywhere(self):
        """The opening picture: every player page shows it, and the Windows app's copy is the website's."""
        root = os.path.join(os.path.dirname(__file__), "..")
        read = lambda *p: open(os.path.join(root, *p), encoding="utf-8").read()
        self.assertEqual(read("web", "app", "opening.js"), read("windows", "src", "opening.js"))
        for page in ("app.html", "mobile.html", "tv.html"):
            self.assertRegex(read("web", page), r'<script src="/web/app/opening\.js\?v=[\d.]+" data-show>')

    def test_tv_reads_lyrics_as_core_makes_them(self):
        """core.js keeps lyric lines as { t: start, text }; the TV page has to read those, and has its resting screen."""
        root = os.path.join(os.path.dirname(__file__), "..")
        tv = open(os.path.join(root, "web", "tv.html"), encoding="utf-8").read()
        core = open(os.path.join(root, "web", "app", "core.js"), encoding="utf-8").read()
        self.assertIn("lines.push({ t: ", core)
        self.assertIn("l.text", tv)
        self.assertIn("LY.lines[i].t <= cur", tv)
        self.assertNotRegex(tv, r"LY\.lines\[i\]\.s\b|LY\.plain")
        self.assertIn('id="tv-amb"', tv)


class TestUpdates(Base):
    def test_versions_and_setup(self):
        self.assertEqual(server._split_ref("ghcr.io/xo907/axdio:2.4"), ("ghcr.io/xo907/axdio", "2.4"))
        self.assertEqual(server._split_ref("ghcr.io/xo907/axdio"), ("ghcr.io/xo907/axdio", "latest"))
        self.assertEqual(server._split_ref("localhost:5000/axdio@sha256:abc"), ("localhost:5000/axdio", "latest"))
        tags = TMP / "tags.json"
        tags.write_text(json.dumps({"tags": ["latest", "2.4", "2.4.0", "99.1.0", "99.0.3", "nightly"]}))
        os.environ["AXDIO_UPDATE_TAGS_URL"] = tags.as_uri()
        orig_notes, orig_api = server.release_notes, server.docker_api
        server.release_notes = lambda v: f"- Something new in {v}"
        try:
            a = self.admin()
            v = a.get("/api/admin/v2/updates?check=1").get_json()
            self.assertEqual((v["latest"], v["available"]), ("99.1.0", True))
            self.assertEqual([n["version"] for n in v["notes"]], ["99.1.0", "99.0.3"])
            self.assertEqual(v["setup"]["reason"], "no-socket")           # tests run without Docker
            self.assertEqual(a.post("/api/admin/v2/updates/install").status_code, 200)
            for _ in range(50):
                if server._update_job["state"] != "running": break
                time.sleep(0.1)
            self.assertEqual(server._update_job["state"], "error")          # nothing is changed without Docker
            # With Docker: which containers can update themselves.
            me = {"Id": "c" * 64, "Name": "/axdio", "Image": "sha256:old", "Config": {"Image": "ghcr.io/xo907/axdio:latest"},
                  "Mounts": [{"Destination": "/app/config", "Type": "bind", "Source": "/srv/axdio/config"}]}
            server.os.path.exists, orig_exists = (lambda p: True if p == server.DOCKER_SOCK else orig_exists(p)), server.os.path.exists
            try:
                server.docker_api = lambda m, path, body=None, **k: (200, me)
                self.assertTrue(server.update_setup()["can_update"])
                me["Mounts"].append({"Destination": "/app/server.py", "Type": "bind", "Source": "/src/server.py"})
                self.assertEqual(server.update_setup()["reason"], "dev")
                me["Mounts"].pop(); me["Config"]["Image"] = "axdio-local:latest"
                self.assertEqual(server.update_setup()["reason"], "other-image")
                def denied(*a, **k): raise PermissionError(13, "denied")
                server.docker_api = denied
                self.assertEqual(server.update_setup()["reason"], "no-permission")
            finally:
                server.os.path.exists = orig_exists
        finally:
            os.environ.pop("AXDIO_UPDATE_TAGS_URL", None)
            server.release_notes, server.docker_api = orig_notes, orig_api
            server._update_cache.update(checked=0, latest=None, versions=[])
            server._update_job.update(state="idle", message="")


class TestParties(Social):
    """Listening parties: one clock, one queue, everyone in sync."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)       # TestPartyGoesOn

    def rels(self):
        return [self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")]

    def op(self, pid, h, **d):
        return self.c.post(f"/api/party/{pid}", json=d, headers=h)

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)

    def test_party_chat_history(self):
        """Everything said stays readable for the party (as ciphertext), also once the feed has moved on."""
        ha, hb, hc = self.user("talker"), self.user("latecomer"), self.user("outsider")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        with server._party_cv:
            p = server._parties[pid]
            for i in range(server.PARTY_CHAT_KEPT + 20):
                server._party_event(p, "chat", "talker", v=1, iv="A" * 16, ct=f"message{i}")
                server._party_event(p, "react", "talker", emoji="x")
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        d = self.c.get(f"/api/party/{pid}/chat", headers=hb).get_json()["chat"]
        self.assertEqual((len(d), d[0]["ct"], d[-1]["ct"]), (server.PARTY_CHAT_KEPT, "message20", f"message{server.PARTY_CHAT_KEPT + 19}"))
        self.assertEqual({f["kind"] for f in d}, {"chat"})
        self.assertEqual(self.c.get(f"/api/party/{pid}/chat", headers=hc).status_code, 410)       # only for who's in the party

    def test_party_chat_reactions(self):
        """A reaction on a chat message: shown on it for everyone, pressed again it's taken back."""
        ha, hb = self.user("rx_host"), self.user("rx_friend")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        with server._party_cv:
            p = server._parties[pid]
            server._party_event(p, "chat", "rx_host", v=1, iv="A" * 16, ct="hello")
            mid = p["chat"][-1]["id"]
        self.assertEqual(self.op(pid, hb, op="react", emoji="🔥", to=mid).get_json()["rx"], {mid: {"🔥": ["rx_friend"]}})
        r = self.op(pid, ha, op="react", emoji="🔥", to=mid).get_json()
        self.assertEqual(r["rx"][mid], {"🔥": ["rx_friend", "rx_host"]})
        self.assertEqual([(f["user"], f["to"]) for f in r["feed"] if f["kind"] == "react"], [("rx_friend", mid), ("rx_host", mid)])
        self.assertEqual(self.op(pid, hb, op="react", emoji="🔥", to=mid).get_json()["rx"][mid], {"🔥": ["rx_host"]})
        self.op(pid, ha, op="react", emoji="🔥", to=mid)
        d = self.op(pid, ha, op="react", emoji="❤️", to=mid).get_json()
        self.assertEqual(d["rx"], {mid: {"❤️": ["rx_host"]}})
        self.assertEqual(len([f for f in d["feed"] if f["kind"] == "react"]), 3)          # taking one back isn't announced
        self.assertEqual(self.c.get(f"/api/party/{pid}/chat", headers=hb).get_json()["chat"][-1]["re"], {"❤️": ["rx_host"]})
        self.assertEqual(self.op(pid, hb, op="react", emoji="🔥", to="nothere").status_code, 404)
        self.assertEqual(self.op(pid, hb, op="react", emoji="x", to=mid).status_code, 400)
        self.assertEqual(self.op(pid, hb, op="react", emoji="🎉").status_code, 200)       # a reaction to the song, as before
        self.assertNotIn("to", [f for f in self.op(pid, hb, op="react", emoji="🎉").get_json()["feed"] if f["kind"] == "react"][-1])

    def test_party_chat_replies(self):
        """A reply says which message it answers; one that's gone (or made up) is sent as a plain message."""
        ha, hb = self.user("re_host"), self.user("re_friend")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        with server._party_cv:
            p = server._parties[pid]; p["keyv"] = 1
            server._party_event(p, "chat", "re_host", v=1, iv="A" * 16, ct="QUJDRA" * 4)
            mid = p["chat"][-1]["id"]
        self.assertEqual(self.op(pid, hb, op="chat", v=1, iv="A" * 16, ct="QkNERQ" * 4, to=mid).status_code, 200)
        self.assertEqual(self.op(pid, hb, op="chat", v=1, iv="A" * 16, ct="Q0RFRg" * 4, to="madeup").status_code, 200)
        self.assertEqual(self.op(pid, hb, op="chat", v=1, iv="A" * 16, ct="REVGRw" * 4).status_code, 200)
        chat = self.c.get(f"/api/party/{pid}/chat", headers=ha).get_json()["chat"]
        self.assertEqual([c.get("to") for c in chat], [None, mid, None, None])

    def test_party_chat_typing(self):
        """'… is typing' shows for the others for a few seconds, and goes once the message is sent or they leave."""
        ha, hb = self.user("ty_host"), self.user("ty_friend")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        with server._party_cv: server._parties[pid]["keyv"] = 1
        rev = v["rev"]
        mine = self.op(pid, hb, op="typing", on=True).get_json()
        self.assertEqual(mine["typing"], {})                                     # not shown to yourself
        seen = self.op(pid, ha, op="pause").get_json()
        self.assertGreater(seen["rev"], rev)                                    # the others' long polls wake up
        self.assertEqual(list(seen["typing"]), ["ty_friend"])
        self.assertTrue(0 < seen["typing"]["ty_friend"] <= server.PARTY_TYPING_FOR)
        self.op(pid, hb, op="chat", v=1, iv="A" * 16, ct="QUJDRA" * 4)
        self.assertEqual(self.op(pid, ha, op="pause").get_json()["typing"], {})     # sent: not typing any more
        self.op(pid, hb, op="typing", on=True)
        self.op(pid, hb, op="typing", on=False)
        r = self.op(pid, ha, op="pause").get_json()
        self.assertEqual(r["typing"], {})                                       # emptied the box
        rev = r["rev"]
        self.assertEqual(self.op(pid, hb, op="typing", on=False).get_json()["rev"], rev)     # nothing changed, nobody woken
        self.op(pid, hb, op="typing", on=True)
        with server._party_cv: server._parties[pid]["typing"]["ty_friend"] = time.time() - 1
        self.assertEqual(self.op(pid, ha, op="pause").get_json()["typing"], {})     # stopped typing a while ago
        self.op(pid, hb, op="typing", on=True)
        self.op(pid, hb, op="leave")
        self.assertEqual(self.op(pid, ha, op="pause").get_json()["typing"], {})

    def test_party_vote_to_skip(self):
        """Who can't skip can vote to: half the party skips the song; votes are per song, can be taken back, and the host can turn it off."""
        ha, hb, hc, hd = (self.user(n) for n in ("vs_host", "vs_b", "vs_c", "vs_d"))
        r1, r2, r3 = self.rels()
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        for h in (hb, hc, hd): self.c.post("/api/party/join", json={"code": v["code"]}, headers=h)
        self.op(pid, ha, op="play", rel=r1)
        st = self.op(pid, ha, op="add", rels=[r2, r3]).get_json()
        self.assertEqual(st["skip"], {"votes": 0, "need": 2, "mine": False, "on": True})
        self.assertEqual(self.op(pid, hb, op="next").status_code, 403)          # can't skip by themselves
        item = st["state"]["item"]
        r = self.op(pid, hb, op="skip", item=item).get_json()
        self.assertEqual((r["state"]["rel"], r["skip"]), (r1, {"votes": 1, "need": 2, "mine": True, "on": True}))
        self.assertEqual(self.op(pid, hb, op="skip", item=item).get_json()["skip"]["votes"], 1)      # once per person
        self.assertEqual(self.op(pid, hc, op="pause").status_code, 403)
        self.assertFalse(self.op(pid, hb, op="skip", item=item, on=False).get_json()["skip"]["mine"])     # taken back
        self.op(pid, hb, op="skip", item=item)
        r = self.op(pid, hc, op="skip", item=item).get_json()
        self.assertEqual((r["state"]["rel"], r["skip"]["votes"]), (r2, 0))          # 2 of 4: skipped, and the count starts again
        self.assertIn("Skipped by vote (2 of 4).", [f.get("text") for f in r["feed"]])
        self.assertEqual(self.op(pid, hd, op="skip", item=item).get_json()["state"]["rel"], r2)     # a vote for the song before
        # Someone leaving can make the votes there are enough.
        item = r["state"]["item"]
        self.op(pid, hb, op="skip", item=item)
        self.op(pid, hc, op="leave")
        self.op(pid, hd, op="leave")
        self.assertEqual(self.op(pid, ha, op="pause").get_json()["state"]["rel"], r3)      # 1 of 2
        # The host turns it off.
        self.op(pid, ha, op="settings", vote=False)
        r = self.op(pid, hb, op="skip")
        self.assertEqual(r.status_code, 403)
        self.assertFalse(self.op(pid, ha, op="pause").get_json()["skip"]["on"])
        self.assertEqual(self.op(pid, hb, op="settings", vote=True).status_code, 403)

    def test_planet_page_for_the_app(self):
        r = self.c.get("/planet")
        self.assertEqual((r.status_code, r.headers["Cache-Control"].split(",")[0]), (200, "no-store"))
        self.assertIn(b"/web/app/planetapp.js", r.data)

    def test_party_flow(self):
        ha, hb, hc = self.user("host1"), self.user("guest1"), self.user("guest2")
        one, two, three = self.rels()
        with server.library_cache_lock:
            server.library_cache_data[one]["duration"] = 12.0
            server.library_cache_data[two]["duration"] = 9.5
        v = self.c.post("/api/party", json={"name": "Friday", "queue": [one, two]}, headers=ha).get_json()
        pid, code = v["id"], v["code"]
        self.assertEqual((v["name"], v["state"]["rel"], v["state"]["playing"], v["is_host"]), ("Friday", one, True, True))
        self.assertEqual([q["r"] for q in v["queue"]], [two])
        self.assertEqual(self.c.post("/api/party/join", json={"code": "NOPE00"}, headers=hb).status_code, 404)
        g = self.c.post("/api/party/join", json={"code": code.lower()}, headers=hb).get_json()
        self.assertEqual(len(g["members"]), 2)
        self.assertFalse(g["can_control"]); self.assertTrue(g["can_add"])
        # Guests add but don't control (until the host says so).
        self.assertEqual(self.op(pid, hb, op="next").status_code, 403)
        self.assertEqual(self.op(pid, hb, op="add", rels=[three]).status_code, 200)
        self.assertEqual(self.op(pid, hb, op="settings", control=True).status_code, 403)
        self.op(pid, ha, op="settings", control=True)
        v = self.op(pid, hb, op="pause").get_json()
        self.assertFalse(v["state"]["playing"])
        pos = v["state"]["pos"]
        time.sleep(0.3)
        self.assertAlmostEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()["state"]["pos"], pos, places=2)   # paused: the clock stands still
        v = self.op(pid, hb, op="seek", pos=5).get_json()
        self.assertEqual(v["state"]["pos"], 5)
        self.op(pid, ha, op="resume")
        # A long poll answers as soon as something changes.
        rev = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=hb).get_json()["rev"]
        t0 = time.time()
        threading.Timer(0.5, lambda: self.op(pid, ha, op="react", emoji="🔥")).start()
        w = self.c.get(f"/api/party/{pid}/wait?rev={rev}", headers=hb).get_json()
        self.assertLess(time.time() - t0, 3)
        self.assertEqual(w["feed"][-1]["emoji"], "🔥")
        self.assertEqual(self.op(pid, hb, op="react", emoji="🍕").status_code, 400)
        # Chat is end-to-end encrypted: only ciphertext, under a key the members seal for each other.
        wrap = lambda by: dict(sealed(), e=b64(87), sig=b64(86), by=by)
        self.assertEqual(self.op(pid, hb, op="chat", text="great song").status_code, 400)                     # plain text: no
        self.assertEqual(self.op(pid, hb, op="chat", v=1, **sealed()).status_code, 400)                        # no key yet
        self.assertEqual(self.op(pid, hb, op="keys", v=1, wraps={"host1": wrap("host1")}).status_code, 400)    # sealed by someone else
        self.assertEqual(self.op(pid, ha, op="keys", v=1, wraps={"host1": wrap("host1"), "guest1": wrap("host1")}).status_code, 200)
        self.assertEqual(self.op(pid, hb, op="keys", v=2, wraps={"guest1": wrap("guest1")}).status_code, 409)  # only the host starts a new key
        seen = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=hb).get_json()
        self.assertEqual((seen["keyv"], seen["wrapped"], seen["my_wrap"]["by"]), (1, ["guest1", "host1"], "host1"))
        self.assertEqual(self.op(pid, hb, op="chat", v=1, **sealed()).status_code, 200)
        last = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()["feed"][-1]
        self.assertEqual((last["kind"], last["v"], last["ct"], last.get("text")), ("chat", 1, sealed()["ct"], None))
        # The server moves on by itself at the end of the song.
        with server._party_cv:
            p = server._parties[pid]
            p["state"].update(pos=11.9, at=time.time())
        time.sleep(0.2)
        v = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()
        self.assertEqual(v["state"]["rel"], two)
        self.assertEqual([q["r"] for q in v["queue"]], [three])
        v = self.op(pid, ha, op="prev").get_json()                  # back to the song before (it's been under 3 s)
        self.assertEqual(v["state"]["rel"], one)
        v = self.op(pid, hb, op="jump", id=v["queue"][-1]["id"]).get_json()
        self.assertEqual(v["state"]["rel"], three)
        # Host leaves: the next longest-standing member takes over; last one out ends the party.
        self.c.post("/api/party/join", json={"code": code}, headers=hc)
        self.op(pid, ha, op="leave")
        v = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=hb).get_json()
        self.assertEqual(v["host"], "guest1")
        self.assertEqual(self.op(pid, hc, op="kick", user="guest1").status_code, 403)
        self.op(pid, hb, op="kick", user="guest2")
        self.assertEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=hc).status_code, 410)
        self.assertEqual(self.op(pid, hb, op="end").get_json(), {"ended": True})
        self.assertNotIn(pid, server._parties)

    def test_songs_play_to_the_end_by_themselves(self):
        ha = self.user("host2")
        one, two, _ = self.rels()
        for r in (one, two): self.addCleanup(server.library_cache_data[r].update, duration=server.library_cache_data[r]["duration"])
        with server.library_cache_lock:
            server.library_cache_data[one]["duration"] = 1.0
            server.library_cache_data[two]["duration"] = 30.0
        v = self.c.post("/api/party", json={"queue": [one, two]}, headers=ha).get_json()
        t0 = time.time()
        w = self.c.get(f"/api/party/{v['id']}/wait?rev={v['rev']}", headers=ha).get_json()   # wakes when the 1 s song ends
        self.assertLess(time.time() - t0, 2.5)
        self.assertEqual(w["state"]["rel"], two)

    def test_friends_see_and_join(self):
        ha, hb, hx = self.user("pal1"), self.user("pal2"), self.user("stranger1")
        self.friends("pal1", "pal2")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        live = self.c.get("/api/party", headers=hb).get_json()["live"]
        self.assertEqual([p["id"] for p in live], [v["id"]])
        self.assertEqual(self.c.get("/api/party", headers=hx).get_json()["live"], [])
        self.assertEqual(self.c.post("/api/party/join", json={"id": v["id"]}, headers=hx).status_code, 404)    # needs the code
        act = self.c.get("/api/social/activity", headers=hb).get_json()["friends"]
        self.assertEqual(next(a for a in act if a["username"] == "pal1")["party"]["id"], v["id"])
        self.assertEqual(self.c.post("/api/party/join", json={"id": v["id"]}, headers=hb).status_code, 200)
        self.op(v["id"], ha, op="settings", visible=False)
        self.assertEqual(self.c.get("/api/party", headers=hb).get_json()["party"]["visible"], False)

    def test_turned_off(self):
        h = self.user("host3")
        self.settings(feature_party=False)
        try:
            self.assertEqual(self.c.post("/api/party", json={}, headers=h).status_code, 403)
            self.assertFalse(self.c.get("/api/library/cache").get_json()["settings"]["features"]["party"])
        finally:
            self.settings(feature_party=True)
        self.settings(party_guests=False)                        # with guests: TestPartyGuests.test_the_link
        try: self.assertEqual(self.c.get("/party/abc123").headers["Location"], "/?party=ABC123&signin=1")
        finally: self.settings(party_guests=True)

    def test_planet(self):
        """The planet of a party: where everyone is, one seat each, what happens, and avatars kept with the account."""
        ha, hb = self.user("plan1"), self.user("plan2")
        v = self.c.post("/api/party", json={}, headers=ha).get_json(); pid = v["id"]
        self.assertEqual(v["planet"], [])
        at = lambda h, **d: self.c.post(f"/api/party/{pid}/world", json=d, headers=h)
        self.assertEqual(at(hb).status_code, 410)                                    # only for people in the party
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        a = at(ha, me={"d": [0, 2, 0], "f": [1, 0, 0], "m": 1, "a": "idle", "s": -1}).get_json()
        self.assertEqual((a["who"], a["people"]), (["plan1"], {}))
        b = at(hb, me={"d": [1, 0, 0], "f": [0, 0, 1], "a": "dance3", "s": -1}).get_json()
        self.assertEqual(b["people"]["plan1"]["d"], [0, 1, 0])                       # directions come back at length 1
        self.assertEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()["planet"], ["plan1", "plan2"])
        a = at(ha, since=a["n"]).get_json()
        self.assertEqual(a["people"]["plan2"]["a"], "dance3")
        self.assertEqual(at(ha, since=a["n"]).get_json()["people"], {})              # only who changed
        # Nonsense leaves things as they were.
        at(hb, me={"d": [0, 0, 0], "f": ["x", 1, 2], "a": "fly", "s": 999})
        at(hb, me={"d": [1e400, 0, 0], "f": [True, 0, 0], "s": True})
        w = server._parties[pid]["world"]["plan2"]
        self.assertEqual((w["d"], w["f"], w["a"], w["s"]), ([1, 0, 0], [0, 0, 1], "dance3", -1))
        # A seat holds one.
        self.assertEqual(at(ha, me={"a": "sit", "s": 4}).get_json()["seat"], 4)
        self.assertEqual(at(hb, me={"a": "sit", "s": 4}).get_json()["seat"], -1)
        self.assertEqual(at(hb, me={"a": "sit", "s": 5}).get_json()["seat"], 5)
        # What someone does reaches the others once, and not themselves.
        n = at(hb, since=0).get_json()["n"]
        mine = at(ha, since=n, events=[{"k": "five", "to": "plan2"}, {"k": "five", "to": "nobody"}, {"k": "boom"}, 7]).get_json()
        self.assertEqual(mine["events"], [])
        got = at(hb, since=n).get_json()
        self.assertEqual([(e["u"], e["k"], e["to"]) for e in got["events"]], [("plan1", "five", "plan2"), ("plan1", "five", None)])
        self.assertEqual(at(hb, since=got["n"]).get_json()["events"], [])
        # Fishing: the rod is out, and a catch says which fish and how long. Nonsense isn't passed on.
        at(ha, me={"a": "fish", "s": -1})
        n = at(hb, since=got["n"]).get_json()
        self.assertEqual(n["people"]["plan1"]["a"], "fish")
        at(ha, me={"a": "angel", "s": -1})
        self.assertEqual(at(hb, since=got["n"]).get_json()["people"]["plan1"]["a"], "angel")
        at(ha, me={"a": "fish", "s": -1})
        at(ha, events=[{"k": "catch", "f": 3, "cm": 41}, {"k": "catch", "f": 99, "cm": 2}, {"k": "catch", "f": 1, "cm": True}, {"k": "catch"}])
        got = at(hb, since=n["n"]).get_json()
        self.assertEqual([(e["k"], e["f"], e["cm"]) for e in got["events"]], [("catch", 3, 41)])
        # A snowball, at somebody or at nobody in particular.
        at(ha, events=[{"k": "snow", "to": "plan2"}, {"k": "snow"}, {"k": "snow", "to": "nobody"}])
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual([(e["k"], e["to"]) for e in got["events"]], [("snow", "plan2"), ("snow", None), ("snow", None)])
        # A present opened: which one of the day's, a small number.
        at(ha, events=[{"k": "gift", "g": 2}, {"k": "gift", "g": 16}])
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual([(e["k"], e["g"]) for e in got["events"]], [("gift", 2)])
        # A firework: its kind and two colours, small numbers.
        at(ha, events=[{"k": "rocket", "f": 3, "c": [0, 8]}, {"k": "rocket", "f": 6, "c": [0, 1]}, {"k": "rocket", "f": 1, "c": [9, 1]}, {"k": "rocket", "f": 2, "c": [1]}])
        at(ha, events=[{"k": "rocket", "f": True, "c": [1, 2]}, {"k": "rocket", "f": 0, "c": "12"}])
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual([(e["k"], e["f"], e["c"]) for e in got["events"]], [("rocket", 3, [0, 8])])
        # A group picture on a self-timer (photo.js): seconds to go (0 calls it off) and which way the camera is.
        at(hb, events=[{"k": "photo", "s": 5, "v": [0, 0, 2]}, {"k": "photo", "s": 0}, {"k": "photo", "s": 11, "v": [0, 1, 0]}, {"k": "photo", "s": 3}])
        at(hb, events=[{"k": "photo", "s": True, "v": [1, 0, 0]}, {"k": "photo", "s": 2, "v": [0, 0, 0]}, {"k": "photo", "s": "5", "v": [1, 0, 0]}])
        got = at(ha, since=got["n"]).get_json()
        self.assertEqual([(e["k"], e["s"], e["v"]) for e in got["events"] if e["u"] == "plan2"], [("photo", 5, [0.0, 0.0, 1.0]), ("photo", 0, [0.0, 0.0, 1.0])])
        # A sparkler in the hand: lit or not, nothing else.
        at(ha, me={"k": 1})
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual(got["people"]["plan1"]["k"], 1)
        for k in ("yes", 7, [1], None):
            at(ha, me={"k": k})
            self.assertEqual(server._parties[pid]["world"]["plan1"]["k"], 0)
        # Writing with it (photo.js): the arm's two angles and whether it draws, small whole numbers, only with a lit one.
        at(ha, me={"k": 1, "q": [-130, 95, 1]})
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual(got["people"]["plan1"]["q"], [-130, 95, 1])
        for q in ([-130, 95], [1.5, 2, 1], [400, 0, 1], [0, 0, 2], [True, 0, 1], "1,2,1", 7, None):
            at(ha, me={"k": 1, "q": q})
            self.assertEqual(server._parties[pid]["world"]["plan1"]["q"], 0, q)
        at(ha, me={"k": 0, "q": [0, 0, 1]})
        self.assertEqual(server._parties[pid]["world"]["plan1"]["q"], 0)
        # Dancing to the beat (groove.js): how well, 1 to 3, only while dancing.
        at(ha, me={"a": "dance3", "g": 2})
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual((got["people"]["plan1"]["a"], got["people"]["plan1"]["g"]), ("dance3", 2))
        for g in (0, 4, -1, True, 2.0, "3", [1], None):
            at(ha, me={"a": "dance3", "g": g})
            self.assertEqual(server._parties[pid]["world"]["plan1"]["g"], 0, g)
        at(ha, me={"a": "wave", "g": 3})
        self.assertEqual(server._parties[pid]["world"]["plan1"]["g"], 0)
        at(ha, me={"a": "idle"})
        # Playing in the band (band.js): seen by the others, only on a seat, and only well-formed.
        j = {"i": 4, "l": 1, "c": 14, "s": 1, "o": 1, "p": 4250, "k": "it7", "h": [[3, 2], [4, 0], [5, 1]]}
        at(ha, me={"s": 22, "j": j})
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual(got["people"]["plan1"]["j"], j)
        at(ha, me={"s": 22, "j": dict(j, h=[[1, 2], [2, 7], "x", [True, 1]] + [[9, 1]] * 20)})
        self.assertEqual(server._parties[pid]["world"]["plan1"]["j"]["h"], [[1, 2]] + [[9, 1]] * 8)
        for p in (-1, True, 1.5, "9", 10 ** 9):                # points that aren't points: none (older apps send none at all)
            at(ha, me={"s": 22, "j": dict(j, p=p)})
            self.assertEqual(server._parties[pid]["world"]["plan1"]["j"]["p"], 0, p)
        self.assertEqual(server._band_play({"i": 1, "l": 1, "c": 0, "o": 7})["o"], 0)
        for bad in ({"i": 5, "l": 1, "c": 0}, {"i": 1, "l": 3, "c": 0}, {"i": 1, "l": 1, "c": -1}, {"i": True, "l": 1, "c": 0}, "j", [1]):
            at(ha, me={"s": 22, "j": bad})
            self.assertIsNone(server._parties[pid]["world"]["plan1"]["j"], bad)
        at(ha, me={"s": -1, "j": j})
        self.assertIsNone(server._parties[pid]["world"]["plan1"]["j"])
        # Snow:the ball one rolls is seen by the others; left lying, three stacked make a snowman, kept with the party.
        at(ha, me={"b": 31})
        got = at(hb, since=got["n"]).get_json()
        self.assertEqual(got["people"]["plan1"]["b"], 31)
        self.assertEqual(at(hb, pn=-1).get_json()["piles"], [])
        at(ha, me={"b": 0}, pile={"d": [0, 1, 0], "f": [1, 0, 0], "r": .5})
        at(ha, pile={"d": [0, 1, 0.001], "r": .3})                                   # right on top of another: no
        self.assertNotIn("piles", at(ha).get_json())                                 # not asked for (older apps)
        at(ha, pile={"d": [1, 0, 0], "r": 3}); at(ha, pile={"d": "x", "r": .3}); at(ha, pile=[1])      # nonsense
        sn = at(hb, pn=-1).get_json(); [pile] = sn["piles"]
        self.assertEqual((pile["b"], pile["by"], got["people"]["plan1"]["b"]), ([.5], ["plan1"], 31))
        self.assertNotIn("piles", at(hb, pn=sn["pn"]).get_json())                     # only when they changed
        at(hb, pile={"d": [0, 1, 0], "r": .6, "on": pile["i"]})                       # bigger than the one below: no
        at(hb, pile={"d": [0, 1, 0], "f": [0, 0, 1], "r": .36, "on": pile["i"]})
        at(ha, pile={"d": [0, 1, 0], "f": [-1, 0, 0], "r": .25, "on": pile["i"]})
        at(ha, pile={"d": [0, 1, 0], "r": .2, "on": pile["i"]})                       # three is a snowman: full
        [pile] = at(hb, pn=sn["pn"]).get_json()["piles"]
        self.assertEqual((pile["b"], pile["by"], pile["f"]), ([.5, .36, .25], ["plan1", "plan2"], [-1, 0, 0]))
        for i in range(server.PLANET_PILES + 2):                                     # the oldest loose balls melt first
            server._snow_pile(server._parties[pid], "plan1", {"d": [math.cos(i * .2), 0, math.sin(i * .2)], "r": .2}, 1e12 + i)
        piles = server._parties[pid]["piles"]
        self.assertEqual((len(piles), piles[0]["i"], piles[1]["b"]), (server.PLANET_PILES, pile["i"], [.2]))
        # Avatars: small numbers only, seen by the others, kept with the account.
        look = {"kind": 2, "hat": 5, "topc": 63}
        r = self.c.post("/api/party/look", json={"look": dict(look, skin=-1, hair=99, eyes="1", evil="x", top=True)}, headers=hb)
        self.assertEqual(r.get_json()["look"], look)
        self.assertEqual(at(ha, since=got["n"]).get_json()["people"]["plan2"]["look"], look)
        self.assertEqual(server.users_data["plan2"]["look"], look)
        self.assertEqual(self.c.post("/api/party/look", json={"look": {}}, headers=hb).status_code, 400)
        # Looking away: dozing, then off the planet, still in the party.
        w["seen"] -= server.PLANET_DOZE + 1
        self.assertTrue(at(ha, since=0).get_json()["people"]["plan2"]["z"])
        w["seen"] -= server.PLANET_GONE
        v = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()
        self.assertEqual((v["planet"], len(v["members"])), (["plan1"], 2))
        self.assertTrue(at(ha, leave=True).get_json()["left"])
        self.assertEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=ha).get_json()["planet"], [])
        # Leaving the party leaves the planet; the admin can turn it off.
        at(hb); self.op(pid, hb, op="leave")
        self.assertEqual(server._parties[pid]["world"], {})
        server.cfg_save({"party_planet": False})
        try:
            self.assertEqual(at(ha).status_code, 403)
            self.assertFalse(server.planet_on())
        finally: server.cfg_save({"party_planet": True})
        self.assertEqual(server.app.test_client().post("/api/party/look", json={"look": look}).status_code, 401)

    def test_planet_balloon(self):
        """The balloon's basket seats come after the others, and its burner reaches everyone (web/app/balloon.js)."""
        ha, hb = self.user("loon1"), self.user("loon2")
        v = self.c.post("/api/party", json={}, headers=ha).get_json(); pid = v["id"]
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        at = lambda h, **d: self.c.post(f"/api/party/{pid}/world", json=d, headers=h)
        at(hb, me={"d": [0, 1, 0], "f": [1, 0, 0], "a": "idle", "s": -1})
        self.assertEqual(at(ha, me={"a": "sit", "s": 22}).get_json()["seat"], 22)     # a seat on the ground or in the basket (the apps know which)
        self.assertEqual(at(hb, me={"a": "sit", "s": 22}).get_json()["seat"], -1)
        self.assertEqual(at(hb, me={"a": "sit", "s": server.PLANET_SEATS}).get_json()["seat"], -1)
        n = at(hb, since=0).get_json()["n"]
        at(ha, me={"a": "sit", "s": 22}, events=[{"k": "burn"}, {"k": "burn", "to": "nobody"}])
        got = at(hb, since=n).get_json()
        self.assertEqual([(e["u"], e["k"]) for e in got["events"]], [("loon1", "burn"), ("loon1", "burn")])
        self.assertEqual(server._parties[pid]["world"]["loon1"]["s"], 22)

    def test_planet_book(self):
        """What someone found on the planet goes with the account: known parts only, short texts, nothing for guests."""
        h = self.user("book1")
        self.assertEqual(self.c.get("/api/party/book", headers=h).get_json(), {"book": {}, "v": 0, "stale": False, "keep": True, "who": "book1"})
        book = {"fish": '{"0":[2,31]}', "groove": "17", "stamps": '{"fish1":1}'}
        r = self.c.post("/api/party/book", json={"book": dict(book, evil="x", hare=5, rocket="1" * 9000)}, headers=h)
        self.assertEqual(r.get_json()["book"], book)
        self.assertEqual(server.users_data["book1"]["planet_book"], book)
        self.assertEqual(self.c.get("/api/party/book", headers=h).get_json()["book"], book)
        too_big = {k: "1" * 7000 for k in server.PLANET_BOOK_KEYS[:4]}
        self.assertEqual([self.c.post("/api/party/book", json={"book": b}, headers=h).status_code for b in ("x", [1], too_big)], [400] * 3)
        self.assertEqual(server.users_data["book1"]["planet_book"], book)
        self.assertEqual(server.app.test_client().get("/api/party/book").status_code, 401)
        # Two devices: the one that read an older copy doesn't overwrite the other's, it gets theirs back to bring together.
        v = self.c.get("/api/party/book", headers=h).get_json()["v"]
        r = self.c.post("/api/party/book", json={"book": {"groove": "33"}, "v": v}, headers=h).get_json()
        self.assertEqual((r["stale"], r["v"], r["book"]), (False, v + 1, {"groove": "33"}))
        r = self.c.post("/api/party/book", json={"book": {"groove": "9"}, "v": v}, headers=h).get_json()
        self.assertEqual((r["stale"], r["v"], r["book"]), (True, v + 1, {"groove": "33"}))
        self.assertEqual(server.users_data["book1"]["planet_book"], {"groove": "33"})

    def test_band_notes_from_the_song(self):
        """The band on the planet: notes from the song's own attacks and beat, the same for everyone, only for what the party plays."""
        f = TMP / "band.flac"
        # 16 s at 120 a minute: a low thump on each beat, a high tick halfway between, louder after 8 s.
        kick = "sin(2*PI*(50+90*exp(-30*mod(t,0.5)))*mod(t,0.5))*exp(-9*mod(t,0.5))"
        tick = "if(gte(mod(t,0.5),0.25),(random(0)-0.5)*exp(-60*(mod(t,0.5)-0.25)),0)"
        expr = f"if(lt(t,8),0.4,0.9)*(0.8*{kick}+0.5*{tick})"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=" + expr.replace(",", "\\,") + ":s=22050:d=16", str(f)], check=True)
        c = server.band_song(f)
        self.assertAlmostEqual(c["bpm"], 120, delta=1.5)
        beats = c["beats"]
        self.assertTrue(28 <= len(beats) <= 33, beats)
        self.assertTrue(all(min(b % 500, 500 - b % 500) <= 40 for b in beats[2:]), beats)         # on the thumps
        self.assertEqual(len(c["energy"]), 16)
        self.assertLess(int(c["energy"][3]), int(c["energy"][12]))
        self.assertEqual(set(c["parts"]), set(server.BAND_PARTS))
        drums = c["parts"]["drums"]
        times, codes = drums[0::2], drums[1::2]
        self.assertEqual(times, sorted(times))
        self.assertTrue(all(0 <= x < 12 for x in codes))
        easy = [t for t, x in zip(times, codes) if x // 4 == 0]
        hard = [t for t, x in zip(times, codes) if x // 4 <= 2]
        self.assertTrue(4 <= len(easy) < len(hard), (len(easy), len(hard)))
        self.assertTrue(all(b - a >= 470 for a, b in zip(easy, easy[1:])), easy)           # easy: room between notes
        self.assertGreater(sum(1 for t in hard if min(t % 250, 250 - t % 250) <= 30) / len(hard), .9)     # notes are where the sounds are
        voc = c["parts"]["vocals"]
        self.assertEqual(len(c["holds"]["vocals"]), len(voc) // 2)                               # the mic: one length per note
        self.assertTrue(voc and all(h == 0 or 400 <= h <= 2000 for h in c["holds"]["vocals"]), c["holds"])
        self.assertEqual(server.band_song(f), c)                                                  # the same every time
        self.assertEqual(server.band_chart([array.array("f")] * 6)["parts"]["drums"], [])          # nothing to go on
        # Through the party: only songs it plays, made in the background and kept.
        ha, hb, hc = self.user("band_host"), self.user("band_friend"), self.user("band_outsider")
        v = self.c.post("/api/party", json={}, headers=ha).get_json()
        pid = v["id"]
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hb)
        r1, r2, r3 = self.rels()
        self.op(pid, ha, op="play", rel=r1)
        self.op(pid, ha, op="add", rels=[r2, r3])
        with server._db_lock: server.db().execute("DELETE FROM band")
        first = self.c.get(f"/api/party/{pid}/band", query_string={"rel": r1}, headers=hb).get_json()
        self.assertTrue(first.get("pending") or first.get("chart"), first)
        for _ in range(60):
            got = self.c.get(f"/api/party/{pid}/band", query_string={"rel": r1}, headers=hb).get_json()
            if "pending" not in got: break
            time.sleep(.5)
        self.assertIn("chart", got)
        with server._db_lock: self.assertIsNotNone(server.db().execute("SELECT data FROM band WHERE rel = ?", (r1,)).fetchone())
        self.assertEqual(self.c.get(f"/api/party/{pid}/band", query_string={"rel": r2}, headers=hb).status_code, 200)   # up next
        self.assertEqual(self.c.get(f"/api/party/{pid}/band", query_string={"rel": "nope.flac"}, headers=hb).status_code, 404)
        self.assertEqual(self.c.get(f"/api/party/{pid}/band", query_string={"rel": r1}, headers=hc).status_code, 410)
        try:
            self.settings(party_planet=False)
            self.assertEqual(self.c.get(f"/api/party/{pid}/band", query_string={"rel": r1}, headers=hb).status_code, 403)
        finally:
            self.settings(party_planet=True)

class TestPrivateMedia(Social):
    def chat(self, a, b):
        ha, hb = self.friends(a, b)
        for h, tag in ((ha, "A"), (hb, "C")): self.c.post("/api/chat/keys", json=fake_keys(tag), headers=h)
        cid = self.c.post("/api/chat/dm", json={"username": b}, headers=ha).get_json()["id"]
        key = {"v": 1, "conv": cid, "by": a, "ts": 1, "ev": 0, "members": sorted([a, b]), "sig": b64(86),
               "wraps": {m: dict(sealed(), e=b64(87)) for m in (a, b)}, "fps": {m: "a" * 64 for m in (a, b)}}
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key}, headers=ha).status_code, 200)
        return ha, hb, cid

    def upload(self, h, cid, size, kind="image"):
        r = self.c.post(f"/api/chat/{cid}/files", json={"kind": kind, "size": size}, headers=h)
        if r.status_code != 200: return r, None
        f = r.get_json()
        for n in range(f["chunks"]):
            n_bytes = (f["chunk"] if n < f["chunks"] - 1 else size - f["chunk"] * (f["chunks"] - 1)) + 16
            body = bytes([n % 251]) * n_bytes
            self.assertEqual(self.c.put(f"/api/chat/{cid}/files/{f['id']}/{n}", data=body, headers=h).status_code, 200)
        return self.c.post(f"/api/chat/{cid}/files/{f['id']}/done", headers=h), f

    def test_chats_live_in_their_own_folder(self):
        self.assertEqual(server.CHAT_DIR, CONFIG / "chat")
        self.assertTrue(server.CHAT_DB_FILE.is_file())
        with server._db_lock:
            main = {r[0] for r in server.db().execute("SELECT name FROM main.sqlite_master WHERE type = 'table'")}
            chat = {r[0] for r in server.db().execute("SELECT name FROM chat.sqlite_master WHERE type = 'table'")}
        self.assertFalse({"messages", "conversations", "conv_members"} & main)
        self.assertTrue({"messages", "conversations", "conv_members", "files"} <= chat)

    def test_older_chats_move_over(self):
        import sqlite3
        d = TMP / "migrate"
        d.mkdir()
        conn = sqlite3.connect(str(d / "axdio.db"), isolation_level=None)
        conn.execute("CREATE TABLE conversations (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL)")
        conn.execute("CREATE TABLE conv_members (conv TEXT NOT NULL, user TEXT NOT NULL, read_seq INTEGER NOT NULL DEFAULT 0, hidden_seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (conv, user))")
        conn.execute("CREATE TABLE messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, conv TEXT NOT NULL, sender TEXT NOT NULL, ts REAL NOT NULL, data TEXT NOT NULL)")
        conn.execute("INSERT INTO conversations VALUES ('dm_x', '{}', 1)")
        conn.execute("INSERT INTO conv_members (conv, user) VALUES ('dm_x', 'a')")
        conn.executemany("INSERT INTO messages (id, conv, sender, ts, data) VALUES (?, 'dm_x', 'a', 1, '{}')", [("m1",), ("m2",)])
        saved = server.CHAT_DIR, server.CHAT_DB_FILE
        server.CHAT_DIR, server.CHAT_DB_FILE = d / "elsewhere", d / "elsewhere" / "chat.db"
        try:
            server._chat_attach(conn)
        finally:
            server.CHAT_DIR, server.CHAT_DB_FILE = saved
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0], 2)          # plain names now reach chat.db
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM chat.conv_members").fetchone()[0], 1)
        main = {r[0] for r in conn.execute("SELECT name FROM main.sqlite_master WHERE type = 'table'")}
        self.assertTrue(any(n.startswith("moved_messages_") for n in main))
        self.assertNotIn("messages", main)
        seq = conn.execute("INSERT INTO messages (id, conv, sender, ts, data) VALUES ('m3', 'dm_x', 'a', 2, '{}')").lastrowid
        self.assertEqual(seq, 3)
        conn.close()

    def test_encrypted_attachments_in_chunks(self):
        ha, hb, cid = self.chat("ivy", "jon")
        hs = self.user("kim")
        size = server.CHAT_CHUNK + 1000
        r = self.c.post(f"/api/chat/{cid}/files", json={"kind": "image", "size": size}, headers=ha)
        f = r.get_json()
        self.assertEqual(f["chunks"], 2)
        self.assertEqual(self.c.put(f"/api/chat/{cid}/files/{f['id']}/0", data=b"x" * 10, headers=ha).status_code, 400)
        self.assertEqual(self.c.put(f"/api/chat/{cid}/files/{f['id']}/0", data=b"x" * (server.CHAT_CHUNK + 16), headers=hb).status_code, 403)
        self.assertEqual(self.c.put(f"/api/chat/{cid}/files/{f['id']}/0", data=b"x" * (server.CHAT_CHUNK + 16), headers=ha).status_code, 200)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/files/{f['id']}/done", headers=ha).status_code, 409)   # chunk 1 missing
        self.assertEqual(self.c.get(f"/api/chat/{cid}/files/{f['id']}/0", headers=hb).status_code, 404)       # not finished
        self.assertEqual(self.c.put(f"/api/chat/{cid}/files/{f['id']}/1", data=b"y" * 1016, headers=ha).status_code, 200)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/files/{f['id']}/done", headers=ha).status_code, 200)
        self.assertTrue((server.CHAT_MEDIA_DIR / f["id"][:2] / f["id"] / "1.bin").is_file())
        msg = dict(sealed(), id="p" * 20, v=1, sig=b64(86), files=[f["id"]])
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=dict(msg, files=["z" * 22]), headers=ha).status_code, 400)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=ha).status_code, 200)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=dict(msg, id="q" * 20), headers=ha).status_code, 400)  # already used
        got = self.c.get(f"/api/chat/{cid}/files/{f['id']}/1", headers=hb)
        self.assertEqual((got.status_code, got.data), (200, b"y" * 1016))
        self.assertIn("immutable", got.headers["Cache-Control"])
        got.close()
        self.assertEqual(self.c.get(f"/api/chat/{cid}/files/{f['id']}/1", headers=hs).status_code, 404)       # not in the chat
        stats = server.social_stats()
        self.assertGreaterEqual(stats["media_bytes"], size)
        self.assertEqual(self.c.delete(f"/api/chat/{cid}/messages/{msg['id']}", headers=ha).status_code, 200)  # unsending removes it
        self.assertEqual(self.c.get(f"/api/chat/{cid}/files/{f['id']}/1", headers=hb).status_code, 404)
        self.assertFalse((server.CHAT_MEDIA_DIR / f["id"][:2] / f["id"]).exists())

    def test_admin_limits(self):
        ha, hb, cid = self.chat("lou", "max")
        try:
            self.settings(chat_media_videos=False, chat_media_max_mb=1, chat_media_quota_mb=2)
            branding = self.c.get("/api/branding", headers=ha).get_json()["settings"]["chat_media"]
            self.assertEqual((branding["video"], branding["image"], branding["max"], branding["chunk"]), (False, True, 1024 * 1024, server.CHAT_CHUNK))
            self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "video", "size": 10}, headers=ha).status_code, 403)
            self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "image", "size": 2 * 1024 * 1024}, headers=ha).status_code, 413)
            self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "exe", "size": 10}, headers=ha).status_code, 400)
            r, _ = self.upload(ha, cid, 1024 * 1024)
            self.assertEqual(r.status_code, 200)
            r = self.c.post(f"/api/chat/{cid}/files", json={"kind": "image", "size": 1024 * 1024}, headers=ha)
            self.assertEqual(r.status_code, 200)                     # exactly at the quota (unfinished uploads count too)
            r = self.c.post(f"/api/chat/{cid}/files", json={"kind": "voice", "size": 1000}, headers=ha)
            self.assertEqual((r.status_code, r.get_json().get("quota")), (413, True))
            self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "voice", "size": 1000}, headers=hb).status_code, 200)   # per listener
        finally:
            self.settings(chat_media_videos=True, chat_media_max_mb=100, chat_media_quota_mb=2048)

    def test_encrypted_arbitrary_files(self):
        ha, hb, cid = self.chat("encfile_a", "encfile_b")
        hs = self.user("encfile_c")
        branding = self.c.get("/api/branding", headers=ha).get_json()["settings"]["chat_media"]
        self.assertTrue(branding["file"])
        size = server.CHAT_CHUNK + 2048
        r, f = self.upload(ha, cid, size, kind="file")
        self.assertEqual(r.status_code, 200)
        msg = dict(sealed(), id="f" * 20, v=1, sig=b64(86), files=[f["id"]])
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=ha).status_code, 200)
        got = self.c.get(f"/api/chat/{cid}/files/{f['id']}/1", headers=hb)
        self.assertEqual((got.status_code, len(got.data)), (200, 2048 + 16))
        got.close()
        self.assertEqual(self.c.get(f"/api/chat/{cid}/files/{f['id']}/1", headers=hs).status_code, 404)
        try:
            self.settings(chat_media_files=False)
            self.assertFalse(self.c.get("/api/branding", headers=ha).get_json()["settings"]["chat_media"]["file"])
            self.assertEqual(self.c.post(f"/api/chat/{cid}/files", json={"kind": "file", "size": 128}, headers=ha).status_code, 403)
        finally:
            self.settings(chat_media_files=True)
        self.assertEqual(self.c.delete(f"/api/chat/{cid}/messages/{msg['id']}", headers=ha).status_code, 200)
        self.assertEqual(self.c.get(f"/api/chat/{cid}/files/{f['id']}/0", headers=hb).status_code, 404)
        self.assertFalse((server.CHAT_MEDIA_DIR / f["id"][:2] / f["id"]).exists())

    def test_disappearing_messages(self):
        ha, hb, cid = self.chat("ned", "ola")
        self.assertEqual(self.c.post(f"/api/chat/{cid}/ttl", json={"ttl": 5}, headers=ha).status_code, 400)
        conv = self.c.post(f"/api/chat/{cid}/ttl", json={"ttl": 3600}, headers=hb).get_json()
        self.assertEqual((conv["ttl"], conv["ttl_log"][-1]["by"]), (3600, "ola"))
        sent = self.c.post(f"/api/chat/{cid}/messages", json=dict(sealed(), id="d" * 20, v=1, sig=b64(86)), headers=ha).get_json()["message"]
        self.assertAlmostEqual(sent["expires"], sent["ts"] + 3600, delta=1)
        self.assertEqual(len(self.c.get(f"/api/chat/{cid}/messages", headers=hb).get_json()["messages"]), 1)
        with server._db_lock: server.db().execute("UPDATE messages SET expires = ? WHERE id = ?", (time.time() - 1, "d" * 20))
        self.assertEqual(self.c.get(f"/api/chat/{cid}/messages", headers=hb).get_json()["messages"], [])
        self.c.post(f"/api/chat/{cid}/ttl", json={"ttl": 0}, headers=ha)
        later = self.c.post(f"/api/chat/{cid}/messages", json=dict(sealed(), id="e" * 20, v=1, sig=b64(86)), headers=ha).get_json()["message"]
        self.assertNotIn("expires", later)

    def test_blend_with_a_friend(self):
        ha, hb = self.friends("pia", "quin")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        with server.users_lock:
            server.users_data["pia"]["history"] = [{"rel_path": r, "count": 3, "last_played": "2026-09-01"} for r in (one, two)]
            server.users_data["pia"]["liked_songs"] = [one, two, three]
            server.users_data["quin"]["history"] = [{"rel_path": one, "count": 9, "last_played": "2026-09-02"}]
            server.users_data["quin"]["liked_songs"] = [one, three, two]
        b = self.c.get("/api/social/users/quin", headers=ha).get_json()["blend"]
        self.assertGreater(b["match"], 50)
        self.assertEqual(b["rels"][0], one)                         # both play it most
        self.assertEqual(sorted(b["rels"]), sorted([one, two, three]))
        self.assertIn("Test Artist", b["common"])
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=ha)
        self.assertNotIn("blend", self.c.get("/api/social/users/quin", headers=ha).get_json())    # keeps theirs private → no blend
        self.c.post("/api/social/settings", json={"share_activity": True}, headers=ha)


class TestRewind(Social):
    def test_year_in_music(self):
        h = self.user("rae")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        for rel, n in ((one, 4), (two, 2), (three, 1)):
            for _ in range(n): self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=h)
        r = self.c.get("/api/rewind?period=year&tz=0", headers=h).get_json()
        self.assertEqual((r["plays"], r["songs"], r["artists"]), (7, 3, 2))
        self.assertEqual(r["top_songs"][0]["rel"], one)
        self.assertEqual(r["top_songs"][0]["plays"], 4)
        self.assertEqual(r["top_artists"][0]["name"], "Test Artist")
        self.assertEqual(r["minutes"], round((12.0 * 4 + 9.5 * 2 + 7.25) / 60))
        self.assertEqual(sum(r["hours"]), 7)
        self.assertIn(r["persona"]["name"], {"Early bird", "Daydreamer", "Golden hour", "Night owl"})
        self.assertEqual((r["streak"], r["active_days"], r["discoveries"]), (1, 1, 3))
        self.assertEqual(r["on_repeat"]["rel"], one)
        self.assertIn(time.gmtime().tm_year, r["years"])
        empty = self.c.get("/api/rewind?period=month&y=2001&m=2&tz=0", headers=h).get_json()
        self.assertEqual((empty["plays"], empty["label"]), (0, "February 2001"))
        log = json.loads(self.c.get("/api/user/export", headers=h).data)["account"]["listening_log"]
        self.assertEqual(len(log), 7)

    def test_history_is_brought_in_once(self):
        h = self.user("sol")
        rel = self.rel("Second Song")
        with server.users_lock:
            server.users_data["sol"]["history"] = [{"rel_path": rel, "count": 5, "last_played": "2025-03-02T21:30:00"}]
        with server._db_lock: server.db().execute("DELETE FROM kv WHERE key = 'plays_backfilled'")
        server.rewind_backfill()
        server.rewind_backfill()   # a second run changes nothing
        r = self.c.get("/api/rewind?period=year&y=2025&tz=0", headers=h).get_json()
        self.assertEqual((r["plays"], r["top_songs"][0]["rel"], sum(r["hours"])), (5, rel, 0))   # no time of day from old history
        self.assertNotIn("persona", r)
        self.assertEqual(self.c.get("/api/rewind?period=month&y=2025&m=3&tz=0", headers=h).get_json()["plays"], 5)

    def test_gone_with_the_account_and_switch(self):
        h = self.user("tam")
        self.c.post("/api/user/record_play", json={"rel_path": self.rel("Opening")}, headers=h)
        try:
            self.settings(feature_rewind=False)
            self.assertEqual(self.c.get("/api/rewind", headers=h).status_code, 403)
            self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["rewind"])
        finally:
            self.settings(feature_rewind=True)
        self.assertEqual(self.c.post("/api/user/delete_account", json={"password": "long-password-1"}, headers=h).status_code, 200)
        with server._db_lock:
            self.assertEqual(server.db().execute("SELECT COUNT(*) FROM plays WHERE user = 'tam'").fetchone()[0], 0)

    def test_collab_switch_blocks_the_api(self):
        h = self.user("uma")
        try:
            self.settings(feature_collab=False)
            self.assertEqual(self.c.get("/api/social/playlists", headers=h).status_code, 403)
        finally:
            self.settings(feature_collab=True)
        self.assertEqual(self.c.get("/api/social/playlists", headers=h).status_code, 200)


class TestListeningStats(Social):
    def plays(self, user, *rows):
        with server._db_lock:
            server.db().executemany("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES (?, ?, ?, ?, ?, ?)",
                                    [(user, ts, rel, secs, n, b) for ts, rel, secs, n, b in rows])

    def test_all_time_numbers(self):
        h = self.user("viv")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        saved = {r: dict(server.library_cache_data[r]) for r in (one, two, three)}
        try:
            server.library_cache_data[one].update(genre="Hip-Hop; Jazz", date="1994-05-02")
            server.library_cache_data[two].update(genre="hip hop", date="")      # no year of its own: the album's
            server.library_cache_data[three].update(genre="Unknown", date="2011")
            for rel, n in ((one, 3), (two, 1), (three, 2)):
                for _ in range(n): self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=h)
            r = self.c.get("/api/stats?range=all&tz=0", headers=h).get_json()
        finally:
            for rel, e in saved.items(): server.library_cache_data[rel] = e
        self.assertEqual((r["plays"], r["songs"], r["artists"], r["albums"]), (6, 3, 2, 2))
        self.assertEqual(r["minutes"], round((12.0 * 3 + 9.5 + 7.25 * 2) / 60))
        self.assertEqual(sum(map(sum, r["heat"])), 6)
        self.assertEqual((r["active_days"], r["streak"], r["longest_streak"]), (1, 1, 1))
        self.assertEqual((r["new_songs"], r["new_artists"], r["new_rate"]), (3, 2, 100))
        self.assertEqual(r["top_songs"][0]["rel"], one)
        self.assertEqual((r["top_artists"][0]["name"], r["top_artists"][0]["plays"]), ("Test Artist", 4))
        self.assertEqual([(g["key"], g["name"]) for g in r["genres"]], [("hiphop", "Hip-Hop"), ("jazz", "Jazz")])   # spellings merged, "Unknown" left out
        self.assertEqual([d["decade"] for d in r["decades"]], [1990, 2010])
        self.assertEqual(r["library"]["played"], 3)
        self.assertEqual(r["step"], "month")
        self.assertEqual(sum(t["min"] for t in r["timeline"]), r["minutes"])
        self.assertEqual(sum(t["new"] for t in r["timeline"]), 3)
        self.assertNotIn("prev_minutes", r)
        self.assertFalse(r["old"])

    def test_year_last_30_days_and_old_history(self):
        h = self.user("wes")
        one, two = self.rel("Opening"), self.rel("Second Song")
        now = time.time()
        y = time.gmtime(now).tm_year
        jan = calendar.timegm((y - 3, 1, 15, 21, 0, 0))
        self.plays("wes", (jan, one, 600, 1, 0), (jan + 86400, one, 600, 1, 0), (jan + 2 * 86400, two, 300, 2, 0),
                   (calendar.timegm((y - 4, 6, 1, 12, 0, 0)), two, 120, 5, 1),                               # brought in from old history
                   (now - 3 * 86400, two, 60, 1, 0), (now - 2 * 86400, two, 60, 1, 0), (now - 40 * 86400, one, 60, 1, 0))
        r = self.c.get(f"/api/stats?range=year&y={y - 3}&tz=0", headers=h).get_json()
        self.assertEqual((r["plays"], r["minutes"], r["longest_streak"], r["prev_minutes"]), (4, 30, 3, 10))
        self.assertEqual([t["min"] for t in r["timeline"]][:2], [30, 0])
        self.assertEqual(len(r["timeline"]), 12)
        self.assertEqual(r["heat"][time.gmtime(jan).tm_wday][21], 1)
        self.assertEqual(r["busiest"], {"date": f"{y - 3}-01-15", "minutes": 10})
        self.assertEqual(r["new_songs"], 2)          # the old history's song isn't counted as a find
        old = self.c.get(f"/api/stats?range=year&y={y - 4}&tz=0", headers=h).get_json()
        self.assertEqual((old["plays"], old["minutes"], sum(map(sum, old["heat"])), old["active_days"], old["new_songs"]), (5, 10, 0, 0, 0))
        self.assertTrue(old["old"])
        m = self.c.get("/api/stats?range=30d&tz=0", headers=h).get_json()
        self.assertEqual((m["plays"], m["step"], len(m["timeline"])), (2, "day", 30))
        self.assertEqual(m["timeline"][-1]["k"], m["today"])
        self.assertEqual(m["prev_minutes"], 1)
        self.assertIn(y - 4, m["years"])
        everything = self.c.get("/api/stats?range=nonsense&tz=0", headers=h).get_json()
        self.assertEqual((everything["range"], everything["plays"]), ("all", 12))
        self.assertEqual(self.c.get("/api/stats?range=year&y=1800", headers=h).status_code, 400)

    def test_only_your_own_and_the_switch(self):
        ha, hb = self.friends("xia", "yan")
        self.c.post("/api/user/record_play", json={"rel_path": self.rel("Opening")}, headers=ha)
        self.assertEqual(self.c.get("/api/stats?u=xia", headers=hb).get_json()["plays"], 0)   # no way to ask for someone else's
        self.assertEqual(server.app.test_client().get("/api/stats").status_code, 401)
        try:
            self.settings(feature_stats=False)
            self.assertEqual(self.c.get("/api/stats", headers=ha).status_code, 403)
            self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["stats"])
        finally:
            self.settings(feature_stats=True)
        self.assertEqual(self.c.get("/api/stats", headers=ha).get_json()["plays"], 1)


class TestSmartTransitions(Base):
    def test_measuring_a_song(self):
        f = TMP / "shape.flac"
        # 1.5 s of silence, a tone that fades out from 7.5 s to 9.5 s, then 2 s of silence.
        expr = "if(between(t,1.5,9.5),0.5*sin(2*PI*440*t)*if(gt(t,7.5),(9.5-t)/2,1),0)"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=" + expr.replace(",", "\\,") + ":s=44100:d=11.5", str(f)], check=True)
        a = server.measure_song(f)
        self.assertAlmostEqual(a["dur"], 11.5, delta=.3)
        self.assertTrue(1.3 <= a["start"] <= 1.5, a)
        self.assertTrue(9.4 <= a["end"] <= 9.8, a)
        self.assertTrue(7.6 <= a["outro"] <= 8.4, a)
        self.assertLess(a["lufs"], -3)

    def test_measured_in_the_background_and_cached(self):
        rel = self.rel("Something Else")
        first = self.c.get("/api/analysis", query_string={"rel": rel, "now": rel}).get_json()["analysis"]
        self.assertIn(rel, first)
        for _ in range(60):
            got = self.c.get("/api/analysis", query_string={"rel": rel}).get_json()["analysis"][rel]
            if got: break
            time.sleep(.5)
        self.assertAlmostEqual(got["dur"], 7.25, delta=.3)
        self.assertLess(got["start"], .3)
        self.assertEqual(self.c.get("/api/analysis", query_string={"rel": "@rabcdef/x.flac"}).get_json()["analysis"], {})
        try:
            self.settings(feature_smart=False)
            self.assertTrue(self.c.get("/api/analysis", query_string={"rel": rel}).get_json()["off"])
        finally:
            self.settings(feature_smart=True)


class TestWaveform(Base):
    """The waveform seek bar's outline of each song."""
    def test_outline_of_a_song(self):
        f = TMP / "wave.flac"
        # A quiet first half (0.1) and a loud second half (0.8).
        expr = "if(lt(t,4),0.1,0.8)*sin(2*PI*440*t)"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=" + expr.replace(",", "\\,") + ":s=44100:d=8", str(f)], check=True)
        p = server.waveform_song(f)
        self.assertEqual(len(p), server.WAVE_BARS)
        self.assertTrue(all(0 <= v <= 100 for v in p))
        self.assertEqual(max(p), 100)
        self.assertLess(max(p[5:90]), 20)        # the quiet half: about an eighth of the loud one
        self.assertGreater(min(p[110:195]), 90)
        # Silence, and PCM that doesn't split evenly into 50 ms windows.
        self.assertEqual(server.waveform_from_pcm([b"\0\0" * 1000], bars=4), [0, 0, 0, 0])
        self.assertIsNone(server.waveform_from_pcm([]))
        one = server.waveform_from_pcm([array.array("h", [100] * 401 + [-200] * 399).tobytes()], bars=2)
        self.assertEqual(one, [50, 100])

    def test_made_in_the_background_and_kept(self):
        rel = self.rel("Something Else")
        with server._db_lock: server.db().execute("DELETE FROM waveform WHERE rel = ?", (rel,))
        first = self.c.get("/api/waveform", query_string={"rel": rel}).get_json()
        self.assertTrue(first.get("pending") or first.get("peaks"), first)
        for _ in range(60):
            got = self.c.get("/api/waveform", query_string={"rel": rel}).get_json()
            if got["peaks"]: break
            time.sleep(.5)
        self.assertEqual(len(got["peaks"]), server.WAVE_BARS)
        with server._db_lock: row = server.db().execute("SELECT data FROM waveform WHERE rel = ?", (rel,)).fetchone()
        self.assertLess(len(row[0]), 1200)
        # Songs from elsewhere, and ones that aren't here, have none (and aren't queued).
        self.assertEqual(self.c.get("/api/waveform", query_string={"rel": "@rabcdef/x.flac"}).get_json(), {"peaks": None})
        self.assertEqual(self.c.get("/api/waveform", query_string={"rel": "nope/missing.flac"}).get_json(), {"peaks": None})
        self.assertEqual(self.c.get("/api/waveform", query_string={"rel": "../../etc/passwd"}).get_json(), {"peaks": None})
        try:
            self.settings(feature_waveform=False)
            r = self.c.get("/api/waveform", query_string={"rel": rel})
            self.assertEqual(r.status_code, 403)
            self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["waveform"])
        finally:
            self.settings(feature_waveform=True)
        self.assertTrue(self.c.get("/api/branding").get_json()["settings"]["features"]["waveform"])

    def test_private_server(self):
        try:
            self.settings(require_login=True)
            self.assertEqual(self.c.get("/api/waveform", query_string={"rel": self.rel("Opening")}).status_code, 401)
        finally:
            self.settings(require_login=False)

class TestDaily(Social):
    def test_a_day_of_guessing(self):
        ha, hb = self.friends("vera", "walt")
        v = self.c.get("/api/daily", headers=ha).get_json()
        self.assertEqual((v["number"], v["stage"], v["tries"], v["done"]), ((server.daily_today() - server.DAILY_EPOCH).days + 1, 0, [], False))
        self.assertTrue(v["ready"])
        self.assertNotIn("answer", v)
        answer = server.daily_pick(server.daily_today())
        self.assertEqual(server.daily_pick(server.daily_today()), answer)          # fixed for the day
        clip = self.c.get("/api/daily/clip?stage=0", headers=ha)
        self.assertEqual((clip.status_code, clip.mimetype), (200, "audio/mpeg"))
        clip.close()
        self.assertEqual(self.c.get("/api/daily/clip?stage=1", headers=ha).status_code, 403)   # not unlocked yet
        wrong = next(r for r in (self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")) if r != answer["rel"])
        v = self.c.post("/api/daily/guess", json={"rel": wrong}, headers=ha).get_json()
        self.assertEqual((v["stage"], v["tries"][0]["r"]), (1, "wrong"))
        self.assertEqual(self.c.get("/api/daily/clip?stage=1", headers=ha).status_code, 200)
        self.assertEqual(self.c.post("/api/daily/guess", json={"rel": "nope.flac"}, headers=ha).status_code, 400)
        self.c.post("/api/daily/guess", json={"skip": True}, headers=ha)
        v = self.c.post("/api/daily/guess", json={"rel": answer["rel"]}, headers=ha).get_json()
        self.assertTrue(v["done"] and v["solved"])
        self.assertEqual(v["answer"]["rel"], answer["rel"])
        self.assertEqual((v["stats"]["streak"], v["stats"]["wins"], v["stats"]["dist"][2]), (1, 1, 1))
        again = self.c.post("/api/daily/guess", json={"skip": True}, headers=ha).get_json()
        self.assertEqual(len(again["tries"]), 3)                                    # finished: nothing changes
        for _ in range(6): v = self.c.post("/api/daily/guess", json={"skip": True}, headers=hb).get_json()
        self.assertTrue(v["done"] and not v["solved"])
        self.assertEqual(v["stats"]["streak"], 0)
        self.assertEqual(self.c.get("/api/daily/clip?stage=5", headers=hb).status_code, 200)
        mine = self.c.get("/api/daily", headers=ha).get_json()["friends"][0]
        self.assertEqual((mine["username"], mine["n"], mine["solved"], mine["grid"]), ("walt", 6, False, ["skip"] * 6))

    def test_streaks_and_switch(self):
        h = self.user("xena")
        today = server.daily_today()
        with server._db_lock:
            for k, solved in ((3, 1), (2, 1), (1, 1)):
                server.db().execute("INSERT INTO daily (user, day, tries, done, solved, n) VALUES ('xena', ?, '[]', 1, ?, 2)",
                                    ((today - server.timedelta(days=k)).isoformat(), solved))
        self.assertEqual(self.c.get("/api/daily", headers=h).get_json()["stats"]["streak"], 3)
        with server._db_lock: server.db().execute("DELETE FROM daily WHERE user = 'xena' AND day = ?", ((today - server.timedelta(days=1)).isoformat(),))
        self.assertEqual(self.c.get("/api/daily", headers=h).get_json()["stats"]["streak"], 0)   # yesterday missed
        try:
            self.settings(feature_daily=False)
            self.assertEqual(self.c.get("/api/daily", headers=h).status_code, 403)
        finally:
            self.settings(feature_daily=True)


class TestDiscover(Social):
    def test_finding_the_hook(self):
        f = TMP / "hook.flac"
        # Quiet verses, a loud chorus from 30 s to 45 s, quiet again.
        expr = "sin(2*PI*330*t)*if(between(t,30,45),0.8,0.08)"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=" + expr.replace(",", "\\,") + ":s=44100:d=70", str(f)], check=True)
        a = server.measure_song(f)
        self.assertAlmostEqual(a["hook"], 30, delta=1.5)

    def test_a_feed_of_new_songs(self):
        ha, hb = self.friends("yuri", "zoe")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.c.post("/api/user/record_play", json={"rel_path": one}, headers=ha)
        for _ in range(3): self.c.post("/api/user/record_play", json={"rel_path": three}, headers=hb)
        items = self.c.get("/api/discover?n=5", headers=ha).get_json()["items"]
        rels = [i["rel"] for i in items]
        self.assertNotIn(one, rels)                                   # already played
        self.assertEqual(sorted(rels), sorted([two, three]))
        pick = next(i for i in items if i["rel"] == three)
        self.assertEqual((pick["why"]["kind"], pick["why"]["user"]), ("friend", "zoe"))
        self.assertIn("has it on repeat", pick["why"]["text"])
        self.assertGreaterEqual(pick["hook"], 0)
        again = [i["rel"] for i in self.c.get("/api/discover?n=5", headers=ha).get_json()["items"]]
        self.assertEqual(sorted(again), sorted([two, three]))         # everything seen: it goes round again
        self.assertEqual(self.c.post("/api/discover/log", json={"action": "like", "rel": two}, headers=ha).status_code, 200)
        self.assertEqual(self.c.post("/api/discover/log", json={"action": "hack"}, headers=ha).status_code, 400)
        with server._db_lock:
            self.assertEqual(server.db().execute("SELECT COUNT(*) FROM events WHERE user = 'yuri' AND kind = 'discover_like'").fetchone()[0], 1)
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=hb)
        pick = next(i for i in self.c.get("/api/discover?n=5", headers=ha).get_json()["items"] if i["rel"] == three)
        self.assertNotEqual(pick["why"]["kind"], "friend")            # zoe keeps her listening to herself now
        self.c.post("/api/social/settings", json={"share_activity": True}, headers=hb)

    def test_clips_from_the_catchiest_part(self):
        ha, _ = self.friends("cleo", "dex")
        self.assertEqual(server.clip_start(61.3, 200), 61.5)                # on a half second
        self.assertEqual(server.clip_start(190, 200), 200 - server.CLIP_SECONDS)   # room for the whole clip
        self.assertEqual(server.clip_start(5, 12), 0)
        items = self.c.get("/api/discover?n=5&q=low", headers=ha).get_json()["items"]
        it = items[0]
        self.assertIn("/api/discover/clip?", it["clip"])
        self.assertIn("q=low", it["clip"])
        self.assertLessEqual(it["clip_start"], it["hook"])
        r = self.c.get(it["clip"], headers=ha)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.mimetype, "audio/mpeg")
        f = TMP / "clip.mp3"
        f.write_bytes(r.data)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                                   capture_output=True, text=True).stdout.strip())
        self.assertLessEqual(dur, server.CLIP_SECONDS + 0.5)
        made = len(list(server.CLIP_DIR.glob("*.mp3")))
        self.assertEqual(self.c.get(it["clip"], headers=ha).data, r.data)      # kept: the same file again
        self.assertEqual(len(list(server.CLIP_DIR.glob("*.mp3"))), made)
        self.assertEqual(server.app.test_client().get(it["clip"]).status_code, 401)   # signed in only
        self.assertEqual(self.c.get("/api/discover/clip?path=../../etc/passwd&start=0", headers=ha).status_code, 404)
        self.assertEqual(self.c.get("/api/discover/clip?path=@src/x/y&start=0", headers=ha).status_code, 404)


class TestAchievements(Social):
    def test_levels_streaks_and_badges(self):
        ha, hb = self.friends("abe", "bo")
        one, two = self.rel("Opening"), self.rel("Something Else")
        for _ in range(5): self.c.post("/api/user/record_play", json={"rel_path": one}, headers=ha)
        self.c.post("/api/user/record_play", json={"rel_path": two}, headers=ha)
        # A time zone where it's midday now, so only the plays put at 2 am there count as night listening.
        now = time.time()
        tz = (int(now // 3600) % 24 - 12) * 60
        local = now - tz * 60
        night = local - local % 86400 + 2 * 3600 + tz * 60
        with server._db_lock:
            server.db().execute("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES ('abe', ?, ?, 600, 10, 0)", (night, one))
            server.db().execute("INSERT INTO daily (user, day, tries, done, solved, n) VALUES ('abe', '2026-01-01', '[]', 1, 1, 1)")
        server.events_add("abe", "party_host", "pty_x")
        server._ach_cache.clear()
        a = self.c.get(f"/api/achievements?tz={tz}", headers=ha).get_json()
        badge = {b["id"]: b for b in a["badges"]}
        self.assertEqual(len(a["badges"]), len(server.BADGES))
        self.assertEqual((a["streak"], a["played_today"]), (1, True))
        self.assertGreaterEqual(a["xp"], 100 + 25 + 50 + 30)             # 100 night minutes, a Daily win from 1 s, a party
        self.assertEqual(a["level"], server.xp_level(a["xp"])[0])
        self.assertEqual((badge["night_owl"]["value"], badge["night_owl"]["tier"], badge["night_owl"]["next"]), (10, 1, 50))
        self.assertEqual((badge["on_repeat"]["value"], badge["on_repeat"]["tier"], badge["explorer"]["value"]), (15, 2, 2))   # 5 + the 10 at night, same day
        self.assertEqual((badge["perfect_pitch"]["tier"], badge["party"]["tier"], badge["social"]["value"]), (1, 1, 1))
        prof = self.c.get("/api/social/users/abe", headers=hb).get_json()["achievements"]
        self.assertEqual(prof["level"], a["level"])
        self.assertTrue(prof["badges"] and all(b["tier"] for b in prof["badges"]))
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=ha)
        self.assertNotIn("achievements", self.c.get("/api/social/users/abe", headers=hb).get_json())
        self.c.post("/api/social/settings", json={"share_activity": True}, headers=ha)

    def test_level_curve(self):
        self.assertEqual(server.xp_level(0)[0], 1)
        self.assertEqual(server.xp_level(60)[0], 2)
        self.assertEqual(server.xp_level(59)[0], 1)
        self.assertEqual(server.xp_level(1620)[0], 10)


class TestLiveChanges(Social):
    """Library changes reach the account's other devices at once: a numbered change list per account, waited on with a
    long poll that names what changed and leaves out the asking device's own changes."""
    def wait(self, h, since, device="", out=None, key=None):
        r = self.c.get(f"/api/changes/wait?since={since}&device={device}", headers=h)
        self.assertEqual(r.status_code, 200)
        if out is not None: out[key] = r.get_json()
        return r.get_json()

    def test_feed(self):
        h = self.user("lia")
        start = self.wait(h, -1)["seq"]                       # no "since": answers at once with where to start
        rel = self.rel("Opening")
        # Many devices wait; a like from the web wakes them all at once, and the web player doesn't hear its own.
        got, ts = {}, []
        for dev in ("web", "phone", "tablet"):
            ts.append(threading.Thread(target=self.wait, args=(h, start, dev, got, dev))); ts[-1].start()
        time.sleep(.3)
        t0 = time.time()
        self.c.post("/api/user/sync", json={"liked_songs": [rel]}, headers={**h, "X-Axdio-Device": "web"})
        for t in ts: t.join(10)
        self.assertLess(time.time() - t0, 3)
        self.assertEqual(got["phone"], {"seq": start + 1, "kinds": ["liked"], "reset": False})
        self.assertEqual(got["tablet"]["kinds"], ["liked"])
        self.assertEqual(got["web"], {"seq": start + 1, "kinds": [], "reset": False})
        # Saving the same thing again isn't a change; a playlist, a setting and a play are, each by its name.
        self.c.post("/api/user/sync", json={"liked_songs": [rel]}, headers=h)
        self.assertEqual(self.wait(h, -1)["seq"], start + 1)
        self.c.post("/api/user/sync", json={"playlists": {"Road": [rel]}}, headers={**h, "X-Axdio-Device": "phone"})
        self.c.post("/api/user/profile", json={"preferences": {"followed_artists": ["test artist"]}}, headers=h)
        self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=h)
        self.c.post("/api/smart-playlists", json={"name": "Short", "rules": [{"f": "plays", "op": "gt", "v": 0}]}, headers=h)
        self.assertEqual(self.wait(h, start + 1, "web")["kinds"], ["history", "playlists", "prefs", "smart"])
        self.assertEqual(self.wait(h, start + 1, "phone")["kinds"], ["history", "prefs", "smart"])
        # Another account hears nothing of it and isn't woken by it.
        o = self.user("max")
        oseq = self.wait(o, -1)["seq"]
        th = threading.Thread(target=self.wait, args=(o, oseq, "", got, "other")); th.start()
        time.sleep(.2)
        self.c.post("/api/user/sync", json={"liked_songs": []}, headers=h)
        th.join(.5)
        self.assertTrue(th.is_alive())                       # still waiting
        with unittest.mock.patch.object(server, "CHANGES_WAIT", 0.2):
            self.c.post("/api/user/sync", json={"liked_songs": [rel]}, headers=o)
            th.join(5)
        self.assertEqual(got["other"]["kinds"], ["liked"])
        # Nothing new: answers after the wait with the same number.
        seq = self.wait(h, -1)["seq"]
        with unittest.mock.patch.object(server, "CHANGES_WAIT", 0.3):
            t0 = time.time()
            self.assertEqual(self.wait(h, seq, "web"), {"seq": seq, "kinds": [], "reset": False})
            self.assertGreaterEqual(time.time() - t0, .25)
        # A number from before a restart (or longer ago than the list remembers): fetch everything.
        for bad in (seq + 50, 5):
            r = self.wait(h, bad)
            self.assertTrue(r["reset"]); self.assertIn("liked", r["kinds"]); self.assertEqual(r["seq"], seq)
        # Signed out: nothing to wait for.
        self.assertEqual(server.app.test_client().get("/api/changes/wait?since=1").status_code, 401)

    def test_collab_and_friends_reach_the_feed(self):
        ha, hb = self.user("nia"), self.user("oz")
        sb = self.wait(hb, -1)["seq"]
        self.c.post("/api/social/friends/request", json={"username": "oz"}, headers=ha)
        self.assertIn("friends", self.wait(hb, sb)["kinds"])


class TestConnect(Social):
    """Connect: devices see what the others play, control them, and an account plays on one device at a time."""
    def beat(self, h, dev, **state):
        return self.c.post("/api/devices/heartbeat", json={"device_id": dev, "device_name": dev.title(), "kind": "desktop", "state": state}, headers=h).get_json()

    def test_remote_control(self):
        h = self.user("cass")
        rel = self.rel("Opening")
        self.beat(h, "phone", playing=True, rel_path=rel, currentTime=10, duration=12, volume=.5)
        v = self.beat(h, "laptop")
        phone = next(d for d in v["devices"] if d["id"] == "phone")
        self.assertEqual((phone["state"]["playing"], phone["state"]["rel_path"], v["active"]), (True, rel, "phone"))
        self.assertEqual([d["me"] for d in v["devices"]], [True, False])         # this device first
        # The laptop waits for news: a command for the phone wakes it (and the phone) at once.
        rev = v["rev"]
        got = {}
        def wait(name, dev):
            got[name] = self.c.get(f"/api/devices/wait?device_id={dev}&rev={rev}", headers=h).get_json()
        ts = [threading.Thread(target=wait, args=("laptop", "laptop")), threading.Thread(target=wait, args=("phone", "phone"))]
        for t in ts: t.start()
        time.sleep(.3)
        t0 = time.time()
        r = self.c.post("/api/devices/command", json={"target": "phone", "type": "pause", "from": "laptop"}, headers=h).get_json()
        for t in ts: t.join(10)
        self.assertLess(time.time() - t0, 5)
        self.assertFalse(next(d for d in r["devices"] if d["id"] == "phone")["state"]["playing"])      # shown paused at once
        self.assertEqual([c["type"] for c in got["phone"]["commands"]], ["pause"])
        self.assertEqual(got["laptop"]["commands"], [])
        # Only the last volume waiting counts; and an unknown command or device is refused.
        for vol in (.2, .3, .9): self.c.post("/api/devices/command", json={"target": "phone", "type": "volume", "volume": vol}, headers=h)
        cmds = self.beat(h, "phone", playing=False, rel_path=rel, currentTime=10)["commands"]
        self.assertEqual([(c["type"], c["volume"]) for c in cmds], [("volume", .9)])
        self.assertEqual(self.c.post("/api/devices/command", json={"target": "phone", "type": "format"}, headers=h).status_code, 400)
        self.assertEqual(self.c.post("/api/devices/command", json={"target": "nope", "type": "play"}, headers=h).status_code, 404)
        # Play something else there: the list, where to start and how, for the device to play.
        self.c.post("/api/devices/command", json={"target": "phone", "type": "play_rels", "rels": [rel, 5, "x"], "index": 0, "shuffle": True,
                                                  "ctx": {"type": "album", "ref": "k", "name": "First Album"}}, headers=h)
        c = self.beat(h, "phone", rel_path=rel)["commands"][0]
        self.assertEqual((c["type"], c["rels"], c["index"], c["shuffle"], c["ctx"]["name"]), ("play_rels", [rel, "x"], 0, True, "First Album"))
        # Another account doesn't see (or control) these devices.
        other = self.user("dax")
        self.assertEqual(self.beat(other, "tablet")["devices"][0]["id"], "tablet")
        self.assertEqual(self.c.post("/api/devices/command", json={"target": "phone", "type": "play"}, headers=other).status_code, 404)

    def test_one_device_plays_at_a_time(self):
        h = self.user("eli")
        rel = self.rel("Opening")
        self.beat(h, "phone", playing=True, rel_path=rel, currentTime=3)
        v = self.beat(h, "laptop", playing=True, rel_path=rel, currentTime=0)
        self.assertEqual(v["active"], "laptop")
        cmds = self.beat(h, "phone", playing=True, rel_path=rel, currentTime=4)["commands"]   # said before it heard
        self.assertEqual([(c["type"], c["why"]) for c in cmds], [("pause", "elsewhere")])
        v = self.beat(h, "laptop", playing=True, rel_path=rel, currentTime=1)
        self.assertEqual((v["active"], next(d for d in v["devices"] if d["id"] == "phone")["state"]["playing"]), ("laptop", False))
        self.assertEqual(self.beat(h, "laptop", playing=True, rel_path=rel, currentTime=2)["commands"], [])   # the laptop isn't paused back
        # Signed out, devices on one network see each other but don't pause each other.
        g = server.app.test_client()
        g.post("/api/devices/heartbeat", json={"device_id": "g1", "state": {"playing": True, "rel_path": rel}})
        g.post("/api/devices/heartbeat", json={"device_id": "g2", "state": {"playing": True, "rel_path": rel}})
        d = g.post("/api/devices/heartbeat", json={"device_id": "g1", "state": {"playing": True, "rel_path": rel}}).get_json()
        self.assertEqual((d["commands"], sorted(x["id"] for x in d["devices"])), ([], ["g1", "g2"]))

    def test_devices_go_away(self):
        h = self.user("fay")
        self.beat(h, "old")
        server.active_devices["fay"]["old"]["last_seen"] -= server.DEVICE_ALIVE + 1
        self.assertEqual([d["id"] for d in self.beat(h, "new")["devices"]], ["new"])

    def test_discord_status_from_the_playing_device(self):
        """Discord status shows what the device that's playing plays: an idle player that's open somewhere else
        doesn't clear it, and External songs show too (what they are comes from the player)."""
        self.settings(discord_client_id="123456789012345678", discord_presence=True, library_source_far=True)
        server.LIBRARY_SOURCES["far"] = {"pid": "x", "id": "far", "name": "Far Away", "search": None, "stream": None}
        try:
            h = self.user("gus")
            key = self.c.post("/api/user/presence", headers=h).get_json()["key"]
            feed = lambda: self.c.get("/api/presence", headers={"Authorization": "Bearer " + key}).get_json()["activity"]
            rel = self.rel("Opening")
            self.beat(h, "phone", playing=True, rel_path=rel, currentTime=2, duration=12)
            self.assertEqual(feed()["details"], "Opening")
            self.beat(h, "laptop", playing=False)                  # open, doing nothing
            self.assertEqual(feed()["details"], "Opening")
            ext = "@far/connectsong"
            self.beat(h, "phone", playing=True, rel_path=ext, currentTime=1, duration=200,
                      track={"title": "Far Song", "artist": "Far Artist", "album": "Far Album", "item": {"cover": "https://img.example.com/a.jpg", "src": "far"}})
            act = feed()
            self.assertEqual((act["details"], act["state"], act["assets"]["large_image"]), ("Far Song", "Far Artist", "https://img.example.com/a.jpg"))
            self.assertEqual(act["timestamps"]["end"] - act["timestamps"]["start"], 200)
            link = act["buttons"][0]["url"]
            self.assertIn("/track/", link)
            sid = link.rsplit("/", 1)[1]                                       # remembered, so the link works for anyone
            with server._db_lock: self.assertTrue(server.db().execute("SELECT 1 FROM ext_shares WHERE id = ?", (sid,)).fetchone())
            # Artwork the player has through the server (its copy of a source's) shows as the artwork itself.
            self.beat(h, "phone", playing=True, rel_path=ext, currentTime=2, duration=200,
                      track={"title": "Far Song", "item": {"src": "far", "cover": "/api/sources/far/art?u=https%3A%2F%2Fimg.example.com%2Fb.jpg&s=x"}})
            self.assertEqual(feed()["assets"]["large_image"], "https://img.example.com/b.jpg")
            self.beat(h, "phone", playing=False, rel_path=ext, currentTime=5, duration=200)
            self.assertIsNone(feed())
        finally:
            server.LIBRARY_SOURCES.pop("far", None)
            self.settings(discord_client_id="", library_source_far=False)


class TestShareTrackNumbers(unittest.TestCase):
    def test_track_of(self):
        """Track 8 of an album with 5 of its songs here isn't "8 of 5": the tags' total when they say, else just "8"."""
        of = server._track_of
        self.assertEqual(of({"track_number": "8/12"}, 5), 12)
        self.assertEqual(of({"track_number": "8"}, 5), 0)
        self.assertEqual(of({"track_number": "3"}, 5), 5)
        self.assertEqual(of({"track_number": "8/4"}, 9), 9)            # a total smaller than the number is wrong: not used
        self.assertEqual(of({}, 5), 5)


class TestGetTheApp(Base):
    """The player's "Install app" links: the newest Windows installer and Android APK of Axdio's GitHub releases."""
    def test_newest_apps(self):
        rels = [{"tag_name": "windows-v1.1.0", "assets": [{"name": "Axdio-Setup-1.1.0.exe", "browser_download_url": "https://dl/w110", "size": 9}]},
                {"tag_name": "windows-v1.10.0", "assets": [{"name": "Axdio-Setup-1.10.0.exe", "browser_download_url": "https://dl/w1100", "size": 10},
                                                            {"name": "Axdio-1.10.0-portable.exe", "browser_download_url": "https://dl/p"}]},
                {"tag_name": "windows-latest", "assets": [{"name": "Axdio-Setup-9.9.9.exe", "browser_download_url": "https://dl/nope"}]},
                {"tag_name": "android-v1.4.0", "draft": True, "assets": [{"name": "Axdio-1.4.0.apk", "browser_download_url": "https://dl/draft"}]},
                {"tag_name": "android-v1.3.0", "body": "- **New.** Things\n", "published_at": "2026-12-01T10:00:00Z",
                 "assets": [{"name": "Axdio-1.3.0.apk", "browser_download_url": "https://dl/a130", "size": 3, "digest": "sha256:" + "AB" * 32}]},
                {"tag_name": "v2.23.1", "assets": []}]
        class Res(io.BytesIO):
            def __enter__(self): return self
            def __exit__(self, *a): pass
        calls = []
        def fake(req, timeout=0):
            calls.append(req.full_url)
            return Res(json.dumps(rels).encode())
        server._apps.update(t=0, data=None)
        with unittest.mock.patch.object(server.urllib.request, "urlopen", fake):
            d = self.c.get("/api/apps").get_json()
            self.assertEqual(d, {"windows": {"version": "1.10.0", "size": 10, "url": "/download/windows", "file": "https://dl/w1100",
                                             "sha256": "", "notes": "", "published": ""},
                                 # The Android app's update check: the file itself, its checksum and the release notes.
                                 "android": {"version": "1.3.0", "size": 3, "url": "/download/android", "file": "https://dl/a130",
                                             "sha256": "ab" * 32, "notes": "- **New.** Things", "published": "2026-12-01T10:00:00Z"}})
            self.assertEqual(self.c.get("/download/windows").headers["Location"], "https://dl/w1100")
            self.assertEqual(self.c.get("/download/android").headers["Location"], "https://dl/a130")
            self.assertEqual(len(calls), 1)                          # looked up once, then kept for an hour
        # GitHub unreachable before anything was known: the release pages instead of the files.
        server._apps.update(t=0, data=None)
        with unittest.mock.patch.object(server.urllib.request, "urlopen", side_effect=OSError("offline")):
            self.assertEqual(self.c.get("/api/apps").get_json(), {})
            self.assertIn("/releases", self.c.get("/download/android").headers["Location"])
        server._apps.update(t=0, data=None)


class TestNotes(Social):
    def test_notes_for_friends(self):
        ha, hb = self.friends("cleo", "dex")
        hc = self.user("eli")
        rel = self.rel("Opening")
        r = self.c.post("/api/social/note", json={"text": "  this  song  on repeat all day long, no regrets at all whatsoever  ", "rel": rel}, headers=ha).get_json()
        self.assertEqual(len(r["note"]["text"]), 60)
        self.assertEqual((r["note"]["rel"], r["note"]["title"]), (rel, "Opening"))
        got = self.c.get("/api/social/notes", headers=hb).get_json()
        self.assertEqual([f["username"] for f in got["friends"]], ["cleo"])
        self.assertIsNone(got["mine"])
        self.assertEqual(self.c.get("/api/social/notes", headers=hc).get_json()["friends"], [])       # not a friend
        self.c.post("/api/social/note", json={"text": "hi", "rel": "nope.flac"}, headers=hb)
        self.assertNotIn("rel", self.c.get("/api/social/notes", headers=hb).get_json()["mine"])     # unknown songs are dropped
        with server.users_lock: server.users_data["cleo"]["note"]["until"] = time.time() - 1
        self.assertEqual(self.c.get("/api/social/notes", headers=hb).get_json()["friends"], [])       # 24 hours are up
        self.c.post("/api/social/note", json={"clear": True}, headers=hb)
        self.assertIsNone(self.c.get("/api/social/notes", headers=hb).get_json()["mine"])
        try:
            self.settings(feature_notes=False)
            self.assertEqual(self.c.post("/api/social/note", json={"text": "x"}, headers=ha).status_code, 403)
        finally:
            self.settings(feature_notes=True)


class TestChartAndCapsule(Social):
    def test_friends_chart(self):
        ha, hb = self.friends("fae", "gil")
        hc = self.user("hal2")
        one, two, three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        play = lambda h, rel, n: [self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=h) for _ in range(n)]
        play(ha, one, 3); play(hb, one, 2); play(hb, two, 4); play(hc, three, 9)       # hal2 isn't a friend
        with server._db_lock:                                                            # last week, two was on top
            server.db().execute("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES ('gil', ?, ?, 60, 20, 0)", (time.time() - 10 * 86400, two))
        ch = self.c.get("/api/social/chart", headers=ha).get_json()
        self.assertEqual([i["rel"] for i in ch["items"]], [one, two])                    # 5 plays by two people beat 4 by one
        top = ch["items"][0]
        self.assertEqual((top["rank"], top["prev"], top["plays"], top["n_listeners"]), (1, None, 5, 2))
        self.assertEqual(ch["items"][1]["prev"], 1)
        self.assertEqual(top["listeners"][0]["username"], "fae")
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=hb)
        self.assertEqual([i["rel"] for i in self.c.get("/api/social/chart", headers=ha).get_json()["items"]], [one])
        self.c.post("/api/social/settings", json={"share_activity": True}, headers=hb)

    def test_time_capsule(self):
        h = self.user("ida")
        one, two = self.rel("Opening"), self.rel("Second Song")
        now = time.time()
        with server._db_lock:
            server.db().execute("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES ('ida', ?, ?, 60, 2, 0)", (now - 365 * 86400, one))
            server.db().execute("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES ('ida', ?, ?, 60, 6, 1)", (now - 90 * 86400, two))
        tc = self.c.get("/api/timecapsule?tz=0", headers=h).get_json()
        if tc["years"]:                                                                   # (not when last year had no 29 February)
            self.assertEqual((tc["years"][0]["ago"], tc["years"][0]["songs"][0]["rel"]), (1, one))
        self.assertEqual([s["rel"] for s in tc["rediscover"]], [two])                   # 6 plays, none for 90 days
        self.assertEqual(tc["rediscover"][0]["plays"], 6)


class TestSecretChats(Social):
    def dev(self, i): return {"id": (i * 16)[:16], "enc": b64(87, "E"), "sig": b64(87, "S"), "cert": b64(86), "label": "Phone"}

    def test_one_device_each(self):
        ha, hb = self.friends("jo", "kai")
        for h, tag in ((ha, "A"), (hb, "C")): self.c.post("/api/chat/keys", json=fake_keys(tag), headers=h)
        self.assertEqual(self.c.post("/api/chat/secret", json={"username": "kai", "device": {"id": "x"}}, headers=ha).status_code, 400)
        self.assertEqual(self.c.post("/api/chat/secret", json={"username": "lu", "device": self.dev("a")}, headers=ha).status_code, 404)
        c = self.c.post("/api/chat/secret", json={"username": "kai", "device": self.dev("a")}, headers=ha).get_json()
        cid = c["id"]
        self.assertTrue(cid.startswith("sc_"))
        self.assertEqual((c["kind"], list(c["devices"])), ("secret", ["jo"]))
        key = lambda by, dev, v=1: {"v": v, "conv": cid, "by": by, "ts": 1, "ev": 0, "members": ["jo", "kai"], "sig": b64(86), "dev": dev, "dsig": b64(86),
                                    "wraps": {m: dict(sealed(), e=b64(87)) for m in ("jo", "kai")}, "fps": {m: "a" * 64 for m in ("jo", "kai")}}
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key("jo", "a" * 16)}, headers=ha).status_code, 409)   # kai hasn't opened it
        self.assertEqual(self.c.post(f"/api/chat/{cid}/accept", json={"device": self.dev("b")}, headers=ha).status_code, 409)   # jo's side is taken
        acc = self.c.post(f"/api/chat/{cid}/accept", json={"device": self.dev("b")}, headers=hb).get_json()
        self.assertEqual(acc["devices"]["kai"]["id"], "b" * 16)
        self.assertEqual(self.c.post(f"/api/chat/{cid}/accept", json={"device": self.dev("c")}, headers=hb).status_code, 409)   # once only
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key("jo", "z" * 16)}, headers=ha).status_code, 403)   # another device of jo's
        self.assertEqual(self.c.post(f"/api/chat/{cid}/keys", json={"key": key("jo", "a" * 16)}, headers=ha).status_code, 200)
        stored = self.c.get(f"/api/chat/{cid}", headers=hb).get_json()["keys"][0]
        self.assertEqual((stored["dev"], stored["dsig"]), ("a" * 16, b64(86)))
        msg = dict(sealed(), id="s" * 20, v=1, sig=b64(86))
        self.assertEqual(self.c.post(f"/api/chat/{cid}/messages", json=msg, headers=hb).status_code, 200)
        self.assertEqual(len(self.c.get(f"/api/chat/{cid}/messages", headers=ha).get_json()["messages"]), 1)
        self.assertEqual(self.c.get(f"/api/chat/{cid}", headers=self.user("mo")).status_code, 404)                                # not in it


class TestMoments(Base):
    def test_shared_moment_opens_at_that_second(self):
        rel = self.rel("Opening")
        sid = server.share_id("t", rel)
        r = self.c.get(f"/track/{sid}/open?t=73")
        self.assertEqual(r.status_code, 302)
        self.assertTrue(r.headers["Location"].endswith("&t=73"), r.headers["Location"])
        self.assertNotIn("t=", self.c.get(f"/track/{sid}/open").headers["Location"])
        self.assertNotIn("t=", self.c.get(f"/track/{sid}/open?t=999999").headers["Location"])   # nonsense ignored


class TestTitleFixer(Social):
    """Fixing titles and tags of a folder, a song or chosen artists."""
    def song(self, rel, title, artist, **tags):
        p = MUSIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        meta = sum([["-metadata", f"{k}={v}"] for k, v in dict(title=title, artist=artist, **tags).items() if v], [])
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=500:duration=2", *meta, str(p)], check=True)
        server.refresh_library_entry(rel)
        self.made.append(rel)
        return p

    def setUp(self):
        super().setUp()
        self.made = []

    def tearDown(self):
        for rel in self.made:
            (MUSIC / rel).unlink(missing_ok=True)
            with server.library_cache_lock: server.library_cache_data.pop(rel, None)
        super().tearDown()

    def test_cleaning_titles(self):
        clean = lambda title, artists, rel="NERO/Singles/x.flac", **t: server.clean_label(dict(title=title, artists=artists, **t), rel)[0]["title"]
        self.assertEqual(clean("NERO - 2808", ["NERO"]), "2808")
        self.assertEqual(clean("Nero – Promises", ["NERO"]), "Promises")                     # any case, en dash
        self.assertEqual(clean("NERO - Into The Night", ["Someone"], "NERO/x.flac"), "Into The Night")   # the folder is the artist
        self.assertEqual(clean("Donell Jones - Where I Wanna Be (Official Video)", ["Donell Jones"]), "Where I Wanna Be")
        self.assertEqual(clean("01 - Night Away (Dance)", ["A1 x J1"], tracknumber="1"), "Night Away (Dance)")
        self.assertEqual(clean("Relaxing Cello [oDqJFXaFLzc]", ["Jesse Ahmann"]), "Relaxing Cello")
        # Not the song's own artist, or not a prefix at all: left alone.
        self.assertEqual(clean("3 GIRLS 1 DECK!! huge congrats to @anjunadeep - WE LOVE YOU!!", ["NA"], "NA/x.flac"), "3 GIRLS 1 DECK!! huge congrats to @anjunadeep - WE LOVE YOU!!")
        self.assertEqual(clean("Architect (feat. Currents) - Re-Recorded", ["Currents"], "Currents/x.flac"), "Architect (feat. Currents) - Re-Recorded")
        self.assertEqual(clean("I Remember California - Remastered 2013", ["R.E.M"], "R.E.M/x.flac"), "I Remember California - Remastered 2013")
        self.assertEqual(clean("Nightcore - Someone You Loved", ["NightcoreChase"], "NightcoreChase/x.flac"), "Nightcore - Someone You Loved")
        self.assertEqual(clean("22 - Acoustic", ["Band"], tracknumber="3"), "22 - Acoustic")         # a number that isn't its track
        self.assertEqual(clean("It Only Gets Darker (Live)", ["Currents"]), "It Only Gets Darker (Live)")
        # No tags: the file name and folder say what it is.
        label, notes = server.clean_label({"title": "", "artists": []}, "The Weeknd/Starboy/01 - Starboy.flac")
        self.assertEqual((label["title"], label["artists"], label["album"]), ("Starboy", ["The Weeknd"], "Starboy"))

    def test_quick_fix_and_undo(self):
        p = self.song("NEROFIX/Singles/NERO - 2808.flac", "NERO - 2808", "NERO")
        r = server.fix_track("NEROFIX/Singles/NERO - 2808.flac", quick=True)
        self.assertEqual((r["result"], r["after"]["title"]), ("cleaned", "2808"))
        self.assertEqual(server.read_track_tags(p)["title"], "2808")
        self.assertEqual(server.library_cache_data["NEROFIX/Singles/NERO - 2808.flac"]["title"], "2808")
        self.assertEqual(server.fix_track("NEROFIX/Singles/NERO - 2808.flac", quick=True)["result"], "ok")     # nothing left to do
        server.undo_fix(r["id"])
        self.assertEqual(server.read_track_tags(p)["title"], "NERO - 2808")
        with self.assertRaises(ValueError): server.undo_fix(r["id"])

    def test_confirmed_by_fingerprint(self):
        p = self.song("NEROFIX/Loose/NERO - Promises.flac", "NERO - Promises", "NERO")
        orig = {n: getattr(server, n) for n in ("verify_file", "reference_metadata", "fetch_bytes")}
        seen = {}
        def verify(path, label, duration, refs=None, second_opinion=True, fps=None):
            seen["label"] = dict(label)
            return {"status": "ok", "ber": 0.04, "reason": "Matches", "ref": {"source": "deezer", "id": 42, "title": "Promises", "artist": "Nero", "strong": True, "via": "search"}}
        server.verify_file = verify
        server.reference_metadata = lambda ref: {"title": "Promises", "artists": ["Nero"], "album": "Welcome Reality", "albumartist": "Nero",
                                                 "date": "2011-08-12", "tracknumber": 4, "isrc": "GBUM71104571", "cover_url": ""}
        server.fetch_bytes = lambda url, **k: None
        try:
            r = server.fix_track("NEROFIX/Loose/NERO - Promises.flac")
        finally:
            for n, f in orig.items(): setattr(server, n, f)
        self.assertEqual(seen["label"]["title"], "Promises")                 # looked up by the cleaned title
        self.assertEqual(r["result"], "fixed")
        t = server.read_track_tags(p)
        # The catalog's details, in this library's spelling of the artist ("Nero" is "NERO" here).
        self.assertEqual((t["title"], t["artists"], t["album"], t["tracknumber"], t["isrc"]), ("Promises", ["NERO"], "Welcome Reality", "4", "GBUM71104571"))
        self.assertEqual(server.audit_db["NEROFIX/Loose/NERO - Promises.flac"]["status"], "ok")
        server.undo_fix(r["id"])
        t = server.read_track_tags(p)
        self.assertEqual((t["title"], t["artists"], t["album"], t["isrc"]), ("NERO - Promises", ["NERO"], "", ""))

    def test_spelling_is_kept(self):
        self.assertEqual(server._prefer_title("Bad Trip", "Bad Trip (Original Mix)"), "Bad Trip")
        self.assertEqual(server._prefer_title("STARBOY", "Starboy"), "STARBOY")
        self.assertEqual(server._prefer_title("Bad Trip Remix - Bar9 Remix", "Bad Trip Remix (Bar9 Remix)"), "Bad Trip Remix (Bar9 Remix)")
        self.assertEqual(server._prefer_artists(["NERO"], ["Nero"]), ["NERO"])
        self.assertEqual(server._prefer_artists(["The Weeknd"], ["The Weeknd", "Daft Punk"]), ["The Weeknd", "Daft Punk"])

    def test_stale_library_entries_are_read_again(self):
        rel = "NEROFIX/Stale/NERO - 2808.flac"
        self.song(rel, "2808", "NERO")
        stale = lambda **x: dict({"title": "NERO - 2808", "artist": "NERO", "album": "Singles", "has_cover": None,
                                  "mtime": (MUSIC / rel).stat().st_mtime, "track_number": None,
                                  "date": "", "genre": ""}, **x)                   # as entries are since smart playlists
        # The fixer reads the file again when the library shows something else.
        with server.library_cache_lock: server.library_cache_data[rel] = stale()
        r = server.fix_track(rel, quick=True)
        self.assertEqual((r["result"], r["before"]["title"], r["after"]["title"]), ("refreshed", "NERO - 2808", "2808"))
        # So does the scanner: a read that failed, and (once, after updating) entries that look like one.
        with server.library_cache_lock: server.library_cache_data[rel] = stale(unread=True, has_cover=False)
        server.scan_library()
        self.assertEqual(server.library_cache_data[rel]["title"], "2808")
        self.assertNotIn("unread", server.library_cache_data[rel])
        server.REREAD_MARK.unlink(missing_ok=True)
        with server.library_cache_lock: server.library_cache_data[rel] = stale()
        server.scan_library()
        self.assertEqual(server.library_cache_data[rel]["title"], "2808")
        self.assertTrue(server.REREAD_MARK.exists())
        with server.library_cache_lock: server.library_cache_data[rel] = stale()
        server.scan_library()
        self.assertEqual(server.library_cache_data[rel]["title"], "NERO - 2808")       # only once

    def test_scopes_and_the_job(self):
        self.song("NEROFIX/A/NERO - One.flac", "NERO - One", "NERO")
        self.song("NEROFIX/B/NERO - Two.flac", "NERO - Two", "NERO")
        self.assertEqual(sorted(server.scope_rels({"paths": ["NEROFIX/A"]})), ["NEROFIX/A/NERO - One.flac"])
        self.assertEqual(len(server.scope_rels({"artists": ["nero"]})), 2)
        self.assertIn(self.rel("Something Else"), server.scope_rels({"paths": ["NEROFIX/A"], "artists": ["Other Artist"]}))
        self.assertEqual(len(server.scope_rels({})), len([r for r in server.library_cache_data if not r.startswith("@")]))
        a = self.admin()
        d = a.get("/api/admin/library/scope?q=nerofix").get_json()
        self.assertEqual([f["path"] for f in d["folders"]], ["NEROFIX", "NEROFIX/A", "NEROFIX/B"])
        self.assertEqual(self.c.get("/api/admin/library/scope").status_code, 401)
        r = a.post("/api/admin/tagfix/start", json={"paths": ["NEROFIX"], "quick": True})
        self.assertEqual(r.get_json()["total"], 2)
        for _ in range(200):
            st = a.get("/api/admin/tagfix/status").get_json()
            if st["status"] != "running": break
            time.sleep(0.1)
        self.assertEqual((st["status"], st["changed"]), ("completed", 2))
        self.assertEqual(sorted(x["after"]["title"] for x in st["results"]), ["One", "Two"])
        self.assertEqual(a.post("/api/admin/tagfix/undo", json={"all": True}).get_json()["undone"], 2)
        self.assertEqual(server.read_track_tags(MUSIC / "NEROFIX/A/NERO - One.flac")["title"], "NERO - One")
        self.assertEqual(a.post("/api/admin/tagfix/start", json={"paths": ["Nowhere"]}).status_code, 400)
        # The audit runs on a chosen scope too (the catalogs are out of reach here).
        orig, server.http_json = server.http_json, (lambda *a, **k: None)
        try:
            r = a.post("/api/admin/audit/start", json={"paths": ["NEROFIX/B"], "workers": 1})
            self.assertEqual(r.status_code, 200)
            for _ in range(200):
                st = a.get("/api/admin/audit/status").get_json()
                if st["status"] != "running": break
                time.sleep(0.1)
        finally:
            server.http_json = orig
        self.assertEqual(st["total"], 1)




class TestDuplicates(Social):
    """Finding the same song twice, keeping the best copy and putting it where it belongs."""
    def audio(self, rel, seed, codec=(), secs=14, swap=None, **tags):
        """A song of pink noise; the same seed is the same recording. `swap` = (start, seconds, seed) puts other noise there."""
        p = MUSIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        meta = sum([["-metadata", f"{k}={v}"] for k, v in tags.items() if v], [])
        src = ["-f", "lavfi", "-i", f"anoisesrc=d={secs}:c=pink:r=44100:a=0.4:s={seed}"]
        if swap:
            at, n, other = swap
            src += ["-f", "lavfi", "-i", f"anoisesrc=d={n}:c=pink:r=44100:a=0.4:s={other}", "-filter_complex",
                    f"[0]atrim=0:{at}[a];[0]atrim={at + n}:{secs},asetpts=PTS-STARTPTS[c];[a][1][c]concat=n=3:v=0:a=1"]
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *src, "-ac", "2", *codec, *meta, str(p)], check=True)
        server.refresh_library_entry(rel)
        self.made.append(rel)
        return p

    def setUp(self):
        super().setUp()
        self.made = []

    def tearDown(self):
        for rel in self.made:
            (MUSIC / rel).unlink(missing_ok=True)
            with server.library_cache_lock: server.library_cache_data.pop(rel, None)
        shutil.rmtree(MUSIC / "DupArtist", ignore_errors=True)
        with server.library_cache_lock:
            for rel in [r for r in server.library_cache_data if r.startswith("DupArtist/")]: server.library_cache_data.pop(rel)
        super().tearDown()

    def run_finder(self, a, **body):
        self.assertEqual(a.post("/api/admin/dups/start", json=dict({"paths": ["DupArtist"]}, **body)).status_code, 200)
        for _ in range(300):
            st = a.get("/api/admin/dups/status").get_json()
            if st["status"] != "running": break
            time.sleep(0.1)
        self.assertEqual(st["status"], "completed", st["logs"])
        return st

    def test_find_keep_move_and_remap(self):
        # The same recording three times: a sparsely tagged FLAC loose in the artist's folder, a well-tagged MP3 in the
        # album's folder, and a FLAC titled "DupArtist - Glow" elsewhere. Plus look-alikes that aren't duplicates.
        loose = self.audio("DupArtist/Glow.flac", 11, title="Glow", artist="DupArtist")
        mp3 = self.audio("DupArtist/Night Drive/03 - Glow.mp3", 11, ("-b:a", "192k"), title="Glow", artist="DupArtist", album="Night Drive",
                         album_artist="DupArtist", track="3", date="2021", TSRC="USXX12100003")
        self.audio("DupArtist/Downloads/DupArtist - Glow.flac", 11, title="DupArtist - Glow", artist="DupArtist")
        self.audio("DupArtist/Downloads/Glow (Clean).flac", 11, title="Glow (Clean)", artist="DupArtist")        # another edit
        self.audio("DupArtist/Other/Glow.flac", 12, title="Glow", artist="DupArtist")                             # another recording
        self.audio("DupArtist/Covers/Glow.flac", 11, title="Glow", artist="Someone Else")                         # another artist
        (MUSIC / "DupArtist/Night Drive/03 - Glow.lrc").write_text("[00:01.00] la\n")
        a = self.admin()
        ha = self.friends("dupfan", "dupbuddy")[0]
        loose_rel, down_rel = "DupArtist/Glow.flac", "DupArtist/Downloads/DupArtist - Glow.flac"
        self.c.post("/api/user/sync", json={"liked_songs": [down_rel, self.rel("Opening")]}, headers=ha)
        with server._db_lock: server.db().execute("INSERT INTO plays (user, ts, rel, secs) VALUES ('dupfan', ?, ?, 14)", (time.time(), down_rel))
        st = self.run_finder(a)
        self.assertEqual(len(st["groups"]), 1, st["logs"])
        g = st["groups"][0]
        self.assertEqual(g["rels"], sorted(["DupArtist/Glow.flac", "DupArtist/Night Drive/03 - Glow.mp3", down_rel]))
        # Lossless wins over the better-tagged MP3; it belongs in the album folder the MP3 is in.
        self.assertIn(g["keep"], (loose_rel, down_rel))
        self.assertEqual((g["move_to"], g["move_as"]), ("DupArtist/Night Drive", "03 - Glow.flac"))
        self.assertTrue(loose.exists())                                  # nothing happens until asked
        r = a.post("/api/admin/dups/resolve", json={"id": g["id"]}).get_json()
        self.assertEqual(r["removed"], 2)
        st = a.get("/api/admin/dups/status").get_json()
        final = st["groups"][0]["final"]
        self.assertTrue(final.startswith("DupArtist/Night Drive/"))
        fp = MUSIC / final
        self.assertTrue(fp.is_file() and fp.suffix == ".flac")
        self.assertFalse(mp3.exists())
        t = server.read_track_tags(fp)
        self.assertEqual((t["album"], t["tracknumber"], t["isrc"], t["date"]), ("Night Drive", "3", "USXX12100003", "2021"))   # from the MP3
        self.assertTrue(fp.with_suffix(".lrc").is_file())                # its lyrics too
        self.assertIn(final, server.library_cache_data)
        for gone in g["rels"]:
            if gone != final: self.assertNotIn(gone, server.library_cache_data)
        liked = self.c.get("/api/user/sync", headers=ha).get_json()["liked_songs"]
        self.assertEqual(liked, [final, self.rel("Opening")])
        with server._db_lock:
            self.assertEqual(server.db().execute("SELECT COUNT(*) FROM plays WHERE rel = ?", (final,)).fetchone()[0], 1)
        # The others are deleted for good: no copy is kept anywhere, but what went is noted.
        q = [i for i in server._load_json_file(server.REMOVED_LOG, []) if i.get("kind") == "duplicate" and i.get("kept") == g["keep"]]
        self.assertEqual(sorted(i["rel_path"] for i in q), sorted(r for r in g["rels"] if r != g["keep"]))
        self.assertEqual([f for f in server.QUARANTINE_DIR.rglob("*") if f.is_file()] if server.QUARANTINE_DIR.exists() else [], [])
        self.assertEqual(a.post("/api/admin/audit/restore", json={"id": q[0]["id"]}).status_code, 410)

    def test_a_single_joins_its_album(self):
        # Better tags on the single, but the song belongs on the album: it keeps its audio and tags, takes the album's place.
        self.audio("DupArtist/FLY/FLY.flac", 31, title="FLY", artist="DupArtist", album="FLY", date="2022", genre="Hip-Hop", ISRC="QZXX12200001")
        self.audio("DupArtist/Only If/05 - FLY.flac", 31, title="FLY", artist="DupArtist", album="Only If", track="5")
        for n, seed in ((1, 41), (2, 42)): self.audio(f"DupArtist/Only If/0{n} - Song {n}.flac", seed, title=f"Song {n}", artist="DupArtist", album="Only If", track=str(n))
        a = self.admin()
        g = self.run_finder(a)["groups"][0]
        self.assertEqual((g["keep"], g["move_to"], g["move_as"]), ("DupArtist/FLY/FLY.flac", "DupArtist/Only If", "05 - FLY.flac"))
        a.post("/api/admin/dups/resolve", json={"id": g["id"]})
        t = server.read_track_tags(MUSIC / "DupArtist/Only If/05 - FLY.flac")
        self.assertEqual((t["album"], t["tracknumber"], t["genre"], t["isrc"]), ("Only If", "5", "Hip-Hop", "QZXX12200001"))
        self.assertFalse((MUSIC / "DupArtist/FLY").exists())               # the single's folder was left empty, so it went too

    def cover(self, color):
        out = TMP / f"cover-{color}.png"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"color={color}:s=16x16", "-frames:v", "1", str(out)], check=True)
        return out.read_bytes()

    def album(self, folder="DupArtist/Only If", name="Only If", n=2, cover=None):
        """A few songs of an album in its folder, with the album's artist, date and (on the first) cover."""
        for i in range(1, n + 1):
            p = self.audio(f"{folder}/Song {i}.flac", 40 + i, title=f"Song {i}", artist="DupArtist", album=name, album_artist="DupArtist",
                           date="2023", track=str(i))
            if cover and i == 1:
                server.write_track_tags(p, {}, cover=cover)
                server.refresh_library_entry(f"{folder}/Song {i}.flac")

    def deezer(self, tracks):
        """server.http_json answering Deezer searches from {(album, title): track number}."""
        albums = sorted({a for a, _ in tracks})
        def fake(url, **k):
            if "api.deezer.com/search/album" in url:
                return {"data": [{"id": 700 + i, "title": a, "artist": {"name": "DupArtist"}} for i, a in enumerate(albums)]}
            m = re.search(r"api.deezer.com/album/(\d+)/tracks", url)
            if m: return {"data": [{"id": 900 + n, "title": t, "track_position": n, "disk_number": 1}
                                   for (a, t), n in tracks.items() if a == albums[int(m.group(1)) - 700]]}
            return {}
        orig, server.http_json = server.http_json, fake
        self.addCleanup(setattr, server, "http_json", orig)

    def test_album_copy_tagged_as_the_single(self):
        # The album's copy carries the single's tags, and the single's copy has more of them: the song still goes to the
        # album (what the rest of that folder is tagged with), and takes the album's name, artist, date, cover and number.
        red = self.cover("red")
        self.album(cover=red)
        self.audio("DupArtist/LATELY/LATELY.flac", 51, title="LATELY", artist="DupArtist", album="LATELY - Single", track="1",
                   date="2022", genre="Hip-Hop")
        self.audio("DupArtist/Only If/LATELY.flac", 51, title="LATELY", artist="DupArtist", album="LATELY - Single", track="1")
        self.deezer({("Only If", "LATELY"): 6})
        a = self.admin()
        g = self.run_finder(a)["groups"][0]
        self.assertEqual((g["keep"], g["move_to"], g["move_as"], g["joins"]), ("DupArtist/LATELY/LATELY.flac", "DupArtist/Only If", "LATELY.flac", "Only If"))
        a.post("/api/admin/dups/resolve", json={"id": g["id"]})
        fp = MUSIC / "DupArtist/Only If/LATELY.flac"
        t = server.read_track_tags(fp)
        self.assertEqual((t["album"], t["albumartist"], t["date"], t["tracknumber"], t["genre"]), ("Only If", "DupArtist", "2023", "6", "Hip-Hop"))
        self.assertEqual(server._cover_data(fp), red)
        self.assertFalse((MUSIC / "DupArtist/LATELY").exists())
        # Without Deezer, the album copy's own number counts when no other song of the album has it.
        self.audio("DupArtist/SLIDE/SLIDE.flac", 52, title="SLIDE", artist="DupArtist", album="SLIDE - Single", track="1", genre="Rap")
        self.audio("DupArtist/Only If/SLIDE.flac", 52, title="SLIDE", artist="DupArtist", album="SLIDE - Single", track="10")
        self.deezer({})
        g = next(x for x in self.run_finder(a)["groups"] if "SLIDE" in x["keep"])
        a.post("/api/admin/dups/resolve", json={"id": g["id"]})
        self.assertEqual(server.read_track_tags(MUSIC / "DupArtist/Only If/SLIDE.flac")["tracknumber"], "10")

    def test_another_albums_song_stays_on_its_album(self):
        # Both copies say they're on the instrumental album; the one in the other album's folder doesn't pull it over.
        self.album("DupArtist/Burn", "Burn")
        self.audio("DupArtist/Burn/Coil.flac", 53, title="Coil", artist="DupArtist", album="Burn (Instrumental)", track="5")
        self.audio("DupArtist/Burn (Instrumental)/Coil.flac", 53, title="Coil", artist="DupArtist", album="Burn (Instrumental)", track="5", genre="Rock")
        self.audio("DupArtist/Burn (Instrumental)/Ash.flac", 54, title="Ash", artist="DupArtist", album="Burn (Instrumental)", track="1")
        a = self.admin()
        g = self.run_finder(a)["groups"][0]
        self.assertEqual((g["keep"], g["move_to"], g["joins"]), ("DupArtist/Burn (Instrumental)/Coil.flac", None, None))

    def test_the_same_all_along_but_not_throughout(self):
        # Mostly the same audio, but a stretch differs (like an instrumental where the vocals come in): not duplicates.
        self.audio("DupArtist/A/Verse.flac", 61, secs=30, title="Verse", artist="DupArtist")
        self.audio("DupArtist/B/Verse.flac", 61, secs=30, swap=(12, 3, 62), title="Verse", artist="DupArtist")
        fa, fb = (server.audio_fingerprint(MUSIC / f"DupArtist/{x}/Verse.flac") for x in "AB")
        ber, worst = server._fp_match(fa, fb)
        self.assertLessEqual(ber, server.DUP_BER)
        self.assertGreater(worst, server.DUP_WORST)
        self.assertEqual(self.run_finder(self.admin())["groups"], [])

    def test_removing_a_set_twice_at_once(self):
        self.audio("DupArtist/One/Twice.flac", 71, title="Twice", artist="DupArtist", genre="Pop")
        self.audio("DupArtist/Two/Twice.flac", 71, title="Twice", artist="DupArtist")
        a = self.admin()
        g = self.run_finder(a)["groups"][0]
        before = len(server._load_json_file(server.REMOVED_LOG, []))
        errors = []
        def go():
            try: server.resolve_duplicates(g)
            except ValueError as ex: errors.append(str(ex))
        threads = [threading.Thread(target=go) for _ in range(3)]
        for t in threads: t.start()
        for t in threads: t.join()
        self.assertEqual(len(server._load_json_file(server.REMOVED_LOG, [])) - before, 1)
        self.assertEqual(len(errors), 2)
        self.assertEqual(a.post("/api/admin/dups/resolve", json={"id": g["id"]}).status_code, 400)   # nothing left to remove
        g2 = self.run_finder(a)["groups"]
        self.assertEqual(g2, [])

    def old_quarantine(self, rel, kept):
        """What Axdio before 2.11 left behind for a removed duplicate: a copy in config/quarantine and an index entry."""
        qid = f"old-{len(list(server.QUARANTINE_DIR.glob('old-*'))) if server.QUARANTINE_DIR.exists() else 0}"
        dst = server.QUARANTINE_DIR / qid / Path(rel).name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(MUSIC / rel, dst)
        idx = server._load_json_file(server.QUARANTINE_INDEX, [])
        idx.insert(0, {"kind": "duplicate", "kept": kept, "id": qid, "rel_path": rel, "file": str(dst), "reason": f"Duplicate of {kept}", "at": time.time()})
        server._save_json_file(server.QUARANTINE_INDEX, idx)

    def test_what_2_10_0_misplaced_is_put_right(self):
        # 2.10.0 removed the album's copy (tagged as the single) and kept the single's; the first scan after updating moves
        # the song into the album. A set whose copies are on another album is left alone.
        self.album()
        self.audio("DupArtist/WHO/WHO.flac", 81, title="WHO", artist="DupArtist", album="WHO - Single", track="1")
        gone = self.audio("DupArtist/Only If/WHO.flac", 81, title="WHO", artist="DupArtist", album="WHO - Single", track="10")
        for _ in range(3):                                                   # the same copy removed three times over
            self.old_quarantine("DupArtist/Only If/WHO.flac", "DupArtist/WHO/WHO.flac")
        self.album("DupArtist/Burn", "Burn")
        self.audio("DupArtist/Burn (Instrumental)/Coil.flac", 53, title="Coil", artist="DupArtist", album="Burn (Instrumental)", track="5")
        self.audio("DupArtist/Burn/Coil.flac", 53, title="Coil", artist="DupArtist", album="Burn (Instrumental)", track="5")
        self.old_quarantine("DupArtist/Burn/Coil.flac", "DupArtist/Burn (Instrumental)/Coil.flac")
        for rel in ("DupArtist/Only If/WHO.flac", "DupArtist/Burn/Coil.flac"): (MUSIC / rel).unlink()
        server.forget_library_paths(["DupArtist/Only If/WHO.flac", "DupArtist/Burn/Coil.flac"])
        self.deezer({})
        server.DUP_REPAIR_MARK.unlink(missing_ok=True)
        self.assertEqual(server.repair_duplicate_homes(), ["DupArtist/Only If/WHO.flac"])
        t = server.read_track_tags(gone)
        self.assertEqual((t["album"], t["tracknumber"], t["date"]), ("Only If", "10", "2023"))
        self.assertIn("DupArtist/Only If/WHO.flac", server.library_cache_data)
        self.assertFalse((MUSIC / "DupArtist/WHO").exists())
        self.assertTrue((MUSIC / "DupArtist/Burn (Instrumental)/Coil.flac").is_file())
        self.assertTrue(server.DUP_REPAIR_MARK.exists())
        self.assertEqual(server.repair_duplicate_homes(), [])                # nothing left to do
        # The copies kept before 2.11 are listed with their size, and go for good when an admin says so.
        a = self.admin()
        d = a.get("/api/admin/audit/quarantine").get_json()
        self.assertEqual(d["old"]["files"], 4)
        self.assertGreater(d["old"]["bytes"], 0)
        r = a.post("/api/admin/audit/purge", json={}).get_json()
        self.assertEqual(r["removed"], 4)
        self.assertFalse(server.QUARANTINE_DIR.exists())
        d = a.get("/api/admin/audit/quarantine").get_json()
        self.assertEqual(d["old"], {"files": 0, "bytes": 0})
        self.assertIn("DupArtist/Burn/Coil.flac", [i["rel_path"] for i in d["items"]])      # still on record
        self.assertNotIn("file", d["items"][0])

    def test_not_duplicates_is_remembered(self):
        self.audio("DupArtist/One/Echo.flac", 21, title="Echo", artist="DupArtist")
        self.audio("DupArtist/Two/Echo.flac", 21, title="Echo", artist="DupArtist")
        a = self.admin()
        st = self.run_finder(a)
        self.assertEqual(len(st["groups"]), 1)
        self.assertEqual(a.post("/api/admin/dups/ignore", json={"id": st["groups"][0]["id"]}).status_code, 200)
        self.assertEqual(self.run_finder(a)["groups"], [])
        server._save_json_file(server.DUP_IGNORE, [])
        # And with automatic removal on, they're resolved as they're found.
        st = self.run_finder(a, auto=True)
        self.assertEqual((len(st["groups"]), st["groups"][0]["state"], st["removed"]), (1, "resolved", 1))



class TestStorage(Social):
    """Axdio's own disk never fills up: no copies are kept, stray working files go, and jobs stop when space runs out."""
    def test_jobs_stop_and_wait_while_the_disk_is_nearly_full(self):
        a = self.admin()
        orig, notes = server.storage_free, []
        orig_discord = server.send_discord_notification
        server.send_discord_notification = lambda *x, **k: notes.append(x)
        self.addCleanup(setattr, server, "send_discord_notification", orig_discord)
        self.addCleanup(setattr, server, "storage_free", orig)
        stopped = []
        server.PLUGIN_HOOKS.setdefault("stop", []).append(("test", lambda: stopped.append(1)))
        self.addCleanup(lambda: server.PLUGIN_HOOKS["stop"].pop())
        try:
            server.storage_free = lambda: (600 << 20, 100 << 30)
            server.storage_check()
            self.assertTrue(server.STORAGE["low"])
            self.assertTrue(server.dup_stop.is_set() and server.audit_stop.is_set() and server.tagfix_stop.is_set() and server.scrape_stop.is_set())
            self.assertEqual((stopped, len(notes)), ([1], 1))
            for url in ("/api/admin/dups/start", "/api/admin/audit/start", "/api/admin/tagfix/start", "/api/admin/scrape_art"):
                self.assertEqual(a.post(url, json={}).status_code, 507, url)
            ov = a.get("/api/admin/v2/overview").get_json()["storage"]
            self.assertTrue(ov["low"])
            server.storage_free = lambda: (1200 << 20, 100 << 30)     # not enough room yet to call it fine
            server.storage_check()
            self.assertTrue(server.STORAGE["low"])
            server.storage_free = lambda: (5 << 30, 100 << 30)
            server.storage_check()
            self.assertFalse(server.STORAGE["low"])
            self.assertNotEqual(a.post("/api/admin/dups/start", json={"paths": ["Test Artist"]}).status_code, 507)
            for _ in range(100):
                if a.get("/api/admin/dups/status").get_json()["status"] != "running": break
                time.sleep(0.1)
        finally:
            server.STORAGE["low"] = False

    def test_left_over_working_files_are_cleared(self):
        server.WORK_DIR.mkdir(parents=True, exist_ok=True)
        old, new = server.WORK_DIR / "old.m4a", server.WORK_DIR / "new.m4a"
        old.write_bytes(b"x" * 10); new.write_bytes(b"x" * 10)
        os.utime(old, (time.time() - 3 * 3600,) * 2)
        self.assertEqual(server.clean_work_dir(), 1)
        self.assertFalse(old.exists())
        self.assertTrue(new.exists())
        new.unlink()

    def test_a_retagged_song_keeps_no_copy(self):
        # The audit rewrites wrong tags without copying the song; what they were is kept with the audit entry.
        rel = self.rel("Something Else")
        p = MUSIC / rel
        orig = server.reference_metadata
        server.reference_metadata = lambda ref: {"title": "Right Title", "artists": ["Right Artist"], "album": "Right Album"}
        self.addCleanup(setattr, server, "reference_metadata", orig)
        before = server.read_track_tags(p)
        try:
            self.assertTrue(server._retag_from_reference(rel, p, {"status": "tags_wrong", "ref": {"source": "deezer", "id": 1}}))
            with server.audit_lock: server.refile_pending.pop(rel, None)     # no audit may move it into "Right Artist" meanwhile
            fix = server.audit_db[rel]["fix"]
            self.assertEqual((fix["kind"], fix["before"]["title"], fix["before"]["album"]), ("retagged", before["title"], before["album"]))
            self.assertFalse(server.QUARANTINE_DIR.exists() and any(p.name == f.name for f in server.QUARANTINE_DIR.rglob("*")))
        finally:
            server.write_track_tags(p, {"title": before["title"], "artists": before["artists"], "album": before["album"]})
            server.refresh_library_entry(rel)


class TestAuditRuns(Base):
    """An audit says why it stopped, and goes on where it left off after the disk ran low or the server restarted."""
    def setUp(self):
        super().setUp()
        self.seen, self.bad = [], None
        orig = server.audit_track
        def check(rel, recheck=False):                                       # a quick stand-in for fingerprinting a song
            time.sleep(0.15)
            self.seen.append(rel)
            if rel == self.bad: return ["not what the audit expects"], False
            with server.audit_lock: server.audit_db[rel] = dict(server.audit_db.get(rel) or {}, status="ok", checked_at=time.time())
            return {"status": "ok"}, False
        server.audit_track = check
        self.addCleanup(setattr, server, "audit_track", orig)
        self.addCleanup(server.AUDIT_RUN_FILE.unlink, missing_ok=True)
        self.addCleanup(server.STORAGE.update, low=False)
        self.assertTrue(self.until("idle", "stopped", "completed", "error"))

    def until(self, *states, secs=30):
        for _ in range(secs * 20):
            if server.audit_state["status"] in states and not (server.audit_state["status"] == "running" and "running" not in states): return True
            time.sleep(0.05)
        return False

    def test_low_disk_space_stops_it_with_a_reason_and_it_goes_on_later(self):
        a = self.admin()
        self.assertEqual(a.post("/api/admin/audit/start", json={"workers": 1}).status_code, 200)
        orig = server.storage_free
        self.addCleanup(setattr, server, "storage_free", orig)
        server.storage_free = lambda: (0.5e9, 100e9)
        server.storage_check()
        self.assertTrue(self.until("stopped"))
        st = a.get("/api/admin/audit/status").get_json()
        self.assertEqual(st["stop_reason"], "space")
        self.assertTrue(any("[STOPPED] Only 0.5 GB is left" in l for l in st["logs"]), st["logs"])
        self.assertTrue(server.AUDIT_RUN_FILE.exists())                     # it isn't finished
        server.storage_free = lambda: (50e9, 100e9)
        server.storage_check()                                              # room again: it goes on by itself
        self.assertTrue(self.until("completed"))
        self.assertTrue(any("[RESUME]" in l for l in server.audit_state["logs"]))
        self.assertFalse(server.AUDIT_RUN_FILE.exists())

    def test_stopping_it_by_hand_says_so_and_it_stays_stopped(self):
        a = self.admin()
        a.post("/api/admin/audit/start", json={"workers": 1})
        self.assertTrue(server.AUDIT_RUN_FILE.exists())
        a.post("/api/admin/audit/stop", json={})
        self.assertTrue(self.until("stopped"))
        st = a.get("/api/admin/audit/status").get_json()
        self.assertEqual(st["stop_reason"], "admin")
        self.assertTrue(any("stopped the audit" in l for l in st["logs"]))
        self.assertFalse(server.AUDIT_RUN_FILE.exists())
        self.assertFalse(server.resume_audit("the server restarted while it was running"))

    def test_after_a_restart_it_goes_on_where_it_left_off(self):
        rels = sorted(server.library_cache_data)
        since = time.time()
        with server.audit_lock:                                             # checked by this run before the restart
            for r in rels[:2]: server.audit_db[r] = dict(server.audit_db.get(r) or {}, status="ok", checked_at=since + 1)
        server._save_json_file(server.AUDIT_RUN_FILE, {"scope": "", "recheck": True, "auto_fix": False, "workers": 2, "paths": [], "artists": [], "since": since})
        self.assertTrue(server.resume_audit("the server restarted while it was running"))
        self.assertTrue(self.until("completed"))
        self.assertEqual(sorted(self.seen), rels[2:])
        self.assertFalse(server.AUDIT_RUN_FILE.exists())
        self.assertFalse(server.resume_audit("again"))                       # nothing left to go on with

    def test_one_songs_trouble_doesnt_end_it(self):
        a = self.admin()
        rels = sorted(server.library_cache_data)
        self.bad = rels[0]
        a.post("/api/admin/audit/start", json={"workers": 1})
        self.assertTrue(self.until("completed"))
        self.assertEqual(sorted(self.seen), rels)                           # every song was checked
        self.assertTrue(any("[ERR]" in l and rels[0] in l for l in server.audit_state["logs"]))   # (lines start with the time)


class TestFilingByTags(Social):
    """A song a fixer gives another artist or album goes into that artist's and album's folder; albums move whole."""
    def song(self, rel, title, artist, album, **tags):
        p = MUSIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=520:duration=2", str(p)], check=True)
        server.write_track_tags(p, dict({"title": title, "artists": [artist], "album": album}, **tags))
        server.refresh_library_entry(rel)
        return rel

    def catalog(self, artist, album="GNX"):
        """The audit's catalog lookups, answered: every song is `artist`'s, on `album`."""
        orig = {n: getattr(server, n) for n in ("reference_metadata", "fetch_bytes")}
        server.reference_metadata = lambda ref: {"title": ref["title"], "artists": [artist], "album": album, "albumartist": artist}
        server.fetch_bytes = lambda url, **k: None
        self.addCleanup(lambda: [setattr(server, n, f) for n, f in orig.items()])

    def retag(self, rel):
        self.assertTrue(server._retag_from_reference(rel, MUSIC / rel, {"status": "tags_wrong", "ref": {"source": "deezer", "id": 1, "title": Path(rel).stem}}))

    def tearDown(self):
        for d in ("Filer SZA", "Filer Kendrick", "Filer B", "Filer C", "Filer D", "Filer C & Filer D", "Road Trip", "Mixes", "filer kendrick", "Filer F", "Filer G", "Filer H"):
            shutil.rmtree(MUSIC / d, ignore_errors=True)
        server.REFILED_LOG.unlink(missing_ok=True)
        server.refile_pending.clear()
        server.scan_library()

    def test_a_retagged_album_moves_whole(self):
        h = self.user("filer")
        titles = ["luther", "gloria", "squabble up", "tv off", "wacced out murals"]
        rels = [self.song(f"Filer SZA/GNX/{t}.flac", t, "Filer SZA", "GNX") for t in titles]
        (MUSIC / "Filer SZA/GNX/cover.jpg").write_bytes(b"jpeg")
        (MUSIC / "Filer SZA/GNX/luther.lrc").write_text("[00:01.00] words")
        self.c.post("/api/user/sync", json={"liked_songs": [rels[0]], "playlists": {"Mix": [rels[1], rels[4]]}}, headers=h)
        self.catalog("Filer Kendrick")
        for rel in rels[:4]: self.retag(rel)                              # "wacced out murals" couldn't be verified
        self.assertTrue((MUSIC / rels[0]).is_file())                      # nothing moves while repairs are still going
        server._refile_audit_fixes()
        new = {t: f"Filer Kendrick/GNX/{t}.flac" for t in titles}
        for t in titles: self.assertTrue((MUSIC / new[t]).is_file(), t)
        self.assertFalse((MUSIC / "Filer SZA").exists())                  # the old folders go, the cover and lyrics came along
        self.assertTrue((MUSIC / "Filer Kendrick/GNX/cover.jpg").is_file())
        self.assertTrue((MUSIC / "Filer Kendrick/GNX/luther.lrc").is_file())
        mate = server.read_track_tags(MUSIC / new["wacced out murals"])   # it went with its album, as the album's artist's
        self.assertEqual((mate["albumartist"], mate["artists"]), ("Filer Kendrick", ["Filer SZA"]))
        sync = self.c.get("/api/user/sync", headers=h).get_json()
        self.assertEqual(sync["liked_songs"], [new["luther"]])
        self.assertEqual(sync["playlists"]["Mix"], [new["gloria"], new["wacced out murals"]])
        self.assertEqual(server.audit_db[new["luther"]]["status"], "fixed")
        self.assertIn(new["luther"], server.library_cache_data)
        self.assertNotIn(rels[0], server.library_cache_data)
        log = json.loads(server.REFILED_LOG.read_text())
        self.assertEqual(sorted((i["why"], i["to"]) for i in log), sorted([("tags", new[t]) for t in titles[:4]] + [("album", new["wacced out murals"])]))

    def test_one_at_a_time_then_the_rest_follow(self):
        rels = [self.song(f"Filer B/Album/{t}.flac", t, "Filer B", "Album") for t in ("one", "two", "three", "four")]
        self.catalog("Filer Kendrick", "Album")
        for n, rel in enumerate(rels[:3]):
            self.retag(rel)
            server._refile_audit_fixes()
            left = sorted(p.name for p in (MUSIC / "Filer B/Album").glob("*.flac")) if (MUSIC / "Filer B/Album").exists() else []
            # 1 of 4 and 2 of 4 aren't most of the album, so it stays together; with the third, all of it goes.
            self.assertEqual(len(left), [4, 4, 0][n])
        self.assertTrue((MUSIC / "Filer Kendrick/Album/four.flac").is_file())

    def test_an_album_stays_together_until_most_of_it_moves(self):
        rels = [self.song(f"Filer C/Nine/{n}.flac", str(n), "Filer C", "Nine") for n in range(9)]
        self.catalog("Filer D", "Nine")
        for rel in rels[:3]: self.retag(rel)
        server._refile_audit_fixes()
        self.assertEqual(len(list((MUSIC / "Filer C/Nine").glob("*.flac"))), 9)
        self.assertTrue(any("[KEPT] 3 songs of Nine stay in Filer C/Nine" in l for l in server.audit_state["logs"]))

    def test_a_stray_joins_its_album_where_it_is(self):
        self.song("Filer D/Streets/a.flac", "a", "Filer D", "Streets")
        self.song("Filer D/Streets/b.flac", "b", "Filer D", "Streets")
        rel = self.song("Filer C & Filer D/Streets/c.flac", "c", "Filer C & Filer D", "Streets")
        self.catalog("Filer D", "Streets?")
        self.retag(rel)
        server._refile_audit_fixes()
        self.assertTrue((MUSIC / "Filer D/Streets/c.flac").is_file())       # the album's own folder, however it's spelled
        self.assertFalse((MUSIC / "Filer C & Filer D").exists())

    def test_a_new_folder_is_spelled_like_the_old_one(self):
        rel = self.song("Filer C/S\u29f8S17/miku.flac", "miku", "Filer C", "S/S17")
        self.catalog("Filer D", "S/S17")
        self.retag(rel)
        server._refile_audit_fixes()
        self.assertTrue((MUSIC / "Filer D/S\u29f8S17/miku.flac").is_file())

    def test_a_song_from_another_album_moves_alone(self):
        rels = [self.song(f"Filer C/Ctrl/{t}.flac", t, "Filer C", "Ctrl") for t in ("a", "b", "c")]
        self.catalog("Filer D", "DAMN.")
        self.retag(rels[0])
        server._refile_audit_fixes()
        self.assertTrue((MUSIC / "Filer D/DAMN/a.flac").is_file())
        self.assertEqual(sorted(p.name for p in (MUSIC / "Filer C/Ctrl").iterdir()), ["b.flac", "c.flac"])

    def test_folders_arranged_by_hand_stay(self):
        a = self.song("Road Trip/x.flac", "x", "Filer SZA", "GNX")
        b = self.song("Mixes/Summer/y.flac", "y", "Filer SZA", "GNX")
        self.catalog("Filer Kendrick")
        self.retag(a); self.retag(b)
        server._refile_audit_fixes()
        self.assertTrue((MUSIC / a).is_file() and (MUSIC / b).is_file())
        self.assertFalse((MUSIC / "Filer Kendrick").exists())

    def test_folders_already_there_and_names_taken(self):
        (MUSIC / "filer kendrick/gnx").mkdir(parents=True)                  # spelled another way
        self.song("filer kendrick/gnx/luther.flac", "luther", "Filer Kendrick", "GNX")
        rels = [self.song(f"Filer SZA/GNX/{t}.flac", t, "Filer SZA", "GNX") for t in ("luther", "gloria")]
        self.catalog("Filer Kendrick")
        for rel in rels: self.retag(rel)
        server._refile_audit_fixes()
        self.assertTrue((MUSIC / "filer kendrick/gnx/gloria.flac").is_file())
        self.assertFalse((MUSIC / "Filer Kendrick").exists())                 # no second folder for the same artist
        self.assertTrue((MUSIC / rels[0]).is_file())                      # a luther.flac is there already: this one stays
        self.assertTrue(any("already there" in l for l in server.audit_state["logs"]))

    def test_titles_and_tags_moves_songs_and_undo_puts_them_back(self):
        a = self.admin()
        rels = [self.song(f"Filer F/GNX/{t}.flac", t, "Filer F", "GNX", date="2019") for t in ("hey now", "reincarnated", "tv off")]
        orig = {n: getattr(server, n) for n in ("verify_file", "reference_metadata", "fetch_bytes", "_identify_audio")}
        def verify(path, label, duration, refs=None, second_opinion=True, fps=None):
            if label["title"] == "tv off": return {"status": "unverified", "reason": "No preview"}   # it moves with its album anyway
            return {"status": "tags_wrong", "ber": 0.04, "reason": "Audio is another song", "ref": {"source": "deezer", "id": 7, "title": label["title"], "artist": "Filer G", "strong": True, "via": "search"}}
        server.verify_file = verify
        server._identify_audio = lambda *a, **k: None
        server.reference_metadata = lambda ref: {"title": ref["title"], "artists": ["Filer G"], "album": "GNX", "albumartist": "Filer G", "date": "2024-11-22"}
        server.fetch_bytes = lambda url, **k: None
        self.addCleanup(lambda: [setattr(server, n, f) for n, f in orig.items()])
        self.assertEqual(a.post("/api/admin/tagfix/start", json={"paths": ["Filer F"]}).status_code, 200)
        for _ in range(300):
            if a.get("/api/admin/tagfix/status").get_json()["status"] != "running": break
            time.sleep(0.1)
        for t in ("hey now", "reincarnated", "tv off"): self.assertTrue((MUSIC / f"Filer G/GNX/{t}.flac").is_file(), t)
        t = server.read_track_tags(MUSIC / "Filer G/GNX/hey now.flac")
        self.assertEqual((t["artists"], t["albumartist"], t["date"]), (["Filer G"], "Filer G", "2024-11-22"))   # the audio is another song: its album details too
        st = a.get("/api/admin/tagfix/status").get_json()
        self.assertEqual({r["rel"]: r["result"] for r in st["results"]}, {"Filer G/GNX/hey now.flac": "fixed", "Filer G/GNX/reincarnated.flac": "fixed", "Filer G/GNX/tv off.flac": "moved"})
        self.assertIn("moved to Filer G/GNX", next(r for r in st["results"] if r["result"] == "fixed")["how"])
        self.assertEqual(a.post("/api/admin/tagfix/undo", json={"all": True}).get_json()["undone"], 3)
        for rel in rels: self.assertTrue((MUSIC / rel).is_file(), rel)
        self.assertFalse((MUSIC / "Filer G").exists())
        self.assertEqual(server.read_track_tags(MUSIC / rels[0])["artists"], ["Filer F"])
        self.assertEqual(server.read_track_tags(MUSIC / rels[2])["albumartist"], "")

    def test_songs_fixed_before_are_filed_once(self):
        for t in ("luther", "squabble up"):                                # re-tagged by an earlier audit, left in the old folder
            rel = self.song(f"Filer H/GNX/{t}.flac", t, "Filer Kendrick", "GNX", albumartist="Filer Kendrick")
            with server.audit_lock: server.audit_db[rel] = {"status": "fixed", "fix": {"kind": "retagged", "before": {"artists": ["Filer H"], "album": "GNX"}}}
        self.song("Filer H/GNX/gloria.flac", "gloria", "Filer H", "GNX")
        moved = server.repair_refiling()                                   # (the mark stays, so the scanner thread can't run it at the same time)
        self.assertEqual(sorted(m["to"] for m in moved), [f"Filer Kendrick/GNX/{t}.flac" for t in ("gloria", "luther", "squabble up")])
        self.assertFalse((MUSIC / "Filer H").exists())
        self.assertTrue(server.REFILE_REPAIR_MARK.exists())
        self.assertEqual(server.repair_refiling(), [])                    # nothing left to do


class TestServiceWorker(Base):
    def test_service_worker(self):
        r = self.c.get("/sw.js")
        self.assertEqual((r.status_code, r.mimetype, r.headers["Service-Worker-Allowed"]), (200, "application/javascript", "/"))
        self.assertIn("no-cache", r.headers["Cache-Control"])
        self.assertIn(b"axdio-shell", r.data)
        r.close()
        self.settings(require_login=True)
        try:
            r = self.c.get("/sw.js")                                         # a private server: still there for its sign-in page
            self.assertEqual(r.status_code, 200)
            r.close()
        finally:
            self.settings(require_login=False)


class TestCoverThumbs(Base):
    """Small copies of covers for rows and cards: made in the background, and sent once they're ready."""
    def test_small_covers(self):
        rel = self.rel("Opening")
        big = TMP / "big-cover.jpg"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=900x900", "-frames:v", "1", "-q:v", "2", str(big)], check=True)
        cover = server.COVERS_CACHE_DIR / f"{hashlib.md5(rel.encode()).hexdigest()}.jpg"
        cover.parent.mkdir(parents=True, exist_ok=True)          # (an earlier test may have moved the config folder)
        before = cover.read_bytes() if cover.exists() else None
        cover.write_bytes(big.read_bytes())
        try:
            q = "/api/cover?path=" + urllib.parse.quote(rel)
            full = self.c.get(q)
            self.assertEqual(full.data, big.read_bytes()); full.close()
            r = self.c.get(q + "&s=90")                                        # not made yet: the full cover, kept briefly
            self.assertEqual(r.data, big.read_bytes()); self.assertIn("max-age=60", r.headers["Cache-Control"])
            r.close()
            for _ in range(100):
                if server._thumb_path(cover, 96).exists(): break
                time.sleep(0.1)
            r = self.c.get(q + "&s=90")
            self.assertLess(len(r.data), len(big.read_bytes()) / 4)          # a small copy (96 pixels)
            self.assertIn("max-age=2592000", r.headers["Cache-Control"])
            r.close()
            r = self.c.get(q + "&s=5000"); self.assertEqual(r.data, big.read_bytes()); r.close()   # bigger than the copies: the full cover
        finally:
            if before is None: cover.unlink(missing_ok=True)
            else: cover.write_bytes(before)


class TestLibrarySources(Base):
    """A plugin's library source: off until an admin turns it on, there only while its plugin is loaded and says it's
    ready, and its songs play (and show their artwork) from it, without going into listening history."""
    def setUp(self):
        super().setUp()
        self.ready, self.calls = [True], []
        api = server.PluginAPI("srcplug", {"name": "Source Plugin"})
        song = {"id": "abcdefghijk", "title": "Far Song", "artists": ["Far Artist"], "artist_id": "UCfar", "album": "Far Album", "album_id": "MPREfar",
                "duration": 200, "cover": "https://example.com/c.jpg", "playlist": "kept as given"}
        def search(q):
            self.calls.append(("search", q))
            return {"songs": [song, {"id": "../etc", "title": "bad"}, "nonsense"], "albums": [{"id": "MPREfar", "title": "Far Album", "artist": "Far Artist"}],
                    "artists": [{"id": "UCfar", "name": "Far Artist"}], "top": dict(song, kind="song")}
        def album(i):
            if i == "broken": raise RuntimeError("it fell over")
            return {"album": {"title": "Far Album", "artist": "Far Artist"}, "songs": [song]}
        def stream(i):
            self.calls.append(("stream", i))
            return server.Response(b"audio of " + i.encode(), mimetype="audio/mp4")
        def cover(i): return server.Response(b"art", mimetype="image/jpeg")
        def get(d):
            self.calls.append(("get", d["kind"], d["id"]))
            return {"message": "Getting it"}
        api.source("far", "Far Away", search=search, stream=stream, cover=cover, album=album,
                   artist=lambda i: {"artist": {"name": "Far Artist"}, "songs": [song], "albums": [], "singles": []},
                   get=get, warm=lambda i: self.calls.append(("warm", i)), ready=lambda: (True, "") if self.ready[0] else (False, "Not now."),
                   radio=lambda i: {"songs": [dict(song, id="lmnopqrstuv", title="Like It")]})

    def tearDown(self):
        server._plugin_unregister("srcplug")
        self.settings(library_source_far=False)

    def test_shared_links(self):
        """External songs, albums and artists can be shared: their links work once someone shares one, and play for
        whoever opens them, also people the source wouldn't play for in the player."""
        public = [None]
        song = {"id": "abcdefghijk", "title": "Far Song", "artists": ["Far Artist"], "artist_id": "UCfar", "album": "Far Album", "album_id": "MPREfar", "duration": 200}
        api = server.PluginAPI("srcplug", {"name": "Source Plugin"})
        api.source("far", "Far Away", search=lambda q: {}, stream=lambda i: server.Response(b"audio of " + i.encode(), mimetype="audio/mp4"),
                   album=lambda i: {"album": {"title": "Far Album", "artist": "Far Artist", "artist_id": "UCfar", "year": "2020"}, "songs": [song]},
                   artist=lambda i: {"artist": {"name": "Far Artist", "listeners": "1.2M monthly listeners"}, "songs": [song],
                                     "albums": [{"id": "MPREfar", "title": "Far Album", "year": "2020"}], "singles": []},
                   ready=lambda: (True, "") if self.ready[0] else (False, "Only admins."), song=lambda i: {"song": dict(song, id=i)},
                   radio=lambda i: {"songs": [dict(song, id="lmnopqrstuv", title="Like It", artists=["Near Artist"], artist_id="UCnear")]},
                   public=lambda: public[0] if public[0] is not None else (True, ""))
        self.settings(library_source_far=True)
        orig = server.fetch_bytes
        server.fetch_bytes = lambda url, **k: None
        try:
            tid = server.share_id("t", "@far/abcdefghijk")
            self.assertEqual(self.c.get(f"/track/{tid}").status_code, 404)                 # nobody shared it yet
            r = self.c.post("/api/sources/far/share", json={"kind": "song", "id": "abcdefghijk"})
            self.assertTrue(r.get_json()["url"].endswith(f"/track/{tid}"), r.get_json())
            self.assertEqual(self.c.post("/api/sources/far/share", json={"kind": "song", "id": "../x"}).status_code, 400)
            anon = server.app.test_client()
            html = anon.get(f"/track/{tid}").get_data(as_text=True)
            self.assertIn("Far Song", html)
            self.assertIn("Like It", html)                                                  # similar songs, from its radio
            m = re.search(r'/api/sources/far/shared/abcdefghijk\?s=(\w+)', html)
            self.assertTrue(m)
            self.assertEqual(anon.get(m.group(0)).data, b"audio of abcdefghijk")
            self.assertEqual(anon.get("/api/sources/far/shared/abcdefghijk?s=nope").status_code, 404)
            # The pages it links to work too: its album, its artist, the similar song's.
            for path, text in ((f"/album/{server.share_id('a', '@far-album:MPREfar')}", "Far Album"),
                               (f"/artist/{server.share_id('r', '@far-artist:UCfar')}", "1.2M"),
                               (f"/track/{server.share_id('t', '@far/lmnopqrstuv')}", "/api/sources/far/shared/lmnopqrstuv?s=")):
                r = anon.get(path)
                self.assertEqual(r.status_code, 200, path)
                self.assertIn(text, r.get_data(as_text=True))
            # Listeners who can't use the source in the player can still open it (public() says)...
            self.ready[0] = False
            self.assertEqual(anon.get(f"/track/{tid}").status_code, 200)
            self.assertEqual(self.c.post("/api/sources/far/share", json={"kind": "song", "id": "abcdefghijk"}).status_code, 403)
            # ...unless the source is off for everyone, or the admin turned sharing External music off.
            public[0] = (False, "Off.")
            self.assertEqual(anon.get(f"/track/{tid}").status_code, 404)
            public[0] = None
            self.settings(share_external=False)
            self.assertEqual(anon.get(f"/track/{tid}").status_code, 404)
            self.assertEqual(anon.get(m.group(0)).status_code, 403)
        finally:
            server.fetch_bytes = orig
            self.settings(share_external=True)

    def test_a_source(self):
        a = self.admin()
        # Its setting is under Library, on unless an admin turns it off.
        conf = a.get("/api/admin/v2/config").get_json()
        lib = next(s for s in conf["schema"] if s["id"] == "library")
        field = next(f for f in lib["fields"] if f["key"] == "library_source_far")
        self.assertTrue(field["default"] and server.SCHEMA_DEFAULTS["library_source_far"])
        self.assertEqual(a.post("/api/admin/v2/config", json={"values": {"library_source_far": False}}).status_code, 200)
        self.assertEqual(self.c.get("/api/sources").get_json(), {"sources": []})
        self.assertEqual(self.c.get("/api/sources/search?q=far").get_json(), {"sources": []})
        self.assertEqual(self.c.get("/api/stream_path?path=@far/abcdefghijk").status_code, 403)
        self.assertEqual(self.c.get("/api/cover?path=@far/abcdefghijk").mimetype, "image/svg+xml")
        self.assertEqual(self.calls, [])

        self.assertEqual(a.post("/api/admin/v2/config", json={"values": {"library_source_far": True}}).status_code, 200)
        self.assertEqual(self.c.get("/api/sources").get_json()["sources"], [{"id": "far", "name": "Far Away", "get": True, "album": True, "artist": True, "radio": True}])
        res = self.c.get("/api/sources/search?q=far").get_json()["sources"][0]
        self.assertEqual([s["id"] for s in res["songs"]], ["abcdefghijk"])            # bad ids and non-items are left out
        s = res["songs"][0]
        self.assertEqual((s["path"], s["src"], s["kind"], s["playlist"]), ("@far/abcdefghijk", "far", "song", "kept as given"))
        self.assertEqual((res["albums"][0]["key"], res["artists"][0]["key"]), ("@far-album:MPREfar", "@far-artist:UCfar"))
        self.assertEqual(res["top"]["path"], "@far/abcdefghijk")
        self.assertEqual(self.c.get("/api/sources/search?q=f").get_json(), {"sources": []})   # too short to ask
        self.c.get("/api/sources/search?q=far")
        self.assertEqual([c for c in self.calls if c[0] == "search"], [("search", "far")])     # the same search again: kept
        # Artwork comes through the server, and only from addresses the source gave.
        self.assertTrue(s["cover"].startswith("/api/sources/far/art?u=https%3A%2F%2Fexample.com%2Fc.jpg&s="))
        orig = server.fetch_bytes
        server.fetch_bytes = lambda url, **k: b"\xff\xd8\xff jpeg" if url == "https://example.com/c.jpg" else None
        try:
            r = self.c.get(s["cover"])
            self.assertEqual((r.status_code, r.mimetype, r.data), (200, "image/jpeg", b"\xff\xd8\xff jpeg"))
            self.assertEqual(self.c.get("/api/sources/far/art?u=https%3A%2F%2Fexample.com%2Fother.jpg").status_code, 404)
            # After a restart (what it saw is forgotten) the address it gave still works, and a made-up signature doesn't.
            with server._source_art_lock: server._source_art_urls.clear(); server._source_art.clear()
            self.assertEqual(self.c.get(s["cover"]).status_code, 200)
            self.assertEqual(self.c.get("/api/sources/far/art?u=https%3A%2F%2Fexample.com%2Fother.jpg&s=" + "0" * 24).status_code, 404)
        finally:
            server.fetch_bytes = orig

        # Pages, Get and warming.
        al = self.c.get("/api/sources/far/album/MPREfar").get_json()
        self.assertEqual((al["album"]["key"], al["album"]["id"], al["songs"][0]["path"], al["source"]["name"]), ("@far-album:MPREfar", "MPREfar", "@far/abcdefghijk", "Far Away"))
        ar = self.c.get("/api/sources/far/artist/UCfar").get_json()
        self.assertEqual((ar["artist"]["key"], ar["albums"], ar["singles"]), ("@far-artist:UCfar", [], []))
        self.assertEqual([s["path"] for s in self.c.get("/api/sources/far/radio/abcdefghijk").get_json()["songs"]], ["@far/lmnopqrstuv"])
        r = self.c.get("/api/sources/far/album/broken")
        self.assertEqual(r.status_code, 502)
        self.assertIn("it fell over", r.get_json()["error"])
        self.assertEqual(self.c.get("/api/sources/far/playlist/x").status_code, 404)
        self.assertEqual(self.c.get("/api/sources/nope/album/x").status_code, 404)
        self.assertEqual(self.c.post("/api/sources/far/get", json={"kind": "song", "id": "abcdefghijk"}).get_json(), {"message": "Getting it"})
        self.assertEqual(self.c.post("/api/sources/far/get", json={"kind": "song", "id": "a/b"}).status_code, 400)
        self.c.post("/api/sources/far/warm", json={"ids": ["a1", "a2", "a3", "a4", "../x"]})
        self.assertEqual([c for c in self.calls if c[0] == "warm"], [("warm", "a1"), ("warm", "a2"), ("warm", "a3")])
        self.c.post("/api/sources/far/preload", json={"id": "abcdefghijk"})                     # (no preload of its own: warm)
        self.assertEqual(self.calls[-1], ("warm", "abcdefghijk"))

        # Playing: the audio and artwork come from the source, and the play isn't history.
        r = self.c.get("/api/stream_path?path=@far/abcdefghijk")
        self.assertEqual((r.status_code, r.data), (200, b"audio of abcdefghijk"))
        self.assertEqual(self.c.get("/api/cover?path=@far/abcdefghijk").data, b"art")
        self.register("srclistener")
        t = self.token("srclistener")
        r = self.c.post("/api/user/record_play", json={"rel_path": "@far/abcdefghijk"}, headers={"X-Auth-Token": t})
        self.assertEqual(r.get_json()["skipped"], "not in the library yet")
        self.assertNotIn("@far/abcdefghijk", [h["rel_path"] for h in server.users_data["srclistener"].get("history", [])])

        # The plugin says it can't be used (the downloader is off, say): nothing of it is there.
        self.ready[0] = False
        self.assertEqual(self.c.get("/api/sources").get_json(), {"sources": []})
        r = self.c.get("/api/stream_path?path=@far/abcdefghijk")
        self.assertEqual((r.status_code, r.get_json()["error"]), (403, "Not now."))
        self.ready[0] = True

        # Unloaded with its plugin, setting and all.
        server._plugin_unregister("srcplug")
        self.assertNotIn("far", server.LIBRARY_SOURCES)
        lib = next(s for s in a.get("/api/admin/v2/config").get_json()["schema"] if s["id"] == "library")
        self.assertNotIn("library_source_far", [f["key"] for f in lib["fields"]])
        self.assertEqual(self.c.get("/api/sources").get_json(), {"sources": []})
        self.assertEqual(self.c.get("/api/stream_path?path=@far/abcdefghijk").status_code, 404)

    def test_source_ids(self):
        api = server.PluginAPI("otherplug")
        for bad in ("r1a2b3c", "A", "x", "has-dash", "far"):             # like a shared server's paths, too short, taken
            with self.assertRaises(ValueError): api.source(bad, "Bad", search=lambda q: {}, stream=lambda i: "")
        with self.assertRaises(ValueError): api.source("fine", "Fine", search=None, stream=lambda i: "")
        server._plugin_unregister("otherplug")


def tearDownModule():
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()


class TestPlaylistImport(Social):
    """Playlist files from other apps, read and matched to the library's songs."""
    def setUp(self):
        super().setUp()
        self.h = self.user("importer")
        self.one, self.two, self.three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")

    def imp(self, text, filename="list.txt", status=200):
        r = self.c.post("/api/playlists/import", json={"text": text, "filename": filename}, headers=self.h)
        self.assertEqual(r.status_code, status, r.get_json())
        return r.get_json()

    def test_needs_sign_in(self):
        self.assertEqual(server.app.test_client().post("/api/playlists/import", json={"text": "Test Artist - Opening"}).status_code, 401)

    def test_m3u_by_path_and_by_extinf(self):
        text = ("#EXTM3U\n#PLAYLIST:Road trip\n#EXTINF:12,Test Artist - Opening\n/home/someone/Music/Test Artist/First Album/01 - Opening.flac\n"
                "#EXTINF:9,Test Artist - Second Song (Remastered 2011)\nC:\\Users\\x\\Elsewhere\\second.mp3\n"
                "#EXTINF:200,Nobody - Not Here\nnot/here.mp3\n")
        d = self.imp(text, "trip.m3u8")
        self.assertEqual(d["name"], "Road trip")
        self.assertEqual([s["rel"] for s in d["songs"]], [self.one, self.two, None])
        self.assertEqual((d["found"], d["total"]), (2, 3))
        self.assertEqual(d["songs"][2], {"title": "Not Here", "artist": "Nobody", "rel": None})

    def test_m3u_paths_only(self):
        d = self.imp("Other Artist/Other Album/01 - Something Else.flac\n../Music/Test Artist/First Album/02 - Second Song.flac\n", "x.m3u")
        self.assertEqual([s["rel"] for s in d["songs"]], [self.three, self.two])
        self.assertEqual(d["name"], "x")

    def test_spotify_csv(self):
        text = ('"Track URI","Track Name","Artist Name(s)","Album Name","Duration (ms)"\n'
                '"spotify:track:1","Opening","Test Artist, Someone Else","First Album","12000"\n'
                '"spotify:track:2","Something Else - 2009 Remaster","Other Artist","Other Album","7250"\n'
                '"spotify:track:3","Opening","Wrong Artist","","12000"\n')
        d = self.imp(text, "My_Spotify_List.csv")
        self.assertEqual([s["rel"] for s in d["songs"]], [self.one, self.three, None])   # another artist's "Opening" isn't ours
        self.assertEqual(d["name"], "My Spotify List")

    def test_axdio_csv_round_trip(self):
        text = "\ufeffTitle,Artist,Album,Path\r\nSecond Song,Test Artist,First Album,Test Artist/First Album/02 - Second Song.flac\r\n"
        self.assertEqual([s["rel"] for s in self.imp(text, "a.csv")["songs"]], [self.two])

    def test_xspf(self):
        text = ('<?xml version="1.0"?><playlist version="1" xmlns="http://xspf.org/ns/0/"><title>Mine &amp; yours</title><trackList>'
                '<track><title>Something Else</title><creator>Other Artist</creator><duration>7250</duration></track>'
                '<track><location>file:///music/Test%20Artist/First%20Album/01%20-%20Opening.flac</location></track></trackList></playlist>')
        d = self.imp(text, "p.xspf")
        self.assertEqual(d["name"], "Mine & yours")
        self.assertEqual([s["rel"] for s in d["songs"]], [self.three, self.one])

    def test_plain_lines(self):
        text = "1. Test Artist - Opening\nSecond Song - Test Artist\nSomething Else by Other Artist\n- Something Else\nOpening (Remix)\n# a comment\n"
        d = self.imp(text)
        self.assertEqual([s["rel"] for s in d["songs"]], [self.one, self.two, self.three, self.three, None])  # a remix stays a remix

    def test_errors(self):
        self.assertIn("No songs", self.imp("\n\n", status=400)["error"])
        self.assertIn("too big", self.imp("x" * (server.IMPORT_MAX_BYTES + 10), status=400)["error"])

    def test_file_upload(self):
        r = self.c.post("/api/playlists/import", headers=self.h, content_type="multipart/form-data",
                        data={"file": (io.BytesIO("Test Artist - Opening\nTest Artist - Second Song".encode("cp1252")), "Weekend.txt")})
        d = r.get_json()
        self.assertEqual(r.status_code, 200, d)
        self.assertEqual((d["name"], d["found"]), ("Weekend", 2))


class TestHistoryImport(Social):
    """Your stats → Bring your listening history: plays from Spotify, Last.fm and ListenBrainz files."""
    def setUp(self):
        super().setUp()
        TestHistoryImport.n = getattr(TestHistoryImport, "n", 0) + 1
        self.name = f"hist{TestHistoryImport.n}"
        self.h = self.user(self.name)
        self.one, self.two, self.three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")

    def send(self, *files, commit=False, status=200):
        data = {"file": [(io.BytesIO(raw if isinstance(raw, bytes) else raw.encode()), name) for name, raw in files]}
        r = self.c.post("/api/stats/import" + ("?commit=1" if commit else ""), headers=self.h, content_type="multipart/form-data", data=data)
        self.assertEqual(r.status_code, status, r.get_json())
        return r.get_json()

    def rows(self):
        with server._db_lock:
            return server.db().execute("SELECT ts, rel, secs, imp FROM plays WHERE user = ? ORDER BY ts", (self.name,)).fetchall()

    def spotify_extended(self):
        e = lambda ts, track, artist, album, ms: {"ts": ts, "ms_played": ms, "master_metadata_track_name": track,
                                                  "master_metadata_album_artist_name": artist, "master_metadata_album_album_name": album,
                                                  "spotify_track_uri": "spotify:track:x", "reason_end": "trackdone"}
        return json.dumps([e("2019-03-01T12:00:12Z", "Opening", "Test Artist", "First Album", 12000),
                           e("2019-03-01T12:01:00Z", "Second Song", "Test Artist", "First Album", 2000),         # skipped after 2 s
                           e("2020-07-04T22:30:07Z", "Something Else - 2009 Remaster", "Other Artist", "Other Album", 7250),
                           e("2020-07-05T10:00:00Z", "Not In The Library", "Nobody", "Nothing", 200000),
                           {"ts": "2020-07-05T11:00:00Z", "ms_played": 900000, "master_metadata_track_name": None, "episode_name": "A podcast"}])

    def test_spotify_preview_then_add(self):
        d = self.send(("Streaming_History_Audio_2019-2020_0.json", self.spotify_extended()))
        self.assertEqual((d["source"], d["name"], d["read"], d["plays"], d["songs"], d["short"], d["missing_plays"], d["added"]),
                         ("spotify", "Spotify", 4, 2, 2, 1, 1, False))
        self.assertEqual(d["missing_top"], [{"artist": "Nobody", "title": "Not In The Library", "plays": 1}])
        self.assertEqual((d["first"], d["last"]), ("2019-03-01", "2020-07-04"))
        self.assertEqual(self.rows(), [])                                    # a preview adds nothing
        d = self.send(("Streaming_History_Audio_2019-2020_0.json", self.spotify_extended()), commit=True)
        self.assertTrue(d["added"])
        rows = self.rows()
        self.assertEqual([(r[1], r[3]) for r in rows], [(self.one, "spotify"), (self.three, "spotify")])
        self.assertEqual(rows[0][0], calendar.timegm((2019, 3, 1, 12, 0, 0)))  # the start of the play, not its end
        self.assertEqual(d["imported"][0]["plays"], 2)
        again = self.send(("Streaming_History_Audio_2019-2020_0.json", self.spotify_extended()), commit=True)
        self.assertEqual((again["plays"], again["already"]), (0, 2))        # bringing it in twice adds nothing
        st = self.c.get("/api/stats?range=year&y=2019&tz=0", headers=self.h).get_json()
        self.assertEqual((st["plays"], st["top_songs"][0]["rel"]), (1, self.one))
        self.assertEqual(st["heat"][4][12], 1)                               # 1 March 2019 was a Friday, noon

    def test_spotify_account_data_zip_and_the_same_plays_twice(self):
        account = json.dumps([{"endTime": "2021-01-02 08:01", "artistName": "Test Artist", "trackName": "Opening", "msPlayed": 12000},
                              {"endTime": "2021-01-02 08:10", "artistName": "Test Artist", "trackName": "Second Song", "msPlayed": 9500}])
        podcast = json.dumps([{"endTime": "2021-01-02 09:00", "podcastName": "Show", "episodeName": "One", "msPlayed": 600000}])
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("MyData/StreamingHistory_music_0.json", account)
            z.writestr("MyData/StreamingHistory_podcast_0.json", podcast)
            z.writestr("MyData/Userdata.json", json.dumps({"username": "x"}))
            z.writestr("MyData/ReadMeFirst.pdf", b"%PDF")
        d = self.send(("my_spotify_data.zip", buf.getvalue()), commit=True)
        self.assertEqual((d["source"], d["plays"]), ("spotify", 2))
        # The same plays from the extended history (exact times) are the plays already brought in.
        ext = json.dumps([{"ts": "2021-01-02T08:01:30Z", "ms_played": 12000, "master_metadata_track_name": "Opening",
                           "master_metadata_album_artist_name": "Test Artist", "master_metadata_album_album_name": "First Album"}])
        self.assertEqual(self.send(("Streaming_History_Audio_2021.json", ext), commit=True)["already"], 1)

    def test_lastfm_csv_and_listenbrainz(self):
        csv_text = ("uts,utc_time,artist,artist_mbid,album,album_mbid,track,track_mbid\n"
                    "1600000000,13 Sep 2020 12:26,Test Artist,,First Album,,Opening,\n"
                    "1600000600,13 Sep 2020 12:36,Other Artist,,Other Album,,Something Else,\n")
        d = self.send(("lastfm.csv", csv_text))
        self.assertEqual((d["source"], d["plays"]), ("lastfm", 2))
        no_header = '"Test Artist","First Album","Second Song","14 Sep 2020 09:00"\n'
        self.assertEqual(self.send(("scrobbles.csv", no_header))["plays"], 1)
        lb = "\n".join(json.dumps({"listened_at": 1610000000 + i * 60, "track_metadata": {"artist_name": "Test Artist", "track_name": t, "release_name": "First Album"}})
                       for i, t in enumerate(["Opening", "Second Song"]))
        d = self.send(("listens.jsonl", lb), commit=True)
        self.assertEqual((d["source"], d["plays"]), ("listenbrainz", 2))
        self.assertEqual(self.send(("export.json", json.dumps({"payload": {"listens": [json.loads(l) for l in lb.splitlines()]}})))["already"], 2)

    def test_axdio_plays_scrobbled_elsewhere_are_not_counted_twice(self):
        self.c.post("/api/user/record_play", json={"rel_path": self.one}, headers=self.h)
        lb = json.dumps([{"listened_at": int(time.time()) - 20, "track_metadata": {"artist_name": "Test Artist", "track_name": "Opening"}}])
        d = self.send(("listens.json", lb), commit=True)
        self.assertEqual((d["plays"], d["already"]), (0, 1))

    def test_remove_and_no_xp(self):
        self.send(("Streaming_History_Audio_2019-2020_0.json", self.spotify_extended()), commit=True)
        self.c.post("/api/user/record_play", json={"rel_path": self.two}, headers=self.h)
        listed = self.c.get("/api/stats/import", headers=self.h).get_json()["imported"]
        self.assertEqual([(x["source"], x["plays"]) for x in listed], [("spotify", 2)])
        server._ach_cache.clear()
        a = server.achievements(self.name)
        self.assertEqual((a["minutes"], next(b["value"] for b in a["badges"] if b["id"] == "explorer")), (0, 1))   # only Axdio's own play
        r = self.c.delete("/api/stats/import", headers=self.h).get_json()
        self.assertEqual((r["removed"], r["imported"]), (2, []))
        self.assertEqual([x[1] for x in self.rows()], [self.two])            # Axdio's own play stays

    def test_errors_and_privacy(self):
        self.assertEqual(server.app.test_client().post("/api/stats/import").status_code, 401)
        self.assertIn("Choose", self.c.post("/api/stats/import", headers=self.h).get_json()["error"])
        self.assertIn("No plays", self.send(("notes.txt", "hello there"), status=400)["error"])
        self.assertIn("damaged", self.send(("x.zip", b"PK\x03\x04broken"), status=400)["error"])
        try:
            self.settings(feature_stats=False)
            self.assertEqual(self.c.get("/api/stats/import", headers=self.h).status_code, 403)
        finally:
            self.settings(feature_stats=True)
        other = self.user("histother")
        self.send(("lastfm.csv", "uts,artist,track\n1600000000,Test Artist,Opening\n"), commit=True)
        self.assertEqual(self.c.get("/api/stats/import", headers=other).get_json()["imported"], [])
        self.assertEqual(self.c.delete("/api/stats/import", headers=other).get_json()["removed"], 0)
        self.assertEqual(len(self.rows()), 1)

    def test_dates(self):
        self.assertEqual(server._hist_time("2021-03-01T12:34:56Z"), calendar.timegm((2021, 3, 1, 12, 34, 56)))
        self.assertEqual(server._hist_time("2021-03-01 12:34"), calendar.timegm((2021, 3, 1, 12, 34, 0)))
        self.assertEqual(server._hist_time("01 Mar 2021 12:34"), calendar.timegm((2021, 3, 1, 12, 34, 0)))
        self.assertEqual(server._hist_time(1614602096000), 1614602096)
        self.assertEqual(server._hist_time("1614602096"), 1614602096)
        self.assertEqual(server._hist_time("yesterday"), 0)


class TestSmartPlaylists(Social):
    """Playlists that fill themselves from rules, in the apps and for Subsonic apps."""
    def setUp(self):
        super().setUp()
        self.h = self.user("smarty")
        self.one, self.two, self.three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.saved = {r: dict(server.library_cache_data[r]) for r in (self.one, self.two, self.three)}
        tags = {self.one: ("Jazz; Soul", "1994-03-01", time.time() - 3 * 86400, 12.0), self.two: ("Rock", "2003", time.time() - 90 * 86400, 9.5),
                self.three: ("Jazz", "", time.time() - 400 * 86400, 7.25)}
        for r, (g, d, m, secs) in tags.items(): server.library_cache_data[r].update(genre=g, date=d, mtime=m, duration=secs)
        server.rebuild_in_memory_tree()

    def tearDown(self):
        for r, e in self.saved.items(): server.library_cache_data[r] = e
        server.rebuild_in_memory_tree()
        self.settings(feature_smartpl=True)

    def make(self, **d):
        return self.c.post("/api/smart-playlists", json={"name": "Test", **d}, headers=self.h)

    def rels(self, *rules, **d):
        r = self.make(rules=list(rules), **d)
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()["rels"]

    def test_standard_genre_suggestions(self):
        d = self.c.get("/api/smart-playlists", headers=self.h).get_json()
        self.assertIn("Jazz", d["genres"])
        more = d["more_genres"]
        self.assertGreater(len(more), 400)
        for g in ("Shoegaze", "Phonk", "UK Drill", "Hyperpop", "Midwest Emo", "Lo-Fi", "Synthwave", "Darkwave"): self.assertIn(g, more)
        keys = [server._smart_words(g) for g in more]
        self.assertEqual(len(keys), len(set(keys)))                    # each spelling once
        self.assertNotIn("jazz", keys); self.assertNotIn("soul", keys)  # the library's own genres are not repeated
        self.assertEqual(keys, sorted(keys))
        self.assertEqual(self.rels({"f": "genre", "op": "is", "v": "Shoegaze"}), [])   # a genre the library lacks is fine

    def test_genre_aliases(self):
        g = lambda x: server._smart_genre(server._smart_words(x))
        for a, b in (("DnB", "Drum & Bass"), ("drum n bass", "Drum and Bass"), ("RnB", "R&B"), ("Rhythm & Blues", "r&b"), ("lofi", "Lo-Fi"),
                     ("alt rock", "Alternative Rock"), ("Prog Metal", "progressive metal"), ("kpop", "K-Pop"), ("Hip-Hop", "hiphop"),
                     ("Rock 'n' Roll", "rock and roll"), ("OST", "Soundtrack"), ("Synth-Pop", "synthpop"), ("Xmas", "Christmas")):
            self.assertEqual(g(a), g(b), (a, b))
        for a, b in (("rap", "hip hop"), ("rock", "post-rock"), ("alternative", "alt-country"), ("soul", "neo soul"), ("hardcore", "hard rock")):
            self.assertNotEqual(g(a), g(b), (a, b))
        self.assertEqual(g("alternative"), "alternative")      # whole words only
        server.library_cache_data[self.one]["genre"] = "Liquid DnB; R&B"
        server.library_cache_data[self.two]["genre"] = "Alt Rock"
        server.library_cache_data[self.three]["genre"] = "Rap"
        server.rebuild_in_memory_tree()
        self.assertEqual(self.rels({"f": "genre", "op": "has", "v": "drum and bass"}), [self.one])
        self.assertEqual(self.rels({"f": "genre", "op": "is", "v": "rnb"}), [self.one])
        self.assertEqual(self.rels({"f": "genre", "op": "is", "v": "Alternative Rock"}), [self.two])
        self.assertEqual(self.rels({"f": "genre", "op": "has", "v": "rock"}), [self.two])
        self.assertEqual(self.rels({"f": "genre", "op": "is", "v": "hip hop"}), [])                 # rap stays its own genre
        self.assertEqual(set(self.rels({"f": "genre", "op": "not", "v": "R and B"})), {self.two, self.three})
        self.assertEqual(self.rels({"f": "genre", "op": "starts", "v": "alternative"}), [self.two])
        more = self.c.get("/api/smart-playlists", headers=self.h).get_json()["more_genres"]
        self.assertNotIn("Alternative Rock", more)   # the library has it as "Alt Rock"
        self.assertIn("Drum and Bass", more)         # only "Liquid DnB" is in the library
        self.assertIn("Shoegaze", more)

    def test_genre_tags_are_read(self):
        d = TMP / "genre-test"; d.mkdir(exist_ok=True)
        f = d / "g.flac"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=1", "-metadata", "genre=Drum & Bass",
                        str(f)], check=True)
        self.assertEqual(server.extract_tags_for_file(f, "x/g.flac")["genre"], "Drum & Bass")
        self.assertEqual(server._clean_genre("(17)"), "Rock")
        self.assertEqual(server._clean_genre("(17)Classic Rock"), "Classic Rock")
        self.assertEqual(server._clean_genre("Pop\x00Dance"), "Pop; Dance")

    def test_rules(self):
        self.assertEqual(set(self.rels({"f": "genre", "op": "is", "v": "jazz"})), {self.one, self.three})   # any genre in "Jazz; Soul"
        self.assertEqual(self.rels({"f": "genre", "op": "hasnot", "v": "jaz"}), [self.two])
        self.assertEqual(self.rels({"f": "decade", "op": "is", "v": 1990}), [self.one])
        self.assertEqual(self.rels({"f": "year", "op": "range", "v": 2010, "v2": 1990}, sort="year_old"), [self.one, self.two])
        self.assertEqual(self.rels({"f": "year", "op": "not", "v": 2003}, sort="title"), [self.one, self.three])   # no year counts as "not"
        self.assertEqual(self.rels({"f": "added", "op": "last", "v": 30}), [self.one])
        self.assertEqual(self.rels({"f": "artist", "op": "is", "v": "test artist"}, sort="artist"), [self.one, self.two])
        self.assertEqual(self.rels({"f": "duration", "op": "gt", "v": 0.15}, sort="shortest"), [self.two, self.one])
        self.assertEqual(self.rels({"f": "format", "op": "is", "v": ".FLAC"}, limit=2), [self.one, self.two])   # newest added first
        self.assertEqual(set(self.rels({"f": "genre", "op": "is", "v": "rock"}, {"f": "added", "op": "last", "v": 7}, match="any")), {self.one, self.two})
        self.assertEqual(self.rels({"f": "genre", "op": "is", "v": "rock"}, {"f": "added", "op": "last", "v": 7}), [])

    def test_listening_and_likes(self):
        server.record_play_for("smarty", self.two)
        server.record_play_for("smarty", self.two)
        server.record_play_for("smarty", self.three)
        self.c.post("/api/user/sync", json={"liked_songs": [self.three]}, headers=self.h)
        self.assertEqual(self.rels({"f": "plays", "op": "gt", "v": 0}, sort="plays"), [self.two, self.three])
        self.assertEqual(self.rels({"f": "played", "op": "never"}), [self.one])
        self.assertEqual(set(self.rels({"f": "played", "op": "last", "v": 1})), {self.two, self.three})
        self.assertEqual(self.rels({"f": "liked", "op": "is", "v": True}), [self.three])
        self.assertEqual(set(self.rels({"f": "liked", "op": "is", "v": False}, {"f": "played", "op": "notlast", "v": 1})), {self.one})
        # Someone else's plays and likes don't count.
        other = self.user("smarty2")
        r = self.c.post("/api/smart-playlists", json={"name": "Mine", "rules": [{"f": "plays", "op": "gt", "v": 0}]}, headers=other)
        self.assertEqual(r.get_json()["rels"], [])

    def test_editing_checks_and_privacy(self):
        for bad in ({"rules": [{"f": "mood", "op": "is", "v": "x"}]}, {"rules": [{"f": "year", "op": "gt", "v": "soon"}]},
                    {"rules": [{"f": "genre", "op": "is", "v": " "}]}, {"rules": [{"f": "added", "op": "never"}]}, {"name": " "},
                    {"rules": [{"f": "genre", "op": "is", "v": "x"}] * 21}):
            self.assertEqual(self.make(**bad).status_code, 400, bad)
        pl = self.make(rules=[{"f": "genre", "op": "is", "v": "Rock"}], sort="nonsense", limit=99999).get_json()
        self.assertEqual((pl["sort"], pl["limit"], pl["rels"]), ("added", 5000, [self.two]))
        self.assertIn("Jazz", self.c.get("/api/smart-playlists", headers=self.h).get_json()["genres"])
        prev = self.c.post("/api/smart-playlists/preview", json={"rules": [{"f": "genre", "op": "has", "v": "jazz"}]}, headers=self.h).get_json()
        self.assertEqual(prev["count"], 2)
        r = self.c.post(f"/api/smart-playlists/{pl['id']}", json={"name": "Jazz", "rules": [{"f": "genre", "op": "is", "v": "Jazz"}], "sort": "title"}, headers=self.h)
        self.assertEqual((r.get_json()["name"], r.get_json()["rels"], r.get_json()["id"]), ("Jazz", [self.one, self.three], pl["id"]))
        stranger = self.user("nosy")
        self.assertEqual(self.c.get(f"/api/smart-playlists/{pl['id']}", headers=stranger).status_code, 404)
        self.assertEqual(self.c.post(f"/api/smart-playlists/{pl['id']}", json={"name": "Mine"}, headers=stranger).status_code, 404)
        self.assertEqual(server.app.test_client().get("/api/smart-playlists").status_code, 401)
        self.assertIn("smart_playlists", json.loads(self.c.get("/api/user/export", headers=self.h).data)["account"])
        self.settings(feature_smartpl=False)
        self.assertEqual(self.c.get("/api/smart-playlists", headers=self.h).status_code, 403)
        self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["smartpl"])
        self.settings(feature_smartpl=True)
        self.assertTrue(self.c.delete(f"/api/smart-playlists/{pl['id']}", headers=self.h).get_json()["deleted"])
        self.assertEqual(self.c.get(f"/api/smart-playlists/{pl['id']}", headers=self.h).status_code, 404)

    def test_subsonic(self):
        pl = self.make(name="Nineties", rules=[{"f": "decade", "op": "is", "v": 1990}]).get_json()
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.h).get_json()["password"]
        call = lambda m, **p: self.c.get(f"/rest/{m}", query_string={"u": "smarty", "p": pw, "v": "1.16.1", "c": "t", "f": "json", **p}).get_json()["subsonic-response"]
        lists = call("getPlaylists")["playlists"]["playlist"]
        sp = next(p for p in lists if p["name"] == "Nineties")
        self.assertEqual((sp["id"], sp["songCount"], sp["readonly"]), ("spl-" + pl["id"], 1, True))
        got = call("getPlaylist", id=sp["id"])["playlist"]
        self.assertEqual([e["path"] for e in got["entry"]], [self.one])
        self.assertEqual((got["entry"][0]["genre"], got["entry"][0]["year"]), ("Jazz", 1994))
        self.assertEqual(call("updatePlaylist", playlistId=sp["id"], name="x")["error"]["code"], 50)
        self.assertEqual(call("deletePlaylist", id=sp["id"])["error"]["code"], 50)
        self.assertEqual(call("getPlaylist", id="spl-nope")["error"]["code"], 70)
        genres = {g["value"]: g["songCount"] for g in call("getGenres")["genres"]["genre"]}
        self.assertEqual(genres, {"Jazz": 2, "Soul": 1, "Rock": 1})
        self.assertEqual([s["path"] for s in call("getSongsByGenre", genre="rock")["songsByGenre"]["song"]], [self.two])
        years = call("getAlbumList2", type="byYear", fromYear=2010, toYear=1990)["albumList2"]["album"]
        self.assertEqual([(a["name"], a["year"]) for a in years], [("First Album", 1994)])
        self.assertEqual({a["name"] for a in call("getAlbumList2", type="byGenre", genre="Jazz")["albumList2"]["album"]}, {"First Album", "Other Album"})
        self.settings(feature_smartpl=False)
        self.assertFalse(any(p["name"] == "Nineties" for p in call("getPlaylists")["playlists"]["playlist"]))


class TestPlaylistCovers(Social):
    """A picture of your own for a playlist: upload, follow renames, Subsonic, tidy-up."""
    def setUp(self):
        super().setUp()
        TestPlaylistCovers.n = getattr(TestPlaylistCovers, "n", 0) + 1
        self.name = f"plc{TestPlaylistCovers.n}"
        self.h = self.user(self.name)
        self.one = self.rel("Opening")
        self.c.post("/api/user/sync", json={"playlists": {"Road trip": [self.one], "Other": []}}, headers=self.h)

    def upload(self, key, data=None, status=200):
        r = self.c.post("/api/user/playlist-cover", query_string={"key": key}, data=data or image_bytes(size="900x600"),
                        headers={**self.h, "Content-Type": "image/png"})
        self.assertEqual(r.status_code, status, r.get_json())
        return r.get_json()

    def covers(self): return self.c.get("/api/user/sync", headers=self.h).get_json()["preferences"].get("pl_covers") or {}

    def test_upload_serve_replace_and_remove(self):
        d = self.upload("playlist:Road trip")
        url = d["url"]
        self.assertRegex(url, r"^/api/playlist-cover/[0-9a-f]{20}\.jpg$")
        self.assertEqual(self.covers(), {"playlist:Road trip": url})
        got = self.c.get(url)
        self.assertEqual((got.status_code, got.mimetype), (200, "image/jpeg"))
        self.assertEqual(jpeg_size(got.data), (server.PL_COVER_SIZE, server.PL_COVER_SIZE))
        self.assertEqual(self.c.get(url + "?s=96").status_code, 200)                       # a small copy (or the picture until it's made)
        self.assertEqual(self.upload("playlist:Nope", status=404)["error"], "That playlist isn't there any more.")
        self.assertEqual(self.upload("album:x", status=404)["error"], "Choose a playlist.")
        self.assertEqual(self.upload("playlist:Other", data=b"<svg></svg>", status=400)["error"], "Use a JPEG, PNG, WebP or GIF image.")
        self.assertEqual(server.app.test_client().post("/api/user/playlist-cover?key=playlist:Other", data=image_bytes()).status_code, 401)
        url2 = self.upload("playlist:Road trip")["url"]
        self.assertNotEqual(url, url2)
        old = server.pl_cover_file(url); os.utime(old, (1, 1))
        self.assertEqual(server.pl_covers_tidy(), 1)                                         # the replaced picture goes
        self.assertFalse(old.exists()); self.assertTrue(server.pl_cover_file(url2).exists())
        r = self.c.delete("/api/user/playlist-cover", query_string={"key": "playlist:Road trip"}, headers=self.h)
        self.assertEqual(r.get_json()["pl_covers"], {})
        # Junk in the settings is dropped when they're saved.
        self.c.post("/api/user/profile", json={"preferences": {"pl_covers": {"playlist:Other": "https://evil.example/x.jpg", "x": url2, "spl:a": 5}}}, headers=self.h)
        self.assertEqual(self.covers(), {})

    def test_follows_renames_and_deletes(self):
        url = self.upload("playlist:Road trip")["url"]
        self.c.post("/api/user/profile", json={"preferences": {"pl_folders": [{"id": "f1", "name": "F", "items": ["playlist:Road trip"]}]}}, headers=self.h)
        # An app that only sends the new list (the Android app's rename): same songs under a new name.
        self.c.post("/api/user/sync", json={"playlists": {"Summer": [self.one], "Other": []}}, headers=self.h)
        prefs = self.c.get("/api/user/sync", headers=self.h).get_json()["preferences"]
        self.assertEqual(prefs["pl_covers"], {"playlist:Summer": url})
        self.assertEqual(prefs["pl_folders"][0]["items"], ["playlist:Summer"])
        # Subsonic rename and delete.
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.h).get_json()["password"]
        call = lambda m, **p: self.c.get(f"/rest/{m}", query_string={"u": self.name, "p": pw, "v": "1.16.1", "c": "t", "f": "json", **p})
        lists = call("getPlaylists").get_json()["subsonic-response"]["playlists"]["playlist"]
        sp = next(p for p in lists if p["name"] == "Summer")
        self.assertEqual(sp["coverArt"], "plc-" + url.split("/")[-1][:-4])
        self.assertEqual(next(p for p in lists if p["name"] == "Other").get("coverArt"), None)
        art = call("getCoverArt", id=sp["coverArt"], size=192)
        self.assertEqual((art.status_code, art.mimetype), (200, "image/jpeg"))
        call("updatePlaylist", playlistId=sp["id"], name="Winter")
        self.assertEqual(self.covers(), {"playlist:Winter": url})
        # Someone else can't get it through their Subsonic app.
        other = self.user(self.name + "x")
        pw2 = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=other).get_json()["password"]
        r = self.c.get("/rest/getCoverArt", query_string={"u": self.name + "x", "p": pw2, "v": "1.16.1", "c": "t", "f": "json", "id": sp["coverArt"]})
        self.assertEqual(r.get_json()["subsonic-response"]["error"]["code"], 70)
        sp = next(p for p in call("getPlaylists").get_json()["subsonic-response"]["playlists"]["playlist"] if p["name"] == "Winter")
        call("deletePlaylist", id=sp["id"])
        self.assertEqual(self.covers(), {})
        # A deleted playlist (web or app) lets its cover go too.
        url = self.upload("playlist:Other")["url"]
        self.c.post("/api/user/sync", json={"playlists": {}}, headers=self.h)
        self.assertEqual(self.covers(), {})

    def test_smart_playlist(self):
        pl = self.c.post("/api/smart-playlists", json={"name": "Jazz", "rules": [{"f": "genre", "op": "is", "v": "Jazz"}]}, headers=self.h).get_json()
        url = self.upload("spl:" + pl["id"])["url"]
        self.assertEqual(self.upload("spl:nope", status=404)["error"], "That playlist isn't there any more.")
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.h).get_json()["password"]
        q = {"u": self.name, "p": pw, "v": "1.16.1", "c": "t", "f": "json"}
        lists = self.c.get("/rest/getPlaylists", query_string=q).get_json()["subsonic-response"]["playlists"]["playlist"]
        self.assertEqual(next(p for p in lists if p["id"] == "spl-" + pl["id"])["coverArt"], "plc-" + url.split("/")[-1][:-4])
        self.c.delete(f"/api/smart-playlists/{pl['id']}", headers=self.h)
        self.assertEqual(self.covers(), {})


class TestSmartPlaylistRules(Social):
    """Every rule against a small library with the tags real libraries have: featured artists, accents, punctuation,
    hyphenated and multi-genre tags, songs without a year on an album that has one, lengths in minutes."""
    SONGS = {
        "st/get-lucky.mp3": dict(title="Get Lucky", artist="Daft Punk feat. Pharrell Williams", album="Random Access Memories",
                                 genre="Electronic; Disco", date="2013-05-17", duration=248.0),
        "st/formation.mp3": dict(title="Formation", artist="Beyoncé", album="Lemonade", genre="R&B", date="2016", duration=206.0),
        "st/hells-bells.flac": dict(title="Hells Bells", artist="AC/DC", album="Back in Black", genre="Hard Rock", date="1980", duration=312.0),
        "st/ms-jackson.mp3": dict(title="Ms. Jackson", artist="Outkast", album="Stankonia", genre="Hip-Hop", date="2000", duration=270.0),
        "st/ms-fat-booty.mp3": dict(title="Ms. Fat Booty", artist="Mos Def", album="Black on Both Sides", genre=" hip  hop ", date="", duration=223.0),
        "st/umi-says.mp3": dict(title="Umi Says", artist="Mos Def", album="Black on Both Sides", genre="Hip Hop", date="1999-10-12", duration=305.0),
        "st/mrs-robinson.mp3": dict(title="Mrs. Robinson", artist="Simon & Garfunkel", album="Bookends", genre="", date="1968", duration=240.0),
        "st/dont-stop.mp3": dict(title="Don’t Stop Me Now", artist="Queen", album="Jazz", genre="Rock", date="1978-01-26", duration=200.0),
    }

    def setUp(self):
        super().setUp()
        self.h = self.user("ruler")
        for rel, d in self.SONGS.items():
            server.library_cache_data[rel] = dict(d, mtime=time.time() - 86400, track_number="1")
        server.rebuild_in_memory_tree()

    def tearDown(self):
        for rel in self.SONGS: server.library_cache_data.pop(rel, None)
        server.rebuild_in_memory_tree()

    def test_rule_groups(self):
        G = lambda match, *rules: {"f": "group", "match": match, "rules": list(rules)}
        rock, hiphop = {"f": "genre", "op": "is", "v": "rock"}, {"f": "genre", "op": "is", "v": "hip hop"}
        old = {"f": "year", "op": "lt", "v": 2000}
        # all of (any of rock / hip hop), before 2000: Queen, Umi Says (Ms. Fat Booty takes its album's 1999); Hard Rock
        # isn't Rock without "subgenres" and Ms. Jackson is from 2000
        self.assertEqual(self.got(G("any", rock, hiphop), old), {"dont-stop", "umi-says", "ms-fat-booty"})
        # any of (all of hip hop / Mos Def), Beyoncé
        self.assertEqual(self.got(G("all", hiphop, {"f": "artist", "op": "is", "v": "mos def"}), {"f": "artist", "op": "is", "v": "beyonce"}, match="any"),
                         {"umi-says", "ms-fat-booty", "formation"})
        pl, _ = server.smart_clean({"name": "T", "rules": [G("whatever", rock), G("any")]})
        self.assertEqual(pl["rules"], [{"f": "group", "match": "any", "rules": [dict(rock, sub=False)]}])     # empty group left out
        _, err = server.smart_clean({"name": "T", "rules": [G("any", G("any", rock))]})
        self.assertEqual(err, "One of the rules isn't something Axdio knows.")     # one level deep
        _, err = server.smart_clean({"name": "T", "rules": [G("any", *[rock] * 11), G("any", *[rock] * 10)]})
        self.assertIn("up to 20 rules", err)                                             # rules in groups count
        # The editor's counts: a group's own and each of its rules'.
        d = self.c.post("/api/smart-playlists/preview", json={"rules": [G("any", rock, hiphop), old], "ext": False}, headers=self.h).get_json()
        self.assertEqual(d["per_rule"][0], [4, [1, 3]])
        self.assertEqual(d["count"], 3)
        # External music: an "any of" group of artists looks each of them up; "all of" needs only one name.
        A = lambda v, f="artist": {"f": f, "op": "is", "v": v}
        terms = server._smart_ext_terms
        self.assertEqual(terms({"match": "all", "rules": [G("any", A("Burial"), A("Deftones")), old]}), [("artist", "Burial"), ("artist", "Deftones")])
        self.assertEqual(terms({"match": "all", "rules": [G("all", A("Untrue", "album"), A("Burial")), A("Archangel", "title")]}), [("title", "Archangel")])
        self.assertEqual(terms({"match": "all", "rules": [G("all", A("Untrue", "album"), A("Burial"))]}), [("artist", "Burial")])
        self.assertEqual(server._smart_ext_genres({"rules": [G("any", A("Shoegaze", "genre"), A("Dream Pop", "genre"))]}), ["Shoegaze", "Dream Pop"])

    def test_rating_rules_and_sort(self):
        rel = lambda stem: next(r for r in self.SONGS if Path(r).stem == stem)
        r = self.c.post("/api/user/profile", json={"preferences": {"ratings": {
            rel("formation"): 5, rel("hells-bells"): 4, rel("umi-says"): "2", rel("ms-jackson"): 9, rel("dont-stop"): True, "": 3}}}, headers=self.h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["preferences"]["ratings"], {rel("formation"): 5, rel("hells-bells"): 4, rel("umi-says"): 2})
        R = lambda op, v: {"f": "rating", "op": op, "v": v}
        self.assertEqual(self.got(R("gt", 3)), {"formation", "hells-bells"})
        self.assertEqual(self.got(R("is", 2)), {"umi-says"})
        self.assertEqual(self.got(R("not", 0)), {"formation", "hells-bells", "umi-says"})      # rated at all
        self.assertEqual(len(self.got(R("is", 0))), len(self.SONGS) - 3)                       # not rated counts as 0
        self.assertEqual(self.got(R("lt", 3), {"f": "artist", "op": "is", "v": "mos def"}), {"umi-says", "ms-fat-booty"})
        pl, _ = server.smart_clean({"name": "T", "rules": [R("not", 0)], "sort": "rating", "ext": False})
        self.assertEqual([Path(x).stem for x in server.smart_songs("ruler", pl) if x in self.SONGS], ["formation", "hells-bells", "umi-says"])
        d = self.c.post("/api/smart-playlists/explain", json={"rules": [R("gt", 3)], "ext": False, "rel": rel("umi-says")}, headers=self.h).get_json()
        self.assertEqual((d["in"], d["rules"][0]["has"]), (False, "Rated 2 stars"))
        d = self.c.post("/api/smart-playlists/explain", json={"rules": [R("gt", 3)], "ext": False, "rel": rel("dont-stop")}, headers=self.h).get_json()
        self.assertEqual(d["rules"][0]["has"], "Not rated")
        # A song moved on disk keeps its rating.
        server.remap_song_paths({rel("formation"): "st/moved/formation.mp3"})
        self.assertEqual(server.users_data["ruler"]["preferences"]["ratings"].get("st/moved/formation.mp3"), 5)

    def test_why_and_why_not(self):
        rel = lambda stem: next(r for r in self.SONGS if Path(r).stem == stem)
        rules = [{"f": "genre", "op": "is", "v": "hip hop"}, {"f": "artist", "op": "not", "v": "mos def"},
                 {"f": "group", "match": "any", "rules": [{"f": "year", "op": "gt", "v": 1990}, {"f": "liked", "op": "is", "v": True}]}]
        ask = lambda stem, **x: self.c.post("/api/smart-playlists/explain", json={"rules": rules, "ext": False, "rel": rel(stem), **x}, headers=self.h)
        d = ask("ms-jackson").get_json()
        self.assertEqual((d["in"], d["passes"], d["limited"], d["title"]), (True, True, False, "Ms. Jackson"))
        self.assertEqual([r["ok"] for r in d["rules"]], [True, True, True])
        self.assertEqual(d["rules"][0]["has"], "Genre: Hip-Hop")
        self.assertEqual([(x["ok"], x["has"]) for x in d["rules"][2]["rules"]], [(True, "Year: 2000"), (False, "Not liked")])
        d = ask("umi-says").get_json()
        self.assertEqual((d["in"], d["passes"], [r["ok"] for r in d["rules"]]), (False, False, [True, False, True]))
        self.assertTrue(d["rules"][1]["has"].startswith("Artist: Mos Def"))
        d = ask("mrs-robinson").get_json()
        self.assertEqual(d["rules"][0]["has"], "No genre tag")
        self.assertEqual(d["rules"][2]["rules"][0]["has"], "Year: 1968")
        # It matches, but the playlist stops before it.
        rules[1:] = []
        d = ask("umi-says", limit=1, sort="title").get_json()
        self.assertEqual((d["in"], d["passes"], d["limited"]), (False, True, True))
        self.assertEqual(self.c.post("/api/smart-playlists/explain", json={"rules": rules, "rel": "no/such.mp3"}, headers=self.h).status_code, 404)
        self.assertEqual(server.app.test_client().post("/api/smart-playlists/explain", json={"rules": rules, "rel": rel("umi-says")}).status_code, 401)

    def test_huge_numbers_are_refused_plainly(self):
        for v in (1e999, float("nan"), "9" * 400):
            for f, op in (("added", "last"), ("year", "gt"), ("duration", "range")):
                pl, err = server.smart_clean({"name": "T", "rules": [dict(f=f, op=op, v=v, v2=v)], "ext": False})
                self.assertEqual((pl, err), (None, "Use a number in every number rule."), (f, v))

    def got(self, *rules, match="all"):
        pl, err = server.smart_clean({"name": "T", "rules": list(rules), "match": match, "ext": False})
        self.assertIsNone(err, rules)
        return {Path(x).stem for x in server.smart_songs("ruler", pl) if x in self.SONGS}

    def test_rule_table(self):
        T = lambda f, op, v, **x: dict(f=f, op=op, v=v, **x)
        table = [
            # featured and joint artists count as the song's artists, both ways
            (T("artist", "is", "pharrell williams"), {"get-lucky"}),
            (T("artist", "is", "Daft Punk"), {"get-lucky"}),
            (T("artist", "is", "daft punk feat. pharrell williams"), {"get-lucky"}),
            (T("artist", "not", "Pharrell Williams"), set(self.stems) - {"get-lucky"}),
            (T("artist", "hasnot", "pharrell"), set(self.stems) - {"get-lucky"}),
            (T("artist", "is", "Garfunkel"), {"mrs-robinson"}),
            # accents, case, punctuation and spacing don't matter
            (T("artist", "is", "beyonce"), {"formation"}),
            (T("artist", "is", "ACDC"), {"hells-bells"}),
            (T("artist", "is", "ac dc"), {"hells-bells"}),
            (T("title", "is", "dont stop me now"), {"dont-stop"}),
            (T("title", "has", "don't stop"), {"dont-stop"}),
            (T("title", "is", "MS JACKSON"), {"ms-jackson"}),
            # genres: spellings merged, lists split, empty genre is "not" anything
            (T("genre", "is", "hip hop"), {"ms-jackson", "ms-fat-booty", "umi-says"}),
            (T("genre", "is", "HipHop"), {"ms-jackson", "ms-fat-booty", "umi-says"}),
            (T("genre", "not", "hip-hop"), set(self.stems) - {"ms-jackson", "ms-fat-booty", "umi-says"}),
            (T("genre", "is", "r&b"), {"formation"}),
            (T("genre", "is", "R and B"), {"formation"}),
            (T("genre", "is", "disco"), {"get-lucky"}),
            (T("genre", "has", "rock"), {"hells-bells", "dont-stop"}),
            (T("genre", "hasnot", "rock"), set(self.stems) - {"hells-bells", "dont-stop"}),
            (T("genre", "is", "rock"), {"dont-stop"}),
            # starts with
            (T("title", "starts", "ms."), {"ms-jackson", "ms-fat-booty"}),
            (T("title", "starts", "mrs"), {"mrs-robinson"}),
            (T("artist", "starts", "mos"), {"ms-fat-booty", "umi-says"}),
            (T("album", "is", "back in black"), {"hells-bells"}),
            (T("album", "has", "black"), {"hells-bells", "ms-fat-booty", "umi-says"}),
            (T("album", "not", "jazz"), set(self.stems) - {"dont-stop"}),
            # years: a song without one takes its album's
            (T("year", "is", 1999), {"ms-fat-booty", "umi-says"}),
            (T("decade", "is", 1990), {"ms-fat-booty", "umi-says"}),
            (T("year", "lt", 1980), {"mrs-robinson", "dont-stop"}),
            (T("year", "range", 2000, v2=2013), {"ms-jackson", "get-lucky"}),
            # lengths in minutes: "is 4" is anything from 4:00 to 4:59
            (T("duration", "is", 4), {"get-lucky", "mrs-robinson", "ms-jackson"}),
            (T("duration", "not", 4), set(self.stems) - {"get-lucky", "mrs-robinson", "ms-jackson"}),
            (T("duration", "gt", 5), {"hells-bells", "umi-says"}),
            (T("duration", "lt", 3.5), {"formation", "dont-stop"}),
            (T("duration", "range", 3.5, v2=4.1), {"ms-fat-booty", "mrs-robinson"}),
            (T("format", "not", "mp3"), {"hells-bells"}),
        ]
        bad = [(rule, want, got) for rule, want in table for got in [self.got(rule)] if got != want]
        self.assertEqual(bad, [], "\n".join(f"{r}: wanted {sorted(w)}, got {sorted(g)}" for r, w, g in bad))

    def test_all_any_and_counts(self):
        rules = [{"f": "genre", "op": "is", "v": "hip hop"}, {"f": "artist", "op": "not", "v": "mos def"}]
        self.assertEqual(self.got(*rules), {"ms-jackson"})
        self.assertEqual(self.got({"f": "genre", "op": "is", "v": "rock"}, {"f": "artist", "op": "is", "v": "beyonce"}, match="any"),
                         {"dont-stop", "formation"})
        # The editor shows how many songs each rule lets through, so it's clear which one leaves songs out.
        d = self.c.post("/api/smart-playlists/preview", json={"rules": rules, "ext": False}, headers=self.h).get_json()
        lib = len(server.ss_library()["songs"])
        self.assertEqual(d["per_rule"], [3, lib - 2])
        self.assertEqual(d["count"], 1)
        # Saved rules come back as they were typed, and the playlist is what the preview said.
        pl = self.c.post("/api/smart-playlists", json={"name": "Rap", "rules": rules + [{"f": "title", "op": "starts", "v": "Ms."}]}, headers=self.h).get_json()
        self.assertEqual(pl["rules"][2], {"f": "title", "op": "starts", "v": "Ms."})
        self.assertEqual({Path(r).stem for r in pl["rels"]}, {"ms-jackson"})
        again = self.c.get(f"/api/smart-playlists/{pl['id']}", headers=self.h).get_json()
        self.assertEqual(again["rules"], pl["rules"])

    def test_subgenres_and_related(self):
        T = lambda v, op="is", sub=True: dict(f="genre", op=op, v=v, sub=sub)
        self.assertEqual(self.got(T("rock", sub=False)), {"dont-stop"})
        self.assertEqual(self.got(T("rock")), {"dont-stop", "hells-bells"})            # Hard Rock is rock
        self.assertEqual(self.got(T("hard rock")), {"hells-bells"})                    # not the other way round
        self.assertEqual(self.got(T("rap", sub=False)), set())
        self.assertEqual(self.got(T("rap")), {"ms-jackson", "ms-fat-booty", "umi-says"})   # rap and hip hop are one family
        self.assertEqual(self.got(T("dance")), {"get-lucky"})                           # disco
        self.assertEqual(self.got(T("rock", "not")), self.stems - {"dont-stop", "hells-bells"})
        g = lambda x, q: server._smart_genre_in(server._smart_gkey(x), server._smart_gkey(q))
        for x, q in (("Alt Rock", "rock"), ("Shoegaze", "rock"), ("Boom Bap", "hip hop"), ("UK Drill", "hip-hop"), ("Melodic Death Metal", "metal"),
                     ("Liquid DnB", "electronic"), ("Outrun", "synthwave"), ("Indie Folk", "indie"), ("Post-Rock", "rock"), ("Neo Soul", "R&B"),
                     ("Xmas", "holiday"), ("Happy Hardcore", "electronic"), ("Latin Trap", "latin"), ("Lo-Fi Hip Hop", "lofi")):
            self.assertTrue(g(x, q), (x, q))
        for x, q in (("Rock", "alternative rock"), ("Trip Hop", "hip hop"), ("Happy Hardcore", "punk"), ("Hip Hop", "rock"), ("Soul", "neo soul")):
            self.assertFalse(g(x, q), (x, q))
        # Kept with the rule, for genre "is" and "is not" only; rules saved before stay as they were.
        pl, _ = server.smart_clean({"name": "T", "rules": [T("rock"), T("rock", "has"), dict(f="genre", op="is", v="rock"), dict(f="artist", op="is", v="x", sub=True)]})
        self.assertEqual([r.get("sub") for r in pl["rules"]], [True, None, False, None])

    def test_untagged_songs_take_their_artists_genres(self):
        server._artist_genres.update(data={}, waiting=set())
        server._artist_genres["queue"].clear()
        server.ARTIST_GENRES_FILE.unlink(missing_ok=True)
        self.settings(smart_artist_genres_online=False)
        rel = "st/ms-fat-booty.mp3"
        server.library_cache_data[rel]["genre"] = ""
        server.rebuild_in_memory_tree()
        self.assertIn("ms-fat-booty", self.got(dict(f="genre", op="is", v="hip hop")))      # Mos Def's other song says hip hop
        asked = []
        def online(name): asked.append(name); return ["Folk Rock", "Folk"] if name == "Simon & Garfunkel" else []
        with unittest.mock.patch.object(server, "_artist_genres_online", online):
            self.assertEqual(self.got(dict(f="genre", op="is", v="folk")), set())
            self.assertEqual(list(server._artist_genres["queue"]), [])                     # switched off: nothing asked
            self.settings(smart_artist_genres_online=True)
            self.assertEqual(self.got(dict(f="genre", op="is", v="folk")), set())         # asked in the background
            self.assertIn("Simon & Garfunkel", server._artist_genres["queue"])
            n = len(server._artist_genres["queue"])
            self.got(dict(f="genre", op="is", v="folk"))
            self.assertEqual(len(server._artist_genres["queue"]), n)                       # once
            server._artist_genres_work()
            self.assertIn("Simon & Garfunkel", asked)
            asked.clear()
            self.assertEqual(self.got(dict(f="genre", op="is", v="folk")), {"mrs-robinson"})
            self.assertEqual(self.got(dict(f="genre", op="is", v="rock", sub=True)), {"mrs-robinson", "dont-stop", "hells-bells"})
            self.assertNotIn("mrs-robinson", self.got(dict(f="genre", op="not", v="folk")))
            self.assertEqual(json.loads(server.ARTIST_GENRES_FILE.read_text())["simon and garfunkel"]["g"], ["Folk Rock", "Folk"])
            server._artist_genres["data"] = None                                           # read back from disk
            self.assertEqual(self.got(dict(f="genre", op="is", v="folk rock")), {"mrs-robinson"})
            self.assertEqual(asked, [])
        with unittest.mock.patch.object(server, "_mb_artist_id", lambda n: "mbid-1"), \
             unittest.mock.patch.object(server, "http_json", lambda url, **k: {"genres": [{"name": "folk", "count": 2}, {"name": "folk rock", "count": 5}]}):
            self.assertEqual(server._artist_genres_online("Simon & Garfunkel"), ["Folk Rock", "Folk"])
        with unittest.mock.patch.object(server, "_mb_artist_id", lambda n: "mbid-1"), \
             unittest.mock.patch.object(server, "http_json", lambda url, **k: {"genres": [], "tags": [{"name": "seen live", "count": 9}, {"name": "shoegaze", "count": 1}]}):
            self.assertEqual(server._artist_genres_online("Slowdive"), ["Shoegaze"])
        server._artist_genres.update(data={}, waiting=set())
        server.ARTIST_GENRES_FILE.unlink(missing_ok=True)
        self.settings(smart_artist_genres_online=True)

    @property
    def stems(self): return {Path(r).stem for r in self.SONGS}


class FakeStation:
    """A tiny radio station on 127.0.0.1: an ICY stream with song titles, a playlist, a redirect, a web page and HLS."""
    def __init__(self):
        import http.server
        outer = self
        self.hold = threading.Event()
        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def send(self, code, ctype, body=b"", extra=()):
                self.send_response(code); self.send_header("Content-Type", ctype)
                for k, v in extra: self.send_header(k, v)
                self.end_headers(); self.wfile.write(body)
            def do_GET(self):
                if self.path == "/live":
                    self.send_response(200); self.send_header("Content-Type", "audio/mpeg"); self.send_header("icy-metaint", "16")
                    self.send_header("icy-name", "Fake FM"); self.send_header("icy-genre", "Jazz"); self.end_headers()
                    meta = b"StreamTitle='Band - Tune';"
                    meta += b"\0" * (-len(meta) % 16)
                    self.wfile.write(b"A" * 16 + bytes([len(meta) // 16]) + meta + b"B" * 16 + b"\0"); self.wfile.flush()
                    outer.hold.wait(5)
                    self.wfile.write(b"C" * 16)
                elif self.path == "/list.pls": self.send(200, "audio/x-scpls", f"[playlist]\nFile1=http://127.0.0.1:{outer.port}/live\n".encode())
                elif self.path == "/moved": self.send(302, "text/html", extra=[("Location", "/live")])
                elif self.path == "/page": self.send(200, "text/html", b"<html></html>")
                elif self.path == "/hls.m3u8": self.send(200, "application/vnd.apple.mpegurl", b"#EXTM3U\n#EXT-X-VERSION:3\n")
                else: self.send(404, "text/plain")
        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
    def url(self, path): return f"http://127.0.0.1:{self.port}{path}"
    def stop(self): self.hold.set(); self.srv.shutdown(); self.srv.server_close()


class TestRadio(Social):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.st = FakeStation()

    @classmethod
    def tearDownClass(cls):
        cls.st.stop()

    def setUp(self):
        super().setUp()
        self.st.hold.clear()
        self.ha = self.user("radmin")
        with server.users_lock: server.users_data["radmin"]["is_admin"] = True
        self.hl = self.user("listener")

    def tearDown(self):
        self.st.hold.set()

    def test_stations_for_everyone_and_song_titles(self):
        r = self.c.post("/api/radio/check", json={"url": self.st.url("/list.pls"), "shared": True}, headers=self.ha).get_json()
        self.assertEqual((r["name"], r["genre"], r["type"], r["titles"]), ("Fake FM", "Jazz", "audio/mpeg", True))
        st = self.c.post("/api/radio", json={"name": "Fake FM", "url": self.st.url("/list.pls"), "shared": True}, headers=self.ha).get_json()
        self.assertTrue(st["id"].startswith("s") and st["shared"] and st["editable"], st)
        # Listeners see it (without its address) and can't change it.
        got = self.c.get("/api/radio", headers=self.hl).get_json()
        mine = next(s for s in got["stations"] if s["id"] == st["id"])
        self.assertNotIn("url", mine)
        self.assertFalse(mine["editable"] or got["can_share"])
        self.assertTrue(got["can_add"])
        self.assertEqual(self.c.post(f"/api/radio/{st['id']}", json={"name": "Mine now"}, headers=self.hl).status_code, 403)
        self.assertEqual(self.c.delete(f"/api/radio/{st['id']}", headers=self.hl).status_code, 403)
        self.assertEqual(self.c.post("/api/radio", json={"name": "X", "url": self.st.url("/live"), "shared": True}, headers=self.hl).status_code, 400)
        # The relay: audio without the title blocks, and the title read out while it plays.
        r = self.c.get(f"/api/radio/{st['id']}/stream", headers=self.hl)
        self.assertEqual((r.status_code, r.mimetype, r.headers["Cache-Control"]), (200, "audio/mpeg", "no-store"))
        it = iter(r.response)
        head = b""
        while len(head) < 32: head += next(it)
        self.assertEqual(head, b"A" * 16 + b"B" * 16)
        now = self.c.get(f"/api/radio/{st['id']}/now", headers=self.hl).get_json()
        self.assertEqual((now["title"], now["artist"], now["song"]), ("Band - Tune", "Band", "Tune"))
        self.st.hold.set()
        self.assertEqual(b"".join(it), b"C" * 16)
        r.close()
        self.assertEqual(self.c.get(f"/api/radio/{st['id']}/now", headers=self.hl).get_json()["title"], "")   # nobody's listening: unknown
        # Redirects are followed; editing; signed out on an open server it still plays.
        self.assertEqual(self.c.post(f"/api/radio/{st['id']}", json={"url": self.st.url("/moved"), "name": "Moved FM"}, headers=self.ha).get_json()["name"], "Moved FM")
        anon = server.app.test_client()
        self.assertEqual(anon.get(f"/api/radio/{st['id']}/stream").get_data()[:16], b"A" * 16)
        # Subsonic apps get the server's relay for it, not the station's own address (admins get the address to edit).
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.hl).get_json()["password"]
        q = {"u": "listener", "p": pw, "v": "1.16.1", "c": "t", "f": "json"}
        got = self.c.get("/rest/getInternetRadioStations", query_string=q).get_json()["subsonic-response"]["internetRadioStations"]["internetRadioStation"]
        relay = next(s["streamUrl"] for s in got if s["id"] == st["id"])
        self.assertNotIn(self.st.url(""), relay)
        self.assertIn("/rest/axdioRadioStream?id=" + st["id"], relay)
        self.assertEqual(self.c.get("/" + relay.split("/", 3)[3]).get_data()[:16], b"A" * 16)
        bad = self.c.get("/rest/axdioRadioStream", query_string={**q, "p": "wrong", "id": st["id"]}).get_json()["subsonic-response"]
        self.assertEqual(bad["error"]["code"], 40)
        self.assertEqual(self.c.get("/rest/axdioRadioStream", query_string={**q, "id": "s0000000000"}).get_json()["subsonic-response"]["error"]["code"], 70)
        # In backups, and restored with the settings.
        payload = server.backup_payload()
        self.assertEqual([s["id"] for s in payload["radio_stations"]], [s["id"] for s in server.radio_shared()])
        self.assertTrue(self.c.delete(f"/api/radio/{st['id']}", headers=self.ha).get_json()["deleted"])
        self.assertEqual(self.c.get(f"/api/radio/{st['id']}/stream", headers=self.hl).status_code, 404)
        with server.app.test_request_context(): server.restore_backup(payload, ["settings"], "a test")
        self.assertIn(st["id"], [s["id"] for s in server.radio_shared()])
        self.c.delete(f"/api/radio/{st['id']}", headers=self.ha)

    def test_listeners_own_stations_stay_on_the_internet(self):
        # A listener's station can't point into the server's own network…
        for path in ("/api/radio/check", "/api/radio"):
            r = self.c.post(path, json={"name": "Sneaky", "url": self.st.url("/live")}, headers=self.hl)
            self.assertEqual(r.status_code, 400)
            self.assertIn("private network", r.get_json()["error"])
        for url in ("ftp://example.com/x", "javascript:alert(1)", "http://", "http://exa mple.com/"):
            self.assertEqual(self.c.post("/api/radio", json={"name": "Bad", "url": url}, headers=self.hl).status_code, 400, url)
        self.assertFalse(server._radio_addr_ok("10.0.0.2", False) or server._radio_addr_ok("::ffff:127.0.0.1", False) or server._radio_addr_ok("169.254.169.254", False))
        self.assertTrue(server._radio_addr_ok("1.1.1.1", False) and server._radio_addr_ok("10.0.0.2", True))
        # …but on the internet it works (the fake station stands in for one here).
        with unittest.mock.patch.object(server, "_radio_addr_ok", lambda ip, allow: True):
            for path, msg in (("/page", "web page"), ("/hls.m3u8", "HLS"), ("/nothing", "no stream")):
                r = self.c.post("/api/radio", json={"name": "X", "url": self.st.url(path)}, headers=self.hl)
                self.assertIn(msg, r.get_json()["error"], path)
            st = self.c.post("/api/radio", json={"name": "Own FM", "url": self.st.url("/live"), "homepage": "https://example.com"}, headers=self.hl).get_json()
            self.assertTrue(st["id"].startswith("u") and st["editable"] and not st["shared"])
            self.assertEqual(st["url"], self.st.url("/live"))
            self.st.hold.set()
            self.assertEqual(self.c.get(f"/api/radio/{st['id']}/stream", headers=self.hl).get_data(), b"A" * 16 + b"B" * 16 + b"C" * 16)
            # Only theirs: others don't see it or play it.
            other = self.user("stranger")
            self.assertNotIn(st["id"], [s["id"] for s in self.c.get("/api/radio", headers=other).get_json()["stations"]])
            self.assertEqual(self.c.get(f"/api/radio/{st['id']}/stream", headers=other).status_code, 404)
            self.assertEqual(self.c.get(f"/api/radio/{st['id']}/now", headers=other).status_code, 404)
            # A few devices at once at most.
            with server._radio_lock: server._radio_by["listener"] += 3
            try: self.assertEqual(self.c.get(f"/api/radio/{st['id']}/stream", headers=self.hl).status_code, 429)
            finally:
                with server._radio_lock: server._radio_by["listener"] -= 3
        # In the account's data export.
        exp = json.loads(self.c.get("/api/user/export", headers=self.hl).data)
        self.assertEqual([s["name"] for s in exp["account"]["radio_stations"]], ["Own FM"])
        # Subsonic apps: list, add, change and remove.
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.hl).get_json()["password"]
        call = lambda m, **p: self.c.get(f"/rest/{m}", query_string={"u": "listener", "p": pw, "v": "1.16.1", "c": "t", "f": "json", **p}).get_json()["subsonic-response"]
        got = call("getInternetRadioStations")["internetRadioStations"]["internetRadioStation"]
        self.assertEqual([(s["name"], s["streamUrl"], s["homePageUrl"]) for s in got if s["id"] == st["id"]], [("Own FM", self.st.url("/live"), "https://example.com")])
        self.assertEqual(call("createInternetRadioStation", streamUrl="https://radio.example.com/live.mp3", name="App FM")["status"], "ok")
        app_fm = next(s for s in call("getInternetRadioStations")["internetRadioStations"]["internetRadioStation"] if s["name"] == "App FM")
        self.assertTrue(app_fm["id"].startswith("u"))
        call("updateInternetRadioStation", id=app_fm["id"], streamUrl="https://radio.example.com/hi.mp3", name="App FM HQ")
        self.assertIn(("App FM HQ", "https://radio.example.com/hi.mp3"), [(s["name"], s["streamUrl"]) for s in call("getInternetRadioStations")["internetRadioStations"]["internetRadioStation"]])
        self.assertEqual(call("createInternetRadioStation", streamUrl="nope", name="x")["status"], "failed")
        call("deleteInternetRadioStation", id=app_fm["id"])
        self.assertNotIn(app_fm["id"], [s["id"] for s in call("getInternetRadioStations")["internetRadioStations"]["internetRadioStation"]])
        self.assertTrue(self.c.delete(f"/api/radio/{st['id']}", headers=self.hl).get_json()["deleted"])

    def test_switches_and_private_server(self):
        self.assertEqual(self.c.get("/radio").status_code, 200)   # the player's Radio page
        try:
            self.settings(radio_user_stations=False)
            self.assertFalse(self.c.get("/api/radio", headers=self.hl).get_json()["can_add"])
            r = self.c.post("/api/radio", json={"name": "X", "url": "https://radio.example.com/a.mp3"}, headers=self.hl)
            self.assertIn("turned off", r.get_json()["error"])
            self.assertEqual(self.c.post("/api/radio", json={"name": "X", "url": "https://radio.example.com/a.mp3"}).status_code, 400)   # signed out
            self.settings(radio_user_stations=True, feature_radio=False)
            self.assertEqual(self.c.get("/api/radio", headers=self.hl).status_code, 403)
            self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["radio"])
            self.settings(feature_radio=True, require_login=True)
            self.assertEqual(server.app.test_client().get("/api/radio").status_code, 401)
        finally:
            self.settings(feature_radio=True, require_login=False, radio_user_stations=True)
        self.assertTrue(self.c.get("/api/branding").get_json()["settings"]["features"]["radio"])


class TestAudiobooks(Social):
    """Books: which songs are books, their chapters, where each listener is in them, and Subsonic bookmarks."""
    def setUp(self):
        super().setUp()
        self.h = self.user("bookworm")
        self.one, self.two = self.rel("Opening"), self.rel("Second Song")
        self.saved = {r: dict(server.library_cache_data[r]) for r in (self.one, self.two)}

    def tearDown(self):
        for r, e in self.saved.items(): server.library_cache_data[r] = e
        self.settings(feature_books=True, book_folders=server.SCHEMA_DEFAULTS["book_folders"], book_genres=server.SCHEMA_DEFAULTS["book_genres"], require_login=False)
        server.rebuild_in_memory_tree()

    def tree_track(self, rel):
        return next(t for a in server.cached_prebuilt_tree for al in a["albums"] for t in al["tracks"] if t["rel_path"] == rel)

    def test_what_makes_a_book(self):
        rules = {"folders": {"audiobooks", "hörbücher"}, "genres": {"audiobook", "podcast"}}
        self.assertTrue(server.is_book("Some/Thing.M4B", {}, rules))
        self.assertTrue(server.is_book("Music/AudioBooks/Author/Book/01.mp3", {}, rules))                  # any depth, any case
        self.assertTrue(server.is_book("Hörbücher/x.mp3", {}, rules))
        self.assertTrue(server.is_book("x/y.mp3", {"genre": "Fiction; Audiobook"}, rules))
        self.assertFalse(server.is_book("x/Audiobooks.mp3", {"genre": "Rock"}, rules))                       # a file's own name isn't a folder
        self.assertFalse(server.is_book("x/y.mp3", {"genre": "Audiobooks of the 80s"}, rules))
        self.assertFalse(server.is_book("Audiobooks/y.mp3", {}, None))
        self.assertIn(".m4b", server.AUDIO_TYPES)
        # The admin's genres: changing them re-marks the library at once, and the apps get the new index.
        server.library_cache_data[self.one]["genre"] = "Spoken Word"
        server.rebuild_in_memory_tree()
        self.assertNotIn("book", self.tree_track(self.one))
        admin = self.admin()
        v0 = server.library_version
        r = admin.post("/api/admin/v2/config", json={"values": {"book_genres": "Audiobook, Spoken word"}})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(self.tree_track(self.one)["book"])
        self.assertNotIn("book", self.tree_track(self.two))
        self.assertNotEqual(server.library_version, v0)
        lib = self.c.get("/api/library/cache").get_json()
        self.assertTrue(any(t.get("book") for a in lib["library"] for al in a["albums"] for t in al["tracks"]))
        self.assertTrue(lib["settings"]["features"]["books"])
        # Turned off: no books, and the API says so.
        admin.post("/api/admin/v2/config", json={"values": {"feature_books": False}})
        self.assertNotIn("book", self.tree_track(self.one))
        self.assertFalse(self.c.get("/api/library/cache").get_json()["settings"]["features"]["books"])
        for path in ("/api/books", "/api/books/chapters?rel=x"):
            self.assertEqual(self.c.get(path, headers=self.h).status_code, 403)
        self.assertEqual(self.c.post("/api/books/progress", json={"rel": self.one, "pos": 5}, headers=self.h).status_code, 403)

    def make(self, name, *args, meta=None):
        d = TMP / "books"; d.mkdir(exist_ok=True)
        f = d / name
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=30"]
        if meta:
            (d / "meta.txt").write_text(meta)
            cmd += ["-i", str(d / "meta.txt"), "-map_metadata", "1", "-map_chapters", "1"]
        subprocess.run(cmd + list(args) + [str(f)], check=True)
        return f

    def test_chapters(self):
        meta = ";FFMETADATA1\n" + "".join(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={s}\nEND={e}\ntitle={t}\n" for s, e, t in
                                          ((0, 8000, "Opening"), (8000, 20000, "The Middle"), (20000, 30000, "")))
        m4b = self.make("book.m4b", "-c:a", "aac", meta=meta)
        self.assertEqual(server.read_chapters(m4b), [{"start": 0.0, "title": "Opening"}, {"start": 8.0, "title": "The Middle"}, {"start": 20.0, "title": "Chapter 3"}])
        # MP3 chapter frames and Vorbis CHAPTERxxx comments, also without ffprobe (read with mutagen then).
        from mutagen.id3 import ID3, CHAP, TIT2, CTOC, CTOCFlags
        mp3 = self.make("book.mp3")
        tags = ID3(str(mp3))
        tags.add(CTOC(element_id="toc", flags=CTOCFlags.TOP_LEVEL | CTOCFlags.ORDERED, child_element_ids=["c1", "c2"], sub_frames=[]))
        tags.add(CHAP(element_id="c1", start_time=0, end_time=12000, sub_frames=[TIT2(text=["Part One"])]))
        tags.add(CHAP(element_id="c2", start_time=12000, end_time=30000, sub_frames=[TIT2(text=["Part Two"])]))
        tags.save()
        flac = self.make("book.flac", "-metadata", "CHAPTER001=00:00:02.000", "-metadata", "CHAPTER001NAME=Late start",
                         "-metadata", "CHAPTER002=00:00:15.500", "-metadata", "CHAPTER002NAME=Second")
        want_mp3 = [{"start": 0.0, "title": "Part One"}, {"start": 12.0, "title": "Part Two"}]
        want_flac = [{"start": 0, "title": "Chapter 1"}, {"start": 2.0, "title": "Late start"}, {"start": 15.5, "title": "Second"}]   # a start is added
        self.assertEqual(server.read_chapters(mp3), want_mp3)
        with unittest.mock.patch.object(server.shutil, "which", lambda name: None):
            self.assertEqual(server.read_chapters(mp3), want_mp3)
            self.assertEqual(server.read_chapters(flac), want_flac)
        # A cue sheet next to the file (one that lists several files: only this file's tracks count).
        wav = self.make("talk.wav")
        (wav.parent / "talks.cue").write_text('TITLE "Talks"\nFILE "other.wav" WAVE\n  TRACK 01 AUDIO\n    TITLE "Not this"\n    INDEX 01 00:00:00\n'
                                              'FILE "talk.wav" WAVE\n  TRACK 02 AUDIO\n    TITLE "Hello"\n    INDEX 01 00:00:00\n'
                                              '  TRACK 03 AUDIO\n    TITLE "Questions"\n    INDEX 01 00:21:37\n', encoding="utf-8")
        self.assertEqual(server.read_chapters(wav), [{"start": 0.0, "title": "Hello"}, {"start": 21.493, "title": "Questions"}])
        self.assertEqual(server._tidy_chapters([(0, "Only one")]), [])                        # one chapter is just the file
        self.assertEqual(server._tidy_chapters([(0, "a"), (0.4, "b"), (50, "c"), (99, "past the end")], duration=60),
                         [{"start": 0, "title": "a"}, {"start": 50, "title": "c"}])
        # Through the API: a song without chapters, and paths that aren't songs here.
        self.assertEqual(self.c.get("/api/books/chapters", query_string={"rel": self.one}, headers=self.h).get_json(), {"chapters": []})
        self.assertEqual(self.c.get("/api/books/chapters", query_string={"rel": "../config/settings.json"}, headers=self.h).status_code, 404)
        self.assertEqual(self.c.get("/api/books/chapters", query_string={"rel": "@ytm/abc"}, headers=self.h).get_json(), {"chapters": []})

    def test_where_each_listener_is(self):
        post = lambda d, h=self.h: self.c.post("/api/books/progress", json=d, headers=h)
        r = post({"rel": self.one, "pos": 4.25, "dur": 12})
        self.assertEqual(r.status_code, 200, r.get_json())
        e = r.get_json()["progress"][self.one]
        self.assertEqual((e["pos"], e["dur"], e.get("done")), (4.2, 12.0, None))
        # Several at once; near the end counts as finished; a later position keeps the length.
        r = post({"items": [{"rel": self.one, "pos": 11.5}, {"rel": self.two, "pos": 3, "dur": 9.5, "done": False}]}).get_json()["progress"]
        self.assertTrue(r[self.one]["done"])
        self.assertEqual(r[self.one]["dur"], 12.0)
        got = self.c.get("/api/books", headers=self.h).get_json()
        self.assertTrue(got["signed_in"])
        self.assertEqual(set(got["progress"]), {self.one, self.two})
        # Each listener's own; start over clears it; it's in their data export.
        other = self.user("otherreader")
        self.assertEqual(self.c.get("/api/books", headers=other).get_json()["progress"], {})
        post({"rel": self.two, "clear": True})
        self.assertNotIn(self.two, self.c.get("/api/books", headers=self.h).get_json()["progress"])
        export = json.loads(self.c.get("/api/user/export", headers=self.h).data)["account"]
        self.assertEqual(export["book_progress"][self.one]["pos"], 11.5)
        # Only songs in the library, and real numbers.
        for bad in ({"rel": "nope.mp3", "pos": 1}, {"rel": "../x", "pos": 1}, {"rel": "@ytm/abc", "pos": 1}):
            self.assertEqual(post(bad).status_code, 400, bad)
        self.assertEqual(self.c.post("/api/books/progress", data='{"rel": "%s", "pos": NaN}' % self.one, content_type="application/json", headers=self.h).status_code, 400)
        self.assertEqual(post({"rel": self.one, "pos": "soon"}).status_code, 400)
        # Signed out: kept on the device (the API needs an account); a private server keeps it all behind sign-in.
        anon = server.app.test_client()
        self.assertEqual(anon.post("/api/books/progress", json={"rel": self.one, "pos": 1}).status_code, 401)
        self.assertEqual(anon.get("/api/books").get_json(), {"signed_in": False, "progress": {}})
        self.settings(require_login=True)
        self.assertEqual(anon.get("/api/books").status_code, 401)
        self.assertEqual(anon.get("/api/books/chapters", query_string={"rel": self.one}).status_code, 401)
        self.settings(require_login=False)
        # The oldest go once there are too many.
        with unittest.mock.patch.object(server, "BOOK_PROGRESS_MAX", 1):
            post({"rel": self.two, "pos": 2})
        self.assertEqual(list(self.c.get("/api/books", headers=self.h).get_json()["progress"]), [self.two])

    def test_subsonic_bookmarks(self):
        self.settings(book_folders="Test Artist")
        server.rebuild_in_memory_tree()
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.h).get_json()["password"]
        call = lambda m, **p: self.c.get(f"/rest/{m}", query_string={"u": "bookworm", "p": pw, "v": "1.16.1", "c": "t", "f": "json", **p}).get_json()["subsonic-response"]
        lib = server.ss_library()
        sid = lib["by_rel"][self.one]
        self.assertEqual(call("getBookmarks")["bookmarks"]["bookmark"], [])
        self.assertEqual(call("createBookmark", id=sid, position=5500)["status"], "ok")
        marks = call("getBookmarks")["bookmarks"]["bookmark"]
        self.assertEqual((len(marks), marks[0]["position"], marks[0]["entry"]["id"]), (1, 5500, sid))
        song = call("getSong", id=sid)["song"]
        self.assertEqual((song["type"], song["bookmarkPosition"]), ("audiobook", 5500))
        self.assertEqual(call("getSong", id=lib["by_rel"][self.rel("Something Else")])["song"]["type"], "music")
        # The web player sees the same place.
        self.assertEqual(self.c.get("/api/books", headers=self.h).get_json()["progress"][self.one]["pos"], 5.5)
        self.assertEqual(call("deleteBookmark", id=sid)["status"], "ok")
        self.assertEqual(call("getBookmarks")["bookmarks"]["bookmark"], [])
        self.assertEqual(call("createBookmark", id="tr-nope", position=1)["error"]["code"], 70)
        self.assertEqual(call("createBookmark", id=sid)["error"]["code"], 10)
        self.assertEqual(call("createBookmark", id=sid, position="x")["error"]["code"], 0)
        self.assertIn("milliseconds", call("createBookmark", id=sid, position="9" * 400)["error"]["message"])

    def test_books_page(self):
        r = self.c.get("/books")
        self.assertEqual(r.status_code, 200)
        self.assertIn(b"<html", r.data.lower())


class TestExternalBadge(Base):
    """The External label on songs from library sources: an admin setting, off by default."""
    def test_setting(self):
        feats = lambda: self.c.get("/api/branding").get_json()["settings"]["features"]
        self.assertFalse(feats()["ext_badge"])                      # off unless an admin turns it on
        admin = self.admin()
        conf = admin.get("/api/admin/v2/config").get_json()
        lib = next(s for s in conf["schema"] if s["id"] == "library")
        field = next(f for f in lib["fields"] if f["key"] == "external_badge")
        self.assertEqual((field["type"], field["default"]), ("bool", False))
        self.assertFalse(conf["values"]["external_badge"])
        try:
            r = admin.post("/api/admin/v2/config", json={"values": {"external_badge": True}})
            self.assertEqual(r.get_json()["changed"], ["external_badge"])
            self.assertTrue(feats()["ext_badge"])
        finally:
            self.settings(external_badge=False)
        self.assertFalse(feats()["ext_badge"])


class TestSmartEverydayPlaylists(Social):
    """Playlists people actually make, on tags as real libraries have them: each case here was wrong or empty once."""
    SONGS = {
        "ev/nightcall.mp3": dict(title="Vampires", artist="The Midnight", album="Endless Summer", genre="Synthwave", date="2016", duration=216.0),
        "ev/silent.mp3": dict(title="Silent Night 1985", artist="Various Artists", album="Neon Nights", genre="Synthwave", date="2019", duration=203.0),
        "ev/jingle.mp3": dict(title="Neon Drive", artist="Various Artists", album="A Synthwave Christmas", genre="Synthwave", date="2019", duration=254.0),
        "ev/last-christmas.mp3": dict(title="Last Christmas", artist="Wham!", album="Last Christmas", genre="Pop", date="1984", duration=280.0),
        "ev/holiday.mp3": dict(title="Holiday", artist="Madonna", album="Madonna", genre="Pop", date="1983", duration=370.0),
        "ev/forgot.mp3": dict(title="Forgot About Dre (feat. Eminem)", artist="Dr. Dre", album="2001", genre="Rap", date="1999", duration=222.0),
        "ev/next.mp3": dict(title="The Next Episode", artist="Dr. Dre", album="2001", genre="Rap", date="1999", duration=161.0),
        "ev/vivien.mp3": dict(title="Vivien [with Chino Moreno]", artist="Crosses", album="Goodnight", genre="Witch House", date="2022", duration=222.0),
        "ev/live.mp3": dict(title="Intro (Live)", artist="Crosses", album="Goodnight", genre="Witch House", date="2022", duration=60.0),
        "ev/feather.mp3": dict(title="Feather", artist="Nujabes", album="Modal Soul", genre="Jazz Hop", date="2005", duration=180.0),
        "ev/kerala.mp3": dict(title="Kerala", artist="Bonobo", album="Migration", genre="Downtempo", date="2017", duration=230.0),
        "ev/gallowdance.mp3": dict(title="Gallowdance", artist="Lebanon Hanover", album="Tomb for Two", genre="Cold Wave", date="2013", duration=260.0),
        "ev/shadowplay.mp3": dict(title="Shadowplay", artist="Joy Division", album="Unknown Pleasures", genre="Post-Punk", date="1979", duration=183.0),
        "ev/karma.mp3": dict(title="Karma Police", artist="Radiohead", album="OK Computer", genre="Alternative", date="1997", duration=262.0),
    }

    def setUp(self):
        super().setUp()
        self.h = self.user("everyday")
        for rel, d in self.SONGS.items():
            server.library_cache_data[rel] = dict(d, mtime=time.time() - 86400, track_number="1")
        server.rebuild_in_memory_tree()

    def tearDown(self):
        for rel in self.SONGS: server.library_cache_data.pop(rel, None)
        server.rebuild_in_memory_tree()

    def got(self, *rules, match="all"):
        pl, err = server.smart_clean({"name": "T", "rules": list(rules), "match": match, "ext": False})
        self.assertIsNone(err, rules)
        return {Path(x).stem for x in server.smart_songs("everyday", pl) if x in self.SONGS}

    def test_featured_artists_in_titles(self):
        A = lambda op, v: dict(f="artist", op=op, v=v)
        self.assertEqual(self.got(A("not", "Eminem"), A("is", "Dr. Dre")), {"next"})           # "(feat. Eminem)" is Eminem's too
        self.assertEqual(self.got(A("is", "eminem")), {"forgot"})
        self.assertEqual(self.got(A("is", "Chino Moreno")), {"vivien"})                         # "[with Chino Moreno]"
        self.assertEqual(self.got(A("is", "Live")), set())                                      # "(Live)" credits nobody

    def test_christmas_songs_by_title_and_album(self):
        G = lambda op, v, sub=True: dict(f="genre", op=op, v=v, sub=sub)
        self.assertEqual(self.got(G("is", "synthwave"), G("not", "christmas")), {"nightcall"})  # a carol, a Christmas album: out
        self.assertEqual(self.got(G("is", "christmas")), {"silent", "jingle", "last-christmas"})
        self.assertEqual(self.got(G("is", "holiday")), {"silent", "jingle", "last-christmas"})  # Madonna's Holiday isn't one
        self.assertEqual(self.got(G("is", "christmas", sub=False)), set())                      # off: only the tag counts

    def test_mood_and_family_genres(self):
        G = lambda v: dict(f="genre", op="is", v=v, sub=True)
        self.assertEqual(self.got(G("chill")), {"feather", "kerala"})                           # Jazz Hop, Downtempo
        self.assertEqual(self.got(G("chillout")), {"feather", "kerala"})
        self.assertEqual(self.got(G("lofi")), {"feather"})                                      # jazz hop = jazzhop
        self.assertEqual(self.got(G("goth")), {"gallowdance", "vivien", "live"})                # cold wave = coldwave; witch house
        self.assertEqual(self.got(G("post punk")), {"gallowdance", "shadowplay"})
        self.assertTrue({"shadowplay", "karma"} <= self.got(G("rock")))                        # post-punk and plain "Alternative"
        self.assertEqual(self.got(dict(G("chill"), sub=False)), set())


class TestSmartSimilar(Social):
    """"Similar to" rules: the artists people who listen to the named ones also play (ListenBrainz, Last.fm), kept for a
    week, or the server's own relations when the lookup is off or finds nothing; songs by them, in the library and from
    External sources."""
    def setUp(self):
        super().setUp()
        self.h = self.user("alike")
        self.one, self.two, self.three = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.reset()
        self.asked = []
        self.answers = {"seed band": [("Other Artist", 1.0), ("Nobody Here", 0.8)], "test artist": [("Other Artist", 1.0)],
                        "other artist": [("Test Artist", 1.0)]}
        def online(name):
            self.asked.append(name)
            return self.answers.get(server._smart_words(name))
        self.patch = unittest.mock.patch.object(server, "_similar_online", online)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.settings(smart_similar_online=True)
        self.reset()

    def reset(self):
        server._similar["data"] = None
        server.SIMILAR_FILE.unlink(missing_ok=True)

    def rels(self, *rules, **d):
        r = self.c.post("/api/smart-playlists/preview", json={"rules": list(rules), "ext": False, **d}, headers=self.h)
        self.assertEqual(r.status_code, 200, r.get_json())
        r = self.c.post("/api/smart-playlists", json={"name": "Alike", "rules": list(rules), "ext": False, **d}, headers=self.h)
        self.assertEqual(r.status_code, 200, r.get_json())
        return set(r.get_json()["rels"])

    def test_rule_is_checked(self):
        pl, err = server.smart_clean({"name": "T", "rules": [{"f": "similar", "op": "is", "v": " Deftones ", "n": 30}]})
        self.assertEqual(pl["rules"], [{"f": "similar", "op": "is", "v": "Deftones", "n": 25, "self": True}])
        pl, _ = server.smart_clean({"name": "T", "rules": [{"f": "similar", "op": "not", "v": "X", "n": 400, "self": False}]})
        self.assertEqual((pl["rules"][0]["n"], pl["rules"][0]["self"]), (50, False))
        self.assertEqual(server.smart_clean({"name": "T", "rules": [{"f": "similar", "op": "is", "v": ""}]})[1], "Fill in every rule (or take out the empty ones).")
        self.assertEqual(server.smart_clean({"name": "T", "rules": [{"f": "similar", "op": "gt", "v": "X"}]})[1], "One of the rules isn't something Axdio knows.")
        self.assertEqual(server.smart_clean({"name": "T", "rules": [{"f": "similar", "op": "is", "v": "X", "n": "lots"}]})[1], "Use a number in every number rule.")

    def test_side_projects(self):
        side = {"test artist": ["Side Band", "Other Artist"]}
        asked = []
        def online(name): asked.append(name); return side.get(server._smart_words(name), [])
        sim = lambda v, **k: dict(f="similar", op="is", v=v, n=10, **k)
        prev = lambda *rules: set(self.c.post("/api/smart-playlists/preview", json={"rules": list(rules), "ext": False}, headers=self.h).get_json()["rels"])
        self.answers = {}
        with unittest.mock.patch.object(server, "_side_projects_online", online), unittest.mock.patch.object(server, "_similar_local", lambda n: []):
            self.assertEqual(prev(sim("Test Artist")), {self.one, self.two})                     # off: them only (nothing similar)
            self.assertEqual(asked, [])
            self.assertEqual(prev(sim("Test Artist", side=True)), {self.one, self.two, self.three})
            r = self.c.post("/api/smart-playlists/preview", json={"rules": [sim("Test Artist", side=True)], "ext": False}, headers=self.h).get_json()
            self.assertEqual(r["similar"]["0"]["side"], ["Other Artist"])                       # the ones with songs here
            self.assertEqual(r["similar"]["0"]["count"], 0)                                     # side projects aren't "similar"
            self.assertEqual(asked, ["Test Artist"])                                            # kept, not asked again
            self.assertEqual(json.loads(server.SIMILAR_FILE.read_text())["side:test artist"]["names"], ["Side Band", "Other Artist"])
            pl, _ = server.smart_clean({"name": "T", "rules": [sim("X", side=True), dict(sim("X", side=True), op="not")]})
            self.assertEqual([r.get("side") for r in pl["rules"]], [True, None])                # "not like" has no side projects
            self.settings(smart_similar_online=False)
            self.assertEqual(server.side_project_names("Someone Else"), [])
            self.assertEqual(asked, ["Test Artist"])
        # MusicBrainz: a band's members' other bands and the members themselves; "†††" is filed as Crosses.
        rels = {"band": ([{"type": "member of band", "direction": "backward", "artist": {"id": "m1", "name": "Chino Moreno"}},
                          {"type": "member of band", "direction": "backward", "ended": True, "artist": {"id": "m2", "name": "Old Member"}}], "Group"),
                "m1": ([{"type": "member of band", "direction": "forward", "artist": {"id": "x", "name": "†††", "sort-name": "Crosses"}},
                        {"type": "member of band", "direction": "forward", "artist": {"id": "band", "name": "Deftones"}}], "Person"),
                "m2": ([{"type": "member of band", "direction": "forward", "artist": {"id": "y", "name": "Quicksand"}}], "Person")}
        with unittest.mock.patch.object(server, "_mb_artist_id", lambda n: "band"), unittest.mock.patch.object(server, "_mb_artist_rels", rels.get):
            self.assertEqual(server._side_projects_online("Deftones"), ["Crosses", "Chino Moreno", "Quicksand", "Old Member"])

    def test_songs_by_similar_artists(self):
        sim = lambda v, **k: dict(f="similar", op="is", v=v, **k)
        self.assertEqual(self.rels(sim("Test Artist")), {self.one, self.two, self.three})          # them and who's like them
        self.assertEqual(self.rels(sim("test artist", self=False)), {self.three})                   # spelling doesn't matter
        self.assertEqual(self.rels(sim("Seed Band")), {self.three})                                  # an artist the library lacks
        self.assertEqual(self.rels(dict(sim("Seed Band"), op="not")), {self.one, self.two})
        self.assertEqual(self.rels(sim("Test Artist"), {"f": "artist", "op": "not", "v": "Test Artist"}), {self.three})
        self.assertEqual(self.rels(sim("Seed Band, Other Artist", self=False)), {self.one, self.two})   # two artists, not them
        self.assertEqual(self.rels(sim("Unknown Act")), set())                                      # no answer, nothing related here
        # Kept: the same names aren't asked again, also after a restart (on disk); the saved rule stays as typed.
        self.assertEqual(sorted(set(self.asked)), ["Other Artist", "Seed Band", "Test Artist", "Unknown Act"])
        n = len(self.asked)
        server._similar["data"] = None
        self.rels(sim("Test Artist"))
        self.assertEqual(len(self.asked), n)
        saved = json.loads(server.SIMILAR_FILE.read_text())
        self.assertEqual(saved["seed band"]["names"], ["Other Artist", "Nobody Here"])
        self.assertFalse(saved["unknown act"]["ok"])
        mine = self.c.get("/api/smart-playlists", headers=self.h).get_json()["playlists"]
        self.assertIn([{"f": "similar", "op": "is", "v": "Test Artist", "n": 25, "self": True}], [p["rules"] for p in mine])
        self.assertTrue(all(set(r) == {"f", "op", "v", "n", "self"} for p in mine for r in p["rules"] if r["f"] == "similar"))
        # A failed look is tried again after an hour; the last good answer stays while the services are away.
        saved["seed band"]["t"] -= server.SIMILAR_TTL + 1
        server.SIMILAR_FILE.write_text(json.dumps(saved)); server._similar["data"] = None
        self.answers["seed band"] = None
        self.assertEqual(self.rels(sim("Seed Band")), {self.three})
        self.assertEqual(self.asked[-1], "Seed Band")

    def test_lookup_off_uses_the_servers_own_relations(self):
        self.settings(smart_similar_online=False)
        with unittest.mock.patch.object(server, "_similar_local", lambda name: ["Other Artist"] if server._smart_words(name) == "test artist" else []):
            self.assertEqual(self.rels({"f": "similar", "op": "is", "v": "Test Artist", "self": False}), {self.three})
            self.assertEqual(self.rels({"f": "similar", "op": "is", "v": "Seed Band"}), set())
        self.assertEqual(self.asked, [])                                                            # nothing left the server
        self.assertFalse(server.SIMILAR_FILE.exists())

    def test_preview_says_who_is_in(self):
        r = self.c.post("/api/smart-playlists/preview", headers=self.h, json={"rules": [{"f": "similar", "op": "is", "v": "Seed Band"},
                                                                                       {"f": "genre", "op": "not", "v": "Polka"}]}).get_json()
        self.assertEqual(r["count"], 1)
        self.assertEqual(r["similar"], {"0": {"from": "listenbrainz", "count": 2, "here_count": 1, "here": ["Other Artist"], "others": ["Nobody Here"]}})

    def test_online_answers_are_merged(self):
        self.patch.stop()
        lb = [{"name": "Korn", "score": 5000}, {"name": "Deftones", "score": 9000}, {"name": "Chevelle", "score": 2500}]
        lf = {"similarartists": {"artist": [{"name": "Chevelle", "match": "1"}, {"name": "Hum", "match": "0.7"}, {"name": "korn", "match": "0.5"}]}}
        try:
            with unittest.mock.patch.object(server, "_mb_artist_id", lambda n: "mbid-1"), \
                 unittest.mock.patch.object(server, "_deezer_related", lambda n: None), \
                 unittest.mock.patch.object(server, "_http_json", lambda url, **k: lb), \
                 unittest.mock.patch.object(server, "_lastfm", lambda *a, **k: lf):
                self.settings(lastfm_api_key="")
                self.assertEqual(server._similar_online("Deftones"), [("Korn", 0.556), ("Chevelle", 0.278)])   # not itself
                self.settings(lastfm_api_key="k")
                self.assertEqual(server._similar_online("Deftones"), [("Chevelle", 1.0), ("Korn", 0.556), ("Hum", 0.7)])
            with unittest.mock.patch.object(server, "_mb_artist_id", lambda n: None), \
                 unittest.mock.patch.object(server, "_deezer_related", lambda n: None), \
                 unittest.mock.patch.object(server, "_lastfm", lambda *a, **k: {"error": 6}):
                self.assertIsNone(server._similar_online("Nobody"))
            with unittest.mock.patch.object(server, "http_json", lambda url, **k: {"artists": [
                    {"id": "a", "name": "Deftones Tribute", "score": 100}, {"id": "b", "name": "Deftones", "score": 98}]}):
                self.assertEqual(server._mb_artist_id("deftones"), "b")
        finally:
            self.settings(lastfm_api_key="")
            self.patch.start()


class TestSmartExternal(Social):
    """Smart playlists take in External music (a library source's songs) when the source is on and the listener may
    use it: liked External songs and what the source has for the names the rules ask for, checked against every rule;
    not songs the library has; not when the playlist says no; in the apps and in Subsonic apps."""
    def setUp(self):
        super().setUp()
        self.h = self.user("extfan")
        self.no = self.user("extnot")
        self.one, self.two = self.rel("Opening"), self.rel("Second Song")
        song = lambda i, title, artist="Test Artist", **k: dict({"id": i, "title": title, "artists": [artist], "album": "Far Album", "duration": 180}, **k)
        api = self.api = server.PluginAPI("extplug", {"name": "Ext Plugin"})
        self.asked = []
        def search(q):
            self.asked.append(q)
            return {"songs": [song("ft1", "Far Tune"), song("op1", "Opening"), song("st1", "Stranger", "Someone Else")],
                    "artists": [{"id": "UCta", "name": "Test Artist"}], "albums": []}
        api.source("far", "Far Away", search=search, stream=lambda i: server.Response(b"audio of " + i.encode(), mimetype="audio/mp4"),
                   cover=lambda i: server.Response(b"art", mimetype="image/jpeg"),
                   artist=lambda i: {"artist": {"name": "Test Artist"}, "songs": [song("dc1", "Deep Cut")], "albums": [{"id": "MPREta", "title": "Ext Album"}]},
                   album=lambda i: {"album": {"title": "Ext Album"}, "songs": [song("at1", "Album Track", year="1995")]},
                   ready=lambda: (True, "") if api.user() == "extfan" else (False, "Only for some."))
        self.settings(library_source_far=True)
        server._source_cache.clear()

    def tearDown(self):
        server._plugin_unregister("extplug")
        self.settings(library_source_far=False)

    def make(self, h=None, **d):
        r = self.c.post("/api/smart-playlists", json={"name": "Test", **d}, headers=h or self.h)
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def test_rules_take_in_external_songs(self):
        lists = self.c.get("/api/smart-playlists", headers=self.h).get_json()
        self.assertEqual(lists["external"], ["Far Away"])
        pl = self.make(rules=[{"f": "artist", "op": "is", "v": "Test Artist"}], sort="title")
        self.assertTrue(pl["ext"])                                                   # on unless it's turned off
        self.assertEqual(set(pl["rels"]), {self.one, self.two, "@far/ft1", "@far/dc1", "@far/at1"})   # not the library's Opening, nor Someone Else
        self.assertEqual(pl["items"]["@far/at1"]["title"], "Album Track")
        self.assertEqual(pl["items"]["@far/ft1"]["src"], "far")
        self.assertEqual(pl["duration"], round(3 * 180 + sum(server.library_cache_data[r].get("duration") or 0 for r in (self.one, self.two))))
        self.assertEqual(self.make(rules=[{"f": "artist", "op": "is", "v": "Test Artist"}, {"f": "year", "op": "is", "v": 1995}])["rels"], ["@far/at1"])
        self.assertEqual(self.make(rules=[{"f": "title", "op": "has", "v": "tune"}, {"f": "title", "op": "has", "v": "cut"}], match="any")["rels"], ["@far/ft1"])
        prev = self.c.post("/api/smart-playlists/preview", json={"rules": [{"f": "artist", "op": "is", "v": "Test Artist"}]}, headers=self.h).get_json()
        self.assertEqual((prev["count"], prev["external"]), (5, 3))
        # Turned off for this playlist: the library's only, and the sources aren't asked.
        self.asked.clear()
        off = self.make(rules=[{"f": "artist", "op": "is", "v": "Something"}], ext=False)
        self.assertEqual((off["ext"], off["items"], self.asked), (False, {}, []))
        self.assertFalse(server.smart_get("extfan", off["id"])["ext"])
        # Rules that name nothing look at liked External songs only.
        self.asked.clear()
        self.assertEqual((self.make(rules=[{"f": "year", "op": "is", "v": 1800}])["items"], self.asked), ({}, []))

    def test_genre_rules_search_the_sources(self):
        # A genre is looked up on the sources; songs that don't say their genre count as that genre, the library's don't.
        pl = self.make(rules=[{"f": "genre", "op": "is", "v": "Shoegaze"}])
        self.assertEqual(self.asked, ["Shoegaze"])
        self.assertEqual(set(pl["rels"]), {"@far/ft1", "@far/st1"})               # not Opening: the library has it
        self.asked.clear()
        self.settings(smart_artist_genres_online=False)
        self.assertEqual(self.make(rules=[{"f": "genre", "op": "is", "v": "Shoegaze"}, {"f": "artist", "op": "is", "v": "Someone Else"}])["rels"], [])
        self.assertEqual(self.asked, ["Someone Else"])            # the artist says what to look up (its songs say no genre)
        self.settings(smart_artist_genres_online=True)
        self.asked.clear()
        self.assertEqual(self.make(rules=[{"f": "genre", "op": "not", "v": "Shoegaze"}, {"f": "year", "op": "is", "v": 1800}])["rels"], [])
        self.assertEqual(self.asked, [])                                          # "is not" isn't looked up

    def test_similar_artists_bring_their_songs(self):
        server._similar["data"] = None
        server.SIMILAR_FILE.unlink(missing_ok=True)
        with unittest.mock.patch.object(server, "_similar_online", lambda name: [("Test Artist", 1.0)] if name == "Seed Band" else None):
            pl = self.make(rules=[{"f": "similar", "op": "is", "v": "Seed Band"}])
            self.assertEqual(set(pl["rels"]), {self.one, self.two, "@far/ft1", "@far/dc1"})       # top songs, not Someone Else's
            self.assertIn("Test Artist", self.asked)
            self.asked.clear()
            pl = self.make(rules=[{"f": "similar", "op": "is", "v": "Seed Band"}, {"f": "artist", "op": "is", "v": "Nobody"}])
            self.assertEqual((pl["rels"], self.asked), ([], ["Nobody"]))    # all rules: the artist rule's name is enough
        server._similar["data"] = None
        server.SIMILAR_FILE.unlink(missing_ok=True)

    def test_liked_external_songs(self):
        art = "/api/sources/far/art?u=x&s=y"
        likes = {"@far/lk1": {"id": "lk1", "kind": "song", "src": "far", "path": "@far/lk1", "title": "Loved One", "artists": ["Elsewhere"], "duration": 100, "cover": art},
                 "@gone/zz1": {"id": "zz1", "title": "From a source that isn't here"}}
        self.assertEqual(self.c.post("/api/user/profile", json={"preferences": {"external_likes": likes}}, headers=self.h).status_code, 200)
        pl = self.make(rules=[{"f": "liked", "op": "is", "v": True}])
        self.assertEqual(pl["rels"], ["@far/lk1"])
        self.assertEqual((pl["items"]["@far/lk1"]["title"], pl["items"]["@far/lk1"]["cover"]), ("Loved One", art))
        self.assertNotIn("@far/lk1", self.make(rules=[{"f": "liked", "op": "is", "v": False}, {"f": "artist", "op": "is", "v": "Test Artist"}])["rels"])
        self.assertEqual(self.make(rules=[{"f": "played", "op": "never"}, {"f": "artist", "op": "is", "v": "Elsewhere"}])["rels"], ["@far/lk1"])
        self.assertEqual(self.make(rules=[{"f": "format", "op": "is", "v": "flac"}, {"f": "liked", "op": "is", "v": True}])["rels"], [])

    def test_only_for_listeners_the_source_lets_in(self):
        self.assertEqual(self.c.get("/api/smart-playlists", headers=self.no).get_json()["external"], [])
        pl = self.make(h=self.no, rules=[{"f": "artist", "op": "is", "v": "Test Artist"}])
        self.assertEqual((set(pl["rels"]), pl["items"]), ({self.one, self.two}, {}))
        self.settings(library_source_far=False)
        pl = self.make(rules=[{"f": "artist", "op": "is", "v": "Test Artist"}])
        self.assertEqual(set(pl["rels"]), {self.one, self.two})
        self.assertEqual(self.c.get("/api/smart-playlists", headers=self.h).get_json()["external"], [])

    def test_subsonic(self):
        self.make(name="Ext", rules=[{"f": "artist", "op": "is", "v": "Test Artist"}], sort="title")
        def caller(user, h):
            pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=h).get_json()["password"]
            q = lambda m, **p: {"u": user, "p": pw, "v": "1.16.1", "c": "t", "f": "json", **p}
            return (lambda m, **p: self.c.get(f"/rest/{m}", query_string=q(m, **p)).get_json()["subsonic-response"]), (lambda m, **p: self.c.get(f"/rest/{m}", query_string=q(m, **p)))
        call, raw = caller("extfan", self.h)
        sp = next(p for p in call("getPlaylists")["playlists"]["playlist"] if p["name"] == "Ext")
        self.assertEqual(sp["songCount"], 5)
        entries = call("getPlaylist", id=sp["id"])["playlist"]["entry"]
        ids = [e["id"] for e in entries]
        self.assertEqual(ids, ["ex-far-at1", "ex-far-dc1", "ex-far-ft1"] + [e["id"] for e in entries if not e["id"].startswith("ex-")])
        tune = next(e for e in entries if e["id"] == "ex-far-ft1")
        self.assertEqual((tune["title"], tune["artist"], tune["duration"], tune["coverArt"]), ("Far Tune", "Test Artist", 180, "ex-far-ft1"))
        self.assertEqual(raw("stream", id="ex-far-ft1").data, b"audio of ft1")
        self.assertEqual(raw("getCoverArt", id="ex-far-ft1").data, b"art")
        self.assertEqual(call("stream", id="ex-far-../x")["error"]["code"], 70)
        self.assertEqual(call("scrobble", id="ex-far-ft1")["status"], "ok")
        # Someone the source doesn't play for: the library's songs only, and its songs don't stream for them.
        self.make(h=self.no, name="Ext", rules=[{"f": "artist", "op": "is", "v": "Test Artist"}])
        call2, raw2 = caller("extnot", self.no)
        sp2 = next(p for p in call2("getPlaylists")["playlists"]["playlist"] if p["name"] == "Ext")
        self.assertEqual(sp2["songCount"], 2)
        self.assertEqual(call2("stream", id="ex-far-ft1")["error"]["code"], 50)


class TestPartyGoesOn(Social):
    """When a party's queue runs out, similar music plays on."""
    def setUp(self):
        super().setUp()
        self.h = self.user("goeson")
        lib, arts = {}, {}
        for artist, genre, n in (("Seed", "Rock", 6), ("Near", "Rock", 6), ("Kin", "Folk", 6), ("Far", "Jazz", 6)):
            for i in range(n):
                rel = f"{artist}/A/{i}.flac"
                e = {"rel_path": rel, "title": f"{artist} {i}", "artist": artist, "display_artist": artist, "genre": genre, "duration": 100.0}
                lib[rel] = e; arts.setdefault(artist, []).append(e)
        idx = {"track": {r: {"t": e, "album": "", "artist": e["artist"].lower()} for r, e in lib.items()}}
        for name, val in (("share_index", lambda: idx), ("library_entry", lib.get), ("visible_to", lambda r, u: r not in self.not_theirs.get(u, ())),
                          ("similar_artist_names", lambda a: (["Kin"], "library")), ("usable_sources", lambda: [])):
            m = unittest.mock.patch.object(server, name, val); m.start(); self.addCleanup(m.stop)
        self.not_theirs = {}

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)

    def start(self, *rels):
        self.pid = self.c.post("/api/party", json={"queue": list(rels)}, headers=self.h).get_json()["id"]
        return self.view()

    def view(self):
        for _ in range(200):
            if not server._parties[self.pid].get("finding"): break
            time.sleep(0.02)
        return self.c.get(f"/api/party/{self.pid}/wait?rev=-1", headers=self.h).get_json()

    def op(self, **d):
        r = self.c.post(f"/api/party/{self.pid}", json=d, headers=self.h)
        self.assertEqual(r.status_code, 200, r.get_json())
        return self.view()

    def finish(self):
        """The song plays to its end."""
        with server._party_cv: server._parties[self.pid]["state"]["at"] -= 1000
        self.view()                                                              # moves the party on, and may look for more
        return self.view()

    def test_similar_songs_wait_at_the_end_of_the_queue(self):
        v = self.start("Seed/A/0.flac")
        self.assertEqual(len(v["queue"]), server.PARTY_MORE)
        self.assertTrue(all(q["auto"] and q["by"] == "" for q in v["queue"]))
        who = [q["r"].split("/")[0] for q in v["queue"]]
        self.assertNotIn("Far", who)                                            # another genre, and nobody says it's alike
        self.assertTrue({"Near", "Kin"} <= set(who), who)
        self.assertLessEqual(who.count("Seed"), 2)
        self.assertTrue(all(a != b for a, b in zip(who, who[1:])), who)
        # What people add plays first; what they move up or pick is theirs from then on.
        v = self.op(op="add", rels=["Far/A/0.flac"])
        self.assertEqual((v["queue"][0]["r"], v["queue"][0]["by"]), ("Far/A/0.flac", "goeson"))
        moved = v["queue"][-1]
        v = self.op(op="move", id=moved["id"], to=0)
        self.assertEqual((v["queue"][0]["r"], v["queue"][0]["by"], v["queue"][0].get("auto")), (moved["r"], "goeson", None))

    def test_the_party_never_ends(self):
        self.start("Seed/A/0.flac")
        heard = []
        for _ in range(40):
            v = self.finish()
            self.assertTrue(v["state"]["playing"])
            heard.append(v["state"]["rel"])
        self.assertTrue(all(a != b for a, b in zip(heard, heard[1:])))
        self.assertEqual(len(set(heard[:10])), 10)                               # nothing comes back soon
        said = [f["text"] for f in server._parties[self.pid]["feed"] if f["kind"] == "system"]
        self.assertEqual(said, ["The queue ran out, so similar music plays on."])

    def test_skipping_past_the_end_waits_for_what_is_found(self):
        with unittest.mock.patch.object(server, "_party_more"): self.start("Seed/A/0.flac")
        v = self.op(op="next")
        self.assertTrue(v["state"]["playing"]); self.assertTrue(v["state"]["auto"])

    def test_a_guest_with_other_music_does_not_end_it(self):
        self.not_theirs = {"goesguest": {f"{a}/A/{i}.flac" for a in ("Seed", "Near", "Kin", "Far") for i in range(6)}}
        hg = self.user("goesguest")
        v = self.start("Seed/A/0.flac")
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hg)
        for _ in range(12): self.assertTrue(self.finish()["state"]["playing"])
        g = self.c.get(f"/api/party/{self.pid}/wait?rev=-1", headers=hg).get_json()
        self.assertTrue(g["queue"]); self.assertTrue({g["state"]["rel"], *(q["r"] for q in g["queue"])} <= set(g["items"]))      # and they hear all of it

    def test_only_what_the_host_has_and_nobody_hides(self):
        self.not_theirs = {"goeson": {f"Kin/A/{i}.flac" for i in range(6)}}
        hg = self.user("goesguest")
        with server.users_lock: server.users_data["goesguest"].setdefault("preferences", {})["hidden"] = ["Near/A/1.flac"]
        with unittest.mock.patch.object(server, "_party_more"): v = self.start("Seed/A/0.flac")
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=hg)
        heard = {self.finish()["state"]["rel"] for _ in range(20)}
        self.assertFalse([r for r in heard if r.startswith("Kin/") or r == "Near/A/1.flac"])

    def test_the_host_can_turn_it_off(self):
        self.start("Seed/A/0.flac")
        v = self.op(op="settings", auto=False)
        self.assertEqual((v["queue"], v["perm"]["auto"]), ([], False))
        v = self.finish()
        self.assertFalse(v["state"]["playing"])
        self.assertEqual(v["feed"][-1]["text"], server.PARTY_LAST)
        self.assertTrue(self.op(op="settings", auto=True)["queue"])

    def test_nothing_to_find(self):
        with unittest.mock.patch.object(server, "party_similar", return_value=[]) as find:
            self.start("Seed/A/0.flac"); self.view(); self.view()
            self.assertEqual(find.call_count, 1)                                 # not asked again and again
            v = self.finish()
            self.assertFalse(v["state"]["playing"]); self.assertEqual(v["feed"][-1]["text"], server.PARTY_LAST)

    def test_songs_from_a_source(self):
        song = lambda i: {"id": f"s{i}", "title": f"Tune {i}", "artists": ["Away"], "duration": 90}
        api = server.PluginAPI("goplug", {"name": "Go Plugin"})
        api.source("gosrc", "Go Away", search=lambda q: {"songs": [dict(song(0), title="Seed 0")]}, stream=lambda i: b"", radio=lambda i: {"songs": [song(k) for k in range(1, 9)]})
        self.addCleanup(server._plugin_unregister, "goplug")
        self.settings(library_source_gosrc=True, party_external=True)
        with unittest.mock.patch.object(server, "usable_sources", lambda: [server.LIBRARY_SOURCES["gosrc"]]): v = self.start("Seed/A/0.flac")
        ext = [q["r"] for q in v["queue"] if q["r"].startswith("@gosrc/")]
        self.assertTrue(ext); self.assertLess(len(ext), len(v["queue"]))
        self.assertEqual(v["items"][ext[0]]["artists"], ["Away"])
        self.settings(party_external=False)
        self.assertEqual(server.party_similar(["Seed/A/0.flac"], [], set(), ["goeson"], ["gosrc"])[0][1], None)


class TestPartyOnTwoDevices(Social):
    def beat(self, h, dev, rel, playing=True):
        return self.c.post("/api/devices/heartbeat", json={"device_id": dev, "device_name": dev, "state": {"playing": playing, "rel_path": rel}}, headers=h).get_json()["commands"]

    def test_devices_in_the_same_party_do_not_pause_each_other(self):
        """An account plays on one device at a time, but not in its listening party: its devices kept pausing each other."""
        h = self.user("twodev"); one, two, other = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.beat(h, "phone", other); self.beat(h, "pc", other)
        self.assertEqual([c["why"] for c in self.beat(h, "phone", other, False)], ["elsewhere"])            # no party: as ever
        with unittest.mock.patch.object(server, "_party_more"):
            pid = self.c.post("/api/party", json={"queue": [one, two]}, headers=h).get_json()["id"]
            self.addCleanup(lambda: self.c.post(f"/api/party/{pid}", json={"op": "end"}, headers=h))
            for dev in ("phone", "pc"): self.beat(h, dev, "", False)
            self.beat(h, "tablet", one); self.beat(h, "laptop", one)
            self.assertEqual(self.beat(h, "tablet", one), [])
            self.c.post(f"/api/party/{pid}", json={"op": "next"}, headers=h)
            self.beat(h, "laptop", two, False); self.beat(h, "laptop", two)                                          # on the next song first
            self.assertEqual(self.beat(h, "tablet", one), [])
            self.beat(h, "laptop", "", False); self.beat(h, "laptop", other)                                          # something of its own
            self.assertEqual([c["why"] for c in self.beat(h, "tablet", two)], ["elsewhere"])


class TestPartyLendsSongs(Social):
    """With a library for each listener, a party plays library songs a guest doesn't have. They hear what's playing and
    coming up while they're in the party; it isn't added to their library, and the rest of the host's stays the host's."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)       # TestPartyGoesOn
        self.h, self.g = self.user("lendhost"), self.user("lendguest")
        self.one, self.two, self.other = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.settings(library_per_listener=True, library_unowned_shared=False)
        self.addCleanup(self.disown)
        self.disown()
        server.library_claim([self.one, self.two, self.other], "lendhost")

    def disown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)
        with server._owners_lock:
            server.db().execute("DELETE FROM track_owners"); server._owners["map"] = None; server._owners_changed()

    def start(self, *rels):
        v = self.c.post("/api/party", json={"queue": list(rels)}, headers=self.h).get_json()
        self.pid = v["id"]
        return v, self.c.post("/api/party/join", json={"code": v["code"]}, headers=self.g).get_json()

    def op(self, h, **d): return self.c.post(f"/api/party/{self.pid}", json=d, headers=h)
    def view(self, h): return self.c.get(f"/api/party/{self.pid}/wait?rev=-1", headers=h).get_json()
    def library(self, h):
        return {t["rel_path"] for a in self.c.get("/api/library/cache", headers=h).get_json()["library"] for al in a["albums"] for t in al["tracks"]}

    def test_a_guest_gets_what_the_party_plays(self):
        host, guest = self.start(self.one, self.two)
        self.assertEqual(host["items"], {})                                       # the host has them
        self.assertEqual(set(guest["items"]), {self.one, self.two})               # and nothing of the third
        it = guest["items"][self.one]
        self.assertEqual((it["src"], it["lib"], it["path"], it["title"], it["artists"], it["album"]), (server.PARTY_LENT, True, self.one, "Opening", ["Test Artist"], "First Album"))
        self.assertAlmostEqual(it["duration"], 12.0, delta=0.2)
        self.assertNotIn("Something Else", json.dumps(guest))
        r = self.c.get("/api/stream_path", query_string={"path": self.one}, headers=self.g)
        self.assertEqual(r.status_code, 200); self.assertEqual(r.data, (MUSIC / self.one).read_bytes()); r.close()
        self.assertEqual(self.c.get("/api/cover", query_string={"path": self.one}, headers=self.g).status_code, 200)
        self.assertEqual(self.library(self.g), set())
        # What was added later comes along; what has played, or was taken off the queue, goes.
        self.op(self.h, op="add", rels=[self.other])
        self.assertEqual(set(self.view(self.g)["items"]), {self.one, self.two, self.other})
        self.op(self.h, op="remove", id=self.view(self.h)["queue"][-1]["id"]); self.op(self.h, op="next")
        self.assertEqual(set(self.view(self.g)["items"]), {self.two})

    def test_hearing_it_does_not_put_it_in_the_library(self):
        self.start(self.one, self.two)
        play = lambda rel: self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=self.g)
        play(self.one)
        self.op(self.h, op="next"); play(self.one)                                # told of just after the party moved on
        self.assertEqual(server.track_owners(self.one), {"lendhost"}); self.assertEqual(self.library(self.g), set())
        # Liking it is asking for it, as for any other song.
        self.c.post("/api/user/sync", json={"liked_songs": [self.two]}, headers=self.g)
        self.assertEqual(self.library(self.g), {self.two}); self.assertEqual(self.view(self.g)["items"], {})
        self.c.post("/api/user/sync", json={"liked_songs": []}, headers=self.g)
        # Out of the party, playing works as ever.
        self.op(self.g, op="leave"); play(self.other)
        self.assertIn(self.other, self.library(self.g))

    def test_only_for_members_and_only_the_partys_songs(self):
        self.start(self.one)
        self.assertTrue(server.party_lends(self.one, "lendguest")); self.assertFalse(server.party_lends(self.two, "lendguest"))
        # A guest can't find out about the host's other songs by adding them, but can add again what's playing.
        r = self.op(self.g, op="add", rels=[self.other])
        self.assertEqual(r.status_code, 400); self.assertNotIn("Something Else", r.get_data(as_text=True))
        self.assertEqual(self.op(self.g, op="add", rels=[self.other, self.one]).get_json()["queue"][0]["r"], self.one)
        self.assertEqual(self.view(self.g)["queue_len"], 1)
        self.op(self.g, op="leave")
        self.assertFalse(server.party_lends(self.one, "lendguest"))
        self.assertEqual(self.c.get(f"/api/party/{self.pid}/wait?rev=-1", headers=self.g).status_code, 410)
        self.assertNotIn("Opening", json.dumps(self.c.get("/api/library/cache", headers=self.g).get_json()["library"]))

    def test_one_library_for_everyone_lends_nothing(self):
        self.settings(library_per_listener=False)
        self.addCleanup(self.settings, library_per_listener=True)
        self.assertEqual(self.start(self.one, self.two)[1]["items"], {})


class TestPlanetGames(Social):
    """The tables on the party planet: the server knows the rules, and who may move."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)
        server._rates.clear()
        self.addCleanup(server.cfg_save, {"require_login": False, "party_guests": True, "party_planet": True})
        self.h, self.k = self.user("gamer_one"), self.user("gamer_two")
        self.v = self.c.post("/api/party", json={"queue": [self.rel("Opening")]}, headers=self.h).get_json()
        self.c.post("/api/party/join", json={"code": self.v["code"]}, headers=self.k)

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)

    def land(self, h, **kw):
        me = {"d": [0, 1, 0], "f": [0, 0, 1], "m": 0, "a": "idle", "s": -1, "z": False}
        return self.c.post(f"/api/party/{self.v['id']}/world", json=dict({"since": -1, "events": [], "me": me}, **kw), headers=h)

    def game(self, h, t, op, want=200, **kw):
        server._rates.clear()
        r = self.c.post(f"/api/party/{self.v['id']}/game", json=dict(kw, t=t, op=op), headers=h)
        self.assertEqual(r.status_code, want, r.get_data(as_text=True))
        v = r.get_json()
        if want == 200: self.assertEqual(t in v["games"], t != "four")              # older pages only know the first three
        return {**v["games"], **v["games_more"]}[t] if want == 200 else v["error"]

    def move(self, h, t, want=200, **kw):
        with server._party_cv: g = server._parties[self.v["id"]]["games"][t]
        return self.game(h, t, "move", want, n=g["n"], k=g["moves"], **kw)

    def test_seats_and_turns(self):
        self.game(self.h, "ttt", "join", 409)                   # only from the planet
        self.land(self.h); self.land(self.k)
        g = self.game(self.h, "ttt", "join")
        self.assertEqual((g["u"], g["turn"]), (["gamer_one", None], 0))
        self.assertEqual(self.move(self.h, "ttt", i=0)["b"], "0........")
        self.assertEqual(self.move(self.h, "ttt", i=4)["b"], "0...1....")     # alone, for both sides
        self.game(self.k, "ttt", "move", 403, n=1, k=2, i=1)
        self.assertEqual(self.game(self.k, "ttt", "join")["u"], ["gamer_one", "gamer_two"])
        self.move(self.k, "ttt", 409, i=1)
        for bad in (0, 9, -1, "1", True, None): self.move(self.h, "ttt", 400, i=bad)
        self.game(self.h, "ttt", "move", 409, n=1, k=1, i=1)    # an old board
        self.game(self.h, "ttt", "new", 409)
        self.move(self.h, "ttt", i=1); self.move(self.k, "ttt", i=3)
        g = self.move(self.h, "ttt", i=2)
        self.assertEqual((g["over"], g["score"]), ({"w": 0, "why": "Three in a row", "line": [0, 1, 2]}, [1, 0]))
        self.move(self.k, "ttt", 409, i=5)
        self.assertEqual((self.game(self.k, "ttt", "new")["turn"]), 1)         # the other one begins
        self.move(self.k, "ttt", i=0)
        self.assertEqual(self.game(self.h, "ttt", "resign")["score"], [1, 1])
        # Sitting down elsewhere, leaving the planet or the party: the seat is free again.
        self.game(self.k, "chess", "join")
        view = lambda: self.c.get(f"/api/party/{self.v['id']}/wait?rev=0", headers=self.h).get_json()["games"]
        self.assertEqual((view()["ttt"]["u"], view()["chess"]["u"]), (["gamer_one", None], ["gamer_two", None]))
        self.land(self.k, leave=True)
        self.assertEqual(view()["chess"]["u"], [None, None])
        server.cfg_save({"party_planet": False})
        self.game(self.h, "ttt", "join", 403)

    def test_four_in_a_row(self):
        self.land(self.h); self.land(self.k)
        self.game(self.h, "four", "join"); self.game(self.k, "four", "join")
        g = self.move(self.h, "four", c=3)
        self.assertEqual((g["b"][38], g["last"], g["turn"]), ("0", 38, 1))           # to the bottom
        self.assertEqual(self.move(self.k, "four", c=3)["b"][31], "1")               # on top of it
        for bad in (7, -1, "3", True, None, 2.0): self.move(self.h, "four", 400, c=bad)
        self.move(self.k, "four", 409, c=0)                                           # not your turn
        for c in (3, 3, 3, 3): self.move(self.h if self.server_turn() == 0 else self.k, "four", c=c)
        self.move(self.h if self.server_turn() == 0 else self.k, "four", 400, c=3)   # full
        # A diagonal: 0 at 35, 29, 23, 17.
        self.game(self.h, "four", "resign"); g = self.game(self.k, "four", "new")
        for c in (0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3):
            g = self.move(self.h if g["turn"] == 0 else self.k, "four", c=c)
        self.assertEqual((g["over"]["why"], g["over"]["line"], g["b"][35]), ("Four in a row", [17, 23, 29, 35], g["b"][17]))
        self.move(self.k, "four", 409, c=4)
        # A full board with no line is a draw.
        b = "".join("0011001" if r % 2 else "1100110" for r in range(6))[::-1]
        self.assertIsNone(next(filter(None, (server.four_line(b, i) for i in range(42))), None))
        with server._party_cv:
            q = server._parties[self.v["id"]]["games"]["four"]; server.game_new("four", q); q["b"] = "." + b[1:]
        g = self.move(self.h if q["turn"] == 0 else self.k, "four", c=0)
        self.assertEqual(g["over"], {"w": -1, "why": "The board is full"})

    def server_turn(self):
        with server._party_cv: return server._parties[self.v["id"]]["games"]["four"]["turn"]

    def test_a_guest_plays(self):
        self.land(self.h); self.game(self.h, "chess", "join")
        g = server.app.test_client()
        t = g.post("/api/party/guest", json={"code": self.v["code"], "name": "Sam"}, headers={"X-Auth-Token": ""}).get_json()["token"]
        self.c, c = g, self.c
        try:
            h = {"X-Auth-Token": t}
            self.land(h); self.assertIsNotNone(self.game(h, "chess", "join")["u"][1])
        finally: self.c = c

    def test_chess_moves(self):
        def pos(fen):
            b, w, castle, ep = fen.split()
            return "".join("." * int(x) if x.isdigit() else x for x in b if x != "/"), w == "w", castle.strip("-"), None if ep == "-" else server.chess_square(ep)
        def count(p, d):
            m = server.chess_moves(p)
            return len(m) if d == 1 else sum(count(server.chess_apply(p, x), d - 1) for x in m)
        # Known numbers of positions: castling, en passant, promotion, pins and checks all have to be right for them.
        for fen, d, n in (("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -", 3, 8902), ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -", 2, 2039),
                          ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -", 3, 2812), ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -", 2, 264), ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -", 2, 1486)):
            self.assertEqual(count(pos(fen), d), n, fen)
        over = lambda fen, half=0, seen=1: server.chess_over(pos(fen), server.chess_moves(pos(fen)), half, seen)
        self.assertEqual(over("7k/5Q2/6K1/8/8/8/8/8 b - -"), ("draw", "Stalemate"))
        self.assertEqual(over("8/8/4k3/8/8/3NK3/8/8 b - -")[0], "draw")
        self.assertEqual(over("8/8/4k3/8/8/3RK3/8/8 b - -")[0], None)
        self.assertEqual((over("8/8/4k3/8/8/3RK3/8/8 b - -", 100)[0], over("8/8/4k3/8/8/3RK3/8/8 b - -", 0, 3)[0]), ("draw", "draw"))

    def test_chess_played(self):
        for h in (self.h, self.k): self.land(h); self.game(h, "chess", "join")
        for bad in ("e2e5", "e7e5", "", "zz", "e2e4q", None): self.move(self.h, "chess", 400, m=bad)
        for h, m in ((self.h, "f2f3"), (self.k, "e7e5"), (self.h, "g2g4")): self.move(h, "chess", m=m)
        g = self.move(self.k, "chess", m="d8h4")
        self.assertEqual((g["over"], g["check"], g["legal"], g["score"]), ({"w": 1, "why": "Checkmate"}, True, [], [0, 1]))
        self.assertEqual(self.game(self.h, "chess", "new")["white"], 1)        # the colours change
        self.assertIn("e2e4", self.move(self.k, "chess", m="g1f3") and self.move(self.h, "chess", m="g8f6")["legal"])
        for h, m in ((self.k, "f3g1"), (self.h, "f6g8"), (self.k, "g1f3"), (self.h, "g8f6"), (self.k, "f3g1")): self.move(h, "chess", m=m)
        self.assertEqual(self.move(self.h, "chess", m="f6g8")["over"], {"w": -1, "why": "The same position three times"})

    def test_pool_shots(self):
        for h in (self.h, self.k): self.land(h); self.game(h, "pool", "join")
        shot = dict(dx=1, dy=0, p=.9, sx=0, sy=0, x=-.7, y=0)
        for bad in (dict(p=2), dict(dx=.5), dict(x=0), dict(y=.6), dict(p="1"), dict(p=float("nan")), dict(sx=1, sy=1), dict(x=None)): self.move(self.h, "pool", 400, **dict(shot, **bad))
        g = self.move(self.h, "pool", **shot)
        self.assertEqual((g["moves"], g["shot"]["by"], g["brk"]), (1, 0, False))
        self.assertTrue(all(abs(x) <= server.POOL_L and abs(y) <= server.POOL_W for _, x, y in g["b"]))
        for i, a in enumerate(g["b"]):
            for b in g["b"][i + 1:]: self.assertGreater((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, (2 * server.POOL_R - .002) ** 2)
        # Straight in, with draw, follow and side.
        for sy, where in ((-1, lambda x: x < .1), (0, lambda x: x < .4), (1, lambda x: x > .5)):
            balls, first, potted, _ = server.pool_run([[0, 0.0, 0.0], [3, .4, .2]], .8944271909999159, .4472135954999579, .35, 0, sy)
            self.assertEqual((first, 3 in potted or None), (3, True if 3 in potted else None))
        up = lambda side: server.pool_run([[0, 0.3, 0.0]], 0.0, -1.0, .25, side, 0)[0][0][1]
        self.assertGreater(up(1), .32); self.assertLess(up(-1), .28); self.assertAlmostEqual(up(0), .3, 5)      # right is right, seen by whoever shoots

    def test_pool_rules(self):
        def judge(balls, first, potted, cushion=True, grp=("solid", "stripe"), brk=False):
            g = {"b": [[n, 0, 0] for n in balls], "grp": list(grp), "brk": brk, "turn": 0, "over": None, "hand": 0, "foul": ""}
            server.pool_judge(g, 0, first, potted, cushion)
            return g
        all_ = list(range(16))
        g = judge(all_, 3, [3]); self.assertEqual((g["turn"], g["hand"], g["foul"]), (0, 0, ""))
        g = judge(all_, 3, []); self.assertEqual((g["turn"], g["hand"]), (1, 0))
        for first, potted, cushion in ((3, [0], True), (None, [], False), (11, [], True), (8, [], True), (3, [], False)):
            g = judge(all_, first, potted, cushion); self.assertEqual((g["turn"], g["hand"], bool(g["foul"])), (1, 1, True))
        self.assertEqual(judge(all_, 11, [11], grp=("", ""))["grp"], ["stripe", "solid"])
        self.assertEqual(judge(all_, 11, [11, 0], grp=("", ""))["grp"], ["", ""])
        self.assertEqual(judge(all_, 3, [3], grp=("", ""), brk=True)["grp"], ["", ""])              # the break decides nothing
        self.assertEqual(judge(all_, 3, [8])["over"]["w"], 1)
        self.assertEqual(judge([0, 8, 9], 8, [8])["over"], {"w": 0, "why": "The 8 is in"})
        self.assertEqual(judge([0, 8, 9], 8, [8, 0])["over"]["w"], 1)
        self.assertEqual(judge([0, 2, 8, 9], 2, [2, 8])["over"]["w"], 1)

    def test_pool_is_the_same_in_the_browser(self):
        if not shutil.which("node"): self.skipTest("needs node")
        import random as rnd
        r, shots, balls = rnd.Random(7), [], server.pool_rack()
        for i in range(24):
            a, b, k = r.random() * 6.28, r.random() * 6.28, r.random()
            s = [round(math.cos(a), 12), round(math.sin(a), 12), round(.1 + .9 * r.random(), 4), round(k * math.cos(b), 3), round(k * math.sin(b), 3)] if i else [1.0, 0.0, 1.0, 0.0, 0.0]
            shots.append([balls, s, server.pool_run(balls, *s)]); balls = shots[-1][2][0]
            if not balls or balls[0][0]: balls = [[0, -.7, 0.0]] + [q for q in balls if (q[1] + .7) ** 2 + q[2] ** 2 > .01]
        src = open(os.path.join(ROOT, "web", "app", "games.js"), encoding="utf-8").read()
        js = "const {sqrt}=Math;" + src[src.index("const PL = "):src.index("const free = ")] + "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify(JSON.parse(s).map(([b,a])=>{const r=run(b,...a);return [r.balls,r.first,r.potted,r.cushion]}))))"
        out = subprocess.run(["node", "-e", js], input=json.dumps([x[:2] for x in shots]), capture_output=True, text=True, timeout=60)
        self.assertEqual(json.loads(out.stdout), json.loads(json.dumps([x[2] for x in shots])), out.stderr)

    def test_planet_functions_stay(self):
        """A value kept under a function's name replaces it: that broke the chat on the planet."""
        for name, mine in (("planet.js", "this|Planet|pl"), ("games.js", "this|Games"), ("arena.js", "this|Arena"), ("fishing.js", "this|Fishing"), ("winter.js", "this|Winter"), ("fireworks.js", "this|Fireworks"), ("band.js", "this|Band"), ("photo.js", "this|Photo"), ("stars.js", "this|Stars"), ("groove.js", "this|Groove"), ("planetbook.js", "this|Book"), ("birds.js", "this|Birds"), ("owl.js", "this|Owl"), ("balloon.js", "this|Balloon")):
            src = open(os.path.join(ROOT, "web", "app", name), encoding="utf-8").read()
            names = re.findall(r"^  (?:async )?([a-zA-Z]\w*)\([^\n]*\) \{", src, re.M)
            # A second method of the same name quietly replaces the first (winter.js had two seen(): others' snowballs never flew).
            if name != "arena.js": self.assertEqual(sorted({f for f in names if names.count(f) > 1}), [], name)
            for f in set(names) - {"open"}:
                self.assertNotRegex(src, r"\b(%s)\.%s = (?!=)" % (mine, f), name)


class TestSplatArena(Social):
    """The paint fight on the planet: the server keeps health, rounds, the glitter bomb and the waves."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)
        server._rates.clear()
        self.addCleanup(server.cfg_save, {"require_login": False, "party_guests": True, "party_planet": True})
        self.h, self.k = self.user("gamer_one"), self.user("gamer_two")
        self.v = self.c.post("/api/party", json={"queue": [self.rel("Opening")]}, headers=self.h).get_json()
        self.c.post("/api/party/join", json={"code": self.v["code"]}, headers=self.k)

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)

    def land(self, h, **kw):
        me = {"d": [0, 1, 0], "f": [0, 0, 1], "m": 0, "a": "idle", "s": -1, "z": False}
        return self.c.post(f"/api/party/{self.v['id']}/world", json=dict({"since": -1, "events": [], "me": me}, **kw), headers=h)

    def op(self, h, op, want=200, **kw):
        server._rates.clear()
        r = self.c.post(f"/api/party/{self.v['id']}/arena", json=dict({"since": -1}, op=op, **kw), headers=h)
        self.assertEqual(r.status_code, want, r.get_data(as_text=True))
        return r.get_json() if want == 200 else r.get_json()["error"]

    @property
    def a(self): return server._parties[self.v["id"]]["arena"]

    def play(self, both=True, **kw):
        """Everyone goes in, and the match is on."""
        self.land(self.h); self.op(self.h, "enter")
        if both: self.land(self.k); self.op(self.k, "enter")
        if kw: self.op(self.h, "set", **kw)
        self.op(self.h, "start")
        self.a["until"] = 1
        self.op(self.h, "sync")
        self.assertEqual(self.a["phase"], "live")
        for e in self.a["ents"].values(): e["safe"] = 0

    def me(self, who, x, z, **kw): return dict({"l": self.a["ents"][who]["life"], "p": [x, 0, z], "r": [0, 0], "f": 0, "w": 0}, **kw)
    def hit(self, to, w="sniper", **kw): return dict({"k": "h", "to": to, "w": w, "life": self.a["ents"][to]["life"], "f": 1}, **kw)

    def test_who_goes_in_and_who_chooses(self):
        self.op(self.h, "enter", 409)                          # only from the planet
        self.op(self.h, "sync", 409)
        self.land(self.h); self.land(self.k)
        v = self.op(self.h, "enter")
        self.assertEqual((v["st"]["phase"], v["st"]["captain"]), ("lobby", "gamer_one"))
        self.op(self.k, "enter")
        self.assertEqual({e["team"] for e in self.a["ents"].values()}, {0, 1})
        self.assertIn("gamer_one", self.op(self.k, "set", 403, mode="ffa").lower())
        self.op(self.k, "start", 403)
        for bad in ({"mode": "duck"}, {"map": "../x"}, {"size": 99}, {"size": True}, {"level": 7}, {"bots": "yes"}, {"map": "nope"}, {"map": ["candy"]}, {"mode": {}}): self.op(self.h, "set", **bad)
        self.assertEqual((self.a["mode"], self.a["map"], self.a["size"], self.a["level"], self.a["bots"]), ("tdm", "candy", 3, 1, True))
        self.assertEqual(self.c.get("/api/party", headers=self.k).get_json()["party"]["arena"]["who"], ["gamer_one", "gamer_two"])
        self.op(self.h, "leave")
        self.op(self.k, "set", 200, mode="snd")                # whoever stays chooses
        self.land(self.k, leave=True)                          # leaving the planet is leaving the arena
        self.assertEqual(server.arena_humans(self.a), [])
        self.assertEqual(self.a["mode"], "snd")
        self.op(self.k, "dance", 409)

    def test_deathmatch(self):
        self.play(bots=False, size=1)
        self.assertEqual(self.a["goal"], 23)
        self.op(self.k, "sync", me=self.me("gamer_two", 0, 11))
        self.op(self.h, "sync", me=self.me("gamer_one", 0, 6), ev=[self.hit("gamer_two")])
        self.assertEqual(self.a["ents"]["gamer_two"]["hp"], 28)
        self.op(self.h, "sync", ev=[self.hit("gamer_two", w="rifle", f=50)])
        self.assertEqual(self.a["ents"]["gamer_two"]["hp"], 15)              # never more than the gun can do
        for bad in ({"w": "cannon"}, {"life": 99}, {"to": "nobody"}, {"to": "gamer_one"}, {"w": "bite"}, {"by": "gamer_two"}, {"f": "x" * 9, "w": "hammer"}): self.op(self.h, "sync", ev=[dict(self.hit("gamer_two"), **bad)])
        self.assertEqual(self.a["ents"]["gamer_two"]["hp"], 15)              # (and the hammer doesn't reach that far)
        v = self.op(self.h, "sync", ev=[self.hit("gamer_two", h=1)])
        self.assertEqual((v["st"]["score"], v["tab"]["gamer_one"][:2], v["rows"]["gamer_two"][0]), ([1, 0], [1, 0], -1))
        self.op(self.h, "sync", ev=[self.hit("gamer_two")])                  # out already
        self.assertEqual(self.a["score"], [1, 0])
        life = self.a["ents"]["gamer_two"]["life"]
        self.a["ents"]["gamer_two"]["back"] = 1
        self.op(self.k, "sync")
        self.assertEqual((self.a["ents"]["gamer_two"]["life"], self.a["ents"]["gamer_two"]["hp"]), (life + 1, 100))
        self.op(self.h, "sync", ev=[self.hit("gamer_two")])                  # nobody is hit the moment they come back
        self.assertEqual(self.a["ents"]["gamer_two"]["hp"], 100)
        self.a["score"][0] = 22; self.a["ents"]["gamer_two"]["safe"] = 0; self.a["ents"]["gamer_one"]["purse"] = 330
        self.op(self.h, "sync", me=self.me("gamer_one", 0, 6))
        self.op(self.k, "sync", me=self.me("gamer_two", 0, 11))
        self.op(self.h, "sync", ev=[self.hit("gamer_two", h=1)])
        self.assertEqual((self.a["phase"], self.a["won"]), ("over", 0))

    def test_gun_game(self):
        """Every splat brings the next gun; only that one counts; a hammer splat sets the other back; the hammer wins it."""
        self.play(bots=False, mode="gun")
        self.assertEqual((self.a["goal"], self.a["ents"]["gamer_two"]["team"]), (len(server.ARENA_LADDER), self.a["ents"]["gamer_one"]["team"]))
        one, two = self.a["ents"]["gamer_one"], self.a["ents"]["gamer_two"]
        def splat(w="rifle", by=None):
            for e in (one, two): e["p"] = [0, 0, 1 if e is two else 0]
            two.update(alive=True, hp=100.0, safe=0, purse=480.0); one["purse"] = 480.0
            self.op(self.h, "sync", ev=[self.hit("gamer_two", w=w, h=1)] * 8)
        self.assertTrue(server.arena_foes(self.a, one, two))
        splat("sniper"); self.assertEqual((one["g"], two["hp"]), (0, 100))               # not your gun yet
        splat(); splat(); self.assertEqual(one["g"], 2)                                   # two with the rifle: the submachine gun
        two.update(alive=True, hp=100.0, safe=0)
        self.op(self.h, "sync", ev=[self.hit("gamer_two", w="rifle")]); self.assertEqual(two["hp"], 87)                # the last gun may still be in the air
        two["g"] = 3
        splat("hammer"); self.assertEqual((one["g"], two["g"]), (3, 2))                   # one bonk is enough, and sets them back
        v = self.op(self.k, "sync", since=0)
        self.assertEqual((v["tab"]["gamer_one"][4], v["tab"]["gamer_two"][4], v["st"]["mode"]), (3, 2, "gun"))
        self.assertTrue(any(e["k"] == "back" and e["id"] == "gamer_two" for _, _, e in v["ev"]))
        one["g"] = len(server.ARENA_LADDER) - 1
        splat("pistol"); self.assertEqual(self.a["phase"], "live")                       # the last step is the hammer
        splat("hammer"); self.assertEqual((self.a["phase"], self.a["won"]), ("over", "gamer_one"))
        self.a["phase"] = "lobby"; self.op(self.h, "start")
        self.assertEqual((one["g"], two["g"]), (0, 0))
        self.a["until"] = 1; self.op(self.h, "sync"); two["g"] = 4; one["k"] = 9; self.a["until"] = 1; self.op(self.h, "sync")
        self.assertEqual(self.a["won"], "gamer_two")                                      # time's up: the furthest along

    def test_damage_has_a_limit(self):
        """However fast somebody says they shoot, only so much gets through."""
        self.play(both=False, mode="ffa", size=5)
        for e in self.a["ents"].values(): e["p"] = [0, 0, 0]
        self.op(self.h, "sync", ev=[self.hit(k, h=1) for k in list(self.a["ents"]) if k != "gamer_one"] * 6)
        self.assertLess(self.a["ents"]["gamer_one"]["k"], 5)

    def test_bots(self):
        self.play(mode="tdm", size=3)
        bots = [k for k, e in self.a["ents"].items() if e["bot"]]
        self.assertEqual(len(bots), 4)
        run = self.a["runner"]; self.assertEqual(run, "gamer_one")
        row = lambda k, x: {k: {"l": self.a["ents"][k]["life"], "p": [x, 0, 0], "r": [0, 0], "f": 0, "w": 1}}
        self.op(self.k, "sync", bots=row(bots[0], 3))                        # only the runner moves them
        self.assertNotEqual(self.a["ents"][bots[0]]["p"][0], 3)
        self.op(self.h, "sync", bots=row(bots[0], 4))
        self.assertEqual(self.a["ents"][bots[0]]["p"][0], 4)
        foe = next(k for k in bots if self.a["ents"][k]["team"] != self.a["ents"]["gamer_one"]["team"])
        victim = "gamer_one"
        for e in self.a["ents"].values(): e["p"] = [0, 0, 6]
        self.op(self.k, "sync", ev=[self.hit(victim, by=foe)])               # others can't say a bot hit somebody
        self.assertEqual(self.a["ents"][victim]["hp"], 100)
        self.op(self.h, "sync", ev=[self.hit(victim, w="rifle", by=foe)])
        self.assertEqual(self.a["ents"][victim]["hp"], 87)
        self.op(self.h, "leave")
        v = self.op(self.k, "sync")
        self.assertEqual((v["st"]["runner"], v["st"]["captain"], len(v["rows"])), ("gamer_two", "gamer_two", 6))      # a bot takes the empty place
        self.assertEqual(self.op(self.k, "sync", since=v["en"], sv=v["st"]["sv"]).get("st"), None)

    def test_picnic_park(self):
        """The fourth place: chosen like the others, people start on its own spots, its bomb sites work."""
        self.play(mode="snd", bots=False, size=1, map="park")
        self.assertEqual(self.a["map"], "park")
        m = server.arena_maps()["park"]; spots = {tuple(s) for s in m["spawns"]} | {(-x, -z) for x, z in m["spawns"]}
        for e in self.a["ents"].values(): self.assertIn((round(e["p"][0], 1), round(e["p"][2], 1)), spots)
        att = next(k for k, e in self.a["ents"].items() if e["team"] == 0); H = {"gamer_one": self.h, "gamer_two": self.k}
        for _ in range(3):
            self.op(H[att], "sync", me=self.me(att, *m["sites"][0], u="plant"))
            if self.a["ents"][att]["use"]: self.a["ents"][att]["use"][1] -= 2
        self.assertEqual(self.a["bomb"]["site"], 0)

    def test_search_and_destroy(self):
        self.play(mode="snd", bots=False, size=1, map="snow")
        att = next(k for k, e in self.a["ents"].items() if e["team"] == 0); dfn = "gamer_two" if att == "gamer_one" else "gamer_one"
        H = {"gamer_one": self.h, "gamer_two": self.k}
        self.assertEqual(self.a["bomb"]["by"], att)
        self.op(H[att], "sync", me=self.me(att, 5, 0, u="plant"))             # not here
        self.assertIsNone(self.a["ents"][att]["use"])
        self.op(H[att], "sync", me=self.me(att, 0, 9.8, u="plant"))
        self.a["ents"][att]["use"][1] -= 2
        self.op(H[att], "sync", me=self.me(att, 0, 9.8, u="plant")); self.assertEqual(self.a["bomb"]["site"], -1)      # not yet
        self.a["ents"][att]["use"][1] -= 2
        self.op(H[att], "sync", me=self.me(att, 0, 9.8, u="plant")); self.assertEqual(self.a["bomb"]["site"], 1)
        self.op(H[dfn], "sync", me=self.me(dfn, 1, 9.8, u="defuse"))
        self.a["ents"][dfn]["use"][1] -= 6
        self.op(H[dfn], "sync", me=self.me(dfn, 1, 9.8, u="defuse"))
        self.assertEqual((self.a["score"], self.a["phase"]), ([0, 1], "between"))
        self.a["until"] = 1; self.op(self.h, "sync"); self.a["until"] = 1; self.op(self.h, "sync")
        self.assertEqual((self.a["round"], self.a["phase"]), (2, "live"))
        self.a["until"] = 1; self.op(self.h, "sync")                         # time runs out: the defenders' round
        self.assertEqual(self.a["score"], [0, 2])
        self.a.update(round=3); self.a["until"] = 1; self.op(self.h, "sync")
        self.assertEqual(server.arena_attack(self.a), 1)                     # sides change

    def test_zombies(self):
        self.play(mode="zombies", size=2, bots=False)
        z = next(k for k, e in self.a["ents"].items() if e["z"])
        self.a["ents"][z]["p"] = [0, 0, 6]
        self.op(self.h, "sync", me=self.me("gamer_one", 1, 6), ev=[self.hit(z), self.hit(z)])
        self.assertNotIn(z, self.a["ents"]); self.assertGreater(self.a["ents"]["gamer_one"]["pts"], 90)
        self.a["next"] = 0; self.op(self.h, "sync")
        z = next(k for k, e in self.a["ents"].items() if e["z"])
        self.op(self.h, "sync", ev=[self.hit("gamer_two")]); self.assertEqual(self.a["ents"]["gamer_two"]["hp"], 100)        # friends can't be hit
        self.a["ents"][z]["p"] = [0, 0, 6]; self.a["ents"]["gamer_two"]["hp"] = 5
        self.op(self.k, "sync", me=self.me("gamer_two", 1, 6), ev=[self.hit("gamer_two", w="bite", by=z)])
        self.assertTrue(self.a["ents"]["gamer_two"]["down"])
        self.op(self.h, "sync", me=self.me("gamer_one", 2, 6, u="gamer_two")); self.a["ents"]["gamer_one"]["use"][1] -= 4
        self.op(self.h, "sync", me=self.me("gamer_one", 2, 6, u="gamer_two"))
        self.assertEqual((self.a["ents"]["gamer_two"]["down"], self.a["ents"]["gamer_two"]["hp"]), (0, 100))
        for e in self.a["ents"].values():
            if not e["z"]: e["down"] = server.time.time() + 9
        self.op(self.h, "sync"); self.assertEqual(self.a["phase"], "over")
        self.assertEqual(self.a["best"], 1)

    def test_strange_messages(self):
        self.play(both=False, mode="zombies")
        for kw in ({"ev": "x"}, {"ev": [1, None, {}, {"k": "h"}, {"k": "h", "to": [], "w": []}, {"k": "s", "d": "x" * 999}]}, {"me": 5}, {"me": {"l": 1, "p": ["a", None, {}], "r": [float("inf"), 1], "f": "x", "u": 7}}, {"bots": [1]}, {"bots": {"z1": 4}}, {"since": "a"}): self.op(self.h, "sync", **kw)

    def test_every_place_can_be_played(self):
        """Nobody starts inside a wall, and every place leads to every other one (as arenasim.js finds its way)."""
        node = shutil.which("node")
        if not node: self.skipTest("no node")
        app = os.path.join(ROOT, "web", "app").replace(os.sep, "/")
        js = f"""require('{app}/arenasim.js'); const m = require('{app}/arena.json'), bad = []; for (const k in m) {{ const p = new globalThis.AXArenaSim.Place(m[k]), s = m[k].spawns[0], all = [...m[k].spawns.flatMap(([x, z]) => [[x, z], [-x, -z]]), ...m[k].sites, ...m[k].zombies, ...m[k].middle];
          for (const [x, z] of all) if (!p.ok[p.cell(x, z)] || (Math.hypot(x - s[0], z - s[1]) > 1 && !p.way(s[0], s[1], x, z).length)) bad.push([k, x, z]); }} console.log(JSON.stringify(bad));"""
        self.assertEqual(json.loads(subprocess.run([node, "-e", js], capture_output=True, text=True, timeout=60).stdout), [])

    def test_every_gun_has_its_recordings(self):
        node = shutil.which("node")
        if not node: self.skipTest("no node")
        app = os.path.join(ROOT, "web", "app").replace(os.sep, "/")
        clips = json.loads(subprocess.run([node, "-e", f"globalThis.window = {{}}; require('{app}/arenasnd.js'); console.log(JSON.stringify(window.AXGunSound.CLIPS))"],
                                          capture_output=True, text=True, timeout=60).stdout)
        self.assertEqual(set(clips), {"rifle", "smg", "shotgun", "sniper", "pistol", "hands"})
        for name, parts in clips.items():
            r = self.c.get(f"/web/app/sounds/{name}.mp3")
            self.assertEqual((r.status_code, r.mimetype), (200, "audio/mpeg"))
            if name != "hands": self.assertEqual(set(parts), {"near", "far"})
            if shutil.which("ffprobe"):
                long = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f"{app}/sounds/{name}.mp3"], capture_output=True, text=True).stdout)
                self.assertTrue(all(at + n <= long for l in parts.values() for at, n in l), name)


class TestPartyGuests(Social):
    """An invite link works without an account: into that party, and nowhere else."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)
        server._rates.clear()
        self.addCleanup(self.set, require_login=False, party_guests=True, party_planet=True)
        self.h = self.user("inviter")
        self.a, self.b, self.other = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.v = self.c.post("/api/party", json={"queue": [self.a, self.b]}, headers=self.h).get_json()
        self.g = server.app.test_client()                        # a browser of its own, with its cookies

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)
        self.assertEqual((server._party_guests, server._party_guest_tokens), ({}, {}))

    def set(self, **kw):
        server.cfg_save(kw)

    def enter(self, name="Sam", client=None, **kw):
        r = (client or self.g).post("/api/party/guest", json={"code": self.v["code"], "name": name}, headers={"X-Auth-Token": ""}, **kw)
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        d = r.get_json()
        return d["party"], {"X-Auth-Token": d["token"]}

    def test_only_the_party(self):
        self.set(require_login=True)
        nobody = server.app.test_client()
        song = lambda c, rel: c.get("/api/stream_path", query_string={"path": rel}).status_code
        self.assertEqual((song(nobody, self.a), nobody.get("/api/party/look", headers={"X-Auth-Token": ""}).status_code), (401, 401))
        d = nobody.get(f"/api/party/guest?code={self.v['code']}", headers={"X-Auth-Token": ""}).get_json()
        self.assertEqual((d["host"], d["members"]), ("inviter", 1))
        v, h = self.enter()
        self.assertEqual((v["can_control"], v["can_add"], v["is_host"]), (False, False, False))
        self.assertEqual(set(v["items"]), {self.a, self.b})      # a guest has no library: titles come along
        self.assertEqual((song(self.g, self.a), song(self.g, self.b), song(self.g, self.other)), (200, 200, 401))
        self.assertEqual(self.g.get("/api/cover", query_string={"path": self.a}).status_code, 200)
        self.assertEqual(self.g.get("/api/cover", query_string={"path": self.other}).status_code, 401)
        self.assertEqual(self.g.get("/api/stream_path", query_string={"path": self.a, "token": "x"}).status_code, 401)
        for path in ("/api/library/cache", "/api/user/sessions", "/api/party", "/api/search?q=a"): self.assertIn(self.g.get(path, headers=h).status_code, (401, 404), path)
        self.assertEqual(self.g.post("/api/party/join", json={"code": self.v["code"]}, headers=h).status_code, 401)
        # Leaving takes it all away.
        self.assertEqual(self.g.post(f"/api/party/{v['id']}", json={"op": "leave"}, headers=h).status_code, 200)
        self.assertEqual((song(self.g, self.a), self.g.get(f"/api/party/{v['id']}/wait", headers=h).status_code), (401, 401))

    def test_what_a_guest_can_do(self):
        v, h = self.enter("  Sam \u202e <b> ")
        pid, me = v["id"], v["me"]
        op = lambda **d: self.g.post(f"/api/party/{pid}", json=d, headers=h).status_code
        with server._party_cv: server._parties[pid]["perm"].update(control=True, add=True)
        self.assertEqual([op(op=o) for o in ("pause", "next", "add", "play", "settings", "end")], [403] * 6)
        self.assertEqual((op(op="react", emoji=server.PARTY_REACTIONS[0]), op(op="ended", item=v["state"]["item"])), (200, 200))
        host = self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=self.h).get_json()
        self.assertEqual(host["state"]["item"], v["state"]["item"])
        self.assertEqual([m["display_name"] for m in host["members"]], ["inviter", "Sam <b> (guest)"])
        look = {k: 1 for k in server.LOOK_KEYS}
        self.assertEqual(self.g.post("/api/party/look", json={"look": look}, headers=h).get_json()["look"], look)
        self.assertEqual(self.g.post("/api/party/book", json={"book": {"groove": "9"}}, headers=h).get_json(), {"book": None, "keep": False})
        self.assertEqual(self.g.post(f"/api/party/{pid}/world", json={"since": -1}, headers=h).status_code, 200)
        w = self.c.post(f"/api/party/{pid}/world", json={"since": -1}, headers=self.h).get_json()
        self.assertEqual(w["people"][me]["look"], look)
        self.assertNotIn(me, server.users_data)
        self.assertEqual(self.c.post(f"/api/party/{pid}", json={"op": "host", "user": me}, headers=self.h).status_code, 400)

    def test_encrypted_chat(self):
        """A guest brings keys for the visit; the others seal the chat key for them like for any member."""
        keys = {"enc": "A" * server.PUBKEY_LEN, "sig": "B" * server.PUBKEY_LEN, "fp": "0" * 64}
        join = lambda k: server.app.test_client().post("/api/party/guest", json={"code": self.v["code"], "name": "Sam", "keys": k}).get_json()
        d = join(dict(keys, extra="x"))
        me, h, pid = d["party"]["me"], {"X-Auth-Token": d["token"]}, self.v["id"]
        who = lambda: {m["username"]: m["keys"] for m in self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=self.h).get_json()["members"]}
        self.assertEqual(who()[me], dict(keys, v=1))
        self.assertIsNone(join({"enc": "short"})["party"]["members"][-1]["keys"])
        wrap = lambda by: {"e": "C" * server.PUBKEY_LEN, "iv": "D" * 16, "ct": "E" * 64, "sig": "F" * 86, "by": by}
        op = lambda h, **k: self.c.post(f"/api/party/{pid}", json=k, headers=h)
        self.assertEqual(op(self.h, op="keys", v=1, wraps={u: wrap("inviter") for u in ("inviter", me)}).status_code, 200)
        self.assertEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=h).get_json()["my_wrap"], wrap("inviter"))
        self.assertEqual(op(h, op="keys", v=2, wraps={me: wrap(me)}).status_code, 409)           # a new key is the host's to make
        self.assertEqual(op(h, op="chat", v=1, iv="D" * 16, ct="E" * 40).status_code, 200)
        self.assertEqual(op(h, op="chat", text="hello").status_code, 400)                         # never as plain text
        self.assertEqual(self.c.get(f"/api/party/{pid}/chat", headers=h).get_json()["chat"][0]["user"], me)
        self.assertEqual(op(self.h, op="kick", user=me).status_code, 200)
        self.assertEqual(self.c.get(f"/api/party/{pid}/chat", headers=h).status_code, 410)

    def test_host_leaves_or_removes(self):
        v, h = self.enter()
        _, h2 = self.enter("Alex", client=server.app.test_client())
        kick = self.c.post(f"/api/party/{v['id']}", json={"op": "kick", "user": v["me"]}, headers=self.h)
        self.assertEqual((kick.status_code, self.g.get(f"/api/party/{v['id']}/wait", headers=h).status_code), (200, 410))
        self.c.post(f"/api/party/{v['id']}", json={"op": "leave"}, headers=self.h)         # only a guest left: it's over
        self.assertEqual(server.app.test_client().get(f"/api/party/{v['id']}/wait", headers=h2).status_code, 410)
        self.assertEqual(self.g.get(f"/api/party/guest?code={self.v['code']}").status_code, 404)

    def test_joining(self):
        bad = lambda **d: self.g.post("/api/party/guest", json=d, headers={"X-Auth-Token": ""}).status_code
        self.assertEqual((bad(code="NOPE99", name="Sam"), bad(code=self.v["code"], name="  ")), (404, 400))
        self.enter()
        r = self.g.post("/api/party/guest", json={"code": self.v["code"], "name": "Sam"}).get_json()      # the page again: the cookie knows
        self.assertEqual(len(r["party"]["members"]), 2)
        self.set(party_guests=False)
        self.assertEqual((bad(code=self.v["code"], name="Sam"), self.g.get("/api/party/look", headers={"X-Auth-Token": r["token"]}).status_code), (403, 410))
        self.set(party_guests=True)
        server._rates.clear()
        self.assertEqual([bad(code="NOPE99", name="x") for _ in range(41)][-2:], [404, 429])

    def test_the_link(self):
        r = self.g.get(f"/party/{self.v['code'].lower()}")
        self.assertEqual(r.status_code, 200)
        self.assertIn(f'"to": "/?party={self.v["code"]}"'.encode(), r.data)
        self.assertIn(b"/web/app/partyguest.js?v=", r.data)
        self.assertIn(b"&planet=1", self.g.get(f"/party/{self.v['code']}?planet=1").data)
        self.c.post(f"/api/party/{self.v['id']}/world", json={"since": -1}, headers=self.h)
        self.assertIn(b"&planet=1", self.g.get(f"/party/{self.v['code']}").data)      # somebody's there: that's where it leads
        self.assertNotIn(b"<script>alert", self.g.get("/party/%3Cscript%3Ealert").data)
        self.set(party_planet=False)
        r = self.g.get(f"/party/{self.v['code']}?planet=1")
        self.assertEqual((r.status_code, r.headers["Location"]), (302, f"/?party={self.v['code']}&signin=1"))


class TestPartyExternal(Social):
    """External songs (a library source's) in listening parties: whoever adds one must be allowed to use the source;
    then everyone in the party hears it and sees its artwork, also people the source doesn't play for otherwise.
    An admin switch turns it off."""
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)       # TestPartyGoesOn
        self.h, self.g, self.out = self.user("pxhost"), self.user("pxguest"), self.user("pxout")
        self.one = self.rel("Opening")
        self.public = None
        api = self.api = server.PluginAPI("pxplug", {"name": "Px Plugin"})
        kw = dict(stream=lambda i: server.Response(b"audio of " + i.encode(), mimetype="audio/mp4"),
                  cover=lambda i: server.Response(b"art of " + i.encode(), mimetype="image/jpeg"),
                  ready=lambda: (True, "") if api.user() == "pxhost" else (False, "Only for some."))
        api.source("px", "Px Away", search=lambda q: {"songs": []}, **kw)
        src = server.LIBRARY_SOURCES["px"]
        src["public"] = lambda: self.public if self.public is not None else True
        self.settings(library_source_px=True, party_external=True)
        self.art = "https://img.example/cover.jpg"
        self.signed = "/api/sources/px/art?" + server.urllib.parse.urlencode({"u": self.art, "s": server._art_sig("px", self.art)})
        self.item = {"id": "s1", "src": "px", "path": "@px/s1", "title": "Far Tune", "artists": ["Someone"], "album": "Far", "duration": 200,
                     "cover": self.signed, "evil": "<script>", "rel": None}

    def tearDown(self):
        with server._party_cv:
            for p in list(server._parties.values()): server._party_end(p)
        server._plugin_unregister("pxplug")
        self.settings(library_source_px=False, party_external=True)

    def op(self, pid, h, **d):
        return self.c.post(f"/api/party/{pid}", json=d, headers=h)

    def start(self):
        v = self.c.post("/api/party", json={"queue": [self.one, "@px/s1"], "items": {"@px/s1": self.item}}, headers=self.h).get_json()
        self.c.post("/api/party/join", json={"code": v["code"]}, headers=self.g)
        return v

    def test_external_songs_play_for_the_whole_party(self):
        v = self.start()
        pid = v["id"]
        self.assertEqual([q["r"] for q in v["queue"]], ["@px/s1"])
        it = v["items"]["@px/s1"]
        self.assertEqual((it["title"], it["artists"], it["src"], it["path"], it["cover"], it["duration"]), ("Far Tune", ["Someone"], "px", "@px/s1", self.signed, 200.0))
        self.assertNotIn("evil", it)
        # The guest can't use the source in the player, but hears it in the party: audio, its cover and its artwork.
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).data, b"audio of s1")
        self.assertEqual(self.c.get("/api/cover", query_string={"path": "@px/s1"}, headers=self.g).data, b"art of s1")
        orig = server.fetch_bytes
        server.fetch_bytes = lambda url, **k: b"\xff\xd8 picture" if url == self.art else None
        self.settings(share_external=False)               # so it's the party that lets them see it, not a shared link
        try:
            self.assertEqual(self.c.get(self.signed, headers=self.g).data, b"\xff\xd8 picture")
            self.assertEqual(self.c.get(self.signed, headers=self.out).status_code, 403)          # not in the party
        finally: server.fetch_bytes = orig; self.settings(share_external=True)
        # Not other songs of the source, and not for people outside the party.
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s2"}, headers=self.g).status_code, 403)
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.out).status_code, 403)
        # Next: the External song plays, with its length from the source.
        st = self.op(pid, self.h, op="next").get_json()["state"]
        self.assertEqual((st["rel"], st["dur"]), ("@px/s1", 200.0))
        self.assertEqual(self.c.get(f"/api/party/{pid}/wait?rev=-1", headers=self.g).get_json()["items"]["@px/s1"]["title"], "Far Tune")
        # The guest may not add the source's songs themselves (the source doesn't play for them)...
        r = self.op(pid, self.g, op="add", rels=["@px/s2"], items={"@px/s2": dict(self.item, id="s2", path="@px/s2")})
        self.assertEqual((r.status_code, r.get_json()["error"]), (400, "Only for some."))
        # ...but the host may, also with "play now", and an unsigned cover isn't kept.
        r = self.op(pid, self.h, op="play", rel="@px/s3", items={"@px/s3": dict(self.item, id="s3", path="@px/s3", cover="https://elsewhere.example/x.jpg")}).get_json()
        self.assertEqual(r["state"]["rel"], "@px/s3")
        self.assertNotIn("cover", r["items"]["@px/s3"])
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s3"}, headers=self.g).data, b"audio of s3")
        # Once the guest leaves, it's theirs no more.
        self.op(pid, self.g, op="leave")
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).status_code, 403)

    def test_switches_and_the_sources_say(self):
        v = self.start()
        pid = v["id"]
        # A source that says it doesn't play for everyone (public()) plays only for those it lets in.
        self.public = (False, "Not for all.")
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).status_code, 403)
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.h).data, b"audio of s1")
        self.public = None
        # The source turned off: nothing plays from it.
        self.settings(library_source_px=False)
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).status_code, 403)
        r = self.op(pid, self.h, op="add", rels=["@px/s4"], items={"@px/s4": dict(self.item, id="s4")})
        self.assertEqual(r.status_code, 400)
        self.settings(library_source_px=True)
        # The admin switch off: no External songs join parties, and those in one stop playing for guests.
        self.settings(party_external=False)
        self.assertEqual((server.SCHEMA_FIELDS["party_external"]["type"], server.SCHEMA_FIELDS["party_external"]["default"]), ("bool", True))
        r = self.op(pid, self.h, op="add", rels=["@px/s4"], items={"@px/s4": dict(self.item, id="s4")})
        self.assertEqual((r.status_code, r.get_json()["error"]), (400, "External music can't be played in listening parties on this server."))
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).status_code, 403)
        self.op(pid, self.h, op="end")
        v = self.c.post("/api/party", json={"queue": ["@px/s1", self.one], "items": {"@px/s1": self.item}}, headers=self.h).get_json()
        self.assertEqual((v["state"]["rel"], v["queue"], v["items"]), (self.one, [], {}))
        # Bad paths and ids are refused either way.
        self.settings(party_external=True)
        for bad in ("@px/../x", "@nope/s1", "@px/" + "x" * 200):
            self.assertEqual(self.op(v["id"], self.h, op="add", rels=[bad]).status_code, 400, bad)

    def test_items_are_forgotten_with_the_songs(self):
        v = self.start()
        pid = v["id"]
        qid = v["queue"][0]["id"]
        self.assertIn("@px/s1", server._parties[pid]["items"])
        self.op(pid, self.h, op="remove", id=qid)
        # Still in the feed ("added …"), so kept for now; gone from the party when nothing mentions it.
        with server._party_cv:
            p = server._parties[pid]
            p["feed"].clear()
            server._party_tidy(p)
            self.assertEqual(p["items"], {})
        self.assertEqual(self.c.get("/api/stream_path", query_string={"path": "@px/s1"}, headers=self.g).status_code, 403)


class TestQuickSignIn(Social):
    """Sign in with another device: a waiting device shows a code / QR code, a signed-in account approves it, and the
    waiting device collects a login token once. Codes expire, are single-use and rate-limited."""
    UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0"}

    def setUp(self):
        super().setUp()
        server._qs.clear(); server._qs_fails.clear()
        for k in [k for k in server._rates if isinstance(k, tuple) and str(k[0]).startswith("qs-")]: server._rates.pop(k, None)
        self.settings(quick_signin=True, maintenance_mode=False)
        self.h = self.user("qsowner")
        self.w = server.app.test_client()   # the device that isn't signed in

    def tearDown(self):
        self.settings(quick_signin=True, maintenance_mode=False)
        with server.users_lock: server.users_data["qsowner"]["disabled"] = False

    def start(self, **body):
        r = self.w.post("/api/auth/device/start", json=body, headers=self.UA)
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def poll(self, s, poll=None):
        return self.w.post("/api/auth/device/poll", json={"id": s["id"], "poll": poll or s["poll"]})

    def test_code_approved_signs_the_waiting_device_in_once(self):
        s = self.start()
        self.assertRegex(s["code"], r"^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$")
        self.assertTrue(s["link"].endswith("/link#" + server._qs[s["id"]]["secret"]))
        self.assertEqual(s["expires_in"], 300)
        size = len(s["qr"])
        self.assertTrue(size >= 21 and (size - 17) % 4 == 0 and all(len(r) == size for r in s["qr"]))
        self.assertEqual(self.poll(s).get_json()["state"], "pending")
        self.assertEqual(self.poll(s, "x" * 32).status_code, 410)          # someone else's poll key
        f = self.c.post("/api/auth/device/find", json={"code": s["code"].lower().replace("-", " ")}, headers=self.h).get_json()
        self.assertEqual(f["device"], "Firefox on Linux")
        self.assertTrue(f["same_network"])
        r = self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h).get_json()
        self.assertEqual(r, {"ok": True, "approved": True, "device": "Firefox on Linux"})
        # The code is used up: it can't be approved again or found.
        self.assertEqual(self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h).status_code, 404)
        d = self.poll(s).get_json()
        self.assertEqual((d["state"], d["username"]), ("approved", "qsowner"))
        tok = {"X-Auth-Token": d["token"]}
        self.assertTrue(self.c.get("/api/user/sync", headers=tok).get_json()["authenticated"])
        self.assertEqual(self.poll(s).status_code, 410)                    # collected once
        self.assertTrue(self.w.get("/api/user/sync").get_json()["authenticated"])   # the waiting browser has a session too
        devices = self.c.get("/api/user/sessions", headers=tok).get_json()["sessions"]
        self.assertTrue(any(x["current"] for x in devices))
        log = [e["msg"] for e in list(server._activity)[-5:] if e.get("who") == "qsowner"]
        self.assertIn("Approved a sign-in on Firefox on Linux", log)
        self.assertIn("Signed in on Firefox on Linux with another device", log)

    def test_qr_secret_and_turning_it_down(self):
        s = self.start(app="Axdio for Android")
        self.assertEqual(s["device"], "Firefox on Linux")                  # a browser is named by its browser, not what it claims
        secret = s["link"].split("#", 1)[1]
        self.assertEqual(self.c.post("/api/auth/device/find", json={"secret": secret}, headers=self.h).status_code, 200)
        self.assertEqual(self.c.post("/api/auth/device/find", json={"secret": secret[:-1] + ("A" if secret[-1] != "A" else "B")}, headers=self.h).status_code, 404)
        self.c.post("/api/auth/device/approve", json={"secret": secret, "approve": False}, headers=self.h)
        d = self.poll(s).get_json()
        self.assertEqual(d["state"], "denied")
        self.assertNotIn("token", d)
        self.assertEqual(self.poll(s).status_code, 410)
        app = self.w.post("/api/auth/device/start", json={"app": "Axdio for Android<script>"}, headers={"User-Agent": "Axdio-Android/1.0"}).get_json()
        self.assertEqual(app["device"], "Axdio for Androidscript")

    def test_approving_needs_a_signed_in_working_account(self):
        s = self.start()
        for path in ("/api/auth/device/find", "/api/auth/device/approve"):
            self.assertEqual(server.app.test_client().post(path, json={"code": s["code"], "approve": True}).status_code, 401)
        with server.users_lock: server.users_data["qsowner"]["disabled"] = True
        self.assertEqual(self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h).status_code, 401)
        with server.users_lock: server.users_data["qsowner"]["disabled"] = False
        self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h)
        with server.users_lock: server.users_data["qsowner"]["disabled"] = True   # disabled between approval and collection
        self.assertEqual(self.poll(s).status_code, 403)

    def test_codes_expire(self):
        s = self.start()
        server._qs[s["id"]]["t"] -= 301
        self.assertEqual(self.c.post("/api/auth/device/find", json={"code": s["code"]}, headers=self.h).status_code, 404)
        self.assertEqual(self.poll(s).status_code, 410)
        s = self.start()
        self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h)
        server._qs[s["id"]]["t"] -= 301                                     # approved but never collected
        self.assertEqual(self.poll(s).status_code, 410)

    def test_rate_limits(self):
        s = self.start()
        for i in range(10):
            self.assertEqual(self.c.post("/api/auth/device/find", json={"code": "ABCD-EFG" + "HJKLMNPQRS"[i]}, headers=self.h).status_code, 404)
        self.assertEqual(self.c.post("/api/auth/device/find", json={"code": s["code"]}, headers=self.h).status_code, 429)
        self.assertEqual(self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h).status_code, 429)
        for _ in range(11): self.w.post("/api/auth/device/start", json={}, headers=self.UA)
        self.assertEqual(self.w.post("/api/auth/device/start", json={}, headers=self.UA).status_code, 429)

    def test_switch_maintenance_and_private_server(self):
        self.assertTrue(self.c.get("/api/branding").get_json()["settings"]["features"]["quick_signin"])
        self.assertIn("quick_signin", [f["key"] for sec in server.ADMIN_SCHEMA for f in sec["fields"]])
        self.settings(require_login=True)
        try:
            s = self.start()                                                # works on a private server (like the login form)
            self.assertEqual(self.w.get("/link").status_code, 200)
        finally: self.settings(require_login=False)
        self.settings(maintenance_mode=True)
        self.assertEqual(self.c.post("/api/auth/device/approve", json={"code": s["code"], "approve": True}, headers=self.h).status_code, 503)
        self.settings(maintenance_mode=False)
        self.settings(quick_signin=False)
        self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["quick_signin"])
        for path in ("start", "poll", "find", "approve"):
            self.assertEqual(self.w.post("/api/auth/device/" + path, json={}).status_code, 403)

    def test_qr_matrix(self):
        m = server.qr_matrix("https://music.example.com/link#" + "a" * 31)
        self.assertEqual(len(m), 33)                                        # version 4
        finder = ["1111111", "1000001", "1011101", "1011101", "1011101", "1000001", "1111111"]
        self.assertEqual([r[:7] for r in m[:7]], finder)
        self.assertEqual([r[-7:] for r in m[:7]], finder)
        self.assertEqual([r[:7] for r in m[-7:]], finder)
        self.assertEqual(m[6][8:-8], "10" * ((len(m) - 16) // 2) + "1")   # timing pattern
        self.assertIsNone(server.qr_matrix("x" * 300))


class TestLyricsSync(Social):
    """Admins time a song's lyrics in the player: saved as song.lrc (or in Axdio's store), read before LRCLIB."""
    LRC = "[ar:Band]\n[ti:Song]\n[00:01.50]First line\n[00:04.00]Second line\n[00:07.25]"

    def setUp(self):
        super().setUp()
        self.ha = self.user("lyradmin")
        with server.users_lock: server.users_data["lyradmin"]["is_admin"] = True
        self.hl = self.user("lyrlistener")
        self.rel = "LyrSync/Album/01 - Song.flac"
        self.p = MUSIC / self.rel
        self.p.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=500:duration=1",
                        "-metadata", "title=Song", "-metadata", "artist=Band", str(self.p)], check=True)
        server.refresh_library_entry(self.rel)
        self.settings(feature_lyrics=True, feature_lyrics_editor=True)
        self.offline = unittest.mock.patch.object(server.urllib.request, "urlopen", side_effect=OSError("no network in tests"))
        self.offline.start()

    def tearDown(self):
        self.offline.stop()
        os.chmod(self.p.parent, 0o755)
        self.p.with_suffix(".lrc").unlink(missing_ok=True)
        server._lyrics_store_file(self.rel).unlink(missing_ok=True)
        self.p.unlink(missing_ok=True)
        with server.library_cache_lock: server.library_cache_data.pop(self.rel, None)
        server.rebuild_in_memory_tree()
        self.settings(feature_lyrics=True, feature_lyrics_editor=True)
        super().tearDown()

    def lyrics(self, path=None):
        return self.c.get("/api/lyrics", query_string={"artist": "Band", "title": "Song", "path": path or self.rel}, headers=self.hl).get_json()

    def save(self, lrc, headers=None, path=None):
        return self.c.post("/api/lyrics/save", json={"path": path or self.rel, "lrc": lrc}, headers=headers or self.ha)

    def test_only_admins_and_only_when_on(self):
        self.assertTrue(self.c.get("/api/tags/editor", headers=self.ha).get_json()["can_lyrics"])
        self.assertFalse(self.c.get("/api/tags/editor", headers=self.hl).get_json()["can_lyrics"])
        self.assertEqual(self.save(self.LRC, self.hl).status_code, 403)
        self.assertEqual(server.app.test_client().post("/api/lyrics/save", json={"path": self.rel, "lrc": self.LRC}).status_code, 403)
        for off in ("feature_lyrics_editor", "feature_lyrics"):
            self.settings(**{off: False})
            self.assertFalse(self.c.get("/api/tags/editor", headers=self.ha).get_json()["can_lyrics"])
            self.assertEqual(self.save(self.LRC).status_code, 403)
            self.settings(**{off: True})
        self.assertFalse(self.p.with_suffix(".lrc").exists())

    def test_save_next_to_song_read_first_and_undo(self):
        self.assertEqual(self.lyrics(), {"synced": None, "plain": None})          # nothing of its own, LRCLIB unreachable
        d = self.save(self.LRC + "\n\n").get_json()
        self.assertEqual((d["where"], d["previous"]), ("file", None))
        self.assertEqual(self.p.with_suffix(".lrc").read_text(encoding="utf-8"), self.LRC + "\n")
        got = self.lyrics()
        self.assertEqual(got["synced"], self.LRC)
        self.assertEqual(got["plain"], "First line\nSecond line")
        self.assertEqual(got["own"], "file")
        self.assertTrue(self.save(self.LRC).get_json()["unchanged"])
        # Retimed: the answer carries the old lyrics, and saving those back is the undo.
        d = self.save(self.LRC.replace("01.50", "01.80")).get_json()
        self.assertEqual(d["previous"], self.LRC)
        self.assertIn("[00:01.80]", self.lyrics()["synced"])
        self.save(d["previous"])
        self.assertEqual(self.lyrics()["synced"], self.LRC)
        # Undo of a first save: "" takes them off.
        self.assertIsNone(self.save("").get_json()["where"])
        self.assertFalse(self.p.with_suffix(".lrc").exists())
        self.assertEqual(self.lyrics()["synced"], None)
        # Subsonic apps get them too.
        self.save(self.LRC)
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.hl).get_json()["password"]
        auth = {"u": "lyrlistener", "t": hashlib.md5((pw + "s4").encode()).hexdigest(), "s": "s4", "v": "1.16.1", "c": "test", "f": "json"}
        found = self.c.get("/rest/search3", query_string={"query": "Song", "songCount": 50, **auth}).get_json()["subsonic-response"]["searchResult3"]["song"]
        sid = next(x["id"] for x in found if x["path"] == self.rel)
        r = self.c.get("/rest/getLyricsBySongId", query_string={"id": sid, **auth}).get_json()["subsonic-response"]
        lines = r["lyricsList"]["structuredLyrics"][0]["line"]
        self.assertEqual([(l["start"], l["value"]) for l in lines], [(1500, "First line"), (4000, "Second line"), (7250, "")])

    def test_plain_lyrics_and_lrc_files_from_elsewhere(self):
        self.save("Just words\nNo timing")
        self.assertEqual(self.lyrics()["synced"], None)
        self.assertEqual(self.lyrics()["plain"], "Just words\nNo timing")
        # A .lrc written by another app (with a BOM) is used as it is.
        self.p.with_suffix(".lrc").write_bytes("\ufeff[00:02.00]From another app\r\n".encode("utf-8"))
        self.assertEqual(self.lyrics()["plain"], "From another app")

    def test_read_only_folder_goes_to_the_store(self):
        os.chmod(self.p.parent, 0o555)
        if os.access(self.p.parent, os.W_OK): self.skipTest("running as root")
        d = self.save(self.LRC).get_json()
        self.assertEqual(d["where"], "store")
        self.assertFalse(self.p.with_suffix(".lrc").exists())
        self.assertEqual(self.lyrics()["own"], "store")
        self.assertEqual(self.lyrics()["synced"], self.LRC)
        self.save("")
        self.assertFalse(server._lyrics_store_file(self.rel).exists())
        self.assertEqual(self.lyrics()["synced"], None)

    def test_bad_input_and_paths_outside_the_library(self):
        self.assertEqual(self.save(self.LRC, path="../../etc/passwd").status_code, 400)
        self.assertEqual(self.save(self.LRC, path="LyrSync/Album/missing.flac").status_code, 400)
        self.assertEqual(self.save(None).status_code, 400)
        self.assertEqual(self.save("   \n  ").status_code, 400)
        self.assertEqual(self.save("[ar:Only a header]").status_code, 400)
        self.assertEqual(self.save("x" * (server.LYRICS_MAX_BYTES + 1)).status_code, 400)
        self.assertFalse(self.p.with_suffix(".lrc").exists())
        self.save("[00:01.00]A\x00B\x1b line")
        self.assertEqual(self.p.with_suffix(".lrc").read_text(encoding="utf-8"), "[00:01.00]AB line\n")
        # A path outside the library is never read, even with a lyrics file there.
        (MUSIC / "LyrSync" / "stray.lrc").write_text("[00:01.00]secret", encoding="utf-8")
        try: self.assertEqual(self.lyrics("LyrSync/stray.flac")["synced"], None)
        finally: (MUSIC / "LyrSync" / "stray.lrc").unlink()


class TestTagEditor(Social):
    """Admins edit songs' and albums' tags and covers from the player; each change can be undone."""
    def song(self, rel, title, artist, cover=None, **tags):
        p = MUSIC / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        meta = sum([["-metadata", f"{k}={v}"] for k, v in dict(title=title, artist=artist, **tags).items() if v], [])
        codec = {".ogg": ["-c:a", "libvorbis"], ".opus": ["-c:a", "libopus"]}.get(p.suffix, [])
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=500:duration=1", *codec, *meta, str(p)], check=True)
        if cover: server.write_track_tags(p, {}, cover=cover)
        server.refresh_library_entry(rel)
        self.made.append(rel)
        return p

    def setUp(self):
        super().setUp()
        self.made = []
        self.ha = self.user("tagadmin")
        with server.users_lock: server.users_data["tagadmin"]["is_admin"] = True
        self.hl = self.user("taglistener")
        self.settings(feature_tag_editor=True)

    def tearDown(self):
        for rel in self.made:
            (MUSIC / rel).unlink(missing_ok=True)
            with server.library_cache_lock: server.library_cache_data.pop(rel, None)
        server.rebuild_in_memory_tree()
        self.settings(feature_tag_editor=True)
        super().tearDown()

    def save(self, rels, headers=None, **body):
        return self.c.post("/api/tags/save", json=dict(rels=rels, **body), headers=headers or self.ha)

    def test_only_admins_and_only_when_on(self):
        rel = "TagEd/One/01 - Song.flac"
        self.song(rel, "Song", "Band")
        self.assertTrue(self.c.get("/api/tags/editor", headers=self.ha).get_json()["can_edit"])
        self.assertFalse(self.c.get("/api/tags/editor", headers=self.hl).get_json()["can_edit"])
        self.assertFalse(server.app.test_client().get("/api/tags/editor").get_json()["can_edit"])
        self.assertEqual(self.save([rel], self.hl, set={"title": "Mine"}).status_code, 403)
        self.assertEqual(self.c.post("/api/tags/editor", json={"rels": [rel]}, headers=self.hl).status_code, 403)
        self.assertEqual(self.c.post("/api/tags/undo", json={"ids": ["x"]}, headers=self.hl).status_code, 403)
        self.settings(feature_tag_editor=False)
        self.assertFalse(self.c.get("/api/tags/editor", headers=self.ha).get_json()["can_edit"])
        self.assertEqual(self.save([rel], set={"title": "Off"}).status_code, 403)
        self.assertEqual(server.read_track_tags(MUSIC / rel)["title"], "Song")

    def test_edit_one_song_and_undo(self):
        rel = "TagEd/Two/03 - Old Name.flac"
        p = self.song(rel, "Old Name", "Band", album="Two", genre="Rock", date="2001", tracknumber="3")
        r = self.c.post("/api/tags/editor", json={"rels": [rel]}, headers=self.ha).get_json()["songs"][0]
        self.assertEqual((r["title"], r["artists"], r["album"], r["genre"], r["date"], r["tracknumber"], r["writable"]),
                         ("Old Name", "Band", "Two", "Rock", "2001", "3", True))
        d = self.save([rel], set={"title": "New Name", "artists": "Band; Guest", "date": "2019-05-31", "genre": "", "tracknumber": "4/12"}).get_json()
        self.assertEqual(d["changed"], 1)
        t = server.read_track_tags(p)
        self.assertEqual((t["title"], t["artists"], t["date"], t["genre"], t["tracknumber"]), ("New Name", ["Band", "Guest"], "2019-05-31", "", "4/12"))
        self.assertEqual(server.library_cache_data[rel]["title"], "New Name")
        self.assertEqual(server.library_cache_data[rel]["track_number"], "4")          # "4 of 12" is track 4 in the library
        self.assertIn(rel, json.dumps(server.cached_prebuilt_tree))
        hist = json.loads(server.TAGFIX_HISTORY.read_text())
        self.assertEqual(hist[0]["id"], d["ids"][0])
        self.assertIn("tagadmin", hist[0]["how"])
        # Saving the same again changes nothing.
        self.assertEqual(self.save([rel], set={"title": "New Name"}).get_json()["changed"], 0)
        u = self.c.post("/api/tags/undo", json={"ids": d["ids"]}, headers=self.ha).get_json()
        self.assertEqual(u["undone"], 1)
        t = server.read_track_tags(p)
        self.assertEqual((t["title"], t["artists"], t["date"], t["genre"], t["tracknumber"]), ("Old Name", ["Band"], "2001", "Rock", "3"))
        self.assertEqual(server.library_cache_data[rel]["title"], "Old Name")

    def test_edit_an_album(self):
        a, b = "TagEd/Alb/01 - A.flac", "TagEd/Alb/02 - B.flac"
        self.song(a, "A", "Band", album="Albm", genre="Pop")
        self.song(b, "B", "Band", album="Album", genre="Rock")
        rows = self.c.post("/api/tags/editor", json={"rels": [a, b]}, headers=self.ha).get_json()["songs"]
        self.assertEqual([r["album"] for r in rows], ["Albm", "Album"])
        # A title or track number for a whole album is refused.
        r = self.save([a, b], set={"title": "Same"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("one song at a time", r.get_json()["error"])
        d = self.save([a, b], set={"album": "Album", "albumartist": "Band"}).get_json()
        self.assertEqual(d["changed"], 2)
        self.assertEqual([server.read_track_tags(MUSIC / x)["album"] for x in (a, b)], ["Album", "Album"])
        self.assertEqual(server.read_track_tags(MUSIC / b)["genre"], "Rock")              # not asked for: left alone
        # B's album was already right: its undo only puts back what changed for it (the album artist).
        self.c.post("/api/tags/undo", json={"ids": d["ids"]}, headers=self.ha)
        self.assertEqual([server.read_track_tags(MUSIC / x)["album"] for x in (a, b)], ["Albm", "Album"])
        self.assertEqual(server.read_track_tags(MUSIC / b)["albumartist"], "")

    def test_covers_and_undo(self):
        old, new = image_bytes("mjpeg", "64x64"), image_bytes("png", "80x80")
        rel, bare = "TagEd/Cov/01 - C.flac", "TagEd/Cov/02 - D.flac"
        p = self.song(rel, "C", "Band", cover=old)
        q = self.song(bare, "D", "Band")
        self.assertIsNone(server._cover_bytes(q))
        import base64
        d = self.save([rel, bare], cover="data:image/png;base64," + base64.b64encode(new).decode()).get_json()
        self.assertEqual(d["changed"], 2)
        self.assertEqual((server._cover_bytes(p), server._cover_bytes(q)), (new, new))
        self.assertTrue(server.library_cache_data[rel].get("cover_v"))                  # players load the new picture
        self.assertTrue(any(server.TAG_EDIT_COVERS.iterdir()))
        self.c.post("/api/tags/undo", json={"ids": d["ids"]}, headers=self.ha)
        self.assertEqual(server._cover_bytes(p), old)                                    # the old cover is back
        self.assertIsNone(server._cover_bytes(q))                                        # none before: none again
        # Taking a cover off, and undoing that.
        d = self.save([rel], remove_cover=True).get_json()
        self.assertIsNone(server._cover_bytes(p))
        self.c.post("/api/tags/undo", json={"ids": d["ids"]}, headers=self.ha)
        self.assertEqual(server._cover_bytes(p), old)
        # Not a picture, or too big.
        self.assertIn("JPEG or PNG", self.save([rel], cover=base64.b64encode(b"GIF89a" + b"0" * 20).decode()).get_json()["error"])
        self.assertIn("can't be read", self.save([rel], cover="@@not base64@@").get_json()["error"])
        self.assertEqual(self.save([rel], cover=base64.b64encode(b"\xff\xd8\xff" + b"0" * (11 * 1024 * 1024)).decode()).status_code, 400)

    def test_bad_input(self):
        rel = "TagEd/Bad/01 - E.flac"
        self.song(rel, "E", "Band")
        for body, says in (({"set": {"date": "last year"}}, "2019"), ({"set": {"tracknumber": "three"}}, "numbers"),
                           ({"set": {"title": "  "}}, "needs a title"), ({"set": {"artists": " ; "}}, "needs an artist"),
                           ({"set": {"lyrics": "x"}}, "doesn't edit"), ({"set": {"album": "x" * 501}}, "too long"), ({}, "Nothing to change")):
            r = self.save([rel], **body)
            self.assertEqual(r.status_code, 400, body)
            self.assertIn(says, r.get_json()["error"])
        for rels in ([], ["nope/x.flac"], ["../../etc/passwd"], "TagEd/Bad/01 - E.flac", [rel] * 1 + [f"x{i}" for i in range(600)]):
            self.assertEqual(self.save(rels, set={"album": "Z"}).status_code, 400, str(rels)[:40])
        # Control characters and doubled spaces are cleaned up.
        self.save([rel], set={"album": "Two\nLines   here"})
        self.assertEqual(server.read_track_tags(MUSIC / rel)["album"], "Two Lines here")

    def test_every_format(self):
        cover = image_bytes("mjpeg", "48x48")
        for ext in (".mp3", ".m4a", ".ogg", ".opus", ".wav"):
            rel = f"TagEd/Fmt/song{ext}"
            p = self.song(rel, "Before", "Band", album="Old")
            was = server.read_track_tags(p)                 # (ffmpeg writes WAV tags where Axdio doesn't read them: none)
            d = self.save([rel], set={"title": "After", "album": "New", "discnumber": "2", "date": "1999"}, cover="data:image/jpeg;base64," + __import__("base64").b64encode(cover).decode())
            self.assertEqual(d.get_json().get("changed"), 1, (ext, d.get_json()))
            t = server.read_track_tags(p)
            self.assertEqual((t["title"], t["album"], t["discnumber"], t["date"][:4], t["has_cover"]), ("After", "New", "2", "1999", True), ext)
            self.assertEqual(server._cover_bytes(p), cover, ext)
            self.assertEqual(server.library_cache_data[rel]["title"], "After", ext)
            self.c.post("/api/tags/undo", json={"ids": d.get_json()["ids"]}, headers=self.ha)
            t = server.read_track_tags(p)
            self.assertEqual((t["title"], t["album"], t["discnumber"], t["has_cover"]), (was["title"], was["album"], "", False), ext)


class TestFastLibraryHelpers(Base):
    """The faster index and scan paths (performance pass) give the same answers as before."""

    def test_stem_and_titles(self):
        from pathlib import Path
        for rel in ["A/B/01 - Song.flac", "x.mp3", "A/.hidden.mp3", "A/b.c/track.tar.mp3", "noext", "A/B/02. Two.m4a"]:
            self.assertEqual(server._stem(rel), Path(rel).stem, rel)
        self.assertEqual(server.sanitize_title_and_extract_num("Song (Official Video)", "A/03 - x.mp3"), ("Song", 3))
        self.assertEqual(server.sanitize_title_and_extract_num("07 - Intro", ""), ("Intro", 7))
        self.assertEqual(server.sanitize_title_and_extract_num("  Plain  ", "A/Plain.mp3"), ("Plain", None))
        self.assertEqual(server.sanitize_title_and_extract_num("(Lyrics)", ""), ("(Lyrics)", None))

    def test_is_book(self):
        rules = {"folders": {"audiobooks"}, "genres": {"audiobook", "spoken word"}}
        self.assertTrue(server.is_book("Audiobooks/Author/1.mp3", {}, rules))
        self.assertTrue(server.is_book("Music\\Audiobooks\\1.mp3", {}, rules))
        self.assertFalse(server.is_book("Audiobooks.mp3", {}, rules))
        self.assertTrue(server.is_book("A/1.mp3", {"genre": "Rock; Spoken Word"}, rules))
        self.assertFalse(server.is_book("A/1.mp3", {"genre": "Rock"}, rules))
        self.assertTrue(server.is_book("A/1.m4b", {}, rules))
        self.assertFalse(server.is_book("Audiobooks/1.mp3", {}, None))

    def test_index_from_awkward_entries(self):
        """_tree_from (the index the apps get): fallbacks, track numbers and order, as before it was made quicker."""
        import gc
        items = [("Ann/Al/03 - Third.mp3", {"title": "", "artist": "Ann", "album": "Al"}),
                 ("Ann/Al/x.mp3", {"title": "02 Second (Official Video)", "artist": ["Ann", "Bob"], "album": "Al", "art_file": "c.jpg"}),
                 ("Ann/Al/y.mp3", {"title": "first", "artist": "Ann feat. Cy", "album": "Al", "track_number": "1/12"}),
                 ("Ann/Al/09 - z.mp3", {"title": "Zero", "artist": "Ann", "album": "Al", "track_number": 0}),
                 ("Ann/Al/b.mp3", {"title": "b", "artist": "Ann", "album": "Al", "share_token": None}),
                 ("Ann/Al/a.mp3", {"title": "B", "artist": "Ann", "album": "Al"}),
                 ("Books/k.mp3", {"title": "K", "artist": None, "album": None, "genre": "Audiobook", "track_number": 5})]
        tree = server._tree_from(items, {"folders": frozenset(), "genres": frozenset({"audiobook"})})
        self.assertEqual([a["artist"] for a in tree], ["Ann", "Unknown Artist"])
        t = tree[0]["albums"][0]["tracks"]
        self.assertEqual([x["title"] for x in t], ["first", "Second", "Third", "Zero", "b", "B"])
        self.assertEqual([x["track_number"] for x in t], ["1/12", 2, 3, 9, None, None])
        self.assertEqual(t[2]["track_number"], 3)              # an empty title: the file's name, its number taken off
        self.assertEqual(t[1]["display_artist"], "Ann / Bob")
        self.assertNotIn("art_file", t[1])
        self.assertIsNone(t[4]["share_token"])                  # one already there is kept as it is
        self.assertEqual(server.decode_rel_path(t[5]["share_token"]), "Ann/Al/a.mp3")
        k = tree[1]["albums"][0]
        self.assertEqual((k["name"], k["tracks"][0]["book"], k["tracks"][0]["track_number"]), ("Singles", True, 5))
        self.assertTrue(all(x["rel_path"] for x in t))
        self.assertTrue(gc.isenabled())
        server.rebuild_in_memory_tree()
        self.assertTrue(gc.isenabled())                         # the build turns the collector back on

    def test_smart_words_cached_same(self):
        self.assertEqual(server._smart_words("Beyoncé & AC/DC"), "beyonce and ac dc")
        self.assertEqual(server._smart_words(None), "")
        self.assertEqual(server._smart_words(1999), "1999")
        self.assertEqual(server._smart_words(["x"]), server._smart_words("['x']"))

    def test_library_cache_written_once_per_version(self):
        a = self.c.get("/api/library/cache")
        self.assertEqual(a.mimetype, "application/json")
        data = a.get_json()
        with server.library_cache_lock:
            self.assertEqual(data["library"], json.loads(json.dumps(server.cached_prebuilt_tree)))
            self.assertEqual((data["version"], data["cached_count"]), (server.library_version, server.cached_prebuilt_count))
        self.assertIn("storage", data); self.assertIn("features", data["settings"])
        body = server._library_json["body"]
        self.c.get("/api/library/cache")
        self.assertIs(server._library_json["body"], body)                 # same version: not written out again
        rel = self.rel("Opening")
        old = server.library_cache_data[rel]["title"]
        try:
            server.library_cache_data[rel]["title"] = "Renamed Opening"
            server.rebuild_in_memory_tree()
            self.assertIn("Renamed Opening", self.c.get("/api/library/cache").get_data(as_text=True))
        finally:
            server.library_cache_data[rel]["title"] = old; server.rebuild_in_memory_tree()
        self.assertNotIn("Renamed Opening", self.c.get("/api/library/cache").get_data(as_text=True))

    def test_cover_fallback_index(self):
        """A song without art borrows the first cover (library order) of a song from its album or artist, as the old
        full-library search did, from an index made once per library version; no match gives the placeholder."""
        rels = {k: f"Zz Cover Test/{k}.mp3" for k in ("a1", "a2", "b1", "c1", "d1")}
        def entry(artist, album, art): return {"title": "x", "artist": artist, "album": album, "has_cover": art, "mtime": 1}
        made = []
        def art(rel):
            f = server.COVERS_CACHE_DIR / f"{hashlib.md5(rel.encode()).hexdigest()}.jpg"
            f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(image_bytes("mjpeg", "64x64")); made.append(f)
            return f
        def cleanup():
            for f in made: f.unlink(missing_ok=True)
            for r in rels.values(): server.library_cache_data.pop(r, None)
            server.rebuild_in_memory_tree()
        self.addCleanup(cleanup)
        with server.library_cache_lock:
            server.library_cache_data[rels["a1"]] = entry("Zz Artist", "Zz Album", False)
            server.library_cache_data[rels["a2"]] = entry("Zz Artist", "ZZ ALBUM ", True)         # same album, other spelling
            server.library_cache_data[rels["b1"]] = entry("zz artist", "Zz Other", True)          # same artist
            server.library_cache_data[rels["c1"]] = entry("Zz Artist", "Zz Lonely", False)
            server.library_cache_data[rels["d1"]] = entry("Zz Nobody", "Zz Nothing", False)
        server.rebuild_in_memory_tree()
        a2, b1 = art(rels["a2"]), art(rels["b1"])
        self.assertEqual(server.cover_file_for(rels["a1"]), a2)                 # the album's, first in library order
        self.assertEqual(server.cover_file_for(rels["c1"]), a2)                 # the artist's
        self.assertIsNone(server.cover_file_for(rels["d1"]))
        self.assertIsNone(server.cover_file_for("Not/In the library.mp3"))
        idx = server._cover_idx["maps"]
        server.cover_file_for(rels["c1"])
        self.assertIs(server._cover_idx["maps"], idx)                           # not made again for the same library
        a2.unlink()                                                             # a cover file gone: the next one that exists
        self.assertEqual(server.cover_file_for(rels["a1"]), b1)
        with server.library_cache_lock: server.library_cache_data[rels["d1"]]["artist"] = "Zz Artist"
        server.rebuild_in_memory_tree()
        self.assertEqual(server.cover_file_for(rels["d1"]), b1)                 # rebuilt after the library changed
        r = self.c.get("/api/cover?path=" + urllib.parse.quote(rels["c1"].replace("c1", "nope")))
        self.assertEqual((r.mimetype, r.headers.get("Cache-Control")), ("image/svg+xml", "public, max-age=3600"))
        self.assertEqual(r.data, server.DEFAULT_SVG_NOTE)                         # a song without art: a note, not a person
        r.close()
        self.assertNotEqual(server.DEFAULT_SVG_NOTE, server.DEFAULT_SVG_COVER)
        self.assertEqual(server.send_cover_file(None).get_data(), server.DEFAULT_SVG_COVER)   # people, podcasts: unchanged

    def test_subsonic_genre_index(self):
        from collections import Counter
        self.assertEqual(server._ss_genres({"genre": " Rock ; Jazz/ Soul|"}), ("Rock", "Jazz", "Soul"))
        self.assertEqual(server._ss_genres({"genre": ["x"]}), ())
        self.assertEqual(server._ss_genres({}), ())
        self.assertEqual(server._iso(0), None)
        self.assertEqual(server._iso(86400), "1970-01-02T00:00:00.000Z")
        rel = self.rel("Opening")
        old = server.library_cache_data[rel].get("genre")
        try:
            server.library_cache_data[rel]["genre"] = "Shoegaze; shoegaze; Dream Pop"
            server.rebuild_in_memory_tree()
            lib = server.ss_library(); idx = server._ss_genre_index(lib)
            self.assertIs(server._ss_genre_index(lib), idx)              # same library: worked out once
            names, albums = Counter(), {}
            for sid, e in lib["songs"].items():
                for g in server._ss_genres(e["t"]): names[g] += 1; albums.setdefault(g, set()).add(e["albumId"])
            self.assertEqual({g["value"]: (g["songCount"], g["albumCount"]) for g in idx["list"]},
                             {g: (n, len(albums[g])) for g, n in names.items()})
            sid = lib["by_rel"][rel]
            self.assertEqual(idx["songs"]["shoegaze"], [sid])             # listed once although tagged twice
            self.assertEqual(idx["songs"]["dream pop"], [sid])
            song = server.ss_song(sid, lib, {"liked": set(), "plays": {}})
            self.assertEqual((song["genre"], song["suffix"]), ("Shoegaze", os.path.splitext(rel)[1].lstrip(".").lower()))
        finally:
            server.library_cache_data[rel]["genre"] = old; server.rebuild_in_memory_tree()
        lib = server.ss_library()
        self.assertNotIn("shoegaze", server._ss_genre_index(lib)["songs"])  # rebuilt for the new library version

    def test_cache_load_does_not_build_the_index(self):
        # Startup builds the index once (with shared music and book flags); loading the cache must not build it too.
        import tempfile, json as _json
        from pathlib import Path
        from unittest import mock
        old_data, old_file = server.library_cache_data, server.LIBRARY_CACHE_FILE
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "library_cache.json"; f.write_text(_json.dumps({"A/x.mp3": {"title": "X"}}))
            try:
                server.LIBRARY_CACHE_FILE = f
                with mock.patch.object(server, "rebuild_in_memory_tree") as rb:
                    server.load_persistent_cache()
                self.assertEqual(server.library_cache_data, {"A/x.mp3": {"title": "X"}})
                rb.assert_not_called()
            finally:
                server.library_cache_data, server.LIBRARY_CACHE_FILE = old_data, old_file
        src = Path(server.__file__).read_text(encoding="utf-8")
        startup = src[src.index("# --- Startup ---"):]
        self.assertEqual(startup.count("\nrebuild_in_memory_tree()"), 1)
        self.assertLess(startup.index("rebuild_in_memory_tree()"), startup.index("load_plugins()"))

    def test_primary_artist_and_discover_songs(self):
        f = server.extract_primary_artist
        for args, want in [(("A feat. B",), "A"), (("A & B", "Various Artists"), "A"), (("X", "Band / Other"), "Band"),
                           ((None, None), "Unknown Artist"), ((["Solo", "Guest"],), "Solo"), (("unknown",), "Unknown Artist"),
                           (("Kiro ft Mo",), "Kiro"), (("  ",), "Unknown Artist")]:
            self.assertEqual(f(*args), want, args)
            self.assertEqual(f(*args), server._primary_artist.__wrapped__(*(tuple(a) if isinstance(a, list) else a for a in (list(args) + [None])[:2])))
        self.assertEqual(f({"x": 1}), "{'x': 1}")                       # unhashable tag value: still answered
        every, lib = server._discover_songs()
        self.assertIs(server._discover_songs()[0], every)                 # same library: worked out once
        rel = self.rel("Opening")
        pa = f(server.library_cache_data[rel].get("artist"), server.library_cache_data[rel].get("album_artist"))
        self.assertEqual(every[rel], (server.library_cache_data[rel], pa, server._norm(pa)))
        old = server.library_cache_data[rel].get("album_artist")
        try:
            server.library_cache_data[rel]["album_artist"] = "Somebody New feat. X"
            server.rebuild_in_memory_tree()
            self.assertEqual(server._discover_songs()[0][rel][1], "Somebody New")   # rebuilt after a change
        finally:
            server.library_cache_data[rel]["album_artist"] = old; server.rebuild_in_memory_tree()

    def test_remembered_matching_gives_the_same_answers(self):
        # _norm, title_key, _album_base and share_id remember their answers; version_markers looks once before fifteen times.
        titles = ["Song (Live)", "Song - Remix", "Original Mix", "Radio Edit", "a cappella", "Acapella", "Sped Up", "nightcore x",
                  "8D Audio", "Piano Version", "Plain", "", "Beyoncé & AC/DC", "remixed", "Mix", "radio mix", "Song (feat. X) [Remastered 2011]"]
        for t in titles:
            want = frozenset(n for n, pat in server._VERSION_MARKERS if re.search(pat, t.lower()))
            self.assertEqual(server.version_markers(t), want, t)
            self.assertEqual(server.title_key(t), server.title_key.__wrapped__(t), t)
            self.assertEqual(server.title_key(t), server.title_key(t))
            self.assertEqual(server._norm(t), server._norm.__wrapped__(t), t)
        self.assertEqual(server._norm("Beyoncé & AC/DC"), "beyonceandacdc")
        self.assertEqual(server._norm(None), ""); self.assertEqual(server._norm(["A b"]), "ab")      # not text: worked out each time
        self.assertEqual(server._norm(12), "12")
        self.assertEqual(server.share_id("t", "A/b.mp3"), server._share_id.__wrapped__("t\0A/b.mp3"))
        self.assertEqual(len(server.share_id("a", "x\x01y")), 11)
        f = server._memo(lambda s: s + "!", limit=3)
        self.assertEqual([f(x) for x in "abcdea"], ["a!", "b!", "c!", "d!", "e!", "a!"])           # full: starts again

    def test_library_saved_compact_and_outside_the_lock(self):
        server.persist_library_cache()
        text = server.LIBRARY_CACHE_FILE.read_text(encoding="utf-8")
        self.assertNotIn("\n", text)
        with server.library_cache_lock:
            self.assertEqual(json.loads(text), server.library_cache_data)
        # An older copy finishing after a newer one doesn't replace it, on disk or in the index.
        server._persist_seq[1] = server._persist_seq[0] + 5
        try:
            mtime = server.LIBRARY_CACHE_FILE.stat().st_mtime_ns
            time.sleep(0.01); server.persist_library_cache()
            self.assertEqual(server.LIBRARY_CACHE_FILE.stat().st_mtime_ns, mtime)
        finally:
            server._persist_seq[1] = 0
        tree, version = server.cached_prebuilt_tree, server.library_version
        server._tree_seq[1] = server._tree_seq[0] + 5
        try:
            server.rebuild_in_memory_tree()
            self.assertIs(server.cached_prebuilt_tree, tree); self.assertEqual(server.library_version, version)
        finally:
            server._tree_seq[1] = 0
        server.rebuild_in_memory_tree()
        self.assertGreater(server.library_version, version)
        # Others get the lock while the index is made (a stream starting, the apps asking for the library version).
        got = []
        real = server.sanitize_title_and_extract_num
        def slow(*a):
            if not got:
                t = threading.Thread(target=lambda: got.append(server.library_cache_lock.acquire(timeout=2) and server.library_cache_lock.release() is None))
                t.start(); t.join()
            return real(*a)
        with unittest.mock.patch.object(server, "sanitize_title_and_extract_num", slow): server.save_and_rebuild_cache()
        self.assertEqual(got, [True])

    def test_indexes_in_use_are_made_again_in_the_background(self):
        """After the library changes, the indexes that were asked for are made again in the background (so the first
        listener doesn't wait); those nobody used aren't made at all."""
        boxes = {"_SHARE": "version", "_SS": "version", "_disc_songs": "key", "_radar_index": "v"}
        saved = {b: dict(getattr(server, b)) for b in boxes}
        try:
            # Nobody asked for any: nothing is made.
            unused = {"_library_json": "key", "_REL": "key", "_similar_keys_cache": "of", **boxes}
            builders = ["_warm_tree_json", "share_index", "_ss_full", "_discover_songs", "_radar_library_index", "share_relations", "_artist_keys_by_words"]
            with contextlib.ExitStack() as st:
                for b, f in unused.items(): st.enter_context(unittest.mock.patch.dict(getattr(server, b), {f: None}))
                mocks = [st.enter_context(unittest.mock.patch.object(server, fn)) for fn in builders]
                self.assertEqual(server.warm_library_indexes(), 0)
                for m in mocks: m.assert_not_called()
            server.share_index(); server._ss_full(); server._discover_songs(); server._radar_library_index()
            server.rebuild_in_memory_tree()
            v = server.library_version
            self.assertNotEqual(server._SHARE["version"], v)
            self.assertGreaterEqual(server.warm_library_indexes(), 4)
            self.assertEqual((server._SHARE["version"], server._SS["version"], server._disc_songs["key"], server._radar_index["v"]), (v, v, v, v))
            every, lib = server._discover_songs()
            self.assertIs(every, server._disc_songs["every"])                             # made once, kept
            self.assertIn(self.rel("Opening"), every)
            # Outside tests a change starts it by itself, once things have been quiet for a moment.
            runs = server._warm["runs"]
            with unittest.mock.patch.object(server, "WARM_QUIET", 0.5), unittest.mock.patch.dict(server.app.config, {"TESTING": False}):
                server.rebuild_in_memory_tree(); server.rebuild_in_memory_tree()
                deadline = time.time() + 10
                while (server._warm["busy"] or server._warm["runs"] == runs) and time.time() < deadline: time.sleep(0.05)
            self.assertEqual(server._warm["runs"], runs + 1)                                # two changes, one warm-up
            self.assertFalse(server._warm["busy"])
            self.assertEqual(server._SHARE["version"], server.library_version)
        finally:
            for b, d in saved.items(): getattr(server, b).clear(); getattr(server, b).update(d)

    def test_discover_and_vibe_on_a_lopsided_library(self):
        from collections import Counter
        """Discover and Vibe look only at the best-scored songs first; when those are nearly all one artist's they still
        fill the list from everyone, two (Discover) or three (Vibe) songs an artist at most."""
        self.register("lopsided")
        h = {"X-Auth-Token": self.token("lopsided")}
        songs = {f"Mono/Album/{i:03d}.mp3": {"title": f"Mono {i}", "artist": "Mono", "album": "Album", "duration": 200,
                  "genre": "Lo-Fi"} for i in range(1100)}                 # Mono's all fit the Chill vibe, the others' don't
        songs.update({f"Other {k}/A/1.mp3": {"title": f"Other {k}", "artist": f"Other {k}", "album": "A", "duration": 200} for k in range(14)})
        every = {r: (m, server.extract_primary_artist(m["artist"]), server._norm(m["artist"])) for r, m in songs.items()}
        with unittest.mock.patch.object(server, "_discover_songs", lambda: (every, every)), \
             unittest.mock.patch.object(server, "clip_ok", lambda rel: False):
            for _ in range(3):
                server._disc_shown.clear()
                items = self.c.get("/api/discover?n=12", headers=h).get_json()["items"]
                self.assertEqual(len(items), 12)
                per = Counter(it["artist"] for it in items)
                self.assertLessEqual(max(per.values()), 2, per)
                self.assertEqual(len(set(it["rel"] for it in items)), 12)
            d = self.c.get("/api/vibe?mood=chill&ext=0", headers=h).get_json()
            per = Counter(songs[r]["artist"] for r in d["tracks"])
            self.assertEqual(len(d["tracks"]), 17)                 # 3 of Mono's and the 14 others'
            self.assertEqual(per["Mono"], 3)

    def test_loudness_for_vibe_is_kept(self):
        """Vibe reads every song's loudness once, then new measurements add themselves; the table is read again later."""
        saved = dict(server._lufs)
        try:
            server._lufs.update(map=None, since=None, made=0.0)
            with server._db_lock:
                server.db().execute("INSERT OR REPLACE INTO analysis (rel, mtime, data) VALUES (?, ?, ?)", ("lu/a.mp3", 1, json.dumps({"lufs": -9.5})))
            m = server._lufs_map()
            self.assertEqual(m.get("lu/a.mp3"), -9.5)
            with server._db_lock:
                server.db().execute("INSERT OR REPLACE INTO analysis (rel, mtime, data) VALUES (?, ?, ?)", ("lu/b.mp3", 1, json.dumps({"lufs": -12})))
                server.db().execute("INSERT OR REPLACE INTO analysis (rel, mtime, data) VALUES (?, ?, ?)", ("lu/c.mp3", 1, "not json"))
            self.assertIs(server._lufs_map(), m)                    # kept: not read again
            self.assertNotIn("lu/b.mp3", m)
            server.analysis_note("lu/b.mp3", {"lufs": -12})
            server.analysis_note("lu/a.mp3", {"failed": True})
            self.assertEqual(server._lufs_map().get("lu/b.mp3"), -12.0)
            self.assertNotIn("lu/a.mp3", server._lufs_map())
            server._lufs["made"] -= 601                               # ten minutes on: read again
            m2 = server._lufs_map()
            self.assertIsNot(m2, m)
            self.assertEqual((m2.get("lu/a.mp3"), m2.get("lu/b.mp3")), (-9.5, -12.0))
            self.assertNotIn("lu/c.mp3", m2)
        finally:
            with server._db_lock: server.db().execute("DELETE FROM analysis WHERE rel LIKE 'lu/%'")
            server._lufs.clear(); server._lufs.update(saved)

    def test_rescan_still_sees_changes(self):
        rel = self.rel("Opening")
        p = server.Path(server.config["music_dir"]) / rel
        before = server.library_cache_data[rel]["mtime"]
        os.utime(p, (before + 5, before + 5))
        try:
            server.scan_library()
            self.assertEqual(server.SCAN["updated"], 1)
            self.assertEqual(server.library_cache_data[rel]["mtime"], before + 5)
        finally:
            os.utime(p, (before, before)); server.scan_library()


class TestYouTubeCookies(Base):
    """Fresh YouTube cookies from a cookie server (tools/youtube-cookies/axdio-cookies.py, run here against a pretend
    Firefox profile), and a pretend YouTube that says whether the cookies sent are signed in."""
    TOKEN = "tok_" + "x" * 30

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        import http.server, importlib.util, sqlite3
        spec = importlib.util.spec_from_file_location("axdio_cookies", ROOT / "tools" / "youtube-cookies" / "axdio-cookies.py")
        cls.ex = importlib.util.module_from_spec(spec); spec.loader.exec_module(cls.ex)
        cls.profile = TMP / "firefox" / "abc.default"
        cls.profile.mkdir(parents=True)
        db = sqlite3.connect(cls.profile / "cookies.sqlite")
        db.execute("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER)")
        later, soon = int(time.time() + 86400 * 300) * 1000, int(time.time() + 86400 * 300)
        db.executemany("INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, isSecure, isHttpOnly) VALUES (?,?,?,?,?,?,?,?)", [
            ("", "LOGIN_INFO", "secret-login-value", ".youtube.com", "/", later, 1, 1),
            ("", "PREF", "f6=40000000", ".youtube.com", "/", soon, 1, 0),                   # seconds, as older Firefox kept them
            ("", "__Secure-3PSID", "secret-sid-value", ".google.com", "/", later, 1, 1),
            ("^partitionKey=%28https%2Cexample.com%29", "NID", "partitioned", ".google.com", "/", later, 1, 1),
            ("", "OLD", "expired", ".youtube.com", "/", 1000, 1, 0),
            ("", "bank", "not-for-axdio", ".example.com", "/", later, 1, 1),
        ])
        db.commit(); db.close()
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), cls.ex.make_handler(str(cls.profile), cls.TOKEN, cls.ex.Limiter()))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        cls.yt = {"cookies": []}
        outer = cls
        class YT(http.server.BaseHTTPRequestHandler):       # signed in when LOGIN_INFO comes along (and isn't turned down)
            def log_message(self, *a): pass
            def do_GET(self):
                sent = self.headers.get("Cookie", "")
                outer.yt["cookies"].append(sent)
                ok = "LOGIN_INFO=secret-login-value" in sent and not outer.yt.get("reject")
                body = ('<script>ytcfg.set({"LOGGED_IN":%s})</script>' % ("true" if ok else "false")).encode()
                self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(body)
        cls.ytsrv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), YT)
        threading.Thread(target=cls.ytsrv.serve_forever, daemon=True).start()
        cls.yt_url = f"http://127.0.0.1:{cls.ytsrv.server_address[1]}/account"

    @classmethod
    def tearDownClass(cls):
        for s in (cls.srv, cls.ytsrv): s.shutdown(); s.server_close()

    def setUp(self):
        super().setUp()
        server._ytc["state"] = {}
        server._ytc_manual[0] = 0
        self.yt.update(cookies=[], reject=False)
        if server.YTC_FILE.exists(): server.YTC_FILE.unlink()
        p = unittest.mock.patch.object(server, "YTC_TEST_URL", self.yt_url)
        p.start(); self.addCleanup(p.stop)
        self.addCleanup(self.settings, cookie_server_url="", cookie_server_token="", cookie_server_refresh="3d", downloader_youtube_proxy="")

    def use(self, base=None, token=None):
        self.settings(cookie_server_url=base or self.base, cookie_server_token=token or self.TOKEN)

    def test_cookie_server_hands_out_only_youtube_and_google_cookies_with_the_token(self):
        import urllib.request, urllib.error
        with self.assertRaises(urllib.error.HTTPError) as e: urllib.request.urlopen(self.base + "/cookies.txt", timeout=5)
        self.assertEqual(e.exception.code, 401)
        get = lambda p: urllib.request.urlopen(urllib.request.Request(self.base + p, headers={"Authorization": "Bearer " + self.TOKEN}), timeout=5).read().decode()
        h = json.loads(get("/health"))
        self.assertTrue(h["signed_in"]); self.assertEqual(h["cookies"], 3)
        self.assertNotIn("secret", json.dumps(h))                         # no values in the health check
        txt = get("/cookies.txt")
        rows = [l.split("\t") for l in txt.splitlines() if l and not l.startswith("#")]
        self.assertEqual(sorted(r[5] for r in rows), ["LOGIN_INFO", "PREF", "__Secure-3PSID"])   # no partitioned, expired or other sites'
        self.assertTrue(all(len(r) == 7 and int(r[4]) < 10 ** 11 for r in rows))                # expiry in seconds
        self.assertIn("\tsecret-login-value", txt)

    def test_off_until_set_up(self):
        a = self.admin()
        v = a.get("/api/admin/youtube-cookies").get_json()
        self.assertEqual((v["configured"], v["status"]), (False, "off"))
        self.assertEqual(a.post("/api/admin/youtube-cookies", json={}).status_code, 400)
        self.assertIsNone(server.youtube_cookies_path())
        self.assertFalse(server.youtube_cookies_failed("bot check"))
        self.assertEqual(self.c.get("/api/admin/youtube-cookies").status_code, 401)   # admins only

    def test_fetches_checks_and_says_cookies_work(self):
        self.use()
        a = self.admin()
        v = a.post("/api/admin/youtube-cookies", json={}).get_json()
        self.assertEqual((v["status"], v["working"], v["count"]), ("ok", True, 3), v)
        self.assertEqual(server.youtube_cookies_path(), str(server.YTC_FILE))
        self.assertEqual(server.YTC_FILE.stat().st_mode & 0o777, 0o600)
        self.assertIn("LOGIN_INFO=secret-login-value", self.yt["cookies"][-1])     # YouTube was asked with them
        self.assertNotIn("secret-", json.dumps(v))
        self.assertNotIn("secret-", server.YTC_STATE_FILE.read_text())
        self.assertEqual(a.post("/api/admin/youtube-cookies", json={"refresh": True}).status_code, 429)   # just checked
        server._ytc_manual[0] = 0
        before = server._ytc_state()["saved_at"]
        time.sleep(0.01)
        v = a.post("/api/admin/youtube-cookies", json={"refresh": True}).get_json()
        self.assertGreater(server._ytc_state()["saved_at"], before)
        self.assertEqual(v["refresh_why"], "asked for in the admin panel")
        # Not due yet: a plain check doesn't fetch again
        saved = server._ytc_state()["saved_at"]
        server.ytc_run()
        self.assertEqual(server._ytc_state()["saved_at"], saved)

    def test_plugins_get_fresh_cookies_when_youtube_turns_them_down(self):
        self.use()
        events = []
        server.PLUGIN_EVENTS.setdefault("youtube_cookies", []).append(("t", events.append))
        self.addCleanup(lambda: server.PLUGIN_EVENTS["youtube_cookies"].clear())
        api = server.PluginAPI.__new__(server.PluginAPI)
        self.assertTrue(api.youtube_cookies_failed("Sign in to confirm you're not a bot"))
        self.assertEqual(api.youtube_cookies(), str(server.YTC_FILE))
        self.assertIn("not a bot", server._ytc_state()["refresh"]["why"])
        self.assertFalse(api.youtube_cookies_failed("again"))                # at most every 10 minutes
        for _ in range(50):
            if events: break
            time.sleep(0.05)
        self.assertEqual(events[0]["path"], str(server.YTC_FILE))

    def test_problems_are_named(self):
        self.use(token="wrong_" + "y" * 30)
        self.assertEqual(server.ytc_run()["status"], "token")
        self.assertFalse(server.YTC_FILE.exists())
        import socket
        s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
        self.use(base=f"http://127.0.0.1:{port}")
        v = server.ytc_run()
        self.assertEqual(v["status"], "unreachable"); self.assertTrue(v["problem"]); self.assertIn("reach", v["title"])
        self.use()
        self.assertEqual(server.ytc_view()["status"], "pending")            # other settings: the old checks don't count
        self.assertIsNone(server.ytc_view()["last_check"])
        self.yt["reject"] = True
        v = server.ytc_run()
        self.assertEqual((v["status"], v["working"]), ("not_working", False))
        self.assertTrue(any(e.get("level") == "warn" and "YouTube cookies" in e.get("msg", "") for e in list(server._activity)[-5:]))

    def test_signed_out_browser_is_not_fetched_from(self):
        import sqlite3
        db = sqlite3.connect(self.profile / "cookies.sqlite")
        db.execute("UPDATE moz_cookies SET name='LOGIN_INFO_GONE' WHERE name='LOGIN_INFO'"); db.commit()
        try:
            self.use()
            v = server.ytc_run(refresh=True)
            self.assertEqual(v["status"], "signed_out")
            self.assertIn("Sign in to YouTube again", v["hint"])
            self.assertFalse(server.YTC_FILE.exists())
        finally:
            db.execute("UPDATE moz_cookies SET name='LOGIN_INFO' WHERE name='LOGIN_INFO_GONE'"); db.commit(); db.close()

    def test_custom_refresh_interval_minutes_hours_days_and_legacy_migration(self):
        a = self.admin()
        # Reject invalid or out-of-range values with clear field errors
        for bad in ("", "0m", "-5h", "1.5h", "abc", "366d", "9000h", "525601m"):
            r = a.post("/api/admin/v2/config", json={"values": {"cookie_server_refresh": bad}})
            self.assertEqual(r.status_code, 400, bad)
            self.assertIn("cookie_server_refresh", r.get_json().get("fields") or {}, bad)

        # Accept manual inputs in minutes, hours, and days (including normalized long unit names)
        for raw, expected, secs in (("30m", "30m", 1800), ("45 minutes", "45m", 2700), ("6h", "6h", 21600), ("14d", "14d", 14 * 86400)):
            r = a.post("/api/admin/v2/config", json={"values": {"cookie_server_refresh": raw}})
            self.assertEqual(r.status_code, 200, (raw, r.get_json()))
            self.assertEqual(r.get_json()["values"]["cookie_server_refresh"], expected)
            self.assertEqual(server.ytc_refresh_seconds(), secs)

        # Scheduled refresh follows the custom interval
        self.use()
        a.post("/api/admin/v2/config", json={"values": {"cookie_server_refresh": "15m"}})
        v = server.ytc_run()
        self.assertEqual(v["next_refresh"], v["saved"] + 900)
        saved = server._ytc_state()["saved_at"]
        server._ytc_state()["saved_at"] = saved - 600               # 10 min old < 15 min: not due yet
        server.ytc_run()
        self.assertEqual(server._ytc_state()["saved_at"], saved - 600)
        server._ytc_state()["saved_at"] = saved - 905               # > 15 min: refreshes automatically
        v2 = server.ytc_run()
        self.assertGreater(v2["saved"], saved - 10)
        self.assertEqual(v2["refresh_why"], "scheduled")

        # Backward compatibility: existing cookie_server_days is respected when cookie_server_refresh isn't saved yet
        raw_cfg = json.loads(server.SETTINGS_FILE.read_text(encoding="utf-8"))
        raw_cfg.pop("cookie_server_refresh", None)
        raw_cfg["cookie_server_days"] = "7"
        server.SETTINGS_FILE.write_text(json.dumps(raw_cfg), encoding="utf-8")
        server._cfg_state["mtime"] = None
        self.assertEqual(server.cfg()["cookie_server_refresh"], "7d")
        self.assertEqual(server.ytc_refresh_seconds(), 7 * 86400)


class TestLyricsSearch(Base):
    """Search by lyrics: own .lrc files, lyrics inside the song files and LRCLIB's cached ones, found by a line."""
    def setUp(self):
        super().setUp()
        self.settings(feature_lyrics=True, require_login=False)
        with server._db_lock: server.db().execute("DELETE FROM lyrics_index")
        server._lyr_results.clear()
        self.made = []
        # Opening: its own synced .lrc file.
        lrc = (MUSIC / self.rel("Opening")).with_suffix(".lrc")
        lrc.write_text("[ar:Test Artist]\n[00:01.00]Under the paper moon\n[00:04.50]We danced till the morning came\n[00:08.00]Don't let the river take you\n", encoding="utf-8")
        self.made.append(lrc)
        # Second Song: LRCLIB's lyrics fetched before (kept under the main artist, as the player asks).
        server.LYRICS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache = server.LYRICS_CACHE_DIR / f"{server._lrclib_key('Test Artist', 'Second Song')}.json"
        cache.write_text(json.dumps({"synced": None, "plain": "Café lights are burning low\nAnd nobody knows my name"}), encoding="utf-8")
        self.made.append(cache)

    def tearDown(self):
        for f in self.made: f.unlink(missing_ok=True)
        with server._db_lock: server.db().execute("DELETE FROM lyrics_index")

    def refresh(self):
        emb = lambda p: "Silver bells over the harbour\nring for the sailors" if str(p).endswith("Something Else.flac") else None
        with unittest.mock.patch.object(server, "embedded_lyrics", emb): return server.lyrics_index_refresh()

    def search(self, q):
        r = self.c.get("/api/lyrics/search?q=" + urllib.parse.quote(q))
        self.assertEqual(r.status_code, 200)
        return r.get_json()["results"]

    def test_finds_songs_by_a_line(self):
        self.assertEqual(self.refresh(), 3)
        r = self.search("danced till the morning")
        self.assertEqual(r, [{"path": self.rel("Opening"), "line": "We danced till the morning came"}])
        # Apostrophes, accents and capitals don't matter; lyrics inside the file and LRCLIB's cached ones are found.
        self.assertEqual(self.search("DONT let the river")[0]["line"], "Don't let the river take you")
        self.assertEqual(self.search("cafe lights")[0]["path"], self.rel("Second Song"))
        self.assertEqual(self.search("bells harbour")[0]["path"], self.rel("Something Else"))
        # Words that run over into the next line show both lines.
        self.assertEqual(self.search("paper moon we danced")[0]["line"], "Under the paper moon / We danced till the morning came")
        self.assertEqual(self.search("nothing like this anywhere"), [])
        self.assertEqual(self.search("a"), [])

    def test_only_changed_songs_are_read_again(self):
        self.refresh()
        self.assertEqual(self.refresh(), 0)
        rel = self.rel("Opening")
        self.assertEqual(server.save_own_lyrics(rel, "[00:01.00]A brand new verse about lanterns"), "file")
        self.assertEqual(server.lyrics_index_refresh({rel}), 1)
        self.assertEqual(self.search("under the paper moon"), [])
        self.assertEqual(self.search("lanterns")[0]["path"], rel)
        # Songs that left the library leave the index.
        with server._db_lock: server.db().execute("INSERT INTO lyrics_index (rel, sig, text, norm) VALUES ('Gone/x.flac', '', 'lanterns', 'lanterns')")
        server._lyr_results.clear()
        self.assertEqual([x["path"] for x in self.search("lanterns")], [rel])
        self.refresh()
        with server._db_lock: self.assertIsNone(server.db().execute("SELECT 1 FROM lyrics_index WHERE rel = 'Gone/x.flac'").fetchone())

    def test_embedded_lyrics_are_read_and_shown(self):
        import mutagen.flac
        src = MUSIC / self.rel("Something Else")
        tmp = TMP / "embedded.flac"
        shutil.copy(src, tmp)
        self.made.append(tmp)
        f = mutagen.flac.FLAC(str(tmp)); f["LYRICS"] = "Line one of the song\nLine two"; f.save()
        self.assertEqual(server.embedded_lyrics(tmp), "Line one of the song\nLine two")
        self.assertIsNone(server.embedded_lyrics(src))
        with unittest.mock.patch.object(server, "embedded_lyrics", lambda p: "[00:02.00]Sung from the tags"), \
             unittest.mock.patch.object(server, "_lrclib_lyrics", side_effect=AssertionError("LRCLIB asked")):
            d = server.lyrics_for("Other Artist", "Something Else", rel=self.rel("Something Else"))
        self.assertEqual(d["plain"], "Sung from the tags")
        self.assertTrue(d["synced"])

    def test_switch_and_sign_in(self):
        self.refresh()
        self.settings(feature_lyrics=False)
        d = self.c.get("/api/lyrics/search?q=paper+moon").get_json()
        self.assertEqual(d["results"], [])
        self.assertTrue(d["off"])
        self.settings(feature_lyrics=True, require_login=True)
        try: self.assertEqual(self.c.get("/api/lyrics/search?q=paper+moon").status_code, 401)
        finally: self.settings(require_login=False)


class TestMissingCovers(Base):
    """Songs without a picture in their file get their folder's cover, else one found online; the file's own front cover
    is preferred to other pictures in it."""
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.png = TMP / "cover-src.png"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", str(cls.png)], check=True)
        cls.jpg = TMP / "cover-src.jpg"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=64x64", "-frames:v", "1", str(cls.jpg)], check=True)

    def setUp(self):
        super().setUp()
        self.settings(covers_online=True, require_login=False)
        self.made = []
        server._found["data"] = {}
        p = unittest.mock.patch.object(server, "_artist_picture_online", lambda name: (None, None))   # never online in tests
        p.start(); self.addCleanup(p.stop)

    def tearDown(self):
        for f in self.made: Path(f).unlink(missing_ok=True)
        server._found["data"] = {}
        server.FOUND_COVERS_FILE.unlink(missing_ok=True)
        server.fill_found_covers()

    def put(self, path, src=None):
        path = Path(path)
        shutil.copy(src or self.png, path)
        self.made.append(path)
        return path

    def test_front_cover_first_and_more_formats(self):
        from mutagen.flac import FLAC, Picture
        from mutagen.wave import WAVE
        from mutagen.id3 import APIC
        f = TMP / "pics.flac"
        shutil.copy(MUSIC / self.rel("Opening"), f)
        a = FLAC(str(f))
        for kind, data in ((4, b"\xff\xd8\xff" + b"back" * 60), (3, b"\xff\xd8\xff" + b"front" * 60)):
            p = Picture(); p.type, p.mime, p.data = kind, "image/jpeg", data; a.add_picture(p)
        a.save()
        self.assertEqual(server.embedded_cover(FLAC(str(f)))[:8], b"\xff\xd8\xfffront")
        # WAV with ID3 tags: its APIC wasn't read before.
        w = TMP / "pic.wav"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=1", str(w)], check=True)
        t = WAVE(str(w)); t.add_tags(); t.tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="", data=b"\xff\xd8\xff" + b"w" * 300)); t.save()
        import mutagen
        self.assertEqual(server.embedded_cover(mutagen.File(str(w)))[:4], b"\xff\xd8\xffw")
        self.assertIsNone(server.embedded_cover(FLAC(str(MUSIC / self.rel("Opening")))))

    def test_which_folder_picture(self):
        d = TMP / "pick"; shutil.rmtree(d, ignore_errors=True); d.mkdir()
        self.assertIsNone(server.folder_cover_source(str(d), {"A"}))
        self.put(d / "scan-0001.jpg")
        self.assertTrue(server.folder_cover_source(str(d), {"A"}).endswith("scan-0001.jpg"))   # the only picture of one album
        self.assertIsNone(server.folder_cover_source(str(d), {"A", "B"}))                     # …but not of a folder of many
        self.put(d / "AlbumArt_{1234}_Small.jpg"); self.put(d / "AlbumArt_{1234}_Large.jpg")
        self.assertTrue(server.folder_cover_source(str(d), {"A", "B"}).endswith("_Large.jpg"))
        self.put(d / "My Album.png")
        self.assertTrue(server.folder_cover_source(str(d), {"My Album"}).endswith("_Large.jpg"))
        self.put(d / "Folder.JPG")
        self.assertTrue(server.folder_cover_source(str(d), {"A"}).endswith("Folder.JPG"))
        self.put(d / "COVER.webp")
        self.assertTrue(server.folder_cover_source(str(d), {"A"}).endswith("COVER.webp"))

    def test_folder_cover_fills_in_and_goes_away(self):
        first, other = self.rel("Opening"), self.rel("Something Else")
        self.put((MUSIC / first).parent / "Cover.png")
        self.assertEqual(server.fill_found_covers(), 2)
        e = server.library_cache_data[first]
        self.assertEqual((e["has_cover"], e["art"]), (True, "folder"))
        self.assertTrue(server.library_cache_data[self.rel("Second Song")]["has_cover"])
        self.assertFalse(server.library_cache_data[other]["has_cover"])
        r = self.c.get("/api/cover?path=" + urllib.parse.quote(first))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data[:3], b"\xff\xd8\xff")                  # the PNG became a JPEG
        r.close()
        # The library the apps get says the song has a cover, but not where the server keeps it.
        tree = json.dumps(server.cached_prebuilt_tree)
        self.assertNotIn("art_file", tree)
        self.assertEqual(server.fill_found_covers(), 0)                 # nothing new: nothing changes
        Path(self.made.pop()).unlink()
        self.assertEqual(server.fill_found_covers(), 2)
        self.assertFalse(server.library_cache_data[first]["has_cover"])
        self.assertNotIn("art", server.library_cache_data[first])

    def test_online_covers(self):
        calls = []
        def lookup(key, artist, name):
            calls.append((artist, name))
            return (self.jpg.read_bytes(), "caa") if name == "First Album" else (None, None)
        with unittest.mock.patch.object(server, "_cover_lookup", lookup):
            self.assertTrue(server.find_missing_covers())
        self.assertEqual(sorted(calls), [("Other Artist", "Other Album"), ("Test Artist", "First Album")])
        e = server.library_cache_data[self.rel("Opening")]
        self.assertEqual((e["has_cover"], e["art"]), (True, "caa"))
        self.assertFalse(server.library_cache_data[self.rel("Something Else")]["has_cover"])
        # Not found is remembered: not asked again until a month has passed or the admin asks.
        calls.clear()
        with unittest.mock.patch.object(server, "_cover_lookup", lookup):
            server.find_missing_covers()
            self.assertEqual(calls, [])
            server.find_missing_covers(retry=True)
            self.assertEqual(calls, [("Other Artist", "Other Album")])
        a = self.admin()
        d = a.get("/api/admin/covers").get_json()
        self.assertEqual((d["online"], d["by_source"], d["missing"], d["missing_groups"]), (2, {"caa": 2}, 1, 1))
        self.assertEqual([(f["name"], f["src"]) for f in d["found"]], [("First Album", "caa")])
        self.assertEqual(d["missing_list"][0]["name"], "Other Album")
        self.assertTrue(d["missing_list"][0]["tried"])
        # A picture in the folder wins over the online one.
        self.put((MUSIC / self.rel("Opening")).parent / "folder.jpg")
        server.fill_found_covers()
        self.assertEqual(server.library_cache_data[self.rel("Opening")]["art"], "folder")
        # Turned off: nothing is looked up.
        self.settings(covers_online=False)
        server.app.config["TESTING"] = False
        try: self.assertFalse(server.start_cover_lookup())
        finally: server.app.config["TESTING"] = True
        self.assertFalse(a.post("/api/admin/covers/find", json={}).get_json()["started"])
        self.assertEqual(self.c.get("/api/admin/covers").status_code, 401)

    def test_lookup_sources(self):
        img = self.jpg.read_bytes()
        def http(url, **kw):
            if "musicbrainz" in url: return {"release-groups": [{"id": "rg1", "score": 100, "title": "Other Album (Deluxe Edition)"}]}
            if "itunes" in url: return {"results": [{"trackName": "Lonely Song (Live)", "artistName": "Other Artist",
                                                     "artworkUrl100": "https://is1.example/x/100x100bb.jpg"}]}
            return {}
        got = []
        def fetch(url, **kw):
            got.append(url)
            return img if ("rg1" in url or "600x600" in url) else None
        with unittest.mock.patch.object(server, "http_json", http), unittest.mock.patch.object(server, "fetch_bytes", fetch):
            k = server.cover_key({"artist": "Other Artist", "album": "Other Album"})
            self.assertEqual(server._cover_lookup(k, "Other Artist", "Other Album"), (img, "caa"))
            self.assertIn("release-group/rg1/front-500", got[-1])
            k = server.cover_key({"artist": "Other Artist", "album": "Singles", "title": "Lonely Song"})
            self.assertTrue(k.startswith("t\0"))
            self.assertEqual(server._cover_lookup(k, "Other Artist", "Lonely Song"), (img, "itunes"))
            self.assertIn("600x600bb", got[-1])
            self.assertEqual(server._cover_lookup(server.cover_key({"artist": "Nobody", "album": "Nothing"}), "Nobody", "Nothing"), (None, None))
        self.assertIsNone(server.cover_key({"artist": "Unknown Artist", "album": "X"}))


class TestArtistPictures(Base):
    """Artists get a picture of themselves from their folder, else from Deezer, in the web apps and Subsonic apps."""
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.jpg = TMP / "artist-src.jpg"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=green:s=64x64", "-frames:v", "1", str(cls.jpg)], check=True)

    def setUp(self):
        super().setUp()
        self.settings(covers_online=True, require_login=False)
        self.made = []
        server._found["data"] = {}
        server._apics["data"] = {}

    def tearDown(self):
        for f in self.made: Path(f).unlink(missing_ok=True)
        server._found["data"] = {}
        server._apics["data"] = {}
        server.ARTIST_PICS_FILE.unlink(missing_ok=True)
        server.FOUND_COVERS_FILE.unlink(missing_ok=True)
        server.fill_found_covers()
        server.rebuild_in_memory_tree()

    def put(self, path):
        shutil.copy(self.jpg, path)
        self.made.append(Path(path))

    def tree_pic(self, name):
        return next(a for a in server.cached_prebuilt_tree if a["artist"] == name).get("pic")

    def test_folder_picture(self):
        self.put(MUSIC / "Other Artist" / "Other Album" / "cover.jpg")       # an album cover isn't the artist's picture
        self.assertEqual(server.fill_artist_folder_pictures(), 0)
        self.put(MUSIC / "Test Artist" / "artist.jpg")
        self.assertEqual(server.fill_artist_folder_pictures(), 1)
        self.assertEqual(server.fill_artist_folder_pictures(), 0)            # unchanged: nothing to do
        self.assertTrue(self.tree_pic("Test Artist"))
        self.assertIsNone(self.tree_pic("Other Artist"))
        r = self.c.get("/api/artist-picture?name=test%20artist")              # any spelling of the name
        self.assertEqual((r.status_code, r.mimetype, r.data[:3]), (200, "image/jpeg", b"\xff\xd8\xff")); r.close()
        r = self.c.get("/api/artist-picture?name=Other%20Artist")
        self.assertEqual(r.mimetype, "image/svg+xml"); r.close()
        # Subsonic apps get it as the artist's cover.
        lib = server.ss_library()
        arid = next(a for a, ar in lib["artists"].items() if ar["name"] == "Test Artist")
        other = next(a for a, ar in lib["artists"].items() if ar["name"] == "Other Artist")
        self.assertEqual(server.ss_artist(arid, lib, {"artists": set()})["coverArt"], arid)
        self.assertNotEqual(server.ss_artist(other, lib, {"artists": set()})["coverArt"], other)
        # A picture named after the artist in their folder counts too; gone, it's taken away again.
        Path(self.made.pop()).unlink()
        self.assertEqual(server.fill_artist_folder_pictures(), 1)
        self.assertIsNone(self.tree_pic("Test Artist"))
        self.put(MUSIC / "Test Artist" / "Test Artist.png")
        self.assertEqual(server.fill_artist_folder_pictures(), 1)
        self.assertTrue(self.tree_pic("Test Artist"))

    def test_online_pictures(self):
        calls = []
        def online(name):
            calls.append(name)
            return (self.jpg.read_bytes(), "deezer") if name == "Other Artist" else (None, None)
        with unittest.mock.patch.object(server, "_cover_lookup", lambda *a: (None, None)), \
             unittest.mock.patch.object(server, "_artist_picture_online", online):
            self.assertTrue(server.find_missing_covers())
            self.assertEqual(sorted(calls), ["Other Artist", "Test Artist"])
            self.assertEqual(server.artist_picture("Other Artist")["src"], "deezer")
            self.assertTrue(self.tree_pic("Other Artist"))
            # Not found is remembered until a month has passed or the admin asks again.
            calls.clear()
            server.find_missing_covers()
            self.assertEqual(calls, [])
            server.find_missing_covers(retry=True)
            self.assertEqual(calls, ["Test Artist"])
        d = self.admin().get("/api/admin/covers").get_json()["artists"]
        self.assertEqual((d["artists"], d["folder"], d["online"], d["missing"]), (2, 0, 1, 1))
        # A picture in the artist's folder wins over the online one.
        self.put(MUSIC / "Other Artist" / "folder.jpg")
        server.fill_artist_folder_pictures()
        self.assertEqual(server.artist_picture("Other Artist")["src"], "folder")

    def test_deezer_lookup(self):
        img = self.jpg.read_bytes()
        hits = [{"name": "Radiohead Tribute", "nb_fan": 9, "picture_xl": "https://img.example/artist/aaa/1000x1000-0.jpg"},
                {"name": "RADIOHEAD", "nb_fan": 10, "picture_xl": "https://img.example/artist/bbb/1000x1000-0.jpg"},
                {"name": "Radiohead", "nb_fan": 4000, "picture_xl": "https://img.example/artist/ccc/1000x1000-0.jpg"}]
        got = []
        def fetch(url, **kw): got.append(url); return img
        with unittest.mock.patch.object(server, "http_json", lambda url, **kw: {"data": hits}), \
             unittest.mock.patch.object(server, "fetch_bytes", fetch):
            self.assertEqual(server._artist_picture_online("Radiohead"), (img, "deezer"))
            self.assertEqual(got, ["https://img.example/artist/ccc/500x500-0.jpg"])   # exact name, best known, smaller copy
            self.assertEqual(server._artist_picture_online("Nobody"), (None, None))
        blank = [{"name": "Nobody", "picture_xl": "https://img.example/images/artist//1000x1000-0.jpg"}]
        with unittest.mock.patch.object(server, "http_json", lambda url, **kw: {"data": blank}), \
             unittest.mock.patch.object(server, "fetch_bytes", fetch):
            self.assertEqual(server._artist_picture_online("Nobody"), (None, None))   # Deezer's placeholder


class TestProfilesAndTaste(Base):
    def test_additional_profiles_isolate_music_and_taste(self):
        self.register("multi_prof_user")
        tok = self.token("multi_prof_user")
        h_main = {"X-Auth-Token": tok}
        # Initially only the primary profile exists.
        r = self.c.get("/api/user/profiles", headers=h_main)
        self.assertEqual(r.status_code, 200)
        profs = r.get_json()["profiles"]
        self.assertEqual(len(profs), 1)
        self.assertTrue(profs[0]["is_primary"])

        # Create a secondary profile for another person on the same device.
        r = self.c.post("/api/user/profiles", json={"name": "Alex", "color": "#3b82f6"}, headers=h_main)
        self.assertEqual(r.status_code, 201)
        alex = r.get_json()["profile"]
        pid = alex["id"]
        self.assertEqual(alex["name"], "Alex")
        self.assertFalse(alex["is_primary"])
        h_alex = {"X-Auth-Token": tok, "X-Axdio-Profile": pid}

        # Sync different likes, playlists, plays, skips, and taste into each profile.
        rels = sorted(server.library_cache_data.keys())
        song_a, song_b = rels[0], rels[1]
        self.c.post("/api/user/sync", json={"liked_songs": [song_a], "playlists": {"Main Mix": [song_a]}}, headers=h_main)
        self.c.post("/api/user/sync", json={"liked_songs": [song_b], "playlists": {"Alex Gym": [song_b]}}, headers=h_alex)
        self.c.post("/api/user/record_play", json={"rel_path": song_b}, headers=h_alex)
        self.c.post("/api/user/record_skip", json={"rel_path": song_a}, headers=h_alex)
        self.c.post("/api/user/profile", json={"preferences": {"taste": {"genres": ["Phonk", "Metal"], "artists": [{"name": "Other Artist"}], "done": True}}}, headers=h_alex)

        main_sync = self.c.get("/api/user/sync", headers=h_main).get_json()
        alex_sync = self.c.get("/api/user/sync", headers=h_alex).get_json()
        self.assertEqual(main_sync["liked_songs"], [song_a])
        self.assertEqual(alex_sync["liked_songs"], [song_b])
        self.assertEqual(list(main_sync["playlists"].keys()), ["Main Mix"])
        self.assertEqual(list(alex_sync["playlists"].keys()), ["Alex Gym"])
        self.assertEqual(alex_sync["display_name"], "Alex")
        self.assertEqual(alex_sync["active_profile"], pid)
        self.assertEqual(len(alex_sync["history"]), 1)
        self.assertEqual(len(main_sync["history"]), 0)
        self.assertEqual(alex_sync["skips"].get(song_a), 1)
        self.assertEqual(main_sync["skips"], {})
        self.assertEqual(alex_sync["preferences"]["taste"]["genres"], ["Phonk", "Metal"])
        self.assertNotIn("taste", main_sync["preferences"])

        # Rename and delete the secondary profile.
        r = self.c.patch(f"/api/user/profiles/{pid}", json={"name": "Jordan", "color": "#a855f7"}, headers=h_main)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["profile"]["name"], "Jordan")
        r = self.c.delete(f"/api/user/profiles/{pid}", headers=h_main)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.get_json()["profiles"]), 1)

    def test_taste_genres_search_and_recommendations_with_external_source(self):
        # Register a temporary external source plugin to verify external artist search & recommendations.
        def fake_search(q):
            return {
                "artists": [{"id": "ext-a1", "name": f"{q} Live", "cover": "https://img.example/a.jpg"}],
                "albums": [{"id": "ext-al1", "title": f"{q} Essentials", "artist": f"{q} Live", "cover": "https://img.example/al.jpg"}],
                "songs": [{"id": "ext-s1", "title": f"{q} Anthem", "artist": f"{q} Live", "album": f"{q} Essentials", "duration": 200, "cover": "https://img.example/s.jpg"}],
            }
        def fake_radio(item_id):
            return {"songs": [{"id": "ext-r1", "title": "Relevant Radio Song", "artist": "Similar Act", "album": "Radio EP", "duration": 180}]}
        sid = "tastemock"
        server.LIBRARY_SOURCES[sid] = {
            "id": sid, "name": "TasteMock", "plugin": "test",
            "search": fake_search, "stream": lambda i: ("", {}), "radio": fake_radio, "ready": lambda: (True, ""),
        }
        server.cfg_save({server.source_setting(sid): True})
        self.addCleanup(lambda: (server.LIBRARY_SOURCES.pop(sid, None), server._source_cache.clear(), server._taste_rec_cache.clear()))

        # Genres include both library genres and curated universal genres.
        genres = self.c.get("/api/taste/genres").get_json()["genres"]
        names = {g["name"].lower() for g in genres}
        self.assertIn("rock", names)
        self.assertIn("phonk", names)

        # Artist search combines local library matches and external source results.
        hits = self.c.get("/api/taste/search-artists?q=Test").get_json()
        self.assertTrue(hits["has_external"])
        hit_names = [a["name"] for a in hits["artists"]]
        self.assertIn("Test Artist", hit_names)
        self.assertIn("Test Live", hit_names)

        # Recommendations return matching library tracks/albums/artists AND external songs/albums/shelves.
        with unittest.mock.patch.object(server, "similar_artist_names", lambda name: (["Other Artist"], "library")):
            rec = self.c.post("/api/taste/recommendations", json={
                "genres": ["Rock", "Synthwave"],
                "artists": [{"name": "Test Artist"}],
            }).get_json()
        self.assertFalse(rec["empty"])
        self.assertTrue(rec["has_external"])
        self.assertTrue(any(a["name"] == "Test Artist" for a in rec["library"]["artists"]))
        self.assertTrue(len(rec["library"]["tracks"]) >= 1)
        self.assertTrue(len(rec["external"]["tracks"]) >= 2)
        self.assertTrue(any(t["title"] == "Relevant Radio Song" for t in rec["external"]["tracks"]))
        self.assertTrue(len(rec["external"]["albums"]) >= 1)
        self.assertTrue(len(rec["external"]["shelves"]) >= 1)


class TestNewFeaturesSuite(Base):
    def test_profile_pin_lock_and_clean_mode(self):
        self.register("pin_user")
        tok = self.token("pin_user")
        h = {"X-Auth-Token": tok}
        r = self.c.post("/api/user/profiles", json={"name": "Kids", "pin": "2468", "clean_mode": True}, headers=h)
        self.assertEqual(r.status_code, 201)
        kids = r.get_json()["profile"]
        self.assertTrue(kids["has_pin"])
        self.assertTrue(kids["clean_mode"])
        # Wrong PIN rejected; right PIN accepted.
        self.assertEqual(self.c.post("/api/user/profiles/verify-pin", json={"profile_id": kids["id"], "pin": "0000"}, headers=h).status_code, 403)
        self.assertEqual(self.c.post("/api/user/profiles/verify-pin", json={"profile_id": kids["id"], "pin": "2468"}, headers=h).status_code, 200)
        # Clear PIN and verify open access.
        r = self.c.patch(f"/api/user/profiles/{kids['id']}", json={"pin": "", "clean_mode": False}, headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.get_json()["profile"]["has_pin"])
        self.assertFalse(r.get_json()["profile"]["clean_mode"])

    def test_vibe_tuner_preset_and_custom(self):
        r = self.c.post("/api/vibe", json={"mood": "late-night", "include_external": False})
        self.assertEqual(r.status_code, 200)
        d = r.get_json()
        self.assertEqual(d["mood"], "late-night")
        self.assertTrue(len(d["tracks"]) >= 1)
        self.assertTrue(len(d["presets"]) >= 6)
        r2 = self.c.post("/api/vibe", json={"mood": "custom", "energy": 5, "tempo": "fast", "include_external": False})
        self.assertEqual(r2.status_code, 200)
        self.assertIn("Energy 5/5", r2.get_json()["name"])

    def test_release_radar_and_tv_route(self):
        fake_releases = [{"id": "99", "title": "Brand New EP", "artist": "Test Artist", "type": "Single",
                          "release_date": "2026-12-01", "ts": time.time() - 86400, "cover": "https://img.example/ep.jpg", "explicit": False}]
        with unittest.mock.patch.object(server, "_radar_fetch_artist", lambda name: fake_releases if name == "Test Artist" else []):
            r = self.c.get("/api/release-radar")
        self.assertEqual(r.status_code, 200)
        rels = r.get_json()["releases"]
        self.assertTrue(any(x["title"] == "Brand New EP" and not x["in_library"] for x in rels))
        tv = self.c.get("/tv")
        self.assertEqual(tv.status_code, 200)
        self.assertIn("Axdio TV", tv.get_data(as_text=True))

    def test_release_radar_matches_the_library(self):
        """A release counts as in the library when an album of that artist has its name without " - EP" or an edition,
        or (for a single) when the artist has a song of that title; the player gets one of its songs to open."""
        extra = {
            "Radar Band/Night Drive (Deluxe Edition)/01.flac": {"title": "Neon", "artist": "Radar Band", "album": "Night Drive (Deluxe Edition)"},
            "Radar Band/Night Drive (Deluxe Edition)/02.flac": {"title": "Afterglow (feat. Someone)", "artist": "Radar Band", "album": "Night Drive (Deluxe Edition)"},
        }
        with server.library_cache_lock: server.library_cache_data.update(extra)
        def drop():
            with server.library_cache_lock:
                for k in extra: server.library_cache_data.pop(k, None)
        self.addCleanup(drop)
        rels = [
            {"id": "1", "title": "Night Drive - EP", "artist": "Radar Band", "type": "Ep", "release_date": "2026-11-01", "ts": 3, "cover": "", "explicit": False},
            {"id": "2", "title": "Afterglow", "artist": "Radar Band", "type": "single", "release_date": "2026-10-01", "ts": 2, "cover": "", "explicit": False},
            {"id": "3", "title": "Brand New Thing", "artist": "Radar Band", "type": "compile", "release_date": "2026-09-01", "ts": 1, "cover": "", "explicit": True},
        ]
        self.register("radar_fan")
        h = {"X-Auth-Token": self.token("radar_fan")}
        self.c.post("/api/user/profile", json={"preferences": {"followed_artists": ["Radar Band"]}}, headers=h)
        with unittest.mock.patch.object(server, "_radar_fetch_artist", lambda name: rels if server._norm(name) == "radarband" else []):
            got = {x["id"]: x for x in self.c.get("/api/release-radar", headers=h).get_json()["releases"]}
        self.assertTrue(got["1"]["in_library"]); self.assertEqual(got["1"]["kind"], "album"); self.assertIn(got["1"]["rel"], extra)
        self.assertEqual(got["1"]["type"], "EP")
        self.assertTrue(got["2"]["in_library"]); self.assertEqual((got["2"]["kind"], got["2"]["type"]), ("song", "Single"))
        self.assertEqual(got["2"]["rel"], "Radar Band/Night Drive (Deluxe Edition)/02.flac")
        self.assertFalse(got["3"]["in_library"]); self.assertNotIn("rel", got["3"]); self.assertEqual(got["3"]["type"], "Compilation")
        with unittest.mock.patch.object(server, "_radar_fetch_artist", lambda name: rels[::-1] if server._norm(name) == "radarband" else []):
            order = [x["id"] for x in self.c.get("/api/release-radar", headers=h).get_json()["releases"]]
        self.assertEqual(order, ["1", "2", "3"])        # newest first

    def test_release_radar_starts_from_the_biggest_artists(self):
        """With nothing followed or played, Release Radar looks up the artists with the most songs in the library."""
        extra = {f"Zz Big Band/Album/{i:02d}.flac": {"title": f"Song {i}", "artist": "Zz Big Band", "album": "Album"} for i in range(40)}
        extra.update({f"Aa Small {i}/A/01.flac": {"title": "One", "artist": f"Aa Small {i}", "album": "A"} for i in range(12)})
        with server.library_cache_lock:
            server.library_cache_data.update(extra)
        self.addCleanup(server.forget_library_paths, list(extra))
        self.register("radar_new")
        h = {"X-Auth-Token": self.token("radar_new")}
        with unittest.mock.patch.object(server, "_radar_fetch_artist", lambda name: []):
            seeds = self.c.get("/api/release-radar", headers=h).get_json()["seeds"]
        self.assertEqual(seeds[0], "Zz Big Band")
        self.assertLessEqual(len(seeds), 8)

    def test_release_radar_switch(self):
        """Admins can turn Release Radar off (it looks artists up on Deezer): no lookups, and the player hides it."""
        self.assertTrue(self.c.get("/api/library/cache").get_json()["settings"]["features"]["radar"])
        self.settings(feature_radar=False)
        try:
            called = []
            with unittest.mock.patch.object(server, "_radar_fetch_artist", lambda name: called.append(name) or []):
                r = self.c.get("/api/release-radar")
            self.assertEqual(r.status_code, 403)
            self.assertTrue(r.get_json()["disabled"])
            self.assertEqual(called, [])
            self.assertFalse(self.c.get("/api/library/cache").get_json()["settings"]["features"]["radar"])
        finally:
            self.settings(feature_radar=True)

    def test_jukebox_qr_guest_queue_and_voting(self):
        self.register("jk_host")
        tok = self.token("jk_host")
        hh = {"X-Auth-Token": tok}
        r = self.c.post("/api/jukebox/start", json={"name": "Living Room", "allow_external": False}, headers=hh)
        self.assertEqual(r.status_code, 201)
        body = r.get_json()
        code = body["room"]["code"]
        self.assertIn("<svg", body["qr_svg"])
        # The QR code draws exactly the dark modules (it used to be one black square).
        m = server.qr_matrix(body["url"])
        dark = set(re.findall(r'<rect x="(\d+)" y="(\d+)" width="1"', body["qr_svg"]))
        self.assertEqual(dark, {(str(c + 2), str(r + 2)) for r, row in enumerate(m) for c, v in enumerate(row) if v == "1"})
        self.assertLess(len(dark), len(m) ** 2 * .7)
        # Guest page loads without login.
        page = self.c.get(f"/jukebox/{code}")
        self.assertEqual(page.status_code, 200)
        self.assertIn("Axdio Jukebox", page.get_data(as_text=True))
        # Guest searches & adds two songs without auth.
        sr = self.c.get(f"/api/jukebox/{code}/search?q=Test")
        self.assertEqual(sr.status_code, 200)
        self.assertTrue(len(sr.get_json()["songs"]) >= 1)
        rels = sorted(server.library_cache_data.keys())
        s1, s2 = rels[0], rels[1]
        a1 = self.c.post(f"/api/jukebox/{code}/add", json={"rel": s1, "guest_id": "g1", "added_by": "Sam"})
        a2 = self.c.post(f"/api/jukebox/{code}/add", json={"rel": s2, "guest_id": "g2", "added_by": "Lee"})
        self.assertEqual(a1.status_code, 201)
        self.assertEqual(a2.status_code, 201)
        q = a2.get_json()["room"]["queue"]
        id2 = next(x["id"] for x in q if x["rel"] == s2)
        # Second guest upvotes s2 so s2 moves ahead of s1.
        vr = self.c.post(f"/api/jukebox/{code}/vote", json={"id": id2, "guest_id": "g1"})
        self.assertEqual(vr.status_code, 200)
        self.assertEqual(vr.get_json()["room"]["queue"][0]["rel"], s2)
        # Host pops the top-voted song (s2).
        pr = self.c.post(f"/api/jukebox/{code}/pop", json={}, headers=hh)
        self.assertEqual(pr.status_code, 200)
        self.assertEqual(pr.get_json()["item"]["rel"], s2)
        # Host closes room.
        self.assertEqual(self.c.post(f"/api/jukebox/{code}/close", json={}, headers=hh).status_code, 200)
        self.assertEqual(self.c.get(f"/api/jukebox/{code}").status_code, 404)

    def test_jukebox_guest_details(self):
        self.register("jk_host2")
        hh = {"X-Auth-Token": self.token("jk_host2")}
        code = self.c.post("/api/jukebox/start", json={"allow_external": False, "max_per_guest": "lots"}, headers=hh).get_json()["room"]["code"]
        rel, m = next((r, m) for r, m in sorted(server.library_cache_data.items()) if m.get("title") and m.get("artist"))
        # Words in any order: artist first, then a word from the title.
        q = f"{m['artist'].split()[0]} {m['title'].split()[-1]}"
        songs = self.c.get(f"/api/jukebox/{code}/search", query_string={"q": q}).get_json()["songs"]
        self.assertIn(rel, [x["rel"] for x in songs])
        # A library song shows the library's title and art, whatever the guest sent; odd numbers don't crash.
        a = self.c.post(f"/api/jukebox/{code}/add", json={"rel": rel, "guest_id": "g1", "added_by": "Sam", "title": "Spoof",
                                                          "cover": "javascript:x", "duration": "long"})
        self.assertEqual(a.status_code, 201)
        it = a.get_json()["room"]["queue"][0]
        self.assertEqual(it["title"], m["title"])
        self.assertIn("cover?path=", it["cover"])
        self.assertTrue(it["mine"])
        st = self.c.get(f"/api/jukebox/{code}?guest=g2").get_json()
        self.assertFalse(st["queue"][0]["mine"])
        self.assertEqual(st["max_per_guest"], 5)
        self.assertNotIn("guest_id", st["queue"][0])
        # Something not in the library keeps what was sent, but only a web or own address as its picture.
        b = self.c.post(f"/api/jukebox/{code}/add", json={"rel": "ext:abc", "guest_id": "g2", "title": "Far", "cover": "data:image/png;base64,AA",
                                                          "duration": "1e999", "ext": {"path": "ext:abc"}})
        self.assertEqual(b.status_code, 201)
        far = next(x for x in b.get_json()["room"]["queue"] if x["rel"] == "ext:abc")
        self.assertEqual((far["title"], far["cover"]), ("Far", ""))
        # Art comes through the jukebox's own address, which works for guests on a server that wants people to sign in.
        self.assertTrue(it["cover"].startswith(f"/api/jukebox/{code}/cover?"))
        self.assertTrue(songs[0]["cover"].startswith(f"/api/jukebox/{code}/cover?"))
        self.c.post(f"/api/jukebox/{code}/now", json={"now_playing": {"title": "T", "cover": "/api/cover?path=" + urllib.parse.quote(rel)}}, headers=hh)
        self.settings(require_login=True)
        try:
            guest = server.app.test_client()
            np = guest.get(f"/api/jukebox/{code}?guest=g2").get_json()["now_playing"]
            self.assertTrue(np["cover"].startswith(f"/api/jukebox/{code}/cover?"))
            self.assertEqual(guest.get("/api/cover?path=" + urllib.parse.quote(rel)).status_code, 401)
            self.assertEqual(guest.get(np["cover"]).status_code, 200)
            self.assertEqual(guest.get(it["cover"]).status_code, 200)
            odd = guest.get(f"/api/jukebox/{code}/cover?path=../../etc/passwd")
            self.assertEqual((odd.status_code, odd.mimetype), (200, "image/svg+xml"))
            self.c.post(f"/api/jukebox/{code}/close", json={}, headers=hh)
            self.assertEqual(guest.get(it["cover"]).status_code, 404)
        finally:
            self.settings(require_login=False)

    def test_playlist_url_import_and_sync(self):
        self.register("pl_sync_user")
        tok = self.token("pl_sync_user")
        hh = {"X-Auth-Token": tok}
        rels = sorted(server.library_cache_data.keys())
        m = server.library_cache_data[rels[0]]
        fake_songs = [{"title": m["title"], "artist": m["artist"]}]
        with unittest.mock.patch.object(server, "_playlist_from_url", lambda u: ("Road Trip", fake_songs)):
            imp = self.c.post("/api/playlists/import", json={"url": "https://example.com/list.m3u8"}, headers=hh)
            self.assertEqual(imp.status_code, 200)
            self.assertEqual(imp.get_json()["found"], 1)
            cr = self.c.post("/api/playlists/synced", json={"url": "https://example.com/list.m3u8"}, headers=hh)
            self.assertEqual(cr.status_code, 201)
            sid = cr.get_json()["synced"]["id"]
            sy = self.c.post(f"/api/playlists/synced/{sid}/sync", json={}, headers=hh)
            self.assertEqual(sy.status_code, 200)
            self.assertEqual(sy.get_json()["found"], 1)
            dl = self.c.delete(f"/api/playlists/synced/{sid}", headers=hh)
            self.assertEqual(dl.status_code, 200)


class FakePodcastHost:
    """A podcast on 127.0.0.1: an RSS feed (through a redirect), episodes that answer Range, and a web page."""
    FEED = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Fake Talk</title><itunes:author>Ann Host</itunes:author><description>&lt;p&gt;Talk about &lt;b&gt;things&lt;/b&gt;.&lt;/p&gt;</description>
<itunes:image href="http://127.0.0.1:{port}/art.png"/>
<item><title>Old one</title><guid>ep-1</guid><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><itunes:duration>1:02:03</itunes:duration>
<enclosure url="http://127.0.0.1:{port}/track/ep1.mp3" type="audio/mpeg" length="100"/></item>
<item><title>New one</title><guid>ep-2</guid><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate><itunes:duration>95</itunes:duration>
<content:encoded>&lt;p&gt;First line&lt;/p&gt;&lt;p&gt;Second &amp;amp; last&lt;/p&gt;</content:encoded>
<enclosure url="http://127.0.0.1:{port}/ep2.mp3" type="audio/mpeg" length="100"/></item>
<item><title>A video</title><guid>ep-3</guid><enclosure url="http://127.0.0.1:{port}/v.mp4" type="video/mp4"/></item>
<item><title>No sound</title><guid>ep-4</guid></item>
</channel></rss>"""

    def __init__(self):
        import http.server
        outer = self
        self.audio = bytes(range(100))
        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def send(self, code, ctype, body=b"", extra=()):
                self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
                for k, v in extra: self.send_header(k, v)
                self.end_headers(); self.wfile.write(body)
            def do_GET(self):
                outer.seen.append((self.path, self.headers.get("Range")))
                if self.path == "/feed": self.send(302, "text/html", extra=[("Location", "/feed.xml")])
                elif self.path == "/feed.xml": self.send(200, "application/rss+xml", outer.FEED.replace("{port}", str(outer.port)).encode())
                elif self.path == "/page": self.send(200, "text/html", b"<!doctype html><html><body>hi</body></html>")
                elif self.path.startswith("/track/"): self.send(302, "text/html", extra=[("Location", "/ep1.mp3")])
                elif self.path in ("/ep1.mp3", "/ep2.mp3"):
                    m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
                    if m:
                        a = int(m.group(1)); b = int(m.group(2) or 99)
                        self.send(206, "audio/mpeg", outer.audio[a:b + 1], extra=[("Content-Range", f"bytes {a}-{b}/100"), ("Accept-Ranges", "bytes")])
                    else: self.send(200, "audio/mpeg", outer.audio)
                else: self.send(404, "text/plain")
        self.seen = []
        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
    def url(self, path): return f"http://127.0.0.1:{self.port}{path}"
    def stop(self): self.srv.shutdown(); self.srv.server_close()


class TestPodcasts(Social):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.host = FakePodcastHost()

    @classmethod
    def tearDownClass(cls):
        cls.host.stop()

    def setUp(self):
        super().setUp()
        self.ha = self.user("padmin")                     # the fake host is on 127.0.0.1: only admins may reach it
        with server.users_lock: server.users_data["padmin"]["is_admin"] = True
        self.hl = self.user("plistener")
        with server._pod_lock: server._pod_mem.clear(); server._pod_checks.clear()

    def test_parse_feed(self):
        feed = server.pod_parse(FakePodcastHost.FEED.replace("{port}", "1").encode(), "http://x/feed")
        self.assertEqual((feed["title"], feed["author"], feed["about"]), ("Fake Talk", "Ann Host", "Talk about things."))
        self.assertEqual([e["title"] for e in feed["episodes"]], ["New one", "Old one"])   # newest first, video and silent left out
        new, old = feed["episodes"]
        self.assertEqual((new["dur"], old["dur"]), (95, 3723))
        self.assertEqual(new["notes"], "First line\n\nSecond & last")
        self.assertEqual(old["date"], 1704103200)
        with self.assertRaises(server.PodcastError): server.pod_parse(b"<!doctype html><html></html>", "http://x")
        with self.assertRaises(server.PodcastError): server.pod_parse(b'<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "aaaa">]><rss><channel/></rss>', "http://x")
        with self.assertRaises(server.PodcastError): server.pod_parse(b"<rss><channel><item>", "http://x")

    def test_follow_play_and_resume(self):
        # Listeners can't make the server read addresses on its own network; admins can (that's where the fake host is).
        self.assertEqual(self.c.post("/api/podcasts", json={"feed": self.host.url("/feed")}, headers=self.hl).status_code, 400)
        page = self.c.post("/api/podcasts", json={"feed": self.host.url("/page")}, headers=self.ha)
        self.assertEqual(page.status_code, 400)
        self.assertIn("web page", page.get_json()["error"])
        self.assertEqual(server.app.test_client().post("/api/podcasts", json={"feed": self.host.url("/feed")}).status_code, 401)
        p = self.c.post("/api/podcasts", json={"feed": self.host.url("/feed")}, headers=self.ha).get_json()
        self.assertTrue(p["subscribed"] and p["id"].startswith("p"))
        self.assertEqual(p["title"], "Fake Talk")
        self.assertTrue(p["image"].startswith("/api/podcasts/image?u="))
        self.assertNotIn("127.0.0.1", json.dumps(p["episodes"]))           # episodes play through the server
        new = p["episodes"][0]
        self.assertEqual(new["rel"], f"@pod:{p['id']}/{new['id']}")
        mine = self.c.get("/api/podcasts", headers=self.ha).get_json()
        self.assertEqual([x["title"] for x in mine["podcasts"]], ["Fake Talk"])
        self.assertEqual(self.c.get("/api/podcasts", headers=self.hl).get_json()["podcasts"], [])   # only theirs
        # Playing: whole file, a range (seeking), and an episode behind a counting redirect.
        r = self.c.get(f"/api/podcasts/{p['id']}/{new['id']}/stream", headers=self.ha)
        self.assertEqual((r.status_code, r.mimetype, r.get_data()), (200, "audio/mpeg", self.host.audio))
        r = self.c.get(f"/api/podcasts/{p['id']}/{new['id']}/stream", headers={**self.ha, "Range": "bytes=10-19"})
        self.assertEqual((r.status_code, r.headers["Content-Range"], r.get_data()), (206, "bytes 10-19/100", self.host.audio[10:20]))
        old = p["episodes"][1]
        self.assertEqual(self.c.get(f"/api/podcasts/{p['id']}/{old['id']}/stream", headers=self.ha).get_data(), self.host.audio)
        self.assertEqual(self.c.get(f"/api/podcasts/{p['id']}/0123456789abcdef/stream", headers=self.ha).status_code, 404)
        # Where the listener is, and played.
        self.assertEqual(self.c.post("/api/podcasts/progress", json={"items": [{"rel": "@pod:nope", "pos": 1}]}, headers=self.ha).status_code, 400)
        self.c.post("/api/podcasts/progress", json={"items": [{"rel": new["rel"], "pos": 40, "dur": 95}]}, headers=self.ha)
        prog = self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"]
        self.assertEqual((prog[new["rel"]]["pos"], prog[new["rel"]].get("done")), (40, None))
        mk = self.c.post(f"/api/podcasts/{p['id']}", json={"played": True}, headers=self.ha)
        self.assertEqual(mk.status_code, 200, mk.get_data())
        prog = self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"]
        self.assertTrue(prog[new["rel"]]["done"] and prog[old["rel"]]["done"])
        # Another listener can open a podcast someone just read (from a search), but not reach unknown ids.
        self.assertEqual(self.c.get(f"/api/podcasts/{p['id']}", headers=self.hl).get_json()["subscribed"], False)
        self.assertEqual(self.c.get("/api/podcasts/p000000000000", headers=self.hl).status_code, 404)
        # Unfollowing forgets the places too.
        self.c.delete(f"/api/podcasts/{p['id']}", headers=self.ha)
        got = self.c.get("/api/podcasts", headers=self.ha).get_json()
        self.assertEqual((got["podcasts"], got["progress"]), ([], {}))

    def test_subsonic(self):
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.ha).get_json()["password"]
        def call(method, **params):
            q = {"u": "padmin", "t": hashlib.md5((pw + "s4lt").encode()).hexdigest(), "s": "s4lt", "v": "1.16.1", "c": "test", "f": "json", **params}
            return self.c.get(f"/rest/{method}", query_string=q)
        def res(method, **params): return call(method, **params).get_json()["subsonic-response"]
        self.assertTrue(res("getUser", username="padmin")["user"]["podcastRole"])
        self.assertEqual(res("getPodcasts")["podcasts"]["channel"], [])
        self.assertEqual(res("createPodcastChannel", url=self.host.url("/page"))["status"], "failed")
        self.assertEqual(res("createPodcastChannel", url=self.host.url("/feed"))["status"], "ok")
        ch = res("getPodcasts")["podcasts"]["channel"]
        self.assertEqual([(c["title"], c["status"]) for c in ch], [("Fake Talk", "completed")])
        self.assertEqual([e["title"] for e in ch[0]["episode"]], ["New one", "Old one"])
        new = ch[0]["episode"][0]
        self.assertEqual((new["streamId"], new["channelId"], new["duration"], new["suffix"], new["publishDate"]),
                         (new["id"], ch[0]["id"], 95, "mp3", "2024-01-02T10:00:00.000Z"))
        self.assertNotIn("episode", res("getPodcasts", includeEpisodes="false")["podcasts"]["channel"][0])
        self.assertEqual(len(res("getPodcasts", id=ch[0]["id"])["podcasts"]["channel"][0]["episode"]), 2)
        self.assertEqual(res("getPodcasts", id="pc-p000000000000")["error"]["code"], 70)
        self.assertEqual([e["title"] for e in res("getNewestPodcasts", count=1)["newestPodcasts"]["episode"]], ["New one"])
        self.assertEqual(res("getPodcastEpisode", id=new["id"])["podcastEpisode"]["title"], "New one")
        # Episodes play through the server, seeking too; pictures from a private address aren't fetched (a plain one instead).
        r = call("stream", id=new["streamId"])
        self.assertEqual((r.status_code, r.get_data()), (200, self.host.audio))
        self.assertEqual(call("stream", id="pe-p000000000000-0123456789abcdef").get_json()["subsonic-response"]["error"]["code"], 70)
        self.assertEqual(call("getCoverArt", id=ch[0]["id"]).mimetype, "image/svg+xml")
        # Played on the web shows as played; another listener sees none of it; unfollowing.
        self.c.post(f"/api/podcasts/{ch[0]['id'][3:]}", json={"played": True}, headers=self.ha)
        self.assertEqual(res("getPodcastEpisode", id=new["id"])["podcastEpisode"]["playCount"], 1)
        self.assertEqual(res("deletePodcastChannel", id=ch[0]["id"])["status"], "ok")
        self.assertEqual(res("getPodcasts")["podcasts"]["channel"], [])
        self.assertEqual(res("deletePodcastChannel", id=ch[0]["id"])["error"]["code"], 70)
        self.settings(feature_podcasts=False)
        try:
            self.assertEqual(res("getPodcasts")["podcasts"]["channel"], [])
            self.assertEqual(res("createPodcastChannel", url=self.host.url("/feed"))["error"]["code"], 50)
            self.assertFalse(res("getUser", username="padmin")["user"]["podcastRole"])
        finally: self.settings(feature_podcasts=True)

    def test_images_are_signed_and_search(self):
        url = self.host.url("/art.png")
        self.assertEqual(self.c.get("/api/podcasts/image", query_string={"u": url, "s": "0" * 20}).status_code, 404)
        self.assertEqual(self.c.get(server.pod_img(url)).status_code, 404)    # on a private network: never fetched
        with unittest.mock.patch.object(server, "http_json", return_value={"results": [
                {"feedUrl": "https://example.com/a.xml", "collectionName": "A Show", "artistName": "Bea", "artworkUrl600": "https://img.example/a.jpg", "trackCount": 12},
                {"collectionName": "No feed"}]}) as hj:
            res = self.c.get("/api/podcasts/search?q=a show", headers=self.hl).get_json()["results"]
        self.assertIn("media=podcast", hj.call_args[0][0])
        self.assertEqual([(r["title"], r["author"], r["count"], r["subscribed"]) for r in res], [("A Show", "Bea", 12, False)])
        self.assertTrue(res[0]["image"].startswith("/api/podcasts/image?u=https%3A%2F%2Fimg.example"))

    def test_opml_import_and_export(self):
        opml = ('<?xml version="1.0"?><opml version="2.0"><head><title>x</title></head><body>'
                '<outline text="Shows"><outline type="rss" text="Fake &amp; Co" xmlUrl="%s"/>'
                '<outline type="rss" text="Bad" xmlUrl="ftp://nope/feed"/><outline text="No feed"/></outline>'
                '<outline type="rss" text="Dup" xmlurl="%s"/></body></opml>') % (self.host.url("/feed"), self.host.url("/feed"))
        self.assertEqual(server.pod_opml_parse(opml.encode()), [(self.host.url("/feed"), "Fake & Co")])
        self.assertEqual(server.pod_opml_parse(b"https://a.example/rss\nnot one\n  http://b.example/f.xml, \n"),
                         [("https://a.example/rss", ""), ("http://b.example/f.xml", "")])
        for bad in (b"", b"just words", b'<?xml version="1.0"?><!DOCTYPE o [<!ENTITY a "a">]><opml/>', b"<opml><body><outline"):
            with self.assertRaises(server.PodcastError): server.pod_opml_parse(bad)
        self.assertEqual(server.app.test_client().post("/api/podcasts/opml", data=opml).status_code, 401)
        self.assertEqual(server.app.test_client().get("/api/podcasts/opml").status_code, 401)
        r = self.c.post("/api/podcasts/opml", data={"file": (io.BytesIO(opml.encode()), "subs.opml")},
                        content_type="multipart/form-data", headers=self.ha).get_json()
        self.assertEqual((r["found"], r["added"], r["already"], r["over"]), (1, 1, 0, 0))
        pid = server.pod_id(self.host.url("/feed"))
        for _ in range(100):                                     # the feeds are read after the answer
            if server.pod_cached(pid): break
            time.sleep(0.05)
        self.assertEqual(self.c.post("/api/podcasts/opml", data=opml, headers=self.ha).get_json()["already"], 1)
        mine = self.c.get("/api/podcasts", headers=self.ha).get_json()["podcasts"]
        self.assertEqual([(p["id"], p["title"], p["count"]) for p in mine], [(pid, "Fake & Co", 2)])
        out = self.c.get("/api/podcasts/opml", headers=self.ha)
        self.assertIn("attachment", out.headers["Content-Disposition"])
        back = server.pod_opml_parse(out.data)
        self.assertEqual(back, [(self.host.url("/feed"), "Fake & Co")])         # round trip
        self.assertNotIn(b"<outline", self.c.get("/api/podcasts/opml", headers=self.hl).data)
        # Over the limit: the rest is counted, not added.
        with unittest.mock.patch.object(server, "PODCASTS_MAX", 1):
            r = server.pod_import("padmin", [("https://c.example/feed", "")], background=False)
        self.assertEqual((r["added"], r["over"]), (0, 1))
        self.assertEqual(self.c.post("/api/podcasts/opml", data=b"x" * (server.POD_OPML_MAX + 1), headers=self.ha).status_code, 413)

    def test_player_pages_and_single_episode_marks(self):
        # The web player's Podcasts page (and a podcast's own, ?id=) opens straight from its address, also offline.
        for path in ("/podcasts", "/podcasts?id=p0123456789ab"):
            r = self.c.get(path)
            self.assertEqual(r.status_code, 200, path)
            self.assertIn(b"<html", r.data.lower())
        self.assertIn("/podcasts", server._PAGE_PATHS)
        self.assertIn(b"'/podcasts'", self.c.get("/sw.js").data)
        # The player marks one episode played (a single item, not a list) and clears it again ("Mark as not played").
        p = self.c.post("/api/podcasts", json={"feed": self.host.url("/feed")}, headers=self.ha).get_json()
        rel = p["episodes"][0]["rel"]
        r = self.c.post("/api/podcasts/progress", json={"rel": rel, "pos": 95, "dur": 95, "done": True}, headers=self.ha)
        self.assertEqual(r.status_code, 200, r.get_data())
        self.assertTrue(self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"][rel]["done"])
        self.c.post("/api/podcasts/progress", json={"rel": rel, "clear": True}, headers=self.ha)
        self.assertNotIn(rel, self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"])
        # Signed out, places stay on the device: the server says to sign in.
        self.assertEqual(server.app.test_client().post("/api/podcasts/progress", json={"rel": rel, "pos": 1}).status_code, 401)
        self.c.delete(f"/api/podcasts/{p['id']}", headers=self.ha)

    def test_offline_places_sent_later(self):
        # A phone sends places it kept while offline, with when they were saved: an older one than the server's is left out.
        p = self.c.post("/api/podcasts", json={"feed": self.host.url("/feed")}, headers=self.ha).get_json()
        new, old = p["episodes"][0]["rel"], p["episodes"][1]["rel"]
        now = int(time.time())
        self.c.post("/api/podcasts/progress", json={"rel": new, "pos": 60, "dur": 95}, headers=self.ha)   # another device, now
        r = self.c.post("/api/podcasts/progress", json={"items": [
            {"rel": new, "pos": 20, "dur": 95, "at": now - 3600},          # from an hour ago: the newer place stays
            {"rel": old, "pos": 300, "dur": 3723, "at": now - 600}]}, headers=self.ha).get_json()
        self.assertEqual(r["progress"][new]["pos"], 60)
        self.assertEqual((r["progress"][old]["pos"], r["progress"][old]["at"]), (300, now - 600))
        prog = self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"]
        self.assertEqual((prog[new]["pos"], prog[old]["pos"]), (60, 300))
        # A newer offline place wins; a time in the future counts as now; nonsense times are ignored.
        r = self.c.post("/api/podcasts/progress", json={"rel": old, "pos": 310, "at": now + 999999}, headers=self.ha).get_json()
        self.assertEqual(r["progress"][old]["pos"], 310)
        self.assertLessEqual(r["progress"][old]["at"], int(time.time()))
        for bad in ("soon", True, -5, float("inf")):
            r = self.c.post("/api/podcasts/progress", data=json.dumps({"rel": new, "pos": 70, "at": bad}).replace("Infinity", "1e400"),
                            content_type="application/json", headers=self.ha)
            self.assertEqual(r.status_code, 200, bad)
        self.assertEqual(self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"][new]["pos"], 70)
        # A late "not played" from the phone doesn't take away a newer place either.
        self.c.post("/api/podcasts/progress", json={"rel": new, "clear": True, "at": now - 60}, headers=self.ha)
        self.assertIn(new, self.c.get("/api/podcasts", headers=self.ha).get_json()["progress"])
        self.c.delete(f"/api/podcasts/{p['id']}", headers=self.ha)

    def test_turned_off(self):
        self.settings(feature_podcasts=False)
        try:
            self.assertEqual(self.c.get("/api/podcasts", headers=self.hl).status_code, 403)
            self.assertFalse(self.c.get("/api/library/cache").get_json()["settings"]["features"]["podcasts"])
        finally: self.settings(feature_podcasts=True)


class TestLinkedAccounts(Base):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        c = server.app.test_client()
        c.post("/api/auth/register", json={"username": "linker", "password": "long-password-1"})
        cls.tok = c.post("/api/auth/login", json={"username": "linker", "password": "long-password-1"}).get_json()["token"]
        cls.h = {"X-Auth-Token": cls.tok}

    def setUp(self):
        super().setUp()
        self.settings(feature_linked_accounts=True, spotify_client_id="", spotify_client_secret="",
                      google_client_id="", google_client_secret="", lastfm_api_key="", lastfm_api_secret="")
        with server.users_lock:
            rec = server.users_data["linker"]
            rec.pop("linked_accounts", None)
            rec.pop("scrobbling", None)
            rec["playlists"] = {}
            rec["liked_songs"] = []
            server.save_users("linker")
        with server._db_lock:
            server.db().execute("DELETE FROM plays WHERE user = ?", ("linker",))

    def test_secret_seal_and_export_redaction(self):
        sealed = server._secret_seal("super-secret-oauth-token")
        self.assertTrue(sealed.startswith("s1:"))
        self.assertNotIn("super-secret", sealed)
        self.assertEqual(server._secret_open(sealed), "super-secret-oauth-token")
        # Tampering invalidates the MAC
        bad = "s1:" + sealed[3:-2] + ("AA" if not sealed.endswith("AA") else "BB")
        self.assertEqual(server._secret_open(bad), "")
        # Stored linked_accounts are stripped from user data export
        server._linked_set("linker", "spotify", {"access_token": "tok123", "user": "SpUser"})
        exp = self.c.get("/api/user/export", headers=self.h).get_json()
        self.assertNotIn("linked_accounts", exp["account"])

    def test_admin_redirect_uris_and_feature_flag(self):
        a = self.admin()
        r = a.get("/api/admin/v2/linked-accounts")
        self.assertEqual(r.status_code, 200)
        d = r.get_json()
        self.assertEqual(d["spotify_redirect_path"], "/api/user/linked/spotify/callback")
        self.assertEqual(d["youtube_redirect_path"], "/api/user/linked/youtube/callback")
        self.settings(feature_linked_accounts=False)
        self.assertEqual(self.c.get("/api/user/linked/spotify/playlists", headers=self.h).status_code, 403)
        self.assertFalse(self.c.get("/api/branding").get_json()["settings"]["features"]["linked_accounts"])

    def test_spotify_oauth_playlists_import_and_history(self):
        self.settings(spotify_client_id="sp_cid", spotify_client_secret="sp_csec")
        # Log in with cookie session so OAuth redirects see get_current_user()
        self.c.post("/api/auth/login", json={"username": "linker", "password": "long-password-1"})
        r = self.c.get("/api/user/linked/spotify/connect?o=https://music.example.com")
        self.assertEqual(r.status_code, 302)
        loc = r.headers["Location"]
        self.assertIn("accounts.spotify.com/authorize", loc)
        self.assertIn("playlist-read-private", loc)
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)
        state = qs["state"][0]

        def fake_http(url, data=None, headers=None, timeout=10):
            if "accounts.spotify.com/api/token" in url:
                return {"access_token": "sp-access-1", "refresh_token": "sp-refresh-1", "expires_in": 3600}
            if url.endswith("/v1/me"):
                return {"id": "sp42", "display_name": "Alex Spotify"}
            if "/v1/me/tracks?limit=1" in url:
                return {"total": 2}
            if "/v1/me/tracks?limit=50" in url:
                return {"items": [
                    {"track": {"name": "Opening", "artists": [{"name": "Test Artist"}], "album": {"name": "First Album"}, "duration_ms": 12000}},
                    {"track": {"name": "Missing Song", "artists": [{"name": "Ghost"}], "album": {"name": "None"}, "duration_ms": 180000}},
                ], "next": None}
            if "/v1/me/playlists" in url:
                return {"items": [{"id": "plPrivate1", "name": "Secret Mix", "public": False, "collaborative": False,
                                   "tracks": {"total": 2}, "images": []}], "next": None}
            if "/v1/playlists/plPrivate1?fields=name" in url:
                return {"name": "Secret Mix"}
            if "/v1/playlists/plPrivate1/tracks" in url:
                return {"items": [
                    {"track": {"name": "Opening", "artists": [{"name": "Test Artist"}], "album": {"name": "First Album"}, "duration_ms": 12000}},
                    {"track": {"name": "Second Song", "artists": [{"name": "Test Artist"}], "album": {"name": "First Album"}, "duration_ms": 9500}},
                ], "next": None}
            if "/v1/me/player/recently-played" in url:
                return {"items": [
                    {"played_at": "2026-04-10T18:00:00Z", "track": {"name": "Opening", "artists": [{"name": "Test Artist"}], "album": {"name": "First Album"}, "duration_ms": 12000}},
                    {"played_at": "2026-04-10T18:10:00Z", "track": {"name": "Unowned", "artists": [{"name": "Nobody"}], "album": {"name": ""}, "duration_ms": 180000}},
                ]}
            return {}

        with unittest.mock.patch.object(server, "_http_json", side_effect=fake_http):
            cb = self.c.get(f"/api/user/linked/spotify/callback?code=abc&state={state}")
            self.assertEqual(cb.status_code, 302)
            self.assertIn("linked=spotify:connected", cb.headers["Location"])
            st = self.c.get("/api/user/linked", headers=self.h).get_json()
            self.assertTrue(st["spotify"]["connected"])
            self.assertEqual(st["spotify"]["user"], "Alex Spotify")
            # Tokens are stored encrypted on disk
            with server.users_lock:
                raw_tok = server.users_data["linker"]["linked_accounts"]["spotify"]["access_token"]
            self.assertTrue(raw_tok.startswith("s1:"))

            # Browse playlists (Liked Songs + Private playlist)
            pls = self.c.get("/api/user/linked/spotify/playlists", headers=self.h).get_json()["playlists"]
            self.assertEqual(len(pls), 2)
            self.assertTrue(pls[0]["is_liked"])
            self.assertTrue(pls[1]["private"])
            self.assertEqual(pls[1]["name"], "Secret Mix")

            # Preview private playlist
            prev = self.c.get("/api/user/linked/spotify/playlists/plPrivate1", headers=self.h).get_json()
            self.assertEqual((prev["total"], prev["found"]), (2, 2))

            # Batch import private playlist + Liked Songs (also adding to Liked Songs)
            imp = self.c.post("/api/user/linked/spotify/import-playlists", json={"items": [
                {"id": "plPrivate1", "name": "Secret Mix"},
                {"id": "__liked__", "name": "Spotify Likes", "save_as_likes": True},
            ]}, headers=self.h).get_json()
            self.assertEqual(imp["liked_added"], 1)
            self.assertEqual(imp["results"][0]["created_name"], "Secret Mix")
            self.assertEqual(imp["results"][1]["found"], 1)
            with server.users_lock:
                rec = server.users_data["linker"]
                self.assertIn("Secret Mix", rec["playlists"])
                self.assertEqual(len(rec["playlists"]["Secret Mix"]), 2)
                self.assertIn(self.rel("Opening"), rec["liked_songs"])

            # Live history preview & commit + deduplication
            hp = self.c.post("/api/user/linked/spotify/history", headers=self.h).get_json()
            self.assertEqual((hp["plays"], hp["missing_plays"], hp["added"]), (1, 1, False))
            hc = self.c.post("/api/user/linked/spotify/history?commit=1", headers=self.h).get_json()
            self.assertEqual((hc["plays"], hc["added"]), (1, True))
            hc2 = self.c.post("/api/user/linked/spotify/history?commit=1", headers=self.h).get_json()
            self.assertEqual((hc2["plays"], hc2["already"]), (0, 1))

            # Disconnect
            disc = self.c.post("/api/user/linked/spotify/disconnect", headers=self.h).get_json()
            self.assertFalse(disc["spotify"]["connected"])

    def test_youtube_oauth_private_playlists(self):
        self.settings(google_client_id="g_cid", google_client_secret="g_csec")
        self.c.post("/api/auth/login", json={"username": "linker", "password": "long-password-1"})
        r = self.c.get("/api/user/linked/youtube/connect")
        self.assertEqual(r.status_code, 302)
        state = urllib.parse.parse_qs(urllib.parse.urlparse(r.headers["Location"]).query)["state"][0]

        def fake_http(url, data=None, headers=None, timeout=10):
            if "oauth2.googleapis.com/token" in url:
                return {"access_token": "yt-access", "refresh_token": "yt-refresh", "expires_in": 3600}
            if "/youtube/v3/channels" in url:
                return {"items": [{"snippet": {"title": "Alex YT"}}]}
            if "/youtube/v3/playlists?" in url and "mine=true" in url:
                return {"items": [{"id": "PLpriv99", "snippet": {"title": "Late Night Private"},
                                   "contentDetails": {"itemCount": 2}, "status": {"privacyStatus": "private"}}]}
            if "/youtube/v3/playlists?" in url and "id=PLpriv99" in url:
                return {"items": [{"snippet": {"title": "Late Night Private"}}]}
            if "/youtube/v3/playlistItems" in url:
                return {"items": [
                    {"snippet": {"title": "Test Artist - Opening (Official Music Video)", "videoOwnerChannelTitle": "Test ArtistVEVO"}},
                    {"snippet": {"title": "Something Else", "videoOwnerChannelTitle": "Other Artist - Topic"}},
                    {"snippet": {"title": "Deleted video", "videoOwnerChannelTitle": ""}},
                ]}
            return {}

        with unittest.mock.patch.object(server, "_http_json", side_effect=fake_http):
            cb = self.c.get(f"/api/user/linked/youtube/callback?code=gcode&state={state}")
            self.assertIn("linked=youtube:connected", cb.headers["Location"])
            pls = self.c.get("/api/user/linked/youtube/playlists", headers=self.h).get_json()["playlists"]
            self.assertEqual(len(pls), 2)
            self.assertTrue(pls[1]["private"])
            prev = self.c.get("/api/user/linked/youtube/playlists/PLpriv99", headers=self.h).get_json()
            self.assertEqual((prev["total"], prev["found"]), (2, 2))

    def test_ytmusic_cookie_parser_playlists_and_live_history(self):
        # Cookie parser supports raw Cookie header, cURL, Request Headers, and Netscape cookies.txt
        _, s1 = server._parse_ytm_cookie("Cookie: SID=abc; SAPISID=xyz123; HSID=def")
        self.assertEqual(s1, "xyz123")
        _, s2 = server._parse_ytm_cookie("curl 'https://music.youtube.com/browse' -H 'cookie: __Secure-3PAPISID=sec999; SID=1'")
        self.assertEqual(s2, "sec999")
        _, s3 = server._parse_ytm_cookie(".youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tnet777\n")
        self.assertEqual(s3, "net777")
        with self.assertRaises(ValueError):
            server._parse_ytm_cookie("SID=only_no_sapisid")

        def fake_ytm(url, data=None, headers=None, timeout=10):
            self.assertIn("SAPISIDHASH ", headers.get("Authorization", ""))
            if "account/account_menu" in url:
                return {"actions": [{"openPopupAction": {"popup": {"multiPageMenuRenderer": {
                    "header": {"activeAccountHeaderRenderer": {"accountName": {"runs": [{"text": "Alex YTM"}]}}}
                }}}}]}
            bid = (data or {}).get("browseId", "")
            if bid == "FEmusic_liked_playlists":
                return {"contents": {"grid": {"items": [{"musicTwoRowItemRenderer": {
                    "title": {"runs": [{"text": "Private YTM Gems"}]},
                    "subtitle": {"runs": [{"text": "Private · 2 songs"}]},
                    "navigationEndpoint": {"browseEndpoint": {"browseId": "VLPLytm123"}},
                }}]}}}
            if bid == "VLPLytm123":
                return {"header": {"musicDetailHeaderRenderer": {"title": {"runs": [{"text": "Private YTM Gems"}]}}},
                        "contents": {"list": [{"musicResponsiveListItemRenderer": {
                            "flexColumns": [
                                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Opening"}]}}},
                                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Test Artist"}, {"text": " • "}, {"text": "First Album"}]}}},
                            ],
                        }}]}}
            if bid == "FEmusic_history":
                return {"contents": {"shelves": [{"musicShelfRenderer": {
                    "title": {"runs": [{"text": "Yesterday"}]},
                    "contents": [{"musicResponsiveListItemRenderer": {
                        "flexColumns": [
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Second Song"}]}}},
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Test Artist"}]}}},
                        ],
                    }}],
                }}]}}
            return {}

        with unittest.mock.patch.object(server, "_http_json", side_effect=fake_ytm):
            r = self.c.post("/api/user/linked/ytmusic", json={"cookie": "SAPISID=xyz123; SID=abc"}, headers=self.h)
            self.assertEqual(r.status_code, 200, r.get_json())
            self.assertEqual(r.get_json()["ytmusic"]["user"], "Alex YTM")
            pls = self.c.get("/api/user/linked/ytmusic/playlists", headers=self.h).get_json()["playlists"]
            self.assertTrue(any(p["id"] == "PLytm123" and p["private"] for p in pls))
            prev = self.c.get("/api/user/linked/ytmusic/playlists/PLytm123", headers=self.h).get_json()
            self.assertEqual((prev["total"], prev["found"]), (1, 1))
            hist = self.c.post("/api/user/linked/ytmusic/history?commit=1", headers=self.h).get_json()
            self.assertEqual((hist["source"], hist["plays"], hist["added"]), ("ytmusic", 1, True))

    def test_ytmusic_google_takeout_history_import(self):
        takeout = [
            {"header": "YouTube Music", "title": "Watched Opening", "titleUrl": "https://music.youtube.com/watch?v=1",
             "subtitles": [{"name": "Test Artist - Topic"}], "time": "2025-11-05T14:30:00.000Z"},
            {"header": "YouTube", "title": "Watched Something Else (Official Audio)", "titleUrl": "https://www.youtube.com/watch?v=2",
             "subtitles": [{"name": "Other Artist - Topic"}], "time": "2025-11-05T15:00:00.000Z"},
            {"header": "YouTube", "title": "Watched Random Cat Vlog", "titleUrl": "https://www.youtube.com/watch?v=3",
             "subtitles": [{"name": "VlogChannel"}], "time": "2025-11-05T16:00:00.000Z"},
        ]
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("Takeout/YouTube and YouTube Music/history/watch-history.json", json.dumps(takeout))
        buf.seek(0)
        r = self.c.post("/api/stats/import?commit=1", data={"file": (buf, "takeout.zip")},
                        content_type="multipart/form-data", headers=self.h)
        self.assertEqual(r.status_code, 200, r.get_json())
        d = r.get_json()
        self.assertEqual((d["source"], d["name"], d["plays"], d["added"]), ("ytmusic", "YouTube Music", 2, True))
        # Remove imported plays cleanly
        rm = self.c.delete("/api/stats/import?source=ytmusic", headers=self.h).get_json()
        self.assertEqual(rm["removed"], 2)

    def test_lastfm_and_listenbrainz_live_pull(self):
        self.settings(lastfm_api_key="lfkey", lastfm_api_secret="lfsec")
        with server.users_lock:
            server.users_data["linker"]["scrobbling"] = {
                "lastfm_session": "lf_sess", "lastfm_user": "alex_lf",
                "listenbrainz_token": "12345678-1234-1234-1234-123456789012", "listenbrainz_user": "alex_lb",
            }
            server.save_users("linker")

        def fake_http(url, data=None, headers=None, timeout=10):
            if "audioscrobbler.com" in url:
                return {"recenttracks": {"@attr": {"totalPages": "1"}, "track": [
                    {"name": "Opening", "artist": {"#text": "Test Artist"}, "album": {"#text": "First Album"}, "date": {"uts": "1740000000"}},
                    {"name": "Now Playing", "artist": {"#text": "Test Artist"}, "@attr": {"nowplaying": "true"}},
                ]}}
            if "/user/alex_lb/listens" in url:
                return {"payload": {"listens": [
                    {"listened_at": 1740050000, "track_metadata": {"artist_name": "Other Artist", "track_name": "Something Else", "release_name": "Other Album"}},
                ]}}
            if "/user/alex_lb/playlists" in url:
                return {"playlists": [{"playlist": {"identifier": "https://listenbrainz.org/playlist/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                                                    "title": "LB Faves", "extension": {"https://musicbrainz.org/doc/jspf#playlist": {"public": False}}}}]}
            if "/playlist/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" in url:
                return {"playlist": {"title": "LB Faves", "track": [{"title": "Opening", "creator": "Test Artist", "album": "First Album"}]}}
            return {}

        with unittest.mock.patch.object(server, "_http_json", side_effect=fake_http):
            lf = self.c.post("/api/user/linked/lastfm/history?commit=1", headers=self.h).get_json()
            self.assertEqual((lf["source"], lf["plays"], lf["added"]), ("lastfm", 1, True))
            lb = self.c.post("/api/user/linked/listenbrainz/history?commit=1", headers=self.h).get_json()
            self.assertEqual((lb["source"], lb["plays"], lb["added"]), ("listenbrainz", 1, True))
            pls = self.c.get("/api/user/linked/listenbrainz/playlists", headers=self.h).get_json()["playlists"]
            self.assertEqual(len(pls), 1)
            self.assertTrue(pls[0]["private"])
            prev = self.c.get("/api/user/linked/listenbrainz/playlists/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", headers=self.h).get_json()
            self.assertEqual((prev["total"], prev["found"]), (1, 1))

    def test_privacy_and_terms_pages(self):
        self.settings(site_title="My Axdio", contact_email="ops@example.com", require_login=True, maintenance_mode=True)
        try:
            anon = server.app.test_client()
            rp = anon.get("/privacy")
            self.assertEqual((rp.status_code, rp.mimetype), (200, "text/html"))
            html_p = rp.get_data(as_text=True)
            self.assertIn("Privacy Policy", html_p)
            self.assertIn("My Axdio", html_p)
            self.assertIn("ops@example.com", html_p)
            self.assertIn("Google API Services User Data Policy", html_p)
            self.assertIn("youtube.readonly", html_p)

            rt = anon.get("/terms")
            self.assertEqual((rt.status_code, rt.mimetype), (200, "text/html"))
            html_t = rt.get_data(as_text=True)
            self.assertIn("Terms of Service", html_t)
            self.assertIn("My Axdio", html_t)
            self.assertIn("ops@example.com", html_t)

            ra = anon.get("/about")
            self.assertEqual((ra.status_code, ra.mimetype), (200, "text/html"))
            html_a = ra.get_data(as_text=True)
            self.assertIn("My Axdio", html_a)
            self.assertIn("youtube.readonly", html_a)
            self.assertIn("/privacy", html_a)
            self.assertIn("/terms", html_a)

            self.assertEqual(anon.get("/privacy-policy").headers["Location"], "/privacy")
            self.assertEqual(anon.get("/terms-of-service").headers["Location"], "/terms")
            self.assertEqual(anon.get("/tos").headers["Location"], "/terms")
        finally:
            self.settings(site_title="Axdio", contact_email="", require_login=False, maintenance_mode=False)


class TestArtistSimilar(Base):
    """Artist radio asks which artists here are like one (/api/artist/similar)."""
    def test_names_from_elsewhere_become_artists_here(self):
        asked = []
        def names(name):
            asked.append(name)
            return ["Nobody Here", "OTHER artist", "Test Artist", "other artist"], "listenbrainz"
        with unittest.mock.patch.object(server, "similar_artist_names", names):
            d = self.c.get("/api/artist/similar?name=Test Artist").get_json()
            self.assertEqual(d, {"artists": ["other artist"], "from": "listenbrainz"})   # only artists here, not itself, once
            # An artist that isn't here is never looked up (its name doesn't leave the server).
            self.assertEqual(self.c.get("/api/artist/similar?name=Someone Else").get_json()["artists"], [])
            self.assertEqual(self.c.get("/api/artist/similar").get_json()["artists"], [])
        self.assertEqual(asked, ["Test Artist"])

    def test_deezer_related_artists(self):
        def fake(url, **kw):
            if "search/artist" in url:
                return {"data": [{"id": 1, "name": "Julius Aston", "nb_fan": 115}, {"id": 2, "name": "Julius Aston", "nb_fan": 900},
                                 {"id": 3, "name": "Julius Astonish", "nb_fan": 9999}]}
            self.assertIn("/artist/2/related", url)        # the best-known artist with that very name
            return {"data": [{"name": "Novo Talos"}, {"name": "Ever So Blue"}]}
        with unittest.mock.patch.object(server, "http_json", fake):
            self.assertEqual([n for n, _ in server._deezer_related("Julius Aston")], ["Novo Talos", "Ever So Blue"])
        with unittest.mock.patch.object(server, "http_json", lambda url, **kw: {"data": []}):
            self.assertEqual(server._deezer_related("Nobody"), [])
        with unittest.mock.patch.object(server, "http_json", lambda url, **kw: None):
            self.assertIsNone(server._deezer_related("Nobody"))

    def test_an_empty_answer_is_asked_again(self):
        calls = []
        def online(n): calls.append(n); return []
        with unittest.mock.patch.object(server, "_similar_online", online), \
             unittest.mock.patch.object(server, "_similar_local", lambda n: []):
            server._similar_store().pop("quiet one", None)
            server.similar_artist_names("Quiet One")
            server._similar_store()["quiet one"]["t"] -= server.SIMILAR_FAIL_TTL + 1    # an hour on, not a week
            server.similar_artist_names("Quiet One")
        self.assertEqual(len(calls), 2)

    def test_play_together_is_not_alike(self):
        # Without ListenBrainz, the server's relations are what its listeners play together: not sent for a radio.
        with unittest.mock.patch.object(server, "similar_artist_names", lambda n: (["other artist"], "library")):
            self.assertEqual(self.c.get("/api/artist/similar?name=Test Artist").get_json()["artists"], [])


class TestSimilarQueue(Base):
    """High-similarity Song Radio, album continuation, search continuation, and external mixing (/api/similar/queue)."""

    def _mock_library(self, rows):
        """Patch library_cache_data + share_index with synthetic (rel, title, artist, album, genre, year[, extra]) rows."""
        lib = {}
        artists = {}
        tracks = {}
        for row in rows:
            rel, title, artist, album, genre, year = row[:6]
            extra = row[6] if len(row) > 6 else {}
            e = {
                "rel_path": rel, "title": title, "artist": artist, "display_artist": artist,
                "album_artist": artist, "album": album, "genre": genre, "date": str(year),
                "duration": 210.0, **extra,
            }
            lib[rel] = e
            ak = artist.lower()
            artists.setdefault(ak, {"name": artist, "tracks": [], "albums": []})["tracks"].append(e)
            tracks[rel] = {"t": e, "album": album, "artist": ak}
        idx = {"version": id(lib), "artists": artists, "track": tracks, "albums": {}}
        self.addCleanup(server.rebuild_in_memory_tree)
        self.addCleanup(lambda: server._similar_keys_cache.update(of=None, map={}))
        p1 = unittest.mock.patch.object(server, "library_cache_data", lib)
        p2 = unittest.mock.patch.object(server, "share_index", lambda: idx)
        p3 = unittest.mock.patch.object(server, "library_entry", lambda r: lib.get(r))
        for p in (p1, p2, p3):
            p.start(); self.addCleanup(p.stop)
        return lib

    def test_title_deduplication_helpers(self):
        self.assertTrue(server._radio_titles_similar("Bohemian Rhapsody", "Bohemian Rhapsody (Remastered 2011)"))
        self.assertTrue(server._radio_titles_similar("Bohemian Rhapsody", "Bohemian Rhapsody - Live at Wembley"))
        self.assertTrue(server._radio_titles_similar("Creep", "Creep (Acoustic)"))
        self.assertTrue(server._radio_titles_similar("Numb", "Numb / Encore"))
        self.assertTrue(server._radio_titles_similar("Stay", "Stay (with Justin Bieber)"))
        self.assertTrue(server._radio_titles_similar("Hotel California", "Hotel California Live"))
        # Leading parentheticals that are part of the actual song title stay intact.
        self.assertEqual(server._radio_base_title("(Don't Fear) The Reaper (Remastered)"), "dont fear the reaper")
        # Distinct songs must NOT be falsely blocked.
        self.assertFalse(server._radio_titles_similar("Love", "Whole Lotta Love"))
        self.assertFalse(server._radio_titles_similar("Everlong", "Best of You"))
        self.assertFalse(server._radio_titles_similar("Smells Like Teen Spirit", "Come As You Are"))
        # Spam / karaoke / slowed versions are caught.
        self.assertTrue(server._radio_is_spam_title("Everlong (Karaoke Version)"))
        self.assertTrue(server._radio_is_spam_title("Numb (Slowed + Reverb)"))
        self.assertFalse(server._radio_is_spam_title("Everlong"))

    def test_strict_macro_genre_guardrail_blocks_rock_to_rap(self):
        # Rock vs Rap / Hip-Hop / Emo Rap / Classical / Pop+Rap must hard-reject.
        rock = server._radio_genre_keys("Alternative Rock")
        grunge = server._radio_genre_keys("Grunge")
        hard_rock = server._radio_genre_keys("Hard Rock")
        rap = server._radio_genre_keys("Hip-Hop; Rap")
        trap = server._radio_genre_keys("Trap")
        emo_rap = server._radio_genre_keys("Emo Rap")
        pop_rock = server._radio_genre_keys("Pop; Rock")
        pop_rap = server._radio_genre_keys("Pop; Rap")
        classical = server._radio_genre_keys("Classical")

        sc_grunge, ok_grunge = server._radio_genre_score(rock, grunge)
        self.assertTrue(ok_grunge and sc_grunge >= 0.75)
        sc_hr, ok_hr = server._radio_genre_score(rock, hard_rock)
        self.assertTrue(ok_hr and sc_hr >= 0.50)

        for bad in (rap, trap, emo_rap, pop_rap, classical):
            _, ok = server._radio_genre_score(rock, bad)
            self.assertFalse(ok, f"Rock should NOT be compatible with {bad}")
        # "Pop; Rock" vs "Pop; Rap" must STILL reject (Pop cannot bridge Rock to Rap!)
        _, ok_bridge = server._radio_genre_score(pop_rock, pop_rap)
        self.assertFalse(ok_bridge)

        # Verify through the full /api/similar/queue endpoint too.
        self._mock_library([
            ("Rock/FF/01.flac", "Everlong", "Foo Fighters", "TCATS", "Alternative Rock", 1997),
            ("Rock/FF/02.flac", "My Hero", "Foo Fighters", "TCATS", "Alternative Rock", 1997),
            ("Rock/Nirvana/01.flac", "In Bloom", "Nirvana", "Nevermind", "Grunge", 1991),
            ("Rock/Nirvana/02.flac", "Lithium", "Nirvana", "Nevermind", "Grunge", 1991),
            ("Rock/SG/01.flac", "Black Hole Sun", "Soundgarden", "Superunknown", "Hard Rock", 1994),
            ("Rock/PJ/01.flac", "Alive", "Pearl Jam", "Ten", "Alternative Rock", 1991),
            ("Rap/Kendrick/01.flac", "HUMBLE.", "Kendrick Lamar", "DAMN.", "Hip-Hop", 2017),
            ("Rap/Drake/01.flac", "God's Plan", "Drake", "Scorpion", "Pop; Rap", 2018),
            ("Rap/Juice/01.flac", "Lucid Dreams", "Juice WRLD", "GBGR", "Emo Rap", 2018),
            ("Classical/Bach/01.flac", "Cello Suite No. 1", "J.S. Bach", "Suites", "Classical", 1995),
        ])
        with unittest.mock.patch.object(server, "similar_artist_names", lambda n: (["Nirvana", "Soundgarden", "Pearl Jam"], "listenbrainz")), \
             unittest.mock.patch.object(server, "usable_sources", lambda: []):
            r = self.c.post("/api/similar/queue", json={
                "seed": {"rel": "Rock/FF/01.flac"}, "mode": "song", "count": 15, "include_external": False,
            })
            self.assertEqual(r.status_code, 200)
            d = r.get_json()
            rels = [x["rel"] for x in d["tracks"]]
            self.assertTrue(rels)
            self.assertTrue(all(rel.startswith("Rock/") for rel in rels), rels)
            self.assertFalse(any(rel.startswith(("Rap/", "Classical/")) for rel in rels), rels)

    def test_mixes_library_and_external_music_when_downloader_active(self):
        self._mock_library([
            ("Rock/FF/01.flac", "Everlong", "Foo Fighters", "TCATS", "Alternative Rock", 1997),
            ("Rock/FF/02.flac", "Monkey Wrench", "Foo Fighters", "TCATS", "Alternative Rock", 1997),
            ("Rock/Nirvana/01.flac", "Drain You", "Nirvana", "Nevermind", "Grunge", 1991),
            ("Rock/Nirvana/02.flac", "Lounge Act", "Nirvana", "Nevermind", "Grunge", 1991),
            ("Rock/SG/01.flac", "Spoonman", "Soundgarden", "Superunknown", "Hard Rock", 1994),
            ("Rap/Drake/01.flac", "Started From the Bottom", "Drake", "NWTS", "Rap", 2013),
        ])
        # Register a fake downloader source with both radio and search, including a drifted Rap track in radio!
        def fake_search(q):
            ql = q.lower()
            if "everlong" in ql:
                return {"songs": [
                    {"id": "wrong111111", "title": "Everlong", "artists": ["Random Rapper"]},
                    {"id": "seed1111111", "title": "Everlong", "artists": ["Foo Fighters"]},
                ]}
            if "queens of the stone age" in ql:
                return {"songs": [
                    {"id": "qotsa111111", "title": "No One Knows", "artists": ["Queens of the Stone Age"]},
                    {"id": "qotsa222222", "title": "Go With the Flow", "artists": ["Queens of the Stone Age"]},
                    {"id": "qotsa333333", "title": "Everlong (Karaoke Version)", "artists": ["Queens of the Stone Age"]},
                ]}
            if "audioslave" in ql:
                return {"songs": [
                    {"id": "aslv1111111", "title": "Like a Stone", "artists": ["Audioslave"]},
                    {"id": "aslv2222222", "title": "Show Me How to Live", "artists": ["Audioslave"]},
                ]}
            if "stone temple pilots" in ql:
                return {"songs": [
                    {"id": "stp11111111", "title": "Plush", "artists": ["Stone Temple Pilots"]},
                ]}
            return {"songs": []}

        radio_seeds = []
        def fake_radio(vid):
            radio_seeds.append(vid)
            return {"songs": [
                {"id": "ext11111111", "title": "Interstate Love Song", "artists": ["Stone Temple Pilots"]},
                {"id": "ext22222222", "title": "Everlong (Remastered)", "artists": ["Foo Fighters"]},
                {"id": "ext33333333", "title": "Started From the Bottom", "artists": ["Drake"]},   # Rap drift (in lib + wrong genre)
                {"id": "ext44444444", "title": "Hotline Bling", "artists": ["Drake"]},              # Rap drift (artist known Rap in lib!)
            ]}

        api = server.PluginAPI("simdl", {"name": "Sim Downloader"})
        api.source("simytm", "YouTube Music", search=fake_search, stream=lambda i: b"", radio=fake_radio)
        self.addCleanup(server._plugin_unregister, "simdl")
        self.settings(library_source_simytm=True)

        with unittest.mock.patch.object(
            server, "similar_artist_names",
            lambda n: (["Nirvana", "Soundgarden", "Queens of the Stone Age", "Audioslave", "Stone Temple Pilots"], "listenbrainz"),
        ), unittest.mock.patch.object(server, "usable_sources", lambda: [server.LIBRARY_SOURCES["simytm"]]):
            d = self.c.post("/api/similar/queue", json={
                "seed": {"rel": "Rock/FF/01.flac"}, "mode": "song", "count": 10, "include_external": True,
            }).get_json()

        # Verified seed matching picked the real Foo Fighters track, NOT "Random Rapper"!
        self.assertEqual(radio_seeds, ["seed1111111"])
        tracks = d["tracks"]
        kinds = [x["kind"] for x in tracks]
        self.assertIn("library", kinds)
        self.assertIn("external", kinds)
        # External music appears immediately near the top (interleaved, not buried 20 tracks down!)
        self.assertIn("external", kinds[:3], kinds)
        # Zero drifted Rap songs, zero same-title remasters, zero karaoke spam!
        ext_titles = [x["item"]["title"] for x in tracks if x["kind"] == "external"]
        ext_artists = [x["item"]["artists"][0] for x in tracks if x["kind"] == "external"]
        self.assertNotIn("Drake", ext_artists)
        self.assertFalse(any("everlong" in t.lower() for t in ext_titles), ext_titles)
        self.assertFalse(any("karaoke" in t.lower() for t in ext_titles), ext_titles)
        # Truly branched out to external artists not in the library!
        self.assertTrue(set(ext_artists) & {"Queens of the Stone Age", "Audioslave", "Stone Temple Pilots"}, ext_artists)

    def test_search_song_does_not_queue_same_or_similar_title(self):
        self._mock_library([
            ("Queen/ANATO/01.flac", "Bohemian Rhapsody", "Queen", "A Night at the Opera", "Classic Rock", 1975),
            ("Queen/Rem/01.flac", "Bohemian Rhapsody (Remastered 2011)", "Queen", "Greatest Hits", "Classic Rock", 1975),
            ("Queen/Live/01.flac", "Bohemian Rhapsody - Live at Wembley", "Queen", "Live", "Classic Rock", 1986),
            ("Covers/C/01.flac", "Bohemian Rhapsody", "Cover Band", "Covers", "Classic Rock", 2010),
            ("Queen/ANATO/02.flac", "Love of My Life", "Queen", "A Night at the Opera", "Classic Rock", 1975),
            ("Queen/SH/01.flac", "Killer Queen", "Queen", "Sheer Heart Attack", "Classic Rock", 1974),
            ("Bowie/ZS/01.flac", "Starman", "David Bowie", "Ziggy Stardust", "Classic Rock", 1972),
            ("Zeppelin/IV/01.flac", "Black Dog", "Led Zeppelin", "IV", "Hard Rock", 1971),
        ])
        with unittest.mock.patch.object(server, "similar_artist_names", lambda n: (["David Bowie", "Led Zeppelin"], "listenbrainz")), \
             unittest.mock.patch.object(server, "usable_sources", lambda: []):
            d = self.c.post("/api/similar/queue", json={
                "seed": {"rel": "Queen/ANATO/01.flac"}, "mode": "search", "count": 10, "include_external": False,
            }).get_json()
        rels = [x["rel"] for x in d["tracks"]]
        self.assertTrue(rels)
        for bad in ("Queen/ANATO/01.flac", "Queen/Rem/01.flac", "Queen/Live/01.flac", "Covers/C/01.flac"):
            self.assertNotIn(bad, rels)
        self.assertTrue({"Bowie/ZS/01.flac", "Zeppelin/IV/01.flac"} <= set(rels), rels)

    def test_album_continuation_and_infinite_topup(self):
        self._mock_library([
            # Finished album (note: final track has NO genre tag, like an outro/interlude!)
            ("Rock/Alb/01.flac", "Track One", "Rock Seed", "Great Rock Album", "Indie Rock", 2005),
            ("Rock/Alb/02.flac", "Track Two", "Rock Seed", "Great Rock Album", "Indie Rock", 2005),
            ("Rock/Alb/03.flac", "Outro", "Rock Seed", "Great Rock Album", "", 2005),
            # Other strictly similar Rock tracks across multiple artists
            ("Rock/Sim1/01.flac", "Reptilia", "The Strokes", "Room on Fire", "Indie Rock", 2003),
            ("Rock/Sim1/02.flac", "12:51", "The Strokes", "Room on Fire", "Indie Rock", 2003),
            ("Rock/Sim2/01.flac", "Obstacle 1", "Interpol", "Turn On the Bright Lights", "Post-Punk", 2002),
            ("Rock/Sim2/02.flac", "PDA", "Interpol", "Turn On the Bright Lights", "Post-Punk", 2002),
            ("Rock/Sim3/01.flac", "Fluorescent Adolescent", "Arctic Monkeys", "FWN", "Indie Rock", 2007),
            ("Rock/Sim3/02.flac", "505", "Arctic Monkeys", "FWN", "Indie Rock", 2007),
            # Unrelated Rap track that must NEVER appear even on infinite top-up
            ("Rap/Bad/01.flac", "Trap Anthem", "Trap Artist", "Trap Tape", "Trap", 2020),
        ])
        album_rels = ["Rock/Alb/01.flac", "Rock/Alb/02.flac", "Rock/Alb/03.flac"]
        with unittest.mock.patch.object(server, "similar_artist_names", lambda n: (["The Strokes", "Interpol", "Arctic Monkeys"], "listenbrainz")), \
             unittest.mock.patch.object(server, "usable_sources", lambda: []):
            seen = list(album_rels)
            seen_titles = ["Track One", "Track Two", "Outro"]
            # Simulate 4 infinite top-up rounds!
            for offset in range(4):
                d = self.c.post("/api/similar/queue", json={
                    "seed": {"rel": "Rock/Alb/03.flac"}, "mode": "album",
                    "album_rels": album_rels, "exclude": seen, "exclude_titles": seen_titles,
                    "count": 4, "include_external": False, "offset": offset,
                }).get_json()
                self.assertEqual(d["label"], "Similar to Great Rock Album")
                rels = [x["rel"] for x in d["tracks"]]
                self.assertTrue(rels, f"Infinite batch {offset} should never run dry")
                self.assertNotIn("Rap/Bad/01.flac", rels)
                for ar in album_rels:
                    self.assertNotIn(ar, rels)
                seen.extend(rels)
                seen_titles.extend(server.library_cache_data[r]["title"] for r in rels if r in server.library_cache_data)

    def test_search_only_external_source_still_branches_out(self):
        """Even when an active source has search() without radio(), Strategy B discovers external similar artists."""
        self._mock_library([
            ("Rock/Radiohead/01.flac", "Paranoid Android", "Radiohead", "OK Computer", "Alternative Rock", 1997),
            ("Rock/Radiohead/02.flac", "Karma Police", "Radiohead", "OK Computer", "Alternative Rock", 1997),
            ("Rock/Blur/01.flac", "Song 2", "Blur", "Blur", "Britpop", 1997),
        ])
        api = server.PluginAPI("searchonly", {"name": "Search Only Source"})
        api.source(
            "soext", "Search Only",
            search=lambda q: {"songs": [
                {"id": "muse0000001", "title": "Plug In Baby", "artists": ["Muse"]},
                {"id": "muse0000002", "title": "Hysteria", "artists": ["Muse"]},
            ]} if "muse" in q.lower() else {"songs": []},
            stream=lambda i: b"",
        )
        self.addCleanup(server._plugin_unregister, "searchonly")
        self.settings(library_source_soext=True)
        with unittest.mock.patch.object(server, "similar_artist_names", lambda n: (["Muse", "Blur"], "listenbrainz")), \
             unittest.mock.patch.object(server, "usable_sources", lambda: [server.LIBRARY_SOURCES["soext"]]):
            d = self.c.post("/api/similar/queue", json={
                "seed": {"rel": "Rock/Radiohead/01.flac"}, "mode": "song", "count": 6, "include_external": True,
            }).get_json()
        kinds = [x["kind"] for x in d["tracks"]]
        self.assertIn("library", kinds)
        self.assertIn("external", kinds)
        ext_artists = [x["item"]["artists"][0] for x in d["tracks"] if x["kind"] == "external"]
        self.assertIn("Muse", ext_artists)


class TestFriendListeningResolve(Social):
    """Friends' listening activity and profiles show and resolve songs and artists even when they aren't in the
    viewer's own library (external source songs, per-listener owned tracks, and artist discovery)."""

    def _add_source(self, songs_by_q=None, artists_by_q=None):
        songs_by_q = songs_by_q or {}
        artists_by_q = artists_by_q or {}
        def search(q):
            ql = q.lower()
            songs = next((v for k, v in songs_by_q.items() if k in ql), [])
            artists = next((v for k, v in artists_by_q.items() if k in ql), [])
            return {"songs": songs, "artists": artists}
        api = server.PluginAPI("frsrcplug", {"name": "Friend Source"})
        api.source("frsrc", "FriendSrc", search=search, stream=lambda i: b"", get=lambda it: {"ok": True})
        self.addCleanup(server._plugin_unregister, "frsrcplug")
        self.settings(library_source_frsrc=True)
        return server.LIBRARY_SOURCES["frsrc"]

    def test_external_song_visible_in_activity_profile_and_resolvable(self):
        src = self._add_source(
            songs_by_q={"starlight": [{"id": "extsong01", "title": "Starlight", "artists": ["Muse"], "artist_id": "museart01", "album": "Black Holes", "cover": "https://img.example/star.jpg"}]},
            artists_by_q={"muse": [{"id": "museart01", "name": "Muse", "cover": "https://img.example/muse.jpg"}]},
        )
        ha, hb = self.friends("fext1", "fext2")
        item = server._source_item(src, "song", {"id": "extsong01", "title": "Starlight", "artists": ["Muse"], "artist_id": "museart01", "album": "Black Holes", "cover": "https://img.example/star.jpg"})
        # fext2 plays an external song and sends a Connect heartbeat with its track item
        r = self.c.post("/api/devices/heartbeat", headers=hb, json={
            "device_id": "dev_fext2", "device_name": "Web", "kind": "desktop",
            "state": {"playing": True, "rel_path": item["path"], "currentTime": 12, "duration": 240,
                      "track": {"title": "Starlight", "artist": "Muse", "album": "Black Holes", "item": item}},
        })
        self.assertEqual(r.status_code, 200)
        act = self.c.get("/api/social/activity", headers=ha).get_json()["friends"]
        now = next(f for f in act if f["username"] == "fext2")["now"]
        self.assertIsNotNone(now)
        self.assertEqual(now["rel"], item["path"])
        self.assertEqual(now["title"], "Starlight")
        self.assertEqual(now["artist"], "Muse")
        self.assertTrue(now["live"])
        self.assertEqual(now["item"]["src"], "frsrc")
        self.assertTrue(now.get("cover", "").startswith("/api/sources/frsrc/art?"))

        prof = self.c.get("/api/social/users/fext2", headers=ha).get_json()
        self.assertEqual(prof["now"]["rel"], item["path"])
        self.assertEqual(prof["now"]["item"]["id"], "extsong01")

        # Resolving song and artist works directly
        res_s = self.c.post("/api/social/resolve", headers=ha, json={
            "kind": "song", "rel": item["path"], "title": "Starlight", "artist": "Muse", "username": "fext2",
        }).get_json()
        self.assertEqual(res_s["kind"], "external")
        self.assertEqual(res_s["item"]["id"], "extsong01")

        res_a = self.c.post("/api/social/resolve", headers=ha, json={
            "kind": "artist", "artist": "Muse", "username": "fext2",
        }).get_json()
        self.assertEqual(res_a["kind"], "external")
        self.assertEqual(res_a["artist"]["key"], "@frsrc-artist:museart01")

    def test_per_listener_owned_tracks_lent_to_friend_and_guarded_from_strangers(self):
        self.settings(library_unowned_shared=False)
        self.addCleanup(lambda: server.cfg_save({"library_unowned_shared": True}))
        ha, hb = self.friends("fown1", "fown2")
        hx = self.user("fstranger")
        rel = self.rel("Opening")
        server.library_claim([rel], "fown2", "download")
        self.addCleanup(lambda: server.library_unclaim([rel]))
        # fown2 plays their own track (not visible in fown1's library)
        self.assertFalse(server.visible_to(rel, "fown1"))
        self.c.post("/api/user/record_play", json={"rel_path": rel}, headers=hb)
        server.note_presence("fown2", rel, True, 15.0)

        prof = self.c.get("/api/social/users/fown2", headers=ha).get_json()
        self.assertEqual(prof["now"]["rel"], rel)
        self.assertEqual(prof["now"]["item"]["src"], server.FRIEND_LENT)
        self.assertTrue(prof["now"]["item"]["lib"])
        self.assertIn(rel, prof.get("recent_items") or {})
        self.assertTrue(prof.get("top_artist_covers"))

        # Friend resolves song -> lent item playable immediately
        res_s = self.c.post("/api/social/resolve", headers=ha, json={"kind": "song", "rel": rel, "username": "fown2"})
        self.assertEqual(res_s.status_code, 200)
        d = res_s.get_json()
        self.assertEqual(d["kind"], "lent")
        self.assertEqual(d["item"]["path"], rel)

        # With no external source active, resolving friend's artist falls back to lent_artist with their tracks
        art_name = server.extract_primary_artist(server.library_entry(rel).get("artist"), server.library_entry(rel).get("album_artist"))
        with unittest.mock.patch.object(server, "usable_sources", lambda: []):
            res_a = self.c.post("/api/social/resolve", headers=ha, json={"kind": "artist", "artist": art_name, "username": "fown2"})
            self.assertEqual(res_a.status_code, 200)
            da = res_a.get_json()
            self.assertEqual(da["kind"], "lent_artist")
            self.assertIn(rel, [t["path"] for t in da["tracks"]])

        # Stranger cannot resolve fown2's private track or lent artist
        st_s = self.c.post("/api/social/resolve", headers=hx, json={"kind": "song", "rel": rel, "username": "fown2"})
        self.assertEqual(st_s.status_code, 403)
        with unittest.mock.patch.object(server, "usable_sources", lambda: []):
            st_a = self.c.post("/api/social/resolve", headers=hx, json={"kind": "artist", "artist": art_name, "username": "fown2"})
            self.assertEqual(st_a.status_code, 404)

        # When fown2 turns off share_activity, even their friend cannot resolve their private track
        self.c.post("/api/social/settings", json={"share_activity": False}, headers=hb)
        off_s = self.c.post("/api/social/resolve", headers=ha, json={"kind": "song", "rel": rel, "username": "fown2"})
        self.assertEqual(off_s.status_code, 403)

    def test_resolve_missing_song_via_external_search_verifies_artist(self):
        self._add_source(songs_by_q={
            "knights": [
                {"id": "wrongart1", "title": "Knights of Cydonia", "artists": ["Tribute Band"]},
                {"id": "realmuse1", "title": "Knights of Cydonia", "artists": ["Muse"], "album": "Black Holes"},
            ],
        })
        ha, _ = self.friends("fsrch1", "fsrch2")
        res = self.c.post("/api/social/resolve", headers=ha, json={
            "kind": "song", "rel": "nonexistent/file.flac", "title": "Knights of Cydonia", "artist": "Muse",
        })
        self.assertEqual(res.status_code, 200)
        d = res.get_json()
        self.assertEqual(d["kind"], "external")
        self.assertEqual(d["item"]["id"], "realmuse1")



