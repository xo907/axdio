"""The new planet's network (/api/party/<id>/roam, /api/party/look2): bodies, events, shared things, limits, and what
stays over a restart. Uses test_server's throwaway music folder and config."""
import time, unittest

from test_keep import _Keep
from test_server import server


class Roam(_Keep):
    def clear(self):
        super().clear()
        server._roam_spots.clear()
        server._roam_busy[:] = [0.0, 0.0]
        server._roam_cpu[:] = [time.time(), time.process_time(), 0.0]

    def s(self, x=0.0, z=0.0, h=0, f=0, m=0, u=0, w=0, run=0, at=None):
        """A body x and z metres from the town's middle."""
        a, b = x / 600, z / 600
        n = (1 + a * a + b * b) ** .5
        return [round(a / n * 1e6), round(1e6 / n), round(b / n * 1e6), h, f, m, u, w, at if at is not None else int(time.time() * 1000), run]

    def roam(self, h, want=200, pid=None, **d):
        """A call as a page makes it: it goes on from the last answer (n), as the same visit (y)."""
        me = self.__dict__.setdefault("pages", {}).setdefault(h["X-Auth-Token"], {"y": int(time.time() * 1000)})
        if d.pop("anew", False): me.clear(); me["y"] = int(time.time() * 1000)
        r = self.c.post(f"/api/party/{pid or self.pid}/roam", json={**me, **d}, headers=h)
        self.assertEqual(r.status_code, want, r.get_data(as_text=True))
        v = r.get_json()
        if want == 200 and "n" in v: me["n"] = v["n"]
        return v

    def test_a_busy_server_asks_for_less(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s(0, 0)); v = self.roam(b, s=self.s(5, 0), a=["wave", 1])
        self.assertEqual(v["wait"], 125)
        server._roam_cpu[2] = 2 * server.ROAM_SHARE
        self.assertEqual(self.roam(b, s=self.s(5, 0), a=["wave", 1])["wait"], 250)

    def test_two_people_see_each_other(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        v = self.roam(a, s=self.s(0, 0))
        self.assertEqual((v["who"], v.get("p"), v["wait"]), (["roam_a"], None, 5000))
        v = self.roam(b, s=self.s(5, 0, f=900), a=["wave", 12.5], i="town.3", o="hold:lantern", c="chess")
        self.assertEqual(v["who"], ["roam_a", "roam_b"])
        self.assertEqual(list(v["p"]), ["roam_a"])
        self.assertEqual(v["wait"], 125)
        self.shift += .2
        v = self.roam(a, s=self.s(1, 0, u=140, run=200))
        self.assertEqual({k: x for k, x in v["p"]["roam_b"].items() if k != "s"}, {"a": ["wave", 12.5], "i": "town.3", "o": "hold:lantern", "c": "chess"})
        self.assertEqual(v["p"]["roam_b"]["s"][3:8], [0, 900, 0, 0, 0])
        self.shift += .2
        self.assertEqual(self.roam(b)["p"]["roam_a"]["s"][6], 140)
        self.shift += .2
        self.assertNotIn("p", self.roam(b))                    # nobody moved
        self.assertEqual(self.view(a)["planet"], ["roam_a", "roam_b"])
        self.assertEqual(self.roam(b, bye=True), {"left": True})
        self.shift += .2
        self.assertEqual(self.roam(a)["who"], ["roam_a"])
        self.assertEqual(self.view(a)["planet"], ["roam_a"])

    def test_a_late_call_after_goodbye_doesnt_bring_them_back(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(2))
        self.roam(b, bye=True)
        self.assertEqual(self.roam(b, s=self.s(2)), {"left": True})
        self.assertEqual(self.view(a)["planet"], ["roam_a"])
        self.shift += 1
        self.assertIn("who", self.roam(b, anew=True, s=self.s(2)))
        self.assertEqual(self.view(a)["planet"], ["roam_a", "roam_b"])

    def test_the_newest_page_has_the_body(self):
        _, (a,) = self.party("roam_a")
        old = {"y": 1000, "s": self.s(1)}
        self.c.post(f"/api/party/{self.pid}/roam", json=old, headers=a)
        self.c.post(f"/api/party/{self.pid}/roam", json={"y": 2000, "s": self.s(9)}, headers=a)
        self.assertTrue(self.c.post(f"/api/party/{self.pid}/roam", json=old, headers=a).get_json()["other"])
        self.c.post(f"/api/party/{self.pid}/roam", json={"y": 1000, "bye": True}, headers=a)
        self.assertEqual(self.view(a)["planet"], ["roam_a"])   # the old page closing takes nothing away
        self.assertEqual(server._parties[self.pid]["roam"].who["roam_a"].s[0], self.s(9)[0])

    def test_how_often_depends_on_how_far(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        def news(metres, seconds=6.0, step=.125):
            self.roam(a, s=self.s(0, 0)); self.roam(b, s=self.s(metres, 0)); n = 0
            for i in range(int(seconds / step)):
                self.shift += step
                self.roam(b, s=self.s(metres, i / 10, u=80, run=1000))
                n += "p" in self.roam(a)
            return n / seconds
        self.assertGreater(news(30), 7)
        self.assertTrue(2 < news(150) < 4, news(150))
        self.assertLess(news(900), 1)
        self.assertEqual(self.roam(a)["wait"], 2000)

    def test_events_come_once_and_a_repeated_call_does_nothing_twice(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(2))
        call = dict(q=1, e=[["five", {"to": "roam_b"}], ["Bad Kind", 1], ["big", "x" * 700]], t={"p:x": 1}, x={"p:y": [0, "mine"], "p:z": [7, 1]})
        v = self.roam(a, **call)
        self.assertEqual(v["lost"], {"p:z": [0, None, "", 0]})
        self.assertEqual({k: x[1] for k, x in v["t"].items()}, {"p:x": 1, "p:y": "mine"})
        self.assertNotIn("e", v)                               # not one's own
        again = self.roam(a, **call)
        self.assertEqual(again["lost"], v["lost"])
        got = self.roam(b)
        self.assertEqual([e[1:4] for e in got["e"]], [["roam_a", "five", {"to": "roam_b"}]])
        self.assertEqual({k: x[1:3] for k, x in got["t"].items()}, {"p:x": [1, "roam_a"], "p:y": ["mine", "roam_a"]})
        self.assertNotIn("e", self.roam(b))
        c = self.user("roam_c"); self.post("/api/party/join", c, code=self.code)
        v = self.roam(c, s=self.s(4))
        self.assertNotIn("e", v)                               # who comes now hears nothing from before
        self.assertEqual((v["all"], len(v["t"])), (1, 2))

    def test_only_one_can_claim_a_thing(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(2))
        v = self.roam(a, q=1, x={"p:seat": [0, "a"]}); n = v["t"]["p:seat"][0]
        self.assertNotIn("lost", v)
        self.assertEqual(self.roam(b, q=1, x={"p:seat": [0, "b"]})["lost"]["p:seat"][:3], [n, "a", "roam_a"])
        v = self.roam(b, q=2, x={"p:seat": [n, None]})
        self.assertEqual(v["t"]["p:seat"][1], None)
        self.assertEqual(self.roam(b, q=3, x={"p:seat": [0, "b"]})["t"]["p:seat"][1], "b")
        self.assertEqual(self.roam(a)["t"]["p:seat"][1], "b")

    def test_limits(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        v = self.roam(a, q=1, s=self.s(), t={"x:y": 1, "p:" + "k" * 39: 1, "p:ok": "x" * 3000, "p:sp ace": 1, "p:fine": [1, {"a": None}]})
        self.assertEqual({k: x[1] for k, x in v["t"].items()}, {"p:fine": [1, {"a": None}]})
        self.assertIn("p:ok", v["lost"])
        r = server._parties[self.pid]["roam"]
        for q in range(2, 40):
            self.shift += 10
            self.roam(a, q=q, t={f"p:{q}.{i}": "x" * 1000 for i in range(12)})
        self.assertLessEqual(len([1 for x in r.things.values() if x[1] is not None]), server.ROAM_THINGS)
        self.assertLessEqual(r.size, server.ROAM_SIZE)
        self.assertEqual(r.size, sum(len(x[1]) for x in r.things.values() if x[1]))
        self.assertEqual(self.c.post(f"/api/party/{self.pid}/roam", data=b"{" + b" " * 70000 + b"}", headers=a, content_type="application/json").status_code, 413)
        for bad in ([1, 2], [0] * 10, ["a"] * 10, None, self.s()[:3] + [10 ** 9] + self.s()[4:], [1.5] + self.s()[1:]):
            self.roam(b, s=bad); self.shift += .1
        self.assertIsNone(r.who["roam_b"].now)                 # nothing of that is a place
        self.assertEqual([self.roam(b, 200) and 1 for _ in range(10)], [1] * 10)
        codes = [self.c.post(f"/api/party/{self.pid}/roam", json={"y": 1}, headers=b).status_code for _ in range(1)]
        self.assertEqual(codes, [200])
        codes = [self.c.post(f"/api/party/{self.pid}/roam", json=self.pages[b["X-Auth-Token"]], headers=b).status_code for _ in range(40)]
        self.assertIn(429, codes)

    def test_new_pages_are_limited_too(self):
        _, (a,) = self.party("roam_a")
        go = lambda y: self.c.post(f"/api/party/{self.pid}/roam", json={"y": y, "s": self.s()}, headers=a).status_code
        codes = [go(y) for y in range(1, 101)]
        self.assertEqual((codes[:20], set(codes[20:])), ([200] * 20, {429}))
        self.shift += 61
        self.assertEqual(go(101), 200)

    def test_a_seat_at_a_table_waits_a_moment(self):
        pid, (a, b) = self.party("roam_a", "roam_b")
        there = lambda h: self.view(h)["games"]["chess"]["u"]
        self.post(f"/api/party/{pid}/game", a, 409, t="chess", op="join")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(2))
        self.post(f"/api/party/{pid}/game", a, t="chess", op="join", side=0); self.post(f"/api/party/{pid}/game", b, t="chess", op="join", side=1)
        self.assertEqual(there(a), ["roam_a", "roam_b"])
        self.restart(away=2)
        self.assertEqual(there(a), ["roam_a", "roam_b"])
        self.roam(a, bye=True); self.shift += 8; self.roam(b)   # the page is loaded again
        server.party_sweep(time.time())
        self.roam(a, anew=True, s=self.s()); self.shift += 15; self.roam(b); self.roam(a); self.shift += 15; self.roam(b); self.roam(a)
        server.party_sweep(time.time())
        self.assertEqual(there(a), ["roam_a", "roam_b"])
        self.roam(a, bye=True); self.shift += 15; self.roam(b); self.shift += 16; self.roam(b)
        server.party_sweep(time.time())
        self.assertEqual(there(b), [None, "roam_b"])

    def test_a_clock_set_back(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(5))
        self.shift -= 7200
        for i in range(12):
            self.shift += .2
            self.assertIn("wait", self.roam(a, q=i, e=[["wave", 1]], s=self.s(i)))

    def test_a_guests_place_goes_with_them(self):
        _, (a,) = self.party("roam_a")
        me, u = self.guest("Gina")
        self.roam(a, s=self.s()); self.roam(me, s=self.s(3))
        spots = server._parties[self.pid]["roam"].spots
        self.roam(me, bye=True)
        self.assertIn(u, spots)                                # still in the party: comes back to where they stood
        self.shift += 1; self.pages.clear(); self.roam(me, s=self.s(3))
        self.post(f"/api/party/{self.pid}", me, op="leave")
        self.assertNotIn(u, spots)

    def test_a_link_doesnt_lead_to_the_new_planet_by_itself(self):
        _, (a,) = self.party("roam_a")
        page = lambda q="": self.c.get(f"/party/{self.code}{q}").get_data(as_text=True)
        self.roam(a, s=self.s())
        self.assertNotIn("planet=1", page())
        self.assertIn("planet=next", page("?planet=next"))
        self.land(a, (1, 0, 0))
        self.assertIn("planet=1", page())

    def test_only_for_who_is_in_the_party(self):
        pid, (a,) = self.party("roam_a")
        c = self.user("roam_c")
        self.assertTrue(self.roam(c, 410)["gone"])
        self.settings(party_planet=False)
        self.assertTrue(self.roam(a, 403)["disabled"])

    def test_gone_without_a_word(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s()); self.roam(b, s=self.s(12.5, -3, h=250, f=450))
        self.shift += 15; self.roam(a); self.shift += 8
        server.party_sweep(time.time())
        self.assertEqual(self.roam(a)["who"], ["roam_a"])
        server._roam_spots_write()
        spot = self.get("/api/party/look2", b)["spot"]
        self.assertEqual(spot["h"], 2.5)
        self.assertAlmostEqual(spot["d"][0] * 600, 12.5, 1)
        self.assertAlmostEqual(sum(p * q for p, q in zip(spot["d"], spot["f"])), 0, 5)
        self.assertEqual(server.planet_saves("roam_b")["spot"]["data"], spot)
        self.assertIn("who", self.roam(b, s=self.s()))          # the same page wakes up again

    def test_over_a_restart(self):
        pid, (a, b) = self.party("roam_a", "roam_b")
        self.roam(a, s=self.s(1), o="carry:nest"); self.roam(b, s=self.s(3))
        self.roam(a, q=1, t={"p:tree": {"n": 3}, "d:day": True, "p:gone": 1}); v = self.roam(b, q=1, t={"p:gone": None}); had = self.roam(a)["n"]
        self.restart(away=3)
        v = self.roam(b, s=self.s(3))
        self.assertGreater(v["n"], had)
        self.assertEqual(sorted(v["who"]), ["roam_a", "roam_b"])
        self.assertEqual(v["p"]["roam_a"]["o"], "carry:nest")
        self.assertEqual((v["all"], {k: x[1:3] for k, x in v["t"].items()}), (1, {"p:tree": [{"n": 3}, "roam_a"], "d:day": [True, "roam_a"]}))
        # Killed, with the last seconds lost: whoever has newer numbers than the server gets all things as they are here.
        self.roam(a, q=2, t={"p:tree": {"n": 4}}); self.roam(b)
        self.restart(away=1, save=False)
        v = self.roam(b)
        self.assertEqual((v["all"], v["t"]["p:tree"][1]), (1, {"n": 3}))

    def test_a_day_ends(self):
        _, (a,) = self.party("roam_a")
        self.roam(a, q=1, s=self.s(), t={"p:x": 1, "d:x": 1})
        server._parties[self.pid]["roam"].day = "20200101"
        server.party_sweep(time.time())
        self.assertEqual({k: x[1] for k, x in self.roam(a)["t"].items()}, {"d:x": None})
        self.shift += 200; self.roam(a)
        server.party_sweep(time.time())
        self.assertEqual(sorted(server._parties[self.pid]["roam"].things), ["p:x"])

    def test_looks(self):
        _, (a, b) = self.party("roam_a", "roam_b")
        look = {"v": 2, "kind": "cat", "fur": ["#6b4a35", "#c79a6b"], "build": {"tall": .5, "belly": -1}, "wear": {"top": {"id": "tee", "c": ["#f3ead8"], "p": 1}, "hat": None}}
        self.assertEqual(self.get("/api/party/look2", a), {"look": None, "old": None, "spot": None})
        self.post("/api/party/look", a, look={"kind": 3, "skin": 1})
        self.assertEqual(self.post("/api/party/look2", a, look=look), {"look": look, "old": {"kind": 3, "skin": 1}, "spot": None})
        self.roam(a, s=self.s())
        self.assertEqual(self.roam(b, s=self.s(1))["looks"], {"roam_a": [look, {"kind": 3, "skin": 1}]})
        self.assertNotIn("looks", self.roam(b))
        self.post("/api/party/look2", a, look={**look, "kind": "fox"}, old={"kind": 4})
        self.assertEqual(self.roam(b)["looks"]["roam_a"][0]["kind"], "fox")
        self.assertEqual(self.get("/api/party/look2", a)["old"], {"kind": 4})
        for bad in ({"kind": "cat"}, {**look, "kind": "two words"}, {**look, "x": "<b>"}, {**look, "n": 1e9}, {**look, "l": list(range(99))}, {**look, "a b": 1}, {**look, "d": [[[[[[1]]]]]]}, "cat", None, [look],
                    {"v": 2, **{f"k{i}": {f"n{j}": "abcdefghijklmnop" for j in range(20)} for i in range(18)}}):
            self.post("/api/party/look2", a, 400, look=bad)
        self.assertEqual(self.get("/api/party/look2", a)["look"]["kind"], "fox")


if __name__ == "__main__":
    unittest.main()
