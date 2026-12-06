#!/usr/bin/env python3
"""Checks a plugin before it's published, the same way the admin panel's Plugin Store → Check a plugin does.

    python3 catalog/check.py path/to/my-plugin          # a folder
    python3 catalog/check.py my-plugin-1.2.0.zip        # the file you're about to publish (gives its checksum)
    python3 catalog/check.py https://github.com/you/my-plugin
    python3 catalog/check.py --json ...                 # everything, with the catalog entry, as JSON

Run it from a copy of Axdio's repository with Axdio's requirements installed (pip install -r requirements.txt), or
inside Axdio's container: docker exec axdio python3 /app/catalog/check.py /app/config/my-plugin
Nothing is installed and none of the plugin's code is run. Exits with 1 when something has to be fixed.
"""
import contextlib, json, os, shutil, sys, tempfile
from pathlib import Path


def main(argv):
    as_json = "--json" in argv
    args = [a for a in argv if a != "--json"]
    if len(args) != 1 or args[0] in ("-h", "--help"):
        print(__doc__.strip())
        return 2
    target = args[0]
    # Axdio keeps its settings in CONFIG_DIR; give it an empty one, so nothing of a real server is read or changed.
    scratch = tempfile.mkdtemp(prefix="axdio-check-")
    os.environ.update(CONFIG_DIR=scratch, CFG_DIR_MUSIC=os.path.join(scratch, "music"), SECRET_KEY="plugin-check",
                      AXDIO_SAFE_MODE="1")
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    try:
        with contextlib.redirect_stdout(sys.stderr):       # what the server logs isn't the answer
            import server
            p = Path(target)
            if p.is_dir(): src, upload = {"type": "folder", "path": str(p.resolve())}, None
            elif p.is_file(): src, upload = {"type": "upload", "name": p.name}, p.read_bytes()
            else: src, upload = server.parse_source(target), None
            r = server.check_for_store(src, upload=upload)
    except ValueError as ex:
        print(f"Couldn't check it: {ex}", file=sys.stderr)
        return 1
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    if as_json:
        print(json.dumps(r, indent=2, ensure_ascii=False))
    else:
        i = r["info"]
        print(f"{i['name']} {i['version']} ({i['id']})" if i else "Not an Axdio plugin yet")
        for f in r["findings"]:
            print(f"  {({'error': 'Fix', 'warn': 'Suggestion', 'ok': 'Fine'})[f['level']]:<11} {f['text']}")
        if r["entry"]:
            print("\nCatalog entry:")
            print(json.dumps(r["entry"], indent=2, ensure_ascii=False))
        print("\nReady to publish." if r["ready"] else "\nNot ready: fix what's marked Fix.")
    return 0 if r["ready"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
