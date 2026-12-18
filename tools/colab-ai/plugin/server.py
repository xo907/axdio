"""Server half of the Axdio Colab AI plugin.

Exposes:
- Authenticated Colab GPU worker routes under /plugins/colab-ai/worker/* (Bearer token protected,
  compatible with private Axdio servers where require_login is enabled).
- Listener routes under /api/plugins/colab-ai/* for smart suggestions, sonic similarity,
  AI playlist generation (live Colab GPU LLM + CLAP text search, with automatic CPU fallback),
  and saving generated playlists straight into Axdio.
- Admin routes under /api/admin/plugins/colab-ai/* for GPU status, token management, live testing,
  and one-click index reset.
"""
from __future__ import annotations

import os
from pathlib import Path
import time
from typing import Any
from urllib.parse import urlparse

from flask import jsonify, request, send_file
import requests

from . import engine

_store: engine.ColabStore | None = None
_guard = engine.TokenGuard()


def unregister():
    global _store
    if _store is not None:
        _store.close()
        _store = None


def _client_ip() -> str:
    fwd = request.headers.get("X-Forwarded-For", "")
    if fwd:
        return fwd.split(",")[0].strip() or "unknown"
    return request.remote_addr or "unknown"


def _bearer_token() -> str:
    auth = request.headers.get("Authorization") or ""
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return (request.headers.get("X-Colab-Token") or "").strip()


def _valid_http_url(url: str) -> str:
    url = str(url or "").strip().rstrip("/")
    if not url:
        return ""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return ""
    return url


def _active_endpoint(api, store: engine.ColabStore) -> str:
    manual = _valid_http_url(api.setting("colab_ai_endpoint", ""))
    if manual:
        return manual
    st = store.worker_status()
    if st.get("online"):
        return _valid_http_url(st.get("endpoint_url", ""))
    return ""


def _read_user_context(api, username: str | None) -> dict[str, Any]:
    if not username:
        return {}
    core = api.core
    with core.users_lock:
        u = core.users_data.get(username)
        if not isinstance(u, dict):
            return {}
        bucket, _ = core._profile_bucket(u)
        prefs = bucket.get("preferences") or {}
        taste = prefs.get("taste") if isinstance(prefs.get("taste"), dict) else {}
        taste_artists = [a.get("name") for a in (taste.get("artists") or []) if isinstance(a, dict) and a.get("name")]
        return {
            "liked_songs": list(bucket.get("liked_songs") or []),
            "history": list(bucket.get("history") or []),
            "skips": dict(bucket.get("skips") or {}),
            "hidden": list(prefs.get("hidden") or []),
            "clean_mode": bool(prefs.get("clean_mode")),
            "taste_artists": taste_artists,
        }


def _file_stat(api, rel: str) -> tuple[float, int] | None:
    try:
        fp = api.core.resolve_safe_music_file(rel)
    except Exception:
        fp = None
    if not fp or not os.path.isfile(fp):
        return None
    try:
        st = os.stat(fp)
        return float(st.st_mtime), int(st.st_size)
    except OSError:
        return None


def _colab_post(endpoint: str, path: str, payload: dict[str, Any], token: str, timeout: float) -> tuple[dict[str, Any] | None, str]:
    url = f"{endpoint.rstrip('/')}/{path.lstrip('/')}"
    try:
        resp = requests.post(
            url,
            json=payload,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "User-Agent": "Axdio-Colab-AI/1.0",
            },
            timeout=timeout,
        )
        if resp.status_code == 401:
            return None, "Colab server rejected the worker token."
        if not resp.ok:
            return None, f"Colab GPU returned HTTP {resp.status_code}."
        data = resp.json()
        return (data if isinstance(data, dict) else None), ""
    except requests.Timeout:
        return None, "Timed out waiting for Colab GPU."
    except requests.RequestException as ex:
        return None, f"Could not reach Colab GPU: {ex}"
    except ValueError:
        return None, "Colab GPU returned invalid JSON."


def _colab_get(endpoint: str, path: str, token: str, timeout: float = 10.0) -> tuple[dict[str, Any] | None, str]:
    url = f"{endpoint.rstrip('/')}/{path.lstrip('/')}"
    try:
        resp = requests.get(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "User-Agent": "Axdio-Colab-AI/1.0",
            },
            timeout=timeout,
        )
        if resp.status_code == 401:
            return None, "Colab server rejected the worker token."
        if not resp.ok:
            return None, f"Colab GPU returned HTTP {resp.status_code}."
        data = resp.json()
        return (data if isinstance(data, dict) else None), ""
    except requests.RequestException as ex:
        return None, f"Could not reach Colab GPU: {ex}"
    except ValueError:
        return None, "Colab GPU returned invalid JSON."


