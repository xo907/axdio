
def get_app_template():
    from flask import request
    # Set by the mobile app's "Switch to desktop site"; visiting /mobile clears it.
    if request.cookies.get('axdio_view') == 'desktop':
        return 'app.html'
    ua = request.headers.get('User-Agent', '').lower()
    is_mob = any(k in ua for k in ['iphone', 'android', 'mobile', 'touch', 'ipod'])
    return 'mobile.html' if is_mob else 'app.html'

import os, sys, re, json, time, threading, subprocess, shutil, base64, urllib.parse, urllib.request, io, hashlib, secrets, ssl, hmac, gzip, random, heapq
from pathlib import Path
from datetime import datetime
from functools import wraps
import functools
from collections import Counter
import zlib

from flask import Flask, render_template, request, jsonify, Response, send_file, abort, redirect, session, url_for, g, has_request_context

try:
    from mutagen.flac import FLAC
    from mutagen.mp3 import MP3
    HAS_MUTAGEN = True
except Exception:
    HAS_MUTAGEN = False

SCRIPT_DIR = Path(__file__).parent.resolve()
AXDIO_VERSION = "2.45.0"
SERVER_START_TIME = time.time()
CONFIG_DIR = Path(os.environ.get("CONFIG_DIR") or "/app/config")

# Plugins aren't part of Axdio. An admin installs them on the Plugins page into config/plugins; the Python packages
# they need go into an environment of their own in config/plugins/env, which joins the import path here. See PLUGINS.
PLUGINS_DIR = CONFIG_DIR / "plugins"
PLUGIN_ENV = PLUGINS_DIR / "env"
PY_DIR = f"python{sys.version_info[0]}.{sys.version_info[1]}"
def plugin_site_dirs(env=None):
    d = (env or PLUGIN_ENV) / "lib" / PY_DIR / "site-packages"
    return [str(d)] if d.is_dir() else []
def add_plugin_paths():
    import site
    for d in plugin_site_dirs():
        if d not in sys.path: site.addsitedir(d)
add_plugin_paths()
_VPRE_RE = re.compile(r"[-_.]?(a|alpha|b|beta|c|rc|pre|preview|dev)[-_.]?(\d*)", re.I)
def _vtuple(v):
    """A version as something to compare: "1.2" is "1.2.0" (and "v1.2.0"), a test version ("2.0.0-beta.2",
    "2.0.0rc1") comes before its release, and build notes after "+" don't count."""
    s = str(v or "").strip()
    m = re.match(r"[vV]?(\d+(?:\.\d+)*)(.*)", s)
    if not m:                       # no version at its start: its numbers, as before
        return tuple(int(x) for x in re.findall(r"\d+", s))
    nums = [int(x) for x in m.group(1).split(".")]
    nums += [0] * (6 - len(nums))
    rest = m.group(2).split("+", 1)[0].strip()
    if not rest: return (*nums, 2)
    post = re.fullmatch(r"[-_.]?(post|r|rev|p)[-_.]?(\d*)", rest, re.I)
    if post: return (*nums, 3, int(post.group(2) or 0))
    pre = _VPRE_RE.match(rest)
    order = {"dev": 0, "a": 1, "alpha": 1, "pre": 1, "preview": 1, "b": 2, "beta": 2, "c": 3, "rc": 3}
    if pre: return (*nums, 1, order[pre.group(1).lower()], int(pre.group(2) or 0), *(int(x) for x in re.findall(r"\d+", rest[pre.end():])))
    return (*nums, 1, 4, *(int(x) for x in re.findall(r"\d+", rest)))     # another test version, like "-nightly"

def _test_version(v):
    """Whether a version is a test one (beta, release candidate…), not a release."""
    t = _vtuple(v)
    return len(t) > 6 and t[6] == 1 and bool(re.match(r"[vV]?\d", str(v or "").strip()))
import queue

# --- Plugin events and filters (the PLUGINS section near the end of this file has the rest) ---
# Plugins listen for what happens (plays, library changes, sign-ins, settings, activity) and can change a few values as
# Axdio builds them. Defined this early because code above the PLUGINS section tells them things.
SAFE_MODE = os.environ.get("AXDIO_SAFE_MODE", "").strip().lower() in ("1", "true", "yes", "on")   # start without plugins
PLUGIN_EVENTS = {}                  # event name -> [(plugin id, function)]
PLUGIN_FILTERS = {}                 # filter name -> [(plugin id, function)]
_plugin_notes = {}                  # plugin id -> the last error in one of its handlers (events, filters, jobs, routes)
_event_q = queue.Queue(maxsize=2000)
_event_thread = [None]

def _plugin_note(pid, text):
    """An error in one of a plugin's handlers: shown with the plugin, and in the server log (once per message)."""
    text = str(text)[:300]
    if _plugin_notes.get(pid, {}).get("text") != text: print(f"[WARN] Plugin {pid}: {text}")
    _plugin_notes[pid] = {"text": text, "at": time.time()}

def plugin_emit(event, **data):
    """Tell the plugins listening for `event`. Handlers run one after another in a background thread."""
    if SAFE_MODE or not PLUGIN_EVENTS.get(event): return
    if _event_thread[0] is None or not _event_thread[0].is_alive():
        _event_thread[0] = threading.Thread(target=_event_worker, daemon=True, name="plugin-events")
        _event_thread[0].start()
    try: _event_q.put_nowait((event, dict(data, event=event, at=time.time())))
    except queue.Full: pass

def _event_worker():
    while True:
        event, data = _event_q.get()
        for pid, fn in list(PLUGIN_EVENTS.get(event, [])):
            try: fn(dict(data))
            except Exception as ex: _plugin_note(pid, f"its \"{event}\" handler failed: {ex}")

def plugin_filter(name, value, **ctx):
    """Let plugins change a value (see PluginAPI.filter). A filter that fails is skipped."""
    for pid, fn in list(PLUGIN_FILTERS.get(name, [])):
        try:
            out = fn(value, ctx)
            if out is not None: value = out
        except Exception as ex: _plugin_note(pid, f"its \"{name}\" filter failed: {ex}")
    return value
CONFIG_DIR.mkdir(parents=True, exist_ok=True)
COVERS_CACHE_DIR = CONFIG_DIR / "covers"
COVERS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
LYRICS_CACHE_DIR = CONFIG_DIR / "lyrics"
LYRICS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
AVATAR_DIR = CONFIG_DIR / "avatars"   # profile photos
CARDS_DIR = CONFIG_DIR / "cards"      # link-preview images for shared songs, albums and artists

LIBRARY_CACHE_FILE = CONFIG_DIR / "library_cache.json"
USERS_FILE = CONFIG_DIR / "users.json"
SETTINGS_FILE = CONFIG_DIR / "settings.json"
FAVICON_FILE = CONFIG_DIR / "favicon.png"
PWA_ICON_FILE = CONFIG_DIR / "icon-512.png"

app = Flask(__name__, template_folder=str(SCRIPT_DIR / "web"), static_folder=str(SCRIPT_DIR / "web"))

from flask.sessions import SecureCookieSessionInterface as _CookieSessions

class _Sessions(_CookieSessions):
    """The player's scripts, stylesheets and fonts (/web/) are the same for everyone: no session cookie is sent with
    them, and they don't vary by cookie, so browsers keep them (the session cookie is renewed with every other answer)."""
    def save_session(self, app, session, response):
        if request.path.startswith("/web/") and not session.modified: return None
        return super().save_session(app, session, response)

app.session_interface = _Sessions()
app.secret_key = os.environ.get("SECRET_KEY") or os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024   # uploads and backup restores

DEFAULT_SVG_COVER = b"""<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" fill="#242424"/><path fill="#535353" d="M90 60a20 20 0 1 0 0 40 20 20 0 0 0 0-40zm0 50c-26.7 0-40 13.3-40 20v10h80v-10c0-6.7-13.3-20-40-20z"/></svg>"""

users_lock = threading.RLock()
users_data = {}

# Device registry for Connect (see and control playback on other devices)
device_registry_lock = threading.RLock()
active_devices = {}
device_command_queues = {}

def hash_pw(password, salt=None):
    if not salt: salt = secrets.token_hex(16)
    hashed = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100000).hex()
    return f"{salt}${hashed}"

def verify_pw(password, stored):
    # Stored as "salt$pbkdf2"; legacy plain-text passwords are hashed when accounts load.
    try:
        if not stored or "$" not in stored: return False
        salt, _ = stored.split("$", 1)
        return hmac.compare_digest(hash_pw(password, salt), stored)
    except Exception:
        return False

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        c = cfg()
        if not c.get("admin_user") or not c.get("admin_password"):
            return redirect(url_for("admin_setup_page"))
        if not session.get("is_admin"):
            return redirect(url_for("admin_login_page"))
        return f(*args, **kwargs)
    return decorated

config = {"music_dir": os.environ.get("CFG_DIR_MUSIC", "/music")}
config["port"] = int(os.environ.get("PORT", 7865))

def get_storage_stats():
    music_path = Path(config["music_dir"])
    music_path.mkdir(parents=True, exist_ok=True)
    total, used, free = shutil.disk_usage(music_path)
    return {
        "total_gb": round(total / (1024 ** 3), 2),
        "used_gb": round(used / (1024 ** 3), 2),
        "free_gb": round(free / (1024 ** 3), 2),
        "used_percent": round((used / total) * 100, 1)
    }

def encode_rel_path(rel_path):
    return base64.urlsafe_b64encode(rel_path.encode()).decode()

def decode_rel_path(token):
    try: return base64.urlsafe_b64decode(token.encode()).decode()
    except Exception: return None

def resolve_safe_music_file(rel_path):
    music_dir = Path(config["music_dir"]).resolve()
    target = (music_dir / rel_path).resolve()
    if not target.is_relative_to(music_dir) or not target.is_file(): return None
    return target

def to_clean_str(val, fallback=""):
    if val is None: return fallback
    if isinstance(val, (list, tuple)):
        return " / ".join(str(v).strip() for v in val if v) if val else fallback
    return str(val).strip() if str(val).strip() else fallback

_TITLE_JUNK = re.compile(r'(?i)[\(\[](?:official\s*(?:video|audio|music\s*video|visualizer|lyric\s*video|hd|4k)|lyrics?|explicit|remastered|audio|video|prod\.[^\)\]]+)[\)\]]')
_LEAD_NUM = re.compile(r'^(\d{1,3})[\s\.\-_:]+(.+)$')

def _stem(rel):
    """Path(rel).stem without building a Path (the index does this for every song)."""
    return os.path.splitext(str(rel).rsplit("/", 1)[-1])[0]

def sanitize_title_and_extract_num(raw_title, filename=""):
    clean_title = to_clean_str(raw_title, "")
    track_num = None
    if "(" in clean_title or "[" in clean_title: clean_title = _TITLE_JUNK.sub('', clean_title).strip()
    m = _LEAD_NUM.match(clean_title) if clean_title[:1].isdigit() else None
    if m:
        try:
            track_num = int(m.group(1))
            clean_title = m.group(2).strip()
        except Exception: pass
    if track_num is None and filename:
        m_fn = _LEAD_NUM.match(_stem(filename))
        if m_fn:
            try: track_num = int(m_fn.group(1))
            except Exception: pass
    return clean_title if clean_title else to_clean_str(raw_title, "Unknown Track"), track_num

_ARTIST_SPLIT = re.compile(r'\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|&)\s+|\s*[/,;]\s*', re.IGNORECASE)

@functools.lru_cache(maxsize=1 << 16)
def _primary_artist(artist_val, album_artist_val):
    alb_art = to_clean_str(album_artist_val)
    if alb_art and alb_art.lower() not in ["various artists", "various", "unknown artist", "unknown"]:
        parts = _ARTIST_SPLIT.split(alb_art)
        if parts and parts[0].strip(): return parts[0].strip()
        return alb_art
    art = to_clean_str(artist_val, "Unknown Artist")
    if not art or art.lower() in ["unknown artist", "unknown"]: return "Unknown Artist"
    parts = _ARTIST_SPLIT.split(art)
    if parts and parts[0].strip(): return parts[0].strip()
    return art

def extract_primary_artist(artist_val, album_artist_val=None):
    """The song's main artist (album artist first, featured artists dropped). Remembered per tag text: Discover and the
    index ask this for every song."""
    if isinstance(artist_val, list): artist_val = tuple(artist_val)
    if isinstance(album_artist_val, list): album_artist_val = tuple(album_artist_val)
    try: return _primary_artist(artist_val, album_artist_val)
    except TypeError: return _primary_artist.__wrapped__(artist_val, album_artist_val)     # an unhashable tag value

library_cache_lock = threading.RLock()
library_cache_data = {}
cached_prebuilt_tree = []
cached_prebuilt_count = 0
library_version = int(time.time())

def _track_int(v, missing=999):
    """A track number as a number: "4/12" (track 4 of 12) is 4; nothing or no digits sorts last."""
    m = re.match(r"\s*(\d{1,6})", str(v or ""))
    return int(m.group(1)) if m else missing

def rebuild_in_memory_tree():
    global cached_prebuilt_tree, cached_prebuilt_count, library_version
    artists = {}
    # Music other servers share with this one joins the index (see LIBRARY SHARING BETWEEN SERVERS). The first
    # build runs at Startup, when every section exists; the checks below keep an early call working.
    shared = fed_library_entries() if "fed_library_entries" in globals() else []
    books = book_rules() if "book_rules" in globals() else None      # see AUDIOBOOKS (not there yet on the first build)
    with library_cache_lock:
        cached_prebuilt_count = len(library_cache_data)
        for rel_path, item in list(library_cache_data.items()) + shared:
            if not isinstance(item, dict): continue
            raw_art = to_clean_str(item.get("artist"), "Unknown Artist")
            alb_art = to_clean_str(item.get("album_artist"), "")
            main_art = extract_primary_artist(raw_art, alb_art)
            alb = to_clean_str(item.get("album"), "Singles")
            clean_title, inferred_num = sanitize_title_and_extract_num(to_clean_str(item.get("title"), _stem(rel_path)), rel_path)

            artists.setdefault(main_art, {}).setdefault(alb, [])
            track_entry = dict(item)
            track_entry.update({
                "title": clean_title,
                "display_artist": raw_art,
                "artist": main_art,
                "album": alb,
                "track_number": item.get("track_number") or inferred_num,
                "rel_path": rel_path,
                "share_token": item.get("share_token", encode_rel_path(rel_path))
            })
            if books and is_book(rel_path, item, books): track_entry["book"] = True
            artists[main_art][alb].append(track_entry)

    tree = []
    for art in sorted(artists.keys(), key=lambda s: str(s).lower()):
        album_list = []
        for alb in sorted(artists[art].keys(), key=lambda s: str(s).lower()):
            sorted_tracks = sorted(
                artists[art][alb],
                key=lambda t: (_track_int(t.get("track_number")), str(t.get("title", "")).lower())
            )
            album_list.append({"name": alb, "tracks": sorted_tracks})
        tree.append({"artist": art, "albums": album_list})
    cached_prebuilt_tree = tree
    library_version = int(time.time() * 1000)

def persist_library_cache():
    with library_cache_lock:
        try:
            temp_file = CONFIG_DIR / "library_cache.tmp"
            with open(temp_file, "w", encoding="utf-8") as f:
                json.dump(library_cache_data, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp_file, LIBRARY_CACHE_FILE)
        except Exception as e:
            print(f"[ERROR] Failed to save library_cache.json: {e}")

def save_and_rebuild_cache():
    with library_cache_lock:
        persist_library_cache()
        rebuild_in_memory_tree()

# Song lengths learned while streaming (older entries have none). They're added in place so the
# web apps don't have to resync the whole library for them, and written to disk now and then.
_durations_pending = [0]

def note_duration(rel_path, seconds):
    if not seconds or seconds <= 0: return
    with library_cache_lock:
        e = library_cache_data.get(rel_path)
        if not isinstance(e, dict) or e.get("duration"): return
        e["duration"] = round(seconds, 3)
        _durations_pending[0] += 1
    sid = (_SS.get("by_rel") or {}).get(rel_path)   # the Subsonic view shares the index's song dicts
    if sid: _SS["songs"][sid]["t"]["duration"] = round(seconds, 3)

def flac_duration(path):
    try:
        with open(path, "rb") as f: head = f.read(42)
        if head[:4] != b"fLaC": return None
        si = head[8:42]
        rate = (si[10] << 12) | (si[11] << 4) | (si[12] >> 4)
        total = ((si[13] & 0x0F) << 32) | (si[14] << 24) | (si[15] << 16) | (si[16] << 8) | si[17]
        return total / rate if rate and total else None
    except OSError: return None

def duration_flusher():
    while True:
        time.sleep(600)
        if _durations_pending[0]:
            _durations_pending[0] = 0
            persist_library_cache()

AUDIO_TYPES = {".flac": "audio/flac", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".m4b": "audio/mp4", ".aac": "audio/aac",
               ".ogg": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav"}

def _save_cover(rel_path, data):
    if not data: return False
    cov = COVERS_CACHE_DIR / f"{hashlib.md5(rel_path.encode()).hexdigest()}.jpg"
    if not cov.exists():
        try: cov.write_bytes(bytes(data))
        except OSError: pass
    return True

def _first(tags, *keys):
    for k in keys:
        try: v = tags.get(k)
        except Exception: v = None
        if v:
            v = v[0] if isinstance(v, list) else v
            if isinstance(v, tuple): v = v[0]
            return str(v)
    return None

def extract_tags_for_file(file_path, rel_path):
    title, artist, album, album_artist, track_num, has_cover, duration = file_path.stem, "Unknown Artist", "Singles", "", None, False, None
    date, genre = "", ""
    unread = False
    if HAS_MUTAGEN:
        try:
            ext = file_path.suffix.lower()
            if ext == ".flac":
                audio = FLAC(str(file_path))
                title = _first(audio, "title") or title
                artist = _first(audio, "artist") or artist
                album = _first(audio, "album") or album
                album_artist = _first(audio, "albumartist", "album artist") or ""
                track_num = _first(audio, "tracknumber")
                date = _first(audio, "date", "originaldate", "year") or ""
                genre = _first(audio, "genre") or ""
                if audio.pictures: has_cover = _save_cover(rel_path, audio.pictures[0].data)
            elif ext == ".mp3":
                audio = MP3(str(file_path))
                tags = audio.tags or {}
                title = _first(tags, "TIT2") or title
                artist = _first(tags, "TPE1") or artist
                album = _first(tags, "TALB") or album
                album_artist = _first(tags, "TPE2") or ""
                track_num = _first(tags, "TRCK")
                date = _first(tags, "TDRC", "TDOR", "TYER") or ""
                genre = _first(tags, "TCON") or ""
                for k in list(tags.keys()):
                    if k.startswith("APIC:"):
                        has_cover = _save_cover(rel_path, tags[k].data); break
            else:
                import mutagen
                audio = mutagen.File(str(file_path))
                tags = (audio.tags if audio is not None else None) or {}
                title = _first(tags, "\xa9nam", "title", "TIT2") or title
                artist = _first(tags, "\xa9ART", "artist", "TPE1") or artist
                album = _first(tags, "\xa9alb", "album", "TALB") or album
                album_artist = _first(tags, "aART", "albumartist", "TPE2") or ""
                trk = tags.get("trkn") if hasattr(tags, "get") else None
                track_num = str(trk[0][0]) if trk else _first(tags, "tracknumber", "TRCK")
                date = _first(tags, "\xa9day", "date", "year", "TDRC") or ""
                genre = _first(tags, "\xa9gen", "genre", "TCON") or ""
                covr = tags.get("covr") if hasattr(tags, "get") else None
                if covr: has_cover = _save_cover(rel_path, covr[0])
                elif hasattr(tags, "get") and tags.get("metadata_block_picture"):
                    from mutagen.flac import Picture
                    has_cover = _save_cover(rel_path, Picture(base64.b64decode(tags["metadata_block_picture"][0])).data)
            duration = round(float(audio.info.length), 3) if audio is not None and getattr(audio, "info", None) else None
        except Exception:
            unread = True           # e.g. a network mount that didn't answer in time: tried again on the next scan

    clean_t, inf_num = sanitize_title_and_extract_num(title, rel_path)
    entry = {
        "title": clean_t,
        "artist": artist,
        "album": album,
        "track_number": (str(_track_int(track_num, 0)) if _track_int(track_num, 0) else None) or inf_num,
        "has_cover": has_cover,
        "mtime": file_path.stat().st_mtime,
        "date": _release_date(date),                     # when it came out (the player shows it), not when it was added
        "genre": _clean_genre(genre),                    # always there (maybe ""), so older entries are read again once
    }
    if album_artist: entry["album_artist"] = album_artist
    if duration: entry["duration"] = duration
    if unread: entry["unread"] = True
    return entry

# Before 2.9 a read that failed was cached as the file's tags (its name as the title, "Singles" as the album) until the
# file changed. The first scan after updating reads those songs again, once.
REREAD_MARK = CONFIG_DIR / "library_reread_v1"

def _release_date(v):
    """A release date tag as "YYYY", "YYYY-MM" or "YYYY-MM-DD" ("" when there's none)."""
    m = re.match(r"\s*(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?", str(v or ""))
    return "-".join(x for x in m.groups() if x) if m else ""

def _clean_genre(v):
    """A genre tag as text: ID3's "(17)" / "(17)Rock" numbers become names, extra spaces go."""
    v = re.sub(r"\s+", " ", str(v or "").replace("\x00", "; ")).strip()
    m = re.fullmatch(r"\((\d{1,3})\)(.*)", v)
    if m:
        try:
            from mutagen._constants import GENRES
            v = m.group(2).strip() or (GENRES[int(m.group(1))] if int(m.group(1)) < len(GENRES) else "")
        except Exception: v = m.group(2).strip()
    return v[:100]

def _looks_unread(entry, rel):
    return entry.get("has_cover") is None and entry.get("album") == "Singles" and entry.get("title") == Path(rel).stem

SCAN = {"running": False, "last": 0, "took": 0, "files": 0, "added": 0, "updated": 0, "removed": 0, "error": ""}
_scan_now = threading.Event()

def scan_library():
    music_dir = Path(config["music_dir"]).resolve()
    if not music_dir.is_dir():
        SCAN["error"] = f"Music folder not found: {music_dir}"
        return
    t0 = time.time()
    SCAN.update(running=True, error="")
    current, added, updated = set(), 0, 0
    new_rels, changed_rels = [], []
    reread = not REREAD_MARK.exists()
    top = str(music_dir); top_sep = os.path.join(top, "")
    try:
        for root, dirs, files in os.walk(music_dir):
            dirs[:] = [d for d in dirs if not d.startswith((".", "@"))]
            for name in files:
                if name.startswith(".") or os.path.splitext(name)[1].lower() not in AUDIO_TYPES: continue
                full = os.path.join(root, name)
                rel = os.path.relpath(full, top) if not full.startswith(top_sep) else full[len(top_sep):]
                current.add(rel)
                try: mtime = os.stat(full).st_mtime
                except OSError: continue
                existing = library_cache_data.get(rel)      # a dict read; entries are only replaced whole
                if (existing and existing.get("mtime") == mtime and not existing.get("unread") and "date" in existing and "genre" in existing
                        and not (reread and _looks_unread(existing, rel))): continue
                p = Path(full)
                entry = extract_tags_for_file(p, rel)   # slow file IO stays outside the lock
                if existing and existing.get("cover_v"): entry["cover_v"] = existing["cover_v"]     # see TAG EDITOR
                with library_cache_lock: library_cache_data[rel] = entry
                if existing: updated += 1; changed_rels.append(rel)
                else: added += 1; new_rels.append(rel)
        with library_cache_lock:
            gone = [r for r in library_cache_data if r not in current]
            # A remote mount that drops out looks like an empty folder; don't wipe the library for it.
            if len(gone) > 50 and len(gone) > 0.5 * len(library_cache_data):
                SCAN["error"] = f"Skipped removing {len(gone)} songs: most of the library vanished at once (is the music folder mounted?)"
                gone = []
            for r in gone: del library_cache_data[r]
        if added or updated or gone:
            save_and_rebuild_cache()
            plugin_emit("library", added=new_rels, updated=changed_rels, removed=list(gone))
        if reread: REREAD_MARK.touch()
        SCAN.update(files=len(current), added=added, updated=updated, removed=len(gone))
    except Exception as ex:
        SCAN["error"] = str(ex)
    finally:
        SCAN.update(running=False, last=time.time(), took=round(time.time() - t0, 1))

_audit_resumed = False

def library_scanner():
    global _audit_resumed
    time.sleep(3)
    while True:
        scan_library()
        if not DUP_REPAIR_MARK.exists() and not SCAN["error"]:
            try: repair_duplicate_homes()
            except Exception as ex: print(f"[WARN] Checking where duplicates were kept failed: {ex}")
        if not REFILE_REPAIR_MARK.exists() and not SCAN["error"]:
            try: repair_refiling()
            except Exception as ex: print(f"[WARN] Filing fixed songs by their tags failed: {ex}")
        if not _audit_resumed and not SCAN["error"]:
            _audit_resumed = True
            try: resume_audit("the server restarted while it was running")
            except Exception as ex: print(f"[WARN] Going on with the library audit failed: {ex}")
        minutes = int(cfg().get("scan_interval") or 0)
        _scan_now.wait(timeout=minutes * 60 if minutes > 0 else None)
        _scan_now.clear()

def backfill_durations():
    """Song lengths for older library entries, taken from library audit results (no file reads)."""
    try:
        with open(CONFIG_DIR / "library_audit.json", "r", encoding="utf-8") as f: audit = json.load(f)
    except Exception: return 0
    n = 0
    with library_cache_lock:
        for rel, e in library_cache_data.items():
            a = audit.get(rel)
            if isinstance(e, dict) and not e.get("duration") and isinstance(a, dict) and a.get("duration") and a.get("mtime") == e.get("mtime"):
                e["duration"] = a["duration"]; n += 1
    if n: save_and_rebuild_cache()
    return n

def load_persistent_cache():
    global library_cache_data
    if LIBRARY_CACHE_FILE.exists():
        try:
            with open(LIBRARY_CACHE_FILE, "r", encoding="utf-8") as f:
                library_cache_data = json.load(f)
        except Exception:
            library_cache_data = {}

# The index is built once at startup (see Startup at the end), when music shared by other servers and the
# audiobook rules exist: building it here as well cost a whole extra pass over the library.
load_persistent_cache()

@app.before_request
def force_ssl_middleware():
    if cfg().get("force_ssl", False) and request.path != "/api/health":
        proto = request.headers.get("X-Forwarded-Proto", request.scheme)
        if proto != "https" and not request.is_secure:
            return redirect(request.url.replace("http://", "https://", 1), code=301)

# Every /api/admin/* route is admin-only. Enforced here rather than per route so
# routes spliced in later (see the AXDIO admin controller below) can't skip it.
@app.before_request
def require_admin_for_admin_api():
    if request.path.startswith("/api/admin/") and not session.get("is_admin"):
        return jsonify({"error": "Admin authentication required"}), 401

@app.route("/")
@app.route("/offline")
@app.route("/history")
@app.route("/artists")
@app.route("/albums")
@app.route("/liked")
@app.route("/playlist")
@app.route("/profile")
@app.route("/settings")
@app.route("/messages")
@app.route("/friends")
@app.route("/user")
@app.route("/radio")
@app.route("/books")
@app.route("/link")
def spa_router():
    nxt = request.args.get("next", "")
    if nxt and _SHARE_OPEN.fullmatch(nxt) and get_current_user(): return redirect(nxt)
    return render_template(get_app_template(), settings=cfg())

@app.route("/x/<path:sub>")
def plugin_page(sub):
    """Pages that plugins add to the player (/x/<plugin id>/<page>): the player draws them."""
    return spa_router()

@app.route("/sw.js")
def service_worker():
    """The player's service worker (web/sw.js): it opens at once, and without a connection. Served from the top, so it
    looks after every page, and never kept by browsers (a new version takes over at the next visit)."""
    resp = send_file(str(SCRIPT_DIR / "web" / "sw.js"), mimetype="application/javascript", max_age=0)
    resp.headers["Cache-Control"] = "no-cache"
    resp.headers["Service-Worker-Allowed"] = "/"
    return resp

# The Home Screen icon. iPhones need a square PNG with no see-through parts (they round the corners themselves and
# fill the rest with black); SVG and .ico don't work there. Without an uploaded app icon, Axdio's own (web/icons) is
# used, in the size asked for (?s=180 for iPhones, 192 and 512 for Android and desktop browsers).
DEFAULT_ICON_DIR = SCRIPT_DIR / "web" / "icons"
DEFAULT_ICON_SIZES = (180, 192, 512)

@app.route("/manifest.json")
def manifest_json():
    c = cfg()
    v = str(int(PWA_ICON_FILE.stat().st_mtime)) if PWA_ICON_FILE.exists() else ""
    if v: icons = [{"src": "/api/app-icon?v=" + v, "sizes": "512x512", "type": "image/png", "purpose": p} for p in ("any", "maskable")]
    else: icons = [{"src": f"/api/app-icon?s={n}", "sizes": f"{n}x{n}", "type": "image/png", "purpose": p}
                   for n in DEFAULT_ICON_SIZES[1:] for p in ("any", "maskable")]
    resp = jsonify({
        "id": "/",
        "name": c.get("site_title", "Axdio"),
        "short_name": c.get("site_title", "Axdio"),
        "description": c.get("site_tagline", ""),
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "background_color": "#121212",
        "theme_color": "#121212",
        "categories": ["music", "entertainment"],
        "icons": icons,
    })
    resp.mimetype = "application/manifest+json"
    return resp

@app.route("/favicon.ico")
def custom_favicon():
    if FAVICON_FILE.exists():
        return send_file(FAVICON_FILE, mimetype=_sniff_image(FAVICON_FILE.read_bytes()[:64])[1] or "image/png", max_age=3600)
    return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")

@app.route("/api/app-icon")
def custom_pwa_icon():
    if PWA_ICON_FILE.exists(): return send_file(PWA_ICON_FILE, mimetype="image/png", max_age=3600)
    if FAVICON_FILE.exists():
        # An uploaded favicon stands in when it's a PNG big enough for a Home Screen (a 32-pixel one would be a blur).
        head = FAVICON_FILE.read_bytes()[:24]
        if head[:8] == b"\x89PNG\r\n\x1a\n" and int.from_bytes(head[16:20], "big") >= 120:
            return send_file(FAVICON_FILE, mimetype="image/png", max_age=3600)
    try: size = int(request.args.get("s") or 512)
    except ValueError: size = 512
    size = min((n for n in DEFAULT_ICON_SIZES if n >= size), default=512)
    return send_file(DEFAULT_ICON_DIR / f"icon-{size}.png", mimetype="image/png", max_age=86400)

@app.route("/api/library/version")
def api_library_version():
    with library_cache_lock:
        return jsonify({"version": library_version, "count": cached_prebuilt_count})

# The library tree is the bulk of /api/library/cache (7 MB of JSON for 20,000 songs, ~230 ms to write out on a Pi).
# It only changes with library_version (rebuild_in_memory_tree swaps in a new tree), so it is written out once per
# version and the small, changing parts (storage, settings) are written fresh around it.
_library_json = {"key": None, "body": b""}

def _library_tree_json():
    """The library tree as JSON bytes, made once per library version. Call with library_cache_lock held."""
    if _library_json["key"] != library_version or _library_json.get("tree") is not cached_prebuilt_tree:
        _library_json.update(key=library_version, tree=cached_prebuilt_tree, body=app.json.dumps(cached_prebuilt_tree, separators=(",", ":")).encode())
    return _library_json["body"]

@app.route("/api/library/cache")
def api_library_cache():
    with library_cache_lock:
        tree, count, version = _library_tree_json(), cached_prebuilt_count, library_version
    rest = app.json.dumps({"cached_count": count, "version": version, "storage": get_storage_stats(),
                           "settings": get_public_settings()}, separators=(",", ":")).encode()
    return Response(b'{"library":' + tree + b"," + rest[1:], mimetype="application/json")

@app.route("/api/cover")
def api_cover():
    token = request.args.get("token")
    rel_path = decode_rel_path(token) if token else request.args.get("path")
    return cover_response(rel_path, request.args.get("s"))

# Small copies of covers, for small places (song rows, cards): the embedded art is often 1000+ pixels and hundreds of KB,
# and a row shows it at 48. `s` asks for one (96, 192 or 384 pixels); it's made once, by ffmpeg in the background, and
# kept with the covers. Until it's ready, the full cover is sent, kept only briefly by browsers so they ask again.
THUMB_SIZES = (96, 192, 384)
THUMBS_DIR = COVERS_CACHE_DIR / "small"
import collections
_thumb_q = collections.OrderedDict()
_thumb_cv = threading.Condition()
_thumb_worker = [None]

def _thumb_size(s):
    try: n = int(s)
    except (TypeError, ValueError): return None
    return next((t for t in THUMB_SIZES if t >= n), None)         # larger than the largest: the full cover

def _thumb_path(cover_file, size):
    return THUMBS_DIR / f"{cover_file.stem}-{size}.jpg"

def _want_thumb(cover_file, size):
    with _thumb_cv:
        _thumb_q.pop((cover_file, size), None)
        _thumb_q[(cover_file, size)] = True
        while len(_thumb_q) > 2000: _thumb_q.popitem(last=False)
        if _thumb_worker[0] is None or not _thumb_worker[0].is_alive():
            _thumb_worker[0] = threading.Thread(target=_make_thumbs, daemon=True, name="cover-thumbs")
            _thumb_worker[0].start()
        _thumb_cv.notify()

def _make_thumbs():
    while True:
        with _thumb_cv:
            if not _thumb_q: _thumb_cv.wait(60)
            if not _thumb_q:
                _thumb_worker[0] = None
                return
            (src, size), _ = _thumb_q.popitem(last=True)          # the latest asked for first (what's on screen)
        out = _thumb_path(src, size)
        tmp = out.with_name(out.stem + ".part.jpg")
        try:
            THUMBS_DIR.mkdir(parents=True, exist_ok=True)
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), "-frames:v", "1",
                            "-vf", f"scale=w='min({size},iw)':h='min({size},ih)':force_original_aspect_ratio=decrease:flags=lanczos",
                            "-q:v", "4", str(tmp)], check=True, timeout=30, capture_output=True)
            tmp.replace(out)
        except Exception:
            try: tmp.unlink(missing_ok=True)
            except OSError: pass

def cover_file_for(rel_path):
    """The cached cover image for a song: its own embedded art, else another song's from the same album or artist."""
    if not rel_path: return None
    cover_file = COVERS_CACHE_DIR / f"{hashlib.md5(rel_path.encode()).hexdigest()}.jpg"
    if cover_file.exists(): return cover_file
    with library_cache_lock:
        item = library_cache_data.get(rel_path)
        if not item: return None
        target_album = to_clean_str(item.get("album"), "").lower()
        target_artist = to_clean_str(item.get("artist"), "").lower()
        by_album, by_artist = _cover_index()
        # The first song in library order that shares the album or the artist and has its art cached.
        a, b = by_album.get(target_album, ()) if target_album else (), by_artist.get(target_artist, ()) if target_artist else ()
        for _, r in heapq.merge(a, b):
            other_cov = COVERS_CACHE_DIR / f"{hashlib.md5(r.encode()).hexdigest()}.jpg"
            if other_cov.exists(): return other_cov
    return None

_cover_idx = {"key": None, "maps": ({}, {})}

def _cover_index():
    """Album and artist (lowercase) -> [(library order, path)] of songs with their own art. Made once per library
    version: a song without art used to look through the whole library on every cover request (call with the lock)."""
    key = (cached_prebuilt_tree, len(library_cache_data))        # a new tree object with every rebuild
    if _cover_idx["key"] is None or _cover_idx["key"][0] is not key[0] or _cover_idx["key"][1] != key[1]:
        by_album, by_artist = {}, {}
        for i, (r, other) in enumerate(library_cache_data.items()):
            if not isinstance(other, dict) or not other.get("has_cover"): continue
            al = to_clean_str(other.get("album"), "").lower()
            ar = to_clean_str(other.get("artist"), "").lower()
            if al: by_album.setdefault(al, []).append((i, r))
            if ar: by_artist.setdefault(ar, []).append((i, r))
        _cover_idx.update(key=key, maps=(by_album, by_artist))
    return _cover_idx["maps"]

def cover_response(rel_path, size=None):
    """Cover art for a song (see cover_file_for), or a placeholder. With `size`, a small copy (see THUMB_SIZES)."""
    if FED_REMOTE_RE.match(rel_path or ""): return remote_cover(rel_path)
    if is_source_path(rel_path): return source_cover(rel_path)
    cover_file = cover_file_for(rel_path)
    if cover_file:
        sz = _thumb_size(size) if size else None
        if sz:
            thumb = _thumb_path(cover_file, sz)
            try: fresh = thumb.stat().st_mtime >= cover_file.stat().st_mtime
            except OSError: fresh = False
            if fresh: return send_file(thumb, mimetype="image/jpeg", max_age=2592000)
            _want_thumb(cover_file, sz)
            return send_file(cover_file, mimetype="image/jpeg", max_age=60)
        return send_file(cover_file, mimetype="image/jpeg", max_age=2592000)
    # Kept an hour: art added by a later scan shows up soon after (an edited cover gets a new address anyway).
    return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml", headers={"Cache-Control": "public, max-age=3600"})

# Open Synced & Plain Lyrics Provider
@app.route("/api/lyrics")
def api_lyrics():
    return (lyrics_for(request.args.get("artist", "").strip(), request.args.get("title", "").strip(), request.args.get("album", "").strip(),
                       rel=request.args.get("path", "")))

# --- OWN LYRICS: a song's lyrics file (song.lrc next to it, as the lyrics scanner and other apps keep them), or lyrics
# synced in the player that couldn't be written there (a read-only music folder) in config/lyrics_local. Those come
# before LRCLIB. Only songs in the library are looked up, so `path` can't reach other files.
LYRICS_LOCAL_DIR = CONFIG_DIR / "lyrics_local"
LYRICS_MAX_BYTES = 200 * 1024
_LRC_TIME_RE = re.compile(r"\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
_LRC_META_RE = re.compile(r"^\s*\[[a-z#]+:[^\]]*\]\s*$", re.I)

def _lyrics_rel(rel):
    """`rel` when it is a song of this server's own library (not another server's, a source's), else None."""
    rel = str(rel or "")
    if not rel or FED_REMOTE_RE.match(rel) or is_source_path(rel): return None
    with library_cache_lock: return rel if rel in library_cache_data else None

def _lyrics_store_file(rel):
    return LYRICS_LOCAL_DIR / (hashlib.sha1(rel.encode("utf-8", "surrogatepass")).hexdigest() + ".json")

def _lyrics_payload(text):
    """{"synced", "plain"} from the text of a lyrics file: synced when it has timestamps."""
    text = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    if _LRC_TIME_RE.search(text):
        plain = "\n".join(_LRC_TIME_RE.sub("", l).strip() for l in text.split("\n") if not _LRC_META_RE.match(l)).strip()
        return {"synced": text, "plain": plain or None}
    plain = "\n".join(l.rstrip() for l in text.split("\n") if not _LRC_META_RE.match(l)).strip()
    return {"synced": None, "plain": plain} if plain else None

def own_lyrics(rel):
    """(text, where) of a library song's own lyrics: "store" (synced in the player) or "file" (song.lrc), or (None, None)."""
    rel = _lyrics_rel(rel)
    if not rel: return None, None
    try:
        d = json.loads(_lyrics_store_file(rel).read_text(encoding="utf-8"))
        if d.get("rel") == rel and str(d.get("text") or "").strip(): return str(d["text"]).strip(), "store"
    except (OSError, ValueError, AttributeError): pass
    lrc = (Path(get_real_music_dir()) / rel).with_suffix(".lrc")
    try:
        if lrc.is_file() and lrc.stat().st_size <= LYRICS_MAX_BYTES:
            text = lrc.read_bytes().decode("utf-8-sig", errors="replace")
            if text.strip(): return text.strip(), "file"
    except OSError: pass
    return None, None

def lyrics_editor_allowed(user):
    c = cfg()
    return bool(c.get("feature_lyrics", True) and c.get("feature_lyrics_editor", True)) and _radio_admin(user)

def _clean_lrc(text):
    text = str(text).replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(ch for ch in text if ch in "\n\t" or ord(ch) >= 32 and ord(ch) != 127)
    lines = [l.rstrip() for l in text.split("\n")]
    while lines and not lines[-1]: lines.pop()
    while lines and not lines[0]: lines.pop(0)
    return "\n".join(lines)

def save_own_lyrics(rel, text):
    """Writes a song's lyrics next to it as song.lrc, or into Axdio's own store when the music folder can't be written.
    An empty text takes them off (both places). Returns where they went: "file", "store" or None (taken off)."""
    store, lrc = _lyrics_store_file(rel), (Path(get_real_music_dir()) / rel).with_suffix(".lrc")
    if not text:
        store.unlink(missing_ok=True)
        try: lrc.unlink(missing_ok=True)
        except OSError: pass
        return None
    data = (text + "\n").encode("utf-8")
    tmp = lrc.with_name(f".{lrc.name}.{uuid.uuid4().hex[:6]}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, lrc)
        store.unlink(missing_ok=True)
        return "file"
    except OSError:
        try: tmp.unlink(missing_ok=True)
        except OSError: pass
    LYRICS_LOCAL_DIR.mkdir(parents=True, exist_ok=True)
    _save_json_file(store, {"rel": rel, "text": text, "at": time.time()})
    return "store"

@app.route("/api/lyrics/save", methods=["POST"])
def api_lyrics_save():
    """{path, lrc}: an admin's synced (or plain) lyrics for a song; lrc "" takes them off (Undo of a first save).
    Answers with where they went and the song's own lyrics before, so the player can undo."""
    u = get_current_user()
    if not lyrics_editor_allowed(u): return jsonify({"error": "Only admins can change lyrics."}), 403
    d = _json()
    rel = _lyrics_rel(d.get("path"))
    if not rel: return jsonify({"error": "This song isn't in the library (any more)."}), 400
    text = d.get("lrc")
    if not isinstance(text, str): return jsonify({"error": "Add the lyrics first."}), 400
    if text.strip() == "" and text != "": return jsonify({"error": "Add the lyrics first."}), 400
    text = _clean_lrc(text)
    if len(text.encode("utf-8")) > LYRICS_MAX_BYTES: return jsonify({"error": "These lyrics are too long."}), 400
    if text and storage_refuse(): return storage_refuse()
    if text and not _lyrics_payload(text): return jsonify({"error": "Add the lyrics first."}), 400
    before, _ = own_lyrics(rel)
    if (before or "") == text: return jsonify({"ok": True, "where": None, "previous": before, "unchanged": True})
    where = save_own_lyrics(rel, text)
    lyrics_index_touch(rel)
    with library_cache_lock: name = (library_cache_data.get(rel) or {}).get("title") or Path(rel).stem
    activity("library", f"{'Took off' if not text else 'Saved'} the lyrics of “{name}”", u)
    return jsonify({"ok": True, "where": where, "previous": before})

def lyrics_for(artist, title, album="", rel=None):
    """{"synced": LRC text or None, "plain": text or None}: the song's own lyrics (see OWN LYRICS) when it has them,
    else from LRCLIB, cached in config/lyrics."""
    emb = None
    if rel:
        own, where = own_lyrics(rel)
        p = _lyrics_payload(own) if own else None
        if p: return dict(p, own=where)
        # Lyrics inside the song file: synced ones come before LRCLIB, plain ones only when LRCLIB has none.
        rel = _lyrics_rel(rel)
        emb = _lyrics_payload(embedded_lyrics(Path(get_real_music_dir()) / rel)) if rel else None
        if emb and emb["synced"]: return emb
    if not artist or not title:
        return emb or {"synced": None, "plain": None}
    got = _lrclib_lyrics(artist, title, album)
    if rel and (got.get("synced") or got.get("plain")): lyrics_index_touch(rel)
    if emb and not got.get("synced") and not got.get("plain"): return emb
    return got

def _lrclib_key(artist, title):
    return hashlib.md5(f"{artist}_{title}".lower().encode()).hexdigest()

def _lrclib_lyrics(artist, title, album=""):
    hash_id = _lrclib_key(artist, title)
    lyrics_file = LYRICS_CACHE_DIR / f"{hash_id}.json"
    if lyrics_file.exists():
        try:
            with open(lyrics_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                if data.get("synced"): return data
        except Exception: pass

    clean_title = re.sub(r'(?i)\s*[\(\[](?:feat|ft|with|prod\.|remastered|deluxe|explicit|version).*?[\)\]]', '', title).strip()
    clean_artist = re.split(r'(?i)\s*(?:feat\.?|ft\.?|&|,|\/)\s*', artist)[0].strip()

    try:
        q_dict = {"artist_name": clean_artist, "track_name": clean_title}
        if album and album.lower() not in ["singles", "single", "unknown", ""]:
            q_dict["album_name"] = album
        url = f"https://lrclib.net/api/get?{urllib.parse.urlencode(q_dict)}"
        req = urllib.request.Request(url, headers={"User-Agent": f"Axdio/{AXDIO_VERSION}"})
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode())
            if data.get("syncedLyrics"):
                payload = {"synced": data.get("syncedLyrics"), "plain": data.get("plainLyrics")}
                with open(lyrics_file, "w", encoding="utf-8") as f: json.dump(payload, f)
                return payload
    except Exception: pass

    try:
        q_search = urllib.parse.urlencode({"q": f"{clean_artist} {clean_title}"})
        url_search = f"https://lrclib.net/api/search?{q_search}"
        req_s = urllib.request.Request(url_search, headers={"User-Agent": f"Axdio/{AXDIO_VERSION}"})
        with urllib.request.urlopen(req_s, timeout=4) as resp_s:
            items = json.loads(resp_s.read().decode())
            if items and isinstance(items, list):
                synced_item = next((it for it in items if it.get("syncedLyrics")), None)
                if synced_item:
                    payload = {"synced": synced_item.get("syncedLyrics"), "plain": synced_item.get("plainLyrics")}
                    with open(lyrics_file, "w", encoding="utf-8") as f: json.dump(payload, f)
                    return payload
                plain_item = next((it for it in items if it.get("plainLyrics")), items[0])
                payload = {"synced": plain_item.get("syncedLyrics"), "plain": plain_item.get("plainLyrics")}
                with open(lyrics_file, "w", encoding="utf-8") as f: json.dump(payload, f)
                return payload
    except Exception: pass

    return {"synced": None, "plain": None}

# --- SEARCH BY LYRICS: the lyrics each library song already has here, as plain text in axdio.db (lyrics_index):
# its own (song.lrc or synced in the player), else the ones inside the file's tags, else LRCLIB's fetched before (the
# config/lyrics cache). Nothing is fetched for it. Each row keeps a signature of those sources (the file's and the
# .lrc's times, whether there's a stored or cached copy), so a song is read again only when one of them changed. The
# index is brought up to date in the background after each library change and every few hours; a song whose lyrics
# are saved or fetched is read again straight away. Only this server's own songs are in it (not sources' or other
# servers'), and the search sees what the library does.
LYRICS_INDEX_HOURS = 6
_lyr_state = {"busy": False, "done": 0, "total": 0, "first": True, "version": None, "at": 0.0, "gen": 0}
_lyr_lock = threading.Lock()               # one pass at a time
_lyr_dirty, _lyr_dirty_lock, _lyr_wake = set(), threading.Lock(), threading.Event()
_lyr_results = collections.OrderedDict()   # (gen, query) -> results, the last few searches

def embedded_lyrics(path):
    """The lyrics inside a song file's tags (ID3 USLT/SYLT, Vorbis LYRICS/UNSYNCEDLYRICS, MP4 ©lyr, APE Lyrics), or None."""
    try:
        import mutagen
        audio = mutagen.File(str(path))
        tags = getattr(audio, "tags", None) if audio is not None else None
        if not tags: return None
        for k in list(tags.keys()):
            kl = str(k).lower()
            v = tags[k]
            if kl.startswith("uslt"): text = str(getattr(v, "text", "") or "")
            elif kl.startswith("sylt"): text = "\n".join(str(t) for t, _ in (getattr(v, "text", None) or []))
            elif kl in ("lyrics", "unsyncedlyrics", "unsynced lyrics", "\xa9lyr"): text = "\n".join(map(str, v)) if isinstance(v, list) else str(v)
            else: continue
            text = text.replace("\x00", "").strip()
            if text: return text[:LYRICS_MAX_BYTES]
    except Exception: pass
    return None

def _lyr_norm(s):
    """Text for matching: lower case, no accents, no apostrophes ("don't" = "dont"), other punctuation as spaces."""
    s = unicodedata.normalize("NFKD", str(s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"['’‘`´]", "", s)
    return re.sub(r"[^\w\n]+|_", " ", s).replace(" \n", "\n").replace("\n ", "\n").strip(" ")

def _lyr_cache_files(item, rel):
    """config/lyrics files LRCLIB's lyrics of this song may have been kept in (the player asks with the main artist,
    Subsonic apps with the artist as tagged)."""
    raw = to_clean_str(item.get("artist"), "Unknown Artist")
    main = extract_primary_artist(raw, to_clean_str(item.get("album_artist"), ""))
    title = sanitize_title_and_extract_num(to_clean_str(item.get("title"), _stem(rel)), rel)[0]
    return [LYRICS_CACHE_DIR / f"{_lrclib_key(a, title)}.json" for a in dict.fromkeys((main, raw))]

def _mtime(p):
    try: return p.stat().st_mtime
    except OSError: return 0

def _lyr_read(rel, item, music):
    """(signature, plain lyrics text or "") of a library song."""
    lrc, store = (music / rel).with_suffix(".lrc"), _lyrics_store_file(rel)
    caches = _lyr_cache_files(item, rel)
    sig = "|".join(str(x) for x in [item.get("mtime") or 0, _mtime(lrc), _mtime(store)] + [_mtime(c) for c in caches])
    return sig, lambda: _lyr_text(rel, music, caches)

def _lyr_text(rel, music, caches):
    own, _ = own_lyrics(rel)
    p = _lyrics_payload(own) if own else None
    if not p: p = _lyrics_payload(embedded_lyrics(music / rel))
    if not p:
        for c in caches:
            try: d = json.loads(c.read_text(encoding="utf-8"))
            except (OSError, ValueError): continue
            if isinstance(d, dict) and (d.get("plain") or d.get("synced")):
                p = {"plain": d.get("plain")} if d.get("plain") else _lyrics_payload(d.get("synced")); break
    return ((p or {}).get("plain") or "")[:LYRICS_MAX_BYTES]

def lyrics_index_refresh(only=None):
    """Brings lyrics_index up to date with the library (or just the songs in `only`). Returns how many songs were read."""
    if not _lyr_lock.acquire(blocking=False): return 0
    try:
        with library_cache_lock:
            version = library_version
            items = [(r, i) for r, i in library_cache_data.items() if isinstance(i, dict) and (only is None or r in only)]
        with _db_lock: have = dict(db().execute("SELECT rel, sig FROM lyrics_index").fetchall()) if only is None else {}
        music = Path(get_real_music_dir())
        if only is None: _lyr_state.update(busy=True, done=0, total=len(items))
        rows, read = [], 0
        def flush():
            if not rows: return
            with _db_lock:
                db().executemany("INSERT OR REPLACE INTO lyrics_index (rel, sig, text, norm) VALUES (?, ?, ?, ?)", rows)
            rows.clear(); _lyr_state["gen"] += 1
        for n, (rel, item) in enumerate(items, 1):
            try:
                sig, text = _lyr_read(rel, item, music)
                if only is not None or have.get(rel) != sig:
                    t = text(); read += 1
                    rows.append((rel, sig, t, _lyr_norm(t)))
                    if len(rows) >= 100: flush()
                    if not app.config.get("TESTING") and time.time() - _last_stream[0] < 3: time.sleep(0.5)   # a song just started
            except Exception as ex:
                print(f"[WARN] Couldn't read the lyrics of {rel}: {ex}")
            _lyr_state["done"] = n
        flush()
        if only is None:
            gone = set(have) - {r for r, _ in items}
            if gone:
                with _db_lock: db().executemany("DELETE FROM lyrics_index WHERE rel = ?", [(r,) for r in gone])
                _lyr_state["gen"] += 1
            _lyr_state.update(busy=False, first=False, version=version, at=time.time())
        return read
    finally:
        if only is None: _lyr_state["busy"] = False
        _lyr_lock.release()

def lyrics_index_touch(rel):
    """Read a song's lyrics again soon (they were just saved or fetched)."""
    with _lyr_dirty_lock: _lyr_dirty.add(rel)
    _lyr_wake.set()

def lyrics_indexer():
    time.sleep(20)
    while True:
        try:
            if cfg().get("feature_lyrics", True) and not SCAN.get("running") and not app.config.get("TESTING"):
                if _lyr_state["version"] != library_version or time.time() - _lyr_state["at"] > LYRICS_INDEX_HOURS * 3600:
                    lyrics_index_refresh()
                with _lyr_dirty_lock: dirty = set(_lyr_dirty); _lyr_dirty.clear()
                if dirty: lyrics_index_refresh(dirty)
        except Exception as ex:
            print(f"[WARN] Indexing lyrics failed: {ex}")
        _lyr_wake.wait(timeout=60); _lyr_wake.clear()

def search_lyrics(q, limit=30):
    """Library songs whose lyrics have the words of `q`, best first: [{"path", "line"}], the line being where they are
    (two lines joined with " / " when the words run over into the next)."""
    nq = re.sub(r"\s+", " ", _lyr_norm(q).replace("\n", " ")).strip()
    toks = [t for t in dict.fromkeys(nq.split(" ")) if t][:12]
    if len(nq) < 3 or not toks: return []
    key = (_lyr_state["gen"], nq, limit)
    if key in _lyr_results: return _lyr_results[key]
    sql = "SELECT rel, text, norm FROM lyrics_index WHERE " + " AND ".join("norm LIKE ? ESCAPE '\\'" for _ in toks) + " LIMIT 2000"
    like = ["%" + t.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%" for t in toks]
    with _db_lock: found = db().execute(sql, like).fetchall()
    with library_cache_lock: found = [f for f in found if f[0] in library_cache_data]
    words = [re.compile(r"(?<!\w)" + re.escape(t)) for t in toks]
    phrase = re.compile(r"(?<!\w)" + re.escape(nq))
    out = []
    for rel, text, norm in found:
        lines, nl = text.split("\n"), norm.split("\n")
        if len(lines) != len(nl): lines = nl          # can't happen: _lyr_norm keeps the line breaks
        best = (-1, 0, 1)
        for i, line in enumerate(nl):
            if not line: continue
            if phrase.search(line): sc = 1000
            elif i + 1 < len(nl) and phrase.search(line + " " + nl[i + 1]) and not phrase.search(nl[i + 1]):
                if best[0] < 900: best = (900, i, 2)
                continue
            else: sc = 100 * sum(1 for w in words if w.search(line)) // len(words) + sum(5 for t in toks if t in line) // len(toks)
            if sc > best[0]: best = (sc, i, 1)
        sc, i, span = best
        if sc <= 0: continue
        line = " / ".join(l.strip() for l in lines[i:i + span] if l.strip())
        out.append((-sc, len(norm), rel, line[:300]))
    out.sort()
    res = [{"path": rel, "line": line} for _, _, rel, line in out[:limit]]
    _lyr_results[key] = res
    while len(_lyr_results) > 50: _lyr_results.popitem(last=False)
    return res

@app.route("/api/lyrics/search")
def api_lyrics_search():
    """?q=a line you remember: {"results": [{"path", "line"}], "reading": true until the first indexing pass is done}."""
    if not cfg().get("feature_lyrics", True): return jsonify({"results": [], "off": True})
    q = str(request.args.get("q") or "")[:200]
    try: limit = max(1, min(50, int(request.args.get("n") or 30)))
    except ValueError: limit = 30
    st = _lyr_state
    return jsonify({"results": search_lyrics(q, limit), "reading": bool(st["first"]),
                    "done": st["done"], "total": st["total"]})

@app.route("/api/stream_path")
def stream_by_path():
    token = request.args.get("token")
    rel_path = decode_rel_path(token) if token else request.args.get("path")
    if not rel_path: abort(404)
    if FED_REMOTE_RE.match(rel_path): return remote_stream(rel_path, QUALITY_KBPS.get(request.args.get("q", "")))
    if is_source_path(rel_path): return source_stream(rel_path)
    kbps = QUALITY_KBPS.get(request.args.get("q", ""))
    # The start of the song from this server's own disk, when it's kept there (see START CACHE): it plays at once
    # while the music folder (a network share, a drive that went to sleep) catches up with the rest.
    quick = start_cache_stream(rel_path, kbps)
    if quick is not None: return quick
    file_path = resolve_safe_music_file(rel_path)
    if not file_path or not file_path.exists():
        if library_entry(rel_path) is not None and not (Path(get_real_music_dir()) / rel_path).exists():
            threading.Thread(target=forget_library_paths, args=([rel_path],), daemon=True).start()   # deleted outside Axdio
        abort(404)
    start_cache_want(rel_path, soon=False)     # kept for next time
    return stream_file_response(file_path, rel_path, kbps)

def stream_file_response(file_path, rel_path, kbps=None):
    """The audio for one song: a data saver MP3 when `kbps` is set and possible, else the file (with Range support)."""
    if kbps and cfg().get("feature_transcoding", True) and file_path.suffix.lower() != ".mp3":
        resp = serve_transcoded(file_path, rel_path, kbps)
        if resp is not None: return resp

    if request.headers.get("Range", "bytes=0-").startswith("bytes=0-"):
        _last_stream[0] = time.time()
        # The length of a FLAC from its header, once (the library may not have it): not another read every play.
        if file_path.suffix.lower() == ".flac" and not (library_entry(rel_path) or {}).get("duration"):
            note_duration(rel_path, flac_duration(file_path))
    mime = AUDIO_TYPES.get(file_path.suffix.lower(), "application/octet-stream")
    file_size = file_path.stat().st_size
    range_header = request.headers.get('Range', None)

    if not range_header:
        res = send_file(str(file_path), mimetype=mime, as_attachment=False, conditional=True)
        res.headers['Accept-Ranges'] = 'bytes'
        res.headers['Content-Length'] = str(file_size)
        return res

    # One range only (players never ask for more): "a-b", "a-" or the last n bytes "-n". An end past the file is
    # cut to the file (else Content-Length promises bytes that never come and the player waits); a start past it is 416.
    m = re.match(r'\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$', range_header)
    if not m or not (m.group(1) or m.group(2)):
        byte1, byte2 = 0, file_size - 1          # a range we don't understand: the whole file, as before
    elif not m.group(1):
        byte1, byte2 = max(0, file_size - int(m.group(2))), file_size - 1
    else:
        byte1 = int(m.group(1))
        byte2 = min(int(m.group(2)), file_size - 1) if m.group(2) else file_size - 1
    if byte1 >= file_size or byte1 > byte2:
        return Response(status=416, headers={"Content-Range": f"bytes */{file_size}", "Accept-Ranges": "bytes"})
    length = byte2 - byte1 + 1

    def generate_chunks():
        with open(file_path, 'rb') as f:
            f.seek(byte1)
            remaining = length
            chunk_size = STREAM_CHUNK
            while remaining > 0:
                data = f.read(min(remaining, chunk_size))
                if not data: break
                remaining -= len(data)
                yield data

    resp = Response(generate_chunks(), 206, mimetype=mime, direct_passthrough=True)
    resp.headers.add('Content-Range', f'bytes {byte1}-{byte2}/{file_size}')
    resp.headers.add('Accept-Ranges', 'bytes')
    resp.headers.add('Content-Length', str(length))
    return resp

# ============================================================
# START CACHE: the first seconds of songs, on this server's own disk
# ============================================================
# A music folder on a network share (or a drive that sleeps) can take seconds to answer the first read of a song;
# songs from library sources come from this server's disk and start at once. So the first 2 MB of songs (about 10 s of
# FLAC, a minute of MP3) are kept in config/cache/starts: songs that were played, and songs the player says are likely
# next (the next in the queue, the first songs of a page or a search). A song kept there starts from it straight away,
# and the rest comes from the music folder while that plays. Asking for them also wakes the share's disks early.
# A copy is used only while the file's size and time in the library are the ones it was taken from.
STREAM_CHUNK = 256 * 1024
START_DIR = CONFIG_DIR / "cache" / "starts"
START_BYTES = 2 * 1024 * 1024
_last_stream = [0.0]                     # when the last song started streaming (the analysis waits a moment after it)
_start_q = collections.deque()
_start_waiting = set()
_start_lock = threading.Lock()
_start_wake = threading.Event()
_start_meta = collections.OrderedDict()  # rel -> its copy's description, lately used
_start_count = [0]

def start_cache_on():
    return int(cfg().get("start_cache_mb", 1500) or 0) > 0

def _start_paths(rel):
    h = hashlib.md5(rel.encode("utf-8")).hexdigest()
    return START_DIR / f"{h}.bin", START_DIR / f"{h}.json"

def start_cache_get(rel):
    """The kept start of a song ({"size", "mtime", "len", "path"}), or None when there's none or the file changed."""
    if not rel or rel.startswith("@") or not start_cache_on(): return None
    with library_cache_lock: e = library_cache_data.get(rel)
    if not isinstance(e, dict): return None
    with _start_lock: m = _start_meta.get(rel)
    if m is None:
        binp, jsonp = _start_paths(rel)
        try: m = json.loads(jsonp.read_text())
        except (OSError, ValueError): return None
        m["path"] = str(binp)
        with _start_lock:
            _start_meta[rel] = m
            while len(_start_meta) > 4000: _start_meta.popitem(last=False)
    if m.get("rel") != rel or m.get("mtime") != e.get("mtime") or not os.path.exists(m["path"]): return None
    return m

def _start_forget(rel):
    with _start_lock: _start_meta.pop(rel, None)
    for p in _start_paths(rel): p.unlink(missing_ok=True)

def start_cache_want(rels, soon=True):
    """Keep the starts of these songs (a path, or a list of them); `soon` puts them first."""
    if not start_cache_on(): return
    for rel in ([rels] if isinstance(rels, str) else list(rels))[:12]:
        if not isinstance(rel, str) or not rel or rel.startswith("@"): continue
        with _start_lock:
            if rel in _start_waiting: continue
            if len(_start_q) >= 200: break
            _start_waiting.add(rel)
            if soon: _start_q.appendleft(rel)
            else: _start_q.append(rel)
        _start_wake.set()

def _start_fill(rel):
    with library_cache_lock: e = dict(library_cache_data.get(rel) or {})
    if not e: return
    m = start_cache_get(rel)
    if m:
        try: os.utime(m["path"])            # used lately: kept longest
        except OSError: pass
        return
    p = resolve_safe_music_file(rel)
    if not p: return
    st = p.stat()
    if e.get("mtime") != st.st_mtime: return     # changed since the library read it: the next scan comes first
    with open(p, "rb") as f: data = f.read(START_BYTES)
    if not data: return
    START_DIR.mkdir(parents=True, exist_ok=True)
    binp, jsonp = _start_paths(rel)
    tmp = binp.with_suffix(f".{secrets.token_hex(4)}.part")
    tmp.write_bytes(data)
    os.replace(tmp, binp)
    jsonp.write_text(json.dumps({"rel": rel, "size": st.st_size, "mtime": e.get("mtime"), "len": len(data)}))
    with _start_lock: _start_meta.pop(rel, None)
    _start_count[0] += 1
    if _start_count[0] % 50 == 0: _start_prune()

def _start_prune():
    """Keep the cache under its size (Library: Start cache), dropping the songs not used for longest."""
    cap = int(cfg().get("start_cache_mb", 1500) or 0) * 1024 * 1024
    try: files = sorted(START_DIR.glob("*.bin"), key=lambda f: f.stat().st_mtime, reverse=True)
    except OSError: return
    total = 0
    for f in files:
        try: total += f.stat().st_size
        except OSError: continue
        if total > cap:
            f.unlink(missing_ok=True); f.with_suffix(".json").unlink(missing_ok=True)
    with _start_lock: _start_meta.clear()

def start_cache_worker():
    while True:
        _start_wake.wait()
        with _start_lock:
            if not _start_q: _start_wake.clear(); continue
            rel = _start_q.popleft()
        try: _start_fill(rel)
        except Exception as ex: print(f"[WARN] Couldn't keep the start of {rel}: {ex}")
        finally:
            with _start_lock: _start_waiting.discard(rel)

def start_cache_stream(rel, kbps):
    """A song's audio beginning with its kept start, or None to stream it the usual way. Only for the original file
    (data saver copies are made on this server already) and for players asking from its beginning part."""
    rng = request.headers.get("Range")
    m = re.match(r"bytes=(\d+)-(\d*)$", rng or "")
    if not m: return None
    meta = start_cache_get(rel)
    if not meta: return None
    if kbps and cfg().get("feature_transcoding", True) and not rel.lower().endswith(".mp3"): return None
    size, have = int(meta["size"]), int(meta["len"])
    start = int(m.group(1))
    end = min(int(m.group(2)) if m.group(2) else size - 1, size - 1)
    if start >= have or start > end: return None
    if start == 0: _last_stream[0] = time.time()
    head_path = meta["path"]

    def body():
        with open(head_path, "rb") as f:
            f.seek(start)
            left = min(have, end + 1) - start
            while left > 0:
                data = f.read(min(left, STREAM_CHUNK))
                if not data: return
                left -= len(data)
                yield data
        if end < have: return
        p = resolve_safe_music_file(rel)
        try:
            if not p or p.stat().st_size != size:      # changed behind the library's back: this copy is no good
                _start_forget(rel); return
            with open(p, "rb") as f:
                f.seek(have)
                left = end + 1 - have
                while left > 0:
                    data = f.read(min(left, STREAM_CHUNK))
                    if not data: return
                    left -= len(data)
                    yield data
        except OSError: return

    resp = Response(body(), 206, mimetype=AUDIO_TYPES.get(Path(rel).suffix.lower(), "application/octet-stream"), direct_passthrough=True)
    resp.headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    resp.headers["Accept-Ranges"] = "bytes"
    resp.headers["Content-Length"] = str(end - start + 1)
    start_cache_want(rel, soon=False)              # used: kept longest
    return resp

@app.route("/api/library/warm", methods=["POST"])
def api_library_warm():
    """Songs the player expects to play soon ({"rels": [...]}, up to 12): their starts are kept ready on this server."""
    rels = (request.get_json(silent=True) or {}).get("rels") or []
    if isinstance(rels, list): start_cache_want([r for r in rels if isinstance(r, str) and not FED_REMOTE_RE.match(r)][:12])
    return jsonify({"ok": True})

# --- Connect: see and control what your other devices are playing ---
# Each player reports what it's playing (POST /api/devices/heartbeat: at once when something changes, and every few
# seconds) and waits for news with a long poll (GET /api/devices/wait), which answers as soon as one of the account's
# devices changes or a command for this one arrives. The others show the device that's playing as their own player and
# control it (POST /api/devices/command): play, pause, skip, seek, volume, or play something else there. An account
# plays on one device at a time: when one starts, the one that was playing pauses, the way Spotify Connect does.
# Signed out, the devices on one network are one "account" (connect_owner), but those don't pause each other.
DEVICE_ALIVE = 15          # seconds a device stays listed after it was last heard from (and while it waits)
DEVICE_COMMANDS = ("play", "pause", "toggle", "next", "prev", "seek", "volume", "mute", "shuffle", "repeat", "play_rels", "transfer_playback")
_dev_cv = threading.Condition(device_registry_lock)
_dev_rev = {}              # owner -> counter of changes to the owner's devices
_dev_active = {}           # owner -> the device that played last

def _dev_bump(owner):
    _dev_rev[owner] = _dev_rev.get(owner, 0) + 1
    _dev_cv.notify_all()

def _dev_alive(d, now):
    return d.get("waiting", 0) > 0 or now - d["last_seen"] <= DEVICE_ALIVE

def _dev_prune(owner, now):
    devs = active_devices.get(owner) or {}
    gone = [i for i, d in devs.items() if not _dev_alive(d, now)]
    for i in gone:
        devs.pop(i, None); device_command_queues.pop(i, None)
        if _dev_active.get(owner) == i: _dev_active.pop(owner, None)
    if gone: _dev_bump(owner)
    return devs

def _dev_pos(st, now):
    """Where a device's song is now, from what it last said and when."""
    pos = st.get("currentTime") or 0
    if st.get("playing"): pos += max(0.0, now - (st.get("at") or now))
    dur = st.get("duration") or 0
    return min(pos, dur) if dur else pos

def _dev_num(v, lo, hi, default=0.0):
    try: v = float(v)
    except (TypeError, ValueError): return default
    return min(hi, max(lo, v)) if v == v else default

def _dev_state(raw, now):
    raw = raw if isinstance(raw, dict) else {}
    st = {"playing": bool(raw.get("playing")), "rel_path": str(raw.get("rel_path") or "")[:1000],
          "currentTime": _dev_num(raw.get("currentTime"), 0, 86400), "duration": _dev_num(raw.get("duration"), 0, 86400),
          "volume": _dev_num(raw.get("volume"), 0, 1, 1.0), "muted": bool(raw.get("muted")), "shuffle": bool(raw.get("shuffle")),
          "repeat": int(_dev_num(raw.get("repeat"), 0, 2)), "remote": bool(raw.get("remote")), "at": now,
          "can": [c for c in raw.get("can") or [] if c in DEVICE_COMMANDS] if isinstance(raw.get("can"), list) else []}
    tr = raw.get("track")
    if isinstance(tr, dict):
        tr = {k: v for k, v in tr.items() if k in ("title", "artist", "album", "cover", "item")}
        if len(json.dumps(tr, default=str)) <= 6000: st["track"] = tr
    if not st["rel_path"]: st["playing"] = False
    return st

def _dev_changed(old, new):
    if not old: return True
    if any(old.get(k) != new.get(k) for k in ("playing", "rel_path", "volume", "muted", "shuffle", "repeat", "remote", "duration")): return True
    return abs(_dev_pos(old, new["at"]) - new["currentTime"]) > 2.5         # a seek (playing drifts a little)

def _dev_view(owner, me, now, commands=None):
    devs = _dev_prune(owner, now)
    out = [{"id": d["id"], "name": d["name"], "kind": d.get("kind") or "", "is_active": now - d["last_seen"] <= 6 or d.get("waiting", 0) > 0,
            "me": d["id"] == me, "state": d.get("state", {})} for d in devs.values()]
    out.sort(key=lambda d: (not d["me"], d["name"].lower()))
    res = {"success": True, "rev": _dev_rev.get(owner, 0), "now": now, "active": _dev_active.get(owner) or "", "devices": out}
    if commands is not None:
        res["commands"] = commands
        res["command"] = commands[0] if commands else None             # players from before 2.23 read one command
    return res

def _dev_meta(st):
    """A device's song as note_presence takes it (what a source's song is called, which the server doesn't know)."""
    tr = st.get("track") or {}
    item = tr.get("item") if isinstance(tr.get("item"), dict) else {}
    if not tr.get("title"): return None
    cover = str(item.get("cover") or tr.get("cover") or "")
    if cover.startswith("/api/sources/"):
        # The player's copy of a source's artwork ("/api/sources/<id>/art?u=…"): the artwork itself, for Discord.
        cover = (urllib.parse.parse_qs(urllib.parse.urlsplit(cover).query).get("u") or [""])[0]
    return {"title": str(tr["title"])[:200], "artist": str(tr.get("artist") or "")[:200], "album": str(tr.get("album") or "")[:200],
            "cover": cover[:1000] if cover.startswith("https://") else "", "duration": st.get("duration") or 0}

def _dev_take(did):
    return device_command_queues.pop(did, []) if did else []

def _dev_queue(owner, did, cmd):
    q = device_command_queues.setdefault(did, [])
    if cmd["type"] in ("seek", "volume", "mute"): q[:] = [c for c in q if c["type"] != cmd["type"]]   # only the last one counts
    q.append(cmd)
    del q[:-20]
    _dev_bump(owner)

def _dev_started(owner, did, now):
    """This device just started playing: it's the one that plays now, and (for an account) the one before it pauses."""
    _dev_active[owner] = did
    if owner.startswith("guest@"): return
    for oid, o in (active_devices.get(owner) or {}).items():
        st = o.get("state") or {}
        if oid != did and st.get("playing") and not st.get("remote"):
            st.update(currentTime=_dev_pos(st, now), playing=False, at=now)
            o["held"] = now
            _dev_queue(owner, oid, {"type": "pause", "from": did, "why": "elsewhere", "at": now})

@app.route("/api/devices/heartbeat", methods=["POST"])
def api_devices_heartbeat():
    user = connect_owner()
    data = request.get_json(silent=True) or {}
    device_id = str(data.get("device_id") or "")[:64]
    if not device_id:
        return jsonify({"error": "Missing device_id"}), 400
    now = time.time()
    with _dev_cv:
        devs = active_devices.setdefault(user, {})
        d = devs.get(device_id)
        st = _dev_state(data.get("state"), now)
        name, kind = str(data.get("device_name") or "Web Player")[:60], str(data.get("kind") or "")[:20]
        if not d:
            d = devs[device_id] = {"id": device_id, "name": name, "kind": kind, "last_seen": now, "state": {}, "waiting": 0}
        old = d.get("state") or {}
        if device_command_queues.get(device_id) or (st["playing"] and not old.get("playing") and now - d.get("held", 0) < 4):
            # Said before it got the commands waiting for it (or the pause it was just sent): what it'll do once it
            # has them is what the others see until then.
            st = old or st
        changed = _dev_changed(old, st) or d["name"] != name
        d.update(name=name, kind=kind or d.get("kind", ""), last_seen=now, state=st)
        if st["playing"] and not old.get("playing"): _dev_started(user, device_id, now)
        if changed: _dev_bump(user)
        res = _dev_view(user, device_id, now, _dev_take(device_id))
        playing_here = st["playing"] or _dev_active.get(user) == device_id
    if not user.startswith("guest@"):
        # What the account is playing (for friends and Discord): only from the device that's playing it.
        if playing_here and not st["remote"]: note_presence(user, st["rel_path"], st["playing"], st["currentTime"], _dev_meta(st))
        res["sv"] = social_version(user)
    return jsonify(res)

@app.route("/api/devices/wait")
def api_devices_wait():
    """Long poll: answers as soon as one of the account's devices changes, or a command for this one arrives (or
    after 25 s). While a device waits, it counts as there."""
    user = connect_owner()
    did = str(request.args.get("device_id") or "")[:64]
    since = request.args.get("rev", type=int, default=-1)
    deadline = time.time() + 25
    with _dev_cv:
        d = (active_devices.get(user) or {}).get(did)
        if d: d["waiting"] = d.get("waiting", 0) + 1
        try:
            while _dev_rev.get(user, 0) == since and not device_command_queues.get(did) and time.time() < deadline:
                _dev_cv.wait(timeout=min(10, max(0.05, deadline - time.time())))
                _dev_prune(user, time.time())
        finally:
            if d:
                d["waiting"] = max(0, d.get("waiting", 1) - 1)
                d["last_seen"] = time.time()
        now = time.time()
        mine = d is not None and (active_devices.get(user) or {}).get(did) is d
        return jsonify(_dev_view(user, did, now, _dev_take(did) if mine else []))

@app.route("/api/devices/list", methods=["GET"])
def api_devices_list():
    user = connect_owner()
    with _dev_cv:
        return jsonify(_dev_view(user, str(request.args.get("device_id") or ""), time.time()))

@app.route("/api/devices/command", methods=["POST"])
def api_devices_command():
    """Control another device: {"target": id, "type": "play" | "pause" | "toggle" | "next" | "prev" | "seek" (pos) |
    "volume" (volume) | "mute" (on) | "shuffle" (on) | "repeat" (mode) | "play_rels" (rels, index, items, ctx, shuffle)}."""
    user = connect_owner()
    data = request.get_json(silent=True) or {}
    target, kind = str(data.get("target") or ""), str(data.get("type") or "")
    if kind not in DEVICE_COMMANDS or kind == "transfer_playback":
        return jsonify({"error": "Unknown command"}), 400
    now = time.time()
    cmd = {"type": kind, "from": str(data.get("from") or "")[:64], "at": now}
    if kind == "seek": cmd["pos"] = _dev_num(data.get("pos"), 0, 86400)
    if kind == "volume": cmd["volume"] = _dev_num(data.get("volume"), 0, 1, 1.0)
    if kind in ("mute", "shuffle"): cmd["on"] = bool(data.get("on"))
    if kind == "repeat": cmd["mode"] = int(_dev_num(data.get("mode"), 0, 2))
    if kind == "play_rels":
        rels = [str(r)[:1000] for r in (data.get("rels") or []) if isinstance(r, str)][:500]
        if not rels: return jsonify({"error": "Nothing to play"}), 400
        items = data.get("items") if isinstance(data.get("items"), dict) else {}
        items = {k: v for k, v in list(items.items())[:100] if k in rels and isinstance(v, dict)}
        if len(json.dumps(items, default=str)) > 200000: items = {}
        ctx = data.get("ctx") if isinstance(data.get("ctx"), dict) else {}
        cmd.update(rels=rels, index=int(_dev_num(data.get("index"), -1, len(rels) - 1, -1)), items=items, shuffle=bool(data.get("shuffle")),
                   ctx={k: str(ctx.get(k) or "")[:300] for k in ("type", "ref", "name", "recent")})
    with _dev_cv:
        devs = _dev_prune(user, now)
        d = devs.get(target)
        if not d: return jsonify({"success": False, "error": "That device isn't there anymore"}), 404
        st = d.setdefault("state", {})
        # What it'll do, shown at once (it says what it really did when it does it).
        if st:
            pos = _dev_pos(st, now)
            if kind == "pause": st.update(currentTime=pos, playing=False, at=now)
            elif kind in ("play", "toggle") and st.get("rel_path"): st.update(currentTime=pos, playing=kind == "play" or not st.get("playing"), at=now)
            elif kind == "seek": st.update(currentTime=cmd["pos"], at=now)
            elif kind == "volume": st.update(volume=cmd["volume"], muted=False)
            elif kind == "mute": st["muted"] = cmd["on"]
            elif kind == "shuffle": st["shuffle"] = cmd["on"]
            elif kind == "repeat": st["repeat"] = cmd["mode"]
        if kind in ("play", "play_rels") or (kind == "toggle" and st.get("playing")): _dev_started(user, target, now)
        _dev_queue(user, target, cmd)
        return jsonify(_dev_view(user, cmd["from"], now))

@app.route("/api/devices/transfer", methods=["POST"])
def api_devices_transfer():
    user = connect_owner()
    data = request.get_json(silent=True) or {}
    target_id = data.get("target_device_id")
    playback = data.get("playback") if isinstance(data.get("playback"), dict) else {}
    if not target_id:
        return jsonify({"error": "Missing target_device_id"}), 400
    now = time.time()
    with _dev_cv:
        if target_id not in _dev_prune(user, now):
            return jsonify({"success": False, "error": "Device is unreachable"}), 404
        _dev_queue(user, target_id, {"type": "transfer_playback", "playback": playback, "timestamp": now, "at": now})
    return jsonify({"success": True})

# --- Live library changes: what's changed on one device shows up on the others at once ---
# Every save of an account (save_users) compares the parts its players show (likes, playlists, settings, history…)
# with the last save and, when one changed, adds a numbered entry to the account's change list naming what changed
# and which device changed it (the X-Axdio-Device header the players send). The players wait for the next number
# with a long poll (GET /api/changes/wait, like Connect's) and fetch again only what changed, ignoring their own
# changes. Numbers start from the time the server started, so a player that was away longer than the list remembers,
# or from before a restart, is told to fetch everything again ("reset").
CHANGE_KINDS = {"liked_songs": "liked", "subsonic_starred": "liked", "playlists": "playlists", "smart_playlists": "smart",
                "preferences": "prefs", "history": "history", "offline_tracks": "downloads", "book_progress": "books",
                "display_name": "profile", "avatar": "profile"}
CHANGE_ALL = sorted(set(CHANGE_KINDS.values()) | {"collab", "friends"})
CHANGES_WAIT = 25          # seconds a long poll waits before answering "nothing new"
CHANGES_KEPT = 100         # entries kept per account
_chg_cv = threading.Condition()
_chg_base = int(time.time() * 1000)
_chg = {}                  # username -> {"seq": n, "log": deque of (seq, kinds, device)}
_chg_fp = {}               # username -> {key: fingerprint of what was last saved}

def change_device():
    """The device that's making this request's changes (its Connect id), if it said."""
    return str(request.headers.get("X-Axdio-Device") or "")[:80] if has_request_context() else ""

def changes_note(user, kinds, device=None):
    """Tell the account's players that these parts of it changed."""
    kinds = sorted(set(k for k in kinds if k))
    if not user or not kinds: return
    device = change_device() if device is None else device
    with _chg_cv:
        c = _chg.setdefault(user, {"seq": _chg_base, "log": collections.deque(maxlen=CHANGES_KEPT)})
        c["seq"] += 1
        c["log"].append((c["seq"], kinds, device))
        _chg_cv.notify_all()

def _chg_fingerprints(rec):
    return {k: hash(json.dumps(rec.get(k), sort_keys=True, default=str)) for k in CHANGE_KINDS}

def changes_saved(user, rec, old_blob):
    """An account was just saved: note the parts its players show that changed (called by save_users)."""
    try:
        new = _chg_fingerprints(rec)
        old = _chg_fp.get(user)
        if old is None and old_blob:
            try: old = _chg_fingerprints(json.loads(old_blob))
            except ValueError: old = None
        _chg_fp[user] = new
        if old is not None: changes_note(user, [CHANGE_KINDS[k] for k in new if new[k] != old.get(k)])
    except Exception as ex:
        print(f"[WARN] Noting changes failed: {ex}")

def _chg_view(user, since, device):
    c = _chg.get(user) or {"seq": _chg_base, "log": ()}
    seq, log = c["seq"], list(c["log"])
    if since < 0: return {"seq": seq, "kinds": [], "reset": False}
    oldest = log[0][0] - 1 if log else seq
    if since > seq or since < oldest: return {"seq": seq, "kinds": CHANGE_ALL, "reset": True}
    kinds = set()
    for n, ks, dev in log:
        if n > since and not (device and dev == device): kinds.update(ks)
    return {"seq": seq, "kinds": sorted(kinds), "reset": False}

@app.route("/api/changes/wait")
def api_changes_wait():
    """Long poll: answers as soon as the account changes after `since` (or after 25 s) with the new number and what
    changed ({"seq", "kinds", "reset"}), leaving out the changes `device` made itself. Without `since`, answers at once
    with the number to start from."""
    user = get_current_user()
    if not user: return jsonify({"error": "Sign in to sync your library"}), 401
    since = request.args.get("since", type=int, default=-1)
    device = str(request.args.get("device") or "")[:80]
    deadline = time.time() + CHANGES_WAIT
    with _chg_cv:
        while since >= 0 and (_chg.get(user) or {}).get("seq", _chg_base) == since and time.time() < deadline:
            _chg_cv.wait(timeout=min(10, max(0.05, deadline - time.time())))
        res = _chg_view(user, since, device)
    return jsonify(res), 200, {"Cache-Control": "no-store"}

# User Auth & Profile Settings Endpoints
@app.route("/api/user/sync", methods=["GET", "POST"])
def user_sync_data():
    username = get_current_user()
    if not username:
        return jsonify({"authenticated": False, "liked_songs": [], "playlists": {}, "offline_tracks": [], "history": []})
    with users_lock:
        u = users_data.get(username, {})
        if request.method == "POST":
            data = request.json or {}
            for k in ["liked_songs", "playlists", "offline_tracks"]:
                if k in data: u[k] = data[k]
            save_users(username)
            return jsonify({"success": True})
        return jsonify({
            "authenticated": True, "username": username,
            "display_name": u.get("display_name", username.capitalize()),
            "avatar": u.get("avatar", ""),
            "preferences": u.get("preferences", {}),
            "liked_songs": u.get("liked_songs", []), "playlists": u.get("playlists", {}),
            "offline_tracks": u.get("offline_tracks", []), "history": u.get("history", []),
            "discord": {k: (u.get("discord") or {}).get(k, "") for k in ("username", "name")} if u.get("discord") else None,
            "password_login": u.get("password_login", True) is not False, "presence": bool(u.get("presence")),
        })

@app.route("/api/user/profile", methods=["GET", "POST"])
def user_profile_endpoint():
    username = get_current_user()
    if not username:
        return jsonify({"error": "Authentication required"}), 401

    with users_lock:
        u = users_data.get(username, {})
        if request.method == "POST":
            data = request.json or {}
            if "display_name" in data:
                u["display_name"] = str(data["display_name"]).strip()[:32]
            if "avatar" in data:
                av = str(data["avatar"] or "").strip()
                if av != u.get("avatar", ""):
                    if av and not re.match(r"https?://", av, re.I):
                        return jsonify({"error": "Upload a photo instead, or use an http(s) image link."}), 400
                    drop_avatar_file(u)
                    u["avatar"] = av[:500]
            if "preferences" in data and isinstance(data["preferences"], dict):
                u.setdefault("preferences", {}).update(data["preferences"])
            save_users(username)
            return jsonify({"success": True, "display_name": u.get("display_name"), "preferences": u.get("preferences")})

        # Calculate top artists & listening metrics from user play history
        history = u.get("history", [])
        artist_counts = Counter()
        total_plays = sum(h.get("count", 1) for h in history)
        
        with library_cache_lock:
            for item in history:
                rp = item.get("rel_path")
                meta = library_cache_data.get(rp)
                if meta and meta.get("artist"):
                    artist_counts[meta["artist"]] += item.get("count", 1)

        top_artists = [art for art, _ in artist_counts.most_common(5)]

        return jsonify({
            "username": username,
            "display_name": u.get("display_name", username.capitalize()),
            "avatar": u.get("avatar", ""),
            "created": u.get("created", "2026-01-01"),
            "liked_count": len(u.get("liked_songs", [])),
            "playlist_count": len(u.get("playlists", {})),
            "total_plays": total_plays,
            "top_artists": top_artists,
            "preferences": u.get("preferences", {})
        })

# Profile photos: re-encoded by ffmpeg to a 512 px square JPEG (which also drops camera and location data)
# and stored in config/avatars under a random name, so each upload gets a new URL that can be cached forever.
AVATAR_MAX_BYTES = 10 * 1024 * 1024
_AVATAR_DEMUXERS = {"jpeg": "jpeg_pipe", "png": "png_pipe", "webp": "webp_pipe", "gif": "gif"}
_AVATAR_URL = re.compile(r"/api/avatar/([0-9a-f]{20})\.jpg")

def _avatar_kind(data):
    if data[:3] == b"\xff\xd8\xff": return "jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n": return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP": return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"): return "gif"
    return None

def avatar_file(url):
    m = _AVATAR_URL.fullmatch(url or "")
    return AVATAR_DIR / f"{m.group(1)}.jpg" if m else None

def drop_avatar_file(rec):
    """Delete a user's uploaded photo from disk (the record keeps its avatar field; callers reset it)."""
    f = avatar_file(rec.get("avatar"))
    if f: f.unlink(missing_ok=True)

def save_avatar(data):
    """Store an uploaded image as a profile photo. Returns its URL, or raises ValueError with a message for the user."""
    kind = _avatar_kind(data)
    if not kind: raise ValueError("Use a JPEG, PNG, WebP or GIF image.")
    AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    name = secrets.token_hex(10)
    src, out = AVATAR_DIR / f".{name}.upload", AVATAR_DIR / f"{name}.jpg"
    try:
        src.write_bytes(data)
        # The demuxer is fixed to the sniffed image type so ffmpeg never treats the upload as a playlist or other format.
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file", "-f", _AVATAR_DEMUXERS[kind], "-i", str(src),
                        "-filter_complex", "color=c=0x282828:s=512x512[bg];[0:v]crop='min(iw,ih)':'min(iw,ih)',scale=512:512:flags=lanczos[fg];"
                        "[bg][fg]overlay=format=auto:shortest=1,format=yuvj420p",
                        "-frames:v", "1", "-q:v", "3", str(out)], check=True, capture_output=True, timeout=30)
        if not out.exists() or out.stat().st_size < 100: raise ValueError
    except Exception:
        out.unlink(missing_ok=True)
        raise ValueError("That image couldn't be read. Try a JPEG or PNG.")
    finally:
        src.unlink(missing_ok=True)
    return f"/api/avatar/{name}.jpg"

@app.route("/api/user/avatar", methods=["POST", "DELETE"])
def user_avatar():
    username = _me()
    if request.method == "DELETE":
        with users_lock:
            rec = users_data[username]
            drop_avatar_file(rec)
            rec["avatar"] = ""
            save_users(username)
        return jsonify({"ok": True, "avatar": ""})
    if not cfg().get("feature_avatars", True): return jsonify({"error": "Profile photos are turned off on this server."}), 403
    f = request.files.get("file")
    data = f.read(AVATAR_MAX_BYTES + 1) if f else request.get_data(cache=False)
    if not data: return jsonify({"error": "No image received."}), 400
    if len(data) > AVATAR_MAX_BYTES: return jsonify({"error": "That image is over 10 MB."}), 413
    try: url = save_avatar(data)
    except ValueError as ex: return jsonify({"error": str(ex)}), 400
    with users_lock:
        rec = users_data.get(username)
        if rec is None:
            avatar_file(url).unlink(missing_ok=True)
            return jsonify({"error": "Sign in first."}), 401
        drop_avatar_file(rec)
        rec["avatar"] = url
        save_users(username)
    return jsonify({"ok": True, "avatar": url})

@app.route("/api/avatar/<name>")
def serve_avatar(name):
    f = avatar_file("/api/avatar/" + name)
    if not f or not f.exists(): abort(404)
    resp = send_file(f, mimetype="image/jpeg", max_age=31536000)
    resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return resp

@app.route("/api/user/change_password", methods=["POST"])
def user_change_password():
    username = get_current_user()
    if not username:
        return jsonify({"error": "Authentication required"}), 401

    data = request.json or {}
    old_pw = data.get("old_password") or ""
    new_pw = data.get("new_password") or ""

    err = _check_password(new_pw)
    if err: return jsonify({"error": err}), 400

    with users_lock:
        u = users_data.get(username, {})
        if u.get("password_login") is not False and not verify_pw(old_pw, u.get("password", "")):
            return jsonify({"error": "Current password is incorrect"}), 400

        u["password"] = hash_pw(new_pw)
        u["password_login"] = True
        save_users(username)

    return jsonify({"success": True, "message": "Password updated successfully"})

@app.route("/api/user/record_play", methods=["POST"])
def user_record_play():
    username = get_current_user()
    if not username: return jsonify({"success": False})
    rel_path = (request.json or {}).get("rel_path")
    if not rel_path: return jsonify({"error": "No track specified"}), 400
    if is_source_path(rel_path): return jsonify({"success": True, "skipped": "not in the library yet"})
    record_play_for(username, rel_path)
    return jsonify({"success": True})

def record_play_for(username, rel_path):
    with users_lock:
        u = users_data.get(username, {})
        history = u.setdefault("history", [])
        for item in history:
            if item.get("rel_path") == rel_path:
                item["count"] = item.get("count", 1) + 1
                item["last_played"] = datetime.now().isoformat()
                break
        else:
            history.insert(0, {"rel_path": rel_path, "count": 1, "last_played": datetime.now().isoformat()})
            u["history"] = history[:1000]
        save_users(username)
    log_play(username, rel_path)

@app.route("/admin/setup", methods=["GET", "POST"])
def admin_setup_page():
    c = cfg()
    if c.get("admin_user") and c.get("admin_password"):
        return redirect(url_for("admin_login_page"))
    error = None
    if request.method == "POST":
        u, p, p_c = request.form.get("username", "").strip(), request.form.get("password", ""), request.form.get("confirm_password", "")
        if not u: error = "Choose an admin username."
        elif len(p) < 8: error = "Use at least 8 characters for the admin password."
        elif p != p_c: error = "The passwords don't match."
        else:
            cfg_save({"admin_user": u, "admin_password": hash_pw(p)})
            session["is_admin"] = True
            session["admin_user"] = u
            session.permanent = True
            activity("admin_setup", "Created the admin account", u)
            return redirect(url_for("admin_dashboard"))
    return render_template("admin_login.html", settings=c, error=error, is_setup=True)

@app.route('/mobile')
@app.route('/mobile.html')
def serve_mobile_page():
    import os
    from flask import send_from_directory, make_response
    base_dir = os.path.dirname(os.path.abspath(__file__))
    resp = make_response(send_from_directory(os.path.join(base_dir, 'web'), 'mobile.html'))
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    return resp

# ============================================================
# AXDIO COMPREHENSIVE ADMIN CONTROLLER
# ============================================================
import subprocess, threading, collections, urllib.request, urllib.parse
import json, shutil, os, glob, re, time, signal, hashlib, traceback
from pathlib import Path

def get_real_music_dir():
    return str(Path(config["music_dir"]).resolve())


admin_scrape_state = {"status": "idle", "logs": collections.deque(maxlen=400), "scraped": 0, "total": 0, "scanned": 0}
scrape_lock = threading.Lock()

admin_lyrics_state = {"status": "idle", "logs": collections.deque(maxlen=400), "fetched": 0, "total": 0, "scanned": 0}
lyrics_lock = threading.Lock()

def clean_filename(text, fallback="Unknown"):
    if not text: return fallback
    s = re.sub(r'[\\/*?:"<>|]', "", str(text).strip()).strip(". ")
    return s if s else fallback

# ============================================================
# AUDIO IDENTITY VERIFICATION
# Catalog metadata is only ever attached to audio whose Chromaprint fingerprint
# matches that song's catalog preview (Deezer / iTunes 30 s clips). Measured on
# this library: same recording ~0.05 bit-error rate, different songs 0.42-0.48.
# ============================================================
import struct, tempfile, unicodedata, uuid, array
try:
    from rapidfuzz import fuzz as _fuzz
    def _ratio(a, b): return _fuzz.ratio(a, b)
except Exception:
    import difflib
    def _ratio(a, b): return difflib.SequenceMatcher(None, a, b).ratio() * 100

FP_MATCH_BER = 0.20
FP_MISMATCH_BER = 0.33
FP_ITEM_SEC = 1365 / 11025        # Chromaprint frame hop
FP_WINDOW_SEC = 150               # catalog previews normally sit in the first two minutes
WORK_DIR = Path(tempfile.gettempdir()) / "axdio_work"
QUARANTINE_DIR = CONFIG_DIR / "quarantine"          # copies kept before 2.11; an admin deletes them under Library audit
QUARANTINE_INDEX = QUARANTINE_DIR / "index.json"
REMOVED_LOG = CONFIG_DIR / "removed.json"             # what was deleted or replaced, when and why (no copies)
AUDIT_DB_FILE = CONFIG_DIR / "library_audit.json"
shutil.rmtree(WORK_DIR, ignore_errors=True)


class SourceBlocked(Exception):
    """A plugin's source asked it to slow down (bot verification, rate limits). Retrying right away only makes it
    worse, so the batch it was part of stops. The message says why."""


def _work_path(suffix):
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    return WORK_DIR / f"{uuid.uuid4().hex}{suffix}"


def _load_json_file(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f: return json.load(f)
    except Exception: return default


def _save_json_file(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


# --- HTTP (per-host throttled: Deezer allows 50 req / 5 s, iTunes ~20 req / min) ---
_http_lock = threading.Lock()
_http_next = {}
_http_blocked_until = {}

def http_json(url, host_gap=0.15, timeout=15, retries=3, agent=None):
    host = urllib.parse.urlparse(url).netloc
    if _http_blocked_until.get(host, 0) > time.time(): return None
    for attempt in range(retries):
        with _http_lock:
            now = time.time()
            slot = max(now, _http_next.get(host, 0))
            _http_next[host] = slot + host_gap
        if slot > now: time.sleep(slot - now)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": agent or "Mozilla/5.0 (Axdio Music Server)"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read().decode("utf-8"))
            err = data.get("error") if isinstance(data, dict) else None
            if isinstance(err, dict) and err.get("code") == 4:   # Deezer quota exceeded
                time.sleep(5)
                continue
            return data
        except urllib.error.HTTPError as e:
            if e.code in (403, 429) and "itunes" in host:
                _http_blocked_until[host] = time.time() + 90   # iTunes rate limit: back off instead of queueing
                return None
            if e.code in (403, 429, 500, 502, 503): time.sleep(3 * (attempt + 1)); continue
            return None
        except Exception:
            time.sleep(1 + attempt)
    return None


def fetch_bytes(url, timeout=20, limit=15 * 1024 * 1024):
    if not url: return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r: return r.read(limit)
    except Exception: return None


# --- Fingerprints ---
def audio_fingerprint(path, max_seconds=None):
    cmd = ["ffmpeg", "-v", "error", "-nostdin"]
    if max_seconds: cmd += ["-t", str(max_seconds)]
    cmd += ["-i", str(path), "-vn", "-ac", "1", "-f", "chromaprint", "-fp_format", "raw", "-"]
    try: out = subprocess.run(cmd, capture_output=True, timeout=900).stdout
    except Exception: return []
    n = len(out) // 4
    return list(struct.unpack("<%dI" % n, out[:n * 4])) if n else []


def fingerprint_similarity(ref, sample):
    """Best alignment of a catalog preview inside a track: (bit_error_rate, offset_seconds)."""
    n, m = len(ref), len(sample)
    if n < 40 or m < 40: return 1.0, 0.0
    min_overlap = max(40, int(min(n, m) * 0.6))
    best_ber, best_off = 1.0, 0
    for off in range(min_overlap - n, m - min_overlap + 1):
        lo, hi = max(0, -off), min(n, m - off)
        errs = cnt = 0
        for i in range(lo, hi, 4):        # coarse pass on every 4th frame
            errs += (ref[i] ^ sample[i + off]).bit_count()
            cnt += 1
        ber = errs / (cnt * 32.0)
        if ber < best_ber: best_ber, best_off = ber, off
    lo, hi = max(0, -best_off), min(n, m - best_off)
    errs = sum((ref[i] ^ sample[i + best_off]).bit_count() for i in range(lo, hi))
    return errs / ((hi - lo) * 32.0), best_off * FP_ITEM_SEC


# --- Title / artist matching ---
_VERSION_MARKERS = [
    ("live", r"\blive\b"),
    ("remix", r"\b(?:re-?mix|rmx|rework|bootleg|flip|vip|mashup|dub)\b|(?<!original )(?<!radio )(?<!album )\bmix\b"),
    ("acoustic", r"\bacoustic\b|\bunplugged\b"),
    ("instrumental", r"\binstrumental\b"),
    ("acapella", r"\ba\s*cap+el+a\b|\bacap+el+a\b"),
    ("karaoke", r"\bkaraoke\b"),
    ("sped", r"\bsped\s*up\b|\bnightcore\b"),
    ("slowed", r"\bslowed\b|\breverb\b"),
    ("extended", r"\bextended\b"),
    ("radio", r"\bradio\s+(?:edit|version|mix)\b"),
    ("demo", r"\bdemo\b"),
    ("cover", r"\bcover\b"),
    ("mixed", r"\bmixed\b"),
    ("8d", r"\b8d\b"),
    ("orchestral", r"\borchestral\b|\bpiano version\b|\bstrings? version\b"),
]
_FEAT_RE = re.compile(r"(?i)[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s[^\)\]]*[\)\]]|\s-\s*(?:feat\.?|ft\.?|featuring|with)\s.*$|\s(?:feat\.?|ft\.?|featuring)\s.*$")
_FROM_RE = re.compile(r"(?i)[\(\[]\s*from\s[^\)\]]*[\)\]]|\s-\s*from\s.*$")
_NOISE_RE = re.compile(r"(?i)\b(?:(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?|explicit(?:\s+version)?|clean(?:\s+version)?|album version|single version|original (?:mix|version)|mono|stereo|bonus track|deluxe(?:\s+(?:edition|version))?)\b")


def _norm(s):
    s = unicodedata.normalize("NFKD", str(s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("&", "and")
    return re.sub(r"[\W_]+", "", s)


def version_markers(text):
    t = str(text or "").lower()
    return frozenset(name for name, pat in _VERSION_MARKERS if re.search(pat, t))


def title_key(title):
    t = _NOISE_RE.sub(" ", _FROM_RE.sub(" ", _FEAT_RE.sub(" ", str(title or ""))))
    return _norm(t), version_markers(title)


def title_match(label_title, other_title, allow_version_diff=False):
    """(matches, exact). Bracketed text stays significant: 'Pt. 1' is not 'Pt. 7'."""
    (a, am), (b, bm) = title_key(label_title), title_key(other_title)
    if not a or not b: return False, False
    if a == b: return True, True
    if not allow_version_diff and am != bm: return False, False
    if re.findall(r"\d+", a) != re.findall(r"\d+", b): return False, False
    return (min(len(a), len(b)) >= 5 and _ratio(a, b) >= 92), False


def artist_keys(artists):
    if isinstance(artists, str): artists = [artists]
    out = set()
    for a in artists or []:
        a = str(a or "").strip()
        if not a or a.lower() in ("various artists", "unknown artist", "unknown"): continue
        out.add(_norm(a))
        for piece in re.split(r"(?i)\s*(?:,|;|/|\bfeat\.?|\bft\.?|\bfeaturing\b|\sx\s|\s&\s|\swith\s)\s*", a):
            if _norm(piece): out.add(_norm(piece))
    out.discard("")
    return out


def artist_match(label_keys, other_artist):
    other = artist_keys(other_artist)
    if label_keys & other: return True
    return any(_ratio(a, b) >= 90 for a in label_keys for b in other if min(len(a), len(b)) >= 4)


def split_artists(values):
    """Tag values -> artist list. Single strings like 'A, B' are split; 'Above & Beyond' is kept whole."""
    vals = [str(v).strip() for v in (values or []) if str(v).strip()]
    if len(vals) == 1 and re.search(r",|;|\sfeat\.?\s|\sft\.?\s", vals[0], re.I):
        vals = [p.strip() for p in re.split(r"(?i),|;|\sfeat\.?\s|\sft\.?\s", vals[0]) if p.strip()]
    return vals


# --- Catalog references (Deezer first, iTunes as second opinion) ---
def _deezer_ref(t, strong, via):
    alb = t.get("album") or {}
    return {"source": "deezer", "id": t.get("id"), "title": t.get("title") or "", "artist": (t.get("artist") or {}).get("name", ""),
            "album": alb.get("title", ""), "duration": int(t.get("duration") or 0), "preview": t.get("preview") or "",
            "isrc": t.get("isrc") or "", "cover": alb.get("cover_xl") or alb.get("cover_big") or "", "strong": strong, "via": via}


def _itunes_ref(t, strong):
    return {"source": "itunes", "id": t.get("trackId"), "title": t.get("trackName") or "", "artist": t.get("artistName") or "",
            "album": t.get("collectionName") or "", "duration": int(round((t.get("trackTimeMillis") or 0) / 1000)),
            "preview": t.get("previewUrl") or "", "isrc": "", "strong": strong, "via": "search",
            "cover": (t.get("artworkUrl100") or "").replace("100x100bb", "1400x1400bb")}


def itunes_references(label, allow_version_diff=False):
    title, artists = label.get("title") or "", label.get("artists") or []
    akeys = artist_keys(artists)
    term = f"{artists[0] if artists else ''} {title}".strip()
    if not term or not akeys: return []
    d = http_json("https://itunes.apple.com/search?entity=song&limit=15&term=" + urllib.parse.quote(term), host_gap=3.2)
    refs = []
    for t in (d or {}).get("results") or []:
        ok, exact = title_match(title, t.get("trackName"), allow_version_diff)
        if ok and artist_match(akeys, t.get("artistName")): refs.append(_itunes_ref(t, exact))
    return refs


def find_references(label, expected_duration=None, use_itunes=True, allow_version_diff=False):
    """Catalog entries for the song a label names. `strong` = ISRC or exact title+artist match."""
    title, artists = label.get("title") or "", label.get("artists") or []
    akeys = artist_keys(artists)
    refs, seen = [], set()

    def add(ref):
        key = (ref["source"], ref["id"])
        if ref["id"] and key not in seen:
            seen.add(key)
            refs.append(ref)

    isrc = str(label.get("isrc") or "").strip().upper()
    if re.fullmatch(r"[A-Z0-9]{12}", isrc):
        t = http_json("https://api.deezer.com/track/isrc:" + isrc)
        if t and t.get("id"):
            # A title that disagrees with its own ISRC means the tags were edited after download:
            # still worth comparing against, but not a trustworthy target.
            agrees = title_match(title, t.get("title"), True)[0]
            if agrees or artist_match(akeys, (t.get("artist") or {}).get("name")):
                add(_deezer_ref(t, agrees, "isrc"))
    if title and akeys:
        primary = artists[0]
        base = _FEAT_RE.sub(" ", title).strip()
        queries = ['artist:"%s" track:"%s"' % (primary.replace('"', ""), base.replace('"', "")), f"{primary} {base}"]
        for q in queries:
            d = http_json("https://api.deezer.com/search?limit=15&q=" + urllib.parse.quote(q))
            hit = False
            for t in (d or {}).get("data") or []:
                ok, exact = title_match(title, t.get("title"), allow_version_diff)
                if ok and artist_match(akeys, (t.get("artist") or {}).get("name")):
                    add(_deezer_ref(t, exact, "search"))
                    hit = True
            if hit: break
    if use_itunes and not any(r.get("preview") for r in refs):
        for r in itunes_references(label, allow_version_diff): add(r)

    def order(r):
        off = abs(r["duration"] - expected_duration) if expected_duration and r["duration"] else 0
        return (r["via"] != "isrc", not r["strong"], off)
    refs.sort(key=order)
    return refs


def ref_summary(ref):
    if not ref: return None
    return {k: ref.get(k) for k in ("source", "id", "title", "artist", "album", "duration", "isrc", "strong", "via")}


_ref_fp_cache = collections.OrderedDict()
_ref_fp_lock = threading.Lock()

def reference_fingerprint(ref):
    key = f"{ref.get('source')}:{ref.get('id')}"
    with _ref_fp_lock:
        if key in _ref_fp_cache:
            _ref_fp_cache.move_to_end(key)
            return _ref_fp_cache[key]
    data = fetch_bytes(ref.get("preview"))
    if not data: return []
    tmp = _work_path(".preview")
    try:
        tmp.write_bytes(data)
        fp = audio_fingerprint(tmp)
    finally:
        tmp.unlink(missing_ok=True)
    if fp:
        with _ref_fp_lock:
            _ref_fp_cache[key] = fp
            while len(_ref_fp_cache) > 400: _ref_fp_cache.popitem(last=False)
    return fp


def preview_fingerprints(refs, limit=3):
    out = []
    for r in refs:
        if len(out) >= limit: break
        if r.get("preview"):
            fp = reference_fingerprint(r)
            if len(fp) >= 60: out.append((r, fp))
    return out


def best_reference_match(sample_fp, prefs):
    best = (1.0, None, 0.0)
    for ref, rfp in prefs:
        ber, off = fingerprint_similarity(rfp, sample_fp)
        if ber < best[0]: best = (ber, ref, off)
    return best


def _fmt_dur(s):
    s = int(round(s or 0))
    return f"{s // 60}:{s % 60:02d}"


def _track_fp(path, duration, fps, full):
    """Fingerprint of a local file, memoized in `fps` (reads over the network mount are slow)."""
    if full and duration > FP_WINDOW_SEC + 10:
        if "full" not in fps: fps["full"] = audio_fingerprint(path)
        return fps["full"]
    if "window" not in fps: fps["window"] = audio_fingerprint(path, FP_WINDOW_SEC)
    return fps["window"]


def verify_file(path, label, duration, refs=None, second_opinion=True, fps=None):
    """Does the audio in `path` really contain the song `label` names?"""
    fps = {} if fps is None else fps
    if refs is None: refs = find_references(label)
    prefs = preview_fingerprints(refs)
    if not prefs:
        return {"status": "unverified", "reason": "No catalog preview found for this title/artist" if not refs else "Catalog entry has no audio preview"}
    fp = _track_fp(path, duration, fps, full=False)
    if not fp: return {"status": "error", "reason": "Could not decode audio"}
    ber, ref, off = best_reference_match(fp, prefs)
    if ber > FP_MATCH_BER and duration > FP_WINDOW_SEC + 10:
        fp = _track_fp(path, duration, fps, full=True) or fp
        ber, ref, off = min((ber, ref, off), best_reference_match(fp, prefs), key=lambda x: x[0])
    if ber > FP_MATCH_BER and second_opinion and not any(r["source"] == "itunes" for r, _ in prefs):
        # Ask a second catalog before calling the file wrong: Deezer may hold a different edit.
        extra = preview_fingerprints(itunes_references(label), limit=2)
        if extra:
            prefs += extra
            ber, ref, off = min((ber, ref, off), best_reference_match(fp, extra), key=lambda x: x[0])
    ref = ref or prefs[0][0]
    res = {"ber": round(ber, 3), "offset": round(off, 1), "ref": ref_summary(ref), "checked": len(prefs)}
    name = f"{ref['artist']} - {ref['title']}"
    if ber <= FP_MATCH_BER and ref.get("via") == "isrc" and not ref.get("strong"):
        # The audio is the song its ISRC names, but the title tag names something else. If that other
        # title is a real, different catalog song, the tags were rewritten; otherwise it's just spelling.
        if any(r.get("strong") and r["via"] != "isrc" for r in refs):
            res.update(status="tags_wrong", ref=ref_summary(dict(ref, strong=True)),
                       reason=f"Audio is '{name}' (the song its ISRC names) but the title tag says '{label.get('title')}'")
        else:
            res.update(status="ok", reason=f"Matches '{name}' by ISRC (the catalog spells the title differently)")
    elif ber <= FP_MATCH_BER:
        exp = ref.get("duration") or 0
        off_length = exp and duration and abs(duration - exp) > max(15, 0.10 * exp)
        if off_length and ref.get("via") == "isrc":
            res.update(status="wrong_version", reason=f"Right song, wrong cut: {_fmt_dur(duration)} long vs {_fmt_dur(exp)} for '{name}'")
        elif off_length:   # a title search can land on another edit (compilation, extended mix) of the same song
            res.update(status="ok", reason=f"Matches '{name}' (catalog edit is {_fmt_dur(exp)}, this file {_fmt_dur(duration)})")
        else:
            res.update(status="ok", reason=f"Matches '{name}'")
    elif ber >= FP_MISMATCH_BER:
        strong = any(r.get("strong") for r, _ in prefs)
        res.update(status="mismatch", confidence="high" if strong else "low",
                   reason=f"Audio is not '{name}' (fingerprint bit error {ber:.2f}; same song scores ~0.05)")
    else:
        res.update(status="uncertain", reason=f"Partial match with '{name}' (bit error {ber:.2f}): other master, edit or live take?")
    return res


def identify_by_title(path, title, duration, fps, album=""):
    """Which catalog song with this exact title is the audio? Catches right title, wrong artist."""
    base = _FEAT_RE.sub(" ", title).strip().replace('"', "")
    d = http_json("https://api.deezer.com/search?limit=25&q=" + urllib.parse.quote(f'track:"{base}"'))
    refs = []
    for t in (d or {}).get("data") or []:
        ok, exact = title_match(title, t.get("title"))
        if ok: refs.append(_deezer_ref(t, exact, "title"))
    akey = title_key(album)[0]
    refs.sort(key=lambda r: not (akey and title_key(r["album"])[0] == akey))   # same album first, else Deezer's ranking
    prefs = preview_fingerprints(refs, limit=6)
    if not prefs: return None
    ber, ref, _ = best_reference_match(_track_fp(path, duration, fps, full=False), prefs)
    if ber > FP_MATCH_BER and duration > FP_WINDOW_SEC + 10:
        ber, ref, _ = min((ber, ref, 0), best_reference_match(_track_fp(path, duration, fps, full=True), prefs), key=lambda x: x[0])
    return (ber, ref) if ber <= FP_MATCH_BER and ref else None


# --- Local files ---
_URL_RE = re.compile(r"https?://[^\s<>\"']+")

def read_track_tags(path):
    """Label and provenance of a local file, or None if unreadable."""
    from mutagen import File as MFile
    from mutagen.mp4 import MP4
    try: f = MFile(str(path))
    except Exception: return None
    if f is None: return None
    t = f.tags
    info = {"title": "", "artists": [], "album": "", "albumartist": "", "date": "", "tracknumber": "", "discnumber": "", "genre": "",
            "isrc": "", "comment": "", "source_page": "", "has_cover": False, "cover_bytes": 0,
            "duration": float(getattr(f.info, "length", 0) or 0)}

    def first(v): return str(v[0]).strip() if v else ""
    try:
        if t is not None and hasattr(t, "getall"):     # ID3
            def txt(fid):
                out = []
                for fr in t.getall(fid): out += [str(x) for x in getattr(fr, "text", [])]
                return [x for x in out if x.strip()]
            info.update(title=first(txt("TIT2")), artists=split_artists(txt("TPE1")),
                        album=first(txt("TALB")), albumartist=first(txt("TPE2")), date=first(txt("TDRC")), tracknumber=first(txt("TRCK")),
                        genre=first(txt("TCON")), isrc=first(txt("TSRC")), comment=first(txt("COMM")), discnumber=first(txt("TPOS")),
                        source_page=next((fr.url for fr in t.getall("WOAS")), ""))
            pics = t.getall("APIC")
            info.update(has_cover=bool(pics), cover_bytes=len(pics[0].data) if pics else 0)
        elif isinstance(f, MP4):
            tt = t or {}
            isrc = tt.get("----:com.apple.iTunes:ISRC") or []
            trkn = tt.get("trkn") or []
            info.update(title=first(tt.get("\xa9nam")), artists=split_artists(tt.get("\xa9ART")), album=first(tt.get("\xa9alb")),
                        albumartist=first(tt.get("aART")), date=first(tt.get("\xa9day")), genre=first(tt.get("\xa9gen")),
                        comment=first(tt.get("\xa9cmt")), isrc=bytes(isrc[0]).decode("utf-8", "ignore") if isrc else "",
                        tracknumber=str(trkn[0][0]) if trkn and trkn[0][0] else "")
            disk = tt.get("disk") or []
            if disk and disk[0][0]: info["discnumber"] = str(disk[0][0])
            covr = tt.get("covr") or []
            info.update(has_cover=bool(covr), cover_bytes=len(covr[0]) if covr else 0)
        else:                                           # Vorbis comments (FLAC / Ogg)
            tt = t or {}
            def g(k):
                try: return [str(x) for x in (tt.get(k) or []) if str(x).strip()]
                except Exception: return []
            info.update(title=first(g("title")), artists=split_artists(g("artist")), album=first(g("album")),
                        albumartist=first(g("albumartist")), date=first(g("date")), tracknumber=first(g("tracknumber")),
                        genre=first(g("genre")), isrc=first(g("isrc")), comment=first(g("comment")), source_page=first(g("woas")),
                        discnumber=first(g("discnumber")))
            pics = getattr(f, "pictures", None) or []
            if not pics and g("metadata_block_picture"):                 # Ogg Vorbis / Opus keep the cover in a comment
                from mutagen.flac import Picture
                try: pics = [Picture(base64.b64decode(g("metadata_block_picture")[0]))]
                except Exception: pics = []
            info.update(has_cover=bool(pics), cover_bytes=len(pics[0].data) if pics else 0)
    except Exception:
        pass
    m = _URL_RE.search(info["comment"] or "")
    info["source_url"] = m.group(0) if m else ""      # the page a song came from, if whatever saved it wrote one down
    return info


def _image_mime(data):
    return "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"


def write_track_tags(path, meta, cover=None, only_missing=False, replace_cover=True, clear=()):
    """Write tags. meta keys: title, artists, album, albumartist, date, genre, tracknumber, discnumber,
    isrc, copyright, source_page, source_url. `clear` lists meta keys to delete ("cover" takes the cover off).
    Formats: FLAC, MP3, M4A/M4B, Ogg Vorbis, Opus and WAV (True); other files are left alone (False)."""
    from mutagen.flac import FLAC, Picture
    from mutagen.mp4 import MP4, MP4Cover, MP4FreeForm
    from mutagen.id3 import ID3, ID3NoHeaderError, TIT2, TPE1, TPE2, TALB, TDRC, TCON, TRCK, TPOS, TSRC, TCOP, WOAS, COMM, APIC
    vals = {k: v for k, v in (meta or {}).items() if v not in (None, "", [], 0)}
    as_list = lambda v: [str(x) for x in v] if isinstance(v, (list, tuple)) else [str(v)]
    ext = Path(path).suffix.lower()
    if ext == ".flac":
        f = FLAC(str(path))
        if f.tags is None: f.add_tags()
        keys = {"title": "title", "artists": "artist", "album": "album", "albumartist": "albumartist", "date": "date",
                "genre": "genre", "tracknumber": "tracknumber", "discnumber": "discnumber", "isrc": "isrc",
                "copyright": "copyright", "source_page": "woas", "source_url": "comment"}
        for k in clear:
            if keys.get(k) and keys[k] in f.tags: del f.tags[keys[k]]
        for k, tag in keys.items():
            if k in vals and not (only_missing and f.tags.get(tag)): f.tags[tag] = as_list(vals[k])
        if "cover" in clear: f.clear_pictures()
        if cover and (replace_cover or not f.pictures):
            pic = Picture()
            pic.type, pic.mime, pic.desc, pic.data = 3, _image_mime(cover), "Front Cover", cover
            f.clear_pictures()
            f.add_picture(pic)
        f.save()
    elif ext in (".ogg", ".oga", ".opus"):
        from mutagen import File as MFile
        f = MFile(str(path))
        if f is None: raise ValueError("This file can't be read.")
        if f.tags is None: f.add_tags()
        keys = {"title": "title", "artists": "artist", "album": "album", "albumartist": "albumartist", "date": "date",
                "genre": "genre", "tracknumber": "tracknumber", "discnumber": "discnumber", "isrc": "isrc",
                "copyright": "copyright", "source_page": "woas", "source_url": "comment", "cover": "metadata_block_picture"}
        for k in clear:
            if keys.get(k) and keys[k] in f.tags: del f.tags[keys[k]]
        for k, tag in keys.items():
            if k in vals and k != "cover" and not (only_missing and f.tags.get(tag)): f.tags[tag] = as_list(vals[k])
        if cover and (replace_cover or not f.tags.get("metadata_block_picture")):
            pic = Picture()
            pic.type, pic.mime, pic.desc, pic.data = 3, _image_mime(cover), "Front Cover", cover
            f.tags["metadata_block_picture"] = [base64.b64encode(pic.write()).decode("ascii")]
        f.save()
    elif ext in (".mp3", ".wav"):
        wav = None
        if ext == ".wav":
            from mutagen.wave import WAVE
            wav = WAVE(str(path))
            if wav.tags is None: wav.add_tags()
            tags = wav.tags
        else:
            try: tags = ID3(str(path))
            except ID3NoHeaderError: tags = ID3()
        frames = {"title": TIT2, "artists": TPE1, "album": TALB, "albumartist": TPE2, "date": TDRC, "genre": TCON,
                  "tracknumber": TRCK, "discnumber": TPOS, "isrc": TSRC, "copyright": TCOP}
        fids = dict({k: c.__name__ for k, c in frames.items()}, source_page="WOAS", source_url="COMM")
        for k in clear:
            if k in fids: tags.delall(fids[k])
        for k, cls in frames.items():
            if k in vals and not (only_missing and tags.getall(cls.__name__)):
                tags.setall(cls.__name__, [cls(encoding=3, text=as_list(vals[k]))])
        if "source_page" in vals and not (only_missing and tags.getall("WOAS")): tags.setall("WOAS", [WOAS(url=str(vals["source_page"]))])
        if "source_url" in vals and not (only_missing and tags.getall("COMM")):
            tags.setall("COMM", [COMM(encoding=3, lang="eng", desc="", text=[str(vals["source_url"])])])
        if "cover" in clear: tags.delall("APIC")
        if cover and (replace_cover or not tags.getall("APIC")):
            tags.setall("APIC", [APIC(encoding=3, mime=_image_mime(cover), type=3, desc="Front Cover", data=cover)])
        if wav is not None: wav.save()
        else: tags.save(str(path))
    elif ext in (".m4a", ".m4b", ".mp4"):
        f = MP4(str(path))
        if f.tags is None: f.add_tags()
        keys = {"title": "\xa9nam", "artists": "\xa9ART", "album": "\xa9alb", "albumartist": "aART", "date": "\xa9day",
                "genre": "\xa9gen", "copyright": "cprt", "source_url": "\xa9cmt"}
        for k in clear:
            tag = keys.get(k) or {"tracknumber": "trkn", "discnumber": "disk", "cover": "covr", "isrc": "----:com.apple.iTunes:ISRC"}.get(k)
            if tag and tag in f.tags: del f.tags[tag]
        for k, tag in keys.items():
            if k in vals and not (only_missing and f.tags.get(tag)): f.tags[tag] = as_list(vals[k])
        for k, tag in (("tracknumber", "trkn"), ("discnumber", "disk")):
            nums = re.findall(r"\d+", str(vals.get(k, "")))
            if nums and not (only_missing and f.tags.get(tag)):
                f.tags[tag] = [(int(nums[0]), int(nums[1]) if len(nums) > 1 else 0)]
        if "isrc" in vals and not (only_missing and f.tags.get("----:com.apple.iTunes:ISRC")):
            f.tags["----:com.apple.iTunes:ISRC"] = [MP4FreeForm(str(vals["isrc"]).encode())]
        if cover and (replace_cover or not f.tags.get("covr")):
            fmt = MP4Cover.FORMAT_PNG if _image_mime(cover) == "image/png" else MP4Cover.FORMAT_JPEG
            f.tags["covr"] = [MP4Cover(cover, imageformat=fmt)]
        f.save()
    else:
        return False
    return True






def install_library_file(src, rel):
    """Copy a finished file to `rel` in the library; watchers never see a partial audio file."""
    dest = Path(get_real_music_dir()) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.axdio-tmp")
    shutil.copyfile(src, tmp)
    try:
        os.replace(tmp, dest)
    except OSError:
        dest.unlink(missing_ok=True)
        os.rename(tmp, dest)
    return dest


def refresh_library_entry(rel):
    refresh_library_entries([rel])

def refresh_library_entries(rels, cover_changed=()):
    """Read songs' tags again after they were written, and rebuild the library once. Songs in `cover_changed` get a
    new cover version, so players load the new picture instead of the one they cached."""
    music, added, updated, removed = Path(get_real_music_dir()), [], [], []
    for rel in rels:
        p = music / rel
        try: (COVERS_CACHE_DIR / f"{hashlib.md5(rel.encode()).hexdigest()}.jpg").unlink(missing_ok=True)
        except Exception: pass
        entry = extract_tags_for_file(p, rel) if p.is_file() else None
        with library_cache_lock:
            old = library_cache_data.get(rel)
            if entry is None:
                if old is not None: library_cache_data.pop(rel, None); removed.append(rel)
                continue
            cv = int(time.time() * 1000) if rel in cover_changed else (old or {}).get("cover_v")
            if cv: entry["cover_v"] = cv
            library_cache_data[rel] = entry
        (updated if old is not None else added).append(rel)
    save_and_rebuild_cache()
    plugin_emit("library", added=added, updated=updated, removed=removed)


def reference_metadata(ref):
    """Full tag set for a catalog reference."""
    if not ref: return {}
    if ref.get("source") == "deezer":
        t = http_json(f"https://api.deezer.com/track/{ref['id']}") or {}
        if not t.get("id"): return {}
        alb = http_json(f"https://api.deezer.com/album/{(t.get('album') or {}).get('id')}") or {}
        contributors = [c.get("name") for c in t.get("contributors") or [] if c.get("name")]
        genres = [g.get("name") for g in (alb.get("genres") or {}).get("data") or [] if g.get("name")]
        return {"title": t.get("title"), "artists": contributors or [(t.get("artist") or {}).get("name")],
                "album": (t.get("album") or {}).get("title"), "albumartist": (alb.get("artist") or {}).get("name"),
                "date": t.get("release_date") or alb.get("release_date"), "tracknumber": t.get("track_position"),
                "discnumber": t.get("disk_number"), "isrc": t.get("isrc"), "genre": genres[0] if genres else "",
                "copyright": alb.get("label"), "cover_url": alb.get("cover_xl") or (t.get("album") or {}).get("cover_xl")}
    d = http_json(f"https://itunes.apple.com/lookup?id={ref['id']}", host_gap=3.2) or {}
    t = next(iter(d.get("results") or []), {})
    if not t: return {}
    return {"title": t.get("trackName"), "artists": [t.get("artistName")], "album": t.get("collectionName"),
            "albumartist": t.get("collectionArtistName") or t.get("artistName"), "date": (t.get("releaseDate") or "")[:10],
            "tracknumber": t.get("trackNumber"), "discnumber": t.get("discNumber"), "genre": t.get("primaryGenreName"),
            "copyright": t.get("copyright"), "cover_url": (t.get("artworkUrl100") or "").replace("100x100bb", "1400x1400bb")}

















def _credit_pieces(names):
    out = set()
    for n in names or []:
        for piece in re.split(r"(?i)\s*(?:,|;|/|&|\+|\bx\b|\band\b|\bwith\b|\bfeat\.?|\bft\.?|\bfeaturing\b)\s*", str(n or "")):
            if _norm(piece): out.add(_norm(piece))
    return out


def title_features(title):
    """Artists a title credits: 'Get Lucky (feat. Pharrell Williams & Nile Rodgers)' -> Pharrell Williams, Nile Rodgers."""
    return [m.group(1) for m in re.finditer(r"(?i)(?:feat\.?|ft\.?|featuring|with)\s+([^\)\]]+)", str(title or ""))]


def same_credits(target_artists, target_title, ref_artist, ref_title, strict=True):
    """Does an entry credit the same artists? A version 'feat. DaBaby' is another recording than the solo one.
    Catalogs often leave featured artists out of an entry, so with strict=False an entry may credit fewer artists than the
    target (never more); strict=True also wants every artist the target's title features."""
    tgt = _credit_pieces(list(target_artists or []) + title_features(target_title))
    ref = _credit_pieces([ref_artist] + title_features(ref_title))
    if not tgt or not ref: return False
    close = lambda a, pool: a in pool or any(min(len(a), len(b)) >= 4 and _ratio(a, b) >= 90 for b in pool)
    primary = _credit_pieces(list(target_artists or [])[:1])
    named = _credit_pieces(title_features(target_title))        # 'Song (feat. X)' needs X credited too
    return any(close(p, ref) for p in primary) and all(close(r, tgt) for r in ref) and (not strict or all(close(f, ref) for f in named))






























# ============================================================
# LIBRARY AUDIT & REPAIR
# Fingerprints every track against the catalog preview of the song its tags name.
# Wrong audio is replaced by a fingerprint-verified download at the same library path,
# so likes/playlists stay valid; the old file is deleted for good (Axdio keeps no copies:
# they filled the disk). Tracks whose tags were rewritten to another song are re-tagged
# from the song they really are, and their old tags are noted in the audit entry.
# ============================================================
AUDIT_FINAL = {"ok", "mismatch", "wrong_version", "tags_wrong", "uncertain", "unverified", "ignored", "fixed"}
AUDIT_FIXABLE = {"mismatch", "wrong_version", "tags_wrong", "uncertain"}
audit_lock = threading.RLock()
quarantine_lock = threading.Lock()
audit_db = _load_json_file(AUDIT_DB_FILE, {})
audit_dirty = 0
audit_stop = threading.Event()
audit_state = {"status": "idle", "logs": collections.deque(maxlen=600), "scanned": 0, "total": 0, "cached": 0,
               "counts": {}, "current": "", "started_at": 0, "options": {}, "fixing": "", "fix_queue": 0, "stop_reason": ""}
# An audit that's running is noted here, so one cut short by a restart (an update, the Restart button) or by the disk
# running low goes on by itself where it left off: after the server's first library scan, or once there's room again.
AUDIT_RUN_FILE = CONFIG_DIR / "audit_run.json"
fix_queue = collections.deque()
fix_thread = None


def audit_log(msg):
    audit_state["logs"].append(time.strftime("%H:%M:%S ") + msg)


def audit_put(rel, entry, flush=False):
    global audit_dirty
    with audit_lock:
        audit_db[rel] = entry
        audit_dirty += 1
        if flush or audit_dirty >= 20:
            _save_json_file(AUDIT_DB_FILE, audit_db)
            audit_dirty = 0


def audit_flush():
    global audit_dirty
    with audit_lock:
        _save_json_file(AUDIT_DB_FILE, audit_db)
        audit_dirty = 0


def path_label(rel):
    """What the folder layout says a file is: Artist/Album/NN - Title.ext, or Folder/Artist - Title.ext."""
    parts = rel.replace("\\", "/").split("/")
    stem = re.sub(r"\s*\[[A-Za-z0-9_-]{11}\]$", "", os.path.splitext(parts[-1])[0])   # a download tool's [video id] suffix
    stem = re.sub(r"^\d{1,3}\s*[-._]\s*", "", stem).strip()
    if not stem: return None
    if " - " in stem and len(parts) < 3:
        artist, title = [x.strip() for x in stem.split(" - ", 1)]
    elif len(parts) >= 2:
        artist, title = parts[0], stem
    else:
        return None
    return {"title": title, "artists": [artist], "album": parts[-2] if len(parts) >= 3 else "", "isrc": ""}


def _label_text(label):
    return f"{', '.join(label.get('artists') or []) or '?'} - {label.get('title') or '?'}"


def audit_track(rel, recheck=False):
    """Audit one library file. Returns (entry, from_cache)."""
    p = Path(get_real_music_dir()) / rel
    try: st = p.stat()
    except OSError:
        with audit_lock: audit_db.pop(rel, None)
        return None, True
    with audit_lock: prev = audit_db.get(rel)
    unchanged = prev and prev.get("mtime") == st.st_mtime and prev.get("size") == st.st_size
    if unchanged and (prev.get("status") == "ignored" or (not recheck and prev.get("status") in AUDIT_FINAL)):
        return prev, True
    entry = {"mtime": st.st_mtime, "size": st.st_size, "checked_at": time.time()}
    tags = read_track_tags(p)
    if not tags:
        entry.update(status="error", reason="Unreadable audio file")
    elif not tags["title"] or not tags["artists"]:
        entry.update(status="unverified", reason="No title/artist tags", duration=round(tags["duration"], 1), source_url=tags["source_url"])
        pl = path_label(rel)
        if pl:
            alt = verify_file(p, pl, tags["duration"], second_opinion=False)
            if alt["status"] == "ok" and (alt.get("ref") or {}).get("strong"):
                entry.update(alt, status="tags_wrong", reason=f"File has no title/artist tags; audio is '{alt['ref']['artist']} - {alt['ref']['title']}'")
    else:
        label = {"title": tags["title"], "artists": tags["artists"], "album": tags["album"], "isrc": tags["isrc"]}
        entry.update(label={"title": tags["title"], "artist": ", ".join(tags["artists"]), "album": tags["album"], "isrc": tags["isrc"]},
                     duration=round(tags["duration"], 1), source_url=tags["source_url"])
        fps, refs = {}, find_references(label)
        # A source page link or an ISRC written at download time names the song that was asked for.
        # Without them (or when the title contradicts its own ISRC) the tags were guessed or edited later.
        isrc_ref = next((r for r in refs if r["via"] == "isrc"), None)
        trusted = bool(tags["source_page"] or tags["isrc"]) and (isrc_ref is None or isrc_ref["strong"])
        res = verify_file(p, label, tags["duration"], refs=refs, fps=fps)
        if res["status"] in ("mismatch", "unverified", "uncertain") and not trusted:
            res = _identify_audio(p, rel, label, tags["duration"], fps, res) or res
        if res["status"] == "mismatch":
            res["confidence"] = "high" if trusted and res.get("confidence") == "high" else "low"
            if not trusted: res["reason"] += ". The tags look guessed or hand-edited, so review before replacing"
        entry.update(res, trusted=trusted)
    if prev and prev.get("fix"):
        entry.update(fix=prev["fix"], fixed_at=prev.get("fixed_at"))
        if entry.get("status") == "ok": entry["status"] = "fixed"   # repaired and still verifies
    audit_put(rel, entry)
    return entry, False


def _identify_audio(p, rel, label, duration, fps, res):
    """Name the audio from its file path or its title alone; fingerprints confirm either way."""
    def wrong_tags(ref, ber, how):
        return {"status": "tags_wrong", "ber": round(ber, 3), "ref": ref_summary(dict(ref, strong=True)), "tag_ber": res.get("ber"),
                "reason": f"Audio is '{ref['artist']} - {ref['title']}' ({how}) but tags say '{_label_text(label)}'"}
    pl = path_label(rel)
    if pl and (title_key(pl["title"])[0] != title_key(label["title"])[0] or not (artist_keys(pl["artists"]) & artist_keys(label["artists"]))):
        alt = verify_file(p, pl, duration, second_opinion=False, fps=fps)
        if alt["status"] == "ok" and (alt.get("ref") or {}).get("strong"):
            return wrong_tags(alt["ref"], alt["ber"], "as its file path says")
    hit = identify_by_title(p, label["title"], duration, fps, album=label.get("album") or (pl or {}).get("album") or "")
    if hit:
        ber, ref = hit
        if artist_match(artist_keys(label["artists"]), ref["artist"]):
            return {"status": "ok", "ber": round(ber, 3), "ref": ref_summary(ref), "reason": f"Matches '{ref['artist']} - {ref['title']}'"}
        return wrong_tags(ref, ber, "same title, different artist")
    return None


def _auto_fixable(e):
    s = (e or {}).get("status")
    if s == "mismatch": return e.get("confidence") == "high"
    if s == "wrong_version": return ((e.get("ref") or {}).get("via")) == "isrc"
    return s == "tags_wrong"


def _audit_order(rels):
    """Most suspicious first: title tag differs from the file name, or an old auto-fix touched it."""
    with library_cache_lock:
        def key(rel):
            e = library_cache_data.get(rel) or {}
            stem = re.sub(r"^\d{1,3}\s*[-._]\s*", "", os.path.splitext(os.path.basename(rel))[0])
            return (title_key(e.get("title") or "")[0] == title_key(stem)[0], not e.get("autofixed"), rel.lower())
        return sorted(rels, key=key)


def _run_audit_job(opts):
    try:
        _audit_job_body(opts)
    except Exception as e:
        audit_state["status"] = "error"
        audit_log(f"[ERR] Audit crashed: {e}")
        audit_log(traceback.format_exc())


def _audit_job_body(opts):
    audit_stop.clear()
    scope = (opts.get("scope") or "").strip().lower()
    rels = scope_rels(opts)
    if scope: rels = [r for r in rels if scope in r.lower()]
    if opts.get("resumed") and opts.get("recheck") and opts.get("since"):        # checked already in this run
        with audit_lock: rels = [r for r in rels if ((audit_db.get(r) or {}).get("checked_at") or 0) < opts["since"]]
    rels = _audit_order(rels)
    counts = collections.Counter()
    audit_state.update(total=len(rels), scanned=0, cached=0, counts={}, current="", started_at=time.time())
    chosen = f" in {scope_text(opts)}" if opts.get("paths") or opts.get("artists") else ""
    audit_log(f"[INIT] Auditing {len(rels)} tracks{chosen}{' matching ' + repr(scope) if scope else ''} with {opts['workers']} worker(s)"
              f"{' — re-checking everything' if opts['recheck'] else ' — already-verified tracks are skipped'}"
              f"{'; confirmed mismatches are replaced automatically' if opts['auto_fix'] else ''}.")
    it, it_lock = iter(rels), threading.Lock()

    def worker():
        while not audit_stop.is_set():
            with it_lock: rel = next(it, None)
            if rel is None: return
            try: one(rel)
            except Exception as e: audit_log(f"[ERR] {rel}: {str(e)[:200]}")        # one song's trouble doesn't end the audit

    def one(rel):
        audit_state["current"] = rel
        try:
            entry, cached = audit_track(rel, opts["recheck"])
        except Exception as e:
            entry, cached = {"status": "error", "reason": str(e)[:200]}, False
        if entry is None: return
        st = entry.get("status", "error")
        with audit_lock:
            audit_state["scanned"] += 1
            audit_state["cached"] += 1 if cached else 0
            counts[st] += 1
            audit_state["counts"] = dict(counts)
            n = audit_state["scanned"]
        if not cached and st not in ("ok", "unverified", "fixed"):
            audit_log(f"[{st.upper()}] {rel} — {entry.get('reason', '')}")
        if opts["auto_fix"] and _auto_fixable(entry): enqueue_fix([rel])
        if n % 100 == 0:
            audit_log(f"[PROGRESS] {n}/{len(rels)} · " + " · ".join(f"{k} {v}" for k, v in sorted(counts.items())))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(opts["workers"])]
    for t in threads: t.start()
    for t in threads: t.join()
    audit_flush()
    audit_state["current"] = ""
    while opts["auto_fix"] and not audit_stop.is_set() and (fix_queue or audit_state["fixing"]): time.sleep(2)
    audit_state["status"] = "stopped" if audit_stop.is_set() else "completed"
    audit_log(f"[FINISH] {audit_state['scanned']}/{len(rels)} checked · " + " · ".join(f"{k} {v}" for k, v in sorted(counts.items())))
    if not (audit_stop.is_set() and audit_state.get("stop_reason") == "space"): AUDIT_RUN_FILE.unlink(missing_ok=True)
    _refile_audit_fixes()                                                  # re-tagged songs go where their tags say


def enqueue_fix(rels):
    global fix_thread
    with audit_lock:
        for r in rels:
            if r not in fix_queue and r != audit_state["fixing"]: fix_queue.append(r)
        audit_state["fix_queue"] = len(fix_queue)
        if fix_thread is None or not fix_thread.is_alive():
            fix_thread = threading.Thread(target=_fix_worker, daemon=True)
            fix_thread.start()


def _fix_worker():
    while True:
        with audit_lock:
            idle = not fix_queue or audit_stop.is_set()
            if idle:
                fix_queue.clear()
                audit_state.update(fixing="", fix_queue=0)
            else:
                rel = fix_queue.popleft()
                audit_state.update(fixing=rel, fix_queue=len(fix_queue))
        if idle:
            if refile_pending and audit_state.get("status") != "running":    # a running audit files them when it ends
                _refile_audit_fixes()
                continue                                                   # repairs asked for meanwhile
            return
        try:
            repair_track(rel)
        except SourceBlocked as e:
            audit_log(f"[ERR] Repairs paused: {e or 'the source is asking for verification'}. Try again in an hour.")
            with audit_lock: fix_queue.clear()
        except PluginMissing as e:
            audit_log(f"[ERR] {e}")
            with audit_lock: fix_queue.clear()
        except Exception as e:
            audit_log(f"[ERR] Repair of {rel} failed: {str(e)[:200]}")
        time.sleep(2)


def record_removal(rel, reason, extra):
    """Note that a library file is about to be deleted or replaced. Axdio keeps no copy (until 2.11 they went to
    config/quarantine and could fill the disk overnight); config/removed.json keeps the newest 2000 notes of what went,
    when and why."""
    item = dict(extra, id=time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6], rel_path=rel, reason=reason, at=time.time())
    with quarantine_lock:
        log = _load_json_file(REMOVED_LOG, [])
        log.insert(0, item)
        _save_json_file(REMOVED_LOG, log[:2000])
    return item

quarantine_original = record_removal      # the name plugins made for Axdio before 2.11 call


def _mark_fixed(rel, entry, fix, **fields):
    st = (Path(get_real_music_dir()) / rel).stat()
    new = dict(entry, mtime=st.st_mtime, size=st.st_size, status="fixed", fixed_at=time.time(), fix=fix, **fields)
    new.pop("fix_error", None)
    audit_put(rel, new, flush=True)


def repair_track(rel):
    p = Path(get_real_music_dir()) / rel
    if not p.is_file():
        audit_log(f"[SKIP] {rel} no longer exists")
        return False
    with audit_lock: entry = dict(audit_db.get(rel) or {})
    st = p.stat()
    if entry.get("mtime") != st.st_mtime or entry.get("size") != st.st_size:
        entry, _ = audit_track(rel, recheck=True)
        entry = dict(entry or {})
    if entry.get("status") not in AUDIT_FIXABLE:
        audit_log(f"[SKIP] {rel}: nothing to repair ({entry.get('status')})")
        return False
    if entry["status"] == "tags_wrong": return _retag_from_reference(rel, p, entry)
    tags = read_track_tags(p)
    if not tags or not tags["title"] or not tags["artists"]:
        audit_log(f"[SKIP] {rel}: no title/artist tags to say which song it should be")
        return False
    fix = plugin_hook("replace_audio")        # a plugin that can fetch the right recording
    if not fix:
        audit_log(f"[SKIP] {rel}: replacing wrong audio needs a plugin that can do it (see Plugins)")
        return False
    return fix[0](rel, p, entry, tags)


def _retag_from_reference(rel, p, entry):
    ref = entry.get("ref") or {}
    meta = reference_metadata(ref)
    if not meta.get("title"):
        audit_log(f"[FAILED] {rel}: could not load catalog details for '{ref.get('artist')} - {ref.get('title')}'")
        return False
    old = read_track_tags(p) or {}
    before = {k: old.get(k) for k in ("title", "artists", "album", "albumartist", "date", "tracknumber", "isrc") if old.get(k)}
    cover = fetch_bytes(meta.pop("cover_url", None))
    write_track_tags(p, meta, cover=cover, replace_cover=bool(cover), clear=("source_page",))
    refresh_library_entry(rel)
    with audit_lock: refile_pending[rel] = {k: old.get(k) for k in ("artists", "albumartist", "album")}   # moved once the repairs are done
    _mark_fixed(rel, entry, {"kind": "retagged", "before": before},
                label={"title": meta["title"], "artist": ", ".join(a for a in meta["artists"] if a), "album": meta.get("album"), "isrc": meta.get("isrc")})
    audit_log(f"[FIXED] {rel}: re-tagged as '{', '.join(a for a in meta['artists'] if a)} - {meta['title']}' (audio verified)")
    return True




def old_quarantine():
    """(files, bytes) of the copies Axdio kept in config/quarantine before 2.11."""
    n = size = 0
    for root, _, files in os.walk(QUARANTINE_DIR):
        for f in files:
            if f == "index.json": continue
            try: size += os.path.getsize(os.path.join(root, f)); n += 1
            except OSError: pass
    return n, size

def delete_old_quarantine():
    """Delete the copies kept before 2.11, for good. What they were stays listed among the removed files."""
    with quarantine_lock:
        idx = [dict({k: v for k, v in i.items() if k != "file"}) for i in _load_json_file(QUARANTINE_INDEX, []) if isinstance(i, dict)]
        n, size = old_quarantine()
        log = _load_json_file(REMOVED_LOG, [])
        seen = {i.get("id") for i in log}
        log = sorted(log + [i for i in idx if i.get("id") not in seen], key=lambda i: -(i.get("at") or 0))[:5000]
        _save_json_file(REMOVED_LOG, log)
        shutil.rmtree(QUARANTINE_DIR, ignore_errors=True)
    return n, size


# --- STORAGE GUARD ---
# Axdio's own disk (settings, database, caches, plugins' working files) must never fill up: a full disk breaks
# the database and every save. Every minute, working files older than two hours go; when less than 1 GB is left, the
# jobs that are running stop (library audit, duplicates, the fixers, downloads), admins are told, and none start again
# until there's 1.5 GB free.
STORAGE_MIN_FREE, STORAGE_OK_FREE = 1 << 30, 3 << 29
STORAGE = {"low": False, "free": None, "total": None}

def storage_free():
    """(free, total) bytes of the fuller of the disks Axdio's settings and working files are on."""
    best = (None, None)
    for d in (CONFIG_DIR, WORK_DIR.parent):
        try: u = shutil.disk_usage(d)
        except OSError: continue
        if best[0] is None or u.free < best[0]: best = (u.free, u.total)
    return best

def storage_refuse():
    """The response for starting a job while the disk is nearly full, or None."""
    if not STORAGE["low"]: return None
    return jsonify({"error": f"The disk Axdio's settings are on is almost full ({(STORAGE['free'] or 0) / 1e9:.1f} GB left). "
                             "Free up space first (Overview shows what's using it)."}), 507

def stop_jobs(why=""):
    """Stop everything that reads or writes the library in the background, saying why in each one's log."""
    if why:
        if audit_state["status"] == "running":
            audit_state["stop_reason"] = "space"
            audit_log(f"[STOPPED] {why} The audit goes on by itself where it left off once there's room again.")
        if tagfix_state["status"] == "running": _tagfix_log(f"[STOPPED] {why}")
        if dup_state["status"] == "running": _dup_log(f"[STOPPED] {why}")
        if admin_scrape_state["status"] == "scraping": _fixer_log(f"[STOPPED] {why}")
    for ev in (audit_stop, dup_stop, tagfix_stop, scrape_stop): ev.set()
    with audit_lock: fix_queue.clear()
    for fn in plugin_hook("stop"):
        try: fn()
        except Exception as ex: print(f"[WARN] A plugin didn't stop: {ex}")

def storage_check():
    free, total = storage_free()
    STORAGE.update(free=free, total=total)
    if free is None: return
    if not STORAGE["low"] and free < STORAGE_MIN_FREE:
        STORAGE["low"] = True
        stop_jobs(f"Only {free / 1e9:.1f} GB is left on the disk Axdio's settings and working files are on.")
        msg = (f"Only {free / 1e9:.1f} GB left on the disk Axdio's settings are on. Running jobs were stopped (library audit, "
               "duplicates, fixers, downloads), and they won't start again until there's more room.")
        print(f"[WARN] {msg}")
        activity("system", msg, level="warn")
        try: send_discord_notification("Axdio is running out of disk space", msg, color=15158332)
        except Exception: pass
    elif STORAGE["low"] and free > STORAGE_OK_FREE:
        STORAGE["low"] = False
        activity("system", f"There's room on the disk again ({free / 1e9:.1f} GB free), so jobs can run again.")
        resume_audit("there's room on the disk again")

def resume_audit(why):
    """Go on with an audit that was cut short (a restart, or the disk running low), where it left off. False when there's
    none, or one is running."""
    opts = _load_json_file(AUDIT_RUN_FILE, None)
    if not isinstance(opts, dict) or STORAGE["low"]: return False
    opts = dict(opts, resumed=True)
    with audit_lock:
        if audit_state["status"] == "running": return False
        audit_state.update(status="running", options=opts, stop_reason="")
    audit_log(f"[RESUME] Going on with the audit ({why}). Songs it checked already are skipped.")
    threading.Thread(target=_run_audit_job, args=(opts,), daemon=True).start()
    return True

def clean_work_dir(max_age=7200):
    """Delete working files (plugins', the fingerprinter's) left behind by a crash or a stopped job."""
    now, n = time.time(), 0
    try: entries = list(WORK_DIR.iterdir())
    except OSError: return 0
    for f in entries:
        try:
            if now - f.stat().st_mtime < max_age: continue
            if f.is_dir(): shutil.rmtree(f, ignore_errors=True)
            else: f.unlink(missing_ok=True)
            n += 1
        except OSError: pass
    return n

def storage_guard():
    while True:
        try:
            clean_work_dir()
            storage_check()
        except Exception as ex: print(f"[WARN] Checking disk space failed: {ex}")
        time.sleep(60)


# --- METADATA & ARTWORK FIXER ---
# Fills in missing album / artwork / track numbers from the catalog entry of the SAME song:
# the file's own ISRC, or an exact title+artist match whose audio fingerprint agrees.
# It never renames a track; that is how the old scraper mislabeled songs.
def _fixer_log(msg):
    admin_scrape_state["logs"].append(msg)


def _fix_metadata_for(rel, force_all):
    p = Path(get_real_music_dir()) / rel
    if not force_all:
        with library_cache_lock: e = dict(library_cache_data.get(rel) or {})
        cover_cached = (COVERS_CACHE_DIR / f"{hashlib.md5(rel.encode()).hexdigest()}.jpg").exists()
        if cover_cached and e.get("album") and e.get("album") not in ("Singles", "Single") and e.get("track_number"): return "complete"
    tags = read_track_tags(p)
    if not tags: return "error"
    low_res = tags["has_cover"] and tags["cover_bytes"] < 40 * 1024
    missing = [k for k in ("album", "tracknumber") if not tags[k]] + ([] if tags["has_cover"] else ["cover"])
    if force_all and low_res: missing.append("hi-res cover")
    if not missing: return "complete"
    name = f"{', '.join(tags['artists']) or '?'} - {tags['title'] or os.path.basename(rel)}"
    if not tags["title"] or not tags["artists"]:
        _fixer_log(f"  [SKIP] {rel}: no title/artist tags to look up")
        return "skipped"
    label = {"title": tags["title"], "artists": tags["artists"], "album": tags["album"], "isrc": tags["isrc"]}
    refs = [r for r in find_references(label) if r.get("strong")]
    if not refs:
        _fixer_log(f"  [NOT FOUND] {name}: no exact catalog match")
        return "skipped"
    ref = refs[0]
    if ref["via"] != "isrc":
        st = p.stat()
        with audit_lock: prev = audit_db.get(rel) or {}
        if not (prev.get("status") == "ok" and prev.get("mtime") == st.st_mtime):
            res = verify_file(p, label, tags["duration"], refs=refs)
            audit_put(rel, dict(res, mtime=st.st_mtime, size=st.st_size, checked_at=time.time(), duration=round(tags["duration"], 1),
                                label={"title": tags["title"], "artist": ", ".join(tags["artists"]), "album": tags["album"], "isrc": tags["isrc"]}))
            if res["status"] != "ok":
                _fixer_log(f"  [FLAGGED] {name}: {res.get('reason')} — left untouched, see Library Audit")
                return "flagged"
            ref = next((r for r in refs if r["id"] == (res.get("ref") or {}).get("id")), ref)
    meta = reference_metadata(ref)
    if not meta: return "skipped"
    cover = fetch_bytes(meta.pop("cover_url", None)) if ("cover" in missing or "hi-res cover" in missing) else None
    fill = {k: meta.get(k) for k in ("album", "albumartist", "date", "tracknumber", "discnumber", "genre", "isrc")}
    write_track_tags(p, fill, cover=cover, only_missing=True, replace_cover="hi-res cover" in missing)
    refresh_library_entry(rel)
    with audit_lock: prev = audit_db.get(rel)
    if prev and prev.get("status") == "ok":
        st = p.stat()
        audit_put(rel, dict(prev, mtime=st.st_mtime, size=st.st_size))
    _fixer_log(f"  [SUCCESS] {name}: filled {', '.join(missing)} from {ref['source'].title()} ({'ISRC' if ref['via'] == 'isrc' else 'fingerprint-verified'})")
    return "fixed"


scrape_stop = threading.Event()

def _run_scrape_task(music_dir, force_all=False, scope=None):
    scrape_stop.clear()
    with scrape_lock:
        admin_scrape_state.update(status="scraping", scraped=0, scanned=0)
        admin_scrape_state["logs"].clear()
    rels = sorted(scope_rels(scope or {}), key=str.lower)
    admin_scrape_state["total"] = len(rels)
    _fixer_log(f"[INIT] Checking {len(rels)} tracks in {scope_text(scope or {})} for missing album, track number or artwork"
               f"{' and low-resolution covers' if force_all else ''}. Titles and artists are never changed.")
    counts = collections.Counter()
    it, it_lock = iter(rels), threading.Lock()

    def worker():
        while not scrape_stop.is_set():
            with it_lock: rel = next(it, None)
            if rel is None: return
            try: r = _fix_metadata_for(rel, force_all)
            except (SourceBlocked, PluginMissing): r = "error"
            except Exception as e:
                r = "error"
                _fixer_log(f"  [ERR] {rel}: {str(e)[:160]}")
            with scrape_lock:
                counts[r] += 1
                admin_scrape_state["scanned"] += 1
                admin_scrape_state["scraped"] = counts["fixed"]
                n = admin_scrape_state["scanned"]
            if n % 250 == 0: _fixer_log(f"[PROGRESS] {n}/{len(rels)} · " + " · ".join(f"{k} {v}" for k, v in sorted(counts.items())))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(3)]
    for t in threads: t.start()
    for t in threads: t.join()
    audit_flush()
    with scrape_lock:
        admin_scrape_state["status"] = "stopped" if scrape_stop.is_set() else "completed"
    _fixer_log(f"[FINISH] Updated {counts['fixed']} · already complete {counts['complete']} · flagged {counts['flagged']} · "
               f"not found {counts['skipped']} · errors {counts['error']}")








# --- CHOOSING WHAT A JOB COVERS ---
# The audit, the metadata fixer and the tag fixer can each run on the whole library, or on chosen folders, files and
# artists (as the library's tags name them). Songs shared by other servers are never included: their files aren't here.
def scope_rels(d):
    paths = [str(x).replace("\\", "/").strip("/") for x in (d.get("paths") or []) if str(x).strip("/")][:500]
    artists = {_norm(a) for a in (d.get("artists") or []) if _norm(a)}
    with library_cache_lock:
        items = [(r, v) for r, v in library_cache_data.items() if isinstance(v, dict) and not r.startswith("@")]
    if not paths and not artists: return [r for r, _ in items]
    return [r for r, v in items
            if any(r == p or r.startswith(p + "/") for p in paths)
            or (artists and (_norm(v.get("artist")) in artists or _norm(v.get("album_artist")) in artists))]

def scope_text(d):
    """How a job's scope reads in its log."""
    parts = [f"'{p}'" for p in (d.get("paths") or [])[:3]] + [f"artist {a}" for a in (d.get("artists") or [])[:3]]
    more = len(d.get("paths") or []) + len(d.get("artists") or []) - len(parts)
    return (", ".join(parts) + (f" and {more} more" if more > 0 else "")) if parts else "the whole library"

@app.route("/api/admin/library/scope")
def api_admin_library_scope():
    """Folders and artists to choose from for a job, matching what the admin types."""
    q = _norm(request.args.get("q", ""))
    folders, artists = collections.Counter(), collections.Counter()
    names = {}
    with library_cache_lock:
        for rel, v in library_cache_data.items():
            if not isinstance(v, dict) or rel.startswith("@"): continue
            parts = rel.split("/")[:-1]
            for i in range(1, min(len(parts), 3) + 1): folders["/".join(parts[:i])] += 1
            a = v.get("artist") or ""
            if a:
                artists[_norm(a)] += 1
                names.setdefault(_norm(a), a)
    fl = [f for f in folders if not q or q in _norm(f)]
    fl.sort(key=lambda f: (f.count("/"), f.lower()))
    al = [k for k in artists if k and (not q or q in k)]
    al.sort(key=lambda k: (-artists[k], names[k].lower()))
    return jsonify({"folders": [{"path": f, "songs": folders[f]} for f in fl[:60]],
                    "artists": [{"name": names[k], "songs": artists[k]} for k in al[:40]]})


# --- TITLES & TAGS: fix a folder, a file or chosen artists ---
# Titles often carry things that aren't the title: the artist ("NERO - 2808" by NERO), a track number taken from the
# file name, a download tool's [video id], or "(Official Video)". Songs without tags get their title and artist from the path.
# Then the catalog is asked which song the audio is, by fingerprint, and that song's title and artists are written,
# with the album, track number, date and cover filled in where they're missing. Without a confirmed match only the
# cleanup is applied. Every change is recorded (config/tag_fixes.json) so it can be undone.
TAGFIX_HISTORY = CONFIG_DIR / "tag_fixes.json"
tagfix_state = {"status": "idle", "logs": collections.deque(maxlen=800), "total": 0, "scanned": 0, "changed": 0, "results": [],
                "scope": "", "quick": False, "started_at": 0}
tagfix_lock = threading.RLock()
tagfix_stop = threading.Event()
_history_lock = threading.Lock()

_TITLE_SPLIT_RE = re.compile(r"^(.+?)\s+[-–—]\s+(.+)$")
_TITLE_TRACKNO_RE = re.compile(r"^(\d{1,3})\s*[-._]\s+(?=\S)")
_TITLE_VIDEO_ID_RE = re.compile(r"\s*\[[A-Za-z0-9_-]{11}\]$")
# "(Official Video)", "(Official Music Video)", "(Lyric Video)", "(Lyrics)", "(Official Audio)", "(Visualizer)", "[HD]"
_TITLE_VIDEO_RE = re.compile(r"(?i)\s*[\(\[]\s*(?:official\s+)?(?:(?:(?:music|lyrics?)\s+)?(?:video|audio|visuali[sz]er)|lyrics?|hd|hq|4k)\s*[\)\]]\s*$")
TAGFIX_KEYS = ("title", "artists", "album", "albumartist", "date", "tracknumber", "discnumber", "isrc", "genre")

def clean_label(tags, rel):
    """What the title and artists should be, judging only by the tags and the path. Returns (label, what was cleaned)."""
    pl = path_label(rel) or {}
    title = (tags.get("title") or "").strip()
    artists = [a for a in tags.get("artists") or [] if a]
    notes = []
    if not title and pl.get("title"):
        title = pl["title"]
        notes.append("title from the file name")
    if not artists and pl.get("artists"):
        artists = list(pl["artists"])
        notes.append("artist from the folder")
    t = _TITLE_VIDEO_ID_RE.sub("", title)
    if t != title: notes.append("video id")
    m = _TITLE_TRACKNO_RE.match(t)
    if m:
        n, tn = int(m.group(1)), str(tags.get("tracknumber") or "").split("/")[0].strip()
        if not tn or (tn.isdigit() and int(tn) == n):
            t = t[m.end():]
            notes.append("track number")
    # "Artist - Title", when that artist is this song's: its artist tag, album artist or the folder it's filed under.
    m = _TITLE_SPLIT_RE.match(t)
    own = artists + [tags.get("albumartist") or "", rel.split("/")[0] if "/" in rel else ""]
    if m and any(_norm(m.group(1)) == _norm(a) for a in own if _norm(a)):
        t = m.group(2).strip()
        notes.append("artist in the title")
    for _ in range(2):
        t2 = _TITLE_VIDEO_RE.sub("", t).strip()
        if t2 and t2 != t:
            t = t2
            if "video label" not in notes: notes.append("video label")
    return {"title": t.strip(), "artists": artists, "album": tags.get("album") or pl.get("album") or "", "isrc": tags.get("isrc") or ""}, notes

_ORIGINAL_RE = re.compile(r"(?i)\s*(?:[\(\[]\s*original(?:\s+(?:mix|version))?\s*[\)\]]|\s-\s*original(?:\s+(?:mix|version))?)\s*$")

def _spelling(s):
    """A title as written, apart from capitals, spacing and the kind of quotes and dashes."""
    s = str(s or "").translate(str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-"}))
    return re.sub(r"\s+", " ", s).strip().casefold()

def _prefer_title(mine, catalog):
    if not mine: return catalog
    if _spelling(mine) in (_spelling(catalog), _spelling(_ORIGINAL_RE.sub("", catalog))): return mine
    return catalog

def _prefer_artists(mine, catalog):
    """The catalog's artists, spelled the way this library spells those it already has ("NERO", not "Nero")."""
    return [next((m for m in mine if _norm(m) == _norm(a)), a) for a in catalog if a] or mine

def _tag_value(v):
    if isinstance(v, (list, tuple)): return [str(x).strip() for x in v if str(x).strip()]
    return str(v or "").strip()

def _record_fix(rel, before, after, how, cover_added, **extra):
    item = {"id": time.strftime("%Y%m%d%H%M%S-") + uuid.uuid4().hex[:6], "rel": rel, "at": time.time(),
            "before": before, "after": after, "how": how, "cover_added": cover_added, **extra}
    with _history_lock:
        hist = _load_json_file(TAGFIX_HISTORY, [])
        hist.insert(0, item)
        _save_json_file(TAGFIX_HISTORY, hist[:20000])
    return item["id"]

def fix_track(rel, quick=False):
    """Clean up one song's title and tags, and (unless `quick`) confirm them with the catalog. Returns what happened."""
    p = Path(get_real_music_dir()) / rel
    tags = read_track_tags(p)
    out = {"rel": rel, "before": {"title": (tags or {}).get("title") or "", "artist": ", ".join((tags or {}).get("artists") or [])}}
    if not tags: return dict(out, result="error", why="The file can't be read")
    label, notes = clean_label(tags, rel)
    if not label["title"]: return dict(out, result="skipped", why="No title in the tags or the file name")
    new, how, cover, flagged = {}, "", None, ""
    if not quick and label["artists"]:
        fps = {}
        res = verify_file(p, label, tags["duration"], fps=fps)
        if res["status"] not in ("ok", "tags_wrong"):
            res = _identify_audio(p, rel, label, tags["duration"], fps, res) or res
        ref = res.get("ref") or {}
        if res["status"] in ("ok", "tags_wrong") and ref.get("id"):
            meta = reference_metadata(ref)
            if meta.get("title"):
                new = {"title": _prefer_title(label["title"], meta["title"]), "artists": _prefer_artists(label["artists"], meta.get("artists") or [])}
                wrong = res["status"] == "tags_wrong"                      # the audio is another song: its album details go too
                for k in ("album", "albumartist", "date", "tracknumber", "discnumber", "isrc", "genre"):
                    if meta.get(k) and (wrong or not tags.get(k)): new[k] = meta[k]
                if str(new.get("discnumber") or "") in ("0", "1"): new.pop("discnumber", None)     # "disc 1 of 1" says nothing
                how = f"matched {ref.get('artist')} - {ref.get('title')} on {str(ref.get('source') or 'the catalog').title()} by fingerprint"
                if not tags["has_cover"] and meta.get("cover_url"): cover = fetch_bytes(meta["cover_url"])
                st = p.stat()
                audit_put(rel, dict(res, status="ok", mtime=st.st_mtime, size=st.st_size, checked_at=time.time(), duration=round(tags["duration"], 1),
                                    label={"title": new["title"], "artist": ", ".join(new["artists"]), "album": new.get("album") or tags.get("album"), "isrc": new.get("isrc") or tags.get("isrc")}))
        elif res["status"] == "mismatch":
            flagged = res.get("reason") or "The audio isn't the song its tags name"
    if not new and notes:
        new = {"title": label["title"]}
        if not tags.get("artists") and label["artists"]: new["artists"] = label["artists"]
        if not tags.get("album") and label.get("album"): new["album"] = label["album"]
        how = "cleaned up (" + ", ".join(notes) + ")" + ("" if quick else ", not confirmed by the catalog")
    changes = {k: v for k, v in new.items() if _tag_value(v) != _tag_value(tags.get(k)) and _tag_value(v)}
    if not changes and not cover:
        with library_cache_lock: shown = dict(library_cache_data.get(rel) or {})
        refresh_library_entry(rel)
        with library_cache_lock: now = dict(library_cache_data.get(rel) or {})
        if any(shown.get(k) != now.get(k) for k in ("title", "artist", "album")):
            return dict(out, before={"title": shown.get("title") or "", "artist": shown.get("artist") or ""},
                        after={"title": now.get("title") or "", "artist": now.get("artist") or ""}, result="refreshed",
                        how="the library was showing out-of-date details; the file's own tags were right" + (f". {flagged}" if flagged else ""))
        return dict(out, result="flagged" if flagged else "ok", why=flagged or "Already right")
    before = {k: tags.get(k) for k in changes}
    write_track_tags(p, changes, cover=cover, replace_cover=False)
    refresh_library_entry(rel)
    fid = _record_fix(rel, before, changes, how, bool(cover))
    after = {"title": changes.get("title", tags.get("title") or ""), "artist": ", ".join(changes.get("artists") or tags.get("artists") or [])}
    return dict(out, result="fixed" if "fingerprint" in how else "cleaned", id=fid, after=after, how=how, changed=sorted(changes) + (["cover"] if cover else []),
                why=flagged, old_tags={k: tags.get(k) for k in ("artists", "albumartist", "album")})

def undo_fix(fid):
    """Put back the tags a fix changed. (A cover it added stays.)"""
    with _history_lock:
        hist = _load_json_file(TAGFIX_HISTORY, [])
        item = next((h for h in hist if h.get("id") == fid), None)
    if not item: raise ValueError("That change isn't in the history any more.")
    p = Path(get_real_music_dir()) / item["rel"]
    if not p.is_file(): raise ValueError("The file isn't there any more.")
    before = item.get("before") or {}
    write_track_tags(p, {k: v for k, v in before.items() if _tag_value(v)}, clear=[k for k, v in before.items() if not _tag_value(v)])
    old_cover = item.get("old_cover")                                       # the tag editor kept the picture it replaced
    if old_cover is not None:
        kept = TAG_EDIT_COVERS / old_cover if old_cover else None
        if kept and kept.is_file(): write_track_tags(p, {}, cover=kept.read_bytes())
        elif not old_cover: write_track_tags(p, {}, clear=["cover"])
        if kept: kept.unlink(missing_ok=True)
    refresh_library_entries([item["rel"]], cover_changed=[item["rel"]] if old_cover is not None else ())
    music, back = Path(get_real_music_dir()), item.get("moved_from")
    if back and not (music / back).exists():                               # it moved with the fix: back to its old folder
        dest = music / back
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(p), str(dest))
        if p.with_suffix(".lrc").is_file() and not dest.with_suffix(".lrc").exists(): shutil.move(str(p.with_suffix(".lrc")), str(dest.with_suffix(".lrc")))
        move_library_paths(item["rel"], back)
        _remove_empty_dirs([item["rel"]])
        item["rel"] = back
    with _history_lock:
        hist = [h for h in _load_json_file(TAGFIX_HISTORY, []) if h.get("id") != fid]
        _save_json_file(TAGFIX_HISTORY, hist)
    with tagfix_lock:
        for r in tagfix_state["results"]:
            if r.get("id") == fid: r.update(result="undone")
    return item["rel"]

def _tagfix_log(msg):
    tagfix_state["logs"].append(msg)

def _run_tagfix(rels, quick):
    counts = collections.Counter()
    it, it_lock = iter(sorted(rels, key=str.lower)), threading.Lock()
    changed = {}                                                           # {rel: tags before} of the songs changed, to file them after

    def worker():
        while not tagfix_stop.is_set():
            with it_lock: rel = next(it, None)
            if rel is None: return
            try: r = fix_track(rel, quick=quick)
            except Exception as ex:
                r = {"rel": rel, "result": "error", "why": str(ex)[:200]}
            old = r.pop("old_tags", None)
            with tagfix_lock:
                if old and r["result"] in ("fixed", "cleaned"): changed[rel] = old
                counts[r["result"]] += 1
                tagfix_state["scanned"] += 1
                tagfix_state["changed"] = counts["fixed"] + counts["cleaned"] + counts["refreshed"]
                if r["result"] != "ok": tagfix_state["results"].insert(0, r)
                del tagfix_state["results"][2000:]
            if r["result"] in ("fixed", "cleaned", "refreshed"):
                b, a = r["before"], r["after"]
                what = []
                if a["title"] != b["title"]: what.append(f"'{b['title']}' → '{a['title']}'")
                if a["artist"] != b["artist"]: what.append(f"by {a['artist']}")
                filled = [k for k in r.get("changed") or [] if k not in ("title", "artists")]
                if filled: what.append("filled " + ", ".join(filled))
                _tagfix_log(f"[{ {'fixed': 'FIXED', 'cleaned': 'CLEANED', 'refreshed': 'RE-READ'}[r['result']] }] {rel}: {' · '.join(what) or 'updated'} ({r['how']})")
            elif r["result"] in ("flagged", "error", "skipped"):
                _tagfix_log(f"[{r['result'].upper()}] {rel}: {r.get('why')}")

    try:
        threads = [threading.Thread(target=worker, daemon=True) for _ in range(1 if quick else 2)]
        for t in threads: t.start()
        for t in threads: t.join()
        audit_flush()
        if changed:
            try: _file_tagfixes(changed)
            except Exception as ex: _tagfix_log(f"[ERR] Moving changed songs into their folders failed: {ex}")
        if counts["fixed"] or counts["cleaned"] or counts["refreshed"]: rebuild_in_memory_tree()
    except Exception as ex:
        _tagfix_log(f"[ERR] {ex}")
    with tagfix_lock: tagfix_state["status"] = "stopped" if tagfix_stop.is_set() else "completed"
    _tagfix_log(f"[FINISH] {tagfix_state['scanned']}/{len(rels)} checked · confirmed and fixed {counts['fixed']} · cleaned up {counts['cleaned']} · re-read {counts['refreshed']} · "
                f"already right {counts['ok']} · flagged {counts['flagged']} · skipped {counts['skipped']} · errors {counts['error']}")

def _file_tagfixes(changed):
    """After a run: songs given another artist or album go where their tags say (see refile_songs). Undo puts them back;
    an album-mate that went along gets a change of its own on the list, so it can be put back too."""
    moves = refile_songs(changed, note=_tagfix_log)
    if not moves: return
    with _history_lock:
        hist = _load_json_file(TAGFIX_HISTORY, [])
        for m in moves:
            if m["why"] != "tags": continue
            h = next((h for h in hist if h.get("rel") == m["to"]), None)          # its newest fix (the history is newest first)
            if h: h["moved_from"] = m["from"]
        _save_json_file(TAGFIX_HISTORY, hist)
    rows = []
    for m in moves:
        where = str(Path(m["to"]).parent)
        if m["why"] == "tags":
            with tagfix_lock:
                for r in tagfix_state["results"]:
                    if r.get("rel") == m["to"]: r["how"] = f"{r.get('how') or ''} · moved to {where}".strip(" ·")
            continue
        was, now = (m.get("set") or {}).get("albumartist") or ["", ""]
        with library_cache_lock: e = dict(library_cache_data.get(m["to"]) or {})
        fid = _record_fix(m["to"], {"albumartist": was or None} if was != now else {}, {"albumartist": now} if was != now else {},
                          f"moved with its album to {where}", False, moved_from=m["from"])
        rows.append({"rel": m["to"], "result": "moved", "id": fid, "before": {"title": e.get("title") or "", "artist": e.get("artist") or ""},
                     "after": {"title": e.get("title") or "", "artist": e.get("artist") or ""}, "how": f"moved with its album to {where}",
                     "changed": ["albumartist"] if was != now else []})
    with tagfix_lock:
        tagfix_state["results"][:0] = rows

@app.route("/api/admin/tagfix/start", methods=["POST"])
def api_admin_tagfix_start():
    d = _json()
    if storage_refuse(): return storage_refuse()
    rels = scope_rels(d)
    if not rels: return jsonify({"error": "There are no songs there."}), 400
    with tagfix_lock:
        if tagfix_state["status"] == "running": return jsonify({"error": "The tag fixer is already running."}), 409
        tagfix_stop.clear()
        tagfix_state.update(status="running", total=len(rels), scanned=0, changed=0, results=[], scope=scope_text(d), quick=bool(d.get("quick")), started_at=time.time())
        tagfix_state["logs"].clear()
    _tagfix_log(f"[INIT] Fixing titles and tags of {len(rels)} song{'s' if len(rels) != 1 else ''} in {scope_text(d)}"
                + (" (cleanup only)." if d.get("quick") else ". Each song is looked up and confirmed by its fingerprint."))
    activity("library", f"Started fixing titles and tags in {scope_text(d)}", admin_name())
    threading.Thread(target=_run_tagfix, args=(rels, bool(d.get("quick"))), daemon=True, name="tagfix").start()
    return jsonify({"ok": True, "total": len(rels)})

@app.route("/api/admin/tagfix/stop", methods=["POST"])
def api_admin_tagfix_stop():
    tagfix_stop.set()
    return jsonify({"ok": True})

@app.route("/api/admin/tagfix/status")
def api_admin_tagfix_status():
    with tagfix_lock:
        return jsonify({k: (list(v) if k == "logs" else v[:300] if k == "results" else v) for k, v in tagfix_state.items()})

@app.route("/api/admin/tagfix/undo", methods=["POST"])
def api_admin_tagfix_undo():
    d = _json()
    with tagfix_lock:
        ids = [r["id"] for r in tagfix_state["results"] if r.get("id") and r["result"] in ("fixed", "cleaned", "moved")] if d.get("all") else [str(d.get("id") or "")]
    done, errors = 0, []
    for fid in ids:
        try:
            undo_fix(fid)
            done += 1
        except ValueError as ex: errors.append(str(ex))
    if done: rebuild_in_memory_tree()
    if not done and errors: return jsonify({"error": errors[0]}), 400
    return jsonify({"ok": True, "undone": done})


# --- TAG EDITOR: admins change a song's or an album's tags and cover from the player ---
# Only the fields someone changed are written, to the songs where they differ, and each song's change goes in the same
# history as the fixers' (config/tag_fixes.json), so Undo puts the old tags back. A replaced cover is kept for a day so
# Undo can put it back too (then it's deleted: Axdio keeps no copies of music). Files aren't renamed or moved.
TAG_EDIT_FIELDS = ("title", "artists", "album", "albumartist", "date", "tracknumber", "discnumber", "genre")
TAG_EDIT_ONE_SONG = ("title", "tracknumber")                    # the same title or number on a whole album makes no sense
TAG_EDIT_TYPES = (".flac", ".mp3", ".m4a", ".m4b", ".ogg", ".oga", ".opus", ".wav")
TAG_EDIT_COVERS = CONFIG_DIR / "tag_edit_covers"
TAG_EDIT_MAX_SONGS = 500
TAG_EDIT_MAX_COVER = 10 * 1024 * 1024
_NUM_TAG_RE = re.compile(r"\d{1,4}(?:/\d{1,4})?")
_DATE_TAG_RE = re.compile(r"\d{4}(?:-\d{2}(?:-\d{2})?)?")

def tag_editor_allowed(user):
    return bool(cfg().get("feature_tag_editor", True)) and _radio_admin(user)

def _cover_bytes(path):
    """The embedded cover of a file (bytes), or None."""
    from mutagen import File as MFile
    from mutagen.mp4 import MP4
    try: f = MFile(str(path))
    except Exception: return None
    if f is None: return None
    t = f.tags
    try:
        if t is not None and hasattr(t, "getall"):
            pics = t.getall("APIC")
            return bytes(pics[0].data) if pics else None
        if isinstance(f, MP4):
            covr = (t or {}).get("covr") or []
            return bytes(covr[0]) if covr else None
        pics = getattr(f, "pictures", None) or []
        if pics: return bytes(pics[0].data)
        mbp = (t or {}).get("metadata_block_picture") if t is not None else None
        if mbp:
            from mutagen.flac import Picture
            return bytes(Picture(base64.b64decode(mbp[0])).data)
    except Exception: pass
    return None

def _tag_edit_rels(d):
    rels = d.get("rels")
    if not isinstance(rels, list) or not rels: raise ValueError("Choose the songs to edit.")
    rels = list(dict.fromkeys(str(r) for r in rels))
    if len(rels) > TAG_EDIT_MAX_SONGS: raise ValueError(f"Edit at most {TAG_EDIT_MAX_SONGS} songs at once.")
    music = Path(get_real_music_dir()).resolve()
    with library_cache_lock: known = [r for r in rels if r in library_cache_data]
    if len(known) != len(rels): raise ValueError("Some of these songs aren't in the library (any more).")
    for r in rels:
        if not (music / r).resolve().is_relative_to(music): raise ValueError("Some of these songs aren't in the library (any more).")
    return rels

def _tag_edit_row(rel, tags):
    t = tags or {}
    return {"rel": rel, "title": t.get("title") or "", "artists": "; ".join(t.get("artists") or []), "album": t.get("album") or "",
            "albumartist": t.get("albumartist") or "", "date": t.get("date") or "", "tracknumber": t.get("tracknumber") or "",
            "discnumber": t.get("discnumber") or "", "genre": t.get("genre") or "", "has_cover": bool(t.get("has_cover")),
            "writable": Path(rel).suffix.lower() in TAG_EDIT_TYPES and tags is not None}

def _clean_tag_input(changes, many):
    """The editor's fields -> {meta key: value ("" clears it)}, or ValueError saying what's wrong."""
    if not isinstance(changes, dict): raise ValueError("Nothing to change.")
    out = {}
    for k, v in changes.items():
        if k not in TAG_EDIT_FIELDS: raise ValueError(f"Axdio doesn't edit {k}.")
        if many and k in TAG_EDIT_ONE_SONG: raise ValueError("Titles and track numbers are changed one song at a time.")
        v = re.sub(r"[\x00-\x1f\x7f]", " ", str(v if v is not None else "")).strip()
        v = re.sub(r"\s{2,}", " ", v)
        if len(v) > 500: raise ValueError("That's too long for a tag (500 characters at most).")
        if k in ("tracknumber", "discnumber") and v and not _NUM_TAG_RE.fullmatch(v.replace(" ", "")):
            raise ValueError("Write the track and disc numbers as numbers, like 3 or 3/12.")
        if k in ("tracknumber", "discnumber"): v = v.replace(" ", "")
        if k == "date" and v and not _DATE_TAG_RE.fullmatch(v):
            raise ValueError("Write the year like 2019, or a date like 2019-05-31.")
        if k == "title" and not v: raise ValueError("A song needs a title.")
        if k == "artists":
            v = [a.strip() for a in v.split(";") if a.strip()]
            if not v: raise ValueError("A song needs an artist.")
        out[k] = v
    return out

def _decode_cover(data):
    if not isinstance(data, str) or not data: raise ValueError("That picture can't be read.")
    if data.startswith("data:"): data = data.split(",", 1)[-1]
    try: raw = base64.b64decode(data, validate=True)
    except ValueError: raise ValueError("That picture can't be read.")
    if len(raw) > TAG_EDIT_MAX_COVER: raise ValueError("Use a picture under 10 MB.")
    if not (raw[:3] == b"\xff\xd8\xff" or raw[:8] == b"\x89PNG\r\n\x1a\n"): raise ValueError("Use a JPEG or PNG picture.")
    return raw

def _keep_old_cover(fid, data):
    """Keep a replaced cover for a day, for Undo. Returns its file name, "" for "there was none"."""
    if not data: return ""
    TAG_EDIT_COVERS.mkdir(parents=True, exist_ok=True)
    now = time.time()
    for f in TAG_EDIT_COVERS.iterdir():
        try:
            if now - f.stat().st_mtime > 86400: f.unlink()
        except OSError: pass
    name = f"{fid}.img"
    (TAG_EDIT_COVERS / name).write_bytes(data)
    return name

@app.route("/api/tags/editor", methods=["GET", "POST"])
def api_tag_editor():
    """GET: may this listener edit tags? POST {rels}: the songs' tags as the editor shows them."""
    u = get_current_user()
    if request.method == "GET": return jsonify({"can_edit": tag_editor_allowed(u), "can_lyrics": lyrics_editor_allowed(u)})
    if not tag_editor_allowed(u): return jsonify({"error": "Only admins can edit tags."}), 403
    try: rels = _tag_edit_rels(_json())
    except ValueError as ex: return jsonify({"error": str(ex)}), 400
    music = Path(get_real_music_dir())
    return jsonify({"songs": [_tag_edit_row(r, read_track_tags(music / r)) for r in rels]})

@app.route("/api/tags/save", methods=["POST"])
def api_tag_save():
    """{rels, set: {field: value}, cover: base64 JPEG/PNG, remove_cover}. Writes what differs; says what changed."""
    u = get_current_user()
    if not tag_editor_allowed(u): return jsonify({"error": "Only admins can edit tags."}), 403
    if storage_refuse(): return storage_refuse()
    d = _json()
    try:
        rels = _tag_edit_rels(d)
        want = _clean_tag_input(d.get("set") or {}, len(rels) > 1)
        cover = _decode_cover(d["cover"]) if d.get("cover") else None
    except ValueError as ex: return jsonify({"error": str(ex)}), 400
    drop_cover = bool(d.get("remove_cover")) and not cover
    if not want and not cover and not drop_cover: return jsonify({"error": "Nothing to change."}), 400
    music, ids, changed, covers, skipped, errors = Path(get_real_music_dir()), [], [], [], [], []
    for rel in rels:
        p = music / rel
        tags = read_track_tags(p)
        if tags is None or p.suffix.lower() not in TAG_EDIT_TYPES:
            skipped.append(rel); continue
        now = {k: _tag_value(tags.get(k)) for k in want}
        set_ = {k: v for k, v in want.items() if _tag_value(v) and _tag_value(v) != now[k]}
        clear = [k for k, v in want.items() if not _tag_value(v) and now[k]]
        old_cover = _cover_bytes(p) if (cover or drop_cover) else None
        new_cover = cover if cover and cover != old_cover else None
        take_off = drop_cover and old_cover is not None
        if not set_ and not clear and not new_cover and not take_off: continue
        fid = time.strftime("%Y%m%d%H%M%S-") + uuid.uuid4().hex[:6]
        try:
            write_track_tags(p, set_, cover=new_cover, clear=clear + (["cover"] if take_off else []))
        except Exception as ex:
            errors.append(f"{Path(rel).name}: {ex}"); continue
        extra = {}
        if new_cover or take_off: extra["old_cover"] = _keep_old_cover(fid, old_cover)
        before = {k: tags.get(k) for k in list(set_) + clear}
        item = {"id": fid, "rel": rel, "at": time.time(), "before": before, "after": dict(set_, **{k: "" for k in clear}),
                "how": f"edited in the player by {u}", "cover_added": bool(new_cover), **extra}
        with _history_lock:
            hist = _load_json_file(TAGFIX_HISTORY, [])
            hist.insert(0, item)
            _save_json_file(TAGFIX_HISTORY, hist[:20000])
        ids.append(fid); changed.append(rel)
        if new_cover or take_off: covers.append(rel)
    if changed: refresh_library_entries(changed, cover_changed=covers)
    if changed:
        what = f"“{read_track_tags(music / changed[0]).get('title') or Path(changed[0]).stem}”" if len(changed) == 1 else f"{len(changed)} songs"
        activity("library", f"Edited the tags of {what} in the player", u)
    if errors and not changed: return jsonify({"error": "The tags couldn't be written: " + errors[0]}), 500
    return jsonify({"ok": True, "changed": len(changed), "ids": ids, "skipped": len(skipped), "errors": errors[:5]})

@app.route("/api/tags/undo", methods=["POST"])
def api_tag_undo():
    u = get_current_user()
    if not tag_editor_allowed(u): return jsonify({"error": "Only admins can edit tags."}), 403
    ids = (_json().get("ids") or [])[:TAG_EDIT_MAX_SONGS]
    done, errors = 0, []
    for fid in ids:
        try:
            undo_fix(str(fid)); done += 1
        except (ValueError, OSError) as ex: errors.append(str(ex))
    if not done and errors: return jsonify({"error": errors[0]}), 400
    activity("library", f"Undid a tag edit ({done} song{'s' if done != 1 else ''})", u)
    return jsonify({"ok": True, "undone": done})


# --- DUPLICATES ---
# Two files are the same song only when the audio says so: the same title and an artist in common (once cleaned up, as
# the tag fixer does), the same length within 3 seconds, no sign that one is another edit (clean, radio edit), and
# fingerprints that match closely over the first four minutes, throughout (an instrumental matches on average but not
# where the vocals are). Of each set, the copy with the most complete tags stays; a lossless copy always beats a lossy
# one. It gets whatever tags, cover and lyrics file it was missing from the others, the others are deleted for good (the
# page warns first; config/removed.json notes them), and likes, playlists, history and the listening log that pointed at
# them point at the copy that stays. It ends up in its album's folder when one of the copies was there: the album is what most of that
# folder's songs are tagged with, so an album copy tagged as the single still counts. A song that joins its album that
# way takes the album's tags, its number on the album and the album's cover.
DUP_IGNORE = CONFIG_DIR / "duplicates_ignored.json"
DUP_REPAIR_MARK = CONFIG_DIR / "duplicates_repair_v1"
DUP_BER, DUP_WORST, DUP_SECONDS, DUP_FP_SECONDS = 0.10, 0.15, 3.0, 240
_SINGLE_RE = re.compile(r"(?i)\s*(?:[-\u2013]\s*single|[\(\[]single[\)\]])\s*$")
_EDITION_RE = re.compile(r"(?i)\s*[\(\[][^\)\]]*\b(?:deluxe|remaster(?:ed)?|edition|expanded|anniversary|bonus|explicit|clean)\b[^\)\]]*[\)\]]")
dup_resolve_lock = threading.Lock()
_EDIT_RE = re.compile(r"(?i)\b(?:clean|radio\s+edit|censored|explicit|edited)\b")
dup_state = {"status": "idle", "logs": collections.deque(maxlen=800), "total": 0, "scanned": 0, "groups": [], "scope": "",
             "auto": False, "started_at": 0, "removed": 0}
dup_lock = threading.RLock()
dup_stop = threading.Event()

def _dup_log(msg):
    dup_state["logs"].append(msg)

def _dup_label(rel, e):
    """(title key, version markers, artist keys) of a library entry, cleaned up like the tag fixer would."""
    artist = e.get("artist") if e.get("artist") and e.get("artist") != "Unknown Artist" else ""
    label, _ = clean_label({"title": e.get("title") or "", "artists": [artist] if artist else [], "albumartist": e.get("album_artist") or "",
                            "tracknumber": str(e.get("track_number") or "")}, rel)
    tk, marks = title_key(label["title"])
    return tk, marks, artist_keys(label["artists"])

def _is_lossless(p):
    ext = p.suffix.lower()
    if ext in (".flac", ".wav", ".aif", ".aiff"): return True
    if ext in (".m4a", ".mp4"):
        try:
            from mutagen import File as MFile
            return "alac" in str(getattr(MFile(str(p)).info, "codec", "")).lower()
        except Exception: return False
    return False

def _bitrate(p):
    try:
        from mutagen import File as MFile
        return int((getattr(MFile(str(p)).info, "bitrate", 0) or 0) / 1000)
    except Exception: return 0

def _cover_data(p):
    """The embedded front cover's bytes, or None."""
    try:
        from mutagen import File as MFile
        f = MFile(str(p))
        if getattr(f, "pictures", None): return f.pictures[0].data
        tags = getattr(f, "tags", None) or {}
        for k in list(tags.keys()):
            if str(k).startswith("APIC"): return tags[k].data
        if "covr" in tags and tags["covr"]: return bytes(tags["covr"][0])
    except Exception: pass
    return None

def _copy_facts(rel):
    """What one copy has going for it: format, bitrate and how complete its tags are."""
    p = Path(get_real_music_dir()) / rel
    tags = read_track_tags(p) or {}
    _, notes = clean_label(tags, rel)
    have = [k for k in ("title", "artists", "album", "albumartist", "date", "tracknumber", "isrc", "genre") if tags.get(k)]
    lrc = p.with_suffix(".lrc").is_file()
    score = len(have) + (2 if tags.get("has_cover") else 0) + (1 if (tags.get("cover_bytes") or 0) >= 40 * 1024 else 0) \
        + (0 if notes else 1) + (1 if lrc else 0)
    missing = [k for k in ("title", "artists", "album", "tracknumber", "date", "isrc") if not tags.get(k)] + ([] if tags.get("has_cover") else ["cover"])
    return {"rel": rel, "format": p.suffix.lstrip(".").upper(), "lossless": _is_lossless(p), "bitrate": _bitrate(p), "score": score,
            "missing": missing, "lyrics": lrc, "duration": round(tags.get("duration") or 0, 1), "tags": tags,
            "title": tags.get("title") or "", "artist": ", ".join(tags.get("artists") or []), "album": tags.get("album") or ""}

def _keeper(copies):
    """The copy to keep: lossless first, then the most complete tags, the higher bitrate, and a copy in an album folder."""
    def in_album(c):
        a = c["tags"].get("album") or ""
        return bool(a) and _norm(Path(c["rel"]).parent.name) == _norm(a)
    return max(copies, key=lambda c: (c["lossless"], c["score"], c["bitrate"], in_album(c), -len(c["rel"])))

def _album_base(name):
    """An album or folder name for comparing the two: without ' - Single' / ' - EP' or an edition ('(Deluxe)')."""
    return _norm(_EDITION_RE.sub("", re.sub(r"(?i)\s*[-\u2013]\s*(?:single|ep)\s*$", "", name or "")))

def _single_like(album, title):
    """Tagged as a single: no album, '... - Single', or the album is named after the song."""
    return not album or bool(_SINGLE_RE.search(album)) or _album_base(album) == title_key(title)[0]

def _folder_album(folder):
    """(the album most of a folder's songs are tagged with, how many are, how many songs it has), from the library index."""
    with library_cache_lock:
        albums = [e.get("album") or "" for r, e in library_cache_data.items() if isinstance(e, dict) and str(Path(r).parent) == folder]
    if not albums: return "", 0, 0
    album, n = collections.Counter(albums).most_common(1)[0]
    return album, n, len(albums)

def _home_rank(folder):
    """(rank, album) of a folder as an album's home, or (None, album) when it isn't one: it has to be named after the
    album most of its songs are tagged with. A real album (more than one song, not a single) ranks first, then fuller."""
    album, n, total = _folder_album(folder)
    if folder in ("", ".") or not album or _album_base(Path(folder).name) != _album_base(album): return None, album
    return (not _SINGLE_RE.search(album) and total >= 2, n, total), album

def _album_home(keep, copies):
    """Where the kept copy belongs: (folder to move it to or None, the copy whose place it takes, the album that folder
    holds or None). Of the copies' folders that are an album's home, a real album comes before a single, then the fullest;
    and it has to be an album one of the copies is tagged with, unless they're all tagged as the single (a single that's
    also on its album). Without one, an existing folder of the album the kept copy has, in the artist's folder."""
    here = str(Path(keep["rel"]).parent)
    tagged = {_album_base(c["tags"].get("album")) for c in copies if c["tags"].get("album")}
    singles = all(_single_like(c["tags"].get("album"), c["tags"].get("title") or c["title"]) for c in copies)
    ranked = []
    for c in copies:
        folder = str(Path(c["rel"]).parent)
        rank, album = _home_rank(folder)
        if rank and (_album_base(album) in tagged or (singles and rank[0])): ranked.append((rank, c is keep, c, folder, album))
    if ranked:
        _, _, best, folder, album = max(ranked, key=lambda x: (x[0], x[1]))
        return (None, None, album) if folder == here else (folder, best, album)
    album = keep["tags"].get("album") or next((c["tags"].get("album") for c in copies if c["tags"].get("album")), "")
    if _single_like(album, keep["tags"].get("title") or keep["title"]) or _norm(album) == "singles": return None, None, None
    if _album_base(Path(here).name) == _album_base(album): return None, None, album
    top = keep["rel"].split("/")[0] if "/" in keep["rel"] else ""
    root = Path(get_real_music_dir()) / top
    if top and root.is_dir():
        for sub in root.iterdir():
            if sub.is_dir() and _album_base(sub.name) == _album_base(album): return f"{top}/{sub.name}", None, album
    return None, None, None

def _joins_album(tags, album, place_tags):
    """Whether a song in `album`'s folder takes that album's tags: it's tagged as the single (or nothing), or the copy
    whose place it took was on that album. A song tagged as some other album is left as it is."""
    if not album or _album_base(tags.get("album")) == _album_base(album): return False
    return bool(place_tags) and _album_base(place_tags.get("album")) == _album_base(album) or _single_like(tags.get("album"), tags.get("title"))

def _album_track_number(artist, album, title):
    """(track, disc) of a song on an album, from the album's track list on Deezer, or (None, None)."""
    try:
        for a in (http_json("https://api.deezer.com/search/album?limit=10&q=" + urllib.parse.quote(f"{artist} {album}")) or {}).get("data") or []:
            if _album_base(a.get("title")) != _album_base(album) or not artist_keys([artist]) & artist_keys([(a.get("artist") or {}).get("name") or ""]):
                continue
            for t in (http_json(f"https://api.deezer.com/album/{a['id']}/tracks?limit=300") or {}).get("data") or []:
                if t.get("track_position") and title_match(title, t.get("title") or "")[0]:
                    return int(t["track_position"]), int(t.get("disk_number") or 1)
    except Exception: pass
    return None, None

def _fit_album(rel, album, place_tags=None):
    """The kept copy is in `album`'s folder. If it's tagged as the single, it takes the album's name, artist, date and
    cover, and its number on the album: the number of the copy it replaced when that one was on the album, otherwise
    Deezer's, otherwise the replaced copy's when no other song of the album has it. Returns the album, or None."""
    music = Path(get_real_music_dir())
    p = music / rel
    tags = read_track_tags(p) or {}
    if not _joins_album(tags, album, place_tags): return None
    place_fits = bool(place_tags) and _album_base(place_tags.get("album")) == _album_base(album)
    folder = str(Path(rel).parent)
    with library_cache_lock:
        sibs = [(r, dict(e)) for r, e in library_cache_data.items() if isinstance(e, dict) and r != rel and str(Path(r).parent) == folder
                and _album_base(e.get("album")) == _album_base(album)]
    ref = next((music / r for r, _ in sibs if (music / r).is_file()), None)
    rt = (read_track_tags(ref) or {}) if ref else {}
    src = place_tags if place_fits else rt
    num = lambda v: str(v or "").split("/")[0].strip().lstrip("0")
    used = {num(e.get("track_number")) for _, e in sibs} - {""}
    theirs = num((place_tags or {}).get("tracknumber"))
    track, disc = (theirs, (place_tags or {}).get("discnumber")) if place_fits and theirs else (None, None)
    if not track:
        artist = (tags.get("artists") or [tags.get("albumartist") or ""])[0]
        track, disc = _album_track_number(artist, album, tags.get("title") or Path(rel).stem)
        track = num(track)
        if not track or track in used: track, disc = (theirs, None) if theirs and theirs not in used else (None, None)
    meta = {"album": album, "albumartist": src.get("albumartist") or rt.get("albumartist"), "date": src.get("date") or rt.get("date"),
            "tracknumber": track, "discnumber": disc}
    cover = _cover_data(ref) if ref and rt.get("has_cover") else None
    write_track_tags(p, meta, cover=cover, replace_cover=True, clear=() if track else ("tracknumber",))
    return album

def _remove_empty_dirs(rels):
    """Folders these files left completely empty go (anything still in them, even a cover image, keeps them)."""
    music = Path(get_real_music_dir())
    for rel in rels:
        d = (music / rel).parent
        while d != music and d.is_relative_to(music):
            try: d.rmdir()
            except OSError: break
            d = d.parent

def _dup_proposal(rels):
    copies = [_copy_facts(r) for r in rels if (Path(get_real_music_dir()) / r).is_file()]
    if len(copies) < 2: return None
    keep = _keeper(copies)
    home, place, album = _album_home(keep, copies)
    gid = hashlib.sha1("\n".join(sorted(rels)).encode()).hexdigest()[:12]
    name = (Path(place["rel"]).stem if place else Path(keep["rel"]).stem) + Path(keep["rel"]).suffix
    tags = dict(keep["tags"])
    if not tags.get("album"): tags["album"] = next((c["tags"].get("album") for c in copies if c["tags"].get("album")), "")
    joins = album if _joins_album(tags, album, place["tags"] if place else None) else None
    return {"id": gid, "rels": sorted(rels), "keep": keep["rel"], "move_to": home, "move_as": name if home else None, "joins": joins, "state": "found",
            "copies": [{k: v for k, v in c.items() if k != "tags"} | {"role": "keep" if c is keep else "remove"} for c in copies]}

def resolve_duplicates(group):
    """Keep the best copy of a confirmed set, and delete the others for good. Returns where the kept copy ends up. One set
    at a time: the same set asked for twice at once (a second click, Remove all) mustn't run twice."""
    with dup_resolve_lock: return _resolve_duplicates(group)

def _resolve_duplicates(group):
    music = Path(get_real_music_dir())
    copies = [_copy_facts(r) for r in group["rels"] if (music / r).is_file()]
    if len(copies) < 2: raise ValueError("Only one copy is left.")
    keep = _keeper(copies)
    others = sorted([c for c in copies if c is not keep], key=lambda c: -c["score"])
    kp = music / keep["rel"]
    # What the kept copy is missing, from the others: tags, the cover, a lyrics file.
    fill = {}
    for c in others:
        for k in TAGFIX_KEYS:
            if not keep["tags"].get(k) and c["tags"].get(k) and k not in fill: fill[k] = c["tags"][k]
    cover = None
    if not keep["tags"].get("has_cover"):
        cover = next((d for d in (_cover_data(music / c["rel"]) for c in others if c["tags"].get("has_cover")) if d), None)
    if fill or cover: write_track_tags(kp, fill, cover=cover, only_missing=True, replace_cover=False)
    home, place, album = _album_home(keep, copies)
    if not keep["lyrics"]:
        lrc = next((music / c["rel"] for c in others if c["lyrics"]), None)
        if lrc: shutil.copyfile(lrc.with_suffix(".lrc"), kp.with_suffix(".lrc"))
    # The others are deleted for good.
    for c in others:
        record_removal(c["rel"], f"Duplicate of {keep['rel']}", {"kind": "duplicate", "kept": keep["rel"]})
        (music / c["rel"]).unlink(missing_ok=True)
        (music / c["rel"]).with_suffix(".lrc").unlink(missing_ok=True)
    forget_library_paths([c["rel"] for c in others], rebuild=False)
    final = keep["rel"]
    if home:
        dest = music / home / ((Path(place["rel"]).stem if place else kp.stem) + kp.suffix)
        n = 2
        while dest.exists():
            dest = music / home / f"{dest.stem.rsplit(' (', 1)[0]} ({n}){kp.suffix}"
            n += 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(kp), str(dest))
        if kp.with_suffix(".lrc").is_file(): shutil.move(str(kp.with_suffix(".lrc")), str(dest.with_suffix(".lrc")))
        final = str(dest.relative_to(music))
        move_library_paths(keep["rel"], final)
    remap_song_paths({c["rel"]: final for c in others})
    if album: _fit_album(final, album, place["tags"] if place else None)
    refresh_library_entry(final)
    _remove_empty_dirs([c["rel"] for c in others] + [keep["rel"]])
    save_and_rebuild_cache()
    from flask import has_request_context
    activity("library", f"Deleted {len(others)} duplicate{'s' if len(others) != 1 else ''} of {final}",
             admin_name() if has_request_context() else None)
    return final

def _fp_match(a, b):
    """(average, worst-stretch) bit error of two songs' fingerprints at their best alignment: the worst 10% of 2-second
    stretches, where an instrumental or another take of the song gives itself away."""
    if len(a) > len(b): a, b = b, a
    ber, off = fingerprint_similarity(a, b)
    if ber >= 1.0: return 1.0, 1.0
    o = int(round(off / FP_ITEM_SEC))
    errs = [(a[i] ^ b[i + o]).bit_count() / 32.0 for i in range(max(0, -o), min(len(a), len(b) - o))]
    wins = sorted(sum(errs[i:i + 16]) / 16 for i in range(0, max(1, len(errs) - 15), 4))
    return ber, (wins[int(len(wins) * 0.9)] if wins else ber)

def _ignored_sets():
    return [set(x) for x in _load_json_file(DUP_IGNORE, []) if isinstance(x, list)]

def _run_dups(rels, auto):
    try:
        ignored = _ignored_sets()
        buckets = collections.defaultdict(list)
        with library_cache_lock: entries = {r: dict(library_cache_data.get(r) or {}) for r in rels}
        for rel, e in entries.items():
            tk, marks, akeys = _dup_label(rel, e)
            if tk and akeys: buckets[(tk, marks)].append((rel, akeys))
        cands = [b for b in buckets.values() if len(b) > 1]
        todo = sum(len(b) for b in cands)
        with dup_lock: dup_state.update(total=todo)
        _dup_log(f"[DISCOVERY] {len(cands)} title{'s' if len(cands) != 1 else ''} appear more than once ({todo} files). Each set is checked by fingerprint.")
        fps, durs = {}, {}
        music = Path(get_real_music_dir())

        def fp(rel):
            if rel not in fps:
                p = music / rel
                durs[rel] = (read_track_tags(p) or {}).get("duration") or 0
                fps[rel] = audio_fingerprint(p, max_seconds=DUP_FP_SECONDS)
                with dup_lock: dup_state["scanned"] += 1
            return fps[rel]

        for bucket in cands:
            if dup_stop.is_set(): break
            parent = {r: r for r, _ in bucket}
            def root(x):
                while parent[x] != x: x = parent[x]
                return x
            for i, (a, ak) in enumerate(bucket):
                for b, bk in bucket[i + 1:]:
                    if dup_stop.is_set() or root(a) == root(b) or not (ak & bk): continue
                    if bool(_EDIT_RE.search(a)) != bool(_EDIT_RE.search(b)) or \
                       bool(_EDIT_RE.search(entries[a].get("title") or "")) != bool(_EDIT_RE.search(entries[b].get("title") or "")): continue
                    fa, fb = fp(a), fp(b)
                    if abs(durs[a] - durs[b]) > DUP_SECONDS or len(fa) < 60 or len(fb) < 60: continue
                    ber, worst = _fp_match(fa, fb)
                    if ber <= DUP_BER and worst <= DUP_WORST: parent[root(b)] = root(a)
            sets = collections.defaultdict(list)
            for r, _ in bucket: sets[root(r)].append(r)
            for members in sets.values():
                if len(members) < 2 or any(set(members) <= s for s in ignored): continue
                prop = _dup_proposal(members)
                if not prop: continue
                if auto: prop["state"] = "removing"
                with dup_lock: dup_state["groups"].append(prop)
                _dup_log(f"[FOUND] {len(members)} copies of '{prop['copies'][0]['title'] or Path(members[0]).stem}': keeping {prop['keep']}"
                         + (f", moving it to {prop['move_to']}/" if prop["move_to"] else "") + (f", as part of {prop['joins']}" if prop["joins"] else ""))
                if auto:
                    try:
                        final = resolve_duplicates(prop)
                        prop.update(state="resolved", final=final)
                        with dup_lock: dup_state["removed"] += len(members) - 1
                        _dup_log(f"[FIXED] Kept {final}; deleted the other{'s' if len(members) > 2 else ''}")
                    except Exception as ex:
                        prop.update(state="error", error=str(ex)[:200])
                        _dup_log(f"[ERR] {ex}")
        with dup_lock: dup_state["status"] = "stopped" if dup_stop.is_set() else "completed"
        n = len(dup_state["groups"])
        _dup_log(f"[FINISH] {n} set{'s' if n != 1 else ''} of duplicates" + (f" · {dup_state['removed']} removed" if dup_state["removed"] else ""))
    except Exception as ex:
        with dup_lock: dup_state["status"] = "error"
        _dup_log(f"[ERR] {ex}")
        _dup_log(traceback.format_exc())

def repair_duplicate_homes():
    """Axdio 2.10.0 could keep a song in its single's folder when the copy it removed was in the album's folder but tagged
    as the single. Once, after a scan: each such song moves into the album's folder, in the removed copy's place, and takes
    the album's tags. Returns where the songs went."""
    music = Path(get_real_music_dir())
    with quarantine_lock:
        idx = [i for i in _load_json_file(QUARANTINE_INDEX, []) + _load_json_file(REMOVED_LOG, []) if i.get("kind") == "duplicate"]
    seen, moved = set(), []
    for item in sorted(idx, key=lambda i: i.get("at") or 0):
        kept, gone = item.get("kept") or "", item.get("rel_path") or ""
        if not kept or not gone or (kept, gone) in seen: continue
        seen.add((kept, gone))
        kp, folder, here = music / kept, str(Path(gone).parent), str(Path(kept).parent)
        if folder == here or not kp.is_file() or not (music / folder).is_dir(): continue
        (rank, album), (mine, _) = _home_rank(folder), _home_rank(here)
        if not rank or not rank[0] or (mine and mine >= rank): continue
        try: gtags = read_track_tags(Path(item.get("file") or "")) or {}
        except Exception: gtags = {}
        ktags = read_track_tags(kp) or {}
        if not (_album_base(gtags.get("album")) == _album_base(album) or
                (_single_like(gtags.get("album"), gtags.get("title")) and _single_like(ktags.get("album"), ktags.get("title")))): continue
        dest = music / folder / (Path(gone).stem + kp.suffix)
        if dest.exists(): continue
        try:
            shutil.move(str(kp), str(dest))
            if kp.with_suffix(".lrc").is_file(): shutil.move(str(kp.with_suffix(".lrc")), str(dest.with_suffix(".lrc")))
            final = str(dest.relative_to(music))
            move_library_paths(kept, final)
            _fit_album(final, album, gtags)
            refresh_library_entry(final)
            _remove_empty_dirs([kept])
            moved.append(final)
            activity("library", f"Moved {final} into its album (a duplicate removed by 2.10.0 was the album's copy)")
        except Exception as ex:
            print(f"[WARN] Couldn't move {kept} into its album: {ex}")
    if moved:
        save_and_rebuild_cache()
        print(f"[INFO] Duplicates: moved {len(moved)} song(s) into their albums: {', '.join(moved)}")
    DUP_REPAIR_MARK.touch()
    return moved

@app.route("/api/admin/dups/start", methods=["POST"])
def api_admin_dups_start():
    d = _json()
    if storage_refuse(): return storage_refuse()
    rels = scope_rels(d)
    if not rels: return jsonify({"error": "There are no songs there."}), 400
    with dup_lock:
        if dup_state["status"] == "running": return jsonify({"error": "The duplicate finder is already running."}), 409
        dup_stop.clear()
        dup_state.update(status="running", total=0, scanned=0, groups=[], removed=0, scope=scope_text(d), auto=bool(d.get("auto")), started_at=time.time())
        dup_state["logs"].clear()
    _dup_log(f"[INIT] Looking for duplicates among {len(rels)} songs in {scope_text(d)}"
             + (". Confirmed duplicates are removed as they're found." if d.get("auto") else ". Nothing is removed until you say so."))
    threading.Thread(target=_run_dups, args=(rels, bool(d.get("auto"))), daemon=True, name="duplicates").start()
    return jsonify({"ok": True, "songs": len(rels)})

@app.route("/api/admin/dups/stop", methods=["POST"])
def api_admin_dups_stop():
    dup_stop.set()
    return jsonify({"ok": True})

@app.route("/api/admin/dups/status")
def api_admin_dups_status():
    with dup_lock: return jsonify({k: (list(v) if k == "logs" else v) for k, v in dup_state.items()})

@app.route("/api/admin/dups/resolve", methods=["POST"])
def api_admin_dups_resolve():
    d = _json()
    with dup_lock:
        todo = [g for g in dup_state["groups"] if g["state"] == "found" and (d.get("all") or g["id"] == d.get("id"))]
        for g in todo: g["state"] = "removing"
    if not todo: return jsonify({"error": "There's nothing to remove there."}), 404
    done, errors = 0, []
    for g in todo:
        try:
            final = resolve_duplicates(g)
            g.update(state="resolved", final=final)
            done += len(g["rels"]) - 1
        except Exception as ex:
            g.update(state="error", error=str(ex)[:200])
            errors.append(str(ex))
    with dup_lock: dup_state["removed"] += done
    if not done and errors: return jsonify({"error": errors[0]}), 400
    return jsonify({"ok": True, "removed": done})

@app.route("/api/admin/dups/ignore", methods=["POST"])
def api_admin_dups_ignore():
    """'These aren't duplicates': the set is left out of later searches."""
    d = _json()
    with dup_lock: g = next((g for g in dup_state["groups"] if g["id"] == d.get("id")), None)
    if not g: return jsonify({"error": "That set isn't in the results any more."}), 404
    sets = _load_json_file(DUP_IGNORE, [])
    sets.append(g["rels"])
    _save_json_file(DUP_IGNORE, sets[-5000:])
    g["state"] = "ignored"
    return jsonify({"ok": True})


def library_copies(target):
    """Library files that are (or claim to be) this song: same title, and an artist in common."""
    tkey = title_key(target["title"])
    if not tkey[0] or not target.get("artists"): return []
    with library_cache_lock:
        found = [(rel, dict(v)) for rel, v in library_cache_data.items()
                 if isinstance(v, dict) and not rel.startswith("@") and title_key(v.get("title")) == tkey]
    out, missing = [], []
    for rel, v in found:
        if not (Path(get_real_music_dir()) / rel).is_file():
            missing.append(rel)                                  # deleted outside Axdio: not a copy, and not in the library
            continue
        # Same artists too ('Levitating (feat. DaBaby)' isn't a copy of 'Levitating'), from the file's own tags:
        # the library index keeps only the first artist.
        tags = read_track_tags(Path(get_real_music_dir()) / rel) or {}
        credits = tags.get("artists") or [v.get("artist")]
        title = tags.get("title") or v.get("title")
        if same_credits(target["artists"], target["title"], ", ".join(a for a in credits if a), title) or \
           (v.get("album_artist") and same_credits(target["artists"], target["title"], v["album_artist"], title) and len(credits) <= 1):
            out.append(rel)
    if missing: forget_library_paths(missing)
    return out


def _find_in_library(artists, title):
    """rel_path of a library track with this artist and title, whatever its file happens to be named."""
    found = library_copies({"title": title, "artists": artists})
    return found[0] if found else None
























































# --- LYRICS SCANNER ---
def _run_lyrics_task(music_dir):
    global admin_lyrics_state
    with lyrics_lock:
        admin_lyrics_state["status"] = "scraping"
        admin_lyrics_state["logs"].clear()
        admin_lyrics_state["fetched"] = 0
        admin_lyrics_state["scanned"] = 0

    admin_lyrics_state["logs"].append("[INIT] Synchronized lyrics scanner started.")
    items = []
    cdata = globals().get("library_cache_data")
    if isinstance(cdata, dict) and len(cdata) > 0:
        admin_lyrics_state["logs"].append(f"[CACHE] Reading {len(cdata)} indexed tracks from memory cache...")
        for rel_p, meta in cdata.items():
            fp = os.path.join(music_dir, rel_p)
            if os.path.isfile(fp):
                items.append((fp, meta.get("artist") or "", meta.get("title") or "", os.path.basename(fp)))
    else:
        admin_lyrics_state["logs"].append(f"[SCAN] Indexing library directory: {music_dir}...")
        for root, _, files in os.walk(music_dir):
            for f in files:
                if f.lower().endswith((".flac", ".mp3", ".m4a")):
                    items.append((os.path.join(root, f), "", "", f))

    admin_lyrics_state["total"] = len(items)
    admin_lyrics_state["logs"].append(f"[AUDIT] Scanning {len(items)} tracks for missing .lrc files...")
    fetched = 0
    skipped = 0

    for idx, (fp, c_art, c_tit, fname) in enumerate(items, 1):
        admin_lyrics_state["scanned"] = idx
        lrc_path = os.path.splitext(fp)[0] + ".lrc"
        if os.path.exists(lrc_path) and os.path.getsize(lrc_path) > 32:
            skipped += 1
            continue

        artist = c_art
        title = c_tit
        if not artist or not title:
            base = os.path.splitext(fname)[0]
            if " - " in base: artist, title = base.split(" - ", 1)
            else: artist, title = "", base

        artist = re.sub(r"\s*-\s*Topic$", "", str(artist)).strip()
        title = re.sub(r"(?i)\s*[\[\(](official.*?|lyrics?|audio)[\]\)]", "", str(title)).strip()

        admin_lyrics_state["logs"].append(f"[{idx}/{len(items)}] Querying LRCLIB: {artist} - {title}")
        try:
            q = urllib.parse.urlencode({"artist_name": artist, "track_name": title})
            req = urllib.request.Request(f"https://lrclib.net/api/get?{q}", headers={"User-Agent": "Axdio-Music/2.4"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                synced = data.get("syncedLyrics") or data.get("plainLyrics")
                if synced:
                    with open(lrc_path, "w", encoding="utf-8") as lf: lf.write(synced)
                    fetched += 1
                    admin_lyrics_state["fetched"] = fetched
                    admin_lyrics_state["logs"].append(f"  --> [SAVED] Synced .lrc: {fname}")
                else:
                    admin_lyrics_state["logs"].append(f"  --> [MISS] No synced lyrics on LRCLIB.")
        except urllib.error.HTTPError as he:
            if he.code == 404: admin_lyrics_state["logs"].append(f"  --> [MISS] Not on LRCLIB: {fname}")
            else: admin_lyrics_state["logs"].append(f"  --> [ERR] LRCLIB HTTP {he.code}")
        except Exception as e:
            admin_lyrics_state["logs"].append(f"  --> [ERR] {e}")
        time.sleep(0.12)

    with lyrics_lock:
        admin_lyrics_state["status"] = "completed"
        admin_lyrics_state["logs"].append(f"[FINISH] Lyrics scan complete: {fetched} saved, {skipped} already present.")

# ============================================================
# DATA SAVER STREAMING (on-the-fly MP3)
# ============================================================
# Lossless files are re-encoded to 48 kHz constant-bitrate MP3. At 48 kHz every frame is exactly
# 3 x kbps bytes and an encode of N samples always makes floor(N / 1152) + 2 frames, so the final
# size is known before encoding finishes. That lets the first play announce a Content-Length and
# answer Range requests (seeking) while ffmpeg is still running. Finished files are cached.
QUALITY_KBPS = {"high": 320, "normal": 192, "low": 128}
TRANSCODE_DIR = CONFIG_DIR / "transcodes"
MAX_TRANSCODES = max(1, min(4, (os.cpu_count() or 2) // 2))
_tc_jobs = {}
_tc_lock = threading.Lock()
_silent_frames = {}

def _source_samples48(path):
    """Sample count after resampling to 48 kHz (exact for FLAC, from the reported length otherwise)."""
    try:
        if path.suffix.lower() == ".flac":
            with open(path, "rb") as f: head = f.read(42)
            if head[:4] == b"fLaC":
                si = head[8:42]
                rate = (si[10] << 12) | (si[11] << 4) | (si[12] >> 4)
                total = ((si[13] & 0x0F) << 32) | (si[14] << 24) | (si[15] << 16) | (si[16] << 8) | si[17]
                if rate and total: return round(total * 48000 / rate)
        import mutagen
        a = mutagen.File(str(path))
        if a is not None and a.info and a.info.length: return round(a.info.length * 48000)
    except Exception: pass
    return None

def _silent_frame(kbps):
    if kbps not in _silent_frames:
        fb = 3 * kbps
        try:
            out = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "1",
                                  "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "-"],
                                 capture_output=True, timeout=30).stdout
        except Exception: out = b""
        _silent_frames[kbps] = out[10 * fb:11 * fb] if len(out) >= 11 * fb else b"\x00" * fb
    return _silent_frames[kbps]

class TranscodeJob:
    def __init__(self, key, src, kbps):
        self.key, self.src, self.kbps = key, src, kbps
        self.dest = TRANSCODE_DIR / f"{key}.mp3"
        self.part = TRANSCODE_DIR / f"{key}.part"
        samples = _source_samples48(src)
        self.size = ((samples // 1152) + 2) * 3 * kbps if samples else None
        self.written, self.done, self.failed = 0, False, False
        self.cond = threading.Condition()
        TRANSCODE_DIR.mkdir(parents=True, exist_ok=True)
        self.proc = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-i", str(src), "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "48000",
                                      "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "pipe:1"],
                                     stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        threading.Thread(target=self._pump, daemon=True, name="transcode").start()

    def _advance(self, n):
        with self.cond:
            self.written += n
            self.cond.notify_all()

    def _pump(self):
        try:
            with open(self.part, "wb") as out:
                while True:
                    chunk = self.proc.stdout.read(65536)
                    if not chunk: break
                    if self.size is not None: chunk = chunk[:max(0, self.size - self.written)]   # never exceed the promised size
                    if chunk:
                        out.write(chunk); out.flush()
                        self._advance(len(chunk))
                self.proc.stdout.close()
                if self.proc.wait() != 0 and self.written == 0: raise RuntimeError("ffmpeg failed")
                if self.size is not None:
                    frame = _silent_frame(self.kbps)
                    while self.written < self.size:   # a few frames short: finish with silence
                        pad = frame[:self.size - self.written]
                        out.write(pad); out.flush()
                        self._advance(len(pad))
            os.replace(self.part, self.dest)
            self.done = True
        except Exception as ex:
            print(f"[WARN] Data saver encode failed for {self.src.name}: {ex}")
            self.failed = True
            try: self.proc.kill()
            except Exception: pass
            self.part.unlink(missing_ok=True)
        finally:
            with self.cond: self.cond.notify_all()
            with _tc_lock: _tc_jobs.pop(self.key, None)
            _prune_transcodes()

def _prune_transcodes():
    try:
        cap = int(cfg().get("transcode_cache_mb") or 2048) * 1024 * 1024
        files = sorted(TRANSCODE_DIR.glob("*.mp3"), key=lambda p: p.stat().st_mtime)
        total = sum(p.stat().st_size for p in files)
        while files and total > cap:
            old = files.pop(0)
            total -= old.stat().st_size
            old.unlink(missing_ok=True)
    except Exception as ex:
        print(f"[WARN] Pruning the data saver cache failed: {ex}")

def serve_transcoded(file_path, rel_path, kbps):
    st = file_path.stat()
    key = hashlib.md5(f"{rel_path}|{st.st_mtime}|{kbps}".encode()).hexdigest()
    dest = TRANSCODE_DIR / f"{key}.mp3"
    if dest.exists():
        try: os.utime(dest)   # keeps recently played songs in the cache
        except OSError: pass
        resp = send_file(str(dest), mimetype="audio/mpeg", conditional=True)
        resp.headers["Accept-Ranges"] = "bytes"
        return resp
    with _tc_lock:
        job = _tc_jobs.get(key)
        if job is None:
            if len(_tc_jobs) >= MAX_TRANSCODES: return None   # busy: send the original file instead
            try: job = _tc_jobs[key] = TranscodeJob(key, file_path, kbps)
            except Exception as ex:
                print(f"[WARN] Couldn't start ffmpeg: {ex}")
                return None
            if job.size: note_duration(rel_path, (job.size // (3 * kbps) - 2) * 1152 / 48000)
    size = job.size
    start, end = 0, (size - 1 if size else None)
    rng = request.headers.get("Range")
    m = re.match(r"bytes=(\d*)-(\d*)$", rng or "")
    if m and size:
        if m.group(1): start = int(m.group(1)); end = int(m.group(2)) if m.group(2) else size - 1
        elif m.group(2): start = max(0, size - int(m.group(2)))
        end = min(end, size - 1)
        if start > end: return Response(status=416, headers={"Content-Range": f"bytes */{size}"})

    def body():
        f = None
        try:
            pos = start
            while end is None or pos <= end:
                with job.cond:
                    waited = 0
                    while job.written <= pos and not job.done and not job.failed and waited < 120:
                        job.cond.wait(timeout=1); waited += 1
                    avail = job.written
                if avail <= pos: return   # encode finished short, failed or stalled
                if f is None:
                    f = open(job.part if job.part.exists() else dest, "rb")
                    f.seek(pos)
                want = avail - pos if end is None else min(avail, end + 1) - pos
                data = f.read(min(want, 65536))
                if not data:
                    time.sleep(0.05); continue
                pos += len(data)
                yield data
        finally:
            if f: f.close()

    headers = {"Accept-Ranges": "bytes", "Cache-Control": "no-store"}
    if size:
        headers["Content-Length"] = str(end - start + 1)
        if rng: headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return Response(body(), 206 if (rng and size) else 200, mimetype="audio/mpeg", headers=headers, direct_passthrough=True)

# --- NOW PLAYING & LISTENER MONITOR (WITH PREFETCH GUARD) ---
# Who is streaming right now, by client address (shown on the admin overview).
listeners = {}
listeners_lock = threading.Lock()

@app.route("/api/player/now_playing", methods=["POST"])
def api_player_now_playing():
    data = request.get_json(silent=True) or {}
    ip = client_ip()
    ua = str(request.headers.get("User-Agent", "Browser"))
    agent = "Mobile App" if any(m in ua for m in ["Mobile", "Android", "iPhone", "iPad"]) else "Web Browser"
    src = data.get("src") or ""
    rel = urllib.parse.unquote(src.split("path=")[-1].split("&")[0]) if "path=" in src else ""
    track = os.path.basename(data.get("title") or data.get("track") or rel or urllib.parse.unquote(src))
    status = data.get("status", "STREAMING")
    with listeners_lock:
        listeners[ip] = {"ip": ip, "ua": agent, "last_seen": time.time(), "path": track or "Active Audio Stream",
                         "status": status, "is_playing": status == "STREAMING"}
    user = get_current_user()
    if user and rel and status == "STREAMING": scrobble_now_playing(user, rel)
    if user and (rel or status != "STREAMING"): note_presence(user, rel, status == "STREAMING", data.get("pos"))
    return jsonify({"ok": True})

@app.before_request
def monitor_active_listeners():
    try:
        from flask import request
        p = request.path
        if any(p.startswith(x) for x in ["/api/stream", "/api/devices", "/api/lyrics", "/stream", "/music"]):
            raw_ip = request.headers.get("X-Forwarded-For") or request.remote_addr or "127.0.0.1"
            client_ip = str(raw_ip).split(",")[0].strip()
            ua = str(request.headers.get("User-Agent", "Browser"))
            agent = "Mobile App" if any(m in ua for m in ["Mobile", "Android", "iPhone", "iPad"]) else "Web Browser"
            now = time.time()

            with listeners_lock:
                prev = listeners.get(client_ip, {})
                # PREFETCH GUARD: If the player recently reported the song explicitly (<60s ago),
                # do NOT overwrite it with a browser preload request for the next track!
                if prev.get("is_playing") and (now - prev.get("last_seen", 0) < 60):
                    prev["last_seen"] = now
                    return

                track = request.args.get("path") or request.args.get("title") or ""
                if not track and request.is_json:
                    j = request.get_json(silent=True) or {}
                    track = j.get("title") or j.get("track") or ""
                if track: track = os.path.basename(urllib.parse.unquote(str(track)))

                listeners[client_ip] = {
                    "ip": client_ip,
                    "ua": agent,
                    "last_seen": now,
                    "path": track or prev.get("path", "Active Audio Stream"),
                    "status": "STREAMING",
                    "is_playing": False
                }
    except Exception: pass






# --- LYRICS ENDPOINTS ---
@app.route("/api/admin/scrape_lyrics", methods=["POST"])
def api_admin_scrape_lyrics():
    from flask import jsonify
    with lyrics_lock:
        if admin_lyrics_state["status"] == "scraping": return jsonify({"error": "Lyrics audit already active"}), 409
    music_dir = get_real_music_dir()
    t = threading.Thread(target=_run_lyrics_task, args=(music_dir,), daemon=True)
    t.start()
    return jsonify({"message": "Synced lyrics scraper started in background"})

@app.route("/api/admin/lyrics_status", methods=["GET"])
def api_admin_lyrics_status():
    from flask import jsonify
    return jsonify({
        "status": admin_lyrics_state["status"],
        "fetched": admin_lyrics_state["fetched"],
        "total": admin_lyrics_state["total"],
        "scanned": admin_lyrics_state["scanned"],
        "logs": list(admin_lyrics_state["logs"])
    })

# --- METADATA & ARTWORK FIXER ENDPOINTS ---
@app.route("/api/admin/scrape_art", methods=["POST"])
def api_admin_scrape_art():
    data = request.get_json(silent=True) or {}
    if storage_refuse(): return storage_refuse()
    with scrape_lock:
        if admin_scrape_state["status"] == "scraping": return jsonify({"error": "Metadata fixer already running"}), 409
        admin_scrape_state["status"] = "scraping"
    scope = {"paths": [str(x) for x in data.get("paths") or []][:500], "artists": [str(x) for x in data.get("artists") or []][:500]}
    threading.Thread(target=_run_scrape_task, args=(get_real_music_dir(), bool(data.get("force")), scope), daemon=True).start()
    return jsonify({"message": "Metadata fixer started"})

@app.route("/api/admin/scrape_status", methods=["GET"])
def api_admin_scrape_status():
    return jsonify({k: admin_scrape_state[k] for k in ("status", "scraped", "total", "scanned")} | {"logs": list(admin_scrape_state["logs"])})

# --- LIBRARY AUDIT ENDPOINTS ---
@app.route("/api/admin/audit/start", methods=["POST"])
def api_admin_audit_start():
    d = request.get_json(silent=True) or {}
    try: workers = max(1, min(4, int(d.get("workers") or 2)))
    except (TypeError, ValueError): workers = 2
    if storage_refuse(): return storage_refuse()
    opts = {"scope": str(d.get("scope") or "")[:200], "recheck": bool(d.get("recheck")), "auto_fix": bool(d.get("auto_fix")), "workers": workers,
            "paths": [str(x) for x in d.get("paths") or []][:500], "artists": [str(x) for x in d.get("artists") or []][:500], "since": time.time()}
    with audit_lock:
        if audit_state["status"] == "running": return jsonify({"error": "An audit is already running"}), 409
        audit_state.update(status="running", options=opts, stop_reason="")
        audit_state["logs"].clear()
    _save_json_file(AUDIT_RUN_FILE, opts)
    threading.Thread(target=_run_audit_job, args=(opts,), daemon=True).start()
    return jsonify({"message": "Audit started", "options": opts})

@app.route("/api/admin/audit/stop", methods=["POST"])
def api_admin_audit_stop():
    audit_state["stop_reason"] = "admin"
    audit_stop.set()
    with audit_lock: fix_queue.clear()
    AUDIT_RUN_FILE.unlink(missing_ok=True)
    audit_log(f"[STOPPED] {admin_name() or 'An admin'} stopped the audit; the songs in progress finish first.")
    return jsonify({"message": "Stopping"})

@app.route("/api/admin/audit/status", methods=["GET"])
def api_admin_audit_status():
    with audit_lock:
        totals = collections.Counter(e.get("status", "error") for e in audit_db.values())
        return jsonify({k: audit_state[k] for k in ("status", "scanned", "total", "cached", "counts", "current", "started_at", "options", "fixing", "fix_queue", "stop_reason")}
                       | {"logs": list(audit_state["logs"]), "library_totals": dict(totals), "library_size": len(library_cache_data)})

@app.route("/api/admin/audit/results", methods=["GET"])
def api_admin_audit_results():
    wanted = {s for s in (request.args.get("status") or "mismatch,wrong_version,tags_wrong,uncertain").split(",") if s}
    q = (request.args.get("q") or "").lower()
    with audit_lock:
        rows = [dict(e, rel_path=rel) for rel, e in audit_db.items() if e.get("status") in wanted and (not q or q in rel.lower())]
    order = {"mismatch": 0, "tags_wrong": 1, "wrong_version": 2, "uncertain": 3, "fixed": 4}
    rows.sort(key=lambda r: (order.get(r.get("status"), 9), r["rel_path"].lower()))
    return jsonify({"total": len(rows), "items": rows[:1000]})

@app.route("/api/admin/audit/fix", methods=["POST"])
def api_admin_audit_fix():
    d = request.get_json(silent=True) or {}
    if storage_refuse(): return storage_refuse()
    with audit_lock:
        if d.get("all"):
            rels = [rel for rel, e in audit_db.items() if _auto_fixable(e)]
        else:
            rels = [r for r in d.get("rel_paths") or [] if (audit_db.get(r) or {}).get("status") in AUDIT_FIXABLE]
        if audit_state["status"] != "running": audit_stop.clear()
    if not rels: return jsonify({"error": "Nothing to repair"}), 400
    enqueue_fix(rels)
    audit_log(f"[FIX] Queued {len(rels)} track(s) for repair.")
    return jsonify({"message": f"Queued {len(rels)} track(s)", "queued": len(rels)})

@app.route("/api/admin/audit/ignore", methods=["POST"])
def api_admin_audit_ignore():
    rel = (request.get_json(silent=True) or {}).get("rel_path") or ""
    with audit_lock:
        e = audit_db.get(rel)
        if not e: return jsonify({"error": "Unknown track"}), 404
        audit_put(rel, dict(e, status="ignored", reason=f"Marked correct by an admin (was: {e.get('status')})"), flush=True)
    return jsonify({"message": "Ignored"})

@app.route("/api/admin/audit/quarantine", methods=["GET"])
def api_admin_audit_quarantine():
    """What was deleted or replaced (newest first), and the copies still kept from before 2.11."""
    with quarantine_lock: log = _load_json_file(REMOVED_LOG, [])
    n, size = old_quarantine()
    return jsonify({"items": log[:300], "total": len(log), "old": {"files": n, "bytes": size}})

@app.route("/api/admin/audit/restore", methods=["POST"])
def api_admin_audit_restore():
    return jsonify({"error": "Axdio doesn't keep deleted files any more, so there's nothing to restore."}), 410

@app.route("/api/admin/audit/purge", methods=["POST"])
def api_admin_audit_purge():
    n, size = delete_old_quarantine()
    activity("library", f"Deleted the {n} files kept in quarantine ({size / 1e9:.1f} GB) for good", admin_name())
    return jsonify({"message": "Deleted", "removed": n, "bytes": size})

# --- FILE BROWSER & USER CONTROLLER ---
@app.route("/api/admin/files/list", methods=["GET"])
def api_admin_files_list():
    from flask import request, jsonify
    music_dir = Path(get_real_music_dir()).resolve()
    raw_sub = request.args.get("path", "").strip()
    norm_sub = raw_sub.replace(chr(92), "/").strip("/")
    target_dir = (music_dir / norm_sub).resolve()
    if not target_dir.is_relative_to(music_dir) or not target_dir.is_dir(): return jsonify({"error": "Invalid path"}), 404
    items = []
    for entry in os.scandir(str(target_dir)):
        try:
            st = entry.stat()
            is_d = entry.is_dir()
            items.append({"name": entry.name, "rel_path": str(Path(entry.path).relative_to(music_dir)), "is_dir": is_d, "size_bytes": st.st_size if not is_d else 0})
        except Exception: pass
    items.sort(key=lambda x: (not x["is_dir"], x["name"].lower()))
    return jsonify({"current_path": norm_sub, "items": items})

# The library follows what's done here at once (no rescan): deleted songs leave it, so they can be added back
# straight away, and renamed ones keep their likes, playlist places and history.
def _library_rels_under(rel):
    """Library entries at `rel`, or inside the folder `rel`."""
    rel = rel.strip("/")
    with library_cache_lock:
        return [r for r in library_cache_data if r == rel or r.startswith(rel + "/")]


def forget_library_paths(rels, rebuild=True):
    """Take files that are gone out of the library index and the audit."""
    gone = []
    with library_cache_lock:
        for r in rels:
            if library_cache_data.pop(r, None) is not None: gone.append(r)
            try: (COVERS_CACHE_DIR / f"{hashlib.md5(r.encode()).hexdigest()}.jpg").unlink(missing_ok=True)
            except OSError: pass
    with audit_lock:
        for r in rels: audit_db.pop(r, None)
    if gone:
        audit_flush()
        if rebuild: save_and_rebuild_cache()
        plugin_emit("library", added=[], updated=[], removed=gone)
    return gone


def remap_song_paths(moved):
    """Point likes, history, offline downloads, playlists and collaborative playlists at songs' new paths."""
    if not moved: return 0
    changed = 0
    with users_lock:
        for name, u in users_data.items():
            touched = False
            for key in ("liked_songs", "offline_tracks"):
                vals = u.get(key) or []
                new = list(dict.fromkeys(moved.get(r, r) for r in vals))
                if new != vals: u[key] = new; touched = True
            hist = u.get("history") or []
            if any(h.get("rel_path") in moved for h in hist):
                merged = {}
                for h in hist:
                    r = moved.get(h.get("rel_path"), h.get("rel_path"))
                    if r in merged:          # two copies of one song: one history entry
                        m = merged[r]
                        m["count"] = (m.get("count") or 1) + (h.get("count") or 1)
                        m["last_played"] = max(m.get("last_played") or "", h.get("last_played") or "")
                    else: merged[r] = dict(h, rel_path=r)
                u["history"] = list(merged.values())
                touched = True
            for pl, rels in (u.get("playlists") or {}).items():
                if isinstance(rels, list) and any(r in moved for r in rels):
                    u["playlists"][pl] = [moved.get(r, r) for r in rels]; touched = True
            if touched:
                save_users(name)
                changed += 1
    try:
        with _db_lock:
            for o, n in moved.items(): db().execute("UPDATE plays SET rel = ? WHERE rel = ?", (n, o))
    except Exception as ex:
        print(f"[WARN] Couldn't move listening log entries: {ex}")
    try:
        for pl in _pl_rows():
            if any(t.get("r") in moved for t in pl.get("tracks") or []):
                for t in pl["tracks"]: t["r"] = moved.get(t.get("r"), t.get("r"))
                pl_save(pl)
    except NameError:
        pass
    return changed


def move_library_paths(old, new):
    """After a rename: entries move with their files (tags don't change), and everything pointing at them follows."""
    moved = {r: new + r[len(old):] for r in _library_rels_under(old)}
    with library_cache_lock:
        for o, n in moved.items():
            e = library_cache_data.pop(o, None)
            if e is not None: library_cache_data[n] = e
            try:
                src = COVERS_CACHE_DIR / f"{hashlib.md5(o.encode()).hexdigest()}.jpg"
                if src.exists(): src.rename(COVERS_CACHE_DIR / f"{hashlib.md5(n.encode()).hexdigest()}.jpg")
            except OSError: pass
    with audit_lock:
        for o, n in moved.items():
            if o in audit_db: audit_db[n] = audit_db.pop(o)
    audit_flush()
    remap_song_paths(moved)
    if old in moved: refresh_library_entry(new)          # a renamed file: an untagged song's title comes from its name
    else: save_and_rebuild_cache()
    _remap_fix_history(moved)
    return moved

def _remap_fix_history(moved):
    """The tag fixer's history (and what its page shows) follows songs that move, so Undo still finds them."""
    if not moved: return
    with _history_lock:
        hist = _load_json_file(TAGFIX_HISTORY, [])
        if any(h.get("rel") in moved for h in hist):
            for h in hist:
                if h.get("rel") in moved: h["rel"] = moved[h["rel"]]
            _save_json_file(TAGFIX_HISTORY, hist)
    with tagfix_lock:
        for r in tagfix_state["results"]:
            if r.get("rel") in moved: r["rel"] = moved[r["rel"]]


# --- FILING SONGS WHERE THEIR TAGS SAY ---
# Downloads file songs as Artist/Album/Song. When a fixer (the library audit's Fix tags, or Titles & tags) changes whose
# song it is, a song that was filed under its old tags moves to where its new tags say: the folder of its album artist
# (or its first artist, without one) and its album. Folders are made when there are none yet, and one that's already there
# is used however it's spelled. A song in a folder that wasn't named after its old tags (one an admin arranged) stays.
# Albums stay together. A song still on its folder's album goes when it joins that album where it already lives
# elsewhere, or when none of the album is left behind, or when most of it goes (counting songs fixed earlier): then the
# rest of it (same album name, filed under the same artist) follows and takes the album artist the others were given.
# Otherwise the songs stay with their album, and the log says so. A song now on another album goes alone. Lyrics files go
# along, and so do a cover image and the like once no songs are left; emptied folders go. Likes, playlists, history, the
# audit and the tag fixer's Undo follow every move, and config/refiled.json notes each one.
REFILED_LOG = CONFIG_DIR / "refiled.json"
REFILE_REPAIR_MARK = CONFIG_DIR / "refile_repair_v1"
refile_lock = threading.Lock()
refile_pending = {}                                       # the audit's re-tagged songs, filed once its repairs are done

def _fold(s):
    """A name the way folders and tags are compared: case, spaces and punctuation don't count."""
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", str(s or "")).casefold())

def _tag_home(tags):
    """(artist, album) a song's tags file it under: its album artist (or its first artist) and its album."""
    artist = str(tags.get("albumartist") or "").strip() or next((str(a).strip() for a in tags.get("artists") or [] if str(a).strip()), "")
    return artist, str(tags.get("album") or "").strip()

def _filed_by(rel, tags):
    """Is the song in the folder these tags name: Artist/Album/song, or Artist/song?"""
    parts = rel.split("/")
    names = {_fold(tags.get("albumartist"))} | {_fold(a) for a in tags.get("artists") or []}
    names.discard("")
    if len(parts) == 3: return _fold(parts[0]) in names and bool(_fold(parts[1])) and _fold(parts[1]) == _fold(tags.get("album"))
    return len(parts) == 2 and _fold(parts[0]) in names

def _refile_plan(rel, old, now):
    """Where a song should go once its tags changed from `old` to `now`: (artist, album or None), or None to stay."""
    if not old or not now or not _filed_by(rel, old): return None
    artist, album = _tag_home(now)
    parts = rel.split("/")
    if not artist: return None
    if len(parts) == 3:
        album = album or parts[1]
        return None if _fold(artist) == _fold(parts[0]) and _fold(album) == _fold(parts[1]) else (artist, album)
    return None if _fold(artist) == _fold(parts[0]) else (artist, None)

def refile_songs(changed, note=print, who=None):
    """Songs whose tags a fixer changed, {rel: tags before}: each goes where its tags say now (see above). Returns the
    moves, [{"from", "to", "why", "set"}]; an album-mate's "set" is the tags it took from the others."""
    music = Path(get_real_music_dir())
    with refile_lock:
        plans = {}
        for rel, old in changed.items():
            p = music / rel
            if p.is_file() and (plan := _refile_plan(rel, old, read_track_tags(p) or {})): plans[rel] = plan
        if not plans: return []
        log = _load_json_file(REFILED_LOG, [])
        found = {}
        def folder_for(parent, name, spelled=None):
            """The folder in `parent` for `name`: one already there however it's spelled, or a new one (spelled like the
            folder the song was in, when that's the same name)."""
            key = (str(parent), _fold(name))
            if key not in found:
                found[key] = parent / (spelled if spelled and _fold(spelled) == key[1] else clean_filename(str(name).replace("/", "\u29f8")))
                try: found[key] = next((d for d in parent.iterdir() if d.is_dir() and _fold(d.name) == key[1]), found[key])
                except OSError: pass
            return found[key]
        def place(rel, artist, album):
            a = folder_for(music, artist)
            return folder_for(a, album, rel.split("/")[1] if rel.count("/") == 2 else None) if album else a
        # An album stays together: songs of the folder's album go when they join the album where it already is, when
        # most of it goes, or when none of it stays behind. Otherwise they stay with it (and say so).
        folders = collections.defaultdict(list)
        for rel in plans: folders[str(Path(rel).parent)].append(rel)
        mates = {}
        for folder, movers in folders.items():
            parts = folder.split("/")
            if len(parts) != 2: continue
            try: files = sorted(f for f in (music / folder).iterdir() if f.is_file() and f.suffix.lower() in AUDIO_TYPES)
            except OSError: files = []
            others = {f"{folder}/{f.name}": None for f in files if f"{folder}/{f.name}" not in plans}
            for home in dict.fromkeys((_fold(plans[r][0]), _fold(plans[r][1])) for r in movers):
                group = [r for r in movers if (_fold(plans[r][0]), _fold(plans[r][1])) == home]
                artist, album = plans[group[0]]
                if home[1] != _fold(parts[1]): continue                       # now on another album than the folder's: it goes alone
                for r in others:
                    if others[r] is None: others[r] = read_track_tags(music / r) or {}
                same = {r: t for r, t in others.items() if _fold(t.get("album")) == home[1]}
                before = [r for r, t in same.items() if tuple(_fold(x) for x in _tag_home(t)) == home]      # fixed earlier, still here
                rest = {r: t for r, t in same.items() if r not in before and _filed_by(r, t)}
                earlier = sum(1 for i in log if str(Path(i.get("from") or "").parent) == folder and (music / (i.get("to") or "")).is_file()
                              and [_fold(x) for x in Path(i["to"]).parent.parts] == list(home))
                dest = place(group[0], artist, album)
                try: there = dest.is_dir() and any(f.suffix.lower() in AUDIO_TYPES for f in dest.iterdir())
                except OSError: there = False
                if not rest or len(group) + len(before) + earlier > len(rest):
                    for r in before: plans[r] = (artist, album)
                    for r, t in rest.items(): mates[r] = ((artist, album), t)
                elif not there:
                    for r in group: plans.pop(r)
                    note(f"[KEPT] {len(group)} song{'s' if len(group) != 1 else ''} of {album} stay in {folder}: most of the album is still "
                         f"filed there, and it isn't under {artist} yet")
        done = []
        for rel, home, t in [(r, h, None) for r, h in sorted(plans.items())] + [(r, h, t) for r, (h, t) in sorted(mates.items())]:
            dest = place(rel, *home)
            if (dest / Path(rel).name).exists():
                note(f"[SKIP] {rel} stays: {dest.relative_to(music) / Path(rel).name} is already there (the duplicate finder can merge the two)")
                continue
            took = {}
            if t is not None and _fold(t.get("albumartist")) != _fold(home[0]):
                took = {"albumartist": [t.get("albumartist") or "", home[0]]}
                write_track_tags(music / rel, {"albumartist": home[0]})
            try:
                dest.mkdir(parents=True, exist_ok=True)
                src, to = music / rel, dest / Path(rel).name
                shutil.move(str(src), str(to))
                if src.with_suffix(".lrc").is_file() and not to.with_suffix(".lrc").exists(): shutil.move(str(src.with_suffix(".lrc")), str(to.with_suffix(".lrc")))
            except OSError as ex:
                note(f"[ERR] Couldn't move {rel}: {ex}")
                continue
            new = str(to.relative_to(music))
            move_library_paths(rel, new)
            done.append({"from": rel, "to": new, "at": time.time(), "why": "album" if t is not None else "tags", "set": took})
            note(f"[MOVED] {rel} → {new}" + (f" (with its album; album artist {home[0]})" if t is not None else ""))
        # Folders the songs left: with no songs left, the rest (a cover image) goes along; empty ones go.
        for folder in folders:
            d, went = music / folder, {str(Path(m["to"]).parent) for m in done if str(Path(m["from"]).parent) == folder}
            try: left = [f for f in d.iterdir()] if d.is_dir() else []
            except OSError: left = []
            if left and len(went) == 1 and not any(f.is_dir() or f.suffix.lower() in AUDIO_TYPES for f in left):
                for f in left:
                    to = music / next(iter(went)) / f.name
                    try:
                        if to.exists(): f.unlink()
                        else: shutil.move(str(f), str(to))
                    except OSError: pass
            _remove_empty_dirs([f"{folder}/-"])
        if done:
            _save_json_file(REFILED_LOG, (done + log)[:5000])
            save_and_rebuild_cache()
            activity("library", f"Moved {len(done)} song{'s' if len(done) != 1 else ''} into the folders their fixed tags name", who)
        return done

def _refile_audit_fixes():
    """File the songs the audit re-tagged, once its repairs are done."""
    with audit_lock:
        changed = dict(refile_pending)
        refile_pending.clear()
    if changed:
        try: refile_songs(changed, note=audit_log)
        except Exception as ex: audit_log(f"[ERR] Moving re-tagged songs into their folders failed: {ex}")

def repair_refiling():
    """Songs fixed before Axdio filed them by their new tags stayed in their old folders. Once, after a scan: those the
    audit re-tagged, or the tag fixer gave another artist or album, go where their tags say now."""
    music = Path(get_real_music_dir())
    changed = {}
    with audit_lock:
        for rel, e in audit_db.items():
            fix = e.get("fix") or {}
            if e.get("status") == "fixed" and fix.get("kind") == "retagged" and fix.get("before"): changed[rel] = dict(fix["before"])
    with library_cache_lock: cache = {r: dict(e) for r, e in library_cache_data.items()}
    for h in sorted(_load_json_file(TAGFIX_HISTORY, []), key=lambda h: h.get("at") or 0):
        rel, before = h.get("rel") or "", h.get("before") or {}
        if rel in changed or rel not in cache or not {"artists", "albumartist", "album"} & set(before): continue
        e = cache[rel]
        now = {"artists": [e.get("artist") or ""], "albumartist": e.get("album_artist") or "", "album": e.get("album") or ""}
        changed[rel] = dict(now, **{k: v for k, v in before.items() if k in ("artists", "albumartist", "album")})
    # Skip, without reading them, the songs the library already shows in the folder their tags name.
    todo = {}
    for rel, old in changed.items():
        e = cache.get(rel)
        if not e: continue
        now = {"artists": [e.get("artist") or ""], "albumartist": e.get("album_artist") or "", "album": e.get("album") or ""}
        if _refile_plan(rel, old, now): todo[rel] = old
    moved = refile_songs(todo, note=lambda m: print(f"[INFO] Filing fixed songs: {m}")) if todo else []
    if moved: print(f"[INFO] Moved {len(moved)} fixed song(s) into the folders their tags name")
    REFILE_REPAIR_MARK.touch()
    return moved


def _files_target(p):
    music_dir = Path(get_real_music_dir()).resolve()
    rel = str(p or "").strip().replace(chr(92), "/").strip("/")
    target = (music_dir / rel).resolve()
    if not target.is_relative_to(music_dir) or target == music_dir: return music_dir, None, None
    return music_dir, target, str(target.relative_to(music_dir))


@app.route("/api/admin/files/delete", methods=["POST"])
def api_admin_files_delete():
    d = request.get_json(silent=True) or {}
    music_dir, target, rel = _files_target(d.get("path"))
    if target is None: return jsonify({"error": "Forbidden"}), 403
    if not target.exists(): return jsonify({"error": "It isn't there any more."}), 404
    if target.is_dir(): shutil.rmtree(str(target))
    else: target.unlink()
    gone = forget_library_paths(_library_rels_under(rel))
    activity("files", f"Deleted {rel}" + (f" ({len(gone)} song{'s' if len(gone) != 1 else ''} left the library)" if gone else ""), admin_name(), "warn")
    return jsonify({"message": "Deleted", "path": rel, "removed_songs": len(gone)})


@app.route("/api/admin/files/rename", methods=["POST"])
def api_admin_files_rename():
    d = request.get_json(silent=True) or {}
    music_dir, target, rel = _files_target(d.get("path"))
    if target is None: return jsonify({"error": "Forbidden"}), 403
    if not target.exists(): return jsonify({"error": "It isn't there any more."}), 404
    n = clean_filename(str(d.get("new_name") or "").strip(), "")
    if not n: return jsonify({"error": "Enter a name."}), 400
    if target.is_file() and target.suffix.lower() in AUDIO_TYPES and Path(n).suffix.lower() not in AUDIO_TYPES:
        n += target.suffix                                     # keep it a song: 'Song' -> 'Song.flac'
    dest = target.parent / n
    if dest.exists() and dest.resolve() != target: return jsonify({"error": f"There's already something called '{n}' here."}), 409
    target.rename(dest)
    new_rel = str(dest.relative_to(music_dir))
    moved = move_library_paths(rel, new_rel)
    activity("files", f"Renamed {rel} to {n}", admin_name())
    return jsonify({"message": "Renamed", "new_name": n, "moved_songs": len(moved)})

@app.route("/api/admin/clean_temp", methods=["POST"])
def api_admin_clean_temp():
    from flask import jsonify
    music_dir = get_real_music_dir()
    cleaned = 0
    try:
        for root, _, files in os.walk(music_dir):
            for f in files:
                if f.endswith((".part", ".ytdl", ".temp", ".tmp")):
                    try: os.remove(os.path.join(root, f)); cleaned += 1
                    except Exception: pass
        return jsonify({"message": "Cleaned temp files", "removed_files": cleaned})
    except Exception as e: return jsonify({"error": str(e)}), 500

# ============================================================
# ADMIN v2: SELF-HOSTING CONTROLS
# ============================================================
# Everything the admin panel (web/admin.html + web/admin/) needs to run a shared server:
# one settings store with a schema the panel renders, real user management, invites,
# registration modes, a private-server switch, maintenance mode, feature toggles,
# notifications, an activity log, captured server logs, backups and system info.
#
# Some older code above is superseded here instead of being edited in place:
#   - get_current_user, get_public_settings and send_discord_notification are redefined
#     (routes look these names up when they run, so the new versions apply everywhere);
#   - the endpoints auth_register, auth_login, admin_login_page, admin_dashboard,
#     serve_admin_page, api_branding and the old api_admin_users_* / api_admin_backup_*
#     handlers get new view functions at the end of this section.
from datetime import timedelta
import importlib.metadata, platform, sys, hmac

AXDIO_CREDIT = {"text": "Created by xo.st", "url": "https://xo.st"}

# --- Settings schema (the admin panel builds its forms from this) ---
NOTIFY_EVENTS = {
    "server_started": "Server started",
    "user_registered": "Someone created an account",
    "download_complete": "A download finished",
    "login_lockout": "Too many failed logins from one address",
}
ADMIN_SCHEMA = [
    {"id": "general", "title": "General", "fields": [
        {"key": "site_title", "type": "text", "label": "Server name", "default": "Axdio", "max": 40,
         "help": "Shown in the app, the browser tab and on installed home-screen apps."},
        {"key": "site_tagline", "type": "text", "label": "Tagline", "default": "Lossless Self-Hosted Music Streaming", "max": 80},
        {"key": "public_url", "type": "url", "label": "Public URL", "default": "",
         "placeholder": "https://music.example.com",
         "help": "Used for share and invite links. Leave empty to use whatever address people open the server on."},
        {"key": "meta_description", "type": "textarea", "label": "Description for link previews", "default": "Self-hosted personal music library streaming platform.", "max": 300},
        {"key": "allow_indexing", "type": "bool", "label": "Let search engines index this server", "default": False,
         "help": "Off keeps the server out of Google and friends (noindex + robots.txt)."},
    ]},
    {"id": "appearance", "title": "Appearance", "fields": [
        {"key": "accent_color", "type": "color", "label": "Accent colour", "default": "#22c55e",
         "help": "Default accent for everyone. Listeners can still pick their own in Settings."},
        {"key": "announcement_text", "type": "textarea", "label": "Announcement banner", "default": "", "max": 400,
         "placeholder": "e.g. The server will be down for maintenance on Sunday at 10:00.",
         "help": "Shown at the top of the app until each listener dismisses it. Leave empty for none."},
        {"key": "announcement_level", "type": "select", "label": "Banner style", "default": "info",
         "options": [["info", "Info"], ["success", "Good news"], ["warning", "Warning"]]},
        {"key": "custom_css", "type": "code", "label": "Custom CSS", "default": "", "max": 100000, "lang": "css",
         "help": "Added to the desktop and mobile apps after their own styles."},
        {"key": "custom_head", "type": "code", "label": "Custom <head> HTML", "default": "", "max": 20000, "lang": "html",
         "help": "Inserted into every app page, e.g. a self-hosted analytics snippet (Plausible, Umami). Not added to the admin panel."},
    ]},
    {"id": "features", "title": "Features", "fields": [
        {"key": "feature_lyrics", "type": "bool", "label": "Lyrics", "default": True, "help": "Synced lyrics: the songs' own .lrc files first, then LRCLIB."},
        {"key": "feature_offline", "type": "bool", "label": "Downloads to devices", "default": True, "help": "Listeners can save songs for offline listening."},
        {"key": "feature_connect", "type": "bool", "label": "Connect", "default": True, "help": "See other devices and move playback between them."},
        {"key": "feature_sharing", "type": "bool", "label": "Sharing", "default": True,
         "help": "Listeners can copy links to songs, albums and artists. A link shows the title, artist and artwork in chat apps like Discord, and opens a page where anyone can listen (on a private server, after signing in)."},
        {"key": "share_external", "type": "bool", "label": "Share External music", "default": True,
         "help": "Listeners can share links to External songs, albums and artists (from library sources such as the Downloader's) too. They play for whoever opens the link, also for people who can't use External music in the player themselves."},
        {"key": "share_previews", "type": "bool", "label": "Link previews on a private server", "default": True,
         "help": "On a private server, shared links still show the title, artist and artwork to anyone who has the link. Turn off to keep everything about a shared link behind sign-in."},
        {"key": "feature_avatars", "type": "bool", "label": "Profile photos", "default": True, "help": "Listeners can upload a profile photo. You can remove anyone's photo under Accounts & access."},
        {"key": "quick_signin", "type": "bool", "label": "Sign in with another device", "default": True,
         "help": "A device that isn't signed in can show a code and a QR code; someone signed in on their phone or computer approves it, and it signs in without typing a password. Codes work once and for 5 minutes. It doesn't open the admin panel."},
        {"key": "feature_social", "type": "bool", "label": "Friends", "default": True,
         "help": "Listeners can add friends, see what their friends are playing (unless they turn that off) and visit their profiles. Messages and collaborative playlists need this."},
        {"key": "feature_chat", "type": "bool", "label": "Private messages", "default": True,
         "help": "End-to-end encrypted chats between friends, one to one or in groups. Keys stay on listeners' devices, so messages can't be read on the server, in backups or by admins."},
        {"key": "chat_group_max", "type": "number", "label": "Largest group chat", "default": 32, "min": 3, "max": 64},
        {"key": "chat_retention_days", "type": "number", "label": "Delete messages after (days)", "default": 0, "min": 0, "max": 3650,
         "help": "0 keeps messages until people delete them. Older messages are removed from the server once an hour."},
        {"key": "chat_media_images", "type": "bool", "label": "Photos in messages", "default": True,
         "help": "Encrypted on the sender's device before they're uploaded, like the messages themselves. Location and camera details are removed from photos before sending."},
        {"key": "chat_media_videos", "type": "bool", "label": "Videos in messages", "default": True},
        {"key": "chat_media_voice", "type": "bool", "label": "Voice messages", "default": True},
        {"key": "chat_media_max_mb", "type": "number", "label": "Largest photo, video or voice message (MB)", "default": 100, "min": 1, "max": 4096},
        {"key": "chat_media_quota_mb", "type": "number", "label": "Space for each listener's attachments (MB)", "default": 2048, "min": 0, "max": 1000000,
         "help": "How much each listener can have stored in chats at once. Unsending, disappearing messages and deleting old messages free it up. 0 means no limit."},
        {"key": "feature_collab", "type": "bool", "label": "Collaborative playlists", "default": True, "help": "Playlist owners can invite friends to add, remove and reorder songs."},
        {"key": "feature_smartpl", "type": "bool", "label": "Smart playlists", "default": True,
         "help": "Listeners can make playlists that fill themselves from rules (genre, year, similar artists, when songs were added, how often and how lately they played them, likes, length) and keep up as the library and their listening change. Each listener's are their own; Subsonic apps see them as playlists."},
        {"key": "smart_similar_online", "type": "bool", "label": "Similar artists from ListenBrainz in smart playlists", "default": True,
         "help": "A smart playlist rule like \"similar to Deftones\" asks ListenBrainz (and Last.fm, when there's a Last.fm API key below) which artists people who listen to Deftones also play, and MusicBrainz to find the artist. Only the artist names typed in such rules are sent, nothing about who asked. Answers are kept for a week. Turned off, the rule uses only what this server knows: featured artists, compilations and what its listeners play together."},
        {"key": "smart_artist_genres_online", "type": "bool", "label": "Genres from MusicBrainz for songs without one", "default": True,
         "help": "When a smart playlist has a genre rule, songs without a genre tag count as their artist's genres: first what the artist's other songs here are tagged with, else the genres MusicBrainz lists for the artist (looked up in the background, one artist a second, and kept for a month). Only the names of those artists are sent. Turned off, only this server's own tags are used."},
        {"key": "feature_party", "type": "bool", "label": "Listening parties", "default": True,
         "help": "Listeners start a party and everyone who joins (with the code or link, or as a friend) hears the same song at the same moment, with a shared queue, reactions and chat."},
        {"key": "party_external", "type": "bool", "label": "External music in listening parties", "default": True,
         "help": "Listeners who may use External music (from library sources such as the Downloader's) can play it in a party too. Everyone in the party hears it, also people who can't use External music in the player themselves."},
        {"key": "feature_daily", "type": "bool", "label": "Axdio Daily", "default": True,
         "help": "A daily game: everyone on the server gets the same song and names it from a 1-second clip, then longer ones. Streaks, a shareable result and friends' scores. Songs come from what's popular on this server."},
        {"key": "feature_discover", "type": "bool", "label": "Discover", "default": True,
         "help": "A feed of songs each listener has never played, one swipe at a time, each starting at its catchiest part. Mixes in what friends have on repeat (only friends who share their listening)."},
        {"key": "feature_notes", "type": "bool", "label": "Music notes", "default": True,
         "help": "Friends can leave a short note with a song for each other, shown above their chats for 24 hours. Replies go to their private messages."},
        {"key": "feature_chart", "type": "bool", "label": "Friends Chart", "default": True,
         "help": "A weekly top 20 of the songs a listener and their friends play most, with how each moved since last week. Only friends who share their listening count."},
        {"key": "feature_capsule", "type": "bool", "label": "Time capsule", "default": True,
         "help": "Shows listeners what they played on this day in earlier years (or a month ago), and favourites they haven't played in a while."},
        {"key": "feature_achievements", "type": "bool", "label": "Levels and achievements", "default": True,
         "help": "Listeners earn XP and levels from listening, keep a daily streak going and unlock badges (Night Owl, Explorer, Album Purist…). Friends see each other's level, streak and best badges when they share their listening."},
        {"key": "feature_rewind", "type": "bool", "label": "Rewind", "default": True,
         "help": "Each listener gets their month and year in music: minutes, top artists and songs, listening habits and a card to share. Only they can see their numbers."},
        {"key": "feature_stats", "type": "bool", "label": "Listening stats", "default": True,
         "help": "Each listener gets a stats page: minutes, top artists, albums, songs, genres and decades, when they listen and how much is new to them, for all time, a year or the last 30 days. Only they can see their numbers."},
        {"key": "feature_smart", "type": "bool", "label": "Smart transitions", "default": True,
         "help": "Trims silence between songs, times crossfades to where each song really ends and can even out volume. Each song is measured once with ffmpeg the first time it's played or queued (a few seconds of CPU at low priority)."},
        {"key": "feature_waveform", "type": "bool", "label": "Waveform seek bar", "default": True,
         "help": "The seek bar in the player shows the shape of the song (its loud and quiet parts). Each song's outline is made once with ffmpeg in the background the first time it plays (a second or two of CPU at low priority) and kept, about 1 KB per song."},
        {"key": "feature_radio", "type": "bool", "label": "Internet radio", "default": True,
         "help": "Listeners can play internet radio stations in the player, with the song that's on when the station sends it. Admins add stations for everyone under Radio in the player. Streams go through this server, so http stations play on an HTTPS server and listeners' addresses stay private (each listener uses the station's bandwidth on your server's connection)."},
        {"key": "radio_user_stations", "type": "bool", "label": "Listeners can add their own stations", "default": True,
         "help": "Each listener's own stations are only theirs. They can only point at stations on the internet, not at addresses on your own network; stations admins add can."},
        {"key": "feature_books", "type": "bool", "label": "Audiobooks", "default": True,
         "help": "Songs in the folders or with the genres below (and every .m4b file) are books: they play in order, start where each listener stopped (on any of their devices), can play faster or slower, show their chapters and never crossfade. They're on an Audiobooks page in the player."},
        {"key": "book_folders", "type": "text", "label": "Audiobook folders", "default": "Audiobooks, Audiobook, Audio books", "max": 400,
         "help": "Folder names, separated by commas. Everything in a folder with one of these names (at any depth in the music folder) is a book."},
        {"key": "book_genres", "type": "text", "label": "Audiobook genres", "default": "Audiobook, Audiobooks, Audio book", "max": 400,
         "help": "Genres, separated by commas. Add Podcast, Spoken Word or Lecture here to treat those long recordings like books too."},
        {"key": "feature_folders", "type": "bool", "label": "Browse by folder", "default": True,
         "help": "Listeners can browse the music folder the way it's arranged on disk (Search → Folders), next to browsing by genre and decade. Turn it off if the folders are untidy or say more than the tags do."},
        {"key": "feature_tag_editor", "type": "bool", "label": "Edit tags in the player", "default": True,
         "help": "Admins can change a song's or an album's title, artists, album, year, genre, numbers and cover from the player (Edit details in a song's or album's menu). Changes are written into the music files; each can be undone."},
        {"key": "feature_lyrics_editor", "type": "bool", "label": "Sync lyrics in the player", "default": True,
         "help": "Admins can add a song's lyrics and time them line by line while it plays (Sync lyrics in a song's menu or in the lyrics view). They are saved as a .lrc file next to the song, or in Axdio's settings folder if the music folder is read-only."},
        {"key": "feature_subsonic", "type": "bool", "label": "Subsonic apps", "default": True,
         "help": "Lets listeners use Subsonic-compatible apps (Symfonium, Feishin, DSub, Substreamer…) with an app password from their Settings. The API lives at /rest."},
        {"key": "feature_scrobbling", "type": "bool", "label": "Scrobbling", "default": True,
         "help": "Listeners can send what they play to ListenBrainz or Last.fm (Last.fm also needs an API key below)."},
        {"key": "feature_transcoding", "type": "bool", "label": "Data saver streaming", "default": True,
         "help": "Listeners can choose smaller MP3 streams (320, 192 or 128 kbps) instead of lossless files. Encoding uses the server's CPU; finished songs are cached."},
        {"key": "transcode_cache_mb", "type": "number", "label": "Space for data saver copies (MB)", "default": 2048, "min": 100, "max": 200000},
        {"key": "default_crossfade", "type": "number", "label": "Default crossfade (seconds)", "default": 0, "min": 0, "max": 12,
         "help": "Starting playback settings for new listeners and devices."},
        {"key": "default_gapless", "type": "bool", "label": "Gapless playback by default", "default": True},
        {"key": "default_normalize", "type": "bool", "label": "Volume normalization by default", "default": False},
    ]},
    {"id": "access", "title": "Access", "fields": [
        {"key": "registration", "type": "select", "label": "Sign-ups", "default": "open",
         "options": [["open", "Anyone can create an account"], ["invite", "Invite code required"], ["closed", "Closed: only admins create accounts"]]},
        {"key": "require_login", "type": "bool", "label": "Private server", "default": False,
         "help": "Require an account to browse and listen. When off, anyone who can reach the server can listen, and accounts only sync likes and playlists."},
        {"key": "min_password_length", "type": "number", "label": "Minimum password length", "default": 6, "min": 4, "max": 64},
        {"key": "session_days", "type": "number", "label": "Keep people signed in for (days)", "default": 30, "min": 1, "max": 365},
    ]},
    {"id": "discord", "title": "Discord", "fields": [
        {"key": "discord_login", "type": "bool", "label": "Sign in with Discord", "default": False,
         "help": "Listeners can sign in or sign up with Discord, and connect Discord to an account they already have. New accounts follow the sign-up setting above."},
        {"key": "discord_presence", "type": "bool", "label": "Discord status", "default": True,
         "help": "Listeners can show what they're playing as their Discord status, using a small helper they run on the computer where Discord is open."},
        {"key": "discord_client_id", "type": "text", "label": "Application ID", "default": "", "max": 24, "pattern": r"\d{15,22}",
         "pattern_error": "The Application ID is a long number, like 1290000000000000001.",
         "help": "Make an application at discord.com/developers/applications and copy its Application ID. Its name and icon appear in people's status, so name it after your server."},
        {"key": "discord_client_secret", "type": "secret-text", "label": "Client secret", "default": "", "max": 100,
         "help": "Only needed for signing in. On the application's OAuth2 page, copy the client secret and add the redirect shown below."},
    ]},
    {"id": "federation", "title": "Library sharing", "fields": [
        {"key": "federation_enabled", "type": "bool", "label": "Allow library sharing", "default": True,
         "help": "Share this server's music with other Axdio servers and play what they share with you. Nothing is shared until you make a share key."},
        {"key": "federation_sync_minutes", "type": "number", "label": "Check shared libraries for changes every (minutes)", "default": 60, "min": 10, "max": 1440},
    ]},
    {"id": "plugins", "title": "Plugins", "fields": [
        {"key": "plugins_check_hours", "type": "number", "label": "Check for plugin updates every (hours)", "default": 24, "min": 1, "max": 168,
         "help": "Plugins with automatic updates turned on install new versions when they're found, once nothing that uses them is running."},
        {"key": "plugins_official_catalog", "type": "bool", "label": "Show plugins from Axdio's own catalog in the Plugin Store", "default": True,
         "help": "The catalog in Axdio's repository on GitHub. The Store looks at it a few times a day; nothing is installed unless you install it."},
        {"key": "plugins_github_discovery", "type": "bool", "label": "Show plugins found on GitHub in the Plugin Store", "default": True,
         "help": "Repositories on GitHub with the topic axdio-plugin. They aren't in any catalog and nobody has checked them. The Store looks for them twice a day."},
        {"key": "plugins_github_token", "type": "secret-text", "label": "GitHub access token (optional)", "default": "", "max": 255,
         "help": "Without one, GitHub answers only 60 requests an hour from this server, shared by finding plugins and by installing and updating plugins from GitHub. A fine-grained token without any permissions is enough for public repositories (GitHub → Settings → Developer settings → Personal access tokens). It's only sent to GitHub's API."},
    ]},
    {"id": "youtube_cookies", "title": "YouTube cookies", "fields": [
        {"key": "cookie_server_url", "type": "url", "label": "Cookie server", "default": "", "max": 200, "placeholder": "http://100.64.0.5:8739",
         "help": "A computer where a browser stays signed in to YouTube, running Axdio's cookie server (tools/youtube-cookies in Axdio's repository). Plugins that reach YouTube, like the Downloader, get fresh cookies from it when YouTube stops accepting the ones they have, and every few days. Keep it on a private network, like Tailscale. Empty: off."},
        {"key": "cookie_server_token", "type": "secret-text", "label": "Cookie server token", "default": "", "max": 200,
         "help": "The token the cookie server made when it first started (python3 axdio-cookies.py --show-token on that computer). It's only sent to the cookie server."},
        {"key": "cookie_server_days", "type": "select", "label": "Get fresh cookies", "default": "3",
         "options": [["1", "Every day"], ["3", "Every 3 days"], ["7", "Once a week"]],
         "help": "Besides whenever YouTube stops accepting them."},
    ]},
    {"id": "updates", "title": "Updates", "fields": [
        {"key": "updates_check", "type": "bool", "label": "Check for new versions", "default": True,
         "help": "Looks up the published versions of Axdio a few times a day and tells you (here, and by notification) when there's a new one."},
        {"key": "updates_auto", "type": "bool", "label": "Install new versions automatically", "default": False,
         "help": "At the hour below, when nothing is downloading. The server restarts, so listeners are interrupted for about a minute."},
        {"key": "updates_hour", "type": "select", "label": "Install at", "default": "4",
         "options": [[str(h), f"{h:02d}:00"] for h in range(24)]},
    ]},
    {"id": "security", "title": "Security", "fields": [
        {"key": "force_ssl", "type": "bool", "label": "Redirect HTTP to HTTPS", "default": False,
         "help": "Only turn on when the server is reached over HTTPS (usually through a reverse proxy)."},
        {"key": "trust_proxy", "type": "bool", "label": "Behind a reverse proxy", "default": True,
         "help": "Read the visitor's address from X-Forwarded-For. Turn off if the server is exposed directly, so addresses can't be spoofed."},
        {"key": "login_max_attempts", "type": "number", "label": "Failed logins before a 15-minute lockout", "default": 10, "min": 3, "max": 100},
        {"key": "plugins_ask_password", "type": "bool", "label": "Ask for my password before installing plugins", "default": False,
         "help": "Installing a plugin always shows what it is, where it comes from and what it can do, and waits for you to confirm. Turn this on to also type your admin password each time."},
        {"key": "metrics_token", "type": "secret-text", "label": "Prometheus metrics token", "default": "", "max": 64,
         "help": "Set a token (letters and numbers) to expose /metrics for Prometheus or Grafana Agent; send it as a Bearer token. Empty keeps /metrics off."},
    ]},
    {"id": "notifications", "title": "Notifications", "fields": [
        {"key": "discord_webhook", "type": "secret", "label": "Discord webhook URL", "default": "", "placeholder": "https://discord.com/api/webhooks/…"},
        {"key": "webhook_url", "type": "url", "label": "Generic webhook URL", "default": "", "placeholder": "https://ntfy.sh/my-topic",
         "help": "Receives a JSON POST: {event, title, message, server, time}. Works with ntfy, Gotify bridges, Home Assistant and n8n."},
        {"key": "notify_events", "type": "multi", "label": "Send notifications for", "default": ["user_registered", "download_complete", "login_lockout"],
         "options": [[k, v] for k, v in NOTIFY_EVENTS.items()]},
    ]},
    {"id": "scrobbling", "title": "Scrobbling", "fields": [
        {"key": "lastfm_api_key", "type": "text", "label": "Last.fm API key", "default": "", "max": 64,
         "help": "Create an API account at last.fm/api/account/create (the callback URL is your server address + /api/user/scrobbling/lastfm/callback). ListenBrainz needs nothing here."},
        {"key": "lastfm_api_secret", "type": "secret-text", "label": "Last.fm shared secret", "default": "", "max": 64},
    ]},
    {"id": "library", "title": "Library", "fields": [
        {"key": "scan_interval", "type": "select", "label": "Look for new and changed files", "default": "60",
         "options": [["5", "Every 5 minutes"], ["15", "Every 15 minutes"], ["60", "Every hour"], ["360", "Every 6 hours"],
                     ["1440", "Once a day"], ["0", "Only when I press Scan now"]],
         "help": "Each scan checks every file in the music folder, so remote or network storage is happier with longer gaps. Downloads made here appear straight away."},
        {"key": "start_cache_mb", "type": "number", "label": "Start cache (MB)", "default": 1500, "min": 0, "max": 100000,
         "help": "The first seconds of songs played lately, and of songs likely to play next, are kept on this server's own disk (config/cache/starts), so they start at once even when the music folder is a network share or a drive that sleeps. About 2 MB a song. 0 turns it off."},
        {"key": "external_badge", "type": "bool", "label": "Mark External songs", "default": False,
         "help": "Songs from library sources (such as the Downloader's) that aren't in the library yet get a small External label in song lists and menus. Off, they look like any other song."},
    ]},
    {"id": "backups", "title": "Automatic backups", "fields": [
        {"key": "backup_schedule", "type": "select", "label": "Back up automatically", "default": "daily",
         "options": [["off", "Off"], ["daily", "Every day"], ["weekly", "Every week"]],
         "help": "Saves settings, accounts (with likes, playlists and history) and invites to config/backups. Music isn't included."},
        {"key": "backup_keep", "type": "number", "label": "Backups to keep", "default": 7, "min": 1, "max": 90},
    ]},
    {"id": "maintenance", "title": "Maintenance", "fields": [
        {"key": "maintenance_mode", "type": "bool", "label": "Maintenance mode", "default": False,
         "help": "Everyone except signed-in admins sees a maintenance page."},
        {"key": "maintenance_message", "type": "textarea", "label": "Maintenance message", "default": "We're doing some work on the server. Back soon!", "max": 400},
    ]},
]
SCHEMA_FIELDS = {f["key"]: f for sec in ADMIN_SCHEMA for f in sec["fields"]}
SCHEMA_DEFAULTS = {k: f["default"] for k, f in SCHEMA_FIELDS.items()}

# --- One settings store ---
# settings.json is the source of truth; cfg() re-reads it when the file changes.
_cfg_state = {"mtime": None, "data": {}, "raw": {}}
_cfg_lock = threading.RLock()

def cfg():
    with _cfg_lock:
        try: mtime = SETTINGS_FILE.stat().st_mtime
        except OSError: mtime = None
        if mtime != _cfg_state["mtime"] or not _cfg_state["data"]:
            data = {}
            if mtime is not None:
                try:
                    with open(SETTINGS_FILE, "r", encoding="utf-8") as f: data = json.load(f)
                except Exception: data = dict(_cfg_state["data"])   # mid-write: keep the last good copy
            merged = {**SCHEMA_DEFAULTS, **data}
            _cfg_state.update(mtime=mtime, data=merged, raw=data)
            app.permanent_session_lifetime = timedelta(days=int(merged.get("session_days") or 30))
            app.config["SESSION_COOKIE_SECURE"] = bool(merged.get("force_ssl"))
        return _cfg_state["data"]

def cfg_save(updates):
    # Only explicitly saved values go to disk, so later versions can change the defaults.
    with _cfg_lock:
        cfg()
        data = {**_cfg_state["raw"], **updates}
        tmp = SETTINGS_FILE.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.flush(); os.fsync(f.fileno())
        os.replace(tmp, SETTINGS_FILE)
        _cfg_state["mtime"] = None
        plugin_emit("settings", keys=sorted(updates))
        return cfg()

def _coerce(field, value):
    """Validate one submitted value against its schema field; raises ValueError with a readable message."""
    t, label = field["type"], field["label"]
    if t == "bool": return bool(value)
    if t == "number":
        try: n = int(float(value))
        except (TypeError, ValueError, OverflowError): raise ValueError(f"{label} must be a number.")
        return max(field.get("min", n), min(field.get("max", n), n))
    if t == "select":
        if value not in [o[0] for o in field["options"]]: raise ValueError(f"Pick one of the options for {label}.")
        return value
    if t == "multi":
        allowed = {o[0] for o in field["options"]}
        return [v for v in (value or []) if v in allowed]
    s = str(value or "").strip() if t != "code" else str(value or "")
    if len(s) > field.get("max", 2000): raise ValueError(f"{label} is too long (max {field.get('max', 2000)} characters).")
    if t == "color" and not re.fullmatch(r"#[0-9a-fA-F]{6}", s): raise ValueError(f"{label} must look like #22c55e.")
    if t in ("url", "secret") and s and not re.match(r"^https?://[^\s]+$", s): raise ValueError(f"{label} must start with http:// or https://.")
    if field.get("pattern") and s and not re.fullmatch(field["pattern"], s): raise ValueError(field.get("pattern_error") or f"{label} doesn't look right.")
    if t == "secret-text" and s and not re.fullmatch(r"[A-Za-z0-9_-]+", s): raise ValueError(f"{label} should only contain letters, numbers, dashes and underscores.")
    if t == "url": s = s.rstrip("/")
    return s

# --- Persistent session key: without it every restart signs everyone out ---
if not (os.environ.get("SECRET_KEY") or os.environ.get("FLASK_SECRET_KEY")):
    _key_file = CONFIG_DIR / "secret_key"
    try: _key = _key_file.read_text().strip()
    except OSError: _key = ""
    if len(_key) < 32:
        _key = secrets.token_hex(32)
        try:
            _key_file.write_text(_key)
            os.chmod(_key_file, 0o600)
        except OSError: pass
    app.secret_key = _key
app.config.update(SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_HTTPONLY=True)

# --- Captured server output (Logs page) ---
_log_lines = collections.deque(maxlen=2000)
_log_seq = [0]
_log_lock = threading.Lock()

class _LogTee:
    def __init__(self, stream):
        self.stream, self.buf = stream, ""
    def write(self, s):
        try: self.stream.write(s)
        except Exception: pass
        with _log_lock:
            self.buf += s
            while "\n" in self.buf:
                line, self.buf = self.buf.split("\n", 1)
                if line.strip():
                    _log_seq[0] += 1
                    _log_lines.append((_log_seq[0], time.time(), line[:2000]))
        return len(s)
    def flush(self):
        try: self.stream.flush()
        except Exception: pass
    def __getattr__(self, name): return getattr(self.stream, name)

if not isinstance(sys.stdout, _LogTee): sys.stdout = _LogTee(sys.stdout)
if not isinstance(sys.stderr, _LogTee): sys.stderr = _LogTee(sys.stderr)

# Python logging (Flask errors, library warnings) goes through stdout too, so the Logs page shows it.
import logging
_log_handler = logging.StreamHandler(sys.stdout)
_log_handler.setFormatter(logging.Formatter("[%(levelname)s] %(name)s: %(message)s"))
logging.getLogger().addHandler(_log_handler)
logging.getLogger().setLevel(os.environ.get("LOG_LEVEL", "INFO").upper())

# --- Activity log (logins, sign-ups, admin changes) ---
ACTIVITY_FILE = CONFIG_DIR / "activity.jsonl"
_activity = collections.deque(maxlen=1000)
_activity_lock = threading.Lock()
try:
    with open(ACTIVITY_FILE, "r", encoding="utf-8") as f:
        for line in f.readlines()[-1000:]:
            try: _activity.append(json.loads(line))
            except Exception: pass
except OSError: pass

def client_ip():
    if cfg().get("trust_proxy", True):
        fwd = request.headers.get("X-Forwarded-For", "")
        if fwd: return fwd.split(",")[0].strip()
    return request.remote_addr or ""

def activity(kind, message, who=None, level="info"):
    entry = {"t": time.time(), "kind": kind, "msg": message, "who": who, "level": level}
    if kind != "plugin": plugin_emit("activity", kind=kind, message=message, who=who, level=level)   # not what plugins log themselves
    try: entry["ip"] = client_ip()
    except RuntimeError: pass   # outside a request
    with _activity_lock:
        _activity.append(entry)
        try:
            if ACTIVITY_FILE.exists() and ACTIVITY_FILE.stat().st_size > 2 * 1024 * 1024:
                with open(ACTIVITY_FILE, "w", encoding="utf-8") as f:
                    f.writelines(json.dumps(e) + "\n" for e in _activity)
            else:
                with open(ACTIVITY_FILE, "a", encoding="utf-8") as f: f.write(json.dumps(entry) + "\n")
        except OSError: pass

def admin_name():
    return session.get("admin_user") or cfg().get("admin_user") or "admin"

# --- Notifications (Discord + generic JSON webhook) ---
def _post_webhook(url, payload):
    try:
        req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                     headers={"Content-Type": "application/json", "User-Agent": "Axdio-Server"})
        with urllib.request.urlopen(req, timeout=6) as r: return r.status < 300
    except Exception: return False

def notify(event, title, message, color=2278750, wait=False):
    """Send to every configured channel. Known events obey the admin's event choices."""
    c = cfg()
    if event in NOTIFY_EVENTS and event not in (c.get("notify_events") or []): return {}
    def run():
        out = {}
        if c.get("discord_webhook"):
            out["discord"] = _post_webhook(c["discord_webhook"], {"embeds": [{
                "title": title, "description": message, "color": color, "footer": {"text": c.get("site_title", "Axdio")},
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}]})
        if c.get("webhook_url"):
            out["webhook"] = _post_webhook(c["webhook_url"], {"event": event, "title": title, "message": message,
                                                              "server": c.get("site_title", "Axdio"), "time": datetime.now().isoformat()})
        return out
    if wait: return run()
    threading.Thread(target=run, daemon=True).start()
    return {}

def send_discord_notification(title, message, color=2278750):
    # Existing callers (plugins included) now go through notify(), which also honours the event choices.
    event = "download_complete" if str(title).lower().startswith("download") else "general"
    return notify(event, title, message, color)

# --- Users ---
# Accounts live in config/axdio.db (SQLite, one JSON row per account). users.json from older
# versions is imported once and renamed to users.json.migrated. Login tokens are stored as
# SHA-256 hashes; the plain token only ever exists on the listener's device.
import sqlite3
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{1,31}$")
DB_FILE = CONFIG_DIR / "axdio.db"
# Private messages (conversations, message ciphertext and encrypted attachments) have a folder of their own, so they
# can live on another disk or an encrypted volume and be backed up on their own schedule. Set it with CHAT_DIR.
CHAT_DIR = Path(os.environ.get("CHAT_DIR") or CONFIG_DIR / "chat")
CHAT_DB_FILE = CHAT_DIR / "chat.db"
CHAT_MEDIA_DIR = CHAT_DIR / "media"
_db_lock = threading.RLock()
_db_conn = None
_saved_rows = {}

def db():
    global _db_conn
    if _db_conn is None:
        _db_conn = sqlite3.connect(str(DB_FILE), timeout=30, check_same_thread=False, isolation_level=None)
        _db_conn.execute("PRAGMA journal_mode=WAL")
        _db_conn.execute("PRAGMA synchronous=NORMAL")
        _db_conn.execute("CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL)")
        _db_conn.execute("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)")
        # Social: collaborative playlists, conversations (JSON rows) and end-to-end encrypted messages.
        _db_conn.execute("CREATE TABLE IF NOT EXISTS shared_playlists (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL)")
        # External songs, albums and artists people shared links to: a link's id is a hash, so this says what it is.
        _db_conn.execute("CREATE TABLE IF NOT EXISTS ext_shares (id TEXT PRIMARY KEY, kind TEXT NOT NULL, src TEXT NOT NULL, item TEXT NOT NULL, "
                         "who TEXT NOT NULL DEFAULT '', added REAL NOT NULL)")
        # Rewind's listening log, and Smart transitions' measurements of each song.
        _db_conn.execute("CREATE TABLE IF NOT EXISTS plays (user TEXT NOT NULL, ts REAL NOT NULL, rel TEXT NOT NULL, secs REAL NOT NULL, "
                         "n INTEGER NOT NULL DEFAULT 1, b INTEGER NOT NULL DEFAULT 0)")
        _db_conn.execute("CREATE INDEX IF NOT EXISTS plays_user_ts ON plays (user, ts)")
        _db_conn.execute("CREATE TABLE IF NOT EXISTS analysis (rel TEXT PRIMARY KEY, mtime REAL NOT NULL, data TEXT NOT NULL)")
        # The waveform seek bar's outline of each song.
        _db_conn.execute("CREATE TABLE IF NOT EXISTS waveform (rel TEXT PRIMARY KEY, mtime REAL NOT NULL, data TEXT NOT NULL)")
        # Search by lyrics: each library song's lyrics as plain text (see SEARCH BY LYRICS).
        _db_conn.execute("CREATE TABLE IF NOT EXISTS lyrics_index (rel TEXT PRIMARY KEY, sig TEXT NOT NULL, text TEXT NOT NULL, norm TEXT NOT NULL)")
        _db_conn.execute("CREATE TABLE IF NOT EXISTS events (user TEXT NOT NULL, ts REAL NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '')")
        _db_conn.execute("CREATE INDEX IF NOT EXISTS events_user_kind ON events (user, kind)")
        _db_conn.execute("CREATE TABLE IF NOT EXISTS daily (user TEXT NOT NULL, day TEXT NOT NULL, tries TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, "
                         "solved INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user, day))")
        # What plugins keep for each listener (Axdio.store in their player scripts, api.user_data on the server).
        _db_conn.execute("CREATE TABLE IF NOT EXISTS plugin_store (plugin TEXT NOT NULL, user TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, "
                         "updated REAL, PRIMARY KEY (plugin, user, key))")
        _chat_attach(_db_conn)
    return _db_conn

def _chat_attach(conn):
    """Open chat.db in CHAT_DIR on the same connection. Its tables keep their plain names in queries: SQLite looks
    in the main database first and then in attached ones, and once moved, axdio.db no longer has them."""
    try:
        CHAT_DIR.mkdir(parents=True, exist_ok=True)
        conn.execute("ATTACH DATABASE ? AS chat", (str(CHAT_DB_FILE),))
    except Exception as ex:
        raise RuntimeError(f"Can't open the chat folder {CHAT_DIR} ({ex}). Check that it exists and Axdio can write to it.") from ex
    conn.execute("PRAGMA chat.journal_mode=WAL")
    conn.execute("PRAGMA chat.synchronous=NORMAL")
    conn.execute("CREATE TABLE IF NOT EXISTS chat.conversations (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL)")
    conn.execute("CREATE TABLE IF NOT EXISTS chat.conv_members (conv TEXT NOT NULL, user TEXT NOT NULL, read_seq INTEGER NOT NULL DEFAULT 0, "
                 "hidden_seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (conv, user))")
    conn.execute("CREATE INDEX IF NOT EXISTS chat.conv_members_user ON conv_members (user)")
    conn.execute("CREATE TABLE IF NOT EXISTS chat.messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, conv TEXT NOT NULL, "
                 "sender TEXT NOT NULL, ts REAL NOT NULL, data TEXT NOT NULL, expires REAL)")
    if "expires" not in {r[1] for r in conn.execute("PRAGMA chat.table_info(messages)")}:
        conn.execute("ALTER TABLE chat.messages ADD COLUMN expires REAL")
    conn.execute("CREATE INDEX IF NOT EXISTS chat.messages_conv ON messages (conv, seq)")
    conn.execute("CREATE INDEX IF NOT EXISTS chat.messages_expires ON messages (expires) WHERE expires IS NOT NULL")
    # Encrypted attachments: the chunks are files under media/, this is what the server knows about them.
    conn.execute("CREATE TABLE IF NOT EXISTS chat.files (id TEXT PRIMARY KEY, conv TEXT NOT NULL, sender TEXT NOT NULL, ts REAL NOT NULL, "
                 "kind TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0, msg TEXT)")
    for col in ("conv", "sender", "msg"): conn.execute(f"CREATE INDEX IF NOT EXISTS chat.files_{col} ON files ({col})")
    _chat_migrate(conn)

def _chat_migrate(conn):
    """Versions before 2.6.0 kept chats inside axdio.db: copy them into chat.db once, and keep the old tables, renamed."""
    main = {r[0] for r in conn.execute("SELECT name FROM main.sqlite_master WHERE type = 'table'")}
    old = [t for t in ("conversations", "conv_members", "messages") if t in main]
    fresh = not conn.execute("SELECT 1 FROM chat.conversations LIMIT 1").fetchone() and not conn.execute("SELECT 1 FROM chat.messages LIMIT 1").fetchone()
    if not old:
        if fresh and any(n.startswith("moved_conversations_") for n in main):
            print(f"[WARN] {CHAT_DB_FILE} is empty, but chats were moved out of axdio.db before. If you changed CHAT_DIR, "
                  "copy chat.db and the media folder over from the old chat folder.")
        return
    stamp = time.strftime("%Y%m%d%H%M%S")
    moved = {}
    conn.execute("BEGIN IMMEDIATE")
    try:
        for t in old:
            if fresh:
                cols = ",".join(r[1] for r in conn.execute(f"PRAGMA main.table_info({t})"))
                moved[t] = conn.execute(f"INSERT INTO chat.{t} ({cols}) SELECT {cols} FROM main.{t}").rowcount
            conn.execute(f"ALTER TABLE main.{t} RENAME TO moved_{t}_{stamp}")
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
    if any(moved.values()):
        print(f"[INFO] Moved private messages into {CHAT_DB_FILE} ({moved.get('conversations', 0)} conversations, {moved.get('messages', 0)} messages). "
              f"The old copies stay in axdio.db as moved_*_{stamp} tables; they're encrypted like the originals.")

def token_hash(token):
    return hashlib.sha256(str(token).encode()).hexdigest()

def _normalize_user(name, rec):
    rec.setdefault("tokens", [rec["token"]] if rec.get("token") else [])
    rec.pop("token", None)
    rec["tokens"] = [t if len(t) == 64 else token_hash(t) for t in rec["tokens"] if t]
    pw = rec.get("password") or ""
    if pw and "$" not in pw: rec["password"] = hash_pw(pw)
    rec.setdefault("offline_tracks", [])
    rec.setdefault("history", [])
    rec.setdefault("liked_songs", [])
    rec.setdefault("playlists", {})
    rec.setdefault("display_name", name.capitalize())
    rec.setdefault("avatar", "")
    rec.setdefault("preferences", {"crossfade": 0, "audio_quality": "flac", "theme_accent": "#1ed760", "gapless": True,
                                   "normalize_volume": False, "compact_mode": False})
    return rec

def load_users():
    global users_data
    with _db_lock:
        rows = db().execute("SELECT username, data FROM users").fetchall()
        if not rows and USERS_FILE.exists():
            try:
                with open(USERS_FILE, "r", encoding="utf-8") as f: legacy = json.load(f)
            except Exception as ex:
                print(f"[ERROR] Could not read {USERS_FILE}: {ex}")
                legacy = {}
            if isinstance(legacy, dict) and legacy:
                with users_lock:
                    users_data = {u: _normalize_user(u, r) for u, r in legacy.items() if isinstance(r, dict)}
                    save_users()
                USERS_FILE.rename(USERS_FILE.with_name("users.json.migrated"))
                print(f"[INFO] Moved {len(users_data)} accounts from users.json into axdio.db")
                return
        loaded = {}
        for u, data in rows:
            try: loaded[u] = _normalize_user(u, json.loads(data))
            except Exception: print(f"[ERROR] Skipping unreadable account row: {u}")
        with users_lock:
            users_data = loaded
            _saved_rows.clear()
            _saved_rows.update({u: json.dumps(r, sort_keys=True) for u, r in loaded.items()})

def save_users(only=None):
    """Write changed accounts (or just `only`) in one transaction."""
    with users_lock, _db_lock:
        names = [only] if only else list(users_data.keys())
        changed = []
        for u in names:
            rec = users_data.get(u)
            if rec is None: continue
            blob = json.dumps(rec, sort_keys=True)
            if _saved_rows.get(u) != blob: changed.append((u, blob))
        removed = [] if only else [u for u in _saved_rows if u not in users_data]
        if not changed and not removed: return
        conn = db()
        try:
            conn.execute("BEGIN")
            now = time.time()
            conn.executemany("INSERT INTO users (username, data, updated) VALUES (?, ?, ?) ON CONFLICT(username) DO UPDATE SET data=excluded.data, updated=excluded.updated",
                             [(u, b, now) for u, b in changed])
            conn.executemany("DELETE FROM users WHERE username = ?", [(u,) for u in removed])
            conn.execute("COMMIT")
        except Exception as ex:
            conn.execute("ROLLBACK")
            print(f"[ERROR] Saving accounts failed: {ex}")
            return
        for u, b in changed:
            changes_saved(u, users_data.get(u) or {}, _saved_rows.get(u))
            _saved_rows[u] = b
        for u in removed: _saved_rows.pop(u, None)

def device_label(ua):
    ua = ua or ""
    osname = next((n for k, n in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"),
                                  ("Macintosh", "Mac"), ("CrOS", "ChromeOS"), ("Linux", "Linux")) if k in ua), "")
    browser = next((n for k, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"),
                                   ("Safari/", "Safari")) if k in ua), "")
    if browser and osname: return f"{browser} on {osname}"
    return browser or osname or (ua.split("/")[0][:40] if ua else "Unknown device")

def issue_token(rec):
    token = secrets.token_hex(24)
    h = token_hash(token)
    rec.setdefault("tokens", []).append(h)
    rec["tokens"] = rec["tokens"][-20:]   # the 20 most recent devices stay signed in
    try: device = device_label(request.headers.get("User-Agent", ""))
    except RuntimeError: device = ""
    sessions = rec.setdefault("sessions", {})
    sessions[h] = {"created": time.time(), "device": device}
    rec["sessions"] = {k: v for k, v in sessions.items() if k in rec["tokens"]}
    return token

def get_current_user():
    # A token must be one issued at login (sent as a header, never in the URL); a cookie session
    # must match the account's session epoch, which "sign out everywhere" and password resets bump.
    token = request.headers.get("X-Auth-Token")
    with users_lock:
        if token:
            h = token_hash(token)
            for u, data in users_data.items():
                if h in data.get("tokens", []):
                    return None if data.get("disabled") else u
            return None
        user = session.get("user")
        rec = users_data.get(user)
        if not rec or rec.get("disabled"): return None
        if session.get("epoch", 0) != rec.get("session_epoch", 0): return None
        return user

def connect_owner():
    """Whose Connect devices a request sees: the account, or everyone signed out on the same network."""
    return get_current_user() or "guest@" + client_ip()

def _new_user_record(password, display_name, is_admin=False):
    return {
        "password": hash_pw(password), "tokens": [], "created": datetime.now().isoformat(),
        "display_name": display_name, "avatar": "", "is_admin": bool(is_admin), "disabled": False, "session_epoch": 0,
        "liked_songs": [], "playlists": {}, "offline_tracks": [], "history": [],
        "preferences": {"crossfade": 0, "audio_quality": "flac", "theme_accent": "#1ed760", "gapless": True,
                        "normalize_volume": False, "compact_mode": False},
    }

def _start_user_session(username):
    rec = users_data[username]
    session["user"] = username
    session["epoch"] = rec.get("session_epoch", 0)
    session.permanent = True

def _check_password(pw):
    n = int(cfg().get("min_password_length") or 6)
    if len(pw) < n: return f"Use at least {n} characters for the password."
    return None

def _revoke_sessions(rec):
    rec["tokens"] = []
    rec["sessions"] = {}
    rec["session_epoch"] = rec.get("session_epoch", 0) + 1

# --- Self-service: devices, data export, account deletion ---
def _me():
    u = get_current_user()
    if not u: abort(Response(json.dumps({"error": "Sign in first."}), 401, mimetype="application/json"))
    return u

@app.route("/api/user/sessions")
def user_sessions():
    u = _me()
    cur = token_hash(request.headers.get("X-Auth-Token", ""))
    with users_lock:
        rec = users_data[u]
        meta = rec.get("sessions", {})
        out = [{"id": h[:16], "current": h == cur, "created": meta.get(h, {}).get("created"),
                "device": meta.get(h, {}).get("device") or ""} for h in reversed(rec.get("tokens", []))]
    return jsonify({"sessions": out})

@app.route("/api/user/sessions/revoke", methods=["POST"])
def user_sessions_revoke():
    u = _me()
    d = request.get_json(silent=True) or {}
    cur = token_hash(request.headers.get("X-Auth-Token", ""))
    with users_lock:
        rec = users_data[u]
        before = len(rec.get("tokens", []))
        if d.get("others"):
            rec["tokens"] = [h for h in rec.get("tokens", []) if h == cur]
            rec["session_epoch"] = rec.get("session_epoch", 0) + 1   # also ends browser sessions elsewhere
        else:
            sid = str(d.get("id") or "")
            if len(sid) < 8: return jsonify({"error": "Pick a device."}), 400
            rec["tokens"] = [h for h in rec.get("tokens", []) if not h.startswith(sid) or h == cur]
        rec["sessions"] = {h: m for h, m in rec.get("sessions", {}).items() if h in rec["tokens"]}
        removed = before - len(rec["tokens"])
        save_users(u)
        _start_user_session(u)
    activity("account", f"Signed out {removed} device{'s' if removed != 1 else ''}", u)
    return jsonify({"ok": True, "removed": removed})

@app.route("/api/user/export")
def user_export():
    u = _me()
    with users_lock:
        rec = json.loads(json.dumps(users_data[u]))
    for k in ("password", "tokens", "sessions", "session_epoch", "subsonic", "scrobbling", "e2ee", "presence"): rec.pop(k, None)
    rec["collaborative_playlists"] = [{"name": pl["name"], "owner": pl["owner"], "collaborators": pl["collaborators"],
                                       "songs": [t["r"] for t in pl["tracks"]]} for pl in playlists_of(u)]
    with _db_lock:
        rec["listening_log"] = [{"time": datetime.fromtimestamp(ts).isoformat(timespec="seconds"), "song": rel, "plays": n, "from_history": bool(b)}
                                for ts, rel, n, b in db().execute("SELECT ts, rel, n, b FROM plays WHERE user = ? ORDER BY ts", (u,))]
        saved = {}
        for plugin, key, value in db().execute("SELECT plugin, key, value FROM plugin_store WHERE user = ? ORDER BY plugin, key", (u,)):
            saved.setdefault(plugin, {})[key] = json.loads(value)
        if saved: rec["plugins"] = saved
    body = {"format": "axdio-user-export", "exported_at": datetime.now().isoformat(), "server": cfg().get("site_title", "Axdio"),
            "username": u, "account": rec}
    return Response(json.dumps(body, indent=2), mimetype="application/json",
                    headers={"Content-Disposition": f"attachment; filename=axdio-{u}-data-{time.strftime('%Y%m%d')}.json"})

@app.route("/api/user/delete_account", methods=["POST"])
def user_delete_account():
    u = _me()
    pw = (request.get_json(silent=True) or {}).get("password") or ""
    with users_lock:
        if not verify_pw(pw, users_data[u].get("password", "")):
            return jsonify({"error": "That password isn't right."}), 400
    social_forget(u)
    with users_lock:
        drop_avatar_file(users_data[u])
        del users_data[u]
        save_users()
    session.pop("user", None); session.pop("epoch", None)
    activity("account", f"{u} deleted their account", u, "warn")
    return jsonify({"ok": True})

# --- Invites ---
INVITES_FILE = CONFIG_DIR / "invites.json"
_invites_lock = threading.RLock()

def load_invites():
    try:
        with open(INVITES_FILE, "r", encoding="utf-8") as f: return json.load(f)
    except Exception: return {}

def save_invites(inv):
    tmp = INVITES_FILE.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f: json.dump(inv, f, indent=2)
    os.replace(tmp, INVITES_FILE)

def invite_state(inv):
    if inv.get("revoked"): return "revoked"
    if inv.get("expires") and time.time() > inv["expires"]: return "expired"
    if inv.get("max_uses") and inv.get("uses", 0) >= inv["max_uses"]: return "used"
    return "active"

def base_url():
    c = cfg()
    if c.get("public_url"): return c["public_url"].rstrip("/")
    if c.get("trust_proxy", True):
        proto = request.headers.get("X-Forwarded-Proto", request.scheme).split(",")[0].strip()
        host = request.headers.get("X-Forwarded-Host", request.host).split(",")[0].strip()
        return f"{proto}://{host}"
    return request.host_url.rstrip("/")

# --- Failed-login lockout ---
_login_fails = {}
_login_fails_lock = threading.Lock()
LOCKOUT_SECONDS = 15 * 60

def login_locked(ip):
    with _login_fails_lock:
        now = time.time()
        fails = [t for t in _login_fails.get(ip, []) if now - t < LOCKOUT_SECONDS]
        _login_fails[ip] = fails
        return len(fails) >= int(cfg().get("login_max_attempts") or 10)

def login_failed(ip, who, where):
    with _login_fails_lock:
        _login_fails.setdefault(ip, []).append(time.time())
        n = len(_login_fails[ip])
    activity("login_failed", f"Failed {where} login", who, "warn")
    if n == int(cfg().get("login_max_attempts") or 10):
        activity("lockout", f"Locked out {ip} for 15 minutes after {n} failed logins", who, "error")
        notify("login_lockout", "Login lockout", f"{n} failed {where} logins from `{ip}` (last username tried: `{who}`). Blocked for 15 minutes.", 15548997)

def login_succeeded(ip):
    with _login_fails_lock: _login_fails.pop(ip, None)

LOCKED_MSG = "Too many failed logins. Try again in 15 minutes."

# --- Public config for the apps ---
def get_public_settings():
    c = cfg()
    out = {k: c.get(k) for k in ("site_title", "accent_color", "custom_css", "allow_indexing", "custom_favicon_url",
                                  "custom_logo_url", "app_version", "site_tagline", "meta_description", "public_url",
                                  "registration", "require_login", "min_password_length") if c.get(k) is not None}
    out["features"] = {k: bool(c.get("feature_" + k, True)) for k in ("lyrics", "offline", "connect", "sharing", "transcoding", "subsonic", "scrobbling", "avatars", "social", "folders")}
    out["features"].update(chat=chat_on(), collab=collab_on(), discord_login=discord_login_ready(), discord_presence=discord_presence_ready(), party=party_on(),
                           rewind=rewind_on(), stats=stats_on(), smart=smart_on(), smartpl=smartpl_on(), waveform=waveform_on(), radio=radio_on(), books=books_on(), daily=daily_on(), discover=discover_on(), achievements=achievements_on(), notes=notes_on(), chart=chart_on(), capsule=capsule_on(),
                           ext_badge=bool(c.get("external_badge", False)), quick_signin=quick_signin_on())
    if chat_on():
        out["chat_media"] = {k: bool(c.get(key, True)) for k, key in MEDIA_KINDS.items()}
        out["chat_media"].update(max=media_max(), chunk=CHAT_CHUNK)
    out["defaults"] = {"crossfade": c.get("default_crossfade", 0), "gapless": c.get("default_gapless", True), "normalize": c.get("default_normalize", False)}
    text = (c.get("announcement_text") or "").strip()
    if text:
        out["announcement"] = {"text": text, "level": c.get("announcement_level", "info"),
                               "id": hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]}
    out["app_version"] = AXDIO_VERSION
    out["credit"] = AXDIO_CREDIT
    if not SAFE_MODE and _plugin_loaded: out["plugins"] = plugin_client_info()
    return plugin_filter("public_settings", out)

@app.route("/api/branding")
def api_branding():
    user = get_current_user()
    return jsonify({"settings": get_public_settings(),
                    "viewer": {"authenticated": bool(user), "admin": bool(session.get("is_admin"))}})

# --- The apps: "Install app" in the player links to the newest Windows installer and Android APK ---
# Both are GitHub releases of Axdio (windows-v<version> with Axdio-Setup-<version>.exe, android-v<version> with
# Axdio-<version>.apk). The newest are looked up at most once an hour; /download/windows and /download/android
# send the browser straight to the file.
APPS_REPO = "xo907/axdio"
APP_FILES = {"windows": (r"windows-v(\d[\d.]*)", r"Axdio-Setup-[\d.]+\.exe"), "android": (r"android-v(\d[\d.]*)", r"Axdio-[\d.]+\.apk")}
APP_PAGES = {"windows": f"https://github.com/{APPS_REPO}/releases/tag/windows-latest", "android": f"https://github.com/{APPS_REPO}/releases"}
_apps = {"t": 0.0, "data": None}
_apps_lock = threading.Lock()

def apps_latest():
    with _apps_lock:
        if _apps["data"] is not None and time.time() - _apps["t"] < 3600: return _apps["data"]
        out = {}
        try:
            req = urllib.request.Request(f"https://api.github.com/repos/{APPS_REPO}/releases?per_page=50",
                                         headers={"Accept": "application/vnd.github+json", "User-Agent": f"Axdio/{AXDIO_VERSION}"})
            with urllib.request.urlopen(req, timeout=10) as r: rels = json.load(r)
            for rel in rels if isinstance(rels, list) else []:
                if rel.get("draft"): continue
                for kind, (tag_re, file_re) in APP_FILES.items():
                    m = re.fullmatch(tag_re, str(rel.get("tag_name") or ""))
                    a = m and next((a for a in rel.get("assets") or [] if re.fullmatch(file_re, str(a.get("name") or ""))), None)
                    if a and (kind not in out or _vtuple(m.group(1)) > _vtuple(out[kind]["version"])):
                        dg = str(a.get("digest") or "")
                        out[kind] = {"version": m.group(1), "url": a.get("browser_download_url"), "size": a.get("size") or 0,
                                     "sha256": dg[7:].lower() if re.fullmatch(r"sha256:[0-9a-fA-F]{64}", dg) else "",
                                     "notes": str(rel.get("body") or "").strip()[:6000], "published": rel.get("published_at") or ""}
        except Exception as ex:
            print(f"[WARN] Couldn't look up the newest apps: {ex}")
            if _apps["data"] is None: _apps["data"] = {}
            _apps["t"] = time.time() - 3000                     # try again in 10 minutes
            return _apps["data"]
        _apps.update(t=time.time(), data=out)
        return out

@app.route("/api/apps")
def api_apps():
    # "file" is the release file itself (the apps download it straight from there, so no account token follows a redirect),
    # with its size and SHA-256 to check it, and the release notes for "What's new".
    return jsonify({k: {"version": v["version"], "size": v["size"], "url": f"/download/{k}", "file": v.get("url") or "",
                        "sha256": v.get("sha256", ""), "notes": v.get("notes", ""), "published": v.get("published", "")}
                    for k, v in apps_latest().items()})

@app.route("/download/<any(windows, android):kind>")
def download_app(kind):
    a = apps_latest().get(kind)
    return redirect(a["url"] if a and a.get("url") else APP_PAGES[kind])

# --- Request gates: maintenance, private server, feature switches ---
_OPEN_PREFIXES = ("/admin", "/api/admin/", "/api/auth/", "/api/branding", "/api/app-icon", "/api/health", "/metrics", "/rest/", "/web/", "/favicon.ico",
                  "/manifest.json", "/robots.txt", "/api/federation/", "/api/presence", "/sw.js", "/api/apps", "/download/")
_PAGE_PATHS = {"/", "/offline", "/history", "/artists", "/albums", "/liked", "/playlist", "/profile", "/settings", "/messages", "/friends", "/user", "/radio", "/books",
               "/link", "/mobile", "/mobile.html"}

def _maintenance_page(c):
    accent = c.get("accent_color") or "#22c55e"
    title = str(c.get("site_title") or "Axdio")
    msg = str(c.get("maintenance_message") or "")
    e = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    html = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>{e(title)} · Maintenance</title><link rel="icon" href="/favicon.ico">
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0a;color:#fff;font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;padding:24px;box-sizing:border-box}}
.c{{max-width:420px;text-align:center}}.d{{width:12px;height:12px;border-radius:50%;background:{e(accent)};margin:0 auto 20px;box-shadow:0 0 24px {e(accent)}}}
h1{{font-size:22px;margin:0 0 8px}}p{{color:#a3a3a3;margin:0}}a{{color:#737373;font-size:12px;text-decoration:none;display:inline-block;margin-top:32px}}</style></head>
<body><div class="c"><div class="d"></div><h1>{e(title)} is under maintenance</h1><p>{e(msg)}</p><a href="/admin">Admin sign-in</a></div></body></html>"""
    return Response(html, status=503, mimetype="text/html", headers={"Retry-After": "600", "Cache-Control": "no-store"})

@app.before_request
def admin_v2_gates():
    c = cfg()
    p = request.path
    is_admin = bool(session.get("is_admin"))
    # <audio> and <img> can't send the token header, so a token-authenticated API call
    # (re)issues the session cookie those requests rely on.
    if request.headers.get("X-Auth-Token"):
        u = get_current_user()
        if u:
            with users_lock:
                if session.get("user") != u or session.get("epoch", 0) != users_data[u].get("session_epoch", 0):
                    _start_user_session(u)
    if is_admin or p.startswith(_OPEN_PREFIXES): pass
    elif c.get("maintenance_mode"):
        if p in _PAGE_PATHS or not p.startswith("/api/"): return _maintenance_page(c)
        return jsonify({"error": "The server is under maintenance.", "maintenance": True}), 503
    elif c.get("require_login") and p.startswith("/api/") and p != "/api/user/sync" and not get_current_user():
        return jsonify({"error": "Sign in to use this server.", "login_required": True}), 401
    if not c.get("feature_lyrics", True) and p == "/api/lyrics":
        return jsonify({"synced": None, "plain": None, "disabled": True})
    if p.startswith(("/api/social/", "/api/chat/")):
        if not c.get("feature_social", True): return jsonify({"error": "Friends and messages are turned off on this server.", "disabled": True}), 403
        if p.startswith("/api/chat/") and not c.get("feature_chat", True): return jsonify({"error": "Messages are turned off on this server.", "disabled": True}), 403
        if p.startswith("/api/social/playlists") and not c.get("feature_collab", True):
            return jsonify({"error": "Collaborative playlists are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/smart-playlists") and not c.get("feature_smartpl", True):
        return jsonify({"error": "Smart playlists are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/waveform") and not c.get("feature_waveform", True):
        return jsonify({"error": "The waveform seek bar is turned off on this server.", "disabled": True, "off": True}), 403
    if p.startswith("/api/books") and not c.get("feature_books", True):
        return jsonify({"error": "Audiobooks are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/radio") and not c.get("feature_radio", True):
        return jsonify({"error": "Internet radio is turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/party") and not c.get("feature_party", True):
        return jsonify({"error": "Listening parties are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/timecapsule") and not c.get("feature_capsule", True):
        return jsonify({"error": "The time capsule is turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/achievements") and not c.get("feature_achievements", True):
        return jsonify({"error": "Achievements are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/discover") and not c.get("feature_discover", True):
        return jsonify({"error": "Discover is turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/daily") and not c.get("feature_daily", True):
        return jsonify({"error": "Axdio Daily is turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/stats") and not c.get("feature_stats", True):
        return jsonify({"error": "Listening stats are turned off on this server.", "disabled": True}), 403
    if p.startswith("/api/rewind") and not c.get("feature_rewind", True):
        return jsonify({"error": "Rewind is turned off on this server.", "disabled": True}), 403
    if not c.get("feature_connect", True) and p.startswith("/api/devices/"):
        return jsonify({"error": "Connect is turned off on this server.", "devices": []}), 403

def _page_kind(path):
    """Which pages plugins add to: "app" (the player), "share" (shared songs, albums and artists) or None."""
    if path in _PAGE_PATHS or path.startswith("/x/"): return "app"
    if _SHARE_PAGE.fullmatch(path): return "share"
    return None

def _attr(s):
    return str(s).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")

def _inject_head(resp):
    """The admin's <head> snippet, and the styles and scripts plugins add, go into player and shared pages (never the
    admin panel, which loads its plugin scripts itself). Plugins' "page_html" filters see the page last."""
    try:
        kind = _page_kind(request.path)
        if not kind or resp.status_code != 200 or resp.mimetype != "text/html": return resp
        snippet = cfg().get("custom_head") or ""
        styles, scripts = plugin_assets(kind)
        info = kind == "app" and not SAFE_MODE and bool(_plugin_loaded)
        if not (snippet or styles or scripts or info or PLUGIN_FILTERS.get("page_html")): return resp
        resp.direct_passthrough = False
        body = resp.get_data(as_text=True)
        head = "".join(f'<link rel="stylesheet" href="{_attr(u)}">' for u in styles)
        if info:
            data = json.dumps({"api": PLUGIN_API_VERSION, "plugins": plugin_client_info()}).replace("<", "\\u003c")
            head += f'<script type="application/json" id="axdio-plugins">{data}</script>'
        if snippet: head += "\n" + snippet
        if head and "</head>" in body: body = body.replace("</head>", head + "\n</head>", 1)
        end = body.rfind("</body>")
        if scripts and end >= 0:
            # Plugin scripts run after the page's own. Axdio.plugin() queues until web/app/plugins.js has loaded.
            tail = ("<script>(function(w){var q=w.AxdioPlugins=w.AxdioPlugins||[],A=w.Axdio=w.Axdio||{};"
                    "if(!A.plugin)A.plugin=function(i,f){q.push([i,f])};})(window);</script>" if kind == "app" else "")
            tail += "".join(f'<script src="{_attr(u)}"></script>' for u in scripts)
            body = body[:end] + tail + "\n" + body[end:]
        body = plugin_filter("page_html", body, path=request.path, page=kind)
        resp.set_data(body)
        resp.headers.pop("ETag", None); resp.headers.pop("Last-Modified", None)
        resp.headers["Cache-Control"] = "no-cache"
    except Exception as ex:
        print(f"[WARN] <head> injection skipped: {ex}")
    return resp

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(self), geolocation=(), payment=()",   # the microphone is for voice messages
    "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
}
_GZIP_TYPES = ("text/", "application/json", "application/javascript", "application/manifest+json", "image/svg+xml")
_gzip_library = {"key": None, "body": b""}

_request_counts = collections.Counter()

_ASSET_RE = re.compile(r"""(/web/[A-Za-z0-9_./-]+\.(?:js|css))(?:\?v=[^"'&\s)]*)?""")
_asset_stamps = {}

def _asset_stamp(path):
    f = SCRIPT_DIR / path.lstrip("/")
    try: st = f.stat()
    except OSError: return None
    key = (st.st_mtime_ns, st.st_size)
    hit = _asset_stamps.get(path)
    if hit and hit[0] == key: return hit[1]
    stamp = hashlib.md5(f"{AXDIO_VERSION}:{key}".encode()).hexdigest()[:10]
    _asset_stamps[path] = (key, stamp)
    return stamp

_stamped = {}           # script path -> (its file's version, [(address it names, stamp)], the body with stamps)

def _stamp_assets(resp):
    """Point /web/ scripts and stylesheets at their current version (?v=<stamp>), in pages and in the scripts that load
    other scripts. A new release or an edited file gets a new address; unchanged ones stay cached. A script's stamped
    copy is kept until it, or a file it names, changes."""
    try:
        if resp.status_code != 200 or resp.mimetype not in ("text/html", "application/javascript", "text/javascript"): return resp
        if resp.mimetype != "text/html" and not request.path.startswith(("/web/desktop/", "/web/mobile/", "/web/app/")): return resp
        resp.direct_passthrough = False
        source = resp.response
        if resp.mimetype != "text/html":
            hit, fkey = _stamped.get(request.path), _asset_stamp(request.path)
            if hit and hit[0] == fkey and all(_asset_stamp(p) == s for p, s in hit[1]):
                if hasattr(source, "close"): source.close()
                resp.set_data(hit[2])
                resp.headers.pop("Last-Modified", None)
                resp.set_etag(hit[3])
                resp.make_conditional(request)
                return resp
        body = resp.get_data(as_text=True)
        if hasattr(source, "close"): source.close()          # the file behind a send_file response
        if "/web/" not in body: return resp
        named = []
        def stamp(m):
            s = _asset_stamp(m.group(1))
            named.append((m.group(1), s))
            return f"{m.group(1)}?v={s or AXDIO_VERSION}"
        new = _ASSET_RE.sub(stamp, body)
        if resp.mimetype != "text/html":
            _stamped[request.path] = (_asset_stamp(request.path), named, new, hashlib.md5(new.encode()).hexdigest())
        if new != body:
            resp.set_data(new)
            resp.headers.pop("Last-Modified", None)
            resp.set_etag(hashlib.md5(new.encode()).hexdigest())
            resp.make_conditional(request)
    except Exception as ex:
        print(f"[WARN] asset versioning skipped: {ex}")
    return resp

_gzip_assets = collections.OrderedDict()   # (path, ETag) -> gzipped body of a /web/ file

def _cache_assets(resp):
    """A script or stylesheet asked for at its current version (?v=<stamp>) never changes at that address: browsers keep
    it for a year without asking again. Fonts and images are kept a week."""
    p = request.path
    if resp.status_code not in (200, 304) or not p.startswith("/web/"): return resp
    v = request.args.get("v")
    if v and p.endswith((".js", ".css")) and v == (_asset_stamp(p) or AXDIO_VERSION):
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif p.endswith((".woff2", ".woff", ".ttf", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico")):
        resp.headers["Cache-Control"] = "public, max-age=604800"
    return resp

@app.after_request
def finish_response(resp):
    _request_counts[f"{resp.status_code // 100}xx"] += 1
    resp = _inject_head(resp)
    resp = _stamp_assets(resp)
    resp = _cache_assets(resp)
    for k, v in SECURITY_HEADERS.items(): resp.headers.setdefault(k, v)
    if cfg().get("force_ssl") and (request.is_secure or request.headers.get("X-Forwarded-Proto") == "https"):
        resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    # gzip text responses (the 4-5 MB library index shrinks ~8x); audio and images pass through untouched.
    try:
        if (resp.status_code == 200 and "gzip" in request.headers.get("Accept-Encoding", "")
                and not resp.headers.get("Content-Encoding") and (resp.mimetype or "").startswith(_GZIP_TYPES)):
            if request.path == "/api/library/cache":
                key = (library_version, _cfg_state["mtime"])
                if _gzip_library["key"] != key:
                    _gzip_library.update(key=key, body=gzip.compress(resp.get_data(), 6))
                body = _gzip_library["body"]
            elif request.path.startswith("/web/") and resp.headers.get("ETag"):
                key = (request.path, resp.headers.get("ETag"))
                body = _gzip_assets.get(key)
                if body is None:
                    resp.direct_passthrough = False
                    raw = resp.get_data()
                    body = gzip.compress(raw, 9) if len(raw) > 1024 else None
                    if body is not None:
                        _gzip_assets[key] = body
                        while len(_gzip_assets) > 80: _gzip_assets.popitem(last=False)
                else:
                    src = resp.response
                    if hasattr(src, "close"): src.close()
            else:
                resp.direct_passthrough = False
                raw = resp.get_data()
                body = gzip.compress(raw, 6) if len(raw) > 1024 else None
            if body is not None:
                resp.set_data(body)
                resp.headers["Content-Encoding"] = "gzip"
                resp.vary.add("Accept-Encoding")
                etag = resp.headers.get("ETag")
                if etag and not etag.startswith("W/"): resp.headers["ETag"] = "W/" + etag
    except Exception as ex:
        print(f"[WARN] gzip skipped for {request.path}: {ex}")
    return resp

@app.route("/metrics")
def prometheus_metrics():
    token = cfg().get("metrics_token") or ""
    given = (request.headers.get("Authorization") or "").removeprefix("Bearer ").strip()
    if not token or not hmac.compare_digest(given.encode(), token.encode()): abort(404)
    now = time.time()
    with listeners_lock: active = sum(1 for v in listeners.values() if now - v.get("last_seen", 0) < 300)
    with users_lock: n_users = len(users_data)
    with library_cache_lock: n_tracks, n_artists = len(library_cache_data), len(cached_prebuilt_tree)
    lines = [
        ("axdio_info", "Server version", "gauge", [(f'{{version="{AXDIO_VERSION}"}}', 1)]),
        ("axdio_uptime_seconds", "Seconds since the server started", "gauge", [("", int(now - SERVER_START_TIME))]),
        ("axdio_library_tracks", "Songs in the library", "gauge", [("", n_tracks)]),
        ("axdio_library_artists", "Artists in the library", "gauge", [("", n_artists)]),
        ("axdio_accounts", "Accounts", "gauge", [("", n_users)]),
        ("axdio_listeners_active", "Clients that streamed in the last 5 minutes", "gauge", [("", active)]),
        ("axdio_transcodes_running", "Data saver encodes in progress", "gauge", [("", len(_tc_jobs))]),
        ("axdio_scan_running", "1 while a library scan runs", "gauge", [("", int(SCAN["running"]))]),
        ("axdio_scan_last_timestamp_seconds", "When the last library scan finished", "gauge", [("", int(SCAN["last"] or 0))]),
        ("axdio_scan_duration_seconds", "How long the last library scan took", "gauge", [("", SCAN["took"] or 0)]),
        ("axdio_http_responses_total", "HTTP responses by status class", "counter",
         [(f'{{code="{k}"}}', v) for k, v in sorted(_request_counts.items())]),
    ]
    out = []
    for name, help_text, kind, samples in lines:
        out += [f"# HELP {name} {help_text}", f"# TYPE {name} {kind}"] + [f"{name}{labels} {value}" for labels, value in samples]
    return Response("\n".join(out) + "\n", mimetype="text/plain; version=0.0.4")

@app.route("/api/health")
def api_health():
    # For Docker HEALTHCHECK and uptime monitors: no auth, nothing sensitive.
    return jsonify({"status": "ok", "version": AXDIO_VERSION, "uptime": int(time.time() - SERVER_START_TIME),
                    "tracks": cached_prebuilt_count, "scanning": SCAN["running"]})

PREVIEW_BOTS = ("Twitterbot", "facebookexternalhit", "Discordbot", "Slackbot-LinkExpanding", "TelegramBot", "LinkedInBot",
                "WhatsApp", "Applebot", "redditbot", "Mastodon", "Iframely", "Embedly")

@app.route("/robots.txt")
def robots_txt():
    c = cfg()
    body = "User-agent: *\nDisallow: /admin\nDisallow: /api/\n" if c.get("allow_indexing") else "User-agent: *\nDisallow: /\n"
    if c.get("feature_sharing", True) and not c.get("allow_indexing"):
        body = "".join(f"User-agent: {b}\n" for b in PREVIEW_BOTS) + "Allow: /track/\nAllow: /album/\nAllow: /artist/\nDisallow: /\n\n" + body
    return Response(body, mimetype="text/plain")

# --- Accounts: sign-up and login ---
@app.route("/api/auth/register", methods=["POST"])
def auth_register():
    c = cfg()
    ip = client_ip()
    if login_locked(ip): return jsonify({"error": LOCKED_MSG}), 429
    mode = c.get("registration", "open")
    if mode == "closed":
        return jsonify({"error": "Sign-ups are closed on this server. Ask the admin for an account."}), 403
    data = request.json or {}
    username = (data.get("username") or "").strip().lower()
    password = data.get("password") or ""
    display_name = (data.get("display_name") or username).strip()[:32] or username
    if not USERNAME_RE.match(username):
        return jsonify({"error": "Usernames are 2–32 characters: letters, numbers, dots, dashes or underscores."}), 400
    err = _check_password(password)
    if err: return jsonify({"error": err}), 400
    code = (data.get("invite_code") or "").strip().upper()
    with _invites_lock:
        invites = load_invites()
        inv = invites.get(code) if code else None
        if mode == "invite" and (not inv or invite_state(inv) != "active"):
            return jsonify({"error": "A valid invite code is required to sign up.", "invite_required": True}), 403
        with users_lock:
            if username in users_data: return jsonify({"error": "That username is taken."}), 400
            users_data[username] = _new_user_record(password, display_name)
            token = issue_token(users_data[username])
            users_data[username]["last_login"] = datetime.now().isoformat()
            if inv:
                users_data[username]["invited_with"] = code
            save_users()
            _start_user_session(username)
        if inv and invite_state(inv) == "active":
            inv["uses"] = inv.get("uses", 0) + 1
            inv.setdefault("used_by", []).append(username)
            save_invites(invites)
    activity("register", f"New account{' with invite ' + code if inv else ''}", username)
    plugin_emit("signed_up", user=username, display_name=display_name)
    notify("user_registered", "New account", f"**{display_name}** (`{username}`) signed up on {c.get('site_title', 'Axdio')}.")
    return jsonify({"success": True, "username": username, "display_name": display_name, "token": token})

@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    ip = client_ip()
    if login_locked(ip): return jsonify({"error": LOCKED_MSG}), 429
    data = request.json or {}
    username = (data.get("username") or "").strip().lower()
    password = data.get("password") or ""
    with users_lock:
        rec = users_data.get(username)
        ok = bool(rec) and verify_pw(password, rec.get("password", ""))
        if ok and rec.get("disabled"):
            return jsonify({"error": "This account has been disabled. Contact the server admin."}), 403
        if ok:
            token = issue_token(rec)
            rec["last_login"] = datetime.now().isoformat()
            save_users(username)
            _start_user_session(username)
    if not ok:
        login_failed(ip, username, "app")
        return jsonify({"error": "Invalid username or password"}), 401
    login_succeeded(ip)
    plugin_emit("signed_in", user=username, how="password")
    return jsonify({"success": True, "username": username, "display_name": rec.get("display_name", username),
                    "avatar": rec.get("avatar", ""), "token": token, "is_admin": bool(rec.get("is_admin"))})

# --- Two-factor authentication (TOTP, RFC 6238) for admin sign-in ---
def totp_code(secret, step):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    h = hmac.new(key, step.to_bytes(8, "big"), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return str((int.from_bytes(h[o:o + 4], "big") & 0x7FFFFFFF) % 1000000).zfill(6)

def totp_verify(secret, code, last_step=0):
    """The time step the code belongs to (±30 s allowed), or None. Codes can't be used twice."""
    code = re.sub(r"\s", "", str(code or ""))
    if not re.fullmatch(r"\d{6}", code): return None
    now = int(time.time() // 30)
    for step in (now - 1, now, now + 1):
        if step > (last_step or 0) and hmac.compare_digest(totp_code(secret, step), code): return step
    return None

def admin_totp(who, kind):
    """(secret, last_step) for an admin identity, or (None, 0)."""
    if kind == "builtin":
        t = cfg().get("admin_totp") or {}
    else:
        with users_lock: t = (users_data.get(who) or {}).get("totp") or {}
    return t.get("secret"), t.get("last", 0)

def set_admin_totp(who, kind, data):
    if kind == "builtin":
        cfg_save({"admin_totp": data})
    else:
        with users_lock:
            rec = users_data.get(who)
            if rec is None: return
            if data: rec["totp"] = data
            else: rec.pop("totp", None)
            save_users(who)

def _finish_admin_login(who, kind, ip):
    login_succeeded(ip)
    session.pop("pending_admin", None)
    session["is_admin"] = True
    session["admin_user"] = who
    session["admin_kind"] = kind
    session.permanent = True
    activity("admin_login", "Signed in to the admin panel", who)
    return redirect("/admin")

@app.route("/admin/login", methods=["GET", "POST"])
def admin_login_page():
    c = cfg()
    if not c.get("admin_user") or not c.get("admin_password"):
        return redirect(url_for("admin_setup_page"))
    error = None
    pending = session.get("pending_admin")
    if pending and pending.get("until", 0) < time.time():
        session.pop("pending_admin", None); pending = None
    if request.method == "POST":
        ip = client_ip()
        if login_locked(ip):
            error = LOCKED_MSG
        elif pending:
            secret, last = admin_totp(pending["who"], pending["kind"])
            step = totp_verify(secret, request.form.get("code"), last) if secret else None
            if step:
                set_admin_totp(pending["who"], pending["kind"], {"secret": secret, "last": step})
                return _finish_admin_login(pending["who"], pending["kind"], ip)
            login_failed(ip, pending["who"], "admin 2FA")
            error = "That code didn't work. Codes change every 30 seconds."
        else:
            u, p = request.form.get("username", "").strip(), request.form.get("password", "")
            who = kind = None
            if hmac.compare_digest(u.encode(), str(c.get("admin_user")).encode()) and verify_pw(p, c.get("admin_password")):
                who, kind = u, "builtin"
            else:
                with users_lock:
                    rec = users_data.get(u.lower())
                    if rec and rec.get("is_admin") and not rec.get("disabled") and verify_pw(p, rec.get("password", "")):
                        who, kind = u.lower(), "user"
            if who:
                if admin_totp(who, kind)[0]:
                    session["pending_admin"] = {"who": who, "kind": kind, "until": time.time() + 300}
                    return render_template("admin_login.html", settings=c, error=None, is_setup=False, need_code=True)
                return _finish_admin_login(who, kind, ip)
            login_failed(ip, u, "admin")
            error = "Invalid administrator credentials."
    return render_template("admin_login.html", settings=c, error=error, is_setup=False, need_code=bool(session.get("pending_admin")))

@app.route("/admin/logout")
def admin_logout():
    if session.get("is_admin"): activity("admin_logout", "Signed out of the admin panel", admin_name())
    for k in ("is_admin", "admin_user", "admin_kind", "pending_admin", "totp_setup"): session.pop(k, None)
    return redirect("/")

@app.route("/admin")
@app.route("/admin.html")
def admin_dashboard():
    c = cfg()
    if not c.get("admin_user") or not c.get("admin_password"): return redirect(url_for("admin_setup_page"))
    if not session.get("is_admin"): return redirect(url_for("admin_login_page"))
    resp = send_file(str(SCRIPT_DIR / "web" / "admin" / "index.html"), mimetype="text/html")
    resp.headers["Cache-Control"] = "no-store"
    return resp

# --- Admin API ---
def _json():
    return request.get_json(silent=True) or {}

def _int(v, lo, hi):
    try: return max(lo, min(hi, int(v or 0)))
    except (TypeError, ValueError): return lo

@app.route("/api/admin/v2/me")
def av2_me():
    c = cfg()
    return jsonify({"admin_user": admin_name(), "site_title": c.get("site_title"), "accent_color": c.get("accent_color"),
                    "app_version": AXDIO_VERSION, "credit": AXDIO_CREDIT})

@app.route("/api/admin/v2/config", methods=["GET", "POST"])
def av2_config():
    if request.method == "POST":
        values = _json().get("values") or {}
        updates, errors = {}, {}
        for k, v in values.items():
            f = SCHEMA_FIELDS.get(k)
            if not f: continue
            try: updates[k] = _coerce(f, v)
            except ValueError as ex: errors[k] = str(ex)
        if errors: return jsonify({"error": next(iter(errors.values())), "fields": errors}), 400
        before = cfg()
        changed = [k for k, v in updates.items() if before.get(k) != v]
        cfg_save(updates)
        if changed:
            activity("settings", "Changed " + ", ".join(SCHEMA_FIELDS[k]["label"] for k in changed), admin_name())
        if set(changed) & {"feature_books", "book_folders", "book_genres"}: rebuild_in_memory_tree()   # which songs are books
        return jsonify({"ok": True, "changed": changed, "values": {k: cfg().get(k) for k in SCHEMA_FIELDS}})
    c = cfg()
    return jsonify({"schema": ADMIN_SCHEMA, "values": {k: c.get(k) for k in SCHEMA_FIELDS}})

def _admin_identity():
    who = session.get("admin_user") or cfg().get("admin_user")
    kind = session.get("admin_kind") or ("builtin" if who == cfg().get("admin_user") else "user")
    return who, kind

@app.route("/api/admin/v2/2fa", methods=["GET", "POST"])
def av2_2fa():
    who, kind = _admin_identity()
    if request.method == "POST":
        d = _json()
        action = d.get("action")
        if action == "start":
            secret = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")
            session["totp_setup"] = secret
            label = urllib.parse.quote(f"{cfg().get('site_title', 'Axdio')}:{who}")
            uri = f"otpauth://totp/{label}?secret={secret}&issuer={urllib.parse.quote(cfg().get('site_title', 'Axdio'))}"
            return jsonify({"secret": secret, "uri": uri})
        if action == "confirm":
            secret = session.get("totp_setup")
            step = totp_verify(secret, d.get("code")) if secret else None
            if not step: return jsonify({"error": "That code didn't match. Check the time on your phone and try again."}), 400
            set_admin_totp(who, kind, {"secret": secret, "last": step})
            session.pop("totp_setup", None)
            activity("admin_account", "Turned on two-factor sign-in", who)
        elif action == "disable":
            secret, last = admin_totp(who, kind)
            if not secret or not totp_verify(secret, d.get("code"), last):
                return jsonify({"error": "Enter a current code from your authenticator app to turn this off."}), 400
            set_admin_totp(who, kind, None)
            activity("admin_account", "Turned off two-factor sign-in", who, "warn")
        else:
            return jsonify({"error": "Unknown action."}), 400
    return jsonify({"enabled": bool(admin_totp(who, kind)[0]), "who": who})

@app.route("/api/admin/v2/admin_account", methods=["POST"])
def av2_admin_account():
    d = _json()
    c = cfg()
    if not verify_pw(d.get("current_password") or "", c.get("admin_password")):
        return jsonify({"error": "Your current password is incorrect."}), 400
    updates = {}
    new_user = (d.get("username") or "").strip()
    if new_user and new_user != c.get("admin_user"): updates["admin_user"] = new_user
    new_pw = d.get("new_password") or ""
    if new_pw:
        if len(new_pw) < 8: return jsonify({"error": "Use at least 8 characters for the admin password."}), 400
        updates["admin_password"] = hash_pw(new_pw)
    if not updates: return jsonify({"error": "Nothing to change."}), 400
    cfg_save(updates)
    if "admin_user" in updates and session.get("admin_user") == c.get("admin_user"): session["admin_user"] = updates["admin_user"]
    activity("admin_account", "Changed the admin " + " and ".join(x for x, k in (("username", "admin_user"), ("password", "admin_password")) if k in updates), admin_name())
    return jsonify({"ok": True})

# Uploads: logo (any web image), favicon (PNG/ICO), app icon (PNG, shown on home screens and media notifications).
def _sniff_image(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n": return ".png", "image/png"
    if data[:3] == b"\xff\xd8\xff": return ".jpg", "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP": return ".webp", "image/webp"
    if data[:4] == b"\x00\x00\x01\x00": return ".ico", "image/x-icon"
    head = data[:512].lstrip().lower()
    if head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in data[:2048].lower()): return ".svg", "image/svg+xml"
    return None, None

UPLOAD_KINDS = {
    "logo": {"exts": {".png", ".jpg", ".webp", ".svg"}, "max": 2 * 1024 * 1024},
    "favicon": {"exts": {".png", ".ico"}, "max": 512 * 1024},
    "app_icon": {"exts": {".png"}, "max": 2 * 1024 * 1024},
}

@app.route("/api/admin/v2/upload/<kind>", methods=["POST"])
def av2_upload(kind):
    spec = UPLOAD_KINDS.get(kind)
    if not spec: return jsonify({"error": "Unknown upload."}), 404
    f = request.files.get("file")
    if not f: return jsonify({"error": "No file received."}), 400
    data = f.read(spec["max"] + 1)
    if len(data) > spec["max"]: return jsonify({"error": f"That file is over {spec['max'] // 1024} KB."}), 400
    ext, _ = _sniff_image(data)
    if ext not in spec["exts"]:
        return jsonify({"error": "Use a " + ", ".join(sorted(e.lstrip(".").upper() for e in spec["exts"])) + " file."}), 400
    v = str(int(time.time()))
    if kind == "logo":
        for old in CONFIG_DIR.glob("custom_logo.*"): old.unlink(missing_ok=True)
        (CONFIG_DIR / f"custom_logo{ext}").write_bytes(data)
        cfg_save({"custom_logo_url": "/api/branding/logo?v=" + v})
    elif kind == "favicon":
        FAVICON_FILE.write_bytes(data)
        cfg_save({"custom_favicon_url": "/favicon.ico?v=" + v})
    else:
        PWA_ICON_FILE.write_bytes(data)
        cfg_save({"app_icon_version": v})
    activity("branding", f"Uploaded a new {kind.replace('_', ' ')}", admin_name())
    return jsonify({"ok": True, "url": {"logo": "/api/branding/logo", "favicon": "/favicon.ico", "app_icon": "/api/app-icon"}[kind] + "?v=" + v})

@app.route("/api/admin/v2/upload/<kind>/delete", methods=["POST"])
def av2_upload_delete(kind):
    if kind == "logo":
        for old in CONFIG_DIR.glob("custom_logo.*"): old.unlink(missing_ok=True)
        cfg_save({"custom_logo_url": ""})
    elif kind == "favicon":
        FAVICON_FILE.unlink(missing_ok=True)
        cfg_save({"custom_favicon_url": ""})
    elif kind == "app_icon":
        PWA_ICON_FILE.unlink(missing_ok=True)
        cfg_save({"app_icon_version": ""})
    else: return jsonify({"error": "Unknown upload."}), 404
    activity("branding", f"Removed the custom {kind.replace('_', ' ')}", admin_name())
    return jsonify({"ok": True})

def branding_assets():
    logo = next(iter(sorted(CONFIG_DIR.glob("custom_logo.*"))), None)
    return {"logo": "/api/branding/logo?v=" + str(int(logo.stat().st_mtime)) if logo else "",
            "favicon": "/favicon.ico?v=" + str(int(FAVICON_FILE.stat().st_mtime)) if FAVICON_FILE.exists() else "",
            "app_icon": "/api/app-icon?v=" + str(int(PWA_ICON_FILE.stat().st_mtime)) if PWA_ICON_FILE.exists() else ""}

@app.route("/api/branding/logo")
def serve_custom_logo():
    logo = next(iter(sorted(CONFIG_DIR.glob("custom_logo.*"))), None)
    if not logo: abort(404)
    resp = send_file(str(logo), mimetype=_sniff_image(logo.read_bytes()[:2048])[1] or "application/octet-stream", max_age=86400)
    # An SVG is a document: never let it run scripts on this origin.
    resp.headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:"
    return resp

@app.route("/api/admin/v2/branding")
def av2_branding():
    return jsonify(branding_assets())

# Users
def _user_row(u, rec):
    hist = rec.get("history", [])
    last_played = max((h.get("last_played") or "" for h in hist), default="")
    return {"username": u, "display_name": rec.get("display_name") or u, "avatar": rec.get("avatar", ""),
            "created": rec.get("created", ""), "last_login": rec.get("last_login", ""), "last_played": last_played,
            "is_admin": bool(rec.get("is_admin")), "disabled": bool(rec.get("disabled")), "devices": len(rec.get("tokens", [])),
            "liked": len(rec.get("liked_songs", [])), "playlists": len(rec.get("playlists", {})),
            "plays": sum(h.get("count", 1) for h in hist), "invited_with": rec.get("invited_with", "")}

@app.route("/api/admin/v2/users", methods=["GET", "POST"])
def av2_users():
    if request.method == "POST":
        d = _json()
        username = (d.get("username") or "").strip().lower()
        password = d.get("password") or ""
        if not USERNAME_RE.match(username):
            return jsonify({"error": "Usernames are 2–32 characters: letters, numbers, dots, dashes or underscores."}), 400
        err = _check_password(password)
        if err: return jsonify({"error": err}), 400
        with users_lock:
            if username in users_data: return jsonify({"error": "That username is taken."}), 400
            users_data[username] = _new_user_record(password, (d.get("display_name") or username).strip()[:32], d.get("is_admin"))
            save_users()
            row = _user_row(username, users_data[username])
        activity("user", f"Created account {username}" + (" (admin)" if d.get("is_admin") else ""), admin_name())
        return jsonify({"ok": True, "user": row})
    with users_lock:
        rows = [_user_row(u, rec) for u, rec in users_data.items()]
    rows.sort(key=lambda r: r["created"] or "", reverse=True)
    return jsonify({"users": rows})

@app.route("/api/admin/v2/users/<username>/<action>", methods=["POST"])
def av2_user_action(username, action):
    d = _json()
    me = admin_name()
    if action == "delete" and username != me and username in users_data: social_forget(username)
    with users_lock:
        rec = users_data.get(username)
        if not rec: return jsonify({"error": "No such user."}), 404
        if action == "update":
            changes = []
            if "display_name" in d:
                rec["display_name"] = str(d["display_name"]).strip()[:32] or username; changes.append("renamed")
            if "is_admin" in d:
                if not d["is_admin"] and username == me: return jsonify({"error": "You can't remove your own admin access."}), 400
                rec["is_admin"] = bool(d["is_admin"]); changes.append("admin " + ("granted" if d["is_admin"] else "removed"))
            if "disabled" in d:
                if d["disabled"] and username == me: return jsonify({"error": "You can't disable your own account."}), 400
                rec["disabled"] = bool(d["disabled"]); changes.append("disabled" if d["disabled"] else "enabled")
                if d["disabled"]: _revoke_sessions(rec)
            msg = f"{username}: " + ", ".join(changes)
        elif action == "password":
            pw = d.get("password") or ""
            err = _check_password(pw)
            if err: return jsonify({"error": err}), 400
            rec["password"] = hash_pw(pw)
            _revoke_sessions(rec)
            msg = f"Reset the password for {username} and signed them out everywhere"
        elif action == "signout":
            _revoke_sessions(rec)
            msg = f"Signed {username} out on every device"
        elif action == "remove_avatar":
            drop_avatar_file(rec)
            rec["avatar"] = ""
            msg = f"Removed the profile photo of {username}"
        elif action == "delete":
            if username == me: return jsonify({"error": "You can't delete the account you're signed in with."}), 400
            drop_avatar_file(rec)
            del users_data[username]
            save_users()
            activity("user", f"Deleted account {username}", me, "warn")
            return jsonify({"ok": True})
        else: return jsonify({"error": "Unknown action."}), 404
        save_users()
        row = _user_row(username, rec)
    activity("user", msg, me)
    return jsonify({"ok": True, "user": row})

# Invites
@app.route("/api/admin/v2/invites", methods=["GET", "POST"])
def av2_invites():
    with _invites_lock:
        invites = load_invites()
        if request.method == "POST":
            d = _json()
            code = f"{secrets.token_hex(2)}-{secrets.token_hex(2)}".upper()
            days = _int(d.get("expires_days"), 0, 365)
            invites[code] = {"created": time.time(), "created_by": admin_name(), "note": str(d.get("note") or "")[:80],
                             "max_uses": _int(d.get("max_uses"), 0, 1000),
                             "expires": time.time() + days * 86400 if days else 0, "uses": 0, "used_by": []}
            save_invites(invites)
            activity("invite", f"Created invite {code}" + (f" ({invites[code]['note']})" if invites[code]["note"] else ""), admin_name())
        base = base_url()
        rows = [{**inv, "code": code, "state": invite_state(inv), "link": f"{base}/?invite={code}"} for code, inv in invites.items()]
    rows.sort(key=lambda r: r.get("created", 0), reverse=True)
    return jsonify({"invites": rows, "registration": cfg().get("registration", "open")})

@app.route("/api/admin/v2/invites/<code>/revoke", methods=["POST"])
def av2_invite_revoke(code):
    with _invites_lock:
        invites = load_invites()
        if code not in invites: return jsonify({"error": "No such invite."}), 404
        if invites[code].get("uses"): invites[code]["revoked"] = True
        else: del invites[code]
        save_invites(invites)
    activity("invite", f"Revoked invite {code}", admin_name())
    return jsonify({"ok": True})

# Overview, system, activity and logs
def _dir_size(path):
    total, count = 0, 0
    try:
        for e in os.scandir(path):
            try:
                if e.is_file(follow_symlinks=False): total += e.stat().st_size; count += 1
                elif e.is_dir(follow_symlinks=False):
                    t, c = _dir_size(e.path); total += t; count += c
            except OSError: pass
    except OSError: pass
    return total, count

_ffmpeg_version = []
def ffmpeg_version():
    if not _ffmpeg_version:
        try:
            out = subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True, timeout=5).stdout
            _ffmpeg_version.append(out.split("\n")[0].replace("ffmpeg version ", "").split(" ")[0])
        except Exception: _ffmpeg_version.append("")
    return _ffmpeg_version[0]

def _pkg_version(name):
    try: return importlib.metadata.version(name)
    except Exception: return ""

def _system_stats():
    mem_used = mem_total = 0
    try:
        with open("/proc/meminfo") as f:
            mi = {l.split(":")[0]: int(l.split(":")[1].split()[0]) for l in f if ":" in l}
        mem_total = mi.get("MemTotal", 0) // 1024
        mem_used = max(0, mem_total - mi.get("MemAvailable", 0) // 1024)
    except Exception: pass
    try:
        with open("/proc/loadavg") as f: load = [float(x) for x in f.read().split()[:3]]
    except Exception: load = [0, 0, 0]
    disks = {}
    for name, path in (("music", config.get("music_dir") or get_real_music_dir()), ("config", str(CONFIG_DIR))):
        try:
            u = shutil.disk_usage(path)
            disks[name] = {"path": path, "total": u.total, "used": u.used, "free": u.free}
        except Exception: pass
    return {"uptime": int(time.time() - SERVER_START_TIME), "load": load, "cpus": os.cpu_count() or 1,
            "mem_used_mb": mem_used, "mem_total_mb": mem_total, "disks": disks}

_overview_cache = {"t": 0, "caches": {}}

@app.route("/api/admin/v2/overview")
def av2_overview():
    with library_cache_lock:
        rels = list(library_cache_data.keys())
        tree = cached_prebuilt_tree
        formats = collections.Counter(Path(r).suffix.lower().lstrip(".") or "other" for r in rels)
        n_albums = sum(len(a.get("albums", [])) for a in tree)
        missing_art = sum(1 for v in library_cache_data.values() if isinstance(v, dict) and not v.get("has_cover"))
    plays, by_user = collections.Counter(), []
    with users_lock:
        n_users = len(users_data)
        n_admins = sum(1 for r in users_data.values() if r.get("is_admin"))
        for u, rec in users_data.items():
            total = 0
            for h in rec.get("history", []):
                c = h.get("count", 1); total += c
                if h.get("rel_path"): plays[h["rel_path"]] += c
            by_user.append({"username": u, "display_name": rec.get("display_name") or u, "plays": total})
    top_tracks = []
    with library_cache_lock:
        for rel, n in plays.most_common(8):
            meta = library_cache_data.get(rel) or {}
            top_tracks.append({"rel_path": rel, "plays": n, "title": meta.get("title") or Path(rel).stem, "artist": meta.get("artist") or ""})
    by_user.sort(key=lambda x: x["plays"], reverse=True)
    now = time.time()
    if now - _overview_cache["t"] > 120:
        _overview_cache["caches"] = {k: _dir_size(str(p)) for k, p in (("covers", COVERS_CACHE_DIR), ("lyrics", LYRICS_CACHE_DIR), ("quarantine", QUARANTINE_DIR),
                                                                          ("starts", START_DIR))}
        _overview_cache["t"] = now
    listening = []
    with listeners_lock:
        for v in list(listeners.values()):
            if now - v.get("last_seen", 0) < 300: listening.append(v)
    with _invites_lock:
        active_invites = sum(1 for inv in load_invites().values() if invite_state(inv) == "active")
    return jsonify({
        "library": {"tracks": len(rels), "artists": len(tree), "albums": n_albums, "formats": dict(formats.most_common()),
                    "missing_art": missing_art, "music_dir": config.get("music_dir") or get_real_music_dir()},
        "users": {"total": n_users, "admins": n_admins, "invites": active_invites, "top": by_user[:6]},
        "top_tracks": top_tracks, "listening": listening,
        "caches": {k: {"bytes": v[0], "files": v[1]} for k, v in _overview_cache["caches"].items()},
        "storage": {"low": STORAGE["low"], "free": STORAGE["free"], "total": STORAGE["total"], "min_free": STORAGE_MIN_FREE},
        "system": _system_stats(),
        "social": social_stats(),
        "activity": list(_activity)[-8:][::-1],
        "scan": dict(SCAN),
        "settings": {k: cfg().get(k) for k in ("registration", "require_login", "maintenance_mode", "force_ssl")},
    })

@app.route("/api/admin/v2/system")
def av2_system():
    c = cfg()
    return jsonify({
        "app_version": AXDIO_VERSION, "python": platform.python_version(), "platform": platform.platform(),
        "flask": _pkg_version("flask"), "plugins": {**{r.get("name") or q: r.get("version") for q, r in installed_plugins().items()},
                                                    **{p["name"]: v for p in PLUGIN_CATALOG.values() if (v := plugin_versions().get(_norm_dist(p["package"])))}},
        "mutagen": _pkg_version("mutagen"), "ffmpeg": ffmpeg_version(), "music_dir": config.get("music_dir") or get_real_music_dir(),
        "config_dir": str(CONFIG_DIR), "secret_key_source": "environment" if os.environ.get("FLASK_SECRET_KEY") else "config/secret_key",
        "credit": AXDIO_CREDIT, "restart_available": "gunicorn" in sys.modules, "server": "gunicorn" if "gunicorn" in sys.modules else "development server",
        **_system_stats(),
    })

@app.route("/api/admin/v2/system/restart", methods=["POST"])
def av2_restart():
    # Gunicorn reloads its worker on SIGHUP: settings and code changes are picked up, the site stays up.
    if "gunicorn" not in sys.modules:
        return jsonify({"error": "Restart the container to apply changes (this server isn't running under gunicorn)."}), 400
    activity("system", "Restarted the server", admin_name(), "warn")
    threading.Timer(0.5, lambda: os.kill(os.getppid(), signal.SIGHUP)).start()
    return jsonify({"ok": True})

@app.route("/api/admin/v2/activity")
def av2_activity():
    kind = request.args.get("kind", "")
    items = [e for e in _activity if not kind or e.get("kind") == kind]
    return jsonify({"items": items[-500:][::-1]})

@app.route("/api/admin/v2/logs")
def av2_logs():
    since = int(request.args.get("since") or 0)
    with _log_lock:
        lines = [{"n": n, "t": t, "line": l} for n, t, l in _log_lines if n > since]
    return jsonify({"lines": lines[-1000:], "last": _log_seq[0]})

# Library & maintenance actions
@app.route("/api/admin/v2/library/scan", methods=["POST"])
def av2_library_scan():
    if SCAN["running"]: return jsonify({"ok": True, "running": True})
    _scan_now.set()
    activity("library", "Started a library scan", admin_name())
    return jsonify({"ok": True})

@app.route("/api/admin/v2/library/refresh", methods=["POST"])
def av2_library_refresh():
    rebuild_in_memory_tree()
    activity("library", "Rebuilt the library index", admin_name())
    return jsonify({"ok": True, "version": library_version})

@app.route("/api/admin/v2/cache/lyrics/clear", methods=["POST"])
def av2_clear_lyrics():
    n = 0
    for p in LYRICS_CACHE_DIR.glob("*.json"):
        try: p.unlink(); n += 1
        except OSError: pass
    _overview_cache["t"] = 0
    activity("maintenance", f"Cleared {n} cached lyrics", admin_name())
    return jsonify({"ok": True, "removed": n})

@app.route("/api/admin/v2/notify/test", methods=["POST"])
def av2_notify_test():
    c = cfg()
    if not c.get("discord_webhook") and not c.get("webhook_url"):
        return jsonify({"error": "Add a Discord or generic webhook URL first, then save."}), 400
    res = notify("test", "Test notification", f"Notifications from {c.get('site_title', 'Axdio')} are working.", wait=True)
    failed = [k for k, ok in res.items() if not ok]
    if failed: return jsonify({"error": "Couldn't reach: " + ", ".join(failed), "result": res}), 502
    return jsonify({"ok": True, "result": res})

# Backup & restore (settings, accounts with their likes/playlists/history, invites)
BACKUP_DIR = CONFIG_DIR / "backups"
BACKUP_NAME_RE = re.compile(r"^axdio-backup-\d{8}-\d{6}(-manual)?\.json\.gz$")

def backup_payload():
    with users_lock: users = json.loads(json.dumps(users_data))
    return {"format": "axdio-backup", "version": 2, "app_version": AXDIO_VERSION, "exported_at": datetime.now().isoformat(),
            "settings": dict(_cfg_state["raw"] or cfg()), "users": users, "invites": load_invites(), "shared_playlists": _pl_rows(),
            "radio_stations": radio_shared()}

def write_backup(manual=False):
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    name = f"axdio-backup-{time.strftime('%Y%m%d-%H%M%S')}{'-manual' if manual else ''}.json.gz"
    tmp = BACKUP_DIR / (name + ".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f: json.dump(backup_payload(), f)
    os.chmod(tmp, 0o600)
    tmp.rename(BACKUP_DIR / name)
    keep = int(cfg().get("backup_keep") or 7)
    autos = sorted(p for p in BACKUP_DIR.glob("axdio-backup-*.json.gz") if not p.name.endswith("-manual.json.gz"))
    for old in autos[:-keep]: old.unlink(missing_ok=True)
    return name

def list_backups():
    if not BACKUP_DIR.is_dir(): return []
    out = []
    for p in sorted(BACKUP_DIR.glob("axdio-backup-*.json.gz"), reverse=True):
        st = p.stat()
        out.append({"name": p.name, "size": st.st_size, "time": st.st_mtime, "manual": p.name.endswith("-manual.json.gz")})
    return out

def backup_scheduler():
    time.sleep(120)
    while True:
        try:
            every = {"daily": 86400, "weekly": 7 * 86400}.get(cfg().get("backup_schedule", "daily"))
            if every:
                autos = [b for b in list_backups() if not b["manual"]]
                if not autos or time.time() - autos[0]["time"] >= every - 300:
                    name = write_backup()
                    print(f"[INFO] Automatic backup saved: {name}")
        except Exception as ex:
            print(f"[ERROR] Automatic backup failed: {ex}")
        time.sleep(600)

@app.route("/api/admin/v2/backup")
def av2_backup():
    activity("backup", "Downloaded a backup", admin_name())
    name = re.sub(r"[^a-z0-9]+", "-", str(cfg().get("site_title") or "axdio").lower()).strip("-") or "axdio"
    return Response(json.dumps(backup_payload(), indent=2), mimetype="application/json",
                    headers={"Content-Disposition": f"attachment; filename={name}-backup-{time.strftime('%Y%m%d')}.json"})

@app.route("/api/admin/v2/backups", methods=["GET", "POST"])
def av2_backups():
    if request.method == "POST":
        name = write_backup(manual=True)
        activity("backup", f"Saved backup {name}", admin_name())
    return jsonify({"backups": list_backups(), "dir": str(BACKUP_DIR)})

@app.route("/api/admin/v2/backups/<name>", methods=["GET", "DELETE"])
def av2_backup_file(name):
    if not BACKUP_NAME_RE.match(name) or not (BACKUP_DIR / name).is_file(): return jsonify({"error": "No such backup."}), 404
    if request.method == "DELETE":
        (BACKUP_DIR / name).unlink()
        activity("backup", f"Deleted backup {name}", admin_name())
        return jsonify({"ok": True})
    return send_file(str(BACKUP_DIR / name), mimetype="application/gzip", as_attachment=True, download_name=name)

@app.route("/api/admin/v2/backups/<name>/restore", methods=["POST"])
def av2_backup_restore(name):
    if not BACKUP_NAME_RE.match(name) or not (BACKUP_DIR / name).is_file(): return jsonify({"error": "No such backup."}), 404
    with gzip.open(BACKUP_DIR / name, "rt", encoding="utf-8") as f: data = json.load(f)
    return restore_backup(data, request.args.get("parts", "settings,users,invites").split(","), name)

@app.route("/api/admin/v2/restore", methods=["POST"])
def av2_restore():
    return restore_backup(_json(), request.args.get("parts", "settings,users,invites").split(","), "an uploaded file")

def restore_backup(d, parts, source):
    if d.get("format") != "axdio-backup" and not ("settings" in d and "users" in d):
        return jsonify({"error": "That file isn't an Axdio backup."}), 400
    done = []
    if "settings" in parts and isinstance(d.get("settings"), dict):
        cfg_save(d["settings"]); done.append("settings")
        if isinstance(d.get("radio_stations"), list):
            radio_save_shared([s for s in d["radio_stations"] if isinstance(s, dict) and RADIO_ID_RE.match(str(s.get("id") or "")) and s.get("url")])
            done.append(f"{len(d['radio_stations'])} radio stations")
    if "users" in parts and isinstance(d.get("users"), dict):
        with users_lock:
            users_data.clear(); users_data.update({u: _normalize_user(u, r) for u, r in d["users"].items() if isinstance(r, dict)})
            save_users()
        load_users(); done.append(f"{len(d['users'])} accounts")
        if isinstance(d.get("shared_playlists"), list):
            with SOCIAL_LOCK, _db_lock:
                db().execute("DELETE FROM shared_playlists")
                for pl in d["shared_playlists"]:
                    if isinstance(pl, dict) and PL_ID_RE.match(str(pl.get("id") or "")):
                        db().execute("INSERT INTO shared_playlists (id, data, updated) VALUES (?, ?, ?)", (pl["id"], json.dumps(pl), pl.get("updated") or time.time()))
            done.append(f"{len(d['shared_playlists'])} collaborative playlists")
    if "invites" in parts and isinstance(d.get("invites"), dict):
        with _invites_lock: save_invites(d["invites"])
        done.append("invites")
    activity("restore", "Restored " + ", ".join(done) + " from " + source, admin_name(), "warn")
    return jsonify({"ok": True, "restored": done})

# ============================================================
# SUBSONIC / OPENSUBSONIC API
# ============================================================
# Lets existing music apps (Symfonium, Feishin, DSub, Substreamer, play:Sub, Tempo, …) use this
# server at /rest/<method>[.view], answering in XML or JSON (f=json), Subsonic API 1.16.1 plus
# the OpenSubsonic formPost and songLyrics extensions.
#
# Sign-in: the account's username plus an app password made in the web app's Settings. Subsonic
# token auth (t = md5(password + s)) needs a password the server can read back, which the real
# password hash can't provide, so app passwords are stored encrypted with the server's secret key.
# Plain "p=" sign-in also accepts the real account password.
# Starring a song is the same as liking it in the web app; albums and artists have their own stars.
import xml.etree.ElementTree as ET

SUBSONIC_API_VERSION = "1.16.1"
SS_IGNORED_ARTICLES = "The El La Los Las Le Les"
_SS = {"version": None}
_ss_auth_cache = {}

class SSError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message

def _method():
    """The API method being called, lower-cased and without ".view"."""
    m = request.path.rsplit("/", 1)[-1].lower()
    return m[:-5] if m.endswith(".view") else m

def _sid(prefix, text):
    return prefix + hashlib.md5(text.encode("utf-8")).hexdigest()[:20]

def ss_library():
    """ID maps for the API, rebuilt whenever the library index changes."""
    if _SS["version"] == library_version and _SS.get("tree") is cached_prebuilt_tree: return _SS
    with library_cache_lock:
        tree, version = cached_prebuilt_tree, library_version
    artists, albums, songs, by_rel = {}, {}, {}, {}
    for a in tree:
        arid = _sid("ar-", a["artist"].lower())
        ar = artists.setdefault(arid, {"id": arid, "name": a["artist"], "albums": []})
        for alb in a["albums"]:
            alid = _sid("al-", a["artist"].lower() + "\x00" + alb["name"].lower())
            al = albums.get(alid) or {"id": alid, "name": alb["name"], "artist": a["artist"], "artistId": arid,
                                      "songs": [], "cover": None, "created": 0, "duration": 0}
            for t in alb["tracks"]:
                sid = _sid("tr-", t["rel_path"])
                songs[sid] = {"t": t, "albumId": alid, "artistId": arid}
                by_rel[t["rel_path"]] = sid
                al["songs"].append(sid)
                if not al["cover"] and t.get("has_cover"): al["cover"] = sid
                al["created"] = max(al["created"], t.get("mtime") or 0)
                al["duration"] += int(t.get("duration") or 0)
            if not al["cover"] and al["songs"]: al["cover"] = al["songs"][0]
            if alid not in albums:
                albums[alid] = al
                ar["albums"].append(alid)
    _SS.update(version=version, tree=tree, artists=artists, albums=albums, songs=songs, by_rel=by_rel)
    return _SS

@functools.lru_cache(maxsize=65536)
def _iso(ts):
    return datetime.utcfromtimestamp(ts).strftime("%Y-%m-%dT%H:%M:%S.000Z") if ts else None

def _p(name, default=None):
    v = request.values.get(name)
    return default if v is None else v

def _pint(name, default, lo=0, hi=10000):
    try: return max(lo, min(hi, int(request.values.get(name, default))))
    except (TypeError, ValueError): return default

def _need(name):
    v = request.values.get(name)
    if v in (None, ""): raise SSError(10, f"Required parameter is missing: {name}")
    return v

def ss_user_ctx(username):
    with users_lock:
        rec = users_data.get(username) or {}
        star = rec.get("subsonic_starred") or {}
        return {"username": username, "liked": set(rec.get("liked_songs", [])),
                "plays": {h.get("rel_path"): h.get("count", 1) for h in rec.get("history", [])},
                "albums": set(star.get("albums", [])), "artists": set(star.get("artists", [])),
                "admin": bool(rec.get("is_admin")),
                "marks": {r: e.get("pos", 0) for r, e in (rec.get("book_progress") or {}).items() if e.get("pos") and not e.get("done")}}

def ss_song(sid, lib, ctx):
    e = lib["songs"][sid]; t = e["t"]; al = lib["albums"][e["albumId"]]
    rel = t["rel_path"]; ext = os.path.splitext(rel.rsplit("/", 1)[-1])[1].lower()
    out = {"id": sid, "parent": e["albumId"], "isDir": False, "title": t.get("title") or _stem(rel),
           "album": al["name"], "artist": t.get("display_artist") or t.get("artist") or al["artist"],
           "coverArt": sid if t.get("has_cover") else al["cover"], "contentType": AUDIO_TYPES.get(ext, "audio/mpeg"),
           "suffix": ext.lstrip("."), "path": rel, "albumId": e["albumId"], "artistId": e["artistId"],
           "type": "music", "mediaType": "song", "isVideo": False}
    m = re.match(r"\d+", str(t.get("track_number") or ""))
    if m: out["track"] = int(m.group())
    if t.get("duration"): out["duration"] = int(round(t["duration"]))
    if t.get("mtime"): out["created"] = _iso(t["mtime"])
    g = _ss_genres(t)
    if g: out["genre"] = g[0]
    y = _ss_year(t)
    if y: out["year"] = y
    if rel in ctx["liked"]: out["starred"] = _iso(t.get("mtime") or time.time())
    if ctx["plays"].get(rel): out["playCount"] = ctx["plays"][rel]
    if t.get("book"): out["type"] = "audiobook"
    if ctx.get("marks", {}).get(rel): out["bookmarkPosition"] = int(ctx["marks"][rel] * 1000)
    return out

def ss_album(alid, lib, ctx, songs=False):
    al = lib["albums"][alid]
    out = {"id": alid, "parent": al["artistId"], "isDir": True, "name": al["name"], "title": al["name"], "album": al["name"],
           "artist": al["artist"], "artistId": al["artistId"], "coverArt": al["cover"], "songCount": len(al["songs"]),
           "duration": al["duration"], "created": _iso(al["created"]),
           "playCount": sum(ctx["plays"].get(lib["songs"][s]["t"]["rel_path"], 0) for s in al["songs"])}
    genre, year = _ss_album_tags(alid, lib)
    if genre: out["genre"] = genre
    if year: out["year"] = year
    if alid in ctx["albums"]: out["starred"] = _iso(al["created"] or time.time())
    if songs: out["song"] = [ss_song(s, lib, ctx) for s in al["songs"]]
    return out

def ss_artist(arid, lib, ctx, albums=False):
    ar = lib["artists"][arid]
    out = {"id": arid, "name": ar["name"], "albumCount": len(ar["albums"]),
           "coverArt": lib["albums"][ar["albums"][0]]["cover"] if ar["albums"] else None}
    if arid in ctx["artists"]: out["starred"] = _iso(time.time())
    if albums: out["album"] = [ss_album(a, lib, ctx) for a in ar["albums"]]
    return out

def _xml_attr(v):
    return "true" if v is True else "false" if v is False else str(v)

def _to_xml(parent, key, val):
    if isinstance(val, list):
        for v in val: _to_xml(parent, key, v)
    elif isinstance(val, dict):
        el = ET.SubElement(parent, key)
        for k, v in val.items():
            if v is None: continue
            if isinstance(v, (dict, list)): _to_xml(el, k, v)
            elif k == "value": el.text = str(v)
            else: el.set(k, _xml_attr(v))
    elif val is not None:
        ET.SubElement(parent, key).text = str(val)

def ss_response(payload=None, status="ok"):
    body = {"status": status, "version": SUBSONIC_API_VERSION, "type": "axdio", "serverVersion": AXDIO_VERSION,
            "openSubsonic": True, **(payload or {})}
    fmt = request.values.get("f", "xml")
    if fmt in ("json", "jsonp"):
        data = json.dumps({"subsonic-response": body}, ensure_ascii=False)
        cb = request.values.get("callback", "")
        if fmt == "jsonp" and re.fullmatch(r"[A-Za-z_$][\w$.]{0,60}", cb):
            return Response(f"{cb}({data});", mimetype="application/javascript")
        return Response(data, mimetype="application/json")
    root = ET.Element("subsonic-response", {"xmlns": "http://subsonic.org/restapi"})
    for k, v in body.items():
        if isinstance(v, (dict, list)): _to_xml(root, k, v)
        elif v is not None: root.set(k, _xml_attr(v))
    return Response(b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="utf-8"), mimetype="text/xml")

def ss_error(code, message):
    return ss_response({"error": {"code": code, "message": message}}, "failed")

# --- App passwords ---
def _ss_keystream(salt, n):
    key = str(app.secret_key).encode()
    out, i = b"", 0
    while len(out) < n:
        out += hmac.new(key, salt + i.to_bytes(4, "big"), hashlib.sha256).digest(); i += 1
    return out[:n]

def app_password_create(rec):
    pw = secrets.token_urlsafe(18)
    salt = secrets.token_bytes(16)
    enc = bytes(a ^ b for a, b in zip(pw.encode(), _ss_keystream(salt, len(pw))))
    rec["subsonic"] = {"salt": base64.b64encode(salt).decode(), "enc": base64.b64encode(enc).decode(), "created": time.time()}
    _ss_auth_cache.clear()
    return pw

def app_password_get(rec):
    s = rec.get("subsonic") or {}
    try:
        salt, enc = base64.b64decode(s["salt"]), base64.b64decode(s["enc"])
        return bytes(a ^ b for a, b in zip(enc, _ss_keystream(salt, len(enc)))).decode()
    except Exception: return None

def ss_auth():
    c = cfg()
    if not c.get("feature_subsonic", True): raise SSError(50, "The Subsonic API is turned off on this server.")
    username = (request.values.get("u") or "").strip().lower()
    if not username: raise SSError(10, "Required parameter is missing: u")
    ip = client_ip()
    if login_locked(ip): raise SSError(40, LOCKED_MSG)
    t, salt, p = request.values.get("t"), request.values.get("s"), request.values.get("p")
    if not ((t and salt) or p is not None): raise SSError(10, "Required parameter is missing: p, or t and s")
    ok = False
    with users_lock:
        rec = users_data.get(username)
        if rec and not rec.get("disabled"):
            app_pw = app_password_get(rec)
            if t and salt:
                if not app_pw: raise SSError(41, "Create an app password in the web app's Settings, then sign in with it.")
                ok = hmac.compare_digest(hashlib.md5((app_pw + salt).encode()).hexdigest(), t.lower())
            else:
                if p.startswith("enc:"):
                    try: p = bytes.fromhex(p[4:]).decode()
                    except ValueError: p = ""
                key = (username, hashlib.sha256(p.encode()).hexdigest(), rec.get("password"))
                if app_pw and hmac.compare_digest(p, app_pw): ok = True
                elif _ss_auth_cache.get(key, 0) > time.time(): ok = True
                elif verify_pw(p, rec.get("password", "")):
                    ok = True
                    _ss_auth_cache[key] = time.time() + 600   # pbkdf2 is slow; apps call the API constantly
    if not ok:
        login_failed(ip, username, "app")
        raise SSError(40, "Wrong username or password.")
    if c.get("maintenance_mode") and not (users_data.get(username) or {}).get("is_admin"):
        raise SSError(0, "The server is under maintenance.")
    return username

SS_HANDLERS = {}
def ss(*names, auth=True):
    def deco(fn):
        for n in names: SS_HANDLERS[n.lower()] = (fn, auth)
        return fn
    return deco

@app.route("/rest/<path:method>", methods=["GET", "POST"])
def subsonic_api(method):
    name = _method()
    h = SS_HANDLERS.get(name)
    if not h: return ss_error(0, f"Not supported: {method}")
    fn, need_auth = h
    try:
        user = ss_auth() if need_auth else None
        g.ss_user = user                 # so a library source's ready() knows who's asking
        return fn(user)
    except SSError as ex:
        return ss_error(ex.code, ex.message)
    except Exception as ex:
        print(f"[ERROR] Subsonic {name}: {ex}")
        return ss_error(0, "Something went wrong on the server.")

def _lookup(kind, sid):
    lib = ss_library()
    table = {"song": lib["songs"], "album": lib["albums"], "artist": lib["artists"]}[kind]
    if sid not in table: raise SSError(70, f"{kind.capitalize()} not found.")
    return lib

def _index_letter(name):
    n = name
    for art in SS_IGNORED_ARTICLES.split():
        if n.lower().startswith(art.lower() + " "): n = n[len(art) + 1:]; break
    c = (n[:1] or "#").upper()
    return c if c.isalpha() else "#"

def _artist_index(lib, ctx):
    groups = {}
    for arid, ar in sorted(lib["artists"].items(), key=lambda kv: kv[1]["name"].lower()):
        groups.setdefault(_index_letter(ar["name"]), []).append(ss_artist(arid, lib, ctx))
    return [{"name": k, "artist": groups[k]} for k in sorted(groups)]

# --- System ---
@ss("ping")
def ss_ping(user): return ss_response()

@ss("getLicense")
def ss_license(user): return ss_response({"license": {"valid": True, "email": "", "licenseExpires": "2099-12-31T00:00:00.000Z"}})

@ss("getOpenSubsonicExtensions", auth=False)
def ss_extensions(user):
    return ss_response({"openSubsonicExtensions": [{"name": "formPost", "versions": [1]}, {"name": "songLyrics", "versions": [1]}]})

@ss("getMusicFolders")
def ss_folders(user): return ss_response({"musicFolders": {"musicFolder": [{"id": 1, "name": cfg().get("site_title", "Music")}]}})

@ss("getScanStatus")
def ss_scan_status(user): return ss_response({"scanStatus": {"scanning": SCAN["running"], "count": SCAN["files"] or cached_prebuilt_count}})

@ss("startScan")
def ss_start_scan(user):
    if not ss_user_ctx(user)["admin"]: raise SSError(50, "Only admins can start a scan.")
    _scan_now.set()
    return ss_response({"scanStatus": {"scanning": True, "count": SCAN["files"]}})

@ss("getUser")
def ss_get_user(user):
    who = (_p("username") or user).lower()
    ctx = ss_user_ctx(user)
    if who != user and not ctx["admin"]: raise SSError(50, "You can only look up your own account.")
    if who not in users_data: raise SSError(70, "User not found.")
    is_admin = bool(users_data[who].get("is_admin"))
    return ss_response({"user": {"username": who, "email": "", "scrobblingEnabled": True, "adminRole": is_admin, "settingsRole": True,
                                 "downloadRole": bool(cfg().get("feature_offline", True)), "uploadRole": False, "playlistRole": True,
                                 "coverArtRole": False, "commentRole": False, "podcastRole": False, "streamRole": True, "jukeboxRole": False,
                                 "shareRole": False, "videoConversionRole": False, "folder": [1]}})

# --- Browsing ---
@ss("getIndexes")
def ss_indexes(user):
    lib = ss_library()
    return ss_response({"indexes": {"lastModified": int(library_version), "ignoredArticles": SS_IGNORED_ARTICLES,
                                    "index": _artist_index(lib, ss_user_ctx(user))}})

@ss("getArtists")
def ss_artists(user):
    lib = ss_library()
    return ss_response({"artists": {"ignoredArticles": SS_IGNORED_ARTICLES, "index": _artist_index(lib, ss_user_ctx(user))}})

@ss("getArtist")
def ss_get_artist(user):
    sid = _need("id"); lib = _lookup("artist", sid)
    return ss_response({"artist": ss_artist(sid, lib, ss_user_ctx(user), albums=True)})

@ss("getAlbum")
def ss_get_album(user):
    sid = _need("id"); lib = _lookup("album", sid)
    return ss_response({"album": ss_album(sid, lib, ss_user_ctx(user), songs=True)})

@ss("getSong")
def ss_get_song(user):
    sid = _need("id"); lib = _lookup("song", sid)
    return ss_response({"song": ss_song(sid, lib, ss_user_ctx(user))})

@ss("getMusicDirectory")
def ss_directory(user):
    sid = _need("id"); lib = ss_library(); ctx = ss_user_ctx(user)
    if sid in lib["artists"]:
        ar = lib["artists"][sid]
        return ss_response({"directory": {"id": sid, "name": ar["name"], "child": [ss_album(a, lib, ctx) for a in ar["albums"]]}})
    if sid in lib["albums"]:
        al = lib["albums"][sid]
        return ss_response({"directory": {"id": sid, "parent": al["artistId"], "name": al["name"],
                                          "child": [ss_song(s, lib, ctx) for s in al["songs"]]}})
    raise SSError(70, "Folder not found.")

@functools.lru_cache(maxsize=8192)
def _ss_genre_split(s):
    return tuple(g.strip() for g in re.split(r"[;,/|]", s) if g.strip())

def _ss_genres(t):
    s = t.get("genre") or ""
    return _ss_genre_split(s) if isinstance(s, str) else ()

def _ss_genre_index(lib):
    """Genre -> songs and album ids, worked out once per library version (lib is the _SS maps)."""
    songs = lib["songs"]; got = lib.get("genre_index")
    if got and got[0] is songs: return got[1]
    by_genre, names, albums = {}, Counter(), {}
    for sid, e in songs.items():
        for g in _ss_genres(e["t"]):
            names[g] += 1; albums.setdefault(g, set()).add(e["albumId"])
        for g in {g.lower() for g in _ss_genres(e["t"])}:
            by_genre.setdefault(g, []).append(sid)
    idx = {"songs": by_genre, "list": [{"value": g, "songCount": n, "albumCount": len(albums[g])} for g, n in names.most_common()]}
    lib["genre_index"] = (songs, idx)
    return idx

def _ss_year(t):
    y = (t.get("date") or "")[:4]
    return int(y) if y.isdigit() else None

def _ss_album_tags(alid, lib):
    """An album's genre (its songs' most common) and year (its earliest song's)."""
    ts = [lib["songs"][s]["t"] for s in lib["albums"][alid]["songs"]]
    g = Counter(x for t in ts for x in _ss_genres(t)).most_common(1)
    years = [y for y in map(_ss_year, ts) if y]
    return (g[0][0] if g else None), (min(years) if years else None)

@ss("getGenres")
def ss_genres(user):
    return ss_response({"genres": {"genre": [dict(g) for g in _ss_genre_index(ss_library())["list"]]}})

@ss("getArtistInfo", "getArtistInfo2")
def ss_artist_info(user):
    key = "artistInfo2" if _method().endswith("2") else "artistInfo"
    return ss_response({key: {}})

@ss("getAlbumInfo", "getAlbumInfo2")
def ss_album_info(user): return ss_response({"albumInfo": {}})

def _songs_for(sid, lib):
    if sid in lib["songs"]: return [sid], lib["songs"][sid]["artistId"]
    if sid in lib["albums"]: return list(lib["albums"][sid]["songs"]), lib["albums"][sid]["artistId"]
    if sid in lib["artists"]: return [s for a in lib["artists"][sid]["albums"] for s in lib["albums"][a]["songs"]], sid
    raise SSError(70, "Not found.")

@ss("getSimilarSongs", "getSimilarSongs2")
def ss_similar(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    seed, arid = _songs_for(_need("id"), lib)
    pool = [s for a in lib["artists"][arid]["albums"] for s in lib["albums"][a]["songs"] if s not in seed]
    random.shuffle(pool)
    pool += random.sample(list(lib["songs"]), min(len(lib["songs"]), 50))
    count = _pint("count", 50, 1, 500)
    out, seen = [], set(seed)
    for s in pool:
        if s not in seen: seen.add(s); out.append(ss_song(s, lib, ctx))
        if len(out) >= count: break
    key = "similarSongs2" if _method().endswith("2") else "similarSongs"
    return ss_response({key: {"song": out}})

@ss("getTopSongs")
def ss_top_songs(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    name = _need("artist").lower()
    arid = next((a for a, ar in lib["artists"].items() if ar["name"].lower() == name), None)
    if not arid: return ss_response({"topSongs": {"song": []}})
    plays = collections.Counter()
    with users_lock:
        for rec in users_data.values():
            for h in rec.get("history", []): plays[h.get("rel_path")] += h.get("count", 1)
    songs = [s for a in lib["artists"][arid]["albums"] for s in lib["albums"][a]["songs"]]
    songs.sort(key=lambda s: -plays.get(lib["songs"][s]["t"]["rel_path"], 0))
    return ss_response({"topSongs": {"song": [ss_song(s, lib, ctx) for s in songs[:_pint("count", 50, 1, 500)]]}})

# --- Lists ---
@ss("getAlbumList", "getAlbumList2")
def ss_album_list(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    kind = _need("type")
    size, offset = _pint("size", 10, 1, 500), _pint("offset", 0, 0, 10 ** 6)
    ids = list(lib["albums"])
    if kind == "random": random.shuffle(ids)
    elif kind == "newest": ids.sort(key=lambda a: -lib["albums"][a]["created"])
    elif kind in ("frequent", "highest"):
        ids = [a for a in ids if ss_album(a, lib, ctx)["playCount"]]
        ids.sort(key=lambda a: -ss_album(a, lib, ctx)["playCount"])
    elif kind == "recent":
        last = {}
        with users_lock:
            for h in (users_data.get(user) or {}).get("history", []):
                sid = lib["by_rel"].get(h.get("rel_path"))
                if sid: last[lib["songs"][sid]["albumId"]] = max(last.get(lib["songs"][sid]["albumId"], ""), h.get("last_played") or "")
        ids = sorted(last, key=lambda a: last[a], reverse=True)
    elif kind == "alphabeticalByName": ids.sort(key=lambda a: lib["albums"][a]["name"].lower())
    elif kind == "alphabeticalByArtist": ids.sort(key=lambda a: (lib["albums"][a]["artist"].lower(), lib["albums"][a]["name"].lower()))
    elif kind == "starred": ids = [a for a in ids if a in ctx["albums"]]
    elif kind == "byYear":
        lo, hi = _pint("fromYear", 0, 0, 9999), _pint("toYear", 9999, 0, 9999)
        years = {a: _ss_album_tags(a, lib)[1] for a in ids}
        ids = sorted((a for a in ids if years[a] and min(lo, hi) <= years[a] <= max(lo, hi)), key=lambda a: years[a], reverse=lo > hi)
    elif kind == "byGenre":
        want = (_need("genre") or "").strip().lower()
        ids = [a for a in ids if any(want == g.lower() for s in lib["albums"][a]["songs"] for g in _ss_genres(lib["songs"][s]["t"]))]
    else: raise SSError(0, f"Unknown list type: {kind}")
    key = "albumList2" if _method().endswith("2") else "albumList"
    return ss_response({key: {"album": [ss_album(a, lib, ctx) for a in ids[offset:offset + size]]}})

@ss("getRandomSongs")
def ss_random_songs(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    ids = random.sample(list(lib["songs"]), min(len(lib["songs"]), _pint("size", 10, 1, 500)))
    return ss_response({"randomSongs": {"song": [ss_song(s, lib, ctx) for s in ids]}})

@ss("getSongsByGenre")
def ss_songs_by_genre(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    want = _need("genre").strip().lower()
    n, off = _pint("count", 10, 1, 500), _pint("offset", 0, 0, 10 ** 6)
    sids = _ss_genre_index(lib)["songs"].get(want, [])
    return ss_response({"songsByGenre": {"song": [ss_song(s, lib, ctx) for s in sids[off:off + n]]}})

@ss("getNowPlaying")
def ss_now_playing(user): return ss_response({"nowPlaying": {"entry": []}})

@ss("getStarred", "getStarred2")
def ss_starred(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    body = {"artist": [ss_artist(a, lib, ctx) for a in ctx["artists"] if a in lib["artists"]],
            "album": [ss_album(a, lib, ctx) for a in ctx["albums"] if a in lib["albums"]],
            "song": [ss_song(lib["by_rel"][r], lib, ctx) for r in ctx["liked"] if r in lib["by_rel"]]}
    key = "starred2" if _method().endswith("2") else "starred"
    return ss_response({key: body})

# --- Searching ---
@ss("search2", "search3")
def ss_search(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    q = (_p("query", "") or "").strip().strip('"').lower()
    def page(items, cname, oname, default):
        n, off = _pint(cname, default, 0, 10000), _pint(oname, 0, 0, 10 ** 6)
        return items[off:off + n]
    artists = [a for a, ar in lib["artists"].items() if not q or q in ar["name"].lower()]
    albums = [a for a, al in lib["albums"].items() if not q or q in al["name"].lower() or q in al["artist"].lower()]
    songs = [s for s, e in lib["songs"].items() if not q or q in (e["t"].get("title") or "").lower() or q in (e["t"].get("display_artist") or e["t"].get("artist") or "").lower()]
    body = {"artist": [ss_artist(a, lib, ctx) for a in page(artists, "artistCount", "artistOffset", 20)],
            "album": [ss_album(a, lib, ctx) for a in page(albums, "albumCount", "albumOffset", 20)],
            "song": [ss_song(s, lib, ctx) for s in page(songs, "songCount", "songOffset", 20)]}
    key = "searchResult3" if _method() == "search3" else "searchResult2"
    return ss_response({key: body})

# --- Playlists (the account's own playlists from the web app) ---
def _pl_id(user, name): return _sid("pl-", user + "\x00" + name)

def _pl_find(user, pid):
    with users_lock:
        for name in (users_data.get(user) or {}).get("playlists", {}):
            if _pl_id(user, name) == pid: return name
    raise SSError(70, "Playlist not found.")

def ss_playlist(user, name, lib, ctx, entries=False):
    with users_lock: rels = list((users_data.get(user) or {}).get("playlists", {}).get(name, []))
    sids = [lib["by_rel"][r] for r in rels if r in lib["by_rel"]]
    out = {"id": _pl_id(user, name), "name": name, "owner": user, "public": False, "songCount": len(sids),
           "duration": sum(int(lib["songs"][s]["t"].get("duration") or 0) for s in sids),
           "created": _iso(SERVER_START_TIME), "changed": _iso(time.time()), "coverArt": sids[0] if sids else None}
    if entries: out["entry"] = [ss_song(s, lib, ctx) for s in sids]
    return out

# Smart playlists show up as ordinary (read-only) playlists, with their songs as they are right now.
# External songs in them (a library source's) have ids of their own, "ex-<source>-<id>", that stream and show artwork
# through the source, for listeners the source lets use it.
def ss_ext_id(it): return f"ex-{it['src']}-{it['id']}"

def ss_ext_rel(sid):
    """The path ("@<source>/<id>") of an External song's id, or None."""
    m = re.fullmatch(r"ex-([a-z][a-z0-9]{1,15})-(.+)", sid or "")
    return f"@{m.group(1)}/{m.group(2)}" if m and SOURCE_ITEM_RE.fullmatch(m.group(2)) else None

def ss_ext_song(it, ctx):
    sid = ss_ext_id(it)
    arts = [str(a) for a in it.get("artists") or [] if a]
    out = {"id": sid, "isDir": False, "title": it.get("title") or "", "album": str(it.get("album") or ""),
           "artist": ", ".join(arts), "coverArt": sid, "type": "music", "mediaType": "song", "isVideo": False}
    if isinstance(it.get("duration"), (int, float)): out["duration"] = int(round(it["duration"]))
    if str(it.get("track") or "").isdigit(): out["track"] = int(it["track"])
    if str(it.get("year") or "")[:4].isdigit(): out["year"] = int(str(it["year"])[:4])
    return out

def ss_smart_playlist(user, pl, lib, ctx, entries=False):
    items = {}
    rels = [r for r in smart_songs(user, pl, items) if r in lib["by_rel"] or r in items]
    dur = lambda r: int(lib["songs"][lib["by_rel"][r]]["t"].get("duration") or 0) if r in lib["by_rel"] else int(items[r].get("duration") or 0)
    first = rels[0] if rels else None
    out = {"id": "spl-" + pl["id"], "name": pl["name"], "owner": user, "public": False, "readonly": True, "comment": "Smart playlist",
           "songCount": len(rels), "duration": sum(dur(r) for r in rels),
           "created": _iso(pl.get("created") or SERVER_START_TIME), "changed": _iso(time.time()),
           "coverArt": (lib["by_rel"][first] if first in lib["by_rel"] else ss_ext_id(items[first])) if first else None}
    if entries: out["entry"] = [ss_song(lib["by_rel"][r], lib, ctx) if r in lib["by_rel"] else ss_ext_song(items[r], ctx) for r in rels]
    return out

def _ss_smart(user, pid):
    pl = smart_get(user, pid[4:]) if pid.startswith("spl-") and smartpl_on() else None
    if not pl: raise SSError(70, "Playlist not found.")
    return pl

def _ss_not_smart(pid):
    if str(pid or "").startswith("spl-"): raise SSError(50, "Smart playlists fill themselves: change their rules in Axdio.")

@ss("getPlaylists")
def ss_playlists(user):
    lib = ss_library(); ctx = ss_user_ctx(user)
    with users_lock: names = list((users_data.get(user) or {}).get("playlists", {}))
    out = [ss_playlist(user, n, lib, ctx) for n in names]
    if smartpl_on(): out += [ss_smart_playlist(user, p, lib, ctx) for p in smart_list(user)]
    return ss_response({"playlists": {"playlist": out}})

@ss("getPlaylist")
def ss_get_playlist(user):
    lib = ss_library(); pid = _need("id")
    if pid.startswith("spl-"): return ss_response({"playlist": ss_smart_playlist(user, _ss_smart(user, pid), lib, ss_user_ctx(user), entries=True)})
    name = _pl_find(user, pid)
    return ss_response({"playlist": ss_playlist(user, name, lib, ss_user_ctx(user), entries=True)})

def _rels_for(sids, lib):
    return [lib["songs"][s]["t"]["rel_path"] for s in sids if s in lib["songs"]]

@ss("createPlaylist")
def ss_create_playlist(user):
    lib = ss_library()
    songs = _rels_for(request.values.getlist("songId"), lib)
    with users_lock:
        pls = users_data[user].setdefault("playlists", {})
        pid = _p("playlistId")
        _ss_not_smart(pid)
        name = _pl_find(user, pid) if pid else (_p("name") or "").strip()[:100]
        if not name: raise SSError(10, "Required parameter is missing: name")
        pls[name] = songs
        save_users(user)
    return ss_response({"playlist": ss_playlist(user, name, lib, ss_user_ctx(user), entries=True)})

@ss("updatePlaylist")
def ss_update_playlist(user):
    lib = ss_library()
    _ss_not_smart(_need("playlistId"))
    name = _pl_find(user, _need("playlistId"))
    with users_lock:
        pls = users_data[user]["playlists"]
        rels = list(pls.get(name, []))
        drop = {int(i) for i in request.values.getlist("songIndexToRemove") if str(i).isdigit()}
        rels = [r for i, r in enumerate(rels) if i not in drop] + _rels_for(request.values.getlist("songIdToAdd"), lib)
        new_name = (_p("name") or "").strip()[:100]
        if new_name and new_name != name and new_name not in pls:
            del pls[name]; name = new_name
        pls[name] = rels
        save_users(user)
    return ss_response()

@ss("deletePlaylist")
def ss_delete_playlist(user):
    _ss_not_smart(_need("id"))
    name = _pl_find(user, _need("id"))
    with users_lock:
        users_data[user]["playlists"].pop(name, None)
        save_users(user)
    return ss_response()

# --- Media ---
def _song_file(sid):
    lib = _lookup("song", sid)
    rel = lib["songs"][sid]["t"]["rel_path"]
    if FED_REMOTE_RE.match(rel): return rel, None   # shared by another server
    fp = resolve_safe_music_file(rel)
    if not fp: raise SSError(70, "The file for this song is missing.")
    return rel, fp

def ss_ext_response(sid, what):
    """An External song's audio or artwork for a Subsonic app, through its source (if the listener may use it)."""
    rel = ss_ext_rel(sid)
    src, _ = source_of(rel)
    ok, why = source_usable(src)
    if not ok: raise SSError(70 if not src else 50, why)
    r = source_stream(rel) if what == "stream" else source_cover(rel)
    if isinstance(r, tuple): raise SSError(70, "Couldn't play it from " + src["name"] + ".")
    return r

@ss("stream")
def ss_stream(user):
    if ss_ext_rel(_need("id")): return ss_ext_response(_need("id"), "stream")
    rel, fp = _song_file(_need("id"))
    fmt = (_p("format") or "").lower()
    max_kbps = _pint("maxBitRate", 0, 0, 10000)
    kbps = None
    if fmt != "raw" and (max_kbps or fmt == "mp3"):
        want = max_kbps or 320
        kbps = 320 if want >= 320 else 192 if want >= 192 else 128
    with listeners_lock:
        listeners[client_ip()] = {"ip": client_ip(), "ua": (request.headers.get("User-Agent") or "App")[:40], "last_seen": time.time(),
                                  "path": Path(rel).name, "status": "STREAMING", "is_playing": True}
    return remote_stream(rel, kbps) if fp is None else stream_file_response(fp, rel, kbps)

@ss("download")
def ss_download(user):
    if not cfg().get("feature_offline", True): raise SSError(50, "Downloads are turned off on this server.")
    rel, fp = _song_file(_need("id"))
    if fp is None: return remote_stream(rel)
    return send_file(str(fp), mimetype=AUDIO_TYPES.get(fp.suffix.lower(), "application/octet-stream"), as_attachment=True,
                     download_name=fp.name, conditional=True)

@ss("getCoverArt")
def ss_cover(user):
    sid = _need("id"); lib = ss_library()
    if ss_ext_rel(sid): return ss_ext_response(sid, "cover")
    if sid in lib["albums"]: sid = lib["albums"][sid]["cover"]
    elif sid in lib["artists"]:
        ar = lib["artists"][sid]
        sid = lib["albums"][ar["albums"][0]]["cover"] if ar["albums"] else None
    elif sid.startswith("pl-"):
        return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")
    if not sid or sid not in lib["songs"]: raise SSError(70, "Cover art not found.")
    return cover_response(lib["songs"][sid]["t"]["rel_path"])

@ss("getAvatar")
def ss_avatar(user):
    with users_lock: f = avatar_file((users_data.get(_p("username") or user) or {}).get("avatar"))
    if f and f.exists(): return send_file(f, mimetype="image/jpeg", max_age=86400)
    return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")

@ss("getLyrics")
def ss_lyrics(user):
    artist, title = _p("artist", ""), _p("title", "")
    if not cfg().get("feature_lyrics", True) or not artist or not title: return ss_response({"lyrics": {}})
    d = lyrics_for(artist, title)
    text = d.get("plain") or re.sub(r"\[\d+:\d+(?:[.:]\d+)?\]", "", d.get("synced") or "").strip()
    return ss_response({"lyrics": {"artist": artist, "title": title, "value": text}} if text else {"lyrics": {}})

@ss("getLyricsBySongId")
def ss_lyrics_by_id(user):
    sid = _need("id"); lib = _lookup("song", sid)
    t = lib["songs"][sid]["t"]
    if not cfg().get("feature_lyrics", True): return ss_response({"lyricsList": {"structuredLyrics": []}})
    artist = t.get("display_artist") or t.get("artist") or ""
    d = lyrics_for(artist, t.get("title") or "", t.get("album") or "", rel=t.get("rel_path"))
    out = []
    if d.get("synced"):
        lines = []
        for line in str(d["synced"]).splitlines():
            text = re.sub(r"\[\d+:\d+(?:[.:]\d+)?\]", "", line).strip()
            for m in re.finditer(r"\[(\d+):(\d+)(?:[.:](\d+))?\]", line):
                ms = int(m.group(1)) * 60000 + int(m.group(2)) * 1000 + (int((m.group(3) or "0").ljust(3, "0")[:3]))
                lines.append({"start": ms, "value": text})
        lines.sort(key=lambda x: x["start"])
        out.append({"displayArtist": artist, "displayTitle": t.get("title"), "lang": "und", "synced": True, "line": lines})
    elif d.get("plain"):
        out.append({"displayArtist": artist, "displayTitle": t.get("title"), "lang": "und", "synced": False,
                    "line": [{"value": l} for l in str(d["plain"]).splitlines()]})
    return ss_response({"lyricsList": {"structuredLyrics": out}})

# --- Stars, ratings, scrobbles ---
def _star(user, on):
    lib = ss_library()
    with users_lock:
        rec = users_data[user]
        liked = rec.setdefault("liked_songs", [])
        star = rec.setdefault("subsonic_starred", {"albums": [], "artists": []})
        for sid in request.values.getlist("id"):
            if sid in lib["songs"]:
                rel = lib["songs"][sid]["t"]["rel_path"]
                if on and rel not in liked: liked.append(rel)
                if not on and rel in liked: liked.remove(rel)
            elif sid in lib["albums"]: _toggle(star["albums"], sid, on)
            elif sid in lib["artists"]: _toggle(star["artists"], sid, on)
        for sid in request.values.getlist("albumId"): _toggle(star["albums"], sid, on)
        for sid in request.values.getlist("artistId"): _toggle(star["artists"], sid, on)
        save_users(user)
    return ss_response()

def _toggle(lst, item, on):
    if on and item not in lst: lst.append(item)
    if not on and item in lst: lst.remove(item)

@ss("star")
def ss_star(user): return _star(user, True)

@ss("unstar")
def ss_unstar(user): return _star(user, False)

@ss("setRating")
def ss_rating(user): return ss_response()

@ss("scrobble")
def ss_scrobble(user):
    lib = ss_library()
    submission = (_p("submission", "true") or "true").lower() != "false"
    for sid in request.values.getlist("id"):
        if sid not in lib["songs"]: continue
        rel = lib["songs"][sid]["t"]["rel_path"]
        if submission:
            record_play_for(user, rel)
            scrobble_play(user, rel)
        else:
            with listeners_lock:
                listeners[client_ip()] = {"ip": client_ip(), "ua": (request.headers.get("User-Agent") or "App")[:40], "last_seen": time.time(),
                                          "path": Path(rel).name, "status": "STREAMING", "is_playing": True}
    return ss_response()

# --- Things this server doesn't have: answer with empty lists so apps don't show errors ---
@ss("getPlayQueue")
def ss_play_queue(user): return ss_response({"playQueue": {}})

@ss("savePlayQueue")
def ss_noop(user): return ss_response()

# Bookmarks are where the listener is in a book (or any song), the same positions the web player resumes from.
def _ss_song_rel(sid):
    e = ss_library()["songs"].get(sid or "")
    if not e: raise SSError(70, "Song not found")
    return e["t"]["rel_path"]

@ss("getBookmarks")
def ss_bookmarks(user):
    lib, ctx = ss_library(), ss_user_ctx(user)
    out = []
    for rel, e in sorted(book_progress(user).items(), key=lambda x: -x[1].get("at", 0)):
        sid = lib["by_rel"].get(rel)
        if not sid or e.get("done") or not e.get("pos"): continue
        out.append({"position": int(e["pos"] * 1000), "username": user, "comment": "", "created": _iso(e.get("at")),
                    "changed": _iso(e.get("at")), "entry": ss_song(sid, lib, ctx)})
    return ss_response({"bookmarks": {"bookmark": out}})

@ss("createBookmark")
def ss_create_bookmark(user):
    rel = _ss_song_rel(_need("id"))
    try: pos = int(_need("position")) / 1000
    except (ValueError, OverflowError): raise SSError(0, "The position must be a number of milliseconds")
    book_set(user, rel, pos, done=False)
    return ss_response()

@ss("deleteBookmark")
def ss_delete_bookmark(user):
    book_set(user, _ss_song_rel(_need("id")), clear=True)
    return ss_response()

@ss("getInternetRadioStations")
def ss_radio(user):
    # Stations the app's user may change come with their own address (so editing them in the app works); the
    # server's other stations play through its relay, like in the web player, so their addresses stay private.
    out = []
    if radio_on():
        auth = {k: request.values[k] for k in ("u", "t", "s", "p", "v", "c") if request.values.get(k) is not None}
        relay = lambda sid: f"{base_url()}/rest/axdioRadioStream?" + urllib.parse.urlencode({"id": sid, **auth})
        for shared, sts in ((True, radio_shared()), (False, radio_own(user))):
            for s in sts:
                url = s["url"] if (not shared or _radio_admin(user)) else relay(s["id"])
                out.append({"id": s["id"], "name": s["name"], "streamUrl": url, **({"homePageUrl": s["homepage"]} if s.get("homepage") else {})})
    return ss_response({"internetRadioStations": {"internetRadioStation": out}})

@ss("axdioRadioStream")
def ss_radio_stream(user):
    if not radio_on(): raise SSError(50, "Internet radio is turned off on this server.")
    st, shared = radio_find(request.values.get("id") or "", user)
    if not st: raise SSError(70, "Station not found.")
    r = radio_stream_response(st, shared, user)
    if isinstance(r, RadioError): raise SSError(0, str(r))
    return r

def _ss_radio_station(user, old=None):
    """A station from a Subsonic app's create/update call (admins add for everyone, others for themselves)."""
    if not radio_on(): raise SSError(50, "Internet radio is turned off on this server.")
    v = request.values
    d = {k: v.get(p) for k, p in (("url", "streamUrl"), ("name", "name"), ("homepage", "homepageUrl")) if v.get(p) is not None}
    if "homepage" not in d and v.get("homePageUrl") is not None: d["homepage"] = v.get("homePageUrl")
    try: return radio_clean(d, old)
    except RadioError as ex: raise SSError(10, str(ex))

@ss("createInternetRadioStation")
def ss_radio_create(user):
    st = _ss_radio_station(user)
    if _radio_admin(user):
        st["id"] = "s" + secrets.token_hex(5)
        with _radio_lock:
            have = radio_shared()
            if len(have) >= RADIO_SHARED_MAX: raise SSError(0, "There are too many stations.")
            radio_save_shared(have + [st])
        activity("radio", f"Added the radio station {st['name']} for everyone", user)
    else:
        if not radio_own_on(): raise SSError(50, "Adding stations is turned off on this server.")
        st["id"] = "u" + secrets.token_hex(5)
        with users_lock:
            mine = users_data[user].setdefault("radio_stations", [])
            if len(mine) >= RADIO_OWN_MAX: raise SSError(0, "You have too many stations.")
            mine.append(st); save_users(user)
    return ss_response()

def _ss_radio_mine(user):
    st, shared = radio_find(request.values.get("id") or "", user)
    if not st: raise SSError(70, "Station not found.")
    if shared and not _radio_admin(user): raise SSError(50, "Only admins can change stations for everyone.")
    return st, shared

@ss("updateInternetRadioStation")
def ss_radio_update(user):
    st, shared = _ss_radio_mine(user)
    new = _ss_radio_station(user, st)
    if shared:
        with _radio_lock: radio_save_shared([new if s["id"] == st["id"] else s for s in radio_shared()])
    else:
        with users_lock:
            users_data[user]["radio_stations"] = [new if s.get("id") == st["id"] else s for s in users_data[user].get("radio_stations") or []]
            save_users(user)
    return ss_response()

@ss("deleteInternetRadioStation")
def ss_radio_delete(user):
    st, shared = _ss_radio_mine(user)
    if shared:
        with _radio_lock: radio_save_shared([s for s in radio_shared() if s["id"] != st["id"]])
    else:
        with users_lock:
            users_data[user]["radio_stations"] = [s for s in users_data[user].get("radio_stations") or [] if s.get("id") != st["id"]]
            save_users(user)
    return ss_response()

@ss("getPodcasts")
def ss_podcasts(user): return ss_response({"podcasts": {"channel": []}})

@ss("getNewestPodcasts")
def ss_newest_podcasts(user): return ss_response({"newestPodcasts": {"episode": []}})

@ss("getShares")
def ss_shares(user): return ss_response({"shares": {"share": []}})

@ss("getChatMessages")
def ss_chat(user): return ss_response({"chatMessages": {"chatMessage": []}})

@ss("getUsers")
def ss_users(user):
    if not ss_user_ctx(user)["admin"]: raise SSError(50, "Only admins can list users.")
    with users_lock: names = list(users_data)
    return ss_response({"users": {"user": [{"username": n, "adminRole": bool(users_data[n].get("is_admin")), "streamRole": True} for n in names]}})

# --- Web app: manage the app password ---
@app.route("/api/user/subsonic", methods=["GET", "POST"])
def user_subsonic():
    u = _me()
    with users_lock:
        rec = users_data[u]
        pw = None
        if request.method == "POST":
            action = (request.get_json(silent=True) or {}).get("action")
            if action == "create": pw = app_password_create(rec)
            elif action == "revoke": rec.pop("subsonic", None); _ss_auth_cache.clear()
            else: return jsonify({"error": "Unknown action."}), 400
            save_users(u)
            activity("account", "Created an app password" if pw else "Revoked the app password", u)
        info = rec.get("subsonic") or {}
    return jsonify({"enabled": bool(cfg().get("feature_subsonic", True)), "server": base_url(), "username": u,
                    "has_password": bool(info), "created": info.get("created"), "password": pw})

# ============================================================
# SCROBBLING (ListenBrainz, Last.fm)
# ============================================================
# Listeners connect their own accounts in Settings: ListenBrainz with their user token, Last.fm
# through Last.fm's sign-in page (needs the admin's API key and secret). The web app sends a
# scrobble after half the song or 4 minutes; Subsonic apps send theirs with scrobble?submission=true.
LB_API = "https://api.listenbrainz.org/1"
LASTFM_API = "https://ws.audioscrobbler.com/2.0/"

def _track_meta(rel_path):
    e = dict(library_entry(rel_path) or {})
    return {"artist": to_clean_str(e.get("artist"), ""), "title": to_clean_str(e.get("title"), Path(rel_path).stem),
            "album": to_clean_str(e.get("album"), ""), "duration": e.get("duration")}

def _http_json(url, data=None, headers=None, timeout=10):
    body = None
    if isinstance(data, dict) and (headers or {}).get("Content-Type") == "application/json": body = json.dumps(data).encode()
    elif isinstance(data, dict): body = urllib.parse.urlencode(data).encode()
    req = urllib.request.Request(url, data=body, headers={"User-Agent": f"Axdio/{AXDIO_VERSION}", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as ex:
        try: return json.loads(ex.read().decode() or "{}") | {"_status": ex.code}
        except Exception: return {"_status": ex.code}

def _lb_listen(token, kind, meta, listened_at=None):
    tm = {"artist_name": meta["artist"], "track_name": meta["title"],
          "additional_info": {"media_player": "Axdio", "submission_client": "Axdio", "submission_client_version": AXDIO_VERSION}}
    if meta["album"] and meta["album"].lower() not in ("singles", "single"): tm["release_name"] = meta["album"]
    if meta["duration"]: tm["additional_info"]["duration_ms"] = int(meta["duration"] * 1000)
    item = {"track_metadata": tm}
    if kind == "single": item["listened_at"] = int(listened_at or time.time())
    return _http_json(f"{LB_API}/submit-listens", {"listen_type": kind, "payload": [item]},
                      {"Content-Type": "application/json", "Authorization": f"Token {token}"})

def _lastfm(method, params, signed=True):
    c = cfg()
    p = {**{k: str(v) for k, v in params.items() if v not in (None, "")}, "method": method, "api_key": c.get("lastfm_api_key", "")}
    if signed:
        p["api_sig"] = hashlib.md5(("".join(k + p[k] for k in sorted(p)) + c.get("lastfm_api_secret", "")).encode("utf-8")).hexdigest()
    p["format"] = "json"
    return _http_json(LASTFM_API, p)

def lastfm_available():
    c = cfg()
    return bool(c.get("feature_scrobbling", True) and c.get("lastfm_api_key") and c.get("lastfm_api_secret"))

def _scrobble(username, rel_path, now_playing, listened_at=None):
    if not cfg().get("feature_scrobbling", True): return
    with users_lock: sc = dict((users_data.get(username) or {}).get("scrobbling") or {})
    if not (sc.get("listenbrainz_token") or sc.get("lastfm_session")): return
    meta = _track_meta(rel_path)
    if not meta["artist"] or meta["artist"] == "Unknown Artist": return
    def run():
        errors = {}
        if sc.get("listenbrainz_token"):
            r = _lb_listen(sc["listenbrainz_token"], "playing_now" if now_playing else "single", meta, listened_at)
            if r.get("status") != "ok": errors["listenbrainz"] = r.get("error") or f"HTTP {r.get('_status')}"
        if sc.get("lastfm_session") and lastfm_available():
            params = {"artist": meta["artist"], "track": meta["title"], "album": meta["album"] if meta["album"].lower() not in ("singles", "single") else "",
                      "duration": int(meta["duration"]) if meta["duration"] else "", "sk": sc["lastfm_session"]}
            if not now_playing: params["timestamp"] = int(listened_at or time.time())
            r = _lastfm("track.updateNowPlaying" if now_playing else "track.scrobble", params)
            if r.get("error"): errors["lastfm"] = r.get("message") or f"error {r['error']}"
        if not now_playing:
            with users_lock:
                rec = users_data.get(username)
                if rec is not None:
                    st = rec.setdefault("scrobbling", {})
                    st["last_error"] = "; ".join(f"{k}: {v}" for k, v in errors.items())
                    if not errors: st["last_ok"] = time.time()
                    save_users(username)
    threading.Thread(target=run, daemon=True, name="scrobble").start()

def scrobble_play(username, rel_path, listened_at=None):
    _scrobble(username, rel_path, False, listened_at)

def scrobble_now_playing(username, rel_path):
    _scrobble(username, rel_path, True)

@app.route("/api/user/scrobble", methods=["POST"])
def user_scrobble():
    u = _me()
    d = request.get_json(silent=True) or {}
    rel = d.get("rel_path") or ""
    if library_entry(rel) is None: return jsonify({"error": "Unknown song."}), 400
    started = d.get("started_at")
    scrobble_play(u, rel, int(started) if isinstance(started, (int, float)) and started > 1e9 else None)
    return jsonify({"ok": True})

def _scrobbling_state(u):
    with users_lock: sc = dict((users_data.get(u) or {}).get("scrobbling") or {})
    return {"enabled": bool(cfg().get("feature_scrobbling", True)),
            "listenbrainz": {"connected": bool(sc.get("listenbrainz_token")), "user": sc.get("listenbrainz_user", "")},
            "lastfm": {"available": lastfm_available(), "connected": bool(sc.get("lastfm_session")), "user": sc.get("lastfm_user", "")},
            "last_ok": sc.get("last_ok"), "last_error": sc.get("last_error", "")}

@app.route("/api/user/scrobbling", methods=["GET", "POST"])
def user_scrobbling():
    u = _me()
    if request.method == "POST":
        d = request.get_json(silent=True) or {}
        service = d.get("service")
        with users_lock:
            sc = users_data[u].setdefault("scrobbling", {})
            if d.get("disconnect"):
                if service == "listenbrainz": sc.pop("listenbrainz_token", None); sc.pop("listenbrainz_user", None)
                elif service == "lastfm": sc.pop("lastfm_session", None); sc.pop("lastfm_user", None)
                save_users(u)
                return jsonify(_scrobbling_state(u))
        if service == "listenbrainz":
            token = (d.get("token") or "").strip()
            if not re.fullmatch(r"[A-Za-z0-9-]{20,64}", token): return jsonify({"error": "That doesn't look like a ListenBrainz user token."}), 400
            r = _http_json(f"{LB_API}/validate-token", headers={"Authorization": f"Token {token}"})
            if not r.get("valid"): return jsonify({"error": "ListenBrainz didn't accept that token."}), 400
            with users_lock:
                sc = users_data[u].setdefault("scrobbling", {})
                sc.update(listenbrainz_token=token, listenbrainz_user=r.get("user_name", ""))
                save_users(u)
            activity("account", "Connected ListenBrainz", u)
            return jsonify(_scrobbling_state(u))
        return jsonify({"error": "Unknown service."}), 400
    return jsonify(_scrobbling_state(u))

@app.route("/api/user/scrobbling/lastfm/connect")
def lastfm_connect():
    if not get_current_user(): return redirect("/settings")
    if not lastfm_available(): return redirect("/settings?lastfm=unavailable")
    cb = base_url() + "/api/user/scrobbling/lastfm/callback"
    return redirect("https://www.last.fm/api/auth/?" + urllib.parse.urlencode({"api_key": cfg()["lastfm_api_key"], "cb": cb}))

@app.route("/api/user/scrobbling/lastfm/callback")
def lastfm_callback():
    u = get_current_user()
    token = request.args.get("token", "")
    if not u or not token or not lastfm_available(): return redirect("/settings?lastfm=failed")
    r = _lastfm("auth.getSession", {"token": token})
    sess = (r.get("session") or {})
    if not sess.get("key"): return redirect("/settings?lastfm=failed")
    with users_lock:
        sc = users_data[u].setdefault("scrobbling", {})
        sc.update(lastfm_session=sess["key"], lastfm_user=sess.get("name", ""))
        save_users(u)
    activity("account", "Connected Last.fm", u)
    return redirect("/settings?lastfm=connected")

# --- Share links ---
# /track/<id>, /album/<id> and /artist/<id> are small pages with link-preview tags (title, artist, a 1200x630
# artwork image and an accent colour for the embed) and a player. An id is the 64-bit FNV-1a hash of
# "t\0<file path>", "a\0<album key>" or "r\0<artist key>" written in base62; web/app/core.js computes the same ids,
# so copying a link needs no request. Album and artist keys are the web apps' lower-case names:
# "<artist>\x01<album>", or "*\x01<album>" for a compilation.
_SHARE_PAGE = re.compile(r"/(track|album|artist)/[0-9A-Za-z]{11}")
_SHARE_OPEN = re.compile(r"/(track|album|artist)/[0-9A-Za-z]{11}/open")
_B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_SHARE = {"version": None}
_share_lock = threading.Lock()
_ALBUM_SUFFIX = re.compile(r"\s+-\s+(single|ep)$", re.I)

def share_id(kind, ref):
    h = 0xCBF29CE484222325
    for b in f"{kind}\0{ref}".encode("utf-8"):
        h = ((h ^ b) * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    out = ""
    for _ in range(11):
        h, r = divmod(h, 62)
        out = _B62[r] + out
    return out

def share_index():
    """Share id -> song, album or artist; rebuilt when the library changes."""
    with _share_lock:
        if _SHARE["version"] == library_version: return _SHARE
        with library_cache_lock: tree, version = cached_prebuilt_tree, library_version
        tracks, albums, artists = {}, {}, {}
        for a in tree:
            name = str(a.get("artist") or "").strip() or "Unknown Artist"
            akey = name.lower()
            ar = artists.setdefault(akey, {"key": akey, "votes": Counter(), "tracks": [], "albums": []})
            for alb in a.get("albums") or []:
                tr = [t for t in alb.get("tracks") or [] if isinstance(t, dict) and t.get("rel_path") and not t["rel_path"].startswith("@")]
                if not tr: continue
                ar["votes"][name] += len(tr)
                title = str(alb.get("name") or "").strip() or "Unknown Album"
                own = akey + "\x01" + title.lower()
                for key, comp in ((own, False), ("*\x01" + title.lower(), True)):
                    al = albums.setdefault(key, {"key": key, "name": title, "comp": comp, "tracks": [], "artist": akey})
                    al["tracks"].extend(tr)
                ar["tracks"].extend(tr)
                if own not in ar["albums"]: ar["albums"].append(own)
                for t in tr: tracks.setdefault(t["rel_path"], {"t": t, "album": own, "artist": akey})
        _SHARE.update(version=version, albums=albums, artists=artists,
                      track=({share_id("t", rel): v for rel, v in tracks.items()}),
                      album=({share_id("a", k): v for k, v in albums.items()}),
                      artist=({share_id("r", k): v for k, v in artists.items()}))
        return _SHARE

def _share_norm(v):
    return re.sub(r"[^\w]+", " ", str(v or "").lower()).strip()

def _track_no(t):
    m = re.match(r"\d+", str(t.get("track_number") or ""))
    return int(m.group()) if m else 0

def _track_of(t, have):
    """How many songs the album has, for "Track 8 of 12": the tags' total ("8/12") when they say, else the album's songs
    in the library, unless the number is past them (the library doesn't have the whole album): then 0, unknown."""
    m = re.match(r"\s*\d+\s*/\s*(\d+)", str(t.get("track_number") or ""))
    if m and int(m.group(1)) >= _track_no(t): return int(m.group(1))
    return have if _track_no(t) <= have else 0

def _album_tracks(al):
    """An album's songs in order, each once (the same song filed twice under one release is shown once)."""
    seen, out = set(), []
    for t in al["tracks"]:
        k = (_share_norm(t.get("title")), _share_norm(t.get("display_artist") or t.get("artist")))
        if k in seen: continue
        seen.add(k); out.append(t)
    return sorted(out, key=lambda t: _track_no(t) or 10000)

def _album_kind(al, n):
    if al["comp"]: return "Compilation"
    m = _ALBUM_SUFFIX.search(al["name"])
    if m: return "EP" if m.group(1).lower() == "ep" else "Single"
    return "Single" if n <= 3 else "EP" if n <= 6 else "Album"

def _artist_name(idx, akey):
    ar = idx["artists"].get(akey)
    return ar["votes"].most_common(1)[0][0] if ar and ar["votes"] else akey

def _mmss(sec):
    sec = int(round(sec or 0))
    return f"{sec // 60}:{sec % 60:02d}" if sec else ""

def _long_duration(sec):
    m = int(round((sec or 0) / 60))
    return f"{m // 60} hr {m % 60} min" if m >= 60 else f"{m} min" if m else ""

def _count(n, word):
    return f"{n:,} {word}{'' if n == 1 else 's'}"

_plays_cache = {"t": 0, "plays": Counter()}
def global_plays():
    """Plays per song across every account, refreshed every 10 minutes."""
    if time.time() - _plays_cache["t"] > 600:
        c = Counter()
        with users_lock:
            for rec in users_data.values():
                for h in rec.get("history", []):
                    if h.get("rel_path"): c[h["rel_path"]] += h.get("count", 1)
        _plays_cache.update(t=time.time(), plays=c)
    return _plays_cache["plays"]

def _cover_rel(tracks):
    for t in tracks:
        if t.get("has_cover"): return t["rel_path"]
    return tracks[0]["rel_path"] if tracks else ""

def _min_date(tracks):
    ds = [str(t.get("date")) for t in tracks if t.get("date")]
    return min(ds) if ds else ""

def share_item(kind, sid):
    """What a shared link points to, as the share page and previews need it; None if it's not in the library."""
    idx = share_index()
    e = idx.get(kind, {}).get(sid)
    if not e: return None
    link = lambda k, ref: f"/{k}/{share_id(SHARE_REFS[k], ref)}"
    if kind == "track":
        t, al = e["t"], idx["albums"].get(e["album"])
        at = _album_tracks(al) if al else [t]
        n = len(at)
        album = _ALBUM_SUFFIX.sub("", al["name"]) if al else ""
        artist = t.get("display_artist") or _artist_name(idx, e["artist"])
        return {"kind": kind, "title": t.get("title") or Path(t["rel_path"]).stem, "artist": artist,
                "artist_url": link("artist", e["artist"]), "album": album, "album_url": link("album", e["album"]) if al else "",
                "label": "Song", "cover_rel": t["rel_path"] if t.get("has_cover") else _cover_rel(al["tracks"] if al else [t]),
                "tracks": [t], "duration": t.get("duration") or 0, "single": n <= 1 or album.lower() == str(t.get("title") or "").lower(),
                "akey": e["artist"], "album_key": e["album"] if al else "", "no": _track_no(t), "of": _track_of(t, n),
                "date": str(t.get("date") or "") or _min_date(at), "app": "/?" + urllib.parse.urlencode({"play": t["rel_path"]})}
    if kind == "album":
        tracks = _album_tracks(e)
        if not tracks: return None
        comp = e["comp"]
        return {"kind": kind, "title": _ALBUM_SUFFIX.sub("", e["name"]), "label": _album_kind(e, len(tracks)),
                "artist": "Various Artists" if comp else _artist_name(idx, e["artist"]),
                "artist_url": "" if comp else link("artist", e["artist"]), "cover_rel": _cover_rel(tracks), "tracks": tracks,
                "duration": sum(t.get("duration") or 0 for t in tracks), "akey": e["artist"], "album_key": e["key"],
                "date": _min_date(tracks), "app": "/?" + urllib.parse.urlencode({"album": e["key"]})}
    albums = []
    for key in e["albums"]:
        al = idx["albums"].get(key)
        if not al: continue
        albums.append(_album_card(idx, key))
    albums.sort(key=lambda a: (a["date"] or "0", a["mtime"]), reverse=True)     # newest release first, undated last
    best = max(albums, key=lambda a: (a["has_cover"], a["n"]), default=None)
    # Popular: the most played songs, topped up with the first song of each release, newest first.
    plays = global_plays()
    tracks = sorted((t for t in e["tracks"] if plays.get(t["rel_path"])), key=lambda t: -plays[t["rel_path"]])[:10]
    seen = {t["rel_path"] for t in tracks}
    for a in albums:
        if len(tracks) >= 10: break
        first = next((t for t in a["tracks"] if t["rel_path"] not in seen), None)
        if first: tracks.append(first); seen.add(first["rel_path"])
    for t in e["tracks"]:
        if len(tracks) >= 10: break
        if t["rel_path"] not in seen: tracks.append(t); seen.add(t["rel_path"])
    return {"kind": kind, "title": _artist_name(idx, e["key"]), "label": "Artist", "artist": "", "artist_url": "",
            "cover_rel": best["cover_rel"] if best else _cover_rel(e["tracks"]), "tracks": tracks, "albums": albums,
            "songs": len(e["tracks"]), "akey": e["key"], "date": "", "app": "/?" + urllib.parse.urlencode({"artist": e["key"]})}

def _album_card(idx, key):
    al = idx["albums"][key]
    at = _album_tracks(al)
    date = _min_date(at)
    label = _album_kind(al, len(at))
    return {"key": key, "title": _ALBUM_SUFFIX.sub("", al["name"]), "url": f"/album/{share_id('a', key)}", "label": label,
            "type": "album" if label in ("Album", "Compilation") else "single", "n": len(at), "tracks": at,
            "cover_rel": _cover_rel(at), "has_cover": any(t.get("has_cover") for t in at), "date": date, "year": date[:4],
            "mtime": max((t.get("mtime") or 0) for t in at) if at else 0}

# --- Similar music, for share pages ---
# Artists are related by featured credits (3), a listener having both among their most played (2) and sharing a
# compilation (1). Worked out again when the library changes, and as plays come in (every 10 minutes).
_SPLIT_CREDIT = re.compile(r"\s*(?:,|;|/|&|\+|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bx\b|\bvs\.?)\s*", re.I)
_REL = {"key": None}
_rel_lock = threading.Lock()

def share_relations():
    idx = share_index()
    plays = global_plays()
    key = (idx["version"], _plays_cache["t"])
    with _rel_lock:
        if _REL["key"] == key: return _REL
        arts = idx["artists"]
        rel, feat, by_rel = {}, {}, {}
        for akey, ar in arts.items():
            for t in ar["tracks"]: by_rel[t["rel_path"]] = akey
        def bump(a, b, w):
            if a == b: return
            rel.setdefault(a, Counter())[b] += w
            rel.setdefault(b, Counter())[a] += w
        for akey, ar in arts.items():
            for t in ar["tracks"]:
                credit = str(t.get("display_artist") or "")
                if credit.lower() == akey: continue
                for part in _SPLIT_CREDIT.split(credit):
                    p = part.strip().lower()
                    if p and p != akey and p in arts:
                        bump(akey, p, 3)
                        feat.setdefault(p, []).append(t)
        for al in idx["albums"].values():
            if not al["comp"]: continue
            who = sorted({by_rel.get(t["rel_path"]) for t in al["tracks"]} - {None})
            if 2 <= len(who) <= 40:
                for i in range(len(who)):
                    for j in range(i + 1, len(who)): bump(who[i], who[j], 1)
        with users_lock: hists = [list(rec.get("history", [])) for rec in users_data.values()]
        for h in hists:
            c = Counter()
            for x in h:
                a = by_rel.get(x.get("rel_path"))
                if a: c[a] += x.get("count", 1)
            top = [a for a, _ in c.most_common(25)]
            for i in range(len(top)):
                for j in range(i + 1, len(top)): bump(top[i], top[j], 2)
        score = Counter()
        for r, n in plays.items():
            a = by_rel.get(r)
            if a: score[a] += n
        _REL.update(key=key, rel=rel, feat=feat, by_rel=by_rel, top=[a for a, _ in score.most_common(200)])
        return _REL

def similar_artists(akey, n=10):
    """The artists most like this one, topped up with what's popular here, then a steady pick of the rest."""
    idx, R = share_index(), share_relations()
    out = [a for a, _ in (R["rel"].get(akey) or Counter()).most_common() if a in idx["artists"]][:n]
    if len(out) < n:
        rest = sorted(idx["artists"], key=lambda a: zlib.crc32(f"{akey}\0{a}".encode()))
        for a in R["top"] + rest:
            if len(out) >= n: break
            if a != akey and a not in out: out.append(a)
    return out

def similar_songs(akey, exclude, n=10):
    """Songs like this artist's: the most played of the related artists' songs, a few from each in turn."""
    idx, plays = share_index(), global_plays()
    lists = [iter(sorted(idx["artists"][a]["tracks"], key=lambda t: (-plays.get(t["rel_path"], 0), zlib.crc32(f"{akey}\0{t['rel_path']}".encode()))))
             for a in similar_artists(akey, 12)]
    out, seen = [], set()
    for _ in range(4):
        for it in lists:
            if len(out) >= n: return out
            for t in it:
                k = (_share_norm(t.get("title")), _share_norm(t.get("display_artist") or t.get("artist")))
                if t["rel_path"] in exclude or k in seen: continue
                seen.add(k); out.append(t)
                break
    return out

_MONTHS = "January February March April May June July August September October November December".split()
def _nice_date(d):
    m = re.match(r"(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?", d or "")
    if not m: return ""
    y, mo, da = m.groups()
    if mo and 1 <= int(mo) <= 12: return (f"{int(da)} " if da and int(da) else "") + f"{_MONTHS[int(mo) - 1]} {y}"
    return y

_LOSSLESS = {".flac", ".wav", ".aiff", ".aif", ".alac", ".ape", ".wv"}
def _format(tracks):
    ext = Counter(Path(t["rel_path"]).suffix.lower() for t in tracks).most_common(1)
    if not ext: return ""
    ext = ext[0][0]
    return ext.lstrip(".").upper() + (" · Lossless" if ext in _LOSSLESS else "")

def share_extras(kind, item, can_play, cover_url):
    """Everything around the item on its share page: its songs and the similar ones (playable on the page), details,
    more by the artist, the artists fans also like and, for an artist, the songs they're featured on."""
    idx, plays, R = share_index(), global_plays(), share_relations()
    akey = item.get("akey") or ""
    songs = []
    tid = lambda t: share_id("t", t["rel_path"])
    def rows(ts, own_art=True):
        top = max((plays.get(t["rel_path"], 0) for t in ts), default=0)
        out = []
        for t in ts:
            songs.append({"t": t.get("title") or Path(t["rel_path"]).stem, "a": t.get("display_artist") or t.get("artist") or "", "al": _ALBUM_SUFFIX.sub("", str(t.get("album") or "")),
                          "d": t.get("duration") or 0, "c": f"/track/{tid(t)}/cover.jpg" if own_art else cover_url, "u": f"/track/{tid(t)}",
                          "src": "/api/stream_path?" + urllib.parse.urlencode({"path": t["rel_path"]}) if can_play else ""})
            p = plays.get(t["rel_path"], 0)
            out.append(dict(songs[-1], i=len(songs) - 1, dur=_mmss(t.get("duration")), plays=p, pop=round(p / top, 3) if top else 0))
        return out
    ar = idx["artists"].get(akey)
    main = rows(item["tracks"], kind == "artist")
    mine = {t["rel_path"] for t in (ar["tracks"] if ar else item["tracks"])}
    similar = rows(similar_songs(akey, mine, 10 if kind == "track" else 8))
    fans = [{"name": _artist_name(idx, a), "url": f"/artist/{share_id('r', a)}", "n": len(idx["artists"][a]["tracks"])}
            for a in similar_artists(akey, 10)]
    more = []
    if kind != "artist" and ar:
        more = [_album_card(idx, k) for k in ar["albums"] if k != item.get("album_key") and k in idx["albums"]]
        more.sort(key=lambda a: (a["date"] or "0", a["mtime"]), reverse=True)
        more = more[:14]
    total_plays = sum(plays.get(t["rel_path"], 0) for t in (ar["tracks"] if kind == "artist" and ar else item["tracks"]))
    facts, stats, appears = [], [], []
    fmt = _format(item["tracks"] if kind != "artist" else (ar["tracks"] if ar else []))
    if kind == "track":
        if item["album_url"] and not item["single"]: facts.append(("disc", "Album", item["album"], item["album_url"]))
        if item["no"] and (item["of"] > 1 or not item["of"]):
            facts.append(("hash", "Track", f"{item['no']} of {item['of']}" if item["of"] else str(item["no"]), ""))
        if item["date"]: facts.append(("cal", "Released", _nice_date(item["date"]), ""))
        if item["duration"]: facts.append(("clock", "Length", _mmss(item["duration"]), ""))
        if fmt: facts.append(("wave", "Quality", fmt, ""))
        if total_plays: facts.append(("flame", "Plays here", f"{total_plays:,}", ""))
    elif kind == "album":
        if item["date"]: facts.append(("cal", "Released", _nice_date(item["date"]), ""))
        facts.append(("note", "Songs", f"{len(item['tracks'])}", ""))
        if item["duration"]: facts.append(("clock", "Length", _long_duration(item["duration"]), ""))
        if fmt: facts.append(("wave", "Quality", fmt, ""))
        if total_plays: facts.append(("flame", "Plays here", f"{total_plays:,}", ""))
    else:
        years = sorted(a["year"] for a in item["albums"] if a["year"])
        stats = [(item["songs"], "Songs"), (len(item["albums"]), "Releases")] + ([(total_plays, "Plays here")] if total_plays else [])
        if years: stats.append((years[0] if years[0] == years[-1] else f"{years[0]}–{years[-1]}", "Active"))
        seen = set()
        for t in R["feat"].get(akey) or []:
            if t["rel_path"] in seen: continue
            seen.add(t["rel_path"])
            appears.append({"t": t.get("title") or Path(t["rel_path"]).stem, "a": t.get("display_artist") or t.get("artist") or "",
                            "url": f"/track/{tid(t)}", "c": f"/track/{tid(t)}/cover.jpg"})
            if len(appears) >= 12: break
    credits = []
    if kind == "track":
        for part in _SPLIT_CREDIT.split(item["artist"]):
            p = part.strip()
            if p: credits.append((p, f"/artist/{share_id('r', p.lower())}" if p.lower() in idx["artists"] else ""))
    return {"songs": songs, "main": main, "similar": similar, "fans": fans, "more": more, "facts": facts, "stats": stats,
            "appears": appears, "credits": credits, "year": (item.get("date") or "")[:4], "released": _nice_date(item.get("date")),
            "has_plays": any(r["plays"] for r in main), "akey_name": _artist_name(idx, akey) if akey else "",
            "akey_url": f"/artist/{share_id('r', akey)}" if akey in idx["artists"] else "",
            "disc_types": sorted({a["type"] for a in item.get("albums") or []})}

SHARE_REFS = {"track": "t", "album": "a", "artist": "r"}

# Preview images: the artwork, with rounded corners (a circle for artists) and a soft shadow, on a blurred copy of itself.
CARD_W, CARD_H, CARD_ART = 1200, 630, 440
_card_sem = threading.Semaphore(2)
_card_renders = [0]

def _card_mask(shape, r=18):
    if shape == "circle": return "if(lte(hypot(X-W/2,Y-H/2),W/2),255,0)"
    return (f"if(gt(abs(W/2-X),W/2-{r})*gt(abs(H/2-Y),H/2-{r}),"
            f"if(lte(hypot({r}-(W/2-abs(W/2-X)),{r}-(H/2-abs(H/2-Y))),{r}),255,0),255)")

def share_card(cover, shape):
    """A 1200x630 JPEG preview for a cover image, rendered once and kept in config/cards. None if ffmpeg fails."""
    try: st = cover.stat()
    except OSError: return None
    out = CARDS_DIR / (hashlib.md5(f"{cover.name}:{st.st_mtime_ns}:{shape}:1".encode()).hexdigest() + ".jpg")
    if out.exists(): return out
    with _card_sem:
        if out.exists(): return out
        CARDS_DIR.mkdir(parents=True, exist_ok=True)
        tmp = out.with_name(out.stem + ".part.jpg")
        graph = (f"[0:v]scale={CARD_W}:{CARD_W}:force_original_aspect_ratio=increase,crop={CARD_W}:{CARD_H},"
                 f"gblur=sigma=45,eq=brightness=-0.1:saturation=1.35[bg];"
                 f"[0:v]scale={CARD_ART}:{CARD_ART}:flags=lanczos,format=rgba,"
                 f"geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='{_card_mask(shape)}',split[f1][f2];"
                 f"[f2]colorchannelmixer=rr=0:gg=0:bb=0:aa=0.55,pad={CARD_W}:{CARD_H}:(ow-iw)/2:(oh-ih)/2+14:color=black@0,"
                 f"gblur=sigma=22[sh];[bg][sh]overlay=format=auto[b2];[b2][f1]overlay=(W-w)/2:(H-h)/2:format=auto,format=yuvj420p")
        try:
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(cover), "-filter_complex", graph,
                            "-frames:v", "1", "-q:v", "3", str(tmp)], check=True, capture_output=True, timeout=60)
            os.replace(tmp, out)
        except Exception as ex:
            tmp.unlink(missing_ok=True)
            print(f"[WARN] Couldn't render a link preview image: {ex}")
            return None
        _card_renders[0] += 1
        if _card_renders[0] % 50 == 0: _prune_cards()
        return out

def _prune_cards(keep=3000):
    """Keep the newest preview images (about 40 KB each); older ones are rendered again if they're needed."""
    try:
        files = sorted(CARDS_DIR.glob("*.jpg"), key=lambda f: f.stat().st_mtime)
        for f in files[:-keep]: f.unlink(missing_ok=True)
    except OSError: pass

_color_cache = {}
def cover_color(cover):
    """A mid-tone colour from the artwork (for the embed's side bar and the page background), or None."""
    try: key = (cover.name, cover.stat().st_mtime_ns)
    except OSError: return None
    if key in _color_cache: return _color_cache[key]
    color = None
    try:
        raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(cover), "-vf", "scale=20:20", "-frames:v", "1",
                              "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, timeout=15, check=True).stdout
        # Weight saturated, mid-bright pixels so large black or white areas don't wash out the hue (as the web apps do).
        r = g = b = w = 0.0
        for i in range(0, len(raw) - 2, 3):
            R, G, B = raw[i], raw[i + 1], raw[i + 2]
            mx, mn = max(R, G, B), min(R, G, B)
            light = (mx + mn) / 510
            sat = 0 if mx == mn else (mx - mn) / ((255 - abs(mx + mn - 255)) or 1)
            wt = .04 + sat * sat * max(0, 1 - abs(light - .5) * 1.7)
            r += R * wt; g += G * wt; b += B * wt; w += wt
        if w:
            import colorsys
            h, _, s = colorsys.rgb_to_hls(r / w / 255, g / w / 255, b / w / 255)
            rgb = colorsys.hls_to_rgb(h, .45, s if s < .08 else min(max(s, .35), .75))
            color = "#" + "".join(f"{round(v * 255):02x}" for v in rgb)
    except Exception: pass
    if len(_color_cache) > 5000: _color_cache.clear()
    _color_cache[key] = color
    return color

def _share_visible():
    """Whether this visitor may see what shared links point to."""
    c = cfg()
    return not c.get("require_login") or c.get("share_previews", True) or bool(get_current_user())

def _share_lookup(kind, sid):
    if not cfg().get("feature_sharing", True) or not _SHARE_PAGE.fullmatch(f"/{kind}/{sid}"): return None
    return share_item(kind, sid) or ext_share_item(kind, sid)

def _share_missing():
    c = cfg()
    resp = Response(render_template("share.html", missing=True, site=_share_site(c), version=AXDIO_VERSION), 404)
    resp.headers["Cache-Control"] = "no-store"
    return resp

def _share_site(c):
    accent = c.get("accent_color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(c.get("accent_color") or "")) else "#22c55e"
    n = int(accent[1:], 16)
    lum = (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255
    logo = c.get("custom_logo_url") or ""
    return {"title": str(c.get("site_title") or "Axdio"), "accent": accent, "on_accent": "#000" if lum > .55 else "#fff",
            "logo": logo if re.match(r"(https?:)?/", logo) else ""}

# --- Shared External music ---
# External songs, albums and artists (a library source's, "@<source>/<id>", "@<source>-album:<id>",
# "@<source>-artist:<id>") have share links like the library's: the same hash of the same key, which the player
# works out itself. The player tells the server when a listener shares one (POST /api/sources/<id>/share), and a
# shared page tells it about the External music it links to, so a link's id can be looked up. Who opens a link can
# play it (unless the admin turned "Share External music" off), also without being allowed External music themselves.
EXT_KINDS = {"track": ("t", "song"), "album": ("a", "album"), "artist": ("r", "artist")}

def ext_ref(kind, src_id, item):
    return f"@{src_id}/{item}" if kind == "track" else f"@{src_id}-{EXT_KINDS[kind][1]}:{item}"

def ext_link(kind, src_id, item):
    return f"/{kind}/{share_id(EXT_KINDS[kind][0], ext_ref(kind, src_id, item))}"

def ext_remember(items, who=""):
    """Remember External items as shared: [(kind, source id, item id)]."""
    rows, now = [], time.time()
    for kind, src_id, item in items:
        if kind in EXT_KINDS and SOURCE_ID_RE.fullmatch(src_id or "") and SOURCE_ITEM_RE.fullmatch(str(item or "")):
            rows.append((share_id(EXT_KINDS[kind][0], ext_ref(kind, src_id, item)), kind, src_id, str(item), who, now))
    if not rows: return
    try:
        with _db_lock: db().executemany("INSERT OR IGNORE INTO ext_shares (id, kind, src, item, who, added) VALUES (?, ?, ?, ?, ?, ?)", rows)
    except Exception as ex: print(f"[WARN] Couldn't remember shared External music: {ex}")

def source_shareable(src):
    """Whether a source's shared links play for whoever opens them."""
    if not src or not cfg().get("share_external", True) or not cfg().get(source_setting(src["id"]), True): return False
    fn = src.get("public") or src.get("ready")
    if not fn: return True
    try: r = fn()
    except Exception: return False
    return bool(r if isinstance(r, bool) else (r and r[0]))

def _play_sig(src_id, item):
    return hmac.new(str(app.secret_key).encode(), f"play\n{src_id}\n{item}".encode(), hashlib.sha256).hexdigest()[:24]

@app.route("/api/sources/<sid>/share", methods=["POST"])
def api_source_share(sid):
    """A listener shares an External song, album or artist ({"kind": "song" | "album" | "artist", "id"}): its link works from now on."""
    if not cfg().get("feature_sharing", True) or not cfg().get("share_external", True):
        return jsonify({"error": "Sharing External music is turned off on this server."}), 403
    src, err = _source_or_error(sid)
    if err: return err
    d = request.get_json(silent=True) or {}
    kind = {"song": "track", "album": "album", "artist": "artist"}.get(d.get("kind"))
    item = str(d.get("id") or "")
    if not kind or not SOURCE_ITEM_RE.fullmatch(item): return jsonify({"error": "That can't be shared."}), 400
    ext_remember([(kind, src["id"], item)], get_current_user() or "")
    return jsonify({"url": base_url() + ext_link(kind, src["id"], item)})

@app.route("/api/sources/<sid>/shared/<item>")
def api_source_shared_stream(sid, item):
    """The audio of an External song on a shared page (signed by the server for that page)."""
    src = LIBRARY_SOURCES.get(sid or "")
    if not src or not SOURCE_ITEM_RE.fullmatch(item) or not hmac.compare_digest(request.args.get("s") or "", _play_sig(sid, item)): abort(404)
    if cfg().get("require_login") and not get_current_user(): abort(403)
    if not source_shareable(src): return jsonify({"error": f"{src['name']} isn't available right now."}), 403
    try: return src["stream"](item)
    except Exception as ex:
        _plugin_note(src["pid"], f"source stream (shared): {ex}")
        return jsonify({"error": "Couldn't play it."}), 502

def _ext_art_file(url):
    """A source's artwork (an https address it gave) as a file, for link previews and the page's colours."""
    if not isinstance(url, str) or not re.match(r"https://[^/\s]+/\S+$", url): return None
    disk = SOURCE_ART_DIR / (hashlib.md5(url.encode()).hexdigest() + ".img")
    if disk.is_file(): return disk
    data = fetch_bytes(url, timeout=10, limit=4 * 1024 * 1024)
    if not data: return None
    try:
        SOURCE_ART_DIR.mkdir(parents=True, exist_ok=True)
        tmp = disk.with_suffix(".part")
        tmp.write_bytes(data)
        os.replace(tmp, disk)
        return disk
    except OSError: return None

def _ext_songs(src, raw):
    return [x for x in (raw if isinstance(raw, list) else []) if isinstance(x, dict) and SOURCE_ITEM_RE.fullmatch(str(x.get("id") or ""))]

def ext_share_item(kind, sid):
    """A shared External song, album or artist, as share pages need it (asked of its source, kept an hour); None if
    nobody shared it, or its source can't play for whoever opens it."""
    if kind not in EXT_KINDS or not cfg().get("share_external", True): return None
    try:
        with _db_lock: row = db().execute("SELECT src, item FROM ext_shares WHERE id = ? AND kind = ?", (sid, kind)).fetchone()
    except Exception: return None
    if not row: return None
    src, item = LIBRARY_SOURCES.get(row[0]), row[1]
    if not source_shareable(src): return None
    sname = lambda x: ", ".join(str(a) for a in (x.get("artists") or []) if a) or str(x.get("artist") or "")
    out = {"kind": kind, "ext": src["id"], "src": src, "item": item, "album": "", "album_url": "", "artist_url": "", "single": True,
           "date": "", "akey": "", "album_key": ""}
    if kind == "track":
        fn = src.get("song")
        if not fn: return None
        d, err = _source_call(src, fn, item, ttl=3600)
        t = (d.get("song") if isinstance(d, dict) and isinstance(d.get("song"), dict) else d) if d else None
        if not isinstance(t, dict) or not t.get("title"): return None
        t = dict(t, id=item)
        album_id, artist_id = str(t.get("album_id") or ""), str(t.get("artist_id") or "")
        out.update(title=str(t["title"]), artist=sname(t) or "Unknown Artist", label="Song", tracks=[t], duration=t.get("duration") or 0,
                   album=str(t.get("album") or ""), single=not (t.get("album") and album_id and src.get("album")),
                   album_url=ext_link("album", src["id"], album_id) if album_id and SOURCE_ITEM_RE.fullmatch(album_id) and src.get("album") else "",
                   artist_url=ext_link("artist", src["id"], artist_id) if artist_id and SOURCE_ITEM_RE.fullmatch(artist_id) and src.get("artist") else "",
                   cover_raw=t.get("cover") or "", artist_id=artist_id, album_id=album_id, seed=item,
                   app="/?" + urllib.parse.urlencode({"album": f"@{src['id']}-album:{album_id}"} if album_id else {"search": f"{t['title']} {sname(t)}"}))
        if out["single"]: out["album"] = ""
        return out
    if not src.get(kind): return None
    d, err = _source_call(src, src[kind], item, ttl=3600)
    if not isinstance(d, dict) or not isinstance(d.get(kind), dict): return None
    info, songs = d[kind], _ext_songs(src, d.get("songs"))
    if kind == "album":
        if not songs: return None
        artist_id = str(info.get("artist_id") or "")
        out.update(title=str(info.get("title") or ""), artist=str(info.get("artist") or "") or sname(songs[0]), label=str(info.get("type") or "Album"),
                   artist_url=ext_link("artist", src["id"], artist_id) if artist_id and SOURCE_ITEM_RE.fullmatch(artist_id) and src.get("artist") else "",
                   tracks=songs, duration=sum(x.get("duration") or 0 for x in songs), date=str(info.get("year") or ""), cover_raw=info.get("cover") or "",
                   artist_id=artist_id, seed=songs[0]["id"], app="/?" + urllib.parse.urlencode({"album": f"@{src['id']}-album:{item}"}))
        return out
    releases = []
    for k, label in (("albums", "Album"), ("singles", "Single")):
        for a in d.get(k) or []:
            if not isinstance(a, dict) or not SOURCE_ITEM_RE.fullmatch(str(a.get("id") or "")): continue
            releases.append({"id": str(a["id"]), "title": str(a.get("title") or ""), "url": ext_link("album", src["id"], a["id"]),
                             "label": str(a.get("type") or label), "type": "album" if k == "albums" else "single", "year": str(a.get("year") or "")[:4],
                             "cover_raw": a.get("cover") or ""})
    out.update(title=str(info.get("name") or ""), artist="", label="Artist", tracks=songs[:10], albums=releases, songs=len(songs),
               cover_raw=info.get("cover") or "", seed=songs[0]["id"] if songs else "", artist_id=item,
               listeners=str(info.get("listeners") or ""), about=str(info.get("description") or "")[:1200],
               app="/?" + urllib.parse.urlencode({"artist": f"@{src['id']}-artist:{item}"}))
    if not out["title"]: return None
    return out

def ext_share_extras(kind, item, can_play, cover_url):
    """share_extras() for a shared External song, album or artist: its songs, and similar ones (the source's radio)."""
    src, sid_ = item["src"], item["ext"]
    sname = lambda x: ", ".join(str(a) for a in (x.get("artists") or []) if a) or str(x.get("artist") or "")
    art = lambda u: (_source_item(src, "song", {"id": "x", "cover": u}) or {}).get("cover") or "" if u else ""
    songs, remember = [], []
    def rows(ts, own_art=True):
        out = []
        for t in ts:
            iid = str(t["id"])
            songs.append({"t": str(t.get("title") or ""), "a": sname(t), "d": t.get("duration") or 0, "c": art(t.get("cover")) if own_art else cover_url,
                          "u": ext_link("track", sid_, iid),
                          "src": f"/api/sources/{sid_}/shared/{iid}?s={_play_sig(sid_, iid)}" if can_play else ""})
            remember.append(("track", sid_, iid))
            out.append(dict(songs[-1], i=len(songs) - 1, dur=_mmss(t.get("duration")), plays=0, pop=0))
        return out
    main = rows(item["tracks"], kind != "album")
    similar = []
    if src.get("radio") and item.get("seed"):
        d, _ = _source_call(src, src["radio"], item["seed"], ttl=3600)
        have = {str(t["id"]) for t in item["tracks"]}
        pool = [t for t in _ext_songs(src, (d or {}).get("songs") if isinstance(d, dict) else d) if str(t["id"]) not in have]
        similar = rows(pool[:10 if kind == "track" else 8])
    # Fans also like: the artists of the similar songs (with one of their songs' artwork).
    fans, seen = [], {str(item.get("artist_id") or "")}
    if src.get("artist"):
        for t in [x for x in (similar and pool) or []]:
            aid = str(t.get("artist_id") or "")
            if not aid or aid in seen or not SOURCE_ITEM_RE.fullmatch(aid): continue
            seen.add(aid)
            fans.append({"name": (t.get("artists") or [t.get("artist") or ""])[0], "url": ext_link("artist", sid_, aid), "n": 0, "c": art(t.get("cover"))})
            remember.append(("artist", sid_, aid))
            if len(fans) >= 10: break
    facts, stats = [], []
    if kind == "track":
        if item["album_url"]: facts.append(("disc", "Album", item["album"], item["album_url"])); remember.append(("album", sid_, item["album_id"]))
        if item["duration"]: facts.append(("clock", "Length", _mmss(item["duration"]), ""))
        facts.append(("wave", "From", "External", ""))
    elif kind == "album":
        if item["date"]: facts.append(("cal", "Released", item["date"], ""))
        facts.append(("note", "Songs", f"{len(item['tracks'])}", ""))
        if item["duration"]: facts.append(("clock", "Length", _long_duration(item["duration"]), ""))
        facts.append(("wave", "From", "External", ""))
    else:
        years = sorted(a["year"] for a in item["albums"] if a["year"])
        stats = [(len(item["albums"]), "Releases")]
        if item.get("listeners"): stats.append((item["listeners"].replace(" monthly listeners", ""), "Monthly listeners"))
        if years: stats.append((years[0] if years[0] == years[-1] else f"{years[0]}–{years[-1]}", "Active"))
        for a in item["albums"]:
            a["c"] = art(a.pop("cover_raw", ""))
            remember.append(("album", sid_, a["id"]))
    if item.get("artist_url") and item.get("artist_id"): remember.append(("artist", sid_, item["artist_id"]))
    ext_remember(remember, "page")
    credits = [(p.strip(), item["artist_url"] if i == 0 else "") for i, p in enumerate(item["artist"].split(", ")) if p.strip()] if kind == "track" else []
    return {"songs": songs, "main": main, "similar": similar, "fans": fans, "more": [], "facts": facts, "stats": stats, "appears": [],
            "credits": credits, "year": (item.get("date") or "")[:4], "released": item.get("date") or "", "has_plays": False,
            "akey_name": item["artist"], "akey_url": item.get("artist_url") or "", "about": item.get("about") or "",
            "disc_types": sorted({a["type"] for a in item.get("albums") or []})}

@app.route("/<any(track, album, artist):kind>/<sid>")
def share_page(kind, sid):
    item = _share_lookup(kind, sid)
    if not item: return _share_missing()
    if not _share_visible(): return redirect(f"/?next=/{kind}/{sid}/open")
    c = cfg()
    site = _share_site(c)
    base = base_url()
    url = f"{base}/{kind}/{sid}"
    can_play = not c.get("require_login") or bool(get_current_user())
    cover = _share_cover_file(item)
    color = (cover_color(cover) if cover else None) or site["accent"]
    ver = hashlib.md5(f"{cover.name}:{cover.stat().st_mtime_ns}".encode()).hexdigest()[:10] if cover else ""
    n = int(color[1:], 16)
    title, artist = item["title"], item["artist"]
    if kind == "track":
        desc = " · ".join(x for x in (artist, "" if item["single"] else item["album"], _mmss(item["duration"])) if x)
        page_title = f"{title} - song by {artist} | {site['title']}"
        og_type, noun = "music.song", "song"
        meta = [m for m in ("" if item["single"] else item["album"], _mmss(item["duration"])) if m]
    elif kind == "album":
        desc = f"{item['label']} by {artist} · {_count(len(item['tracks']), 'song')}"
        page_title = f"{title} - {item['label'].lower()} by {artist} | {site['title']}"
        og_type, noun = "music.album", item["label"].lower()
        meta = [m for m in (_count(len(item["tracks"]), "song"), _long_duration(item["duration"])) if m]
    else:
        desc = "Artist · " + _count(item["songs"], "song")
        page_title = f"{title} | {site['title']}"
        og_type, noun = "profile", "artist"
        meta = [m for m in (_count(item["songs"], "song"), _count(len(item["albums"]), "release")) if m]
        if item.get("ext"):
            meta = [m for m in (item.get("listeners") or "", _count(len(item["albums"]), "release")) if m]
            desc = "Artist · " + " · ".join(meta)
    music = []
    if kind == "track":
        if item["duration"]: music.append(("music:duration", str(int(round(item["duration"])))))
        if item["album_url"]: music.append(("music:album", base + item["album_url"]))
        music.append(("music:musician", base + item["artist_url"]))
    elif kind == "album":
        if item["artist_url"]: music.append(("music:musician", base + item["artist_url"]))
        music.append(("music:song_count", str(len(item["tracks"]))))
    cover_url = f"/{kind}/{sid}/cover.jpg?v={ver}" if cover else ""
    # The item's songs, the similar ones and everything else around it. Songs on an artist page (and similar songs)
    # each show their own artwork; an album's songs share the album's.
    page = (ext_share_extras if item.get("ext") else share_extras)(kind, item, can_play, cover_url)
    data = {"kind": kind, "canPlay": can_play, "title": title, "artist": artist, "cover": cover_url, "color": color,
            "accent": site["accent"], "main": len(page["main"]), "tracks": page.pop("songs")}
    resp = Response(render_template(
        "share.html", missing=False, kind=kind, item=item, site=site, url=url, desc=desc, page_title=page_title, og_type=og_type,
        noun=noun, meta=meta, music=music, color=color, tint=f"{n >> 16}, {(n >> 8) & 255}, {n & 255}", can_play=can_play,
        signed_in=bool(get_current_user()), cover=cover_url, card=f"{base}/{kind}/{sid}/card.jpg?v={ver}" if cover else "",
        image_alt=f"{title} by {artist}" if artist else title, open_url=f"/{kind}/{sid}/open", data=data, page=page,
        indexable=bool(c.get("allow_indexing")), mmss=_mmss, share_id=share_id, version=AXDIO_VERSION))
    resp.headers["Cache-Control"] = "no-cache"
    return resp

def _share_cover_file(item):
    return _ext_art_file(item.get("cover_raw")) if item.get("ext") else cover_file_for(item["cover_rel"])

@app.route("/<any(track, album, artist):kind>/<sid>/cover.jpg")
def share_cover(kind, sid):
    item = _share_lookup(kind, sid)
    if not item or not _share_visible(): abort(404)
    cover = _share_cover_file(item)
    if not cover: return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")
    with open(cover, "rb") as f: head = f.read(12)
    mime = "image/png" if head[:4] == b"\x89PNG" else "image/webp" if head[8:12] == b"WEBP" else "image/jpeg"
    return send_file(cover, mimetype=mime, max_age=86400)

@app.route("/<any(track, album, artist):kind>/<sid>/card.jpg")
def share_card_image(kind, sid):
    item = _share_lookup(kind, sid)
    if not item or not _share_visible(): abort(404)
    cover = _share_cover_file(item)
    if not cover: abort(404)
    card = share_card(cover, "circle" if kind == "artist" else "square")
    if card:
        try: os.utime(card)   # recently used previews survive pruning
        except OSError: pass
        return send_file(card, mimetype="image/jpeg", max_age=604800)
    return send_file(cover, mimetype="image/jpeg", max_age=3600)

@app.route("/<any(track, album, artist):kind>/<sid>/open")
def share_open(kind, sid):
    """Open a shared item in the web app (signing in first on a private server)."""
    item = _share_lookup(kind, sid)
    if not item: return _share_missing()
    at = request.args.get("t", 0, type=int)
    moment = f"&t={at}" if kind == "track" and 0 < at < 86400 else ""
    if cfg().get("require_login") and not get_current_user(): return redirect(f"/?next=/{kind}/{sid}/open" + (f"?t={at}" if moment else ""))
    return redirect(item["app"] + moment)


# ============================================================
# SOCIAL: friends, listening activity, profiles, collaborative playlists and private messages
# ============================================================
# Friends and privacy settings live in each account record under "social". Collaborative playlists,
# conversations and messages are tables in axdio.db.
#
# Messages are end-to-end encrypted by the web apps (web/app/core.js, section "Private messages"). Keys are
# made on the listener's devices; the server only stores and relays public keys, a recovery backup encrypted
# with a key the server never sees, signed group-membership events, conversation keys wrapped for each member,
# and message ciphertext. It can't read messages or group names, and nothing here needs to.
SOCIAL_LOCK = threading.RLock()
_SV_BASE = int(time.time())
_sv = {}          # per-account change counters the apps poll: f(riends), c(hats), p(laylists), l(ink requests)
_presence = {}    # username -> {"rel", "t", "playing"}: what each account is playing, from its players
_rates = {}

def bump(users, *areas):
    for u in ([users] if isinstance(users, str) else users):
        if not u: continue
        d = _sv.setdefault(u, {k: _SV_BASE for k in "fcpl"})
        for a in areas: d[a] += 1
        changes_note(u, [{"p": "collab", "f": "friends"}.get(a) for a in areas])

def rate_ok(key, limit, window):
    now = time.time()
    q = _rates.setdefault(key, collections.deque())
    while q and now - q[0] > window: q.popleft()
    if len(q) >= limit: return False
    q.append(now)
    return True

def social_rec(rec):
    s = rec.setdefault("social", {})
    for k in ("friends", "in", "out", "blocked"): s.setdefault(k, [])
    s.setdefault("share_activity", True)
    s.setdefault("discoverable", True)
    return s

def user_card(u, rec=None):
    rec = rec if rec is not None else users_data.get(u) or {}
    return {"username": u, "display_name": rec.get("display_name") or u, "avatar": rec.get("avatar", "")}

def relation(me, other):
    s = social_rec(users_data[me])
    for state, key in (("friend", "friends"), ("incoming", "in"), ("outgoing", "out"), ("blocked", "blocked")):
        if other in s[key]: return state
    return "none"

def blocked_either(a, b):
    ra, rb = users_data.get(a), users_data.get(b)
    return bool(ra and rb and (b in social_rec(ra)["blocked"] or a in social_rec(rb)["blocked"]))

def _drop(lst, x):
    while x in lst: lst.remove(x)

def social_on(): return cfg().get("feature_social", True)
def chat_on(): return social_on() and cfg().get("feature_chat", True)
def collab_on(): return social_on() and cfg().get("feature_collab", True)

def note_presence(user, rel, playing, pos=None, meta=None):
    """What an account plays now. meta (title, artist, album, cover, duration) comes from the player, for songs the
    server has no tags of: a source's (External)."""
    if not user or user.startswith("guest@"): return
    prev = _presence.get(user) or {}
    rel = rel or prev.get("rel")
    if rel:
        p = {"rel": rel, "t": time.time(), "playing": bool(playing), "pos": float(pos) if isinstance(pos, (int, float)) and 0 <= pos < 86400 else 0.0}
        if isinstance(meta, dict) and meta.get("title"): p["meta"] = meta
        elif prev.get("rel") == rel and prev.get("meta"): p["meta"] = prev["meta"]
        _presence[user] = p

def _iso_ts(v):
    try: return datetime.fromisoformat(str(v)).timestamp()
    except (TypeError, ValueError): return 0

def listening_now(user, rec):
    """What a friend is (or was last) listening to, if they share their activity."""
    if not social_rec(rec)["share_activity"]: return None
    p, now = _presence.get(user), time.time()
    if p and now - p["t"] < 3 * 3600:
        rel, t, live = p["rel"], p["t"], p["playing"] and now - p["t"] < 90
    else:
        h = max(rec.get("history") or [], key=lambda x: x.get("last_played") or "", default=None)
        if not h or not h.get("rel_path"): return None
        rel, t, live = h["rel_path"], _iso_ts(h.get("last_played")), False
    with library_cache_lock: meta = library_cache_data.get(rel)
    if not isinstance(meta, dict): return None
    return {"rel": rel, "title": meta.get("title") or Path(rel).stem, "artist": meta.get("artist") or "",
            "album": meta.get("album") or "", "t": t, "live": live}

# --- Friends ---
@app.route("/api/social/me")
def social_me():
    u = _me()
    with users_lock:
        s = social_rec(users_data[u])
        cards = lambda key: [user_card(x) for x in s[key] if x in users_data]
        return jsonify({"friends": cards("friends"), "incoming": cards("in"), "outgoing": cards("out"), "blocked": cards("blocked"),
                        "settings": {"share_activity": s["share_activity"], "discoverable": s["discoverable"]}})

@app.route("/api/social/search")
def social_search():
    u = _me()
    q = (request.args.get("q") or "").strip().lower()[:40]
    if len(q) < 2: return jsonify({"users": []})
    found = []
    with users_lock:
        for name, rec in users_data.items():
            if name == u or rec.get("disabled"): continue
            s = social_rec(rec)
            if u in s["blocked"]: continue
            dn = str(rec.get("display_name") or "").lower()
            rank = 0 if name == q else 1 if name.startswith(q) else 2 if q in dn else None
            if rank is None or (rank and not s["discoverable"]): continue
            found.append((rank, name, dict(user_card(name, rec), state=relation(u, name))))
    found.sort(key=lambda x: (x[0], x[1]))
    return jsonify({"users": [f[2] for f in found[:20]]})

def _make_friends(a, b):
    sa, sb = social_rec(users_data[a]), social_rec(users_data[b])
    for s, x in ((sa, b), (sb, a)):
        _drop(s["in"], x); _drop(s["out"], x)
        if x not in s["friends"]: s["friends"].append(x)

@app.route("/api/social/friends/<action>", methods=["POST"])
def social_friend_action(action):
    u = _me()
    if action not in ("request", "accept", "decline", "cancel", "remove", "block", "unblock"): abort(404)
    other = str(_json().get("username") or "").strip().lower()
    if action == "request" and not rate_ok(("friend", u), 60, 3600):
        return jsonify({"error": "You've sent a lot of friend requests. Try again later."}), 429
    with users_lock:
        if other == u or other not in users_data: return jsonify({"error": "There's no one with that username."}), 404
        me, them = social_rec(users_data[u]), social_rec(users_data[other])
        if action == "request":
            if other in me["blocked"] or u in them["blocked"]: return jsonify({"error": "You can't add this person."}), 403
            if other in me["in"]: _make_friends(u, other)
            elif other not in me["friends"] and other not in me["out"]:
                if len(me["out"]) >= 200: return jsonify({"error": "You have too many requests waiting. Cancel some first."}), 400
                me["out"].append(other); them["in"].append(u)
        elif action == "accept":
            if other not in me["in"]: return jsonify({"error": "That request isn't there anymore."}), 400
            _make_friends(u, other)
        elif action == "decline": _drop(me["in"], other); _drop(them["out"], u)
        elif action == "cancel": _drop(me["out"], other); _drop(them["in"], u)
        elif action == "remove": _drop(me["friends"], other); _drop(them["friends"], u)
        elif action == "block":
            for k in ("friends", "in", "out"): _drop(me[k], other); _drop(them[k], u)
            if other not in me["blocked"]: me["blocked"].append(other)
        elif action == "unblock": _drop(me["blocked"], other)
        save_users()
        state = relation(u, other)
    if action == "block": collab_unlink(u, other)
    bump([u, other], "f")
    return jsonify({"ok": True, "state": state})

@app.route("/api/social/settings", methods=["POST"])
def social_settings():
    u = _me()
    d = _json()
    with users_lock:
        s = social_rec(users_data[u])
        for k in ("share_activity", "discoverable"):
            if k in d: s[k] = bool(d[k])
        save_users(u)
        friends = list(s["friends"])
        out = {"share_activity": s["share_activity"], "discoverable": s["discoverable"]}
    bump(friends, "f")
    return jsonify(out)

@app.route("/api/social/activity")
def social_activity():
    u = _me()
    out = []
    with users_lock:
        for f in social_rec(users_data[u])["friends"]:
            rec = users_data.get(f)
            if rec and not rec.get("disabled"):
                out.append(dict(user_card(f, rec), now=listening_now(f, rec), sharing=social_rec(rec)["share_activity"],
                                party=party_badge(f, u) if party_on() else None))
    out.sort(key=lambda x: (not (x["now"] and x["now"]["live"]), -(x["now"]["t"] if x["now"] else 0), x["display_name"].lower()))
    return jsonify({"friends": out})

@app.route("/api/social/users/<username>")
def social_profile(username):
    u = _me()
    username = username.lower()
    with users_lock:
        rec = users_data.get(username)
        if not rec or rec.get("disabled") or u in social_rec(rec)["blocked"]: return jsonify({"error": "There's no one with that username."}), 404
        s, mine = social_rec(rec), social_rec(users_data[u])
        state = "self" if username == u else relation(u, username)
        out = dict(user_card(username, rec), state=state, since=str(rec.get("created") or "")[:10],
                   friends=len(s["friends"]), mutual=len(set(mine["friends"]) & set(s["friends"])) if state != "self" else 0)
        if state in ("friend", "self") and s["share_activity"]:
            out["now"] = listening_now(username, rec)
            hist = sorted(rec.get("history") or [], key=lambda h: h.get("last_played") or "", reverse=True)
            out["recent"] = [h["rel_path"] for h in hist[:24] if h.get("rel_path")]
            counts = Counter()
            with library_cache_lock:
                for h in hist[:600]:
                    meta = library_cache_data.get(h.get("rel_path"))
                    if isinstance(meta, dict):
                        counts[extract_primary_artist(meta.get("artist"), meta.get("album_artist"))] += h.get("count", 1)
            out["top_artists"] = [a for a, _ in counts.most_common(10) if a != "Unknown Artist"]
            if state == "friend" and mine["share_activity"]: out["blend"] = blend(users_data[u], rec)
    if achievements_on() and state in ("friend", "self") and s["share_activity"]:
        out["achievements"] = achievements_public(username)      # outside users_lock: it reads the database
    if collab_on():
        out["playlists"] = [pl_summary(pl) for pl in playlists_of(u) if username in pl_members(pl)] if state != "self" else []
    return jsonify(out)

# --- Blend: how two friends' tastes meet ---
import itertools, math
# Built only from what friends already share with each other (listening activity and likes), and only when both share it.
def _taste(rec):
    plays = Counter()
    for h in (rec.get("history") or [])[-1500:]:
        if h.get("rel_path"): plays[h["rel_path"]] += max(1, int(h.get("count") or 1))
    for rel in (rec.get("liked_songs") or [])[-3000:]:
        if isinstance(rel, str): plays[rel] += 3
    artists = Counter()
    with library_cache_lock:
        for rel in list(plays):
            meta = library_cache_data.get(rel)
            if not isinstance(meta, dict): del plays[rel]; continue
            a = extract_primary_artist(meta.get("artist"), meta.get("album_artist"))
            if a != "Unknown Artist": artists[a] += plays[rel]
    return plays, artists

def blend(me_rec, them_rec, size=50):
    a_plays, a_art = _taste(me_rec)
    b_plays, b_art = _taste(them_rec)
    if len(a_plays) < 3 or len(b_plays) < 3: return None
    dot = sum(a_art[x] * b_art[x] for x in a_art.keys() & b_art.keys())
    norm = math.sqrt(sum(v * v for v in a_art.values()) * sum(v * v for v in b_art.values())) or 1
    match = round(100 * (dot / norm) ** 0.6)
    ta, tb = sum(a_art.values()) or 1, sum(b_art.values()) or 1
    common = sorted(a_art.keys() & b_art.keys(), key=lambda x: -min(a_art[x] / ta, b_art[x] / tb))[:5]
    both = sorted(a_plays.keys() & b_plays.keys(), key=lambda r: -(a_plays[r] + b_plays[r]))
    mine = [r for r, _ in a_plays.most_common(200) if r not in b_plays]
    theirs = [r for r, _ in b_plays.most_common(200) if r not in a_plays]
    rels, seen = [], set()
    for group in (both[:size // 2], [x for pair in itertools.zip_longest(theirs, mine) for x in pair if x]):
        for r in group:
            if r not in seen and len(rels) < size: seen.add(r); rels.append(r)
    return {"match": max(0, min(100, match)), "common": common, "rels": rels, "shared_songs": len(both)}

@app.route("/api/social/pulse")
def social_pulse():
    u = _me()
    d = dict(_sv.get(u) or {k: _SV_BASE for k in "fcpl"})
    with users_lock: d["requests"] = len(social_rec(users_data[u])["in"])
    d["unread"] = chat_unread(u) if chat_on() else 0
    d["links"] = sum(1 for l in _links.values() if l["user"] == u and l["state"] == "pending" and time.time() - l["created"] < LINK_TTL)
    return jsonify(d)

def social_version(u):
    """One number that changes whenever anything social changes for this account (sent with Connect heartbeats)."""
    return sum((_sv.get(u) or {}).values())

# --- Music notes: a line and a song for friends, for 24 hours ---
NOTE_TTL = 86400

def notes_on(): return social_on() and bool(cfg().get("feature_notes", True))

def note_view(u):
    rec = users_data.get(u) or {}
    n = rec.get("note")
    if not n or n.get("until", 0) <= time.time(): return None
    out = {"text": n.get("text") or "", "ts": n["ts"], "until": n["until"]}
    meta = library_entry(n["rel"]) if n.get("rel") else None
    if isinstance(meta, dict): out.update(rel=n["rel"], title=meta.get("title") or Path(n["rel"]).stem, artist=meta.get("artist") or "")
    return out

@app.route("/api/social/note", methods=["POST"])
def social_note():
    u = _me()
    if not notes_on(): return jsonify({"error": "Notes are turned off on this server.", "disabled": True}), 403
    d = _json()
    text = re.sub(r"\s+", " ", str(d.get("text") or "")).strip()[:60]
    rel = d.get("rel") if isinstance(d.get("rel"), str) and isinstance(library_entry(d.get("rel")), dict) else None
    with users_lock:
        rec = users_data[u]
        if d.get("clear") or (not text and not rel): rec.pop("note", None)
        else:
            if not rate_ok(("note", u), 40, 3600): return jsonify({"error": "That's a lot of notes. Try again later."}), 429
            rec["note"] = {"text": text, "rel": rel, "ts": time.time(), "until": time.time() + NOTE_TTL}
        save_users(u)
        friends = list(social_rec(rec)["friends"])
        mine = note_view(u)
    bump(friends + [u], "f")
    return jsonify({"note": mine})

@app.route("/api/social/notes")
def social_notes():
    """The listener's own note and their friends' current ones, newest first."""
    u = _me()
    if not notes_on(): return jsonify({"mine": None, "friends": [], "off": True})
    out = []
    with users_lock:
        for f in social_rec(users_data[u])["friends"]:
            rec = users_data.get(f)
            if not rec or blocked_either(u, f): continue
            n = note_view(f)
            if n: out.append(dict(user_card(f, rec), note=n))
        mine = note_view(u)
    out.sort(key=lambda x: -x["note"]["ts"])
    return jsonify({"mine": mine, "friends": out})

# --- Collaborative playlists ---
# The owner invites friends; everyone on it can add, remove and reorder songs. Edits are operations on song
# paths rather than positions, so two people editing at the same time don't undo each other's changes.
PL_ID_RE = re.compile(r"^pl_[0-9A-Za-z]{12}$")
PL_MAX_TRACKS, PL_MAX_MEMBERS = 10000, 50

def pl_members(pl): return [pl["owner"]] + list(pl.get("collaborators") or [])

def _pl_rows(sql="SELECT data FROM shared_playlists", args=()):
    with _db_lock: rows = db().execute(sql, args).fetchall()
    out = []
    for (data,) in rows:
        try: out.append(json.loads(data))
        except ValueError: pass
    return out

def pl_load(pid):
    rows = _pl_rows("SELECT data FROM shared_playlists WHERE id = ?", (pid,)) if PL_ID_RE.match(pid or "") else []
    return rows[0] if rows else None

def pl_save(pl):
    pl["updated"] = time.time()
    pl["v"] = int(pl.get("v") or 0) + 1
    with _db_lock:
        db().execute("INSERT INTO shared_playlists (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated=excluded.updated",
                     (pl["id"], json.dumps(pl), pl["updated"]))

def pl_delete(pid):
    with _db_lock: db().execute("DELETE FROM shared_playlists WHERE id = ?", (pid,))

def playlists_of(u): return [pl for pl in _pl_rows() if u in pl_members(pl)]

def pl_view(pl):
    with users_lock:
        names = set(pl_members(pl)) | {t.get("by") for t in pl["tracks"]}
        cards = {n: user_card(n) for n in names if n in users_data}
    return dict(pl, people=cards)

def pl_summary(pl):
    return {"id": pl["id"], "name": pl["name"], "owner": pl["owner"], "tracks": len(pl["tracks"]),
            "cover": [t["r"] for t in pl["tracks"][:40]]}

def _rels(v, cap=PL_MAX_TRACKS):
    out, seen = [], set()
    for r in v if isinstance(v, list) else []:
        if isinstance(r, str) and 0 < len(r) <= 1024 and r not in seen:
            seen.add(r); out.append(r)
        if len(out) >= cap: break
    return out

def _invitable(owner, users, current):
    with users_lock:
        friends = set(social_rec(users_data[owner])["friends"])
    return [x for x in dict.fromkeys(str(v).lower() for v in users if isinstance(v, str)) if x in friends and x not in current]

@app.route("/api/social/playlists", methods=["GET", "POST"])
def social_playlists():
    u = _me()
    if request.method == "GET":
        return jsonify({"playlists": [pl_view(pl) for pl in playlists_of(u)]})
    d = _json()
    name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:100]
    if not name: return jsonify({"error": "Give the playlist a name."}), 400
    with SOCIAL_LOCK:
        if sum(1 for pl in _pl_rows() if pl["owner"] == u) >= 200: return jsonify({"error": "You can own up to 200 collaborative playlists."}), 400
        now = time.time()
        pl = {"id": "pl_" + "".join(secrets.choice(_B62) for _ in range(12)), "name": name, "owner": u,
              "collaborators": _invitable(u, d.get("collaborators") or [], {u})[:PL_MAX_MEMBERS - 1],
              "tracks": [{"r": r, "by": u, "at": now} for r in _rels(d.get("tracks"))], "created": now}
        pl_save(pl)
    bump(pl_members(pl), "p")
    return jsonify(pl_view(pl))

@app.route("/api/social/playlists/<pid>", methods=["POST"])
def social_playlist_op(pid):
    u = _me()
    d = _json()
    op = d.get("op")
    with SOCIAL_LOCK:
        pl = pl_load(pid)
        if not pl or u not in pl_members(pl): return jsonify({"error": "That playlist isn't available."}), 404
        owner, before, now = pl["owner"] == u, set(pl_members(pl)), time.time()
        if op in ("rename", "invite", "kick", "delete") and not owner:
            return jsonify({"error": "Only the playlist's owner can do that."}), 403
        tracks = pl["tracks"]
        if op == "add":
            have = {t["r"] for t in tracks}
            new = [{"r": r, "by": u, "at": now} for r in _rels(d.get("rels"), PL_MAX_TRACKS - len(tracks)) if r not in have]
            at = next((i for i, t in enumerate(tracks) if t["r"] == d.get("before")), len(tracks))
            tracks[at:at] = new
        elif op == "remove":
            drop = set(_rels(d.get("rels")))
            pl["tracks"] = [t for t in tracks if t["r"] not in drop]
        elif op == "move":
            item = next((t for t in tracks if t["r"] == d.get("rel")), None)
            if item and d.get("before") != item["r"]:
                tracks.remove(item)
                at = next((i for i, t in enumerate(tracks) if t["r"] == d.get("before")), len(tracks))
                tracks.insert(at, item)
        elif op == "rename":
            name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:100]
            if not name: return jsonify({"error": "Give the playlist a name."}), 400
            pl["name"] = name
        elif op == "invite":
            add = _invitable(u, d.get("users") or [], set(pl_members(pl)))
            pl["collaborators"] = (pl["collaborators"] + add)[:PL_MAX_MEMBERS - 1]
        elif op == "kick":
            _drop(pl["collaborators"], str(d.get("user") or ""))
        elif op == "leave":
            if owner: return jsonify({"error": "You own this playlist. Delete it instead."}), 400
            _drop(pl["collaborators"], u)
        elif op == "delete":
            pl_delete(pid)
            bump(before, "p")
            return jsonify({"ok": True, "deleted": True})
        else:
            return jsonify({"error": "Unknown change."}), 400
        pl_save(pl)
    bump(before | set(pl_members(pl)), "p")
    return jsonify(pl_view(pl))

def collab_unlink(a, b):
    """After a block: take each out of the other's collaborative playlists."""
    with SOCIAL_LOCK:
        for pl in _pl_rows():
            if (pl["owner"] == a and b in pl["collaborators"]) or (pl["owner"] == b and a in pl["collaborators"]):
                _drop(pl["collaborators"], b if pl["owner"] == a else a)
                pl_save(pl)
                bump([a, b] + pl_members(pl), "p")

# --- Private messages ---
# Conversation ids: "dm_" + a hash of the two usernames (so a pair has one chat), or "gr_" + a random id the
# creating app picks (it signs the group's first event with it). Everything else a client sends is opaque:
# base64url public keys, wrapped keys, IVs, ciphertext and signatures, which are size-checked and stored as is.
CONV_ID_RE = re.compile(r"^(dm_[0-9a-f]{24}|gr_[0-9A-Za-z_-]{22}|sc_[0-9A-Za-z_-]{22})$")
MSG_ID_RE = re.compile(r"^[0-9A-Za-z_-]{16,32}$")
_B64 = re.compile(r"^[0-9A-Za-z_-]*$")
PUBKEY_LEN = 87          # a P-256 public key (65 bytes) in base64url
LINK_TTL = 600
_links = {}              # device-link requests: id -> {"user", "pub", "device", "created", "state", "x", "blob"}

def _b64(v, lo, hi): return isinstance(v, str) and lo <= len(v) <= hi and bool(_B64.match(v))

def _sealed(v, max_ct=8000):
    """{iv, ct} as sent by the apps: a 12-byte IV and AES-GCM ciphertext, both base64url."""
    return isinstance(v, dict) and _b64(v.get("iv"), 16, 16) and _b64(v.get("ct"), 22, max_ct)

def e2ee_public(rec):
    e = rec.get("e2ee")
    return {"enc": e["enc"], "sig": e["sig"], "fp": e["fp"], "v": e.get("v", 1)} if e else None

@app.route("/api/chat/keys", methods=["GET", "POST"])
def chat_keys():
    u = _me()
    if request.method == "GET":
        names = [n for n in (request.args.get("users") or "").lower().split(",")[:100] if USERNAME_RE.match(n)]
        with users_lock:
            return jsonify({"keys": {n: e2ee_public(users_data[n]) if n in users_data else None for n in names}})
    d = _json()
    if not (_b64(d.get("enc"), PUBKEY_LEN, PUBKEY_LEN) and _b64(d.get("sig"), PUBKEY_LEN, PUBKEY_LEN)
            and re.fullmatch(r"[0-9a-f]{64}", str(d.get("fp") or "")) and _sealed(d.get("backup"), 4000)
            and _b64((d.get("backup") or {}).get("salt"), 22, 22)):
        return jsonify({"error": "Those keys aren't in the expected format."}), 400
    with users_lock:
        rec = users_data[u]
        cur = rec.get("e2ee")
        if cur and cur["fp"] != d["fp"] and not d.get("reset"):
            return jsonify({"error": "Private messages are already set up for this account.", "exists": True}), 409
        rec["e2ee"] = {"enc": d["enc"], "sig": d["sig"], "fp": d["fp"], "created": time.time(),
                       "v": (cur.get("v", 1) + (cur["fp"] != d["fp"])) if cur else 1,
                       "backup": {k: d["backup"][k] for k in ("salt", "iv", "ct")}}
        save_users(u)
        friends = list(social_rec(rec)["friends"])
    if cur and cur["fp"] != d["fp"]:
        activity("account", "Reset their message keys; messages sent before can't be read on their devices anymore", u)
        bump([u] + friends + conversation_peers(u), "c", "f")
    return jsonify({"ok": True})

@app.route("/api/chat/backup", methods=["GET", "POST"])
def chat_backup():
    u = _me()
    with users_lock:
        e = users_data[u].get("e2ee")
        if not e: return jsonify({"error": "Private messages aren't set up yet."}), 404
        if request.method == "POST":
            b = _json().get("backup")
            if not (_sealed(b, 4000) and _b64(b.get("salt"), 22, 22)): return jsonify({"error": "Bad backup."}), 400
            e["backup"] = {k: b[k] for k in ("salt", "iv", "ct")}
            save_users(u)
        return jsonify({"backup": e.get("backup"), "fp": e["fp"]})

def _purge_links():
    for lid in [k for k, v in _links.items() if time.time() - v["created"] > LINK_TTL]: _links.pop(lid, None)

@app.route("/api/chat/link", methods=["POST"])
def chat_link_create():
    """A new device asks the account's other devices for its message keys."""
    u = _me()
    pub = _json().get("pub")
    if not _b64(pub, PUBKEY_LEN, PUBKEY_LEN): return jsonify({"error": "Bad key."}), 400
    _purge_links()
    if sum(1 for l in _links.values() if l["user"] == u) >= 5 or not rate_ok(("link", u), 20, 3600):
        return jsonify({"error": "Too many devices are waiting. Try again in a few minutes."}), 429
    lid = secrets.token_urlsafe(12)
    _links[lid] = {"user": u, "pub": pub, "device": device_label(request.headers.get("User-Agent", "")), "created": time.time(), "state": "pending"}
    bump(u, "l")
    return jsonify({"id": lid, "expires": _links[lid]["created"] + LINK_TTL})

@app.route("/api/chat/links")
def chat_links():
    u = _me()
    _purge_links()
    return jsonify({"links": [{"id": k, "pub": v["pub"], "device": v["device"], "created": v["created"]}
                              for k, v in _links.items() if v["user"] == u and v["state"] == "pending"]})

@app.route("/api/chat/link/<lid>", methods=["GET"])
def chat_link_state(lid):
    u = _me()
    l = _links.get(lid)
    if not l or l["user"] != u or time.time() - l["created"] > LINK_TTL: return jsonify({"state": "expired"})
    return jsonify({"state": l["state"], **({"x": l["x"], "blob": l["blob"]} if l["state"] == "approved" else {})})

@app.route("/api/chat/link/<lid>/<action>", methods=["POST"])
def chat_link_answer(lid, action):
    u = _me()
    l = _links.get(lid)
    if not l or l["user"] != u or l["state"] != "pending" or time.time() - l["created"] > LINK_TTL:
        return jsonify({"error": "That request has expired."}), 404
    if action == "approve":
        d = _json()
        if not (_b64(d.get("x"), PUBKEY_LEN, PUBKEY_LEN) and _sealed(d.get("blob"), 4000)): return jsonify({"error": "Bad keys."}), 400
        l.update(state="approved", x=d["x"], blob={"iv": d["blob"]["iv"], "ct": d["blob"]["ct"]})
        activity("account", f"Linked a new device for private messages ({l['device']})", u)
    elif action == "deny": l["state"] = "denied"
    else: abort(404)
    bump(u, "l")
    return jsonify({"ok": True})

def conv_load(cid):
    if not CONV_ID_RE.match(cid or ""): return None
    with _db_lock: row = db().execute("SELECT data FROM conversations WHERE id = ?", (cid,)).fetchone()
    return json.loads(row[0]) if row else None

def conv_save(c):
    c["updated"] = time.time()
    with _db_lock:
        conn = db()
        conn.execute("BEGIN")
        try:
            conn.execute("INSERT INTO conversations (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, updated=excluded.updated",
                         (c["id"], json.dumps(c), c["updated"]))
            have = {r[0] for r in conn.execute("SELECT user FROM conv_members WHERE conv = ?", (c["id"],))}
            keep = set(c["members"]) - set(c.get("gone") or [])
            conn.executemany("INSERT INTO conv_members (conv, user) VALUES (?, ?)", [(c["id"], m) for m in keep - have])
            conn.executemany("DELETE FROM conv_members WHERE conv = ? AND user = ?", [(c["id"], m) for m in have - keep])
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise

def conversation_peers(u):
    with _db_lock:
        rows = db().execute("SELECT DISTINCT o.user FROM conv_members m JOIN conv_members o ON o.conv = m.conv WHERE m.user = ? AND o.user != ?", (u, u)).fetchall()
    return [r[0] for r in rows]

def chat_unread(u):
    with _db_lock:
        row = db().execute("SELECT COUNT(*) FROM messages msg JOIN conv_members m ON m.conv = msg.conv AND m.user = ? "
                           "WHERE msg.seq > m.read_seq AND msg.sender != ? AND msg.seq > m.hidden_seq AND msg.data NOT LIKE '%\"deleted\": true%'", (u, u)).fetchone()
    return row[0] if row else 0

def _msg_out(seq, sender, ts, data, expires=None):
    out = dict(json.loads(data), seq=seq, sender=sender, ts=ts)
    if expires: out["expires"] = expires
    return out

def conv_views(u, cids=None):
    """The listener's conversations with their people, keys, read markers, newest message and unread count."""
    with _db_lock:
        conn = db()
        mine = conn.execute("SELECT conv, read_seq, hidden_seq FROM conv_members WHERE user = ?", (u,)).fetchall()
        mine = {r[0]: (r[1], r[2]) for r in mine if cids is None or r[0] in cids}
        if not mine: return []
        marks = ",".join("?" * len(mine))
        ids = list(mine)
        convs = {cid: json.loads(data) for cid, data in conn.execute(f"SELECT id, data FROM conversations WHERE id IN ({marks})", ids)}
        reads = collections.defaultdict(dict)
        for cid, user, seq in conn.execute(f"SELECT conv, user, read_seq FROM conv_members WHERE conv IN ({marks})", ids): reads[cid][user] = seq
        last = {cid: _msg_out(seq, sender, ts, data) for cid, seq, sender, ts, data in conn.execute(
            f"SELECT m.conv, m.seq, m.sender, m.ts, m.data FROM messages m JOIN (SELECT conv, MAX(seq) s FROM messages WHERE conv IN ({marks}) GROUP BY conv) t "
            "ON m.conv = t.conv AND m.seq = t.s", ids)}
        unsent = collections.defaultdict(list)
        for cid, mid in conn.execute(f"SELECT conv, id FROM messages WHERE conv IN ({marks}) AND ts > ? AND data LIKE '%\"deleted\": true%'", ids + [time.time() - 7 * 86400]):
            unsent[cid].append(mid)
        unread = dict(conn.execute(f"SELECT m.conv, COUNT(*) FROM messages m JOIN conv_members c ON c.conv = m.conv AND c.user = ? WHERE m.conv IN ({marks}) "
                                   "AND m.seq > c.read_seq AND m.seq > c.hidden_seq AND m.sender != ? AND m.data NOT LIKE '%\"deleted\": true%' GROUP BY m.conv",
                                   [u] + ids + [u]).fetchall())
    out = []
    with users_lock:
        for cid, c in convs.items():
            read_seq, hidden = mine[cid]
            lm = last.get(cid)
            if cids is None and c["kind"] == "dm" and hidden and (not lm or lm["seq"] <= hidden): continue
            people = set(c["members"]) | {e.get("by") for e in c.get("events", [])} | {e.get("user") for e in c.get("events", [])}
            out.append(dict(c, reads=reads[cid], last=lm if lm and lm["seq"] > hidden else None, unread=unread.get(cid, 0), hidden=hidden, unsent=unsent[cid],
                            people={p: dict(user_card(p), keys=e2ee_public(users_data[p])) for p in people if p in users_data}))
    out.sort(key=lambda c: -((c["last"] or {}).get("ts") or c.get("created") or 0))
    return out

def _conv_or_404(cid, u):
    c = conv_load(cid)
    if not c or u not in c["members"] or u in (c.get("gone") or []): abort(Response(json.dumps({"error": "That conversation isn't available."}), 404, mimetype="application/json"))
    return c

@app.route("/api/chat/conversations")
def chat_conversations():
    return jsonify({"conversations": conv_views(_me())})

@app.route("/api/chat/<cid>")
def chat_conversation(cid):
    u = _me()
    _conv_or_404(cid, u)
    return jsonify(conv_views(u, {cid})[0])

@app.route("/api/chat/dm", methods=["POST"])
def chat_dm():
    u = _me()
    other = str(_json().get("username") or "").lower()
    with users_lock:
        if other not in users_data or other == u: return jsonify({"error": "There's no one with that username."}), 404
        if blocked_either(u, other): return jsonify({"error": "You can't message this person."}), 403
        known = relation(u, other) == "friend"
    a, b = sorted([u, other])
    cid = "dm_" + hashlib.sha256(f"{a}\0{b}".encode()).hexdigest()[:24]
    with SOCIAL_LOCK:
        c = conv_load(cid)
        if not c:
            if not known: return jsonify({"error": "You can message people once you're friends."}), 403
            c = {"id": cid, "kind": "dm", "members": [a, b], "created_by": u, "created": time.time(), "events": [], "keys": []}
            conv_save(c)
            bump([a, b], "c")
        elif u in (c.get("gone") or []) or other in (c.get("gone") or []):
            return jsonify({"error": "This account no longer exists."}), 404
    return jsonify(conv_views(u, {cid})[0])

# --- Secret chats: one device each ---
# Like a direct message, but its keys are sealed to one device on each side instead of to the accounts: the device that
# started it and the one the other person first opens it on. Other devices signed in to either account (and anyone who
# learns a password or recovery key) can't read it. Each device key is vouched for by its account's signing key, which
# the apps check, and the key changes in the chat must be signed by one of its two devices. The server records which
# devices those are, once, and refuses keys from any other device of the same account.
DEVICE_ID_RE = re.compile(r"^[0-9A-Za-z_-]{16}$")

def _device_ok(dev):
    return (isinstance(dev, dict) and DEVICE_ID_RE.match(str(dev.get("id") or "")) and _b64(dev.get("enc"), PUBKEY_LEN, PUBKEY_LEN)
            and _b64(dev.get("sig"), PUBKEY_LEN, PUBKEY_LEN) and _b64(dev.get("cert"), 40, 200) and len(str(dev.get("label") or "")) <= 80)

def _device(dev):
    return {k: str(dev.get(k) or "")[:200] for k in ("id", "enc", "sig", "cert", "label")}

@app.route("/api/chat/secret", methods=["POST"])
def chat_secret():
    u = _me()
    d = _json()
    other = str(d.get("username") or "").lower()
    if not _device_ok(d.get("device")): return jsonify({"error": "This device's keys aren't in the expected format."}), 400
    with users_lock:
        if other not in users_data or other == u: return jsonify({"error": "There's no one with that username."}), 404
        if blocked_either(u, other): return jsonify({"error": "You can't message this person."}), 403
        if relation(u, other) != "friend": return jsonify({"error": "You can start a secret chat once you're friends."}), 403
    if not rate_ok(("secret", u), 30, 3600): return jsonify({"error": "You've started a lot of secret chats. Try again later."}), 429
    cid = "sc_" + secrets.token_urlsafe(16)
    with SOCIAL_LOCK:
        c = {"id": cid, "kind": "secret", "members": sorted([u, other]), "created_by": u, "created": time.time(), "events": [], "keys": [],
             "devices": {u: _device(d["device"])}}
        conv_save(c)
    bump([u, other], "c")
    return jsonify(conv_views(u, {cid})[0])

@app.route("/api/chat/<cid>/accept", methods=["POST"])
def chat_secret_accept(cid):
    """The other person opens a secret chat on the device that will be its only one on their side."""
    u = _me()
    dev = _json().get("device")
    if not _device_ok(dev): return jsonify({"error": "This device's keys aren't in the expected format."}), 400
    with SOCIAL_LOCK:
        c = _conv_or_404(cid, u)
        if c["kind"] != "secret": return jsonify({"error": "That isn't a secret chat."}), 400
        if u in c["devices"]: return jsonify({"error": "This secret chat is already open on another of your devices.", "elsewhere": True}), 409
        c["devices"][u] = _device(dev)
        conv_save(c)
    bump(c["members"], "c")
    return jsonify(conv_views(u, {cid})[0])

def _event_ok(ev, u, n):
    return (isinstance(ev, dict) and ev.get("by") == u and ev.get("n") == n and ev.get("t") in ("create", "add", "remove", "leave", "title")
            and _b64(ev.get("sig"), 40, 200) and _b64(ev.get("prev", ""), 0, 43) and isinstance(ev.get("ts"), int) and len(json.dumps(ev)) < 12000)

def group_admin(c):
    """The creator while they're in the group, else whoever joined earliest (members are kept in join order)."""
    return c["members"][0] if c["members"] else None

@app.route("/api/chat/groups", methods=["POST"])
def chat_group_create():
    u = _me()
    ev = _json().get("event") or {}
    cid, members = ev.get("conv"), ev.get("members")
    if not (_event_ok(ev, u, 0) and ev.get("t") == "create" and isinstance(cid, str) and cid.startswith("gr_") and CONV_ID_RE.match(cid)
            and isinstance(members, list) and members and members[0] == u and len(set(members)) == len(members)):
        return jsonify({"error": "That group couldn't be created."}), 400
    limit = int(cfg().get("chat_group_max") or 32)
    if not 3 <= len(members) <= limit: return jsonify({"error": f"Groups have 3 to {limit} people."}), 400
    with users_lock:
        friends = set(social_rec(users_data[u])["friends"])
    if any(m not in friends for m in members[1:]): return jsonify({"error": "You can only add friends to a group."}), 403
    with SOCIAL_LOCK:
        if conv_load(cid): return jsonify({"error": "That group already exists."}), 409
        if not rate_ok(("group", u), 30, 3600): return jsonify({"error": "You've made a lot of groups. Try again later."}), 429
        c = {"id": cid, "kind": "group", "members": members, "created_by": u, "created": time.time(), "events": [ev], "keys": []}
        conv_save(c)
    bump(members, "c")
    return jsonify(conv_views(u, {cid})[0])

@app.route("/api/chat/<cid>/events", methods=["POST"])
def chat_event(cid):
    u = _me()
    ev = _json().get("event") or {}
    with SOCIAL_LOCK:
        c = _conv_or_404(cid, u)
        before = set(c["members"])
        if c["kind"] != "group" or not _event_ok(ev, u, len(c["events"])) or ev.get("conv") != cid:
            return jsonify({"error": "That change couldn't be made.", "stale": True}), 409
        t, target = ev["t"], ev.get("user")
        if t == "add":
            with users_lock: ok = target in social_rec(users_data[u])["friends"] and target not in c["members"]
            if not ok: return jsonify({"error": "You can only add friends who aren't in the group yet."}), 403
            if len(c["members"]) >= int(cfg().get("chat_group_max") or 32): return jsonify({"error": "This group is full."}), 400
            c["members"].append(target)
        elif t == "remove":
            if group_admin(c) != u or target not in c["members"] or target == u: return jsonify({"error": "Only the group's admin can remove people."}), 403
            c["members"].remove(target)
        elif t == "leave":
            c["members"].remove(u)
        elif t == "title":
            if not _sealed(ev.get("title"), 800) or not isinstance(ev.get("v"), int): return jsonify({"error": "Bad name."}), 400
        else:
            return jsonify({"error": "That change couldn't be made."}), 400
        c["events"].append(ev)
        conv_save(c)
    bump(before | set(c["members"]), "c")
    return jsonify(conv_views(u, {cid})[0] if u in c["members"] else {"ok": True, "left": True})

@app.route("/api/chat/<cid>/keys", methods=["POST"])
def chat_conv_key(cid):
    u = _me()
    k = _json().get("key") or {}
    with SOCIAL_LOCK:
        c = _conv_or_404(cid, u)
        members = [m for m in c["members"] if m not in (c.get("gone") or [])]
        latest = c["keys"][-1]["v"] if c["keys"] else 0
        wraps, fps = k.get("wraps"), k.get("fps")
        if k.get("v") != latest + 1 or k.get("ev") != len(c["events"]) or sorted(k.get("members") or []) != sorted(members):
            return jsonify({"error": "Someone changed this conversation. Try again.", "stale": True, "conv": conv_views(u, {cid})[0]}), 409
        if not (k.get("by") == u and k.get("conv") == cid and isinstance(k.get("ts"), int) and _b64(k.get("sig"), 40, 200)
                and isinstance(wraps, dict) and set(wraps) == set(members) and isinstance(fps, dict) and set(fps) == set(members)
                and all(_sealed(w, 120) and _b64(w.get("e"), PUBKEY_LEN, PUBKEY_LEN) for w in wraps.values())
                and all(re.fullmatch(r"[0-9a-f]{64}", str(f)) for f in fps.values())):
            return jsonify({"error": "That key couldn't be saved."}), 400
        fields = ("v", "conv", "by", "ts", "ev", "members", "wraps", "fps", "sig")
        if c["kind"] == "secret":
            devs = c.get("devices") or {}
            if set(devs) != set(members): return jsonify({"error": "Waiting for the other person to open this secret chat."}), 409
            if k.get("dev") != devs[u]["id"] or not _b64(k.get("dsig"), 40, 200):
                return jsonify({"error": "This secret chat is open on another of your devices.", "elsewhere": True}), 403
            fields += ("dev", "dsig")
        c["keys"].append({x: k[x] for x in fields})
        conv_save(c)
    bump(members, "c")
    return jsonify(conv_views(u, {cid})[0])

@app.route("/api/chat/<cid>/messages", methods=["GET", "POST"])
def chat_messages(cid):
    u = _me()
    c = _conv_or_404(cid, u)
    if request.method == "GET":
        after, before = request.args.get("after", type=int), request.args.get("before", type=int)
        limit = max(1, min(100, request.args.get("limit", 50, type=int)))
        with _db_lock:
            hidden = (db().execute("SELECT hidden_seq FROM conv_members WHERE conv = ? AND user = ?", (cid, u)).fetchone() or (0,))[0]
            live = time.time()
            if after is not None:
                rows = db().execute("SELECT seq, sender, ts, data, expires FROM messages WHERE conv = ? AND seq > ? AND seq > ? AND (expires IS NULL OR expires > ?) "
                                    "ORDER BY seq LIMIT ?", (cid, after, hidden, live, limit)).fetchall()
            else:
                rows = db().execute("SELECT seq, sender, ts, data, expires FROM messages WHERE conv = ? AND seq < ? AND seq > ? AND (expires IS NULL OR expires > ?) "
                                    "ORDER BY seq DESC LIMIT ?", (cid, before or 2 ** 62, hidden, live, limit)).fetchall()[::-1]
        return jsonify({"messages": [_msg_out(*r) for r in rows], "more": after is None and len(rows) == limit})
    d = _json()
    latest = c["keys"][-1]["v"] if c["keys"] else 0
    if c["kind"] in ("dm", "secret"):
        other = next(m for m in c["members"] if m != u)
        with users_lock:
            if other in (c.get("gone") or []) or other not in users_data: return jsonify({"error": "This account no longer exists."}), 404
            if blocked_either(u, other): return jsonify({"error": "You can't message this person."}), 403
    if not latest or d.get("v") != latest:
        return jsonify({"error": "This conversation's key changed. Try again.", "stale": True, "conv": conv_views(u, {cid})[0]}), 409
    if not (MSG_ID_RE.match(str(d.get("id") or "")) and _sealed(d, 24000) and _b64(d.get("sig"), 40, 200)):
        return jsonify({"error": "That message couldn't be sent."}), 400
    files = d.get("files") or []
    if not (isinstance(files, list) and len(files) <= 10 and all(isinstance(f, str) and FILE_ID_RE.match(f) for f in files)):
        return jsonify({"error": "That message couldn't be sent."}), 400
    if not rate_ok(("msg", u), 120, 60): return jsonify({"error": "You're sending messages too fast. Wait a moment."}), 429
    ts = time.time()
    ttl = int(c.get("ttl") or 0)
    expires = ts + ttl if ttl else None
    data = json.dumps({"id": d["id"], "v": d["v"], "iv": d["iv"], "ct": d["ct"], "sig": d["sig"]})
    with _db_lock:
        conn = db()
        conn.execute("BEGIN")
        try:
            if files:
                marks = ",".join("?" * len(files))
                ok = conn.execute(f"SELECT COUNT(*) FROM files WHERE id IN ({marks}) AND conv = ? AND sender = ? AND ready = 1 AND msg IS NULL",
                                  files + [cid, u]).fetchone()[0]
                if ok != len(set(files)):
                    conn.execute("ROLLBACK")
                    return jsonify({"error": "An attachment is missing. Try sending it again."}), 400
                conn.execute(f"UPDATE files SET msg = ? WHERE id IN ({marks})", [d["id"]] + files)
            cur = conn.execute("INSERT INTO messages (id, conv, sender, ts, data, expires) VALUES (?, ?, ?, ?, ?, ?)", (d["id"], cid, u, ts, data, expires))
            seq = cur.lastrowid
            conn.execute("UPDATE conv_members SET read_seq = ? WHERE conv = ? AND user = ?", (seq, cid, u))
            conn.execute("COMMIT")
        except sqlite3.IntegrityError:
            conn.execute("ROLLBACK")
            return jsonify({"error": "That message was already sent."}), 409
        except Exception:
            conn.execute("ROLLBACK")
            raise
    bump(c["members"], "c")
    return jsonify({"message": _msg_out(seq, u, ts, data, expires)})

@app.route("/api/chat/<cid>/messages/<mid>", methods=["DELETE"])
def chat_message_delete(cid, mid):
    u = _me()
    c = _conv_or_404(cid, u)
    with _db_lock:
        row = db().execute("SELECT sender FROM messages WHERE conv = ? AND id = ?", (cid, mid)).fetchone()
        if not row: return jsonify({"error": "That message isn't there anymore."}), 404
        if row[0] != u: return jsonify({"error": "You can only unsend your own messages."}), 403
        db().execute("UPDATE messages SET data = ? WHERE conv = ? AND id = ?", (json.dumps({"id": mid, "deleted": True}), cid, mid))
    media_drop("msg = ?", (mid,))
    bump(c["members"], "c")
    return jsonify({"ok": True})

# --- Encrypted attachments ---
# Photos, videos and voice messages are encrypted on the sender's device with a key of their own, which travels inside
# the (end-to-end encrypted) message. The server gets numbered chunks of ciphertext, stores each as a file under
# CHAT_DIR/media, and hands them back to the conversation's members. It never sees the key, the file name or the type
# beyond "image", "video" or "voice", which it needs for the admin's limits.
CHAT_CHUNK = 512 * 1024           # plaintext bytes per chunk: small enough for default proxy body limits (nginx: 1 MB)
CHUNK_TAG = 16                    # AES-GCM adds a 16-byte tag to each chunk
FILE_ID_RE = re.compile(r"^[0-9A-Za-z_-]{22}$")
MEDIA_KINDS = {"image": "chat_media_images", "video": "chat_media_videos", "voice": "chat_media_voice"}
MB = 1024 * 1024

def media_max(): return max(1, int(cfg().get("chat_media_max_mb") or 100)) * MB

def media_dir(fid): return CHAT_MEDIA_DIR / fid[:2] / fid

def media_drop(where, args):
    """Forget attachments matching a WHERE clause on the files table, and remove their chunks."""
    with _db_lock:
        ids = [r[0] for r in db().execute(f"SELECT id FROM files WHERE {where}", args)]
        if ids: db().executemany("DELETE FROM files WHERE id = ?", [(i,) for i in ids])
    for fid in ids: shutil.rmtree(media_dir(fid), ignore_errors=True)
    return len(ids)

def _file_or_404(cid, fid):
    if not FILE_ID_RE.match(fid or ""): abort(404)
    with _db_lock:
        row = db().execute("SELECT sender, size, chunks, ready FROM files WHERE id = ? AND conv = ?", (fid, cid)).fetchone()
    if not row: abort(Response(json.dumps({"error": "That attachment isn't available anymore."}), 404, mimetype="application/json"))
    return row

def chunk_len(size, chunks, n):
    return (CHAT_CHUNK if n < chunks - 1 else size - CHAT_CHUNK * (chunks - 1)) + CHUNK_TAG

@app.route("/api/chat/<cid>/files", methods=["POST"])
def chat_file_create(cid):
    u = _me()
    c = _conv_or_404(cid, u)
    d = _json()
    kind, size = d.get("kind"), d.get("size")
    if kind not in MEDIA_KINDS: return jsonify({"error": "That kind of file can't be sent."}), 400
    if not cfg().get(MEDIA_KINDS[kind], True):
        return jsonify({"error": {"image": "Photos", "video": "Videos", "voice": "Voice messages"}[kind] + " are turned off on this server."}), 403
    if not isinstance(size, int) or size < 1: return jsonify({"error": "Bad size."}), 400
    if size > media_max(): return jsonify({"error": f"Attachments can be up to {media_max() // MB} MB on this server."}), 413
    if c["kind"] in ("dm", "secret"):
        other = next(m for m in c["members"] if m != u)
        with users_lock:
            if blocked_either(u, other): return jsonify({"error": "You can't message this person."}), 403
    quota = int(cfg().get("chat_media_quota_mb") or 0) * MB
    with _db_lock: used = db().execute("SELECT COALESCE(SUM(size), 0) FROM files WHERE sender = ?", (u,)).fetchone()[0]
    if quota and used + size > quota:
        return jsonify({"error": f"You've used your {quota // MB} MB for attachments. Unsend some older photos or videos to make room.", "quota": True}), 413
    if not rate_ok(("file", u), 120, 3600): return jsonify({"error": "You've sent a lot of attachments. Try again later."}), 429
    fid, chunks = secrets.token_urlsafe(16), -(-size // CHAT_CHUNK)
    media_dir(fid).mkdir(parents=True, exist_ok=True)
    with _db_lock:
        db().execute("INSERT INTO files (id, conv, sender, ts, kind, size, chunks) VALUES (?, ?, ?, ?, ?, ?, ?)", (fid, cid, u, time.time(), kind, size, chunks))
    return jsonify({"id": fid, "chunk": CHAT_CHUNK, "chunks": chunks})

@app.route("/api/chat/<cid>/files/<fid>/<int:n>", methods=["GET", "PUT"])
def chat_file_chunk(cid, fid, n):
    u = _me()
    _conv_or_404(cid, u)
    sender, size, chunks, ready = _file_or_404(cid, fid)
    if not 0 <= n < chunks: abort(404)
    path = media_dir(fid) / f"{n}.bin"
    if request.method == "GET":
        if not ready or not path.is_file(): abort(404)
        r = send_file(str(path), mimetype="application/octet-stream", conditional=True)
        r.headers["Cache-Control"] = "private, max-age=31536000, immutable"
        return r
    if sender != u or ready: return jsonify({"error": "That attachment can't be changed."}), 403
    want = chunk_len(size, chunks, n)
    if request.content_length not in (None, want): return jsonify({"error": "Wrong chunk size."}), 400
    tmp, got = path.with_suffix(f".{secrets.token_hex(4)}.part"), 0
    try:
        with open(tmp, "wb") as f:
            while True:
                piece = request.stream.read(min(65536, want + 1 - got))
                if not piece: break
                got += len(piece)
                if got > want: break
                f.write(piece)
        if got != want:
            tmp.unlink(missing_ok=True)
            return jsonify({"error": "Wrong chunk size."}), 400
        os.replace(tmp, path)
    except OSError as ex:
        tmp.unlink(missing_ok=True)
        print(f"[ERROR] Couldn't save an attachment chunk in {CHAT_MEDIA_DIR}: {ex}")
        return jsonify({"error": "The server couldn't store that attachment."}), 507
    return jsonify({"ok": True})

@app.route("/api/chat/<cid>/files/<fid>/done", methods=["POST"])
def chat_file_done(cid, fid):
    u = _me()
    _conv_or_404(cid, u)
    sender, size, chunks, ready = _file_or_404(cid, fid)
    if sender != u: abort(403)
    d = media_dir(fid)
    missing = [n for n in range(chunks) if not (d / f"{n}.bin").is_file() or (d / f"{n}.bin").stat().st_size != chunk_len(size, chunks, n)]
    if missing: return jsonify({"error": "Some of the attachment didn't arrive.", "missing": missing[:100]}), 409
    with _db_lock: db().execute("UPDATE files SET ready = 1 WHERE id = ?", (fid,))
    return jsonify({"ok": True})

# --- Disappearing messages ---
TTL_CHOICES = (0, 3600, 86400, 7 * 86400, 28 * 86400)

@app.route("/api/chat/<cid>/ttl", methods=["POST"])
def chat_ttl(cid):
    """Messages sent after this disappear, for everyone, once they're this old. Anyone in the chat can change it."""
    u = _me()
    ttl = _json().get("ttl")
    if ttl not in TTL_CHOICES: return jsonify({"error": "Pick one of the offered times."}), 400
    with SOCIAL_LOCK:
        c = _conv_or_404(cid, u)
        if int(c.get("ttl") or 0) != ttl:
            c["ttl"] = ttl
            c["ttl_log"] = (c.get("ttl_log") or [])[-19:] + [{"ttl": ttl, "by": u, "ts": time.time()}]
            conv_save(c)
            bump(c["members"], "c")
    return jsonify(conv_views(u, {cid})[0])

def chat_expiry():
    """Remove disappearing messages (and their attachments) as they expire, and uploads nobody finished."""
    while True:
        time.sleep(30)
        try:
            now = time.time()
            with _db_lock:
                gone = db().execute("SELECT id, conv FROM messages WHERE expires IS NOT NULL AND expires <= ?", (now,)).fetchall()
                if gone: db().execute("DELETE FROM messages WHERE expires IS NOT NULL AND expires <= ?", (now,))
            for mid, _ in gone: media_drop("msg = ?", (mid,))
            if gone:
                convs = {cv for _, cv in gone}
                for cv in convs:
                    c = conv_load(cv)
                    if c: bump(c["members"], "c")
            media_drop("msg IS NULL AND ts < ?", (now - 86400,))
        except Exception as ex:
            print(f"[ERROR] Disappearing messages cleanup failed: {ex}")

def media_stats():
    with _db_lock: n, size = db().execute("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE ready = 1").fetchone()
    return {"media_files": n, "media_bytes": size, "chat_dir": str(CHAT_DIR)}

@app.route("/api/chat/<cid>/read", methods=["POST"])
def chat_read(cid):
    u = _me()
    c = _conv_or_404(cid, u)
    seq = _json().get("seq")
    if not isinstance(seq, int): return jsonify({"error": "Bad position."}), 400
    with _db_lock:
        cur = db().execute("UPDATE conv_members SET read_seq = ? WHERE conv = ? AND user = ? AND read_seq < ?", (seq, cid, u, seq))
    if cur.rowcount: bump(c["members"], "c")
    return jsonify({"ok": True})

@app.route("/api/chat/<cid>/hide", methods=["POST"])
def chat_hide(cid):
    """Clear a chat for this listener only: earlier messages disappear from their list and devices."""
    u = _me()
    _conv_or_404(cid, u)
    with _db_lock:
        top = db().execute("SELECT COALESCE(MAX(seq), 0) FROM messages WHERE conv = ?", (cid,)).fetchone()[0]
        db().execute("UPDATE conv_members SET hidden_seq = ?, read_seq = MAX(read_seq, ?) WHERE conv = ? AND user = ?", (top, top, cid, u))
    bump(u, "c")
    return jsonify({"ok": True})

# --- Account removal, retention and admin numbers ---
def social_forget(u):
    """Remove an account from friends lists, playlists and conversations (called before the account is deleted)."""
    touched = set()
    with users_lock:
        for name, rec in users_data.items():
            if name == u: continue
            s = social_rec(rec)
            if any(u in s[k] for k in ("friends", "in", "out", "blocked")):
                for k in ("friends", "in", "out", "blocked"): _drop(s[k], u)
                touched.add(name)
    with SOCIAL_LOCK:
        for pl in _pl_rows():
            if pl["owner"] == u:
                if pl["collaborators"]:
                    pl["owner"] = pl["collaborators"].pop(0); pl_save(pl); touched.update(pl_members(pl))
                else: pl_delete(pl["id"])
            elif u in pl["collaborators"]:
                _drop(pl["collaborators"], u); pl_save(pl); touched.update(pl_members(pl))
        with _db_lock: cids = [r[0] for r in db().execute("SELECT conv FROM conv_members WHERE user = ?", (u,))]
        for cid in cids:
            c = conv_load(cid)
            if not c: continue
            if c["kind"] == "group" and u in c["members"]:
                c["members"].remove(u)
                c["events"].append({"t": "gone", "user": u, "n": len(c["events"]), "by": None, "ts": int(time.time() * 1000)})
            else:
                c["gone"] = sorted(set(c.get("gone") or []) | {u})
            conv_save(c)
            touched.update(c["members"])
    for k in [k for k, v in _links.items() if v["user"] == u]: _links.pop(k, None)
    _presence.pop(u, None)
    with _db_lock:
        db().execute("DELETE FROM plays WHERE user = ?", (u,))
        db().execute("DELETE FROM daily WHERE user = ?", (u,))
        db().execute("DELETE FROM events WHERE user = ?", (u,))
        db().execute("DELETE FROM plugin_store WHERE user = ?", (u,))
    bump(touched, "f", "c", "p")

def social_janitor():
    while True:
        time.sleep(3600)
        try:
            _purge_links()
            days = int(cfg().get("chat_retention_days") or 0)
            if days > 0:
                with _db_lock: n = db().execute("DELETE FROM messages WHERE ts < ?", (time.time() - days * 86400,)).rowcount
                if n: print(f"[INFO] Deleted {n} messages older than {days} days")
                media_drop("ts < ?", (time.time() - days * 86400,))
        except Exception as ex:
            print(f"[ERROR] Social cleanup failed: {ex}")

def social_stats():
    with users_lock:
        friendships = sum(len(social_rec(r)["friends"]) for r in users_data.values()) // 2
        keys = sum(1 for r in users_data.values() if r.get("e2ee"))
    with _db_lock:
        conn = db()
        convs = conn.execute("SELECT COUNT(*) FROM conversations").fetchone()[0]
        msgs = conn.execute("SELECT COUNT(*), COALESCE(SUM(LENGTH(data)), 0) FROM messages").fetchone()
        pls = conn.execute("SELECT COUNT(*) FROM shared_playlists").fetchone()[0]
    return dict({"friendships": friendships, "messaging": keys, "conversations": convs, "messages": msgs[0], "message_bytes": msgs[1], "collab_playlists": pls},
                **media_stats())

# ============================================================
# LIBRARY SHARING BETWEEN SERVERS
# ============================================================
# An admin shares this server's library by making a share key and giving it, with this server's address, to
# another server's admin. That server connects with the key, and its listeners see the shared music in their
# library (paths start with "@<connection id>/"). It fetches songs and artwork from here on their behalf, so this
# server only ever talks to that server, never to its listeners. Either side can stop at any time: revoking the key
# here, or removing the connection there. Sharing the other way is an offer the other admin accepts.
# Only this server's own music is shared, never music other servers share with it.
FED_FILE = CONFIG_DIR / "federation.json"
FED_DIR = CONFIG_DIR / "federation"
FED_REMOTE_RE = re.compile(r"^@(r[0-9a-z]{6})/(.+)$", re.S)
_fed_lock = threading.RLock()
_fed = {"state": None}
_fed_libs = {}           # connection id -> the shared library as last fetched
_fed_nocover = {}        # remote path -> when it last had no artwork
_fed_kick = threading.Event()

def fed_state():
    with _fed_lock:
        if _fed["state"] is None:
            st = _load_json_file(FED_FILE, {})
            st = st if isinstance(st, dict) else {}
            for k in ("shares", "remotes", "offers"): st.setdefault(k, [])
            _fed["state"] = st
        return _fed["state"]

def fed_save():
    with _fed_lock:
        tmp = FED_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(_fed["state"], indent=1))
        os.chmod(tmp, 0o600)   # holds the keys other servers gave this one
        os.replace(tmp, FED_FILE)

def fed_on(): return cfg().get("federation_enabled", True)

def fed_self_url():
    return (cfg().get("public_url") or fed_state().get("self_url") or "").rstrip("/")

def fed_norm_url(url):
    url = str(url or "").strip().rstrip("/")
    if url and not re.match(r"https?://", url, re.I): url = "https://" + url
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.netloc: return ""
    return f"{p.scheme}://{p.netloc}{p.path.rstrip('/')}"

def fed_remote(rid):
    with _fed_lock: return next((r for r in fed_state()["remotes"] if r["id"] == rid), None)

def remote_of(rel):
    """(connection, path on the other server) for a shared song's path, or (None, None)."""
    m = FED_REMOTE_RE.match(rel or "")
    return (fed_remote(m.group(1)), m.group(2)) if m else (None, None)

def fed_library_entries():
    """Shared music from other servers as (path, entry) pairs for the library index."""
    out = []
    with _fed_lock:
        remotes = [dict(r) for r in fed_state()["remotes"] if r.get("enabled", True) and r.get("status") != "revoked"] if fed_on() else []
    for r in remotes:
        lib = _fed_libs.get(r["id"])
        if lib is None:
            lib = _load_json_file(FED_DIR / f"{r['id']}.json", {}) or {}
            _fed_libs[r["id"]] = lib
        for rel, item in (lib.get("tracks") or {}).items():
            if isinstance(item, dict) and isinstance(rel, str) and not rel.startswith("@"):
                out.append((f"@{r['id']}/{rel}", dict(item, src=r["id"], src_name=r.get("name") or "")))
    return out

def fed_entry(rel):
    """The library entry for a song another server shares, or None."""
    rem, orig = remote_of(rel)
    if not rem: return None
    lib = _fed_libs.get(rem["id"])
    if lib is None:
        lib = _load_json_file(FED_DIR / f"{rem['id']}.json", {}) or {}
        _fed_libs[rem["id"]] = lib
    e = (lib.get("tracks") or {}).get(orig)
    return e if isinstance(e, dict) else None

def library_entry(rel):
    with library_cache_lock: e = library_cache_data.get(rel)
    return e if isinstance(e, dict) else fed_entry(rel)

# --- This server sharing its library ---
def fed_share_from_request():
    auth = request.headers.get("Authorization", "")
    key = auth[7:].strip() if auth.startswith("Bearer ") else ""
    if not key or not fed_on(): return None
    h = token_hash(key)
    with _fed_lock:
        s = next((x for x in fed_state()["shares"] if hmac.compare_digest(x["hash"], h)), None)
        if s:
            name, url = str(request.headers.get("X-Axdio-Name") or "")[:80], fed_norm_url(request.headers.get("X-Axdio-Url"))
            now = time.time()
            changed = (name and name != s.get("peer_name")) or (url and url != s.get("peer_url")) or now - s.get("last_seen", 0) > 900
            s["last_seen"] = now
            if name: s["peer_name"] = name
            if url: s["peer_url"] = url
            if changed: fed_save()
    return s

def _fed_guard():
    s = fed_share_from_request()
    if not s: abort(Response(json.dumps({"error": "This share key isn't valid. It may have been revoked."}), 401, mimetype="application/json"))
    return s

def fed_local_version():
    with library_cache_lock:
        return f"{len(library_cache_data)}:{int(max((e.get('mtime') or 0 for e in library_cache_data.values() if isinstance(e, dict)), default=0))}"

@app.route("/api/federation/hello")
def fed_hello():
    _fed_guard()
    with library_cache_lock: n = len(library_cache_data)
    return jsonify({"app": "Axdio", "app_version": AXDIO_VERSION, "name": str(cfg().get("site_title") or "Axdio"), "version": fed_local_version(), "tracks": n})

@app.route("/api/federation/library")
def fed_library():
    _fed_guard()
    keys = ("title", "artist", "album", "album_artist", "track_number", "has_cover", "duration", "mtime")
    with library_cache_lock:
        tracks = {rel: {k: e[k] for k in keys if e.get(k) not in (None, "")} for rel, e in library_cache_data.items() if isinstance(e, dict)}
    return jsonify({"name": str(cfg().get("site_title") or "Axdio"), "version": fed_local_version(), "tracks": tracks})

@app.route("/api/federation/stream")
def fed_stream():
    s = _fed_guard()
    rel = request.args.get("path") or ""
    fp = resolve_safe_music_file(rel) if rel and not rel.startswith("@") else None
    if not fp or not fp.exists(): abort(404)
    with listeners_lock:
        listeners["shared:" + s["id"]] = {"ip": client_ip(), "ua": f"Shared library · {s.get('peer_name') or s.get('label') or 'another server'}",
                                          "last_seen": time.time(), "path": Path(rel).name, "status": "STREAMING", "is_playing": True}
    return stream_file_response(fp, rel, QUALITY_KBPS.get(request.args.get("q", "")))

@app.route("/api/federation/cover")
def fed_cover():
    _fed_guard()
    rel = request.args.get("path") or ""
    f = cover_file_for(rel) if rel and not rel.startswith("@") else None
    if not f: abort(404)
    return send_file(f, mimetype="image/jpeg", max_age=86400)

@app.route("/api/federation/offer", methods=["POST"])
def fed_offer():
    """A server this one shares with offers to share its library back. The admin here accepts or declines."""
    s = _fed_guard()
    d = _json()
    url, key, name = fed_norm_url(d.get("url")), str(d.get("key") or ""), str(d.get("name") or "")[:80] or "Another server"
    if not url or not re.fullmatch(r"axs_[0-9A-Za-z_-]{30,60}", key): return jsonify({"error": "That offer is missing its address or key."}), 400
    with _fed_lock:
        st = fed_state()
        if any(r["url"] == url for r in st["remotes"]): return jsonify({"ok": True, "already": True})
        st["offers"] = [o for o in st["offers"] if o["url"] != url][-19:] + [{"id": "o" + secrets.token_hex(4), "name": name, "url": url, "key": key, "created": time.time(), "via": s["id"]}]
        fed_save()
    activity("federation", f"{name} offered to share its library with this server", None)
    notify("federation", "Library offered", f"**{name}** ({url}) offered to share its library. Accept it under Library sharing in the admin panel.")
    return jsonify({"ok": True})

@app.route("/api/federation/goodbye", methods=["POST"])
def fed_goodbye():
    """The other server removed its connection: its key is no longer needed."""
    s = _fed_guard()
    with _fed_lock:
        fed_state()["shares"] = [x for x in fed_state()["shares"] if x["id"] != s["id"]]
        fed_save()
    activity("federation", f"{s.get('peer_name') or s.get('label') or 'A server'} stopped using this server's shared library", None)
    return jsonify({"ok": True})

# --- Libraries other servers share with this one ---
def fed_headers(rem, extra=None):
    h = {"Authorization": "Bearer " + rem["key"], "X-Axdio-Name": str(cfg().get("site_title") or "Axdio")[:80],
         "User-Agent": f"Axdio/{AXDIO_VERSION}", "Accept-Encoding": "gzip"}
    if fed_self_url(): h["X-Axdio-Url"] = fed_self_url()
    h.update(extra or {})
    return h

def fed_call(rem, path, data=None, timeout=20):
    """JSON from another server's /api/federation endpoint, with "_status" set on errors (0 when unreachable)."""
    body = json.dumps(data).encode() if data is not None else None
    headers = fed_headers(rem, {"Content-Type": "application/json"} if body else None)
    req = urllib.request.Request(rem["url"] + path, data=body, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip": raw = gzip.decompress(raw)
            return json.loads(raw.decode() or "{}")
    except urllib.error.HTTPError as ex:
        try: return json.loads(ex.read().decode() or "{}") | {"_status": ex.code}
        except Exception: return {"_status": ex.code}
    except Exception as ex:
        return {"_status": 0, "error": str(getattr(ex, "reason", ex))[:200]}

def _fed_set(rid, **kw):
    with _fed_lock:
        r = fed_remote(rid)
        if r: r.update(kw); fed_save()
        return r

def fed_forget_library(rid):
    _fed_libs.pop(rid, None)
    (FED_DIR / f"{rid}.json").unlink(missing_ok=True)

_fed_sync_locks = {}
_fed_sync_guard = threading.Lock()

def fed_sync(rid, force=False):
    """Refresh one shared library. Returns the connection. One sync of a library at a time: the background sync and
    an admin's (or a new connection's) could otherwise write its file at once, and one of them would fail."""
    with _fed_sync_guard: lock = _fed_sync_locks.setdefault(rid, threading.Lock())
    with lock: return _fed_sync(rid, force)

def _fed_sync(rid, force=False):
    rem = fed_remote(rid)
    if not rem or rem.get("status") == "revoked": return rem
    hello = fed_call(rem, "/api/federation/hello")
    st = hello.get("_status")
    if st == 401:
        fed_forget_library(rid)
        rem = _fed_set(rid, status="revoked", error="They stopped sharing their library with this server.")
        activity("federation", f"{rem.get('name')} stopped sharing its library with this server", None, "warn")
        rebuild_in_memory_tree()
        return rem
    if st is not None or hello.get("app") != "Axdio":
        return _fed_set(rid, status="error", error=hello.get("error") or f"The server answered with an error ({st}).", checked=time.time())
    changed = False
    have = (FED_DIR / f"{rid}.json").exists()
    if force or not have or hello.get("version") != rem.get("version"):
        lib = fed_call(rem, "/api/federation/library", timeout=180)
        if lib.get("_status") is not None or not isinstance(lib.get("tracks"), dict):
            return _fed_set(rid, status="error", error=lib.get("error") or "Couldn't download the library.", checked=time.time())
        FED_DIR.mkdir(parents=True, exist_ok=True)
        tmp = FED_DIR / f"{rid}.{secrets.token_hex(4)}.tmp"
        tmp.write_text(json.dumps({"name": lib.get("name"), "version": lib.get("version"), "tracks": lib["tracks"]}))
        os.replace(tmp, FED_DIR / f"{rid}.json")
        _fed_libs[rid] = {"name": lib.get("name"), "version": lib.get("version"), "tracks": lib["tracks"]}
        changed = True
    rem = _fed_set(rid, status="ok", error="", name=str(hello.get("name") or rem.get("name"))[:80], tracks=hello.get("tracks", 0),
                   version=hello.get("version"), synced=time.time(), checked=time.time())
    if changed: rebuild_in_memory_tree()
    return rem

def fed_sync_loop():
    time.sleep(90)
    while True:
        try:
            if fed_on():
                with _fed_lock: ids = [r["id"] for r in fed_state()["remotes"] if r.get("enabled", True) and r.get("status") != "revoked"]
                for rid in ids: fed_sync(rid)
        except Exception as ex:
            print(f"[ERROR] Library sharing sync failed: {ex}")
        _fed_kick.wait(max(10, int(cfg().get("federation_sync_minutes") or 60)) * 60)
        _fed_kick.clear()

def fed_connect(url, key, share_back=False):
    """Connect to a library another server shares. Returns (connection, message) or raises ValueError."""
    url = fed_norm_url(url)
    key = str(key or "").strip()
    if not url: raise ValueError("Enter the other server's address, like https://music.example.com.")
    if not re.fullmatch(r"axs_[0-9A-Za-z_-]{30,60}", key): raise ValueError("That share key doesn't look right. It starts with axs_.")
    hello = fed_call({"url": url, "key": key}, "/api/federation/hello")
    if hello.get("_status") == 401: raise ValueError("That share key isn't valid, or it was revoked.")
    if hello.get("_status") == 0: raise ValueError(f"Couldn't reach {url}: {hello.get('error') or 'no answer'}.")
    if hello.get("_status") or hello.get("app") != "Axdio": raise ValueError("That address doesn't look like an Axdio server with library sharing.")
    with _fed_lock:
        st = fed_state()
        rem = next((r for r in st["remotes"] if r["url"] == url), None)
        if rem: rem.update(key=key, status="new", error="", enabled=True)
        else:
            rid = "r" + "".join(secrets.choice("0123456789abcdefghijklmnopqrstuvwxyz") for _ in range(6))
            rem = {"id": rid, "name": str(hello.get("name") or url)[:80], "url": url, "key": key, "added": time.time(), "enabled": True, "status": "new", "tracks": hello.get("tracks", 0)}
            st["remotes"].append(rem)
        st["offers"] = [o for o in st["offers"] if o["url"] != url]
        fed_save()
    threading.Thread(target=fed_sync, args=(rem["id"], True), daemon=True).start()
    msg = ""
    if share_back:
        if not fed_self_url(): msg = "Set this server's public address under General first to share back."
        else:
            key2, share = fed_new_share(f"{rem['name']} (shared back)")
            r = fed_call(rem, "/api/federation/offer", {"name": str(cfg().get("site_title") or "Axdio"), "url": fed_self_url(), "key": key2})
            if r.get("_status") is not None:
                with _fed_lock:
                    fed_state()["shares"] = [x for x in fed_state()["shares"] if x["id"] != share["id"]]
                    fed_save()
                msg = f"Connected, but offering your library back failed: {r.get('error') or r.get('_status')}."
            else:
                msg = "They'll see an offer to add your library too."
                with _fed_lock:
                    rem["shared_back"] = share["id"]
                    fed_save()
    return rem, msg

def fed_new_share(label):
    key = "axs_" + secrets.token_urlsafe(32)
    share = {"id": "s" + secrets.token_hex(4), "label": str(label or "")[:80] or "Another server", "hash": token_hash(key), "created": time.time(), "last_seen": 0}
    with _fed_lock:
        fed_state()["shares"].append(share)
        fed_save()
    return key, share

def fed_code(url, key):
    """One string to hand over: the address and key together."""
    return "axdio-share:" + base64.urlsafe_b64encode(json.dumps({"u": url, "k": key}, separators=(",", ":")).encode()).decode().rstrip("=")

def fed_parse_code(code):
    try:
        raw = str(code or "").strip().split("axdio-share:", 1)[1]
        d = json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode())
        return d.get("u"), d.get("k")
    except Exception:
        return None, None

def remote_stream(rel, kbps=None):
    """Play a song from a library another server shares: fetched from there and passed through (seeking included)."""
    rem, orig = remote_of(rel)
    if not rem or not rem.get("enabled", True) or rem.get("status") == "revoked" or not fed_on(): abort(404)
    q = {"path": orig}
    if kbps: q["q"] = next((k for k, v in QUALITY_KBPS.items() if v == kbps), "")
    extra = {"Accept-Encoding": "identity"}
    if request.headers.get("Range"): extra["Range"] = request.headers["Range"]
    req = urllib.request.Request(rem["url"] + "/api/federation/stream?" + urllib.parse.urlencode(q), headers=fed_headers(rem, extra))
    try:
        r = urllib.request.urlopen(req, timeout=25)
    except urllib.error.HTTPError as ex:
        if ex.code == 401: threading.Thread(target=fed_sync, args=(rem["id"],), daemon=True).start()
        return Response(status=ex.code if ex.code in (404, 416) else 502)
    except Exception:
        return jsonify({"error": f"{rem.get('name') or 'The other server'} isn't reachable right now."}), 502
    def chunks():
        try:
            while True:
                b = r.read(64 * 1024)
                if not b: break
                yield b
        finally:
            r.close()
    resp = Response(chunks(), status=r.status, mimetype=r.headers.get("Content-Type") or "application/octet-stream", direct_passthrough=True)
    for h in ("Content-Length", "Content-Range", "Accept-Ranges"):
        if r.headers.get(h): resp.headers[h] = r.headers[h]
    return resp

def remote_cover(rel):
    """Artwork for a shared song, fetched once and kept with the local covers."""
    cache = COVERS_CACHE_DIR / f"{hashlib.md5(rel.encode()).hexdigest()}.jpg"
    if cache.exists(): return send_file(cache, mimetype="image/jpeg", max_age=2592000)
    rem, orig = remote_of(rel)
    if rem and fed_on() and time.time() - _fed_nocover.get(rel, 0) > 3600:
        req = urllib.request.Request(rem["url"] + "/api/federation/cover?" + urllib.parse.urlencode({"path": orig}), headers=fed_headers(rem, {"Accept-Encoding": "identity"}))
        try:
            with urllib.request.urlopen(req, timeout=15) as r: data = r.read(8 * 1024 * 1024)
        except Exception: data = b""
        if data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n":
            try:
                cache.write_bytes(data)
                return send_file(cache, mimetype="image/jpeg", max_age=2592000)
            except OSError:
                return Response(data, mimetype="image/png" if data[:4] == b"\x89PNG" else "image/jpeg")
        _fed_nocover[rel] = time.time()
    return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")

# --- Admin: library sharing ---
def fed_view():
    with _fed_lock:
        st = fed_state()
        return {"enabled": fed_on(), "self_url": fed_self_url(), "public_url_set": bool(cfg().get("public_url")),
                "shares": [{k: s.get(k) for k in ("id", "label", "created", "last_seen", "peer_name", "peer_url")} for s in st["shares"]],
                "remotes": [{k: r.get(k) for k in ("id", "name", "url", "added", "enabled", "status", "error", "synced", "checked", "tracks", "shared_back")} for r in st["remotes"]],
                "offers": [{k: o.get(k) for k in ("id", "name", "url", "created")} for o in st["offers"]]}

@app.route("/api/admin/v2/federation")
def av2_federation():
    with _fed_lock:
        st = fed_state()
        if not cfg().get("public_url") and st.get("self_url") != base_url():
            st["self_url"] = base_url()   # used when talking to other servers from background threads
            fed_save()
    return jsonify(fed_view())

@app.route("/api/admin/v2/federation/shares", methods=["POST"])
def av2_federation_share():
    label = str(_json().get("label") or "").strip()[:80]
    if not label: return jsonify({"error": "Say who the key is for."}), 400
    key, share = fed_new_share(label)
    activity("federation", f"Made a share key for {label}", admin_name())
    url = fed_self_url() or base_url()
    return jsonify({"key": key, "url": url, "code": fed_code(url, key), "share": {k: share[k] for k in ("id", "label", "created")}, "view": fed_view()})

@app.route("/api/admin/v2/federation/shares/<sid>", methods=["DELETE"])
def av2_federation_unshare(sid):
    with _fed_lock:
        s = next((x for x in fed_state()["shares"] if x["id"] == sid), None)
        if not s: return jsonify({"error": "That key isn't there anymore."}), 404
        fed_state()["shares"] = [x for x in fed_state()["shares"] if x["id"] != sid]
        fed_save()
    activity("federation", f"Stopped sharing the library with {s.get('peer_name') or s['label']}", admin_name(), "warn")
    return jsonify(fed_view())

@app.route("/api/admin/v2/federation/remotes", methods=["POST"])
def av2_federation_connect():
    d = _json()
    url, key = (fed_parse_code(d["code"]) if d.get("code") else (d.get("url"), d.get("key")))
    try: rem, msg = fed_connect(url, key, bool(d.get("share_back")))
    except ValueError as ex: return jsonify({"error": str(ex)}), 400
    activity("federation", f"Connected to the library {rem['name']} shares", admin_name())
    return jsonify({"ok": True, "message": msg, "view": fed_view()})

@app.route("/api/admin/v2/federation/remotes/<rid>", methods=["POST", "DELETE"])
def av2_federation_remote(rid):
    rem = fed_remote(rid)
    if not rem: return jsonify({"error": "That connection isn't there anymore."}), 404
    if request.method == "DELETE":
        if rem.get("status") != "revoked": fed_call(rem, "/api/federation/goodbye", {}, timeout=8)
        with _fed_lock:
            fed_state()["remotes"] = [r for r in fed_state()["remotes"] if r["id"] != rid]
            fed_save()
        fed_forget_library(rid)
        rebuild_in_memory_tree()
        activity("federation", f"Removed the library shared by {rem.get('name')}", admin_name())
        return jsonify(fed_view())
    d = _json()
    if "enabled" in d:
        _fed_set(rid, enabled=bool(d["enabled"]))
        rebuild_in_memory_tree()
    if d.get("sync"): fed_sync(rid, force=True)
    return jsonify(fed_view())

@app.route("/api/admin/v2/federation/offers/<oid>/<action>", methods=["POST"])
def av2_federation_offer(oid, action):
    with _fed_lock:
        o = next((x for x in fed_state()["offers"] if x["id"] == oid), None)
        if not o: return jsonify({"error": "That offer isn't there anymore."}), 404
        fed_state()["offers"] = [x for x in fed_state()["offers"] if x["id"] != oid]
        fed_save()
    if action == "accept":
        try: fed_connect(o["url"], o["key"])
        except ValueError as ex: return jsonify({"error": str(ex)}), 400
        activity("federation", f"Accepted the library {o['name']} shares", admin_name())
    return jsonify(fed_view())


# ============================================================
# DISCORD: sign-in and "Listening to" status
# ============================================================
# Sign-in uses Discord OAuth2 (scope "identify"): an admin creates a Discord application and enters its ID and
# secret. Accounts are matched by Discord user id; new accounts follow the server's sign-up mode. The app gets its
# login token by trading a one-time code, so no token ever appears in a URL.
#
# Rich presence: Discord only lets programs on the listener's own computer set their status, through the Discord
# app's local connection. Listeners download a small helper script (made for them, with a key only it uses) that
# reads what they're playing from GET /api/presence and passes it to Discord.
DISCORD_API = "https://discord.com/api/v10"
_login_codes = {}

def discord_login_ready():
    c = cfg()
    return bool(c.get("discord_login") and re.fullmatch(r"\d{15,22}", str(c.get("discord_client_id") or "")) and c.get("discord_client_secret"))

def discord_presence_ready():
    c = cfg()
    return bool(c.get("discord_presence", True) and re.fullmatch(r"\d{15,22}", str(c.get("discord_client_id") or "")))

ORIGIN_RE = re.compile(r"https?://[A-Za-z0-9.-]+(:\d{1,5})?")

def page_origin(value):
    """An address a page says it was opened at, if it looks like one. Behind a proxy that doesn't pass on the
    host, this is the only way to know the address people use (short of a Public URL)."""
    value = str(value or "").strip().rstrip("/")
    return value if ORIGIN_RE.fullmatch(value) else ""

def discord_redirect(origin=""):
    # The page's own address first: the sign-in comes back to the same address (and its cookies). Discord only
    # accepts redirects registered for the application, so a made-up address gets nowhere.
    return (page_origin(origin) or (cfg().get("public_url") or "").rstrip("/") or base_url()) + "/auth/discord/callback"

def login_code(username):
    now = time.time()
    for k in [k for k, v in _login_codes.items() if now - v[1] > 120]: _login_codes.pop(k, None)
    code = secrets.token_urlsafe(24)
    _login_codes[code] = (username, now)
    return code

def _session_login_response(u, how="link"):
    with users_lock:
        rec = users_data.get(u)
        if not rec: return jsonify({"error": "That account no longer exists."}), 404
        if rec.get("disabled"): return jsonify({"error": "This account has been disabled. Contact the server admin."}), 403
        token = issue_token(rec)
        rec["last_login"] = datetime.now().isoformat()
        save_users(u)
        _start_user_session(u)
        plugin_emit("signed_in", user=u, how=how)
        return jsonify({"success": True, "username": u, "display_name": rec.get("display_name", u), "avatar": rec.get("avatar", ""),
                        "token": token, "is_admin": bool(rec.get("is_admin"))})

@app.route("/api/auth/exchange", methods=["POST"])
def auth_exchange():
    entry = _login_codes.pop(str(_json().get("code") or ""), None)
    if not entry or time.time() - entry[1] > 120: return jsonify({"error": "That sign-in link expired. Try again."}), 400
    login_succeeded(client_ip())
    return _session_login_response(entry[0])

# --- QR codes (drawn here, no outside service): byte mode, error correction M, versions 1-10 ---
# (total codewords, EC codewords per block, [(blocks, data codewords per block), ...]) per version, level M.
_QR_M = {1: (26, 10, [(1, 16)]), 2: (44, 16, [(1, 28)]), 3: (70, 26, [(1, 44)]), 4: (100, 18, [(2, 32)]), 5: (134, 24, [(2, 43)]),
         6: (172, 16, [(4, 27)]), 7: (196, 18, [(4, 31)]), 8: (242, 22, [(2, 38), (2, 39)]), 9: (292, 22, [(3, 36), (2, 37)]),
         10: (346, 26, [(4, 43), (1, 44)])}
_QR_ALIGN = {1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]}
_GF_EXP, _GF_LOG = [0] * 512, [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x; _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100: _x ^= 0x11D
for _i in range(255, 512): _GF_EXP[_i] = _GF_EXP[_i - 255]

def _rs_ec(data, n):
    gen = [1]
    for i in range(n):   # (x - a^0)(x - a^1)...(x - a^(n-1))
        nxt = [0] * (len(gen) + 1)
        for j, g in enumerate(gen):
            nxt[j] ^= g
            if g: nxt[j + 1] ^= _GF_EXP[_GF_LOG[g] + i]
        gen = nxt
    rem = list(data) + [0] * n
    for i in range(len(data)):
        f = rem[i]
        if f:
            for j in range(1, len(gen)): rem[i + j] ^= _GF_EXP[_GF_LOG[gen[j]] + _GF_LOG[f]] if gen[j] else 0
    return rem[len(data):]

def qr_matrix(text):
    """The QR code for `text` as rows of "0"/"1" (1 = dark), without the quiet zone; None when it's too long."""
    data = str(text).encode("utf-8")
    for ver in range(1, 11):
        total, ecn, groups = _QR_M[ver]
        cap = sum(b * d for b, d in groups)
        if 4 + (8 if ver < 10 else 16) + 8 * len(data) <= cap * 8: break
    else: return None
    bits = [0, 1, 0, 0] + [int(b) for b in format(len(data), "08b" if ver < 10 else "016b")] + [int(b) for x in data for b in format(x, "08b")]
    bits += [0] * min(4, cap * 8 - len(bits))
    bits += [0] * (-len(bits) % 8)
    words = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = 0
    while len(words) < cap: words.append((0xEC, 0x11)[pad % 2]); pad += 1
    blocks, at = [], 0
    for b, d in groups:
        for _ in range(b): blocks.append(words[at:at + d]); at += d
    ecs = [_rs_ec(b, ecn) for b in blocks]
    out = [b[i] for i in range(max(map(len, blocks))) for b in blocks if i < len(b)] + [e[i] for i in range(ecn) for e in ecs]
    size = 17 + 4 * ver
    mod = [[False] * size for _ in range(size)]
    fn = [[False] * size for _ in range(size)]
    def put(x, y, dark): mod[y][x] = bool(dark); fn[y][x] = True
    for i in range(size): put(6, i, i % 2 == 0); put(i, 6, i % 2 == 0)
    for cx, cy in ((3, 3), (size - 4, 3), (3, size - 4)):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                if 0 <= cx + dx < size and 0 <= cy + dy < size: put(cx + dx, cy + dy, max(abs(dx), abs(dy)) not in (2, 4))
    al = _QR_ALIGN[ver]
    for i, ax in enumerate(al):
        for j, ay in enumerate(al):
            if (i, j) in ((0, 0), (0, len(al) - 1), (len(al) - 1, 0)): continue
            for dy in range(-2, 3):
                for dx in range(-2, 3): put(ax + dx, ay + dy, max(abs(dx), abs(dy)) != 1)
    def format_bits(mask):
        d = (0 << 3) | mask   # level M
        rem = d
        for _ in range(10): rem = (rem << 1) ^ ((rem >> 9) * 0x537)
        b = ((d << 10) | rem) ^ 0x5412
        bit = lambda i: (b >> i) & 1
        for i in range(6): put(8, i, bit(i))
        put(8, 7, bit(6)); put(8, 8, bit(7)); put(7, 8, bit(8))
        for i in range(9, 15): put(14 - i, 8, bit(i))
        for i in range(8): put(size - 1 - i, 8, bit(i))
        for i in range(8, 15): put(8, size - 15 + i, bit(i))
        put(8, size - 8, 1)
    format_bits(0)   # reserves the format areas before the data goes in
    if ver >= 7:
        rem = ver
        for _ in range(12): rem = (rem << 1) ^ ((rem >> 11) * 0x1F25)
        vb = (ver << 12) | rem
        for i in range(18):
            a, b = size - 11 + i % 3, i // 3
            put(a, b, (vb >> i) & 1); put(b, a, (vb >> i) & 1)
    i, right = 0, size - 1
    while right >= 1:
        if right == 6: right = 5
        for vert in range(size):
            for j in range(2):
                x = right - j
                y = size - 1 - vert if ((right + 1) & 2) == 0 else vert
                if not fn[y][x] and i < len(out) * 8:
                    mod[y][x] = bool((out[i >> 3] >> (7 - (i & 7))) & 1)
                    i += 1
        right -= 2
    masks = [lambda x, y: (x + y) % 2 == 0, lambda x, y: y % 2 == 0, lambda x, y: x % 3 == 0, lambda x, y: (x + y) % 3 == 0,
             lambda x, y: (x // 3 + y // 2) % 2 == 0, lambda x, y: x * y % 2 + x * y % 3 == 0,
             lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0, lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0]
    def masked(m):
        g = [row[:] for row in mod]
        for y in range(size):
            for x in range(size):
                if not fn[y][x] and masks[m](x, y): g[y][x] = not g[y][x]
        return g
    def penalty(g):
        p = 0
        for lines in (g, list(zip(*g))):
            for row in lines:
                run = 1
                for k in range(1, size + 1):
                    if k < size and row[k] == row[k - 1]: run += 1
                    else:
                        if run >= 5: p += run - 2
                        run = 1
                s = "".join("1" if v else "0" for v in row)
                p += 40 * (s.count("10111010000") + s.count("00001011101"))
        p += 3 * sum(1 for y in range(size - 1) for x in range(size - 1) if g[y][x] == g[y][x + 1] == g[y + 1][x] == g[y + 1][x + 1])
        dark = sum(map(sum, g))
        return p + 10 * (abs(dark * 20 - size * size * 10) // (size * size))
    best = None
    for m in range(8):
        format_bits(m)
        g = masked(m)
        score = penalty(g)
        if best is None or score < best[0]: best = (score, m, g)
    format_bits(best[1])
    g = best[2]
    for y in range(size):   # the format bits as drawn for the chosen mask
        for x in range(size):
            if fn[y][x]: g[y][x] = mod[y][x]
    return ["".join("1" if v else "0" for v in row) for row in g]

# --- Sign in with another device: a code (and a QR code) on a device that isn't signed in, approved on one that is ---
# The waiting device gets a short code to type (8 letters/digits, ~40 bits), a link with a longer secret for the QR code
# and a private poll key only it knows. A signed-in account approves (or turns down) the request; the waiting device then
# collects a normal login token once. Requests live 5 minutes in memory, are single-use and rate-limited; wrong codes
# count per account and per address. It signs in to the player only: the admin panel still asks for its password (and 2FA).
QS_TTL = 300
QS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"    # no 0/O, 1/I
_qs = {}
_qs_fails = {}
_qs_lock = threading.Lock()

def quick_signin_on(): return bool(cfg().get("quick_signin", True))

def _qs_prune(now=None):
    now = now or time.time()
    for k in [k for k, r in _qs.items() if now - r["t"] > QS_TTL]: _qs.pop(k, None)

def _qs_code(v):
    v = re.sub(r"[^A-Z0-9]", "", str(v or "").upper()).replace("0", "O").replace("1", "I")
    return v if len(v) == 8 else ""

def _qs_too_many(keys, limit=10, window=600):
    now = time.time()
    for k in keys:
        q = _qs_fails.setdefault(k, collections.deque())
        while q and now - q[0] > window: q.popleft()
        if len(q) >= limit: return True
    return False

def _qs_find(d, u):
    """(request, error response) for the code or link secret in `d`, checked and counted for account `u`."""
    keys = (("u", u), ("ip", client_ip()))
    with _qs_lock:
        if _qs_too_many(keys): return None, (jsonify({"error": "Too many tries. Wait a few minutes, then get a new code on the other device."}), 429)
        _qs_prune()
        code, secret = _qs_code(d.get("code")), str(d.get("secret") or "")
        r = next((r for r in _qs.values() if r["state"] == "pending" and (
            (code and hmac.compare_digest(r["code"], code)) or (len(secret) >= 20 and hmac.compare_digest(r["secret"], secret)))), None)
        if not r:
            now = time.time()
            for k in keys: _qs_fails.setdefault(k, collections.deque()).append(now)
            return None, (jsonify({"error": "That code didn't work. Check it, or get a new one on the other device."}), 404)
        return r, None

def _qs_view(r):
    return {"device": r["device"], "asked": int(r["t"]), "expires_in": max(0, int(r["t"] + QS_TTL - time.time())),
            "same_network": r["ip"] == client_ip()}

def _qs_off():
    return jsonify({"error": "Signing in with another device is turned off on this server.", "disabled": True}), 403

def _qs_maintenance_blocks(u):
    with users_lock: return bool(cfg().get("maintenance_mode")) and not (users_data.get(u) or {}).get("is_admin")

@app.route("/api/auth/device/start", methods=["POST"])
def qs_start():
    if not quick_signin_on(): return _qs_off()
    ip = client_ip()
    if login_locked(ip): return jsonify({"error": LOCKED_MSG}), 429
    if not rate_ok(("qs-start", ip), 12, 600):
        return jsonify({"error": "Too many sign-in codes from here. Try again in a few minutes."}), 429
    d = _json()
    app_name = re.sub(r"[^\w .()-]", "", str(d.get("app") or ""))[:40].strip()
    ua = request.headers.get("User-Agent", "")
    label = app_name if app_name and not ua.startswith("Mozilla/") else device_label(ua)   # apps name themselves; browsers by their UA
    with _qs_lock:
        _qs_prune()
        if len(_qs) >= 500: return jsonify({"error": "Too many people are signing in right now. Try again in a minute."}), 503
        codes = {r["code"] for r in _qs.values()}
        code = ""
        while not code or code in codes: code = "".join(secrets.choice(QS_ALPHABET) for _ in range(8))
        r = {"id": secrets.token_urlsafe(12), "poll": secrets.token_urlsafe(24), "code": code, "secret": secrets.token_urlsafe(24),
             "t": time.time(), "ip": ip, "device": label or "Unknown device", "state": "pending", "user": None}
        _qs[r["id"]] = r
    link = ((cfg().get("public_url") or "").rstrip("/") or base_url()) + "/link#" + r["secret"]
    return jsonify({"id": r["id"], "poll": r["poll"], "code": code[:4] + "-" + code[4:], "link": link, "qr": qr_matrix(link),
                    "expires_in": QS_TTL, "device": r["device"]})

@app.route("/api/auth/device/poll", methods=["POST"])
def qs_poll():
    if not quick_signin_on(): return _qs_off()
    d = _json()
    gone = (jsonify({"error": "This code expired. Get a new one.", "expired": True}), 410)
    with _qs_lock:
        _qs_prune()
        r = _qs.get(str(d.get("id") or ""))
        if not r or not hmac.compare_digest(r["poll"], str(d.get("poll") or "")): return gone
        if r["state"] == "pending":
            return jsonify({"state": "pending", "expires_in": max(0, int(r["t"] + QS_TTL - time.time()))})
        _qs.pop(r["id"], None)   # approved or turned down: used up either way
    if r["state"] == "denied": return jsonify({"state": "denied", "error": "The sign-in was turned down on the other device."})
    u = r["user"]
    if _qs_maintenance_blocks(u): return jsonify({"error": "The server is under maintenance.", "maintenance": True}), 503
    resp = _session_login_response(u, "device")
    if isinstance(resp, tuple): return resp   # the account was removed or disabled in the meantime
    login_succeeded(client_ip())
    activity("account", f"Signed in on {r['device']} with another device", u)
    return jsonify(dict(resp.get_json(), state="approved"))

@app.route("/api/auth/device/find", methods=["POST"])
def qs_find():
    """Which device is asking (for the approve screen)."""
    if not quick_signin_on(): return _qs_off()
    u = _me()
    r, err = _qs_find(_json(), u)
    return err or jsonify(_qs_view(r))

@app.route("/api/auth/device/approve", methods=["POST"])
def qs_approve():
    if not quick_signin_on(): return _qs_off()
    u = _me()
    if _qs_maintenance_blocks(u): return jsonify({"error": "The server is under maintenance.", "maintenance": True}), 503
    d = _json()
    r, err = _qs_find(d, u)
    if err: return err
    yes = d.get("approve") is True
    with _qs_lock:
        if r["state"] != "pending" or r["id"] not in _qs:
            return jsonify({"error": "That code didn't work. Check it, or get a new one on the other device."}), 404
        r["state"], r["user"] = ("approved" if yes else "denied"), u
    if yes: activity("account", f"Approved a sign-in on {r['device']}", u)
    return jsonify({"ok": True, "approved": yes, "device": r["device"]})


def discord_username(ident):
    base = re.sub(r"[^a-z0-9_.-]", "", str(ident.get("username") or "").lower()).strip("._-")[:28] or "listener"
    if len(base) < 2: base += "01"
    name, i = base, 2
    while name in users_data or not USERNAME_RE.match(name):
        name = f"{base[:28]}{i}"; i += 1
    return name

def _discord_avatar(u, ident):
    try:
        data = fetch_bytes(f"https://cdn.discordapp.com/avatars/{ident['id']}/{ident['avatar']}.png?size=512", limit=4 * 1024 * 1024)
        if not data: return
        url = save_avatar(data)
        with users_lock:
            rec = users_data.get(u)
            if rec is not None and not rec.get("avatar"):
                rec["avatar"] = url
                save_users(u)
            else: avatar_file(url).unlink(missing_ok=True)
    except Exception as ex: print(f"[WARN] Couldn't copy a Discord avatar: {ex}")

def create_discord_account(ident, invite_code=None):
    with users_lock:
        u = discord_username(ident)
        rec = _new_user_record(secrets.token_urlsafe(32), str(ident.get("name") or u)[:32])
        rec["password_login"] = False   # signs in with Discord until they set a password
        rec["discord"] = {"id": ident["id"], "username": ident.get("username") or "", "name": ident.get("name") or "", "linked": time.time()}
        if invite_code: rec["invited_with"] = invite_code
        users_data[u] = rec
        save_users(u)
    if ident.get("avatar") and cfg().get("feature_avatars", True):
        threading.Thread(target=_discord_avatar, args=(u, ident), daemon=True).start()
    c = cfg()
    activity("register", "New account with Discord" + (f" and invite {invite_code}" if invite_code else ""), u)
    notify("user_registered", "New account", f"**{rec['display_name']}** (`{u}`) signed up with Discord on {c.get('site_title', 'Axdio')}.")
    return u

@app.route("/auth/discord")
def discord_start():
    link = request.args.get("link") == "1"
    if not discord_login_ready(): return redirect("/settings?discord=unavailable" if link else "/?discord=unavailable")
    if link and not get_current_user(): return redirect("/?discord=error")
    state = secrets.token_urlsafe(24)
    back = discord_redirect(request.args.get("o"))
    session["discord_oauth"] = {"state": state, "mode": "link" if link else "login", "t": time.time(), "redirect": back}
    return redirect("https://discord.com/oauth2/authorize?" + urllib.parse.urlencode({
        "client_id": cfg()["discord_client_id"], "redirect_uri": back, "response_type": "code", "scope": "identify",
        "state": state, "prompt": "none"}))

def discord_identity(code, redirect_uri=None):
    c = cfg()
    try:
        tok = _http_json(DISCORD_API + "/oauth2/token", {"client_id": c["discord_client_id"], "client_secret": c["discord_client_secret"],
                                                         "grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri or discord_redirect()},
                         {"Content-Type": "application/x-www-form-urlencoded"})
        if not tok or not tok.get("access_token"): return None
        me = _http_json(DISCORD_API + "/users/@me", headers={"Authorization": "Bearer " + tok["access_token"]})
    except Exception as ex:
        print(f"[WARN] Discord sign-in failed: {ex}")
        return None
    if not me or not re.fullmatch(r"\d{15,22}", str(me.get("id") or "")): return None
    return {"id": str(me["id"]), "username": str(me.get("username") or "")[:40], "name": str(me.get("global_name") or me.get("username") or "")[:40],
            "avatar": str(me.get("avatar") or "") if re.fullmatch(r"(a_)?[0-9a-f]{32}", str(me.get("avatar") or "")) else ""}

@app.route("/api/admin/v2/discord")
def av2_discord():
    return jsonify({"public_url": (cfg().get("public_url") or "").rstrip("/"), "server_sees": base_url(),
                    "redirect_path": "/auth/discord/callback"})

@app.route("/auth/discord/callback")
def discord_callback():
    st = session.pop("discord_oauth", None) or {}
    back = "/settings" if st.get("mode") == "link" else "/"
    if not st or request.args.get("state") != st.get("state") or time.time() - st.get("t", 0) > 600: return redirect(back + "?discord=error")
    if request.args.get("error"): return redirect(back + "?discord=cancelled")
    if not discord_login_ready(): return redirect(back + "?discord=unavailable")
    ident = discord_identity(request.args.get("code", ""), st.get("redirect"))
    if not ident: return redirect(back + "?discord=error")
    with users_lock: owner = next((u for u, r in users_data.items() if (r.get("discord") or {}).get("id") == ident["id"]), None)
    if st["mode"] == "link":
        u = get_current_user()
        if not u: return redirect("/?discord=error")
        if owner and owner != u: return redirect("/settings?discord=taken")
        with users_lock:
            users_data[u]["discord"] = {"id": ident["id"], "username": ident["username"], "name": ident["name"], "linked": time.time()}
            save_users(u)
        activity("account", f"Connected Discord (@{ident['username']})", u)
        return redirect("/settings?discord=linked")
    if owner:
        if users_data[owner].get("disabled"): return redirect("/?discord=disabled")
        return redirect("/?login=" + login_code(owner))
    mode = cfg().get("registration", "open")
    if mode == "closed": return redirect("/?discord=no-account")
    if mode == "invite":
        session["discord_pending"] = dict(ident, t=time.time())
        return redirect("/?discord=invite")
    return redirect("/?login=" + login_code(create_discord_account(ident)) + "&discord=welcome")

@app.route("/api/auth/discord/finish", methods=["POST"])
def discord_finish():
    """Invite-only servers: a new Discord sign-in finishes with an invite code."""
    p = session.get("discord_pending")
    if not p or time.time() - p.get("t", 0) > 900: return jsonify({"error": "Start again with Discord."}), 400
    code = str(_json().get("invite_code") or "").strip().upper()
    with _invites_lock:
        invites = load_invites()
        inv = invites.get(code) if code else None
        if not inv or invite_state(inv) != "active": return jsonify({"error": "That invite code isn't valid."}), 403
        with users_lock: owner = next((u for u, r in users_data.items() if (r.get("discord") or {}).get("id") == p["id"]), None)
        u = owner or create_discord_account(p, code)
        if not owner:
            inv["uses"] = inv.get("uses", 0) + 1
            inv.setdefault("used_by", []).append(u)
            save_invites(invites)
    session.pop("discord_pending", None)
    return _session_login_response(u)

@app.route("/api/user/discord/unlink", methods=["POST"])
def discord_unlink():
    u = _me()
    with users_lock:
        rec = users_data[u]
        if rec.get("password_login") is False: return jsonify({"error": "Set a password first, so you can still sign in without Discord."}), 400
        rec.pop("discord", None)
        save_users(u)
    activity("account", "Disconnected Discord", u)
    return jsonify({"ok": True})

# --- "Listening to" on Discord ---
PRESENCE_HELPER = r'''#!/usr/bin/env python3
"""Shows what you're playing on __SITE__ as your Discord status ("Listening to ...").

Set up once on the computer where you use the Discord app: double-click this file (or run
"python3 axdio-discord.py", or "py axdio-discord.py" on Windows). It installs itself, starts
quietly in the background, and from then on starts by itself whenever you sign in to the computer.

It needs Python 3.8 or newer and nothing else. It reads what you're playing from your server and
hands it to the Discord app on this computer; nothing else leaves your computer.

    axdio-discord.py              set up (again) and start in the background
    axdio-discord.py --run        run in this window instead, to see what it's doing
    axdio-discord.py --stop       stop it until you next sign in
    axdio-discord.py --uninstall  stop it and remove it from this computer

Turning off Discord status in __SITE__'s Settings also removes it, the next time it checks in.
"""
SERVER = __SERVER__
KEY = __KEY__
SITE = __SITE_REPR__

import json, os, shutil, socket, struct, subprocess, sys, threading, time, urllib.error, urllib.request, uuid

PORT = 47823                      # on this computer only: keeps one copy running, and lets a new one replace it
TASK = "Axdio Discord status"     # its name in the list of programs that start when you sign in


def data_dir():
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, "Axdio")


HOME = data_dir()
INSTALLED = os.path.join(HOME, "axdio-discord.py")
LOGFILE = os.path.join(HOME, "axdio-discord.log")


def log(msg):
    try:
        print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)
    except Exception:
        pass


class Discord:
    """The Discord app's local connection (the one games and music players use)."""

    def __init__(self):
        self.sock = self.pipe = None
        self.app_id = None

    @staticmethod
    def paths():
        if sys.platform == "win32":
            return [r"\\?\pipe\discord-ipc-%d" % i for i in range(10)]
        roots = [os.environ.get(k) for k in ("XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP")]
        if sys.platform == "darwin":
            try:
                roots.append(os.confstr("CS_DARWIN_USER_TEMP_DIR"))   # when started at sign-in, TMPDIR may be unset
            except (ValueError, OSError, AttributeError):
                pass
        roots.append("/run/user/%d" % os.getuid() if hasattr(os, "getuid") else None)
        roots.append("/tmp")
        subs = ("", "app/com.discordapp.Discord", "app/com.discordapp.DiscordCanary", "snap.discord", "app/dev.vencord.Vesktop")
        seen, out = set(), []
        for r in roots:
            for s in subs:
                for i in range(10):
                    p = os.path.join(r, s, "discord-ipc-%d" % i) if r else None
                    if p and p not in seen:
                        seen.add(p)
                        out.append(p)
        return out

    def connect(self, app_id):
        self.close()
        for path in self.paths():
            try:
                if sys.platform == "win32":
                    self.pipe = open(path, "r+b", buffering=0)
                else:
                    if not os.path.exists(path):
                        continue
                    self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    self.sock.settimeout(10)
                    self.sock.connect(path)
                self.send(0, {"v": 1, "client_id": str(app_id)})
                if self.recv()[1].get("evt") == "READY":
                    self.app_id = app_id
                    return True
            except (OSError, ValueError):
                pass
            self.close()
        return False

    def send(self, op, payload):
        data = json.dumps(payload).encode()
        frame = struct.pack("<II", op, len(data)) + data
        if self.pipe:
            self.pipe.write(frame)
        else:
            self.sock.sendall(frame)

    def _read(self, n):
        buf = b""
        while len(buf) < n:
            chunk = self.pipe.read(n - len(buf)) if self.pipe else self.sock.recv(n - len(buf))
            if not chunk:
                raise OSError("Discord closed the connection")
            buf += chunk
        return buf

    def recv(self):
        op, n = struct.unpack("<II", self._read(8))
        return op, json.loads(self._read(n).decode() or "{}")

    def set_activity(self, activity):
        self.send(1, {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": activity}, "nonce": str(uuid.uuid4())})
        while True:
            op, data = self.recv()
            if op == 3:
                self.send(4, data)
                continue
            if op == 2:
                raise OSError("Discord closed the connection")
            return data

    def close(self):
        for f in (self.sock, self.pipe):
            try:
                if f:
                    f.close()
            except OSError:
                pass
        self.sock = self.pipe = None
        self.app_id = None


def fetch():
    req = urllib.request.Request(SERVER + "/api/presence", headers={"Authorization": "Bearer " + KEY, "User-Agent": "Axdio-Discord/2"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode())


# --- One copy at a time ---------------------------------------------------------------------------

def claim():
    """Hold a local port while running. Returns None if another copy already has it."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        if sys.platform == "win32":
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", PORT))
        s.listen(4)
    except OSError:
        s.close()
        return None

    def serve():
        while True:
            try:
                c, _ = s.accept()
            except OSError:
                return
            try:
                c.settimeout(5)
                if c.recv(32).startswith(b"axdio-stop"):
                    c.sendall(b"axdio-ok")
                    log("Stopped (another copy is taking over, or you asked it to stop).")
                    os._exit(0)
            except OSError:
                pass
            finally:
                c.close()
    threading.Thread(target=serve, daemon=True).start()
    return s


def stop_running():
    """Ask a running copy to stop. True if one was running."""
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=3) as c:
            c.sendall(b"axdio-stop")
            c.settimeout(5)
            stopped = c.recv(16).startswith(b"axdio-ok")
    except OSError:
        return False
    for _ in range(50):   # wait for it to let go of the port
        try:
            socket.create_connection(("127.0.0.1", PORT), timeout=0.2).close()
            time.sleep(0.1)
        except OSError:
            break
    return stopped


# --- Starting at sign-in ----------------------------------------------------------------------------

def quiet_python():
    """On Windows, pythonw.exe runs without a window."""
    exe = sys.executable
    if sys.platform == "win32":
        w = os.path.join(os.path.dirname(exe), "pythonw.exe")
        if os.path.exists(w):
            return w
    return exe


def run_quietly(cmd):
    if sys.platform == "win32":
        flags = 0x00000008 | 0x00000200   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        subprocess.Popen(cmd, creationflags=flags, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        subprocess.Popen(cmd, start_new_session=True, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def mac_agent():
    return os.path.expanduser("~/Library/LaunchAgents/com.axdio.discord.plist")


def linux_unit():
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
    return os.path.join(base, "systemd", "user", "axdio-discord.service"), os.path.join(base, "autostart", "axdio-discord.desktop")


def has_user_systemd():
    try:
        return subprocess.run(["systemctl", "--user", "show-environment"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def add_to_startup():
    """Start at sign-in, and start now. Returns a description of what it did."""
    cmd = [quiet_python(), INSTALLED, "--background"]
    if sys.platform == "win32":
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as k:
            winreg.SetValueEx(k, TASK, 0, winreg.REG_SZ, subprocess.list2cmdline(cmd))
        run_quietly(cmd)
        return "It starts by itself when you sign in to Windows (it's listed as \"%s\" under Settings > Apps > Startup)." % TASK
    if sys.platform == "darwin":
        import plistlib
        path = mac_agent()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        subprocess.run(["launchctl", "unload", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(path, "wb") as f:
            plistlib.dump({"Label": "com.axdio.discord", "ProgramArguments": cmd, "RunAtLoad": True,
                           "KeepAlive": {"SuccessfulExit": False}, "ProcessType": "Background"}, f)
        subprocess.run(["launchctl", "load", "-w", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return "It starts by itself when you log in to your Mac."
    unit, desktop = linux_unit()
    if has_user_systemd():
        os.makedirs(os.path.dirname(unit), exist_ok=True)
        with open(unit, "w") as f:
            f.write("[Unit]\nDescription=%s\nAfter=graphical-session.target\n\n[Service]\nExecStart=%s\nRestart=on-failure\nRestartSec=30\n\n"
                    "[Install]\nWantedBy=default.target\n" % (TASK, " ".join('"%s"' % c for c in cmd)))
        subprocess.run(["systemctl", "--user", "daemon-reload"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(["systemctl", "--user", "enable", "--now", "axdio-discord.service"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(["systemctl", "--user", "restart", "axdio-discord.service"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return "It starts by itself when you log in."
    os.makedirs(os.path.dirname(desktop), exist_ok=True)
    with open(desktop, "w") as f:
        f.write("[Desktop Entry]\nType=Application\nName=%s\nExec=%s\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n" % (TASK, " ".join('"%s"' % c for c in cmd)))
    run_quietly(cmd)
    return "It starts by itself when you log in."


def remove_from_startup():
    if sys.platform == "win32":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as k:
                winreg.DeleteValue(k, TASK)
        except OSError:
            pass
    elif sys.platform == "darwin":
        path = mac_agent()
        if os.path.exists(path):
            subprocess.run(["launchctl", "unload", "-w", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            os.remove(path)
    else:
        unit, desktop = linux_unit()
        if os.path.exists(unit):
            subprocess.run(["systemctl", "--user", "disable", "axdio-discord.service"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            os.remove(unit)
            subprocess.run(["systemctl", "--user", "daemon-reload"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if os.path.exists(desktop):
            os.remove(desktop)


def installed_is_this_one():
    """The installed copy belongs to this setup (and not to a newer one that replaced it)."""
    try:
        with open(INSTALLED, encoding="utf-8") as f:
            return KEY in f.read()
    except OSError:
        return False


def uninstall(from_inside=False):
    if not from_inside:
        stop_running()
    remove_from_startup()
    for f in (INSTALLED, LOGFILE):
        try:
            os.remove(f)
        except OSError:
            pass


def install():
    print("Setting up Discord status for %s..." % SITE)
    if sys.version_info < (3, 8):
        print("This needs Python 3.8 or newer. Get it from https://www.python.org/downloads/")
        return 1
    os.makedirs(HOME, exist_ok=True)
    here = os.path.abspath(__file__)
    if os.path.normcase(here) != os.path.normcase(INSTALLED):
        shutil.copyfile(here, INSTALLED)
    if stop_running():
        print("Replaced the copy that was already running.")
    try:
        how = add_to_startup()
    except Exception as ex:
        print("Couldn't set it to start by itself (%s)." % ex)
        print("You can still run it in a window with: axdio-discord.py --run")
        return 1
    print()
    print("All set. It's running in the background and shows what you play on %s as your Discord status" % SITE)
    print("whenever the Discord app is open on this computer.")
    print(how)
    print()
    print("You can delete the file you downloaded; a copy is kept in " + HOME)
    print("To remove it later, turn off Discord status in %s's Settings, or run it with --uninstall." % SITE)
    return 0


# --- Showing the status -------------------------------------------------------------------------------

def run(background=False):
    if background:
        os.makedirs(HOME, exist_ok=True)
        try:
            if os.path.getsize(LOGFILE) > 512 * 1024:
                os.replace(LOGFILE, LOGFILE + ".old")
        except OSError:
            pass
        sys.stdout = sys.stderr = open(LOGFILE, "a", encoding="utf-8", buffering=1)
    lock = claim()
    if lock is None:
        log("It's already running in the background. To watch it in a window instead, run it with --run.")
        return 0
    discord, last, waiting, app_id, fetched = Discord(), None, False, None, 0
    log("Showing what you play on %s in Discord." % SERVER + ("" if background else " Leave this window open; Ctrl+C stops it."))
    while True:
        try:
            # With the Discord app closed there's nothing to show: look for it without asking the server each time.
            if app_id and discord.app_id != app_id and time.time() - fetched < 300:
                if not discord.connect(app_id):
                    time.sleep(15)
                    continue
                log("Connected to Discord.")
                waiting, last = False, None
            try:
                d = fetch()
                fetched = time.time()
            except urllib.error.HTTPError as ex:
                if ex.code == 401:
                    log("Discord status was turned off in Settings, or set up again. Stopping.")
                    discord.close()
                    if installed_is_this_one():
                        uninstall(from_inside=True)   # turned off: nothing is left behind
                    return 0
                log("The server answered %s. Trying again in a minute." % ex.code)
                time.sleep(60)
                continue
            except Exception as ex:
                log("Can't reach %s (%s). Trying again in 30 seconds." % (SERVER, getattr(ex, "reason", ex)))
                time.sleep(30)
                continue
            app_id, activity = d.get("app_id"), d.get("activity")
            if not app_id:
                log(d.get("message") or "Discord status is turned off on the server.")
                time.sleep(120)
                continue
            if discord.app_id != app_id:
                if not discord.connect(app_id):
                    if not waiting:
                        log("Waiting for the Discord app to be open on this computer...")
                        waiting = True
                    time.sleep(15)
                    continue
                log("Connected to Discord.")
                waiting, last = False, None
            key = json.dumps(activity, sort_keys=True)
            if key != last:
                res = discord.set_activity(activity)
                if activity and res.get("evt") == "ERROR":
                    # Older Discord versions don't know every field: fall back to the basics.
                    discord.set_activity({k: v for k, v in activity.items() if k not in ("type", "status_display_type", "buttons")})
                last = key
                log("Now showing: %s" % ("%s by %s" % (activity.get("details"), activity.get("state")) if activity else "nothing (paused)"))
            time.sleep(d.get("poll") or 5)
        except OSError as ex:
            log("Lost the connection to Discord (%s). Reconnecting..." % ex)
            discord.close()
            time.sleep(5)
        except Exception as ex:
            log("Something went wrong (%r). Trying again in 30 seconds." % ex)
            discord.close()
            time.sleep(30)


def main(args):
    if "--background" in args:
        return run(background=True)
    if "--run" in args:
        stop_running()
        return run()
    if "--stop" in args:
        print("Stopped." if stop_running() else "It wasn't running.")
        return 0
    if "--uninstall" in args:
        uninstall()
        print("Removed. It won't start again, and the copy in %s is gone." % HOME)
        return 0
    return install()


if __name__ == "__main__":
    code = 1
    try:
        code = main(sys.argv[1:])
    except KeyboardInterrupt:
        print()
        log("Stopped.")
        code = 0
    if "--background" not in sys.argv and sys.stdin is not None and sys.stdin.isatty():
        try:
            input("\nPress Enter to close this window.")
        except (EOFError, KeyboardInterrupt):
            pass
    sys.exit(code)
'''

def presence_helper(server, key):
    site = str(cfg().get("site_title") or "Axdio").replace('"', "'").replace("\\", "")[:60]
    return (PRESENCE_HELPER.replace("__SITE_REPR__", repr(site)).replace("__SITE__", site)
            .replace("__SERVER__", repr(server.rstrip("/"))).replace("__KEY__", repr(key)))

_presence_polls = {}   # username -> when their helper last asked

@app.route("/api/user/presence", methods=["GET", "POST", "DELETE"])
def user_presence():
    u = _me()
    if request.method == "POST":
        if not discord_presence_ready(): return jsonify({"error": "Discord status isn't set up on this server."}), 400
        key = "axp_" + secrets.token_urlsafe(24)
        with users_lock:
            users_data[u]["presence"] = {"hash": token_hash(key), "created": time.time()}
            save_users(u)
        activity("account", "Set up Discord status", u)
        server = (cfg().get("public_url") or "").rstrip("/") or page_origin(request.headers.get("Origin")) or base_url()
        # The helper script carries the key; Axdio for Windows talks to Discord itself and keeps the key ("key").
        return jsonify({"ok": True, "filename": "axdio-discord.py", "script": presence_helper(server, key), "key": key})
    if request.method == "DELETE":
        with users_lock:
            users_data[u].pop("presence", None)
            save_users(u)
        return jsonify({"ok": True})
    with users_lock: p = users_data[u].get("presence") or {}
    return jsonify({"available": discord_presence_ready(), "enabled": bool(p), "created": p.get("created"), "seen": _presence_polls.get(u, 0)})

_presence_shared = {}   # username -> the External song whose share link its Discord status shows

@app.route("/api/presence")
def presence_feed():
    """What the listener is playing, shaped as a Discord activity, for their helper."""
    auth = request.headers.get("Authorization", "")
    key = auth[7:].strip() if auth.startswith("Bearer ") else ""
    h = token_hash(key) if key else ""
    with users_lock:
        u = next((n for n, r in users_data.items() if h and hmac.compare_digest((r.get("presence") or {}).get("hash", ""), h)), None) if h else None
        if u and users_data[u].get("disabled"): u = None
    if not u: return jsonify({"error": "This helper was turned off."}), 401
    _presence_polls[u] = time.time()
    c = cfg()
    if not discord_presence_ready(): return jsonify({"app_id": None, "activity": None, "message": "Discord status is turned off on this server."})
    p = _presence.get(u)
    if not p or not p.get("playing") or time.time() - p["t"] > 45: return jsonify({"app_id": c["discord_client_id"], "activity": None, "poll": 5})
    base, site = (c.get("public_url") or base_url()).rstrip("/"), str(c.get("site_title") or "Axdio")
    src, item = source_of(p["rel"])
    if src:
        # A source's song (External): what the player said it is.
        meta = dict(p.get("meta") or {})
        if not meta.get("title"): return jsonify({"app_id": c["discord_client_id"], "activity": None, "poll": 5})
        meta.update(artist=meta.get("artist") or "", album=meta.get("album") or "", duration=meta.get("duration") or 0)
    else:
        if not library_entry(p["rel"]): return jsonify({"app_id": c["discord_client_id"], "activity": None, "poll": 5})
        meta = _track_meta(p["rel"])
        meta["title"] = sanitize_title_and_extract_num(meta["title"], p["rel"])[0]
        meta["duration"] = meta["duration"] or 0
    start = int(p["t"] - (p.get("pos") or 0))
    act = {"type": 2, "status_display_type": 2, "details": meta["title"][:128], "state": meta["artist"][:128] or "Unknown artist",
           "timestamps": {"start": start, **({"end": int(start + meta["duration"])} if meta["duration"] else {})},
           "assets": {"large_text": (meta["album"] or meta["title"])[:128]}}
    shareable = c.get("feature_sharing", True) and not FED_REMOTE_RE.match(p["rel"]) and (not c.get("require_login") or c.get("share_previews", True))
    if src:
        if meta.get("cover"): act["assets"]["large_image"] = meta["cover"]
        if shareable and SOURCE_ITEM_RE.fullmatch(item or "") and source_shareable(src):
            if _presence_shared.get(u) != p["rel"]:
                ext_remember([("track", src["id"], item)], u)          # its link works for whoever clicks it
                _presence_shared[u] = p["rel"]
            act["buttons"] = [{"label": f"Listen on {site}"[:32], "url": base + ext_link("track", src["id"], item)}]
    elif shareable:
        sid = share_id("t", p["rel"])
        act["assets"]["large_image"] = f"{base}/track/{sid}/cover.jpg"
        act["buttons"] = [{"label": f"Listen on {site}"[:32], "url": f"{base}/track/{sid}"}]
    return jsonify({"app_id": c["discord_client_id"], "activity": act, "poll": 5})

# ============================================================
# PLUGINS
# ============================================================
# Axdio doesn't come with any plugins, and none of them is part of it: they're separate projects by whoever made them.
# An admin installs them on the Plugins page, after confirming their password, from a link (a GitHub, GitLab or Codeberg
# repository, or any .zip or .tar.gz), from a file, from a folder on the server, or from PyPI. They're kept in
# config/plugins and can be turned off, updated or removed there. PLUGINS.md is the guide to making one.
#
# A plugin is a folder with an axdio-plugin.json (its manifest), a Python package with an "axdio.plugins" entry point, or
# both. Its Python code runs inside the server and gets a PluginAPI in register(api): routes, pages, settings, events,
# filters, scheduled jobs and storage, and `api.core`, the server module itself. Its scripts and styles go into the
# player (web/app/plugins.js gives them `Axdio`), the admin panel and shared pages. A plugin can do anything the server
# can, so AXDIO_SAFE_MODE=1 starts the server without loading any.
import importlib, importlib.metadata, importlib.util, shlex, tarfile, zipfile, tomllib, types
from pathlib import PurePosixPath

PLUGIN_API_VERSION = 2
PLUGIN_API_SUPPORTED = (1, 2)
PLUGIN_CATALOG = {}                 # add-ons that installed plugins register (api.add_plugin): packages they use
PLUGINS_FILE = PLUGINS_DIR / "plugins.json"
PLUGIN_LOCAL = PLUGINS_DIR / "local"        # plugins that are a folder, one folder each
PLUGIN_DATA = PLUGINS_DIR / "data"          # what plugins save (api.data_dir); kept when a plugin is removed unless asked
PLUGIN_STAGE = PLUGINS_DIR / "incoming"     # downloads being looked at before they're installed
PLUGIN_PREV = PLUGINS_DIR / "previous"       # the version each plugin had before its last update, to go back to
PLUGIN_SRC = PLUGINS_DIR / "source"          # the files a package plugin was installed from (they become its previous version)
# Extra pip options for servers behind a mirror or proxy, e.g. "--index-url https://pypi.example.com/simple".
PLUGIN_PIP_ARGS = shlex.split(os.environ.get("PLUGIN_PIP_ARGS", ""))
# For working on a plugin: PLUGIN_SOURCES="myplugin=/src/myplugin" updates that installed plugin from the folder.
PLUGIN_SOURCES = dict(x.strip().split("=", 1) for x in os.environ.get("PLUGIN_SOURCES", "").split(",") if "=" in x)
PLUGIN_ID_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,39}")
PLUGIN_RESERVED = {"check", "publish-check", "inspect", "install", "catalogs", "ui", "store", "client"}
PLUGIN_MAX_DOWNLOAD = 100 << 20
PLUGIN_MAX_UNPACKED = 400 << 20
PLUGIN_MAX_FILES = 8000
REPO_HOSTS = {"github.com": "github", "www.github.com": "github", "gitlab.com": "gitlab", "codeberg.org": "codeberg"}
REPO_SITES = {"github": "GitHub", "gitlab": "GitLab", "codeberg": "Codeberg"}
_plugins_lock = threading.RLock()
_plugin_job = {"state": "idle", "plugin": "", "action": "", "message": "", "log": collections.deque(maxlen=80), "started": 0}
_plugin_users = [0]                 # plugin modules in use right now (see plugin_module_session)
_plugin_reload = set()              # modules to load again once nothing is using them (after an update or removal)
_plugin_owner = {}                  # add-on id -> the plugin that added it
_plugin_loaded = {}                 # plugin id -> its module (a stand-in for plugins without Python), once registered
_plugin_errors = {}                 # plugin id -> why it couldn't be loaded
_plugin_previews = {}               # preview id -> a plugin downloaded and looked at, waiting to be installed
PLUGIN_ROUTES = {}                  # (plugin id, "admin" | "app" | "web", METHOD) -> [(pattern, access, handler)]
PLUGIN_PAGES = {}                   # plugin id -> admin pages it adds
PLUGIN_HOOKS = {}                   # hook name -> [(plugin id, function)]
PLUGIN_CLIENT = {}                  # plugin id -> {"app" | "admin" | "share": {"scripts": [...], "styles": [...]}}
PLUGIN_PUBLIC = {}                  # plugin id -> setting keys the player may read
_plugin_schema = {}                 # plugin id -> ids of the settings sections it added
_plugin_jobs = []                   # scheduled jobs (api.every)


class PluginSourceError(ValueError):
    """A download that didn't work, said the way an admin can act on. `code` is the HTTP status, when there was one, and
    `headers` the answer's headers (GitHub says there how long to wait when it limits how often it's asked)."""
    def __init__(self, message, code=None, headers=None):
        super().__init__(message)
        self.code = code
        self.headers = headers


def _norm_dist(name):
    return re.sub(r"[-_.]+", "-", str(name or "")).lower()

def _modname(pid):
    return re.sub(r"\W", "_", pid)

def plugins_state():
    st = _load_json_file(PLUGINS_FILE, {})
    if not isinstance(st, dict): st = {}
    st.setdefault("plugins", {}); st.setdefault("latest", {}); st.setdefault("catalogs", [])
    return st

def plugins_save(st):
    """plugins.json holds access tokens for private repositories, so only the server's user can read it."""
    _save_json_file(PLUGINS_FILE, st)
    try: os.chmod(PLUGINS_FILE, 0o600)
    except OSError: pass

def plugin_record(pid):
    rec = plugins_state()["plugins"].get(pid)
    return rec if rec and rec.get("kind") in ("package", "folder") else None

def installed_plugins():
    """{id: record} of the plugins installed (not the add-ons they brought along)."""
    return {q: r for q, r in plugins_state()["plugins"].items() if r.get("kind") in ("package", "folder")}

def plugin_versions(env=None):
    """{distribution name: version} for what's installed in the plugin environment."""
    return {n: d.version for n, d in _env_dists(env).items()}

def _env_dists(env=None):
    out = {}
    try: dists = list(importlib.metadata.distributions(path=plugin_site_dirs(env)))
    except Exception: return out
    for d in dists:
        # One unreadable package (say, one pip is still writing) mustn't hide the others.
        try:
            n = _norm_dist(d.metadata["Name"])
            if n: out[n] = d
        except Exception: continue
    return out

def plugin_name(pid):
    rec = plugins_state()["plugins"].get(pid) or {}
    return (PLUGIN_CATALOG.get(pid) or {}).get("name") or rec.get("name") or pid

def plugin_version(pid):
    p = PLUGIN_CATALOG.get(pid)
    if p: return plugin_versions().get(_norm_dist(p["package"]))
    rec = plugin_record(pid)
    return rec.get("version") if rec else None

def plugin_ready(pid):
    """True when the plugin (and whatever it needs) is installed, and for a plugin, loaded."""
    p = PLUGIN_CATALOG.get(pid)
    if not p: return pid in _plugin_loaded
    have = plugin_versions()
    return bool(have.get(_norm_dist(p["package"]))) and all(have.get(_norm_dist(PLUGIN_CATALOG[n]["package"])) for n in p.get("needs", []) if n in PLUGIN_CATALOG)

def plugin_command(pid):
    p = PLUGIN_CATALOG.get(pid) or {}
    exe = PLUGIN_ENV / "bin" / p.get("command", "")
    return str(exe) if p.get("command") and exe.exists() and plugin_ready(pid) else None

def plugin_hook(name):
    return [fn for _, fn in PLUGIN_HOOKS.get(name, [])]

class PluginMissing(Exception):
    def __init__(self, pid):
        self.pid = pid
        super().__init__(f"{plugin_name(pid)} isn't installed. An admin can install it under Plugins.")

class plugin_module_session:
    """`with plugin_module_session("some_module", pid) as mod: ...`. Raises PluginMissing when that plugin isn't
    installed. A newer version installed while the server runs is loaded here, once nothing is using the old one."""
    def __init__(self, module, pid):
        self.module, self.pid = module, pid
    def __enter__(self):
        m = self.module
        with _plugins_lock:
            if not plugin_version(self.pid): raise PluginMissing(self.pid)
            if m in _plugin_reload and _plugin_users[0] == 0:
                _drop_modules(m)
                _plugin_reload.discard(m)
                importlib.invalidate_caches()
            _plugin_users[0] += 1
        try:
            return importlib.import_module(m)
        except Exception:
            self.__exit__()
            raise
    def __exit__(self, *exc):
        with _plugins_lock: _plugin_users[0] -= 1
        return False

def _drop_modules(name):
    for k in [k for k in sys.modules if k == name or k.startswith(name + ".")]: del sys.modules[k]

# --- What a plugin is: its manifest, and what's in its folder ---
_MF_TEXT = {"id": 40, "name": 60, "version": 40, "description": 800, "author": 120, "license": 80, "homepage": 300,
            "icon": 40, "axdio": 20, "server": 120, "module": 120}
_FIELD_TYPES = {"bool", "number", "select", "multi", "text", "textarea", "url", "code", "color", "secret"}

def _asset_path(f):
    f = str(f or "").strip()
    parts = PurePosixPath(f).parts
    if not f or len(f) > 200 or f.startswith("/") or "\\" in f or ".." in parts or not parts:
        raise ValueError(f"\"{f[:60]}\" isn't a file in the plugin's static folder.")
    return "/".join(parts)

def _clean_section(sec, pid=None):
    """A settings section, checked: fields of known types, with keys that start with the plugin's id."""
    if not isinstance(sec, dict) or not isinstance(sec.get("fields"), list) or not sec.get("id"):
        raise ValueError("A settings section needs an \"id\", a \"title\" and a list of \"fields\".")
    out = {"id": str(sec["id"])[:40], "title": str(sec.get("title") or sec["id"])[:80], "fields": []}
    if sec.get("desc"): out["desc"] = str(sec["desc"])[:600]
    prefix = _modname(pid) + "_" if pid else None
    for f in sec["fields"][:60]:
        if not isinstance(f, dict) or not isinstance(f.get("key"), str) or f.get("type") not in _FIELD_TYPES or "default" not in f:
            raise ValueError("Each setting needs a \"key\", a \"type\" (bool, number, select, multi, text, textarea, url, code, color or secret) and a \"default\".")
        if prefix and not f["key"].startswith(prefix):
            raise ValueError(f"The setting \"{f['key']}\" must start with \"{prefix}\", so it can't be mistaken for one of Axdio's.")
        if f["type"] in ("select", "multi") and not isinstance(f.get("options"), list):
            raise ValueError(f"The setting \"{f['key']}\" needs a list of options.")
        out["fields"].append(dict(f, label=str(f.get("label") or f["key"])[:120]))
    return out

def _clean_manifest(raw, pid_hint=None):
    if not isinstance(raw, dict): raise ValueError("axdio-plugin.json must hold an object: { \"id\": …, \"name\": … }.")
    m = {}
    for k, n in _MF_TEXT.items():
        v = raw.get(k)
        if v is None or v == "": continue
        if not isinstance(v, (str, int, float)): raise ValueError(f"\"{k}\" in axdio-plugin.json must be text.")
        m[k] = str(v).strip()[:n]
    try: m["api"] = int(raw.get("api", PLUGIN_API_VERSION))
    except (TypeError, ValueError): raise ValueError("\"api\" in axdio-plugin.json must be a number.")
    req = raw.get("requires") or []
    if not isinstance(req, list) or not all(isinstance(x, str) for x in req):
        raise ValueError("\"requires\" in axdio-plugin.json must be a list of Python packages, like [\"requests>=2\"].")
    m["requires"] = [x.strip() for x in req if x.strip()][:40]
    for where in ("app", "admin", "share"):
        spec = raw.get(where)
        if spec is None: continue
        if not isinstance(spec, dict): raise ValueError(f"\"{where}\" in axdio-plugin.json must look like {{\"scripts\": [...], \"styles\": [...]}}.")
        out = {}
        for kind in ("scripts", "styles"):
            files = spec.get(kind) or []
            if isinstance(files, str): files = [files]
            out[kind] = [_asset_path(f) for f in files][:20]
        m[where] = out
    pages = raw.get("admin_pages") or []
    if not isinstance(pages, list): raise ValueError("\"admin_pages\" in axdio-plugin.json must be a list.")
    m["admin_pages"] = [{"id": str(p.get("id") or "")[:40], "title": str(p.get("title") or p.get("id") or "")[:60],
                         "icon": str(p.get("icon") or "plugins")[:40], "script": _asset_path(p.get("script")),
                         "group": str(p.get("group") or "Library")[:40]} for p in pages[:10] if isinstance(p, dict) and p.get("id")]
    sections = raw.get("settings") or []
    if isinstance(sections, dict): sections = [sections]
    m["settings"] = [_clean_section(s, m.get("id") or pid_hint) for s in sections[:10]]
    return m

def _read_pyproject(root):
    f = root / "pyproject.toml"
    if not f.is_file(): return {}, {}
    try: data = tomllib.loads(f.read_text("utf-8"))
    except Exception as ex: raise ValueError(f"pyproject.toml couldn't be read: {ex}")
    project = data.get("project") or {}
    return project, data.get("build-system") or {}

def _pretty(name):
    name = re.sub(r"^axdio[-_ ]", "", str(name or ""), flags=re.I).replace("-", " ").replace("_", " ").strip()
    return name[:1].upper() + name[1:] if name else ""

def _legacy_plugin(root, project):
    """A package made for Axdio 2.8-2.11, before manifests: one module with AXDIO_API and register(api). Those versions
    knew it by its package name without "axdio-", so that's its id. Returns (id, module, interface version) or None."""
    name = _norm_dist(project.get("name") or "")
    found = []
    for d in sorted(root.iterdir()):
        init = d / "__init__.py"
        if not (d.is_dir() and init.is_file()): continue
        try: code = init.read_text("utf-8", errors="replace")
        except OSError: continue
        m = re.search(r"(?m)^AXDIO_API\s*=\s*(\d+)", code)
        if m and "def register" in code: found.append((d.name, int(m.group(1))))
    if not name or len(found) != 1: return None
    return name.removeprefix("axdio-"), found[0][0], found[0][1]

def inspect_plugin(root, pid_hint=None, compat=True):
    """What a downloaded plugin is: id, name, version, what it adds and what it needs. Raises ValueError when it isn't
    an Axdio plugin, or (with `compat`) doesn't work with this server."""
    raw = {}
    mf = root / "axdio-plugin.json"
    if mf.is_file():
        if mf.stat().st_size > 256 << 10: raise ValueError("axdio-plugin.json is too big.")
        try: raw = json.loads(mf.read_text("utf-8"))
        except ValueError as ex: raise ValueError(f"axdio-plugin.json isn't valid JSON: {ex}")
    project, build = _read_pyproject(root)
    eps = ((project.get("entry-points") or {}).get("axdio.plugins") or {})
    package = (root / "pyproject.toml").is_file() or (root / "setup.py").is_file()
    legacy = _legacy_plugin(root, project) if package and not raw and not eps else None
    if legacy: raw = {"id": legacy[0], "module": legacy[1], "api": legacy[2]}
    if not raw and not eps:
        raise ValueError("This isn't an Axdio plugin: it has no axdio-plugin.json, and its pyproject.toml has no \"axdio.plugins\" "
                         "entry point. PLUGINS.md in Axdio's repository explains what a plugin needs.")
    m = _clean_manifest(raw, pid_hint)
    pid = (m.get("id") or (next(iter(eps)) if len(eps) == 1 else pid_hint or "")).strip().lower()
    if not PLUGIN_ID_RE.fullmatch(pid) or pid in PLUGIN_RESERVED:
        raise ValueError(f"The plugin's id \"{pid}\" can't be used. Ids are 1-40 lowercase letters, digits, dashes or underscores.")
    m["id"] = pid
    if m["settings"]: m["settings"] = [_clean_section(s, pid) for s in m["settings"]]
    module = m.get("module") or str(eps.get(pid) or "").split(":")[0].strip() or None
    if package and not module:
        raise ValueError("It's a Python package, but it doesn't say which module to load: add an \"axdio.plugins\" entry point "
                         f"to pyproject.toml ({pid} = \"your_module\") or \"module\" to axdio-plugin.json.")
    if not package and m.get("server"):
        target = (root / m["server"]).resolve()
        if root.resolve() not in target.parents or not (target.is_file() or (target / "__init__.py").is_file()):
            raise ValueError(f"axdio-plugin.json names \"{m['server']}\" as its server code, but it isn't in the plugin.")
    if m["api"] not in PLUGIN_API_SUPPORTED:
        raise ValueError(f"It was made for version {m['api']} of the plugin interface; this Axdio has {PLUGIN_API_VERSION}. Update Axdio first.")
    need = re.sub(r"^[>=~^ ]+", "", m.get("axdio") or "")
    if compat and need and _vtuple(need) > _vtuple(AXDIO_VERSION):
        raise ValueError(f"It needs Axdio {need} or newer, and this server has {AXDIO_VERSION}. Update Axdio first.")
    static = root / "static" if not package else None
    for where in ("app", "admin", "share"):
        for kind in ("scripts", "styles"):
            for f in (m.get(where) or {}).get(kind, []):
                if static is not None and not (static / f).is_file():
                    raise ValueError(f"axdio-plugin.json lists static/{f}, but the plugin doesn't have it.")
    authors = project.get("authors") or []
    urls = project.get("urls") or {}
    lic = project.get("license")
    info = {
        "id": pid, "kind": "package" if package else "folder", "module": module if package else None,
        "name": m.get("name") or _pretty(project.get("name") or pid), "version": m.get("version") or str(project.get("version") or "0"),
        "description": m.get("description") or str(project.get("description") or "")[:800],
        "author": m.get("author") or (str(authors[0].get("name") or "") if authors and isinstance(authors[0], dict) else ""),
        "license": m.get("license") or (lic.get("text", "") if isinstance(lic, dict) else str(lic or ""))[:80],
        "homepage": m.get("homepage") or str(urls.get("Homepage") or urls.get("homepage") or urls.get("Repository") or ""),
        "requires": m["requires"] if not package else [str(x) for x in project.get("dependencies") or []][:40],
        "manifest": m, "build_backend": str(build.get("build-backend") or ""),
    }
    info["adds"] = {"server": bool(package or m.get("server")), "app": bool(m.get("app")), "admin": bool(m.get("admin") or m["admin_pages"]),
                    "share": bool(m.get("share")), "settings": bool(m["settings"])}
    return info


# --- Where plugins come from ---
def parse_source(text):
    """What an admin typed or pasted, as a source. Raises ValueError with a readable message."""
    s = (text or "").strip()
    if not s: raise ValueError("Paste a link to the plugin.")
    if s.lower().startswith("pypi:"):
        name = s[5:].strip()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", name): raise ValueError("That isn't a PyPI package name.")
        return {"type": "pypi", "package": name}
    if s.startswith("/"): return {"type": "folder", "path": s.rstrip("/") or "/"}
    if re.fullmatch(r"[\w.-]+/[\w.-]+", s) and "." not in s.split("/")[0]: s = "https://github.com/" + s
    if not re.match(r"(?i)https?://", s): s = "https://" + s
    u = urllib.parse.urlsplit(s)
    try: host = (u.hostname or "").lower()
    except ValueError: host = ""
    if not re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*", host) or ("." not in host and host != "localhost"):
        raise ValueError("That doesn't look like a link.")
    parts = [p for p in u.path.split("/") if p]
    kind = REPO_HOSTS.get(host)
    if kind and len(parts) < 2: raise ValueError("Link to the repository itself, like https://github.com/owner/name.")
    if kind and not re.search(r"(?i)\.(zip|tar\.gz|tgz)$", u.path):
        branch = None
        if kind == "gitlab":
            cut = parts.index("-") if "-" in parts else len(parts)
            repo_parts, rest = parts[:cut], parts[cut + 1:]
            if rest[:1] == ["tree"] and len(rest) > 1: branch = "/".join(rest[1:])
        else:
            repo_parts, rest = parts[:2], parts[2:]
            if kind == "github" and rest[:1] == ["tree"] and len(rest) > 1: branch = "/".join(rest[1:])
            if kind == "codeberg" and rest[:2] == ["src", "branch"] and len(rest) > 2: branch = "/".join(rest[2:])
        repo_parts[-1] = re.sub(r"\.git$", "", repo_parts[-1])
        if len(repo_parts) < 2: raise ValueError("Link to the repository itself, like https://github.com/owner/name.")
        return {"type": kind, "repo": "/".join(repo_parts), "branch": branch}
    if host == "pypi.org" and parts[:1] == ["project"] and len(parts) >= 2: return {"type": "pypi", "package": parts[1]}
    if u.scheme.lower() != "https" and host not in ("localhost", "127.0.0.1"): raise ValueError("Use an https:// link.")
    return {"type": "url", "url": urllib.parse.urlunsplit((u.scheme.lower(), u.netloc, u.path, u.query, ""))}

def source_label(src):
    t = (src or {}).get("type")
    if t in REPO_SITES: return f"{REPO_SITES[t]} · {src['repo']}" + (f" ({src['branch']})" if src.get("branch") else "")
    if t == "url": return urllib.parse.urlsplit(src["url"]).hostname or "a link"
    if t == "pypi": return f"PyPI · {src['package']}"
    if t == "folder": return f"Folder · {src['path']}"
    if t == "upload": return "Uploaded file" + (f" · {src['name']}" if src.get("name") else "")
    return "Unknown"

def source_page(src):
    t = (src or {}).get("type")
    if t == "github": return f"https://github.com/{src['repo']}"
    if t == "gitlab": return f"https://gitlab.com/{src['repo']}"
    if t == "codeberg": return f"https://codeberg.org/{src['repo']}"
    if t == "pypi": return f"https://pypi.org/project/{src['package']}/"
    if t == "url": return src["url"]
    return None

class _TokenSafeRedirect(urllib.request.HTTPRedirectHandler):
    """Follow redirects, but never carry an access token to another host."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urllib.parse.urlsplit(newurl).hostname != urllib.parse.urlsplit(req.full_url).hostname:
            for h in ("Authorization", "Private-token"): new.remove_header(h)
        return new

_plugin_http = urllib.request.build_opener(_TokenSafeRedirect)

def _http(url, token=None, token_kind="bearer", accept=None, max_bytes=5 << 20, method="GET", timeout=30, headers=None):
    """(headers, body) of a request for plugins, with an access token if there is one. Errors say what to do."""
    h = {"User-Agent": f"Axdio/{AXDIO_VERSION}", **(headers or {})}
    if accept: h["Accept"] = accept
    if token:
        if token_kind == "gitlab": h["PRIVATE-TOKEN"] = token
        elif token_kind == "gitea": h["Authorization"] = f"token {token}"
        else: h["Authorization"] = f"Bearer {token}"
    host = urllib.parse.urlsplit(url).hostname or url
    try:
        with _plugin_http.open(urllib.request.Request(url, headers=h, method=method), timeout=timeout) as r:
            if method == "HEAD": return r.headers, b""
            data = r.read(max_bytes + 1)
            if len(data) > max_bytes: raise PluginSourceError(f"It's bigger than {max_bytes >> 20} MB, the most a plugin can be.")
            return r.headers, data
    except urllib.error.HTTPError as e:
        if e.code == 404:
            msg = "Not found. Check the link" + (", and that the access token can read this repository." if token
                                                 else ". If it's a private repository, add an access token.")
        elif e.code == 401: msg = "The access token was refused. Check that it's right and hasn't expired."
        elif e.code == 403 and e.headers.get("X-RateLimit-Remaining") == "0":
            msg = f"{host} limits how often it can be asked without an access token. Try again in an hour, or add a token."
        elif e.code == 403: msg = f"{host} refused access (403)." + ("" if token else " If it's private, add an access token.")
        else: msg = f"{host} answered with an error ({e.code})."
        raise PluginSourceError(msg, e.code, e.headers) from None
    except urllib.error.URLError as e:
        raise PluginSourceError(f"Couldn't reach {host}: {getattr(e, 'reason', e)}.")
    except (TimeoutError, OSError) as e:
        raise PluginSourceError(f"Couldn't reach {host}: {e}.")

def _repo_base(src):
    t, repo = src["type"], src["repo"]
    if t == "github": return "https://api.github.com/repos/" + repo
    if t == "gitlab": return "https://gitlab.com/api/v4/projects/" + urllib.parse.quote(repo, safe="")
    return "https://codeberg.org/api/v1/repos/" + repo

def _token_kind(src):
    return {"gitlab": "gitlab", "codeberg": "gitea"}.get((src or {}).get("type"), "bearer")

def _repo_json(src, path, token):
    accept = "application/vnd.github+json" if src["type"] == "github" else "application/json"
    extra = {"X-GitHub-Api-Version": "2022-11-28"} if src["type"] == "github" else None
    _, body = _http(_repo_base(src) + path, token, _token_kind(src), accept=accept, headers=extra)
    return json.loads(body or b"null")

def _token_hint(ex, src, token, files):
    """GitHub answers "not found" when a token lacks a permission. Say which one: seeing the repository (its tags and
    details) needs access to it; downloading its files (and reading commits) needs the Contents permission too."""
    if getattr(ex, "code", None) != 404 or not token or src["type"] != "github": return ex
    if files:
        return PluginSourceError("The access token can see this repository, but not download its files. On GitHub, edit the token "
                                 "(Settings → Developer settings → Personal access tokens) and set Repository permissions → Contents "
                                 "to Read-only. The token itself stays the same, so there's nothing to change here.", 404)
    return PluginSourceError(f"GitHub doesn't show {src['repo']} to this access token. Check the link, and that the token's "
                             "Repository access includes this repository.", 404)

def repo_latest(src, token=None):
    """The newest version tag ({"version": "1.2.3", "ref": "v1.2.3"}), or when there are none (or a branch was chosen),
    the newest commit of the branch ({"version": None, "ref": <commit>, "branch": <name>})."""
    t = src["type"]
    if not src.get("branch"):
        path = {"github": "/tags?per_page=100", "gitlab": "/repository/tags?per_page=100", "codeberg": "/tags?limit=50"}[t]
        best = None
        try: tags = _repo_json(src, path, token)
        except PluginSourceError as ex: raise _token_hint(ex, src, token, files=False) from None
        for tag in tags or []:
            name = str((tag or {}).get("name") or "")
            if re.fullmatch(r"v?\d+(\.\d+)*", name) and (best is None or _vtuple(name) > _vtuple(best)): best = name
        if best: return {"version": best.lstrip("v"), "ref": best}
    try: branch = src.get("branch") or (_repo_json(src, "", token) or {}).get("default_branch") or "main"
    except PluginSourceError as ex: raise _token_hint(ex, src, token, files=False) from None
    enc = urllib.parse.quote(branch, safe="")
    try:
        if t == "github": sha = (_repo_json(src, f"/commits/{enc}", token) or {}).get("sha")
        elif t == "gitlab": sha = ((_repo_json(src, f"/repository/branches/{enc}", token) or {}).get("commit") or {}).get("id")
        else: sha = ((_repo_json(src, f"/branches/{enc}", token) or {}).get("commit") or {}).get("id")
    except PluginSourceError as ex: raise _token_hint(ex, src, token, files=True) from None
    if not sha: raise PluginSourceError(f"Couldn't find the branch \"{branch}\".")
    return {"version": None, "ref": sha, "branch": branch}

def repo_archive_url(src, ref):
    base, enc = _repo_base(src), urllib.parse.quote(ref, safe="")
    if src["type"] == "github": return f"{base}/tarball/{enc}"
    if src["type"] == "gitlab": return f"{base}/repository/archive.tar.gz?sha={enc}"
    return f"{base}/archive/{enc}.tar.gz"

def pypi_json(package, version=None):
    v = f"/{urllib.parse.quote(version)}" if version else ""
    _, body = _http(f"https://pypi.org/pypi/{urllib.parse.quote(package)}{v}/json", accept="application/json")
    return json.loads(body)

def pypi_latest(package):
    return str(pypi_json(package)["info"]["version"])

def _unpack(data, dest):
    """Unpack a .zip or .tar.gz into dest safely: files only (no links), nothing outside dest, and limits on size and
    count. Returns the plugin's folder: the one inside when everything is in a single folder, as in repository archives."""
    dest.mkdir(parents=True, exist_ok=True)
    total, count = 0, 0

    def target(name):
        parts = PurePosixPath(name.replace("\\", "/")).parts
        if not parts or name.startswith("/") or ".." in parts or ":" in parts[0]: return None
        return dest.joinpath(*parts)

    def write(path, stream, size):
        nonlocal total, count
        count += 1
        total += max(size, 0)
        if count > PLUGIN_MAX_FILES: raise ValueError(f"It has more than {PLUGIN_MAX_FILES} files.")
        if total > PLUGIN_MAX_UNPACKED: raise ValueError(f"Unpacked, it's bigger than {PLUGIN_MAX_UNPACKED >> 20} MB.")
        path.parent.mkdir(parents=True, exist_ok=True)
        written = 0
        with open(path, "wb") as out:
            while True:
                chunk = stream.read(1 << 16)
                if not chunk: break
                written += len(chunk)
                if written > max(size, 0) + (1 << 16) or total - size + written > PLUGIN_MAX_UNPACKED:
                    raise ValueError("A file in it is bigger than it says.")
                out.write(chunk)

    if data[:4] == b"PK\x03\x04" or data[:4] == b"PK\x05\x06":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for info in z.infolist():
                if info.is_dir() or (info.external_attr >> 16) & 0o170000 == 0o120000: continue    # folders, links
                path = target(info.filename)
                if path is None: continue
                with z.open(info) as f: write(path, f, info.file_size)
    elif data[:2] == b"\x1f\x8b" or data[257:262] == b"ustar":
        try: tf = tarfile.open(fileobj=io.BytesIO(data), mode="r:*")
        except tarfile.TarError as ex: raise ValueError(f"The archive couldn't be read: {ex}")
        with tf:
            for member in tf:
                if not member.isfile(): continue
                path = target(member.name)
                if path is None or member.name.startswith("pax_global_header"): continue
                f = tf.extractfile(member)
                if f is not None: write(path, f, member.size)
    else:
        raise ValueError("That isn't a .zip or .tar.gz file.")
    root = dest
    while True:
        entries = [e for e in root.iterdir() if e.name not in ("__MACOSX",)]
        if len(entries) == 1 and entries[0].is_dir() and not (root / "axdio-plugin.json").exists(): root = entries[0]
        else: break
    return root

_COPY_SKIP = shutil.ignore_patterns(".git", "__pycache__", "*.pyc", "node_modules", ".venv", "venv", "build", "*.egg-info", ".DS_Store")

def _new_stage():
    PLUGIN_STAGE.mkdir(parents=True, exist_ok=True)
    d = PLUGIN_STAGE / uuid.uuid4().hex
    d.mkdir()
    return d

def _folder_signature(path):
    """Changes whenever a file in a plugin folder does (for "update available" on plugins installed from a folder)."""
    h = hashlib.sha1()
    for root, dirs, files in os.walk(path):
        dirs[:] = sorted(d for d in dirs if d not in (".git", "__pycache__", "node_modules", ".venv", "venv", "build") and not d.endswith(".egg-info"))
        for f in sorted(files):
            if f.endswith(".pyc"): continue
            try: st = os.stat(os.path.join(root, f))
            except OSError: continue
            h.update(f"{os.path.relpath(os.path.join(root, f), path)}:{st.st_size}:{st.st_mtime_ns}".encode())
    return h.hexdigest()[:16]

def check_sha256(data, sha256):
    """A download against the checksum a catalog gives for it. Nothing is unpacked when they differ."""
    if sha256 and hashlib.sha256(data).hexdigest() != sha256.lower():
        raise PluginSourceError("The download doesn't match the checksum its catalog gives, so it wasn't installed. It may have "
                                "been changed since the catalog was made, or the catalog is out of date. Tell whoever runs the catalog.")

def fetch_plugin(src, token=None, want=None, upload=None, sha256=None, got=None):
    """Download a plugin into a new folder under config/plugins/incoming. Returns (stage, root, ref): the folder to
    clean up afterwards, the plugin's own folder inside it, and which version this is (a tag, commit, ETag…).
    With `sha256` (from a catalog), the download must match it. A dict as `got` is given the download's size and checksum."""
    def keep(data):
        if got is not None: got.update(size=len(data), sha256=hashlib.sha256(data).hexdigest())
    t = src["type"]
    if sha256 and t == "folder": raise PluginSourceError("A folder can't be checked against a checksum.")
    stage = _new_stage()
    try:
        if t in REPO_SITES:
            latest = want or repo_latest(src, token)
            try: _, data = _http(repo_archive_url(src, latest["ref"]), token, _token_kind(src), max_bytes=PLUGIN_MAX_DOWNLOAD, timeout=180)
            except PluginSourceError as ex: raise _token_hint(ex, src, token, files=True) from None
            check_sha256(data, sha256); keep(data)
            return stage, _unpack(data, stage / "src"), latest["ref"]
        if t == "url":
            headers, data = _http(src["url"], token, max_bytes=PLUGIN_MAX_DOWNLOAD, timeout=180)
            check_sha256(data, sha256); keep(data)
            ref = headers.get("ETag") or headers.get("Last-Modified") or hashlib.sha256(data).hexdigest()[:16]
            return stage, _unpack(data, stage / "src"), ref
        if t == "upload":
            check_sha256(upload, sha256); keep(upload)
            return stage, _unpack(upload, stage / "src"), hashlib.sha256(upload).hexdigest()[:16]
        if t == "folder":
            path = Path(PLUGIN_SOURCES.get(src.get("id", ""), src["path"]))
            if not path.is_dir(): raise PluginSourceError(f"There's no folder {path} on the server (inside Axdio's container).")
            shutil.copytree(path, stage / "src", ignore=_COPY_SKIP)
            return stage, stage / "src", _folder_signature(path)
        raise PluginSourceError("Plugins from PyPI are installed with pip directly.")
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise

def source_latest(rec):
    """What the newest version of an installed plugin is ({"version", "ref"}), or None when that can't be known."""
    src, token = rec.get("source") or {}, rec.get("token")
    t = src.get("type")
    if t in REPO_SITES: return repo_latest(src, token)
    if t == "pypi":
        v = pypi_latest(src["package"])
        return {"version": v, "ref": v}
    if t == "url":
        headers, _ = _http(src["url"], token, method="HEAD")
        ref = headers.get("ETag") or headers.get("Last-Modified")
        return {"version": None, "ref": ref} if ref else None
    if t == "folder":
        path = Path(PLUGIN_SOURCES.get(src.get("id", ""), src["path"]))
        if not path.is_dir(): return None
        try: v = str(json.loads((path / "axdio-plugin.json").read_text("utf-8")).get("version") or "")
        except Exception: v = ""
        if not v: v = str((_read_pyproject(path)[0] or {}).get("version") or "")
        return {"version": v or None, "ref": _folder_signature(path)}
    return None

def store_moved_on(pid, rec, entries=None):
    """For a plugin installed from the download a catalog gives for one of its older versions (picked in the Store):
    (its Store entry, store_download() of the newest version that works here) when that is newer, else None.
    Its own link never changes, so without this it would never hear of a newer version."""
    src = (rec or {}).get("source") or {}
    if src.get("type") != "url" or not pid: return None
    try: entries = store_entries() if entries is None else entries
    except Exception: return None
    for e in entries:
        if e.get("id") != pid: continue
        srcs = []
        for v in e.get("versions") or []:
            try: srcs.append(parse_source(v["source"])) if v.get("source") else None
            except ValueError: pass
        if src not in srcs: continue
        try: dl = store_download(e)
        except Exception: return None              # e.g. its newer versions need a newer Axdio
        if dl[0] != src and _vtuple(dl[3]["version"]) > _vtuple(rec.get("version")): return e, dl
        return None
    return None

def has_update(rec, latest):
    if not rec or not latest or not isinstance(latest, dict): return False
    if latest.get("store") and latest.get("version"):           # see store_moved_on()
        return _vtuple(latest["version"]) > _vtuple(rec.get("version"))
    if (rec.get("source") or {}).get("type") in REPO_SITES and not latest.get("branch") and latest.get("version"):
        return _vtuple(latest["version"]) > _vtuple(rec.get("version"))
    if (rec.get("source") or {}).get("type") == "pypi":
        return bool(latest.get("version")) and _vtuple(latest["version"]) > _vtuple(rec.get("version"))
    return bool(latest.get("ref")) and latest["ref"] != rec.get("ref")


# --- Installing, updating and removing ---
def _plugin_log(line):
    line = str(line).rstrip()
    if line: _plugin_job["log"].append(line[:300])

def _pip(args, env=None, timeout=1800):
    """Run pip for the plugin environment, streaming its output into the job log."""
    py = (env or PLUGIN_ENV) / "bin" / "python"
    cmd = [str(py), "-m", "pip", *args, "--disable-pip-version-check", "--no-input", "--no-cache-dir", "--progress-bar", "off", *PLUGIN_PIP_ARGS]
    if args[:1] == ["uninstall"]: cmd = [str(py), "-m", "pip", *args, "--disable-pip-version-check", "--no-input"]
    _plugin_log("$ pip " + " ".join(a if not a.startswith(str(PLUGIN_STAGE)) else "<the plugin>" for a in args))
    last = ""
    deadline = time.time() + timeout
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
                          env={**os.environ, "PIP_ROOT_USER_ACTION": "ignore", "PYTHONNOUSERSITE": "1"}) as proc:
        for line in iter(proc.stdout.readline, ""):
            if line.strip():
                last = line.strip()
                if not last.startswith(("Requirement already satisfied", "  ")): _plugin_log(last)
            if time.time() > deadline:
                proc.kill(); raise RuntimeError("pip took too long.")
        proc.wait()
    if proc.returncode != 0: raise RuntimeError(last or f"pip failed ({proc.returncode})")

def plugin_env_ok(env=None):
    """The environment exists and was made for this server's Python (an image with a newer Python needs a new one)."""
    env = env or PLUGIN_ENV
    return (env / "bin" / "python").exists() and (env / "lib" / PY_DIR / "site-packages").is_dir()

def _make_env(env):
    """A Python environment for plugins. It sees the server's own packages, so shared libraries aren't installed twice."""
    shutil.rmtree(env, ignore_errors=True)
    env.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run([sys.executable, "-m", "venv", "--system-site-packages", "--without-pip", str(env)], capture_output=True, text=True, timeout=300)
    if r.returncode != 0: raise RuntimeError((r.stderr or r.stdout).strip()[-300:] or "Couldn't create the plugin environment.")

def _ensure_env():
    if not plugin_env_ok():
        _plugin_job["message"] = "Setting up a place for plugins…"
        _make_env(PLUGIN_ENV)
        add_plugin_paths()

def _plugins_changed(modules):
    """Make installed or removed plugins visible to this process without a restart."""
    add_plugin_paths()
    importlib.invalidate_caches()
    with _plugins_lock: _plugin_reload.update(m for m in modules if m)

def _record_module(pid, rec):
    if rec.get("kind") == "package": return rec.get("module")
    if rec.get("kind") == "folder" and (rec.get("manifest") or {}).get("server"): return f"axdio_plugins.{_modname(pid)}"
    return None

def _install_package(root, info):
    """pip-install a plugin that's a Python package. Returns its distribution name."""
    _ensure_env()
    before = plugin_versions()
    local_backend = info.get("build_backend") in ("", "setuptools.build_meta", "setuptools.build_meta:__legacy__")
    first = ["--no-build-isolation"] if local_backend else []
    try: _pip(["install", "--upgrade", *first, str(root)])
    except RuntimeError:
        if not first: raise
        _plugin_log("Trying again with its own build tools…")
        _pip(["install", "--upgrade", str(root)])
    after = _env_dists()
    for name, d in after.items():
        try: eps = d.entry_points.select(group="axdio.plugins")
        except Exception: eps = []
        if any(ep.name == info["id"] for ep in eps): return name
    module = info.get("module") or ""
    for name, d in after.items():
        try:
            if module in (d.read_text("top_level.txt") or "").split(): return name
        except Exception: pass
    changed = [n for n, d in after.items() if before.get(n) != d.version]
    if len(changed) == 1: return changed[0]
    raise RuntimeError(f"pip installed it, but Axdio couldn't find the module \"{module}\" it should have.")

def _install_folder(root, info):
    pid = info["id"]
    if info["requires"]:
        _ensure_env()
        _pip(["install", "--upgrade", *info["requires"]])
    PLUGIN_LOCAL.mkdir(parents=True, exist_ok=True)
    dest, new, old = PLUGIN_LOCAL / pid, PLUGIN_LOCAL / f".{pid}.new", PLUGIN_LOCAL / f".{pid}.old"
    shutil.rmtree(new, ignore_errors=True); shutil.rmtree(old, ignore_errors=True)
    shutil.copytree(root, new, ignore=_COPY_SKIP)
    if dest.exists(): dest.rename(old)
    new.rename(dest)
    shutil.rmtree(old, ignore_errors=True)

def _stash_previous(pid, old, version):
    """Before a plugin is replaced by another version, copy the one that's there aside (or, from PyPI, just its
    version number) so it can be gone back to. Returns what _keep_previous needs, or None when there's nothing."""
    if not old.get("kind") or str(old.get("version") or "") == str(version or ""): return None
    if (old.get("source") or {}).get("type") == "pypi": return {"rec": old, "files": None}
    tree = PLUGIN_LOCAL / pid if old["kind"] == "folder" else PLUGIN_SRC / pid
    if not tree.is_dir(): return None          # installed before Axdio kept versions: nothing to go back to
    stage = _new_stage()
    shutil.copytree(tree, stage / "p", ignore=_COPY_SKIP)
    return {"rec": old, "files": stage}

def _keep_previous(pid, kept):
    """The new version is in: what _stash_previous set aside becomes the plugin's previous version (only one is kept)."""
    if not kept: return
    dest = PLUGIN_PREV / pid
    shutil.rmtree(dest, ignore_errors=True)
    if kept["files"]:
        PLUGIN_PREV.mkdir(parents=True, exist_ok=True)
        (kept["files"] / "p").rename(dest)
        shutil.rmtree(kept["files"], ignore_errors=True)
    with _plugins_lock:
        st = plugins_state()
        st.setdefault("previous", {})[pid] = {k: v for k, v in kept["rec"].items() if k != "latest"}
        plugins_save(st)

def plugin_previous(pid, st=None):
    """The version a plugin had before its last update, if it can be gone back to."""
    prev = ((st or plugins_state()).get("previous") or {}).get(pid)
    if not isinstance(prev, dict): return None
    if (prev.get("source") or {}).get("type") != "pypi" and not (PLUGIN_PREV / pid).is_dir(): return None
    return prev

def _install_from(info, root, src, token, ref, auto_update=None):
    """Install (or replace) a plugin from its unpacked folder, and remember where it came from."""
    pid = info["id"]
    with _plugins_lock: old = dict(plugins_state()["plugins"].get(pid) or {})
    _plugin_job["message"] = f"{'Updating' if old.get('kind') else 'Installing'} {info['name']}…"
    kept = _stash_previous(pid, old, info["version"])
    try:
        package = _install_package(root, info) if info["kind"] == "package" else None
        if info["kind"] == "folder": _install_folder(root, info)
    except BaseException:
        if kept and kept["files"]: shutil.rmtree(kept["files"], ignore_errors=True)
        raise
    _keep_previous(pid, kept)
    shutil.rmtree(PLUGIN_SRC / pid, ignore_errors=True)
    if package:
        PLUGIN_SRC.mkdir(parents=True, exist_ok=True)
        shutil.copytree(root, PLUGIN_SRC / pid, ignore=_COPY_SKIP)
    same_source = old.get("source") == src
    rec = {"kind": info["kind"], "name": info["name"], "version": info["version"], "ref": ref, "source": src,
           "installed": old.get("installed") or time.time(), "updated": time.time(),
           "auto_update": bool(old.get("auto_update")) if auto_update is None else bool(auto_update),
           "enabled": old.get("enabled", True), "manifest": info["manifest"], "description": info["description"],
           "author": info["author"], "license": info["license"], "homepage": info["homepage"]}
    if package: rec.update(package=package, module=info["module"])
    if token or (same_source and old.get("token")): rec["token"] = token or old.get("token")
    if info["kind"] == "package" and old.get("kind") == "folder": shutil.rmtree(PLUGIN_LOCAL / pid, ignore_errors=True)
    with _plugins_lock:
        st = plugins_state()
        st["plugins"][pid] = rec
        st["latest"].pop(pid, None)
        plugins_save(st)
    _plugins_changed(["plugin:" + pid])
    if package and old.get("package") and _norm_dist(old["package"]) != _norm_dist(package): _env_gc()
    return f"{info['name']} {info['version']} is {'updated' if old.get('kind') else 'installed'}."

def _install_pypi(src, version=None, auto_update=None):
    """A plugin from PyPI: pip installs it, and its "axdio.plugins" entry point says which plugin it is."""
    _ensure_env()
    before = _env_dists()
    spec = src["package"] + (f"=={version}" if version else "")
    _pip(["install", "--upgrade", spec])
    after = _env_dists()
    d = after.get(_norm_dist(src["package"]))
    eps = list(d.entry_points.select(group="axdio.plugins")) if d else []
    if not eps:
        if d and _norm_dist(src["package"]) not in before:
            try: _pip(["uninstall", "-y", src["package"]])
            except Exception: pass
        raise ValueError(f"{src['package']} isn't an Axdio plugin: it has no \"axdio.plugins\" entry point.")
    ep = eps[0]
    pid = ep.name.lower()
    if not PLUGIN_ID_RE.fullmatch(pid) or pid in PLUGIN_RESERVED: raise ValueError(f"Its plugin id \"{ep.name}\" can't be used.")
    meta = d.metadata
    with _plugins_lock: old = dict(plugins_state()["plugins"].get(pid) or {})
    _keep_previous(pid, _stash_previous(pid, old, d.version))
    shutil.rmtree(PLUGIN_SRC / pid, ignore_errors=True)
    rec = {"kind": "package", "name": _pretty(meta["Name"]), "version": d.version, "ref": d.version, "source": src,
           "installed": old.get("installed") or time.time(), "updated": time.time(), "package": _norm_dist(meta["Name"]),
           "module": ep.value.split(":")[0].strip(), "auto_update": bool(old.get("auto_update")) if auto_update is None else bool(auto_update),
           "enabled": old.get("enabled", True), "manifest": {"id": pid, "api": PLUGIN_API_VERSION, "requires": [], "admin_pages": [], "settings": []},
           "description": meta.get("Summary") or "", "author": meta.get("Author") or meta.get("Author-email") or "",
           "license": meta.get("License") or "", "homepage": meta.get("Home-page") or source_page(src)}
    with _plugins_lock:
        st = plugins_state()
        st["plugins"][pid] = rec
        st["latest"].pop(pid, None)
        plugins_save(st)
    _plugins_changed(["plugin:" + pid])
    return f"{rec['name']} {rec['version']} is {'updated' if old.get('kind') else 'installed'}."

def _update_plugin(pid, reinstall=False):
    rec = plugin_record(pid)
    if not rec: raise ValueError("That plugin isn't installed.")
    src, token = rec["source"], rec.get("token")
    reqs = (rec.get("manifest") or {}).get("requires") or []
    if reinstall and rec["kind"] == "folder" and (src["type"] == "upload" or not plugin_env_ok()):
        # Its files are here already; only the packages it needs have to go back into the environment.
        if reqs:
            _ensure_env()
            _pip(["install", "--upgrade", *reqs])
        return f"{rec['name']} is installed again."
    if src["type"] == "upload": raise ValueError(f"{rec['name']} was installed from a file. To update it, install the new version's file.")
    if src["type"] == "pypi":
        v = rec.get("version") if reinstall else None
        return _install_pypi(src, v)
    want = None
    moved = None if reinstall else store_moved_on(pid, rec)
    if moved:                       # installed from an older version's own download: the catalog's newest that works here
        src, sha, want, _ = moved[1]
        token = None
        if src["type"] == "pypi": return _install_pypi(src, None)
    if src["type"] in REPO_SITES and reinstall and rec.get("ref"): want = {"ref": rec["ref"]}
    if src["type"] in REPO_SITES and not want and not src.get("branch"): want = repo_latest(src, token)
    if not moved: sha = update_checksum(pid, src, want)
    stage, root, ref = fetch_plugin(dict(src, id=pid), token, want, sha256=sha)
    try:
        info = inspect_plugin(root, pid)
        if info["id"] != pid: raise ValueError(f"The new version is a different plugin (its id is \"{info['id']}\", not \"{pid}\").")
        if not reinstall and src["type"] in REPO_SITES and not src.get("branch") and _vtuple(info["version"]) < _vtuple(rec.get("version")):
            raise ValueError(f"The newest version tag holds {info['version']}, which is older than the installed {rec['version']}.")
        msg = _install_from(info, root, src, token, ref)
        return msg + (" The download matched its catalog's checksum." if sha else "")
    finally:
        shutil.rmtree(stage, ignore_errors=True)

def _rollback_plugin(pid):
    """Go back to the version a plugin had before its last update, from the files kept then (or PyPI's copy).
    The version being left becomes the previous one, so this can be undone the same way."""
    rec, prev = plugin_record(pid), plugin_previous(pid)
    if not rec or not prev: raise ValueError("There's no earlier version of that plugin to go back to.")
    src, name = prev.get("source") or {}, rec.get("name") or pid
    _plugin_job["message"] = f"Going back to {name} {prev.get('version')}…"
    if src.get("type") == "pypi": _install_pypi(src, prev.get("version"), auto_update=False)
    else:
        stage = _new_stage()
        try:
            root = stage / "p"
            shutil.copytree(PLUGIN_PREV / pid, root)
            info = inspect_plugin(root, pid)
            if info["id"] != pid: raise ValueError(f"The kept files are a different plugin (its id is \"{info['id']}\").")
            _install_from(info, root, src, prev.get("token"), prev.get("ref"), auto_update=False)
        finally:
            shutil.rmtree(stage, ignore_errors=True)
    return f"{name} is back to version {prev.get('version')}. Automatic updates are off for it, so it stays there."

def update_checksum(pid, src, want=None, entries=None):
    """The checksum a catalog gives for the download an update of an installed plugin is about to fetch, or None.
    Only a catalog that lists this plugin from the same source counts, and only for the version that will come:
    the tag `want` of a repository, or the newest version for a link. Folders and PyPI can't be checked."""
    if src.get("type") not in REPO_SITES and src.get("type") != "url": return None
    if src.get("branch"): return None
    if src["type"] in REPO_SITES and not (want or {}).get("ref"): return None
    for e in store_entries() if entries is None else entries:
        if e.get("id") != pid: continue
        try:
            if parse_source(e["source"]) != src: continue
        except ValueError: continue
        newest = e.get("version") or ""
        version = (want or {}).get("version") or str((want or {}).get("ref") or "").lstrip("v") if src["type"] in REPO_SITES else newest
        if not version: return None
        v = next((x for x in e.get("versions") or [] if x.get("version") == version), None)
        if v and v.get("source"):
            try:
                if parse_source(v["source"]) != src: return None     # that version downloads from elsewhere
            except ValueError: return None
        sha = (v or {}).get("sha256") or (e.get("sha256") if version == newest else None)
        return str(sha).lower() if sha and re.fullmatch(r"[0-9a-fA-F]{64}", str(sha)) else None
    return None

def _dist_roots():
    """(name, extras) of every package the installed plugins and add-ons need directly, or None when that can't be told."""
    from packaging.requirements import Requirement
    roots = []
    for pid, rec in plugins_state()["plugins"].items():
        kind = rec.get("kind")
        specs = []
        if kind == "package": specs = [rec.get("package") or ""]
        elif kind == "folder": specs = (rec.get("manifest") or {}).get("requires") or []
        else:
            p = PLUGIN_CATALOG.get(pid)
            if not p: return None                              # an add-on of a plugin that isn't loaded: don't guess
            specs = list(p.get("install") or [p["package"]]) + list(p.get("parts") or [])
        for s in specs:
            try: r = Requirement(s)
            except Exception: continue
            roots.append((_norm_dist(r.name), set(r.extras)))
    return roots

def _env_gc():
    """Uninstall what no installed plugin needs any more (what a removed plugin brought along)."""
    from packaging.requirements import Requirement
    if not plugin_env_ok(): return
    roots = _dist_roots()
    if roots is None: return
    if not roots and not any(r.get("kind") for r in plugins_state()["plugins"].values()):
        shutil.rmtree(PLUGIN_ENV, ignore_errors=True)
        return
    dists = _env_dists()
    keep, todo = set(), list(roots)
    seen = set()
    while todo:
        name, extras = todo.pop()
        key = (name, frozenset(extras))
        if key in seen: continue
        seen.add(key)
        keep.add(name)
        d = dists.get(name)
        if not d: continue
        for line in d.requires or []:
            try: r = Requirement(line)
            except Exception: continue
            if r.marker is not None:
                try:
                    if not any(r.marker.evaluate({"extra": e}) for e in (extras | {""})): continue
                except Exception: continue
            todo.append((_norm_dist(r.name), set(r.extras)))
    drop = sorted(n for n in dists if n not in keep and n not in ("pip", "setuptools", "wheel"))
    if drop:
        _plugin_job["message"] = "Removing what it brought along…"
        _pip(["uninstall", "-y", *drop])

def _plugin_remove(pid, delete_data=False):
    st = plugins_state()
    rec = st["plugins"].get(pid) or {}
    p = PLUGIN_CATALOG.get(pid)
    name = plugin_name(pid)
    addons = [q for q, o in _plugin_owner.items() if o == pid] + [q for q, r in st["plugins"].items() if r.get("owner") == pid]
    if rec.get("kind") or pid in _plugin_loaded:
        _plugin_unregister(pid)                 # stop using it before its files go
        mod = _record_module(pid, rec)
        if mod: _drop_modules(mod)
    if p and not rec.get("kind"):
        # An add-on: uninstalled below with whatever only it needed.
        pass
    with _plugins_lock:
        st = plugins_state()
        for q in [pid] + addons: st["plugins"].pop(q, None); st["latest"].pop(q, None)
        st.get("previous", {}).pop(pid, None)
        plugins_save(st)
    if rec.get("kind") == "folder": shutil.rmtree(PLUGIN_LOCAL / pid, ignore_errors=True)
    shutil.rmtree(PLUGIN_PREV / pid, ignore_errors=True); shutil.rmtree(PLUGIN_SRC / pid, ignore_errors=True)
    if p and not rec.get("kind") and plugin_env_ok():
        # The add-on itself goes even if something else still asks for it: an admin chose to remove it.
        try: _pip(["uninstall", "-y", p["package"]])
        except Exception as ex: _plugin_log(f"Couldn't uninstall {p['package']}: {ex}")
    _env_gc()
    if delete_data: shutil.rmtree(PLUGIN_DATA / pid, ignore_errors=True)
    if delete_data:
        with _db_lock: db().execute("DELETE FROM plugin_store WHERE plugin = ?", (pid,))
    _plugins_changed([(p or {}).get("module")])
    return f"{name} is removed."

def _install_specs(pid):
    p = PLUGIN_CATALOG[pid]
    return list(p.get("install") or [p["package"]])

def _addon_install(pid, update=False):
    p = PLUGIN_CATALOG[pid]
    _ensure_env()
    before = plugin_versions()
    _plugin_job["message"] = f"{'Updating' if update else 'Installing'} {p['name']}…"
    _pip(["install", "--upgrade", *_install_specs(pid)])
    after = plugin_versions()
    with _plugins_lock:
        st = plugins_state()
        st["plugins"].setdefault(pid, {"auto_update": False, "installed": time.time()})
        if _plugin_owner.get(pid): st["plugins"][pid]["owner"] = _plugin_owner[pid]
        plugins_save(st)
    changed = [c.get("module") for c in PLUGIN_CATALOG.values() if before.get(_norm_dist(c["package"])) != after.get(_norm_dist(c["package"]))]
    _plugins_changed(changed)
    v = after.get(_norm_dist(p["package"])) or "?"
    if update and before.get(_norm_dist(p["package"])) == v: return f"{p['name']} {v} is already the newest version."
    return f"{p['name']} {v} is {'updated' if update else 'installed'}."

def plugin_complete(pid):
    """An add-on installed with everything it comes with."""
    have = plugin_versions()
    p = PLUGIN_CATALOG.get(pid) or {}
    return bool(have.get(_norm_dist(p.get("package")))) and all(have.get(_norm_dist(x)) for x in p.get("parts", []))

def _needed_by(pid, installed):
    """Installed add-ons that need this one (not counting what comes with it)."""
    return [q for q, p in PLUGIN_CATALOG.items() if pid in p.get("needs", []) and q in installed and not p.get("part") and q != pid
            and _plugin_owner.get(q) != pid]

def plugins_busy():
    """Something that uses the plugins is running, so they shouldn't change underneath it."""
    busy = False
    for fn in plugin_hook("busy"):
        try: busy = busy or bool(fn())
        except Exception: pass
    return busy or bool(audit_state.get("fixing")) or _plugin_users[0] > 0

def start_plugin_job(pid, action, who=None, **kw):
    """install / update / reinstall / remove, one at a time, in the background. kw: preview (an inspected download
    to install), delete_data (remove), auto_update."""
    rec = plugins_state()["plugins"].get(pid) or {}
    is_plugin = rec.get("kind") in ("package", "folder")
    if action == "install" and not kw.get("preview") and not kw.get("pypi") and not is_plugin and pid not in PLUGIN_CATALOG:
        raise ValueError("There's no plugin by that name.")
    if action in ("update", "reinstall", "remove") and not is_plugin and pid not in PLUGIN_CATALOG and not rec:
        raise ValueError("That plugin isn't installed.")
    if action == "rollback" and not (is_plugin and plugin_previous(pid)):
        raise ValueError("There's no earlier version of that plugin to go back to.")
    p = PLUGIN_CATALOG.get(pid) or {}
    name = (kw.get("preview") or {}).get("info", {}).get("name") or plugin_name(pid)
    with _plugins_lock:
        if _plugin_job["state"] == "running": raise ValueError("Another plugin change is still running. Wait for it to finish.")
        installed = plugins_state()["plugins"]
        if action == "remove":
            if p.get("part"): raise ValueError(f"{p['name']} comes with {plugin_name(_plugin_owner.get(pid))}. Remove that instead.")
            users = _needed_by(pid, installed)
            if users: raise ValueError(f"{', '.join(plugin_name(q) for q in users)} needs {name}. Remove that first.")
        if action in ("update", "reinstall", "remove", "rollback") and plugins_busy():
            raise ValueError("Something that uses the plugins is running, like a download or a repair. Try again when it's finished.")
        _plugin_job.update(state="running", plugin=pid, action=action, message="Starting…", started=time.time(), versions=plugin_versions())
        _plugin_job["log"].clear()

    def run():
        try:
            if action == "remove": msg = _plugin_remove(pid, bool(kw.get("delete_data")))
            elif action == "rollback": msg = _rollback_plugin(pid)
            elif kw.get("preview"):
                pv = kw["preview"]
                try:
                    if pv["src"]["type"] == "pypi": msg = _install_pypi(pv["src"], pv.get("pin"), kw.get("auto_update"))
                    else: msg = _install_from(pv["info"], pv["root"], pv["src"], pv.get("token"), pv["ref"], kw.get("auto_update"))
                finally:
                    if pv.get("stage"): shutil.rmtree(pv["stage"], ignore_errors=True)
            elif is_plugin: msg = _update_plugin(pid, reinstall=(action == "reinstall"))
            else: msg = _addon_install(pid, update=(action == "update"))
            load_plugins()                      # before saying it's done, so its pages and routes are there when asked for
            err = _plugin_errors.get(pid) if pid in installed_plugins() else None
            if err: msg += f" It couldn't be started, though: {err}"
            _plugin_job.update(state="error" if err else "done", message=msg)
            activity("plugins", msg if who else f"{msg} (automatic update)", who, "warn" if err else "info")
        except Exception as ex:
            try: load_plugins()
            except Exception: pass
            _plugin_job.update(state="error", message=f"That didn't work: {ex}")
            activity("plugins", f"Couldn't {action} {name}: {ex}", who, "warn")
    threading.Thread(target=run, daemon=True, name="plugin-" + action).start()


# --- Looking at a plugin before installing it ---
def _clean_previews(max_age=3600):
    now = time.time()
    for k, pv in list(_plugin_previews.items()):
        if now - pv["at"] > max_age:
            _plugin_previews.pop(k, None)
            if pv.get("stage"): shutil.rmtree(pv["stage"], ignore_errors=True)
    if PLUGIN_STAGE.is_dir():
        live = {str(pv.get("stage")) for pv in _plugin_previews.values()}
        for d in PLUGIN_STAGE.iterdir():
            try:
                if str(d) not in live and now - d.stat().st_mtime > max_age: shutil.rmtree(d, ignore_errors=True)
            except OSError: pass

def preview_plugin(src, token=None, upload=None, sha256=None, want=None, store=None):
    """Download a plugin and say what it is, without installing it. The same download is installed if the admin agrees.
    From the Store: `sha256` the download must match, `want` a version tag of a repository ({"ref"}), `store` what the
    Store said about the version ({"version", "newest"})."""
    _clean_previews()
    if len(_plugin_previews) > 20: raise ValueError("Too many plugins are waiting to be installed. Try again in a while.")
    pin = (store or {}).get("version") if src["type"] == "pypi" and store and not store.get("newest") else None
    if src["type"] == "pypi":
        meta = (pypi_json(src["package"], pin) if pin else pypi_json(src["package"]))["info"]
        info = {"id": None, "kind": "package", "name": _pretty(meta.get("name")), "version": str(meta.get("version") or ""),
                "description": str(meta.get("summary") or "")[:800], "author": str(meta.get("author") or meta.get("author_email") or "")[:120],
                "license": str(meta.get("license") or "")[:80], "homepage": str(meta.get("home_page") or source_page(src)),
                "requires": [str(x) for x in meta.get("requires_dist") or [] if "extra ==" not in str(x)][:40],
                "adds": {"server": True, "app": False, "admin": False, "share": False, "settings": False}, "manifest": {}}
        stage, ref = None, info["version"]
    else:
        stage, root, ref = fetch_plugin(src, token, want=want, upload=upload, sha256=sha256)
        try:
            info = inspect_plugin(root)
            if store and store.get("id") and info["id"] != store["id"]:
                raise ValueError(f"Its catalog calls it \"{store['id']}\", but the download is the plugin \"{info['id']}\". It wasn't installed.")
        except BaseException:
            shutil.rmtree(stage, ignore_errors=True)
            raise
    key = secrets.token_urlsafe(12)
    _plugin_previews[key] = {"src": src, "token": token, "stage": stage, "root": root if stage else None, "ref": ref, "info": info, "at": time.time(),
                             "pin": pin}
    rec = plugin_record(info["id"]) if info.get("id") else None
    out = {k: v for k, v in info.items() if k not in ("manifest", "build_backend", "module")}
    out.update(preview=key, source=source_label(src), source_url=source_page(src), source_type=src["type"], private=bool(token),
               ask_password=install_asks_password())
    # Whether the download was checked: "ok" (it matches its catalog's checksum), "none" (the catalog gives none), or
    # None (not from a catalog, or from PyPI, which checks its own downloads).
    out["checksum"] = ("ok" if sha256 else "none") if store is not None and src["type"] != "pypi" else None
    if store is not None: out["store"] = {"version": store.get("version") or info.get("version"), "newest": bool(store.get("newest")), "compat": store.get("compat")}
    if rec: out["replaces"] = {"version": rec.get("version"), "source": source_label(rec.get("source")), "same_source": rec.get("source") == src,
                               "auto_update": bool(rec.get("auto_update"))}
    return out

# --- Checking a plugin before it's published (PLUGINS.md, "Publishing to the Store") ---
# What a plugin maker sees in the Store's "Check a plugin" (and catalog/check.py): what stops it from installing, what
# the Store would show badly or not at all, and a catalog entry for it with the download's size and checksum. Nothing
# is installed, and nothing in it is run (Python files are only compiled).
PUBLISH_JUNK = {".git", "__pycache__", "node_modules", ".venv", "venv", ".DS_Store", ".idea", ".vscode"}
PUBLISH_SECRET = re.compile(r"(?i)^(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore|jks)|id_(rsa|ed25519|ecdsa)|credentials\.json|secrets?\.json)$")

def image_size(data):
    """(width, height) of a PNG, GIF, WebP or JPEG, or None when it can't be told."""
    try:
        if data[:8] == b"\x89PNG\r\n\x1a\n": return struct.unpack(">II", data[16:24])
        if data[:6] in (b"GIF87a", b"GIF89a"): return struct.unpack("<HH", data[6:10])
        if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            kind = data[12:16]
            if kind == b"VP8X": return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
            if kind == b"VP8 ": w, h = struct.unpack("<HH", data[26:30]); return w & 0x3FFF, h & 0x3FFF
            if kind == b"VP8L": b = int.from_bytes(data[21:25], "little"); return (b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1
            return None
        if data[:3] == b"\xff\xd8\xff":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF: i += 1; continue
                marker = data[i + 1]
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7 or marker == 0xFF: i += 1 if marker == 0xFF else 2; continue
                seg = struct.unpack(">H", data[i + 2:i + 4])[0]
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9]); return w, h
                i += 2 + seg
    except struct.error: pass
    return None

def _store_picture(root, path, what):
    """A picture a manifest names (icon, screenshot): (problem or None, (w, h) or None)."""
    try: rel = _asset_path(path)
    except ValueError: return f"{what} \"{str(path)[:60]}\" isn't a path inside the plugin, like \"store/icon.png\".", None
    f = (root / rel)
    if not f.resolve().is_relative_to(root.resolve()) or not f.is_file(): return f"{what} \"{rel}\" isn't in the plugin.", None
    if f.stat().st_size > 4 << 20: return f"{what} \"{rel}\" is bigger than 4 MB; the Store doesn't show it.", None
    data = f.read_bytes()
    kind = _store_image_kind(data[:16]) or _sniff_image(data[:2048])[1]
    if kind not in ("image/png", "image/jpeg", "image/webp", "image/gif"):
        svg = " (SVG isn't shown, as it can carry scripts)" if kind == "image/svg+xml" else ""
        return f"{what} \"{rel}\" isn't a PNG, JPEG, WebP or GIF picture{svg}.", None
    return None, image_size(data)

def publish_check(root, src=None, ref=None, got=None, token=None):
    """Everything worth knowing before publishing the plugin in `root`. Returns {"findings": [{"level": "error" | "warn" |
    "ok", "text"}], "ready": no errors, "info": what it is, "entry": a catalog entry for it}."""
    found = []
    add = lambda level, text: found.append({"level": level, "text": text})
    try: info = inspect_plugin(root, compat=False)
    except ValueError as ex:
        add("error", str(ex))
        return {"findings": found, "ready": False, "info": None, "entry": None}
    package, m = info["kind"] == "package", info["manifest"]
    raw = {}
    if (root / "axdio-plugin.json").is_file():
        try: raw = json.loads((root / "axdio-plugin.json").read_text("utf-8"))
        except ValueError: raw = {}
    if not raw: add("warn", "It has no axdio-plugin.json, so the Store only knows what pyproject.toml says. Add one for the Store's category, icon and screenshots.")
    text = lambda k: str(raw.get(k)).strip() if isinstance(raw.get(k), (str, int, float)) and not isinstance(raw.get(k), bool) and str(raw.get(k)).strip() else ""
    pid, version = info["id"], (m.get("version") or (info["version"] if package and info["version"] != "0" else ""))
    add("ok", f"It's an Axdio plugin with the id \"{pid}\"{' (a Python package)' if package else ''}.")

    # Who made it, what it is
    if not version: add("error", "It has no \"version\". Add one like \"1.0.0\": updates are found by it.")
    elif not re.fullmatch(r"\d+\.\d+\.\d+", version): add("warn", f"Its version \"{version}\" isn't like 1.2.3. Axdio compares the numbers in it, so 1.10 is newer than 1.9, but three numbers are clearest.")
    for k, why in (("name", "The Store would show its id instead."), ("description", "Say what it does in a sentence or two."),
                   ("author", "Say who made it."), ("license", "Say which license it has (like MIT), so people know what they may do with it.")):
        if not info.get(k) or (k == "name" and not m.get("name") and not package): add("warn", f"It has no \"{k}\". {why}")
    if len(text("description")) > 600: add("warn", "Its description is longer than 600 characters; the Store cuts it there. Put the rest in the README.")
    hp = info.get("homepage") or ""
    if not hp: add("warn", "It has no \"homepage\". Link to its repository or website, so admins can read more and report problems.")
    elif not hp.startswith("https://"): add("warn", "Its \"homepage\" isn't an https:// link; the Store doesn't show it.")

    # Which Axdio it needs
    need, top = re.sub(r"^[>=~^ ]+", "", text("axdio")), text("axdio_max")
    if not need: add("warn", "It doesn't say the oldest Axdio it works with (\"axdio\": \"" + AXDIO_VERSION + "\"). Servers that are too old would install it and then fail.")
    elif not re.fullmatch(r"\d+(\.\d+){0,2}", need): add("error", f"\"axdio\" should be a version like \"{AXDIO_VERSION}\", not \"{need}\".")
    elif _vtuple(need) > _vtuple(AXDIO_VERSION): add("warn", f"It needs Axdio {need}, newer than this server ({AXDIO_VERSION}), so it can't be tried here.")
    else: add("ok", f"It works with Axdio {need} and newer.")
    if top and need and _vtuple(top) < _vtuple(need): add("error", f"\"axdio_max\" ({top}) is older than \"axdio\" ({need}).")

    # What the Store shows
    cat = text("category").lower()
    if not cat: add("warn", "It has no \"category\", so the Store lists it under Other. Use one of: " + ", ".join(STORE_CATEGORIES) + ".")
    elif cat not in STORE_CATEGORIES: add("error", f"\"{cat}\" isn't a Store category. Use one of: " + ", ".join(STORE_CATEGORIES) + ".")
    tags = raw.get("tags")
    if tags is not None and (not isinstance(tags, list) or not all(isinstance(t, str) for t in tags)): add("error", "\"tags\" should be a list of words, like [\"lyrics\", \"translation\"].")
    elif isinstance(tags, list) and len(tags) > 12: add("warn", "The Store uses only the first 12 \"tags\".")
    if not raw.get("icon"): add("warn", "It has no \"icon\". Add a square PNG (256×256 is plenty), like \"icon\": \"store/icon.png\".")
    else:
        bad, size = _store_picture(root, raw["icon"], "The icon")
        if bad: add("error", bad)
        elif size and size[0] != size[1]: add("warn", f"The icon is {size[0]}×{size[1]}; the Store shows it square, so it gets cut.")
        elif size and size[0] < 64: add("warn", f"The icon is only {size[0]}×{size[1]}; it looks blurry. Use 128×128 or more.")
        else: add("ok", "Its icon is fine.")
    shots = raw.get("screenshots")
    if shots is None or shots == []: add("warn", "It has no \"screenshots\". A picture or two of what it adds helps admins choose it.")
    elif not isinstance(shots, list): add("error", "\"screenshots\" should be a list of paths, like [\"store/1.png\"].")
    else:
        if len(shots) > 8: add("warn", "The Store shows only the first 8 screenshots.")
        bad = [b for b in (_store_picture(root, s, "The screenshot")[0] for s in shots[:8]) if b]
        for b in bad: add("error", b)
        if not bad: add("ok", "Its screenshot is fine." if len(shots[:8]) == 1 else f"Its {len(shots[:8])} screenshots are fine.")
    readme = text("readme")
    if readme:
        try: ok = (root / _asset_path(readme)).is_file()
        except ValueError: ok = False
        if not ok: add("error", f"\"readme\" names \"{readme[:60]}\", but it isn't in the plugin.")
    elif not any((root / n).is_file() for n in ("README.md", "readme.md", "README.MD")):
        add("warn", "It has no README.md. The Store shows it on the plugin's page: what it does, its settings, how to use it.")

    # What's in it
    broken = []
    for f in sorted(root.rglob("*.py")):
        if any(p in PUBLISH_JUNK for p in f.relative_to(root).parts): continue
        try: compile(f.read_bytes(), str(f.relative_to(root)), "exec", dont_inherit=True)
        except SyntaxError as ex: broken.append(f"{f.relative_to(root).as_posix()}, line {ex.lineno}: {ex.msg}")
        except ValueError as ex: broken.append(f"{f.relative_to(root).as_posix()}: {ex}")
    for b in broken[:5]: add("error", f"Python code that doesn't compile: {b}.")
    if not broken and (info["adds"]["server"]): add("ok", "Its Python code compiles.")
    junk, secret = set(), []
    for f in root.rglob("*"):
        rel = f.relative_to(root)
        hit = next((p for p in rel.parts if p in PUBLISH_JUNK), None)
        if hit: junk.add(hit)
        elif f.is_file() and PUBLISH_SECRET.match(f.name): secret.append(rel.as_posix())
    if junk: add("warn", "It holds " + ", ".join(sorted(junk)) + ", which a plugin doesn't need. Leave it out of what you publish (a .gitignore or .gitattributes \"export-ignore\" does it for repositories).")
    for s_ in secret[:5]:
        add("error", f"\"{s_}\" looks like a key or password file{' and would be served to anyone' if s_.startswith('static/') else ''}. Take it out before publishing.")
    if got and got.get("size", 0) > 20 << 20: add("warn", f"The download is {got['size'] >> 20} MB. Smaller plugins install and update faster.")

    # Where it's published
    t = (src or {}).get("type")
    if t in REPO_SITES:
        if src.get("branch") or not re.fullmatch(r"v?\d+(\.\d+)*", str(ref or "")):
            add("warn", "The repository has no version tags (like v1.0.0), so Axdio installs its newest commit and calls every commit an update. Tag each release.")
        elif version and _vtuple(ref) != _vtuple(version):
            add("error", f"Its newest tag is {ref}, but axdio-plugin.json in it says version {version}. Keep them the same.")
        else: add("ok", f"Its newest tag, {ref}, matches its version.")
        if t == "github":
            try:
                repo = _repo_json(src, "", token) or {}
                if GITHUB_TOPIC not in (repo.get("topics") or []):
                    add("warn", f"The repository doesn't have the topic {GITHUB_TOPIC}, so Stores don't find it on their own.")
                elif repo.get("private") or repo.get("archived") or repo.get("fork"):
                    add("warn", "Stores don't list private, archived or forked repositories.")
                else: add("ok", f"It has the topic {GITHUB_TOPIC}, so Stores find it on GitHub.")
            except PluginSourceError: pass
    elif t == "url" and not src["url"].startswith("https://"):
        add("error", "Catalogs only take https:// links.")

    # Pictures in a catalog are links, relative to the catalog; from a repository, link to them in the checked version.
    pics = {"github": "https://raw.githubusercontent.com/{r}/{ref}/", "gitlab": "https://gitlab.com/{r}/-/raw/{ref}/",
           "codeberg": "https://codeberg.org/{r}/raw/{ref}/"}.get(t) if ref and t in REPO_SITES else None
    pic = lambda x: pics.format(r=src["repo"], ref=urllib.parse.quote(str(ref), safe="")) + urllib.parse.quote(str(x).lstrip("/")) if pics else str(x)
    entry = {"id": pid, "name": info["name"], "description": info["description"][:600], "author": info["author"], "license": info["license"],
             "homepage": hp if hp.startswith("https://") else "", "source": (source_page(src) if t in REPO_SITES or t == "url" else ""),
             "category": cat if cat in STORE_CATEGORIES else "other",
             "tags": [str(x)[:30].lower() for x in tags[:12]] if isinstance(tags, list) else [],
             "icon": pic(text("icon")) if text("icon") else "", "screenshots": [pic(x) for x in shots[:8]] if isinstance(shots, list) else [],
             "version": version, "axdio": need, "axdio_max": top, "api": m.get("api", PLUGIN_API_VERSION),
             "adds": dict(info["adds"], requires=list(info.get("requires") or []))}
    if got: entry.update(size=got["size"], sha256=got["sha256"])
    if version: entry["versions"] = [{"version": version, "date": time.strftime("%Y-%m-%d"), "notes": "- What changed, in a few lines.",
                                      **({"size": got["size"], "sha256": got["sha256"]} if got else {})}]
    entry = {k: v for k, v in entry.items() if v not in ("", [], None)}
    errors = sum(f["level"] == "error" for f in found)
    return {"findings": sorted(found, key=lambda f: ("error", "warn", "ok").index(f["level"])), "ready": not errors,
            "info": {k: info[k] for k in ("id", "name", "version", "kind", "adds")}, "entry": entry,
            "source": source_label(src) if src else None, "checksum_for": t if got else None}

def check_for_store(src, token=None, upload=None):
    """Download (or read) a plugin and check it as publish_check does; nothing is kept."""
    if src["type"] == "pypi": raise ValueError("Plugins on PyPI can't be checked here. Check the folder or a .zip of it instead.")
    got = {}
    stage, root, ref = fetch_plugin(src, token, upload=upload, got=got)
    try: return publish_check(root, src, ref, got or None, token)
    finally: shutil.rmtree(stage, ignore_errors=True)

def install_asks_password():
    """Whether installing a plugin asks for the admin's password (Security → "Ask for my password before installing
    plugins", off by default: the install screen's notice is confirmed either way). Admins who only sign in with
    Discord have no password to type."""
    if not cfg().get("plugins_ask_password"): return False
    if not has_request_context() or session.get("admin_kind") != "user": return True
    with users_lock: rec = users_data.get(session.get("admin_user"))
    return not (rec and rec.get("password_login") is False)

def _admin_password_ok(pw):
    """The signed-in admin's password: installing code on the server asks for it again."""
    who, kind = session.get("admin_user"), session.get("admin_kind")
    if kind == "user":
        with users_lock: rec = users_data.get(who)
        if rec and rec.get("password_login") is False: return True     # an admin who only signs in with Discord
        return bool(rec) and verify_pw(pw or "", rec.get("password", ""))
    return verify_pw(pw or "", cfg().get("admin_password"))


# --- Catalogs: lists of plugins that anyone can publish ---
# Axdio's official catalog lives in its repository (catalog/plugins.json, served from GitHub); admins can add others.
# Each one can be turned off. Catalogs are plain JSON: the first format had only who made a plugin and where it comes
# from; format 2 (PLUGINS.md, "Publishing to the Store") adds what the Plugin Store shows: a category, tags, an icon,
# screenshots, a README, versions with checksums, and the Axdio versions it works with. Links in a catalog may be
# relative to the catalog.
OFFICIAL_CATALOG = os.environ.get("AXDIO_PLUGIN_CATALOG", "https://raw.githubusercontent.com/xo907/axdio/main/catalog/plugins.json").strip()
STORE_CATEGORIES = {"themes": "Themes", "player": "Player", "library": "Library tools", "social": "Listening together",
                    "admin": "Admin tools", "integrations": "Integrations", "developer": "For plugin makers", "other": "Other"}
STORE_STALE = 6 * 3600              # the Store looks at the catalogs again when they're older than this
STORE_IMAGES = PLUGINS_DIR / "store-images"
STORE_IMAGES_MAX = 80 << 20
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_store_readmes = {}                 # url -> (time, text)


def _cat_link(base, value):
    """A link in a catalog, made whole (relative ones are relative to the catalog). Only https, or the catalog's own
    scheme and host (a catalog on localhost while making one). '' for anything else."""
    v = str(value or "").strip()
    if not v or len(v) > 500 or any(c in v for c in "\r\n\t\\"): return ""
    u = urllib.parse.urljoin(base, v)
    p, b = urllib.parse.urlsplit(u), urllib.parse.urlsplit(base)
    try: host = p.hostname
    except ValueError: return ""
    if not host: return ""
    if p.scheme == "https" or (p.scheme == b.scheme and host == b.hostname): return u
    return ""

def _cat_source(base, value):
    """A plugin's source in a catalog: anything Add a plugin takes, or a .zip / .tar.gz relative to the catalog."""
    s = str(value or "").strip()[:500]
    if re.search(r"(?i)\.(zip|tar\.gz|tgz)$", urllib.parse.urlsplit(s).path) and not re.match(r"(?i)[a-z][a-z0-9+.-]*:", s):
        s = _cat_link(base, s)
    parse_source(s)                 # ValueError when it isn't a source
    return s

def _cat_str(v, n):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:n]

def _cat_version(v, base):
    if not isinstance(v, dict) or not _cat_str(v.get("version"), 40): return None
    out = {"version": _cat_str(v.get("version"), 40), "date": _cat_str(v.get("date"), 10) if _DATE_RE.fullmatch(_cat_str(v.get("date"), 10)) else "",
           "notes": str(v.get("notes") or "").strip()[:2000], "axdio": _cat_str(v.get("axdio"), 20), "sha256": "", "size": 0, "source": ""}
    out["test"] = _test_version(out["version"])
    if re.fullmatch(r"[0-9a-fA-F]{64}", str(v.get("sha256") or "")): out["sha256"] = str(v["sha256"]).lower()
    if isinstance(v.get("size"), int) and v["size"] > 0: out["size"] = v["size"]
    if v.get("source"):
        try: out["source"] = _cat_source(base, v["source"])
        except ValueError: pass
    return out

def catalog_entry(p, base):
    """One plugin of a catalog, in either format, checked and trimmed; None when it can't be installed."""
    if not isinstance(p, dict) or not p.get("source") or not p.get("name"): return None
    try: source = _cat_source(base, p["source"])
    except ValueError: return None
    pid = _cat_str(p.get("id"), 40)
    out = {"id": pid if PLUGIN_ID_RE.fullmatch(pid) else "", "name": _cat_str(p.get("name"), 60), "description": _cat_str(p.get("description"), 600),
           "author": _cat_str(p.get("author"), 120), "license": _cat_str(p.get("license"), 80),
           "homepage": _cat_link(base, p.get("homepage")), "source": source}
    cat = _cat_str(p.get("category"), 30).lower()
    out["category"] = cat if cat in STORE_CATEGORIES else "other"
    out["tags"] = [t for t in (_cat_str(t, 30).lower() for t in (p.get("tags") if isinstance(p.get("tags"), list) else [])[:12]) if t]
    out["icon"] = _cat_link(base, p.get("icon"))
    out["screenshots"] = [u for u in (_cat_link(base, s) for s in (p.get("screenshots") if isinstance(p.get("screenshots"), list) else [])[:8]) if u]
    out["readme"] = _cat_link(base, p.get("readme"))
    out["featured"] = p.get("featured") is True
    for k in ("added", "updated"): out[k] = _cat_str(p.get(k), 10) if _DATE_RE.fullmatch(_cat_str(p.get(k), 10)) else ""
    out["version"] = _cat_str(p.get("version"), 40)
    out["axdio"], out["axdio_max"] = _cat_str(p.get("axdio"), 20), _cat_str(p.get("axdio_max"), 20)
    out["api"] = p["api"] if isinstance(p.get("api"), int) else None
    out["size"] = p["size"] if isinstance(p.get("size"), int) and p["size"] > 0 else 0
    out["sha256"] = str(p["sha256"]).lower() if re.fullmatch(r"[0-9a-fA-F]{64}", str(p.get("sha256") or "")) else ""
    a = p.get("adds")
    out["adds"] = ({k: bool(a.get(k)) for k in ("server", "app", "admin", "share", "settings", "jobs")} |
                   {"requires": [_cat_str(r, 80) for r in (a.get("requires") if isinstance(a.get("requires"), list) else [])[:40]]}) if isinstance(a, dict) else None
    out["versions"] = [v for v in (_cat_version(v, base) for v in (p.get("versions") if isinstance(p.get("versions"), list) else [])[:50]) if v]
    out["versions"].sort(key=lambda v: _vtuple(v["version"]), reverse=True)
    if not out["version"] and out["versions"]:      # its newest release; a test version only when there's nothing else
        out["version"] = next((v["version"] for v in out["versions"] if not _test_version(v["version"])), out["versions"][0]["version"])
    if not out["updated"] and out["versions"]: out["updated"] = next(v["date"] for v in out["versions"] if v["version"] == out["version"]) or out["versions"][0]["date"]
    return out

def fetch_catalog(url):
    """A catalog: JSON like {"name": "…", "plugins": [{"id", "name", "description", "author", "license", "homepage", "source"}]}."""
    src = parse_source(url)
    if src["type"] != "url": raise ValueError("A catalog is a link to a .json file.")
    _, body = _http(src["url"], accept="application/json", max_bytes=2 << 20)
    try: data = json.loads(body)
    except ValueError: raise ValueError("That link isn't a catalog: it isn't JSON.")
    items = data.get("plugins") if isinstance(data, dict) else data
    if not isinstance(items, list): raise ValueError("That link isn't a catalog: it has no \"plugins\" list.")
    out = [e for e in (catalog_entry(p, src["url"]) for p in items[:500]) if e]
    name = str(data.get("name") or urllib.parse.urlsplit(src["url"]).hostname or "Catalog")[:80] if isinstance(data, dict) else "Catalog"
    return {"url": src["url"], "name": name, "plugins": out, "checked": time.time(), "error": None}

def _official_on():
    return bool(OFFICIAL_CATALOG) and cfg().get("plugins_official_catalog", True) is not False

def refresh_official():
    """Look at the official catalog again (keeping what it had when it can't be reached)."""
    if not _official_on(): return
    try: fresh = fetch_catalog(OFFICIAL_CATALOG)
    except Exception as ex: fresh = dict(plugins_state().get("official") or {"url": OFFICIAL_CATALOG, "plugins": []}, error=str(ex)[:200], checked=time.time())
    fresh["name"] = "Axdio"
    with _plugins_lock:
        st = plugins_state()
        st["official"] = fresh
        plugins_save(st)

def refresh_catalogs():
    refresh_official()
    with _plugins_lock: cats = list(plugins_state()["catalogs"])
    fresh = []
    for c in cats:
        if c.get("enabled") is False: continue
        try: fresh.append(fetch_catalog(c["url"]))
        except Exception as ex: fresh.append(dict(c, error=str(ex)[:200], checked=time.time()))
    with _plugins_lock:
        st = plugins_state()
        new = {c["url"]: c for c in fresh}
        st["catalogs"] = [dict(new[c["url"]], enabled=True) if c["url"] in new else c for c in st["catalogs"]]
        plugins_save(st)


# --- Found on GitHub: plugins whose repositories carry the topic "axdio-plugin" ---
# They aren't in any catalog. The Store finds them with one search on GitHub's API, reads each one's axdio-plugin.json
# from raw.githubusercontent.com (which GitHub doesn't count against its limits) and its releases (which it does:
# without an access token GitHub answers 60 requests an hour, shared with installing and updating plugins from GitHub).
# So only repositories that changed since the last look are read again, the look stops while requests are left over,
# what was found is kept for hours, and when GitHub says to wait, the Store waits. An admin can turn it off, or add a
# token (any fine-grained one, without permissions, is enough for public repositories).
import concurrent.futures
GITHUB_TOPIC = "axdio-plugin"
GITHUB_API = "https://api.github.com"
GITHUB_STALE = 12 * 3600            # the Store looks on GitHub again when what it found is older than this
GITHUB_MIN_GAP = 60                 # "Look again" asks GitHub at most this often
GITHUB_MAX_REPOS = 100
GITHUB_SPARE = 10                   # requests the look leaves over for installs and updates
GITHUB_RELEASES_NO_TOKEN = 30       # repositories whose releases are read in one look without a token

def _github_on():
    return cfg().get("plugins_github_discovery", True) is not False

def _github_token():
    return str(cfg().get("plugins_github_token") or "").strip() or None

def _github_wait(ex):
    """The time GitHub asked to wait until before it's asked again (rate limits), or None when it didn't."""
    code, h = getattr(ex, "code", None), getattr(ex, "headers", None) or {}
    if code not in (403, 429): return None
    now = time.time()
    try:
        if h.get("Retry-After"): return now + min(max(int(h["Retry-After"]), 1), 86400)
        if h.get("X-RateLimit-Remaining") == "0" and h.get("X-RateLimit-Reset"): return min(max(float(h["X-RateLimit-Reset"]), now + 1), now + 86400)
    except (TypeError, ValueError): pass
    return now + 3600 if code == 429 or h.get("X-RateLimit-Remaining") == "0" else None

def _github_api(path, token):
    """(JSON, how many requests GitHub has left for this hour, or None)."""
    h, body = _http(GITHUB_API + path, token, accept="application/vnd.github+json", headers={"X-GitHub-Api-Version": "2022-11-28"},
                    max_bytes=4 << 20, timeout=20)
    try: left = int((h or {}).get("X-RateLimit-Remaining"))
    except (TypeError, ValueError): left = None
    return json.loads(body or b"null"), left

def _github_manifest(full, branch):
    """A repository's axdio-plugin.json, or {} when it has none (a plugin that's a Python package may not)."""
    url = f"https://raw.githubusercontent.com/{full}/{urllib.parse.quote(branch)}/axdio-plugin.json"
    try: _, body = _http(url, accept="application/json", max_bytes=256 << 10, timeout=15)
    except PluginSourceError as ex:
        if ex.code == 404: return {}
        raise
    try: m = json.loads(body)
    except ValueError: return {}
    return m if isinstance(m, dict) else {}

def _github_versions(releases):
    """Releases with a version number for a tag, as catalog versions (no drafts or pre-releases)."""
    out = []
    for r in releases if isinstance(releases, list) else []:
        if not isinstance(r, dict) or r.get("draft") or r.get("prerelease"): continue
        tag = str(r.get("tag_name") or "")
        if re.fullmatch(r"v?\d+(\.\d+)*", tag):
            out.append({"version": tag.lstrip("v"), "date": str(r.get("published_at") or "")[:10], "notes": str(r.get("body") or "")})
    return out

def github_entry(repo, manifest, versions):
    """A repository GitHub found, as a Store entry like a catalog's: what its axdio-plugin.json says, filled in from the
    repository (name, description, owner, license, topics). None for what can't be installed."""
    full = str((repo or {}).get("full_name") or "")
    if not re.fullmatch(r"[\w-]+/[\w.-]+", full) or any(repo.get(k) for k in ("private", "archived", "disabled", "fork")): return None
    branch = str(repo.get("default_branch") or "main")
    m = manifest if isinstance(manifest, dict) else {}
    def text(k):
        v = m.get(k)
        return str(v) if isinstance(v, (str, int, float)) and not isinstance(v, bool) and str(v).strip() else None
    topics = [t for t in (repo.get("topics") or []) if isinstance(t, str)]
    cat = (text("category") or "").lower()
    if cat not in STORE_CATEGORIES:
        cat = next((c for c in STORE_CATEGORIES if c in topics or f"axdio-{c}" in topics), "other")
    lic = (repo.get("license") or {}).get("spdx_id") if isinstance(repo.get("license"), dict) else None
    try: api = int(m["api"]) if m.get("api") is not None else None
    except (TypeError, ValueError): api = None
    p = {"id": text("id") or "", "name": text("name") or repo.get("name"), "description": text("description") or repo.get("description") or "",
         "author": text("author") or (repo.get("owner") or {}).get("login") or "", "license": text("license") or (lic if lic and lic != "NOASSERTION" else ""),
         "homepage": text("homepage") or repo.get("homepage") or f"https://github.com/{full}", "source": f"https://github.com/{full}",
         "category": cat, "tags": m["tags"] if isinstance(m.get("tags"), list) else [t for t in topics if t != GITHUB_TOPIC and not t.startswith("axdio")],
         "icon": text("icon"), "screenshots": m.get("screenshots"), "readme": text("readme"),
         "version": versions[0]["version"] if versions else text("version") or "",
         "added": str(repo.get("created_at") or "")[:10], "updated": str(repo.get("pushed_at") or "")[:10],
         "axdio": text("axdio"), "axdio_max": text("axdio_max"), "api": api, "versions": versions,
         "adds": {"server": bool(m.get("server") or m.get("module")), "app": bool(m.get("app")), "admin": bool(m.get("admin") or m.get("admin_pages")),
                  "share": bool(m.get("share")), "settings": bool(m.get("settings")), "requires": m.get("requires")} if m else None}
    e = catalog_entry(p, f"https://raw.githubusercontent.com/{full}/{urllib.parse.quote(branch)}/")
    if not e: return None
    if versions: e["version"] = max((v["version"] for v in e["versions"]), key=_vtuple, default=e["version"])
    e["repo"], e["stars"] = full, repo["stargazers_count"] if isinstance(repo.get("stargazers_count"), int) else 0
    return e

def refresh_github(force=False):
    """Look on GitHub for plugins (when what was found is old, or `force`; never while GitHub asked to wait). Keeps
    what it found before when GitHub can't be reached."""
    if not _github_on(): return
    with _plugins_lock: old = dict(plugins_state().get("github") or {})
    now = time.time()
    if (old.get("wait_until") or 0) > now: return
    if now - (old.get("checked") or 0) < (GITHUB_MIN_GAP if force else GITHUB_STALE): return
    token = _github_token()
    out = {"plugins": old.get("plugins") or [], "repos": old.get("repos") or {}, "checked": now, "error": None, "wait_until": None}
    try:
        q = urllib.parse.quote(f"topic:{GITHUB_TOPIC} fork:false archived:false")
        found, _ = _github_api(f"/search/repositories?q={q}&sort=updated&order=desc&per_page={GITHUB_MAX_REPOS}", token)
        items = found.get("items") if isinstance(found, dict) else None
        if not isinstance(items, list): raise PluginSourceError("GitHub's answer didn't look like a list of repositories.")
    except (PluginSourceError, ValueError) as ex:
        wait = _github_wait(ex)
        out["wait_until"] = wait
        out["error"] = ("GitHub limits how often it can be asked without an access token, and asked to wait for now." if wait else str(ex))[:200]
        with _plugins_lock:
            st = plugins_state(); st["github"] = out; plugins_save(st)
        return
    before = {e.get("repo"): e for e in out["plugins"]}
    lock, budget = threading.Lock(), {"releases": 10 ** 6 if token else GITHUB_RELEASES_NO_TOKEN, "left": None, "stop": False}

    def look(repo):
        """(entry, the stamp it was read at); the stamp stays the old one when the releases couldn't be read."""
        full = str(repo.get("full_name") or "")
        stamp = f"{repo.get('pushed_at')}|{repo.get('updated_at')}"
        if out["repos"].get(full) == stamp and full in before: return before[full], stamp
        try: manifest = _github_manifest(full, str(repo.get("default_branch") or "main"))
        except PluginSourceError: return before.get(full), out["repos"].get(full)
        with lock:
            ask = not budget["stop"] and budget["releases"] > 0 and (budget["left"] is None or budget["left"] > GITHUB_SPARE)
            if ask: budget["releases"] -= 1
        versions, got = [], False
        if ask:
            try:
                rel, left = _github_api(f"/repos/{full}/releases?per_page=20", token)
                versions, got = _github_versions(rel), True
                if left is not None:
                    with lock: budget["left"] = left if budget["left"] is None else min(budget["left"], left)
            except (PluginSourceError, ValueError) as ex:
                if _github_wait(ex):
                    with lock: budget["stop"] = True
        if not got and full in before: versions = before[full].get("versions") or []
        return github_entry(repo, manifest, versions), stamp if got else ""

    repos = [r for r in items[:GITHUB_MAX_REPOS] if isinstance(r, dict) and r.get("full_name")
             and not any(r.get(k) for k in ("private", "archived", "disabled", "fork"))]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(look, repos))
    out["plugins"] = [e for e, _ in results if e]
    out["repos"] = {e["repo"]: stamp for e, stamp in results if e and stamp}
    with _plugins_lock:
        st = plugins_state(); st["github"] = out; plugins_save(st)

# --- The Plugin Store: every catalog's plugins in one place, to browse and install from the admin panel ---
def store_sources(st=None):
    """The catalogs the Store shows, in order: the official one first."""
    st = st or plugins_state()
    out = []
    if OFFICIAL_CATALOG:
        off = st.get("official") or {}
        out.append({"key": "official", "name": "Axdio", "url": OFFICIAL_CATALOG, "official": True, "enabled": _official_on(),
                    "plugins": off.get("plugins") or [], "checked": off.get("checked"), "error": off.get("error"), "discovered": False})
    for c in st["catalogs"]:
        out.append({"key": hashlib.sha1(c["url"].encode()).hexdigest()[:10], "name": c.get("name") or c["url"], "url": c["url"], "official": False,
                    "enabled": c.get("enabled") is not False, "plugins": c.get("plugins") or [], "checked": c.get("checked"), "error": c.get("error"),
                    "discovered": False})
    gh = st.get("github") or {}         # last, so a catalog's entry for the same plugin wins
    out.append({"key": "github", "name": "GitHub", "url": f"https://github.com/topics/{GITHUB_TOPIC}", "official": False, "discovered": True,
                "enabled": _github_on(), "plugins": gh.get("plugins") or [], "checked": gh.get("checked"), "error": gh.get("error"),
                "wait_until": gh.get("wait_until") if (gh.get("wait_until") or 0) > time.time() else None, "token": bool(_github_token())})
    return out

def store_compat(p):
    """Whether a plugin works with this server: {"level": "ok" | "warn" | "block", "why"}."""
    have = _vtuple(AXDIO_VERSION)
    if p.get("axdio") and _vtuple(p["axdio"]) > have:
        return {"level": "block", "why": f"It needs Axdio {p['axdio']} or newer, and this server runs {AXDIO_VERSION}. Update Axdio first."}
    if p.get("api") is not None and p["api"] not in PLUGIN_API_SUPPORTED:
        return {"level": "block", "why": "It's made for a newer plugin interface than this server has. Update Axdio first."}
    if p.get("axdio_max") and have > _vtuple(p["axdio_max"]):
        return {"level": "warn", "why": f"Its maker says it works up to Axdio {p['axdio_max']}. It may not work with {AXDIO_VERSION}."}
    return {"level": "ok", "why": ""}

def _store_key(p):
    return p.get("id") or re.sub(r"[^a-z0-9]+", "-", p["name"].lower()).strip("-")[:40] or "plugin"

def store_entries(st=None):
    """Every plugin the enabled catalogs list, once (the official catalog wins), with how it stands on this server."""
    st = st or plugins_state()
    installed, seen, out = installed_plugins(), {}, []
    for s in store_sources(st):
        if not s["enabled"]: continue
        for p in s["plugins"]:
            key = _store_key(p)
            if key in seen:
                if s["name"] not in seen[key]["also_in"] and s["name"] != seen[key]["catalog"]: seen[key]["also_in"].append(s["name"])
                continue
            e = dict(p, key=key, catalog=s["name"], catalog_key=s["key"], official=s["official"], discovered=s["discovered"], also_in=[], compat=store_compat(p))
            rec = installed.get(p.get("id")) if p.get("id") else None
            if rec:
                same = False                # its main download, or one of its versions' own downloads
                for u in [p["source"], *(v.get("source") for v in p.get("versions") or [])]:
                    try: same = same or bool(u) and parse_source(u) == rec.get("source")
                    except ValueError: pass
                e["installed"] = {"version": rec.get("version") or "", "enabled": rec.get("enabled", True), "loaded": p["id"] in _plugin_loaded,
                                  "error": _plugin_errors.get(p["id"]), "same_source": same, "source": source_label(rec.get("source")),
                                  "update": bool(p.get("version") and rec.get("version") and _vtuple(p["version"]) > _vtuple(rec["version"]))}
            else: e["installed"] = None
            seen[key] = e
            out.append(e)
    return out

def store_view(refresh=False):
    st = plugins_state()
    off = st.get("official") or {}
    if _official_on() and (refresh or not off or time.time() - (off.get("checked") or 0) > STORE_STALE):
        refresh_official()
        st = plugins_state()
    if refresh and st["catalogs"]:
        refresh_catalogs()
        st = plugins_state()
    if _github_on():
        refresh_github(force=refresh)
        st = plugins_state()
    entries = store_entries(st)
    counts = collections.Counter(e["category"] for e in entries)
    return {"plugins": entries, "version": AXDIO_VERSION, "api": PLUGIN_API_VERSION, "safe_mode": SAFE_MODE, "busy": plugins_busy(),
            "categories": [{"id": k, "label": v, "count": counts.get(k, 0)} for k, v in STORE_CATEGORIES.items()],
            "sources": [{k: v for k, v in s.items() if k != "plugins"} | {"count": len(s["plugins"])} for s in store_sources(st)],
            "job": {k: (list(v) if k == "log" else v) for k, v in _plugin_job.items() if k != "versions"}}

def repo_tag(src, version, token=None):
    """The tag of a repository that holds `version` ("1.2.0" is the tag v1.2.0 or 1.2.0)."""
    path = {"github": "/tags?per_page=100", "gitlab": "/repository/tags?per_page=100", "codeberg": "/tags?limit=50"}[src["type"]]
    try: tags = _repo_json(src, path, token)
    except PluginSourceError as ex: raise _token_hint(ex, src, token, files=False) from None
    names = [str((t or {}).get("name") or "") for t in tags or []]
    for n in (f"v{version}", version):
        if n in names: return n
    raise ValueError(f"The repository has no tag for version {version}.")

def store_download(e, version=""):
    """Where a Store plugin's version comes from: (source, sha256 or None, {"ref": tag} or None, what the Store says).
    A version's own download (and checksum) when its catalog gives one; else the plugin's source, at that version's
    tag for a repository. ValueError when the version isn't listed, can't be downloaded, or needs a newer Axdio."""
    vs = e.get("versions") or []
    newest = e.get("version") or (vs[0]["version"] if vs else "")
    if not version:                 # the newest version that works here, when the newest one needs a newer Axdio
        upto = [x for x in vs if _vtuple(x["version"]) <= _vtuple(newest) and (x["version"] == newest or not _test_version(x["version"]))]
        fits = [x for x in upto if not (x.get("axdio") and _vtuple(x["axdio"]) > _vtuple(AXDIO_VERSION))]
        version = fits[0]["version"] if fits and upto[0]["version"] == newest and fits[0] is not upto[0] else newest
    v = next((x for x in vs if x["version"] == version), None)
    if version != newest and not v: raise ValueError(f"Version {version} of {e['name']} isn't in the Store.")
    compat = store_compat({"axdio": (v or {}).get("axdio") or e.get("axdio"), "axdio_max": e.get("axdio_max"), "api": e.get("api")})
    if compat["level"] == "block": raise ValueError(compat["why"])
    main = parse_source(e["source"])
    if v and v.get("source"): src, sha, want = parse_source(v["source"]), v.get("sha256") or None, None
    elif version == newest: src, sha, want = main, (v or {}).get("sha256") or e.get("sha256") or None, None
    elif main["type"] in REPO_SITES and not main.get("branch"): src, sha, want = main, (v or {}).get("sha256") or None, {"ref": repo_tag(main, version)}
    elif main["type"] == "pypi": src, sha, want = main, None, None
    else: raise ValueError(f"Its catalog doesn't say where to download version {version}.")
    if src["type"] in ("folder", "pypi"): sha = None
    if want is None and src["type"] in REPO_SITES and version != newest and not src.get("branch"): want = {"ref": repo_tag(src, version)}
    return src, sha, want, {"version": version, "newest": version == newest, "compat": compat, "id": e.get("id") or None}

def _store_image_urls():
    return {u for e in store_entries() for u in [e.get("icon"), *e.get("screenshots", [])] if u}

def _store_image_kind(b):
    if b[:8] == b"\x89PNG\r\n\x1a\n": return "image/png"
    if b[:3] == b"\xff\xd8\xff": return "image/jpeg"
    if b[:6] in (b"GIF87a", b"GIF89a"): return "image/gif"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP": return "image/webp"
    return None                     # not SVG: an SVG can carry scripts

def _prune_store_images():
    try: files = sorted((f for f in STORE_IMAGES.iterdir() if f.is_file()), key=lambda f: f.stat().st_mtime, reverse=True)
    except OSError: return
    total = 0
    for f in files:
        try: total += f.stat().st_size
        except OSError: continue
        if total > STORE_IMAGES_MAX: f.unlink(missing_ok=True)

def store_image(url):
    """An icon or screenshot from a catalog, through this server, so the admin's browser never asks the catalog's
    servers for anything (and only pictures come back). Kept for a week. (mimetype, bytes) or None."""
    f = STORE_IMAGES / hashlib.sha256(url.encode()).hexdigest()[:40]
    try: cached = f.read_bytes() if f.is_file() else None
    except OSError: cached = None
    if cached and time.time() - f.stat().st_mtime < 7 * 86400 and _store_image_kind(cached): return _store_image_kind(cached), cached
    try: _, data = _http(url, accept="image/*", max_bytes=4 << 20, timeout=15)
    except Exception: data = None
    if not data or not _store_image_kind(data):
        return (_store_image_kind(cached), cached) if cached and _store_image_kind(cached) else None
    try:
        STORE_IMAGES.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
        _prune_store_images()
    except OSError: pass
    return _store_image_kind(data), data

def _readme_url(e):
    if e.get("readme"): return e["readme"]
    try: src = parse_source(e["source"])
    except ValueError: return ""
    ref = src.get("branch") or "HEAD"
    if src["type"] == "github": return f"https://raw.githubusercontent.com/{src['repo']}/{ref}/README.md"
    if src["type"] == "gitlab": return f"https://gitlab.com/{src['repo']}/-/raw/{ref}/README.md"
    return ""

def _readme_bases(url):
    """(where its relative links go, where its relative pictures are): files on GitHub open on GitHub's pages."""
    folder = url.rsplit("/", 1)[0] + "/"
    m = re.match(r"https://raw\.githubusercontent\.com/([^/]+)/([^/]+)/(.+/)?[^/]*$", url)
    if m: return f"https://github.com/{m[1]}/{m[2]}/blob/{m[3] or ''}", folder
    m = re.match(r"https://gitlab\.com/(.+?)/-/raw/(.+/)?[^/]*$", url)
    if m: return f"https://gitlab.com/{m[1]}/-/blob/{m[2] or ''}", folder
    return folder, folder

def store_readme(e):
    url = _readme_url(e)
    if not url: return {"text": "", "url": ""}
    hit = _store_readmes.get(url)
    if hit and time.time() - hit[0] < 3600: text = hit[1]
    else:
        try: _, body = _http(url, accept="text/plain, text/markdown", max_bytes=512 << 10, timeout=15)
        except PluginSourceError as ex:
            if ex.code == 404: return {"text": "", "url": ""}
            raise
        text = body.decode("utf-8", "replace")
        if len(_store_readmes) > 60: _store_readmes.clear()
        _store_readmes[url] = (time.time(), text)
    links, images = _readme_bases(url)
    return {"text": text, "url": url, "links": links, "images": images}


# --- Library sources ---
# A plugin can bring music from somewhere else into the library's search, artist and album pages (api.source). Songs
# of a source are played straight from it before they're in the library, under paths of their own, "@<source>/<id>",
# that /api/stream_path and /api/cover hand to the source. Plays of them aren't written into listening history, since
# the songs aren't in the library. Each source is on unless an admin turns it off (a setting under Library, there while
# its plugin is loaded), and its plugin says whether it can be used right now, and by whom (`ready`).
LIBRARY_SOURCES = {}                # source id -> {"pid", "id", "name", "search", "stream", "cover", "album", "artist", "get", "warm", "ready"}
SOURCE_ID_RE = re.compile(r"[a-z][a-z0-9]{1,15}")
SOURCE_PATH_RE = re.compile(r"^@([a-z][a-z0-9]{1,15})/(.+)$", re.S)
SOURCE_ITEM_RE = re.compile(r"[\w.:=-]{1,120}")
SOURCE_SEARCH_LIMITS = {"songs": 30, "albums": 20, "artists": 12}
# Artwork of a source's songs, albums and artists is fetched by the server (/api/sources/<id>/art): image hosts can
# turn the player's requests down, and listeners' browsers don't talk to them. Only addresses a source gave are fetched.
_source_art_urls = collections.OrderedDict()     # (source id, address) -> True, the addresses sources gave lately
_source_art = collections.OrderedDict()          # (source id, address) -> (bytes, type), fetched lately
_source_art_lock = threading.Lock()

def _art_sig(sid, url):
    """The signature on an artwork address the server gave: it's fetched for whoever has it, also after a restart
    (results players kept from before still show their artwork), and nothing else is."""
    return hmac.new(str(app.secret_key).encode(), f"art\n{sid}\n{url}".encode(), hashlib.sha256).hexdigest()[:24]

def source_setting(sid):
    return f"library_source_{sid}"

def source_of(rel):
    """(source, item id) for a path of a source's song ("@<source>/<id>"), or (None, None)."""
    m = SOURCE_PATH_RE.match(rel or "")
    if not m or FED_REMOTE_RE.match(rel): return None, None
    return LIBRARY_SOURCES.get(m.group(1)), m.group(2)

def is_source_path(rel):
    m = SOURCE_PATH_RE.match(rel or "")
    return bool(m) and not FED_REMOTE_RE.match(rel)

def source_usable(src):
    """(usable, why not) for a source, for whoever is asking: turned on, and its plugin says it's ready."""
    if not src: return False, "That isn't available."
    if not cfg().get(source_setting(src["id"])): return False, f"{src['name']} isn't turned on."
    if src.get("ready"):
        try: r = src["ready"]()
        except Exception as ex:
            _plugin_note(src["pid"], f"source ready: {ex}")
            return False, f"{src['name']} isn't available right now."
        ok, why = (r, "") if isinstance(r, bool) else (bool(r[0]), str(r[1] or "") if len(r) > 1 else "")
        if not ok: return False, why or f"{src['name']} isn't available right now."
    return True, ""

def usable_sources():
    return [s for s in list(LIBRARY_SOURCES.values()) if source_usable(s)[0]]

def _source_item(src, kind, it):
    """A song, album or artist of a source, checked, with the paths and keys the player uses for it."""
    if not isinstance(it, dict): return None
    iid = str(it.get("id") or "")
    if not SOURCE_ITEM_RE.fullmatch(iid): return None
    out = {k: v for k, v in it.items() if isinstance(v, (str, int, float, bool, list, type(None))) and k not in ("src", "path", "key")}
    out.update(kind=kind, id=iid, src=src["id"])
    if kind == "song":
        out["title"] = str(it.get("title") or "")
        arts = it.get("artists")
        out["artists"] = [str(a) for a in arts if a] if isinstance(arts, list) else ([str(it["artist"])] if it.get("artist") else [])
        out["path"] = f"@{src['id']}/{iid}"
        for k in ("album_id", "artist_id"):
            if out.get(k) and not SOURCE_ITEM_RE.fullmatch(str(out[k])): out[k] = ""
    elif kind == "album":
        out["title"] = str(it.get("title") or "")
        out["key"] = f"@{src['id']}-album:{iid}"
        if out.get("artist_id") and not SOURCE_ITEM_RE.fullmatch(str(out["artist_id"])): out["artist_id"] = ""
    else:
        out["name"] = str(it.get("name") or "")
        out["key"] = f"@{src['id']}-artist:{iid}"
    if out.get("rel") is not None and not isinstance(out["rel"], str): out["rel"] = None
    cover = out.get("cover")
    if isinstance(cover, str) and re.match(r"https://[^/\s]+/\S+$", cover):
        with _source_art_lock:
            _source_art_urls[(src["id"], cover)] = True
            _source_art_urls.move_to_end((src["id"], cover))
            while len(_source_art_urls) > 5000: _source_art_urls.popitem(last=False)
        out["cover"] = f"/api/sources/{src['id']}/art?" + urllib.parse.urlencode({"u": cover, "s": _art_sig(src["id"], cover)})
    elif cover is not None: out["cover"] = ""
    return out

def _source_list(src, kind, items, limit=200):
    items = items if isinstance(items, list) else []
    return [x for x in (_source_item(src, kind, it) for it in items[:limit]) if x]

_source_cache = collections.OrderedDict()   # (source id, what, args) -> (when, answer): what sources said lately
SOURCE_ART_DIR = COVERS_CACHE_DIR / "sources"   # sources' artwork, kept on disk

def _source_call(src, fn, *a, ttl=0):
    """(what a source's function gave, None), or (None, what went wrong, the way the player can show it). With `ttl`,
    an answer from the last `ttl` seconds is given again without asking the source (for every listener)."""
    key = (src["id"], getattr(fn, "__name__", "call"), id(fn), a)     # id: two unnamed functions aren't one
    if ttl:
        with _source_art_lock: hit = _source_cache.get(key)
        if hit and time.time() - hit[0] < ttl: return hit[1], None
    try:
        out = fn(*a)
        empty = isinstance(out, dict) and not any(out.get(k) for k in ("songs", "albums", "artists", "album", "artist", "top"))
        if ttl and not empty:                       # nothing found may be for now only: asked again next time
            with _source_art_lock:
                _source_cache[key] = (time.time(), out)
                _source_cache.move_to_end(key)
                while len(_source_cache) > 400: _source_cache.popitem(last=False)
        return out, None
    except Exception as ex:
        _plugin_note(src["pid"], f"source {getattr(fn, '__name__', 'call')}: {ex}")
        return None, f"{src['name']} didn't answer: {str(ex)[:160]}"

def _source_or_error(sid):
    src = LIBRARY_SOURCES.get(sid or "")
    ok, why = source_usable(src)
    return (src, None) if ok else (None, (jsonify({"error": why}), 403 if src else 404))

@app.route("/api/sources")
def api_sources():
    return jsonify({"sources": [{"id": s["id"], "name": s["name"], "get": bool(s.get("get")), "album": bool(s.get("album")),
                                 "artist": bool(s.get("artist")), "radio": bool(s.get("radio"))} for s in usable_sources()]})

@app.route("/api/sources/search")
def api_sources_search():
    """What each source turned on has for a search: {"sources": [{"id", "name", "songs", "albums", "artists", "top", "error"}]}."""
    q = (request.args.get("q") or "").strip()[:200]
    out = []
    if len(q) < 2: return jsonify({"sources": out})
    for src in usable_sources():
        d, err = _source_call(src, src["search"], q, ttl=900)
        d = d if isinstance(d, dict) else {}
        res = {"id": src["id"], "name": src["name"], "get": bool(src.get("get")), "error": err}
        for k, kind in (("songs", "song"), ("albums", "album"), ("artists", "artist")):
            res[k] = _source_list(src, kind, d.get(k), SOURCE_SEARCH_LIMITS[k])
        top = d.get("top")
        res["top"] = _source_item(src, top.get("kind"), top) if isinstance(top, dict) and top.get("kind") in ("song", "album", "artist") else None
        out.append(res)
    return jsonify({"sources": out})

@app.route("/api/sources/<sid>/<kind>/<item>")
def api_source_page(sid, kind, item):
    """An album ({"album", "songs"}) or an artist ({"artist", "songs", "albums", "singles"}) of a source."""
    if kind not in ("album", "artist") or not SOURCE_ITEM_RE.fullmatch(item): abort(404)
    src, err = _source_or_error(sid)
    if err: return err
    if not src.get(kind): abort(404)
    d, err = _source_call(src, src[kind], item, ttl=3600)
    if err: return jsonify({"error": err}), 502
    if not isinstance(d, dict) or not isinstance(d.get(kind), dict): return jsonify({"error": f"{src['name']} doesn't have it."}), 404
    out = {"source": {"id": src["id"], "name": src["name"], "get": bool(src.get("get"))},
           kind: _source_item(src, kind, dict(d[kind], id=d[kind].get("id") or item)), "songs": _source_list(src, "song", d.get("songs"))}
    if kind == "artist":
        for k in ("albums", "singles"): out[k] = _source_list(src, "album", d.get(k))
    return jsonify(out)

@app.route("/api/sources/<sid>/radio/<item>")
def api_source_radio(sid, item):
    """Songs like one of the source's songs ({"songs"}), for mixes and recommendations."""
    if not SOURCE_ITEM_RE.fullmatch(item): abort(404)
    src, err = _source_or_error(sid)
    if err: return err
    if not src.get("radio"): abort(404)
    d, err = _source_call(src, src["radio"], item, ttl=3600)
    if err: return jsonify({"error": err}), 502
    return jsonify({"songs": _source_list(src, "song", (d or {}).get("songs") if isinstance(d, dict) else d, 50)})

@app.route("/api/sources/<sid>/get", methods=["POST"])
def api_source_get(sid):
    """Ask a source's plugin to bring a song, album or artist into the library ({"kind", "id", …} as the source gave
    it). It answers with what to tell the listener ({"message"}) and whatever else it likes."""
    src, err = _source_or_error(sid)
    if err: return err
    if not src.get("get"): abort(404)
    d = request.get_json(silent=True) or {}
    if d.get("kind") not in ("song", "album", "artist") or not SOURCE_ITEM_RE.fullmatch(str(d.get("id") or "")):
        return jsonify({"error": "That can't be got."}), 400
    r = src["get"](d)
    if isinstance(r, (Response, tuple)): return r
    return jsonify(r if isinstance(r, dict) else {"ok": True})

@app.route("/api/sources/<sid>/art")
def api_source_art(sid):
    src, err = _source_or_error(sid)
    signed = lambda s: bool(request.args.get("u")) and hmac.compare_digest(request.args.get("s") or "", _art_sig(s["id"], request.args["u"]))
    if err:
        # Someone opening a shared External link sees its artwork (signed by the server for its page).
        # So does someone whose listening party has the source's songs.
        shared = LIBRARY_SOURCES.get(sid or "")
        if not (shared and signed(shared) and ((_share_visible() and source_shareable(shared)) or party_sees_art(shared))): return err
        src = shared
    key = (src["id"], request.args.get("u") or "")
    with _source_art_lock:
        known = key in _source_art_urls
    if not known and not signed(src): abort(404)
    px = _thumb_size(request.args.get("px")) if request.args.get("px") else None
    if px and re.search(r"=w\d+-h\d+", key[1]):                  # a smaller copy, for a row or a card
        key = (key[0], re.sub(r"=w\d+-h\d+", f"=w{px}-h{px}", key[1]))
    with _source_art_lock:
        have = _source_art.get(key)
    disk = SOURCE_ART_DIR / (hashlib.md5(key[1].encode()).hexdigest() + ".img")
    if not have and disk.is_file():
        try: data = disk.read_bytes()
        except OSError: data = None
        if data: have = (data, "image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/gif" if data[:3] == b"GIF" else "image/jpeg")
    if not have:
        data = fetch_bytes(key[1], timeout=10, limit=4 * 1024 * 1024)
        if not data: return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")
        try:
            SOURCE_ART_DIR.mkdir(parents=True, exist_ok=True)
            disk.write_bytes(data)
        except OSError: pass
        kind = "image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/gif" if data[:3] == b"GIF" else "image/jpeg"
        have = (data, kind)
        with _source_art_lock:
            _source_art[key] = have
            while len(_source_art) > 150: _source_art.popitem(last=False)
    return Response(have[0], headers={"Content-Type": have[1], "Cache-Control": "private, max-age=2592000, immutable", "X-Content-Type-Options": "nosniff"})

@app.route("/api/sources/<sid>/preload", methods=["POST"])
def api_source_preload(sid):
    """Have a song all ready to play (a search that was a link to it): more than warm, the source may fetch all of it."""
    src, err = _source_or_error(sid)
    if err: return err
    i = str((request.get_json(silent=True) or {}).get("id") or "")
    if not SOURCE_ITEM_RE.fullmatch(i): return jsonify({"error": "That isn't a song."}), 400
    fn = src.get("preload") or src.get("warm")
    if fn: _source_call(src, fn, i)
    return jsonify({"ok": True})

@app.route("/api/sources/<sid>/warm", methods=["POST"])
def api_source_warm(sid):
    """Get songs ready to start without waiting (the first few results shown, the next song up): at most 3 at a time."""
    src, err = _source_or_error(sid)
    if err: return err
    ids = [str(x) for x in ((request.get_json(silent=True) or {}).get("ids") or [])[:3] if SOURCE_ITEM_RE.fullmatch(str(x))]
    if src.get("warm"):
        for i in ids: _source_call(src, src["warm"], i)
    return jsonify({"ok": True})

def source_stream(rel):
    src, item = source_of(rel)
    ok, why = source_usable(src)
    if not ok and party_hears(rel): ok = True             # it's playing in their listening party
    if not ok: return jsonify({"error": why}), 403 if src else 404
    try: return src["stream"](item)
    except Exception as ex:
        _plugin_note(src["pid"], f"source stream: {ex}")
        return jsonify({"error": f"Couldn't play it from {src['name']}: {str(ex)[:160]}"}), 502

def source_cover(rel):
    src, item = source_of(rel)
    if src and src.get("cover") and (source_usable(src)[0] or party_hears(rel)):
        try:
            r = src["cover"](item)
            if r is not None: return r
        except Exception as ex: _plugin_note(src["pid"], f"source cover: {ex}")
    return Response(DEFAULT_SVG_COVER, mimetype="image/svg+xml")

def _add_source_setting(src):
    field = {"key": source_setting(src["id"]), "type": "bool", "default": True, "label": f"Show {src['name']} in the library",
             "help": f"Search, and artist and album pages, also show music from {src['name']} (from the {plugin_name(src['pid'])} plugin) "
                     "that isn't in the library. It plays straight from there, and is saved only when someone gets it. "
                     "Only while the plugin is on and ready to use."}
    with _cfg_lock:
        # With the plugin's own settings (its page shows them), else under Library.
        own = (_plugin_schema.get(src["pid"]) or [None])[0]
        sec = next((s for s in ADMIN_SCHEMA if s["id"] == own), None) or next((s for s in ADMIN_SCHEMA if s["id"] == "library"), None)
        if sec is None: return
        sec["fields"][:] = [f for f in sec["fields"] if f["key"] != field["key"]] + [field]
        SCHEMA_FIELDS[field["key"]] = field
        SCHEMA_DEFAULTS[field["key"]] = True
        _cfg_state["data"] = {}

def _drop_sources(pid):
    gone = [sid for sid, s in LIBRARY_SOURCES.items() if s["pid"] == pid]
    if not gone: return
    with _source_art_lock:
        for k in [k for k in _source_cache if k[0] in gone]: _source_cache.pop(k, None)
    with _cfg_lock:
        for sid in gone:
            LIBRARY_SOURCES.pop(sid, None)
            key = source_setting(sid)
            for sec in ADMIN_SCHEMA:
                sec["fields"][:] = [f for f in sec["fields"] if f["key"] != key]
            SCHEMA_FIELDS.pop(key, None)
            SCHEMA_DEFAULTS.pop(key, None)
        _cfg_state["data"] = {}


# --- Loading ---
class PluginAPI:
    """What a plugin gets in register(api). The methods here are the stable interface (PLUGINS.md describes them);
    `api.core` is the server itself, whose helpers change with Axdio."""
    version = PLUGIN_API_VERSION            # the plugin interface this server has

    def __init__(self, pid, rec=None):
        rec = rec or {}
        self.pid = self.id = pid
        self.core = sys.modules[__name__]
        self.axdio_version = AXDIO_VERSION
        self.name = rec.get("name") or pid
        self.plugin_version = rec.get("version")
        self.manifest = dict(rec.get("manifest") or {})
        self._rec = rec

    # Files and storage
    @property
    def dir(self):
        """The plugin's own folder (its code and static/)."""
        if self._rec.get("kind") == "folder": return PLUGIN_LOCAL / self.pid
        mod = _plugin_loaded.get(self.pid) or sys.modules.get(self._rec.get("module") or "")
        return Path(mod.__file__).parent if mod is not None and getattr(mod, "__file__", None) else None

    @property
    def data_dir(self):
        """A folder of the plugin's own in config/plugins/data, kept across updates."""
        d = PLUGIN_DATA / self.pid
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _data_file(self, name):
        if not re.fullmatch(r"[\w.-]{1,80}", name or "") or name.startswith("."): raise ValueError("Use a plain file name.")
        return self.data_dir / (name if "." in name else name + ".json")

    def load(self, name, default=None):
        """JSON the plugin saved with save(), or `default`."""
        return _load_json_file(self._data_file(name), default)

    def save(self, name, data):
        _save_json_file(self._data_file(name), data)

    def user_data(self, user, key, default=None):
        """What the plugin (or its player script, through Axdio.store) saved for one listener."""
        with _db_lock:
            row = db().execute("SELECT value FROM plugin_store WHERE plugin = ? AND user = ? AND key = ?", (self.pid, user, key)).fetchone()
        return json.loads(row[0]) if row else default

    def set_user_data(self, user, key, value):
        _store_put(self.pid, user, key, value)

    # Web: routes, pages and files
    def route(self, path, methods=("GET",), access="admin"):
        """A route for the plugin's API. access="admin": /api/admin/plugins/<id>/<path>, admins only (the default, as in
        the first plugin interface). "user": /api/plugins/<id>/<path>, signed-in listeners. "public": the same address,
        for anyone who may use the server. Parts written <name> match one path segment and are passed to the handler."""
        if access not in ("admin", "user", "public"): raise ValueError('access is "admin", "user" or "public"')
        return self._add_route("admin" if access == "admin" else "app", path, methods, access)

    def web(self, path, methods=("GET",), access="public"):
        """A page (or anything else) at /plugins/<id>/<path>, outside the API: for pages of the plugin's own. Files in
        its static/ folder are served at the same addresses when no handler matches."""
        if access not in ("admin", "user", "public"): raise ValueError('access is "admin", "user" or "public"')
        return self._add_route("web", path, methods, access)

    def _add_route(self, scope, path, methods, access):
        path = str(path).strip("/")
        rx = re.compile("^" + "/".join("(?P<%s>[^/]+)" % s[1:-1] if re.fullmatch(r"<\w+>", s) else re.escape(s)
                                       for s in path.split("/")) + "$") if path else re.compile("^$")
        if isinstance(methods, str): methods = (methods,)
        def deco(fn):
            for m in methods:
                routes = PLUGIN_ROUTES.setdefault((self.pid, scope, m.upper()), [])
                routes[:] = [r for r in routes if r[0].pattern != rx.pattern]
                routes.append((rx, access, fn))
            return fn
        return deco

    def admin_page(self, page_id, title, icon, script, group="Library"):
        """A page in the admin panel, drawn by a script in the plugin's static/ folder (see web/admin/admin.js)."""
        PLUGIN_PAGES.setdefault(self.pid, [])
        PLUGIN_PAGES[self.pid] = [p for p in PLUGIN_PAGES[self.pid] if p["id"] != page_id] + [
            {"id": page_id, "title": title, "icon": icon, "group": group, "script": f"/admin/plugins/{self.pid}/{_asset_path(script)}"}]

    def client(self, script=None, style=None, where="app"):
        """Add a script or stylesheet from the plugin's static/ folder to the player ("app"), the admin panel ("admin")
        or shared song, album and artist pages ("share"). `where` can be a list."""
        for w in ([where] if isinstance(where, str) else list(where)):
            if w not in ("app", "admin", "share"): raise ValueError('where is "app", "admin" or "share"')
            spec = PLUGIN_CLIENT.setdefault(self.pid, {}).setdefault(w, {"scripts": [], "styles": []})
            if script and _asset_path(script) not in spec["scripts"]: spec["scripts"].append(_asset_path(script))
            if style and _asset_path(style) not in spec["styles"]: spec["styles"].append(_asset_path(style))

    # Settings
    def settings(self, section, public=()):
        """A settings section shaped like those in ADMIN_SCHEMA, shown on the plugin's admin page or, without one, on
        the Plugins page. Keys start with the plugin's id. Their values are read with setting() (or cfg()). Keys listed
        in `public` (or fields with "public": true) are also given to the plugin's player scripts."""
        section = _clean_section(section, self.pid if self._api >= 2 else None)
        with _cfg_lock:
            ADMIN_SCHEMA[:] = [s for s in ADMIN_SCHEMA if s["id"] != section["id"]] + [section]
            for f in section["fields"]:
                SCHEMA_FIELDS[f["key"]] = f
                SCHEMA_DEFAULTS[f["key"]] = f["default"]
            _cfg_state["data"] = {}          # take the new defaults in
        _plugin_schema.setdefault(self.pid, [])
        if section["id"] not in _plugin_schema[self.pid]: _plugin_schema[self.pid].append(section["id"])
        keys = {f["key"] for f in section["fields"] if f.get("public") and f["type"] != "secret"} | set(public)
        if keys: PLUGIN_PUBLIC.setdefault(self.pid, set()).update(keys)

    def setting(self, key, default=None):
        v = cfg().get(key)
        return default if v is None else v

    # Hooks, events, filters and jobs
    def hook(self, name, fn):
        """Hooks Axdio calls: "busy" (-> bool: don't change plugins now), "replace_audio" (the audit's repairs), "stop"
        (stop what's running: the disk is nearly full)."""
        PLUGIN_HOOKS.setdefault(name, []).append((self.pid, fn))

    def on(self, event, fn=None):
        """Call fn(data) when something happens: "play", "library", "signed_in", "signed_up", "activity", "settings",
        or an event another plugin emits. It runs in the background, so it can take its time. Usable as a decorator."""
        def deco(f):
            PLUGIN_EVENTS.setdefault(event, []).append((self.pid, f))
            return f
        return deco(fn) if fn else deco

    def emit(self, event, **data):
        """Tell plugins listening with on(event) about something."""
        plugin_emit(event, plugin=self.pid, **data)

    def filter(self, name, fn=None):
        """Change a value as Axdio builds it: "page_html" (html, {"path", "page"}) for player and shared pages, and
        "public_settings" (dict, {}) for what the player is told about the server. Return the new value."""
        def deco(f):
            PLUGIN_FILTERS.setdefault(name, []).append((self.pid, f))
            return f
        return deco(fn) if fn else deco

    def every(self, seconds, fn=None, first=None):
        """Run fn() every `seconds` (at least 10) in the background, the first time after `first` seconds."""
        def deco(f):
            job = {"pid": self.pid, "every": max(10.0, float(seconds)), "fn": f, "next": time.time() + (seconds if first is None else first), "running": False}
            _plugin_jobs.append(job)
            _start_plugin_scheduler()
            return f
        return deco(fn) if fn else deco

    # YouTube cookies (from the cookie server an admin set up, see "YouTube cookies" in server.py)
    def youtube_cookies(self):
        """The path of a cookies.txt for YouTube that Axdio keeps fresh, or None when no cookie server is set up."""
        return youtube_cookies_path()

    def youtube_cookies_failed(self, reason=""):
        """YouTube turned the cookies down: get fresh ones. True when there are new ones to try once more with. It can
        take a few seconds; at most every 10 minutes."""
        return youtube_cookies_failed(reason)

    # Telling people
    def log(self, message, level="info"):
        """A line in the admin panel's Activity, under the plugin's name."""
        activity("plugin", f"{self.name}: {message}", None, level if level in ("info", "warn", "error") else "info")

    def notify(self, title, message):
        """A message on the server's Discord or webhook notifications, when they're set up."""
        try: send_discord_notification(title, message)
        except Exception as ex: _plugin_note(self.pid, f"notify: {ex}")

    # The request being handled
    def user(self):
        """The signed-in listener's username in a route (also a Subsonic app's, signed in with its app password), or None."""
        try: return get_current_user() or g.get("ss_user")
        except RuntimeError: return None

    def is_admin(self):
        try: return bool(session.get("is_admin"))
        except RuntimeError: return False

    # Library sources
    def source(self, source_id, name, search, stream, cover=None, album=None, artist=None, get=None, warm=None, ready=None, radio=None, preload=None,
               song=None, public=None):
        """Music from somewhere else in the library's search, artist and album pages, played straight from there
        (PLUGINS.md, "Library sources"). `source_id` is a short lowercase name; the source's songs have paths
        "@<source_id>/<id>". An admin turns it on under Library; `ready()` says whether it can be used now, by whoever
        is asking: True, or (False, why). `song(id)` describes one song (for shared links to it); `public()` says whether
        the source can play for people who open a shared link (whoever they are), else `ready()` is asked."""
        sid = str(source_id or "")
        if not SOURCE_ID_RE.fullmatch(sid) or FED_REMOTE_RE.match(f"@{sid}/x"):
            raise ValueError("A source's id is 2 to 16 lowercase letters and digits, starting with a letter.")
        if not callable(search) or not callable(stream): raise ValueError("A source needs search and stream functions.")
        other = LIBRARY_SOURCES.get(sid)
        if other and other["pid"] != self.pid: raise ValueError(f"The {plugin_name(other['pid'])} plugin has a source called {sid} already.")
        LIBRARY_SOURCES[sid] = {"pid": self.pid, "id": sid, "name": str(name or sid)[:60], "search": search, "stream": stream, "cover": cover,
                                "album": album, "artist": artist, "get": get, "warm": warm, "ready": ready, "radio": radio, "preload": preload,
                                "song": song, "public": public}
        _add_source_setting(LIBRARY_SOURCES[sid])

    # The library
    def music_dir(self):
        return Path(get_real_music_dir())

    def library(self):
        """{relative path: {"title", "artist", "album", "track_number", "duration", …}} for every song. Don't change it."""
        return library_cache_data

    def tags(self, rel):
        return read_track_tags(Path(get_real_music_dir()) / rel)

    def write_tags(self, rel, values, cover=None):
        """Change a song's tags (title, artists, album, albumartist, date, tracknumber, discnumber, genre, isrc)."""
        write_track_tags(Path(get_real_music_dir()) / rel, values, cover=cover, replace_cover=bool(cover))
        refresh_library_entry(rel)

    def refresh(self, rel):
        refresh_library_entry(rel)

    def rescan(self):
        _scan_now.set()

    # The first interface
    def add_plugin(self, pid, entry):
        """An add-on: a package this plugin uses, shown on the Plugins page and installed and updated there. With
        "part": True it comes with the plugin (it's one of its dependencies) and can't be removed on its own."""
        entry = dict(entry)
        entry.setdefault("needs", [self.pid])
        PLUGIN_CATALOG[pid] = entry
        _plugin_owner[pid] = self.pid

    def module_session(self, module, pid):
        return plugin_module_session(module, pid)

    _api = PLUGIN_API_VERSION


def _plugin_unregister(pid):
    for k in [k for k in PLUGIN_ROUTES if k[0] == pid]: del PLUGIN_ROUTES[k]
    PLUGIN_PAGES.pop(pid, None)
    PLUGIN_CLIENT.pop(pid, None)
    PLUGIN_PUBLIC.pop(pid, None)
    for reg in (PLUGIN_HOOKS, PLUGIN_EVENTS, PLUGIN_FILTERS):
        for name in list(reg): reg[name] = [h for h in reg[name] if h[0] != pid]
    _plugin_jobs[:] = [j for j in _plugin_jobs if j["pid"] != pid]
    _drop_sources(pid)
    with _cfg_lock:
        ids = set(_plugin_schema.pop(pid, []))
        for s in [s for s in ADMIN_SCHEMA if s["id"] in ids]:
            ADMIN_SCHEMA.remove(s)
            for f in s["fields"]:
                SCHEMA_FIELDS.pop(f["key"], None)
                SCHEMA_DEFAULTS.pop(f["key"], None)
        _cfg_state["data"] = {}
    for q in [q for q, o in _plugin_owner.items() if o == pid]:
        PLUGIN_CATALOG.pop(q, None)
        _plugin_owner.pop(q, None)
    mod = _plugin_loaded.pop(pid, None)
    if mod is not None and hasattr(mod, "unregister"):
        try: mod.unregister()
        except Exception as ex: print(f"[WARN] {plugin_name(pid)} didn't unload cleanly: {ex}")

def _import_folder_plugin(pid, rec):
    """A plugin folder's server code, as the module axdio_plugins.<id> (its folder is the package, so it can import
    its other files with `from . import helpers`)."""
    base = PLUGIN_LOCAL / pid
    if "axdio_plugins" not in sys.modules:
        pkg = types.ModuleType("axdio_plugins")
        pkg.__path__ = []
        sys.modules["axdio_plugins"] = pkg
    name = f"axdio_plugins.{_modname(pid)}"
    if name in sys.modules: return sys.modules[name]
    target = (base / rec["manifest"]["server"]).resolve()
    if base.resolve() not in target.parents: raise RuntimeError("its server code isn't in its folder")
    init, locs = (target / "__init__.py", [str(target)]) if target.is_dir() else (target, [str(base)])
    spec = importlib.util.spec_from_file_location(name, init, submodule_search_locations=locs)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    try: spec.loader.exec_module(mod)
    except BaseException:
        _drop_modules(name)
        raise
    return mod

def _load_plugin(pid, rec):
    api = PluginAPI(pid, rec)
    m = rec.get("manifest") or {}
    module = _record_module(pid, rec)
    if module:
        mod = importlib.import_module(module) if rec["kind"] == "package" else _import_folder_plugin(pid, rec)
        need = int(getattr(mod, "AXDIO_API", m.get("api") or PLUGIN_API_VERSION))
        least = str(getattr(mod, "AXDIO_MIN", "") or re.sub(r"^[>=~^ ]+", "", m.get("axdio") or "") or "0")
        if need not in PLUGIN_API_SUPPORTED or _vtuple(AXDIO_VERSION) < _vtuple(least):
            raise RuntimeError(f"version {rec.get('version')} needs Axdio {least} or newer with plugin interface {need}")
        api._api = need
        if not callable(getattr(mod, "register", None)): raise RuntimeError("its code has no register(api) function")
    else:
        mod = types.SimpleNamespace(__file__=str(PLUGIN_LOCAL / pid / "axdio-plugin.json"), __name__=f"axdio_plugins.{_modname(pid)}")
    # What the manifest declares, then what the code adds.
    for sec in m.get("settings") or []: api.settings(sec)
    for where in ("app", "admin", "share"):
        for f in (m.get(where) or {}).get("scripts", []): api.client(script=f, where=where)
        for f in (m.get(where) or {}).get("styles", []): api.client(style=f, where=where)
    for pg in m.get("admin_pages") or []: api.admin_page(pg["id"], pg["title"], pg["icon"], pg["script"], pg["group"])
    _plugin_loaded[pid] = mod                   # so api.dir works while it registers
    try:
        if module: mod.register(api)
    except BaseException:
        _plugin_loaded.pop(pid, None)
        raise
    return mod

def load_plugins():
    """Load the installed plugins that are turned on, and let go of those that were removed, turned off or updated
    (once they're idle)."""
    if SAFE_MODE: return
    st = plugins_state()
    records = st["plugins"]
    for pid in list(_plugin_loaded):
        rec = records.get(pid) or {}
        mod_name = _record_module(pid, rec) if rec else None
        gone = rec.get("kind") not in ("package", "folder") or not rec.get("enabled", True)
        stale = f"plugin:{pid}" in _plugin_reload or bool(mod_name and mod_name in _plugin_reload)
        if gone or stale:
            if plugins_busy(): continue                     # the change takes over once the running job is done
            _plugin_unregister(pid)
            if mod_name: _drop_modules(mod_name)
            with _plugins_lock: _plugin_reload.discard(mod_name); _plugin_reload.discard(f"plugin:{pid}")
            importlib.invalidate_caches()
    for pid, rec in records.items():
        if rec.get("kind") not in ("package", "folder") or not rec.get("enabled", True) or pid in _plugin_loaded: continue
        try:
            _load_plugin(pid, rec)
            _plugin_errors.pop(pid, None)
            with _plugins_lock: _plugin_reload.discard(_record_module(pid, rec)); _plugin_reload.discard(f"plugin:{pid}")
            print(f"[INFO] Plugin loaded: {rec.get('name') or pid} {rec.get('version') or ''}".rstrip())
        except Exception as ex:
            _plugin_unregister(pid)
            mod_name = _record_module(pid, rec)
            if mod_name: _drop_modules(mod_name)
            if _plugin_errors.get(pid) != str(ex): print(f"[ERROR] Couldn't load the {rec.get('name') or pid} plugin: {ex}")
            _plugin_errors[pid] = str(ex) or ex.__class__.__name__
    # Add-ons that come with a plugin count as installed with it.
    have, changed = plugin_versions(), False
    with _plugins_lock:
        st = plugins_state()
        for pid, p in PLUGIN_CATALOG.items():
            if p.get("part") and pid not in st["plugins"] and have.get(_norm_dist(p["package"])):
                st["plugins"][pid] = {"auto_update": False, "installed": time.time()}
                changed = True
            if pid in st["plugins"] and _plugin_owner.get(pid) and st["plugins"][pid].get("owner") != _plugin_owner[pid]:
                st["plugins"][pid]["owner"] = _plugin_owner[pid]
                changed = True
        if changed: plugins_save(st)

def migrate_plugin_records():
    """Axdio before 2.12 installed plugins from a list of its own, and remembered only their id. Such a plugin becomes an
    ordinary installed one here: pip wrote down which package it is, and where it was downloaded from."""
    with _plugins_lock:
        st = plugins_state()
        dists, changed = _env_dists(), False
        claimed = {_norm_dist(r.get("package")) for r in st["plugins"].values() if r.get("package")}
        for pid, rec in st["plugins"].items():
            if rec.get("kind") or rec.get("owner"): continue
            for name, d in dists.items():
                if name in claimed or name.removeprefix("axdio-") != pid: continue
                try: module = next(iter((d.read_text("top_level.txt") or "").split()), None)
                except Exception: module = None
                if not module:
                    module = next((str(f.parts[0]) for f in d.files or [] if len(f.parts) == 2 and f.parts[1] == "__init__.py"), None)
                try: code = Path(d.locate_file(f"{module}/__init__.py")).read_text("utf-8", errors="replace") if module else ""
                except OSError: code = ""
                if "AXDIO_API" not in code or "def register" not in code: continue     # a package plugins use, not a plugin
                try: url = (json.loads(d.read_text("direct_url.json") or "{}") or {}).get("url", "")
                except Exception: url = ""
                m = re.match(r"https://github\.com/([\w.-]+/[\w.-]+)/archive/refs/tags/(v?[\w.-]+?)\.tar\.gz$", url)
                src = {"type": "github", "repo": m.group(1), "branch": None} if m else {"type": "pypi", "package": d.metadata["Name"]}
                meta = d.metadata
                rec.update(kind="package", package=name, module=module, source=src, version=d.version, ref=m.group(2) if m else d.version,
                           enabled=True, name=_pretty(meta["Name"]), description=meta.get("Summary") or "", license=meta.get("License") or "",
                           homepage=source_page(src) or "", manifest={"id": pid, "api": 1, "requires": [], "admin_pages": [], "settings": []})
                claimed.add(name)
                changed = True
                print(f"[INFO] Plugins: {rec['name']} now updates from {source_label(src)}")
                break
        if changed: plugins_save(st)


# --- Scheduled jobs (events and filters are near the top of this file) ---
_scheduler = [None]

def _start_plugin_scheduler():
    if _scheduler[0] is None or not _scheduler[0].is_alive():
        _scheduler[0] = threading.Thread(target=_plugin_scheduler, daemon=True, name="plugin-jobs")
        _scheduler[0].start()

def _plugin_scheduler():
    while True:
        now = time.time()
        for job in list(_plugin_jobs):
            if job["next"] <= now and not job["running"]:
                job["running"], job["next"] = True, now + job["every"]
                threading.Thread(target=_run_plugin_job, args=(job,), daemon=True, name="plugin-job").start()
        time.sleep(2)

def _run_plugin_job(job):
    try: job["fn"]()
    except Exception as ex: _plugin_note(job["pid"], f"a scheduled job failed: {ex}")
    finally: job["running"] = False


# --- What plugins add to pages, and their files ---
def plugin_assets(where):
    """(styles, scripts): addresses of what the loaded plugins add to the player ("app"), admin panel or shared pages."""
    if SAFE_MODE: return [], []
    styles, scripts = [], []
    records = installed_plugins()
    for pid, spec in list(PLUGIN_CLIENT.items()):
        if pid not in _plugin_loaded: continue
        v = urllib.parse.quote(str((records.get(pid) or {}).get("version") or "0"))
        part = spec.get(where) or {}
        styles += [f"/plugins/{pid}/{urllib.parse.quote(f)}?v={v}" for f in part.get("styles", [])]
        scripts += [f"/plugins/{pid}/{urllib.parse.quote(f)}?v={v}" for f in part.get("scripts", [])]
    return styles, scripts

def plugin_client_info():
    """What the player's plugin scripts are told: each plugin's name, version and public settings."""
    c, records, out = cfg(), installed_plugins(), {}
    for pid in _plugin_loaded:
        rec = records.get(pid) or {}
        out[pid] = {"name": rec.get("name") or pid, "version": rec.get("version") or "",
                    "config": {k: c.get(k) for k in sorted(PLUGIN_PUBLIC.get(pid, ()))}}
    return out

def plugin_static_dir(pid):
    rec = plugin_record(pid) or {}
    if rec.get("kind") == "folder": return PLUGIN_LOCAL / pid / "static"
    mod = _plugin_loaded.get(pid)
    return Path(mod.__file__).parent / "static" if mod is not None and getattr(mod, "__file__", None) else None

def _admin_only_files(pid):
    """Files in a plugin's static/ folder that only the admin panel uses (its admin pages' scripts and what it adds to
    the panel), unless the player or shared pages use them too. Everything in static/admin/ counts as well."""
    spec, prefix = PLUGIN_CLIENT.get(pid) or {}, f"/admin/plugins/{pid}/"
    admin = {pg["script"][len(prefix):] for pg in PLUGIN_PAGES.get(pid, []) if pg["script"].startswith(prefix)}
    admin |= set((spec.get("admin") or {}).get("scripts", [])) | set((spec.get("admin") or {}).get("styles", []))
    public = set()
    for w in ("app", "share"): public |= set((spec.get(w) or {}).get("scripts", [])) | set((spec.get(w) or {}).get("styles", []))
    return admin - public

def _match_route(pid, scope, method, sub):
    for rx, access, fn in PLUGIN_ROUTES.get((pid, scope, method), []):
        m = rx.match(sub.strip("/"))
        if m: return fn, access, m.groupdict()
    return None, None, None

def _call_plugin(pid, fn, kw):
    try: return fn(**kw)
    except Exception as ex:
        _plugin_note(pid, f"{request.method} {request.path} failed: {ex}")
        return jsonify({"error": f"The {plugin_name(pid)} plugin ran into an error."}), 500

def _store_put(pid, user, key, value):
    if not re.fullmatch(r"[\w.:-]{1,64}", key or ""): raise ValueError("Keys are 1-64 letters, digits, dots, dashes or colons.")
    text = json.dumps(value, separators=(",", ":"))
    if len(text) > 64 << 10: raise ValueError("That's more than 64 KB.")
    with _db_lock:
        n = db().execute("SELECT COUNT(*) FROM plugin_store WHERE plugin = ? AND user = ? AND key != ?", (pid, user, key)).fetchone()[0]
        if n >= 200: raise ValueError("A plugin can keep at most 200 things for each listener.")
        db().execute("INSERT OR REPLACE INTO plugin_store (plugin, user, key, value, updated) VALUES (?, ?, ?, ?, ?)", (pid, user, key, text, time.time()))


# --- Keeping them up to date ---
def plugins_check_latest():
    """Look up the newest version of every installed plugin and add-on (and refresh the catalogs)."""
    latest = {}
    for pid, rec in installed_plugins().items():
        try:
            moved = store_moved_on(pid, rec)
            latest[pid] = {"version": moved[1][3]["version"], "ref": None, "store": True} if moved else source_latest(rec)
        except Exception as ex: _plugin_log(f"Couldn't check {rec.get('name') or pid}: {ex}")
    for pid, p in list(PLUGIN_CATALOG.items()):
        try: latest[pid] = pypi_latest(p["package"])
        except Exception as ex: _plugin_log(f"Couldn't check {p['name']}: {ex}")
    with _plugins_lock:
        st = plugins_state()
        st["latest"].update({k: v for k, v in latest.items() if v})
        st["checked"] = time.time()
        plugins_save(st)
    if plugins_state()["catalogs"]: refresh_catalogs()
    return latest

def _addon_update(pid, latest, have):
    p = PLUGIN_CATALOG.get(pid)
    v = have.get(_norm_dist(p["package"])) if p else None
    return bool(v and isinstance(latest, str) and _vtuple(latest) > _vtuple(v))

def plugins_view():
    # While plugins change, show what was there before (the environment may be half rebuilt).
    have = _plugin_job["versions"] if _plugin_job["state"] == "running" and _plugin_job.get("versions") is not None else plugin_versions()
    st = plugins_state()
    records, out = st["plugins"], []
    ui_pages = {pid: [p["title"] for p in pages] for pid, pages in PLUGIN_PAGES.items()}
    for pid, rec in records.items():
        if rec.get("kind") not in ("package", "folder"): continue
        m, latest, src = rec.get("manifest") or {}, st["latest"].get(pid), rec.get("source") or {}
        client = PLUGIN_CLIENT.get(pid) or {}
        d = PLUGIN_DATA / pid
        try: data_bytes = sum(f.stat().st_size for f in d.rglob("*") if f.is_file()) if d.is_dir() else 0
        except OSError: data_bytes = 0
        out.append({
            "id": pid, "name": rec.get("name") or pid, "desc": rec.get("description") or "", "author": rec.get("author") or "",
            "license": rec.get("license") or "", "home": rec.get("homepage") or source_page(src) or "",
            "installed": rec.get("version") or "?", "kind": rec["kind"], "enabled": rec.get("enabled", True), "loaded": pid in _plugin_loaded,
            "source": source_label(src), "source_type": src.get("type"), "source_url": source_page(src), "private": bool(rec.get("token")),
            "can_token": src.get("type") in REPO_SITES or src.get("type") == "url",
            # Only a version number: a link's update is known by its download changing, not by a number.
            "latest": ((latest or {}).get("version") or (((latest or {}).get("ref") or "")[:7] if src.get("type") in REPO_SITES and src.get("branch") else None))
                      if isinstance(latest, dict) else None,
            "update": has_update(rec, latest), "auto_update": bool(rec.get("auto_update")), "can_update": src.get("type") != "upload",
            "previous": (plugin_previous(pid, st) or {}).get("version"),
            "error": _plugin_errors.get(pid), "note": (_plugin_notes.get(pid) or {}).get("text"),
            "adds": {"server": bool(_record_module(pid, rec)), "app": bool(client.get("app")), "admin": bool(client.get("admin")) or bool(ui_pages.get(pid)),
                     "share": bool(client.get("share")), "pages": ui_pages.get(pid, [])},
            "settings": [s for s in _plugin_schema.get(pid, [])], "has_page": bool(PLUGIN_PAGES.get(pid)), "data_bytes": data_bytes,
            "addon_of": None, "part": False, "needs": [], "needed_by": [],
        })
        for q in [q for q, o in _plugin_owner.items() if o == pid]:
            p = PLUGIN_CATALOG[q]
            v = have.get(_norm_dist(p["package"]))
            out.append({"id": q, "name": p["name"], "desc": p.get("desc", ""), "home": p.get("home", ""), "license": p.get("license", ""),
                        "source": "PyPI", "addon_of": rec.get("name") or pid, "part": bool(p.get("part")), "kind": "addon",
                        "needs": [], "needed_by": [plugin_name(x) for x in _needed_by(q, records)], "installed": v,
                        "latest": st["latest"].get(q) if isinstance(st["latest"].get(q), str) else None, "enabled": True, "loaded": True,
                        "auto_update": bool((records.get(q) or {}).get("auto_update")), "update": _addon_update(q, st["latest"].get(q), have),
                        "can_update": True, "error": None, "note": None})
    installed_ids = {p["id"] for p in out}
    available = []
    for c in st["catalogs"]:
        if c.get("enabled") is False: continue
        for p in c.get("plugins") or []:
            if p.get("id") and p["id"] in installed_ids: continue
            available.append(dict(p, catalog=c.get("name")))
    info = plugin_update_info(out, st)
    for p in out:
        if p["id"] in info:
            p["update_info"] = info[p["id"]]
            if not p.get("latest") and info[p["id"]].get("to"): p["latest"] = info[p["id"]]["to"]      # what its catalog says comes
    return {"plugins": out, "available": available, "checked": st.get("checked"), "busy": plugins_busy(), "safe_mode": SAFE_MODE,
            "queue": plugins_queue_view(),
            "catalogs": [{"url": c["url"], "name": c.get("name"), "count": len(c.get("plugins") or []), "checked": c.get("checked"), "error": c.get("error"),
                          "enabled": c.get("enabled") is not False} for c in st["catalogs"]],
            "job": {k: (list(v) if k == "log" else v) for k, v in _plugin_job.items() if k != "versions"},
            "check_hours": int(cfg().get("plugins_check_hours") or 24), "api": PLUGIN_API_VERSION}

# --- The update centre: every waiting update in one place, with what changed, and updating them all in a row ---
def plugin_update_info(view_plugins, st=None):
    """For each plugin with an update waiting: what changed in the versions between the installed one and the new one
    (from the Store, newest first), whether the download will be checked against a catalog's checksum, and whether
    the new version works with this Axdio. Nothing is downloaded: it's what the catalogs already said."""
    st = st or plugins_state()
    entries, out = None, {}
    for p in view_plugins:
        if not p.get("update"): continue
        if entries is None:
            try: entries = store_entries(st)
            except Exception: entries = []
        rec = st["plugins"].get(p["id"]) or {}
        src, latest = rec.get("source") or {}, st["latest"].get(p["id"])
        mine = [e for e in entries if p["id"] and e.get("id") == p["id"]]
        def same(e):
            try: return parse_source(e["source"]) == src
            except (ValueError, KeyError): return False
        e = next((e for e in mine if same(e)), None) or (mine[0] if mine else None)
        new = (latest.get("version") if isinstance(latest, dict) else latest if isinstance(latest, str) else None) or (e or {}).get("version") or ""
        have = p.get("installed") or ""
        notes, compat = [], {"level": "ok", "why": ""}
        if e:
            for v in e.get("versions") or []:
                try: newer = _vtuple(v["version"]) > _vtuple(have) and (not new or _vtuple(v["version"]) <= _vtuple(new))
                except Exception: newer = False
                if newer: notes.append({"version": v["version"], "date": v.get("date") or "", "notes": str(v.get("notes") or "").strip()[:2000]})
            nv = next((v for v in e.get("versions") or [] if v.get("version") == new), None)
            compat = store_compat({"axdio": (nv or {}).get("axdio") or (e.get("axdio") if new == e.get("version") else None),
                                   "axdio_max": e.get("axdio_max"), "api": e.get("api")})
        sha = None
        moved = store_moved_on(p["id"], rec, entries) if isinstance(latest, dict) and latest.get("store") else None
        if moved: sha = moved[1][1]
        elif rec.get("kind") in ("package", "folder") and src.get("type") in (*REPO_SITES, "url"):
            want = latest if src.get("type") in REPO_SITES and isinstance(latest, dict) else None
            try: sha = update_checksum(p["id"], src, want, entries)
            except Exception: sha = None
        out[p["id"]] = {"to": moved[1][3]["version"] if moved else (e.get("version") or None) if e and same(e) and src.get("type") == "url" else None,
                        "notes": notes[:10], "more_notes": max(0, len(notes) - 10), "checked": bool(sha), "compat": compat,
                        "catalog": moved[0].get("catalog") if moved else (e or {}).get("catalog") if e and same(e) else None}
    return out

_plugin_queue = {"state": "idle", "ids": [], "results": [], "current": None, "stop": False, "started": 0, "who": None}

def plugins_queue_view():
    q = _plugin_queue
    return {"state": q["state"], "ids": list(q["ids"]), "results": [dict(r) for r in q["results"]], "current": q["current"],
            "stopping": bool(q["stop"]) and q["state"] == "running", "started": q["started"]}

def start_update_all(ids, who=None):
    """Update the given plugins one after another, in the background, the same way as pressing Update on each (with
    their checksums checked). One that fails doesn't stop the others. ValueError when there's nothing to update or
    something is already running."""
    with _plugins_lock:
        if _plugin_queue["state"] == "running": raise ValueError("The plugins are already being updated.")
        if _plugin_job["state"] == "running": raise ValueError("Another plugin change is still running. Wait for it to finish.")
        if plugins_busy(): raise ValueError("Something that uses the plugins is running, like a download or a repair. Try again when it's finished.")
        _plugin_queue.update(state="running", ids=list(ids), results=[], current=None, stop=False, started=time.time(), who=who)

    def wait_idle(limit):
        end = time.time() + limit
        while _plugin_job["state"] == "running" and time.time() < end: time.sleep(0.2)
        return _plugin_job["state"] != "running"

    def run():
        ok = 0
        try:
            for pid in ids:
                if _plugin_queue["stop"]: break
                _plugin_queue["current"] = pid
                name, res = plugin_name(pid), None
                for _ in range(3):              # an automatic update may slip in between two of ours: wait for it
                    if not wait_idle(3600): break
                    try:
                        start_plugin_job(pid, "update", who)
                        res = "started"
                        break
                    except ValueError as ex:
                        res = str(ex)
                        if "still running" not in res: break
                if res != "started":
                    _plugin_queue["results"].append({"id": pid, "name": name, "ok": False, "message": res or "It didn't start."})
                    continue
                time.sleep(0.05)
                wait_idle(4 * 3600)
                good = _plugin_job["state"] == "done"
                ok += good
                _plugin_queue["results"].append({"id": pid, "name": name, "ok": good, "message": _plugin_job.get("message") or ""})
        finally:
            failed = len(_plugin_queue["results"]) - ok
            left = len(ids) - len(_plugin_queue["results"])
            msg = f"Updated {ok} of {len(ids)} plugin{'s' if len(ids) != 1 else ''}" + (f"; {failed} didn't update" if failed else "") + (f"; stopped before the last {left}" if left else "")
            activity("plugins", msg, who, "warn" if failed else "info")
            _plugin_queue.update(state="done", current=None)
    threading.Thread(target=run, daemon=True, name="plugin-update-all").start()

_auto_tried = {}     # plugin id -> (the version it was updated to, when): a failed automatic update waits a day

def auto_update_due(pid, latest, now=None):
    """Whether an automatic update to `latest` may start: the same version is tried at most once a day, so one that
    keeps failing (say, its download doesn't match its catalog's checksum) doesn't fill the activity log."""
    now = time.time() if now is None else now
    key = json.dumps(latest, sort_keys=True, default=str)
    last = _auto_tried.get(pid)
    return not (last and last[0] == key and now - last[1] < 86400)

def plugins_loop():
    """Look for new versions now and then, and install them for plugins that keep themselves up to date."""
    time.sleep(20)
    st = plugins_state()
    needs_env = [q for q, r in st["plugins"].items() if r.get("kind") == "package" or (r.get("kind") == "folder" and (r.get("manifest") or {}).get("requires"))]
    if needs_env and not plugin_env_ok() and not SAFE_MODE:
        # A new image with a different Python can't use the old environment: put the same plugins back, one by one.
        print("[+] Reinstalling plugins for this server's Python...")
        for q in needs_env:
            try: start_plugin_job(q, "reinstall")
            except ValueError: continue
            while _plugin_job["state"] == "running": time.sleep(5)
    time.sleep(100)
    while True:
        try:
            _clean_previews()
            load_plugins()                          # changes that waited for a job to finish
            st = plugins_state()
            # An add-on installed before its plugin came with more parts, or one that went missing: complete it.
            for q in st["plugins"]:
                p = PLUGIN_CATALOG.get(q)
                if p and not p.get("part") and plugin_env_ok() and not plugin_complete(q) and _plugin_job["state"] != "running":
                    try: start_plugin_job(q, "install")
                    except ValueError: pass
                    break
            hours = max(1, int(cfg().get("plugins_check_hours") or 24))
            if (st["plugins"] or st["catalogs"]) and time.time() - st.get("checked", 0) >= hours * 3600:
                plugins_check_latest()
            st = plugins_state()
            have = plugin_versions()
            for pid, rec in st["plugins"].items():
                if not rec.get("auto_update") or plugins_busy() or _plugin_job["state"] == "running" or _plugin_queue["state"] == "running": continue
                latest = st["latest"].get(pid)
                due = has_update(rec, latest) if rec.get("kind") else _addon_update(pid, latest, have)
                if due and not (rec.get("kind") and not rec.get("enabled", True)) and auto_update_due(pid, latest):
                    try:
                        start_plugin_job(pid, "update")
                        _auto_tried[pid] = (json.dumps(latest, sort_keys=True, default=str), time.time())
                    except ValueError: pass
                    break   # one at a time; the next one goes on a later round
        except Exception as ex:
            print(f"[ERROR] Plugin updates: {ex}")
        time.sleep(600)


# --- Routes ---
@app.route("/api/admin/v2/plugins")
def av2_plugins():
    return jsonify(plugins_view())

@app.route("/api/admin/v2/plugins/check", methods=["POST"])
def av2_plugins_check():
    plugins_check_latest()
    return jsonify(plugins_view())

@app.route("/api/admin/v2/plugins/update-all", methods=["POST"])
def av2_plugins_update_all():
    """Update every plugin with an update waiting (or just {"ids"}), one after another; {"stop": true} stops after the
    one being updated. Versions made for a newer Axdio are left out."""
    d = _json()
    if d.get("stop"):
        if _plugin_queue["state"] == "running":
            _plugin_queue["stop"] = True
            activity("plugins", "Stopped updating the plugins after the one being updated", admin_name())
        return jsonify(plugins_view())
    if _plugin_queue["state"] == "running": return jsonify({"error": "The plugins are already being updated."}), 409
    view = plugins_view()
    waiting = [p for p in view["plugins"] if p.get("update") and p.get("installed") and p.get("can_update")
               and (p.get("update_info") or {}).get("compat", {}).get("level") != "block"]
    if isinstance(d.get("ids"), list):
        want = {str(x) for x in d["ids"]}
        waiting = [p for p in waiting if p["id"] in want]
    if not waiting: return jsonify({"error": "There's nothing to update."}), 400
    try: start_update_all([p["id"] for p in waiting], admin_name())
    except ValueError as ex: return jsonify({"error": str(ex)}), 409
    activity("plugins", f"Updating {', '.join(p['name'] for p in waiting)}", admin_name())
    time.sleep(0.2)
    return jsonify(plugins_view())

@app.route("/api/admin/v2/plugins/ui")
def av2_plugins_ui():
    """What installed plugins add to the admin panel: pages, and scripts and styles for every page."""
    styles, scripts = plugin_assets("admin")
    return jsonify({"pages": [dict(pg, plugin=pid) for pid, pages in PLUGIN_PAGES.items() for pg in pages],
                    "scripts": scripts, "styles": styles, "safe_mode": SAFE_MODE})

@app.route("/api/admin/v2/plugins/inspect", methods=["POST"])
def av2_plugins_inspect():
    """Download a plugin and say what it is (nothing is installed yet): a link or folder as JSON, or a file upload."""
    upload = request.files.get("file")
    try:
        if upload is not None:
            data = upload.read(PLUGIN_MAX_DOWNLOAD + 1)
            if len(data) > PLUGIN_MAX_DOWNLOAD: raise ValueError(f"The file is bigger than {PLUGIN_MAX_DOWNLOAD >> 20} MB.")
            name = re.sub(r"[^\w.() -]", "", upload.filename or "")[:80]
            return jsonify(preview_plugin({"type": "upload", "name": name}, upload=data))
        d = _json()
        src = parse_source(d.get("link") or d.get("folder") or "")
        token = (d.get("token") or "").strip() or None
        if token and (src["type"] not in REPO_SITES and src["type"] != "url"): raise ValueError("Access tokens are only for repositories and links.")
        if token and len(token) > 400: raise ValueError("That access token is too long.")
        return jsonify(preview_plugin(src, token))
    except (ValueError, RuntimeError) as ex:
        return jsonify({"error": str(ex)}), 400
    except Exception as ex:
        return jsonify({"error": f"That didn't work: {ex}"}), 400

@app.route("/api/admin/v2/plugins/publish-check", methods=["POST"])
def av2_plugins_publish_check():
    """Check a plugin before publishing it (Plugin Store → Check a plugin): a link or folder as JSON, or a file upload.
    Nothing is installed or run."""
    upload = request.files.get("file")
    try:
        if upload is not None:
            data = upload.read(PLUGIN_MAX_DOWNLOAD + 1)
            if len(data) > PLUGIN_MAX_DOWNLOAD: raise ValueError(f"The file is bigger than {PLUGIN_MAX_DOWNLOAD >> 20} MB.")
            name = re.sub(r"[^\w.() -]", "", upload.filename or "")[:80]
            return jsonify(check_for_store({"type": "upload", "name": name}, upload=data))
        d = _json()
        src = parse_source(d.get("link") or d.get("folder") or "")
        token = (d.get("token") or "").strip() or None
        if token and src["type"] not in REPO_SITES: raise ValueError("Access tokens are only for repositories.")
        if token and len(token) > 400: raise ValueError("That access token is too long.")
        return jsonify(check_for_store(src, token))
    except (ValueError, RuntimeError) as ex:
        return jsonify({"error": str(ex)}), 400
    except Exception as ex:
        return jsonify({"error": f"That didn't work: {ex}"}), 400

@app.route("/api/admin/v2/plugins/install", methods=["POST"])
def av2_plugins_install():
    d = _json()
    pv = _plugin_previews.get(str(d.get("preview") or ""))
    if not pv: return jsonify({"error": "Look the plugin up again: that was more than an hour ago, or the server restarted."}), 400
    if install_asks_password():
        ip = client_ip()
        if login_locked(ip): return jsonify({"error": LOCKED_MSG}), 429
        if not _admin_password_ok(d.get("password")):
            login_failed(ip, admin_name(), "plugin install")
            return jsonify({"error": "That isn't your admin password."}), 403
    pid = pv["info"].get("id") or "pypi:" + pv["src"].get("package", "")
    auto = bool(d["auto_update"]) if "auto_update" in d and pv["src"]["type"] != "upload" else None     # None: as it was
    try: start_plugin_job(pid, "install", admin_name(), preview=pv, auto_update=auto)
    except ValueError as ex: return jsonify({"error": str(ex)}), 409
    _plugin_previews.pop(str(d.get("preview")), None)
    activity("plugins", f"Installing {pv['info'].get('name')} from {source_label(pv['src'])}", admin_name())
    time.sleep(0.2)
    return jsonify(plugins_view())

@app.route("/api/admin/v2/plugins/catalogs", methods=["POST"])
def av2_plugins_catalogs():
    """Add a catalog ({url}), remove one ({url, remove}), or turn one on or off ({url, enabled}; the official one too)."""
    d = _json()
    url = str(d.get("url") or "").strip()
    if "enabled" in d:
        on = bool(d["enabled"])
        if d.get("discovered") or url == f"https://github.com/topics/{GITHUB_TOPIC}":
            cfg_save({"plugins_github_discovery": on})
            if on: refresh_github()
            name = None
        elif d.get("official") or (OFFICIAL_CATALOG and url == OFFICIAL_CATALOG):
            cfg_save({"plugins_official_catalog": on})
            if on: refresh_official()
            name = "Axdio's catalog"
        else:
            with _plugins_lock:
                st = plugins_state()
                c = next((c for c in st["catalogs"] if c["url"] == url), None)
                if not c: return jsonify({"error": "There's no catalog with that link."}), 404
                c["enabled"] = on
                plugins_save(st)
                name = c.get("name") or url
            if on: refresh_catalogs()
        activity("plugins", f"{'Turned on' if on else 'Turned off'} " + (f"the plugin catalog {name}" if name else "plugins found on GitHub"), admin_name())
        return jsonify(plugins_view() | {"store": store_view()})
    with _plugins_lock:
        st = plugins_state()
        if d.get("remove"):
            st["catalogs"] = [c for c in st["catalogs"] if c["url"] != url]
            plugins_save(st)
            activity("plugins", f"Removed the plugin catalog {url}", admin_name())
            return jsonify(plugins_view())
    try: cat = fetch_catalog(url)
    except (ValueError, RuntimeError) as ex: return jsonify({"error": str(ex)}), 400
    with _plugins_lock:
        st = plugins_state()
        st["catalogs"] = [c for c in st["catalogs"] if c["url"] != cat["url"]] + [cat]
        plugins_save(st)
    activity("plugins", f"Added the plugin catalog {cat['name']} ({cat['url']})", admin_name())
    return jsonify(plugins_view())

@app.route("/api/admin/v2/plugins/store")
def av2_plugins_store():
    return jsonify(store_view(refresh=request.args.get("refresh") == "1"))

@app.route("/api/admin/v2/plugins/store/image")
def av2_plugins_store_image():
    url = request.args.get("u", "")
    if not url or url not in _store_image_urls(): abort(404)
    got = store_image(url)
    if not got: abort(404)
    resp = Response(got[1], mimetype=got[0])
    resp.headers["Cache-Control"] = "private, max-age=86400"
    resp.headers["Content-Security-Policy"] = "default-src 'none'"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp

@app.route("/api/admin/v2/plugins/store/<key>/readme")
def av2_plugins_store_readme(key):
    e = next((e for e in store_entries() if e["key"] == key), None)
    if not e: return jsonify({"error": "That plugin isn't in the Store any more."}), 404
    try: return jsonify(store_readme(e))
    except (PluginSourceError, ValueError) as ex: return jsonify({"error": str(ex)}), 502

@app.route("/api/admin/v2/plugins/store/<key>/inspect", methods=["POST"])
def av2_plugins_store_inspect(key):
    """Download a plugin from the Store (its newest version, or {"version"}) and say what it is, like inspect: the
    download is checked against its catalog's checksum, and versions made for a newer Axdio aren't offered."""
    e = next((e for e in store_entries() if e["key"] == key), None)
    if not e: return jsonify({"error": "That plugin isn't in the Store any more."}), 404
    try:
        src, sha, want, store = store_download(e, str(_json().get("version") or "").strip())
        return jsonify(preview_plugin(src, sha256=sha, want=want, store=store))
    except (ValueError, RuntimeError) as ex:
        return jsonify({"error": str(ex)}), 400
    except Exception as ex:
        return jsonify({"error": f"That didn't work: {ex}"}), 400

@app.route("/api/admin/v2/plugins/<pid>", methods=["POST"])
def av2_plugin(pid):
    st = plugins_state()
    rec = st["plugins"].get(pid)
    if pid not in PLUGIN_CATALOG and not rec: return jsonify({"error": "There's no plugin by that name."}), 404
    d = _json()
    name = plugin_name(pid)
    if "auto_update" in d or "enabled" in d or "token" in d:
        with _plugins_lock:
            st = plugins_state()
            rec = st["plugins"].get(pid)
            if rec is None: return jsonify({"error": f"Install {name} first."}), 400
            if "auto_update" in d:
                rec["auto_update"] = bool(d["auto_update"])
                msg = f"{'Turned on' if d['auto_update'] else 'Turned off'} automatic updates for {name}"
            elif "enabled" in d:
                if not rec.get("kind"): return jsonify({"error": "Add-ons can't be turned off. Remove it instead."}), 400
                rec["enabled"] = bool(d["enabled"])
                msg = f"{'Turned on' if d['enabled'] else 'Turned off'} the {name} plugin"
            else:
                token = str(d.get("token") or "").strip()
                if (rec.get("source") or {}).get("type") not in (*REPO_SITES, "url"): return jsonify({"error": "Only plugins from a repository or a link use an access token."}), 400
                if len(token) > 400: return jsonify({"error": "That access token is too long."}), 400
                if token: rec["token"] = token
                else: rec.pop("token", None)
                msg = f"{'Saved an access token' if token else 'Removed the access token'} for {name}"
            plugins_save(st)
        if "enabled" in d: load_plugins()
        activity("plugins", msg, admin_name())
        return jsonify(plugins_view())
    action = d.get("action")
    if action not in ("install", "update", "reinstall", "remove", "rollback"): return jsonify({"error": "Choose install, update, reinstall, roll back or remove."}), 400
    try: start_plugin_job(pid, action, admin_name(), delete_data=bool(d.get("delete_data")))
    except ValueError as ex: return jsonify({"error": str(ex)}), 409
    time.sleep(0.2)
    return jsonify(plugins_view())

@app.route("/api/admin/plugins/<pid>/<path:sub>", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def plugin_admin_route(pid, sub):
    """Admin routes that plugins add (every /api/admin/ path needs an admin session)."""
    fn, _, kw = _match_route(pid, "admin", request.method, sub)
    if not fn: return jsonify({"error": f"{plugin_name(pid)} isn't installed, or doesn't do that."}), 404
    return _call_plugin(pid, fn, kw)

@app.route("/api/plugins/<pid>/<path:sub>", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def plugin_app_route(pid, sub):
    """Routes plugins add for the player and anything else (access "user" or "public")."""
    fn, access, kw = _match_route(pid, "app", request.method, sub)
    if not fn: return jsonify({"error": f"{plugin_name(pid)} isn't installed, or doesn't do that."}), 404
    if access == "user" and not get_current_user(): return jsonify({"error": "Sign in first.", "login_required": True}), 401
    return _call_plugin(pid, fn, kw)

@app.route("/api/plugin-store/<pid>", methods=["GET"])
@app.route("/api/plugin-store/<pid>/<key>", methods=["GET", "PUT", "DELETE"])
def plugin_store_route(pid, key=None):
    """What a plugin's player script saves for the signed-in listener (Axdio.store), so it follows them to any device."""
    user = get_current_user()
    if not user: return jsonify({"error": "Sign in first.", "login_required": True}), 401
    if pid not in _plugin_loaded: return jsonify({"error": "That plugin isn't installed."}), 404
    if key is None:
        with _db_lock: rows = db().execute("SELECT key, value FROM plugin_store WHERE plugin = ? AND user = ?", (pid, user)).fetchall()
        return jsonify({k: json.loads(v) for k, v in rows})
    if request.method == "GET":
        with _db_lock: row = db().execute("SELECT value FROM plugin_store WHERE plugin = ? AND user = ? AND key = ?", (pid, user, key)).fetchone()
        return jsonify({"key": key, "value": json.loads(row[0]) if row else None})
    if request.method == "DELETE":
        with _db_lock: db().execute("DELETE FROM plugin_store WHERE plugin = ? AND user = ? AND key = ?", (pid, user, key))
        return jsonify({"ok": True})
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or "value" not in body: return jsonify({"error": "Send {\"value\": …}."}), 400
    try: _store_put(pid, user, key, body["value"])
    except ValueError as ex: return jsonify({"error": str(ex)}), 400
    return jsonify({"ok": True})

@app.route("/plugins/<pid>/", defaults={"name": ""}, methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
@app.route("/plugins/<pid>/<path:name>", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def plugin_file(pid, name):
    """A plugin's own pages (api.web), and the files in its static/ folder (scripts, styles, images)."""
    if SAFE_MODE or pid not in _plugin_loaded: abort(404)
    fn, access, kw = _match_route(pid, "web", request.method, name)
    if fn:
        if access == "admin" and not session.get("is_admin"): abort(404)
        if access == "user" and not get_current_user(): return redirect("/?next=" + urllib.parse.quote(request.full_path.rstrip("?")))
        return _call_plugin(pid, fn, kw)
    if request.method != "GET" or not name: abort(404)
    base = plugin_static_dir(pid)
    if base is None: abort(404)
    base = base.resolve()
    f = (base / name).resolve()
    if base not in f.parents or not f.is_file(): abort(404)
    rel = f.relative_to(base).as_posix()
    if (rel.startswith("admin/") or rel in _admin_only_files(pid)) and not session.get("is_admin"): abort(404)
    r = send_file(str(f), max_age=0, conditional=True)
    r.headers["Cache-Control"] = "no-cache"
    return r

@app.route("/admin/plugins/<pid>/<path:name>")
def plugin_admin_file(pid, name):
    """Scripts for the admin pages that plugins add, from their static/ folder."""
    if not session.get("is_admin") or pid not in _plugin_loaded: abort(404)
    base = plugin_static_dir(pid)
    if base is None: abort(404)
    base = base.resolve()
    f = (base / name).resolve()
    if base not in f.parents or not f.is_file(): abort(404)
    r = send_file(str(f), max_age=0)
    r.headers["Cache-Control"] = "no-cache"
    return r

# ============================================================
# UPDATES
# ============================================================
# New versions are published as images (ghcr.io/xo907/axdio). The admin panel shows what's new and, when the container
# can reach Docker (the socket mounted in docker-compose.yml), updates in place: the new image is pulled, and a short-
# lived helper container stops this one, recreates it from the new image with the same settings (ports, folders,
# environment, networks, restart policy) and waits for it to report healthy. If it doesn't, the old container comes back.
import http.client, socket as _socket

UPDATE_IMAGE = os.environ.get("AXDIO_UPDATE_IMAGE", "ghcr.io/xo907/axdio").rstrip("/")
UPDATE_FILE = CONFIG_DIR / "update.json"
DOCKER_SOCK = "/var/run/docker.sock"
_update_lock = threading.Lock()
_update_job = {"state": "idle", "message": "", "log": collections.deque(maxlen=80)}
_update_cache = {"checked": 0, "latest": None, "versions": [], "error": "", "notes": {}}


class _DockerConnection(http.client.HTTPConnection):
    def __init__(self, timeout=60):
        super().__init__("docker", timeout=timeout)

    def connect(self):
        self.sock = _socket.socket(_socket.AF_UNIX, _socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(DOCKER_SOCK)


def docker_api(method, path, body=None, timeout=60, lines=None):
    """(status, decoded JSON or text) from the Docker Engine API. `lines(obj)` receives streamed JSON lines."""
    conn = _DockerConnection(timeout)
    try:
        data = json.dumps(body).encode() if body is not None else None
        conn.request(method, path, body=data, headers={"Content-Type": "application/json"} if data else {})
        r = conn.getresponse()
        if lines:
            buf = b""
            while True:
                chunk = r.read1(65536) if hasattr(r, "read1") else r.read(65536)
                if not chunk: break
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    try: lines(json.loads(line))
                    except ValueError: pass
            return r.status, None
        raw = r.read()
        try: return r.status, json.loads(raw) if raw else None
        except ValueError: return r.status, raw.decode("utf-8", "replace")
    finally:
        conn.close()


def self_container_id():
    try:
        m = re.search(r"/containers/([0-9a-f]{64})/", Path("/proc/self/mountinfo").read_text())
        if m: return m.group(1)
    except OSError: pass
    return _socket.gethostname()


def _split_ref(ref):
    """'ghcr.io/xo907/axdio:2.4' -> ('ghcr.io/xo907/axdio', '2.4'); digests and missing tags count as 'latest'."""
    ref = str(ref or "").split("@", 1)[0]
    name, _, tag = ref.rpartition(":") if ":" in ref.rsplit("/", 1)[-1] else (ref, "", "")
    return name, tag or "latest"


def update_setup():
    """Can this server update itself, and if not, why not?"""
    out = {"socket": os.path.exists(DOCKER_SOCK), "can_update": False, "reason": "", "image": "", "dev": False}
    if not out["socket"]:
        out["reason"] = "no-socket"
        return out
    try:
        st, me = docker_api("GET", f"/containers/{self_container_id()}/json", timeout=10)
    except PermissionError:
        out["reason"] = "no-permission"
        return out
    except OSError as ex:
        out.update(reason="no-docker", detail=str(ex))
        return out
    if st != 200 or not isinstance(me, dict):
        out.update(reason="not-found")
        return out
    ref = me["Config"].get("Image") or ""
    name, tag = _split_ref(ref)
    dev = [m.get("Destination") for m in me.get("Mounts") or [] if m.get("Destination") in ("/app/server.py", "/app/web")]
    out.update(image=ref, container=me.get("Name", "").lstrip("/"), container_id=me["Id"], tag=tag, dev=bool(dev))
    if name != UPDATE_IMAGE: out["reason"] = "other-image"
    elif dev: out["reason"] = "dev"
    elif not any(m.get("Destination") == "/app/config" for m in me.get("Mounts") or []): out["reason"] = "no-config-volume"
    else: out["can_update"] = True
    return out


def _registry_versions():
    """Version tags published for the image (e.g. 2.4.0)."""
    url = os.environ.get("AXDIO_UPDATE_TAGS_URL")
    if not url:
        host, _, repo = UPDATE_IMAGE.partition("/")
        token = json.loads(urllib.request.urlopen(urllib.request.Request(
            f"https://{host}/token?scope=repository:{repo}:pull", headers={"User-Agent": f"Axdio/{AXDIO_VERSION}"}), timeout=15).read())
        url = f"https://{host}/v2/{repo}/tags/list"
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token.get('token', '')}", "User-Agent": f"Axdio/{AXDIO_VERSION}"})
    else:
        req = urllib.request.Request(url, headers={"User-Agent": f"Axdio/{AXDIO_VERSION}"})
    tags = json.loads(urllib.request.urlopen(req, timeout=15).read()).get("tags") or []
    return sorted({t for t in tags if re.fullmatch(r"\d+\.\d+\.\d+", t)}, key=_vtuple)


def release_notes(version):
    """The changelog section of a version, from its tag on GitHub."""
    if version in _update_cache["notes"]: return _update_cache["notes"][version]
    notes = ""
    m = re.fullmatch(r"ghcr\.io/([^/]+)/([^/:]+)", UPDATE_IMAGE)
    if m:
        try:
            text = urllib.request.urlopen(urllib.request.Request(
                f"https://raw.githubusercontent.com/{m.group(1)}/{m.group(2)}/v{version}/CHANGELOG.md",
                headers={"User-Agent": f"Axdio/{AXDIO_VERSION}"}), timeout=15).read().decode("utf-8", "replace")
            sec = re.search(r"(?ms)^## %s\s*$(.*?)(?=^## |\Z)" % re.escape(version), text)
            notes = sec.group(1).strip() if sec else ""
        except Exception:
            notes = ""
    _update_cache["notes"][version] = notes
    return notes


def check_for_update(force=False):
    if not force and time.time() - _update_cache["checked"] < 3600 and _update_cache["latest"]: return _update_cache
    try:
        versions = _registry_versions()
        _update_cache.update(versions=versions, latest=versions[-1] if versions else None, error="", checked=time.time())
    except Exception as ex:
        _update_cache.update(error=f"Couldn't check for updates: {ex}", checked=time.time())
    latest = _update_cache["latest"]
    if latest and _vtuple(latest) > _vtuple(AXDIO_VERSION):
        seen = _load_json_file(UPDATE_FILE, {}).get("announced")
        if seen != latest:
            _update_state(announced=latest)
            activity("updates", f"Axdio {latest} is available (this server runs {AXDIO_VERSION})", None)
            try: send_discord_notification("Update available", f"Axdio **{latest}** is available. This server runs {AXDIO_VERSION}. Open the admin panel's Updates page to install it.")
            except Exception: pass
    return _update_cache


def _update_state(**kw):
    st = _load_json_file(UPDATE_FILE, {})
    st.update(kw)
    _save_json_file(UPDATE_FILE, st)
    return st


def _ulog(msg):
    _update_job["log"].append(f"{time.strftime('%H:%M:%S')} {msg}")
    _update_job["message"] = msg


def update_available():
    latest = _update_cache.get("latest")
    return bool(latest and _vtuple(latest) > _vtuple(AXDIO_VERSION))


def update_view():
    setup = update_setup()
    latest = _update_cache.get("latest")
    newer = [v for v in _update_cache.get("versions") or [] if _vtuple(v) > _vtuple(AXDIO_VERSION)]
    st = _load_json_file(UPDATE_FILE, {})
    return {"current": AXDIO_VERSION, "latest": latest, "available": update_available(), "checked": _update_cache.get("checked"),
            "error": _update_cache.get("error"), "notes": [{"version": v, "notes": release_notes(v)} for v in reversed(newer[-5:])],
            "setup": setup, "image": UPDATE_IMAGE, "job": {"state": _update_job["state"], "message": _update_job["message"], "log": list(_update_job["log"])},
            "last": {k: st.get(k) for k in ("state", "from", "to", "at", "message") if st.get(k)}}


def _config_source(me):
    for m in me.get("Mounts") or []:
        if m.get("Destination") == "/app/config":
            return m.get("Name") if m.get("Type") == "volume" else m.get("Source")
    return None


def _run_update(who):
    try:
        setup = update_setup()
        if not setup["can_update"]: raise RuntimeError("This server can't update itself (see the Updates page).")
        check_for_update(force=True)
        target = _update_cache.get("latest")
        if not target or _vtuple(target) <= _vtuple(AXDIO_VERSION): raise RuntimeError("Already up to date.")
        name, tag = _split_ref(setup["image"])
        # 'latest' follows the newest release; a pinned version tag moves to the new version.
        new_tag = tag if tag == "latest" else target
        new_ref = f"{UPDATE_IMAGE}:{new_tag}"
        st, me = docker_api("GET", f"/containers/{setup['container_id']}/json")
        # The running image's defaults, read now: once the tag moves to the new image, Docker may forget the old one.
        s, old_img = docker_api("GET", f"/images/{me['Image']}/json")
        old_base = (old_img or {}).get("Config") or {} if s == 200 else {}
        if not os.environ.get("AXDIO_UPDATE_NO_PULL"):
            _ulog(f"Downloading {new_ref}…")
            layers = {}
            def progress(obj):
                if obj.get("error"): raise RuntimeError(obj["error"])
                if obj.get("id") and obj.get("status"): layers[obj["id"]] = obj["status"]
                if obj.get("status", "").startswith(("Digest", "Status")): _ulog(obj["status"])
            s, _ = docker_api("POST", f"/images/create?fromImage={urllib.parse.quote(UPDATE_IMAGE)}&tag={urllib.parse.quote(new_tag)}", timeout=1800, lines=progress)
            if s != 200: raise RuntimeError(f"Docker couldn't download the image (HTTP {s}).")
        s, img = docker_api("GET", f"/images/{urllib.parse.quote(new_ref, safe='')}/json")
        if s != 200: raise RuntimeError(f"The image {new_ref} isn't there after downloading.")
        if img["Id"] == me["Image"]: raise RuntimeError("The downloaded image is the one already running.")
        version = ((img.get("Config") or {}).get("Labels") or {}).get("org.opencontainers.image.version") or target
        cfg_src = _config_source(me)
        sock_src = next((m.get("Source") for m in me.get("Mounts") or [] if m.get("Destination") == DOCKER_SOCK), DOCKER_SOCK)
        _update_state(state="restarting", **{"from": AXDIO_VERSION, "to": version, "at": time.time(), "message": "Restarting with the new version…",
                                             "by": who, "container": setup["container"], "old_image": me["Image"], "finished": None, "reported": None, "steps": []})
        activity("updates", f"Updating Axdio from {AXDIO_VERSION} to {version}", who, "warn")
        _ulog(f"Restarting with Axdio {version}. The server is back in about a minute.")
        # The helper runs from the new image (it's certain to exist); it only needs Python's standard library.
        helper = {"Image": img["Id"], "Entrypoint": ["python", "-c", UPDATER_SCRIPT], "Cmd": [], "User": "0:0",
                  "Env": [f"TARGET={me['Id']}", f"NEW_IMAGE={new_ref}", "STATE=/cfg/update.json", f"WANT_VERSION={version}",
                          "OLD_BASE=" + json.dumps({k: old_base.get(k) for k in ("Env", "Labels", "Cmd", "Entrypoint", "WorkingDir", "User", "Healthcheck",
                                                                                "ExposedPorts", "Volumes", "StopSignal", "Shell", "OnBuild")})],
                  "Labels": {"axdio.role": "updater"},
                  "HostConfig": {"Binds": [f"{sock_src}:/var/run/docker.sock", f"{cfg_src}:/cfg"], "AutoRemove": True, "NetworkMode": "none"}}
        s, made = docker_api("POST", f"/containers/create?name=axdio-updater-{uuid.uuid4().hex[:8]}", helper)
        if s != 201: raise RuntimeError(f"Couldn't start the update helper: {made}")
        s, _ = docker_api("POST", f"/containers/{made['Id']}/start")
        if s not in (204, 304): raise RuntimeError(f"Couldn't start the update helper (HTTP {s}).")
        _update_job["state"] = "restarting"
    except Exception as ex:
        _update_job["state"] = "error"
        _ulog(f"Update failed: {ex}")
        _update_state(state="failed", message=str(ex), at=time.time())
        activity("updates", f"Update failed: {ex}", who, "error")


def start_update(who=None):
    with _update_lock:
        if _update_job["state"] in ("running", "restarting"): raise ValueError("An update is already running.")
        if plugins_busy(): raise ValueError("A download or repair is running. Try again when it's finished.")
        _update_job.update(state="running", message="Starting…")
        _update_job["log"].clear()
    threading.Thread(target=_run_update, args=(who,), daemon=True, name="update").start()


def update_boot_check():
    """After a restart: record how an update went."""
    st = _load_json_file(UPDATE_FILE, {})
    if st.get("state") in ("restarting", "done") and st.get("to") == AXDIO_VERSION and st.get("finished") is None:
        _update_state(state="done", finished=time.time(), message=f"Updated from {st.get('from')} to {AXDIO_VERSION}")
        activity("updates", f"Updated Axdio from {st.get('from')} to {AXDIO_VERSION}", st.get("by"))
        # The previous image is no longer needed once nothing uses it and no tag points at it.
        try:
            s, img = docker_api("GET", f"/images/{st.get('old_image')}/json", timeout=10)
            if s == 200 and not [t for t in img.get("RepoTags") or [] if t != "<none>:<none>"]:
                docker_api("DELETE", f"/images/{st['old_image']}", timeout=60)
        except Exception: pass
    elif st.get("state") == "failed" and st.get("to") and st.get("to") != AXDIO_VERSION and not st.get("reported"):
        _update_state(reported=True)
        activity("updates", f"The update to {st.get('to')} didn't start properly, so {AXDIO_VERSION} came back: {st.get('message')}", None, "error")


def updates_loop():
    time.sleep(60)
    update_boot_check()
    while True:
        try:
            c = cfg()
            if c.get("updates_check", True):
                check_for_update()
                hour = int(c.get("updates_hour", 4))
                if (c.get("updates_auto") and update_available() and time.localtime().tm_hour == hour and _update_job["state"] in ("idle", "error")
                        and not plugins_busy() and update_setup()["can_update"]):
                    last = _load_json_file(UPDATE_FILE, {})
                    if not (last.get("state") == "failed" and last.get("to") == _update_cache.get("latest")):   # don't retry a failed version
                        start_update(None)
        except Exception as ex:
            print(f"[ERROR] Update check: {ex}")
        time.sleep(900)


@app.route("/api/admin/v2/updates")
def av2_updates():
    if request.args.get("check"): check_for_update(force=True)
    elif not _update_cache["checked"]: check_for_update()
    return jsonify(update_view())


@app.route("/api/admin/v2/updates/install", methods=["POST"])
def av2_updates_install():
    try: start_update(admin_name())
    except ValueError as ex: return jsonify({"error": str(ex)}), 409
    time.sleep(0.3)
    return jsonify(update_view())


# The helper that swaps the container. It runs in its own short-lived container (from the current image), so it keeps
# going while this server stops. Standard library only.
UPDATER_SCRIPT = r'''
import http.client, json, os, socket, time, urllib.parse
T, NEW, STATE = os.environ["TARGET"], os.environ["NEW_IMAGE"], os.environ["STATE"]

class C(http.client.HTTPConnection):
    def __init__(self): super().__init__("docker", timeout=120)
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); self.sock.settimeout(120); self.sock.connect("/var/run/docker.sock")

def api(method, path, body=None):
    c = C()
    try:
        c.request(method, path, body=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"})
        r = c.getresponse(); raw = r.read()
        try: return r.status, json.loads(raw) if raw else None
        except ValueError: return r.status, raw.decode("utf-8", "replace")
    finally: c.close()

def note(**kw):
    try: st = json.load(open(STATE))
    except Exception: st = {}
    st.update(kw); st.setdefault("steps", []).append(time.strftime("%H:%M:%S ") + kw.get("message", ""))
    tmp = STATE + ".tmp"
    with open(tmp, "w") as f: json.dump(st, f, indent=1)
    try:
        d = os.stat(os.path.dirname(STATE)); os.chown(tmp, d.st_uid, d.st_gid)
    except OSError: pass
    os.replace(tmp, STATE)

s, old = api("GET", f"/containers/{T}/json")
name = old["Name"].lstrip("/")
s, new_img = api("GET", f"/images/{urllib.parse.quote(NEW, safe='')}/json")
new_base = (new_img or {}).get("Config") or {}
base = json.loads(os.environ.get("OLD_BASE") or "{}")
if not base.get("Env"):
    # The old image's defaults are unknown: its system variables give way to the new image's; everything else stays.
    system = {e.split("=", 1)[0] for e in new_base.get("Env") or []} & {"PATH", "LANG", "GPG_KEY", "PYTHON_VERSION", "PYTHON_SHA256",
              "PYTHONDONTWRITEBYTECODE", "PYTHONUNBUFFERED", "PIP_NO_CACHE_DIR", "PIP_DISABLE_PIP_VERSION_CHECK"}
    base = dict(new_base, Env=[e for e in old["Config"].get("Env") or [] if e.split("=", 1)[0] in system])
cfg = dict(old["Config"])
# What the old image set by default gives way to the new image's defaults.
cfg["Env"] = [e for e in cfg.get("Env") or [] if e not in (base.get("Env") or [])]
cfg["Labels"] = {k: v for k, v in (cfg.get("Labels") or {}).items() if (base.get("Labels") or {}).get(k) != v}
for key in ("Cmd", "Entrypoint", "WorkingDir", "User", "Healthcheck", "ExposedPorts", "Volumes", "StopSignal", "Shell", "OnBuild"):
    if cfg.get(key) == base.get(key): cfg.pop(key, None)
if cfg.get("Hostname") == old["Id"][:12]: cfg.pop("Hostname", None)
cfg.pop("Domainname", None) if not cfg.get("Domainname") else None
cfg["Image"] = NEW
host = old["HostConfig"]
mode = host.get("NetworkMode") or ""
body = dict(cfg, HostConfig=host)
if mode not in ("host", "none") and not mode.startswith("container:"):
    eps = {}
    for net, ep in (old["NetworkSettings"].get("Networks") or {}).items():
        eps[net] = {"Aliases": [a for a in ep.get("Aliases") or [] if a != old["Id"][:12]] or None, "IPAMConfig": ep.get("IPAMConfig"),
                    "Links": ep.get("Links"), "DriverOpts": ep.get("DriverOpts")}
    body["NetworkingConfig"] = {"EndpointsConfig": eps}

def restore(why):
    note(state="failed", message=f"{why} Putting the previous version back.")
    api("POST", f"/containers/{T}/rename?name={urllib.parse.quote(name)}")
    s, _ = api("POST", f"/containers/{T}/start")
    note(state="failed", message=f"{why} The previous version is running again." if s in (204, 304) else f"{why} Starting the previous version failed too (HTTP {s}): start the '{name}' container by hand.")

note(state="restarting", message=f"Stopping {name}")
api("POST", f"/containers/{T}/rename?name={urllib.parse.quote(name + '-axdio-old')}")
api("POST", f"/containers/{T}/stop?t=30")
s, made = api("POST", f"/containers/create?name={urllib.parse.quote(name)}", body)
if s != 201:
    restore(f"Docker didn't create the new container (HTTP {s}: {str(made)[:200]}).")
    raise SystemExit(1)
new = made["Id"]
note(message=f"Starting the new version ({NEW})")
s, _ = api("POST", f"/containers/{new}/start")
ok, why, t0 = False, "", time.time()
while time.time() - t0 < 300 and s in (204, 304):
    time.sleep(3)
    s2, info = api("GET", f"/containers/{new}/json")
    state = (info or {}).get("State") or {}
    health = (state.get("Health") or {}).get("Status")
    if state.get("Status") in ("exited", "dead") or state.get("Restarting"):
        why = f"The new version stopped (exit code {state.get('ExitCode')})."; break
    if health == "healthy" or (health is None and state.get("Running") and time.time() - t0 > 30):
        ok = True; break
    if health == "unhealthy":
        why = "The new version started but doesn't answer."; break
else:
    why = why or ("The new version didn't start." if s not in (204, 304) else "The new version didn't become ready within 5 minutes.")
if ok:
    api("DELETE", f"/containers/{T}")
    note(state="done", message="The new version is running.")
else:
    s3, logs = api("GET", f"/containers/{new}/logs?stdout=1&stderr=1&tail=20")
    api("POST", f"/containers/{new}/stop?t=10")
    api("DELETE", f"/containers/{new}?force=1")
    note(new_logs=str(logs)[-2000:] if logs else "")
    restore(why)
'''

# ============================================================
# LISTENING PARTIES
# ============================================================
# People on this server listen together, in sync: one shared queue, everyone hearing the same moment of the same
# song. The server keeps the party's clock (what's playing, from where, since when) and advances the queue when a song
# ends; the apps play along and correct their drift continuously. Parties live in memory and end when everyone leaves.
# Updates reach members by long polling: a request waits until something changes, so a skip or a reaction arrives
# at once. Party chat is plain text (not end-to-end encrypted) and disappears with the party.
PARTY_REACTIONS = ["🔥", "❤️", "😂", "🎉", "👏", "🙌", "😭", "🤯", "💃", "🎶"]
PARTY_MAX_MEMBERS = 50
_parties = {}             # id -> party
_party_by_code = {}       # join code -> id
_party_of = {}            # username -> party id
_party_cv = threading.Condition(threading.RLock())

def party_on(): return bool(cfg().get("feature_party", True))
def party_ext_on(): return bool(cfg().get("party_external", True))

# External songs (a library source's, "@<source>/<id>") play in parties too: whoever adds one must be allowed to use
# the source, and then everyone in the party hears it, like a shared link (the source's public() is asked when it has
# one). What the apps show of them (title, artists, artwork the server signed) is kept with the party, in p["items"].
def _party_ext_item(rel, it, usable):
    """An External song as the party keeps it, or None. `usable` remembers source_usable() per source for this request."""
    src, iid = source_of(rel)
    if not src or not SOURCE_ITEM_RE.fullmatch(iid or ""): return None
    if src["id"] not in usable: usable[src["id"]] = source_usable(src)
    if not usable[src["id"]][0]: return None
    it = it if isinstance(it, dict) else {}
    keep = {k: str(it[k])[:300] for k in ("title", "album", "album_id", "artist_id", "track", "year") if isinstance(it.get(k), (str, int)) and not isinstance(it.get(k), bool)}
    dur = it.get("duration")
    if isinstance(dur, (int, float)) and not isinstance(dur, bool) and 0 < dur < 86400: keep["duration"] = float(dur)
    arts = it.get("artists") if isinstance(it.get("artists"), list) else []
    out = _source_item(src, "song", dict(keep, id=iid, artists=[str(a)[:200] for a in arts[:10] if isinstance(a, str)]))
    if not out: return None
    cover = it.get("cover")
    if isinstance(cover, str) and cover.startswith(f"/api/sources/{src['id']}/art?") and len(cover) < 3000:
        q = urllib.parse.parse_qs(cover.split("?", 1)[1])
        u, sig = (q.get("u") or [""])[0], (q.get("s") or [""])[0]
        if u and sig and hmac.compare_digest(sig, _art_sig(src["id"], u)):
            out["cover"] = f"/api/sources/{src['id']}/art?" + urllib.parse.urlencode({"u": u, "s": sig})
    return out


def party_hears(rel, user=None):
    """Whether a listener hears an External song because it's in their party (playing, coming up or played lately)."""
    src, _ = source_of(rel)
    u = user or get_current_user()
    if not u or not src or not party_on() or not party_ext_on() or not cfg().get(source_setting(src["id"])): return False
    with _party_cv:
        p = _parties.get(_party_of.get(u) or "")
        if not p or rel not in p.get("items", {}): return False
    return _party_src_public(src)


def party_sees_art(src, user=None):
    """Whether a listener's party has songs of this source (so they see the artwork the server signed for them)."""
    u = user or get_current_user()
    if not u or not src or not party_on() or not party_ext_on() or not cfg().get(source_setting(src["id"])): return False
    with _party_cv:
        p = _parties.get(_party_of.get(u) or "")
        if not p or not any(r.startswith(f"@{src['id']}/") for r in p.get("items", {})): return False
    return _party_src_public(src)


def _party_src_public(src):
    fn = src.get("public")
    if not fn: return True
    try: r = fn()
    except Exception: return False
    return bool(r if isinstance(r, bool) else (r and r[0]))


def _party_code():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"            # no 0/O, 1/I
    while True:
        c = "".join(secrets.choice(alphabet) for _ in range(6))
        if c not in _party_by_code: return c


def _party_dur(rel, p=None):
    it = (p or {}).get("items", {}).get(rel) if rel else None
    if it: return float(it.get("duration") or 0)
    e = library_entry(rel) if rel else None
    return float((e or {}).get("duration") or 0)


def _party_pos(p, t=None):
    st = p["state"]
    if not st["rel"]: return 0.0
    pos = st["pos"] + ((t or time.time()) - st["at"] if st["playing"] else 0)
    return max(0.0, min(pos, st["dur"])) if st["dur"] else max(0.0, pos)


def _party_changed(p):
    p["rev"] += 1
    _party_cv.notify_all()


def _party_event(p, kind, user=None, **kw):
    p["feed"].append(dict(kw, id=uuid.uuid4().hex[:10], kind=kind, user=user, at=time.time()))


def _party_start(p, item):
    """Play a queue item now (from its start)."""
    st = p["state"]
    if st["rel"]: p["played"].append({"id": st["item"], "r": st["rel"], "by": st.get("by")})
    del p["played"][:-50]
    p["state"] = {"rel": item["r"], "item": item["id"], "by": item.get("by"), "playing": True, "pos": 0.0, "at": time.time(), "dur": _party_dur(item["r"], p)}


def _party_next(p, auto=False):
    if p["queue"]:
        _party_start(p, p["queue"].pop(0))
    else:
        st = p["state"]
        st.update(pos=_party_pos(p), at=time.time(), playing=False)
        if auto: _party_event(p, "system", text="That was the last song in the queue. Add more to keep the party going.")


def _party_tick(p):
    """Advance when the song has played to its end (the server knows every song's length)."""
    st = p["state"]
    if st["playing"] and st["dur"] and time.time() - st["at"] + st["pos"] >= st["dur"] - 0.15:
        _party_next(p, auto=True)
        _party_changed(p)
    now = time.time()
    gone = [u for u, m in p["members"].items() if now - m["seen"] > 75]     # closed the app without leaving
    for u in gone: _party_leave(p, u, quiet=True)


def _party_leave(p, u, quiet=False):
    if u not in p["members"]: return
    del p["members"][u]
    _party_of.pop(u, None)
    if not p["members"]:
        _party_end(p)
        return
    if p["host"] == u:
        p["host"] = min(p["members"], key=lambda x: p["members"][x]["joined"])
        _party_event(p, "system", text=f"{_party_name(p['host'])} is the host now.")
    if not quiet: _party_event(p, "leave", u)
    _party_changed(p)


def _party_end(p):
    p["ended"] = True
    for u in list(p["members"]): _party_of.pop(u, None)
    _parties.pop(p["id"], None)
    _party_by_code.pop(p["code"], None)
    _party_changed(p)


def _party_name(u):
    rec = users_data.get(u) or {}
    return rec.get("display_name") or u


def party_view(p, me):
    host = p["host"] == me
    return {"id": p["id"], "code": p["code"], "name": p["name"], "host": p["host"], "me": me, "rev": p["rev"], "now": time.time(),
            "ended": p.get("ended", False), "visible": p["visible"],
            "perm": dict(p["perm"]), "can_control": host or p["perm"]["control"], "can_add": host or p["perm"]["add"], "is_host": host,
            "members": [dict(user_card(u), host=u == p["host"], joined=m["joined"], keys=e2ee_public(users_data.get(u) or {}))
                        for u, m in sorted(p["members"].items(), key=lambda x: x[1]["joined"])],
            # Party chat is end-to-end encrypted: the chat key, sealed for each member's private-message key.
            "keyv": p.get("keyv", 0), "my_wrap": (p.get("wraps") or {}).get(p.get("keyv", 0), {}).get(me),
            "wrapped": sorted((p.get("wraps") or {}).get(p.get("keyv", 0), {})),
            "state": dict(p["state"], pos=_party_pos(p), at=time.time()),
            "queue": p["queue"][:200], "queue_len": len(p["queue"]), "feed": list(p["feed"]), "reactions": PARTY_REACTIONS,
            # The External songs among them, as the apps show them.
            "items": {r: p["items"][r] for r in [p["state"]["rel"]] + [q["r"] for q in p["queue"][:200]] + [f.get("rel") for f in p["feed"]] if r in p.get("items", {})}}


def _party_for(pid, u):
    p = _parties.get(pid)
    if not p or u not in p["members"]: abort(Response(json.dumps({"error": "You're not in this party (it may have ended).", "gone": True}), 410, mimetype="application/json"))
    p["members"][u]["seen"] = time.time()
    return p


def _party_join(p, u):
    old = _party_of.get(u)
    if old and old != p["id"] and old in _parties: _party_leave(_parties[old], u)
    if u not in p["members"]:
        if len(p["members"]) >= PARTY_MAX_MEMBERS: raise ValueError("This party is full.")
        p["members"][u] = {"joined": time.time(), "seen": time.time()}
        _party_event(p, "join", u)
    _party_of[u] = p["id"]
    _party_changed(p)


def _party_visible_to(p, u):
    """Friends of anyone in a visible party can see it and join."""
    if not p["visible"] or not social_on(): return False
    mine = set(social_rec(users_data.get(u) or {}).get("friends") or [])
    return bool(mine & set(p["members"]))


def party_badge(friend, viewer):
    """The party a friend is in, if the viewer may join it (for Friend Activity)."""
    p = _parties.get(_party_of.get(friend) or "")
    if not p or not _party_visible_to(p, viewer): return None
    return {"id": p["id"], "code": p["code"], "name": p["name"], "members": len(p["members"])}


def _party_rels(values, p=None, items=None):
    """The songs of a list that can play in the party: the library's, and External songs (with what the apps sent
    about them in `items`) when the admin allows them in parties and the one adding them may use their source.
    Returns (paths, why the others can't play, or "")."""
    out, why, usable = [], "", {}
    items = items if isinstance(items, dict) else {}
    for r in values if isinstance(values, list) else []:
        r = str(r or "")[:400]
        if not r: continue
        if is_source_path(r):
            if not party_ext_on():
                why = "External music can't be played in listening parties on this server."
                continue
            it = (p or {}).get("items", {}).get(r) or _party_ext_item(r, items.get(r), usable)
            if not it:
                src, _ = source_of(r)
                why = (usable.get(src["id"]) or (False, ""))[1] if src else "That isn't available."
                why = why or "That song isn't available."
                continue
            if p is not None: p.setdefault("items", {})[r] = it
            out.append(r)
        elif library_entry(r) is not None: out.append(r)
        if len(out) >= 500: break
    return out, why


def _party_tidy(p):
    """Forget the External songs the party doesn't have any more."""
    have = {p["state"]["rel"]} | {q["r"] for q in p["queue"]} | {x["r"] for x in p["played"]} | {f.get("rel") for f in p["feed"]}
    p["items"] = {r: it for r, it in p.get("items", {}).items() if r in have}


@app.route("/api/party", methods=["GET", "POST"])
def party_home():
    u = _me()
    with _party_cv:
        if request.method == "POST":
            d = _json()
            name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:60] or f"{_party_name(u)}'s party"
            pid = "pty_" + secrets.token_urlsafe(9)
            p = {"id": pid, "code": _party_code(), "name": name, "host": u, "created": time.time(), "members": {}, "rev": 0, "keyv": 0, "wraps": {},
                 "perm": {"add": True, "control": False}, "visible": True, "queue": [], "played": [], "items": {},
                 "feed": collections.deque(maxlen=80), "ended": False,
                 "state": {"rel": None, "item": None, "by": None, "playing": False, "pos": 0.0, "at": time.time(), "dur": 0.0}}
            _parties[pid] = p
            _party_by_code[p["code"]] = pid
            _party_join(p, u)
            # Start with what the host is playing, if anything.
            rels, _ = _party_rels(d.get("queue") or [], p, d.get("items"))
            if rels:
                p["queue"] = [{"id": uuid.uuid4().hex[:8], "r": r, "by": u} for r in rels]
                _party_start(p, p["queue"].pop(0))
                if d.get("pos"): p["state"]["pos"] = max(0.0, float(d["pos"]))
            activity("party", f"Started a listening party ({name})", u)
            events_add(u, "party_host", pid)
            return jsonify(party_view(p, u))
        mine = _parties.get(_party_of.get(u) or "")
        live = [{"id": p["id"], "code": p["code"], "name": p["name"], "host": user_card(p["host"]), "members": len(p["members"]),
                 "now": {"rel": p["state"]["rel"], "playing": p["state"]["playing"]}}
                for p in _parties.values() if p is not mine and _party_visible_to(p, u)]
        return jsonify({"party": party_view(mine, u) if mine else None, "live": live, "reactions": PARTY_REACTIONS})


@app.route("/api/party/join", methods=["POST"])
def party_join():
    u = _me()
    d = _json()
    code = re.sub(r"[^A-Z0-9]", "", str(d.get("code") or "").upper())
    with _party_cv:
        p = _parties.get(_party_by_code.get(code, "")) or _parties.get(str(d.get("id") or ""))
        if p and d.get("id") and not code and not _party_visible_to(p, u) and u not in p["members"]: p = None
        if not p: return jsonify({"error": "There's no live party with that code."}), 404
        try: _party_join(p, u)
        except ValueError as ex: return jsonify({"error": str(ex)}), 409
        events_add(u, "party_join", p["id"])
        return jsonify(party_view(p, u))


@app.route("/api/party/<pid>/wait")
def party_wait(pid):
    """Long poll: answers as soon as the party changes (or after 25 s with no change)."""
    u = _me()
    since = request.args.get("rev", type=int, default=-1)
    deadline = time.time() + 25
    with _party_cv:
        p = _party_for(pid, u)
        _party_tick(p)
        while p["rev"] <= since and not p["ended"] and time.time() < deadline:
            st = p["state"]
            wake = deadline - time.time()
            if st["playing"] and st["dur"]: wake = min(wake, max(0.05, st["dur"] - _party_pos(p)))
            _party_cv.wait(timeout=max(0.05, min(wake, 20)))
            if u not in p["members"]: break
            p["members"][u]["seen"] = time.time()
            _party_tick(p)
        if p["ended"] or u not in p["members"]:
            return jsonify({"error": "The party has ended.", "gone": True}), 410
        return jsonify(party_view(p, u))


@app.route("/api/party/<pid>", methods=["POST"])
def party_op(pid):
    u = _me()
    d = _json()
    op = str(d.get("op") or "")
    with _party_cv:
        p = _party_for(pid, u)
        host = p["host"] == u
        control, add = host or p["perm"]["control"], host or p["perm"]["add"]
        st = p["state"]
        need = {"play": "control", "pause": "control", "resume": "control", "seek": "control", "next": "control", "prev": "control",
                "jump": "control", "add": "add", "remove": "add", "move": "control", "settings": "host", "kick": "host", "end": "host"}.get(op)
        if need == "host" and not host: return jsonify({"error": "Only the host can do that."}), 403
        if need == "control" and not control: return jsonify({"error": "The host controls playback in this party."}), 403
        if need == "add" and not add: return jsonify({"error": "The host is choosing the songs in this party."}), 403
        if op == "play":                                       # play a song now, for everyone
            rels, why = _party_rels(d.get("rels") or [d.get("rel")], p, d.get("items"))
            if not rels: return jsonify({"error": why or "That song isn't in the library."}), 400
            items = [{"id": uuid.uuid4().hex[:8], "r": r, "by": u} for r in rels]
            p["queue"][0:0] = items[1:]
            _party_start(p, items[0])
            _party_event(p, "play", u, rel=rels[0])
        elif op == "pause" and st["playing"]:
            st.update(pos=_party_pos(p), at=time.time(), playing=False)
        elif op == "resume" and st["rel"] and not st["playing"]:
            if st["dur"] and st["pos"] >= st["dur"] - 0.5: _party_next(p)
            else: st.update(at=time.time(), playing=True)
        elif op == "seek" and st["rel"]:
            st.update(pos=max(0.0, min(float(d.get("pos") or 0), st["dur"] or 1e9)), at=time.time())
        elif op == "next":
            _party_next(p)
        elif op == "prev":
            if _party_pos(p) > 3 or not p["played"]: st.update(pos=0.0, at=time.time())
            else:
                back = p["played"].pop()
                if st["rel"]: p["queue"].insert(0, {"id": st["item"], "r": st["rel"], "by": st.get("by")})
                st.update(rel=back["r"], item=back["id"], by=back.get("by"), pos=0.0, at=time.time(), playing=True, dur=_party_dur(back["r"], p))
        elif op == "jump":
            i = next((i for i, it in enumerate(p["queue"]) if it["id"] == d.get("id")), None)
            if i is None: return jsonify({"error": "That song isn't in the queue any more."}), 404
            item = p["queue"].pop(i)
            _party_start(p, item)
        elif op == "add":
            rels, why = _party_rels(d.get("rels") or [], p, d.get("items"))
            if not rels: return jsonify({"error": why or "Nothing to add."}), 400
            if len(p["queue"]) + len(rels) > 1000: return jsonify({"error": "The queue is full."}), 400
            items = [{"id": uuid.uuid4().hex[:8], "r": r, "by": u} for r in rels]
            if d.get("next"): p["queue"][0:0] = items
            else: p["queue"].extend(items)
            _party_event(p, "add", u, rel=rels[0], count=len(rels))
            if not st["rel"] or (not st["playing"] and st["dur"] and _party_pos(p) >= st["dur"] - 0.5): _party_next(p)
        elif op == "remove":
            it = next((it for it in p["queue"] if it["id"] == d.get("id")), None)
            if not it: return jsonify({"error": "That song isn't in the queue any more."}), 404
            if not control and it.get("by") != u: return jsonify({"error": "You can remove only the songs you added."}), 403
            p["queue"].remove(it)
        elif op == "move":
            i = next((i for i, it in enumerate(p["queue"]) if it["id"] == d.get("id")), None)
            if i is None: return jsonify({"error": "That song isn't in the queue any more."}), 404
            item = p["queue"].pop(i)
            p["queue"].insert(max(0, min(int(d.get("to") or 0), len(p["queue"]))), item)
        elif op == "react":
            emoji = str(d.get("emoji") or "")
            if emoji not in PARTY_REACTIONS: return jsonify({"error": "Pick one of the party reactions."}), 400
            if not rate_ok(("party-react", u), 8, 5): return jsonify({"error": "Slow down a little."}), 429
            _party_event(p, "react", u, emoji=emoji)
        elif op == "chat":
            # Only ciphertext: the apps encrypt with the party's chat key, which the server never sees.
            v = d.get("v")
            if not (isinstance(v, int) and 1 <= v <= p.get("keyv", 0) and _sealed(d, 1600)):
                return jsonify({"error": "Party chat is end-to-end encrypted. Update the app to join in."}), 400
            if not rate_ok(("party-chat", u), 6, 10): return jsonify({"error": "Slow down a little."}), 429
            _party_event(p, "chat", u, v=v, iv=d["iv"], ct=d["ct"])
        elif op == "keys":
            # The chat key, sealed for members. A new key (the next version) comes from the host, or from anyone for the
            # very first one; more members can be added to the current one by whoever already has it.
            v, wraps = d.get("v"), d.get("wraps")
            cur = p.get("keyv", 0)
            ok = lambda w: isinstance(w, dict) and _sealed(w, 200) and _b64(w.get("e"), PUBKEY_LEN, PUBKEY_LEN) and _b64(w.get("sig"), 40, 200) and w.get("by") == u
            if not (isinstance(wraps, dict) and wraps and all(k in p["members"] and ok(w) for k, w in wraps.items())):
                return jsonify({"error": "Those keys aren't right."}), 400
            if v == cur + 1 and (cur == 0 or u == p["host"]) and u in wraps:
                p.setdefault("wraps", {})[v] = {k: {x: w[x] for x in ("e", "iv", "ct", "sig", "by")} for k, w in wraps.items()}
                p["keyv"] = v
            elif v == cur and cur:
                have = p["wraps"][cur]
                for k, w in wraps.items(): have.setdefault(k, {x: w[x] for x in ("e", "iv", "ct", "sig", "by")})
            else:
                return jsonify({"error": "The party's key just changed.", "stale": True}), 409
        elif op == "settings":
            for k in ("add", "control"):
                if k in d: p["perm"][k] = bool(d[k])
            if "visible" in d: p["visible"] = bool(d["visible"])
            if d.get("name"): p["name"] = re.sub(r"\s+", " ", str(d["name"])).strip()[:60] or p["name"]
        elif op == "kick":
            who = str(d.get("user") or "")
            if who == u or who not in p["members"]: return jsonify({"error": "They're not in the party."}), 400
            _party_leave(p, who, quiet=True)
            _party_event(p, "system", text=f"{_party_name(who)} was removed from the party.")
        elif op == "host":
            who = str(d.get("user") or "")
            if not host or who not in p["members"]: return jsonify({"error": "Only the host can hand over."}), 403
            p["host"] = who
            _party_event(p, "system", text=f"{_party_name(who)} is the host now.")
        elif op == "ended":                                    # an app reached the end of the song (its length was unknown)
            if d.get("item") == st["item"] and st["playing"]: _party_next(p, auto=True)
            else: return jsonify(party_view(p, u))
        elif op == "duration":
            dur = float(d.get("dur") or 0)
            if d.get("item") == st["item"] and 1 < dur < 7200 and not st["dur"]: st["dur"] = dur
            else: return jsonify(party_view(p, u))
        elif op == "leave":
            _party_leave(p, u)
            return jsonify({"left": True})
        elif op == "end":
            _party_event(p, "system", text="The host ended the party.")
            _party_end(p)
            activity("party", f"Ended the listening party {p['name']}", u)
            return jsonify({"ended": True})
        elif op not in ("pause", "resume", "seek"):
            return jsonify({"error": "Unknown party action."}), 400
        if p.get("items"): _party_tidy(p)
        _party_changed(p)
        return jsonify(party_view(p, u))


@app.route("/party/<code>")
def party_link(code):
    """Invitation links open the app, which joins the party."""
    code = re.sub(r"[^A-Za-z0-9]", "", code).upper()[:6]
    return redirect(f"/?party={code}")


def party_stats():
    with _party_cv:
        return {"parties": len(_parties), "listeners": sum(len(p["members"]) for p in _parties.values())}

# ============================================================
# REWIND: each listener's year (or month) in music
# ============================================================
# Every counted play is logged with its time (the plays table in axdio.db). History from before the log existed is
# brought in once, one row per song at the time it was last played, flagged `b` so it counts towards top songs and
# minutes but not towards times of day. The numbers are only ever shown to the listener they belong to.
def rewind_on(): return bool(cfg().get("feature_rewind", True))

def log_play(username, rel_path):
    meta = library_entry(rel_path)
    secs = float((meta or {}).get("duration") or 0) or 200.0
    with _db_lock:
        db().execute("INSERT INTO plays (user, ts, rel, secs) VALUES (?, ?, ?, ?)", (username, time.time(), rel_path, min(secs, 3600.0)))
    m = meta if isinstance(meta, dict) else {}
    plugin_emit("play", user=username, rel=rel_path, title=m.get("title"), artist=m.get("artist"), album=m.get("album"), duration=m.get("duration"))

def rewind_backfill():
    with _db_lock:
        if db().execute("SELECT value FROM kv WHERE key = 'plays_backfilled'").fetchone(): return
    rows = []
    with users_lock:
        for u, rec in users_data.items():
            for h in rec.get("history") or []:
                rel, ts = h.get("rel_path"), _iso_ts(h.get("last_played"))
                if rel and ts: rows.append((u, ts, rel, float((library_entry(rel) or {}).get("duration") or 200.0), max(1, int(h.get("count") or 1))))
    with _db_lock:
        conn = db()
        conn.execute("BEGIN")
        conn.executemany("INSERT INTO plays (user, ts, rel, secs, n, b) VALUES (?, ?, ?, ?, ?, 1)", rows)
        conn.execute("INSERT OR REPLACE INTO kv (key, value) VALUES ('plays_backfilled', ?)", (str(time.time()),))
        conn.execute("COMMIT")
    if rows: print(f"[INFO] Rewind: brought in {len(rows)} songs from listening history")

PERSONAS = [  # (from hour, to hour, name, line)
    (5, 11, "Early bird", "Your music starts with the sunrise."),
    (11, 17, "Daydreamer", "Your soundtrack runs through the working day."),
    (17, 22, "Golden hour", "You save your best listening for the evening."),
    (22, 29, "Night owl", "You come alive after dark."),
]

def rewind_stats(u, start, end, tz):
    """Numbers for plays between two UTC timestamps; `tz` is the viewer's UTC offset in minutes (JS getTimezoneOffset)."""
    with _db_lock:
        rows = db().execute("SELECT ts, rel, secs, n, b FROM plays WHERE user = ? AND ts >= ? AND ts < ?", (u, start, end)).fetchall()
        firsts = dict(db().execute("SELECT rel, MIN(ts) FROM plays WHERE user = ? GROUP BY rel", (u,)).fetchall())
        since = (db().execute("SELECT MIN(ts) FROM plays WHERE user = ? AND b = 0", (u,)).fetchone() or (None,))[0]
    local = lambda ts: datetime.utcfromtimestamp(ts - tz * 60)
    songs, artists, albums, art_mins, art_rel, alb_rel = Counter(), Counter(), Counter(), Counter(), {}, {}
    hours, weekdays, day_mins, day_song, months = [0] * 24, [0] * 7, Counter(), Counter(), [0.0] * 12
    total_secs = plays = 0
    for ts, rel, secs, n, b in rows:
        meta = library_entry(rel)
        if not isinstance(meta, dict): continue
        plays += n
        total_secs += secs * n
        songs[rel] += n
        a = extract_primary_artist(meta.get("artist"), meta.get("album_artist"))
        if a != "Unknown Artist":
            artists[a] += n; art_mins[a] += secs * n; art_rel.setdefault(a, rel)
        album = (meta.get("album") or "").strip()
        if album:
            key = (album, meta.get("album_artist") or meta.get("artist") or "")
            albums[key] += n; alb_rel.setdefault(key, rel)
        d = local(ts)
        months[d.month - 1] += secs * n / 60
        day_mins[d.date()] += secs * n / 60
        if not b:
            hours[d.hour] += n; weekdays[d.weekday()] += n
            day_song[(d.date(), rel)] += n
    song_out = lambda rel, c: dict(rel=rel, title=(library_entry(rel) or {}).get("title") or Path(rel).stem,
                                   artist=(library_entry(rel) or {}).get("artist") or "", plays=c)
    out = {"minutes": round(total_secs / 60), "plays": plays, "songs": len(songs), "artists": len(artists), "albums": len(albums),
           "top_songs": [song_out(r, c) for r, c in songs.most_common(10)],
           "top_artists": [{"name": a, "plays": c, "minutes": round(art_mins[a] / 60), "rel": art_rel[a]} for a, c in artists.most_common(10)],
           "top_albums": [{"title": k[0], "artist": k[1], "plays": c, "rel": alb_rel[k]} for k, c in albums.most_common(5)],
           "hours": hours, "weekdays": weekdays, "months": [round(m) for m in months],
           "since": since}
    if sum(hours):
        best = max(PERSONAS, key=lambda p: sum(hours[h % 24] for h in range(p[0], p[1])))
        out["persona"] = {"name": best[2], "line": best[3], "peak": max(range(24), key=lambda h: hours[h])}
    if day_mins:
        day, mins = max(day_mins.items(), key=lambda kv: kv[1])
        out["busiest"] = {"date": day.isoformat(), "minutes": round(mins)}
        days, best_run, run, prev = sorted(day_mins), 1, 1, None
        for dd in days:
            run = run + 1 if prev and (dd - prev).days == 1 else 1
            best_run, prev = max(best_run, run), dd
        out["streak"] = best_run
        out["active_days"] = len(days)
    if day_song:
        (day, rel), c = day_song.most_common(1)[0]
        if c >= 3: out["on_repeat"] = dict(song_out(rel, c), date=day.isoformat())
    found = [r for r in songs if start <= (firsts.get(r) or 0) < end]
    out["discoveries"] = len(found)
    if found: out["top_find"] = song_out(max(found, key=lambda r: songs[r]), songs[max(found, key=lambda r: songs[r])])
    return out

@app.route("/api/rewind")
def api_rewind():
    u = _me()
    tz = max(-900, min(900, request.args.get("tz", 0, type=int)))
    now_local = datetime.utcfromtimestamp(time.time() - tz * 60)
    period = request.args.get("period", "year")
    y = request.args.get("y", now_local.year, type=int)
    m = request.args.get("m", now_local.month, type=int)
    to_utc = lambda d: (d - datetime(1970, 1, 1)).total_seconds() + tz * 60
    if period == "month" and 1 <= m <= 12 and 2000 <= y <= 2100:
        start, end = datetime(y, m, 1), datetime(y + (m == 12), m % 12 + 1, 1)
        label = start.strftime("%B %Y")
    elif period == "year" and 2000 <= y <= 2100:
        start, end = datetime(y, 1, 1), datetime(y + 1, 1, 1)
        label = str(y)
    else:
        period, start, end, label = "all", datetime(2000, 1, 1), datetime(2100, 1, 1), "All time"
    stats = rewind_stats(u, to_utc(start), to_utc(end), tz)
    with _db_lock:
        years = [int(r[0]) for r in db().execute("SELECT DISTINCT CAST(strftime('%Y', ts - ?, 'unixepoch') AS INTEGER) FROM plays WHERE user = ? ORDER BY 1 DESC", (tz * 60, u))]
    return jsonify(dict(stats, period=period, label=label, year=y, month=m, years=years,
                        name=(users_data.get(u) or {}).get("display_name") or u))

# ============================================================
# LISTENING STATS: each listener's own numbers, all time, by year or the last 30 days
# ============================================================
# Built from the same play log as Rewind and only ever shown to the listener they belong to: there is no friends' or
# admin view of them. Plays brought in once from the old listening history (flagged `b`) count towards totals and tops,
# but not towards when someone listens (clock, days, streaks, the timeline) or what was new to them, since only the
# last time each of those songs was played is known.
STATS_RANGES = ("30d", "year", "all")
_STATS_GENRE_JUNK = {"unknown", "none", "genre", "na", "other", "misc"}

def stats_on(): return bool(cfg().get("feature_stats", True))

def _genre_key(name):
    """The same key the player's genre pages use: "Hip-Hop", "hip hop" and "HipHop" are one genre."""
    k = "".join(c for c in str(name or "").lower() if c.isalnum())
    return "" if k in _STATS_GENRE_JUNK else k

def listening_stats(u, rng, year, tz):
    now = time.time()
    local = lambda ts: datetime.utcfromtimestamp(ts - tz * 60)
    day_start = lambda d: (datetime(d.year, d.month, d.day) - datetime(1970, 1, 1)).total_seconds() + tz * 60
    today = local(now).date()
    if rng == "30d":
        first_day = today - timedelta(days=29)
        start, end = day_start(first_day), day_start(today + timedelta(days=1))
        prev = (start - 30 * 86400, start)
    elif rng == "year":
        start, end = day_start(datetime(year, 1, 1)), day_start(datetime(year + 1, 1, 1))
        prev = (day_start(datetime(year - 1, 1, 1)), start)
    else:
        start, end, prev = float("-inf"), float("inf"), None
    with _db_lock:
        rows = db().execute("SELECT ts, rel, secs, n, b FROM plays WHERE user = ? ORDER BY ts", (u,)).fetchall()
    lib, metas = ss_library(), {}
    def meta(rel):
        if rel not in metas:
            m = library_entry(rel)
            if isinstance(m, dict):
                a = extract_primary_artist(m.get("artist"), m.get("album_artist"))
                gs = {}
                for part in re.split(r"[;,/|]", m.get("genre") or ""):
                    k = _genre_key(part)
                    if k: gs.setdefault(k, part.strip())
                y = _smart_year(dict(m, rel_path=rel), lib)
                album = (m.get("album") or "").strip()
                metas[rel] = {"artist": None if a == "Unknown Artist" else a, "genres": gs, "decade": y // 10 * 10 if y else None,
                              "album": (album, m.get("album_artist") or m.get("artist") or "") if album else None}
            else: metas[rel] = None
        return metas[rel]
    first_song, first_artist, all_days, years = {}, {}, set(), set()
    songs, song_secs, artists, art_secs, art_rel = Counter(), Counter(), Counter(), Counter(), {}
    albums, alb_rel, genres, genre_names, decades = Counter(), {}, Counter(), collections.defaultdict(Counter), Counter()
    heat, days, buckets = [[0] * 24 for _ in range(7)], Counter(), Counter()
    total = plays = prev_secs = 0
    old = False
    for ts, rel, secs, n, b in rows:
        m = meta(rel)
        if m is None: continue
        d = local(ts)
        years.add(d.year)
        if b: old = True
        else:
            all_days.add(d.date())
            first_song.setdefault(rel, ts)
            if m["artist"]: first_artist.setdefault(m["artist"], ts)
        if prev and prev[0] <= ts < prev[1]: prev_secs += secs * n
        if not (start <= ts < end): continue
        plays += n; total += secs * n
        songs[rel] += n; song_secs[rel] += secs * n
        if m["artist"]:
            artists[m["artist"]] += n; art_secs[m["artist"]] += secs * n; art_rel.setdefault(m["artist"], rel)
        if m["album"]:
            albums[m["album"]] += n; alb_rel.setdefault(m["album"], rel)
        for k, name in m["genres"].items():
            genres[k] += secs * n; genre_names[k][name] += n
        if m["decade"]: decades[m["decade"]] += secs * n
        if not b:
            heat[d.weekday()][d.hour] += n
            days[d.date()] += secs * n
            buckets[d.date() if rng == "30d" else (d.year, d.month)] += secs * n
    mins = lambda s: round(s / 60)
    # The timeline: days for the last 30 days, months for a year, months (or years, past three) for all time.
    if rng == "30d":
        keys = [first_day + timedelta(days=i) for i in range(30)]
        kfmt, kof = (lambda k: k.isoformat()), (lambda d: d.date())
    else:
        if rng == "year": keys = [(year, mo) for mo in range(1, 13)]
        else:
            ks = sorted(buckets)
            y0, m0 = ks[0] if ks else (today.year, today.month)
            keys = [(y0 + (m0 - 1 + i) // 12, (m0 - 1 + i) % 12 + 1) for i in range((today.year - y0) * 12 + today.month - m0 + 1)]
        kfmt, kof = (lambda k: f"{k[0]}-{k[1]:02d}"), (lambda d: (d.year, d.month))
    new_in = Counter(kof(local(ts)) for rel, ts in first_song.items() if start <= ts < end)
    timeline = [{"k": kfmt(k), "min": mins(buckets[k]), "new": new_in[k]} for k in keys]
    step = "day" if rng == "30d" else "month"
    if rng == "all" and len(timeline) > 36:
        by_year = {}
        for t in timeline:
            yr = by_year.setdefault(t["k"][:4], {"k": t["k"][:4], "min": 0, "new": 0})
            yr["min"] += t["min"]; yr["new"] += t["new"]
        timeline, step = list(by_year.values()), "year"
    new_songs = sum(1 for rel in songs if start <= first_song.get(rel, -1) < end)
    new_artists = sum(1 for a in artists if start <= first_artist.get(a, -1) < end)
    out = {"range": rng, "year": year, "years": sorted(years, reverse=True), "today": today.isoformat(),
           "minutes": mins(total), "plays": plays, "songs": len(songs), "artists": len(artists), "albums": len(albums),
           "active_days": len(days), "per_day": mins(total / len(days)) if days else 0,
           "since": local(min(first_song.values())).date().isoformat() if first_song else None, "old": old,
           "heat": heat, "timeline": timeline, "step": step,
           "new_songs": new_songs, "new_artists": new_artists, "new_rate": round(100 * new_songs / len(songs)) if songs else 0,
           "top_songs": [_song(r, plays=c, minutes=mins(song_secs[r])) for r, c in songs.most_common(10)],
           "top_artists": [{"name": a, "plays": c, "minutes": mins(art_secs[a]), "rel": art_rel[a]} for a, c in artists.most_common(10)],
           "top_albums": [{"title": k[0], "artist": k[1], "plays": c, "rel": alb_rel[k]} for k, c in albums.most_common(10)],
           "genres": [{"key": k, "name": genre_names[k].most_common(1)[0][0], "minutes": mins(s), "share": round(100 * s / total) if total else 0}
                      for k, s in genres.most_common(10)],
           "decades": [{"decade": dd, "minutes": mins(s), "share": round(100 * s / total) if total else 0} for dd, s in sorted(decades.items())]}
    if prev is not None: out["prev_minutes"] = mins(prev_secs)
    if days:
        best_run, run, last = 1, 0, None
        for dd in sorted(days):
            run = run + 1 if last and (dd - last).days == 1 else 1
            best_run, last = max(best_run, run), dd
        out["longest_streak"] = best_run
        day, s = max(days.items(), key=lambda kv: kv[1])
        out["busiest"] = {"date": day.isoformat(), "minutes": mins(s)}
    cur, dd = 0, today if today in all_days else today - timedelta(days=1)
    while dd in all_days: cur, dd = cur + 1, dd - timedelta(days=1)
    out["streak"] = cur
    if rng == "all":
        in_lib = [r for r in songs if r in lib["by_rel"]]
        out["library"] = {"played": len(in_lib), "total": len(lib["songs"])}
    return out

@app.route("/api/stats")
def api_stats():
    u = _me()
    tz = max(-900, min(900, request.args.get("tz", 0, type=int)))
    rng = request.args.get("range", "all")
    if rng not in STATS_RANGES: rng = "all"
    year = request.args.get("y", datetime.utcfromtimestamp(time.time() - tz * 60).year, type=int)
    if not 2000 <= year <= 2100: return jsonify({"error": "Pick a year between 2000 and 2100."}), 400
    return jsonify(listening_stats(u, rng, year, tz))

# ============================================================
# SMART PLAYLISTS: playlists that fill themselves from rules
# ============================================================
# Each account keeps its smart playlists in its record ("smart_playlists"): a name, rules ("genre is Jazz", "added in the
# last 30 days", "played more than 5 times"), whether all or any of them must match, a sort and a size limit. The songs
# are worked out here whenever they're asked for, from the library and the account's own plays and likes, so the list
# keeps up by itself. The apps show them with the other playlists, and Subsonic apps see them as normal playlists.
SMART_MAX, SMART_RULES_MAX, SMART_LIMIT_MAX = 100, 20, 5000
SMART_FIELDS = {"genre": "text", "artist": "text", "album": "text", "title": "text", "year": "number", "decade": "number",
                "added": "date", "plays": "number", "played": "date", "liked": "bool", "duration": "number", "format": "text", "similar": "similar"}
SMART_OPS = {"text": ("is", "not", "has", "hasnot", "starts"), "number": ("is", "not", "gt", "lt", "range"),
             "date": ("last", "notlast", "never"), "bool": ("is",), "similar": ("is", "not")}
SMART_SORTS = ("added", "title", "artist", "album", "year_new", "year_old", "plays", "played", "longest", "shortest", "random")

def smartpl_on(): return bool(cfg().get("feature_smartpl", True))

def smart_clean(d, keep_id=None):
    """A smart playlist from the apps, checked and tidied: (playlist, None) or (None, the problem)."""
    if not isinstance(d, dict): return None, "That isn't a smart playlist."
    name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:100]
    if not name: return None, "Give the playlist a name."
    rules, err = _smart_clean_rules(d.get("rules"))
    if err: return None, err
    if _smart_rule_count(rules) > SMART_RULES_MAX: return None, f"A smart playlist can have up to {SMART_RULES_MAX} rules."
    sort = str(d.get("sort") or "added")
    try: limit = max(0, min(SMART_LIMIT_MAX, int(d.get("limit") or 0)))
    except (TypeError, ValueError): limit = 0
    return {"id": keep_id or "sp" + secrets.token_hex(6), "name": name, "match": "any" if d.get("match") == "any" else "all",
            "rules": rules, "sort": sort if sort in SMART_SORTS else "added", "limit": limit, "ext": d.get("ext") is not False}, None

def _smart_rule_count(rules):
    return sum(_smart_rule_count(r["rules"]) if r["f"] == "group" else 1 for r in rules)

def _smart_clean_rules(raw, inner=False):
    """A list of rules from the apps, checked: (rules, None) or (None, the problem). A rule can be a group ("any of these",
    or "all of these", inside a playlist that wants the other), one level deep."""
    rules = []
    for r in (raw if isinstance(raw, list) else [])[:SMART_RULES_MAX + 1]:
        if not isinstance(r, dict): continue
        f, op = str(r.get("f") or ""), str(r.get("op") or "")
        if f == "group" and not inner:
            sub, err = _smart_clean_rules(r.get("rules"), True)
            if err: return None, err
            if not sub: continue                                  # an empty group says nothing: left out
            rules.append({"f": "group", "match": "all" if r.get("match") == "all" else "any", "rules": sub})
            continue
        kind = SMART_FIELDS.get(f)
        if not kind or op not in SMART_OPS[kind]: return None, "One of the rules isn't something Axdio knows."
        rule = {"f": f, "op": op}
        try:
            if kind == "text":
                rule["v"] = re.sub(r"\s+", " ", str(r.get("v") or "")).strip()[:200]
                if not rule["v"]: return None, "Fill in every rule (or take out the empty ones)."
                if f == "genre" and op in ("is", "not"): rule["sub"] = r.get("sub") is True     # subgenres and close relatives too
            elif kind == "number":
                rule["v"] = float(r.get("v"))
                if op == "range": rule["v2"] = float(r.get("v2"))
                if not all(math.isfinite(x) for x in (rule["v"], rule.get("v2", 0))): raise ValueError
                rule.update({k: int(x) for k, x in rule.items() if k in ("v", "v2") and float(x).is_integer()})
            elif kind == "date":
                if op != "never": rule["v"] = max(1, min(36500, int(float(r.get("v")))))
                elif f != "played": return None, "Only “Last played” can be “never”."
            elif kind == "similar":
                rule["v"] = re.sub(r"\s+", " ", str(r.get("v") or "")).strip()[:200]
                if not rule["v"]: return None, "Fill in every rule (or take out the empty ones)."
                n = int(float(r.get("n") or SMART_SIMILAR_N[1]))
                rule["n"] = min(SMART_SIMILAR_N, key=lambda x: abs(x - n))
                rule["self"] = r.get("self") is not False
                if op == "is" and r.get("side") is True: rule["side"] = True     # band members' other bands and solo work too
            else: rule["v"] = bool(r.get("v"))
        except (TypeError, ValueError, OverflowError): return None, "Use a number in every number rule."
        rules.append(rule)
    return rules, None

def _smart_listening(username):
    """{rel: (plays, last played as a timestamp)} for an account, from its history and the listening log."""
    out = {}
    with users_lock: hist = list((users_data.get(username) or {}).get("history") or [])
    for h in hist:
        rel = h.get("rel_path")
        if rel: out[rel] = (int(h.get("count") or 1), _iso_ts(h.get("last_played")) or 0)
    with _db_lock:
        rows = db().execute("SELECT rel, SUM(n), MAX(ts) FROM plays WHERE user = ? GROUP BY rel", (username,)).fetchall()
    for rel, n, ts in rows:
        p, last = out.get(rel, (0, 0))
        out[rel] = (max(p, int(n or 0)), max(last, ts or 0))
    return out

# Text rules compare words the way people type them: case, accents, punctuation and spacing don't count ("beyonce" is
# Beyoncé, "acdc" and "AC DC" are AC/DC, "hip hop" is Hip-Hop, "dont" is Don’t, "&" is "and"). A song's artists are
# everyone it credits ("Daft Punk feat. Pharrell Williams" is by both, "Song (feat. X)" in the title counts too), its
# genres each part of a list tag ("Rock; Pop").
_SMART_ART_SPLIT = re.compile(r"\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|x|&)\s+|\s*[/,;+]\s*", re.IGNORECASE)
_SMART_TITLE_CREDIT = re.compile(r"[(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]", re.IGNORECASE)
_SMART_YEAR = re.compile(r"(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)")

def _smart_words(s):
    return _smart_words_of(s if type(s) is str else str(s or ""))

# Smart playlists read the same titles, albums and genres for every song on every view: the plain forms are kept
# (pure functions of the text), so a rule over 20,000 songs takes milliseconds instead of seconds.
@functools.lru_cache(maxsize=1 << 17)
def _smart_words_of(s):
    s = unicodedata.normalize("NFKD", s).casefold()
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("&", " and ")
    return " ".join(re.sub(r"[\W_]+", " ", re.sub(r"[’'`´]", "", s)).split())

# Genres go by many names. A genre rule treats the usual spellings and short forms of one genre as the same words:
# "dnb" is Drum & Bass, "RnB" is R&B, "lofi" is Lo-Fi, "alt rock" is Alternative Rock, "kpop" is K-Pop. Only true
# synonyms: related genres (rap and hip hop, say) stay apart. Works inside longer genres too ("liquid dnb").
_SMART_GENRE_ALIASES = tuple((re.compile(r"(?<![a-z0-9])(?:" + a + r")(?![a-z0-9])"), b) for a, b in (
    (r"dnb|d and b|d n b|drum n bass|drum bass|drumnbass|drum and bass", "drum and bass"),
    (r"rnb|r n b|r and b|randb|rhythm n blues|rhythm and blues", "rnb"),
    (r"lo fi|low fi|lofi", "lofi"),
    (r"hip hop|hiphop", "hiphop"),
    (r"trip hop|triphop", "triphop"),
    (r"rock n roll|rock and roll|rocknroll|rock roll|rock n rol", "rock and roll"),
    (r"alt", "alternative"), (r"prog", "progressive"), (r"trad", "traditional"),
    (r"nu metal|numetal", "numetal"), (r"post rock|postrock", "postrock"), (r"post punk|postpunk", "postpunk"),
    (r"post hardcore|posthardcore", "posthardcore"), (r"synth pop|synthpop", "synthpop"), (r"synth wave|synthwave", "synthwave"),
    (r"dark wave|darkwave", "darkwave"), (r"cold wave|coldwave", "coldwave"), (r"jazz hop|jazzhop", "jazzhop"),
    (r"chill out|chillout", "chillout"), (r"chill hop|chillhop", "chillhop"), (r"new wave|newwave", "newwave"), (r"electro pop|electropop", "electropop"),
    (r"k pop|kpop|korean pop", "kpop"), (r"j pop|jpop|japanese pop", "jpop"), (r"j rock|jrock|japanese rock", "jrock"),
    (r"c pop|cpop|mandopop", "cpop"), (r"uk garage|ukg", "uk garage"), (r"edm|electronic dance music", "edm"),
    (r"ost|original soundtrack|soundtracks|film soundtrack|movie soundtrack", "soundtrack"),
    (r"singer songwriter|singersongwriter", "singersongwriter"), (r"xmas|christmas music", "christmas"),
    (r"hard core|hardcore", "hardcore"), (r"dub step|dubstep", "dubstep"), (r"chill out|chillout", "chillout"),
    (r"down tempo|downtempo", "downtempo"), (r"acidjazz", "acid jazz"), (r"neo soul|neosoul", "neosoul"),
    (r"emo rap|emorap", "emo rap"), (r"cloud rap|cloudrap", "cloud rap"), (r"afro beats|afrobeats", "afrobeats"),
    (r"reggaeton|reggaetón|regueton", "reggaeton"), (r"bossa nova|bossanova", "bossa nova"),
    (r"hi nrg|hinrg|high energy", "hinrg"), (r"psy trance|psytrance|psychedelic trance", "psytrance"),
    (r"sci fi|scifi", "scifi"), (r"shoe gaze|shoegazing", "shoegaze"),
))

@functools.lru_cache(maxsize=1 << 14)
def _smart_genre(s):
    """A genre's words with the usual spellings of each genre made one (from _smart_words)."""
    for a, b in _SMART_GENRE_ALIASES: s = a.sub(b, s)
    return s

def _smart_gkey(name): return _smart_genre(_smart_words(name))

# Genre families, for a genre rule with "subgenres too" on: "Rock" then also takes Alternative Rock, Grunge and Shoegaze,
# "Hip Hop" takes Boom Bap, Trap and Phonk, and close relatives count as one family (Rap and Hip Hop). A genre's last
# words name its parent ("Melodic Death Metal" is Death Metal is Metal), a few first words do too ("Indie Folk" is Indie,
# "Latin Pop" is Latin); the list below adds the ones whose names don't say it. Off, a rule matches the genre it names only.
_SMART_GENRE_KIDS = {
    "Rock": "Alternative, Grunge, Shoegaze, Britpop, Post-Rock, Post-Punk, Krautrock, Rockabilly, Madchester, Slowcore, Sadcore, Emo, Rock and Roll",
    "Alternative": "Grunge, Shoegaze, Britpop, Post-Rock, Emo, Dream Pop, Slowcore, Madchester, Post-Punk, Nu Metal",
    "Indie": "Bedroom Pop, Dream Pop, Shoegaze, Jangle Pop, Twee Pop, Lo-Fi Indie, Chillwave, Midwest Emo, Slowcore",
    "Post-Punk": "Gothic Rock, Deathrock, Coldwave, Darkwave, Dance-Punk, No Wave, Minimal Wave",
    "Punk": "Hardcore, Post-Punk, Post-Hardcore, Riot Grrrl, Oi!, Emo, Screamo, Cowpunk",
    "Hardcore": "Post-Hardcore, Screamo, Metalcore, Mathcore, Grindcore, Emocore",
    "Metal": "Nu Metal, Djent, Grindcore, Metalcore, Deathcore, Mathcore, Blackgaze, Sludge, Doom, Post-Metal",
    "Emo": "Screamo, Emocore, Emo Rap, Midwest Emo",
    "Goth": "Gothic Rock, Deathrock, Darkwave, Coldwave, Ethereal Wave, Gothic Metal, Witch House",
    "Gothic": "Gothic Rock, Deathrock, Darkwave, Coldwave, Ethereal Wave, Gothic Metal",
    "New Wave": "Synth-Pop, Coldwave, Minimal Wave, Darkwave, New Romantic",
    "Hip Hop": "Rap, Boom Bap, Trap, Drill, Grime, Crunk, Snap, Hyphy, Bounce, Phonk, G-Funk, Horrorcore, Plugg, Pluggnb, Rage, "
               "Chillhop, Turntablism, Nerdcore, Afroswing, Jazz Rap, Cloud Rap, Emo Rap, Trap Metal",
    "Rap": "Hip Hop, Boom Bap, Trap, Drill, Grime, Crunk, Phonk, G-Funk, Horrorcore, Plugg, Rage",
    "Phonk": "Memphis Rap",
    "Trap": "Latin Trap, Drill, Plugg, Rage",
    "Electronic": "Electronica, EDM, Dance, Happy Hardcore, House, Techno, Trance, Drum and Bass, Jungle, Breakbeat, Dubstep, UK Garage, 2-Step, Electro, "
                  "Synthwave, Ambient, Downtempo, Chillout, IDM, Glitch, Chiptune, Hardstyle, Gabber, Footwork, Juke, Jersey Club, "
                  "Industrial, EBM, Vaporwave, Chillwave, Trip Hop, Big Beat, Breakcore, Moombahton, Amapiano, Synth-Pop, "
                  "Electropop, Darkwave, Witch House, Nu-Disco, Future Bass, Bassline, Lounge, Bitpop, Folktronica, Indietronica",
    "Electronica": "Electronic, IDM, Downtempo, Trip Hop, Ambient",
    "Dance": "EDM, House, Techno, Trance, Happy Hardcore, Eurodance, Drum and Bass, Hardstyle, UK Garage, Dubstep, Electro, Dance Pop, Disco, Nu-Disco, Italo Disco, Moombahton, Jersey Club",
    "EDM": "House, Big Room, Electro House, Progressive House, Future House, Trance, Dubstep, Brostep, Future Bass, Hardstyle, Moombahton",
    "House": "Amapiano, Garage House, Witch House",
    "Drum and Bass": "Jungle, Neurofunk",
    "Dubstep": "Brostep, Riddim",
    "UK Garage": "2-Step, Speed Garage, Bassline, Future Garage",
    "Synthwave": "Retrowave, Outrun, Darksynth, Dark Synthwave",
    "Retrowave": "Synthwave, Outrun",
    "Ambient": "Drone, Space Ambient, New Age",
    "Industrial": "EBM, Aggrotech, Electro-Industrial, Industrial Techno, Martial Industrial",
    "Pop": "K-Pop, J-Pop, C-Pop, Mandopop, Cantopop, Synth-Pop, Electropop, Hyperpop, Europop, Dance Pop, Bedroom Pop, Dream Pop, "
           "Indie Pop, Art Pop, Chamber Pop, Baroque Pop, Teen Pop, City Pop, Power Pop, Alt-Pop",
    "R&B": "Contemporary R&B, Alternative R&B, Neo Soul, New Jack Swing, Quiet Storm, Pluggnb, K-R&B",
    "Soul": "Neo Soul, Northern Soul, Southern Soul, Motown, Philly Soul, Psychedelic Soul, Blue-Eyed Soul",
    "Funk": "P-Funk, G-Funk, Boogie, Electro-Funk",
    "Disco": "Nu-Disco, Italo Disco, Space Disco, Cosmic Disco, Post-Disco, Hi-NRG",
    "Jazz": "Bebop, Hard Bop, Post-Bop, Swing, Big Band, Dixieland, Ragtime, Bossa Nova, Fusion, Nu Jazz, Acid Jazz, Jazz Rap, Jazz Funk, Jazz Rock",
    "Blues": "Boogie-Woogie, Rhythm and Blues",
    "Country": "Bluegrass, Americana, Honky Tonk, Western Swing, Red Dirt, Nashville Sound, Cowpunk, Alt-Country",
    "Folk": "Neofolk, Celtic, Sea Shanty, Bluegrass, Folktronica, Singer-Songwriter, Americana",
    "Classical": "Baroque, Romantic, Opera, Choral, Chamber Music, Symphony, Concerto, Minimalism, Neoclassical, Impressionism, "
                 "Renaissance, Medieval, Early Music, Gregorian Chant, String Quartet, Art Song, Classical Period, Post-Minimalism, Solo Piano",
    "Latin": "Salsa, Merengue, Bachata, Cumbia, Reggaeton, Tango, Bolero, Mariachi, Ranchera, Norteño, Banda, Corridos, Regional Mexican, "
             "Tejano, Samba, Bossa Nova, MPB, Son Cubano, Mambo, Dembow, Vallenato, Sertanejo, Forró, Pagode, Baile Funk",
    "Reggaeton": "Dembow, Latin Trap",
    "Reggae": "Dub, Dancehall, Ragga, Lovers Rock, Rocksteady",
    "African": "Afrobeats, Afrobeat, Amapiano, Highlife, Afro House, Gqom, Kwaito, Soukous, Mbalax, Jùjú, Township, Mbaqanga, Desert Blues, Ethio-Jazz",
    "Afrobeats": "Afroswing, Amapiano",
    "Christmas": "Holiday",
    "Holiday": "Christmas",
    "Soundtrack": "Film Score, Video Game Music, Anime, Anison, Musical, Show Tunes",
    "Christian": "Worship, Gospel, Hymns",
    "Lo-Fi": "Chillhop, Jazzhop, Study Beats, Bedroom Pop",
    "Chillout": "Chill, Chillwave, Chillhop, Chillstep, Lo-Fi, Jazzhop, Downtempo, Ambient, Trip Hop, Lounge, Balearic, Nu Jazz",
    "Chill": "Chillout",
    "Experimental": "Noise, Musique Concrete, Sound Collage, Plunderphonics, Glitch, Avant-Garde",
}
_SMART_GENRE_LEAD = {"alternative", "indie", "latin", "christian", "lofi", "experimental", "progressive", "gothic", "psychedelic"}
_SMART_GENRE_OWN_NAME = {"happy hardcore", "uk garage", "speed garage", "future garage", "southern gothic"}   # last words aren't the parent
_smart_genre_up_map = {}
for _gp, _gkids in _SMART_GENRE_KIDS.items():
    for _gk in _gkids.split(","): _smart_genre_up_map.setdefault(_smart_gkey(_gk), set()).add(_smart_gkey(_gp))
del _gp, _gkids, _gk

import functools
@functools.lru_cache(maxsize=8192)
@functools.lru_cache(maxsize=1 << 14)
def _smart_genre_up(g):
    """Every genre a genre (rule words) belongs under, its own name's shorter forms included: "uk drill" → drill, hiphop, rap…"""
    out, todo = set(), [g]
    while todo:
        x = todo.pop()
        ws = x.split()
        ups = [] if x in _SMART_GENRE_OWN_NAME else [" ".join(ws[i:]) for i in range(1, len(ws))]
        ups += list(_smart_genre_up_map.get(x, ()))
        if len(ws) > 1 and ws[0] in _SMART_GENRE_LEAD: ups.append(ws[0])
        for u in ups:
            if u not in out and u != g: out.add(u); todo.append(u)
    return frozenset(out)

# Christmas songs often carry the genre of their artist (Pop, Synthwave), so with "related genres" on, a song whose title
# or album says Christmas, or is a well-known carol, counts as Christmas: "genre is not Christmas" keeps them out.
_SMART_SEASON = re.compile(r"(?<![a-z0-9])(?:christmas|xmas|x mas|navidad|jingle bells?|jingle bell rock|silent night|holy night|"
                           r"santa claus|santa baby|sleigh ride|let it snow|rudolph|mistletoe|deck the halls?|little drummer boy|"
                           r"winter wonderland|frosty the snowman|o come all ye faithful|hark the herald|o tannenbaum|feliz navidad|"
                           r"we wish you a merry|god rest ye|away in a manger|first noel|o little town of bethlehem)(?![a-z0-9])")

def _smart_seasonal(t):
    return bool(_SMART_SEASON.search(_smart_words(t.get("title")) + " | " + _smart_words(t.get("album"))))

def _smart_genre_in(x, q):
    """Whether genre `x` is genre `q` or one of its family (both as rule words, spaces as typed)."""
    if x == q or x.replace(" ", "") == q.replace(" ", ""): return True
    return q in _smart_genre_up(x)

def _smart_text(f, t):
    rel = t.get("rel_path") or ""
    if f == "artist":
        names = [t.get("display_artist"), t.get("artist")]
        names += [x for m in _SMART_TITLE_CREDIT.findall(str(t.get("title") or "")) for x in _SMART_ART_SPLIT.split(m)]   # "Song (feat. X)"
        for n in list(names): names += _SMART_ART_SPLIT.split(n) if n else []
        return [x for x in dict.fromkeys(str(n or "").strip() for n in names) if x]
    if f == "genre":
        g = str(t.get("genre") or "").strip()
        return [g] + [x.strip() for x in re.split(r"[;,/|]", g) if x.strip()] if g else []
    if f == "format": return [] if t.get("_item") else [Path(rel).suffix.lstrip(".")]
    return [str(t.get(f))] if t.get(f) else []

def _smart_year(t, lib=None):
    """A song's year, or its album's when the song has none (other songs on the album often do)."""
    m = _SMART_YEAR.search(str(t.get("date") or ""))
    if m: return int(m.group(1))
    if lib is None or t.get("_item"): return None
    if lib.get("_years_v") != lib["version"]:
        years = {}
        for al in lib["albums"].values():
            c = Counter(y for sid in al["songs"] for y in [_smart_year(lib["songs"][sid]["t"])] if y)
            if c: years[al["id"]] = c.most_common(1)[0][0]
        lib["_years"], lib["_years_v"] = years, lib["version"]
    sid = lib["by_rel"].get(t.get("rel_path"))
    return lib["_years"].get(lib["songs"][sid]["albumId"]) if sid else None

def _smart_number(f, t, listen, lib=None):
    if f in ("year", "decade"):
        y = _smart_year(t, lib)
        if y is None: return None
        return y if f == "year" else y // 10 * 10
    if f == "plays": return listen.get(t["rel_path"], (0, 0))[0]
    if f == "duration": return float(t["duration"]) / 60 if t.get("duration") else None
    return None

# Songs without a genre tag take their artist's genres: first what the artist's other songs here are tagged with, else
# (with the admin switch on) MusicBrainz's genres for the artist, looked up in the background a name at a time and kept
# for a month in config/artist_genres.json, so a rule finds them on the next look. Only those artists' names are sent.
ARTIST_GENRES_FILE = CONFIG_DIR / "artist_genres.json"
ARTIST_GENRES_TTL, ARTIST_GENRES_FAIL_TTL, ARTIST_GENRES_QUEUE = 30 * 86400, 86400, 500
_artist_genres = {"data": None, "queue": collections.deque(), "waiting": set(), "busy": False}
_artist_genres_lock = threading.Lock()

def _artist_genres_store():
    if _artist_genres["data"] is None:
        try: d = json.loads(ARTIST_GENRES_FILE.read_text(encoding="utf-8"))
        except Exception: d = {}
        _artist_genres["data"] = d if isinstance(d, dict) else {}
    return _artist_genres["data"]

def _smart_lib_artist_genres(lib):
    """{artist (rule words): [genres]} from the library's tagged songs: each artist's most used genres."""
    if lib.get("_artgenres_v") != lib["version"]:
        per = collections.defaultdict(Counter)
        for e in lib["songs"].values():
            gs = [x.strip() for x in re.split(r"[;,/|]", str(e["t"].get("genre") or "")) if x.strip()]
            if not gs: continue
            for a in _smart_text("artist", e["t"]): per[_smart_words(a)].update(gs)
        out = {}
        for a, c in per.items():
            top = c.most_common(1)[0][1]
            out[a] = [g for g, n in c.most_common(3) if n * 4 >= top]
        lib["_artgenres"], lib["_artgenres_v"] = out, lib["version"]
    return lib["_artgenres"]

def smart_artist_genres(t, lib=None):
    """The genres of a song's artists, for a song with no genre tag of its own ([] when nobody knows yet)."""
    lib = lib if lib is not None else ss_library()
    mine, arts = _smart_lib_artist_genres(lib), _smart_text("artist", t)
    for a in arts:
        if mine.get(_smart_words(a)): return list(mine[_smart_words(a)])
    if not arts or not cfg().get("smart_artist_genres_online", True): return []
    name = str(t.get("display_artist") or arts[0]).strip()
    key = _smart_words(name)
    if not key: return []
    with _artist_genres_lock:
        hit = _artist_genres_store().get(key)
        fresh = isinstance(hit, dict) and time.time() - float(hit.get("t") or 0) < (ARTIST_GENRES_TTL if hit.get("g") else ARTIST_GENRES_FAIL_TTL)
        if not fresh and key not in _artist_genres["waiting"] and len(_artist_genres["queue"]) < ARTIST_GENRES_QUEUE:
            _artist_genres["waiting"].add(key); _artist_genres["queue"].append(name)
            start = not _artist_genres["busy"] and not app.config.get("TESTING")
            if start: _artist_genres["busy"] = True
        else: start = False
    if start: threading.Thread(target=_artist_genres_work, name="artist-genres", daemon=True).start()
    return list(hit.get("g") or []) if isinstance(hit, dict) else []

def _artist_genres_online(name):
    """MusicBrainz's genres for an artist, most voted first ([] when it has none), or None when it couldn't be asked."""
    mbid = _mb_artist_id(name)
    if not mbid: return []
    d = http_json(f"{MB_API}/artist/{mbid}?inc=genres+tags&fmt=json", host_gap=1.1, timeout=8, retries=1,
                  agent=f"Axdio/{AXDIO_VERSION} ( https://github.com/xo907/axdio )")
    if not isinstance(d, dict): return None
    rows = [x for x in d.get("genres") or [] if isinstance(x, dict) and x.get("name")]
    if not rows:     # no genres voted yet: its tags that are genres Axdio knows ("seen live" isn't one)
        known = {_smart_gkey(g) for g in SMART_GENRE_LIST}
        rows = [x for x in d.get("tags") or [] if isinstance(x, dict) and _smart_gkey(x.get("name")) in known]
    rows.sort(key=lambda x: -int(x.get("count") or 0))
    return [str(x["name"]).title() if str(x["name"]).islower() else str(x["name"]) for x in rows[:5]]

def _artist_genres_work():
    """Looks up the waiting artists' genres one at a time (MusicBrainz asks for a second between calls), then stops."""
    while True:
        with _artist_genres_lock:
            if not _artist_genres["queue"]: _artist_genres["busy"] = False; return
            name = _artist_genres["queue"].popleft()
        key = _smart_words(name)
        try: got = _artist_genres_online(name)
        except Exception as ex:
            logging.info("Artist genres for a smart playlist: %s", ex); got = None
        with _artist_genres_lock:
            _artist_genres["waiting"].discard(key)
            store = _artist_genres_store()
            old = store.get(key) if isinstance(store.get(key), dict) else {}
            store[key] = {"t": time.time(), "g": got if got is not None else list(old.get("g") or [])}
            for k in sorted(store, key=lambda k: float(store[k].get("t") or 0))[:max(0, len(store) - 20000)]: store.pop(k, None)
            try: _save_json_file(ARTIST_GENRES_FILE, store)
            except Exception as ex: logging.warning("Couldn't save artist genres: %s", ex)

def _smart_leaves(rules):
    """Every rule of a playlist, the ones inside groups too."""
    for r in rules:
        if r["f"] == "group": yield from r["rules"]
        else: yield r

def _smart_match(rule, t, listen, liked, now, lib=None):
    if rule["f"] == "group":
        return (all if rule.get("match") == "all" else any)(_smart_match(r, t, listen, liked, now, lib) for r in rule["rules"])
    f, op, v, kind = rule["f"], rule["op"], rule.get("v"), SMART_FIELDS[rule["f"]]
    if kind == "text":
        vals, q = [_smart_words(x) for x in _smart_text(f, t)], _smart_words(v)
        if f == "genre":
            if not vals: vals = [_smart_words(x) for x in smart_artist_genres(t, lib)]   # untagged: the artist's genres
            vals, q = [_smart_genre(x) for x in vals], _smart_genre(q)
        if f == "genre" and op in ("is", "not") and rule.get("sub"):
            if _smart_seasonal(t): vals = vals + ["christmas"]      # "Silent Night 1985" on a synthwave album is Christmas too
            hit = bool(q) and any(_smart_genre_in(x, q) for x in vals)
        elif op in ("is", "not"):
            key = q.replace(" ", "")
            hit = any(x == q or (key and x.replace(" ", "") == key) for x in vals)
        elif op == "starts": hit = any(x.startswith(q) for x in vals)
        else: hit = bool(q) and any(q in x for x in vals)
        return not hit if op in ("not", "hasnot") else hit
    if kind == "number":
        x = _smart_number(f, t, listen, lib)
        if f == "decade" and op in ("is", "not"): v = int(v) // 10 * 10
        if x is None: return op == "not"
        if f == "duration" and op in ("is", "not") and float(v).is_integer(): same = int(x) == v   # "4 minutes" is 4:00–4:59
        else: same = round(x, 3) == v
        if op == "is": return same
        if op == "not": return not same
        if op == "gt": return x > v
        if op == "lt": return x < v
        lo, hi = sorted((v, rule.get("v2", v)))
        return lo <= x <= hi
    if kind == "date":
        ts = (t.get("mtime") or 0) if f == "added" else listen.get(t["rel_path"], (0, 0))[1]
        if op == "never": return not ts
        recent = bool(ts) and ts >= now - v * 86400
        return recent if op == "last" else not recent
    if kind == "similar":
        hit = any(_smart_words(x) in (rule.get("_names") or ()) for x in _smart_text("artist", t))
        return not hit if op == "not" else hit
    return (t["rel_path"] in liked) == bool(v)

# "Similar to" rules: the artists people who listen to the named ones also play. ListenBrainz knows that from everyone's
# listens (no key needed; MusicBrainz finds the artist's id first), Last.fm too when the admin gave it an API key. Only the
# names typed in the rule leave the server, and the answers are kept for a week (a failed look for an hour), on disk, so
# a playlist doesn't ask again every time it's opened. With the lookup off or nothing found, the artists this server
# relates (featured credits, compilations, what its listeners play together) are used instead.
SIMILAR_FILE = CONFIG_DIR / "similar_artists.json"
SIMILAR_TTL, SIMILAR_FAIL_TTL, SIMILAR_KEEP = 7 * 86400, 3600, 100
SMART_SIMILAR_N = (10, 25, 50)        # how many like each artist: closest, close, wider
MB_API = "https://musicbrainz.org/ws/2"
LB_LABS = "https://labs.api.listenbrainz.org/similar-artists/json"
LB_SIMILAR_ALGO = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30"
_similar = {"data": None}
_similar_lock = threading.Lock()
_similar_name_locks = collections.defaultdict(threading.Lock)

def _similar_store():
    if _similar["data"] is None:
        try: d = json.loads(SIMILAR_FILE.read_text(encoding="utf-8"))
        except Exception: d = {}
        _similar["data"] = d if isinstance(d, dict) else {}
    return _similar["data"]

def _mb_artist_id(name):
    """MusicBrainz's id for an artist name. Of the artists with that very name (spelling aside) or alias, the one most
    people listen to (ListenBrainz), so "Crosses" is Chino Moreno's band and not a namesake; else a sure best match."""
    q = urllib.parse.urlencode({"query": f'artist:"{name}" OR alias:"{name}"', "fmt": "json", "limit": 15})
    d = http_json(f"{MB_API}/artist?{q}", host_gap=1.1, timeout=8, retries=1, agent=f"Axdio/{AXDIO_VERSION} ( https://github.com/xo907/axdio )")
    arts = [a for a in (d or {}).get("artists") or [] if isinstance(a, dict) and a.get("id")] if isinstance(d, dict) else []
    want = _smart_words(name)
    same = [a for a in arts if _smart_words(a.get("name")) == want
            or any(_smart_words(x.get("name")) == want for x in a.get("aliases") or [] if isinstance(x, dict))][:8]
    if len(same) > 1:
        try: pop = _http_json(f"{LB_API}/popularity/artist", {"artist_mbids": [a["id"] for a in same]}, {"Content-Type": "application/json"}, timeout=8)
        except Exception: pop = None
        users = {p.get("artist_mbid"): int(p.get("total_user_count") or 0) for p in pop if isinstance(p, dict)} if isinstance(pop, list) else {}
        same.sort(key=lambda a: -users.get(a["id"], 0))     # stable: MusicBrainz's order when ListenBrainz can't say
    best = same[0] if same else (arts[0] if arts and int(arts[0].get("score") or 0) >= 95 else None)
    return best["id"] if best else None

def _similar_online(name):
    """[(artist, how alike 0–1)] from ListenBrainz and Last.fm, most alike first, or None when neither answered."""
    lists, answered = [], False
    mbid = _mb_artist_id(name)
    if mbid:
        q = urllib.parse.urlencode({"artist_mbids": mbid, "algorithm": LB_SIMILAR_ALGO})
        try: d = _http_json(f"{LB_LABS}?{q}", timeout=10)
        except Exception: d = None
        if isinstance(d, list):
            answered = True
            rows = [(str(a.get("name") or ""), float(a.get("score") or 0)) for a in d if isinstance(a, dict) and a.get("name")]
            top = max([s for _, s in rows] or [1]) or 1
            lists.append([(n, s / top) for n, s in rows])
    if cfg().get("lastfm_api_key"):
        try: d = _lastfm("artist.getSimilar", {"artist": name, "limit": SIMILAR_KEEP, "autocorrect": 1}, signed=False)
        except Exception: d = None
        arts = ((d or {}).get("similarartists") or {}).get("artist") if isinstance(d, dict) else None
        if isinstance(arts, list):
            answered = True
            out = []
            for a in arts:
                try: out.append((str(a.get("name") or ""), float(a.get("match") or 0)))
                except (TypeError, ValueError, AttributeError): pass
            lists.append([x for x in out if x[0]])
    if not answered: return None
    merged, own = {}, _smart_words(name)
    for rows in lists:   # taken in turn from each list, so both have their say; the best score of the two is kept
        for i, (n, s) in enumerate(rows):
            k = _smart_words(n)
            if not k or k == own: continue
            rank = merged.get(k, (n, 0, 1e9))
            merged[k] = (rank[0], max(rank[1], s), min(rank[2], i))
    order = sorted(merged.values(), key=lambda x: (x[2], -x[1]))
    return [(n, round(s, 3)) for n, s, _ in order[:SIMILAR_KEEP]]

def _similar_local(name):
    """The artists this server relates to one (featured credits, compilations, listeners who play both), most first."""
    try: R = share_relations()
    except Exception: return []
    key = str(name or "").strip().lower()
    rel = R["rel"].get(key)
    if rel is None:
        want = _smart_words(name)
        key = next((a for a in R["rel"] if _smart_words(a) == want), None)
        rel = R["rel"].get(key) if key else None
    return [a for a, _ in (rel or Counter()).most_common(SIMILAR_KEEP)]

def similar_artist_names(name):
    """The artists most like one, most alike first: ([names], where from: "listenbrainz" or "library")."""
    key = _smart_words(name)
    if not key: return [], "library"
    if cfg().get("smart_similar_online", True):
        with _similar_name_locks[key]:      # one look per name at a time; the others wait for its answer
            with _similar_lock: hit = _similar_store().get(key)
            fresh = isinstance(hit, dict) and time.time() - float(hit.get("t") or 0) < (SIMILAR_TTL if hit.get("ok") else SIMILAR_FAIL_TTL)
            if not fresh:
                got = _similar_online(name)
                hit = {"t": time.time(), "ok": got is not None, "names": [n for n, _ in got or []]}
                if got is None and isinstance(_similar_store().get(key), dict) and _similar_store()[key].get("names"):
                    hit["names"] = _similar_store()[key]["names"]      # keep the last good answer while the services are away
                with _similar_lock:
                    store = _similar_store()
                    store[key] = hit
                    for k in sorted(store, key=lambda k: float(store[k].get("t") or 0))[:max(0, len(store) - 2000)]: store.pop(k, None)
                    try: _save_json_file(SIMILAR_FILE, store)
                    except Exception as ex: logging.warning("Couldn't save similar artists: %s", ex)
        if hit.get("names"): return list(hit["names"]), "listenbrainz"
    return _similar_local(name), "library"

# Side projects: for a band, its members (as solo artists) and their other bands; for a person, the bands they're in
# ("Deftones" brings Crosses, Team Sleep and Palms through Chino Moreno). From MusicBrainz's artist relationships, kept
# a month with the similar artists (a failed look for an hour). Only the names in the rule are sent.
SIDE_TTL, SIDE_MEMBERS, SIDE_MAX = 30 * 86400, 6, 24

def _mb_artist_rels(mbid):
    d = http_json(f"{MB_API}/artist/{urllib.parse.quote(mbid)}?inc=artist-rels&fmt=json", host_gap=1.1, timeout=8, retries=1,
                  agent=f"Axdio/{AXDIO_VERSION} ( https://github.com/xo907/axdio )")
    if not isinstance(d, dict): return None
    return [r for r in d.get("relations") or [] if isinstance(r, dict) and r.get("type") == "member of band"
            and isinstance(r.get("artist"), dict) and r["artist"].get("id")], str(d.get("type") or "")

def _mb_name(a):
    """An artist's name as people type it: "†††" is filed as Crosses."""
    n = str(a.get("name") or "").strip()
    return n if _smart_words(n) else str(a.get("sort-name") or "").strip()

def _side_projects_online(name):
    """[names] of a band's members and their other bands, or a person's bands; None when MusicBrainz didn't answer."""
    mbid = _mb_artist_id(name)
    if not mbid: return []
    got = _mb_artist_rels(mbid)
    if got is None: return None
    rels, kind = got
    out = []
    if kind == "Person": out = [_mb_name(r["artist"]) for r in rels if r.get("direction") == "forward"]
    else:
        members = {}
        for r in sorted((r for r in rels if r.get("direction") == "backward"), key=lambda r: r.get("ended") is True):   # current members first
            members.setdefault(r["artist"]["id"], r["artist"])
        for m in list(members.values())[:SIDE_MEMBERS]:
            mine = _mb_artist_rels(m["id"])
            bands = [_mb_name(r["artist"]) for r in (mine or ([], ""))[0] if r.get("direction") == "forward" and r["artist"].get("id") != mbid]
            out += bands + [_mb_name(m)]
    own = _smart_words(name)
    return [x for x in dict.fromkeys(str(n or "").strip() for n in out) if x and _smart_words(x) != own][:SIDE_MAX]

def side_project_names(name):
    """A band's members' other bands and solo work, or a person's bands: [names] (empty with the lookup off)."""
    key = _smart_words(name)
    if not key or not cfg().get("smart_similar_online", True): return []
    skey = "side:" + key
    with _similar_name_locks[skey]:
        with _similar_lock: hit = _similar_store().get(skey)
        if isinstance(hit, dict) and time.time() - float(hit.get("t") or 0) < (SIDE_TTL if hit.get("ok") else SIMILAR_FAIL_TTL):
            return list(hit.get("names") or [])
        got = _side_projects_online(name)
        old = hit.get("names") if isinstance(hit, dict) else None
        hit = {"t": time.time(), "ok": got is not None, "names": got if got is not None else (old or [])}
        with _similar_lock:
            _similar_store()[skey] = hit
            try: _save_json_file(SIMILAR_FILE, _similar_store())
            except Exception as ex: logging.warning("Couldn't save side projects: %s", ex)
    return list(hit["names"])

def _smart_lib_artists(lib):
    """Every artist the library's songs credit, as rule words."""
    if lib.get("_artnames_v") != lib["version"]:
        lib["_artnames"] = {_smart_words(x) for e in lib["songs"].values() for x in _smart_text("artist", e["t"])}
        lib["_artnames_v"] = lib["version"]
    return lib["_artnames"]

def smart_similar_artists(v):
    """The artists a "similar to" rule names: "Deftones, Crosses" is two; a name with a comma in it the library has
    (Tyler, the Creator) stays one."""
    whole = re.sub(r"\s+", " ", str(v or "")).strip()
    if "," not in whole and ";" not in whole: return [whole] if whole else []
    if _smart_words(whole) in _smart_lib_artists(ss_library()): return [whole]
    return list(dict.fromkeys(p.strip() for p in re.split(r"[,;]", whole) if p.strip()))[:10]

def smart_similar_resolve(rule, side_out=None):
    """A "similar to" rule's artists, most alike first (the named ones themselves first when they're included, then
    their side projects when asked for), and where the list came from. The side projects also go into `side_out`."""
    named = smart_similar_artists(rule.get("v"))
    n = rule.get("n") or SMART_SIMILAR_N[1]
    out, srcs = [], set()
    for name in named:
        names, src = similar_artist_names(name)
        srcs.add(src)
        out.append(names[:n])
    order = list(named) if rule.get("self", True) else []
    if rule.get("side") and rule.get("op", "is") == "is":
        side = [side_project_names(name) for name in named]
        for i in range(max([len(x) for x in side] or [0])): order += [x[i] for x in side if i < len(x)]
        if side_out is not None: side_out.extend(dict.fromkeys(x for xs in side for x in xs))
    for i in range(max([len(x) for x in out] or [0])):     # one from each named artist's list in turn
        order += [x[i] for x in out if i < len(x)]
    seen, names = set(), []
    skip = set() if rule.get("self", True) else {_smart_words(x) for x in named}
    for x in order:
        k = _smart_words(x)
        if k and k not in seen and k not in skip: seen.add(k); names.append(x)
    return names, ("listenbrainz" if "listenbrainz" in srcs else "library")

# External music: with a library source turned on (the Downloader's, say) and usable by the listener, a smart playlist
# also takes in songs that aren't in the library yet, unless it's told not to ("ext": false). They're the listener's
# liked External songs, and what the sources have for the names its rules ask for ("artist is Radiohead" looks up
# Radiohead), each checked against every rule like a library song. Sources' answers are kept a while for everyone
# (_source_call), so a playlist doesn't ask them again on every look. Songs the library has are the library's.
SMART_EXT_TERMS, SMART_EXT_ALBUMS = 3, 3     # names looked up per playlist; an artist's albums read per source
SMART_EXT_SIMILAR, SMART_EXT_SIMILAR_SONGS = 12, 10   # "similar to" artists looked up per playlist; their songs taken
SMART_EXT_GENRES, SMART_EXT_GENRE_SONGS = 2, 30         # genres looked up per playlist; songs taken from each answer

def smart_ext_sources(pl=None):
    """The library sources a smart playlist (or any, without one) takes External songs from, for whoever is asking."""
    if pl is not None and pl.get("ext") is False: return []
    return usable_sources()

def _smart_ext_terms(pl, rules=None, match=None):
    """What to look up for a playlist: (field, name) of its artist, album and title rules that say "is" or "contains".
    When songs must match all rules, one name is enough (every song has to match it anyway): the artist's, if any. A group
    of rules counts the same way: "any of" needs all its names, "all of" one."""
    order = ("artist", "album", "title")
    rules, match = (pl["rules"], pl.get("match")) if rules is None else (rules, match)
    terms = [(r["f"], str(r.get("v") or "")) for r in rules
             if r["f"] in order and r["op"] in ("is", "has") and len(str(r.get("v") or "").strip()) >= 2]
    if match != "any" and terms: return sorted(terms, key=lambda x: order.index(x[0]))[:1]
    groups = [x for x in (_smart_ext_terms(None, g["rules"], g.get("match")) for g in rules if g["f"] == "group") if x]
    if match != "any": return groups[0][:SMART_EXT_TERMS] if groups else []     # every group has to match: one is enough
    return (terms + [x for g in groups for x in g])[:SMART_EXT_TERMS]

def _smart_ext_similar(pl):
    """The artists whose songs a playlist's "similar to" rules bring in from the sources: the most alike first, a few."""
    lists = [r.get("_list") or [] for r in _smart_leaves(pl["rules"]) if r["f"] == "similar" and r["op"] == "is"]
    names, seen = [], set()
    for i in range(max([len(x) for x in lists] or [0])):
        for x in lists:
            if i < len(x) and _smart_words(x[i]) not in seen: seen.add(_smart_words(x[i])); names.append(x[i])
    return names[:SMART_EXT_SIMILAR]

def _smart_ext_genres(pl):
    """The genres a playlist's rules ask for ("genre is Shoegaze", "genre contains phonk"), to search the sources for when
    nothing more particular (an artist, album or title, similar artists) says what to look up."""
    out = [str(r.get("v") or "").strip() for r in _smart_leaves(pl["rules"]) if r["f"] == "genre" and r["op"] in ("is", "has", "starts")]
    return list(dict.fromkeys(g for g in out if len(g) >= 2))[:SMART_EXT_GENRES]

def _smart_ext_items(username, pl, srcs, hints=None):
    """Candidate External songs for a playlist: [source song item], liked ones first. Songs found by searching for a genre
    and saying none of their own go in `hints` ({path: that genre}), so the genre rule takes them."""
    by_src = {s["id"]: s for s in srcs}
    with users_lock: likes = ((users_data.get(username) or {}).get("preferences") or {}).get("external_likes")
    out = []
    for path, it in (likes.items() if isinstance(likes, dict) else []):
        m = SOURCE_PATH_RE.match(str(path))
        if m and m.group(1) in by_src and isinstance(it, dict):
            item = _source_item(by_src[m.group(1)], "song", dict(it, id=m.group(2)))
            if not item: continue
            if str(it.get("cover") or "").startswith(f"/api/sources/{m.group(1)}/art?"): item["cover"] = it["cover"]  # signed already
            out.append(item)
    terms = _smart_ext_terms(pl)
    if not terms or pl.get("match") == "any":     # songs by the artists a "similar to" rule found: their top songs
        for name in _smart_ext_similar(pl):
            want = _norm(name)
            for src in srcs:
                d, _ = _source_call(src, src["search"], name, ttl=3600)
                d = d if isinstance(d, dict) else {}
                found = [s for s in _source_list(src, "song", d.get("songs"), 20) if _norm((s.get("artists") or [""])[0]) == want]
                if src.get("artist"):
                    for ar in _source_list(src, "artist", d.get("artists"), 5):
                        if _norm(ar.get("name")) != want: continue
                        page, _ = _source_call(src, src["artist"], ar["id"], ttl=3600)
                        found += _source_list(src, "song", (page or {}).get("songs") if isinstance(page, dict) else None)
                        break
                out += found[:SMART_EXT_SIMILAR_SONGS]
    if not terms and not _smart_ext_similar(pl) or pl.get("match") == "any":     # a genre: what the sources find for it
        for g in _smart_ext_genres(pl):
            for src in srcs:
                d, _ = _source_call(src, src["search"], g, ttl=3600)
                found = _source_list(src, "song", (d if isinstance(d, dict) else {}).get("songs"), SMART_EXT_GENRE_SONGS)
                if hints is not None:
                    for it in found:
                        if not str(it.get("genre") or "").strip(): hints.setdefault(it["path"], g)
                out += found
    for f, name in terms:
        want = _norm(name)
        for src in srcs:
            d, _ = _source_call(src, src["search"], name, ttl=900)
            d = d if isinstance(d, dict) else {}
            out += _source_list(src, "song", d.get("songs"), 50)
            if f == "artist" and src.get("artist"):
                for ar in _source_list(src, "artist", d.get("artists"), 5):
                    if _norm(ar.get("name")) != want: continue
                    page, _ = _source_call(src, src["artist"], ar["id"], ttl=3600)
                    page = page if isinstance(page, dict) else {}
                    out += _source_list(src, "song", page.get("songs"))
                    if src.get("album"):
                        for al in _source_list(src, "album", (page.get("albums") or []) + (page.get("singles") or []))[:SMART_EXT_ALBUMS]:
                            a, _ = _source_call(src, src["album"], al["id"], ttl=3600)
                            out += _source_list(src, "song", (a or {}).get("songs") if isinstance(a, dict) else None)
                    break
            elif f == "album" and src.get("album"):
                for al in _source_list(src, "album", d.get("albums"), 5):
                    if _norm(al.get("title")) != want: continue
                    a, _ = _source_call(src, src["album"], al["id"], ttl=3600)
                    out += _source_list(src, "song", (a or {}).get("songs") if isinstance(a, dict) else None)
                    break
    return out

def _smart_lib_keys(lib):
    """(title, artist) of every library song, to tell which External songs the library has already."""
    if lib.get("_keys_v") != lib["version"]:
        lib["_keys"] = {(_norm(e["t"].get("title")), _norm(e["t"].get("display_artist") or e["t"].get("artist")))
                        for e in lib["songs"].values()}
        lib["_keys_v"] = lib["version"]
    return lib["_keys"]

def _smart_ext_song(it):
    """A source's song in the shape the rules read."""
    arts = [str(a) for a in it.get("artists") or [] if a]
    return {"rel_path": it["path"], "title": it.get("title") or "", "artist": ", ".join(arts), "display_artist": arts[0] if arts else "",
            "album": str(it.get("album") or ""), "duration": it.get("duration") if isinstance(it.get("duration"), (int, float)) else 0,
            "date": str(it.get("year") or it.get("date") or "")[:10], "genre": str(it.get("genre") or ""), "mtime": 0,
            "track_number": str(it.get("track") or ""), "_item": it}

def smart_resolved(pl, similar_out=None):
    """The playlist with each "similar to" rule's artists worked out (as "_names", a copy: the saved rules stay as they
    are); with `similar_out`, {rule's place ("2", or "2.1" inside a group): {"artists": [...], "from": ...}} for the editor."""
    if not any(r["f"] == "similar" for r in _smart_leaves(pl["rules"])) or pl.get("_resolved"): return pl
    def resolve(rules, at=""):
        out = []
        for i, r in enumerate(rules):
            if r["f"] == "group": r = dict(r, rules=resolve(r["rules"], f"{i}."))
            elif r["f"] == "similar":
                side = []
                names, src = smart_similar_resolve(r, side)
                r = dict(r, _names=frozenset(_smart_words(x) for x in names), _list=names)
                if similar_out is not None: similar_out[f"{at}{i}"] = {"artists": names, "from": src, "named": smart_similar_artists(r.get("v")), "side": side}
            out.append(r)
        return out
    return dict(pl, rules=resolve(pl["rules"]), _resolved=True)

def smart_songs(username, pl, ext_out=None, per_rule=None, similar_out=None):
    """The songs in a smart playlist right now, as rel paths in its order: the library's, and External songs ("@<source>/<id>")
    when the playlist takes them; those songs' items (as the sources gave them) go into `ext_out`. With a `per_rule` list,
    how many songs each rule lets through on its own is counted into it (the editor shows it next to the rule)."""
    lib = ss_library()
    with users_lock: liked = set((users_data.get(username) or {}).get("liked_songs") or [])
    needs_listening = any(r["f"] in ("plays", "played") for r in _smart_leaves(pl["rules"])) or pl["sort"] in ("plays", "played")
    listen = _smart_listening(username) if needs_listening else {}
    now, test = time.time(), (all if pl.get("match") != "any" else any)
    pl = smart_resolved(pl, similar_out)
    seen, hits = set(), []
    # per_rule: a number per rule; a group's is [songs the group lets through, [its rules' own numbers]].
    if per_rule is not None: per_rule[:] = [[0, [0] * len(r["rules"])] if r["f"] == "group" else 0 for r in pl["rules"]]
    def passes(t):
        if not pl["rules"]: return True
        if per_rule is None: return test(_smart_match(r, t, listen, liked, now, lib) for r in pl["rules"])
        res = []
        for i, r in enumerate(pl["rules"]):
            if r["f"] == "group":
                sub = [_smart_match(x, t, listen, liked, now, lib) for x in r["rules"]]
                ok = (all if r.get("match") == "all" else any)(sub)
                per_rule[i][0] += ok
                for j, y in enumerate(sub): per_rule[i][1][j] += y
            else:
                ok = _smart_match(r, t, listen, liked, now, lib)
                per_rule[i] += ok
            res.append(ok)
        return test(res)
    for e in lib["songs"].values():
        t = e["t"]
        if t["rel_path"] in seen: continue
        seen.add(t["rel_path"])
        if passes(t): hits.append(t)
    srcs = smart_ext_sources(pl)
    if srcs:
        with users_lock: ext_liked = ((users_data.get(username) or {}).get("preferences") or {}).get("external_likes")
        liked |= set(ext_liked) if isinstance(ext_liked, dict) else set()
        keys, hints = _smart_lib_keys(lib), {}
        for it in _smart_ext_items(username, pl, srcs, hints):
            t = _smart_ext_song(it)
            if not t["genre"] and hints.get(t["rel_path"]): t["genre"] = hints[t["rel_path"]]
            if t["rel_path"] in seen or (it.get("rel") and it["rel"] in lib["by_rel"]): continue
            if (_norm(t["title"]), _norm(t["display_artist"])) in keys: continue
            seen.add(t["rel_path"])
            if passes(t): hits.append(t)
    s = pl.get("sort", "added")
    name = lambda t: (t.get("title") or "").lower()
    year = lambda t: (t.get("date") or "")[:10]
    if s == "random":
        random.Random(f"{pl['id']}:{datetime.now():%Y-%m-%d}").shuffle(hits)  # a new order each day, not on every look
    elif s == "title": hits.sort(key=name)
    elif s == "artist": hits.sort(key=lambda t: ((t.get("artist") or "").lower(), (t.get("album") or "").lower(), (_track_no(t) or 999)))
    elif s == "album": hits.sort(key=lambda t: ((t.get("album") or "").lower(), (_track_no(t) or 999)))
    elif s == "year_new": hits.sort(key=lambda t: (year(t) or "0", t.get("mtime") or 0), reverse=True)
    elif s == "year_old": hits.sort(key=lambda t: (year(t) or "9999", (t.get("album") or "").lower(), (_track_no(t) or 999)))
    elif s == "plays": hits.sort(key=lambda t: (-listen.get(t["rel_path"], (0, 0))[0], -(listen.get(t["rel_path"], (0, 0))[1])))
    elif s == "played": hits.sort(key=lambda t: -(listen.get(t["rel_path"], (0, 0))[1]))
    elif s in ("longest", "shortest"): hits.sort(key=lambda t: float(t.get("duration") or 0), reverse=s == "longest")
    else: hits.sort(key=lambda t: (-(t.get("mtime") or 0), (t.get("album") or "").lower(), (_track_no(t) or 999)))
    if pl.get("limit"): hits = hits[:pl["limit"]]
    if ext_out is not None: ext_out.update((t["rel_path"], t["_item"]) for t in hits if t.get("_item"))
    return [t["rel_path"] for t in hits]

def smart_view(username, pl, per_rule=None, similar_out=None):
    ext = {}
    rels = smart_songs(username, pl, ext, per_rule, similar_out)
    lib = ss_library()
    secs = sum(float(lib["songs"][lib["by_rel"][r]]["t"].get("duration") or 0) for r in rels if r in lib["by_rel"])
    secs += sum(float(it.get("duration") or 0) for it in ext.values() if isinstance(it.get("duration"), (int, float)))
    return dict(pl, ext=pl.get("ext") is not False, rels=rels, duration=round(secs), items=ext)

def smart_list(username):
    with users_lock: return [dict(p) for p in (users_data.get(username) or {}).get("smart_playlists") or [] if isinstance(p, dict)]

def smart_get(username, pid):
    return next((p for p in smart_list(username) if p.get("id") == pid), None)

@app.route("/api/smart-playlists", methods=["GET", "POST"])
def smart_playlists_api():
    u = _me()
    if request.method == "GET":
        genres = smart_genres()
        return jsonify({"playlists": [smart_view(u, p) for p in smart_list(u)], "genres": genres,
                        "more_genres": smart_genre_list(genres), "external": [s["name"] for s in smart_ext_sources()]})
    pl, err = smart_clean(request.get_json(silent=True))
    if err: return jsonify({"error": err}), 400
    with users_lock:
        mine = users_data[u].setdefault("smart_playlists", [])
        if len(mine) >= SMART_MAX: return jsonify({"error": f"You can have up to {SMART_MAX} smart playlists."}), 400
        pl["created"] = pl["updated"] = time.time()
        mine.append(pl)
        save_users(u)
    return jsonify(smart_view(u, pl))

@app.route("/api/smart-playlists/preview", methods=["POST"])
def smart_playlists_preview():
    u = _me()
    pl, err = smart_clean(dict(request.get_json(silent=True) or {}, name="Preview"), keep_id="preview")
    if err: return jsonify({"error": err}), 400
    per_rule, similar = [], {}
    v = smart_view(u, pl, per_rule, similar)
    # For each "similar to" rule, the artists it found, the ones with songs here first, so the editor can say who's in.
    have = set(_smart_lib_artists(ss_library()))
    have.update(_smart_words(a) for it in v["items"].values() for a in it.get("artists") or [] if a)
    sim = {}
    for i, x in similar.items():
        here = [a for a in x["artists"] if _smart_words(a) in have]
        named = {_smart_words(a) for a in x["named"]}
        side = {_smart_words(a) for a in x.get("side") or []} - named
        sim[str(i)] = {"from": x["from"], "count": len([a for a in x["artists"] if _smart_words(a) not in named | side]),
                       "here_count": len([a for a in here if _smart_words(a) not in side | named]), "here": [a for a in here if _smart_words(a) not in side | named][:12],
                       "others": [a for a in x["artists"] if _smart_words(a) not in have | side | named][:12]}
        if x.get("side"): sim[str(i)]["side"] = [a for a in x["side"] if _smart_words(a) in have and _smart_words(a) not in named][:12]
    return jsonify({"count": len(v["rels"]), "duration": v["duration"], "rels": v["rels"][:50], "external": len(v["items"]),
                    "per_rule": per_rule, "similar": sim,
                    "items": {r: v["items"][r] for r in v["rels"][:50] if r in v["items"]}})

def _smart_ago(ts, now):
    d = int((now - ts) // 86400)
    return "today" if d < 1 else "yesterday" if d == 1 else f"{d} days ago"

def _smart_fact(rule, t, listen, liked, now, lib):
    """What a song has for a rule, in words, so "why (not)" can say it: "Genre: Synthwave", "Last played 3 days ago"."""
    f = rule["f"]
    if f == "genre":
        g = _smart_text("genre", t)[:1]
        if g: return f"Genre: {g[0]}"
        art = smart_artist_genres(t, lib)
        return f"No genre tag; its artist's: {', '.join(art[:3])}" if art else "No genre tag"
    if f in ("artist", "album", "title"):
        v = _smart_text(f, t)
        return f"{f.capitalize()}: {', '.join(v[:4])}" if v else f"No {f}"
    if f == "format":
        v = _smart_text("format", t)
        return f"Format: {v[0].upper()}" if v else "External song (no file format)"
    if f in ("year", "decade"):
        y = _smart_year(t, lib)
        return "No year" if y is None else f"Year: {y}"
    if f == "plays":
        n = listen.get(t["rel_path"], (0, 0))[0]
        return f"You've played it {n} time{'' if n == 1 else 's'}"
    if f == "played":
        ts = listen.get(t["rel_path"], (0, 0))[1]
        return f"Last played {_smart_ago(ts, now)}" if ts else "Never played"
    if f == "added":
        ts = t.get("mtime") or 0
        return f"Added {_smart_ago(ts, now)}" if ts else "No date added"
    if f == "liked": return "Liked" if t["rel_path"] in liked else "Not liked"
    if f == "duration":
        d = float(t.get("duration") or 0)
        return f"Length: {int(d // 60)}:{int(d % 60):02d}" if d else "No length"
    if f == "similar":
        names = rule.get("_names") or ()
        who = next((a for a in _smart_text("artist", t) if _smart_words(a) in names), None)
        return f"{who} is among the {len(rule.get('_list') or [])} artists this rule found" if who else \
            f"Not by one of the {len(rule.get('_list') or [])} artists this rule found"
    return ""

@app.route("/api/smart-playlists/explain", methods=["POST"])
def smart_playlists_explain():
    """Why a song is in a smart playlist (being edited), or why not: each rule, whether the song passes it and what the
    song has for it, and whether the size limit leaves it out."""
    u = _me()
    body = request.get_json(silent=True) or {}
    pl, err = smart_clean(dict(body, name="Preview"), keep_id="preview")
    if err: return jsonify({"error": err}), 400
    rel = str(body.get("rel") or "")
    lib = ss_library()
    v = smart_view(u, pl)
    if rel in lib["by_rel"]: t = lib["songs"][lib["by_rel"][rel]]["t"]
    elif rel in v["items"]: t = _smart_ext_song(v["items"][rel])
    else: return jsonify({"error": "That song isn't in the library."}), 404
    with users_lock: liked = set((users_data.get(u) or {}).get("liked_songs") or [])
    with users_lock: ext_liked = ((users_data.get(u) or {}).get("preferences") or {}).get("external_likes")
    liked |= set(ext_liked) if isinstance(ext_liked, dict) else set()
    listen, now, pl = _smart_listening(u), time.time(), smart_resolved(pl)
    def one(r):
        if r["f"] == "group":
            sub = [one(x) for x in r["rules"]]
            return {"ok": (all if r["match"] == "all" else any)(x["ok"] for x in sub), "match": r["match"], "rules": sub}
        return {"ok": bool(_smart_match(r, t, listen, liked, now, lib)), "has": _smart_fact(r, t, listen, liked, now, lib)}
    rules = [one(r) for r in pl["rules"]]
    passes = not rules or (all if pl["match"] != "any" else any)(r["ok"] for r in rules)
    inside = rel in v["rels"]
    return jsonify({"rel": rel, "title": t.get("title") or "", "artist": t.get("display_artist") or t.get("artist") or "",
                    "in": inside, "passes": passes, "limited": passes and not inside and bool(pl.get("limit")), "rules": rules})

@app.route("/api/smart-playlists/<pid>", methods=["GET", "POST", "DELETE"])
def smart_playlist_api(pid):
    u = _me()
    pl = smart_get(u, pid)
    if not pl: return jsonify({"error": "That smart playlist isn't there anymore."}), 404
    if request.method == "GET": return jsonify(smart_view(u, pl))
    if request.method == "DELETE":
        with users_lock:
            users_data[u]["smart_playlists"] = [p for p in users_data[u].get("smart_playlists") or [] if p.get("id") != pid]
            save_users(u)
        return jsonify({"deleted": True, "id": pid})
    new, err = smart_clean(request.get_json(silent=True), keep_id=pid)
    if err: return jsonify({"error": err}), 400
    new.update(created=pl.get("created") or time.time(), updated=time.time())
    with users_lock:
        users_data[u]["smart_playlists"] = [new if p.get("id") == pid else p for p in users_data[u].get("smart_playlists") or []]
        save_users(u)
    return jsonify(smart_view(u, new))

# A standard list of genres and styles (MusicBrainz/Discogs-like) for the rule editor's suggestions, so a genre rule can
# be written for music the library doesn't have tagged yet (External music, a future album). Free text still works.
SMART_GENRE_LIST = tuple(g.strip() for g in """
Rock, Alternative Rock, Indie Rock, Hard Rock, Classic Rock, Soft Rock, Prog Rock, Progressive Rock, Psychedelic Rock,
Garage Rock, Post-Rock, Math Rock, Noise Rock, Art Rock, Glam Rock, Southern Rock, Blues Rock, Folk Rock, Country Rock,
Stoner Rock, Space Rock, Krautrock, Surf Rock, Rockabilly, Heartland Rock, Arena Rock, Grunge, Post-Grunge, Britpop,
Shoegaze, Dream Pop, Slowcore, Sadcore, Jangle Pop, Power Pop, Indie Pop, Twee Pop, Indie Folk, Lo-Fi Indie, Madchester,
Punk, Punk Rock, Pop Punk, Skate Punk, Hardcore, Hardcore Punk, Post-Hardcore, Melodic Hardcore, Post-Punk,
Post-Punk Revival, Gothic Rock, Deathrock, Darkwave, Coldwave, Minimal Wave, New Wave, No Wave, Ska, Ska Punk,
Two Tone, Emo, Midwest Emo, Screamo, Emo Rap, Emocore, Folk Punk, Celtic Punk, Street Punk, Oi!, Crust Punk, Riot Grrrl,
Metal, Heavy Metal, Thrash Metal, Death Metal, Melodic Death Metal, Black Metal, Atmospheric Black Metal, Doom Metal,
Sludge Metal, Stoner Metal, Power Metal, Speed Metal, Symphonic Metal, Gothic Metal, Folk Metal, Viking Metal,
Progressive Metal, Djent, Nu Metal, Alternative Metal, Metalcore, Deathcore, Mathcore, Grindcore, Industrial Metal,
Post-Metal, Groove Metal, Glam Metal, Drone Metal, Blackgaze, Rap Metal, Funk Metal,
Pop, Dance Pop, Electropop, Synth-Pop, Teen Pop, Art Pop, Chamber Pop, Baroque Pop, Sophisti-Pop, Bubblegum Pop,
Hyperpop, Bedroom Pop, Indie Electronic, Chillwave, Vaporwave, Future Funk, City Pop, J-Pop, K-Pop, C-Pop, Mandopop,
Cantopop, Europop, Eurodance, Italo Disco, Schlager, Chanson, French Pop, Latin Pop, Pop Rock, Power Ballad, Soft Pop,
Adult Contemporary, Yacht Rock, Sunshine Pop, Psychedelic Pop, Neo-Psychedelia, Electroclash, Nu-Disco,
Hip Hop, Rap, East Coast Hip Hop, West Coast Hip Hop, Southern Hip Hop, Boom Bap, Golden Age Hip Hop,
Gangsta Rap, G-Funk, Hardcore Hip Hop, Conscious Hip Hop, Political Hip Hop, Alternative Hip Hop, Abstract Hip Hop,
Jazz Rap, Experimental Hip Hop, Underground Hip Hop, Trap, Drill, UK Drill, Chicago Drill, Brooklyn Drill, Grime,
UK Hip Hop, Crunk, Snap, Hyphy, Bounce, Phonk, Drift Phonk, Memphis Rap, Horrorcore, Cloud Rap, Mumble Rap, SoundCloud Rap,
Rage, Plugg, Pluggnb, Lo-Fi Hip Hop, Chillhop, Trip Hop, Instrumental Hip Hop, Turntablism, Pop Rap, Latin Trap,
French Hip Hop, German Hip Hop, Afroswing, Christian Hip Hop, Nerdcore,
R&B, Contemporary R&B, Alternative R&B, Neo Soul, Soul, Northern Soul, Southern Soul, Motown, Philly Soul, Psychedelic Soul,
Funk, P-Funk, Disco, Post-Disco, Boogie, New Jack Swing, Quiet Storm, Gospel, Doo-Wop, Rhythm and Blues,
Electronic, Electronica, Dance, EDM, House, Deep House, Tech House, Progressive House, Acid House, Chicago House,
Garage House, Future House, Bass House, Tropical House, Electro House, Big Room, French House, Afro House, Amapiano,
Lo-Fi House, Microhouse, Minimal Techno, Techno, Detroit Techno, Acid Techno, Hard Techno, Industrial Techno, Dub Techno,
Trance, Progressive Trance, Uplifting Trance, Psytrance, Goa Trance, Hard Trance, Hardstyle, Hardcore Techno, Gabber,
Happy Hardcore, Drum and Bass, Liquid Drum and Bass, Neurofunk, Jungle, Breakbeat, Big Beat, Breakcore, UK Garage,
2-Step, Speed Garage, Bassline, Dubstep, Brostep, Riddim, Future Bass, Future Garage, Footwork, Juke, Jersey Club,
Baltimore Club, Electro, Electro-Funk, Synthwave, Retrowave, Outrun, Darksynth, Dark Synthwave, Cyberpunk, Witch House,
EBM, Industrial, Aggrotech, Futurepop, Ambient, Dark Ambient, Ambient Techno, Space Ambient, Drone, Downtempo, Chillout,
Lounge, Nu Jazz, Glitch, IDM, Glitch Hop, Wonky, Leftfield, Experimental, Noise, Harsh Noise, Musique Concrete,
Sound Collage, Plunderphonics, Hauntology, Lo-Fi, Bitpop, Chiptune, 8-Bit, Video Game Music, Moombahton, Dancehall,
Reggaeton, Dembow, Baile Funk, Funk Carioca, Kuduro, Gqom, Afrobeats, Afrobeat, Highlife, Soukous, Jùjú, Mbalax,
Reggae, Roots Reggae, Dub, Lovers Rock, Rocksteady, Ragga, Calypso, Soca, Zouk, Kompa,
Jazz, Smooth Jazz, Cool Jazz, Bebop, Hard Bop, Post-Bop, Modal Jazz, Free Jazz, Avant-Garde Jazz, Jazz Fusion,
Jazz Funk, Acid Jazz, Soul Jazz, Swing, Big Band, Dixieland, Ragtime, Vocal Jazz, Latin Jazz, Bossa Nova, Gypsy Jazz,
Spiritual Jazz, ECM Jazz, Contemporary Jazz,
Blues, Delta Blues, Chicago Blues, Electric Blues, Texas Blues, Country Blues, Jump Blues, Boogie-Woogie,
Country, Classic Country, Outlaw Country, Alt-Country, Americana, Bluegrass, Honky Tonk, Country Pop, Bro-Country,
Red Dirt, Western Swing, Nashville Sound, Cowpunk, Folk, Contemporary Folk, Traditional Folk, Singer-Songwriter,
Freak Folk, Psych Folk, Neofolk, Anti-Folk, Chamber Folk, Celtic, Irish Folk, Sea Shanty, Appalachian Folk, Folktronica,
Classical, Baroque, Renaissance, Medieval, Romantic, Classical Period, Modern Classical, Contemporary Classical,
Minimalism, Neoclassical, Impressionism, Opera, Choral, Chamber Music, Symphony, Concerto, Piano, Solo Piano,
String Quartet, Art Song, Sacred Music, Gregorian Chant, Early Music, Avant-Garde, Post-Minimalism, Film Score,
Soundtrack, Video Game Soundtrack, Anime, Musical, Show Tunes, Cabaret, Easy Listening, Exotica, Space Age Pop,
Latin, Salsa, Merengue, Bachata, Cumbia, Vallenato, Tango, Bolero, Mariachi, Ranchera, Norteño, Banda, Corridos,
Corridos Tumbados, Regional Mexican, Tejano, Son Cubano, Mambo, Cha-Cha-Chá, Samba, MPB, Pagode, Sertanejo, Forró,
Axé, Tropicália, Flamenco, Fado, Rumba, Latin Rock, Rock en Español,
World, Worldbeat, Arabic, Raï, Turkish Pop, Arabesque, Bollywood, Indian Classical, Hindustani Classical, Carnatic,
Filmi, Bhangra, Qawwali, Ghazal, Desi Hip Hop, Punjabi, K-Indie, K-R&B, J-Rock, Visual Kei, Enka, Anison,
Gamelan, Throat Singing, Klezmer, Balkan, Turbo-Folk, Polka, Nordic Folk, African, Ethio-Jazz,
Desert Blues, Township, Mbaqanga, Kwaito,
Christian, Contemporary Christian, Worship, Christian Rock, Spirituals, Christmas, Holiday, Children's Music, Lullaby,
New Age, Meditation, Healing, Nature Sounds, Spoken Word, Audiobook, Podcast, Comedy, Poetry, Field Recording,
ASMR, Sound Effects, White Noise, Acoustic, Instrumental, Cover, Live, Remix, Mashup, A Cappella, Barbershop,
Novelty, Parody, Marching Band, Military, Brass Band, Hymns, Oldies, Rock and Roll, Surf, Beach Music,
Ballad, Torch Song, Crooner, Traditional Pop, Vocal, Standards, Slowed and Reverb, Nightcore,
Sped Up, Jazzhop, Study Beats, Sleep, Workout, Party, Dark Pop, Alt-Pop, Pop Soul, Blue-Eyed Soul, Southern Gothic,
Dark Folk, Dark Cabaret, Post-Industrial, Martial Industrial, Ethereal Wave, Heavenly Voices, Neoclassical Darkwave,
Trap Metal, Electronicore, Crunkcore, Easycore, Pop Metal, Alternative Dance, Indie Dance, Dance-Punk,
Synth-Punk, Electro-Industrial, Zeuhl, Canterbury Scene, Rock in Opposition, Avant-Prog, Jazz Rock,
Fusion, Funk Rock, Rap Rock, Christian Metal, Sludge, Doom, Stoner, Ambient Pop,
Ambient Folk, Lo-Fi Pop, Indietronica, Glitch Pop, Hypnagogic Pop, Space Disco,
Cosmic Disco, Balearic, Library Music,
""".replace("\n", " ").split(",") if g.strip())

def smart_genres():
    """The library's genres, most songs first (for the rule editor's suggestions)."""
    lib = ss_library()
    if lib.get("_genres_v") != lib["version"]:
        c = Counter()
        for e in lib["songs"].values():
            for g in re.split(r"[;,/|]", e["t"].get("genre") or ""):
                if g.strip(): c[g.strip()] += 1
        lib["_genres"], lib["_genres_v"] = c, lib["version"]
    return [g for g, _ in lib["_genres"].most_common(300)]

def smart_genre_list(have=()):
    """The standard genres the library doesn't already have (same spelling rules as genre rules), A to Z."""
    seen = {_smart_genre(_smart_words(g)) for g in have}
    out = []
    for g in SMART_GENRE_LIST:
        k = _smart_genre(_smart_words(g))
        if k and k not in seen: seen.add(k); out.append(g)
    return sorted(out, key=_smart_words)

# ============================================================
# PLAYLIST IMPORT: playlists from other apps, matched to the library
# ============================================================
# A playlist file from another app (M3U/M3U8, CSV such as Exportify's Spotify export or Axdio's own, XSPF, or a
# plain list of "Artist - Title" lines) is read into songs, and each is matched to a song in the library: by its
# file path when the list has one and it's in the library, else by title (without "feat." and "Remastered" noise,
# but a remix stays a remix) and artist. The app shows what was found and what wasn't, and saves the playlist itself.
IMPORT_MAX_BYTES, IMPORT_MAX_SONGS = 2 * 1024 * 1024, PL_MAX_TRACKS
_IMPORT_CSV_COLS = {"title": ("track name", "title", "song", "track", "name", "song name", "track title"),
                    "artist": ("artist name(s)", "artist name", "artist", "artists", "artist(s)", "performer", "creator"),
                    "album": ("album name", "album", "album title", "release"),
                    "duration": ("duration (ms)", "duration_ms", "duration", "length", "time"),
                    "path": ("path", "file", "location", "filename")}

def _import_secs(v, ms=False):
    """'215', '215000' (ms), '3:35' or '1:02:03' -> seconds, or 0."""
    v = str(v or "").strip()
    if not v: return 0
    try:
        if ":" in v:
            n = 0
            for part in v.split(":"): n = n * 60 + float(part)
            return int(n)
        n = float(v)
        return int(n / 1000) if ms or n > 36000 else int(n)
    except ValueError: return 0

def _import_dash(text):
    """'Artist - Title' -> (artist, title); a line without ' - ' is just a title."""
    a, sep, t = str(text or "").partition(" - ")
    return (a.strip(), t.strip()) if sep and a.strip() and t.strip() else ("", str(text or "").strip())

def _import_from_path(path):
    """A song from a file path alone: its name without the track number, the folder above as album and the one above
    that as artist, when the path has them."""
    parts = [x for x in re.split(r"[\\/]+", path) if x]
    if not parts: return {}
    stem = re.sub(r"^\s*(?:\d{1,2}[-.])?\d{1,3}\s*(?:[-._)]\s*|\s+)", "", Path(parts[-1]).stem).strip() or Path(parts[-1]).stem
    artist, title = _import_dash(stem)
    return {"title": title, "artist": artist or (parts[-3] if len(parts) >= 3 else ""), "album": parts[-2] if len(parts) >= 2 else ""}

def playlist_import_parse(text, filename=""):
    """(name or "", songs) from a playlist file's text. Each song is {"title", "artist", "album", "duration", "path"}."""
    text = str(text or "").lstrip("﻿")
    ext, name, songs = Path(filename or "").suffix.lower(), "", []
    head = text[:2000].lower()
    if ext == ".xspf" or "<playlist" in head and "xspf" in head:
        def tag(block, t):
            m = re.search(rf"<{t}>(.*?)</{t}>", block, re.S | re.I)
            return _html.unescape(m.group(1)).strip() if m else ""
        m = re.search(r"<title>(.*?)</title>", text.split("<trackList", 1)[0], re.S | re.I)
        name = _html.unescape(m.group(1)).strip() if m else ""
        for block in re.findall(r"<track>(.*?)</track>", text, re.S | re.I):
            loc = urllib.parse.unquote(re.sub(r"^file://", "", tag(block, "location"), flags=re.I))
            songs.append({"title": tag(block, "title"), "artist": tag(block, "creator"), "album": tag(block, "album"),
                          "duration": _import_secs(tag(block, "duration"), ms=True), "path": loc})
    elif ext in (".m3u", ".m3u8") or head.startswith("#extm3u"):
        info = None
        for line in text.splitlines():
            line = line.strip()
            if not line: continue
            if line.upper().startswith("#PLAYLIST:"): name = line[10:].strip()
            elif line.upper().startswith("#EXTINF:"):
                dur, _, label = line[8:].partition(",")
                artist, title = _import_dash(label)
                info = {"title": title, "artist": artist, "album": "", "duration": _import_secs(dur.split()[0] if dur.split() else ""),
                        "alts": [(title, artist), ("", label.strip())] if artist else []}
            elif line.upper().startswith("#EXTALB:") and info is not None: info["album"] = line[8:].strip()
            elif not line.startswith("#"):
                path = urllib.parse.unquote(re.sub(r"^file://", "", line, flags=re.I)) if re.match(r"(?i)file://", line) else line
                song = info or dict(_import_from_path(path), duration=0)
                if not song.get("title"): song = dict(song, **{k: v for k, v in _import_from_path(path).items() if v})
                songs.append(dict(song, path=path)); info = None
    else:
        import csv
        first = next((l for l in text.splitlines() if l.strip()), "")
        delim = "\t" if first.count("\t") > max(first.count(","), first.count(";")) else (";" if first.count(";") > first.count(",") else ",")
        rows = list(csv.reader(io.StringIO(text), delimiter=delim)) if ext in (".csv", ".tsv") or first.count(delim) else []
        header = [c.strip().lower() for c in rows[0]] if rows else []
        cols = {k: next((header.index(n) for n in names if n in header), None) for k, names in _IMPORT_CSV_COLS.items()}
        if rows and cols["title"] is not None:
            for r in rows[1:]:
                get = lambda k: r[cols[k]].strip() if cols[k] is not None and cols[k] < len(r) else ""
                if not get("title"): continue
                songs.append({"title": get("title"), "artist": get("artist"), "album": get("album"),
                              "duration": _import_secs(get("duration"), ms="ms" in header[cols["duration"]] if cols["duration"] is not None else False),
                              "path": get("path")})
        else:
            for line in text.splitlines():
                line = re.sub(r"^\s*(?:\d{1,4}[.)]\s+|[-*•]\s+)", "", line).strip()
                if not line or line.startswith("#"): continue
                m = re.match(r"(?i)^(.+?)\s+by\s+(.+)$", line) if " - " not in line else None
                artist, title = (m.group(2).strip(), m.group(1).strip()) if m else _import_dash(line)
                alts = [(title, artist)] if artist and not m else []           # "Title - Artist" lists exist too
                songs.append({"title": title, "artist": artist, "album": "", "duration": 0, "path": "", "alts": alts + [("", line)]})
    return name[:200], songs[:IMPORT_MAX_SONGS]

def _import_index():
    """The library by title and by file path ending, rebuilt when the library changes."""
    lib = ss_library()
    if lib.get("_import_v") == lib["version"]: return lib["_import"]
    by_title, by_path = {}, {}
    for e in lib["songs"].values():
        t = e["t"]
        key, marks = title_key(t.get("title"))
        if key: by_title.setdefault(key, []).append((t, marks, artist_keys([t.get("display_artist") or "", t.get("artist") or "", t.get("album_artist") or ""])))
        parts = t["rel_path"].lower().split("/")
        for n in (1, 2, 3):
            if len(parts) >= n: by_path.setdefault("/".join(parts[-n:]), []).append(t["rel_path"])
    lib["_import"], lib["_import_v"] = (by_title, by_path), lib["version"]
    return lib["_import"]

def playlist_import_match(songs):
    """The library song (rel path) each imported song is, or None: by path first, then by title and artist."""
    by_title, by_path = _import_index()
    out = []
    for s in songs:
        rel = None
        parts = [x.lower() for x in re.split(r"[\\/]+", s.get("path") or "") if x]
        for n in (3, 2):                                 # "Artist/Album/file" or "Album/file" (a bare file name is too loose)
            hits = by_path.get("/".join(parts[-n:])) if len(parts) >= n else None
            if hits and len(set(hits)) == 1: rel = hits[0]; break
        for artist, title in [(s.get("artist") or "", s.get("title") or "")] + list(s.get("alts") or []):
            if rel: break
            if title: rel = _import_by_title(by_title, title, artist, s)
        out.append(rel)
    return out

def _import_by_title(by_title, title, artist, s):
    key, marks = title_key(title)
    akeys = artist_keys(artist)
    best = None
    for t, tmarks, tkeys in by_title.get(key, ()):
        if tmarks != marks or (akeys and not akeys & tkeys): continue
        score = (2 if s.get("album") and _norm(s["album"]) == _norm(t.get("album")) else 0) \
              + (1 if s.get("duration") and abs(int(t.get("duration") or 0) - s["duration"]) <= 3 else 0) - (1 if t.get("book") else 0)
        if best is None or score > best[0]: best = (score, t["rel_path"], 1)
        elif score == best[0]: best = (score, best[1], best[2] + 1)
    # With an artist named, the best of that artist's songs; with a title alone, only a title no other song has.
    return best[1] if best and (akeys or best[2] == 1) else None

@app.route("/api/playlists/import", methods=["POST"])
def playlist_import_api():
    _me()
    f = request.files.get("file")
    if f:
        raw, filename = f.read(IMPORT_MAX_BYTES + 1), f.filename or ""
    else:
        body = request.get_json(silent=True) or {}
        raw, filename = str(body.get("text") or "").encode("utf-8", "replace"), str(body.get("filename") or "")
    if len(raw) > IMPORT_MAX_BYTES: return jsonify({"error": "That file is too big for a playlist (2 MB at most)."}), 400
    text = next((raw.decode(enc) for enc in ("utf-8-sig", "cp1252", "latin-1") if _decodes(raw, enc)), "")
    name, songs = playlist_import_parse(text, filename)
    if not songs: return jsonify({"error": "No songs found in that file. Axdio reads M3U, M3U8, CSV, XSPF and plain lists of \"Artist - Title\" lines."}), 400
    rels = playlist_import_match(songs)
    name = name or re.sub(r"[_]+", " ", Path(filename).stem).strip()[:200] or "Imported playlist"
    return jsonify({"name": name, "total": len(songs), "found": sum(1 for r in rels if r),
                    "songs": [{"title": s.get("title") or Path(s.get("path") or "").name, "artist": s.get("artist") or "", "rel": r}
                              for s, r in zip(songs, rels)]})

def _decodes(raw, enc):
    try: raw.decode(enc); return True
    except UnicodeDecodeError: return False

# ============================================================
# SMART TRANSITIONS: loudness and silence of each song
# ============================================================
# The apps trim silence at the start and end of songs, time crossfades to where a song really ends (its fade-out),
# and can even out loudness between songs. For that each song is measured once with ffmpeg's EBU R128 meter (a
# loudness value every 100 ms), in the background at low priority, one song at a time. Results are cached in axdio.db
# and redone only when the file changes.
ANALYSIS_VERSION = 3
SILENCE_LUFS = -50.0
_an_queue = collections.deque()
_an_waiting = set()
_an_lock = threading.Lock()
_an_wake = threading.Event()
_EBU_FRAME = re.compile(r"t:\s*([\d.]+)\s+TARGET:.*?M:\s*(-?[\d.]+|-inf|nan)")
_EBU_I = re.compile(r"Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS")

def smart_on(): return bool(cfg().get("feature_smart", True))

def measure_song(path):
    """Loudness (LUFS) and where a song's sound starts, reaches full level, starts to fade and ends, in seconds."""
    cmd = ["nice", "-n", "15", "ffmpeg", "-hide_banner", "-nostats", "-nostdin", "-i", str(path), "-map", "0:a:0",
           "-af", "ebur128=framelog=info", "-f", "null", "-"]
    if shutil.which("ionice"): cmd = ["ionice", "-c", "3"] + cmd   # reads only when nothing else needs the disk
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    frames = [(float(t), float(m) if m not in ("-inf", "nan") else -120.0) for t, m in _EBU_FRAME.findall(p.stderr)]
    got = _EBU_I.search(p.stderr)
    if not frames or not got: return None
    lufs, dur = float(got.group(1)), frames[-1][0]
    loud = [t for t, m in frames if m > SILENCE_LUFS]
    if not loud: return {"v": ANALYSIS_VERSION, "lufs": lufs, "dur": dur, "start": 0, "end": dur, "intro": 0, "outro": dur, "hook": 0}
    body = [t for t, m in frames if m > lufs - 10]
    full = [t for t, m in frames if m > lufs - 3]      # the song at its usual level: after the last of it, a fade-out
    # Momentary loudness covers the 400 ms before each timestamp (one every 100 ms): the first window with sound ends
    # just after the sound starts, and the last one ends 300-400 ms after it stops.
    start = max(0.0, loud[0] - 0.2)
    end = max(start, min(dur, loud[-1] - 0.15))
    intro = max(start, body[0] - 0.2) if body else start
    outro = min(end, max(intro, full[-1] - 0.2)) if full else end
    # The hook: the most energetic 15 seconds, looked for between 15% and 75% of the way in (past the intro, before the outro).
    hook, win = dur * .33, max(1, int(round(15 / max(.05, (frames[-1][0] - frames[0][0]) / max(1, len(frames) - 1)))))
    if dur >= 40 and len(frames) > win:
        energy = [0.0]
        for _, m in frames: energy.append(energy[-1] + 10 ** (max(m, -70.0) / 10))
        best = -1.0
        for i in range(len(frames) - win):
            t0 = frames[i][0] - 0.4
            if dur * .15 <= t0 <= dur * .75 and energy[i + win] - energy[i] > best: best, hook = energy[i + win] - energy[i], t0
    return {"v": ANALYSIS_VERSION, "lufs": round(lufs, 1), "dur": round(dur, 2), "start": round(start, 2), "end": round(end, 2),
            "intro": round(intro, 2), "outro": round(outro, 2), "hook": round(max(0.0, hook), 1)}

def analysis_cached(rel):
    path = resolve_safe_music_file(rel)
    if not path or not path.is_file(): return None, None
    mtime = path.stat().st_mtime
    with _db_lock: row = db().execute("SELECT mtime, data FROM analysis WHERE rel = ?", (rel,)).fetchone()
    if row and abs(row[0] - mtime) < 1:
        d = json.loads(row[1])
        if d.get("v") == ANALYSIS_VERSION: return d, path
    return None, path

def analysis_worker():
    while True:
        _an_wake.wait()
        with _an_lock:
            if not _an_queue: _an_wake.clear(); continue
            rel = _an_queue.popleft()
        try:
            data, path = analysis_cached(rel)
            if path and not data:
                # Reading a whole song (over a network share, say) as another starts would slow that one: wait until
                # the song that just started has been playing a few seconds.
                for _ in range(20):
                    wait = 6 - (time.time() - _last_stream[0])
                    if wait <= 0: break
                    time.sleep(min(wait, 1))
                mtime = path.stat().st_mtime
                data = measure_song(path) or {"v": ANALYSIS_VERSION, "failed": True}
                with _db_lock:
                    db().execute("INSERT OR REPLACE INTO analysis (rel, mtime, data) VALUES (?, ?, ?)", (rel, mtime, json.dumps(data)))
        except Exception as ex:
            print(f"[WARN] Couldn't measure {rel}: {ex}")
        finally:
            with _an_lock: _an_waiting.discard(rel)

@app.route("/api/analysis")
def api_analysis():
    """Measurements for up to four songs. Ones not measured yet are queued and come back as null; ask again later."""
    if not smart_on(): return jsonify({"off": True, "analysis": {}})
    rels = [r for r in request.args.getlist("rel")[:4] if r and not FED_REMOTE_RE.match(r)]
    now_rel = request.args.get("now")
    out = {}
    for rel in rels:
        data, path = analysis_cached(rel)
        out[rel] = data
        if data or not path: continue
        with _an_lock:
            if rel in _an_waiting:
                if rel == now_rel and rel in _an_queue: _an_queue.remove(rel); _an_queue.appendleft(rel)
                continue
            if len(_an_queue) >= 40: continue
            _an_waiting.add(rel)
            if rel == now_rel: _an_queue.appendleft(rel)
            else: _an_queue.append(rel)
            _an_wake.set()
    return jsonify({"analysis": out})

# ============================================================
# WAVEFORM SEEK BAR: the shape of each song
# ============================================================
# The players draw the seek bar as the song's outline: WAVE_BARS bars, each the average of the loudest sample in every
# 50 ms of its slice of the song, scaled so the song's loudest bar is 100. The song is decoded once by ffmpeg (mono,
# 8 kHz is plenty for an outline) in the background at low priority, one song at a time, and the bars are kept in
# axdio.db until the file changes (about 1 KB a song).
WAVE_VERSION = 1
WAVE_BARS = 200
WAVE_RATE = 8000
_wv_queue = collections.deque()
_wv_waiting = set()
_wv_lock = threading.Lock()
_wv_wake = threading.Event()

def waveform_on(): return bool(cfg().get("feature_waveform", True))

def waveform_from_pcm(chunks, bars=WAVE_BARS, rate=WAVE_RATE):
    """Bars (0-100) from 16-bit mono PCM given as an iterable of byte strings."""
    win = max(1, rate // 20)                   # 50 ms
    peaks, carry = [], b""
    for chunk in chunks:
        buf = carry + chunk
        usable = len(buf) - len(buf) % (win * 2)
        carry = buf[usable:]
        if not usable: continue
        a = array.array("h"); a.frombytes(buf[:usable])
        if sys.byteorder != "little": a.byteswap()
        for i in range(0, len(a), win):
            w = a[i:i + win]
            peaks.append(max(max(w), -min(w)))
    if len(carry) >= 2:
        a = array.array("h"); a.frombytes(carry[:len(carry) - len(carry) % 2])
        if sys.byteorder != "little": a.byteswap()
        peaks.append(max(max(a), -min(a)))
    if not peaks: return None
    n = len(peaks)
    out = []
    for b in range(bars):
        lo, hi = n * b // bars, max(n * b // bars + 1, n * (b + 1) // bars)
        part = peaks[lo:min(hi, n)] or peaks[-1:]
        out.append(sum(part) / len(part))
    top = max(out)
    if top <= 0: return [0] * bars
    return [int(round(100 * v / top)) for v in out]

def waveform_song(path):
    cmd = ["nice", "-n", "15", "ffmpeg", "-hide_banner", "-nostats", "-nostdin", "-v", "error", "-i", str(path), "-map", "0:a:0",
           "-ac", "1", "-ar", str(WAVE_RATE), "-f", "s16le", "-acodec", "pcm_s16le", "-"]
    if shutil.which("ionice"): cmd = ["ionice", "-c", "3"] + cmd
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    started = time.time()
    def read():
        while True:
            if time.time() - started > 600: raise TimeoutError("waveform took too long")
            chunk = p.stdout.read(1 << 16)
            if not chunk: return
            yield chunk
    try: peaks = waveform_from_pcm(read())
    finally:
        try: p.kill()
        except Exception: pass
        p.wait(); p.stdout.close()
    return peaks

def waveform_cached(rel):
    path = resolve_safe_music_file(rel)
    if not path or not path.is_file(): return None, None
    mtime = path.stat().st_mtime
    with _db_lock: row = db().execute("SELECT mtime, data FROM waveform WHERE rel = ?", (rel,)).fetchone()
    if row and abs(row[0] - mtime) < 1:
        d = json.loads(row[1])
        if d.get("v") == WAVE_VERSION: return d, path
    return None, path

def waveform_worker():
    while True:
        _wv_wake.wait()
        with _wv_lock:
            if not _wv_queue: _wv_wake.clear(); continue
            rel = _wv_queue.popleft()
        try:
            data, path = waveform_cached(rel)
            if path and not data:
                # Like Smart transitions: let a song that just started get a few seconds' head start on the disk.
                for _ in range(20):
                    wait = 3 - (time.time() - _last_stream[0])
                    if wait <= 0: break
                    time.sleep(min(wait, 1))
                mtime = path.stat().st_mtime
                peaks = waveform_song(path)
                data = {"v": WAVE_VERSION, "peaks": peaks} if peaks else {"v": WAVE_VERSION, "failed": True}
                with _db_lock:
                    db().execute("INSERT OR REPLACE INTO waveform (rel, mtime, data) VALUES (?, ?, ?)", (rel, mtime, json.dumps(data, separators=(",", ":"))))
        except Exception as ex:
            print(f"[WARN] Couldn't draw the waveform of {rel}: {ex}")
        finally:
            with _wv_lock: _wv_waiting.discard(rel)

@app.route("/api/waveform")
def api_waveform():
    """A song's outline for the seek bar: {"peaks": [0-100 x WAVE_BARS]}. Not made yet: {"peaks": null, "pending": true}
    (it's queued ahead of the rest, or behind them with next=1; ask again in a few seconds). Songs that aren't files here get {"peaks": null}."""
    rel = request.args.get("rel") or ""
    if not rel or FED_REMOTE_RE.match(rel): return jsonify({"peaks": None})
    data, path = waveform_cached(rel)
    if data: return jsonify({"peaks": data.get("peaks")}), 200, {"Cache-Control": "private, max-age=86400"}
    if not path: return jsonify({"peaks": None})
    soon = request.args.get("next") == "1"          # the song after this one: behind the ones playing now
    with _wv_lock:
        if rel in _wv_waiting:
            if not soon and rel in _wv_queue: _wv_queue.remove(rel); _wv_queue.appendleft(rel)
        elif len(_wv_queue) < 40:
            _wv_waiting.add(rel); (_wv_queue.append if soon else _wv_queue.appendleft)(rel); _wv_wake.set()
        else: return jsonify({"peaks": None, "busy": True})
    return jsonify({"peaks": None, "pending": True})

# ============================================================
# AXDIO DAILY: name today's song
# ============================================================
# One song a day for everyone on the server (by UTC date), picked from what's popular here. Listeners hear 1 second
# of it, then 2, 4, 7, 11 and 16 as they guess or skip. The clips are cut once a day without tags, and a clip is only
# handed out once a listener has used enough tries to unlock it, so the answer can't be read ahead of time.
DAILY_STAGES = (1, 2, 4, 7, 11, 16)
DAILY_EPOCH = datetime(2026, 9, 25).date()
DAILY_DIR = CONFIG_DIR / "daily"
_daily_lock = threading.RLock()

def daily_on(): return bool(cfg().get("feature_daily", True))
def daily_today(): return datetime.utcnow().date()
def daily_number(day): return (day - DAILY_EPOCH).days + 1

def _kv_get(key):
    with _db_lock: row = db().execute("SELECT value FROM kv WHERE key = ?", (key,)).fetchone()
    return row[0] if row else None

def _kv_set(key, value):
    with _db_lock: db().execute("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", (key, value))

def _title_key(title, artist):
    t = re.sub(r"[\(\[].*?[\)\]]", " ", str(title or "")).casefold()
    t = re.sub(r"\s-\s.*$", "", t)
    a = extract_primary_artist(artist).casefold()
    clean = lambda s: re.sub(r"[^\w]+", "", unicodedata.normalize("NFKD", s))
    return clean(t) + "|" + clean(a)

def daily_pick(day):
    """Today's song: the same for everyone on this server, fixed once chosen."""
    key = "daily:" + day.isoformat()
    with _daily_lock:
        got = _kv_get(key)
        if got: return json.loads(got)
        with library_cache_lock:
            every = {rel: m for rel, m in library_cache_data.items() if isinstance(m, dict)}
        songs = {rel: m for rel, m in every.items() if float(m.get("duration") or 0) >= 45}
        if len(songs) < 5: songs = every          # a small library: any song will do
        if not songs: return None
        with _db_lock:
            recent = {json.loads(v).get("rel") for (v,) in db().execute("SELECT value FROM kv WHERE key LIKE 'daily:%' AND key >= ?",
                                                                            ("daily:" + (day - timedelta(days=120)).isoformat(),))}
            popular = db().execute("SELECT rel, SUM(n), COUNT(DISTINCT user) FROM plays WHERE ts > ? GROUP BY rel",
                                   (time.time() - 365 * 86400,)).fetchall()
        # Songs people here know: played by several listeners or often, then a sprinkle of the rest of the library.
        weights = {rel: 1.0 + min(n, 50) / 5 + (users - 1) * 4 for rel, n, users in popular if rel in songs and rel not in recent}
        rng = random.Random(hashlib.sha256(f"{app.secret_key}|daily|{day.isoformat()}".encode()).digest())
        pool = list(weights) if len(weights) >= 20 else [r for r in songs if r not in recent] or list(songs)
        w = [weights.get(r, 1.0) * (1.5 if songs[r].get("has_cover") else 1) for r in pool]
        rel = rng.choices(pool, weights=w, k=1)[0]
        m = songs[rel]
        pick = {"rel": rel, "title": m.get("title") or Path(rel).stem, "artist": m.get("artist") or "", "album": m.get("album") or "",
                "key": _title_key(m.get("title") or Path(rel).stem, m.get("artist"))}
        _kv_set(key, json.dumps(pick))
        return pick

def daily_clips(day, pick):
    """Cut the six clips (once per day). Returns their folder, or None while that isn't possible."""
    d = DAILY_DIR / day.isoformat()
    if all((d / f"{i}.mp3").is_file() for i in range(len(DAILY_STAGES))): return d
    with _daily_lock:
        if all((d / f"{i}.mp3").is_file() for i in range(len(DAILY_STAGES))): return d
        path = resolve_safe_music_file(pick["rel"])
        if not path or not path.is_file(): return None
        a, _ = analysis_cached(pick["rel"])
        if not a:
            try: a = measure_song(path)
            except Exception: a = None
        # Start where the song reaches its full level, so the first second is the song and not a fade-in.
        start = max(0.0, float((a or {}).get("intro") or (a or {}).get("start") or 0) - 0.1)
        d.mkdir(parents=True, exist_ok=True)
        for i, secs in enumerate(DAILY_STAGES):
            out = d / f"{i}.mp3"
            cmd = ["nice", "-n", "10", "ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-ss", f"{start:.2f}", "-t", str(secs),
                   "-i", str(path), "-map", "0:a:0", "-map_metadata", "-1", "-vn", "-ac", "2", "-ar", "44100",
                   "-af", f"afade=t=out:st={max(0, secs - .25):.2f}:d=0.25", "-c:a", "libmp3lame", "-b:a", "160k", str(out) + ".tmp.mp3"]
            if subprocess.run(cmd, capture_output=True, timeout=120).returncode != 0: return None
            os.replace(str(out) + ".tmp.mp3", out)
        return d

def daily_loop():
    """Have today's and tomorrow's songs ready ahead of time, and tidy old clips."""
    time.sleep(20)
    while True:
        try:
            if daily_on():
                for day in (daily_today(), daily_today() + timedelta(days=1)):
                    pick = daily_pick(day)
                    if pick: daily_clips(day, pick)
                if DAILY_DIR.is_dir():
                    for old in DAILY_DIR.iterdir():
                        if old.is_dir() and old.name < (daily_today() - timedelta(days=2)).isoformat(): shutil.rmtree(old, ignore_errors=True)
        except Exception as ex:
            print(f"[WARN] Axdio Daily: {ex}")
        time.sleep(600)

def _daily_row(u, day):
    with _db_lock: row = db().execute("SELECT tries, done, solved FROM daily WHERE user = ? AND day = ?", (u, day.isoformat())).fetchone()
    return {"tries": json.loads(row[0]), "done": bool(row[1]), "solved": bool(row[2])} if row else {"tries": [], "done": False, "solved": False}

def daily_stats(u):
    with _db_lock: rows = db().execute("SELECT day, solved, n FROM daily WHERE user = ? AND done = 1 ORDER BY day", (u,)).fetchall()
    dist, streak, best, prev = [0] * len(DAILY_STAGES), 0, 0, None
    for day, solved, n in rows:
        d = datetime.fromisoformat(day).date()
        if solved:
            dist[max(0, min(len(DAILY_STAGES), n) - 1)] += 1
            streak = streak + 1 if prev and (d - prev).days == 1 else 1
        else: streak = 0
        best, prev = max(best, streak), d
    today = daily_today()
    if prev and (today - prev).days > 1: streak = 0          # a missed day ends the streak
    return {"played": len(rows), "wins": sum(1 for r in rows if r[1]), "streak": streak, "best": best, "dist": dist}

def daily_view(u):
    day = daily_today()
    pick = daily_pick(day)
    if not pick: return {"empty": True}
    st = _daily_row(u, day)
    ready = daily_clips(day, pick) is not None
    out = {"number": daily_number(day), "day": day.isoformat(), "stages": DAILY_STAGES, "ready": ready, **st,
           "stage": min(len(st["tries"]), len(DAILY_STAGES) - 1), "stats": daily_stats(u),
           "next_in": int((datetime.combine(day + timedelta(days=1), datetime.min.time()) - datetime.utcnow()).total_seconds())}
    if st["done"]:
        out["answer"] = {k: pick[k] for k in ("rel", "title", "artist", "album")}
    with users_lock:
        friends = [f for f in social_rec(users_data[u])["friends"] if f in users_data]
        cards = {f: user_card(f) for f in friends}
    if friends:
        marks = ",".join("?" * len(friends))
        with _db_lock:
            rows = db().execute(f"SELECT user, tries, done, solved FROM daily WHERE day = ? AND user IN ({marks})", [day.isoformat()] + friends).fetchall()
        out["friends"] = [dict(cards[f], n=len(json.loads(t)), done=bool(dn), solved=bool(sv),
                               grid=[x.get("r") for x in json.loads(t)]) for f, t, dn, sv in rows]
    return out

@app.route("/api/daily")
def api_daily():
    return jsonify(daily_view(_me()))

@app.route("/api/daily/clip")
def api_daily_clip():
    u = _me()
    day, stage = daily_today(), request.args.get("stage", 0, type=int)
    if not 0 <= stage < len(DAILY_STAGES): abort(404)
    st = _daily_row(u, day)
    if not st["done"] and stage > len(st["tries"]): return jsonify({"error": "Guess or skip to hear more."}), 403
    pick = daily_pick(day)
    d = daily_clips(day, pick) if pick else None
    if not d: return jsonify({"error": "Today's song isn't ready yet."}), 503
    r = send_file(str(d / f"{stage}.mp3"), mimetype="audio/mpeg", conditional=True)
    r.headers["Cache-Control"] = "private, max-age=3600"
    return r

@app.route("/api/daily/guess", methods=["POST"])
def api_daily_guess():
    u = _me()
    d = _json()
    day = daily_today()
    pick = daily_pick(day)
    if not pick: return jsonify({"error": "There's no song today."}), 404
    with _daily_lock:
        st = _daily_row(u, day)
        if st["done"]: return jsonify(daily_view(u))
        if d.get("skip"):
            st["tries"].append({"r": "skip"})
        else:
            rel = str(d.get("rel") or "")
            meta = library_entry(rel)
            if not isinstance(meta, dict): return jsonify({"error": "Pick a song from the list."}), 400
            right = rel == pick["rel"] or _title_key(meta.get("title") or Path(rel).stem, meta.get("artist")) == pick["key"]
            st["tries"].append({"r": "right" if right else "wrong", "t": (meta.get("title") or Path(rel).stem)[:120],
                                "a": (meta.get("artist") or "")[:120]})
            if right: st["solved"] = True
        st["done"] = st["solved"] or len(st["tries"]) >= len(DAILY_STAGES)
        with _db_lock:
            db().execute("INSERT OR REPLACE INTO daily (user, day, tries, done, solved, n) VALUES (?, ?, ?, ?, ?, ?)",
                         (u, day.isoformat(), json.dumps(st["tries"]), int(st["done"]), int(st["solved"]), len(st["tries"])))
    if st["done"]:
        with users_lock: friends = list(social_rec(users_data[u])["friends"])
        bump(friends, "f")
    return jsonify(daily_view(u))

# ============================================================
# DISCOVER: a feed of songs you've never played
# ============================================================
# One swipe per song: each starts at its hook (the loudest 15 seconds, from Smart transitions' measurements). Picks mix
# what friends have on repeat (only friends who share their listening), more from artists you love, and deep cuts.
_disc_shown = {}            # username -> songs shown lately, so the feed doesn't repeat itself

def events_add(u, kind, ref=""):
    with _db_lock: db().execute("INSERT INTO events (user, ts, kind, ref) VALUES (?, ?, ?, ?)", (u, time.time(), kind, str(ref)[:1000]))

def analysis_enqueue(rel):
    with _an_lock:
        if rel in _an_waiting or len(_an_queue) >= 40: return
        _an_waiting.add(rel); _an_queue.append(rel); _an_wake.set()

def discover_on(): return bool(cfg().get("feature_discover", True))

_disc_songs = {"key": None}

def _discover_songs():
    """(every, lib) for Discover, worked out once per library version: every local song as rel -> (meta, main artist),
    and lib, the same without songs under 30 seconds (unless that leaves fewer than 10)."""
    with library_cache_lock:
        if _disc_songs["key"] != library_version or _disc_songs.get("tree") is not cached_prebuilt_tree:
            every = {r: (m, extract_primary_artist(m.get("artist"), m.get("album_artist")))
                     for r, m in library_cache_data.items() if isinstance(m, dict) and not FED_REMOTE_RE.match(r)}
            lib = {r: v for r, v in every.items() if float(v[0].get("duration") or 0) >= 30}
            _disc_songs.update(key=library_version, tree=cached_prebuilt_tree, every=every, lib=lib if len(lib) >= 10 else every)
        return _disc_songs["every"], _disc_songs["lib"]

@app.route("/api/discover")
def api_discover():
    u = _me()
    n = max(1, min(30, request.args.get("n", 12, type=int)))
    with users_lock:
        rec = users_data[u]
        friends = [f for f in social_rec(rec)["friends"] if f in users_data and social_rec(users_data[f])["share_activity"]]
        names = {f: user_card(f)["display_name"] for f in friends}
        likes = [x for x in rec.get("liked_songs") or [] if isinstance(x, str)]
        known = {h.get("rel_path") for h in rec.get("history") or []} | set(likes)
    every, lib = _discover_songs()
    fav = Counter()
    for r in likes:
        if r in every: fav[every[r][1]] += 3
    with _db_lock:
        mine = db().execute("SELECT rel, SUM(n) FROM plays WHERE user = ? GROUP BY rel", (u,)).fetchall()
        hot = []
        if friends:
            marks = ",".join("?" * len(friends))
            hot = db().execute(f"SELECT user, rel, SUM(n) s FROM plays WHERE user IN ({marks}) AND b = 0 AND ts > ? GROUP BY user, rel HAVING s >= 3",
                               friends + [time.time() - 90 * 86400]).fetchall()
    for r, c in mine:
        known.add(r)
        if r in every: fav[every[r][1]] += c
    fav.pop("Unknown Artist", None)
    loved = {a for a, _ in fav.most_common(25)}
    by_friend = {}
    for f, r, c in hot:
        if r not in by_friend or c > by_friend[r][1]: by_friend[r] = (f, c)
    shown = _disc_shown.setdefault(u, collections.deque(maxlen=800))
    seen = set(shown)
    pool = [r for r in lib if r not in known and r not in seen]
    if len(pool) < n:           # heard or seen everything: go round again
        shown.clear()
        pool = [r for r in lib if r not in known] or list(lib)
    rng, scored = random.Random(), []
    for r in pool:
        a = lib[r][1]
        if r in by_friend: w, why = 6.0, {"kind": "friend", "text": f"{names[by_friend[r][0]]} has it on repeat", "user": by_friend[r][0]}
        elif a in loved: w, why = 4.0, {"kind": "artist", "text": f"More from {a}"}
        else: w, why = 1.0, {"kind": "new", "text": "Something new for you"}
        scored.append((rng.random() ** (1 / w), r, a, why))     # a weighted draw without replacement
    scored.sort(reverse=True)
    out, per_artist = [], Counter()
    for _, r, a, why in scored:
        if per_artist[a] >= 2: continue
        per_artist[a] += 1
        m, (an, _) = lib[r][0], analysis_cached(r)
        dur = float(m.get("duration") or (an or {}).get("dur") or 0)
        hook = (an or {}).get("hook")
        if hook is None: analysis_enqueue(r)
        out.append({"rel": r, "title": m.get("title") or Path(r).stem, "artist": m.get("artist") or "", "album": m.get("album") or "",
                    "dur": dur, "hook": hook if hook is not None else round(dur * .33, 1), "why": why})
        shown.append(r)
        if len(out) >= n: break
    q = request.args.get("q", "") if request.args.get("q", "") in QUALITY_KBPS else ""
    for k, it in enumerate(out):
        if not clip_ok(it["rel"]): continue
        it["clip_start"] = clip_start(it["hook"], it["dur"])
        it["clip"] = "/api/discover/clip?" + urllib.parse.urlencode({"path": it["rel"], "start": it["clip_start"], **({"q": q} if q else {})})
        if k < 6: clip_want(it["rel"], it["clip_start"], QUALITY_KBPS.get(q, CLIP_KBPS))   # the first cards are ready before they're swiped to
    return jsonify({"items": out})

# Discover plays a short clip from each song's catchiest part, cut ahead of time: a swipe then plays a small file from its
# first byte instead of loading the song, seeking into it and (with data saver) waiting for it to be converted up to there.
CLIP_DIR = CONFIG_DIR / "cache" / "discover"
CLIP_SECONDS, CLIP_KBPS, CLIP_KEEP = 30, 256, 240
_clip_jobs, _clip_lock = {}, threading.Lock()
_clip_q, _clip_wake = collections.deque(maxlen=60), threading.Event()
_clip_worker = [None]

def clip_start(start, dur):
    """Where a clip starts: on a half second (so the same song asks for the same clip), and with room for the whole clip."""
    try: start, dur = float(start or 0), float(dur or 0)
    except (TypeError, ValueError): start, dur = 0.0, 0.0
    if dur > 0: start = min(start, dur - CLIP_SECONDS)
    return max(0.0, round(start * 2) / 2)

def clip_ok(rel):
    return bool(rel) and not FED_REMOTE_RE.match(rel) and not is_source_path(rel) and bool(shutil.which("ffmpeg"))

def clip_make(rel, start, kbps):
    """The clip's file (made now if it isn't there yet), or None for songs that aren't files here or ffmpeg failing."""
    if not clip_ok(rel): return None
    src = resolve_safe_music_file(rel)
    if not src or not src.is_file(): return None
    key = hashlib.md5(f"{rel}|{src.stat().st_mtime}|{start}|{kbps}".encode()).hexdigest()
    dest = CLIP_DIR / f"{key}.mp3"
    if dest.exists():
        try: os.utime(dest)
        except OSError: pass
        return dest
    with _clip_lock:
        ev = _clip_jobs.get(key)
        mine = ev is None
        if mine: ev = _clip_jobs[key] = threading.Event()
    if not mine:                                   # someone's making it: wait for theirs
        ev.wait(25)
        return dest if dest.exists() else None
    try:
        CLIP_DIR.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        fade = max(0.0, CLIP_SECONDS - 1.5)
        r = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", f"{start:.1f}", "-t", str(CLIP_SECONDS), "-i", str(src),
                            "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "44100", "-af", f"afade=t=out:st={fade}:d=1.5",
                            "-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-id3v2_version", "0", "-f", "mp3", str(tmp)],
                           capture_output=True, timeout=40)
        if r.returncode != 0 or not tmp.exists() or tmp.stat().st_size < 1000:
            tmp.unlink(missing_ok=True)
            return None
        os.replace(tmp, dest)
        clips = sorted(CLIP_DIR.glob("*.mp3"), key=lambda p: p.stat().st_mtime)
        for old in clips[:max(0, len(clips) - CLIP_KEEP)]: old.unlink(missing_ok=True)
        return dest
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        with _clip_lock: _clip_jobs.pop(key, None)
        ev.set()

def clip_want(rel, start, kbps):
    """Make this clip in the background, one at a time."""
    if not clip_ok(rel): return
    _clip_q.append((rel, start, kbps))
    _clip_wake.set()
    if _clip_worker[0] is None or not _clip_worker[0].is_alive():
        def work():
            while True:
                _clip_wake.wait(60); _clip_wake.clear()
                while _clip_q:
                    try: clip_make(*_clip_q.popleft())
                    except Exception as ex: print(f"[WARN] Discover clip: {ex}")
        _clip_worker[0] = threading.Thread(target=work, daemon=True, name="discover-clips")
        _clip_worker[0].start()

@app.route("/api/discover/clip")
def api_discover_clip():
    """A Discover card's audio: CLIP_SECONDS from `start` as a small MP3 (q= picks the data saver bitrate). 404 when there's
    no clip for it (a song from a library source or another server): the player then streams the song as usual."""
    _me()
    rel = request.args.get("path") or ""
    kbps = QUALITY_KBPS.get(request.args.get("q", ""), CLIP_KBPS)
    path = clip_make(rel, clip_start(request.args.get("start", 0, type=float), 0), kbps)
    if not path: return jsonify({"error": "No clip for this song."}), 404
    resp = send_file(str(path), mimetype="audio/mpeg", conditional=True)
    resp.headers["Cache-Control"] = "private, max-age=86400"
    return resp

@app.route("/api/discover/log", methods=["POST"])
def api_discover_log():
    """What a listener did with a Discover pick (for their own stats and achievements)."""
    u = _me()
    d = _json()
    if d.get("action") not in ("like", "queue", "full"): return jsonify({"error": "Unknown action."}), 400
    if not rate_ok(("disc", u), 300, 3600): return jsonify({"ok": True})
    events_add(u, "discover_" + d["action"], d.get("rel") or "")
    return jsonify({"ok": True})

# ============================================================
# LEVELS, STREAKS AND ACHIEVEMENTS
# ============================================================
# Worked out from what's already here (the listening log, Daily results, Discover likes, friends, likes and parties), so
# there's nothing extra to store. XP: one point per minute listened, plus bonuses for Daily wins and Discover finds.
# A listener sees all of theirs; friends see the level, streak and best badges, and only when activity is shared.
BADGES = [  # id, name, icon, what it counts, bronze / silver / gold
    ("night_owl", "Night Owl", "moon", "Songs played between midnight and 5 am", (10, 50, 200)),
    ("early_bird", "Early Bird", "spark", "Songs played between 5 and 8 am", (10, 50, 200)),
    ("explorer", "Explorer", "compass", "Different artists played", (25, 100, 300)),
    ("devoted", "Devoted", "note", "Plays of your favourite artist", (50, 250, 1000)),
    ("on_repeat", "On Repeat", "repeat", "Plays of one song in a single day", (5, 10, 25)),
    ("marathon", "Marathon", "timer", "Minutes listened in one day", (120, 240, 480)),
    ("streaker", "Unstoppable", "flame", "Days in a row with music (best streak)", (7, 30, 100)),
    ("album_purist", "Album Purist", "album", "Albums played from start to finish (every track)", (1, 10, 50)),
    ("collector", "Collector", "heart", "Liked songs", (50, 250, 1000)),
    ("crate_digger", "Crate Digger", "compass", "Songs liked from Discover", (5, 25, 100)),
    ("tune_master", "Name That Tune", "trophy", "Axdio Daily wins", (5, 25, 100)),
    ("perfect_pitch", "Perfect Pitch", "trophy", "Axdio Daily solved from one second", (1, 5, 20)),
    ("daily_streak", "Daily Devotee", "flame", "Axdio Daily wins in a row (best)", (3, 10, 30)),
    ("social", "Social Butterfly", "people", "Friends", (3, 10, 25)),
    ("party", "Party Starter", "party", "Listening parties hosted or joined", (1, 10, 50)),
]
_ach_cache = {}
_album_map = {"t": 0, "albums": []}

def xp_level(xp):
    """Level n needs 60·(n-1)^1.5 XP in total: an hour a day gets you to level 10 in about a month."""
    lvl = 1
    while 60 * lvl ** 1.5 <= xp: lvl += 1
    return lvl, int(60 * (lvl - 1) ** 1.5), int(60 * lvl ** 1.5)

def _albums():
    if time.time() - _album_map["t"] > 600:
        groups = collections.defaultdict(set)
        with library_cache_lock:
            for rel, m in library_cache_data.items():
                if isinstance(m, dict) and m.get("album"): groups[(m["album"], m.get("album_artist") or m.get("artist") or "")].add(rel)
        _album_map.update(t=time.time(), albums=[s for s in groups.values() if len(s) >= 4])
    return _album_map["albums"]

def achievements(u, tz=0):
    key = (u, tz)
    hit = _ach_cache.get(key)
    if hit and time.time() - hit[0] < 60: return hit[1]
    local = lambda ts: datetime.utcfromtimestamp(ts - tz * 60)
    with _db_lock:
        conn = db()
        plays = conn.execute("SELECT ts, rel, secs, n, b FROM plays WHERE user = ?", (u,)).fetchall()
        daily_rows = conn.execute("SELECT day, solved, n FROM daily WHERE user = ? AND done = 1 ORDER BY day", (u,)).fetchall()
        ev = dict(conn.execute("SELECT kind, COUNT(*) FROM events WHERE user = ? GROUP BY kind", (u,)).fetchall())
    with users_lock:
        rec = users_data.get(u) or {}
        friends = len(social_rec(rec)["friends"])
        liked = len([x for x in rec.get("liked_songs") or [] if isinstance(x, str)])
    minutes, night, early, artists, per_artist = 0.0, 0, 0, set(), Counter()
    day_mins, day_song, days, played = Counter(), Counter(), set(), set()
    for ts, rel, secs, n, b in plays:
        minutes += secs * n / 60
        played.add(rel)
        meta = library_entry(rel)
        if isinstance(meta, dict):
            a = extract_primary_artist(meta.get("artist"), meta.get("album_artist"))
            if a != "Unknown Artist": artists.add(a); per_artist[a] += n
        if b: continue
        d = local(ts)
        if d.hour < 5: night += n
        elif d.hour < 8: early += n
        day_mins[d.date()] += secs * n / 60
        day_song[(d.date(), rel)] += n
        days.add(d.date())
    today = local(time.time()).date()
    streak, best, run, prev = 0, 0, 0, None
    for d in sorted(days):
        run = run + 1 if prev and (d - prev).days == 1 else 1
        best, prev = max(best, run), d
    if prev and (today - prev).days <= 1: streak = run
    wins = sum(1 for r in daily_rows if r[1])
    firsts = sum(1 for r in daily_rows if r[1] and r[2] == 1)
    dbest = drun = 0; dprev = None
    for day, solved, n in daily_rows:
        dd = datetime.fromisoformat(day).date()
        drun = drun + 1 if solved and dprev and (dd - dprev).days == 1 and drun else (1 if solved else 0)
        dbest, dprev = max(dbest, drun), dd
    albums_done = sum(1 for s in _albums() if s <= played)
    values = {"night_owl": night, "early_bird": early, "explorer": len(artists), "devoted": max(per_artist.values(), default=0),
              "on_repeat": max(day_song.values(), default=0), "marathon": round(max(day_mins.values(), default=0)), "streaker": best,
              "album_purist": albums_done, "collector": liked, "crate_digger": ev.get("discover_like", 0), "tune_master": wins,
              "perfect_pitch": firsts, "daily_streak": dbest, "social": friends, "party": ev.get("party_host", 0) + ev.get("party_join", 0)}
    badges = []
    for bid, name, icon, what, tiers in BADGES:
        v = values[bid]
        tier = sum(1 for t in tiers if v >= t)
        badges.append({"id": bid, "name": name, "icon": icon, "what": what, "value": v, "tier": tier,
                       "next": tiers[tier] if tier < 3 else None, "prev": tiers[tier - 1] if tier else 0})
    xp = int(minutes) + wins * 25 + firsts * 50 + ev.get("discover_like", 0) * 10 + ev.get("party_host", 0) * 30
    lvl, lo, hi = xp_level(xp)
    out = {"xp": xp, "level": lvl, "level_from": lo, "level_to": hi, "streak": streak, "best_streak": best,
           "played_today": today in days, "minutes": round(minutes), "badges": badges}
    _ach_cache[key] = (time.time(), out)
    return out

def achievements_public(u):
    """What friends see: level, streak and the best badges."""
    a = achievements(u)
    top = sorted([b for b in a["badges"] if b["tier"]], key=lambda b: (-b["tier"], -b["value"]))[:4]
    return {"level": a["level"], "streak": a["streak"], "badges": [{k: b[k] for k in ("id", "name", "icon", "tier")} for b in top]}

def achievements_on(): return bool(cfg().get("feature_achievements", True))

@app.route("/api/achievements")
def api_achievements():
    u = _me()
    return jsonify(achievements(u, max(-900, min(900, request.args.get("tz", 0, type=int)))))

# ============================================================
# FRIENDS CHART AND TIME CAPSULE
# ============================================================
# The chart: the week's most played songs among a listener and their friends who share their listening, with where each
# song was the week before. The time capsule: what a listener played on this day in earlier years (or a month ago), and
# favourites they haven't played in a while. Both only ever read the listening log of people who share it.
def chart_on(): return social_on() and bool(cfg().get("feature_chart", True))
def capsule_on(): return bool(cfg().get("feature_capsule", True))

def _song(rel, **extra):
    m = library_entry(rel) or {}
    return dict(rel=rel, title=m.get("title") or Path(rel).stem, artist=m.get("artist") or "", **extra)

def _chart(people, start, end):
    marks = ",".join("?" * len(people))
    with _db_lock:
        rows = db().execute(f"SELECT user, rel, SUM(n) FROM plays WHERE b = 0 AND ts >= ? AND ts < ? AND user IN ({marks}) GROUP BY user, rel",
                            [start, end] + people).fetchall()
    per = {}
    for user, rel, n in rows:
        if not isinstance(library_entry(rel), dict): continue
        e = per.setdefault(rel, {"plays": 0, "users": {}})
        e["plays"] += n
        e["users"][user] = e["users"].get(user, 0) + n
    # Songs several people play rank above one person's loop.
    return sorted(per.items(), key=lambda kv: -(kv[1]["plays"] * (1 + .6 * (len(kv[1]["users"]) - 1))))

@app.route("/api/social/chart")
def social_chart():
    u = _me()
    if not chart_on(): return jsonify({"off": True, "items": []})
    with users_lock:
        friends = [f for f in social_rec(users_data[u])["friends"]
                   if f in users_data and social_rec(users_data[f])["share_activity"] and not blocked_either(u, f)]
        people = [u] + friends
        cards = {p: user_card(p) for p in people}
    now, week = time.time(), 7 * 86400
    before = {rel: i + 1 for i, (rel, _) in enumerate(_chart(people, now - 2 * week, now - week)[:100])}
    items = []
    for i, (rel, e) in enumerate(_chart(people, now - week, now)[:20]):
        who = sorted(e["users"], key=lambda x: -e["users"][x])
        items.append(_song(rel, rank=i + 1, prev=before.get(rel), plays=e["plays"], listeners=[cards[x] for x in who[:5]], n_listeners=len(who)))
    return jsonify({"items": items, "friends": len(friends), "from": now - week, "to": now})

@app.route("/api/timecapsule")
def api_timecapsule():
    u = _me()
    if not capsule_on(): return jsonify({"off": True})
    tz = max(-900, min(900, request.args.get("tz", 0, type=int)))
    local = lambda ts: datetime.utcfromtimestamp(ts - tz * 60)
    today = local(time.time()).date()
    last_month = today.replace(day=1) - timedelta(days=1)
    month_ago = last_month.replace(day=min(today.day, last_month.day))
    with _db_lock: rows = db().execute("SELECT ts, rel, n FROM plays WHERE user = ?", (u,)).fetchall()
    years, month, totals, last = collections.defaultdict(Counter), Counter(), Counter(), {}
    for ts, rel, n in rows:
        totals[rel] += n
        last[rel] = max(last.get(rel, 0), ts)
        d = local(ts).date()
        if (d.month, d.day) == (today.month, today.day) and d.year < today.year: years[d.year][rel] += n
        elif d == month_ago: month[rel] += n
    keep = lambda c: [r for r, _ in c.most_common() if isinstance(library_entry(r), dict)]
    out = {"today": today.isoformat(),
           "years": [{"year": y, "ago": today.year - y, "songs": [_song(r) for r in keep(years[y])[:12]]} for y in sorted(years, reverse=True)],
           "month": {"date": month_ago.isoformat(), "songs": [_song(r) for r in keep(month)[:12]]} if month else None,
           "rediscover": [_song(r, plays=totals[r]) for r in keep(totals) if totals[r] >= 4 and time.time() - last[r] > 45 * 86400][:40]}
    out["years"] = [y for y in out["years"] if y["songs"]]
    return jsonify(out)

# ============================================================
# INTERNET RADIO
# ============================================================
# Stations everyone on the server can play (added by admins, kept in axdio.db) and each listener's own (in their
# account, if the server allows them). The player never connects to a station itself: the server relays the stream,
# so http-only stations play on an HTTPS server, listeners' addresses stay private, and the song titles a station
# sends inside its stream (ICY metadata) are read out and offered at /api/radio/<id>/now. Stations listeners add may
# only point at public internet addresses (checked on the address actually connected to, every time, so a name that
# later resolves to the local network gets nowhere); stations admins add may also be on the home network.
import ipaddress, socket, html as _html
RADIO_SHARED_MAX, RADIO_OWN_MAX = 300, 100
RADIO_STREAMS_MAX, RADIO_STREAMS_EACH = 16, 3
RADIO_ID_RE = re.compile(r"^[su][0-9a-f]{10}$")
RADIO_PLAYLIST_TYPES = ("audio/x-scpls", "audio/scpls", "application/pls+xml", "audio/x-mpegurl", "audio/mpegurl",
                        "application/x-mpegurl", "application/vnd.apple.mpegurl", "application/xspf+xml", "text/plain")
_radio_lock = threading.Lock()
_radio_now = {}          # station id -> {"title", "at"}: the song a station said is on
_radio_streams = {}      # station id -> relays open now
_radio_by = Counter()    # listener (account or address) -> relays open now
_radio_checks = {}       # listener -> times of recent address checks

class RadioError(Exception):
    """Why a station can't be played, in words for the listener."""

def radio_on(): return bool(cfg().get("feature_radio", True))
def radio_own_on(): return bool(cfg().get("radio_user_stations", True))
def _radio_admin(u): return bool(u and (users_data.get(u) or {}).get("is_admin"))

def radio_shared():
    try: v = json.loads(_kv_get("radio_stations") or "[]")
    except ValueError: v = []
    return [s for s in v if isinstance(s, dict) and RADIO_ID_RE.match(str(s.get("id") or ""))]

def radio_save_shared(stations): _kv_set("radio_stations", json.dumps(stations))

def radio_own(u):
    if not u: return []
    with users_lock: return list((users_data.get(u) or {}).get("radio_stations") or [])

def radio_find(sid, u):
    """(station, shared) for a station this listener can play, or (None, False)."""
    if not RADIO_ID_RE.match(sid or ""): return None, False
    if sid[0] == "s": return next((s for s in radio_shared() if s["id"] == sid), None), True
    return next((s for s in radio_own(u) if s.get("id") == sid), None), False

def _radio_url(v, field="stream address"):
    v = str(v or "").strip()
    if not v: return ""
    if len(v) > 1000 or re.search(r"\s", v): raise RadioError(f"That {field} doesn't look right.")
    p = urllib.parse.urlsplit(v)
    if p.scheme not in ("http", "https") or not p.hostname: raise RadioError(f"The {field} must start with http:// or https://.")
    try: p.port
    except ValueError: raise RadioError(f"That {field} doesn't look right.")
    return v

def radio_clean(d, old=None):
    """A station from the apps, checked and tidied (raises RadioError)."""
    if not isinstance(d, dict): raise RadioError("That isn't a station.")
    old = old or {}
    name = re.sub(r"\s+", " ", str(d.get("name", old.get("name")) or "")).strip()[:80]
    url = _radio_url(d.get("url", old.get("url")))
    if not url: raise RadioError("Add the station's stream address.")
    if not name: raise RadioError("Give the station a name.")
    st = {"id": old.get("id") or "", "name": name, "url": url,
          "homepage": _radio_url(d.get("homepage", old.get("homepage")), "website address"),
          "genre": re.sub(r"\s+", " ", str(d.get("genre", old.get("genre")) or "")).strip()[:60],
          "added": old.get("added") or time.time()}
    return st

def radio_view(st, shared, u):
    mine = (_radio_admin(u) if shared else True)
    out = {"id": st["id"], "name": st["name"], "homepage": st.get("homepage") or "", "genre": st.get("genre") or "",
           "shared": shared, "editable": bool(u) and mine}
    if u and mine: out["url"] = st["url"]
    return out

def _radio_addr_ok(ip, allow_private):
    ip = ipaddress.ip_address(ip.split("%")[0])
    if ip.version == 6 and ip.ipv4_mapped: ip = ip.ipv4_mapped
    if ip.is_unspecified or ip.is_multicast: return False
    return allow_private or ip.is_global

class _RadioReader:
    """The body of a station's answer, also when it comes in chunks."""
    def __init__(self, f, chunked): self.f, self.chunked, self.left = f, chunked, 0
    def read1(self, n):
        if not self.chunked: return self.f.read1(n)
        if self.left == 0:
            try: self.left = int(self.f.readline(100).split(b";")[0].strip() or b"0", 16)
            except ValueError: return b""
            if self.left <= 0: return b""
        b = self.f.read1(min(n, self.left))
        self.left -= len(b)
        if self.left == 0: self.f.readline(10)
        return b
    def read(self, n):
        out = b""
        while len(out) < n:
            b = self.read1(n - len(out))
            if not b: break
            out += b
        return out

class RadioConn:
    def __init__(self, sock, f, headers, url):
        self.sock, self.headers, self.url = sock, headers, url
        self.body = _RadioReader(f, "chunked" in headers.get("transfer-encoding", "").lower())
        self._f = f
    def close(self):
        for x in (self._f, self.sock):
            try: x.close()
            except Exception: pass

def _radio_open(url, allow_private, timeout=8):
    """One request to a station (no redirects or playlists followed): a RadioConn, a redirect target, or RadioError."""
    p = urllib.parse.urlsplit(url)
    tls = p.scheme == "https"
    port = p.port or (443 if tls else 80)
    try: infos = socket.getaddrinfo(p.hostname, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError): raise RadioError("Couldn't find that station's server. Check the address.")
    infos = [i for i in infos if _radio_addr_ok(i[4][0], allow_private)]
    if not infos: raise RadioError("That address is on a private network. Only an admin can add stations there.")
    sock, last = None, None
    for fam, kind, proto, _, addr in infos[:3]:
        try:
            sock = socket.socket(fam, kind, proto); sock.settimeout(timeout); sock.connect(addr)
            # Checked again on the address really connected to.
            if not _radio_addr_ok(sock.getpeername()[0], allow_private): raise OSError("not allowed")
            break
        except OSError as ex:
            last = ex
            if sock: sock.close()
            sock = None
    if not sock: raise RadioError("Couldn't reach the station." if str(last) != "not allowed" else "That address is on a private network.")
    try:
        if tls: sock = ssl.create_default_context().wrap_socket(sock, server_hostname=p.hostname)
        path = urllib.parse.quote(p.path or "/", safe="/%:@!$&'()*+,;=-._~")
        if p.query: path += "?" + urllib.parse.quote(p.query, safe="/%:@!$&'()*+,;=-._~?")
        host = f"[{p.hostname}]" if ":" in p.hostname else p.hostname
        if p.port: host += f":{p.port}"
        lines = [f"GET {path} HTTP/1.0", f"Host: {host}", f"User-Agent: Axdio/{AXDIO_VERSION}", "Accept: */*", "Icy-MetaData: 1", "Connection: close"]
        if p.username:
            cred = urllib.parse.unquote(p.username) + ":" + urllib.parse.unquote(p.password or "")
            lines.append("Authorization: Basic " + base64.b64encode(cred.encode()).decode())
        sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("latin-1"))
        f = sock.makefile("rb")
        status = f.readline(1024).decode("latin-1").split(None, 2)
        if len(status) < 2 or not status[0].upper().startswith(("HTTP/", "ICY")) or not status[1].isdigit():
            raise RadioError("That address doesn't answer like a radio station.")
        code, headers = int(status[1]), {}
        for _ in range(100):
            line = f.readline(8192).decode("latin-1")
            if line in ("\r\n", "\n", ""): break
            k, _, v = line.partition(":")
            headers[k.strip().lower()] = v.strip()
        if code in (301, 302, 303, 307, 308) and headers.get("location"):
            f.close(); sock.close()
            return urllib.parse.urljoin(url, headers["location"])
        if code != 200:
            f.close(); sock.close()
            raise RadioError({401: "The station wants a password.", 403: "The station refused to play here.",
                              404: "There's no stream at that address."}.get(code, f"The station answered with an error ({code})."))
        return RadioConn(sock, f, headers, url)
    except (OSError, ssl.SSLError, UnicodeError) as ex:
        try: sock.close()
        except Exception: pass
        raise RadioError("The station's secure connection failed." if isinstance(ex, ssl.SSLError) else "Couldn't reach the station.")

def _radio_playlist(text):
    """Stream addresses in a .pls, .m3u or .xspf playlist."""
    if "#EXT-X-" in text: raise RadioError("This is an HLS stream (.m3u8), which Axdio can't relay yet. Use the station's MP3 or AAC stream.")
    urls = re.findall(r"(?im)^\s*File\d+\s*=\s*(https?://\S+)", text) or re.findall(r"(?im)^\s*(https?://\S+)", text) \
        or re.findall(r"<location>\s*(https?://[^<\s]+)\s*</location>", text)
    return [_html.unescape(u) for u in urls[:5]]

def radio_connect(url, allow_private, depth=0):
    """Open a station's stream: redirects and playlists (.pls/.m3u) followed. A RadioConn whose body is audio."""
    for _ in range(6):
        r = _radio_open(url, allow_private)
        if isinstance(r, str):
            _radio_url(r); url = r; continue
        ct = r.headers.get("content-type", "").split(";")[0].strip().lower()
        if ct in RADIO_PLAYLIST_TYPES or (not ct.startswith("audio/mpeg") and re.search(r"\.(pls|m3u8?|xspf)$", urllib.parse.urlsplit(url).path, re.I)):
            text = r.body.read(64 * 1024).decode("utf-8", "replace"); r.close()
            urls = _radio_playlist(text)
            if not urls or depth >= 2: raise RadioError("That playlist has no stream in it.")
            err = None
            for u2 in urls[:3]:
                try: return radio_connect(_radio_url(u2), allow_private, depth + 1)
                except RadioError as ex: err = ex
            raise err
        if ct.startswith(("text/", "application/json", "application/xml", "application/xhtml")):
            r.close()
            raise RadioError("That address is a web page, not a stream. Look for the station's stream link (it often ends in .mp3, .aac, .pls or .m3u).")
        return r
    raise RadioError("The station sends the player round in circles (too many redirects).")

def radio_type(conn):
    ct = conn.headers.get("content-type", "").split(";")[0].strip().lower()
    if ct in ("audio/aacp", "audio/x-aac", "audio/aac"): return "audio/aac"
    if ct.startswith("audio/") or ct == "application/ogg": return ct
    return "audio/mpeg"

def radio_meta(sid, raw):
    """Read the song title out of a station's ICY metadata block."""
    text = raw.rstrip(b"\0")
    try: text = text.decode("utf-8")
    except UnicodeDecodeError: text = text.decode("latin-1")
    m = re.search(r"StreamTitle='(.*?)';", text, re.S)
    if not m: return
    title = re.sub(r"\s+", " ", m.group(1)).strip()[:200]
    with _radio_lock:
        if (_radio_now.get(sid) or {}).get("title") != title: _radio_now[sid] = {"title": title, "at": time.time()}

def radio_relay(conn, sid, who):
    """The station's audio, with the metadata blocks taken out (and read)."""
    try:
        try: metaint = int(conn.headers.get("icy-metaint") or 0)
        except ValueError: metaint = 0
        if not 0 < metaint <= 1 << 20: metaint = 0
        left = metaint
        while True:
            chunk = conn.body.read1(min(left, 16384) if metaint else 16384)
            if not chunk: break
            yield chunk
            if metaint:
                left -= len(chunk)
                if left == 0:
                    n = conn.body.read(1)
                    if not n: break
                    if n[0]: radio_meta(sid, conn.body.read(n[0] * 16))
                    left = metaint
    except (OSError, ssl.SSLError):
        pass
    finally:
        conn.close()
        with _radio_lock:
            _radio_streams[sid] = max(0, _radio_streams.get(sid, 1) - 1)
            _radio_by[who] -= 1
            if _radio_by[who] <= 0: del _radio_by[who]

def _radio_who(u): return u or "ip:" + client_ip()

def _radio_may_add(u, shared):
    if not u: raise RadioError("Sign in to add stations.")
    if shared and not _radio_admin(u): raise RadioError("Only admins can add stations for everyone.")
    if not shared and not radio_own_on(): raise RadioError("Adding your own stations is turned off on this server.")

def radio_check(url, allow_private):
    """Try a stream address: what the station says about itself."""
    conn = radio_connect(url, allow_private)
    try:
        h = conn.headers
        if not conn.body.read1(2048): raise RadioError("The station didn't send any sound.")
        out = {"ok": True, "type": radio_type(conn), "titles": bool(h.get("icy-metaint"))}
        for k, hk in (("name", "icy-name"), ("genre", "icy-genre"), ("homepage", "icy-url"), ("bitrate", "icy-br")):
            v = re.sub(r"\s+", " ", h.get(hk) or "").strip()
            if v and not (k == "homepage" and not re.match(r"https?://", v)): out[k] = v[:200]
        return out
    finally:
        conn.close()

def _radio_rate(who):
    with _radio_lock:
        t = [x for x in _radio_checks.get(who, []) if x > time.time() - 600]
        if len(t) >= 30: raise RadioError("That's a lot of stations at once. Try again in a few minutes.")
        _radio_checks[who] = t + [time.time()]

def _radio_err(ex, code=400): return jsonify({"error": str(ex)}), code

@app.route("/api/radio", methods=["GET", "POST"])
def radio_api():
    u = get_current_user()
    if request.method == "GET":
        out = [radio_view(s, True, u) for s in radio_shared()] + [radio_view(s, False, u) for s in radio_own(u)]
        return jsonify({"stations": out, "can_add": bool(u) and radio_own_on(), "can_share": _radio_admin(u)})
    d = request.get_json(silent=True) or {}
    shared = bool(d.get("shared"))
    try:
        _radio_may_add(u, shared)
        st = radio_clean(d)
        _radio_rate(_radio_who(u))
        if not d.get("skip_check"): radio_check(st["url"], shared or _radio_admin(u))
    except RadioError as ex: return _radio_err(ex)
    st["id"] = ("s" if shared else "u") + secrets.token_hex(5)
    if shared:
        with _radio_lock:
            have = radio_shared()
            if len(have) >= RADIO_SHARED_MAX: return _radio_err(f"There can be up to {RADIO_SHARED_MAX} stations for everyone.")
            radio_save_shared(have + [st])
        activity("radio", f"Added the radio station {st['name']} for everyone", u)
    else:
        with users_lock:
            mine = users_data[u].setdefault("radio_stations", [])
            if len(mine) >= RADIO_OWN_MAX: return _radio_err(f"You can have up to {RADIO_OWN_MAX} stations of your own.")
            mine.append(st); save_users(u)
    return jsonify(radio_view(st, shared, u))

@app.route("/api/radio/check", methods=["POST"])
def radio_check_api():
    u = get_current_user()
    d = request.get_json(silent=True) or {}
    shared = bool(d.get("shared"))
    try:
        _radio_may_add(u, shared)
        url = _radio_url(d.get("url"))
        if not url: raise RadioError("Add the station's stream address.")
        _radio_rate(_radio_who(u))
        return jsonify(radio_check(url, shared or _radio_admin(u)))
    except RadioError as ex: return _radio_err(ex)

@app.route("/api/radio/<sid>", methods=["GET", "POST", "DELETE"])
def radio_station_api(sid):
    u = get_current_user()
    st, shared = radio_find(sid, u)
    if not st: return _radio_err("That station isn't here anymore.", 404)
    if request.method == "GET": return jsonify(radio_view(st, shared, u))
    if not u or (shared and not _radio_admin(u)): return _radio_err("Only admins can change stations for everyone.", 403)
    if request.method == "DELETE":
        if shared:
            with _radio_lock: radio_save_shared([s for s in radio_shared() if s["id"] != sid])
            activity("radio", f"Removed the radio station {st['name']}", u)
        else:
            with users_lock:
                users_data[u]["radio_stations"] = [s for s in users_data[u].get("radio_stations") or [] if s.get("id") != sid]
                save_users(u)
        return jsonify({"deleted": True, "id": sid})
    d = request.get_json(silent=True) or {}
    try:
        new = radio_clean(d, st)
        if new["url"] != st["url"]:
            _radio_rate(_radio_who(u))
            radio_check(new["url"], shared or _radio_admin(u))
    except RadioError as ex: return _radio_err(ex)
    if shared:
        with _radio_lock: radio_save_shared([new if s["id"] == sid else s for s in radio_shared()])
    else:
        with users_lock:
            users_data[u]["radio_stations"] = [new if s.get("id") == sid else s for s in users_data[u].get("radio_stations") or []]
            save_users(u)
    return jsonify(radio_view(new, shared, u))

def radio_stream_response(st, shared, u):
    """The relayed stream of a station, or a RadioError (with .code) saying why not."""
    sid, who = st["id"], _radio_who(u)
    def err(msg, code):
        ex = RadioError(msg); ex.code = code; return ex
    with _radio_lock:
        if sum(_radio_streams.values()) >= RADIO_STREAMS_MAX: return err("Too many stations are playing on this server right now.", 503)
        if _radio_by[who] >= RADIO_STREAMS_EACH: return err("You're already playing radio on several devices.", 429)
        _radio_streams[sid] = _radio_streams.get(sid, 0) + 1; _radio_by[who] += 1
    try:
        conn = radio_connect(st["url"], shared or _radio_admin(u))
    except RadioError as ex:
        with _radio_lock:
            _radio_streams[sid] -= 1; _radio_by[who] -= 1
            if _radio_by[who] <= 0: del _radio_by[who]
        ex.code = 502
        return ex
    return Response(radio_relay(conn, sid, who), mimetype=radio_type(conn), direct_passthrough=True,
                    headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

@app.route("/api/radio/<sid>/stream")
def radio_stream_api(sid):
    u = get_current_user()
    st, shared = radio_find(sid, u)
    if not st: return _radio_err("That station isn't here anymore.", 404)
    r = radio_stream_response(st, shared, u)
    return _radio_err(r, r.code) if isinstance(r, RadioError) else r

@app.route("/api/radio/<sid>/now")
def radio_now_api(sid):
    st, _ = radio_find(sid, get_current_user())
    if not st: return _radio_err("That station isn't here anymore.", 404)
    with _radio_lock:
        n = dict(_radio_now.get(sid) or {})
        live = _radio_streams.get(sid, 0) > 0
    title = n.get("title", "") if live else ""
    artist, _, song = title.partition(" - ")
    if not song: artist, song = "", title
    return jsonify({"title": title, "artist": artist.strip(), "song": song.strip(), "since": n.get("at") if title else None},
                   ), 200, {"Cache-Control": "no-store"}



# --- AUDIOBOOKS ---
# Songs in an audiobook folder or with an audiobook genre (Features → Audiobooks), and every .m4b file, are books. The
# library index marks them ("book": true) and the players treat them differently: they play in order, never crossfade,
# can play faster or slower, start where the listener stopped and show their chapters. Where each listener is in each
# book is kept in their account (book_progress: rel → position), so it carries over between their devices; Subsonic
# apps see the same positions as bookmarks. Chapters are read when a book is opened: from the file's own chapters
# (m4b/MP4, MP3 CHAP frames, Vorbis CHAPTERxxx comments) or from a .cue sheet next to it.
BOOK_PROGRESS_MAX = 500
BOOK_CHAPTERS_MAX = 1000

def books_on(): return bool(cfg().get("feature_books", True))

def book_rules():
    """What makes a song a book, from the settings (None when audiobooks are off)."""
    c = cfg()
    if not c.get("feature_books", True): return None
    split = lambda v: frozenset(x.strip().lower() for x in re.split(r"[,;\n]", str(v or "")) if x.strip())
    return {"folders": split(c.get("book_folders")), "genres": split(c.get("book_genres"))}

# The index asks this for every song: the answers per folder and per genre tag are kept (few of each).
@functools.lru_cache(maxsize=1 << 14)
def _book_folder(folder, folders):
    return any(p.strip().lower() in folders for p in folder.split("/"))

@functools.lru_cache(maxsize=4096)
def _book_genre(g, genres):
    return any(x.strip().lower() in genres for x in re.split(r"[;,/]", g))

def is_book(rel, item, rules):
    if not rules: return False
    rel = str(rel)
    if rel.lower().endswith(".m4b"): return True
    if rules["folders"]:
        rel = rel.replace("\\", "/")
        if "/" in rel and _book_folder(rel.rsplit("/", 1)[0], frozenset(rules["folders"])): return True
    g = str((item or {}).get("genre") or "")
    return bool(g and rules["genres"] and _book_genre(g, frozenset(rules["genres"])))

def _ch_time(v):
    """"01:02:03.5", "62:03" or seconds as seconds (None when it isn't a time)."""
    v = str(v or "").strip()
    try:
        if ":" not in v: return float(v)
        parts = [float(x) for x in v.split(":")]
        if len(parts) > 3: return None
        sec = 0.0
        for x in parts: sec = sec * 60 + x
        return sec
    except ValueError: return None

def _chapters_ffprobe(path):
    if not shutil.which("ffprobe"): return None
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_chapters", str(path)],
                             capture_output=True, text=True, timeout=30).stdout
        chs = json.loads(out or "{}").get("chapters") or []
    except (OSError, subprocess.SubprocessError, ValueError): return None
    return [(_ch_time(c.get("start_time")), str((c.get("tags") or {}).get("title") or "")) for c in chs]

def _chapters_tags(path):
    """Chapters from the tags with mutagen (where ffprobe isn't installed)."""
    if not HAS_MUTAGEN: return []
    ext = path.suffix.lower()
    try:
        if ext == ".mp3":
            from mutagen.id3 import ID3
            out = []
            for f in ID3(str(path)).getall("CHAP"):
                t = f.sub_frames.get("TIT2") if hasattr(f, "sub_frames") else None
                out.append((f.start_time / 1000, str(t.text[0]) if t and t.text else ""))
            return out
        if ext in (".m4a", ".m4b", ".mp4"):
            return [(c.start, c.title or "") for c in (MP4(str(path)).chapters or [])]
        import mutagen
        audio = mutagen.File(str(path))
        tags = (audio.tags if audio is not None else None) or {}
        out = []
        for k in list(tags.keys()):
            m = re.fullmatch(r"chapter(\d{1,4})", str(k), re.I)
            if m: out.append((_ch_time(_first(tags, k)), _first(tags, k + "NAME", k + "name", k.lower() + "name") or ""))
        return out
    except Exception: return []

def _cue_for(path):
    """The cue sheet that describes this file: <name>.cue, or another .cue in its folder that names it."""
    cands = [path.with_suffix(".cue"), path.parent / (path.name + ".cue")]
    try: cands += sorted(p for p in path.parent.iterdir() if p.suffix.lower() == ".cue" and p not in cands)
    except OSError: pass
    for c in cands:
        try:
            if not c.is_file() or c.stat().st_size > 1_000_000: continue
            raw = c.read_bytes()
        except OSError: continue
        try: text = raw.decode("utf-8-sig")
        except UnicodeDecodeError: text = raw.decode("latin-1")
        if c.stem.lower() in (path.stem.lower(), path.name.lower()) or path.name.lower() in text.lower(): return text
    return None

def _chapters_cue(path):
    text = _cue_for(path)
    if not text: return []
    files = re.findall(r'(?im)^\s*FILE\s+"?(.+?)"?\s+\w+\s*$', text)
    mine = len(files) <= 1
    out, title, in_track = [], "", False
    for line in text.splitlines():
        line = line.strip()
        m = re.match(r'FILE\s+"?(.+?)"?\s+\w+$', line, re.I)
        if m: mine = len(files) <= 1 or Path(m.group(1).replace("\\", "/")).name.lower() == path.name.lower(); continue
        if not mine: continue
        if re.match(r"TRACK\s+\d+", line, re.I): in_track, title = True, ""; continue
        m = re.match(r'TITLE\s+"?(.*?)"?$', line, re.I)
        if m and in_track: title = m.group(1); continue
        m = re.match(r"INDEX\s+01\s+(\d+):(\d{1,2}):(\d{1,2})$", line, re.I)
        if m and in_track: out.append((int(m.group(1)) * 60 + int(m.group(2)) + int(m.group(3)) / 75, title))
    return out

def _tidy_chapters(raw, duration=None):
    pts = sorted((s, t) for s, t in (raw or []) if s is not None and s >= 0 and (not duration or s < duration))
    out = []
    for s, t in pts:
        if out and s - out[-1]["start"] < 1: continue                      # the same point twice
        out.append({"start": round(s, 3), "title": re.sub(r"\s+", " ", str(t or "")).strip()[:200]})
    if len(out) < 2: return []                                              # one "chapter" is just the file
    if out[0]["start"] > 1: out.insert(0, {"start": 0, "title": ""})
    for i, c in enumerate(out[:BOOK_CHAPTERS_MAX]):
        if not c["title"]: c["title"] = f"Chapter {i + 1}"
    return out[:BOOK_CHAPTERS_MAX]

def read_chapters(path, duration=None):
    raw = _chapters_ffprobe(path)
    if raw is None: raw = _chapters_tags(path)
    return _tidy_chapters(raw, duration) or _tidy_chapters(_chapters_cue(path), duration)

_book_chapters = collections.OrderedDict()   # (rel, mtime) -> chapters
_book_lock = threading.Lock()

def book_chapters(rel):
    if not rel or is_source_path(rel) or rel.startswith("@"): return []
    path = resolve_safe_music_file(rel)
    if not path or path.suffix.lower() not in AUDIO_TYPES: return []
    key = (rel, path.stat().st_mtime)
    with _book_lock:
        if key in _book_chapters:
            _book_chapters.move_to_end(key); return _book_chapters[key]
    with library_cache_lock: dur = (library_cache_data.get(rel) or {}).get("duration")
    ch = read_chapters(path, dur)
    with _book_lock:
        _book_chapters[key] = ch
        while len(_book_chapters) > 500: _book_chapters.popitem(last=False)
    return ch

def book_progress(u):
    with users_lock: return dict((users_data.get(u) or {}).get("book_progress") or {})

def book_set(u, rel, pos=None, dur=None, done=None, clear=False):
    """Where a listener is in a book's file (pos in seconds); done when they reached its end. Returns the entry."""
    with users_lock:
        rec = users_data.get(u)
        if rec is None: return None
        prog = rec.setdefault("book_progress", {})
        if clear:
            prog.pop(rel, None); save_users(u); return None
        old = prog.get(rel) or {}
        e = {"pos": round(max(0.0, min(float(pos if pos is not None else old.get("pos", 0)), 172800.0)), 1), "at": int(time.time())}
        d = float(dur) if dur else old.get("dur")
        if d and 0 < d <= 172800: e["dur"] = round(d, 1)
        if done is None: done = bool(e.get("dur") and e["pos"] >= e["dur"] - min(15, e["dur"] * .05))   # the last 15 s (or 5%)
        if done: e["done"] = True
        prog[rel] = e
        if len(prog) > BOOK_PROGRESS_MAX:
            for k in sorted(prog, key=lambda r: prog[r].get("at", 0))[:len(prog) - BOOK_PROGRESS_MAX]: prog.pop(k, None)
        save_users(u)
        return e

def _book_rel_ok(rel):
    if not isinstance(rel, str) or not rel or len(rel) > 1000 or is_source_path(rel): return False
    return rel in ss_library()["by_rel"]                  # the library index, with music other servers share

@app.route("/api/books")
def books_api():
    """Where the signed-in listener is in each book they've started (signed out, the players keep it themselves)."""
    u = get_current_user()
    return jsonify({"signed_in": bool(u), "progress": book_progress(u) if u else {}}), 200, {"Cache-Control": "no-store"}

@app.route("/api/books/progress", methods=["POST"])
def books_progress_api():
    u = get_current_user()
    if not u: return jsonify({"error": "Sign in to keep your place in books on every device.", "login_required": True}), 401
    d = request.get_json(silent=True) or {}
    items = d.get("items") if isinstance(d.get("items"), list) else [d]
    out = {}
    for it in items[:50]:
        if not isinstance(it, dict): continue
        rel = it.get("rel")
        if not _book_rel_ok(rel): continue
        try:
            pos = None if it.get("pos") is None else float(it["pos"])
            dur = None if it.get("dur") is None else float(it["dur"])
        except (TypeError, ValueError): return jsonify({"error": "That position doesn't look right."}), 400
        if (pos is not None and pos != pos) or (dur is not None and dur != dur): return jsonify({"error": "That position doesn't look right."}), 400
        out[rel] = book_set(u, rel, pos, dur, it.get("done") if isinstance(it.get("done"), bool) else None, clear=bool(it.get("clear")))
    if not out and items: return jsonify({"error": "That isn't a song in the library."}), 400
    return jsonify({"ok": True, "progress": out})

@app.route("/api/books/chapters")
def books_chapters_api():
    rel = request.args.get("rel") or ""
    if is_source_path(rel) or rel.startswith("@"): return jsonify({"chapters": []})
    if not resolve_safe_music_file(rel): return jsonify({"error": "That file isn't in the library."}), 404
    return jsonify({"chapters": book_chapters(rel)}), 200, {"Cache-Control": "private, max-age=3600"}


# --- YouTube cookies from a cookie server ---
# YouTube asks most servers to "confirm you're not a bot" unless they send a signed-in browser's cookies, and the
# cookies.txt an admin exports goes bad after a while. With a cookie server set (tools/youtube-cookies: a tiny program
# next to a browser that stays signed in), Axdio keeps a fresh copy in config/youtube-cookies/cookies.txt: every few
# days, and whenever a plugin says YouTube turned its cookies down (api.youtube_cookies_failed()). A health check every
# 15 minutes says whether the cookie server is reachable and signed in, and now and then whether YouTube accepts the
# cookies. Cookie values are never logged, shown or sent anywhere but YouTube.
YTC_DIR = CONFIG_DIR / "youtube-cookies"
YTC_FILE = YTC_DIR / "cookies.txt"
YTC_STATE_FILE = YTC_DIR / "state.json"
YTC_TEST_URL = "https://www.youtube.com/account"   # a signed-in page: its config says LOGGED_IN true or false
_ytc_lock = threading.Lock()                       # one fetch or check at a time
_ytc = {"state": None}


def _ytc_state():
    if _ytc["state"] is None:
        st = _load_json_file(YTC_STATE_FILE, {})
        _ytc["state"] = st if isinstance(st, dict) else {}
    return _ytc["state"]


def _ytc_save():
    try: _save_json_file(YTC_STATE_FILE, _ytc_state())
    except Exception as ex: print(f"[WARN] YouTube cookies: couldn't save the status: {ex}")


def ytc_configured():
    c = cfg()
    return bool(str(c.get("cookie_server_url") or "").strip() and str(c.get("cookie_server_token") or "").strip())


def youtube_cookies_path():
    """The cookies.txt kept fresh from the cookie server, or None (none set up, or nothing fetched yet)."""
    try: return str(YTC_FILE) if ytc_configured() and YTC_FILE.is_file() and YTC_FILE.stat().st_size > 0 else None
    except OSError: return None


def _ytc_get(path, limit=2 * 1024 * 1024):
    """(status, body) of a GET to the cookie server, with its token. Never through a proxy: it's on a private network."""
    base = str(cfg().get("cookie_server_url") or "").strip().rstrip("/")
    req = urllib.request.Request(base + path, headers={"Authorization": "Bearer " + str(cfg().get("cookie_server_token") or "").strip(),
                                                       "User-Agent": f"Axdio/{AXDIO_VERSION}"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=15) as r: return r.status, r.read(limit + 1)[:limit]
    except urllib.error.HTTPError as ex:
        return ex.code, ex.read(4096)


def _ytc_error(code, body):
    try: return str(json.loads(body).get("error") or "")[:200]
    except Exception: return f"It answered {code}."


def ytc_check_server():
    """Ask the cookie server whether it's there and signed in to YouTube (no cookies are sent for this)."""
    st, now = _ytc_state(), time.time()
    try:
        code, body = _ytc_get("/health", 64 * 1024)
        if code == 200:
            h = json.loads(body)
            res = {"at": now, "ok": True, "signed_in": bool(h.get("signed_in")), "profile": bool(h.get("profile")),
                   "error": "" if h.get("ok") else str(h.get("error") or "")[:200]}
        else:
            res = {"at": now, "ok": False, "kind": "token" if code in (401, 403) else "error", "error": _ytc_error(code, body)}
    except Exception as ex:
        res = {"at": now, "ok": False, "kind": "unreachable", "error": f"{type(ex).__name__}: {str(ex)[:160]}"}
    st["server"] = res
    return res


def _ytc_cookie_lines(text):
    return [ln for ln in text.splitlines() if ln.strip() and not ln.startswith("#") and len(ln.split("\t")) >= 7]


def ytc_fetch(why):
    """Get fresh cookies from the cookie server into YTC_FILE (atomically). True when they were saved."""
    st, now = _ytc_state(), time.time()
    try:
        code, body = _ytc_get("/cookies.txt")
        if code != 200: raise ValueError(_ytc_error(code, body))
        text = body.decode("utf-8", "replace")
        lines = _ytc_cookie_lines(text)
        if not any(ln.split("\t")[0].lower().endswith("youtube.com") for ln in lines):
            raise ValueError("It sent no YouTube cookies.")
        YTC_DIR.mkdir(parents=True, exist_ok=True)
        try: os.chmod(YTC_DIR, 0o700)
        except OSError: pass
        tmp = YTC_FILE.with_name(YTC_FILE.name + ".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text if text.endswith("\n") else text + "\n")
            f.flush(); os.fsync(f.fileno())
        os.replace(tmp, YTC_FILE)
        st["refresh"] = {"at": now, "ok": True, "count": len(lines), "why": why}
        st["saved_at"] = now
        st.pop("test", None)          # the old test was of the old cookies
        activity("system", f"Got fresh YouTube cookies from the cookie server ({why}).")
        plugin_emit("youtube_cookies", path=str(YTC_FILE), why=why)
        return True
    except Exception as ex:
        msg = str(ex) if isinstance(ex, ValueError) else f"Couldn't reach it ({type(ex).__name__})."
        st["refresh"] = {"at": now, "ok": False, "error": msg[:200], "why": why}
        return False


def _ytc_proxy():
    """The proxy YouTube is reached through (the Downloader's setting, or AXDIO_YOUTUBE_PROXY), if any."""
    p = str(cfg().get("downloader_youtube_proxy") or os.environ.get("AXDIO_YOUTUBE_PROXY") or "").strip()
    return {"http": p, "https": p} if p else None


def ytc_test():
    """Does YouTube take the cookies? Opens its account page with them: signed in, it says LOGGED_IN true."""
    st, now = _ytc_state(), time.time()
    if not YTC_FILE.is_file():
        st["test"] = {"at": now, "working": None, "error": "No cookies yet."}
        return st["test"]
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **kw): return None      # signed out, YouTube sends us to Google's sign-in
    try:
        lines = _ytc_cookie_lines(YTC_FILE.read_text(encoding="utf-8", errors="replace"))
        jar = "; ".join(f"{p[5]}={p[6]}" for p in (ln.split("\t") for ln in lines) if p[0].lower().lstrip(".").endswith("youtube.com"))
        opener = urllib.request.build_opener(_NoRedirect, urllib.request.ProxyHandler(_ytc_proxy() or {}))
        req = urllib.request.Request(YTC_TEST_URL, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
                                                            "Accept-Language": "en", "Cookie": jar})
        try:
            with opener.open(req, timeout=20) as r:
                code, url, text = r.status, r.geturl(), r.read(4 * 1024 * 1024).decode("utf-8", "replace")
        except urllib.error.HTTPError as ex:
            if ex.code not in (301, 302, 303, 307, 308): raise
            code, url, text = ex.code, ex.headers.get("Location", ""), ""
        m = re.search(r'"LOGGED_IN"\s*:\s*(true|false)', text)
        if m: st["test"] = {"at": now, "working": m.group(1) == "true"}
        elif "accounts.google.com" in url or "ServiceLogin" in url: st["test"] = {"at": now, "working": False}
        else: st["test"] = {"at": now, "working": None, "error": f"YouTube answered {code}; couldn't tell."}
    except Exception as ex:
        st["test"] = {"at": now, "working": None, "error": f"Couldn't reach YouTube ({type(ex).__name__})."}
    return st["test"]


YTC_STATUS = {
    "off": ("Not set up", ""),
    "unreachable": ("Can't reach the cookie server", "Check that the computer with the cookie server is on and that this server can reach it (on Tailscale, both are online and allowed to talk)."),
    "token": ("The cookie server turned the token down", "Copy the token again: python3 axdio-cookies.py --show-token on the cookie server's computer."),
    "error": ("The cookie server has a problem", ""),
    "signed_out": ("Signed out of YouTube on the cookie server", "Sign in to YouTube again in the browser on the cookie server."),
    "not_working": ("YouTube doesn't accept the cookies", "Open YouTube in the browser on the cookie server (that renews its sign-in), then press Refresh now. If it still says this, sign out and in again there."),
    "connected": ("Connected", "Not tried on YouTube yet."),
    "pending": ("Not checked yet", "It's checked within a minute, or press Check now."),
    "ok": ("Cookies working", ""),
}


def ytc_status():
    """Where things stand (a YTC_STATUS key), from the last checks."""
    if not ytc_configured(): return "off"
    st = _ytc_state()
    if st.get("for") != _ytc_sig(): return "pending"
    srv, test = st.get("server") or {}, st.get("test") or {}
    if srv and not srv.get("ok"): return srv.get("kind") if srv.get("kind") in ("unreachable", "token") else "error"
    if srv and (srv.get("error") or not srv.get("profile", True)): return "error"
    if srv and not srv.get("signed_in"): return "signed_out"
    if test.get("working") is False: return "not_working"
    if test.get("working") is True: return "ok"
    return "connected"


def ytc_view():
    st, key = _ytc_state(), ytc_status()
    title, hint = YTC_STATUS[key]
    if key == "pending": st = {}
    srv = st.get("server") or {}
    if key == "error": hint = srv.get("error") or hint
    saved = st.get("saved_at") if YTC_FILE.is_file() else None
    days = int(cfg().get("cookie_server_days") or 3)
    return {"configured": ytc_configured(), "status": key, "title": title, "hint": hint,
            "problem": key not in ("off", "ok", "connected", "pending"),
            "last_check": srv.get("at"), "last_refresh": (st.get("refresh") or {}).get("at"),
            "refresh_ok": (st.get("refresh") or {}).get("ok"), "refresh_error": (st.get("refresh") or {}).get("error", ""),
            "refresh_why": (st.get("refresh") or {}).get("why", ""), "count": (st.get("refresh") or {}).get("count"),
            "saved": saved, "next_refresh": saved + days * 86400 if saved else None,
            "working": (st.get("test") or {}).get("working"), "tested": (st.get("test") or {}).get("at"),
            "test_error": (st.get("test") or {}).get("error", "")}


def ytc_run(refresh=False, why="", test=True, force_test=False):
    """One round: is the server there; fresh cookies if asked for (or none yet, or they're due); does YouTube take
    them (at most hourly unless forced). Notes problems in the Activity once when they start."""
    with _ytc_lock:
        if not ytc_configured(): return ytc_view()
        st, sig = _ytc_state(), _ytc_sig()
        if st.get("for") != sig:          # another cookie server (or token): the old checks were of that one
            for k in ("server", "test", "refresh", "saved_at"): st.pop(k, None)
            st["for"] = sig
        before = ytc_status()
        srv = ytc_check_server()
        days = int(cfg().get("cookie_server_days") or 3)
        age = time.time() - st["saved_at"] if st.get("saved_at") and YTC_FILE.is_file() else None
        if srv.get("ok") and srv.get("signed_in") and (refresh or age is None or age > days * 86400):
            ytc_fetch(why or ("first time" if age is None else "scheduled"))
        tested = (st.get("test") or {}).get("at") or 0
        if test and YTC_FILE.is_file() and (force_test or time.time() - tested > 3600):
            ytc_test()
        after = ytc_status()
        if after != before and after not in ("ok", "connected", "off", "pending"):
            activity("system", f"YouTube cookies: {YTC_STATUS[after][0]}. {YTC_STATUS[after][1]}".strip(), None, "warn")
        _ytc_save()
        return ytc_view()


def youtube_cookies_failed(reason=""):
    """A plugin says YouTube turned its cookies down: get fresh ones from the cookie server (at most every 10 minutes).
    True when fresh cookies were saved, so it's worth trying once more."""
    if not ytc_configured(): return False
    last = (_ytc_state().get("refresh") or {}).get("at") or 0
    if time.time() - last < 600: return False
    before = (_ytc_state().get("refresh") or {}).get("at")
    ytc_run(refresh=True, why=("YouTube turned the cookies down" + (f": {reason}" if reason else ""))[:120], test=False)
    r = _ytc_state().get("refresh") or {}
    return bool(r.get("ok") and r.get("at") != before)


def _ytc_sig():
    c = cfg()
    return hashlib.sha256(f"{c.get('cookie_server_url')}\n{c.get('cookie_server_token')}".encode()).hexdigest()[:16]


def ytc_loop():
    """Every 15 minutes, and soon after the cookie server's settings change (the old checks were of another server)."""
    time.sleep(60)
    last = 0.0
    while True:
        try:
            if ytc_configured() and not app.config.get("TESTING"):
                if _ytc_state().get("for") != _ytc_sig(): last = 0.0      # settings changed: check now
                if time.time() - last >= 900:
                    last = time.time()
                    ytc_run()
        except Exception as ex:
            print(f"[ERROR] YouTube cookies: {ex}")
        time.sleep(30)


_ytc_manual = [0.0]

@app.route("/api/admin/youtube-cookies", methods=["GET", "POST"])
def admin_youtube_cookies():
    """GET: where the cookie server stands. POST {"refresh": bool}: check now (and get fresh cookies), every 20 s at most."""
    if request.method == "GET": return jsonify(ytc_view())
    if not ytc_configured(): return jsonify({"error": "Set the cookie server and its token first."}), 400
    if time.time() - _ytc_manual[0] < 20: return jsonify({"error": "Just checked. Try again in a few seconds."}), 429
    _ytc_manual[0] = time.time()
    refresh = bool((request.get_json(silent=True) or {}).get("refresh"))
    return jsonify(ytc_run(refresh=refresh, why="asked for in the admin panel" if refresh else "", force_test=True))


# --- Startup ---
rebuild_in_memory_tree()   # with music shared by other servers; before plugins and background jobs can read it
load_users()
if SAFE_MODE: print("[WARN] Safe mode (AXDIO_SAFE_MODE): no plugins are loaded. Admins can still turn them off or remove them.")
migrate_plugin_records()
load_plugins()
threading.Thread(target=library_scanner, daemon=True, name="library-scanner").start()
threading.Thread(target=storage_guard, daemon=True, name="storage-guard").start()
threading.Thread(target=backfill_durations, daemon=True, name="duration-backfill").start()
threading.Thread(target=backup_scheduler, daemon=True, name="backup-scheduler").start()
threading.Thread(target=duration_flusher, daemon=True, name="duration-flusher").start()
threading.Thread(target=social_janitor, daemon=True, name="social-janitor").start()
threading.Thread(target=chat_expiry, daemon=True, name="chat-expiry").start()
threading.Thread(target=analysis_worker, daemon=True, name="song-analysis").start()
threading.Thread(target=waveform_worker, daemon=True, name="waveforms").start()
threading.Thread(target=lyrics_indexer, daemon=True, name="lyrics-index").start()
threading.Thread(target=start_cache_worker, daemon=True, name="start-cache").start()
threading.Thread(target=rewind_backfill, daemon=True, name="rewind-backfill").start()
threading.Thread(target=daily_loop, daemon=True, name="daily").start()
threading.Thread(target=fed_sync_loop, daemon=True, name="library-sharing").start()
threading.Thread(target=plugins_loop, daemon=True, name="plugins").start()
threading.Thread(target=updates_loop, daemon=True, name="updates").start()
threading.Thread(target=ytc_loop, daemon=True, name="youtube-cookies").start()
if (CONFIG_DIR / "python-packages").is_dir():
    print("[INFO] config/python-packages isn't used any more (plugins live in config/plugins). You can delete that folder.")
cfg()
activity("server", f"Server started (v{AXDIO_VERSION})", None)
notify("server_started", "Server started", f"{cfg().get('site_title', 'Axdio')} is up.")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=config.get("port", 7865), debug=False, threaded=True)
