"""Automated tests for the Axdio Colab AI plugin, engine, server routes, notebook, and zip package.

Runs cleanly with Python's standard library (`python3 -m unittest tests/test_colab_ai.py`)
without requiring Flask or third-party packages to be installed.
"""
from __future__ import annotations

import ast
import base64
import importlib.util
import json
import math
from pathlib import Path
import sys
import tempfile
import threading
import types
import unittest
import zipfile

ROOT = Path(__file__).resolve().parent.parent
COLAB_DIR = ROOT / "tools" / "colab-ai"
PLUGIN_DIR = COLAB_DIR / "plugin"
NOTEBOOK_PATH = COLAB_DIR / "axdio_colab_gpu.ipynb"
ZIP_PATH = COLAB_DIR / "colab-ai.zip"


def _load_engine():
    spec = importlib.util.spec_from_file_location("colab_ai_engine_test", PLUGIN_DIR / "engine.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


engine = _load_engine()


def _b64_vec(vals: list[float]) -> str:
    blob, _ = engine.pack_embedding(vals)
    return base64.b64encode(blob).decode("ascii")


def _sample_library() -> dict[str, dict]:
    return {
        "synth/night_drive.flac": {
            "title": "Night Drive",
            "artist": "Kavinsky",
            "album": "OutRun",
            "genre": "Synthwave",
            "year": "2013",
            "duration": 240,
        },
        "synth/neon_rain.flac": {
            "title": "Neon Rain",
            "artist": "Timecop1983",
            "album": "Night Drive",
            "genre": "Synthwave",
            "year": "2018",
            "duration": 225,
        },
        "synth/midnight_grid.flac": {
            "title": "Midnight Grid",
            "artist": "The Midnight",
            "album": "Endless Summer",
            "genre": "Synthwave",
            "year": "2016",
            "duration": 250,
        },
        "acoustic/sunday_coffee.mp3": {
            "title": "Sunday Coffee",
            "artist": "Iron & Wine",
            "album": "Our Endless Numbered Days",
            "genre": "Acoustic Folk",
            "year": "2004",
            "duration": 195,
        },
        "metal/iron_storm.flac": {
            "title": "Iron Storm",
            "artist": "Gojira",
            "album": "Magma",
            "genre": "Metal",
            "year": "2016",
            "duration": 260,
            "explicit": True,
        },
        "books/chapter1.m4b": {
            "title": "Chapter 1",
            "artist": "Author",
            "book": True,
            "duration": 1200,
        },
        "@ext/123": {
            "title": "External Song",
            "artist": "Someone",
            "duration": 180,
        },
    }


class TestColabEngine(unittest.TestCase):
    def test_vector_pack_unpack_and_cosine(self):
        b1, d1 = engine.pack_embedding([3.0, 4.0, 0.0])
        self.assertEqual(d1, 3)
        v1 = engine.unpack_embedding(b1)
        self.assertAlmostEqual(v1[0], 0.6, places=5)
        self.assertAlmostEqual(v1[1], 0.8, places=5)

        b2, _ = engine.decode_embedding_b64(base64.b64encode(b1).decode("ascii"))
        v2 = engine.unpack_embedding(b2)
        self.assertAlmostEqual(engine.cosine_sim(v1, v2), 1.0, places=5)

        b_orth, _ = engine.pack_embedding([0.0, 0.0, 5.0])
        self.assertAlmostEqual(engine.cosine_sim(v1, engine.unpack_embedding(b_orth)), 0.0, places=5)

    def test_bpm_harmonic_similarity(self):
        self.assertAlmostEqual(engine.bpm_similarity(120, 120), 1.0)
        # Half-time / double-time should be treated as close
        self.assertGreater(engine.bpm_similarity(128, 64), 0.95)
        self.assertLess(engine.bpm_similarity(85, 130), 0.2)

    def test_prompt_hints_extraction(self):
        hints = engine.extract_prompt_hints("45 min rainy 90s late-night drive around 105-115 bpm hidden gems")
        self.assertIn("late-night", hints["moods"])
        self.assertIn("melancholic", hints["moods"])
        self.assertEqual(hints["bpm_range"], (105.0, 115.0))
        self.assertEqual(hints["decades"], [1990])
        self.assertTrue(hints["unplayed_only"])
        self.assertEqual(hints["requested_count"], 13)

    def test_token_guard_lockout(self):
        guard = engine.TokenGuard(max_failures=3, lockout_seconds=60)
        ok, _ = guard.verify("1.2.3.4", "axc_secret", "axc_secret")
        self.assertTrue(ok)
        for _ in range(2):
            ok, msg = guard.verify("1.2.3.4", "wrong", "axc_secret")
            self.assertFalse(ok)
            self.assertIn("Invalid", msg)
        ok, msg = guard.verify("1.2.3.4", "wrong", "axc_secret")
        self.assertFalse(ok)
        self.assertIn("Locked out", msg)
        # Even the right token is blocked while locked out
        ok, msg = guard.verify("1.2.3.4", "axc_secret", "axc_secret")
        self.assertFalse(ok)
        self.assertIn("Too many", msg)

    def test_store_crud_and_similarity(self):
        with tempfile.TemporaryDirectory() as td:
            store = engine.ColabStore(Path(td) / "colab_ai.db")
            try:
                tok1 = store.get_or_create_token()
                self.assertTrue(tok1.startswith("axc_"))
                self.assertEqual(store.get_or_create_token(), tok1)
                tok2 = store.rotate_token()
                self.assertNotEqual(tok1, tok2)

                hb = store.record_heartbeat({
                    "gpu_name": "Tesla T4",
                    "vram_gb": 15.0,
                    "endpoint_url": "https://demo.trycloudflare.com/",
                    "llm_model": "qwen2.5:7b",
                    "capabilities": ["clap", "llm"],
                })
                self.assertTrue(hb["online"])
                self.assertEqual(hb["endpoint_url"], "https://demo.trycloudflare.com")
                self.assertTrue(store.worker_status()["online"])

                saved = store.upsert_batch([
                    {
                        "rel": "synth/night_drive.flac",
                        "mtime": 100.0,
                        "size": 5000,
                        "bpm": 106,
                        "musical_key": "A minor",
                        "energy": 0.55,
                        "moods": ["late-night", "electronic", "dreamy"],
                        "emb_model": "laion/larger_clap_music_and_speech",
                        "embedding_b64": _b64_vec([0.95, 0.25, 0.0, 0.0]),
                    },
                    {
                        "rel": "synth/neon_rain.flac",
                        "mtime": 101.0,
                        "size": 5100,
                        "bpm": 104,
                        "musical_key": "A minor",
                        "energy": 0.52,
                        "moods": ["late-night", "electronic", "melancholic"],
                        "emb_model": "laion/larger_clap_music_and_speech",
                        "embedding_b64": _b64_vec([0.94, 0.30, 0.05, 0.0]),
                    },
                    {
                        "rel": "acoustic/sunday_coffee.mp3",
                        "mtime": 102.0,
                        "size": 4200,
                        "bpm": 78,
                        "energy": 0.2,
                        "moods": ["acoustic", "chill"],
                        "emb_model": "laion/larger_clap_music_and_speech",
                        "embedding_b64": _b64_vec([0.0, 0.0, 0.99, 0.1]),
                    },
                    {
                        "rel": "metal/iron_storm.flac",
                        "mtime": 103.0,
                        "size": 6200,
                        "bpm": 168,
                        "energy": 0.95,
                        "moods": ["dark", "high-energy"],
                        "emb_model": "laion/larger_clap_music_and_speech",
                        "embedding_b64": _b64_vec([0.0, 0.0, 0.05, 0.99]),
                    },
                ])
                self.assertEqual(saved, 4)

                stats = store.stats(total_library=5)
                self.assertEqual(stats["indexed"], 4)
                self.assertEqual(stats["with_embeddings"], 4)
                self.assertEqual(stats["coverage_pct"], 80.0)

                lib = _sample_library()
                ai_map = store.all_tracks()

                sim = engine.find_similar_tracks(["synth/night_drive.flac"], lib, ai_map, limit=5, clean_mode=True)
                self.assertEqual(sim["engine"], "colab-embeddings")
                rels = [t["rel"] for t in sim["tracks"]]
                self.assertEqual(rels[0], "synth/neon_rain.flac")
                self.assertNotIn("metal/iron_storm.flac", rels)  # filtered by clean_mode
                self.assertNotIn("books/chapter1.m4b", rels)

                # Smart suggestions: deep-cuts excludes liked/played songs
                uctx = {
                    "liked_songs": ["synth/night_drive.flac"],
                    "history": [{"rel_path": "synth/night_drive.flac", "count": 8}],
                    "hidden": [],
                    "skips": {},
                    "clean_mode": False,
                    "taste_artists": ["Kavinsky"],
                }
                deep = engine.build_smart_suggestions(uctx, lib, ai_map, mode="deep-cuts", limit=10, rng_seed=42)
                deep_rels = [t["rel"] for t in deep["tracks"]]
                self.assertNotIn("synth/night_drive.flac", deep_rels)
                self.assertEqual(deep_rels[0], "synth/neon_rain.flac")

                # Prompt ranking with CLAP text query embedding targeting acoustic
                q_blob, _ = engine.pack_embedding([0.0, 0.0, 1.0, 0.0])
                q_vec = engine.unpack_embedding(q_blob)
                cands, _ = engine.rank_prompt_candidates("cozy acoustic sunday", lib, ai_map, query_embedding=q_vec, limit=10)
                self.assertEqual(cands[0]["rel"], "acoustic/sunday_coffee.mp3")

                # Parse LLM response (fenced JSON + hallucinated IDs + duplicate IDs)
                raw_llm = """```json
                {
                  "title": "Midnight Neon Cruise",
                  "description": "Dreamy synthwave built for empty highways.",
                  "picks": [
                    {"id": 1, "reason": "Warm acoustic intro contrast"},
                    {"id": 999, "reason": "Hallucinated ID should be dropped"},
                    {"id": 1, "reason": "Duplicate ID should be dropped"},
                    {"id": 2, "reason": "Matches nocturnal pulse"}
                  ]
                }
                ```"""
                parsed = engine.parse_llm_playlist_response(raw_llm, cands, target_count=5)
                self.assertIsNotNone(parsed)
                self.assertEqual(parsed["title"], "Midnight Neon Cruise")
                self.assertEqual(len(parsed["tracks"]), 2)
                self.assertEqual(parsed["tracks"][0]["reason"], "Warm acoustic intro contrast")

                # Disconnect & clear
                store.mark_disconnected()
                self.assertFalse(store.worker_status()["online"])
                self.assertEqual(store.clear_index(), 4)
                self.assertEqual(store.stats(5)["indexed"], 0)
            finally:
                store.close()


class TestColabServerRoutesMocked(unittest.TestCase):
    """Test server.py end-to-end by supplying minimal Flask & requests stand-ins."""

    def _load_server_with_mocks(self, mock_requests_post=None, mock_requests_get=None):
        req_state = {"headers": {}, "args": {}, "json": {}, "remote_addr": "127.0.0.1"}

        fake_flask = types.ModuleType("flask")

        class _Req:
            @property
            def headers(self):
                return req_state["headers"]

            @property
            def args(self):
                return req_state["args"]

            @property
            def remote_addr(self):
                return req_state["remote_addr"]

            def get_json(self, silent=True):
                return req_state["json"]

        fake_flask.request = _Req()
        fake_flask.jsonify = lambda obj: obj
        fake_flask.send_file = lambda path, conditional=True: {"sent_file": path}

        fake_requests = types.ModuleType("requests")

        class _ReqEx(Exception):
            pass

        class _Timeout(_ReqEx):
            pass

        fake_requests.RequestException = _ReqEx
        fake_requests.Timeout = _Timeout
        fake_requests.post = mock_requests_post or (lambda *a, **kw: (_ for _ in ()).throw(_ReqEx("offline")))
        fake_requests.get = mock_requests_get or (lambda *a, **kw: (_ for _ in ()).throw(_ReqEx("offline")))

        pkg = types.ModuleType("axdio_plugins_colab_ai_test")
        pkg.__path__ = [str(PLUGIN_DIR)]
        pkg.engine = engine

        saved_modules = {k: sys.modules.get(k) for k in ("flask", "requests", "axdio_plugins_colab_ai_test", "axdio_plugins_colab_ai_test.engine", "axdio_plugins_colab_ai_test.server")}
        sys.modules["flask"] = fake_flask
        sys.modules["requests"] = fake_requests
        sys.modules["axdio_plugins_colab_ai_test"] = pkg
        sys.modules["axdio_plugins_colab_ai_test.engine"] = engine

        try:
            spec = importlib.util.spec_from_file_location(
                "axdio_plugins_colab_ai_test.server",
                PLUGIN_DIR / "server.py",
            )
            srv = importlib.util.module_from_spec(spec)
            sys.modules["axdio_plugins_colab_ai_test.server"] = srv
            assert spec and spec.loader
            spec.loader.exec_module(srv)
            return srv, req_state, saved_modules
        except Exception:
            for k, v in saved_modules.items():
                if v is None:
                    sys.modules.pop(k, None)
                else:
                    sys.modules[k] = v
            raise

    def test_worker_flow_and_playlist_save(self):
        class _FakeResp:
            def __init__(self, payload, status=200):
                self._p = payload
                self.status_code = status
                self.ok = 200 <= status < 300

            def json(self):
                return self._p

        def fake_post(url, json=None, headers=None, timeout=10):
            if url.endswith("/embed-text"):
                return _FakeResp({"embedding_b64": _b64_vec([1.0, 0.0, 0.0, 0.0])})
            if url.endswith("/chat"):
                return _FakeResp({
                    "content": '{"title": "Neon GPU Mix", "description": "Curated on T4.", "picks": [{"id": 1, "reason": "Top CLAP synth match"}, {"id": 2, "reason": "Smooth nocturnal vibe"}]}'
                })
            return _FakeResp({}, status=404)

        def fake_get(url, headers=None, timeout=10):
            if url.endswith("/health"):
                return _FakeResp({"ok": True, "gpu_name": "Tesla T4", "vram_gb": 15.0, "llm_ready": True, "clap_ready": True})
            return _FakeResp({}, status=404)

        srv, req_state, saved_modules = self._load_server_with_mocks(fake_post, fake_get)
        try:
            with tempfile.TemporaryDirectory() as td:
                td_path = Path(td)
                music_dir = td_path / "music"
                (music_dir / "synth").mkdir(parents=True)
                (music_dir / "synth" / "night_drive.flac").write_bytes(b"fake-audio-1")
                (music_dir / "synth" / "neon_rain.flac").write_bytes(b"fake-audio-2")

                lib = {
                    "synth/night_drive.flac": _sample_library()["synth/night_drive.flac"],
                    "synth/neon_rain.flac": _sample_library()["synth/neon_rain.flac"],
                }
                users_store = {
                    "alice": {
                        "liked_songs": ["synth/night_drive.flac"],
                        "playlists": {},
                        "history": [{"rel_path": "synth/night_drive.flac", "count": 4}],
                        "skips": {},
                        "preferences": {"hidden": [], "clean_mode": False, "taste": {"artists": [{"name": "Kavinsky"}]}},
                    }
                }
                saved_users_calls = []

                class _Core:
                    users_lock = threading.Lock()
                    users_data = users_store

                    @staticmethod
                    def _profile_bucket(u):
                        return u, ""

                    @staticmethod
                    def save_users(u):
                        saved_users_calls.append(u)

                    @staticmethod
                    def resolve_safe_music_file(rel):
                        p = (music_dir / rel).resolve()
                        return str(p) if music_dir.resolve() in p.parents and p.is_file() else None

                    @staticmethod
                    def cfg():
                        return {"public_url": "https://music.example.test"}

                    @staticmethod
                    def base_url():
                        return "https://music.example.test"

                routes = {}
                events = {}
                settings_vals = {
                    "colab_ai_enabled": True,
                    "colab_ai_endpoint": "",
                    "colab_ai_use_live_llm": True,
                    "colab_ai_llm_model": "qwen2.5:7b",
                    "colab_ai_timeout": 30,
                    "colab_ai_max_playlist_tracks": 25,
                }

                class _FakeAPI:
                    data_dir = td_path / "data"
                    core = _Core()

                    def route(self, path, methods=("GET",), access="admin"):
                        def deco(fn):
                            routes[(access, path)] = fn
                            return fn
                        return deco

                    def web(self, path, methods=("GET",), access="public"):
                        def deco(fn):
                            routes[("web", path)] = fn
                            return fn
                        return deco

                    def on(self, ev):
                        def deco(fn):
                            events[ev] = fn
                            return fn
                        return deco

                    def library(self):
                        return lib

                    def setting(self, k, default=None):
                        return settings_vals.get(k, default)

                    def user(self):
                        return "alice"

                    def log(self, msg, level="info"):
                        pass

                srv.register(_FakeAPI())

                # 1. Admin status returns auto-generated worker token
                adm = routes[("admin", "status")]()
                token = adm["worker_token"]
                self.assertTrue(token.startswith("axc_"))

                # 2. Worker heartbeat rejects missing token and accepts valid Bearer token
                req_state["headers"] = {}
                req_state["json"] = {"gpu_name": "Tesla T4", "endpoint_url": "https://abc.trycloudflare.com"}
                denied = routes[("web", "worker/heartbeat")]()
                self.assertIsInstance(denied, tuple)
                self.assertEqual(denied[1], 401)

                req_state["headers"] = {"Authorization": f"Bearer {token}"}
                hb = routes[("web", "worker/heartbeat")]()
                self.assertTrue(hb["ok"])
                self.assertEqual(hb["worker"]["gpu_name"], "Tesla T4")

                # 3. Worker pending lists unindexed audio files
                req_state["args"] = {"limit": "10"}
                pend = routes[("web", "worker/pending")]()
                self.assertEqual(pend["pending_total"], 2)

                # 4. Worker ingests embeddings
                req_state["json"] = {
                    "tracks": [
                        {"rel": "synth/night_drive.flac", "mtime": pend["tracks"][0]["mtime"], "size": pend["tracks"][0]["size"],
                         "bpm": 106, "energy": 0.55, "moods": ["late-night"], "embedding_b64": _b64_vec([0.99, 0.1, 0, 0])},
                        {"rel": "synth/neon_rain.flac", "mtime": pend["tracks"][1]["mtime"], "size": pend["tracks"][1]["size"],
                         "bpm": 104, "energy": 0.52, "moods": ["late-night"], "embedding_b64": _b64_vec([0.98, 0.12, 0, 0])},
                    ]
                }
                ing = routes[("web", "worker/ingest")]()
                self.assertEqual(ing["saved"], 2)
                self.assertEqual(ing["index"]["coverage_pct"], 100.0)

                # 5. Live GPU playlist generation uses CLAP text + LLM mock
                req_state["json"] = {"prompt": "late night synthwave", "count": 5}
                gen = routes[("user", "playlist/generate")]()
                self.assertTrue(gen["used_live_llm"])
                self.assertTrue(gen["used_clap_text"])
                self.assertEqual(gen["title"], "Neon GPU Mix")
                self.assertEqual(len(gen["tracks"]), 2)

                # 6. Save playlist into Alice's real Axdio playlists
                req_state["json"] = {"name": "Neon GPU Mix", "tracks": [t["rel"] for t in gen["tracks"]]}
                saved_pl = routes[("user", "playlist/save")]()
                self.assertTrue(saved_pl["ok"])
                self.assertIn("Neon GPU Mix", users_store["alice"]["playlists"])
                self.assertEqual(saved_users_calls, ["alice"])

                # 7. Disconnect -> playlist generation falls back cleanly to local CPU index
                req_state["headers"] = {"Authorization": f"Bearer {token}"}
                routes[("web", "worker/disconnect")]()
                req_state["json"] = {"prompt": "late night synthwave", "count": 5}
                gen_off = routes[("user", "playlist/generate")]()
                self.assertFalse(gen_off["used_live_llm"])
                self.assertEqual(gen_off["engine"], "local-ai-index")
                self.assertEqual(len(gen_off["tracks"]), 2)

                srv.unregister()
        finally:
            for k, v in saved_modules.items():
                if v is None:
                    sys.modules.pop(k, None)
                else:
                    sys.modules[k] = v


class TestPackagingAndNotebook(unittest.TestCase):
    def test_manifest_conforms_to_axdio_schema(self):
        m = json.loads((PLUGIN_DIR / "axdio-plugin.json").read_text("utf-8"))
        self.assertEqual(m["id"], "colab-ai")
        self.assertEqual(m["api"], 2)
        for f in m["settings"]["fields"]:
            self.assertTrue(f["key"].startswith("colab_ai_"), f"Setting {f['key']} must start with colab_ai_")
        for script in m["app"]["scripts"] + m["app"]["styles"]:
            self.assertTrue((PLUGIN_DIR / "static" / script).is_file(), f"Missing static asset {script}")
        for pg in m["admin_pages"]:
            self.assertTrue((PLUGIN_DIR / "static" / pg["script"]).is_file(), f"Missing admin script {pg['script']}")

    def test_notebook_json_and_python_cells_valid(self):
        nb = json.loads(NOTEBOOK_PATH.read_text("utf-8"))
        self.assertEqual(nb["nbformat"], 4)
        self.assertEqual(nb["metadata"].get("accelerator"), "GPU")
        code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
        self.assertGreaterEqual(len(code_cells), 5)
        for idx, c in enumerate(code_cells):
            src = "".join(line for line in c["source"] if not line.lstrip().startswith("!"))
            ast.parse(src, filename=f"colab_cell_{idx}")

    def test_prebuilt_zip_matches_plugin_folder(self):
        self.assertTrue(ZIP_PATH.is_file(), "Run python3 tools/colab-ai/build_zip.py to build colab-ai.zip")
        with zipfile.ZipFile(ZIP_PATH, "r") as zf:
            names = set(zf.namelist())
        expected = {
            "colab-ai/axdio-plugin.json",
            "colab-ai/engine.py",
            "colab-ai/server.py",
            "colab-ai/static/colab-ai.js",
            "colab-ai/static/colab-ai.css",
            "colab-ai/static/admin/colab-ai-admin.js",
        }
        self.assertTrue(expected.issubset(names), f"Missing files in zip: {expected - names}")


if __name__ == "__main__":
    unittest.main()
