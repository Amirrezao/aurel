"""Fail when a page's prerendered snapshot is older than its sources.

    python3 scripts/check-snapshots.py

Fix by running `npm run prerender` and committing the page HTML files.
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from snapshot_hash import ROOT, fingerprint  # noqa: E402

want = fingerprint()
stale = []
for page in sorted(ROOT.glob("*.html")):
    html = page.read_text(encoding="utf-8")
    if "<x-dc>" not in html:
        continue
    m = re.search(r"<!-- snapshot-source: (\w+) -->", html)
    if not m or m.group(1) != want:
        stale.append(page.name)
if stale:
    for name in stale:
        print(f"::error file={name}::snapshot is out of date with src/templates, src/pages or src/data; run npm run prerender and commit the HTML")
    sys.exit(1)
print(f"snapshots up to date ({want})")
