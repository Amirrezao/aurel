"""
Multi-device end-to-end tests.

Runs the real journeys of the site on a matrix of emulated devices (phone,
tablet, desktop; touch and mouse; 1x to 3x pixel density) and on every
browser engine that is installed (Chromium always; Firefox and WebKit when
`playwright install` has fetched them, as on CI).

    python3 scripts/device-tests.py [base-url] [--update]

For every device and page it checks:
  - the page loads without script errors, and the static snapshot hydrates;
  - nothing scrolls sideways (no element wider than the screen);
  - the h1 is on screen, and the navigation is reachable (menu on phones);
  - the concierge opens, answers and closes with Escape.
Journeys: add a watch to the bag from a product page and find it in the bag;
turn the 3D watch with the keyboard on the home page; a shared configurator
link opens on the right case and dial.

Visual comparisons: one screenshot per device and page, with everything that
moves by design hidden (3D canvases, the ticking seconds) and the light phase
pinned. The first run writes baselines to tests/baselines/; later runs fail
when more than 1.5% of pixels differ. Review a failing diff in tests/diff/
before running with --update. Rendering differs between operating systems
and engines, so baselines are kept per device and engine, and are only
meaningful on the machine that made them.

Exit code 1 when anything fails.
"""
import os
import sys

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
BASE = (ARGS[0] if ARGS else 'http://127.0.0.1:8770').rstrip('/')
UPDATE = '--update' in sys.argv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASELINES = os.path.join(ROOT, 'tests', 'baselines')
DIFFS = os.path.join(ROOT, 'tests', 'diff')
THRESHOLD = 0.015

DEVICES = os.environ['ONLY'].split(',') if os.environ.get('ONLY') else ['iPhone 15', 'Pixel 7', 'Galaxy S9+', 'iPad Pro 11', 'iPad Pro 11 landscape', 'Desktop Chrome HiDPI']
DESKTOP_1080 = {'viewport': {'width': 1920, 'height': 1080}, 'device_scale_factor': 1}
PAGES = ['index.html', 'product-onyx.html', 'bag.html', 'about.html']

# Pin everything that changes on its own: the hour (light phase), the intro,
# and the mode. Hide what moves by design before a screenshot.
PIN = """
try { sessionStorage.setItem('aurel-intro', '1'); localStorage.setItem('aurel-mode', 'day'); } catch (e) {}
"""
STILL = """
canvas, .pd-sec, [data-fx], .cc { visibility: hidden !important; }
/* the live watch areas: 2D until the 3D engine takes over, at a moment that varies */
#aw-viewer, #pd-stage, #st-box, .ex-overlay { visibility: hidden !important; }
*, *::before, *::after { animation-play-state: paused !important; transition: none !important; caret-color: transparent !important; }
"""

failures = []


def fail(where, what):
    failures.append(f'{where}: {what}')
    print(f'  FAIL {where}: {what}')


def check_page(page, where, phone):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:160]))
    for name in PAGES:
        tag = f'{where} {name}'
        page.goto(f'{BASE}/{name}', wait_until='load')
        page.wait_for_timeout(1800)
        if errors:
            fail(tag, 'script error: ' + errors[0])
            errors.clear()
        if not page.evaluate("document.querySelector('x-dc') && document.querySelector('x-dc').children.length > 0"):
            fail(tag, 'snapshot did not hydrate')
        wide = page.evaluate("""() => {
            const w = document.documentElement.clientWidth;
            if (document.documentElement.scrollWidth <= w + 1) return '';
            const el = [...document.querySelectorAll('body *')].find((e) => {
                const r = e.getBoundingClientRect(); return r.right > w + 1 && getComputedStyle(e).position !== 'fixed';
            });
            return el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') : 'unknown';
        }""")
        if wide:
            fail(tag, 'scrolls sideways because of ' + wide)
        if not page.evaluate("(() => { const h = document.querySelector('h1'); if (!h) return false; const r = h.getBoundingClientRect(); return r.width > 0 && r.bottom > 0; })()"):
            fail(tag, 'no visible h1')
        if phone:
            menu = page.locator('.aurel-menu')
            if menu.count() and menu.first.is_visible():
                menu.first.click()
                page.wait_for_timeout(300)
                if not page.evaluate("document.getElementById('aurel-nav')?.matches(':popover-open')"):
                    fail(tag, 'menu does not open')
                page.keyboard.press('Escape')
                page.wait_for_timeout(200)
        # Concierge: open, ask, close.
        page.click('.cc-open')
        page.wait_for_timeout(300)
        page.fill('#cc-field', 'how big is it')
        page.keyboard.press('Enter')
        page.wait_for_timeout(2400)
        if '39 mm' not in page.evaluate("document.querySelector('.cc-log').innerText"):
            fail(tag, 'concierge did not answer')
        page.keyboard.press('Escape')
        page.wait_for_timeout(200)
        if not page.evaluate("document.getElementById('cc-panel').hidden"):
            fail(tag, 'concierge did not close on Escape')
        page.evaluate("sessionStorage.removeItem('aurel-concierge')")


