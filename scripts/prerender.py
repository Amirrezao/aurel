"""Regenerate the static snapshot inside <x-dc> of every page from the live
templates, so the HTML that search engines, crawlers and no-JS visitors
read is always exactly what the page renders.

Renders each built page in headless Chrome with a fixed, neutral state:
10:09:30 local time (daylight, lume off), empty bag, no intro, reduced
motion. Then writes the rendered markup back into the source HTML.

    node scripts/preview-build.mjs && python3 scripts/prerender.py
"""
import functools, http.server, re, socketserver, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from snapshot_hash import STAMP, fingerprint  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BUILT = ROOT / "preview"
PAGES = sorted(p.name for p in ROOT.glob("*.html"))
CHROME = "/usr/bin/google-chrome"

FREEZE = """
const __t = new Date(2026, 11, 2, 10, 9, 30).getTime(); const __D = Date;
Date = class extends __D { constructor(...a) { super(...(a.length ? a : [__t])); } static now() { return __t; } };
try { localStorage.clear(); sessionStorage.setItem('aurel-intro', '1'); } catch (e) {}
"""

# Attributes that only make sense while the page is running.
RUNTIME_ATTRS = re.compile(r'\s(?:data-ready|data-vt-flying)(?:="[^"]*")?')


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    handler = functools.partial(Quiet, directory=str(BUILT))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    if not BUILT.exists():
        sys.exit("Build first: node scripts/preview-build.mjs")
    httpd = serve()
    stamp = STAMP.format(fingerprint())
    base = f"http://127.0.0.1:{httpd.server_address[1]}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME)
        for page_name in PAGES:
            src = ROOT / page_name
            html = src.read_text(encoding="utf-8")
            if "<x-dc>" not in html:
                continue
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
            ctx.route("**/fonts.g*/**", lambda r: r.abort())
            page = ctx.new_page()
            page.add_init_script(FREEZE)
            # ?gl=off: the snapshot is the drawn page; the 3D stand never runs here.
            page.goto(base + page_name + "?gl=off", wait_until="load")
            page.wait_for_selector("x-dc[data-ready]")
            page.wait_for_timeout(400)
            markup = page.evaluate("() => document.querySelector('x-dc').innerHTML")
            ctx.close()
            markup = RUNTIME_ATTRS.sub("", markup)
            html = re.sub(r"<!-- snapshot-source: \w+ -->\n?", "", html)
            new = re.sub(r"<x-dc>.*</x-dc>", lambda _m: stamp + "\n<x-dc>\n" + markup.strip() + "\n</x-dc>", html, count=1, flags=re.S)
            src.write_text(new, encoding="utf-8")
            print(f"{page_name}: snapshot {len(markup) // 1024} KB")
        browser.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
