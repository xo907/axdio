"""Pure-Python AI storage, sonic similarity, and playlist curation engine for Axdio Colab AI.

Zero external dependencies: stores compact L2-normalized float32 embeddings and audio features
(BPM, musical key, energy, valence, danceability, moods) inside its own SQLite database in
the plugin's data folder (`config/plugins/data/colab-ai/colab_ai.db`), keeping Axdio's core
database completely untouched.
"""
from __future__ import annotations

import array
import base64
from collections import Counter
import hashlib
import hmac
import json
import math
from pathlib import Path
import random
import re
import secrets
import sqlite3
import sys
import threading
import time
from typing import Any

_LITTLE_ENDIAN = sys.byteorder == "little"

# Curated vocabulary for prompt hint matching against Colab-extracted moods & genres.
MOOD_KEYWORDS: dict[str, tuple[str, ...]] = {
    "late-night": ("late night", "midnight", "night", "nocturnal", "after hours", "3am", "neon", "drive"),
    "chill": ("chill", "relax", "relaxed", "calm", "mellow", "laid back", "laid-back", "soft", "gentle", "easy"),
    "high-energy": ("high energy", "energetic", "hype", "pump", "intense", "banger", "bangers", "adrenaline", "fast"),
    "workout": ("workout", "gym", "run", "running", "cardio", "training", "lift", "lifting", "exercise"),
    "focus": ("focus", "study", "studying", "work", "coding", "deep work", "instrumental", "ambient", "concentration"),
    "melancholic": ("sad", "melancholy", "melancholic", "heartbreak", "lonely", "rain", "rainy", "moody", "blue", "emotional", "cry"),
    "dreamy": ("dreamy", "ethereal", "shoegaze", "floaty", "hazy", "spacey", "atmospheric", "cinematic"),
    "happy": ("happy", "uplifting", "feel good", "feel-good", "bright", "sunny", "joyful", "summer", "cheerful", "upbeat"),
    "party": ("party", "club", "dance", "dancing", "groove", "groovy", "funk", "disco", "friday"),
    "acoustic": ("acoustic", "unplugged", "folk", "singer-songwriter", "guitar", "piano", "sunday", "coffee", "cozy"),
    "dark": ("dark", "heavy", "aggressive", "gritty", "goth", "industrial", "brooding", "metal"),
    "romantic": ("romantic", "love", "sensual", "slow jam", "date", "intimate", "warm"),
    "electronic": ("electronic", "synth", "synthwave", "techno", "house", "edm", "lo-fi", "lofi", "cyberpunk"),
    "nostalgic": ("nostalgic", "retro", "throwback", "classic", "vintage", "old school", "old-school"),
}

_DECADE_RE = re.compile(r"\b(19[5-9]0|20[0-2]0)s?\b|\b([5-9]0)s\b", re.I)
_YEAR_RE = re.compile(r"\b(19\d\d|20[0-2]\d)\b")
_BPM_RANGE_RE = re.compile(r"\b(\d{2,3})\s*(?:-|to)\s*(\d{2,3})\s*bpm\b", re.I)
_BPM_SINGLE_RE = re.compile(r"\b(\d{2,3})\s*bpm\b", re.I)
_COUNT_RE = re.compile(r"\b(\d{1,3})\s*(?:songs?|tracks?)\b", re.I)
_MINUTES_RE = re.compile(r"\b(\d{1,3})\s*(?:min|mins|minutes?)\b", re.I)
_HOURS_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\b", re.I)
_WORD_RE = re.compile(r"[a-z0-9']+")


def norm_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower())


def primary_artist(meta: dict[str, Any]) -> str:
    raw = str(meta.get("album_artist") or meta.get("artist") or "Unknown Artist").strip()
    if not raw:
        return "Unknown Artist"
    # Drop common featured-artist suffixes so artist diversity works cleanly.
    cleaned = re.split(r"\s+(?:feat\.?|ft\.?|featuring|with)\s+", raw, maxsplit=1, flags=re.I)[0]
    cleaned = re.split(r"\s*[,;&/]\s*", cleaned, maxsplit=1)[0]
    return cleaned.strip() or raw


def pack_embedding(values: list[float] | tuple[float, ...]) -> tuple[bytes, int]:
    """L2-normalize a float vector and pack as compact little-endian float32 bytes."""
    if not values:
        return b"", 0
    floats = [float(v) for v in values]
    norm = math.sqrt(sum(v * v for v in floats))
    if norm <= 1e-12 or not math.isfinite(norm):
        return b"", 0
    inv = 1.0 / norm
    arr = array.array("f", (v * inv for v in floats))
    if not _LITTLE_ENDIAN:
        arr.byteswap()
    return arr.tobytes(), len(arr)


def unpack_embedding(blob: bytes | None) -> array.array | None:
    """Unpack little-endian float32 bytes back into an array('f')."""
    if not blob or len(blob) % 4 != 0:
        return None
    arr = array.array("f")
    arr.frombytes(blob)
    if not _LITTLE_ENDIAN:
        arr.byteswap()
    return arr


