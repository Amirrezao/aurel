"""Fingerprint of everything a page snapshot is rendered from.

prerender.py stamps this fingerprint next to each page's <x-dc> snapshot, and
check-snapshots.py (run in CI) recomputes it: if a template, a page component
or the data changed without the snapshots being regenerated, the build stops
instead of publishing HTML that no longer matches the live page.
"""
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ["src/templates", "src/pages", "src/data", "src/runtime/dc.ts"]
STAMP = "<!-- snapshot-source: {} -->"


def fingerprint() -> str:
    h = hashlib.sha256()
    files = []
    for s in SOURCES:
        p = ROOT / s
        files += sorted(p.rglob("*")) if p.is_dir() else [p]
    for f in files:
        if not f.is_file():
            continue
        h.update(f.relative_to(ROOT).as_posix().encode())
        # Line endings normalised: the same file uploaded from Windows hashes the same.
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()[:16]