def journeys(page, where):
    # 1. Add to bag, then find the row in the bag.
    page.goto(f'{BASE}/product-sanguine.html')
    page.evaluate("localStorage.removeItem('aurel-bag')")
    page.reload()
    page.wait_for_timeout(1800)
    page.locator('#pd-buy').scroll_into_view_if_needed()
    page.click('#pd-buy')
    page.wait_for_url('**/bag.html', timeout=8000)
    page.wait_for_timeout(1200)
    if 'Sanguine' not in page.inner_text('main'):
        fail(where, 'bag does not list the watch just added')

    # 2. A shared configuration link opens as configured.
    page.goto(f'{BASE}/product-sanguine.html?case=gold')
    page.wait_for_timeout(2000)
    text = page.inner_text('main')
    if '£15,100' not in text:
        fail(where, 'shared configurator link did not restore its price (expected £15,100)')

    # 3. The 3D stand answers the keyboard.
    page.goto(f'{BASE}/index.html')
    page.wait_for_timeout(2500)
    viewer = page.locator('#aw-viewer')
    viewer.scroll_into_view_if_needed()
    viewer.focus()
    # the stand wires its keys once the page has settled: try for a few seconds
    for _ in range(8):
        viewer.focus()
        page.keyboard.press('3')
        page.wait_for_timeout(900)
        if 'crown' in page.evaluate("document.getElementById('aw-live').textContent").lower():
            break
    said = page.evaluate("[document.getElementById('aw-live').textContent, document.activeElement.id]")
    if 'crown' not in said[0].lower():
        fail(where, f'keyboard view 3 was not announced ({said})')


def compare(page, where):
    os.makedirs(BASELINES, exist_ok=True)
    for name in PAGES:
        page.goto(f'{BASE}/{name}', wait_until='load')
        page.wait_for_timeout(1500)
        page.add_style_tag(content=STILL)
        page.evaluate("document.fonts && document.fonts.ready")
        page.wait_for_timeout(300)
        slug = f"{where.replace(' ', '_')}-{name.replace('.html', '')}"
        shot = os.path.join(BASELINES, slug + '.png')
        if UPDATE or not os.path.exists(shot):
            page.screenshot(path=shot)
            print(f'  baseline written: {os.path.relpath(shot, ROOT)}')
            continue
        now = os.path.join(DIFFS, slug + '.png')
        os.makedirs(DIFFS, exist_ok=True)
        page.screenshot(path=now)
        a, b = Image.open(shot).convert('RGB'), Image.open(now).convert('RGB')
        if a.size != b.size:
            fail(f'{where} {name}', f'screenshot size changed {a.size} -> {b.size}')
            continue
        diff = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 24 else 0)
        ratio = diff.histogram()[255] / (a.size[0] * a.size[1])
        if ratio > THRESHOLD:
            diff.save(os.path.join(DIFFS, slug + '-diff.png'))
            fail(f'{where} {name}', f'{ratio:.1%} of pixels changed (limit {THRESHOLD:.1%}); see tests/diff/')
        else:
            os.remove(now)


def main():
    with sync_playwright() as p:
        engines = []
        for engine in ('chromium', 'firefox', 'webkit'):
            try:
                args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if engine == 'chromium' else []
                engines.append((engine, getattr(p, engine).launch(args=args)))
            except Exception:
                print(f'({engine} not installed: skipped)')
        for engine, browser in engines:
            matrix = [(d, dict(p.devices[d])) for d in DEVICES] + [('Desktop 1080p', DESKTOP_1080)]
            for name, spec in matrix:
                if engine == 'firefox':
                    spec.pop('is_mobile', None)   # Firefox has no mobile mode
                where = f'{engine}/{name}'
                print(where)
                ctx = browser.new_context(**spec, reduced_motion='no-preference')
                ctx.add_init_script(PIN)
                page = ctx.new_page()
                phone = spec['viewport']['width'] < 700
                check_page(page, where, phone)
                journeys(page, where)
                compare(page, where)
                ctx.close()
            browser.close()
    print(f'\n{len(failures)} failure(s)')
    for f in failures:
        print(' -', f)
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
