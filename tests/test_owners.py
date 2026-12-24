"""Each listener's own library: songs a listener brings in are theirs, not everyone's (see EACH LISTENER'S OWN LIBRARY
in server.py). Uses test_server's throwaway music folder and config."""
import shutil, unittest
from datetime import date
from unittest import mock

from test_server import Base, server, MUSIC


class _Owners(Base):
    """Two listeners, rapfan and countryfan, and helpers (no tests of its own)."""
    def setUp(self):
        super().setUp()
        self.settings(registration="open", require_login=False, min_password_length=8, maintenance_mode=False, library_per_listener=True,
                      library_unowned_shared=True)
        for name in ("rapfan", "countryfan"):
            if name not in server.users_data: self.register(name)
        self.rap = {"X-Auth-Token": self.token("rapfan")}
        self.country = {"X-Auth-Token": self.token("countryfan")}
        self._reset()
        self.addCleanup(self._reset)

    def _reset(self):
        with server._owners_lock:
            server.db().execute("DELETE FROM track_owners")
            server._owners["map"] = None
            server._owners_changed()
        server._wants.clear()
        server.LIBRARY_SOURCES.pop("ownmock", None)
        with server.users_lock:                      # what each test's listeners played and liked
            for u in ("rapfan", "countryfan"):
                server.users_data[u].update(history=[], liked_songs=[])
        with server._db_lock: server.db().execute("DELETE FROM plays WHERE user IN ('rapfan', 'countryfan')")

    def getter(self, asked=None):
        """A library source that can Get songs (without one, music nobody owns is always everyone's)."""
        server.LIBRARY_SOURCES["ownmock"] = {"pid": "test", "id": "ownmock", "name": "OwnMock", "search": lambda q: {}, "stream": lambda i: ("", {}),
                                             "get": lambda d: (asked.append(d) if asked is not None else None) or {"message": "Queued"}}
        server.cfg_save({server.source_setting("ownmock"): True})

    def library_rels(self, h=None):
        tree = self.c.get("/api/library/cache", headers=h or {}).get_json()["library"]
        return {t["rel_path"] for a in tree for al in a["albums"] for t in al["tracks"]}

    def download_as(self, user, rel):
        """What the Downloader does: install a new file while acting for whoever asked."""
        with server.library_acting_for(user):
            server.install_library_file(MUSIC / self.rel("Opening"), rel)
            server.write_track_tags(MUSIC / rel, {"title": "Loud", "artists": ["Rap Star"], "album": "Big Album"})
            server.refresh_library_entry(rel)
        self.addCleanup(lambda: ((MUSIC / rel).unlink(missing_ok=True), server.forget_library_paths([rel])))

