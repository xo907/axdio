"""What a restart of the server leaves as it was: listening parties with their planet, games and arena (see PARTIES OVER A
RESTART in server.py), each account's progress on the planet, and how the planet's files are sent. Uses test_server's
throwaway music folder and config."""
import collections, contextlib, gzip, json, os, secrets, shutil, signal, socket, sqlite3, subprocess, sys, tempfile, threading, time, unittest, unittest.mock, urllib.request
from pathlib import Path

from test_server import CONFIG, MUSIC, ROOT, Social, server

b64 = lambda n: secrets.token_urlsafe(n)[:n]
CLOCKS = ("now", "rev", "at", "pos")                          # what may differ in what an app is told after a restart
WORLD = ("n", "pn")


def still(v, *more):
    """Without the clocks and counters, for comparing what somebody sees before and after."""
    if isinstance(v, dict): return {k: still(x, *more) for k, x in v.items() if k not in more}
    return [still(x, *more) for x in v] if isinstance(v, (list, tuple)) else v


class _Keep(Social):
    def setUp(self):
        super().setUp()
        find = unittest.mock.patch.object(server, "_party_more"); find.start(); self.addCleanup(find.stop)
        self.settings(require_login=False, party_guests=True, party_planet=True, feature_party=True)
        server._rates.clear()
        self.shift, clock = 0.0, time.time
        moved = unittest.mock.patch.object(time, "time", lambda: clock() + self.shift); moved.start(); self.addCleanup(moved.stop)
        self.clear()
        self.addCleanup(self.clear)

    def clear(self):
        self.forget()
        with server._db_lock:
            server.db().execute("DELETE FROM party_state")
            server.db().execute("DELETE FROM kv WHERE key LIKE 'party_%'")
            server.db().execute("DELETE FROM events WHERE kind IN ('party_host', 'party_join')")
        server.active_devices.clear()
        server.party_load()                                    # this server's parties from here on
        server._keep["since"] = 0.0

    def forget(self):
        """What the end of the process does to its memory. Not in the middle of a save: the real one has no thread left by then."""
        with server._keep_lock, server._party_cv:
            for d in (server._parties, server._party_by_code, server._party_of, server._party_guests, server._party_guest_tokens): d.clear()
            server._keep.update(me=secrets.token_hex(8), own=False, saved={}, rev={}, places=0.0, alive=0.0, since=0.0)

    def restart(self, away=2, save=True):
        """The server stops (without `save` it's killed) and is there again `away` seconds later."""
        if save: server.party_save(full=True)
        self.forget()
        self.shift += away
        server._rates.clear()
        return server.party_load()

    def rows(self, pid=None):
        with server._db_lock: rows = server.db().execute("SELECT party, part, data FROM party_state").fetchall()
        return {part: data for p, part, data in rows if p == pid} if pid else rows

    def post(self, path, h, want=200, **d):
        server._rates.clear()
        r = self.c.post(path, json=d, headers=h)
        self.assertEqual(r.status_code, want, r.get_data(as_text=True))
        return r.get_json()

    def get(self, path, h, want=200):
        r = self.c.get(path, headers=h)
        self.assertEqual(r.status_code, want, r.get_data(as_text=True))
        return r.get_json()

    def party(self, *who, songs=("Opening", "Second Song", "Something Else"), **kw):
        """A party of the accounts `who`, the first is the host: (id, their headers)."""
        hs = [self.user(u) for u in who]
        v = self.post("/api/party", hs[0], queue=[self.rel(s) for s in songs], **kw)
        for h in hs[1:]: self.post("/api/party/join", h, code=v["code"])
        self.pid, self.code = v["id"], v["code"]
        return v["id"], hs

    def view(self, h, pid=None): return self.get(f"/api/party/{pid or self.pid}/wait?rev=-1", h)

    def land(self, h, d=(0, 1, 0), pid=None, **kw):
        me = {"d": list(d), "f": [0, 0, 1], "m": 0, "a": "idle", "s": -1, "z": False}
        for k in list(kw):
            if k in ("a", "s", "f", "b", "k", "g", "j"): me[k] = kw.pop(k)
        return self.post(f"/api/party/{pid or self.pid}/world", h, **dict({"since": -1, "events": [], "me": me, "pn": -1}, **kw))

    def game(self, h, t, op, want=200, **kw):
        v = self.post(f"/api/party/{self.pid}/game", h, want, t=t, op=op, **kw)
        return {**v["games"], **v["games_more"]}[t] if want == 200 else v["error"]

    def move(self, h, t, want=200, **kw):
        g = server._parties[self.pid]["games"][t]
        return self.game(h, t, "move", want, n=g["n"], k=g["moves"], **kw)

    def wrap(self, by): return {"e": b64(87), "iv": b64(16), "ct": b64(64), "sig": b64(86), "by": by}

    def guest(self, name="Sam"):
        g = server.app.test_client()
        r = g.post("/api/party/guest", json={"code": self.code, "name": name, "look": {k: 2 for k in server.LOOK_KEYS}}, headers={"X-Auth-Token": ""})
        self.assertEqual(r.status_code, 200, r.get_data(as_text=True))
        d = r.get_json()
        return {"X-Auth-Token": d["token"]}, d["party"]["me"]