def decode_embedding_b64(text: str | None) -> tuple[bytes, int]:
    """Decode base64-encoded float32 vector from Colab, re-normalizing for safety."""
    if not text or not isinstance(text, str):
        return b"", 0
    try:
        raw = base64.b64decode(text.encode("ascii"), validate=True)
    except Exception:
        return b"", 0
    arr = unpack_embedding(raw)
    if not arr:
        return b"", 0
    return pack_embedding(list(arr))


def cosine_sim(a: array.array | list[float], b: array.array | list[float]) -> float:
    """Dot product of two L2-normalized vectors (cosine similarity in [-1, 1])."""
    if not a or not b or len(a) != len(b):
        return 0.0
    total = 0.0
    for x, y in zip(a, b):
        total += x * y
    return max(-1.0, min(1.0, total))


def centroid_vector(vectors: list[tuple[array.array, float]]) -> array.array | None:
    """Compute weighted L2-normalized centroid from [(vector, weight), ...]."""
    valid = [(v, w) for v, w in vectors if v and w > 0]
    if not valid:
        return None
    dim = len(valid[0][0])
    acc = [0.0] * dim
    used = 0
    for vec, weight in valid:
        if len(vec) != dim:
            continue
        used += 1
        for i, val in enumerate(vec):
            acc[i] += val * weight
    if not used:
        return None
    blob, _ = pack_embedding(acc)
    return unpack_embedding(blob)


def bpm_similarity(bpm_a: float | None, bpm_b: float | None) -> float:
    """Score BPM closeness in [0, 1], treating half-time and double-time as compatible."""
    if not bpm_a or not bpm_b or bpm_a <= 0 or bpm_b <= 0:
        return 0.5
    diffs = [
        abs(bpm_a - bpm_b),
        abs(bpm_a - bpm_b * 2.0),
        abs(bpm_a * 2.0 - bpm_b),
    ]
    best = min(diffs)
    return max(0.0, 1.0 - best / 35.0)


def parse_year(meta: dict[str, Any]) -> int | None:
    for key in ("year", "date", "originaldate"):
        val = meta.get(key)
        if not val:
            continue
        m = _YEAR_RE.search(str(val))
        if m:
            return int(m.group(1))
    return None


def extract_prompt_hints(prompt: str) -> dict[str, Any]:
    """Extract structured hints (moods, BPM target, energy, decade, length, keywords) from a natural-language prompt."""
    low = norm_text(prompt)
    moods: list[str] = []
    for mood, terms in MOOD_KEYWORDS.items():
        if any(t in low for t in terms):
            moods.append(mood)

    bpm_range: tuple[float, float] | None = None
    m_range = _BPM_RANGE_RE.search(low)
    if m_range:
        lo, hi = float(m_range.group(1)), float(m_range.group(2))
        bpm_range = (min(lo, hi), max(lo, hi))
    else:
        m_single = _BPM_SINGLE_RE.search(low)
        if m_single:
            b = float(m_single.group(1))
            bpm_range = (max(40.0, b - 12.0), min(220.0, b + 12.0))

    energy_target: float | None = None
    if any(m in moods for m in ("high-energy", "workout", "party", "dark")):
        energy_target = 0.82
    elif any(m in moods for m in ("chill", "focus", "dreamy", "acoustic", "late-night")):
        energy_target = 0.35

    decades: list[int] = []
    for m in _DECADE_RE.finditer(low):
        if m.group(1):
            decades.append(int(m.group(1)))
        elif m.group(2):
            decades.append(1900 + int(m.group(2)))

    requested_count: int | None = None
    m_cnt = _COUNT_RE.search(low)
    if m_cnt:
        requested_count = max(5, min(100, int(m_cnt.group(1))))
    else:
        m_min = _MINUTES_RE.search(low)
        m_hr = _HOURS_RE.search(low)
        if m_min:
            mins = int(m_min.group(1))
            requested_count = max(5, min(100, round(mins / 3.5)))
        elif m_hr:
            mins = float(m_hr.group(1)) * 60.0
            requested_count = max(5, min(100, round(mins / 3.5)))

    unplayed_only = any(p in low for p in ("never played", "unplayed", "haven't heard", "new to me", "hidden gems", "deep cuts", "discover"))

    stop = {
        "a", "an", "the", "for", "with", "and", "or", "to", "of", "in", "on", "at", "by", "from",
        "my", "me", "make", "create", "build", "generate", "playlist", "mix", "music", "songs",
        "tracks", "vibe", "vibes", "some", "something", "that", "like", "good", "best", "play",
    }
    tokens = [w for w in _WORD_RE.findall(low) if len(w) >= 3 and w not in stop]

    return {
        "moods": moods,
        "bpm_range": bpm_range,
        "energy_target": energy_target,
        "decades": sorted(set(decades)),
        "requested_count": requested_count,
        "unplayed_only": unplayed_only,
        "tokens": tokens[:25],
    }


