"""
Accessibility audit for the built site.

A small, dependency-light rule set in the spirit of axe: it opens every page
in Chromium (desktop and phone, day and midnight, normal and reduced motion),
reads the browser's own accessibility tree and the rendered styles, and
reports rule failures. Automated checks find only part of the real issues;
keyboard and screen-reader passes by hand are still needed.

    python3 scripts/a11y-audit.py [base-url]   (default http://127.0.0.1:8770)

Exit code 1 when any rule fails.
"""
import json
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8770').rstrip('/')
PAGES = ['index.html', 'index.html?intro', 'about.html', 'bag.html', 'product-onyx.html', 'product-ivoire.html']
VIEWS = {'desktop': {'width': 1280, 'height': 900}, 'phone': {'width': 390, 'height': 844}}
MODES = ['day', 'midnight']

INTERACTIVE = {'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'slider', 'switch',
               'tab', 'menuitem', 'option', 'spinbutton', 'searchbox', 'application'}

# Runs inside the page and returns a list of [rule, detail] pairs.
PAGE_RULES = r"""
() => {
  const out = [];
  const add = (rule, el, extra) => {
    const tag = el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
      (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : '';
    const text = el ? (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    out.push([rule, (tag + (text ? ' "' + text + '"' : '') + (extra ? ' ' + extra : '')).trim()]);
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    return true;
  };
  const srOnly = (el) => {
    for (let n = el; n; n = n.parentElement) if (n.classList && (n.classList.contains('aurel-sr') || n.classList.contains('st-src'))) return true;
    return false;
  };

  // Document
  if (!document.documentElement.lang) add('html-lang', null);
  if (!document.title.trim()) add('document-title', null);

  // Duplicate ids
  const seen = {};
  document.querySelectorAll('[id]').forEach((el) => { seen[el.id] = (seen[el.id] || 0) + 1; });
  Object.entries(seen).forEach(([id, n]) => { if (n > 1) out.push(['duplicate-id', id + ' x' + n]); });

  // References that point nowhere
  document.querySelectorAll('[aria-describedby],[aria-labelledby],[aria-controls]').forEach((el) => {
    ['aria-describedby', 'aria-labelledby', 'aria-controls'].forEach((a) => {
      const v = el.getAttribute(a); if (!v) return;
      v.split(/\s+/).forEach((id) => { if (id && !document.getElementById(id)) add('aria-ref-missing', el, a + '=' + id); });
    });
  });

  // Images
  document.querySelectorAll('img').forEach((el) => { if (!el.hasAttribute('alt')) add('image-alt', el); });
  document.querySelectorAll('svg').forEach((el) => {
    if (el.closest('[aria-hidden="true"]') || el.getAttribute('aria-hidden') === 'true') return;
    if (el.getAttribute('role') === 'img' && !el.getAttribute('aria-label') && !el.querySelector('title')) add('svg-img-name', el);
  });

  // Headings: one h1, no skipped levels (visible or screen-reader only)
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((h) => !h.closest('[aria-hidden="true"]'));
  const h1s = hs.filter((h) => h.tagName === 'H1');
  if (h1s.length !== 1) out.push(['page-has-one-h1', 'found ' + h1s.length]);
  let last = 0;
  hs.forEach((h) => { const l = +h.tagName[1]; if (last && l > last + 1) add('heading-order', h, 'h' + last + ' -> h' + l); last = l; });

  // Landmarks
  if (document.querySelectorAll('main,[role=main]').length !== 1) out.push(['landmark-one-main', '']);
  const navs = document.querySelectorAll('nav,[role=navigation]');
  if (navs.length > 1) navs.forEach((n) => { if (!n.getAttribute('aria-label') && !n.getAttribute('aria-labelledby')) add('landmark-unique', n); });

  // Focusable things hidden from assistive technology
  const focusSel = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"]),[contenteditable="true"]';
  document.querySelectorAll('[aria-hidden="true"]').forEach((h) => {
    [h, ...h.querySelectorAll(focusSel)].forEach((el) => {
      if (!el.matches(focusSel) || el.disabled || el.closest('[inert]') || el.getAttribute('tabindex') === '-1') return;
      if (visible(el)) add('aria-hidden-focus', el);
    });
  });

  // Form controls need a label
  document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((el) => {
    const named = el.labels && el.labels.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title;
    if (!named) add('label', el);
  });

  // Target size (WCAG 2.5.8): 24 by 24 CSS px, unless inline in a sentence
  document.querySelectorAll('a[href],button,input,select,[role=button],[role=tab],[role=switch]').forEach((el) => {
    if (!visible(el) || srOnly(el) || el.closest('[aria-hidden="true"]')) return;
    const r = el.getBoundingClientRect();
    if (r.width >= 24 && r.height >= 24) return;
    const cs = getComputedStyle(el);
    if (el.tagName === 'A' && cs.display === 'inline' && el.parentElement && el.parentElement.textContent.trim().length > el.textContent.trim().length + 20) return;
    if (el.type === 'range') { if (r.width >= 24 && r.height >= 16) return; }
    add('target-size', el, Math.round(r.width) + 'x' + Math.round(r.height));
  });

  // Text contrast (WCAG 1.4.3) against the nearest solid background
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const toRgb = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true });
    return (c) => { x.clearRect(0, 0, 1, 1); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; }; })();
  const solid = (c) => { if (!c || c === 'transparent') return null; const p = parse(c); if (p) return p; const r = toRgb(c); return r; };
  // Every background a piece of text may sit on: the nearest solid colour, or,
  // under a gradient, each of its stops laid over what is beneath (worst case).
  const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1);
  const bgsOf = (el) => {
    const layers = [];
    let base = null;
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const img = cs.backgroundImage;
      if (img && img !== 'none' && !/gradient/.test(img)) return null;   // photo or texture: cannot judge
      if (/gradient/.test(img)) {
        const stops = (img.match(/(rgba?\([^)]+\)|oklch\([^)]+\)|#[0-9a-f]{3,8})/gi) || []).map(solid).filter(Boolean);
        if (stops.length) layers.push(stops);
      }
      const b = solid(cs.backgroundColor);
      if (b && b[3] > 0.6) { base = b; break; }
    }
    base = base || solid(getComputedStyle(document.documentElement).backgroundColor) || [255, 255, 255, 1];
    let bgs = [base];
    for (let i = layers.length - 1; i >= 0; i--) {
      const next = [];
      bgs.forEach((b) => layers[i].forEach((st) => next.push(over(st, b))));
      bgs = next.slice(0, 64);
    }
    return bgs;
  };
  const checked = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = walker.nextNode());) {
    const el = t.parentElement; if (!el || checked.has(el) || !t.textContent.trim()) continue;
    checked.add(el);
    if (!visible(el) || srOnly(el) || el.closest('[aria-hidden="true"],script,style,noscript,.st-fx')) continue;
    const cs = getComputedStyle(el);
    if (parseFloat(cs.opacity) === 0) continue;
    let op = 1; for (let n = el; n; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
    if (op < 0.05) continue;
    // Gradient-filled type (background-clip: text): every stop is a text colour.
    const clip = (cs.backgroundClip || '') + (cs.webkitBackgroundClip || '');
    let fgs = [solid(cs.color)];
    let bgs = bgsOf(el);
    if (/text/.test(clip) && /gradient/.test(cs.backgroundImage)) {
      fgs = (cs.backgroundImage.match(/(rgba?\([^)]+\)|oklch\([^)]+\)|#[0-9a-f]{3,8})/gi) || []).map(solid).filter(Boolean);
      bgs = el.parentElement ? bgsOf(el.parentElement) : null;
    }
    if (!fgs.length || !fgs[0] || !bgs) continue;
    window.__auditTexts = (window.__auditTexts || 0) + 1;
    const ratio = Math.min(...fgs.flatMap((fg) => bgs.map((bg) => {
      const a = fg[3] * op;
      const mix = [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
      const L1 = lum(mix), L2 = lum(bg); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    })));
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need - 0.05) add('color-contrast', el, ratio.toFixed(2) + ':1 < ' + need + ' (' + size + 'px)');
  }
  out.push(['_checked', String(window.__auditTexts || 0)]);
  return out;
}
"""