class TestPartyKept(_Keep):
    def test_everything_comes_back(self):
        """A party in full swing, with an account of its own, a friend and a guest: after a restart each of them is told the
        very same, down to the votes, the board and the snowmen."""
        pid, (h, k, m) = self.party("keep_host", "keep_ann", "keep_bob")
        gh, gu = self.guest()
        say = lambda h, **d: self.post(f"/api/party/{pid}", h, **d)
        say(h, op="settings", name="New Year's", control=True, auto=False, visible=False)
        say(k, op="add", rels=[self.rel("Opening")])
        say(h, op="next")
        wraps = {u: self.wrap("keep_host") for u in ("keep_host", "keep_ann", gu)}
        say(h, op="keys", v=1, wraps=wraps)
        say(h, op="keys", v=2, wraps={u: self.wrap("keep_host") for u in ("keep_host", "keep_ann", "keep_bob")})
        say(gh, op="chat", v=1, iv=b64(16), ct=b64(60)); say(k, op="chat", v=2, iv=b64(16), ct=b64(60))
        mid = self.get(f"/api/party/{pid}/chat", h)["chat"][0]["id"]
        say(h, op="react", emoji="🔥", to=mid); say(gh, op="react", emoji="🎉"); say(m, op="chat", v=2, iv=b64(16), ct=b64(60), to=mid)
        say(k, op="skip", item=server._parties[pid]["state"]["item"])
        say(h, op="pause")
        # On the planet: somebody sits, somebody has built a snowman, the guest dances.
        self.land(h, (1, 2, 3)); self.land(k, (1, 2, 2), a="sit", s=4); self.land(gh, (-1, .5, 2), a="dance2", g=2)
        self.land(m, (0, 1, .4), pile={"d": [0, 1, .5], "f": [0, 0, 1], "r": .5})
        self.land(m, (0, 1, .4), pile={"d": [0, 1, .5], "f": [0, 0, 1], "r": .3, "on": 1})
        self.game(h, "chess", "join", side=0); self.game(k, "chess", "join", side=1)
        for u, mv in ((h, "e2e4"), (k, "c7c5"), (h, "g1f3"), (k, "d7d6")): self.move(u, "chess", m=mv)
        self.game(gh, "pool", "join"); self.move(gh, "pool", dx=1, dy=0, p=.9, sx=0, sy=0, x=-.7, y=0)
        self.game(m, "four", "join"); self.move(m, "four", c=3); self.move(m, "four", c=3)
        everyone = (h, k, m, gh)
        see = lambda: [(self.view(x), self.get(f"/api/party/{pid}/chat", x), self.land(x, (1, 2, 3) if x is h else (1, 2, 2) if x is k else (-1, .5, 2) if x is gh else (0, 1, .4),
                                                                                       **({"a": "sit", "s": 4} if x is k else {"a": "dance2", "g": 2} if x is gh else {}))) for x in everyone]
        see(); before = see()
        self.assertEqual(len(self.restart(5)), 1)
        after = see()
        for b, a in zip(before, after):
            self.assertEqual(json.dumps(still(b[0], *CLOCKS), sort_keys=True), json.dumps(still(a[0], *CLOCKS), sort_keys=True))
            self.assertEqual(json.dumps(b[1], sort_keys=True), json.dumps(a[1], sort_keys=True))
            self.assertEqual(json.dumps(still(b[2], *WORLD), sort_keys=True), json.dumps(still(a[2], *WORLD), sort_keys=True))
            self.assertGreater(a[0]["rev"], b[0]["rev"]); self.assertGreater(a[2]["n"], b[2]["n"]); self.assertNotEqual(a[2]["pn"], b[2]["pn"])
            self.assertAlmostEqual(a[0]["state"]["pos"], b[0]["state"]["pos"], 5)       # it was paused
        self.assertEqual([len(p["b"]) for p in after[0][2]["piles"]], [2])
        self.assertEqual(after[1][1]["wraps"].keys(), {"1", "2"})      # the keys of before too, for whoever had them
        self.assertEqual(after[2][1]["wraps"].keys(), {"2"})
        # And it all goes on: the vote is one of two needed, the reaction is on the message, chess knows its rules.
        self.assertEqual(self.view(m)["skip"], {"votes": 1, "need": 2, "mine": False, "on": True})
        self.assertEqual(say(h, op="react", emoji="🔥", to=mid)["rx"], {})
        self.assertFalse(next(e for e in self.view(h)["feed"] if e["id"] == mid).get("re"))  # one message, in the chat and in the feed
        self.move(h, "chess", 400, m="e4e6"); self.move(k, "chess", 409, m="a7a6"); self.move(h, "chess", m="f1b5")
        self.assertTrue(self.view(k)["games"]["chess"]["check"])
        self.move(gh, "pool", dx=0, dy=1, p=.4, sx=0, sy=0, **({"x": .1, "y": .1} if after[0][0]["games"]["pool"]["hand"] else {}))
        self.assertEqual((len(server._parties), server._party_of[gu], self.view(h)["code"]), (1, pid, self.code))

    def test_twice_and_again(self):
        """Restarts in a row, also with nobody there in between, change nothing."""
        pid, (h, k) = self.party("twice_a", "twice_b")
        self.post(f"/api/party/{pid}", h, op="pause")
        self.land(h, (3, 1, 0))
        first = still(self.view(h), *CLOCKS)
        for _ in range(3): self.assertEqual(len(self.restart(20)), 1)
        self.assertEqual(still(self.view(h), *CLOCKS), first)
        self.assertEqual(self.get("/api/party/look", h)["spot"], {"d": server._unit([3, 1, 0]), "f": [0, 0, 1], "s": -1, "on": True})

    def test_after_a_crash(self):
        """Killed, the server knows what it last wrote; its numbers are above those the pages have, so they listen to it."""
        pid, (h, k) = self.party("crash_a", "crash_b")
        self.land(h); self.land(k)
        server.party_save()
        v = self.post(f"/api/party/{pid}", h, op="react", emoji="🔥")
        w = self.land(h, (1, 1, 1))
        self.restart(3, save=False)
        after = self.view(h)
        self.assertGreater(after["rev"], v["rev"]); self.assertEqual(len(after["feed"]), len(v["feed"]) - 1)
        self.assertGreater(self.land(k)["n"], w["n"])
        self.assertEqual(set(self.land(k, since=w["n"])["people"]), {"crash_a"})     # nobody stays unseen

    def test_one_broken_row(self):
        """What can't be read stops neither the server nor the others."""
        pids = {}
        for u in "abcdef":
            pids[u], _ = self.party(f"row_{u}")
            self.post(f"/api/party/{pids[u]}", self.user(f"row_{u}"), op="pause")
        server.party_save(full=True)
        fix = lambda sql, *args: server.db().execute(sql, args)
        with server._db_lock:
            fix("UPDATE party_state SET data = '{oh no' WHERE party = ? AND part = 'main'", pids["a"])
            fix("UPDATE party_state SET data = '[1' WHERE party = ? AND part = 'queue'", pids["b"])
            fix("UPDATE party_state SET data = CAST(x'ff00fe' AS TEXT) WHERE party = ? AND part = 'live'", pids["c"])
            fix("""UPDATE party_state SET data = REPLACE(data, '"v":1', '"v":99') WHERE party = ? AND part = 'main'""", pids["d"])
            fix("UPDATE party_state SET data = '{\"ttt\":{\"u\":[1]},\"chess\":5,\"golf\":{}}' WHERE party = ? AND part = 'games'", pids["e"])
            fix("INSERT INTO party_state VALUES ('pty_nothing', 'main', 'null', 1), ('pty_odd', 'chat/x', '{}', 1), ('', '', '', 0)")
        with contextlib.redirect_stdout(None): self.restart(save=False)
        self.assertEqual(set(server._parties), {pids[u] for u in "bcef"})
        v = self.view(self.user("row_b"), pids["b"])
        self.assertEqual((v["queue"], v["state"]["rel"]), ([], self.rel("Opening")))
        self.assertEqual(self.view(self.user("row_f"), pids["f"])["queue_len"], 2)
        self.land(self.user("row_e"), pid=pids["e"])
        self.assertEqual(self.view(self.user("row_e"), pids["e"])["games"]["ttt"]["b"], "." * 9)
        server.party_save(full=True)
        self.assertEqual({r[0] for r in self.rows()}, {pids[u] for u in "bcef"})      # what's unreadable isn't kept for ever

    def test_an_old_database(self):
        """A database from before gets the tables when it's opened, and nothing else about it changes."""
        with tempfile.TemporaryDirectory() as tmp:
            old = sqlite3.connect(f"{tmp}/axdio.db")
            old.execute("CREATE TABLE users (username TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL)")
            old.execute("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)")
            old.execute("INSERT INTO users VALUES ('ana', '{}', 1)"); old.execute("INSERT INTO kv VALUES ('mine', '1')")
            old.commit(); old.close()
            with server._db_lock, unittest.mock.patch.multiple(server, _db_conn=None, DB_FILE=Path(tmp) / "axdio.db", CHAT_DIR=Path(tmp) / "chat", CHAT_DB_FILE=Path(tmp) / "chat" / "chat.db"):
                c = server.db()
                self.assertEqual(c.execute("SELECT * FROM users").fetchall(), [("ana", "{}", 1.0)])
                me = server._keep["me"]
                self.assertEqual((server.party_load(), server._keep["own"]), ([], True))
                self.assertGreater(server._keep["since"], time.time() - 5)            # the server before kept nothing
                server._keep["since"] = 0.0
                self.assertEqual(dict(c.execute("SELECT key, value FROM kv").fetchall()), {"mine": "1", "party_owner": me})
                c.close()

    def test_what_is_written(self):
        """Only the parts that changed, positions every few seconds at most, and never while anybody waits for the lock."""
        pid, (h, k) = self.party("batch_a", "batch_b")
        with server._party_cv: server._parties[pid]["keyv"] = 1
        self.land(h); self.land(k)
        server.party_save(full=True)
        wrote, real = [], server._keep_write
        def write(rows, gone, over, now):
            free = []
            t = threading.Thread(target=lambda: free.append(server._party_cv.acquire(timeout=2) and (server._party_cv.release() or True))); t.start(); t.join()
            self.assertEqual(free, [True])
            wrote.append(sorted(r[1] for r in rows))
            return real(rows, gone, over, now)
        with unittest.mock.patch.object(server, "_keep_write", write):
            server.party_save()
            self.assertEqual(wrote, [])                                               # nothing changed: nothing written
            for i in range(30):
                self.land(h, (1, i + 1, 0)); self.shift += .1; server.party_save()
            self.assertEqual(wrote, [])                                               # walking about, for three seconds
            self.shift += 2.1; server.party_save()
            self.assertEqual(wrote.pop(), ["world"])
            self.post(f"/api/party/{pid}", h, op="chat", v=1, iv=b64(16), ct=b64(60)); server.party_save()
            self.assertEqual(wrote.pop(), ["chat/0", "main"])                         # not the queue, not the planet
            self.post(f"/api/party/{pid}", h, op="add", rels=[self.rel("Opening")]); server.party_save()
            self.assertEqual(wrote.pop(), ["main", "queue"])
            self.game(h, "ttt", "join"); self.move(h, "ttt", i=0); server.party_save()
            self.assertEqual(wrote.pop(), ["games"])
            self.shift += 6; server.party_save()
            self.assertEqual(wrote, [[]])                                             # only that the server is still there
        for i in range(server.PARTY_BLOCK + 3):
            with server._party_cv: server._party_event(server._parties[pid], "chat", "batch_a", v=1, iv="A" * 16, ct=str(i))
        server.party_save(full=True)
        self.assertEqual({r for r in self.rows(pid) if r.startswith("chat/")}, {"chat/0", "chat/1"})
        for i in range(server.PARTY_CHAT_KEPT):
            with server._party_cv: server._party_event(server._parties[pid], "chat", "batch_a", v=1, iv="A" * 16, ct=f"new{i}")
        server.party_save(full=True)
        self.assertNotIn("chat/0", self.rows(pid))                                    # what the chat has forgotten isn't kept either
        self.restart()
        chat = self.get(f"/api/party/{pid}/chat", h)["chat"]
        self.assertEqual((len(chat), chat[0]["ct"], chat[-1]["ct"]), (server.PARTY_CHAT_KEPT, "new0", f"new{server.PARTY_CHAT_KEPT - 1}"))
        server.party_save(full=True); n = len(self.rows(pid))
        self.post(f"/api/party/{pid}", h, op="chat", v=1, iv=b64(16), ct=b64(60)); server.party_save(full=True)
        self.assertEqual(len(self.rows(pid)), n)

    def test_over_is_over(self):
        """A party that ended is out of the database, however it ended and also while it's being written."""
        pid, (h, k) = self.party("over_a", "over_b")
        server.party_save(full=True); self.assertTrue(self.rows(pid))
        self.post(f"/api/party/{pid}", h, op="end"); server.party_save()
        self.assertEqual((self.rows(), self.restart()), ([], []))
        self.get(f"/api/party/{pid}/wait", h, 410)
        pid, (h, k) = self.party("over_a", "over_b")
        real = server._keep_write
        def write(*args):
            with server._party_cv:
                if pid in server._parties: server._party_end(server._parties[pid])
            return real(*args)
        with unittest.mock.patch.object(server, "_keep_write", write), unittest.mock.patch.object(server._keep["woke"], "set") as woke: server.party_save(full=True)
        self.assertTrue(woke.called)                                                  # the writer looks again at once
        server.party_save()
        self.assertEqual(self.rows(), [])
        # An account that's deleted leaves its party, and takes its keys and progress along.
        pid, (h, k) = self.party("over_c", "over_d")
        self.post(f"/api/party/{pid}", h, op="keys", v=1, wraps={u: self.wrap("over_c") for u in ("over_c", "over_d")})
        self.post("/api/party/save", k, sections={"story": {"n": 0, "data": 1}})
        self.post("/api/user/delete_account", k, password="long-password-1")
        server.party_save(full=True)
        self.assertEqual(list(json.loads(self.rows(pid)["keys"])["1"]), ["over_c"]); self.assertNotIn("over_d", server._parties[pid]["members"])
        self.assertEqual(server.planet_saves("over_d"), {})
        self.post("/api/user/delete_account", h, password="long-password-1")
        server.party_save()
        self.assertEqual((self.rows(), server._parties), ([], {}))

    def test_accounts_that_are_gone(self):
        """Somebody who isn't there any more after a restart isn't in the party either; the next one is its host."""
        pid, (h, k) = self.party("gone_a", "gone_b")
        gh, gu = self.guest()
        server.party_save(full=True)
        with server.users_lock: rec = server.users_data.pop("gone_a")
        try:
            self.restart(save=False)
            v = self.view(k)
            self.assertEqual((v["host"], [m["username"] for m in v["members"]]), ("gone_b", ["gone_b", gu]))
            with server.users_lock: two = server.users_data.pop("gone_b")
            self.assertEqual(self.restart(), [])                                      # only a guest left: over
            self.assertEqual((server._party_guests, server._party_guest_tokens), ({}, {}))
        finally:
            with server.users_lock: server.users_data.update(gone_a=rec, gone_b=two)

    def test_only_one_server_writes(self):
        """A worker that has been replaced doesn't write over what its successor does."""
        pid, (h, _) = self.party("own_a", "own_b")
        server.party_save(full=True)
        with server._db_lock: server.db().execute("UPDATE kv SET value = 'the next one' WHERE key = 'party_owner'")
        was = self.rows()
        self.post(f"/api/party/{pid}", h, op="react", emoji="🔥"); server.party_save(full=True)
        self.assertEqual((self.rows(), server._keep["own"]), (was, False))

    def test_time_to_come_back(self):
        """After a start people have a while until they count as gone; then it's as always."""
        pid, (h, k) = self.party("grace_a", "grace_b")
        self.land(h); self.land(k)
        self.restart(30)
        self.shift += 60
        self.view(h); w = self.land(h)
        self.assertEqual((w["who"], w["people"]["grace_b"]["z"]), (["grace_a", "grace_b"], True))      # asleep, but there
        self.shift += 90
        self.assertEqual(len(self.view(h)["members"]), 2)
        self.land(h); self.shift += 40
        v = self.view(h)
        self.assertEqual(([m["username"] for m in v["members"]], v["planet"]), (["grace_a"], ["grace_a"]))
        # Nobody comes back at all: over after half a day, as well as when it's that old at the start.
        self.shift += server.PARTY_KEPT + 60
        server.party_sweep(time.time())
        self.assertEqual(server._parties, {})
        self.party("grace_a")
        self.assertEqual(self.restart(server.PARTY_KEPT + 900), [])
        server.party_save(); self.assertEqual(self.rows(), [])

    def test_where_somebody_stood(self):
        """Who leaves the planet for a moment finds themself where they were, on the same seat if it's free."""
        pid, (h, k) = self.party("spot_a", "spot_b")
        self.assertIsNone(self.get("/api/party/look", h)["spot"])
        self.land(h, (0, 0, 1), a="sit", s=3)
        self.land(h, leave=True)
        self.restart()
        self.assertEqual(self.get("/api/party/look", h)["spot"], {"d": [0, 0, 1], "f": [0, 0, 1], "s": 3, "on": False})
        self.land(k, (0, 0, 1), a="sit", s=3)
        self.assertEqual(self.get("/api/party/look", h)["spot"]["s"], -1)
        self.shift += server.PLANET_SPOT + 1
        self.assertIsNone(self.get("/api/party/look", h)["spot"])
        self.land(k, leave=True); self.post(f"/api/party/{pid}", k, op="leave")
        self.assertNotIn("spot_b", server._parties[pid]["spots"])

    def test_guests(self):
        """A guest's browser stays in this party and gets into no other; their token is nowhere to be read."""
        pid, (h,) = self.party("ghost")
        gh, gu = self.guest()
        server.party_save(full=True)
        with server._db_lock: server.db().execute("PRAGMA wal_checkpoint(TRUNCATE)")
        for f in CONFIG.glob("axdio.db*"): self.assertNotIn(gh["X-Auth-Token"].encode(), f.read_bytes(), f.name)
        self.restart()
        v = self.view(gh)
        self.assertEqual((v["me"], v["can_control"], len(v["items"])), (gu, False, 3))
        other, _ = self.party("ghost_two")
        self.get(f"/api/party/{other}/wait", gh, 410); self.get("/api/party", gh, 401)
        self.assertEqual(self.get("/api/party/look", gh)["look"], {k: 2 for k in server.LOOK_KEYS})
        self.post(f"/api/party/{pid}", h, op="end")
        self.get(f"/api/party/{pid}/wait", gh, 410)
        self.assertEqual((server._party_guests, server._party_guest_tokens), ({}, {}))

    def test_waiting_ends_with_the_server(self):
        """Told to stop, the server answers the long polls, so they don't hold it up."""
        pid, (h,) = self.party("waiter")
        rev, took = self.view(h)["rev"], []
        def wait():
            t = time.monotonic(); r = server.app.test_client().get(f"/api/party/{pid}/wait?rev={rev}", headers=h); took.append((r.status_code, time.monotonic() - t))
        t = threading.Thread(target=wait); t.start(); time.sleep(.3)
        try:
            server._closing.set()
            with server._party_cv: server._party_cv.notify_all()
            t.join(5)
        finally: server._closing.clear()
        self.assertEqual(took[0][0], 200); self.assertLess(took[0][1], 2)