def _library_track_count(library: dict[str, Any]) -> int:
    return sum(
        1
        for rel, meta in library.items()
        if isinstance(meta, dict) and not rel.startswith("@") and not meta.get("book") and not meta.get("podcast")
    )


def register(api):
    global _store
    unregister()
    store = engine.ColabStore(api.data_dir / "colab_ai.db")
    _store = store
    store.get_or_create_token()

    def require_worker():
        expected = store.get_or_create_token()
        ok, err = _guard.verify(_client_ip(), _bearer_token(), expected)
        if not ok:
            return jsonify({"error": err}), 401
        return None

    # Keep AI index clean when tracks are deleted from the library
    @api.on("library")
    def on_library_change(data):
        removed = data.get("removed") or []
        if removed:
            n = store.delete_tracks(list(removed))
            if n:
                api.log(f"Removed {n} deleted track(s) from AI index")

    # =========================================================================
    # Colab GPU Worker Endpoints (/plugins/colab-ai/worker/*)
    # Protected by Bearer token; bypasses require_login so private servers work.
    # =========================================================================
    @api.web("worker/heartbeat", methods=("POST",), access="public")
    def worker_heartbeat():
        denied = require_worker()
        if denied:
            return denied
        body = request.get_json(silent=True) or {}
        if not isinstance(body, dict):
            return jsonify({"error": "Send a JSON object."}), 400
        ep = _valid_http_url(body.get("endpoint_url", ""))
        body["endpoint_url"] = ep
        was_online = store.worker_status().get("online", False)
        status = store.record_heartbeat(body)
        if not was_online:
            gpu = status.get("gpu_name") or "Colab GPU"
            api.log(f"Connected to {gpu}" + (f" ({ep})" if ep else ""))
        lib = api.library() or {}
        return jsonify({
            "ok": True,
            "worker": status,
            "index": store.stats(_library_track_count(lib)),
            "llm_model": api.setting("colab_ai_llm_model", "qwen2.5:7b"),
        })

    @api.web("worker/disconnect", methods=("POST",), access="public")
    def worker_disconnect():
        denied = require_worker()
        if denied:
            return denied
        status = store.mark_disconnected()
        api.log("Colab GPU notebook disconnected cleanly")
        return jsonify({"ok": True, "worker": status})

    @api.web("worker/pending", methods=("GET",), access="public")
    def worker_pending():
        denied = require_worker()
        if denied:
            return denied
        limit = max(1, min(200, int(request.args.get("limit") or 50)))
        force = str(request.args.get("force") or "").lower() in ("1", "true", "yes")
        lib = api.library() or {}
        existing = {} if force else store.indexed_fingerprints()
        pending = []
        total_eligible = 0
        for rel, meta in lib.items():
            if not isinstance(meta, dict) or rel.startswith("@") or meta.get("book") or meta.get("podcast"):
                continue
            total_eligible += 1
            stat = _file_stat(api, rel)
            if not stat:
                continue
            mtime, size = stat
            prev = existing.get(rel)
            if prev and abs(prev[0] - mtime) < 1.0 and prev[1] == size:
                continue
            pending.append({
                "rel": rel,
                "title": str(meta.get("title") or Path(rel).stem),
                "artist": str(meta.get("artist") or "Unknown Artist"),
                "album": str(meta.get("album") or ""),
                "genre": str(meta.get("genre") or ""),
                "duration": float(meta.get("duration") or 0),
                "mtime": mtime,
                "size": size,
            })
        return jsonify({
            "pending_total": len(pending),
            "library_total": total_eligible,
            "indexed_total": len(existing),
            "tracks": pending[:limit],
        })

    @api.web("worker/audio", methods=("GET",), access="public")
    def worker_audio():
        denied = require_worker()
        if denied:
            return denied
        rel = str(request.args.get("rel") or "").strip()
        if not rel:
            return jsonify({"error": "Missing rel parameter."}), 400
        fp = api.core.resolve_safe_music_file(rel)
        if not fp or not os.path.isfile(fp):
            return jsonify({"error": "Audio file not found."}), 404
        return send_file(fp, conditional=True)

    @api.web("worker/ingest", methods=("POST",), access="public")
    def worker_ingest():
        denied = require_worker()
        if denied:
            return denied
        body = request.get_json(silent=True) or {}
        tracks = body.get("tracks") if isinstance(body, dict) else None
        if not isinstance(tracks, list):
            return jsonify({"error": "Send {\"tracks\": [...]}."}), 400
        if len(tracks) > 200:
            return jsonify({"error": "Send at most 200 tracks per batch."}), 400
        saved = store.upsert_batch(tracks)
        st = store.worker_status()
        if saved:
            store.record_heartbeat({
                "state": "indexing",
                "indexed_this_session": int(st.get("indexed_this_session") or 0) + saved,
            })
        lib = api.library() or {}
        return jsonify({
            "ok": True,
            "saved": saved,
            "index": store.stats(_library_track_count(lib)),
        })

    # =========================================================================
    # Listener Player Endpoints (/api/plugins/colab-ai/*)
    # =========================================================================
    @api.route("status", methods=("GET",), access="user")
    def user_status():
        lib = api.library() or {}
        w = store.worker_status()
        endpoint = _active_endpoint(api, store)
        return jsonify({
            "enabled": bool(api.setting("colab_ai_enabled", True)),
            "online": bool(endpoint),
            "gpu_name": w.get("gpu_name") or ("Google Colab GPU" if endpoint else ""),
            "vram_gb": w.get("vram_gb") or 0,
            "llm_available": bool(endpoint and api.setting("colab_ai_use_live_llm", True)),
            "llm_model": w.get("llm_model") or api.setting("colab_ai_llm_model", "qwen2.5:7b"),
            "capabilities": w.get("capabilities") or [],
            "last_seen": w.get("last_seen") or 0,
            "index": store.stats(_library_track_count(lib)),
            "default_count": int(api.setting("colab_ai_max_playlist_tracks", 25)),
        })

    @api.route("suggestions", methods=("GET",), access="user")
    def user_suggestions():
        if not api.setting("colab_ai_enabled", True):
            return jsonify({"error": "Colab AI is currently turned off by the server admin."}), 403
        mode = str(request.args.get("mode") or "for-you").strip().lower()
        if mode not in ("for-you", "deep-cuts", "flow"):
            mode = "for-you"
        limit = max(5, min(60, int(request.args.get("limit") or 24)))
        seed = str(request.args.get("seed") or "").strip() or None
        lib = api.library() or {}
        ai_map = store.all_tracks()
        uctx = _read_user_context(api, api.user())
        result = engine.build_smart_suggestions(uctx, lib, ai_map, mode=mode, seed_rel=seed, limit=limit)
        result["index"] = store.stats(_library_track_count(lib))
        return jsonify(result)

    @api.route("similar", methods=("GET",), access="user")
    def user_similar():
        if not api.setting("colab_ai_enabled", True):
            return jsonify({"error": "Colab AI is currently turned off by the server admin."}), 403
        rel = str(request.args.get("rel") or "").strip()
        limit = max(5, min(50, int(request.args.get("limit") or 20)))
        lib = api.library() or {}
        if not rel or rel not in lib:
            return jsonify({"error": "That song wasn't found in the library."}), 404
        ai_map = store.all_tracks()
        uctx = _read_user_context(api, api.user())
        res = engine.find_similar_tracks(
            [rel],
            lib,
            ai_map,
            limit=limit,
            hidden=set(uctx.get("hidden") or []),
            clean_mode=bool(uctx.get("clean_mode")),
        )
        seed_meta = lib[rel]
        seed_ai = ai_map.get(rel)
        res["seed"] = {
            "rel": rel,
            "title": str(seed_meta.get("title") or Path(rel).stem),
            "artist": str(seed_meta.get("artist") or "Unknown Artist"),
            "bpm": round(float(seed_ai["bpm"])) if seed_ai and seed_ai.get("bpm") else None,
            "moods": list(seed_ai.get("moods") or [])[:4] if seed_ai else [],
            "indexed": bool(seed_ai),
        }
        return jsonify(res)

    @api.route("playlist/generate", methods=("POST",), access="user")
    def user_generate_playlist():
        if not api.setting("colab_ai_enabled", True):
            return jsonify({"error": "Colab AI is currently turned off by the server admin."}), 403
        body = request.get_json(silent=True) or {}
        prompt = str(body.get("prompt") or "").strip()
        if not prompt or len(prompt) < 2:
            return jsonify({"error": "Describe the playlist or mood you want."}), 400
        if len(prompt) > 400:
            prompt = prompt[:400]

        default_cnt = int(api.setting("colab_ai_max_playlist_tracks", 25))
        requested = body.get("count")
        include_taste = bool(body.get("include_taste", True))

        lib = api.library() or {}
        ai_map = store.all_tracks()
        uctx = _read_user_context(api, api.user())
        endpoint = _active_endpoint(api, store)
        token = store.get_or_create_token()
        timeout = max(5.0, min(180.0, float(api.setting("colab_ai_timeout", 45))))

        # Step 1: If Colab GPU is online, ask it for a live CLAP text embedding of the prompt
        query_emb = None
        used_clap_text = False
        colab_note = ""
        if endpoint:
            emb_res, emb_err = _colab_post(endpoint, "/embed-text", {"text": prompt}, token, min(timeout, 15.0))
            if emb_res:
                if emb_res.get("embedding_b64"):
                    blob, _ = engine.decode_embedding_b64(emb_res["embedding_b64"])
                    query_emb = engine.unpack_embedding(blob)
                elif isinstance(emb_res.get("embedding"), list):
                    blob, _ = engine.pack_embedding(emb_res["embedding"])
                    query_emb = engine.unpack_embedding(blob)
                used_clap_text = query_emb is not None
            elif emb_err:
                colab_note = emb_err

        # Step 2: Pre-rank top candidate songs from the library
        candidates, hints = engine.rank_prompt_candidates(
            prompt,
            lib,
            ai_map,
            query_embedding=query_emb,
            user_ctx=uctx,
            include_taste=include_taste,
            limit=65,
        )
        if not candidates:
            return jsonify({"error": "No matching songs were found in your library."}), 404

        target_count = (
            max(5, min(100, int(requested)))
            if isinstance(requested, (int, float)) and int(requested) > 0
            else (hints.get("requested_count") or default_cnt)
        )
        target_count = min(target_count, len(candidates))

        # Step 3: If Colab LLM is online & enabled, let the GPU LLM curate & explain the playlist
        use_llm = bool(endpoint and api.setting("colab_ai_use_live_llm", True))
        if use_llm:
            taste_summary = ""
            if include_taste and uctx.get("taste_artists"):
                taste_summary = "Favorite artists include: " + ", ".join(uctx["taste_artists"][:8])
            messages = engine.build_llm_messages(prompt, candidates, target_count, user_summary=taste_summary)
            model = str(api.setting("colab_ai_llm_model", "qwen2.5:7b") or "qwen2.5:7b").strip()
            chat_res, chat_err = _colab_post(
                endpoint,
                "/chat",
                {"model": model, "messages": messages, "temperature": 0.45},
                token,
                timeout,
            )
            if chat_res and chat_res.get("content"):
                parsed = engine.parse_llm_playlist_response(
                    chat_res["content"],
                    candidates,
                    target_count,
                    fallback_title=engine.make_fallback_title(prompt),
                )
                if parsed and parsed["tracks"]:
                    return jsonify({
                        "title": parsed["title"],
                        "description": parsed["description"] or f"Curated on Colab GPU for \"{prompt}\".",
                        "tracks": parsed["tracks"],
                        "engine": "colab-gpu-llm" + ("+clap" if used_clap_text else ""),
                        "gpu_name": store.worker_status().get("gpu_name") or "Google Colab GPU",
                        "used_live_llm": True,
                        "used_clap_text": used_clap_text,
                        "note": "",
                    })
            if chat_err:
                colab_note = chat_err

        # Step 4: Automatic local CPU fallback (uses Colab-computed index when available!)
        indexed_hits = sum(1 for c in candidates[:target_count] if (c.get("ai") or {}).get("indexed"))
        fallback_engine = "colab-clap-text" if used_clap_text else ("local-ai-index" if indexed_hits else "metadata-fallback")
        if colab_note:
            note = f"Colab live LLM wasn't reached ({colab_note}) — built locally instead."
        elif not endpoint:
            note = "Colab GPU is offline — built instantly on CPU using your saved AI index." if indexed_hits else "Colab GPU is offline and library isn't indexed yet — matched using library tags."
        else:
            note = ""

        return jsonify({
            "title": engine.make_fallback_title(prompt),
            "description": f"Smart mix matched from your library for \"{prompt}\".",
            "tracks": candidates[:target_count],
            "engine": fallback_engine,
            "gpu_name": store.worker_status().get("gpu_name") or "",
            "used_live_llm": False,
            "used_clap_text": used_clap_text,
            "note": note,
        })

    @api.route("playlist/save", methods=("POST",), access="user")
    def user_save_playlist():
        user = api.user()
        if not user:
            return jsonify({"error": "Sign in to save playlists."}), 401
        body = request.get_json(silent=True) or {}
        name = str(body.get("name") or "").strip()[:100]
        raw_tracks = body.get("tracks")
        if not name:
            return jsonify({"error": "Give the playlist a name."}), 400
        if not isinstance(raw_tracks, list) or not raw_tracks:
            return jsonify({"error": "Add at least one song to save."}), 400

        lib = api.library() or {}
        rels = []
        seen = set()
        for r in raw_tracks:
            rs = str(r or "").strip()
            if rs and rs in lib and rs not in seen:
                seen.add(rs)
                rels.append(rs)
        if not rels:
            return jsonify({"error": "None of those songs are in the library."}), 400

        core = api.core
        with core.users_lock:
            u = core.users_data.get(user)
            if not isinstance(u, dict):
                return jsonify({"error": "Account not found."}), 404
            bucket, _ = core._profile_bucket(u)
            pls = bucket.setdefault("playlists", {})
            # Avoid silently clobbering an existing playlist unless overwrite=True
            final_name = name
            if final_name in pls and not body.get("overwrite"):
                n = 2
                while f"{name} ({n})" in pls and n < 50:
                    n += 1
                final_name = f"{name} ({n})"[:100]
            pls[final_name] = rels
            core.save_users(user)

        return jsonify({"ok": True, "name": final_name, "count": len(rels)})

    # =========================================================================
    # Admin Endpoints (/api/admin/plugins/colab-ai/*)
    # =========================================================================
    @api.route("status", methods=("GET",), access="admin")
    def admin_status():
        lib = api.library() or {}
        w = store.worker_status()
        manual_ep = _valid_http_url(api.setting("colab_ai_endpoint", ""))
        active_ep = _active_endpoint(api, store)
        core = api.core
        server_url = (core.cfg().get("public_url") or core.base_url() or "").rstrip("/")
        return jsonify({
            "enabled": bool(api.setting("colab_ai_enabled", True)),
            "worker": w,
            "active_endpoint": active_ep,
            "manual_endpoint": manual_ep,
            "worker_token": store.get_or_create_token(),
            "server_url": server_url,
            "index": store.stats(_library_track_count(lib)),
            "db_bytes": store.db_path.stat().st_size if store.db_path.is_file() else 0,
            "llm_model": api.setting("colab_ai_llm_model", "qwen2.5:7b"),
        })

    @api.route("test", methods=("POST",), access="admin")
    def admin_test():
        endpoint = _active_endpoint(api, store)
        if not endpoint:
            return jsonify({"ok": False, "error": "No active Colab tunnel URL yet. Start the Colab notebook or paste its tunnel URL in Settings."}), 400
        token = store.get_or_create_token()
        t0 = time.monotonic()
        health, err = _colab_get(endpoint, "/health", token, timeout=12.0)
        latency_ms = int((time.monotonic() - t0) * 1000)
        if not health:
            return jsonify({"ok": False, "error": err or "Colab GPU health check failed.", "latency_ms": latency_ms}), 502
        store.record_heartbeat({
            "gpu_name": health.get("gpu_name") or "Google Colab GPU",
            "vram_gb": health.get("vram_gb") or 0,
            "endpoint_url": endpoint,
            "llm_model": health.get("llm_model") or api.setting("colab_ai_llm_model", "qwen2.5:7b"),
            "clap_model": health.get("clap_model") or "",
            "capabilities": health.get("capabilities") or [],
            "state": "ready",
        })
        return jsonify({
            "ok": True,
            "latency_ms": latency_ms,
            "health": health,
            "endpoint": endpoint,
        })

    @api.route("token/rotate", methods=("POST",), access="admin")
    def admin_rotate_token():
        tok = store.rotate_token()
        api.log("Rotated Colab worker token")
        return jsonify({"ok": True, "worker_token": tok})

    @api.route("index/clear", methods=("POST",), access="admin")
    def admin_clear_index():
        removed = store.clear_index()
        api.log(f"Cleared Colab AI index ({removed} track(s))")
        return jsonify({"ok": True, "removed": removed})

    @api.route("endpoint/clear", methods=("POST",), access="admin")
    def admin_clear_endpoint():
        store.mark_disconnected()
        return jsonify({"ok": True})