MOTION_RULE = r"""
() => document.getAnimations().filter((a) => {
  if (a.playState !== 'running') return false;
  const t = a.effect && a.effect.getComputedTiming();
  if (!t) return false;
  if (a.timeline && a.timeline.constructor && a.timeline.constructor.name !== 'DocumentTimeline') return false;
  return t.iterations === Infinity || t.duration > 50;
}).map((a) => {
  const el = a.effect.target; return (a.animationName || a.constructor.name) + ' on ' + (el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') : '?');
})
"""


def ax_rules(client):
    found = []
    nodes = client.send('Accessibility.getFullAXTree')['nodes']
    for n in nodes:
        if n.get('ignored'):
            continue
        role = (n.get('role') or {}).get('value')
        name = ((n.get('name') or {}).get('value') or '').strip()
        if role in INTERACTIVE and not name:
            found.append(['name-' + role, 'node ' + str(n.get('backendDOMNodeId'))])
    return found


def audit():
    failures = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for view, size in VIEWS.items():
            for mode in MODES:
                for motion in ['no-preference', 'reduce']:
                    ctx = browser.new_context(viewport=size, reduced_motion=motion,
                                              device_scale_factor=1, is_mobile=view == 'phone', has_touch=view == 'phone')
                    ctx.add_init_script("try{if(!location.search.includes('intro'))sessionStorage.setItem('aurel-intro','1');"
                                        "else sessionStorage.removeItem('aurel-intro');localStorage.setItem('aurel-mode','%s')}catch(e){}" % mode)
                    for page_name in PAGES:
                        page = ctx.new_page()
                        page.goto(BASE + '/' + page_name, wait_until='load')
                        page.wait_for_timeout(1200 if 'intro' in page_name else 2500)
                        found = page.evaluate(PAGE_RULES)
                        found += ax_rules(ctx.new_cdp_session(page))
                        if page_name == 'product-onyx.html' and page.locator('.cc-open').count():
                            # the concierge, open, with a reply on screen
                            page.click('.cc-open')
                            page.wait_for_timeout(1500)
                            found += [[rule, 'concierge open: ' + detail] for rule, detail in page.evaluate(PAGE_RULES) if rule != '_checked']
                            found += [[rule, 'concierge open: ' + detail] for rule, detail in ax_rules(ctx.new_cdp_session(page))]
                        if motion == 'reduce':
                            found += [['reduced-motion', m] for m in page.evaluate(MOTION_RULE)]
                        found = [f for f in found if f[0] != '_checked'] if found else found
                        for rule, detail in found:
                            key = (page_name, rule, detail)
                            failures.setdefault(key, set()).add('%s/%s/%s' % (view, mode, 'calm' if motion == 'reduce' else 'motion'))
                        page.close()
                    ctx.close()
        browser.close()
    return failures


if __name__ == '__main__':
    result = audit()
    by_rule = {}
    for (page_name, rule, detail), where in sorted(result.items()):
        by_rule.setdefault(rule, []).append((page_name, detail, sorted(where)))
    for rule, items in sorted(by_rule.items()):
        print('\n## %s (%d)' % (rule, len(items)))
        for page_name, detail, where in items[:40]:
            print('  %-20s %s  [%s]' % (page_name, detail, ', '.join(where) if len(where) < 8 else 'all %d runs' % len(where)))
    print('\n%d failures across %d rules' % (len(result), len(by_rule)))
    sys.exit(1 if result else 0)