class TestSongGoesOn(_Keep):
    """Where a party's song is after a restart: nobody hears a jump."""
    def start(self, pos, *who, songs=("Opening", "Second Song", "Something Else")):
        pid, hs = self.party(*who, songs=songs, pos=pos)
        self.v = self.view(hs[0])
        return pid, hs

    def ask(self, h, item=None, pos=None):
        q = f"&item={item}&pos={pos}" if item else ""
        t = time.monotonic(); v = self.get(f"/api/party/{self.pid}/wait?rev=-1{q}", h); self.took = time.monotonic() - t
        return v["state"]["rel"], v["state"]["pos"], v["state"]["playing"]

    def test_a_short_break(self):
        """The song played on in everybody's player, and the party's clock says the same."""
        self.start(1, "short_a", "short_b"); self.restart(6)
        rel, pos, playing = self.ask(self.user("short_a"))
        self.assertEqual((rel, playing), (self.rel("Opening"), True)); self.assertAlmostEqual(pos, 7, delta=.5); self.assertLess(self.took, 1)

    def test_the_song_ended_meanwhile(self):
        """Players that went on to the next song by themselves are believed; if none did, it begins now."""
        a, b = self.user("ended_a"), self.user("ended_b")
        self.start(8, "ended_a", "ended_b"); nxt = self.v["queue"][0]["id"]
        self.restart(9)
        self.assertEqual(self.ask(a, nxt, 4.5)[:2], (self.rel("Second Song"), unittest.mock.ANY)); self.assertLess(self.took, 1)
        rel, pos, playing = self.ask(b)
        self.assertEqual((rel, playing), (self.rel("Second Song"), True)); self.assertAlmostEqual(pos, 4.6, delta=.5)
        self.assertEqual([x["r"] for x in server._parties[self.pid]["played"]], [self.rel("Opening")])
        self.start(8, "ended_a", "ended_b"); self.restart(9)
        rel, pos, _ = self.ask(a)
        self.assertEqual(rel, self.rel("Second Song")); self.assertAlmostEqual(pos, 0, delta=.5)
        self.assertGreater(self.took, server.PARTY_HOLD - 1)                          # somebody might have known better
        # The last song of the queue: over, and what's added next plays at once.
        self.start(8, "ended_a", songs=("Opening",)); self.post(f"/api/party/{self.pid}", a, op="settings", auto=False)
        self.restart(9)
        self.assertEqual(self.ask(a)[2], False)
        v = self.post(f"/api/party/{self.pid}", a, op="add", rels=[self.rel("Second Song")])
        self.assertEqual((v["state"]["rel"], v["state"]["playing"]), (self.rel("Second Song"), True))

    def test_a_long_break(self):
        """Longer, and it goes on where it stopped, or where somebody's player still was."""
        a, b = self.user("long_a"), self.user("long_b")
        self.start(3, "long_a", "long_b"); self.restart(3600)
        rel, pos, playing = self.ask(a)
        self.assertEqual((rel, playing), (self.rel("Opening"), True)); self.assertAlmostEqual(pos, 3, delta=.5)
        self.start(3, "long_a", "long_b"); self.restart(3600)
        self.assertAlmostEqual(self.ask(b, self.v["state"]["item"], 9.0)[1], 9, delta=.3)
        # Two pages at once: the one that knows is waited for by the one that doesn't.
        self.start(3, "long_a", "long_b"); self.restart(3600)
        got = []
        t = threading.Thread(target=lambda: got.append(server.app.test_client().get(f"/api/party/{self.pid}/wait?rev=-1", headers=a).get_json()["state"]["pos"]))
        t.start(); time.sleep(.5); self.ask(b, self.v["state"]["item"], 7.0); t.join(8)
        self.assertAlmostEqual(got[0], 7, delta=1)
        # Paused stays paused.
        self.start(3, "long_a"); self.post(f"/api/party/{self.pid}", a, op="pause"); self.restart(3600)
        self.assertEqual(self.ask(a)[2], False); self.assertLess(self.took, 1)

    def test_what_nobody_can_have_played(self):
        """Saying one is further than the music can have come changes nothing (nor does a song that isn't next)."""
        a = self.user("liar")
        for item, pos in (("cur", 11.0), ("next", 3.0), ("made up", 1.0), ("cur", 0.1), ("next", -4.0)):
            self.start(6, "liar", "liar_friend"); q = self.v["queue"]
            server.party_save(full=True)
            with server._party_cv: p = server._parties[self.pid]; p["hold"] = {"stop": time.time(), "over": False}
            self.shift += 2
            n = server._party_where(p, {"cur": self.v["state"]["item"], "next": q[0]["id"]}.get(item, item), pos, p["hold"]["stop"], time.time())
            self.assertEqual(n, 0 if (item, pos) == ("cur", 11.0) else None, (item, pos))
        self.restart(200)
        with server._party_cv: self.assertFalse(server._party_settle(server._parties[self.pid], (self.v["queue"][1]["id"], 500.0), wait=True))
        self.post(f"/api/party/{self.pid}", a, op="seek", pos=2)                      # using the party decides it
        self.assertNotIn("hold", server._parties[self.pid]); self.assertAlmostEqual(self.ask(a)[1], 2, delta=.5)