class TokenGuard:
    """Bearer token verification with per-IP brute-force lockout (10 failures -> 15 min block)."""

    def __init__(self, max_failures: int = 10, lockout_seconds: int = 900):
        self._max_failures = max_failures
        self._lockout_seconds = lockout_seconds
        self._lock = threading.Lock()
        self._fails: dict[str, list[float]] = {}
        self._blocked_until: dict[str, float] = {}

    def verify(self, ip: str, provided: str, expected: str) -> tuple[bool, str]:
        now = time.time()
        with self._lock:
            until = self._blocked_until.get(ip, 0.0)
            if until > now:
                return False, "Too many failed token attempts. Try again later."
            if expected and provided and hmac.compare_digest(provided.strip(), expected.strip()):
                self._fails.pop(ip, None)
                self._blocked_until.pop(ip, None)
                return True, ""
            hist = [t for t in self._fails.get(ip, []) if now - t < self._lockout_seconds]
            hist.append(now)
            self._fails[ip] = hist
            if len(hist) >= self._max_failures:
                self._blocked_until[ip] = now + self._lockout_seconds
                return False, "Too many failed token attempts. Locked out for 15 minutes."
            return False, "Invalid Colab worker token."


class ColabStore:
    """Thread-safe SQLite store for Colab AI embeddings, audio features, and worker state."""

    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS track_ai (
                    rel TEXT PRIMARY KEY,
                    file_mtime REAL NOT NULL DEFAULT 0,
                    file_size INTEGER NOT NULL DEFAULT 0,
                    bpm REAL,
                    musical_key TEXT DEFAULT '',
                    energy REAL,
                    valence REAL,
                    danceability REAL,
                    moods TEXT NOT NULL DEFAULT '[]',
                    summary TEXT NOT NULL DEFAULT '',
                    emb_model TEXT NOT NULL DEFAULT '',
                    emb_dim INTEGER NOT NULL DEFAULT 0,
                    embedding BLOB,
                    updated REAL NOT NULL DEFAULT 0
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS kv (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                )
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            try:
                self._conn.close()
            except Exception:
                pass

    # --- Key-value state (worker token, Colab heartbeat) ---
    def get_kv(self, key: str, default: Any = None) -> Any:
        with self._lock:
            row = self._conn.execute("SELECT v FROM kv WHERE k = ?", (key,)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["v"])
        except Exception:
            return default

    def set_kv(self, key: str, value: Any) -> None:
        blob = json.dumps(value, separators=(",", ":"))
        with self._lock:
            self._conn.execute("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", (key, blob))
            self._conn.commit()

    def get_or_create_token(self) -> str:
        with self._lock:
            tok = self.get_kv("worker_token")
            if isinstance(tok, str) and tok.startswith("axc_") and len(tok) >= 32:
                return tok
            tok = "axc_" + secrets.token_urlsafe(32)
            self.set_kv("worker_token", tok)
            return tok

    def rotate_token(self) -> str:
        with self._lock:
            tok = "axc_" + secrets.token_urlsafe(32)
            self.set_kv("worker_token", tok)
            return tok

    def record_heartbeat(self, info: dict[str, Any]) -> dict[str, Any]:
        prev = self.get_kv("worker_status") or {}
        now = time.time()
        status = {
            "online": True,
            "last_seen": now,
            "gpu_name": str(info.get("gpu_name") or prev.get("gpu_name") or "Google Colab GPU")[:120],
            "vram_gb": float(info.get("vram_gb") or prev.get("vram_gb") or 0),
            "endpoint_url": str(info.get("endpoint_url") or prev.get("endpoint_url") or "").strip().rstrip("/")[:300],
            "llm_model": str(info.get("llm_model") or prev.get("llm_model") or "")[:120],
            "clap_model": str(info.get("clap_model") or prev.get("clap_model") or "")[:120],
            "capabilities": list(info.get("capabilities") or prev.get("capabilities") or [])[:12],
            "indexed_this_session": int(info.get("indexed_this_session", prev.get("indexed_this_session", 0))),
            "state": str(info.get("state") or "ready")[:40],
        }
        self.set_kv("worker_status", status)
        return status

    def mark_disconnected(self) -> dict[str, Any]:
        prev = self.get_kv("worker_status") or {}
        prev["online"] = False
        prev["state"] = "disconnected"
        prev["endpoint_url"] = ""
        prev["disconnected_at"] = time.time()
        self.set_kv("worker_status", prev)
        return prev

    def worker_status(self, stale_after: float = 150.0) -> dict[str, Any]:
        st = dict(self.get_kv("worker_status") or {})
        last_seen = float(st.get("last_seen") or 0)
        is_fresh = bool(st.get("online")) and (time.time() - last_seen) <= stale_after
        st["online"] = is_fresh
        st.setdefault("gpu_name", "")
        st.setdefault("vram_gb", 0)
        st.setdefault("endpoint_url", "")
        st.setdefault("llm_model", "")
        st.setdefault("clap_model", "")
        st.setdefault("capabilities", [])
        st.setdefault("last_seen", last_seen)
        st.setdefault("state", "offline" if not is_fresh else "ready")
        return st

    # --- Track AI records ---
    def upsert_batch(self, items: list[dict[str, Any]]) -> int:
        now = time.time()
        rows = []
        for it in items:
            if not isinstance(it, dict):
                continue
            rel = str(it.get("rel") or "").strip()
            if not rel:
                continue
            emb_blob = b""
            emb_dim = 0
            if it.get("embedding_b64"):
                emb_blob, emb_dim = decode_embedding_b64(it.get("embedding_b64"))
            elif isinstance(it.get("embedding"), list):
                emb_blob, emb_dim = pack_embedding(it["embedding"])
            moods = [str(m).strip().lower()[:40] for m in (it.get("moods") or []) if str(m).strip()][:12]
            bpm = it.get("bpm")
            bpm_val = float(bpm) if isinstance(bpm, (int, float)) and 20 <= float(bpm) <= 300 else None
            energy = it.get("energy")
            energy_val = max(0.0, min(1.0, float(energy))) if isinstance(energy, (int, float)) else None
            valence = it.get("valence")
            valence_val = max(0.0, min(1.0, float(valence))) if isinstance(valence, (int, float)) else None
            dance = it.get("danceability")
            dance_val = max(0.0, min(1.0, float(dance))) if isinstance(dance, (int, float)) else None
            rows.append((
                rel,
                float(it.get("mtime") or 0),
                int(it.get("size") or 0),
                bpm_val,
                str(it.get("musical_key") or "")[:20],
                energy_val,
                valence_val,
                dance_val,
                json.dumps(moods, separators=(",", ":")),
                str(it.get("summary") or "")[:240],
                str(it.get("emb_model") or "")[:120],
                emb_dim,
                sqlite3.Binary(emb_blob) if emb_blob else None,
                now,
            ))
        if not rows:
            return 0
        with self._lock:
            self._conn.executemany(
                """
                INSERT OR REPLACE INTO track_ai
                (rel, file_mtime, file_size, bpm, musical_key, energy, valence, danceability,
                 moods, summary, emb_model, emb_dim, embedding, updated)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            self._conn.commit()
        return len(rows)

    def delete_tracks(self, rels: list[str]) -> int:
        rels = [r for r in rels if r]
        if not rels:
            return 0
        with self._lock:
            cur = self._conn.executemany("DELETE FROM track_ai WHERE rel = ?", [(r,) for r in rels])
            self._conn.commit()
            return cur.rowcount

    def clear_index(self) -> int:
        with self._lock:
            cur = self._conn.execute("DELETE FROM track_ai")
            self._conn.commit()
            return cur.rowcount

    def indexed_fingerprints(self) -> dict[str, tuple[float, int]]:
        with self._lock:
            rows = self._conn.execute("SELECT rel, file_mtime, file_size FROM track_ai").fetchall()
        return {r["rel"]: (float(r["file_mtime"] or 0), int(r["file_size"] or 0)) for r in rows}

    def get_track(self, rel: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._conn.execute("SELECT * FROM track_ai WHERE rel = ?", (rel,)).fetchone()
        return self._row_to_dict(r) if r else None

    def all_tracks(self) -> dict[str, dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM track_ai").fetchall()
        return {r["rel"]: self._row_to_dict(r) for r in rows}

    def stats(self, total_library: int = 0) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT
                    COUNT(*) AS indexed,
                    SUM(CASE WHEN emb_dim > 0 THEN 1 ELSE 0 END) AS with_embeddings,
                    SUM(CASE WHEN bpm IS NOT NULL THEN 1 ELSE 0 END) AS with_bpm,
                    MAX(updated) AS last_updated
                FROM track_ai
                """
            ).fetchone()
            model_row = self._conn.execute(
                "SELECT emb_model FROM track_ai WHERE emb_model != '' ORDER BY updated DESC LIMIT 1"
            ).fetchone()
        indexed = int(row["indexed"] or 0) if row else 0
        return {
            "indexed": indexed,
            "total": int(total_library),
            "coverage_pct": round((indexed / total_library) * 100.0, 1) if total_library > 0 else 0.0,
            "with_embeddings": int(row["with_embeddings"] or 0) if row else 0,
            "with_bpm": int(row["with_bpm"] or 0) if row else 0,
            "last_updated": float(row["last_updated"] or 0) if row else 0.0,
            "emb_model": model_row["emb_model"] if model_row else "",
        }

    @staticmethod
    def _row_to_dict(r: sqlite3.Row) -> dict[str, Any]:
        try:
            moods = json.loads(r["moods"] or "[]")
        except Exception:
            moods = []
        return {
            "rel": r["rel"],
            "mtime": float(r["file_mtime"] or 0),
            "size": int(r["file_size"] or 0),
            "bpm": r["bpm"],
            "musical_key": r["musical_key"] or "",
            "energy": r["energy"],
            "valence": r["valence"],
            "danceability": r["danceability"],
            "moods": moods if isinstance(moods, list) else [],
            "summary": r["summary"] or "",
            "emb_model": r["emb_model"] or "",
            "emb_dim": int(r["emb_dim"] or 0),
            "embedding": unpack_embedding(r["embedding"]),
            "updated": float(r["updated"] or 0),
        }


def _eligible_tracks(
    library: dict[str, dict[str, Any]],
    hidden: set[str] | None = None,
    clean_mode: bool = False,
) -> list[tuple[str, dict[str, Any]]]:
    hidden = hidden or set()
    out = []
    for rel, meta in library.items():
        if not isinstance(meta, dict):
            continue
        if rel.startswith("@") or meta.get("book") or meta.get("podcast"):
            continue
        if rel in hidden:
            continue
        if clean_mode and meta.get("explicit"):
            continue
        out.append((rel, meta))
    return out


def _format_track_result(
    rel: str,
    meta: dict[str, Any],
    ai_rec: dict[str, Any] | None,
    score: float,
    reason: str,
) -> dict[str, Any]:
    return {
        "rel": rel,
        "title": str(meta.get("title") or Path(rel).stem),
        "artist": str(meta.get("artist") or "Unknown Artist"),
        "album": str(meta.get("album") or ""),
        "genre": str(meta.get("genre") or ""),
        "duration": float(meta.get("duration") or 0),
        "score": round(float(score), 4),
        "reason": reason,
        "ai": {
            "indexed": bool(ai_rec),
            "bpm": round(float(ai_rec["bpm"])) if ai_rec and ai_rec.get("bpm") else None,
            "key": ai_rec.get("musical_key") or "" if ai_rec else "",
            "energy": round(float(ai_rec["energy"]), 2) if ai_rec and ai_rec.get("energy") is not None else None,
            "moods": list(ai_rec.get("moods") or [])[:4] if ai_rec else [],
        },
    }


def _build_reason(
    sonic_sim: float | None,
    ai_rec: dict[str, Any] | None,
    fallback_label: str,
) -> str:
    parts: list[str] = []
    if sonic_sim is not None and sonic_sim > 0.25:
        pct = max(50, min(99, int(round((sonic_sim + 1.0) * 50.0))))
        parts.append(f"{pct}% sonic match")
    if ai_rec:
        if ai_rec.get("bpm"):
            parts.append(f"{round(float(ai_rec['bpm']))} BPM")
        moods = [m for m in (ai_rec.get("moods") or []) if m][:2]
        if moods:
            parts.append(", ".join(moods))
    if not parts:
        return fallback_label
    return " · ".join(parts)


def find_similar_tracks(
    seed_rels: list[str],
    library: dict[str, dict[str, Any]],
    ai_map: dict[str, dict[str, Any]],
    *,
    limit: int = 20,
    hidden: set[str] | None = None,
    clean_mode: bool = False,
    max_per_artist: int = 3,
) -> dict[str, Any]:
    """Find sonically similar tracks using Colab CLAP embeddings + BPM/energy/moods (+ metadata fallback)."""
    seed_set = {r for r in seed_rels if r in library}
    if not seed_set:
        return {"tracks": [], "engine": "empty", "indexed_seeds": 0}

    seed_vecs = []
    seed_bpms = []
    seed_energies = []
    seed_moods: set[str] = set()
    seed_genres: set[str] = set()
    seed_artists: set[str] = set()

    for rel in seed_set:
        meta = library[rel]
        if meta.get("genre"):
            seed_genres.update(g.strip().lower() for g in re.split(r"[,;/]", str(meta["genre"])) if g.strip())
        seed_artists.add(norm_text(primary_artist(meta)))
        rec = ai_map.get(rel)
        if rec:
            if rec.get("embedding") is not None:
                seed_vecs.append((rec["embedding"], 1.0))
            if rec.get("bpm"):
                seed_bpms.append(float(rec["bpm"]))
            if rec.get("energy") is not None:
                seed_energies.append(float(rec["energy"]))
            seed_moods.update(rec.get("moods") or [])

    centroid = centroid_vector(seed_vecs)
    avg_bpm = sum(seed_bpms) / len(seed_bpms) if seed_bpms else None
    avg_energy = sum(seed_energies) / len(seed_energies) if seed_energies else None

    scored: list[tuple[float, str, dict[str, Any], dict[str, Any] | None, float | None, str]] = []
    for rel, meta in _eligible_tracks(library, hidden=hidden, clean_mode=clean_mode):
        if rel in seed_set:
            continue
        rec = ai_map.get(rel)
        score = 0.0
        sim_val: float | None = None

        if centroid is not None and rec and rec.get("embedding") is not None:
            sim_val = cosine_sim(centroid, rec["embedding"])
            score += (sim_val + 1.0) * 5.0  # up to 10.0

        if rec and avg_bpm and rec.get("bpm"):
            score += bpm_similarity(avg_bpm, float(rec["bpm"])) * 1.8

        if rec and avg_energy is not None and rec.get("energy") is not None:
            score += max(0.0, 1.0 - abs(avg_energy - float(rec["energy"])) * 2.0) * 1.5

        if rec and seed_moods and rec.get("moods"):
            overlap = len(seed_moods.intersection(rec["moods"]))
            score += min(2.0, overlap * 0.8)

        # Metadata compatibility (works as tie-breaker and as fallback when not yet indexed)
        track_genres = {g.strip().lower() for g in re.split(r"[,;/]", str(meta.get("genre") or "")) if g.strip()}
        if seed_genres and track_genres.intersection(seed_genres):
            score += 2.2
        if norm_text(primary_artist(meta)) in seed_artists:
            score += 1.2

        if score <= 0.05:
            continue
        reason = _build_reason(sim_val, rec, "Similar genre & vibe")
        scored.append((score, rel, meta, rec, sim_val, reason))

    scored.sort(key=lambda x: -x[0])
    chosen = []
    per_artist: Counter[str] = Counter()
    for score, rel, meta, rec, _sim, reason in scored:
        pa = norm_text(primary_artist(meta))
        if per_artist[pa] >= max_per_artist:
            continue
        per_artist[pa] += 1
        chosen.append(_format_track_result(rel, meta, rec, score, reason))
        if len(chosen) >= limit:
            break

    engine = "colab-embeddings" if centroid is not None else "metadata-fallback"
    return {"tracks": chosen, "engine": engine, "indexed_seeds": len(seed_vecs)}


def build_smart_suggestions(
    user_ctx: dict[str, Any],
    library: dict[str, dict[str, Any]],
    ai_map: dict[str, dict[str, Any]],
    *,
    mode: str = "for-you",
    seed_rel: str | None = None,
    limit: int = 24,
    rng_seed: int | None = None,
) -> dict[str, Any]:
    """Generate personalized smart suggestions ('for-you', 'deep-cuts', or 'flow')."""
    liked = list(user_ctx.get("liked_songs") or [])
    history = list(user_ctx.get("history") or [])
    hidden = set(user_ctx.get("hidden") or [])
    skips = dict(user_ctx.get("skips") or {})
    clean_mode = bool(user_ctx.get("clean_mode"))
    taste_artists = {norm_text(a) for a in (user_ctx.get("taste_artists") or []) if a}

    if mode == "flow" and seed_rel and seed_rel in library:
        res = find_similar_tracks(
            [seed_rel],
            library,
            ai_map,
            limit=limit,
            hidden=hidden,
            clean_mode=clean_mode,
            max_per_artist=2,
        )
        res["mode"] = "flow"
        res["title"] = f"Flow from {library[seed_rel].get('title') or Path(seed_rel).stem}"
        return res

    play_counts: dict[str, int] = {}
    for h in history:
        if isinstance(h, dict) and h.get("rel_path"):
            play_counts[h["rel_path"]] = max(1, int(h.get("count") or 1))

    # Build listener sonic taste centroid from liked tracks + top played tracks
    weighted_seeds: dict[str, float] = {}
    for rel in liked[-120:]:
        if rel in library:
            weighted_seeds[rel] = weighted_seeds.get(rel, 0.0) + 3.0
    for idx, h in enumerate(history[:80]):
        rel = h.get("rel_path") if isinstance(h, dict) else None
        if rel and rel in library:
            recency_boost = max(0.5, 2.0 - idx * 0.02)
            cnt_boost = min(3.0, math.log1p(int(h.get("count") or 1)))
            weighted_seeds[rel] = weighted_seeds.get(rel, 0.0) + recency_boost + cnt_boost

    seed_vecs: list[tuple[array.array, float]] = []
    fav_genres: Counter[str] = Counter()
    fav_artists: Counter[str] = Counter()
    fav_moods: Counter[str] = Counter()

    for rel, weight in weighted_seeds.items():
        meta = library[rel]
        pa = norm_text(primary_artist(meta))
        fav_artists[pa] += weight
        for g in re.split(r"[,;/]", str(meta.get("genre") or "")):
            g = g.strip().lower()
            if g:
                fav_genres[g] += weight
        rec = ai_map.get(rel)
        if rec:
            if rec.get("embedding") is not None:
                seed_vecs.append((rec["embedding"], weight))
            for m in rec.get("moods") or []:
                fav_moods[m] += weight

    centroid = centroid_vector(seed_vecs)
    top_genres = {g for g, _ in fav_genres.most_common(8)}
    top_moods = {m for m, _ in fav_moods.most_common(6)}
    liked_set = set(liked)
    rng = random.Random(rng_seed if rng_seed is not None else int(time.time() // 600))

    scored = []
    for rel, meta in _eligible_tracks(library, hidden=hidden, clean_mode=clean_mode):
        plays = play_counts.get(rel, 0)
        if mode == "deep-cuts" and (plays > 1 or rel in liked_set):
            continue

        rec = ai_map.get(rel)
        score = 0.5
        sim_val: float | None = None

        if centroid is not None and rec and rec.get("embedding") is not None:
            sim_val = cosine_sim(centroid, rec["embedding"])
            score += (sim_val + 1.0) * 5.0

        if rec and top_moods and rec.get("moods"):
            score += min(2.0, len(top_moods.intersection(rec["moods"])) * 0.7)

        pa = norm_text(primary_artist(meta))
        if pa in taste_artists or fav_artists.get(pa, 0) > 0:
            score += 2.0 if mode == "for-you" else 1.2

        t_genres = {g.strip().lower() for g in re.split(r"[,;/]", str(meta.get("genre") or "")) if g.strip()}
        if top_genres and t_genres.intersection(top_genres):
            score += 1.8

        # Slight discovery boost for unplayed gems, penalty for frequently skipped songs
        if plays == 0:
            score += 1.4 if mode == "deep-cuts" else 0.7
        elif plays > 15 and mode == "for-you":
            score -= 0.4

        skip_cnt = int(skips.get(rel) or 0) if isinstance(skips.get(rel), (int, float)) else 0
        if skip_cnt >= 2:
            score -= min(3.5, skip_cnt * 0.9)

        # Gentle controlled variety so results feel fresh
        score += rng.random() * 0.85

        fallback = "Unplayed gem matching your taste" if plays == 0 else "Matches your listening profile"
        reason = _build_reason(sim_val, rec, fallback)
        scored.append((score, rel, meta, rec, reason))

    scored.sort(key=lambda x: -x[0])
    chosen = []
    per_artist: Counter[str] = Counter()
    for score, rel, meta, rec, reason in scored:
        pa = norm_text(primary_artist(meta))
        if per_artist[pa] >= 2:
            continue
        per_artist[pa] += 1
        chosen.append(_format_track_result(rel, meta, rec, score, reason))
        if len(chosen) >= limit:
            break

    return {
        "mode": mode,
        "title": "Deep Cuts For You" if mode == "deep-cuts" else "Smart Suggestions For You",
        "engine": "colab-embeddings" if centroid is not None else "metadata-fallback",
        "tracks": chosen,
    }


def rank_prompt_candidates(
    prompt: str,
    library: dict[str, dict[str, Any]],
    ai_map: dict[str, dict[str, Any]],
    *,
    query_embedding: array.array | None = None,
    user_ctx: dict[str, Any] | None = None,
    include_taste: bool = True,
    limit: int = 60,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Pre-rank library tracks for a natural-language playlist prompt using CLAP text similarity + hints."""
    hints = extract_prompt_hints(prompt)
    user_ctx = user_ctx or {}
    hidden = set(user_ctx.get("hidden") or [])
    clean_mode = bool(user_ctx.get("clean_mode"))
    liked_set = set(user_ctx.get("liked_songs") or [])
    history_rels = {h.get("rel_path") for h in (user_ctx.get("history") or []) if isinstance(h, dict)}
    taste_artists = {norm_text(a) for a in (user_ctx.get("taste_artists") or []) if a}

    prompt_moods = set(hints["moods"])
    bpm_range = hints["bpm_range"]
    energy_target = hints["energy_target"]
    decades = hints["decades"]
    tokens = hints["tokens"]

    scored = []
    for rel, meta in _eligible_tracks(library, hidden=hidden, clean_mode=clean_mode):
        if hints["unplayed_only"] and rel in history_rels:
            continue

        rec = ai_map.get(rel)
        score = 0.2
        sim_val: float | None = None

        # 1. Direct CLAP text-to-audio similarity (when Colab encoded the prompt)
        if query_embedding is not None and rec and rec.get("embedding") is not None:
            sim_val = cosine_sim(query_embedding, rec["embedding"])
            score += (sim_val + 1.0) * 6.5

        # 2. Colab-extracted moods, BPM, and energy match
        if rec:
            rec_moods = set(rec.get("moods") or [])
            if prompt_moods and rec_moods:
                score += min(4.0, len(prompt_moods.intersection(rec_moods)) * 1.8)
            if bpm_range and rec.get("bpm"):
                b = float(rec["bpm"])
                if bpm_range[0] <= b <= bpm_range[1]:
                    score += 3.0
                else:
                    dist = min(abs(b - bpm_range[0]), abs(b - bpm_range[1]))
                    score += max(0.0, 2.0 - dist / 20.0)
            if energy_target is not None and rec.get("energy") is not None:
                score += max(0.0, 1.0 - abs(energy_target - float(rec["energy"])) * 2.0) * 2.2

        # 3. Lexical match on title / artist / album / genre / AI summary
        haystack = norm_text(
            f"{meta.get('title', '')} {meta.get('artist', '')} {meta.get('album', '')} "
            f"{meta.get('genre', '')} {(rec or {}).get('summary', '')} {' '.join((rec or {}).get('moods') or [])}"
        )
        token_hits = sum(1 for tok in tokens if tok in haystack)
        if token_hits:
            score += min(6.0, token_hits * 1.6)

        # 4. Decade filter/boost
        if decades:
            yr = parse_year(meta)
            if yr and any(d <= yr < d + 10 for d in decades):
                score += 4.5
            elif yr:
                score -= 1.0

        # 5. Taste personalization boost
        if include_taste:
            if rel in liked_set:
                score += 1.2
            if norm_text(primary_artist(meta)) in taste_artists:
                score += 1.0

        reason = _build_reason(sim_val, rec, "Matches prompt & library tags")
        scored.append((score, rel, meta, rec, reason))

    scored.sort(key=lambda x: -x[0])

    # Keep good artist diversity in candidate pool for LLM curation
    candidates: list[dict[str, Any]] = []
    per_artist: Counter[str] = Counter()
    max_per_art = 4 if len(scored) > 30 else 6
    for score, rel, meta, rec, reason in scored:
        pa = norm_text(primary_artist(meta))
        if per_artist[pa] >= max_per_art:
            continue
        per_artist[pa] += 1
        candidates.append(_format_track_result(rel, meta, rec, score, reason))
        if len(candidates) >= limit:
            break

    return candidates, hints


def build_llm_messages(
    prompt: str,
    candidates: list[dict[str, Any]],
    target_count: int,
    user_summary: str = "",
) -> list[dict[str, str]]:
    """Create compact, deterministic system + user messages for the Colab GPU LLM."""
    lines = []
    for idx, c in enumerate(candidates, 1):
        ai = c.get("ai") or {}
        tags = []
        if c.get("genre"):
            tags.append(c["genre"])
        if ai.get("bpm"):
            tags.append(f"{ai['bpm']}bpm")
        if ai.get("energy") is not None:
            tags.append(f"E:{ai['energy']}")
        if ai.get("moods"):
            tags.append("/".join(ai["moods"][:3]))
        tag_s = f" [{', '.join(tags)}]" if tags else ""
        lines.append(f"{idx}. {c['artist']} - {c['title']}{tag_s}")

    system_msg = (
        "You are Axdio Colab AI, an expert music curator and DJ. "
        "Select songs ONLY from the numbered candidate list provided by the user. "
        "Order them for smooth sonic flow and artist variety. "
        "Reply with STRICT JSON only (no markdown, no extra text) using this exact schema:\n"
        '{"title": "Short evocative playlist title", '
        '"description": "One-sentence description of the mood and flow", '
        '"picks": [{"id": 1, "reason": "Brief 4-10 word reason why it fits"}]}'
    )
    user_msg = (
        f"Listener request: {prompt}\n"
        f"Target track count: {target_count} (pick up to {min(target_count, len(candidates))} distinct tracks).\n"
        + (f"Listener taste context: {user_summary}\n" if user_summary else "")
        + "Candidate songs from the listener's library:\n"
        + "\n".join(lines)
    )
    return [
        {"role": "system", "content": system_msg},
        {"role": "user", "content": user_msg},
    ]


def parse_llm_playlist_response(
    raw_text: str,
    candidates: list[dict[str, Any]],
    target_count: int,
    fallback_title: str = "Colab AI Mix",
) -> dict[str, Any] | None:
    """Safely parse LLM JSON output and resolve numbered IDs back to verified library tracks."""
    if not raw_text or not candidates:
        return None

    text = raw_text.strip()
    # Strip markdown fences if the model wrapped JSON anyway
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S | re.I)
    if fence:
        text = fence.group(1)
    else:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            text = text[start : end + 1]

    try:
        data = json.loads(text)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None

    picks = data.get("picks")
    if not isinstance(picks, list):
        return None

    by_idx = {i: c for i, c in enumerate(candidates, 1)}
    chosen: list[dict[str, Any]] = []
    seen_rels: set[str] = set()

    for item in picks:
        if isinstance(item, int):
            idx, reason = item, ""
        elif isinstance(item, dict):
            raw_id = item.get("id")
            if isinstance(raw_id, str) and raw_id.strip().isdigit():
                idx = int(raw_id.strip())
            elif isinstance(raw_id, int):
                idx = raw_id
            else:
                continue
            reason = str(item.get("reason") or "").strip()[:140]
        else:
            continue

        cand = by_idx.get(idx)
        if not cand or cand["rel"] in seen_rels:
            continue
        seen_rels.add(cand["rel"])
        entry = dict(cand)
        if reason:
            entry["reason"] = reason
        chosen.append(entry)
        if len(chosen) >= target_count:
            break

    if not chosen:
        return None

    title = str(data.get("title") or "").strip()[:80] or fallback_title
    desc = str(data.get("description") or "").strip()[:240]
    return {
        "title": title,
        "description": desc,
        "tracks": chosen,
    }


def make_fallback_title(prompt: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9\s'&-]+", " ", str(prompt or "")).strip()
    words = cleaned.split()[:5]
    if not words:
        return "Colab AI Mix"
    return " ".join(w.capitalize() for w in words)[:60]
