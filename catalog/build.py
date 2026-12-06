#!/usr/bin/env python3
"""Packs the example plugins for Axdio's official plugin catalog and keeps catalog/plugins.json in step with them.

    python3 catalog/build.py           # rebuild packages/<id>.zip and fill in version, size, sha256 and "adds"
    python3 catalog/build.py --check   # exit 1 when a package or the catalog is out of date (the tests run this)

The zips are made the same way every time (sorted files, fixed dates), so a package only changes when its plugin does.
Everything else in plugins.json (category, tags, icon, screenshots, featured, versions and their notes) is written by
hand and left as it is.
"""
import hashlib, io, json, sys, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXAMPLES = HERE.parent / "examples" / "plugins"
CATALOG = HERE / "plugins.json"
PACKAGES = HERE / "packages"


def pack(folder):
    """The plugin folder as zip bytes, with the plugin in a folder named after its id."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(p for p in folder.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
            info = zipfile.ZipInfo(f"{folder.name}/{f.relative_to(folder).as_posix()}", date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, f.read_bytes())
    return buf.getvalue()


def adds(m):
    return {"server": bool(m.get("server") or m.get("module")), "app": bool(m.get("app")),
            "admin": bool(m.get("admin") or m.get("admin_pages")), "share": bool(m.get("share")),
            "settings": bool(m.get("settings")), "requires": list(m.get("requires") or [])}


def build(write=True):
    """Returns the files that are (or were) out of date."""
    cat = json.loads(CATALOG.read_text("utf-8"))
    stale = []
    for folder in sorted(p for p in EXAMPLES.iterdir() if (p / "axdio-plugin.json").is_file()):
        m = json.loads((folder / "axdio-plugin.json").read_text("utf-8"))
        entry = next((p for p in cat["plugins"] if p.get("id") == m["id"]), None)
        if entry is None: continue                      # an example that isn't in the catalog
        data = pack(folder)
        zpath = PACKAGES / f"{m['id']}.zip"
        if not zpath.is_file() or zpath.read_bytes() != data:
            stale.append(str(zpath.relative_to(HERE.parent)))
            if write:
                PACKAGES.mkdir(exist_ok=True)
                zpath.write_bytes(data)
        want = {"version": m.get("version") or "", "axdio": m.get("axdio") or "", "size": len(data),
                "sha256": hashlib.sha256(data).hexdigest(), "adds": adds(m)}
        if any(entry.get(k) != v for k, v in want.items()):
            entry.update(want)
            if str(CATALOG.relative_to(HERE.parent)) not in stale: stale.append(str(CATALOG.relative_to(HERE.parent)))
        cur = next((v for v in entry.get("versions") or [] if v.get("version") == want["version"]), None)
        if cur is not None and (cur.get("sha256") != want["sha256"] or cur.get("size") != len(data)):
            cur.update(sha256=want["sha256"], size=len(data))
            if str(CATALOG.relative_to(HERE.parent)) not in stale: stale.append(str(CATALOG.relative_to(HERE.parent)))
    if write and stale:
        CATALOG.write_text(json.dumps(cat, indent=2, ensure_ascii=False) + "\n", "utf-8")
    return stale


if __name__ == "__main__":
    check = "--check" in sys.argv[1:]
    out = build(write=not check)
    if check and out:
        print("Out of date (run python3 catalog/build.py): " + ", ".join(out))
        sys.exit(1)
    print("Updated: " + ", ".join(out) if out else "Everything is up to date.")