class TestArenaGoesOn(_Keep):
    def play(self, **kw):
        self.pid, (self.h, self.k) = self.party("arena_a", "arena_b")
        self.land(self.h); self.land(self.k)
        self.op(self.h, "enter"); self.op(self.k, "enter")
        if kw: self.op(self.h, "set", **kw)

    def op(self, h, op, want=200, **kw): return self.post(f"/api/party/{self.pid}/arena", h, want, **dict({"since": -1}, op=op, **kw))

    @property
    def a(self): return server._parties[self.pid]["arena"]

    def live(self):
        self.op(self.h, "start"); self.shift += 9; self.op(self.h, "sync"); self.op(self.k, "sync"); self.assertEqual(self.a["phase"], "live")

    def test_a_match_goes_on(self):
        self.play(mode="tdm", size=2, map="candy"); self.live()
        self.a["until"] -= 100
        self.a["score"] = [7, 4]; self.a["ents"]["arena_a"].update(k=5, d=2, pts=30); team = {k: e["team"] for k, e in self.a["ents"].items()}
        before = self.op(self.k, "sync")
        self.restart(12)
        self.assertEqual(self.view(self.h)["arena"], {"who": ["arena_a", "arena_b"], "mode": "tdm", "phase": "live"})
        self.shift += 10                                                             # the clock waits for the first one back
        v = self.op(self.h, "sync", since=before["en"], sv=before["st"]["sv"])
        self.assertEqual((v["st"]["phase"], v["st"]["score"], v["st"]["map"], v["tab"]["arena_a"][:4]), ("count", [7, 4], "candy", [5, 2, 0, 30]))
        self.assertEqual({k: e["team"] for k, e in v["st"]["who"].items()}, team)
        self.assertEqual({e["id"] for _, _, e in v["ev"] if e["k"] == "spawn"}, set(team))        # everyone starts anew, and hears of it
        self.assertEqual((v["st"]["runner"], v["st"]["captain"]), ("arena_a", "arena_a"))
        self.assertGreater(self.a["ents"]["arena_a"]["life"], before["rows"]["arena_a"][1])
        self.shift += 4.1; v = self.op(self.k, "sync")
        self.assertEqual(v["st"]["phase"], "live"); self.assertAlmostEqual(self.a["until"] - time.time(), 380, delta=3)
        self.shift += 25; self.op(self.k, "sync")
        self.assertEqual([e["id"] for e in server.arena_humans(self.a)], ["arena_b"])       # one didn't come back
        self.op(self.h, "sync", 409)

    def test_rounds_and_waves_begin_again(self):
        self.play(mode="snd", bots=False, size=1, map="snow"); self.live()
        self.a.update(round=4, score=[2, 1]); att = server.arena_attack(self.a)
        self.restart(30); v = self.op(self.h, "sync")
        self.assertEqual((v["st"]["phase"], v["st"]["round"], v["st"]["score"], v["st"]["attack"]), ("count", 4, [2, 1], att))
        self.assertEqual([r[0] for r in v["rows"].values()], [100, 100]); self.assertIn(v["st"]["bomb"]["by"], ("arena_a", "arena_b"))
        self.op(self.h, "stop"); self.op(self.h, "set", mode="zombies"); self.live()
        self.a.update(wave=5); self.a["ents"]["arena_b"].update(alive=False, pts=900)
        self.restart(30); v = self.op(self.h, "sync")
        self.assertEqual((v["st"]["phase"], v["st"]["wave"], v["rows"]["arena_b"][0], v["tab"]["arena_b"][3]), ("count", 5, 100, 900))
        self.assertEqual([e for e in self.a["ents"].values() if e["z"]], [])

    def test_the_lobby(self):
        self.play(mode="gun", size=4, level=2)
        self.restart(5); self.shift += 15
        v = self.op(self.k, "sync")
        self.assertEqual((v["st"]["phase"], v["st"]["mode"], v["st"]["size"], v["st"]["level"], sorted(v["st"]["who"])), ("lobby", "gun", 4, 2, ["arena_a", "arena_b"]))
        self.op(self.h, "sync"); self.live()
        self.restart(5); self.op(self.h, "stop"); self.op(self.h, "start")
        self.shift += 5; self.op(self.h, "sync"); self.assertGreater(self.a["until"] - time.time(), 470)      # a new match has all its time
        self.restart(5)
        self.land(self.h, leave=True); self.land(self.k, leave=True)
        self.assertEqual((self.a["phase"], self.a["ents"]), ("lobby", {}))