class TestOwnLibraries(_Owners):
    def test_downloads_stay_in_their_listeners_library(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        self.assertEqual(server.track_owners(rel), {"rapfan"})
        self.assertIn(rel, self.library_rels(self.rap))
        self.assertNotIn(rel, self.library_rels(self.country))
        self.assertNotIn(rel, self.library_rels())                   # signed out: only what's everyone's
        # What was in the folder already is everyone's.
        self.assertIn(self.rel("Opening"), self.library_rels(self.country))
        # The count and version follow, so players with a saved copy fetch the library again.
        v_rap = self.c.get("/api/library/version", headers=self.rap).get_json()
        v_country = self.c.get("/api/library/version", headers=self.country).get_json()
        self.assertEqual(v_rap["count"], v_country["count"] + 1)
        # Turned off, everyone sees everything.
        self.settings(library_per_listener=False)
        self.assertIn(rel, self.library_rels(self.country))

    def test_liking_or_getting_anothers_song_adds_it(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        before = self.c.get("/api/library/version", headers=self.country).get_json()["version"]
        self.c.post("/api/user/sync", json={"liked_songs": [rel]}, headers=self.country)
        self.assertEqual(server.track_owners(rel), {"rapfan", "countryfan"})
        self.assertIn(rel, self.library_rels(self.country))
        self.assertNotEqual(self.c.get("/api/library/version", headers=self.country).get_json()["version"], before)

    def test_foreign_songs_follow_every_change(self):
        """foreign_rels is kept per listener between changes; each kind of change shows at once."""
        rel, opening = "Rap Star/Big Album/01 - Loud.flac", self.rel("Opening")
        self.download_as("rapfan", rel)
        f = server.foreign_rels
        self.assertIn(rel, f("countryfan")); self.assertNotIn(opening, f("countryfan"))   # nobody's is everyone's here
        self.assertIs(f("countryfan"), f("countryfan"))                                  # kept, not made again
        self.settings(library_unowned_shared=False)
        self.assertIn(opening, f("countryfan")); self.assertIn(opening, f(None))
        server.library_claim([rel], "countryfan", "admin")
        self.assertNotIn(rel, f("countryfan"))
        server.library_unclaim([rel], "countryfan")
        self.assertIn(rel, f("countryfan"))
        server.library_share([opening])
        self.assertNotIn(opening, f("countryfan")); self.assertNotIn(opening, f(None))
        server.library_unclaim([opening])
        self.assertIn(opening, f("countryfan"))
        new = "Fresh/Fresh/01 - Fresh.flac"                                 # in the library before its index is made again
        with server.library_cache_lock: server.library_cache_data[new] = {"title": "Fresh", "artist": "Fresh"}
        self.addCleanup(server.forget_library_paths, [new])
        self.assertIn(new, f("countryfan"))
        with self.assertRaises(AttributeError): f("countryfan").add("x")    # callers can't change the kept copy
        self.settings(library_per_listener=False)
        self.assertEqual(f("countryfan"), frozenset())

    def test_taste_artists_follow_every_change(self):
        """The taste picker's and Release Radar's artist counts are kept per listener between changes, and follow
        downloads, claims, songs added straight in, and the per-listener setting."""
        rel = "Rap Star/Big Album/01 - Loud.flac"
        arts = lambda u: {a["norm"]: a["count"] for a in server._taste_library_artists(u)}
        names = lambda h: [a["name"] for a in self.c.get("/api/taste/search-artists?q=rap%20st", headers=h).get_json()["artists"]
                           if a.get("in_library")]
        self.assertNotIn("rapstar", arts("countryfan"))
        server._taste_library_artists("countryfan")
        kept = server._taste_arts["countryfan"][3]
        server._taste_library_artists("countryfan")
        self.assertIs(server._taste_arts["countryfan"][3], kept)                  # not made again
        self.download_as("rapfan", rel)
        self.assertEqual(arts("rapfan").get("rapstar"), 1); self.assertNotIn("rapstar", arts("countryfan"))
        self.assertEqual(names(self.rap), ["Rap Star"]); self.assertEqual(names(self.country), [])
        server.library_claim([rel], "countryfan", "admin")
        self.assertEqual(arts("countryfan").get("rapstar"), 1)
        server.library_unclaim([rel], "countryfan")
        self.assertNotIn("rapstar", arts("countryfan"))
        new = "Rap Star/Fresh/01 - Fresh.flac"                                # in the library before its index is made again
        with server.library_cache_lock: server.library_cache_data[new] = {"title": "Fresh", "artist": "Rap Star"}
        self.addCleanup(server.forget_library_paths, [new])
        self.assertEqual(arts("rapfan").get("rapstar"), 2)                    # nobody's is everyone's here
        self.settings(library_per_listener=False)
        self.assertEqual(arts("countryfan").get("rapstar"), 2)
        self.assertEqual(arts(None).get("rapstar"), 2)
        more = "Rap Star/Fresh/02 - Fresher.flac"
        with server.library_cache_lock: server.library_cache_data[more] = {"title": "Fresher", "artist": "Rap Star"}
        self.addCleanup(server.forget_library_paths, [more])
        self.assertEqual(arts("countryfan").get("rapstar"), 3)
        kept = server._taste_arts["countryfan"][3]
        server._taste_library_artists("countryfan")
        self.assertIs(server._taste_arts["countryfan"][3], kept)                  # also kept when everyone has everything

    def test_changes_in_the_same_millisecond_each_get_a_version(self):
        """Players fetch the library again only when its version differs, however fast two changes follow each other."""
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        seen, now = [], server.time.time() + 5
        with mock.patch.object(server.time, "time", return_value=now):         # the clock stands still
            for change in (server.rebuild_in_memory_tree, server._owners_changed, server._owners_changed,
                           server.rebuild_in_memory_tree, server.rebuild_in_memory_tree):
                change()
                seen.append(server._scoped_library("countryfan")[2])
        self.assertEqual(seen, sorted(set(seen)))

    def test_liked_songs_the_library_lacks_join_it(self):
        """Likes kept without a sync (from before libraries were each listener's, a Subsonic star, an import) show
        in Liked Songs: the player reading the account puts them in the listener's library."""
        rel, opening = "Rap Star/Big Album/01 - Loud.flac", self.rel("Opening")
        self.settings(library_unowned_shared=False)
        self.download_as("rapfan", rel)                                # someone else's, and Opening is nobody's
        with server.users_lock:
            server.users_data["countryfan"]["liked_songs"] = [rel, "Gone/Gone/01 - Gone.flac"]
            server.users_data["countryfan"]["playlists"] = {"Mine": [opening]}
        self.addCleanup(lambda: server.users_data["countryfan"].update(playlists={}))
        self.assertEqual(server.track_owners(rel), {"rapfan"})
        self.assertTrue(self.c.get("/api/user/sync", headers=self.country).get_json()["authenticated"])
        self.assertEqual(server.track_owners(rel), {"rapfan", "countryfan"})
        self.assertEqual(server.track_owners(opening), {"countryfan"})
        self.assertEqual(server.track_owners("Gone/Gone/01 - Gone.flac"), set())    # a song no longer here isn't claimed
        self.assertTrue({rel, opening} <= self.library_rels(self.country))
        # At startup, for every account (Subsonic apps never read /api/user/sync).
        server.library_unclaim([rel, opening], "countryfan")
        self.assertEqual(server.claim_kept_all(), {"countryfan": 2})
        self.assertEqual(server.claim_kept_all(), {})

    def test_get_of_a_song_already_here_claims_without_downloading(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        asked = []
        self.getter(asked)
        r = self.c.post("/api/sources/ownmock/get", json={"kind": "song", "id": "abc123", "rel": rel}, headers=self.country).get_json()
        self.assertEqual(r["claimed"], 1)
        self.assertEqual(asked, [])
        self.assertIn("countryfan", server.track_owners(rel))
        # Something not here yet goes to the plugin, and when it lands it's the asker's.
        r = self.c.post("/api/sources/ownmock/get", json={"kind": "song", "id": "def456", "title": "Dusty Road", "artists": ["Banjo Bill"]},
                        headers=self.country).get_json()
        self.assertEqual(r["message"], "Queued")
        new = "Banjo Bill/Porch/01 - Dusty Road.flac"
        server.install_library_file(MUSIC / self.rel("Opening"), new)      # a plugin that doesn't say whom it's for
        server.write_track_tags(MUSIC / new, {"title": "Dusty Road", "artists": ["Banjo Bill"], "album": "Porch"})
        self.addCleanup(lambda: ((MUSIC / new).unlink(missing_ok=True), server.forget_library_paths([new])))
        server.refresh_library_entry(new)
        self.assertEqual(server.track_owners(new), {"countryfan"})

    def test_mixes_and_discover_leave_out_other_listeners_songs(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        self.assertIn(rel, server.foreign_rels("countryfan"))
        self.assertNotIn(rel, server.foreign_rels("rapfan"))
        arts = {a["name"] for a in server._taste_library_artists("countryfan")}
        self.assertNotIn("Rap Star", arts)
        self.assertIn("Rap Star", {a["name"] for a in server._taste_library_artists("rapfan")})
        d = self.c.get("/api/discover?n=30", headers=self.country).get_json()
        self.assertNotIn(rel, str(d))

    def test_moves_keep_owners_and_deletes_drop_them(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        (MUSIC / "Rap Star" / "Bigger Album").mkdir(parents=True, exist_ok=True)
        new = "Rap Star/Bigger Album/01 - Loud.flac"
        shutil.move(str(MUSIC / rel), str(MUSIC / new))
        server.move_library_paths(rel, new)
        self.addCleanup(lambda: ((MUSIC / new).unlink(missing_ok=True), server.forget_library_paths([new])))
        self.assertEqual(server.track_owners(new), {"rapfan"})
        self.assertEqual(server.track_owners(rel), set())
        server.forget_library_paths([new])
        self.assertEqual(server.track_owners(new), set())

    def test_admin_gives_shares_and_sorts(self):
        a = self.admin()
        opening, other = self.rel("Opening"), self.rel("Something Else")
        r = a.post("/api/admin/library/owners", json={"action": "give", "user": "rapfan", "artists": ["Other Artist"]}).get_json()
        self.assertGreaterEqual(r["changed"], 1)
        self.assertNotIn(other, self.library_rels(self.country))
        d = a.get("/api/admin/library/owners").get_json()
        self.assertEqual(next(u for u in d["users"] if u["user"] == "rapfan")["songs"], r["changed"])
        a.post("/api/admin/library/owners", json={"action": "share", "artists": ["Other Artist"]})
        self.assertIn(other, self.library_rels(self.country))
        # Sorting by listening: liked songs nobody brought in go to whoever likes them.
        self.c.post("/api/user/sync", json={"liked_songs": [opening]}, headers=self.rap)
        plan = a.post("/api/admin/library/owners", json={"action": "sort", "dry_run": True}).get_json()["plan"]
        self.assertEqual(plan.get("rapfan"), 1)
        self.assertEqual(server.track_owners(opening), set())               # a preview changes nothing
        a.post("/api/admin/library/owners", json={"action": "sort"})
        self.assertEqual(server.track_owners(opening), {"rapfan"})
        self.c.post("/api/user/sync", json={"liked_songs": []}, headers=self.rap)

    def test_getting_a_shared_song_keeps_it_shared(self):
        """Get, a like or a play of a song that's everyone's doesn't take it away from the others."""
        self.getter()
        opening = self.rel("Opening")
        self.c.post("/api/sources/ownmock/get", json={"kind": "song", "id": "abc123", "rel": opening}, headers=self.country)
        self.c.post("/api/user/record_play", json={"rel_path": opening}, headers=self.country)
        self.assertEqual(server.track_owners(opening), set())
        self.assertIn(opening, self.library_rels(self.rap))

    def test_start_fresh(self):
        """Nothing is everyone's: songs go to whoever played, liked or kept them, the rest is nobody's until someone
        gets, likes or plays it, and what an admin shares is everyone's."""
        self.getter()
        a = self.admin()
        opening, second, other = self.rel("Opening"), self.rel("Second Song"), self.rel("Something Else")
        self.c.post("/api/user/record_play", json={"rel_path": opening}, headers=self.rap)   # before: shared, so not claimed
        self.assertEqual(server.track_owners(opening), set())
        prev = a.post("/api/admin/library/owners", json={"action": "fresh", "dry_run": True}).get_json()["plan"]
        self.assertEqual(prev.get("rapfan"), 1)
        self.assertTrue(server.unowned_shared())                       # a preview changes nothing
        a.post("/api/admin/library/owners", json={"action": "fresh"})
        self.assertFalse(server.unowned_shared())
        self.assertEqual(server.track_owners(opening), {"rapfan"})
        self.assertEqual(self.library_rels(self.country) & {opening, second, other}, set())
        self.assertEqual(self.library_rels(self.rap) & {opening, second, other}, {opening})
        d = a.get("/api/admin/library/owners").get_json()
        self.assertEqual((d["shared"], d["unowned_shared"]), (0, False))
        # Playing, liking or getting a song puts it in your library.
        self.c.post("/api/user/record_play", json={"rel_path": second}, headers=self.country)
        self.c.post("/api/user/sync", json={"liked_songs": [opening]}, headers=self.country)
        self.assertEqual(self.library_rels(self.country) & {opening, second, other}, {opening, second})
        self.assertEqual(server.track_owners(opening), {"rapfan", "countryfan"})
        self.assertNotIn(second, self.library_rels(self.rap))
        # Shared with everyone: in everyone's library; playing it doesn't make it anyone's.
        a.post("/api/admin/library/owners", json={"action": "share", "artists": ["Other Artist"]})
        self.assertIn(other, self.library_rels(self.rap))
        self.assertIn(other, self.library_rels(self.country))
        self.c.post("/api/user/record_play", json={"rel_path": other}, headers=self.rap)
        self.assertEqual(server.track_owners(other), {server.EVERYONE})
        a.post("/api/admin/library/owners", json={"action": "unshare", "artists": ["Other Artist"]})
        self.assertNotIn(other, self.library_rels(self.rap))
        # Once anyone owns something, music nobody owns stays nobody's, even with no source that can Get songs.
        server.LIBRARY_SOURCES.pop("ownmock", None)
        self.assertFalse(server.unowned_shared())
        self.c.post("/api/user/sync", json={"liked_songs": []}, headers=self.country)
        self.settings(library_unowned_shared=True)


class TestOpenPlayersFollow(_Owners):
    """2.58.3: songs given to a listener (by an admin, the Downloader, another device) reach the players they have
    open, without a reload."""
    def seq(self, user):
        return server._chg_view(user, -1, "")["seq"]

    def kinds(self, user, since):
        return server._chg_view(user, since, "some-device")["kinds"]

    def test_giving_and_sharing_tell_the_players(self):
        rel = self.rel("Opening")
        r0, c0 = self.seq("rapfan"), self.seq("countryfan")
        server.library_claim([rel], "rapfan", "admin")
        self.assertIn("library", self.kinds("rapfan", r0))
        self.assertNotIn("library", self.kinds("countryfan", c0))     # not theirs: their players stay as they are
        c1 = self.seq("countryfan")
        server.library_share([rel])
        self.assertIn("library", self.kinds("countryfan", c1))        # everyone's now
        r1 = self.seq("rapfan")
        server.library_unclaim([rel])
        self.assertIn("library", self.kinds("rapfan", r1))
        # The long poll answers with it too.
        r2 = self.seq("rapfan")
        server.library_claim([rel], "rapfan")
        d = self.c.get(f"/api/changes/wait?since={r2}", headers=self.rap).get_json()
        self.assertIn("library", d["kinds"])


class TestWhoseLibrary(_Owners):
    """2.58.4: a library says whose it is, and a signed-out player never gets the library of the account its browser's
    session cookie belongs to (another tab, the admin panel)."""
    def test_the_library_says_whose_it_is(self):
        self.assertEqual(self.c.get("/api/library/cache", headers=self.rap).get_json()["viewer"], "rapfan")
        self.assertEqual(self.c.get("/api/library/version", headers=self.country).get_json()["viewer"], "countryfan")
        self.assertEqual(server.app.test_client().get("/api/library/cache").get_json()["viewer"], "")

    def test_an_empty_token_is_signed_out_whatever_the_cookie(self):
        self.settings(library_unowned_shared=False)
        self.addCleanup(lambda: server.cfg_save({"library_unowned_shared": True}))
        rel = self.rel("Opening")
        server.library_claim([rel], "rapfan")
        c = server.app.test_client()
        c.post("/api/auth/login", json={"username": "rapfan", "password": "long-password-1"})   # the cookie is rapfan's
        d = c.get("/api/library/cache").get_json()
        self.assertEqual(d["viewer"], "rapfan")                                              # a page or player relying on it
        d = c.get("/api/library/cache", headers={"X-Auth-Token": ""}).get_json()             # the player, signed out
        self.assertEqual(d["viewer"], "")
        self.assertNotIn(rel, {t["rel_path"] for a in d["library"] for al in a["albums"] for t in al["tracks"]})
        d = c.get("/api/library/cache", headers=self.country).get_json()                     # another account's token wins
        self.assertEqual(d["viewer"], "countryfan")
        self.assertNotIn(rel, {t["rel_path"] for a in d["library"] for al in a["albums"] for t in al["tracks"]})


if __name__ == "__main__":
    unittest.main()


class TestNothingSharedUnlessSearched(_Owners):
    """2.58.2: a new account, or someone signed out, sees none of another listener's music anywhere."""
    def setUp(self):
        super().setUp()
        self.settings(library_unowned_shared=False)
        self.addCleanup(lambda: server.cfg_save({"library_unowned_shared": True}))
        server._explore_cache.clear()

    def test_once_anyone_owns_anything_the_rest_is_nobodys(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        self.assertNotIn("ownmock", server.LIBRARY_SOURCES)          # even with no source that can Get
        self.assertFalse(server.unowned_shared())
        for h in (self.country, None):                                # a new account, and signed out
            have = self.library_rels(h)
            self.assertNotIn(rel, have)
            self.assertNotIn(self.rel("Opening"), have)
        self.assertEqual(self.library_rels(self.rap), {rel})
        # Taste genres come from the listener's own library.
        server.write_track_tags(MUSIC / rel, {"title": "Loud", "artists": ["Rap Star"], "album": "Big Album", "genre": "Trap Metal"})
        server.refresh_library_entry(rel)
        names = lambda h: {g["name"] for g in self.c.get("/api/taste/genres", headers=h).get_json()["genres"]}
        self.assertIn("Trap Metal", names(self.rap))
        self.assertNotIn("Trap Metal", names(self.country))

    def test_signing_out_ends_the_session(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        c = server.app.test_client()
        tok = c.post("/api/auth/login", json={"username": "rapfan", "password": "long-password-1"}).get_json()["token"]
        tree = lambda: c.get("/api/library/cache").get_json()["library"]
        rels = lambda: {t["rel_path"] for a in tree() for al in a["albums"] for t in al["tracks"]}
        self.assertIn(rel, rels())                                    # the session cookie alone is the account
        self.assertTrue(c.post("/api/auth/logout", headers={"X-Auth-Token": tok}).get_json()["ok"])
        self.assertNotIn(rel, rels())
        self.assertFalse(c.get("/api/user/sync", headers={"X-Auth-Token": tok}).get_json().get("authenticated", True))   # the token is gone too

    def test_the_daily_song_is_never_one_listeners_own(self):
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        day = date(2031, 1, 1)
        with server._db_lock: server.db().execute("DELETE FROM kv WHERE key = ?", ("daily:" + day.isoformat(),))
        self.addCleanup(lambda: server.db().execute("DELETE FROM kv WHERE key = ?", ("daily:" + day.isoformat(),)))
        self.assertIsNone(server.daily_pick(day))                     # nothing everyone has yet
        server.library_claim([rel], "countryfan")
        self.assertEqual(server.daily_pick(day)["rel"], rel)          # in two listeners' libraries

    def test_subsonic_apps_see_their_own_library(self):
        import hashlib
        rel = "Rap Star/Big Album/01 - Loud.flac"
        self.download_as("rapfan", rel)
        pw = self.c.post("/api/user/subsonic", json={"action": "create"}, headers=self.country).get_json()["password"]
        q = {"u": "countryfan", "t": hashlib.md5((pw + "s4").encode()).hexdigest(), "s": "s4", "v": "1.16.1", "c": "t", "f": "json"}
        songs = lambda: self.c.get("/rest/search3", query_string={**q, "query": "", "songCount": 50}).get_json()["subsonic-response"]["searchResult3"].get("song") or []
        self.assertEqual(songs(), [])
        server.library_claim([rel], "countryfan")
        self.assertEqual([s["path"] for s in songs()], [rel])

    def test_home_explore_is_new_and_random_music_from_outside(self):
        asked = []
        def search(q):
            asked.append(q)
            n = len(asked)
            return {"albums": [{"id": f"al{n}{i}", "title": f"Album {i}", "artist": "Someone", "rel": "Rap Star/secret.flac"} for i in range(4)],
                    "songs": [{"id": f"s{n}{i}", "title": f"Song {i}", "artists": ["Someone"], "rel": "Rap Star/secret.flac"} for i in range(3)]}
        server.LIBRARY_SOURCES["ownmock"] = {"pid": "test", "id": "ownmock", "name": "OwnMock", "search": search, "stream": lambda i: ("", {})}
        server.cfg_save({server.source_setting("ownmock"): True})
        d = self.c.get("/api/home/explore").get_json()               # signed out
        self.assertEqual([s["title"] for s in d["shelves"]][0], "New releases")
        self.assertEqual(len(d["shelves"]), 3)
        self.assertTrue(d["songs"])
        self.assertNotIn("secret.flac", str(d))                       # which songs the library has isn't shown
        self.assertTrue(any("new music" in q for q in asked))
        n = len(asked)
        self.c.get("/api/home/explore", headers=self.country)
        self.assertEqual(len(asked), n)                               # the same for everyone, for an hour
