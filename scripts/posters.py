"""
Posters for the 3D watch (first paint).

Renders the first frame of the live 3D watch for every reference, on the home
stand and on the product stage, in daylight and at night, at the two layouts
whose framing differs (wide, and phone), and saves them as WebP in
public/poster/. The pages show the matching poster until the renderer's
first frame, so the page opens on the 3D look and the hand-over is a short
cross-fade rather than a change of drawing.

    python3 scripts/posters.py [base-url] [kinds] [modes]   (default http://127.0.0.1:8770, all)
    e.g. python3 scripts/posters.py http://127.0.0.1:8770 stand,product night

Run it after any change to the watch's look, lighting or framing.
"""
import io
import os
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8770').rstrip('/')
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'poster')
ONLY = [k for k in sys.argv[2].split(',') if k] if len(sys.argv) > 2 else []
REFS = ['nocturne', 'ivoire', 'sanguine', 'onyx']
MODES = {'day': 'day', 'night': 'midnight'}
if len(sys.argv) > 3:
    MODES = {k: v for k, v in MODES.items() if k in sys.argv[3].split(',')}
# Wide: the stand and the product stage at their largest (cropped smaller).
# Phone: the framing that scales with the width.
LAYOUTS = {'w': ({'width': 1920, 'height': 1080}, 1.5), 'p': ({'width': 390, 'height': 844}, 2)}
PAGES = {
    'stand': ('index.html', '#aw-gl', 'gl-stand'),
    'product': ('product-{ref}.html', '#pd-gl', 'gl-product'),
    # the opened watch in "Inside the case", phone layout only
    'inside': ('index.html', '#st-box canvas', 'gl-inside'),
}


def main():
    os.makedirs(OUT, exist_ok=True)
    total = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for key, (viewport, dpr) in LAYOUTS.items():
            for mode, stored in MODES.items():
                for ref in REFS:
                    for kind, (path, canvas, ready) in PAGES.items():
                        if ONLY and kind not in ONLY:
                            continue
                        if kind == 'inside' and key != 'p':
                            continue
                        ctx = browser.new_context(viewport=viewport, device_scale_factor=dpr, reduced_motion='reduce', bypass_csp=True)
                        ctx.add_init_script(
                            "try{sessionStorage.setItem('aurel-intro','1');localStorage.setItem('aurel-mode','%s');"
                            "localStorage.setItem('aurel-stand',JSON.stringify({slug:'%s',t:1}))}catch(e){}" % (stored, ref))
                        page = ctx.new_page()
                        page.goto(f'{BASE}/{path.format(ref=ref)}', wait_until='load')
                        if kind == 'inside':
                            page.wait_for_function("document.documentElement.classList.contains('gl-stand')", timeout=60000)
                            page.evaluate("document.getElementById('st-box').scrollIntoView({block: 'center'})")
                        page.wait_for_function(f"document.documentElement.classList.contains('{ready}')", timeout=60000)
                        # only the renderer's own pixels: no labels, no overlays, no earlier poster
                        hide = '#st-box > :not(canvas)' if kind == 'inside' else f'{canvas} ~ *, :has(> {canvas}) > :not({canvas})'
                        page.add_style_tag(content=f'{hide} {{ visibility: hidden !important; }}')
                        page.wait_for_timeout(600)
                        png = page.locator(canvas).screenshot()
                        name = f'{kind}-{ref}-{mode}-{key}.webp'
                        Image.open(io.BytesIO(png)).convert('RGB').save(os.path.join(OUT, name), 'WEBP', quality=82, method=6)
                        total += 1
                        print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB')
                        ctx.close()
        browser.close()
    print(total, 'posters')


if __name__ == '__main__':
    main()