class TestMadeAgain(_Keep):
    """The first start after a version that kept nothing: its pages ask for a party nobody knows."""
    def before(self, *who):
        pid, hs = self.party(*who)
        self.forget(); server.db().execute("DELETE FROM party_state"); server.db().execute("DELETE FROM kv WHERE key LIKE 'party_%'")
        self.shift += 20
        server.party_load()
        self.assertGreater(server._keep["since"], 0)
        return pid, hs

    def plays(self, h, rel, pos, playing=True):
        self.post("/api/devices/heartbeat", h, device_id="d" + h["X-Auth-Token"][:6], device_name="x", state={"rel_path": rel, "playing": playing, "currentTime": pos, "duration": 12})

    def test_together_again(self):
        pid, (h, k) = self.before("again_a", "again_b")
        self.get("/api/party", k, 503)                                                # not "you have no party"
        self.plays(k, self.rel("Second Song"), 4)
        v = self.view(k, pid)
        self.assertEqual((v["id"], v["host"], v["state"]["rel"], v["state"]["playing"]), (pid, "again_b", self.rel("Second Song"), True))
        self.assertAlmostEqual(v["state"]["pos"], 4, delta=1); self.assertGreater(v["rev"], 10 ** 9)
        w = self.land(k, (1, 2, 3), pid=pid, since=77, pn=3); self.assertEqual((w["who"], w["piles"]), (["again_b"], []))
        self.land(h, (1, 2, 2), pid=pid)                                              # her planet asks first
        self.assertEqual(set(self.land(k, (1, 2, 3), pid=pid, since=w["n"])["people"]), {"again_a"})
        v = self.view(h, pid)
        self.assertEqual((v["host"], len(v["members"]), v["name"], v["planet"]), ("again_a", 2, "again_a's party", ["again_a", "again_b"]))      # it was hers
        self.assertEqual((self.get("/api/party", k)["party"]["id"], v["feed"]), (pid, []))      # and nobody "joined"
        # The chat's first key is still in their pages: one passes it on. If nobody does, there will be a new one.
        self.assertEqual((v["keyv"], v["wrapped"]), (1, []))
        self.post(f"/api/party/{pid}", k, op="keys", v=1, wraps={u: self.wrap("again_b") for u in ("again_a", "again_b")})
        self.shift += 25; self.assertEqual(self.view(h, pid)["keyv"], 1)
        # From now on it's a party like any other.
        self.restart(5, save=True); self.assertEqual(self.view(h, pid)["keyv"], 1)

    def test_only_who_was_in_it(self):
        pid, (h, k, x) = self.before("proof_a", "proof_b", "proof_c")
        stranger = self.user("proof_d")
        self.get(f"/api/party/{pid}/wait", stranger, 410); self.get("/api/party/pty_madeup/wait", h, 410)
        self.assertEqual(server._parties, {})
        other = self.post("/api/party", x)["id"]                                      # started another one since: that's where they are
        self.get(f"/api/party/{pid}/wait", x, 410); self.view(x, other)
        self.plays(h, self.rel("Opening"), 1); self.view(h, pid); self.view(k, pid)
        self.post(f"/api/party/{pid}", h, op="kick", user="proof_b")
        self.get(f"/api/party/{pid}/wait", k, 410)                                    # removed is removed
        self.shift += server.PARTY_REMAKE
        self.post(f"/api/party/{pid}", h, op="end"); self.get(f"/api/party/{pid}/wait", h, 410)
        self.assertIsNone(self.get("/api/party", h)["party"])

    def test_nobody_plays_anything(self):
        pid, (h,) = self.before("quiet_a")
        t = time.monotonic(); v = self.view(h, pid)
        self.assertGreater(time.monotonic() - t, 6); self.assertIsNone(v["state"]["rel"])
        self.shift += 25; self.assertEqual((self.view(h, pid)["keyv"], server._parties[pid]["wraps"]), (0, {}))


