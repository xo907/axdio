#!/usr/bin/env python3
"""Build a deterministic, ready-to-upload colab-ai.zip for Axdio's Admin -> Plugins page.

Usage:
    python3 tools/colab-ai/build_zip.py
"""
from __future__ import annotations

import hashlib
import io
from pathlib import Path
import zipfile

HERE = Path(__file__).resolve().parent
PLUGIN_DIR = HERE / "plugin"
OUT_ZIP = HERE / "colab-ai.zip"


def build_zip_bytes(plugin_dir: Path = PLUGIN_DIR, root_name: str = "colab-ai") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(p for p in plugin_dir.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
            arc = f"{root_name}/{path.relative_to(plugin_dir).as_posix()}"
            info = zipfile.ZipInfo(arc, date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, path.read_bytes())
    return buf.getvalue()


def main() -> None:
    data = build_zip_bytes()
    OUT_ZIP.write_bytes(data)
    sha = hashlib.sha256(data).hexdigest()
    print(f"Built {OUT_ZIP} ({len(data)} bytes, sha256={sha[:16]}...)")


if __name__ == "__main__":
    main()
