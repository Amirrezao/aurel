/**
 * Split-text titles: headings set word by word, on the beat.
 *
 * Each word rises into place out of its own slot, one word per beat of the
 * movement (125 ms: 28,800 vph is eight beats a second, the rhythm the
 * creative direction gives the titles), landing with the site's "balance
 * coming to rest" curve. Page titles play once on load (after the opening
 * curtain on a first visit); section titles play once as they come into view.
 *
 * Accessibility comes first, because split text is a known trap: screen
 * readers handle aria-label on split headings inconsistently, aria-label is
 * not translated by browser translators, and per-letter spans can be read
 * letter by letter (Roselli, "Just don't split words into letters", 2026).
 * So this never touches the heading's own text:
 *  - the original nodes stay in the heading, only visually hidden (still in
 *    the accessibility tree, so every screen reader reads the real text);
 *  - the animated copy is a separate aria-hidden layer;
 *  - words are split, never letters, so kerning inside words is intact and
 *    nothing is announced piecemeal;
 *  - when the last word has landed the copy is removed and the original is
 *    shown again: find-in-page, copy, translation and zoom then see plain,
 *    untouched text, exactly as it was served.
 * Grapheme and word boundaries come from Intl.Segmenter, so accents,
 * emoji and scripts without spaces split correctly. Reduced motion: nothing
 * is split at all.
 */

const BEAT = 125;          // ms, one beat of a 28,800 vph movement
const LAND = 900;          // ms, each word's rise
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const words = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(document.documentElement.lang || 'en', { granularity: 'word' })
  : null;

function wordsOf(text: string): string[] {
  if (!words) return text.split(/(\s+)/).filter(Boolean);
  // Words keep their trailing punctuation ("over." lands as one piece).
  const out: string[] = [];
  for (const s of words.segment(text)) {
    const seg = s.segment;
    if (/^\s+$/.test(seg)) out.push(seg);
    else if (!s.isWordLike && out.length && !/^\s+$/.test(out[out.length - 1])) out[out.length - 1] += seg;
    else out.push(seg);
  }
  return out;
}

/** Build the animated copy of `from` into `to`; returns the number of words. */
function copy(from: Node, to: Node, start: number): number {
  let n = start;
  for (const child of Array.from(from.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      for (const w of wordsOf((child as Text).data)) {
        if (/^\s+$/.test(w)) { to.appendChild(document.createTextNode(w)); continue; }
        const slot = document.createElement('span');
        slot.className = 'sw';
        const inner = document.createElement('span');
        inner.className = 'sw-i';
        inner.textContent = w;
        inner.style.setProperty('--sw-k', String(n++));
        slot.append(inner);
        to.appendChild(slot);
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = (child as Element).cloneNode(false) as Element;
      el.removeAttribute('id');
      to.appendChild(el);
      n = copy(child, el, n);
    }
  }
  return n;
}

/**
 * Words inside a gradient-filled span (.gold) are clipped one by one, so
 * each word gets its own slice of the same gradient: sized to the span and
 * offset by the word's position, it reads as one continuous sweep.
 */
function stitchGradients(fx: HTMLElement): void {
  for (const g of Array.from(fx.querySelectorAll<HTMLElement>('.gold'))) {
    const bg = getComputedStyle(g).backgroundImage;
    if (!bg || bg === 'none') continue;
    const box = g.getBoundingClientRect();
    for (const w of Array.from(g.querySelectorAll<HTMLElement>('.sw-i'))) {
      const r = w.getBoundingClientRect();
      w.style.backgroundImage = bg;
      w.style.backgroundSize = `${box.width}px ${box.height}px`;
      w.style.backgroundPosition = `${box.left - r.left}px ${box.top - r.top}px`;
      w.classList.add('sw-gold');
    }
    // The span's own fill would double up under the words: words carry it now.
    g.style.background = 'none';
  }
}

function play(el: HTMLElement, delayMs: number): void {
  if (el.dataset.split) return;
  el.dataset.split = 'on';
  // The page's template must not re-render the heading while it is split.
  el.setAttribute('data-dc-hold', '');
  const src = document.createElement('span');
  src.className = 'st-src';
  while (el.firstChild) src.appendChild(el.firstChild);
  const fx = document.createElement('span');
  fx.className = 'st-fx';
  fx.setAttribute('aria-hidden', 'true');
  const count = copy(src, fx, 0);
  el.append(src, fx);
  el.classList.add('st-on');
  el.style.setProperty('--sw-start', `${delayMs}ms`);
  el.style.setProperty('--sw-beat', `${BEAT}ms`);
  stitchGradients(fx);
  const total = delayMs + (count - 1) * BEAT + LAND + 60;
  window.setTimeout(() => {
    // Put the original back exactly as it was served.
    while (src.firstChild) el.insertBefore(src.firstChild, src);
    src.remove();
    fx.remove();
    el.classList.remove('st-on');
    el.style.removeProperty('--sw-start');
    el.style.removeProperty('--sw-beat');
    el.removeAttribute('data-dc-hold');
    el.dataset.split = 'done';
  }, total);
}

/** Wait for the page fonts, so words are measured in the real face. */
const fontsReady = (document.fonts?.ready ?? Promise.resolve()).then(() => undefined, () => undefined);

/**
 * Titles and pull quotes marked .kt (the site's existing reveal) are taken over:
 * .kt-load plays on load (its CSS animation-delay is kept as the start),
 * .kt-view plays when it scrolls into view.
 */
export function initSplitTitles(): void {
  if (reduce.matches) return;
  const titles = Array.from(document.querySelectorAll<HTMLElement>('h1.kt, h2.kt, h3.kt, p.kt'));
  if (!titles.length) return;
  // Page titles keep the start their CSS reveal had (later after the
  // opening curtain); read it before the CSS reveal is switched off.
  const loads = titles.filter((t) => t.classList.contains('kt-load'))
    .map((el) => ({ el, delay: Math.round((parseFloat(getComputedStyle(el).animationDelay) || 0) * 1000) }));
  const t0 = performance.now();
  // From here the words carry the reveal; the old mask reveal stands down.
  document.documentElement.classList.add('split-ready');
  void fontsReady.then(() => {
    const waited = performance.now() - t0;
    for (const { el, delay } of loads) play(el, Math.max(0, Math.round(delay - waited)));
    const views = titles.filter((t) => t.classList.contains('kt-view'));
    if (!views.length || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        play(e.target as HTMLElement, 0);
      }
    }, { threshold: 0.25 });
    for (const v of views) {
      // Already above the viewport (a reload halfway down): leave it as it is.
      if (v.getBoundingClientRect().bottom < 0) { v.dataset.split = 'skip'; continue; }
      io.observe(v);
    }
  });
}