class TestProgress(_Keep):
    """/api/party/save: the planet's story, finds and home, in sections that each have a number."""
    def save(self, h, want=200, **sections): return self.post("/api/party/save", h, want, sections={k: {"n": n, "data": d} for k, (n, d) in sections.items()})

    def test_two_devices(self):
        h, other = self.user("progress_one"), self.user("progress_two")
        self.assertEqual(self.get("/api/party/save", h), {"sections": {}, "keep": True, "who": "progress_one"})
        d = self.save(h, story=(0, {"step": 3}), finds=(0, ["shell", "☃"]))
        self.assertEqual(d["sections"], {"story": {"n": 1}, "finds": {"n": 1}})
        self.assertEqual(self.save(h, story=(1, {"step": 4}))["sections"], {"story": {"n": 2}})
        d = self.save(h, story=(1, {"step": 2}), finds=(1, ["star"]), home=(5, {"x": 1}))       # a device that didn't know
        self.assertEqual(d["sections"], {"story": {"n": 2, "data": {"step": 4}, "stale": True}, "finds": {"n": 2}, "home": {"n": 0, "data": None, "stale": True}})
        self.assertEqual(self.get("/api/party/save", h)["sections"], {"finds": {"n": 2, "data": ["star"]}, "story": {"n": 2, "data": {"step": 4}}})
        self.assertEqual(self.get("/api/party/save", other)["sections"], {})          # everybody has their own
        self.assertEqual(json.loads(self.c.get("/api/user/export", headers=h).data)["account"]["planet"], {"finds": ["star"], "story": {"step": 4}})
        self.post("/api/party/save", other, 409, sections={"story": {"n": 0, "data": 1}}, who="progress_one")       # a page that thinks it's somebody else's
        self.post("/api/party/save", other, sections={}, want=400)
        backup = server.backup_payload(); self.save(h, story=(2, {"step": 9}))
        with server.app.test_request_context(): server.restore_backup(backup, ["users"], "a test")
        self.assertEqual(server.planet_saves("progress_one")["story"], {"n": 2, "data": {"step": 4}})

    def test_limits(self):
        h = self.user("hoarder")
        for bad in ({}, [], {"Story": {"n": 0, "data": 1}}, {"a" * 17: {"n": 0, "data": 1}}, {"story": 5}, {"story": {"data": 1}}, {"story": {"n": True, "data": 1}}, {"story": {"n": 0}}):
            self.post("/api/party/save", h, 400, sections=bad)
        d = self.save(h, big=(0, "x" * server.PLANET_SAVE_ONE), small=(0, 1))
        self.assertEqual((d["sections"], d["refused"]), ({"small": {"n": 1}}, {"big": "This section is too big."}))
        for x in "abcdefghi": last = self.save(h, **{"s" + x: (0, "ü" * 32700)})
        self.assertEqual(last["refused"], {"si": "There's no room left."})
        self.assertEqual(self.save(h, sa=(1, "less"))["sections"], {"sa": {"n": 2}}); self.assertNotIn("refused", self.save(h, si=(0, "ü" * 9000)))
        r = self.c.post("/api/party/save", data='{"sections":{"nan":{"n":0,"data":NaN},"half":{"n":0,"data":"\\ud800"}}}', headers=dict(h, **{"Content-Type": "application/json"}))
        self.assertEqual((r.status_code, set(r.get_json()["refused"])), (200, {"nan", "half"}))
        for _ in range(60): server.rate_ok(("planet-save", "hoarder"), 60, 60)
        self.assertEqual(self.c.post("/api/party/save", json={"sections": {"a": {"n": 0, "data": 1}}}, headers=h).status_code, 429)

    def test_guests_and_nobody(self):
        self.party("progress_host"); gh, _ = self.guest()
        self.assertEqual(self.get("/api/party/save", gh), {"sections": {}, "keep": False})
        self.assertEqual(self.save(gh, story=(0, 1)), {"sections": {}, "keep": False})
        self.get("/api/party/save", {"X-Auth-Token": ""}, 401)
        self.assertEqual(server.db().execute("SELECT COUNT(*) FROM planet_save WHERE user LIKE 'guest%'").fetchone()[0], 0)


