"""Each listener's own library: songs a listener brings in are theirs, not everyone's (see EACH LISTENER'S OWN LIBRARY
in server.py). Uses test_server's throwaway music folder and config."""
import shutil, unittest

from test_server import Base, server, MUSIC


class TestOwnLibraries(Base):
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
        # Without a source that can Get songs, music nobody owns is everyone's again (else nobody could reach it).
        server.LIBRARY_SOURCES.pop("ownmock", None)
        self.assertTrue(server.unowned_shared())
        self.c.post("/api/user/sync", json={"liked_songs": []}, headers=self.country)
        self.settings(library_unowned_shared=True)


if __name__ == "__main__":
    unittest.main()