class TestSaveInThePage(unittest.TestCase):
    """web/app/planet/core/save.js, in node: browsers (each with its own storage) and a server like the one above."""
    def test_it_all(self):
        node = shutil.which("node")
        if not node: self.skipTest("needs node")
        with tempfile.TemporaryDirectory() as d:
            shutil.copy(Path(ROOT) / "web" / "app" / "planet" / "core" / "save.js", Path(d) / "save.mjs"); (Path(d) / "test.mjs").write_text(SAVE_JS, encoding="utf-8")
            r = subprocess.run([node, str(Path(d) / "test.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual((r.returncode, r.stdout), (0, "13 good\n"), r.stderr[-3000:])


SAVE_JS = r"""
import assert from 'node:assert/strict';
import { Progress, union, same } from './save.mjs';
const no = status => { throw Object.assign(new Error('no'), { status }); };
class Store extends Map { get length() { return this.size; } key(i) { return [...this.keys()][i]; } getItem(k) { return this.get(k) ?? null; } setItem(k, v) { this.set(k, String(v)); } removeItem(k) { this.delete(k); } }
const server = () => ({ all: {}, posts: 0, down: false });
// A page of somebody on a server. Its answers have their keys in another order, as the real one's.
const flip = x => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).reverse().map(([k, v]) => [k, flip(v)])) : x);
const page = (srv, who, store = new Store()) => {
  const io = { store, async ask(body, last) {
    await 0; if (srv.down) no(srv.down === true ? undefined : srv.down);
    const mine = srv.all[who] ||= {}, out = {}, refused = {}; if (!body) return JSON.parse(JSON.stringify({ sections: flip(mine), keep: true, who }));
    srv.posts++; if (last) assert.ok(body.length < 65536); const d = JSON.parse(body); if (d.who !== who) no(409);
    for (const [k, x] of Object.entries(d.sections)) { const n = mine[k] ? mine[k].n : 0; if (x.n !== n) out[k] = { n, data: mine[k] ? flip(mine[k].data) : null, stale: true }; else if (JSON.stringify(x.data).length > 65536) refused[k] = 'too big'; else { mine[k] = { n: n + 1, data: x.data }; out[k] = { n: n + 1 }; } }
    return JSON.parse(JSON.stringify({ sections: out, refused, keep: true, who }));
  } };
  const p = new Progress(io, 4); p.store = store; return p;
};
const quiet = async (...ps) => { for (let i = 0; i < 400; i++) { await new Promise(r => setTimeout(r, 3)); if (ps.every(p => !p.s.timer && !p.s.out.size)) return; } throw new Error('never quiet'); };
let good = 0; const test = async (name, fn) => { try { await fn(); good++; } catch (e) { console.error(name, e); process.exitCode = 1; } };

await test('two copies as one', () => {
  assert.deepEqual(union({ a: 1, l: ['x', 'y'], d: true, w: 'mine', o: { p: 3 } }, { a: 4, b: 2, l: ['y', 'z'], d: false, w: 'theirs', o: { p: 1, q: 1 } }), { a: 4, b: 2, l: ['y', 'z', 'x'], d: true, w: 'mine', o: { p: 3, q: 1 } });
  assert.deepEqual(union([{ id: 1, n: 5 }, { id: 3 }], [{ id: 1, n: 2, m: 1 }, { id: 2 }]), [{ id: 1, n: 5, m: 1 }, { id: 2 }, { id: 3 }]);
  assert.deepEqual([union(null, [1]), union([1], null), union(5, 'five'), union([1], { a: 1 }), union(0, 0)], [[1], [1], 5, [1], 0]);
  assert.deepEqual(union({ constructor: 1 }, { toString: 2 }), { toString: 2, constructor: 1 });
  assert.ok(same({ a: [1, { b: 2, c: null }], d: 0 }, { d: 0, a: [1, { c: null, b: 2 }] })); assert.ok(!same({ a: 1 }, { a: 1, b: undefined }) && !same([], {}) && !same(null, {}) && !same([1, 2], [2, 1]));
});
await test('kept here at once, on the server soon, and on the other device', async () => {
  const srv = server(), a = page(srv, 'ana'); assert.equal(await a.load('ana'), true);
  for (let i = 1; i <= 20; i++) a.set('story', { step: i }); a.set('finds', ['shell']);
  assert.match(a.store.getItem('axdio_planet_save:ana:story'), /^0!\{"step":20\}$/);
  await quiet(a); assert.deepEqual(srv.all.ana, { story: { n: 1, data: { step: 20 } }, finds: { n: 1, data: ['shell'] } }); assert.equal(srv.posts, 1);
  a.set('story', { step: 20 }); assert.equal(a.s.timer, 0);                        // nothing new
  const b = page(srv, 'ana'); await b.load('ana'); assert.deepEqual([b.get('story'), b.get('finds'), b.get('home', 7)], [{ step: 20 }, ['shell'], 7]);
  const s = b.get('story'); s.step = 99; assert.equal(b.get('story').step, 20);
});
await test('two devices that both changed something', async () => {
  const srv = server(), a = page(srv, 'ana'), b = page(srv, 'ana'), told = []; await a.load('ana'); await b.load('ana'); b.onChange((k, d) => told.push([k, d]));
  a.set('finds', ['shell']); await quiet(a); b.set('finds', ['star']); b.set('stats', { m: 5 }); await quiet(b);
  assert.deepEqual(srv.all.ana.finds, { n: 2, data: ['shell', 'star'] }); assert.deepEqual(told, [['finds', ['shell', 'star']]]);
  a.set('finds', ['shell', 'moon']); a.set('stats', { m: 3, k: 1 }); await quiet(a);
  assert.deepEqual(a.get('finds').sort(), ['moon', 'shell', 'star']); assert.deepEqual(srv.all.ana.stats.data, { m: 5, k: 1 });
});
await test('one device may take things away', async () => {
  const srv = server(), a = page(srv, 'ana'); await a.load('ana'); a.set('outfits', ['x', 'y']); await quiet(a); a.set('outfits', ['y']); await quiet(a);
  assert.deepEqual(srv.all.ana.outfits, { n: 2, data: ['y'] });
  srv.down = true; a.set('outfits', []); const again = page(srv, 'ana', a.store); srv.down = false; await again.load('ana'); await quiet(again); assert.deepEqual(srv.all.ana.outfits.data, []);
  const b = page(srv, 'ana', new Store([['axdio_planet_save:ana:outfits', '2:["y"]']])); await b.load('ana'); assert.deepEqual(b.get('outfits'), []);
});
await test('its own rule, and only when both changed', async () => {
  const srv = server(), a = page(srv, 'ana'), b = page(srv, 'ana'); let asked = 0; for (const p of [a, b]) p.rule('stats', (m, t) => { asked++; return { walked: m.walked + t.walked }; });
  await a.load('ana'); await b.load('ana'); a.set('stats', { walked: 5 }); await quiet(a); a.set('stats', { walked: 6 }); await quiet(a); assert.equal(asked, 0);
  b.set('stats', { walked: 10 }); await quiet(b); assert.deepEqual([asked, srv.all.ana.stats], [1, { n: 3, data: { walked: 16 } }]);
});
await test('without a connection', async () => {
  const srv = server(), store = new Store(), a = page(srv, 'ana', store); srv.down = true;
  assert.equal(await a.load('ana'), false); a.set('story', { step: 2 }); assert.deepEqual(a.get('story'), { step: 2 }); clearTimeout(a.s.timer);
  const b = page(srv, 'ana', store); assert.equal(await b.load('ana'), false); assert.deepEqual(b.get('story'), { step: 2 }); srv.down = 503; await new Promise(r => setTimeout(r, 30)); srv.down = false;
  await quiet(b); assert.deepEqual(srv.all.ana.story, { n: 1, data: { step: 2 } }); assert.match(store.getItem('axdio_planet_save:ana:story'), /^1:/);
});
await test('somebody without an account, who then has one', async () => {
  const srv = server(), store = new Store(); srv.all.ana = { finds: { n: 4, data: ['moon'] } }; const a = page(srv, 'ana', store);
  assert.equal(await a.load(null), false); a.set('finds', ['shell']); a.set('home', { roof: 'red' }); await a.load('guest~x1'); assert.deepEqual(a.get('finds'), ['shell']); assert.equal(srv.posts, 0);
  await a.load('ana'); assert.deepEqual([a.get('finds'), a.get('home')], [['shell', 'moon'], { roof: 'red' }]); await quiet(a);
  assert.deepEqual(srv.all.ana, { finds: { n: 5, data: ['shell', 'moon'] }, home: { n: 1, data: { roof: 'red' } } });
  await a.load(null); assert.equal(a.get('finds'), undefined);                     // it's the account's now, once
  a.set('finds', ['star']); await a.load('ana'); await quiet(a); assert.deepEqual(srv.all.ana.finds.data, ['star', 'shell', 'moon']);
});
await test('several accounts in one browser', async () => {
  const srv = server(), store = new Store(), a = page(srv, 'ana', store), b = page(srv, 'a:b', store); await a.load('ana'); a.set('story', 1); await quiet(a);
  await b.load('a:b'); assert.equal(b.get('story'), undefined); b.set('story', 2); await quiet(b); assert.deepEqual([srv.all.ana.story.data, srv.all['a:b'].story.data], [1, 2]);
  await b.load('ana'); b.set('story', 3); await quiet(b); assert.equal(srv.all['a:b'].story.data, 2); assert.equal(srv.all.ana.story.data, 1);       // the page is still signed in as a:b
});
await test('a page that closes', async () => {
  const srv = server(), a = page(srv, 'ana'); await a.load('ana'); a.set('small', 'x'.repeat(9000)); a.set('large', 'ü'.repeat(30000)); a.set('story', 1); a.flush(); a.flush(); clearTimeout(a.s.timer);
  await new Promise(r => setTimeout(r, 2)); clearTimeout(a.s.timer); assert.deepEqual([Object.keys(srv.all.ana), srv.posts], [['story', 'small'], 1]);
  const b = page(srv, 'ana', a.store); await b.load('ana'); await quiet(b); assert.deepEqual(srv.all.ana.large.data.length, 30000);
});
await test('changed while it was on its way', async () => {
  const srv = server(), a = page(srv, 'ana'); await a.load('ana'); a.set('story', 1); const sent = a.flush(); a.set('story', 2); await sent; assert.deepEqual([a.get('story'), srv.all.ana.story], [2, { n: 1, data: 1 }]); await quiet(a); assert.deepEqual(srv.all.ana.story, { n: 2, data: 2 });
});
await test('what the server refuses', async () => {
  const srv = server(), a = page(srv, 'ana'), warn = console.warn; let said = 0; console.warn = () => said++; await a.load('ana'); a.set('big', 'x'.repeat(70000)); a.set('story', 1); await quiet(a); a.set('story', 2); await quiet(a);
  assert.deepEqual([said, srv.posts, srv.all.ana.story.data], [1, 2, 2]); a.set('big', 'x'); await quiet(a); assert.equal(srv.all.ana.big.data, 'x'); console.warn = warn;
});
await test('an older backup on the server', async () => {
  const srv = server(), a = page(srv, 'ana'); await a.load('ana'); a.set('finds', ['a']); await quiet(a); const old = structuredClone(srv.all.ana); a.set('finds', ['a', 'b']); await quiet(a); srv.all.ana = old;
  const b = page(srv, 'ana', a.store); await b.load('ana'); await quiet(b); assert.deepEqual(srv.all.ana.finds, { n: 2, data: ['a', 'b'] });
});
await test('no storage, or a broken one', async () => {
  const srv = server(), a = page(srv, 'ana', null); await a.load('ana'); a.set('story', 1); await quiet(a); assert.deepEqual([a.get('story'), srv.all.ana.story.data], [1, 1]);
  const b = page(srv, 'ana', new Store([['axdio_planet_save:ana:story', 'nonsense'], ['axdio_planet_save:ana:home', '3:{"half'], ['axdio_planet_save:ana:finds', '1:["x"]']])); b.load('ana'); assert.deepEqual([b.get('story'), b.get('home'), b.get('finds')], [undefined, undefined, ['x']]);
  assert.throws(() => a.set('Story', 1)); assert.throws(() => a.set('story', undefined)); await quiet(b);
});
console.log(good + ' good');
"""


class TestPlanetFiles(_Keep):
    def test_types_and_caching(self):
        """The planet's files: right types, whole lengths, packed only where it helps, kept for a year at an address with a
        version and a week without one. Scripts only at their current version."""
        web = tempfile.mkdtemp(prefix="axdio-web-"); self.addCleanup(shutil.rmtree, web)          # (the code's own folder may be read-only)
        d = Path(web) / "app" / "planet" / "assets" / "test-keep"
        d.mkdir(parents=True)
        usual = server.app.static_folder; server.app.static_folder = web; self.addCleanup(setattr, server.app, "static_folder", usual)
        kinds = {"a.ktx2": "image/ktx2", "a.glb": "model/gltf-binary", "a.bin": "application/octet-stream", "a.json": "application/json", "a.mp3": "audio/mpeg", "a.wasm": "application/wasm"}
        for name, kind in kinds.items():
            (d / name).write_bytes(b"0123456789" * 500)
            url = f"/web/app/planet/assets/test-keep/{name}"
            packed = name in ("a.json", "a.wasm")
            for q, cache in (("", "public, max-age=604800"), ("?v=anything", "public, max-age=31536000, immutable")):
                r = self.c.get(url + q, headers={"Accept-Encoding": "gzip"})
                self.assertEqual((r.status_code, r.mimetype, r.headers["Cache-Control"], r.headers.get("Content-Encoding")), (200, kind, cache, "gzip" if packed else None), url + q)
                self.assertEqual(int(r.headers["Content-Length"]), len(r.data)); self.assertEqual(len(gzip.decompress(r.data) if packed else r.data), 5000)
                r.close()
            r = self.c.get(url + "?v=1", headers={"Range": "bytes=10-19"})
            self.assertEqual((r.status_code, r.data, r.headers["Cache-Control"]), (206, b"0123456789", "public, max-age=31536000, immutable")); r.close()
        server.app.static_folder = usual
        now = server._asset_stamp("/web/app/party.js")
        for v, ok in ((now, True), ("old", False)):
            r = self.c.get(f"/web/app/party.js?v={v}"); self.assertEqual("immutable" in (r.headers.get("Cache-Control") or ""), ok, v); r.close()
        self.assertEqual(self.c.get("/web/app/planet/assets/nothing.ktx2?v=1").headers.get("Cache-Control"), None)

    def test_the_version(self):
        """Anybody's page can ask which version the server has, and where its scripts are; a party's news say it too."""
        self.settings(require_login=True); self.addCleanup(self.settings, require_login=False)
        d = self.get("/api/version", {"X-Auth-Token": ""})
        self.assertEqual(d["version"], server.AXDIO_VERSION)
        for url in d["assets"].values(): r = self.c.get(url); self.assertIn("immutable", r.headers["Cache-Control"]); r.close()
        _, (h,) = self.party("versed")
        v = self.view(h)
        self.assertEqual((v["version"], d["assets"]["/web/app/party.js"]), (server.AXDIO_VERSION, f"/web/app/party.js?v={v['app']}"))


class TestRealRestart(unittest.TestCase):
    """The server as its own process, stopped and killed in the middle of a party."""
    def run_server(self):
        env = dict(os.environ, CONFIG_DIR=str(self.dir / "config"), CFG_DIR_MUSIC=str(MUSIC), PORT=str(self.port), SECRET_KEY="test-secret-key-for-unit-tests-only")
        self.proc = subprocess.Popen([sys.executable, str(Path(ROOT) / "server.py")], cwd=str(ROOT), env=env, stdout=self.log, stderr=subprocess.STDOUT)
        for _ in range(240):
            with contextlib.suppress(OSError): return self.ask("/api/version")
            time.sleep(.25)
        self.fail("The server didn't start: " + (self.dir / "log").read_text()[-2000:])

    def ask(self, path, token=None, **body):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=json.dumps(body).encode() if body else None, headers={"Content-Type": "application/json", "X-Auth-Token": token or ""})
        with urllib.request.urlopen(r, timeout=30) as f: return json.load(f)

    def stop(self, sig):
        self.proc.send_signal(sig); t = time.monotonic(); self.proc.wait(20); return time.monotonic() - t

    def test_stopped_and_killed(self):
        self.dir = Path(tempfile.mkdtemp(prefix="axdio-keep-")); self.addCleanup(shutil.rmtree, self.dir, True)
        (self.dir / "config").mkdir(); self.log = open(self.dir / "log", "w"); self.addCleanup(self.log.close)
        with socket.socket() as s: s.bind(("127.0.0.1", 0)); self.port = s.getsockname()[1]
        self.run_server(); self.addCleanup(lambda: self.proc.poll() is None and self.stop(signal.SIGKILL))
        tok = self.ask("/api/auth/register", username="real_one", password="long-password-1").get("token") or self.ask("/api/auth/login", username="real_one", password="long-password-1")["token"]
        v = self.ask("/api/party", tok, name="Real"); pid = v["id"]
        me = {"d": [0, 0, 1], "f": [0, 1, 0], "a": "sit", "s": 2}
        self.ask(f"/api/party/{pid}/world", tok, since=-1, me=me)
        self.ask(f"/api/party/{pid}", tok, op="react", emoji="🎉")
        self.assertLess(self.stop(signal.SIGTERM), 6)
        self.run_server()
        v = self.ask(f"/api/party/{pid}/wait?rev=-1", tok)
        self.assertEqual((v["name"], [f["kind"] for f in v["feed"]], v["planet"]), ("Real", ["join", "react"], ["real_one"]))
        self.assertEqual(self.ask("/api/party/look", tok)["spot"], {"d": [0, 0, 1], "f": [0, 1, 0], "s": 2, "on": True})
        self.ask(f"/api/party/{pid}", tok, op="settings", name="Still here")
        time.sleep(server.PARTY_SAVE_EVERY + 1.5)                                     # what a crash can cost is what's newer than this
        self.stop(signal.SIGKILL)
        self.run_server()
        self.assertEqual(self.ask(f"/api/party/{pid}/wait?rev=-1", tok)["name"], "Still here")


if __name__ == "__main__":
    unittest.main()
